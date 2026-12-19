/**
 * 「有图没接」三处（docs/art.md §3.2 B6 / B7 / B8）契约 + 真实方法测试
 *
 * 背景：`Images/qstyle/` 里敌人 -cut.webp 102 张、装备槽 -cut.webp 8 张、秘境场景 webp 4 张都在磁盘上，
 * 但三个面板的内容位仍用 FA 字形顶着：
 * - 图鉴敌人格 `.q-cg-icon` 里 `fa-user / fa-star / fa-crown`（collectionPanel.js::_enemyGroup）
 * - 图鉴装备槽位行 `slot.fallbackIcon`（collectionPanel.js::renderEquipment）
 * - 副本卡片标题旁圆盘 `dungeon.icon`（game.js::createDungeonCard）——封面已有图，圆盘再画一个 FA 是重复
 *
 * 规则：有图用图（`<img>` + 固定 class），FA 只做兜底（资源表缺项 / 测试 mock 没挂 QArt）；
 * 图鉴未解锁的格子**不露图**（剪影：CSS 把 img 压黑 + 低透明，img 仍输出是为了布局一致 + 解锁时无闪动）。
 * 坑：图鉴 key 是怪物**中文名**（`baseName = enemyType.name`），`ENEMY_ART` 以 `enemyTypes[].id` 为键 —— 要先按名字查 id。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const ROOT = new URL('../../', import.meta.url);
const norm = s => s.replace(/\r\n/g, '\n');
const PANEL_SRC = norm(readFileSync(new URL('collectionPanel.js', ROOT), 'utf8'));
const GAME_SRC = norm(readFileSync(new URL('game.js', ROOT), 'utf8'));
const HTML = norm(readFileSync(new URL('index.html', ROOT), 'utf8'));
const QART_SRC = norm(readFileSync(new URL('qart.js', ROOT), 'utf8'));

/** 跑 UMD：collectionPanel.js 顶层是 `class CollectionPanel` + window 导出，用 vm 注入 window；返回 { Cls, win } 以便测试挂 window.QArt */
function loadPanel() {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    vm.runInContext(PANEL_SRC, ctx);
    const Cls = ctx.window.CollectionPanel;
    expect(Cls, 'window.CollectionPanel').toBeTypeOf('function');
    return { Cls, win: ctx.window };
}

/** 真实 metadata（enemyTypes / equipmentSlotConfig / mapEnemyMapping）；ENEMY_ART 从 qart.js 源码取（qart.js 顶层依赖 window，直接 import 会炸） */
import gameMetadata from '../../game-metadata.js';

function sliceMethod(src, sig) {
    const i = src.indexOf('    ' + sig);
    expect(i, sig).toBeGreaterThan(0);
    const rest = src.slice(i + 1);
    const m = rest.search(/\n    (?:[A-Za-z_]+\([^)]*\) \{|\/\/ ====|\/\*\*)/);
    return src.slice(i, i + 1 + (m > 0 ? m : rest.length));
}

const ENEMY_ART = (() => {
    // 从 qart.js 源码里取 ENEMY_ART 表（不跑 PixiJS 依赖）
    const i = QART_SRC.indexOf('const ENEMY_ART = {');
    expect(i).toBeGreaterThan(0);
    const body = QART_SRC.slice(i + 'const ENEMY_ART = '.length, QART_SRC.indexOf('\n    };', i) + 6);
    return vm.runInNewContext('(' + body.trim() + ')');
})();

describe('B7 · 图鉴敌人格用敌人立绘（collectionPanel.js::_enemyGroup）', () => {
    test('源码：解锁格 <img class="q-cg-img" src=…>；未解锁格 .q-cg-cell-off（剪影）；QArt 不在 / 没图时回退 FA user / star / crown', () => {
        const body = sliceMethod(PANEL_SRC, '_enemyGroup(');
        expect(body).toContain('q-cg-img');
        expect(body).toContain('this._enemyArtUrl(');
        expect(body).toContain('q-cg-cell-off');
        expect(body).toContain('fa-crown');
        expect(body).toContain('fa-star');
        expect(body).toContain('fa-user');
    });

    test('源码：key → 立绘 URL 的解析在一处 helper（_enemyArtUrl：剥 BOSS / _elite 前后缀 → 按 enemyTypes.name 查 id → QArt.enemyUrl）', () => {
        const h = sliceMethod(PANEL_SRC, '_enemyArtUrl(');
        expect(h).toMatch(/startsWith\('BOSS'\)/);
        expect(h).toMatch(/endsWith\('_elite'\)/);
        expect(h).toContain('enemyTypes');
        expect(h).toContain('enemyUrl(');
        expect(sliceMethod(PANEL_SRC, '_enemyGroup(')).toContain('this._enemyArtUrl(');
    });

    test('真实方法：mapEnemyMapping 第一张图的 3 个 key 中，解锁的那个输出 <img src="…/enemy-<id>-cut.webp">，未解锁的带 q-cg-cell-off 且 img 不变（CSS 负责剪影）', () => {
        const { Cls, win } = loadPanel();
        const baseName = Object.values(gameMetadata.mapEnemyMapping)[0][0];   // 中文名（baseName = enemyType.name）
        const id = gameMetadata.enemyTypes.find(e => e.name === baseName).id; // ENEMY_ART 以 id 为键
        expect(ENEMY_ART[id], `ENEMY_ART.${id}`).toMatch(/^Images\/qstyle\/enemy-[\w-]+-cut\.webp$/);
        win.QArt = { enemyUrl: (info) => (info && ENEMY_ART[info.id]) || null };
        const cat = { mapId: 'xianxia-mountain', name: '山峰', enemyKeys: [baseName, baseName + '_elite', 'BOSS' + baseName] };
        const game = {
            metadata: gameMetadata,
            collectionSystem: { constructor: { describeEnemyReward: () => 'x' } },
            persistentState: { collection: { enemies: [baseName + '_elite'], rewardedCategories: [] } }
        };
        const html = new Cls(game)._enemyGroup(cat, game.persistentState.collection);
        const cells = [...html.matchAll(/<div class="q-cg-cell[^"]*"[^>]*>\s*<div class="q-cg-icon">[\s\S]*?<\/div><span>/g)].map(m => m[0]);
        expect(cells, 'cells').toHaveLength(3);
        // 未解锁（普通）
        expect(cells[0]).toMatch(/q-cg-cell-off/);
        expect(cells[0]).toContain(`src="${ENEMY_ART[id]}"`);
        // 解锁（精英）
        expect(cells[1]).not.toMatch(/q-cg-cell-off/);
        expect(cells[1]).toMatch(/q-cg-on/);
        expect(cells[1]).toContain(`src="${ENEMY_ART[id]}"`);
        // 未解锁（BOSS）
        expect(cells[2]).toMatch(/q-cg-cell-off/);
        expect(cells[2]).toContain(`src="${ENEMY_ART[id]}"`);
        expect(html).not.toMatch(/<i class="fa fa-(user|star|crown)"/);
    });

    test('真实方法：QArt 没挂 / 表里没这只怪 → 回退 FA（老 mock / 新怪未登记不炸）', () => {
        const { Cls, win } = loadPanel();
        win.QArt = { enemyUrl: () => null };
        const noQArt = new Cls({ metadata: gameMetadata, persistentState: { collection: { enemies: ['ghost'], rewardedCategories: [] } } });
        const html = noQArt._enemyGroup({ mapId: 'm', name: 'n', enemyKeys: ['ghost', 'BOSSghost'] }, { enemies: ['ghost'], rewardedCategories: [] });
        expect(html).toMatch(/<i class="fa fa-user"><\/i>/);
        expect(html).toMatch(/<i class="fa fa-crown"><\/i>/);
        expect(html).not.toContain('<img');
    });
});

describe('B8 · 图鉴装备槽位行用槽位图标（collectionPanel.js::renderEquipment）', () => {
    test('源码：slot.image 有 → <img class="q-cg-slot-img" src=…>；否则 slot.fallbackIcon', () => {
        const body = sliceMethod(PANEL_SRC, 'renderEquipment(');
        expect(body).toContain('q-cg-slot-img');
        expect(body).toContain('slot.image');
        expect(body).toContain('slot.fallbackIcon');
    });

    test('真实方法：8 个槽位全部输出 equip-<type>-cut.webp（equipmentSlotConfig.image 8/8 在磁盘上）', () => {
        for (const slot of Object.values(gameMetadata.equipmentSlotConfig)) {
            expect(existsSync(new URL(slot.image, ROOT)), slot.image).toBe(true);
        }
        const { Cls } = loadPanel();
        const container = { innerHTML: '' };
        const game = {
            metadata: gameMetadata,
            collectionSystem: { getEquipmentCategories: () => [{ realmIdx: 0, rarity: { name: 'white' }, equipKeys: [] }] },
            persistentState: { collection: { equipmentTypes: [], rewardedCategories: [] } }
        };
        new Cls(game).renderEquipment(container, null, 0, 0);
        const types = Object.keys(gameMetadata.equipmentSlotConfig);
        for (const t of types) {
            const img = gameMetadata.equipmentSlotConfig[t].image;
            expect(img, t).toMatch(/^Images\/qstyle\/equip-[\w-]+-cut\.webp$/);
            expect(container.innerHTML, t).toContain(`class="q-cg-slot-img" src="${img}"`);
        }
        // 每个装备模板一行槽位名，每行一个 img，没有 FA
        const rows = container.innerHTML.split('q-cg-sub-name').length - 1;
        expect(rows).toBeGreaterThan(0);
        expect((container.innerHTML.match(/q-cg-slot-img/g) || []).length).toBe(rows);
        expect(container.innerHTML).not.toMatch(/q-cg-sub-name[^>]*><i class="fa /);
    });

    test('真实方法：slot 没有 image（mock metadata）→ 回退 fallbackIcon', () => {
        const { Cls } = loadPanel();
        const container = { innerHTML: '' };
        const md = { realmConfig: [{ name: '武者' }], equipmentRarities: [{ name: 'white', displayName: '白' }], equipmentSlotConfig: { weapon: { name: '武器', fallbackIcon: 'fa-khanda' } }, equipmentTemplates: [{ type: 'weapon', nameSuffixes: [['铁']] }] };
        const game = { metadata: md, collectionSystem: { getEquipmentCategories: () => [] }, persistentState: { collection: { equipmentTypes: [], rewardedCategories: [] } } };
        new Cls(game).renderEquipment(container, null, 0, 0);
        expect(container.innerHTML).toContain('<i class="fa fa-khanda text-ink-soft"></i>');
        expect(container.innerHTML).not.toContain('q-cg-slot-img');
    });
});

describe('B6 · 副本卡片标题圆盘用封面图（game.js::createDungeonCard）', () => {
    test('源码：圆盘 <img class="q-dungeon-icon-img" src=封面>；封面 URL 只在 _dungeonCoverUrl 一处拼；dungeon.icon 只做 onerror 兜底', () => {
        const body = sliceMethod(GAME_SRC, 'createDungeonCard(');
        expect(body).toContain('q-dungeon-icon-img');
        expect(body).not.toContain('Images/qstyle/dungeon-');          // 路径不在卡片里拼
        expect(body).toContain('this._dungeonCoverUrl(');
        expect(body).toContain('dungeon.icon');
        expect(body).toMatch(/q-dungeon-icon-\$\{dungeon\.type\}/);   // 语义色 class 保留
        const helper = sliceMethod(GAME_SRC, '_dungeonCoverUrl(');
        expect(helper).toContain('Images/qstyle/dungeon-${dungeon.id}.webp');
    });

    test('真实方法：4 个秘境的封面图都在磁盘上', () => {
        for (const d of Object.values(gameMetadata.resourceDungeons)) {
            expect(existsSync(new URL(`Images/qstyle/dungeon-${d.id}.webp`, ROOT)), d.id).toBe(true);
        }
    });
});

describe('CSS · 剪影 / 图标尺寸（index.html）', () => {
    test('.q-cg-cell-off .q-cg-img 剪影（filter: brightness(0) + opacity）；.q-cg-img / .q-cg-slot-img / .q-dungeon-icon-img 有尺寸约束 + object-fit', () => {
        // 最后一个 <style> 块 = Q 版词汇表（第一个是 @font-face）
        const style = HTML.slice(HTML.lastIndexOf('\n    <style>'), HTML.indexOf('</style>', HTML.lastIndexOf('\n    <style>')));
        expect(style).toMatch(/\.q-cg-cell-off \.q-cg-img\s*\{[^}]*brightness\(0\)/);
        expect(style).toMatch(/\.q-cg-img\s*\{[^}]*object-fit:/);
        expect(style).toMatch(/\.q-cg-slot-img\s*\{[^}]*object-fit:/);
        expect(style).toMatch(/\.q-dungeon-icon-img\s*\{[^}]*object-fit:/);
    });
});
