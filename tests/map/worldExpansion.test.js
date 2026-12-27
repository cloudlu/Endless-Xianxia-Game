/**
 * 第四批：新世界接入契约测试（world-expansion-design.md §2.2/§2.3/§2.4 + §3 + §四 定稿池）
 *
 * 锁四件事：
 *  1. 15 张新图进 mapBackgrounds / mapRealmRequirements / mapEnemyMapping / mapChapters（45 章）
 *  2. 章池契约：每章右段非空、池内怪可当精英+BOSS（图鉴三格可达）、怪名 ∈ enemyTypes
 *  3. 世界图 UI 数据：worldMapPages 3 页签 + worldMapLandmarks 新世界 16 节点（坐标与底图美术对齐）
 *  4. 45 只新怪 enemyTypes + ENEMY_ART + ART_FACING 全接线（artSlots PENDING 白名单清零）
 */
import { describe, it, expect } from 'vitest';
import gameMetadata from '../../game-metadata.js';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const vm = require_('node:vm');
const path = require_('node:path');

const md = gameMetadata.default ?? gameMetadata;

// §2.2/2.3/2.4 定稿：15 图 + 门槛 + 等级带
const NEW_MAPS = {
    // 东海烟波（第二世界，入口 = 主岛海滩）
    'donghai-haiwu':    { realm: 1, stage: 2,  name: '炼气',   chapters: ['外滩渔村', '雾中林带', '雾隐龙巢'],   lo: 241,  hi: 370 },
    'donghai-shanhu':   { realm: 1, stage: 7,  name: '炼气',   chapters: ['珊瑚花园', '珠贝崖', '脊顶龙柱'],     lo: 311,  hi: 430 },
    'donghai-chenxing': { realm: 2, stage: 2,  name: '筑基',   chapters: ['沟口沉星滩', '幽光深带', '沉星古船'], lo: 386,  hi: 500 },
    'donghai-luogong':  { realm: 2, stage: 6,  name: '筑基',   chapters: ['宫门螺道', '明珠殿廊', '螺宫王座'],   lo: 441,  hi: 560 },
    'donghai-guixu':    { realm: 3, stage: 5,  name: '金丹',   chapters: ['白骨珊瑚滩', '沉船墓地', '海眼之心'], lo: 756,  hi: 990 },
    'donghai-mingbo':   { realm: 3, stage: 8,  name: '金丹',   chapters: ['墟市残骸', '龙骨长廊', '龙墟深渊'],   lo: 850,  hi: 1030 },
    // 九幽冥泽（第三世界，入口 = 主岛洞穴裂隙）
    'jiuyou-wangchuan': { realm: 4, stage: 3,  name: '元婴',   chapters: ['忘川溪径', '落花潭', '川源古井'],     lo: 1060, hi: 1240 },
    'jiuyou-mingze':    { realm: 4, stage: 6,  name: '元婴',   chapters: ['泽缘栈道', '冥林深处', '祭坛遗址'],   lo: 1201, hi: 1450 },
    'jiuyou-youying':   { realm: 4, stage: 8,  name: '元婴',   chapters: ['萤火滩', '萤竹林', '谷底萤渊'],       lo: 1330, hi: 1560 },
    'jiuyou-fengdu':    { realm: 5, stage: 1,  name: '化神',   chapters: ['鬼门关道', '黄泉街市', '天子殿墟'],   lo: 1500, hi: 1650 },
    'jiuyou-lunhui':    { realm: 5, stage: 3,  name: '化神',   chapters: ['渡台码头', '经幡海径', '轮回镜湖'],   lo: 1551, hi: 1780 },
    'jiuyou-jiuyou':    { realm: 5, stage: 6,  name: '化神',   chapters: ['冥河滩', '冥骨回廊', '九幽王庭'],     lo: 1711, hi: 2009 },
    // 星穹天域（第四世界，入口 = 九幽之底通关）
    'starry-huangquan': { realm: 5, stage: 4,  name: '化神',   chapters: ['落魂坡', '望乡崖', '天门古渡'],       lo: 1650, hi: 1850 },
    'starry-tianshu':   { realm: 5, stage: 7,  name: '化神',   chapters: ['星砧广场', '浑天回廊', '天枢殿顶'],   lo: 1780, hi: 1930 },
    'starry-yinhe':     { realm: 5, stage: 9,  name: '化神',   chapters: ['星槎码头', '银涛栈桥', '龙伯钓台'],   lo: 1880, hi: 2009 },
};

// 45 只新怪（波1~6 定稿池；§四 + §3.10/§3.13 零复用定稿）
const NEW_ENEMIES = {
    // 波1~5 新世界 23 只
    '海雾妖': 'haiwuyao', '螺岩妖': 'luoyanyao', '雾隐龙君': 'wuyinlongjun',
    '珊瑚精': 'shanhujing', '碧波蛟': 'bibojiao', '星鲸幼崽': 'xingjingyouzai', '溟波蛟卫': 'mingbojiaowei',
    '幽荧水母': 'youyingshuimu', '渊鳞鲛': 'yuanlinjiao', '归墟噬魂兽': 'guixushihunshou', '归墟之主': 'guixuzhizhu', '冥泽雾后': 'mingzewuhou',
    '螺宫守卫': 'luogongshouwei', '螺宫老龙': 'luogonglaolong', '溟波龙裔': 'mingbolongyi', '溟波老龙': 'mingbolaolong',
    '忘川溺魂': 'wangchuannihun', '井中寒魅': 'jingzhonghanmei', '幽萤鬼火': 'youyingguihuo', '万萤之母': 'wanyingzhimu',
    '冥河魔蛟': 'minghemojiao', '轮回守望者': 'lunhuishouwangzhe', '九幽之主': 'jiuyouzhizhu',
    // 波6 零复用定稿 22 只
    '酆都鬼卒': 'fengduguizu', '酆都鬼将': 'fengdugujiang', '酆都判官': 'fengdupanguan', '纸钱童子': 'zhiqiantongzi', '酆都鬼帝': 'fengdugudi',
    '彼岸花妖': 'bianhuayao', '黄泉石俑': 'huangquanshiyong', '马面巡使': 'mamianxunshi', '黄泉引路人': 'huangquanyinluren', '望乡台主': 'wangxiangtaizhu',
    '星官傀儡': 'xingguankuilei', '星砂妖': 'xingshayao', '天狼崽': 'tianlangzai', '量天尺灵': 'liangtianchiling', '浑天仪妖': 'huntianyiyao', '天枢星君': 'tianshuxingjun',
    '星槎精灵': 'xingchajingling', '银河摆渡鸦': 'yinhebuduya', '星津都尉': 'xingjinduwei', '星鳌崽': 'xingaozai', '银涛夫人': 'yintaofuren', '银河龙伯': 'yinhelongbo',
};

const QART_SRC = readFileSync(path.join(__dirname, '../../qart.js'), 'utf8');
const FACING_SRC = readFileSync(path.join(__dirname, '../../qfacing.js'), 'utf8');

describe('第四批 · 15 张新图进 metadata（§2/§3 定稿）', () => {
    it('mapBackgrounds / mapRealmRequirements / mapEnemyMapping / mapChapters 全配齐', () => {
        const bgTypes = new Set(md.mapBackgrounds.map(b => b.type));
        for (const [mapId, def] of Object.entries(NEW_MAPS)) {
            expect(bgTypes.has(mapId), `${mapId} 应在 mapBackgrounds`).toBe(true);
            const req = md.mapRealmRequirements[mapId];
            expect(req, `${mapId} 应有 mapRealmRequirements`).toBeTruthy();
            expect(req.realm, `${mapId} 门槛境界`).toBe(def.realm);
            expect(req.stage, `${mapId} 门槛阶段`).toBe(def.stage);
            expect(Array.isArray(md.mapEnemyMapping[mapId]), `${mapId} 应有 mapEnemyMapping`).toBe(true);
            expect(md.mapChapters[mapId]?.length, `${mapId} 应为 3 章`).toBe(3);
        }
    });

    it('每章名 = §3 表；章 level 区间 ⊆ 图等级带；带并集连续无洞（图内）', () => {
        for (const [mapId, def] of Object.entries(NEW_MAPS)) {
            const chapters = md.mapChapters[mapId];
            chapters.forEach((c, ci) => {
                expect(c.name, `${mapId} 章${ci + 1} 名`).toBe(def.chapters[ci]);
                const [lo, hi] = c.level;
                expect(lo, `${mapId} 章${ci + 1} 下限`).toBeGreaterThanOrEqual(def.lo);
                expect(hi, `${mapId} 章${ci + 1} 上限`).toBeLessThanOrEqual(def.hi);
                if (ci > 0) expect(lo, `${mapId} 章${ci + 1} 与上一章衔接`).toBe(chapters[ci - 1].level[1] + 1);
            });
            // 全图首章从带下限起、末章封顶带上限
            expect(chapters[0].level[0], `${mapId} 首章下限 = 图带下限`).toBe(def.lo);
            expect(chapters.at(-1).level[1], `${mapId} 末章上限 = 图带上限`).toBe(def.hi);
        }
    });

    it('章池契约（全图层面）：每章右段非空；每种怪都在某章左/中（精英格可达）+ 某章右（BOSS 格可达）——图鉴三格可达', () => {
        for (const [mapId, chapters] of Object.entries(md.mapChapters)) {
            if (!mapId.startsWith('donghai-') && !mapId.startsWith('jiuyou-') && !mapId.startsWith('starry-')) continue;
            const mapping = new Set(md.mapEnemyMapping[mapId]);
            let elite = new Set(), boss = new Set();
            for (const c of chapters) {
                const [left, mid, right] = c.zones;
                expect(right.length, `${mapId}「${c.name}」右段非空（BOSS 区）`).toBeGreaterThan(0);
                for (const n of [...left, ...mid, ...right]) {
                    expect(mapping.has(n), `${mapId}「${c.name}」怪 "${n}" 在图 mapping 里`).toBe(true);
                }
                elite = new Set([...elite, ...left, ...mid]);   // union 返回新 Set，原地收拢
                for (const n of right) boss.add(n);
            }
            for (const n of mapping) {
                expect(elite.has(n), `${mapId} 怪 "${n}" 应在某章左/中段（精英格可达）`).toBe(true);
                expect(boss.has(n), `${mapId} 怪 "${n}" 应在某章右段（BOSS 格可达）`).toBe(true);
            }
        }
    });

    it('零复用（波6 定稿口径）：fengdu/huangquan/tianshu/yinhe 四图专属池零复用；东海/九幽世界内共享 = 设计契约', () => {
        const ZERO_REUSE = ['jiuyou-fengdu', 'starry-huangquan', 'starry-tianshu', 'starry-yinhe'];
        const seen = new Map();   // 波6 怪名 → 首次出现的图
        for (const mapId of ZERO_REUSE) {
            for (const n of md.mapEnemyMapping[mapId]) {
                expect(seen.has(n), `波6 怪 "${n}" 应只属于一张图（先出现在 ${seen.get(n) ?? ''}，又出现在 ${mapId}）`).toBe(false);
                seen.set(n, mapId);
            }
        }
        // 波6 四图池不含任何主岛怪
        const mainIsland = new Set();
        for (const [k, v] of Object.entries(md.mapEnemyMapping)) {
            if (k.startsWith('xianxia-')) v.forEach(n => mainIsland.add(n));
        }
        for (const mapId of ZERO_REUSE) {
            for (const n of md.mapEnemyMapping[mapId]) {
                expect(mainIsland.has(n), `${mapId} 的 "${n}" 不应是主岛怪`).toBe(false);
            }
        }
    });

    it('worldMapPages：3 页签（主岛/东海/九幽/星穹中主岛永远解锁），页内节点归属正确', () => {
        const pages = md.worldMapPages;
        expect(Array.isArray(pages), 'worldMapPages 应为数组').toBe(true);
        expect(pages.length).toBe(4);
        expect(pages[0].alwaysUnlocked, '主岛页永远解锁').toBe(true);
        const assigned = pages.flatMap(p => p.maps);
        expect(new Set(assigned).size, '每张图只归属一页').toBe(assigned.length);
        for (const mapId of Object.keys(NEW_MAPS)) {
            expect(assigned.includes(mapId), `${mapId} 应归属某个页签`).toBe(true);
        }
        expect(assigned.filter(t => t.startsWith('donghai-')).every(t => pages.find(p => p.maps.includes(t)).id === 'east'),
            '东海 6 图都归 east 页').toBe(true);
    });

    it('worldMapLandmarks：16 个新节点坐标在各自页的底图范围内（x/y ∈ (0,100)）', () => {
        const lm = md.worldMapLandmarks;
        for (const mapId of Object.keys(NEW_MAPS)) {
            const p = lm[mapId];
            expect(p, `${mapId} 应有 worldMapLandmarks 节点`).toBeTruthy();
            expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(100);
            expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(100);
            expect(p.name, `${mapId} 节点名`).toBeTruthy();
        }
    });

    it('跨世界连接：海滩 → 海雾列岛（东海入口）、洞穴 → 忘川源（九幽入口）、九幽/轮回 → 星穹（天门）', () => {
        const conn = md.mapConnections;
        expect(conn['xianxia-beach']).toContain('donghai-haiwu');
        expect(conn['xianxia-cave']).toContain('jiuyou-wangchuan');
        // 星穹入口：轮回海 / 九幽之底连通星穹世界
        expect((conn['jiuyou-lunhui'] ?? []).some(t => t.startsWith('starry-')), '轮回海应连通星穹世界').toBe(true);
        expect((conn['jiuyou-jiuyou'] ?? []).some(t => t.startsWith('starry-')), '九幽之底应连通星穹世界').toBe(true);
    });
});

describe('第四批 · 45 只新怪 enemyTypes + 立绘三件套全接线', () => {
    it('enemyTypes：45 只全定义，id = 拼音，与 art.md 文件名一致', () => {
        for (const [name, py] of Object.entries(NEW_ENEMIES)) {
            const e = md.enemyTypes.find(t => t.name === name);
            expect(e, `${name} 应在 enemyTypes`).toBeTruthy();
            expect(e.id, `${name} 的 id 应为拼音 ${py.replace(/-/g, '_')}`).toBe(py.replace(/-/g, '_'));
            expect(e.flying, `${name} flying 必须显式布尔`).toEqual(expect.any(Boolean));
        }
    });

    it('ENEMY_ART：47 只新怪全登记且磁盘有图 + ART_FACING 全登记（雾魅/灯魂 2026-12-27 补图到库，豁免已摘）', () => {
        const ctx = { window: {}, console };
        vm.createContext(ctx);
        vm.runInContext(QART_SRC, ctx);
        const art = ctx.window.QArt.ENEMY_ART;
        const disk = new Set(readdirSync(path.join(__dirname, '../../Images/qstyle')));
        for (const [name, py] of Object.entries(NEW_ENEMIES)) {
            const e = md.enemyTypes.find(t => t.name === name);
            const file = `enemy-${py}-cut.webp`;
            expect(art[e.id], `${name}(${e.id}) ENEMY_ART 应指向 ${file}`).toBe(`Images/qstyle/${file}`);
            expect(disk.has(file), `${file} 应在磁盘`).toBe(true);
            expect(FACING_SRC).toContain(`'${file}':`);
        }
    });

    it('artSlots PENDING_WORLD_ART 白名单清零（45 只全接入，④ 恢复严格）', () => {
        const src = readFileSync(path.join(__dirname, '../../tests/regression/artSlots.test.js'), 'utf8');
        const m = src.match(/const PENDING_WORLD_ART = new Set\(\[([\s\S]*?)\]\);/);
        expect(m, 'PENDING_WORLD_ART 应仍存在（本测试绿后可整体删除白名单与测试）').toBeTruthy();
        const entries = (m[1].match(/'enemy-([a-z]+)'/g) || []).map(s => s.replace(/'enemy-|'/g, ''));
        expect(entries, `白名单应清空（当前还有 ${entries.length} 只）`).toEqual([]);
    });
});
