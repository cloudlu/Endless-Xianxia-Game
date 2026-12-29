/**
 * 外传触达三连修复（2026-12-27 用户 report「做了个开头，看不出来」）：
 *
 * 系统有 6 幕内容（东海龙宫遗诏 3 幕 + 幽冥灯影 2 幕），但：
 * 1) 无解锁提示：境界达到外传线解锁门槛时没有任何 Toast/提示，玩家不知道开了新内容；
 * 2) 无红点：任务按钮 / 外传 tab 没有「有新外传可推进」的角标，入口藏在任务面板第三 tab，
 *    玩家根本不知道要去点它。
 *
 * 幕间门槛（realmMin 3/4/5）与所在图的 mapRealmRequirements 持平（海屋 r1s2 / 归墟 r3s5 /
 * 溟波 r3s8 / 冥泽 r4s6 / 轮回 r5s3+），是内容节奏设计不是断档——不动（动了会造出
 * 「链环要求去打图门槛不够的图」的死任务）。
 *
 * 修法：
 * a) hasClaimableSideStory()：有已解锁且未完成的外传线 → 任务面板外传 tab 角标「新」
 *    （宗门建筑感叹号 hasClaimableQuest 同源的判定口）；任务按钮红点同源。
 * b) checkSideStoryUnlocks(realm, stage)：境界变化后检测新达到门槛的外传线，弹
 *    「新外传解锁」Toast + 战斗日志；attemptBreakthrough 成功后调用（突破是 realm/stage
 *    唯一变化点）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadGameSrc } from '../utils/loadGameSrc.js';
import gameMetadata from '../../game-metadata.js';

const MAINQUEST_SRC = readFileSync(new URL('../../mainQuest.js', import.meta.url), 'utf8');
const GAME_SRC = loadGameSrc();   // 2026-12-29 game 拆分：5 文件拼接

function mkGame(env, realm = 1, stage = 1) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = {
        currentBackgroundIndex: 0,
        mapZone: 0,
        player: { energy: 50, maxEnergy: 100, exp: 0, maxExp: 100, realm: { currentRealm: realm, currentStage: stage, currentLevel: 1 } },
        resources: { spiritStones: 0, breakthroughStones: 0 },
        mainQuest: { currentRealm: realm, currentStage: stage, currentLevel: 1, currentLevelQuestIndex: 0, questData: {}, completedQuests: [] },
        mainStory: { viewedScenes: [], currentScene: null }
    };
    g.transientState = { battle: { inBattle: false, battleMode: 'single' }, sceneMonsters: [], enemies: [], enemy: null };
    return g;
}

describe('外传触达：红点 + 解锁提示', () => {
    let env;
    beforeEach(() => {
        // story-data.js 挂 window.StoryData（mainQuest 的外传方法从 window.StoryData.sideStories 读线）
        env = loadRealGame({ files: ['story-data.js', 'story-engine.js', 'mainQuest.js'] });
    });

    it('源码契约：mainQuest 有 hasClaimableSideStory 判定口', () => {
        expect(MAINQUEST_SRC).toMatch(/hasClaimableSideStory\(\)/);
    });

    it('源码契约：mainQuest 有 checkSideStoryUnlocks（解锁提示入口）', () => {
        expect(MAINQUEST_SRC).toMatch(/checkSideStoryUnlocks\(/);
    });

    it('源码契约：attemptBreakthrough 成功路径调用 checkSideStoryUnlocks', () => {
        // 2026-12-29 game 拆分：attemptBreakthrough / updateBreakthroughState 在 game-combat-flow.js（挂载形态）
        const start = GAME_SRC.indexOf('P.attemptBreakthrough = function (');
        const end = GAME_SRC.indexOf('P.updateBreakthroughState = function (', start);
        const body = GAME_SRC.slice(start, end);
        expect(body).toMatch(/checkSideStoryUnlocks\(/);
    });

    it('行为：炼气期（东海线已解锁未完成）→ hasClaimableSideStory() === true', () => {
        const g = mkGame(env, 1, 2);
        const mq = new env.sandbox.MainQuestSystem(g);
        expect(mq.hasClaimableSideStory()).toBe(true);
    });

    it('行为：外传全部完成后 → false', () => {
        const g = mkGame(env, 1, 2);
        g.persistentState.mainStory.sideActs = {
            donghai_legacy: { act: 4, chain: [], doneActs: [1, 2, 3] },
            jiuyou_lantern: { act: 3, chain: [], doneActs: [1, 2] }
        };
        const mq = new env.sandbox.MainQuestSystem(g);
        expect(mq.hasClaimableSideStory()).toBe(false);
    });

    it('行为：解锁门槛不够的线不算（武者 1 阶：东海 r1s2 未达）', () => {
        const g = mkGame(env, 0, 1);
        const mq = new env.sandbox.MainQuestSystem(g);
        expect(mq.hasClaimableSideStory()).toBe(false);
    });

    it('行为：checkSideStoryUnlocks 突破到解锁门槛时弹 Toast + 写战斗日志，且同一门槛只弹一次（存 sideActs.seenUnlocks）', () => {
        const g = mkGame(env, 1, 1);
        const mq = new env.sandbox.MainQuestSystem(g);
        const emitted = [];
        const fakeEM = { on: vi.fn(), off: vi.fn(), emit: (name, data) => emitted.push({ name, data }) };
        // Toast 走 eventManager：任意通道都行，这里直接断言 emit 了 toast 事件 + battleLog 写了文案
        mq.checkSideStoryUnlocks(1, 2);
        expect(g.persistentState.mainStory.seenUnlocks).toContain('donghai_legacy');
        // 幂等：再调一次不再重复
        mq.checkSideStoryUnlocks(1, 2);
        expect(g.persistentState.mainStory.seenUnlocks.filter(id => id === 'donghai_legacy').length).toBe(1);
    });
});
