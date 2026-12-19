/**
 * PlayerStats - 存档里的累计统计（创建时间 / 在线秒 / 击杀数）
 *
 * 目的：存档漏斗分析（「第二张图解锁到底卡在哪」）需要每个号的时间轴。
 * 客户端写、客户端存，只做统计不做反作弊（可被改，不用于排行榜 / 校验）。
 */
import { describe, it, expect } from 'vitest';
import { PlayerStats } from '../../src/core/PlayerStats.js';

const ps = (s) => s && s.playerStats;

describe('PlayerStats.ensure', () => {
    it('老存档没有 playerStats → 补 0（created / playSeconds / kills 都是 0，表示「未知」）', () => {
        const s = { player: { hp: 100 }, resources: {} };
        PlayerStats.ensure(s);
        expect(s.playerStats).toEqual({ created: 0, playSeconds: 0, kills: 0 });
    });

    it('新号 initialize → created = 服务器对齐后的创建时刻（毫秒）', () => {
        const s = {};
        PlayerStats.initialize(s, 1700000000000);
        expect(s.playerStats).toEqual({ created: 1700000000000, playSeconds: 0, kills: 0 });
    });

    it('ensure 幂等：已有合法值不覆盖；非法值（负数 / NaN / 字符串）回退 0', () => {
        const s = { playerStats: { created: 1700000000000, playSeconds: 120, kills: 7 } };
        PlayerStats.ensure(s);
        expect(s.playerStats).toEqual({ created: 1700000000000, playSeconds: 120, kills: 7 });

        const bad = { playerStats: { created: 'abc', playSeconds: -5, kills: NaN } };
        PlayerStats.ensure(bad);
        expect(bad.playerStats).toEqual({ created: 0, playSeconds: 0, kills: 0 });
    });

    it('非负整数校验：小数向下取整', () => {
        const s = { playerStats: { created: 1700000000000.9, playSeconds: 10.7, kills: 3.2 } };
        PlayerStats.ensure(s);
        expect(s.playerStats).toEqual({ created: 1700000000000, playSeconds: 10, kills: 3 });
    });
});

describe('PlayerStats.addKill / addPlaySeconds', () => {
    it('击杀 +1；没初始化也能加（先 ensure）', () => {
        const s = {};
        PlayerStats.addKill(s);
        PlayerStats.addKill(s);
        expect(s.playerStats.kills).toBe(2);
    });

    it('在线秒累加（向下取整到秒）；0 / 负数 / NaN 不加', () => {
        const s = {};
        PlayerStats.ensure(s);
        PlayerStats.addPlaySeconds(s, 59.9);
        PlayerStats.addPlaySeconds(s, 0);
        PlayerStats.addPlaySeconds(s, -3);
        PlayerStats.addPlaySeconds(s, NaN);
        expect(s.playerStats.playSeconds).toBe(59);
        PlayerStats.addPlaySeconds(s, 1.2);
        expect(s.playerStats.playSeconds).toBe(60);
    });

    it('没有 persistentState 不抛', () => {
        expect(() => PlayerStats.addKill(null)).not.toThrow();
        expect(() => PlayerStats.addPlaySeconds(undefined, 5)).not.toThrow();
    });
});

describe('PlayerStats.sinceCreated / summary', () => {
    it('sinceCreated：老存档 created = 0 → null（未知）；否则 now − created', () => {
        expect(PlayerStats.sinceCreated({ playerStats: { created: 0 } }, 999)).toBeNull();
        expect(PlayerStats.sinceCreated({ playerStats: { created: 1000 } }, 62000)).toBe(61000);
    });

    it('summary：漏斗脚本用的聚合字段', () => {
        const s = { playerStats: { created: 1000, playSeconds: 3661, kills: 42 }, player: { realm: { currentRealm: 1, currentStage: 2, currentLevel: 3 } } };
        expect(PlayerStats.summary(s, 2000)).toEqual({
            created: 1000, sinceCreatedMs: 1000, playSeconds: 3661, playHours: 1.0, kills: 42,
            realm: 1, stage: 2, level: 3, totalLevel: null   // 没传 totalLevel 时为 null
        });
    });

    it('summary 带 totalLevel', () => {
        const s = { playerStats: { created: 0, playSeconds: 0, kills: 0 }, player: { realm: { currentRealm: 0, currentStage: 1, currentLevel: 1 } } };
        const r = PlayerStats.summary(s, 0, 1);
        expect(r.totalLevel).toBe(1);
        expect(r.sinceCreatedMs).toBeNull();
        expect(r.playHours).toBe(0);
    });
});
