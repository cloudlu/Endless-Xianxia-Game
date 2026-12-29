// 章节化测试：mapChapter.js 的纯逻辑（章节表读取 / 分布生成 / 切章 / 首通）
// 真实 metadata 的章节配置由本文件「mapChapters（真实 metadata）」describe 锁定
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createMockGame } from '../utils/TestHelper.js';

// 真实 EnemyScaling.js（map.js::createEnemy 的怪物标尺；浏览器里由 index.html 挂到 window）
const ENEMY_SCALING = (() => {
    const s = { window: {}, Math, Number, Object, Array };
    vm.createContext(s);
    vm.runInContext(readFileSync(new URL('../../src/combat/EnemyScaling.js', import.meta.url), 'utf8'), s, { filename: 'EnemyScaling.js' });
    return s.window.EnemyScaling;
})();

// 真实 CombatEngine.js（rollEnemyLevel / createEnemy 的随机源 CombatEngine.rand()；经典脚本挂 window.CombatEngine）
const COMBAT_ENGINE = (() => {
    const s = { window: {}, Math, Number, Object, Array };
    vm.createContext(s);
    vm.runInContext(readFileSync(new URL('../../src/combat/CombatEngine.js', import.meta.url), 'utf8'), s, { filename: 'CombatEngine.js' });
    return s.window.CombatEngine;
})();

// 在沙箱里跑一个浏览器全局脚本，返回 EndlessCultivationGame.prototype（方法都挂在上面）。
// 2026-12-29 map 拆分（TODO L116）：'map.js' 会连带载入 map-spawn/minimap/nav（布点 / 小地图 / 寻路碰撞在其上）。
function loadPrototype(file, extra = {}) {
    const sandbox = { console, Math, Date, performance, SIZES: { MAP_HALF_WIDTH: 117, PLAYER_BOUNDARY: 117 }, EndlessCultivationGame: function () {}, window: { EnemyScaling: ENEMY_SCALING, CombatEngine: COMBAT_ENGINE }, CombatEngine: COMBAT_ENGINE, ...extra };
    vm.createContext(sandbox);
    const files = file === 'map.js' ? ['map.js', 'map-spawn.js', 'map-minimap.js', 'map-nav.js'] : [file];
    for (const f of files) vm.runInContext(readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), sandbox, { filename: f });
    return sandbox.EndlessCultivationGame.prototype;
}

const TYPES = [
    { name: '狼', id: 'w1', baseHp: 10, baseAttack: 1, baseDefense: 1, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-wolf' },
    { name: '熊', id: 'w2', baseHp: 12, baseAttack: 2, baseDefense: 1, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-paw' },
    { name: '蛇', id: 'w3', baseHp: 14, baseAttack: 2, baseDefense: 2, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-worm' },
    { name: '雕', id: 'w4', baseHp: 20, baseAttack: 3, baseDefense: 2, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-dove' },
    { name: '虎', id: 'w5', baseHp: 22, baseAttack: 4, baseDefense: 2, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-cat' },
    { name: '石', id: 'w6', baseHp: 16, baseAttack: 2, baseDefense: 3, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-mountain' }
];
const ALL = TYPES.map(t => t.name);

function mkGame(P, mapP) {
    const g = createMockGame();
    g.metadata = {
        enemyTypes: TYPES,
        mapEnemyMapping: { 'm1': ALL },
        mapEnemyZones: { 'm1': [['狼', '熊'], ['蛇', '石'], ['雕', '虎']] },
        mapBackgrounds: [{ type: 'sect' }, { type: 'm1', name: '测试图' }],
        mapRealmRequirements: { 'm1': { realm: 0, name: '武者' }, 'm2': { realm: 1, name: '炼气' } },
        mapChapters: {
            'm1': [
                { name: '入口', zones: [['狼', '熊'], ['蛇', '石'], ['雕', '虎']] },
                { name: '深处', zones: [['蛇'], ['石', '狼'], ['虎']], levelOffset: 2, tint: 0xcfe8ff, tintAlpha: 0.2 },
                { name: '巢穴', zones: [['熊'], ['雕'], ['狼']], levelOffset: 4, tint: 0x330066, tintAlpha: 0.3 }
            ]
        }
    };
    g.persistentState = { currentBackgroundIndex: 1, mapChapter: {}, clearedChapters: {}, bossKilledChapters: {}, player: { level: 1, realm: { currentRealm: 0 } } };
    g.transientState = { sceneMonsters: [], battle: { inBattle: false } };
    g.mapScene = { PLAYER_BOUNDARY: 37, SKY_SIZE: 10, player: { position: { x: 10, y: 0, z: 0, clone() { return this; } } } };
    for (const n of Object.getOwnPropertyNames(mapP || {})) if (typeof mapP[n] === 'function' && n !== 'constructor') g[n] = mapP[n].bind(g);
    g.calculateTotalLevel = vi.fn(() => 1);
    g.calculateEnemyCombatPower = vi.fn(() => 1);
    g.calculatePlayerCombatPower = vi.fn(() => 1);
    g.updateMapBackground = vi.fn();
    g.renderMiniMap = vi.fn();
    g.addBattleLog = vi.fn();
    g.isSectMap = vi.fn(() => false);
    if (P) for (const n of Object.getOwnPropertyNames(P)) if (typeof P[n] === 'function' && n !== 'constructor') g[n] = P[n].bind(g);
    return g;
}

describe('mapChapter.js · 章节表读取', () => {
    const P = loadPrototype('mapChapter.js');
    let game;
    beforeEach(() => { game = mkGame(P); });

    it('配了 mapChapters 的地图：章节数 = 配置长度；第 1 章（下标 0）= 现有 mapEnemyZones', () => {
        expect(P.getMapChapterCount.call(game)).toBe(3);
        const c0 = P.getChapterConfig.call(game, 0);
        expect(c0.name).toBe('入口');
        expect(c0.zones).toEqual(game.metadata.mapEnemyZones.m1);
    });

    it('未配 mapChapters 的地图：退化为单章（名字取地图名），不崩', () => {
        game.metadata.mapChapters = {};
        expect(P.getMapChapterCount.call(game)).toBe(1);
        const c = P.getChapterConfig.call(game, 0);
        expect(c.zones).toEqual(game.metadata.mapEnemyZones.m1);
        expect(c.name).toBe('测试图');
    });

    it('章下标越界 → 钳位；非法类型 → 当 0', () => {
        expect(P.getChapterConfig.call(game, 99).name).toBe('巢穴');
        expect(P.getChapterConfig.call(game, -3).name).toBe('入口');
        expect(P.getChapterConfig.call(game, 'x').name).toBe('入口');
    });

    it('当前章节：读 persistentState.mapChapter[当前图]（缺字段 / 缺图 = 0）', () => {
        expect(P.getCurrentChapterIndex.call(game)).toBe(0);
        game.persistentState.mapChapter = { m1: 2, other: 1 };
        expect(P.getCurrentChapterIndex.call(game)).toBe(2);
        delete game.persistentState.mapChapter;
        expect(P.getCurrentChapterIndex.call(game)).toBe(0);
        game.persistentState.mapChapter = { other: 1 };   // 别的图的进度不影响本图
        expect(P.getCurrentChapterIndex.call(game)).toBe(0);
    });
});

describe('mapChapter.js · 章节内分布（每章都有普通 / 精英 / BOSS）', () => {
    const P = loadPrototype('mapChapter.js');
    const mapP = loadPrototype('map.js');
    let game;
    beforeEach(() => { game = mkGame(P, mapP); });

    it('每一章的分布都至少 1 普通 + 1 精英 + 1 BOSS，总数不变（24）', () => {
        for (let c = 0; c < 3; c++) {
            game.persistentState.mapChapter = { m1: c };
            const d = P.createChapterDistribution.call(game);
            const flat = d.zones.flat();
            expect(flat.length, `第${c + 1}章`).toBe(24);
            expect(flat.filter(t => t === 'normal').length, `第${c + 1}章 普通`).toBeGreaterThanOrEqual(1);
            expect(flat.filter(t => t === 'elite').length, `第${c + 1}章 精英`).toBeGreaterThanOrEqual(1);
            expect(flat.filter(t => t === 'boss').length, `第${c + 1}章 BOSS`).toBeGreaterThanOrEqual(1);
        }
    });

    it('BOSS 只在右段；精英只在左 / 中段（和现有规则一致）', () => {
        for (let c = 0; c < 3; c++) {
            game.persistentState.mapChapter = { m1: c };
            const d = P.createChapterDistribution.call(game);
            expect(d.zones[2]).toContain('boss');
            expect(d.zones[0].concat(d.zones[1])).not.toContain('boss');
            expect(d.zones[0].concat(d.zones[1])).toContain('elite');
        }
    });

    it('境界越高 BOSS / 精英越多（沿用 createEnemyDistribution 的配比）', () => {
        game.metadata.mapRealmRequirements.m1 = { realm: 5 };
        game.persistentState.mapChapter = { m1: 1 };
        const d5 = P.createChapterDistribution.call(game);
        game.metadata.mapRealmRequirements.m1 = { realm: 0 };
        const d0 = P.createChapterDistribution.call(game);
        expect(d5.boss).toBeGreaterThan(d0.boss);
        expect(d5.elite).toBeGreaterThan(d0.elite);
    });

    it('配比下限锁死：境界 0 → 2 BOSS / 6 精英（改公式要有意识地改这里）；境界配成负数 / 上限封顶时保底仍 ≥ 1 普通 / 精英 / BOSS', () => {
        game.metadata.mapRealmRequirements.m1 = { realm: 0 };
        const d0 = P.createChapterDistribution.call(game);
        expect(d0.boss).toBe(2);      // ceil(24 × 0.08)
        expect(d0.elite).toBe(6);     // ceil(24 × 0.25)
        // 负境界：配比算出 0，Math.max(1, …) 保底——没有保底这章就没有 BOSS / 精英
        game.metadata.mapRealmRequirements.m1 = { realm: -10 };
        const dn = P.createChapterDistribution.call(game);
        expect(dn.boss).toBe(1);
        expect(dn.elite).toBe(1);
        expect(dn.zones[2].filter(t => t === 'normal').length).toBe(7);
        // 超高境界：BOSS ≤ 右段 − 2、精英 ≤ 左中段 − 2，每段永远留普通位
        game.metadata.mapRealmRequirements.m1 = { realm: 99 };
        const d99 = P.createChapterDistribution.call(game);
        expect(d99.boss).toBe(6);
        expect(d99.elite).toBe(14);
        for (const z of d99.zones) expect(z.filter(t => t === 'normal').length).toBeGreaterThanOrEqual(1);
    });

    it('章节等级偏移（未配 level 的章）：真实 createEnemy 下，第 3 章（offset 4）的怪等级 − 第 1 章 = 4（同种子随机）', () => {
        // createEnemy 用 CombatEngine.rand() 决定 ±1 抖动：固定随机源，两章只差 levelOffset
        const CE = COMBAT_ENGINE;   // 沙箱内实例（loadPrototype 挂进沙箱的那个）
        const origRng = CE.rng;
        try {
            CE.rng = () => 0.5;
            game.calculateTotalLevel = vi.fn(() => 20);
            const levels = [0, 1, 2].map(c => {
                game.persistentState.mapChapter = { m1: c };
                P.generateChapterMonsters.call(game);
                return game.transientState.sceneMonsters[0].level;
            });
            expect(levels).toEqual([20, 22, 24]);
        } finally { CE.rng = origRng; }
    });

    it('2026-12-20 敌人等级固定区间 + 段带：配了 level: [lo, hi] 的章，[lo, hi] 切成三个重叠的段带（左 / 中 / 右），怪等级只在所在段的带内随机，不再跟玩家等级走', () => {
        game.metadata.mapChapters.m1[1].level = [40, 61];   // span 21 → 左 40-48 / 中 46-55 / 右 53-61（相邻段重叠 3 级）
        game.calculateTotalLevel = vi.fn(() => 200);   // 玩家远强于区间：不压
        const CE = COMBAT_ENGINE;
        const origRng = CE.rng;
        try {
            game.persistentState.mapChapter = { m1: 1 };
            expect([0, 1, 2].map(z => P.getZoneLevelBand.call(game, z))).toEqual([{ lo: 40, hi: 48 }, { lo: 46, hi: 55 }, { lo: 53, hi: 61 }]);
            // 真实节奏：山峰第 1 章 1-30 → 左 1-13 / 中 10-21 / 右 18-30——段间重叠、不是一下跳 10 级
            game.metadata.mapChapters.m1[1].level = [1, 30];
            expect([0, 1, 2].map(z => P.getZoneLevelBand.call(game, z))).toEqual([{ lo: 1, hi: 13 }, { lo: 10, hi: 21 }, { lo: 18, hi: 30 }]);
            // 单级区间 / 两级区间不崩
            game.metadata.mapChapters.m1[1].level = [5, 5];
            expect([0, 1, 2].map(z => P.getZoneLevelBand.call(game, z))).toEqual([{ lo: 5, hi: 5 }, { lo: 5, hi: 5 }, { lo: 5, hi: 5 }]);
            game.metadata.mapChapters.m1[1].level = [40, 61];
            CE.rng = () => 0;     // 段带下限
            P.generateChapterMonsters.call(game);
            const byZone = zone => game.transientState.sceneMonsters.filter(m => m.zone === zone && !m.isElite && !m.isBoss);
            expect(byZone(0).map(m => m.level)).toEqual(expect.arrayContaining([40]));
            expect(byZone(2).map(m => m.level)).toEqual(expect.arrayContaining([53]));
            CE.rng = () => 0.999; // 段带上限
            P.generateChapterMonsters.call(game);
            expect(byZone(0).map(m => m.level)).toEqual(expect.arrayContaining([48]));
            expect(byZone(2).map(m => m.level)).toEqual(expect.arrayContaining([61]));
            // 所有普通怪都落在自己段的带里；精英 = 带 + 2；BOSS = 本段上限 + 3
            for (const m of game.transientState.sceneMonsters) {
                const b = P.getZoneLevelBand.call(game, m.zone);
                if (m.isBoss) expect(m.level).toBe(b.hi + 3);
                else if (m.isElite) expect(m.level).toBe(b.hi + 2);    // rng 0.999 → 带上限 +2
                else { expect(m.level).toBeGreaterThanOrEqual(b.lo); expect(m.level).toBeLessThanOrEqual(b.hi); }
            }
        } finally { CE.rng = origRng; }
    });

    it('固定区间 · 等级压制软上限已删（2026-12-23 平衡 §8.2④）：误入高图不再压到玩家 + 5，段带等级照常——战力交给 normalizeByPower 自适应', () => {
        game.metadata.mapChapters.m1[1].level = [40, 61];
        const CE = COMBAT_ENGINE;
        const origRng = CE.rng;
        try {
            game.persistentState.mapChapter = { m1: 1 };
            CE.rng = () => 0.5;
            game.calculateTotalLevel = vi.fn(() => 45);    // 玩家 T=45 在本章推进：段带 40-61 内
            P.generateChapterMonsters.call(game);
            const normal = game.transientState.sceneMonsters.filter(m => !m.isElite && !m.isBoss);
            expect(normal.filter(m => m.zone === 0).map(m => m.level)).toEqual(expect.arrayContaining([44]));
            expect(normal.filter(m => m.zone === 2).map(m => m.level)).toEqual(expect.arrayContaining([57]));
            expect(game.transientState.sceneMonsters.some(m => m.level > 50)).toBe(true);   // 右段没被压平
            game.calculateTotalLevel = vi.fn(() => 30);    // 玩家 T=30 < 章下限 40（误入）→ 怪照常按章区间刷（40-61）
            P.generateChapterMonsters.call(game);
            // 软上限删除后：误入高图怪等级不再被压平，全图怪都在章区间内（打不打得动由 normalizeByPower 按战力自适应）
            for (const m of game.transientState.sceneMonsters) expect(m.level).toBeGreaterThanOrEqual(40);
            expect(game.transientState.sceneMonsters.every(m => m.level >= 1)).toBe(true);
        } finally { CE.rng = origRng; }
    });

    it('旧行为（没配 level）：玩家 ± 1 + levelOffset，精英 +1 / BOSS +2（原来精英和 BOSS 同级，右段顶点不明显）', () => {
        const CE = COMBAT_ENGINE;
        const origRng = CE.rng;
        try {
            CE.rng = () => 0.9;   // floor(0.9×3) = 2 → 玩家 +1
            game.calculateTotalLevel = vi.fn(() => 20);
            expect(P.rollEnemyLevel.call(game, { kind: 'normal' })).toBe(21);
            expect(P.rollEnemyLevel.call(game, { kind: 'elite' })).toBe(22);
            expect(P.rollEnemyLevel.call(game, { kind: 'boss' })).toBe(23);
            game.persistentState.mapChapter = { m1: 2 };   // levelOffset 4
            expect(P.rollEnemyLevel.call(game, { kind: 'normal' })).toBe(25);
            expect(P.getZoneLevelBand.call(game, 0)).toBe(null);   // 固定区间才有段带
        } finally { CE.rng = origRng; }
    });

    it('getEnemyLevelRange：配了 level → { lo, hi, fixed: true }；没配 → { lo: 玩家+offset−1, hi: 玩家+offset+1, fixed: false }；宗门 / 单章 → fixed false', () => {
        game.calculateTotalLevel = vi.fn(() => 20);
        game.metadata.mapChapters.m1[1].level = [40, 60];
        game.persistentState.mapChapter = { m1: 1 };
        expect(P.getEnemyLevelRange.call(game)).toEqual({ lo: 40, hi: 60, fixed: true });
        game.persistentState.mapChapter = { m1: 2 };
        expect(P.getEnemyLevelRange.call(game)).toEqual({ lo: 23, hi: 25, fixed: false });
        game.persistentState.mapChapter = { m1: 0 };
        expect(P.getEnemyLevelRange.call(game)).toEqual({ lo: 19, hi: 21, fixed: false });
        game.isSectMap = vi.fn(() => true);
        expect(P.getEnemyLevelRange.call(game)).toEqual({ lo: 19, hi: 21, fixed: false });
    });

    it('真实 metadata：主岛 10 张图全部配了 level 区间（扩章后 49 章，§6 表）；每图第 1 章下限 = 该图门槛的总等级；区间严格递增不重叠；最后一章封顶 2009（新世界是平行支线带，worldExpansion.test.js 另锁）', async () => {
        const md = (await import('../../game-metadata.js')).default;
        const caps = r => md.realmConfig[r].stages.map(s => s.levelCap);
        const totalAt = (r, s, lv = 1) => { let t = lv; for (let i = 0; i < r; i++) for (const c of caps(i)) t += c; for (let i = 0; i < s - 1; i++) t += caps(r)[i]; return t; };
        const isMain = k => k.startsWith('xianxia-');
        const gates = Object.entries(md.mapRealmRequirements).filter(([k]) => isMain(k)).map(([k, v]) => [k, totalAt(v.realm, v.stage)]).sort((a, b) => a[1] - b[1]);
        const MAXT = totalAt(5, 10, 65);
        const byMap = {};
        for (const [k, T] of gates) {
            const chapters = md.mapChapters[k];
            expect(chapters.length, k).toBeGreaterThanOrEqual(3);
            chapters.forEach((c, i) => {
                expect(Array.isArray(c.level), `${k}[${i}]`).toBe(true);
                expect(c.level, `${k}[${i}]`).toHaveLength(2);
                const [lo, hi] = c.level;
                expect(Number.isInteger(lo) && Number.isInteger(hi) && lo >= 1 && hi >= lo, `${k}[${i}] level=${c.level}`).toBe(true);
                if (i > 0) expect(lo, `${k}[${i}] 下限应紧接上一章上限`).toBe(chapters[i - 1].level[1] + 1);
            });
            expect(chapters[0].level[0], `${k} 第 1 章下限 = 门槛总等级`).toBe(T);
            byMap[k] = chapters;
        }
        // 跨图不重叠：按门槛顺序，下一张图的第 1 章下限 = 上一张图最后一章上限 + 1（最后一张封顶 MAXT − 1：化神大圆满 65 级留给满级前最后一步）
        for (let i = 1; i < gates.length; i++) {
            const prev = byMap[gates[i - 1][0]].at(-1).level[1];
            expect(byMap[gates[i][0]][0].level[0], `${gates[i][0]} 第 1 章应紧接 ${gates[i - 1][0]} 最后一章`).toBe(prev + 1);
        }
        // 2026-12-20 地图重排：仙境是终点（不再是火山）
        expect(byMap['xianxia-heaven'].at(-1).level[1]).toBe(MAXT - 1);
        expect(byMap['xianxia-mountain'][0].level).toEqual([1, 15]);   // 扩章后山峰 6 章（§6）
        expect(byMap['xianxia-beach'][0].level).toEqual([91, 110]);
        // 每图怪等级跨度都在 30–300 之间（扩章重切后允许小带；重排前火山 899 级 = 平原 30 级的 30 倍）——新世界图同规则
        for (const [k, chs] of Object.entries(md.mapChapters)) {
            if (!chs.length) continue;
            const span = chs.at(-1).level[1] - chs[0].level[0] + 1;
            if (k === 'xianxia-heaven') { expect(span).toBe(559); continue; }   // 终局含化神全程
            expect(span, `${k} 跨度 ${span}`).toBeGreaterThanOrEqual(30);
            expect(span, `${k} 跨度 ${span}`).toBeLessThanOrEqual(300);
        }
    });

    it('每章生成的怪只出该章三段池里的名字；右段的怪都是该章右段池的', () => {
        for (let c = 0; c < 3; c++) {
            const zones = game.metadata.mapChapters.m1[c].zones;
            game.persistentState.mapChapter = { m1: c };
            game.transientState.sceneMonsters = [];
            P.generateChapterMonsters.call(game);
            const byZone = [0, 1, 2].map(z => game.transientState.sceneMonsters.filter(m => m.zone === z));
            byZone.forEach((list, z) => {
                expect(list.length, `第${c + 1}章 段${z}`).toBe(8);
                list.forEach(m => expect(zones[z], `第${c + 1}章 段${z} ${m.baseName}`).toContain(m.baseName));
            });
            // 本章 BOSS 一定是本章右段池里的
            game.transientState.sceneMonsters.filter(m => m.isBoss).forEach(m => expect(zones[2]).toContain(m.baseName));
        }
    });
});

describe('mapChapter.js · generateChapterMonsters / switchChapter', () => {
    const P = loadPrototype('mapChapter.js');
    const mapP = loadPrototype('map.js');
    let game;
    beforeEach(() => { game = mkGame(P, mapP); });
    // 章节门槛：深入前先打死本章一只 BOSS（2026-12-20 用户建议）
    const killBoss = () => { P.onChapterBossKilled.call(game, { isBoss: true, chapter: game.getCurrentChapterIndex() }); };

    it('generateChapterMonsters：按当前章节重摆全图 24 只，全部带 uid / zone / chapter', () => {
        P.generateChapterMonsters.call(game);
        const list = game.transientState.sceneMonsters;
        expect(list).toHaveLength(24);
        expect(new Set(list.map(m => m.uid)).size).toBe(24);
        list.forEach(m => expect(m.chapter).toBe(0));
        expect(game.renderMiniMap).toHaveBeenCalled();
    });

    it('章节门槛：没打本章 BOSS → switchChapter(+1) false、状态不变、日志说明；打死 1 只 → 放行', () => {
        expect(P.isChapterBossKilled.call(game)).toBe(false);
        expect(P.getChapterGate.call(game)).toMatchObject({ ok: false, needBoss: true });
        const before = game.transientState.sceneMonsters;
        expect(P.switchChapter.call(game, 1)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({});
        expect(game.transientState.sceneMonsters).toBe(before);
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('先击败一只 BOSS'));
        // 打死一只本章 BOSS → 记达标 + 日志「路开了」
        expect(P.onChapterBossKilled.call(game, { isBoss: true, chapter: 0 })).toBe(true);
        expect(game.persistentState.bossKilledChapters).toEqual({ m1: [0] });
        expect(game.addBattleLog).toHaveBeenCalledWith('本章 BOSS 已除，通往「第 2 章 · 深处」的路开了！');
        expect(P.isChapterBossKilled.call(game)).toBe(true);
        expect(P.onChapterBossKilled.call(game, { isBoss: true, chapter: 0 })).toBe(false);   // 第二只不再记 / 不刷日志
        expect(P.switchChapter.call(game, 1)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 1 });
        // 第 2 章的 BOSS 没打：还是进不了第 3 章
        expect(P.switchChapter.call(game, 1)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({ m1: 1 });
    });

    it('门槛只认带本章标的 BOSS：任务强制刷的 BOSS 现在也打 chapter 标 → 算；没标 / 别章的 → 不算', () => {
        expect(P.onChapterBossKilled.call(game, { isBoss: true })).toBe(false);
        expect(P.onChapterBossKilled.call(game, { isBoss: true, chapter: 1 })).toBe(false);
        expect(P.onChapterBossKilled.call(game, { isBoss: true, chapter: '0' })).toBe(false);
        expect(game.persistentState.bossKilledChapters).toEqual({});
        expect(P.switchChapter.call(game, 1)).toBe(false);
        expect(P.onChapterBossKilled.call(game, { isBoss: true, chapter: 0, questBoss: true })).toBe(true);   // 任务 BOSS 也算
        expect(game.persistentState.bossKilledChapters).toEqual({ m1: [0] });
    });

    it('老存档兜底：已首通（clearedChapters）的章视为已达标，不用再打', () => {
        game.persistentState.clearedChapters = { m1: [0] };
        expect(P.isChapterBossKilled.call(game)).toBe(true);
        expect(P.getChapterGate.call(game)).toMatchObject({ ok: true, needBoss: false });
        expect(P.switchChapter.call(game, 1)).toBe(true);
    });

    // ===== 章节阶段闸 reqStage（2026-12-26 玩家 report「10 分钟通平原后被筑基闸挡住」的配套）=====
    // 设计：mapChapters 每章可配 reqStage: { realm, stage }——不满足时即使打了本章 BOSS 也深入不了下一章。
    // 目的：把「3 章一次通完」的内容摊回境界节奏（每 2~3 阶一章），给真空期一个可见的进度墙。
    // 存档兼容：老存档没有 reqStage 字段 → 闸不存在，行为与从前完全一致。
    it('章节阶段闸：下一章配 reqStage 境界/阶段不够 → switchChapter(+1) 拒绝并提示；够了 → 放行', () => {
        // 第 2 章要炼气 2 阶：当前武者 1 阶 → 打了 BOSS 也进不去
        game.metadata.mapChapters.m1[1].reqStage = { realm: 1, stage: 2 };
        killBoss();
        game.persistentState.player.realm = { currentRealm: 0, currentStage: 1 };
        expect(P.getChapterGate.call(game)).toMatchObject({ ok: false, needBoss: false, needStage: true });
        expect(P.getChapterGate.call(game).stageReq).toEqual({ realm: 1, stage: 2 });
        const before = game.transientState.sceneMonsters;
        expect(P.switchChapter.call(game, 1)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({});
        expect(game.transientState.sceneMonsters).toBe(before);
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('境界'));
        // 阶段够了 → 放行
        game.persistentState.player.realm = { currentRealm: 1, currentStage: 2 };
        expect(P.getChapterGate.call(game)).toMatchObject({ ok: true, needBoss: false, needStage: false });
        expect(P.switchChapter.call(game, 1)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 1 });
    });

    it('章节阶段闸不误伤：无 reqStage 的章照旧（老存档零迁移）；回退（−1）永不拦；已越过的章不受新闸影响', () => {
        // ① 第 2 章没配 reqStage → 老行为：打完 BOSS 直接过
        killBoss();
        expect(P.getChapterGate.call(game).needStage).toBe(false);
        expect(P.switchChapter.call(game, 1)).toBe(true);
        // ② 站在第 2 章，给第 3 章配高闸；回退 −1 不看下一章的闸
        game.metadata.mapChapters.m1[2].reqStage = { realm: 5, stage: 10 };
        game.persistentState.player.realm = { currentRealm: 0, currentStage: 1 };
        expect(P.switchChapter.call(game, -1)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 0 });
        // ③ 存档兼容：老玩家曾站在第 2 章（mapChapter 已是 1）但 clearedChapters 没有 —— 阶段闸只拦「新深入」，
        //    已在 Chapter ≥ reqStage 章的存档不受影响（getCurrentChapterIndex 原样返回）
        game.persistentState.mapChapter = { m1: 1 };
        expect(P.getCurrentChapterIndex.call(game)).toBe(1);
    });

    it('getChapterGate 输出人类可读的进度（面板/出口标用）：差 X 个大境界 Y 个阶段', () => {
        game.metadata.mapChapters.m1[1].reqStage = { realm: 1, stage: 2 };
        game.persistentState.player.realm = { currentRealm: 0, currentStage: 3 };
        const gate = P.getChapterGate.call(game);
        expect(gate.needStage).toBe(true);
        expect(gate.stageHint).toContain('炼气');
        expect(gate.stageHint).toContain('2');     // 目标阶段
        expect(gate.stageHint).toContain('3');     // 当前阶段
    });

    it('switchChapter(+1)：mapChapter[本图] + 1，怪重摆为第 2 章的池，等级偏移生效', () => {
        killBoss();
        expect(P.switchChapter.call(game, 1)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 1 });
        const names = new Set(game.transientState.sceneMonsters.map(m => m.baseName));
        expect(names.has('熊')).toBe(false);   // 第 2 章池里没有熊
        expect(game.transientState.sceneMonsters[0].chapter).toBe(1);
    });

    it('最后一章不能再往前（+1 → false，状态不变）', () => {
        game.persistentState.mapChapter = { m1: 2 };
        const before = game.transientState.sceneMonsters;
        expect(P.switchChapter.call(game, 1)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({ m1: 2 });
        expect(game.transientState.sceneMonsters).toBe(before);
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('最深处'));
    });

    it('第 1 章不能往回（−1 → false）', () => {
        expect(P.switchChapter.call(game, -1)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({});
    });

    it('switchChapter(−1)：回到前一章，怪重摆，mapChapter 减 1；玩家落在上一章右边界内侧（从哪来回哪去）', () => {
        game.persistentState.mapChapter = { m1: 2 };
        game.mapScene.PLAYER_BOUNDARY = 117;
        expect(P.switchChapter.call(game, -1)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 1 });
        expect(game.transientState.sceneMonsters.every(m => m.chapter === 1)).toBe(true);
        // 右边界 117 − 7 = 110：在 EXIT_MARGIN(4) 之外不会被 checkChapterEdge 立刻再触发；mapZone = 右段
        expect(game.mapScene.player.position.x).toBe(110);
        expect(game.persistentState.mapZone).toBe(2);
        // 再深入回第 3 章（第 2 章的 BOSS 已在更早打死 / 这里没打 → 先被拦）
        expect(P.switchChapter.call(game, 1)).toBe(false);
    });

    it('退回不需要门槛（往回永远可以），深入才要', () => {
        game.persistentState.mapChapter = { m1: 1 };
        expect(P.isChapterBossKilled.call(game)).toBe(false);
        expect(P.switchChapter.call(game, -1)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 0 });
    });

    it('宗门：switchChapter 永远 false', () => {
        game.isSectMap = vi.fn(() => true);
        expect(P.switchChapter.call(game, 1)).toBe(false);
    });

    it('深入后玩家回到本章左边界出生点（x = SPAWN_X），渲染体由 refreshSceneEnemies 重建', () => {
        killBoss();
        game.refreshSceneEnemies = vi.fn();
        game.mapScene.PLAYER_BOUNDARY = 117;
        P.switchChapter.call(game, 1);
        expect(game.mapScene.player.position.x).toBe(-108);
        expect(game.mapScene.player.position.z).toBe(0);
        expect(game.persistentState.mapZone).toBe(0);
        expect(game.refreshSceneEnemies).toHaveBeenCalledTimes(1);
    });

    it('自动寻怪：canAutoHuntAdvanceChapter = 有下一章 且 本章 BOSS 已除；宗门 / 最后一章 / 没打 BOSS 为 false', () => {
        expect(P.canAutoHuntAdvanceChapter.call(game)).toBe(false);       // 第 1 章没打 BOSS
        killBoss();
        expect(P.canAutoHuntAdvanceChapter.call(game)).toBe(true);        // 第 1 / 3 章
        game.persistentState.mapChapter = { m1: 1 };
        expect(P.canAutoHuntAdvanceChapter.call(game)).toBe(false);       // 第 2 章没打 BOSS
        killBoss();
        expect(P.canAutoHuntAdvanceChapter.call(game)).toBe(true);
        game.persistentState.mapChapter = { m1: 2 };
        expect(P.canAutoHuntAdvanceChapter.call(game)).toBe(false);       // 最后一章
        game.persistentState.mapChapter = { m1: 0 };
        game.isSectMap = vi.fn(() => true);
        expect(P.canAutoHuntAdvanceChapter.call(game)).toBe(false);
    });

    it('advanceAutoHuntChapter：走到右边界；走路期间不重复发起；战斗 / 最后一章 / 没打 BOSS 返回 false', () => {
        game.movePlayerTo = vi.fn();
        game.mapScene.PLAYER_BOUNDARY = 117;
        game.mapScene.GROUND_Y = 0;
        expect(P.advanceAutoHuntChapter.call(game)).toBe(false);          // BOSS 没打：不自动深入
        killBoss();
        expect(P.advanceAutoHuntChapter.call(game)).toBe(true);
        expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
        const target = game.movePlayerTo.mock.calls[0][0];
        expect(target.x).toBe(117);
        expect(game._autoAdvanceWalking).toBe(true);
        // 下一个 tick 仍在走：不重新调 movePlayerTo（不会覆盖手动移动）
        expect(P.advanceAutoHuntChapter.call(game)).toBe(true);
        expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
        // 战斗中不推进
        game._autoAdvanceWalking = false;
        game.transientState.battle.inBattle = true;
        expect(P.advanceAutoHuntChapter.call(game)).toBe(false);
        expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
        // 最后一章不推进
        game.transientState.battle.inBattle = false;
        game.persistentState.mapChapter = { m1: 2 };
        expect(P.advanceAutoHuntChapter.call(game)).toBe(false);
        expect(game.movePlayerTo).toHaveBeenCalledTimes(1);
    });
});

describe('mapChapter.js · 首通（clearedChapters）', () => {
    const P = loadPrototype('mapChapter.js');
    let game;
    beforeEach(() => { game = mkGame(P); });

    // 奖励走项目惯例（collectionSystem / dailyQuest 同款）：player.exp += …; resources.spiritStones += …; checkLevelUp()
    // ——2026-12-19 实机前发现：第一版写的是 this.addExp()，游戏里根本没这个方法（单测 mock 了它，掩盖了问题）
    it('第一次走到右边界：记为首通，发经验 + 灵石到真实字段并 checkLevelUp；第二次不再发', () => {
        game.persistentState.player.exp = 100;
        game.persistentState.resources = { spiritStones: 10 };
        game.checkLevelUp = vi.fn();
        game.persistentState.player.realm.currentRealm = 1;
        expect(P.onChapterExitReached.call(game)).toBe(true);
        expect(game.persistentState.clearedChapters.m1).toEqual([0]);
        // 经验 = 300 × (1 + 0 × 0.5) × (1 + 1) = 600；灵石 = 60 × 2 = 120
        expect(game.persistentState.player.exp).toBe(700);
        expect(game.persistentState.resources.spiritStones).toBe(130);
        expect(game.checkLevelUp).toHaveBeenCalledTimes(1);
        // 再触发：不再发
        expect(P.onChapterExitReached.call(game)).toBe(false);
        expect(game.persistentState.player.exp).toBe(700);
        expect(game.persistentState.resources.spiritStones).toBe(130);
        expect(game.checkLevelUp).toHaveBeenCalledTimes(1);
    });

    it('首通奖励随章递增（第 3 章 > 第 1 章）', () => {
        game.persistentState.player.exp = 0;
        game.persistentState.resources = {};
        game.checkLevelUp = vi.fn();
        P.onChapterExitReached.call(game);
        const e0 = game.persistentState.player.exp, s0 = game.persistentState.resources.spiritStones;
        expect(e0).toBe(300); expect(s0).toBe(60);   // 境界 0
        game.persistentState.mapChapter = { m1: 2 };
        P.onChapterExitReached.call(game);
        const e2 = game.persistentState.player.exp - e0, s2 = game.persistentState.resources.spiritStones - s0;
        expect(e2).toBe(600);   // 300 × (1 + 2 × 0.5)
        expect(s2).toBe(120);
    });

    it('旧存档没有 clearedChapters / resources 字段：当空对象，不崩', () => {
        delete game.persistentState.clearedChapters;
        delete game.persistentState.resources;
        game.checkLevelUp = () => {};
        expect(P.onChapterExitReached.call(game)).toBe(true);
        expect(game.persistentState.clearedChapters.m1).toEqual([0]);
        expect(game.persistentState.resources.spiritStones).toBe(60);
    });
});

describe('mapChapter.js · checkChapterEdge（走到边界 → 切章）', () => {
    const P = loadPrototype('mapChapter.js');
    const mapP = loadPrototype('map.js');
    let game;
    beforeEach(() => {
        game = mkGame(P, mapP);
        game.mapScene.PLAYER_BOUNDARY = 117;
        game.refreshSceneEnemies = vi.fn();
        game.persistentState.player.exp = 0;
        game.persistentState.resources = { spiritStones: 0 };
        game.checkLevelUp = vi.fn();
    });

    const killBoss = () => { P.onChapterBossKilled.call(game, { isBoss: true, chapter: game.getCurrentChapterIndex() }); };

    it('走到右边界（x ≥ 113）但本章 BOSS 没打 → false、不切章、不发首通奖励、日志提示先打 BOSS', () => {
        expect(P.checkChapterEdge.call(game, 113)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({});
        expect(game.persistentState.clearedChapters.m1).toBeUndefined();
        expect(game.persistentState.player.exp).toBe(0);
        expect(game.refreshSceneEnemies).not.toHaveBeenCalled();
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('先击败右段的一只 BOSS'));
    });

    it('走到右边界且 BOSS 已除：首通 + 深入下一章；玩家落在新章村口', () => {
        killBoss();
        expect(P.checkChapterEdge.call(game, 113)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 1 });
        expect(game.persistentState.clearedChapters.m1).toEqual([0]);
        expect(game.persistentState.player.exp).toBe(300);
        expect(game.mapScene.player.position.x).toBe(-108);
        expect(game.mapScene.chapterFx.index).toBe(1);
    });

    it('走到左边界（x ≤ −113）且不在第 1 章 → 退回上一章（落在右边界内侧）；第 1 章 → false 不动', () => {
        expect(P.checkChapterEdge.call(game, -113)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({});
        game._chapterEdgeAt = 0;
        game.persistentState.mapChapter = { m1: 1 };
        expect(P.checkChapterEdge.call(game, -113)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 0 });
        expect(game.persistentState.mapZone).toBe(2);
        expect(game.mapScene.player.position.x).toBe(110);
    });

    it('冷却：刚切完章立刻再调 → false（不重复触发、不刷屏）', () => {
        killBoss();
        expect(P.checkChapterEdge.call(game, 117)).toBe(true);
        expect(P.checkChapterEdge.call(game, 117)).toBe(false);
        expect(game.persistentState.mapChapter).toEqual({ m1: 1 });
    });

    it('冷却也盖住「BOSS 没打」提示：站在线上不会每帧刷屏', () => {
        expect(P.checkChapterEdge.call(game, 117)).toBe(false);
        expect(P.checkChapterEdge.call(game, 117)).toBe(false);
        expect(game.addBattleLog.mock.calls.filter(c => /先击败右段/.test(c[0]))).toHaveLength(1);
    });

    it('没走到边界（中间）→ false；宗门 / 单章图 / 战斗中 → false', () => {
        expect(P.checkChapterEdge.call(game, 50)).toBe(false);
        game.metadata.mapChapters = {};
        expect(P.checkChapterEdge.call(game, 117)).toBe(false);
        game.metadata.mapChapters = { m1: [{ name: 'a' }, { name: 'b' }] };
        game.transientState.battle.inBattle = true;
        expect(P.checkChapterEdge.call(game, 117)).toBe(false);
        game.transientState.battle.inBattle = false;
        game.isSectMap = vi.fn(() => true);
        expect(P.checkChapterEdge.call(game, 117)).toBe(false);
        expect(game.persistentState.player.exp).toBe(0);
        expect(game.checkLevelUp).not.toHaveBeenCalled();
    });

    it('最后一章右边界：首通照记（如果没记过），但不切章、不动位置', () => {
        game.persistentState.mapChapter = { m1: 2 };
        expect(P.checkChapterEdge.call(game, 117)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ m1: 2 });
        expect(game.persistentState.clearedChapters.m1).toEqual([2]);
        expect(game.persistentState.player.exp).toBe(600);
        expect(game.refreshSceneEnemies).not.toHaveBeenCalled();
        expect(game.addBattleLog).toHaveBeenCalledWith('已到本图最深处，前方再无去路。');
    });

    it('别的图的章节进度不受影响：切章只写本图的 key', () => {
        killBoss();
        game.persistentState.mapChapter = { other: 2 };
        expect(P.checkChapterEdge.call(game, 117)).toBe(true);
        expect(game.persistentState.mapChapter).toEqual({ other: 2, m1: 1 });
    });
});

// 2026-12-20 地标 / 迷雾（建议.md §5 的另一半）：章节内按 x 放地标给「走过去」一个目标；小地图未走过的区域遮雾、走近揭开。
// 逻辑全在 mapChapter.js（不碰 PIXI / DOM），表现 qchapter.js（悬浮标）/ map.js::renderMiniMap（雾 + 地标点）
describe('mapChapter.js · 地标 landmarks', () => {
    const P = loadPrototype('mapChapter.js');
    const mapP = loadPrototype('map.js');   // _mapBoundary / _placeZoneMonsters 在 map.js
    let game;
    beforeEach(() => {
        game = mkGame(P, mapP);
        game.metadata.mapChapters.m1[0].landmarks = [
            { x: 0.3, name: '断桥', icon: 'fa-archway', desc: '桥断了，下面是冰河。' },
            { x: 0.75, name: '石碑', icon: 'fa-monument', desc: '石碑上刻着「寒极山门」四字。' }
        ];
    });

    it('getChapterLandmarks()：解析当前章配置 → 绝对世界 x（x 0~1 → −B ~ +B）+ 相对 x + 已到访；没配 → []；宗门 → []', () => {
        const list = P.getChapterLandmarks.call(game);
        expect(list).toHaveLength(2);
        expect(list[0]).toMatchObject({ name: '断桥', icon: 'fa-archway', desc: '桥断了，下面是冰河。', rx: 0.3, wx: -37 + 0.3 * 74, index: 0, visited: false });
        expect(list[1].wx).toBeCloseTo(-37 + 0.75 * 74);
        game.persistentState.mapChapter = { m1: 1 };   // 第 2 章没配地标
        expect(P.getChapterLandmarks.call(game)).toEqual([]);
        game.isSectMap = vi.fn(() => true);
        expect(P.getChapterLandmarks.call(game)).toEqual([]);
    });

    it('landmarks 配置容错：x 非法（<0 / >1 / 非数）→ 钳位；name 缺 → 不收；数组非数组 → []', () => {
        game.metadata.mapChapters.m1[0].landmarks = [
            { x: -0.5, name: 'A' }, { x: 2, name: 'B' }, { x: 'x', name: 'C' }, { x: 0.5 }, null, { x: 0.6, name: 'D', icon: 'fa-tree', desc: '' }
        ];
        const list = P.getChapterLandmarks.call(game);
        expect(list.map(l => l.name)).toEqual(['A', 'B', 'C', 'D']);
        expect(list[0].rx).toBe(0); expect(list[1].rx).toBe(1); expect(list[2].rx).toBe(0.5);
        expect(list[3]).toMatchObject({ icon: 'fa-tree', desc: '' });
        game.metadata.mapChapters.m1[0].landmarks = 'nope';
        expect(P.getChapterLandmarks.call(game)).toEqual([]);
    });

    it('checkLandmarkProximity(playerX)：走到 ±LANDMARK_REACH 内 → 第一次触发：记 visitedLandmarks[图][章] + 日志 desc + 返回地标；再来不重复', () => {
        const wx = -37 + 0.3 * 74;   // 断桥 ≈ −14.8
        expect(P.checkLandmarkProximity.call(game, wx + 20)).toBeNull();   // 远：不触发
        expect(game.addBattleLog).not.toHaveBeenCalled();
        const hit = P.checkLandmarkProximity.call(game, wx + 4);
        expect(hit && hit.name).toBe('断桥');
        expect(game.persistentState.visitedLandmarks).toEqual({ m1: [[0]] });
        expect(game.addBattleLog).toHaveBeenCalledTimes(1);
        expect(game.addBattleLog.mock.calls[0][0]).toContain('断桥');
        expect(game.addBattleLog.mock.calls[0][0]).toContain('冰河');
        // 已到访：再走近不触发、不重复记
        expect(P.checkLandmarkProximity.call(game, wx)).toBeNull();
        expect(game.addBattleLog).toHaveBeenCalledTimes(1);
        expect(P.getChapterLandmarks.call(game)[0].visited).toBe(true);
    });

    it('到访记录按章隔离、按图隔离；老存档没有 visitedLandmarks 字段 → 现场建', () => {
        const wx = -37 + 0.3 * 74;
        P.checkLandmarkProximity.call(game, wx);
        expect(game.persistentState.visitedLandmarks.m1).toEqual([[0]]);
        game.persistentState.mapChapter = { m1: 2 };
        game.metadata.mapChapters.m1[2].landmarks = [{ x: 0.3, name: '巢穴石', desc: '爪痕遍布。' }];
        expect(P.checkLandmarkProximity.call(game, wx) && game.persistentState.visitedLandmarks.m1[2]).toEqual([0]);
        expect(game.persistentState.visitedLandmarks.m1[0]).toEqual([0]);   // 第 1 章的不受影响
        game.persistentState.visitedLandmarks = undefined;
        expect(P.getChapterLandmarks.call(game)[0].visited).toBe(false);
        expect(P.checkLandmarkProximity.call(game, wx).name).toBe('巢穴石');
    });

    it('战斗中 / 非数字 x → 不触发', () => {
        game.transientState.battle.inBattle = true;
        expect(P.checkLandmarkProximity.call(game, -37 + 0.3 * 74)).toBeNull();
        game.transientState.battle.inBattle = false;
        expect(P.checkLandmarkProximity.call(game, NaN)).toBeNull();
        expect(P.checkLandmarkProximity.call(game, 'x')).toBeNull();
    });
});

describe('mapChapter.js · 迷雾 explored', () => {
    const P = loadPrototype('mapChapter.js');
    const mapP = loadPrototype('map.js');
    let game;
    beforeEach(() => { game = mkGame(P, mapP); });

    it('getExploredRatio()：当前图当前章的已探索比例；老存档没字段 / 没这章 → 0（整条雾）', () => {
        expect(P.getExploredRatio.call(game)).toBe(0);
        game.persistentState.explored = { m1: [0.4] };
        expect(P.getExploredRatio.call(game)).toBe(0.4);
        game.persistentState.mapChapter = { m1: 1 };
        expect(P.getExploredRatio.call(game)).toBe(0);
        game.isSectMap = vi.fn(() => true);
        expect(P.getExploredRatio.call(game)).toBe(1);   // 宗门 / 单章图不遮雾
    });

    it('updateExploration(playerX)：把当前 x 换成比例（0~1）取 max 写入——只往右涨，往回走不缩；重载保持', () => {
        const B = 37;
        P.updateExploration.call(game, -B + 0.25 * 2 * B);   // 25%
        expect(game.persistentState.explored).toEqual({ m1: [0.25] });
        P.updateExploration.call(game, B);                      // 100%
        expect(game.persistentState.explored.m1[0]).toBeCloseTo(1);
        P.updateExploration.call(game, -B + 0.1 * 2 * B);      // 回到 10%：不缩
        expect(game.persistentState.explored.m1[0]).toBeCloseTo(1);
        // 第 2 章独立
        game.persistentState.mapChapter = { m1: 1 };
        P.updateExploration.call(game, 0);
        expect(game.persistentState.explored.m1[1]).toBeCloseTo(0.5);
        expect(game.persistentState.explored.m1[0]).toBeCloseTo(1);
    });

    it('updateExploration：越界 x 钳位到 0~1；非数字 → 不动；每章最低 0.03（出生点不算 0）', () => {
        P.updateExploration.call(game, 999);
        expect(game.persistentState.explored.m1[0]).toBe(1);
        game.persistentState.explored = {};
        P.updateExploration.call(game, -999);
        expect(game.persistentState.explored.m1[0]).toBeGreaterThanOrEqual(0.03);
        game.persistentState.explored = {};
        P.updateExploration.call(game, 'x');
        expect(game.persistentState.explored).toEqual({});
    });

    it('真实 metadata：30 章每章 ≥ 2 个地标，x 严格递增且都在 (0,1)，name / desc 非空，icon 是 fa- 前缀；第 1 章没有地标在出生点 ±10% 内', async () => {
        const md = (await import('../../game-metadata.js')).default;
        for (const [mapId, chapters] of Object.entries(md.mapChapters)) {
            chapters.forEach((c, ci) => {
                const lms = c.landmarks;
                expect(Array.isArray(lms), `${mapId}[${ci}]`).toBe(true);
                expect(lms.length, `${mapId}[${ci}] 地标数`).toBeGreaterThanOrEqual(2);
                lms.forEach((l, li) => {
                    expect(typeof l.name === 'string' && l.name.length >= 2, `${mapId}[${ci}][${li}] name`).toBe(true);
                    expect(typeof l.desc === 'string' && l.desc.length >= 6, `${mapId}[${ci}][${li}] desc`).toBe(true);
                    expect(/^fa-[a-z0-9-]+$/.test(l.icon), `${mapId}[${ci}][${li}] icon=${l.icon}`).toBe(true);
                    expect(l.x > 0 && l.x < 1, `${mapId}[${ci}][${li}] x`).toBe(true);
                    if (li > 0) expect(l.x, `${mapId}[${ci}][${li}] x 应递增`).toBeGreaterThan(lms[li - 1].x);
                });
                if (ci === 0) expect(lms[0].x, `${mapId} 第 1 章第一个地标离出生点远点`).toBeGreaterThan(0.1);
            });
        }
    });
});

describe('mapChapters（真实 metadata）', () => {
    const P = loadPrototype('mapChapter.js');
    const mapP = loadPrototype('map.js');
    it('主岛 10 张野外图都配了章节：每图 ≥ 3 章；每章 3 段非空、名字都在该图 mapEnemyMapping 里；每章右段池非空（有 BOSS 可出）；新世界图由 worldExpansion.test.js 锁', async () => {
        const md = (await import('../../game-metadata.js')).default;
        const typeNames = new Set(md.enemyTypes.map(e => e.name));
        for (const [mapId, chapters] of Object.entries(md.mapChapters)) {
            if (!mapId.startsWith('xianxia-')) continue;   // 新世界图章池契约（全图层面可达）在 worldExpansion.test.js
            expect(chapters.length, mapId).toBeGreaterThanOrEqual(3);
            chapters.forEach((c, i) => {
                expect(c.name, `${mapId}#${i}`).toBeTruthy();
                expect(c.zones.length, `${mapId}#${i}`).toBe(3);
                c.zones.forEach((pool, z) => {
                    expect(pool.length, `${mapId}#${i} 段${z}`).toBeGreaterThan(0);
                    pool.forEach(n => {
                        expect(md.mapEnemyMapping[mapId], `${mapId}#${i} ${n} 不在该图 mapping`).toContain(n);
                        expect(typeNames.has(n), `${mapId}#${i} ${n} 不在 enemyTypes`).toBe(true);
                    });
                });
            });
            // 第 1 章 = 现有 mapEnemyZones（老玩家无感）
            expect(chapters[0].zones, mapId).toEqual(md.mapEnemyZones[mapId]);
        }
        expect(Object.keys(md.mapChapters).filter(k => k.startsWith('xianxia-'))).toHaveLength(10);
    });

    it('每张图每一章用真实布点都能放满 24 只、每章 ≥ 1 BOSS 且 BOSS 名在该章右段池里；每章普通 / 精英都 ≥ 1', { timeout: 60000 }, async () => {
        const md = (await import('../../game-metadata.js')).default;
        for (const bg of md.mapBackgrounds) {
            if (bg.type === 'sect') continue;
            const chapters = md.mapChapters[bg.type];
            for (let ci = 0; ci < chapters.length; ci++) {
                for (const realm of [0, 5]) {
                    const g = mkGame(P, mapP);
                    g.metadata = { enemyTypes: md.enemyTypes, mapEnemyMapping: md.mapEnemyMapping, mapEnemyZones: md.mapEnemyZones, mapChapters: md.mapChapters, mapBackgrounds: [bg], mapRealmRequirements: { [bg.type]: { realm } } };
                    g.persistentState = { currentBackgroundIndex: 0, mapChapter: { [bg.type]: ci }, clearedChapters: {}, player: { level: 1, realm: { currentRealm: realm } } };
                    g.mapScene.PLAYER_BOUNDARY = 117;
                    P.generateChapterMonsters.call(g);
                    const list = g.transientState.sceneMonsters;
                    const tag = `${bg.type} 第${ci + 1}章 境界${realm}`;
                    expect(list, tag).toHaveLength(24);
                    expect(list.some(m => m.isBoss), tag).toBe(true);
                    expect(list.some(m => m.isElite), tag).toBe(true);
                    expect(list.some(m => !m.isBoss && !m.isElite), tag).toBe(true);
                    list.filter(m => m.isBoss).forEach(m => expect(chapters[ci].zones[2], `${tag} BOSS ${m.baseName}`).toContain(m.baseName));
                    [0, 1, 2].forEach(z => list.filter(m => m.zone === z).forEach(m => expect(chapters[ci].zones[z], `${tag} ${m.baseName}`).toContain(m.baseName)));
                }
            }
        }
    });

    it('章节怪物分布（2026-12-20 重排；第三批扩章后放宽）：主岛章池并集 = 该图 mapEnemyMapping；每章组内每种怪都出现在左/中（可当精英）和右（可当 BOSS）。新世界图按全图层面可达契约，worldExpansion.test.js 已锁', async () => {
        const md = (await import('../../game-metadata.js')).default;
        for (const [mapId, chapters] of Object.entries(md.mapChapters)) {
            if (!mapId.startsWith('xianxia-')) continue;   // 新世界图 = 全图层面精英/BOSS 可达（15 图章池更紧凑，逐章放宽不成立）
            const mapping = md.mapEnemyMapping[mapId];
            const byChapter = chapters.map(c => new Set(c.zones.flat()));
            // 并集 = mapping：扩章后章节复用怪池（3 章时代的「章间互斥」放宽），但每种怪都必须仍在某一章可达
            const union = new Set(byChapter.flatMap(s => [...s]));
            expect([...union].sort(), mapId).toEqual([...mapping].sort());
            // 每组里每种怪：左或中出现（精英池）且右段出现（BOSS 池）
            chapters.forEach((c, ci) => {
                const elitePool = new Set([...c.zones[0], ...c.zones[1]]);
                const bossPool = new Set(c.zones[2]);
                for (const name of byChapter[ci]) {
                    expect(elitePool.has(name), `${mapId}#${ci + 1} ${name} 不能当精英`).toBe(true);
                    expect(bossPool.has(name), `${mapId}#${ci + 1} ${name} 不能当 BOSS`).toBe(true);
                }
            });
        }
    });
});

// 2026-12-20 地图间传送阵（用户建议）：第 1 章村口 = 回宗门 / 上一张图；最后一章尽头 = 下一张图。章节内部不传送。
// 逻辑在 mapChapter.js（getNeighborMaps / getMapPortal / useMapPortal），落点由 travelToMap(entry) + getSpawnX(atEnd) 决定
describe('mapChapter.js · 地图间传送阵（村口 / 尽头）', () => {
    const P = loadPrototype('mapChapter.js');
    const mapP = loadPrototype('map.js');
    let game;
    beforeEach(() => {
        game = mkGame(P, mapP);
        // 三张图 a < b < c（推进顺序 = 首章 level 下限），当前在 b 的第 1 章
        game.metadata.mapBackgrounds = [{ type: 'sect', name: '青云宗' }, { type: 'a', name: '甲地' }, { type: 'b', name: '乙地' }, { type: 'c', name: '丙地' }];
        game.metadata.mapRealmRequirements = { a: { realm: 0, stage: 1, name: '武者' }, b: { realm: 0, stage: 3, name: '武者' }, c: { realm: 1, stage: 1, name: '炼气' } };
        game.metadata.mapChapters = {
            a: [{ name: 'a1', zones: [['狼'], ['熊'], ['蛇']], level: [1, 30] }, { name: 'a2', zones: [['狼'], ['熊'], ['蛇']], level: [31, 60] }],
            b: [{ name: 'b1', zones: [['狼'], ['熊'], ['蛇']], level: [61, 90] }, { name: 'b2', zones: [['狼'], ['熊'], ['蛇']], level: [91, 110] }, { name: 'b3', zones: [['狼'], ['熊'], ['蛇']], level: [111, 130] }],
            c: [{ name: 'c1', zones: [['狼'], ['熊'], ['蛇']], level: [131, 200] }]
        };
        game.metadata.mapEnemyZones = { a: [['狼'], ['熊'], ['蛇']], b: [['狼'], ['熊'], ['蛇']], c: [['狼'], ['熊'], ['蛇']] };
        game.metadata.mapEnemyMapping = { ...game.metadata.mapEnemyMapping, a: ALL, c: ALL };
        game.persistentState.currentBackgroundIndex = 2;
        game.persistentState.mapChapter = { b: 0 };
        game.getMapUnlockHint = vi.fn(() => ({ ok: true, text: '', gateOk: true }));
        game.mapScene.PLAYER_BOUNDARY = 117;
        game.travelToMap = vi.fn(function (t, o) { this.persistentState.currentBackgroundIndex = this.metadata.mapBackgrounds.findIndex(b => b.type === t); return true; });
        game.showMapSelectionPanel = vi.fn();
    });

    it('getNeighborMaps：按首章 level 下限排推进顺序（不靠对象键顺序）→ 上一张 / 下一张；第一张 prev = null、最后一张 next = null', () => {
        expect(P.getNeighborMaps.call(game)).toEqual({ prev: 'a', next: 'c' });
        game.metadata.mapChapters = { c: [{ name: 'c', level: [1, 10] }], b: [{ name: 'b', level: [11, 20] }], a: [{ name: 'a', level: [21, 30] }] };
        game.persistentState.currentBackgroundIndex = 3;   // 在 c
        expect(P.getNeighborMaps.call(game)).toEqual({ prev: null, next: 'b' });
    });

    it('getMapPortal(start)：第 1 章 → 有上一张图 = 去上一张；第一张图 = 回宗门；非第 1 章 → null', () => {
        expect(P.getMapPortal.call(game, 'start')).toMatchObject({ where: 'start', kind: 'map', target: 'a', enabled: true });
        expect(P.getMapPortal.call(game, 'start').label).toContain('甲地');
        game.persistentState.mapChapter = { b: 1 };
        expect(P.getMapPortal.call(game, 'start')).toBe(null);
        game.persistentState.currentBackgroundIndex = 1;   // 在 a（第一张）
        expect(P.getMapPortal.call(game, 'start')).toMatchObject({ kind: 'sect', target: 'sect' });
    });

    it('getMapPortal(end)：最后一章 → 下一张图（境界不够 → enabled:false + 门槛文案）；非最后一章 → null；最后一张图 → kind none', () => {
        game.persistentState.mapChapter = { b: 2 };
        expect(P.getMapPortal.call(game, 'end')).toMatchObject({ where: 'end', kind: 'map', target: 'c', enabled: true });
        expect(P.getMapPortal.call(game, 'end').label).toBe('传送阵 · 前往丙地');
        game.getMapUnlockHint = vi.fn(() => ({ ok: false, text: '需炼气前期', gateOk: false }));
        const locked = P.getMapPortal.call(game, 'end');
        expect(locked).toMatchObject({ enabled: false, hint: '需炼气前期才能进入' });
        expect(locked.label).toBe('传送阵 · 丙地（需炼气前期）');
        game.persistentState.mapChapter = { b: 1 };
        expect(P.getMapPortal.call(game, 'end')).toBe(null);
        game.persistentState.currentBackgroundIndex = 3;   // 在 c（最后一张）
        expect(P.getMapPortal.call(game, 'end')).toMatchObject({ kind: 'none' });
    });

    it('useMapPortal(end)：2026-12-23 起不再直接传送 → 弹世界地图面板（和宗门光门一致），travelToMap 不被调用；门方向记进 portalEntry', () => {
        game.persistentState.mapChapter = { b: 2 };
        expect(P.useMapPortal.call(game, 'end')).toBe(false);
        expect(game.showMapSelectionPanel).toHaveBeenCalledTimes(1);
        expect(game.travelToMap).not.toHaveBeenCalled();
        expect(game.addBattleLog).not.toHaveBeenCalled();
        // 门方向给面板落点用：end 门 → { which: 'end', target: 'c' }（面板点 c = 落 c 的村口默认）
        expect(game.transientState.portalEntry).toEqual({ which: 'end', target: 'c' });
    });

    it('useMapPortal(start)：同样只弹面板不传送（村口门 / 第 1 章回宗门门都交给世界地图）；portalEntry 记 start 门方向', () => {
        expect(P.useMapPortal.call(game, 'start')).toBe(false);
        expect(game.showMapSelectionPanel).toHaveBeenCalledTimes(1);
        // start 门（去上一张 a）：面板点 a = 落 a 的尽头（从哪来回哪去）
        expect(game.transientState.portalEntry).toEqual({ which: 'start', target: 'a' });
        game.persistentState.currentBackgroundIndex = 1;
        expect(P.useMapPortal.call(game, 'start')).toBe(false);
        expect(game.showMapSelectionPanel).toHaveBeenCalledTimes(2);
        expect(game.travelToMap).not.toHaveBeenCalled();
        // 第 1 张图的村口门 = 回宗门：target sect（面板宗门 pin 本来免费，标记不会被消费）
        expect(game.transientState.portalEntry).toEqual({ which: 'start', target: 'sect' });
    });

    it('useMapPortal：不在对应章 / kind none / 战斗中 → false 且不弹面板；面板按 isSectMap 自动带 fromSect', () => {
        game.persistentState.mapChapter = { b: 1 };
        expect(P.useMapPortal.call(game, 'end')).toBe(false);       // 不在最后一章 → end 门不存在
        expect(game.showMapSelectionPanel).not.toHaveBeenCalled();
        game.persistentState.currentBackgroundIndex = 3;             // 最后一张图的尽头：kind none
        expect(P.useMapPortal.call(game, 'end')).toBe(false);
        expect(game.showMapSelectionPanel).not.toHaveBeenCalled();
        game.persistentState.currentBackgroundIndex = 2;             // 回到 b（a=1 / b=2 / c=3）
        game.persistentState.mapChapter = { b: 2 };
        game.transientState.battle.inBattle = true;
        expect(P.useMapPortal.call(game, 'end')).toBe(false);
        expect(game.showMapSelectionPanel).not.toHaveBeenCalled();
        game.transientState.battle.inBattle = false;
        expect(P.useMapPortal.call(game, 'end')).toBe(false);        // 弹面板（showMapSelectionPanel 是 spy，fromSect 逻辑在真实 showMapSelectionPanel 里）
        expect(game.showMapSelectionPanel).toHaveBeenCalledTimes(1);
        expect(game.travelToMap).not.toHaveBeenCalled();
    });
});
