/**
 * AutoBattleController —— 自动战斗调度器 + game.js 门面
 *
 * 回归背景（2026-12）：
 *   combatlogic.js 末尾的 prototype 覆盖把 game.js 的 toggle/start/stopAutoBattle 整个盖掉，
 *   旧版读写已废弃的 settings.autoBattle、非战斗时 start 直接 return、不看 enabled / 目标颜色，
 *   导致自动战斗完全不工作。现在：
 *     - combatlogic.js 不再定义这三个方法
 *     - game.js 的门面委托给 AutoBattleController（定时器）+ AutoBattlePolicy（纯决策）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const FILES = ['combatlogic.js', 'src/combat/AutoBattlePolicy.js', 'src/combat/AutoBattleController.js'];

function mkGame(env, { inBattle = true, enabled = true, energy = 50, enemy } = {}) {
    const g = createGameInstance(env.Game);
    g.persistentState = {
        settings: {
            autoBattleSettings: {
                enabled,
                targetColors: ['green', 'yellow', 'red']
            }
        },
        player: { energy, maxEnergy: 100, hp: 100, maxHp: 100 }
    };
    g.transientState = {
        enemy: enemy || { attack: 5, defense: 0, maxHp: 0, isBoss: false, isElite: false },
        battle: { inBattle, battleMode: 'single', selectedTargetIndex: 0 }
    };
    g.getActualStats = vi.fn(() => ({ attack: 20, defense: 10, maxHp: 100 }));
    g.attackEnemy = vi.fn();
    g.syncAutoBattleDockButton = vi.fn();
    g.autoBattleController = new env.sandbox.AutoBattleController(g);
    return g;
}

describe('AutoBattleController（真实源码 + 假定时器）', () => {
    let env;

    beforeEach(() => {
        vi.useFakeTimers();
        env = loadRealGame({ files: FILES });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('tick：命中目标颜色时调用 game.attackEnemy()，并返回决策', () => {
        const g = mkGame(env);
        const decision = g.autoBattleController.tick();
        expect(decision).toEqual({ shouldAttack: true, enemyColor: 'green', reason: 'target-matched' });
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    it('tick：战斗外 / 开关关闭 / 灵力不足 / 目标颜色不符都不出手', () => {
        const cases = [
            mkGame(env, { inBattle: false }),
            mkGame(env, { enabled: false }),
            mkGame(env, { energy: 9 }),
            mkGame(env, { enemy: { isBoss: true } })
        ];
        for (const g of cases) {
            g.autoBattleController.tick();
            expect(g.attackEnemy).not.toHaveBeenCalled();
        }
    });

    it('start 幂等、每秒 tick 一次；stop 后不再 tick', () => {
        const g = mkGame(env);
        g.autoBattleController.start();
        g.autoBattleController.start();
        expect(g.autoBattleController.isRunning).toBe(true);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(3);

        g.autoBattleController.stop();
        expect(g.autoBattleController.isRunning).toBe(false);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(3);
    });

    it('战斗外开启：调度器持续运行，进入战斗后的下一拍自动出手', () => {
        const g = mkGame(env, { inBattle: false });
        g.autoBattleController.start();
        vi.advanceTimersByTime(2000);
        expect(g.attackEnemy).not.toHaveBeenCalled();

        g.transientState.battle.inBattle = true;
        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });
});

describe('game.js 自动战斗门面（combatlogic.js 不再覆盖）', () => {
    let env;

    beforeEach(() => {
        vi.useFakeTimers();
        env = loadRealGame({ files: FILES });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('combatlogic.js 源码不再定义 toggleAutoBattle / startAutoBattle / stopAutoBattle 的 prototype 版本', () => {
        const src = readFileSync(new URL('../../combatlogic.js', import.meta.url), 'utf8');
        expect(src).not.toMatch(/prototype\.toggleAutoBattle\s*=/);
        expect(src).not.toMatch(/prototype\.startAutoBattle\s*=/);
        expect(src).not.toMatch(/prototype\.stopAutoBattle\s*=/);
        // 其它真实方法仍在：确认 combatlogic 确实加载了
        expect(src).toMatch(/prototype\.useSkill\s*=/);
    });

    it('toggleAutoBattle：读写 autoBattleSettings.enabled（不是废弃的 settings.autoBattle），并启动/停止调度器', () => {
        const g = mkGame(env, { enabled: false });
        g.persistentState.settings.autoBattle = false;
        g.persistentState.settings.autoBattleSettings.targetColors = ['green', 'yellow', 'red'];

        g.toggleAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(true);
        expect(g.persistentState.settings.autoBattle).toBe(false);
        expect(g.autoBattleController.isRunning).toBe(true);

        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);

        g.toggleAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(false);
        expect(g.autoBattleController.isRunning).toBe(false);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    it('先开启再进战斗：toggle 不因当前不在战斗而丢失开关，进战斗后自动出手', () => {
        const g = mkGame(env, { enabled: false, inBattle: false });
        g.toggleAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(true);

        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).not.toHaveBeenCalled();

        g.transientState.battle.inBattle = true;
        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    it('stopAutoBattle：关闭 enabled（Escape 等直接调用也能停干净）并清理定时器', () => {
        const g = mkGame(env, { enabled: true });
        g.startAutoBattle();
        expect(g.autoBattleController.isRunning).toBe(true);

        g.stopAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(false);
        expect(g.autoBattleController.isRunning).toBe(false);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).not.toHaveBeenCalled();
    });

    it('懒初始化：实例上没有 autoBattleController 时，门面从 window.AutoBattleController 创建', () => {
        const g = mkGame(env);
        g.autoBattleController = null;
        g.startAutoBattle();
        expect(g.autoBattleController).toBeInstanceOf(env.sandbox.AutoBattleController);
        expect(g.autoBattleController.isRunning).toBe(true);
        g.autoBattleController.stop();
    });
});
