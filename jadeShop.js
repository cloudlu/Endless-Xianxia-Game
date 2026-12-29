// 仙玉商店模块 (jadeShop.js)
// 仙玉专属商品、购买逻辑、装备箱、重铸

class JadeShop {
    constructor(game) {
        this.game = game;
    }

    // 商品配置。image：商品图（绿幕抠图 shop-{key}-cut.webp，2026-12-19），game.js::renderVIPShopItems 有 image 用 <img>，否则 ICONS FA
    static SHOP_ITEMS = [
        { id: 'purple_box',      name: '紫装宝箱',   jade: 100,  type: 'equipment_box', rarity: 'purple',   desc: '保底紫色品质装备', image: 'Images/qstyle/shop-box-purple-cut.webp' },
        { id: 'gold_box',        name: '金装宝箱',   jade: 300,  type: 'equipment_box', rarity: 'gold',     desc: '保底金色品质装备', image: 'Images/qstyle/shop-box-gold-cut.webp' },
        { id: 'rainbow_box',     name: '彩装宝箱',   jade: 800,  type: 'equipment_box', rarity: 'rainbow',  desc: '保底彩色品质装备', image: 'Images/qstyle/shop-box-rainbow-cut.webp' },
        { id: 'breakthrough_x5', name: '突破石×5',   jade: 50,   type: 'item', item: 'breakthrough_stone', amount: 5, desc: '5颗突破石', image: 'Images/qstyle/shop-breakthrough-stone-cut.webp' },
        { id: 'breakthrough_x20',name: '突破石×20',  jade: 180,  type: 'item', item: 'breakthrough_stone', amount: 20, desc: '20颗突破石', image: 'Images/qstyle/shop-breakthrough-stone-cut.webp' },
        { id: 'exp_pill',        name: '修为丹',     jade: 30,   type: 'exp', expAmount: 500, desc: '获得500经验值', image: 'Images/qstyle/shop-exp-pill-cut.webp' },
        { id: 'exp_pill_lg',     name: '高级修为丹', jade: 100,  type: 'exp', expAmount: 2000, desc: '获得2000经验值', image: 'Images/qstyle/shop-exp-pill-lg-cut.webp' },
        { id: 'reforge_stone',   name: '重铸石',     jade: 80,   type: 'reforge', desc: '重铸一件装备的随机属性', image: 'Images/qstyle/shop-reforge-stone-cut.webp' },
        { id: 'fusion_stone',    name: '合成石',     jade: 50,   type: 'fusion', desc: '提高装备合成成功率20%', image: 'Images/qstyle/shop-fusion-stone-cut.webp' },
        { id: 'pet_egg_fox',     name: '灵狐蛋',     jade: 200,  type: 'pet', petTypeId: 'spirit_fox', desc: '速度暴击型 | 灵品保底(灵70%/仙27%/神3%)', image: 'Images/qstyle/shop-egg-fox-cut.webp' },
        { id: 'pet_egg_turtle',  name: '玄龟蛋',     jade: 200,  type: 'pet', petTypeId: 'mystic_turtle', desc: '防御生命型 | 灵品保底(灵70%/仙27%/神3%)', image: 'Images/qstyle/shop-egg-turtle-cut.webp' },
        { id: 'pet_egg_crow',    name: '火鸦蛋',     jade: 250,  type: 'pet', petTypeId: 'fire_crow', desc: '高攻型 | 灵品保底(灵70%/仙27%/神3%)', image: 'Images/qstyle/shop-egg-crow-cut.webp' },
        { id: 'pet_egg_butterfly', name: '冰蝶蛋',   jade: 250,  type: 'pet', petTypeId: 'ice_butterfly', desc: '暴击速度型 | 灵品保底(灵70%/仙27%/神3%)', image: 'Images/qstyle/shop-egg-butterfly-cut.webp' },
        { id: 'pet_egg_eagle',   name: '雷鹰蛋',     jade: 300,  type: 'pet', petTypeId: 'thunder_eagle', desc: '攻速兼备 | 灵品保底(灵70%/仙27%/神3%)', image: 'Images/qstyle/shop-egg-eagle-cut.webp' }
    ];

    // 获取商品列表
    getItems() {
        return JadeShop.SHOP_ITEMS;
    }

    // 获取当前仙玉余额
    getJadeBalance() {
        return this.game.persistentState?.resources?.jade || 0;
    }

    // 购买商品
    buyItem(itemId) {
        const item = JadeShop.SHOP_ITEMS.find(i => i.id === itemId);
        if (!item) {
            return { success: false, message: '商品不存在！' };
        }

        const jadeBalance = this.getJadeBalance();
        if (jadeBalance < item.jade) {
            return { success: false, message: `仙玉不足！需要${item.jade}仙玉，当前${jadeBalance}仙玉` };
        }

        // 装备箱：先校验生成前置条件再扣仙玉（与 reforgeEquipment 同一规则：任何校验失败都不能让已付的资源消失）
        if (item.type === 'equipment_box') {
            const check = this.checkEquipmentBoxReady();
            if (!check.ok) {
                return { success: false, message: check.message };
            }
        }

        // 扣除仙玉
        this.game.persistentState.resources.jade -= item.jade;

        // 根据类型发放商品
        let result = { success: true, message: `购买${item.name}成功！`, item: item };

        switch (item.type) {
            case 'equipment_box':
                const equipment = this.generateEquipmentBox(item.rarity);
                result.equipment = equipment;
                result.message = `购买${item.name}成功！获得：${equipment.rarityDisplayName} ${equipment.name}`;
                break;

            case 'item':
                if (item.item === 'breakthrough_stone') {
                    this.game.persistentState.resources.breakthroughStones =
                        (this.game.persistentState.resources.breakthroughStones || 0) + item.amount;
                    result.message = `购买${item.name}成功！突破石+${item.amount}`;
                }
                break;

            case 'exp':
                this.game.persistentState.player.exp =
                    (this.game.persistentState.player.exp || 0) + item.expAmount;
                result.message = `购买${item.name}成功！获得${item.expAmount}经验值`;
                // 检查升级
                if (this.game.checkLevelUp) {
                    this.game.checkLevelUp();
                }
                break;

            case 'reforge':
                // 重铸石放入背包，使用时选择装备
                if (!this.game.persistentState.player.consumables) {
                    this.game.persistentState.player.consumables = {};
                }
                this.game.persistentState.player.consumables.reforge_stone =
                    (this.game.persistentState.player.consumables.reforge_stone || 0) + 1;
                result.message = `购买${item.name}成功！可在背包中使用`;
                break;

            case 'fusion':
                // 合成石放入背包，合成装备时使用提高成功率
                if (!this.game.persistentState.player.consumables) {
                    this.game.persistentState.player.consumables = {};
                }
                this.game.persistentState.player.consumables.fusion_stone =
                    (this.game.persistentState.player.consumables.fusion_stone || 0) + 1;
                result.message = `购买${item.name}成功！合成装备时可使用`;
                break;

            case 'pet':
                if (this.game.petSystem) {
                    // 仙玉通道：灵品保底 + 仙品几率提高（灵70/仙27/神3）——充值价值锚点，与坊市灵石蛋（凡80/灵18/仙1.9/神0.1）分化
                    const petInstance = this.game.petSystem.createPetInstance(item.petTypeId, undefined, 'jade');
                    if (petInstance) {
                        this.game.petSystem.addPet(petInstance);
                        // 如果是第一只宠物，自动设置为出战
                        const pets = this.game.persistentState.player.pets;
                        if (pets.owned.length === 1) {
                            this.game.petSystem.setActivePet(petInstance.instanceId);
                        }
                        const qualityInfo = this.game.petSystem.constructor.QUALITIES[petInstance.quality || 0];
                        result = { success: true, message: `孵化成功！获得【${qualityInfo.name} ${petInstance.name}】！` };
                    }
                }
                break;
        }

        // 保存游戏
        if (this.game.saveGameState) {
            this.game.saveGameState();
        }

        return result;
    }

    /** 装备箱能否生成：只读校验，不改任何状态（buyItem 在扣仙玉之前调用） */
    checkEquipmentBoxReady() {
        if (!this.game.equipmentSystem) {
            return { ok: false, message: '装备系统未初始化，无法开启装备箱' };
        }
        const templates = this.game.metadata?.equipmentTemplates;
        if (!Array.isArray(templates) || templates.length === 0) {
            return { ok: false, message: '装备模板未配置，无法开启装备箱' };
        }
        if (typeof this.game.persistentState?.player?.realm?.currentRealm !== 'number') {
            return { ok: false, message: '角色境界数据异常，无法开启装备箱' };
        }
        return { ok: true };
    }

    // 生成保底品质装备箱
    generateEquipmentBox(rarity) {
        // 随机选择装备类型（走 equipmentSystem 的随机源：与掉落共用可注入的 PRNG）
        const templates = this.game.metadata.equipmentTemplates;
        const templateIndex = Math.floor(this.game.equipmentSystem.rand() * templates.length);
        const template = templates[templateIndex];
        const type = template.type;

        // 根据人物境界确定装备等级
        const realm = this.game.persistentState.player.realm;
        const equipmentLevel = realm.currentRealm + 1;

        // 使用装备系统的生成函数
        const equipment = this.game.equipmentSystem.generateEquipment(type, equipmentLevel, rarity);
        return equipment;
    }

    // 重铸装备：校验与属性重算在 EquipmentSystem（equipment.js::validateReforge / applyReforge）；这里只负责扣重铸石并保存
    reforgeEquipment(slot) {
        const equipmentSystem = this.game.equipmentSystem;
        if (!equipmentSystem) {
            return { success: false, message: '装备系统未初始化，无法重铸' };
        }

        // 只读校验（槽位有装备 / 有重铸石 / 模板与品质存在），全部通过后再扣，避免模板缺失时吞石头
        const prepared = equipmentSystem.validateReforge(slot);
        if (!prepared.ok) {
            return { success: false, message: prepared.message };
        }

        // 消耗重铸石（所有校验已通过）
        this.game.persistentState.player.consumables.reforge_stone -= 1;

        // 重新随机属性：全部走 EquipmentSystem（shuffle 是均匀洗牌；calculateStatsFromTemplate 是唯一属性公式入口）
        const result = equipmentSystem.applyReforge(slot, prepared);
        if (!result.success) return result;

        // 保存
        if (this.game.saveGameState) {
            this.game.saveGameState();
        }

        return result;
    }
}

// 挂载到全局（浏览器环境）
if (typeof window !== 'undefined') {
    window.JadeShop = JadeShop;
}

// 导出（Node/Vitest 环境）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { JadeShop };
}