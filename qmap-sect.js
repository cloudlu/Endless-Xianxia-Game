// qmap-sect.js — 2D Q 版地图渲染层·宗门交互物（DOM 悬浮层 + 场景层传送门）
// 由 qmap.js（1314 行单体，2026-12-29 TODO L107）拆分而来；行为零变化。
// 分工：本文件 = 宗门建筑标 DOM 悬浮层（build/sync）+ 世界坐标换算 + 宗门右边界传送门（PIXI 物件）。
//       共享状态读 window.QM（qmap-core.js 建）；clearSectGateFx 挂 QM 供 core 的 dispose / buildScene 调。
// 依赖：qmap-core.js 必须先加载（QM 命名空间 + SEAM 常量）。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined' || !window.QM) return;

    const P = EndlessCultivationGame.prototype;
    const QM = window.QM;
    const QFacing = window.QFacing;

    // ==================== 世界坐标换算（宗门层 / qchapter 共用） ====================

    /** 世界 x（逻辑单位）→ #sect-feature-layer 内的像素坐标。layer 和 canvas 同一原点（都 absolute inset-0 在 game-area-container 里）。
     *  SECT_NODE_Z = 0：脚踩可行走带正中（y 0.77 = 广场法阵）。2026-12-19 试过踩上沿之上（走不到后面）——建筑 200px 高会压到
     *  背景主殿、玩家上沿离建筑脚只剩 11px 等于没解决；改用「挡住玩家时半透明」（_qmapSyncSectLayer），广场照常能走 */
    const SECT_NODE_Z = 0;

    /** 世界坐标（逻辑单位）→ #sect-feature-layer 内的像素坐标（已含 canvas client 缩放）。layer 和 canvas 同一原点
     *  （都 absolute inset-0 在 game-area-container 里）。z 省略 = SECT_NODE_Z（建筑脚） */
    function sectWorldToLayer(x, z = SECT_NODE_Z) {
        const m = QM.state.mapper;
        const mapLayer = QM.getLayer();
        const pixiApp = QM.getApp();
        if (!m || !mapLayer) return null;
        // canvas 可能被 CSS 缩放（client 尺寸 ≠ 渲染尺寸）：层 → canvas 像素 → client；没布局时（0）按 1:1
        const canvasRect = pixiApp.canvas.getBoundingClientRect ? pixiApp.canvas.getBoundingClientRect() : { width: 0, height: 0 };
        const kx = (canvasRect.width || pixiApp.screen.width) / pixiApp.screen.width;
        const ky = (canvasRect.height || pixiApp.screen.height) / pixiApp.screen.height;
        // 标从脚底往上长（transform-origin 50% 100%）
        const px = m.toPx(x, z);
        return {
            x: (px.x * mapLayer.scale.x + mapLayer.position.x) * kx,
            y: (px.y * mapLayer.scale.y + mapLayer.position.y) * ky,
            ky,
        };
    }
    // 同一换算暴露给其它表现层（qchapter.js 章节出口标）：世界 x/z → 屏幕像素；没有场景 → null
    P._qmapWorldToLayer = function (x, z) { return QM.hasMapScene(this) ? sectWorldToLayer(x, z) : null; };

    // 世界坐标（逻辑单位）→ mapLayer 本地像素坐标（不含相机变换；相机 / 缩放由 mapLayer 变换统一携带）。
    // 给 PIXI 场景内物件定位用（qchapter.js 传送门）：和 _qmapWorldToLayer（client 屏幕坐标，DOM 层用）互为版本差；没有场景 → null
    P._qmapWorldToLocalPx = function (x, z) {
        return (QM.hasMapScene(this) && QM.state.mapper) ? QM.state.mapper.toPx(x, z) : null;
    };

    // 卷轴总宽（卷轴像素）：章节色调叠层要盖满整张图
    P._qmapScrollWidth = function () { return (QM.hasMapScene(this) && QM.state.mapper) ? QM.state.mapper.totalW : 0; };

    // ==================== 宗门交互物（DOM 悬浮层） ====================
    // 宗门无怪，把 dock 面板 / 传送阵 / 掌门"摆"在地上：每个 feature 一个 <button class="q-sect-node">，
    // 样式全在 index.html 的 .q-*；这里只建 DOM + 每帧把逻辑 x 换算成层内坐标 + 走近高亮。
    // 用 DOM 而不是 Pixi：图标 / 字体 / hover 全部复用现有 CSS，点击不进 _qmapPickEnemy 的拾取逻辑。

    P._qmapBuildSectLayer = function () {
        const layer = document.getElementById('sect-feature-layer');
        if (!layer) return;
        const isSect = typeof this.isSectMap === 'function' && this.isSectMap();
        const features = (this.metadata && this.metadata.sect && this.metadata.sect.features) || [];
        if (!isSect || !features.length) {
            layer.classList.add('hidden');
            layer.innerHTML = '';
            return;
        }
        layer.innerHTML = '';
        // 顶部说明纸贴（纯提示，不挡点击）
        const banner = document.createElement('div');
        banner.className = 'q-sect-banner';
        banner.textContent = '青云宗 · 点击建筑打开面板，右侧传送门可前往已解锁的野外地图';
        layer.appendChild(banner);
        for (const f of features) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `q-sect-node q-sect-node-${f.kind}${f.image ? ' q-sect-node-has-img' : ''}`;
            btn.dataset.feature = f.id;
            btn.setAttribute('aria-label', f.label);
            // 有图用图（建筑图自带立体感，CSS 去圆钮底色）；资源表没 image / 图 404 → 回退这个 feature 的 FA 字形
            // （回退 HTML 放 data-fa，onerror 里不用写引号）
            btn.innerHTML = `<span class="q-sect-node-icon">${
                f.image ? `<img class="q-sect-node-img" src="${f.image}" alt="" data-fa="<i class='fa ${f.icon}'></i>" onerror="var n=this.closest('.q-sect-node');this.outerHTML=this.dataset.fa;n.classList.remove('q-sect-node-has-img')">`
                        : `<i class="fa ${f.icon}"></i>`
            }</span><span class="q-sect-node-label">${f.label}</span>`;
            btn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                this._interactSectFeature(f.id);
            });
            layer.appendChild(btn);
        }
        layer.classList.remove('hidden');
    };

    // 每帧：悬浮标跟地图滚动；走近（|dx| ≤ nearR）高亮。nearR 按 metadata.sect.nearRange（< 间距一半，
    // 保证任何时刻最多亮一个；别用身高——Q 版角色 ~20 单位高，0.9 身高会同时亮三个）
    P._qmapSyncSectLayer = function () {
        const layer = document.getElementById('sect-feature-layer');
        const mapLayer = QM.getLayer();
        if (!layer || layer.classList.contains('hidden') || !QM.state.mapper || !mapLayer) return;
        const px = this.mapScene && this.mapScene.player ? this.mapScene.player.position.x : 0;
        const nearR = (this.metadata.sect && this.metadata.sect.nearRange) || 5;
        // 建筑标高度跟角色走：角色在可行走带上的屏幕高 = segH × heroH.near × camScale（1280×800 下 ≈ 190px），
        // 建筑取 1.1 倍（Q 版角色大头短腿，建筑图内容居中占 75%，1.1 倍刚好"比人高一点"；1.4 倍实测占屏 38% 太压），
        // 写进 CSS 变量 --sect-node-h。之前 CSS 写死 56px——那是 FA 圆钮图标的尺寸，换成建筑图后只有角色 1/3 高，
        // 玩家 report「宗门图片太小、和人物 size 不匹配」。
        // 只在值变了才写 style（camScale 随窗口变，每帧都写会触发布局）
        const heroPx = QM.state.mapper.segH * QM.state.art.heroH.near * mapLayer.scale.y;
        const nodeH = Math.round(heroPx * 1.1);
        if (layer._nodeH !== nodeH) { layer._nodeH = nodeH; layer.style.setProperty('--sect-node-h', nodeH + 'px'); }
        // 挡住玩家判定（2026-12-19 玩家 report「人在宗门走动会被建筑遮住」）：悬浮层在 canvas 之上，玩家是 canvas 里的
        // sprite，走到建筑正后方就会被整个盖掉。建筑 200px + 玩家 181px 比 438px 的可行走带还高，「建筑在后缘、人在前面」
        // 排不开（试过把建筑脚抬到带子上沿之上——压到背景主殿、玩家上沿离建筑脚只剩 11px 等于没解决）。改成标准做法：
        // 玩家 x 上和这个建筑重叠、且屏幕上和建筑按钮盒有重叠 → 该建筑半透明（.q-sect-node-behind），走近高亮照旧叠加
        const pl = this.mapScene && this.mapScene.player ? this.mapScene.player.position : null;
        const pHero = pl ? sectWorldToLayer(pl.x, pl.z) : null;                // 玩家脚在层里的 y
        const halfW = (nodeH / 2) * (pHero ? pHero.ky : 1);                    // 建筑 1:1 → 半宽 = 半高（client 像素）
        for (const btn of layer.querySelectorAll('.q-sect-node')) {
            const f = this.metadata.sect.features.find(x => x.id === btn.dataset.feature);
            if (!f) continue;
            const p = sectWorldToLayer(f.x);
            if (!p) continue;
            btn.style.left = p.x + 'px';
            btn.style.top = p.y + 'px';
            const dxPx = Math.abs(p.x - (pHero ? pHero.x : p.x));
            btn.classList.toggle('q-sect-node-near', Math.abs(f.x - px) <= nearR);
            // 判定：x 上和建筑盒重叠（建筑 1:1 → 半宽 = 半高）+ 玩家头顶在建筑脚线之上（= 建筑盖得到玩家的头）。
            // 不用「玩家 z < 0」：玩家 181 比建筑 200 矮，站建筑前面一点头也在建筑脚线之上，一样会被盖
            let behind = false;
            if (pl && pHero) {
                const k = pHero.ky;
                behind = dxPx < halfW + heroPx * 0.15 * k && (pHero.y - heroPx * k) < p.y + 10 * k;
            }
            btn.classList.toggle('q-sect-node-behind', behind);
            // 建筑感叹号（2026-12-26 玩家 report「主线藏在任务栏很容易忘」）：任务建筑有事 → 挂金色「!」角标。
            // 判定与回宗门按钮红点（_updateSectBadge）同源：主线=有未完成任务、每日=做完可领。
            // 只在状态变化时 toggle（classList.toggle 本身幂等，这里每帧调开销可忽略；用 hasMain/hasDaily 签名防抖也无必要）
            if (f.action === 'mainQuest') {
                const has = typeof this.mainQuestSystem?.hasUnfinishedQuest === 'function'
                    && this.mainQuestSystem.hasUnfinishedQuest();
                btn.classList.toggle('q-sect-node-alert', has);
            } else if (f.action === 'dailyQuest') {
                const has = typeof this.dailyQuestSystem?.hasClaimableQuest === 'function'
                    && this.dailyQuestSystem.hasClaimableQuest();
                btn.classList.toggle('q-sect-node-alert', has);
            } else if (f.action === 'skills') {
                // 修炼室（2026-12-27 bug fix）：有已学功法可升级 → 挂「!」角标，提醒进面板升级。
                // 判定源 game.hasUpgradableSkill()（canUpgradeSkill 同套判据遍历全部已学树）。
                const has = typeof this.hasUpgradableSkill === 'function' && this.hasUpgradableSkill();
                btn.classList.toggle('q-sect-node-alert', has);
            }
        }
    };

    // ==================== 宗门传送门（2026-12-22）====================
    // 宗门右边界立一扇统一的蓝色光门（点它 = 打开世界地图面板）。旧 DOM 节点（.q-sect-node-teleporter）退役：
    // DOM 节点画在 canvas 之上，样式 / 尺寸和野外场景层门不统一。结构和动画与 qchapter.js 野外门同款
    // （底座 wrap 压扁 + Sprite 自转 / 门体 / 名牌「世界地图」/ 上升光点），点击判定挂 _qmapBindInput pointerdown。
    let sectGateFx = null;      // 门物件引用；mapLayer 重建 / 销毁时经 clearSectGateFx() 置 null
    let sectGateLastNow = 0;
    const SECT_GATE_ART = 'Images/qstyle/portal-gate-cut.webp';        // 门体贴图（和野外门同一张）
    const SECT_GATE_BASE_ART = 'Images/qstyle/portal-array-cut.webp';  // 底座光圈（和野外门同一张）
    const SECT_GATE_DIAMETER = 10;                                     // 底座直径（逻辑单位）= 野外 PORTAL_DIAMETER
    const SECT_GATE_HEIGHT = 19;                                       // 门体高（逻辑单位）= 野外 PORTAL_HEIGHT

    // 门物件挂在 mapLayer 里：mapLayer.destroy（引擎壳 dispose / buildScene 重建）连门一起销毁，
    // 模块级 sectGateFx 必须同步置 null——否则每帧 sync 拿陈旧引用对已销毁 sprite 设 texture / scale，
    // 真机 PIXI 直接 TypeError（2026-12-25 玩家 report「退出秘境回宗门 Cannot read properties of null」）。
    // 与 qchapter.js::_qchapterBuild 开头 portalFx = null 是同一课（野外门当年就修过，宗门门漏了）。
    // 拆分注：原来靠「typeof clearSectGateFx === 'function'」的先声明后引用碰巧成立（函数声明提升）；
    // 拆分后 core 的 dispose / buildScene 在本文件加载前执行不了（顺序契约保证 core 先行），改挂 QM 显式共享。
    function clearSectGateFx() { sectGateFx = null; }
    QM.clearSectGateFx = clearSectGateFx;

    // 每帧（animateMapScene 宗门分支调）：幂等建门 + 动画驱动 + 显隐。几何建门时算一次。
    P._qmapSectGateSync = function () {
        const layer = this.mapScene && this.mapScene.layer;
        if (!layer) { sectGateFx = null; return; }
        const isSect = typeof this.isSectMap === 'function' && this.isSectMap();
        if (!isSect) {
            if (sectGateFx) sectGateFx.container.visible = false;
            return;
        }
        // 陈旧引用兜底：门不在当前 layer 里（被外部 destroy / 换 layer）→ 引用已失效，清掉走下方重建。
        // 真 PIXI 下对已销毁对象设属性会 TypeError，这里按「父子关系断了 = 销毁」判定。
        if (sectGateFx && sectGateFx.container.parent !== layer) sectGateFx = null;
        if (!sectGateFx) {
            const B = this._mapBoundary(this.mapScene.PLAYER_BOUNDARY);
            const ppu = this.mapScene.pxPerUnitX;
            if (!ppu) return;
            const wx = B - 6;   // 和野外门同一套 x 几何（EXIT_SIGN_X = 6）
            const at = QM.state.mapper.toPx(wx, 0);
            const dpx = SECT_GATE_DIAMETER * ppu;
            const doorH = SECT_GATE_HEIGHT * ppu;
            const baseR = dpx / 2;
            const base = new PIXI.Sprite(PIXI.Texture.EMPTY);
            base.anchor.set(0.5, 0.5);
            base.visible = false;
            const baseWrap = new PIXI.Container();
            baseWrap.addChild(base);
            baseWrap.position.set(at.x, at.y);
            baseWrap.scale.y = 0.62;   // 先转后压 = 贴地自旋（qchapter.js 同款两层结构）
            const door = new PIXI.Sprite(PIXI.Texture.EMPTY);
            door.anchor.set(0.5, 1);
            door.visible = false;
            door.position.set(at.x, at.y + dpx * 0.16);   // 门底边压到光圈前弧（qchapter.js 同款「连接紧密」参数）
            const label = new PIXI.Text('世界地图', new PIXI.TextStyle({
                fontFamily: QM.NAME_FONT, fontSize: 15, fontWeight: '700',
                fill: 0xEAF4FF, stroke: { color: 0x1E5FA8, width: 4, join: 'round' }, letterSpacing: 0
            }));
            label.anchor.set(0.5, 1);
            label.resolution = Math.min(2, (window.devicePixelRatio || 1));
            label.position.set(at.x, at.y + dpx * 0.16 - doorH - 8);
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
            container.zIndex = at.y - 1;
            layer.addChild(container);
            sectGateFx = { container, baseWrap, base, door, label, motes, doorH, dpx, phase: 0,
                box: { cx: at.x, cy: at.y, r: baseR + 8, halfW: dpx * 0.75, top: at.y - doorH - 24, bottom: at.y + dpx * 0.31 } };
        }
        // ---- 每帧：纹理到达 + 尺寸设定（EMPTY 占位上设尺寸会折算出天文数字 scale，必须等真纹理）----
        const baseTex = QFacing.peekTex(SECT_GATE_BASE_ART);
        if (baseTex && sectGateFx.base.texture !== baseTex) {
            sectGateFx.base.texture = baseTex; sectGateFx.base.visible = true;
            sectGateFx.base.width = sectGateFx.dpx; sectGateFx.base.height = sectGateFx.dpx;
        } else if (!baseTex) QFacing.loadTex(SECT_GATE_BASE_ART);
        const doorTex = QFacing.peekTex(SECT_GATE_ART);
        if (doorTex && sectGateFx.door.texture !== doorTex) {
            sectGateFx.door.texture = doorTex; sectGateFx.door.visible = true;
            sectGateFx.door.height = sectGateFx.doorH;
            sectGateFx.door.width = sectGateFx.doorH * 546 / 900;
            sectGateFx.doorS = { x: sectGateFx.door.scale.x, y: sectGateFx.door.scale.y };
        } else if (!doorTex) QFacing.loadTex(SECT_GATE_ART);
        // ---- 动画（Date.now 差分 dt；宗门门永远解锁，相位照常推进）----
        const now = Date.now();
        let dt = (now - sectGateLastNow) / 1000;
        if (!(dt >= 0) || dt > 0.5) dt = 1 / 60;
        sectGateLastNow = now;
        const t = (sectGateFx.phase = (sectGateFx.phase || 0) + dt);
        sectGateFx.base.rotation = t * (Math.PI * 2 / 24);
        const br = Math.sin(t * (Math.PI * 2 / 3.6));
        if (sectGateFx.doorS) sectGateFx.door.scale.set(sectGateFx.doorS.x * (1 + 0.045 * br), sectGateFx.doorS.y * (1 - 0.035 * br));
        if (sectGateFx.doorS) sectGateFx.door.alpha = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(t * (Math.PI * 2 / 2.8)));
        // 上升光点 ×2（错拍）
        for (let i = 0; i < sectGateFx.motes.length; i++) {
            const g = sectGateFx.motes[i];
            const period = i === 0 ? 3.2 : 4.3;
            const k = ((t / period) + i * 0.5) % 1;
            const fade = Math.sin(k * Math.PI);
            const r = Math.max(2, sectGateFx.doorH * 0.011 * (0.35 + 0.65 * fade));
            g.clear();
            g.circle(0, 0, r).fill({ color: 0xFFFFFF, alpha: 0.95 * fade });
            g.circle(0, 0, r * 1.7).fill({ color: 0x82C3FF, alpha: 0.35 * fade });
            g.visible = fade > 0.02;
            g.position.set(sectGateFx.baseWrap.x + (i === 0 ? -1 : 1) * (sectGateFx.dpx * 0.09) * (i === 0 ? -1 : 1), sectGateFx.baseWrap.y - sectGateFx.doorH * k);
            g.alpha = 1;
        }
    };

    // 点击判定（_qmapBindInput pointerdown 宗门分支调）：client → canvas px → mapLayer local → 底座圆盘 ∪ 门体矩形
    P._qmapSectGatePick = function (clientX, clientY) {
        const layer = this.mapScene && this.mapScene.layer;
        const canvas = document.getElementById('map-canvas');
        if (!layer || !canvas || !sectGateFx || !sectGateFx.container.visible || !sectGateFx.box) return false;
        const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
        if (!rect || !rect.width) return false;
        const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
        const lx = ((clientX - rect.left) * sx - layer.position.x) / layer.scale.x;
        const ly = ((clientY - rect.top) * sy - layer.position.y) / layer.scale.y;
        const b = sectGateFx.box;
        const inBox = Math.abs(lx - b.cx) <= b.halfW && ly >= b.top && ly <= b.bottom;
        const inDisc = (lx - b.cx) * (lx - b.cx) + (ly - b.cy) * (ly - b.cy) <= b.r * b.r;
        return !!(inBox || inDisc);
    };

})();
