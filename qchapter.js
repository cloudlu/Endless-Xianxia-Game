// qchapter.js — 地图章节表现层（PixiJS + DOM）
// 逻辑在 mapChapter.js（切章 / 首通 / 分布 / 地标 / 迷雾 / 章节门槛 / 地图间传送门），这里只画五样东西，全部挂在本文件自己的原型方法上：
//   1. 章节色调叠层：当前章 config.tint / tintAlpha → 一张盖满卷轴的乘法矩形（场景整体变冷 / 变暗，角色也不例外 = 氛围）
//   2. 章节标题卡：切章 / 进图时 DOM 卡片「第 N 章 · 名字」淡入停 2.2s 淡出（#q-chapter-title）
//   3. 边界出口标：右边界「深入 →」（本章 BOSS 没除 → 挂「需先击败 BOSS」）；最后一章右边界 = 地图间传送门（底座光圈 + 站立蓝色光门 + 目的地名牌；境界不够 → 灰 + 冻结）；
//      第 1 章左边界 = 村口传送门（回宗门 / 上一张图）；非第 1 章的左边界「← 返回」。文字标是 DOM 悬浮层随摄像机滚动；
//      传送门是 PIXI 场景层物件（2026-12-22 迁层：DOM 门永远画在 canvas 之上 → 门体盖底座、人物走近头被门图挡住，无解）
//   4. 章节名：左上角地图名旁（#q-chapter-label）+ 小地图弹窗顶部的章节点条（#q-chapter-dots：①②③，当前高亮、已通打勾、门槛开 ✦）
//   5. 地标木牌（2026-12-20）：本章 landmarks 各一块 .q-landmark（icon + 名字）随摄像机滚动；走近到访后变淡打勾
// 依赖 qmap.js：建场景时把 mapLayer 挂到 mapScene.layer、帧循环每帧调 _qchapterTick、
// _qmapWorldToLayer（client 屏幕坐标，DOM 层用）/ _qmapWorldToLocalPx（mapLayer 本地坐标，PIXI 场景层用）做坐标换算。
// 宗门 / 单章图（没配 mapChapters）：全部不画。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined') return;
    const P = EndlessCultivationGame.prototype;

    // 标题卡停留时长（毫秒）：读 4~6 个字 + 看一眼色调变化
    const TITLE_HOLD_MS = 2200;
    // 出口标离边界的距离（逻辑单位）：标在边界内侧（checkChapterEdge 的 EXIT_MARGIN = 4 之外）
    const EXIT_SIGN_X = 6;
    // 传送门尺寸（逻辑单位，2026-12-22 用户：「太小了，基本看不到」3.2 → 10 / 19）：
    //   PORTAL_DIAMETER = 贴地底座光圈直径 10（角色高 ≈ 11.4 单位，1280×800 下 ≈ 170px）；
    //   PORTAL_HEIGHT = 站立光门高 19 ≈ 1.65 个角色高（≈ 320px，看起来能走进去）。
    // 中心离边界 EXIT_SIGN_X = 6 → 底座光圈占 [B−11, B−1]（B=117 时 [106,116]，外缘离边界 1 单位不切图）；
    // 光门是竖立的，占地 footprint 就是底座那一条 → map.js::_placeZoneMonsters 右段 PORTAL_CLEAR_X = 11 让位不变，改这里要同步。
    const PORTAL_DIAMETER = 10;
    const PORTAL_HEIGHT = 19;
    // 站立式蓝色光门贴图（docs/art.md §4.11，2026-12-22 已出图；加载失败 onerror 隐藏门体，只剩底座光圈）
    const PORTAL_ART = 'Images/qstyle/portal-gate-cut.webp';
    // 底座贴地光圈（§4.10 portal-array，已出图）：光门立在它上面
    const PORTAL_BASE_ART = 'Images/qstyle/portal-array-cut.webp';
    // 光门贴图宽高比（portal-gate-cut.webp 546×900 RGBA）：门高按 PORTAL_HEIGHT 定，宽等比
    const PORTAL_DOOR_RATIO = 546 / 900;
    const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨'];

    // ==================== 层间边界光效（2026-12-23 用户：「层与层之间只有文字显示可以去下一层或者上一层，没有投入感，是不是可以考虑在层与层之间地图边缘加入一些光亮变化显示有路可走」） ====================
    // 中段章节的左 / 右边界贴一条纵向光带 + 3 颗错拍上升光点，挂 mapLayer 随相机滚动——走到边缘能看见「路在延伸」。
    //   右边界（非末章）= 暖金色（深入），左边界（非首章）= 冷蓝色（返回）；
    //   本章 BOSS 没打（getChapterGate().needBoss）→ 右光带压暗变灰（路封着但可见，文字标已有「需先击败 BOSS」）。
    // 第 1 章左（村口传送门）和最后一章右（地图间传送门）**不加**——那里已有站立光门，光带会打架（用户明确要求）。
    // 几何：光带 = 3 条竖条模拟柔边（PIXI Graphics rect 无原生竖向渐变；外条最宽最淡 → 内条最窄最亮）。
    let edgeGlow = null;        // 'left' | 'right' → { wrap, g, motes[], ... }；wrap 挂 mapLayer，切章 mapLayer 重建时随层销毁（_qchapterBuild 清 edgeGlow）
    let edgeGlowLastNow = 0;
    // 光带颜色：右暖金（前路）/ 左冷蓝（来路）；灰 = BOSS 封锁（路可见但封着）
    const EDGE_GLOW_WARM = { band: 0xFFC46B, mote: 0xFFD98E };
    const EDGE_GLOW_COOL = { band: 0x7FB4FF, mote: 0xA9CCFF };
    const EDGE_GLOW_LOCKED = { band: 0x8A8A8A, mote: 0x9A9A9A };

    // 每帧驱动入口（_qchapterSync 末尾调）：按当前章算两侧「该不该亮」→ 建 / 更新 / 显隐。
    // 光带 x 用卷轴总宽像素直接定位（_qmapScrollWidth = mapper.totalW），不依赖边界换算——**贴死卷轴端点**：
    //   左带 x=0 起、右带右缘 = 卷轴右端点（端点 − 带宽）。2026-12-24 用户「章节之间的提示线没有靠边」——
    //   初版沿用了出口标的内缩 6 单位几何，右带离卷轴边缘差 6 单位 ≈ 145px，看起来浮在图中间。
    P._qchapterEdgeGlow = function () {
        const layer = this.mapScene && this.mapScene.layer;
        if (!layer) { edgeGlow = null; return; }
        if (!edgeGlow) edgeGlow = {};
        const idx = this.getCurrentChapterIndex();
        const last = this.getMapChapterCount() - 1;
        const totalW = (typeof this._qmapScrollWidth === 'function' && this._qmapScrollWidth()) || (layer.width || 0);
        if (!totalW) return;   // 卷轴宽度还没就绪（贴图未加载完）→ 下帧再试
        const gate = typeof this.getChapterGate === 'function' ? this.getChapterGate() : null;
        const blocked = !!(gate && gate.needBoss);
        // 该亮的侧：非首章 → 左冷蓝；非末章 → 右暖金。首章左 / 末章右不建（传送门处，用户明确要求）
        const sides = [
            ['left', idx > 0, 0, EDGE_GLOW_COOL, false],
            ['right', idx < last, totalW, EDGE_GLOW_WARM, blocked],
    ];
        for (const [which, show, wx, palette, locked] of sides) {
            let s = edgeGlow[which];
            if (!show) {
                if (s && s.wrap) s.wrap.visible = false;
                continue;
            }
            if (!s || !s.wrap) {
                edgeGlowBuild(layer);
                s = edgeGlow[which];
            }
            edgeGlowUpdate(s, which, wx, palette, locked, this);
        }
        edgeGlowLastNow = Date.now();
    };

    // 幂等首建：left / right 两个 wrap（光带 Graphics + 3 光点），挂 mapLayer
    function edgeGlowBuild(layer) {
        for (const which of ['left', 'right']) {
            if (edgeGlow[which] && edgeGlow[which].wrap) continue;
            const wrap = new PIXI.Container();
            const g = new PIXI.Graphics();
            wrap.addChild(g);
            const motes = [0, 1, 2].map(() => {
                const m = new PIXI.Graphics();
                wrap.addChild(m);
                return m;
            });
            wrap.zIndex = 1e6 - 1;   // 光带在人物 / 怪之上、色调叠层（1e6）之下
            layer.addChild(wrap);
            edgeGlow[which] = { wrap, g, motes, sig: null, _t: 0, _locked: null };
        }
    }

    // 每帧更新：几何只在首建帧算（换算失败 → 隐藏下帧再试），锁定态变化才重画光带，光点每帧重画
    function edgeGlowUpdate(s, which, edgePx, palette, locked, game) {
        if (s.sig === null) {
            const ppu = game.mapScene.pxPerUnitX;
            const wpx = Math.max(18, ppu * 1.2);           // 光带宽 ≈ 1.2 逻辑单位（≈ 24px）
            const hpx = (game.mapScene.layer.height || 1152) * 0.62;   // 高 ≈ 62% 层高
            // 贴死卷轴端点：左带 x=0 起；右带右缘 = 端点（edgePx = 卷轴总宽）
            s.wrap.position.set(which === 'left' ? 0 : edgePx - wpx, 0);
            s._w = wpx;
            s._h = hpx;
            s.sig = which;                                  // 几何已定
            drawEdgeBand(s, palette, locked);
        }
        if (s._locked !== locked) { s._locked = locked; drawEdgeBand(s, palette, locked); }
        s.wrap.visible = true;
        // 3 颗上升光点：带底 → 带顶，alpha 0→1→0，错拍（2.6 / 3.5 / 4.4s）
        const now = Date.now();
        let dt = (now - edgeGlowLastNow) / 1000;
        if (!(dt >= 0) || dt > 0.5) dt = 1 / 60;
        s._t += dt;
        const moteCol = (s._locked ? EDGE_GLOW_LOCKED : palette).mote;
        for (let mi = 0; mi < s.motes.length; mi++) {
            const m = s.motes[mi];
            const period = 2.6 + mi * 0.9;
            const k = ((s._t / period) + mi * 0.33) % 1;
            const fade = Math.sin(k * Math.PI);
            const r = Math.max(2, s._h * 0.008 * (0.4 + 0.6 * fade));
            m.clear();
            m.circle(0, 0, r).fill({ color: moteCol, alpha: 0.9 * fade });
            m.circle(0, 0, r * 1.7).fill({ color: moteCol, alpha: 0.35 * fade });
            m.visible = fade > 0.02;
            m.position.set((which === 'left' ? 12 : s._w - 12) + (mi - 1) * 9, s._h * (1 - k));
            m.alpha = 1;
        }
    }

    // 光带绘制：3 条竖条（外淡内亮）模拟柔边
    function drawEdgeBand(s, palette, locked) {
        const col = s._locked ? EDGE_GLOW_LOCKED : palette;
        const g = s.g;
        const w = s._w, h = s._h;
        g.clear();
        g.rect(0, 0, w, h).fill({ color: col.band, alpha: 0.10 });
        g.rect(w * 0.22, 0, w * 0.56, h).fill({ color: col.band, alpha: 0.24 });
        g.rect(w * 0.38, 0, w * 0.24, h).fill({ color: col.band, alpha: 0.45 });
        g.visible = true;
    }
    // DOM 门按钮（.q-map-portal）永远画在 canvas 之上 → ①门体盖底座 ②人物走近头被门图挡住，表现层无解。
    // 现在门 = mapLayer（this.mapScene.layer）里的 PIXI 物件（container + base + door + label + motes），
    // container.zIndex = 底座中心 y → 和人物 / 怪同一套 y 排序：走近（y 更大）画在门前，走远被门挡——正确遮挡。
    // 动画全 PIXI ticker 驱动（项目约定：全代码动画，不用序列帧）；锁定 → tint 灰 + 相位冻结。
    let portalFx = null;        // which('start'/'end') → {container, base, door, doorS, label, motes, box, phase, locked, labelSig, moteDx, doorH, dpx}
    let portalLastNow = 0;      // Date.now() 差分出 dt（_qchapterTick 不带参数；锁定冻结期间照常推进，解锁不突跳）
    // 名牌样式（makeNameTag 同款参数 + 蓝系配色：蓝白字 + 深蓝描边，蓝门图上可读）
    const PORTAL_TAG_FONT = '"Resource Han Rounded CN", "Microsoft YaHei", sans-serif';

    // 门名牌只写目的地：getMapPortal().label 统一是「传送阵 · xxx」，门图本身已经说明是传送门
    function portalCaption(label) {
        return String(label || '').replace(/^传送阵\s*·\s*/, '');
    }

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
        // PIXI 门挂在 mapLayer 上，mapLayer.destroy({children:true}) 时已随层销毁——闭包状态必须清掉重建
        portalFx = null;
        edgeGlow = null;
        const cfg = chapterOf(this);
        if (!cfg) return;

        // 1. 色调叠层：盖满整张卷轴，multiply 混合，alpha = tintAlpha（0 / 未配 = 不建）。
        //    zIndex 1e6：mapLayer 开了 zIndex 排序（人物 / 怪 / 门都参与），乘法叠层必须永远最后渲染（盖住一切）
        if (cfg.tint && cfg.tintAlpha > 0 && typeof this._qmapScrollWidth === 'function') {
            const g = new PIXI.Graphics();
            g.rect(0, 0, this._qmapScrollWidth() || layer.width, layer.height || 1152)
                .fill({ color: cfg.tint, alpha: cfg.tintAlpha });
            g.blendMode = 'multiply';
            g.zIndex = 1e6;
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

        // 出口标：右边界「深入 →」（最后一章 = 地图间传送门；BOSS 没打 → 挂「需先击败 BOSS」）；
        // 左边界：第 1 章 = 村口传送门（回宗门 / 上一张图，可点）；非第 1 章「← 返回」。
        // 传送门显示 / 隐藏的判定逻辑在这（endPortal / showStartPortal），PIXI 物件本身由 _qchapterPortalSync 建 / 驱动
        const place = (node, x) => {
            if (!node) return;
            const p = typeof this._qmapWorldToLayer === 'function' ? this._qmapWorldToLayer(x, 0) : null;
            if (!p) { node.style.display = 'none'; return; }
            node.style.display = '';
            if (p) node.style.left = p.x + 'px';
        };
        const gate = typeof this.getChapterGate === 'function' ? this.getChapterGate() : null;
        const portal = typeof this.getMapPortal === 'function' ? this.getMapPortal('end') : null;
        const endPortal = !!(idx >= last && portal && portal.kind === 'map');
        const exit = el('q-chapter-exit');
        if (endPortal) {
            // 最后一章右边界 = 下一张图的传送门（PIXI 场景层物件；文字标让位隐藏）
            if (exit) exit.style.display = 'none';
        } else {
            place(exit, B - EXIT_SIGN_X);
            if (exit) {
                exit.classList.toggle('q-chapter-sign-end', idx >= last);
                const txt = idx >= last ? '尽头'
                    : (gate && gate.needStage ? `深入 →（境界屏障：${gate.stageHint}）`
                    : (gate && gate.needBoss ? '深入 →（需先击败 BOSS）' : '深入 →'));
                setText(exit, txt);
            }
        }
        const entry = el('q-chapter-entry');
        // 第 1 章左边界 = 村口传送门（回宗门 / 上一张图）；非第 1 章 = 「← 返回」文字标切章
        const startPortal = idx === 0 && typeof this.getMapPortal === 'function' ? this.getMapPortal('start') : null;
        const showStartPortal = !!(idx === 0 && startPortal && startPortal.kind !== 'none');
        if (showStartPortal) {
            if (entry) entry.style.display = 'none';
        } else {
            if (entry) entry.style.display = idx > 0 ? '' : 'none';
            if (idx > 0) { place(entry, -B + EXIT_SIGN_X); setText(entry, '← 返回'); }
        }
        // 传送门（PIXI 场景层）：建 / 驱动 / 显隐 / 锁定态全在里面；没场景（宗门 / 单章图）→ 里面自己隐藏旧门
        this._qchapterPortalSync(endPortal ? portal : null, showStartPortal ? startPortal : null);

        // 层间边界光效（2026-12-23）：非首章左 / 非末章右贴光带 + 上升光点——「路在延伸」的视觉暗示
        this._qchapterEdgeGlow();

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

    // ==================== PIXI 场景层传送门 ====================
    // 每帧（_qchapterSync 末尾调）：幂等建门 + 推进动画相位 + 锁定态 / 显隐。endP / startP 都为 null → 全部隐藏。
    // 几何（mapLayer 本地坐标）建门时算一次：pxPerUnit 不随窗口变，相机 / 缩放由 mapLayer 变换统一携带。
    P._qchapterPortalSync = function (endP, startP) {
        const layer = this.mapScene && this.mapScene.layer;
        if (!layer) { portalFx = null; return; }
        if (!portalFx) portalFx = {};
        const B = SIZES.PLAYER_BOUNDARY;
        const wanted = [
            ['end', endP, B - EXIT_SIGN_X],
            ['start', startP, -B + EXIT_SIGN_X],
        ];
        for (const [which, portal, wx] of wanted) {
            let p = portalFx[which];
            if (!portal) {
                // 本章不该有这扇门（非末章 / 非首章 / 没配）→ 隐藏（物件留着，切回该章免重建）
                if (p) p.container.visible = false;
                continue;
            }
            if (!p) {
                // ---- 幂等首建（_qchapterBuild 后第一次 sync 到这扇门时）----
                // 底座两层：wrap 挂压扁 scale（静态），Sprite 只负责 rotation——「先转后压」。
                // 不能把 scale.y 和 rotation 放同一个 Sprite：PIXI 变换顺序是先缩放后旋转，压扁的椭圆会在屏幕平面里翻滚（= 悬空硬币），不是贴地自旋
                const baseWrap = new PIXI.Container();
                const base = new PIXI.Sprite(PIXI.Texture.EMPTY);
                base.anchor.set(0.5, 0.5);            // 底座中心 = 世界 (wx, 0) 投影点（硬契约：map.test.js 让位几何按 [B−11, B−1] 断言）
                base.visible = false;                  // 纹理到了再显示（EMPTY 上显示会是白块）
                baseWrap.addChild(base);
                const door = new PIXI.Sprite(PIXI.Texture.EMPTY);
                door.anchor.set(0.5, 1);               // 底边中点 = 「立在光圈里」的落点（原 DOM 版 transform-origin 脚底的 PIXI 对应）
                door.visible = false;                  // 光门图 404 / 没到 → 永久隐藏，只剩底座光圈（原 onerror 兜底语义）
                const label = new PIXI.Text('', new PIXI.TextStyle({
                    fontFamily: PORTAL_TAG_FONT, fontSize: 15, fontWeight: '700', fill: 0xEAF4FF,
                    stroke: { color: 0x1E5FA8, width: 4, join: 'round' }, letterSpacing: 0
                }));
                label.anchor.set(0.5, 1);
                label.resolution = Math.min(2, (window.devicePixelRatio || 1));
                // 上升光点 ×2（错拍）：双层圆 Graphics（内实白 + 外圈蓝晕，替代原 CSS box-shadow 光晕）
                const motes = [0, 1].map(() => {
                    const g = new PIXI.Graphics();
                    g.visible = false;
                    return g;
                });
                const container = new PIXI.Container();
                container.addChild(baseWrap);
                for (const m of motes) container.addChild(m);
                container.addChild(door);
                container.addChild(label);
                layer.addChild(container);
                p = portalFx[which] = { container, baseWrap, base, door, label, motes, moteDx: null, phase: Math.random() * 24, locked: null, labelSig: null };
            }
            // ---- 几何：只在首建时算（pxPerUnit 固定；mapLayer 本地坐标不随相机 / 窗口缩放变）----
            if (p.box === undefined) {
                const ppu = this.mapScene.pxPerUnitX;
                const at = typeof this._qmapWorldToLocalPx === 'function' ? this._qmapWorldToLocalPx(wx, 0) : null;
                if (!at || !ppu) { p.container.visible = false; continue; }
                const dpx = PORTAL_DIAMETER * ppu;                 // 底座像素直径（1280×800 下 ≈ 170px）
                const doorH = PORTAL_HEIGHT * ppu;                 // 光门像素高（≈ 320px）
                const baseR = dpx / 2;
                // 注意：这里**不**设 sprite 的 width/height——建门时贴图还是 EMPTY 占位（尺寸 0×0），
                // 对空纹理设像素尺寸会折算出天文数字 scale；正确时机在下面「贴图到达」分支里设（换纹理 PIXI 保留 scale，必须重设）。
                // 呼吸动画也乘在 doorS 基准上——直接 scale.set(1±…) 会把门体撑回 546×900 原始像素（巨门盖底座挡人物）。
                p.base.position.set(0, 0);
                p.baseWrap.position.set(at.x, at.y);
                p.baseWrap.scale.y = 0.62;                         // 压扁挂 wrap（静态），Sprite 只转 = 先转后压 = 贴地自旋（CSS 时代语义）
                // 门底边压到光圈前半段（中心下方 16% 直径）：门底光池和法阵前弧叠在一起，连成一体。
                //（原 baseY − baseR×0.62×0.35 停在中心上方，和前弧之间隔着大半圈地面，用户看着「门和底座间隔太大」）
                const doorY = at.y + dpx * 0.16;
                p.door.position.set(at.x, doorY);
                p.label.position.set(at.x, doorY - doorH - 8);     // 名牌贴门顶上方 8px（随门底同步）
                // 点击判定盒：底座圆盘 ∪ 门体矩形（含名牌），几何算、不依赖纹理到没到
                p.box = { cx: at.x, cy: at.y, r: baseR + 8, halfW: dpx * 0.75, top: at.y - doorH - 24, bottom: at.y + dpx * 0.31 };
                // 深度：zIndex = 底座中心 y（mapLayer 本地）——人物 y 每帧更新会触发排序，门 y 不变，设一次就够。
                // 玩家 z > 0（画面更近的下半带）→ y > cy → 画在门前面；z < 0 → 门挡玩家。正确遮挡语义。
                p.container.zIndex = at.y - 1;   // 比底座中心 y 小 1：人物 z ≥ 0（中线 + 近半带）都画在门前面，只有走到门后面（远半带）才被门挡——正确透视遮挡
                p.doorH = doorH;
                p.dpx = dpx;
                p.moteDx = [baseR * 0.18, baseR * 0.12];           // 光点横向偏移（原 CSS ±0.18/0.12 半底座半径）
                p._moteSide = Math.random() < 0.5 ? 1 : -1;        // 两颗都往同一侧偏（原 CSS 一左一右的简化，避免穿门心）
            }
            // ---- 每帧：显隐 + 纹理替换 + 锁定态 + 动画 ----
            p.container.visible = true;
            // 纹理到达才显示 + **重设像素尺寸**：建门时是 EMPTY 占位纹理，width/height 折算的 scale 是按占位尺寸算的，
            // 换纹理 PIXI 保留 scale 不重算——不重设尺寸的话门体 / 底座会按新贴图原始像素（546×900 / 899×900）渲染 = 巨门盖底座挡人物
            const baseTex = QFacing.peekTex(PORTAL_BASE_ART);
            if (baseTex && p.base.texture !== baseTex) {
                p.base.texture = baseTex; p.base.visible = true;
                p.base.width = p.dpx; p.base.height = p.dpx;       // 底座按正方形设尺寸——压扁在 wrap.scale.y（0.62），不压在贴图上
            } else if (!baseTex && typeof QFacing.loadTex === 'function') QFacing.loadTex(PORTAL_BASE_ART);
            const doorTex = QFacing.peekTex(PORTAL_ART);
            if (doorTex && p.door.texture !== doorTex) {
                p.door.texture = doorTex; p.door.visible = true;
                p.door.height = p.doorH; p.door.width = p.doorH * PORTAL_DOOR_RATIO;
                p.doorS = { x: p.door.scale.x, y: p.door.scale.y };   // 呼吸动画的基准 scale 跟着刷新
            } else if (!doorTex && typeof QFacing.loadTex === 'function') QFacing.loadTex(PORTAL_ART);  // 没到就补一发（下次 sync peekTex 就有）
            const locked = !portal.enabled;
            if (p.locked !== locked) {
                p.locked = locked;
                p.base.tint = locked ? 0x8A8A8A : 0xFFFFFF;
                p.door.tint = locked ? 0x8A8A8A : 0xFFFFFF;
                p.label.tint = locked ? 0x9A9A9A : 0xFFFFFF;
            }
            p.door.alpha = locked ? 0.65 : 1;
            p.base.alpha = locked ? 0.65 : 1;
            // 名牌：目的地 + 锁定后缀（canvas 上没有 title 了，锁定原因写在名牌上）；只在变化时写
            const tag = portalCaption(portal.label) + (locked ? ' · 未解锁' : '');
            if (p.labelSig !== tag) { p.labelSig = tag; p.label.text = tag; }
            // ---- 动画相位：Date.now() 差分出 dt（_qchapterTick 不带参数，测试沙箱也没有 performance）；锁定时相位冻结（lastT 照常推进，解锁不突跳）----
            const now = Date.now();
            let dt = (now - portalLastNow) / 1000;
            if (!(dt >= 0) || dt > 0.5) dt = 1 / 60;               // 首帧 / 后台标签页回来跳变 → 钳成单帧
            portalLastNow = now;
            if (!locked) p.phase += dt;
            const t = p.phase;
                        p.base.rotation = t * (Math.PI * 2 / 24);              // 底座 24s 自转——wrap 已压扁（scale.y 0.62），先转后压 = 贴地自旋，不是悬空翻滚
            const br = Math.sin(t * (Math.PI * 2 / 3.6));          // 门体 3.6s 呼吸：脚底锚点缩放（横向胀 4.5% 纵向收 3.5%），乘在 doorS 基准上
            if (p.doorS) p.door.scale.set(p.doorS.x * (1 + 0.045 * br), p.doorS.y * (1 - 0.035 * br));   // doorS 只在贴图到达后建立；未到时跳过防 NaN
            if (!locked) p.door.alpha = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(t * (Math.PI * 2 / 2.8)));   // 光晕脉动 → alpha 呼吸（PIXI 无 drop-shadow，不引 Filter）
            // 上升光点：底座中心 → 门顶，alpha 0→1→0、缩 0.35→1→0.35，错拍（周期 3.2s / 4.3s）
            for (let i = 0; i < p.motes.length; i++) {
                const g = p.motes[i];
                if (locked) { g.visible = false; continue; }
                const period = i === 0 ? 3.2 : 4.3;
                const k = ((t / period) + i * 0.5) % 1;            // 相位错开半周期
                const fade = Math.sin(k * Math.PI);                // 0→1→0
                const r = Math.max(2, p.doorH * 0.011 * (0.35 + 0.65 * fade));
                g.clear();
                g.circle(0, 0, r).fill({ color: 0xFFFFFF, alpha: 0.95 * fade });
                g.circle(0, 0, r * 1.7).fill({ color: 0x82C3FF, alpha: 0.35 * fade });
                g.visible = fade > 0.02;
                g.position.set(p.baseWrap.x + (i === 0 ? -1 : 1) * p.moteDx[i] * p._moteSide, p.baseWrap.y - p.doorH * k);
                g.alpha = 1;
            }
        }
    };

    // 点击判定（qmap.js::_qmapBindInput pointerdown 调）：client 坐标 → canvas px → mapLayer 本地 → 判定盒。
    // 命中返回 'start' / 'end'（qmap.js 接着调 useMapPortal → 弹世界地图面板，并吃掉点击不行走）。
    // 2026-12-23 起点门不再直接传送：面板接管（和宗门光门一致），面板按 isSectMap 自带 fromSect。
    P._qchapterPickPortal = function (clientX, clientY) {
        const layer = this.mapScene && this.mapScene.layer;
        const canvas = el('map-canvas');
        if (!layer || !canvas || !portalFx) return null;
        const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
        if (!rect || !rect.width) return null;
        // canvas 可能被 CSS 缩放：client → canvas 渲染 px（resolution 1，canvas.width = screen.width）→ 层本地（_qmapPickEnemy 同款换算）
        const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
        const lx = ((clientX - rect.left) * sx - layer.position.x) / layer.scale.x;
        const ly = ((clientY - rect.top) * sy - layer.position.y) / layer.scale.y;
        for (const which of ['end', 'start']) {
            const p = portalFx[which];
            if (!p || !p.container.visible || !p.box) continue;
            const b = p.box;
            const inBox = Math.abs(lx - b.cx) <= b.halfW && ly >= b.top && ly <= b.bottom;
            const inDisc = (lx - b.cx) * (lx - b.cx) + (ly - b.cy) * (ly - b.cy) <= b.r * b.r;
            if (inBox || inDisc) return which;
        }
        return null;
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
