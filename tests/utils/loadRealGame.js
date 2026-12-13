/**
 * 加载真实的浏览器端游戏源码（game.js / battle3d.js）供 vitest 使用。
 *
 * 这些文件依赖 BABYLON / DOM / rAF，无法在 node 里直接 import；但它们顶层只有
 * class 声明 / 原型挂载 / 场景配置常量，没有其它副作用，因此可以用 vm 隔离加载后
 * 直接取到 EndlessCultivationGame 构造函数，再用 Object.create(prototype) 造实例
 * 并按需打桩——这样测试执行的是**真实实现**，而不是测试里复制的一份 mock。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, '..', '..');

/**
 * @param {object} [opts]
 * @param {number} [opts.frameMs=250]  每次 Date.now() 推进的时间（battle3d.js 用它算动画进度）
 * @param {string[]} [opts.files]      额外加载的根目录脚本文件名（按顺序，在 game.js 之后）
 * @returns {{ Game: Function, sandbox: object, flushRaf: () => void, clock: {now:number} }}
 */
export function loadRealGame({ frameMs = 250, files = [] } = {}) {
    // battle3d.js 顶部的场景配置用到了 BABYLON.Color3/Color4；这里只需要它们能被构造（纯数据）
    const Color3 = class Color3 { constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; } };
    const Color4 = class Color4 { constructor(r = 0, g = 0, b = 0, a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; } };

    // 可控时钟：battle3d.js 用 Date.now() 计算动画进度，每执行一帧推进 frameMs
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
        BABYLON: { Color3, Color4 },
        console,
        Date: FakeDate,
        Math,
        JSON,
    };
    sandbox.__rafQueue = [];
    sandbox.__clock = clock;
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    const context = vm.createContext(sandbox);
    // class 声明是词法绑定，不会挂到全局对象上，因此在脚本末尾显式取值
    const getGame = () => vm.runInContext('EndlessCultivationGame', context);
    vm.runInContext(readFileSync(join(ROOT, 'game.js'), 'utf8'), context, { filename: 'game.js' });
    for (const f of ['battle3d.js', ...files]) {
        vm.runInContext(readFileSync(join(ROOT, f), 'utf8'), context, { filename: f });
    }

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
