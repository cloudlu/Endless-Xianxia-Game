/**
 * map.js —— 真实 EndlessCultivationGame.prototype 上的地图逻辑（vm 沙箱加载 map.js，取真实原型方法）
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。原文件名 scrollLayout.test.js（按主题命名），2026-12-16 改名。
 * qmap.js（副本地形）的测试在 tests/map/qmap.test.js。
 *
 * 覆盖：
 *   - getEnemyZonePool：种族分区（配置优先 / 未配置三等分 / 越界钳位 / 过滤不存在的怪）
 *   - generateMiniMap：确定性（两次布局坐标一致）、区域 → 种族对应、BOSS 只在右段
 *   - mapEnemyZones（真实 metadata）/ refreshZoneIfEmpty / renderMiniMap / restoreMapScene / onMapChanged /
 *     persistentState.mapZone / 碰撞与寻路 / forceSpawnQuestBoss / 飞行怪（数据驱动）
 *
 * map.js 是无 export 的浏览器全局脚本，这里用 vm 在沙箱里加载。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createMockGame } from '../utils/TestHelper.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadGameSrc } from '../utils/loadGameSrc.js';
import gameMetadata from '../../game-metadata.js';

// 加载真实 sizes.js：浏览器全局脚本，沙箱里给个 module 让它导出
function loadRealSizes() {
    const sandbox = { console, Math };
    sandbox.module = { exports: {} };
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(new URL('../../sizes.js', import.meta.url), 'utf8'), sandbox, { filename: 'sizes.js' });
    return sandbox.module.exports;
}

// mapChapter.js 的原型（浏览器全局脚本，依赖 EndlessCultivationGame 构造函数名）；给需要章节判断的 map.js 方法用
function loadChapterPrototype() {
    const CE = loadCombatEngine();
    const sandbox = { console, Math, Date, SIZES: loadRealSizes(), EndlessCultivationGame: function () {}, CombatEngine: CE, window: { CombatEngine: CE } };
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(new URL('../../mapChapter.js', import.meta.url), 'utf8'), sandbox, { filename: 'mapChapter.js' });
    return sandbox.EndlessCultivationGame.prototype;
}

// 真实 CombatEngine.js（createEnemy / rollEnemyLevel 的随机源 CombatEngine.rand()；经典脚本挂 window.CombatEngine）
function loadCombatEngine() {
    const s = { window: {}, Math, Number, Object, Array };
    vm.createContext(s);
    vm.runInContext(readFileSync(new URL('../../src/combat/CombatEngine.js', import.meta.url), 'utf8'), s, { filename: 'CombatEngine.js' });
    return s.window.CombatEngine;
}

// map 系 4 文件（2026-12-29 拆分 TODO L116）：map.js 场景生命周期最先，spawn/minimap/nav 只往其原型挂方法。
// 顺序与 index.html / loadRealGame 一致；文件名透传给 vm.runInContext 的堆栈。
const MAP_FILES = ['map.js', 'map-spawn.js', 'map-minimap.js', 'map-nav.js'];
function runMapFiles(ctx) {
    for (const f of MAP_FILES) vm.runInContext(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), ctx, { filename: f });
}

// generateMiniMap 用到的、map.js 原型上的纯逻辑方法（不碰渲染库/DOM）
const MAP_METHODS = ['generateMiniMap', '_placeZoneMonsters', 'getZoneBounds', 'zoneOfX', '_mapBoundary', 'getSpawnX', '_recordMapZone', 'onPlayerZoneChanged', 'refreshZoneIfEmpty', 'refreshSceneEnemies', 'createEnemyDistribution', 'createEnemy', 'getEnemyZonePool', 'renderMiniMap', 'onMiniMapClick', 'highlightMiniMapBoss', 'saveMapState', 'restoreMapScene', '_disposeSceneShells', 'onMapChanged', '_dist', 'checkSceneMonsterCollision', 'checkCollision', 'findPath', 'forceSpawnQuestBoss', 'registerObstacle'];

const ENEMY_TYPES = ['雪原狼', '冰原熊', '山精', '山魈', '山妖', '岩怪', '石精', '神雕', '麒麟', '冰霜巨人']
    .map((name, i) => ({ name, id: 'e' + i, baseHp: 10, baseAttack: 1, baseDefense: 1, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-skull' }));

function loadMap() {
    // 最小 DOM：#minimap-canvas（记录 2D 绘制调用）+ #mini-map-popup（可见）
    const drawCalls = [];
    const ctx2d = new Proxy({}, {
        get(_, prop) {
            if (prop === 'createLinearGradient') return () => ({ addColorStop: (...a) => { drawCalls.push(['addColorStop', ...a]); } });
            return (...args) => { drawCalls.push([prop, ...args]); };
        },
        set(_, prop, v) { drawCalls.push(['set:' + String(prop), v]); return true; }
    });
    const canvas = { width: 640, height: 128, getContext: () => ctx2d, getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 64 }) };
    const popup = { hidden: false, classList: { contains: cls => popup.hidden } };
    // 任何「攻击按钮」类 DOM 都不该被 checkSceneMonsterCollision 直接碰（L2 ② 后按钮亮起只由 showEnemyInfo 负责）
    const attackBtn = { hidden: true, classList: { add: vi.fn(), remove: vi.fn() }, onclick: null };
    const pendingTimers = [];
    const ctx = {
        console, Math, JSON, Date, performance,
        // setTimeout 记录但不立即执行：测试要断言 restoreMapScene 不依赖延迟回调（延迟恢复位置会让镜头先回出生点再滑过来）
        setTimeout: (fn) => { pendingTimers.push(fn); return 0; },
        document: {
            getElementById: id => (id === 'minimap-canvas' ? canvas : id === 'mini-map-popup' ? popup : id === 'enemy-attack-btn' ? attackBtn : null),
            querySelector: () => null, querySelectorAll: () => []
        },
        requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
        EndlessCultivationGame: function EndlessCultivationGame() {},
        // 直接加载真实 sizes.js（不手抄常量）：MAP_HALF_WIDTH / GROUND_Y / 碰撞阈值只有一份真相源
        SIZES: loadRealSizes(),
    };
    // 真实 EnemyScaling.js（createEnemy 的怪物标尺，浏览器里由 index.html 挂到 window；和源码一致走 window.X 取）
    const ES = (() => {
        const s = { window: {}, Math, Number, Object, Array };
        vm.createContext(s);
        vm.runInContext(readFileSync(new URL('../../src/combat/EnemyScaling.js', import.meta.url), 'utf8'), s, { filename: 'EnemyScaling.js' });
        return s.window.EnemyScaling;
    })();
    const CE = loadCombatEngine();
    ctx.window = { EnemyScaling: ES, CombatEngine: CE };
    ctx.CombatEngine = CE;   // 源码裸引用查 sandbox 顶层（vm 全局），window.X 是浏览器形状的镜像
    vm.createContext(ctx);
    runMapFiles(ctx);   // 4 文件连载（map → spawn/minimap/nav）
    const P = ctx.EndlessCultivationGame.prototype;
    P.__drawCalls = drawCalls;   // 测试可读取小地图绘制调用
    P.__canvas = canvas;
    P.__popup = popup;
    P.__pendingTimers = pendingTimers;
    P.__attackBtn = attackBtn;
    P.__EnemyScaling = ES;
    return P;
}

// 把 map.js 的纯逻辑方法挂到 mock game 上（createMockGame 没有加载 map.js 原型）
function withMapMethods(game, P) {
    for (const name of MAP_METHODS) game[name] = P[name];
    return game;
}

describe('卷轴地图 · getEnemyZonePool', () => {
    const P = loadMap();
    let game;
    beforeEach(() => {
        game = createMockGame();
        game.metadata = {
            enemyTypes: ENEMY_TYPES,
            mapEnemyMapping: { 'xianxia-mountain': ENEMY_TYPES.map(e => e.name), 'plain': ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }
        };
    });

    it('未配置 mapEnemyZones 的地图：按 mapEnemyMapping 顺序三等分', () => {
        const p0 = P.getEnemyZonePool.call(game, 'plain', 0);
        const p1 = P.getEnemyZonePool.call(game, 'plain', 1);
        const p2 = P.getEnemyZonePool.call(game, 'plain', 2);
        expect(p0).toEqual(['a', 'b', 'c']);
        expect(p1).toEqual(['d', 'e', 'f']);
        expect(p2).toEqual(['g']);
        // 三段并集 = 全集，且互不重叠
        expect(new Set([...p0, ...p1, ...p2]).size).toBe(7);
    });

    it('配置了 mapEnemyZones 的地图：优先用配置', () => {
        game.metadata.mapEnemyZones = { 'xianxia-mountain': [['雪原狼', '冰原熊'], ['山精', '山魈', '山妖'], ['神雕', '麒麟', '冰霜巨人']] };
        expect(P.getEnemyZonePool.call(game, 'xianxia-mountain', 0)).toEqual(['雪原狼', '冰原熊']);
        expect(P.getEnemyZonePool.call(game, 'xianxia-mountain', 1)).toEqual(['山精', '山魈', '山妖']);
        expect(P.getEnemyZonePool.call(game, 'xianxia-mountain', 2)).toEqual(['神雕', '麒麟', '冰霜巨人']);
    });

    it('配置里引用了 enemyTypes 不存在的怪会被过滤掉', () => {
        game.metadata.mapEnemyZones = { 'xianxia-mountain': [['雪原狼', '打错的怪'], ['山精'], ['麒麟']] };
        expect(P.getEnemyZonePool.call(game, 'xianxia-mountain', 0)).toEqual(['雪原狼']);
    });

    it('zone 越界会被钳位到 0..2；未知地图返回空池', () => {
        game.metadata.mapEnemyZones = { 'xianxia-mountain': [['雪原狼'], ['山精'], ['麒麟']] };
        expect(P.getEnemyZonePool.call(game, 'xianxia-mountain', 7)).toEqual(['麒麟']);
        expect(P.getEnemyZonePool.call(game, 'xianxia-mountain', -1)).toEqual(['雪原狼']);
        expect(P.getEnemyZonePool.call(game, 'no-such-map', 0)).toEqual([]);
    });
});

describe('卷轴地图 · generateMiniMap 布局', () => {
    const P = loadMap();
    let game;
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.metadata = {
            enemyTypes: ENEMY_TYPES,
            mapEnemyMapping: { 'xianxia-mountain': ENEMY_TYPES.map(e => e.name) },
            mapEnemyZones: { 'xianxia-mountain': [['雪原狼', '冰原熊'], ['山精', '山魈', '山妖', '岩怪', '石精'], ['神雕', '麒麟', '冰霜巨人']] },
            mapBackgrounds: [{ type: 'xianxia-mountain', name: '仙侠山峰' }],
            mapRealmRequirements: { 'xianxia-mountain': { realm: 0 } }
        };
        game.persistentState = { currentBackgroundIndex: 0, player: { level: 1, realm: { currentRealm: 0 } } };
        game.transientState = { sceneMonsters: [] };
        game.mapScene = { PLAYER_BOUNDARY: 117, SKY_SIZE: 10 };
        game.calculateTotalLevel = () => 1;
        game.calculateEnemyCombatPower = () => 1;
        game.calculatePlayerCombatPower = () => 1;
        game.getEnemyCategory = () => null;
        game.updateMapBackground = () => {};
    });

    const runLayout = () => {
        game.transientState.sceneMonsters = [];
        P.generateMiniMap.call(game);
        return game.transientState.sceneMonsters.map(m => ({ col: m.cellIndex % 7, x: m.position.x, z: m.position.z, base: m.baseName, boss: m.isBoss, elite: m.isElite, zone: m.zone }));
    };

    it('布局是确定性的：两次生成的坐标完全一致', () => {
        const a = runLayout();
        const b = runLayout();
        expect(a.length).toBeGreaterThan(0);
        expect(a.map(m => [m.zone, m.x, m.z, m.boss, m.elite])).toEqual(b.map(m => [m.zone, m.x, m.z, m.boss, m.elite]));
    });

    it('每段只出该区域的种族，BOSS 只在右段（x ≥ 39）', () => {
        const zones = game.metadata.mapEnemyZones['xianxia-mountain'];
        const layout = runLayout();
        for (const m of layout) {
            expect(zones[m.zone]).toContain(m.base);
            if (m.boss) expect(m.x).toBeGreaterThanOrEqual(39);
        }
        const bosses = layout.filter(m => m.boss);
        expect(bosses.length).toBeGreaterThan(0);
        expect(bosses.every(m => m.zone === 2)).toBe(true);
        expect(bosses.every(m => zones[2].includes(m.base))).toBe(true);
    });

    it('每只怪带 zone 字段，且和 x 三等分的段边界一致（对齐 3 段背景图）', () => {
        for (const m of runLayout()) {
            expect([0, 1, 2]).toContain(m.zone);
            expect(m.zone).toBe(m.x < -39 ? 0 : m.x < 39 ? 1 : 2);
        }
    });

    it('getZoneBounds：三段各占 1/3（−117..−39 / −39..39 / 39..117）；越界钳位', () => {
        expect(P.getZoneBounds.call(game, 0, 117)).toEqual([-117, -39]);
        expect(P.getZoneBounds.call(game, 1, 117)).toEqual([-39, 39]);
        expect(P.getZoneBounds.call(game, 2, 117)).toEqual([39, 117]);
        expect(P.getZoneBounds.call(game, 7, 117)).toEqual([39, 117]);
        expect(P.getZoneBounds.call(game, -1, 90)).toEqual([-90, -30]);
    });

    it('mapScene 存在但没带 PLAYER_BOUNDARY 时回退到 SIZES，不能算出 NaN', () => {
        game.mapScene = { player: {} };
        expect(P.getZoneBounds.call(game, 1)).toEqual([-39, 39]);
        expect(P.getSpawnX.call(game)).toBe(-108);
        game.mapScene = null;
        expect(P.getSpawnX.call(game)).toBe(-108);
    });

    it('getSpawnX(zone)：重新登录落在"上次所在段的开头"——左段村口不变，中/右段 = 段左边界 + 7，z 在中间', () => {
        const [z0, z1, z2] = [P.getZoneBounds.call(game, 0), P.getZoneBounds.call(game, 1), P.getZoneBounds.call(game, 2)];
        expect(P.getSpawnX.call(game, undefined, 0)).toBe(-108);
        expect(P.getSpawnX.call(game, undefined, 0)).toBe(P.getSpawnX.call(game));            // 不传 zone = 村口（旧行为）
        expect(P.getSpawnX.call(game, undefined, 1)).toBeCloseTo(z1[0] + 7, 10);
        expect(P.getSpawnX.call(game, undefined, 2)).toBeCloseTo(z2[0] + 7, 10);
        // 非法 / 越界 zone 一律回村口（存档被改坏也不崩）
        for (const bad of [3, -1, 1.5, NaN, '1', null, undefined]) expect(P.getSpawnX.call(game, undefined, bad)).toBe(-108);
        // 非标准边界等比缩放
        expect(P.getSpawnX.call(game, 90, 2)).toBeCloseTo(30 + 7 * 90 / 117, 10);
    });

    it('每段开头 17 单位是入口带（不放怪）：登录 / 跨段进来有一段安全区，第一只怪离登录点 ≥ 10 单位', () => {
        const layout = runLayout();
        for (let z = 0; z < 3; z++) {
            const [zx0] = P.getZoneBounds.call(game, z);
            const first = Math.min(...layout.filter(m => m.zone === z).map(m => m.x));
            expect(first, `zone ${z}`).toBeGreaterThanOrEqual(zx0 + 17);
            expect(first - P.getSpawnX.call(game, undefined, z)).toBeGreaterThanOrEqual(10);
        }
        // 左段仍然是 8 只（入口带没把怪挤出去），且右段 BOSS 最多时相邻怪仍不叠
        expect(layout.filter(m => m.zone === 0).length).toBe(8);
    });

    it('三段怪数 = 8 / 8 / 8，不再是一张图 43 只', () => {
        const layout = runLayout();
        const count = z => layout.filter(m => m.zone === z).length;
        expect([count(0), count(1), count(2)]).toEqual([8, 8, 8]);
        expect(layout.length).toBe(24);
    });

    it('相邻两只怪（不分排）水平间距 ≥ 6.2 单位（= 一个立绘宽），前后排不会叠成一团', () => {
        // 卷轴地图 z 方向屏幕压缩大（x 24px/单位，z 1.9px/单位），x 间距不够时后排会被前排挡住
        for (let z = 0; z < 3; z++) {
            const xs = runLayout().filter(m => m.zone === z && !m.boss).map(m => m.x).sort((a, b) => a - b);
            for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(6.2);
        }
    });

    it('两排（上/下）的 z 中心差 ≥ 55 单位（屏幕 ≈ 100px，接近一个立绘高）', () => {
        for (let z = 0; z < 3; z++) {
            const list = runLayout().filter(m => m.zone === z && !m.boss);
            const top = list.filter(m => m.z < 0), bottom = list.filter(m => m.z >= 0);
            const avg = a => a.reduce((s, m) => s + m.z, 0) / a.length;
            expect(avg(bottom) - avg(top)).toBeGreaterThanOrEqual(55);
        }
    });

    it('没有任何两只怪站在同一点', () => {
        const pts = runLayout().map(m => `${m.x.toFixed(3)},${m.z.toFixed(3)}`);
        expect(new Set(pts).size).toBe(pts.length);
    });

    it('出生点在左段（第 1 段画的就是入口/村口）：出生点右边 12 单位内没有怪，怪从缓冲带之后开始', () => {
        const layout = runLayout();
        const spawnX = P.getSpawnX.call(game);
        expect(spawnX).toBeLessThan(-39);                                    // 在左段
        expect(spawnX).toBeGreaterThanOrEqual(-117 + 8);                     // 离左边界 ≥ 8 单位（立绘站得下）
        // 出生点 → 缓冲带右端 没有怪
        expect(layout.filter(m => m.x < spawnX + 12)).toEqual([]);
        // 左段有怪，且都在出生点右侧
        const left = layout.filter(m => m.zone === 0);
        expect(left.length).toBe(8);
        expect(left.every(m => m.x > spawnX + 12)).toBe(true);
    });

    it('中段不再留空（出生点不在中段了）：中段的怪铺满整段', () => {
        const mid = runLayout().filter(m => m.zone === 1);
        expect(mid.some(m => Math.abs(m.x) < 5)).toBe(true);
    });

    it('所有怪物都在边界内', () => {
        const B = 117;
        for (const m of runLayout()) {
            expect(m.x).toBeGreaterThanOrEqual(-B);
            expect(m.x).toBeLessThanOrEqual(B);
            expect(m.z).toBeGreaterThanOrEqual(-B);
            expect(m.z).toBeLessThanOrEqual(B);
        }
    });

    it('右段怪给右边界贴地传送阵让位（法阵占 [106,116]，见 qchapter.js::PORTAL_DIAMETER = 10）：怪立绘右缘 < 法阵左缘 106', () => {
        const right = runLayout().filter(m => m.zone === 2);
        expect(right.length).toBe(8);
        // 普通怪半宽上限 2.0、BOSS 3.9（与 map.js::_placeZoneMonsters 同一组保守值）：BOSS 中心 ≤ 102.1，立绘右缘 ≤ 106
        for (const m of right) {
            const half = m.boss ? 3.9 : 2.0;
            expect(m.x).toBeLessThanOrEqual(102.15);
            expect(m.x + half).toBeLessThanOrEqual(106.05);
        }
        // BOSS 都在普通怪右边，最右一只贴法阵左侧，不压进法阵 x 带
        const boss = right.filter(m => m.boss);
        const normal = right.filter(m => !m.boss);
        expect(boss.length).toBeGreaterThanOrEqual(1);
        expect(Math.min(...boss.map(m => m.x))).toBeGreaterThan(Math.max(...normal.map(m => m.x)));
    });

    it('总数 = 三段分布之和（没有怪在布局过程中丢失）', () => {
        const d = game.createEnemyDistribution();
        const expected = d.zones.flat().length;
        expect(runLayout().length).toBe(expected);
    });

    it('分布随境界变化：高境界更多 BOSS，BOSS 不超过右段容量', () => {
        const d0 = game.createEnemyDistribution();
        game.metadata.mapRealmRequirements = { 'xianxia-mountain': { realm: 5 } };
        const d5 = game.createEnemyDistribution();
        expect(d5.boss).toBeGreaterThan(d0.boss);
        expect(d5.elite).toBeGreaterThan(d0.elite);
        expect(d5.zones[2].length).toBe(8);
        expect(d5.zones.flat().length).toBe(24);
    });
});

describe('卷轴地图 · mapEnemyZones（真实 metadata）', () => {
    const P = loadMap();
    it('主岛 10 张地图都配了 3 段分区（= 第 1 章）；每段是 mapEnemyMapping 的子集，各章并集 = mapping；名字都在 enemyTypes 里', async () => {
        const md = (await import('../../game-metadata.js')).default;
        const maps = Object.keys(md.mapEnemyMapping).filter(k => k.startsWith('xianxia-'));
        expect(maps.length).toBe(10);
        const typeNames = new Set(md.enemyTypes.map(e => e.name));
        for (const key of maps) {
            const all = md.mapEnemyMapping[key];
            const zones = md.mapEnemyZones[key];
            expect(zones, key).toBeDefined();
            expect(zones.length, key).toBe(3);
            expect(zones, `${key} 第 1 章应与 mapEnemyZones 一致`).toEqual(md.mapChapters[key][0].zones);
            const union = new Set(md.mapChapters[key].flatMap(c => c.zones.flat()));
            expect(all.filter(n => !union.has(n)), `${key} 未分区的怪`).toEqual([]);
            expect(zones.flat().filter(n => !all.includes(n)), `${key} 分区里多出的怪`).toEqual([]);
            for (const n of zones.flat()) expect(typeNames.has(n), `${key}/${n}`).toBe(true);
            // 右段至少 1 只（右段是 BOSS 区，布点时 BOSS 只从右段选）
            expect(zones[2].length, key).toBeGreaterThan(0);
        }
    });

    it('主岛内没有任何怪跨地图共用（90 只，每张地图独有）；新世界图的世界内共享是设计契约，worldExpansion.test.js 另锁', async () => {
        const md = (await import('../../game-metadata.js')).default;
        const seen = new Map();
        const dup = [];
        for (const [key, all] of Object.entries(md.mapEnemyMapping)) {
            if (!key.startsWith('xianxia-')) continue;   // 只锁主岛
            for (const n of all) {
                if (seen.has(n)) dup.push(`${n}: ${seen.get(n)} / ${key}`);
                else seen.set(n, key);
            }
        }
        expect(dup).toEqual([]);
        expect(seen.size).toBe(90);   // 2026-12-26 风魔收编峡谷（第 90 只）
    });

    it('真实数据：10 张野外图 × 6 个境界，每段相邻怪 x 间距 ≥ 6.2、两排 z 差 ≥ 55、出生点缓冲带内无怪；宗门 0 只', async () => {
        const md = (await import('../../game-metadata.js')).default;
        for (const realm of [0, 3, 5]) {   // 武者 / 金丹（BOSS 开始占位多）/ 化神（BOSS 最多）
            for (const bg of md.mapBackgrounds) {
                const g = withMapMethods(createMockGame(), P);
                g.metadata = {
                    enemyTypes: md.enemyTypes, mapEnemyMapping: md.mapEnemyMapping, mapEnemyZones: md.mapEnemyZones,
                    mapBackgrounds: [bg], mapRealmRequirements: { [bg.type]: { realm } }
                };
                g.persistentState = { currentBackgroundIndex: 0, player: { level: 1, realm: { currentRealm: realm } } };
                g.calculateTotalLevel = () => 1; g.calculateEnemyCombatPower = () => 1; g.calculatePlayerCombatPower = () => 1; g.getEnemyCategory = () => null;
                g.updateMapBackground = () => {}; g.renderMiniMap = () => {};
                // 宗门（无怪枢纽）：mock 没挂 game.js 的 isSectMap，这里按 type 补一个，走 createEnemyDistribution 的短路分支
                if (bg.type === 'sect') g.isSectMap = () => true;
                P.generateMiniMap.call(g);
                const tag = `${bg.type}/r${realm}`;
                const ms = g.transientState.sceneMonsters;
                expect(ms.length, tag).toBe(bg.type === 'sect' ? 0 : 24);
                if (bg.type === 'sect') continue;
                const spawnX = P.getSpawnX.call(g);
                expect(ms.every(m => m.position.x >= spawnX + 12), `${tag} 出生点缓冲带`).toBe(true);
                for (let z = 0; z < 3; z++) {
                    const nb = ms.filter(m => m.zone === z && !m.isBoss);
                    const xs = nb.map(m => m.position.x).sort((a, b) => a - b);
                    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1], `${tag} z${z} 相邻间距`).toBeGreaterThanOrEqual(6.2);
                    const top = nb.filter(m => m.position.z < 0), bottom = nb.filter(m => m.position.z >= 0);
                    const avg = a => a.reduce((s, m) => s + m.position.z, 0) / a.length;
                    expect(avg(bottom) - avg(top), `${tag} z${z} 两排 z 差`).toBeGreaterThanOrEqual(55);
                    // 右段怪立绘右缘不进右边界法阵带（法阵左缘 106；普通怪半宽 ≤ 2.0、BOSS ≤ 3.9）
                    if (z === 2) for (const m of ms.filter(x => x.zone === 2)) {
                        expect(m.position.x + (m.isBoss ? 3.9 : 2.0), `${tag} 法阵留空`).toBeLessThanOrEqual(106.05);
                    }
                }
            }
        }
    });
});

describe('卷轴地图 · refreshZoneIfEmpty（分段刷新）', () => {
    const P = loadMap();
    let game;
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.metadata = {
            enemyTypes: ENEMY_TYPES,
            mapEnemyMapping: { 'xianxia-mountain': ENEMY_TYPES.map(e => e.name) },
            mapEnemyZones: { 'xianxia-mountain': [['雪原狼', '冰原熊'], ['山精', '山魈'], ['神雕', '麒麟']] },
            mapBackgrounds: [{ type: 'xianxia-mountain', name: '仙侠山峰' }],
            mapRealmRequirements: { 'xianxia-mountain': { realm: 0 } }
        };
        game.persistentState = { currentBackgroundIndex: 0, player: { level: 1, realm: { currentRealm: 0 } } };
        game.transientState = { sceneMonsters: [] };
        game.mapScene = { PLAYER_BOUNDARY: 117, SKY_SIZE: 10 };
        game.calculateTotalLevel = () => 1;
        game.calculateEnemyCombatPower = () => 1;
        game.calculatePlayerCombatPower = () => 1;
        game.getEnemyCategory = () => null;
        game.updateMapBackground = () => {};
        game.transientState.sceneMonsters = [];
        P.generateMiniMap.call(game);
    });

    it('段里还有怪 → 不刷新，返回 false', () => {
        const before = JSON.stringify(game.transientState.sceneMonsters);
        expect(P.refreshZoneIfEmpty.call(game, 0)).toBe(false);
        expect(JSON.stringify(game.transientState.sceneMonsters)).toBe(before);
    });

    it('某段打空 → 只重生成该段，其它段的怪一只不动（uid 不变）', () => {
        const keep = game.transientState.sceneMonsters.filter(m => m.zone !== 2).map(m => m.uid);
        game.transientState.sceneMonsters = game.transientState.sceneMonsters.filter(m => m.zone !== 2);
        const maxUid = Math.max(...keep);

        expect(P.refreshZoneIfEmpty.call(game, 2)).toBe(true);
        const after = game.transientState.sceneMonsters;
        expect(after.filter(m => m.zone !== 2).map(m => m.uid)).toEqual(keep);
        expect(after.filter(m => m.zone === 2).length).toBe(8);
        // 新怪 uid 单调递增，不和旧 uid 撞
        const newUids = after.filter(m => m.zone === 2).map(m => m.uid);
        expect(Math.min(...newUids)).toBeGreaterThan(maxUid);
        expect(new Set(after.map(m => m.uid)).size).toBe(after.length);
    });

    it('刷新出来的段只出该区域的种族，BOSS 仍在右段', () => {
        const zones = game.metadata.mapEnemyZones['xianxia-mountain'];
        game.transientState.sceneMonsters = game.transientState.sceneMonsters.filter(m => m.zone !== 2);
        P.refreshZoneIfEmpty.call(game, 2);
        const right = game.transientState.sceneMonsters.filter(m => m.zone === 2);
        expect(right.length).toBe(8);
        right.forEach(m => expect(zones[2]).toContain(m.baseName));
        right.filter(m => m.isBoss).forEach(m => expect(m.zone).toBe(2));
    });

    it('打空两段、分别刷新：其它段不受影响', () => {
        game.transientState.sceneMonsters = game.transientState.sceneMonsters.filter(m => m.zone === 1);
        const midUids = game.transientState.sceneMonsters.map(m => m.uid);
        expect(P.refreshZoneIfEmpty.call(game, 0)).toBe(true);
        expect(P.refreshZoneIfEmpty.call(game, 2)).toBe(true);
        const after = game.transientState.sceneMonsters;
        expect(after.filter(m => m.zone === 1).map(m => m.uid)).toEqual(midUids);
        expect([0, 1, 2].map(z => after.filter(m => m.zone === z).length)).toEqual([8, 8, 8]);
    });

    it('zone 越界会被钳位；sceneMonsters 为空数组时三段都可刷', () => {
        game.transientState.sceneMonsters = [];
        expect(P.refreshZoneIfEmpty.call(game, 9)).toBe(true);   // 钳位到 2
        expect(game.transientState.sceneMonsters.every(m => m.zone === 2)).toBe(true);
    });
});

describe('卷轴地图 · 小地图长条 renderMiniMap', () => {
    const P = loadMap();
    let game;
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.metadata = {
            enemyTypes: ENEMY_TYPES,
            mapEnemyMapping: { 'xianxia-mountain': ENEMY_TYPES.map(e => e.name) },
            mapEnemyZones: { 'xianxia-mountain': [['雪原狼', '冰原熊'], ['山精', '山魈'], ['神雕', '麒麟']] },
            mapBackgrounds: [{ type: 'xianxia-mountain', name: '仙侠山峰' }],
            mapRealmRequirements: { 'xianxia-mountain': { realm: 0 } }
        };
        game.persistentState = { currentBackgroundIndex: 0, player: { level: 1, realm: { currentRealm: 0 } } };
        game.transientState = { sceneMonsters: [], battle: { inBattle: false } };
        game.mapScene = { PLAYER_BOUNDARY: 117, SKY_SIZE: 10, player: { position: { x: 10, z: 0 } }, minimapTheme: ['#111111', '#222222', '#333333'], minimapCamera: { x: 100, viewW: 300, totalW: 6000 } };
        game.calculateTotalLevel = () => 1;
        game.calculateEnemyCombatPower = () => 1;
        game.calculatePlayerCombatPower = () => 1;
        game.getEnemyCategory = () => null;
        game.updateMapBackground = () => {};
        game.movePlayerTo = vi.fn();
        P.generateMiniMap.call(game);
        P.__drawCalls.length = 0;
    });

    it('画了背景条、视野框、每个怪一个点、玩家点', () => {
        P.renderMiniMap.call(game);
        const calls = P.__drawCalls;
        // 背景条：fillRect(x=0, y=H/2-14, w=640, h=28)
        const rects = calls.filter(c => c[0] === 'fillRect');
        expect(rects.some(c => c[1] === 0 && c[2] === 50 && c[3] === 640 && c[4] === 28)).toBe(true);
        // 视野框：x = 100/6000*640 ≈ 10.7，宽 = 300/6000*640 = 32
        expect(calls.some(c => c[0] === 'strokeRect' && Math.abs(c[1] - (100 / 6000 * 640 + 1)) < 0.01 && Math.abs(c[3] - 30) < 0.01)).toBe(true);
        // 每只怪至少画一个圆（BOSS 两个：光圈 + 本体）
        const arcs = calls.filter(c => c[0] === 'arc').length;
        const monsters = game.transientState.sceneMonsters;
        const bosses = monsters.filter(m => m.isBoss).length;
        expect(arcs).toBe(monsters.length + bosses + 2);   // +2 = 玩家外圈 + 本体
        // 玩家 x = (10+117)/234*640
        const hx = (10 + 117) / 234 * 640;
        expect(calls.some(c => c[0] === 'arc' && Math.abs(c[1] - hx) < 0.01 && c[3] === 6)).toBe(true);
    });

    it('BOSS 点是金色、精英是橙色（按类型固定色，不随战力变）', () => {
        P.renderMiniMap.call(game);
        const calls = P.__drawCalls;
        const fills = calls.filter(c => c[0] === 'set:fillStyle').map(c => c[1]);
        expect(fills).toContain('#ffb300');
        expect(fills).toContain('#ff8a65');
    });

    it('迷雾：雾色 = 第 3 段主题色压暗 55%（不用统一暗褐）；羽化 = 长条宽 12%；不画雾边亮线', () => {
        game.getExploredRatio = () => 0.4;                 // 40% 已探索
        P.renderMiniMap.call(game);
        const calls = P.__drawCalls;
        const fills = calls.filter(c => c[0] === 'set:fillStyle').map(c => c[1]);
        const stops = calls.filter(c => c[0] === 'addColorStop').map(c => c[2]);
        // theme[2] = '#333333' × 0.55 → 28,28,28
        const fogRgb = '28,28,28';
        expect(stops).toContain(`rgba(${fogRgb},0.62)`);   // 雾边
        expect(stops).toContain(`rgba(${fogRgb},0.86)`);   // 最右更浓
        // 羽化条：x = fogX − round(640×0.12) = 256 − 77 = 179，宽 77（不是固定 18）
        const fade = calls.find(c => c[0] === 'fillRect' && c[1] === 179);
        expect(fade).toBeTruthy();
        expect(fade[3]).toBe(77);
        // 旧的暖光亮线 rgba(255,236,179,…) 和统一暗褐 rgba(62,39,35,…) 都不再出现
        const all = [...fills, ...stops];
        expect(all.some(f => /255,236,179|62,39,35/.test(String(f)))).toBe(false);
    });

    it('弹窗隐藏时不绘制但标记脏；重新可见后绘制一次并清脏', () => {
        P.__popup.hidden = true;
        P.__drawCalls.length = 0;
        game._minimapDirty = false;
        P.renderMiniMap.call(game);              // 每帧调用：应直接返回
        expect(P.__drawCalls.length).toBe(0);
        expect(game._minimapDirty).toBe(true);
        P.__popup.hidden = false;
        P.renderMiniMap.call(game);              // 弹窗打开后第一帧：脏 → 绘制
        expect(P.__drawCalls.length).toBeGreaterThan(0);
        expect(game._minimapDirty).toBe(false);
    });

    it('点击长条：x 按点击比例反算，z 按上下偏移反算，调用 movePlayerTo', () => {
        const B = 117;
        // 点击长条正中偏右 (fx=0.75)、偏上 (fy=0.25)
        P.onMiniMapClick.call(game, { clientX: 240, clientY: 16 });   // rect 320×64
        expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
        const target = game.movePlayerTo.mock.calls[0][0];
        expect(target.x).toBeCloseTo(0.75 * B * 2 - B, 5);
        // z = clamp((fy*128 - 64 + 2) / 50, -1, 1) * B = (32-62)/50 = -0.6 → -70.2
        expect(target.z).toBeCloseTo(-0.6 * B, 5);
    });

    it('点击长条上下边缘（含越出 canvas 的点击）不会越界', () => {
        const B = 117;
        P.onMiniMapClick.call(game, { clientX: -50, clientY: -20 });   // 越出左上
        expect(game.movePlayerTo.mock.calls[0][0].x).toBeCloseTo(-B, 5);
        expect(game.movePlayerTo.mock.calls[0][0].z).toBeCloseTo(-B, 5);
        P.onMiniMapClick.call(game, { clientX: 400, clientY: 90 });    // 越出右下
        expect(game.movePlayerTo.mock.calls[1][0].x).toBeCloseTo(B, 5);
        expect(game.movePlayerTo.mock.calls[1][0].z).toBeCloseTo(B, 5);
    });

    it('战斗中点击长条不移动', () => {
        game.transientState.battle.inBattle = true;
        P.onMiniMapClick.call(game, { clientX: 100, clientY: 32 });
        expect(game.movePlayerTo).not.toHaveBeenCalled();
    });

    it('highlightMiniMapBoss 设置高亮名并强制重绘', () => {
        P.__drawCalls.length = 0;
        P.highlightMiniMapBoss.call(game, '麒麟');
        expect(game._minimapHighlightName).toBe('麒麟');
        expect(P.__drawCalls.length).toBeGreaterThan(0);
        P.highlightMiniMapBoss.call(game, null);
        expect(game._minimapHighlightName).toBeNull();
    });
});

describe('卷轴地图 · restoreMapScene（退出战斗）', () => {
    const P = loadMap();
    let game;
    // 最小向量（clone/copyFrom），等价于 qmap / battle2d 的 Vec3 壳
    class Vec3 { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } clone() { return new Vec3(this.x, this.y, this.z); } copyFrom(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; } }
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.metadata = {
            enemyTypes: ENEMY_TYPES,
            mapEnemyMapping: { 'xianxia-mountain': ENEMY_TYPES.map(e => e.name) },
            mapEnemyZones: { 'xianxia-mountain': [['雪原狼', '冰原熊'], ['山精', '山魈'], ['神雕', '麒麟']] },
            mapBackgrounds: [{ type: 'xianxia-mountain', name: '仙侠山峰' }],
            mapRealmRequirements: { 'xianxia-mountain': { realm: 0 } }
        };
        game.persistentState = { currentBackgroundIndex: 0, player: { level: 1, realm: { currentRealm: 0 } } };
        game.calculateTotalLevel = () => 1;
        game.calculateEnemyCombatPower = () => 1;
        game.calculatePlayerCombatPower = () => 1;
        game.getEnemyCategory = () => null;
        game.updateMapBackground = () => {};
        game.clearBattleStates = vi.fn();
        game.clearEnemyInfo = vi.fn();
        // initMapScene 的 mock：模拟 qmap 同步创建一个新的 player 壳（位置 0,0,0）
        game.initMapScene = vi.fn(() => { game.mapScene = { PLAYER_BOUNDARY: 117, SKY_SIZE: 10, player: { position: new Vec3(0, 0, 0) }, enemies: [] }; });
        game.initMapScene();
        P.generateMiniMap.call(game);
    });

    it('每只怪有唯一 uid', () => {
        const ms = game.transientState.sceneMonsters;
        expect(new Set(ms.map(m => m.uid)).size).toBe(ms.length);
    });

    it('击败一只怪后只移除那一只，同段的其它怪保留', () => {
        game.mapScene.player.position.x = 40;
        P.saveMapState.call(game);
        const saved = game.mapState.sceneMonsters.length;
        const cell = game.transientState.sceneMonsters.filter(m => m.zone === 1);   // 同段的几只怪
        const victim = cell[0];
        victim.hp = 0;
        game.transientState.enemy = victim;
        game.transientState.battle.inBattle = true;

        P.restoreMapScene.call(game);

        expect(game.transientState.battle.inBattle).toBe(false);
        const after = game.transientState.sceneMonsters;
        expect(after.length).toBe(saved - 1);
        expect(after.some(m => m.uid === victim.uid)).toBe(false);
        expect(after.some(m => m.uid === cell[1].uid)).toBe(true);
    });

    it('打空一段后退出战斗：不整图刷新，其它段原样；跨段时才刷该段', () => {
        P.saveMapState.call(game);
        game.transientState.sceneMonsters = game.transientState.sceneMonsters.filter(m => m.zone !== 2);
        game.mapState.sceneMonsters = JSON.parse(JSON.stringify(game.transientState.sceneMonsters));
        const victim = game.transientState.sceneMonsters[0];
        victim.hp = 0;
        game.transientState.enemy = victim;
        const spy = vi.spyOn(game, 'generateMiniMap');

        P.restoreMapScene.call(game);

        expect(spy).not.toHaveBeenCalled();   // 退出战斗不整图刷新
        expect(game.transientState.sceneMonsters.some(m => m.zone === 2)).toBe(false);
        // 玩家跨到右段 → 右段刷出来
        expect(P.refreshZoneIfEmpty.call(game, 2)).toBe(true);
        expect(game.transientState.sceneMonsters.filter(m => m.zone === 2).length).toBe(8);
    });

    it('全图打空后退出战斗：也不整图刷新（等跨段）', () => {
        P.saveMapState.call(game);
        game.transientState.sceneMonsters = game.transientState.sceneMonsters.slice(0, 1);
        game.mapState.sceneMonsters = JSON.parse(JSON.stringify(game.transientState.sceneMonsters));
        const victim = game.transientState.sceneMonsters[0];
        victim.hp = 0;
        game.transientState.enemy = victim;
        const spy = vi.spyOn(game, 'generateMiniMap');

        P.restoreMapScene.call(game);

        expect(spy).not.toHaveBeenCalled();
        expect(game.transientState.sceneMonsters.length).toBe(0);
        expect(P.refreshZoneIfEmpty.call(game, 1)).toBe(true);
        expect(game.transientState.sceneMonsters.filter(m => m.zone === 1).length).toBe(8);
    });

    it('玩家位置在 initMapScene 之后同步恢复（不走 setTimeout）', () => {
        game.mapScene.player.position.x = 77; game.mapScene.player.position.z = -30;
        P.saveMapState.call(game);
        game.transientState.enemy = null;   // 没打死怪（逃跑）
        game.initMapScene.mockClear();
        P.restoreMapScene.call(game);
        // initMapScene 的 mock 把 player 放回 (0,0,0)，restore 应立刻覆盖成保存的位置
        expect(game.initMapScene).toHaveBeenCalledTimes(1);
        expect(game.mapScene.player.position.x).toBe(77);
        expect(game.mapScene.player.position.z).toBe(-30);
        expect(P.__pendingTimers.length).toBe(0);   // 不靠延迟回调
    });

    it('没有 uid 的老怪（任务 BOSS/老存档）退回 cellIndex 过滤', () => {
        P.saveMapState.call(game);
        const victim = game.transientState.sceneMonsters[0];
        delete victim.uid;
        victim.hp = 0;
        game.transientState.enemy = victim;
        P.restoreMapScene.call(game);
        expect(game.transientState.sceneMonsters.some(m => m.cellIndex === victim.cellIndex)).toBe(false);
    });

    // ---------- 2026-12-19 玩家 report：秘境退出后「宗门刷出敌人 + 人站在宗门左边」 ----------
    // 真实链路：dungeon.enterDungeon（存返回点）→ dungeon.exitDungeon → game.closeBattleModal → map.restoreMapScene。
    // 以前 enterDungeon 不存 mapState：restoreMapScene 恢复的是上次野外遇怪存的旧状态（山峰的怪 + 山峰位置）
    // 或干脆 mapState 为空走 generateMiniMap 回村口。
    it('从宗门进副本再退出：人回到秘境门口（进副本前的位置），宗门里没有怪；不依赖上次野外遇怪的旧 mapState', () => {
        const env = loadRealGame({ files: ['map.js', 'combatlogic.js', 'dungeon.js'] });
        const g = createGameInstance(env.Game);
        const sbox = env.sandbox;
        sbox.Audio = class { constructor(src) { this.src = src; } play() { return Promise.resolve(); } pause() {} };
        vm.runInContext('this.DungeonSystem = DungeonSystem;', sbox, { filename: 'dungeon.js' });
        const DungeonSystem = vm.runInContext('DungeonSystem', sbox);
        sbox.document.getElementById = () => ({ classList: { add() {}, remove() {} }, textContent: '', style: {} });

        // 宗门：mapBackgrounds[0].type === 'sect'；玩家站在秘境建筑（x=36）门口
        g.metadata = {
            mapBackgrounds: [{ type: 'sect', name: '青云宗' }, { type: 'xianxia-mountain', name: '仙侠山峰' }],
            mapRealmRequirements: { 'xianxia-mountain': { realm: 0 } },
            resourceDungeons: { spirit_stone_mine: { name: '灵石矿洞', minLevel: 1 } },
            enemyTypes: ENEMY_TYPES
        };
        g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null, pets: [], enemies: [] };
        g.persistentState = { currentBackgroundIndex: 0, mapZone: 0, player: { hp: 100, maxHp: 100, mp: 50, maxMp: 50, energy: 50, maxEnergy: 100, level: 1, realm: { currentRealm: 0 }, buffs: {}, resourceDungeons: {} } };
        g.calculateTotalLevel = () => 1;
        g.calculateEnemyCombatPower = () => 1;
        g.calculatePlayerCombatPower = () => 1;
        g.getEnemyCategory = () => null;
        g.updateMapBackground = () => {};
        g.renderMiniMap = () => {};
        g.clearEnemyInfo = () => {};
        g.clearBattleStates = () => {};
        g.audioSystem = { stopBattleMusic: vi.fn() };
        g.hideBattleTooltip = vi.fn();
        g.showNotification = vi.fn();
        g.showDungeonList = vi.fn();
        g.addBattleLog = vi.fn();
        g.createBattleScene = vi.fn(() => { g.mapScene = null; });   // 真实 createBattleScene 会销毁地图壳（在 saveMapState 之后）
        g.replaceEnemyInBattle = vi.fn();
        // 地图壳：initMapScene 模拟 qmap 同步建 player 壳在出生点（-4）；初次建场景时人在秘境门口
        g.initMapScene = vi.fn(() => { g.mapScene = { PLAYER_BOUNDARY: 117, SKY_SIZE: 10, player: { position: new Vec3(g.getSpawnX(117), 0, 0) }, enemies: [] }; });
        g.initMapScene();
        P.generateMiniMap.call(g);                                    // 宗门：不刷怪
        expect(g.transientState.sceneMonsters).toEqual([]);
        g.mapScene.player.position.x = 36; g.mapScene.player.position.z = -20;   // 走到秘境门口

        // 上次在山峰遇怪留下的旧 mapState（bug 的源头）：山峰的怪 + 山峰位置
        g.mapState = { playerPosition: new Vec3(-100, 0, 0), sceneMonsters: [{ id: 'e0', name: '雪原狼', zone: 0, cellIndex: 0, hp: 10 }], needsRefresh: false };

        const d = new DungeonSystem(g);
        d.checkLevelRequirement = () => true;
        d.hasRemainingAttempts = () => true;
        d.backupPlayerState = () => ({ hp: 100 });
        d.generateEnemyQueue = () => [{ name: '矿洞守卫', hp: 10, maxHp: 10 }];
        d.consumeAttempt = vi.fn(); d.restorePlayerState = vi.fn(); d.stopAllDungeonMusic = vi.fn();
        d.enterDungeon('spirit_stone_mine', 'normal');

        // 打完 / 退出 → 真实 exitDungeon → 真实 closeBattleModal → 真实 restoreMapScene
        d.exitDungeon('主动退出', true);

        expect(g.mapScene.player.position.x).toBe(36);                 // 秘境门口，不是村口 / 山峰位置
        expect(g.mapScene.player.position.z).toBe(-20);
        expect(g.transientState.sceneMonsters).toEqual([]);            // 宗门无怪，山峰的怪没带进来
    });
});

describe('卷轴地图 · onMapChanged（切图重建场景）', () => {
    const P = loadMap();
    let game;
    class Vec3 { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } clone() { return new Vec3(this.x, this.y, this.z); } copyFrom(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; } }
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.metadata = {
            enemyTypes: ENEMY_TYPES,
            mapBackgrounds: [{ type: 'xianxia-mountain', name: '仙侠山峰' }, { type: 'xianxia-beach', name: '仙侠海滩' }],
            mapRealmRequirements: {},
            mapEnemyMapping: { 'xianxia-mountain': ENEMY_TYPES.map(e => e.name) },
            mapEnemyZones: { 'xianxia-mountain': [['雪原狼', '冰原熊', '山精'], ['山魈', '山妖', '岩怪', '石精'], ['神雕', '麒麟', '冰霜巨人']] }
        };
        game.calculateTotalLevel = () => 1;
        game.calculateEnemyCombatPower = () => 1;
        game.calculatePlayerCombatPower = () => 1;
        game.updateMapBackground = () => {};
        game.persistentState.currentBackgroundIndex = 0;
        game.isMoving = true;
        game.mapScene = { player: { position: new Vec3(88, 0, -40) }, enemies: [] };
        // mock 的 initMapScene 保留传入的坐标（模拟"重建了场景但没人把玩家放回出生点"），坐标归零只能靠 onMapChanged 自己
        game.initMapScene = vi.fn(() => { game.mapScene = { player: { position: game.mapScene.player.position.clone() }, enemies: [] }; });
    });

    it('重建场景（卷轴背景/怪物立绘按地图类型加载，不重建会显示旧地图）', () => {
        P.onMapChanged.call(game);
        expect(game.initMapScene).toHaveBeenCalledTimes(1);
    });

    it('玩家回到新地图出生点（左段入口），不带着旧地图的坐标', () => {
        P.onMapChanged.call(game);
        expect(game.mapScene.player.position.x).toBe(P.getSpawnX.call(game));
        expect(game.mapScene.player.position.x).toBeLessThan(-39);
        expect(game.mapScene.player.position.z).toBe(0);
    });

    it('停止移动（旧地图的点击目的地在新地图没有意义）', () => {
        P.onMapChanged.call(game);
        expect(game.isMoving).toBe(false);
    });

    it('没有 initMapScene（逻辑层单独跑）时不报错', () => {
        delete game.initMapScene;
        expect(() => P.onMapChanged.call(game)).not.toThrow();
    });

    it('refreshSceneEnemies（"刷新敌人"按钮）：重新布点后重建场景，旧渲染体不残留；玩家留在原地（不回出生点）', () => {
        const oldX = 42, oldZ = -15;
        game.isMoving = true;
        game.mapScene.player.position.x = oldX; game.mapScene.player.position.z = oldZ;
        // 真实 initMapScene 会建一个新壳放在出生点（左段村口 −108）：mock 模拟这个行为
        game.initMapScene = vi.fn(() => { game.mapScene = { player: { position: new Vec3(P.getSpawnX.call(game), 0, 0) }, enemies: [] }; });
        game.transientState.sceneMonsters = [];
        P.generateMiniMap.call(game);                                   // 先有一批怪（真实情况：登录时已布好）
        const before = game.transientState.sceneMonsters.map(m => m.uid).join(',');
        P.refreshSceneEnemies.call(game);
        expect(game.initMapScene).toHaveBeenCalledTimes(1);              // 必须重建（之前只换数据，画面还是旧怪 → 打死一只渲染体永远删不掉）
        expect(game.transientState.sceneMonsters.map(m => m.uid).join(',')).not.toBe(before);   // 新怪（uid 递增）
        // 重建后玩家回到原来的位置，而不是出生点
        expect(game.mapScene.player.position.x).toBe(oldX);
        expect(game.mapScene.player.position.z).toBe(oldZ);
        expect(game.isMoving).toBe(false);
        // 没场景（逻辑层单独跑）时只布点，不报错
        delete game.initMapScene;
        expect(() => P.refreshSceneEnemies.call(game)).not.toThrow();
    });

    it('"刷新敌人"按钮绑定到 refreshSceneEnemies（契约：不能只调 generateMiniMap）', () => {
        const src = loadGameSrc();
        const body = src.slice(src.indexOf("bindEvent('#refresh-enemy-btn'"), src.indexOf("bindEvent('#spawn-quest-boss-btn'"));
        expect(body).toContain('this.refreshSceneEnemies()');
        expect(body).not.toMatch(/this\.generateMiniMap\(\)/);
    });

    it('travelToMap 在 generateMiniMap 之后调用 onMapChanged（契约）', () => {
        const src = loadGameSrc();
        const body = src.slice(src.indexOf('P.travelToMap = function (targetMapType'), src.indexOf('P.getMapUnlockHint = function'));
        expect(body).toMatch(/this\.generateMiniMap\(\);[\s\S]*?this\.onMapChanged\(\)/);
    });
});

describe('卷轴地图 · 重新登录落在上次所在段的开头（persistentState.mapZone）', () => {
    const P = loadMap();
    let game;
    const GAME_SRC = loadGameSrc();
    class Vec3 { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } clone() { return new Vec3(this.x, this.y, this.z); } copyFrom(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; } }
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.initMapScene = vi.fn();
    });

    it('mapZone 0/1/2 → getSpawnX 落在对应段内（左 / 中 / 右），且在段的左半边（"开头"）', () => {
        for (const [zone, [zx0, zx1]] of [[0, [-117, -39]], [1, [-39, 39]], [2, [39, 117]]]) {
            game.persistentState.mapZone = zone;
            const x = P.getSpawnX.call(game, game.mapScene && game.mapScene.PLAYER_BOUNDARY, game.persistentState.mapZone);
            expect(x, `zone ${zone}`).toBeGreaterThanOrEqual(zx0);
            expect(x, `zone ${zone}`).toBeLessThan(zx0 + (zx1 - zx0) / 2);
        }
    });

    it('切图（travelToMap）落点：默认 mapZone 0 + **清目标图续玩章节**（2026-12-24 用户规则「传送阵出现在出入相接的地方，地图内部只有退出重登 / 刷新才从上一次所在章节开始」——旧记忆复燃会落在图中间第 3 章）；entry: end（从下一张图的村口传送阵回来）→ 2 + mapAtEnd + 最后一章', () => {
        // 2026-12-29 game 拆分：travelToMap 在 game-world.js（挂载形态）
        const body = GAME_SRC.slice(GAME_SRC.indexOf('P.travelToMap = function (targetMapType'), GAME_SRC.indexOf('P.getMapUnlockHint = function'));
        expect(body).toMatch(/const atEnd = entry === 'end' && !toSect;/);
        // 默认（非 atEnd）：delete mapChapter[targetMapType]——传送进图一律落村口第 1 章，不续玩上次章节
        expect(body).toMatch(/else \{[\s\S]{0,200}delete this\.persistentState\.mapChapter\[targetMapType\];\s*\}/);
        // atEnd（entry:'end'）：写最后一章
        expect(body).toMatch(/if \(atEnd[\s\S]{0,400}mapChapter\[targetMapType\] = this\.getMapChapterCount\(\) - 1/);
        expect(body).toMatch(/this\.persistentState\.mapZone = atEnd \? 2 : 0;\s*this\.persistentState\.mapAtEnd = atEnd;/);
        expect(body).toMatch(/this\.persistentState\.currentBackgroundIndex\s*=\s*targetIndex;[\s\S]*?this\.onMapChanged\(\)/);
    });

    it('getSpawnX(…, atEnd = true) → 最后一章右边界尽头内侧（B − 9）：在 EXIT_MARGIN(4) 之外，不会被边界检测立刻再切；宗门不受影响', () => {
        expect(P.getSpawnX.call(game, 117, 2, true)).toBe(108);
        expect(P.getSpawnX.call(game, 117, 0, true)).toBe(108);      // atEnd 优先于 zone
        expect(P.getSpawnX.call(game, 117, 2, false)).toBe(46);      // 右段开头 = 39 + 7
        expect(P.getSpawnX.call(game, 117, undefined, true)).toBe(108);
        game.isSectMap = vi.fn(() => true);
        expect(P.getSpawnX.call(game, 117, 2, true)).toBe(-4);
    });

    it('_recordMapZone：站在最后一章右边界尽头带（x ≥ B − 18）→ mapAtEnd = true（重登回尽头）；走开 / 别的章 → 清掉', () => {
        game.metadata.mapChapters = { m1: [{ name: '一' }, { name: '二' }] };
        game.persistentState.currentBackgroundIndex = 1;
        game.metadata.mapBackgrounds = [{ type: 'sect' }, { type: 'm1' }];
        game.persistentState.mapChapter = { m1: 1 };                 // 最后一章
        game.mapScene = { PLAYER_BOUNDARY: 117, player: { position: { x: 108, z: 0 } } };
        // _recordMapZone 里判断「最后一章」要章节模块的三个方法（mapChapter.js），这里直接挂上真实的
        const CH = loadChapterPrototype();
        for (const n of ['_chapterMapId', 'getCurrentChapterIndex', 'getMapChapterCount']) game[n] = CH[n].bind(game);
        P._recordMapZone.call(game);
        expect(game.persistentState.mapZone).toBe(2);
        expect(game.persistentState.mapAtEnd).toBe(true);
        game.mapScene.player.position.x = 90;                        // 离开尽头带
        P._recordMapZone.call(game);
        expect(game.persistentState.mapAtEnd).toBeUndefined();
        game.mapScene.player.position.x = 108;
        game.persistentState.mapChapter = { m1: 0 };                 // 不是最后一章
        P._recordMapZone.call(game);
        expect(game.persistentState.mapAtEnd).toBeUndefined();
    });

    it('保存存档（saveGameState）时，在地图场景里就把当前所在段写进 persistentState.mapZone；战斗中 / 没场景时不碰旧值（契约）', () => {
        // 2026-12-29 game 拆分：saveGameState 随战斗日志区段进了 game-combat-flow.js（挂载形态）
        const start = GAME_SRC.indexOf('P.saveGameState = async function (');
        const body = GAME_SRC.slice(start, GAME_SRC.indexOf('await response.json()', start));
        // 必须在序列化之前算好（JSON.stringify 取的是那一刻的 persistentState）
        expect(body).toMatch(/this\._recordMapZone\(\);[\s\S]*?JSON\.stringify\(\{\s*gameState:\s*this\.persistentState\s*\}\)/);
    });

    it('_recordMapZone：地图壳（mapScene）按玩家 x 算段；战斗壳 / 无场景 / 无 player 不改；越界 x 钳到 0..2', () => {
        game.persistentState.mapZone = 1;
        const setX = (x) => { game.mapScene = { player: { position: { x } }, PLAYER_BOUNDARY: 117 }; };
        setX(-80); P._recordMapZone.call(game); expect(game.persistentState.mapZone).toBe(0);
        setX(0);   P._recordMapZone.call(game); expect(game.persistentState.mapZone).toBe(1);
        setX(60);  P._recordMapZone.call(game); expect(game.persistentState.mapZone).toBe(2);
        setX(999); P._recordMapZone.call(game); expect(game.persistentState.mapZone).toBe(2);
        setX(-999); P._recordMapZone.call(game); expect(game.persistentState.mapZone).toBe(0);
        // 战斗壳（battleScene.player.position 是画布局部像素）：_recordMapZone 只看 mapScene，不看 battleScene → 不写
        game.persistentState.mapZone = 1;
        game.mapScene = null; game.battleScene = { player: { position: { x: 900 } } }; P._recordMapZone.call(game);
        expect(game.persistentState.mapZone).toBe(1);
        game.battleScene = null; P._recordMapZone.call(game);
        expect(game.persistentState.mapZone).toBe(1);
        game.mapScene = {}; P._recordMapZone.call(game);
        expect(game.persistentState.mapZone).toBe(1);
        // persistentState 没有 mapZone 字段的老存档 → 第一次保存时补上
        delete game.persistentState.mapZone;
        setX(5); P._recordMapZone.call(game); expect(game.persistentState.mapZone).toBe(1);
    });

    it('新存档（initNewGame）mapZone 从 0 开始（契约；中间允许夹 mapIndexVersion 等字段）', () => {
        expect(GAME_SRC).toMatch(/this\.persistentState\.currentBackgroundIndex\s*=\s*0;[^\n]*\n\s*(this\.persistentState\.mapIndexVersion\s*=\s*2;[^\n]*\n\s*)?this\.persistentState\.mapZone\s*=\s*0;/);
    });
});

describe('卷轴地图 · 碰撞按屏幕距离（z 方向被压缩 14×，欧氏距离会误判）', () => {
    const P = loadMap();
    let game;
    const attackBtn = P.__attackBtn;
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.showAttackConfirmation = vi.fn();
        game.showEnemyInfo = vi.fn();
        game.clearEnemyInfo = vi.fn();
        // 模拟 qmap 建好场景后的壳：x 26.26 px/单位，z 方向 234 单位 → 438px（walk 带 0.38×1152）
        game.mapScene = {
            _qmap: true, PLAYER_BOUNDARY: 117, GROUND_Y: 0,
            pxPerUnitX: 26.26, pxPerUnitZ: 438 / 234,
            COLLISION_THRESHOLD: 8.4, DETECTION_RANGE: 26.3,
            player: { position: { x: 0, y: 0, z: 0 } },
            obstacles: []
        };
    });

    it('_dist：qmap 时按屏幕像素算（x、z 各自换算）再除回 x 单位尺度；没有 qmap 换算参数时退回欧氏距离', () => {
        // x 差 1 单位 = 26.26px；z 差 1 单位 = 1.87px。斜向 (3, 4)：像素 = hypot(78.8, 7.5)，换回 x 单位 = hypot(3, 4 × 1.87 / 26.26) ≈ 3.01
        // 欧氏距离是 5 —— z 方向被高估了 14 倍
        expect(P._dist.call(game, 0, 0, 3, 4)).toBeCloseTo(Math.hypot(3, 4 * (438 / 234) / 26.26), 5);
        expect(P._dist.call(game, 0, 0, 3, 4)).toBeLessThan(3.1);
        delete game.mapScene.pxPerUnitX;
        expect(P._dist.call(game, 0, 0, 3, 4)).toBe(5);
    });

    it('玩家站在下排怪的正前方（屏幕上贴着，z 差 55 单位）：算碰撞，能点攻击', () => {
        const monster = { name: '雪原狼', position: { x: 0.5, z: 60 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [monster];
        game.mapScene.player.position = { x: 0, y: 0, z: 0 };   // 屏幕 y 差 = 55 × 1.87 ≈ 103px ≈ 角色高 276px 的 0.37 → 贴着
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(monster);
    });

    it('玩家站在怪正上方很远（z 差 234 单位 = 整条 walk 带 = 438px）：在感知内（690px）但不在碰撞内（220px），仍然成为关注目标（攻击按钮在感知范围内就亮，不用走到位）', () => {
        game.transientState.sceneMonsters = [{ name: '雪原狼', position: { x: 0, z: 117 }, hp: 10, maxHp: 10 }];
        game.mapScene.player.position = { x: 0, y: 0, z: -117 };
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledTimes(1);
    });

    it('攻击按钮的亮起 / 禁用只由 showEnemyInfo / clearEnemyInfo 负责，checkSceneMonsterCollision 不直接碰它', () => {
        game.transientState.sceneMonsters = [{ name: '雪原狼', position: { x: 0, z: 0 }, hp: 10, maxHp: 10 }];
        P.checkSceneMonsterCollision.call(game);
        game.transientState.sceneMonsters = [];
        P.checkSceneMonsterCollision.call(game);
        expect(attackBtn.classList.remove).not.toHaveBeenCalled();
        expect(attackBtn.classList.add).not.toHaveBeenCalled();
        expect(attackBtn.onclick).toBeNull();
    });

    it('玩家站在怪上方、x 偏半个屏幕（x 差 40 单位 = 1050px）：超出感知范围，清掉敌人信息', () => {
        game.transientState.sceneMonsters = [{ name: '雪原狼', position: { x: 0, z: 0 }, hp: 10, maxHp: 10 }];
        game.mapScene.player.position = { x: -40, y: 0, z: 0 };
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).not.toHaveBeenCalled();
        expect(game.clearEnemyInfo).toHaveBeenCalled();
    });

    // ---- 点选目标优先（2026-12-18 用户定：点怪 = 走过去 + 攻击按钮打它，不被最近怪顶掉） ----
    it('点选目标 _enemyTarget 在感知范围内 → 它是关注目标，哪怕旁边有更近的怪（玩家点了哪只就打哪只）', () => {
        const clicked = { name: '冰原熊', position: { x: 10, z: 0 }, hp: 10, maxHp: 10 };
        const nearer = { name: '雪原狼', position: { x: 1, z: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [clicked, nearer];
        game.mapScene.player.position = { x: 0, y: 0, z: 0 };
        game._enemyTarget = clicked;
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledTimes(1);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(clicked);
        expect(game._enemyTarget).toBe(clicked);                          // 保留，不丢
        expect(game.clearEnemyInfo).not.toHaveBeenCalled();
    });

    it('点选目标已不在场景里 → 退回最近怪并清掉 _enemyTarget', () => {
        const other = { name: '雪原狼', position: { x: 1, z: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [other];
        game.mapScene.player.position = { x: 0, y: 0, z: 0 };
        game._enemyTarget = { name: '已打死的', position: { x: 0, z: 0 } };   // 不在 sceneMonsters 里
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(other);
        expect(game._enemyTarget).toBeNull();
    });

    // ---- 2026-12-20 玩家 report 两条合并：「最右边的 BOSS 麒麟（第一章第三层）周围怪清空了也不显示攻击按钮」
    //      +「离得远的怪反而有攻击标识、和玩家几乎重叠的怪没有」----
    // 根因：checkSceneMonsterCollision 对飞行怪按「玩家高度 − 怪高度 > FLY_COLLISION_THRESHOLD」跳过。y 轴尺度
    // （GROUND_Y / BIRD_MIN 8 ~ MAX 25 / position.y）没按 heroUnits 缩放，阈值却被 qmap 改成 heroUnits × 1.5 ≈ 17；
    // 玩家离地恒 2 → 麒麟 y > 19 时（65%）够不着 → 被跳过 → 按钮落到下一只最近的怪（远处的有标识）/ 周围没怪则没有。
    // 2D 卷轴里玩家 position.y 从不离开地面（飞行只是视觉），这个「够不着」没有任何合法场景，只剩副作用 → 删掉。
    it('飞行怪刷得高（麒麟 y=22，高度差 20 > 阈值 17）也参与最近怪竞争：贴着玩家时它拿按钮，13 外的地面怪不抢', () => {
        const qilin = { name: '麒麟', position: { x: 0, z: 2, y: 22 }, hp: 40, maxHp: 40, isFlying: true, isBoss: true };
        const far = { name: '山精', position: { x: 13, z: 0, y: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [qilin, far];
        game.mapScene.player.position = { x: 0, y: 2, z: 0 };            // 离地 2（qmap: GROUND_Y + PLAYER_HEIGHT）
        game.mapScene.GROUND_Y = 0;
        game.mapScene.FLY_COLLISION_THRESHOLD = 17.13;
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledTimes(1);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(qilin);
        expect(game._focusEnemyInfo).toBe(qilin);
        expect(game.clearEnemyInfo).not.toHaveBeenCalled();
    });

    it('只有一只刷高的飞行怪在感知范围内 → 它是关注目标（之前被跳过后 clearEnemyInfo，按钮消失 =「周围怪清空了也不显示」）', () => {
        const qilin = { name: '麒麟', position: { x: 0, z: 2, y: 25 }, hp: 40, maxHp: 40, isFlying: true };
        game.transientState.sceneMonsters = [qilin];
        game.mapScene.player.position = { x: 0, y: 2, z: 0 };
        game.mapScene.GROUND_Y = 0;
        game.mapScene.FLY_COLLISION_THRESHOLD = 17.13;
        game._focusEnemyInfo = null;
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(qilin);
        expect(game.clearEnemyInfo).not.toHaveBeenCalled();
    });

    it('点选的飞行怪刷得高 → 仍保留为点选目标（之前「飞太高」也会清 _enemyTarget）', () => {
        const qilin = { name: '麒麟', position: { x: 0, z: 2, y: 25 }, hp: 40, maxHp: 40, isFlying: true };
        const other = { name: '雪原狼', position: { x: 1, z: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [qilin, other];
        game.mapScene.player.position = { x: 0, y: 2, z: 0 };
        game.mapScene.GROUND_Y = 0;
        game.mapScene.FLY_COLLISION_THRESHOLD = 17.13;
        game._enemyTarget = qilin;
        P.checkSceneMonsterCollision.call(game);
        expect(game._enemyTarget).toBe(qilin);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(qilin);
    });

    it('源码契约：checkSceneMonsterCollision 不再按高度跳过飞行怪（代码行里没有 isFlying / FLY_COLLISION_THRESHOLD，注释不算）', () => {
        const src = readFileSync(new URL('../../map.js', import.meta.url), 'utf8');
        const body = src.slice(src.indexOf('prototype.checkSceneMonsterCollision = function'), src.indexOf('prototype._disposeSceneShells'));
        const code = body.split(/\r?\n/).filter(l => !/^\s*\/\//.test(l)).join('\n');
        expect(code).not.toMatch(/isFlying/);
        expect(code).not.toMatch(/FLY_COLLISION_THRESHOLD/);
    });

    it('点选目标走出感知范围且没在走向它（玩家自己走开了）→ 和没点选一样清掉', () => {
        const far = { name: '远怪', position: { x: 100, z: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [far];
        game.mapScene.player.position = { x: 0, y: 0, z: 0 };
        game._enemyTarget = far;
        game._attackWalking = false;
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).not.toHaveBeenCalled();
        expect(game.clearEnemyInfo).toHaveBeenCalled();
        expect(game._enemyTarget).toBeNull();
    });

    // ---- 2026-12-20 玩家 report：最右边的 BOSS 偶尔没出现攻击按钮 ----
    // 复现：站在离 BOSS 60 单位处点它（selectEnemy → _enemyTarget + 走过去），第一拍 checkSceneMonsterCollision
    // 按「距离 ≥ 感知范围」把 _enemyTarget 清掉 → 路过的小怪一路抢走按钮 → 到了 BOSS 脚边谁更近绑谁。
    it('正在走向点选目标（_attackWalking）时，哪怕目标还在感知范围外也保留它，路过的近怪不顶掉（远处点 BOSS）', () => {
        const boss = { name: 'BOSS山精', position: { x: 60, z: 0 }, hp: 500, maxHp: 500, isBoss: true };
        const passerby = { name: '山魈', position: { x: 3, z: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [boss, passerby];
        game.mapScene.player.position = { x: 0, y: 0, z: 0 };
        game._enemyTarget = boss;
        game._attackWalking = true;
        P.checkSceneMonsterCollision.call(game);
        expect(game._enemyTarget).toBe(boss);
        expect(game.showAttackConfirmation).toHaveBeenCalledTimes(1);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(boss);     // 不是 passerby
        expect(game.clearEnemyInfo).not.toHaveBeenCalled();
    });

    it('selectEnemy 走过去期间 _attackWalking = true；已经在攻击距离内（不走）保持 false', () => {
        game.transientState.sceneMonsters = [];
        game._fillEnemyCard = vi.fn(); game._applyEnemyCardVisibility = vi.fn(); game.showAttackConfirmation = vi.fn();
        game._approachEnemy = P._approachEnemy;                               // 真实方法：判断够不够近 + 调 movePlayerTo
        game.mapScene.player.position = { x: 0, y: 0, z: 0 };
        game.movePlayerTo = vi.fn((_, cb) => { game._arriveCb = cb; });      // 记录到达回调，不真走
        const far = { name: 'BOSS', position: { x: 60, z: 0 }, hp: 1, maxHp: 1 };
        P.selectEnemy.call(game, far);
        expect(game._attackWalking).toBe(true);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(far);
        game._arriveCb();                                                     // 到了 → 复位
        expect(game._attackWalking).toBe(false);
        const near = { name: '近怪', position: { x: 5, z: 0 }, hp: 1, maxHp: 1 };
        game.movePlayerTo.mockClear();
        P.selectEnemy.call(game, near);
        expect(game._attackWalking).toBe(false);                              // 没走
        expect(game.movePlayerTo).not.toHaveBeenCalled();
    });

    it('走向点选目标途中玩家按了键盘（movePlayerTo 复位 _attackWalking）→ 下一拍目标出范围就照常清掉', () => {
        const boss = { name: 'BOSS', position: { x: 60, z: 0 }, hp: 500, maxHp: 500 };
        game.transientState.sceneMonsters = [boss];
        game.mapScene.player.position = { x: 0, y: 0, z: 0 };
        game._enemyTarget = boss;
        game._attackWalking = true;
        P.checkSceneMonsterCollision.call(game);
        expect(game._enemyTarget).toBe(boss);
        game.showAttackConfirmation.mockClear();
        game._attackWalking = false;                                          // movePlayerTo 开头做的事
        P.checkSceneMonsterCollision.call(game);
        expect(game._enemyTarget).toBeNull();
        expect(game.clearEnemyInfo).toHaveBeenCalled();
    });

    // ---- 2026-12-19 玩家 report：站着不动怪走开，关注环 / 攻击按钮要自动收 ----
    it('目标没变时重复 check（qmap 每 6 帧调一次）不重复 showAttackConfirmation（不重建 DOM / 不重绑 onclick）', () => {
        const monster = { name: '雪原狼', position: { x: 0, z: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [monster];
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledTimes(1);
        game.transientState.enemy = monster;                 // 真实 showAttackConfirmation 会写 transientState.enemy（这里被 mock 了）
        for (let i = 0; i < 10; i++) P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledTimes(1);
    });

    it('玩家站着不动、怪走开（被移出场景 / 走出感知范围）→ 自动清关注目标；之后空场景重复 check 不再反复 clearEnemyInfo', () => {
        const monster = { name: '雪原狼', position: { x: 0, z: 0 }, hp: 10, maxHp: 10 };
        game.transientState.sceneMonsters = [monster];
        P.checkSceneMonsterCollision.call(game);
        expect(game.showAttackConfirmation).toHaveBeenCalledWith(monster);
        game.transientState.enemy = monster;
        game.transientState.sceneMonsters = [];             // 怪走开 / 场景里没怪了
        P.checkSceneMonsterCollision.call(game);
        expect(game.clearEnemyInfo).toHaveBeenCalledTimes(1);
        expect(game.transientState.enemy).toBeNull();
        P.checkSceneMonsterCollision.call(game);
        P.checkSceneMonsterCollision.call(game);
        expect(game.clearEnemyInfo).toHaveBeenCalledTimes(1);
    });

    it('障碍推挤 = 脚底椭圆：走进怪立绘（x 差 1 单位）被挡住；走到怪身后（z 差 30 单位 ≈ 56px，屏幕上还在立绘里，但已是"脚底之外"）能走——立绘是竖长的，身后要能站人', () => {
        game.mapScene.obstacles = [{ x: 0, z: 0, radius: 2.2, type: 'enemy', height: 0 }];   // 普通怪：10.5 × 0.6 × 0.35
        game.mapScene.player.position = { x: -10, y: 0, z: 0 };
        expect(P.checkCollision.call(game, -1, 0)).not.toBeNull();     // 26px < (2.2 + 0.5) × 26.26 = 71px
        expect(P.checkCollision.call(game, 0, 15)).not.toBeNull();     // 28px × 2.2 = 61px < 71px（踩到脚底）
        expect(P.checkCollision.call(game, 0, 30)).toBeNull();         // 56px（屏幕上仍在立绘里）× 2.2 = 123px > 71px → 身后能站
        expect(P.checkCollision.call(game, 0, 70)).toBeNull();         // 130px × 2.2 = 285px > 71px
    });

    it('寻路从怪左边绕到右边：绕行只到"脚底"外（z 偏移 ≤ 25 单位），不会绕到屏幕最上/最下（不放大 z 时两排障碍会连成一堵墙）', () => {
        // 真实布局：上排 z=-30、下排 z=+30，x 间距 6.2；玩家沿 z=0（两排正中间）从左往右穿过去
        game.mapScene.obstacles = [
            { x: 0, z: -30, radius: 2.2 }, { x: 6.2, z: 30, radius: 2.2 }, { x: 12.4, z: -30, radius: 2.2 }, { x: 18.6, z: 30, radius: 2.2 },
        ];
        game.mapScene.player.position = { x: -15, y: 0, z: 0 };
        const path = P.findPath.call(game, -15, 0, 30, 0);
        expect(path.length).toBeGreaterThan(2);                        // 不是回退直线
        // 路径上每个点都不在任何障碍里
        for (const p of path) expect(P.checkCollision.call(game, p.x, p.z)).toBeNull();
        // 绕行幅度：z=0 本身就在两排怪的"脚底"之外（|z| 30 × 2.2 > 半径），应该是直线或小幅绕行
        expect(Math.max(...path.map(p => Math.abs(p.z)))).toBeLessThanOrEqual(25);
    });
});

// ==================== 敌人关注目标：头顶详情卡 + 地图高亮 + dock 攻击按钮（L2 ② 删除常驻敌人面板之后）====================
/** 单独加载 map.js，沙箱带记录式 DOM（enemy-hover-card / enemy-attack-btn 等都是带 classList 的假元素） */
function loadMapWithDom() {
    const sizes = loadRealSizes();
    const els = {};
    const el = (id, extra) => (els[id] = Object.assign({
        id, textContent: '', onclick: null, attrs: {}, children: [], style: { setProperty(k, v) { this[k] = v; } },
        offsetWidth: 160, offsetHeight: 48,
        // innerHTML 写入：假 DOM 只需要支持 ''（清空）→ 丢掉子元素；读返回空串
        set innerHTML(v) { if (v === '') this.children.length = 0; else this._html = v; },
        get innerHTML() { return this._html || ''; },
        className: '',
        classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, contains(c) { return this._s.has(c); }, toggle(c, f) { if (f === undefined) f = !this._s.has(c); f ? this._s.add(c) : this._s.delete(c); return f; } },
        setAttribute(k, v) { this.attrs[k] = v; },
        appendChild(c) { this.children.push(c); },
    }, extra || {}));
    ['enemy-hover-card', 'enemy-attack-btn', 'enemy-threat', 'enemy-combat-power', 'enemy-drop-rates', 'enemy-suppression'].forEach(id => el(id));
    const ctx = {
        console, Math, JSON, Date, performance,
        setTimeout: () => 0,
        window: { innerWidth: 1280, innerHeight: 800 },
        document: { getElementById: id => els[id] || null, querySelector: () => null, createElement: () => el('span' + Math.random()) },
        EndlessCultivationGame: function EndlessCultivationGame() {},
        SIZES: sizes,
    };
    vm.createContext(ctx);
    runMapFiles(ctx);
    return { P: ctx.EndlessCultivationGame.prototype, els, ctx };
}

describe('卷轴地图 · 敌人关注目标（头顶详情卡 + 地图高亮 + 敌人身旁双剑攻击按钮）', () => {
    const { P, els, ctx } = loadMapWithDom();
    const card = els['enemy-hover-card'], attackBtn = els['enemy-attack-btn'], threat = els['enemy-threat'], power = els['enemy-combat-power'], drops = els['enemy-drop-rates'];
    let game, focusCalls;
    beforeEach(() => {
        focusCalls = [];
        game = createMockGame();
        for (const n of ['showEnemyInfo', 'clearEnemyInfo', 'showAttackConfirmation', '_enemyDropRates',
                         '_enemyCardSubject', '_fillEnemyCard', '_enemyThreat', '_focusEnemyOnMap', '_applyEnemyCardVisibility', '_positionEnemyCard', '_positionEnemyAttackButton', '_approachEnemy', '_attackTarget', '_dist',
                         'hoverEnemy', 'unhoverEnemy', 'selectEnemy', 'deselectEnemy']) game[n] = P[n];
        game._enemyTarget = null;
        game._attackWalking = false;
        game.calculateEnemyCombatPower = () => 120;
        game.calculatePlayerCombatPower = () => 200;
        game._qmapSetFocusEnemy = (info) => { focusCalls.push(info); return true; };
        game.encounterEnemy = vi.fn();
        game.persistentState.player.luck = 0;
        game.metadata.dropRates = { normal: { white: 60, blue: 30, purple: 8, gold: 2, rainbow: 0 }, elite: { white: 30, blue: 40, purple: 20, gold: 9, rainbow: 1 }, boss: { white: 10, blue: 30, purple: 35, gold: 20, rainbow: 5 } };
    });

    it('showAttackConfirmation：设置 transientState.enemy、关注目标设到地图 + 攻击按钮亮起——但【不显示详情卡】（接近 ≠ 弹卡，玩家 report）', () => {
        const wolf = { name: '雪原狼', level: 3, hp: 30, maxHp: 30, attack: 8, defense: 2, speed: 5, luck: 1 };
        P.showAttackConfirmation.call(game, wolf);
        expect(game.transientState.enemy).toBe(wolf);
        expect(card.classList.contains('hidden')).toBe(true);          // 接近：只亮地图关注环 + 攻击按钮
        expect(attackBtn.classList.contains('hidden')).toBe(false);
        expect(focusCalls).toEqual([wolf]);
    });

    it('卡上只有「打不打得过」和「掉了什么」：名字 / 等级 / HP / 攻防速运 / 精英徽章 / 图标都不填（地图名字牌 + 血条 + 光环已经有了）', () => {
        const elite = { name: '冰原熊', level: 5, hp: 80, maxHp: 80, attack: 14, defense: 4, speed: 3, luck: 0, isElite: true, icon: 'fa-paw' };
        P.hoverEnemy.call(game, elite);
        expect(card.classList.contains('hidden')).toBe(false);
        expect(game._enemyCardShown).toBe(true);
        // 精英：不看战力比，直接「慎重」
        expect(threat.textContent).toBe('慎重');
        expect(threat.className).toBe('q-threat-elite');
        expect(power.textContent).toBe('战力 120');
        // 掉落：只列蓝及以上，只写品质名不写百分比；精英表 → 蓝 / 紫 / 金 / 彩虹（彩虹 1% 四舍五入后 > 0）
        expect(drops.children.map(c => c.textContent)).toEqual(['蓝色', '紫色', '金色', '彩虹']);
        expect(drops.children.map(c => c.className)).toEqual(['q-tag q-rarity-blue', 'q-tag q-rarity-purple', 'q-tag q-rarity-gold', 'q-tag q-rarity-rainbow']);
        expect(drops.classList.contains('hidden')).toBe(false);
        // 卡上没有任何别的元素被写过（旧版的名字 / 等级 / HP / 攻防速运 / 徽章 / 图标元素都不存在了）
        for (const id of ['enemy-name', 'enemy-level', 'enemy-hp', 'enemy-max-hp', 'enemy-attack', 'enemy-defense', 'enemy-speed', 'enemy-luck', 'enemy-elite-badge']) {
            expect(P._fillEnemyCard.toString()).not.toContain(`'${id}'`);
        }
    });

    it('强弱判定 _enemyThreat：普通怪按战力比 速杀（< 0.7）/ 势均（< 1.3）/ 危险；精英 慎重；BOSS 永远 BOSS；玩家战力 0 时按势均不除零', () => {
        const mk = (over) => Object.assign({ name: 'x', level: 1, hp: 1, maxHp: 1 }, over);
        expect(P._enemyThreat.call(game, mk({}), 100, 200).key).toBe('easy');
        expect(P._enemyThreat.call(game, mk({}), 129, 100).key).toBe('even');
        expect(P._enemyThreat.call(game, mk({}), 131, 100).key).toBe('hard');
        expect(P._enemyThreat.call(game, mk({}), 100, 0).key).toBe('even');
        expect(P._enemyThreat.call(game, mk({ isElite: true }), 10, 9999).key).toBe('elite');
        expect(P._enemyThreat.call(game, mk({ isBoss: true }), 10, 9999).key).toBe('boss');
        // class 名和 CSS 词汇一致
        expect(P._enemyThreat.call(game, mk({}), 400, 100).cls).toBe('q-threat-hard');
        expect(P._enemyThreat.call(game, mk({ isBoss: true }), 1, 1).cls).toBe('q-threat-boss');
    });

    it('普通怪按敌我战力比显示 速杀 / 势均 / 危险，文字和 class 一起切', () => {
        const mk = (name) => ({ name, level: 1, hp: 1, maxHp: 1, attack: 1, defense: 0, speed: 1, luck: 0 });
        game.calculateEnemyCombatPower = () => 100; P.hoverEnemy.call(game, mk('弱'));
        expect(threat.textContent).toBe('速杀'); expect(threat.className).toBe('q-threat-easy');
        game.calculateEnemyCombatPower = () => 200; P.hoverEnemy.call(game, mk('当'));
        expect(threat.textContent).toBe('势均'); expect(threat.className).toBe('q-threat-even');
        game.calculateEnemyCombatPower = () => 400; P.hoverEnemy.call(game, mk('强'));
        expect(threat.textContent).toBe('危险'); expect(threat.className).toBe('q-threat-hard');
    });

    it('纯白掉落的怪：掉落行整行 hidden（白装是保底不是信息）；有蓝及以上才显示', () => {
        const white = { white: 100, blue: 0, purple: 0, gold: 0, rainbow: 0 };
        game.metadata.dropRates = { normal: white, elite: white, boss: white };
        P.hoverEnemy.call(game, { name: '白狼', level: 1, hp: 1, maxHp: 1 });
        expect(drops.classList.contains('hidden')).toBe(true);
        expect(drops.children).toHaveLength(0);
        game.metadata.dropRates.normal = { white: 90, blue: 10, purple: 0, gold: 0, rainbow: 0 };
        P.hoverEnemy.call(game, { name: '蓝狼', level: 1, hp: 1, maxHp: 1 });
        expect(drops.classList.contains('hidden')).toBe(false);
        expect(drops.children.map(c => c.textContent)).toEqual(['蓝色']);
    });

    it('BOSS：判定 BOSS（紫）、掉落用 boss 表（蓝 / 紫 / 金 / 彩虹），不写徽章', () => {
        const boss = { name: '麒麟', level: 10, hp: 500, maxHp: 500, attack: 30, defense: 10, speed: 2, luck: 5, isBoss: true };
        P.hoverEnemy.call(game, boss);
        expect(threat.textContent).toBe('BOSS'); expect(threat.className).toBe('q-threat-boss');
        expect(drops.children.map(c => c.textContent)).toEqual(['蓝色', '紫色', '金色', '彩虹']);
    });

    it('hoverEnemy / unhoverEnemy：鼠标移到怪身上弹卡、移开消失；可以悬停非关注目标（地图远处的怪）；悬停不改关注目标 / 不动攻击按钮；同一只已显示时不重填', () => {
        const far = { name: '远处的狼', level: 9, hp: 90, maxHp: 90, attack: 20 };
        const focusBefore = focusCalls.length, btnBefore = attackBtn.className + attackBtn.classList.contains('hidden') + attackBtn.onclick;
        P.hoverEnemy.call(game, far);
        expect(card.classList.contains('hidden')).toBe(false);
        expect(power.textContent).toBe('战力 120');
        expect(focusCalls.length).toBe(focusBefore);                    // 悬停不改关注目标
        expect(attackBtn.className + attackBtn.classList.contains('hidden') + attackBtn.onclick).toBe(btnBefore);   // 也不动攻击按钮（按钮只认关注目标）
        game.calculateEnemyCombatPower = () => 999;                      // 同一只再 hover：已显示 → 不重填
        P.hoverEnemy.call(game, far);
        expect(power.textContent).toBe('战力 120');
        P.unhoverEnemy.call(game);
        expect(card.classList.contains('hidden')).toBe(true);
        expect(game._enemyCardShown).toBe(false);
        P.unhoverEnemy.call(game);                                        // 重复 unhover 不抛
        P.hoverEnemy.call(game, null);                                    // null = 没悬停任何怪
        expect(card.classList.contains('hidden')).toBe(true);
    });

    it('showEnemyInfo 仍然关注目标 + 亮按钮 + 预填卡（下次悬停直接出现），但卡上显示的怪 = 悬停 > 点选，不是关注目标', () => {
        const a = { name: 'A', level: 1, hp: 1, maxHp: 1 }, b = { name: 'B', level: 1, hp: 1, maxHp: 1 };
        P.showEnemyInfo.call(game, a);
        expect(card.classList.contains('hidden')).toBe(true);
        expect(focusCalls).toEqual([a]);
        expect(attackBtn.classList.contains('hidden')).toBe(false);
        expect(attackBtn.attrs['aria-disabled']).toBe('false');
        attackBtn.onclick();
        expect(game.encounterEnemy).toHaveBeenCalledWith(a);
        // 悬停 b 时关注目标换成 a → 卡仍然显示 b 的内容（玩家移动不能把鼠标下那只怪的卡换掉）
        P.hoverEnemy.call(game, b);
        game.calculateEnemyCombatPower = () => 555; P.showEnemyInfo.call(game, a);
        expect(card.classList.contains('hidden')).toBe(false);
        expect(power.textContent).toBe('战力 555');
        expect(game._enemyCardSubject()).toBe(b);
    });

    // ---- 点怪 = 走过去 + 成为攻击目标（2026-12-18 用户定；之前只钉卡不动） ----
    describe('selectEnemy = 钉卡 + 走到怪旁边 + 攻击按钮打它', () => {
        const wolf = { name: '雪原狼', level: 3, hp: 30, maxHp: 30, position: { x: 30, z: 12 } };
        beforeEach(() => {
            game.mapScene = { player: { position: { x: 0, y: 0, z: 0 } }, GROUND_Y: 0, PLAYER_BOUNDARY: 117, DETECTION_RANGE: 26.3 };
            game.movePlayerTo = vi.fn();
            game.transientState.sceneMonsters = [wolf];
        });

        it('selectEnemy：钉卡 + 立刻成为关注目标（关注环 + 攻击按钮直接绑它）+ 走到怪旁边（停在感知范围内，不是踩到脚上）', () => {
            const other = { name: '别的怪', level: 1, hp: 1, maxHp: 1 };
            game.transientState.sceneMonsters = [wolf, other];
            P.showEnemyInfo.call(game, other);                               // 之前关注的是别的怪
            focusCalls.length = 0;
            P.selectEnemy.call(game, wolf);
            expect(game._enemyPin).toBe(wolf);
            expect(card.classList.contains('hidden')).toBe(false);
            expect(game._enemyTarget).toBe(wolf);                            // 攻击目标
            expect(game.transientState.enemy).toBe(wolf);
            expect(focusCalls).toEqual([wolf]);                               // 关注环换到它
            expect(typeof attackBtn.onclick).toBe('function');
            game.mapScene.player.position = { x: 26, y: 0, z: 12 };          // 按钮按下去：够近才打（走路段按 = 继续走，见 _attackTarget 组）
            attackBtn.onclick();
            expect(game.encounterEnemy).toHaveBeenCalledWith(wolf);          // 攻击按钮打的是点的那只
            // 走过去：目标点在怪旁边、感知范围内
            expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
            const [target, onArrival] = game.movePlayerTo.mock.calls[0];
            const d = Math.hypot(target.x - wolf.position.x, target.z - wolf.position.z);
            expect(d).toBeGreaterThan(0);                                    // 不和怪重叠
            expect(d).toBeLessThan(26.3);                                    // 在感知范围内（到了按钮就亮）
            expect(typeof onArrival).toBe('function');
        });

        it('已经站在怪旁边（感知范围内）→ 不走路，直接锁定', () => {
            game.mapScene.player.position = { x: 28, y: 0, z: 12 };           // 离怪 2 单位
            P.selectEnemy.call(game, wolf);
            expect(game.movePlayerTo).not.toHaveBeenCalled();
            expect(game._enemyTarget).toBe(wolf);
            expect(typeof attackBtn.onclick).toBe('function');
        });

        it('怪没有坐标（不在地图上）→ 只钉卡，不设攻击目标、不走', () => {
            const ghost = { name: '幽灵', level: 1, hp: 1, maxHp: 1 };
            P.selectEnemy.call(game, ghost);
            expect(game._enemyPin).toBe(ghost);
            expect(game._enemyTarget).toBeNull();
            expect(game.movePlayerTo).not.toHaveBeenCalled();
        });

        it('没有地图壳（沙箱 / 战斗中）→ 不抛、不走', () => {
            game.mapScene = null;
            expect(() => P.selectEnemy.call(game, wolf)).not.toThrow();
            expect(game.movePlayerTo).not.toHaveBeenCalled();
        });

        it('deselectEnemy（点空白）：取消钉卡 + 取消攻击目标 + 回落到最近怪', () => {
            P.selectEnemy.call(game, wolf);
            expect(game._enemyTarget).toBe(wolf);
            game.checkSceneMonsterCollision = vi.fn();
            P.deselectEnemy.call(game);
            expect(game._enemyPin).toBeNull();
            expect(game._enemyTarget).toBeNull();
            expect(game.checkSceneMonsterCollision).toHaveBeenCalledTimes(1);   // 重新按距离算关注目标
        });

        it('clearEnemyInfo 清 _enemyTarget', () => {
            P.selectEnemy.call(game, wolf);
            P.clearEnemyInfo.call(game);
            expect(game._enemyTarget).toBeNull();
        });

        // ---- 按钮按下去：够近直接打，不够近先走过去、到了直接进战斗（2026-12-18 用户定：方案 a+） ----
        describe('_attackTarget（攻击按钮的 onclick）', () => {
            let arrive;
            beforeEach(() => {
                game.mapScene.player.position = { x: 0, y: 0, z: 0 };
                game.checkSceneMonsterCollision = vi.fn();                   // 到达后的重判（上面碰撞组已测）
                game.movePlayerTo = vi.fn((t, cb) => { arrive = cb; });
                P.selectEnemy.call(game, wolf);                               // 走路（movePlayerTo 被 mock，不会真到）
                expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
                const walk = game.movePlayerTo.mock.calls[0][1];
                walk();                                                       // 模拟到达：onArrival → checkSceneMonsterCollision（mock）
                arrive = null;
            });

            it('按钮亮着但玩家还远（60 单位）→ 按下去不进战斗，而是走过去；到了 onArrival 直接 encounterEnemy', () => {
                game.mapScene.player.position = { x: -30, y: 0, z: 12 };     // 离怪 60
                attackBtn.onclick();
                expect(game.encounterEnemy).not.toHaveBeenCalled();
                expect(game.movePlayerTo).toHaveBeenCalledTimes(2);           // 第二次 = 按钮触发的走路
                const [target, cb] = game.movePlayerTo.mock.calls[1];
                expect(Math.hypot(target.x - wolf.position.x, target.z - wolf.position.z)).toBeLessThan(16);   // 停在「够近」范围内
                expect(typeof cb).toBe('function');
                cb();                                                       // 到了 → 直接打
                expect(game.encounterEnemy).toHaveBeenCalledTimes(1);
                expect(game.encounterEnemy).toHaveBeenCalledWith(wolf);
            });

            it('已经够近（≤ ATTACK_RANGE）→ 按下去直接进战斗，不走', () => {
                game.mapScene.player.position = { x: 30 - 10, y: 0, z: 12 };   // 离怪 10（阈值 26.3 × 0.42 ≈ 11.05）
                attackBtn.onclick();
                expect(game.encounterEnemy).toHaveBeenCalledWith(wolf);
                expect(game.movePlayerTo).toHaveBeenCalledTimes(1);           // 只有 selectEnemy 那一次
            });

            it('走路途中再按一次：不重复发起走路（取消上一次再走 = 闪一下），直接忽略', () => {
                game.mapScene.player.position = { x: -30, y: 0, z: 12 };
                attackBtn.onclick();
                attackBtn.onclick();
                expect(game.movePlayerTo).toHaveBeenCalledTimes(2);           // 第二次按不新增
            });

            it('走到一半点空白（deselectEnemy）→ _attackWalking 复位，onArrive 不进战斗', () => {
                game.mapScene.player.position = { x: -30, y: 0, z: 12 };
                attackBtn.onclick();
                expect(game._attackWalking).toBe(true);
                const cb = game.movePlayerTo.mock.calls[1][1];
                P.deselectEnemy.call(game);
                expect(game._attackWalking).toBe(false);
                cb();                                                       // 即使 onArrive 被调到（真实环境 movePlayerTo 会取消旧动画）
                expect(game.encounterEnemy).not.toHaveBeenCalled();
            });

            it('走近时亮的按钮（showEnemyInfo 绑的，在感知范围 26 内但 > ATTACK_RANGE）也走同一条路：不够近就走', () => {
                const near = { name: '走近的怪', level: 1, hp: 1, maxHp: 1, position: { x: 20, z: 0 } };   // 离玩家 20：在感知范围内、超出攻击范围
                game.transientState.sceneMonsters = [near];
                P.showEnemyInfo.call(game, near);
                attackBtn.onclick();
                expect(game.encounterEnemy).not.toHaveBeenCalled();
                expect(game.movePlayerTo).toHaveBeenCalledTimes(2);
                game.mapScene.player.position = { x: 10, y: 0, z: 0 };       // 离怪 10：够近（阈值 ≈ 11.05）
                attackBtn.onclick();
                expect(game.encounterEnemy).toHaveBeenCalledWith(near);
                expect(game.movePlayerTo).toHaveBeenCalledTimes(2);
            });

            it('怪没有坐标（任务 / 副本里的虚拟怪）→ 不判距离，直接进战斗', () => {
                const ghost = { name: '虚拟怪', level: 1, hp: 1, maxHp: 1 };
                P.showEnemyInfo.call(game, ghost);
                attackBtn.onclick();
                expect(game.encounterEnemy).toHaveBeenCalledWith(ghost);
                expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
            });
        });
    });

    it('_positionEnemyCard：卡贴在锚点上方居中、尖角对准锚点；左右出界钳进视口；太靠上翻到下方（.below）；没锚点 / 卡隐藏时不动', () => {
        const wolf = { name: '雪原狼', level: 3, hp: 30, maxHp: 30 };
        let anchor = { x: 640, y: 300 };
        game._qmapEnemyCardAnchor = () => anchor;
        P.hoverEnemy.call(game, wolf);
        expect(card.style.left).toBe('560px');                           // 640 - 160 / 2
        expect(card.style.top).toBe('246px');                            // 300 - 48 - 6
        expect(card.classList.contains('below')).toBe(false);
        expect(card.style['--q-tip-x']).toBe('80px');                    // 尖角在卡中点
        anchor = { x: 10, y: 300 }; P._positionEnemyCard.call(game);    // 左出界 → 钳到 8px，尖角跟到 14px（不出卡）
        expect(card.style.left).toBe('8px');
        expect(card.style['--q-tip-x']).toBe('14px');
        anchor = { x: 1275, y: 300 }; P._positionEnemyCard.call(game);  // 右出界
        expect(card.style.left).toBe('1112px');                          // 1280 - 160 - 8
        expect(card.style['--q-tip-x']).toBe('146px');                   // 钳到 w - 14，尖角不出卡
        anchor = { x: 640, y: 40 }; P._positionEnemyCard.call(game);    // 太靠上：上方放不下 → 翻到锚点下方
        expect(card.classList.contains('below')).toBe(true);
        expect(card.style.top).toBe('46px');                             // 40 + 6
        P.unhoverEnemy.call(game);
        anchor = { x: 640, y: 300 }; card.style.left = 'unchanged';
        P._positionEnemyCard.call(game);                                 // 卡隐藏 → 不动
        expect(card.style.left).toBe('unchanged');
        P.hoverEnemy.call(game, wolf);
        game._qmapEnemyCardAnchor = () => null; card.style.left = 'keep';
        P._positionEnemyCard.call(game);                                 // 没锚点（怪不在地图上）→ 不动
        expect(card.style.left).toBe('keep');
    });

    it('selectEnemy / deselectEnemy：点一下怪 = 选中钉住（移开鼠标也不消失）；点空白处取消；离开感知范围 clearEnemyInfo 一并清掉', () => {
        const wolf = { name: '雪原狼', level: 3, hp: 30, maxHp: 30, attack: 8 };
        P.selectEnemy.call(game, wolf);
        expect(card.classList.contains('hidden')).toBe(false);
        P.unhoverEnemy.call(game);
        expect(card.classList.contains('hidden')).toBe(false);           // 钉住的不会被 unhover 关掉
        P.deselectEnemy.call(game);
        expect(card.classList.contains('hidden')).toBe(true);
        // 悬停中点选 → 再取消点选：鼠标还在身上，应该还显示
        P.hoverEnemy.call(game, wolf); P.selectEnemy.call(game, wolf);
        P.deselectEnemy.call(game);
        expect(card.classList.contains('hidden')).toBe(false);
        P.unhoverEnemy.call(game);
        expect(card.classList.contains('hidden')).toBe(true);
        // clearEnemyInfo 清所有状态
        P.hoverEnemy.call(game, wolf); P.selectEnemy.call(game, wolf);
        P.clearEnemyInfo.call(game);
        expect(card.classList.contains('hidden')).toBe(true);
        P.unhoverEnemy.call(game);                                         // 已清空，再 unhover 不抛
    });

    it('悬停的怪被击败 / 从场景移除后：下一次 showEnemyInfo（关注目标换了）不能把已消失的怪的卡重新显示出来', () => {
        const a = { name: 'A', level: 1, hp: 1, maxHp: 1 }, b = { name: 'B', level: 1, hp: 1, maxHp: 1 };
        P.hoverEnemy.call(game, a);
        expect(card.classList.contains('hidden')).toBe(false);
        // a 被打掉：逻辑层 clearEnemyInfo（关注目标没了）→ 卡应该关
        P.clearEnemyInfo.call(game);
        expect(card.classList.contains('hidden')).toBe(true);
        P.showEnemyInfo.call(game, b);
        expect(card.classList.contains('hidden')).toBe(true);
    });

    it('幸运值把掉率往高品质挪（每点 0.5%）；百分比 < 1 的品质不显示', () => {
        game.persistentState.player.luck = 20;   // luckBonus = 0.1：white 59.7 / blue 29.85 / purple 8.1 / gold 2.15 / rainbow 0.2
        const r = P._enemyDropRates.call(game, { hp: 1 });
        expect(r.map(x => `${x.rarity}:${x.percent}`)).toEqual(['white:60', 'blue:30', 'purple:8', 'gold:2']);   // rainbow 0.2% 四舍五入为 0 → 不显示
        // 外观由 CSS .q-tag.q-rarity-{rarity} 决定；JS 不再带 colorClass（品质色单一来源）
        expect(r.every(x => x.percent > 0 && x.name)).toBe(true);
        expect(r.every(x => x.colorClass === undefined)).toBe(true);
    });

    it('clearEnemyInfo：详情卡隐藏 + _enemyCardShown 复位、取消地图关注、攻击按钮禁用并解绑 onclick', () => {
        P.showEnemyInfo.call(game, { name: '雪原狼', level: 3, hp: 30, maxHp: 30, attack: 8 });
        P.hoverEnemy.call(game, { name: '雪原狼', level: 3, hp: 30, maxHp: 30, attack: 8 });
        expect(game._enemyCardShown).toBe(true);
        P.clearEnemyInfo.call(game);
        expect(card.classList.contains('hidden')).toBe(true);
        expect(game._enemyCardShown).toBe(false);
        expect(game._enemyHover).toBeNull();
        expect(game._enemyPin).toBeNull();
        expect(focusCalls.at(-1)).toBeNull();
        expect(attackBtn.classList.contains('hidden')).toBe(true);
        expect(attackBtn.attrs['aria-disabled']).toBe('true');
        expect(attackBtn.onclick).toBeNull();
    });

    it('showEnemyInfo / hoverEnemy 没有敌人 / 没有 DOM 元素时不抛错（旧实现对 #enemy-elite-badge / #enemy-info-panel 未判空）', () => {
        game._qmapSetFocusEnemy = undefined;
        expect(() => P.showEnemyInfo.call(game, null)).not.toThrow();
        expect(() => P.showEnemyInfo.call(game, { name: 'x' })).not.toThrow();
        expect(() => P.hoverEnemy.call(game, { name: 'x' })).not.toThrow();
        expect(() => P._positionEnemyCard.call(game)).not.toThrow();   // 没锚点函数
        expect(() => P.clearEnemyInfo.call(game)).not.toThrow();
    });

    it('没有 _qmapSetFocusEnemy（沙箱 / 3D 时代壳）时 showEnemyInfo 仍然填卡 + 亮按钮', () => {
        game._qmapSetFocusEnemy = undefined;
        P.showEnemyInfo.call(game, { name: '雪原狼', level: 3, hp: 30, maxHp: 30 });
        P.hoverEnemy.call(game, { name: '雪原狼', level: 3, hp: 30, maxHp: 30 });
        expect(power.textContent).toBe('战力 120');
        expect(attackBtn.classList.contains('hidden')).toBe(false);
    });

    it('_positionEnemyAttackButton：按 qmap 锚点摆到敌人身旁，钳进视口并让开顶部状态条；按钮隐藏 / 没锚点时不动', () => {
        const wolf = { name: '雪原狼', level: 3, hp: 30, maxHp: 30 };
        game._qmapEnemyAttackAnchor = () => ({ x: 640, y: 300 });
        P.showEnemyInfo.call(game, wolf);
        expect(attackBtn.style.left).toBe('640px');
        expect(attackBtn.style.top).toBe('300px');
        game._qmapEnemyAttackAnchor = () => ({ x: -100, y: 10 });
        P._positionEnemyAttackButton.call(game);
        expect(attackBtn.style.left).toBe('24px');
        expect(attackBtn.style.top).toBe('68px');                       // 44px 状态条 + 24 边距
        game._qmapEnemyAttackAnchor = () => ({ x: 9999, y: 9999 });
        P._positionEnemyAttackButton.call(game);
        expect(attackBtn.style.left).toBe('1256px');                    // 1280 - 24
        expect(attackBtn.style.top).toBe('776px');                      // 800 - 24
        attackBtn.style.left = 'keep';
        game._qmapEnemyAttackAnchor = () => null;
        P._positionEnemyAttackButton.call(game);
        expect(attackBtn.style.left).toBe('keep');                      // 没锚点不动
        P.clearEnemyInfo.call(game);
        attackBtn.style.left = 'stay';
        game._qmapEnemyAttackAnchor = () => ({ x: 640, y: 300 });
        P._positionEnemyAttackButton.call(game);
        expect(attackBtn.style.left).toBe('stay');                      // 按钮隐藏不动
    });

    it('_positionEnemyAttackButton：地图上的怪只有走到攻击距离内（≤ 感知范围 × 0.42）才显示按钮，远了隐藏', () => {
        const wolf = { name: '雪原狼', level: 3, hp: 30, maxHp: 30, position: { x: 20, z: 0 } };
        game.mapScene = { player: { position: { x: 0, y: 0, z: 0 } }, GROUND_Y: 0, PLAYER_BOUNDARY: 117, DETECTION_RANGE: 26.3 };
        game._qmapSetFocusEnemy = () => true;
        game._qmapEnemyAttackAnchor = () => ({ x: 640, y: 300 });
        P._focusEnemyOnMap.call(game, wolf);                            // 距离 20 > 11.05：还在感知范围（关注环亮）但按钮不出现
        expect(attackBtn.classList.contains('hidden')).toBe(true);
        expect(attackBtn.attrs['aria-disabled']).toBe('true');
        game.mapScene.player.position = { x: 12, y: 0, z: 0 };          // 距离 8 ≤ 11.05：够近才亮
        P._positionEnemyAttackButton.call(game);
        expect(attackBtn.classList.contains('hidden')).toBe(false);
        expect(attackBtn.attrs['aria-disabled']).toBe('false');
        expect(attackBtn.style.left).toBe('640px');
        game.mapScene.player.position = { x: 6, y: 0, z: 0 };           // 又走远（距离 14）→ 自动收起
        P._positionEnemyAttackButton.call(game);
        expect(attackBtn.classList.contains('hidden')).toBe(true);
    });

    // ==================== §11 感知层（2026-12-23）：压制行 + 越级确认弹窗 ====================
    describe('§11 压制感知（怪卡压制行 + _attackTarget 越级确认弹窗）', () => {
        beforeEach(() => {
            // 怪卡需要 suppression 元素（loadMapWithDom 已建）；vm 沙箱里 window.EnemyThreatTiers 由用例按需注入
            game.metadata = game.metadata || {};
            game.metadata.realmConfig = null;
        });

        it('怪卡压制行：warning/danger/skull 档显示「高于你 N 级 · 修为约 ×M」；equal / 无档位隐藏', () => {
            const sup = els['enemy-suppression'];
            // equal：隐藏
            P.hoverEnemy.call(game, { name: '同级', level: 1, hp: 1, maxHp: 1, _threatTier: 'equal', _threatMultiplier: 1, _threatLevelGap: 0 });
            expect(sup.classList.contains('hidden')).toBe(true);
            // warning：显示，黄（q-threat-even）
            P.hoverEnemy.call(game, { name: '略高', level: 110, hp: 1, maxHp: 1, _threatTier: 'warning', _threatMultiplier: 1.3, _threatLevelGap: 24 });
            expect(sup.classList.contains('hidden')).toBe(false);
            expect(sup.textContent).toBe('高于你 24 级 · 修为约 ×1.3');
            expect(sup.className).toBe('q-threat q-threat-even');
            // danger：显示，红（q-threat-hard）
            P.hoverEnemy.call(game, { name: '越级', level: 200, hp: 1, maxHp: 1, _threatTier: 'danger', _threatMultiplier: 1.8, _threatLevelGap: 114 });
            expect(sup.textContent).toBe('高于你 114 级 · 修为约 ×1.8');
            expect(sup.className).toBe('q-threat q-threat-hard');
        });

        it('danger/skull 档把战力档强制抬到「危险」：归一化把越级战做成数值势均，卡面不再反向误导（BOSS/精英档位例外不抢）', () => {
            const mk = (over) => Object.assign({ name: 'x', level: 200, hp: 1, maxHp: 1, _threatTier: 'danger', _threatMultiplier: 1.8, _threatLevelGap: 114 }, over);
            // 战力比算出来是「势均」，但压制档 danger → 显示「危险」
            game.calculateEnemyCombatPower = () => 200; game.calculatePlayerCombatPower = () => 200;
            P.hoverEnemy.call(game, mk({}));
            expect(threat.textContent).toBe('危险');
            expect(threat.className).toBe('q-threat-hard');
            // BOSS：战力档语义（BOSS）优先——压制行另行显示，不强行改成「危险」
            P.hoverEnemy.call(game, mk({ isBoss: true }));
            expect(threat.textContent).toBe('BOSS');
            expect(threat.className).toBe('q-threat-boss');
            // 精英同理
            P.hoverEnemy.call(game, mk({ isElite: true }));
            expect(threat.textContent).toBe('慎重');
            expect(threat.className).toBe('q-threat-elite');
        });

        it('_attackTarget：danger/skull 先弹压制确认；确认后 encounterEnemy；取消不打', async () => {
            const wolf = { name: '越级狼', level: 200, hp: 1, maxHp: 1, position: { x: 30, z: 12 }, _threatTier: 'danger' };
            game.mapScene = { player: { position: { x: 30, y: 0, z: 12 } }, GROUND_Y: 0, PLAYER_BOUNDARY: 117, DETECTION_RANGE: 26.3 };
            game.movePlayerTo = vi.fn();
            game.showConfirmModal = vi.fn(async () => true);
            game.calculateTotalLevel = () => 86;
            ctx.window.EnemyThreatTiers = { tier: () => ({ key: 'danger', multiplier: 1.8, levelGap: 114 }) };
            P.showEnemyInfo.call(game, wolf);                                // 绑攻击按钮
            attackBtn.onclick();                                             // async:onclick 不 await,状态推进靠微任务
            for (let i = 0; i < 12; i++) await Promise.resolve();            // modal await → 标记 → 走路判定全部落定
            expect(game.showConfirmModal).toHaveBeenCalledTimes(1);
            expect(game.showConfirmModal.mock.calls[0][0]).toBe('等级压制');
            expect(String(game.showConfirmModal.mock.calls[0][1])).toContain('114 级');
            expect(game.encounterEnemy).toHaveBeenCalledWith(wolf);          // 确认 → 打
            // 确认过一次不再弹（同怪每场一次）
            game.encounterEnemy.mockClear();
            attackBtn.onclick();
            for (let i = 0; i < 12; i++) await Promise.resolve();
            expect(game.showConfirmModal).toHaveBeenCalledTimes(1);          // 没有第二次
            expect(game.encounterEnemy).toHaveBeenCalledWith(wolf);
        });

        it('_attackTarget：取消弹窗 → 不进战斗、不标记已确认（下次再按再弹）', async () => {
            const wolf = { name: '越级狼', level: 200, hp: 1, maxHp: 1, position: { x: 30, z: 12 } };
            game.mapScene = { player: { position: { x: 30, y: 0, z: 12 } }, GROUND_Y: 0, PLAYER_BOUNDARY: 117, DETECTION_RANGE: 26.3 };
            game.showConfirmModal = vi.fn(async () => false);
            game.calculateTotalLevel = () => 86;
            ctx.window.EnemyThreatTiers = { tier: () => ({ key: 'danger', multiplier: 1.8, levelGap: 114 }) };
            P.showEnemyInfo.call(game, wolf);
            attackBtn.onclick();
            for (let i = 0; i < 12; i++) await Promise.resolve();
            expect(game.showConfirmModal).toHaveBeenCalledTimes(1);
            expect(game.encounterEnemy).not.toHaveBeenCalled();              // 取消 → 不打
            expect(wolf._suppressionConfirmed).toBeUndefined();              // 也没标记已确认
            // 下次再按：再弹一次（确认权一直在玩家手里）
            game.showConfirmModal.mockClear();
            game.showConfirmModal = vi.fn(async () => true);
            attackBtn.onclick();
            for (let i = 0; i < 12; i++) await Promise.resolve();
            expect(game.showConfirmModal).toHaveBeenCalledTimes(1);
            expect(game.encounterEnemy).toHaveBeenCalledWith(wolf);
        });

        it('_attackTarget：设置关闭（settings.suppressionConfirm=false）→ danger 档也不弹窗直接打；缺省/true 仍弹窗（新玩家保护）', async () => {
            const wolf = { name: '越级狼', level: 200, hp: 1, maxHp: 1, position: { x: 30, z: 12 } };
            game.mapScene = { player: { position: { x: 30, y: 0, z: 12 } }, GROUND_Y: 0, PLAYER_BOUNDARY: 117, DETECTION_RANGE: 26.3 };
            game.calculateTotalLevel = () => 86;
            ctx.window.EnemyThreatTiers = { tier: () => ({ key: 'danger', multiplier: 1.8, levelGap: 114 }) };
            // 关闭：settings.suppressionConfirm = false → 零弹窗直通战斗
            game.persistentState.settings = { suppressionConfirm: false };
            game.showConfirmModal = vi.fn(async () => true);
            P.showEnemyInfo.call(game, wolf);
            attackBtn.onclick();
            for (let i = 0; i < 12; i++) await Promise.resolve();
            expect(game.showConfirmModal).not.toHaveBeenCalled();
            expect(game.encounterEnemy).toHaveBeenCalledWith(wolf);
            // 缺省（undefined，老档）→ 仍弹窗：默认保护新玩家
            game.persistentState.settings.suppressionConfirm = undefined;
            game.encounterEnemy.mockClear();
            game.showConfirmModal = vi.fn(async () => true);
            const wolf2 = { ...wolf, _suppressionConfirmed: undefined };
            P.showEnemyInfo.call(game, wolf2);
            attackBtn.onclick();
            for (let i = 0; i < 12; i++) await Promise.resolve();
            expect(game.showConfirmModal).toHaveBeenCalledTimes(1);
            expect(game.encounterEnemy).toHaveBeenCalledWith(wolf2);
        });

        it('_attackTarget：equal/warning 档不弹窗直接打；虚拟怪（无坐标）也零拦截（副本/任务 BOSS 不打扰）', async () => {
            game.calculateTotalLevel = () => 86;
            ctx.window.EnemyThreatTiers = { tier: () => ({ key: 'warning', multiplier: 1.3, levelGap: 24 }) };
            const near = { name: '略高的怪', level: 110, hp: 1, maxHp: 1, position: { x: 30, z: 12 } };
            game.mapScene = { player: { position: { x: 30, y: 0, z: 12 } }, GROUND_Y: 0, PLAYER_BOUNDARY: 117, DETECTION_RANGE: 26.3 };
            game.showConfirmModal = vi.fn(async () => true);
            P.showEnemyInfo.call(game, near);
            attackBtn.onclick();
            for (let i = 0; i < 12; i++) await Promise.resolve();
            expect(game.showConfirmModal).not.toHaveBeenCalled();            // warning 档零打扰
            expect(game.encounterEnemy).toHaveBeenCalledWith(near);
            // 虚拟怪：没有 position → 直通 encounterEnemy
            const ghost = { name: '任务 BOSS', level: 500, hp: 1, maxHp: 1 };
            P.showEnemyInfo.call(game, ghost);
            attackBtn.onclick();
            for (let i = 0; i < 12; i++) await Promise.resolve();
            expect(game.showConfirmModal).not.toHaveBeenCalled();
            expect(game.encounterEnemy).toHaveBeenCalledWith(ghost);
        });
    });
});

describe('任务 BOSS 强制召唤（forceSpawnQuestBoss）', () => {
    const P = loadMap();
    let game;
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.metadata = { enemyTypes: ENEMY_TYPES };
        game.calculateTotalLevel = () => 10;
        game.getEnemyCategory = () => 'QUAD';
        game.mainQuestSystem = {
            getCurrentQuestDef: () => ({ id: 'q1', name: '测试任务' }),
            getCurrentQuestState: () => ({ completed: false, objectives: [{ type: 'kill_boss', targetBoss: '麒麟', current: 0 }] })
        };
        // 模拟 qmap 壳：createEnemyGroup 自己会把敌人条目 push 进 mapScene.enemies 并按立绘半径注册障碍
        game.mapScene = {
            _qmap: true, scene: {}, PLAYER_BOUNDARY: 117,
            player: { position: { x: 0, y: 0, z: 0 } },
            enemies: [], obstacles: [],
        };
        game.createEnemyGroup = vi.fn((info) => {
            game.mapScene.enemies.push({ model: {}, info, active: true, healthBar: { isVisible: true } });
            game.registerObstacle(info.position.x, info.position.z, 4.64, 'enemy', !!info.isFlying, info.position.y || 0);
            return game.mapScene.enemies[game.mapScene.enemies.length - 1].model;
        });
        game.createHealthBar = vi.fn(() => ({ scaling: {}, position: {}, isVisible: false }));
    });

    it('召唤后 mapScene.enemies / obstacles 各只多 1 条（以前 createEnemyGroup 已注册，forceSpawnQuestBoss 又用 0.6 半径重复注册一次）', () => {
        expect(P.forceSpawnQuestBoss.call(game)).toBe(true);
        expect(game.mapScene.enemies).toHaveLength(1);
        expect(game.mapScene.enemies[0].info.name).toBe('BOSS麒麟');
        expect(game.mapScene.enemies[0].info.questBoss).toBe(true);
        expect(game.mapScene.obstacles).toHaveLength(1);
        expect(game.mapScene.obstacles[0].radius).toBe(4.64);   // 用的是 createEnemyGroup（qmap）按立绘算的半径
        expect(game.createHealthBar).not.toHaveBeenCalled();   // 血条由 qmap 容器自带，不再另造 Babylon 血条
        expect(game.transientState.sceneMonsters).toHaveLength(1);
    });

    it('没有 kill_boss 目标 / 任务已完成 → false，不生成任何东西', () => {
        game.mainQuestSystem.getCurrentQuestState = () => ({ completed: false, objectives: [{ type: 'kill', target: '雪原狼', current: 0 }] });
        expect(P.forceSpawnQuestBoss.call(game)).toBe(false);
        game.mainQuestSystem.getCurrentQuestState = () => ({ completed: true, objectives: [] });
        expect(P.forceSpawnQuestBoss.call(game)).toBe(false);
        expect(game.mapScene.enemies).toHaveLength(0);
        expect(game.mapScene.obstacles).toHaveLength(0);
    });

    it('该 BOSS 已在场景里 → 不重复召唤，只高亮', () => {
        game.transientState.sceneMonsters.push({ name: 'BOSS麒麟', isBoss: true });
        game.highlightMiniMapBoss = vi.fn();
        expect(P.forceSpawnQuestBoss.call(game)).toBe(true);
        expect(game.createEnemyGroup).not.toHaveBeenCalled();
        expect(game.highlightMiniMapBoss).toHaveBeenCalledWith('麒麟');
    });
});

describe('飞行怪判定：数据驱动 enemyTypes.flying（不再按名字猜 getEnemyCategory）', () => {
    const P = loadMap();
    let game;
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        // 名字里没有任何旧的"飞行关键字"，但 flying: true → 必须飞；反过来名字像飞禽但 flying: false → 不飞
        game.metadata = {
            enemyTypes: [
                { name: '沙暴魔', id: 'sandstorm_demon', baseHp: 10, baseAttack: 1, baseDefense: 1, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-wind', flying: true },
                { name: '岩鹰', id: 'rock_eagle', baseHp: 10, baseAttack: 1, baseDefense: 1, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-wind', flying: false },
            ],
            mapEnemyMapping: { 'm-fly': ['沙暴魔'], 'm-ground': ['岩鹰'] },
            mapBackgrounds: [{ type: 'm-fly', name: '飞' }, { type: 'm-ground', name: '地' }]
        };
        game.persistentState = { currentBackgroundIndex: 0, player: { level: 1 } };
        game.calculateTotalLevel = () => 1;
        // 旧判定方法已删除：模拟"不存在"（返回 undefined 也不能影响结果）
        game.getEnemyCategory = undefined;
    });

    it('createEnemy：flying: true → isFlying + position.y 在 BIRD_MIN/MAX 之间；flying: false → 不飞且 y=0', () => {
        const fly = P.createEnemy.call(game, ['normal'], 0, 0, 0, 0);
        expect(fly.baseName).toBe('沙暴魔');
        expect(fly.isFlying).toBe(true);
        expect(fly.position.y).toBeGreaterThanOrEqual(8);
        expect(fly.position.y).toBeLessThanOrEqual(25);

        game.persistentState.currentBackgroundIndex = 1;
        const ground = P.createEnemy.call(game, ['normal'], 0, 0, 0, 0);
        expect(ground.baseName).toBe('岩鹰');
        expect(ground.isFlying).toBe(false);
        expect(ground.position.y).toBe(0);
    });

    it('forceSpawnQuestBoss：BOSS 按种族判定（沙暴魔 BOSS 飞，岩鹰 BOSS 不飞）', () => {
        game.mapScene = { _qmap: true, scene: {}, PLAYER_BOUNDARY: 117, player: { position: { x: 0, y: 0, z: 0 } }, enemies: [], obstacles: [] };
        game.createEnemyGroup = vi.fn(() => ({}));
        const mk = (boss) => ({
            getCurrentQuestDef: () => ({ id: 'q1', name: '测试' }),
            getCurrentQuestState: () => ({ completed: false, objectives: [{ type: 'kill_boss', targetBoss: boss, current: 0 }] })
        });
        game.mainQuestSystem = mk('沙暴魔');
        expect(P.forceSpawnQuestBoss.call(game)).toBe(true);
        expect(game.transientState.sceneMonsters[0].isFlying).toBe(true);
        game.transientState.sceneMonsters = [];
        game.mainQuestSystem = mk('岩鹰');
        expect(P.forceSpawnQuestBoss.call(game)).toBe(true);
        expect(game.transientState.sceneMonsters[0].isFlying).toBe(false);
    });
});

// ==================== createEnemy 走 EnemyScaling（2026-12-20 平衡重构 §3.2）====================
// 玩家 report「120 多级打不过 80 级的普通怪」：旧公式 base × (1 + g·(L−1)) 下海妖 Lv80 def 271 > T80 玩家 atk 243 → 免疫。
// 契约：地图怪 = EnemyScaling.scaleEnemy(种族, 等级, kind, 本地图种族池, realmConfig)——与 baseHp/baseAttack/baseDefense 无关；
//       种族档按【本地图】池分位（全局分位会让山峰全 weak、天界全 strong）。
describe('createEnemy · 怪物属性走 EnemyScaling 标尺（玩家 report：等级战斗力和怪物战斗力不匹配）', () => {
    const P = loadMap();
    const meta = gameMetadata;
    let game;
    beforeEach(() => {
        game = withMapMethods(createMockGame(), P);
        game.metadata = {
            enemyTypes: meta.enemyTypes,
            realmConfig: meta.realmConfig,
            mapEnemyMapping: { 'xianxia-mountain': ['海妖', '山精', '冰原熊'] },
            mapBackgrounds: [{ type: 'xianxia-mountain' }]
        };
        game.persistentState.currentBackgroundIndex = 0;
        game.rollEnemyLevel = () => 80;
    });
    const E = P.__EnemyScaling;

    it('普通怪：hp / atk / def = scaleEnemy(种族, Lv, normal, 本地图池)，不再读 baseHp / baseAttack / baseDefense', () => {
        const e = P.createEnemy.call(game, ['normal', 'normal'], 0, 0, 0, 0);
        const row = meta.enemyTypes.find(t => t.name === e.baseName);
        // 沙箱里的 game 用 ['海妖', '山精', '冰原熊'] 当 xianxia-mountain 的池（上面 beforeEach）
        const pool = ['海妖', '山精', '冰原熊'].map(n => meta.enemyTypes.find(t => t.name === n));
        const s = E.scaleEnemy(row, 80, 'normal', pool, meta.realmConfig);
        expect(e.level).toBe(80);
        expect(e.hp).toBe(s.hp);
        expect(e.attack).toBe(s.attack);
        expect(e.defense).toBe(s.defense);
        expect(e.maxHp).toBe(s.hp);
        expect(e.speed).toBe(row.baseSpeed);
    });

    it('种族档按本地图池分位（不是全局）：这张图里冰原熊（11）weak、山精（12）mid、海妖（25）strong', () => {
        const shanjing = meta.enemyTypes.find(t => t.name === '山精');
        const haiyao = meta.enemyTypes.find(t => t.name === '海妖');
        const xiong = meta.enemyTypes.find(t => t.name === '冰原熊');
        const pool = [haiyao, shanjing, xiong];
        expect(E.raceTier(xiong, pool)).toBe(0.9);
        expect(E.raceTier(shanjing, pool)).toBe(1.0);
        expect(E.raceTier(haiyao, pool)).toBe(1.1);
        // 同 Lv 同 kind：属性只差 tier 倍（pool 直接指定种族，不走随机）
        const atk = (name) => P.createEnemy.call(game, ['normal'], 0, 0, 0, 0, undefined, [name]);
        const weak = atk('冰原熊');
        const strong = atk('海妖');
        expect(weak.baseName).toBe('冰原熊');
        expect(strong.baseName).toBe('海妖');
        expect(strong.hp / weak.hp).toBeCloseTo(1.1 / 0.9, 0);
        expect(strong.attack).toBeGreaterThan(weak.attack);
        // 全局分位下海妖（25）绝不是 strong（第四批后全表 151 只、baseAttack 编码地图进度 21~220，
        // 海妖落前 1/3 → weak；本地图分位才有 strong）——锁「全局分位 ≠ 地图内分位」这个不变式
        expect(E.raceTier(haiyao, meta.enemyTypes)).not.toBe(1.1);
    });

    it('投诉现场不复现：海妖 Lv80 的防 < T80 裸装玩家的攻（旧：271 > 243 → 每击 1 点）', () => {
        game.metadata.mapEnemyMapping['xianxia-mountain'] = ['海妖'];
        const e = P.createEnemy.call(game, ['normal'], 0, 0, 0, 0);
        expect(e.baseName).toBe('海妖');
        const P80 = E.standardPlayerStats(80, meta.realmConfig);
        expect(e.defense).toBeLessThan(P80.attack);
        // 旧值 hp 4860 / atk 617 / def 271（baseHp 120 / baseAttack 25 / baseDefense 11 按 ×0.5 / ×0.3 每级涨）
        expect(e.hp).toBeLessThan(1000);
        expect(e.attack).toBeLessThan(P80.attack * 2);
    });

    it('精英 / BOSS 用 kind 系数：精英血 = 普通 ×2、BOSS 血 ≈ 普通 ×3.8（同种族同等级）；旧 (1+bonus) 已删', () => {
        game.metadata.mapEnemyMapping['xianxia-mountain'] = ['海妖'];
        const n = P.createEnemy.call(game, ['normal'], 0, 0, 0, 0);
        const el = P.createEnemy.call(game, ['elite'], 0, 0, 0, 0);
        const b = P.createEnemy.call(game, ['boss'], 0, 0, 0, 0);
        expect(el.hp).toBeCloseTo(n.hp * 2, -1);
        expect(b.hp).toBeCloseTo(n.hp * 3.8, -1);
        expect(el.isElite).toBe(true);
        expect(b.isBoss).toBe(true);
        expect(b.bonus).toBe(1.0);
        // 精英攻反而略低于普通（拉长战斗，不是每击更疼）
        expect(el.attack).toBeLessThan(n.attack);
        expect(b.defense).toBeGreaterThan(n.defense);
    });

    it('speed / luck 不随等级涨（旧 +20%/级 → L80 闪避顶满）：任意等级都是种族 baseSpeed / luck 1', () => {
        game.metadata.mapEnemyMapping['xianxia-mountain'] = ['海妖'];
        for (const L of [1, 50, 80, 500, 2010]) {
            game.rollEnemyLevel = () => L;
            const e = P.createEnemy.call(game, ['normal'], 0, 0, 0, 0);
            expect(e.speed).toBe(meta.enemyTypes.find(t => t.name === '海妖').baseSpeed);
            expect(e.luck).toBe(1);
        }
    });

    it('主线 BOSS（forceSpawnQuestBoss）也走 EnemyScaling(kind=boss)，等级 = rollEnemyLevel({ zone: 2, kind: boss })（和本章野生 BOSS 同一带）；带 chapter 标 → 算章节门槛', () => {
        game.mapScene = { _qmap: true, scene: {}, PLAYER_BOUNDARY: 117, player: { position: { x: 0, y: 0, z: 0 } }, enemies: [], obstacles: [] };
        game.createEnemyGroup = vi.fn(() => ({}));
        game.calculateTotalLevel = () => 118;
        game.rollEnemyLevel = vi.fn(() => 120);
        game.getCurrentChapterIndex = () => 2;
        game.mainQuestSystem = {
            getCurrentQuestDef: () => ({ id: 'q1', name: '测试' }),
            getCurrentQuestState: () => ({ completed: false, objectives: [{ type: 'kill_boss', targetBoss: '海妖', current: 0 }] })
        };
        expect(P.forceSpawnQuestBoss.call(game)).toBe(true);
        const boss = game.transientState.sceneMonsters[0];
        expect(game.rollEnemyLevel).toHaveBeenCalledWith({ zone: 2, kind: 'boss' });
        expect(boss).toMatchObject({ chapter: 2, zone: 2, questBoss: true, isBoss: true });
        const row = meta.enemyTypes.find(t => t.name === '海妖');
        // 沙箱 mapping 里只有 mountain（池 ['海妖','山精','冰原熊']）→ 海妖 strong；poolFor 用沙箱的 mapping 保持一致
        const s = E.scaleEnemy(row, 120, 'boss', E.poolFor(row, game.metadata.mapEnemyMapping, meta.enemyTypes), meta.realmConfig);
        expect(s.tier).toBe(1.1);
        expect(boss.level).toBe(120);
        expect([boss.hp, boss.maxHp]).toEqual([s.hp, s.hp]);
        expect(boss.attack).toBe(s.attack);
        expect(boss.defense).toBe(s.defense);
    });
});
