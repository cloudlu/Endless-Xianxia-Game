/**
 * vipSystem.js —— 真实源码（「测试文件名 = 被测源码名」惯例，docs/开发流程.md §3.3）
 *
 * 此前 vipSystem 完全无测试（TODO 测试节）。被测面：
 *   1. getLevel()          —— totalRecharged → 12 档等级表（边界值）
 *   2. getVIPInfo/getBonus —— 等级配置直读
 *   3. addJade()           —— 累计 + 自动升级 + leveledUp 返回
 *   4. applyBonuses()      —— 百分比加成公式（⚠️ 全库零调用 = 死代码，测试锁它防止
 *                             「有人以为它生效」的误用；真实接线是 game.js getActualStats
 *                             L3329-3338 直接读 getBonus()，那里另有接线测试）
 *   5. recharge()          —— 服务端 API 桩：成功路径写回 jade/vip/totalRecharged、
 *                             升级提示日志；未登录 / 网络错误降级
 * localStorage / fetch 在 loadRealGame 沙箱里没有 → 挂记录桩。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VIPSystem } from '../vipSystem.js';

/** 最小 game 桩：persistentState + addBattleLog 记录 */
function mkGame() {
    const logs = [];
    return {
        logs,
        addBattleLog: (s) => logs.push(s),
        persistentState: {
            resources: { jade: 0 },
            vip: { level: 0, totalRecharged: 0 },
        },
    };
}

describe('VIPSystem.getLevel —— totalRecharged → 等级表边界', () => {
    let game;
    beforeEach(() => { game = mkGame(); });

    it('0 仙玉 → VIP0；档位起点值恰好达标（60 → VIP1）', () => {
        const vip = new VIPSystem(game);
        game.persistentState.vip.totalRecharged = 0;
        expect(vip.getLevel()).toBe(0);
        game.persistentState.vip.totalRecharged = 60;
        expect(vip.getLevel()).toBe(1);
    });

    it('档位间取值落在正确档（2000 → VIP5；1999 → VIP4）', () => {
        const vip = new VIPSystem(game);
        game.persistentState.vip.totalRecharged = 1999;
        expect(vip.getLevel()).toBe(4);
        game.persistentState.vip.totalRecharged = 2000;
        expect(vip.getLevel()).toBe(5);
    });

    it('超高档（99999）→ 封顶 VIP12', () => {
        const vip = new VIPSystem(game);
        game.persistentState.vip.vip = undefined;
        game.persistentState.vip.totalRecharged = 99999;
        expect(vip.getLevel()).toBe(12);
    });

    it('vip 结构缺失（老档）→ getLevel 返回 0 不抛错', () => {
        const vip = new VIPSystem(game);
        game.persistentState.vip = undefined;
        expect(() => vip.getLevel()).not.toThrow();
        expect(vip.getLevel()).toBe(0);
    });
});

describe('VIPSystem.addJade —— 累计 + 自动升级', () => {
    let game;
    beforeEach(() => { game = mkGame(); });

    it('首充 60：jade=60、totalRecharged=60、升级 VIP1，返回 leveledUp + 新等级配置', () => {
        const vip = new VIPSystem(game);
        const r = vip.addJade(60);
        expect(game.persistentState.resources.jade).toBe(60);
        expect(game.persistentState.vip.totalRecharged).toBe(60);
        expect(game.persistentState.vip.level).toBe(1);
        expect(r.leveledUp).toBe(true);
        expect(r.oldLevel).toBe(0);
        expect(r.newLevel).toBe(1);
        expect(r.info.label).toBe('入门弟子');
    });

    it('同档追加（VIP1 已达，再充 100）：不升级，level 同步到 getLevel 结果', () => {
        function vip0Game() { const g2 = mkGame(); g2.persistentState.vip = { level: 1, totalRecharged: 60 }; return g2; }
        game = vip0Game();
        const vip = new VIPSystem(game);
        const r = vip.addJade(100);
        expect(game.persistentState.resources.jade).toBe(100);
        expect(game.persistentState.vip.totalRecharged).toBe(160);
        expect(r.leveledUp).toBe(false);
        expect(game.persistentState.vip.level).toBe(1);
    });

    it('vip 结构缺失（老档）→ addJade 自动初始化 {level:0,totalRecharged:0} 再累计', () => {
        const vip = new VIPSystem(game);
        game.persistentState.vip = undefined;
        vip.addJade(360);
        expect(game.persistentState.vip).toEqual({ level: 2, totalRecharged: 360 });
        expect(game.persistentState.resources.jade).toBe(360);
    });

    it('降级防御：档位表只升不降（level 字段被外部改高 → addJade 同步回真实档）', () => {
        const vip = new VIPSystem(game);
        game.persistentState.vip.totalRecharged = 60;             // 真实档 VIP1
        game.persistentState.vip.level = 5;                        // 外部改高（存档脏数据）
        const r = vip.addJade(0);
        expect(r.leveledUp).toBe(false);
        expect(game.persistentState.vip.level).toBe(1);            // 同步回真实档
    });
});

describe('VIPSystem.applyBonuses —— 百分比公式（⚠️ 死代码锁定：全库零调用，真实接线在 game.js getActualStats）', () => {
    it('VIP5（attack 13% / def 8% / hp 7% / crit 3）：floor 乘法 + crit 加点', () => {
        const vip = new VIPSystem(mkGame());
        vip.game.persistentState.vip.totalRecharged = 2000;       // VIP5
        const r = vip.applyBonuses({ attack: 100, defense: 50, hp: 200, maxHp: 200, criticalRate: 0.05 });
        expect(r.attack).toBe(112);                                // floor(100×1.13)——浮点 1.13 = 0.999...9 → 112（游戏真实行为；若哪天公式改成先乘 13 后除 100 变 113，这条会红出来提醒确认平衡意图）
        expect(r.defense).toBe(54);                                // floor(50×1.08)
        expect(r.hp).toBe(214);                                    // floor(200×1.07)
        expect(r.maxHp).toBe(214);
        expect(r.criticalRate).toBeCloseTo(0.08);                  // 0.05 + 3/100
    });

    it('VIP0：全部原值返回（乘 1）', () => {
        const vip = new VIPSystem(mkGame());
        const base = { attack: 77, defense: 33, hp: 120, maxHp: 120, criticalRate: 0.05 };
        const r = vip.applyBonuses(base);
        expect(r.attack).toBe(77);
        expect(r.criticalRate).toBe(0.05);
        expect(base.attack).toBe(77);                              // 不改原对象
    });
});

describe('VIPSystem.recharge —— 服务端 API 桩（fetch/localStorage 记录桩）', () => {
    let game, vip, sandbox;
    beforeEach(() => {
        game = mkGame();
        vip = new VIPSystem(game);
        sandbox = {
            store: {},
            localStorage: {
                getItem: (k) => sandbox.store[k] ?? null,
                setItem: (k, v) => { sandbox.store[k] = v; },
                removeItem: (k) => { delete sandbox.store[k]; },
            },
            fetch: vi.fn(),
        };
        vi.stubGlobal('localStorage', sandbox.localStorage);
        vi.stubGlobal('fetch', sandbox.fetch);
    });

    it('成功充值：写回 jade/level/totalRecharged，vipLeveledUp → 升级日志', async () => {
        sandbox.store.cultivationToken = 'tok';
        sandbox.fetch.mockResolvedValue({
            ok: true,
            json: async () => ({
                success: true, jade: 60, totalJade: 60, vipLevel: 1, vipLeveledUp: true,
                vipInfo: { label: '入门弟子' },
            }),
        });
        const r = await vip.recharge('CODE-1');
        expect(sandbox.fetch).toHaveBeenCalledWith('/api/recharge', expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ code: 'CODE-1' }),
        }));
        expect(r.success).toBe(true);
        expect(game.persistentState.resources.jade).toBe(60);
        expect(game.persistentState.vip.level).toBe(1);
        expect(game.persistentState.vip.totalRecharged).toBe(60);
        expect(game.logs.some(l => /VIP等级提升至VIP1·入门弟子/.test(l))).toBe(true);
    });

    it('未登录（无 token）→ 拒绝且不发请求', async () => {
        const r = await vip.recharge('CODE-1');
        expect(sandbox.fetch).not.toHaveBeenCalled();
        expect(r.success).toBe(false);
        expect(r.message).toBe('请先登录！');
    });

    it('网络异常 → { success:false, message:网络错误 }，状态不动', async () => {
        sandbox.store.cultivationToken = 'tok';
        sandbox.fetch.mockRejectedValue(new Error('boom'));
        const r = await vip.recharge('CODE-1');
        expect(r.success).toBe(false);
        expect(r.message).toBe('网络错误，请稍后重试');
        expect(game.persistentState.resources.jade).toBe(0);
    });
});
