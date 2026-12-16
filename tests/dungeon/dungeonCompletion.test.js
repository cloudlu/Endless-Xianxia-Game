/**
 * 副本结束的三个 bug（2026-03）—— 测真实 dungeon.js + 真实 combatlogic.closeBattleModal
 *
 * Bug：
 *   1. 战斗背景音乐在副本结束后继续播放
 *   2. 副本结束后无法移动，提示"正在战斗中"（inBattle 没复位）
 *   3. 副本结束后探索地图变成背景色（game-area-container 没显示 / 地图壳没恢复）
 *
 * 旧版 tests/dungeon/dungeonCompletion.test.js 不加载任何源码：mock 了 game.closeBattleModal，
 * 再断言 dungeon 调了它、以及 mock 自己把 inBattle 置 false——三个 bug 的真实修复都在 closeBattleModal 里，
 * 源码坏了照样绿。现在 dungeon.js（vm）+ combatlogic.js / map.js（loadRealGame）都是真的，
 * 只在边界打桩：audioSystem、restoreMapScene、DOM。
 *
 * 契约：completeDungeon / exitDungeon 都必须经由 game.closeBattleModal() 收尾，
 * closeBattleModal 的顺序：tooltip → 隐藏 modal → 显示地图 → 停战斗音乐 → 清战斗临时状态 → 销毁战斗壳 → 清容器 → inBattle=false → 恢复地图。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const DUNGEON_SRC = readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');

/** 记录式 DOM：只有 classList.add / remove / firstChild / removeChild，记录每次操作。挂到 vm sandbox（源码在 sandbox 里跑，不走宿主 globalThis） */
function fakeDom(sandbox, ids) {
    const els = Object.fromEntries(ids.map(id => {
        const el = { id, hidden: false, ops: [], children: [], firstChild: null,
            classList: { add: (...c) => { el.ops.push(['add', ...c]); if (c.includes('hidden')) el.hidden = true; }, remove: (...c) => { el.ops.push(['remove', ...c]); if (c.includes('hidden')) el.hidden = false; } },
            removeChild(c) { el.ops.push(['removeChild', c]); el.children = el.children.filter(x => x !== c); el.firstChild = el.children[0] || null; return c; } };
        return [id, el];
    }));
    const get = vi.fn((id) => els[id] || null);
    sandbox.document = { getElementById: get };
    return els;
}

function mkEnv(files = ['map.js', 'combatlogic.js']) {
    const { Game, sandbox } = loadRealGame({ files });
    sandbox.window = sandbox;
    sandbox.Audio = class { constructor(src) { this.src = src; } play() { return Promise.resolve(); } pause() {} };   // dungeon.js 构造函数里 new Audio(...)
    // dungeon.js 顶层是 class 声明：加载后留在 vm 词法环境，用 runInContext 取
    vm.runInContext(DUNGEON_SRC + '\nthis.DungeonSystem = DungeonSystem;', sandbox, { filename: 'dungeon.js' });
    const DungeonSystem = vm.runInContext('DungeonSystem', sandbox);
    return { Game, DungeonSystem, sandbox };
}

/** 真实 game 原型 + 最小状态；边界打桩 */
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

/** 真实 DungeonSystem，副本流程里的奖励 / 次数 / 音乐打桩（不是本文件的被测对象） */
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

const flush = () => new Promise(r => setTimeout(r, 0));

describe('closeBattleModal（真实 combatlogic.js）—— 三个 bug 的修复都在这里', () => {
    let env, g, sandbox;
    beforeEach(() => { env = mkEnv(); g = mkGame(env.Game); sandbox = env.sandbox; });

    it('bug 3：隐藏 battle-modal、显示 game-area-container、清空 battle-scene-container', () => {
        const els = fakeDom(sandbox, ['battle-modal', 'game-area-container', 'battle-scene-container', 'exit-dungeon-btn']);
        const canvas = { tag: 'canvas' };
        els['battle-scene-container'].children = [canvas]; els['battle-scene-container'].firstChild = canvas;
        g.closeBattleModal();
        expect(els['battle-modal'].hidden).toBe(true);
        expect(els['game-area-container'].hidden).toBe(false);
        expect(els['game-area-container'].ops).toContainEqual(['remove', 'hidden']);
        expect(els['battle-scene-container'].children).toEqual([]);
        expect(g.restoreMapScene).toHaveBeenCalledTimes(1);
    });

    it('bug 1：停战斗音乐（audioSystem.stopBattleMusic）', () => {
        fakeDom(sandbox, []);
        g.closeBattleModal();
        expect(g.audioSystem.stopBattleMusic).toHaveBeenCalledTimes(1);
    });

    it('bug 2：inBattle 复位为 false，且 clearBattleStates 在销毁战斗壳之前调用', () => {
        fakeDom(sandbox, []);
        const order = [];
        g.clearBattleStates = vi.fn(() => order.push('clear'));
        g._disposeSceneShells = vi.fn(() => { order.push('dispose'); g.battleScene = null; });
        g.closeBattleModal();
        expect(g.transientState.battle.inBattle).toBe(false);
        expect(order).toEqual(['clear', 'dispose']);
        expect(g.battleScene).toBeNull();
    });

    it('没有 _disposeSceneShells 时降级直接 dispose 引擎（dispose 抛错也不中断收尾）', () => {
        fakeDom(sandbox, []);
        delete g._disposeSceneShells;
        g.battleScene = { engine: { dispose: vi.fn(() => { throw new Error('boom'); }) }, _b2d: true };
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        expect(() => g.closeBattleModal()).not.toThrow();
        expect(g.battleScene).toBeNull();
        expect(g.transientState.battle.inBattle).toBe(false);
        expect(g.restoreMapScene).toHaveBeenCalledTimes(1);
        log.mockRestore();
    });

    it('DOM 元素缺失 / transientState.battle 缺失时安全', () => {
        fakeDom(sandbox, []);
        g.transientState.battle = undefined;
        g.battleScene = null;
        expect(() => g.closeBattleModal()).not.toThrow();
    });
});

describe('DungeonSystem 收尾路径必须经由 closeBattleModal（真实 dungeon.js）', () => {
    let env, g, d, sandbox;
    beforeEach(() => { env = mkEnv(); g = mkGame(env.Game); d = mkDungeon(env.DungeonSystem, g); sandbox = env.sandbox; });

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
