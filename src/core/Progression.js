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

    /**
     * 经验曲线参数：EXP_BASE × 总等级^1.35
     * 2026-12-19 起按【总等级】算（之前按阶段内等级，每次突破归 1 → 需求 100 / 供给 = 总等级 × 20，
     * 跨大境界后一杀升 6 级，炼气 10 个阶段总共只要 55 杀）。怪经验 = 怪等级 × 20 = 玩家总等级 × 20，
     * 所以每级击杀数 ≈ EXP_BASE / 20 × 总等级^0.35，全程单调递增、无锯齿。
     * EXP_BASE 100 → 40：满级（总等级 2010）≈ 4.4 万杀（精英 / BOSS 倍率后 ≈ 3 万多），自动战斗 10 秒/只 ≈ 100 小时（用户定「业界标准 / 中档」）。
     * EXP_EXPONENT 1.35 → 1.40（2026-12-23 四轮，用户「打几只怪就升一级，合理吗」）：升级频率 5.8 → 7.3 只/级@T96（-26%），
     * 到化神(T1451)总时长 9.8 → 10.5 天（+7%）——瓶颈在突破石闸（元婴 42,700 颗、进境累计 62,411 颗 ≈ 7.9 天精英挂机），
     * 经验闸只占 1.9 天，exponent 变化几乎不挪大闸门。各等级「只/级」：T96 7.3 / T146 8.6 / T600 15.2 / T1451 21.6 / T2010 24.7。
     */
    static EXP_BASE = 40;
    static EXP_EXPONENT = 1.40;

    /**
     * 升到指定等级所需经验。
     * @param {number} level 玩家【总等级】（game.calculateTotalLevel()，从 1 开始；各境界阶段 cap 累加，突破不归 1）
     * @returns {number}
     */
    static expRequiredForLevel(level) {
        const lv = Math.max(1, Math.floor(Number(level) || 1));
        return Math.floor(Progression.EXP_BASE * Math.pow(lv, Progression.EXP_EXPONENT));
    }

    /**
     * 解析某个境界的突破石需求缩放系数。
     * 兼容三种配置：
     *  - 数字：所有境界统一系数
     *  - { base, perRealm: number[] }：perRealm[realmIndex] 优先，越界回退 base
     *  - 缺省/非法：1
     * @param {number|Object} scale
     * @param {number} [realmIndex]
     * @returns {number}
     */
    static resolveRequirementScale(scale, realmIndex = 0) {
        if (typeof scale === 'number') {
            return Number.isFinite(scale) && scale > 0 ? scale : 1;
        }
        if (scale && typeof scale === 'object') {
            const perRealm = Array.isArray(scale.perRealm) ? scale.perRealm[realmIndex] : undefined;
            if (typeof perRealm === 'number' && Number.isFinite(perRealm) && perRealm > 0) {
                return perRealm;
            }
            const base = scale.base;
            if (typeof base === 'number' && Number.isFinite(base) && base > 0) {
                return base;
            }
        }
        return 1;
    }

    /**
     * 突破石需求按配置缩放（旧表数值是为旧掉落经济设计的，整体过大）。
     * 0 需求保持 0；正整数需求至少为 1。
     * @param {number} rawCost metadata 中的原始需求
     * @param {number|Object} scale 缩放系数（数字或 { base, perRealm }，默认 1）
     * @param {number} [realmIndex] 境界索引（scale 为对象时使用）
     * @returns {number}
     */
    static requiredBreakthroughStones(rawCost, scale = 1, realmIndex = 0) {
        const raw = Math.max(0, Math.floor(Number(rawCost) || 0));
        if (raw === 0) return 0;
        const s = Progression.resolveRequirementScale(scale, realmIndex);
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
