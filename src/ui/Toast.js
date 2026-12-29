/**
 * Toast - 关键事件的纸贴提示（屏幕顶部居中，自动消失）
 *
 * 为什么需要：L2 ① 把战斗日志默认收起后，升级 / 突破 / 掉落 / 任务完成这些「值得高兴一下」的
 * 反馈没有出口了。这里订阅 eventManager 上已有的业务事件（业务代码零改动），在顶部弹 Q 版纸贴。
 *
 * 约定：
 * - 不碰业务状态：只读 payload + game.metadata 把 id 翻译成名字
 * - 规则表驱动：TOAST_RULES[event] = { icon, render(payload, game) → { title, sub, tone, quality? } | null }
 *   返回 null = 这条不弹（例如 equipment:drop 没带装备）
 * - 白名单只有「关键事件」：战斗逐击（battle:damage / attack / skill）不弹 —— 会刷屏；
 *   quest:complete 也不弹 —— 主线完成已有带奖励明细的专属弹窗（mainQuest.showQuestCompletePopup）
 * - DOM / 计时器可注入（测试用记录式假 DOM + 手动时钟）；root 不在时静默
 */

const MAX_VISIBLE = 3;

// 境界阶段名：realmConfig[realm].stages[stage - 1].name（stage 从 1 起）；取不到返回 ''
function stageName(game, realm, stage) {
    const cfg = game && game.metadata && game.metadata.realmConfig;
    const r = Array.isArray(cfg) ? cfg[realm] : null;
    const s = r && Array.isArray(r.stages) ? r.stages[stage - 1] : null;
    return (s && s.name) || '';
}
function realmName(game, realm) {
    const cfg = game && game.metadata && game.metadata.realmConfig;
    const r = Array.isArray(cfg) ? cfg[realm] : null;
    return (r && r.name) || '';
}
function byId(list, id) {
    return Array.isArray(list) ? (list.find(x => x && x.id === id) || null) : null;
}

const TOAST_RULES = {
    'player:levelup': {
        icon: 'fa-star',
        render: (p, game) => {
            const realm = realmName(game, p.realm), stage = stageName(game, p.realm, p.stage);
            // 等级 = 总等级（payload.totalLevel，见 game.getLevelDisplay）；老事件没带时退回阶段内 newLevel
            const lv = p.totalLevel ?? p.newLevel ?? '?';
            return { title: '升级', sub: `Lv.${lv}${realm ? ' · ' + realm + stage : ''}`, tone: 'gold' };
        }
    },
    'player:breakthrough': {
        icon: 'fa-fire',
        render: (p, game) => {
            const name = realmName(game, p.realm), stage = stageName(game, p.realm, p.stage);
            // 2026-12-27：stages[].name 是「前期/中期/后期/巅峰」段名（一段连用 3 阶），只写段名
            // 玩家看不出 4→5 阶变了什么 → 带上小境界阶数「炼气5阶·中期」
            return { title: '突破', sub: name ? `${name}${p.stage}阶·${stage}` : '?', tone: 'purple' };
        }
    },
    'equipment:drop': {
        icon: 'fa-gift',
        render: (p) => {
            const eq = p && p.equipment;
            if (!eq) return null;
            return { title: eq.name || '装备', sub: '获得装备', tone: 'spirit', quality: eq.rarity || 'white' };
        }
    },
    'skill:upgrade': {
        icon: 'fa-hand-sparkles',
        render: (p, game) => {
            const tree = game && byId(game.metadata && game.metadata.realmSkills, p.skillTreeId);
            return { title: '技能升级', sub: (tree && tree.name) || p.skillTreeId || '', tone: 'spirit' };
        }
    },
    'dungeon:complete': {
        icon: 'fa-trophy',
        render: (p, game) => {
            const d = game && game.metadata && game.metadata.resourceDungeons;
            const cfg = d && d[p.dungeonId];
            return { title: '副本通关', sub: (cfg && cfg.name) || p.dungeonId || '', tone: 'gold' };
        }
    },
    'recharge:success': {
        icon: 'fa-gem',
        render: (p) => {
            const parts = [];
            if (p.jade != null) parts.push(`仙玉 ${p.jade}`);
            if (p.vipLevel) parts.push(`VIP ${p.vipLevel}`);
            return { title: '充值成功', sub: parts.join(' · '), tone: 'gold' };
        }
    },
    // 外传线解锁（2026-12-27 触达修复）：境界过门槛时 mainQuest.checkSideStoryUnlocks 发出
    'sideStory:unlocked': {
        icon: 'fa-book-open',
        render: (p) => {
            if (!p || !p.title) return null;
            return { title: '新外传解锁', sub: `「${p.title}」· 任务面板可接取`, tone: 'spirit' };
        }
    }
};

class Toast {
    /**
     * @param {object} [deps] document / root(#toast-layer) / setTimeout / clearTimeout 可注入
     */
    constructor(deps = {}) {
        this.document = deps.document !== undefined ? deps.document : (typeof document !== 'undefined' ? document : null);
        this.root = deps.root !== undefined ? deps.root : (this.document ? this.document.getElementById('toast-layer') : null);
        // 浏览器的 setTimeout / clearTimeout 必须在 window 上调用（裸存成属性再调会 Illegal invocation）→ 包一层透传
        this.setTimeout = deps.setTimeout || ((fn, ms) => setTimeout(fn, ms));
        this.clearTimeout = deps.clearTimeout || ((id) => clearTimeout(id));
        this.eventManager = null;
        this.game = null;
        this.listeners = [];
        this.items = [];          // 在屏的 { el, enterTimer, leaveTimer }
    }

    init(eventManager, game) {
        this.game = game;
        if (!eventManager || this.listeners.length) return;     // 没有总线 / 重复 init：静默
        this.eventManager = eventManager;
        for (const [event, rule] of Object.entries(TOAST_RULES)) {
            // EventManager 回调收到的是包装后的 event（{ name, data, … }），payload 在 event.data
            const fn = (evt) => {
                const payload = (evt && evt.data !== undefined ? evt.data : evt) || {};
                const model = rule.render(payload, this.game);
                if (model) this.show({ icon: rule.icon, ...model });
            };
            eventManager.on(event, fn);
            this.listeners.push({ event, fn });
        }
    }

    destroy() {
        if (this.eventManager) {
            for (const { event, fn } of this.listeners) this.eventManager.off(event, fn);
        }
        this.listeners = [];
        this.eventManager = null;
        for (const it of this.items) this._clearTimers(it);
        this.items = [];
    }

    /** 弹一条。model = { icon, title, sub?, tone?, quality? }；没有 root / document / 标题时静默 */
    show(model) {
        if (!model || !model.title || !this.root || !this.document) return null;
        // 超出上限：最旧的一条立刻移除（它的计时器一并清掉，避免后面误删别的条）
        while (this.items.length >= MAX_VISIBLE) this._removeNow(this.items[0]);

        const doc = this.document;
        const el = doc.createElement('div');
        el.className = `toast toast-${model.tone || 'paper'} toast-enter` + (model.quality ? ` border-quality-${model.quality}` : '');

        const icon = doc.createElement('div');
        icon.className = `toast-icon fa ${model.icon || 'fa-bell'}`;
        el.appendChild(icon);

        const body = doc.createElement('div');
        body.className = 'toast-body';
        const title = doc.createElement('div');
        title.className = 'toast-title';
        title.textContent = model.title;
        body.appendChild(title);
        if (model.sub) {
            const sub = doc.createElement('div');
            sub.className = 'toast-sub';
            sub.textContent = model.sub;
            body.appendChild(sub);
        }
        el.appendChild(body);
        this.root.appendChild(el);

        const item = { el, enterTimer: null, leaveTimer: null };
        this.items.push(item);
        item.enterTimer = this.setTimeout(() => {
            item.enterTimer = null;
            el.classList.remove('toast-enter');
            el.classList.add('toast-in');
        }, Toast.ENTER_MS);
        item.leaveTimer = this.setTimeout(() => {
            item.leaveTimer = null;
            el.classList.remove('toast-in');
            el.classList.add('toast-out');
            item.leaveTimer = this.setTimeout(() => this._removeNow(item), Toast.LEAVE_MS);
        }, Toast.STAY_MS);
        return el;
    }

    _clearTimers(item) {
        if (item.enterTimer != null) { this.clearTimeout(item.enterTimer); item.enterTimer = null; }
        if (item.leaveTimer != null) { this.clearTimeout(item.leaveTimer); item.leaveTimer = null; }
    }

    _removeNow(item) {
        this._clearTimers(item);
        const i = this.items.indexOf(item);
        if (i >= 0) this.items.splice(i, 1);
        if (item.el && item.el.parent === this.root) this.root.removeChild(item.el);
        else if (item.el && typeof item.el.remove === 'function') item.el.remove();
    }
}

// 时间常量挂在类上：实现和测试共用同一份数字（改停留时长不用同步魔数）
Toast.ENTER_MS = 30;        // 下一拍把 toast-enter 换成 toast-in，让 CSS 过渡有起点
Toast.STAY_MS = 2600;
Toast.LEAVE_MS = 400;       // toast-out 淡出时长，之后 remove

// 双导出：Node（vitest / 测试，import 拿 module.exports）+ 页面全局（index.html 以普通 <script> 加载，
// 所以这里不能出现 export 语句 —— 与 UIManager.js 同一套约定）
if (typeof module !== 'undefined' && module.exports) {
    Toast.RULES = TOAST_RULES;
    module.exports = Toast;
} else if (typeof window !== 'undefined') {
    window.Toast = Toast;
    window.TOAST_RULES = TOAST_RULES;
    // 便捷全局入口：任何系统不经过事件总线直接弹轻提示（非阻塞、自动消失）。
    // game.showNotification 是阻塞式 alert（要点确定），高频轻反馈（装备成功、入口锁定说明）
    // 改走这里——2026-12-29 技能配置面板接入时定案：操作反馈不打断玩家。
    window.showToastMessage = function (title, sub, tone = 'spirit', icon = 'fa-bell') {
        try {
            const t = window.Toast ? new Toast() : null;
            if (!t) return null;
            // root 每次 show 时从 document 取（面板重排后 #toast-layer 常驻，构造时取一次即可）
            t.document = document;
            t.root = document.getElementById('toast-layer');
            return t.show({ icon, title, sub, tone });
        } catch (e) {
            console.warn('showToastMessage 失败（不影响主流程）:', e);
            return null;
        }
    };
}
