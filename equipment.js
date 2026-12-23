// 装备系统模块
//
// 随机源：本文件所有随机（掉落判定 / 模板与品质抽取 / 属性洗牌 / 名字后缀 / id / 刷新浮动）都走 CombatEngine.rand()，
// 与战斗判定共用同一个可注入的随机源（tests 用种子化 PRNG 复现掉落）。equipment.js 在 index.html 里先于
// src/combat/CombatEngine.js 加载，但这些引用都在方法体内、运行时才解析，不受加载顺序影响。
class EquipmentSystem {
    constructor(game) {
        this.game = game;
    }

    /** [0, 1) 随机数，统一入口（便于测试替换随机源） */
    rand() {
        return CombatEngine.rand();
    }

    /**
     * 均匀洗牌（Fisher–Yates），委托 CombatEngine.shuffle——项目里所有「随机挑 N 个」的唯一洗牌实现。
     * 曾用 `arr.sort(() => Math.random() - 0.5)`：有偏，实测 6 个元素时首元素落到第 0 位的频率 28.6%、第二个只有 10.9%
     * （期望各 16.7%）。装备模板第一个属性是 attack / defense，白装（statCount=1）拿到攻击 / 防御的概率比设计高出四成。
     * @param {T[]} arr
     * @returns {T[]}
     * @template T
     */
    shuffle(arr) {
        return CombatEngine.shuffle(arr);
    }

    // ==================== 装备槽位辅助方法 ====================

    // 获取槽位配置
    getSlotConfig(slot) {
        return this.game.metadata.equipmentSlotConfig?.[slot] || {
            name: slot, icon: 'fa-box', image: '', fallbackIcon: 'fa-box', order: 99
        };
    }

    // 获取所有槽位类型（按order排序）
    getAllSlotTypes() {
        const config = this.game.metadata.equipmentSlotConfig || {};
        return Object.keys(config).sort((a, b) => config[a].order - config[b].order);
    }

    // 判断是否为装备类型
    isEquipmentType(type) {
        return type in (this.game.metadata.equipmentSlotConfig || {});
    }

    /**
     * 槽位图标（按装备境界取分境界变体图，缺图回退单图）。
     *
     * 背景（2026-12-23，用户：「装备图片只有一套，不同境界之间没有任何进阶感」）：
     * 角色立绘按境界进阶（`male-1..5`）、灵宠按进化阶段出图（`pet-{id}-{1..3}`），
     * 唯独装备 8 个槽位白装到彩装、武者到化神全用同一张 `equip-{type}-cut.webp`。
     * 方案 B：8 槽位 × 6 境界 = 48 张 `equip-{type}-{realm+1}-cut.webp`（境界序号 1 起，和灵宠形态序号同款约定），
     * 分批出图 —— 渐进可用：某张 404 时调用方的 onerror 回退 `config.image` 单图，不影响线上。
     *
     * 解析顺序：`config.imagesByRealm[realm]` → `config.image` → ''。
     * 境界推导和 getRealmBadge 同款：`item.realm`（0~5，2026-12-20 起掉落时写入）优先，
     * 老存档回退 `item.level - 1`；解析不出 → 单图兜底。
     * @param {string} slot 槽位 type（weapon / armor / …）
     * @param {Object|null} item 已装备 / 背包里的装备对象（null / 消耗品 → 单图兜底）
     * @returns {string} 图片 URL（可能为 ''）
     */
    getSlotImage(slot, item) {
        const config = this.getSlotConfig(slot);
        const base = config.image || '';
        const variants = Array.isArray(config.imagesByRealm) ? config.imagesByRealm : null;
        if (!variants) return base;
        const badge = this.getRealmBadge(item);
        if (!badge) return base;
        const variant = variants[badge.idx];
        return variant || base;
    }

    // 获取品质索引 (0=白, 1=蓝, 2=紫, 3=金, 4=彩)
    getRarityIndex(rarity) {
        return EquipmentSystem.RARITY_ORDER.indexOf(rarity);
    }

    /** 品质顺序（合成「下一品质」/ 索引共用一份；以前 equipment.js / game.js::getNextRarity 各写一份） */
    static RARITY_ORDER = ['white', 'blue', 'purple', 'gold', 'rainbow'];

    /**
     * 品质扩展表的无 metadata 缺省兜底（E8）：运行时以 game.metadata.equipmentRarities 为准，
     * 这里只在独立脚本 / 旧测试 fixture 缺少新字段时使用；tests/equipment/equipment.test.js E8 契约锁定两边一致。
     */
    static DISASSEMBLE_RETURNS = {
        white: { spiritStones: 5, iron: 15 },
        blue: { spiritStones: 12, iron: 30 },
        purple: { spiritStones: 20, iron: 50 },
        gold: { spiritStones: 30, iron: 75 },
        rainbow: { spiritStones: 50, iron: 110 }
    };

    static REFRESH_COST_MULTIPLIERS = {
        white: 1.0,
        blue: 1.5,
        purple: 2.0,
        gold: 2.8,
        rainbow: 4.0
    };

    /**
     * 合成成功率（百分数）—— 预览（updateCraftSuccessRate）和结算（performCraft）**唯一**来源，以前两处各写一份 switch。
     *
     * 两个维度（2026-12-21，用户：「概率根据品质调整，低等级容易些，高等级难些」→「不同玩家阶段的装备也需要递减成功率，金丹应该比武者装备难很多」）：
     *
     * 1. 境界（`level` = 装备境界档 1 武者 … 6 化神，合成校验「等级一致」用的就是它）：每高一个境界乘一个衰减系数。
     * 2. 品质（武者期基准）：白 100 / 蓝 100 / 紫 90 / 金 40。
     *    - 白 / 蓝 **武者期必成**：武者期玩家停留最久（用户），新手合白装失败只有挫败感、没有平衡价值。
     *    - 白 / 蓝 / 紫是过渡品质，境界衰减 ×0.88（化神 = 武者的 53%）。
     *    - **金 → 彩单独陡降：基准 40 × 0.75^档**（武者 40 → 炼气 30 → 筑基 22 → 金丹 16 → 元婴 12 → 化神 9）。
     *      模拟（.oc-tmp/rainbow-sim.mjs，20,000 次）金 → 彩 70×0.88 时全套彩装：武者 1.3h、金丹 1.7h、化神 1.9h——
     *      化神只占 42h 境界的 5%，递减几乎没效果。40×0.75：武者 2.2h、金丹 4.1h（境界的 20%）、化神 5.2h（12%）——
     *      金丹是武者的 1.9 倍。只动金 → 彩，是因为掉率表里金装直接掉 9~14%，合成前三跳在武者期必成，
     *      真正卡彩装产出的只有最后一跳（合成是彩装主要来源，彩装直接掉率 0.2~1.5%）。
     *    - 「表面成功率」≠「真实产出」：合成失败**不是全损**，而是 3 件材料换回 1 件原品质——返出来的能继续合。
     *      真实有效产出 = p / (1 − (1−p)/3)：武者金 40% → 50% 彩/3 金；金丹 16% → 22%；化神 9% → 13%（旧 60% 实际是 69%）。
     *      这也是为什么光调成功率最多把化神全套拉到 6h（约境界的 14%）——是公式上限，不是参数没调够。
     *
     * 合成石 `CRAFT_FUSION_STONE_BONUS` = +20 固定（用户定不动），在境界倍率之后再加、封顶 100。
     * `rainbow` 不在表里：彩装是最高品质，`performCraft` 在算成功率之前就拦「无法继续合成」——
     *   以前 switch 里的 `case 'rainbow': 30` 是死代码，顺手删。
     *
     * @param {string} rarity 材料品质
     * @param {number} [level=1] 装备境界档（item.level，1–6）
     * @returns {number} 0~100（向下取整）
     */
    static craftSuccessRate(rarity, level = 1, rarities) {
        const info = Array.isArray(rarities) ? rarities.find(r => r.name === rarity) : null;
        const cfg = info?.craftSuccess ?? EquipmentSystem.CRAFT_RATES[rarity];
        const lvl = Math.min(6, Math.max(1, Math.floor(Number(level) || 1)));
        const { base, decay } = cfg ?? { base: 70, decay: EquipmentSystem.CRAFT_REALM_DECAY };
        return Math.floor(base * Math.pow(decay, lvl - 1));
    }

    /** 实例入口：优先读 metadata.equipmentRarities[].craftSuccess（E8 单一来源），缺省回退静态表（无 metadata 的独立脚本 / 单测） */
    craftSuccessRate(rarity, level = 1) {
        return EquipmentSystem.craftSuccessRate(rarity, level, this.game?.metadata?.equipmentRarities);
    }

    /** 取品质配置（metadata.equipmentRarities 里按 name 查；不存在 → undefined） */
    getRarityInfo(rarity) {
        const table = this.game?.metadata?.equipmentRarities;
        return Array.isArray(table) ? table.find(r => r.name === rarity) : undefined;
    }

    /** 下一品质：优先 metadata.craftNext；缺字段回退共享 RARITY_ORDER（未知品质保持历史行为 → 首位） */
    getNextRarity(rarity) {
        const info = this.getRarityInfo(rarity);
        if (info && Object.prototype.hasOwnProperty.call(info, 'craftNext')) {
            return info.craftNext || rarity;
        }
        const order = EquipmentSystem.RARITY_ORDER;
        const currentIndex = order.indexOf(rarity);
        return order[Math.min(currentIndex + 1, order.length - 1)];
    }

    /**
     * 合成前置校验（纯只读）：3 件 / 同类型同等级同品质 / 非彩装。
     * previewCraft（预览）和 craft（结算）共用，DOM 层只负责收集物品和渲染。
     * @returns {{ ok: boolean, reason: string|null, message?: string, title?: string,
     *   type?: string, level?: number, rarity?: string, itemLevel?: number }}
     */
    validateCraft(items) {
        if (!Array.isArray(items) || items.length !== 3) {
            return { ok: false, reason: 'need_three', message: '需要3个装备才能合成！' };
        }
        const firstItem = items[0];
        const firstType = firstItem.equipmentType || firstItem.type;
        const firstLevel = firstItem.level || 1;
        const firstRarity = firstItem.rarity || 'white';
        const mismatchDetails = [];
        let mismatchReason = '';
        for (const item of items) {
            const itemType = item.equipmentType || item.type;
            const itemLevel = item.level || 1;
            const itemRarity = item.rarity || 'white';
            if (itemType !== firstType) {
                mismatchDetails.push(`${item.name}: 类型(${itemType})`);
                if (!mismatchReason) mismatchReason = `类型不匹配: ${firstItem.name}(${firstType}) vs ${item.name}(${itemType})`;
            }
            if (itemLevel !== firstLevel) {
                mismatchDetails.push(`${item.name}: 等级(${itemLevel})`);
                if (!mismatchReason) mismatchReason = `等级不匹配: ${firstItem.name}(Lv.${firstLevel}) vs ${item.name}(Lv.${itemLevel})`;
            }
            if (itemRarity !== firstRarity) {
                mismatchDetails.push(`${item.name}: 品质(${itemRarity})`);
                if (!mismatchReason) mismatchReason = `品质不匹配: ${firstItem.name}(${firstRarity}) vs ${item.name}(${itemRarity})`;
            }
        }
        if (mismatchReason) {
            return { ok: false, reason: 'mismatch', message: mismatchReason, title: mismatchDetails.join('\n'), details: mismatchDetails };
        }
        if (firstRarity === 'rainbow') {
            return { ok: false, reason: 'rainbow', message: '彩色装备已经是最高品质，无法继续合成！' };
        }
        const craftItemLevel = Math.max(0, ...items.map(it => Number(it.itemLevel) || 0)) || undefined;
        return { ok: true, reason: null, type: firstType, level: firstLevel, rarity: firstRarity, itemLevel: craftItemLevel };
    }

    /** 合成预览（只读，不扣物品 / 石头、不掷骰）：返回 baseRate / bonusRate / rate 与校验结果 */
    previewCraft(items, { useFusionStone = false } = {}) {
        const v = this.validateCraft(items);
        if (!v.ok) return { ...v, baseRate: 0, bonusRate: 0, rate: 0 };
        const baseRate = this.craftSuccessRate(v.rarity, v.level);
        const fusionStones = this.game?.persistentState?.player?.consumables?.fusion_stone || 0;
        const bonusRate = useFusionStone && fusionStones > 0 ? EquipmentSystem.CRAFT_FUSION_STONE_BONUS : 0;
        const rate = Math.min(baseRate + bonusRate, 100);
        return { ok: true, reason: null, baseRate, bonusRate, rate };
    }

    /**
     * 合成结算（纯逻辑，TODO E5）：校验 → 移除 3 件材料 → 消耗合成石（如勾选且有库存）→ 掷骰
     * → 成功得下一品质 1 件（记录图鉴）/ 失败返还原品质 1 件。
     *
     * @param {Object[]} items 3 件材料（背包里的对象）
     * @param {{ useFusionStone?: boolean }} [opts]
     * @returns {{ ok: boolean, result: { success: boolean, equipment: Object }|null, rate: number,
     *   reason: string|null, message?: string, usedFusionStone?: boolean, baseRate?: number, bonusRate?: number }}
     */
    craft(items, { useFusionStone = false } = {}) {
        const v = this.validateCraft(items);
        if (!v.ok) {
            return { ok: false, result: null, rate: 0, reason: v.reason, message: v.message, usedFusionStone: false };
        }
        const player = this.game.persistentState.player;
        if (!Array.isArray(player.inventory)) player.inventory = [];
        const inventory = player.inventory;
        const { baseRate, bonusRate, rate } = this.previewCraft(items, { useFusionStone });
        const usedFusionStone = bonusRate > 0;

        for (const item of items) {
            const idx = inventory.indexOf(item);
            if (idx > -1) inventory.splice(idx, 1);
        }
        if (usedFusionStone) {
            player.consumables.fusion_stone -= 1;
        }

        // 先按下一品质生成（保持原 performCraft 的随机序列），再掷骰；失败返还一件原品质
        const nextRarity = this.getNextRarity(v.rarity);
        const nextEquipment = this.generateEquipment(v.type, v.level, nextRarity, v.itemLevel);
        const success = this.rand() * 100 < rate;
        const equipment = success
            ? nextEquipment
            : this.generateEquipment(v.type, v.level, v.rarity, v.itemLevel);
        inventory.push(equipment);
        if (success && this.game.collectionSystem) {
            this.game.collectionSystem.recordEquipment(equipment);
        }
        return {
            ok: true,
            result: { success, equipment },
            rate,
            baseRate,
            bonusRate,
            usedFusionStone,
            reason: null,
            message: null,
        };
    }

    /** 各品质合成成功率的武者期基准 + 每高一档的乘数（金 → 彩单独陡降，见 craftSuccessRate 注释）。
     *  键带引号：rarityColorContract 测试按「首个白装对象」定位 getEquipmentColor 块，这里不能被误匹配 */
    static CRAFT_RATES = {
        'white': { base: 100, decay: 0.88 },
        'blue': { base: 100, decay: 0.88 },
        'purple': { base: 90, decay: 0.88 },
        'gold': { base: 40, decay: 0.75 },
    };

    /** 兜底 / 白蓝紫用的境界衰减系数 */
    static CRAFT_REALM_DECAY = 0.88;

    /** 合成石加成（百分数，固定 +20；预览 / 结算共用） */
    static CRAFT_FUSION_STONE_BONUS = 20;

    /** 百分比类属性：按 pctMultiplier × pctFactor 算，不随 level 线性放大 */
    static PERCENTAGE_STATS = ['criticalRate', 'dodgeRate', 'tenacity', 'accuracy', 'moveSpeed', 'energyRegen', 'critDamage'];

    /** 精炼全局上限（2026-12-23 起精炼绑槽位、100 级颗粒度；+1%/级） */
    static REFINE_MAX_LEVEL = 120;

    /** 各境界装备的精炼上限（按 item.realm 索引 0~5）：20/40/60/80/100/120。
     *  cap 只锁「继续精炼」，已达到的加成全额生效、换低境界装备不缩水 */
    static REFINE_CAPS_BY_REALM = [20, 40, 60, 80, 100, 120];

    /**
     * 精炼加成 —— **唯一**公式入口（calculateEquipmentEffects / updateRefineEquipmentStats / game.calculateEquipmentCombatPower 三处都调它）。
     *
     * 2026-12-21 之前三处各写一份，百分比属性已经不一致：
     *   - calculateEquipmentEffects（真正进战斗）：`0.005 × N`，固定 +0.5%/级、不看基数
     *   - updateRefineEquipmentStats（精炼面板显示） / calculateEquipmentCombatPower（自动装备比较）：`base × N × 0.1`
     *   真实存档（亮亮，16 件 +10）：暴击 0.1 的彩装面板显示 +10%、自动装备按 +10% 判「值得换」、实战只 +5%。
     *   UI 承诺的是「基础属性 +10%/级」（index.html 精炼区提示），这里按承诺统一：每级 +基础值 × 10%。
     *
     * `critDamage` 是「暴击伤害加成值」（CombatEngine.rollCritDamage：每 100 点 +1 倍），生成时和百分比属性同一尺度
     * （base × pctMultiplier × pctFactor），所以精炼也按比例放大；显示时不带 %（见 formatRefineBonus）。
     *
     * @param {string} stat
     * @param {number} baseValue 该属性在装备上的基础值
     * @param {number} refineLevel 槽位精炼等级（≤0 → 0；0~120，2026-12-23 起精炼绑槽位不绑装备）
     * @returns {number} 加成量（和 baseValue 同尺度）
     */
    static refineBonus(stat, baseValue, refineLevel) {
        const n = Math.max(0, Math.floor(Number(refineLevel) || 0));
        if (n === 0) return 0;
        const base = Number(baseValue) || 0;
        if (EquipmentSystem.PERCENTAGE_STATS.includes(stat)) {
            // 百分比属性：纯比例加成，不做保底（保底 1 会把 5% 暴击一下子推到 105%）
            return base * n * 0.01;
        }
        // 整数属性：+1%/级；保底每 10 级 +1（2026-12-23 100 级颗粒度：新等级 M=10×旧等级 N 时与旧
        // 「+10%/级、保底每级 +1」曲线严格等价——floor(M/10)=N、floor(base×M×0.01)=floor(base×N×0.1)）
        return Math.max(Math.floor(n / 10), Math.floor(base * n * 0.01));
    }

    /** 精炼加成的显示文案：比率类属性带 %（1 位小数），critDamage / 整数属性不带 */
    static formatRefineBonus(stat, bonus) {
        if (!EquipmentSystem.isRatioStat(stat)) return String(Math.floor(bonus));
        return `${(bonus * 100).toFixed(1)}%`;
    }

    /** 显示 / 结算时按「比率」对待的属性：PERCENTAGE_STATS 里去掉 critDamage ——
     *  critDamage 和它们同一尺度生成（小数），但语义是「暴击伤害加成值」（每 100 点 +1 倍），不带 % */
    static isRatioStat(stat) {
        return EquipmentSystem.PERCENTAGE_STATS.includes(stat) && stat !== 'critDamage';
    }

    /** 属性中文名（精炼面板 / tooltip / 刷新对比卡共用一份；以前三处各手抄一个字典） */
    static STAT_NAMES = {
        attack: '攻击',
        defense: '防御',
        hp: '生命',
        maxEnergy: '灵力上限',
        luck: '幸运',
        speed: '速度',
        criticalRate: '暴击率',
        dodgeRate: '闪避率',
        tenacity: '韧性',
        accuracy: '命中率',
        moveSpeed: '移动速度',
        energyRegen: '灵力回复',
        critDamage: '暴击伤害'
    };

    /** 属性显示文案（不带正负号）：比率类 1 位小数 %，其余整数 */
    static formatStatValue(stat, value) {
        if (EquipmentSystem.isRatioStat(stat)) {
            return `${(value * 100).toFixed(1)}%`;
        }
        return String(Math.floor(value));
    }

    /**
     * 按模板算一组属性的最终值 —— generateEquipment（掉落生成）和 previewRefreshStats（刷新）的**唯一**公式入口。
     *
     * 2026-12-16 之前两处各写一份，刷新那份把百分比属性也按 `base × level × rarityMultiplier` 算了：
     * 真实数据 gold 武器 level 10 暴击率生成 0.112、刷新一次变 1.60（160%），critDamage 22 → 320。
     * 现在只保留这一个实现。
     *
     * @param {{baseStats: Record<string, number>}} template
     * @param {string[]} statNames                  已选好的属性名
     * @param {number} level                        装备等级（从 1 开始）
     * @param {string} rarity                       品质名
     * @param {() => number} [varianceFn]           可选，每条属性调用一次返回 [~0.8, ~1.2) 的浮动系数（刷新用）
     * @returns {Record<string, number>}
     */
    calculateStatsFromTemplate(template, statNames, level, rarity, varianceFn, itemLevel = 1) {
        const rarityInfo = this.game.metadata.equipmentRarities.find(r => r.name === rarity);
        const rarityMultiplier = rarityInfo ? rarityInfo.multiplier : 1;
        const pctMultiplier = rarityInfo ? rarityInfo.pctMultiplier : 1;
        const realmIndex = Math.max(0, level - 1);
        const pctFactor = this.game.metadata.realmConfig?.[realmIndex]?.pctFactor || 1.0;
        const stats = {};

        for (const statName of statNames) {
            const baseValue = template.baseStats[statName];
            const variance = varianceFn ? varianceFn() : 1;

            if (EquipmentSystem.PERCENTAGE_STATS.includes(statName)) {
                // 百分比属性：base × pctMultiplier × pctFactor（不乘 level），保留 3 位小数
                stats[statName] = Math.round(baseValue * pctMultiplier * pctFactor * variance * 1000) / 1000;
            } else if (EquipmentSystem.SCALED_STATS.includes(statName)) {
                // 攻 / 防 / 血：跟玩家曲线走（2026-12-20 平衡重构 §3.3）——旧的 `× level(1~6)` 让装备在 T2010 只占裸身 0.3%
                stats[statName] = Math.max(1, Math.floor(baseValue * rarityMultiplier * EquipmentSystem.growthMultiplier(itemLevel, statName, this.game.metadata.realmConfig) * variance));
            } else {
                // 其它整数属性（speed / luck / maxEnergy）：小数值，不随等级放大（否则 luck 2 → 360）
                stats[statName] = Math.max(1, Math.floor(baseValue * rarityMultiplier * variance));
            }
        }
        return stats;
    }

    /**
     * 装备攻 / 防 / 血的成长倍率——实现在 EnemyScaling.equipmentGrowth（和 standardPlayerStats 住一起，SaveMigration 迁移也用它）。
     *
     *   growth(T, 维) = 1 + (standardPlayerStats(T)[维] / 初始[维] − 1) × EQUIP_GROWTH_SHARE
     *
     * - T = 1 → 1.0：和旧公式 `base × level(=1) × rarity` 数值完全一致（新手装备不变、老存档迁移有锚点）
     * - 占比恒定：紫武攻 / 裸身攻 从 T80 到 T2010 都是 ~10%（取整误差内），不再像旧公式那样随等级稀释
     * - 占比系数 0.08 的来源（.oc-tmp/equip-boss.mjs / equip-check.mjs，真实模板 + 真实玩家曲线 + 新伤害公式）：
     *   单件武器 白 4.0~5.6% / 紫 8.8~12.9% / 彩 18~27%；全套紫 vs 同级 BOSS 损 28~39%（裸装 56~57%）、全套彩 9~23%——
     *   「重要但非主导」。0.05 装备感知偏弱，0.1 彩装 T10 普通怪一刀秒。
     * - 其它整数属性不缩放：它们是「小数值固定加成」（luck 2 / speed 3 / maxEnergy 15），按攻的倍率放大到 T2010 没有意义
     *
     * 需要 window.EnemyScaling（index.html 里在 equipment.js 之前加载）；缺失 / realmConfig 不完整 → 1（= 旧 level 1）。
     * @param {number} itemLevel 掉落时的玩家总等级 T
     * @param {'attack'|'defense'|'hp'} stat
     * @param {Array} [realmConfig]
     * @returns {number}
     */
    static growthMultiplier(itemLevel, stat, realmConfig) {
        const ES = typeof window !== 'undefined' ? window.EnemyScaling : undefined;
        if (!ES) return 1;
        return ES.equipmentGrowth(itemLevel, stat, realmConfig);
    }

    /** 跟玩家曲线缩放的属性；其余整数属性只乘品质倍率。占比系数在 EnemyScaling.EQUIP_GROWTH_SHARE */
    static SCALED_STATS = ['attack', 'defense', 'hp'];

    // ==================== 装备掉落与生成 ====================
    
    // 生成装备掉落
    generateEquipmentDrop() {
        // 计算掉落概率（普通、精英、BOSS怪物不同掉落概率）
        let baseDropChance;
        if (this.game.transientState.enemy.isBoss) {
            baseDropChance = 1.0; // BOSS必定掉落
        } else if (this.game.transientState.enemy.isElite) {
            baseDropChance = 0.8; // 精英怪高掉落概率
        } else {
            baseDropChance = 0.5; // 普通怪物基础掉落概率
        }

        // 随机决定是否掉落
        if (this.rand() > baseDropChance) {
            return null;
        }

        // 随机选择装备类型
        const templateIndex = Math.floor(this.rand() * this.game.metadata.equipmentTemplates.length);
        const template = this.game.metadata.equipmentTemplates[templateIndex];
        const type = template.type;

        // 根据人物境界确定装备等级
        const realm = this.game.persistentState.player.realm;
        const equipmentLevel = realm.currentRealm + 1; // 境界从0开始，装备等级从1开始

        // 使用 getRandomRarity() 获取随机品质（考虑怪物类型和幸运值）
        const rarity = this.getRandomRarity();

        // 使用统一的装备生成函数（itemLevel = 玩家当前总等级：装备攻/防/血按这条曲线缩放，§3.3）
        return this.generateEquipment(type, equipmentLevel, rarity);
    }
    
    // 随机获取装备品质（考虑怪物类型和幸运值）
    getRandomRarity() {
        // 从 metadata 获取掉率配置
        const dropRatesConfig = this.game.metadata.dropRates;

        // 根据怪物类型选择对应的掉率表
        let dropRates;
        if (this.game.transientState.enemy.isBoss) {
            dropRates = dropRatesConfig.boss;
        } else if (this.game.transientState.enemy.isElite) {
            dropRates = dropRatesConfig.elite;
        } else {
            dropRates = dropRatesConfig.normal;
        }

        // 考虑幸运值影响（每点幸运值提高0.5%的高品质装备掉率）
        const luck = this.game.persistentState.player.luck || 0;
        const luckBonus = luck * 0.005;

        // 调整掉率，提高高品质装备的概率（彩色幸运加成降低）
        const adjustedRates = {
            white: Math.max(0, dropRates.white - luckBonus * 3),
            blue: Math.max(0, dropRates.blue - luckBonus * 1.5),
            purple: Math.max(0, dropRates.purple + luckBonus * 1),
            gold: Math.max(0, dropRates.gold + luckBonus * 1.5),
            rainbow: Math.max(0, dropRates.rainbow + luckBonus * 0.5)  // 幸运对彩色加成降低
        };

        // 归一化概率
        const totalProbability = Object.values(adjustedRates).reduce((sum, rate) => sum + rate, 0);
        const normalizedRates = {};
        for (const [rarity, rate] of Object.entries(adjustedRates)) {
            normalizedRates[rarity] = rate / totalProbability;
        }

        // 随机选择品质
        const rand = this.rand();
        let cumulativeProbability = 0;

        for (const [rarity, probability] of Object.entries(normalizedRates)) {
            cumulativeProbability += probability;
            if (rand <= cumulativeProbability) {
                return rarity;
            }
        }

        return "white"; // 默认白色
    }

    // 计算装备属性：统一走 calculateStatsFromTemplate（旧的 calculateEquipmentStats 是第三份手抄公式，无调用方，2026-12-20 删除）

    // 计算装备强化所需资源（2026-12-23 100 级颗粒度：每 10 级一档 = 旧档价 ÷10 平摊到档内每级，锚点等价）
    // 旧曲线（v2.1）：+0→+10 总计 478,000 灵石 / 9,060 玄铁；新曲线等价拉长到 120 级：
    // 到 +M 的总花费 = 旧曲线到 +floor(M/10) 的总花费（M 为 10 的倍数时严格相等，如武者 +20 = 旧 +2 = 2,000 灵石 / 90 玄铁）
    // 档 10、11（100~119）按旧表尾部斜率（×1.33 / ×1.25）外推：240,000 / 300,000（÷10 进新表）
    // 化神 cap 120 → 满精炼总花费 1,018,000 灵石 + 13,260 玄铁
    calculateRefineCost(refineLevel) {
        const lv = Math.floor(Number(refineLevel) || 0);
        if (lv < 0 || lv >= 120) return { spiritStones: 0, iron: 0 };
        const tier = Math.floor(lv / 10);            // 第几档（0~11），档内 10 级每级同价
        // 旧表档价 ÷10：500/1500/3000/6000/12000/25000/50000/80000/120000/180000 → 50/150/300/600/1200/2500/5000/8000/12000/18000；
        // 档 10、11 外推 = 24,000 / 30,000
        const tierTable = [50, 150, 300, 600, 1200, 2500, 5000, 8000, 12000, 18000, 24000, 30000];
        // 玄铁同构：旧表 30/60/120/200/350/600/1000/1500/2200/3000 → ÷10；档 10、11 外推 360 / 420
        const ironTable = [3, 6, 12, 20, 35, 60, 100, 150, 220, 300, 360, 420];
        return { spiritStones: tierTable[tier], iron: ironTable[tier] };
    }
    
    // 精炼装备（2026-12-23 起精炼绑槽位不绑装备：等级存 player.refineLevels[slot]，换新装备不重炼）
    refineEquipment(slot = 'weapon') {
        const item = this.game.persistentState.player.equipment[slot];
        if (!item) {
            this.game.addBattleLog(`没有装备${this.getSlotDisplayName(slot)}，无法精炼！`);
            return;
        }

        // 槽位精炼等级（老存档迁移见 SaveMigration.migrateRefineToSlots）
        const refineLevels = this.game.getRefineLevels();
        const currentLevel = refineLevels[slot] || 0;

        // 上限 = 全局 120 与「身上装备境界 cap」的较小值；cap 只锁继续精炼，已达到的加成全额生效
        const realm = Math.min(5, Math.max(0, Math.floor(Number(item.realm ?? (Number(item.level) - 1)) || 0)));
        const cap = Math.min(EquipmentSystem.REFINE_MAX_LEVEL, EquipmentSystem.REFINE_CAPS_BY_REALM[realm] || 20);
        if (currentLevel >= cap) {
            this.game.addBattleLog(`${this.getSlotDisplayName(slot)}精炼已达当前境界上限 +${cap}（${this.getRealmName(item) || '装备'}），换更高境界装备可继续提升！`);
            return;
        }

        // 计算强化所需资源
        const nextLevel = currentLevel + 1;
        const cost = this.calculateRefineCost(currentLevel);

        // 检查资源是否足够（v2.0改为灵石+玄铁）
        const resources = this.game.persistentState.resources;

        if ((resources.spiritStones || 0) < cost.spiritStones ||
            (resources.iron || 0) < cost.iron) {
            this.game.addBattleLog(`资源不足！需要 ${cost.spiritStones} 灵石，${cost.iron} 玄铁`);
            this.game.addBattleLog(`当前：${resources.spiritStones || 0} 灵石，${resources.iron || 0} 玄铁`);
            return;
        }

        // 消耗资源
        resources.spiritStones = (resources.spiritStones || 0) - cost.spiritStones;
        resources.iron = (resources.iron || 0) - cost.iron;

        // 提升槽位精炼等级
        refineLevels[slot] = nextLevel;

        // 清除装备效果缓存（下次访问时重新计算）
        this.game.invalidateEquipmentEffectsCache();

        // ✅ 立即更新UI（装备改变需要立即反馈）
        if (this.game.uiManager && typeof this.game.uiManager.updatePlayerStats === 'function') {
            this.game.uiManager.updatePlayerStats();
        } else {
            // 降级方案
            this.game.updateUI();
        }

        // 更新人物属性面板
        if (typeof this.game.updateCharacterModal === 'function') {
            this.game.updateCharacterModal();
        }

        // 更新血条显示
        if (typeof this.game.updateHealthBars === 'function') {
            this.game.updateHealthBars();
        }

        // 添加日志
        this.game.addBattleLog(`${this.getSlotDisplayName(slot)}强化成功！当前强化等级：+${refineLevels[slot]}`);
        this.game.addBattleLog(`消耗了 ${cost.spiritStones} 灵石，${cost.iron} 玄铁`);
    }
    
    // 精炼武器（保留向后兼容）
    refineWeapon() {
        this.refineEquipment('weapon');
    }

    /**
     * 重铸只读前置校验（E6，从 jadeShop.js::reforgeEquipment 搬入）：槽位有装备 / 有重铸石 / 模板与品质存在。
     * 只读，不改状态——调用方（JadeShop）校验通过后再扣重铸石，避免吞石。
     * @returns {{ ok: boolean, message?: string, equipment?: Object, template?: Object, rarityInfo?: Object }}
     */
    validateReforge(slot) {
        const equipment = this.game.persistentState.player.equipment?.[slot];
        if (!equipment) return { ok: false, message: '该槽位没有装备！' };
        const reforgeStones = this.game.persistentState.player.consumables?.reforge_stone || 0;
        if (reforgeStones <= 0) return { ok: false, message: '没有重铸石！' };
        const template = (this.game.metadata?.equipmentTemplates || []).find(t => t.type === equipment.type);
        const rarityInfo = (this.game.metadata?.equipmentRarities || []).find(r => r.name === equipment.rarity);
        if (!template || !rarityInfo) return { ok: false, message: '装备数据异常！' };
        return { ok: true, equipment, template, rarityInfo };
    }

    /**
     * 执行重铸（E6）：重新随机属性，保留品质和等级（itemLevel 用装备自己的，老装备缺 itemLevel 才按玩家当前等级补）。
     * 前置：调用方已通过 validateReforge 并扣除了重铸石；这里只做属性重算（不扣石 / 不存盘）。
     * @returns {{ success: boolean, message: string, equipment?: Object }}
     */
    applyReforge(slot, prepared) {
        const prep = prepared || this.validateReforge(slot);
        if (!prep.ok) return { success: false, message: prep.message };
        const { equipment, template, rarityInfo } = prep;

        const statCount = rarityInfo.statCount;
        const allStatNames = Object.keys(template.baseStats);
        const selectedStats = this.shuffle(allStatNames).slice(0, Math.min(statCount, allStatNames.length));
        const stats = this.calculateStatsFromTemplate(
            template, selectedStats, equipment.level, equipment.rarity, null,
            this.resolveItemLevel(equipment.itemLevel)
        );

        equipment.stats = stats;
        if (!(Number(equipment.itemLevel) >= 1)) {
            equipment.itemLevel = this.resolveItemLevel(equipment.itemLevel);
            if (Number.isInteger(equipment.level) && equipment.level >= 1 && !Number.isInteger(equipment.realm)) {
                equipment.realm = Math.min(5, equipment.level - 1);
            }
        }

        return {
            success: true,
            message: `重铸成功！${equipment.rarityDisplayName} ${equipment.name} 属性已刷新`,
            equipment
        };
    }

    /**
     * 穿装备 —— **唯一**状态变更入口（TODO E4，2026-12-21）。
     *
     * 以前四个入口各写一遍「旧装回包 → 新装进槽 → 清缓存 → 刷 UI」：game.equipItem / equipment.autoEquipBestGear（漏刷人物面板）
     * / equipmentPrompts.confirm（先置 null 再调 equipItem，多余）/ 各处手写 `if (typeof this.game.updateXxx === 'function')` 守卫。
     * 现在都走这里；UI 刷新统一在 refreshAfterEquipmentChange()，由 UIManager 监听 equipment:changed 触发。
     *
     * @param {Object} item                     要穿的装备（type = 槽位）
     * @param {Object} [opts]
     * @param {boolean} [opts.fromInventory=true] 物品当前在背包里 → 穿上后从背包移除（掉落 / 购买直接交给弹窗的传 false）
     * @param {boolean} [opts.deferRefresh=false]  跳过本次 UI 刷新和事件（批量换装用：autoEquipBestGear 循环里传 true，结束后统一刷一次）
     * @returns {{ ok: boolean, replaced: Object|null, reason?: string }}
     */
    equip(item, { fromInventory = true, deferRefresh = false } = {}) {
        if (!item || !item.type) return { ok: false, replaced: null, reason: 'invalid' };
        const player = this.game.persistentState.player;
        const slot = item.type;
        const replaced = player.equipment[slot] || null;
        if (!Array.isArray(player.inventory)) player.inventory = [];

        if (fromInventory) {
            const idx = player.inventory.indexOf(item);
            if (idx > -1) player.inventory.splice(idx, 1);
        }
        player.equipment[slot] = item;
        if (replaced) player.inventory.push(replaced);

        this.game.invalidateEquipmentEffectsCache();
        if (deferRefresh) return { ok: true, replaced };

        this.game.addBattleLog(replaced ? `卸下了 ${replaced.name}，装备了 ${item.name}！` : `装备了 ${item.name}！`);
        this.emitChanged(slot, item, replaced);
        this.refreshAfterEquipmentChange(slot);
        return { ok: true, replaced };
    }

    /**
     * 卸下装备 —— **唯一**状态变更入口（TODO E3，2026-12-21；合并了 equipment.unequipEquipment 和 game.unequipItem 两套）。
     *
     * @param {string} slot
     * @returns {{ ok: boolean, item: Object|null, reason?: string }} reason: 'empty' 槽位没装备 | 'inventory_full' 背包满（装备留在槽位）
     */
    unequip(slot) {
        const player = this.game.persistentState.player;
        const item = player.equipment[slot];
        if (!item) {
            this.game.addBattleLog(`${this.getSlotDisplayName(slot)}槽位没有装备！`);
            return { ok: false, item: null, reason: 'empty' };
        }
        if (!Array.isArray(player.inventory)) player.inventory = [];
        if (player.inventory.length >= SIZES.MAX_INVENTORY_SIZE) {
            this.game.addBattleLog('背包已满，无法脱下装备！');
            return { ok: false, item, reason: 'inventory_full' };
        }

        player.equipment[slot] = null;
        player.inventory.push(item);

        this.game.invalidateEquipmentEffectsCache();
        this.game.addBattleLog(`卸下了 ${item.name}，已放回背包！`);
        this.emitChanged(slot, null, item);
        this.refreshAfterEquipmentChange(slot);
        return { ok: true, item };
    }

    /** 装备变更事件：UIManager 监听后统一刷新（见 refreshAfterEquipmentChange）。
     *  走 window.eventManager（和 dungeon.js / mainQuest.js / game.js 同款；浏览器里由 event-manager-browser.js 挂上） */
    emitChanged(slot, item, previous) {
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('equipment:changed', { slot, item, previous, timestamp: Date.now() });
        }
    }

    /**
     * 穿 / 脱之后的统一刷新。所有面板都在这里刷一次，各入口不再手写守卫。
     * 只在「没有 UIManager」时走降级：UIManager 存在时它监听 equipment:changed 做刷新（见 UIManager.bindEquipmentEvents）。
     */
    refreshAfterEquipmentChange(slot) {
        const g = this.game;
        // DOM 渲染在 EquipmentPanel（src/ui/EquipmentPanel.js）；这里只负责编排刷新
        const panel = g.equipmentPanel;
        if (panel) {
            panel.updateCharacterEquipmentDisplay();
            panel.updateCharacterEquipmentDisplayModal();
            if (slot) panel.updateRefineInfoModal(slot);
        }
        // 人物面板停在「背包」页时列表跟着刷（别的入口换了装，▲ / 身上基准要变）
        if (g.equipTab === 'bag' && typeof g.renderEquipBagList === 'function') g.renderEquipBagList();

        if (g.uiManager) {
            // UIManager 自己监听 equipment:changed → scheduleUpdate；这里只补它不负责的两个人物面板刷新
            if (typeof g.updateCharacterModal === 'function') g.updateCharacterModal();
            return;
        }
        // 降级（单测 / 早期加载）
        if (typeof g.updateUI === 'function') g.updateUI();
        if (typeof g.updateHealthBars === 'function') g.updateHealthBars();
        if (typeof g.updateCharacterModal === 'function') g.updateCharacterModal();
    }

    // 脱下装备（向后兼容别名；唯一实现见 unequip）
    unequipEquipment(slot = 'weapon') {
        return this.unequip(slot).ok;
    }

    // 计算分解返还材料（v2.0资源系统重构；2026-12-23 精炼绑槽位：精炼投资跟人走不跟装备走，分解不再返还精炼材料）
    calculateDisassembleReturns(item) {
        // 计算品质材料返还（E8：读 metadata.equipmentRarities[].disassemble，缺省回退静态表）
        let qualitySpiritStones = 0;
        let qualityIron = 0;
        const baseReturns = this.getRarityInfo(item.rarity)?.disassemble
            ?? (item.rarity ? EquipmentSystem.DISASSEMBLE_RETURNS[item.rarity] : null);
        if (baseReturns) {
            qualitySpiritStones = Number(baseReturns.spiritStones) || 0;
            qualityIron = Number(baseReturns.iron) || 0;
        }

        return {
            spiritStones: qualitySpiritStones,
            iron: qualityIron
        };
    }
    
    // 根据稀有度和类型获取装备颜色
    // 根据稀有度和类型获取装备颜色（品质色 = Tailwind 类名；*-400 档已在 tailwind.config 翻转为暖纸可读的深度，
    // 这里的 color hex 与之保持一致，供 style.borderColor 等非 class 场景使用）
    getEquipmentColor(rarity, type = 'text') {
        const colorMap = {
            // 白装 = 冷灰白系（字 #5F6B7A / 描边 #C9BAB2）：暖纸底上用冷灰和蓝 / 紫 / 金 / 彩区分；
            // 旧值 text-ink-soft / border-line/40（墨 40%）在纸底上「看不出是白装」。色值和 CSS .quality-white / .q-rarity-white / .q-pet-q0 同源
            white: {
                text: 'quality-white',
                border: 'border-quality-white',
                color: '#C9BAB2'
            },
            blue: {
                text: 'text-blue-400',
                border: 'border-blue-400',
                color: '#275dd8'
            },
            purple: {
                text: 'text-purple-400',
                border: 'border-purple-400',
                color: '#8a32d7'
            },
            gold: {
                text: 'text-yellow-400',
                border: 'border-yellow-400',
                color: '#bc8108'
            },
            rainbow: {
                text: 'text-pink-400',
                border: 'border-pink-400',
                color: '#cb276f'
            }
        };

        // 处理中文稀有度名称（E8：metadata displayName 也纳入映射；静态表兜底无 metadata / 旧 fixture）
        const rarityMap = {
            '白色': 'white',
            '蓝色': 'blue',
            '紫色': 'purple',
            '黄金': 'gold',
            '彩色': 'rainbow'
        };
        const rarities = this.game?.metadata?.equipmentRarities;
        if (Array.isArray(rarities)) {
            for (const r of rarities) {
                if (r && r.name && r.displayName) rarityMap[r.displayName] = r.name;
            }
        }

        const normalizedRarity = rarityMap[rarity] || rarity;
        return colorMap[normalizedRarity]?.[type] || colorMap.white[type];
    }
    
    // 获取装备的颜色类
    getEquipmentColorClass(item) {
        const rarity = item.rarityDisplayName || item.rarity;
        return this.getEquipmentColor(rarity, 'text');
    }
    
    // 清理装备的colorClass属性
    cleanupEquipmentColorClass() {
        // 清理已装备的装备
        if (this.game.persistentState.player && this.game.persistentState.player.equipment) {
            for (const slot in this.game.persistentState.player.equipment) {
                const item = this.game.persistentState.player.equipment[slot];
                if (item && item.colorClass) {
                    delete item.colorClass;
                }
            }
        }

        // 清理背包中的装备
        if (this.game.persistentState.player && this.game.persistentState.player.inventory) {
            const inventory = this.game.persistentState.player.inventory;

            // 兼容旧版本：如果 inventory 是数组
            if (Array.isArray(inventory)) {
                inventory.forEach(item => {
                    if (item && item.colorClass) {
                        delete item.colorClass;
                    }
                });
            }
            // 新版本：inventory.items 是数组
            else if (inventory.items && Array.isArray(inventory.items)) {
                inventory.items.forEach(item => {
                    if (item && item.colorClass) {
                        delete item.colorClass;
                    }
                });
            }
        }
    }
    
    // 获取槽位显示名称
    getSlotDisplayName(slot) {
        return this.getSlotConfig(slot).name || slot;
    }

    // 计算装备刷新所需材料
    calculateRefreshCost(equipment) {
        // 基础材料需求（v2.0资源系统统一 - 使用新资源）
        const baseHerbs = 30;           // 原 baseSpiritWood
        const baseIron = 20;            // 原 baseBlackIron
        const baseSpiritStones = 10;    // 原 baseSpiritCrystal

        // 品质系数（E8：读 metadata.equipmentRarities[].refreshCostMultiplier，缺省回退静态表 / 未知品质 1.0）
        const rarityMultiplier = this.getRarityInfo(equipment.rarity)?.refreshCostMultiplier
            ?? EquipmentSystem.REFRESH_COST_MULTIPLIERS[equipment.rarity]
            ?? 1.0;

        // 精炼系数（每级+1.5% = 旧 0.15/级 ÷10，颗粒度细化等价；2026-12-23 精炼绑槽位：读槽位等级）
        const refineLevel = equipment.slot
            ? (this.game.getRefineLevels()[equipment.slot] || 0)
            : (this.game.getRefineLevels()[equipment.type] || 0);
        const refineMultiplier = 1 + (refineLevel * 0.015);

        // 计算最终消耗
        const totalMultiplier = rarityMultiplier * refineMultiplier;

        return {
            herbs: Math.floor(baseHerbs * totalMultiplier),
            iron: Math.floor(baseIron * totalMultiplier),
            spiritStones: Math.floor(baseSpiritStones * totalMultiplier)
        };
    }

    // 刷新装备属性（预览模式）
    previewRefreshStats(slot = 'weapon') {
        const item = this.game.persistentState.player.equipment[slot];
        if (!item) {
            this.game.addBattleLog(`没有装备${this.getSlotDisplayName(slot)}，无法刷新属性！`);
            return false;
        }

        // 计算刷新所需材料
        const cost = this.calculateRefreshCost(item);

        // 检查材料是否足够
        if (this.game.persistentState.resources.herbs < cost.herbs ||
            this.game.persistentState.resources.iron < cost.iron ||
            this.game.persistentState.resources.spiritStones < cost.spiritStones) {
            this.game.addBattleLog('材料不足，无法刷新装备属性！');
            return false;
        }

        // 获取装备模板和品质信息
        const template = this.game.metadata.equipmentTemplates.find(t => t.type === item.type);
        const rarityInfo = this.game.metadata.equipmentRarities.find(r => r.name === item.rarity);

        if (!template) {
            this.game.addBattleLog('装备模板错误，无法刷新！');
            return false;
        }

        // 保存旧的属性
        const oldStats = { ...item.stats };
        const oldName = item.name;

        // 立即消耗材料（刷新即消耗，无论是否接受结果）
        this.game.persistentState.resources.herbs -= cost.herbs;
        this.game.persistentState.resources.iron -= cost.iron;
        this.game.persistentState.resources.spiritStones -= cost.spiritStones;

        // 根据品质获取属性条数限制
        const statCount = rarityInfo ? rarityInfo.statCount : 1;

        // 从模板的baseStats中随机选择statCount个属性
        const allStatNames = Object.keys(template.baseStats);
        const shuffledStats = this.shuffle(allStatNames);
        const selectedStats = shuffledStats.slice(0, Math.min(statCount, allStatNames.length));

        // 计算选中属性的值（与 generateEquipment 同一公式；variance 是刷新特有的逐条 ±20% 浮动）
        // itemLevel 用装备自己的（掉落时快照），不是玩家当前等级——否则老装备刷新一次就变成新装备
        const newStats = this.calculateStatsFromTemplate(
            template, selectedStats, item.level, item.rarity,
            () => 0.8 + this.rand() * 0.4,
            item.itemLevel
        );

        // 生成新名称（按境界×品质分级）
        const rarityIdx = this.getRarityIndex(item.rarity);
        const realmIdx = Math.min(Math.max(0, item.level - 1), (this.game.metadata.equipmentPrefixesByRealm?.length || 1) - 1);
        const prefixes = this.game.metadata.equipmentPrefixesByRealm?.[realmIdx] || ["", "", "", "", ""];
        const prefix = prefixes[rarityIdx] || "";

        // ✅ 修复：正确处理二维数组的nameSuffixes
        const suffixPool = Array.isArray(template.nameSuffixes[0])
            ? template.nameSuffixes[realmIdx]
            : template.nameSuffixes;
        const suffixIndex = Math.floor(this.rand() * suffixPool.length);
        const suffix = suffixPool[suffixIndex] || "装备";
        const newName = prefix + suffix;

        // 保存预览数据到临时状态
        this.pendingRefresh = {
            slot: slot,
            oldStats: oldStats,
            oldName: oldName,
            newStats: newStats,
            newName: newName,
            newSuffix: suffix,  // ✅ 添加新suffix，确保刷新后能正确记录到图鉴
            cost: cost
        };

        // ✅ 立即更新UI（资源消耗需要立即反馈）
        if (this.game.uiManager && typeof this.game.uiManager.updateResourceDisplay === 'function') {
            this.game.uiManager.updateResourceDisplay();
        } else {
            // 降级方案
            this.game.updateUI();
        }

        // 显示确认模态框（DOM 在 EquipmentPanel）
        if (this.game.equipmentPanel) {
            this.game.equipmentPanel.showRefreshConfirmModal(slot, oldStats, newStats, oldName, newName, cost);
        }

        return true;
    }

    // 确认刷新属性
    confirmRefreshStats() {
        if (!this.pendingRefresh) {
            this.game.addBattleLog('没有待确认的刷新操作！');
            return false;
        }

        const { slot, oldStats, newStats, newName } = this.pendingRefresh;
        const item = this.game.persistentState.player.equipment[slot];

        if (!item) {
            if (this.game.equipmentPanel) this.game.equipmentPanel.closeRefreshConfirmModal();
            this.pendingRefresh = null;
            return false;
        }

        // 应用新属性（资源已在预览时扣除）
        item.stats = newStats;
        item.name = newName;
        item.id = `${item.type}_${item.level}_${item.rarity}_${Math.floor(this.rand() * 100000)}`;

        // ✅ 更新suffix字段，确保图鉴能正确记录
        if (this.pendingRefresh.newSuffix) {
            item.suffix = this.pendingRefresh.newSuffix;
        }

        // 清除装备效果缓存
        this.game.invalidateEquipmentEffectsCache();

        // ✅ 立即更新UI（装备改变需要立即反馈）
        if (this.game.uiManager && typeof this.game.uiManager.updatePlayerStats === 'function') {
            this.game.uiManager.updatePlayerStats();
        }
        if (typeof this.game.updateHealthBars === 'function') {
            this.game.updateHealthBars();
        }
        if (this.game.uiManager && typeof this.game.uiManager.updateResourceDisplay === 'function') {
            this.game.uiManager.updateResourceDisplay();
        }
        if (!this.game.uiManager) {
            // 降级方案
            this.game.updateUI();
        }

        if (typeof this.game.updateCharacterModal === 'function') {
            this.game.updateCharacterModal();
        }
        if (typeof this.game.updateHealthBars === 'function') {
            this.game.updateHealthBars();
        }

        // 添加日志
        const oldStatsDesc = this.getStatsDescription(oldStats);
        const newStatsDesc = this.getStatsDescription(newStats);
        this.game.addBattleLog(`${this.getSlotDisplayName(slot)}属性刷新成功！`);
        this.game.addBattleLog(`原属性: ${oldStatsDesc}`);
        this.game.addBattleLog(`新属性: ${newStatsDesc}`);

        // 关闭模态框（DOM 在 EquipmentPanel）
        if (this.game.equipmentPanel) this.game.equipmentPanel.closeRefreshConfirmModal();
        this.pendingRefresh = null;

        return true;
    }

    // 取消刷新属性
    cancelRefreshStats() {
        if (this.game.equipmentPanel) this.game.equipmentPanel.closeRefreshConfirmModal();
        this.pendingRefresh = null;
        this.game.addBattleLog('取消了装备属性刷新');
    }

    // 计算装备效果（返回计算结果，不存储）
    calculateEquipmentEffects() {
        // 初始化装备效果，包含所有可能的属性
        const effects = {
            attack: 0,
            defense: 0,
            hp: 0,
            maxEnergy: 0,
            luck: 0,
            speed: 0,
            criticalRate: 0,
            critDamage: 0,  // 暴击伤害值
            dodgeRate: 0,
            accuracy: 0,
            moveSpeed: 0,
            tenacity: 0,
            energyRegen: 0
        };

        // 遍历所有装备槽位
        for (const slot in this.game.persistentState.player.equipment) {
            const item = this.game.persistentState.player.equipment[slot];
            if (item && item.stats) {
                // 精炼绑槽位（2026-12-23）：按槽位等级算加成，换装备不重炼
                const slotRefineLevel = this.game.getRefineLevels()[slot] || 0;
                // 计算基础属性
                for (const stat in item.stats) {
                    // 跳过 null 值
                    if (item.stats[stat] === null) continue;

                    // 精炼加成走唯一公式入口（和面板显示 / 战力比较同一份）
                    const bonus = EquipmentSystem.refineBonus(stat, item.stats[stat], slotRefineLevel);
                    if (effects[stat] !== undefined) {
                        effects[stat] += item.stats[stat] + bonus;
                    } else {
                        effects[stat] = item.stats[stat] + bonus;
                    }
                }
            }
        }

        // VIP 加成已从装备效果中移除，改由 game.getActualStats() 统一应用，
        // 避免烘焙进 equipmentEffects 缓存导致 VIP 升级后脏数据、以及裸体玩家加成为 0 的问题。

        return effects;
    }

    // 获取属性描述
    getStatsDescription(stats) {
        if (!stats) return '';

        const statNames = EquipmentSystem.STAT_NAMES;

        const descriptions = [];
        for (const stat in stats) {
            if (statNames[stat]) {
                descriptions.push(`${statNames[stat]}: +${EquipmentSystem.formatStatValue(stat, stats[stat])}`);
            }
        }

        return descriptions.join(', ');
    }
    
    // 一键装备最好的装备
    autoEquipBestGear() {
        // 确保背包存在
        if (!this.game.persistentState.player.inventory) {
            this.game.addBattleLog('背包为空，无法一键装备！');
            return;
        }

        // 装备槽位列表
        const equipmentSlots = this.getAllSlotTypes();
        let equippedCount = 0;

        // 遍历每个装备槽位
        for (const slot of equipmentSlots) {
            // 从背包中筛选出适合该槽位的装备（2026-12-20：删掉 `item.level <= calculateTotalLevel()` —— level 是境界档 1~6、总等级 1~2010，永远 true 的死过滤）
            const suitableItems = this.game.persistentState.player.inventory.filter(item =>
                item.type === slot
            );

            if (suitableItems.length > 0) {
                // ✅ 按战力排序（从高到低），选择最好的装备
                suitableItems.sort((a, b) => {
                    const powerA = this.game.calculateEquipmentCombatPower(a);
                    const powerB = this.game.calculateEquipmentCombatPower(b);
                    return powerB - powerA;  // 战力从高到低
                });

                const bestItem = suitableItems[0];
                const currentItem = this.game.persistentState.player.equipment[slot];

                // 用战力比较：新装备战力 > 当前装备战力 才替换
                const newItemPower = this.game.calculateEquipmentCombatPower(bestItem);
                const currentItemPower = currentItem ? this.game.calculateEquipmentCombatPower(currentItem) : 0;

                if (!currentItem || newItemPower > currentItemPower) {
                    // 走唯一入口；批量换装先不刷新，循环结束统一刷一次（以前这里手写一遍换装，漏刷人物面板装备槽）
                    this.equip(bestItem, { deferRefresh: true });
                    equippedCount++;
                }
            }
        }

        if (equippedCount === 0) {
            this.game.addBattleLog('没有找到更好的装备！');
            return;
        }

        // 统一刷新一次（缓存已在 equip 里清）
        this.emitChanged(null, null, null);
        this.refreshAfterEquipmentChange(null);
        this.game.addBattleLog(`一键装备完成，共装备了 ${equippedCount} 件装备！`);
    }
    
    /**
     * 生成装备（统一接口）
     * @param {string} type       槽位类型（weapon / armor / ...）
     * @param {number} level      境界档 1~6（= currentRealm + 1）：决定名字前缀池 / pctFactor / 合成匹配；**不再是数值缩放因子**
     * @param {string} rarity
     * @param {number} [itemLevel] 掉落时的玩家总等级 T（数值缩放用）；不传 → game.calculateTotalLevel()；再没有 → 1（= 旧公式 level 1 数值）
     */
    generateEquipment(type, level, rarity, itemLevel) {
        // 找到对应类型的装备模板
        const template = this.game.metadata.equipmentTemplates.find(t => t.type === type);
        const realm = Math.min(5, Math.max(0, (Number(level) || 1) - 1));
        const resolvedItemLevel = this.resolveItemLevel(itemLevel);
        if (!template) {
            console.warn(`未找到装备类型 ${type} 的模板，生成默认装备`);
            // 如果找不到模板，返回一个基础装备
            return {
                id: `${type}_${level}_${rarity}_${Math.floor(this.rand() * 1000)}`,
                name: `${rarity} ${type}`,
                type: type,
                level: level,
                realm: realm,
                itemLevel: resolvedItemLevel,
                stats: {
                    attack: 10 * level,
                    defense: 5 * level
                },
                description: `${rarity}品质的${type}`,
                rarity: rarity,
                rarityDisplayName: rarity,
                rarityMultiplier: 1
            };
        }

        // 获取品质信息
        const rarityInfo = this.game.metadata.equipmentRarities.find(r => r.name === rarity);
        const rarityMultiplier = rarityInfo ? rarityInfo.multiplier : 1;

        // 根据品质获取属性条数限制
        const statCount = rarityInfo ? rarityInfo.statCount : 1;

        // 从模板的baseStats中随机选择statCount个属性
        const allStatNames = Object.keys(template.baseStats);
        const selectedStats = this.shuffle(allStatNames).slice(0, Math.min(statCount, allStatNames.length));

        // 计算选中属性的值（按 itemLevel 缩放）
        const stats = this.calculateStatsFromTemplate(template, selectedStats, level, rarity, null, resolvedItemLevel);

        // 生成装备名称（按境界×品质分级）
        const rarityIdx = this.getRarityIndex(rarity);
        const realmIdx = Math.min(Math.max(0, level - 1), (this.game.metadata.equipmentPrefixesByRealm?.length || 1) - 1);
        const prefixes = this.game.metadata.equipmentPrefixesByRealm?.[realmIdx] || ["", "", "", "", ""];
        const prefix = prefixes[rarityIdx] || "";
        // 二维数组：nameSuffixes[realmIdx][suffixIndex]
        const suffixPool = Array.isArray(template.nameSuffixes[0]) ? template.nameSuffixes[realmIdx] : template.nameSuffixes;
        const suffixIndex = Math.floor(this.rand() * suffixPool.length);
        const suffix = suffixPool[suffixIndex] || "装备";
        const name = prefix + suffix;

        // 获取境界名称
        const realmIdxForName = Math.max(0, level - 1); // level从1开始，realm从0开始
        const realmName = this.game.metadata.realmConfig?.[realmIdxForName]?.name || `等级${level}`;

        // 创建装备对象（2026-12-23 精炼绑槽位：装备不再携带 refineLevel 字段）
        return {
            id: `${type}_${level}_${rarity}_${Math.floor(this.rand() * 1000)}`,
            name: name,
            type: type,
            suffix: suffix,
            level: level,
            realm: realm,
            realmName: realmName,
            itemLevel: resolvedItemLevel,
            stats: stats,
            description: `${rarityInfo ? rarityInfo.displayName : rarity}品质的${type}`,
            rarity: rarity,
            rarityDisplayName: rarityInfo ? rarityInfo.displayName : rarity,
            rarityMultiplier: rarityInfo ? rarityInfo.multiplier : 1
        };
    }

    /**
     * 把调用方传的 itemLevel 规范成整数：有限数 ≥ 1 → floor；没传 / 非法（NaN、负、字符串）= 没有信息 → 玩家当前总等级；
     * 再没有（沙箱 / 无 game 方法）→ 1（= 旧公式 level 1 数值）。
     * @param {number|string} [itemLevel]
     * @returns {number}
     */
    resolveItemLevel(itemLevel) {
        const n = Math.floor(Number(itemLevel));
        if (Number.isFinite(n) && n >= 1) return n;
        const t = typeof this.game?.calculateTotalLevel === 'function' ? Math.floor(Number(this.game.calculateTotalLevel())) : NaN;
        return Number.isFinite(t) && t >= 1 ? t : 1;
    }

    /**
     * 境界角标（纯函数，所有显示点共用）：背包格子 / 装备槽 / tooltip / 获得弹窗 / 装备菜单。
     * UI 只拼 className 和 short，境界名和顺序来自 metadata.realmConfig——逻辑层不碰 DOM。
     * @param {Object} item
     * @returns {{ idx: number, short: string, name: string, className: string } | null}  非装备 / 越界 → null
     */
    getRealmBadge(item) {
        if (!item || typeof item !== 'object' || item.type === 'consumable') return null;
        const cfg = this.game?.metadata?.realmConfig || [];
        let idx = Number.isInteger(item.realm) ? item.realm
            : (Number.isInteger(item.level) && item.level >= 1 ? item.level - 1 : NaN);
        if (!(idx >= 0 && idx < cfg.length && cfg[idx]?.name)) return null;
        const name = cfg[idx].name;
        // 单字缩写：配置 short 优先；老配置没写 → 两字名取第二字（炼气→炼 / 金丹→丹），首境界取首字（武者→武）
        const short = cfg[idx].short || (name.length <= 1 ? name : (idx === 0 ? name[0] : name[1]));
        return { idx, short, name, className: `q-realm-badge q-realm-${idx}` };
    }

    /**
     * 装备的境界名（tooltip / 菜单 / 详情共用）：item.realmName 快照 → realmConfig[item.realm].name → 「Lv.N」。
     * 快照优先是因为名字在生成时就定了，境界改名不该让老装备换标签。
     * @param {Object} item
     * @returns {string}
     */
    getRealmName(item) {
        if (!item) return '';
        if (item.realmName) return item.realmName;
        const b = this.getRealmBadge(item);
        if (b) return b.name;
        return item.level ? `Lv.${item.level}` : '';
    }

    // 检查装备是否已装备
    isEquipmentEquipped(item) {
        const player = this.game.persistentState.player;
        if (!player || !player.equipment) return false;
        
        // 检查各个装备槽位
        const equipmentSlots = this.getAllSlotTypes();
        for (const slot of equipmentSlots) {
            const equippedItem = player.equipment[slot];
            if (equippedItem && equippedItem.id === item.id) {
                return true;
            }
        }
        return false;
    }
    
    // 获取装备图标
    getEquipmentIcon(type) {
        return this.getSlotConfig(type).fallbackIcon || 'fa-box';
    }
    
    // 获取品质颜色（向后兼容方法）
    getRarityColor(rarity) {
        return this.getEquipmentColor(rarity, 'text');
    }
}

// 导出装备系统
if (typeof module !== 'undefined' && module.exports) {
    module.exports = EquipmentSystem;
} else {
    window.EquipmentSystem = EquipmentSystem;
}
