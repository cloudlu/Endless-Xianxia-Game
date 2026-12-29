/**
 * 加载真实的 2D 战斗表现层（qart / qfacing / qbar + battle2d.js，可选追加 battle2d-fx.js / battle2d-ui.js）
 * 到一个带**记录式假 PIXI**的 vm 沙箱里，让 vitest 能真的跑 createBattleScene → app.init → 纹理 → 角色。
 *
 * 与 loadRealGame 的区别：loadRealGame 的 PIXI 是空占位（只够让「PIXI 未加载则跳过」的守卫通过）；
 * 这里的 FakeGraphics / FakeContainer / FakeSprite 记录绘图调用、parent / children 关系、destroy，
 * 能断言「画了什么」「挂在谁下面」「什么时候销毁」。元素级 DOM（#battle-scene-container 等）也用同一个
 * FakeContainer 实现，所以「飘字 appendChild 到容器」可以和 PIXI 子节点用同一套断言。
 *
 * 用法：
 *   const env = loadBattle2d({ frameMs: 50 });   // 默认加载 index.html 里成组出现的三件：qart / qfacing / qbar + battle2d.js + battle2d-fx.js + battle2d-ui.js
 *   seedArt(env);  const game = mkGame(env.Game);  game.createBattleScene();  await env.flushAll();
 *
 * 三个 battle2d*.js 都是挂在 EndlessCultivationGame.prototype 上的浏览器全局脚本（没有 import 面），且彼此依赖：
 * battle2d-fx.js / battle2d-ui.js 用 battle2d.js 建的 window.B2D；battle2d.js 反过来在 createBattleScene 里调
 * battle2d-ui.js 的 _b2dBuildSkillButtons / showBattleTooltip / hideBattleTooltip。所以默认三件一起加载（与 index.html 一致），
 * 「被测」与「依赖」的区分只体现在测试文件名上（docs/开发流程.md §9）。只测 battle2d-fx.js 的纯绘图时可以传 files: ['battle2d-fx.js']。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');

// ==================== 记录式假 PIXI ====================

// position / scale 是带 set(x,y) 的点对象（对应 Pixi 的 ObservablePoint / Point）
export class FakePoint {
    constructor(owner, key) { this.owner = owner; this.key = key; }
    get x() { return this.owner[this.key + 'x']; }
    set x(v) { this.owner[this.key + 'x'] = v; }
    get y() { return this.owner[this.key + 'y']; }
    set y(v) { this.owner[this.key + 'y'] = v; }
    set(x, y) { this.owner[this.key + 'x'] = x; this.owner[this.key + 'y'] = y === undefined ? x : y; return this; }
    copyFrom(p) { this.owner[this.key + 'x'] = p.x; this.owner[this.key + 'y'] = p.y; return this; }
}
function withPoints(o) { o._px = 0; o._py = 0; o._sx = 1; o._sy = 1; o.position = new FakePoint(o, '_p'); o.scale = new FakePoint(o, '_s'); return o; }

export class FakeGraphics {
    constructor() {
        this.ops = []; this.alpha = 1; this.visible = true; this.destroyed = false; this.parent = null; this.children = [];
        withPoints(this);
        this._tint = undefined; this._rot = 0;
    }
    get x() { return this._px; }
    set x(v) { this._px = v; }
    get y() { return this._py; }
    set y(v) { this._py = v; }
    get tint() { return this._tint; }
    set tint(v) { this._tint = v; }
    get rotation() { return this._rot; }
    set rotation(v) { this._rot = v; }
    // 链式绘图 API：只记录调用
    _chain(name) { return (...a) => { this.ops.push([name, ...a]); return this; }; }
    get rect() { return this._chain('rect'); }
    get circle() { return this._chain('circle'); }
    get ellipse() { return this._chain('ellipse'); }
    get moveTo() { return this._chain('moveTo'); }
    get lineTo() { return this._chain('lineTo'); }
    get quadraticCurveTo() { return this._chain('quadraticCurveTo'); }
    get closePath() { return this._chain('closePath'); }
    get fill() { return this._chain('fill'); }
    get stroke() { return this._chain('stroke'); }
    clear() { this.ops.length = 0; return this; }
    on() { }   // Graphics 也支持事件（Pixi）；测试桩不需要真的派发
    destroy() { this.destroyed = true; }
    removeFromParent() { if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; } }
}

export class FakeContainer extends FakeGraphics {
    addChild(...cs) { for (const c of cs) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.push(c); } }
    addChildAt(c, i) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.splice(i, 0, c); }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; }
    removeChildren(...cs) { const list = cs.length ? cs : this.children.slice(); list.forEach(c => this.removeChild(c)); return list; }
    get firstChild() { return this.children[0] || null; }
}

export class FakeSprite extends FakeContainer {
    constructor(tex) { super(); this.texture = tex || null; this.anchor = { x: 0, y: 0, set(x, y) { if (typeof x === 'number') this.x = x; if (typeof y === 'number') this.y = y; } }; this.tint = 0xffffff; this.eventMode = 'auto'; this._h = {}; }
    get width() { return this.texture ? this.texture.width : 0; }
    get height() { return this.texture ? this.texture.height : 0; }
    on(ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); }
    emit(ev) { (this._h[ev] || []).forEach(f => f()); }
}

function makeFakePixi() {
    const apps = [];
    const texLoaded = [];
    class Application {
        constructor() { this.stage = new FakeContainer(); this.renderer = { width: 800, height: 600 }; this.destroyed = false; this.renderCount = 0; this.ticker = { add(fn) { (this._fns = this._fns || []).push(fn); } }; apps.push(this); }
        async init(opts) { this.opts = opts; }
        resize() { }
        render() { this.renderCount++; }
        destroy(removeCanvas) { this.destroyed = true; this.destroyRemoveCanvas = removeCanvas; }
    }
    return {
        apps, texLoaded,
        PIXI: {
            Application,
            Graphics: FakeGraphics,
            Container: FakeContainer,
            Sprite: FakeSprite,
            Assets: { load: (url) => { texLoaded.push(url); return Promise.resolve({ width: 300, height: 900, url }); } }
        }
    };
}

// ==================== 沙箱 ====================

/**
 * @param {object} [opts]
 * @param {number} [opts.frameMs=100]   每次 Date.now() 推进的时间（battle2d*.js 用它算动画进度）
 * @param {RegExp|null} [opts.failUrls] 匹配的图片 URL 加载失败（模拟断网 / 图片缺失）——Assets.load reject，和真实 PixiJS 一致
 * @param {RegExp|null} [opts.holdUrls]  匹配的图片 URL 延迟到达（模拟慢网）——load 挂起直到 env.releaseHeld()；测「场景就绪是否等了这张图」
 * @param {string[]} [opts.files]       额外加载的根目录脚本（在 battle2d-ui.js 之后）
 * @param {boolean}     [opts.eventManager] 注入最小 pub/sub eventManager（battle2d-ui.js 的模块级 battle:skill 监听用）
 * @returns {{ Game: Function, sandbox: object, flushRaf: () => void, flushTimers: () => void, flushAll: () => Promise<void>,
 *            apps: object[], texLoaded: string[], els: Record<string, object>, clock: {now:number} }}
 */
export function loadBattle2d({ frameMs = 100, failUrls = null, holdUrls = null, files = [], eventManager: withEventManager = false } = {}) {
    const { PIXI, apps, texLoaded } = makeFakePixi();
    if (failUrls) {
        const orig = PIXI.Assets.load;
        PIXI.Assets.load = (url) => (failUrls.test(url) ? Promise.reject(new Error('net::ERR_CONNECTION_REFUSED ' + url)) : orig(url));
    }
    // holdUrls：匹配的 URL 「在网络上」——load 返回挂起的 promise，直到 env.releaseHeld() 才 resolve（模拟慢网：场景其他纹理到了、这几张还没到）
    const held = [];
    if (holdUrls) {
        const orig = PIXI.Assets.load;
        PIXI.Assets.load = (url) => {
            if (!holdUrls.test(url)) return orig(url);
            texLoaded.push(url);
            return new Promise((resolve) => held.push(() => resolve({ width: 300, height: 900, url })));
        };
    }
    const releaseHeld = () => { const fns = held.splice(0); fns.forEach(fn => fn()); return fns.length; };
    const clock = { now: 1700000000000 };
    const FakeDate = class FakeDate extends Date {
        constructor(...args) { if (args.length === 0) super(clock.now); else super(...args); }
        static now() { const t = clock.now; clock.now += frameMs; return t; }
    };
    const rafQueue = [];
    const timerQueue = [];
    const els = {};
    const mkEl = (id) => {
        const e = new FakeContainer();
        e.id = id; e.classList = { add() {}, remove() {} }; e.style = {}; e.textContent = ''; e.innerHTML = '';
        e.appendChild = (c) => { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = e; e.children.push(c); return c; };
        e.removeChild = (c) => { const i = e.children.indexOf(c); if (i >= 0) e.children.splice(i, 1); c.parentNode = null; return c; };
        e.remove = () => { if (e.parentNode) e.parentNode.removeChild(e); };
        e.contains = (c) => e.children.includes(c);
        return e;
    };
    ['battle-scene-container', 'battle-modal', 'enemy-info-panel', 'battle-scene-title'].forEach(id => { els[id] = mkEl(id); });
    const body = mkEl('body');
    const document = {
        getElementById: (id) => els[id] || (body.children.find(c => c.id === id)) || null,
        createElement: (tag) => { const e = mkEl('created-' + Math.random().toString(36).slice(2)); e.tagName = tag; return e; },
        body
    };
    class EndlessCultivationGame { }
    const sandbox = {
        EndlessCultivationGame, PIXI, document,
        // 地图坐标基准（与 sizes.js 一致）：_b2dLoadBg 在没有 map.js::getZoneBounds 时用它算段分界
        SIZES: { MAP_HALF_WIDTH: 117, PLAYER_BOUNDARY: 117 },
        requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
        cancelAnimationFrame: () => {},
        console, Date: FakeDate, Math, JSON, performance: { now: () => FakeDate.now() },
        setTimeout: (fn) => { timerQueue.push(fn); return timerQueue.length; },
        clearTimeout: () => {},
        addEventListener: () => {}, removeEventListener: () => {},
    };
    sandbox.window = sandbox; sandbox.globalThis = sandbox; sandbox.__rafQueue = rafQueue; sandbox.__timerQueue = timerQueue;
    // eventManager 选项：最小 pub/sub（on / off / emit），用于 battle2d-ui.js 模块级监听（S2 技能名横幅）。
    // 默认不注入——保持「没有 eventManager」的旧行为；测试需要时 load({ eventManager: true })
    if (withEventManager) {
        const listeners = new Map();
        sandbox.eventManager = {
            on: (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return fn; },
            off: (name, fn) => { listeners.get(name)?.delete(fn); },
            emit: (name, data) => { for (const fn of (listeners.get(name) || [])) fn({ name, data, timestamp: Date.now(), canceled: false }); },
            __listeners: listeners,
        };
    }
    const ctx = vm.createContext(sandbox);
    // 脚本顺序与 index.html 一致：qart / qfacing / qbar 在 battle2d 之前，然后 battle2d.js → battle2d-anim.js → battle2d-combat.js（2026-12-29 拆分）→ battle2d-fx.js → battle2d-ui.js
    for (const f of ['qart.js', 'qfacing.js', 'qbar.js', 'battle2d.js', 'battle2d-anim.js', 'battle2d-combat.js', 'battle2d-fx.js', 'battle2d-ui.js', ...files]) vm.runInContext(read(f), ctx, { filename: f });
    const Game = vm.runInContext('EndlessCultivationGame', ctx);
    const flushRaf = () => { let g = 0; while (rafQueue.length && g++ < 200) { const cbs = rafQueue.splice(0, rafQueue.length); cbs.forEach(cb => cb()); } };
    const flushTimers = () => { let g = 0; while (timerQueue.length && g++ < 200) { const fns = timerQueue.splice(0, timerQueue.length); fns.forEach(fn => fn()); } };
    const flushAll = async () => { for (let i = 0; i < 16; i++) { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); flushTimers(); flushRaf(); } };
    return { Game, sandbox, flushRaf, flushTimers, flushAll, apps, texLoaded, els, clock, releaseHeld, heldCount: () => held.length };
}

/** 造一个带真实原型、但没有跑构造函数的游戏实例（状态 / metadata 用最小集；over 可覆盖敌人 / 灵宠 / 境界 / 性别） */
export function mkGame(Game, over = {}) {
    const g = Object.create(Game.prototype);
    g.audioSystem = { playSound: () => { } };
    g.transientState = {
        battle: { inBattle: false, battleMode: 'single', selectedTargetIndex: 0 },
        enemy: over.enemy || { name: '雪原狼', id: 'snow_wolf', hp: 30, maxHp: 30, energy: 0, maxEnergy: 100, isBoss: false, isElite: false, isFlying: false, position: { x: 10, z: 0, y: 0 }, level: 1 },
        pets: over.pets || [],
        sceneMonsters: []
    };
    g.persistentState = {
        currentBackgroundIndex: over.bgIndex || 0,
        player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100, realm: { currentRealm: 0 }, defenseActive: false, shieldValue: 0, settings: {} }
    };
    // S3：已装备技能（projectile 飞行物要预热技能图标）。over.skills = { equipped: { attack: 'a', … }, levels: {…} }，配合 over.realmSkills
    if (over.skills) g.persistentState.player.skills = over.skills;
    g._user = { gender: over.gender || '男', username: '测试' };
    if (over.realm !== undefined) g.persistentState.player.realm.currentRealm = over.realm;
    g.metadata = {
        mapBackgrounds: [
            { type: 'xianxia-mountain', name: '仙侠山峰' }, { type: 'xianxia-beach', name: '仙侠海滩' },
            { type: 'xianxia-desert', name: '仙侠沙漠' }, { type: 'xianxia-forest', name: '仙侠森林' },
            { type: 'xianxia-cave', name: '仙侠洞穴' }, { type: 'xianxia-heaven', name: '仙侠仙境' }, { type: 'xianxia-volcano', name: '仙侠火山' }
        ],
        ...(over.realmSkills ? { realmSkills: over.realmSkills } : {})
    };
    g.getActualStats = () => ({ attack: 10, defense: 5, speed: 10, luck: 5, maxHp: 100, maxEnergy: 100, accuracy: 0.9, dodgeRate: 0.1, criticalRate: 0.05, critDamage: 0, tenacity: 0 });
    g.getEnemyActualStats = () => ({ attack: 7, defense: 2, speed: 12, luck: 0, maxHp: 30, accuracy: 0.95, dodgeRate: 0.15, criticalRate: 0, critDamage: 0, tenacity: 0 });
    g.logs = [];
    g.addBattleLog = (s) => g.logs.push(s);       // 原 vi.fn()：工具层不依赖 vitest，需要断言日志时在测试里覆盖
    return g;
}

/**
 * 往沙箱里的 QArt 注入两张测试地图 + 两只测试怪（真实表有 10 张地图 / 89 只怪，测试只需要最小集）。
 * facing === null：显式清空朝向表，模拟"没有 ART_FACING 的旧数据"；undefined：保持 qfacing.js 的真实表
 */
export function seedArt(env, facing) {
    const Q = env.sandbox.QArt;
    Q.ENEMY_ART = { snow_wolf: 'Images/qstyle/enemy-xuelang-cut.webp', eagle_demon: 'Images/qstyle/enemy-yingyao-cut.webp' };
    Q.MAP_ART = {
        'xianxia-mountain': { segments: ['m0.webp', 'm1.webp', 'm2.webp'] },
        'xianxia-beach': { segments: ['b0.webp', 'b1.webp', 'b2.webp'] }
    };
    if (facing === null) env.sandbox.QFacing.ART_FACING = {};
    else if (facing) env.sandbox.QFacing.ART_FACING = facing;
}

/** 建场景并等到就绪（createBattleScene 是异步的：app.init → 纹理 → 角色） */
export async function setupScene(env, game, enemyArg) {
    game.createBattleScene(enemyArg);
    await env.flushAll();
    const b3d = game.battleScene;
    return { ...env, game, b3d, st: b3d && b3d._b2dState };
}
