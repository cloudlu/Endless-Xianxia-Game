// qchapter.js — 地图章节表现层（PixiJS + DOM）
// 逻辑在 mapChapter.js（切章 / 首通 / 分布 / 地标 / 迷雾 / 章节门槛 / 地图间传送阵），这里只画五样东西，全部挂在本文件自己的原型方法上：
//   1. 章节色调叠层：当前章 config.tint / tintAlpha → 一张盖满卷轴的乘法矩形（场景整体变冷 / 变暗，角色也不例外 = 氛围）
//   2. 章节标题卡：切章 / 进图时 DOM 卡片「第 N 章 · 名字」淡入停 2.2s 淡出（#q-chapter-title）
//   3. 边界出口标：右边界「深入 →」（本章 BOSS 没除 → 挂「需先击败 BOSS」）；最后一章右边界 = 地图间传送阵「前往下一张图」（境界不够 → 灰 + 门槛）；
//      第 1 章左边界 = 村口传送阵「回宗门 / 上一张图」；非第 1 章的左边界「← 返回」。DOM 悬浮标随摄像机滚动；传送阵可点（useMapPortal）
//   4. 章节名：左上角地图名旁（#q-chapter-label）+ 小地图弹窗顶部的章节点条（#q-chapter-dots：①②③，当前高亮、已通打勾、门槛开 ✦）
//   5. 地标木牌（2026-12-20）：本章 landmarks 各一块 .q-landmark（icon + 名字）随摄像机滚动；走近到访后变淡打勾
// 依赖 qmap.js：建场景时把 mapLayer 挂到 mapScene.layer、帧循环每帧调 _qchapterTick、_qmapWorldToLayer 做坐标换算。
// 宗门 / 单章图（没配 mapChapters）：全部不画。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined') return;
    const P = EndlessCultivationGame.prototype;

    // 标题卡停留时长（毫秒）：读 4~6 个字 + 看一眼色调变化
    const TITLE_HOLD_MS = 2200;
    // 出口标离边界的距离（逻辑单位）：标在边界内侧（checkChapterEdge 的 EXIT_MARGIN = 4 之外）
    const EXIT_SIGN_X = 6;
    const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];

    // 当前章配置（没挂 mapChapter.js / 宗门 / 单章 → null）
    function chapterOf(game) {
        if (typeof game.getChapterConfig !== 'function' || typeof game.getMapChapterCount !== 'function') return null;
        if (typeof game.isSectMap === 'function' && game.isSectMap()) return null;
        if (game.getMapChapterCount() < 2) return null;
        return game.getChapterConfig(game.getCurrentChapterIndex());
    }

    // 某图已首通的章（存档 clearedChapters[mapType]）；没有 → 空集
    function clearedSet(game) {
        const id = game._chapterMapId && game._chapterMapId();
        const all = (game.persistentState && game.persistentState.clearedChapters) || {};
        return new Set(Array.isArray(all[id]) ? all[id] : []);
    }

    function el(id) { return document.getElementById(id); }
    function setText(node, txt) { if (node && node.textContent !== txt) node.textContent = txt; }

    // ==================== 建层（initMapScene 末尾调） ====================
    P._qchapterBuild = function () {
        const b3d = this.mapScene, layer = b3d && b3d.layer;
        if (!layer) return;
        const canvas = el('map-canvas');
        const host = canvas ? canvas.parentElement : document.body;
        // 清旧 DOM（mapLayer 本身已被 initMapScene 重建；这些挂在 canvas 容器 / 面板里，不随层销毁）
        for (const id of ['q-chapter-title', 'q-chapter-exit', 'q-chapter-entry', 'q-chapter-label', 'q-chapter-dots']) {
            const n = el(id); if (n) n.remove();
        }
        host.querySelectorAll('.q-landmark').forEach(n => n.remove());
        const cfg = chapterOf(this);
        if (!cfg) return;

        // 1. 色调叠层：盖满整张卷轴，multiply 混合，alpha = tintAlpha（0 / 未配 = 不建）
        if (cfg.tint && cfg.tintAlpha > 0 && typeof this._qmapScrollWidth === 'function') {
            const g = new PIXI.Graphics();
            g.rect(0, 0, this._qmapScrollWidth() || layer.width, layer.height || 1152)
                .fill({ color: cfg.tint, alpha: cfg.tintAlpha });
            g.blendMode = 'multiply';
            layer.addChild(g);
            b3d.chapterTint = g;
        }

        // 2 + 3. 标题卡 / 出口标 / 地标：挂在 canvas 容器上（和 #sect-feature-layer 同宿主、同原点）
        for (const [id, cls] of [['q-chapter-title', 'q-chapter-title'], ['q-chapter-exit', 'q-chapter-sign q-chapter-sign-exit'], ['q-chapter-entry', 'q-chapter-sign q-chapter-sign-entry']]) {
            const n = document.createElement('div');
            n.id = id;
            n.className = cls;
            if (id === 'q-chapter-title') n.setAttribute('aria-live', 'polite');
            host.appendChild(n);
        }
        // 地图间传送阵（2026-12-20）：出口标 / 入口标变成传送阵时可点（CSS .q-chapter-portal 开 pointer-events）。
        // 非传送章（「深入 →」/「← 返回」）走 qmap 帧循环的边界检测，不点
        for (const id of ['q-chapter-exit', 'q-chapter-entry']) {
            const n = el(id);
            if (!n) continue;
            n.setAttribute('role', 'button');
            n.addEventListener('click', () => {
                const which = n.dataset.portal;
                if (!which) return;
                if (typeof this.useMapPortal === 'function') this.useMapPortal(which);
            });
        }
        // 5. 地标木牌（2026-12-20）：每章配置的地标各一块，data-lm=下标；位置 / 到访态在 _qchapterSync 每帧同步
        if (typeof this.getChapterLandmarks === 'function') {
            for (const lm of this.getChapterLandmarks()) {
                const n = document.createElement('div');
                n.className = 'q-landmark' + (lm.visited ? ' is-visited' : '');   // 初态按存档：切章 / 重载回来的木牌不闪一帧「未到访」
                n.dataset.lm = String(lm.index);
                n.dataset.visited = String(lm.visited);
                // name / icon 来自配置（ConfigValidator 校验：icon 必须是 fa- 前缀的 FA6 free solid 图标名）
                n.innerHTML = `<i class="fa-solid ${lm.visited ? 'fa-check' : lm.icon}"></i><span>${lm.name.replace(/[<>&]/g, '')}</span>`;
                host.appendChild(n);
            }
        }

        // 4. 章节名：地图名旁 + 小地图弹窗章节点条（#mini-map 里，canvas 上方）
        const mapLabel = el('current-map-label');
        if (mapLabel && !el('q-chapter-label')) {
            const label = document.createElement('span');
            label.id = 'q-chapter-label';
            label.className = 'q-chapter-label';
            mapLabel.appendChild(label);
        }
        const miniMap = el('mini-map');
        if (miniMap && !el('q-chapter-dots')) {
            const dots = document.createElement('div');
            dots.id = 'q-chapter-dots';
            dots.className = 'q-chapter-dots';
            miniMap.prepend(dots);
        }

        this._qchapterSync();
        // 建场景 = 刚进图 / 切章 / 刷新：进图时也亮一次章节卡，让玩家知道「这是第几章」
        if (b3d.chapterFx) this._qchapterShowTitle(b3d.chapterFx);
        else this._qchapterShowTitle({ index: this.getCurrentChapterIndex(), name: cfg.name, dir: 0 });
    };

    // ==================== 每帧同步（qmap 帧循环调） ====================
    P._qchapterSync = function () {
        const cfg = chapterOf(this);
        if (!cfg) return;
        const idx = this.getCurrentChapterIndex();
        const last = this.getMapChapterCount() - 1;
        const B = (this.mapScene && this.mapScene.PLAYER_BOUNDARY) || SIZES.PLAYER_BOUNDARY;
        const canvas = el('map-canvas');
        const host = canvas ? canvas.parentElement : document.body;

        setText(el('q-chapter-label'), ` · 第 ${idx + 1} 章 ${cfg.name}`);

        // 出口标：右边界「深入 →」（最后一章 = 地图间传送阵「前往下一张图」；BOSS 没打 → 挂「需先击败 BOSS」）；
        // 左边界：第 1 章 = 村口传送阵（回宗门 / 上一张图，可点）；非第 1 章「← 返回」
        const place = (node, x) => {
            if (!node) return;
            const p = typeof this._qmapWorldToLayer === 'function' ? this._qmapWorldToLayer(x, 0) : null;
            node.style.display = p ? '' : 'none';
            if (p) node.style.left = p.x + 'px';
        };
        const gate = typeof this.getChapterGate === 'function' ? this.getChapterGate() : null;
        const portal = typeof this.getMapPortal === 'function' ? this.getMapPortal('end') : null;
        const endPortal = idx >= last && portal && portal.kind === 'map';
        const exit = el('q-chapter-exit');
        place(exit, B - EXIT_SIGN_X);
        if (exit) {
            exit.classList.toggle('q-chapter-sign-end', idx >= last && !endPortal);
            exit.classList.toggle('q-chapter-portal', !!endPortal);
            exit.classList.toggle('q-chapter-portal-locked', !!endPortal && !portal.enabled);
            const txt = endPortal ? portal.label : (idx >= last ? '尽头' : (gate && gate.needBoss ? '深入 →（需先击败 BOSS）' : '深入 →'));
            setText(exit, txt);
            exit.dataset.portal = endPortal ? 'end' : '';
        }
        const entry = el('q-chapter-entry');
        // 第 1 章左边界 = 村口传送阵（地图间）；非第 1 章 = 「← 返回」切章；单章图两者都无
        const startPortal = idx === 0 && typeof this.getMapPortal === 'function' ? this.getMapPortal('start') : null;
        if (entry) entry.style.display = idx > 0 || (startPortal && startPortal.kind !== 'none') ? '' : 'none';
        if (idx > 0) { place(entry, -B + EXIT_SIGN_X); setText(entry, '← 返回'); entry.dataset.portal = ''; }
        else if (startPortal && startPortal.kind !== 'none') {
            place(entry, -B + EXIT_SIGN_X);
            entry.classList.add('q-chapter-portal');
            setText(entry, startPortal.label);
            entry.dataset.portal = 'start';
        }

        // 地标木牌：位置随摄像机；到访后变淡打勾（icon 换成 fa-check）。到访态只在变化时写 DOM
        if (typeof this.getChapterLandmarks === 'function') {
            const lms = this.getChapterLandmarks();
            for (const lm of lms) {
                const node = host.querySelector(`.q-landmark[data-lm="${lm.index}"]`);
                if (!node) continue;
                place(node, lm.wx);
                if (node.dataset.visited !== String(lm.visited)) {
                    node.dataset.visited = String(lm.visited);
                    node.classList.toggle('is-visited', lm.visited);
                    node.title = lm.visited ? '已到访' : '';
                    const ic = node.querySelector('i');
                    if (ic) { ic.className = lm.visited ? 'fa-solid fa-check' : `fa-solid ${lm.icon}`; }
                }
            }
        }

        // 小地图章节点条：①②③… 当前章高亮，已首通的打勾，BOSS 已除（门槛开）但没首通的 ✦（弹窗关着时 sync 不跑 renderMiniMap，但这里只改 DOM，便宜）
        const dots = el('q-chapter-dots');
        if (dots) {
            const cleared = clearedSet(this);
            const sig = `${idx}|${last}|${[...cleared].join(',')}`;
            if (dots.dataset.sig !== sig) {
                dots.dataset.sig = sig;
                const names = this.metadata.mapChapters[this._chapterMapId()];
                const bossOk = (i) => typeof this.isChapterBossKilled === 'function' && this.isChapterBossKilled(i);
                dots.innerHTML = names.map((c, i) => {
                    const cls = i === idx ? ' is-cur' : cleared.has(i) ? ' is-cleared' : '';
                    const mark = cleared.has(i) && i !== idx ? '✓' : (bossOk(i) && !cleared.has(i) ? '✦' : (CIRCLED[i] || i + 1));
                    const tip = `第 ${i + 1} 章 ${c.name}${bossOk(i) ? '' : '（击败 BOSS 后可深入）'}`;
                    return `<span class="q-chapter-dot${cls}" title="${tip}">${mark}<em>${c.name}</em></span>`;
                }).join('');
            }
        }
    };

    // ==================== 标题卡 ====================
    let titleTimer = null;
    P._qchapterShowTitle = function (fx) {
        const node = el('q-chapter-title');
        if (!node) return;
        const name = String(fx.name || '').replace(/[<>&]/g, '');
        node.innerHTML = `<div class="q-chapter-title-kicker">第 ${(fx.index || 0) + 1} 章</div><div class="q-chapter-title-name">${name}</div>`;
        node.classList.remove('q-chapter-title-out');
        node.classList.add('q-chapter-title-in');
        if (titleTimer) clearTimeout(titleTimer);
        titleTimer = setTimeout(() => {
            node.classList.remove('q-chapter-title-in');
            node.classList.add('q-chapter-title-out');
        }, TITLE_HOLD_MS);
    };

    // 帧循环钩子（qmap.js 每帧调）：出口标随摄像机滚动 + 章节名 / 章节点同步
    P._qchapterTick = function () {
        this._qchapterSync();
    };
})();
