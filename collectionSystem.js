// 图鉴系统模块 (collectionSystem.js)
// 敌人图鉴 + 装备图鉴，记录/查询/奖励检查

class CollectionSystem {
    /** 敌人图鉴单地图全解锁奖励（单一来源：发放逻辑和 UI 文案都读这里；UI 曾手写「灵木+100」和实际发放不一致） */
    static ENEMY_REWARD = { exp: 2500, herbs: 50, spiritStones: 100 };

    /** UI 文案：如「经验+2500，灵草+50，灵石+100」 */
    static describeEnemyReward() {
        return `经验+${this.ENEMY_REWARD.exp}，灵草+${this.ENEMY_REWARD.herbs}，灵石+${this.ENEMY_REWARD.spiritStones}`;
    }

    constructor(game) {
        this.game = game;
    }

    // 初始化（旧存档兼容）
    init() {
        if (!this.game.persistentState.collection) {
            this.game.persistentState.collection = {
                enemies: [],
                equipmentTypes: [],
                pets: [],
                rewardedCategories: []
            };
        }

        // 旧存档兼容：补pets字段
        if (!this.game.persistentState.collection.pets) {
            this.game.persistentState.collection.pets = [];
        }

        // 旧存档兼容：清掉图鉴里的脏条目（null / 重复项），否则进度按 length 计数会虚高
        if (typeof window !== 'undefined' && window.SaveMigration) {
            window.SaveMigration.sanitizeCollection(this.game.persistentState);
        } else if (Array.isArray(this.game.persistentState.collection.enemies)) {
            this.game.persistentState.collection.enemies = [...new Set(this.game.persistentState.collection.enemies.filter(k => typeof k === 'string' && k.trim() !== ''))];
        }

        // 已拥有的宠物自动记录到图鉴
        this._syncPetCollection();

        // ✅ 监听事件，自动记录图鉴
        if (typeof window !== 'undefined' && window.eventManager) {
            // 监听战斗胜利事件，自动记录敌人
            window.eventManager.on('battle:victory', (event) => {
                if (event.data && event.data.enemy) {
                    this.recordEnemy(event.data.enemy);
                }
            });

            console.log('✅ CollectionSystem事件监听已注册');
        }
    }

    // ==================== 敌人图鉴 ====================

    // 获取所有地图及其敌人列表（从元数据构建）
    // 2026-12-19（玩家 report「有怪物没有办法获取图鉴」+ 建议.md §3.2）：图鉴只列**真能生成**的 key。
    // 生成规则（map.js）：普通怪 = 三段池并集；精英只在左 / 中段；BOSS 只在右段。
    // 原来给每个 baseName 都生成 3 格 → 不在右段池的怪的 BOSS 格永远点不亮，约 68 格，「全图鉴奖励」数学上不可达。
    // 这里按同一规则推导（分段池取法 = map.js::getEnemyZonePool，未配 mapEnemyZones 时按 mapEnemyMapping 顺序三等分）。
    static zonePoolOf(mapEnemyMapping, mapEnemyZones, mapId, zone) {
        const all = (mapEnemyMapping && mapEnemyMapping[mapId]) || [];
        const zones = mapEnemyZones && mapEnemyZones[mapId];
        if (zones && zones[zone] && zones[zone].length) return zones[zone];
        if (!all.length) return all;
        const size = Math.ceil(all.length / 3);
        return all.slice(zone * size, (zone + 1) * size);
    }

    /**
     * 某张地图实际可生成的图鉴 key。按 mapEnemyMapping 顺序，每个 baseName 挨着列它的 普通 / 精英 / BOSS 格
     * （和旧版顺序一致，面板里同一个怪的几格挨着）；只在对应池里的才列：
     *   普通 = mapEnemyMapping 全集；精英 = 各章 左+中段池 并集；BOSS = 各章右段池 并集
     * 2026-12-19 章节化（mapChapter.js）：一张图有 N 章、每章一套三段池，取所有章的并集——
     * 原来洞穴 / 仙境右段只有 1 种怪，BOSS 格只有 1 个；章节轮换后每种怪都能在某一章当 BOSS，对应格才点得亮。
     * 未配 mapChapters 的图：用 mapEnemyZones（= 单章），行为不变。
     * @param {Object} [mapChapters] metadata.mapChapters（可选；不传 = 单章）
     */
    static reachableMapKeys(mapEnemyMapping, mapEnemyZones, mapId, mapChapters) {
        // 章节列表：配了 mapChapters 用它；否则单章 = mapEnemyZones（zonePoolOf 在未配时按 mapEnemyMapping 三等分，和 map.js::getEnemyZonePool 一致）
        const configured = !!(mapChapters && Array.isArray(mapChapters[mapId]) && mapChapters[mapId].length);
        const chapterList = configured ? mapChapters[mapId] : [{}];
        // 章节某段为空 = 该章该段没怪，不兜底（否则会把别的怪算成精英 / BOSS）
        const zonesOf = (c, z) => configured
            ? ((c && Array.isArray(c.zones) && Array.isArray(c.zones[z])) ? c.zones[z] : [])
            : CollectionSystem.zonePoolOf(mapEnemyMapping, mapEnemyZones, mapId, z);
        const eliteSet = new Set();
        const bossSet = new Set();
        for (const c of chapterList) {
            for (let z = 0; z < 3; z++) for (const n of zonesOf(c, z)) (z === 2 ? bossSet : eliteSet).add(n);
        }
        const all = (mapEnemyMapping && mapEnemyMapping[mapId]) || [];
        // 未配 mapEnemyMapping 时（不应发生）退化为三段并集
        const normal = all.length ? all : [...new Set([...eliteSet, ...bossSet])];
        const out = [];
        const push = (k) => { if (!out.includes(k)) out.push(k); };
        for (const n of normal) {
            push(n);
            if (eliteSet.has(n)) push(n + '_elite');
            if (bossSet.has(n)) push('BOSS' + n);
        }
        return out;
    }

    /** 某个副本实际可生成的图鉴 key：普通 = enemy_types，精英 = 整池（dungeon.js 精英从整池随机），BOSS = boss_type */
    static reachableDungeonKeys(dungeon) {
        const out = [];
        for (const n of (dungeon.enemy_types || [])) { out.push(n); out.push(n + '_elite'); }
        if (dungeon.boss_type) out.push('BOSS' + dungeon.boss_type);
        return out;
    }

    getEnemyCategories() {
        // 地图名在 questTemplateConfig.mapNames（game-metadata.js 里它嵌在 questTemplateConfig 内）；兼容旧 mock 的顶层 mapNames
        const mapNames = this.game.metadata.questTemplateConfig?.mapNames || this.game.metadata.mapNames || {};
        const mapEnemyMapping = this.game.metadata.mapEnemyMapping || {};
        const mapEnemyZones = this.game.metadata.mapEnemyZones || {};
        const mapChapters = this.game.metadata.mapChapters || {};
        const mapRealmReq = this.game.metadata.mapRealmRequirements || {};
        const categories = [];
        for (const mapId of Object.keys(mapEnemyMapping)) {
            categories.push({
                mapId,
                name: mapNames[mapId] || mapId,
                realm: mapRealmReq[mapId]?.realm ?? 0,
                realmName: mapRealmReq[mapId]?.name || '',
                enemyKeys: CollectionSystem.reachableMapKeys(mapEnemyMapping, mapEnemyZones, mapId, mapChapters)
            });
        }

        // 副本敌人分类
        const resourceDungeons = this.game.metadata.resourceDungeons || {};
        for (const [dungeonId, dungeon] of Object.entries(resourceDungeons)) {
            categories.push({
                mapId: dungeonId,
                name: dungeon.name || dungeonId,
                realm: -1,
                realmName: '副本',
                enemyKeys: CollectionSystem.reachableDungeonKeys(dungeon)
            });
        }

        return categories;
    }

    // 获取敌人图鉴总条目数
    getEnemyTotal() {
        const categories = this.getEnemyCategories();
        return categories.reduce((sum, cat) => sum + cat.enemyKeys.length, 0);
    }

    // 记录击杀敌人
    recordEnemy(enemy) {
        const collection = this.game.persistentState.collection;
        if (!collection) return;

        let key;
        if (enemy.isBoss) {
            key = 'BOSS' + enemy.baseName;
        } else if (enemy.isElite) {
            key = enemy.baseName + '_elite';
        } else {
            key = enemy.baseName;
        }

        if (!collection.enemies.includes(key)) {
            collection.enemies.push(key);
            this.checkAndGrantEnemyRewards();
        }
    }

    // 查询敌人是否已解锁
    isEnemyUnlocked(key) {
        return this.game.persistentState.collection?.enemies?.includes(key) || false;
    }

    // 获取敌人图鉴进度
    getEnemyProgress() {
        return {
            unlocked: (this.game.persistentState.collection?.enemies?.length) || 0,
            total: this.getEnemyTotal()
        };
    }

    // ==================== 装备图鉴 ====================

    // 获取装备分类列表（境界×品质）
    getEquipmentCategories() {
        const realmConfig = this.game.metadata.realmConfig || [];
        const rarities = this.game.metadata.equipmentRarities || [];
        const templates = this.game.metadata.equipmentTemplates || [];
        const categories = [];

        for (let realmIdx = 0; realmIdx < realmConfig.length; realmIdx++) {
            const realm = realmConfig[realmIdx];
            for (const rarity of rarities) {
                // 构建该分类下所有装备key
                const equipKeys = [];
                for (const template of templates) {
                    const suffixes = Array.isArray(template.nameSuffixes[0])
                        ? template.nameSuffixes[realmIdx]
                        : template.nameSuffixes;
                    if (suffixes) {
                        for (const suffix of suffixes) {
                            // ✅ 修改key格式，包含境界索引：${realmIdx}_${type}_${rarity}_${suffix}
                            equipKeys.push(`${realmIdx}_${template.type}_${rarity.name}_${suffix}`);
                        }
                    }
                }
                categories.push({
                    realmIdx,
                    realmName: realm.name,
                    rarity,
                    equipKeys
                });
            }
        }
        return categories;
    }

    // 获取装备图鉴总条目数
    getEquipmentTotal() {
        const categories = this.getEquipmentCategories();
        return categories.reduce((sum, cat) => sum + cat.equipKeys.length, 0);
    }

    // 记录获取装备
    recordEquipment(equipment) {
        const collection = this.game.persistentState.collection;
        if (!collection || !equipment) return;

        if (!equipment.type || !equipment.rarity) return;

        // ✅ 计算境界索引（从装备level推导）
        const realmIdx = equipment.level ? Math.max(0, equipment.level - 1) : 0;

        // ✅ 如果suffix为undefined，尝试从装备名称中提取
        let suffix = equipment.suffix;
        if (!suffix && equipment.name) {
            // 从装备名称中提取后缀（去除品质前缀后的部分）
            const rarityPrefixes = ['凡铁', '精钢', '百炼', '青铜', '白银', '寒铁', '青玉', '紫玉', '水晶', '龙泉', '紫金', '玄冰', '天蚕', '紫霄', '太乙', '天罡', '玄冥', '九天', '混元', '太虚', '两仪', '鸿蒙', '混沌', '须弥', '造化'];
            let name = equipment.name;
            for (const prefix of rarityPrefixes) {
                if (name.startsWith(prefix)) {
                    name = name.substring(prefix.length);
                    break;
                }
            }
            suffix = name;
        }

        if (!suffix) return;

        // ✅ 修改key格式，包含境界索引：${realmIdx}_${type}_${rarity}_${suffix}
        const key = `${realmIdx}_${equipment.type}_${equipment.rarity}_${suffix}`;
        if (!collection.equipmentTypes.includes(key)) {
            collection.equipmentTypes.push(key);
            this.checkAndGrantEquipmentRewards();
        }
    }

    // 查询装备是否已解锁
    isEquipmentUnlocked(key) {
        return this.game.persistentState.collection?.equipmentTypes?.includes(key) || false;
    }

    // 获取装备图鉴进度
    getEquipmentProgress() {
        return {
            unlocked: (this.game.persistentState.collection?.equipmentTypes?.length) || 0,
            total: this.getEquipmentTotal()
        };
    }

    // ==================== 奖励系统 ====================

    // 检查并发放敌人图鉴奖励（按地图分类全解锁）
    checkAndGrantEnemyRewards() {
        const collection = this.game.persistentState.collection;
        if (!collection) return;

        const categories = this.getEnemyCategories();
        for (const cat of categories) {
            const rewardKey = `enemy_${cat.mapId}`;
            if (collection.rewardedCategories.includes(rewardKey)) continue;

            const allUnlocked = cat.enemyKeys.every(key => collection.enemies.includes(key));
            if (!allUnlocked) continue;

            // 发放奖励（数值见 ENEMY_REWARD）
            const reward = CollectionSystem.ENEMY_REWARD;
            collection.rewardedCategories.push(rewardKey);
            this.game.addBattleLog(`[图鉴] ${cat.name} 全解锁奖励：${CollectionSystem.describeEnemyReward()}！`);

            // 增加经验
            if (this.game.persistentState.player) {
                this.game.persistentState.player.exp = (this.game.persistentState.player.exp || 0) + reward.exp;
            }
            // 增加资源（v2.0资源系统统一 - 删除wood，改为有用资源）
            if (this.game.persistentState.resources) {
                this.game.persistentState.resources.herbs = (this.game.persistentState.resources.herbs || 0) + reward.herbs;
                this.game.persistentState.resources.spiritStones = (this.game.persistentState.resources.spiritStones || 0) + reward.spiritStones;
            }
        }
    }

    // 检查并发放装备图鉴奖励（按境界×品质分类全解锁）
    checkAndGrantEquipmentRewards() {
        const collection = this.game.persistentState.collection;
        if (!collection) return;

        const categories = this.getEquipmentCategories();
        for (const cat of categories) {
            const rewardKey = `equipment_${cat.realmIdx}_${cat.rarity.name}`;
            if (collection.rewardedCategories.includes(rewardKey)) continue;

            const allUnlocked = cat.equipKeys.every(key => collection.equipmentTypes.includes(key));
            if (!allUnlocked) continue;

            // 发放奖励：对应境界保底品质装备箱×1
            collection.rewardedCategories.push(rewardKey);
            this.game.addBattleLog(`[图鉴] ${cat.realmName}境·${cat.rarity.displayName}品质 全解锁奖励：保底${cat.rarity.displayName}装备箱×1！`);

            // 生成一件对应境界和品质的装备（itemLevel 不传 → 玩家当前总等级：图鉴奖励给一件「现在这个等级」的装备，
            // 不是图鉴对应境界的起点等级——否则高境界玩家领奖拿到的是低等级数值）
            const level = cat.realmIdx + 1;
            const templates = this.game.metadata.equipmentTemplates;
            if (templates && templates.length > 0) {
                const templateIdx = Math.floor(CombatEngine.rand() * templates.length);
                const equipment = this.game.equipmentSystem.generateEquipment(
                    templates[templateIdx].type, level, cat.rarity.name
                );
                // 放入背包
                if (!Array.isArray(this.game.persistentState.player.inventory)) {
                    this.game.persistentState.player.inventory = [];
                }
                this.game.persistentState.player.inventory.push(equipment);
                this.game.addBattleLog(`[图鉴] 获得保底装备：${equipment.rarityDisplayName} ${equipment.name}`);
            }
        }
    }

    // 查询分类是否已领奖
    isCategoryRewarded(categoryKey) {
        return this.game.persistentState.collection?.rewardedCategories?.includes(categoryKey) || false;
    }

    // ==================== 宠物图鉴 ====================

    /**
     * 同步已有宠物到图鉴（启动时调用）
     */
    _syncPetCollection() {
        const pets = this.game.persistentState?.player?.pets?.owned || [];
        for (const pet of pets) {
            this.recordPet(pet);
        }
    }

    /**
     * 记录宠物到图鉴（按 typeId 记录）
     */
    recordPet(petInstance) {
        const collection = this.game.persistentState.collection;
        if (!collection || !petInstance?.typeId) return;

        // key格式：petTypeId_quality，如 spirit_fox_2
        const key = `${petInstance.typeId}_${petInstance.quality || 0}`;
        if (!collection.pets.includes(key)) {
            collection.pets.push(key);
            this.checkAndGrantPetRewards();
        }
    }

    /**
     * 查询宠物是否已解锁
     */
    isPetUnlocked(typeId, quality) {
        const key = `${typeId}_${quality || 0}`;
        return this.game.persistentState.collection?.pets?.includes(key) || false;
    }

    /**
     * 获取宠物图鉴进度
     */
    getPetProgress() {
        const petTypes = this.game.metadata.petTypes || [];
        const qualities = 4; // 凡/灵/仙/神
        const total = petTypes.length * qualities;
        const unlocked = this.game.persistentState.collection?.pets?.length || 0;
        return { unlocked, total };
    }

    /**
     * 灵兽图鉴收集加成（2026-12-29 灵兽园玩法）：每解锁一个「种类全品质」组合 → 全体灵兽攻击 / 生命 +3%。
     * 5 种 × 4 品质全收集 = 5 组合 = +15% 攻 / +15% 血，上限温和（灵兽总战力占比不高，见 getPetStats 接线）。
     * 只读、无副作用；图鉴 key 结构 `${typeId}_${quality}`。
     * @returns {{groups: number, atkPct: number, hpPct: number}}
     */
    getPetCodexBonus() {
        const petTypes = this.game.metadata.petTypes || [];
        const collection = this.game.persistentState.collection;
        let groups = 0;
        for (const petType of petTypes) {
            if ([0, 1, 2, 3].every(q => collection?.pets?.includes(`${petType.id}_${q}`))) groups++;
        }
        return { groups, atkPct: groups * 0.03, hpPct: groups * 0.03 };
    }

    /**
     * 检查并发放宠物图鉴奖励
     */
    checkAndGrantPetRewards() {
        const collection = this.game.persistentState.collection;
        if (!collection) return;

        const petTypes = this.game.metadata.petTypes || [];

        // 收集全部种类奖励
        for (const petType of petTypes) {
            const rewardKey = `pet_all_${petType.id}`;
            if (collection.rewardedCategories.includes(rewardKey)) continue;

            // 检查该种类是否4个品质都收集齐
            const allCollected = [0, 1, 2, 3].every(q => collection.pets.includes(`${petType.id}_${q}`));
            if (!allCollected) continue;

            collection.rewardedCategories.push(rewardKey);
            this.game.addBattleLog(`[图鉴] ${petType.name}全品质收集完成！奖励：仙玉+200，突破石+10`);

            if (this.game.persistentState.resources) {
                this.game.persistentState.resources.jade = (this.game.persistentState.resources.jade || 0) + 200;
                this.game.persistentState.resources.breakthroughStones =
                    (this.game.persistentState.resources.breakthroughStones || 0) + 10;
            }
        }
    }
}

// 挂载到全局（浏览器环境）
if (typeof window !== 'undefined') {
    window.CollectionSystem = CollectionSystem;
}

// 导出（Node/Vitest 环境）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CollectionSystem };
}
