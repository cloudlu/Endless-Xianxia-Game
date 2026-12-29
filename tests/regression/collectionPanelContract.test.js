/**
 * 图鉴面板（#collection-modal）HTML ↔ collectionPanel.js 契约
 *
 * 背景（L3 Q 版重排）：
 * - 壳 bg-dark-card backdrop-blur + border-indigo-500/30 + text-indigo-400 标题 + text-light/60 关闭；整壳 overflow-y-auto 溢出 186px
 * - 说明面板是常量 HTML，却由 game.renderCollection 每次重写（from-indigo-900/30 渐变 + text-yellow-300 / purple-300 / green-300 浅字）
 * - 主 tab 每次 render 整条重写 className（bg-blue-600 / bg-green-600 text-white）
 * - 子 tab inline onclick="game.renderCollection('enemy', N)" + bg-indigo-600 / bg-orange-600 text-white + 品质子 tab bg-blue-600 等实底 + text-ink
 * - 格子 bg-green-900/30 border-green-500/30 + text-green-400（已解锁）/ text-ink-faint（未解锁）；奖励徽章 text-green-400 / text-yellow-300 / text-ink-faint
 * - 灵兽品质格内联 style="color: …"
 * - renderCollection 系列 ~400 行塞在 game.js
 * 重排后：壳纸贴 + 主 tab .q-tab.active（只 toggle）；说明面板静态 HTML（JS 不写 #collection-help）；
 * 子 tab data-realm / data-rarity + #collection-subtabs 事件委托；格子 .q-cg-cell(.q-cg-on)；徽章 .q-tag-*；
 * 渲染逻辑抽到 collectionPanel.js（≤300 行），game.js 只保留 open / close + 委托。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGameSrc } from '../utils/loadGameSrc.js';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接
const PANEL = norm(readFileSync(new URL('../../collectionPanel.js', import.meta.url), 'utf8'));

function tag(html, id) {
    const m = html.match(new RegExp(`<\\w+[^<>]*\\bid="${id}"[^<>]*>`));
    expect(m, `#${id}`).not.toBeNull();
    return m[0];
}
const hasClass = (openTag, cls) => new RegExp(`class="[^"]*(?<![\\w-])${cls}(?![\\w-])[^\"]*"`).test(openTag);
function slice(from, to) {
    const s = HTML.indexOf(from);
    const e = HTML.indexOf(to, s + 1);
    expect(s, from).toBeGreaterThan(0);
    expect(e, to).toBeGreaterThan(s);
    return HTML.slice(s, e);
}
const SHELL = slice('<div id="collection-modal"', '<!-- 事件系统');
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
/** 长方法：从签名切到下一个 4 空格缩进的方法 / 注释段开头 */
function longMethod(src, sig) {
    const i = src.indexOf('    ' + sig);
    expect(i, sig).toBeGreaterThan(0);
    const rest = src.slice(i + 1);
    const m = rest.search(/\n    (?:[A-Za-z_]+\([^)]*\) \{|\/\/ ====|\/\*\*)/);
    return src.slice(i, i + 1 + (m > 0 ? m : rest.length));
}
const LIGHT = /\btext-(yellow|purple|green|blue|orange|red|indigo|pink)-[234]00\b/;

describe('图鉴面板 · HTML 壳', () => {
    test('壳纸贴 + .q-close + 标题墨字；无 bg-dark-card / backdrop-blur / border-indigo-500/NN / text-indigo-400 / text-light/NN', () => {
        expect(SHELL).toMatch(/id="collection-modal"[^>]*>\s*<div class="[^"]*\bbg-paper\b/);
        expect(hasClass(tag(SHELL, 'close-collection-modal'), 'q-close')).toBe(true);
        expect(SHELL).not.toMatch(/\bbg-dark-card\b/);
        expect(SHELL).not.toMatch(/backdrop-blur/);
        expect(SHELL).not.toMatch(/border-indigo-500\/\d\d/);
        expect(SHELL).not.toMatch(/\btext-indigo-400\b/);
        expect(SHELL).not.toMatch(/\btext-light\/\d\d\b/);
        // 内容区自己滚动（flex-1 overflow-y-auto），壳不再整壳滚动
        expect(hasClass(tag(SHELL, 'collection-content'), 'overflow-y-auto')).toBe(true);
    });

    test('id 契约：collection-total / -enemy-tab / -equip-tab / -pet-tab / -help / -subtabs / -content 各一次', () => {
        for (const id of ['collection-total', 'collection-enemy-tab', 'collection-equip-tab', 'collection-pet-tab', 'collection-help', 'collection-subtabs', 'collection-content']) {
            expect((SHELL.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
        }
        // bindEvent 入口在 game.js
        for (const id of ['collection-enemy-tab', 'collection-equip-tab', 'collection-pet-tab', 'close-collection-modal']) {
            expect(GAME).toContain(`bindEvent('#${id}', 'click'`);
        }
        expect(GAME).toContain(`bindEvent('#collection-subtabs', 'click'`);
    });

    test('主 tab .q-tab（初始 active 在敌人）；说明面板是静态 <details class="q-collapse">（默认折叠，无 JS）+ .q-tag-*，无 -300 浅字 / 渐变', () => {
        for (const id of ['collection-enemy-tab', 'collection-equip-tab', 'collection-pet-tab']) {
            expect(hasClass(tag(SHELL, id), 'q-tab'), id).toBe(true);
        }
        expect(hasClass(tag(SHELL, 'collection-enemy-tab'), 'active')).toBe(true);
        const help = slice('<div id="collection-help"', '<div id="collection-subtabs"');
        expect(help).toMatch(/<details class="q-collapse">/);
        expect(help).not.toMatch(/<details[^>]*\sopen/);   // 默认折叠，不挤内容区
        expect(help).toContain('q-collapse-summary');
        for (const t of ['q-tag-blue', 'q-tag-purple', 'q-tag-green']) expect(help).toContain(t);
        expect(help).not.toMatch(LIGHT);
        expect(help).not.toMatch(/gradient/);
        expect(help).not.toMatch(/fa-info-circle text-indigo/);
    });

    test('CSS：.q-cg-group(-done) / .q-cg-title / .q-cg-grid(-4) / .q-cg-cell(.q-cg-on) / .q-cg-icon / .q-cg-sub / .q-rarity-* / .q-tab.active.q-rarity-* / .q-collapse*', () => {
        for (const sel of ['.q-cg-group', '.q-cg-group-done', '.q-cg-title', '.q-cg-grid', '.q-cg-grid-4', '.q-cg-cell', '.q-cg-cell .q-cg-icon', '.q-cg-on', '.q-cg-sub', '.q-rarity-white', '.q-rarity-blue', '.q-rarity-purple', '.q-rarity-gold', '.q-rarity-rainbow', '.q-tab.active.q-rarity-white', '.q-tab.active.q-rarity-rainbow', '.q-progress > div.q-rarity-fill', '.q-collapse', '.q-collapse-summary', '.q-collapse[open] .q-collapse-arrow']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{'));
        }
    });
});

describe('图鉴面板 · collectionPanel.js 不拼样式 / 不 inline onclick', () => {
    test('文件存在、≤300 行、UMD 导出（window.CollectionPanel + module.exports，和 UIManager 同款）；game.js 不再有 renderCollection 系列实现（已委托）', () => {
        expect(PANEL).toMatch(/\nclass CollectionPanel \{/);
        expect(PANEL).toContain('window.CollectionPanel = CollectionPanel');
        expect(PANEL).toContain('module.exports = CollectionPanel');
        expect(PANEL.split('\n').length).toBeLessThanOrEqual(300);
        expect(GAME).not.toMatch(/\n    renderEnemyCollection\(/);
        expect(GAME).not.toMatch(/\n    renderEquipmentCollection\(/);
        expect(GAME).not.toMatch(/\n    renderPetCollection\(/);
        expect(GAME).toContain('this.collectionPanel = CollectionPanelClass ? new CollectionPanelClass(this) : null');
        // index.html 在 game.js 之前加载
        const iPanel = HTML.indexOf('collectionPanel.js');
        const iGame = HTML.indexOf('src="game.js"');
        expect(iPanel).toBeGreaterThan(0);
        expect(iPanel).toBeLessThan(iGame);
    });

    test('render()：主 tab 只 toggle active（在 _toggleMainTabs，不重写 className）；JS 不写 #collection-help', () => {
        const body = method(PANEL, '_toggleMainTabs(');
        expect(body).toContain("classList.toggle('active'");
        expect(PANEL).not.toMatch(/\.className = /);
        expect(PANEL).not.toContain('collection-help');
    });

    test('敌人图鉴：子 tab 走 _subtab helper（.q-tab + data-*；无 inline onclick / bg-indigo-600 / bg-orange-600 text-white）；地图名用 cat.name', () => {
        const sub = method(PANEL, '_subtab(');
        expect(sub).toContain('data-');
        expect(sub).toContain('q-tab');
        const body = longMethod(PANEL, 'renderEnemy(');
        expect(body).toContain('{ realm: i }');
        expect(longMethod(PANEL, '_enemyGroup(')).toContain('this._groupHead(cat.name');
        expect(longMethod(PANEL, '_enemyGroup(')).toContain('q-cg-cell');
        expect(PANEL).toContain('q-cg-on');
        expect(PANEL).not.toMatch(/onclick=/);
        expect(PANEL).not.toMatch(/bg-indigo-600|bg-orange-600|text-white/);
        expect(PANEL).not.toMatch(/bg-green-900\/30/);
        expect(PANEL).not.toMatch(LIGHT);
    });

    test('装备图鉴：境界子 tab {realm, rarity}、品质子 tab + .q-rarity-{name}(.q-rarity-active)；进度 .q-progress + --w + .q-rarity-fill', () => {
        const body = longMethod(PANEL, 'renderEquipment(');
        expect(body).toContain('{ realm: i, rarity: selectedRarityIdx }');
        expect(body).toContain('{ realm: selectedRealmIdx, rarity: i }');
        expect(body).toMatch(/q-rarity-\$\{rarities\[i\]\.name\}/);
        expect(body).not.toMatch(/onclick=/);
        expect(body).not.toMatch(/bg-(blue|purple|yellow|pink|indigo)-600/);
        expect(body).not.toMatch(/text-white/);
        expect(method(PANEL, '_subtab(')).toContain('extraClass');
        const prog = method(PANEL, '_progressRow(');
        expect(prog).toContain('q-rarity-fill');
        expect(prog).toMatch(/style="--w: /);
        expect(PANEL).not.toMatch(/style="width:/);
        expect(PANEL).not.toMatch(LIGHT);
    });

    test('灵兽图鉴：品质格 .q-cg-cell + .q-pet-q${q}（无内联 color / bg-green-900/20 / text-green-400 / text-green-500）', () => {
        const body = longMethod(PANEL, 'renderPet(');
        expect(body).toMatch(/q-pet-q\$\{/);
        expect(body).toContain('q-cg-cell');
        expect(body).toContain('q-cg-grid-4');
        expect(PANEL).not.toMatch(/style="color:/);
        expect(PANEL).not.toMatch(/bg-green-900\/20/);
        expect(PANEL).not.toMatch(/text-green-[45]00/);
        expect(PANEL).not.toMatch(LIGHT);
    });

    test('奖励徽章：已领 .q-tag-green / 可领 .q-tag-yellow / 未达成 .q-tag-ink（_rewardBadge 一处；敌人 / 灵兽经 _groupHead，装备直调）', () => {
        const badge = method(PANEL, '_rewardBadge(');
        expect(badge).toContain('q-tag-green');
        expect(badge).toContain('q-tag-yellow');
        expect(badge).toContain('q-tag-ink');
        expect(badge).not.toMatch(/text-green-400|text-yellow-300/);
        expect(badge).not.toContain('✅');
        expect(badge).not.toContain('🎉');
        expect(method(PANEL, '_groupHead(')).toContain('this._rewardBadge(');
        expect(longMethod(PANEL, '_enemyGroup(')).toContain('this._groupHead(');
        expect(longMethod(PANEL, 'renderPet(')).toContain('this._groupHead(');
        expect(longMethod(PANEL, 'renderEquipment(')).toContain('this._rewardBadge(');
    });

    test('敌人图鉴奖励文案从 CollectionSystem.describeEnemyReward() 取（单一来源；旧版 UI 硬编码「灵木+100」和实际发放不一致）', () => {
        const body = method(PANEL, '_enemyRewardDesc(');
        expect(body).toContain('describeEnemyReward()');
        expect(PANEL).not.toContain('灵木');
        expect(PANEL).not.toMatch(/经验\+2500，灵草/);   // 兜底文案以外不得硬编码
    });

    test('FA 图标只做兜底：装备槽位图标优先 slot.image（equip-*-cut.webp）、没图回退 slotConfig.fallbackIcon + fa-box；敌人格优先 QArt.enemyUrl 立绘、没图回退 user / star / crown；都在本地 FA Free 里', () => {
        const icons = [...PANEL.matchAll(/'(fa-[\w-]+)'/g)].map(m => m[1]).sort();
        expect(icons).toEqual(['fa-box', 'fa-crown', 'fa-star', 'fa-user']);
        const eq = longMethod(PANEL, 'renderEquipment(');
        expect(eq).toContain('slot.image');
        expect(eq).toContain('slot.fallbackIcon');
        const FA = readFileSync(new URL('../../lib/font-awesome/css/all.min.css', import.meta.url), 'utf8');
        for (const icon of icons) expect(FA, icon).toMatch(new RegExp(`\\.${icon}(?![\\w-])`));
    });

    test('事件委托：#collection-subtabs 一次 click → data-realm / data-rarity → renderCollection；game.renderCollection 保留为入口（委托 collectionPanel.render）', () => {
        const i = GAME.indexOf("bindEvent('#collection-subtabs', 'click'");
        const body = GAME.slice(i, i + 900);
        expect(body).toContain('dataset.realm');
        expect(body).toContain('dataset.rarity');
        expect(body).toContain('this.renderCollection(');
        const entry = method(GAME, 'renderCollection(');
        expect(entry).toContain('this.collectionPanel.render(');
    });
});
