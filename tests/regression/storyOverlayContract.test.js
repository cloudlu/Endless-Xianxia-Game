/**
 * 剧情覆盖层（#story-overlay）Q 版化契约：index.html 壳 + story-engine.js 行为
 *
 * 背景（2026-12-17 L3 ⑬）：全站最后一处旧壳。覆盖层是整页 bg-paper 不透明（没有场景层），
 * 立绘被 rounded-2xl shadow-2xl 框成「照片」；文本框 bg-dark-card/95 backdrop-blur-sm border-gold/30
 * （色阶翻转后深底变纸色，但半透明 + 金 30% 描边 + 模糊都是深色主题遗留）；章节标题 text-gold opacity-80
 * 浮在纸上（~1.4:1）；选项按钮 story-engine.js 拼样式串 bg-white/5 hover:bg-gold/15 border-gold/30。
 *
 * 新壳：galgame 纸贴——覆盖层 = 纸黄渐变场景底（CSS，无图片）；立绘无框、底部渐隐融入场景；
 * 文本框 .q-story-box（纸白 + 墨描边 + 硬阴影）；章节标题 .q-story-title（text-gold-ink 纸贴横匾）；
 * 选项 .q-story-choice（CSS 词汇，JS 只写文案 + data-index）；「点击继续」带 FA 角标。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadGameSrc } from '../utils/loadGameSrc.js';

const norm = s => s.replace(/\r\n/g, '\n');
const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const ENGINE = norm(readFileSync(new URL('../../story-engine.js', import.meta.url), 'utf8'));
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接

const slice = (start, endMarker, from = 0) => {
    const i = HTML.indexOf(start, from);
    expect(i, start).toBeGreaterThan(0);
    const j = HTML.indexOf(endMarker, i);
    expect(j, endMarker).toBeGreaterThan(i);
    return HTML.slice(i, j);
};
const OVERLAY = slice('<div id="story-overlay"', '<!-- ========== 每日任务奖励弹窗');
// 最后一个 <style> 块 = Q 版词汇表（第一个是 @font-face）。
// 按「行首 <style」定位：页面注释里也有 "<style" 字样，裸 lastIndexOf 会切到注释上、丢掉词汇表前半段
const styleStart = HTML.lastIndexOf('\n    <style>');
expect(styleStart).toBeGreaterThan(0);
const CSS = slice('<style', '</style>', styleStart);
const cssRule = (selector) => {
    const m = CSS.match(new RegExp('\\n\\s*' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
    expect(m, selector).not.toBeNull();
    return m[1];
};

describe('剧情覆盖层 · 壳（index.html）', () => {
    test('覆盖层是场景底（.q-story-stage 纸黄渐变），不再是 bg-paper 不透明整页；全局「卡片」规则对它的首子元素仍豁免', () => {
        expect(OVERLAY).toMatch(/<div id="story-overlay" class="[^"]*\bq-story-stage\b[^"]*"/);
        expect(OVERLAY.slice(0, 200)).not.toMatch(/\bbg-paper\b/);
        // 覆盖层自身豁免卡片规则的 background（不再被 `background: transparent !important` 抹掉场景底）；首子元素（章节横匾）从卡片规则里 :not 掉
        expect(CSS).toMatch(/#story-overlay \{ border: none !important; box-shadow: none !important; border-radius: 0 !important; \}/);
        expect(CSS).not.toMatch(/#story-overlay[^\n]*\{ background: transparent/);
        expect(CSS).toMatch(/\.fixed\.inset-0 > div:first-child:not\(#story-chapter-title\) \{/);
        // 场景底：纸黄渐变（暖纸三层）+ 云纹（radial-gradient 软斑），无图片依赖
        const stage = cssRule('.q-story-stage');
        expect(stage).toMatch(/linear-gradient\(180deg, #FFFDF7 0%, #FFF3DD 42%/);
        expect(stage).toMatch(/radial-gradient\(/);
        expect(stage).not.toMatch(/url\(/);
        // 地面带在立绘 / 文本框之下（z-index -1，覆盖层 fixed+z-index 自成层叠上下文），且不吃点击
        const ground = cssRule('.q-story-stage::after');
        expect(ground).toMatch(/z-index:\s*-1/);
        expect(ground).toMatch(/pointer-events:\s*none/);
    });

    test('文本框 .q-story-box：纸白 + 墨描边 + 硬阴影；无 bg-dark-card / backdrop-blur / border-gold/30', () => {
        expect(OVERLAY).toMatch(/<div id="story-box" class="[^"]*\bq-story-box\b[^"]*"/);
        const box = cssRule('.q-story-box');
        expect(box).toMatch(/background:\s*#FFFFFF/);
        expect(box).toMatch(/border:\s*2px solid #3D2B2B/);
        expect(box).toMatch(/box-shadow:\s*0 4px 0 0 #3D2B2B/);
        expect(box).toMatch(/border-radius:\s*18px/);
        for (const bad of [/\bbg-dark-card\b/, /backdrop-blur/, /border-gold\/\d\d/, /\btext-light\b/]) {
            expect(OVERLAY, String(bad)).not.toMatch(bad);
        }
    });

    test('章节标题 .q-story-title（text-gold-ink 纸贴横匾），说话人 .q-story-speaker（纸黄名牌 + ::before FA 图标）；不再是裸 text-gold opacity-80', () => {
        expect(OVERLAY).toMatch(/<div id="story-chapter-title" class="[^"]*\bq-story-title\b[^"]*"/);
        expect(OVERLAY).toMatch(/<div id="story-speaker" class="[^"]*\bq-story-speaker\b[^"]*"><\/div>/);
        const title = cssRule('.q-story-title');
        expect(title).toMatch(/color:\s*#8A5A0B/);
        expect(title).toMatch(/background:\s*#FFFFFF/);
        expect(title).toMatch(/border:\s*2px solid #8A5A0B/);
        expect(title).toMatch(/box-shadow:\s*0 3px 0 0 #8A5A0B/);
        expect(cssRule('.q-story-speaker')).toMatch(/color:\s*#8A5A0B/);
        expect(cssRule('.q-story-speaker')).toMatch(/background:\s*#FDF1DC/);
        expect(cssRule('.q-story-speaker::before')).toMatch(/content:\s*'\\f27a'/);
        expect(OVERLAY).not.toMatch(/id="story-chapter-title" class="[^"]*(\btext-gold\b|opacity-80)/);
        // 覆盖层不再是场景图 → 章节标题的「裸 text-gold」豁免取消：index.html 全站裸 text-gold 只允许出现在 <i> 图标上
        const noIcons = HTML.replace(/<i\b[^>]*>.*?<\/i>/gs, '');
        expect([...noIcons.matchAll(/(?<![\w-])text-gold(?![\w-])/g)].map(m => m[0])).toEqual([]);
    });

    test('文本框内顺序：名牌 → 正文 → 选项（紧跟正文）→ 页码（mt-auto 钉底）；正文顶对齐（无 justify-center）', () => {
        const order = ['#story-speaker', '#story-text', '#story-choices', '#story-page-indicator'].map(id => OVERLAY.indexOf(`id="${id.slice(1)}"`));
        expect(order.every(i => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        expect(OVERLAY).toMatch(/<div id="story-box" class="(?![^"]*justify-center)[^"]*flex-col/);
        expect(OVERLAY).toMatch(/<div id="story-page-indicator" class="[^"]*\bmt-auto\b/);
    });

    test('立绘 .q-story-portrait：无框（无 rounded-2xl shadow-2xl），底部渐隐融入场景，高度占视口 ≥ 60vh；点击继续带 FA 角标', () => {
        expect(OVERLAY).toMatch(/<img id="story-speaker-image" class="[^"]*\bq-story-portrait\b[^"]*max-h-\[(5[6-9]|6\d)vh\]/);
        expect(OVERLAY).not.toMatch(/rounded-2xl shadow-2xl/);
        expect(cssRule('#story-speaker-image')).toMatch(/mask-image:\s*linear-gradient\(to bottom, black 70%, transparent 100%\)/);
        expect(cssRule('#story-speaker-image')).not.toMatch(/drop-shadow\(0 0 40px rgba\(251, 191, 36/);
        expect(OVERLAY).toMatch(/<div id="story-continue-hint" class="[^"]*\bq-story-hint\b[^"]*"[^>]*>\s*<i class="fa fa-chevron-down"><\/i>/);
    });

    test('选项按钮 CSS 词汇 .q-story-choice 存在（纸白 + 墨描边 + hover 纸黄 + 墨字）；文案容器 .q-story-choices', () => {
        expect(OVERLAY).toMatch(/<div id="story-choices" class="[^"]*\bq-story-choices\b[^"]*"/);
        const c = cssRule('.q-story-choice');
        expect(c).toMatch(/background:\s*#FFFFFF/);
        expect(c).toMatch(/border:\s*2px solid #3D2B2B/);
        expect(c).toMatch(/color:\s*#3D2B2B/);
        expect(c).toMatch(/box-shadow:\s*0 3px 0 0 #3D2B2B/);
        expect(cssRule('.q-story-choice:hover')).toMatch(/background:\s*#FDF1DC/);
    });
});

describe('剧情覆盖层 · 行为（story-engine.js）', () => {
    // 先在沙箱里执行 story-engine.js（末尾 `window.StoryEngine = StoryEngine`），再驱动它
    const mkEl = () => {
        const el = {
            _cls: new Set(), children: [], textContent: '', innerHTML: '',
            style: {}, dataset: {}, handlers: {},
            appendChild(c) { el.children.push(c); },
            addEventListener(t, f) { el.handlers[t] = f; },
            querySelectorAll() { return el.children; }
        };
        el.classList = { add(c) { el._cls.add(c); }, remove(c) { el._cls.delete(c); } };
        return el;
    };
    const run = (page) => {
        const els = {};
        for (const id of ['story-choices', 'story-overlay', 'story-chapter-title', 'story-speaker', 'story-text', 'story-page-indicator', 'story-continue-hint']) els[id] = mkEl();
        const ctx = {
            window: {}, game: { persistentState: { mainStory: {} } }, scene: { title: 'T', pages: [page] },
            document: { getElementById: id => els[id] || null, createElement: () => mkEl() },
            setInterval: () => 1, clearInterval() {}, console
        };
        vm.createContext(ctx);
        vm.runInContext(ENGINE, ctx);
        vm.runInContext(`
            (function () {
                window.__engine = new StoryEngine(game);
                window.__engine.typewriterEffect = () => {};
                window.__engine.showStoryOverlay(scene, 0);
            })()
        `, ctx);
        return { ctx, engine: ctx.window.__engine, choicesEl: els['story-choices'], btns: els['story-choices'].children };
    };

    test('renderChoices：用节点写文案 + data-index + 固定词汇 class（不拼样式串 / 不 innerHTML 剧情）；无内联 onclick', () => {
        expect(ENGINE).toContain("btn.className = 'q-story-choice';");
        expect(ENGINE).not.toMatch(/class="story-choice-btn[^"]*"/);
        expect(ENGINE).not.toMatch(/bg-white\/5|hover:bg-gold\/15|border-gold\/30/);
        expect(ENGINE).not.toMatch(/on(click|mouseover)=/);
        const { choicesEl, btns } = run({ text: 'x', speaker: '旁白', choices: [{ text: 'A 选项' }, { text: 'B 选项' }] });
        expect(choicesEl._cls.has('hidden')).toBe(false);
        expect(btns).toHaveLength(2);
        expect(btns[0].className).toBe('q-story-choice');
        expect(btns[0].textContent).toBe('A 选项');
        expect(btns[0].dataset.index).toBe('0');
        expect(btns[1].dataset.index).toBe('1');
        expect(typeof btns[0].handlers.click).toBe('function');
    });

    test('renderChoices：选项点击 stopPropagation 后走 handleChoice(page, index)；没有选项的页面清空 #story-choices 并 hidden', () => {
        const page = { text: 'x', speaker: '旁白', choices: [{ text: 'A 选项', next: 'a_page' }, { text: 'B 选项' }] };
        const { engine, btns } = run(page);
        // 回调闭包里的 this 是引擎实例：换掉它的 handleChoice 观察调用
        let stopped = 0;
        const handled = [];
        engine.handleChoice = (p, i) => handled.push([p, i]);
        btns[1].handlers.click({ stopPropagation() { stopped++; } });
        expect(stopped).toBe(1);
        expect(handled).toEqual([[page, 1]]);
        const r2 = run({ text: 'y', speaker: '旁白' });
        expect(r2.choicesEl._cls.has('hidden')).toBe(true);
        expect(r2.choicesEl.children).toHaveLength(0);
        expect(r2.choicesEl.innerHTML).toBe('');
    });

    test('game.js 点击翻页仍走 bindEvent + 事件委托（选项区不翻页）', () => {
        expect(GAME).toContain("bindEvent('#story-overlay', 'click'");
        expect(GAME).toContain("if (e.target.closest('#story-choices')) return;");
        expect(GAME).not.toMatch(/id="story-overlay"[^>]*onclick/);
    });
});
