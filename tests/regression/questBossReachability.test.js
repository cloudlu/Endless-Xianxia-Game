/**
 * 主线任务两大玩家报告问题（2026-12-27 用户 report）：
 *
 * 问题①「炼气前期·Boss挑战：击败草原之王」——草原之王在兽骨王庭（reqStage r1s8）才刷，
 *   炼气 1~7 阶接到杀它的任务 = 打不到 = 卡死。同病：武者→冰霜巨人(r0s6)/龙王(r0s9)、
 *   筑基→峡谷领主(r2s4)、化神→元始天尊(r5s7)。
 *   根因：generateBossName 的 _reachableBossPool 只查「图门槛」（每张图首章无门槛 = 等于没查），
 *   不查 boss 所在「章节门槛」。
 *
 * 问题②「扫荡副本后很多任务被忽略」——两处真缺陷：
 *   a) 单挑副本杀精英/boss 的 battle:victory 不带 isBoss/isElite（波次副本带了）→ 全算普通击杀；
 *   b) 野外杀 BOSS 的 kill_boss 任务永不计数：combatlogic 单敌路径 emit 的 enemy 是整个敌人对象
 *      （combatlogic.test.js L986 锁定），mainQuest 监听器把 event.data.enemy 直接当 name 用
 *      → name.includes(targetBoss) 对对象调 .includes 抛 TypeError（EventManager 吞掉）。
 *
 * 修法（用户定案）：① _reachableBossPool 按章节门槛过滤，全不可达时该等级点降级为 kill_elite；
 *   ② dungeon.onBattleVictory 补 isBoss/isElite；③ mainQuest 监听器兼容 enemy 对象/字符串。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

const MAINQUEST_SRC = readFileSync(new URL('../../mainQuest.js', import.meta.url), 'utf8');
const DUNGEON_SRC = readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');

function mkGame(env, realm = 1, stage = 1) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = {
        currentBackgroundIndex: 0,
        mapZone: 0,
        player: {
            energy: 50, maxEnergy: 100, exp: 0, maxExp: 100,
            realm: { currentRealm: realm, currentStage: stage, currentLevel: 5 }
        },
        resources: { spiritStones: 0, breakthroughStones: 0 },
        mainQuest: { currentRealm: realm, currentStage: stage, currentLevel: 5, currentLevelQuestIndex: 0, questData: {}, completedQuests: [] },
        mainStory: { viewedScenes: [], currentScene: null }
    };
    g.transientState = { battle: { inBattle: false, battleMode: 'single' }, sceneMonsters: [], enemies: [], enemy: null };
    return g;
}

// ==================== 问题① ====================
describe('问题①：kill_boss 不再抽到章节门槛不够的 boss', () => {
    let env;
    beforeEach(() => {
        env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js'] });
    });

    it('炼气 1~7 阶各等级点不再抽到草原之王（章节门槛过滤生效）', () => {
        const g = mkGame(env, 1, 1);
        const mq = new env.sandbox.MainQuestSystem(g);
        for (let stage = 1; stage <= 7; stage++) {
            for (let lv = 5; lv <= 10; lv += 5) {
                const quests = mq.generateQuestForLevel(1, stage, lv);
                for (const q of quests) {
                    const bossObj = q.objectives.find(o => o.type === 'kill_boss');
                    if (bossObj) {
                        expect(bossObj.targetBoss, `炼气${stage}阶 l${lv} 不该抽到草原之王`).not.toBe('草原之王');
                    }
                }
            }
        }
    });

    it('炼气 8 阶起草原之王合法回归（章节门槛已达）', () => {
        const g = mkGame(env, 1, 8);
        const mq = new env.sandbox.MainQuestSystem(g);
        const quests = mq.generateQuestForLevel(1, 8, 5);
        const bossObj = quests.map(q => q.objectives.find(o => o.type === 'kill_boss')).find(Boolean);
        expect(bossObj && bossObj.targetBoss).toBe('草原之王');
    });

    it('武者 1 阶（两只 boss 都不可达）→ kill_boss 槽位降级为 kill_elite，任务数量不变', () => {
        const g = mkGame(env, 0, 1);
        const mq = new env.sandbox.MainQuestSystem(g);
        const quests = mq.generateQuestForLevel(0, 1, 5);
        const bossObj = quests.map(q => q.objectives.find(o => o.type === 'kill_boss')).find(Boolean);
        expect(bossObj).toBeUndefined();
        const eliteObj = quests.flatMap(q => q.objectives).find(o => o.type === 'kill' && o.subType === 'elite');
        expect(eliteObj && eliteObj.target).toBeGreaterThan(0);
    });

    it('终局 boss 槽位（stage10 最后一级）保留草原之王（到该格门槛必已过）', () => {
        const g = mkGame(env, 1, 10);
        const mq = new env.sandbox.MainQuestSystem(g);
        const cap = gameMetadata.realmConfig[1].stages[9].levelCap;
        const quests = mq.generateQuestForLevel(1, 10, cap);
        const bossObj = quests.map(q => q.objectives.find(o => o.type === 'kill_boss')).find(Boolean);
        expect(bossObj && bossObj.targetBoss).toBe('草原之王');
    });

    it('全境界×全阶段×全 boss 槽位：目标 boss 所在章节 reqStage 玩家当前都满足', () => {
        for (let realm = 0; realm < 6; realm++) {
            for (let stage = 1; stage <= 10; stage++) {
                const g = mkGame(env, realm, stage);
                const mq = new env.sandbox.MainQuestSystem(g);
                const cap = gameMetadata.realmConfig[realm].stages[stage - 1].levelCap;
                for (let lv = 1; lv <= cap; lv++) {
                    const quests = mq.generateQuestForLevel(realm, stage, lv);
                    for (const q of quests) {
                        for (const o of q.objectives) {
                            if (o.type !== 'kill_boss') continue;
                            const mapId = Object.keys(gameMetadata.mapEnemyMapping)
                                .find(m => gameMetadata.mapEnemyMapping[m].includes(o.targetBoss));
                            expect(mapId, o.targetBoss + ' 必须在某张图的怪池里').toBeTruthy();
                            const chapters = (gameMetadata.mapChapters && gameMetadata.mapChapters[mapId]) || [];
                            const chapter = chapters.find(c => ((c.zones && c.zones[2]) || []).includes(o.targetBoss));
                            const req = (chapter && chapter.reqStage) || gameMetadata.mapRealmRequirements[mapId] || { realm: 0, stage: 1 };
                            const ok = realm > req.realm || (realm === req.realm && stage >= (req.stage || 1));
                            expect(ok, `r${realm}s${stage} l${lv} ${q.name} -> ${o.targetBoss} 需要 r${req.realm}s${req.stage}`).toBe(true);
                        }
                    }
                }
            }
        }
    });

    it('既有契约升级：武者 7 阶只抽到冰霜巨人（龙王章节 r0s9 未达——旧图门槛过滤会误放它进来），9 阶起抽到龙王', () => {
        const g = mkGame(env, 0, 7);
        const mq = new env.sandbox.MainQuestSystem(g);
        expect(mq.generateBossName(0, 8, 10)).toBe('冰霜巨人');   // 龙王 r0s9 > 7 阶：新过滤更准，不再误放
        const g9 = mkGame(env, 0, 9);
        const mq9 = new env.sandbox.MainQuestSystem(g9);
        expect(mq9.generateBossName(0, 8, 10)).toBe('龙王');      // r0s9 已达：合法回归
    });
});

// ==================== 问题② ====================
describe('问题②：副本击杀与 kill_boss 计数口径', () => {
    let env, sandbox;
    beforeEach(() => {
        env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js', 'dungeon.js'] });
        env.sandbox.window = env.sandbox;
        env.sandbox.Audio = class { constructor(src) { this.src = src; } play() { return Promise.resolve(); } pause() {} };
        sandbox = env.sandbox;
    });

    it('源码契约：mainQuest 监听器兼容 enemy 对象/字符串（typeof === object 取 .name）', () => {
        expect(MAINQUEST_SRC).toMatch(/typeof enemy === 'object'/);
        expect(MAINQUEST_SRC).toMatch(/enemy\.name \|\| ''/);
    });

    it('源码契约：dungeon.js 单挑路径 onBattleVictory 的事件带 isBoss/isElite', () => {
        const m = DUNGEON_SRC.match(/onBattleVictory\(\) \{[\s\S]*?\n    \}/);
        expect(m).toBeTruthy();
        expect(m[0]).toMatch(/isBoss: (?:enemy\.isBoss \|\| false|Boolean\(enemy\.isBoss\))/);
        expect(m[0]).toMatch(/isElite:/);
    });

    it('行为：野外杀 BOSS → kill_boss 任务推进（enemy 是对象形状）', () => {
        const g = mkGame(env, 1, 8);
        g.updateUI = () => {};          // 任务完成发奖会调 updateUI（装备计算在测试壳里没有依赖）
        g.checkLevelUp = () => {};
        g.saveGameState = () => {};
        const mq = new env.sandbox.MainQuestSystem(g);
        mq.initLevelQuests(1, 8, 5);
        // 注册监听器（真实 registerEventListeners）
        sandbox.window = { eventManager: { on: vi.fn(), emit: vi.fn() } };
        mq.registerEventListeners();
        const handler = sandbox.window.eventManager.on.mock.calls.find(c => c[0] === 'battle:victory')[1];
        // 模拟 combatlogic 单敌路径的真实形状：enemy 是完整对象，isBoss/isElite 在 data 顶层
        handler({ data: { enemy: { name: 'BOSS草原之王', isBoss: true, isElite: false }, isBoss: true, isElite: false } });
        // 击杀匹配 → 任务立即完成并推进到下一任务（questData 里原任务已消费）
        const completed = g.persistentState.mainQuest.completedQuests;
        expect(completed.some(id => id.includes('r1_s8_l5')), '杀 BOSS 后 l5 任务应完成').toBe(true);
    });

    it('行为：enemy 是字符串（兼容旧形状）也能计数', () => {
        const g = mkGame(env, 1, 8);
        g.updateUI = () => {};
        g.checkLevelUp = () => {};
        g.saveGameState = () => {};
        const mq = new env.sandbox.MainQuestSystem(g);
        mq.initLevelQuests(1, 8, 5);
        sandbox.window = { eventManager: { on: vi.fn(), emit: vi.fn() } };
        mq.registerEventListeners();
        const handler = sandbox.window.eventManager.on.mock.calls.find(c => c[0] === 'battle:victory')[1];
        handler({ data: { enemy: 'BOSS草原之王', isBoss: true, isElite: false } });
        // 字符串形状同样匹配 → 任务完成
        const completed = g.persistentState.mainQuest.completedQuests;
        expect(completed.some(id => id.includes('r1_s8_l5')), '字符串形状 enemy 也应推进 kill_boss').toBe(true);
    });

    it('行为：单挑副本杀 BOSS → isBoss 字段 → kill_boss 任务推进', () => {
        const g = mkGame(env, 1, 8);
        g.updateUI = () => {};
        g.checkLevelUp = () => {};
        g.saveGameState = () => {};
        const mq = new env.sandbox.MainQuestSystem(g);
        mq.initLevelQuests(1, 8, 5);
        sandbox.window = { eventManager: { on: vi.fn(), emit: vi.fn() } };
        mq.registerEventListeners();
        const handler = sandbox.window.eventManager.on.mock.calls.find(c => c[0] === 'battle:victory')[1];
        // dungeon.js onBattleVictory 修后 payload
        handler({ data: { enemy: { name: 'BOSS草原之王', isBoss: true }, isBoss: true, isElite: false, dungeonId: 'spirit_stone_mine' } });
        // 副本击杀带 isBoss → 同样完成 kill_boss 任务（口径与野外一致）
        const completed = g.persistentState.mainQuest.completedQuests;
        expect(completed.some(id => id.includes('r1_s8_l5')), '副本杀 BOSS 应推进 kill_boss 任务').toBe(true);
    });
});
