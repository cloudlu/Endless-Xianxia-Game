// 第四批「新世界」剧情线测试（world-expansion-design.md §5）
// 东海线「龙宫遗诏」三幕 + 幽冥线「幽冥灯影」两幕：
//   - sideStories 注册（解锁门槛 = 境界 + 前幕完成）
//   - 每幕任务链（visit_map / kill species / kill_boss / dungeon）逐环引用 metadata 里真实存在的东西
//   - 剧情场景（side_donghai_* / side_jiuyou_*）写在 mainStoryScenes，页结构能被 story-engine 消费
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const SRC = readFileSync(new URL('../../story-data.js', import.meta.url), 'utf8');
const md = (await import('../../game-metadata.js')).default;
// story-data.js 是旧式全局挂载脚本（无 ESM export）——沙箱 eval 出对象
const sd = (() => {
    const window = {};
    eval(SRC);   // 挂 window.StoryData
    return window.StoryData;
})();

const byName = new Map(md.enemyTypes.map(e => [e.name, e]));
const DUNGEONS = new Set(Object.keys(md.dungeonConfig || md.dungeons || {}));

// §5.2 / §5.3 幕定义的镜像（story-data.js 的任务链照这份契约写；改设计先改这里）
const LINES = [
    {
        storyId: 'donghai_legacy', title: '龙宫遗诏', scenes: ['side_donghai_1', 'side_donghai_2', 'side_donghai_3'],
        acts: [
            { realmMin: 1, stageMin: 2, prev: null, chain: [{ visit: 'donghai-haiwu' }, { kill: '海雾妖', n: 15 }, { kill: '蟹将', n: 10 }, { boss: '雾隐龙君' }] },
            { realmMin: 3, stageMin: 5, prev: 1, chain: [{ visit: 'donghai-guixu' }, { kill: '渊鳞鲛', n: 15 }, { dungeon: 'herb_garden' }, { boss: '归墟噬魂兽' }] },
            { realmMin: 3, stageMin: 8, prev: 2, chain: [{ visit: 'donghai-mingbo' }, { kill: '幽荧水母', n: 20 }, { dungeon: 'exp_dungeon' }, { boss: '归墟之主' }] },
        ],
    },
    {
        storyId: 'jiuyou_lantern', title: '幽冥灯影', scenes: ['side_jiuyou_1', 'side_jiuyou_2'],
        acts: [
            { realmMin: 4, stageMin: 6, prev: null, chain: [{ visit: 'jiuyou-mingze' }, { kill: '冥泽雾魅', n: 15 }, { kill: '泥浆怪', n: 10 }] },
            { realmMin: 5, stageMin: 6, prev: 1, chain: [{ visit: 'jiuyou-lunhui' }, { kill: '轮回守望者', n: 1 }, { kill: '冥河魔蛟', n: 10 }, { boss: '九幽之主' }] },
        ],
    },
];

describe('新世界剧情线（第四批 §5：东海三幕 + 幽冥两幕）', () => {
    it('sideStories 注册了两条线，id/title/解锁门槛与 §5 契约一致', () => {
        for (const line of LINES) {
            const story = (sd.sideStories || []).find(s => s.id === line.storyId);
            expect(story, `sideStories 缺 ${line.storyId}`).toBeTruthy();
            expect(story.title).toBe(line.title);
            expect(story.unlock?.realmMin).toBe(line.acts[0].realmMin);
        }
    });

    it('每幕任务链逐环引用真实存在的东西：visit 的图在 mapRealmRequirements、kill 的怪在 enemyTypes、dungeon 在副本表、boss 在所在图怪池', () => {
        for (const line of LINES) {
            const story = sd.sideStories.find(s => s.id === line.storyId);
            const acts = story.acts || [];
            expect(acts.length, `${line.storyId} 幕数`).toBe(line.acts.length);
            acts.forEach((act, i) => {
                const spec = line.acts[i];
                expect(act.title, `${line.storyId}#${i + 1} 有标题`).toBeTruthy();
                expect(act.unlock?.realmMin, `${line.storyId}#${i + 1} realmMin`).toBe(spec.realmMin);
                expect(act.unlock?.stageMin ?? act.unlock?.stage, `${line.storyId}#${i + 1} stageMin`).toBe(spec.stageMin);
                expect(act.prevAct ?? act.prev ?? null, `${line.storyId}#${i + 1} prev`).toBe(spec.prev);
                const chain = act.chain || [];
                expect(chain.length, `${line.storyId}#${i + 1} 环数`).toBe(spec.chain.length);
                chain.forEach((step, j) => {
                    const where = `${line.storyId}#${i + 1}[${j}]`;
                    if (step.type === 'visit_map') {
                        expect(md.mapRealmRequirements[step.targetMap], `${where} 图 ${step.targetMap}`).toBeTruthy();
                    } else if (step.type === 'kill') {
                        expect(byName.has(step.species), `${where} 怪 ${step.species} 在 enemyTypes`).toBe(true);
                        expect(step.target, `${where} 数量`).toBe(spec.chain[j].n);
                    } else if (step.type === 'kill_boss') {
                        expect(step.targetBoss, `${where} boss 名`).toBeTruthy();
                    } else if (step.type === 'dungeon') {
                        expect(step.dungeonId, `${where} dungeonId`).toBe(spec.chain[j].dungeon);
                    } else {
                        throw new Error(`${where} 未知 step.type: ${step.type}`);
                    }
                });
            });
        }
    });

    it('boss 环的怪真的在对应图的怪池里（雾隐龙君/归墟噬魂兽/归墟之主/九幽之主）——任务别指向一张图里永远遇不到的怪', () => {
        const BOSS_HOME = {
            '雾隐龙君': ['donghai-haiwu'],
            '归墟噬魂兽': ['donghai-guixu'],
            '归墟之主': ['donghai-haiwu', 'donghai-shanhu', 'donghai-chenxing', 'donghai-luogong', 'donghai-guixu'],   // 世界内共享主岛怪（设计契约）
            '九幽之主': ['jiuyou-jiuyou'],
        };
        for (const [boss, homes] of Object.entries(BOSS_HOME)) {
            expect(byName.has(boss), `${boss} 在 enemyTypes`).toBe(true);
            const hit = homes.filter(mapId => (md.mapEnemyMapping[mapId] || []).includes(boss));
            expect(hit.length, `${boss} 至少在一个家图 (${homes.join(',')}) 的怪池里`).toBeGreaterThanOrEqual(1);
        }
    });

    it('dungeon 环的副本 id 真实存在（herb_garden = 灵草园；exp_dungeon = 悟道秘境——metadata.resourceDungeons 四副本表）', () => {
        const dungeonIds = new Set(Object.keys(md.resourceDungeons || {}));
        expect(dungeonIds.size, 'metadata 里有副本表').toBeGreaterThan(0);
        const used = ['herb_garden', 'exp_dungeon'];
        for (const d of used) {
            expect(dungeonIds.has(d), `副本 ${d} 在 metadata（可用: ${[...dungeonIds].join(',')}）`).toBe(true);
        }
    });

    it('11 个剧情场景在 mainStoryScenes：side_donghai_1..3 + side_jiuyou_1..2（每幕开卷页 + 战后收束页，页结构可被 story-engine 播放）', () => {
        const scenes = sd.mainStoryScenes || {};
        const expectIds = ['side_donghai_1', 'side_donghai_2', 'side_donghai_3', 'side_jiuyou_1', 'side_jiuyou_2'];
        for (const id of expectIds) {
            const sc = scenes[id];
            expect(sc, `场景 ${id} 存在`).toBeTruthy();
            expect(sc.title, `${id} 有 title`).toBeTruthy();
            expect(Array.isArray(sc.pages) && sc.pages.length >= 2, `${id} ≥2 页`).toBe(true);
            for (const p of sc.pages) {
                expect(typeof p.text === 'string' && p.text.length > 0, `${id} 页有 text`).toBe(true);
            }
        }
    });

    it('幕制外传行为：链环推进 → 幕完成发奖 → 下一幕解锁（MainQuestSystem.trackActProgress，同主线 objective 语义）', async () => {
        const { loadRealGame, createGameInstance } = await import('../utils/loadRealGame.js');
        const env = loadRealGame({ files: ['story-data.js', 'story-engine.js', 'mainQuest.js'] });
        const g = createGameInstance(env.Game);
        g.metadata = md;
        g.persistentState = {
            currentBackgroundIndex: 0, mapZone: 0,
            player: { realm: { currentRealm: 4, currentStage: 6, currentLevel: 1 }, waypoints: ['jiuyou-mingze'] },
            resources: { spiritStones: 0, breakthroughStones: 0 },
            mainStory: { viewedScenes: [], currentScene: null, loreEntries: [], sideActs: {} },
            mainQuest: { questData: {} }
        };
        g.addBattleLog = vi.fn();
        const mq = new env.sandbox.MainQuestSystem(g);
        const story = sd.sideStories.find(s => s.id === 'jiuyou_lantern');
        const st = mq._actState(story);
        expect(st.act).toBe(1);
        // 幕 1 链环：访冥泽外围（已在 waypoints → 模拟事件）→ 杀雾魅×15 → 杀泥浆怪×10
        mq.trackActProgress('map_visited', { mapType: 'jiuyou-mingze' });
        expect(st.chain[0].current).toBe(true);
        for (let i = 0; i < 15; i++) mq.trackActProgress('enemy_killed', { name: '冥泽雾魅', type: 'normal' });
        expect(st.chain[1].current).toBe(15);
        for (let i = 0; i < 9; i++) mq.trackActProgress('enemy_killed', { name: '精英·泥浆怪', type: 'elite' });
        expect(st.chain[2].current).toBe(9);          // 杀到 9/10 还没完成
        // 第 10 只 → 链环全满 → 幕完成：发奖 + 推进到幕 2（链环重置为幕 2 的 4 环）
        mq.trackActProgress('enemy_killed', { name: '精英·泥浆怪', type: 'elite' });
        expect(st.doneActs).toContain(1);
        expect(g.persistentState.resources.breakthroughStones).toBe(50);
        expect(st.act).toBe(2);
        expect(st.chain).toHaveLength(4);
        // 幕 2 境界没到（化神 6 阶）→ 锁；升到化神 6 阶 → 解锁
        expect(mq._isActUnlocked(story, 2)).toBe(false);
        g.persistentState.player.realm.currentRealm = 5;
        g.persistentState.player.realm.currentStage = 6;
        expect(mq._isActUnlocked(story, 2)).toBe(true);
        // 幕 2 链环：访轮回海 → 杀轮回守望者×1 → 杀冥河魔蛟×10 → 杀九幽之主（boss includes 匹配）
        mq.trackActProgress('map_visited', { mapType: 'jiuyou-lunhui' });
        mq.trackActProgress('enemy_killed', { name: '轮回守望者', type: 'elite', isBoss: false });
        expect(st.chain[1].current).toBe(1);          // kill 环满 = 计数达 target（不翻 true，布尔环才翻）
        for (let i = 0; i < 10; i++) mq.trackActProgress('enemy_killed', { name: '冥河魔蛟', type: 'normal' });
        mq.trackActProgress('enemy_killed', { name: '九幽之主', type: 'boss', isBoss: true });
        expect(st.doneActs).toContain(2);
        expect(g.persistentState.resources.breakthroughStones).toBe(170);
        expect(g.persistentState.resources.spiritStones).toBe(50000);
    });

    it('外传指路（2026-12-28 用户 report「看完剧情没下文不知道怎么进地图」）：开卷场景挂 onComplete，播完消费一次性回调', async () => {
        const { loadRealGame, createGameInstance } = await import('../utils/loadRealGame.js');
        const env = loadRealGame({ files: ['story-data.js', 'story-engine.js', 'mainQuest.js'] });
        const g = createGameInstance(env.Game);
        g.metadata = md;
        g.persistentState = {
            currentBackgroundIndex: 0, mapZone: 0,
            player: { realm: { currentRealm: 1, currentStage: 6, currentLevel: 1 }, waypoints: [] },
            resources: { spiritStones: 0, breakthroughStones: 0 },
            mainStory: { viewedScenes: [], currentScene: null, loreEntries: [], sideActs: {} },
            mainQuest: { questData: {} }
        };
        g.addBattleLog = vi.fn();
        const mq = new env.sandbox.MainQuestSystem(g);

        // 1) _playActStory 给开卷场景挂 onComplete（vm 沙盒里 window = sandbox，读 sandbox.StoryData 同一引用）
        const story = sd.sideStories.find(s => s.id === 'donghai_legacy');
        mq._playActStory(story);
        const scenes = env.sandbox.StoryData.mainStoryScenes;
        const scene = scenes['side_donghai_1'];
        expect(typeof scene.onComplete).toBe('function');

        // 2) 引擎翻到末页：消费回调（一次性）+ 固化 viewedScenes
        //    （先桩 showConfirmModal / travelToMap：引擎在回调里同步访问它们，晚了就被 try/catch 吞掉）
        const engine = new env.sandbox.StoryEngine(g);
        g.saveGameState = vi.fn();                            // 沙盒无 localStorage，桩掉落盘
        g.showConfirmModal = vi.fn().mockResolvedValue(true);
        g.travelToMap = vi.fn();
        g.persistentState.mainStory.currentScene = 'side_donghai_1';
        engine.currentSceneId = 'side_donghai_1';
        engine.storyPageIndex = scene.pages.length - 1;
        engine.showStoryOverlay = vi.fn();
        engine.closeStoryOverlay = vi.fn();
        engine.nextStoryPage();
        expect(typeof scene.onComplete).toBe('undefined');   // 取出即清
        expect(g.persistentState.mainStory.viewedScenes).toContain('side_donghai_1');

        // 3) 回调行为：确认框选「立即前往」→ travelToMap 到本幕 visit_map 目标
        await new Promise(r => setTimeout(r, 0));             // 回调是 async，冲一次宏任务等它结算
        expect(g.showConfirmModal).toHaveBeenCalled();
        expect(g.travelToMap).toHaveBeenCalledWith('donghai-haiwu', { fromSect: true });
    });
});
