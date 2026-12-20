/**
 * 角色面板（#character-modal）HTML ↔ JS 契约
 *
 * 背景（L3 Q 版重排）：index.html 里角色面板整块重写（三列 → 左右两列、属性卡 / 装备槽 / 精炼区全部换皮）。
 * game.js::updateCharacterModal / equipment.js::updateRefineInfoModal / updateCharacterEquipmentDisplayModal
 * 全部按 id 定位节点，HTML 删一个 id 页面就静默少一块数据。这里锁住：
 *   1. JS 查找的每个 *-modal id 都在 #character-modal 里（且唯一）
 *   2. 装备槽 8 个 data-slot 与 equipment.getAllSlotTypes 一致
 *   3. Q 版词汇：面板外壳用共享 q-* 类；没有旧 3D 时代的深底 / 白雾渐变残留
 *   4. 金色文字必须用 gold-ink（#F6B73C 在纸底上只有 1.8:1）
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const GAME = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
const EQUIP = readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8');

const PANEL_START = HTML.indexOf('<div id="character-modal"');
const PANEL_END = HTML.indexOf('<!-- 资源采集弹窗 -->');
const PANEL = HTML.slice(PANEL_START, PANEL_END);

/** JS 里 getElementById('xxx-modal') 的全部 id（game.js + equipment.js） */
function idsLookedUp(src) {
    const out = new Set();
    for (const m of src.matchAll(/getElementById\(['"]([\w-]+-modal)['"]\)/g)) out.add(m[1]);
    for (const m of src.matchAll(/getElementById\(`character-\$\{slot\}-modal`\)/g)) out.add('character-{slot}-modal');
    return out;
}

describe('角色面板 · HTML ↔ JS id 契约', () => {
    test('面板边界存在', () => {
        expect(PANEL_START).toBeGreaterThan(0);
        expect(PANEL_END).toBeGreaterThan(PANEL_START);
        expect(PANEL.length).toBeGreaterThan(5000);
    });

    test('JS 查找的 *-modal id 都在面板里且唯一（删了页面就静默少一块）', () => {
        const wanted = idsLookedUp(GAME + '\n' + EQUIP);
        // 不属于角色面板的 id（其它弹窗 / 已知的死引用）。
        // 死引用：max-hp-attr-modal（game.js:3423 查找，新旧 HTML 都没有）、refine-info-modal（equipment.js:651 赋值后从未使用）
        const others = new Set([
            'auto-battle-modal', 'delete-account-modal', 'skill-tree-modal', 'shop-modal', 'recharge-modal', 'vip-shop-modal',
            'settings-modal', 'close-settings-modal',
            'collection-modal', 'pet-management-modal', 'selection-modal', 'close-selection-modal', 'alert-modal', 'close-alert-modal', 'cancel-alert-modal',
            'equipment-obtain-modal', 'password-modal', 'disassemble-modal', 'inventory-modal', 'refresh-confirm-modal',
            'instant-complete-modal', 'main-quest-modal', 'temp-map-modal', 'battle-modal', 'collect-resources-modal',
            'max-hp-attr-modal', 'refine-info-modal',
        ]);
        const missing = [], dup = [];
        for (const id of wanted) {
            if (others.has(id) || id === 'character-{slot}-modal' || id === 'character-modal') continue;
            const n = (PANEL.match(new RegExp(`id="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g')) || []).length;
            if (n === 0) missing.push(id);
            else if (n > 1) dup.push(id);
        }
        expect(missing, 'JS 仍查找但 HTML 已删').toEqual([]);
        expect(dup, 'HTML 里重复 id').toEqual([]);
        expect(wanted.size).toBeGreaterThan(25);
        // 面板里实际覆盖的 id 数（防止白名单把真缺口也吞了）
        const covered = [...wanted].filter(id => !others.has(id) && PANEL.includes(`id="${id}"`));
        expect(covered.length).toBeGreaterThanOrEqual(25);
    });

    test('装备槽：8 个 .equipment-slot-modal[data-slot]，每个都有 character-<slot>-modal 图片 + 占位 <i class="fa">', () => {
        const slots = [...PANEL.matchAll(/class="equipment-slot-modal q-slot" data-slot="(\w+)"/g)].map(m => m[1]);
        expect(slots).toEqual(['helmet', 'weapon', 'armor', 'spiritTreasure', 'pants', 'boots', 'magicArtifact', 'amulet']);
        for (const s of slots) {
            expect(PANEL, s).toContain(`id="character-${s}-modal"`);
        }
        // 占位图标是槽位 container 的 <i class="fa …">：equipment.updateSingleEquipmentSlot 用 container.querySelector('i.fa') 切换
        const slotDivs = PANEL.match(/<div class="equipment-slot-modal q-slot"[\s\S]*?<\/div>/g) || [];
        expect(slotDivs).toHaveLength(8);
        for (const d of slotDivs) expect(d).toMatch(/<i class="fa /);
    });
});

describe('角色面板 · Q 版词汇契约', () => {
    test('共享件：关闭按钮 .q-close、操作按钮 .q-btn、属性卡 .q-stat、装备槽 .q-slot、凹陷层 .q-inset', () => {
        expect(PANEL).toMatch(/id="close-character-modal" class="q-close"/);
        expect(PANEL).toMatch(/id="breakthrough-btn-modal" class="q-btn q-btn-gold" disabled/);
        expect(PANEL).toMatch(/id="auto-equip-btn-modal" class="q-btn"/);
        expect(PANEL).toMatch(/id="refine-weapon-btn-modal" class="q-btn q-btn-gold/);
        expect(PANEL).toMatch(/id="refresh-equipment-btn-modal" class="q-btn q-btn-primary/);
        expect(PANEL).toMatch(/class="col-span-3 q-power"/);
        expect(PANEL).toContain('q-card q-inset');
        // 这些类在 index.html 里有定义
        for (const cls of ['q-card', 'q-inset', 'q-h3', 'q-close', 'q-btn', 'q-btn-gold', 'q-btn-primary', 'q-stat', 'q-stat-label', 'q-stat-value', 'q-power', 'q-slot']) {
            expect(HTML, cls).toMatch(new RegExp(`\\n\\s*\\.${cls}\\s*\\{`));
        }
        expect(HTML).toMatch(/\n\s*\.q-slot\.selected\s*\{/);
    });

    test('没有 3D 时代残留：深底 / 白雾渐变 / 浅色文字当正文', () => {
        // 外壳（第一层子元素）由 .fixed.inset-0 > div:first-child 统一成纸白；只检查外壳里面的内容
        const inner = PANEL.slice(PANEL.indexOf('</h2>'));
        // dark 在 L1 被语义翻转为纸底：from-dark/90 实际是白雾，盖在立绘上让金字不可读
        expect(inner).not.toMatch(/\b(from|to|via|bg)-dark\//);
        expect(inner).not.toMatch(/\bbg-dark(-card)?\b/);     // 面板内内容卡不该再有旧深底类
        // 金 / 青做字色必须用 ink 档
        expect(PANEL).not.toMatch(/\btext-gold(?![\w-])/);
        expect(PANEL).not.toMatch(/\btext-accent(?![\w-])/);
        expect(PANEL).not.toMatch(/\btext-primary(?![\w-])/);
        // text-light/NN 是半透明墨字（L1 把 light 翻转为墨色），50% 以下不可读
        expect(PANEL).not.toMatch(/\btext-light\/[0-6]\d\b/);
    });

    test('调色板：gold / primary / accent 带 ink 档（纸底可读），DEFAULT 不变（底色 / 描边兼容）', () => {
        const cfg = HTML.slice(HTML.indexOf('colors: {'), HTML.indexOf('fontFamily'));
        expect(cfg).toMatch(/gold:\s*\{\s*DEFAULT:\s*'#F6B73C'/);
        expect(cfg).toMatch(/gold:[^\n]*ink:\s*'#8A5A0B'/);
        expect(cfg).toMatch(/primary:\s*\{\s*DEFAULT:\s*'#2FB5B0',\s*ink:\s*'#15736E'\s*\}/);
        expect(cfg).toMatch(/accent:\s*\{\s*DEFAULT:\s*'#4FC9C4',\s*ink:\s*'#15736E'\s*\}/);
        expect(cfg).toMatch(/spirit:\s*\{\s*DEFAULT:\s*'#7C6BE8',\s*light:\s*'#A79BF0',\s*ink:\s*'#5B4BC4'\s*\}/);
        // 旧的平铺 key 不该并存（会出现两份定义）
        expect(cfg).not.toMatch(/'gold-dark':/);
        expect(cfg).not.toMatch(/'spirit-light':/);
    });

    test('总战力金底墨字；立绘不被覆盖（境界信息在相框下方，不是 absolute 叠在图上）', () => {
        const power = PANEL.match(/<div class="col-span-3 q-power">[\s\S]*?<\/div>\s*<\/div>/)[0];
        expect(power).toContain('id="combat-power-modal"');
        expect(power).toMatch(/q-stat-value[^"]*text-ink/);
        const frame = PANEL.match(/<img id="character-body-modal"[\s\S]*?<\/div>\s*<\/div>/)[0];
        expect(frame).not.toMatch(/absolute bottom-0/);
        expect(PANEL.match(/id="realm-display-modal" class="[^"]*text-gold-ink/)).toBeTruthy();
    });
});
