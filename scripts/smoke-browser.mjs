#!/usr/bin/env node
/**
 * 浏览器端冒烟测试（Playwright + 本机 Chrome，无头模式）
 *
 * 目的：捕获「只有真实浏览器里跑真实代码才会暴露」的错误，例如：
 *   - rAF 回调里抛出的 ReferenceError（会被 vitest 的 mock 测试完全漏掉）
 *   - 脚本加载顺序 / 全局变量缺失
 *   - 登录 → 进游戏 → 进战斗 → 攻击 → 死亡/胜利 这条主流程上的任何 console.error
 *
 * 隔离保证：
 *   - 服务端用 DATA_ROOT 指到临时目录（users/ saves/ data/ 全部不碰仓库里的真实数据）
 *   - 独立端口（默认 3998）与独立 Chrome 用户目录
 *   - 结束后无论成败都关闭服务、删除临时目录
 *
 * 用法：
 *   node scripts/smoke-browser.mjs               # 默认
 *   SMOKE_HEADLESS=0 node scripts/smoke-browser.mjs   # 有头，便于观察
 *   SMOKE_KEEP=1 node scripts/smoke-browser.mjs       # 失败时保留截图/临时目录
 */

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.SMOKE_PORT) || 3998;
const BASE = `http://127.0.0.1:${PORT}`;
const HEADLESS = process.env.SMOKE_HEADLESS !== '0';
const KEEP = process.env.SMOKE_KEEP === '1';
const ATTACK_ROUNDS = Number(process.env.SMOKE_ROUNDS) || 12;

const USERNAME = `smoke_${Date.now().toString(36)}`;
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

// ---------- 小工具 ----------
const log = (...a) => console.log('[smoke]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Fail extends Error {}

/**
 * 新账号会先播开场剧情（#story-overlay, z-200，盖在战斗弹窗之上）。
 * 像真人一样点掉它：点击翻页；遇到选项就点第一个选项。有上限，避免死循环。
 */
async function dismissStory(page, label = '') {
    for (let i = 0; i < 60; i++) {
        const state = await page.evaluate(() => {
            const ov = document.getElementById('story-overlay');
            if (!ov || ov.classList.contains('hidden')) return { visible: false };
            const choices = [...document.querySelectorAll('#story-choices button, #story-choices .choice, #story-choices [role=button]')].filter(b => b.offsetParent !== null);
            return { visible: true, hasChoices: choices.length > 0, choiceCount: choices.length };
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
const dataRoot = mkdtempSync(path.join(tmpdir(), 'oc-smoke-data-'));
const profileDir = mkdtempSync(path.join(tmpdir(), 'oc-smoke-profile-'));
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

    // 真实注册接口（顺便覆盖 /api/register）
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

    // ---------- 零外网依赖：页面所有资源必须来自本站 ----------
    // 第三方库（tailwind / font-awesome / pixi）已本地化到 lib/；任何对非 127.0.0.1 的请求都视为回归
    const externalRequests = [];
    await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => {
        externalRequests.push(route.request().url());
        route.abort('blockedbyclient');
    });

    // ---------- 控制台采集：零容忍 ----------
    allConsole = [];
    problems = [];
    const allowed = [];
    page.on('pageerror', err => { const t = String(err && err.stack || err); problems.push({ kind: 'pageerror', text: t }); allConsole.push({ type: 'pageerror', text: t }); });
    page.on('console', msg => {
        allConsole.push({ type: msg.type(), text: msg.text() });
        if (msg.type() === 'error') {
            const t = msg.text();
            // 首次进入 index.html 会带着(不存在的)旧 token 调 /api/verify-token → 401，前端随后正常进入；这是设计内行为
            const m = t.match(/Failed to load resource: the server responded with a status of (\d+)/);
            if (m) {
                const status = Number(m[1]);
                const url = msg.location()?.url || '';
                if (status === 401 && /\/api\/(verify-token|load)\b/.test(url)) { allowed.push(t); return; }
            }
            // 第三方库已本地化，不再对 CDN 错误宽容：任何 console.error 都算失败
            problems.push({ kind: 'console.error', text: t, url: msg.location()?.url });
        }
        if (msg.type() === 'warning' && /Three|Babylon|PixiJS|WebGL/i.test(msg.text())) { /* 渲染器 warning 不计 */ }
    });
    page.on('requestfailed', req => {
        const u = req.url();
        if (/^data:/.test(u)) return;
        // 本地音频/图片缺失单独记录，不算失败（见下方资源检查）
        allowed.push(`requestfailed ${req.failure()?.errorText} ${u}`);
    });
    page.on('response', res => {
        const u = res.url();
        if (res.status() >= 400 && !/\/api\//.test(u)) allowed.push(`HTTP ${res.status()} ${u}`);
    });

    // ---------- 登录页：真实 UI 登录 ----------
    await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
    await page.fill('#login-username', USERNAME);
    await page.fill('#login-password', PASSWORD);
    // index.html 依赖本地 lib/（tailwind/pixi）；只等 URL 变化，不等 load，避免网络慢导致误报
    await Promise.all([
        page.waitForURL(/index\.html/, { timeout: 30000, waitUntil: 'commit' }),
        page.click('#login-submit'),
    ]);
    log('logged in → index.html');

    // ---------- 游戏页：等 window.game 与存档加载（PIXI 脚本就绪后才会 new game） ----------
    await page.waitForFunction(() => !!window.game && !!window.game.persistentState, null, { timeout: 60000 });
    // 等服务端存档 load 完成（避免我们后面写的状态被晚到的 loadFromServer 覆盖）
    await page.waitForFunction(() => {
        const g = window.game;
        return g && (g._serverTimeOffset !== undefined || (g.persistentState?.player?.level ?? 0) > 0 || g._loadComplete === true);
    }, null, { timeout: 15000 }).catch(() => {});
    await sleep(1500); // 给自动保存/场景初始化一点余量
    await dismissStory(page, 'after login');

    const boot = await page.evaluate(() => {
        const g = window.game;
        return {
            hasAttackMethod: typeof g.attackEnemy === 'function',
            hasEncounter: typeof g.encounterEnemy === 'function',
            level: g.persistentState?.player?.level,
            hp: g.persistentState?.player?.hp,
            realm: g.persistentState?.player?.realm?.currentRealm,
            pixi: typeof PIXI !== 'undefined',
        };
    });
    log('game booted:', JSON.stringify(boot));
    if (!boot.hasAttackMethod || !boot.hasEncounter) throw new Fail('game object missing combat methods');
    if (!boot.pixi) throw new Fail('PIXI not loaded');

    // ---------- 进战斗：走真实的 encounterEnemy → createBattleScene ----------
    const enemy = await page.evaluate((playerLevel) => {
        const g = window.game;
        const lv = Math.max(1, Number(playerLevel) || 1);
        // 用一个不会把玩家秒杀、也不会被秒杀的对手，保证能打满回合数并覆盖「敌方命中回调」。
        // 注意：accuracy 是百分制（CombatContextBuilder 缺省 85，CombatEngine 内部 × 100），命中率 ≈ accuracy - 玩家闪避%
        const e = {
            name: '冒烟测试木桩', level: lv, hp: 500, maxHp: 500,
            // attack 15 - 玩家 defense 5 = 10 伤害/回合：前 6 回合无盾被打掉 60（100 HP 不会死），之后挂盾验证吸收
            attack: 15, defense: 0, accuracy: 90, criticalRate: 0, dodgeRate: 0, critDamage: 1.5,
            expReward: 10, isBoss: false, isElite: false, type: 'normal',
        };
        g.transientState.enemy = e;
        g.encounterEnemy(e);
        return { inBattle: g.transientState.battle.inBattle, modalHidden: document.getElementById('battle-modal').classList.contains('hidden') };
    }, boot.level || 1);
    log('encounter:', JSON.stringify(enemy));
    if (!enemy.inBattle) throw new Fail('did not enter battle');

    await page.waitForSelector('#attack-btn', { timeout: 15000 });
    await page.waitForFunction(() => window.game.battleScene && window.game.battleScene.player && window.game.battleScene.enemy && !window.game.battleScene.isAttacking, null, { timeout: 15000 });
    log('battle scene ready');
    await dismissStory(page, 'after entering battle');

    // 一次性安装探针：确认敌方命中回调真正执行到了尾部（伤害数字、playerDefeated、enemyDefeated 都在回调尾部）。
    // 这正是 defenseConsumed ReferenceError 被暴露的位置——异常会在回调里抛出，后面的逻辑全部跳过。
    await page.evaluate(() => {
        const g = window.game;
        g.__smoke = { damageOnPlayer: 0, playerDefeated: 0, enemyDefeated: 0 };
        const origShowDamage = g.showDamage.bind(g);
        g.showDamage = function (target, amount, type) {
            if (target === g.battleScene?.player) g.__smoke.damageOnPlayer++;
            return origShowDamage(target, amount, type);
        };
        const origPD = g.playerDefeated.bind(g);
        g.playerDefeated = function (...a) { g.__smoke.playerDefeated++; return origPD(...a); };
        const origED = g.enemyDefeated.bind(g);
        g.enemyDefeated = function (...a) { g.__smoke.enemyDefeated++; return origED(...a); };
    });

    // ---------- 攻击 N 回合：点真实按钮，等待敌人反击动画结束 ----------
    const roundStats = { rounds: 0, playerHits: 0, enemyHpDmgRounds: 0, playerHpLoss: 0, enemyHpLoss: 0, playerDefeated: 0, enemyDefeated: 0, damageNumbersOnPlayer: 0, shieldArmed: false, shieldAbsorbLogs: 0, enemyHits: 0 };
    const hp0 = await page.evaluate(() => ({ p: window.game.persistentState.player.hp, e: window.game.transientState.enemy.hp }));
    const logLen = () => page.evaluate(() => [...(document.getElementById('battle-log-content')?.children || [])].map(p => p.textContent).length);

    for (let i = 0; i < ATTACK_ROUNDS; i++) {
        const before = await page.evaluate(() => ({
            inBattle: window.game.transientState.battle.inBattle,
            p: window.game.persistentState.player.hp,
            e: window.game.transientState.enemy?.hp ?? 0,
            logLines: [...(document.getElementById('battle-log-content')?.children || [])].map(p => p.textContent).filter(Boolean).length,
        }));
        if (!before.inBattle || before.p <= 0 || before.e <= 0) break;

        await dismissStory(page, `before round ${i + 1}`); // 剧情可能在战斗中途弹出

        // 第 7 回合前挂护盾：前 6 回合覆盖「无盾被击 → 伤害数字」，之后覆盖「护盾吸收」分支
        // （两条路径都在敌方命中回调尾部，ReferenceError 会把它们整段跳过）
        if (i === 6 && !roundStats.shieldArmed) {
            const armed = await page.evaluate(() => {
                const g = window.game;
                if (!g.transientState.battle.inBattle) return false;
                g.persistentState.player.shieldValue = 35; // 10/回合：命中 ≥4 次即破碎（覆盖"护盾破碎+溢出伤害"分支）
                g.__smoke.shieldLogStart = [...(document.getElementById('battle-log-content')?.children || [])].map(p => p.textContent).filter(Boolean).length;
                return true;
            });
            roundStats.shieldArmed = armed;
        }

        await page.click('#attack-btn');

        // 一回合结束的可靠信号：战斗日志新增了「玩家行动」+「敌人行动」两行（命中/闪避/免疫都有日志）。
        // 不用 battleScene.isAttacking 做判据：玩家动画结束时它被置 false，紧接着敌人反击动画同步置回 true，轮询采样不到。
        try {
            await page.waitForFunction(n => [...(document.getElementById('battle-log-content')?.children || [])].map(p => p.textContent).filter(Boolean).length >= n + 2, before.logLines, { timeout: 6000 });
        } catch {
            const s = await page.evaluate(() => ({ inBattle: window.game.transientState.battle.inBattle, p: window.game.persistentState.player.hp, e: window.game.transientState.enemy?.hp ?? 0 }));
            // 玩家一击秒杀敌人时不会有敌人行动行，属于正常结束
            if (s.inBattle && s.p > 0 && s.e > 0) throw new Fail(`round ${i + 1}: enemy did not act (log lines stuck at ${before.logLines})`);
        }
        await page.waitForFunction(() => window.game.battleScene && window.game.battleScene.isAttacking === false, null, { timeout: 6000 }).catch(() => {});
        await sleep(250);

        const s = await page.evaluate(() => ({
            p: window.game.persistentState.player.hp,
            e: window.game.transientState.enemy?.hp ?? 0,
            inBattle: window.game.transientState.battle.inBattle,
        }));
        roundStats.rounds++;
        if (s.e < before.e) roundStats.playerHits++;
        if (s.p < before.p) roundStats.enemyHpDmgRounds++;
        if (!s.inBattle || s.p <= 0 || s.e <= 0) break;
    }
    const hp1 = await page.evaluate(() => ({ p: window.game.persistentState.player.hp, e: window.game.transientState.enemy?.hp ?? 0 }));
    const probe = await page.evaluate(() => window.game.__smoke);
    roundStats.playerDefeated = probe.playerDefeated;
    roundStats.enemyDefeated = probe.enemyDefeated;
    roundStats.damageNumbersOnPlayer = probe.damageOnPlayer;
    // 敌人命中数以战斗日志为准（护盾全额吸收不扣 HP，按 HP 变化数会漏）
    roundStats.enemyHits = await page.evaluate(() =>
        [...(document.getElementById('battle-log-content')?.children || [])].map(p => p.textContent).filter(l => l.includes('对你造成了')).length);
    // 引擎 generateEnemyAttackLogs 的句式是「X对你造成N点伤害」（无"了"）；game.js 四个分支已各自记日志，这一行不应再出现（曾每次命中都重复两行）
    roundStats.duplicateEngineHitLogs = await page.evaluate(() =>
        [...(document.getElementById('battle-log-content')?.children || [])].map(p => p.textContent).filter(l => /对你造成\d+点伤害$/.test(l.trim())).length);
    if (roundStats.shieldArmed) {
        const lines = await page.evaluate(n => [...(document.getElementById('battle-log-content')?.children || [])].map(p => p.textContent).filter(Boolean).slice(n), probe.shieldLogStart);
        roundStats.shieldAbsorbLogs = lines.filter(l => l.includes('护盾吸收了')).length;
        roundStats.shieldBreakLogs = lines.filter(l => l.includes('护盾破碎')).length;
        roundStats.enemyHitsAfterShield = lines.filter(l => l.includes('对你造成了')).length;
    }
    roundStats.playerHpLoss = hp0.p - hp1.p;
    roundStats.enemyHpLoss = hp0.e - hp1.e;
    log('combat:', JSON.stringify(roundStats));

    if (roundStats.rounds === 0) throw new Fail('no attack round completed');
    if (roundStats.enemyHpLoss <= 0) throw new Fail('enemy took no damage across rounds');
    if (roundStats.playerHits === 0) throw new Fail(`player never landed a hit in ${roundStats.rounds} rounds`);
    if (roundStats.enemyHits === 0) throw new Fail(`enemy never landed a hit in ${roundStats.rounds} rounds (enemy hit callback not reached?)`);
    if (roundStats.duplicateEngineHitLogs > 0) throw new Fail(`${roundStats.duplicateEngineHitLogs} duplicate engine hit log line(s) — enemy hit is logged twice per attack`);
    // 挂盾前（前 6 回合）被打中必须出伤害数字：它在回调尾部，ReferenceError 会把它整段跳过
    if (roundStats.damageNumbersOnPlayer === 0) throw new Fail(`enemy hit ${roundStats.enemyHits}x before shield but no damage number shown on player — enemy hit callback aborted midway`);
    // 护盾挂载后敌人若命中过，必须出现「护盾吸收」日志（主攻击路径护盾分支）
    if (roundStats.shieldArmed) {
        if (roundStats.enemyHitsAfterShield === 0) throw new Fail('shield armed but enemy never hit afterwards (8 rounds × ~85% hit) — rerun; if persistent, check enemy accuracy');
        else if (roundStats.shieldAbsorbLogs === 0) throw new Fail(`shield armed, enemy hit ${roundStats.enemyHitsAfterShield}x, but no "护盾吸收" log — shield branch not reached`);
        else if (roundStats.shieldBreakLogs === 0 && roundStats.enemyHitsAfterShield >= 4) throw new Fail(`shield absorbed ${roundStats.enemyHitsAfterShield} hits but never broke (35 shield vs 10 dmg should break on the 4th) — "护盾破碎" branch not exercised`);
        else if (roundStats.shieldBreakLogs === 0) log(`(note) shield absorbed only ${roundStats.enemyHitsAfterShield} hit(s) (enemy dodged) — break branch not reached this run, not a failure`);
        else log(`shield branch exercised: ${roundStats.shieldAbsorbLogs} absorb(s), ${roundStats.shieldBreakLogs} break(s) over ${roundStats.enemyHitsAfterShield} enemy hit(s)`);
    }

    // ---------- 退出战斗 → 自动保存 ----------
    await sleep(2500); // 给自动保存一点时间
    const saveInfo = await page.evaluate(() => ({ level: window.game.persistentState.player.level, inBattle: window.game.transientState.battle.inBattle }));
    log('post-combat state:', JSON.stringify(saveInfo));

    // ---------- 检查：控制台零错误 + 零外网请求 ----------
    if (externalRequests.length) {
        for (const u of externalRequests) console.error(`  ✗ [external] ${u}`);
        throw new Fail(`${externalRequests.length} external request(s) — page must not depend on CDN (run scripts/fetch-vendor-assets.mjs)`);
    }
    if (problems.length) {
        for (const p of problems) console.error(`  ✗ [${p.kind}] ${p.text}\n      @ ${p.url || ''}`);
        throw new Fail(`${problems.length} console error(s) / page error(s) during smoke run`);
    }

    // ---------- 退出登录（顺便覆盖 /api/logout） ----------
    const token = await page.evaluate(() => localStorage.getItem('token') || sessionStorage.getItem('token'));
    if (token) {
        const lo = await api('POST', '/api/logout', {}, token);
        log('logout status', lo.status, lo.json?.success);
    }

    log('RESULT: PASS ✓');
} catch (err) {
    failed = true;
    console.error('[smoke] RESULT: FAIL ✗');
    console.error(err && err.stack || err);
    if (browser) {
        const ctx = browser.contexts()[0];
        const page = ctx?.pages()[0];
        if (page) {
            const shot = path.join(shotDir, 'failure.png');
            await page.screenshot({ path: shot, fullPage: false }).catch(() => {});
            console.error('[smoke] screenshot:', shot);
            // 诊断 dump：页面状态 + 战斗日志 + 全部控制台消息
            try {
                const diag = await page.evaluate(() => {
                    const g = window.game;
                    const logEl = document.getElementById('battle-log-content');
                    return {
                        inBattle: g?.transientState?.battle,
                        isAttacking: g?.battleScene?.isAttacking,
                        player: g && { hp: g.persistentState.player.hp, level: g.persistentState.player.level, attack: g.persistentState.player.attack, accuracy: g.persistentState.player.accuracy },
                        enemy: g?.transientState?.enemy,
                        attackBtn: !!document.getElementById('attack-btn'),
                        battleLog: logEl ? [...logEl.children].map(p => p.textContent).slice(-25) : null,
                    };
                });
                console.error('[smoke] diag:', JSON.stringify(diag, null, 2));
            } catch (e) { console.error('[smoke] diag failed:', e); }
            console.error('[smoke] console messages (last 40):');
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
    if (!failed) { // 成功才清理；失败一律保留现场（截图 + 临时数据）便于排查
        try { rmSync(dataRoot, { recursive: true, force: true }); } catch { /* ignore */ }
        try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* ignore */ }
    } else {
        console.error('[smoke] kept artifacts:', dataRoot);
    }
}
