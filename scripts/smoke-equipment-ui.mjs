#!/usr/bin/env node
/**
 * 装备 UI 冒烟（Playwright + 本机 Chrome，无头）：人物面板「精炼 / 背包」页签（2026-12-21 B 方案）
 *
 * 验的是单测 DOM stub 验不了的东西：真实 DOM 里的显隐 / 文案 / 点击闭环 / 零 console.error。
 *   1. 人物面板：两个 .q-tab 存在；默认停精炼页；「卸下」按钮和「背包」入口按钮存在
 *   2. 切到背包页 → 列表按战力降序；比身上强的行带 ▲ + ring；身上基准有名字 + 战力
 *   3. 点「装备」→ 身上换成它、旧装回包进列表、基准更新、▲ 消失
 *   4. 点「卸下」→ 槽位空、装备回背包、列表多一件并带 ▲（身上为空）
 *   5. 点槽位（单击）切部位 → 列表跟着换
 *   6. 背包面板右键菜单：第一项叫「装备」；#context-compare 对比行有「身上 / 这件」+ 战力
 *   7. 全程 console.error / pageerror 零容忍
 *
 * 用法：node scripts/smoke-equipment-ui.mjs      （SMOKE_HEADLESS=0 有头）
 */

import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.SMOKE_PORT) || 3997;
const BASE = `http://127.0.0.1:${PORT}`;
const HEADLESS = process.env.SMOKE_HEADLESS !== '0';
const USERNAME = `smokeq_${Date.now().toString(36)}`;
const PASSWORD = 'Smoke#Pass123';

const executablePath = [
    process.env.SMOKE_BROWSER,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean).find(p => existsSync(p));
if (!executablePath) { console.error('找不到 Chrome/Edge'); process.exit(2); }

const log = (...a) => console.log('[smoke-equip]', ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Fail extends Error {}

const dataRoot = mkdtempSync(path.join(tmpdir(), 'oc-smoke-equip-'));
const shotDir = path.join(dataRoot, 'shots');
mkdirSync(shotDir, { recursive: true });

async function startServer() {
    const proc = spawn(process.execPath, ['server.js'], {
        cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_ROOT: dataRoot }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    proc.stdout.on('data', d => { out += d; });
    proc.stderr.on('data', d => { out += d; });
    for (let i = 0; i < 100; i++) {
        if (/Server running|listening/i.test(out)) return { proc };
        if (proc.exitCode !== null) throw new Fail(`server exited early:\n${out}`);
        await sleep(100);
    }
    throw new Fail(`server did not start:\n${out}`);
}

async function api(method, url, body) {
    const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* */ }
    return { status: res.status, json, text };
}

async function dismissStory(page) {
    for (let i = 0; i < 60; i++) {
        const state = await page.evaluate(() => {
            const ov = document.getElementById('story-overlay');
            if (!ov || ov.classList.contains('hidden')) return { visible: false };
            const choices = [...document.querySelectorAll('#story-choices button, #story-choices [role=button]')].filter(b => b.offsetParent !== null);
            return { visible: true, hasChoices: choices.length > 0 };
        });
        if (!state.visible) return;
        if (state.hasChoices) await page.locator('#story-choices button, #story-choices [role=button]').first().click({ timeout: 3000 }).catch(() => {});
        else await page.click('#story-overlay', { position: { x: 640, y: 400 }, timeout: 3000 }).catch(() => {});
        await sleep(120);
    }
}

let server = null, browser = null, failed = false;
const problems = [];

try {
    server = await startServer();
    const reg = await api('POST', '/api/register', { username: USERNAME, password: PASSWORD, gender: 'male' });
    if (!(reg.status === 200 && reg.json?.success)) throw new Fail(`register failed: ${reg.status} ${reg.text}`);
    log('registered', USERNAME);

    browser = await chromium.launch({ executablePath, headless: HEADLESS, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
    const page = await context.newPage();
    page.on('pageerror', err => problems.push({ kind: 'pageerror', text: String(err && err.stack || err) }));
    page.on('console', msg => {
        if (msg.type() === 'error') {
            const t = msg.text();
            const m = t.match(/Failed to load resource: the server responded with a status of (\d+)/);
            if (m && Number(m[1]) === 401 && /\/api\/(verify-token|load)\b/.test(msg.location()?.url || '')) return;
            problems.push({ kind: 'console.error', text: t, url: msg.location()?.url });
        }
    });

    await page.goto(`${BASE}/login.html`, { waitUntil: 'domcontentloaded' });
    await page.fill('#login-username', USERNAME);
    await page.fill('#login-password', PASSWORD);
    await Promise.all([page.waitForURL(/index\.html/, { timeout: 30000, waitUntil: 'commit' }), page.click('#login-submit')]);
    await page.waitForFunction(() => !!window.game && !!window.game.persistentState, null, { timeout: 60000 });
    await sleep(1500);
    await dismissStory(page);
    log('logged in & booted');

    // ---------- 造数据：3 把武器进背包（攻击 50 / 30 / 10），身上一把 40；战力用真实 calculateEquipmentCombatPower 算 ----------
    const powers = await page.evaluate(() => {
        const g = window.game;
        const mk = (id, name, atk, type = 'weapon') => ({ id, name, type, rarity: 'blue', level: 1, realm: 0, itemLevel: 1, refineLevel: 0, stats: { attack: atk } });
        g.persistentState.player.inventory = [mk('mid', '中剑', 30), mk('new', '新剑', 50), mk('helmet1', '皮盔', 10, 'helmet')];
        g.persistentState.player.equipment.weapon = mk('old', '旧剑', 40);
        g.persistentState.player.equipment.helmet = null;
        return Object.fromEntries(['mid', 'new', 'helmet1', 'old'].map(id => {
            const it = [...g.persistentState.player.inventory, g.persistentState.player.equipment.weapon].find(i => i.id === id);
            return [id, g.calculateEquipmentCombatPower(it)];
        }));
    });
    log('powers:', JSON.stringify(powers));
    if (!(powers.new > powers.old && powers.old > powers.mid && powers.mid > powers.helmet1)) throw new Fail('test fixture: power order unexpected');

    // ---------- 1. 打开人物面板 ----------
    await page.evaluate(() => window.game.openCharacterModal());
    await page.waitForSelector('#character-modal:not(.hidden)');
    const tabs = await page.evaluate(() => ({
        refineBtn: !!document.getElementById('equip-tab-btn-refine'),
        bagBtn: !!document.getElementById('equip-tab-btn-bag'),
        refineActive: document.getElementById('equip-tab-btn-refine').classList.contains('active'),
        bagPaneHidden: document.getElementById('equip-tab-bag').classList.contains('hidden'),
        refinePaneVisible: !document.getElementById('equip-tab-refine').classList.contains('hidden'),
        unequipBtn: !!document.getElementById('unequip-slot-btn-modal'),
        bagEntryBtn: true, // 2026-12-23 人物面板背包入口按钮已删（完整背包走顶部 HUD）；此处原检 open-inventory-btn-modal
        oldHint: document.getElementById('character-modal').textContent.includes('双击卸下'),
    }));
    log('panel:', JSON.stringify(tabs));
    if (!tabs.refineBtn || !tabs.bagBtn || !tabs.refineActive || !tabs.bagPaneHidden || !tabs.refinePaneVisible) throw new Fail('tabs: default state wrong');
    if (!tabs.unequipBtn || !tabs.bagEntryBtn) throw new Fail('unequip / bag entry button missing');
    if (tabs.oldHint) throw new Fail('old "双击卸下" hint still present');

    // ---------- 2. 点武器槽 → 切背包页 ----------
    await page.click('.equipment-slot-modal[data-slot="weapon"]');
    await page.click('#equip-tab-btn-bag');
    const bag1 = await page.evaluate(() => {
        const rows = [...document.getElementById('equip-bag-list').children];
        return {
            rows: rows.map(r => ({ name: r.querySelector('span.font-bold')?.textContent, better: r.innerHTML.includes('fa-caret-up'), ring: r.className.includes('ring-success') })),
            wearing: document.getElementById('equip-bag-wearing').textContent,
            wearingPower: document.getElementById('equip-bag-wearing-power').textContent,
            slotLabel: document.getElementById('equip-tab-slot-name').textContent,
            emptyHidden: document.getElementById('equip-bag-empty').classList.contains('hidden'),
            bagActive: document.getElementById('equip-tab-btn-bag').classList.contains('active'),
        };
    });
    log('bag page:', JSON.stringify(bag1));
    if (bag1.rows.map(r => r.name).join() !== '新剑,中剑') throw new Fail('bag list: not sorted by power desc or wrong slot filter');
    if (!bag1.rows[0].better || !bag1.rows[0].ring) throw new Fail('新剑(50) > 旧剑(40) should have ▲ + ring');
    if (bag1.rows[1].better) throw new Fail('中剑(30) < 旧剑(40) must not have ▲');
    if (bag1.wearing !== '旧剑' || bag1.wearingPower !== `战力 ${powers.old}`) throw new Fail('wearing baseline wrong');
    if (bag1.slotLabel !== '武器 · 背包 2 件') throw new Fail('slot label wrong');
    if (!bag1.emptyHidden) throw new Fail('empty card should be hidden');
    if (!bag1.bagActive) throw new Fail('bag tab not active');

    // ---------- 3. 点第一行「装备」 ----------
    await page.click('#equip-bag-list > div:first-child [data-equip-bag="equip"]');
    const after1 = await page.evaluate(() => {
        const g = window.game;
        const rows = [...document.getElementById('equip-bag-list').children];
        return {
            weapon: g.persistentState.player.equipment.weapon?.name,
            inventoryNames: g.persistentState.player.inventory.map(i => i.name).sort(),
            wearing: document.getElementById('equip-bag-wearing').textContent,
            rows: rows.map(r => ({ name: r.querySelector('span.font-bold')?.textContent, better: r.innerHTML.includes('fa-caret-up') })),
            attack: g.getActualStats().attack,
            log: [...document.querySelectorAll('#battle-log-content p')].map(p => p.textContent).filter(t => t.includes('装备')).slice(-1)[0],
        };
    });
    log('after equip:', JSON.stringify(after1));
    if (after1.weapon !== '新剑') throw new Fail('weapon not equipped');
    if (after1.inventoryNames.join() !== '中剑,旧剑,皮盔') throw new Fail('inventory after equip wrong (new out, old back)');
    if (after1.wearing !== '新剑') throw new Fail('wearing baseline not updated');
    if (after1.rows.length !== 2 || after1.rows.some(r => r.better)) throw new Fail('after equip no row should have ▲ (all < 50)');
    await page.screenshot({ path: path.join(shotDir, 'bag-after-equip.png') });

    // ---------- 4. 点「卸下」 ----------
    await page.click('#unequip-slot-btn-modal');
    const after2 = await page.evaluate(() => {
        const g = window.game;
        const rows = [...document.getElementById('equip-bag-list').children];
        return {
            weapon: g.persistentState.player.equipment.weapon,
            bagHasNew: g.persistentState.player.inventory.some(i => i.id === 'new'),
            wearing: document.getElementById('equip-bag-wearing').textContent,
            rows: rows.map(r => ({ name: r.querySelector('span.font-bold')?.textContent, better: r.innerHTML.includes('fa-caret-up') })),
            refineName: document.getElementById('refine-weapon-name-modal').textContent,
        };
    });
    log('after unequip:', JSON.stringify(after2));
    if (after2.weapon !== null) throw new Fail('weapon slot not cleared');
    if (!after2.bagHasNew) throw new Fail('unequipped item not back in inventory');
    if (after2.wearing !== '无') throw new Fail('wearing should be 无 after unequip');
    if (after2.rows.length !== 3 || !after2.rows.every(r => r.better)) throw new Fail('with empty slot all 3 should have ▲');
    if (after2.refineName !== '无') throw new Fail('refine panel not refreshed after unequip');

    // ---------- 5. 单击头盔槽 → 列表换部位 ----------
    await page.click('.equipment-slot-modal[data-slot="helmet"]');
    const bag2 = await page.evaluate(() => ({
        slotLabel: document.getElementById('equip-tab-slot-name').textContent,
        names: [...document.getElementById('equip-bag-list').children].map(r => r.querySelector('span.font-bold')?.textContent),
    }));
    log('helmet slot:', JSON.stringify(bag2));
    if (bag2.slotLabel !== '头盔 · 背包 1 件' || bag2.names.join() !== '皮盔') throw new Fail('clicking another slot did not switch bag list');

    // 关面板 → 再打开：仍停在背包页
    await page.evaluate(() => window.game.closeCharacterModal());
    await page.evaluate(() => window.game.openCharacterModal());
    const reopened = await page.evaluate(() => document.getElementById('equip-tab-btn-bag').classList.contains('active'));
    if (!reopened) throw new Fail('reopening panel lost the bag tab');

    // ---------- 6. 背包面板右键菜单 ----------
    await page.evaluate(() => { window.game.closeCharacterModal(); window.game.showInventory(); });
    await page.waitForSelector('#inventory-modal:not(.hidden)');
    // 切到「装备」tab 找到中剑格子并点它
    const clicked = await page.evaluate(() => {
        const el = [...document.querySelectorAll('#inventory-equipment .q-item')].find(e => e.textContent.includes('中剑'));
        if (!el) return false;
        el.click();
        return true;
    });
    if (!clicked) throw new Fail('could not find 中剑 in inventory grid');
    await sleep(200);
    const menu = await page.evaluate(() => {
        const cm = document.getElementById('context-menu');
        const cmp = document.getElementById('context-compare');
        return {
            visible: !cm.classList.contains('hidden'),
            useLabel: document.getElementById('context-use-label')?.textContent,
            compareVisible: !cmp.classList.contains('hidden'),
            compareText: cmp.textContent.replace(/\s+/g, ' ').trim(),
            compareHasCaret: cmp.innerHTML.includes('fa-caret-up'),
        };
    });
    log('context menu:', JSON.stringify(menu));
    if (!menu.visible || !menu.compareVisible) throw new Fail('context menu / compare row not visible');
    if (menu.useLabel !== '装备') throw new Fail('context-use label should be 装备');
    if (!/身上：|该部位未装备/.test(menu.compareText) || !/这件：中剑/.test(menu.compareText) || !new RegExp(`战力 ${powers.mid}\\b`).test(menu.compareText)) throw new Fail('compare row content wrong');
    // 身上为空 → 必有 ▲；身上有装备时 ▲ 取决于 newPower > curPower（这里身上是空，所以有）
    if (!menu.compareHasCaret) throw new Fail('empty slot → compare should show ▲');
    await page.screenshot({ path: path.join(shotDir, 'context-menu.png') });
    // 点菜单「装备」→ 中剑穿上、菜单关闭
    await page.click('#context-use');
    await sleep(300);
    const viaMenu = await page.evaluate(() => ({
        weapon: window.game.persistentState.player.equipment.weapon?.name,
        menuHidden: document.getElementById('context-menu').classList.contains('hidden'),
        compareHidden: document.getElementById('context-compare').classList.contains('hidden'),
    }));
    log('equip via menu:', JSON.stringify(viaMenu));
    if (viaMenu.weapon !== '中剑') throw new Fail('context-use did not equip');
    if (!viaMenu.menuHidden || !viaMenu.compareHidden) throw new Fail('menu / compare row should hide after use');

    // 身上有中剑(90)时再点旧剑(120)：对比行应显示「身上：中剑 战力 90 → 旧剑 战力 120 ▲」；点中剑(90) 则无 ▲
    const menuWithWearing = async (name) => {
        await page.evaluate(() => window.game.showInventory());
        await page.evaluate((n) => { [...document.querySelectorAll('#inventory-equipment .q-item')].find(e => e.textContent.includes(n))?.click(); }, name);
        await sleep(150);
        return page.evaluate(() => ({ text: document.getElementById('context-compare').textContent.replace(/\s+/g, ' ').trim(), caret: document.getElementById('context-compare').innerHTML.includes('fa-caret-up') }));
    };
    const mStrong = await menuWithWearing('旧剑');
    const mWeak = await menuWithWearing('皮盔');   // 头盔部位身上为空 → 「该部位未装备」+ ▲
    log('compare with wearing:', JSON.stringify({ mStrong, mWeak }));
    if (!/身上：中剑/.test(mStrong.text) || !/战力 90/.test(mStrong.text) || !new RegExp(`战力 ${powers.old}\\b`).test(mStrong.text) || !mStrong.caret) throw new Fail('compare row: 旧剑(120) > 中剑(90) should show 身上 + ▲');
    if (!/该部位未装备/.test(mWeak.text) || !mWeak.caret) throw new Fail('compare row: empty helmet slot should say 未装备 + ▲');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { document.getElementById('context-menu').classList.add('hidden'); document.getElementById('context-compare').classList.add('hidden'); });

    // ---------- 7. 零 console.error ----------
    if (problems.length) {
        for (const p of problems) console.error(`  ✗ [${p.kind}] ${p.text}\n      @ ${p.url || ''}`);
        throw new Fail(`${problems.length} console error(s) / page error(s)`);
    }
    log('screenshots:', shotDir);
    log('RESULT: PASS ✓');
} catch (err) {
    failed = true;
    console.error('[smoke-equip] RESULT: FAIL ✗');
    console.error(err && err.stack || err);
    process.exitCode = 1;
} finally {
    if (browser) await browser.close().catch(() => {});
    if (server) { server.proc.kill(); await sleep(500); }
    if (!failed && process.env.SMOKE_KEEP !== '1') { try { rmSync(dataRoot, { recursive: true, force: true }); } catch { /* */ } }
    else console.error('[smoke-equip] kept artifacts:', dataRoot);
}
