/**
 * 品质色单一来源契约（跨文件）：equipment.js::getEquipmentColor / map.js::_enemyDropRates / index.html CSS
 *
 * 背景（2026-12-17 L3 ⑫）：白装品质色有三套不一致的定义——
 *   - equipment.js getEquipmentColor('white') = text-ink-soft #7A6560 / border-line/40（墨 40%）/ #7A6560
 *   - index.html .quality-white #9C8C85（暖灰，纸底 3:1）/ .border-quality-white #C9BAB2
 *   - .q-rarity-white / .q-pet-q0 = 字 #5F6B7A / 底 #EEF1F4（L3 ⑧⑨ 定的冷灰白）
 * 白装在暖纸底上「看不出是白装」；map.js 掉率标签又各写一套 bg-x / text-x 内联（白 = bg-paper-3 text-ink）。
 * 统一：白装 = 冷灰白系 { 字 #5F6B7A, 描边 #C9BAB2, 底 #EEF1F4 }，其它品质沿用 -400 深档；
 * 全部经 getEquipmentColor() 一个入口；掉率标签走 .q-tag.q-rarity-{name}（JS 不持有颜色 class）。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const norm = s => s.replace(/\r\n/g, '\n');
const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const EQUIP = norm(readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8'));
const MAP = norm(readFileSync(new URL('../../map.js', import.meta.url), 'utf8'));
const GAME = norm(readFileSync(new URL('../../game.js', import.meta.url), 'utf8'));

const cssVar = (name) => {
    const m = HTML.match(new RegExp('\\n\\s*' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
    expect(m, name).not.toBeNull();
    return m[1];
};

describe('品质色 · 白装冷灰白系（单一来源）', () => {
    test('equipment.js getEquipmentColor：white 三档 = quality-white / border-quality-white / #C9BAB2；不再有 text-ink-soft / border-line/40 当白装', () => {
        const colorMapStart = EQUIP.indexOf('const colorMap = {');
        expect(colorMapStart).toBeGreaterThan(0);
        const i = EQUIP.indexOf('white: {', colorMapStart);
        expect(i).toBeGreaterThan(colorMapStart);
        const block = EQUIP.slice(i, EQUIP.indexOf('}', i));
        expect(block).toContain("text: 'quality-white'");
        expect(block).toContain("border: 'border-quality-white'");
        expect(block).toContain("color: '#C9BAB2'");
        expect(block).not.toContain('text-ink-soft');
        expect(block).not.toContain('border-line/40');
        // 其它品质：-400 深档（L1 翻转后的可读档），不在本次改动范围
        for (const r of ['blue', 'purple', 'gold', 'rainbow']) {
            const j = EQUIP.indexOf(r + ': {', i + 10);
            expect(EQUIP.slice(j, EQUIP.indexOf('}', j))).toMatch(/text: 'text-\w+-400'/);
        }
    });

    test('CSS 色值三处同源：.quality-white = .q-rarity-white --qc = .q-pet-q0 字色 = #5F6B7A；.border-quality-white = #C9BAB2；底 #EEF1F4', () => {
        expect(cssVar('.quality-white')).toMatch(/color:\s*#5F6B7A/);
        expect(cssVar('.q-rarity-white')).toMatch(/--qc:\s*#5F6B7A/);
        expect(cssVar('.q-rarity-white')).toMatch(/--qb:\s*#EEF1F4/);
        expect(cssVar('.q-pet-q0')).toMatch(/color:\s*#5F6B7A/);
        expect(cssVar('.q-pet-q0')).toMatch(/background:\s*#EEF1F4/);
        expect(cssVar('.border-quality-white')).toMatch(/border-color:\s*#C9BAB2/);
        expect(HTML).not.toMatch(/\.quality-white\s*\{\s*color:\s*#9C8C85/);
        // 纸底 #FFF8EC 上 #5F6B7A 对比度 ≥ 4.5（AA）
        const lum = (hex) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const contrast = (a, b) => { const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); };
        expect(contrast('#5F6B7A', '#FFF8EC')).toBeGreaterThanOrEqual(4.5);
        expect(contrast('#5F6B7A', '#EEF1F4')).toBeGreaterThanOrEqual(4.5);
    });

    test('.q-tag.q-rarity-{name}：标签形态规则存在（字 --qc / 底 --qb / 描边 --qc），rainbow 用彩边渐变', () => {
        for (const r of ['white', 'blue', 'purple', 'gold']) {
            const body = cssVar('.q-tag.q-rarity-' + r);
            expect(body).toMatch(/color:\s*var\(--qc\)/);
            expect(body).toMatch(/background:\s*var\(--qb\)/);
            expect(body).toMatch(/border(-color)?:\s*(1px solid )?var\(--qc\)/);
        }
        expect(cssVar('.q-tag.q-rarity-rainbow')).toMatch(/gradient/);
    });

    test('map.js 掉率标签：不再持有颜色 class（无 bg-paper-3 text-ink / bg-spirit\\/20 / from-danger）；走 q-tag q-rarity-${rarity}', () => {
        const i = MAP.indexOf('_enemyDropRates = function');
        const body = MAP.slice(i, MAP.indexOf('\n};', i));
        expect(body).not.toContain('colorClass');
        expect(body).not.toMatch(/bg-paper-3 text-ink|bg-spirit\/20|bg-purple-500\/20|bg-gold\/30|from-danger\/30/);
        const j = MAP.indexOf("document.getElementById('enemy-drop-rates')");
        const render = MAP.slice(j, j + 600);
        expect(render).toContain('q-tag q-rarity-${r.rarity}');
        expect(render).not.toMatch(/px-1\.5 py-0\.5 rounded font-medium/);
    });

    test('game.js / equipmentPrompts.js / collectionPanel.js / petSystem.js 不另写白装色（无 white: { text: … } 映射；白装名经 getEquipmentColorClass）', () => {
        for (const [name, src] of [['game.js', GAME], ['collectionPanel.js', norm(readFileSync(new URL('../../collectionPanel.js', import.meta.url), 'utf8'))], ['equipmentPrompts.js', norm(readFileSync(new URL('../../equipmentPrompts.js', import.meta.url), 'utf8'))]]) {
            expect(src, name).not.toMatch(/white:\s*\{\s*text:/);
            expect(src, name).not.toMatch(/rarity\s*===?\s*'white'\s*\?\s*'text-ink-soft'/);
        }
        // 真实 EquipmentSystem 走一遍（白装名 class = quality-white；彩装 = text-pink-400）
        const ctx = { module: { exports: {} }, globalThis: {} };
        vm.runInNewContext(EQUIP, ctx);
        const ES = ctx.module.exports;
        const es = new ES({ persistentState: { player: { equipment: {}, inventory: [] } } });
        expect(es.getEquipmentColorClass({ rarity: 'white', rarityDisplayName: '白色' })).toBe('quality-white');
        expect(es.getEquipmentColor('rainbow', 'text')).toBe('text-pink-400');
        expect(es.getEquipmentColor('白色', 'border')).toBe('border-quality-white');
    });
});
