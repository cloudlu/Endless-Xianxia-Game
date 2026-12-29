/**
 * 副本面板（#dungeon-list-container + #dungeon-complete-container）HTML ↔ JS ↔ metadata 契约
 *
 * 背景（L3 Q 版重排）：副本面板是全动态的——壳在 HTML，卡片 / 难度按钮 / 通关奖励全由 game.js 拼样式字符串。
 * 旧卡片 from-slate-800 to-slate-900 深蓝渐变 + text-ink 墨字标题（L1 翻转后深底上直接消失），
 * 难度按钮 from-green-600 / from-yellow-600 / from-red-600 + text-white，扫荡紫渐变；
 * 3 列网格放 4 张卡 → 第 4 张落单且溢出 130px；
 * JS 自己维护 iconMap / colorMap，而 metadata 每个副本已经有 icon 字段（第四份重复）。
 * 重排后：壳纸贴 + .q-close；卡片 .q-dungeon-card 纸贴 + 语义色圆盘（按 dungeon.type）；
 * 难度 .q-diff-{easy,medium,hard}，锁定 / 次数用完只加 .q-diff-locked（不再 opacity-50 + disabled 两种写法）；
 * 扫荡 .q-sweep；通关界面 .q-card-pop + 奖励 .q-tag-* + .q-btn-primary。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { loadGameSrc } from '../utils/loadGameSrc.js';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接

const START = HTML.indexOf('<div id="dungeon-list-container"');
const END = HTML.indexOf('<!-- 商店弹窗');
const PANEL = HTML.slice(START, END);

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

describe('副本面板 · HTML ↔ JS id 契约', () => {
    test('面板边界存在', () => {
        expect(START).toBeGreaterThan(0);
        expect(END).toBeGreaterThan(START);
    });

    test('外壳 id 都在且唯一：dungeon-list-container / close-dungeon-list / dungeon-cards / dungeon-complete-container / dungeon-reward / close-dungeon-complete', () => {
        for (const id of ['dungeon-list-container', 'close-dungeon-list', 'dungeon-cards', 'dungeon-complete-container', 'dungeon-reward', 'close-dungeon-complete']) {
            expect((PANEL.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
        }
        // 关闭不再走 inline onclick
        expect(PANEL).not.toMatch(/onclick="/);
    });

    test('关闭按钮由 game.js 绑定（不再 inline onclick 字符串）', () => {
        expect(GAME).toContain("bindEvent('#close-dungeon-list', 'click'");
        expect(GAME).toContain("bindEvent('#close-dungeon-complete', 'click'");
        // 2026-12-29 game 拆分：hideDungeonList 在 game-ui-modal.js（挂载形态）
        const hide = method(GAME, 'P.hideDungeonList = function (');
        expect(hide).toContain("getElementById('dungeon-list-container')");
        expect(hide).toContain("classList.add('hidden')");
    });

    test('列表网格 2 列（4 张卡 2×2，不再 3 列落单）', () => {
        expect(PANEL).toMatch(/id="dungeon-cards" class="[^"]*grid-cols-1[^"]*md:grid-cols-2/);
        expect(PANEL).not.toMatch(/id="dungeon-cards"[^>]*md:grid-cols-3/);
    });
});

describe('副本面板 · 卡片 / 难度按钮不再拼样式字符串', () => {
    test('createDungeonCard：.q-dungeon-card + 图标圆盘按 dungeon.type 语义（q-dungeon-icon-${...}），圆盘用封面图（_dungeonCoverUrl 一处），metadata 的 dungeon.icon 只做 onerror 兜底', () => {
        const body = method(GAME, 'createDungeonCard(');
        expect(body).toContain('q-dungeon-card');
        expect(body).toMatch(/q-dungeon-icon-\$\{/);
        expect(body).toContain('q-dungeon-icon-img');
        expect(body).toContain('this._dungeonCoverUrl(');
        expect(body).toContain('dungeon.icon');
        // 不再自己维护 iconMap / colorMap
        expect(body).not.toMatch(/iconMap|colorMap/);
        expect(body).not.toMatch(/text-(blue|green|orange|purple)-\d00/);
        expect(body).not.toMatch(/from-slate-\d00/);
        expect(body).toMatch(/dungeon\.name/);
        expect(body).toMatch(/dungeon\.description/);
    });

    test('createDifficultyButtons：.q-diff + .q-diff-${diff}，锁定 / 次数用完加 .q-diff-locked，没有渐变 / text-white / opacity-50', () => {
        const body = method(GAME, 'createDifficultyButtons(');
        expect(body).toMatch(/q-diff q-diff-\$\{diff\}/);
        expect(body).toContain('q-diff-locked');
        // 锁定 / 次数用完 → 一个 class，不再 opacity-50 cursor-not-allowed 内联写法
        expect(body).not.toMatch(/opacity-50/);
        expect(body).not.toMatch(/cursor-not-allowed/);
        expect(body).not.toMatch(/hover:scale-105/);
        expect(body).not.toMatch(/from-(green|yellow|red|purple)-\d00/);
        expect(body).not.toMatch(/text-white/);
        expect(body).not.toMatch(/difficultyColors/);
        // data 属性保留（document 级委托靠它）
        expect(body).toMatch(/data-dungeon="\$\{dungeonId\}"/);
        expect(body).toMatch(/data-difficulty="\$\{diff\}"/);
        expect(body).toContain('Lv.${config.level_req}');
        // 次数显示保留
        expect(body).toMatch(/currentAttempts\}\/\$\{maxAttempts\}/);
    });

    test('扫荡按钮 .q-sweep，仍是委托（.sweep-btn 钩子保留）', () => {
        const body = method(GAME, 'createDifficultyButtons(');
        expect(body).toMatch(/class="sweep-btn q-sweep/);
        expect(body).not.toMatch(/from-purple-\d00/);
        expect(GAME).toMatch(/e\.target\.closest\('\.sweep-btn'\)/);
        expect(GAME).toMatch(/e\.target\.closest\('\.dungeon-btn'\)/);
    });

    test('难度按钮同样保留 .dungeon-btn 钩子', () => {
        const body = method(GAME, 'createDifficultyButtons(');
        expect(body).toMatch(/class="dungeon-btn q-diff /);
    });

    test('点击挑战后关闭列表（进入战斗；旧版列表留在通关界面后面）', () => {
        const i = GAME.indexOf("e.target.closest('.dungeon-btn')");
        const body = GAME.slice(i, i + 500);
        expect(body).toMatch(/hideDungeonList\(\)/);
        expect(GAME).toContain('P.hideDungeonList = function (');   // 2026-12-29 拆分：挂载形态
    });
});

describe('副本面板 · 通关界面', () => {
    test('showDungeonComplete：标题 text-gold-ink，奖励行 .q-tag-*，无 text-yellow-400 / text-blue-400 等浅色字', () => {
        const body = method(GAME, 'showDungeonComplete(');
        expect(body).toMatch(/text-gold-ink/);
        expect(body).not.toMatch(/text-(yellow|blue|green|orange|purple)-400/);
        expect(body).toMatch(/q-tag q-tag-(blue|green|orange|purple)/);
    });

    test('通关外壳 .q-card-pop + 返回按钮 .q-btn-primary（不再蓝渐变 + text-white）', () => {
        expect(PANEL).toMatch(/id="dungeon-complete-container"[^>]*>\s*<div class="q-card q-card-pop/);
        expect(PANEL).toMatch(/id="close-dungeon-complete" class="[^"]*q-btn-primary/);
        expect(PANEL).not.toMatch(/from-blue-600/);
        expect(PANEL).not.toMatch(/text-yellow-400/);
    });
});

describe('副本面板 · Q 版外壳', () => {
    test('列表壳纸贴 + .q-close + 说明 .q-inset；无 bg-dark-card / text-light/NN / border-blue-500/NN / bg-blue-900/NN / backdrop-blur', () => {
        expect(PANEL).toMatch(/id="dungeon-list-container"[^>]*>\s*<div class="[^"]*\bbg-paper\b/);
        expect(PANEL).toMatch(/id="close-dungeon-list" class="q-close"/);
        expect(PANEL).toMatch(/q-inset/);
        for (const bad of [/\bbg-dark-card\b/, /\btext-light\/\d\d\b/, /border-blue-500\/\d\d/, /bg-blue-900\/\d\d/, /backdrop-blur/, /\btext-blue-300\b/]) {
            expect(PANEL.match(bad), String(bad)).toBeNull();
        }
    });

    test('CSS：.q-dungeon-card / .q-dungeon-icon(+4 语义色) / .q-diff(+3 难度色 + locked) / .q-sweep(+locked) / .q-diff-lv', () => {
        for (const sel of ['.q-dungeon-card', '.q-dungeon-icon', '.q-dungeon-icon-spirit_stones', '.q-dungeon-icon-herbs', '.q-dungeon-icon-iron', '.q-dungeon-icon-exp',
            '.q-diff', '.q-diff-easy', '.q-diff-medium', '.q-diff-hard', '.q-diff-locked', '.q-diff-lv', '.q-sweep', '.q-sweep-locked']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{'));
        }
    });

    test('FA 图标：metadata 里的副本 icon 必须在本地 FA Free 里存在', () => {
        const META = norm(readFileSync(new URL('../../game-metadata.js', import.meta.url), 'utf8'));
        const i = META.indexOf('resourceDungeons: {');
        const block = META.slice(i, i + 4000);
        const icons = [...block.matchAll(/icon:\s*'(fa-[\w-]+)'/g)].map(m => m[1]);
        expect(icons.length).toBeGreaterThanOrEqual(4);
        const FA = readFileSync(new URL('../../lib/font-awesome/css/all.min.css', import.meta.url), 'utf8');
        for (const icon of icons) {
            expect(FA, icon).toMatch(new RegExp(`\\.${icon}(?![\\w-])`));
        }
    });
});
