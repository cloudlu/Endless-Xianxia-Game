/**
 * equipment.js —— 真实 EquipmentSystem 的全部纯逻辑方法 + game.js 里经由 equipmentSystem 的装备生成 / 穿戴路径
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9），一个源码文件一个测试文件，不受行数限制。
 * 2026-12-16 之前按主题拆成 equipmentLogic / unequip / craftedEquipment / equipmentSystem 四个文件，现合并。
 *
 * 加载方式：equipment.js 是浏览器脚本（`module.exports = EquipmentSystem`），直接 import 真实类；它读
 * globalThis.SIZES 和 CombatEngine（随机源），所以 beforeAll 里挂全局。game 是依赖，用 vi.fn() 桩。
 * game.js 的方法（equipItem）走 loadRealGame 沙箱——旧的 equipmentSystem.test.js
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
 *   · game.js::equipItem / checkAndEquipBetterGearWithPrompt（原 equipmentSystem.test.js，改为真实源码）
 *   · 2026-12-20 平衡重构 §3.3：装备按 itemLevel 跟玩家曲线缩放 / realm+itemLevel 字段 / getRealmBadge / SaveMigration.migrateEquipmentFields
 *     （game.js::generateCraftedEquipment——第四份手抄公式的复制品，无调用方——随之删除，唯一入口 = equipmentSystem.generateEquipment）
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
    it('整数属性 = floor(base × multiplier)（itemLevel 缺省 1 → growth 1；攻防血按 itemLevel 缩放见下面的 §3.3 块）；百分比属性 = round3(base × pctMultiplier × pctFactor)，不乘 level', () => {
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
            else expect(v).toBe(Math.max(1, Math.floor(base * 1.5)));   // 旧：× level（2）；2026-12-20 起 level 不再是缩放因子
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

    it('百分比属性 = round3(base × pctMultiplier × pctFactor × variance)，不乘 level——与 generateEquipment 同量级；整数属性不乘 level（2026-12-20 起按 itemLevel 缩放，这里 itemLevel 缺省 → growth 1）', () => {
        const s = setup();
        expect(s.previewRefreshStats('weapon')).toBe(true);
        const ns = s.pendingRefresh.newStats;
        // gold pctMultiplier 2.5（本文件 RARITIES）；level 10 → realmConfig 只有 2 项 → pctFactor 回退 1
        if (ns.criticalRate !== undefined) expect(ns.criticalRate).toBeCloseTo(0.01 * 2.5 * 1 * 1.0, 9);     // 旧公式给 0.01 * 10 * 2.5 = 0.25
        if (ns.critDamage !== undefined) expect(ns.critDamage).toBeCloseTo(5 * 2.5 * 1 * 1.0, 9);           // 旧公式给 5 * 10 * 2.5 = 125
        // 整数属性 = floor(base × multiplier × growth(itemLevel=1) × variance)：level 10 不再 ×10
        if (ns.attack !== undefined) expect(ns.attack).toBe(Math.floor(10 * 2.5 * 1.0));
        if (ns.speed !== undefined) expect(ns.speed).toBe(Math.floor(2 * 2.5 * 1.0));
    });

    it('variance 在 [0.8, 1.2) 内生效：rand=0 → 0.8，rand→1 → 1.2（整数属性允许 floor 的 ±1）', () => {
        const s = setup();
        CombatEngine.rng = () => 0;                            // 每条属性 variance = 0.8；洗牌每次 j=0
        s.previewRefreshStats('weapon');
        const lo = s.pendingRefresh.newStats;
        CombatEngine.rng = () => 0.999999;                     // variance → 1.2
        s.previewRefreshStats('weapon');
        const hi = s.pendingRefresh.newStats;
        expect(Object.keys(lo).length).toBeGreaterThan(0);
        for (const k of Object.keys(lo)) {
            if (hi[k] === undefined) continue;
            if (Number.isInteger(lo[k]) && Number.isInteger(hi[k])) expect(Math.abs(hi[k] - lo[k] * 1.5), k).toBeLessThanOrEqual(1.5);
            else expect(hi[k] / lo[k], k).toBeCloseTo(1.2 / 0.8, 1);
        }
    });

    it('等级（境界档）1 和 10 的所有属性都相同：百分比按 pctFactor（fixture 两档之外回退 1），整数按 itemLevel（缺省 1）', () => {
        const s1 = setup({ level: 1 }); s1.previewRefreshStats('weapon');
        const s10 = setup({ level: 10 }); s10.previewRefreshStats('weapon');
        const a = s1.pendingRefresh.newStats, b = s10.pendingRefresh.newStats;
        for (const k of Object.keys(a)) {
            if (b[k] !== undefined) expect(b[k], k).toBeCloseTo(a[k], 9);
        }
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

// ==================== 2026-12-20 平衡重构 §3.3：装备按等级缩放 + 境界可见 + 数据层拆分 ====================
// 玩家问题：「怎么知道现在是什么阶段的装备」+「装备形同虚设」。
// 旧：整数属性 = base × level(1~6) × rarity —— 满级彩武 +135 攻（T2010 裸身 48735 的 0.3%）；item.level 一个字段当缩放因子 / 等级门槛 / 境界档三种用途，
//     其中「等级门槛」item.level <= calculateTotalLevel() 是死的（6 vs 2010 永远 true）。
// 新：item.level 仍是境界档（合成 / 图鉴 / 名字不动）；新增 item.realm（0~5）+ item.itemLevel（掉落时玩家总等级 T）；
//     整数属性（attack / defense / hp）= floor(base × rarityMultiplier × growth(itemLevel))，
//     growth(T, 维) = 1 + (standardPlayerStats(T)[维] / 初始[维] − 1) × EQUIP_GROWTH_SHARE —— 跟玩家曲线同比，T1 时 = 1（与旧公式 level=1 完全一致）。
//     其它整数属性（speed / luck / maxEnergy）与百分比属性不缩放（和 T1 一样）。
// 真实数据（.oc-tmp/equip-check.mjs / equip-boss.mjs）：单件武器占裸身攻 白 4.0~5.6% / 紫 8.8~12.9% / 彩 18~27%（T80 起，有界不稀释）；
//     全套紫 vs 同级 BOSS 损 28~39%（裸装 56~57%）、全套彩 9~23%。
import gameMetadata from '../../game-metadata.js';
import { SaveMigration } from '../../src/core/SaveMigration.js';

const REAL_REALM = gameMetadata.realmConfig;
const REAL_RARITIES = gameMetadata.equipmentRarities;
/** 真实玩家曲线（EnemyScaling 已与 game.js 21 点交叉验证） */
const ES = (() => { const s = { window: {}, Math, Number, Object, Array }; vm.createContext(s); vm.runInContext(readFileSync(new URL('../../src/combat/EnemyScaling.js', import.meta.url), 'utf8'), s); return s.window.EnemyScaling; })();
// equipment.js 在浏览器里从 window.EnemyScaling 取玩家曲线（index.html 先于它加载）；Node 测试里挂一个最小的 window
beforeAll(() => { globalThis.window = { EnemyScaling: ES }; });
const growthOf = (T, key) => ES.equipmentGrowth(T, key, REAL_REALM);

describe('calculateStatsFromTemplate：整数攻/防/血按 itemLevel 跟玩家曲线缩放（旧 × level 1~6 已删）', () => {
    const s = mk({ rarities: REAL_RARITIES });
    // 让 fixture 的 realmConfig 带真实 stages（growth 要 locate(T)）；pctFactor 保持 fixture 的 1 / 1.2
    s.game.metadata.realmConfig = REAL_REALM.map((r, i) => ({ ...r, pctFactor: i === 0 ? 1.0 : 1.2 }));
    const tpl = TEMPLATES[0];   // weapon: attack 10 / hp 无
    const T = 631;

    it('攻 = floor(base × rarityMultiplier × growth(itemLevel, attack))；growth = 1 + (玩家攻成长倍率 − 1) × EQUIP_GROWTH_SHARE(0.08)', () => {
        const T0 = 631;
        const g = growthOf(T0, 'attack');
        const st = s.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple', null, T0);
        expect(ES.EQUIP_GROWTH_SHARE).toBe(0.08);
        expect(g).toBeCloseTo(1 + (3065 / 10 - 1) * 0.08, 9);          // T631 玩家攻 3065 → 成长 306.5 → growth 25.4
        expect(st.attack).toBe(Math.floor(10 * 2.2 * g));
        // 旧公式 floor(10 × 1 × 2.2) = 22；新 558
        expect(st.attack).toBeGreaterThan(500);
    });

    it('itemLevel = 1（缺省 / 老调用方不传）→ growth = 1 → 与旧公式 level=1 的数值完全一致（T1 玩家的装备不变）', () => {
        const a = s.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple');
        const b = s.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple', null, 1);
        expect(a).toEqual(b);
        expect(a.attack).toBe(Math.floor(10 * 2.2 * 1));   // = 22（growth(1) 按定义 = 1，不依赖 T1 的 stage bonus）
        expect(ES.equipmentGrowth(0, 'attack', REAL_REALM)).toBe(1);
        expect(ES.equipmentGrowth(-3, 'attack', REAL_REALM)).toBe(1);
        expect(ES.equipmentGrowth(NaN, 'attack', REAL_REALM)).toBe(1);
    });

    it('level（境界档 1~6）不再是缩放因子：同 itemLevel 下 level 1 和 level 6 的攻相同；只有 pctFactor 仍按境界走', () => {
        const l1 = s.calculateStatsFromTemplate(tpl, ['attack', 'criticalRate'], 1, 'gold', null, 300);
        const l6 = s.calculateStatsFromTemplate(tpl, ['attack', 'criticalRate'], 6, 'gold', null, 300);
        expect(l6.attack).toBe(l1.attack);
        expect(l6.criticalRate).toBeGreaterThan(l1.criticalRate);   // pctFactor 1.0 vs 1.2（fixture 只有两档，6 回退最后一档之后 → 看 pctFactor 回退规则）
    });

    it('防 / 血各用自己的成长倍率；speed / luck / maxEnergy 不缩放（= base × rarityMultiplier，和 T1 一样）', () => {
        const armor = TEMPLATES[1];   // defense 8 / hp 50 / speed 1
        const st = s.calculateStatsFromTemplate(armor, ['defense', 'hp', 'speed'], 1, 'purple', null, T);
        expect(st.defense).toBe(Math.floor(8 * 2.2 * growthOf(T, 'defense')));
        expect(st.hp).toBe(Math.floor(50 * 2.2 * growthOf(T, 'maxHp')));
        expect(st.speed).toBe(Math.floor(1 * 2.2));
        const amulet = { type: 'amulet', baseStats: { luck: 3, maxEnergy: 15 }, nameSuffixes: ['x'] };
        const am = s.calculateStatsFromTemplate(amulet, ['luck', 'maxEnergy'], 1, 'white', null, T);
        expect(am).toEqual({ luck: 3, maxEnergy: 15 });
    });

    it('占比有界且不稀释：紫武攻 / 裸身攻（fixture base 10；真实曲线数据见 .oc-tmp/equip-check.mjs）T80 26% → T631 18% → T2010 17.6%；旧公式 T2010 是 0.27%', () => {
        const ratio = (t) => { const e = s.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple', null, t); return e.attack / ES.standardPlayerStats(t, REAL_REALM).attack; };
        const r80 = ratio(80), r631 = ratio(631), r2010 = ratio(2010);
        // growth = 1 + (G−1)ε 里的常数 1 在 G 小时占比大：ratio ≈ C × (0.92/G + 0.08)，G = 玩家攻成长倍率
        expect(r80).toBeGreaterThan(r631);
        expect(r631).toBeGreaterThan(r2010);
        // 收敛：T631 → T2010 变化 < 3.5%（脚本：9.10% → 8.82% = 3.2%）
        expect(Math.abs(r2010 - r631) / r631).toBeLessThan(0.035);
        // 渐近值 = base × mult / 初始攻 × ε = 10 × 2.2 / 10 × 0.08 = 0.176（fixture base 10）；真实模板 base 5 → 0.088
        expect(r2010).toBeCloseTo(0.176, 2);
        // 旧公式 floor(10 × 6 × 2.2) = 132 / 48735 = 0.0027 —— 新公式是它的 65 倍
        expect(r2010 / (132 / 48735)).toBeGreaterThan(50);
        // fixture base 10 紫：T80 26.3% / T631 18.2% / T2010 17.6%（真实模板 base 5：12.9% / 9.1% / 8.8%；白 5.6% / 4.1% / 4.0%）
        expect(Math.min(r80, r631, r2010)).toBeGreaterThan(0.16);
        expect(Math.max(r80, r631, r2010)).toBeLessThan(0.27);
    });

    it('realmConfig 缺失 / 没有 stages（老 fixture）→ growth 回退 1，不抛', () => {
        const s2 = mk({ rarities: REAL_RARITIES });
        s2.game.metadata.realmConfig = [{ name: '炼气', pctFactor: 1.0 }];
        expect(() => s2.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple', null, 500)).not.toThrow();
        expect(s2.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple', null, 500).attack).toBe(22);
        s2.game.metadata.realmConfig = undefined;
        expect(s2.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple', null, 500).attack).toBe(22);
    });

    it('variance 仍生效（刷新 ±20%），乘在缩放之后', () => {
        const g = growthOf(T, 'attack');
        const v = s.calculateStatsFromTemplate(tpl, ['attack'], 1, 'purple', () => 0.8, T);
        expect(v.attack).toBe(Math.floor(10 * 2.2 * g * 0.8));
    });

    it('源码里不再有 `baseValue * level * rarityMultiplier`（旧缩放）；calculateEquipmentStats（无调用方的旧副本）已删', () => {
        const src = readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8');
        expect(codeOnly(src)).not.toMatch(/baseValue\s*\*\s*level\s*\*\s*rarityMultiplier/);
        expect(codeOnly(src)).not.toMatch(/calculateEquipmentStats\s*\(/);
    });
});

describe('generateEquipment(type, level, rarity, itemLevel)：新字段 realm / itemLevel，itemLevel 缺省 = calculateTotalLevel()', () => {
    function setup(totalLevel) {
        const s = mk({ rarities: REAL_RARITIES });
        s.game.metadata.realmConfig = REAL_REALM;
        s.game.calculateTotalLevel = totalLevel === undefined ? undefined : () => totalLevel;
        CombatEngine.rng = () => 0.5;
        return s;
    }

    it('显式传 itemLevel → 存到 item.itemLevel；realm = level − 1', () => {
        const e = setup(999).generateEquipment('weapon', 3, 'purple', 120);
        expect(e.itemLevel).toBe(120);
        expect(e.realm).toBe(2);
        expect(e.level).toBe(3);
        expect(e.realmName).toBe('筑基');
        expect(Object.values(e.stats).every(v => v > 0)).toBe(true);
    });

    it('不传 itemLevel → 用 game.calculateTotalLevel()（掉落 / 商店 / 图鉴入口都走这条）', () => {
        const e = setup(80).generateEquipment('weapon', 3, 'purple');
        expect(e.itemLevel).toBe(80);
    });

    it('game 没有 calculateTotalLevel（沙箱 / 老测试）→ itemLevel = 1（= 旧公式 level 1 数值），不抛', () => {
        const e = setup(undefined).generateEquipment('weapon', 1, 'white');
        expect(e.itemLevel).toBe(1);
        expect(e.realm).toBe(0);
    });

    it('itemLevel 规范：有限数 ≥ 1 → floor；非法（NaN / 负 / 字符串）= 没有信息 → 回退 game.calculateTotalLevel()（= 没传）', () => {
        const s = setup(50);
        expect(s.generateEquipment('weapon', 1, 'white', 'abc').itemLevel).toBe(50);
        expect(s.generateEquipment('weapon', 1, 'white', -5).itemLevel).toBe(50);
        expect(s.generateEquipment('weapon', 1, 'white', NaN).itemLevel).toBe(50);
        expect(s.generateEquipment('weapon', 1, 'white', 12.7).itemLevel).toBe(12);
        expect(s.generateEquipment('weapon', 1, 'white', 0.5).itemLevel).toBe(50);
        expect(s.resolveItemLevel(Infinity)).toBe(50);
    });

    it('模板不存在的回退分支也带 realm / itemLevel（否则迁移时会被当成老装备）', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const e = setup(80).generateEquipment('ring', 2, 'white', 80);
        expect(e).toMatchObject({ realm: 1, itemLevel: 80, level: 2 });
        warn.mockRestore();
    });

    it('投诉现场：T120 的紫武不再是 +11 攻（裸身 349 的 3%），而是按 T120 曲线缩放（占比 ≈ 渐近值 0.176 偏上）', () => {
        const e = setup(120).generateEquipment('weapon', 3, 'purple', 120);
        const P = ES.standardPlayerStats(120, REAL_REALM);
        expect(e.stats.attack / P.attack).toBeGreaterThan(0.15);
        expect(e.stats.attack / P.attack).toBeLessThan(0.3);
        // 旧：floor(10 × 3 × 2.2) = 66 → 19%；但到 T2010 旧公式还是 66 → 0.14%
        expect(e.stats.attack).toBeGreaterThan(66);
    });
});

describe('generateEquipmentDrop：掉落装备的 itemLevel = 玩家当前总等级', () => {
    it('普通怪掉落 → itemLevel 等于 calculateTotalLevel()，境界档 = currentRealm + 1', () => {
        const s = mk({ rarities: REAL_RARITIES });
        s.game.metadata.realmConfig = REAL_REALM;
        s.game.persistentState.player.realm = { currentRealm: 2 };
        s.game.calculateTotalLevel = () => 445;
        CombatEngine.rng = () => 0;                                 // 必掉、white
        const e = s.generateEquipmentDrop();
        expect(e).toBeTruthy();
        expect(e.itemLevel).toBe(445);
        expect(e.level).toBe(3);
        expect(e.realm).toBe(2);
    });
});

describe('getRealmBadge(item)：境界角标纯函数（所有显示点共用）', () => {
    const s = mk();
    s.game.metadata.realmConfig = REAL_REALM;
    it('按 item.realm（优先）/ item.level 推：{ idx, short, name, className }', () => {
        const b = s.getRealmBadge({ realm: 2, level: 9 });
        expect(b).toEqual({ idx: 2, short: '筑', name: '筑基', className: 'q-realm-badge q-realm-2' });
        expect(s.getRealmBadge({ level: 1 })).toMatchObject({ idx: 0, short: '武', name: '武者' });
        expect(s.getRealmBadge({ level: 6 })).toMatchObject({ idx: 5, short: '神', name: '化神' });
    });
    it('境界名 / 单字缩写来自 metadata.realmConfig[].short（武者→武 是首字特例，配置里显式写）', () => {
        expect(['武者', '炼气', '筑基', '金丹', '元婴', '化神'].map((_, i) => s.getRealmBadge({ realm: i }).short)).toEqual(['武', '炼', '筑', '丹', '婴', '神']);
        // 老配置没写 short → 两字名取第二字；首境界取首字
        s.game.metadata.realmConfig = [{ name: '武者' }, { name: '炼气' }, { name: 'X' }];
        expect(s.getRealmBadge({ realm: 0 }).short).toBe('武');
        expect(s.getRealmBadge({ realm: 1 }).short).toBe('气');
        expect(s.getRealmBadge({ realm: 2 }).short).toBe('X');
    });
    it('getRealmName：realmName 快照优先 → realmConfig → Lv.N → 空串', () => {
        s.game.metadata.realmConfig = REAL_REALM;
        expect(s.getRealmName({ realmName: '旧名', realm: 1 })).toBe('旧名');
        expect(s.getRealmName({ realm: 3 })).toBe('金丹');
        expect(s.getRealmName({ level: 4 })).toBe('金丹');
        expect(s.getRealmName({ level: 42 })).toBe('Lv.42');
        expect(s.getRealmName({ level: 0 })).toBe('');
        expect(s.getRealmName(null)).toBe('');
    });
    it('越界 / 缺字段 / 非装备 → null（UI 不渲染角标，不抛）', () => {
        expect(s.getRealmBadge({ level: 99 })).toBeNull();
        expect(s.getRealmBadge({ level: 0 })).toBeNull();
        expect(s.getRealmBadge({ type: 'consumable' })).toBeNull();
        expect(s.getRealmBadge(null)).toBeNull();
        expect(s.getRealmBadge({})).toBeNull();
    });
    it('className 固定格式（CSS .q-realm-badge / .q-realm-0~5 在 index.html）', () => {
        for (let i = 0; i < 6; i++) expect(s.getRealmBadge({ realm: i }).className).toBe(`q-realm-badge q-realm-${i}`);
    });
});

describe('previewRefreshStats：刷新保留 itemLevel（不按当前等级重算，否则老装备刷新一次就变新装备）', () => {
    it('item.itemLevel = 80 的装备在 T500 时刷新 → 攻仍在 T80 曲线上', () => {
        const s = mk({ rarities: REAL_RARITIES });
        s.game.metadata.realmConfig = REAL_REALM;
        CombatEngine.rng = () => 0.5;
        const g80 = growthOf(80, 'attack'), g500 = growthOf(500, 'attack');
        s.game.persistentState.player.equipment = { weapon: { id: 'w', type: 'weapon', level: 3, realm: 2, itemLevel: 80, rarity: 'purple', refineLevel: 0, name: 'x', stats: {} } };
        s.game.persistentState.resources = { herbs: 1e6, iron: 1e6, spiritStones: 1e6 };
        s.showRefreshConfirmModal = vi.fn();
        expect(s.previewRefreshStats('weapon')).toBe(true);
        const ns = s.pendingRefresh.newStats;
        expect(ns.attack).toBe(Math.floor(10 * 2.2 * g80));
        expect(ns.attack).not.toBe(Math.floor(10 * 2.2 * g500));
    });
});

describe('死过滤删除：showEquipMenu 不再按 item.level <= calculateTotalLevel() 过滤（1~6 vs 1~2010 永远 true）', () => {
    it('game.js 源码里没有这条过滤；描述改为境界名（getRealmName）', () => {
        const src = codeOnly(readFileSync(new URL('../../game.js', import.meta.url), 'utf8'));
        expect(src).not.toMatch(/item\.level\s*<=\s*this\.calculateTotalLevel\(\)/);
        expect(src).toMatch(/showEquipMenu[\s\S]{0,900}getRealmName/);
    });
    it('equipment.js 源码里也没有（checkAndEquipBetterGear 那条）', () => {
        const src = codeOnly(readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8'));
        expect(src).not.toMatch(/item\.level\s*<=\s*this\.game\.calculateTotalLevel\(\)/);
    });
});

describe('UI 拼串：背包格子 / 装备槽 / tooltip / 获得弹窗 / 装备菜单 都带境界', () => {
    it('createItemElement 的 innerHTML 含 q-realm-badge q-realm-N；tooltip 行是「境界: 武者」', () => {
        const src = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
        const fn = src.slice(src.indexOf('createItemElement(item, index, container) {'), src.indexOf('createItemElement(item, index, container) {') + 3500);
        expect(fn).toMatch(/\$\{realmBadge\.className\}/);
        expect(fn).toMatch(/境界: /);
        expect(fn).not.toMatch(/等级: \$\{item\.realmName/);
    });
    it('updateSingleEquipmentSlot：有装备时 container 里有 .q-realm-badge，空槽时移除', () => {
        const src = readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8');
        const fn = src.slice(src.indexOf('updateSingleEquipmentSlot(element, item, slot, imageUrl) {'), src.indexOf('updateSingleEquipmentSlot(element, item, slot, imageUrl) {') + 2200);
        expect(fn).toMatch(/q-realm-badge/);
    });
    it('renderRealmBadge 行为（最小 DOM stub）：放 / 更新 / 移除；class 与文案来自 getRealmBadge', () => {
        const s = mk();
        s.game.metadata.realmConfig = REAL_REALM;
        const makeEl = (tag) => ({ tag, className: '', textContent: '', attrs: {}, removed: false, children: [],
            setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, remove() { this.removed = true; } });
        const container = makeEl('div');
        container.appendChild = (c) => { container.children.push(c); c.parent = container; };
        container.querySelector = (sel) => container.children.find(c => sel.includes('.q-realm-badge') && c.className.includes('q-realm-badge')) || null;
        const doc = { createElement: makeEl };
        vi.stubGlobal('document', doc);
        try {
            // 放
            s.renderRealmBadge(container, { realm: 2, level: 3 });
            expect(container.children).toHaveLength(1);
            const badge = container.children[0];
            expect(badge.className).toBe('q-realm-badge q-realm-2');
            expect(badge.textContent).toBe('筑');
            expect(badge.getAttribute('title')).toBe('境界：筑基');
            // 更新（复用同一个元素，不重复 append）
            s.renderRealmBadge(container, { realm: 5 });
            expect(container.children).toHaveLength(1);
            expect(badge.className).toBe('q-realm-badge q-realm-5');
            expect(badge.textContent).toBe('神');
            // 移除（空槽 / 非装备）
            s.renderRealmBadge(container, null);
            expect(badge.removed).toBe(true);
            // 没有角标时移除不抛
            expect(() => s.renderRealmBadge(container, { type: 'consumable' })).not.toThrow();
        } finally { vi.unstubAllGlobals(); }
    });
});

describe('SaveMigration.migrateEquipmentFields(player, totalLevel, metadata)：老存档补 realm / itemLevel + 重算 stats（幂等）', () => {
    const mkOldItem = (over = {}) => ({
        id: 'w_old', name: '紫飞剑', type: 'weapon', level: 2, rarity: 'purple', rarityDisplayName: '紫', rarityMultiplier: 2.2, refineLevel: 3,
        stats: { attack: 22, speed: 4 }, ...over
    });
    const md = { realmConfig: REAL_REALM, equipmentRarities: REAL_RARITIES, equipmentTemplates: gameMetadata.equipmentTemplates };

    it('老装备（无 realm / itemLevel）：itemLevel = 旧公式等价 T（钳 [1, totalLevel]），realm = level − 1，stats 按新公式重算；数值只升不降', () => {
        const player = { inventory: [mkOldItem()], equipment: { weapon: mkOldItem({ id: 'eq', stats: { attack: 22, speed: 4, luck: 4 } }) } };
        SaveMigration.migrateEquipmentFields(player, 300, md);
        const it = player.inventory[0];
        expect(it.realm).toBe(1);
        expect(it.itemLevel).toBeGreaterThanOrEqual(1);
        expect(it.itemLevel).toBeLessThanOrEqual(300);
        expect(it.stats.attack).toBeGreaterThanOrEqual(22);
        expect(it.stats.speed).toBe(4);                 // 非攻防血不动
        expect(Object.keys(it.stats).sort()).toEqual(['attack', 'speed']);   // 保留已选属性名
        expect(it.refineLevel).toBe(3);
        const eq = player.equipment.weapon;
        expect(eq.realm).toBe(1);
        expect(Object.keys(eq.stats).sort()).toEqual(['attack', 'luck', 'speed']);
        expect(eq.stats.luck).toBe(4);
    });
    it('迁移等价：老 itemLevel 使 floor(base×mult×growth) == 旧 floor(base×level×mult)（base 10 武器 purple level 2：旧 44 → 新 44）', () => {
        const player = { inventory: [mkOldItem({ stats: { attack: 44 } })], equipment: {} };
        SaveMigration.migrateEquipmentFields(player, 5000, md);
        expect(player.inventory[0].stats.attack).toBe(44);
        expect(player.inventory[0].itemLevel).toBeLessThan(120);   // 等价 T 在 level 2 附近（≈ 境界起点）
    });
    it('玩家总等级不够（钳到 totalLevel）：T5 玩家的老 level 2 紫武 → itemLevel = 5（不是等价 T ≈ 30~50），stats 只升不降所以攻保持旧值 44', () => {
        const player = { inventory: [mkOldItem({ stats: { attack: 44 } })], equipment: {} };
        SaveMigration.migrateEquipmentFields(player, 5, md, ES);
        expect(player.inventory[0].itemLevel).toBe(5);
        expect(player.inventory[0].stats.attack).toBe(44);
    });
    it('幂等：二次执行不改任何字段；已有 itemLevel 的装备不动', () => {
        const player = { inventory: [mkOldItem()], equipment: {} };
        SaveMigration.migrateEquipmentFields(player, 300, md);
        const snap = JSON.stringify(player);
        SaveMigration.migrateEquipmentFields(player, 300, md);
        SaveMigration.migrateEquipmentFields(player, 900, md);
        expect(JSON.stringify(player)).toBe(snap);
    });
    it('老装备在新公式下更弱时也保持「只升不降」：stats 取 max(旧, 新)', () => {
        // 旧存档可能被 GM / 旧 bug 给了超大数值，不能被迁移削
        const player = { inventory: [mkOldItem({ stats: { attack: 99999 } })], equipment: {} };
        SaveMigration.migrateEquipmentFields(player, 300, md);
        expect(player.inventory[0].stats.attack).toBe(99999);
    });
    it('消耗品 / 非装备 / 无 stats 的条目跳过重算；inventory 不是数组 / equipment 缺失不抛', () => {
        const potion = { id: 'hp_small', type: 'consumable', name: '药', count: 3 };
        // 残缺条目（无 level / 无 stats）：补 realm 0 + itemLevel 1（保守：growth 1，不会凭空变强；没 stats 就不重算）
        const partial = { id: 'x', type: 'weapon' };
        const player = { inventory: [potion, partial], equipment: null };
        expect(() => SaveMigration.migrateEquipmentFields(player, 100, md, ES)).not.toThrow();
        expect(player.inventory[0]).toEqual(potion);
        expect(partial).toMatchObject({ realm: 0, itemLevel: 1 });
        expect(partial.stats).toBeUndefined();
        expect(() => SaveMigration.migrateEquipmentFields({ inventory: null }, 100, md, ES)).not.toThrow();
        expect(() => SaveMigration.migrateEquipmentFields(null, 100, md, ES)).not.toThrow();
    });
    it('game.js 加载存档时调用了它（在 normalizePlayerInventory 之后，传 metadata）', () => {
        const src = codeOnly(readFileSync(new URL('../../game.js', import.meta.url), 'utf8'));
        expect(src).toMatch(/SaveMigration\.migrateEquipmentFields\(\s*player[\s\S]{0,120}metadata/);
    });
});
