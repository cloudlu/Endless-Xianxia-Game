import { describe, it, expect, vi, afterEach } from 'vitest';
import { Progression } from '../../src/core/Progression.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('Progression - 经验曲线', () => {
    it('1 级需求为 100（与旧版起始节奏一致）', () => {
        expect(Progression.expRequiredForLevel(1)).toBe(100);
    });

    it('等级越高需求越高（单调递增）', () => {
        let prev = 0;
        for (let lv = 1; lv <= 60; lv++) {
            const cur = Progression.expRequiredForLevel(lv);
            expect(cur).toBeGreaterThan(prev);
            prev = cur;
        }
    });

    it('不再指数爆炸：30 级需求远低于旧版 1.5^29', () => {
        // 旧版：100 * 1.5^29 ≈ 1.28e7；新曲线应低两个数量级以上
        expect(Progression.expRequiredForLevel(30)).toBeLessThan(20000);
    });

    it('非法等级按 1 级处理', () => {
        expect(Progression.expRequiredForLevel(0)).toBe(100);
        expect(Progression.expRequiredForLevel(-5)).toBe(100);
        expect(Progression.expRequiredForLevel(NaN)).toBe(100);
        expect(Progression.expRequiredForLevel('abc')).toBe(100);
    });
});

describe('Progression - 突破石需求缩放', () => {
    it('0 需求保持 0（武者境前 9 阶免费）', () => {
        expect(Progression.requiredBreakthroughStones(0, 0.1)).toBe(0);
    });

    it('按比例缩放并向上取整，至少为 1', () => {
        expect(Progression.requiredBreakthroughStones(5, 0.1)).toBe(1);
        expect(Progression.requiredBreakthroughStones(25, 0.1)).toBe(3);
        expect(Progression.requiredBreakthroughStones(15000, 0.1)).toBe(1500);
    });

    it('scale 非法时回退为 1', () => {
        expect(Progression.requiredBreakthroughStones(100, 0)).toBe(100);
        expect(Progression.requiredBreakthroughStones(100, -1)).toBe(100);
        expect(Progression.requiredBreakthroughStones(100, undefined)).toBe(100);
    });

    it('对象形式 { base, perRealm } 按境界取系数，越界回退 base', () => {
        const scale = { base: 0.1, perRealm: [0.1, 0.1, 0.06, 0.02, 0.01, 0.005] };
        expect(Progression.requiredBreakthroughStones(100, scale, 1)).toBe(10);
        expect(Progression.requiredBreakthroughStones(100, scale, 3)).toBe(2);
        expect(Progression.requiredBreakthroughStones(100, scale, 5)).toBe(1);
        // 超出 perRealm 长度 → base
        expect(Progression.requiredBreakthroughStones(100, scale, 99)).toBe(10);
        // 缺 base 且越界 → 1
        expect(Progression.requiredBreakthroughStones(100, { perRealm: [0.5] }, 3)).toBe(100);
    });

    it('metadata 的突破石经济：每个境界全程 ≤ 450 次精英击杀（20% 掉率）', async () => {
        const mod = await import('../../game-metadata.js');
        const md = mod.default ?? Object.values(mod)[0];
        const scale = md.breakthroughStoneRequirementScale;
        const rates = md.breakthroughDropRates;

        md.realmConfig.forEach((realm, i) => {
            const total = realm.stages.reduce(
                (sum, s) => sum + Progression.requiredBreakthroughStones(s.breakthroughStones || 0, scale, i), 0);
            const range = Progression.breakthroughAmountRange(rates, i);
            const perElite = rates.elite * (range.min + range.max) / 2;
            const eliteKills = total > 0 ? Math.ceil(total / perElite) : 0;
            expect(eliteKills).toBeLessThanOrEqual(450);
        });
    });
});

describe('Progression - 暴击伤害封顶', () => {
    it('超过 150 的加成被封顶，倍率 ≤ 3.0', () => {
        expect(Progression.capCritDamage(999)).toBe(150);
        expect(Progression.critMultiplier(999)).toBeCloseTo(3.0, 5);
    });

    it('负数 / 非法值归零', () => {
        expect(Progression.capCritDamage(-10)).toBe(0);
        expect(Progression.capCritDamage(NaN)).toBe(0);
        expect(Progression.critMultiplier(50)).toBeCloseTo(2.0, 5);
    });

    it('CombatEngine.rollCritDamage 同样封顶（防止绕过 applyStatCaps）', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5); // 浮动 = 1.0
        const result = CombatEngine.rollCritDamage(999);
        expect(result.baseMultiplier).toBeCloseTo(3.0, 5);
        expect(result.multiplier).toBeCloseTo(3.0, 5);
    });

    it('封顶不影响 0 / 50 / 100 等正常区间', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        expect(CombatEngine.rollCritDamage(0).baseMultiplier).toBeCloseTo(1.5, 5);
        expect(CombatEngine.rollCritDamage(50).baseMultiplier).toBeCloseTo(2.0, 5);
        expect(CombatEngine.rollCritDamage(100).baseMultiplier).toBeCloseTo(2.5, 5);
    });
});

describe('Progression - 突破石掉落数量按境界增长', () => {
    const rates = { amount: { min: 1, max: 3 }, amountPerRealm: 1 };

    it('境界 0 使用基础区间', () => {
        expect(Progression.breakthroughAmountRange(rates, 0)).toEqual({ min: 1, max: 3 });
    });

    it('每提升一个境界，上下限各 +1', () => {
        expect(Progression.breakthroughAmountRange(rates, 5)).toEqual({ min: 6, max: 8 });
    });

    it('未配置 amountPerRealm 时保持旧行为', () => {
        expect(Progression.breakthroughAmountRange({ amount: { min: 1, max: 3 } }, 5)).toEqual({ min: 1, max: 3 });
    });

    it('CombatEngine.rollBreakthroughDrop 使用境界加成区间', () => {
        // 第一次 random 命中掉落，第二次 random 取区间上限
        const spy = vi.spyOn(CombatEngine, 'rng');
        spy.mockReturnValueOnce(0).mockReturnValueOnce(0.999);
        const got = CombatEngine.rollBreakthroughDrop(
            { isBoss: false, isElite: true },
            { currentRealm: 5, currentStage: 1 },
            { ...rates, elite: 1 }
        );
        expect(got).toBe(8);
    });

    it('CombatEngine 内联的掉落区间与 Progression.breakthroughAmountRange 逐点等价（CombatEngine.js 不再引用 Progression，两边各一份实现，这里守卫一致）', () => {
        vi.spyOn(CombatEngine, 'rng');
        for (const realm of [0, 1, 5, 12]) {
            for (const r of [rates, { amount: { min: 2, max: 5 }, amountPerRealm: 2 }, { amount: { min: 4, max: 4 } }, { elite: 1 }]) {
                const range = Progression.breakthroughAmountRange(r, realm);
                CombatEngine.rng.mockReturnValueOnce(0).mockReturnValueOnce(0);        // 第一次命中掉落，第二次 → 区间下限
                expect(CombatEngine.rollBreakthroughDrop({ isElite: true }, { currentRealm: realm }, { ...r, elite: 1 })).toBe(range.min);
                CombatEngine.rng.mockReturnValueOnce(0).mockReturnValueOnce(0.999999);  // → 区间上限
                expect(CombatEngine.rollBreakthroughDrop({ isElite: true }, { currentRealm: realm }, { ...r, elite: 1 })).toBe(range.max);
            }
        }
    });
});
