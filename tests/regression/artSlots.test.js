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
 *
 * 2026-12-20 追加「敌人立绘覆盖」：玩家 report「有部分怪物没有图片」——audit-images 只查「引用的文件在不在」，
 * 查不出「某只怪没被引用」。副本精英就是这样：dungeon.js 拿「精英xxx」全名查 enemyTypes 查不到 → id 退化 → 没立绘。
 * 这里锁「所有能生成的怪 → ENEMY_ART → 磁盘文件」三层都在（dungeon.js 的名字解析在 tests/dungeon/dungeon.test.js 锁）。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const ROOT = new URL('../../', import.meta.url);
const norm = s => s.replace(/\r\n/g, '\n');
const PANEL_SRC = norm(readFileSync(new URL('collectionPanel.js', ROOT), 'utf8'));
const GAME_SRC = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接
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
    // 2026-12-29 game 拆分：壳 class 形态 `    name(…) {` 与补丁挂载形态 `    P.name = function` 都支持
    let i = src.indexOf('    ' + sig);
    if (i < 0) {
        const name = sig.replace(/\(.*/, '');
        i = src.indexOf(`    P.${name} = `);
        expect(i, sig).toBeGreaterThan(0);
    }
    const rest = src.slice(i + 1);
    const m = rest.search(/\n    (?:[A-Za-z_]+\([^)]*\) \{|P\.\w+ = (?:async )?function|\/\/ ====|\/\*\*)/);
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

    test('真实方法：8 个槽位 imagesByRealm 派生（武者境复用单图；炼气起派生 -2-..-6-）+ 图鉴 realmIdx 0 显示单图 + onerror 兜底', () => {
        for (const slot of Object.values(gameMetadata.equipmentSlotConfig)) {
            expect(existsSync(new URL(slot.image, ROOT)), slot.image).toBe(true);
            expect(slot.imagesByRealm, slot.image).toHaveLength(6);
            expect(slot.imagesByRealm[0], slot.image).toBe(slot.image);   // 武者境 = 现有单图，不派生 -1- 文件
            expect(slot.imagesByRealm[1], slot.image).toBe(slot.image.replace(/-cut\.webp$/, '-2-cut.webp'));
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
            const slot = gameMetadata.equipmentSlotConfig[t];
            expect(slot.image, t).toMatch(/^Images\/qstyle\/equip-[\w-]+-cut\.webp$/);
            // 当前浏览境界（realmIdx 0 → 武者境）显示单图本身；onerror 兜底同图（高境界变体没出的 404 走兜底）
            expect(container.innerHTML, t).toContain(`class="q-cg-slot-img" src="${slot.image}"`);
            expect(container.innerHTML, t).toContain(`onerror="this.src='${slot.image}'"`);
        }
        // 每个装备模板一行槽位名，每行一个 img，没有 FA
        const rows = container.innerHTML.split('q-cg-sub-name').length - 1;
        expect(rows).toBeGreaterThan(0);
        expect((container.innerHTML.match(/q-cg-slot-img/g) || []).length).toBe(rows);
        expect(container.innerHTML).not.toMatch(/q-cg-sub-name[^>]*><i class="fa /);
    });

    test('真实方法：图鉴切到高境界（realmIdx 4 元婴）→ 槽位图标跟着换 -5- 变体', () => {
        const { Cls } = loadPanel();
        const container = { innerHTML: '' };
        const game = {
            metadata: gameMetadata,
            collectionSystem: { getEquipmentCategories: () => [{ realmIdx: 4, rarity: { name: 'white' }, equipKeys: [] }] },
            persistentState: { collection: { equipmentTypes: [], rewardedCategories: [] } }
        };
        new Cls(game).renderEquipment(container, null, 4, 0);
        expect(container.innerHTML).toContain('src="Images/qstyle/equip-weapon-5-cut.webp"');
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

/**
 * 以下是「等图期间」的接入代码：图还没出，但代码先做好——资源表字段（image）→ 渲染处「有 image 用 <img>，否则 FA」。
 * 每组两条：「源码 + 真实方法（FA 兜底现在就不炸）」现在必须绿；「资源表 → 磁盘」在图到之前红（用 test.skipIf 等图到位后去掉）。
 */
const QMAP_SRC = norm(readFileSync(new URL('qmap-sect.js', ROOT), 'utf8'));   // 2026-12-29 拆分：_qmapBuildSectLayer 归 sect
const B2D_UI_SRC = norm(readFileSync(new URL('battle2d-ui.js', ROOT), 'utf8'));
import { JadeShop } from '../../jadeShop.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadGameSrc } from '../utils/loadGameSrc.js';

describe('B2 · 宗门建筑标用建筑图（qmap-sect.js::_qmapBuildSectLayer ← metadata.sect.features[].image）', () => {
    // qmap.js 把方法挂在闭包里的 P 上（8 空格缩进）；sliceMethod 认 4 空格的 `    name(`，这里把签名行改写后再切
    const sectLayerSrc = () => {
        const src = QMAP_SRC
            .replace('    P._qmapBuildSectLayer = function () {', '    _qmapBuildSectLayer() {')
            .replace('    P._qmapSyncSectLayer = function () {', '    _qmapSyncSectLayer() {');   // 下一个方法 → sliceMethod 的结束锚
        return sliceMethod(src, '_qmapBuildSectLayer(');
    };
    test('源码：feature 有 image → <img class="q-sect-node-img">；否则 <i class="fa ${f.icon}">（老存档 / mock 不带 image 不炸）', () => {
        const body = sectLayerSrc();
        expect(body).toContain('q-sect-node-img');
        expect(body).toContain('f.image');
        expect(body).toContain('<i class="fa ${f.icon}"></i>');
        // CSS：有图的圆钮去掉底色（建筑图自带立体感），img 脚底对齐；脚下 ::after 画椭圆投影（和角色阴影同语言）
        const css = HTML.slice(HTML.lastIndexOf('\n    <style>'));
        expect(css).toMatch(/\.q-sect-node-img\s*\{[^}]*object-fit:\s*contain/);
        expect(css).toMatch(/\.q-sect-node-has-img \.q-sect-node-icon\s*\{[^}]*background:\s*(?:none|transparent)/);
        expect(css).toMatch(/\.q-sect-node-has-img \.q-sect-node-icon::after\s*\{[^}]*border-radius:\s*50%/);
    });

    test('真实方法（slice 函数体跑）：feature 都没有 image（图未出）→ 全 FA 圆钮；带 image → <img> 且 onerror 回退 FA', () => {
        const run = (features) => {
            const layer = fakeEl('div');
            const document = { createElement: (t) => fakeEl(t), getElementById: (id) => (id === 'sect-feature-layer' ? layer : null) };
            const src = sectLayerSrc();
            const fn = new Function('document', 'return function _qmapBuildSectLayer() {' + src.slice(src.indexOf('{') + 1, src.lastIndexOf('}')) + '}')(document);
            fn.call({ isSectMap: () => true, metadata: { sect: { features } }, _interactSectFeature() {} });
            return layer.children.filter(c => c.classList.contains('q-sect-node'));
        };
        const N = gameMetadata.sect.features.length;
        // 现在：真实 metadata，没有 image（mock 成旧表形态；真表 2026-12-19 起已登记 image，见下一条）
        const now = run(gameMetadata.sect.features.map(({ image, ...rest }) => rest));
        expect(now).toHaveLength(N);
        expect(now.every(n => n.classList.contains('q-sect-node-has-img') === false && n.innerHTML.includes('<i class="fa fa-') && !n.innerHTML.includes('<img'))).toBe(true);
        // 图到之后：features 带 image
        const later = run(gameMetadata.sect.features.map(f => ({ ...f, image: f.image || `Images/qstyle/sect-${f.id}-cut.webp` })));
        expect(later.every(n => n.classList.contains('q-sect-node-has-img') && /<img class="q-sect-node-img" src="Images\/qstyle\/sect-[\w-]+-cut\.webp"/.test(n.innerHTML))).toBe(true);
        expect(later.every(n => !/<i class="fa fa-/.test(n.innerHTML.replace(/onerror="[^"]*"/, '')))).toBe(true);
        const first = gameMetadata.sect.features[0];
        // 图 404 → 回退这个 feature 的 FA（先取父节点：outerHTML 换掉后 this 已脱离 DOM）
        expect(later[0].innerHTML).toContain(`data-fa="<i class='fa ${first.icon}'></i>" onerror="var n=this.closest('.q-sect-node');this.outerHTML=this.dataset.fa;n.classList.remove('q-sect-node-has-img')"`);
        expect(later.map(n => n.dataset.feature)).toEqual(gameMetadata.sect.features.map(f => f.id));
    });

    test('资源表：每个 feature 都登记了 image，绿幕版全在磁盘上（传送阵 2026-12-22 退役后 10 个 feature）', () => {
        expect(gameMetadata.sect.features).toHaveLength(10);
        for (const f of gameMetadata.sect.features) {
            expect(f.image, f.id).toBe(`Images/qstyle/sect-${f.id}-cut.webp`);
            expect(existsSync(new URL(f.image, ROOT)), f.image).toBe(true);
        }
    });

    test('元数据不走浏览器缓存（玩家 report：图接上了宗门建筑标仍是 FA 圆钮——/api/metadata 被启发式缓存，拿到的是没有 image 字段的旧表）：客户端 fetch 带 cache: "no-store"，服务端响应带 Cache-Control: no-store', () => {
        const body = sliceMethod(GAME_SRC, 'async fetchGameMetadata(');
        expect(body).toMatch(/fetch\('\/api\/metadata',\s*\{[^}]*cache:\s*'no-store'/);
        const server = norm(readFileSync(new URL('server.js', ROOT), 'utf8'));
        const route = server.slice(server.indexOf("app.get('/api/metadata'"));
        expect(route.slice(0, route.indexOf('});'))).toMatch(/set\('Cache-Control',\s*'no-store'\)/);
    });

    test('元数据服务端热重载（2026-12-28 事故：12-22 启动的服务顶层 import 固化旧表，玩家「世界地图只有主岛页签」——第四批 worldMapPages 是 12-27 写进文件的）：server.js 不顶层 import game-metadata.js，接口每次按 mtime 判断重载', () => {
        const server = readFileSync(new URL('server.js', ROOT), 'utf8');
        expect(server).not.toMatch(/import\s+gameMetadata\s+from/);        // 顶层 import = 进程生命周期固化
        expect(server).toContain('loadGameMetadata');
        expect(server).toMatch(/statSync\(METADATA_PATH\)\.mtimeMs/);      // 按文件 mtime 判断
        expect(server).toMatch(/import\(`\.\/game-metadata\.js\?t=/);      // query 绕过 ESM 缓存
    });
});

describe('B3 · 仙玉商店商品图（game.js::renderVIPShopItems ← JadeShop.SHOP_ITEMS[].image）', () => {
    test('源码：item.image 有 → <img class="q-shop-icon-img">（和灵石商店药水同一套 class）；否则 ICONS[key] FA', () => {
        const body = sliceMethod(GAME_SRC, 'renderVIPShopItems(');
        expect(body).toContain('item.image');
        expect(body).toContain('q-shop-icon-img');
        expect(body).toMatch(/<i class="fa \$\{ICONS\[key\] \|\| 'fa-box-open'\}"><\/i>/);
    });

    test('真实方法：SHOP_ITEMS 不带 image（mock）→ 全 FA；带 image → 全 <img>', () => {
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        const container = fakeEl('div'); container.id = 'vip-shop-items';
        const balance = fakeEl('div'); balance.id = 'vip-shop-jade-balance';
        env.sandbox.document = { getElementById: (id) => (id === 'vip-shop-items' ? container : id === 'vip-shop-jade-balance' ? balance : null) };
        env.sandbox.JadeShop = { SHOP_ITEMS: JadeShop.SHOP_ITEMS.map(({ image, ...rest }) => rest) };   // 老存档 / 旧表形态：没有 image
        g.persistentState = { resources: { jade: 0 } };
        g.renderVIPShopItems();
        expect(JadeShop.SHOP_ITEMS.length).toBe(14);
        expect((container.innerHTML.match(/<div class="q-shop-icon q-shop-icon-[\w]+"><i class="fa /g) || []).length).toBe(14);
        expect(container.innerHTML).not.toContain('q-shop-icon-img');   // 商品图标位全 FA（价签的货币图 q-res-img 合法）
        // 图到之后
        env.sandbox.JadeShop = { SHOP_ITEMS: JadeShop.SHOP_ITEMS.map(i => ({ ...i, image: i.image || `Images/qstyle/shop-${i.id}-cut.webp` })) };
        g.renderVIPShopItems();
        expect((container.innerHTML.match(/<img class="q-shop-icon-img" src="Images\/qstyle\/shop-[\w-]+-cut\.webp"/g) || []).length).toBe(14);
        expect(container.innerHTML).not.toMatch(/<div class="q-shop-icon[^"]*"><i class="fa /);
    });

    test('资源表：14 件商品都登记了 image，文件在磁盘上（B3 绿幕版 2026-12-19 已出）；突破石 ×5 / ×20 共用一张', () => {
        for (const item of JadeShop.SHOP_ITEMS) {
            expect(item.image, item.id).toMatch(/^Images\/qstyle\/shop-[\w-]+-cut\.webp$/);
            expect(existsSync(new URL(item.image, ROOT)), item.image).toBe(true);
        }
        expect(JadeShop.SHOP_ITEMS.find(i => i.id === 'breakthrough_x5').image).toBe(JadeShop.SHOP_ITEMS.find(i => i.id === 'breakthrough_x20').image);
        // 真实方法：现在全部 <img>、0 FA
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        const container = fakeEl('div'); container.id = 'vip-shop-items';
        env.sandbox.document = { getElementById: (id) => (id === 'vip-shop-items' ? container : null) };
        env.sandbox.JadeShop = JadeShop;
        g.persistentState = { resources: { jade: 0 } };
        g.renderVIPShopItems();
        expect((container.innerHTML.match(/<img class="q-shop-icon-img" src="Images\/qstyle\/shop-/g) || []).length).toBe(14);
        expect(container.innerHTML).not.toMatch(/q-shop-icon q-shop-icon-\w+"><i class="fa /);
    });
});

describe('B10 · HUD 资源 pill 用图标（index.html ← res-{id}-cut.webp）', () => {
    test('源码：6 个 pill 有 data-art="res-xxx" + <i class="fa"> 兜底；玄铁不再和仙玉撞 fa-gem；_applyHudArt 有图换 <img>', () => {
        const pills = HTML.slice(HTML.indexOf('<!-- 资源（图标 + 数值胶囊） -->'), HTML.indexOf('<!-- 资源（图标 + 数值胶囊） -->') + 3000);
        expect((pills.match(/class="hud-pill[^"]*"[^>]*data-art="res-/g) || []).length).toBe(6);
        expect(pills).toMatch(/data-art="res-iron"[^>]*>\s*<i class="fa fa-(?!gem)/);
        expect(pills).toMatch(/data-art="res-jade"[^>]*>\s*<i class="fa fa-gem/);         // 仙玉保留 gem
        const fn = sliceMethod(GAME_SRC, '_applyHudArt(');
        expect(fn).toContain('data-art');
        expect(fn).toContain('hud-pill-img');
        expect(fn).toContain('hudUrl');
        expect(GAME_SRC).toMatch(/this\._applyHudArt\(\);/);                           // init 里调
        expect(QART_SRC).toMatch(/function hudUrl\(/);
        // CSS：img 遮住紧跟的 FA；img 没了 FA 回来
        const css = HTML.slice(HTML.lastIndexOf('\n    <style>'));
        expect(css).toMatch(/\.hud-pill-img \+ i\.fa\s*\{\s*display:\s*none/);
    });

    test('真实方法（HUD_ART 登记 6 张 → 6 个 pill 全换 <img class="hud-pill-img">、FA 留着；没登记的 key / hudUrl 为 null → FA 原样；幂等）', () => {
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        const KEYS = ['res-spirit-stone', 'res-herb', 'res-iron', 'res-breakthrough', 'res-jade', 'res-power'];
        const pill = (art, icon) => { const p = fakeEl('div'); p.dataset.art = art; const i = fakeEl('i'); i.className = 'fa ' + icon; p.appendChild(i); const span = fakeEl('span'); p.appendChild(span); return p; };
        const pills = [...KEYS.map(k => pill(k, 'fa-x')), pill('res-unknown', 'fa-y')];
        const document = { createElement: (t) => fakeEl(t), querySelectorAll: (sel) => (sel === '.hud-pill[data-art]' ? pills : []) };
        env.sandbox.document = document;
        // 沙箱里跑的是真实 qart.js：HUD_ART 6 张全登记 → 6 个 pill 全换，src = key 对应的 -cut.webp；FA 留在后面（CSS 遮）
        expect(typeof env.sandbox.QArt.hudUrl).toBe('function');
        g._applyHudArt();
        KEYS.forEach((k, n) => {
            expect(pills[n].children[0].className).toBe('hud-pill-img');
            expect(pills[n].children[0].src).toBe(`Images/qstyle/${k}-cut.webp`);
            expect(pills[n].children[1].className).toBe('fa fa-x');
            expect(pills[n].children).toHaveLength(3);
        });
        expect(pills[6].children).toHaveLength(2);                                     // 没登记的 key → 不动
        g._applyHudArt();                                                               // 幂等
        expect(pills.filter(p => p.children.length === 3)).toHaveLength(6);
        // hudUrl 为 null（图表撤回 / QArt 没挂）→ 不动 DOM
        env.sandbox.window.QArt = { hudUrl: () => null };
        const p2 = pill('res-iron', 'fa-x'); p2.dataset.art = 'res-iron';
        env.sandbox.document = { createElement: (t) => fakeEl(t), querySelectorAll: () => [p2] };
        g._applyHudArt();
        expect(p2.children).toHaveLength(2);
    });
});

describe('A1 · 战斗技能栏图标（battle2d-ui.js::skillIcon / 普攻 → QArt.skillUrl）', () => {
    test('源码：ui 里 4 处图标 URL 都收口到 skillImg → QArt.skillUrl（有 Q 版图用图，否则回退旧 jpg）；SKILL_TYPES 用 imageId 不再写死文件名；skillUrl 在 qart.js', () => {
        expect(B2D_UI_SRC).not.toMatch(/cfg\.icon/);
        expect((B2D_UI_SRC.match(/\$\{skillImg\(/g) || []).length).toBe(3);         // 普攻 + 未装备 ×2
        expect((B2D_UI_SRC.match(/skillImg\((?:skill|skillTree)\.(?:imageId|baseImageId)\)/g) || []).length).toBe(2);   // skillIcon 里两处
        expect(B2D_UI_SRC).toMatch(/const skillImg = \(imageId\) => \{[^}]*QArt\.skillUrl/);
        expect(QART_SRC).toMatch(/function skillUrl\(/);
        expect(QART_SRC).toMatch(/const SKILL_ART = \{/);
    });

    test('真实沙箱：skillUrl(0..24) 全部指向 Images/qstyle/skill-N-cut.webp（绿幕版 2026-12-19 已出 25 张），文件在磁盘上；普攻 0 不再回退旧 jpg', () => {
        const env = loadRealGame();
        const QArt = env.sandbox.QArt;
        for (let id = 0; id <= 24; id++) {
            const url = QArt.skillUrl(id);
            expect(url, `imageId ${id}`).toBe(`Images/qstyle/skill-${id}-cut.webp`);
            expect(existsSync(new URL(url, ROOT)), url).toBe(true);
        }
        expect(QArt.skillUrl(undefined)).toBe('Images/skill-1.jpg');     // 没传 imageId 的老路径仍回退旧图，不炸
        expect(QArt.skillUrl(99)).toBe('Images/skill-99.jpg');           // 表外 id 回退旧图
    });

    test('源码：Q 版图是透明菱形底牌（60% 不透明）→ 按钮 <img> 用 object-contain 不裁角，按钮底色改透明（否则露出 bg-primary / bg-accent 方底）', () => {
        // 2026-12-29 game 拆分：用旧终点口径（不含 P. 分支）——battle2d-ui.js 是纯挂载文件，
        // 旧扫描「过切」到下一挂载方法之后的区域，第 3 处 class 在过切区内；加 P. 分支会提前截断只数到 2
        const b2dSlice = (src, sig) => {
            const i = src.indexOf('    ' + sig);
            expect(i, sig).toBeGreaterThan(0);
            const rest = src.slice(i + 1);
            const m = rest.search(/\n    (?:[A-Za-z_]+\([^)]*\) \{|\/\/ ====|\/\*\*)/);
            return src.slice(i, i + 1 + (m > 0 ? m : rest.length));
        };
        const body = b2dSlice(B2D_UI_SRC.replace('    P._b2dBuildSkillButtons = function () {', '    _b2dBuildSkillButtons() {'), '_b2dBuildSkillButtons(');
        expect(body).not.toMatch(/object-cover/);
        expect((body.match(/class="q-skill-btn-img"/g) || []).length).toBe(3);
        expect(body).not.toMatch(/className = 'btn-primary bg-(?:primary|accent)/);
        const css = HTML.slice(HTML.lastIndexOf('\n    <style>'));
        expect(css).toMatch(/#attack-skills button\.q-skill-btn\s*\{[^}]*background:\s*transparent/);
        expect(css).toMatch(/\.q-skill-btn-img\s*\{[^}]*object-fit:\s*contain/);
    });
});

describe('B4 · 灵石商店白装宝箱（game.js::renderShop ← metadata.shop.items[].image）', () => {
    const renderShop = (items) => {
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        const container = fakeEl('div'); container.id = 'shop-items';
        const balance = fakeEl('div'); balance.id = 'shop-balance';
        env.sandbox.document = { getElementById: (id) => (id === 'shop-items' ? container : id === 'shop-balance' ? balance : null) };
        g.metadata = { shop: { items } };
        g.persistentState = { resources: { spiritStones: 9999 } };
        g.renderShop();
        return container.innerHTML;
    };

    test('源码：图标取 URL 收口到 itemArt（item.image 优先 → 药水表 POTION_IMAGES → null 走 FA），不再按 type === consumable 把宝箱排除在外', () => {
        const body = sliceMethod(GAME_SRC, 'renderShop(');
        expect(body).toContain('const itemArt = (item) =>');
        expect(body).toMatch(/const itemArt = \(item\) => item\.image \|\| [^;]*POTION_IMAGES/);
        expect(body).not.toMatch(/const potionArt = /);
        expect(body).toContain('itemArt(item)');
        // onerror：图 404 → 换回 FA 圆钮（data-fa 内层单引号，和 B2 同一套写法）
        expect(body).toContain(`data-fa="<i class='fa \${faIcon}'></i>" onerror="this.outerHTML=this.dataset.fa"`);
    });

    test('真实方法：真实 shop.items → 6 药水 + 白装宝箱 + 5 灵石蛋全 <img>（item.image / POTION_IMAGES），0 个裸 FA（FA 只在 data-fa 兜底属性里）', () => {
        const items = gameMetadata.shop.items;
        expect(items).toHaveLength(12);                               // 6 药水 + 白装宝箱 + 5 灵石蛋（2026-12-29 坊市上架）
        const box = items.find(i => i.id === 'white_equipment_box');
        expect(box.type).toBe('random_equipment');
        expect(box.image).toBe('Images/qstyle/shop-box-white-cut.webp');
        expect(existsSync(new URL(box.image, ROOT)), box.image).toBe(true);
        const eggs = items.filter(i => i.type === 'pet_egg');
        expect(eggs).toHaveLength(5);
        const html = renderShop(items);
        expect((html.match(/<img class="q-shop-icon-img" src="/g) || []).length).toBe(12);
        expect(html).toContain(`src="Images/qstyle/shop-box-white-cut.webp"`);
        expect(html).not.toMatch(/q-shop-icon q-shop-icon-\w+"><i class="fa /);   // 外壳里直接是 FA = 没走图
        // 12 商品兜底 + 12 价签灵石图兜底（2026-12-29 价签换 Q 版灵石图，resIconImg 的 FA 兜底也带 data-fa）
        expect((html.match(/data-fa="/g) || []).length).toBe(24);
    });

    test('真实方法：item 没有 image（老 metadata）→ 宝箱回退 fa-box-open FA；药水仍走 POTION_IMAGES', () => {
        const items = gameMetadata.shop.items.map(({ image, ...rest }) => rest);
        const html = renderShop(items);
        expect(html).toMatch(/q-shop-icon-box"><i class="fa fa-box-open"><\/i><\/div>/);
        expect((html.match(/<img class="q-shop-icon-img"/g) || []).length).toBe(6);
    });

    test('真实方法：item.image 指向不存在的路径 → onerror 把 <img> 换回该商品 key 的 FA', () => {
        const items = gameMetadata.shop.items.map(i => ({ ...i, image: i.id === 'white_equipment_box' ? 'Images/qstyle/nope.webp' : undefined }));
        const html = renderShop(items);
        expect(html).toMatch(/<img class="q-shop-icon-img" src="Images\/qstyle\/nope\.webp" alt="白色装备箱" data-fa="<i class='fa fa-box-open'><\/i>" onerror="this\.outerHTML=this\.dataset\.fa"/);
        // 药水没登记 image → 仍走 POTION_IMAGES（item.image 优先，不是「只认 image」）
        expect((html.match(/src="Images\/qstyle\/potion-/g) || []).length).toBe(6);
    });
});

/** 最小假元素：innerHTML 存字符串，className 和 classList 同步；够 _qmapBuildSectLayer / renderVIPShopItems / _applyHudArt 用 */function fakeEl(tag) {
    const el = { tag, children: [], dataset: {}, style: {}, _html: '', _attrs: {}, _cls: new Set(),
        get className() { return [...el._cls].join(' '); },
        set className(v) { el._cls = new Set(String(v).split(/\s+/).filter(Boolean)); } };
    el.classList = {
        add(...c) { c.forEach(x => el._cls.add(x)); }, remove(...c) { c.forEach(x => el._cls.delete(x)); },
        contains(c) { return el._cls.has(c); }, toggle(c, f) { f ? el._cls.add(c) : el._cls.delete(c); } };
    Object.defineProperty(el, 'innerHTML', { get() { return el._html; }, set(h) { el._html = h; el.children = []; } });
    el.setAttribute = (k, v) => { el._attrs[k] = v; };
    el.getAttribute = (k) => el._attrs[k];
    el.appendChild = (c) => { el.children.push(c); c.parent = el; return c; };
    el.insertBefore = (c, ref) => { el.children.splice(el.children.indexOf(ref), 0, c); c.parent = el; return c; };
    el.remove = () => { if (el.parent) el.parent.children = el.parent.children.filter(x => x !== el); };
    el.addEventListener = () => {};
    el.querySelector = (sel) => el.querySelectorAll(sel)[0] || null;
    el.querySelectorAll = (sel) => {                       // 只支持 "img.xxx" / "i.fa"（tag.class）和 "span"（纯 tag）
        const m = sel.match(/^(\w+)(?:\.([\w-]+))?$/); if (!m) return [];
        return el.children.filter(c => c.tag === m[1] && (!m[2] || el._clsOf(c).has(m[2])));
    };
    el._clsOf = (c) => c._cls || new Set();
    return el;
}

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

describe('B9 · 顶部随身按钮图标（game.js::_applyDockArt ← qart.js::DOCK_ART）', () => {
    const sliceMethod = (src, sig) => {
        // 2026-12-29 game 拆分：壳 class 形态与补丁挂载形态都支持
        let i = src.indexOf('    ' + sig);
        if (i < 0) {
            const name = sig.replace(/\(.*/, '');
            i = src.indexOf(`    P.${name} = `);
            expect(i, sig).toBeGreaterThan(0);
        }
        const rest = src.slice(i + 1);
        const m = rest.search(/\n    (?:[A-Za-z_]+\([^)]*\) \{|P\.\w+ = (?:async )?function|\/\/ ====|\/\*\*)/);
        return src.slice(i, i + 1 + (m > 0 ? m : rest.length));
    };
    const run = (dockUrl, dom) => {
        const src = sliceMethod(GAME_SRC, '_applyDockArt(');
        const fn = new Function('document', 'window', 'return function _applyDockArt() {' + src.slice(src.indexOf('{') + 1, src.lastIndexOf('}')) + '}')(dom, { QArt: { dockUrl } });
        fn.call({});
    };
    const mkBtn = (id) => { const b = fakeEl('button'); b.id = id; b.appendChild(fakeEl('i')); b.appendChild(fakeEl('span')); return b; };

    test('真实方法：DOCK_ART 没登记 → 不注入 img（FA 顶着，不多发请求）；登记了 → 注入 <img class="dock-icon-img">，幂等', () => {
        const btns = [mkBtn('open-inventory-btn'), mkBtn('skill-tree-btn')];
        const dom = { createElement: (t) => fakeEl(t), querySelectorAll: (sel) => (sel === '.hud-top-btn' ? btns : []) };
        run(() => null, dom);
        expect(btns.every(b => b.children.filter(c => c.tag === 'img').length === 0)).toBe(true);
        run((id) => (id === 'open-inventory-btn' ? 'Images/qstyle/dock-inventory-cut.webp' : null), dom);
        const imgs = btns[0].children.filter(c => c.tag === 'img');
        expect(imgs).toHaveLength(1);
        expect(imgs[0].className).toBe('dock-icon-img');
        expect(imgs[0].src).toBe('Images/qstyle/dock-inventory-cut.webp');
        expect(btns[1].children.filter(c => c.tag === 'img')).toHaveLength(0);
        run((id) => (id === 'open-inventory-btn' ? 'Images/qstyle/dock-inventory-cut.webp' : null), dom);
        expect(btns[0].children.filter(c => c.tag === 'img')).toHaveLength(1);          // 幂等
        imgs[0].onerror();                                                                // 404 → img 移除 → FA 回来
        expect(btns[0].children.filter(c => c.tag === 'img')).toHaveLength(0);
    });

    test('顶部自动按钮：updateAutoBattleDockButton 切换状态后 img 还在（它每次改写图标 / 文字，不能把 _applyDockArt 注入的 <img> 抹掉）', () => {
        const env = loadRealGame();
        const g = createGameInstance(env.Game);
        const btn = fakeEl('button'); btn.id = 'auto-battle-btn';
        const i = fakeEl('i'); i.className = 'fa fa-bolt text-gold-dark'; btn.appendChild(i);
        const span = fakeEl('span'); span.textContent = '自动'; btn.appendChild(span);
        const byId = { 'auto-battle-btn': btn };
        env.sandbox.document = {
            createElement: (t) => fakeEl(t),
            getElementById: (id) => byId[id] || null,
            querySelectorAll: (sel) => (sel === '.hud-top-btn' ? [btn] : []),
        };
        g._applyDockArt();
        expect(btn.children.filter(c => c.tag === 'img')).toHaveLength(1);          // 真实 DOCK_ART 登记了 auto-battle-btn
        g.updateAutoBattleDockButton(true);                                           // 开
        expect(btn.children.filter(c => c.tag === 'img')).toHaveLength(1);          // img 不能被抹
        expect(btn.querySelector('i.fa').className).toContain('fa-pause');
        expect(btn.querySelector('span').textContent).toBe('自动中');
        g.updateAutoBattleDockButton(false);                                          // 关
        expect(btn.children.filter(c => c.tag === 'img')).toHaveLength(1);
        expect(btn.querySelector('i.fa').className).toContain('fa-bolt');
        expect(btn.querySelector('span').textContent).toBe('自动');
    });

    test('qart.js::DOCK_ART + dockUrl 导出；index.html CSS：顶部按钮有 img 时 FA / 文字隐掉、图居中', () => {
        expect(QART_SRC).toMatch(/const DOCK_ART = \{/);
        expect(QART_SRC).toMatch(/function dockUrl\(btnId\)/);
        expect(QART_SRC).toMatch(/HUD_ART, DOCK_ART,/);
        expect(QART_SRC).toMatch(/hudUrl, dockUrl, [\w, ]*stageOf/);   // 中间可能插 fxUrl 等新导出，顺序不敏感
        const style = HTML.slice(HTML.lastIndexOf('\n    <style>'), HTML.indexOf('</style>', HTML.lastIndexOf('\n    <style>')));
        expect(style).toMatch(/\.hud-top-btn \.dock-icon-img\s*\{[^}]*object-fit:\s*contain/);
        expect(style).toMatch(/\.hud-top-btn:has\(\.dock-icon-img\) i\.fa\s*\{\s*visibility:\s*hidden/);
        expect(style).toMatch(/\.hud-top-btn:has\(\.dock-icon-img\) > span\s*\{\s*visibility:\s*hidden/);
    });

    test('qart.js::HUD_ART 登记的 6 张图必须在磁盘上，key 和 index.html 里 .hud-pill[data-art] 一一对应', () => {
        const live = [...QART_SRC.matchAll(/^\s+'([a-z-]+)':\s*'(Images\/qstyle\/res-[\w-]+-cut\.webp)',/gm)];
        expect(live).toHaveLength(6);
        for (const [, key, p] of live) expect(existsSync(new URL(p, ROOT)), p).toBe(true);
        const domKeys = [...HTML.matchAll(/class="hud-pill[^"]*"[^>]*data-art="([a-z-]+)"/g)].map(m => m[1]);
        expect(domKeys).toHaveLength(6);
        expect(domKeys.sort()).toEqual(live.map(m => m[1]).sort());
    });

    test('qart.js::DOCK_ART 登记的图必须在磁盘上（出一张登记一张；没出图的留注释行）', () => {
        const live = [...QART_SRC.matchAll(/^\s+'([a-z-]+)':\s*'(Images\/qstyle\/dock-[\w-]+-cut\.webp)',/gm)];
        for (const [, , p] of live) expect(existsSync(new URL(p, ROOT)), p).toBe(true);
    });

    test('audit-images --missing 为 0（待出的图行尾标「// 图待出」豁免，单列提醒）', () => {
        const out = execFileSync(process.execPath, ['scripts/art/audit-images.mjs', '--missing'], { cwd: new URL('.', ROOT), encoding: 'utf8' });
        expect(out).toMatch(/=== 引用了但磁盘上不存在 \(0\) ===/);
    });
});

// ==================== 敌人立绘覆盖（2026-12-20 玩家 report「有部分怪物没有图片」）====================
// audit-images 只查「引用的文件在不在」，查不出「某只怪没被引用」——后者才是玩家看到的占位圆球。
// 这里的契约分三层：① enemyTypes 每一行（能生成的全集）都登记 ENEMY_ART 且文件在磁盘上；② 所有引用怪名的表
// （mapEnemyMapping / mapEnemyZones / mapChapters / resourceDungeons）里的名字都在 enemyTypes 里；③ 磁盘上的
// enemy-*-cut.webp 都被登记（出了图忘接 = 白出）。
// 死配置豁免：enemyTypes 里不在任何池子的行玩家遇不到，单列出来不炸。
// wind_demon 风魔 2026-12-26 已收编峡谷「风魔洞窟」章 BOSS 池（mapping/zones/右段），移出本名单。
// PENDING_WORLD_ART：第四批 45 只新世界怪（2026-12-27）已全部接入 metadata 怪池 + ENEMY_ART + ART_FACING，
// 白名单清零，④ 恢复严格。冥泽雾魅/幽冥灯魂（补出图的 2 只）在 art.md 登记为 ⏳，
// gen_enemy_art.py 按磁盘存在性过滤（缺图 → 走几何占位），图到库后重跑生成器即自动接线。
const PENDING_WORLD_ART = new Set([]);
describe('敌人立绘覆盖 · 所有能生成的怪都有 ENEMY_ART + 文件（玩家 report：部分怪物没有图片）', () => {
    const ENEMY_ART = (() => {
        const ctx = { window: {}, console }; vm.createContext(ctx); vm.runInContext(QART_SRC, ctx); return ctx.window.QArt.ENEMY_ART;
    })();
    const byName = new Map(gameMetadata.enemyTypes.map(e => [e.name, e]));
    const byId = new Map(gameMetadata.enemyTypes.map(e => [e.id, e]));

    /** 所有引用怪名的表 → 名字集合 */
    const referencedNames = () => {
        const s = new Set();
        for (const names of Object.values(gameMetadata.mapEnemyMapping || {})) names.forEach(n => s.add(n));
        for (const zones of Object.values(gameMetadata.mapEnemyZones || {})) zones.forEach(z => z.forEach(n => s.add(n)));
        for (const chapters of Object.values(gameMetadata.mapChapters || {})) chapters.forEach(c => (c.zones || []).forEach(z => z.forEach(n => s.add(n))));
        for (const d of Object.values(gameMetadata.resourceDungeons || {})) { (d.enemy_types || []).forEach(n => s.add(n)); if (d.boss_type) s.add(d.boss_type); }
        return s;
    };

    test('① enemyTypes 每一行都登记 ENEMY_ART，且文件在磁盘上（缺失 = 该怪在地图 / 副本 / 图鉴全是几何占位 / FA）', () => {
        const missing = gameMetadata.enemyTypes.filter(e => !ENEMY_ART[e.id]).map(e => `${e.id}(${e.name})`);
        const dead = new Set([]);   // wind_demon 2026-12-26 收编后移出死配置名单（峡谷「风魔洞窟」章 BOSS 池）
        expect(missing.filter(m => !dead.has(m.split('(')[0]))).toEqual([]);
        const noFile = Object.entries(ENEMY_ART).filter(([, u]) => !existsSync(new URL(u, ROOT))).map(([id, u]) => `${id}→${u}`);
        expect(noFile).toEqual([]);
    });

    test('② 所有引用怪名的表里的名字都在 enemyTypes 里（查不到 → createEnemy 返回 null / 副本怪落默认属性 + 无立绘）', () => {
        const unknown = [...referencedNames()].filter(n => !byName.has(n));
        expect(unknown).toEqual([]);
    });

    test('③ 引用到的怪都有立绘（地图 + 副本全集；这是玩家真正能看到的集合）', () => {
        const noArt = [...referencedNames()].filter(n => byName.has(n) && !ENEMY_ART[byName.get(n).id]);
        expect(noArt).toEqual([]);
    });

    test('④ ENEMY_ART 的 key 都是 enemyTypes.id（没登记的 id = 永远查不到的死行）；磁盘上的 enemy-*-cut.webp 都被登记（出了图忘接）', () => {
        const orphanIds = Object.keys(ENEMY_ART).filter(id => !byId.has(id));
        expect(orphanIds).toEqual([]);
        const registered = new Set(Object.values(ENEMY_ART).map(u => u.replace(/^Images\/qstyle\//, '')));
        const onDisk = readdirSync(new URL('Images/qstyle/', ROOT)).filter(f => /^enemy-.*-cut\.webp$/.test(f));
        expect(onDisk.filter(f => !registered.has(f) && !PENDING_WORLD_ART.has(f.replace(/-cut\.webp$/, '')))).toEqual([]);
    });

    test('⑤ 磁盘上的敌人立绘都能解码、尺寸合理（Pillow 由 build_assets 保证；这里只查文件头 + 非空，防半截文件）', () => {
        for (const u of new Set(Object.values(ENEMY_ART))) {
            const buf = readFileSync(new URL(u, ROOT));
            expect(buf.length, u).toBeGreaterThan(1000);
            expect(buf.toString('ascii', 0, 4), u).toBe('RIFF');
            expect(buf.toString('ascii', 8, 12), u).toBe('WEBP');
        }
    });
});
