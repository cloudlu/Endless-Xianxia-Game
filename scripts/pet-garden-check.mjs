#!/usr/bin/env node
/**
 * 灵兽获取真机检查（2026-12-29 修订）：坊市买灵石蛋（买即孵化）→ 品质通道分化 → 灵兽园喂养
 * 走 smoke-browser.mjs 的隔离基建（临时 DATA_ROOT / 独立端口）。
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

    // ============ ① 坊市：5 颗灵石蛋上架，价签灵石图 ============
    await page.evaluate(() => window.game.openShopModal());
    await wait(300);
    const eggCards = await page.evaluate(() => {
        const items = window.game.metadata.shop.items.filter(i => i.type === 'pet_egg');
        return { count: items.length, prices: items.map(i => i.price) };
    });
    check('坊市上架 5 颗灵石蛋', eggCards.count === 5, `count=${eggCards.count} prices=${eggCards.prices}`);
    // 等待全部蛋图加载完（img.complete 异步，固定 wait 300ms 不稳）
    await page.waitForFunction(() => {
        const imgs = [...document.querySelectorAll('#shop-items img.q-shop-icon-img')].filter(i => /shop-egg-/.test(i.src));
        return imgs.length === 5 && imgs.every(i => i.complete && i.naturalWidth > 0);
    }, null, { timeout: 10000 }).catch(() => {});
    const shopEggImgs = await page.evaluate(() => [...document.querySelectorAll('#shop-items img.q-shop-icon-img')].filter(i => /shop-egg-/.test(i.src) && i.complete && i.naturalWidth > 0).length);
    check('坊市蛋图真实加载', shopEggImgs === 5, `count=${shopEggImgs}`);
    const buyBtns = await page.evaluate(() => [...document.querySelectorAll('#shop-items [data-item-id]')].filter(b => /stone_egg_/.test(b.dataset.itemId)).length);
    check('坊市蛋购买按钮 5 个', buyBtns === 5, `count=${buyBtns}`);

    // ============ ② 坊市买蛋：买即孵化 ============
    await page.evaluate(() => { window.game.persistentState.resources.spiritStones = 100000; window.game.renderShop(); });
    await wait(200);
    await page.evaluate(() => { const b = [...document.querySelectorAll('#shop-items [data-item-id]')].find(x => x.dataset.itemId === 'stone_egg_fox'); if (b) b.click(); });
    await wait(500);
    const afterBuy = await page.evaluate(() => ({
        owned: window.game.persistentState.player.pets.owned.length,
        active: window.game.persistentState.player.pets.activePetId,
        cost: 100000 - window.game.persistentState.resources.spiritStones,
        quality: window.game.persistentState.player.pets.owned[0]?.quality,
        codex: window.game.persistentState.collection.pets.length
    }));
    check('买蛋即孵化：灵兽入 owned', afterBuy.owned === 1, `owned=${afterBuy.owned}`);
    check('第一只自动出战', !!afterBuy.active, `activePetId=${afterBuy.active}`);
    check('扣灵石 800（价表价）', afterBuy.cost === 800, `cost=${afterBuy.cost}`);
    check('孵化即入图鉴', afterBuy.codex >= 1, `codex=${afterBuy.codex}`);

    // ============ ③ 品质通道：灵石通道不出灵品以上是常态；仙玉通道灵品保底 ============
    const channelCheck = await page.evaluate(() => {
        const PS = window.game.petSystem.constructor;
        const wStone = PS.QUALITY_WEIGHTS;
        const wJade = PS.QUALITY_WEIGHTS_JADE;
        // 直接用通道 roll 1000 次看分布
        let jadeUnder1 = 0, jade2plus = 0, stone2plus = 0;
        for (let i = 0; i < 1000; i++) {
            const qj = window.game.petSystem.createPetInstance('spirit_fox', undefined, 'jade').quality;
            if (qj === 0) jadeUnder1++;
            if (qj >= 2) jade2plus++;
            const qs = window.game.petSystem.createPetInstance('spirit_fox', undefined, 'stone').quality;
            if (qs >= 2) stone2plus++;
        }
        return { wStone, wJade, jadeUnder1, jade2plus, stone2plus };
    });
    check('权重表：灵石[80,18,1.9,0.1] / 仙玉[0,70,27,3]',
        JSON.stringify(channelCheck.wStone) === '[80,18,1.9,0.1]' && JSON.stringify(channelCheck.wJade) === '[0,70,27,3]',
        `stone=${JSON.stringify(channelCheck.wStone)} jade=${JSON.stringify(channelCheck.wJade)}`);
    check('仙玉通道 1000 只 0 凡品（灵品保底）', channelCheck.jadeUnder1 === 0, `凡品=${channelCheck.jadeUnder1}`);
    check('仙玉通道仙品率 ~27%', Math.abs(channelCheck.jade2plus / 1000 - 0.30) < 0.06, `仙品+神品=${channelCheck.jade2plus / 10}%`);
    check('灵石通道高品质率 ~2%', Math.abs(channelCheck.stone2plus / 1000 - 0.02) < 0.015, `仙+神=${channelCheck.stone2plus / 10}%`);

    // ============ ④ 灵兽园：只管养（无孵化区，喂养可用） ============
    await page.evaluate(() => { window.game.closeShopModal?.(); window.game.openPetManagementModal(); });
    await wait(300);
    const gardenState = await page.evaluate(() => ({
        eggShop: document.querySelectorAll('#pet-management-content .q-pet-egg-item').length,
        stoneFeedBtn: !!document.querySelector('#pet-management-content [data-action="stoneFeed"]'),
        hatchBtn: !!document.querySelector('#pet-management-content [data-action="hatch"]')
    }));
    check('灵兽园无孵化区（买蛋移坊市）', gardenState.eggShop === 0, `eggItems=${gardenState.eggShop}`);
    check('灵兽园无孵化按钮', gardenState.hatchBtn === false);
    // 喂养按钮只在非出战灵兽卡片上（出战卡只有「休息」）——先点休息再查
    await page.evaluate(() => { const b = document.querySelector('#pet-management-content [data-action="rest"]'); if (b) b.click(); });
    await wait(300);
    const stoneFeedBtn = await page.evaluate(() => !!document.querySelector('#pet-management-content [data-action="stoneFeed"]'));
    check('灵兽园喂养按钮在（非出战灵兽卡片上）', stoneFeedBtn === true);

    // ============ ⑤ 灵石喂养（灵兽已在上一步休息，喂养按钮就绪） ============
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

    // ============ ⑥ 零报错 ============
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
