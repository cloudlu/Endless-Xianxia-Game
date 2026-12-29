/**
 * 加载真实的浏览器端游戏源码（game.js / battle2d.js）供 vitest 使用。
 *
 * 这些文件依赖 PIXI / DOM / rAF，无法在 node 里直接 import；但它们顶层只有
 * class 声明 / 原型挂载，没有其它副作用，因此可以用 vm 隔离加载后
 * 直接取到 EndlessCultivationGame 构造函数，再用 Object.create(prototype) 造实例
 * 并按需打桩——这样测试执行的是**真实实现**，而不是测试里复制的一份 mock。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, '..', '..');

/** "什么元素都没有"的 DOM：getElementById → null；createElement → 带 classList / style 的空元素 */
function makeNullDom() {
    const mkEl = () => {
        const el = { style: {}, children: [], classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, contains(c) { return this._s.has(c); } },
            appendChild(c) { this.children.push(c); return c; }, removeChild(c) { this.children = this.children.filter(x => x !== c); return c; } };
        return el;
    };
    return { getElementById: () => null, createElement: () => mkEl(), querySelector: () => null, querySelectorAll: () => [] };
}

/**
 * @param {object} [opts]
 * @param {number} [opts.frameMs=250]  每次 Date.now() 推进的时间（battle2d.js 用它算动画进度）
 * @param {string[]} [opts.files]      额外加载的根目录脚本文件名（按顺序，在 game.js 之后）
 * @param {string[]} [opts.without]    跳过默认列表里的这些脚本（如 'src/combat/SkillFx.js'：测「表未加载」的降级路径——class 声明是词法绑定，事后 delete window.SkillFx 拦不住）
 * @returns {{ Game: Function, sandbox: object, flushRaf: () => void, clock: {now:number} }}
 */
export function loadRealGame({ frameMs = 250, files = [], without = [] } = {}) {
    // 可控时钟：battle2d.js 用 Date.now() 计算动画进度，每执行一帧推进 frameMs
    const clock = { now: 1700000000000 };
    const FakeDate = class FakeDate extends Date {
        constructor(...args) {
            if (args.length === 0) super(clock.now);
            else super(...args);
        }
        static now() {
            const t = clock.now;
            clock.now += frameMs; // 每次读取时间视为推进一帧
            return t;
        }
    };

    const sandbox = {
        requestAnimationFrame: (cb) => { sandbox.__rafQueue.push(cb); return sandbox.__rafQueue.length; },
        cancelAnimationFrame: () => {},
        console,
        Date: FakeDate,
        Math,
        JSON,
        // battle2d.js 开头有 "PIXI 未加载则整体跳过" 的守卫；这里给个占位让原型方法挂上。
        // 真正需要渲染的用例不在这里跑（见 tests/combat/battle2d.test.js 的记录式 PIXI 桩）。
        // Assets.load（2026-12-29 qmap 拆分）：qmap-core.initMapScene 预加载段图/立绘必调 loadTex →
        // PIXI.Assets.load——返回"已到纹理"（宽高随意，mapper 只用它算总宽/段高）。此前只有 battle2d 原型挂载
        // 不需要它；qmap 加入默认清单后成为必需。
        PIXI: {
            Assets: { load: (u) => Promise.resolve({ width: 2048, height: 1152, __url: u }) },
            Texture: { EMPTY: { width: 100, height: 100 } },
        },
        // 源码在 vm 里跑，vi.stubGlobal('document') 挂的是宿主 globalThis、这里看不见。
        // 默认给一个"什么元素都没有"的 DOM（getElementById → null，走源码里的 if (element) 守卫）；
        // 要断言写到了哪个元素，就覆盖 sandbox.document.getElementById（见 tests/ui、tests/dungeon）。
        document: makeNullDom(),
        // 透传宿主定时器：vi.useFakeTimers() 才能接管沙箱里的定时器
        setTimeout: (...a) => setTimeout(...a),
        clearTimeout: (...a) => clearTimeout(...a),
        setInterval: (...a) => setInterval(...a),
        clearInterval: (...a) => clearInterval(...a),
    };
    sandbox.__rafQueue = [];
    sandbox.__clock = clock;
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    const context = vm.createContext(sandbox);
    // class 声明是词法绑定，不会挂到全局对象上，因此在脚本末尾显式取值
    const getGame = () => vm.runInContext('EndlessCultivationGame', context);
    // Set 去重贯穿全程（2026-12-29 game 拆分）：主加载点与补丁循环共享 loaded 集——
    // 调用方显式传 files: ['game.js'] 时不会双重加载（vm 里 class 词法绑定，重复执行直接 SyntaxError）。
    const loaded = new Set();
    const loadOne = (f) => {
        if (loaded.has(f) || without.includes(f)) return;
        loaded.add(f);
        vm.runInContext(readFileSync(join(ROOT, f), 'utf8'), context, { filename: f });
    };
    loadOne('game.js');   // 类壳最先：constructor 状态区 / static / getter / init 生命周期 / 存档迁移
    // sizes.js：地图坐标基准（SIZES.MAP_HALF_WIDTH / GROUND_Y / 碰撞阈值）。与 index.html 的脚本顺序一致——
    // game.js 之后、其余脚本之前；map.js::_mapBoundary / battle2d.js::_b2dLoadBg 等会读它
    {
        const sandbox_module = { exports: {} };
        sandbox.module = sandbox_module;
        vm.runInContext(readFileSync(join(ROOT, 'sizes.js'), 'utf8'), context, { filename: 'sizes.js' });
        delete sandbox.module;
    }
    // battle2d.js 顶层只有原型挂载（动画 / 多敌人 / 血条），不需要 PIXI / DOM；需要真实渲染的用例见 tests/utils/loadBattle2d.js
    // qart.js / qbar.js 先于 battle2d.js 加载（与 index.html 一致）：资源表 / 立绘 URL / 纹理缓存 / 血条壳。
    // 这两个文件只要求 PIXI 存在（占位即可），loadTex 在被调用时才会碰 PIXI.Assets。
    // EnemyScaling.js / SkillFx.js（2026-12-20）：怪物标尺 / 技能表现配置表，纯数据经典脚本；浏览器里由 index.html 加载并挂 window。
    // qmap-core → qmap-input/sect/actors（2026-12-29 拆分，TODO L107）：core 建 QM 命名空间必须最先，与 index.html 顺序一致。
    // map → map-spawn/minimap/nav（2026-12-29 拆分，TODO L116）：map.js 场景生命周期最先，与 index.html 顺序一致。
    // Set 去重：调用方显式传 files: ['map.js', …] 时不再重复加载（vm 里顶层 const 重复声明会直接 SyntaxError）。
    // game → game-world/combat-flow/inventory/ui-modal（2026-12-29 拆分，TODO L116）：类壳最先（上面 loadOne），补丁随后。
    const scriptList = [
        'game-world.js', 'game-combat-flow.js', 'game-inventory.js', 'game-ui-modal.js',
        'qart.js', 'qfacing.js', 'qbar.js', 'battle2d.js', 'battle2d-anim.js', 'battle2d-combat.js', 'src/combat/EnemyScaling.js', 'src/combat/SkillFx.js', 'src/combat/CombatEngine.js',
        'qmap-core.js', 'qmap-input.js', 'qmap-sect.js', 'qmap-actors.js',
        'map.js', 'map-spawn.js', 'map-minimap.js', 'map-nav.js', ...files,
    ];
    for (const f of scriptList) loadOne(f);

    /** 反复执行 rAF 队列直到为空；每次 Date.now() 读取都会推进一帧（见 FakeDate），动画会自然走到终点 */
    const flushRaf = () => {
        const queue = sandbox.__rafQueue;
        let guard = 0;
        while (queue.length && guard++ < 1000) {
            const cbs = queue.splice(0, queue.length);
            cbs.forEach(cb => cb());
        }
    };

    return { Game: getGame(), sandbox, flushRaf, clock };
}

/** 造一个带真实原型、但没有跑构造函数的游戏实例 */
export function createGameInstance(Game) {
    return Object.create(Game.prototype);
}
