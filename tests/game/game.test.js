/**
 * game.js 顶层契约测试（真实源码）
 *
 * 这里放「跨面板的 UI 基础件」在 game.js 里的契约。面板自身的 DOM 契约在各自模块的测试里。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
const fnBody = (name) => {
    const i = SRC.indexOf(`\n    ${name}(`);
    if (i < 0) return '';
    // 到下一个 4 空格缩进的方法 / 类结束
    const rest = SRC.slice(i + 1);
    const m = rest.slice(1).search(/\n    (?:[a-zA-Z_$][\w$]*\([^)]*\)\s*\{|\/\*\*|}\n)/);
    return m < 0 ? rest : rest.slice(0, m + 1);
};

describe('game.js · 悬停提示只由 CSS 伪元素负责（L3）', () => {
    test('initTooltips 不再创建 .custom-tooltip：L1 起 [data-tooltip]::after 已是纸白 Q 版提示，JS 再画一个深灰块会叠成双重 tooltip', () => {
        const body = fnBody('initTooltips');
        expect(body.length).toBeGreaterThan(0);
        expect(body).not.toMatch(/createElement\(/);              // 不建 DOM
        expect(body).not.toMatch(/className\s*=\s*['"]custom-tooltip/);
        expect(body).not.toMatch(/addEventListener\(['"]mouse/);   // 不挂 hover 事件
    });

    test('bindEvents 仍调用 initTooltips（保留调用点，方法本身可以退化为空操作或只做初始化标记）', () => {
        expect(SRC).toMatch(/this\.initTooltips\(\);/);
    });
});
