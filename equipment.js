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

    // 获取品质索引 (0=白, 1=蓝, 2=紫, 3=金, 4=彩)
    getRarityIndex(rarity) {
        const rarityOrder = ['white', 'blue', 'purple', 'gold', 'rainbow'];
        return rarityOrder.indexOf(rarity);
    }

    /** 百分比类属性：按 pctMultiplier × pctFactor 算，不随 level 线性放大 */
    static PERCENTAGE_STATS = ['criticalRate', 'dodgeRate', 'tenacity', 'accuracy', 'moveSpeed', 'energyRegen', 'critDamage'];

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

    // 计算装备强化所需资源（v2.1 优化消耗曲线）
    // 目标：简单副本约160天/件，普通副本约53天/件，困难副本约16天/件
    calculateRefineCost(refineLevel) {
        // 新的强化消耗表（手动设计曲线，避免指数爆炸）
        // 总计：478,000灵石，9,060玄铁
        const costTable = {
            0: { spiritStones: 500, iron: 30 },      // +0→+1
            1: { spiritStones: 1500, iron: 60 },     // +1→+2
            2: { spiritStones: 3000, iron: 120 },    // +2→+3
            3: { spiritStones: 6000, iron: 200 },    // +3→+4
            4: { spiritStones: 12000, iron: 350 },   // +4→+5
            5: { spiritStones: 25000, iron: 600 },   // +5→+6
            6: { spiritStones: 50000, iron: 1000 },  // +6→+7
            7: { spiritStones: 80000, iron: 1500 },  // +7→+8
            8: { spiritStones: 120000, iron: 2200 }, // +8→+9
            9: { spiritStones: 180000, iron: 3000 }  // +9→+10
        };

        return costTable[refineLevel] || { spiritStones: 0, iron: 0 };
    }
    
    // 精炼装备
    refineEquipment(slot = 'weapon') {
        const item = this.game.persistentState.player.equipment[slot];
        if (!item) {
            this.game.addBattleLog(`没有装备${this.getSlotDisplayName(slot)}，无法精炼！`);
            return;
        }
        
        // 确保refineLevel有值
        if (item.refineLevel === undefined) {
            item.refineLevel = 0;
        }
        
        // 检查是否已达到最大精炼等级
        if (item.refineLevel >= 10) {
            this.game.addBattleLog(`${this.getSlotDisplayName(slot)}已达到最大精炼等级+10！`);
            return;
        }
        
        // 计算强化所需资源
        const nextLevel = item.refineLevel + 1;
        const cost = this.calculateRefineCost(item.refineLevel);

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
        
        // 提升精炼等级
        item.refineLevel = nextLevel;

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
        this.game.addBattleLog(`${this.getSlotDisplayName(slot)}强化成功！当前强化等级：+${item.refineLevel}`);
        this.game.addBattleLog(`消耗了 ${cost.spiritStones} 灵石，${cost.iron} 玄铁`);
    }
    
    // 精炼武器（保留向后兼容）
    refineWeapon() {
        this.refineEquipment('weapon');
    }

    // 脱下装备
    unequipEquipment(slot = 'weapon') {
        const item = this.game.persistentState.player.equipment[slot];
        if (!item) {
            this.game.addBattleLog(`${this.getSlotDisplayName(slot)}槽位没有装备！`);
            return false;
        }

        // 将装备从装备槽移到背包
        const itemName = item.name;
        if (!Array.isArray(this.game.persistentState.player.inventory)) {
            this.game.persistentState.player.inventory = [];
        }
        // 容量检查必须在确保是数组之后
        if (this.game.persistentState.player.inventory.length >= SIZES.MAX_INVENTORY_SIZE) {
            this.game.addBattleLog('背包已满，无法脱下装备！');
            return false;
        }
        this.game.persistentState.player.inventory.push(item);
        this.game.persistentState.player.equipment[slot] = null;  // ✅ 修复：应该清除装备槽，而不是背包

        // ✅ 清除装备效果缓存
        this.game.invalidateEquipmentEffectsCache();

        // ✅ 立即更新UI（装备改变需要立即反馈）
        if (this.game.uiManager && typeof this.game.uiManager.updatePlayerStats === 'function') {
            this.game.uiManager.updatePlayerStats();
        } else {
            // 降级方案
            this.game.updateUI();
        }

        // 更新装备显示
        this.updateCharacterEquipmentDisplayModal();

        // 更新精炼信息
        this.updateRefineInfoModal(slot);

        // 更新血条显示
        if (typeof this.game.updateHealthBars === 'function') {
            this.game.updateHealthBars();
        }

        // 更新人物面板属性
        if (typeof this.game.updateCharacterModal === 'function') {
            this.game.updateCharacterModal();
        }

        // 添加日志
        this.game.addBattleLog(`脱下了 ${itemName}`);

        return true;
    }

    // 计算分解返还材料
    // 计算分解返还材料（v2.0资源系统重构）
    calculateDisassembleReturns(item) {
        // 确保refineLevel有值
        const refineLevel = item.refineLevel || 0;

        // 计算精炼材料返还（只返还50%的精炼材料，保持游戏经济平衡）
        let refineSpiritStones = 0;
        let refineIron = 0;

        // 计算从0级到当前精炼等级的所有材料消耗
        for (let i = 0; i < refineLevel; i++) {
            const cost = this.calculateRefineCost(i);
            refineSpiritStones += Math.floor(cost.spiritStones * 0.5);
            refineIron += Math.floor(cost.iron * 0.5);
        }

        // 计算品质材料返还
        let qualitySpiritStones = 0;
        let qualityIron = 0;

        // 根据装备品质确定返还材料（仅支持标准品质：white, blue, purple, gold, rainbow）
        if (item.rarity) {
            switch (item.rarity) {
                case 'white':
                    qualitySpiritStones = 5;
                    qualityIron = 15;
                    break;
                case 'blue':
                    qualitySpiritStones = 12;
                    qualityIron = 30;
                    break;
                case 'purple':
                    qualitySpiritStones = 20;
                    qualityIron = 50;
                    break;
                case 'gold':
                    qualitySpiritStones = 30;
                    qualityIron = 75;
                    break;
                case 'rainbow':
                    qualitySpiritStones = 50;
                    qualityIron = 110;
                    break;
                // 非标准品质不返还材料
            }
        }

        return {
            spiritStones: qualitySpiritStones + refineSpiritStones,
            iron: qualityIron + refineIron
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

        // 处理中文稀有度名称
        const rarityMap = {
            '白色': 'white',
            '蓝色': 'blue',
            '紫色': 'purple',
            '黄金': 'gold',
            '彩色': 'rainbow'
        };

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
    
    // 更新人物装备显示
    updateCharacterEquipmentDisplay() {
        if (!this.game.persistentState.player?.equipment) {
            return;
        }

        const equipment = this.game.persistentState.player.equipment;

        // 遍历所有装备槽位（从统一配置获取）
        for (const slot of this.getAllSlotTypes()) {
            const config = this.getSlotConfig(slot);
            const elementId = `character-${slot}`;
            const element = document.getElementById(elementId);
            const elementModal = document.getElementById(`${elementId}-modal`);
            const item = equipment[slot];

            // 更新主界面装备槽
            if (element) {
                this.updateSingleEquipmentSlot(element, item, slot, config.image);
            }
            // 更新弹框内装备槽
            if (elementModal) {
                this.updateSingleEquipmentSlot(elementModal, item, slot, config.image);
            }
        }
    }


    // 更新单个装备槽的通用方法
    updateSingleEquipmentSlot(element, item, slot, imageUrl) {
        if (item) {
            // 显示装备并设置图片
            element.style.opacity = '1';
            element.style.display = ''; // 重置display，防止之前onerror导致的display:none
            element.src = imageUrl || '';
            element.onerror = function() { this.style.display = 'none'; };

            // 根据装备品质设置边框颜色
            const container = element.parentElement;
            if (container) {
                const rarity = item.rarityDisplayName || item.rarity;
                container.style.borderColor = this.getEquipmentColor(rarity, 'color');

                // 隐藏占位图标（图标是container的第二个子元素）
                const placeholderIcon = container.querySelector('i.fa');
                if (placeholderIcon) {
                    placeholderIcon.style.display = 'none';
                }

                // 境界角标（玩家：「怎么知道现在是什么阶段的装备」——槽位原来只有图标 + 名字）
                this.renderRealmBadge(container, item);
            }
        } else {
            // 隐藏装备
            element.style.opacity = '0';
            element.src = '';
            const container = element.parentElement;
            if (container) {
                container.style.borderColor = 'rgba(61, 43, 43, 0.15)';   // 空槽：墨色淡描边（Q 版纸底，与 .q-slot 默认一致）

                // 显示占位图标
                const placeholderIcon = container.querySelector('i.fa');
                if (placeholderIcon) {
                    placeholderIcon.style.display = '';
                }

                // 空槽：拿掉角标
                this.renderRealmBadge(container, null);
            }
        }
    }

    /**
     * 在容器右上角放 / 更新 / 移除境界角标（.q-realm-badge，样式在 index.html）。
     * 文案和 class 来自 getRealmBadge（纯函数），这里只管 DOM。
     * @param {HTMLElement} container
     * @param {Object|null} item  null / 非装备 → 移除
     */
    renderRealmBadge(container, item) {
        const badge = this.getRealmBadge(item);
        let el = container.querySelector(':scope > .q-realm-badge');
        if (!badge) {
            if (el) el.remove();
            return;
        }
        if (!el) {
            el = document.createElement('span');
            container.appendChild(el);
        }
        if (el.className !== badge.className) el.className = badge.className;
        if (el.textContent !== badge.short) el.textContent = badge.short;
        const title = badge.name;
        if (el.getAttribute('title') !== title) el.setAttribute('title', `境界：${title}`);
    }

    // 更新弹框内的装备槽显示
    updateCharacterEquipmentDisplayModal() {
        if (!this.game.persistentState.player?.equipment) {
            return;
        }

        const equipment = this.game.persistentState.player.equipment;

        // 从统一配置获取所有槽位
        for (const slot of this.getAllSlotTypes()) {
            const config = this.getSlotConfig(slot);
            const elementId = `character-${slot}-modal`;
            const element = document.getElementById(elementId);
            const item = equipment[slot];

            if (element) {
                this.updateSingleEquipmentSlot(element, item, slot, config.image);
            }
        }
    }

    // 更新精炼信息UI
    updateRefineInfo(selectedSlot = 'weapon') {
        const item = this.game.persistentState.player.equipment[selectedSlot];
        const refineInfo = document.getElementById('refine-info');

        // 如果主界面的精炼面板不存在，直接返回（新界面设计）
        if (!refineInfo) {
            return;
        }

        // 从统一配置获取装备图片
        const equipmentImage = this.getSlotConfig(selectedSlot).image;

        if (item) {
            // 确保refineLevel有值
            if (item.refineLevel === undefined) {
                item.refineLevel = 0;
            }

            // 显示精炼信息
            refineInfo.classList.remove('hidden');

            // 更新装备图片
            const refineImage = document.getElementById('refine-equipment-image');
            const refineIcon = document.getElementById('refine-equipment-icon');
            if (refineImage && refineIcon) {
                const imgSrc = equipmentImage || '';
                if (imgSrc) {
                    refineImage.src = imgSrc;
                    refineImage.style.opacity = '1';
                    refineImage.style.display = 'block';
                    refineIcon.style.display = 'none';
                    refineImage.onerror = function() {
                        refineImage.style.opacity = '0';
                        refineIcon.style.display = 'block';
                    };
                }
            }

            // 更新装备名称
            const refineWeaponNameElement = document.getElementById('refine-weapon-name');
            if (refineWeaponNameElement) {
                refineWeaponNameElement.textContent = item.name;
                // 设置装备颜色
                const colorClass = this.getEquipmentColorClass(item);
                refineWeaponNameElement.className = `text-xs font-medium ${colorClass}`;
            }

            // 更新精炼等级
            const refineWeaponLevelElement = document.getElementById('refine-weapon-level');
            if (refineWeaponLevelElement) {
                refineWeaponLevelElement.textContent = `+${item.refineLevel}`;
            }

            // 计算下一级精炼所需材料
            const refineRequirementsElement = document.getElementById('refine-requirements');
            if (refineRequirementsElement) {
                if (item.refineLevel < 10) {
                    const cost = this.calculateRefineCost(item.refineLevel);
                    refineRequirementsElement.textContent =
                        `灵石:${cost.spiritStones} 玄铁:${cost.iron}`;
                } else {
                    refineRequirementsElement.textContent = '已满级';
                }
            }
        } else {
            // 没有装备时隐藏精炼信息
            if (refineInfo) {
                refineInfo.classList.add('hidden');
            }
        }
    }

    // 更新弹框内的精炼信息
    updateRefineInfoModal(selectedSlot = 'weapon') {
        const item = this.game.persistentState.player.equipment[selectedSlot];
        const refineInfoModal = document.getElementById('refine-info-modal');

        // 装备类型图片映射
        // 从统一配置获取装备图片
        const equipmentImage = this.getSlotConfig(selectedSlot).image;


        if (item) {
            // 确保refineLevel有值
            if (item.refineLevel === undefined) {
                item.refineLevel = 0;
            }

            // 更新装备图片
            const refineImage = document.getElementById('refine-equipment-image-modal');
            const refineIcon = document.getElementById('refine-equipment-icon-modal');
            if (refineImage && refineIcon) {
                const imgSrc = equipmentImage || '';
                if (imgSrc) {
                    refineImage.src = imgSrc;
                    refineImage.style.opacity = '1';
                    refineImage.style.display = 'block';
                    refineIcon.style.display = 'none';
                    refineImage.onerror = function() {
                        refineImage.style.opacity = '0';
                        refineIcon.style.display = 'block';
                    };
                }
            }

            // 更新装备名称
            const refineWeaponNameModal = document.getElementById('refine-weapon-name-modal');
            if (refineWeaponNameModal) {
                refineWeaponNameModal.textContent = item.name;
                const colorClass = this.getEquipmentColorClass(item);
                refineWeaponNameModal.className = `text-sm font-medium ${colorClass}`;
            }

            // 更新精炼等级
            const refineWeaponLevelModal = document.getElementById('refine-weapon-level-modal');
            if (refineWeaponLevelModal) {
                refineWeaponLevelModal.textContent = `+${item.refineLevel}`;
            }

            // 计算下一级精炼所需材料
            if (item.refineLevel < 10) {
                const cost = this.calculateRefineCost(item.refineLevel);
                const requirementsModal = document.getElementById('refine-requirements-modal');
                if (requirementsModal) {
                    requirementsModal.textContent = `灵石:${cost.spiritStones} 玄铁:${cost.iron}`;
                }
            } else {
                const requirementsModal = document.getElementById('refine-requirements-modal');
                if (requirementsModal) {
                    requirementsModal.textContent = '已满级';
                }
            }

            // 更新装备属性详情
            this.updateRefineEquipmentStats(item);
        } else {
            // 没有装备时重置
            const refineImage = document.getElementById('refine-equipment-image-modal');
            const refineIcon = document.getElementById('refine-equipment-icon-modal');
            if (refineImage) refineImage.style.opacity = '0';
            if (refineIcon) refineIcon.style.display = 'block';


            const refineWeaponNameModal = document.getElementById('refine-weapon-name-modal');
            if (refineWeaponNameModal) {
                refineWeaponNameModal.textContent = '无';
                refineWeaponNameModal.className = 'text-sm font-medium text-ink';
            }

            const refineWeaponLevelModal = document.getElementById('refine-weapon-level-modal');
            if (refineWeaponLevelModal) {
                refineWeaponLevelModal.textContent = '+0';
            }

            const requirementsModal = document.getElementById('refine-requirements-modal');
            if (requirementsModal) {
                requirementsModal.textContent = '请选择装备';
            }

            // 隐藏装备属性面板
            const statsPanel = document.getElementById('refine-equipment-stats-panel');
            if (statsPanel) {
                statsPanel.classList.add('hidden');
            }
        }

        // 同时更新装备详情面板（已移到精炼区域，不再需要）
    }

    // 更新精炼面板中的装备属性显示（显示原属性和加成）
    updateRefineEquipmentStats(item) {
        const statsPanel = document.getElementById('refine-equipment-stats-panel');
        const statsContainer = document.getElementById('refine-equipment-stats');

        if (!statsPanel || !statsContainer || !item || !item.stats) {
            if (statsPanel) statsPanel.classList.add('hidden');
            return;
        }

        // 显示属性面板
        statsPanel.classList.remove('hidden');

        const statNames = {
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


        // 格式化属性值
        const formatValue = (stat, value) => {
            if (EquipmentSystem.PERCENTAGE_STATS.includes(stat)) {
                return `${(value * 100).toFixed(1)}%`;
            }
            return Math.floor(value);
        };

        // 生成属性HTML
        const statsHtml = [];

        // 按优先级排序
        const statOrder = ['attack', 'defense', 'hp', 'luck', 'speed', 'criticalRate', 'critDamage', 'dodgeRate', 'tenacity', 'accuracy', 'moveSpeed', 'energyRegen'];

        for (const stat of statOrder) {
            if (!item.stats[stat]) continue;

            // item.stats 存储的是基础属性（精炼不会修改它）
            const baseValue = item.stats[stat];
            const refineLevel = item.refineLevel || 0;

            // 精炼加成：百分比属性用百分比加成，整数属性用百分比+保底
            let bonusValue = 0;
            if (refineLevel > 0) {
                if (EquipmentSystem.PERCENTAGE_STATS.includes(stat)) {
                    // 百分比属性：纯百分比加成，不做保底
                    bonusValue = baseValue * refineLevel * 0.1;
                } else {
                    // 整数属性：保底每级+1
                    bonusValue = Math.max(refineLevel, Math.floor(baseValue * refineLevel * 0.1));
                }
            }

            const statName = statNames[stat] || stat;
            const baseStr = formatValue(stat, baseValue);

            if (refineLevel > 0 && bonusValue > 0) {
                // 有精炼加成，显示基础+加成
                const bonusStr = formatValue(stat, bonusValue);
                statsHtml.push(`
                    <div class="flex justify-between items-center py-0.5">
                        <span class="text-light/70">${statName}</span>
                        <div class="flex items-center gap-1">
                            <span class="text-light/80">${baseStr}</span>
                            <span class="text-accent text-xs">+${bonusStr}</span>
                        </div>
                    </div>
                `);
            } else {
                // 无精炼加成，只显示基础值
                statsHtml.push(`
                    <div class="flex justify-between items-center py-0.5">
                        <span class="text-light/70">${statName}</span>
                        <span class="text-light/80">${baseStr}</span>
                    </div>
                `);
            }
        }

        statsContainer.innerHTML = statsHtml.join('');
    }

    // 更新装备详情面板
    updateEquipmentDetailPanel(slot, item, imageMap) {
        const detailPanel = document.getElementById('equipment-detail-panel');
        if (!detailPanel) return;

        if (item) {
            detailPanel.classList.remove('hidden');

            // 更新装备图片
            const detailImage = document.getElementById('detail-equipment-image');
            const detailIcon = document.getElementById('detail-equipment-icon');
            if (detailImage && detailIcon) {
                const imgSrc = imageMap[slot] || '';
                if (imgSrc) {
                    detailImage.src = imgSrc;
                    detailImage.style.opacity = '1';
                    detailImage.style.display = 'block';
                    detailIcon.style.display = 'none';
                    detailImage.onerror = function() {
                        detailImage.style.opacity = '0';
                        detailIcon.style.display = 'block';
                    };
                }
            }

            // 更新装备名称
            const detailName = document.getElementById('detail-equipment-name');
            if (detailName) {
                detailName.textContent = item.name;
                const colorClass = this.getEquipmentColorClass(item);
                detailName.className = `text-sm font-bold ${colorClass}`;
            }

            // 更新等级和精炼
            const detailLevel = document.getElementById('detail-equipment-level');
            if (detailLevel) {
                detailLevel.textContent = this.getRealmName(item) || `Lv.${item.level}`;
            }

            const detailRefine = document.getElementById('detail-equipment-refine');
            if (detailRefine) {
                detailRefine.textContent = `+${item.refineLevel || 0}`;
            }

            // 更新属性列表
            const detailStats = document.getElementById('detail-equipment-stats');
            if (detailStats && item.stats) {
                const statsHtml = this.getStatsDescription(item.stats).split(', ').map(stat =>
                    `<div class="flex items-center gap-1"><i class="fa fa-circle text-accent text-xs" style="font-size: 4px;"></i>${stat}</div>`
                ).join('');
                detailStats.innerHTML = statsHtml;
            }
        } else {
            detailPanel.classList.add('hidden');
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

        // 品质系数
        const rarityMultipliers = {
            white: 1.0,
            blue: 1.5,
            purple: 2.0,
            gold: 2.8,
            rainbow: 4.0
        };

        const rarityMultiplier = rarityMultipliers[equipment.rarity] || 1.0;

        // 精炼系数（每级+15%）
        const refineLevel = equipment.refineLevel || 0;
        const refineMultiplier = 1 + (refineLevel * 0.15);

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

        // 显示确认模态框
        this.showRefreshConfirmModal(slot, oldStats, newStats, oldName, newName, cost);

        return true;
    }

    // 显示刷新确认模态框
    showRefreshConfirmModal(slot, oldStats, newStats, oldName, newName, cost) {
        // 移除已存在的模态框
        const existingModal = document.getElementById('refresh-confirm-modal');
        if (existingModal) {
            existingModal.remove();
        }

        // 生成属性对比HTML
        const comparisonHtml = this.generateStatsComparisonHtml(oldStats, newStats);

        const modalHtml = `
            <div id="refresh-confirm-modal" class="fixed inset-0 bg-ink/40 flex items-center justify-center z-50">
                <div class="bg-dark border border-glass rounded-xl p-6 max-w-lg w-full mx-4">
                    <h3 class="text-xl font-bold text-accent mb-2 text-center">装备属性刷新预览</h3>
                    <div class="text-center text-sm text-light/70 mb-3">${this.getSlotDisplayName(slot)} · ${oldName} → ${newName}</div>

                    <div class="bg-dark/50 rounded-lg p-4 mb-4">
                        <div class="text-xs text-light/60 mb-2 text-center">
                            消耗: <span class="text-light/80">${cost.herbs}</span> 灵草,
                            <span class="text-light/80">${cost.iron}</span> 玄铁,
                            <span class="text-light/80">${cost.spiritStones}</span> 灵石
                        </div>

                        <div class="border-t border-glass/30 pt-3 mt-2">
                            <div class="space-y-1">
                                ${comparisonHtml}
                            </div>
                        </div>
                    </div>

                    <div class="flex space-x-3">
                        <button id="cancel-refresh-btn" class="flex-1 bg-dark border border-glass rounded-lg px-4 py-2 text-light hover:bg-dark/80 transition-all flex items-center justify-center">
                            <i class="fa fa-times mr-2"></i> 取消
                        </button>
                        <button id="confirm-refresh-btn" class="flex-1 bg-success rounded-lg px-4 py-2 text-ink font-medium hover:bg-success/80 transition-all flex items-center justify-center">
                            <i class="fa fa-check mr-2"></i> 确认刷新
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);

        // 绑定按钮事件
        document.getElementById('cancel-refresh-btn').addEventListener('click', () => {
            this.cancelRefreshStats();
        });

        document.getElementById('confirm-refresh-btn').addEventListener('click', () => {
            this.confirmRefreshStats();
        });
    }

    // 生成属性对比HTML（显示变化情况）
    generateStatsComparisonHtml(oldStats, newStats) {
        const statNames = {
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


        // 格式化属性值
        const formatValue = (stat, value) => {
            if (EquipmentSystem.PERCENTAGE_STATS.includes(stat)) {
                return `+${(value * 100).toFixed(1)}%`;
            }
            return `+${value}`;
        };

        // 获取所有涉及的属性
        const allStats = new Set([...Object.keys(oldStats), ...Object.keys(newStats)]);
        const lines = [];

        // 按优先级排序
        const statOrder = ['attack', 'defense', 'hp', 'luck', 'speed', 'criticalRate', 'critDamage', 'dodgeRate', 'tenacity', 'accuracy', 'moveSpeed', 'energyRegen'];
        const sortedStats = [...allStats].sort((a, b) => {
            return statOrder.indexOf(a) - statOrder.indexOf(b);
        });

        for (const stat of sortedStats) {
            if (!statNames[stat]) continue;

            const oldValue = oldStats[stat];
            const newValue = newStats[stat];
            const statName = statNames[stat];

            if (oldValue !== undefined && newValue !== undefined) {
                // 属性都存在，比较变化
                if (newValue > oldValue) {
                    // 变好了
                    lines.push(`
                        <div class="flex justify-between items-center py-1">
                            <span class="text-light/80">${statName}</span>
                            <div class="flex items-center space-x-2">
                                <span class="text-light/50 line-through">${formatValue(stat, oldValue)}</span>
                                <span class="text-success">→ ${formatValue(stat, newValue)} ↑</span>
                            </div>
                        </div>
                    `);
                } else if (newValue < oldValue) {
                    // 变差了
                    lines.push(`
                        <div class="flex justify-between items-center py-1">
                            <span class="text-light/80">${statName}</span>
                            <div class="flex items-center space-x-2">
                                <span class="text-light/50 line-through">${formatValue(stat, oldValue)}</span>
                                <span class="text-danger">→ ${formatValue(stat, newValue)} ↓</span>
                            </div>
                        </div>
                    `);
                } else {
                    // 没变化
                    lines.push(`
                        <div class="flex justify-between items-center py-1">
                            <span class="text-light/80">${statName}</span>
                            <span class="text-light/70">${formatValue(stat, newValue)}</span>
                        </div>
                    `);
                }
            } else if (oldValue === undefined && newValue !== undefined) {
                // 新增属性
                lines.push(`
                    <div class="flex justify-between items-center py-1">
                        <span class="text-light/80">${statName}</span>
                        <span class="text-accent">${formatValue(stat, newValue)} +新增</span>
                    </div>
                `);
            } else if (oldValue !== undefined && newValue === undefined) {
                // 删除属性
                lines.push(`
                    <div class="flex justify-between items-center py-1">
                        <span class="text-light/50">${statName}</span>
                        <span class="text-light/40 line-through">${formatValue(stat, oldValue)} -移除</span>
                    </div>
                `);
            }
        }

        return lines.join('');
    }

    // 生成属性列表HTML（保留用于其他地方）
    generateStatsListHtml(stats, colorClass) {
        const statNames = {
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


        const lines = [];
        for (const stat in stats) {
            if (statNames[stat]) {
                const value = stats[stat];
                let valueStr;
                if (EquipmentSystem.PERCENTAGE_STATS.includes(stat)) {
                    valueStr = `+${(value * 100).toFixed(1)}%`;
                } else {
                    valueStr = `+${value}`;
                }
                lines.push(`<div class="${colorClass}">${statNames[stat]}: ${valueStr}</div>`);
            }
        }

        return lines.join('');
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
            this.closeRefreshConfirmModal();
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

        // 关闭模态框
        this.closeRefreshConfirmModal();
        this.pendingRefresh = null;

        return true;
    }

    // 取消刷新属性
    cancelRefreshStats() {
        this.closeRefreshConfirmModal();
        this.pendingRefresh = null;
        this.game.addBattleLog('取消了装备属性刷新');
    }

    // 关闭刷新确认模态框
    closeRefreshConfirmModal() {
        const modal = document.getElementById('refresh-confirm-modal');
        if (modal) {
            modal.remove();
        }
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
                // 计算基础属性
                for (const stat in item.stats) {
                    // 跳过 null 值
                    if (item.stats[stat] === null) continue;

                    const refineLevel = item.refineLevel || 0;
                    let bonus = 0;
                    if (refineLevel > 0) {
                        if (EquipmentSystem.PERCENTAGE_STATS.includes(stat)) {
                            // 百分比属性：固定成长（每级+0.5%），不受装备基础值影响
                            bonus = 0.005 * refineLevel;
                        } else {
                            // 整数属性：保底每级+1
                            bonus = Math.max(refineLevel, Math.floor(item.stats[stat] * refineLevel * 0.1));
                        }
                    }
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

        const statNames = {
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

        // 百分比属性列表

        const descriptions = [];
        for (const stat in stats) {
            if (statNames[stat]) {
                const value = stats[stat];
                if (EquipmentSystem.PERCENTAGE_STATS.includes(stat)) {
                    // 百分比属性：转换为百分比显示
                    const percentage = (value * 100).toFixed(1);
                    descriptions.push(`${statNames[stat]}: +${percentage}%`);
                } else {
                    // 整数属性：直接显示
                    descriptions.push(`${statNames[stat]}: +${value}`);
                }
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

                    // 卸下当前装备（如果有）
                    if (currentItem) {
                        this.game.persistentState.player.inventory.push(currentItem);
                    }

                    // 装备新装备
                    this.game.persistentState.player.equipment[slot] = bestItem;

                    // 从背包中移除新装备
                    const itemIndex = this.game.persistentState.player.inventory.indexOf(bestItem);
                    if (itemIndex > -1) {
                        this.game.persistentState.player.inventory.splice(itemIndex, 1);
                    }

                    equippedCount++;
                }
            }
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
        if (!this.game.uiManager) {
            // 降级方案
            this.game.updateUI();
        }

        // 更新人物面板属性（内部会调用updateCharacterEquipmentDisplayModal）
        this.updateCharacterEquipmentDisplay();
        if (typeof this.game.updateCharacterModal === 'function') {
            this.game.updateCharacterModal();
        }

        // 添加日志
        if (equippedCount > 0) {
            this.game.addBattleLog(`一键装备完成，共装备了 ${equippedCount} 件装备！`);
        } else {
            this.game.addBattleLog('没有找到更好的装备！');
        }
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
                refineLevel: 0,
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

        // 创建装备对象
        return {
            id: `${type}_${level}_${rarity}_${Math.floor(this.rand() * 1000)}`,
            name: name,
            type: type,
            suffix: suffix,
            level: level,
            realm: realm,
            realmName: realmName,
            itemLevel: resolvedItemLevel,
            refineLevel: 0,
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