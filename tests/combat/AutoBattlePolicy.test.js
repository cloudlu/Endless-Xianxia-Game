/**
 * AutoBattlePolicy —— 自动战斗纯决策（无状态 / 无计时器 / 无 DOM）
 *
 * 契约：
 *   - 敌人颜色：Boss → purple，精英 → yellow，普通按战力比 <0.7 green / <1.3 yellow / 否则 red
 *   - 出手条件：enabled && inBattle && energy >= 10 && enemyColor ∈ targetColors
 *   - Boss（purple）不在三色选项中 → 默认不会被自动攻击（与原 game.js 行为一致）
 */
import { describe, it, expect } from 'vitest';
import { AutoBattlePolicy } from '../../src/combat/AutoBattlePolicy.js';

const defaultSettings = () => ({ enabled: true, targetColors: ['green', 'yellow', 'red'] });
// playerPower = 20*2 + 10*1.5 + 100*0.1 = 65
const playerStats = { attack: 20, defense: 10, maxHp: 100 };
const decide = (overrides = {}) => AutoBattlePolicy.decide({
    inBattle: true,
    enemy: { attack: 5, defense: 0, maxHp: 0, isBoss: false, isElite: false },
    playerStats,
    energy: 50,
    settings: defaultSettings(),
    ...overrides
});

describe('AutoBattlePolicy.computeEnemyColor', () => {
    it('Boss → purple（优先于精英 / 战力比）', () => {
        expect(AutoBattlePolicy.computeEnemyColor({ isBoss: true, isElite: true, attack: 1 }, playerStats)).toBe('purple');
    });

    it('精英 → yellow', () => {
        expect(AutoBattlePolicy.computeEnemyColor({ isElite: true, attack: 999 }, playerStats)).toBe('yellow');
    });

    it('普通敌人按战力比：< 0.7 green / < 1.3 yellow / 否则 red', () => {
        // enemyPower = attack*2
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 22.5 }, playerStats)).toBe('green');  // ratio ≈ 0.692
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 23 }, playerStats)).toBe('yellow');   // ratio ≈ 0.708
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 42 }, playerStats)).toBe('yellow');   // ratio ≈ 1.292
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 43 }, playerStats)).toBe('red');      // ratio ≈ 1.323
    });

    it('玩家战力为 0 / 非法 / 敌人缺失 → 兜底 red', () => {
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 1 }, { attack: 0, defense: 0, maxHp: 0 })).toBe('red');
        expect(AutoBattlePolicy.computeEnemyColor(null, playerStats)).toBe('red');
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 'bad' }, playerStats)).toBe('green');
    });
});

describe('AutoBattlePolicy.decide', () => {
    it('满足全部条件 → shouldAttack=true 且返回命中颜色', () => {
        const r = decide();
        expect(r).toEqual({ shouldAttack: true, enemyColor: 'green', reason: 'target-matched' });
    });

    it('开关关闭 → disabled，不出手', () => {
        const r = decide({ settings: { enabled: false, targetColors: ['green', 'yellow', 'red'] } });
        expect(r.shouldAttack).toBe(false);
        expect(r.reason).toBe('disabled');
    });

    it('不在战斗中 → not-in-battle（战斗外开启、进入战斗后才生效）', () => {
        const r = decide({ inBattle: false });
        expect(r.shouldAttack).toBe(false);
        expect(r.reason).toBe('not-in-battle');
    });

    it('灵力门槛：10 可出手，9 不出手', () => {
        expect(decide({ energy: 10 }).shouldAttack).toBe(true);
        const r = decide({ energy: 9 });
        expect(r.shouldAttack).toBe(false);
        expect(r.reason).toBe('insufficient-energy');
    });

    it('目标颜色不包含敌人颜色时不出手，并返回实际颜色', () => {
        const r = decide({ settings: { enabled: true, targetColors: ['green'] }, enemy: { attack: 43 } });
        expect(r).toEqual({ shouldAttack: false, enemyColor: 'red', reason: 'color-not-targeted' });
    });

    it('Boss（purple）不在弹窗三色选项中 → 不会被自动攻击', () => {
        const r = decide({ enemy: { isBoss: true } });
        expect(r).toEqual({ shouldAttack: false, enemyColor: 'purple', reason: 'color-not-targeted' });
    });

    it('targetColors 缺失 / 非数组时不抛错，按空列表处理', () => {
        expect(decide({ settings: { enabled: true } }).shouldAttack).toBe(false);
        expect(decide({ settings: { enabled: true, targetColors: null } }).shouldAttack).toBe(false);
    });
});
