/**
 * 启动遮罩（2026-12-29 玩家报告「刷新进入游戏变快了，可是 load 过程中都是乱的布局」）：
 *
 * 背景：2026-12-29 刷新性能优化把 boot 提前 ~3 秒（DCL 与图片下载并行），但副作用是
 * defer 脚本执行期 / 存档拉取期 / 地图初始化期，页面裸布局（HUD / 面板骨架）先于样式
 * 与数据就绪就被看到——「乱的布局」。
 *
 * 方案：全屏启动遮罩 #boot-splash（内联 CSS + 首帧背景图立即渲染，无 JS 依赖），
 * 挡住 .game-container；游戏就绪（initAfterLogin 的 setTimeout 尾段：地图场景 +
 * UI 首帧 + bindEvents 完）后揭开淡出。未登录 → 跳转 login.html 前保持遮罩
 * （不闪裸布局）。
 *
 * 时机契约：
 *  - index.html：<body> 第一个子元素 = #boot-splash（bg 图 + 淡入动画）；遮罩样式全部内联
 *    （不依赖 tailwind-play 运行时——那正是「乱」的来源之一）
 *  - game.js initAfterLogin 尾段最后一步 → game-world.js P.revealGameIfSplashed()
 *    （有遮罩才移除；幂等；淡出 400ms 后 display:none）
 *  - 失败兜底：遮罩上必须有「8 秒后自动揭开」的 CSS 强制兜底？不——JS 挂了页面本来就
 *    不可玩，但遮罩不能把「跳转登录页」前的页面锁死在背景图上：未登录分支跳转前也揭。
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadGameSrc, normLF } from '../utils/loadGameSrc.js';

const read = (f) => normLF(readFileSync(f, 'utf8'));
const HTML_SRC = read('index.html');
const GAME_ALL_SRC = loadGameSrc(normLF);
const GAME_WORLD_SRC = read('game-world.js');

describe('启动遮罩：index.html 结构（零依赖、立即可见）', () => {
    it('body 第一个子元素 = #boot-splash，内联样式不依赖 tailwind 运行时', () => {
        expect(HTML_SRC).toMatch(/<body[^>]*>\s*<div id="boot-splash"/);
        // 遮罩自带内联 <style>（在 body 内或 head 内），关键属性：fixed 全屏、z 最高、背景图
        expect(HTML_SRC).toMatch(/#boot-splash\s*\{[^}]*position:\s*fixed/);
        expect(HTML_SRC).toMatch(/#boot-splash\s*\{[^}]*z-index:\s*9999/);
        expect(HTML_SRC).toMatch(/#boot-splash[^{]*\{[^}]*background-image:[^}]*\}/);
    });

    it('遮罩背景图是本地 qstyle 资源（无网络依赖）', () => {
        const m = HTML_SRC.match(/#boot-splash[^{]*\{[^}]*background-image:\s*[^;]*?url\((['"]?)([^) '"]+)\1\)/);
        expect(m).not.toBeNull();
        expect(m[2]).toMatch(/^Images\//);
    });

    it('揭示动画：#boot-splash.boot-reveal 淡出（opacity 过渡）', () => {
        expect(HTML_SRC).toMatch(/#boot-splash\.boot-reveal[^{]*\{[^}]*opacity:\s*0/);
        expect(HTML_SRC).toMatch(/#boot-splash[^{]*\{[^}]*transition:[^}]*\}/);
    });
});

describe('启动遮罩：game-world.js 揭示方法（真实源码）', () => {
    const { Game, sandbox } = loadRealGame({ files: [] });
    sandbox.document = {
        getElementById: () => null,
        createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
    };

    function mk() {
        const g = createGameInstance(Game);
        return g;
    }

    it('源码契约：game-world.js 有 P.revealGameIfSplashed', () => {
        expect(GAME_WORLD_SRC).toMatch(/P\.revealGameIfSplashed = function/);
    });

    it('行为：遮罩存在 → 加 boot-reveal + 定时移除', () => {
        const g = mk();
        vi.useFakeTimers();
        const removed = [];
        const el = {
            classList: { add: vi.fn(), remove: vi.fn(), contains: () => false },
            style: {},
            remove: () => removed.push(true),
        };
        sandbox.document.getElementById = (id) => (id === 'boot-splash' ? el : null);
        g.revealGameIfSplashed();
        expect(el.classList.add).toHaveBeenCalledWith('boot-reveal');
        vi.advanceTimersByTime(500);
        expect(removed.length).toBe(1);
        vi.useRealTimers();
    });

    it('行为：遮罩不存在 → 幂等无害', () => {
        const g = mk();
        sandbox.document.getElementById = () => null;
        expect(() => g.revealGameIfSplashed()).not.toThrow();
    });

    it('行为：重复调用幂等（第二次不再加 class）', () => {
        const g = mk();
        vi.useFakeTimers();
        const calls = [];
        const el = {
            classList: { add: (c) => calls.push(c), remove: vi.fn(), contains: (c) => calls.includes(c) },
            style: {},
            remove: () => {},
        };
        sandbox.document.getElementById = (id) => (id === 'boot-splash' ? el : null);
        g.revealGameIfSplashed();
        g.revealGameIfSplashed();   // 第二次：contains('boot-reveal') = true → 跳过
        expect(calls.filter((c) => c === 'boot-reveal').length).toBe(1);
        vi.useRealTimers();
    });
});

describe('启动遮罩：boot 链挂载点（源码契约）', () => {
    it('initAfterLogin 的 setTimeout 尾段调用 revealGameIfSplashed（UI 首帧后揭）', () => {
        expect(GAME_ALL_SRC).toMatch(/this\.revealGameIfSplashed\(\)/);
    });

    it('未登录 / 登录失效跳转 login.html 前也揭（不把跳转前页面锁死在背景图）', () => {
        // loadUserFromSession 的三个跳转分支都在 setTimeout 前调 revealGameIfSplashed
        const jumps = GAME_WORLD_SRC.match(/window\.location\.href = 'login\.html'/g) || [];
        const reveals = GAME_WORLD_SRC.match(/this\.revealGameIfSplashed\(\)/g) || [];
        expect(jumps.length).toBeGreaterThanOrEqual(3);
        expect(reveals.length).toBeGreaterThanOrEqual(3);   // 每个跳转分支前一次 + initAfterLogin 挂载点
    });
});
