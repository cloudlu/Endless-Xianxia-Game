/**
 * dungeon.js —— 真实 DungeonSystem（vm 加载 dungeon.js）+ 收尾时经由的真实 combatlogic.js / game.js
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。
 * 2026-12-16 之前分散在 tests/dungeon/dungeonCompletion.test.js + regression/dungeonVipAttempts / dungeonQmapScene，现合并。
 * dungeonCompletion 里「closeBattleModal 自身的顺序」那块测的是 combatlogic.js，已移到 tests/combat/combatlogic.test.js。
 *
 * 加载方式：dungeon.js 顶层只有 class 声明，用 loadRealGame 的沙箱（已含 game.js / combatlogic.js / map.js + 空 DOM）
 * 追加一行 `this.DungeonSystem = DungeonSystem` 取类。只在边界打桩：audioSystem / DOM / 奖励发放。
 *
 * 这里锁住的 bug（每组都做了反向验证：把 bug 放回去必红）：
 *   1. VIP 副本次数表只列到 VIP 10：VIP 11/12 走 `limits[vip] || 3` 回退到 3 次/天。改为「超出表取最高档」。
 *   2. 副本战斗把 2D 卷轴地图壳（qmap）当战斗场景复用：qmap 壳 isSceneReady=true → 直接拿它建网格 →
 *      `this._scene.getUniqueId is not a function`，表现为"偶次进副本崩"。契约：mapScene 有、battleScene 没有 → createBattleScene。
 *   3. 副本结束三个 bug（2026-03）：战斗音乐不停 / inBattle 不复位 / 探索地图不恢复。修复在 closeBattleModal，
 *      这里锁的是「completeDungeon / exitDungeon 必须经由 game.closeBattleModal() 收尾」。
 *
 * 分块：getMaxAttempts ｜ startNextBattle 场景选择 ｜ 收尾路径（completeDungeon / exitDungeon / onBattleVictory / onBattleDefeat）
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const DUNGEON_SRC = readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');

function loadDungeon() {
    const { Game, sandbox } = loadRealGame({ files: ['map.js', 'combatlogic.js'] });
    sandbox.window = sandbox;
    sandbox.Audio = class { constructor(src) { this.src = src; } play() { return Promise.resolve(); } pause() {} };   // dungeon.js 构造函数里 new Audio(...)
    vm.runInContext(DUNGEON_SRC + '\nthis.DungeonSystem = DungeonSystem;', sandbox, { filename: 'dungeon.js' });
    return { Game, DungeonSystem: vm.runInContext('DungeonSystem', sandbox), sandbox };
}

/** 记录式 DOM：只有 classList.add / remove / firstChild / removeChild，记录每次操作。挂到 vm sandbox（源码在 sandbox 里跑，不走宿主 globalThis） */
function fakeDom(sandbox, ids) {
    const els = Object.fromEntries(ids.map(id => {
        const el = { id, hidden: false, ops: [], children: [], firstChild: null,
            classList: { add: (...c) => { el.ops.push(['add', ...c]); if (c.includes('hidden')) el.hidden = true; }, remove: (...c) => { el.ops.push(['remove', ...c]); if (c.includes('hidden')) el.hidden = false; } },
            removeChild(c) { el.ops.push(['removeChild', c]); el.children = el.children.filter(x => x !== c); el.firstChild = el.children[0] || null; return c; } };
        return [id, el];
    }));
    sandbox.document = { getElementById: vi.fn((id) => els[id] || null) };
    return els;
}

/** 真实 game 原型 + 最小状态；边界打桩（audioSystem / restoreMapScene / DOM 走 sandbox） */
function mkGame(Game, { inBattle = true } = {}) {
    const g = createGameInstance(Game);
    g.transientState = { battle: { inBattle, isPlayerTurn: true, turnCount: 3 }, enemy: { name: 'BOSS', hp: 0, maxHp: 100 }, enemies: [{ hp: 0 }], pets: [] };
    g.persistentState = { player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100 } };
    g.audioSystem = { stopBattleMusic: vi.fn() };
    g.restoreMapScene = vi.fn();
    g.hideBattleTooltip = vi.fn();
    g.clearBattleStates = vi.fn(() => { g.transientState.pets = []; g.transientState.enemies = []; });
    g._disposeSceneShells = vi.fn(() => { g.battleScene = null; });
    g.battleScene = { engine: { dispose: vi.fn() }, _b2d: true };
    g.showNotification = vi.fn();
    g.showDungeonList = vi.fn();
    g.showDungeonComplete = vi.fn();
    return g;
}

/** 真实 DungeonSystem，副本流程里的奖励 / 次数 / 音乐打桩（不是本块的被测对象） */
function mkDungeon(DungeonSystem, game) {
    const d = new DungeonSystem(game);
    Object.assign(d, {
        currentDungeon: 'spirit_stone_mine', currentDifficulty: 'normal', currentEnemyIndex: 4,
        enemyQueue: [{}, {}, {}, {}, { name: '尾怪' }], playerStateBackup: { hp: 100 },
    });
    for (const m of ['consumeAttempt', 'calculateReward', 'giveReward', 'checkFirstClearBonus', 'markDungeonCleared', 'restorePlayerState']) d[m] = vi.fn();
    d.calculateReward = vi.fn(() => ({ spiritStones: 10 }));
    d.stopAllDungeonMusic = vi.fn();
    return d;
}

// ==================== 来源：regression/dungeonVipAttempts.test.js ====================
describe('DungeonSystem.getMaxAttempts', () => {
    const { DungeonSystem } = loadDungeon();
    const getMax = (vip) => DungeonSystem.prototype.getMaxAttempts.call({}, vip);

    it('VIP 0–12 每一级都有明确配置，且随等级单调不减', () => {
        const table = [];
        for (let v = 0; v <= 12; v++) table.push(getMax(v));
        expect(table.every(n => Number.isInteger(n) && n > 0)).toBe(true);
        for (let v = 1; v <= 12; v++) {
            expect(table[v], `VIP ${v} 不应少于 VIP ${v - 1}`).toBeGreaterThanOrEqual(table[v - 1]);
        }
    });

    it('VIP 11 / 12 不再回退到 3 次（修复前为 3）', () => {
        expect(getMax(11)).toBeGreaterThanOrEqual(20);
        expect(getMax(12)).toBeGreaterThanOrEqual(20);
    });

    it('超出表的等级取最高档，而不是最低档', () => {
        expect(getMax(13)).toBe(getMax(12));
        expect(getMax(99)).toBe(getMax(12));
    });
});

// ==================== 来源：regression/dungeonQmapScene.test.js ====================
describe('副本 · 战斗场景选择（mapScene / battleScene 分离）', () => {
    const { DungeonSystem, sandbox } = loadDungeon();
    // startNextBattle 开头就操作 DOM（隐藏地图容器 / 显示战斗弹窗 / 显示退出按钮）：记录式 DOM，顺便锁住这三个副作用
    const DOM = fakeDom(sandbox, ['game-area-container', 'battle-modal', 'exit-dungeon-btn', 'enemy-info-panel']);
    const makeGame = ({ mapScene, battleScene }) => ({
        mapScene, battleScene,
        metadata: { resourceDungeons: { spirit_stone_mine: { name: '矿洞' } } },
        transientState: { battle: {} },
        showNotification: vi.fn(),
        replaceEnemyInBattle: vi.fn(),
        createBattleScene: vi.fn(),
    });
    const makeDungeon = (game) => {
        const d = new DungeonSystem(game);
        d.enemyQueue = [{ name: 'A' }, { name: 'B' }];
        d.currentEnemyIndex = 0;
        d.currentDungeon = 'spirit_stone_mine';
        d.currentDifficulty = 'normal';
        return d;
    };

    it('只有地图壳 mapScene（isSceneReady=true）、没有战斗壳：必须 createBattleScene，不能 replaceEnemyInBattle', () => {
        const game = makeGame({ mapScene: { isSceneReady: true, scene: { pick() {}, remove() {} }, engine: {}, PLAYER_BOUNDARY: 117 }, battleScene: null });
        makeDungeon(game).startNextBattle();
        expect(game.createBattleScene).toHaveBeenCalledTimes(1);
        expect(game.replaceEnemyInBattle).not.toHaveBeenCalled();
    });

    it('战斗壳 battleScene 已 ready：复用 replaceEnemyInBattle', () => {
        const game = makeGame({ mapScene: null, battleScene: { isSceneReady: true, scene: {}, engine: {}, _b2d: true } });
        makeDungeon(game).startNextBattle();
        expect(game.replaceEnemyInBattle).toHaveBeenCalledTimes(1);
        expect(game.createBattleScene).not.toHaveBeenCalled();
    });

    it('两个壳都没有 / 战斗壳未 ready：createBattleScene', () => {
        for (const battleScene of [undefined, null, { isSceneReady: false }]) {
            const game = makeGame({ mapScene: null, battleScene });
            makeDungeon(game).startNextBattle();
            expect(game.createBattleScene).toHaveBeenCalledTimes(1);
            expect(game.replaceEnemyInBattle).not.toHaveBeenCalled();
        }
    });

    it('进入战斗的 DOM 副作用：敌人置入 transientState、隐藏敌人信息面板、隐藏地图容器、显示战斗弹窗、显示退出按钮', () => {
        const game = makeGame({ mapScene: null, battleScene: { isSceneReady: true, scene: {}, engine: {}, _b2d: true } });
        makeDungeon(game).startNextBattle();
        expect(game.transientState.enemy).toEqual({ name: 'A' });
        expect(DOM['enemy-info-panel'].ops).toContainEqual(['add', 'hidden']);
        expect(DOM['game-area-container'].hidden).toBe(true);
        expect(DOM['battle-modal'].hidden).toBe(false);
        expect(DOM['exit-dungeon-btn'].hidden).toBe(false);
    });

    it('dungeon.js 不再读 battle3D（拆分后两个属性就是两种壳）', () => {
        expect(/\bbattle3D\b/.test(DUNGEON_SRC.replace(/\/\/.*$/gm, ''))).toBe(false);
        expect(DUNGEON_SRC).toMatch(/this\.game\.battleScene/);
    });
});

// ==================== 来源：dungeonCompletion.test.js（第 2 个 describe）====================
describe('DungeonSystem 收尾路径必须经由 closeBattleModal（真实 dungeon.js）', () => {
    let env, g, d, sandbox;
    beforeEach(() => { env = loadDungeon(); g = mkGame(env.Game); d = mkDungeon(env.DungeonSystem, g); sandbox = env.sandbox; });

    it('completeDungeon：停副本音乐 → 消耗次数 → 奖励 → 标记 → 事件 → 清 enemy → closeBattleModal → 隐藏退出按钮 → 通关界面；不恢复玩家状态', () => {
        const els = fakeDom(sandbox, ['exit-dungeon-btn']);
        const emits = [];
        sandbox.window = { eventManager: { emit: (...a) => emits.push(a) } };
        const order = [];
        g.closeBattleModal = vi.fn(() => order.push('close'));
        d.giveReward = vi.fn(() => order.push('reward'));
        d.completeDungeon();
        expect(d.stopAllDungeonMusic).toHaveBeenCalledTimes(1);
        expect(d.consumeAttempt).toHaveBeenCalledWith('spirit_stone_mine', 'normal');
        expect(order).toEqual(['reward', 'close']);
        expect(emits[0][0]).toBe('dungeon:complete');
        expect(emits[0][1]).toMatchObject({ dungeonId: 'spirit_stone_mine', difficulty: 'normal', reward: { spiritStones: 10 } });
        expect(g.transientState.enemy).toBeNull();
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(els['exit-dungeon-btn'].hidden).toBe(true);
        expect(g.showDungeonComplete).toHaveBeenCalledWith({ spiritStones: 10 });
        expect(d.restorePlayerState).not.toHaveBeenCalled();
        expect(d.currentDungeon).toBeNull();
        expect(d.enemyQueue).toEqual([]);
    });

    it('exitDungeon(restoreState=true)：恢复玩家状态 → closeBattleModal → 清 enemy → 隐藏退出按钮 → 重置 → 提示 → 副本列表', () => {
        const els = fakeDom(sandbox, ['exit-dungeon-btn']);
        g.closeBattleModal = vi.fn();
        d.exitDungeon('主动退出', true);
        expect(d.restorePlayerState).toHaveBeenCalledTimes(1);
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(g.transientState.enemy).toBeNull();
        expect(els['exit-dungeon-btn'].hidden).toBe(true);
        expect(d.currentDungeon).toBeNull();
        expect(g.showNotification).toHaveBeenCalledWith('副本挑战失败：主动退出', 'warning');
        expect(g.showDungeonList).toHaveBeenCalledTimes(1);
    });

    it('exitDungeon(restoreState=false)：不恢复玩家状态', () => {
        fakeDom(sandbox, []);
        g.closeBattleModal = vi.fn();
        d.exitDungeon('战斗失败', false);
        expect(d.restorePlayerState).not.toHaveBeenCalled();
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
    });

    it('onBattleVictory：最后一个敌人 → completeDungeon；不是最后一个 → 1.5s 后 startNextBattle', async () => {
        vi.useFakeTimers();
        try {
            fakeDom(sandbox, []);
            g.closeBattleModal = vi.fn();
            const emits = [];
            sandbox.window = { eventManager: { emit: (...a) => emits.push(a) } };
            d.startNextBattle = vi.fn();
            d.currentEnemyIndex = 1;                                   // 第 2 个 / 共 5 个
            d.onBattleVictory();
            expect(emits[0][0]).toBe('battle:victory');
            expect(d.currentEnemyIndex).toBe(2);
            expect(g.closeBattleModal).not.toHaveBeenCalled();
            expect(d.startNextBattle).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1500);
            expect(d.startNextBattle).toHaveBeenCalledTimes(1);
            d.currentEnemyIndex = 4;                                   // 最后一个
            d.onBattleVictory();
            expect(d.currentEnemyIndex).toBe(5);
            expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
            expect(g.showDungeonComplete).toHaveBeenCalledTimes(1);
        } finally { vi.useRealTimers(); }
    });

    it('onBattleDefeat：消耗次数 → 停音乐 → exitDungeon(不恢复状态)', () => {
        fakeDom(sandbox, []);
        g.closeBattleModal = vi.fn();
        d.onBattleDefeat();
        expect(d.consumeAttempt).toHaveBeenCalledWith('spirit_stone_mine', 'normal');
        expect(d.stopAllDungeonMusic).toHaveBeenCalledTimes(1);
        expect(d.restorePlayerState).not.toHaveBeenCalled();
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(g.showNotification).toHaveBeenCalledWith('副本挑战失败：战斗失败', 'warning');
    });
});
