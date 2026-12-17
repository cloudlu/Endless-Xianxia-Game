/**
 * 通用弹窗（#alert-modal / #selection-modal / #equipment-obtain-modal）HTML ↔ JS 契约
 *
 * 背景（L3 Q 版重排）：三个全系统共用的弹窗——
 * - alert：旧壳 bg-dark border-glass（纸白但无描边 / 阴影）+ text-light 标题 + bg-accent 青底墨字按钮（手写样式，和 .q-btn 不一致）；
 *   showAlertModal 每次重写 icon 的整条 className 字符串
 * - selection：旧壳 bg-dark border-glass + text-accent 标题（2.0:1）+ text-light/70 描述；选项 bg-dark/50 border-glass/50 + text-light/40 箭头
 * - equipment-obtain：JS 拼 entire modal 的 HTML（bg-dark border-glass + text-accent 标题 + bg-dark/50 卡 + bg-accent 按钮）
 * 重排后：三者在 HTML 里统一纸贴壳（.q-card + .q-close + .q-btn），JS 只 toggle hidden / 写内容 / 切语义 class。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const GAME = norm(readFileSync(new URL('../../game.js', import.meta.url), 'utf8'));

/** 抓 id=xxx 的整个开标签（class / id 顺序无关） */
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
const ALERT = slice('<div id="alert-modal"', '<!-- 战斗模态窗口');
const SELECTION = slice('<div id="selection-modal"', '<!-- 通用提示模态框');

function method(src, sig) {
    const i = src.indexOf('    ' + sig);
    expect(i, sig).toBeGreaterThan(0);
    return src.slice(i, src.indexOf('\n    }\n', i));
}

describe('通用提示框 #alert-modal', () => {
    test('壳纸贴 .q-card + .q-close + .q-btn-primary；无 border-glass / text-light 标题 / 手写 bg-accent 按钮', () => {
        expect(ALERT).toMatch(/id="alert-modal"[^>]*>\s*<div class="q-card[^"]*"/);
        // 「确定」按钮 = .q-btn-primary（单按钮提示框没有 × 关闭）
        expect(hasClass(tag(ALERT, 'close-alert-modal'), 'q-btn')).toBe(true);
        expect(hasClass(tag(ALERT, 'close-alert-modal'), 'q-btn-primary')).toBe(true);
        expect(hasClass(tag(ALERT, 'alert-modal-title'), 'text-ink')).toBe(true);
        expect(hasClass(tag(ALERT, 'alert-modal-message'), 'text-ink-soft')).toBe(true);
        expect(hasClass(tag(ALERT, 'alert-modal-icon'), 'q-alert')).toBe(true);
        expect(ALERT).not.toMatch(/border-glass/);
        expect(ALERT).not.toMatch(/\btext-light\b/);
        expect(ALERT).not.toMatch(/\btext-light\/\d\d\b/);
    });

    test('showAlertModal 不再重写图标 className 字符串：只切 .q-alert-{type} 语义 class', () => {
        const body = method(GAME, 'showAlertModal(');
        expect(body).toContain('q-alert-');
        expect(body).not.toMatch(/fa-info-circle text-accent/);
        // 不再往 className 里塞 Tailwind 颜色 / 间距 class（只切语义 class）
        expect(body).not.toMatch(/className = `fa /);
        expect(body).not.toContain('mr-3');
        // 语义 class 列表
        expect(body).toMatch(/\binfo:\s*'fa-info-circle'/);
        expect(body).toMatch(/\bwarning:\s*'fa-exclamation-triangle'/);
        expect(body).toMatch(/\berror:\s*'fa-times-circle'/);
        expect(body).toMatch(/\bsuccess:\s*'fa-check-circle'/);
    });

    test('CSS：.q-alert(-info/-warning/-error/-success) 圆盘图标', () => {
        for (const sel of ['.q-alert', '.q-alert-info', '.q-alert-warning', '.q-alert-error', '.q-alert-success']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{'));
        }
    });
});

describe('通用选择框 #selection-modal', () => {
    test('壳纸贴 .q-card + .q-close + 标题墨字 + 描述 ink-soft + 取消 .q-btn；无 border-glass / 裸 text-accent / text-light', () => {
        expect(SELECTION).toMatch(/id="selection-modal"[^>]*>\s*<div class="q-card[^"]*"/);
        expect(hasClass(tag(SELECTION, 'close-selection-modal'), 'q-close')).toBe(true);
        expect(hasClass(tag(SELECTION, 'selection-modal-title'), 'text-ink')).toBe(true);
        expect(hasClass(tag(SELECTION, 'selection-modal-description'), 'text-ink-soft')).toBe(true);
        expect(hasClass(tag(SELECTION, 'cancel-selection'), 'q-btn')).toBe(true);
        expect(SELECTION).not.toMatch(/border-glass/);
        expect(SELECTION).not.toMatch(/(?<![\w-])text-accent(?![\w-])/);
        expect(SELECTION).not.toMatch(/\btext-light\b/);
        expect(SELECTION).not.toMatch(/\btext-light\/\d\d\b/);
    });

    test('showSelectionModal 选项行 .q-list-row + 序号圆盘 .q-list-num；无 bg-dark/50 border-glass/50 字符串', () => {
        const body = method(GAME, 'showSelectionModal(');
        expect(body).toContain("'q-list-row q-list-row-flex'");
        expect(body).toContain('q-list-num');
        expect(body).not.toMatch(/bg-dark\/50/);
        expect(body).not.toMatch(/border-glass\/50/);
        expect(body).not.toMatch(/text-light/);
        expect(body).not.toMatch(/text-accent/);
        // 名称墨字、描述 ink-soft
        expect(body).toMatch(/text-ink font-medium">\$\{item\.name\}/);
        expect(body).toMatch(/text-ink-soft text-sm">\$\{item\.description/);
    });

    test('CSS：.q-list-num 序号圆盘 + .q-list-row-flex 横排修饰', () => {
        expect(HTML).toMatch(/\n\s*\.q-list-num\s*\{/);
        expect(HTML).toMatch(/\n\s*\.q-list-row-flex\s*\{/);
    });
});

describe('获得装备弹窗 #equipment-obtain-modal', () => {
    test('showEquipmentObtainModal 用 .q-card-pop 壳 + .q-close + .q-btn-primary；无 bg-dark border-glass / text-accent 标题 / bg-dark/50 卡', () => {
        const body = method(GAME, 'showEquipmentObtainModal(');
        expect(body).toContain('q-card-pop');
        expect(body).toContain('q-btn-primary');
        expect(body).not.toMatch(/bg-dark border border-glass/);
        expect(body).not.toMatch(/(?<![\w-])text-accent(?![\w-])/);
        expect(body).not.toMatch(/bg-dark\/50/);
        expect(body).not.toMatch(/\btext-light\b/);
        expect(body).not.toMatch(/\btext-light\/\d\d\b/);
        // 品质描边仍走内联 border-color（品质色是数据，不是样式 class）
        expect(body).toMatch(/border-color/);
    });
});
