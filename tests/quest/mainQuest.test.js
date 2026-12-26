/**
 * 「南下侦查」试点任务线（2026-12-26 真空期试点）
 *
 * 背景：玩家炼气 10 分钟通平原后被筑基闸挡住（world-expansion-design.md 第二批③）。
 * 试点形态（用户定案）：特殊等级任务卡——炼气 2 阶第 1 级（r1_s2_l1）插入 3 张连锁卡
 * （杀草原狼 ×10 → 杀野牛精 ×8 → 杀精英 ×5），复用现有主线面板 / 事件 / 推进，零 UI 改动。
 *
 * 机制新增：kill objective 支持 species（怪种）匹配—— eventData.name.includes(species)。
 * 外传卷（东海线）泛化时再把这条链改数据驱动。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

function mkGame(env) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = {
        currentBackgroundIndex: 0, mapZone: 0,
        player: { energy: 50, maxEnergy: 100, realm: { currentRealm: 1, currentStage: 2, currentLevel: 1 }, waypoints: ['sect'] },
        resources: { spiritStones: 0 },
        mainQuest: { currentRealm: 1, currentStage: 2, currentLevel: 1, currentLevelQuestIndex: 0, questData: {}, completedQuests: [] },
        mainStory: { viewedScenes: [], currentScene: null }
    };
    g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null };
    return g;
}

describe('「南下侦查」试点任务线 · 炼气 2 阶第 1 级插入 3 张连锁卡', () => {
    let env, g, mq;
    beforeEach(() => {
        env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js'] });
        g = mkGame(env);
        mq = new env.sandbox.MainQuestSystem(g);
        // 奖励发放会调 game.updateUI / checkLevelUp（真实壳里走装备系统计算，测试桩没有）——桩成空操作
        g.updateUI = () => {};
        g.checkLevelUp = () => {};
    });

    it('selectQuestTemplates(1,2,1) → 3 个模板（狼群 / 野牛 / 精英）；其它等级照旧 2 个', () => {
        expect(mq.selectQuestTemplates(1, 2, 1)).toHaveLength(3);
        // 邻级不受影响：炼气 2 阶第 2 级 / 武者 1 阶第 1 级都还是常规模板
        expect(mq.selectQuestTemplates(1, 2, 2)).toHaveLength(2);
        expect(mq.selectQuestTemplates(0, 1, 1)).toEqual(['visit_map', 'kill_normal']);
    });

    it('generateQuestForLevel(1,2,1) → 3 张卡：草原狼×10 / 野牛精×8 / 精英×5，objectives 带 species', () => {
        const quests = mq.generateQuestForLevel(1, 2, 1);
        expect(quests).toHaveLength(3);
        const [wolf, bull, elite] = quests;
        // q1 草原狼 ×10（species 匹配怪种，subType normal）
        expect(wolf.objectives[0]).toMatchObject({ type: 'kill', subType: 'normal', species: '草原狼', target: 10 });
        expect(wolf.name).toContain('南下侦查');
        // q2 野牛精 ×8
        expect(bull.objectives[0]).toMatchObject({ type: 'kill', subType: 'normal', species: '野牛精', target: 8 });
        // q3 精英 ×5（任意精英，无 species）
        expect(elite.objectives[0]).toMatchObject({ type: 'kill', subType: 'elite', target: 5 });
        expect(elite.objectives[0].species).toBeUndefined();
        // 三张都在平原怪池里（草原狼 / 野牛精 ∈ xianxia-plains zones）
        const zones = gameMetadata.mapEnemyZones['xianxia-plains'].flat();
        expect(zones).toContain('草原狼');
        expect(zones).toContain('野牛精');
    });

    it('trackMainQuestProgress：species 匹配计数——杀草原狼 +1、杀野牛精不 +1、精英卡只计精英', () => {
        mq.initLevelQuests(1, 2, 1);
        const st = () => g.persistentState.mainQuest.questData;
        const wolfObj = () => st()[g.persistentState.mainQuest.questData && Object.keys(st())[0]].objectives[0];
        // 杀 1 只草原狼 → q1 +1
        mq.trackMainQuestProgress('enemy_killed', { name: '草原狼', type: 'normal', isBoss: false, isElite: false });
        expect(wolfObj().current).toBe(1);
        // 杀野牛精（异种）→ 不计
        mq.trackMainQuestProgress('enemy_killed', { name: '野牛精', type: 'normal', isBoss: false, isElite: false });
        expect(wolfObj().current).toBe(1);
        // 杀「精英·草原狼」式带前缀的怪名也匹配（includes 语义，与 kill_boss 一致）
        mq.trackMainQuestProgress('enemy_killed', { name: '狂暴的草原狼', type: 'normal', isBoss: false, isElite: false });
        expect(wolfObj().current).toBe(2);
    });

    it('链条推进：q1 完成 → q2 激活 → q2 完成 → q3 激活（currentLevelQuestIndex 顺序推进，不发额外奖励类型）', () => {
        mq.initLevelQuests(1, 2, 1);
        const mqState = g.persistentState.mainQuest;
        const killWolf = (n) => { for (let i = 0; i < n; i++) mq.trackMainQuestProgress('enemy_killed', { name: '草原狼', type: 'normal', isBoss: false, isElite: false }); };
        killWolf(10);
        expect(mqState.questData[mq.getCurrentLevelQuests()[0].id].completed).toBe(true);
        expect(mqState.currentLevelQuestIndex).toBe(1);              // q2 激活
        const q2id = mq.getCurrentLevelQuests()[1].id;
        expect(mqState.questData[q2id]).toBeTruthy();
        // q2：杀野牛精 ×8
        for (let i = 0; i < 8; i++) mq.trackMainQuestProgress('enemy_killed', { name: '野牛精', type: 'normal', isBoss: false, isElite: false });
        expect(mqState.questData[q2id].completed).toBe(true);
        expect(mqState.currentLevelQuestIndex).toBe(2);              // q3 激活
        // q3：杀 4 只精英不够，第 5 只完成（type = normal/elite/boss 分类；精英显示名用真实表里的 草原巨兽）
        for (let i = 0; i < 4; i++) mq.trackMainQuestProgress('enemy_killed', { name: '草原巨兽', type: 'elite', isBoss: false, isElite: true });
        expect(mqState.questData[mq.getCurrentLevelQuests()[2].id].completed).toBe(false);
        mq.trackMainQuestProgress('enemy_killed', { name: '草原巨兽', type: 'elite', isBoss: false, isElite: true });
        expect(mqState.questData[mq.getCurrentLevelQuests()[2].id].completed).toBe(true);
    });

    it('进度文本带怪名（species 卡显示「击败 3/10 只草原狼」，普通卡不变）', async () => {
        // 源码契约：progressText 渲染分支读 species（kill 分支多一个 species 三元）
        const { readFileSync } = await import('node:fs');
        const src = readFileSync(new URL('../../mainQuest.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
        expect(src).toMatch(/obj\.species[\s\S]{0,200}只\$\{kindText\}/);
    });
});
