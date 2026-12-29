/**
 * 商店面板（#shop-modal）HTML ↔ JS ↔ metadata 契约
 *
 * 背景（L3 Q 版重排）：旧商店是 7 张写死在 HTML 里的商品卡（6 瓶药 + 1 装备箱），
 * 名称 / 描述 / 价格是 metadata.shop.items 的手抄副本（已经漂移：HTML 写「恢复50%灵力」，metadata 是「恢复满灵力」），
 * 图标是 Images/*-potion.jpg 黑底发光写实图（带水印），纸白面板上一个黑点；
 * 7 个购买按钮各自 bindEvent('#buy-xxx')。
 * 重排后：商品卡由 game.renderShop() 从 metadata 渲染（单一数据源），图标用 FA + 语义色纸贴圆盘，
 * 购买按钮统一 data-item-id + 一次事件委托。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { loadGameSrc } from '../utils/loadGameSrc.js';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接

const PANEL_START = HTML.indexOf('<div id="shop-modal"');
const PANEL_END = HTML.indexOf('<!-- 背包模态框');
const PANEL = HTML.slice(PANEL_START, PANEL_END);

function method(src, sig) {
    // 2026-12-29 game 拆分：壳 class 形态与补丁挂载形态都支持
    let i = src.indexOf('    ' + sig);
    if (i < 0) {
        const name = sig.replace(/^(?:async )?/, '').replace(/\(.*/, '');
        i = src.indexOf(`    P.` + name + ` = `);
        expect(i, sig).toBeGreaterThan(0);
    }
    return src.slice(i, src.indexOf('\n    }\n', i));
}

describe('商店面板 · HTML ↔ JS id 契约', () => {
    test('面板边界存在', () => {
        expect(PANEL_START).toBeGreaterThan(0);
        expect(PANEL_END).toBeGreaterThan(PANEL_START);
    });

    test('外壳 id 都在且唯一：shop-modal / close-shop-modal / shop-items / shop-balance', () => {
        for (const id of ['shop-modal', 'close-shop-modal', 'shop-items', 'shop-balance']) {
            expect((PANEL.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
        }
        expect(GAME).toContain("getElementById('shop-items')");
        expect(GAME).toContain("getElementById('shop-balance')");
    });

    test('商品卡不再写死在 HTML（7 张卡 / 7 个 buy-xxx id 全部删除）', () => {
        expect(PANEL).not.toMatch(/id="buy-/);
        expect(PANEL).not.toMatch(/Images\/(health|energy|attack|defense|speed|lucky)-potion\.jpg/);
        expect(PANEL).not.toMatch(/Images\/white-box\.jpg/);
        expect(PANEL).not.toContain('生命药水');
        expect(PANEL).not.toMatch(/grid-cols-2 gap-3">\s*<div class="bg-dark\/30/);
        // bindEvents 里 7 个 bindEvent('#buy-xxx') 没了
        expect((GAME.match(/bindEvent\('#buy-/g) || []).length).toBe(0);
    });
});

describe('商店面板 · 商品从 metadata 渲染（单一数据源）', () => {
    test('renderShop() 遍历 metadata.shop.items 生成 .q-shop-item，按钮 data-item-id', () => {
        const body = method(GAME, 'renderShop() {');
        expect(body).toMatch(/metadata\.shop\?\.items/);
        expect(body).toContain('q-shop-item');
        expect(body).toMatch(/data-item-id="\$\{item\.id\}"/);
        expect(body).toContain('q-shop-icon');
        // 名称 / 描述 / 价格都从 item 取
        expect(body).toMatch(/\$\{item\.name\}/);
        expect(body).toMatch(/\$\{item\.description\}/);
        expect(body).toMatch(/\$\{item\.price\}/);
        // 不拼样式：图标语义色走 class 名
        expect(body).toMatch(/q-shop-icon-\$\{/);
        expect(body).not.toMatch(/style="/);
    });

    test('图标按 effect 语义映射（heal 红 / energy 紫 / attack 橙 / defense 金 / speed 青 / luck 绿 / 装备箱墨），都是本地 FA Free 有的', () => {
        const body = method(GAME, 'renderShop() {');
        for (const icon of ['fa-heart-pulse', 'fa-bolt', 'fa-fire', 'fa-shield-halved', 'fa-wind', 'fa-clover', 'fa-box-open']) {
            expect(body, icon).toContain(icon);
        }
        const FA = readFileSync(new URL('../../lib/font-awesome/css/all.min.css', import.meta.url), 'utf8');
        for (const icon of ['heart-pulse', 'bolt', 'fire', 'shield-halved', 'wind', 'clover', 'box-open', 'coins', 'store']) {
            expect(FA, icon).toMatch(new RegExp(`\\.fa-${icon}(?![\\w-])`));
        }
    });

    test('购买走事件委托：#shop-items 上一次 click，按 data-item-id 调 buyShopItem', () => {
        expect(GAME).toContain("bindEvent('#shop-items', 'click'");
        const i = GAME.indexOf("bindEvent('#shop-items', 'click'");
        const body = GAME.slice(i, i + 600);
        expect(body).toMatch(/dataset\.itemId/);
        expect(body).toContain('this.buyShopItem(');
        expect(body).toMatch(/closest\('\.q-buy'\)|closest\('button\)/);
    });

    test('买不起时按钮 disabled（renderShop 读灵石余额），不再只靠 buyShopItem 里 addBattleLog 报错', () => {
        const body = method(GAME, 'renderShop() {');
        expect(body).toMatch(/resources\?\.spiritStones/);
        expect(body).toMatch(/q-buy-disabled|\bdisabled\b/);
        expect(body).toContain('q-shop-broke');
    });

    test('openShopModal 调 renderShop；灵石变动后也刷新（updateUI → renderShop）', () => {
        const open = method(GAME, 'openShopModal() {');
        expect(open).toContain('this.renderShop()');
        expect(GAME).toMatch(/this\.renderShop\(\)/);
        expect((GAME.match(/this\.renderShop\(\)/g) || []).length).toBeGreaterThanOrEqual(2);
    });
});

describe('商店面板 · Q 版外壳', () => {
    test('关闭按钮 .q-close；标题墨字；无 text-light/NN、bg-dark/NN、裸 text-accent 做文字色、backdrop-blur', () => {
        expect(PANEL).toMatch(/id="close-shop-modal" class="q-close"/);
        const bareColor = /(?<![\w-])text-(gold|accent|spirit|primary)(?![\w-])/;
        // data-fa 是 404 回退的 FA 标记（存在属性值里），不是文字节点——扫描前剔除（2026-12-29 灵石图接入后余额条 img 带它）
        const offenders = [...PANEL.replace(/ data-fa="[^"]*"/g, '').matchAll(/<(\w+)([^>]*)>/g)]
            .filter(m => bareColor.test(m[2]) && m[1] !== 'i')
            .map(m => m[0].slice(0, 80));
        expect(offenders, '文字节点用了裸 gold/accent/spirit').toEqual([]);
        expect(PANEL).not.toMatch(/\btext-light\/[0-6]\d\b/);
        expect(PANEL).not.toMatch(/\bbg-dark\/\d\d\b/);
        expect(PANEL).not.toMatch(/backdrop-blur/);
        expect(PANEL).not.toMatch(/\bbg-dark-card\b/);
        expect(PANEL).toMatch(/id="shop-modal"[^>]*>\s*<div class="[^"]*\bbg-paper\b/);
    });

    test('余额条：灵石图标 + #shop-balance 墨字 + 说明', () => {
        expect(PANEL).toMatch(/id="shop-balance"[^>]*class="[^"]*\btext-ink\b[^"]*\btabular-nums/);
        expect(PANEL).toMatch(/fa-coins text-gold/);
        expect(PANEL).toContain('资源副本');
    });

    test('CSS：.q-shop-item / .q-shop-icon(+语义色) / .q-buy(-disabled) / .q-shop-broke / .q-shop-price', () => {
        for (const sel of ['.q-shop-item', '.q-shop-icon', '.q-shop-icon-heal', '.q-shop-icon-energy', '.q-shop-icon-attack', '.q-shop-icon-defense',
            '.q-shop-icon-speed', '.q-shop-icon-luck', '.q-shop-icon-box', '.q-buy', '.q-buy-disabled', '.q-shop-broke', '.q-shop-price']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{'));
        }
    });
});
