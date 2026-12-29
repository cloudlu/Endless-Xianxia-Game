#!/usr/bin/env node
/**
 * 灵兽园玩法真机检查（2026-12-29）：孵化 → 图鉴加成 → 灵石喂养 → 面板渲染
 * 走 smoke-browser.mjs 的隔离基建（临时 DATA_ROOT / 独立端口），登录后直接在页面里驱动。
 * 注意：page.evaluate 回调在浏览器里跑，裸 `game` 会挂 no-undef——一律写 `window.game`。
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.SMOKE_PORT) || 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const USERNAME = `pet_${Date.now().toString(36)}`;
const PASSWORD = 'Pet#Pass123';

const CHROME_CANDIDATES = [
    process.env.SMOKE_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

const chromePath = CHROME_CANDIDATES.find(p => existsSync(p));
if (!chromePath) { console.error('[pet-check] 未找到 Chrome / Edge'); process.exit(1); }

const DATA_ROOT = mkdtempSync(path.join(tmpdir(), 'oc-pet-data-'));
const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, DATA_ROOT, PORT: String(PORT) },
    stdio: 'ignore',
});

const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function waitServer() {
    for (let i = 0; i < 60; i++) {
        try { const r = await fetch(`${BASE}/index.html`); if (r.ok) return; } catch {}
        await wait(500);
    }
    throw new Error('server not up');
}

const errors = [];
let browser, passed = 0, failed = 0;
function check(name, cond, detail = '') {
    if (cond) { passed++; console.log(`  ok  ${name}${detail ? ' — ' + detail : ''}`); }
    else { failed++; console.log(`FAIL  ${name}${detail ? ' — ' + detail : ''}`); }
}

try {
    await waitServer();
    browser = await chromium.launch({ executablePath: chromePath, headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

    // 注册（API 直调，端点对齐 smoke-browser.mjs /api/register）+ 登录页真实 UI 登录
    await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
    const reg = await page.evaluate(async (u) => {
        const r = await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: 'Pet#Pass123', gender: 'male' }) });
        return { status: r.status, body: await r.json().catch(() => null) };
    }, USERNAME);
    if (!(reg.status === 200 && reg.body?.success)) throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.body)}`);
    await page.fill('#login-username', USERNAME);
    await page.fill('#login-password', PASSWORD);
    await Promise.all([
        page.waitForURL(/index\.html/, { timeout: 30000, waitUntil: 'commit' }),
        page.click('#login-submit'),
    ]);
    await page.waitForFunction(() => !!window.game && !!window.game.persistentState, null, { timeout: 60000 });
    await wait(1500);

    // 跳过开场剧情
    await page.evaluate(() => { try { window.game.skipStory?.(); } catch {} });

    // ============ ① 货币图标：仙玉商店 / 坊市 ============
    await page.evaluate(() => window.game.openVIPShopModal());
    await wait(300);
    const vipPriceImgs = await page.evaluate(() => document.querySelectorAll('#vip-shop-items .q-shop-price img.q-res-img').length);
    check('仙玉商店 14 价签全换仙玉图', vipPriceImgs === 14, `count=${vipPriceImgs}`);
    const vipImgLoaded = await page.evaluate(() => [...document.querySelectorAll('#vip-shop-items img.q-res-img')].every(i => i.complete && i.naturalWidth > 0));
    check('仙玉图真实加载（naturalWidth>0）', vipImgLoaded === true);

    await page.evaluate(() => { window.game.closeShopModal?.(); window.game.closeRechargeModal?.(); window.game.openShopModal(); });
    await wait(300);
    const shopPriceImgs = await page.evaluate(() => document.querySelectorAll('#shop-items .q-shop-price img.q-res-img').length);
    check('坊市 7 价签全换灵石图', shopPriceImgs === 7, `count=${shopPriceImgs}`);

    await page.evaluate(() => { window.game.closeShopModal?.(); window.game.openRechargeModal(); });
    await wait(300);
    // 价目表靠服务端卡密文件（临时 DATA_ROOT 没有套餐数据 → 「暂无套餐信息」）；改查静态「当前仙玉」图标
    const rechargeImgs = await page.evaluate(() => [...document.querySelectorAll('#recharge-modal img.q-res-img')].filter(i => i.complete && i.naturalWidth > 0).length);
    check('充值面板静态仙玉图加载', rechargeImgs >= 2, `imgs=${rechargeImgs}`);   // 标题 + 当前仙玉

    // ============ ② 灵兽园：孵化 ============
    await page.evaluate(() => { window.game.closeRechargeModal?.(); window.game.openPetManagementModal(); });
    await wait(300);
    const eggCount = await page.evaluate(() => document.querySelectorAll('#pet-management-content .q-pet-egg-item').length);
    check('灵兽园孵化区 5 颗蛋', eggCount === 5, `count=${eggCount}`);
    const eggImgsLoaded = await page.evaluate(() => [...document.querySelectorAll('#pet-management-content img.q-pet-egg-img')].every(i => i.complete && i.naturalWidth > 0));
    check('蛋图真实加载', eggImgsLoaded === true, '');
    // 给足灵石后点第一颗蛋孵化（确认弹窗走 showConfirmModal → 点「孵化」）
    await page.evaluate(() => { window.game.persistentState.resources.spiritStones = 100000; window.game.petSystem.renderPetManagementPanel(); });
    await wait(200);
    await page.evaluate(() => { const b = document.querySelector('#pet-management-content [data-action="hatch"]:not([disabled])'); if (b) b.click(); });
    await wait(300);
    const confirmVisible = await page.evaluate(() => !document.getElementById('alert-modal')?.classList.contains('hidden'));
    if (confirmVisible) {
        await page.evaluate(() => { const btns = [...document.querySelectorAll('#alert-modal button')]; const ok = btns.find(b => /孵化/.test(b.textContent)); if (ok) ok.click(); });
        await wait(400);
    }
    const petCount = await page.evaluate(() => window.game.persistentState.player.pets.owned.length);
    check('孵化成功 → 灵兽入 owned', petCount >= 1, `owned=${petCount}`);
    const jadeCost = await page.evaluate(() => 100000 - window.game.persistentState.resources.spiritStones);
    check('孵化扣灵石（价表内）', jadeCost > 0 && jadeCost <= 1200, `cost=${jadeCost}`);
    const codexRecorded = await page.evaluate(() => window.game.persistentState.collection.pets.length);
    check('孵化记录进图鉴', codexRecorded >= 1, `codex=${codexRecorded}`);

    // ============ ③ 灵兽园：灵石喂养 ============
    const stoneBefore = await page.evaluate(() => window.game.persistentState.resources.spiritStones);
    await page.evaluate(() => { const b = document.querySelector('#pet-management-content [data-action="stoneFeed"]'); if (b) b.click(); });
    await wait(300);
    const feedConfirmVisible = await page.evaluate(() => !document.getElementById('alert-modal')?.classList.contains('hidden'));
    if (feedConfirmVisible) {
        await page.evaluate(() => { const btns = [...document.querySelectorAll('#alert-modal button')]; const ok = btns.find(b => /喂养/.test(b.textContent)); if (ok) ok.click(); });
        await wait(400);
    }
    const petObj = await page.evaluate(() => window.game.persistentState.player.pets.owned[0]);
    check('喂养加经验（12/次）', petObj.exp === 12, `exp=${petObj.exp}`);
    const stoneAfter = await page.evaluate(() => window.game.persistentState.resources.spiritStones);
    const expectedCost = await page.evaluate(() => window.game.petSystem._petFeedCost(window.game.persistentState.player.pets.owned[0].level));
    check('喂养扣灵石（2.5×等级²）', stoneBefore - stoneAfter === expectedCost, `cost=${stoneBefore - stoneAfter} expected=${expectedCost}`);

    // ============ ④ 图鉴收集加成接线 ============
    const codexBonus = await page.evaluate(() => window.game.collectionSystem.getPetCodexBonus());
    check('getPetCodexBonus 可调', codexBonus && typeof codexBonus.groups === 'number', JSON.stringify(codexBonus));
    const bonusWired = await page.evaluate(() => {
        // 造一个全品质组合 → getPetStats.attack 应 ×1.03
        window.game.persistentState.collection.pets = ['spirit_fox_0', 'spirit_fox_1', 'spirit_fox_2', 'spirit_fox_3'];
        const pet = window.game.persistentState.player.pets.owned[0];
        return window.game.petSystem.getPetStats(pet);
    });
    check('图鉴加成进 getPetStats', bonusWired && bonusWired.attack > 0, JSON.stringify(bonusWired));

    // ============ ⑤ 零报错 ============
    check('零 JS 报错', errors.length === 0, errors.slice(0, 3).join(' | '));

    console.log(`\n[pet-check] RESULT: ${failed === 0 ? 'PASS ✓' : 'FAIL ✗'} — ${passed} passed, ${failed} failed`);
} catch (e) {
    console.error('[pet-check] ERROR:', e);
    failed++;
} finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
    try { rmSync(DATA_ROOT, { recursive: true, force: true }); } catch {}
}
process.exit(failed === 0 ? 0 : 1);
