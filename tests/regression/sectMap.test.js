/**
 * 宗门地图（可行走）—— 跨文件契约
 *
 * 背景（2026-12-19）：玩家 report「同一张图反复刷、没有递进感」+ 同事建议稿 §3.3「宗门出生点」。
 * 用户决策：宗门一步到位（可行走场景），放在 mapBackgrounds[0]，老存档直接改文件（测试阶段）。
 *
 * 契约：
 *   - game-metadata.js：mapBackgrounds[0].type === 'sect'，metadata.sect.features 配置合法
 *   - game.js：isSectMap()；travelToMap 进出宗门的规则（永远解锁 / 0 灵力 / 不触发 onMapVisit 首次奖励）；
 *     野外 2026-12-23 起不限相邻（任意已解锁地图直达、统一 10 灵力）；getAvailableMaps 不含宗门（但世界地图单独画一个宗门节点，2026-12-19：
 *     山峰左下、永远可点 = 回家）；新号出生在宗门；_normalizePlayerInventory 补宗门传送点
 *   - map.js：宗门不刷怪（createPreGeneratedEnemies / createEnemyDistribution 短路）
 *   - dailyQuest.js：visit_map 不选宗门
 *   - qart.js：MAP_ART.sect 用青云宗自己的三段图 map-sect-1/2/3.webp（不再是借山峰的 placeholder）
 *   - index.html：#sect-feature-layer 悬浮层 + 回宗门按钮
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadGameSrc } from '../utils/loadGameSrc.js';
import gameMetadata from '../../game-metadata.js';

const ROOT = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const GAME_SRC = loadGameSrc();   // 2026-12-29 game 拆分：5 文件拼接
const MAP_SRC = ['map.js', 'map-spawn.js', 'map-minimap.js', 'map-nav.js'].map(read).join('\n;\n');   // 2026-12-29 拆分：4 文件拼接
const INDEX_SRC = read('index.html');
const DAILY_SRC = read('dailyQuest.js');
const QART_SRC = read('qart.js');

const SECT = 'sect';
// dock 上和宗门建筑对应、野外也能开的按钮（2026-12-19 起 7 个宗门专属功能从 dock 删除，见 sectGate.test.js；这里只列剩下的）
const PANEL_IDS = ['open-inventory-btn', 'skill-tree-btn', 'pet-manage-btn'];

/** 造一个带真实 game.js 原型的实例，metadata 用真实 gameMetadata */
function mkGame(env) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = {
        currentBackgroundIndex: 0,
        mapZone: 0,
        player: { energy: 50, maxEnergy: 100, realm: { currentRealm: 0, currentStage: 1, currentLevel: 1 }, waypoints: [SECT, 'xianxia-mountain'] },
        resources: { spiritStones: 0 }
    };
    g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null };
    g.addBattleLog = vi.fn();
    g.updateMapBackground = vi.fn();
    g.generateMiniMap = vi.fn();
    g.onMapChanged = vi.fn();
    g.onMapVisit = vi.fn();
    g.saveGame = vi.fn();
    return g;
}

describe('宗门 · game-metadata.js 配置', () => {
    it('mapBackgrounds[0] 是宗门（type=sect），且只有这一个 sect', () => {
        expect(gameMetadata.mapBackgrounds[0].type).toBe(SECT);
        expect(gameMetadata.mapBackgrounds.filter(m => m.type === SECT).length).toBe(1);
        // 山峰紧随其后（新手第一个野外图）
        expect(gameMetadata.mapBackgrounds[1].type).toBe('xianxia-mountain');
    });

    it('宗门不在 mapRealmRequirements / mapEnemyMapping / mapEnemyZones / mapConnections 里（不是野外图）', () => {
        for (const key of ['mapRealmRequirements', 'mapEnemyMapping', 'mapEnemyZones', 'mapConnections']) {
            expect(gameMetadata[key]).toBeDefined();
            expect(gameMetadata[key][SECT]).toBeUndefined();
        }
    });

    it('2026-12-20 删掉死配置 mapRewardMultipliers：没有任何逻辑代码读它（经验按总等级给，再乘 4× 会破坏曲线）；metadata 不再有这个 key', () => {
        expect(gameMetadata.mapRewardMultipliers).toBeUndefined();
        // 顶层逻辑文件不得引用（表现层 / 测试 / 文档不算）
        const files = ['game.js', 'map.js', 'mapChapter.js', 'combatlogic.js', 'dungeon.js', 'dailyQuest.js', 'collectionSystem.js', 'src/core/ConfigValidator.js'];
        for (const f of files) {
            const src = readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
            expect(src, f).not.toMatch(/mapRewardMultipliers/);
        }
    });

    it('metadata.sect.features：每项有 id / kind / x / label / icon；kind ∈ panel|teleport|npc；action 命名法 a-z（功能归属见 sectGate.test.js）', () => {
        const features = gameMetadata.sect?.features;
        expect(Array.isArray(features)).toBe(true);
        expect(features.length).toBeGreaterThanOrEqual(6);
        const ids = new Set();
        for (const f of features) {
            expect(f.id, `feature.id 重复或缺失：${JSON.stringify(f)}`).toBeTruthy();
            expect(ids.has(f.id)).toBe(false);
            ids.add(f.id);
            expect(['panel', 'npc']).toContain(f.kind);
            expect(typeof f.x).toBe('number');
            expect(Math.abs(f.x)).toBeLessThanOrEqual(117);              // MAP_HALF_WIDTH
            expect(typeof f.label).toBe('string');
            expect(typeof f.icon).toBe('string');
            expect(f.icon).toMatch(/^fa-[a-z-]+$/);
            if (f.kind === 'panel') {
                expect(f.action, f.id).toMatch(/^[a-z][A-Za-z]*$/);       // game.js::_sectOpen 按它开面板
            }
            if (f.kind === 'npc') expect(typeof f.npc).toBe('string');
        }
        // 传送阵 DOM 节点退役（2026-12-22：宗门传送门改为场景层 PIXI 光门，立右边界，qmap.js::_qmapSectGateSync），
        // features 里不再有 teleport 项；NPC 恰好一个（掌门 = 剧情入口）
        expect(features.filter(f => f.kind === 'teleport').length).toBe(0);
        expect(features.filter(f => f.kind === 'npc').length).toBe(1);
    });

    it('features 的 x 等距（≥ 12 单位）、走近高亮半径 < 间距一半（任何时刻最多亮一个）；传送阵退役后右翼左移补位（5+4 无空档）', () => {
        const xs = gameMetadata.sect.features.map(f => f.x).sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(12);
        expect(Math.min(...xs)).toBe(-90);
        expect(Math.max(...xs)).toBe(72);
        const minGap = Math.min(...xs.slice(1).map((x, i) => x - xs[i]));
        expect(gameMetadata.sect.nearRange).toBeLessThan(minGap / 2);
        // 走近半径 ≥ 建筑在屏幕上的半宽 + 玩家半身（换算成逻辑单位）：玩家头已经被建筑盖到就算「走近」，
        // 否则会出现「建筑没高亮但半透明了」（2026-12-19 实机 x=−8 离掌门 126px：不 near 但 behind）。
        // 建筑 = 角色屏幕高 × 1.1（qmap.js），1:1 → 半宽 = 半高；玩家半身 ≈ 0.15 × 身高；pxPerUnit = totalW / 234
        const env = loadRealGame({ files: [] });   // qmap 4 文件在默认清单（2026-12-29 拆分）
        const art = env.sandbox.QArt.MAP_ART.sect;
        const pxPerUnit = (2048 * 3 - 240 * 2) / (117 * 2);
        const heroPx = 1152 * art.heroH.near;
        const halfWUnits = (heroPx * 1.1 / 2 + heroPx * 0.15) / pxPerUnit;
        expect(gameMetadata.sect.nearRange, `半宽+半身 = ${halfWUnits.toFixed(2)} 单位`).toBeGreaterThanOrEqual(halfWUnits);
        // 掌门在正中：出生点（getSpawnX = -4）离掌门 4 ≤ nearRange；离最近的建筑（修炼室，x = -18）14 > nearRange 不双亮
        expect(gameMetadata.sect.features.find(f => f.kind === 'npc').x).toBe(0);
    });
});

describe('宗门 · game.js 规则（真实方法）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('isSectMap()：当前图是宗门 → true；切到山峰 → false；isSectMap(type) 按类型判断', () => {
        const g = mkGame(env);
        expect(g.isSectMap()).toBe(true);
        g.persistentState.currentBackgroundIndex = 1;
        expect(g.isSectMap()).toBe(false);
        expect(g.isSectMap(SECT)).toBe(true);
        expect(g.isSectMap('xianxia-mountain')).toBe(false);
        expect(g.isSectMap('no-such-map')).toBe(false);
    });

    it('getAvailableMaps() 不含宗门（世界地图节点只画野外图）', () => {
        const g = mkGame(env);
        const maps = g.getAvailableMaps();
        expect(maps.some(m => m.type === SECT)).toBe(false);
        expect(maps.some(m => m.type === 'xianxia-mountain')).toBe(true);
    });

    it('showMapSelectionPanel()（迷雾版）：地标坐标 / 图标来自 metadata.worldMapLandmarks（宗门在表里、和野外同表）；没有圆圈节点 / 连线；当前在宗门 → current 且点击只关弹窗，在野外 → sect-home 且 travelToMap(sect)', () => {
        // 直接读源码：方法内不再写死坐标，全部查 metadata.worldMapLandmarks
        // 2026-12-29 game 拆分：showMapSelectionPanel / showSimpleMapModal 都在 game-world.js（挂载形态）
        const body = GAME_SRC.slice(GAME_SRC.indexOf('P.showMapSelectionPanel = function ('), GAME_SRC.indexOf('P.showSimpleMapModal = function ('));
        expect(body).not.toContain('mapPositions');                 // 旧的手写坐标表已删
        expect(body).not.toContain('SECT_POS');
        expect(body).toContain('this.metadata.worldMapLandmarks');
        expect(body).not.toContain('map-node-abs');                 // 圆圈节点
        expect(body).not.toContain('map-connection');               // 连线
        expect(body).toContain('world-map-fog');                    // 迷雾层
        // 宗门 pin：两种状态
        expect(body).toMatch(/\$\{inSect \? 'current' : 'sect-home'\}/);
        expect(body).toMatch(/onclick="\$\{inSect \? "[^"]*temp-map-modal[^"]*" : "game\.travelToMap\('sect'\)"\}"/);
        expect(body).toContain('宗门 = 回家（免费）');
        expect(GAME_SRC).toMatch(/game\.travelToMap\('\$\{t\}'\$\{portalOpts\(t\)\}\)/);
        // metadata：宗门 + 25 张野外图都有坐标（第四批 +15 新世界节点，坐标相对各世界页签底图，仍在 0~100 内），百分比在图内，都有图标 / 挖洞半径
        const lm = gameMetadata.worldMapLandmarks;
        expect(Object.keys(lm)).toEqual(expect.arrayContaining(['sect', ...Object.keys(gameMetadata.mapRealmRequirements)]));
        expect(Object.keys(lm)).toHaveLength(26);
        for (const [t, v] of Object.entries(lm)) {
            expect(v.x, t).toBeGreaterThanOrEqual(0); expect(v.x, t).toBeLessThanOrEqual(100);
            expect(v.y, t).toBeGreaterThanOrEqual(0); expect(v.y, t).toBeLessThanOrEqual(100);
            expect(v.icon, t).toMatch(/^[a-z0-9-]+$/);
            expect(v.radius, t).toBeGreaterThan(5); expect(v.radius, t).toBeLessThan(15);
            expect(['up', 'down'], v.label).toContain(v.label);
        }
        // 主岛内地标的 pin 图标不叠：中心距（按容器比例折算）≥ 7% 宽（≈ 84px @ 1200px；pin 图标 38px），标签靠 label 上/下分流。
        // 新世界节点画在各自世界页签的底图上（worldMapPages），和主岛不在同一张图，不参与主岛内两两距离
        const mainLm = Object.entries(lm).filter(([t]) => t === 'sect' || t.startsWith('xianxia-'));
        const pts = mainLm.map(([, v]) => v);
        for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
            const d = Math.hypot(pts[i].x - pts[j].x, (pts[i].y - pts[j].y) * 0.5625);
            expect(d, `${mainLm[i][0]} vs ${mainLm[j][0]}`).toBeGreaterThanOrEqual(7);
        }
    });

    it('亮亮场景回归（2026-12-28）：炼气六阶老档在宗门开世界地图 → 东海页签不锁（refreshMapDiscovery 固化派生发现）+ 页签齐全', () => {
        const g = mkGame(env);
        g.persistentState.player.realm = { currentRealm: 1, currentStage: 6, currentLevel: 1 };
        g.persistentState.player.discoveredMaps = ['sect', 'xianxia-mountain', 'xianxia-beach', 'xianxia-plains'];
        g.persistentState.player.waypoints = ['sect', 'xianxia-mountain', 'xianxia-beach', 'xianxia-plains'];
        g.isSectMap = vi.fn(() => true);
        g.showSimpleMapModal = vi.fn();
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        // 四个世界页签都渲染；东海页签不再是 locked（炼气 6 阶 ≥ 海雾列岛门槛 炼气 2 阶）
        expect(html).toContain('wm-tab-east');
        expect(html).not.toMatch(/wm-tab wm-tab-east[^>]*locked/);
        // 九幽门槛元婴3阶没到 → 页签在但锁定（不可点，提示找到入口解锁）
        expect(html).toMatch(/wm-tab wm-tab-nether[^>]*locked/);
        // 打开面板默认显示脚下世界：激活类在渲染时写死（innerHTML 里的 <script> 不执行，旧的运行时激活从未生效）
        expect(html).toMatch(/wm-page wm-page-main wm-page-active/);
        expect(html).toMatch(/wm-tab wm-tab-main wm-tab-active/);
    });

    it('世界地图宗门 pin（真实方法）：野外打开 → travelToMap(sect) 0 灵力成功并关弹窗；宗门里打开 → pin 是 current；主岛页 11 个 pin（野外 10 张图全在迷雾里也有星点）', () => {        const g = mkGame(env);
        g.showSimpleMapModal = vi.fn();
        g.isSectMap = vi.fn(() => false);                 // 在野外
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        expect(html).toMatch(/map-pin sect-home[^>]*onclick="game\.travelToMap\('sect'\)"/);
        expect(html).toMatch(/<i class="fa fa-home"><\/i>/);
        g.isSectMap = vi.fn(() => true);                  // 在宗门
        g.showMapSelectionPanel();
        const html2 = g.showSimpleMapModal.mock.calls[1][0];
        expect(html2).toMatch(/map-pin current[^>]*onclick="document\.getElementById\('temp-map-modal'\)\?\.remove\(\)"/);
        expect(html2).toMatch(/<span class="pin-name">📍 宗门<\/span>/);
        // 主岛页 10 个野外 pin + 1 宗门 = 11 个 .map-pin（迷雾里的也是 pin，只是 undiscovered；新世界 15 节点在各自页签）
        expect((html.match(/class="map-pin /g) || []).length).toBe(11);
        // mkGame 的 waypoints 只有山峰 → 海滩听说（山峰现在只邻海滩）；主岛其余 8 张在迷雾里
        expect((html.match(/class="map-pin undiscovered"/g) || []).length).toBe(8);
    });

    it('portalEntry 落点（真实方法）：点海滩尽头门弹面板 → 点平原 pin 的 onclick 带 entry:end（从哪来回哪去）；点别的图 / 再开面板 = 标记失效', () => {
        const g = mkGame(env);
        g.showSimpleMapModal = vi.fn();
        g.isSectMap = vi.fn(() => false);
        // 在海滩（index 8）尽头门点门：useMapPortal 真实实现（mapChapter.js）写 portalEntry = { which:'end', target:下一张图 }
        // （describe 级 env 没载 mapChapter.js → 单独补载，拿到真实 useMapPortal / getMapPortal 链）
        g.persistentState.currentBackgroundIndex = 8;                   // 海滩
        g.persistentState.mapChapter = { 'xianxia-beach': 4 };          // 最后一章（海滩扩章后 5 章）
        const chEnv = loadRealGame({ files: ['map.js', 'mapChapter.js'] });
        const chP = createGameInstance(chEnv.Game);
        g.getMapPortal = chP.getMapPortal;                              // useMapPortal 依赖（同文件）
        g.getNeighborMaps = chP.getNeighborMaps;
        g.getMapChapterCount = chP.getMapChapterCount;
        g.getCurrentChapterIndex = chP.getCurrentChapterIndex;
        g._chapterMapId = chP._chapterMapId;
        g._mapName = chP._mapName;
        g.useMapPortal = chP.useMapPortal;
        g.showMapSelectionPanel = g.__proto__.showMapSelectionPanel;    // 面板用真实实现消费标记
        g.useMapPortal('end');
        expect(g.transientState.portalEntry ?? null).toBeNull();        // 生成 HTML 时已消费
        const html = g.showSimpleMapModal.mock.calls[0][0];
        // end 门去下一张（平原）= 落那张图村口 = travelToMap 默认，不需要标记；全文不应出现 entry:'end'
        expect(html).not.toMatch(/entry: 'end'/);
        // start 门测试在下面；这里只验证 end 门标记被消费且不污染其它 pin
        // 没有标记（直接从按钮 / 面板入口打开）→ 同样裸调
        g.showMapSelectionPanel();
        const html2 = g.showSimpleMapModal.mock.calls[1][0];
        expect(html2).not.toMatch(/entry: 'end'/);
    });

    it('portalEntry 落点（真实方法·start 门）：点海滩村口门弹面板 → 点山峰 pin 的 onclick 带 entry:end（从哪来回哪去）', () => {
        const g = mkGame(env);
        g.showSimpleMapModal = vi.fn();
        g.isSectMap = vi.fn(() => false);
        g.persistentState.currentBackgroundIndex = 8;                   // 海滩
        g.persistentState.mapChapter = { 'xianxia-beach': 0 };          // 第 1 章 = 村口门
        const chEnv = loadRealGame({ files: ['map.js', 'mapChapter.js'] });
        const chP = createGameInstance(chEnv.Game);
        for (const k of ['getMapPortal', 'getNeighborMaps', 'getMapChapterCount', 'getCurrentChapterIndex', '_chapterMapId', '_mapName', 'useMapPortal']) g[k] = chP[k];
        g.showMapSelectionPanel = g.__proto__.showMapSelectionPanel;
        g.useMapPortal('start');
        const html = g.showSimpleMapModal.mock.calls[0][0];
        // start 门去上一张（山峰）：点山峰 pin = 落山峰尽头（从哪来回哪去）
        expect(html).toMatch(/game\.travelToMap\('xianxia-mountain', \{ entry: 'end' \}\)/);
        // 别的图不带
        expect(html).not.toMatch(/game\.travelToMap\('xianxia-plains', \{ entry/);
    });

    it('travelToMap(sect)：永远可进（不看境界）、0 灵力、不走相邻检查、不触发 onMapVisit、mapZone=0、调 onMapChanged', () => {
        const g = mkGame(env);
        g.persistentState.currentBackgroundIndex = 1;                  // 在山峰
        g.persistentState.player.energy = 0;                          // 没灵力也能回宗门
        g.persistentState.player.realm = { currentRealm: 0, currentStage: 1, currentLevel: 1 };
        g.persistentState.player.waypoints = [];                      // 没传送点也能回宗门
        expect(g.travelToMap(SECT)).toBe(true);
        expect(g.persistentState.currentBackgroundIndex).toBe(0);
        expect(g.persistentState.mapZone).toBe(0);
        expect(g.persistentState.player.energy).toBe(0);
        expect(g.onMapVisit).not.toHaveBeenCalled();
        expect(g.onMapChanged).toHaveBeenCalledTimes(1);
        expect(g.generateMiniMap).toHaveBeenCalledTimes(1);
        expect(g.addBattleLog).toHaveBeenCalledWith('回到 青云宗。');
    });

    it('传送落点 = 出入相接处 + 清续玩章节（2026-12-24 用户 bug：上次在海滩玩到第 3 章，山峰→海滩却出现在第 3 章图中间）：默认传送 → 目标图章节记忆清掉（getCurrentChapterIndex 回 0 = 第 1 章村口）', () => {
        const g = mkGame(env);
        g.persistentState.player.realm = { currentRealm: 0, currentStage: 1, currentLevel: 1 };
        g.persistentState.resources.spiritStones = 100;
        // 上次在海滩玩到第 3 章（续玩记忆）；海滩在 waypoints 里 = 已解锁（境界门槛不拦去过的图）
        g.persistentState.currentBackgroundIndex = 2;
        g.persistentState.mapChapter = { 'xianxia-beach': 2 };
        g.persistentState.player.waypoints = ['sect', 'xianxia-mountain', 'xianxia-beach'];
        // 山峰 → 海滩（普通传送，无 entry）
        g.persistentState.currentBackgroundIndex = 1;
        expect(g.travelToMap('xianxia-beach')).toBe(true);
        expect(g.persistentState.mapChapter['xianxia-beach']).toBeUndefined();  // 续玩记忆已清
        // 挂真实 getCurrentChapterIndex 验证落点：无记录 → 0（第 1 章村口）
        const chEnv = loadRealGame({ files: ['map.js', 'mapChapter.js'] });
        const chP = createGameInstance(chEnv.Game);
        g.getCurrentChapterIndex = chP.getCurrentChapterIndex;
        g._chapterMapId = chP._chapterMapId;
        g.getMapChapterCount = chP.getMapChapterCount;
        g._mapName = chP._mapName;
        expect(g.getCurrentChapterIndex()).toBe(0);
    });

    it('传送落点 entry:"end" = 尽头相接处：章节写最后一章、mapZone 2、mapAtEnd（从下一张图村口门回来「从哪来回哪去」）', () => {
        const g = mkGame(env);
        g.persistentState.currentBackgroundIndex = 1;                       // 在山峰
        g.persistentState.player.realm = { currentRealm: 0, currentStage: 1, currentLevel: 1 };
        g.persistentState.player.waypoints = ['sect', 'xianxia-mountain', 'xianxia-beach'];
        g.persistentState.resources.spiritStones = 100;
        const chEnv = loadRealGame({ files: ['map.js', 'mapChapter.js'] }); // 真实章节数（海滩扩章后 5 章）
        const chP = createGameInstance(chEnv.Game);
        g.getMapChapterCount = chP.getMapChapterCount;
        g._chapterMapId = chP._chapterMapId;
        g._mapName = chP._mapName;
        expect(g.travelToMap('xianxia-beach', { entry: 'end' })).toBe(true);
        expect(g.persistentState.mapChapter['xianxia-beach']).toBe(4);      // 最后一章（下标 4 = 第 5 章，扩章后）
        expect(g.persistentState.mapZone).toBe(2);
        expect(g.persistentState.mapAtEnd).toBe(true);
    });

    it('travelToMap(山峰, {fromSect:true})：从宗门出发不限相邻、免费（2026-12-23 传送改灵石计价，宗门出发不扣钱）；境界门槛仍然生效', () => {
        const g = mkGame(env);
        // 武者 0 → 山峰 realm 0：可进
        g.persistentState.resources.spiritStones = 100;
        expect(g.travelToMap('xianxia-mountain', { fromSect: true })).toBe(true);
        expect(g.persistentState.resources.spiritStones).toBe(100);    // 宗门出发免费
        expect(g.persistentState.currentBackgroundIndex).toBe(1);
        expect(g.onMapVisit).toHaveBeenCalledWith('xianxia-mountain');  // 野外图正常触发首次访问
        // 武者 0 → 森林 realm 4：不可进（境界门槛不被 fromSect 绕过）
        g.persistentState.currentBackgroundIndex = 0;
        expect(g.travelToMap('xianxia-forest', { fromSect: true })).toBe(false);
        expect(g.persistentState.currentBackgroundIndex).toBe(0);
        expect(g.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('境界不足'));
    });

    it('getTeleportCost：按 mapConnections 最短路计价（相邻 20 / 跨 1 图 30 / 宗门与传送点与同图 0 / 宗门出发减半 / 无路径兜底 60）', () => {
        const g = mkGame(env);
        g.persistentState.currentBackgroundIndex = 1;                  // 山峰
        // 山峰 → 海滩相邻 = 1 步 = 20
        expect(g.getTeleportCost('xianxia-beach')).toBe(20);
        // 山峰 → 平原 = 2 步 = 30
        expect(g.getTeleportCost('xianxia-plains')).toBe(30);
        // 回宗门 = 0；同图 = 0
        expect(g.getTeleportCost('sect')).toBe(0);
        expect(g.getTeleportCost('xianxia-mountain')).toBe(0);
        // 宗门出发减半（向上取整）：山峰→仙境 6 步 70 → 35
        expect(g.getTeleportCost('xianxia-heaven', { fromSect: true })).toBe(35);
        // 传送点免费（travelToMap 的 free 分支）
        expect(g.getTeleportCost('xianxia-heaven', { free: true })).toBe(0);
        // 邻接表没连的图兜底 60（临时断开连接表）
        const saved = g.metadata.mapConnections;
        g.metadata.mapConnections = {};
        expect(g.getTeleportCost('xianxia-beach')).toBe(60);
        g.metadata.mapConnections = saved;
        // 灵石不足 → false + 提示，不切图
        g.persistentState.currentBackgroundIndex = 1;
        g.persistentState.player.realm = { currentRealm: 5, currentStage: 1, currentLevel: 1 };
        g.persistentState.resources.spiritStones = 5;
        expect(g.travelToMap('xianxia-heaven')).toBe(false);
        expect(g.persistentState.currentBackgroundIndex).toBe(1);
        expect(g.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('灵石不足'));
    });

    it('野外图之间直接走（无 fromSect）：2026-12-23 起不限相邻；传送改灵石按距离计价（山峰 → 仙境 6 站 70 灵石）', () => {
        const g = mkGame(env);
        g.persistentState.currentBackgroundIndex = 1;                  // 山峰
        g.persistentState.player.realm = { currentRealm: 5, currentStage: 1, currentLevel: 1 };   // 化神：境界全通
        g.persistentState.resources.spiritStones = 200;
        expect(g.travelToMap('xianxia-heaven')).toBe(true);           // 不再限相邻：直达
        // 山峰→仙境最短路：mountain→beach→plains→canyon→desert→cave→heaven = 6 步 = 10 + 10×6 = 70
        expect(g.persistentState.resources.spiritStones).toBe(130);
        // 仙境 → 海滩（heaven→cave→desert→canyon→plains→beach = 5 步 = 60）
        const r = g.travelToMap('xianxia-beach');
        expect(r, JSON.stringify(g.addBattleLog.mock.calls.slice(-3))).toBe(true);
        expect(g.persistentState.resources.spiritStones).toBe(70);
    });

    it('travelToMap 的选项：fromSect 等价于 bypassAdjacentCheck + waypoint 的灵力规则，但 teleportType 不伪装成 waypoint（日志文案区分）', () => {
        const g = mkGame(env);
        expect(g.travelToMap('xianxia-mountain', { fromSect: true })).toBe(true);
        expect(g.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('宗门'));
    });

    it('新号出生在宗门：persistentState 初始 currentBackgroundIndex = 0 且 mapBackgrounds[0] 是 sect', () => {
        expect(GAME_SRC).toMatch(/currentBackgroundIndex:\s*0,/);
        expect(gameMetadata.mapBackgrounds[0].type).toBe(SECT);
    });

    it('_normalizePlayerInventory：waypoints 兜底补宗门和山峰', () => {
        const g = mkGame(env);
        g.persistentState.player.inventory = [];
        g.persistentState.player.waypoints = [];
        g._normalizePlayerInventory();
        expect(g.persistentState.player.waypoints).toContain(SECT);
        expect(g.persistentState.player.waypoints).toContain('xianxia-mountain');
    });

    it('teleportToWaypoint(sect)：永远成功——_normalizePlayerInventory 会幂等补宗门传送点（宗门是家，不存在"没解锁"）', () => {
        const g = mkGame(env);
        g.persistentState.currentBackgroundIndex = 1;
        g.persistentState.player.inventory = [];
        g.persistentState.player.waypoints = ['xianxia-mountain'];
        expect(g.teleportToWaypoint(SECT)).toBe(true);
        expect(g.persistentState.player.waypoints[0]).toBe(SECT);
        // 对照：野外图没解锁就是没解锁
        g.persistentState.currentBackgroundIndex = 1;
        g.persistentState.player.waypoints = ['sect', 'xianxia-mountain'];
        g.persistentState.player.realm = { currentRealm: 5, currentStage: 1, currentLevel: 1 };
        expect(g.teleportToWaypoint('xianxia-forest')).toBe(false);
    });
});

describe('宗门 · map.js：不刷怪', () => {
    it('createEnemyDistribution：当前图是宗门 → 三段全空、boss=0、elite=0（generateMiniMap / refreshZoneIfEmpty 都从这拿分布，自然什么都不放）', () => {
        const body = MAP_SRC.slice(MAP_SRC.indexOf('\nEndlessCultivationGame.prototype.createEnemyDistribution = function'));
        expect(body.slice(0, 400)).toMatch(/isSectMap\(\)[\s\S]{0,160}?boss: 0, elite: 0, zones: \[\[\], \[\], \[\]\]/);
    });
    it('forceSpawnQuestBoss：宗门 → 不刷任务 BOSS，提示去野外', () => {
        const body = MAP_SRC.slice(MAP_SRC.indexOf('\nEndlessCultivationGame.prototype.forceSpawnQuestBoss = function'));
        expect(body.slice(0, 500)).toMatch(/isSectMap\(\)[\s\S]{0,200}?return false/);
    });
    it('refreshZoneIfEmpty：空分布 → return false（宗门站在原地 / 跨段都不刷）', () => {
        const body = MAP_SRC.slice(MAP_SRC.indexOf('\nEndlessCultivationGame.prototype.refreshZoneIfEmpty = function'));
        // 2026-12-19 章节化后分布优先走 createChapterDistribution（多一行三元），窗口 600 → 900
        expect(body.slice(0, 900)).toMatch(/if \(!types\.length\) return false/);
        // 行为锁定（不靠字符窗口）：挂了 mapChapter.js 的真实实例，宗门里跨段 / 站原地都不刷
        const env = loadRealGame({ files: ['map.js', 'mapChapter.js'] });
        const g = createGameInstance(env.Game);
        g.metadata = { enemyTypes: [], mapEnemyMapping: {}, mapBackgrounds: [{ type: 'sect' }], mapRealmRequirements: {}, mapChapters: {} };
        g.persistentState = { currentBackgroundIndex: 0, mapChapter: {}, clearedChapters: {}, player: { level: 1 } };
        g.transientState = { sceneMonsters: [] };
        g.mapScene = { PLAYER_BOUNDARY: 117 };
        g.isSectMap = () => true;
        g.renderMiniMap = () => {};
        g.updateMapBackground = () => {};
        expect(g.refreshZoneIfEmpty(0)).toBe(false);
        expect(g.refreshZoneIfEmpty(2)).toBe(false);
        expect(g.transientState.sceneMonsters).toHaveLength(0);
        g.generateMiniMap();   // 全图生成同样为空（宗门无怪）
        expect(g.transientState.sceneMonsters).toHaveLength(0);
    });
    it('getSpawnX：宗门出生在掌门前（-4）——离掌门 ≤ nearRange（出生就高亮掌门）、离掌门以外最近建筑 > nearRange（不双亮）；野外仍是村口 -108', () => {
        const env = loadRealGame({ files: ['map.js'] });
        const g = createGameInstance(env.Game);
        g.metadata = gameMetadata;
        g.persistentState = { currentBackgroundIndex: 0, mapZone: 0 };
        const near = gameMetadata.sect.nearRange;
        const spawnX = g.getSpawnX(117, 0);
        expect(spawnX).toBe(-4);
        expect(Math.abs(spawnX - 0)).toBeLessThanOrEqual(near);
        // 不双亮：出生点到「掌门以外最近建筑」的距离要 > nearRange（修炼室现在在 -18，别写死坐标）
        const others = gameMetadata.sect.features.filter(f => f.id !== 'master');
        const nearest = Math.min(...others.map(f => Math.abs(spawnX - f.x)));
        expect(nearest).toBeGreaterThan(near);
        g.persistentState.currentBackgroundIndex = 1;
        expect(g.getSpawnX(117, 0)).toBe(-108);
    });
});

describe('宗门 · 周边系统', () => {
    it('dailyQuest visit_map：不会选中宗门', () => {
        expect(DAILY_SRC).toMatch(/visit_map[\s\S]{0,600}?isUnlocked && !m\.isCurrent && !isSect\(m\.type\)/);
    });
    it('qart.js MAP_ART.sect：青云宗自己的三段图（map-sect-1/2/3.webp），无 placeholder 标记，walk/heroH/minimap 齐全', () => {
        const sect = QART_SRC.slice(QART_SRC.indexOf("'sect': {"), QART_SRC.indexOf("'xianxia-mountain': {"));
        expect(sect).toContain("'Images/qstyle/map-sect-1.webp'");
        expect(sect).toContain("'Images/qstyle/map-sect-2.webp'");
        expect(sect).toContain("'Images/qstyle/map-sect-3.webp'");
        expect(sect).not.toContain('map-snow');            // 不再借山峰
        expect(sect).not.toContain('placeholder');
        expect(sect).toMatch(/walk:\s*\{/);
        expect(sect).toMatch(/heroH:\s*\{/);
        expect(sect).toMatch(/minimap:\s*\[/);
    });
    it('index.html：#sect-feature-layer（pointer-events none）+ #return-sect-btn', () => {
        expect(INDEX_SRC).toMatch(/id="sect-feature-layer"[^>]*pointer-events-none/);
        expect(INDEX_SRC).toMatch(/id="return-sect-btn"/);
    });
    it('index.html 脚本顺序：game-metadata.js 在 game.js 之前', () => {
        expect(INDEX_SRC.indexOf('game-metadata.js')).toBeLessThan(INDEX_SRC.indexOf('src="game.js"') === -1 ? INDEX_SRC.indexOf('"game.js"') : INDEX_SRC.indexOf('src="game.js"'));
    });
});
