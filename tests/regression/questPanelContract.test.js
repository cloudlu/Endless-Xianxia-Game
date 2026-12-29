/**
 * 任务面板（#main-quest-modal：当前 / 剧情回顾 / 外传 / 人物关系 / 每日任务）HTML ↔ JS 契约
 *
 * 背景（L3 Q 版重排）：任务面板外壳是旧「深底金标题 + 关闭按钮 text-light/60」，5 个 tab 的选中态由两套 JS 各自写样式：
 *   - game.js switchQuestTab：add/remove 'text-gold','border-b-2','border-gold','font-medium' / 'text-ink-faint'
 *   - dailyQuest.js showDailyQuestPanel：另一套（'text-spiritStones','border-spiritStones'——spiritStones 是资源名不是颜色 token，
 *     这些 class 静默无效），而且只处理 3 个 tab，漏了 side / affinity
 * 内容区 JS（mainQuest / dailyQuest / affinitySystem）里有大量无效 class（bg-/text-spiritStones）、
 * 纸底上看不见的 border-white/10、bg-white/20，以及紫粉渐变按钮。
 * 重排后：tab 选中态只切 `.active`；内容区用 .q-* 词汇（q-card / q-inset / q-tag / q-btn / q-progress）；JS 不再拼样式字符串。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { loadGameSrc } from '../utils/loadGameSrc.js';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接
const MQ = norm(readFileSync(new URL('../../mainQuest.js', import.meta.url), 'utf8'));
const DQ = norm(readFileSync(new URL('../../dailyQuest.js', import.meta.url), 'utf8'));
const AFF = norm(readFileSync(new URL('../../affinitySystem.js', import.meta.url), 'utf8'));

const PANEL_START = HTML.indexOf('<div id="main-quest-modal"');
const PANEL_END = HTML.indexOf('<!-- ========== 剧情覆盖层');
const PANEL = HTML.slice(PANEL_START, PANEL_END);

/** 从 JS 源里切出一个方法（4 空格缩进签名 → '\n    }\n'） */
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

describe('任务面板 · HTML ↔ JS id 契约', () => {
    test('面板边界存在', () => {
        expect(PANEL_START).toBeGreaterThan(0);
        expect(PANEL_END).toBeGreaterThan(PANEL_START);
    });

    test('五个 tab + 内容区 + 关闭按钮 id 都在且唯一', () => {
        const ids = ['main-quest-modal', 'close-quest-modal',
            'quest-tab-current-btn', 'quest-tab-story-btn', 'quest-tab-side-btn', 'quest-tab-affinity-btn', 'quest-tab-daily-btn',
            'quest-tab-current-content', 'quest-tab-story-content', 'quest-tab-side-content', 'quest-tab-affinity-content', 'quest-tab-daily-content'];
        const missing = ids.filter(id => !PANEL.includes(`id="${id}"`));
        expect(missing, 'HTML 已删但 JS 仍需要').toEqual([]);
        for (const id of ids) {
            expect((PANEL.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
        }
        // game.js（tab 切换）查全部 id；三个渲染源各查自己的内容区 id
        for (const id of ids.slice(2)) expect(GAME, id).toContain(id);
        expect(MQ).toContain('quest-tab-current-content');
        expect(MQ).toContain('quest-tab-story-content');
        expect(MQ).toContain('quest-tab-side-content');
        expect(DQ).toContain('quest-tab-daily-content');
        expect(DQ).toContain('main-quest-modal');
        expect(AFF).toContain('quest-tab-affinity-content');
    });

    test('初始态：只有当前任务 tab 带 active，其余四个内容区 hidden', () => {
        const btns = [...PANEL.matchAll(/<button id="quest-tab-(\w+)-btn"([^>]*)>/g)];
        expect(btns.map(m => m[1])).toEqual(['current', 'story', 'side', 'affinity', 'daily']);
        expect(btns[0][2]).toMatch(/\bactive\b/);
        for (const b of btns.slice(1)) expect(b[2]).not.toMatch(/\bactive\b/);
        expect(PANEL).toMatch(/id="quest-tab-current-content">/);
        for (const t of ['story', 'side', 'affinity', 'daily']) {
            expect(PANEL).toMatch(new RegExp(`id="quest-tab-${t}-content" class="hidden"`));
        }
    });
});

describe('任务面板 · tab 选中态只切 active（统一走 game.switchQuestTab）', () => {
    test('switchQuestTab 提升为 CultivationGame 方法，只 toggle active / hidden / q-tab-new（外传「新」角标，2026-12-27）', () => {
        const body = method(GAME, 'switchQuestTab(activeId) {');
        // 只看 classList 调用的第一个参数（toggle 的第二个是布尔表达式）
        const touched = [...body.matchAll(/classList\.(?:add|remove|toggle)\(\s*['"]([\w-]+)['"]/g)].map(m => m[1]);
        expect(touched.filter(c => c === 'active').length).toBeGreaterThanOrEqual(1);
        expect(touched.filter(c => c === 'hidden').length).toBeGreaterThanOrEqual(1);
        const allowed = ['active', 'hidden', 'q-tab-new'];
        expect(touched.filter(c => !allowed.includes(c)), '还写了样式 class').toEqual([]);
        // 外传角标判定源：hasClaimableSideStory（外传触达 2026-12-27）
        expect(body).toContain('hasClaimableSideStory');
        // 五个 tab 的 onShow 都保留
        for (const s of ['updateMainQuestUI', 'showStoryReview', 'showSideStories', 'renderAffinityPanel', 'updateDailyQuestUI']) {
            expect(body, s).toContain(s);
        }
    });

    test('bindEvents 里不再有局部 switchQuestTab 闭包，五个按钮都调 this.switchQuestTab', () => {
        expect(GAME).not.toContain('const switchQuestTab =');
        expect((GAME.match(/this\.switchQuestTab\('\w+'\)/g) || []).length).toBe(5);
        expect(GAME).toContain("bindEvent('#quest-tab-daily-btn', 'click', () => this.switchQuestTab('daily'))");
    });

    test('dailyQuest.showDailyQuestPanel 只负责开弹窗 + 调 game.switchQuestTab(\'daily\')，不再自己 toggle 样式 class', () => {
        const body = method(DQ, 'showDailyQuestPanel() {');
        expect(body).toContain("this.game.switchQuestTab('daily')");
        const touched = [...body.matchAll(/classList\.(?:add|remove|toggle)\(([^)]*)\)/g)].flatMap(m => m[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')));
        expect(touched.filter(c => c !== 'active' && c !== 'hidden'), '还写了样式 class').toEqual([]);
        expect(DQ).not.toContain('text-spiritStones');
    });

    test('HTML 五个 tab 都是 .q-tab', () => {
        expect(((PANEL.match(/<button id="quest-tab-\w+-btn" class="[^"]*\bq-tab\b/g)) || []).length).toBe(5);
    });
});

describe('任务面板 · Q 版外壳', () => {
    test('关闭按钮 .q-close；标题墨字；无 text-light/NN、裸 text-gold 做文字色', () => {
        expect(PANEL).toMatch(/id="close-quest-modal" class="q-close"/);
        const bareColor = /(?<![\w-])text-(gold|accent|spirit)(?![\w-])/;
        const offenders = [...PANEL.matchAll(/<(\w+)([^>]*)>/g)]
            .filter(m => bareColor.test(m[2]) && m[1] !== 'i')
            .map(m => m[0].slice(0, 80));
        expect(offenders, '文字节点用了裸 gold/accent/spirit').toEqual([]);
        expect(PANEL).not.toMatch(/\btext-light\/[0-6]\d\b/);
        expect(PANEL).not.toMatch(/\bbg-dark-card\b/);
    });
});

describe('任务面板 · 内容区 JS 不拼样式字符串，用 .q-* 词汇', () => {
    test('CSS 定义了内容区用到的 Q 版词汇', () => {
        for (const sel of ['.q-progress', '.q-progress > div', '.q-tag-red', '.q-tag-yellow', '.q-tag-purple', '.q-tag-green', '.q-tag-orange', '.q-tag-ink']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{'));
        }
    });

    test('无效 class（spiritStones 不是颜色 token）全部清除', () => {
        for (const [name, src] of [['game.js', GAME], ['mainQuest.js', MQ], ['dailyQuest.js', DQ], ['affinitySystem.js', AFF]]) {
            const bad = src.match(/\b(?:bg|text|border|from|to)-spiritStones[\w/-]*/g) || [];
            expect(bad, name).toEqual([]);
        }
    });

    test('纸底上不可见的 border-white/NN、bg-white/20 进度槽 → 去掉或换成 .q-progress', () => {
        for (const [name, src] of [['mainQuest.js', MQ], ['dailyQuest.js', DQ], ['affinitySystem.js', AFF]]) {
            expect(src, name).not.toMatch(/\bborder-white\/\d+\b/);
            expect(src, name).not.toMatch(/\bbg-white\/(10|20|30)\b/);
            expect(src, name).not.toMatch(/\btext-white\b/);
        }
    });

    test('进度条：槽 .q-progress（青底 .q-progress-fill / 绿底 .q-progress-done / 橙底 .q-progress-streak），不再 JS 拼 bg-*/h-1.5', () => {
        const ui = method(MQ, 'updateMainQuestUI() {');
        expect(ui).toMatch(/class="q-progress mt-1"/);
        expect(ui).toContain('class="q-progress-fill"');
        expect(ui).toMatch(/\bq-check-done\b/);
        expect(ui).not.toMatch(/style="width:/);
        // 用 CSS 变量传进度，不再写内联 width
        expect(ui).toMatch(/style="--w:\s*\$\{/);
        const dqu = method(DQ, 'updateDailyQuestUI() {');
        expect(dqu).toMatch(/isComplete \? 'q-progress-done' : 'q-progress-fill'/);
        expect(dqu).toContain('class="q-progress-streak"');
        expect(dqu).not.toMatch(/style="width:/);
    });

    test('奖励标签 → .q-tag-*（不再 JS 拼 bg-blue-500/20 text-blue-300）', () => {
        const ui = method(MQ, 'updateMainQuestUI() {');
        expect(ui).toContain('q-tag q-tag-blue');
        expect(ui).toContain('q-tag q-tag-yellow');
        expect(ui).toContain('q-tag q-tag-purple');
        expect(ui).not.toMatch(/bg-(blue|yellow|purple|red|green)-\d+\/\d+/);
        const dqu = method(DQ, 'updateDailyQuestUI() {');
        expect(dqu).toContain('q-tag q-tag-ink');
        expect(dqu).not.toMatch(/bg-(blue|yellow|purple|red|green|orange|indigo)-\d+\/\d+/);
    });

    test('按钮 → .q-btn / .q-btn-primary / .q-btn-gold / .q-btn-sm（不再 JS 写 bg-purple-600、text-white、渐变）', () => {
        for (const [name, src] of [['mainQuest.js', MQ], ['dailyQuest.js', DQ]]) {
            expect(src, name).not.toMatch(/bg-gradient-to-r/);
            expect(src, name).not.toMatch(/\bfrom-purple\b/);
            expect(src, name).not.toMatch(/bg-purple-\d+/);
            expect(src, name).not.toMatch(/\btext-white\b/);
        }
        // 旧「领取」按钮是 bg-green-500 hover:bg-green-600 底
        expect(DQ).not.toMatch(/bg-green-\d+ hover:/);
        const dqu = method(DQ, 'updateDailyQuestUI() {');
        // 领取按钮：可领 = 金底主按钮；速通 = 小按钮
        expect(dqu).toMatch(/q-btn-gold/);
        expect(dqu).toContain('q-btn-sm');
        // 领取按钮的三态用 class 表达，不拼 bg-*
        expect(dqu).toMatch(/class="\$\{btnClass\}"/);
    });

    test('目标勾选圆点 / 任务卡 / 说明框 → .q-check / .q-card / .q-inset', () => {
        const ui = method(MQ, 'updateMainQuestUI() {');
        expect(ui).toContain('q-check');
        expect(ui).toContain('q-check-done');
        expect(ui).toContain('q-card');
        const dqu = method(DQ, 'updateDailyQuestUI() {');
        expect(dqu).toContain('q-card');
        expect(dqu).toContain('q-inset');
        expect(dqu).not.toMatch(/from-indigo-900|to-purple-900|border-indigo-500/);
    });

    test('剧情回顾 / 外传 列表用 .q-list-row；人物关系用 .q-card + .q-progress', () => {
        const story = method(MQ, 'showStoryReview() {');
        expect(story).toContain('q-list-row');
        expect(story).not.toMatch(/class="[^"]*text-spiritStones/);
        const side = method(MQ, 'showSideStories() {');
        expect(side).toContain('q-list-row');
        expect(side).toContain('q-list-row-locked');
        const aff = method(AFF, 'renderAffinityPanel() {');
        expect(aff).toContain('q-card');
        expect(aff).toContain('class="q-progress"');
        expect(aff).not.toMatch(/bg-gradient-to-r/);
        // 好感度等级色从 text-red-400 等裸 Tailwind 改为 .q-aff-*（CSS 语义色）
        expect(AFF).not.toMatch(/color:\s*'text-/);
        expect(AFF).toMatch(/color:\s*'q-aff-/);
        for (const n of [1, 2, 3, 4, 5]) expect(HTML).toMatch(new RegExp(`\\n\\s*\\.q-aff-${n}\\s*\\{`));
    });
});

describe('任务面板 · 附属弹窗（奖励 / 速通确认）', () => {
    test('daily-reward-popup / instant-complete-modal 改纸贴（无深色渐变底、无 text-*-300 浅字）', () => {
        const s = HTML.indexOf('<div id="daily-reward-popup"');
        const e = HTML.indexOf('<!-- ========== 任务完成弹窗');
        const popups = HTML.slice(s, e);
        expect(s).toBeGreaterThan(0);
        expect(e).toBeGreaterThan(s);
        expect(popups).not.toMatch(/from-(green|emerald|purple|pink)-900/);
        expect(popups).not.toMatch(/\btext-(purple|green)-300\b/);
        expect(popups).toMatch(/id="daily-reward-popup"[^>]*>\s*<div class="q-card/);
        expect(popups).toMatch(/id="instant-complete-modal"[^>]*>\s*<div class="q-card/);
        expect(popups).toMatch(/id="instant-complete-confirm-btn" class="q-btn q-btn-primary/);
        expect(popups).toMatch(/id="instant-complete-cancel-btn" class="q-btn[ "]/);
        // 奖励行 JS 也用 .q-tag
        const popup = method(DQ, 'showDailyRewardPopup(');
        expect(popup).toContain('q-tag');
        expect(popup).not.toMatch(/text-(blue|yellow|green|orange)-300/);
    });

    test('quest-complete-popup / breakthrough-notification 也改纸贴（旧深色渐变底 + 墨字不可读）', () => {
        const s = HTML.indexOf('<div id="quest-complete-popup"');
        const e = HTML.indexOf('<!-- ==================== VIP充值弹窗');
        const popups = HTML.slice(s, e);
        expect(s).toBeGreaterThan(0);
        expect(popups).not.toMatch(/from-(amber|orange|purple|indigo)-900/);
        expect(popups).toMatch(/id="quest-complete-popup"[^>]*>\s*<div class="q-card q-card-pop/);
        expect(popups).toMatch(/id="breakthrough-notification"[^>]*>\s*<div class="q-card q-card-pop/);
        expect(popups).not.toMatch(/\btext-gold\b(?![\w-])(?![^>]*>)/);   // 标题用 gold-ink
        expect(popups).toContain('text-gold-ink');
        const qp = method(MQ, 'showQuestCompletePopup(');
        expect(qp).toContain('q-tag');
        expect(qp).not.toMatch(/text-(blue|yellow|green|purple)-300/);
    });
});
