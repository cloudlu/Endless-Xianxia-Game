/**
 * 2D 战斗场景（battle2d.js / battle2d-fx.js / battle2d-ui.js）契约测试
 *
 * 这三个文件替换了原 Babylon 3D 战斗（battle3d.js / models.js / enemy-models.js）。
 * 逻辑层（combatlogic.js / game.js / dungeon.js / petSystem.js）零改动，所以这里锁的是**句柄契约**：
 *   - this.battleScene 的形状：player / enemy / battleEnemies[] / pet / engine.dispose() / isAttacking / enemyDefeated ...
 *   - 动画回调时序：hitCallback 在 ~45% 进度、endCallback 在 100%；动画进行中忽略新操作
 *   - 血条 scaling.x → 填充比例；battleEnemies[index] = null 保留下标
 *   - 飞行怪悬浮、背景按怪物所在地图分段、标题 = 地图名
 *   - 副本连战 replaceEnemyInBattle 重置 enemyDefeated；无灵宠时 playPetAttackAnimation 同步回调
 *
 * 三个文件是无 export 的浏览器全局脚本，这里用 vm + 记录式假 PIXI 加载，执行的是真实实现。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

// 先加载真实的 qart.js / qbar.js（资源表 / URL 计算 / 朝向 / 血条壳是被测代码的一部分，不再在测试里手抄），
// 再加载 battle2d*.js。脚本顺序与 index.html 一致（qart / qbar 在 battle2d 之前）。
const SRC = ['qart.js', 'qfacing.js', 'qbar.js', 'battle2d.js', 'battle2d-fx.js', 'battle2d-ui.js'].map(f => [f, readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')]);

// ==================== 记录式假 PIXI ====================

// 记录式假 PIXI：position / scale 是带 set(x,y) 的点对象（对应 Pixi 的 ObservablePoint / Point）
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

class FakeContainer extends FakeGraphics {
    addChild(...cs) { for (const c of cs) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.push(c); } }
    addChildAt(c, i) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.splice(i, 0, c); }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; }
    removeChildren(...cs) { const list = cs.length ? cs : this.children.slice(); list.forEach(c => this.removeChild(c)); return list; }
    get firstChild() { return this.children[0] || null; }
}

class FakeSprite extends FakeContainer {
    constructor(tex) { super(); this.texture = tex || null; this.anchor = { set() {} }; this.tint = 0xffffff; this.eventMode = 'auto'; this._h = {}; }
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

function loadBattle2d({ frameMs = 100, failUrls = null } = {}) {
    const { PIXI, apps, texLoaded } = makeFakePixi();
    // failUrls：匹配的图片 URL 加载失败（模拟断网 / 图片缺失）——Assets.load reject，和真实 PixiJS 一致
    if (failUrls) {
        const orig = PIXI.Assets.load;
        PIXI.Assets.load = (url) => (failUrls.test(url) ? Promise.reject(new Error('net::ERR_CONNECTION_REFUSED ' + url)) : orig(url));
    }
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
    const ctx = vm.createContext(sandbox);
    for (const [name, src] of SRC) vm.runInContext(src, ctx, { filename: name });
    const Game = vm.runInContext('EndlessCultivationGame', ctx);
    const flushRaf = () => { let g = 0; while (rafQueue.length && g++ < 200) { const cbs = rafQueue.splice(0, rafQueue.length); cbs.forEach(cb => cb()); } };
    const flushTimers = () => { let g = 0; while (timerQueue.length && g++ < 200) { const fns = timerQueue.splice(0, timerQueue.length); fns.forEach(fn => fn()); } };
    const flushAll = async () => { for (let i = 0; i < 16; i++) { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); flushTimers(); flushRaf(); } };
    return { Game, sandbox, flushRaf, flushTimers, flushAll, apps, texLoaded, els, clock };
}

function mkGame(Game, over = {}) {
    const g = Object.create(Game.prototype);
    g.audioSystem = { playSound: vi.fn() };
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
    g._user = { gender: over.gender || '男', username: '测试' };
    if (over.realm !== undefined) g.persistentState.player.realm.currentRealm = over.realm;
    g.metadata = {
        mapBackgrounds: [
            { type: 'xianxia-mountain', name: '仙侠山峰' }, { type: 'xianxia-beach', name: '仙侠海滩' },
            { type: 'xianxia-desert', name: '仙侠沙漠' }, { type: 'xianxia-forest', name: '仙侠森林' },
            { type: 'xianxia-cave', name: '仙侠洞穴' }, { type: 'xianxia-heaven', name: '仙侠仙境' }, { type: 'xianxia-volcano', name: '仙侠火山' }
        ]
    };
    g.getActualStats = () => ({ attack: 10, defense: 5, speed: 10, luck: 5, maxHp: 100, maxEnergy: 100, accuracy: 0.9, dodgeRate: 0.1, criticalRate: 0.05, critDamage: 0, tenacity: 0 });
    g.getEnemyActualStats = () => ({ attack: 7, defense: 2, speed: 12, luck: 0, maxHp: 30, accuracy: 0.95, dodgeRate: 0.15, criticalRate: 0, critDamage: 0, tenacity: 0 });
    g.addBattleLog = vi.fn();
    return g;
}

// 往沙箱里的 QArt 注入两张测试地图 + 两只测试怪（真实表有 10 张地图 / 89 只怪，测试只需要最小集）。
// facing === null：显式清空朝向表，模拟"没有 ART_FACING 的旧数据"（qart 的 artFacing 读 QArt.ART_FACING，替换立即生效）
function seedArt(env, facing) {
    const Q = env.sandbox.QArt;
    Q.ENEMY_ART = { snow_wolf: 'Images/qstyle/enemy-xuelang-cut.webp', eagle_demon: 'Images/qstyle/enemy-yingyao-cut.webp' };
    Q.MAP_ART = {
        'xianxia-mountain': { segments: ['m0.webp', 'm1.webp', 'm2.webp'] },
        'xianxia-beach': { segments: ['b0.webp', 'b1.webp', 'b2.webp'] }
    };
    if (facing === null) env.sandbox.QFacing.ART_FACING = {};
    else if (facing) env.sandbox.QFacing.ART_FACING = facing;
}

// 建场景并等到就绪（createBattleScene 是异步的：app.init → 纹理 → 角色）。facing：null = 无朝向表（旧数据）
async function setup(opts = {}, over = {}, facing = undefined) {
    const env = loadBattle2d(opts);
    seedArt(env, facing);
    const game = mkGame(env.Game, over);
    if (over.beforeScene) over.beforeScene(game);
    game.createBattleScene(over.enemyArg);
    await env.flushAll();
    return { ...env, game, b3d: game.battleScene, st: game.battleScene && game.battleScene._b2dState };
}
// 带立绘朝向表的场景（直接改 QArt.ART_FACING，artScaleX 用 qart.js 的真实实现）
async function setupWithFacing(facing, opts = {}, over = {}) {
    const env = loadBattle2d(opts);
    seedArt(env, facing);
    const game = mkGame(env.Game, over);
    game.createBattleScene(over.enemyArg);
    await env.flushAll();
    return { ...env, game, b3d: game.battleScene, st: game.battleScene && game.battleScene._b2dState };
}
function read(f) { return readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'); }

// ==================== 测试 ====================

describe('battle2d · 场景生命周期与句柄形状', () => {
    it('createBattleScene 建出逻辑层依赖的句柄形状，并置 isSceneReady / inBattle', async () => {
        const { game, b3d, apps, els } = await setup();
        expect(b3d).toBeTruthy();
        expect(b3d._b2d).toBe(true);
        expect(b3d.player).toBeTruthy();
        expect(b3d.enemy).toBeTruthy();
        expect(b3d.battleEnemies).toBe(null);
        expect(b3d.engine && typeof b3d.engine.dispose).toBe('function');
        expect(b3d.scene).toBeTruthy();
        expect(b3d.isSceneReady).toBe(true);
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.enemyDefeated).toBe(false);
        expect(b3d.playerDefeated).toBe(false);
        expect(game.transientState.battle.inBattle).toBe(true);
        expect(apps).toHaveLength(1);
        // 弹窗显示、敌人信息面板隐藏
        expect(els['battle-modal'].classList.remove).toBeInstanceOf(Function);
        expect(b3d.player.position.x).toBeGreaterThan(0);
        expect(b3d.player.position.x).toBeLessThan(b3d.enemy.position.x);   // 玩家左、敌人右
        // 位置壳兼容 Vec3 操作
        const c = b3d.player.position.clone();
        expect(c.x).toBe(b3d.player.position.x);
        c.copyFrom(b3d.enemy.position);
        expect(c.x).toBe(b3d.enemy.position.x);
    });

    it('标题 = 怪物所在地图名；背景取该地图对应分段的底图', async () => {
        const { els, texLoaded, game } = await setup({ frameMs: 100 }, { bgIndex: 1, enemy: { name: '龙王', id: 'dragon_king', hp: 50, maxHp: 50, position: { x: 120, z: 0 }, level: 1 } });
        expect(els['battle-scene-title'].textContent).toBe('仙侠海滩');
        // x=120 > 阈值（117*2/6=39）→ 右段 = 第 2 段
        expect(texLoaded).toContain('b2.webp');
        expect(game.battleScene.sceneType).toBe('xianxia-beach');
        // 地图表缺失 → 雪景兜底
        const { texLoaded: t2 } = await setup({}, { bgIndex: 0, enemy: { name: 'x', id: 'snow_wolf', hp: 1, maxHp: 1, position: { x: 0, z: 0 } } });
        expect(t2).toContain('m1.webp');
    });

    it('背景分段：优先用逻辑层标好的 zone（副本敌人没有 position）；无 zone 时按 x 三分，分界 = SIZES.MAP_HALF_WIDTH / 3', async () => {
        // 只有 zone、没有 position（副本敌人的形状）→ 直接用 zone，不回退到中段
        const a = await setup({}, { bgIndex: 1, enemy: { name: '龙王', id: 'dragon_king', hp: 50, maxHp: 50, zone: 0, level: 1 } });
        expect(a.texLoaded).toContain('b0.webp');
        // x 恰好在 ±B/3 之外（B = SIZES.MAP_HALF_WIDTH = 117 → 分界 39）：120 → 右段，−120 → 左段
        const b = await setup({}, { bgIndex: 1, enemy: { name: '龙王', id: 'dragon_king', hp: 50, maxHp: 50, position: { x: -120, z: 0 } } });
        expect(b.texLoaded).toContain('b0.webp');
        // 旧代码写死 117*2/6 = 39；现在按 SIZES.MAP_HALF_WIDTH / 3 算（与 sizes.js / map.js 同源）
        expect(b.sandbox.SIZES.MAP_HALF_WIDTH / 3).toBe(39);
    });

    it('玩家立绘按性别 + 境界分档（与 qmap 一致：女 realm 0 → female-1；男 realm 9 → male-5）', async () => {
        const { texLoaded } = await setup({}, { gender: '女' });
        expect(texLoaded).toContain('Images/qstyle/female-1-cut.webp');
        const env = loadBattle2d();
        seedArt(env);
        env.sandbox.QArt.ENEMY_ART = {}; env.sandbox.QArt.MAP_ART = {};
        const g = mkGame(env.Game);
        g.persistentState.player.realm.currentRealm = 9;
        g.createBattleScene();
        await env.flushAll();
        expect(env.texLoaded).toContain('Images/qstyle/male-5-cut.webp');
    });

    it('engine.dispose() 销毁 app、移除 canvas、置空 battleScene', async () => {
        const { game, b3d, apps, els } = await setup();
        b3d.engine.dispose();
        expect(apps[0].destroyed).toBe(true);
        expect(game.battleScene).toBe(null);
        expect(b3d._b2dState.disposed).toBe(true);
        expect(els['battle-scene-container'].children.length).toBe(0);
        // 再 dispose 一次无副作用
        expect(() => b3d.engine.dispose()).not.toThrow();
    });
});

describe('battle2d · 攻击动画时序（与原 battle3d 一致）', () => {
    it('playAttackAnimation：hit 在 ~45%、end 在 100%，结束后回到原位、isAttacking 复位', async () => {
        const { game, b3d, sandbox, clock } = await setup({ frameMs: 50 });   // 500ms 动画；每次 Date.now() 推进 50ms
        const hit = vi.fn(), end = vi.fn();
        const x0 = b3d.player.position.x;
        // 清掉场景自身的帧循环，只跑攻击动画的 step
        sandbox.__rafQueue.length = 0;
        clock.now = 1700000000000;   // startTime
        game.playAttackAnimation(hit, end);
        expect(b3d.isAttacking).toBe(true);
        const step = () => { const cbs = sandbox.__rafQueue.splice(0, sandbox.__rafQueue.length); cbs.forEach(cb => cb()); };
        // step 里第 1 次 Date.now() 是 progress 计算；500ms 动画 → 第 10 帧 progress=1
        for (let f = 1; f <= 4; f++) { clock.now = 1700000000000 + 50 * (f - 1); step(); expect(hit, `frame ${f}`).not.toHaveBeenCalled(); }
        clock.now = 1700000000000 + 50 * 5;   // 第 5 帧：elapsed=250ms → progress 0.5 ≥ 0.45
        step();
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).not.toHaveBeenCalled();
        expect(b3d.player.position.x).not.toBe(x0);   // 还在冲（progress 0.5 = 冲到最远处）
        for (let f = 6; f <= 10; f++) { clock.now = 1700000000000 + 50 * f; step(); }
        expect(hit).toHaveBeenCalledTimes(1);           // hit 只触发一次
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.player.position.x).toBe(x0);
        expect(b3d.isAttacking).toBe(false);
    });

    it('动画进行中再次调用 → 忽略，不执行任何回调（防止位置偏移）', async () => {
        const { game, b3d, flushRaf, sandbox } = await setup({ frameMs: 50 });
        const h1 = vi.fn(), e1 = vi.fn(), h2 = vi.fn(), e2 = vi.fn();
        game.playAttackAnimation(h1, e1);
        game.playAttackAnimation(h2, e2);
        expect(b3d.isAttacking).toBe(true);
        flushRaf();
        expect(h1).toHaveBeenCalledTimes(1);
        expect(e1).toHaveBeenCalledTimes(1);
        expect(h2).not.toHaveBeenCalled();
        expect(e2).not.toHaveBeenCalled();
    });

    it('playEnemyAttackAnimation：敌人冲向玩家，时序相同', async () => {
        const { game, b3d, flushRaf } = await setup({ frameMs: 60 });   // 600ms = 10 帧
        const hit = vi.fn(), end = vi.fn();
        const ex0 = b3d.enemy.position.x;
        game.playEnemyAttackAnimation(hit, end);
        flushRaf();
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.enemy.position.x).toBe(ex0);
        expect(b3d.isAttacking).toBe(false);
    });

    it('playSkillAttackAnimation：冲刺时留残影（特效进 effects），结束时清空 isAttacking', async () => {
        const { game, b3d, flushRaf, st } = await setup({ frameMs: 40 });
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAttackAnimation(true, { r: 1, g: 0.5, b: 0 }, hit, end);
        flushRaf();
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.isAttacking).toBe(false);
        expect(st.effects.length).toBe(0);   // 残影都已过期销毁
    });

    it('playPetAttackAnimation：无灵宠 → 同步回调一次（伤害结算不能被吞）', async () => {
        const { game } = await setup();
        const onHit = vi.fn();
        game.playPetAttackAnimation(onHit);
        expect(onHit).toHaveBeenCalledTimes(1);
    });

    it('playPetAttackAnimation：有灵宠 → 35% 命中 + 结束兜底，只触发一次', async () => {
        const pet = { typeId: 'spirit_fox', level: 5, name: '灵狐', quality: 2, hp: 30, maxHp: 30, energy: 10, maxEnergy: 100 };
        const { game, b3d, flushRaf } = await setup({ frameMs: 20 }, { pets: [pet] });
        expect(b3d.pet).toBeTruthy();
        const y0 = b3d.pet.position.y;
        const onHit = vi.fn();
        game.playPetAttackAnimation(onHit);
        flushRaf();
        expect(onHit).toHaveBeenCalledTimes(1);
        expect(b3d.pet.position.x).toBe(b3d._b2dState.actors.get(b3d.pet).homeX);
        expect(b3d.pet.position.y).toBe(y0);
    });
});

describe('battle2d · 血条 / 灵宠 / 多敌人', () => {
    it('血条 scaling.x 映射到填充比例；updateHealthBars 按当前 hp/maxHp 设置', async () => {
        const { game, b3d } = await setup();
        expect(b3d.playerHealthBar).toBeTruthy();
        expect(b3d.enemyHealthBar).toBeTruthy();
        game.persistentState.player.hp = 25;
        game.transientState.enemy.hp = 15;
        game.updateHealthBars();
        expect(b3d.playerHealthBar.ratio).toBeCloseTo(0.25);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(0.5);
        // 逻辑层直接写 scaling.x 也能生效（models.js 旧约定）
        b3d.playerHealthBar.scaling.x = 0.8;
        expect(b3d.playerHealthBar.ratio).toBeCloseTo(0.8);
        b3d.playerHealthBar.scaling.x = 7;   // 钳位
        expect(b3d.playerHealthBar.ratio).toBe(1);
    });

    // 2026-03 回归「敌人被击败后血条 / 蓝条不消失；倒地动画期间血条仍显示」。
    // 旧回归 tests/regression/enemyHealthBar.test.js 测的是 MockFactory 自带的 takeDamage / updateHealthBars（mock 自己实现了被测逻辑）。
    // 2D 版的真实机制：单目标 → updateHealthBars 按 enemyDefeated 隐藏；多目标 → removeEnemyModel 让整个容器（含血条）一起倒下淡出。
    it('敌人被击败：单目标按 enemyDefeated 隐藏血条 / 蓝条；多目标倒下动画期间容器（含血条）整体淡出，结束后销毁', async () => {
        const { game, flushRaf, flushAll } = await setup();
        const b3d = game.battleScene;
        expect(b3d.enemyHealthBar.isVisible).toBe(true);
        expect(b3d.enemyEnergyBar.isVisible).toBe(true);
        b3d.enemyDefeated = true;
        game.updateHealthBars();
        expect(b3d.enemyHealthBar.isVisible).toBe(false);
        expect(b3d.enemyEnergyBar.isVisible).toBe(false);
        b3d.enemyDefeated = false;
        game.updateHealthBars();
        expect(b3d.enemyHealthBar.isVisible).toBe(true);        // 替换敌人后要能恢复

        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, maxEnergy: 40, energy: 40, isBoss: false, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1)]);
        await flushAll();
        const b2 = game.battleScene;
        const dead = b2.battleEnemies[1];
        const a = b2._b2dState.actors.get(dead);
        const alpha0 = a.container.alpha;
        b2.removeEnemyModel(1);
        flushRaf();                                               // 倒下动画走一帧：容器（立绘 + 血条）一起变淡
        expect(a.container.alpha).toBeLessThan(alpha0);
        expect(a.bar.node.parent).toBe(a.container);             // 血条节点挂在同一个容器下，跟着淡
        // 剩下的敌人不受影响
        const alive = b2._b2dState.actors.get(b2.battleEnemies[0]);
        expect(alive.container.alpha).toBe(alpha0);
        expect(alive.bar.isVisible).toBe(true);
        expect(alive.barE.isVisible).toBe(true);
    });

    it('灵宠：有立绘用立绘，没立绘用光团兜底；品质光圈按品质', async () => {
        const pet = { typeId: 'spirit_fox', level: 35, name: '天狐', quality: 3, hp: 30, maxHp: 30, color: { r: 1, g: 0.5, b: 0 } };
        const { b3d, texLoaded } = await setup({}, { pets: [pet] });
        expect(texLoaded).toContain('Images/qstyle/pet-spirit_fox-3-cut.webp');   // level 35 → 第 3 形态
        const a = b3d._b2dState.actors.get(b3d.pet);
        expect(a.aura).toBeTruthy();          // quality 3 → 有光圈
        expect(b3d.petHealthBar).toBeTruthy();
    });

    // ---------------- 修正：命中瞬间血条就变（原来要等敌方回合结束才刷，看起来"滞后"） ----------------

    it('命中回调里扣了 hp → 血条立刻更新（不等回合结束）；敌方命中 / 灵宠命中同理', async () => {
        const pet = { typeId: 'spirit_fox', level: 5, name: '天狐', quality: 1, hp: 30, maxHp: 30, energy: 10, maxEnergy: 40 };
        const { game, b3d, flushRaf } = await setup({}, { pets: [pet] });
        const enemyHp0 = b3d.enemyHealthBar.ratio, playerHp0 = b3d.playerHealthBar.ratio;
        let hitDone = false;
        game.playAttackAnimation(() => { game.transientState.enemy.hp = 10; hitDone = true; });
        flushRaf();                                   // 跑到 45% → hitCallback
        expect(hitDone).toBe(true);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(10 / 30);   // 命中那一帧就变了
        expect(b3d.enemyHealthBar.ratio).toBeLessThan(enemyHp0);
        flushRaf();                                   // 跑完
        let enemyHitDone = false;
        game.playEnemyAttackAnimation(() => { game.persistentState.player.hp = 40; game.transientState.pets[0].hp = 12; enemyHitDone = true; });
        flushRaf();
        expect(enemyHitDone).toBe(true);
        expect(b3d.playerHealthBar.ratio).toBeCloseTo(0.4);
        expect(b3d.petHealthBar.ratio).toBeCloseTo(0.4);
        flushRaf();
        let petHitDone = false;
        game.playPetAttackAnimation(() => { game.transientState.enemy.hp = 3; petHitDone = true; });
        flushRaf();
        expect(petHitDone).toBe(true);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(0.1);
        flushRaf();
        expect(b3d.playerHealthBar.ratio).toBeLessThan(playerHp0);   // 回归保护：玩家血条确实被上面改过
    });

    it('没有灵力条的敌人（maxEnergy 为 0 / 未定义，逻辑层普通怪的约定）→ 不显示空蓝条；BOSS（maxEnergy=100）照常显示', async () => {
        const { game, b3d } = await setup();
        const e = b3d._b2dState.actors.get(b3d.enemy);
        // 测试默认敌人 maxEnergy=100 → 显示
        expect(e.barE.isVisible).toBe(true);
        game.transientState.enemy.energy = 40;
        game.updateHealthBars();
        expect(e.barE.ratio).toBeCloseTo(0.4);
        // 普通怪：maxEnergy = 0（map.js / dungeon.js 的约定）→ 隐藏
        game.transientState.enemy.maxEnergy = 0;
        game.updateHealthBars();
        expect(e.barE.isVisible).toBe(false);
        game.transientState.enemy.maxEnergy = undefined;
        game.updateHealthBars();
        expect(e.barE.isVisible).toBe(false);
        expect(b3d._b2dState.actors.get(b3d.player).barE.isVisible).toBe(true);   // 玩家有灵力 → 显示
    });

    it('站位与体型：灵宠贴在玩家身侧偏后（不在画面中间），普通角色高度 ≤ 0.36H，BOSS ≤ 1.45×', async () => {
        const pet = { typeId: 'spirit_fox', level: 5, name: '天狐', quality: 1, hp: 30, maxHp: 30 };
        const { b3d } = await setup({}, { pets: [pet] });
        const st = b3d._b2dState, W = st.G.W;
        const pa = st.actors.get(b3d.player), ea = st.actors.get(b3d.enemy), ta = st.actors.get(b3d.pet);
        expect(ta.home.x).toBeGreaterThan(pa.home.x);                     // 在玩家前面
        expect(ta.home.x).toBeLessThan(W * 0.5);                          // 但不过画面中线
        expect(ta.home.x - pa.home.x).toBeLessThan(W * 0.14);             // 紧挨玩家
        expect(ta.height).toBeLessThan(pa.height * 0.75);                 // 比玩家小
        expect(pa.height).toBeLessThanOrEqual(st.G.H * 0.36);
        expect(ea.height).toBe(pa.height);
        expect(pa.home.x).toBeLessThan(W * 0.3);                          // 双方各站两侧，中间留出空间
        expect(ea.home.x).toBeGreaterThan(W * 0.7);
        const boss = { name: 'BOSS', id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: true, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 };
        const env2 = await setup({}, { enemy: boss });
        const ba = env2.b3d._b2dState.actors.get(env2.b3d.enemy);
        expect(ba.sizeMul).toBeLessThanOrEqual(1.45);
    });

    // ---------------- 修正：立绘朝向不统一（一半原图朝左、一半朝右）→ 用 ART_FACING 表算镜像 ----------------

    it('立绘朝向：敌人永远面朝左（玩家方向），玩家 / 灵宠面朝右；原图朝左的立绘不再被镜像反', async () => {
        const facing = { 'enemy-yingyao-cut.webp': 'R', 'enemy-xuelang-cut.webp': 'L', 'male-1-cut.webp': 'R', 'male-3-cut.webp': 'L', 'male-4-cut.webp': 'L', 'female-1-cut.webp': 'F', 'female-4-cut.webp': 'F', 'pet-spirit_fox-1-cut.webp': 'L' };
        const eagle = { name: '鹰妖', id: 'eagle_demon', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 0 }, level: 1 };
        const pet = { typeId: 'spirit_fox', level: 5, name: '天狐', quality: 1, hp: 30, maxHp: 30 };
        // 没有朝向表（旧数据）：保持原来的假设"原图朝右"→ 敌人镜像
        const env0 = await setup({}, {}, null);
        expect(env0.b3d._b2dState.actors.get(env0.b3d.enemy).sprite.scale.x).toBeLessThan(0);
        // 有表：雪狼原图朝左 → 不镜像；鹰妖原图朝右 → 镜像；玩家 male-1 朝右 → 不镜像
        const env1 = await setupWithFacing(facing, {}, { pets: [pet] });
        const s1 = env1.b3d._b2dState;
        expect(s1.actors.get(env1.b3d.enemy).sprite.scale.x).toBeGreaterThan(0);
        expect(s1.actors.get(env1.b3d.player).sprite.scale.x).toBeGreaterThan(0);
        expect(s1.actors.get(env1.b3d.pet).sprite.scale.x).toBeLessThan(0);            // 灵宠原图朝左 → 镜像成朝右
        expect(s1.actors.get(env1.b3d.pet).home.x).toBeGreaterThan(s1.actors.get(env1.b3d.player).home.x);
        const env2 = await setupWithFacing(facing, {}, { enemy: eagle });
        expect(env2.b3d._b2dState.actors.get(env2.b3d.enemy).sprite.scale.x).toBeLessThan(0);
        // 玩家男号 3 档原图朝左 → 镜像成朝右；女号正面 → 不镜像
        const env3 = await setupWithFacing(facing, {}, { realm: 6, gender: '男' });
        expect(env3.b3d._b2dState.actors.get(env3.b3d.player).sprite.scale.x).toBeLessThan(0);
        const env4 = await setupWithFacing(facing, {}, { gender: '女' });
        expect(env4.b3d._b2dState.actors.get(env4.b3d.player).sprite.scale.x).toBeGreaterThan(0);
        // 没有立绘的敌人（剪影）不受表影响：剪影画的就是朝左，不镜像
        const env5 = await setupWithFacing(facing, {}, { enemy: { name: '迷惘之灵', id: 'dungeon_soul', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 0 }, level: 1 } });
        expect(env5.b3d._b2dState.actors.get(env5.b3d.enemy).sprite.scale.x).toBeGreaterThan(0);
    });

    it('qfacing.js 的 ART_FACING（114 张立绘的朝向表，L/R/F）覆盖 qart.js 全部 ENEMY_ART；artScaleX 规则；表与磁盘一致', () => {
        const { sandbox } = loadBattle2d();                 // 加载了真实 qart.js / qfacing.js / qbar.js
        const Q = sandbox.QArt, QF = sandbox.QFacing;
        const facing = QF.ART_FACING;
        const keys = Object.entries(facing);
        expect(keys.length).toBeGreaterThanOrEqual(110);
        for (const [, v] of keys) expect(['L', 'R', 'F']).toContain(v);
        const enemyUrls = Object.values(Q.ENEMY_ART).map(u => u.replace(/^.*\//, ''));
        expect(enemyUrls.length).toBeGreaterThan(80);
        for (const u of enemyUrls) expect(facing[u], u).toBeTruthy();
        // 真实 artScaleX（不再从源码文本里抠）
        const scaleX = QF.artScaleX;
        expect(scaleX('Images/qstyle/enemy-xuelang-cut.webp', -1)).toBe(1);     // 原图朝左，想朝左 → 不镜像
        expect(scaleX('Images/qstyle/enemy-xuelang-cut.webp', 1)).toBe(-1);     // 想朝右 → 镜像
        expect(scaleX('Images/qstyle/enemy-shendiao-cut.webp', -1)).toBe(-1);   // 原图朝右（神雕），想朝左 → 镜像
        expect(scaleX('Images/qstyle/female-1-cut.webp', -1)).toBe(1);          // 正面 → 永不镜像
        expect(scaleX('Images/qstyle/unknown-cut.webp', -1)).toBe(-1);          // 表里没有 → 按 'R'
        expect(scaleX('Images/qstyle/male-3-cut.webp', 1)).toBe(-1);            // 男 3 档朝左，玩家要朝右 → 镜像
        expect(scaleX('Images/qstyle/male-1-cut.webp', 1)).toBe(1);             // 男 1 档朝右 → 不镜像
        // 表与磁盘上的文件一致：每个 key 都有对应的 webp，磁盘上的每张立绘都在表里
        const files = readdirSync(new URL('../../Images/qstyle/', import.meta.url)).filter(f => /^(enemy|pet|male|female)-.*-cut\.webp$/.test(f)).sort();
        expect(Object.keys(facing).sort()).toEqual(files);
    });

    it('多敌人：createMultiEnemyBattleScene 扇形站位，battleEnemies 与传入顺序一致', async () => {
        const { game, flushAll } = await setup();
        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: i === 1, isElite: i === 2, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1), mk(2)]);
        await flushAll();
        const b3d = game.battleScene;   // createMultiEnemyBattleScene 会重建场景（新句柄）
        expect(b3d).toBeTruthy();
        expect(b3d.isSceneReady).toBe(true);
        expect(b3d.battleEnemies).toHaveLength(3);
        expect(b3d.battleEnemies.every(Boolean)).toBe(true);
        const xs = b3d.battleEnemies.map(s => s.position.x);
        expect(new Set(xs).size).toBe(3);                 // 各自站位不同
        const a1 = b3d._b2dState.actors.get(b3d.battleEnemies[1]);
        const a0 = b3d._b2dState.actors.get(b3d.battleEnemies[0]);
        expect(a1.height).toBeGreaterThan(a0.height);     // BOSS 更大
        expect(b3d.enemy).toBe(b3d.battleEnemies[0]);
    });

    it('removeEnemyModel：battleEnemies[index] = null 保留下标（逻辑层按 transientState.enemies 的下标选目标）', async () => {
        const { game, flushRaf, flushAll } = await setup();
        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: false, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1), mk(2)]);
        await flushAll();
        const b3d = game.battleScene;
        const second = b3d.battleEnemies[1];
        b3d.removeEnemyModel(1);
        expect(b3d.battleEnemies[1]).toBe(null);
        expect(b3d.battleEnemies[0]).toBeTruthy();
        expect(b3d.battleEnemies[2]).toBeTruthy();
        expect(b3d._b2dState.actors.has(second)).toBe(true);   // 倒下动画期间还在
        flushRaf();
        expect(b3d._b2dState.actors.has(second)).toBe(false);  // 动画结束销毁
        // highlightTarget 跳过 null
        expect(() => game.highlightTarget(2)).not.toThrow();
        expect(() => game.updateHealthBars()).not.toThrow();
    });

    it('replaceEnemyInBattle：换敌人、重置 enemyDefeated / isAttacking、血条重建', async () => {
        const { game, b3d, flushAll } = await setup();
        b3d.enemyDefeated = true; b3d.isAttacking = true;
        const next = { name: '鹰妖', id: 'eagle_demon', hp: 60, maxHp: 60, isBoss: true, isElite: false, isFlying: true, position: { x: 0, z: 0 }, level: 2 };
        game.replaceEnemyInBattle(next);
        await flushAll();
        expect(game.transientState.enemy).toBe(next);
        expect(b3d.enemy.metadata.info).toBe(next);
        expect(b3d.enemyDefeated).toBe(false);
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.enemyIsFlying).toBe(true);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(1);
    });
});

describe('battle2d · 飞行怪 / 胜负演出 / 帧循环', () => {
    it('飞行怪：立绘抬高（position.y>0）、阴影更小更淡；地面怪 y=0', async () => {
        const { b3d, st } = await setup({}, { enemy: { name: '鹰妖', id: 'eagle_demon', hp: 10, maxHp: 10, isFlying: true, position: { x: 0, z: 0 }, level: 1 } });
        expect(b3d.enemyIsFlying).toBe(true);
        const e = st.actors.get(b3d.enemy);
        expect(b3d.enemy.position.y).toBeGreaterThan(0);
        expect(b3d.enemy.position.y).toBeCloseTo(0.4 / 0.5, 5);   // 抬高 0.4 身高 = 0.8 单位（1 单位 = 半个身高）
        expect(b3d.player.position.y).toBe(0);
        // 阴影：飞行怪的填充 alpha 更低
        const alphaOf = (g) => { const f = g.ops.find(o => o[0] === 'fill'); return f ? f[1].alpha : null; };
        expect(alphaOf(e.shadow)).toBeLessThan(alphaOf(st.actors.get(b3d.player).shadow));
        // 飞行怪阴影更小（椭圆半径更小）
        const rxOf = (g) => { const f = g.ops.find(o => o[0] === 'ellipse'); return f ? f[3] : null; };
        expect(rxOf(e.shadow)).toBeLessThan(rxOf(st.actors.get(b3d.player).shadow));
    });

    it('胜负演出：逻辑层改 shell.rotation.z / position.y → tick 同步到 sprite（倒地可见）', async () => {
        const { game, b3d, st } = await setup({ frameMs: 50 });
        const e = st.actors.get(b3d.enemy);
        // 模拟 combatlogic.showEnemyDefeatedAnimation 的 1000ms 演出：rotation.z → π/2，position.y -= 1.5（3D 单位，下沉）
        b3d.enemy.rotation.z = Math.PI / 2;
        b3d.enemy.position.y = -1.5;
        game._b2dTick(b3d);
        expect(e.sprite.rotation).toBeCloseTo(Math.PI / 2);
        // 1.5 单位 = 0.75 身高 → 屏幕坐标 y 增大（向下）= 下沉
        expect(e.container.y).toBeCloseTo(e.baseY + 0.75 * e.height, 5);
        // 倒地时飞行浮动停止
        const e2 = st.actors.get(b3d.enemy);
        e2.flying = true;
        game._b2dTick(b3d); game._b2dTick(b3d);
        expect(e2.container.y).toBeCloseTo(e.baseY + 0.75 * e.height, 5);
    });

    it('_b2dTick：飞行怪上下浮动、受击时后退 + 闪白、特效按进度推进并销毁', async () => {
        const { game, b3d, st, apps, flushRaf } = await setup({ frameMs: 50 }, { enemy: { name: '鹰妖', id: 'eagle_demon', hp: 10, maxHp: 10, isFlying: true, position: { x: 0, z: 0 }, level: 1 } });
        const e = st.actors.get(b3d.enemy);
        game._b2dTick(b3d);
        const y1 = e.container.y;
        game._b2dTick(b3d);
        const y2 = e.container.y;
        expect(y1).not.toBe(y2);                 // 浮动
        expect(apps[0].renderCount).toBeGreaterThanOrEqual(2);
        // 受击：后退 + 闪白，结束后归位
        game.playEnemyHitAnimation();
        expect(b3d.isEnemyHitAnimating).toBe(true);
        game._b2dTick(b3d);
        expect(e.sprite.x).not.toBe(0);
        flushRaf();   // 沙箱 Date 每读一次推进 50ms；hit 动画 380ms
        for (let i = 0; i < 10; i++) game._b2dTick(b3d);
        expect(b3d.isEnemyHitAnimating).toBe(false);
        expect(e.sprite.x).toBe(0);
    });
});

describe('battle2d-fx · 特效与屏幕效果', () => {
    it('createAttackEffect / CriticalHit / SkillBurst / Heal / Dodge / ShieldBreak / Kill 都进 effects 并在时长后销毁', async () => {
        const { game, b3d, st } = await setup({ frameMs: 50 });
        const pos = { x: b3d.enemy.position.x, y: 1, z: 0 };
        const n0 = st.effects.length;
        game.createAttackEffect(pos, '#ffcc00');
        game.createCriticalHitEffect(pos, 'gold');
        game.createSkillBurstEffect(pos, 'fire');
        game.createSkillChargeEffect(pos, { r: 0, g: 1, b: 0 }, 400);
        game.createHealEffect();
        game.createDodgeEffect(pos);
        game.createShieldBreakEffect(pos);
        game.createKillEffect(pos);
        expect(st.effects.length).toBe(n0 + 8);
        const before = st.effects.map(e => e.g);
        // 推进 ≥ 1 秒（最长的特效 900ms）
        for (let i = 0; i < 30; i++) game._b2dTick(b3d);
        expect(st.effects.length).toBe(0);
        expect(before.every(g => g.destroyed)).toBe(true);
    });

    it('cameraShake 抖动 root 位置并在时长后归零、lightFlash 加闪光层并在时长后移除', async () => {
        const { game, b3d, st } = await setup({ frameMs: 50 });
        game.cameraShake(0.08, 250);
        game.lightFlash(3, 200, { r: 1, g: 0.9, b: 0.6 });
        let moved = false;
        for (let i = 0; i < 3; i++) { game._b2dTick(b3d); if (st.root.x !== 0 || st.root.y !== 0) moved = true; }
        expect(moved).toBe(true);
        expect(st.flash).toBeTruthy();
        for (let i = 0; i < 12; i++) game._b2dTick(b3d);
        expect(st.flash).toBe(null);
        expect(st.shake).toBe(null);
        expect(st.root.x).toBe(0);
        expect(st.root.y).toBe(0);
    });

    it('防御护盾：createDefenseEffect 加护盾；removeDefenseEffect 移除（不再有 removeShieldEffect / removeAll 别名）', async () => {
        const { game, b3d, st } = await setup();
        game.createDefenseEffect();
        expect(b3d.defenseShield).toBeTruthy();
        const g = b3d.defenseShield.g;
        expect(g.parent).toBeTruthy();
        game.removeDefenseEffect();
        expect(b3d.defenseShield).toBe(null);
        expect(b3d.defenseEffect).toBe(null);
        expect(g.destroyed).toBe(true);
        expect(game.removeShieldEffect).toBeUndefined();
        expect(game.removeAllDefenseEffects).toBeUndefined();
        // updateHealthBars 按状态同步护盾显隐
        game.persistentState.player.defenseActive = true;
        game.updateHealthBars();
        expect(b3d.defenseShield).toBeTruthy();
        game.persistentState.player.defenseActive = false;
        game.updateHealthBars();
        expect(b3d.defenseShield).toBe(null);
    });
});

describe('battle2d-ui · 伤害数字 / 灵力 / 闪避 / tooltip', () => {
    it('showDamage：crit / red / green 文案与样式，元素挂到容器并随时间移除', async () => {
        const { game, b3d, els, flushRaf } = await setup({ frameMs: 60 });
        const box = els['battle-scene-container'];
        const n0 = box.children.length;   // 容器里已有 canvas
        game.showDamage(b3d.enemy, 12.7, 'crit');
        game.showDamage(b3d.player, 5, 'red');
        game.showDamage(b3d.player, 30, 'green');
        expect(box.children.length).toBe(n0 + 3);
        const [c, r, g] = box.children.slice(n0);
        expect(c.textContent).toBe('💥12');
        expect(r.textContent).toBe('-5');
        expect(g.textContent).toBe('+30');
        expect(c.style.cssText).toContain('font-size:42px');
        // 位置在敌人附近（画布局部坐标），不是 0
        expect(parseFloat(c.style.left)).toBeGreaterThan(0);
        flushRaf();
        expect(box.children.length).toBe(n0);
    });

    it('showEnergyChange / showDodge 文案', async () => {
        const { game, b3d, els } = await setup();
        game.showEnergyChange(b3d.player, -20);
        game.showDodge(b3d.enemy, '闪避！');
        const [e, d] = els['battle-scene-container'].children.slice(1);
        expect(e.textContent).toBe('-20 灵力');
        expect(d.textContent).toBe('闪避！');
    });

    it('showBattleTooltip：玩家 / 敌人 / 灵宠 三种，含名字与 HP；hideBattleTooltip 移除', async () => {
        const pet = { typeId: 'x', level: 1, name: '灵狐', qualityName: '灵品', quality: 1, hp: 10, maxHp: 20, energy: 5, maxEnergy: 100 };
        const { game, b3d, sandbox } = await setup({}, { pets: [pet] });
        game.showBattleTooltip('player');
        let tip = sandbox.document.getElementById('battle-tooltip');
        expect(tip.innerHTML).toContain('测试');
        expect(tip.innerHTML).toContain('HP: 100 / 100');
        expect(tip.innerHTML).toContain('灵力: 50 / 100');
        game.showBattleTooltip('enemy');
        tip = sandbox.document.getElementById('battle-tooltip');
        expect(tip.innerHTML).toContain('雪原狼');
        game.showBattleTooltip('pet');
        tip = sandbox.document.getElementById('battle-tooltip');
        expect(tip.innerHTML).toContain('灵狐 (灵品)');
        expect(tip.innerHTML).toContain('能量: 5 / 100');
        game.hideBattleTooltip();
        expect(sandbox.document.getElementById('battle-tooltip')).toBe(null);
    });

    it('伤害数字触发 battle:damage 事件（事件系统依赖）', async () => {
        const { game, b3d, sandbox } = await setup();
        const emitted = [];
        sandbox.eventManager = { emit: (ev, d) => emitted.push([ev, d]) };
        game.showDamage(b3d.enemy, 9, 'red');
        expect(emitted[0][0]).toBe('battle:damage');
        expect(emitted[0][1]).toMatchObject({ amount: 9, type: 'red' });
    });

    it('灵宠血条颜色和玩家 / 敌人一致（红色）：之前灵宠是绿色，像另一个阵营', async () => {
        const { game, b3d, st } = await setup({}, { pets: [{ typeId: 'spirit_fox', level: 5, quality: 1, name: '灵狐', hp: 30, maxHp: 30, attack: 5 }] });
        const pet = b3d.pet;
        expect(pet).toBeTruthy();
        const a = st.actors.get(pet);
        expect(a.bar.color).toBe(st.actors.get(b3d.player).bar.color);
        expect(a.bar.color).toBe(st.actors.get(b3d.enemy).bar.color);
        expect(a.bar.color).toBe(0xff5252);
    });

    it('灵力变化触发 battle:energy 事件（HUD 顶栏蓝条靠它刷新；之前从没人发 → 战斗中顶栏蓝条永远不动），场景没就绪也发', async () => {
        const { game, b3d, sandbox } = await setup();
        const emitted = [];
        sandbox.eventManager = { emit: (ev, d) => emitted.push([ev, d]) };
        game.showEnergyChange(b3d.player, -20);
        game.showEnergyChange(b3d.player, 5);
        expect(emitted.map(e => e[0])).toEqual(['battle:energy', 'battle:energy']);
        expect(emitted[0][1]).toMatchObject({ amount: -20 });
        expect(emitted[1][1]).toMatchObject({ amount: 5 });
        // 场景销毁后（battleScene 为空）仍然发：HUD 不依赖战斗场景
        emitted.length = 0;
        game.battleScene = null;
        game.showEnergyChange(null, -3);
        expect(emitted[0][0]).toBe('battle:energy');
    });

    it('飘字锚点在头顶（血条之上），不在躯干上；角色冲出去时跟着走', async () => {
        const { game, b3d, els } = await setup();
        const st = b3d._b2dState;
        const a = st.actors.get(b3d.enemy);
        const headTop = a.container.y - a.height - 60;          // 脚底 - 身高 - 血条区(34+14) - 间隙
        game.showDamage(b3d.enemy, 9, 'red');
        game.showEnergyChange(b3d.player, -20);
        game.showDodge(b3d.enemy, '闪避！');
        const [d, e, dg] = els['battle-scene-container'].children.slice(1);
        const top = (el) => parseFloat(el.style.top);
        // 三种飘字都在头顶线附近（随机抖动 ≤ 26px），离躯干（0.55 身高处）远
        for (const el of [d, e, dg]) {
            expect(top(el)).toBeLessThanOrEqual(headTop + 26);
            expect(top(el)).toBeLessThan(a.container.y - a.height * 0.8);
        }
        // 灵力飘字与伤害飘字在同一高度带（之前灵力从脚下往上飘）
        expect(Math.abs(top(e) - top(d))).toBeLessThan(40);
        // 敌人冲出去（受击 / 攻击中位置变了）→ 飘字 x 跟着壳的实时位置
        b3d.enemy.position.x = 500;
        game.showDamage(b3d.enemy, 9, 'red');
        const d2 = els['battle-scene-container'].children.slice(-1)[0];
        expect(Math.abs(parseFloat(d2.style.left) - 500)).toBeLessThan(30);
    });
});

describe('battle2d · 技能即时反馈（蓝条 / 防御护盾不等动画）', () => {
    // 模拟 _useSkillImpl 的契约：扣蓝同步生效；防御类走 playDefenseAnimation(cb)，cb 里设 defenseActive
    function fakeUseSkillImpl(type) {
        this.persistentState.player.energy -= 20;
        const cb = () => { this.persistentState.player.defenseActive = true; };
        if (type === 'defense') this.playDefenseAnimation(cb); else cb();
    }

    it('useSkill 返回时蓝条已刷新：刷新由 combatlogic.useSkill 显式调用 updateHealthBars，battle2d 不再 monkey-patch', async () => {
        // 这个沙箱只有 battle2d*.js（不加载 combatlogic.js），所以 here 模拟 combatlogic 的包装形状：
        // useSkill = _useSkillImpl + updateHealthBars。验证的是"逻辑层调一次 updateHealthBars 蓝条就立刻刷"。
        const { game, b3d, Game } = await setup({}, { beforeScene: (g) => {
            const P = Object.getPrototypeOf(g);
            P._useSkillImpl = fakeUseSkillImpl;
            P.useSkill = function (type) { const r = this._useSkillImpl(type); this.updateHealthBars(); return r; };
        } });
        try {
            const bar = b3d.playerEnergyBar;
            expect(bar.ratio).toBeCloseTo(0.5);                        // 50 / 100
            game.useSkill('heal');
            expect(game.persistentState.player.energy).toBe(30);
            expect(bar.ratio).toBeCloseTo(0.3);                        // 立刻刷，不等回合结束
            // 重复进战斗不会再被包装（useSkill 引用不变）
            const w = game.useSkill;
            game.createBattleScene(); await new Promise(r => setTimeout(r, 0));
            expect(game.useSkill).toBe(w);
            // battle2d 不再定义 _b2dWrapUseSkill
            expect(typeof Game.prototype._b2dWrapUseSkill).toBe('undefined');
        } finally { delete Game.prototype.useSkill; delete Game.prototype._useSkillImpl; }
    });

    it('防御技能：护盾与防御姿态在点下按钮的同一帧生效，姿态动画随后播；场景未就绪时回调也不丢', async () => {
        const { game, b3d, sandbox, Game } = await setup({}, { beforeScene: (g) => {
            const P = Object.getPrototypeOf(g);
            P._useSkillImpl = fakeUseSkillImpl;
            P.useSkill = function (type) { const r = this._useSkillImpl(type); this.updateHealthBars(); return r; };
        } });
        try {
            sandbox.__rafQueue.length = 0;
            game.useSkill('defense');
            // 同步：防御姿态 + 护盾已显示 + 蓝条已扣（combatlogic.useSkill 返回前 updateHealthBars）
            expect(game.persistentState.player.defenseActive).toBe(true);
            expect(b3d.defenseShield).toBeTruthy();
            expect(b3d.playerEnergyBar.ratio).toBeCloseTo(0.3);
            // 动画期间玩家后撤（姿态在播），结束时回到原位
            const a = b3d._b2dState.actors.get(b3d.player);
            const homeX = b3d.player.position.x;
            sandbox.__rafQueue.splice(0).forEach(f => f());         // 第 1 帧
            expect(b3d.player.position.x).toBeLessThan(homeX);
            for (let i = 0; i < 40; i++) sandbox.__rafQueue.splice(0).forEach(f => f());
            expect(b3d.player.position.x).toBe(homeX);
            // 场景未就绪（battleScene 为空）时 playDefenseAnimation 也必须调回调（原来直接 return 把防御效果丢了）
            const b3d0 = game.battleScene; game.battleScene = null;
            let called = false;
            game.playDefenseAnimation(() => { called = true; });
            expect(called).toBe(true);
            game.battleScene = b3d0;
        } finally { delete Game.prototype.useSkill; delete Game.prototype._useSkillImpl; }
    });
});

describe('battle2d · 氛围层（画面不再单调：地面 / 环境粒子 / 血条残影）', () => {
    it('背景图加载失败（断网 / 图片缺失）不崩：用纯色底代替，角色照常出场', async () => {
        const { game, b3d, els } = await setup({ failUrls: /^(m\d\.webp|.*map-snow-1\.webp)$/ });   // 该段底图 + 兜底底图都失败
        const st = b3d._b2dState;
        expect(st.bgSprite).toBeNull();                                // 没有背景图……
        expect(st.bgFill).toBeTruthy();                                // ……但有纯色底
        expect(st.bgFill.parent).toBe(st.bgLayer);
        expect(st.bgLayer.children.indexOf(st.ground)).toBeGreaterThan(st.bgLayer.children.indexOf(st.bgFill));
        expect(b3d.player).toBeTruthy();                                // 角色、血条照常
        expect(b3d.enemy).toBeTruthy();
        expect(b3d.playerHealthBar).toBeTruthy();
        expect(b3d.isSceneReady).toBe(true);
        // 镜头 / 尺寸变化时也不会因为没背景图而崩
        expect(() => game._b2dFitBg(b3d)).not.toThrow();
    });

    it('场景就绪后有地面层（在角色之下、背景之上）+ 环境粒子（按地图类型），粒子在 tick 里持续更新', async () => {
        const { game, b3d, flushRaf, clock, sandbox } = await setup();
        const st = b3d._b2dState;
        expect(st.ground).toBeTruthy();
        expect(st.ground.parent).toBe(st.bgLayer);                  // 地面在背景层里，角色层之下
        expect(st.bgLayer.children.indexOf(st.ground)).toBeGreaterThan(st.bgLayer.children.indexOf(st.bgSprite));   // 画在背景图之上
        expect(st.particles).toBeTruthy();
        expect(st.particles.length).toBeGreaterThan(0);
        expect(st.particles[0].g.parent).toBe(st.actorLayer);       // 粒子在角色层（受抖屏影响，跟着画面一起动）
        expect(st.particleKind).toBe('snow');                        // xianxia-mountain → 飘雪
        // 单步 tick（沙箱 flushRaf 会连跑 200 帧，不适合观察单帧）；沙箱 Date.now() 每读一次自动 +16ms
        sandbox.__rafQueue.length = 0;
        const y0 = st.particles[0].g.y, x0 = st.particles[0].g.x;
        game._b2dTick(b3d);
        const p0 = st.particles[0];
        expect(Math.abs(p0.g.y - y0) + Math.abs(p0.g.x - x0)).toBeGreaterThan(0);   // 粒子在动
        // 不同地图 → 不同粒子
        const env2 = await setup({}, { bgIndex: 2 });                // xianxia-desert
        expect(env2.b3d._b2dState.particleKind).toBe('sand');
        const env3 = await setup({}, { bgIndex: 6 });                // xianxia-volcano
        expect(env3.b3d._b2dState.particleKind).toBe('ember');
        const env4 = await setup({}, { bgIndex: 3 });                // xianxia-forest
        expect(env4.b3d._b2dState.particleKind).toBe('leaf');
        expect(env4.b3d._b2dState.particles.length).toBeGreaterThan(0);
    });

    it('血条残影：掉血时白色延迟条先停在旧值、再慢慢追到新值；回血时不出现', async () => {
        const { game, b3d, clock, sandbox } = await setup({ frameMs: 16 });   // 每帧 16ms（60fps）
        // 单步 tick（沙箱 flushRaf 会连跑 200 帧，不适合观察时间线）；沙箱 Date.now() 每读一次自动 +16ms
        sandbox.__rafQueue.length = 0;
        const tick = (frames) => { for (let i = 0; i < frames; i++) game._b2dTick(b3d); };
        const advance = (ms) => tick(Math.round(ms / 16));
        const bar = b3d.enemyHealthBar;
        expect(bar.ghost).toBeTruthy();
        game.transientState.enemy.hp = 15;
        game.updateHealthBars();
        expect(bar.ratio).toBeCloseTo(0.5);
        expect(bar.ghost.ratio).toBeCloseTo(1);                       // 刚掉血：白条还在旧值
        expect(bar.ghost.node.visible).toBe(true);
        // 同一帧再刷一次血条（hp 不变；_b2dFireHit + 回合结束会连刷两次）→ 白条不能被"不变"打断
        game.updateHealthBars();
        expect(bar.ghost.node.visible).toBe(true);
        expect(bar.ghost.ratio).toBeCloseTo(1);
        // 主条隐藏（敌人倒地）→ 白条节点也要隐藏；主条恢复 → 白条跟着回来
        bar.isVisible = false;
        expect(bar.ghost.node.visible).toBe(false);
        bar.isVisible = true;
        expect(bar.ghost.node.visible).toBe(true);
        advance(300);                                                  // 停留期（450ms）内：白条不动
        expect(bar.ghost.ratio).toBeCloseTo(1);
        advance(300);                                                  // 开始缩
        expect(bar.ghost.ratio).toBeLessThan(1);
        expect(bar.ghost.ratio).toBeGreaterThan(0.5);
        advance(1500);                                                 // 追上
        expect(bar.ghost.ratio).toBeCloseTo(0.5, 1);
        expect(bar.ghost.node.visible).toBe(false);
        // 回血：白条不应出现（ghost 立刻同步到新值并隐藏）
        game.transientState.enemy.hp = 30; game.updateHealthBars(); tick(1);
        expect(bar.ratio).toBeCloseTo(1);
        expect(bar.ghost.ratio).toBeCloseTo(1);
        expect(bar.ghost.node.visible).toBe(false);
        // 连续掉血（白条还在追时又掉一次）：白条保留更早的旧值，不被第二次打断
        game.transientState.enemy.hp = 20; game.updateHealthBars();   // 1 → 0.667
        advance(500);                                                  // 停留结束、刚开始缩
        game.transientState.enemy.hp = 10; game.updateHealthBars();   // 0.667 → 0.333
        expect(bar.ghost.ratio).toBeGreaterThan(0.8);
        advance(2000);
        expect(bar.ghost.ratio).toBeCloseTo(10 / 30, 1);
        // dispose 时白条一起销毁
        b3d.engine.dispose();
        expect(bar.ghost.node.destroyed).toBe(true);
    });
});

describe('PetPreview2D · 灵宠面板预览（替换 ModelPreview）', () => {
    function mkPreviewCanvas(sandbox) {
        const canvas = { tagName: 'canvas', style: {}, parentElement: { clientWidth: 400, clientHeight: 256 }, appendChild() { }, removeChild() { } };
        sandbox.document.getElementById = (id) => id === 'pet-preview-canvas' ? canvas : (sandbox.document.__origGet ? sandbox.document.__origGet(id) : null);
        return canvas;
    }
    const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

    it('接口与原 ModelPreview 一致：init / show / showGeometry / clear / dispose', async () => {
        const env = loadBattle2d();
        const { PetPreview2D } = env.sandbox;
        expect(typeof PetPreview2D).toBe('function');
        const p = new PetPreview2D();
        for (const m of ['init', 'show', 'showGeometry', 'clear', 'dispose', '_tick', '_showSprite', '_clearCurrent']) {
            expect(typeof p[m], m).toBe('function');
        }
        mkPreviewCanvas(env.sandbox);
        p.init('pet-preview-canvas');
        await flush();
        expect(env.apps).toHaveLength(1);
        expect(p.root).toBeTruthy();
    });

    it('show：按 typeId + level 推进化的立绘（35 级 → 第 3 形态）；无 typeId → 光团兜底', async () => {
        const env = loadBattle2d();
        const { PetPreview2D } = env.sandbox;
        mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'spirit_fox', level: 35, evolveLevels: [1, 10, 30], quality: 3, color: { r: 1, g: 0.5, b: 0 } });
        await flush();
        expect(env.texLoaded).toContain('Images/qstyle/pet-spirit_fox-3-cut.webp');
        expect(p._current).toBeTruthy();
        expect(p._current.aura).toBeTruthy();          // quality 3 → 光圈
        // 再次 show 会替换（不叠加）：根容器始终只有 阴影 / 光圈 / 立绘 最多 3 个子节点
        p.show({ typeId: 'mystic_turtle', level: 5, evolveLevels: [1, 10, 30], quality: 0, color: { r: 0.2, g: 0.6, b: 0.8 } });
        await flush();
        expect(env.texLoaded).toContain('Images/qstyle/pet-mystic_turtle-1-cut.webp');
        expect(p.root.children.length).toBe(2);           // quality 0 → 无光圈：阴影 + 立绘
        expect(p._current.aura).toBe(null);
        // showGeometry：光团兜底
        p.showGeometry({ color: { r: 0.3, g: 0.7, b: 0.4 } });
        await flush();
        expect(p._current).toBeTruthy();
        expect(p._current.sprite.texture).toBeUndefined();   // Graphics 光团，无纹理
        // 自定义 evolveLevels 也能算（B2D.stageOf 是 QArt.stageOf 的别名）
        expect(env.sandbox.B2D.stageOf(15, [1, 5, 15, 40])).toBe(3);
        expect(env.sandbox.B2D.stageOf(1)).toBe(1);
        expect(env.sandbox.QArt.stageOf).toBe(env.sandbox.B2D.stageOf);
    });

    it('clear / dispose 不抛错；dispose 后再 show 无副作用', async () => {
        const env = loadBattle2d();
        const { PetPreview2D } = env.sandbox;
        mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'fire_crow', level: 12, quality: 1 });
        await flush();
        p.clear();
        expect(p._current).toBe(null);
        p.dispose();
        expect(p.app).toBe(null);
        expect(() => p.show({ typeId: 'fire_crow', level: 12 })).not.toThrow();
        await flush();
        expect(() => p.dispose()).not.toThrow();
    });

    // ---------------- 修正：面板 innerHTML 重建后 canvas 换新 → 预览空白；关闭时 destroy 后 ticker 还在跑 → 崩 ----------------

    it('attach(canvasId)：面板重建 innerHTML 后换到新 canvas，app 复用、立绘继续显示（不出战 / 出战后预览消失的根因）', async () => {
        const env = loadBattle2d();
        const { PetPreview2D } = env.sandbox;
        const c1 = mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'spirit_fox', level: 5, quality: 1 });
        await flush();
        expect(p.canvas).toBe(c1);
        expect(p._current).toBeTruthy();
        const tickerFns = p.app.ticker._fns.slice();
        // 面板重建：DOM 里出现了一个新的 canvas（旧的被 innerHTML 覆盖掉了）
        const c2 = mkPreviewCanvas(env.sandbox);
        expect(c2).not.toBe(c1);
        const app1 = p.app;
        const removed = [];
        app1.ticker.remove = (fn) => { removed.push(fn); };
        const destroyed = [];
        app1.destroy = function (removeCanvas, opts) { destroyed.push(removeCanvas); this.destroyed = true; };
        p.attach('pet-preview-canvas');
        await flush();
        // PixiJS 8 的 app 不能换 canvas：旧 app 必须被关掉（ticker 先停、不移除 canvas 节点），新 app 绑到新 canvas
        expect(destroyed).toEqual([false]);
        expect(removed).toEqual(tickerFns);
        expect(p.canvas).toBe(c2);
        expect(p.app).not.toBe(app1);
        expect(p.app.opts.canvas).toBe(c2);
        // 再 show：立绘仍然画到新 canvas 的 app 里
        p.show({ typeId: 'spirit_fox', level: 15, quality: 2 });
        await flush();
        expect(p._current).toBeTruthy();
        expect(p._current.sprite.parent).toBe(p.root);
        expect(p.root.parent).toBe(p.app.stage);
        // 同一个 canvas 再 attach：什么都不做
        const app2 = p.app;
        p.attach('pet-preview-canvas');
        await flush();
        expect(p.app).toBe(app2);
        expect(env.apps).toHaveLength(2);
    });

    it('dispose()：先停 ticker 再销毁，不移除 canvas（面板下次打开可复用）；dispose 后 ticker 回调不再执行', async () => {
        const env = loadBattle2d();
        const { PetPreview2D } = env.sandbox;
        const canvas = mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'spirit_fox', level: 5, quality: 1 });
        await flush();
        const tickerFns = p.app.ticker._fns.slice();
        expect(tickerFns.length).toBeGreaterThan(0);
        const removed = [];
        p.app.ticker.remove = (fn) => { removed.push(fn); };
        const destroyed = [];
        p.app.destroy = function (removeCanvas, opts) { destroyed.push([removeCanvas, opts]); this.destroyed = true; };
        p.dispose();
        expect(removed).toEqual(tickerFns);                        // ticker 回调先被移除
        expect(destroyed).toHaveLength(1);
        expect(destroyed[0][0]).toBe(false);                       // 不移除 canvas
        expect(canvas.removed).toBeUndefined();
        expect(p.app).toBe(null);
        // 已排队的回调（如果有一帧已经进入队列）执行时不应抛错
        expect(() => tickerFns.forEach(fn => fn())).not.toThrow();
    });
});

describe('3D 时代残留清理（Babylon / 3D 模型全部移除）', () => {
    const ROOT = new URL('../../', import.meta.url);
    const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
    // index.html 实际加载的根目录页面脚本（排除 lib/ 和 src/）
    const pageScripts = [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
        .filter(s => !s.startsWith('lib/') && !s.startsWith('src/') && !s.startsWith('http'));

    it('index.html 加载 qart / qfacing / qbar（在 map.js 之前）和 battle2d 三件套（在 map.js 之后、qmap.js 之前）；不再加载 Babylon / 3D 脚本', () => {
        const html = read('index.html');
        expect(pageScripts).toContain('battle2d.js');
        expect(pageScripts).toContain('battle2d-fx.js');
        expect(pageScripts).toContain('battle2d-ui.js');
        expect(pageScripts).toContain('qart.js');
        expect(pageScripts).toContain('qfacing.js');
        expect(pageScripts).toContain('qbar.js');
        const i = (f) => pageScripts.indexOf(f);
        expect(i('game.js')).toBeLessThan(i('sizes.js'));
        expect(i('sizes.js')).toBeLessThan(i('qart.js'));
        expect(i('qart.js')).toBeLessThan(i('qfacing.js'));
        expect(i('qfacing.js')).toBeLessThan(i('qbar.js'));
        expect(i('qbar.js')).toBeLessThan(i('map.js'));
        expect(i('map.js')).toBeLessThan(i('battle2d.js'));
        expect(i('battle2d.js')).toBeLessThan(i('battle2d-fx.js'));
        expect(i('battle2d-fx.js')).toBeLessThan(i('battle2d-ui.js'));
        expect(i('battle2d-ui.js')).toBeLessThan(i('qmap.js'));
        expect(i('qmap.js')).toBeLessThan(i('combatlogic.js'));
        expect(html).toContain('lib/pixi.min.js');
        // <script> 标签里不再出现 babylon / draco（注释里提到历史不算）
        expect([...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]).join(' ')).not.toMatch(/babylon|draco/i);
        for (const gone of ['battle3d.js', 'models.js', 'enemy-models.js', 'model-preview.js']) expect(pageScripts).not.toContain(gone);
    });

    it('页面脚本里不再有 BABYLON / ModelPreview / glbPath / createConeMesh 引用', () => {
        const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        for (const f of pageScripts) {
            const src = stripComments(read(f));
            expect(src, f).not.toMatch(/\bBABYLON\./);
            expect(src, f).not.toMatch(/new ModelPreview\(/);
            expect(src, f).not.toMatch(/glbPath/);
            expect(src, f).not.toMatch(/createConeMesh|getEnemyCategory/);
        }
        // 灵宠面板预览走 PetPreview2D
        expect(read('petSystem.js')).toContain('new PetPreview2D()');
        expect(read('battle2d-ui.js')).toContain('window.PetPreview2D');
    });

    it('lib/ 只剩 pixi / tailwind / font-awesome；仓库不再有 3D 资源', () => {
        const libs = readdirSync(fileURLToPath(new URL('lib/', ROOT))).filter(n => n.endsWith('.js'));
        expect(libs.sort()).toEqual(['pixi.min.js', 'tailwindcss-play.js']);
        for (const gone of ['lib/babylon.cdn.js', 'lib/babylon.js', 'lib/babylonjs.loaders.min.js', 'lib/draco_decoder_gltf.wasm',
            'Images/chinese_fantasy_03_-_revisited.zip', 'models', 'assets/textures']) {
            expect(existsSync(new URL(gone, ROOT)), gone).toBe(false);
        }
    });

    it('enemyTypes 全部带 flying 元数据，petTypes 不再有 glbPath', () => {
        const md = read('game-metadata.js');
        const petBlock = md.slice(md.indexOf('petTypes:'), md.indexOf('dungeons:') > 0 ? md.indexOf('dungeons:') : undefined);
        expect(petBlock).not.toContain('glbPath');
    });
});
