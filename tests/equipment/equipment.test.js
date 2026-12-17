/**
 * equipment.js —— 真实 EquipmentSystem 的全部纯逻辑方法 + game.js 里经由 equipmentSystem 的装备生成 / 穿戴路径
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9），一个源码文件一个测试文件，不受行数限制。
 * 2026-12-16 之前按主题拆成 equipmentLogic / unequip / craftedEquipment / equipmentSystem 四个文件，现合并。
 *
 * 加载方式：equipment.js 是浏览器脚本（`module.exports = EquipmentSystem`），直接 import 真实类；它读
 * globalThis.SIZES 和 CombatEngine（随机源），所以 beforeAll 里挂全局。game 是依赖，用 vi.fn() 桩。
 * game.js 的方法（equipItem / generateCraftedEquipment）走 loadRealGame 沙箱——旧的 equipmentSystem.test.js
 * 把 equipItem 手抄在 mock 里再断言 mock 发了事件，是假阳性，已删。
 *
 * 2026-12-16 在这个文件里锁住的修复（每组都做了反向验证：把 bug 放回去必红）：
 *   1. 有偏洗牌：generateEquipment / previewRefreshStats 用 `sort(randomComparator)` 选属性——
 *      实测 6 个属性时首属性入选率 28.6%、第二 10.9%（期望各 16.7%）。改 CombatEngine.shuffle（Fisher–Yates）。
 *   2. 刷新公式分叉：previewRefreshStats 的百分比属性按 `base × level × rarityMultiplier` 算——
 *      真实数据 gold 武器 lv10 暴击率生成 0.112、刷新一次变 1.60。统一到 calculateStatsFromTemplate。
 *   3. 合成公式分叉：game.js::calculateCraftedEquipmentStats 第四份手抄公式 + Math.max(level) 保底 →
 *      gold 武器 lv10 合成出来暴击率 10（1000%）。统一到 calculateStatsFromTemplate；boots ×1.5 / 保底 两条加成确认为历史遗留，删除。
 *   4. 随机源：11 处 Math.random() 全部改 CombatEngine.rand()，掉落可种子化回放。
 *   5. unequipEquipment：`equipment[slot] = null` 曾误写成 `inventory[slot] = null`（2026-03）。
 *
 * 分块（按被测方法）：
 *   · unequipEquipment + 槽位小工具（原 unequip.test.js）
 *   · generateEquipment / generateEquipmentDrop / getRandomRarity（原 equipmentLogic.test.js）
 *   · 经济公式：精炼成本 / 分解返还 / 刷新成本 / 装备效果汇总
 *   · previewRefreshStats
 *   · game.js::generateCraftedEquipment（原 craftedEquipment.test.js）
 *   · game.js::equipItem / checkAndEquipBetterGearWithPrompt（原 equipmentSystem.test.js，改为真实源码）
 */
import { describe, it, test, expect, vi, beforeEach, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import EquipmentSystem from '../../equipment.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import { eventManager } from '../../src/core/EventManager.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

// ==================== 共享 fixture ====================

/** 真实 sizes.js（equipment.js 读浏览器全局 SIZES；顶层 const 是词法绑定，用独立 vm 加载后从 module.exports 取） */
const SIZES = (() => { const ctx = { module: { exports: {} } }; vm.runInNewContext(readFileSync(new URL('../../sizes.js', import.meta.url), 'utf8'), ctx); return ctx.module.exports; })();
const MAX_INVENTORY = SIZES.MAX_INVENTORY_SIZE;
beforeAll(() => { globalThis.SIZES = SIZES; globalThis.CombatEngine = CombatEngine; });
beforeEach(() => { CombatEngine.resetRng(); });
afterEach(() => { CombatEngine.resetRng(); });

// 真实 metadata 形状（取自 game-metadata.js 的几个模板，数值是缩小的测试值，公式不在这里手抄）
const TEMPLATES = [
    { type: 'weapon', baseStats: { attack: 10, speed: 2, luck: 1, criticalRate: 0.01, critDamage: 5 }, nameSuffixes: [['铁剑', '青锋'], ['飞剑', '雷刃']] },
    { type: 'armor', baseStats: { defense: 8, hp: 50, speed: 1, dodgeRate: 0.005 }, nameSuffixes: [['布甲'], ['灵甲', '玄甲']] },
    { type: 'helmet', baseStats: { defense: 5, hp: 30, luck: 1, accuracy: 0.01 }, nameSuffixes: [['竹冠'], ['道冠', '星冠']] },
];
const RARITIES = [
    { name: 'white', displayName: '凡品', statCount: 1, multiplier: 1.0, pctMultiplier: 1.0 },
    { name: 'blue', displayName: '灵品', statCount: 2, multiplier: 1.5, pctMultiplier: 1.5 },
    { name: 'gold', displayName: '仙品', statCount: 4, multiplier: 2.5, pctMultiplier: 2.5 },
];
const DROP_RATES = {
    normal: { white: 0.60, blue: 0.25, purple: 0.10, gold: 0.04, rainbow: 0.01 },
    elite: { white: 0.35, blue: 0.35, purple: 0.18, gold: 0.09, rainbow: 0.03 },
    boss: { white: 0.10, blue: 0.30, purple: 0.30, gold: 0.20, rainbow: 0.10 },
};

/** 最小 game：equipment.js 会读的状态 + 会调的边界方法（vi.fn 桩，不含被测逻辑） */
function mkGame({ templates = TEMPLATES, rarities = RARITIES, enemy = {}, luck = 0, realm = 0, equipment = {}, inventory = [] } = {}) {
    return {
        persistentState: { player: { realm: { currentRealm: realm }, luck, equipment, inventory }, resources: {} },
        transientState: { enemy: { isBoss: false, isElite: false, ...enemy } },
        metadata: {
            equipmentTemplates: templates, equipmentRarities: rarities, dropRates: DROP_RATES,
            equipmentSlotConfig: { weapon: { name: '武器', image: '', order: 1 }, armor: { name: '护甲', image: '', order: 2 } },
            realmConfig: [{ name: '炼气', pctFactor: 1.0 }, { name: '筑基', pctFactor: 1.2 }],
            equipmentPrefixesByRealm: [['', '青', '紫', '金', '彩'], ['', '灵', '玄', '仙', '神']],
        },
        addBattleLog: vi.fn(), invalidateEquipmentEffectsCache: vi.fn(), updateUI: vi.fn(), updateHealthBars: vi.fn(), updateCharacterModal: vi.fn(),
        uiManager: null,
    };
}
const mk = (opts) => new EquipmentSystem(mkGame(opts));

/** mulberry32：确定性 [0, 1) PRNG */
function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** 去掉行注释和块注释（源码契约测试只看代码，注释里提到 Math.random 不算） */
function codeOnly(src) { return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1'); }

// =====================================================================
// unequipEquipment + 槽位小工具
// =====================================================================
const SWORD = { id: 'w1', name: '白银龙冠', type: 'weapon', rarity: 'epic', stats: { attack: 100 } };

function mkSystem(g) {
    const s = new EquipmentSystem(g);
    // 这两个是纯 DOM 渲染方法，沙箱里 document 为空会走到 null 守卫；这里打桩只为记录"被调过"
    s.updateCharacterEquipmentDisplayModal = vi.fn();
    s.updateRefineInfoModal = vi.fn();
    return s;
}

describe('EquipmentSystem.unequipEquipment（真实源码）', () => {
    let g, s;
    beforeEach(() => { g = mkGame({ equipment: { weapon: SWORD, armor: null } }); s = mkSystem(g); });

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

// =====================================================================
// generateEquipment / generateEquipmentDrop / getRandomRarity / 经济公式 / previewRefreshStats
// =====================================================================
describe('generateEquipment：模板 × 等级 × 品质 → 装备', () => {
    it('整数属性 = floor(base × level × multiplier)，至少 1；百分比属性 = round3(base × pctMultiplier × pctFactor)，不乘 level', () => {
        const s = mk();
        CombatEngine.rng = () => 0.5;                       // 固定随机：洗牌结果确定
        const e = s.generateEquipment('weapon', 2, 'blue');  // blue: multiplier 1.5, pctMultiplier 1.5；level 2 → realmConfig[1].pctFactor 1.2
        expect(e.type).toBe('weapon');
        expect(e.level).toBe(2);
        expect(e.rarity).toBe('blue');
        expect(e.rarityDisplayName).toBe('灵品');
        expect(e.rarityMultiplier).toBe(1.5);
        expect(e.refineLevel).toBe(0);
        expect(e.realmName).toBe('筑基');
        // 只取 statCount=2 条
        const names = Object.keys(e.stats);
        expect(names).toHaveLength(2);
        for (const [k, v] of Object.entries(e.stats)) {
            const base = TEMPLATES[0].baseStats[k];
            if (['criticalRate', 'critDamage'].includes(k)) expect(v).toBeCloseTo(Math.round(base * 1.5 * 1.2 * 1000) / 1000, 9);
            else expect(v).toBe(Math.max(1, Math.floor(base * 2 * 1.5)));
        }
    });

    it('等级 1 → realmConfig[0]；超出 realmConfig 长度 → pctFactor 回退 1、realmName 回退「等级N」', () => {
        const s = mk();
        CombatEngine.rng = () => 0.5;
        expect(s.generateEquipment('armor', 1, 'white').realmName).toBe('炼气');
        const far = s.generateEquipment('armor', 9, 'white');
        expect(far.realmName).toBe('等级9');
        // dodgeRate 0.005 × 1 × 1 = 0.005（pctFactor 回退 1）
        if (far.stats.dodgeRate !== undefined) expect(far.stats.dodgeRate).toBeCloseTo(0.005, 9);
    });

    it('名字 = 前缀（装备等级对应境界 × 品质）+ 后缀（同境界池按随机）；境界超出前缀表取最后一档', () => {
        const s = mk();
        CombatEngine.rng = () => 0.5;
        const e = s.generateEquipment('weapon', 2, 'gold');
        expect(e.name).toBe('仙' + '雷刃');          // level 2 → realmIdx 1；gold idx 3 → prefixes[1][3] = '仙'；suffixIndex = floor(0.5 × 2) = 1
        const far = s.generateEquipment('weapon', 9, 'white');
        expect(far.name.startsWith('飞剑') || far.name.startsWith('雷刃')).toBe(true);   // 前缀表最后一档 white = ''
    });

    it('品质不在表里：multiplier / statCount 回退 1，display 用原名；模板不存在：回退默认装备 + console.warn', () => {
        const s = mk();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        CombatEngine.rng = () => 0.5;
        const odd = s.generateEquipment('helmet', 1, 'legendary');
        expect(Object.keys(odd.stats)).toHaveLength(1);
        expect(odd.rarityDisplayName).toBe('legendary');
        expect(odd.rarityMultiplier).toBe(1);
        const none = s.generateEquipment('ring', 1, 'white');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('未找到装备类型 ring'));
        expect(none.stats).toEqual({ attack: 10, defense: 5 });
        warn.mockRestore();
    });

    it('nameSuffixes 是一维数组时直接用（旧模板兼容）', () => {
        const s = mk({ templates: [{ type: 'boots', baseStats: { defense: 5 }, nameSuffixes: ['布履', '云履'] }] });
        // 两次 roll：第 1 次洗牌（5 个属性只需 1 次？不——只有 1 个属性，Fisher–Yates 循环 0 次）、第 1 次实际 roll = suffixIndex
        CombatEngine.rng = () => 0;                     // suffixIndex = floor(0 × 2) = 0
        expect(s.generateEquipment('boots', 1, 'white').name).toBe('布履');
    });
});

describe('generateEquipment：属性抽取用 Fisher–Yates（曾用 sort(() => Math.random() - 0.5)，有偏）', () => {
    it('每个属性入选频率均匀（±2%）', () => {
        const s = mk();
        CombatEngine.rng = seeded(20261216);
        const K = Object.keys(TEMPLATES[0].baseStats).length;        // 5
        const PICK = 2;                                               // blue
        const N = 6000;
        const count = Object.fromEntries(Object.keys(TEMPLATES[0].baseStats).map(k => [k, 0]));
        for (let i = 0; i < N; i++) { const e = s.generateEquipment('weapon', 1, 'blue'); for (const k of Object.keys(e.stats)) count[k]++; }
        const expected = N * PICK / K;
        for (const [k, c] of Object.entries(count)) {
            expect(Math.abs(c - expected) / expected, `${k} 入选率 ${(c / N).toFixed(3)}`).toBeLessThan(0.02);
        }
    });

    it('源码里不再有 sort(() => Math.random() - 0.5)', () => {
        const src = codeOnly(readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8'));
        expect(src).not.toMatch(/sort\(\s*\(\s*\)\s*=>\s*Math\.random\(\)\s*-\s*0\.5/);
        expect(src).not.toMatch(/sort\(\s*\(\s*\)\s*=>\s*this\.rand\(\)\s*-\s*0\.5/);
    });
});

describe('随机源：equipment.js 的全部随机走 CombatEngine.rand()，可用种子复现', () => {
    it('同种子两次 generateEquipmentDrop 结果一致；Math.random 被调用 0 次', () => {
        const s = mk({ enemy: { isBoss: true }, realm: 1 });
        const spy = vi.spyOn(Math, 'random');
        CombatEngine.rng = seeded(7);
        const a = s.generateEquipmentDrop();
        const b = (CombatEngine.rng = seeded(7), s.generateEquipmentDrop());
        expect(spy).not.toHaveBeenCalled();
        expect(a).toEqual(b);
        spy.mockRestore();
    });

    it('源码里没有 Math.random（注释除外）', () => {
        const src = codeOnly(readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8'));
        expect(src).not.toMatch(/Math\.random/);
    });
});

// ==================== generateEquipmentDrop / getRandomRarity ====================

describe('generateEquipmentDrop', () => {
    it('掉率：BOSS 必掉（rand 恒 < 1）、精英 0.8、普通 0.5；rand 恰好等于掉率时也掉（> 才不掉）', () => {
        const s = mk();
        for (const [kind, p] of [['normal', 0.5], ['elite', 0.8]]) {
            s.game.transientState.enemy = { isBoss: false, isElite: kind === 'elite' };
            CombatEngine.rng = () => p;                      // 第一 roll = 掉率 → 掉（> 才不掉）
            expect(s.generateEquipmentDrop(), kind).not.toBeNull();
            CombatEngine.rng = () => p + 0.0001;             // 略大于掉率 → 不掉
            expect(s.generateEquipmentDrop(), kind).toBeNull();
        }
        s.game.transientState.enemy = { isBoss: true };
        CombatEngine.rng = () => 0.999999;                   // BOSS：任何 [0, 1) 都掉
        expect(s.generateEquipmentDrop()).not.toBeNull();
    });

    it('装备等级 = 境界 + 1；模板按随机索引；类型传给 generateEquipment', () => {
        const s = mk({ enemy: { isBoss: true }, realm: 3 });
        CombatEngine.rng = () => 0.0;                        // 掉落 → templateIndex 0 → 品质累计第一个 white
        const e = s.generateEquipmentDrop();
        expect(e.type).toBe('weapon');
        expect(e.level).toBe(4);
        expect(e.rarity).toBe('white');
    });

    it('metadata 缺 equipmentTemplates 时会抛——调用方应保证；这里锁现状（避免静默返回 undefined）', () => {
        const s = mk({ enemy: { isBoss: true } });
        s.game.metadata.equipmentTemplates = undefined;
        CombatEngine.rng = () => 0;
        expect(() => s.generateEquipmentDrop()).toThrow();
    });
});

describe('getRandomRarity：按怪物类型取表，幸运把概率从低品质挪到高品质，然后归一化', () => {
    const s = mk();
    const pick = (rates, rand, luck = 0) => { s.game.metadata.dropRates = { ...DROP_RATES, ...rates }; s.game.transientState.enemy = rates.enemy || {}; s.game.persistentState.player.luck = luck; CombatEngine.rng = () => rand; return s.getRandomRarity(); };

    it('BOSS / 精英 / 普通各走自己的表（累计边界含等号：rand <= cumulative）', () => {
        s.game.transientState.enemy = { isBoss: false, isElite: false }; CombatEngine.rng = () => 0.5;
        expect(s.getRandomRarity()).toBe('white');           // normal: 0.5 ≤ .6 → white
        s.game.transientState.enemy = { isBoss: false, isElite: false }; CombatEngine.rng = () => 0.7;
        expect(s.getRandomRarity()).toBe('blue');            // .6 < 0.7 ≤ .85 → blue
        s.game.transientState.enemy = { isBoss: true }; CombatEngine.rng = () => 0.7;
        expect(s.getRandomRarity()).toBe('purple');          // boss: .1 + .3 < 0.7 ≤ .7 → purple（同一 rand 不同表）
    });

    it('幸运 0：各品质累计边界与表一致', () => {
        s.game.transientState.enemy = { isBoss: true }; s.game.persistentState.player.luck = 0;
        CombatEngine.rng = () => 0.10; expect(s.getRandomRarity()).toBe('white');      // 边界：rand <= 累计 → white（.1）
        CombatEngine.rng = () => 0.11; expect(s.getRandomRarity()).toBe('blue');       // .1 < rand ≤ .4
        CombatEngine.rng = () => 0.40; expect(s.getRandomRarity()).toBe('blue');
        CombatEngine.rng = () => 0.41; expect(s.getRandomRarity()).toBe('purple');     // .4 < rand ≤ .7
        CombatEngine.rng = () => 0.71; expect(s.getRandomRarity()).toBe('gold');       // .7 < rand ≤ .9
        CombatEngine.rng = () => 0.91; expect(s.getRandomRarity()).toBe('rainbow');    // .9 < rand ≤ 1
    });

    it('幸运 > 0：white 下降、purple / gold / rainbow 上升；归一化后总和仍为 1', () => {
        s.game.transientState.enemy = { isBoss: true }; s.game.persistentState.player.luck = 20;
        // luckBonus = 0.1：white max(0, .1 - .3) = 0；blue .3 - .15 = .15；purple .3 + .1 = .4；gold .2 + .15 = .35；rainbow .1 + .05 = .15；总 1.05
        // 归一化累计：white 0 → blue .1429 → purple .5238 → gold .8571 → rainbow 1.0
        CombatEngine.rng = () => 0.10; expect(s.getRandomRarity()).toBe('blue');       // luck 0 时是 white
        CombatEngine.rng = () => 0.50; expect(s.getRandomRarity()).toBe('purple');
        CombatEngine.rng = () => 0.80; expect(s.getRandomRarity()).toBe('gold');
        CombatEngine.rng = () => 0.99; expect(s.getRandomRarity()).toBe('rainbow');
    });

    it('幸运极高把 white / blue 压到 0：只剩高品质', () => {
        s.game.transientState.enemy = { isBoss: true }; s.game.persistentState.player.luck = 1000;
        for (const r of [0.01, 0.3, 0.6, 0.99]) { CombatEngine.rng = () => r; expect(['purple', 'gold', 'rainbow']).toContain(s.getRandomRarity()); }
    });

    it('rand 超过全部累计（浮点误差 / 越界）→ 不抛，回退 white', () => {
        s.game.transientState.enemy = { isBoss: true }; s.game.persistentState.player.luck = 0;
        CombatEngine.rng = () => 1.5;                      // [0,1) 之外：任何累计都命中不了 → 走末尾 return "white"
        expect(s.getRandomRarity()).toBe('white');
    });
});

// ==================== 经济公式 ====================

describe('calculateRefineCost / calculateDisassembleReturns / calculateRefreshCost', () => {
    const s = mk();

    it('精炼成本表 +0→+10 单调递增；超范围回 0；总计与注释一致（478,000 灵石 / 9,060 玄铁）', () => {
        const all = Array.from({ length: 10 }, (_, i) => s.calculateRefineCost(i));
        expect(all[0]).toEqual({ spiritStones: 500, iron: 30 });
        expect(all[9]).toEqual({ spiritStones: 180000, iron: 3000 });
        for (let i = 1; i < 10; i++) { expect(all[i].spiritStones).toBeGreaterThan(all[i - 1].spiritStones); expect(all[i].iron).toBeGreaterThan(all[i - 1].iron); }
        expect(all.reduce((a, c) => a + c.spiritStones, 0)).toBe(478000);
        expect(all.reduce((a, c) => a + c.iron, 0)).toBe(9060);
        expect(s.calculateRefineCost(10)).toEqual({ spiritStones: 0, iron: 0 });
        expect(s.calculateRefineCost(-1)).toEqual({ spiritStones: 0, iron: 0 });
    });

    it('分解：品质基础 + 精炼累计的 50%（向下取整）；非标准品质只退精炼部分；+0 非标准品质退 0', () => {
        expect(s.calculateDisassembleReturns({ rarity: 'white', refineLevel: 0 })).toEqual({ spiritStones: 5, iron: 15 });
        expect(s.calculateDisassembleReturns({ rarity: 'rainbow', refineLevel: 0 })).toEqual({ spiritStones: 50, iron: 110 });
        // +3：floor(500/2)+floor(1500/2)+floor(3000/2) = 250+750+1500 = 2500；iron 15+30+60 = 105
        expect(s.calculateDisassembleReturns({ rarity: 'blue', refineLevel: 3 })).toEqual({ spiritStones: 12 + 2500, iron: 30 + 105 });
        expect(s.calculateDisassembleReturns({ rarity: 'legendary', refineLevel: 1 })).toEqual({ spiritStones: 250, iron: 15 });
        expect(s.calculateDisassembleReturns({ rarity: 'legendary' })).toEqual({ spiritStones: 0, iron: 0 });
        expect(s.calculateDisassembleReturns({})).toEqual({ spiritStones: 0, iron: 0 });
    });

    it('刷新成本 = floor(base × 品质系数 × (1 + 精炼 × 0.15))；未知品质按 1.0', () => {
        expect(s.calculateRefreshCost({ rarity: 'white', refineLevel: 0 })).toEqual({ herbs: 30, iron: 20, spiritStones: 10 });
        // gold 2.8 × (1 + 4 × 0.15 = 1.6) = 4.48 → 134 / 89 / 44
        expect(s.calculateRefreshCost({ rarity: 'gold', refineLevel: 4 })).toEqual({ herbs: 134, iron: 89, spiritStones: 44 });
        expect(s.calculateRefreshCost({ rarity: 'nope' })).toEqual({ herbs: 30, iron: 20, spiritStones: 10 });
    });
});

// ==================== calculateEquipmentEffects / calculateEquipmentStats ====================

describe('calculateEquipmentEffects：各槽位累加，精炼按属性类型加成（百分比 +0.5%/级，整数 max(级, floor(值×级×0.1)))', () => {
    it('空槽位跳过；stats 为 null 跳过；精炼加成按类型', () => {
        const s = mk();
        s.game.persistentState.player.equipment = {
            weapon: { stats: { attack: 100, criticalRate: 0.05 }, refineLevel: 4 },     // attack +max(4, 40)=+40；crit +0.02
            armor: { stats: { defense: 50 }, refineLevel: 0 },
            helmet: null,
            boots: { stats: null },
            ring: { stats: { hp: 200, luck: 3, critDamage: 20 }, refineLevel: 2 },      // hp +max(2, 40)=+40；luck +max(2,0)=+2；critDamage 百分比类 +0.01
        };
        const e = s.calculateEquipmentEffects();
        expect(e.attack).toBe(140);
        expect(e.criticalRate).toBeCloseTo(0.07, 9);
        expect(e.defense).toBe(50);
        expect(e.hp).toBe(240);
        expect(e.luck).toBe(5);
        expect(e.critDamage).toBeCloseTo(20.01, 9);
        expect(e.dodgeRate).toBe(0);                       // 未出现的是 0 不是 undefined（UI 直接读）
        expect(Object.keys(e)).toHaveLength(13);
    });

    it('calculateEquipmentStats（旧接口）：整数 floor、百分比 round2', () => {
        const s = mk();
        const st = s.calculateEquipmentStats({ baseStats: { attack: 10, criticalRate: 0.03 } }, 3, { multiplier: 1.5 });
        expect(st).toEqual({ attack: 45, criticalRate: 0.14 });     // 0.03 × 3 × 1.5 = 0.135 → 0.14（round2 的 0.135 浮点是 0.135 → 0.14? JS: Math.round(13.5)/100 = 0.14）
        expect(s.calculateEquipmentStats({ baseStats: { attack: 10 } }, 3, null)).toEqual({ attack: 30 });
    });
});

// ==================== 刷新属性（previewRefreshStats）====================

// 2026-12-16 发现（严重）：刷新时百分比属性用错了公式——整型属性的 `base × level × rarityMultiplier`，
// 而生成用的是 `base × pctMultiplier × pctFactor`（不乘 level）。真实数据：gold 武器 level 10 暴击率生成 0.112，
// 刷新一次变 1.60（160%），critDamage 22.4 → 320。刷新材料只要 134 灵草 / 89 玄铁 / 44 灵石。
describe('previewRefreshStats：百分比属性与生成同公式（曾乘 level → 暴击率放大 10 倍）', () => {
    function setup(item = {}) {
        const s = mk();
        CombatEngine.rng = () => 0.5;                         // variance 1.0，suffixIndex 确定
        const base = { id: 'w1', type: 'weapon', level: 10, rarity: 'gold', refineLevel: 0, name: '仙飞剑',
            stats: { attack: 300, criticalRate: 0.1 }, ...item };
        s.game.persistentState.player.equipment = { weapon: base };
        s.game.persistentState.resources = { herbs: 1000, iron: 1000, spiritStones: 1000 };
        s.showRefreshConfirmModal = vi.fn();
        return s;
    }

    it('百分比属性 = round3(base × pctMultiplier × pctFactor × variance)，不乘 level——与 generateEquipment 同量级', () => {
        const s = setup();
        expect(s.previewRefreshStats('weapon')).toBe(true);
        const ns = s.pendingRefresh.newStats;
        // gold pctMultiplier 2.5（本文件 RARITIES）；level 10 → realmConfig 只有 2 项 → pctFactor 回退 1
        if (ns.criticalRate !== undefined) expect(ns.criticalRate).toBeCloseTo(0.01 * 2.5 * 1 * 1.0, 9);     // 旧公式给 0.01 * 10 * 2.5 = 0.25
        if (ns.critDamage !== undefined) expect(ns.critDamage).toBeCloseTo(5 * 2.5 * 1 * 1.0, 9);           // 旧公式给 5 * 10 * 2.5 = 125
        // 整数属性仍 = floor(base × level × multiplier × variance)
        if (ns.attack !== undefined) expect(ns.attack).toBe(Math.floor(10 * 10 * 2.5 * 1.0));
        if (ns.speed !== undefined) expect(ns.speed).toBe(Math.floor(2 * 10 * 2.5 * 1.0));
    });

    it('variance 在 [0.8, 1.2) 内生效：rand=0 → 0.8，rand→1 → 1.2', () => {
        const s = setup();
        CombatEngine.rng = () => 0;                            // 每条属性 variance = 0.8；洗牌每次 j=0
        s.previewRefreshStats('weapon');
        const lo = s.pendingRefresh.newStats;
        CombatEngine.rng = () => 0.999999;                     // variance → 1.2
        s.previewRefreshStats('weapon');
        const hi = s.pendingRefresh.newStats;
        for (const k of Object.keys(lo)) {
            if (hi[k] === undefined) continue;
            expect(hi[k] / lo[k], k).toBeCloseTo(1.2 / 0.8, 1);
        }
    });

    it('等级 1 和等级 10 的百分比属性相同（不随 level 放大）；整数属性放大 10 倍', () => {
        const s1 = setup({ level: 1 }); s1.previewRefreshStats('weapon');
        const s10 = setup({ level: 10 }); s10.previewRefreshStats('weapon');
        const a = s1.pendingRefresh.newStats, b = s10.pendingRefresh.newStats;
        for (const k of ['criticalRate', 'critDamage']) {
            if (a[k] !== undefined && b[k] !== undefined) expect(b[k], k).toBeCloseTo(a[k], 9);
        }
        if (a.attack !== undefined && b.attack !== undefined) expect(b.attack / a.attack).toBeCloseTo(10, 1);
    });

    it('材料不足 / 没有装备 / 模板不存在 → false 且不扣材料', () => {
        const s = setup();
        s.game.persistentState.resources = { herbs: 0, iron: 0, spiritStones: 0 };
        expect(s.previewRefreshStats('weapon')).toBe(false);
        s.game.persistentState.resources = { herbs: 1000, iron: 1000, spiritStones: 1000 };
        s.game.persistentState.player.equipment.weapon = null;
        expect(s.previewRefreshStats('weapon')).toBe(false);
        s.game.persistentState.player.equipment.weapon = { id: 'x', type: 'ring', level: 1, rarity: 'white', stats: {} };
        expect(s.previewRefreshStats('weapon')).toBe(false);
        expect(s.game.addBattleLog).toHaveBeenCalledTimes(3);
        expect(s.pendingRefresh).toBeUndefined();
    });

    it('成功：扣材料、pendingRefresh 记录 old/new、调 showRefreshConfirmModal', () => {
        const s = setup();
        s.previewRefreshStats('weapon');
        // 刷新成本用独立的 rarityMultipliers 表：gold 2.8 → herbs floor(30×2.8)=84, iron 56, spiritStones 28
        expect(s.game.persistentState.resources).toEqual({ herbs: 916, iron: 944, spiritStones: 972 });
        expect(s.pendingRefresh).toMatchObject({ slot: 'weapon', oldStats: { attack: 300, criticalRate: 0.1 }, oldName: '仙飞剑' });
        expect(s.pendingRefresh.newStats).toBeTruthy();
        expect(s.pendingRefresh.cost).toEqual({ herbs: 84, iron: 56, spiritStones: 28 });
        expect(s.showRefreshConfirmModal).toHaveBeenCalledTimes(1);
    });
});

// ==================== 小工具 ====================

describe('槽位 / 品质小工具', () => {
    const s = mk();
    it('getRarityIndex', () => {
        expect(['white', 'blue', 'purple', 'gold', 'rainbow'].map(s.getRarityIndex.bind(s))).toEqual([0, 1, 2, 3, 4]);
        expect(s.getRarityIndex('nope')).toBe(-1);
    });
    it('isEquipmentEquipped：按 id 比对各槽位；没有 equipment 返回 false', () => {
        s.game.persistentState.player.equipment = { weapon: { id: 'a' }, armor: null };
        expect(s.isEquipmentEquipped({ id: 'a' })).toBe(true);
        expect(s.isEquipmentEquipped({ id: 'b' })).toBe(false);
        s.game.persistentState.player.equipment = undefined;
        expect(s.isEquipmentEquipped({ id: 'a' })).toBe(false);
    });
    it('getRarityColor / getEquipmentIcon：未知回退', () => {
        expect(typeof s.getRarityColor('white')).toBe('string');
        expect(s.getEquipmentIcon('weapon')).toBeTruthy();
    });
});

describe('getEquipmentColor：品质色单一来源（白装 = 冷灰白系，和 .q-rarity-white / .q-pet-q0 同色）', () => {
    // 2026-12-17 L3 ⑫：白装旧值 text-ink-soft #7A6560 / border-line/40（墨 40%）在暖纸底上「看不见是白装」；
    // 且和 CSS .quality-white #9C8C85、.q-rarity-white #5F6B7A 三处不一致。统一：字 #5F6B7A / 描边 #C9BAB2 / 底 #EEF1F4
    const s = mk();
    const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    it('white 三档：text = quality-white、border = border-quality-white、color = #C9BAB2；其它品质仍是 -400 深档', () => {
        expect(s.getEquipmentColor('white', 'text')).toBe('quality-white');
        expect(s.getEquipmentColor('白色', 'text')).toBe('quality-white');
        expect(s.getEquipmentColor('white', 'border')).toBe('border-quality-white');
        expect(s.getEquipmentColor('white', 'color')).toBe('#C9BAB2');
        expect(s.getEquipmentColor('blue', 'text')).toBe('text-blue-400');
        expect(s.getEquipmentColor('gold', 'border')).toBe('border-yellow-400');
        expect(s.getEquipmentColor('nope', 'text')).toBe('quality-white');     // 未知 → 白
    });
    it('getEquipmentColorClass(item)：按 rarityDisplayName / rarity 取；白装名 class 为 quality-white（不再是 text-ink-soft）', () => {
        expect(s.getEquipmentColorClass({ rarity: 'white' })).toBe('quality-white');
        expect(s.getEquipmentColorClass({ rarityDisplayName: '白色', rarity: 'white' })).toBe('quality-white');
        expect(s.getEquipmentColorClass({ rarity: 'purple' })).toBe('text-purple-400');
    });
    it('CSS：.quality-white #5F6B7A / .border-quality-white #C9BAB2，与 .q-rarity-white --qc/--qb 同值；不再有 .quality-white 暖灰旧值', () => {
        expect(HTML).toMatch(/\n\s*\.quality-white\s*\{\s*color:\s*#5F6B7A;\s*\}/);
        expect(HTML).toMatch(/\n\s*\.border-quality-white\s*\{\s*border-color:\s*#C9BAB2;\s*\}/);
        expect(HTML).toMatch(/\.q-rarity-white\s*\{[^}]*--qc:\s*#5F6B7A;[^}]*--qb:\s*#EEF1F4;/);
        expect(HTML).not.toMatch(/\.quality-white\s*\{\s*color:\s*#9C8C85/);
    });
});

// =====================================================================
// game.js::generateCraftedEquipment（合成装备）—— 真实 game.js + 真实 EquipmentSystem
// =====================================================================
const CRAFT_TEMPLATES = [
    { type: 'weapon', baseStats: { attack: 10, speed: 2, criticalRate: 0.05, critDamage: 10 }, nameSuffixes: [['铁剑', '青锋'], ['飞剑', '雷刃']] },
    { type: 'boots', baseStats: { defense: 5, luck: 1 }, nameSuffixes: [['布履'], ['云履']] },
];
const CRAFT_RARITIES = [
    { name: 'white', displayName: '凡品', statCount: 1, multiplier: 1.0, pctMultiplier: 1.0 },
    { name: 'gold', displayName: '仙品', statCount: 4, multiplier: 3.2, pctMultiplier: 1.6 },
];

/** 真实 game 原型（loadRealGame，文件末尾定义 Game）+ 真实 EquipmentSystem；下面块里的 loadRealGame 在 describe 之前求值 */
function mkCraftGame() {
    const g = createGameInstance(Game);
    g.metadata = { equipmentTemplates: CRAFT_TEMPLATES, equipmentRarities: CRAFT_RARITIES, realmConfig: [{ name: '炼气', pctFactor: 1.0 }, { name: '筑基', pctFactor: 1.1 }],
        equipmentPrefixesByRealm: [['', '灵', '玄', '仙', '彩'], ['', '灵', '玄', '仙', '彩']] };
    g.equipmentSystem = new EquipmentSystem(g);
    return g;
}

describe('generateCraftedEquipment：属性公式与掉落一致（真实 game.js + EquipmentSystem）', () => {
    it('百分比属性不乘 level：level 10 gold 武器 criticalRate = 0.05 × 1.6 = 0.08（旧公式 1.6 = 160%）', () => {
        const g = mkCraftGame();
        CombatEngine.rng = () => 0.999999;                        // 洗牌确定，4 条全选
        const e = g.generateCraftedEquipment('weapon', 10, 'gold');
        expect(Object.keys(e.stats)).toHaveLength(4);
        expect(e.stats.criticalRate).toBeCloseTo(0.08, 9);
        expect(e.stats.critDamage).toBeCloseTo(16, 9);
        expect(e.stats.attack).toBe(Math.floor(10 * 10 * 3.2));
        expect(e.rarity).toBe('gold');
        expect(e.level).toBe(10);
    });

    it('level 2 用 realmConfig[1].pctFactor 1.1', () => {
        const g = mkCraftGame();
        CombatEngine.rng = () => 0.999999;
        expect(g.generateCraftedEquipment('weapon', 2, 'gold').stats.criticalRate).toBeCloseTo(0.05 * 1.6 * 1.1, 9);
    });

    it('合成装备与同等级同品质掉落装备的百分比属性同分布（各 2000 件，均值差 < 2%）', () => {
        const g = mkCraftGame();
        const sum = (items, k) => items.filter(e => e.stats[k] !== undefined).reduce((a, e) => a + e.stats[k], 0) / Math.max(1, items.filter(e => e.stats[k] !== undefined).length);
        const N = 2000;
        const craft = [], drop = [];
        CombatEngine.rng = seeded(1);  for (let i = 0; i < N; i++) craft.push(g.generateCraftedEquipment('weapon', 10, 'gold'));
        CombatEngine.rng = seeded(1);  for (let i = 0; i < N; i++) drop.push(g.equipmentSystem.generateEquipment('weapon', 10, 'gold'));
        for (const k of ['criticalRate', 'critDamage', 'attack']) {
            expect(Math.abs(sum(craft, k) - sum(drop, k)) / sum(drop, k), k).toBeLessThan(0.02);
        }
    });

    it('名字：二维 nameSuffixes 按境界池取一个（不是 "仙飞剑,雷刃"）', () => {
        const g = mkCraftGame();
        CombatEngine.rng = () => 0;                               // suffixIndex 0 → level 10 → realmIdx 钳到最后一档
        const e = g.generateCraftedEquipment('weapon', 10, 'gold');
        expect(e.name).toBe('仙飞剑');
        expect(e.name).not.toContain(',');
    });

    it('随机走 CombatEngine.rand()：同种子两次合成一致；Math.random 调用 0 次', () => {
        const g = mkCraftGame();
        const spy = vi.spyOn(Math, 'random');
        CombatEngine.rng = seeded(9); const a = g.generateCraftedEquipment('weapon', 10, 'gold');
        CombatEngine.rng = seeded(9); const b = g.generateCraftedEquipment('weapon', 10, 'gold');
        expect(a.stats).toEqual(b.stats);
        expect(a.name).toBe(b.name);
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    it('模板不存在 → null；品质不在表里 → 不抛（multiplier / displayName 回退；statCount 回退 3，与原实现一致）', () => {
        const g = mkCraftGame();
        expect(g.generateCraftedEquipment('ring', 1, 'white')).toBeNull();
        CombatEngine.rng = () => 0;
        const odd = g.generateCraftedEquipment('weapon', 1, 'legendary');
        expect(Object.keys(odd.stats)).toHaveLength(3);
        expect(odd.rarityDisplayName).toBe('legendary');
        expect(odd.rarityMultiplier).toBe(1);
    });

    it('calculateCraftedEquipmentStats 直接调用：与 equipmentSystem.calculateStatsFromTemplate 等价', () => {
        const g = mkCraftGame();
        CombatEngine.rng = () => 0.999999;
        const viaGame = g.calculateCraftedEquipmentStats(CRAFT_TEMPLATES[0], 3, CRAFT_RARITIES[1]);
        const viaEq = g.equipmentSystem.calculateStatsFromTemplate(CRAFT_TEMPLATES[0], Object.keys(CRAFT_TEMPLATES[0].baseStats), 3, 'gold');
        expect(viaGame).toEqual(viaEq);
    });
});


// =====================================================================
// game.js::equipItem / checkAndEquipBetterGearWithPrompt —— 真实 game.js（loadRealGame）
// 旧 equipmentSystem.test.js 把这两个方法手抄在 mock 里再断言 mock 发了事件（源码坏了照样绿），已删。
// game.js 用裸标识符 eventManager（浏览器里由 <script type="module" src="event-manager-browser.js"> 挂到 window，
// 在 onload 建游戏之前就执行完）；沙箱里要手动挂同一个真实实例，并复用 src/core/EventManager.js 的单例以便断言。
// =====================================================================
const { Game, sandbox: GAME_SANDBOX } = loadRealGame({ files: [] });
GAME_SANDBOX.eventManager = eventManager;

/** 真实 game 原型 + 最小状态；equipmentSystem 挂真实类，DOM 走沙箱默认的空 document */
function mkRealGame() {
    const g = createGameInstance(Game);
    g.persistentState = { player: { equipment: { weapon: null, armor: null }, inventory: [], combatPower: 0 }, resources: {} };
    g.transientState = { battle: { battleLog: [] }, enemy: null };
    g.metadata = mkGame().metadata;
    g.equipmentSystem = new EquipmentSystem(g);
    g.equipmentSystem.updateCharacterEquipmentDisplay = vi.fn();
    g.equipmentSystem.updateCharacterEquipmentDisplayModal = vi.fn();
    g.equipmentSystem.getStatsDescription = vi.fn(() => 'atk+1');
    g.equipmentSystem.getEquipmentColorClass = vi.fn(() => 'text-white');
    g.equipmentSystem.getSlotDisplayName = vi.fn((t) => t);
    g.calculateEquipmentCombatPower = vi.fn((item) => item ? ((item.stats && item.stats.attack) || 0) + 10 * (item.refineLevel || 0) : 0);
    g.invalidateEquipmentEffectsCache = vi.fn();
    g.updateUI = vi.fn();
    g.updateCharacterModal = vi.fn();
    g.updateHealthBars = vi.fn();
    g.addBattleLog = vi.fn();
    g.showEquipReplacePrompt = vi.fn();
    g.showEquipUpgradePrompt = vi.fn();
    return g;
}

describe('game.js::equipItem（真实源码）', () => {
    let g;
    beforeEach(() => { eventManager.clear(); g = mkRealGame(); });
    afterEach(() => eventManager.clear());

    it('装备到空槽：先发 equipment:equip（replacedItem = null），再穿、缓存失效、重算效果、刷新面板', () => {
        const cb = vi.fn(); eventManager.on('equipment:equip', cb);
        const sword = { id: 's1', name: '铁剑', type: 'weapon', stats: { attack: 10 } };
        g.equipItem(sword);
        expect(cb).toHaveBeenCalledTimes(1);
        const ev = cb.mock.calls[0][0];
        expect(ev.name).toBe('equipment:equip');
        expect(ev.data).toMatchObject({ item: sword, replacedItem: null, slot: 'weapon' });
        expect(ev.data.timestamp).toBeGreaterThan(0);
        expect(g.persistentState.player.equipment.weapon).toBe(sword);
        expect(g.persistentState.player.inventory).toEqual([]);
        expect(g.invalidateEquipmentEffectsCache).toHaveBeenCalledTimes(1);
        expect(g.equipmentSystem.updateCharacterEquipmentDisplay).toHaveBeenCalledTimes(1);
        expect(g.equipmentSystem.updateCharacterEquipmentDisplayModal).toHaveBeenCalledTimes(1);
        expect(g.updateUI).toHaveBeenCalledTimes(1);
    });

    it('替换：旧装备进背包尾部，事件里 replacedItem 是旧装备', () => {
        const cb = vi.fn(); eventManager.on('equipment:equip', cb);
        const old = { id: 'old', name: '木剑', type: 'weapon' };
        const fresh = { id: 'new', name: '铁剑', type: 'weapon' };
        g.persistentState.player.equipment.weapon = old;
        g.equipItem(fresh);
        expect(cb.mock.calls[0][0].data.replacedItem).toBe(old);
        expect(g.persistentState.player.equipment.weapon).toBe(fresh);
        expect(g.persistentState.player.inventory).toEqual([old]);
    });

    it('inventory 不存在时先建数组再放旧装备；有 uiManager.updatePlayerStats 时走它不走 updateUI', () => {
        const old = { id: 'old', type: 'armor' }, fresh = { id: 'new', type: 'armor' };
        g.persistentState.player.equipment.armor = old;
        g.persistentState.player.inventory = undefined;
        g.uiManager = { updatePlayerStats: vi.fn() };
        g.equipItem(fresh);
        expect(g.persistentState.player.inventory).toEqual([old]);
        expect(g.uiManager.updatePlayerStats).toHaveBeenCalledTimes(1);
        expect(g.updateUI).not.toHaveBeenCalled();
    });

    it('eventManager 不存在时不抛（typeof 守卫）', () => {
        const sword = { id: 'x', type: 'weapon' };
        delete GAME_SANDBOX.eventManager;
        try {
            const g2 = mkRealGame();
            expect(() => g2.equipItem(sword)).not.toThrow();
            expect(g2.persistentState.player.equipment.weapon).toBe(sword);
            expect(() => g2.checkAndEquipBetterGearWithPrompt(sword)).not.toThrow();
        } finally { GAME_SANDBOX.eventManager = eventManager; }
    });
});

describe('game.js::checkAndEquipBetterGearWithPrompt（真实源码）', () => {
    let g;
    beforeEach(() => { eventManager.clear(); g = mkRealGame(); });
    afterEach(() => eventManager.clear());

    it('空槽 → 发 equipment:check（currentItem = null）+ showEquipReplacePrompt(item, null)，return true', () => {
        const cb = vi.fn(); eventManager.on('equipment:check', cb);
        const sword = { id: 's1', name: '铁剑', type: 'weapon', stats: { attack: 10 } };
        expect(g.checkAndEquipBetterGearWithPrompt(sword)).toBe(true);
        expect(cb.mock.calls[0][0].data).toMatchObject({ newItem: sword, currentItem: null, slot: 'weapon' });
        expect(g.showEquipReplacePrompt).toHaveBeenCalledWith(sword, null);
        expect(g.showEquipUpgradePrompt).not.toHaveBeenCalled();
    });

    it('新装备总战力更高 → showEquipReplacePrompt(new, current)，return true', () => {
        eventManager.on('equipment:check', vi.fn());
        const cur = { id: 'c', type: 'weapon', stats: { attack: 50 }, refineLevel: 0 };     // power 50
        const fresh = { id: 'f', type: 'weapon', stats: { attack: 80 }, refineLevel: 0 };    // power 80
        g.persistentState.player.equipment.weapon = cur;
        expect(g.checkAndEquipBetterGearWithPrompt(fresh)).toBe(true);
        expect(g.showEquipReplacePrompt).toHaveBeenCalledWith(fresh, cur);
    });

    it('总战力不如当前、但基础战力更高 → showEquipUpgradePrompt，return true（旧 mock 测试里没有这条分支）', () => {
        eventManager.on('equipment:check', vi.fn());
        const cur = { id: 'c', type: 'weapon', stats: { attack: 20 }, refineLevel: 5 };     // power 70，base 20
        const fresh = { id: 'f', type: 'weapon', stats: { attack: 50 }, refineLevel: 0 };    // power 50，base 50
        g.persistentState.player.equipment.weapon = cur;
        expect(g.checkAndEquipBetterGearWithPrompt(fresh)).toBe(true);
        expect(g.showEquipReplacePrompt).not.toHaveBeenCalled();
        expect(g.showEquipUpgradePrompt).toHaveBeenCalledWith(fresh, cur);
    });

    it('总战力和基础战力都不如当前 → 不弹任何提示，return false（进背包）', () => {
        eventManager.on('equipment:check', vi.fn());
        const cur = { id: 'c', type: 'weapon', stats: { attack: 50 }, refineLevel: 5 };     // power 100
        const fresh = { id: 'f', type: 'weapon', stats: { attack: 10 }, refineLevel: 0 };    // power 10
        g.persistentState.player.equipment.weapon = cur;
        expect(g.checkAndEquipBetterGearWithPrompt(fresh)).toBe(false);
        expect(g.showEquipReplacePrompt).not.toHaveBeenCalled();
        expect(g.showEquipUpgradePrompt).not.toHaveBeenCalled();
    });

    it('事件在判断之前发出：即使 return false 也已经发了 equipment:check', () => {
        const cb = vi.fn(); eventManager.on('equipment:check', cb);
        g.persistentState.player.equipment.weapon = { id: 'c', type: 'weapon', stats: { attack: 999 } };
        g.checkAndEquipBetterGearWithPrompt({ id: 'f', type: 'weapon', stats: { attack: 1 } });
        expect(cb).toHaveBeenCalledTimes(1);
    });
});
