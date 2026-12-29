/**
 * 灵兽面板（#pet-management-modal）HTML ↔ petSystem.js 契约
 *
 * 背景（L3 Q 版重排）：
 * - 壳 bg-dark-card backdrop-blur + border-green-500/30 + text-green-400 标题 + text-light/60 关闭
 * - renderPetManagementPanel 每张卡 inline onclick 拼实例 ID（showPetPreview(game.persistentState.player.pets.owned.find(p=>p.instanceId==='…'))）
 *   + 出战卡 bg-green-900/40 border-green-500/50 + 品质色内联 style（background:${color}22; color:${color}，
 *   凡品 #9ca3af 灰在纸底上 2.5:1）+ 三色 700 实底按钮（绿出战 / 蓝喂食 / 红放生）无文字色 class（继承墨字，700 底上 2:1）
 * - 经验条内联 width + bg-blue-500
 * 重排后：壳纸贴 + .q-close；卡片 .q-pet-card(.q-pet-card-active) + 品质 .q-pet-q{N} + 按钮 .q-btn-sm（出战 .q-btn-primary、放生 .q-btn-danger）；
 * 卡片点击 / 按钮走 data-pet-id + 事件委托（#pet-management-content 上一次 click），不再 inline onclick。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGameSrc } from '../utils/loadGameSrc.js';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const norm = s => s.replace(/\r\n/g, '\n');
const PET = norm(readFileSync(new URL('../../petSystem.js', import.meta.url), 'utf8'));
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接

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
const PANEL = slice('<div id="pet-management-modal"', '<div id="collection-modal"');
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

describe('灵兽面板 · HTML 壳', () => {
    test('壳纸贴 + .q-close + 标题墨字；无 bg-dark-card / backdrop-blur / border-green-500/NN / text-green-400 / text-light/NN', () => {
        expect(PANEL).toMatch(/id="pet-management-modal"[^>]*>\s*<div class="[^"]*\bbg-paper\b/);
        expect(hasClass(tag(PANEL, 'close-pet-modal'), 'q-close')).toBe(true);
        expect(PANEL).not.toMatch(/\bbg-dark-card\b/);
        expect(PANEL).not.toMatch(/backdrop-blur/);
        expect(PANEL).not.toMatch(/border-green-500\/\d\d/);
        expect(PANEL).not.toMatch(/\btext-green-400\b/);
        expect(PANEL).not.toMatch(/\btext-light\/\d\d\b/);
    });

    test('id 契约：pet-management-content / pet-preview-container / pet-preview-canvas / pet-list-content（预览器 attach 靠它）', () => {
        for (const id of ['pet-management-content', 'pet-list-content']) {
            expect((PANEL.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
        }
        expect(PET).toContain("getElementById('pet-management-content')");
        // pet-preview-container / canvas 由 renderPetManagementPanel 重建（innerHTML），HTML 壳里保留初始占位
        expect(PANEL).toContain('id="pet-preview-container"');
        expect(PANEL).toContain('id="pet-preview-canvas"');
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).toContain('id="pet-preview-container"');
        expect(body).toContain('id="pet-preview-canvas"');
    });

    test('CSS：.q-pet-card(.active) / .q-pet-q0..3 / .q-pet-stat / .q-pet-preview(+label)', () => {
        for (const sel of ['.q-pet-card', '.q-pet-card-active', '.q-pet-card-selected', '.q-pet-q0', '.q-pet-q1', '.q-pet-q2', '.q-pet-q3', '.q-pet-stat', '.q-pet-preview', '.q-pet-preview-label']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{'));
        }
    });
});

describe('灵兽面板 · renderPetManagementPanel 不拼样式 / 不 inline onclick', () => {
    test('卡片 .q-pet-card(.q-pet-card-active) + data-pet-id；无 inline onclick（卡片 / 按钮）', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).toContain('q-pet-card');
        expect(body).toContain('q-pet-card-active');
        expect(body).toMatch(/data-pet-id="\$\{pet\.instanceId\}"/);
        expect(body).not.toMatch(/onclick=/);
        expect(body).not.toMatch(/bg-green-900\/40/);
        expect(body).not.toMatch(/border-green-500\/50/);
        expect(body).not.toMatch(/text-green-400/);
    });

    test('品质标签 .q-pet-q${N}（不再内联 background:${color}22; color:${color}）；出战标签墨字', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).toMatch(/q-pet-q\$\{/);
        expect(body).not.toMatch(/background:\$\{qualityInfo\.color\}/);
        expect(body).not.toMatch(/style="color:/);
        expect(body).not.toContain('text-green-500');
    });

    test('按钮 .q-btn-sm（出战 .q-btn-primary / 放生 .q-btn-danger）+ data-action + data-pet-id；无 700 实底', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).toContain('q-btn-sm');
        expect(body).toContain('q-btn-primary');
        expect(body).toContain('q-btn-danger');
        expect(body).toMatch(/data-action="(active|rest|feed|release)"/);
        expect(body).not.toMatch(/bg-(green|blue|red)-[78]00/);
        expect(body).not.toMatch(/hover:bg-(green|blue|red)-[67]00/);
    });

    test('经验条 .q-progress + --w 变量（不再内联 width + bg-blue-500）', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).toContain('q-progress');
        expect(body).toMatch(/style="--w: /);
        expect(body).not.toMatch(/bg-blue-500/);
        expect(body).not.toMatch(/style="width:/);
    });

    test('点击走事件委托：#pet-management-content 一次 click → data-action 分发（active / rest / feed / release / stoneFeed）→ 否则卡片预览', () => {
        expect(GAME).toContain("bindEvent('#pet-management-content', 'click'");
        const i = GAME.indexOf("bindEvent('#pet-management-content', 'click'");
        const body = GAME.slice(i, i + 1500);
        expect(body).toContain('btn.dataset');
        expect(body).toContain('petId');
        expect(body).toMatch(/setActivePet\(/);
        expect(body).toMatch(/_handleFeed\(/);
        expect(body).toMatch(/_handleRelease\(/);
        expect(body).toMatch(/_handleStoneFeed\(/);      // 灵石喂养（2026-12-29 灵兽园）
        expect(body).not.toMatch(/_handleHatch\(/);      // 买蛋已移坊市（2026-12-29 修订）
        expect(body).toMatch(/showPetPreview\(/);
    });
});

describe('灵兽面板 · 其它入口', () => {
    test('面板内不得再出现内联 style 颜色；预览标签 / 卡片高亮只切语义 class', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).not.toMatch(/style="[^\"]*color:/);
        expect(body).toContain('q-pet-preview-label');
        expect(body).not.toContain('drop-shadow');
        const preview = method(PET, 'showPetPreview(');
        expect(preview).toContain('q-pet-q');
        expect(preview).not.toMatch(/style="color:/);
        const hl = method(PET, '_updateCardHighlight(');
        expect(hl).toContain('q-pet-card-selected');
        expect(hl).not.toContain('ring-green');
    });
});

describe('灵兽园玩法（2026-12-29 修订）：买蛋在坊市、灵兽园只管养', () => {
    test('灵兽园无孵化区：renderPetManagementPanel 不再调 _renderEggShopHtml / _handleHatch / hatchEgg（买蛋职责已移坊市）', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).not.toContain('_renderEggShopHtml');
        expect(PET).not.toContain('_handleHatch');
        expect(PET).not.toContain('hatchEgg');
        expect(PET).not.toContain('PET_EGGS');
    });

    test('空状态指路坊市；喂食说明保留（喂养 = 灵石买经验 / 喂灵兽 = 狗粮）', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(PET).toMatch(/还没有灵兽，去坊市买一颗灵兽蛋吧/);
        expect(body).toContain('q-pet-feed-hint');
    });

    test('灵石喂养：卡片「喂养」data-action="stoneFeed" + 「喂灵兽」data-action="feed" 并存；确认走 feedPetWithStones', () => {
        const body = method(PET, 'renderPetManagementPanel() {');
        expect(body).toMatch(/data-action="stoneFeed"/);
        expect(body).toMatch(/data-action="feed"/);
        expect(body).toContain('喂养');
        expect(body).toContain('喂灵兽');
        const handle = method(PET, '_handleStoneFeed(');
        expect(handle).toContain('feedPetWithStones');
        expect(handle).toContain('_petFeedCost');
        expect(PET).toContain('feedPetWithStones(instanceId, times = 1)');
    });

    test('图鉴加成接线：getPetStats 调 getPetCodexBonus（只乘攻 / 血）；collectionSystem.js 有该方法', () => {
        expect(PET).toContain('getPetCodexBonus');
        const CODEx = norm(readFileSync(new URL('../../collectionSystem.js', import.meta.url), 'utf8'));
        expect(CODEx).toContain('getPetCodexBonus()');
        expect(CODEx).toMatch(/atkPct: groups \* 0\.03/);
    });

    test('坊市上架灵石蛋：shop.items 有 5 颗 type="pet_egg"（买即孵化）；价表 sectPetEggs 已删（职责已移）', () => {
        const META = norm(readFileSync(new URL('../../game-metadata.js', import.meta.url), 'utf8'));
        for (const id of ['stone_egg_fox', 'stone_egg_turtle', 'stone_egg_crow', 'stone_egg_butterfly', 'stone_egg_eagle']) {
            expect(META, id).toMatch(new RegExp(`id:\\s*"${id}"`));
            expect(META, id).toMatch(new RegExp(`"${id}"[^}]*type:\\s*"pet_egg"`));
        }
        expect(META).not.toContain('sectPetEggs');
    });

    test('buyShopItem 有 pet_egg 分支：买即孵化（createPetInstance 传 stone 通道），第一只自动出战，失败退灵石', () => {
        const INV = norm(readFileSync(new URL('../../game-inventory.js', import.meta.url), 'utf8'));
        const i = INV.indexOf("item.type === 'pet_egg'");
        expect(i, 'pet_egg 分支缺失').toBeGreaterThan(0);
        const body = INV.slice(i, INV.indexOf("} else if (item.type === 'equipment')", i));
        expect(body).toContain("createPetInstance(item.petTypeId, undefined, 'stone')");
        expect(body).toContain('addPet(pet)');
        expect(body).toContain('setActivePet(pet.instanceId)');
        expect(body).toContain('resources.spiritStones += item.price');
    });

    test('品质通道分化：jadeShop 仙玉蛋走 jade 通道（灵品保底）；desc 文案写灵品保底', () => {
        const JADE = norm(readFileSync(new URL('../../jadeShop.js', import.meta.url), 'utf8'));
        expect(JADE).toContain("createPetInstance(item.petTypeId, undefined, 'jade')");
        expect(JADE).toMatch(/灵品保底\(灵70%\/仙27%\/神3%\)/);
        const PETx = norm(readFileSync(new URL('../../petSystem.js', import.meta.url), 'utf8'));
        expect(PETx).toMatch(/QUALITY_WEIGHTS = \[80, 18, 1\.9, 0\.1\]/);
        expect(PETx).toMatch(/QUALITY_WEIGHTS_JADE = \[0, 70, 27, 3\]/);
    });
});
