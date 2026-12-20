/**
 * jadeShop.js —— 仙玉商店（真实 JadeShop；属性公式入口挂真实 EquipmentSystem）
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。原 tests/regression/jadeShopReforge.test.js，2026-12-16 改名并入。
 *
 * 这里锁住的 bug（每组都做了反向验证：把 bug 放回去必红）：
 *   1. 重铸吞石头（2026-12 评审）：reforgeEquipment 先扣重铸石再查模板 / 品质表，模板缺失时 return 失败但不退石头。
 *   2. 重铸公式分叉（严重）：重铸自己手抄了一份属性公式——百分比属性也乘 level、percentageStats 少 critDamage、
 *      不走 pctMultiplier / pctFactor。真实数据 gold 武器 level 10 critDamage 生成 16–22，重铸一次变 320。
 *   3. 买宝箱吞仙玉：buyItem 先扣仙玉再 generateEquipmentBox；equipmentSystem 未初始化 / 模板表为空时抛 TypeError，仙玉不退。
 *
 * 分块：
 *   · buyItem 扣费顺序 / 各类型商品发放位置 / 升级回调
 *   · reforgeEquipment 扣费顺序
 *   · reforgeEquipment 属性公式与 equipment.js 一致（真实 EquipmentSystem）；2026-12-20 起重铸保留装备自己的 itemLevel（§3.3）
 *   · generateEquipmentBox 随机源
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JadeShop } from '../../jadeShop.js';
import EquipmentSystem from '../../equipment.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import gameMetadata from '../../game-metadata.js';

function makeGame({ stones = 1, equipment = null, templates = [], rarities = [] } = {}) {
    return {
        persistentState: {
            player: {
                equipment: { weapon: equipment },
                consumables: { reforge_stone: stones }
            }
        },
        metadata: { equipmentTemplates: templates, equipmentRarities: rarities },
        saveGameState() { this.saved = (this.saved || 0) + 1; }
    };
}

const sword = { type: 'weapon', rarity: 'blue', level: 3, name: '铁剑', stats: { attack: 5 } };
const template = { type: 'weapon', baseStats: { attack: 10, defense: 5, hp: 50 }, nameSuffixes: [['铁剑', '青锋']] };
const rarity = { name: 'blue', statCount: 2, multiplier: 1.5 };

describe('JadeShop.buyItem（真实源码）', () => {
    const ITEM = (id) => JadeShop.SHOP_ITEMS.find(i => i.id === id);
    const PRICE = (id) => ITEM(id).jade;                 // 价格从配置表读，不在测试里手抄数值

    function shop({ jade = 10000, templates = [template], rarities = [rarity], levelUp = false } = {}) {
        const game = {
            persistentState: { resources: { jade, breakthroughStones: 0 }, player: { exp: 0, realm: { currentRealm: 0 }, equipment: {}, inventory: [], consumables: {} } },
            metadata: { equipmentTemplates: templates, equipmentRarities: rarities },
            saveGameState() { this.saved = (this.saved || 0) + 1; },
        };
        game.equipmentSystem = new EquipmentSystem(game);
        if (levelUp) game.checkLevelUp = vi.fn();
        return { game, shop: new JadeShop(game) };
    }

    it('getItems 返回配置表；getJadeBalance 在 resources 缺失时为 0', () => {
        const { game, shop: s } = shop();
        expect(s.getItems().map(i => i.id)).toContain('gold_box');
        expect(s.getJadeBalance()).toBe(10000);
        delete game.persistentState.resources;
        expect(s.getJadeBalance()).toBe(0);
    });

    it('商品不存在 → 失败，不动任何状态', () => {
        const { game, shop: s } = shop();
        expect(s.buyItem('no_such_item').success).toBe(false);
        expect(s.getJadeBalance()).toBe(10000);
        expect(game.saved).toBeUndefined();
    });

    it('仙玉不足 → 失败，提示里带需要 / 当前数量，仙玉不变', () => {
        const { game, shop: s } = shop({ jade: PRICE('gold_box') - 1 });
        const r = s.buyItem('gold_box');
        expect(r.success).toBe(false);
        expect(r.message).toContain(String(PRICE('gold_box')));
        expect(r.message).toContain(String(PRICE('gold_box') - 1));
        expect(s.getJadeBalance()).toBe(PRICE('gold_box') - 1);
        expect(game.saved).toBeUndefined();
    });

    it('突破石：仙玉减、resources.breakthroughStones 加 amount（首次从 0 起）', () => {
        const { shop: s } = shop({ jade: PRICE('breakthrough_x5') });
        const r = s.buyItem('breakthrough_x5');
        expect(r.success).toBe(true);
        expect(s.getJadeBalance()).toBe(0);
        expect(s.game.persistentState.resources.breakthroughStones).toBe(ITEM('breakthrough_x5').amount);
        expect(s.game.saved).toBe(1);
    });

    it('修为丹：player.exp 加 expAmount，有 checkLevelUp 时调用它', () => {
        const { game, shop: s } = shop({ jade: PRICE('exp_pill'), levelUp: true });
        const r = s.buyItem('exp_pill');
        expect(r.success).toBe(true);
        expect(game.persistentState.player.exp).toBe(ITEM('exp_pill').expAmount);
        expect(game.checkLevelUp).toHaveBeenCalledTimes(1);
        // 没有 checkLevelUp 的 game 不抛
        const s2 = shop({ jade: PRICE('exp_pill') }).shop;
        expect(() => s2.buyItem('exp_pill')).not.toThrow();
    });

    it('重铸石 / 合成石：进 player.consumables（与 SaveMigration 统一后的背包形状一致），consumables 不存在时先建', () => {
        const { game, shop: s } = shop({ jade: PRICE('reforge_stone') + PRICE('fusion_stone') });
        delete game.persistentState.player.consumables;
        expect(s.buyItem('reforge_stone').success).toBe(true);
        expect(s.buyItem('fusion_stone').success).toBe(true);
        expect(game.persistentState.player.consumables).toEqual({ reforge_stone: 1, fusion_stone: 1 });
        expect(s.getJadeBalance()).toBe(0);
    });

    it('装备箱：扣仙玉，返回的装备 level = 当前境界 + 1，品质 = 箱子保底品质', () => {
        const { game, shop: s } = shop({ jade: PRICE('gold_box') });
        game.persistentState.player.realm.currentRealm = 3;
        const r = s.buyItem('gold_box');
        expect(r.success).toBe(true);
        expect(s.getJadeBalance()).toBe(0);
        expect(r.equipment.level).toBe(4);
        expect(r.equipment.rarity).toBe('gold');
        expect(r.message).toContain(r.equipment.name);
    });

    it('装备箱：equipmentSystem 未初始化 / 模板表为空 / 境界数据异常 → 失败且仙玉不退（校验在扣费之前）', () => {
        const g1 = shop({ jade: PRICE('gold_box') }).game;
        delete g1.equipmentSystem;
        const s1 = new JadeShop(g1);
        expect(s1.buyItem('gold_box').success).toBe(false);
        expect(s1.getJadeBalance()).toBe(PRICE('gold_box'));
        expect(g1.saved).toBeUndefined();

        const g2 = shop({ jade: PRICE('gold_box'), templates: [] }).game;
        const s2 = new JadeShop(g2);
        expect(s2.buyItem('gold_box').success).toBe(false);
        expect(s2.getJadeBalance()).toBe(PRICE('gold_box'));

        const g3 = shop({ jade: PRICE('gold_box') }).game;
        delete g3.persistentState.player.realm;
        const s3 = new JadeShop(g3);
        expect(s3.buyItem('gold_box').success).toBe(false);
        expect(s3.getJadeBalance()).toBe(PRICE('gold_box'));
        // 非装备箱商品不受这些前置条件影响（突破石照常卖）
        expect(s3.buyItem('breakthrough_x5').success).toBe(true);
    });
});

describe('JadeShop.reforgeEquipment 扣费顺序', () => {
    it('模板缺失 → 失败，且重铸石数量不变（修复前会吞 1 颗）', () => {
        const game = makeGame({ stones: 2, equipment: sword, templates: [], rarities: [rarity] });
        const shop = new JadeShop(game);
        const r = shop.reforgeEquipment('weapon');
        expect(r.success).toBe(false);
        expect(game.persistentState.player.consumables.reforge_stone).toBe(2);
    });

    it('品质表缺失 → 失败，且重铸石数量不变', () => {
        const game = makeGame({ stones: 2, equipment: sword, templates: [template], rarities: [] });
        const shop = new JadeShop(game);
        const r = shop.reforgeEquipment('weapon');
        expect(r.success).toBe(false);
        expect(game.persistentState.player.consumables.reforge_stone).toBe(2);
    });

    it('槽位为空 / 没石头 → 失败，不触碰存档', () => {
        const g1 = makeGame({ stones: 5, equipment: null });
        expect(new JadeShop(g1).reforgeEquipment('weapon').success).toBe(false);
        expect(g1.saved).toBeUndefined();

        const g2 = makeGame({ stones: 0, equipment: sword, templates: [template], rarities: [rarity] });
        expect(new JadeShop(g2).reforgeEquipment('weapon').success).toBe(false);
        expect(g2.persistentState.player.consumables.reforge_stone).toBe(0);
    });

    it('正常路径：扣 1 颗、属性重算、保存一次', () => {
        const game = makeGame({ stones: 1, equipment: { ...sword }, templates: [template], rarities: [rarity] });
        game.equipmentSystem = new EquipmentSystem(game);          // 属性公式入口在 equipmentSystem 上
        const shop = new JadeShop(game);
        const r = shop.reforgeEquipment('weapon');
        expect(r.success).toBe(true);
        expect(game.persistentState.player.consumables.reforge_stone).toBe(0);
        expect(Object.keys(r.equipment.stats).length).toBeLessThanOrEqual(2);
        expect(game.saved).toBe(1);
    });
});

/**
 * 2026-12-16 发现（严重）：重铸自己手抄了一份属性公式，和 equipment.js 的生成公式不一致——
 * 百分比属性也乘 level、percentageStats 列表少 critDamage、不走 pctMultiplier / pctFactor。
 * 真实数据：gold 武器 level 10 critDamage 生成 16–22，重铸一次变 320（base 10 × level 10 × 3.2）。
 * 修复：重铸改为调 game.equipmentSystem.calculateStatsFromTemplate（和掉落 / 刷新同一入口）+ shuffle。
 * 这里用真实 EquipmentSystem，不再手搓一个假的 equipmentSystem。
 */
const __SIZES = (() => { const ctx = { module: { exports: {} } }; vm.runInNewContext(readFileSync(new URL('../../sizes.js', import.meta.url), 'utf8'), ctx); return ctx.module.exports; })();
globalThis.SIZES = __SIZES;
globalThis.CombatEngine = CombatEngine;

describe('JadeShop.reforgeEquipment 属性公式与 equipment.js 一致（真实 EquipmentSystem）', () => {
    const templates = [{ type: 'weapon', baseStats: { attack: 10, speed: 2, criticalRate: 0.05, critDamage: 10 } }];
    const rarities = [{ name: 'gold', statCount: 4, multiplier: 3.2, pctMultiplier: 1.6 }];
    // pctFactor 保持本文件原值（1.0 / 1.1）；stages 用真实的——growth(T) 要 locate(T)
    const realmConfig = gameMetadata.realmConfig.map((r, i) => ({ ...r, pctFactor: i === 0 ? 1.0 : 1.1 }));
    const ES = (() => { const s = { window: {}, Math, Number, Object, Array }; vm.createContext(s); vm.runInContext(readFileSync(new URL('../../src/combat/EnemyScaling.js', import.meta.url), 'utf8'), s); return s.window.EnemyScaling; })();
    beforeAll(() => { globalThis.window = { EnemyScaling: ES }; });

    function makeGame(level) {
        const game = {
            persistentState: { player: { realm: { currentRealm: 0 }, equipment: { weapon: { type: 'weapon', rarity: 'gold', level, name: '仙飞剑', stats: {} } }, consumables: { reforge_stone: 1 } } },
            metadata: { equipmentTemplates: templates, equipmentRarities: rarities, realmConfig },
            saveGameState() { this.saved = (this.saved || 0) + 1; },
        };
        game.equipmentSystem = new EquipmentSystem(game);
        return game;
    }

    afterEach(() => CombatEngine.resetRng());

    it('critDamage / criticalRate 不随 level 放大：level 1 与 level 10 的百分比属性相同（critDamage 也按百分比公式）', () => {
        const eq = (level) => {
            CombatEngine.rng = () => 0.999999;                // 洗牌结果确定（j 每次取末位），4 条全选
            const r = new JadeShop(makeGame(level)).reforgeEquipment('weapon');
            expect(r.success).toBe(true);
            return r.equipment.stats;
        };
        const a = eq(1), b = eq(10);
        expect(Object.keys(a).length).toBe(4);
        expect(b.criticalRate).toBeCloseTo(a.criticalRate, 9);
        expect(b.critDamage).toBeCloseTo(a.critDamage, 9);
        // pctFactor：level 1 → 1.0；level 10 → 超出 realmConfig 回退 1.0。criticalRate = 0.05 × 1.6 = 0.08
        expect(a.criticalRate).toBeCloseTo(0.08, 9);
        expect(a.critDamage).toBeCloseTo(16, 9);
        // 2026-12-20 起 level（境界档）不是缩放因子：整数属性按 itemLevel（这里装备没 itemLevel、game 没 calculateTotalLevel → 1）→ 两者相同
        expect(b.attack).toBe(a.attack);
    });

    it('重铸保留装备自己的 itemLevel（不按玩家当前等级重算）：T80 装备在 T500 重铸后攻仍在 T80 曲线上；并顺手补 realm', () => {
        CombatEngine.rng = () => 0.999999;
        const g = makeGame(3);
        g.calculateTotalLevel = () => 500;
        const w = g.persistentState.player.equipment.weapon;
        w.itemLevel = 80;
        w.stats = {};
        const r = new JadeShop(g).reforgeEquipment('weapon');
        expect(r.success).toBe(true);
        const g80 = ES.equipmentGrowth(80, 'attack', realmConfig);
        expect(r.equipment.stats.attack).toBe(Math.floor(10 * 3.2 * g80));
        expect(r.equipment.itemLevel).toBe(80);
        expect(r.equipment.realm).toBeUndefined();           // 已有 itemLevel → 不碰其它字段
        // 没有 itemLevel 的老装备（没经过迁移）→ 回退玩家当前等级并写回
        const g2 = makeGame(3);
        g2.calculateTotalLevel = () => 500;
        const r2 = new JadeShop(g2).reforgeEquipment('weapon');
        expect(r2.equipment.itemLevel).toBe(500);
        expect(r2.equipment.realm).toBe(2);
    });

    it('level 2 用 realmConfig[1].pctFactor 1.1', () => {
        CombatEngine.rng = () => 0.999999;
        const r = new JadeShop(makeGame(2)).reforgeEquipment('weapon');
        expect(r.equipment.stats.criticalRate).toBeCloseTo(0.05 * 1.6 * 1.1, 9);
    });

    it('随机走 CombatEngine.rand()：同种子两次重铸结果一致，Math.random 调用 0 次', () => {
        const spy = vi.spyOn(Math, 'random');
        const seed = () => { let s = 12345; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
        CombatEngine.rng = seed();
        const a = new JadeShop(makeGame(5)).reforgeEquipment('weapon').equipment.stats;
        CombatEngine.rng = seed();
        const b = new JadeShop(makeGame(5)).reforgeEquipment('weapon').equipment.stats;
        expect(a).toEqual(b);
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    it('源码里重铸段不再有 Math.random', () => {
        const src = readFileSync(new URL('../../jadeShop.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
        expect(src).not.toMatch(/Math\.random/);
    });

    it('equipmentSystem 未初始化 → 失败且不扣石头（校验在扣费之前）', () => {
        const game = makeGame(5);
        delete game.equipmentSystem;
        const r = new JadeShop(game).reforgeEquipment('weapon');
        expect(r.success).toBe(false);
        expect(game.persistentState.player.consumables.reforge_stone).toBe(1);
    });

    it('generateEquipmentBox：类型抽取走 equipmentSystem.rand()，同种子结果一致', () => {
        const game = makeGame(5);
        game.equipmentSystem.generateEquipment = vi.fn((type, level, rarity) => ({ type, level, rarity }));
        const seed = () => { let s = 777; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
        game.metadata.equipmentTemplates.push({ type: 'armor', baseStats: { defense: 8 } });
        CombatEngine.rng = seed();
        new JadeShop(game).generateEquipmentBox('gold');
        CombatEngine.rng = seed();
        new JadeShop(game).generateEquipmentBox('gold');
        expect(game.equipmentSystem.generateEquipment.mock.calls[0]).toEqual(game.equipmentSystem.generateEquipment.mock.calls[1]);
    });
});
