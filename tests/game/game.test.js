/**
 * game.js 顶层契约测试（真实源码）
 *
 * 这里放「跨面板的 UI 基础件」在 game.js 里的契约。面板自身的 DOM 契约在各自模块的测试里。
 * 2026-12-19 起也放「玩家可见等级」的行为测试（真实 game.js，loadRealGame 沙箱）。
 */
import { describe, test, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadGameSrc, normLF } from '../utils/loadGameSrc.js';
import gameMetadata from '../../game-metadata.js';

const SRC = loadGameSrc(normLF);   // 2026-12-29 game 拆分：5 文件拼接
const MQ = readFileSync(new URL('../../mainQuest.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const UI = readFileSync(new URL('../../src/ui/UIManager.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fnBody = (name) => {
    // 2026-12-29 game 拆分：壳 class 形态 `    name(` 与补丁挂载形态 `    P.name = function` 都支持
    let i = SRC.search(new RegExp(`\\n    (?:async )?${name}\\(`));
    if (i < 0) i = SRC.search(new RegExp(`\\n    P\\.${name} = (?:async )?function`));
    if (i < 0) return '';
    // 到下一个 4 空格缩进的方法 / 类结束（含挂载形态与壳收尾）
    const rest = SRC.slice(i + 1);
    const m = rest.slice(1).search(/\n    (?:[a-zA-Z_$][\w$]*\([^)]*\)\s*\{|P\.\w+ = (?:async )?function\s*\(|\/\*\*|}\n)/);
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
    g.equipmentSystem = { calculateEquipmentEffects: () => ({}), cleanupEquipmentColorClass: vi.fn() };
    g.equipmentPanel = { updateCharacterEquipmentDisplayModal: vi.fn(), updateRefineInfoModal: vi.fn() };
    g.updateCharacterBodyImageModal = vi.fn();
    g.uiManager = { updatePlayerStats: vi.fn(), updateExpAndLevel: vi.fn(), updateRealmInfo: vi.fn() };
    g.__sandbox = env.sandbox;
    return g;
}

/** 沙箱里的 document：game.js 跑在 vm context，vi.stubGlobal 改不到它，要直接改沙箱的 document */
const stubDom = (g) => {
    const els = {};
    g.__sandbox.document = {
        getElementById: (id) => els[id] ??= { textContent: '', innerHTML: '', className: '', dataset: {}, classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn(), contains: () => false }, style: {}, disabled: false, setAttribute: vi.fn(), removeAttribute: vi.fn(), addEventListener: vi.fn(), appendChild: vi.fn() },
        // 2026-12-27：attemptBreakthrough 成功路径新增 updateSkillTreeModal 调用（根因 C）→
        // generateRealmTabs / generateSkillNodes 需要 createElement
        createElement: () => ({ textContent: '', innerHTML: '', className: '', dataset: {}, classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn(), contains: () => false }, style: {}, setAttribute: vi.fn(), addEventListener: vi.fn(), appendChild: vi.fn() }),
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
        // 刚好升 1 级：总等级 26 的需求（_migratePlayerProgress 会把 maxExp 重算成这个值）
        g.persistentState.player.exp = 40 * Math.pow(26, 1.40);
        g.audioSystem = {};
        g.mainQuestSystem = { initLevelQuests: vi.fn(), trackMainQuestProgress: vi.fn() };
        stubDom(g);
        g.checkLevelUp();
        expect(g.persistentState.player.realm.currentLevel).toBe(7);
        const msg = g.addBattleLog.mock.calls.map(c => c[0]).find(t => /恭喜你升级/.test(t));
        expect(msg).toMatch(/^恭喜你升级到27级/);
    });

    test('突破提示 = 总等级门槛 + 阶段内进度，写在顶部 HUD 突破按钮 tooltip（2026-12-29 提示迁顶部按钮）', () => {
        const g = mkLevelGame({ currentRealm: 0, currentStage: 4, currentLevel: 7 });
        const els = stubDom(g);
        g.updateBreakthroughState();
        expect(els['breakthrough-requirement-modal'].textContent).toBe('需要达到 Lv.50（圆满 20/20）才能突破');
        expect(els['breakthrough-hud-btn'].setAttribute).toHaveBeenCalledWith('data-tooltip', '需要达到 Lv.50（圆满 20/20）才能突破');
        expect(els['breakthrough-hud-btn'].disabled).toBe(true);
    });

    test('等级不够时 attemptBreakthrough 的 warning 也带总等级门槛（旧版「Lv.20」是阶段内数字）', () => {
        const g = mkLevelGame({ currentRealm: 0, currentStage: 4, currentLevel: 19 });
        g.showAlertModal = vi.fn();
        stubDom(g);
        expect(g.attemptBreakthrough()).toBe(false);
        expect(g.showAlertModal.mock.calls[0][1]).toBe('等级未达到当前阶段上限（Lv.50（圆满 20/20）），无法突破！');
    });
});

describe('经验曲线按总等级算（玩家 report：「打一两个怪就能升级」，2026-12-19）', () => {
    // 真实 realmConfig 的武者 cap：10×3 + 20×3 + 30×4 = 210；炼气前期 cap 10
    const WARRIOR = [10, 10, 10, 20, 20, 20, 30, 30, 30, 30].map((cap, i) => ({ name: 's' + i, levelCap: cap }));
    const QI = [10, 10, 10, 15, 15, 15, 20, 20, 20, 25].map((cap, i) => ({ name: 'q' + i, levelCap: cap }));
    const mkAtQi = () => mkLevelGame({ currentRealm: 1, currentStage: 1, currentLevel: 1 });
    const qiGame = () => {
        const g = mkAtQi();
        g.metadata = { realmConfig: [{ name: '武者', stages: WARRIOR }, { name: '炼气', stages: QI }] };
        return g;
    };

    test('跨大境界后一只同等级怪不再升多级：炼气前期 1 级、总等级 211、一杀 4220 经验 → 还是 1 级（旧曲线升 6 级）', () => {
        const g = qiGame();
        g.audioSystem = {};
        g.mainQuestSystem = { initLevelQuests: vi.fn(), trackMainQuestProgress: vi.fn() };
        stubDom(g);
        g.persistentState.player.exp = 4220;
        g.checkLevelUp();
        expect(g.persistentState.player.realm.currentLevel).toBe(1);
        expect(g.persistentState.player.maxExp).toBe(Math.floor(40 * Math.pow(211, 1.40)));
    });

    test('炼气前期 1 → 2 要 17 杀（需求 40×211^1.40≈71788 / 单杀 4220）：需求随总等级涨、不再每次突破归 100', () => {
        const g = qiGame();
        g.audioSystem = {};
        g.mainQuestSystem = { initLevelQuests: vi.fn(), trackMainQuestProgress: vi.fn() };
        stubDom(g);
        g.persistentState.player.exp = 17 * 4220;
        g.checkLevelUp();
        expect(g.persistentState.player.realm.currentLevel).toBe(1);
        g.persistentState.player.exp += 4220;
        g.checkLevelUp();
        expect(g.persistentState.player.realm.currentLevel).toBe(2);
        expect(g.persistentState.player.maxExp).toBe(Math.floor(40 * Math.pow(212, 1.40)));
    });

    test('突破后 maxExp 按新阶段的总等级算，不是 1 级的 40', () => {
        const g = mkLevelGame({ currentRealm: 0, currentStage: 1, currentLevel: 10 });
        g.metadata = { realmConfig: [{ name: '武者', stages: WARRIOR }], breakthroughStoneRequirementScale: 1 };
        g.persistentState.resources.breakthroughStones = 99;
        g.addBattleLog = vi.fn();
        g.updateCharacterBodyImage = vi.fn();
        g.updateCharacterModal = vi.fn();
        g.showAlertModal = vi.fn();
        stubDom(g);
        expect(g.attemptBreakthrough()).toBe(true);
        expect(g.persistentState.player.realm).toEqual({ currentRealm: 0, currentStage: 2, currentLevel: 1 });
        expect(g.persistentState.player.maxExp).toBe(Math.floor(40 * Math.pow(11, 1.40)));   // 总等级 11
    });

    test('_migratePlayerProgress：老存档 maxExp 还是旧曲线值 → 重算成总等级曲线；exp 夹到 maxExp（不送级）', () => {
        const g = qiGame();
        g.persistentState.player.maxExp = 100;       // 旧曲线 1 级
        g.persistentState.player.exp = 99999999;    // 异常溢出
        g._migratePlayerProgress(true);
        expect(g.persistentState.player.maxExp).toBe(Math.floor(40 * Math.pow(211, 1.40)));
        expect(g.persistentState.player.exp).toBe(g.persistentState.player.maxExp);
    });

    test('老存档：loadGame 在 fetchGameMetadata 之前就调 _migratePlayerProgress——没有 realmConfig 时不崩、不夹经验（实机 2026-12-20 抓到两个：登录即「加载游戏失败」；4220 exp 被近似曲线夹成 40）', () => {
        const g = mkLevelGame({ currentRealm: 1, currentStage: 1, currentLevel: 5 });
        delete g.metadata;                       // loadGame 第一次调用时 metadata 还没到
        g.persistentState.player.exp = 4220;     // 玩家攒的经验
        g.persistentState.player.maxExp = 2238;  // 旧曲线残留
        expect(() => g._migratePlayerProgress(true)).not.toThrow();
        expect(g.persistentState.player.exp).toBe(4220);      // 不夹
        expect(g.persistentState.player.maxExp).toBe(2238);   // 不动
        g.persistentState.player.maxExp = NaN;
        g._migratePlayerProgress(true);
        expect(g.persistentState.player.maxExp).toBe(Math.floor(40 * Math.pow(5, 1.40)));   // 非有限值 → 阶段内等级兜底
        g.metadata = { realmConfig: [{ name: '武者', stages: WARRIOR }, { name: '炼气', stages: QI }] };
        g.persistentState.player.maxExp = 2238;
        g._migratePlayerProgress(true);
        expect(g.persistentState.player.maxExp).toBe(Math.floor(40 * Math.pow(215, 1.40))); // metadata 到了 → 总等级 215
        expect(g.persistentState.player.exp).toBe(4220);      // 215 级需求 58k，4220 不用夹
    });

    test('源码契约：checkLevelUp / attemptBreakthrough 都传总等级；_migratePlayerProgress 有 metadata 时传总等级、loadGame 在 metadata 之后会再调一次', () => {
        expect(fnBody('getExpRequiredForLevel')).toMatch(/calculateTotalLevel\(\)/);
        expect(fnBody('_migratePlayerProgress')).toMatch(/hasMeta \? this\.calculateTotalLevel\(\)|if \(!hasMeta\) return;/);
        expect(fnBody('_migratePlayerProgress')).toMatch(/getExpRequiredForLevel\(this\.calculateTotalLevel\(\)\)/);
        const up = fnBody('checkLevelUp');
        expect(up).toMatch(/getExpRequiredForLevel\(this\.calculateTotalLevel\(\)\)/);
        expect(up).not.toMatch(/getExpRequiredForLevel\(realm\.currentLevel\)/);
        expect(fnBody('attemptBreakthrough')).toMatch(/getExpRequiredForLevel\(this\.calculateTotalLevel\(\)\)/);
        const load = fnBody('loadGame');
        expect((load.match(/this\._migratePlayerProgress\(\)/g) || []).length).toBe(2);
        expect(load).toMatch(/fetchGameMetadata\(\)[\s\S]*this\._migratePlayerProgress\(\)/);   // 第二次在 metadata 之后
    });
});

// ==================== §10 资源墙（2026-12-23 第三轮，用户实测反馈定案）====================
describe('资源墙：战斗内基础回复停 / 升级只回 30%（balance-redesign §10.1①③）', () => {
    test('regeneratePlayerStats：战斗中直接 return（血/蓝都不动）；非战斗按 0.5% 血 / 2% 蓝回', () => {
        const g = mkLevelGame();
        g.uiManager = { updateHealthBars: vi.fn(), updateEnergyDisplay: vi.fn() };   // regeneratePlayerStats 尾部刷血/蓝条
        g.transientState = { battle: { inBattle: true } };
        g.persistentState.player.hp = 50;
        g.persistentState.player.energy = 25;
        g.regeneratePlayerStats();                          // 战斗中：基础回复停
        expect(g.persistentState.player.hp).toBe(50);
        expect(g.persistentState.player.energy).toBe(25);
        g.transientState.battle.inBattle = false;           // 地图上照常回
        g.regeneratePlayerStats();
        expect(g.persistentState.player.hp).toBeCloseTo(50 + 100 * 0.5 / 100, 5);      // 0.5%/秒
        expect(g.persistentState.player.energy).toBeCloseTo(25 + 50 * 2 / 100, 5);     // 2%/秒
        // 装备回蓝加成保留在非战斗段（energyRegen 小数 ×100 转百分比）
        g.persistentState.player.energy = 25;
        g.getActualStats = () => ({ maxHp: 100, maxEnergy: 50, energyRegen: 0.16 });   // 彩装法宝 +16%
        g.regeneratePlayerStats();
        expect(g.persistentState.player.energy).toBeCloseTo(25 + 50 * (2 + 16) / 100, 5);
    });

    test('checkLevelUp：升级只回 30% 血/蓝（§10.1③，原先是瞬间满血满蓝——越级刷怪每杀几只升一级被清零损耗）', () => {
        const g = mkLevelGame();
        g.audioSystem = {};
        g.mainQuestSystem = { initLevelQuests: vi.fn(), trackMainQuestProgress: vi.fn() };
        stubDom(g);
        g.persistentState.player.hp = 10;
        g.persistentState.player.energy = 5;
        g.persistentState.player.exp = 40 * Math.pow(26, 1.40);   // 刚好升 1 级（26 → 27）
        g.checkLevelUp();
        expect(g.persistentState.player.realm.currentLevel).toBe(7);
        expect(g.persistentState.player.hp).toBe(10 + 30);        // maxHp 100 × 30%
        expect(g.persistentState.player.energy).toBe(5 + 15);     // maxEnergy 50 × 30%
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

    test('新号：initializeNewPlayer 末尾 _migratePlayerProgress → maxExp = 曲线(总等级 1) = 40，不是 initialStats 的残留值', () => {
        const body = fnBody('initializeNewPlayer');
        expect(body).toMatch(/this\._migratePlayerProgress\(true\);[\s\S]*?\/\/ 9\. 初始化主线任务系统/);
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
// 2026-12-20 门槛从「大境界」细化到「阶段」（mapRealmRequirements 加 stage）：经验曲线改总等级后，海滩 = 炼气 要 2,127 杀 / 5.9h，
// 新号前 6 小时只能待在山峰——玩家「一直开不了第二张地图」更严重了。细化后：海滩武者中期 163 杀 / 0.5h，10 张图覆盖到元婴中期。
describe('世界地图解锁条件可见（真实 game.js 行为）', () => {
    const REQ = gameMetadata.mapRealmRequirements;
    const BGS = gameMetadata.mapBackgrounds;
    const REALMS = gameMetadata.realmConfig;
    function mkMapGame(currentRealm = 0, currentStage = 1) {
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        g.metadata = { ...gameMetadata, realmConfig: REALMS, mapBackgrounds: BGS, mapRealmRequirements: REQ };
        g.persistentState = {
            currentBackgroundIndex: 1, mapZone: 0,
            player: { energy: 50, maxEnergy: 100, realm: { currentRealm, currentStage, currentLevel: 1 }, waypoints: ['xianxia-mountain'] },
            resources: { spiritStones: 0 }
        };
        g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null };
        g.addBattleLog = vi.fn();
        g.showSimpleMapModal = vi.fn();
        g.isSectMap = () => false;
        g.updateMapBackground = vi.fn();          // travelToMap 成功后会重载场景（onMapVisit 保留真实实现：发现规则测试要用）
        g.generateMiniMap = vi.fn();
        return g;
    }

    test('门槛配置（2026-12-20 地图重排；第四批加新世界 15 图）：主岛 10 张野外图按地理一线排 —— 山峰→海滩→平原→峡谷→沙漠→湖泊→森林→洞穴→火山→仙境；每境界 2 张（化神只有仙境 = 终局）；新世界门槛单调递增', () => {
        const wild = Object.keys(REQ);
        expect(wild).toHaveLength(25);
        for (const t of wild) {
            expect(REQ[t].stage, t).toBeGreaterThanOrEqual(1);
            expect(REQ[t].stage, t).toBeLessThanOrEqual(10);
            expect(REQ[t].name, t).toBe(REALMS[REQ[t].realm].name);
        }
        expect(REQ['xianxia-mountain']).toMatchObject({ realm: 0, stage: 1 });
        expect(REQ['xianxia-beach']).toMatchObject({ realm: 0, stage: 7 });
        expect(REQ['xianxia-forest']).toMatchObject({ realm: 3, stage: 5 });     // 森林不再在武者
        expect(REQ['xianxia-heaven']).toMatchObject({ realm: 5, stage: 1 });     // 仙境 = 终局
        // 主岛门槛严格递增（按 realm × 10 + stage 排）= 顺序和 mapChapters 怪等级顺序一致
        const MAIN = ['xianxia-mountain', 'xianxia-beach', 'xianxia-plains', 'xianxia-canyon', 'xianxia-desert', 'xianxia-lake', 'xianxia-forest', 'xianxia-cave', 'xianxia-volcano', 'xianxia-heaven'];
        const rank = t => REQ[t].realm * 10 + REQ[t].stage;
        const sorted = Object.fromEntries(Object.entries(REQ).sort((a, b) => rank(a[0]) - rank(b[0])));
        const mainRanks = MAIN.map(rank);
        for (let i = 1; i < mainRanks.length; i++) expect(mainRanks[i], `${MAIN[i - 1]} → ${MAIN[i]}`).toBeGreaterThan(mainRanks[i - 1]);
        // 每境界两张图的门槛在同一境界内对半切（初期 / 中后期），化神只有一张
        expect(MAIN).toEqual(['xianxia-mountain', 'xianxia-beach', 'xianxia-plains', 'xianxia-canyon', 'xianxia-desert', 'xianxia-lake', 'xianxia-forest', 'xianxia-cave', 'xianxia-volcano', 'xianxia-heaven']);
        // 新世界图门槛按世界内严格递增（东海 → 九幽 → 星穹推进序；星穹入口 huangquan 比 jiuyou 终局早是设计：
        // 天门从轮回海 / 九幽之底通向星穹，不必打穿九幽之底才能进星穹第一图）
        const NEW_WORLD = ['donghai', 'jiuyou', 'starry'];
        for (const w of NEW_WORLD) {
            const maps = wild.filter(t => t.startsWith(w + '-')).sort((a, b) => rank(a) - rank(b));
            const rs = maps.map(rank);
            for (let i = 1; i < rs.length; i++) expect(rs[i], `${maps[i - 1]} → ${maps[i]}`).toBeGreaterThan(rs[i - 1]);
        }
    });

    test('门槛节奏（新经验曲线下）：海滩 ≤ 700 杀、平原 ≤ 2,200；仙境 = 化神初期开，≤ 满级的 70%', () => {
        const need = T => Math.floor(40 * Math.pow(T, 1.35));
        const totalAt = (r, s) => { let t = 1; for (let i = 0; i < r; i++) for (const st of REALMS[i].stages) t += st.levelCap; for (let i = 0; i < s - 1; i++) t += REALMS[r].stages[i].levelCap; return t; };
        const killsTo = T => { let k = 0; for (let t = 1; t < T; t++) k += Math.ceil(need(t) / Math.floor(t * 20)); return k; };
        const full = killsTo(totalAt(5, 10) + REALMS[5].stages[9].levelCap);
        const k = t => killsTo(totalAt(REQ[t].realm, REQ[t].stage));
        expect(k('xianxia-beach')).toBeLessThanOrEqual(700);
        expect(k('xianxia-plains')).toBeLessThanOrEqual(2200);
        expect(k('xianxia-heaven')).toBeLessThanOrEqual(full * 0.7);
    });

    test('getMapUnlockHint：锁定 → { ok: false, text: "需武者后期" }；已解锁 → { ok: true, text: "" }；无配置 → ok（不拦）', () => {
        const g = mkMapGame(0, 2);
        expect(g.getMapUnlockHint('xianxia-beach')).toEqual({ ok: false, text: '需武者后期', realmRequired: 0, stageRequired: 7, realmName: '武者', stageName: '后期', gateOk: false });
        expect(g.getMapUnlockHint('xianxia-mountain')).toMatchObject({ ok: true, text: '', realmRequired: 0, stageRequired: 1, realmName: '武者', stageName: '初期' });
        expect(g.getMapUnlockHint('xianxia-heaven')).toMatchObject({ ok: false, text: '需化神前期' });
        expect(g.getMapUnlockHint('sect')).toMatchObject({ ok: true, text: '' });          // 宗门没有门槛
        expect(g.getMapUnlockHint('no-such-map')).toMatchObject({ ok: true, text: '' });
    });

    test('阶段门槛比较：同境界看 stage（武者 6 阶锁 / 7 阶开）；高境界任意阶段都满足低境界的门槛；stage 缺省 = 1', () => {
        expect(mkMapGame(0, 6).getMapUnlockHint('xianxia-beach').ok).toBe(false);
        expect(mkMapGame(0, 7).getMapUnlockHint('xianxia-beach').ok).toBe(true);
        expect(mkMapGame(0, 9).getMapUnlockHint('xianxia-beach').ok).toBe(true);
        expect(mkMapGame(1, 1).getMapUnlockHint('xianxia-beach').ok).toBe(true);   // 炼气初期 > 武者任何阶段
        expect(mkMapGame(0, 1).getMapUnlockHint('xianxia-plains').ok).toBe(false);
        expect(mkMapGame(1, 1).getMapUnlockHint('xianxia-plains').ok).toBe(true);
        const g = mkMapGame(0, 1);
        g.metadata.mapRealmRequirements = { 'xianxia-beach': { realm: 0 } };       // 老配置形状（只有 realm）→ stage 1
        expect(g.getMapUnlockHint('xianxia-beach')).toMatchObject({ ok: true, stageRequired: 1, stageName: '初期' });
    });

    test('去过的图永远可进（有传送点 = 门槛不再拦）：老玩家亮亮 T71 在海滩，重排后海滩要武者后期——回宗门再传回去不会被拒', () => {
        const g = mkMapGame(0, 2);                       // 武者初期：海滩锁
        expect(g.getMapUnlockHint('xianxia-beach').ok).toBe(false);
        g.persistentState.player.waypoints = ['sect', 'xianxia-mountain', 'xianxia-beach'];
        g.persistentState.resources.spiritStones = 500;  // 2026-12-23 传送改灵石计价：山峰→海滩 2 步 = 30
        expect(g.getMapUnlockHint('xianxia-beach')).toMatchObject({ ok: true, text: '', gateOk: false });
        expect(g.travelToMap('xianxia-beach')).toBe(true);
        // 没去过的图仍然按门槛
        expect(g.getMapUnlockHint('xianxia-plains').ok).toBe(false);
    });

    test('去过但境界没到门槛的图：面板上是可点的「险」pin（红边 + 险·金丹中期妖兽），进图后日志警告怪等级', () => {
        // 萌萌形状：武者后期，有森林传送点（旧表武者后期开森林），森林现在 = 金丹中期
        const g = mkMapGame(0, 8);
        g.persistentState.player.waypoints = ['sect', 'xianxia-mountain', 'xianxia-beach', 'xianxia-forest'];
        const maps = Object.fromEntries(g.getAvailableMaps().map(m => [m.type, m]));
        expect(maps['xianxia-forest']).toMatchObject({ isUnlocked: true, unlockText: '', dangerText: '险·金丹中期妖兽' });
        expect(maps['xianxia-beach'].dangerText).toBe('');                 // 境界够 → 不标
        expect(maps['xianxia-plains']).toMatchObject({ isUnlocked: false, dangerText: '' });   // 锁定的也不标（显示的是门槛）
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        const forestPin = html.match(/<div class="map-pin unlocked danger[^"]*"[^>]*>[\s\S]*?<\/div>/)?.[0] || '';
        expect(forestPin).toContain('onclick="game.travelToMap(\'xianxia-forest\'');
        expect(forestPin).toMatch(/<span class="pin-req pin-danger">险·金丹中期妖兽<\/span>/);
        expect(html).toContain('.map-pin.unlocked.danger .pin-icon');
        // 进图 → onMapVisit 警告（怪等级区间从章节来；把当前位置设到森林让 _chapterMapId 能取到）
        g.metadata.mapChapters = gameMetadata.mapChapters;
        g.persistentState.currentBackgroundIndex = gameMetadata.mapBackgrounds.findIndex(b => b.type === 'xianxia-forest');
        g.onMapVisit('xianxia-forest');
        const warn = g.addBattleLog.mock.calls.map(c => c[0]).find(s => /早已不是你记忆中的模样/.test(s));
        expect(warn).toBe('⚠ 此地早已不是你记忆中的模样——金丹中期的妖兽盘踞于此（此处妖兽 Lv756 起），小心！');
        // 境界够的图进图不警告
        g.addBattleLog.mockClear();
        g.onMapVisit('xianxia-beach');
        expect(g.addBattleLog.mock.calls.map(c => c[0]).some(s => /早已不是/.test(s))).toBe(false);
    });

    test('getAvailableMaps() 每张图带 unlockText / stageRequired / stageName（锁定 = 条件文案，已解锁 = 空串），面板 / 传送点列表都从这里取', () => {
        const maps = mkMapGame(0, 1).getAvailableMaps();
        const beach = maps.find(m => m.type === 'xianxia-beach');
        expect(beach).toMatchObject({ isUnlocked: false, unlockText: '需武者后期', realmRequired: 0, stageRequired: 7, realmName: '武者', stageName: '后期' });
        expect(maps.find(m => m.type === 'xianxia-mountain')).toMatchObject({ isUnlocked: true, unlockText: '' });
    });

    test('世界地图（迷雾版）：已发现·锁定的地标 = 灰 pin + 名字 + 条件「需武者后期」；未发现 = 只有星点，没有名字 / 条件', () => {
        // 武者初期：只到过山峰 → 发现了宗门 / 山峰 + 山峰的相邻图（海滩）；平原 / 峡谷 / … 还在迷雾里
        const g = mkMapGame(0, 1);
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        const beachPin = html.match(/<div class="map-pin locked[^"]*"[^>]*>[\s\S]*?<\/div>/)?.[0] || '';
        expect(beachPin).toContain('>海滩<');
        expect(beachPin).toMatch(/<span class="pin-req">需武者后期<\/span>/);
        expect(beachPin).not.toContain('🔒');                       // 不再是「🔒名字」前缀
        expect(beachPin).not.toContain('onclick');                   // 锁定不可点
        // 迷雾里的图：只有星点，不暴露名字也不暴露条件（第四批页签化：迷雾 pin 只在各自世界页里 = 主岛页 8 张）
        const fogPins = html.match(/<div class="map-pin undiscovered"[^>]*>[\s\S]*?<\/div>/g) || [];
        expect(fogPins.length).toBe(8);                               // 平原 峡谷 沙漠 湖泊 森林 洞穴 火山 仙境（新世界 15 在锁定页 = 整页迷雾剪影，没有星点）
        for (const p of fogPins) { expect(p).not.toMatch(/pin-name|pin-req/); }
        expect(html).not.toContain('需化神前期');                     // 仙境还在迷雾里，条件不可见
        // 已解锁 / 当前节点不带条件
        const litPins = html.match(/<div class="map-pin (?:unlocked|current)[^"]*"[^>]*>[\s\S]*?<\/div>/g) || [];
        expect(litPins.length).toBeGreaterThan(0);
        for (const n of litPins) expect(n).not.toContain('pin-req');
        // 不再有圆圈节点和连线
        expect(html).not.toContain('map-node-abs');
        expect(html).not.toContain('map-connection');
    });

    test('世界地图页签（第四批 worldMapPages）：4 页（主岛 alwaysUnlocked；新世界页 = 页内任一图已发现才解锁）→ 每页自己的底图 + 迷雾 + pin，pin 只画本页 maps', () => {
        // 武者初期：主岛只发现山峰/海滩 → 东海/九幽/星穹页签整页锁着（迷雾里的世界不露名字）
        const g = mkMapGame(0, 1);
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        // 页签栏：4 个页签按钮（主岛可点；其余 3 个 locked 无 onclick）
        expect(html).toMatch(/class="wm-tab wm-tab-main[^"]*"[^>]*onclick/);
        expect(html).toMatch(/wm-tab wm-tab-east[^"]*locked/);
        expect(html).toMatch(/wm-tab wm-tab-nether[^"]*locked/);
        expect(html).toMatch(/wm-tab wm-tab-starry[^"]*locked/);
        expect((html.match(/wm-tab wm-tab-(?:east|nether|starry)[^"]*onclick/g) || [])).toEqual([]);   // 锁定页签不可点
        expect(html).toContain('>九州主岛</span>');
        expect(html).toContain('>东海烟波</span>');   // 锁定页签也显示名（页签不藏，藏的是底图和节点）
        // 锁定页签上标解锁引导（入口图名）
        expect(html).toMatch(/wm-tab wm-tab-east[\s\S]{0,400}?找到「海雾列岛」/);
        // 锁定页 = 迷雾剪影：底图压暗 + 提示语，没有 pin
        expect(html).toMatch(/wm-page-east wm-page-locked/);
        const lockedSeg = html.slice(html.indexOf('wm-page-east wm-page-locked'));
        const lockedEnd = lockedSeg.indexOf('wm-page-nether');
        expect((lockedSeg.slice(0, lockedEnd).match(/map-pin /g) || []).length).toBe(0);
        expect(lockedSeg.slice(0, lockedEnd)).toContain('尚未发现这片天地');
        // 主岛页：底图 world-map.webp + 主岛 10 pin + 宗门；15 新世界节点不在主岛页
        expect(html).toContain('Images/qstyle/world-map.webp');
        const mainSeg = html.slice(html.indexOf('wm-page wm-page-main'), html.indexOf('wm-page-east wm-page-locked'));
        expect((mainSeg.match(/<div class="map-pin /g) || []).length).toBe(11);   // 宗门 + 主岛 10（15 新世界节点在各自页）
        expect(mainSeg).not.toMatch(/travelToMap\('donghai/);
    });

    test('发现东海入口图（海雾列岛）→ 东海页签解锁：底图 east + 页内 6 pin + 迷雾挖洞', () => {
        const g = mkMapGame(0, 1);
        g.persistentState.player.waypoints = ['xianxia-mountain', 'donghai-haiwu'];   // 去过海雾列岛（听说不连锁：只有它自己亮）
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        expect(html).toMatch(/wm-tab wm-tab-east[^"]*"[^>]*onclick/);         // 已解锁可点
        expect(html).not.toMatch(/wm-tab wm-tab-east[^"]*locked/);
        expect(html).toContain('Images/qstyle/world-map-east.webp');          // 东海底图渲染
        const eastSeg = html.slice(html.indexOf('wm-page-east'));
        expect((eastSeg.match(/<div class="map-pin /g) || []).length).toBe(6);   // 页内 6 图（宗门 pin 只在主岛页）
        // 页内迷雾：挖已发现图 = 海雾列岛（到访）+ 珊瑚海脊（它的相邻图，听说不连锁但一跳是亮的）
        const eastMask = eastSeg.match(/<mask id="fog-mask-[\w-]+"[\s\S]*?<\/mask>/)?.[0] || '';
        expect((eastMask.match(/<ellipse/g) || []).length).toBe(2);
    });

    test('迷雾遮罩：只给已发现的地标挖洞（SVG mask 里有海滩的椭圆、没有仙境的）', () => {
        const g = mkMapGame(0, 1);
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        const maskBlock = html.match(/<mask id="fog-mask-[\w-]+"[\s\S]*?<\/mask>/)?.[0] || '';
        expect(maskBlock).toContain('<rect');                           // 全屏白 = 全遮
        const beach = gameMetadata.worldMapLandmarks['xianxia-beach'];
        const heaven = gameMetadata.worldMapLandmarks['xianxia-heaven'];
        expect(maskBlock).toContain(`cx="${beach.x}" cy="${beach.y * 0.5625}"`);
        expect(maskBlock).not.toContain(`cx="${heaven.x}"`);
        // 洞数 = 宗门 + 已发现的野外图（山峰 / 海滩）= 3
        expect((maskBlock.match(/<ellipse/g) || []).length).toBe(3);
        // 迷雾层是一个 SVG，<g mask="url(#id)"> 内部引用（SVG 内引用兼容性 100%；CSS mask: url(#mask元素) 在 Chrome 下整张全露）
        expect(html).toMatch(/<g mask="url\(#fog-mask-[\w-]+\)">/);
        expect(html).not.toMatch(/style="[^"]*mask:\s*url\(/);        // 不再用 CSS mask 引用 <mask> 元素
    });

    test('发现规则：到过相邻图 → 听说（去过山峰就知道海滩）；没相邻也没到过的在迷雾里', () => {
        const g = mkMapGame(0, 1);
        const maps = g.getAvailableMaps();
        const disc = Object.fromEntries(maps.map(m => [m.type, m.isDiscovered]));
        expect(disc['xianxia-mountain']).toBe(true);
        expect(disc['xianxia-beach']).toBe(true);        // 山峰的相邻
        expect(disc['xianxia-forest']).toBe(false);      // 森林在金丹，和山峰隔着一整块大陆
        expect(disc['xianxia-plains']).toBe(false);      // 平原邻海滩/峡谷/湖泊——都没去过
        expect(disc['xianxia-heaven']).toBe(false);
        // 第四批跨世界入口：听说不连锁——海滩 / 洞穴没去过，东海 / 九幽入口仍在迷雾里
        expect(disc['donghai-haiwu']).toBe(false);
        expect(disc['jiuyou-wangchuan']).toBe(false);
        expect(disc['starry-huangquan']).toBe(false);    // 星穹要经九幽，隔着两个世界
    });

    test('发现规则：境界到门槛 → 自动发现（不用去过）；到访一张图后它的相邻图也亮；refresh 幂等', () => {
        // 武者 7 阶：海滩门槛到了 → 海滩发现；但海滩没去过 → 平原仍未知
        const g7 = mkMapGame(0, 7);
        const d7 = Object.fromEntries(g7.getAvailableMaps().map(m => [m.type, m.isDiscovered]));
        expect(d7['xianxia-beach']).toBe(true);
        expect(d7['xianxia-plains']).toBe(false);
        // 第一次 refresh：把按规则该发现的固化下来（海滩 = 山峰相邻 + 境界），只报这一次
        expect(g7.refreshMapDiscovery().sort()).toEqual(['xianxia-beach']);
        expect(g7.refreshMapDiscovery()).toEqual([]);       // 幂等：没有新发现
        // 去一趟海滩 → 平原（海滩的相邻）+ 东海入口海雾列岛（海滩的跨世界相邻）听说
        g7.onMapVisit('xianxia-beach');
        const d8 = Object.fromEntries(g7.getAvailableMaps().map(m => [m.type, m.isDiscovered]));
        expect(d8['xianxia-plains']).toBe(true);
        expect(d8['donghai-haiwu']).toBe(true);           // 第四批：海滩 → 海雾列岛跨世界入口边
        expect(d8['xianxia-canyon']).toBe(false);         // 峡谷邻平原/沙漠/湖泊——都没去过
        expect(g7.addBattleLog.mock.calls.map(c => c[0]).filter(s => /听闻远方/.test(s)).length).toBe(2);
        expect(g7.addBattleLog.mock.calls.map(c => c[0]).filter(s => /听闻远方/.test(s)).join('|')).toContain('仙侠平原');
        expect(g7.addBattleLog.mock.calls.map(c => c[0]).filter(s => /听闻远方/.test(s)).join('|')).toContain('海雾列岛');
    });

    test('发现态持久化在 player.discoveredMaps；老存档（没有该字段）按 waypoints 回填，幂等', () => {
        const g = mkMapGame(0, 1);
        delete g.persistentState.player.discoveredMaps;
        g.persistentState.player.waypoints = ['sect', 'xianxia-mountain', 'xianxia-desert'];
        const d = g._normalizeDiscoveredMaps();
        expect(d).toEqual(expect.arrayContaining(['sect', 'xianxia-mountain', 'xianxia-desert']));
        expect(g.persistentState.player.discoveredMaps).toBe(d);
        // 幂等：再跑一次不重复
        g._normalizeDiscoveredMaps();
        expect(new Set(g.persistentState.player.discoveredMaps).size).toBe(g.persistentState.player.discoveredMaps.length);
        // 沙漠去过 → 湖泊 / 峡谷 / 洞穴 听说
        expect(g.isMapDiscovered('xianxia-lake')).toBe(true);
        expect(g.isMapDiscovered('xianxia-lake')).toBe(true);
    });

    test('境界够时地标不带条件（武者 7 阶玩家看海滩是可点的，没有 req）', () => {
        const g = mkMapGame(0, 7);
        g.showMapSelectionPanel();
        const html = g.showSimpleMapModal.mock.calls[0][0];
        expect(html).not.toContain('需武者后期');        // 海滩已解锁
        expect(html).not.toContain('需炼气前期');        // 平原只是听说（海滩相邻）但... 平原邻海滩没去过 → 不发现
        // 海滩 pin 可点
        expect(html).toMatch(/map-pin unlocked[^>]*onclick="game\.travelToMap\('xianxia-beach'/);
    });

    test('travelToMap 门槛不足的拒绝提示说清「需要什么 + 当前是什么」（阶段级；当前 = 武者 2 阶 = 初期）', () => {
        const g = mkMapGame(0, 2);
        expect(g.travelToMap('xianxia-beach')).toBe(false);
        const msg = g.addBattleLog.mock.calls.map(c => c[0]).find(s => /境界不足/.test(s));
        expect(msg).toBe('境界不足！仙侠海滩 需武者后期（当前 武者初期）才能进入。');
    });

    test('主线任务只指向「现在能进的」图 / Boss（重排后每境界 2 张图，后期图初期还进不去）', () => {
        const env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js'] });
        const mk = (realm, stage) => {
            const g = createGameInstance(env.Game);
            g.metadata = gameMetadata;
            g.persistentState = { player: { realm: { currentRealm: realm, currentStage: stage, currentLevel: 1 } }, mainQuest: { questData: {} }, mainStory: { viewedScenes: [], currentScene: null } };
            return new env.sandbox.MainQuestSystem(g);
        };
        const rank = (t) => { const q = REQ[t]; return q.realm * 10 + q.stage; };
        const canEnter = (g, map) => { const q = REQ[map]; const r = g.game.persistentState.player.realm; return r.currentRealm > q.realm || (r.currentRealm === q.realm && r.currentStage >= q.stage); };
        // 全境界 × 全阶段 × 全等级：visit_map 目标和 kill_boss 目标所在图，玩家当时都能进
        for (let realm = 0; realm < 6; realm++) {
            for (let stage = 1; stage <= 10; stage++) {
                const mq = mk(realm, stage);
                const cap = REALMS[realm].stages[stage - 1].levelCap;
                for (let lv = 1; lv <= cap; lv++) {
                    const quests = mq.generateQuestForLevel(realm, stage, lv);
                    for (const q of quests) {
                        for (const o of q.objectives) {
                            if (o.type === 'visit_map') {
                                expect(canEnter(mq, o.targetMap), `r${realm}s${stage}l${lv} ${q.name} → ${o.targetMap}`).toBe(true);
                            }
                            if (o.type === 'kill_boss') {
                                const mapOfBoss = Object.keys(gameMetadata.mapEnemyMapping).find(m => gameMetadata.mapEnemyMapping[m].includes(o.targetBoss));
                                expect(mapOfBoss, `${o.targetBoss} 要在某张图的怪池里`).toBeTruthy();
                                expect(canEnter(mq, mapOfBoss), `r${realm}s${stage}l${lv} ${q.name} → ${o.targetBoss}@${mapOfBoss}`).toBe(true);
                            }
                        }
                    }
                }
            }
        }
        // 新号：武者初期 → visit_map 只会是山峰（海滩要武者后期）
        const mq0 = mk(0, 1);
        const first = mq0.generateQuestForLevel(0, 1, 1).find(q => q.objectives[0].type === 'visit_map');
        expect(first.objectives[0].targetMap).toBe('xianxia-mountain');
        // 2026-12-27 升级为章节门槛过滤：武者 1 阶两只 boss 都没刷（冰霜巨人 r0s6 / 龙王 r0s9）→ 返回 null，
        // generateQuestFromTemplate 把该等级点的 kill_boss 槽位降级为 kill_elite（宁降级不卡死）
        expect(mq0.generateBossName(0, 1, 5)).toBeNull();
        // 武者 6 阶：冰霜巨人章节（寒极山门 r0s6）达标 → 合法回归；龙王仍不可达（r0s9）
        expect(mk(0, 6).generateBossName(0, 1, 5)).toBe('冰霜巨人');
        // 武者 9 阶：珊瑚龙宫 r0s9 开 → 龙王入池
        expect(mk(0, 9).generateBossName(0, 8, 10)).toBe('龙王');
        // 境界最终 Boss（stage 10 最后一级）= 该境界最后一张图的 BOSS，story-data 里有对应剧情
        const story = readFileSync(new URL('../../story-data.js', import.meta.url), 'utf8');
        for (let realm = 0; realm < 6; realm++) {
            const cap = REALMS[realm].stages[9].levelCap;
            const boss = mk(realm, 10).generateBossName(realm, 10, cap);
            expect(story, `r${realm}_boss_${boss} 剧情`).toContain(`'r${realm}_boss_${boss}'`);
        }
        expect(mk(5, 10).generateBossName(5, 10, REALMS[5].stages[9].levelCap)).toBe('元始天尊');   // 终局
        // 主岛门槛表顺序 = 底图地理顺序（宗门 → … → 仙境）；新世界图门槛排在新世界对应境界带内（不进主岛地理链）
        const mainOrder = Object.keys(REQ).filter(t => t.startsWith('xianxia-')).sort((a, b) => rank(a) - rank(b));
        expect(mainOrder).toEqual([
            'xianxia-mountain', 'xianxia-beach', 'xianxia-plains', 'xianxia-canyon', 'xianxia-desert',
            'xianxia-lake', 'xianxia-forest', 'xianxia-cave', 'xianxia-volcano', 'xianxia-heaven'
        ]);
    });

    // ===== 巅峰剧情指向最终 Boss（2026-12-26 玩家 report「武道巅峰让我杀冰霜巨人，可我都打到第二张地图了」）=====
    // 根因：六卷 stage_10_start 巅峰剧情的平行结构是「指向本境界 bossPool 末位 = 最终考验」，
    // 炼气指草原之王、筑基指沙漠之王、金丹指森林守护者、元婴指火山领主、化神指元始天尊——
    // 唯独武者卷指了冰霜巨人（pool[0]，开篇 5 级就杀过的怪）；武者境最终 Boss 是龙王（海滩）。
    // 台词「击败冰霜巨人，修仙之路才算开始」放在巅峰自相矛盾，还把玩家往回指。纯文案 bug。
    test('巅峰剧情（stage_10_start）指向本境界的最终 Boss（bossPool 末位），不再指开篇怪', () => {
        const story = readFileSync(new URL('../../story-data.js', import.meta.url), 'utf8');
        // 六卷平行结构核对：每卷巅峰剧情块都提到该境界 bossPool 最后一员
        const blockOf = (realm) => {
            const m = story.match(new RegExp(`'r${realm}_stage_10_start'\\s*:\\s*\\{[\\s\\S]*?\\]\\},`));
            expect(m, `r${realm}_stage_10_start 存在`).not.toBeNull();
            return m[0];
        };
        const expectBoss = (realm, boss) => {
            expect(blockOf(realm), `r${realm}_stage_10_start 应提到 ${boss}`).toContain(boss);
        };
        expectBoss(0, '龙王');          // 武者：指海滩的龙王（原 bug 指冰霜巨人）
        expectBoss(1, '草原之王');
        expectBoss(2, '沙漠之王');
        // 金丹卷原文「森林深处的守护者」——名字拆开写，语义指向最终 Boss，按语义断言
        expect(blockOf(3), 'r3_stage_10_start 应提到守护者').toContain('守护者');
        expectBoss(4, '火山领主');
        expectBoss(5, '元始天尊');
        // 武者卷巅峰剧情不再提冰霜巨人（它是 stage 1 开篇怪，巅峰还让杀它 = 往回指）
        expect(blockOf(0)).not.toContain('冰霜巨人');
    });

    test('老存档迁移：目标图现在进不去的未完成任务 → SaveMigration 删进度 → ensureCurrentQuestState 按新目标重建（不再卡死）', async () => {
        const { SaveMigration } = await import('../../src/core/SaveMigration.js');
        const env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js'] });
        const g = createGameInstance(env.Game);
        g.metadata = gameMetadata;
        g.updateMainQuestUI = vi.fn();
        // 萌萌形状：武者后期，当前任务 = 去森林（旧表武者后期开森林），没有森林传送点
        g.persistentState = {
            player: { realm: { currentRealm: 0, currentStage: 8, currentLevel: 1 }, waypoints: ['sect', 'xianxia-mountain', 'xianxia-beach'] },
            mainQuest: { currentRealm: 0, currentStage: 8, currentLevel: 1, currentLevelQuestIndex: 0, completedQuests: [],
                questData: { r0_s8_l1_q1: { objectives: [{ type: 'visit_map', targetMap: 'xianxia-forest', current: false }], completed: false } } },
            mainStory: { viewedScenes: [], currentScene: null }
        };
        const mq = new env.sandbox.MainQuestSystem(g);
        SaveMigration.ensureMapProgress(g.persistentState, gameMetadata);
        expect(g.persistentState.mainQuest.questData.r0_s8_l1_q1).toBeUndefined();   // 删了
        expect(mq.getCurrentQuestState()).toBe(null);                                 // 没重建 → 卡死态
        expect(mq.ensureCurrentQuestState()).toBe(true);
        const state = mq.getCurrentQuestState();
        expect(state.objectives[0].targetMap).toBe('xianxia-beach');                  // 武者后期 → 海滩（能进）
        // 没碰场景（哨兵：包一层 spy，map 系脚本已在 loadRealGame 默认清单里，原型上有 updateMapBackground——
        // 2026-12-29 map 拆分后不能再用「属性不存在」当哨兵，改为断言「没被调用」）
        const origUMB = g.updateMapBackground;
        let umbCalled = false;
        g.updateMapBackground = (...a) => { umbCalled = true; return origUMB.apply(g, a); };
        expect(g.updateMapBackground).toBeDefined();
        expect(umbCalled).toBe(false);
        expect(mq.ensureCurrentQuestState()).toBe(false);                             // 幂等
        // game.js 登录流程「同等级恢复进度」分支里调了 ensureCurrentQuestState
        const src = loadGameSrc(normLF);
        expect(src).toMatch(/恢复已有进度[\s\S]{0,400}ensureCurrentQuestState\(\)[\s\S]{0,200}updateMainQuestUI\(\)/);
        expect(src).toMatch(/ensureMapState\([\s\S]{0,400}ensureMapProgress\(this\.persistentState, this\.metadata\)/);
    });

    test('章节门槛接线：battle:victory{isBoss, enemy} → onChapterBossKilled(enemy)（副本 dungeonId 不算）；qchapter.js 传送门是 PIXI 场景层物件 → useMapPortal', () => {
        const src = loadGameSrc(normLF);
        expect(src).toMatch(/eventManager\.on\('battle:victory', \(e\) => \{\s*const enemy = e && e\.data && e\.data\.enemy;\s*if \(!enemy \|\| !enemy\.isBoss \|\| e\.data\.dungeonId\) return;\s*if \(typeof this\.onChapterBossKilled === 'function'\) this\.onChapterBossKilled\(enemy\);/);
        const q = readFileSync(new URL('../../qchapter.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
        // 地图间传送门（2026-12-22 迁入 PIXI 场景层：DOM 门永远画在 canvas 上 → 门体盖底座 / 人物走近被挡头，无解）：
        // 最后一章 + 有下一张图 → 显示 end 门（境界不够 → tint 灰 + 冻结 + 名牌「 · 未解锁」）；非传送章出口标让位隐藏
        expect(q).toMatch(/const endPortal = !!\(idx >= last && portal && portal\.kind === 'map'\)/);
        expect(q).toMatch(/const showStartPortal = !!\(idx === 0 && startPortal && startPortal\.kind !== 'none'\)/);
        // BOSS 没除 → 「深入 →」标挂「需先击败 BOSS」（非传送章出口标，行为不变）
        expect(q).toMatch(/gate && gate\.needBoss \? '深入 →（需先击败 BOSS）'/);
        // 阶段闸（2026-12-26）：境界/阶段不够 → 出口标挂「境界屏障」提示（优先级在 needBoss 之上——
        // 玩家该知道「怪打完了还进不去」是境界问题；设计稿 world-expansion-design.md §二批）
        expect(q).toMatch(/gate\.needStage \? `深入 →（境界屏障：\$\{gate\.stageHint\}）`/);
        // PIXI 门构建：底座 Sprite（anchor 中心 / 压扁 0.62）+ 光门 Sprite（anchor 脚底 / 546:900 等比）+ 名牌 PIXI.Text（蓝系）+ 2 光点
        expect(q).toMatch(/const PORTAL_DIAMETER = 10;/);
        expect(q).toMatch(/const PORTAL_HEIGHT = 19;/);
        expect(q).toContain('Images/qstyle/portal-gate-cut.webp');
        expect(q).toContain('Images/qstyle/portal-array-cut.webp');
        expect(q).toMatch(/new PIXI\.Sprite\(PIXI\.Texture\.EMPTY\)/);
        expect(q).toMatch(/base\.anchor\.set\(0\.5, 0\.5\)/);
        expect(q).toMatch(/door\.anchor\.set\(0\.5, 1\)/);
        // 底座两层结构（wrap 挂静态压扁 scale.y = 0.62 → 先转后压 = 贴地自旋；Sprite 只转）/ 门体 546:900 等比——尺寸设定都在「贴图到达」分支
        expect(q).toMatch(/p\.baseWrap\.scale\.y = 0\.62;/);
        expect(q).toMatch(/p\.base\.width = p\.dpx; p\.base\.height = p\.dpx;/);
        expect(q).toMatch(/p\.door\.width = p\.doorH \* PORTAL_DOOR_RATIO;/);
        expect(q).toMatch(/const PORTAL_DOOR_RATIO = 546 \/ 900;/);
        expect(q).toMatch(/new PIXI\.Text\(/);
        expect(q).toMatch(/fill: 0xEAF4FF/);
        expect(q).toMatch(/stroke: \{ color: 0x1E5FA8, width: 4/);
        // 深度：container.zIndex = 底座中心 y − 1（mapLayer 本地）→ 参与人物 / 怪的 y 排序，人物站中线也不被门压，走近画在门前不再挡头
        expect(q).toMatch(/p\.container\.zIndex = at\.y - 1;/);
        // 点击判定：client → canvas px → mapLayer 本地；命中返回 which，锁定门也命中
        expect(q).toMatch(/P\._qchapterPickPortal = function/);
        expect(q).toMatch(/canvas\.width \/ rect\.width/);
        expect(q).toMatch(/- layer\.position\.x\) \/ layer\.scale\.x/);
        expect(q).toMatch(/!portal\.enabled/);
        // 锁定表现：tint 灰 + alpha 0.65 + 相位冻结 + 名牌「 · 未解锁」
        expect(q).toMatch(/locked \? 0x8A8A8A : 0xFFFFFF/);
        expect(q).toMatch(/locked \? 0\.65 : 1/);
        expect(q).toMatch(/if \(!locked\) p\.phase \+= dt;/);
        expect(q).toMatch(/locked \? ' · 未解锁' : ''/);
        // 光门图没到 / 404 → 门体永久隐藏只剩底座光圈（原 onerror 兜底语义；peekTex 到了才显示）
        expect(q).toMatch(/door\.visible = false/);
        expect(q).toMatch(/QFacing\.peekTex\(PORTAL_ART\)/);
        expect(q).not.toMatch(/onerror=/);
        // 章节色调叠层必须盖顶：mapLayer 开了 zIndex 排序后 multiply 层给 zIndex 1e6（否则被排到最底下、色调失效）
        expect(q).toMatch(/g\.zIndex = 1e6/);
        // qmap-input/sect 接线（2026-12-29 拆分后归位）：怪 > 门 > 行走；壳方法给 PIXI 门定位（world → mapLayer 本地）
        const qm = ['qmap-input.js', 'qmap-sect.js'].map(f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')).join('\n');
        expect(qm).toMatch(/_qmapPickEnemy[\s\S]{0,900}_qchapterPickPortal\(e\.clientX, e\.clientY\)[\s\S]{0,300}useMapPortal\(pw\)/);
        expect(qm).toMatch(/P\._qmapWorldToLocalPx = function/);
        // 旧 DOM 门已删：qchapter.js 不再建 button / qmap-portal 节点
        expect(q).not.toMatch(/q-chapter-portal-start|q-chapter-portal-end|createElement\('button'\)/);
        // CSS：.q-map-portal* 段与 qPortal* keyframes 已删（qChapterBob 保留——地标木牌还在用）
        const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
        expect(html).not.toMatch(/q-map-portal|qPortalSpin|qPortalPulse|qPortalBreath|qPortalMote/);
        expect(html).toMatch(/@keyframes qChapterBob/);
    });

    test('源码契约：travelToMap / getAvailableMaps / showMapSelectionPanel 都走 getMapUnlockHint，不各拼各的', () => {
        const src = loadGameSrc(normLF);
        const travel = fnBody('travelToMap');
        expect(travel).toContain('this.getMapUnlockHint(targetMapType)');
        expect(fnBody('getAvailableMaps')).toContain('this.getMapUnlockHint(');
        expect(fnBody('showMapSelectionPanel')).toContain('map.unlockText');
        expect(src).not.toMatch(/需要到达 \$\{realmRequirement\.name\}/);
    });
});

describe('回归：mapNames 全覆盖（图鉴地图分类名不再显示 mapId——donghai-haiwu (20/33) bug）', () => {
    test('questTemplateConfig.mapNames 覆盖 mapEnemyMapping 的每张图（新图接入必须同步补名）', () => {
        const md = gameMetadata;
        const names = md.questTemplateConfig?.mapNames || {};
        const mapIds = Object.keys(md.mapEnemyMapping || {});
        expect(mapIds.length).toBeGreaterThan(20);
        const missing = mapIds.filter(id => !names[id]);
        expect(missing, '缺中文名的图: ' + missing.join(', ')).toEqual([]);
        // 直接锁用户报告的那张图
        expect(names['donghai-haiwu']).toBe('海雾列岛');
        expect(names['jiuyou-jiuyou']).toBe('九幽之底');
        expect(names['starry-yinhe']).toBe('银河渡');
    });
});

describe('掌门 = 剧情入口（任务归任务榜，剧情归掌门——用户 2026-12-28）', () => {
    const GSRC = loadGameSrc(normLF);
    const gfn = (name) => {
        // 2026-12-29 game 拆分：壳 class 形态与补丁挂载形态都支持
        let i = GSRC.search(new RegExp('\\n    (?:async )?' + name + '\\('));
        if (i < 1) i = GSRC.search(new RegExp('\\n    P\\.' + name + ' = (?:async )?function'));
        if (i < 1) return '';
        const rest = GSRC.slice(i + 1);
        const m = rest.slice(1).search(/\n    (?:[a-zA-Z_$][\w$]*\([^)]*\)\s*\{|P\.\w+ = (?:async )?function\s*\(|\/\*\*|}\n)/);
        return m < 0 ? rest : rest.slice(0, m + 1);
    };

    test('_interactSectFeature 掌门分支：恢复在播剧情 → 触发待播剧情（_sectMasterStoryId）→ 兜底掌门专属短对话（_sectMasterChat）；不再开任务面板', () => {
        const body = gfn('_interactSectFeature');
        expect(body).toContain("f.kind === 'npc'");
        expect(body).toContain('_sectMasterStoryId()');
        expect(body).toContain('_sectMasterChat()');
        // 掌门分支不再把任务面板当兜底（任务榜已开任务面板，掌门重复 = 用户报告的问题）
        expect(body).not.toMatch(/_sectOpen\('mainQuest'\)/);
    });

    test('_sectMasterStoryId：当前里程碑任务带 storyTrigger 且该场景存在且未看过 → 返回 id；否则 null', () => {
        const body = gfn('_sectMasterStoryId');
        expect(body).toContain('storyTrigger');
        expect(body).toContain('viewedScenes');
    });

    test('_sectMasterChat：掌门短对话按主线章节数组轮换（showAlertModal，不写 viewedScenes）', () => {
        const body = gfn('_sectMasterChat');
        expect(body).toContain('showAlertModal');
        expect(body).toContain('chapter');
    });
});

// ---------- 敌人属性封顶（2026-12-28，TODO Q 版化遗留） ----------
// 命中公式（CombatEngine L105）：hitChance = min(95, max(5, accuracy*100 - dodgeRate*100))
// ——命中上限恒 95%，表里 baseAccuracy > 95 的怪在数学上白多给：玩家命中被压到公式上限就封顶，
// 怪的 96/97 永远不生效。曾挂过的 8 个终局 BOSS（妖狐/碧湖龙王/火凤/风神/元始天尊/九幽之主/
// 天枢星君/银河龙伯，acc 96~97）2026-12-28 已全部降回 95。此测试锁表，防将来新怪再写超。
describe('game-metadata.js · 敌人 baseAccuracy ≤ 95（命中公式封顶契约）', () => {
    test('enemyTypes 全表无 accuracy > 95 的怪（超了也是白超——玩家命中被 min(95,…) 压顶）', () => {
        const offenders = gameMetadata.enemyTypes
            .filter(e => Number(e.baseAccuracy || 0) > 95)
            .map(e => `${e.name}(acc=${e.baseAccuracy})`);
        expect(offenders).toEqual([]);
    });

    test('曾超顶的 8 个终局 BOSS 逐个点名（防回退：新表合并/脚本生成时容易把旧值带回来）', () => {
        const wasOver = ['fox_demon_king', 'jade_lake_king', 'fire_phoenix', 'wind_god',
            'yuanshi_tianzun', 'jiuyouzhizhu', 'tianshuxingjun', 'yinhelongbo'];
        for (const id of wasOver) {
            const e = gameMetadata.enemyTypes.find(x => x.id === id);
            expect(e, id + ' 应在表里').toBeTruthy();
            expect(Number(e.baseAccuracy), id + ' acc 应 ≤ 95').toBeLessThanOrEqual(95);
        }
    });
});

