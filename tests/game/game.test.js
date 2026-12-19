/**
 * game.js 顶层契约测试（真实源码）
 *
 * 这里放「跨面板的 UI 基础件」在 game.js 里的契约。面板自身的 DOM 契约在各自模块的测试里。
 * 2026-12-19 起也放「玩家可见等级」的行为测试（真实 game.js，loadRealGame 沙箱）。
 */
import { describe, test, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

const SRC = readFileSync(new URL('../../game.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const MQ = readFileSync(new URL('../../mainQuest.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const UI = readFileSync(new URL('../../src/ui/UIManager.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fnBody = (name) => {
    const i = SRC.search(new RegExp(`\\n    (?:async )?${name}\\(`));
    if (i < 0) return '';
    // 到下一个 4 空格缩进的方法 / 类结束
    const rest = SRC.slice(i + 1);
    const m = rest.slice(1).search(/\n    (?:[a-zA-Z_$][\w$]*\([^)]*\)\s*\{|\/\*\*|}\n)/);
    return m < 0 ? rest : rest.slice(0, m + 1);
};

describe('game.js · 悬停提示只由 CSS 伪元素负责（L3）', () => {
    test('initTooltips 不再创建 .custom-tooltip：L1 起 [data-tooltip]::after 已是纸白 Q 版提示，JS 再画一个深灰块会叠成双重 tooltip', () => {
        const body = fnBody('initTooltips');
        expect(body.length).toBeGreaterThan(0);
        expect(body).not.toMatch(/createElement\(/);              // 不建 DOM
        expect(body).not.toMatch(/className\s*=\s*['"]custom-tooltip/);
        expect(body).not.toMatch(/addEventListener\(['"]mouse/);   // 不挂 hover 事件
    });

    test('bindEvents 仍调用 initTooltips（保留调用点，方法本身可以退化为空操作或只做初始化标记）', () => {
        expect(SRC).toMatch(/this\.initTooltips\(\);/);
    });
});

// ---------- 玩家可见等级统一用「总等级」（2026-12-19 设计决定） ----------
// 背景：突破时 realm.currentLevel 重置为 1，但怪物等级 / 经验 / 难度锁都按 calculateTotalLevel() 算。
// 玩家面板「3阶 · Lv.6」和怪「雪原狼 Lv.57」同屏两套数字；突破完自己还「掉回 1 级」。
// 决定：内部公式全部不动，只改可见出口，全部从 game.getLevelDisplay() / getTotalLevelAt() 取值。
//   - 人物面板 #level-modal：总等级（阶段内进度由旁边的「N阶」+ 突破提示承担）
//   - 顶栏徽章 nav-realm-level：「（3阶 · Lv.26）」
//   - 升级日志：「恭喜你升级到27级」
//   - 突破提示：「需要达到 Lv.70（圆满 20/20）才能突破」= 总等级门槛 + 阶段内进度
//   - 主线 reach_level：「达到 Lv.28（当前: 26级）」；面板头「Lv.26（初期 6/10）」
const REALM_CONFIG = [
    { name: '武者', stages: [
        { name: '初期', levelCap: 10 }, { name: '中期', levelCap: 10 }, { name: '后期', levelCap: 10 },
        { name: '圆满', levelCap: 20 }, { name: '大圆满', levelCap: 20 }
    ] },
    { name: '炼气', stages: [{ name: '初期', levelCap: 20 }, { name: '中期', levelCap: 30 }] }
];

function mkLevelGame(realm = { currentRealm: 0, currentStage: 3, currentLevel: 6 }) {
    const env = loadRealGame();
    const g = createGameInstance(env.Game);
    g.metadata = { realmConfig: REALM_CONFIG };
    g.persistentState = {
        player: { realm, exp: 0, maxExp: 100, hp: 100, maxHp: 100, attack: 10, defense: 5, luck: 1, energy: 50, maxEnergy: 50 },
        resources: { breakthroughStones: 999, spiritStones: 0, jade: 0, herbs: 0, iron: 0 }
    };
    g.addBattleLog = vi.fn();
    g.getActualStats = () => ({ maxHp: 100, maxEnergy: 50, attack: 10, defense: 5, luck: 1, speed: 10 });
    g._computedCache = { equipmentEffects: null, questCache: null };
    g.equipmentSystem = {
        calculateEquipmentEffects: () => ({}), cleanupEquipmentColorClass: vi.fn(),
        updateCharacterEquipmentDisplayModal: vi.fn(), updateRefineInfoModal: vi.fn()
    };
    g.updateCharacterBodyImageModal = vi.fn();
    g.uiManager = { updatePlayerStats: vi.fn(), updateExpAndLevel: vi.fn(), updateRealmInfo: vi.fn() };
    g.__sandbox = env.sandbox;
    return g;
}

/** 沙箱里的 document：game.js 跑在 vm context，vi.stubGlobal 改不到它，要直接改沙箱的 document */
const stubDom = (g) => {
    const els = {};
    g.__sandbox.document = {
        getElementById: (id) => els[id] ??= { textContent: '', innerHTML: '', className: '', dataset: {}, classList: { add: vi.fn(), remove: vi.fn() }, style: {}, disabled: false, setAttribute: vi.fn(), removeAttribute: vi.fn(), addEventListener: vi.fn() },
        querySelector: () => null, querySelectorAll: () => []
    };
    return els;
};

describe('getLevelDisplay / getTotalLevelAt（玩家可见等级的唯一真相源）', () => {
    test('武者三阶 Lv.6 → 总等级 26（10 + 10 + 6），阶段内 6 / 10', () => {
        expect(mkLevelGame().getLevelDisplay()).toEqual({ total: 26, inStage: 6, cap: 10, stageName: '后期' });
    });

    test('突破后 currentLevel 重置为 1，总等级不降反升：三阶 10/10 → 四阶 1/20 是 30 → 31', () => {
        const g = mkLevelGame({ currentRealm: 0, currentStage: 3, currentLevel: 10 });
        expect(g.getLevelDisplay().total).toBe(30);
        g.persistentState.player.realm = { currentRealm: 0, currentStage: 4, currentLevel: 1 };
        expect(g.getLevelDisplay().total).toBe(31);
    });

    test('跨大境界：炼气一阶 Lv.1 = 武者 70 级 + 1 = 71', () => {
        const d = mkLevelGame({ currentRealm: 1, currentStage: 1, currentLevel: 1 }).getLevelDisplay();
        expect(d.total).toBe(71);
        expect(d.stageName).toBe('初期');
    });

    test('getTotalLevelAt(阶段内等级) = 总等级 − 阶段内 + 目标：三阶 Lv.6 时「达到 8 级」= 28', () => {
        const g = mkLevelGame();
        expect(g.getTotalLevelAt(8)).toBe(28);
        expect(g.getTotalLevelAt(1)).toBe(21);
        expect(g.getTotalLevelAt(10)).toBe(30);
    });

    test('getTotalLevelAt 可指定基准境界 / 阶段（主线面板头用 mq 视角，不跟玩家当前 realm 走）', () => {
        const g = mkLevelGame({ currentRealm: 0, currentStage: 3, currentLevel: 6 });
        expect(g.getTotalLevelAt(1, { currentRealm: 0, currentStage: 1 })).toBe(1);
        expect(g.getTotalLevelAt(3, { currentRealm: 0, currentStage: 2 })).toBe(13);
        expect(g.getTotalLevelAt(5, { currentRealm: 1, currentStage: 2 })).toBe(95);   // 武者 70 + 炼气初期 20 + 5
    });

    test('realmConfig 缺失 / realm 缺失不抛：退回 currentLevel / 1', () => {
        const g = mkLevelGame();
        g.metadata = {};
        expect(g.getLevelDisplay().total).toBe(6);
        delete g.persistentState.player.realm;
        expect(g.getLevelDisplay()).toEqual({ total: 1, inStage: 1, cap: 0, stageName: '' });
    });
});

describe('玩家可见出口都走总等级（真实 game.js 行为）', () => {
    test('人物面板 #level-modal 显示总等级（updateCharacterModal）；升级动画仍能找到元素；updateUI 不再写不存在的 #level', () => {
        const g = mkLevelGame();
        const els = stubDom(g);
        g.updateCharacterModal();
        expect(els['level-modal'].textContent).toBe(26);
        g.triggerLevelUpAnimation();
        expect(els['level-modal'].classList.add).toHaveBeenCalledWith('level-up-animation');
        delete els['level'];
        expect(fnBody('updateUI')).not.toMatch(/getElementById\('level'\)/);   // 死代码已删，行为由下面的源码契约锁
    });

    test('升级日志写总等级：「恭喜你升级到27级！」', () => {
        const g = mkLevelGame();
        // 刚好升 1 级：Lv.6 的需求（_migratePlayerProgress 会把 maxExp 重算成这个值）
        g.persistentState.player.exp = 100 * Math.pow(6, 1.35);
        g.audioSystem = {};
        g.mainQuestSystem = { initLevelQuests: vi.fn(), trackMainQuestProgress: vi.fn() };
        stubDom(g);
        g.checkLevelUp();
        expect(g.persistentState.player.realm.currentLevel).toBe(7);
        const msg = g.addBattleLog.mock.calls.map(c => c[0]).find(t => /恭喜你升级/.test(t));
        expect(msg).toMatch(/^恭喜你升级到27级/);
    });

    test('突破提示 = 总等级门槛 + 阶段内进度：「需要达到 Lv.50（圆满 20/20）才能突破」', () => {
        const g = mkLevelGame({ currentRealm: 0, currentStage: 4, currentLevel: 7 });
        const els = stubDom(g);
        g.updateBreakthroughState();
        expect(els['breakthrough-requirement-modal'].textContent).toBe('需要达到 Lv.50（圆满 20/20）才能突破');
        expect(els['breakthrough-btn'].setAttribute).toHaveBeenCalledWith('data-tooltip', '需要达到 Lv.50（圆满 20/20）才能突破');
    });

    test('等级不够时 attemptBreakthrough 的 warning 也带总等级门槛（旧版「Lv.20」是阶段内数字）', () => {
        const g = mkLevelGame({ currentRealm: 0, currentStage: 4, currentLevel: 19 });
        g.showAlertModal = vi.fn();
        stubDom(g);
        expect(g.attemptBreakthrough()).toBe(false);
        expect(g.showAlertModal.mock.calls[0][1]).toBe('等级未达到当前阶段上限（Lv.50（圆满 20/20）），无法突破！');
    });
});

describe('源码契约：可见出口不再把 realm.currentLevel 当显示值', () => {
    test('updateCharacterModal 的 #level-modal 用 getLevelDisplay().total；updateUI 不再拼「境界 N阶 X级」', () => {
        const body = fnBody('updateCharacterModal');
        expect(body).toMatch(/getElementById\('level-modal'\)/);
        expect(body).toMatch(/getLevelDisplay\(\)\.total/);
        expect(body).not.toMatch(/realm\.currentLevel \|\| 1/);
        const ui = fnBody('updateUI');
        expect(ui).not.toMatch(/getElementById\('level'\)/);
        expect(ui).not.toMatch(/\$\{realm\.currentLevel\}级/);
    });

    test('checkLevelUp 升级日志用 getLevelDisplay().total', () => {
        const body = fnBody('checkLevelUp');
        expect(body).toMatch(/恭喜你升级到\$\{this\.getLevelDisplay\(\)\.total\}级/);
        expect(body).not.toMatch(/恭喜你升级到\$\{realm\.currentLevel\}级/);
    });

    test('updateBreakthroughState 两处提示都走 getBreakthroughHint()', () => {
        const body = fnBody('updateBreakthroughState');
        expect((body.match(/this\.getBreakthroughHint\(\)/g) || []).length).toBe(2);
        expect(body).not.toMatch(/需要达到 Lv\.\$\{levelCap\}/);
    });

    test('attemptBreakthrough：等级不够的 warning 用总等级门槛；成功弹窗不再写「等级重置为 1」', () => {
        const body = fnBody('attemptBreakthrough');
        expect(body).toMatch(/\$\{this\.getBreakthroughTargetText\(\)\}\uFF09，无法突破/);
        expect(body).not.toMatch(/Lv\.\$\{currentStageConfig\.levelCap\}/);
        expect(body).not.toMatch(/等级重置为 1/);
        expect(body).toMatch(/当前 Lv\.\$\{d\.total\}（\$\{stageName\} \$\{d\.inStage\}\/\$\{d\.cap\}）/);
    });

    test('mainQuest.js：reach_level 目标用玩家当前 realm 换算；面板头用 mq 视角换算（两个数同源）', () => {
        expect(MQ).toMatch(/game\.getTotalLevelAt\(target\)/);
        expect(MQ).toMatch(/game\.getTotalLevelAt\(currentLevel, \{ currentRealm, currentStage \}\)/);
        expect(MQ).not.toMatch(/Lv\.\$\{currentLevel\}\/\$\{levelCap\}/);
        expect(MQ).not.toMatch(/达到 \$\{target\} 级 \(当前: \$\{currentLevel\}级\)/);
    });

    test('UIManager.updateRealmInfo 顶栏徽章带总等级', () => {
        expect(UI).toMatch(/nav-realm-level', `（\$\{realm\.currentStage\}阶 · Lv\.\$\{this\.game\.getLevelDisplay\(\)\.total\}）`/);
    });
});

// ---------- 存档统计字段（创建时间 / 在线秒 / 击杀）——「跑存档漏斗」代替整晚模拟的数据来源 ----------
// 存档里原来没有任何时间戳和击杀数，「第二张图解锁太慢」只能靠估算。
// 客户端写、客户端存，只做统计不做反作弊（可被改，不用于排行榜 / 校验）。
describe('存档统计字段（真实 game.js 行为 + 源码契约）', () => {
    const PS = readFileSync(new URL('../../src/core/PlayerStats.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

    test('src/core/PlayerStats.js 是纯函数模块、不碰 DOM', () => {
        expect(PS).not.toMatch(/document\./);
        expect(PS).not.toMatch(/window\.eventManager/);
        expect(PS).toMatch(/^class PlayerStats \{/m);
        expect(PS).toMatch(/module\.exports = \{ PlayerStats \}/);
        expect(PS).toMatch(/window\.PlayerStats = PlayerStats/);
    });

    test('新号：initializeNewPlayer 写 playerStats.created = getServerNow()', () => {
        const body = fnBody('initializeNewPlayer');
        expect(body).toMatch(/PlayerStats\.initialize\(this\.persistentState,\s*this\.getServerNow\(\)\)/);
    });

    test('新号：initializeNewPlayer 直接带 mapIndexVersion = 2（0 = 宗门 方案）——否则下次登录会被 ensureMapState 当老档 +1', () => {
        const body = fnBody('initializeNewPlayer');
        expect(body).toMatch(/currentBackgroundIndex\s*=\s*0;\s*\n\s*this\.persistentState\.mapIndexVersion\s*=\s*2;/);
    });

    test('老存档：loadGame 的迁移段调 PlayerStats.ensure（幂等补 0）', () => {
        const body = fnBody('loadGame');
        expect(body).toMatch(/window\.SaveMigration\.ensureMapState/);
        expect(body).toMatch(/PlayerStats\.ensure\(this\.persistentState\)/);
    });

    test('击杀：battle:victory → PlayerStats.addKill（单敌 / 多敌全灭 / 副本三个来源都发这个事件）', () => {
        const body = fnBody('bindEvents');
        expect(body).toMatch(/eventManager\.on\('battle:victory',\s*\(\)\s*=>\s*\{\s*(?:window\.)?PlayerStats\.addKill\(this\.persistentState\)/);
    });

    test('在线秒：saveGameState / beforeunload 把本段在线时长累加进 playSeconds（页面关掉前的最后一段不丢）', () => {
        const body = fnBody('saveGameState');
        expect(body).toMatch(/this\._flushPlayTime\(\);[\s\S]*?JSON\.stringify\(\{\s*gameState:\s*this\.persistentState\s*\}\)/);
        const flush = fnBody('_flushPlayTime');
        expect(flush).toMatch(/PlayerStats\.addPlaySeconds\(this\.persistentState,\s*\(now\s*-\s*this\._playSince\)\s*\/\s*1000\)/);
        expect(fnBody('bindEvents')).toMatch(/beforeunload[\s\S]*?this\._flushPlayTime\(\)[\s\S]*?saveGameState\(\{ keepalive: true \}\)/);
    });
});

// ---------- 世界地图：锁定的节点显示解锁条件（2026-12-19 玩家 report「不知道第二张图怎么解锁」） ----------
// 背景：世界地图上未解锁的节点只显示「🔒仙侠海滩」，没有任何条件说明；玩家只能瞎猜（升级？做任务？找入口？）。
// travelToMap 的拒绝提示也不说当前是什么境界。境界门槛本身不动（mapRealmRequirements 维持）。
describe('世界地图解锁条件可见（真实 game.js 行为）', () => {
    const REQ = gameMetadata.mapRealmRequirements;
    const BGS = gameMetadata.mapBackgrounds;
    const REALMS = gameMetadata.realmConfig;
    function mkMapGame(currentRealm = 0) {
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        g.metadata = { ...gameMetadata, realmConfig: REALMS, mapBackgrounds: BGS, mapRealmRequirements: REQ };
        g.persistentState = {
            currentBackgroundIndex: 1, mapZone: 0,
            player: { energy: 50, maxEnergy: 100, realm: { currentRealm, currentStage: 1, currentLevel: 1 }, waypoints: ['xianxia-mountain'] },
            resources: { spiritStones: 0 }
        };
        g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null };
        g.addBattleLog = vi.fn();
        g.showSimpleMapModal = vi.fn();
        g.isSectMap = () => false;
        return g;
    }

    test('getMapUnlockHint：锁定 → { ok: false, text: "需炼气期" }；已解锁 → { ok: true, text: "" }；无配置 → ok（不拦）', () => {
        const g = mkMapGame(0);
        expect(g.getMapUnlockHint('xianxia-beach')).toEqual({ ok: false, text: '需炼气期', realmRequired: 1, realmName: '炼气' });
        expect(g.getMapUnlockHint('xianxia-mountain')).toEqual({ ok: true, text: '', realmRequired: 0, realmName: '武者' });
        expect(g.getMapUnlockHint('xianxia-heaven')).toMatchObject({ ok: false, text: '需化神期' });
        expect(g.getMapUnlockHint('sect')).toMatchObject({ ok: true, text: '' });          // 宗门没有门槛
        expect(g.getMapUnlockHint('no-such-map')).toMatchObject({ ok: true, text: '' });
    });

    test('getAvailableMaps() 每张图带 unlockText（锁定 = 条件文案，已解锁 = 空串），面板 / 传送点列表都从这里取', () => {
        const maps = mkMapGame(0).getAvailableMaps();
        const beach = maps.find(m => m.type === 'xianxia-beach');
        expect(beach).toMatchObject({ isUnlocked: false, unlockText: '需炼气期' });
        expect(maps.find(m => m.type === 'xianxia-mountain')).toMatchObject({ isUnlocked: true, unlockText: '' });
    });

    test('世界地图：锁定节点显示「🔒名字」+ 条件小字「需炼气期」；已解锁 / 当前节点不带条件', () => {
        const g = mkMapGame(0);
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        const beachNode = html.match(/<div class="map-node-abs locked"[^>]*>[\s\S]*?<\/div>/)?.[0] || '';
        expect(beachNode).toContain('🔒海滩');
        expect(beachNode).toMatch(/<span class="req">需炼气期<\/span>/);
        expect(html).toMatch(/<span class="req">需化神期<\/span>/);
        // 已解锁（当前图）和未解锁但 realm 0 的图不带条件
        const unlockedNodes = html.match(/<div class="map-node-abs (unlocked|current)"[^>]*>[\s\S]*?<\/div>/g) || [];
        expect(unlockedNodes.length).toBeGreaterThan(0);
        for (const n of unlockedNodes) expect(n).not.toContain('class="req"');
    });

    test('世界地图：锁定节点不可点（没有 onclick）', () => {
        const g = mkMapGame(0);
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        const beachNode = html.match(/<div class="map-node-abs locked"[^>]*>[\s\S]*?<\/div>/)?.[0] || '';
        expect(beachNode).not.toContain('onclick');
    });

    test('境界够时节点不带条件（炼气玩家看海滩是可点的，没有 req）', () => {
        const g = mkMapGame(1);
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        expect(html).not.toContain('需炼气期');        // 海滩已解锁
        expect(html).toContain('需筑基期');            // 平原仍锁
        expect(html).toContain('需化神期');            // 仙境仍锁
        // 海滩节点可点
        expect(html).toMatch(/map-node-abs unlocked"[^>]*onclick="game\.travelToMap\('xianxia-beach'/);
    });

    test('travelToMap 境界不足的拒绝提示说清「需要什么 + 当前是什么」', () => {
        const g = mkMapGame(0);
        expect(g.travelToMap('xianxia-beach')).toBe(false);
        const msg = g.addBattleLog.mock.calls.map(c => c[0]).find(s => /境界不足/.test(s));
        expect(msg).toBe('境界不足！仙侠海滩 需炼气期（当前 武者初期）才能进入。');
    });

    test('源码契约：travelToMap / getAvailableMaps / showMapSelectionPanel 都走 getMapUnlockHint，不各拼各的', () => {
        const src = readFileSync(new URL('../../game.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
        const travel = fnBody('travelToMap');
        expect(travel).toContain('this.getMapUnlockHint(targetMapType)');
        expect(fnBody('getAvailableMaps')).toContain('this.getMapUnlockHint(');
        expect(fnBody('showMapSelectionPanel')).toContain('map.unlockText');
        expect(src).not.toMatch(/需要到达 \$\{realmRequirement\.name\}/);
    });
});
