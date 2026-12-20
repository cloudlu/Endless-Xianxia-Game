/**
 * CombatEngine 随机源可注入 + useSkill 不再降级到旧逻辑
 *
 * 2026-12 之前：CombatEngine 17 处 + combatlogic 4 处直接 Math.random()，战斗结果不可复现，
 * 平衡验证（scripts/balance）只能跑统计。现在全部走 CombatEngine.rand()，测试 / 回放可换成种子化 PRNG。
 *
 * 同时锁定：useSkill 在引擎缺失 / 上下文构建失败 / 结果不可识别时快速失败（日志 + 不动状态），
 * 不再走"降级到旧逻辑"的 fallback（它绕过引擎直接改 persistentState）。
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

/** mulberry32：确定性 PRNG，返回 [0, 1) */
function seeded(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

afterEach(() => CombatEngine.resetRng());

const ctx = (over = {}) => ({
    player: { attack: 100, accuracy: 0.95, criticalRate: 0.3, critDamage: 1.5, defense: 10, hp: 100, maxHp: 100, level: 1, ...over.player },
    enemy: { attack: 50, dodgeRate: 0.1, criticalRate: 0.1, defense: 5, hp: 100, maxHp: 100, level: 1, name: '测试怪', ...over.enemy },
    config: { variance: 0.1, ...over.config },
    ...over.rest,
});

describe('CombatEngine.rng · 随机源可注入', () => {
    it('默认 rng 是 Math.random；rand() 返回 [0,1)', () => {
        expect(CombatEngine.rng).toBe(Math.random);
        for (let i = 0; i < 20; i++) {
            const v = CombatEngine.rand();
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
        }
    });

    it('同一 seed → 攻击结果完全一致（命中 / 暴击 / 伤害浮动）', () => {
        // 只比较随机决定的部分（events[].timestamp 是墙钟，不在 rng 范围内）
        const run = (seed) => {
            CombatEngine.rng = seeded(seed);
            const out = [];
            for (let i = 0; i < 50; i++) {
                const r = CombatEngine.calculatePlayerAttack(ctx());
                out.push({ ...r.data, updatedEnemy: r.updatedEnemy, logs: r.logs });
            }
            return out;
        };
        const a = run(42), b = run(42), c = run(7);
        expect(b).toEqual(a);
        expect(c).not.toEqual(a);                       // 不同 seed 结果不同
        expect(a.some(r => !r.isHit)).toBe(true);       // seed 42 覆盖到 miss
        expect(a.some(r => r.isCrit)).toBe(true);       // 覆盖到 crit
        expect(a.some(r => r.isHit && !r.isCrit)).toBe(true);   // 普通命中
    });

    it('rng 不再被任何地方直接 Math.random：引擎源码里只剩默认值一处', () => {
        const src = readFileSync(new URL('../../src/combat/CombatEngine.js', import.meta.url), 'utf8');
        const code = src.replace(/\/\/.*$/gm, '');
        const hits = [...code.matchAll(/Math\.random/g)];
        expect(hits.length).toBe(2);                     // static rng = Math.random;  resetRng() { … = Math.random }
        expect(code).not.toMatch(/Math\.random\(\)/);
    });

    it('resetRng 复位', () => {
        const s = seeded(1);
        CombatEngine.rng = s;
        expect(CombatEngine.rng).toBe(s);
        CombatEngine.resetRng();
        expect(CombatEngine.rng).toBe(Math.random);
    });
});

describe('combatlogic · 随机也走引擎', () => {
    it('combatlogic.js 源码不再直接 Math.random()', () => {
        const src = readFileSync(new URL('../../combatlogic.js', import.meta.url), 'utf8');
        expect(src.replace(/\/\/.*$/gm, '')).not.toMatch(/Math\.random\(\)/);
        expect(src).toMatch(/this\.combatEngine\.rand\(\)/);
    });
});

describe('useSkill · 引擎不可用时快速失败（不再降级旧逻辑）', () => {
    function mk(Game, { engine = true, builder = true } = {}) {
        const g = createGameInstance(Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { hp: 100, name: '怪' } };
        g.persistentState = {
            player: { energy: 50, maxEnergy: 100, hp: 50, maxHp: 100, defenseActive: false, dodgeActive: false,
                      skills: { equipped: { defense: 'iron_body', recovery: 'heal_1' }, levels: { iron_body: 1, heal_1: 1 } } },
        };
        g.logs = [];
        g.addBattleLog = (s) => g.logs.push(s);
        g.metadata = { realmSkills: [
            { id: 'iron_body', type: 'defense', levels: [{ name: '铁躯', energyCost: 10, defenseBonus: 0.3 }] },
            { id: 'heal_1', type: 'recovery', levels: [{ name: '回春', energyCost: 10, healPercentage: 0.3 }] },
        ] };
        g.getSkillCostReduce = () => 0;
        g.getSkillElementType = () => 'metal';
        g._beginCombatTurn = vi.fn();
        g.playDefenseAnimation = (cb) => cb();
        g.showDamage = vi.fn(); g.showEnergyChange = vi.fn();
        g.createHealEffect = vi.fn(); g.createDodgeEffect = vi.fn(); g.createDefenseEffect = vi.fn();
        g.battleScene = { player: { position: { clone() { return { x: 0, y: 0, z: 0 }; } } } };
        // 桩引擎：2026-12-20 起 handleSkillEffect 调 calculateSupportSkill（防御 / 治疗 / 闪避组合结算）
        g.combatEngine = engine ? { calculateSupportSkill: vi.fn(), rand: () => 0.5 } : null;
        g.combatContextBuilder = builder ? {} : null;
        g.buildCombatContext = vi.fn(() => null);          // 默认：上下文构建失败
        return g;
    }
    const { Game } = loadRealGame({ files: ['combatlogic.js'] });

    it('引擎没挂上（combatEngine 为 null）：日志 + 不扣灵力 + 不设防御姿态', () => {
        const g = mk(Game, { engine: false });
        g.useSkill('defense');
        expect(g.logs.some(s => /引擎未就绪/.test(s))).toBe(true);
        expect(g.persistentState.player.energy).toBe(50);
        expect(g.persistentState.player.defenseActive).toBe(false);
    });

    it('上下文构建失败：日志 + 状态不动', () => {
        const g = mk(Game);
        g.useSkill('defense');
        expect(g.logs.some(s => /引擎未就绪/.test(s))).toBe(true);
        expect(g.persistentState.player.energy).toBe(50);
        expect(g.combatEngine.calculateSupportSkill).not.toHaveBeenCalled();
    });

    it('引擎返回 undefined / 不可识别结果：日志 + 状态不动（旧逻辑会直接扣蓝 + 设防御）', () => {
        const g = mk(Game);
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine.calculateSupportSkill = vi.fn(() => undefined);
        g.useSkill('defense');
        expect(g.logs.some(s => /引擎未就绪/.test(s))).toBe(true);
        expect(g.persistentState.player.energy).toBe(50);
        expect(g.persistentState.player.defenseActive).toBe(false);
        expect(g.persistentState.player.defenseBonusValue).toBeUndefined();
    });

    it('引擎返回 success:false（灵力不足）：用引擎的日志，状态不动', () => {
        const g = mk(Game);
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine.calculateSupportSkill = vi.fn(() => ({ success: false, error: '灵力不足', logs: ['灵力不足'] }));
        g.useSkill('defense');
        expect(g.logs).toContain('灵力不足');
        expect(g.logs.some(s => /引擎未就绪/.test(s))).toBe(false);
        expect(g.persistentState.player.energy).toBe(50);
    });

    it('引擎正常：应用 updatedPlayer，不发未就绪日志', () => {
        const g = mk(Game);
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine.calculateSupportSkill = vi.fn(() => ({ success: true, updatedPlayer: { energy: 40, defenseActive: true, defenseBonusValue: 0.3 }, data: { effects: [{ kind: 'defense' }] }, logs: ['防御姿态'], events: [] }));
        g.useSkill('defense');
        expect(g.persistentState.player.energy).toBe(40);
        expect(g.persistentState.player.defenseActive).toBe(true);
        expect(g.logs[0]).toBe('防御姿态');
        expect(g.logs.some(s => /引擎未就绪/.test(s))).toBe(false);
    });

    it('源码：fallback 分支已删（不再有"使用旧逻辑"）', () => {
        const src = readFileSync(new URL('../../combatlogic.js', import.meta.url), 'utf8');
        expect(src).not.toMatch(/使用旧逻辑/);
    });
});
