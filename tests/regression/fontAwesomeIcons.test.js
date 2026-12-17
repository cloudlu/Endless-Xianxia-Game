/**
 * Font Awesome 图标契约：index.html + game.js + equipment.js 里用到的 `fa-*` 必须在本地 lib/font-awesome 里存在
 *
 * 背景（L3 ③ 技能树）：节点用 fa-sword 做攻击图标，截图里圆盘是空的——fa-sword / fa-backpack 是 Pro 图标，
 * 本地 lib/font-awesome/css/all.min.css 是 Free 版，没有。HTML 里写错的图标名不会报错、不会 404，只是静默空白。
 * 这里把三处源码里所有 fa-xxx 名字扫出来，逐个对照 CSS 的 `.fa-xxx:before`。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = fileURLToPath(new URL('../../', import.meta.url));
const HTML = readFileSync(join(ROOT_DIR, 'index.html'), 'utf8');
// 根目录 + src/ 下所有源码 JS（不含 lib/ 第三方、tests/）
function sourceJsFiles(dir, base = '') {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { if (name === 'src') out.push(...sourceJsFiles(p, base + name + '/')); continue; }
        if (name.endsWith('.js')) out.push(base + name);
    }
    return out;
}
const JS_FILES = sourceJsFiles(ROOT_DIR);
const JS = JS_FILES.map(f => readFileSync(join(ROOT_DIR, f), 'utf8')).join('\n');

function findFontAwesomeCss(dir) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { const r = findFontAwesomeCss(p); if (r) return r; }
        else if (name === 'all.min.css') return readFileSync(p, 'utf8');
    }
    return null;
}
const FA_CSS = findFontAwesomeCss(join(ROOT_DIR, 'lib', 'font-awesome'));

function iconNames(src) {
    const out = new Set();
    for (const m of src.matchAll(/\bfa-([a-z0-9]+(?:-[a-z0-9]+)*)/g)) {
        const n = m[1];
        if (['solid', 'regular', 'brands', 'lg', 'xs', 'sm', 'fw', 'spin', 'pulse', 'inverse', 'stack', 'inverse', '2x', '3x', '4x', '5x', '6x', '7x', '8x', '9x', '10x', 'border', 'pull-left', 'pull-right', 'rotate-90', 'rotate-180', 'rotate-270', 'flip-horizontal', 'flip-vertical', 'shrink-'].includes(n)) continue;
        out.add(n);
    }
    return out;
}

describe('Font Awesome 图标存在性', () => {
    test('找到本地 all.min.css', () => {
        expect(FA_CSS).toBeTruthy();
        expect(FA_CSS.length).toBeGreaterThan(10000);
    });

    test('index.html 里用到的 fa-* 图标本地都有（Pro 图标会静默空白）', () => {
        const used = iconNames(HTML);
        expect(used.size).toBeGreaterThan(30);
        const missing = [...used].filter(n => !new RegExp(`\\.fa-${n}(?![\\w-])(?::|,)`).test(FA_CSS) && !FA_CSS.includes(`.fa-${n}:before`) && !FA_CSS.includes(`.fa-${n}::before`));
        expect(missing, 'index.html 用了本地 FA 没有的图标').toEqual([]);
    });

    test('game.js / equipment.js / game-metadata.js / src 等源码里用到的 fa-* 图标本地都有', () => {
        expect(JS_FILES.length).toBeGreaterThan(10);
        expect(JS_FILES).toContain('game-metadata.js');
        const used = iconNames(JS);
        expect(used.size).toBeGreaterThan(15);
        const missing = [...used].filter(n => !new RegExp(`\\.fa-${n}(?![\\w-])`).test(FA_CSS));
        expect(missing, 'JS 里用了本地 FA 没有的图标').toEqual([]);
    });
});
