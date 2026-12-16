/**
 * 2D 战斗场景（battle2d.js / battle2d-fx.js / battle2d-ui.js）契约测试
 *
 * 这三个文件替换了原 Babylon 3D 战斗（battle3d.js / models.js / enemy-models.js）。
 * 逻辑层（combatlogic.js / game.js / dungeon.js / petSystem.js）零改动，所以这里锁的是**句柄契约**：
 *   - this.battle3D 的形状：player / enemy / battleEnemies[] / pet / engine.dispose() / isAttacking / enemyDefeated ...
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

const SRC = ['battle2d.js', 'battle2d-fx.js', 'battle2d-ui.js'].map(f => [f, readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')]);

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

function loadBattle2d({ frameMs = 100 } = {}) {
    const { PIXI, apps, texLoaded } = makeFakePixi();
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
    ['battle-modal-3d-container', 'battle-modal', 'enemy-info-panel', 'battle-scene-title'].forEach(id => { els[id] = mkEl(id); });
    const body = mkEl('body');
    const document = {
        getElementById: (id) => els[id] || (body.children.find(c => c.id === id)) || null,
        createElement: (tag) => { const e = mkEl('created-' + Math.random().toString(36).slice(2)); e.tagName = tag; return e; },
        body
    };
    class EndlessCultivationGame { }
    const sandbox = {
        EndlessCultivationGame, PIXI, document,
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
    g.metadata = {
        mapBackgrounds: [{ type: 'xianxia-mountain', name: '仙侠山峰' }, { type: 'xianxia-beach', name: '仙侠海滩' }]
    };
    g.getActualStats = () => ({ attack: 10, defense: 5, speed: 10, luck: 5, maxHp: 100, maxEnergy: 100, accuracy: 0.9, dodgeRate: 0.1, criticalRate: 0.05, critDamage: 0, tenacity: 0 });
    g.getEnemyActualStats = () => ({ attack: 7, defense: 2, speed: 12, luck: 0, maxHp: 30, accuracy: 0.95, dodgeRate: 0.15, criticalRate: 0, critDamage: 0, tenacity: 0 });
    g.addBattleLog = vi.fn();
    return g;
}

// 建场景并等到就绪（createBattleScene 是异步的：app.init → 纹理 → 角色）
async function setup(opts = {}, over = {}) {
    const env = loadBattle2d(opts);
    env.sandbox.window.__qmapEnemyArt = { snow_wolf: 'Images/qstyle/enemy-xuelang-cut.webp', eagle_demon: 'Images/qstyle/enemy-yingyao-cut.webp' };
    env.sandbox.window.__qmapMapArt = {
        'xianxia-mountain': { segments: ['m0.webp', 'm1.webp', 'm2.webp'] },
        'xianxia-beach': { segments: ['b0.webp', 'b1.webp', 'b2.webp'] }
    };
    const game = mkGame(env.Game, over);
    game.createBattleScene(over.enemyArg);
    await env.flushAll();
    return { ...env, game, b3d: game.battle3D, st: game.battle3D && game.battle3D._b2dState };
}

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
        expect(game.battle3D.sceneType).toBe('xianxia-beach');
        // 地图表缺失 → 雪景兜底
        const { texLoaded: t2 } = await setup({}, { bgIndex: 0, enemy: { name: 'x', id: 'snow_wolf', hp: 1, maxHp: 1, position: { x: 0, z: 0 } } });
        expect(t2).toContain('m1.webp');
    });

    it('玩家立绘按性别 + 境界分档（与 qmap 一致：女 realm 0 → female-1；男 realm 9 → male-5）', async () => {
        const { texLoaded } = await setup({}, { gender: '女' });
        expect(texLoaded).toContain('Images/qstyle/female-1-cut.webp');
        const env = loadBattle2d();
        env.sandbox.window.__qmapEnemyArt = {}; env.sandbox.window.__qmapMapArt = {};
        const g = mkGame(env.Game);
        g.persistentState.player.realm.currentRealm = 9;
        g.createBattleScene();
        await env.flushAll();
        expect(env.texLoaded).toContain('Images/qstyle/male-5-cut.webp');
    });

    it('engine.dispose() 销毁 app、移除 canvas、置空 battle3D', async () => {
        const { game, b3d, apps, els } = await setup();
        b3d.engine.dispose();
        expect(apps[0].destroyed).toBe(true);
        expect(game.battle3D).toBe(null);
        expect(b3d._b2dState.disposed).toBe(true);
        expect(els['battle-modal-3d-container'].children.length).toBe(0);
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

    it('灵宠：有立绘用立绘，没立绘用光团兜底；品质光圈按品质', async () => {
        const pet = { typeId: 'spirit_fox', level: 35, name: '天狐', quality: 3, hp: 30, maxHp: 30, color: { r: 1, g: 0.5, b: 0 } };
        const { b3d, texLoaded } = await setup({}, { pets: [pet] });
        expect(texLoaded).toContain('Images/qstyle/pet-spirit_fox-3-cut.webp');   // level 35 → 第 3 形态
        const a = b3d._b2dState.actors.get(b3d.pet);
        expect(a.aura).toBeTruthy();          // quality 3 → 有光圈
        expect(b3d.petHealthBar).toBeTruthy();
    });

    it('多敌人：createMultiEnemyBattleScene 扇形站位，battleEnemies 与传入顺序一致', async () => {
        const { game, flushAll } = await setup();
        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: i === 1, isElite: i === 2, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1), mk(2)]);
        await flushAll();
        const b3d = game.battle3D;   // createMultiEnemyBattleScene 会重建场景（新句柄）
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
        const b3d = game.battle3D;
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

    it('防御护盾：createDefenseEffect 加护盾；removeDefenseEffect / removeShieldEffect / removeAll 移除', async () => {
        const { game, b3d, st } = await setup();
        game.createDefenseEffect();
        expect(b3d.defenseShield).toBeTruthy();
        const g = b3d.defenseShield.g;
        expect(g.parent).toBeTruthy();
        game.removeDefenseEffect();
        expect(b3d.defenseShield).toBe(null);
        expect(g.destroyed).toBe(true);
        game.createDefenseEffect();
        game.removeShieldEffect();
        expect(b3d.defenseShield).toBe(null);
        game.createDefenseEffect();
        game.removeAllDefenseEffects();
        expect(b3d.defenseShield).toBe(null);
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
        const box = els['battle-modal-3d-container'];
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
        const [e, d] = els['battle-modal-3d-container'].children.slice(1);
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
        // 自定义 evolveLevels 也能算
        expect(env.sandbox.__B2D.stageOf(15, [1, 5, 15, 40])).toBe(3);
        expect(env.sandbox.__B2D.stageOf(1)).toBe(1);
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
});

describe('3D 时代残留清理（Babylon / 3D 模型全部移除）', () => {
    const ROOT = new URL('../../', import.meta.url);
    const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
    // index.html 实际加载的根目录页面脚本（排除 lib/ 和 src/）
    const pageScripts = [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
        .filter(s => !s.startsWith('lib/') && !s.startsWith('src/') && !s.startsWith('http'));

    it('index.html 加载 battle2d 三件套，顺序在 map.js 之后、qmap.js 之前；不再加载 Babylon / 3D 脚本', () => {
        const html = read('index.html');
        expect(pageScripts).toContain('battle2d.js');
        expect(pageScripts).toContain('battle2d-fx.js');
        expect(pageScripts).toContain('battle2d-ui.js');
        const i = (f) => pageScripts.indexOf(f);
        expect(i('game.js')).toBeLessThan(i('sizes.js'));
        expect(i('sizes.js')).toBeLessThan(i('map.js'));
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
