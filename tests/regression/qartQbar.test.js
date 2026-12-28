/**
 * qart.js / qbar.js —— 地图（qmap）和战斗（battle2d）共享的表现层资源，行为契约
 *
 * 2026-12 之前：资源表在 qmap.js 里，通过 7 个 window.__qmap* 全局给 battle2d；HERO_TIERS / 性别分档 /
 * enemyUrl 在两个文件各一份；makeBarShell 两份（地图朴素 / 战斗带残影）。
 * 现在：全部收在 qart.js / qbar.js，两边都从这里取。本文件锁住这些函数的行为，防止搬家时改了语义。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/** 加载真实 qart.js + qbar.js（假 PIXI：记录 Graphics 调用，Assets.load 返回假纹理） */
function loadQ(opts = {}) {
    const drawn = [];
    class FakeGraphics {
        constructor() { this.visible = true; this.destroyed = false; this.calls = []; }
        rect(x, y, w, h) { this._r = [x, y, w, h]; return this; }
        fill(c) { this.calls.push(['rect', ...this._r, c]); drawn.push(this); return this; }
        clear() { this.calls.length = 0; return this; }
        destroy() { this.destroyed = true; }
    }
    const loadedUrls = [];
    const PIXI = {
        Graphics: FakeGraphics,
        Assets: { load: (url) => { loadedUrls.push(url); return opts.fail?.test(url) ? Promise.reject(new Error('404 ' + url)) : Promise.resolve({ url, width: 300, height: 900 }); } },
    };
    const sandbox = { PIXI, console, Math, JSON, window: null };
    sandbox.window = sandbox; sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    for (const f of ['qart.js', 'qfacing.js', 'qbar.js']) vm.runInContext(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), sandbox, { filename: f });
    return { QArt: sandbox.QArt, QFacing: sandbox.QFacing, QBar: sandbox.QBar, PIXI, drawn, loadedUrls, FakeGraphics };
}

const gameWith = (gender, realm) => ({ _user: { gender }, persistentState: { player: { realm: { currentRealm: realm } } } });

describe('qart.js · 立绘 URL', () => {
    it('HERO_TIERS = [2,4,6,8]：realm 0/1 → 组1，2/3 → 组2 … 8+ → 组5（男女各 5 张，与 qmap 历史行为一致）', () => {
        const { QArt } = loadQ();
        expect(QArt.HERO_TIERS).toEqual([2, 4, 6, 8]);
        expect(QArt.heroTier(0)).toBe(0);
        expect(QArt.heroTier(1)).toBe(0);
        expect(QArt.heroTier(2)).toBe(1);
        expect(QArt.heroTier(7)).toBe(3);
        expect(QArt.heroTier(8)).toBe(4);
        expect(QArt.heroTier(99)).toBe(4);           // 越界钳到最后一档
        expect(QArt.heroUrl(gameWith('女', 0))).toBe('Images/qstyle/female-1-cut.webp');
        expect(QArt.heroUrl(gameWith('female', 3))).toBe('Images/qstyle/female-2-cut.webp');
        expect(QArt.heroUrl(gameWith('男', 9))).toBe('Images/qstyle/male-5-cut.webp');
        // 性别缺失 / 非法 → 男；境界缺失 → 组 1；game 为空也不抛
        expect(QArt.heroUrl(gameWith(undefined, 0))).toBe('Images/qstyle/male-1-cut.webp');
        expect(QArt.heroUrl(gameWith('男', undefined))).toBe('Images/qstyle/male-1-cut.webp');
        expect(QArt.heroUrl(null)).toBe('Images/qstyle/male-1-cut.webp');
    });

    it('S8-B：heroUrl(game, pose) → {tier}-{pose}-cut.webp；非法 pose 回 idle', () => {
        const { QArt } = loadQ();
        expect(QArt.HERO_POSES).toEqual(['run', 'attack', 'cast', 'hit']);
        expect(QArt.heroUrl(gameWith('男', 0), 'run')).toBe('Images/qstyle/male-1-run-cut.webp');
        expect(QArt.heroUrl(gameWith('女', 3), 'attack')).toBe('Images/qstyle/female-2-attack-cut.webp');
        expect(QArt.heroUrl(gameWith('男', 9), 'hit')).toBe('Images/qstyle/male-5-hit-cut.webp');
        expect(QArt.heroUrl(gameWith('女', 99), 'cast')).toBe('Images/qstyle/female-5-cast-cut.webp');
        // 非法 / 缺失 pose → 原 idle 立绘
        expect(QArt.heroUrl(gameWith('男', 0), 'jump')).toBe('Images/qstyle/male-1-cut.webp');
        expect(QArt.heroUrl(gameWith('男', 0), null)).toBe('Images/qstyle/male-1-cut.webp');
        expect(QArt.heroUrl(gameWith('男', 0))).toBe('Images/qstyle/male-1-cut.webp');
    });

    it('HERO_ART 与 heroUrl 一致：5 档 × 男女，全部在 ART_FACING 有登记', () => {
        const { QArt, QFacing } = loadQ();
        expect(QArt.HERO_ART.male).toHaveLength(5);
        expect(QArt.HERO_ART.female).toHaveLength(5);
        for (const g of ['male', 'female']) for (let r = 0; r < 12; r++) {
            const url = QArt.heroUrl(gameWith(g === 'female' ? '女' : '男', r));
            expect(QArt.HERO_ART[g]).toContain(url);
            expect(QFacing.ART_FACING[url.replace(/^.*\//, '')]).toBeTruthy();
        }
    });

    it('enemyUrl：接受 enemyTypes 行 / 带 metadata.info 的壳 / 裸 id；表里没有 → null', () => {
        const { QArt } = loadQ();
        expect(QArt.enemyUrl({ id: 'snow_wolf' })).toBe('Images/qstyle/enemy-xuelang-cut.webp');
        expect(QArt.enemyUrl({ metadata: { info: { id: 'snow_wolf' } } })).toBe('Images/qstyle/enemy-xuelang-cut.webp');
        expect(QArt.enemyUrl({ id: 'no_such_enemy' })).toBeNull();
        expect(QArt.enemyUrl(null)).toBeNull();
        expect(QArt.enemyUrl({})).toBeNull();
        expect(QArt.enemyUrl({ baseName: '雪狼' })).toBeNull();     // 没有 id 的旧数据 → null（立绘兜底）
    });

    it('MAP_ART.sect = 青云宗自己的三段图（map-sect-1/2/3.webp），不再是借山峰的 placeholder；全部地图三段都在磁盘上', () => {
        const { QArt } = loadQ();
        const sect = QArt.MAP_ART.sect;
        expect(sect.segments).toEqual(['Images/qstyle/map-sect-1.webp', 'Images/qstyle/map-sect-2.webp', 'Images/qstyle/map-sect-3.webp']);
        expect(sect.placeholder).toBeUndefined();                      // 借图标记已撤
        expect(sect.walk).toEqual({ yMin: 0.72, yMax: 0.96 });           // 长卷新图：青石广场后缘 y≈0.72 起（悬浮标脚踩中线 0.84 = 石板路）
        expect(sect.fx).toBeUndefined();                                 // 宗门安静，无雪花 / 落叶
        // 三段尺寸统一 2048×1152（process_maps.py TARGET_SIZE）——用文件头解析（RIFF VP8X / VP8 / VP8L）
        const ROOT = new URL('../../', import.meta.url);
        for (const seg of sect.segments) {
            const buf = readFileSync(new URL(seg, ROOT));
            expect(buf.toString('ascii', 0, 4), seg).toBe('RIFF');
            expect(buf.toString('ascii', 8, 12), seg).toBe('WEBP');
            const fmt = buf.toString('ascii', 12, 16);
            let w, h;
            if (fmt === 'VP8X') { w = 1 + buf.readUIntLE(24, 3); h = 1 + buf.readUIntLE(27, 3); }
            else if (fmt === 'VP8 ') { w = buf.readUInt16LE(26) & 0x3fff; h = buf.readUInt16LE(28) & 0x3fff; }
            else if (fmt === 'VP8L') { const b = buf.readUInt32LE(21); w = (b & 0x3fff) + 1; h = ((b >> 14) & 0x3fff) + 1; }
            expect([w, h], seg).toEqual([2048, 1152]);
        }
    });

    it('stageOf / petUrl：进化阶段按 evolveLevels（默认 [1,10,30]）；自定义表也行', () => {
        const { QArt } = loadQ();
        expect(QArt.stageOf(1)).toBe(1);
        expect(QArt.stageOf(9)).toBe(1);
        expect(QArt.stageOf(10)).toBe(2);
        expect(QArt.stageOf(30)).toBe(3);
        expect(QArt.stageOf(15, [1, 5, 15, 40])).toBe(3);
        expect(QArt.stageOf(undefined)).toBe(1);                    // level 缺失按 1 级
        expect(QArt.petUrl({ typeId: 'spirit_fox', level: 30 })).toBe('Images/qstyle/pet-spirit_fox-3-cut.webp');
        expect(QArt.petUrl({ level: 30 })).toBeNull();
        expect(QArt.petUrl(null)).toBeNull();
    });
});

describe('qfacing.js · 朝向与纹理缓存', () => {
    it('artScaleX：原图朝向 L/R/F 与目标 dir 的组合；表里没有按 R', () => {
        const { QFacing } = loadQ();
        const L = 'Images/qstyle/enemy-xuelang-cut.webp', R = 'Images/qstyle/pet-fire_crow-1-cut.webp', F = 'Images/qstyle/female-1-cut.webp';
        expect([QFacing.artFacing(L), QFacing.artFacing(R), QFacing.artFacing(F)]).toEqual(['L', 'R', 'F']);
        expect(QFacing.artScaleX(L, -1)).toBe(1);      expect(QFacing.artScaleX(L, 1)).toBe(-1);
        expect(QFacing.artScaleX(R, -1)).toBe(-1);     expect(QFacing.artScaleX(R, 1)).toBe(1);
        expect(QFacing.artScaleX(F, -1)).toBe(1);      expect(QFacing.artScaleX(F, 1)).toBe(1);
        expect(QFacing.artScaleX('Images/qstyle/unknown-cut.webp', -1)).toBe(-1);   // 缺省 R
        expect(QFacing.artScaleX(L, undefined)).toBe(1);
    });

    it('替换 QFacing.ART_FACING 立即生效（函数读属性，不读词法常量）', () => {
        const { QFacing } = loadQ();
        const url = 'Images/qstyle/enemy-xuelang-cut.webp';
        expect(QFacing.artScaleX(url, -1)).toBe(1);                     // 真实表：L
        QFacing.ART_FACING = {};
        expect(QFacing.artScaleX(url, -1)).toBe(-1);                    // 空表 → 按 R
    });

    it('朝向表（2026-12-19 按原图逐张复核）：F 只允许左右对称的 12 张；敌人全部左向 / 正面（无 R）；灵宠和男号 3-5 档原图朝右', () => {
        const { QFacing } = loadQ();
        const enemyF = Object.entries(QFacing.ART_FACING).filter(([k, v]) => k.startsWith('enemy-') && v === 'F').map(([k]) => k).sort();
        // 新增敌人登记 F 必须改这里 = 强迫人工确认对称（2026-12-26 波6 22 张逐张复核：+bianhuayao/huntianyiyao，共 20 张）
        expect(enemyF).toEqual([
            'enemy-beikejing-cut.webp', 'enemy-bianhuayao-cut.webp', 'enemy-huntianyiyao-cut.webp', 'enemy-jingzhonghanmei-cut.webp',
            'enemy-jiuyouzhizhu-cut.webp', 'enemy-juren-cut.webp', 'enemy-lunhuishouwangzhe-cut.webp', 'enemy-rongyanshilaimu-cut.webp',
            'enemy-senlinzhizhu-cut.webp', 'enemy-shanhujing-cut.webp', 'enemy-shanjing-cut.webp', 'enemy-shanxiao-cut.webp',
            'enemy-shijing-cut.webp', 'enemy-shuiguai-cut.webp', 'enemy-shujing-cut.webp', 'enemy-wanyingzhimu-cut.webp',
            'enemy-yanguai-cut.webp', 'enemy-youxia-cut.webp', 'enemy-youyingshuimu-cut.webp', 'enemy-zhongruguai-cut.webp',
        ]);
        // 敌人立绘全部朝左 / 正面：没有任何一张登记 R（登记 R 的后果：战斗里被镜像成背对玩家）
        const enemyR = Object.entries(QFacing.ART_FACING).filter(([k, v]) => k.startsWith('enemy-') && v === 'R').map(([k]) => k);
        expect(enemyR).toEqual([]);
        // 上一版把这几张左向原图登记成了 R → 战斗里被镜像成朝右（玩家 feedback「有时不面向玩家」）
        for (const file of ['enemy-fengling-cut.webp', 'enemy-fengshen-cut.webp', 'enemy-huofenghuang-cut.webp', 'enemy-shendiao-cut.webp']) {
            expect(QFacing.artFacing('Images/qstyle/' + file), file).toBe('L');
            expect(QFacing.artScaleX('Images/qstyle/' + file, -1), file).toBe(1);
        }
        // 原图朝右的灵宠 / 男号 3-5 档必须登记 R（否则玩家 / 灵宠要朝右时被镜像成背对敌人）
        for (const file of ['pet-fire_crow-2', 'pet-fire_crow-3', 'pet-mystic_turtle-3', 'pet-spirit_fox-1', 'pet-spirit_fox-2', 'pet-thunder_eagle-2', 'pet-thunder_eagle-3', 'male-3', 'male-4', 'male-5']) {
            expect(QFacing.artFacing('Images/qstyle/' + file + '-cut.webp'), file).toBe('R');
            expect(QFacing.artScaleX('Images/qstyle/' + file + '-cut.webp', 1), file).toBe(1);
        }
    });

    it('loadTex：同一 URL 只调一次 PIXI.Assets.load（Promise 复用）；失败返回 null 不抛', async () => {
        const { QFacing, loadedUrls } = loadQ({ fail: /missing/ });
        const p1 = QFacing.loadTex('a.webp'), p2 = QFacing.loadTex('a.webp');
        expect(p1).toBe(p2);
        expect(loadedUrls).toEqual(['a.webp']);
        await expect(QFacing.loadTex('missing.webp')).resolves.toBeNull();
        expect(loadedUrls.filter(u => u === 'missing.webp')).toHaveLength(1);
    });

    it('Vec3：clone / add / copyFrom / set 与 3D 时代约定一致', () => {
        const { QFacing } = loadQ();
        const a = new QFacing.Vec3(1, 2, 3);
        expect(a.clone()).toEqual({ x: 1, y: 2, z: 3 });
        expect(a.clone()).not.toBe(a);
        expect(a.add(new QFacing.Vec3(10, 20, 30))).toEqual({ x: 11, y: 22, z: 33 });
        const b = new QFacing.Vec3(); b.copyFrom(a);
        expect(b).toEqual({ x: 1, y: 2, z: 3 });
        expect(b.set(7, 8, 9)).toBe(b);
        expect(b).toEqual({ x: 7, y: 8, z: 9 });
        expect(new QFacing.Vec3().x).toBe(0);                            // 缺省 0，不是 undefined
    });
});

describe('qbar.js · 血条壳', () => {
    it('makeShell：接口形状（node / scaling.x / isVisible / ratio / setRatio / dispose）', () => {
        const { QBar } = loadQ();
        const b = QBar.makeShell(0xff0000, 90);
        expect(b.node).toBeTruthy();
        expect(b.ratio).toBe(1);
        expect(b.width).toBe(90);
        b.scaling.x = 0.5;                     // 逻辑层旧约定：直接写 scaling.x
        expect(b.ratio).toBeCloseTo(0.5);
        b.setRatio(2);  expect(b.ratio).toBe(1);      // 钳到 0..1
        b.setRatio(-1); expect(b.ratio).toBe(0);
        b.isVisible = false; expect(b.isVisible).toBe(false);
        expect(() => b.dispose()).not.toThrow();
        expect(b.node.destroyed).toBe(true);
    });

    it('默认带残影：掉血时 ghost 可见且停在旧值；回血时 ghost 同步并隐藏', () => {
        const { QBar } = loadQ();
        const b = QBar.makeShell(0xff0000, 90);
        expect(b.ghost).toBeTruthy();
        b.scaling.x = 1;
        b.scaling.x = 0.6;
        expect(b.ghost.visible).toBe(true);
        expect(b.ghost.ratio).toBeCloseTo(1);
        expect(b.ghost.hold).toBe(QBar.GHOST_HOLD);
        b.stepGhost(0, 100);                                   // 停留期内不动
        expect(b.ghost.ratio).toBeCloseTo(1);
        b.stepGhost(0, QBar.GHOST_HOLD + 1);                   // 停留期结束
        b.stepGhost(0, 50);
        expect(b.ghost.ratio).toBeLessThan(1);
        b.scaling.x = 0.9;                                     // 回血：ghost 直接同步、隐藏
        expect(b.ghost.visible).toBe(false);
        expect(b.ghost.ratio).toBeCloseTo(0.9);
        expect(QBar.GHOST_HOLD).toBe(450);
        expect(QBar.GHOST_DRAIN).toBe(900);
    });

    it('ghost: false（地图敌人血条）：没有残影，setRatio 直接改比例', () => {
        const { QBar } = loadQ();
        const b = QBar.makeShell(0xff5252, 120, { ghost: false });
        expect(b.ghost).toBeNull();
        b.setRatio(0.3);
        expect(b.ratio).toBeCloseTo(0.3);
        expect(() => b.stepGhost(0, 1000)).not.toThrow();
    });

    it('draw：背景框比填充条宽 4px 高 4px（-2 偏移），主条隐藏时 ghost 也不显示', () => {
        const { QBar } = loadQ();
        const b = QBar.makeShell(0xff0000, 90);
        b.scaling.x = 0.5;
        // 背景框：x = -w/2 - 2, y = -2, w+4, 14；填充：x = -w/2, w * ratio
        const rects = b.node.calls.filter(c => c[0] === 'rect');
        expect(rects.some(c => c[1] === -47 && c[2] === -2 && c[3] === 94 && c[4] === 14)).toBe(true);
        expect(rects.some(c => c[1] === -45 && c[2] === 0 && c[3] === 45)).toBe(true);
        b.ghost.visible = true;
        b.isVisible = false;
        expect(b.ghost.node.visible).toBe(false);
    });
});
