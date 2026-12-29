/**
 * 装备替换 / 潜力装备确认弹窗（JS 动态拼壳）HTML ↔ equipmentPrompts.js 契约
 *
 * 背景（L3 Q 版重排 ⑪）：game.js::showEquipReplacePrompt / showEquipUpgradePrompt 两个方法 ~90% 重复，
 * 各自拼一个深色壳：bg-dark-card + border-gold/40 + text-gold 标题 + text-red-400 / text-green-400 /
 * text-yellow-400 浅字 + 裸 text-gold「⚔ 战力」+ 渐变按钮 from-gold-dark to-gold text-black。
 * 这是全站最后两处裸 text-gold 做文字色的地方。
 * 重排后：壳 .q-card-pop + 标题 text-gold-ink + 两张 .q-inset 对比卡（当前 / 新）+ 语义 .q-tag 标签 +
 * .q-btn（放入背包）/ .q-btn-gold（替换）；两个弹窗共用一个 _open()，只差标题 / 图标 / 提示语。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGameSrc } from '../utils/loadGameSrc.js';

const norm = s => s.replace(/\r\n/g, '\n');
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接
const PROMPTS = norm(readFileSync(new URL('../../equipmentPrompts.js', import.meta.url), 'utf8'));
const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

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
const LIGHT = /\btext-(yellow|purple|green|blue|orange|red|indigo|pink|cyan)-[234]00\b/;
/** 品质色 class（equipment.getEquipmentColor 的 text 档：white=ink-soft，其余 -400）——数据驱动，允许 */
const RARITY_TEXT = /\btext-(blue|purple|yellow|pink)-400\b/;

describe('装备替换 / 潜力装备确认弹窗 · equipmentPrompts.js', () => {
    test('文件存在、≤250 行、UMD 导出；game.js 两个入口委托、不再拼壳', () => {
        expect(PROMPTS).toMatch(/\n\s*class EquipmentPrompts \{/);
        expect(PROMPTS).toContain('window.EquipmentPrompts = EquipmentPrompts');
        expect(PROMPTS).toContain('module.exports = EquipmentPrompts');
        expect(PROMPTS.split('\n').length).toBeLessThanOrEqual(250);
        expect(GAME).toContain('this.equipmentPrompts = EquipmentPromptsClass ? new EquipmentPromptsClass(this) : null');
        for (const sig of ['showEquipReplacePrompt(', 'showEquipUpgradePrompt(']) {
            const body = method(GAME, sig);
            expect(body.length, sig).toBeLessThan(600);              // 只剩委托
            expect(body).toContain('this.equipmentPrompts');
            expect(body).not.toContain('overlay.innerHTML');
            expect(body).not.toContain('createElement');
        }
        // index.html 在 game.js 之前加载
        const iP = HTML.indexOf('equipmentPrompts.js');
        expect(iP).toBeGreaterThan(0);
        expect(iP).toBeLessThan(HTML.indexOf('src="game.js"'));
    });

    test('壳纸贴 .q-card-pop；标题 text-gold-ink；无 bg-dark-card / 裸 text-gold 做文字色 / -400 浅字 / 渐变按钮 / text-black', () => {
        const shell = method(PROMPTS, '_open(');
        expect(shell).toContain('q-card-pop');
        expect(method(PROMPTS, '_card(')).toContain('q-inset');
        expect(shell).toContain('q-btn-gold');
        expect(PROMPTS).not.toMatch(/\bbg-dark-card\b/);
        expect(PROMPTS).not.toMatch(/\btext-black\b/);
        expect(PROMPTS).not.toMatch(/from-gold-dark|bg-gradient/);
        // 裸 text-gold（非 -ink / -dark）：图标 <i> 允许，文字一个都不许有（标题用 gold-ink）
        const noIcons = PROMPTS.replace(/<i\b[^>]*>.*?<\/i>/gs, '');
        expect(noIcons).not.toMatch(/\btext-gold(?![\w-])/);
        expect(PROMPTS).toMatch(/<i class="fa \$\{cfg\.icon\} text-gold"><\/i>/);   // 图标用 DEFAULT 金
        // -400 浅字只允许来自品质色变量（${curColor} / ${newColor}），不许硬编码
        const hard = [...PROMPTS.matchAll(/\btext-(yellow|purple|green|blue|orange|red|pink|cyan)-[234]00\b/g)].map(m => m[0]);
        expect(hard).toEqual([]);
        expect(PROMPTS).not.toMatch(/\btext-(red|green)-400\b/);
    });

    test('对比卡：当前 / 新装备各一张 .q-inset + 语义标签 .q-tag-ink / .q-tag-green；装备名用品质色 class 变量；战力行 text-gold-ink + FA 图标（非 ⚔ emoji）', () => {
        const card = method(PROMPTS, '_card(');
        expect(card).toContain('${colorClass}');
        expect(card).toContain('text-gold-ink');
        expect(card).toContain('fa-bolt');
        expect(card).not.toContain('⚔');
        const body = method(PROMPTS, 'openReplace(');
        expect(body).toContain("this._card('当前装备'");
        expect(body).toContain("this._card('新装备'");
        expect(body).toContain('q-tag-ink');
        expect(body).toContain('q-tag-green');
        // 无当前装备 → 占位「无装备」卡（不崩）
        expect(body).toContain('无装备');
    });

    test('两个弹窗：替换 = fa-exchange-alt + .q-msg-ok 提示「战力更高」；潜力 = fa-arrow-up + .q-msg-warn 提示「基础属性」', () => {
        const rep = method(PROMPTS, 'openReplace(');
        const upg = method(PROMPTS, 'openUpgrade(');
        expect(rep).toContain('fa-exchange-alt');
        expect(rep).toContain('战力更高');
        expect(rep).toContain('q-msg-ok');
        expect(upg).toContain('fa-arrow-up');
        expect(upg).toContain('q-msg-warn');
        expect(upg).toContain('基础属性');
        // 按钮文案：替换场景「替换装备 / 装备」，潜力场景「替换装备」；取消都是「放入背包」
        expect(method(PROMPTS, '_open(')).toContain('放入背包');
        expect(rep).toContain("'替换装备'");
        expect(rep).toContain("'装备'");
        expect(upg).toContain("'替换装备'");
        expect(HTML).toMatch(/\n\s*\.q-msg-warn\s*\{/);
    });

    test('行为不变：取消 → 新装备进背包 + 战斗日志 + updateUI；确认 → 走 EquipmentSystem.equip（旧装回包 / 从背包移除 / 刷新都在它里面）；点遮罩 = 放入背包', () => {
        const open = method(PROMPTS, '_open(');
        expect(open).toContain("overlay.addEventListener('click'");
        expect(open).toContain('e.target === overlay');          // 遮罩
        expect(open).toContain('inventory.push(newItem)');        // 取消
        // 确认：2026-12-21 起不再手写「旧装回包 → 置 null → splice → equipItem」，统一入口 equip(item, { fromInventory })
        expect(open).toContain('equipmentSystem.equip(newItem, { fromInventory: !!cfg.removeFromInventory })');
        expect(open).not.toContain('inventory.push(currentItem)'); // 旧装备回包由 equip 负责
        expect(open).not.toMatch(/equipment\[[^\]]+\]\s*=\s*null/); // 不再先置 null
        expect(open).toContain('updateUI()');
        expect(open).toContain('[data-action]');
        expect(PROMPTS).not.toMatch(/\.onclick = /);
    });
});

describe('全站裸 text-gold 做文字色清零（图标 <i> 允许）', () => {
    test('game.js / mainQuest.js / collectionPanel.js / petSystem.js / dungeon.js：模板里没有 text-gold 文字（VIP 加成 tooltip 行改 gold-ink）', () => {
        for (const [name, src] of [['game.js', GAME], ['collectionPanel.js', norm(readFileSync(new URL('../../collectionPanel.js', import.meta.url), 'utf8'))], ['dungeon.js', norm(readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8'))]]) {
            // 去掉 <i …>…</i> 后再扫
            const noIcons = src.replace(/<i\b[^>]*>.*?<\/i>/gs, '');
            const hits = [...noIcons.matchAll(/\btext-gold(?![\w-])/g)].map(m => m[0]);
            expect(hits, name).toEqual([]);
        }
    });

    test('index.html：裸 text-gold 只出现在 <i> 图标上（剧情说话人改 gold-ink；章节标题 L3 ⑬ 改 .q-story-title，不再豁免）', () => {
        const noIcons = HTML.replace(/<i\b[^>]*>.*?<\/i>/gs, '');
        const hits = [...noIcons.matchAll(/\btext-gold(?![\w-])/g)].map(m => m[0]);
        expect(hits).toEqual([]);
        expect(HTML).not.toMatch(/id="story-speaker" class="[^"]*\btext-gold\b/);
    });

    test('属性明细 tooltip（bindCustomTooltip / getStatTooltip）：壳 .q-tip.q-tip-fixed；数值行 accent-ink / spirit-ink / gold-ink（裸 DEFAULT 做文字色清零）', () => {
        const bind = method(GAME, 'bindCustomTooltip(');
        expect(bind).toContain("'q-tip q-tip-fixed'");
        expect(bind).not.toMatch(/bg-dark\/95/);
        const tip = method(GAME, 'getStatTooltip(');
        expect(tip).toContain('text-accent-ink');
        expect(tip).toContain('text-spirit-ink');
        expect(tip).toContain('text-gold-ink');
        expect(tip).not.toMatch(/\btext-(accent|spirit|gold)(?![\w-])/);
        expect(HTML).toMatch(/\n\s*\.q-tip-fixed\s*\{/);
    });
});
