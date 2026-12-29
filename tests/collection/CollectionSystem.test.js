/**
 * collectionSystem.js —— 真实 CollectionSystem：图鉴记录 / 查询 / 奖励
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。
 * 2026-12-16 之前按主题拆成 CollectionSystem.test.js + regression/dungeonEnemy.test.js + regression/equipmentCollection.test.js，现合并。
 *
 * 这里锁住的历史 bug（都用真实 CollectionSystem，mock 只造数据）：
 *   1. 副本里的敌人不进图鉴（记录入口只在地图战斗）
 *   2. 不同境界同名装备在图鉴里互相覆盖（key 格式改为 ${realmIdx}_${type}_${rarity}_${suffix}）
 *
 * 分块：基础记录 / 查询 / 奖励 ｜ 副本敌人图鉴 ｜ 装备图鉴 key
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CollectionSystem } from '../../collectionSystem.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import { createMockGame, createTestEquipment, createTestEnemy } from '../utils/TestHelper.js';

// collectionSystem.js 裸引用 CombatEngine.rand()（浏览器全局）；宿主 ESM 下挂 globalThis 供其解析
if (!globalThis.CombatEngine) globalThis.CombatEngine = CombatEngine;

// ==================== 来源：CollectionSystem.test.js ====================
/**
 * CollectionSystem 单元测试
 * 测试图鉴系统的记录、查询和奖励功能
 */
describe('CollectionSystem', () => {
    let game;
    let collectionSystem;

    beforeEach(() => {
        game = createMockGame();
        collectionSystem = new CollectionSystem(game);
        collectionSystem.init();
    });

    // ==================== 敌人图鉴测试 ====================

    describe('敌人图鉴', () => {
        describe('init() - 旧存档兼容', () => {
            it('清掉图鉴里的脏条目（null 等），进度计数不虚高', () => {
                game.persistentState.collection.enemies.push('雪原狼', null, undefined);
                collectionSystem.init();
                expect(game.persistentState.collection.enemies).toEqual(['雪原狼']);
                expect(collectionSystem.getEnemyProgress().unlocked).toBe(1);
            });
        });

        describe('recordEnemy() - 记录敌人', () => {
            it('应该记录普通敌人', () => {
                const enemy = createTestEnemy({
                    baseName: 'testEnemy',
                    isElite: false,
                    isBoss: false
                });

                collectionSystem.recordEnemy(enemy);

                expect(game.persistentState.collection.enemies).toContain('testEnemy');
            });

            it('应该记录精英敌人', () => {
                const enemy = createTestEnemy({
                    baseName: 'testEnemy',
                    isElite: true,
                    isBoss: false
                });

                collectionSystem.recordEnemy(enemy);

                expect(game.persistentState.collection.enemies).toContain('testEnemy_elite');
            });

            it('应该记录Boss敌人', () => {
                const enemy = createTestEnemy({
                    baseName: 'testBoss',
                    isElite: false,
                    isBoss: true
                });

                collectionSystem.recordEnemy(enemy);

                expect(game.persistentState.collection.enemies).toContain('BOSStestBoss');
            });

            it('不应该重复记录相同敌人', () => {
                const enemy = createTestEnemy({ baseName: 'testEnemy' });

                collectionSystem.recordEnemy(enemy);
                collectionSystem.recordEnemy(enemy);
                collectionSystem.recordEnemy(enemy);

                const count = game.persistentState.collection.enemies.filter(e => e === 'testEnemy').length;
                expect(count).toBe(1);
            });
        });

        describe('isEnemyUnlocked() - 查询敌人解锁状态', () => {
            it('应该返回true如果敌人已解锁', () => {
                game.persistentState.collection.enemies.push('testEnemy');

                expect(collectionSystem.isEnemyUnlocked('testEnemy')).toBe(true);
            });

            it('应该返回false如果敌人未解锁', () => {
                expect(collectionSystem.isEnemyUnlocked('testEnemy')).toBe(false);
            });
        });

        describe('getEnemyCategories() - 地图名（2026-12-17 线上 bug：地图 id 漏到图鉴 UI）', () => {
            it('地图名从 metadata.questTemplateConfig.mapNames 取（真实 game-metadata.js 里 mapNames 嵌在 questTemplateConfig 内，不是顶层）', () => {
                game.metadata.questTemplateConfig = { mapNames: { map1: '仙侠山峰', map2: '仙侠海滩' } };
                delete game.metadata.mapNames;   // 真实 metadata 没有顶层 mapNames
                const categories = collectionSystem.getEnemyCategories();
                expect(categories.find(c => c.mapId === 'map1').name).toBe('仙侠山峰');
                expect(categories.find(c => c.mapId === 'map2').name).toBe('仙侠海滩');
            });

            it('两处都没有时回落到 mapId（不崩）', () => {
                delete game.metadata.mapNames;
                game.metadata.questTemplateConfig = {};
                const categories = collectionSystem.getEnemyCategories();
                expect(categories.find(c => c.mapId === 'map1').name).toBe('map1');
            });

            it('顶层 mapNames（旧 mock 结构）仍兼容', () => {
                game.metadata.mapNames = { map1: '顶层名' };
                game.metadata.questTemplateConfig = {};
                expect(collectionSystem.getEnemyCategories().find(c => c.mapId === 'map1').name).toBe('顶层名');
            });
        });

        // 2026-12-19 玩家 report「有怪物没有办法获取图鉴」+ 建议.md §3.2：
        // 原来给每个 baseName 生成 普通 / _elite / BOSS 三条 key，但精英只在左 / 中段出、BOSS 只在右段出，
        // 不在右段池的怪永远点不亮 BOSS 格 → 「全图鉴奖励」数学上不可达。
        // 修法（方案 2「按实际生成表生成 key」）：图鉴只列真能生成的 key。
        describe('getEnemyCategories() - key ⊆ 实际可生成集合（建议.md §3.2 规则 bug）', () => {
            const ZONES = { map1: [['enemy1'], ['enemy2'], ['enemy3']] };

            it('配了 mapEnemyZones：普通 = 三段并集，精英 = 左 + 中段，BOSS = 右段', () => {
                game.metadata.mapEnemyMapping = { map1: ['enemy1', 'enemy2', 'enemy3'] };
                game.metadata.mapEnemyZones = ZONES;
                const keys = collectionSystem.getEnemyCategories().find(c => c.mapId === 'map1').enemyKeys;
                expect(keys).toEqual([
                    'enemy1', 'enemy1_elite',            // 左段：普通 + 精英
                    'enemy2', 'enemy2_elite',            // 中段：普通 + 精英
                    'enemy3', 'BOSSenemy3'               // 右段：普通 + BOSS（右段的怪不会是精英）
                ]);
            });

            it('不在右段池的怪不再有 BOSS 格（原来 map1 三个怪各有 BOSS 格，其中 2 个永远点不亮）', () => {
                game.metadata.mapEnemyMapping = { map1: ['enemy1', 'enemy2', 'enemy3'] };
                game.metadata.mapEnemyZones = ZONES;
                const keys = collectionSystem.getEnemyCategories().find(c => c.mapId === 'map1').enemyKeys;
                expect(keys).not.toContain('BOSSenemy1');
                expect(keys).not.toContain('BOSSenemy2');
                expect(keys).not.toContain('enemy3_elite');
            });

            it('未配 mapEnemyZones：按 mapEnemyMapping 顺序三等分（和 map.js::getEnemyZonePool 兜底同一规则）', () => {
                game.metadata.mapEnemyMapping = { map1: ['enemy1', 'enemy2', 'enemy3', 'enemy4', 'enemy5', 'enemy6'] };
                delete game.metadata.mapEnemyZones;
                const keys = collectionSystem.getEnemyCategories().find(c => c.mapId === 'map1').enemyKeys;
                // size = ceil(6/3) = 2 → 左 [enemy1, enemy2] / 中 [enemy3, enemy4] / 右 [enemy5, enemy6]
                expect(keys.filter(k => k.startsWith('BOSS'))).toEqual(['BOSSenemy5', 'BOSSenemy6']);
                expect(keys.filter(k => k.endsWith('_elite'))).toEqual(['enemy1_elite', 'enemy2_elite', 'enemy3_elite', 'enemy4_elite']);
            });

            it('怪物分散在多段（同一 baseName 既在左段也在右段）时 普通 / 精英 / BOSS 三格都保留，且不重复', () => {
                game.metadata.mapEnemyMapping = { map1: ['enemy1', 'enemy2'] };
                game.metadata.mapEnemyZones = { map1: [['enemy1'], ['enemy2'], ['enemy1', 'enemy2']] };
                const keys = collectionSystem.getEnemyCategories().find(c => c.mapId === 'map1').enemyKeys;
                expect(keys).toEqual(['enemy1', 'enemy1_elite', 'BOSSenemy1', 'enemy2', 'enemy2_elite', 'BOSSenemy2']);
                expect(new Set(keys).size).toBe(keys.length);
            });

            it('副本：普通 = enemy_types，精英 = 整池（精英改成随机后 enemy_types[1..] 的精英也可达），BOSS = boss_type', () => {
                game.metadata.resourceDungeons = { d1: { name: '矿洞', enemy_types: ['矿石怪', '石巨人'], boss_type: '熔岩巨人' } };
                const keys = collectionSystem.getEnemyCategories().find(c => c.mapId === 'd1').enemyKeys;
                expect(keys).toEqual(['矿石怪', '矿石怪_elite', '石巨人', '石巨人_elite', 'BOSS熔岩巨人']);
            });

            it('老存档里已有的 key 全部仍合法（不丢进度）：map1 原 3 怪 × 3 = 9 格，新版是它的子集', () => {
                game.metadata.mapEnemyMapping = { map1: ['enemy1', 'enemy2', 'enemy3'] };
                game.metadata.mapEnemyZones = ZONES;
                const keys = new Set(collectionSystem.getEnemyCategories().find(c => c.mapId === 'map1').enemyKeys);
                const oldKeys = ['enemy1', 'enemy1_elite', 'BOSSenemy1', 'enemy2', 'enemy2_elite', 'BOSSenemy2', 'enemy3', 'enemy3_elite', 'BOSSenemy3'];
                for (const k of keys) expect(oldKeys).toContain(k);
                expect(keys.size).toBeLessThan(oldKeys.length);
            });
        });

        describe('getEnemyProgress() - 获取敌人图鉴进度', () => {
            it('应该返回正确的进度统计', () => {
                game.persistentState.collection.enemies = ['enemy1', 'enemy2', 'enemy3'];

                const progress = collectionSystem.getEnemyProgress();

                expect(progress.unlocked).toBe(3);
                expect(progress.total).toBeGreaterThan(0);
            });
        });
    });

    // ==================== 装备图鉴测试 ====================

    describe('装备图鉴', () => {
        describe('recordEquipment() - 记录装备', () => {
            it('应该记录装备并生成正确的key（包含境界索引）', () => {
                const equipment = createTestEquipment({
                    type: 'weapon',
                    rarity: 'gold',
                    level: 1, // realmIdx = 0
                    name: '青铜铁剑',
                    suffix: '铁剑'
                });

                collectionSystem.recordEquipment(equipment);

                expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_铁剑');
            });

            it('应该正确区分不同境界的同名装备', () => {
                const equip1 = createTestEquipment({
                    type: 'weapon',
                    rarity: 'gold',
                    level: 1, // realmIdx = 0
                    suffix: '铁剑'
                });

                const equip2 = createTestEquipment({
                    type: 'weapon',
                    rarity: 'gold',
                    level: 2, // realmIdx = 1
                    suffix: '铁剑'
                });

                collectionSystem.recordEquipment(equip1);
                collectionSystem.recordEquipment(equip2);

                expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_铁剑');
                expect(game.persistentState.collection.equipmentTypes).toContain('1_weapon_gold_铁剑');
            });

            it('应该从装备名称中提取后缀（当suffix字段为undefined时）', () => {
                const equipment = createTestEquipment({
                    type: 'weapon',
                    rarity: 'gold',
                    level: 1,
                    name: '青铜铁剑',
                    suffix: undefined // suffix字段缺失
                });

                collectionSystem.recordEquipment(equipment);

                expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_铁剑');
            });

            it('应该支持各种品质前缀提取', () => {
                const testCases = [
                    { name: '凡铁铁剑', expected: '铁剑' },
                    { name: '精钢钢刀', expected: '钢刀' },
                    { name: '百炼木枪', expected: '木枪' },
                    { name: '青铜石斧', expected: '石斧' },
                    { name: '白银木杖', expected: '木杖' }
                ];

                testCases.forEach(({ name, expected }) => {
                    const equipment = createTestEquipment({
                        type: 'weapon',
                        rarity: 'gold',
                        level: 1,
                        name: name,
                        suffix: undefined
                    });

                    collectionSystem.recordEquipment(equipment);
                });

                expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_铁剑');
                expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_钢刀');
                expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_木枪');
            });

            it('不应该重复记录相同装备', () => {
                const equipment = createTestEquipment({
                    type: 'weapon',
                    rarity: 'gold',
                    level: 1,
                    suffix: '铁剑'
                });

                collectionSystem.recordEquipment(equipment);
                collectionSystem.recordEquipment(equipment);
                collectionSystem.recordEquipment(equipment);

                const count = game.persistentState.collection.equipmentTypes.filter(
                    e => e === '0_weapon_gold_铁剑'
                ).length;
                expect(count).toBe(1);
            });

            it('应该忽略无效的装备对象', () => {
                collectionSystem.recordEquipment(null);
                collectionSystem.recordEquipment({});
                collectionSystem.recordEquipment({ type: 'weapon' }); // 缺少rarity
                collectionSystem.recordEquipment({ rarity: 'gold' }); // 缺少type

                expect(game.persistentState.collection.equipmentTypes).toHaveLength(0);
            });
        });

        describe('isEquipmentUnlocked() - 查询装备解锁状态', () => {
            it('应该返回true如果装备已解锁', () => {
                game.persistentState.collection.equipmentTypes.push('0_weapon_gold_铁剑');

                expect(collectionSystem.isEquipmentUnlocked('0_weapon_gold_铁剑')).toBe(true);
            });

            it('应该返回false如果装备未解锁', () => {
                expect(collectionSystem.isEquipmentUnlocked('0_weapon_gold_铁剑')).toBe(false);
            });
        });

        describe('getEquipmentProgress() - 获取装备图鉴进度', () => {
            it('应该返回正确的进度统计', () => {
                game.persistentState.collection.equipmentTypes = [
                    '0_weapon_gold_铁剑',
                    '0_weapon_gold_钢刀',
                    '1_weapon_gold_铁剑'
                ];

                const progress = collectionSystem.getEquipmentProgress();

                expect(progress.unlocked).toBe(3);
                expect(progress.total).toBeGreaterThan(0);
            });
        });
    });

    // ==================== 奖励系统测试 ====================

    describe('奖励系统', () => {
        describe('checkAndGrantEnemyRewards() - 敌人图鉴奖励', () => {
            it('应该在地图全解锁时发放奖励', () => {
                // 获取第一个地图的所有敌人
                const categories = collectionSystem.getEnemyCategories();
                const firstCategory = categories[0];

                // 解锁该地图所有敌人
                firstCategory.enemyKeys.forEach(key => {
                    game.persistentState.collection.enemies.push(key);
                });

                collectionSystem.checkAndGrantEnemyRewards();

                const rewardKey = `enemy_${firstCategory.mapId}`;
                expect(game.persistentState.collection.rewardedCategories).toContain(rewardKey);
                expect(game.addBattleLog).toHaveBeenCalled();
            });

            describe('敌人图鉴奖励描述（2026-12-17 线上 bug：UI 写「灵木+100」，实际发「灵草+50，灵石+100」）', () => {
            it('CollectionSystem.ENEMY_REWARD 是单一来源；checkAndGrantEnemyRewards 按它发放', () => {
                const r = CollectionSystem.ENEMY_REWARD;
                expect(r).toEqual({ exp: 2500, herbs: 50, spiritStones: 100 });
                const categories = collectionSystem.getEnemyCategories();
                categories[0].enemyKeys.forEach(key => game.persistentState.collection.enemies.push(key));
                game.persistentState.resources = { herbs: 0, spiritStones: 0 };
                game.persistentState.player = { ...(game.persistentState.player || {}), exp: 0 };
                collectionSystem.checkAndGrantEnemyRewards();
                expect(game.persistentState.player.exp).toBe(r.exp);
                expect(game.persistentState.resources.herbs).toBe(r.herbs);
                expect(game.persistentState.resources.spiritStones).toBe(r.spiritStones);
            });

            it('describeEnemyReward() 给 UI 用的文案和实际发放一致', () => {
                const txt = CollectionSystem.describeEnemyReward();
                expect(txt).toContain('经验+2500');
                expect(txt).toContain('灵草+50');
                expect(txt).toContain('灵石+100');
                expect(txt).not.toContain('灵木');
            });
        });

            it('不应该重复发放奖励', () => {
                const categories = collectionSystem.getEnemyCategories();
                const firstCategory = categories[0];

                firstCategory.enemyKeys.forEach(key => {
                    game.persistentState.collection.enemies.push(key);
                });

                collectionSystem.checkAndGrantEnemyRewards();
                collectionSystem.checkAndGrantEnemyRewards(); // 第二次调用

                const rewardKey = `enemy_${firstCategory.mapId}`;
                const rewardCount = game.persistentState.collection.rewardedCategories.filter(
                    r => r === rewardKey
                ).length;
                expect(rewardCount).toBe(1);
            });
        });

        describe('checkAndGrantEquipmentRewards() - 装备图鉴奖励', () => {
            it('应该在境界×品质分类全解锁时发放奖励', () => {
                // 获取第一个分类
                const categories = collectionSystem.getEquipmentCategories();
                const firstCategory = categories[0];

                // 解锁该分类所有装备
                firstCategory.equipKeys.forEach(key => {
                    game.persistentState.collection.equipmentTypes.push(key);
                });

                collectionSystem.checkAndGrantEquipmentRewards();

                const rewardKey = `equipment_${firstCategory.realmIdx}_${firstCategory.rarity.name}`;
                expect(game.persistentState.collection.rewardedCategories).toContain(rewardKey);
                expect(game.addBattleLog).toHaveBeenCalled();
            });
        });

        describe('isCategoryRewarded() - 查询分类奖励状态', () => {
            it('应该返回true如果分类已领奖', () => {
                game.persistentState.collection.rewardedCategories.push('test_category');

                expect(collectionSystem.isCategoryRewarded('test_category')).toBe(true);
            });

            it('应该返回false如果分类未领奖', () => {
                expect(collectionSystem.isCategoryRewarded('test_category')).toBe(false);
            });
        });
    });

    // ==================== 事件监听测试 ====================

    describe('事件监听', () => {
        it('应该监听battle:victory事件并自动记录敌人', () => {
            const mockEventManager = {
                on: vi.fn()
            };

            // 模拟全局eventManager
            global.window = { eventManager: mockEventManager };

            const newCollectionSystem = new CollectionSystem(game);
            newCollectionSystem.init();

            expect(mockEventManager.on).toHaveBeenCalledWith('battle:victory', expect.any(Function));

            delete global.window;
        });
    });
});

// ==================== 来源：dungeonEnemy.test.js ====================
/**
 * 副本敌人图鉴记录回归测试
 * 测试副本战斗胜利后敌人记录到图鉴的功能
 *
 * Bug历史：
 * 副本敌人没有记录到图鉴 - 修复：dungeon.js的onBattleVictory()添加battle:victory事件发射
 */
describe('副本敌人图鉴记录回归测试', () => {
    let game;
    let collectionSystem;

    beforeEach(() => {
        game = createMockGame();
        collectionSystem = new CollectionSystem(game);
        collectionSystem.init();
    });

    // ==================== Bug修复：副本敌人应该记录到图鉴 ====================

    describe('Bug修复：副本敌人应该正确记录', () => {
        it('应该记录普通敌人', () => {
            const enemy = createTestEnemy({
                baseName: 'testDungeonEnemy',
                isElite: false,
                isBoss: false
            });

            collectionSystem.recordEnemy(enemy);

            expect(game.persistentState.collection.enemies).toContain('testDungeonEnemy');
        });

        it('应该记录副本精英敌人', () => {
            const eliteEnemy = createTestEnemy({
                baseName: 'eliteMonster',
                isElite: true,
                isBoss: false
            });

            collectionSystem.recordEnemy(eliteEnemy);

            expect(game.persistentState.collection.enemies).toContain('eliteMonster_elite');
        });

        it('应该记录副本Boss', () => {
            const bossEnemy = createTestEnemy({
                baseName: 'dungeonBoss',
                isElite: false,
                isBoss: true
            });

            collectionSystem.recordEnemy(bossEnemy);

            expect(game.persistentState.collection.enemies).toContain('BOSSdungeonBoss');
        });

        it('不应该重复记录相同敌人', () => {
            const enemy = createTestEnemy({ baseName: 'testMob' });

            collectionSystem.recordEnemy(enemy);
            collectionSystem.recordEnemy(enemy);
            collectionSystem.recordEnemy(enemy);

            const count = game.persistentState.collection.enemies.filter(e => e === 'testMob').length;
            expect(count).toBe(1);
        });
    });

    // ==================== 场景测试 ====================

    describe('场景测试：各种副本战斗场景', () => {
        it('普通副本应该记录普通敌人', () => {
            const normalEnemy = createTestEnemy({
                baseName: 'normalMob',
                isElite: false,
                isBoss: false
            });

            collectionSystem.recordEnemy(normalEnemy);

            expect(collectionSystem.isEnemyUnlocked('normalMob')).toBe(true);
        });

        it('精英副本应该记录精英敌人', () => {
            const eliteEnemy = createTestEnemy({
                baseName: 'eliteMob',
                isElite: true,
                isBoss: false
            });

            collectionSystem.recordEnemy(eliteEnemy);

            expect(collectionSystem.isEnemyUnlocked('eliteMob_elite')).toBe(true);
        });

        it('Boss副本应该记录Boss敌人', () => {
            const bossEnemy = createTestEnemy({
                baseName: 'bossMob',
                isElite: false,
                isBoss: true
            });

            collectionSystem.recordEnemy(bossEnemy);

            expect(collectionSystem.isEnemyUnlocked('BOSSbossMob')).toBe(true);
        });
    });

    // ==================== 集成测试 ====================

    describe('集成测试：完整的副本战斗流程', () => {
        it('连续战斗多个敌人应该全部记录', () => {
            const enemies = [
                createTestEnemy({ baseName: 'mob1', isElite: false, isBoss: false }),
                createTestEnemy({ baseName: 'mob2', isElite: false, isBoss: false }),
                createTestEnemy({ baseName: 'elite1', isElite: true, isBoss: false }),
                createTestEnemy({ baseName: 'boss1', isElite: false, isBoss: true })
            ];

            enemies.forEach(enemy => {
                collectionSystem.recordEnemy(enemy);
            });

            expect(collectionSystem.isEnemyUnlocked('mob1')).toBe(true);
            expect(collectionSystem.isEnemyUnlocked('mob2')).toBe(true);
            expect(collectionSystem.isEnemyUnlocked('elite1_elite')).toBe(true);
            expect(collectionSystem.isEnemyUnlocked('BOSSboss1')).toBe(true);
        });
    });
});

// ==================== 来源：equipmentCollection.test.js ====================
/**
 * 装备图鉴记录回归测试
 * 测试装备图鉴记录功能的bug修复
 *
 * Bug历史：
 * 1. 黄金品质装备不显示 - 修复：metadata中rarity name从"spiritStones"改为"gold"
 * 2. 装备suffix字段undefined - 修复：从装备名称中提取后缀
 * 3. 不同境界同名装备冲突 - 修复：key格式改为${realmIdx}_${type}_${rarity}_${suffix}
 */
describe('装备图鉴记录回归测试', () => {
    let game;
    let collectionSystem;

    beforeEach(() => {
        game = createMockGame();
        collectionSystem = new CollectionSystem(game);
        collectionSystem.init();
    });

    // ==================== Bug 1: 黄金品质装备不显示 ====================

    describe('Bug修复：黄金品质装备应该正确记录', () => {
        it('应该记录rarity为"gold"的装备', () => {
            const equipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                suffix: '铁剑'
            });

            collectionSystem.recordEquipment(equipment);

            const key = game.persistentState.collection.equipmentTypes[0];
            expect(key).toContain('gold');
            expect(key).toBe('0_weapon_gold_铁剑');
        });

        it('黄金装备应该被isEquipmentUnlocked()正确识别', () => {
            const equipment = createTestEquipment({
                type: 'spiritTreasure',
                rarity: 'gold',
                level: 1,
                suffix: '铁钟'
            });

            collectionSystem.recordEquipment(equipment);

            expect(collectionSystem.isEquipmentUnlocked('0_spiritTreasure_gold_铁钟')).toBe(true);
        });

        it('黄金装备应该能够触发图鉴奖励', () => {
            // 模拟完整的武者境界黄金品质装备收集
            const categories = collectionSystem.getEquipmentCategories();
            const wuzheGoldCategory = categories.find(
                cat => cat.realmIdx === 0 && cat.rarity.name === 'gold'
            );

            wuzheGoldCategory.equipKeys.forEach(key => {
                game.persistentState.collection.equipmentTypes.push(key);
            });

            collectionSystem.checkAndGrantEquipmentRewards();

            const rewardKey = `equipment_0_gold`;
            expect(collectionSystem.isCategoryRewarded(rewardKey)).toBe(true);
        });
    });

    // ==================== Bug 2: 装备suffix字段undefined ====================

    describe('Bug修复：suffix字段undefined时应该从名称提取', () => {
        it('应该从"青铜铁剑"提取"铁剑"', () => {
            const equipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                name: '青铜铁剑',
                suffix: undefined
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_铁剑');
        });

        it('应该从"凡铁布冠"提取"布冠"', () => {
            const equipment = createTestEquipment({
                type: 'helmet',
                rarity: 'white',
                level: 1,
                name: '凡铁布冠',
                suffix: undefined
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('0_helmet_white_布冠');
        });

        it('应该从"精钢木珠"提取"木珠"', () => {
            const equipment = createTestEquipment({
                type: 'spiritTreasure',
                rarity: 'blue',
                level: 1,
                name: '精钢木珠',
                suffix: undefined
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('0_spiritTreasure_blue_木珠');
        });

        it('应该从"白银木杖"提取"木杖"', () => {
            const equipment = createTestEquipment({
                type: 'magicArtifact',
                rarity: 'rainbow',
                level: 1,
                name: '白银木杖',
                suffix: undefined
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('0_magicArtifact_rainbow_木杖');
        });

        it('如果suffix存在，应该优先使用suffix', () => {
            const equipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                name: '青铜铁剑',
                suffix: '自定义后缀'
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_自定义后缀');
        });
    });

    // ==================== Bug 3: 不同境界同名装备冲突 ====================

    describe('Bug修复：不同境界同名装备应该区分', () => {
        it('武者境界(level=1)的铁剑应该使用realmIdx=0', () => {
            const equipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                suffix: '铁剑'
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('0_weapon_gold_铁剑');
        });

        it('练气境界(level=2)的铁剑应该使用realmIdx=1', () => {
            const equipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 2,
                suffix: '铁剑'
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('1_weapon_gold_铁剑');
        });

        it('筑基境界(level=3)的铁剑应该使用realmIdx=2', () => {
            const equipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 3,
                suffix: '铁剑'
            });

            collectionSystem.recordEquipment(equipment);

            expect(game.persistentState.collection.equipmentTypes).toContain('2_weapon_gold_铁剑');
        });

        it('相同名称不同境界的装备应该生成不同的key', () => {
            const wuzheEquip = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                suffix: '铁剑'
            });

            const lianqiEquip = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 2,
                suffix: '铁剑'
            });

            collectionSystem.recordEquipment(wuzheEquip);
            collectionSystem.recordEquipment(lianqiEquip);

            const types = game.persistentState.collection.equipmentTypes;
            expect(types).toHaveLength(2);
            expect(types).toContain('0_weapon_gold_铁剑');
            expect(types).toContain('1_weapon_gold_铁剑');
        });

        it('不同境界装备应该分别计算图鉴进度', () => {
            // 武者境界铁剑
            collectionSystem.recordEquipment(createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                suffix: '铁剑'
            }));

            // 练气境界铁剑
            collectionSystem.recordEquipment(createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 2,
                suffix: '铁剑'
            }));

            const wuzheUnlocked = collectionSystem.isEquipmentUnlocked('0_weapon_gold_铁剑');
            const lianqiUnlocked = collectionSystem.isEquipmentUnlocked('1_weapon_gold_铁剑');

            expect(wuzheUnlocked).toBe(true);
            expect(lianqiUnlocked).toBe(true);
        });
    });

    // ==================== 集成测试 ====================

    describe('集成测试：完整的装备记录流程', () => {
        it('应该正确记录武者境界的全套黄金装备', () => {
            const types = ['weapon', 'helmet', 'armor', 'spiritTreasure', 'pants', 'boots', 'magicArtifact', 'amulet'];
            const suffixes = ['铁剑', '布冠', '布袍', '木珠', '布裙', '布靴', '木杖', '木符'];

            types.forEach((type, index) => {
                const equipment = createTestEquipment({
                    type: type,
                    rarity: 'gold',
                    level: 1,
                    suffix: suffixes[index]
                });

                collectionSystem.recordEquipment(equipment);
            });

            const progress = collectionSystem.getEquipmentProgress();
            expect(progress.unlocked).toBeGreaterThanOrEqual(8);

            types.forEach((type, index) => {
                const expectedKey = `0_${type}_gold_${suffixes[index]}`;
                expect(collectionSystem.isEquipmentUnlocked(expectedKey)).toBe(true);
            });
        });

        it('应该正确处理装备刷新后的suffix更新', () => {
            // 模拟装备刷新场景：旧装备有suffix，刷新后更新suffix
            const oldEquipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                suffix: '铁剑'
            });

            collectionSystem.recordEquipment(oldEquipment);

            // 模拟刷新后的装备
            const newEquipment = createTestEquipment({
                type: 'weapon',
                rarity: 'gold',
                level: 1,
                suffix: '钢刀' // 刷新后变为钢刀
            });

            collectionSystem.recordEquipment(newEquipment);

            // 两个都应该存在
            expect(collectionSystem.isEquipmentUnlocked('0_weapon_gold_铁剑')).toBe(true);
            expect(collectionSystem.isEquipmentUnlocked('0_weapon_gold_钢刀')).toBe(true);
        });
    });
});
