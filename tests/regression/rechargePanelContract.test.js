/**
 * 充值面板（#recharge-modal）+ 仙玉商店面板（#vip-shop-modal）HTML ↔ JS 契约
 *
 * 背景（L3 Q 版重排）：
 * - 充值：壳 bg-dark-card backdrop-blur + text-yellow-400 标题 + text-light/60 关闭；状态条 bg-yellow-900/20（纸底上几乎透明）+
 *   text-purple-300 余额；卡密输入 bg-paper/80 border-yellow-500/30；兑换按钮 from-yellow-600 to-yellow-500 渐变 + text-black；
 *   价目表 from-yellow-900/30 渐变卡 + text-yellow-300 / text-purple-300
 * - 仙玉商店：壳 border-purple-500/30 + text-purple-400 标题；余额 bg-purple-900/20 + text-purple-300；
 *   商品 from-purple-900/30 渐变卡 + text-purple-200/300 + 紫渐变 text-white 购买按钮 + inline onclick；
 *   10 件商品 2 列 → 整壳 overflow-y-auto，溢出 256px
 * 重排后：壳纸贴 + .q-close；内容用 .q-* 词汇；仙玉商店商品改 .q-shop-item 同款卡（图标圆盘 + 价格胶囊 + .q-buy），
 * 买不起 disabled（和灵石商店一致）；购买改事件委托。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { loadGameSrc } from '../utils/loadGameSrc.js';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接

function tag(html, id) {
    const m = html.match(new RegExp(`<\\w+[^<>]*\\bid="${id}"[^<>]*>`));
    expect(m, `#${id}`).not.toBeNull();
    return m[0];
}
const hasClass = (openTag, cls) => new RegExp(`class="[^"]*(?<![\\w-])${cls}(?![\\w-])[^"]*"`).test(openTag);
function slice(from, to) {
    const s = HTML.indexOf(from);
    const e = HTML.indexOf(to, s + 1);
    expect(s, from).toBeGreaterThan(0);
    expect(e, to).toBeGreaterThan(s);
    return HTML.slice(s, e);
}
const RECHARGE = slice('<div id="recharge-modal"', '<!-- ==================== 仙玉商店弹窗');
const VIPSHOP = slice('<div id="vip-shop-modal"', '<!-- 图鉴弹窗');
function method(src, sig) {
    // 2026-12-29 game 拆分：壳 class 形态与补丁挂载形态都支持；async 方法名去前缀
    let i = src.indexOf('    ' + sig);
    if (i < 0) {
        const name = sig.replace(/^(?:async )?/, '').replace(/\(.*/, '');
        i = src.indexOf(`    P.` + name + ` = `);
        expect(i, sig).toBeGreaterThan(0);
    }
    return src.slice(i, src.indexOf('\n    }\n', i));
}
const BARE_COLOR = /(?<![\w-])text-(gold|accent|spirit|primary)(?![\w-])/;

describe('充值面板 #recharge-modal', () => {
    test('壳纸贴 + .q-close + 标题墨字；无 bg-dark-card / backdrop-blur / text-light/NN / -400 浅字 / 裸 text-accent', () => {
        expect(RECHARGE).toMatch(/id="recharge-modal"[^>]*>\s*<div class="[^"]*\bbg-paper\b/);
        expect(hasClass(tag(RECHARGE, 'close-recharge-modal'), 'q-close')).toBe(true);
        expect(hasClass(tag(RECHARGE, 'recharge-jade-balance'), 'text-ink')).toBe(true);
        expect(RECHARGE).not.toMatch(/\bbg-dark-card\b/);
        expect(RECHARGE).not.toMatch(/backdrop-blur/);
        expect(RECHARGE).not.toMatch(/\btext-light\/\d\d\b/);
        expect(RECHARGE).not.toMatch(/\btext-(yellow|purple|red|green|blue)-[234]00\b/);
        // data-fa 是 404 回退的 FA 标记（存在属性值里），不是文字节点——扫描前剔除
        const offenders = [...RECHARGE.replace(/ data-fa="[^"]*"/g, '').matchAll(/<(\w+)([^>]*)>/g)].filter(m => BARE_COLOR.test(m[2]) && m[1] !== 'i').map(m => m[0].slice(0, 80));
        expect(offenders).toEqual([]);
    });

    test('状态条 .q-inset；卡密输入 .q-input；兑换按钮 .q-btn-gold；无 inline onclick / onkeydown（走 bindEvent）', () => {
        expect(RECHARGE).toMatch(/q-inset/);
        expect(hasClass(tag(RECHARGE, 'recharge-code-input'), 'q-input')).toBe(true);
        expect(hasClass(tag(RECHARGE, 'recharge-submit-btn'), 'q-btn-gold')).toBe(true);
        expect(RECHARGE).not.toMatch(/onclick="/);
        expect(RECHARGE).not.toMatch(/onkeydown="/);
        expect(GAME).toContain("bindEvent('#recharge-submit-btn', 'click'");
        expect(GAME).toMatch(/bindEvent\('#recharge-code-input', 'keydown'/);
        // 不再有黄渐变 + 黑字按钮
        expect(RECHARGE).not.toMatch(/from-yellow-\d00/);
    });

    test('renderRechargePackages：价目卡 .q-card + 套餐名墨字 + 仙玉 .q-tag-purple；无渐变 / -300 浅字', () => {
        const body = method(GAME, 'renderRechargePackages(');
        expect(body).toContain('q-card');
        expect(body).toMatch(/text-ink font-bold[^"]*">\$\{pkg\.label\}/);
        expect(body).toContain('q-tag-purple');
        expect(body).not.toMatch(/from-yellow-\d00/);
        expect(body).not.toMatch(/text-(yellow|purple)-300/);
    });

    test('充值结果消息 .recharge-message 用 .q-msg-ok / .q-msg-err 语义 class（不再每次重写颜色 class 字符串）', () => {
        const body = method(GAME, 'async confirmRecharge() {');
        expect(body).toMatch(/_setRechargeMessage\(/);
        expect(body).not.toMatch(/text-green-[234]00|text-red-[234]00/);
        const setter = method(GAME, '_setRechargeMessage(');
        expect(setter).toMatch(/q-msg-ok/);
        expect(setter).toMatch(/q-msg-err/);
        expect(setter).not.toMatch(/text-green-[234]00|text-red-[234]00/);
        expect(HTML).toMatch(/\n\s*\.q-msg-ok\s*\{/);
        expect(HTML).toMatch(/\n\s*\.q-msg-err\s*\{/);
    });

    test('CSS：.q-input / .q-msg-ok / .q-msg-err', () => {
        expect(HTML).toMatch(/\n\s*\.q-input\s*\{/);
    });
});

describe('仙玉商店 #vip-shop-modal', () => {
    test('壳纸贴 + .q-close；无 border-purple-500/NN / bg-purple-900/NN / text-purple-400 / text-light/NN', () => {
        expect(VIPSHOP).toMatch(/id="vip-shop-modal"[^>]*>\s*<div class="[^"]*\bbg-paper\b/);
        expect(hasClass(tag(VIPSHOP, 'close-vip-shop-modal'), 'q-close')).toBe(true);
        expect(hasClass(tag(VIPSHOP, 'vip-shop-jade-balance'), 'text-ink')).toBe(true);
        expect(VIPSHOP).not.toMatch(/border-purple-500\/\d\d/);
        expect(VIPSHOP).not.toMatch(/bg-purple-900\/\d\d/);
        expect(VIPSHOP).not.toMatch(/\btext-purple-400\b/);
        expect(VIPSHOP).not.toMatch(/\btext-light\/\d\d\b/);
    });

    test('商品区 id 契约：vip-shop-items / vip-shop-jade-balance / vip-shop-message', () => {
        for (const id of ['vip-shop-items', 'vip-shop-jade-balance', 'vip-shop-message']) {
            expect((VIPSHOP.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
            expect(GAME).toContain(`getElementById('${id}')`);
        }
    });

    test('renderVIPShopItems：复用 .q-shop-item / .q-shop-icon-<kind> / .q-shop-price / .q-buy；data-item-id；无渐变 / inline onclick', () => {
        const body = method(GAME, 'renderVIPShopItems(');
        expect(body).toContain('q-shop-item');
        expect(body).toMatch(/q-shop-icon q-shop-icon-\$\{/);
        expect(body).toContain('q-shop-price');
        expect(body).toContain('data-item-id=');
        expect(body).toMatch(/"q-buy\$\{/);
        expect(body).not.toMatch(/from-purple-\d00/);
        expect(body).not.toMatch(/onclick=/);
        expect(body).not.toMatch(/text-purple-[23]00/);
        expect(body).not.toMatch(/text-white/);
        expect(body).toMatch(/jade >= item\.jade/);
    });

    test('购买走事件委托：#vip-shop-items 一次 click，按 data-item-id 调 buyVIPItem', () => {
        expect(GAME).toContain("bindEvent('#vip-shop-items', 'click'");
        const i = GAME.indexOf("bindEvent('#vip-shop-items', 'click'");
        expect(GAME.slice(i, i + 400)).toContain('this.buyVIPItem(');
    });

    test('buyVIPItem：消息 .q-msg-ok / .q-msg-err；成功后 renderVIPShopItems 刷新余额和按钮态', () => {
        const body = method(GAME, 'buyVIPItem(');
        expect(body).toMatch(/q-msg-ok|q-msg-err/);
        expect(body).not.toMatch(/text-green-400|text-red-400/);
        expect(body).toContain('this.renderVIPShopItems()');
    });

    test('FA 图标：JadeShop 商品 icon（若 JS 里映射）在本地 FA Free 里存在', () => {
        const body = method(GAME, 'renderVIPShopItems(');
        const icons = [...body.matchAll(/'(fa-[\w-]+)'/g)].map(m => m[1]);
        expect(icons.length).toBeGreaterThan(0);
        const FA = readFileSync(new URL('../../lib/font-awesome/css/all.min.css', import.meta.url), 'utf8');
        for (const icon of icons) expect(FA, icon).toMatch(new RegExp(`\\.${icon}(?![\\w-])`));
    });
});
