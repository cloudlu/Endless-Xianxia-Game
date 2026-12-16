/**
 * battle2d-ui.js —— 2D 战斗的 HTML 文字层（伤害数字 / 灵力变化 / 闪避文字 / 角色 tooltip / 技能按钮 / PetPreview2D）
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。2026-12-16 从 battle2d.test.js 拆出。
 *
 * battle2d-ui.js 依赖 battle2d.js 建的 window.B2D（resolvePos / equippedSkill / stageOf / toHex）；battle2d.js 反过来在
 * createBattleScene 里调本文件的 _b2dBuildSkillButtons / showBattleTooltip / hideBattleTooltip——所以沙箱里三件总是一起加载
 * （见 tests/utils/loadBattle2d.js）；「被测」是本文件。
 * 这里锁的契约：
 *   - showDamage：crit / red / green 文案与样式，元素挂到 #battle-scene-container 并随时间移除；amount 取 floor
 *   - showEnergyChange / showDodge 文案；三种飘字锚点在头顶（血条之上）且跟随角色实时位置
 *   - battle:damage / battle:energy 事件（HUD 顶栏蓝条靠后者；场景没就绪也发）
 *   - showBattleTooltip 玩家 / 敌人 / 灵宠三种；hideBattleTooltip 移除
 *   - PetPreview2D：接口与原 ModelPreview 一致；按进化阶段取立绘；面板重建 canvas 后 attach 复用；dispose 先停 ticker
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadBattle2d, mkGame, seedArt, setupScene } from '../utils/loadBattle2d.js';

function load(opts = {}) { return loadBattle2d(opts); }

/** 建场景并等到就绪（createBattleScene 是异步的：app.init → 纹理 → 角色） */
async function setup(opts = {}, over = {}) {
    const env = load(opts);
    seedArt(env);
    const game = mkGame(env.Game, over);
    return setupScene(env, game, over.enemyArg);
}

// ==================== 测试 ====================

describe('battle2d-ui · 伤害数字 / 灵力 / 闪避 / tooltip', () => {
    it('showDamage：crit / red / green 文案与样式，元素挂到容器并随时间移除', async () => {
        const { game, b3d, els, flushRaf } = await setup({ frameMs: 60 });
        const box = els['battle-scene-container'];
        const n0 = box.children.length;   // 容器里已有 canvas
        game.showDamage(b3d.enemy, 12.7, 'crit');
        game.showDamage(b3d.player, 5, 'red');
        game.showDamage(b3d.player, 30, 'green');
        expect(box.children.length).toBe(n0 + 3);
        const [c, r, g] = box.children.slice(n0);
        expect(c.textContent).toBe('💥12');
        expect(r.textContent).toBe('-5');
        expect(g.textContent).toBe('+30');
        expect(c.style.cssText).toContain('font-size:42px');
        // 位置在敌人附近（画布局部坐标），不是 0
        expect(parseFloat(c.style.left)).toBeGreaterThan(0);
        flushRaf();
        expect(box.children.length).toBe(n0);
    });

    it('showEnergyChange / showDodge 文案', async () => {
        const { game, b3d, els } = await setup();
        game.showEnergyChange(b3d.player, -20);
        game.showDodge(b3d.enemy, '闪避！');
        const [e, d] = els['battle-scene-container'].children.slice(1);
        expect(e.textContent).toBe('-20 灵力');
        expect(d.textContent).toBe('闪避！');
    });

    it('showBattleTooltip：玩家 / 敌人 / 灵宠 三种，含名字与 HP；hideBattleTooltip 移除', async () => {
        const pet = { typeId: 'x', level: 1, name: '灵狐', qualityName: '灵品', quality: 1, hp: 10, maxHp: 20, energy: 5, maxEnergy: 100 };
        const { game, b3d, sandbox } = await setup({}, { pets: [pet] });
        game.showBattleTooltip('player');
        let tip = sandbox.document.getElementById('battle-tooltip');
        expect(tip.innerHTML).toContain('测试');
        expect(tip.innerHTML).toContain('HP: 100 / 100');
        expect(tip.innerHTML).toContain('灵力: 50 / 100');
        game.showBattleTooltip('enemy');
        tip = sandbox.document.getElementById('battle-tooltip');
        expect(tip.innerHTML).toContain('雪原狼');
        game.showBattleTooltip('pet');
        tip = sandbox.document.getElementById('battle-tooltip');
        expect(tip.innerHTML).toContain('灵狐 (灵品)');
        expect(tip.innerHTML).toContain('能量: 5 / 100');
        game.hideBattleTooltip();
        expect(sandbox.document.getElementById('battle-tooltip')).toBe(null);
    });

    it('伤害数字触发 battle:damage 事件（事件系统依赖）', async () => {
        const { game, b3d, sandbox } = await setup();
        const emitted = [];
        sandbox.eventManager = { emit: (ev, d) => emitted.push([ev, d]) };
        game.showDamage(b3d.enemy, 9, 'red');
        expect(emitted[0][0]).toBe('battle:damage');
        expect(emitted[0][1]).toMatchObject({ amount: 9, type: 'red' });
    });

    it('灵力变化触发 battle:energy 事件（HUD 顶栏蓝条靠它刷新；之前从没人发 → 战斗中顶栏蓝条永远不动），场景没就绪也发', async () => {
        const { game, b3d, sandbox } = await setup();
        const emitted = [];
        sandbox.eventManager = { emit: (ev, d) => emitted.push([ev, d]) };
        game.showEnergyChange(b3d.player, -20);
        game.showEnergyChange(b3d.player, 5);
        expect(emitted.map(e => e[0])).toEqual(['battle:energy', 'battle:energy']);
        expect(emitted[0][1]).toMatchObject({ amount: -20 });
        expect(emitted[1][1]).toMatchObject({ amount: 5 });
        // 场景销毁后（battleScene 为空）仍然发：HUD 不依赖战斗场景
        emitted.length = 0;
        game.battleScene = null;
        game.showEnergyChange(null, -3);
        expect(emitted[0][0]).toBe('battle:energy');
    });

    it('飘字锚点在头顶（血条之上），不在躯干上；角色冲出去时跟着走', async () => {
        const { game, b3d, els } = await setup();
        const st = b3d._b2dState;
        const a = st.actors.get(b3d.enemy);
        const headTop = a.container.y - a.height - 60;          // 脚底 - 身高 - 血条区(34+14) - 间隙
        game.showDamage(b3d.enemy, 9, 'red');
        game.showEnergyChange(b3d.player, -20);
        game.showDodge(b3d.enemy, '闪避！');
        const [d, e, dg] = els['battle-scene-container'].children.slice(1);
        const top = (el) => parseFloat(el.style.top);
        // 三种飘字都在头顶线附近（随机抖动 ≤ 26px），离躯干（0.55 身高处）远
        for (const el of [d, e, dg]) {
            expect(top(el)).toBeLessThanOrEqual(headTop + 26);
            expect(top(el)).toBeLessThan(a.container.y - a.height * 0.8);
        }
        // 灵力飘字与伤害飘字在同一高度带（之前灵力从脚下往上飘）
        expect(Math.abs(top(e) - top(d))).toBeLessThan(40);
        // 敌人冲出去（受击 / 攻击中位置变了）→ 飘字 x 跟着壳的实时位置
        b3d.enemy.position.x = 500;
        game.showDamage(b3d.enemy, 9, 'red');
        const d2 = els['battle-scene-container'].children.slice(-1)[0];
        expect(Math.abs(parseFloat(d2.style.left) - 500)).toBeLessThan(30);
    });
});

describe('PetPreview2D · 灵宠面板预览（替换 ModelPreview）', () => {
    function mkPreviewCanvas(sandbox) {
        const canvas = { tagName: 'canvas', style: {}, parentElement: { clientWidth: 400, clientHeight: 256 }, appendChild() { }, removeChild() { } };
        sandbox.document.getElementById = (id) => id === 'pet-preview-canvas' ? canvas : (sandbox.document.__origGet ? sandbox.document.__origGet(id) : null);
        return canvas;
    }
    const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

    it('接口与原 ModelPreview 一致：init / show / showGeometry / clear / dispose', async () => {
        const env = load();
        const { PetPreview2D } = env.sandbox;
        expect(typeof PetPreview2D).toBe('function');
        const p = new PetPreview2D();
        for (const m of ['init', 'show', 'showGeometry', 'clear', 'dispose', '_tick', '_showSprite', '_clearCurrent']) {
            expect(typeof p[m], m).toBe('function');
        }
        mkPreviewCanvas(env.sandbox);
        p.init('pet-preview-canvas');
        await flush();
        expect(env.apps).toHaveLength(1);
        expect(p.root).toBeTruthy();
    });

    it('show：按 typeId + level 推进化的立绘（35 级 → 第 3 形态）；无 typeId → 光团兜底', async () => {
        const env = load();
        const { PetPreview2D } = env.sandbox;
        mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'spirit_fox', level: 35, evolveLevels: [1, 10, 30], quality: 3, color: { r: 1, g: 0.5, b: 0 } });
        await flush();
        expect(env.texLoaded).toContain('Images/qstyle/pet-spirit_fox-3-cut.webp');
        expect(p._current).toBeTruthy();
        expect(p._current.aura).toBeTruthy();          // quality 3 → 光圈
        // 再次 show 会替换（不叠加）：根容器始终只有 阴影 / 光圈 / 立绘 最多 3 个子节点
        p.show({ typeId: 'mystic_turtle', level: 5, evolveLevels: [1, 10, 30], quality: 0, color: { r: 0.2, g: 0.6, b: 0.8 } });
        await flush();
        expect(env.texLoaded).toContain('Images/qstyle/pet-mystic_turtle-1-cut.webp');
        expect(p.root.children.length).toBe(2);           // quality 0 → 无光圈：阴影 + 立绘
        expect(p._current.aura).toBe(null);
        // showGeometry：光团兜底
        p.showGeometry({ color: { r: 0.3, g: 0.7, b: 0.4 } });
        await flush();
        expect(p._current).toBeTruthy();
        expect(p._current.sprite.texture).toBeUndefined();   // Graphics 光团，无纹理
        // 自定义 evolveLevels 也能算（B2D.stageOf 是 QArt.stageOf 的别名）
        expect(env.sandbox.B2D.stageOf(15, [1, 5, 15, 40])).toBe(3);
        expect(env.sandbox.B2D.stageOf(1)).toBe(1);
        expect(env.sandbox.QArt.stageOf).toBe(env.sandbox.B2D.stageOf);
    });

    it('clear / dispose 不抛错；dispose 后再 show 无副作用', async () => {
        const env = load();
        const { PetPreview2D } = env.sandbox;
        mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'fire_crow', level: 12, quality: 1 });
        await flush();
        p.clear();
        expect(p._current).toBe(null);
        p.dispose();
        expect(p.app).toBe(null);
        expect(() => p.show({ typeId: 'fire_crow', level: 12 })).not.toThrow();
        await flush();
        expect(() => p.dispose()).not.toThrow();
    });

    // ---------------- 修正：面板 innerHTML 重建后 canvas 换新 → 预览空白；关闭时 destroy 后 ticker 还在跑 → 崩 ----------------

    it('attach(canvasId)：面板重建 innerHTML 后换到新 canvas，app 复用、立绘继续显示（不出战 / 出战后预览消失的根因）', async () => {
        const env = load();
        const { PetPreview2D } = env.sandbox;
        const c1 = mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'spirit_fox', level: 5, quality: 1 });
        await flush();
        expect(p.canvas).toBe(c1);
        expect(p._current).toBeTruthy();
        const tickerFns = p.app.ticker._fns.slice();
        // 面板重建：DOM 里出现了一个新的 canvas（旧的被 innerHTML 覆盖掉了）
        const c2 = mkPreviewCanvas(env.sandbox);
        expect(c2).not.toBe(c1);
        const app1 = p.app;
        const removed = [];
        app1.ticker.remove = (fn) => { removed.push(fn); };
        const destroyed = [];
        app1.destroy = function (removeCanvas, opts) { destroyed.push(removeCanvas); this.destroyed = true; };
        p.attach('pet-preview-canvas');
        await flush();
        // PixiJS 8 的 app 不能换 canvas：旧 app 必须被关掉（ticker 先停、不移除 canvas 节点），新 app 绑到新 canvas
        expect(destroyed).toEqual([false]);
        expect(removed).toEqual(tickerFns);
        expect(p.canvas).toBe(c2);
        expect(p.app).not.toBe(app1);
        expect(p.app.opts.canvas).toBe(c2);
        // 再 show：立绘仍然画到新 canvas 的 app 里
        p.show({ typeId: 'spirit_fox', level: 15, quality: 2 });
        await flush();
        expect(p._current).toBeTruthy();
        expect(p._current.sprite.parent).toBe(p.root);
        expect(p.root.parent).toBe(p.app.stage);
        // 同一个 canvas 再 attach：什么都不做
        const app2 = p.app;
        p.attach('pet-preview-canvas');
        await flush();
        expect(p.app).toBe(app2);
        expect(env.apps).toHaveLength(2);
    });

    it('dispose()：先停 ticker 再销毁，不移除 canvas（面板下次打开可复用）；dispose 后 ticker 回调不再执行', async () => {
        const env = load();
        const { PetPreview2D } = env.sandbox;
        const canvas = mkPreviewCanvas(env.sandbox);
        const p = new PetPreview2D();
        p.init('pet-preview-canvas');
        await flush();
        p.show({ typeId: 'spirit_fox', level: 5, quality: 1 });
        await flush();
        const tickerFns = p.app.ticker._fns.slice();
        expect(tickerFns.length).toBeGreaterThan(0);
        const removed = [];
        p.app.ticker.remove = (fn) => { removed.push(fn); };
        const destroyed = [];
        p.app.destroy = function (removeCanvas, opts) { destroyed.push([removeCanvas, opts]); this.destroyed = true; };
        p.dispose();
        expect(removed).toEqual(tickerFns);                        // ticker 回调先被移除
        expect(destroyed).toHaveLength(1);
        expect(destroyed[0][0]).toBe(false);                       // 不移除 canvas
        expect(canvas.removed).toBeUndefined();
        expect(p.app).toBe(null);
        // 已排队的回调（如果有一帧已经进入队列）执行时不应抛错
        expect(() => tickerFns.forEach(fn => fn())).not.toThrow();
    });
});
