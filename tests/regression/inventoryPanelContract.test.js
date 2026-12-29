/**
 * 背包面板（#inventory-modal）HTML ↔ JS 契约
 *
 * 背景（L3 Q 版重排）：背包的 tab 选中态原本由 JS 直接 toggle 一串半透明渐变 class
 * （'bg-gradient-to-r','from-primary/20','to-accent/10','text-primary','border-primary/30'），
 * 物品格 / 物品 tooltip / 合成槽的样式全是 JS 里拼的 Tailwind 字符串。重排后：
 *   - tab 选中态只切 `.active`（CSS .q-tab.active 负责），JS 不再碰渐变 / 文字色
 *   - 物品格 .q-item、tooltip .q-tip、合成槽 .q-craft-slot 由 CSS 负责，JS 只写内容和 data-*
 * 这里锁住：id 契约（JS 查找的节点都在）、tab 不再被 JS 写样式、Q 版词汇、无 3D 残留。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGameSrc, normLF } from '../utils/loadGameSrc.js';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const GAME = loadGameSrc(normLF);   // 2026-12-29 game 拆分：5 文件拼接

const PANEL_START = HTML.indexOf('<div id="inventory-modal"');
const PANEL_END = HTML.indexOf('<!-- 分解提示框 -->');
const PANEL = HTML.slice(PANEL_START, PANEL_END);

/** showInventory … isInventoryFull 之间的背包相关 JS（2026-12-29 拆分后 = game-inventory.js 挂载形态） */
const INV_JS_START = GAME.indexOf('    P.showInventory = function (');
const INV_JS = GAME.slice(INV_JS_START, GAME.indexOf('    P.isInventoryFull = function (', INV_JS_START) > 0 ? GAME.indexOf('    P.isInventoryFull = function (', INV_JS_START) : INV_JS_START + 60000);
const CRAFT_JS = GAME.slice(GAME.indexOf('    P.initCraftInterface = function ('), GAME.indexOf('    P.performCraft = function ('));

describe('背包面板 · HTML ↔ JS id 契约', () => {
    test('面板边界存在', () => {
        expect(PANEL_START).toBeGreaterThan(0);
        expect(PANEL_END).toBeGreaterThan(PANEL_START);
    });

    test('showInventory / 合成 / 分解 用到的 id 都在面板里且唯一', () => {
        const ids = ['inventory-modal', 'close-inventory', 'tab-equipment', 'tab-consumables', 'equipment-type-tabs', 'inventory-capacity',
            'inventory-equipment', 'inventory-consumables', 'inventory-pagination', 'inventory-prev-page', 'inventory-next-page', 'inventory-page-info',
            'auto-add', 'auto-craft', 'craft-result-slot', 'craft-success-rate', 'use-fusion-stone', 'fusion-stone-count', 'clear-craft', 'confirm-craft'];
        const missing = ids.filter(id => !PANEL.includes(`id="${id}"`));
        expect(missing, 'HTML 已删但 JS 仍需要').toEqual([]);
        for (const id of ids) {
            expect((PANEL.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
        }
        // 三个合成槽
        expect((PANEL.match(/craft-data-slot="[123]"/g)) || []).toHaveLength(3);
        // 九个类型 tab
        const types = [...PANEL.matchAll(/class="[^"]*equipment-type-tab[^"]*" data-type="(\w+)"/g)].map(m => m[1]);
        expect(types).toEqual(['all', 'weapon', 'helmet', 'armor', 'spiritTreasure', 'pants', 'boots', 'magicArtifact', 'amulet']);
    });
});

describe('背包面板 · tab 选中态不再由 JS 写样式', () => {
    test('tab-equipment / tab-consumables / .equipment-type-tab 的 onclick 只 toggle active，不 add/remove 渐变和文字色 class', () => {
        for (const name of ['showInventory', 'bindEquipmentTypeTabs']) {
            // 2026-12-29 game 拆分：挂载形态
            const i = GAME.indexOf('    P.' + name + ' = function (');
            const body = GAME.slice(i, GAME.indexOf('\n    }', i));
            expect(body.length, name).toBeGreaterThan(100);
            expect(body, name).toMatch(/classList\.(toggle|add|remove)\('active'\)/);
            // classList 调用只允许 active / hidden 两个参数（不再碰渐变 / 文字色）
            const touched = [...body.matchAll(/classList\.(?:add|remove|toggle)\(([^)]*)\)/g)].flatMap(m => m[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')));
            expect(touched.filter(c => c !== 'active' && c !== 'hidden'), name).toEqual([]);
        }
    });

    test('HTML 里两个主 tab 都有 .q-tab，类型 tab 也是 .q-tab；CSS 定义了 .q-tab.active', () => {
        expect(PANEL).toMatch(/id="tab-equipment"[^>]*\bq-tab\b[^>]*\bactive\b/);
        expect(PANEL).toMatch(/id="tab-consumables"[^>]*\bq-tab\b/);
        expect(PANEL).not.toMatch(/id="tab-consumables"[^>]*\bactive\b/);
        expect((PANEL.match(/class="q-tab equipment-type-tab/g)) || []).toHaveLength(9);
        expect(HTML).toMatch(/\n\s*\.q-tab\.active\s*\{/);
        // 初始选中态写在 HTML 里（全部 / 装备），其余 8 个不选中
        const allTab = PANEL.match(/<button[^>]*data-type="all"[^>]*>/)[0];
        expect(allTab).toMatch(/\bactive\b/);
        expect((PANEL.match(/<button[^>]*equipment-type-tab active"[^>]*>/g) || []).length).toBe(1);
    });
});

describe('背包面板 · JS 生成的物品格 / tooltip / 合成槽走 CSS 类', () => {
    test('createItemElement：格子 .q-item（+ 品质 border class），tooltip .q-tip；不再在 JS 里拼 bg-dark / text-light / 8px 字', () => {
        const i = GAME.indexOf('    P.createItemElement = function (item, index, container)');
        const body = GAME.slice(i, GAME.indexOf('\n    }', i));
        expect(body).toMatch(/itemElement\.className = `q-item\$\{rarityBorder \? ' ' \+ rarityBorder : ''\}`/);
        expect(body).toMatch(/rarityBorder = .*getEquipmentColor\(.*'border'\)/);
        expect(body).toMatch(/tooltip\.className = 'q-tip'/);
        expect(body).not.toMatch(/bg-dark\/|text-light\/|text-\[8px\]/);
        expect(body).not.toMatch(/text-\[10px\]/);                              // 尺寸交给 CSS 类
    });

    test('合成槽：空槽 / 放入装备都只写 innerHTML 内容 + .q-craft-slot 的 drag-over 类，不写 text-light/60 和 border-accent', () => {
        expect(CRAFT_JS).not.toMatch(/text-light\/60/);
        expect(CRAFT_JS).not.toMatch(/classList\.(add|remove)\('border-accent'\)/);
        expect(CRAFT_JS).toMatch(/classList\.(add|toggle)\('drag-over'/);
        // confirm-craft 的禁用态：disabled 属性为主（.q-btn:disabled 负责外观）
        expect(CRAFT_JS).toMatch(/confirmCraftBtn\.disabled = true/);
    });

    test('右键菜单：先 remove hidden 再量尺寸（display:none 时 offsetWidth=0 → 首次弹在 (0,0)）', () => {
        const i = GAME.indexOf("itemElement.addEventListener('click', (e) => {");
        const body = GAME.slice(i, GAME.indexOf('\n    }', i));
        const show = body.indexOf("contextMenu.classList.remove('hidden')");
        const measure = body.indexOf('contextMenu.offsetWidth');
        expect(show, 'click 分支要先显示菜单').toBeGreaterThan(0);
        expect(measure, 'click 分支要量尺寸').toBeGreaterThan(0);
        expect(show, '先显示再量').toBeLessThan(measure);
        // 菜单项 id 与 HTML 一致
        for (const id of ['context-menu', 'context-use', 'context-disassemble', 'context-drop']) {
            expect(HTML, id).toContain(`id="${id}"`);
            expect(body, id).toContain(`getElementById('${id}')`);
        }
    });

    test('右键菜单（2026-12-21）：第一项叫「装备」不叫「使用/装备」；顶部 #context-compare 对比行 = 身上 → 这件（战力 + ▲）；关菜单时一起隐藏', () => {
        expect(HTML).toContain('id="context-compare"');
        expect(HTML).toContain('id="context-use-label"');
        expect(HTML).not.toContain('使用/装备');
        const body = GAME.slice(GAME.indexOf('    P.createItemElement = function (item, index, container)'), GAME.indexOf('    P.createItemElement = function (item, index, container)') + 12000);
        // 对比行：用 calculateEquipmentCombatPower 算两边战力、比身上强才给 ▲
        const cmpStart = body.indexOf("getElementById('context-compare')");
        expect(cmpStart).toBeGreaterThan(0);
        const cmp = body.slice(cmpStart, body.indexOf("contextMenu.style.left = '0px'", cmpStart));
        expect(cmp).toContain('calculateEquipmentCombatPower(item)');
        expect(cmp).toContain('calculateEquipmentCombatPower(wearing)');
        expect(cmp).toContain('fa-caret-up');
        expect(cmp).toContain('newPower > curPower');
        // 文案
        expect(body).toContain("textContent = '装备'");
        // 关菜单时隐藏对比行（不能残留上一次的内容）
        expect(body.match(/getElementById\('context-compare'\)\?\.classList\.add\('hidden'\)/g)?.length).toBeGreaterThanOrEqual(2);
        // 装备走唯一入口：不再先 splice 再 equipItem
        const useStart = body.indexOf("getElementById('context-use').onclick");
        const useBody = body.slice(useStart, useStart + 400);
        expect(useBody).toContain('this.equipItem(item)');
        expect(useBody).not.toContain('inventory.splice(index, 1)');
    });

    test('CSS 定义了 .q-item / .q-tip / .q-craft-slot / .q-craft-slot.drag-over / .q-menu-item', () => {
        for (const sel of ['\\.q-item\\s*\\{', '\\.q-item-img', '\\.q-tip\\s*\\{', '\\.q-craft-slot\\s*\\{', '\\.q-craft-slot\\.drag-over', '\\.q-craft-item', '\\.q-tab\\s*\\{', '\\.q-menu-item\\s*\\{', '\\.q-btn-danger\\s*\\{', '\\.q-btn-sm\\s*\\{']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel));
        }
    });
});

describe('背包面板 · Q 版词汇契约', () => {
    test('外壳：.q-close；按钮 .q-btn；没有 3D 时代的玻璃装饰和深底类', () => {
        expect(PANEL).toMatch(/id="close-inventory" class="q-close"/);
        for (const id of ['auto-add', 'auto-craft', 'clear-craft', 'confirm-craft']) {
            expect(PANEL, id).toMatch(new RegExp(`id="${id}" class="[^"]*\\bq-btn\\b`));
        }
        // 死 UI 已删：旧版 #item-details（物品详情 + 使用/分解/丢弃/取消 4 按钮）没有任何 JS 引用
        expect(PANEL).not.toContain('id="item-details"');
        expect(GAME).not.toMatch(/use-equip-item|cancel-item|selected-item-name/);
        expect(PANEL).not.toMatch(/blur-3xl/);                       // 玻璃光斑
        expect(PANEL).not.toMatch(/\btext-gold(?![\w-])/);           // 裸金字
        expect(PANEL).not.toMatch(/\btext-accent(?![\w-])/);
        expect(PANEL).not.toMatch(/\btext-primary(?![\w-])/);
        expect(PANEL).not.toMatch(/\btext-light\/[0-6]\d\b/);        // 半透明墨字
        expect(PANEL).not.toMatch(/bg-paper-2[^"]*text-white/);      // 纸黄底 + 白字
        expect(PANEL).not.toMatch(/\b(from|to|via)-(primary|accent|gold)\/\d+/);   // 半透明渐变
    });

    test('分解弹窗 / 右键菜单同属背包交互：.q-close 无关但按钮是 .q-btn，无裸 text-accent 标题', () => {
        const dis = HTML.slice(HTML.indexOf('<div id="disassemble-modal"'), HTML.indexOf('<!-- 右键菜单 -->'));
        expect(dis).toMatch(/id="cancel-disassemble" class="[^"]*q-btn/);
        expect(dis).toMatch(/id="confirm-disassemble" class="[^"]*q-btn q-btn-danger/);
        expect(dis).not.toMatch(/bg-paper-2[^"]*text-white/);
        expect(HTML).toMatch(/\n\s*\.q-btn-danger\s*\{/);
    });
});
