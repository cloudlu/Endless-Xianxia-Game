/**
 * Toast（src/ui/Toast.js）单元测试
 *
 * 关键事件（升级 / 突破 / 掉落 / 技能 / 任务 / 副本 / 充值）在屏幕顶部弹纸贴提示。
 * 战斗日志默认收起后，这些反馈只剩 toast 一个出口 —— 这里用真实 EventManager 触发事件，
 * 记录式假 DOM 断言：建了什么节点、什么文案、什么时候移除。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import Toast from '../../src/ui/Toast.js';
import { EventManager } from '../../src/core/EventManager.js';

// Toast.js 与 UIManager.js 同约定：普通 <script> 加载（不能有 export），规则表挂在类上
const TOAST_RULES = Toast.RULES;
const { STAY_MS, LEAVE_MS } = Toast;

// ==================== 记录式假 DOM ====================

class FakeClassList {
    constructor() { this.set = new Set(); }
    add(...c) { c.forEach(x => this.set.add(x)); }
    remove(...c) { c.forEach(x => this.set.delete(x)); }
    contains(c) { return this.set.has(c); }
    toString() { return [...this.set].join(' '); }
}

class FakeElement {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.children = []; this.parent = null;
        this.classList = new FakeClassList();
        this.style = {}; this.dataset = {}; this.attrs = {};
        this._text = ''; this.removed = false;
    }
    // 真实 DOM 里 className 和 classList 是同一份状态：赋值 className 等于替换整个 class 列表
    get className() { return this.classList.toString(); }
    set className(v) { this.classList = new FakeClassList(); this.classList.add(...String(v).split(/\s+/).filter(Boolean)); }
    get textContent() { return this._text; }
    set textContent(v) { this._text = String(v); this.children.length = 0; }
    appendChild(c) { if (c.parent) c.parent.children.splice(c.parent.children.indexOf(c), 1); c.parent = this; this.children.push(c); return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parent = null; c.removed = true; } return c; }
    remove() { this.removed = true; if (this.parent) this.parent.removeChild(this); }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
}

/** 假计时器：按到期顺序手动推进 */
function makeClock() {
    let now = 0, id = 0;
    const timers = new Map();
    return {
        setTimeout(fn, ms) { timers.set(++id, { fn, at: now + ms }); return id; },
        clearTimeout(i) { timers.delete(i); },
        advance(ms) {
            const target = now + ms;
            for (;;) {
                const next = [...timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                timers.delete(next[0]); now = next[1].at; next[1].fn();
            }
            now = target;
        },
        pending: () => timers.size,
    };
}

const GAME = {
    metadata: {
        realmConfig: [{ name: '武者', stages: [{ name: '初期' }, { name: '初期' }, { name: '初期' }, { name: '中期' }] }, { name: '炼气', stages: [{ name: '初期' }, { name: '中期' }] }],
        resourceDungeons: { ice_cave: { name: '寒冰洞窟' } },
        realmSkills: [{ id: 'fire', name: '烈焰掌' }],
    },
};

function makeEnv(withRoot = true) {
    const clock = makeClock();
    const doc = { createElement: (t) => new FakeElement(t) };
    const root = withRoot ? new FakeElement('div') : null;
    const toast = new Toast({ document: doc, root, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
    return { toast, root, clock };
}
const texts = (el) => el.children[1].children.map(c => c.textContent);

describe('Toast · 规则表', () => {
    test('六个关键事件各有 icon + render；战斗逐击事件不在白名单（会刷屏）；quest:complete 也不在（主线完成已有带奖励明细的专属弹窗，再弹 toast 是重复提示）', () => {
        for (const k of ['player:levelup', 'player:breakthrough', 'equipment:drop', 'skill:upgrade', 'dungeon:complete', 'recharge:success']) {
            expect(TOAST_RULES[k], k).toBeTruthy();
            expect(typeof TOAST_RULES[k].icon).toBe('string');
            expect(typeof TOAST_RULES[k].render).toBe('function');
        }
        for (const k of ['battle:damage', 'battle:attack', 'battle:skill', 'battle:log', 'battle:dodge', 'battle:energy', 'quest:complete']) {
            expect(TOAST_RULES[k]).toBeUndefined();
        }
    });

    test('升级：{ title: 升级, sub: Lv.N · 境界阶段, tone: gold }；N 是总等级（payload.totalLevel），没有 totalLevel 时退回 newLevel；阶段名从 game.metadata.realmConfig 取', () => {
        // 2026-12-19 起玩家可见等级统一总等级：三阶 6/10 → newLevel 6 是阶段内等级，纸贴要显示 Lv.26
        expect(TOAST_RULES['player:levelup'].render({ newLevel: 6, totalLevel: 26, realm: 0, stage: 3 }, GAME)).toEqual({ title: '升级', sub: 'Lv.26 · 武者初期', tone: 'gold' });
        expect(TOAST_RULES['player:levelup'].render({ newLevel: 12, realm: 0, stage: 4 }, GAME)).toEqual({ title: '升级', sub: 'Lv.12 · 武者中期', tone: 'gold' });
        expect(TOAST_RULES['player:levelup'].render({ newLevel: 3, realm: 9, stage: 1 }, GAME).sub).toBe('Lv.3');     // 境界越界
        expect(TOAST_RULES['player:levelup'].render({ newLevel: 3, realm: 0, stage: 1 }, {}).sub).toBe('Lv.3');       // 没有 metadata
        expect(TOAST_RULES['player:levelup'].render({}, GAME).sub).toBe('Lv.?');                                      // 空 payload 不抛
    });

    test('突破：{ title: 突破, sub: 小境界「炼气5阶·中期」, tone: purple }；越界 / 缺配置退化为「?」不抛（2026-12-27 起带阶数）', () => {
        expect(TOAST_RULES['player:breakthrough'].render({ realm: 1, stage: 2 }, GAME)).toEqual({ title: '突破', sub: '炼气2阶·中期', tone: 'purple' });
        expect(TOAST_RULES['player:breakthrough'].render({ realm: 7, stage: 1 }, GAME).sub).toBe('?');
        expect(TOAST_RULES['player:breakthrough'].render({}, null).sub).toBe('?');
    });

    test('掉落：标题 = 装备名、副标题「获得装备」、tone spirit、quality = 品质（边框色）；没有 equipment 返回 null（不弹）', () => {
        expect(TOAST_RULES['equipment:drop'].render({ equipment: { name: '青钢剑', rarity: 'purple' }, source: 'enemy_drop' }, GAME))
            .toEqual({ title: '青钢剑', sub: '获得装备', tone: 'spirit', quality: 'purple' });
        expect(TOAST_RULES['equipment:drop'].render({ source: 'enemy_drop' }, GAME)).toBeNull();
        expect(TOAST_RULES['equipment:drop'].render({}, GAME)).toBeNull();
    });

    test('技能 / 副本 / 充值：名字从 game 取，取不到退化为 id 或空；充值显示仙玉总额 + VIP 等级', () => {
        expect(TOAST_RULES['skill:upgrade'].render({ skillTreeId: 'fire' }, GAME)).toEqual({ title: '技能升级', sub: '烈焰掌', tone: 'spirit' });
        expect(TOAST_RULES['skill:upgrade'].render({ skillTreeId: 'nope' }, GAME).sub).toBe('nope');
        expect(TOAST_RULES['dungeon:complete'].render({ dungeonId: 'ice_cave', difficulty: 2 }, GAME)).toEqual({ title: '副本通关', sub: '寒冰洞窟', tone: 'gold' });
        expect(TOAST_RULES['dungeon:complete'].render({ dungeonId: 'nope' }, GAME).sub).toBe('nope');
        expect(TOAST_RULES['dungeon:complete'].render({}, null).sub).toBe('');
        expect(TOAST_RULES['recharge:success'].render({ jade: 680, vipLevel: 2 }, GAME)).toEqual({ title: '充值成功', sub: '仙玉 680 · VIP 2', tone: 'gold' });
        expect(TOAST_RULES['recharge:success'].render({ jade: 680 }, GAME).sub).toBe('仙玉 680');
        expect(TOAST_RULES['recharge:success'].render({}, GAME).sub).toBe('');
    });
});

describe('Toast · show 与 DOM', () => {
    test('show：root 下建 .toast（图标圈 + 标题 + 副标题），tone → toast-<tone>，quality → border-quality-<q>，初始 toast-enter', () => {
        const { toast, root } = makeEnv();
        toast.show({ icon: 'fa-star', title: '升级', sub: 'Lv.12', tone: 'gold', quality: 'purple' });
        expect(root.children).toHaveLength(1);
        const el = root.children[0];
        expect(el.tagName).toBe('DIV');
        for (const c of ['toast', 'toast-gold', 'border-quality-purple', 'toast-enter']) expect(el.classList.contains(c), c).toBe(true);
        const [icon, body] = el.children;
        expect(icon.classList.contains('toast-icon')).toBe(true);
        expect(icon.classList.contains('fa')).toBe(true);
        expect(icon.classList.contains('fa-star')).toBe(true);
        expect(texts(el)).toEqual(['升级', 'Lv.12']);
    });

    test('副标题为空时不建副标题节点；空标题 / null 不弹', () => {
        const { toast, root } = makeEnv();
        toast.show({ icon: 'fa-trophy', title: '副本通关', sub: '', tone: 'gold' });
        expect(root.children[0].children[1].children).toHaveLength(1);
        expect(root.children[0].classList.contains('toast-gold')).toBe(true);
        toast.show({ icon: 'fa-star', title: '', sub: 'x' });
        toast.show(null);
        expect(root.children).toHaveLength(1);
    });

    test('时间线：下一拍 toast-enter → toast-in（CSS 过渡）；2.6s 后 toast-out；再 0.4s 移除', () => {
        const { toast, root, clock } = makeEnv();
        toast.show({ icon: 'fa-star', title: '升级', tone: 'gold' });
        const el = root.children[0];
        expect(clock.pending()).toBe(2);
        clock.advance(30);
        expect(el.classList.contains('toast-enter')).toBe(false);
        expect(el.classList.contains('toast-in')).toBe(true);
        clock.advance(STAY_MS - 30 - 1);                            // 现在 29+2569 = 2599ms：还差 1ms
        expect(el.classList.contains('toast-out')).toBe(false);
        clock.advance(1);
        expect(el.classList.contains('toast-out')).toBe(true);
        expect(root.children).toHaveLength(1);
        clock.advance(LEAVE_MS);
        expect(root.children).toHaveLength(0);
        expect(el.removed).toBe(true);
    });

    test('最多 3 条：第 4 条进来时最旧的一条立刻移除并清掉它的计时器', () => {
        const { toast, root, clock } = makeEnv();
        const els = [];
        for (let i = 0; i < 4; i++) { toast.show({ icon: 'fa-star', title: 'T' + i, tone: 'gold' }); els.push(root.children.at(-1)); }
        expect(root.children).toHaveLength(3);
        expect(els[0].removed).toBe(true);
        expect(root.children.map(e => texts(e)[0])).toEqual(['T1', 'T2', 'T3']);
        expect(clock.pending()).toBe(6);                              // 3 条 × (进入 + 退出)；被挤掉那条的 2 个已清
        clock.advance(STAY_MS + LEAVE_MS);
        expect(root.children).toHaveLength(0);
    });

    test('没有 root（#toast-layer 不在）/ 没有 document 时静默不抛', () => {
        const { toast } = makeEnv(false);
        expect(() => toast.show({ icon: 'fa-star', title: 'x' })).not.toThrow();
        expect(() => toast.init(new EventManager(), GAME)).not.toThrow();
        expect(() => new Toast({ document: null }).show({ icon: 'fa-star', title: 'x' })).not.toThrow();
    });

    test('不注入计时器时走全局 setTimeout / clearTimeout，但必须以 window 身份调用（裸存成属性再调 → 浏览器 Illegal invocation）', () => {
        // 哨兵：模拟浏览器 —— this 不是 undefined（全局）就抛 Illegal invocation
        const g = {
            setTimeout: function (fn, ms) { if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation'); return 11; },
            clearTimeout: function (id) { if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation'); },
        };
        const saved = { st: globalThis.setTimeout, ct: globalThis.clearTimeout };
        globalThis.setTimeout = g.setTimeout; globalThis.clearTimeout = g.clearTimeout;
        try {
            const root = new FakeElement('div');
            const toast = new Toast({ document: { createElement: (t) => new FakeElement(t) }, root });
            expect(() => toast.show({ icon: 'fa-star', title: 'x' })).not.toThrow();
            expect(root.children).toHaveLength(1);
            expect(() => toast.destroy()).not.toThrow();          // destroy 清计时器也走 clearTimeout
        } finally {
            globalThis.setTimeout = saved.st; globalThis.clearTimeout = saved.ct;
        }
    });
});

describe('Toast · init：订阅真实 EventManager', () => {
    test('只订阅规则表里的事件；触发后按规则弹；规则返回 null 不弹；destroy 后不再弹', () => {
        const { toast, root } = makeEnv();
        const em = new EventManager();
        toast.init(em, GAME);
        expect(toast.listeners.map(l => l.event).sort()).toEqual(Object.keys(TOAST_RULES).sort());

        em.emit('player:levelup', { newLevel: 5, realm: 0, stage: 1 });
        em.emit('equipment:drop', { equipment: { name: '青钢剑', rarity: 'blue' }, source: 'enemy_drop' });
        em.emit('battle:damage', { amount: 10 });
        em.emit('equipment:drop', { source: 'enemy_drop' });
        expect(root.children).toHaveLength(2);
        expect(texts(root.children[0])).toEqual(['升级', 'Lv.5 · 武者初期']);
        expect(texts(root.children[1])).toEqual(['青钢剑', '获得装备']);
        expect(root.children[1].classList.contains('border-quality-blue')).toBe(true);

        toast.destroy();
        expect(toast.listeners).toHaveLength(0);
        em.emit('player:levelup', { newLevel: 6, realm: 0, stage: 1 });
        expect(root.children).toHaveLength(2);
    });

    test('重复 init 不重复订阅；eventManager 为空时静默', () => {
        const { toast } = makeEnv();
        const em = new EventManager();
        toast.init(em, GAME); toast.init(em, GAME);
        expect(toast.listeners).toHaveLength(Object.keys(TOAST_RULES).length);
        const { toast: t2 } = makeEnv();
        expect(() => t2.init(null, GAME)).not.toThrow();
        expect(t2.listeners).toHaveLength(0);
    });

    test('没有 game 时文案退化（等级只显示 Lv.N），不抛', () => {
        const { toast, root } = makeEnv();
        toast.init(new EventManager(), null);
        expect(() => new EventManager().emit('x')).not.toThrow();
        const em = new EventManager();
        toast.destroy(); toast.init(em, null);
        em.emit('player:levelup', { newLevel: 5, realm: 0, stage: 1 });
        expect(texts(root.children[0])).toEqual(['升级', 'Lv.5']);
    });
});

describe('Toast · 页面接入契约', () => {
    test('index.html：#toast-layer 有 pointer-events-none；Toast.js 排在 UIManager.js 之前', () => {
        const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
        expect(html).toMatch(/<div id="toast-layer"[^>]*class="[^"]*pointer-events-none/);
        const iToast = html.indexOf('src/ui/Toast.js'), iUI = html.indexOf('src/ui/UIManager.js');
        expect(iToast).toBeGreaterThan(0);
        expect(iToast).toBeLessThan(iUI);
    });

    test('UIManager.init 挂载 Toast（window.Toast 存在时），destroy 一并销毁', () => {
        const src = readFileSync(new URL('../../src/ui/UIManager.js', import.meta.url), 'utf8');
        expect(src).toMatch(/new ToastClass\(/);
        expect(src).toMatch(/this\.toast\.init\(/);
        expect(src).toMatch(/this\.toast\.destroy\(/);
    });

    test('源码行数 ≤ 250（新文件红线）；以普通 <script> 加载，不得出现 export 语句（与 UIManager.js 同约定）', () => {
        const src = readFileSync(new URL('../../src/ui/Toast.js', import.meta.url), 'utf8');
        expect(src.split('\n').length).toBeLessThanOrEqual(250);
        expect(src).not.toMatch(/^\s*export\s/m);
        expect(src).toMatch(/window\.Toast = Toast/);
    });
});
