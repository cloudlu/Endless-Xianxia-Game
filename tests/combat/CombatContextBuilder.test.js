// CombatContextBuilder direct unit tests (test file name = source file name rule).
// Coverage report 2026-12-28: this file was at 14% (only 1 e2e case elsewhere).
// Note: AutoBattleController.js shows 0% for the same reason but is NOT a gap -
// its tests load real source via vm sandbox (invisible to V8 coverage).
import { describe, it, expect } from 'vitest';
import { CombatContextBuilder } from '../../src/combat/CombatContextBuilder.js';

function mkGame({ player = {}, enemy = {}, enemies, pets, battle, metadata = {}, totalLevel } = {}) {
    const g = {
        persistentState: { player: { hp: 80, energy: 50, ...player } },
        transientState: {
            enemy: { name: 'enemy', hp: 60, maxHp: 100, ...enemy },
            ...(enemies !== undefined ? { enemies } : {}),
            ...(pets !== undefined ? { pets } : {}),
            battle: { inBattle: true, turnCount: 3, ...battle },
        },
        metadata,
        getActualStats: () => ({
            maxHp: 200, attack: 30, defense: 12, speed: 9, luck: 5,
            accuracy: 0.9, dodgeRate: 0.08, criticalRate: 0.1, critDamage: 1.5, tenacity: 0.2,
        }),
        getEnemyActualStats: () => ({
            attack: 25, defense: 8, speed: 7, accuracy: 0.85, dodgeRate: 0.05, criticalRate: 0.05, critDamage: 1.5,
        }),
    };
    if (totalLevel !== undefined) g.calculateTotalLevel = () => totalLevel;
    return g;
}

describe('buildPlayerContext', () => {
    it('hp/energy from persistentState, maxHp/attack etc from getActualStats', () => {
        const g = mkGame({ player: { hp: 77, energy: 33 } });
        const p = CombatContextBuilder.buildPlayerContext(g, g.getActualStats());
        expect(p.hp).toBe(77);
        expect(p.energy).toBe(33);
        expect(p.maxHp).toBe(200);
        expect(p.attack).toBe(30);
        expect(p.defense).toBe(12);
        expect(p.accuracy).toBe(0.9);
        expect(p.dodgeRate).toBe(0.08);
        expect(p.criticalRate).toBe(0.1);
        expect(p.critDamage).toBe(1.5);
        expect(p.tenacity).toBe(0.2);
    });

    it('missing state fields fall back to defaults (defense/dodge/buffs/skills/currentEnergy)', () => {
        const p = CombatContextBuilder.buildPlayerContext(mkGame(), mkGame().getActualStats());
        expect(p.defenseActive).toBe(false);
        expect(p.defenseBonusValue).toBe(0);
        expect(p.dodgeActive).toBe(false);
        expect(p.dodgeBonus).toBe(0);
        expect(p.buffs).toEqual({});
        expect(p.skills).toEqual({});
        expect(p.currentEnergy).toBe(100);
    });

    it('state fields pass through when present (by reference for buffs/skills)', () => {
        const buffs = { damageBonus: [{ value: 0.3, turns: 2 }] };
        const skills = { equipped: { attack: 'power_strike' } };
        const g = mkGame({ player: {
            defenseActive: true, defenseBonusValue: 0.6,
            dodgeActive: true, dodgeBonus: 0.35, buffs, skills,
        } });
        const p = CombatContextBuilder.buildPlayerContext(g, g.getActualStats());
        expect(p.defenseActive).toBe(true);
        expect(p.defenseBonusValue).toBe(0.6);
        expect(p.dodgeActive).toBe(true);
        expect(p.dodgeBonus).toBe(0.35);
        expect(p.buffs).toBe(buffs);
        expect(p.skills).toBe(skills);
    });

    it('totalLevel: calculateTotalLevel present -> floored value written', () => {
        const g = mkGame({ totalLevel: 12.7 });
        const p = CombatContextBuilder.buildPlayerContext(g, g.getActualStats());
        expect(p.totalLevel).toBe(12);
    });

    it('totalLevel: method missing or invalid -> undefined field (engine falls back to legacy exp formula)', () => {
        const g = mkGame();
        const p = CombatContextBuilder.buildPlayerContext(g, g.getActualStats());
        expect(p.totalLevel).toBeUndefined();
        expect('totalLevel' in p).toBe(true);
        const g2 = mkGame({ totalLevel: -5 });
        g2.calculateTotalLevel = () => -5;
        const p2 = CombatContextBuilder.buildPlayerContext(g2, g2.getActualStats());
        expect(p2.totalLevel).toBeUndefined();
        const g3 = mkGame();
        g3.calculateTotalLevel = () => { throw new Error('no realm data'); };
        const p3 = CombatContextBuilder.buildPlayerContext(g3, g3.getActualStats());
        expect(p3.totalLevel).toBeUndefined();
    });
});

describe('buildEnemyContext', () => {
    it('enemy stats from getEnemyActualStats, flags default to false, buffs default to {}', () => {
        const g = mkGame({ enemy: { name: 'boss wolf', baseName: 'wolf', level: 42 } });
        const e = CombatContextBuilder.buildEnemyContext(g, g.getEnemyActualStats());
        expect(e.name).toBe('boss wolf');
        expect(e.baseName).toBe('wolf');
        expect(e.hp).toBe(60);
        expect(e.maxHp).toBe(100);
        expect(e.attack).toBe(25);
        expect(e.level).toBe(42);
        expect(e.isBoss).toBe(false);
        expect(e.isElite).toBe(false);
        expect(e.buffs).toEqual({});
    });

    it('isBoss / isElite / buffs pass through when set', () => {
        const buffs = { poison: [{ value: 5, turns: 3 }] };
        const g = mkGame({ enemy: { isBoss: true, buffs } });
        const e = CombatContextBuilder.buildEnemyContext(g, g.getEnemyActualStats());
        expect(e.isBoss).toBe(true);
        expect(e.buffs).toBe(buffs);
    });
});

describe('buildBattleState / buildConfig', () => {
    it('battleState: inBattle/turnCount with defaults when battle object is empty', () => {
        const s = CombatContextBuilder.buildBattleState(mkGame());
        expect(s.inBattle).toBe(true);
        expect(s.turnCount).toBe(3);
        expect(s.currentTurn).toBe('player');
        const s2 = CombatContextBuilder.buildBattleState(mkGame({ battle: { inBattle: false, turnCount: undefined } }));
        expect(s2.inBattle).toBe(false);
        expect(s2.turnCount).toBe(1);
    });

    it('config: metadata tables pass through, missing realm -> null', () => {
        const realmConfig = [{ name: 'mortal' }];
        const g = mkGame({ metadata: { skills: { s: 1 }, realmConfig, dropRates: { d: 2 }, breakthroughDropRates: { b: 3 } }, player: { realm: 'mortal' } });
        const c = CombatContextBuilder.buildConfig(g);
        expect(c.skillConfig).toEqual({ s: 1 });
        expect(c.realmConfig).toBe(realmConfig);
        expect(c.dropRates).toEqual({ d: 2 });
        expect(c.breakthroughDropRates).toEqual({ b: 3 });
        expect(c.realm).toBe('mortal');
        expect(CombatContextBuilder.buildConfig(mkGame()).realm).toBeNull();
    });
});

describe('buildEnemiesContext (multi + single fallback)', () => {
    it('multi mode: enemies array mapped with per-enemy defaults', () => {
        const enemies = [
            { id: 'e1', name: 'mob1', hp: 10, maxHp: 20, attack: 5, defense: 1, speed: 2 },
            { name: 'mob2', hp: 15, maxHp: 25, attack: 6, defense: 2, speed: 3, baseAccuracy: 70, baseDodge: 4, criticalRate: 8, critDamage: 1.8, level: 9, isElite: true },
        ];
        const list = CombatContextBuilder.buildEnemiesContext(mkGame({ enemies }));
        expect(list).toHaveLength(2);
        expect(list[0].id).toBe('e1');
        expect(list[0].accuracy).toBe(85);
        expect(list[0].dodgeRate).toBe(3);
        expect(list[0].criticalRate).toBe(5);
        expect(list[0].critDamage).toBe(1.5);
        expect(list[0].energy).toBe(0);
        expect(list[0].maxEnergy).toBe(0);
        expect(list[1].id).toBe('mob2');
        expect(list[1].accuracy).toBe(70);
        expect(list[1].dodgeRate).toBe(4);
        expect(list[1].criticalRate).toBe(8);
        expect(list[1].critDamage).toBe(1.8);
        expect(list[1].isElite).toBe(true);
    });

    it('empty enemies array -> falls back to transientState.enemy wrapper', () => {
        const list = CombatContextBuilder.buildEnemiesContext(mkGame({ enemies: [] }));
        expect(list).toHaveLength(1);
        expect(list[0].name).toBe('enemy');
        expect(list[0].accuracy).toBe(85);
    });

    it('no enemy at all -> empty array', () => {
        const g = mkGame();
        g.transientState.enemy = null;
        expect(CombatContextBuilder.buildEnemiesContext(mkGame({ enemies: [] }))).toHaveLength(1);
        g.transientState.enemies = [];
        expect(CombatContextBuilder.buildEnemiesContext(g)).toEqual([]);
    });
});

describe('buildPetsContext', () => {
    it('pets mapped with energy defaults 100/100 and crit defaults', () => {
        const pets = [{ id: 'p1', name: 'fox', hp: 90, maxHp: 120, attack: 18, defense: 6, speed: 11 }];
        const list = CombatContextBuilder.buildPetsContext(mkGame({ pets }));
        expect(list).toHaveLength(1);
        expect(list[0].id).toBe('p1');
        expect(list[0].criticalRate).toBe(5);
        expect(list[0].critDamage).toBe(1.5);
        expect(list[0].energy).toBe(100);
        expect(list[0].maxEnergy).toBe(100);
        expect(CombatContextBuilder.buildPetsContext(mkGame({ pets: [] }))).toEqual([]);
    });
});

describe('build / buildMultiEnemy integration', () => {
    it('build returns full context shape with all four sections', () => {
        const g = mkGame({ totalLevel: 33 });
        const ctx = CombatContextBuilder.build(g);
        expect(ctx.player.hp).toBe(80);
        expect(ctx.player.totalLevel).toBe(33);
        expect(ctx.enemy.name).toBe('enemy');
        expect(ctx.battleState.inBattle).toBe(true);
        expect(ctx.config.realm).toBeNull();
    });

    it('buildMultiEnemy includes enemies[] and pets[] alongside single-enemy fields', () => {
        const g = mkGame({ enemies: [{ id: 'e1', name: 'mob1', hp: 10, maxHp: 20, attack: 5, defense: 1, speed: 2 }], pets: [{ id: 'p1', name: 'fox', hp: 90, maxHp: 120, attack: 18, defense: 6, speed: 11 }] });
        const ctx = CombatContextBuilder.buildMultiEnemy(g);
        expect(ctx.enemies).toHaveLength(1);
        expect(ctx.enemies[0].id).toBe('e1');
        expect(ctx.pets).toHaveLength(1);
        expect(ctx.pets[0].id).toBe('p1');
        expect(ctx.player.maxHp).toBe(200);
        expect(ctx.enemy.attack).toBe(25);
        expect(ctx.battleState.turnCount).toBe(3);
    });
});
