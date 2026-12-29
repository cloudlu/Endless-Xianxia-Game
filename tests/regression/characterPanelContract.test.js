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
import { loadGameSrc } from '../utils/loadGameSrc.js';

const GAME = loadGameSrc(s => s.replace(/\r\n/g, '\n'));   // 2026-12-29 game 拆分：5 文件拼接
const EQUIP = readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8');
const EQUIP_PANEL = readFileSync(new URL('../../src/ui/EquipmentPanel.js', import.meta.url), 'utf8');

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
        const wanted = idsLookedUp(GAME + '\n' + EQUIP + '\n' + EQUIP_PANEL);
        // 不属于角色面板的 id（其它弹窗 / 已知的死引用）。
        // 死引用：max-hp-attr-modal（game.js:3423 查找，新旧 HTML 都没有）、refine-info-modal（equipment.js:651 赋值后从未使用）
        const others = new Set([
            'auto-battle-modal', 'delete-account-modal', 'skill-tree-modal', 'skill-config-modal', 'shop-modal', 'recharge-modal', 'vip-shop-modal',
            'breakthrough-confirm-modal',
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

    test('装备槽：8 个 .equipment-slot-modal[data-slot]（2026-12-23 迁至立绘卡环绕式 q-slot-doll），每个都有 character-<slot>-modal 图片 + 占位 <i class="fa">', () => {
        // 环绕式槽位 class 是 "equipment-slot-modal q-slot q-slot-doll"（无底部文字标签，tooltip 显示名字）
        // 环绕式槽位按身体方位排布，DOM 顺序 = 视觉排布序（头盔/灵宝/武器/法器/护符/护甲/下裳/靴子）；
        // 契约锁定的是「集合与 getAllSlotTypes 一致 + 每槽 id / 占位图标齐全」，顺序不锁
        const slots = [...PANEL.matchAll(/class="equipment-slot-modal q-slot(?: q-slot-doll)?" data-slot="(\w+)"/g)].map(m => m[1]);
        expect(slots).toHaveLength(8);
        expect([...slots].sort()).toEqual(['helmet', 'weapon', 'armor', 'spiritTreasure', 'pants', 'boots', 'magicArtifact', 'amulet'].sort());
        for (const s of slots) {
            expect(PANEL, s).toContain(`id="character-${s}-modal"`);
        }
        // 占位图标是槽位 container 的 <i class="fa …">：equipment.updateSingleEquipmentSlot 用 container.querySelector('i.fa') 切换
        const slotDivs = PANEL.match(/<div class="equipment-slot-modal q-slot(?: q-slot-doll)?"[\s\S]*?<\/div>/g) || [];
        expect(slotDivs).toHaveLength(8);
        for (const d of slotDivs) expect(d).toMatch(/<i class="fa /);
        // 环绕式：每个槽位带 data-tooltip 显示槽位名（底部文字标签已去掉），并挂在 .equip-doll-slots 容器里
        for (const d of slotDivs) expect(d, d).toMatch(/data-tooltip="/);
        expect(PANEL).toContain('class="equip-doll-slots"');
    });
});

describe('角色面板 · Q 版词汇契约', () => {
    test('共享件：关闭按钮 .q-close、操作按钮 .q-btn、属性卡 .q-stat、装备槽 .q-slot、凹陷层 .q-inset', () => {
        expect(PANEL).toMatch(/id="close-character-modal" class="q-close"/);
        // 突破按钮 2026-12-29 迁顶部 HUD（#breakthrough-hud-btn 独立确认弹窗），技能树面板头部按钮已删
        expect(HTML).toMatch(/id="breakthrough-hud-btn" class="hud-top-btn" data-tooltip="境界突破" aria-label="境界突破" disabled/);
        expect(HTML).toContain('id="breakthrough-confirm-modal"');
        expect(PANEL).toMatch(/id="auto-equip-btn-modal" class="q-btn q-btn-sm"/);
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

describe('角色面板 · 精炼 / 背包 页签（2026-12-21 B 方案：换装中心）', () => {
    const ids = ['equip-tab-btn-refine', 'equip-tab-btn-bag', 'equip-tab-bag-count', 'equip-tab-slot-name', 'equip-tab-refine', 'equip-tab-bag',
        'equip-bag-wearing', 'equip-bag-wearing-power', 'equip-bag-list', 'equip-bag-empty', 'unequip-slot-btn-modal'];
        // （open-inventory-btn-modal 2026-12-23 移出契约：人物面板背包入口按钮已删，完整背包走顶部 HUD）

    test('HTML：两个 .q-tab 页签 + 两个面板（背包页默认 hidden）+ 背包列表容器 + 卸下按钮 + 背包入口按钮；id 各出现一次', () => {
        for (const id of ids) {
            expect(PANEL.split(`id="${id}"`).length - 1, id).toBe(1);
        }
        expect(PANEL).toMatch(/id="equip-tab-btn-refine" class="q-tab active"/);
        expect(PANEL).toMatch(/id="equip-tab-btn-bag" class="q-tab"/);
        expect(PANEL).toMatch(/id="equip-tab-bag" class="hidden"/);
        // 精炼页原内容（大图 / 名字 / 属性面板 / 精炼+刷新按钮）都包在 #equip-tab-refine 里
        const refinePane = PANEL.slice(PANEL.indexOf('id="equip-tab-refine"'), PANEL.indexOf('id="equip-tab-bag"'));
        for (const id of ['refine-equipment-image-modal', 'refine-weapon-name-modal', 'refine-equipment-stats-panel', 'refine-weapon-btn-modal', 'refresh-equipment-btn-modal']) {
            expect(refinePane, id).toContain(`id="${id}"`);
        }
        // 「卸下」在页签行（两个页面都可见——停在背包页时也要能卸，2026-12-21 实机：放精炼页里背包页看不到）；
        // 「自动装备」2026-12-23 迁入页签行（原左列三列按钮组已拆：突破→修炼室、背包→顶部 HUD），都在卸下按钮旁边
        const tabRow = PANEL.slice(PANEL.indexOf('id="equip-tab-btn-refine"'), PANEL.indexOf('id="equip-tab-refine"'));
        expect(tabRow).toContain('id="unequip-slot-btn-modal"');
        expect(tabRow).toContain('id="auto-equip-btn-modal"');
        // 提示文案不再只靠「双击卸下」
        expect(PANEL).not.toContain('双击卸下');
    });

    test('JS：switchEquipTab / renderEquipBagList / unequipSelectedSlot 存在；页签 / 卸下 / 背包入口有绑定；槽位单击切背包页时跟刷；打开面板恢复页签', () => {
        // 2026-12-29 game 拆分：四个方法在 game-ui-modal.js / game-inventory.js（挂载形态）
        for (const fn of ['switchEquipTab', 'renderEquipBagList', 'getEquipBagItems', 'unequipSelectedSlot']) {
            expect(GAME, fn).toContain(`P.${fn} = function (`);
        }
        for (const sel of ["'#equip-tab-btn-refine'", "'#equip-tab-btn-bag'", "'#unequip-slot-btn-modal'", "'#auto-equip-btn-modal'", "'#breakthrough-hud-btn'"]) {
            expect(GAME, sel).toContain(`bindEvent(${sel}, 'click'`);
        }
        expect(GAME).toContain("this.switchEquipTab(this.equipTab || 'refine')");     // openCharacterModal
        expect(GAME).toContain("if (this.equipTab === 'bag') this.renderEquipBagList()");
        // 背包页每行：装备走唯一入口 es.equip(item)；分解复用 showDisassembleModal 且 after 回调刷列表（不弹背包面板）
        // 2026-12-29 拆分：getEquipBagItems → unequipSelectedSlot 在拼接源码里仍是相邻方法（挂载形态）
        const render = GAME.slice(GAME.indexOf('P.getEquipBagItems = function (slot)'), GAME.indexOf('P.unequipSelectedSlot = function (slot)'));
        expect(render).toContain('es.equip(item)');
        expect(render).toContain('calculateEquipmentCombatPower(item)');                // getEquipBagItems 算每件战力
        expect(render).toContain('calculateEquipmentCombatPower(wearing)');             // 身上基准
        expect(render).toContain('b.power - a.power');                                // 战力降序
        expect(render).toContain('power > wearingPower');                             // ▲ 只给比身上强的
        expect(render).toContain("{ after: () => this.renderEquipBagList() }");
        // 列表里的境界标用行内版（.q-realm-badge 是 absolute，在列表行里会飘）
        expect(render).toContain('q-realm-inline');
        expect(HTML).toMatch(/\n\s*\.q-realm-inline\s*\{/);
    });

    test('equipment.refreshAfterEquipmentChange：人物面板停在背包页时跟刷（别的入口换装 → ▲ 变）', () => {
        expect(EQUIP).toContain("g.equipTab === 'bag' && typeof g.renderEquipBagList === 'function'");
    });
});
