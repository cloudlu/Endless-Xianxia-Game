#!/usr/bin/env node
/**
 * 副本入口实机回归（TODO L43，2026-12-28）
 *
 * 走查整条路径：注册 → 登录 → 进游戏 → enterDungeon → startNextBattle（场景壳切换：
 * game-area-container 隐藏 / battle-modal 显示 / exit-dungeon-btn 显隐 / #dungeon-progress）
 * → 点 #attack-btn 打 3 场 → onBattleVictory → startNextBattle（1.5s）→ … → completeDungeon
 * （奖励 + closeBattleModal + showDungeonComplete）→ 回地图（game-area-container 恢复显示）
 * → 手动退出链 exitDungeonManually（确认框 → 消耗次数 → restorePlayerState）
 * 全程 console 零错误 + 零外网请求（与 smoke-browser.mjs 同标准）。
 *
 * 隔离保证（与 smoke-browser.mjs 同一套）：
 *   - 服务端用 DATA_ROOT 指到临时目录（users/ saves/ data/ 全部不碰仓库真实数据）
 *   - 独立端口 3999（错开 smoke 的 3998）
 *   - 结束后无论成败都关服务、删临时目录（失败保留现场）
 *
 * 用法：
 *   node scripts/dungeon-browser-check.mjs
 *   SMOKE_HEADLESS=0 node scripts/dungeon-browser-check.mjs   # 有头观察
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

const USERNAME = `dgn_${Date.now().toString(36)}`;
const PASSWORD = 'Dgn#Pass123';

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

const log = (...a) => console.log('[dgn-smoke]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Fail extends Error {}

/** 开场剧情 / 战斗中剧情（#story-overlay）像真人一样点掉 */
async function dismissStory(page, label = '') {
    for (let i = 0; i < 60; i++) {
        const state = await page.evaluate(() => {
            const ov = document.getElementById('story-overlay');
            if (!ov || ov.classList.contains('hidden')) return { visible: false };
            const choices = [...document.querySelectorAll('#story-choices button, #story-choices .choice, #story-choices [role=button]')].filter(b => b.offsetParent !== null);
            return { visible: true, hasChoices: choices.length > 0 };
        });
        if (!state.visible) return true;
        if (state.hasChoices) {
            await page.locator('#story-choices button, #story-choices [role=button]').first().click({ timeout: 3000 }).catch(() => {});
        } else {
            await page.click('#story-overlay', { position: { x: 640, y: 400 }, timeout: 3000 }).catch(() => {});
        }
        await sleep(120);
    }
    throw new Fail(`story overlay never went away${label ? ' ' + label : ''}`);
}

// ---------- 临时数据目录 ----------
const dataRoot = mkdtempSync(path.join(tmpdir(), 'oc-dgn-data-'));
const profileDir = mkdtempSync(path.join(tmpdir(), 'oc-dgn-profile-'));
const shotDir = path.join(dataRoot, 'shots');
mkdirSync(shotDir, { recursive: true });
log('DATA_ROOT =', dataRoot);

// ---------- 启动服务 ----------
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

async function api(method, url, body, token) {
    const res = await fetch(BASE + url, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* non-json */ }
    return { status: res.status, json, text };
}

// ---------- 主流程 ----------
let server = null;
let browser = null;
let failed = false;
let allConsole = [];
let problems = [];

try {
    server = await startServer();
    log(`server up on :${PORT}`);

    const reg = await api('POST', '/api/register', { username: USERNAME, password: PASSWORD, gender: 'male' });
    if (!(reg.status === 200 && reg.json?.success)) throw new Fail(`register failed: ${reg.status} ${reg.text}`);
    log('registered', USERNAME);

    browser = await chromium.launch({
        executablePath,
        headless: HEADLESS,
        args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
    const page = await context.newPage();

    // 零外网依赖：任何对非 127.0.0.1 的请求都视为回归
    const externalRequests = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => {
        externalRequests.push(route.request().url());
        route.abort('blockedbyclient');
    });

    // 控制台采集：零容忍（401 verify-token/load 是设计内行为，与 smoke 同口径豁免）
    allConsole = [];
    problems = [];
    page.on('pageerror', err => { const t = String(err && err.stack || err); problems.push({ kind: 'pageerror', text: t }); allConsole.push({ type: 'pageerror', text: t }); });
    page.on('console', msg => {
        allConsole.push({ type: msg.type(), text: msg.text() });
        if (msg.type() === 'error') {
            const t = msg.text();
            const m = t.match(/Failed to load resource: the server responded with a status of (\d+)/);
            if (m) {
                const status = Number(m[1]);
                const url = msg.location()?.url || '';
                if (status === 401 && /\/api\/(verify-token|load)\b/.test(url)) return;
            }
            problems.push({ kind: 'console.error', text: t, url: msg.location()?.url });
        }
    });

    // 登录 → 进游戏
    await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
    await page.fill('#login-username', USERNAME);
    await page.fill('#login-password', PASSWORD);
    await Promise.all([
        page.waitForURL(/index\.html/, { timeout: 30000, waitUntil: 'commit' }),
        page.click('#login-submit'),
    ]);
    log('logged in → index.html');

    await page.waitForFunction(() => !!window.game && !!window.game.persistentState, null, { timeout: 60000 });
    await page.waitForFunction(() => {
        const g = window.game;
        return g && (g._serverTimeOffset !== undefined || (g.persistentState?.player?.level ?? 0) > 0 || g._loadComplete === true);
    }, null, { timeout: 15000 }).catch(() => {});
    await sleep(1500);
    await dismissStory(page, 'after login');
    log('game booted');

    // 前置：副本系统挂载 + 3 本难度可进
    const pre = await page.evaluate(() => {
        const g = window.game;
        return {
            hasDungeon: !!(g.dungeon && typeof g.dungeon.enterDungeon === 'function'),
            hasAttack: typeof g.attackEnemy === 'function',
            hasConfirm: typeof g.showConfirmModal === 'function',
            dungeons: Object.keys(g.metadata?.resourceDungeons || {}),
        };
    });
    log('pre-check:', JSON.stringify(pre));
    if (!pre.hasDungeon) throw new Fail('game.dungeon missing enterDungeon');
    if (!pre.hasAttack) throw new Fail('game missing attackEnemy');

    // ---------- 进副本：走真实 UI 链（showDungeonList → 点第一张卡 → 点「简单」）----------
    const opened = await page.evaluate(() => {
        const g = window.game;
        if (typeof g.showDungeonList !== 'function') return { ok: false, why: 'no showDungeonList' };
        g.showDungeonList();
        return { ok: true };
    });
    if (!opened.ok) throw new Fail('showDungeonList missing');
    await sleep(600);
    const listState = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('[data-dungeon-id], #dungeon-list [class*=card], #dungeon-modal [onclick*=enterDungeon]')];
        return { cardCount: cards.length, modalVisible: !document.getElementById('dungeon-modal')?.classList.contains('hidden') };
    });
    log('dungeon list:', JSON.stringify(listState));

    // 直接调真实 enterDungeon（UI 卡片生成器各版本不一，入口函数才是被测主体；列表 UI 已确认能开）
    const enter = await page.evaluate(() => {
        const g = window.game;
        const id = Object.keys(g.metadata.resourceDungeons)[0];
        const lv = g.persistentState.player.level;
        g.dungeon.enterDungeon(id, 'easy');
        return {
            id, lv,
            inBattle: g.transientState.battle.inBattle,
            hasEnemy: !!(g.transientState.enemy && g.transientState.enemy.maxHp > 0),
            queueLen: g.dungeon.enemyQueue.length,
            currentDungeon: g.dungeon.currentDungeon,
            areaHidden: document.getElementById('game-area-container').classList.contains('hidden'),
            battleVisible: !document.getElementById('battle-modal').classList.contains('hidden'),
            exitBtnShown: !document.getElementById('exit-dungeon-btn')?.classList.contains('hidden'),
            progressShown: !document.getElementById('dungeon-progress')?.classList.contains('hidden'),
        };
    });
    log('enterDungeon:', JSON.stringify(enter));
    if (!enter.inBattle) throw new Fail('enterDungeon did not enter battle');
    if (!enter.hasEnemy) throw new Fail('enterDungeon produced no enemy');
    if (enter.queueLen !== 3) throw new Fail(`enemyQueue.length = ${enter.queueLen}, expected 3 (easy)`);
    if (!enter.areaHidden) throw new Fail('game-area-container not hidden after enterDungeon');
    if (!enter.battleVisible) throw new Fail('battle-modal not shown after enterDungeon');
    if (!enter.exitBtnShown) throw new Fail('exit-dungeon-btn not shown after enterDungeon');
    if (!enter.progressShown) throw new Fail('#dungeon-progress not shown after enterDungeon');

    // 等场景就绪（首次创建 ~2s），然后关掉战斗中可能弹的剧情
    await page.waitForFunction(() => window.game.battleScene && window.game.battleScene.isSceneReady && !window.game.battleScene.isAttacking, null, { timeout: 20000 });
    await dismissStory(page, 'after entering dungeon battle');
    log('dungeon battle scene ready');

    // ---------- 打满 3 场：点真实 #attack-btn（新号打不死高阶怪，反复点直到副本推进）----------
    for (let battle = 1; battle <= 3; battle++) {
        // 第 2/3 场开头：上一场胜利后有 1s（onBattleVictory 延迟）+ 1.5s（startNextBattle 换怪）窗口，
        // 采样瞬间可能不在战斗态——先等重新进入战斗，再断言
        if (battle > 1) {
            await page.waitForFunction(() => window.game.transientState.battle.inBattle
                && (window.game.transientState.enemy?.hp ?? 0) > 0
                && window.game.battleScene?.isSceneReady
                && !window.game.battleScene.isAttacking, null, { timeout: 15000 }).catch(() => {});
        }
        const st = await page.evaluate(() => ({
            inBattle: window.game.transientState.battle.inBattle,
            eHp: window.game.transientState.enemy?.hp ?? 0,
            idx: window.game.dungeon.currentEnemyIndex,
        }));
        if (!st.inBattle || st.eHp <= 0) throw new Fail(`battle ${battle}: not in battle (idx=${st.idx})`);

        // 反复点击直到当前副本索引推进到 battle（副本怪等级随玩家，一刀打不死属正常）；
        // 30s 内没推进 = 链路断了（onBattleVictory / startNextBattle / enemyDefeated 任一环节）
        const deadline = Date.now() + 30000;
        let advanced = false;
        while (Date.now() < deadline) {
            const cur = await page.evaluate(() => ({
                idx: window.game.dungeon.currentEnemyIndex,
                inBattle: window.game.transientState.battle.inBattle,
                dungeonNull: window.game.dungeon.currentDungeon === null,
                eHp: window.game.transientState.enemy?.hp ?? 0,
                ready: window.game.battleScene && !window.game.battleScene.isAttacking,
            }));
            if (cur.idx >= battle || (battle === 3 && cur.dungeonNull)) { advanced = true; break; }
            if (!cur.inBattle) throw new Fail(`battle ${battle}: dropped out of battle mid-fight (idx=${cur.idx})`);
            if (cur.ready) {
                await page.click('#attack-btn').catch(() => {});
                await sleep(300);
            } else {
                await sleep(150);
            }
        }
        if (!advanced) {
            const s = await page.evaluate(() => ({ inBattle: window.game.transientState.battle.inBattle, eHp: window.game.transientState.enemy?.hp ?? 0, idx: window.game.dungeon.currentEnemyIndex, complete: window.game.dungeon.currentDungeon === null }));
            throw new Fail(`battle ${battle}: dungeon did not advance — ${JSON.stringify(s)}`);
        }
        await dismissStory(page, `after battle ${battle}`);
        log(`battle ${battle} won, index advanced to`, await page.evaluate(() => window.game.dungeon.currentEnemyIndex));
    }

    // ---------- 通关断言：completeDungeon 后战斗窗关闭、副本状态清空、地图恢复 ----------
    await page.waitForFunction(() => window.game.dungeon.currentDungeon === null && !window.game.transientState.battle.inBattle, null, { timeout: 20000 });
    const done = await page.evaluate(() => ({
        dungeonNull: window.game.dungeon.currentDungeon === null,
        battleClosed: document.getElementById('battle-modal').classList.contains('hidden'),
        areaBack: !document.getElementById('game-area-container').classList.contains('hidden'),
        exitBtnHidden: document.getElementById('exit-dungeon-btn').classList.contains('hidden'),
        progressHidden: document.getElementById('dungeon-progress').classList.contains('hidden'),
        mapSceneAlive: !!window.game.mapScene,
    }));
    log('completeDungeon:', JSON.stringify(done));
    if (!done.dungeonNull) throw new Fail('dungeon state not cleared after completion');
    if (!done.battleClosed) throw new Fail('battle-modal not closed after completion');
    if (!done.areaBack) throw new Fail('game-area-container not restored after completion');
    if (!done.exitBtnHidden) throw new Fail('exit-dungeon-btn not hidden after completion');
    if (!done.progressHidden) throw new Fail('#dungeon-progress not hidden after completion');

    // ---------- 手动退出链：再进一次 → exitDungeonManually（确认框 → 消耗次数 → 退出）----------
    await page.evaluate(() => {
        const g = window.game;
        const id = Object.keys(g.metadata.resourceDungeons)[0];
        g.dungeon.enterDungeon(id, 'easy');
    });
    await sleep(800);
    const reEnter = await page.evaluate(() => ({
        inBattle: window.game.transientState.battle.inBattle,
        hpBefore: window.game.persistentState.player.hp,
    }));
    if (!reEnter.inBattle) throw new Fail('re-enter dungeon failed');
    await dismissStory(page, 're-enter');

    const exitResult = await page.evaluate(() => {
        const g = window.game;
        const attemptsBefore = g.dungeon.getCurrentAttempts(Object.keys(g.metadata.resourceDungeons)[0], 'easy');
        // 不 await：showConfirmModal 弹 #alert-modal 等玩家点按钮，evaluate 里 await 会永久挂起。
        // 让 exitDungeonManually 的 Promise 挂着，确认框出来后由 Playwright 点「退出」按钮 resolve 它。
        g.dungeon.exitDungeonManually();
        return { attemptsBefore };
    });
    // 等确认框出现并点「退出」（#close-alert-modal 是确定按钮）
    await page.waitForSelector('#alert-modal:not(.hidden)', { timeout: 5000 });
    await page.click('#close-alert-modal');
    await sleep(1200);
    const afterExit = await page.evaluate(er => ({
        attemptsBefore: er.attemptsBefore,
        attemptsUsed: window.game.dungeon.getCurrentAttempts(Object.keys(window.game.metadata.resourceDungeons)[0], 'easy'),
        inBattle: window.game.transientState.battle.inBattle,
        battleClosed: document.getElementById('battle-modal').classList.contains('hidden'),
        dungeonNull: window.game.dungeon.currentDungeon === null,
        areaBack: !document.getElementById('game-area-container').classList.contains('hidden'),
    }), exitResult);
    log('manual exit:', JSON.stringify(afterExit));
    if (afterExit.attemptsUsed !== afterExit.attemptsBefore + 1) throw new Fail(`exitDungeonManually did not consume an attempt (${afterExit.attemptsBefore} -> ${afterExit.attemptsUsed})`);
    if (afterExit.inBattle) throw new Fail('still in battle after manual exit');
    if (!afterExit.battleClosed) throw new Fail('battle-modal not closed after manual exit');
    if (!afterExit.dungeonNull) throw new Fail('dungeon state not cleared after manual exit');
    if (!afterExit.areaBack) throw new Fail('game-area-container not restored after manual exit');

    // ---------- 终检：控制台零错误 + 零外网 ----------
    if (externalRequests.length) {
        for (const u of externalRequests) console.error(`  x [external] ${u}`);
        throw new Fail(`${externalRequests.length} external request(s)`);
    }
    if (problems.length) {
        for (const p of problems) console.error(`  x [${p.kind}] ${p.text}\n      @ ${p.url || ''}`);
        throw new Fail(`${problems.length} console error(s) / page error(s) during dungeon run`);
    }

    log('RESULT: PASS');
} catch (err) {
    failed = true;
    console.error('[dgn-smoke] RESULT: FAIL');
    console.error(err && err.stack || err);
    if (browser) {
        const ctx = browser.contexts()[0];
        const page = ctx?.pages()[0];
        if (page) {
            const shot = path.join(shotDir, 'failure.png');
            await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
            console.error('[dgn-smoke] screenshot:', shot);
            try {
                const diag = await page.evaluate(() => {
                    const g = window.game;
                    const logEl = document.getElementById('battle-log-content');
                    return {
                        inBattle: g?.transientState?.battle,
                        dungeon: g?.dungeon && { currentDungeon: g.dungeon.currentDungeon, idx: g.dungeon.currentEnemyIndex, queueLen: g.dungeon.enemyQueue?.length },
                        battleLog: logEl ? [...logEl.children].map(p => p.textContent).slice(-25) : null,
                    };
                });
                console.error('[dgn-smoke] diag:', JSON.stringify(diag, null, 2));
            } catch (e) { console.error('[dgn-smoke] diag failed:', e); }
            console.error('[dgn-smoke] console messages (last 40):');
            for (const m of allConsole.slice(-40)) console.error(`   [${m.type}] ${m.text}`);
        }
    }
    process.exitCode = 1;
} finally {
    if (browser) await browser.close().catch(() => {});
    if (server) {
        server.proc.kill();
        await sleep(500);
    }
    if (!failed) {
        try { rmSync(dataRoot, { recursive: true, force: true }); } catch { /* ignore */ }
        try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
    } else {
        console.error('[dgn-smoke] kept artifacts:', dataRoot);
    }
}
