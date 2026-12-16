/**
 * 回归：useSkill 返回时血条 / 灵力条已刷新 —— 由 combatlogic.js 显式调用，不再靠渲染层 monkey-patch
 *
 * 背景：防御 / 治疗 / 闪避类技能在 useSkill 里同步扣蓝 / 回蓝 / 设防御姿态，但 _useSkillImpl 内部只在
 * 部分路径调 updateHealthBars（其余要等敌人回合结束）。2026-12 之前 battle2d.js::_b2dWrapUseSkill 在
 * 第一次建战斗场景时运行时替换 prototype.useSkill，渲染层改逻辑层。
 *
 * 现在：combatlogic.useSkill = _useSkillImpl(...)+ updateHealthBars()。
 * 契约：只要战斗中且 battleScene 存在，useSkill 返回前 updateHealthBars 必须被调一次（哪怕 impl 中途 return）。
 */
import { describe, test, expect, vi } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

describe('combatlogic.useSkill · 结算后显式刷条', () => {
    function mk(Game) {
        const g = createGameInstance(Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' } };
        g.persistentState = { player: { skills: { equipped: {} } } };
        g.battleScene = { _b2d: true, player: {}, enemy: {} };
        g.updateHealthBars = vi.fn();
        return g;
    }

    test('_useSkillImpl 存在且 useSkill 不再被 battle2d 包装（无 __b2dWrapped）', () => {
        const { Game } = loadRealGame({ files: ['combatlogic.js'] });
        expect(typeof Game.prototype._useSkillImpl).toBe('function');
        expect(typeof Game.prototype.useSkill).toBe('function');
        expect(Game.prototype.useSkill.__b2dWrapped).toBeUndefined();
        expect(typeof Game.prototype._b2dWrapUseSkill).toBe('undefined');
    });

    test('impl 早退（没装备技能）时也刷一次条', () => {
        const { Game } = loadRealGame({ files: ['combatlogic.js'] });
        const g = mk(Game);
        const logs = [];
        g.addBattleLog = (s) => logs.push(s);
        g.useSkill('attack');                 // equipped 为空 → impl 第 25 行 return
        expect(logs.some(s => /没有装备技能/.test(s))).toBe(true);
        expect(g.updateHealthBars).toHaveBeenCalledTimes(1);
    });

    test('不在战斗中 → 不刷条', () => {
        const { Game } = loadRealGame({ files: ['combatlogic.js'] });
        const g = mk(Game);
        g.transientState.battle.inBattle = false;
        g.addBattleLog = () => {};
        g.useSkill('attack');
        expect(g.updateHealthBars).not.toHaveBeenCalled();
    });

    test('战斗中但没有 battleScene（场景被销毁）→ 不抛', () => {
        const { Game } = loadRealGame({ files: ['combatlogic.js'] });
        const g = mk(Game);
        g.battleScene = null;
        g.addBattleLog = () => {};
        expect(() => g.useSkill('attack')).not.toThrow();
        expect(g.updateHealthBars).not.toHaveBeenCalled();
    });

    test('useSkill 返回 impl 的返回值', () => {
        const { Game } = loadRealGame({ files: ['combatlogic.js'] });
        const g = mk(Game);
        const sentinel = { ok: 1 };
        Game.prototype._useSkillImpl = function () { return sentinel; };
        try {
            expect(g.useSkill('attack')).toBe(sentinel);
        } finally {
            delete Game.prototype._useSkillImpl;
        }
    });
});
