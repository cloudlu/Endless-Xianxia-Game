/**
 * EquipmentPanel（E7）—— 从 equipment.js 抽出的装备 DOM 渲染层。
 *
 * 锁住：
 *   1. 源码分层：equipment.js 不再直接碰 DOM（无 getElementById / document.），EquipmentPanel 提供全部渲染方法
 *   2. 接线：index.html 在 game.js 之前加载 EquipmentPanel；Game 构造器创建 this.equipmentPanel
 *   3. 行为：updateSingleEquipmentSlot 有装备时改图片 / 品质描边 / 隐藏占位图标 / 放境界角标
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import EquipmentSystem from '../../equipment.js';
import EquipmentPanel from '../../src/ui/EquipmentPanel.js';

const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1').replace(/\r\n/g, '\n');

describe('EquipmentPanel：装备 DOM 渲染层（E7）', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('源码分层：equipment.js 不再直接操作 DOM；EquipmentPanel 承载渲染方法', () => {
        const eq = strip(readFileSync(new URL('../../equipment.js', import.meta.url), 'utf8'));
        const panel = strip(readFileSync(new URL('../../src/ui/EquipmentPanel.js', import.meta.url), 'utf8'));
        expect(eq).not.toMatch(/document\.|getElementById\s*\(/);
        const methods = [
            'updateCharacterEquipmentDisplay()', 'updateSingleEquipmentSlot(', 'renderRealmBadge(',
            'updateCharacterEquipmentDisplayModal()', 'updateRefineInfo(', 'updateRefineInfoModal(',
            'updateRefineEquipmentStats(', 'updateEquipmentDetailPanel(', 'showRefreshConfirmModal(',
            'generateStatsComparisonHtml(', 'generateStatsListHtml(', 'closeRefreshConfirmModal()'
        ];
        for (const m of methods) expect(panel, m).toContain(m);
    });

    it('接线：index.html 在 game.js 之前加载 src/ui/EquipmentPanel.js；Game 构造器创建 this.equipmentPanel', () => {
        const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
        const panelIdx = html.indexOf('<script src="src/ui/EquipmentPanel.js"></script>');
        const gameIdx = html.indexOf('<script src="game.js"></script>');
        expect(panelIdx).toBeGreaterThan(0);
        expect(gameIdx).toBeGreaterThan(panelIdx);
        const gm = strip(readFileSync(new URL('../../game.js', import.meta.url), 'utf8'));
        expect(gm).toMatch(/this\.equipmentPanel\s*=\s*EquipmentPanelClass/);
        expect(gm).toMatch(/window\.EquipmentPanel/);
    });

    it('updateSingleEquipmentSlot：有装备 → 图片 / 品质描边 / 占位图标隐藏 / 境界角标', () => {
        const makeEl = (tag) => ({
            tag, className: '', textContent: '', src: '', attrs: {}, children: [], removed: false,
            style: {}, classList: { add() {}, remove() {} },
            setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
            remove() { this.removed = true; }, appendChild(c) { this.children.push(c); c.parent = this; return c; }
        });
        const placeholder = { style: {} };
        const container = makeEl('div');
        container.querySelector = (sel) => {
            if (sel.includes('.q-realm-badge')) return container.children.find(c => c.className.includes('q-realm-badge')) || null;
            return sel === 'i.fa' ? placeholder : null;
        };
        const image = makeEl('img'); image.parentElement = container;
        vi.stubGlobal('document', { createElement: makeEl });

        const game = {
            metadata: {
                equipmentSlotConfig: { weapon: { name: '武器', image: 'weapon.png', order: 1 } },
                realmConfig: [{ name: '武者' }, { name: '炼气' }, { name: '筑基' }]
            }
        };
        game.equipmentSystem = new EquipmentSystem(game);
        const panel = new EquipmentPanel(game);

        panel.updateSingleEquipmentSlot(image, { rarity: 'white', realm: 2 }, 'weapon', 'weapon.png');
        expect(image.src).toBe('weapon.png');
        expect(image.style.opacity).toBe('1');
        expect(container.style.borderColor).toBe('#C9BAB2');
        expect(placeholder.style.display).toBe('none');
        expect(container.children).toHaveLength(1);
        const badge = container.children[0];
        expect(badge.className).toBe('q-realm-badge q-realm-2');
        expect(badge.textContent).toBe('基');

        // 空槽：隐藏图片、恢复占位图标、移除角标
        panel.updateSingleEquipmentSlot(image, null, 'weapon', 'weapon.png');
        expect(image.style.opacity).toBe('0');
        expect(placeholder.style.display).toBe('');
        expect(badge.removed).toBe(true);
    });
});
