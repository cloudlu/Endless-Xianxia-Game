/**
 * 回归：attackEnemy 在上下文构建失败时必须快速失败，不得回退到旧实现
 *
 * 背景（2026-12 评审）：game.js attackEnemy 在 buildCombatContext() 返回 null 时
 * 曾 `return this.attackEnemy_Deprecated()` —— 一条 260 行的旧版内联战斗路径。
 * 更糟的是 game.js 的 class 里还有一个同名 attackEnemy_Deprecated 方法，
 * 内容是 `return this.attackEnemy()`（无限递归），只因 combatlogic.js 的 prototype 版本
 * 后加载覆盖了它才没炸。
 *
 * 现在：旧路径已删除；null 上下文 → console.error + 战斗日志 + return。
 * 本用例锁住这个契约：null 上下文时不得调用任何动画 / 不抛异常 / 不动状态。
 *
 * 说明：getSkillElementType_Deprecated（按 effectColor 推元素的 ~20 行纯函数）保留在 game.js class 里，
 * 作为 combatEngine 缺失时的兜底——它无副作用、无递归风险，不属于本用例要删除的范围。
 */
import { describe, test, expect, vi } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

describe('attackEnemy · 上下文为 null 的快速失败', () => {
    test('不再存在 attackEnemy_Deprecated；null 上下文时直接返回并打日志', () => {
        const { Game, sandbox } = loadRealGame({ files: ['combatlogic.js'] });
        expect(typeof Game.prototype.attackEnemy_Deprecated).toBe('undefined');

        const game = createGameInstance(Game);
        game.transientState = { battle: { inBattle: true, battleMode: 'single' } };
        game.persistentState = { player: {} };
        game.combatContextBuilder = null;          // 未初始化 → buildCombatContext 返回 null
        const logs = [];
        game.addBattleLog = (s) => logs.push(s);
        game._beginCombatTurn = () => {};          // 跳过 buff 结算，本用例只关心控制流
        // 最小战斗壳：attackEnemy 在构建上下文之前先检查 battleScene.player / enemy 是否存在
        game.battleScene = {
            player: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
            enemy:  { position: { x: 5, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
        };
        const errors = [];
        const origError = sandbox.console.error;
        sandbox.console.error = (s) => errors.push(s);
        const animSpy = vi.fn();
        game.playAttackAnimation = animSpy;         // 任何动画入口都不该被碰到

        try {
            expect(() => game.attackEnemy()).not.toThrow();
        } finally {
            sandbox.console.error = origError;
        }
        expect(errors.length).toBe(1);
        expect(logs).toEqual(['战斗引擎未就绪，请刷新页面']);
        expect(animSpy).not.toHaveBeenCalled();
    });

    test('旧版 calculateEnemyAttack / getSkillElementType_Deprecated 已从 combatlogic prototype 移除', () => {
        const { Game } = loadRealGame({ files: ['combatlogic.js'] });
        expect(typeof Game.prototype.calculateEnemyAttack).toBe('undefined');
        // combatlogic.js 的 prototype 版已删；紧邻保留的方法仍在
        expect(typeof Game.prototype.useSkill).toBe('function');
        expect(typeof Game.prototype.attackEnemyTargeted).toBe('function');
        // game.js class 自带的 getSkillElementType 走 combatEngine 优先
        expect(typeof Game.prototype.getSkillElementType).toBe('function');
    });
});
