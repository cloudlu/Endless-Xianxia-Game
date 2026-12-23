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

    // ==================== 输出优势归一化（2026-12-23 领先型 VIP 平衡，balance-redesign §8）====================

    /**
     * 归一化参数（由 .oc-tmp/final-calib.mjs 全矩阵标定；想再收紧只动这几个数）：
     * - ALPHA 0.6：玩家输出优势吸收 60% 进怪，留 40% 给玩家当领先感（0.35 更宽松 / 1.0 全吸收，矩阵都跑过）
     * - ATK_EXP 0.15：怪攻按 f^0.15 温和抬升（§9 二轮从 0.4 降）——损血通道放缓后，墙位才能由「玩家的投入」
     *   决定（0.4 时攻抬升把所有人压在同一批墙，VIP 多投入体现不到「走得更远」上，矩阵验证过）
     * - F_CAP 4.5：whale 上限档（D≈8）也不把怪推到打不动的程度；F_FLOOR 0.25：打不过的怪「软」下来而不是免疫
     * - DEPTH_TAX 0.15 / TAX_CAP 2.5（§9.1）：越级深度税——ratio = 怪级标准面板 ÷ 玩家级标准面板
     *   （用属性比例不用等级差：本作前期线性 +100 级=×2.2、化神 +100 级只=×1.06，固定级差在海滩是真墙、
     *   在天境不存在）。g = 1 + DEPTH_TAX×max(0, ratio−1)，只乘 hp；同级 ratio=1 → g=1 恒等。
     */
    static NORMALIZE = { ALPHA: 0.6, ATK_EXP: 0.15, F_CAP: 4.5, F_FLOOR: 0.25, DEPTH_TAX: 0.15, TAX_CAP: 2.5 };

    /**
     * 标准玩家的暴击参照（见 effectiveCriticalRate 之前的原始口径：5% 基础，无装备 / VIP / 幸运加成）。
     * 参照系刻意不含技能：技能是玩家操作收益，世界不补偿（否则放不放技能刀数一样）。
     */
    static REFERENCE_CRIT = 0.05;

    /**
     * 玩家输出画像（归一化的输入）：普攻期望输出所需的最小集合。
     * critRate 用面板值（normalizeByPower 内部走 effectiveCriticalRate 平滑，和战斗结算一致）；
     * critDamage 用「额外暴伤 %」（CombatEngine.rollCritDamage 同口径：1.5 + critDamage/100）；
     * petAttack / petCritRate / petCritMult：出战宠物每回合额外出手（打半防）。没有宠物传 null。
     * level：玩家总等级（§9 起必需——参照系和深度税都锚它；缺省按怪等级=玩家等级处理）。
     * @typedef {{ attack: number, defense: number, level?: number, critRate?: number, critDamage?: number,
     *             petAttack?: number|null, petCritRate?: number, petCritMult?: number }} PlayerPowerProfile
     */

    /**
     * 玩家普攻期望输出（不含技能，与模拟器同一口径）：
     * 伤害公式 × 暴击期望 + 宠物每回合输出（打半防，CombatEngine.calculatePetAttack 的防御口径）。
     * 暴击率走 effectiveCriticalRate 平滑（>50% 部分折半）——分子分母必须同一套结算规则。
     * @param {PlayerPowerProfile} player
     * @param {{ defense: number }} enemy  参照怪（用未缩放的 scaled 怪：D 是「对同一只怪的输出比」）
     * @param {Function} damageFn  CombatEngine.damage（注入，避免加载顺序依赖）
     * @param {Function} effCritFn CombatEngine.effectiveCriticalRate（注入）
     * @returns {number}
     */
    static playerBasicOutput(player, enemy, damageFn, effCritFn) {
        const crit = Math.max(0, Math.min(1, Number(player.critRate) || 0));
        const mult = 1.5 + (Number(player.critDamage) || 0) / 100;
        let out = damageFn(player.attack, enemy.defense) * (1 - effCritFn(crit) + effCritFn(crit) * mult);
        if (Number(player.petAttack) > 0) {
            const pc = Math.max(0, Math.min(1, Number(player.petCritRate) || 0));
            const pm = Number(player.petCritMult) || 1.5;
            out += damageFn(player.petAttack, enemy.defense * 0.5) * (1 - effCritFn(pc) + effCritFn(pc) * pm);
        }
        return out;
    }

    /**
     * 输出优势归一化 + 越级深度税（§9 二轮定案）：
     *   D = 玩家普攻期望输出 ÷ 【玩家等级】标准玩家普攻期望输出（同一只未缩放怪做参照；同级时与旧「怪等级」参照恒等）
     *   f = clamp(1 + α×(D−1), F_FLOOR, F_CAP)
     *   ratio = 怪等级标准面板 ÷ 玩家等级标准面板；g = 1 + DEPTH_TAX×max(0, ratio−1)，封顶 TAX_CAP
     *   怪 hp × f × g；atk × f^ATK_EXP；def 不动。
     *
     * 设计原则（用户定案）：VIP = 打得更快 + 走得更远，但钱买不到等级——
     *   优势（f）只吸收「你 vs 你同级标准玩家」的差距；越级深度（g）按属性比例收税，人人要扛，
     *   投入越多墙越往后挪（裸装 +0.5 章 / VIP12 +1.5~2 章，§9.2 实测表），不固定卡死。
     * 裸装同级玩家 D≈1、ratio=1 → f=g=1 → 战斗与旧版完全一致。
     * 防御不乘：伤害公式对 def 非线性，再乘会把高 f 段伤害压到 1 点（标定矩阵里验证过）。
     *
     * @param {Object} scaled           scaleEnemy(...) 的结果（会被浅拷贝，不改入参）
     * @param {number} level            怪等级
     * @param {PlayerPowerProfile} player  玩家输出画像（§9 起需带 level=玩家总等级；缺失时按怪等级=玩家等级处理）
     * @param {Object} deps             { damage(atk, def), effectiveCriticalRate(rate) }（CombatEngine 注入）
     * @param {Array} [realmConfig]     metadata.realmConfig（标准玩家参照）
     * @returns {Object} 新的怪属性对象（含 f / g / D / ratio 诊断字段）
     */
    static normalizeByPower(scaled, level, player, deps, realmConfig) {
        if (!scaled || !deps || typeof deps.damage !== 'function') return scaled;
        // 玩家画像缺失（测试桩 / 提前调用）→ 当裸装同级玩家：D=1、ratio=1，怪不变。归一化是增强，不是依赖。
        if (!player || !(Number(player.attack) > 0)) return scaled;
        const effCrit = typeof deps.effectiveCriticalRate === 'function'
            ? deps.effectiveCriticalRate
            : (r => r);
        const N = EnemyScaling.NORMALIZE;
        const playerLevel = Math.max(1, Number(player.level) > 0 ? Number(player.level) : level);
        const stdAtPlayer = EnemyScaling.standardPlayerStats(playerLevel, realmConfig);
        const refEnemy = { defense: scaled.defense };          // 未缩放参照 = 同一只怪（def 相同 → 比的是「对同一只怪的输出」）
        const stdOut = EnemyScaling.playerBasicOutput(
            { attack: stdAtPlayer.attack, critRate: EnemyScaling.REFERENCE_CRIT, critDamage: 0 },
            refEnemy, deps.damage, effCrit
        );
        const playerOut = EnemyScaling.playerBasicOutput(player, refEnemy, deps.damage, effCrit);
        const D = stdOut > 0 ? playerOut / stdOut : 1;
        const f = Math.max(N.F_FLOOR, Math.min(N.F_CAP, 1 + N.ALPHA * (D - 1)));
        // 深度税：怪比玩家深多少（按属性比例），只压血——刀数随深度上涨，损血由 f^ATK_EXP 温和承担
        const stdAtEnemy = (level === playerLevel) ? stdAtPlayer : EnemyScaling.standardPlayerStats(level, realmConfig);
        const ratio = stdAtPlayer.attack > 0 ? stdAtEnemy.attack / stdAtPlayer.attack : 1;
        const g = level > playerLevel
            ? Math.min(N.TAX_CAP, 1 + N.DEPTH_TAX * Math.max(0, ratio - 1))
            : 1;                                            // 打低于自己等级的怪不退税（回低级图轻松是应得的）
        return {
            ...scaled,
            hp: Math.max(1, Math.floor(scaled.hp * f * g)),
            attack: Math.max(1, Math.floor(scaled.attack * Math.pow(f, N.ATK_EXP))),
            defense: scaled.defense,
            f: Math.round(f * 100) / 100,
            g: Math.round(g * 100) / 100,
            D: Math.round(D * 100) / 100,
            ratio: Math.round(ratio * 100) / 100
        };
    }

    /**
     * 浏览器便捷入口：deps 从 window.CombatEngine 取（index.html 加载顺序保证战斗可用时它已存在；
     * 测试沙箱 / 提前调用没有 CombatEngine → 原样返回 scaled，怪不变——归一化是增强，不是依赖）。
     * player 传 null / 缺 attack 同样按裸装玩家处理（见 normalizeByPower）。
     * @param {Object} scaled        scaleEnemy(...) 的结果
     * @param {number} level         怪等级
     * @param {PlayerPowerProfile|null} player  玩家输出画像（game.getPlayerPowerProfile()）
     * @param {Array} [realmConfig]
     * @returns {Object} 归一化后的怪属性（或原 scaled）
     */
    static normalizeByPowerDefault(scaled, level, player, realmConfig) {
        const CE = (typeof window !== 'undefined') ? window.CombatEngine : null;
        if (!CE || typeof CE.damage !== 'function') return scaled;
        return EnemyScaling.normalizeByPower(scaled, level, player, {
            damage: CE.damage.bind(CE),
            effectiveCriticalRate: CE.effectiveCriticalRate
        }, realmConfig);
    }
}

if (typeof window !== 'undefined') window.EnemyScaling = EnemyScaling;
