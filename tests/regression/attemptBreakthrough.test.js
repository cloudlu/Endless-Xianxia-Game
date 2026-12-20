/**
 * attemptBreakthrough（真实 game.js，loadRealGame 沙箱）—— 「点了突破界面没反应」
 *
 * Bug（2026-12-17，亮亮 / 萌萌 两个真实存档）：
 *   1. 突破成功的唯一出口是 addBattleLog('突破成功！')，而战斗日志默认收起（L2 ①）→ 玩家以为点击没生效；
 *      角色面板开着时面板也不刷新（updateCharacterModal 没被调）→ 境界 / 阶 / 等级 / 经验条原地不动
 *   2. 失败分支（等级不够 / 突破石不够）同样只写日志 → 按钮 disabled 时连 tooltip 都没有，点了没任何提示
 *   3. 突破后 currentLevel 回到 1，但 exp / maxExp 保留上一级封顶时的值 → 新阶段经验条一上来就是满的
 *   4. 最高境界分支先扣突破石再 return false → 石头被吞
 *
 * 契约：
 *   成功 → 弹 success 提示框 + 刷新角色面板 + exp=0 / maxExp=曲线(1) + 发 player:breakthrough（新境界 / 阶段 / 等级 1）
 *   失败 → 弹 warning 提示框、不改任何状态、不发事件
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { Progression } from '../../src/core/Progression.js';

const REALM_CONFIG = [
    { name: '武者', stages: Array.from({ length: 10 }, (_, i) => ({
        stage: i + 1, name: ['初期', '初期', '初期', '中期', '中期', '中期', '后期', '后期', '后期', '巅峰'][i],
        levelCap: [10, 10, 10, 20, 20, 20, 30, 30, 30, 30][i],
        bonus: { attack: 0, defense: 0, hp: 0, luck: 0 },
        breakthroughStones: i === 9 ? 1 : 0
    })) },
    { name: '炼气', stages: Array.from({ length: 10 }, (_, i) => ({
        stage: i + 1, name: '前期', levelCap: 10, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 5
    })) }
];

function mkGame(Game, sandbox, { realm = 0, stage = 1, level = 10, stones = 220, exp = 2238 } = {}) {
    const g = createGameInstance(Game);
    g.metadata = { realmConfig: REALM_CONFIG, breakthroughStoneRequirementScale: { base: 0.1, perRealm: [0.1, 0.1] } };
    g.persistentState = {
        player: { realm: { currentRealm: realm, currentStage: stage, currentLevel: level }, exp, maxExp: 2238 },
        resources: { breakthroughStones: stones }
    };
    g.addBattleLog = vi.fn();
    g.updateCharacterBodyImage = vi.fn();
    g.updateCharacterModal = vi.fn();
    g.showAlertModal = vi.fn();
    g.mainQuestSystem = { initMainQuest: vi.fn(), initLevelQuests: vi.fn() };
    sandbox.__emitted = [];
    sandbox.eventManager = { emit: (name, data) => sandbox.__emitted.push({ name, data }) };
    return g;
}

describe('attemptBreakthrough（真实 game.js）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('bug 1：成功时必须弹提示框 + 刷新角色面板（旧版只写收起的战斗日志，玩家以为没反应）', () => {
        const g = mkGame(env.Game, env.sandbox);
        expect(g.attemptBreakthrough()).toBe(true);

        expect(g.showAlertModal).toHaveBeenCalledTimes(1);
        const [title, message, type] = g.showAlertModal.mock.calls[0];
        expect(type).toBe('success');
        expect(title).toMatch(/突破/);
        expect(message).toMatch(/武者初期/);           // 新阶段名来自 realmConfig
        expect(g.updateCharacterModal).toHaveBeenCalledTimes(1);
    });

    it('成功：境界 / 阶段 / 等级按配置推进，突破石按需扣除', () => {
        const g = mkGame(env.Game, env.sandbox, { stage: 1, level: 10, stones: 220 });
        g.attemptBreakthrough();
        expect(g.persistentState.player.realm).toEqual({ currentRealm: 0, currentStage: 2, currentLevel: 1 });
        expect(g.persistentState.resources.breakthroughStones).toBe(220);   // 武者 1 阶需求 0

        // 跨大境界：stage 10 → 下一境 stage 1，需求 ceil(1 × 0.1) = 1
        const h = mkGame(env.Game, env.sandbox, { stage: 10, level: 30, stones: 3 });
        h.attemptBreakthrough();
        expect(h.persistentState.player.realm).toEqual({ currentRealm: 1, currentStage: 1, currentLevel: 1 });
        expect(h.persistentState.resources.breakthroughStones).toBe(2);
        expect(h.mainQuestSystem.initMainQuest).toHaveBeenCalledWith(1);
    });

    it('bug 3：突破后 exp / maxExp 重置为新阶段的曲线（旧版保留上一级封顶值，新阶段经验条一上来就是满的）；2026-12-19 起曲线按总等级算——武者 stage1 cap 10 → stage2 的 1 级 = 总等级 11', () => {
        const g = mkGame(env.Game, env.sandbox, { exp: 2238 });
        g.attemptBreakthrough();
        expect(g.persistentState.player.exp).toBe(0);
        expect(g.persistentState.player.maxExp).toBe(Progression.expRequiredForLevel(11));
    });

    it('成功：发 player:breakthrough，payload 是突破后的新境界 / 阶段 / 等级', () => {
        const g = mkGame(env.Game, env.sandbox, { stage: 3, level: 10 });
        g.attemptBreakthrough();
        expect(env.sandbox.__emitted).toHaveLength(1);
        const { name, data } = env.sandbox.__emitted[0];
        expect(name).toBe('player:breakthrough');
        expect(data).toMatchObject({ realm: 0, stage: 4, level: 1 });
        expect(typeof data.timestamp).toBe('number');
    });

    it('bug 2：等级不够 → 弹 warning 提示、状态不变、不扣石头、不发事件', () => {
        const g = mkGame(env.Game, env.sandbox, { stage: 4, level: 19, stones: 220 });
        expect(g.attemptBreakthrough()).toBe(false);
        const [title, message, type] = g.showAlertModal.mock.calls[0];
        expect(type).toBe('warning');
        // 2026-12-19 起提示用总等级门槛：阶段 4 上限 20 = 10+10+10+20 = Lv.50（旧版写阶段内「Lv.20」，和面板数字对不上）
        expect(message).toMatch(/Lv\.50（中期 20\/20）/);
        expect(g.persistentState.player.realm).toEqual({ currentRealm: 0, currentStage: 4, currentLevel: 19 });
        expect(g.persistentState.resources.breakthroughStones).toBe(220);
        expect(env.sandbox.__emitted).toHaveLength(0);
        expect(g.updateCharacterModal).not.toHaveBeenCalled();
    });

    it('bug 2：突破石不够 → warning 文案带需求和当前数量', () => {
        const g = mkGame(env.Game, env.sandbox, { realm: 1, stage: 1, level: 10, stones: 0 });
        expect(g.attemptBreakthrough()).toBe(false);
        const [, message, type] = g.showAlertModal.mock.calls[0];
        expect(type).toBe('warning');
        expect(message).toMatch(/需要 1/);     // ceil(5 × 0.1)
        expect(message).toMatch(/当前 0/);
        expect(g.persistentState.resources.breakthroughStones).toBe(0);
    });

    it('bug 4：最高境界再突破 → 先拒绝、不扣石头（旧版先扣再 return false，石头被吞）', () => {
        const maxRealm = REALM_CONFIG.length - 1;
        const g = mkGame(env.Game, env.sandbox, { realm: maxRealm, stage: 10, level: 10, stones: 50 });
        expect(g.attemptBreakthrough()).toBe(false);
        expect(g.persistentState.resources.breakthroughStones).toBe(50);
        expect(g.showAlertModal).toHaveBeenCalledWith('提示', expect.stringMatching(/最高境界/), 'info');
        expect(env.sandbox.__emitted).toHaveLength(0);
    });
});
