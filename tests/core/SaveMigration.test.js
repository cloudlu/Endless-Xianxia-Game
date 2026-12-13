import { describe, it, expect } from 'vitest';
import { SaveMigration } from '../../src/core/SaveMigration.js';

describe('SaveMigration.normalizePlayerInventory() - 背包结构统一', () => {
    it('对象形状 {items,consumables,waypoints} → 数组 + 独立字段', () => {
        const item = { id: 'a', type: 'weapon' };
        const player = {
            inventory: { items: [item], consumables: { fusion_stone: 2 }, waypoints: ['map-a'] }
        };

        const out = SaveMigration.normalizePlayerInventory(player);

        expect(out.inventory).toEqual([item]);
        expect(out.consumables).toEqual({ fusion_stone: 2 });
        expect(out.waypoints).toContain('map-a');
        expect(out.waypoints).toContain('xianxia-mountain');
    });

    it('数组形状 → 保留物品，补齐 consumables/waypoints', () => {
        const items = [{ id: 'a' }, { id: 'b' }];
        const player = { inventory: items };

        SaveMigration.normalizePlayerInventory(player);

        expect(player.inventory).toBe(items);
        expect(player.consumables).toEqual({});
        expect(player.waypoints).toEqual(['xianxia-mountain']);
    });

    it('inventory 缺失 → 初始化为空数组', () => {
        const player = {};
        SaveMigration.normalizePlayerInventory(player);
        expect(player.inventory).toEqual([]);
        expect(player.consumables).toEqual({});
        expect(player.waypoints).toEqual(['xianxia-mountain']);
    });

    it('幂等：重复迁移不改变结果、不丢失物品', () => {
        const item = { id: 'a' };
        const player = { inventory: { items: [item], consumables: { reforge_stone: 1 }, waypoints: ['x'] } };

        SaveMigration.normalizePlayerInventory(player);
        const first = JSON.parse(JSON.stringify(player));
        SaveMigration.normalizePlayerInventory(player);

        expect(player).toEqual(first);
        expect(player.inventory).toHaveLength(1);
        expect(player.consumables.reforge_stone).toBe(1);
    });

    it('数组形状 + 已存在的 player.consumables / player.waypoints 不会丢数据', () => {
        const player = {
            inventory: [{ id: 'a' }],
            consumables: { fusion_stone: 3 },
            waypoints: ['m1']
        };

        SaveMigration.normalizePlayerInventory(player);

        expect(player.consumables).toEqual({ fusion_stone: 3 });
        expect(player.waypoints).toEqual(['m1', 'xianxia-mountain']);
    });

    it('异常输入不抛错', () => {
        expect(() => SaveMigration.normalizePlayerInventory(null)).not.toThrow();
        expect(SaveMigration.normalizePlayerInventory(null)).toBe(null);
    });
});
