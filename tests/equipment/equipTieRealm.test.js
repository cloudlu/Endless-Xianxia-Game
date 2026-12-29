/**
 * 装备系统两连 bug（2026-12-29 亮亮账号玩家报告）：
 *
 * ①「自动装备为什么不会自动装备筑基的装备，说武者的玉佩比筑基玉佩更好？」
 *    根源：玉佩/灵宝类「小数值装备」的属性（luck/speed/maxEnergy/energyRegen）不随境界缩放
 *    （只有攻/防/血走 growthMultiplier(itemLevel)、百分比属性走 pctFactor），
 *    同品质下武者玉佩与筑基玉佩数值完全一样（亮亮背包 18 件玉佩全部 power 18 打平），
 *    自动装备「只在新装备战力**严格更高**才提示换」→ 永远不提示 → 观感「武者玉佩 ≥ 筑基玉佩」。
 *    修复：同槽位战力打平时，**高境界装备优先**（realm 高者视为更好，提示替换）。
 *
 * ②「换了筑基玉佩精炼+21了，我还可以切回武者装备继续精炼22？」
 *    根源：cap = min(全局120, REFINE_CAPS_BY_REALM[身上装备境界])——**cap 由身上穿的那件决定**，
 *    低境界装备继续精炼会被拦（已有行为，本文件锁住）；但「槽位等级高于身上装备 cap」的溢出
 *    状态（亮亮 amulet +22 > 武者 cap 20）只在精炼时才提示上限，穿上时没有任何说明。
 *    （溢出加成保留、不缩水是 2026-12-23 设计：换高境界装备可继续提升——不变。）
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import EquipmentSystem from '../../equipment.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import { eventManager } from '../../src/core/EventManager.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

beforeAll(() => {
    globalThis.SIZES = { MAX_INVENTORY_SIZE: 200 };
    globalThis.CombatEngine = CombatEngine;
    globalThis.window = globalThis;
});

// 模块顶层加载真实 game 源码（equipment.test.js 先例）；boot 轮询可能随机触发 constructor——
// 先挂 EquipmentSystem 防 `new undefined()`（game.js L138 读 window.EquipmentSystem）
const { Game, sandbox: GAME_SANDBOX } = loadRealGame({ files: [] });
GAME_SANDBOX.EquipmentSystem = EquipmentSystem;
GAME_SANDBOX.eventManager = eventManager;

function mkGame({ realm = 2, refineLevels = {} } = {}) {
    const g = createGameInstance(Game);
    g.metadata = gameMetadata;
    g.equipmentSystem = new EquipmentSystem(g);
    g.persistentState = {
        currentBackgroundIndex: 0,
        player: {
            energy: 500, maxEnergy: 500, attack: 100,
            realm: { currentRealm: realm, currentStage: 1, currentLevel: 1 },
            skills: { levels: {}, equipped: { attack: null, defense: null, recovery: null, special: null } },
            equipment: {}, inventory: [], refineLevels,
        },
        resources: { spiritStones: 999999, iron: 999999, breakthroughStones: 0 },
    };
    g.transientState = { battle: { inBattle: false, battleLog: [] }, sceneMonsters: [], enemy: null };
    g.addBattleLog = vi.fn();
    g.invalidateEquipmentEffectsCache = vi.fn();
    g.uiManager = null;
    g.updateUI = vi.fn();
    g.updateCharacterModal = vi.fn();
    g.updateHealthBars = vi.fn();
    g.showEquipReplacePrompt = vi.fn();
    g.showEquipUpgradePrompt = vi.fn();
    g.equipItem = vi.fn();     // 打桩：checkAndEquipBetterGear 的「穿上」动作不在本测试的关注点
    return g;
}

describe('装备两连 bug①：同槽战力打平 → 高境界优先（不再「武者玉佩 ≥ 筑基玉佩」）', () => {
    it('红→绿：战力打平时 realm 更高的候选弹替换提示（复现亮亮：木符 vs 金坠全 power 18）', () => {
        const g = mkGame({ realm: 2, refineLevels: { amulet: 22 } });
        g.persistentState.player.equipment.amulet = { id: 'e0', name: '白银木符', slot: 'amulet', type: 'amulet', realm: 0, level: 1, stats: { luck: 13, maxEnergy: 67, speed: 9, energyRegen: 0.1 } };
        const candidate = { id: 'e2', name: '天蚕金坠', slot: 'amulet', type: 'amulet', realm: 2, level: 3, stats: { luck: 13, maxEnergy: 67, speed: 9, energyRegen: 0.12 } };
        const handled = g.checkAndEquipBetterGear(candidate);
        expect(handled).toBe(true);
        expect(g.showEquipReplacePrompt).toHaveBeenCalledWith(candidate, g.persistentState.player.equipment.amulet);
    });

    it('老行为保持：战力打平 + 同境界 → 放背包不提示', () => {
        const g = mkGame({ realm: 2, refineLevels: { amulet: 22 } });
        g.persistentState.player.equipment.amulet = { id: 'a', name: '木符A', slot: 'amulet', type: 'amulet', realm: 1, level: 2, stats: { luck: 13, speed: 9 } };
        const candidate = { id: 'b', name: '灵符B', slot: 'amulet', type: 'amulet', realm: 1, level: 2, stats: { luck: 13, speed: 9 } };
        const handled = g.checkAndEquipBetterGear(candidate);
        expect(handled).toBe(false);
        expect(g.showEquipReplacePrompt).not.toHaveBeenCalled();
        expect(g.showEquipUpgradePrompt).not.toHaveBeenCalled();
    });

    it('老行为保持：战力打平 + 候选境界更低 → 不提示（不降级）', () => {
        const g = mkGame({ realm: 2, refineLevels: { amulet: 22 } });
        g.persistentState.player.equipment.amulet = { id: 'a', name: '筑基金坠', slot: 'amulet', type: 'amulet', realm: 2, level: 3, stats: { luck: 13, speed: 9 } };
        const candidate = { id: 'b', name: '武者木符', slot: 'amulet', type: 'amulet', realm: 0, level: 1, stats: { luck: 13, speed: 9 } };
        const handled = g.checkAndEquipBetterGear(candidate);
        expect(handled).toBe(false);
        expect(g.showEquipReplacePrompt).not.toHaveBeenCalled();
        expect(g.showEquipUpgradePrompt).not.toHaveBeenCalled();
    });

    it('WithPrompt 版本同样规则：战力打平 + 高境界候选 → 弹替换提示', () => {
        const g = mkGame({ realm: 2, refineLevels: { amulet: 22 } });
        g.persistentState.player.equipment.amulet = { id: 'e0', name: '白银木符', slot: 'amulet', type: 'amulet', realm: 0, level: 1, stats: { luck: 13, maxEnergy: 67, speed: 9, energyRegen: 0.1 } };
        const candidate = { id: 'e2', name: '天蚕金坠', slot: 'amulet', type: 'amulet', realm: 2, level: 3, stats: { luck: 13, maxEnergy: 67, speed: 9, energyRegen: 0.12 } };
        const handled = g.checkAndEquipBetterGearWithPrompt(candidate);
        expect(handled).toBe(true);
        expect(g.showEquipReplacePrompt).toHaveBeenCalledWith(candidate, g.persistentState.player.equipment.amulet);
    });

    it('老行为保持：新装备战力严格更高 → 直接穿上（checkAndEquipBetterGear 无提示链）', () => {
        const g = mkGame({ realm: 2, refineLevels: { amulet: 22 } });
        g.persistentState.player.equipment.amulet = { id: 'a', name: '弱符', slot: 'amulet', type: 'amulet', realm: 1, level: 2, stats: { luck: 5, speed: 3 } };
        const candidate = { id: 'b', name: '强坠', slot: 'amulet', type: 'amulet', realm: 2, level: 3, stats: { luck: 13, speed: 9 } };
        const handled = g.checkAndEquipBetterGear(candidate);
        expect(handled).toBe(true);
        expect(g.equipItem).toHaveBeenCalledWith(candidate);
    });
});

describe('装备两连 bug②：精炼 cap 按身上装备境界（低境界拦截 + 不吞资源——锁住既有正确行为）', () => {
    it('武者玉佩 equipped + 槽位 +21 → 继续精炼被拦（cap=20）、不动等级不吞资源', () => {
        const g = mkGame({ realm: 2, refineLevels: { amulet: 21 } });
        g.persistentState.player.equipment.amulet = { id: 'e0', name: '白银木符', slot: 'amulet', type: 'amulet', realm: 0, level: 1, stats: { luck: 13 } };
        const stones0 = g.persistentState.resources.spiritStones;
        g.equipmentSystem.refineEquipment('amulet');
        expect(g.persistentState.player.refineLevels.amulet).toBe(21);
        expect(g.persistentState.resources.spiritStones).toBe(stones0);
        expect(g.addBattleLog).toHaveBeenCalledWith(expect.stringMatching(/上限/));
    });

    it('筑基玉佩 equipped + 槽位 +21 → 放行到 22（cap=60）', () => {
        const g = mkGame({ realm: 2, refineLevels: { amulet: 21 } });
        g.persistentState.player.equipment.amulet = { id: 'e2', name: '宝符', slot: 'amulet', type: 'amulet', realm: 2, level: 3, stats: { luck: 13 } };
        g.equipmentSystem.refineEquipment('amulet');
        expect(g.persistentState.player.refineLevels.amulet).toBe(22);
    });
});
