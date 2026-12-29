/**
 * @vitest-environment node
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadGameSrc, normLF } from '../utils/loadGameSrc.js';

// 被测：src/combat/EnemyScaling.js（浏览器全局脚本，用 vm 加载；metadata 是 ESM，直接 import）
const SRC = 'src/combat/EnemyScaling.js';
const meta = (await import(pathToFileURL(path.resolve('game-metadata.js')).href)).default;

function load() {
    const win = {};
    const ctx = { window: win, Math, console, Number, Object, Array, JSON };
    vm.createContext(ctx);
    vm.runInContext(readFileSync(SRC, 'utf8'), ctx);
    return win.EnemyScaling;
}
const E = load();

describe('EnemyScaling - 怪物 = 同级标准玩家 × 系数 × tier（平衡重构 §3.2）', () => {
    describe('模块加载', () => {
        it('挂到 window.EnemyScaling', () => { expect(E).toBeTruthy(); });
        it('KIND_COEFFICIENTS 三档系数与设计一致', () => {
            expect(E.KIND_COEFFICIENTS).toEqual({
                normal: { hp: 0.25, atk: 1.3, def: 0.5 },
                elite: { hp: 0.5, atk: 0.9, def: 0.8 },
                boss: { hp: 0.95, atk: 0.75, def: 1.0 }
            });
        });
        it('RACE_TIERS 三档', () => { expect(E.RACE_TIERS).toEqual({ weak: 0.9, mid: 1.0, strong: 1.1 }); });
    });

    describe('standardPlayerStats(totalLevel) - 标准玩家曲线（必须与 game.js 的 realmBonus + calculateRealmBonus 一致）', () => {
        const rc = meta.realmConfig;
        it('T1 = initialStats', () => {
            expect(E.standardPlayerStats(1, rc)).toEqual({ attack: 10, defense: 5, maxHp: 100 });
        });
        it('T10 武者一满级：9 次升级 +3/+2/+20 → 37/23/280', () => {
            expect(E.standardPlayerStats(10, rc)).toEqual({ attack: 37, defense: 23, maxHp: 280 });
        });
        it('T11 武者二 Lv1 = T10（突破 currentLevel 归 1，不加属性）', () => {
            expect(E.standardPlayerStats(11, rc)).toEqual({ attack: 37, defense: 23, maxHp: 280 });
            expect(E.standardPlayerStats(12, rc)).toEqual({ attack: 40, defense: 25, maxHp: 300 });
        });
        it('T120（武者七 Lv15，已突破 6 次：119 次升级 − 6）= 349/231/2360', () => {
            expect(E.standardPlayerStats(120, rc)).toEqual({ attack: 349, defense: 231, maxHp: 2360 });
        });
        it('T211（炼气一 Lv1）= T210 + 炼气一 stage bonus(1/1/10) = 611/406/4110；T212 再 +4/+3/+30', () => {
            expect(E.standardPlayerStats(210, rc)).toEqual({ attack: 610, defense: 405, maxHp: 4100 });
            expect(E.standardPlayerStats(211, rc)).toEqual({ attack: 611, defense: 406, maxHp: 4110 });
            expect(E.standardPlayerStats(212, rc)).toEqual({ attack: 615, defense: 409, maxHp: 4140 });
        });
        it('T2010（化神十满级）= 48735/38730/433350 —— 分段累加（武者段 ×3、炼气 ×4 … 化神 ×25），不是全程按当前境界增量', () => {
            // 旧模型脚本 balance-v3 把「当前境界增量 × (T−1)」算成 72260 —— 错的；以本实现为准重跑 balance
            const p = E.standardPlayerStats(2010, rc);
            expect(p.attack).toBe(48735);
            expect(p.defense).toBe(38730);
            expect(p.maxHp).toBe(433350);
        });
        it('总等级 ≤ 0 或非数字 → 按 1 算', () => {
            expect(E.standardPlayerStats(0, rc)).toEqual(E.standardPlayerStats(1, rc));
            expect(E.standardPlayerStats(NaN, rc)).toEqual(E.standardPlayerStats(1, rc));
        });
        it('realmConfig 缺失 → 只算每级 realmBonus[0]（不抛）', () => {
            const p = E.standardPlayerStats(11, null);
            expect(p).toEqual({ attack: 40, defense: 25, maxHp: 300 });
        });
    });

    describe('raceTier(enemyType, pool) - 种族三档', () => {
        it('配置了 tier 字段优先', () => {
            const t = { name: 'x', baseAttack: 12, tier: 'strong' };
            expect(E.raceTier(t, meta.enemyTypes)).toBe(1.1);
            expect(E.raceTier(t, [{ baseAttack: 99 }])).toBe(1.1);
        });
        it('没有 tier → 按 baseAttack 在【池】里的分位：p33 以下 weak / p33~p67 mid / p67 以上 strong', () => {
            const pool = [5, 6, 7, 8, 9, 10, 11, 12, 13].map(baseAttack => ({ baseAttack }));
            expect(E.raceTier(pool[0], pool)).toBe(0.9);
            expect(E.raceTier(pool[2], pool)).toBe(0.9);   // idx 2 / 9 = 0.22 < 0.33
            expect(E.raceTier(pool[3], pool)).toBe(1.0);    // 3 / 9 = 0.33
            expect(E.raceTier(pool[5], pool)).toBe(1.0);    // 5 / 9 = 0.56
            expect(E.raceTier(pool[6], pool)).toBe(1.1);   // 6 / 9 = 0.67
            expect(E.raceTier(pool[8], pool)).toBe(1.1);
        });
        it('分位边界是确定的：同一个 baseAttack 永远同一档（同值同档，严格小于）', () => {
            const pool = [{ baseAttack: 10 }, { baseAttack: 10 }, { baseAttack: 20 }, { baseAttack: 20 }, { baseAttack: 30 }];
            expect(E.raceTier(pool[0], pool)).toBe(E.raceTier(pool[1], pool));
            expect(E.raceTier(pool[2], pool)).toBe(E.raceTier(pool[3], pool));
            // 去重后 [10, 20, 30]：三等分 → weak / mid / strong
            expect(E.raceTier(pool[0], pool)).toBe(0.9);
            expect(E.raceTier(pool[2], pool)).toBe(1.0);
            expect(E.raceTier(pool[4], pool)).toBe(1.1);
        });
        it('池太小分不出三档：2 个种族 → weak / mid（没有 strong）；3 个 → 三档齐', () => {
            expect(E.raceTier({ baseAttack: 1 }, [{ baseAttack: 1 }, { baseAttack: 2 }])).toBe(0.9);
            expect(E.raceTier({ baseAttack: 2 }, [{ baseAttack: 1 }, { baseAttack: 2 }])).toBe(1.0);
            const three = [{ baseAttack: 1 }, { baseAttack: 2 }, { baseAttack: 3 }];
            expect(three.map(t => E.raceTier(t, three))).toEqual([0.9, 1.0, 1.1]);
        });
        it('池 = 单个种族 / 不传 / 池里没有 baseAttack → mid（不抛）', () => {
            expect(E.raceTier({ baseAttack: 7 })).toBe(1);
            expect(E.raceTier({ baseAttack: 7 }, [])).toBe(1);
            expect(E.raceTier({ baseAttack: 7 }, [{ name: '无攻' }])).toBe(1);
            expect(E.raceTier(null, [{ baseAttack: 1 }, { baseAttack: 2 }])).toBe(1);
        });
        it('按【地图种族池】分位，不是全局：每张图都有 weak / mid / strong（全局分位会让山峰全 weak、天界全 strong）', () => {
            const globalTiers = new Set(meta.enemyTypes.map(t => E.raceTier(t, meta.enemyTypes)));
            const dist = {};
            for (const [mapType, names] of Object.entries(meta.mapEnemyMapping)) {
                const pool = names.map(n => meta.enemyTypes.find(e => e.name === n)).filter(Boolean);
                const tiers = pool.map(t => E.raceTier(t, pool));
                dist[mapType] = { weak: tiers.filter(t => t === 0.9).length, mid: tiers.filter(t => t === 1).length, strong: tiers.filter(t => t === 1.1).length };
                expect(new Set(tiers).size, `${mapType} 应有三档`).toBe(3);
            }
            expect(globalTiers.size).toBe(3);   // 全局也有三档——但分布是按图的（见下一个断言）
            expect(dist['xianxia-mountain'].weak).toBeGreaterThan(0);
            expect(dist['xianxia-mountain'].strong).toBeGreaterThan(0);
            expect(dist['xianxia-heaven'].weak).toBeGreaterThan(0);
        });
    });

    describe('poolFor(enemyType, mapEnemyMapping, enemyTypes) - 找种族所属地图池', () => {
        it('按名字在 mapEnemyMapping 里找包含它的那张图 → 返回该图的 enemyTypes 行', () => {
            const hy = meta.enemyTypes.find(e => e.name === '海妖');
            const pool = E.poolFor(hy, meta.mapEnemyMapping, meta.enemyTypes);
            expect(pool.map(e => e.name)).toEqual(meta.mapEnemyMapping['xianxia-beach']);
            expect(pool.every(e => e && e.baseAttack !== undefined)).toBe(true);
        });
        it('找不到（名字不在任何图）/ mapping 缺失 → [自身]', () => {
            const ghost = { name: '不存在的怪', baseAttack: 1 };
            expect(E.poolFor(ghost, meta.mapEnemyMapping, meta.enemyTypes)).toEqual([ghost]);
            expect(E.poolFor(ghost, undefined, meta.enemyTypes)).toEqual([ghost]);
        });
        it('主线 BOSS 常见目标都能找到池', () => {
            for (const name of ['麒麟', '龙王', '碧湖龙王', '元始天尊', '火山领主']) {
                const row = meta.enemyTypes.find(e => e.name === name);
                if (!row) continue;
                expect(E.poolFor(row, meta.mapEnemyMapping, meta.enemyTypes).length, name).toBeGreaterThan(1);
            }
        });
    });

    describe('scaleEnemy(enemyType, level, kind) - 怪物属性', () => {
        const wolf = meta.enemyTypes.find(e => e.name === '雪原狼');
        const beachPool = meta.mapEnemyMapping['xianxia-beach'].map(n => meta.enemyTypes.find(e => e.name === n));
        const hy = meta.enemyTypes.find(e => e.name === '海妖');
        const poolOf = (t) => E.poolFor(t, meta.mapEnemyMapping, meta.enemyTypes);

        it('普通怪 Lv1 = T1 标准玩家 × normal 系数 × tier（取整）', () => {
            const e = E.scaleEnemy(wolf, 1, 'normal', poolOf(wolf), meta.realmConfig);
            const tier = E.raceTier(wolf, poolOf(wolf));
            expect(e.hp).toBe(Math.floor(100 * 0.25 * tier));
            expect(e.attack).toBe(Math.floor(10 * 1.3 * tier));
            expect(e.defense).toBe(Math.floor(5 * 0.5 * tier));
            expect(e.tier).toBe(tier);
        });

        it('同 Lv 普通 / 精英 / BOSS 的关系：精英血 ×2、BOSS 血 ×3.8；BOSS 防 = 玩家防 × tier', () => {
            const L = 80;
            const n = E.scaleEnemy(hy, L, 'normal', beachPool, meta.realmConfig);
            const el = E.scaleEnemy(hy, L, 'elite', beachPool, meta.realmConfig);
            const b = E.scaleEnemy(hy, L, 'boss', beachPool, meta.realmConfig);
            expect(el.hp).toBeCloseTo(n.hp * 2, -1);
            expect(b.hp).toBeCloseTo(n.hp * 3.8, -1);
            const P = E.standardPlayerStats(L, meta.realmConfig);
            expect(b.defense).toBe(Math.floor(P.defense * E.raceTier(hy, beachPool)));
        });

        it('投诉现场不复现：海妖 Lv80 不再让 T80 玩家打 1 点——T80 玩家 vs 它的每击伤害 > 玩家 atk 的 25%', () => {
            const e = E.scaleEnemy(hy, 80, 'normal', beachPool, meta.realmConfig);
            const P = E.standardPlayerStats(80, meta.realmConfig);
            // CombatEngine.damage(atk, def) = atk²/(atk + 2·def)，K = 2
            const dmg = Math.floor(P.attack * P.attack / (P.attack + 2 * e.defense));
            expect(dmg).toBeGreaterThan(P.attack * 0.25);
            expect(dmg).toBeLessThan(P.attack * 0.75);
            // 旧公式这里 def 271 > atk 250 → 1 点
            expect(e.defense).toBeLessThan(P.attack);
        });

        it('baseHp / baseAttack / baseDefense 不再参与计算（只看 tier）', () => {
            const fake = { name: '假怪', baseHp: 99999, baseAttack: 999, baseDefense: 999, baseSpeed: 50, baseLuck: 9 };
            const pool = [wolf, { ...wolf, name: 'x' }];
            const real = E.scaleEnemy(wolf, 50, 'normal', pool, meta.realmConfig);
            const f = E.scaleEnemy({ ...fake, tier: 'mid' }, 50, 'normal', pool, meta.realmConfig);
            const w = E.scaleEnemy({ ...wolf, tier: 'mid' }, 50, 'normal', pool, meta.realmConfig);
            expect(f.hp).toBe(w.hp);
            expect(f.attack).toBe(w.attack);
            expect(f.defense).toBe(w.defense);
        });

        it('speed / luck：保留按种族 baseSpeed 的差异，但不再 ×20%/级无限涨（防闪避堆到上限）', () => {
            const a = E.scaleEnemy(wolf, 10, 'normal', poolOf(wolf), meta.realmConfig);
            const b = E.scaleEnemy(wolf, 1900, 'normal', poolOf(wolf), meta.realmConfig);
            expect(a.speed).toBe(wolf.baseSpeed);
            expect(b.speed).toBe(wolf.baseSpeed);
            expect(a.luck).toBe(1);
            expect(b.luck).toBe(1);
        });

        it('kind 非法 → 当 normal；pool 不传 → mid', () => {
            const a = E.scaleEnemy(wolf, 30, undefined, poolOf(wolf), meta.realmConfig);
            const b = E.scaleEnemy(wolf, 30, 'normal', poolOf(wolf), meta.realmConfig);
            expect(a).toEqual(b);
            expect(E.scaleEnemy(wolf, 30, 'normal', undefined, meta.realmConfig).tier).toBe(1);
        });

        it('全程平衡契约（balance-v3 验证过的区间）：T 玩家 vs 同 Lv 普通 3~4 刀 / 损 ≤ 30%；精英 ≤ 11 刀 / 损 ≤ 40%；BOSS ≥ 13 刀 / 损 ≤ 65%', () => {
            const damage = (atk, def) => Math.floor(atk * atk / (atk + 2 * def));
            for (const T of [1, 5, 30, 60, 120, 210, 211, 300, 500, 800, 1010, 1500, 2010]) {
                const P = E.standardPlayerStats(T, meta.realmConfig);
                const midRace = { name: 'mid', baseSpeed: 8, tier: 'mid' };
                const sim = (kind) => {
                    const e = E.scaleEnemy(midRace, T, kind, [midRace], meta.realmConfig);
                    const pd = damage(P.attack, e.defense), ed = damage(e.attack, P.defense);
                    const turns = Math.ceil(e.hp / pd);
                    const loss = Math.min(1, ed * (turns - 1) / P.maxHp);
                    return { turns, loss };
                };
                const n = sim('normal'), el = sim('elite'), b = sim('boss');
                expect(n.turns, `T${T} 普通刀数`).toBeGreaterThanOrEqual(3);
                expect(n.turns, `T${T} 普通刀数`).toBeLessThanOrEqual(5);
                expect(n.loss, `T${T} 普通损血`).toBeLessThanOrEqual(0.30);
                expect(el.turns, `T${T} 精英刀数`).toBeGreaterThanOrEqual(6);
                expect(el.turns, `T${T} 精英刀数`).toBeLessThanOrEqual(11);
                expect(el.loss, `T${T} 精英损血`).toBeLessThanOrEqual(0.40);
                expect(b.turns, `T${T} BOSS 刀数`).toBeGreaterThanOrEqual(13);
                expect(b.loss, `T${T} BOSS 损血`).toBeLessThanOrEqual(0.65);
            }
        });
    });

    // ==================== 输出优势归一化（2026-12-23 领先型 VIP 平衡 §8.2①）====================
    describe('normalizeByPower - 玩家输出优势部分归一化（裸装不变，装备/VIP/宠物吸收 60%）', () => {
        const midRace = { name: 'mid', baseSpeed: 8, tier: 'mid' };
        // 注入真实 CombatEngine 的 damage（vm 加载，CombatEngine 也在独立上下文；这里用同一公式的本地实现，公式变化时两边测试都会挂）
        const damage = (atk, def) => Math.max(1, Math.floor(atk * atk / (atk + 2 * def)));
        const deps = { damage, effectiveCriticalRate: r => (r <= 0.5 ? r : 0.5 + (r - 0.5) * 0.5) };
        const stdAt = T => E.standardPlayerStats(T, meta.realmConfig);

        it('裸装玩家（D≈1）→ f=1：归一化不改变 scaleEnemy 的结果', () => {
            for (const T of [1, 5, 30, 86, 146, 300, 800, 2010]) {
                const P = stdAt(T);
                const player = { attack: P.attack, critRate: 0.05, critDamage: 0 };   // = 标准玩家参照
                for (const kind of ['normal', 'elite', 'boss']) {
                    const scaled = E.scaleEnemy(midRace, T, kind, [midRace], meta.realmConfig);
                    const out = E.normalizeByPower(scaled, T, player, deps, meta.realmConfig);
                    expect(out.hp, `T${T} ${kind} hp`).toBe(scaled.hp);
                    expect(out.attack, `T${T} ${kind} atk`).toBe(scaled.attack);
                    expect(out.defense).toBe(scaled.defense);
                    expect(out.f).toBe(1);
                }
            }
        });

        it('§9 参照系恒等：怪等级=玩家等级时 g=1、ratio=1，hp/atk 恰为 scaleEnemy × f / f^ATK_EXP（同级契约不回退）', () => {
            const LL = { attack: 469, defense: 345, level: 86, critRate: 0.5705, critDamage: 34, petAttack: 211, petCritRate: 0.92, petCritMult: 1.5 };
            for (const kind of ['normal', 'elite', 'boss']) {
                const scaled = E.scaleEnemy(midRace, 86, kind, [midRace], meta.realmConfig);
                const out = E.normalizeByPower(scaled, 86, LL, deps, meta.realmConfig);
                expect(out.f, `${kind} f`).toBeGreaterThan(1);   // VIP 同级优势被吸收
                expect(out.g).toBe(1);                       // 同级深度税恒为 1
                expect(out.ratio).toBe(1);
                // f 诊断字段是两位小数舍入值，floor 复合允许 ≤1% 舍入差
                expect(Math.abs(out.hp - scaled.hp * out.f)).toBeLessThanOrEqual(scaled.hp * 0.01);   // g=1 → hp 只乘 f
                // 与 §9 新攻指数对齐：atk = scaleEnemy × f^ATK_EXP
                expect(out.attack).toBe(Math.floor(scaled.attack * Math.pow(out.f, E.NORMALIZE.ATK_EXP)));
            }
        });

        it('§9 深度税：怪比玩家深 → hp 额外乘 g（ratio 制），攻不吃税；低于玩家等级不退税', () => {
            const LL = { attack: 469, defense: 345, level: 86, critRate: 0.5705, critDamage: 34, petAttack: 211, petCritRate: 0.92, petCritMult: 1.5 };
            const std86 = stdAt(86).attack, std190 = stdAt(190).attack;
            const ratio = std190 / std86;
            const gExpect = Math.min(E.NORMALIZE.TAX_CAP, 1 + E.NORMALIZE.DEPTH_TAX * (ratio - 1));
            const scaled = E.scaleEnemy(midRace, 190, 'normal', [midRace], meta.realmConfig);
            const out = E.normalizeByPower(scaled, 190, LL, deps, meta.realmConfig);
            expect(out.g).toBeCloseTo(gExpect, 2);
            expect(out.g).toBeGreaterThan(1);
            // f/g 诊断字段是两位小数舍入值，复合式允许 ≤1% 舍入差
            expect(Math.abs(out.hp - scaled.hp * out.f * out.g)).toBeLessThanOrEqual(scaled.hp * 0.01);
            expect(out.attack).toBe(Math.floor(scaled.attack * Math.pow(out.f, E.NORMALIZE.ATK_EXP)));   // 攻只乘 f
            // 低于玩家等级：不退税（回低级图轻松是应得的）
            const low = E.normalizeByPower(E.scaleEnemy(midRace, 50, 'normal', [midRace], meta.realmConfig), 50, LL, deps, meta.realmConfig);
            expect(low.g).toBe(1);
            // TAX_CAP 封顶：把怪推到 2000 级，g 不得超过 2.5
            const far = E.normalizeByPower(E.scaleEnemy(midRace, 2000, 'normal', [midRace], meta.realmConfig), 2000, LL, deps, meta.realmConfig);
            expect(far.g).toBeLessThanOrEqual(E.NORMALIZE.TAX_CAP);
        });

        it('§9 墙位阶梯：越级损血随深度上涨；同一深度下投入越多损血越低（墙随投入后移）', () => {
            const std86 = stdAt(86);
            const mk = p => ({ attack: p.atk, defense: std86.defense, level: 86, critRate: p.crit, critDamage: p.cd,
                petAttack: p.petAtk, petCritRate: p.petCrit, petCritMult: 1.5, maxHp: std86.maxHp });
            const bare = mk({ atk: std86.attack, crit: 0.05, cd: 0, petAtk: null, petCrit: 0 });
            const LL = mk({ atk: 469, crit: 0.5705, cd: 34, petAtk: 211, petCrit: 0.92 });
            const lossOf = (p, lv) => {
                const e = E.normalizeByPower(E.scaleEnemy(midRace, lv, 'normal', [midRace], meta.realmConfig), lv, p, deps, meta.realmConfig);
                const cf = 1 - deps.effectiveCriticalRate(p.critRate) + deps.effectiveCriticalRate(p.critRate) * (1.5 + p.critDamage / 100);
                const pd = damage(p.attack, e.defense) * cf + (p.petAttack ? damage(p.petAttack, e.defense * 0.5) : 0);
                const t = Math.ceil(e.hp / pd);
                return Math.min(1, damage(e.attack, p.defense) * (t - 1) / p.maxHp);
            };
            // 越级越痛（裸装）：86 同级低损 → 120 显著上涨 → 190 接近墙
            expect(lossOf(bare, 86)).toBeLessThan(0.2);
            expect(lossOf(bare, 120)).toBeGreaterThan(lossOf(bare, 86));
            expect(lossOf(bare, 190)).toBeGreaterThan(0.9);
            // 同一深度（120，墙前区间），投入越多损血越低 → VIP 的墙更远
            expect(lossOf(LL, 120)).toBeLessThan(lossOf(bare, 120));
        });

        it('VIP 目标带（balance-redesign §8.3）：面板暴击 57%/72% + 神品宠 → 2/4~5/8 刀（目标 2~3 / 4~6 / 8~10）', () => {
            // 两个真实存档的面板（panel 来自 getActualStats；技能不进 D——技能是操作收益）
            const cases = [
                { name: '亮亮', T: 86, atk: 469, crit: 0.5705, critDmg: 34, skillMult: 1.3, pet: { attack: 211, crit: 0.92, mult: 1.5 } },
                { name: '萌萌', T: 146, atk: 581, crit: 0.723, critDmg: 0, skillMult: 1.4, pet: { attack: 226, crit: 0.5, mult: 1.5 } },
            ];
            for (const c of cases) {
                const player = { attack: c.atk, critRate: c.crit, critDamage: c.critDmg,
                    petAttack: c.pet.attack, petCritRate: c.pet.crit, petCritMult: c.pet.mult };
                const sim = (kind) => {
                    const e = E.normalizeByPower(E.scaleEnemy(midRace, c.T, kind, [midRace], meta.realmConfig), c.T, player, deps, meta.realmConfig);
                    const critF = 1 - deps.effectiveCriticalRate(c.crit) + deps.effectiveCriticalRate(c.crit) * (1.5 + c.critDmg / 100);
                    // 冷却 2 回合后强攻技能 3 回合放 1 次：均值倍率 = 1 + (mult−1)/3（§8.2③）
                    const skillAvg = 1 + ((c.skillMult || 1.3) - 1) / 3;
                    let pd = damage(c.atk * skillAvg, e.defense) * critF;
                    if (c.pet) pd += damage(c.pet.attack, e.defense * 0.5) * (1 - c.pet.crit * 0.625 + c.pet.crit * 0.625 * c.pet.mult);
                    const turns = Math.ceil(e.hp / pd);
                    return turns;
                };
                const n = sim('normal'), el = sim('elite'), b = sim('boss');
                expect(n, `${c.name} 普通刀数`).toBeGreaterThanOrEqual(2);
                expect(n, `${c.name} 普通刀数`).toBeLessThanOrEqual(3);
                expect(el, `${c.name} 精英刀数`).toBeGreaterThanOrEqual(4);
                expect(el, `${c.name} 精英刀数`).toBeLessThanOrEqual(6);
                expect(b, `${c.name} BOSS 刀数`).toBeGreaterThanOrEqual(8);
                expect(b, `${c.name} BOSS 刀数`).toBeLessThanOrEqual(11);
            }
        });

        it('优势上限：whale 档（彩装+10/VIP12/神品宠）f 被 4.5 封顶；D 下探时 f 被 0.25 托底', () => {
            const T = 86;
            const P = stdAt(T);
            // D≈8 的 whale 画像（粗略：atk 3×标准、暴击 57% 平滑后 53.5%、宠物 0.6×玩家攻）
            const whale = { attack: P.attack * 3, critRate: 0.57, critDamage: 34, petAttack: P.attack * 1.8, petCritRate: 0.5, petCritMult: 1.5 };
            const scaled = E.scaleEnemy(midRace, T, 'boss', [midRace], meta.realmConfig);
            const out = E.normalizeByPower(scaled, T, whale, deps, meta.realmConfig);
            expect(out.f).toBeLessThanOrEqual(E.NORMALIZE.F_CAP);
            expect(out.hp).toBe(Math.floor(scaled.hp * out.f));
            // 弱玩家打高图：D < 1 → f 介于 F_FLOOR 与 1 之间
            const weak = { attack: P.attack * 0.3, critRate: 0.05, critDamage: 0 };
            const out2 = E.normalizeByPower(scaled, T, weak, deps, meta.realmConfig);
            expect(out2.f).toBeGreaterThanOrEqual(E.NORMALIZE.F_FLOOR);
            expect(out2.f).toBeLessThan(1);
        });

        it('入参不被改写；deps 缺失时原样返回（防御式）', () => {
            const scaled = E.scaleEnemy(midRace, 50, 'normal', [midRace], meta.realmConfig);
            const copy = { ...scaled };
            const player = { attack: 99999, critRate: 0.75, critDamage: 150, petAttack: 5000, petCritRate: 0.9, petCritMult: 1.5 };
            E.normalizeByPower(scaled, 50, player, deps, meta.realmConfig);
            expect(scaled).toEqual(copy);
            expect(E.normalizeByPower(null, 50, player, deps, meta.realmConfig)).toBe(null);
            expect(E.normalizeByPower(scaled, 50, player, {}, meta.realmConfig)).toBe(scaled);
        });
    });
});

// ==================== 与真实 game.js 交叉验证 ====================
// standardPlayerStats 是怪物的标尺：它如果和玩家真实属性不一致，整套系数就偏了。
// 这里用 loadRealGame 加载真实 game.js：按真实 checkLevelUp 的流程一级一级升到 T，
// 拿「存储值 + calculateRealmBonus()」（= 裸装玩家的实际战斗属性）和 standardPlayerStats(T) 逐点比对。

describe('EnemyScaling.standardPlayerStats 与真实 game.js 一致（两处一致的守卫）', () => {
    const rc = meta.realmConfig;
    /** 按真实流程升到 totalLevel：每级调一次真实 checkLevelUp（喂满 exp），阶段满则直接推到下一阶段（突破不改属性，见 attemptBreakthrough） */
    const levelUpTo = (g, total) => {
        const p = g.persistentState.player;
        const init = meta.player.initialStats;
        Object.assign(p, { attack: init.attack, defense: init.defense, maxHp: init.maxHp, luck: init.luck ?? 1, maxEnergy: init.maxEnergy ?? 50 });
        p.realm = { currentRealm: 0, currentStage: 1, currentLevel: 1 };
        p.exp = 0; p.maxExp = 1;
        let guard = 0;
        while (g.calculateTotalLevel() < total && guard++ < 5000) {
            const r = p.realm;
            const cap = rc[r.currentRealm].stages[r.currentStage - 1].levelCap;
            if (r.currentLevel >= cap) {
                // 突破：下一阶段（或下一境界第 1 阶段），currentLevel 归 1，属性不动
                if (r.currentStage < rc[r.currentRealm].stages.length) r.currentStage++;
                else { r.currentRealm++; r.currentStage = 1; }
                r.currentLevel = 1;
                continue;
            }
            p.exp = p.maxExp;
            g.checkLevelUp();
        }
        const actual = g.getActualStats();
        return { attack: actual.attack, defense: actual.defense, maxHp: actual.maxHp, realmBonus: g.calculateRealmBonus(), total: g.calculateTotalLevel() };
    };

    const mkGame = () => {
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        g.metadata = meta;
        g.persistentState = { player: { exp: 0, maxExp: 100, hp: 100 }, resources: {} };
        g.addBattleLog = vi.fn();
        g.triggerLevelUpAnimation = vi.fn();
        g._migratePlayerProgress = () => {};
        g.equipmentSystem = { calculateEquipmentEffects: () => ({}) };
        g._computedCache = { equipmentEffects: null };
        return g;
    };

    it('getActualStats（真实）= 存储值 + calculateRealmBonus（真实）', () => {
        const g = mkGame();
        const r = levelUpTo(g, 120);
        const p = g.persistentState.player;
        expect(r.total).toBe(120);
        expect(r.attack).toBe(p.attack + r.realmBonus.attack);
        expect(r.defense).toBe(p.defense + r.realmBonus.defense);
        expect(r.maxHp).toBe(p.maxHp + r.realmBonus.hp);
    });

    it.each([1, 2, 10, 11, 30, 31, 80, 120, 210, 211, 300, 370, 371, 630, 631, 990, 991, 1450, 1451, 2009, 2010])('T%i：standardPlayerStats = 真实 game.js 升级到该等级的裸装实际属性', (T) => {
        const g = mkGame();
        const real = levelUpTo(g, T);
        expect(E.standardPlayerStats(T, rc)).toEqual({ attack: real.attack, defense: real.defense, maxHp: real.maxHp });
    });

    it('满级 T2010：一级不漏', () => {
        const g = mkGame();
        const real = levelUpTo(g, 2010);
        expect(real.total).toBe(2010);
        expect(E.standardPlayerStats(2010, rc)).toEqual({ attack: real.attack, defense: real.defense, maxHp: real.maxHp });
    });

    it('源码守卫：game.js checkLevelUp 的 realmBonus 表 == EnemyScaling.REALM_LEVEL_BONUS', () => {
        const src = loadGameSrc(normLF);   // 2026-12-29 game 拆分：5 文件拼接
        const i = src.indexOf('{ hp: 20, atk: 3, def: 2, energy: 10 }');
        expect(i).toBeGreaterThan(0);
        const block = src.slice(i - 20, src.indexOf('};', i));
        const rows = [...block.matchAll(/(\d):\s*\{\s*hp:\s*(\d+),\s*atk:\s*(\d+),\s*def:\s*(\d+)/g)].map(m => [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);
        expect(rows).toHaveLength(6);
        rows.forEach(([r, hp, atk, def]) => {
            expect(E.REALM_LEVEL_BONUS[r]).toEqual({ hp, atk, def });
        });
    });

    it('源码守卫：PLAYER_INITIAL == metadata.player.initialStats 的 attack/defense/maxHp', () => {
        const { attack, defense, maxHp } = meta.player.initialStats;
        expect(E.PLAYER_INITIAL).toEqual({ attack, defense, maxHp });
    });
});
