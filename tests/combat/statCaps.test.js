import { describe, it, expect } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

// 测真实的 game.js：EndlessCultivationGame.STAT_CAPS / applyStatCaps() / getPlayerActualStats() / getEnemyActualStats()
// （2026-12 之前这里镜像了一份 applyStatCaps 做契约测试——源码被改坏它也绿。现在用 loadRealGame 沙箱跑真实类。）
// 逻辑：applyStatCaps 是纯函数，应把超限的百分比属性夹回上限，其他属性不动。

const { Game } = loadRealGame();

const CAPS = Game.STAT_CAPS;
const applyStatCaps = (s) => Game.applyStatCaps(s);

describe('属性封顶 STAT_CAPS (I1) · applyStatCaps 纯函数', () => {
    it('暴击率超过 75% 应夹回 0.75', () => {
        expect(applyStatCaps({ criticalRate: 1.2 }).criticalRate).toBe(0.75);
        expect(applyStatCaps({ criticalRate: 2.0 }).criticalRate).toBe(0.75);
    });

    it('闪避率超过 50% 应夹回 0.50', () => {
        expect(applyStatCaps({ dodgeRate: 0.9 }).dodgeRate).toBe(0.5);
    });

    it('命中率超过 95% 应夹回 0.95', () => {
        expect(applyStatCaps({ accuracy: 1.5 }).accuracy).toBe(0.95);
    });

    it('韧性超过 60% 应夹回 0.60', () => {
        expect(applyStatCaps({ tenacity: 0.8 }).tenacity).toBe(0.6);
    });

    it('critDamage over 150 should be capped to 150 (multiplier <= 3.0)', () => {
        expect(applyStatCaps({ critDamage: 300 }).critDamage).toBe(150);
        expect(applyStatCaps({ critDamage: 50 }).critDamage).toBe(50);
    });

    it('未超限的值保持不变', () => {
        const s = applyStatCaps({ criticalRate: 0.3, dodgeRate: 0.2, accuracy: 0.85, tenacity: 0.4 });
        expect(s).toEqual({ criticalRate: 0.3, dodgeRate: 0.2, accuracy: 0.85, tenacity: 0.4 });
    });

    it('非封顶属性（attack/hp/speed）不受影响', () => {
        const s = applyStatCaps({ attack: 99999, hp: 50000, speed: 200, criticalRate: 5 });
        expect(s.attack).toBe(99999);
        expect(s.hp).toBe(50000);
        expect(s.criticalRate).toBe(0.75);
    });

    it('null 安全', () => {
        expect(applyStatCaps(null)).toBeNull();
    });

    it('STAT_CAPS 上限值合理（策划可调）', () => {
        // 契约：上限必须是 (0,1] 区间，且闪避 < 暴击（闪避更破坏体感）
        expect(CAPS.criticalRate).toBeGreaterThan(0);
        expect(CAPS.criticalRate).toBeLessThanOrEqual(1);
        expect(CAPS.dodgeRate).toBeLessThan(CAPS.criticalRate);
    });
});

describe('属性封顶 · 两侧入口都必须走 applyStatCaps', () => {
    /** 一个全属性都超限的敌人（accuracy / dodge / criticalRate 按百分比存） */
    const overEnemy = { name: '测试怪', attack: 99999, defense: 1, hp: 1, maxHp: 1, speed: 200, luck: 9999, accuracy: 150, dodge: 95, criticalRate: 120, tenacity: 90, critDamage: 400 };

    it('getEnemyActualStats：超限的命中 / 闪避 / 暴击 / 韧性 / 暴伤全部夹回上限（曾因 return 位置错误从未封顶）', () => {
        const g = createGameInstance(Game);
        g.transientState = { enemy: overEnemy };
        const s = g.getEnemyActualStats();
        expect(s.accuracy).toBe(CAPS.accuracy);
        expect(s.dodgeRate).toBe(CAPS.dodgeRate);
        expect(s.criticalRate).toBe(CAPS.criticalRate);
        expect(s.tenacity).toBe(CAPS.tenacity);
        expect(s.critDamage).toBe(CAPS.critDamage);
        // 非封顶属性不动
        expect(s.attack).toBe(99999);
        expect(s.speed).toBe(200);
    });

    it('getEnemyActualStats：未超限的敌人按百分比换算后保持原值', () => {
        const g = createGameInstance(Game);
        g.transientState = { enemy: { name: '测试怪', attack: 10, defense: 3, hp: 30, maxHp: 30, speed: 10, luck: 0, accuracy: 80, dodge: 10, criticalRate: 20, tenacity: 10, critDamage: 50 } };
        const s = g.getEnemyActualStats();
        expect(s.accuracy).toBeCloseTo(0.8, 9);
        expect(s.dodgeRate).toBeCloseTo(0.1, 9);
        expect(s.criticalRate).toBeCloseTo(0.2, 9);
        expect(s.tenacity).toBeCloseTo(0.1, 9);
        expect(s.critDamage).toBe(50);
    });

    it('getEnemyActualStats：没有敌人 → null', () => {
        const g = createGameInstance(Game);
        g.transientState = { enemy: null };
        expect(g.getEnemyActualStats()).toBeNull();
    });

    it('getActualStats（玩家侧）同样封顶——对照，保证两侧一致', () => {
        const g = createGameInstance(Game);
        g.transientState = { player: {} };
        g.persistentState = { player: { attack: 100, defense: 50, hp: 500, maxHp: 1000, speed: 10, luck: 0, accuracy: 120, dodgeRate: 80, criticalRate: 95, tenacity: 80, critDamage: 200 } };
        g._computedCache = { equipmentEffects: {} }; g.metadata = {};
        g.vipSystem = null;
        const s = g.getActualStats();
        expect(s.criticalRate).toBe(CAPS.criticalRate);
        expect(s.dodgeRate).toBe(CAPS.dodgeRate);
        expect(s.accuracy).toBe(CAPS.accuracy);
        expect(s.tenacity).toBe(CAPS.tenacity);
        expect(s.critDamage).toBe(CAPS.critDamage);
        expect(s.attack).toBe(100);
    });
});
