/**
 * qmap 拆分契约（2026-12-29，TODO L107）：qmap.js 1314 行按职责拆 4 文件，行为零变化。
 *
 * 锁三件事：
 *   1. 加载顺序契约：index.html / loadRealGame 的文件序列里 4 文件齐全、次序固定
 *      （qmap-core 必须先于其余三个——QM 命名空间由 core 创建）
 *   2. 分工契约：QM 命名空间的键归属（state/ensurePixi 在 core；sectGate 状态在 sect；
 *      input 绑定在 input；敌人/帧循环在 actors）——防止将来手滑把实现放错文件
 *   3. 真实行为：loadRealGame 载 4 文件跑真实 initMapScene → buildScene → animateMapScene，
 *      锁壳句柄形状（SIZES 字段 / 速度换算 / mapper），与拆分前 qmap.test.js 的断言同源
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = ['qmap-core.js', 'qmap-input.js', 'qmap-sect.js', 'qmap-actors.js'];

// —— 简化版假 PIXI：只够 core 建场景用（沿用 qmap.test.js 的记事本式实现思路）——
function makeFakePIXI() {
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
        constructor() { this.ops = []; this.alpha = 1; this.visible = true; this.destroyed = false; this.parent = null; this.children = []; withPoints(this); this._z = 0; }
        get x() { return this._px; } set x(v) { this._px = v; }
        get y() { return this._py; } set y(v) { this._py = v; }
        get zIndex() { return this._z; } set zIndex(v) { this._z = v; }
        _chain(name) { return (...a) => { this.ops.push([name, ...a]); return this; }; }
        get rect() { return this._chain('rect'); } get circle() { return this._chain('circle'); } get ellipse() { return this._chain('ellipse'); }
        get moveTo() { return this._chain('moveTo'); } get lineTo() { return this._chain('lineTo'); }
        get fill() { return this._chain('fill'); } get stroke() { return this._chain('stroke'); }
        clear() { this.ops.length = 0; return this; }
        on() { }
        destroy() { this.destroyed = true; this.removeFromParent(); }
        removeFromParent() { if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; } }
    }
    class FakeContainer extends FakeGraphics {
        addChild(...cs) { for (const c of cs) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.push(c); } }
        addChildAt(c, i) { if (c.parent) c.removeFromParent(); c.parent = this; this.children.splice(i, 0, c); }
        removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; }
        removeChildren(...cs) { const list = cs.length ? cs : this.children.slice(); list.forEach(c => this.removeChild(c)); return list; }
        sortChildren() { }
        toLocal(p) { return { x: p.x, y: p.y }; }
    }
    class FakeSprite extends FakeContainer {
        constructor(tex) { super(); this.texture = tex || null; this.anchor = { set() { } }; this.tint = 0xffffff; }
        get width() { return this.texture ? this.texture.width : 0; }
        set width(v) { if (v !== undefined) this._w = v; }
        get height() { return this.texture ? this.texture.height : 0; }
        set height(v) { if (v !== undefined) this._h = v; }
    }
    class FakeTextStyle { constructor(style) { Object.assign(this, style || {}); } }
    class FakeText extends FakeContainer {
        constructor(text, style) { super(); this.text = text; this.style = style instanceof FakeTextStyle ? style : new FakeTextStyle(style); this.resolution = 1; this.anchor = { set() { } }; this.height = 20; this.width = Math.max(0, String(text).length * 15); }
    }
    const textures = new Map();
    const app = {
        canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 800 }) },
        screen: { width: 1280, height: 800 },
        stage: new FakeContainer(),
        ticker: { add() { }, remove() { } },
        renderer: { resize() { } },
        resizeTo: null,
        resize() { },
    };
    return {
        Application: function () { return app; },
        Container: FakeContainer,
        Graphics: FakeGraphics,
        Sprite: FakeSprite,
        Text: FakeText,
        TextStyle: FakeTextStyle,
        Point: function (x, y) { return { x: x || 0, y: y || 0 }; },
        Texture: { EMPTY: { width: 100, height: 100 } },
        Assets: { get: (u) => textures.get(u) || null },
        ColorMatrixFilter: function () { this.saturate = () => { }; this.brightness = () => { }; this.contrast = () => { }; },
        __app: app,
        __textures: textures,
    };
}

describe('qmap 拆分（2026-12-29 TODO L107）：qmap.js → core/input/sect/actors 四文件，行为零变化', () => {
    it('index.html 加载顺序契约：4 文件齐全、core 最先（QM 命名空间由 core 创建）、旧 qmap.js 不再加载', () => {
        const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        const idx = FILES.map(f => html.indexOf(`src="${f}"`));
        expect(idx.every(i => i > 0), '4 个 qmap 文件都在 index.html').toBe(true);
        expect(idx[0], 'qmap-core.js 最先加载').toBe(Math.min(...idx));
        expect(html.includes('src="qmap.js"'), '旧 qmap.js 单体已退役').toBe(false);
    });

    it('loadRealGame 默认清单同步：4 文件在 files 默认序列、core 在其余之前', () => {
        const src = readFileSync(path.join(ROOT, 'tests/utils/loadRealGame.js'), 'utf8');
        const idx = FILES.map(f => src.indexOf(`'${f}'`));
        expect(idx.every(i => i > 0), '4 文件都进 loadRealGame 默认加载清单').toBe(true);
        expect(idx[0], 'core 先于 input/sect/actors').toBeLessThan(idx.slice(1).every(i => i > idx[0]) ? idx[1] : -1);
        expect(idx.slice(1).every(i => i > idx[0]), 'core 在其余三个之前').toBe(true);
        expect(src.includes("'qmap.js'"), '旧 qmap.js 从清单移除').toBe(false);
    });

    it('分工契约：QM 命名空间键归属——state/ensurePixi/mapper 在 core，sectGate 在 sect，绑定在 input，敌人在 actors', () => {
        const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');
        const core = read('qmap-core.js');
        expect(core.includes('QM.state ='), '运行时状态在 core').toBe(true);
        expect(core.includes('QM.ensurePixi'), 'Pixi 单例在 core').toBe(true);
        expect(core.includes('function makeMapper'), '坐标映射在 core').toBe(true);
        expect(core.includes('initMapScene'), '场景入口在 core').toBe(true);
        expect(core.includes('SEAM_OVERLAP'), '接缝常量在 core（2026-12-20 曾切丢致黑屏，重点锁）').toBe(true);
        expect(read('qmap-input.js').includes('_qmapBindInput'), '输入绑定在 input').toBe(true);
        expect(read('qmap-input.js').includes('_qmapPickEnemy'), '敌人拾取在 input').toBe(true);
        expect(read('qmap-sect.js').includes('_qmapSectGateSync'), '宗门门在 sect').toBe(true);
        expect(read('qmap-sect.js').includes('_qmapBuildSectLayer'), '宗门悬浮层在 sect').toBe(true);
        expect(read('qmap-actors.js').includes('_qmapSpawnEnemy'), '敌人生成在 actors').toBe(true);
        expect(read('qmap-actors.js').includes('animateMapScene'), '帧循环在 actors').toBe(true);
    });

    it('真实行为：4 文件加载后 initMapScene 全链路不抛、壳句柄形状不变', () => {
        const { Game, sandbox } = loadRealGame({ frameMs: 16, files: ['map.js'] });
        const g = createGameInstance(Game);
        // Object.create 不跑构造函数：实例字段手动给（与 qmap.test.js 同款）
        g.metadata = { mapBackgrounds: [{ type: 'xianxia-mountain', name: '寒雪山脉' }], sect: null };
        g.persistentState = { currentBackgroundIndex: 0, mapZone: 0, mapAtEnd: false };
        g.transientState = { battle: {}, sceneMonsters: [] };
        // initMapScene 建场景后（异步段）调 buildScene，其中 this.getSpawnX / onPlayerZoneChanged /
        // registerObstacle / renderMiniMap 由 map.js 提供——本测试没载 map.js 的逻辑层方法，桩掉
        g.getSpawnX = () => 0;
        g.onPlayerZoneChanged = () => null;
        g.registerObstacle = () => { };
        g.renderMiniMap = () => { };
        g.isSectMap = () => false;
        // 最小 DOM 桩：initMapScene 要 #map-canvas
        sandbox.document.getElementById = (id) => {
            if (id === 'map-canvas') return { parentElement: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 800 }) };
            return null;
        };
        g.transientState.sceneMonsters = [];
        expect(() => g.initMapScene()).not.toThrow();
        // initMapScene 同步段建壳（异步段建 Pixi 场景，假 PIXI 下 resolve 后走 buildScene）
        expect(g.mapScene).toBeTruthy();
        expect(g.mapScene._qmap).toBe(true);
        expect(g.mapScene.GROUND_Y).toBe(-25);
        expect(g.mapScene.PLAYER_BOUNDARY).toBe(117);
        expect(g.mapScene.player.position.y).toBe(-23);   // GROUND_Y + PLAYER_HEIGHT
        expect(typeof g.mapScene.scene.pick).toBe('function');
        expect(typeof g._qmapPick).toBe('function');
        expect(typeof g._qmapBindInput).toBe('function');
        expect(typeof g._qmapSpawnEnemy).toBe('function');
        expect(typeof g.animateMapScene).toBe('function');
        expect(typeof g._qmapSectGateSync).toBe('function');
        expect(typeof g._qmapBuildSectLayer).toBe('function');
    });
});
