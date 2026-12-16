/**
 * 回归：仙玉商店重铸不能吞石头
 *
 * Bug（2026-12 评审发现）：reforgeEquipment 先扣重铸石，再查 equipmentTemplates / equipmentRarities；
 * 模板缺失时 return 失败但不退石头。玩家花 80 仙玉买的石头凭空消失。
 *
 * 修复：先校验再扣。校验失败 → 石头数量不变。
 */
import { describe, it, expect } from 'vitest';
import { JadeShop } from '../../jadeShop.js';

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
const template = { type: 'weapon', baseStats: { attack: 10, defense: 5, hp: 50 } };
const rarity = { name: 'blue', statCount: 2, multiplier: 1.5 };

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

    it('正常路径 → 扣 1 颗、属性重算、保存一次', () => {
        const game = makeGame({ stones: 1, equipment: { ...sword }, templates: [template], rarities: [rarity] });
        const shop = new JadeShop(game);
        const r = shop.reforgeEquipment('weapon');
        expect(r.success).toBe(true);
        expect(game.persistentState.player.consumables.reforge_stone).toBe(0);
        expect(Object.keys(r.equipment.stats).length).toBeLessThanOrEqual(2);
        expect(game.saved).toBe(1);
    });
});
