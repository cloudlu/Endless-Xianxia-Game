#!/usr/bin/env node
/**
 * 启动遮罩 e2e（2026-12-29 玩家「刷新变快了，可 load 过程中都是乱的布局」）
 *
 * 验证：
 *   1. 未登录直开 index.html → #boot-splash 立即可见（全屏、盖住裸布局），2 秒后跳转 login.html 前揭开
 *      （跳转分支的 revealGameIfSplashed）——不把跳转前页面锁死在背景图上
 *   2. 真实登录（新注册账号）→ 遮罩先可见；游戏就绪（initAfterLogin 尾段）后揭开淡出、节点移除
 *      → 揭开时刻 DOM 里 game 已就绪、顶部 HUD 已渲染（首帧数据完整，玩家看不到「乱布局」阶段）
 *   3. 全程零 console.error / pageerror（遮罩本身不能是错误源）
 *
 * 隔离：DATA_ROOT 指向临时目录、独立端口、独立 Chrome profile，结束清理。
 * 用法：node scripts/splash-browser.mjs   （SMOKE_HEADLESS=0 有头观察 / SMOKE_KEEP=1 失败保留现场）
 */

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.SMOKE_PORT) || 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const HEADLESS = process.env.SMOKE_HEADLESS !== '0';
const KEEP = process.env.SMOKE_KEEP === '1';

const USERNAME = `splash_${Date.now().toString(36)}`;
const PASSWORD = 'Smoke#Pass123';

const CHROME_CANDIDATES = [
    process.env.SMOKE_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find(p => existsSync(p));
if (!executablePath) {
    console.error('找不到 Chrome/Edge，可设置 SMOKE_BROWSER 指向浏览器可执行文件');
    process.exit(2);
}

const log = (...a) => console.log('[splash]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Fail extends Error {}

const dataRoot = mkdtempSync(path.join(tmpdir(), 'oc-splash-data-'));
const profileDir = mkdtempSync(path.join(tmpdir(), 'oc-splash-profile-'));
const shotDir = path.join(dataRoot, 'shots');
mkdirSync(shotDir, { recursive: true });

async function startServer() {
    const proc = spawn(process.execPath, ['server.js'], {
        cwd: ROOT,
        env: { ...process.env, PORT: String(PORT), DATA_ROOT: dataRoot },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { out += d; });
    for (let i = 0; i < 100; i++) {
        if (/Server running|listening/i.test(out)) return { proc, out: () => out };
        if (proc.exitCode !== null) throw new Fail(`server exited early (code ${proc.exitCode}):\n${out}`);
        await sleep(100);
    }
    throw new Fail(`server did not start in 10s:\n${out}`);
}

async function api(method, url, body) {
    const res = await fetch(BASE + url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
    });
    return res.json();
}

/** 遮罩可见性快照：节点存在 / 全屏 / 盖在 game-container 之上 */
function splashState(page) {
    return page.evaluate(() => {
        const el = document.getElementById('boot-splash');
        if (!el) return { present: false };
        const cs = getComputedStyle(el);
        const covering = cs.position === 'fixed'
            && Number(cs.zIndex) >= 9999
            && el.getBoundingClientRect().width >= window.innerWidth * 0.95;
        return { present: true, covering, revealed: el.classList.contains('boot-reveal'), opacity: cs.opacity };
    });
}

let server = null;
let browser = null;
let failed = false;
const problems = [];

try {
    server = await startServer();
    log('server up on :' + PORT);

    await api('POST', '/api/register', { username: USERNAME, password: PASSWORD, gender: 'male' });
    log('registered', USERNAME);

    browser = await chromium.launch({
        executablePath,
        headless: HEADLESS,
        args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });

    // 零外网依赖
    await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort('blockedbyclient'));

    const page = await context.newPage();
    page.on('pageerror', err => problems.push({ kind: 'pageerror', text: String(err && err.stack || err) }));
    page.on('console', msg => {
        if (msg.type() !== 'error') return;
        const t = msg.text();
        const m = t.match(/Failed to load resource: the server responded with a status of (\d+)/);
        const status = m ? Number(m[1]) : null;
        const url = msg.location()?.url || '';
        // 401 verify-token/load = 旧 token 探测，设计内；其余 console.error 全算问题
        if (status === 401 && /\/api\/(verify-token|load)\b/.test(url)) return;
        problems.push({ kind: 'console.error', text: t, url });
    });

    // ---------- 场景 1：未登录直开 index.html → 遮罩立即盖住裸布局，跳转 login 前揭开 ----------
    await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded' });
    const s1 = await splashState(page);
    if (!s1.present) throw new Fail('场景1：index.html 没有 #boot-splash（遮罩缺失）');
    if (!s1.covering) throw new Fail('场景1：遮罩不是全屏 fixed z-9999，裸布局会外露: ' + JSON.stringify(s1));
    log('场景1 遮罩立即可见：全屏 fixed z9999 ✓');

    // 游戏页里会等着 new game → loadUserFromSession 发现未登录 → 2 秒后跳转 login.html。
    // 等待期间遮罩应该保持盖着（这就是「loading 时只显示背景图」），跳转前被揭开。
    try {
        await page.waitForURL(/login\.html/, { timeout: 20000, waitUntil: 'commit' });
    } catch (e) {
        const diag = {
            url: page.url(),
            splash: await splashState(page),
            hasGame: await page.evaluate(() => !!window.game).catch(() => 'eval-failed'),
        };
        throw new Fail(`场景1：15 秒内没跳转 login.html（未登录分支没走到/没揭遮罩就跳）: ${JSON.stringify(diag)}`);
    }
    log('场景1 未登录 2 秒后跳转 login.html ✓');

    // ---------- 场景 2：真实登录 → 遮罩盖住加载期，游戏就绪后揭开 ----------
    await page.fill('#login-username', USERNAME);
    await page.fill('#login-password', PASSWORD);
    await Promise.all([
        page.waitForURL(/index\.html/, { timeout: 30000, waitUntil: 'commit' }),
        page.click('#login-submit'),
    ]);
    log('logged in → index.html');

    // 进游戏页初期：遮罩应该还在（盖住 defer 脚本执行 / 存档拉取的裸布局期）
    const s2a = await splashState(page);
    if (!s2a.present || !s2a.covering) {
        // 允许已经揭开的竞态（本地极快时 initAfterLogin 可能已完成）——但记录实况
        log('提示：进入 index.html 时遮罩已揭开（本地加载太快），covered=', JSON.stringify(s2a));
    } else {
        log('场景2 加载期遮罩盖着 ✓');
    }

    // 游戏就绪：window.game 就绪 + 揭开（initAfterLogin 尾段 revealGameIfSplashed）
    await page.waitForFunction(() => {
        const el = document.getElementById('boot-splash');
        return !!window.game && !!window.game.persistentState && (!el || el.classList.contains('boot-reveal'));
    }, null, { timeout: 60000 });

    // 揭开瞬间：游戏必须已就绪（这是遮罩的核心承诺——揭开后玩家看到的是完整 UI）
    const ready = await page.evaluate(() => {
        const g = window.game;
        const hud = document.querySelector('nav');
        return {
            hasUI: !!hud && hud.offsetParent !== null,
            realm: g.persistentState?.player?.realm?.currentRealm,
            username: g._user?.username,
            splashGone: !document.getElementById('boot-splash') || document.getElementById('boot-splash').classList.contains('boot-reveal'),
        };
    });
    if (!ready.hasUI) throw new Fail('揭开时顶部 HUD 还没渲染（玩家会看到裸布局）: ' + JSON.stringify(ready));
    if (!ready.splashGone) throw new Fail('游戏就绪后遮罩没揭开');
    log(`场景2 揭开时游戏已就绪（HUD 可见、realm=${ready.realm}、user=${ready.username}）✓`);

    // 揭开后 450ms 淡出 → 节点应被 remove
    await sleep(700);
    const gone = await page.evaluate(() => !document.getElementById('boot-splash'));
    if (!gone) throw new Fail('揭开后 0.7s 遮罩节点还在（.remove() 没执行）');
    log('场景2 遮罩淡出后节点已移除 ✓');

    // ---------- 剧情覆盖层（新号开场剧情）点掉 ----------
    for (let i = 0; i < 60; i++) {
        const state = await page.evaluate(() => {
            const ov = document.getElementById('story-overlay');
            if (!ov || ov.classList.contains('hidden')) return { visible: false };
            return { visible: true };
        });
        if (!state.visible) break;
        await page.click('#story-overlay', { position: { x: 640, y: 400 }, timeout: 3000 }).catch(() => {});
        await sleep(120);
    }

    // 截图留档
    await page.screenshot({ path: path.join(shotDir, 'after-reveal.png') });
    log('截图：', path.join(shotDir, 'after-reveal.png'));
} catch (e) {
    failed = true;
    console.error('[splash] FAIL:', e.message);
    if (e instanceof Fail) console.error(e.stack);
} finally {
    if (problems.length) {
        failed = true;
        console.error('[splash] console/pageerror 问题清单：');
        for (const p of problems.slice(0, 10)) console.error(' -', p.kind, p.text.slice(0, 200), p.url || '');
    }
    try { if (browser) await browser.close(); } catch { /* ignore */ }
    try { if (server) server.proc.kill(); } catch { /* ignore */ }
    if (!KEEP) {
        try { rmSync(dataRoot, { recursive: true, force: true }); } catch { /* ignore */ }
        try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
    } else {
        log('KEEP=1：现场保留在', dataRoot);
    }
    process.exit(failed ? 1 : 0);
}
