/**
 * 装备脱下 —— 测真实 equipment.js::EquipmentSystem.unequipEquipment
 *
 * 历史：2026-03 的 bug「双击装备提示脱下了，但装备槽没清除」—— `equipment[slot] = null` 误写成 `inventory[slot] = null`。
 * 当时的回归测试 tests/regression/equipmentUnequip.test.js 不加载源码，只在测试里自己演示一遍"正确逻辑"
 * 再断言自己（mock 游戏里 push 到 inventory、把 equipment[slot] 置 null、expect 它为 null）——源码坏了照样绿。
 * 2026-12-16 改为加载真实类。
 *
 * 契约（unequipEquipment 的全部副作用顺序也在这里锁住）：
 *   1. 槽位空 → 日志 + return false，不动任何状态
 *   2. 背包满（SIZES.MAX_INVENTORY_SIZE）→ 日志 + return false，装备留在槽位
 *   3. inventory 不是数组 → 先修正成数组再查容量
 *   4. 成功：item 进背包尾部、槽位置 null、装备效果缓存失效、UI / 装备面板 / 精炼面板 / 血条 / 人物面板刷新、日志、return true
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import EquipmentSystem from '../../equipment.js';

const SWORD = { id: 'w1', name: '白银龙冠', type: 'weapon', rarity: 'epic', stats: { attack: 100 } };

/** 真实 sizes.js（equipment.js 读浏览器全局 SIZES；vitest 下要挂到 globalThis，不手抄数值） */
const SIZES = (() => {
    const ctx = { module: { exports: {} } };
    vm.runInNewContext(readFileSync(new URL('../../sizes.js', import.meta.url), 'utf8'), ctx);
    return ctx.module.exports;
})();
const MAX_INVENTORY = SIZES.MAX_INVENTORY_SIZE;
beforeAll(() => { globalThis.SIZES = SIZES; });

/** 最小 game：真实 equipmentSlotConfig 形状（两个槽位即可），DOM 返回 null 走 if (element) 守卫 */
function mkGame({ equipment = { weapon: SWORD, armor: null }, inventory = [] } = {}) {
    return {
        persistentState: { player: { equipment, inventory } },
        metadata: { equipmentSlotConfig: { weapon: { name: '武器', image: '', order: 1 }, armor: { name: '护甲', image: '', order: 2 } } },
        addBattleLog: vi.fn(),
        invalidateEquipmentEffectsCache: vi.fn(),
        updateUI: vi.fn(),
        updateHealthBars: vi.fn(),
        updateCharacterModal: vi.fn(),
        uiManager: null,
    };
}

function mkSystem(g) {
    const s = new EquipmentSystem(g);
    // 这两个是纯 DOM 渲染方法，沙箱里 document 为空会走到 null 守卫；这里打桩只为记录"被调过"
    s.updateCharacterEquipmentDisplayModal = vi.fn();
    s.updateRefineInfoModal = vi.fn();
    return s;
}

describe('EquipmentSystem.unequipEquipment（真实源码）', () => {
    let g, s;
    beforeEach(() => { g = mkGame(); s = mkSystem(g); });

    it('成功：装备进背包尾部、槽位置 null、缓存失效、各面板刷新、日志、return true', () => {
        expect(s.unequipEquipment('weapon')).toBe(true);
        expect(g.persistentState.player.equipment.weapon).toBeNull();
        expect(g.persistentState.player.inventory).toEqual([SWORD]);
        expect(g.invalidateEquipmentEffectsCache).toHaveBeenCalledTimes(1);
        expect(s.updateCharacterEquipmentDisplayModal).toHaveBeenCalledTimes(1);
        expect(s.updateRefineInfoModal).toHaveBeenCalledWith('weapon');
        expect(g.updateHealthBars).toHaveBeenCalledTimes(1);
        expect(g.updateCharacterModal).toHaveBeenCalledTimes(1);
        expect(g.addBattleLog).toHaveBeenCalledWith('脱下了 白银龙冠');
        // 没有 uiManager → 降级走 updateUI
        expect(g.updateUI).toHaveBeenCalledTimes(1);
    });

    it('有 uiManager.updatePlayerStats 时走它，不走降级 updateUI', () => {
        g.uiManager = { updatePlayerStats: vi.fn() };
        s.unequipEquipment('weapon');
        expect(g.uiManager.updatePlayerStats).toHaveBeenCalledTimes(1);
        expect(g.updateUI).not.toHaveBeenCalled();
    });

    it('默认参数 slot = weapon', () => {
        s.unequipEquipment();
        expect(g.persistentState.player.equipment.weapon).toBeNull();
    });

    it('槽位没有装备：日志 + return false，状态不变', () => {
        expect(s.unequipEquipment('armor')).toBe(false);
        expect(g.persistentState.player.inventory).toEqual([]);
        expect(g.addBattleLog).toHaveBeenCalledWith('护甲槽位没有装备！');
        expect(g.invalidateEquipmentEffectsCache).not.toHaveBeenCalled();
        expect(g.updateUI).not.toHaveBeenCalled();
    });

    it('背包已满：日志 + return false，装备留在槽位（不能既脱下又丢装备）', () => {
        expect(MAX_INVENTORY).toBeGreaterThan(0);
        g.persistentState.player.inventory = Array.from({ length: MAX_INVENTORY }, () => ({ id: 'x' }));
        expect(s.unequipEquipment('weapon')).toBe(false);
        expect(g.persistentState.player.equipment.weapon).toBe(SWORD);
        expect(g.persistentState.player.inventory).toHaveLength(MAX_INVENTORY);
        expect(g.addBattleLog).toHaveBeenCalledWith('背包已满，无法脱下装备！');
    });

    it('inventory 不是数组：先修正成数组再脱下', () => {
        g.persistentState.player.inventory = undefined;
        expect(s.unequipEquipment('weapon')).toBe(true);
        expect(Array.isArray(g.persistentState.player.inventory)).toBe(true);
        expect(g.persistentState.player.inventory).toEqual([SWORD]);
    });

    it('getSlotDisplayName / getSlotConfig / getAllSlotTypes / isEquipmentType：metadata 没配槽位时的回退', () => {
        g.metadata.equipmentSlotConfig = {};
        expect(s.getSlotDisplayName('weapon')).toBe('weapon');
        expect(s.getSlotConfig('weapon').name).toBe('weapon');
        expect(s.getAllSlotTypes()).toEqual([]);
        expect(s.isEquipmentType('weapon')).toBe(false);
        // 配了：按 order 排序
        g.metadata.equipmentSlotConfig = { armor: { order: 2 }, weapon: { order: 1 } };
        expect(s.getAllSlotTypes()).toEqual(['weapon', 'armor']);
        expect(s.isEquipmentType('weapon')).toBe(true);
    });
});
