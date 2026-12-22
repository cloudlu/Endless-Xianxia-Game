import { describe, it, expect, beforeAll, vi } from 'vitest';
import { SaveMigration } from '../../src/core/SaveMigration.js';

describe('SaveMigration.normalizePlayerInventory() - 背包结构统一', () => {
    it('对象形状 {items,consumables,waypoints} → 数组 + 独立字段', () => {
        const item = { id: 'a', type: 'weapon' };
        const player = {
            inventory: { items: [item], consumables: { fusion_stone: 2 }, waypoints: ['map-a'] }
        };

        const out = SaveMigration.normalizePlayerInventory(player);

        expect(out.inventory).toEqual([item]);
        expect(out.consumables).toEqual({ fusion_stone: 2 });
        expect(out.waypoints).toContain('map-a');
        expect(out.waypoints).toContain('xianxia-mountain');
    });

    it('数组形状 → 保留物品，补齐 consumables/waypoints', () => {
        const items = [{ id: 'a' }, { id: 'b' }];
        const player = { inventory: items };

        SaveMigration.normalizePlayerInventory(player);

        expect(player.inventory).toBe(items);
        expect(player.consumables).toEqual({});
        expect(player.waypoints).toEqual(['sect', 'xianxia-mountain']);   // 宗门（家）排最前 + 山峰兜底
    });

    it('inventory 缺失 → 初始化为空数组', () => {
        const player = {};
        SaveMigration.normalizePlayerInventory(player);
        expect(player.inventory).toEqual([]);
        expect(player.consumables).toEqual({});
        expect(player.waypoints).toEqual(['sect', 'xianxia-mountain']);   // 宗门（家）排最前 + 山峰兜底
    });

    it('幂等：重复迁移不改变结果、不丢失物品', () => {
        const item = { id: 'a' };
        const player = { inventory: { items: [item], consumables: { reforge_stone: 1 }, waypoints: ['x'] } };

        SaveMigration.normalizePlayerInventory(player);
        const first = JSON.parse(JSON.stringify(player));
        SaveMigration.normalizePlayerInventory(player);

        expect(player).toEqual(first);
        expect(player.inventory).toHaveLength(1);
        expect(player.consumables.reforge_stone).toBe(1);
    });

    it('数组形状 + 已存在的 player.consumables / player.waypoints 不会丢数据', () => {
        const player = {
            inventory: [{ id: 'a' }],
            consumables: { fusion_stone: 3 },
            waypoints: ['m1']
        };

        SaveMigration.normalizePlayerInventory(player);

        expect(player.consumables).toEqual({ fusion_stone: 3 });
        expect(player.waypoints).toEqual(['sect', 'm1', 'xianxia-mountain']);
    });

    it('老存档（已有山峰传送点、没有宗门）→ 幂等补宗门到最前，不重复', () => {
        const player = { inventory: [], waypoints: ['xianxia-mountain', 'xianxia-forest'] };
        SaveMigration.normalizePlayerInventory(player);
        expect(player.waypoints).toEqual(['sect', 'xianxia-mountain', 'xianxia-forest']);
        SaveMigration.normalizePlayerInventory(player);
        expect(player.waypoints).toEqual(['sect', 'xianxia-mountain', 'xianxia-forest']);
    });

    it('异常输入不抛错', () => {
        expect(() => SaveMigration.normalizePlayerInventory(null)).not.toThrow();
        expect(SaveMigration.normalizePlayerInventory(null)).toBe(null);
    });
});

describe('SaveMigration.migrateEnemyNames() - 怪物改名迁移', () => {
    it('图鉴 key：裸名 / BOSS前缀 / _elite 后缀 都映射到新名', () => {
        const ps = {
            collection: { enemies: ['湖龙王', 'BOSS湖龙王', '湖龙王_elite', '地下蠕虫', '火凤凰', '雪原狼'] },
            mainStory: null
        };
        SaveMigration.migrateEnemyNames(ps);
        expect(ps.collection.enemies).toEqual(['碧湖龙王', 'BOSS碧湖龙王', '碧湖龙王_elite', '钻地怪', '火凤凰', '雪原狼']);
    });

    it('"凤凰" 改名不会误伤 "火凤凰"（子串）', () => {
        expect(SaveMigration.migrateEnemyKey('火凤凰')).toBe('火凤凰');
        expect(SaveMigration.migrateEnemyKey('BOSS火凤凰')).toBe('BOSS火凤凰');
        expect(SaveMigration.migrateEnemyKey('火凤凰_elite')).toBe('火凤凰_elite');
        expect(SaveMigration.migrateEnemyKey('凤凰')).toBe('彩羽凰');
        expect(SaveMigration.migrateEnemyKey('BOSS凤凰')).toBe('BOSS彩羽凰');
    });

    it('剧情 key：viewedScenes / currentScene 里的 r4_boss_xxx 映射', () => {
        const ps = { mainStory: { viewedScenes: ['r4_boss_湖龙王', '4_chapter_start', 'r5_boss_地下蠕虫'], currentScene: 'r4_boss_湖龙王' } };
        SaveMigration.migrateEnemyNames(ps);
        expect(ps.mainStory.viewedScenes).toEqual(['r4_boss_碧湖龙王', '4_chapter_start', 'r5_boss_钻地怪']);
        expect(ps.mainStory.currentScene).toBe('r4_boss_碧湖龙王');
    });

    it('迁移后新旧 key 同时存在时去重；幂等（二次执行结果不变）', () => {
        const ps = { collection: { enemies: ['湖龙王', '碧湖龙王'] }, mainStory: { viewedScenes: ['r4_boss_湖龙王', 'r4_boss_碧湖龙王'] } };
        SaveMigration.migrateEnemyNames(ps);
        expect(ps.collection.enemies).toEqual(['碧湖龙王']);
        expect(ps.mainStory.viewedScenes).toEqual(['r4_boss_碧湖龙王']);
        const snap = JSON.stringify(ps);
        SaveMigration.migrateEnemyNames(ps);
        expect(JSON.stringify(ps)).toBe(snap);
    });

    it('异常输入不抛错', () => {
        expect(() => SaveMigration.migrateEnemyNames(null)).not.toThrow();
        expect(SaveMigration.migrateEnemyNames(null)).toBe(null);
        expect(() => SaveMigration.migrateEnemyNames({})).not.toThrow();
        expect(SaveMigration.migrateEnemyKey(undefined)).toBe(undefined);
    });
});

describe('SaveMigration.ensureMapState() - 当前地图索引迁移', () => {
    const MAPS = [{ type: 'a' }, { type: 'b' }, { type: 'c' }];
    const V2 = 2;   // mapIndexVersion：0 = 宗门 的下标方案

    it('存档缺少 currentBackgroundIndex（老账号）→ 补 0 + 打版本标记', () => {
        const ps = {};
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.currentBackgroundIndex).toBe(0);
        expect(ps.mapIndexVersion).toBe(V2);
    });

    it('已打标记的合法索引保持不变（新号 / 迁移过的老号）', () => {
        for (const i of [0, 1, 2]) {
            const ps = { currentBackgroundIndex: i, mapIndexVersion: V2 };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.currentBackgroundIndex).toBe(i);
        }
    });

    it('老存档下标整体 +1（宗门插到 mapBackgrounds[0]，山峰 0 → 1，其余顺延）', () => {
        for (const i of [0, 1]) {
            const ps = { currentBackgroundIndex: i };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.currentBackgroundIndex, `old=${i}`).toBe(i + 1);
            expect(ps.mapIndexVersion).toBe(V2);
        }
    });

    it('老存档下标 +1 后越界 → 钳到最后一张（不是回退 0）', () => {
        const ps = { currentBackgroundIndex: 2 };
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.currentBackgroundIndex).toBe(2);
        expect(ps.mapIndexVersion).toBe(V2);
    });

    it('迁移只执行一次：第二次加载不再 +1', () => {
        const ps = { currentBackgroundIndex: 0 };
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.currentBackgroundIndex).toBe(1);
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.currentBackgroundIndex).toBe(1);
    });

    it('越界 / 负数 / 非整数 / 非数字 → 回退 0（地图被删或存档损坏时不崩溃）', () => {
        for (const bad of [3, 99, -1, 1.5, NaN, '1', null, undefined]) {
            const ps = { currentBackgroundIndex: bad, mapIndexVersion: V2 };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.currentBackgroundIndex, `bad=${String(bad)}`).toBe(0);
        }
    });

    it('非法的旧档下标（+1 前就不合法）同样回退 0，不抛错', () => {
        for (const bad of [3, 99, -1, 1.5, NaN, '1', null]) {
            const ps = { currentBackgroundIndex: bad };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.currentBackgroundIndex, `bad=${String(bad)}`).toBe(0);
            expect(ps.mapIndexVersion).toBe(V2);
        }
    });

    it('幂等：二次执行结果不变', () => {
        const ps = { currentBackgroundIndex: 2, mapIndexVersion: V2 };
        SaveMigration.ensureMapState(ps, MAPS);
        const snap = JSON.stringify(ps);
        SaveMigration.ensureMapState(ps, MAPS);
        expect(JSON.stringify(ps)).toBe(snap);
    });

    it('异常输入不抛错', () => {
        expect(() => SaveMigration.ensureMapState(null, MAPS)).not.toThrow();
        expect(SaveMigration.ensureMapState(null, MAPS)).toBe(null);
        expect(SaveMigration.ensureMapState({}, undefined).currentBackgroundIndex).toBe(0);
    });

    it('mapZone（重新登录落在哪一段）：0/1/2 保持；越界 / 非整数 / 非数字 → 删除字段（登录回村口）', () => {
        for (const ok of [0, 1, 2]) {
            const ps = { currentBackgroundIndex: 0, mapIndexVersion: V2, mapZone: ok };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.mapZone).toBe(ok);
        }
        for (const bad of [3, 99, -1, 1.5, NaN, '1', null, {}]) {
            const ps = { currentBackgroundIndex: 0, mapIndexVersion: V2, mapZone: bad };
            SaveMigration.ensureMapState(ps, MAPS);
            expect('mapZone' in ps, `bad=${String(bad)}`).toBe(false);
        }
        // 老存档没有这个字段：不补（没有 = 村口），不凭空加字段
        const old = { currentBackgroundIndex: 1, mapIndexVersion: V2 };
        SaveMigration.ensureMapState(old, MAPS);
        expect('mapZone' in old).toBe(false);
    });

    it('mapZone 非法时不影响 currentBackgroundIndex 的校验，且幂等', () => {
        const ps = { currentBackgroundIndex: 2, mapIndexVersion: V2, mapZone: 7 };
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.currentBackgroundIndex).toBe(2);
        const snap = JSON.stringify(ps);
        SaveMigration.ensureMapState(ps, MAPS);
        expect(JSON.stringify(ps)).toBe(snap);
    });

    // 2026-12-19 章节化（mapChapter.js）：mapChapter = { [mapType]: 当前章 }（每张图各自记）；clearedChapters = { [mapType]: number[] } 各图已首通的章
    it('mapChapter（章节化）：合法 { 图: 非负整数 } 保持；非对象 / 数组 → {}；某图的值非法 → 删该图（= 第 1 章）；老存档缺字段 → {}', () => {
        const good = { currentBackgroundIndex: 0, mapIndexVersion: V2, mapChapter: { a: 0, b: 2, c: 5 } };
        SaveMigration.ensureMapState(good, MAPS);
        expect(good.mapChapter).toEqual({ a: 0, b: 2, c: 5 });
        for (const bad of [null, 'x', 5, [1, 2]]) {
            const ps = { currentBackgroundIndex: 0, mapIndexVersion: V2, mapChapter: bad };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.mapChapter, `bad=${String(bad)}`).toEqual({});
        }
        const dirty = { currentBackgroundIndex: 0, mapIndexVersion: V2, mapChapter: { a: 1, b: -1, c: 'x', d: 1.5, e: 0 } };
        SaveMigration.ensureMapState(dirty, MAPS);
        expect(dirty.mapChapter).toEqual({ a: 1, e: 0 });
        const old = { currentBackgroundIndex: 1, mapIndexVersion: V2 };
        SaveMigration.ensureMapState(old, MAPS);
        expect(old.mapChapter).toEqual({});
    });

    it('clearedChapters（章节首通）：合法对象保持；非对象 / 数组 / null → {}；每图的值不是非负整数数组 → 该图重置为 []', () => {
        const good = { currentBackgroundIndex: 0, mapIndexVersion: V2, clearedChapters: { a: [0, 2], b: [] } };
        SaveMigration.ensureMapState(good, MAPS);
        expect(good.clearedChapters).toEqual({ a: [0, 2], b: [] });
        for (const bad of [null, 'x', 5, [1, 2]]) {
            const ps = { currentBackgroundIndex: 0, mapIndexVersion: V2, clearedChapters: bad };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.clearedChapters, `bad=${String(bad)}`).toEqual({});
        }
        const dirty = { currentBackgroundIndex: 0, mapIndexVersion: V2, clearedChapters: { a: [0, -1, 'x', 1.5], b: 'nope', c: [3] } };
        SaveMigration.ensureMapState(dirty, MAPS);
        expect(dirty.clearedChapters).toEqual({ a: [0], b: [], c: [3] });
        const old = { currentBackgroundIndex: 1, mapIndexVersion: V2 };
        SaveMigration.ensureMapState(old, MAPS);
        expect(old.clearedChapters).toEqual({});
    });

    it('mapChapter / clearedChapters 幂等：二次执行结果不变', () => {
        const ps = { currentBackgroundIndex: 0, mapIndexVersion: V2, mapChapter: { a: 2 }, clearedChapters: { a: [0, 1] } };
        SaveMigration.ensureMapState(ps, MAPS);
        const snap = JSON.stringify(ps);
        SaveMigration.ensureMapState(ps, MAPS);
        expect(JSON.stringify(ps)).toBe(snap);
    });

    // 2026-12-20 地标 / 迷雾（mapChapter.js）：
    //   explored = { [mapType]: number[] }   每章「已探索到的最远 x 比例」0~1（小地图右侧遮雾）；单调递增，玩家往回走不缩
    //   visitedLandmarks = { [mapType]: number[][] }   每章已到访的地标下标
    it('explored（迷雾）：每图是 0~1 数组，非数字 / 越界钳位；非对象 → {}；缺字段 → {}；幂等', () => {
        const good = { currentBackgroundIndex: 0, mapIndexVersion: V2, explored: { a: [0.3, 1], b: [] } };
        SaveMigration.ensureMapState(good, MAPS);
        expect(good.explored).toStrictEqual({ a: [0.3, 1], b: [] });
        for (const bad of [null, 'x', 42, []]) {
            const ps = { currentBackgroundIndex: 0, mapIndexVersion: V2, explored: bad };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.explored, `bad=${String(bad)}`).toStrictEqual({});
        }
        const dirty = { currentBackgroundIndex: 0, mapIndexVersion: V2, explored: { a: [0.5, -1, 2, 'x', NaN, 1.5], b: 'nope' } };
        SaveMigration.ensureMapState(dirty, MAPS);
        expect(dirty.explored).toStrictEqual({ a: [0.5, 0, 1, 0, 0, 1], b: [] });
        const old = { currentBackgroundIndex: 0, mapIndexVersion: V2 };
        SaveMigration.ensureMapState(old, MAPS);
        expect(old.explored).toStrictEqual({});
        const snap = JSON.stringify(dirty);
        SaveMigration.ensureMapState(dirty, MAPS);
        expect(JSON.stringify(dirty)).toBe(snap);
    });

    it('visitedLandmarks（地标）：每图是「非负整数数组的数组」；嵌套里非整数 → 过滤；非对象 → {}；缺字段 → {}；幂等', () => {
        const good = { currentBackgroundIndex: 0, mapIndexVersion: V2, visitedLandmarks: { a: [[0], [], [1, 2]] } };
        SaveMigration.ensureMapState(good, MAPS);
        expect(good.visitedLandmarks).toStrictEqual({ a: [[0], [], [1, 2]] });
        for (const bad of [null, 'x', []]) {
            const ps = { currentBackgroundIndex: 0, mapIndexVersion: V2, visitedLandmarks: bad };
            SaveMigration.ensureMapState(ps, MAPS);
            expect(ps.visitedLandmarks, `bad=${String(bad)}`).toStrictEqual({});
        }
        const dirty = { currentBackgroundIndex: 0, mapIndexVersion: V2, visitedLandmarks: { a: [[0, -1, 'x', 1.5, 1], 'nope', null], b: 7 } };
        SaveMigration.ensureMapState(dirty, MAPS);
        expect(dirty.visitedLandmarks).toStrictEqual({ a: [[0, 1], [], []], b: [] });
        const old = { currentBackgroundIndex: 0, mapIndexVersion: V2 };
        SaveMigration.ensureMapState(old, MAPS);
        expect(old.visitedLandmarks).toStrictEqual({});
        const snap = JSON.stringify(dirty);
        SaveMigration.ensureMapState(dirty, MAPS);
        expect(JSON.stringify(dirty)).toBe(snap);
    });
});

describe('SaveMigration.sanitizeCollection() - 图鉴脏数据清理', () => {
    it('清掉非字符串条目（null / undefined / 数字 / 对象），进度计数不再虚高', () => {
        const ps = { collection: { enemies: ['雪原狼', null, '山精', undefined, 3, { a: 1 }, 'BOSS雪原狼'] } };
        SaveMigration.sanitizeCollection(ps);
        expect(ps.collection.enemies).toEqual(['雪原狼', '山精', 'BOSS雪原狼']);
    });

    it('清掉空串 / 纯空白条目', () => {
        const ps = { collection: { enemies: ['', '  ', '山妖'] } };
        SaveMigration.sanitizeCollection(ps);
        expect(ps.collection.enemies).toEqual(['山妖']);
    });

    it('去重（历史路径可能重复 push）', () => {
        const ps = { collection: { enemies: ['雪原狼', '雪原狼', '山精'] } };
        SaveMigration.sanitizeCollection(ps);
        expect(ps.collection.enemies).toEqual(['雪原狼', '山精']);
    });

    it('collection 缺失 / enemies 不是数组 / 异常输入：不抛错、不改形状', () => {
        expect(() => SaveMigration.sanitizeCollection(null)).not.toThrow();
        expect(SaveMigration.sanitizeCollection(null)).toBe(null);
        expect(() => SaveMigration.sanitizeCollection({})).not.toThrow();
        expect(SaveMigration.sanitizeCollection({})).toEqual({});
        const noArr = { collection: { enemies: 'oops' } };
        SaveMigration.sanitizeCollection(noArr);
        expect(noArr.collection.enemies).toBe('oops');
    });

    it('幂等：二次执行结果不变；已经是干净的存档不动', () => {
        const ps = { collection: { enemies: ['雪原狼', '山精_elite', 'BOSS山妖'] } };
        const snap = JSON.stringify(ps);
        SaveMigration.sanitizeCollection(ps);
        expect(JSON.stringify(ps)).toBe(snap);
    });
});

describe('SaveMigration.pruneTransientKeys() - 存档里的临时状态残留', () => {
    it('清掉早期版本写进存档的 battle / enemy / mapEnemyMapping（现在没有任何代码读它们）', () => {
        const ps = { player: { hp: 1 }, battle: { inBattle: false, battleLog: ['a'] }, enemy: { name: 'BOSS雪原狼' }, mapEnemyMapping: { a: [] }, currentBackgroundIndex: 0 };
        const out = SaveMigration.pruneTransientKeys(ps);
        expect(out).toBe(ps);
        expect(Object.keys(ps).sort()).toEqual(['currentBackgroundIndex', 'player']);
    });

    it('不碰同名但嵌套在 player 里的字段（player.enemy 之类不归这里管）', () => {
        const ps = { player: { enemy: 'x', battle: 1 } };
        SaveMigration.pruneTransientKeys(ps);
        expect(ps.player).toEqual({ enemy: 'x', battle: 1 });
    });

    it('已经是干净的存档不动；幂等；异常输入不抛错', () => {
        const ps = { player: {}, resources: {} };
        const snap = JSON.stringify(ps);
        SaveMigration.pruneTransientKeys(ps);
        SaveMigration.pruneTransientKeys(ps);
        expect(JSON.stringify(ps)).toBe(snap);
        expect(() => SaveMigration.pruneTransientKeys(null)).not.toThrow();
        expect(SaveMigration.pruneTransientKeys(null)).toBe(null);
        expect(() => SaveMigration.pruneTransientKeys('str')).not.toThrow();
    });
});

describe('SaveMigration.ensureMapProgress() - 2026-12-20 地图重排后主线任务兜底', () => {
    // 真实 metadata（ESM）
    let MD;
    beforeAll(async () => { MD = (await import('../../game-metadata.js')).default; });
    const mk = (realm, stage, questData, waypoints = []) => ({
        player: { realm: { currentRealm: realm, currentStage: stage, currentLevel: 1 }, waypoints },
        mainQuest: { currentRealm: realm, currentStage: stage, currentLevel: 1, currentLevelQuestIndex: 0, questData, completedQuests: [] }
    });
    const quest = (objectives, completed = false) => ({ objectives, completed });

    it('目标图现在进不去的未完成任务 → 删进度（旧森林 = 武者后期就能去，现在 = 金丹中期）', () => {
        const ps = mk(0, 7, {
            'r0_s7_l1_q1': quest([{ type: 'visit_map', targetMap: 'xianxia-forest', current: false }]),
            'r0_s6_l1_q1': quest([{ type: 'kill', subType: 'normal', target: 10, current: 10 }], true)
        });
        SaveMigration.ensureMapProgress(ps, MD);
        expect(ps.mainQuest.questData['r0_s7_l1_q1']).toBeUndefined();
        expect(ps.mainQuest.questData['r0_s6_l1_q1']).toBeDefined();            // 已完成的不碰
    });

    it('kill_boss 目标 Boss 所在图现在进不去 → 也删（旧化神钻地怪在洞穴，现在洞穴 = 元婴）', () => {
        const ps = mk(3, 5, { 'r3_s5_l5_q1': quest([{ type: 'kill_boss', targetBoss: '钻地怪', current: false }]) });
        SaveMigration.ensureMapProgress(ps, MD);
        expect(ps.mainQuest.questData['r3_s5_l5_q1']).toBeUndefined();
    });

    it('去过的图（有传送点）永远算能进：萌萌 T129 有森林传送点 → 森林任务保留', () => {
        const ps = mk(0, 7, { 'r0_s7_l1_q1': quest([{ type: 'visit_map', targetMap: 'xianxia-forest', current: false }]) }, ['sect', 'xianxia-forest']);
        SaveMigration.ensureMapProgress(ps, MD);
        expect(ps.mainQuest.questData['r0_s7_l1_q1']).toBeDefined();
    });

    it('能进的任务不动；当前境界够门槛（炼气初期看海滩）不动', () => {
        const ps = mk(1, 1, {
            'r1_s1_l1_q1': quest([{ type: 'visit_map', targetMap: 'xianxia-beach', current: false }]),
            'r1_s1_l1_q2': quest([{ type: 'kill_boss', targetBoss: '草原之王', current: false }])
        });
        const snap = JSON.stringify(ps.mainQuest.questData);
        SaveMigration.ensureMapProgress(ps, MD);
        expect(JSON.stringify(ps.mainQuest.questData)).toBe(snap);
    });

    it('幂等：跑两次结果一样；没 metadata / 没任务 / null 都不抛', () => {
        const ps = mk(0, 7, { 'r0_s7_l1_q1': quest([{ type: 'visit_map', targetMap: 'xianxia-forest', current: false }]) });
        SaveMigration.ensureMapProgress(ps, MD);
        const snap = JSON.stringify(ps.mainQuest);
        SaveMigration.ensureMapProgress(ps, MD);
        expect(JSON.stringify(ps.mainQuest)).toBe(snap);
        expect(() => SaveMigration.ensureMapProgress(null, MD)).not.toThrow();
        expect(() => SaveMigration.ensureMapProgress({ player: {} }, MD)).not.toThrow();
        expect(() => SaveMigration.ensureMapProgress(mk(0, 1, {}), undefined)).not.toThrow();
    });

    it('三个真实存档形状（武者初期/中期/后期 都在山峰或海滩做任务）→ 不动', () => {
        for (const [stage, bg] of [[1, 'xianxia-mountain'], [6, 'xianxia-mountain'], [8, 'xianxia-mountain']]) {
            const ps = mk(0, stage, {
                [`r0_s${stage}_l1_q1`]: quest([{ type: 'visit_map', targetMap: bg, current: true }], true),
                [`r0_s${stage}_l1_q2`]: quest([{ type: 'kill', subType: 'normal', target: 10, current: 3 }])
            });
            const snap = JSON.stringify(ps.mainQuest.questData);
            SaveMigration.ensureMapProgress(ps, MD);
            expect(JSON.stringify(ps.mainQuest.questData)).toBe(snap);
        }
    });
});

describe('SaveMigration.ensureMapState() · 2026-12-20 章节门槛 / 地图间传送阵字段', () => {
    const MAPS = [{ type: 'sect' }, { type: 'a' }, { type: 'b' }];

    it('bossKilledChapters：缺 → {}；脏值（重复 / 负数 / 非数组）→ 规范化；幂等', () => {
        const ps = { currentBackgroundIndex: 1 };
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.bossKilledChapters).toEqual({});
        ps.bossKilledChapters = { a: [0, 0, 1, -1, 'x', 2], b: 'nope', c: [3, 3] };
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.bossKilledChapters).toEqual({ a: [0, 1, 2], b: [], c: [3] });
        const snap = JSON.stringify(ps);
        SaveMigration.ensureMapState(ps, MAPS);
        expect(JSON.stringify(ps)).toBe(snap);
    });

    it('mapAtEnd：true 只在野外 + 右段时保留；宗门 / 非右段 / 非 true 值 → 删', () => {
        const ps = { currentBackgroundIndex: 1, mapZone: 2, mapAtEnd: true };
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.mapAtEnd).toBe(true);
        ps.currentBackgroundIndex = 0;                       // 宗门
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.mapAtEnd).toBeUndefined();
        ps.currentBackgroundIndex = 1; ps.mapAtEnd = true; ps.mapZone = 1;   // 中段：不在尽头
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.mapAtEnd).toBeUndefined();
        ps.mapAtEnd = 'yes'; ps.mapZone = 2;
        SaveMigration.ensureMapState(ps, MAPS);
        expect(ps.mapAtEnd).toBeUndefined();
    });
});
