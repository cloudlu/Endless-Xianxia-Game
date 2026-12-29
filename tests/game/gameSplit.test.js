/**
 * game.js 拆分契约（2026-12-29）：9478 行 class 单体 → 类壳 + 4 个 prototype 补丁文件，行为零变化。
 *
 * 锁五件事：
 *   1. 加载顺序：index.html / loadRealGame 里 game.js 最先（class 壳），随后 world → combat-flow →
 *      inventory → ui-modal 四个补丁（补丁往 EndlessCultivationGame.prototype 挂方法，shapes 类壳必须先在）
 *   2. 分工归属：地图/世界/事件绑定 → world；属性/战力/突破/attackEnemy/战斗日志 → combat-flow；
 *      合成/背包/商店购买/药水 → inventory；技能树/设置/商店 VIP/通用模态框/副本 UI → ui-modal
 *   3. 类壳保留：static 配置 / constructor / getter / initGame / fetchGameMetadata / boot；
 *      类壳不再出现任何 prototype 挂载（搬走的方法只在补丁里）
 *   4. 旧单体无残留：game.js 不再拥有搬走的方法定义
 *   5. 真实行为：loadRealGame 载 5 文件后实例方法齐全（每个补丁抽代表）+ class 字段默认值
 *      （isAutoCrafting 经原型穿透读到 false）+ 纯函数方法可调
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const GAME_FILES = ['game.js', 'game-world.js', 'game-combat-flow.js', 'game-inventory.js', 'game-ui-modal.js'];
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');

describe('game.js 拆分（2026-12-29）：类壳 + world/combat-flow/inventory/ui-modal 四补丁', () => {
    it('index.html 加载顺序：game.js 最先（类壳），4 补丁随后，sizes.js 在 game.js 之后、qart 之前', () => {
        const html = read('index.html');
        const missing = GAME_FILES.filter(f => !html.includes(`src="${f}"`));
        expect(missing, '5 个文件都在 index.html').toEqual([]);
        const idx = GAME_FILES.map(f => html.indexOf(`src="${f}"`));
        expect(idx[0], 'game.js 最先').toBe(Math.min(...idx));
        for (let i = 1; i < idx.length; i++) expect(idx[i], `${GAME_FILES[i]} 在前一个之后`).toBeGreaterThan(idx[i - 1]);
        expect(html.indexOf('src="sizes.js"'), 'sizes 在 game.js 之后').toBeGreaterThan(idx[0]);
        expect(html.indexOf('src="qart.js"'), 'qart 在补丁之后').toBeGreaterThan(idx[4]);
    });

    it('defer 时序契约（2026-12-29 刷新优化）：外链脚本全部 defer/module；内联 tailwind.config 必须挂 DCL（库 defer 后立即执行会 ReferenceError）', () => {
        const html = read('index.html');
        // 1) 所有 <script src= 必须带 defer（type="module" 天然 defer 语义，豁免）
        const srcTags = html.match(/<script[^>]*src="[^"]*"[^>]*>/g) || [];
        const bad = srcTags.filter(t => !/defer|type="module"/.test(t));
        expect(bad, '所有外链脚本都该 defer（解析器阻塞会退回串行加载）').toEqual([]);
        // 2) 内联 tailwind.config 块必须在 DCL 回调里（defer 库执行完才触发 DCL）
        const inlineCfg = html.indexOf('tailwind.config = {');
        expect(inlineCfg, 'tailwind.config 存在').toBeGreaterThan(0);
        const wrap = html.lastIndexOf('DOMContentLoaded', inlineCfg);
        expect(wrap, 'config 前面最近的 DOMContentLoaded 挂载').toBeGreaterThan(0);
        expect(wrap, 'DCL 挂载在 config 之前且在同块内（<3000 字符）').toBeGreaterThan(inlineCfg - 3000);
    });

    it('loadRealGame 默认清单：5 文件按序载入（game.js 类壳最先）', () => {
        const src = read('tests/utils/loadRealGame.js');
        const idx = GAME_FILES.map(f => src.indexOf(`'${f}'`));
        expect(idx.every(i => i > 0), '5 文件都进 loadRealGame').toBe(true);
        for (let i = 1; i < idx.length; i++) expect(idx[i], `${GAME_FILES[i]} 顺序`).toBeGreaterThan(idx[i - 1]);
    });

    it('分工归属：各域方法在对应补丁文件；类壳只有状态/生命周期', () => {
        const shell = read('game.js');
        const world = read('game-world.js');
        const combat = read('game-combat-flow.js');
        const inv = read('game-inventory.js');
        const ui = read('game-ui-modal.js');
        // world：地图移动 / 世界地图 / 事件绑定 / UI 刷新
        for (const m of ['P.travelToMap = function', 'P.showMapSelectionPanel = function', 'P.bindEvents = function', 'P.updateUI = function', 'P.isSectMap = function', 'P._applyHudArt = function']) {
            expect(world.includes(m), `world 应有 ${m}`).toBe(true);
        }
        // combat-flow：属性 / 战力 / 突破 / attackEnemy / 战斗日志
        for (const m of ['P.getActualStats = function', 'P.calculateCombatPower = function', 'P.attemptBreakthrough = function', 'P.attackEnemy = function', 'P.buildCombatContext = function', 'P.addBattleLog = function', 'P.updateBattleLog = function', 'P.fleeBattle = function', 'P.toggleBattleLogWindow = function']) {
            expect(combat.includes(m), `combat-flow 应有 ${m}`).toBe(true);
        }
        // inventory：合成 / 背包 / 商店购买 / 药水
        for (const m of ['P.performCraft = function', 'P.initCraftInterface = function', 'P.autoCraft = async function', 'P.showInventory = function', 'P.createItemElement = function', 'P.buyShopItem = function', 'P.useConsumable = function', 'P._applyPotionBuff = function', 'P.switchQuestTab = function']) {
            expect(inv.includes(m), `inventory 应有 ${m}`).toBe(true);
        }
        // ui-modal：技能树 / 技能配置 / 设置 / 商店 VIP / 通用模态框 / 副本 UI
        for (const m of ['P.openSkillTreeModal = function', 'P.upgradeSkill = function', 'P.showSkillDetail = function', 'P.openSkillConfigModal = function', 'P.openSettingsModal = function', 'P.renderShop = function', 'P.renderVIPShopItems = function', 'P.buyVIPItem = function', 'P.showAlertModal = function', 'P.showConfirmModal = function', 'P.showSelectionModal = function', 'P.showEquipmentObtainModal = function', 'P.createDungeonCard = function']) {
            expect(ui.includes(m), `ui-modal 应有 ${m}`).toBe(true);
        }
        // 类壳：状态 / 生命周期 / 存档迁移 / getter / static（class 方法语法保留在壳里）
        for (const m of ['constructor() {', 'static applyStatCaps(stats)', 'get user()', 'get equipmentEffects()', 'initGame() {', 'initAfterLogin() {', 'async fetchGameMetadata() {', 'initializeNewPlayer() {', '_migratePlayerProgress(clampExp = true) {', 'getServerNow() {', 'checkRenderLibLoaded']) {
            expect(shell.includes(m), `类壳应有 ${m}`).toBe(true);
        }
    });

    it('旧单体无残留：game.js 无任何 prototype 挂载、无搬走的方法定义', () => {
        const shell = read('game.js');
        expect(shell.includes('prototype.'), '类壳不挂 prototype').toBe(false);
        for (const m of ['travelToMap(targetMapType', 'bindEvents() {', 'attemptBreakthrough() {', 'performCraft(', 'showInventory() {', 'showAlertModal(', 'renderShop(', 'createDungeonCard(', 'upgradeSkill(', 'attackEnemy() {']) {
            expect(shell.includes(m), `类壳不应再有 ${m}`).toBe(false);
        }
    });

    it('真实行为：5 文件加载后实例方法齐全 + class 字段经原型读到默认值 + 纯函数可调', () => {
        const env = loadRealGame({});
        const g = createGameInstance(env.Game);
        // 每个补丁抽代表方法（world / combat-flow / inventory / ui-modal）
        for (const m of ['travelToMap', 'bindEvents', 'updateUI', 'isSectMap',
            'getActualStats', 'attemptBreakthrough', 'attackEnemy', 'addBattleLog',
            'performCraft', 'showInventory', 'buyShopItem', 'useConsumable',
            'openSkillTreeModal', 'openSettingsModal', 'showAlertModal', 'createDungeonCard']) {
            expect(typeof g[m], `${m} 在原型上`).toBe('function');
        }
        // class 字段随合成区搬走后，经原型默认值穿透可读（写时在实例上遮蔽）
        expect(g.isAutoCrafting).toBe(false);
        expect(g.isAutoCrafting = true).toBe(true);
        expect(g.isAutoCrafting).toBe(true);
        // 纯函数方法照常可调（formatTime 在 world、getRarityDisplayName 在 inventory——可选链防未初始化实例）
        expect(g.formatTime(65)).toBe('00:01:05');
        expect(g.getRarityDisplayName('common')).toBe('');   // 无 metadata → 空串兜底，不抛
    });
});
