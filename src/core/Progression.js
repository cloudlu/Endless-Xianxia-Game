/**
 * Progression - 数值成长曲线（唯一真相源）
 *
 * 目标（北极星 3：平衡易调整）：
 *  - 经验曲线、突破石需求缩放、暴击伤害封顶等数值集中在此，
 *    调平衡只改这里，不需要在 game.js / CombatEngine.js 里各改一遍。
 *  - 纯函数、无副作用，可直接在 Node/Vitest 中单测。
 */
class Progression {
    /** 暴击伤害加成上限（倍率 = 1.5 + value / 100 → 最大 3.0 倍） */
    static MAX_CRIT_DAMAGE = 150;

    /** 经验曲线参数：100 * level^1.35（多项式，避免旧版 1.5^level 指数爆炸） */
    static EXP_BASE = 100;
    static EXP_EXPONENT = 1.35;

    /**
     * 升到指定等级所需经验。
     * @param {number} level 当前等级（从 1 开始）
     * @returns {number}
     */
    static expRequiredForLevel(level) {
        const lv = Math.max(1, Math.floor(Number(level) || 1));
        return Math.floor(Progression.EXP_BASE * Math.pow(lv, Progression.EXP_EXPONENT));
    }

    /**
     * 突破石需求按配置缩放（旧表数值是为旧掉落经济设计的，整体过大）。
     * 0 需求保持 0；正整数需求至少为 1。
     * @param {number} rawCost metadata 中的原始需求
     * @param {number} scale 缩放系数（默认 1）
     * @returns {number}
     */
    static requiredBreakthroughStones(rawCost, scale = 1) {
        const raw = Math.max(0, Math.floor(Number(rawCost) || 0));
        if (raw === 0) return 0;
        const s = Number.isFinite(Number(scale)) && Number(scale) > 0 ? Number(scale) : 1;
        return Math.max(1, Math.ceil(raw * s));
    }

    /**
     * 暴击伤害加成封顶。
     * @param {number} value
     * @returns {number}
     */
    static capCritDamage(value) {
        return Math.min(Progression.MAX_CRIT_DAMAGE, Math.max(0, Number(value) || 0));
    }

    /**
     * 暴击倍率（不含随机浮动）。
     * @param {number} value 暴击伤害加成值
     * @returns {number}
     */
    static critMultiplier(value) {
        return 1.5 + Progression.capCritDamage(value) / 100;
    }

    /**
     * 突破石掉落数量区间：基础区间 + 境界加成（每境界 +amountPerRealm）。
     * @param {{amount?: {min?: number, max?: number}, amountPerRealm?: number}} rates
     * @param {number} realmIndex
     * @returns {{min: number, max: number}}
     */
    static breakthroughAmountRange(rates, realmIndex = 0) {
        const min = Math.max(0, Math.floor(Number(rates?.amount?.min ?? 1)));
        const max = Math.max(min, Math.floor(Number(rates?.amount?.max ?? 3)));
        const perRealm = Math.max(0, Number(rates?.amountPerRealm) || 0);
        const bonus = Math.max(0, Math.floor(Number(realmIndex) || 0)) * perRealm;
        return { min: min + bonus, max: max + bonus };
    }
}

if (typeof window !== 'undefined') window.Progression = Progression;
if (typeof module !== 'undefined' && module.exports) module.exports = { Progression };
