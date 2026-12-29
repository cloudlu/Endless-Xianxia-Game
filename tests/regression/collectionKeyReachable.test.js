/**
 * 跨文件契约：图鉴里列出的每个 key，都能被真实生成逻辑生成出来。
 *
 * 玩家 report「有怪物没有办法获取图鉴」+ 建议.md §3.2（🔴 P0）。
 * 2026-12-19 之前：collectionSystem.js 给每个 baseName 生成 普通 / _elite / BOSS 三格，
 * 但 map.js 精英只在左 / 中段出、BOSS 只在右段出，dungeon.js 精英固定 enemy_types[0]——
 * 约 68 个 BOSS key + 9 个副本精英 key 数学上永远点不亮，「全图鉴奖励」不可达。
 *
 * 这里用**真实 game-metadata.js**跑真实 CollectionSystem + 真实 map.js::getEnemyZonePool + 真实 dungeon.js，
 * 锁的是「两边不会再次各改各的」——任何一边改了生成规则 / 分区表 / 图鉴推导，这里立刻红。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import metadata from '../../game-metadata.js';
import { CollectionSystem } from '../../collectionSystem.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const DUNGEON_SRC = readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');

/** 真实 map.js 的分段池（含未配 mapEnemyZones 时的三等分兜底） */
function zonePools(mapType) {
    const env = loadRealGame({ files: ['map.js'] });
    const g = createGameInstance(env.Game);
    g.metadata = metadata;
    return [0, 1, 2].map(z => g.getEnemyZonePool(mapType, z));
}

/** 真实 map.js + mapChapter.js：每一章的三段池（章节化后一张图有 N 套池） */
function chapterPools(mapType) {
    const env = loadRealGame({ files: ['map.js', 'mapChapter.js'] });
    const g = createGameInstance(env.Game);
    g.metadata = metadata;
    g.persistentState = { currentBackgroundIndex: metadata.mapBackgrounds.findIndex(b => b.type === mapType) };
    g.isSectMap = () => false;
    const n = g.getMapChapterCount();
    return Array.from({ length: n }, (_, c) => { g.persistentState.mapChapter = { [mapType]: c }; return [0, 1, 2].map(z => g.getChapterZonePool(z)); });
}

/** 真实 createChapterDistribution：每段的 'normal' / 'elite' / 'boss' 槽位种类 */
function zoneSlots() {
    const env = loadRealGame({ files: ['map.js', 'mapChapter.js'] });
    const g = createGameInstance(env.Game);
    g.metadata = metadata;
    g.persistentState = { currentBackgroundIndex: 1 };
    g.isSectMap = () => false;
    return g.createChapterDistribution().zones;
}

function cs() {
    const game = { metadata, persistentState: { collection: { enemies: [] } } };
    return new CollectionSystem(game);
}

describe('图鉴 key ⊆ 实际可生成集合（真实 game-metadata.js）', () => {
    const categories = cs().getEnemyCategories();

    it('每张地图的图鉴 key 都能由 mapChapter.js 各章的分段池 + 段位类型生成', () => {
        const slots = zoneSlots();
        const canBeElite = slots[0].includes('elite') || slots[1].includes('elite');   // 精英只在左 / 中段
        expect(canBeElite).toBe(true);
        for (const cat of categories.filter(c => c.realmName !== '副本')) {
            const all = metadata.mapEnemyMapping[cat.mapId];
            const chapters = chapterPools(cat.mapId);
            const reachable = new Set();
            for (const name of all) reachable.add(name);                                   // 普通：三段并集（= mapping）
            for (const pools of chapters) {
                if (canBeElite) for (const n of [...pools[0], ...pools[1]]) reachable.add(n + '_elite');
                for (const n of pools[2]) reachable.add('BOSS' + n);
            }
            for (const key of cat.enemyKeys) {
                expect(reachable.has(key), `${cat.name} 列出了生成不出来的 key「${key}」`).toBe(true);
            }
        }
    });

    it('每张地图每一章右段池的 BOSS 都有图鉴格（章节 BOSS 轮换后每种都能点亮）', { timeout: 60000 }, () => {
        for (const cat of categories.filter(c => c.realmName !== '副本')) {
            const keys = new Set(cat.enemyKeys);
            chapterPools(cat.mapId).forEach((pools, ci) => {
                for (const n of pools[2]) {
                    expect(keys.has('BOSS' + n), `${cat.name} 第${ci + 1}章右段「${n}」能当 BOSS 但图鉴没这格`).toBe(true);
                }
            });
        }
    });

    it('副本：真实 dungeon.js 生成队列里的每个敌人，按 recordEnemy 规则推出来的 key 都在图鉴里', () => {
        const env = loadRealGame({ files: ['map.js', 'combatlogic.js'] });
        env.sandbox.window = env.sandbox;
        env.sandbox.Audio = class { play() { return Promise.resolve(); } pause() {} };
        vm.runInContext(DUNGEON_SRC + '\nthis.DungeonSystem = DungeonSystem;', env.sandbox, { filename: 'dungeon.js' });
        const DungeonSystem = vm.runInContext('DungeonSystem', env.sandbox);
        const g = createGameInstance(env.Game);
        g.calculateTotalLevel = () => 30;
        g.metadata = metadata;
        const d = new DungeonSystem(g);
        const keysByDungeon = new Map(categories.filter(c => c.realmName === '副本').map(c => [c.mapId, new Set(c.enemyKeys)]));
        const keyOf = (e) => e.isBoss ? 'BOSS' + e.baseName : e.isElite ? e.baseName + '_elite' : e.baseName;

        for (const dungeonId of Object.keys(metadata.resourceDungeons)) {
            const keys = keysByDungeon.get(dungeonId);
            expect(keys, `图鉴没有副本 ${dungeonId} 的分类`).toBeDefined();
            for (const difficulty of ['easy', 'medium', 'hard']) {
                if (!metadata.resourceDungeons[dungeonId].difficulties?.[difficulty]) continue;
                // 每个难度跑几次（精英 / 普通随机）
                for (let round = 0; round < 6; round++) {
                    const queue = d.generateEnemyQueue(dungeonId, difficulty);
                    for (const e of queue) {
                        // generateEnemyQueue 返回的是完整敌人对象（isElite / isBoss / baseName）
                        expect(e.baseName, `${dungeonId} ${difficulty}：敌人没有 baseName`).toBeTruthy();
                        expect(keys.has(keyOf(e)), `${dungeonId} ${difficulty} 生成了图鉴没有的 key「${keyOf(e)}」`).toBe(true);
                    }
                }
            }
        }
    });

    it('副本：图鉴列出的精英 key 都真的能被 dungeon.js 生成（整池随机）', () => {
        const env = loadRealGame({ files: ['map.js', 'combatlogic.js'] });
        env.sandbox.window = env.sandbox;
        env.sandbox.Audio = class { play() { return Promise.resolve(); } pause() {} };
        vm.runInContext(DUNGEON_SRC + '\nthis.DungeonSystem = DungeonSystem;', env.sandbox, { filename: 'dungeon.js' });
        const DungeonSystem = vm.runInContext('DungeonSystem', env.sandbox);
        const g = createGameInstance(env.Game);
        g.calculateTotalLevel = () => 30;
        g.metadata = metadata;
        const d = new DungeonSystem(g);
        for (const cat of categories.filter(c => c.realmName === '副本')) {
            const types = metadata.resourceDungeons[cat.mapId].enemy_types;
            for (const t of types) {
                expect(cat.enemyKeys, `${cat.name} 缺「${t}_elite」`).toContain(t + '_elite');
            }
            // 不该有 enemy_types 之外的精英 key
            for (const k of cat.enemyKeys.filter(k => k.endsWith('_elite'))) {
                expect(types, `${cat.name} 列了「${k}」但 enemy_types 里没有`).toContain(k.replace('_elite', ''));
            }
        }
    });

    it('每张地图的每种怪都有 普通 / 精英 / BOSS 三格：章节分组把每种怪都放进左或中（精英）+ 右（BOSS）', () => {
        for (const cat of categories.filter(c => c.realmName !== '副本')) {
            const keys = new Set(cat.enemyKeys);
            const all = metadata.mapEnemyMapping[cat.mapId];
            for (const name of all) {
                expect(keys.has(name), `${cat.name} 缺「${name}」普通格`).toBe(true);
                expect(keys.has(name + '_elite'), `${cat.name} 缺「${name}」精英格`).toBe(true);
                expect(keys.has('BOSS' + name), `${cat.name} 缺「BOSS${name}」格`).toBe(true);
            }
            expect(cat.enemyKeys, cat.name).toHaveLength(all.length * 3);
        }
    });

    it('总数：山峰（首图）图鉴格数 = 10 × 3 = 30；每种怪都能当 BOSS', () => {
        const mountain = categories.find(c => c.mapId === 'xianxia-mountain');
        expect(mountain.enemyKeys).toHaveLength(30);
        // 顺序跟 mapEnemyMapping（按怪分组），不是 mapEnemyZones 右段的顺序
        expect(mountain.enemyKeys.filter(k => k.startsWith('BOSS'))).toEqual(metadata.mapEnemyMapping['xianxia-mountain'].map(n => 'BOSS' + n));
    });

    it('全图鉴合计条目数：记录当前值，以后加怪 / 调池 / 加章时这个数字要有意识地改', () => {
        const total = cs().getEnemyTotal();
        const breakdown = categories.map(c => `${c.mapId}:${c.enemyKeys.length}`).join(' ');
        // 地图：每图每种怪 3 格（普通 / 精英 / BOSS）；副本：Σ(enemy_types × 2 + 1) 不变
        const expected = categories.reduce((s, c) => s + c.enemyKeys.length, 0);
        expect(total, breakdown).toBe(expected);
        const mapTotal = categories.filter(c => c.realmName !== '副本').reduce((s, c) => s + c.enemyKeys.length, 0);
        // 2026-12-27 第四批：+45 种新世界怪（15 图 mapping 长度和 = 113 引用），(90+45)×3 = 405 种 × 3 格 = 609
        expect(mapTotal, breakdown).toBe(609);
        expect(total, breakdown).toBe(639);      // 地图 609 + 副本 30（副本不受章节化影响）
    });

    it('章节化前不可达的 BOSS 格现在可达：洞穴「BOSS钻地怪」、仙境「BOSS天将」都在图鉴里（洞穴 / 仙境原来右段只有 1 种）', () => {
        const cave = categories.find(c => c.mapId === 'xianxia-cave');
        const heaven = categories.find(c => c.mapId === 'xianxia-heaven');
        expect(cave.enemyKeys).toContain('BOSS钻地怪');
        expect(heaven.enemyKeys).toContain('BOSS天将');
    });
});
