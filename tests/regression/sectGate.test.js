/**
 * 宗门是「办事」功能的唯一入口 —— 跨文件契约
 *
 * 用户决策（2026-12-19）：「任务 / 秘境 / 主线 / 商店 / 图鉴 / 仙玉 / 充值 应该在宗门里面，随时都可以用不合理」
 * + 「dock 现在占住太多地方了」。
 *
 * 规则：
 *   - 商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉（含充值卡密）只在宗门建筑里（metadata.sect.features[].action）
 *   - dock 只留随身功能：背包 / 技能 / 灵兽 / 自动 / 攻击（index.html #hud-dock）
 *   - 建筑点击 → game.js::_interactSectFeature 按 action 直接调系统方法（不再借 dock 按钮 click，按钮已经没了）
 *   - 野外要有「回家」提示：主线 / 每日任务可交时 #return-sect-btn 上的 #sect-badge 亮（替代原 dock 红点）
 *   - dock 右下角竖排：--hud-dock: 0，地图铺到底；窄屏（≤ 720px）退回横栏
 *   - A2 世界地图底图：Images/qstyle/world-map.webp（去水印），不再引用旧 Images/world_map.jpg
 *
 * 2026-12-19 晚追记（玩家：「宗门图片太小了，和人物 size 完全不匹配」「初始在宗门是不是和剧情冲突」）：
 *   - 建筑标高度 = 角色屏幕高 × 1.1（qmap.js 每帧写 --sect-node-h），不再 CSS 写死 56px；间距 12 → 18 不叠
 *   - 开场 0_chapter_start 改成「青云宗外门弟子 + 掌门喊话」+ 一页「去仙侠山峰」引导；武者卷 5 段村庄旧剧情删
 *   - 新号开篇剧情在登录初始化时触发（之前从来没播过）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

const ROOT = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const norm = (s) => s.replace(/\r\n/g, '\n');
import { loadGameSrc } from '../utils/loadGameSrc.js';

const GAME_SRC = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接
const INDEX_SRC = norm(read('index.html'));
const MQ_SRC = norm(read('mainQuest.js'));
const DQ_SRC = norm(read('dailyQuest.js'));
const CSS = INDEX_SRC.slice(INDEX_SRC.lastIndexOf('\n    <style>'));
/** story-data.js 的 mainStoryScenes（window.StoryData）：走 loadRealGame 的 vm 沙箱，不手写解析 */
function loadStoryScenes() {
    return loadRealGame({ files: ['story-data.js'] }).sandbox.StoryData.mainStoryScenes;
}

const SECT_ONLY = ['shop', 'mainQuest', 'dailyQuest', 'dungeon', 'collection', 'jade'];
// 2026-12-29 用户定案：顶部 5 键 = 背包 / 突破（可突破亮、灰态点击开确认弹窗） / 技能配置 / 灵兽 / 自动
// （原 4 键的 #skill-tree-btn 改名 #skill-config-btn，新增 #breakthrough-hud-btn）
const TOP_IDS = ['open-inventory-btn', 'breakthrough-hud-btn', 'skill-config-btn', 'pet-manage-btn', 'auto-battle-btn'];
/** 这些 dock 按钮 id 在 2026-12-19 之前存在，现在删了；index.html 里不应再出现（2026-12-20 底部 dock 整体移除） */
const REMOVED_DOCK_IDS = ['shop-btn', 'main-quest-btn', 'daily-quest-btn', 'dungeon-btn', 'collection-btn', 'vip-shop-btn', 'recharge-btn', 'dock-attack-btn'];

function sliceMethod(src, sig) {
    // 2026-12-29 game 拆分：壳 class 形态 `    name(…) {` 与补丁挂载形态 `    P.name = function` 都支持
    let i = src.indexOf('    ' + sig);
    if (i < 0) {
        const name = sig.replace(/\(.*/, '');
        i = src.indexOf(`    P.${name} = `);
        expect(i, sig).toBeGreaterThan(0);
    }
    const rest = src.slice(i + 1);
    const m = rest.search(/\n    (?:[A-Za-z_]+\([^)]*\) \{|P\.\w+ = (?:async )?function|\/\/ ====|\/\*\*)/);
    return src.slice(i, i + 1 + (m > 0 ? m : rest.length));
}

function mkGame(env) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = { currentBackgroundIndex: 0, mapZone: 0, player: { energy: 50, maxEnergy: 100, realm: { currentRealm: 0, currentStage: 1, currentLevel: 1 }, waypoints: ['sect'] }, resources: { spiritStones: 0 } };
    g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null };
    return g;
}

describe('宗门功能归属 · game-metadata.js', () => {
    const features = gameMetadata.sect.features;

    it('每个 feature 有 action（替代旧的 panel=dock 按钮 id）；7 个宗门专属功能都在：shop / mainQuest / dailyQuest / dungeon / collection / jade(+skills / pets 野外也留)', () => {
        for (const f of features) {
            expect(f.panel, `${f.id} 还留着 panel 字段（dock 按钮已删）`).toBeUndefined();
            if (f.kind === 'panel') expect(typeof f.action, f.id).toBe('string');
        }
        const actions = features.map(f => f.action);
        for (const a of SECT_ONLY) expect(actions, `缺 ${a}`).toContain(a);
        expect(actions).toContain('skills');
        expect(actions).toContain('pets');
        expect(actions).toContain('sectHall');
        // 10 个建筑（2026-12-22 传送阵退役：9 旧 + 仙玉阁 + 宗门大殿 − 传送阵）
        expect(features).toHaveLength(10);
    });

    it('仙玉阁 jade-pavilion：在坊市外侧、x 等距、icon fa-gem、image 已登记（2026-12-19 出图，-cut.webp 在磁盘上）', () => {
        const jade = features.find(f => f.action === 'jade');
        expect(jade.id).toBe('jade-pavilion');
        expect(jade.label).toBe('仙玉阁');
        expect(jade.icon).toBe('fa-gem');
        expect(jade.image).toBe('Images/qstyle/sect-jade-pavilion-cut.webp');
        const shop = features.find(f => f.action === 'shop');
        expect(jade.x).toBeLessThan(shop.x);
        expect(shop.x - jade.x).toBeGreaterThanOrEqual(12);
    });

    it('宗门大殿 sect-hall：最右 x=72（传送阵退役后右翼左移补位：18/36/54/72）、action sectHall = 宗门建设入口（未做，提示建设中）', () => {
        const hall = features.find(f => f.action === 'sectHall');
        expect(hall.id).toBe('sect-hall');
        expect(hall.x).toBe(72);
        expect(hall.image).toBe('Images/qstyle/sect-sect-hall-cut.webp');
        const opener = sliceMethod(GAME_SRC, '_sectOpen(');   // 2026-12-29 拆分：复用拼接源
        expect(opener).toMatch(/sectHall:[\s\S]*建设中/);
    });

    // 2026-12-19 玩家 report「宗门图片太小、和人物 size 不匹配」：建筑从 CSS 写死 56px（FA 图标尺寸）放大到角色 1.1 倍
    // （≈ 210px），间距 12（≈ 190px）会叠 → 拉到 18（≈ 285px）。两端 x = ±90 仍在地图半宽 117 内。
    it('x 等距 18（传送阵退役后右翼左移补位，5+4 无空档）、间距 > 建筑宽、nearRange < 间距一半', () => {
        const xs = features.map(f => f.x).sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBe(18);
        expect(Math.min(...xs)).toBe(-90);                        // 左翼 5 个 −90..−18
        expect(Math.max(...xs)).toBe(72);                         // 右翼 4 个 18..72（10 项 + 掌门居中无法满对称，无空档即可）
        expect(gameMetadata.sect.nearRange).toBeLessThan(18 / 2);
        expect(Math.max(...xs.map(Math.abs))).toBeLessThanOrEqual(117);
        // 间距 18 单位换像素（pxPerUnit = 3 段 × 2048 / 234）要 > 建筑宽（角色 1.1 倍：segH 1152 × heroH 0.24 × 1.1，camScale 两边同乘消掉）
        const pxPerUnit = (3 * 2048 - 2 * 0) / 234;           // SEAM_OVERLAP 对总量影响 < 2%，忽略
        const nodeW = 1152 * 0.24 * 1.1;
        expect(18 * pxPerUnit).toBeGreaterThan(nodeW);
    });

    it('建筑标高度 = 角色屏幕高 × 1.1，由 qmap-sect.js 每帧写 --sect-node-h（CSS 不再写死 56px）', () => {
        // qmap-sect.js 的方法挂在 P（原型对象）上：P._qmapSyncSectLayer = function () { … }；下一条 P.xxx 或注释块开头为界
        const qmap = norm(read('qmap-sect.js'));
        const i = qmap.indexOf('P._qmapSyncSectLayer = function () {');
        expect(i).toBeGreaterThan(0);
        const sync = qmap.slice(i, qmap.indexOf('\n    };', i));
        expect(sync).toMatch(/heroPx = QM\.state\.mapper\.segH \* QM\.state\.art\.heroH\.near \* mapLayer\.scale\.y/);
        expect(sync).toMatch(/nodeH = Math\.round\(heroPx \* 1\.1\)/);
        expect(sync).toMatch(/layer\.style\.setProperty\('--sect-node-h', nodeH \+ 'px'\)/);
        expect(sync).toMatch(/if \(layer\._nodeH !== nodeH\)/);        // 只在变化时写，不每帧改 style
        const css = INDEX_SRC.slice(INDEX_SRC.lastIndexOf('\n    <style>'), INDEX_SRC.indexOf('</style>', INDEX_SRC.lastIndexOf('\n    <style>')));
        expect(css).toMatch(/\.q-sect-node-has-img \.q-sect-node-icon\s*\{[^}]*width:\s*var\(--sect-node-h, 56px\)/);
        expect(css).not.toMatch(/\.q-sect-node-has-img \.q-sect-node-icon\s*\{[^}]*width:\s*56px/);
    });

    // 2026-12-19 玩家 report：「为什么人在宗门走动会被建筑遮住」。根因：悬浮层 z-10 在 canvas 之上，玩家是 canvas 里的
    // sprite；建筑标脚踩可行走带正中（toPx(x, 0)），玩家 z ∈ [−117, 117] 能走到带子上半部 → 站到建筑后面被整个盖掉。
    // 56px 时不明显，放大到 200px 后暴露。「建筑脚抬到带子上沿之上」试过不行：压到背景主殿、玩家上沿离建筑脚只剩 11px；
    // 限制玩家 z 又让广场少一半。改成标准做法：玩家和建筑盒在屏幕上有重叠 → 该建筑半透明（.q-sect-node-behind）。
    it('玩家走到建筑后面 → 该建筑半透明（x / y 盒重叠判定，走近高亮照旧）', () => {
        const qmap = norm(read('qmap-sect.js'));
        const i = qmap.indexOf('P._qmapSyncSectLayer = function () {');
        expect(i).toBeGreaterThan(0);
        const sync = qmap.slice(i, qmap.indexOf('\n    };', i));
        expect(sync).toMatch(/classList\.toggle\('q-sect-node-behind', behind\)/);
        expect(sync).toMatch(/dxPx < halfW \+ heroPx \* 0\.15 \* k && \(pHero\.y - heroPx \* k\) < p\.y \+ 10 \* k/);   // x 盒重叠 + 头顶在建筑脚线之上
        expect(sync).toMatch(/sectWorldToLayer\(pl\.x, pl\.z\)/);                // 玩家脚 y 按真实 z 算（不是固定中线）
        // 建筑脚仍在带子正中（不抬）：抬到上沿会压主殿、余量只有 11px
        const fn = qmap.slice(qmap.indexOf('function sectWorldToLayer(x, z = SECT_NODE_Z) {'), qmap.indexOf('function sectWorldToLayer(x, z = SECT_NODE_Z) {') + 900);
        expect(fn).toMatch(/toPx\(x, z\)/);
        expect(qmap).toMatch(/const SECT_NODE_Z = 0;/);
        // CSS：半透明在 icon 和名字贴上，有过渡
        const css = INDEX_SRC.slice(INDEX_SRC.lastIndexOf('\n    <style>'), INDEX_SRC.indexOf('</style>', INDEX_SRC.lastIndexOf('\n    <style>')));
        expect(css).toMatch(/\.q-sect-node-behind \.q-sect-node-icon\s*\{[^}]*opacity:\s*0\.\d+/);
        expect(css).toMatch(/\.q-sect-node-behind \.q-sect-node-label\s*\{[^}]*opacity:\s*0\.\d+/);
        // 用真实 MAP_ART 复算（段像素，camScale 两边同乘消掉）：玩家盒 y ∈ [footY(z) − heroPx, footY(z)]，
        // 建筑脚线 footY(0)；判定 = 玩家头顶 < 建筑脚线 + 10。玩家 276 比建筑 304 矮——站建筑正前方头也在脚线之上，一样被盖
        const env = loadRealGame({ files: [] });   // qmap 4 文件在默认清单（2026-12-29 拆分）
        const art = env.sandbox.QArt.MAP_ART.sect;
        const segH = 1152, boundary = 117;
        const walkMin = segH * art.walk.yMin, walkMax = segH * art.walk.yMax;
        const zPx = (walkMax - walkMin) / (boundary * 2);                      // 1 逻辑 z 单位 = 多少段像素
        const heroPx = segH * art.heroH.near, nodeH = heroPx * 1.1;
        const footY = (z) => walkMin + (z + boundary) * zPx;
        const behindY = (z) => (footY(z) - heroPx) < footY(0) + 10;
        expect(behindY(-117), '正后方').toBe(true);
        expect(behindY(0), '同线').toBe(true);
        expect(behindY(60), '前方一点').toBe(true);
        expect(behindY(117), '最前方', String(footY(117) - heroPx)).toBe(true);   // 头仍比建筑脚线高 → 建筑盖头，要半透明
        // x 判定用盒宽：相邻建筑（18 单位）不半透明，走近半径（7）内半透明
        const pxPerUnit = (2048 * 3 - 240 * 2) / (boundary * 2);
        const halfW = nodeH / 2 + heroPx * 0.15;
        expect(18 * pxPerUnit, '相邻建筑中心距 px').toBeGreaterThan(halfW);
        expect(7 * pxPerUnit, '走近半径内').toBeLessThan(halfW);
    });
});

describe('开场剧情对得上出生地（2026-12-19：出生在宗门，原「山村少年 / 村庄」开场和站在掌门前冲突）', () => {
    afterEach(() => vi.unstubAllGlobals());
    const SCENES = loadStoryScenes();
    it('0_chapter_start：青云宗外门弟子 + 掌门喊话，不再有村庄 / 村长', () => {
        const s = SCENES['0_chapter_start'];
        const text = JSON.stringify(s);
        expect(text).toMatch(/青云宗的一名外门弟子/);
        expect(text).toMatch(/"speaker":"掌门"/);
        expect(text).not.toMatch(/村庄|村长|村民|王婶/);
    });
    it('选项分支走完后有一页「去仙侠山峰」引导（宗门无怪，第一个任务要去山峰打）', () => {
        const s = SCENES['0_chapter_start'];
        const last = s.pages[s.pages.length - 1];
        expect(s.pages[s.pages.length - 2].choices).toBeDefined();        // 引导页紧跟选择页（分支 → _lastLinearIndex + 1）
        expect(last.text).toMatch(/仙侠山峰/);
        expect(last.text).toMatch(/传送门/);
        expect(last.next).toBeUndefined();
        for (const k of ['brave_charge', 'cautious_observe', 'fearful_follow']) {
            expect(s._pageMap[k]).toBeDefined();
            expect(s._pageMap[k].next).toBeUndefined();                     // 分支页不再跳 → 线性回到引导页
        }
    });
    it('新号第一个任务（真实模板生成：visit_map → 仙侠山峰）指向宗门外，文案没有村庄 / 村民', () => {
        // 宗门无怪，新手第一个任务得去山峰——模板顺序 ['visit_map', 'kill_normal']，initLevelQuests 先激活第一个
        const env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js'] });
        const g = createGameInstance(env.Game);
        g.metadata = gameMetadata;
        g.persistentState = { player: { realm: { currentRealm: 0, currentStage: 1, currentLevel: 1 } }, mainQuest: { questData: {} }, mainStory: { viewedScenes: [], currentScene: null } };
        const mq = new env.sandbox.MainQuestSystem(g);
        mq.initLevelQuests(0, 1, 1);
        expect(mq.selectQuestTemplates(0, 1, 1)).toEqual(['visit_map', 'kill_normal']);   // 第一个是探索
        const all = mq.getCurrentLevelQuests();
        expect(all).toHaveLength(2);
        expect(all[0].objectives[0].type).toBe('visit_map');
        expect(all[0].objectives[0].targetMap).toBe('xianxia-mountain');
        expect(all[1].objectives[0].subType).toBe('normal');
        expect(JSON.stringify(all)).not.toMatch(/村民|村庄/);
        // 激活的只有第一个（第二个按顺序解锁）
        expect(Object.keys(g.persistentState.mainQuest.questData)).toEqual([all[0].id]);
    });
    it('旧静态表 mainStoryQuests[0][0] 描述也不再有村庄（只做 id → 名字回退，但别留矛盾文案）', () => {
        const q1 = gameMetadata.mainStoryQuests[0][0];
        expect(q1.id).toBe('warrior_awaken');
        expect(q1.description).not.toMatch(/村民|村庄/);
    });
    it('武者卷 5 段「村庄 → 上山拜师」旧剧情已删（零触发点，和新开场矛盾）', () => {
        for (const k of ['awaken_complete', 'seek_master_complete', 'train_complete', 'first_battle_complete', 'warrior_peak_complete']) {
            expect(SCENES[k], k).toBeUndefined();
        }
    });
    it('新号开篇剧情在登录初始化时触发（之前只在 initLevelQuests 抛异常的 catch 里才播 = 从来没播过）', () => {
        // game.js 登录时的主线初始化：!hasQuestData → initLevelQuests 成功后，viewedScenes 为空 → triggerStory('{realm}_chapter_start')
        const i = GAME_SRC.indexOf('初始化新任务 -');
        expect(i).toBeGreaterThan(0);
        const block = GAME_SRC.slice(i, GAME_SRC.indexOf('} catch (e) {', i));
        expect(block).toMatch(/viewedScenes/);
        expect(block).toMatch(/viewed\.length === 0/);
        expect(block).toMatch(/mainQuestSystem\.triggerStory\(realm \+ '_chapter_start'\)/);
        // 老路径（initMainQuest）仍然保留：突破境界进新境界时用它
        expect(MQ_SRC).toMatch(/initMainQuest\(realmIndex\) \{[\s\S]*triggerStory\(realmIndex \+ '_chapter_start'\)/);
    });
    it('开场选项的好感度「掌门」真的加得上（初始化表 9 角色里没有掌门；引擎原来 affinity[char] !== undefined 直接丢）', () => {
        // 真实 StoryEngine.handleChoice：新号 affinity 表（game.js 新号初始化那 9 个）没有「掌门」
        const env = loadRealGame({ files: ['story-engine.js', 'affinitySystem.js'] });
        const g = createGameInstance(env.Game);
        const saves = [];
        g.saveGameState = () => saves.push(1);
        g.persistentState = {
            mainStory: { viewedScenes: [], currentScene: '0_chapter_start', choices: {}, flags: {},
                // 和 game.js 新号初始化 / affinitySystem.defaultAffinity 同一张表（9 角色，无掌门）
                affinity: { '村长': 0, '师尊': 0, '师兄': 0, '弟子': 0, '长老': 0, '故友': 0, '天道之音': 0, '神秘旅者': 0, '小霜': 0 } }
        };
        g.affinitySystem = new env.sandbox.AffinitySystem(g);
        g.metadata = gameMetadata;
        const se = new env.sandbox.StoryEngine(g);
        se.currentSceneId = '0_chapter_start';
        se.storyPageIndex = 3;
        const choicePage = SCENES['0_chapter_start'].pages[3];
        vi.stubGlobal('document', { getElementById: () => null });   // 没有 DOM：翻页分支全部走空
        se.handleChoice(choicePage, 0);                        // brave_charge：affinity 掌门 +2
        expect(g.persistentState.mainStory.affinity['掌门']).toBe(2);
        expect(saves.length).toBeGreaterThanOrEqual(1);        // 加好感度要存档（走 addAffinity）
        expect(g.persistentState.mainStory.affinity['村长']).toBe(0);   // 别的角色不动
        // 老 key 照旧累加
        se.handleChoice({ choices: [{ text: 'x', affinity: { '师尊': 1 } }] }, 0);
        expect(g.persistentState.mainStory.affinity['师尊']).toBe(1);
    });
});

describe('宗门功能归属 · index.html', () => {
    it('dock 已移除：背包 / 技能 / 灵兽 / 自动 收到顶部状态条，7 个宗门专属按钮和旧攻击按钮都不在 index.html 里', () => {
        const nav = INDEX_SRC.slice(INDEX_SRC.indexOf('<nav'), INDEX_SRC.indexOf('</nav>'));
        for (const id of TOP_IDS) expect(nav, `顶部缺 ${id}`).toMatch(new RegExp(`id="${id}"`));
        expect(nav).toMatch(/class="hud-top-actions"/);
        expect((nav.match(/class="hud-top-btn/g) || []).length).toBe(5);
        expect(INDEX_SRC).not.toContain('id="hud-dock"');
        expect(INDEX_SRC).not.toContain('class="dock-btn');
        for (const id of REMOVED_DOCK_IDS) expect(INDEX_SRC, `${id} 还在 index.html 里`).not.toMatch(new RegExp(`id="${id}"`));
        // 新版攻击按钮：靠近敌人时出现在敌人身旁（fixed 悬浮 + 双剑交叉动画），不在顶部 / 底部占位
        expect(INDEX_SRC).toMatch(/id="enemy-attack-btn"[^>]*class="[^"]*\benemy-attack-btn\b[^"]*\bhidden\b/);
        expect(INDEX_SRC).toContain('enemy-attack-swords');
    });

    it('#return-sect-btn 带 #sect-badge 红点（野外提示回家交任务），默认 hidden；.hud-badge 绝对定位在 .hud-icon-btn（relative）上', () => {
        const btn = INDEX_SRC.slice(INDEX_SRC.indexOf('id="return-sect-btn"'), INDEX_SRC.indexOf('id="return-sect-btn"') + 500);
        expect(btn).toMatch(/id="sect-badge"[^>]*class="[^"]*\bhud-badge\b[^"]*\bhidden\b/);
        expect(btn.indexOf('id="sect-badge"')).toBeLessThan(btn.indexOf('</button>'));
        expect(CSS).toMatch(/\.hud-icon-btn\s*\{[^}]*position:\s*relative/);
        expect(CSS).toMatch(/\.hud-badge\s*\{[^}]*position:\s*absolute/);
        expect(CSS).toMatch(/\.hud-badge\.hidden\s*\{\s*display:\s*none/);
    });

    it('仙玉商店里有充值卡密入口（#vip-shop-recharge-btn → 关仙玉商店、开充值弹窗）', () => {
        const modal = INDEX_SRC.slice(INDEX_SRC.indexOf('id="vip-shop-modal"'), INDEX_SRC.indexOf('id="vip-shop-modal"') + 3000);
        expect(modal).toMatch(/id="vip-shop-recharge-btn"[^>]*>[\s\S]{0,200}充值卡密/);
        const bind = GAME_SRC.match(/bindEvent\('#vip-shop-recharge-btn',\s*'click',\s*\(\)\s*=>\s*\{([\s\S]*?)\}\);/);
        expect(bind, '没有 #vip-shop-recharge-btn 的绑定').not.toBeNull();
        expect(bind[1]).toContain('this.closeVIPShopModal()');
        expect(bind[1]).toContain('this.openRechargeModal()');
    });

    it('没有 dock：地图铺到底（bottom: 0），顶部按钮组不换行；窄屏只留图标省空间', () => {
        expect(CSS).not.toMatch(/#hud-dock\s*\{/);
        expect(CSS).toMatch(/#game-area-container\s*\{[^}]*bottom:\s*0/);
        expect(CSS).not.toMatch(/--hud-dock/);
        const actionsCss = CSS.slice(CSS.indexOf('.hud-top-actions {'), CSS.indexOf('}', CSS.indexOf('.hud-top-actions {')));
        expect(actionsCss).toMatch(/display:\s*flex/);
        expect(actionsCss).toMatch(/flex-shrink:\s*0/);
        const mqAt = CSS.indexOf('@media (max-width: 1279px) {');
        expect(mqAt).toBeGreaterThan(0);
        const mq = CSS.slice(mqAt, mqAt + 500);
        expect(mq).toMatch(/\.hud-top-btn\s*\{[^}]*width:\s*30px/);
        expect(mq).toMatch(/\.hud-top-btn > span\s*\{\s*display:\s*none/);
    });

    it('敌人身旁双剑攻击按钮是 fixed 悬浮层（z-index < 战斗全屏层 100），双剑交叉 + 脉冲动画，不占布局', () => {
        expect(INDEX_SRC).toMatch(/id="battle-modal"[^>]*z-index:\s*100/);
        const atkCss = CSS.slice(CSS.indexOf('.enemy-attack-btn {'), CSS.indexOf('}', CSS.indexOf('.enemy-attack-btn {')));
        expect(atkCss).toMatch(/position:\s*fixed/);
        expect(atkCss).toMatch(/border-radius:\s*50%/);
        expect(atkCss).toMatch(/animation:\s*enemy-attack-pulse/);
        expect(Number(atkCss.match(/z-index:\s*(\d+)/)[1])).toBeLessThan(100);
        expect(CSS).toMatch(/\.enemy-attack-btn\.hidden\s*\{\s*display:\s*none/);
        expect(CSS).toMatch(/\.enemy-attack-swords \.sword-l\s*\{[^}]*rotate\(-45deg\)/);
        expect(CSS).toMatch(/\.enemy-attack-swords \.sword-r\s*\{[^}]*rotate\(45deg\)/);
        expect(CSS).toMatch(/@keyframes enemy-attack-pulse/);
    });
});

describe('宗门功能归属 · game.js::_interactSectFeature（真实方法）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码：panel 分支按 f.action 查 SECT_ACTIONS 表直接调系统方法，不再 getElementById(f.panel).click()', () => {
        const body = sliceMethod(GAME_SRC, '_interactSectFeature(');
        expect(body).toContain('this._sectOpen(f.action)');
        expect(body).not.toMatch(/getElementById\(f\.panel\)/);
        const opener = sliceMethod(GAME_SRC, '_sectOpen(');
        for (const a of SECT_ONLY.concat(['skills', 'pets', 'sectHall'])) expect(opener, `SECT_ACTIONS 缺 ${a}`).toMatch(new RegExp(`\\b${a}:`));
        expect(opener).toContain('openShopModal()');
        expect(opener).toContain('openVIPShopModal()');
        expect(opener).toContain('showMainQuestPanel()');
        expect(opener).toContain('showDailyQuestPanel()');
        expect(opener).toContain('showDungeonList()');
        expect(opener).toContain('openCollectionModal()');
    });

    it('真实方法：不在宗门 → 任何 action 都不开面板（野外没有这些功能）', () => {
        const g = mkGame(env);
        g.persistentState.currentBackgroundIndex = 1;
        g.openShopModal = vi.fn();
        expect(g._interactSectFeature('shop')).toBe(false);
        expect(g.openShopModal).not.toHaveBeenCalled();
    });

    it('真实方法：在宗门 → 6 个专属 action 各调对应系统方法；未知 action → false 不抛；sectHall → 提示建设中', () => {
        const g = mkGame(env);
        const calls = [];
        g.openShopModal = () => calls.push('shop');
        g.openVIPShopModal = () => calls.push('jade');
        g.showDungeonList = () => calls.push('dungeon');
        g.mainQuestSystem = { showMainQuestPanel: () => calls.push('mainQuest') };
        g.dailyQuestSystem = { showDailyQuestPanel: () => calls.push('dailyQuest') };
        g.openCollectionModal = () => calls.push('collection');
        g.openSkillTreeModal = () => calls.push('skills');
        g.openPetManagementModal = () => calls.push('pets');
        g.showAlertModal = (title, msg) => calls.push(`alert:${title}|${msg}`);
        for (const f of gameMetadata.sect.features) if (f.kind === 'panel') g._interactSectFeature(f.id);   // teleport / npc 分支不在这条测试范围
        for (const a of SECT_ONLY.concat(['skills', 'pets'])) expect(calls, `没开 ${a}: ${calls}`).toContain(a);
        expect(calls.some(c => c.startsWith('alert:') && c.includes('建设中'))).toBe(true);
        expect(g._interactSectFeature('no-such-feature')).toBe(false);
    });

    it('源码：7 个已删 dock 按钮的 bindEvent 一并删掉（不留死绑定）', () => {
        for (const id of REMOVED_DOCK_IDS) expect(GAME_SRC, `#${id}`).not.toMatch(new RegExp(`'#${id}'`));
    });
});

describe('宗门功能归属 · 任务红点转到回宗门按钮', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('mainQuest / dailyQuest 的红点都写 #sect-badge（野外有可交任务 → 回家提示），不再写已删的 #main-quest-badge / #daily-quest-badge', () => {
        expect(MQ_SRC).not.toContain("'main-quest-badge'");
        expect(DQ_SRC).not.toContain("'daily-quest-badge'");
        expect(MQ_SRC).toMatch(/updateSectBadge|sect-badge/);
        expect(DQ_SRC).toMatch(/updateSectBadge|sect-badge/);
        expect(INDEX_SRC).not.toMatch(/id="main-quest-badge"|id="daily-quest-badge"/);
    });

    it('真实方法 + 真实 MainQuestSystem / DailyQuestSystem：主线接了没做完 → 亮；做完 → 灭；每日有可领 → 亮', () => {
        env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js', 'dailyQuest.js'] });
        const g = mkGame(env);
        const badge = { cls: new Set(['hidden']), classList: { add(...c) { c.forEach(x => badge.cls.add(x)); }, remove(...c) { c.forEach(x => badge.cls.delete(x)); }, toggle(c, on) { on ? badge.cls.add(c) : badge.cls.delete(c); }, contains(c) { return badge.cls.has(c); } } };
        env.sandbox.document = { getElementById: (id) => (id === 'sect-badge' ? badge : null) };
        g.mainQuestSystem = new env.sandbox.MainQuestSystem(g);
        g.dailyQuestSystem = new env.sandbox.DailyQuestSystem(g);
        expect(typeof g._updateSectBadge).toBe('function');

        // 主线：questData 里有当前任务且未完成（getCurrentQuestDef → generateQuestForLevel 读 metadata.mainQuestConfig / realmConfig）
        g.persistentState.mainQuest = { currentRealm: 0, currentStage: 1, currentLevel: 1, currentLevelQuestIndex: 0, questData: {}, completedQuests: [] };
        const firstQuest = g.mainQuestSystem.getCurrentQuestDef();
        expect(firstQuest, 'metadata 里应有主线任务').toBeTruthy();
        g.persistentState.mainQuest.questData[firstQuest.id] = { progress: 0, completed: false };
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(false);
        g.persistentState.mainQuest.questData[firstQuest.id].completed = true;
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(true);
        // 每日：做完没领
        g.persistentState.dailyQuests = { quests: [{ id: 'q1', completed: true, claimed: false }] };
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(false);
        g.persistentState.dailyQuests.quests[0].claimed = true;
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(true);
    });
});

describe('宗门建筑感叹号（2026-12-26 玩家 report「主线藏在任务栏很容易忘」）', () => {
    let env;
    // 契约：任务建筑（任务榜 task-board=主线 / 日常 daily-board=每日，按 features[].action 定位）在
    // _qmapSyncSectLayer 每帧同步时挂 .q-sect-node-alert（CSS ::after 画金色「!」角标），
    // 有可接/可交任务的建筑亮、做完的建筑灭。与回宗门按钮红点同源（_updateSectBadge 同一套判定），
    // 但落在宗门场景的建筑上——玩家在宗门里抬头就看见「哪个建筑有事」，不用开面板。
    it('源码：CSS 有 .q-sect-node-alert 样式（::after content "!"）；qmap-sect.js 同步逻辑引用该类', () => {
        expect(CSS).toMatch(/\.q-sect-node-alert/);
        expect(CSS).toMatch(/q-sect-node-alert[^}]*content:\s*['"]!/);
        const QMAP_SRC = norm(read('qmap-sect.js'));
        expect(QMAP_SRC).toMatch(/q-sect-node-alert/);
    });

    it('真实 _qmapSyncSectLayer（slice 函数体跑）：主线有未完成任务 → 任务榜建筑挂 alert；完成 → 摘除；每日做完可领 → 日常建筑亮', () => {
        env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js', 'dailyQuest.js'] });
        const g = mkGame(env);
        // _qmapSyncSectLayer 引用 qmap 模块闭包（state / mapLayer / sectWorldToLayer），沙箱里没有——
        // 按 L116 同款手法切出函数表达式，闭包符号用 new Function 参数注入桩（判定逻辑本身走真码）
        const qmap = norm(read('qmap-sect.js'));
        const start = qmap.indexOf('P._qmapSyncSectLayer = function () {');
        expect(start).toBeGreaterThan(0);
        // slice 含函数收尾 "\n    };"（+7 = 该标记长度），否则函数体缺最后一个 "}" 没法 eval
        const end = qmap.indexOf('\n    };', start);
        const src = qmap.slice(start, end + 7);
        // 宗门建筑按钮桩：features 用真实表，节点按 feature id 建。
        // cls 集合用闭包持有（classList 方法引用它，断言直接读 btn.cls）
        const mkBtn = (f) => {
            const cls = new Set();
            const btn = { dataset: { feature: f.id }, style: { setProperty() {} }, cls };
            btn.classList = {
                add: (...c) => c.forEach(x => cls.add(x)),
                remove: (...c) => c.forEach(x => cls.delete(x)),
                toggle: (c, on) => { (on === undefined ? !cls.has(c) : !!on) ? cls.add(c) : cls.delete(c); },
                contains: (c) => cls.has(c),
            };
            return btn;
        };
        const buttons = gameMetadata.sect.features.map(mkBtn);
        const layerStub = { classList: { contains: () => false }, _nodeH: undefined, style: { setProperty() {} }, querySelectorAll: () => buttons };
        // slice 尾含 "};"——剥掉尾分号拿合法函数表达式；闭包符号用 new Function 参数注入桩
        // （2026-12-29 拆分：源码里 state → QM.state，注入 QM 命名空间桩，state 形参保持不变）
        const fnSrc = src.slice(src.indexOf('function')).trim().replace(/;\s*$/, '');
        const sync = new Function('document', 'QM', 'mapLayer', 'sectWorldToLayer', `return (${fnSrc});`)(
            // document 桩：layer 查询
            { getElementById: (id) => (id === 'sect-feature-layer' ? layerStub : null) },
            { state: { mapper: { segH: 1152 }, art: { heroH: { near: 0.24 } } }, getLayer: () => ({ scale: { y: 1 } }), getApp: () => ({ screen: { width: 1280, height: 800 } }) },   // QM（QM.state 只取 segH / heroH.near；sync 还调 getLayer/getApp）
            { scale: { y: 1 } },                                          // mapLayer
            () => ({ x: 0, y: 0, ky: 1 })                                 // sectWorldToLayer
        );
        const boardOf = (action) => {
            const f = gameMetadata.sect.features.find(x => x.action === action);
            return buttons.find(b => b.dataset.feature === f.id);
        };
        const questBoard = boardOf('mainQuest');
        const dailyBoard = boardOf('dailyQuest');

        // 主线：有未完成任务 → 任务榜亮
        g.persistentState.mainQuest = { currentRealm: 0, currentStage: 1, currentLevel: 1, currentLevelQuestIndex: 0, questData: {}, completedQuests: [] };
        g.mainQuestSystem = new env.sandbox.MainQuestSystem(g);
        g.dailyQuestSystem = new env.sandbox.DailyQuestSystem(g);
        const mq = g.mainQuestSystem;
        const firstQuest = mq.getCurrentQuestDef();
        expect(firstQuest, 'metadata 里应有主线任务').toBeTruthy();
        g.persistentState.mainQuest.questData[firstQuest.id] = { progress: 0, completed: false };
        sync.call(g);
        expect(questBoard.cls.has('q-sect-node-alert'), '主线未完成 → 任务榜亮感叹号').toBe(true);
        // 每日：未做 → 不亮；做完可领 → 亮；领完 → 灭
        g.persistentState.dailyQuests = { quests: [{ id: 'q1', completed: false, claimed: false }] };
        sync.call(g);
        expect(dailyBoard.cls.has('q-sect-node-alert')).toBe(false);
        g.persistentState.dailyQuests.quests[0].completed = true;
        sync.call(g);
        expect(dailyBoard.cls.has('q-sect-node-alert'), '每日做完可领 → 日常建筑亮').toBe(true);
        g.persistentState.dailyQuests.quests[0].claimed = true;
        sync.call(g);
        expect(dailyBoard.cls.has('q-sect-node-alert')).toBe(false);
        // 主线完成 → 任务榜灭
        g.persistentState.mainQuest.questData[firstQuest.id].completed = true;
        sync.call(g);
        expect(questBoard.cls.has('q-sect-node-alert')).toBe(false);
    });
});

describe('A2 · 世界地图底图', () => {
    it('showMapSelectionPanel 用 Images/qstyle/world-map.webp（去水印），旧 Images/world_map.jpg 不再引用（第四批：底图改 worldMapPages[].bg 动态拼，主岛页 bg = world-map）', () => {
        expect(GAME_SRC).toContain('Images/qstyle/${p.bg}.webp');       // 页签底图统一走 worldMapPages.bg
        expect(GAME_SRC).not.toContain('Images/world_map.jpg');
        expect(existsSync(new URL('Images/qstyle/world-map.webp', ROOT))).toBe(true);
    });

    it('文件是真 WebP（RIFF/WEBP 头）；去水印结果由 scripts/art/process_maps.py --single 目检（2026-12-19 wm-after.png）', () => {
        const buf = readFileSync(new URL('Images/qstyle/world-map.webp', ROOT));
        expect(buf.slice(0, 4).toString('ascii')).toBe('RIFF');
        expect(buf.slice(8, 12).toString('ascii')).toBe('WEBP');
    });
});
