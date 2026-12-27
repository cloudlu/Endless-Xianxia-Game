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

// ==================== S2 技能名横幅（battle-presentation.md §五） ====================

describe('battle2d-ui · 技能名横幅 showSkillCallout', () => {
    /** 给容器补尺寸（横幅居中要用 clientWidth / clientHeight） */
    function withSize(els, w = 960, h = 540) {
        const box = els['battle-scene-container'];
        box.clientWidth = w; box.clientHeight = h;
        return box;
    }
    /** 只推进一帧 rAF（flushRaf 会一直跑到队列空 / 200 次——横幅每帧重新注册，一次 flush 就跑完了整个动画） */
    function stepRaf(sandbox) {
        const q = sandbox.__rafQueue;
        const cbs = q.splice(0, q.length);
        cbs.forEach(cb => cb());
    }

    it('文本 = 技能名、class q-skill-callout、描边色按元素（fire 橙 / ice 蓝 / 缺省墨色），挂在 #battle-scene-container 顶部中位', async () => {
        const { game, els } = await setup({ frameMs: 60 });
        const box = withSize(els);
        const n0 = box.children.length;
        const a = game.showSkillCallout('重击', 'fire');
        expect(a, 'showSkillCallout 返回元素').toBeTruthy();
        expect(box.children.length).toBe(n0 + 1);
        const el = box.children[n0];
        expect(el).toBe(a);
        expect(el.textContent).toBe('重击');
        expect(el.className).toContain('q-skill-callout');
        expect(el.style.cssText).toMatch(/#ff5722/i);
        // 顶部中位：left ≈ 宽的一半，top ≈ 高的 15%
        expect(parseFloat(el.style.left)).toBeCloseTo(480, -1);
        expect(parseFloat(el.style.top)).toBeCloseTo(540 * 0.15, -1);
        // 单例：再放一个 → 旧的被移除，新的在同一位置
        game.showSkillCallout('玄冰诀', 'ice');
        expect(box.contains(el)).toBe(false);
        const el2 = box.children[n0];
        expect(box.children.length).toBe(n0 + 1);
        expect(el2.textContent).toBe('玄冰诀');
        expect(el2.style.cssText).toMatch(/#4fc3f7/i);
        game.showSkillCallout('铁躯', null);
        expect(box.children.length).toBe(n0 + 1);
        expect(box.children[n0].style.cssText).not.toMatch(/#ff5722|#4fc3f7/i);
    });

    it('动画：1.3× 缩到 1.0× 停 600ms 后上浮淡出，总时长后移除；中途再放一个技能 → 旧的立刻移除（单例）', async () => {
        const { game, els, sandbox } = await setup({ frameMs: 60 });
        const box = withSize(els);
        const n0 = box.children.length;
        const el = game.showSkillCallout('重击', 'fire');
        stepRaf(sandbox);                                   // 第一帧：仍在缩入阶段（1.0 < scale < 1.3），不透明
        const s1 = parseFloat(/scale\(([\d.]+)\)/.exec(el.style.transform)[1]);
        expect(s1).toBeGreaterThan(1.0);
        expect(s1).toBeLessThan(1.3);
        expect(el.style.opacity).toBe('1');
        // 逐帧推进直到进入停驻阶段（scale 1.0、不透明）；上限 40 帧防死循环
        let guard = 0;
        while (!/scale\(1\.000\)/.test(el.style.transform) && el.style.opacity === '1' && guard++ < 40) stepRaf(sandbox);
        expect(/scale\(1\.000\)/.test(el.style.transform)).toBe(true);
        expect(el.style.opacity).toBe('1');
        expect(box.contains(el)).toBe(true);
        // 继续推进直到上浮阶段：opacity 线性下降、translate 上移
        guard = 0;
        while (el.style.opacity === '1' && guard++ < 60) stepRaf(sandbox);
        const op = parseFloat(el.style.opacity);
        expect(op).toBeLessThan(1);
        expect(op).toBeGreaterThan(0);
        expect(/calc\(-50% \+ -\d+(\.\d+)?px\)/.test(el.style.transform)).toBe(true);
        expect(box.contains(el)).toBe(true);
        // 再放一个 → 旧的没了、新的在同一位置
        game.showSkillCallout('万剑归宗', 'metal');
        expect(box.contains(el)).toBe(false);
        expect(box.children.filter(c => c.className && c.className.includes('q-skill-callout')).length).toBe(1);
        // 跑完整个动画 → 移除
        for (let i = 0; i < 40; i++) stepRaf(sandbox);
        expect(box.children.filter(c => c.className && c.className.includes('q-skill-callout')).length).toBe(0);
    });

    it('场景容器不在（战斗已结束）→ 不炸不建元素', async () => {
        const { game, sandbox } = await setup();
        const orig = sandbox.document.getElementById;
        sandbox.document.getElementById = (id) => id === 'battle-scene-container' ? null : orig(id);
        expect(() => game.showSkillCallout('重击', 'fire')).not.toThrow();
    });

    /** 新建一个和 loadBattle2d 注入的同形状 pub/sub（模块级自动绑定已占用了那个 em，显式绑定要测「另一个」） */
    function mkEm() {
        const listeners = new Map();
        return {
            on: (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return fn; },
            off: (name, fn) => { listeners.get(name)?.delete(fn); },
            emit: (name, data) => { for (const fn of (listeners.get(name) || [])) fn({ name, data, timestamp: Date.now(), canceled: false }); },
            __listeners: listeners,
        };
    }

    it('事件驱动：_bindSkillCalloutListener(em) 绑定 battle:skill，手动释放（manual!==false）且有 voiceLine 时显示；普攻（voiceLine=null）/ 非手动不显示；S6a：显示与「念不念名」（voice）解耦，文本去韵律标点', async () => {
        const { game, sandbox, els } = await setup({ eventManager: true });
        const box = withSize(els);
        const em = mkEm();                                            // 模块级自动绑定的是 sandbox.eventManager；这里测显式绑另一个
        expect(typeof game._bindSkillCalloutListener).toBe('function');
        expect(game._bindSkillCalloutListener(em)).toBe(true);
        expect(em.__listeners.get('battle:skill')?.size).toBe(1);
        const n0 = box.children.length;
        em.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', skillElement: 'fire', voice: true, voiceLine: '万剑归宗', manual: true });
        expect(box.children.length).toBe(n0 + 1);
        expect(box.children[n0].textContent).toBe('万剑归宗');
        // S6a：voice=false（只喝声不念名）但 voiceLine 有 → 横幅照常（单例：新的顶掉旧的，总数不变），且去掉 TTS 韵律标点
        em.emit('battle:skill', { skillType: 'defense', skillTreeType: 'defense', skillElement: 'metal', voice: false, voiceLine: '铁布衫。', manual: true });
        expect(box.children.length).toBe(n0 + 1);
        expect(box.children[n0].textContent).toBe('铁布衫');
        em.emit('battle:skill', { skillType: 'recovery', skillTreeType: 'recovery', skillElement: 'wood', voice: false, voiceLine: '回春术……', manual: true });
        expect(box.children.length).toBe(n0 + 1);
        expect(box.children[n0].textContent).toBe('回春术');
        em.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', skillElement: 'thunder', voice: true, voiceLine: '寂灭一击！', manual: true });
        expect(box.children[n0].textContent).toBe('寂灭一击');
        const before = box.children[n0];
        // 普攻：voiceLine=null → 不显示（不能把 null 渲染成空横幅）；非手动 → 不显示
        em.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: false, voiceKey: null, voiceLine: null, skillName: '普攻', manual: true });
        em.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', skillElement: 'ice', voice: true, voiceLine: '程序调用', manual: false });
        // 单例横幅：若误显示会用新元素顶掉旧的——所以同时断言「元素没被换」和文案没变
        expect(box.children.length).toBe(n0 + 1);
        expect(box.children[n0]).toBe(before);
        expect(box.children[n0].textContent).toBe('寂灭一击');
        // 显式绑了新 em → 模块级自动绑的那个（sandbox.eventManager）被解绑（换 em 解旧）
        expect(sandbox.eventManager.__listeners.get('battle:skill')?.size).toBe(0);
    });

    it('_bindSkillCalloutListener 幂等：重复绑同一个 em 不重复监听；换 em 时解绑旧的；没传 em 不炸', async () => {
        const { game, sandbox } = await setup({ eventManager: true });
        const em = mkEm(), em2 = mkEm();
        expect(game._bindSkillCalloutListener(em)).toBe(true);
        expect(game._bindSkillCalloutListener(em)).toBe(false);
        expect(em.__listeners.get('battle:skill')?.size).toBe(1);
        expect(game._bindSkillCalloutListener(em2)).toBe(true);
        expect(em.__listeners.get('battle:skill')?.size).toBe(0);          // 旧的解绑
        expect(em2.__listeners.get('battle:skill')?.size).toBe(1);
        expect(() => game._bindSkillCalloutListener(null)).not.toThrow();
        expect(game._bindSkillCalloutListener({})).toBe(false);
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

// ==================== 技能冷却显示（2026-12-28 用户 report「用一次气刃斩之后就不能再用了」） ====================
// 根因：气刃斩等重击技能有 cooldown: 2 回合冷却（2026-12-23 平衡 §8.2③），但 UI 没有任何冷却状态——
// 按钮看着正常、点了只弹一行战斗日志，玩家以为技能坏了。本次修复锁的契约：
//   - updateSkillCooldownDisplay：读 transientState.battle.skillCooldowns（key = 技能树 id，与
//     combatlogic.js 登记的 equippedSkillId 同源——B2D.equippedSkill 按 tree.id === equippedSkillId 查），
//     冷却中按钮加灰遮罩（.q-skill-cd）+ 剩余回合角标 + tooltip 说明；冷却结束恢复常规 tooltip
//   - updateHealthBars（battle2d.js）每回合刷血条时顺带同步冷却显示（攻击 / 反击 / 宠物回合全覆盖）
//   - ensureSkillCdStyle：CSS 注入一次（幂等）
describe('battle2d-ui · 技能冷却显示 updateSkillCooldownDisplay', () => {
    /** 沙箱没有 #attack-skills（loadBattle2d 只建战斗场景容器）：测试自建并覆盖 getElementById */
    async function setupWithSkills() {
        const env = load();
        seedArt(env);
        const game = mkGame(env.Game, {
            realmSkills: [{ id: 'powerStrike', name: '重击', baseDisplayName: '气刃斩', realmRequired: 1, type: 'attack', levels: [{ energyCost: 14, description: '凝聚真元的一击', cooldown: 2 }] }],
            skills: { equipped: { attack: 'powerStrike' }, levels: { powerStrike: 1 } },
        });
        return { env, game };
    }

    it('updateSkillCooldownDisplay：冷却中按钮加遮罩 + 回合角标 + tooltip；灰度随回合递减；清零后恢复常规 tooltip', async () => {
        const { env, game } = await setupWithSkills();
        const sandbox = env.sandbox;
        // —— 自建 #attack-skills 与按钮（沙箱 DOM 是 FakeContainer，querySelectorAll 需要自造）——
        const imgs = [{ style: {} }, { style: {} }];   // 按钮里的立绘（灰度内联样式要刷到每一张）
        const button = {
            getAttribute: (k) => (k === 'data-skill-type' ? 'attack' : null),
            classList: { add() { }, remove() { } },
            setAttribute(...a) { this.attrs = this.attrs || {}; this.attrs[a[0]] = a[1]; },
            querySelector: (sel) => (sel === '.q-skill-cd' ? button._cdEl || null : null),
            querySelectorAll: (sel) => (sel === 'img' ? imgs : []),
            appendChild(c) { button._cdEl = c; },
        };
        const container = {
            querySelectorAll: (sel) => (sel === 'button[data-skill-type]' ? [button] : []),
        };
        sandbox.document.getElementById = (id) => (id === 'attack-skills' ? container : null);
        // 冷却 2 回合（key 与 combatlogic.js 登记的 equippedSkillId 同源）
        game.transientState.battle.skillCooldowns = { powerStrike: 2 };
        game.updateSkillCooldownDisplay();
        expect(button._cdEl).toBeTruthy();
        expect(button._cdEl.textContent).toBe(2);
        expect(button.attrs['data-tooltip']).toContain('冷却中：还需 2 回合');
        // 灰度递减（用户定案）：剩余 2/2 = 全灰（遮罩不透明度 0.65、亮度最低 0.55）
        expect(button._cdEl.style.background).toContain('0.65');
        expect(imgs[0].style.filter).toContain('brightness(0.55)');
        // 递减到 1/2：灰度减半（遮罩约 0.33、亮度升到 0.7）
        game.transientState.battle.skillCooldowns = { powerStrike: 1 };
        game.updateSkillCooldownDisplay();
        expect(button._cdEl.style.background).toContain('0.33');
        expect(imgs[0].style.filter).toMatch(/brightness\(0\.7/);
        // 清零 → 恢复常规 tooltip、遮罩被 remove、内联灰度清掉
        game.transientState.battle.skillCooldowns = {};
        game.updateSkillCooldownDisplay();
        expect(button.attrs['data-tooltip']).toContain('(右键切换)');
        expect(imgs[0].style.filter).toBe('');
    });

    it('ensureSkillCdStyle：CSS 只注入一次（幂等）', async () => {
        const { env, game } = await setupWithSkills();
        const sandbox = env.sandbox;
        const appended = [];
        sandbox.document.head = { appendChild: (s) => appended.push(s) };
        game.ensureSkillCdStyle();
        game.ensureSkillCdStyle();
        expect(appended).toHaveLength(1);
        expect(appended[0].id).toBe('q-skill-cd-style');
        expect(appended[0].textContent).toContain('.q-skill-cd');
    });
});
