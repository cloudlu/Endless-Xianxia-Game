/**
 * EnemyScaling - 怪物数值 = 同级标准玩家 × 系数 × 种族档（唯一真相源）
 *
 * 2026-12-20 平衡重构 §3.2（docs/systems/balance-redesign-2026-12.md）。
 *
 * 旧公式 base × (1 + g·(L−1))：104 个种族各一条百分比直线，同 Lv 最强/最弱种族攻差 7 倍、血差 40 倍；
 * 玩家却是绝对值线性成长 → 海妖 Lv80 def 271 > T80 玩家 atk 250 → 减法公式下免疫（投诉现场）。
 *
 * 现在：怪 = standardPlayerStats(L) × KIND_COEFFICIENTS[kind] × raceTier(种族)。
 * 玩家曲线一个数字不动（零迁移），种族差异压成 3 档 tier；一组系数从 Lv1 到 Lv2010 全程成立
 * （模型验证：普通 3~4 刀 / 损 18~27%，精英 7~10 刀 / 损 30~35%，BOSS 15~21 刀 / 损 55~59%）。
 *
 * 调平衡只改这里：
 *  - KIND_COEFFICIENTS：某类怪整体强弱
 *  - RACE_TIERS / enemyTypes[].tier：单个种族相对强弱（0.9 / 1.0 / 1.1）；没配则按 baseAttack 在【当前地图种族池】里三等分
 *  - CombatEngine.DEFENSE_COEFFICIENT（K）：改了要重跑 .oc-tmp/balance-v3.mjs 重新反推系数
 *
 * 纯函数、无副作用、不依赖加载顺序（metadata 通过参数传入）。
 */
class EnemyScaling {
    /**
     * 各类怪相对「同级裸装标准玩家」的系数。
     * 反推自设计目标（玩家先手）：普通 3 刀杀 / 损 18%；精英 7 刀 / 损 30%；BOSS 15 刀 / 损 55%。
     * - 普通：攻高血少防低 → 快 but 每击疼
     * - 精英：血 ×2、攻反而略低 → 拉长战斗，不是「每击更疼」
     * - BOSS：血 ≈ 玩家血、防 = 玩家防、攻低 → 15+ 刀的消耗战，带药/装备才稳
     */
    static KIND_COEFFICIENTS = {
        normal: { hp: 0.25, atk: 1.3, def: 0.5 },
        elite: { hp: 0.5, atk: 0.9, def: 0.8 },
        boss: { hp: 0.95, atk: 0.75, def: 1.0 }
    };

    /**
     * 种族三档：enemyTypes[].tier ∈ {weak, mid, strong}；没配则按 baseAttack 在池里三等分自动归档。
     * ±10% 而不是 ±15%：tier 同时乘 hp / atk / def，伤害公式对 def 非线性 → ±15% 时 strong BOSS 损血 63~86%、
     * weak BOSS 只 30~38%，一档之差顶半个 kind。±10%：strong 普通 4~5 刀 / 24~34%，strong BOSS 17~25 刀 / 60~77%。
     */
    static RACE_TIERS = { weak: 0.9, mid: 1.0, strong: 1.1 };

    /**
     * 玩家每级固定成长（必须与 game.js checkLevelUp 的 realmBonus 表一致；Progression.test.js 风格的「两处一致」守卫在 EnemyScaling.test.js）
     */
    static REALM_LEVEL_BONUS = {
        0: { hp: 20, atk: 3, def: 2 },   // 武者
        1: { hp: 30, atk: 4, def: 3 },   // 炼气
        2: { hp: 50, atk: 6, def: 4 },   // 筑基
        3: { hp: 80, atk: 10, def: 6 },  // 金丹
        4: { hp: 120, atk: 15, def: 10 }, // 元婴
        5: { hp: 200, atk: 25, def: 15 } // 化神
    };
    static PLAYER_INITIAL = { attack: 10, defense: 5, maxHp: 100 };

    /**
     * 把总等级定位到 (realm, stage)。规则与 game.js calculateTotalLevel 的逆向一致：
     * 各境界各阶段 levelCap 依次累加，总等级落在哪一段就是哪。
     * @param {number} total 总等级（≥ 1）
     * @param {Array} realmConfig metadata.realmConfig
     * @returns {{ realm: number, stage: number, level: number }}
     */
    static locate(total, realmConfig) {
        let acc = 0;
        for (let r = 0; r < (realmConfig || []).length; r++) {
            const stages = realmConfig[r].stages || [];
            for (let s = 0; s < stages.length; s++) {
                const cap = stages[s].levelCap || 1;
                if (total <= acc + cap) return { realm: r, stage: s + 1, level: total - acc };
                acc += cap;
            }
        }
        const lastRealm = (realmConfig || []).length - 1;
        const lastStages = realmConfig[lastRealm]?.stages || [];
        return { realm: Math.max(0, lastRealm), stage: lastStages.length, level: lastStages.at(-1)?.levelCap || 1 };
    }

    /**
     * 「同级裸装标准玩家」的攻/防/血：复刻 game.js 的两条规则——
     *  1. 每级 + REALM_LEVEL_BONUS[realm]（checkLevelUp）
     *  2. 境界 bonus 累计：前面境界的最后 stage + 本境界前面 stage + 当前 stage（calculateRealmBonus）
     * 注意第 2 条：T=1（武者一第 1 级）已经吃到武者一 stage bonus；和玩家初始 10/5/100 不同。
     * 但初始角色（T=1）真实属性是 10/5/100 + realmConfig[0].stages[0].bonus —— 见 game.js initializeNewPlayer。
     * 这里按真实规则算，T=1 的断言在测试里单独写。
     * @param {number} total 总等级
     * @param {Array} realmConfig
     * @returns {{ attack: number, defense: number, maxHp: number }}
     */
    static standardPlayerStats(total, realmConfig) {
        const T = Math.max(1, Math.floor(Number(total) || 1));
        const init = EnemyScaling.PLAYER_INITIAL;
        let atk = init.attack, def = init.defense, hp = init.maxHp;
        if (!realmConfig || !realmConfig.length) {
            // 无配置：只按武者每级成长
            const b = EnemyScaling.REALM_LEVEL_BONUS[0];
            return { attack: atk + (T - 1) * b.atk, defense: def + (T - 1) * b.def, maxHp: hp + (T - 1) * b.hp };
        }
        const { realm, stage } = EnemyScaling.locate(T, realmConfig);
        // 升级次数 = (T − 1) − 已突破次数。每次阶段突破 currentLevel 归 1 但不加属性，
        // 所以「走过 N 个阶段」就少 N−1 次升级。各境界的升级次数按它包含的阶段数分段算。
        let realmStart = 1;      // 该境界第 1 级对应的总等级
        for (let r = 0; r <= realm; r++) {
            const stages = realmConfig[r].stages;
            const realmCap = stages.reduce((a, s) => a + (s.levelCap || 0), 0);
            const reached = Math.min(T - realmStart + 1, realmCap);            // 在该境界内到达的第几级（1 起）
            const stagesHere = r === realm ? stage : stages.length;
            const spent = (reached - 1) - (stagesHere - 1);                     // 升级次数 = 级数 − 1 − 突破次数
            const b = EnemyScaling.REALM_LEVEL_BONUS[r] || EnemyScaling.REALM_LEVEL_BONUS[0];
            atk += spent * b.atk; def += spent * b.def; hp += spent * b.hp;
            realmStart += realmCap;
        }
        // 境界 / 阶段 bonus 累计（calculateRealmBonus 的规则）
        for (let i = 0; i < realm; i++) {
            const b = realmConfig[i].stages.at(-1).bonus || {};
            atk += b.attack || 0; def += b.defense || 0; hp += b.hp || 0;
        }
        const stages = realmConfig[realm].stages;
        for (let s = 0; s < stage; s++) {
            const b = stages[s].bonus || {};
            atk += b.attack || 0; def += b.defense || 0; hp += b.hp || 0;
        }
        return { attack: atk, defense: def, maxHp: hp };
    }

    /**
     * 装备攻 / 防 / 血的成长倍率（2026-12-20 平衡重构 §3.3）：
     *   1 + (standardPlayerStats(T)[维] / 初始[维] − 1) × EQUIP_GROWTH_SHARE
     * 跟玩家曲线同比 → 装备占裸身的比例全程恒定；T ≤ 1 → 1（= 旧公式 level 1 数值，迁移和 newbie 装备的锚点）。
     * 单调递增（SaveMigration 用二分反推老装备的等价 T）。realmConfig 不完整 → 1。
     * @param {number} itemLevel
     * @param {'attack'|'defense'|'hp'} stat
     * @param {Array} [realmConfig]
     * @returns {number}
     */
    static equipmentGrowth(itemLevel, stat, realmConfig) {
        const T = Math.floor(Number(itemLevel));
        if (!(T > 1)) return 1;
        if (!Array.isArray(realmConfig) || !realmConfig.length || !realmConfig[0]?.stages) return 1;
        const key = stat === 'hp' ? 'maxHp' : stat;
        const grown = EnemyScaling.standardPlayerStats(T, realmConfig)[key];
        const initial = EnemyScaling.PLAYER_INITIAL[key];
        if (!(grown > 0 && initial > 0)) return 1;
        return 1 + (grown / initial - 1) * EnemyScaling.EQUIP_GROWTH_SHARE;
    }

    /** 装备成长跟玩家曲线的占比系数（0.08 的来源见 equipment.js growthMultiplier 注释 / balance-redesign §3.3） */
    static EQUIP_GROWTH_SHARE = 0.08;

    /**
     * 种族档：配置 tier 优先；否则按 baseAttack 在【参考池】里的分位（p33 / p67）。
     *
     * 参考池 = 当前地图的种族列表（mapEnemyMapping[mapType]），不是全部 enemyTypes：
     * baseAttack 本质是「地图进度」的编码（山峰 7~18、天界 34~67），全局分位会让前期图全是 weak、后期图全是 strong，
     * 等于把章节 level 区间已经承担的难度差再叠一层。地图内分位才是「这张图里谁相对强」。
     * 没给池时退化为 [enemyType] 自身（→ mid）。
     * @param {Object} enemyType
     * @param {Object[]} [pool]  当前地图的种族列表（用于分位）
     * @returns {number} 0.85 / 1.0 / 1.15
     */
    static raceTier(enemyType, pool) {
        const t = EnemyScaling.RACE_TIERS[enemyType?.tier];
        if (t !== undefined) return t;
        const list = [...new Set((pool || [enemyType]).filter(e => Number.isFinite(e?.baseAttack)).map(e => e.baseAttack))].sort((a, b) => a - b);
        if (list.length < 2) return 1;
        const atk = Number.isFinite(enemyType?.baseAttack) ? enemyType.baseAttack : list[Math.floor(list.length / 2)];
        const idx = list.filter(v => v < atk).length;   // 严格小于 → 同值同档
        // 三等分：前 1/3 weak、中 1/3 mid、后 1/3 strong。用整数比较避免 2/3 < 0.67 这类浮点边界
        const n = list.length;
        if (idx * 3 < n) return EnemyScaling.RACE_TIERS.weak;
        if (idx * 3 < n * 2) return EnemyScaling.RACE_TIERS.mid;
        return EnemyScaling.RACE_TIERS.strong;
    }

    /**
     * 找某个种族所属的地图种族池（给它分位用）。主线 BOSS 没有地图上下文时用：按名字在 mapEnemyMapping 里找包含它的那张图。
     * 多张图都含它（如「石巨人」在峡谷）→ 取第一张。找不到 → [enemyType] 自身（→ mid）。
     * @param {Object} enemyType
     * @param {Object<string,string[]>} mapEnemyMapping  metadata.mapEnemyMapping
     * @param {Object[]} enemyTypes
     * @returns {Object[]}
     */
    static poolFor(enemyType, mapEnemyMapping, enemyTypes) {
        const name = enemyType?.name;
        for (const names of Object.values(mapEnemyMapping || {})) {
            if (Array.isArray(names) && names.includes(name)) {
                return names.map(n => (enemyTypes || []).find(e => e.name === n)).filter(Boolean);
            }
        }
        return [enemyType];
    }

    /**
     * 怪物最终属性。
     * speed / luck 不再随等级涨（旧的 +20%/级 让高级怪闪避堆到上限；speed 影响闪避 dodgeRate=(speed−10)×0.0025）。
     * 保留种族 baseSpeed 的差异（快怪还是快），luck 固定 1。
     * @param {Object} enemyType   metadata.enemyTypes 的一行
     * @param {number} level       怪等级（= 总等级口径）
     * @param {'normal'|'elite'|'boss'} kind
     * @param {Object[]} [pool]    当前地图的种族列表（raceTier 分位用）；不传 → mid
     * @param {Array} [realmConfig]
     * @returns {{ hp: number, attack: number, defense: number, speed: number, luck: number, tier: number }}
     */
    static scaleEnemy(enemyType, level, kind, pool, realmConfig) {
        const k = EnemyScaling.KIND_COEFFICIENTS[kind] || EnemyScaling.KIND_COEFFICIENTS.normal;
        const tier = EnemyScaling.raceTier(enemyType, pool);
        const P = EnemyScaling.standardPlayerStats(level, realmConfig);
        return {
            hp: Math.max(1, Math.floor(P.maxHp * k.hp * tier)),
            attack: Math.max(1, Math.floor(P.attack * k.atk * tier)),
            defense: Math.max(1, Math.floor(P.defense * k.def * tier)),
            speed: Math.max(1, Math.floor(Number(enemyType?.baseSpeed) || 5)),
            luck: 1,
            tier
        };
    }
}

if (typeof window !== 'undefined') window.EnemyScaling = EnemyScaling;
