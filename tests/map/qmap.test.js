/**
 * qmap.js —— 2D 卷轴地图渲染层的沙箱测试
 *
 * 背景：2026-12 步 6 切 qmap.js 时把 `const SEAM_OVERLAP = 240` 切丢了。qmap.js 当时没有任何沙箱测试
 * （scrollLayout.test.js 只加载 map.js），npm test 全绿，浏览器里建地图场景直接
 * `ReferenceError: SEAM_OVERLAP is not defined`，游戏不可玩。node --check 只查语法不查引用。
 *
 * 本文件在记录式假 PIXI / DOM 里跑真实的 initMapScene → buildScene → animateMapScene，
 * 锁住：建场景不抛、壳的句柄形状（逻辑层 map.js 依赖）、坐标映射（总宽 / 段间距 / 接缝 / 速度换算）、
 * 每帧更新调逻辑层的 zone 回调。
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

// ==================== 记录式假 PIXI ====================

class FakePoint {
    constructor(owner, key) { this.owner = owner; this.key = key; }
    get x() { return this.owner[this.key + 'x']; }
    set x(v) { this.owner[this.key + 'x'] = v; }
    get y() { return this.owner[this.key + 'y']; }
    set y(v) { this.owner[this.key + 'y'] = v; }
    set(x, y) { this.owner[this.key + 'x'] = x; this.owner[this.key + 'y'] = y === undefined ? x : y; return this; }
    copyFrom(p) { this.owner[this.key + 'x'] = p.x; this.owner[this.key + 'y'] = p.y; return this; }
}
function withPoints(o) { o._px = 0; o._py = 0; o._sx = 1; o._sy = 1; o.position = new FakePoint(o, '_p'); o.scale = new FakePoint(o, '_s'); return o; }

class FakeGraphics {
    constructor() { this.ops = []; this.alpha = 1; this.visible = true; this.destroyed = false; this.parent = null; this.children = []; withPoints(this); this._tint = undefined; this._z = 0; }
    get x() { return this._px; } set x(v) { this._px = v; }
    get y() { return this._py; } set y(v) { this._py = v; }
    get tint() { return this._tint; } set tint(v) { this._tint = v; }
    get zIndex() { return this._z; } set zIndex(v) { this._z = v; }
    _chain(name) { return (...a) => { this.ops.push([name, ...a]); return this; }; }
    get rect() { return this._chain('rect'); } get circle() { return this._chain('circle'); } get ellipse() { return this._chain('ellipse'); }
    get moveTo() { return this._chain('moveTo'); } get lineTo() { return this._chain('lineTo'); }
    get fill() { return this._chain('fill'); } get stroke() { return this._chain('stroke'); }
    clear() { this.ops.length = 0; return this; }
    on() { }
    // Pixi destroy 会把自己从父节点摘掉；假实现照做，否则 scene.remove 后「怪还在 layer 里」的断言会假阴
    destroy() { this.destroyed = true; this.removeFromParent(); }
    removeFromParent() { if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; } }
}
class FakeContainer extends FakeGraphics {
    addChild(...cs) { for (const c of cs) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.push(c); } }
    addChildAt(c, i) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.splice(i, 0, c); }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; }
    removeChildren(...cs) { const list = cs.length ? cs : this.children.slice(); list.forEach(c => this.removeChild(c)); return list; }
    sortChildren() { }
}
class FakeSprite extends FakeContainer {
    constructor(tex) { super(); this.texture = tex || null; this.anchor = { set() {} }; this.tint = 0xffffff; this.mask = null; this._w = null; this._h = null; }
    get width() { return this._w ?? (this.texture ? this.texture.width : 0); }
    set width(v) { this._w = v; }
    get height() { return this._h ?? (this.texture ? this.texture.height : 0); }
    set height(v) { this._h = v; }
}
/** 假 PIXI.Text / TextStyle：只记 text 和 style（头顶名字牌用例断言字体 / 填充色 / 描边） */
class FakeTextStyle { constructor(style) { Object.assign(this, style || {}); } }
class FakeText extends FakeContainer {
    // height：真机 PIXI.Text 量出来的文字高（15px 字体 + 描边 ≈ 20）；名字牌位置 / 详情卡锚点都靠它
    constructor(text, style) { super(); this.text = text; this.style = style instanceof FakeTextStyle ? style : new FakeTextStyle(style); this.resolution = 1; this.anchor = { set() {} }; this.height = 20; this.width = Math.max(0, String(text).length * 15); }
}

/** 假 canvas：2D context 全部 no-op 记录；作为 Pixi 画布时带 addEventListener / parentElement */
function makeFakeCanvas() {
    const calls = [];
    const grad = { addColorStop(o, c) { calls.push(['addColorStop', o, c]); } };
    const ctx = new Proxy({}, {
        get(_, k) {
            if (k === 'createLinearGradient' || k === 'createRadialGradient') return (...a) => { calls.push([k, ...a]); return grad; };
            if (typeof k === 'string' && ['fillRect', 'save', 'restore', 'translate', 'scale', 'clearRect'].includes(k)) return (...a) => { calls.push([k, ...a]); };
            return undefined;
        },
        set(_, k, v) { calls.push(['set', k, v]); return true; },
    });
    return { width: 0, height: 0, getContext: () => ctx, calls, addEventListener: vi.fn(), parentElement: {} };
}

const SEG_W = 2048, SEG_H = 1152, SEAM = 240;

function makeFakePixi() {
    const apps = [];
    const loaded = new Map();
    class Application {
        constructor() {
            this.stage = new FakeContainer();
            this.canvas = makeFakeCanvas();
            this.screen = { width: 1600, height: 900 };
            this.destroyed = false;
            this.ticker = { fns: [], add(fn) { this.fns.push(fn); }, remove(fn) { const i = this.fns.indexOf(fn); if (i >= 0) this.fns.splice(i, 1); } };
            apps.push(this);
        }
        // qmap.js 把 #map-canvas 传进来：记下，_qmapBindInput 在它上面绑 pointerdown
        init(opts) { if (opts && opts.canvas) this.canvas = opts.canvas; return Promise.resolve(); }
        destroy() { this.destroyed = true; }
    }
    const assets = {
        load: vi.fn((url) => { if (!loaded.has(url)) loaded.set(url, { url, width: SEG_W, height: SEG_H }); return Promise.resolve(loaded.get(url)); }),
        get: (url) => loaded.get(url) || null,
    };
    const Texture = { from: (src) => ({ from: src, width: src && src.width, height: src && src.height }), EMPTY: { width: 0, height: 0 } };
    return { PIXI: { Application, Container: FakeContainer, Graphics: FakeGraphics, Sprite: FakeSprite, Text: FakeText, TextStyle: FakeTextStyle, Assets: assets, Texture }, apps, loaded };
}

// ==================== 加载 ====================

function loadQmap() {
    const fp = makeFakePixi();
    // mapChapter.js / qchapter.js（2026-12-23 层间边界光效）：qmap 帧循环调 _qchapterTick → _qchapterSync →
    // _qchapterEdgeGlow 建光带；逻辑层 checkChapterEdge / updateExploration / checkLandmarkProximity 也随之真实接线
    // src/combat/EnemyThreatTiers.js（§11 2026-12-23）：压制档位纯函数，挂 window.EnemyThreatTiers 供 makeNameTag 分色（与 index.html 同序，先于 qmap.js）
    const { Game, sandbox } = loadRealGame({ files: ['src/combat/EnemyThreatTiers.js', 'map.js', 'mapChapter.js', 'qchapter.js'] });
    // （2026-12-29 qmap 拆分 TODO L107）：qmap-core/input/sect/actors 四文件已进 loadRealGame 默认清单，
    // 不需要也不允许再传 'qmap.js'（旧单体已退役）
    // loadRealGame 的 PIXI 是空桩：qmap.js 守卫已过（typeof PIXI !== 'undefined'），运行时读 sandbox.PIXI——换成完整的
    Object.assign(sandbox.PIXI, fp.PIXI);
    const mapCanvas = makeFakeCanvas();
    //    const mapCanvas = makeFakeCanvas();
    // qchapter.js::_qchapterBuild 用 canvas.parentElement 做宿主（querySelectorAll 清 .q-landmark 等）+ 建 DOM 标牌
    // （q-chapter-title 需要 setAttribute / innerHTML / classList / appendChild / querySelector）。给假宿主 / 假元素补上
    const fakeHost = { querySelectorAll: () => [], querySelector: () => null, appendChild: () => {} };
    mapCanvas.parentElement = fakeHost;
    const mkEl = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, dataset: {},
        setAttribute() {}, remove() {}, appendChild(c) { return c; }, querySelector: () => null, textContent: '', innerHTML: '' });
    sandbox.document = { getElementById: (id) => (id === 'map-canvas' ? mapCanvas : null), createElement: mkEl };
    sandbox.window = sandbox;
    // sizes.js 的顶层 const 不是 context 属性（词法声明留在 vm 的全局词法环境里），脚本内可见、宿主不可见——从这里取
    const SIZES = vm.runInContext('SIZES', sandbox);
    return { Game, sandbox, mapCanvas, pixi: fp, SIZES };
}

/** 造实例：最小逻辑层状态 + map.js 真实原型 */
function mkGame(Game, over = {}) {
    const g = createGameInstance(Game);
    g.metadata = { mapBackgrounds: [{ type: 'xianxia-mountain', name: '寒雪山脉' }], realmSkills: [] };
    g.persistentState = { currentBackgroundIndex: 0, mapZone: 0, player: { gender: '男', realm: { currentRealm: 0 }, hp: 100, maxHp: 100, energy: 50, maxEnergy: 100 } };
    g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null, enemies: [] };
    g.addBattleLog = vi.fn(); g.updateUI = vi.fn();
    g.getSpawnX = () => -108;
    g.createPreGeneratedEnemies = vi.fn();      // map.js 的刷怪（把 sceneMonsters 变成立绘）；这里只断言被调
    g.onPlayerZoneChanged = vi.fn(() => []);
    Object.assign(g, over);
    return g;
}

const flush = () => new Promise(r => setTimeout(r, 0));
/** 建一个完整的 env 并把场景建好 */
const buildScene = async () => { const env = loadQmap(); const g = mkGame(env.Game); g.initMapScene(); await flush(); await flush(); return { ...env, g }; };

/** mapLayer = stage 最后一个子节点；[bg, hero, ...enemies]（雾层 / mask 已删：接缝在资产侧 seam_fix.py 处理） */
const layers = (env) => env.pixi.apps[0].stage.children.at(-1).children;

describe('qmap.js · initMapScene → buildScene', () => {
    it('能建出场景（不抛 ReferenceError）：壳同步存在 → 异步就绪；输入绑定 / 刷怪 / ticker 到位', async () => {
        const errors = [];
        const origErr = console.error; console.error = (...a) => { errors.push(a.join(' ')); };
        try {
            const env = loadQmap();
            const g = mkGame(env.Game);
            g.initMapScene();
            // 同步部分：mapScene 句柄立刻存在（restoreMapScene 依赖）、player 壳在出生点
            expect(g.mapScene).toBeTruthy();
            expect(g.mapScene.isSceneReady).toBe(false);
            expect(g.mapScene.player.position.x).toBe(-108);
            await flush(); await flush();
            expect(errors.filter(e => /is not defined|地图背景加载失败|qart\.js/.test(e))).toEqual([]);
            expect(g.mapScene.isSceneReady).toBe(true);
            expect(env.mapCanvas.addEventListener).toHaveBeenCalledWith('pointerdown', expect.any(Function));
            expect(g.createPreGeneratedEnemies).toHaveBeenCalledTimes(1);
            expect(env.pixi.apps[0].ticker.fns).toHaveLength(1);
        } finally { console.error = origErr; }
    });

    it('壳的句柄形状（逻辑层 map.js 读的字段）', async () => {
        const { g, SIZES } = await buildScene();
        const B = SIZES.MAP_HALF_WIDTH;
        const m = g.mapScene;
        for (const k of ['engine', 'camera', 'canvas', 'container', 'player', 'scene', 'enemies', 'obstacles', 'particleSystems']) expect(m, k).toHaveProperty(k);
        expect(typeof m.engine.dispose).toBe('function');
        expect(typeof m.scene.remove).toBe('function');
        expect(typeof m.scene.pick).toBe('function');
        expect(m.GROUND_Y).toBe(SIZES.GROUND_Y);
        expect(m.PLAYER_HEIGHT).toBe(SIZES.PLAYER_HEIGHT);
        expect(m.PLAYER_BOUNDARY).toBe(B);
        expect(m.FLY_SPEED).toBe(SIZES.FLY_SPEED);
        expect(m.DOUBLE_CLICK_THRESHOLD).toBe(SIZES.DOUBLE_CLICK_THRESHOLD);
        // 玩家 y = 地面 + 身高
        expect(m.player.position.y).toBe(SIZES.GROUND_Y + SIZES.PLAYER_HEIGHT);
    });

    it('坐标映射：总宽 = 3×2048 − 2×240 = 5664，pxPerUnit = 5664 / (2×117)；速度 / 交互距离按角色身高换算', async () => {
        const { g, SIZES, sandbox } = await buildScene();
        const B = SIZES.MAP_HALF_WIDTH;
        const art = sandbox.QArt.MAP_ART['xianxia-mountain'];
        const totalW = 3 * SEG_W - 2 * SEAM;
        expect(totalW).toBe(5664);
        const ppu = totalW / (B * 2);
        expect(g.mapScene.pxPerUnitX).toBeCloseTo(ppu, 9);
        expect(g.mapScene.pxPerUnitZ).toBeCloseTo((SEG_H * art.walk.yMax - SEG_H * art.walk.yMin) / (B * 2), 9);
        expect(g.mapScene.minimapCamera.totalW).toBe(totalW);
        expect(g.mapScene.minimapTheme).toBe(art.minimap);
        const heroNear = SEG_H * art.heroH.near;
        expect(g.mapScene.WALK_CLICK_SPEED).toBeCloseTo(heroNear * 2.5 / ppu, 9);
        expect(g.mapScene.RUN_CLICK_SPEED).toBeCloseTo(g.mapScene.WALK_CLICK_SPEED * 2.4, 9);
        expect(g.mapScene.FLY_CLICK_SPEED).toBe(g.mapScene.RUN_CLICK_SPEED);
        expect(g.mapScene.WALK_SPEED).toBeCloseTo(g.mapScene.WALK_CLICK_SPEED * 0.25, 9);
        expect(g.mapScene.RUN_SPEED).toBeCloseTo(g.mapScene.WALK_CLICK_SPEED * 0.5, 9);
        const heroUnits = heroNear / ppu;
        expect(g.mapScene.COLLISION_THRESHOLD).toBeCloseTo(heroUnits * 0.8, 9);
        expect(g.mapScene.DETECTION_RANGE).toBeCloseTo(heroUnits * 2.5, 9);
        expect(g.mapScene.FLY_COLLISION_THRESHOLD).toBeCloseTo(heroUnits * 1.5, 9);
    });

    it('背景三段拼接：sprite 位置 0 / 1808 / 3616；无 mask（交叉淡化在纹理 alpha 里，PixiJS 8 的 mask 走 stencil 不做渐变）', async () => {
        const env = await buildScene();
        const [bg, hero] = layers(env);
        expect(bg.children).toHaveLength(3);
        const step = SEG_W - SEAM;
        expect(bg.children.map(s => s.position.x)).toEqual([0, step, 2 * step]);
        // 淡化在资产侧做进 WebP 的 alpha（seam_fix.py），运行时不能再挂 mask——v8 的 sprite.mask 是 stencil，alpha 渐变会被变成硬切
        for (const s of bg.children) { expect(s.mask).toBeNull(); expect(s.children).toHaveLength(0); }
        expect(layers(env)[1]).toBe(hero);
        expect(env.sandbox.QArt.MAP_ART['xianxia-mountain']).not.toHaveProperty('seam');
        // 英雄：阴影 + 立绘
        expect(hero.children).toHaveLength(2);
        expect(hero.children[1].anchor).toBeTruthy();
    });

    it('scene.remove(model)：从 mapScene.enemies 移除对应项；没有 _qmap 标志的对象忽略', async () => {
        const { g } = await buildScene();
        const info = { id: 'snow_wolf', name: '雪狼' };
        const model = { _qmap: true, metadata: { info } };
        g.mapScene.enemies.push({ model });
        g.mapScene.enemies.push({ model: { _qmap: true, metadata: { info: { id: 'other' } } } });
        g.mapScene.scene.remove({});                                // 没有 _qmap：忽略
        expect(g.mapScene.enemies).toHaveLength(2);
        g.mapScene.scene.remove(model);                              // 没注册到渲染 Map 的 info：不抛，只摘数组
        expect(g.mapScene.enemies).toHaveLength(1);
        expect(g.mapScene.enemies[0].model.metadata.info.id).toBe('other');
    });

    // ==================== S8.2 地图跑动程序动画（battle-presentation.md §十八） ====================
    // 假时钟推 animateMapScene：ticker.fns 直调（deltaMS=16ms/帧）；heroSprite = layers[1].children[1]
    const tickN = (env, n, t0, ms) => {
        let t = (t0 || 1000);
        for (let i = 0; i < n; i++) {
            env.pixi.apps[0].ticker.fns.forEach(fn => fn({ deltaMS: ms || 16, lastTime: t }));
            t += (ms || 16);
        }
    };
    it('S8.2 跑动起伏 ±4.5% + 前倾 4°：移动中 sprite.rotation 前倾恒定 + 起伏峰值达新幅度', async () => {
        const E = await buildScene(); const env = E, g = E.g;
        g.isMoving = true; g.movementMode = 'run';
        const hero = layers(env)[1];
        const sprite = hero.children[1];
        const hh = 176;                                // 固定 z 下 heroHeight 定值（SIZES.PLAYER_HEIGHT）
        let maxY = 0, minRot = Infinity;
        for (let i = 0; i < 60; i++) {                 // 60 帧 ≈ 960ms ≥ 一个步频周期
            tickN(env, 1, 1000 + i * 16);
            maxY = Math.max(maxY, Math.abs(sprite.y));
            minRot = Math.min(minRot, sprite.rotation);
        }
        expect(maxY).toBeGreaterThanOrEqual(hh * 0.035);   // ±4.5% sin 采样峰值 ≥ 3.5%
        expect(minRot).toBeLessThanOrEqual(-0.04);         // 前倾 4°（facing=1 → rotation 负 = 顺时针前倾）
    });
    it('S8.2 步频横向舒缩：移动中 scale.x 波动 ≥±1.5%（±2% 目标的采样下限），落步尘土 Graphics 进 fx 层', async () => {
        const E = await buildScene(); const env = E, g = E.g;
        const hero = layers(env)[1];
        const sprite = hero.children[1];
        g.isMoving = true; g.movementMode = 'run';
        tickN(env, 1);                                  // 先走一帧：让 tick 写入布局基准 scale
        const k0 = sprite.scale.y;                     // scale.y 每帧恒定 = 布局基准（波动只在 scale.x）
        g.isMoving = true; g.movementMode = 'run';
        let minSx = Infinity, maxSx = -Infinity, dustSeen = false;
        for (let i = 0; i < 100; i++) {
            tickN(env, 1, 1000 + i * 16);
            minSx = Math.min(minSx, sprite.scale.x);
            maxSx = Math.max(maxSx, sprite.scale.x);
            if (hero.children.some(c => c.ops && c.ops.some(op => op[0] === "ellipse"))) dustSeen = true;
        }
        expect(maxSx - minSx).toBeGreaterThanOrEqual(k0 * 0.03);   // ±1.5% 采样下限
        expect(dustSeen, "落步尘土已绘制").toBe(true);
    });

    it('animateMapScene：每帧把玩家 x 交给逻辑层 onPlayerZoneChanged（刷不刷由 map.js 决定）；小地图每 6 帧刷一次；不在战斗 / 壳不在时安全', async () => {
        const { g } = await buildScene();
        g.renderMiniMap = vi.fn();
        g._qmapUpdateEnemyBars = vi.fn();
        g.mapScene.player.position.x = 30;
        const ticker = () => ({ deltaMS: 16, lastTime: 1000 });
        for (let i = 0; i < 12; i++) g.animateMapScene(ticker());
        expect(g.onPlayerZoneChanged).toHaveBeenCalledTimes(12);
        expect(g.onPlayerZoneChanged).toHaveBeenLastCalledWith(30);
        expect(g.renderMiniMap).toHaveBeenCalledTimes(2);            // 第 6、12 帧
        expect(g._qmapUpdateEnemyBars).toHaveBeenCalledTimes(12);
        // 没有 mapScene：直接 return，不碰逻辑层
        const saved = g.mapScene; g.mapScene = null;
        g.onPlayerZoneChanged.mockClear();
        expect(() => g.animateMapScene(ticker())).not.toThrow();
        expect(g.onPlayerZoneChanged).not.toHaveBeenCalled();
        g.mapScene = saved;
    });

    it('animateMapScene：每 6 帧调一次 checkSceneMonsterCollision（关注目标随位置变化，2026-12-19 玩家 report：站着不动怪走开也要自动收）；战斗中不跑', async () => {
        const { g } = await buildScene();
        g.renderMiniMap = vi.fn();
        g._qmapUpdateEnemyBars = vi.fn();
        g.onPlayerZoneChanged = vi.fn(() => []);
        g.checkSceneMonsterCollision = vi.fn();
        const ticker = () => ({ deltaMS: 16, lastTime: 1000 });
        for (let i = 0; i < 12; i++) g.animateMapScene(ticker());
        expect(g.checkSceneMonsterCollision).toHaveBeenCalledTimes(2);   // 第 6、12 帧
        g.transientState.battle.inBattle = true;
        g.checkSceneMonsterCollision.mockClear();
        for (let i = 0; i < 6; i++) g.animateMapScene(ticker());
        expect(g.checkSceneMonsterCollision).not.toHaveBeenCalled();
        g.transientState.battle.inBattle = false;
    });

    it('地图缺少 Q 版资源：用 MAP_ART_FALLBACK 兜底 + console.warn，不抛', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const errors = []; const origErr = console.error; console.error = (...a) => errors.push(a.join(' '));
        try {
            const env = loadQmap();
            const g = mkGame(env.Game);
            g.metadata.mapBackgrounds = [{ type: 'no-such-map', name: '不存在的地图' }];
            g.initMapScene();
            await flush(); await flush();
            expect(warn).toHaveBeenCalledWith('[qmap] 地图缺少 Q 版资源，暂用', 'Images/qstyle/map-snow-1.webp', '兜底:', 'no-such-map');
            expect(g.mapScene.isSceneReady).toBe(true);
            expect(errors).toEqual([]);
        } finally { console.error = origErr; warn.mockRestore(); }
    });

    it('SEAM_OVERLAP 常量回归：源码里必须有定义（步 6 曾切丢；2026-12-29 拆分后归 qmap-core.js）', () => {
        const src = readFileSync(new URL('../../qmap-core.js', import.meta.url), 'utf8');
        expect(src).toMatch(/const SEAM_OVERLAP\s*=\s*240;/);
        // 定义 + 注释 + makeMapper/buildScene 各处引用；删 mask 后从 7 降到 6（2026-12-20）
        expect([...src.matchAll(/\bSEAM_OVERLAP\b/g)].length).toBeGreaterThanOrEqual(6);
    });
});

// ==================== 敌人头顶名字牌 + 关注环（L2 ② 删除常驻敌人面板后，名字必须画在地图上）====================
describe('qmap.js · _qmapSpawnEnemy / _qmapSetFocusEnemy：头顶名字牌 + 关注环', () => {
    const WOLF = { id: 'snow_wolf', name: '雪原狼', level: 3, hp: 30, maxHp: 30, uid: 1, position: { x: 0, z: 0 } };
    const ELITE = { id: 'snow_wolf', name: '冰原熊', level: 5, hp: 80, maxHp: 80, uid: 2, isElite: true, position: { x: 5, z: 5 } };
    const BOSS = { id: 'kirin', name: '麒麟', level: 10, hp: 500, maxHp: 500, uid: 3, isBoss: true, position: { x: 9, z: 9 } };

    /** 建场景 + 刷怪（registerObstacle 打桩），返回 env */
    const spawn = async (list) => {
        const env = await buildScene();
        const { g } = env;
        g.registerObstacle = vi.fn();
        for (const info of list) g._qmapSpawnEnemy(info, true);
        return env;
    };

    it('每只怪的容器里有血条 + 名字牌「名字 Lv.N」+ 关注环（默认隐藏）；名字颜色 BOSS 金 / 精英浅黄 / 普通白', async () => {
        const { g, pixi } = await spawn([WOLF, ELITE, BOSS]);
        const containers = pixi.apps[0].stage.children.at(-1).children.filter(c => c._kind === undefined && c.children.some(k => k._kind === 'nameTag'));
        const tagOf = (name) => containers.map(c => c.children.find(k => k._kind === 'nameTag')).find(t => t.text.startsWith(name));
        expect(tagOf('雪原狼').text).toBe('雪原狼 Lv.3');
        expect(tagOf('冰原熊').text).toBe('冰原熊 Lv.5');
        expect(tagOf('麒麟').text).toBe('麒麟 Lv.10');
        expect(tagOf('雪原狼').style.fill).toBe(0xffffff);
        expect(tagOf('冰原熊').style.fill).toBe(0xfff59d);
        expect(tagOf('麒麟').style.fill).toBe(0xffd54f);
        // 字体：页面 @font-face 的资源圆体 + 墨色描边（和 Q 版贴纸字一致）
        expect(tagOf('雪原狼').style.fontFamily).toContain('Resource Han Rounded CN');
        expect(tagOf('雪原狼').style.stroke).toEqual({ color: 0x3e2723, width: 4, join: 'round' });
        // 关注环：每只怪一个，默认隐藏
        const rings = containers.flatMap(c => c.children.filter(k => k._kind === 'focusRing'));
        expect(rings).toHaveLength(3);
        expect(rings.every(r => r.visible === false)).toBe(true);
        // 血条仍在（名字牌在血条上方，由 animateMapScene 定位）
        expect(containers.every(c => c.children.some(k => k.ops && k.ops.length > 0))).toBe(true);
        expect(g.registerObstacle).toHaveBeenCalledTimes(3);
    });

    // ---- §11 感知层（2026-12-23）：压制档位换色——equal 原色不动，warning 黄 / danger 红+⚠ / skull 红+☠ ----
    it('§11 名字牌分色：info._threatTier 驱动——equal 保持 BOSS 金 / 精英黄 / 普通白，warning 黄、danger 红+⚠、skull 红+☠', async () => {
        const equalWolf = { ...WOLF, uid: 11, _threatTier: 'equal' };
        const warnWolf = { ...WOLF, name: '黄狼', uid: 12, _threatTier: 'warning' };
        const dangerBear = { ...ELITE, uid: 13, _threatTier: 'danger' };
        const skullBoss = { ...BOSS, uid: 14, _threatTier: 'skull' };
        const goldBoss = { ...BOSS, name: '金麒麟', uid: 15, _threatTier: 'equal' };
        const { g, pixi } = await spawn([equalWolf, warnWolf, dangerBear, skullBoss, goldBoss]);
        const containers = pixi.apps[0].stage.children.at(-1).children.filter(c => c._kind === undefined && c.children.some(k => k._kind === 'nameTag'));
        const tagOf = (name) => containers.map(c => c.children.find(k => k._kind === 'nameTag')).find(t => t.text.startsWith(name));
        // equal：压制不抢 BOSS/精英/普通的基础色
        expect(tagOf('雪原狼').text).toBe('雪原狼 Lv.3');
        expect(tagOf('雪原狼').style.fill).toBe(0xffffff);
        expect(tagOf('金麒麟').style.fill).toBe(0xffd54f);
        // warning：黄；danger/skull：红 + 标记后缀（压过 BOSS/精英色——压制信息优先级最高）
        expect(tagOf('黄狼').style.fill).toBe(0xfff176);
        expect(tagOf('黄狼').text).toBe('黄狼 Lv.3');
        expect(tagOf('冰原熊').style.fill).toBe(0xff8a80);
        expect(tagOf('冰原熊').text).toContain('⚠');
        expect(tagOf('麒麟 Lv.10').text).toContain('☠');
        expect(tagOf('麒麟 Lv.10').style.fill).toBe(0xff5252);
        // 无 _threatTier（旧调用方 / tier 模块没加载）→ 原色兜底，不抛
        const legacy = { ...WOLF, name: '旧狼', uid: 15 };
        g._qmapSpawnEnemy(legacy, true);
        const old = pixi.apps[0].stage.children.at(-1).children
            .filter(c => c._kind === undefined && c.children.some(k => k._kind === 'nameTag'))
            .map(c => c.children.find(k => k._kind === 'nameTag'))
            .find(t => t.text.startsWith('旧狼'));
        expect(old.style.fill).toBe(0xffffff);
    });

    it('_qmapSetFocusEnemy：设为关注目标后 animateMapScene 画出金色环 + 名字放大；换目标 / 置空时旧环隐藏；重复设同一只返回 false', async () => {
        const { g, pixi } = await spawn([WOLF, ELITE]);
        const layer = pixi.apps[0].stage.children.at(-1);
        const entryOf = (info) => { for (const c of layer.children) { const t = c.children.find(k => k._kind === 'nameTag'); if (t && t.text.startsWith(info.name)) return { container: c, tag: t, ring: c.children.find(k => k._kind === 'focusRing') }; } return null; };
        const wolf = entryOf(WOLF), bear = entryOf(ELITE);
        const ticker = () => ({ deltaMS: 16, lastTime: 1000 });
        g.animateMapScene(ticker());
        expect(wolf.ring.visible).toBe(false);
        expect(wolf.tag.scale.x).toBe(1);

        expect(g._qmapSetFocusEnemy(WOLF)).toBe(true);
        expect(g._qmapSetFocusEnemy(WOLF)).toBe(false);                // 同一只：无变化
        g.animateMapScene(ticker());
        expect(wolf.ring.visible).toBe(true);
        const strokeColors = wolf.ring.ops.filter(op => op[0] === 'stroke').map(op => op[1] && op[1].color);
        expect(strokeColors).toContain(0xffd54f);                        // 金色环
        expect(strokeColors).toContain(0x3e2723);                        // 深色垫底
        expect(strokeColors.filter(c => c === 0xffd54f)).toHaveLength(2);   // 外环 + 内环两道金
        expect(wolf.tag.scale.x).toBeCloseTo(1.18, 5);
        expect(bear.ring.visible).toBe(false);
        expect(bear.tag.scale.x).toBe(1);
        // 名字牌在血条上方
        const wolfBar = wolf.container.children.find(k => k !== wolf.tag && k !== wolf.ring && k.ops && k.ops.some(o => o[0] === 'rect'));
        expect(wolf.tag.y).toBeLessThan(wolfBar.y);

        expect(g._qmapSetFocusEnemy(ELITE)).toBe(true);
        g.animateMapScene(ticker());
        expect(wolf.ring.visible).toBe(false);
        expect(bear.ring.visible).toBe(true);

        expect(g._qmapSetFocusEnemy(null)).toBe(true);
        g.animateMapScene(ticker());
        expect(bear.ring.visible).toBe(false);
        expect(bear.tag.scale.x).toBe(1);
        // 不在地图上的 info 对象：等同取消关注（state.enemies 查不到）；已是空关注时返回 false（无变化）
        expect(g._qmapSetFocusEnemy({ name: '不存在' })).toBe(false);
        expect(g._qmapSetFocusEnemy(WOLF)).toBe(true);
        expect(g._qmapSetFocusEnemy({ name: '不存在' })).toBe(true);   // 有关注 → 换成不存在的 = 取消
        expect(g._qmapSetFocusEnemy(null)).toBe(false);
    });

    it('_qmapPickEnemy：屏幕坐标 → 命中立绘包围盒（脚底往上一个身高、宽 0.7 立绘宽）；没立绘的怪按身高一半宽；点空白 / 没场景返回 null', async () => {
        const { g, pixi } = await spawn([WOLF, ELITE]);
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const entryOf = (info) => { for (const c of layer.children) { const t = c.children.find(k => k._kind === 'nameTag'); if (t && t.text.startsWith(info.name)) return c; } return null; };
        const wolfC = entryOf(WOLF);
        expect(wolfC).toBeTruthy();
        // 把怪的脚底 (container.position) 经 mapLayer 变换到屏幕坐标
        const toScreen = (lx, ly) => ({ x: lx * layer.scale.x + layer.position.x, y: ly * layer.scale.y + layer.position.y });
        const feet = toScreen(wolfC.position.x, wolfC.position.y);
        const mid = toScreen(wolfC.position.x, wolfC.position.y - 40);       // 身体中段
        const miss = toScreen(wolfC.position.x + 400, wolfC.position.y - 40);
        expect(g._qmapPickEnemy(feet.x, feet.y - 2)).toBe(WOLF);
        expect(g._qmapPickEnemy(mid.x, mid.y)).toBe(WOLF);
        expect(g._qmapPickEnemy(feet.x, feet.y + 30)).toBeNull();              // 脚底以下（阴影）不算
        expect(g._qmapPickEnemy(miss.x, miss.y)).toBeNull();
        expect(g._qmapPickEnemy(-50, -50)).toBeNull();                          // 画面外
        const saved = g.mapScene; g.mapScene = null;
        expect(g._qmapPickEnemy(feet.x, feet.y)).toBeNull();                    // 没场景
        g.mapScene = saved;
    });

    it('_qmapEnemyCardAnchor：返回怪的「名字牌顶部中点再往上 6px」的屏幕坐标；和 _qmapPickEnemy 互逆（锚点正下方一个名字牌高 + 6 落在命中盒边缘）；不在地图上的 info → null', async () => {
        const { g, pixi } = await spawn([WOLF, ELITE]);
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const toScreen = (lx, ly) => ({ x: lx * layer.scale.x + layer.position.x, y: ly * layer.scale.y + layer.position.y });
        const wolfC = layer.children.find(c => c.children.some(k => k._kind === 'nameTag' && k.text.startsWith(WOLF.name)));
        const tag = wolfC.children.find(k => k._kind === 'nameTag');
        const a = g._qmapEnemyCardAnchor(WOLF);
        const expected = toScreen(wolfC.position.x, wolfC.position.y + tag.y - tag.height * tag.scale.y - 6);
        expect(a.x).toBeCloseTo(expected.x, 5);
        expect(a.y).toBeCloseTo(expected.y, 5);
        // 锚点在名字牌上方：比脚底高一个身高 + 名字牌
        const feet = toScreen(wolfC.position.x, wolfC.position.y);
        expect(a.y).toBeLessThan(feet.y - 20);
        expect(g._qmapEnemyCardAnchor(ELITE)).toBeTruthy();
        expect(g._qmapEnemyCardAnchor({ name: 'not on map' })).toBeNull();
        expect(g._qmapEnemyCardAnchor(null)).toBeNull();
    });

    it('输入：canvas 绑 pointermove / pointerleave；鼠标移到怪身上 → game.hoverEnemy(info)，移开 → unhoverEnemy()；点怪 = selectEnemy 且不移动玩家，点空白 = deselectEnemy', async () => {
        const { g, mapCanvas, sandbox } = await spawn([WOLF, ELITE]);
        sandbox.game = g;                                                      // 输入处理器读 window.game（沙箱里 window === sandbox）
        const listeners = {};
        for (const [ev, fn] of mapCanvas.addEventListener.mock.calls) listeners[ev] = fn;
        expect(typeof listeners.pointermove).toBe('function');
        expect(typeof listeners.pointerleave).toBe('function');
        expect(typeof listeners.pointerdown).toBe('function');
        const hover = vi.fn(), unhover = vi.fn(), select = vi.fn(), deselect = vi.fn();
        Object.assign(g, { hoverEnemy: hover, unhoverEnemy: unhover, selectEnemy: select, deselectEnemy: deselect });
        // 让 _qmapPickEnemy 可预测：直接桩掉（命中算法在上一个用例里测）
        let picked = WOLF;
        g._qmapPickEnemy = vi.fn(() => picked);
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        listeners.pointermove({ clientX: 100, clientY: 200 });
        expect(hover).toHaveBeenCalledWith(WOLF);
        listeners.pointermove({ clientX: 100, clientY: 200 });
        expect(hover).toHaveBeenCalledTimes(1);                                 // 同一只怪内移动：不重复调
        picked = ELITE;
        listeners.pointermove({ clientX: 300, clientY: 200 });
        expect(hover).toHaveBeenLastCalledWith(ELITE);
        picked = null;
        listeners.pointermove({ clientX: 300, clientY: 200 });
        expect(unhover).toHaveBeenCalledTimes(1);
        listeners.pointermove({ clientX: 300, clientY: 200 });
        expect(unhover).toHaveBeenCalledTimes(1);                               // 空白上继续移动：不重复调
        picked = WOLF;
        listeners.pointermove({ clientX: 100, clientY: 200 });
        listeners.pointerleave();
        expect(unhover).toHaveBeenCalledTimes(2);
        // 点怪：选中、不走 handleMouseClick（不移动）
        g.handleMouseClick = vi.fn();
        const before = hover.mock.calls.length;
        listeners.pointerdown({ clientX: 100, clientY: 200 });
        expect(select).toHaveBeenCalledWith(WOLF);
        expect(g.handleMouseClick).not.toHaveBeenCalled();
        expect(hover).toHaveBeenCalledTimes(before + 1);                       // 点的同时也当悬停（触屏没有 hover，点一下要能显示卡）
        // 点空白：取消选中 + 正常移动
        picked = null;
        listeners.pointerdown({ clientX: 900, clientY: 500 });
        expect(deselect).toHaveBeenCalledTimes(1);
        expect(g.handleMouseClick).toHaveBeenCalledTimes(1);
        // 战斗中：不悬停、不选中、不移动
        picked = WOLF;
        g.transientState.battle.inBattle = true;
        const h = hover.mock.calls.length, u = unhover.mock.calls.length;
        listeners.pointermove({ clientX: 100, clientY: 200 });
        listeners.pointerdown({ clientX: 100, clientY: 200 });
        listeners.pointerleave();
        expect(hover).toHaveBeenCalledTimes(h);
        expect(unhover).toHaveBeenCalledTimes(u);
        expect(select).toHaveBeenCalledTimes(1);
        expect(g.handleMouseClick).toHaveBeenCalledTimes(1);
        g.transientState.battle.inBattle = false;
    });

    it('键盘：战斗中只认技能键（Escape 由 game.js 的 keydown 接管 = 关闭战斗弹窗，不是停自动战斗的入口——那是跨战斗的开关，退出一场不该关）；原来 switch 里战斗中 Escape → stopAutoBattle 的死分支（被前面的 return 挡住）已删', async () => {
        const { g } = await spawn([WOLF]);
        const stopAB = vi.fn(), stopAP = vi.fn();
        Object.assign(g, { stopAutoBattle: stopAB, stopAutoPlay: stopAP, movePlayerTo: vi.fn() });
        const mk = (key) => ({ key, preventDefault: vi.fn() });
        g.transientState.battle.inBattle = true;
        g.handleKeyPress(mk('Escape'));
        g.handleKeyPress(mk('d'));
        expect(stopAB).not.toHaveBeenCalled();
        expect(g.movePlayerTo).not.toHaveBeenCalled();                        // 战斗中 WASD 不动
        const src = readFileSync(new URL('../../qmap-actors.js', import.meta.url), 'utf8');
        expect(src).not.toMatch(/case 'Escape': if \(this\.transientState\.battle\.inBattle\)/);   // 死分支别再回来
    });

    it('被关注的怪从地图移除（scene.remove）后 focus 清空，animateMapScene 不碰已销毁的环', async () => {
        const { g, pixi } = await spawn([WOLF]);
        const layer = pixi.apps[0].stage.children.at(-1);
        const model = g.mapScene.enemies[0].model;
        expect(g._qmapSetFocusEnemy(WOLF)).toBe(true);
        g.mapScene.scene.remove(model);
        expect(layer.children.some(c => c.children && c.children.some(k => k._kind === 'focusRing'))).toBe(false);
        const ticker = () => ({ deltaMS: 16, lastTime: 1000 });
        expect(() => g.animateMapScene(ticker())).not.toThrow();
        expect(g._qmapSetFocusEnemy(null)).toBe(false);                // 已经被清空
    });

    it('createPreGeneratedEnemies 重建全部怪时 focus 也清空', async () => {
        const { g, Game } = await spawn([WOLF]);
        expect(g._qmapSetFocusEnemy(WOLF)).toBe(true);
        Game.prototype.createPreGeneratedEnemies.call(g);           // mkGame 把它 mock 掉了，这里调真实实现
        expect(g._qmapSetFocusEnemy(null)).toBe(false);
    });

    // ==================== S8.4b 跑动姿势图 + dustFx 崩溃修复（2026-12-28 用户 report）====================
    // 本 describe 内的假时钟推帧（与上面 S8.2 段的 tickN 同款，跨 describe 不可见所以复制一份）
    const tick = (E, n, t0) => {
        let t = (t0 || 1000);
        for (let i = 0; i < n; i++) { E.pixi.apps[0].ticker.fns.forEach(fn => fn({ deltaMS: 16, lastTime: t })); t += 16; }
    };

    it('S8.4b 崩溃回归：尘土 Graphics 被销毁后，animateMapScene 的 dustFx 推进不抛 TypeError', async () => {
        const E = await buildScene(); const { g } = E;
        g.isMoving = true; g.movementMode = 'run';
        tick(E, 1, 1000);                                // 落一撮尘土进 dustFx
        // 模拟进战斗 / 重建场景：mapLayer（含尘土 Graphics）整体销毁
        E.pixi.apps[0].stage.children.at(-1).destroy({ children: true });
        // 新场景的 ticker 帧：残留尘土条目不许炸（旧代码在 e.g.scale.set 上抛 TypeError）
        expect(() => g.animateMapScene({ deltaMS: 16, lastTime: 1016 })).not.toThrow();
        expect(() => g.animateMapScene({ deltaMS: 16, lastTime: 1032 })).not.toThrow();
    });

    it('S8.4b 两帧跑动循环：移动中 run/idle 姿势图按步频交替（脚步交替感），停下停在 idle；run 图随场景预加载', async () => {
        const E = await buildScene(); const { g } = E;
        const sprite = layers(E)[1].children[1];
        // 移动：采样 40 帧（≈一个以上步频周期），run 姿势图与 idle 图都应出现（两帧循环 = 触地姿 ↔ 过渡姿）
        g.isMoving = true; g.movementMode = 'run';
        const seen = new Set();
        for (let i = 0; i < 40; i++) {
            tick(E, 1, 1000 + i * 16);
            seen.add(sprite.texture.url);
        }
        expect([...seen].some(u => u.includes('-run-')), '跑动中出现 run 姿势图').toBe(true);
        expect([...seen].some(u => !u.includes('-run-')), '跑动中出现 idle 过渡姿').toBe(true);
        // 建场景时同性别 5 档 run 图全部预加载
        expect(E.pixi.loaded.has('Images/qstyle/male-1-run-cut.webp')).toBe(true);
        expect(E.pixi.loaded.has('Images/qstyle/male-5-run-cut.webp')).toBe(true);
        // 停下：稳定在 idle（不再有 run）
        g.isMoving = false;
        const seenStop = new Set();
        for (let i = 0; i < 10; i++) {
            tick(E, 1, 2000 + i * 16);
            seenStop.add(sprite.texture.url);
        }
        expect([...seenStop].every(u => u.includes('male-1-cut.webp') && !u.includes('-run-')), '停下回 idle').toBe(true);
    });
});

// ==================== 宗门传送门（2026-12-22：DOM 传送阵节点退役 → 场景层 PIXI 光门，点门开世界地图）====================
describe('qmap.js · _qmapSectGateSync / _qmapSectGatePick：宗门右边界蓝色光门', () => {
    /** 宗门图 env（mkGame 覆盖 metadata：type = sect） */
    const buildSect = async () => {
        const env = loadQmap();
        const g = mkGame(env.Game, {
            metadata: { mapBackgrounds: [{ type: 'sect' }], realmSkills: [], sect: { nearRange: 5, features: [] } },
        });
        g.initMapScene();
        await flush(); await flush();
        return { ...env, g };
    };
    const findGate = (layer) => layer.children.find(c => c.children && c.children.some(k => k.text === '世界地图'));

    it('宗门图每帧驱动建出门：底座 wrap 压扁 0.62（贴地自旋）+ 门体 + 名牌「世界地图」+ 2 光点；x = 右边界 B−6（和野外门同一套 x 几何）', async () => {
        const { g, pixi, SIZES } = await buildSect();
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const gate = findGate(layer);
        expect(gate, '宗门场景应有光门容器').toBeTruthy();
        const B = SIZES.MAP_HALF_WIDTH;
        const ppu = g.mapScene.pxPerUnitX;
        const baseWrap = gate.children[0];
        expect(baseWrap.position.x).toBeCloseTo((B - 6 + B) * ppu, 6);   // 世界 x = B−6 → 层内 (x+B)×ppu
        expect(baseWrap.scale.y).toBeCloseTo(0.62, 6);                   // 先转后压 = 贴地（qchapter.js 同款）
        expect(gate.children.filter(k => k.ops && k.ops.length > 0).length).toBe(2);   // 2 颗光点已绘制（其余 ops 为空）
        const door = gate.children.find(k => k.texture);
        expect(door.visible).toBe(false);                                // 纹理未到：门体隐藏（只剩名牌）
        expect(gate.zIndex).toBeCloseTo(baseWrap.position.y - 1, 6);     // 参与人物 / 怪的 y 排序
    });

    it('底座 / 门体贴图到达（QFacing.loadTex）→ 显示并按逻辑单位定尺寸（防 EMPTY 占位天文数字 scale）；门底边踩光圈前弧', async () => {
        const { g, pixi } = await buildSect();
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });              // 首帧：发起 loadTex
        await flush(); await flush();                                    // 假 Assets.load resolve → texReady
        g.animateMapScene({ deltaMS: 16, lastTime: 1016 });              // 次帧：设定尺寸 + 显示
        const layer = pixi.apps[0].stage.children.at(-1);
        const gate = findGate(layer);
        const ppu = g.mapScene.pxPerUnitX;
        const door = gate.children.find(k => k.texture);
        expect(door.visible).toBe(true);
        expect(door.height).toBeCloseTo(19 * ppu, 6);                    // PORTAL_HEIGHT = 19
        expect(door.width).toBeCloseTo(19 * ppu * 546 / 900, 6);         // 门体贴图 546×900 等比
        const base = gate.children[0].children[0];
        expect(base.visible).toBe(true);
        expect(base.width).toBeCloseTo(10 * ppu, 6);                     // PORTAL_DIAMETER = 10
        expect(door.position.y - gate.children[0].position.y).toBeCloseTo(10 * ppu * 0.16, 6);   // 门底踩光圈前弧
    });

    it('点击判定：门中心命中 → true、远处 miss；野外图不建门；pointerdown 接线（门 → showMapSelectionPanel）', async () => {
        const { g, pixi, mapCanvas } = await buildSect();
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const gate = findGate(layer);
        const baseWrap = gate.children[0];
        mapCanvas.width = 1280; mapCanvas.height = 800;
        mapCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 800 });
        // pick 换算：lx = (clientX − layer.position.x) / layer.scale.x → 门中心 client = lx×scale + pos
        const cx = baseWrap.position.x * layer.scale.x + layer.position.x;
        const cy = baseWrap.position.y * layer.scale.y + layer.position.y;
        expect(g._qmapSectGatePick(cx, cy)).toBe(true);
        expect(g._qmapSectGatePick(cx + 2000, cy)).toBe(false);
        // 野外（mkGame 默认 xianxia-mountain）：animate 后没有「世界地图」名牌
        const wild = await buildScene();
        wild.g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const wlayer = wild.pixi.apps[0].stage.children.at(-1);
        expect(findGate(wlayer)).toBeUndefined();
        // 接线源码契约（2026-12-29 拆分后按文件归属）：宗门门命中 → 打开世界地图面板，点击不吃行走
        const inputSrc = readFileSync(new URL('../../qmap-input.js', import.meta.url), 'utf8');
        const sectSrc = readFileSync(new URL('../../qmap-sect.js', import.meta.url), 'utf8');
        const actorsSrc = readFileSync(new URL('../../qmap-actors.js', import.meta.url), 'utf8');
        expect(inputSrc).toMatch(/game\._qmapSectGatePick\(e\.clientX, e\.clientY\)/);
        expect(inputSrc).toMatch(/_qmapSectGatePick[\s\S]{0,200}showMapSelectionPanel/);
        expect(actorsSrc).toMatch(/_qmapSyncSectLayer\(\);[\s\S]{0,200}_qmapSectGateSync/);   // 每帧驱动
        expect(sectSrc).toMatch(/P\._qmapSectGateSync = function/);
    });

    // 2026-12-25 玩家 report（退出秘境回宗门 TypeError: Cannot read properties of null）：sectGateFx 是
    // 模块级变量、门物件挂在 mapLayer 里——重建场景（退出战斗 restoreMapScene → initMapScene）时旧 mapLayer
    // 销毁连着门一起销毁，但 sectGateFx 还指着已销毁对象 → 每帧 sync 跳过重建分支，直接对销毁 sprite
    // 设 texture / scale.set 崩。野外门（qchapter.js）同款问题当年就修过（_qchapterBuild 开头 portalFx = null），
    // 宗门门漏了。契约：旧门销毁 → 下一帧 sync 幂等重建新门（不崩、名牌回来）。
    it('重建场景（旧门随 mapLayer 销毁）→ 下一帧 sync 幂等重建新门，不对已销毁对象设属性（2026-12-25 退出秘境崩溃）', async () => {
        const { g, pixi } = await buildSect();
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });              // 建出门
        const layer0 = pixi.apps[0].stage.children.at(-1);
        const gate0 = findGate(layer0);
        expect(gate0).toBeTruthy();
        // 重建场景：buildScene 里 mapLayer.destroy({children:true}) 连门销毁 → 新 mapLayer 挂到 stage
        g.initMapScene();
        await flush(); await flush();
        g.animateMapScene({ deltaMS: 16, lastTime: 1100 });              // 下一帧 sync：必须重建而不是用陈旧引用
        const layer1 = pixi.apps[0].stage.children.at(-1);
        expect(layer1).not.toBe(layer0);
        const gate1 = findGate(layer1);
        expect(gate1, '新场景里应重建出新门').toBeTruthy();
        expect(gate1).not.toBe(gate0);                                   // 是新物件，不是陈旧引用
        // 重建后的门几何正常（名牌 / 底座 wrap 就位），后续帧不抛
        expect(() => g.animateMapScene({ deltaMS: 16, lastTime: 1120 })).not.toThrow();
    });
});

// ==================== 层间边界光效（2026-12-23：非首章左 / 非末章右贴光带 + 上升光点——「路在延伸」的视觉暗示）====================
describe('qchapter.js · _qchapterEdgeGlow：层间边界光效', () => {
    /** 多章野外图 env：给 xianxia-mountain 配 3 章（zones 给最小骨架，_qchapterSync 只读 name / tint） */
    const buildChapters = async (over = {}) => {
        const env = loadQmap();
        const g = mkGame(env.Game, {
            metadata: {
                mapBackgrounds: [{ type: 'xianxia-mountain', name: '寒雪山脉' }],
                realmSkills: [],
                mapChapters: {
                    'xianxia-mountain': [
                        { name: '山脚', zones: [[], [], []] },
                        { name: '山腰', zones: [[], [], []] },
                        { name: '山顶', zones: [[], [], []] },
                    ],
                },
            },
        });
        Object.assign(g, over);
        g.initMapScene();
        await flush(); await flush();
        return { ...env, g };
    };
    /** 找光带 wrap：mapLayer 里 zIndex = 999999（1e6−1）的容器，按 position.x 大小分左 / 右 */
    const findGlow = (layer) => layer.children.filter(c => c.zIndex === 999999);
    /** 左右分侧：FakeContainer 没有 width getter → layer.width 是 undefined，用光带 x 本身分（左 ≈ 0，右 ≈ 5500+） */
    const side = (glows, pick) => glows.find(w => pick(w.position.x));

    it('首章（idx=0）：只建右侧暖金光带（深入），左侧不建（村口传送门处不加，用户要求）；右带贴死卷轴右端点（2026-12-24 用户「提示线没有靠边」）', async () => {
        const { g, pixi, SIZES } = await buildChapters();
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const glows = findGlow(layer);
        expect(glows).toHaveLength(2);                                   // 首建一次建 left+right 两个 wrap
        const right = side(glows, x => x > 3000);
        const left = glows.find(w => w.position.x <= 3000);
        expect(right).toBeTruthy();
        expect(left.visible).toBe(false);                                // 左侧建了但不亮（首章）
        // 右光带右缘 = 卷轴右端点（mapper.totalW = 3×2048−2×240 = 5664）：x = 5664 − 带宽；带宽 ≈ 1.2×ppu（≥18）
        const ppu = g.mapScene.pxPerUnitX;
        const totalW = 3 * 2048 - 2 * 240;
        const wpx = Math.max(18, ppu * 1.2);
        expect(right.position.x).toBeCloseTo(totalW - wpx, 6);
        expect(right.position.x + wpx).toBeCloseTo(totalW, 6);           // 右缘贴死端点，不再内缩 6 单位
        // 光带已画（3 条竖条模拟柔边）+ 3 颗光点已画
        expect(right.children[0].ops.some(([op]) => op === 'rect')).toBe(true);
        expect(right.children.slice(1).filter(m => m.ops.some(([op]) => op === 'circle'))).toHaveLength(3);
    });

    it('中段章（idx=1）：左右两侧都亮——左冷蓝（返回）/ 右暖金（深入）；光点每帧推进（位置随时间变化）', async () => {
        const { g, pixi } = await buildChapters();
        g.persistentState.mapChapter = { 'xianxia-mountain': 1 };
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const [left, right] = findGlow(layer);
        expect(left.visible).toBe(true);
        expect(right.visible).toBe(true);
        // 两侧都画了光带
        for (const w of [left, right]) expect(w.children[0].ops.some(([op]) => op === 'rect')).toBe(true);
        // 光点动画推进：再驱动几帧，光点位置应变化
        const before = left.children.slice(1).map(m => m.position.y);
        for (let i = 0; i < 6; i++) g.animateMapScene({ deltaMS: 16, lastTime: 1016 + i * 16 });
        const after = left.children.slice(1).map(m => m.position.y);
        expect(after.some((y, i) => Math.abs(y - before[i]) > 0.5)).toBe(true);
    });

    it('末章（idx=2）：只亮左侧（返回），右侧不亮（地图间传送门处不加，用户要求）；BOSS 未除 → 右光带保持隐藏', async () => {
        const { g, pixi } = await buildChapters();
        g.persistentState.mapChapter = { 'xianxia-mountain': 2 };
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const glows = findGlow(layer);
        const right = side(glows, x => x > 3000);
        expect(right).toBeTruthy();                                      // 首建帧建过
        expect(right.visible).toBe(false);                               // 末章右不亮
        // BOSS 已除（isChapterBossKilled 打桩 true）→ 末章右侧仍然不亮（传送门处不加是按章位判断，不是按锁定态）
        g.isChapterBossKilled = () => true;
        g.animateMapScene({ deltaMS: 16, lastTime: 1100 });
        expect(right.visible).toBe(false);
    });

    it('单章图 / 宗门：不建光效（chapterOf → null，_qchapterSync 短路）；锁定态（BOSS 未除）切章后重画为灰', async () => {
        // 单章（默认 mkGame 无 mapChapters → count 1）：野外图驱动后没有 zIndex 1e6-1 的容器
        const wild = await buildScene();
        wild.g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const wlayer = wild.pixi.apps[0].stage.children.at(-1);
        expect(findGlow(wlayer)).toEqual([]);
        // 宗门
        const env = loadQmap();
        const sg = mkGame(env.Game, {
            metadata: { mapBackgrounds: [{ type: 'sect' }], realmSkills: [], sect: { nearRange: 5, features: [] } },
        });
        sg.initMapScene();
        await flush(); await flush();
        sg.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const slayer = env.pixi.apps[0].stage.children.at(-1);
        expect(findGlow(slayer)).toEqual([]);
        // 锁定 → 解锁重画：中段章先以 BOSS 未除画（_locked=true），达标后重画（光带 ops 变化）
        const { g, pixi } = await buildChapters();
        g.persistentState.mapChapter = { 'xianxia-mountain': 1 };
        g.isChapterBossKilled = () => false;
        g.animateMapScene({ deltaMS: 16, lastTime: 1000 });
        const layer = pixi.apps[0].stage.children.at(-1);
        const [, right] = findGlow(layer);
        const opsLocked = JSON.stringify(right.children[0].ops);
        g.isChapterBossKilled = () => true;
        g.animateMapScene({ deltaMS: 16, lastTime: 1100 });
        const opsUnlocked = JSON.stringify(right.children[0].ops);
        expect(opsUnlocked).not.toBe(opsLocked);                         // 锁定灰 → 暖金：重画了
    });
});

// ==================== 背景段图加载失败不黑屏（2026-12-24 玩家 report「退出副本后宗门背景变黑」）====================
// 旧逻辑：Promise.all 任一段图 loadTex 失败（qfacing.loadTex catch → null，且失败结果永久缓存在 texCache）→
// initMapScene 的 then 里 segTexes.some(t => !t) → console.error + return → buildScene 不执行、isSceneReady 恒 false，
// 画布只剩 pixi 底色 #0b1a14（黑）。且 texCache 永久缓存 null，之后每次 initMapScene 都是黑屏——「有时黑」= 首次偶发失败。
describe('qmap.js · 背景段图加载失败兜底（玩家 report：退出副本后宗门背景变黑）', () => {
    it('某一段背景加载失败：用已到的段兜底建场景（不 return 黑屏），isSceneReady 置 true', async () => {
        const env = loadQmap();
        // 拦 Assets.load：map-snow-2.webp 永远失败（模拟断网 / 图片缺失）
        const orig = env.pixi.PIXI.Assets.load;
        env.pixi.PIXI.Assets.load = (url) => (/map-snow-2\.webp$/.test(url) ? Promise.reject(new Error('net fail')) : orig(url));
        const g = mkGame(env.Game);
        g.initMapScene();
        await flush(); await flush();
        expect(g.mapScene.isSceneReady, '一段失败也要建出场景').toBe(true);
    });

    it('失败的段重试一次成功 → 用真图（重试不缓存失败结果）', async () => {
        const env = loadQmap();
        let fail = true;
        const orig = env.pixi.PIXI.Assets.load;
        env.pixi.PIXI.Assets.load = (url) => (/map-snow-2\.webp$/.test(url) && fail ? Promise.reject(new Error('net fail')) : orig(url));
        const g = mkGame(env.Game);
        g.initMapScene();
        await flush(); await flush();
        expect(g.mapScene.isSceneReady).toBe(true);
        // 重建场景（退出副本 restoreMapScene 会再走 initMapScene）：这次网络好了
        fail = false;
        g.mapScene = null;
        g.initMapScene();
        await flush(); await flush();
        expect(g.mapScene.isSceneReady).toBe(true);
        const layer = env.pixi.apps[env.pixi.apps.length - 1].stage.children.at(-1).children;
        // layers(env) = [bg, hero, ...enemies]：bg 容器里 3 段 sprite 都有纹理
        const bgSprites = layer[0].children;
        expect(bgSprites.filter(sp => sp.texture && sp.texture.url && !sp.texture.url.includes('snow-1')).length).toBeGreaterThanOrEqual(2);
    });

    it('全部段图都失败：纯色兜底也建场景（可玩 > 好看），不黑屏', async () => {
        const env = loadQmap();
        const orig = env.pixi.PIXI.Assets.load;
        env.pixi.PIXI.Assets.load = (url) => (/map-snow-\d\.webp$/.test(url) ? Promise.reject(new Error('net fail')) : orig(url));
        const g = mkGame(env.Game);
        g.initMapScene();
        await flush(); await flush();
        expect(g.mapScene.isSceneReady, '全失败也要可玩').toBe(true);
    });
});

