/**
 * 宗门是「办事」功能的唯一入口 —— 跨文件契约
 *
 * 用户决策（2026-12-19）：「任务 / 秘境 / 主线 / 商店 / 图鉴 / 仙玉 / 充值 应该在宗门里面，随时都可以用不合理」
 * + 「dock 现在占住太多地方了」。
 *
 * 规则：
 *   - 商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉（含充值卡密）只在宗门建筑里（metadata.sect.features[].action）
 *   - dock 只留随身功能：背包 / 技能 / 灵兽 / 自动 / 攻击（index.html #hud-dock）
 *   - 建筑点击 → game.js::_interactSectFeature 按 action 直接调系统方法（不再借 dock 按钮 click，按钮已经没了）
 *   - 野外要有「回家」提示：主线 / 每日任务可交时 #return-sect-btn 上的 #sect-badge 亮（替代原 dock 红点）
 *   - dock 右下角竖排：--hud-dock: 0，地图铺到底；窄屏（≤ 720px）退回横栏
 *   - A2 世界地图底图：Images/qstyle/world-map.webp（去水印），不再引用旧 Images/world_map.jpg
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

const ROOT = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const norm = (s) => s.replace(/\r\n/g, '\n');
const GAME_SRC = norm(read('game.js'));
const INDEX_SRC = norm(read('index.html'));
const MQ_SRC = norm(read('mainQuest.js'));
const DQ_SRC = norm(read('dailyQuest.js'));
const CSS = INDEX_SRC.slice(INDEX_SRC.lastIndexOf('\n    <style>'));

const SECT_ONLY = ['shop', 'mainQuest', 'dailyQuest', 'dungeon', 'collection', 'jade'];
/** 建筑图待出（2026-12-19 新增的两个建筑）：有 image 登记、磁盘可缺 → <img> 404 回退 FA */
const ART_PENDING = ['jade-pavilion', 'sect-hall'];
const DOCK_IDS = ['open-inventory-btn', 'skill-tree-btn', 'pet-manage-btn', 'auto-battle-btn', 'dock-attack-btn'];
/** 这些 dock 按钮 id 在 2026-12-19 之前存在，现在删了；index.html 里不应再出现 */
const REMOVED_DOCK_IDS = ['shop-btn', 'main-quest-btn', 'daily-quest-btn', 'dungeon-btn', 'collection-btn', 'vip-shop-btn', 'recharge-btn'];

function sliceMethod(src, sig) {
    const i = src.indexOf('    ' + sig);
    expect(i, sig).toBeGreaterThan(0);
    const rest = src.slice(i + 1);
    const m = rest.search(/\n    (?:[A-Za-z_]+\([^)]*\) \{|\/\/ ====|\/\*\*)/);
    return src.slice(i, i + 1 + (m > 0 ? m : rest.length));
}

function mkGame(env) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = { currentBackgroundIndex: 0, mapZone: 0, player: { energy: 50, maxEnergy: 100, realm: { currentRealm: 0, currentStage: 1, currentLevel: 1 }, waypoints: ['sect'] }, resources: { spiritStones: 0 } };
    g.transientState = { battle: { inBattle: false }, sceneMonsters: [], enemy: null };
    return g;
}

describe('宗门功能归属 · game-metadata.js', () => {
    const features = gameMetadata.sect.features;

    it('每个 feature 有 action（替代旧的 panel=dock 按钮 id）；7 个宗门专属功能都在：shop / mainQuest / dailyQuest / dungeon / collection / jade(+skills / pets 野外也留)', () => {
        for (const f of features) {
            expect(f.panel, `${f.id} 还留着 panel 字段（dock 按钮已删）`).toBeUndefined();
            if (f.kind === 'panel') expect(typeof f.action, f.id).toBe('string');
        }
        const actions = features.map(f => f.action);
        for (const a of SECT_ONLY) expect(actions, `缺 ${a}`).toContain(a);
        expect(actions).toContain('skills');
        expect(actions).toContain('pets');
        expect(actions).toContain('sectHall');
        // 11 个建筑：9 旧 + 仙玉阁 + 宗门大殿
        expect(features).toHaveLength(11);
    });

    it('仙玉阁 jade-pavilion：在坊市外侧、x 等距、icon fa-gem、image 已登记（图待出，磁盘可缺）', () => {
        const jade = features.find(f => f.action === 'jade');
        expect(jade.id).toBe('jade-pavilion');
        expect(jade.label).toBe('仙玉阁');
        expect(jade.icon).toBe('fa-gem');
        expect(jade.image).toBe('Images/qstyle/sect-jade-pavilion-cut.webp');
        const shop = features.find(f => f.action === 'shop');
        expect(jade.x).toBeLessThan(shop.x);
        expect(shop.x - jade.x).toBeGreaterThanOrEqual(12);
    });

    it('宗门大殿 sect-hall：最右 x=60（11 个以掌门为中心对称）、action sectHall = 宗门建设入口（未做，提示建设中）', () => {
        const hall = features.find(f => f.action === 'sectHall');
        expect(hall.id).toBe('sect-hall');
        expect(hall.x).toBe(60);
        expect(hall.image).toBe('Images/qstyle/sect-sect-hall-cut.webp');
        const opener = sliceMethod(norm(read('game.js')), '_sectOpen(');
        expect(opener).toMatch(/sectHall:[\s\S]*建设中/);
    });

    it('x 仍等距、以掌门左右对称、nearRange < 间距一半', () => {
        const xs = features.map(f => f.x).sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(12);
        expect(xs[0]).toBe(-xs[xs.length - 1]);
        expect(gameMetadata.sect.nearRange).toBeLessThan(12 / 2);
        expect(Math.max(...xs.map(Math.abs))).toBeLessThanOrEqual(117);
    });
});

describe('宗门功能归属 · index.html', () => {
    it('dock 只剩 5 个随身按钮（背包 / 技能 / 灵兽 / 自动 / 攻击），7 个宗门专属按钮删掉', () => {
        const dock = INDEX_SRC.slice(INDEX_SRC.indexOf('<div id="hud-dock">'), INDEX_SRC.indexOf('<div id="toast-layer"'));
        for (const id of DOCK_IDS) expect(dock, `dock 缺 ${id}`).toMatch(new RegExp(`id="${id}"`));
        for (const id of REMOVED_DOCK_IDS) expect(INDEX_SRC, `${id} 还在 index.html 里`).not.toMatch(new RegExp(`id="${id}"`));
        expect((dock.match(/class="dock-btn/g) || []).length).toBe(5);
    });

    it('#return-sect-btn 带 #sect-badge 红点（野外提示回家交任务），默认 hidden；.hud-badge 绝对定位在 .hud-icon-btn（relative）上', () => {
        const btn = INDEX_SRC.slice(INDEX_SRC.indexOf('id="return-sect-btn"'), INDEX_SRC.indexOf('id="return-sect-btn"') + 500);
        expect(btn).toMatch(/id="sect-badge"[^>]*class="[^"]*\bhud-badge\b[^"]*\bhidden\b/);
        expect(btn.indexOf('id="sect-badge"')).toBeLessThan(btn.indexOf('</button>'));
        expect(CSS).toMatch(/\.hud-icon-btn\s*\{[^}]*position:\s*relative/);
        expect(CSS).toMatch(/\.hud-badge\s*\{[^}]*position:\s*absolute/);
        expect(CSS).toMatch(/\.hud-badge\.hidden\s*\{\s*display:\s*none/);
    });

    it('仙玉商店里有充值卡密入口（#vip-shop-recharge-btn → 关仙玉商店、开充值弹窗）', () => {
        const modal = INDEX_SRC.slice(INDEX_SRC.indexOf('id="vip-shop-modal"'), INDEX_SRC.indexOf('id="vip-shop-modal"') + 3000);
        expect(modal).toMatch(/id="vip-shop-recharge-btn"[^>]*>[\s\S]{0,200}充值卡密/);
        const bind = GAME_SRC.match(/bindEvent\('#vip-shop-recharge-btn',\s*'click',\s*\(\)\s*=>\s*\{([\s\S]*?)\}\);/);
        expect(bind, '没有 #vip-shop-recharge-btn 的绑定').not.toBeNull();
        expect(bind[1]).toContain('this.closeVIPShopModal()');
        expect(bind[1]).toContain('this.openRechargeModal()');
    });

    it('dock 右下竖排：--hud-dock 为 0、地图铺到底、#hud-dock 不再是整条横栏；窄屏（≤ 720px）退回横栏', () => {
        expect(CSS).toMatch(/--hud-dock:\s*0/);
        expect(CSS).toMatch(/#game-area-container\s*\{[^}]*bottom:\s*var\(--hud-dock\)/);
        const dockCss = CSS.slice(CSS.indexOf('#hud-dock {'), CSS.indexOf('}', CSS.indexOf('#hud-dock {')));
        expect(dockCss).toMatch(/flex-direction:\s*column/);
        expect(dockCss).toMatch(/right:\s*\d/);
        expect(dockCss).toMatch(/height:\s*auto/);
        expect(dockCss).not.toMatch(/border-top/);
        // 窄屏回退（锚点用 "{ " 而不是注释里的那句话）
        const mqAt = CSS.indexOf('@media (max-width: 720px) {');
        expect(mqAt).toBeGreaterThan(0);
        const mq = CSS.slice(mqAt, mqAt + 1500);
        expect(mq).toMatch(/--hud-dock:\s*72px/);
        expect(mq).toMatch(/#hud-dock\s*\{[^}]*flex-direction:\s*row/);
        // dock 按钮 tooltip 向左弹（竖排：按钮上方是另一个按钮）
        expect(CSS).toMatch(/\.dock-btn\[data-tooltip\]::after\s*\{[^}]*right:\s*calc\(100% \+ 10px\)/);
    });

    it('战斗时 dock 被战斗全屏层盖住（#battle-modal z-index 100 > #hud-dock）——竖排后右下角技能栏不和 dock 叠', () => {
        expect(INDEX_SRC).toMatch(/id="battle-modal"[^>]*z-index:\s*100/);
        const dockCss = CSS.slice(CSS.indexOf('#hud-dock {'), CSS.indexOf('}', CSS.indexOf('#hud-dock {')));
        expect(Number(dockCss.match(/z-index:\s*(\d+)/)[1])).toBeLessThan(100);
    });
});

describe('宗门功能归属 · game.js::_interactSectFeature（真实方法）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码：panel 分支按 f.action 查 SECT_ACTIONS 表直接调系统方法，不再 getElementById(f.panel).click()', () => {
        const body = sliceMethod(GAME_SRC, '_interactSectFeature(');
        expect(body).toContain('this._sectOpen(f.action)');
        expect(body).not.toMatch(/getElementById\(f\.panel\)/);
        const opener = sliceMethod(GAME_SRC, '_sectOpen(');
        for (const a of SECT_ONLY.concat(['skills', 'pets', 'sectHall'])) expect(opener, `SECT_ACTIONS 缺 ${a}`).toMatch(new RegExp(`\\b${a}:`));
        expect(opener).toContain('openShopModal()');
        expect(opener).toContain('openVIPShopModal()');
        expect(opener).toContain('showMainQuestPanel()');
        expect(opener).toContain('showDailyQuestPanel()');
        expect(opener).toContain('showDungeonList()');
        expect(opener).toContain('openCollectionModal()');
    });

    it('真实方法：不在宗门 → 任何 action 都不开面板（野外没有这些功能）', () => {
        const g = mkGame(env);
        g.persistentState.currentBackgroundIndex = 1;
        g.openShopModal = vi.fn();
        expect(g._interactSectFeature('shop')).toBe(false);
        expect(g.openShopModal).not.toHaveBeenCalled();
    });

    it('真实方法：在宗门 → 6 个专属 action 各调对应系统方法；未知 action → false 不抛；sectHall → 提示建设中', () => {
        const g = mkGame(env);
        const calls = [];
        g.openShopModal = () => calls.push('shop');
        g.openVIPShopModal = () => calls.push('jade');
        g.showDungeonList = () => calls.push('dungeon');
        g.mainQuestSystem = { showMainQuestPanel: () => calls.push('mainQuest') };
        g.dailyQuestSystem = { showDailyQuestPanel: () => calls.push('dailyQuest') };
        g.openCollectionModal = () => calls.push('collection');
        g.openSkillTreeModal = () => calls.push('skills');
        g.openPetManagementModal = () => calls.push('pets');
        g.showAlertModal = (title, msg) => calls.push(`alert:${title}|${msg}`);
        for (const f of gameMetadata.sect.features) if (f.kind === 'panel') g._interactSectFeature(f.id);   // teleport / npc 分支不在这条测试范围
        for (const a of SECT_ONLY.concat(['skills', 'pets'])) expect(calls, `没开 ${a}: ${calls}`).toContain(a);
        expect(calls.some(c => c.startsWith('alert:') && c.includes('建设中'))).toBe(true);
        expect(g._interactSectFeature('no-such-feature')).toBe(false);
    });

    it('源码：7 个已删 dock 按钮的 bindEvent 一并删掉（不留死绑定）', () => {
        for (const id of REMOVED_DOCK_IDS) expect(GAME_SRC, `#${id}`).not.toMatch(new RegExp(`'#${id}'`));
    });
});

describe('宗门功能归属 · 任务红点转到回宗门按钮', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('mainQuest / dailyQuest 的红点都写 #sect-badge（野外有可交任务 → 回家提示），不再写已删的 #main-quest-badge / #daily-quest-badge', () => {
        expect(MQ_SRC).not.toContain("'main-quest-badge'");
        expect(DQ_SRC).not.toContain("'daily-quest-badge'");
        expect(MQ_SRC).toMatch(/updateSectBadge|sect-badge/);
        expect(DQ_SRC).toMatch(/updateSectBadge|sect-badge/);
        expect(INDEX_SRC).not.toMatch(/id="main-quest-badge"|id="daily-quest-badge"/);
    });

    it('真实方法 + 真实 MainQuestSystem / DailyQuestSystem：主线接了没做完 → 亮；做完 → 灭；每日有可领 → 亮', () => {
        env = loadRealGame({ files: ['story-engine.js', 'mainQuest.js', 'dailyQuest.js'] });
        const g = mkGame(env);
        const badge = { cls: new Set(['hidden']), classList: { add(...c) { c.forEach(x => badge.cls.add(x)); }, remove(...c) { c.forEach(x => badge.cls.delete(x)); }, toggle(c, on) { on ? badge.cls.add(c) : badge.cls.delete(c); }, contains(c) { return badge.cls.has(c); } } };
        env.sandbox.document = { getElementById: (id) => (id === 'sect-badge' ? badge : null) };
        g.mainQuestSystem = new env.sandbox.MainQuestSystem(g);
        g.dailyQuestSystem = new env.sandbox.DailyQuestSystem(g);
        expect(typeof g._updateSectBadge).toBe('function');

        // 主线：questData 里有当前任务且未完成（getCurrentQuestDef → generateQuestForLevel 读 metadata.mainQuestConfig / realmConfig）
        g.persistentState.mainQuest = { currentRealm: 0, currentStage: 1, currentLevel: 1, currentLevelQuestIndex: 0, questData: {}, completedQuests: [] };
        const firstQuest = g.mainQuestSystem.getCurrentQuestDef();
        expect(firstQuest, 'metadata 里应有主线任务').toBeTruthy();
        g.persistentState.mainQuest.questData[firstQuest.id] = { progress: 0, completed: false };
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(false);
        g.persistentState.mainQuest.questData[firstQuest.id].completed = true;
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(true);
        // 每日：做完没领
        g.persistentState.dailyQuests = { quests: [{ id: 'q1', completed: true, claimed: false }] };
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(false);
        g.persistentState.dailyQuests.quests[0].claimed = true;
        g._updateSectBadge();
        expect(badge.classList.contains('hidden')).toBe(true);
    });
});

describe('A2 · 世界地图底图', () => {
    it('showMapSelectionPanel 用 Images/qstyle/world-map.webp（去水印），旧 Images/world_map.jpg 不再引用', () => {
        expect(GAME_SRC).toContain('Images/qstyle/world-map.webp');
        expect(GAME_SRC).not.toContain('Images/world_map.jpg');
        expect(existsSync(new URL('Images/qstyle/world-map.webp', ROOT))).toBe(true);
    });

    it('文件是真 WebP（RIFF/WEBP 头）；去水印结果由 scripts/art/process_maps.py --single 目检（2026-12-19 wm-after.png）', () => {
        const buf = readFileSync(new URL('Images/qstyle/world-map.webp', ROOT));
        expect(buf.slice(0, 4).toString('ascii')).toBe('RIFF');
        expect(buf.slice(8, 12).toString('ascii')).toBe('WEBP');
    });
});
