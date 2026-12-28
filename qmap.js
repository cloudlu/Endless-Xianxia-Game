// qmap.js — 2D Q 版地图渲染层（PixiJS）
// 替换原 Babylon 地图渲染方法；逻辑层零改动。
//
// 设计要点：
//   1. 保持 this.mapScene 的字段形状：player.position.{x,y,z}（带 clone/add/copyFrom）、engine.dispose 等
//   2. 坐标系沿用 3D 语义：x 横向、z 纵深、y 高度；渲染层把 (x, z) 映射到卷轴像素
//   3. Pixi Application 是页面级单例；initMapScene 只重建 mapLayer
//   4. 10 张地图的 Q 版资源登记在 qart.js::MAP_ART；未登记的地图用 MAP_ART_FALLBACK 兜底 + console.warn
//   5. 战斗场景由 battle2d*.js（同样是 PixiJS）负责；资源表 / 立绘 URL 来自 qart.js，朝向 / 纹理缓存 / Vec3 来自 qfacing.js，
//      血条壳来自 qbar.js —— 本文件只负责地图渲染，不再向 battle2d 暴露任何 window.__qmap* 全局
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined') return;

    const P = EndlessCultivationGame.prototype;

    // 资源表 / 立绘 URL 在 qart.js，朝向 / 纹理缓存 / Vec3 在 qfacing.js（与 battle2d*.js 共用同一份真相源）
    const QArt = window.QArt, QFacing = window.QFacing;
    if (!QArt || !QFacing) { console.error('[qmap] qart.js / qfacing.js 未加载（应排在 qmap.js 之前）'); return; }
    const { MAP_ART, MAP_ART_FALLBACK, HERO_ART, ENEMY_ART } = QArt;
    const { artScaleX, loadTex, Vec3 } = QFacing;

    // ==================== PixiJS 单例 ====================

    let pixiApp = null;
    let pixiReady = null;
    let mapLayer = null;

    function ensurePixi() {
        if (pixiReady) return pixiReady;
        pixiReady = new Promise((resolve, reject) => {
            const canvas = document.getElementById('map-canvas');
            if (!canvas) { reject(new Error('#map-canvas 不存在')); return; }
            pixiApp = new PIXI.Application();
            pixiApp.init({ canvas, resizeTo: canvas.parentElement || window, background: '#0b1a14', antialias: true })
                .then(() => resolve(pixiApp)).catch(reject);
        });
        // 失败不缓存 rejected promise（2026-12-24 黑屏修复的一部分）：一次 init 失败（WebGL 上下文丢失等）
        // 若永久缓存，之后每次 initMapScene 的 Promise.all 都直接 reject → 场景永远建不出来。
        // 清掉让下次调用重试。
        pixiReady.catch(() => { pixiReady = null; });
        return pixiReady;
    }

    // ==================== 接缝处理 ====================

    // 相邻段重叠像素；makeMapper / buildScene 按它算总宽和段间距。
    // 交叉淡化在资产侧做进纹理的 alpha（scripts/art/seam_fix.py：去边缘暗角 + 段间亮度对齐 + 接缝侧 alpha 渐变），
    // 运行时直接叠：重叠区 α = (1−t) + t = 1，无黑缝、无暗带。
    // 不能用 sprite.mask：PixiJS 8 的 mask 走 stencil（只看 alpha>0，不做渐变），v7「Sprite 当 mask 有软边」在 v8 不成立
    // （2026-12-20 实测：mask 纹理 alpha 0→255 正确，渲染出来仍是硬切——所以当年的交叉淡化从来没生效，才靠雾带盖接缝）
    const SEAM_OVERLAP = 240;

    // ==================== 坐标映射 ====================

    function makeMapper(boundary, segW, segH, segCount, art) {
        // 段间重叠 SEAM_OVERLAP，所以总宽比 segW*segCount 少 (segCount-1)*SEAM_OVERLAP
        const totalW = segW * segCount - SEAM_OVERLAP * (segCount - 1);
        const pxPerUnit = totalW / (boundary * 2);
        const walkMin = segH * art.walk.yMin, walkMax = segH * art.walk.yMax;
        return {
            totalW, segW, segH, pxPerUnit, boundary, walkMin, walkMax,
            toPx(x, z) {
                return { x: (x + boundary) * pxPerUnit, y: walkMin + (z + boundary) / (boundary * 2) * (walkMax - walkMin) };
            },
            heroHeight(z) {
                const t = (z + boundary) / (boundary * 2);
                return segH * (art.heroH.far + (art.heroH.near - art.heroH.far) * t);
            }
        };
    }

    // ==================== 兼容壳 ====================
    // Vec3 在 qart.js（与 battle2d 共用）；血条壳在 qbar.js::makeShell（地图条不要残影，frame 用地图配色）

    // 精英光环：脚底一圈金色光晕（正圆，由 scale.y 压扁成透视椭圆；animateMapScene 里做 alpha 脉动）
    function makeEliteAura() {
        const g = new PIXI.Graphics();
        g.circle(0, 0, 100).fill({ color: 0xffb300, alpha: 0.26 });
        g.circle(0, 0, 100).fill({ color: 0xffe082, alpha: 0.16 });
        g.circle(0, 0, 78).stroke({ width: 7, color: 0x5d4037, alpha: 0.85 });   // 深色垫底
        g.circle(0, 0, 78).stroke({ width: 4, color: 0xffe082, alpha: 1 });
        g.circle(0, 0, 60).stroke({ width: 2, color: 0xffb300, alpha: 0.9 });
        g._kind = 'aura';
        g._baseScaleY = 0.3;
        return g;
    }

    // 头顶名字牌：「名字 Lv.N」白字 + 墨描边（Q 版贴纸字），颜色按 BOSS 金 / 精英黄 / 普通白。
    // §11 感知层（2026-12-23）：等级压制档位换色——warning 黄 / danger 红+⚠ / skull 红+☠（WoW 骷髅头语言）。
    // tier 由调用方算好挂在 info._threatTier（qmap 不持有 game 引用，玩家等级由 map.js 刷新时写入 info）。
    // 文字用页面 @font-face 的资源圆体（index.html 已 preload；Pixi Text 走 canvas 2D，字体已加载即可直接用）
    const NAME_FONT = '"Resource Han Rounded CN", "Microsoft YaHei", sans-serif';
    function makeNameTag(info) {
        const baseColor = info.isBoss ? 0xffd54f : info.isElite ? 0xfff59d : 0xffffff;
        const style = (window.EnemyThreatTiers && info._threatTier)
            ? window.EnemyThreatTiers.nameplateStyle(info._threatTier)
            : { color: null, badge: '' };
        const color = style.color ?? baseColor;
        const t = new PIXI.Text(`${info.name || '???'} Lv.${info.level ?? '?'}${style.badge}`, new PIXI.TextStyle({
            fontFamily: NAME_FONT, fontSize: 15, fontWeight: '700', fill: color,
            stroke: { color: 0x3e2723, width: 4, join: 'round' }, letterSpacing: 0
        }));
        t.anchor.set(0.5, 1);
        t.resolution = Math.min(2, (window.devicePixelRatio || 1));
        t._kind = 'nameTag';
        return t;
    }

    // 选中 / 关注目标的脚下指示环（金色双环，和精英光环区分：精英光环是常驻光晕，这个是细线环 + 脉动）
    function makeFocusRing() {
        const g = new PIXI.Graphics();
        g._kind = 'focusRing';
        g._baseScaleY = 0.3;
        g.visible = false;
        return g;
    }
    function drawFocusRing(g, r, phase) {
        const k = 1 + Math.sin(phase * 4) * 0.05;   // 半径脉动 ±5%
        g.clear();
        g.circle(0, 0, r * k).stroke({ width: 7, color: 0x3e2723, alpha: 0.9 });   // 深色垫底（浅色雪地上金色才看得清）
        g.circle(0, 0, r * k).stroke({ width: 4, color: 0xffd54f, alpha: 1 });
        g.circle(0, 0, r * 0.72 * k).stroke({ width: 2, color: 0xffd54f, alpha: 0.7 });
    }

    // BOSS 法阵：双层旋转环 + 符文刻度 + 外圈紫金光晕（animateMapScene 里旋转 + 脉动）
    // 画成正圆、由 root.scale.y 压扁成透视椭圆——这样环的 rotation 旋转不会变形
    // 雪地/沙地等浅色背景上金色对比弱，所以每条亮线下面垫一层深色描边
    function makeBossRing() {
        const root = new PIXI.Container();
        root._kind = 'ring';
        root._baseScaleY = 0.3;
        // 光晕（不旋转）
        const glow = new PIXI.Graphics();
        glow.circle(0, 0, 135).fill({ color: 0x4a148c, alpha: 0.28 });
        glow.circle(0, 0, 108).fill({ color: 0xffd54f, alpha: 0.18 });
        root.addChild(glow);
        // 外环（慢速正转）+ 12 道刻度
        const outer = new PIXI.Graphics();
        outer.circle(0, 0, 110).stroke({ width: 9, color: 0x4a148c, alpha: 0.9 });   // 深色垫底
        outer.circle(0, 0, 110).stroke({ width: 5, color: 0xffd54f, alpha: 1 });
        for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2;
            outer.moveTo(Math.cos(a) * 110, Math.sin(a) * 110)
                 .lineTo(Math.cos(a) * 126, Math.sin(a) * 126);
        }
        outer.stroke({ width: 6, color: 0x4a148c, alpha: 0.9 });
        for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2;
            outer.moveTo(Math.cos(a) * 110, Math.sin(a) * 110)
                 .lineTo(Math.cos(a) * 124, Math.sin(a) * 124);
        }
        outer.stroke({ width: 3, color: 0xffd54f, alpha: 1 });
        root.addChild(outer);
        // 内环（快速反转）+ 6 个符文点
        const inner = new PIXI.Graphics();
        inner.circle(0, 0, 84).stroke({ width: 7, color: 0x4a148c, alpha: 0.9 });
        inner.circle(0, 0, 84).stroke({ width: 3, color: 0xe1bee7, alpha: 1 });
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2;
            inner.circle(Math.cos(a) * 84, Math.sin(a) * 84, 7).fill({ color: 0x4a148c });
            inner.circle(Math.cos(a) * 84, Math.sin(a) * 84, 4.5).fill({ color: 0xffab91 });
        }
        root.addChild(inner);
        root._outer = outer;
        root._inner = inner;
        return root;
    }

    // BOSS 周身粒子：按地图主题（fx.kind/colors/size）。每颗粒子有独立相位，用 Graphics 画小圆（Q 版平涂，不用贴图）
    // 粒子在 body 里，跟随立绘呼吸/摇摆；updateBossParticles 每帧按 kind 的运动方式更新位置
    function makeBossParticles(fx) {
        const root = new PIXI.Container();
        const n = 14;
        const parts = [];
        for (let i = 0; i < n; i++) {
            const g = new PIXI.Graphics();
            const size = fx.size[0] + Math.random() * (fx.size[1] - fx.size[0]);
            g.circle(0, 0, size).fill(fx.colors[i % fx.colors.length]);
            g.alpha = 0;
            root.addChild(g);
            parts.push({ g, size, seed: Math.random() * 100, speed: 0.6 + Math.random() * 0.6, r: 0.3 + Math.random() * 0.7 });
        }
        root._parts = parts;
        return root;
    }

    function updateBossParticles(root, fx, time, dt, esw, eh) {
        // 粒子活动区域：立绘周围，宽 esw×1.4、高 eh×1.1
        const w = esw * 1.4, h = eh * 1.1;
        for (const p of root._parts) {
            const t = (time * p.speed + p.seed) % 3;   // 3 秒一个生命周期
            const life = t / 3;
            let x, y;
            switch (fx.kind) {
                case 'snow':   // 从头顶飘落，左右摇摆
                    x = (p.r - 0.5) * w + Math.sin(t * 2 + p.seed) * 12;
                    y = -h * (0.9 - life * 0.8);
                    break;
                case 'ember':  // 从脚底升腾，越升越飘
                    x = (p.r - 0.5) * w * (0.6 + life * 0.6) + Math.sin(t * 3 + p.seed) * 10;
                    y = -h * (0.1 + life * 0.9);
                    break;
                case 'bubble': // 从脚底上升，直线略摆
                    x = (p.r - 0.5) * w + Math.sin(t * 1.5 + p.seed) * 6;
                    y = -h * (0.1 + life * 0.85);
                    break;
                case 'leaf':   // 从上方飘落并打转
                    x = (p.r - 0.5) * w + Math.sin(t * 1.2 + p.seed) * 20;
                    y = -h * (0.9 - life * 0.75);
                    break;
                case 'sand':   // 横向飘过（风沙）
                    x = (life - 0.5) * w * 1.2;
                    y = -h * (0.15 + p.r * 0.7) + Math.sin(t * 2 + p.seed) * 6;
                    break;
                default:       // spark：原地闪烁
                    x = (p.r - 0.5) * w;
                    y = -h * (0.2 + ((p.seed * 7) % 1) * 0.7);
            }
            p.g.position.set(x, y);
            // 淡入淡出
            p.g.alpha = Math.sin(life * Math.PI) * 0.85;
            if (fx.kind === 'spark') p.g.alpha *= 0.6 + 0.4 * Math.sin(time * 6 + p.seed);
        }
    }

    // 玩家壳：mapScene.player。position/rotation 是独立 Vec3，渲染层每帧读
    function makePlayerShell(spawnX) {
        // 初始位置 = 出生点（左段入口）：initMapScene 建场景时按这个位置定位摄像机，
        // 首次启动玩家就站在村口，而不是地图中段的怪群中间
        return {
            _qmap: true,
            name: 'player',
            position: new Vec3(spawnX || 0, SIZES.GROUND_Y + SIZES.PLAYER_HEIGHT, 0),
            rotation: new Vec3(0, 0, 0),
            scaling: { x: 1, y: 1, z: 1 },
            metadata: {},
            dispose() {},
            isEnabled() { return true; }
        };
    }

    // 敌人壳：mapScene.enemies[].model
    function makeEnemyShell(info) {
        return {
            _qmap: true,
            name: 'enemy',
            position: new Vec3(info.position.x, SIZES.GROUND_Y, info.position.z),
            rotation: new Vec3(0, 0, 0),
            scaling: { x: 1, y: 1, z: 1 },
            uniqueId: (Math.random() * 1e9) | 0,
            metadata: { info },
            dispose() {}   // 实际销毁由 qmap 管理
        };
    }

    // 引擎壳：兼容 engine.dispose() / engine.resize()
    function makeEngineShell() {
        return {
            get isDisposed() { return !mapLayer; },
            resize() { if (pixiApp && pixiApp.renderer && pixiApp.resizeTo) pixiApp.resize(); },
            dispose() {
                if (mapLayer) { mapLayer.destroy({ children: true }); mapLayer = null; }
                if (typeof clearSectGateFx === 'function') clearSectGateFx();   // 门物件挂在 mapLayer 里，随销毁一起没了
                state.dustFx.length = 0;   // 尘土条目随 mapLayer 一起销毁：清列表（否则残留条目在新场景 ticker 里撞已销毁的 g → TypeError）
                state.enemies.clear();
                state.focus = null;
                state.hero = null;
            }
        };
    }

    // ==================== 运行时状态 ====================

    const state = {
        mapper: null, art: null,
        hero: null, heroSprite: null, heroShadow: null, heroFacing: 1,
        heroUrl: null,          // 当前角色立绘 URL；境界/性别变化时热切换
        walkPhase: 0,           // 行走起伏相位（按 dt 累加，不依赖绝对时间）
        dustFx: [],            // S8.2 落步尘土等短命特效（{ g, t0, dur, update }，animateMapScene 每帧推进）
        enemies: new Map(),   // info 对象 → entry
        focus: null,           // 当前关注目标 entry（_qmapSetFocusEnemy 设置）
        cam: 0,
        tickerFn: null
    };

    // 地图壳是否仍在（this.mapScene 只在地图场景里非 null，进战斗时被销毁）。
    // 用于异步回调（预加载 / ticker / 点击）里判断「期间有没有切场景」——这是时序守卫，与渲染风格无关。
    const hasMapScene = (game) => !!(game && game.mapScene);

    // ==================== 场景入口 ====================

    P.initMapScene = function () {
        const bg = this.metadata && this.metadata.mapBackgrounds
            ? this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex] : null;
        let art = bg && MAP_ART[bg.type];
        if (!art) {
            // 该地图还没有 Q 版资源：用兜底地图的资源，保证可玩
            art = MAP_ART[MAP_ART_FALLBACK];
            console.warn('[qmap] 地图缺少 Q 版资源，暂用', art.segments[0], '兜底:', bg && bg.type);
        }

        // 防御：bg 为空（存档缺 currentBackgroundIndex / 索引越界）时不要在这里崩，
        // 兜底资源已经选好，下面只缺一个地图名用于日志
        console.log('[qmap] 初始化 2D Q版地图场景:', (bg && bg.name) || '(未知地图，使用兜底资源)');
        this.movementMode = 'walk';
        this.isFlying = false;
        this.flyHeight = 0;
        this.lastClickTime = 0;
        this.isMoving = false;

        const canvas = document.getElementById('map-canvas');
        const container = canvas && canvas.parentElement;
        if (!canvas || !container) { console.error('[qmap] #map-canvas 不存在'); return; }

        // 构造 mapScene 句柄（逻辑层依赖的形状）
        this.mapScene = {
            _qmap: true,
            engine: makeEngineShell(),
            camera: { alpha: 0, setTarget() {} },
            canvas, container,
            player: null, enemy: null, enemies: [],
            playerHealthBar: null, playerEnergyBar: null, enemyHealthBar: null, enemyEnergyBar: null,
            particleSystems: [], obstacles: [],
            GROUND_Y: SIZES.GROUND_Y,
            PLAYER_HEIGHT: SIZES.PLAYER_HEIGHT,
            PLAYER_BOUNDARY: SIZES.PLAYER_BOUNDARY,
            // 速度占位值；buildScene 会按地图 pxPerUnit 和角色高度换算成正确的单位/秒
            WALK_SPEED: 4, RUN_SPEED: 8,
            FLY_SPEED: SIZES.FLY_SPEED,
            WALK_CLICK_SPEED: 17, RUN_CLICK_SPEED: 40,
            FLY_CLICK_SPEED: 40,
            DOUBLE_CLICK_THRESHOLD: SIZES.DOUBLE_CLICK_THRESHOLD,
            playerStartX: -2.5, enemyStartX: 2.5,
            isSceneReady: false
        };
        const self = this;
        this.mapScene.scene = {
            _qmap: true, pointerX: 0, pointerY: 0,
            pick: (px, py) => this._qmapPick(px, py),
            // 逻辑层 encounterEnemy 用 scene.remove(enemy.model) 移除被打的怪
            remove: (model) => {
                if (!model || !model._qmap) return;
                const info = model.metadata && model.metadata.info;
                // 以 info 对象为 key（cellIndex 会重复：同列多只怪可能落到同一格）
                const entry = info ? state.enemies.get(info) : null;
                if (entry) {
                    entry.container.destroy({ children: true });
                    state.enemies.delete(info);
                    if (state.focus === entry) state.focus = null;
                }
                const idx = self.mapScene.enemies.findIndex(x => x.model === model);
                if (idx >= 0) self.mapScene.enemies.splice(idx, 1);
            },
            onPointerObservable: { add() {} }
        };
        // 退出战斗时 restoreMapScene 会同步写回玩家原来的位置；首次启动 / 切图没有旧位置，player 壳落在
        // 出生点（左段村口）或"上次所在段的开头"（persistentState.mapZone，由 getSpawnX 统一算）；
        // mapAtEnd = 地图间传送阵回到上一张图的尽头（2026-12-20）
        this.mapScene.player = makePlayerShell(typeof this.getSpawnX === 'function' ? this.getSpawnX(this.mapScene.PLAYER_BOUNDARY, this.persistentState && this.persistentState.mapZone, this.persistentState && this.persistentState.mapAtEnd) : 0);

        // 预加载 → 建场景（restoreMapScene 在 initMapScene 后 100ms 恢复位置，所以 player 壳必须同步存在）
        const heroUrl = QArt.heroUrl(this);
        const enemyIds = (this.transientState.sceneMonsters || []).map(m => m.id);
        // 同性别 5 组立绘全部预加载，境界突破时热切换无延迟
        const heroList = HERO_ART[QArt.heroGender(this)];
        // S8-B run 姿势图（S8.4b 地图跑动 2026-12-28 用户 report「地图上跑看不出来人在跑」）：
        // 同性别 5 档 run 立绘一起预加载——isMoving 时热切换成岔开腿的跑步姿，停下回 idle
        const runList = heroList.map(u => u.replace('-cut.webp', '-run-cut.webp'));
        const urls = [...art.segments, ...heroList, ...runList, ...enemyIds.map(id => ENEMY_ART[id]).filter(Boolean)];

        // 如果之前有旧的 ticker，先移除
        if (state.tickerFn && pixiApp) pixiApp.ticker.remove(state.tickerFn);
        state.tickerFn = null;

        Promise.all([ensurePixi(), ...urls.map(loadTex)]).then(([app, ...texes]) => {
            if (!hasMapScene(this)) return;   // 期间已切到别的场景
            const segTexes = texes.slice(0, art.segments.length);   // urls 顺序：segments, heroList, enemies
            // 背景段图兜底（2026-12-24 玩家 report「退出副本后宗门背景变黑」）：旧逻辑任一段失败 →
            // console.error + return，buildScene 不执行、isSceneReady 恒 false，画布只剩 pixi 底色 #0b1a14（黑），
            // 且 qfacing.loadTex 把失败永久缓存 → 之后每次进图都是黑屏。改成：失败段按序用已到的段顶替（不 return），
            // 全失败 → segTexes 全 null，buildScene 里走纯色底兜底（可玩 > 好看）。
            if (segTexes.some(t => !t)) {
                console.warn('[qmap] 部分背景段加载失败，用已到段兜底:', art.segments.map((u, i) => segTexes[i] ? 'ok' : 'MISS:' + u).join(', '));
                const fallback = segTexes.find(t => t) || null;
                for (let i = 0; i < segTexes.length; i++) {
                    if (!segTexes[i]) segTexes[i] = fallback;
                }
            }
            buildScene.call(this, art, segTexes, heroUrl);
            this.mapScene.isSceneReady = true;
        }).catch((e) => {
            // ensurePixi 失败（#map-canvas 不存在 / WebGL init 失败）：这里不接住会变成 unhandled rejection；
            // 壳仍在（mapScene 非 null），下次 restoreMapScene / 切图会再走 initMapScene 重试
            console.error('[qmap] 地图场景初始化失败（下次进图重试）:', e);
        });
    };

    // ==================== 坐标拾取 ====================

    P._qmapPick = function (clientX, clientY) {
        const s = state;
        if (!s.mapper || !mapLayer) return { hit: false };
        const rect = pixiApp.canvas.getBoundingClientRect();
        const lx = (clientX - rect.left) / rect.width * pixiApp.screen.width;
        const ly = (clientY - rect.top) / rect.height * pixiApp.screen.height;
        const local = mapLayer.toLocal(new PIXI.Point(lx, ly));
        const t = (local.y - s.mapper.walkMin) / (s.mapper.walkMax - s.mapper.walkMin);
        if (t < 0 || t > 1) return { hit: false };
        const B = SIZES.PLAYER_BOUNDARY;
        return { hit: true, pickedPoint: new Vec3(local.x / s.mapper.pxPerUnit - B, SIZES.GROUND_Y, t * B * 2 - B) };
    };

    // ==================== 建场景 ====================

    function buildScene(art, segTexes, heroUrl) {
        // 全部段图失败（断网）：segTexes 全 null——用 Texture.EMPTY 建纯色底占位（可玩 > 好看），
        // 不再因 segTexes[0].width 抛 TypeError 卡死建场景（2026-12-24 黑屏修复的一部分）
        if (!segTexes[0]) segTexes = segTexes.map(() => PIXI.Texture.EMPTY);
        const segW = segTexes[0].width, segH = segTexes[0].height;
        state.art = art;
        state.mapper = makeMapper(SIZES.PLAYER_BOUNDARY, segW, segH, segTexes.length, art);
        state.cam = 0;
        this.mapScene.minimapTheme = art.minimap;                 // 小地图长条三段主题色（map.js renderMiniMap 读）
        this.mapScene.minimapCamera = { x: 0, viewW: 0, totalW: state.mapper.totalW };
        // 按 mapper 的 pxPerUnit 把"像素速度"换算成"单位速度"（逻辑层用单位/秒）
        const heroNear = segH * art.heroH.near;                  // 近处角色高度 px
        this.mapScene.WALK_CLICK_SPEED = heroNear * 2.5 / state.mapper.pxPerUnit;   // 步行 ≈ 2.5 身高/秒
        this.mapScene.RUN_CLICK_SPEED = this.mapScene.WALK_CLICK_SPEED * 2.4;
        this.mapScene.FLY_CLICK_SPEED = this.mapScene.RUN_CLICK_SPEED;
        this.mapScene.WALK_SPEED = this.mapScene.WALK_CLICK_SPEED * 0.25;           // 键盘单步 ≈ 1/4 秒
        this.mapScene.RUN_SPEED = this.mapScene.WALK_CLICK_SPEED * 0.5;
        // 交互距离同样按角色高度换算（SIZES 里的值是按 3D 角色高 2 单位定的，2D 角色高 ~10 单位）
        const heroUnits = heroNear / state.mapper.pxPerUnit;
        this.mapScene.COLLISION_THRESHOLD = heroUnits * 0.8;      // 碰到 = 0.8 身高
        this.mapScene.DETECTION_RANGE = heroUnits * 2.5;          // 显示敌人信息 = 2.5 身高
        this.mapScene.FLY_COLLISION_THRESHOLD = heroUnits * 1.5;
        // 距离尺度：逻辑层 _dist 用这两个值把 x / z 换算成屏幕像素再算距离（z 方向被压缩 14×，欧氏距离会误判碰撞）
        this.mapScene.pxPerUnitX = state.mapper.pxPerUnit;
        this.mapScene.pxPerUnitZ = (state.mapper.walkMax - state.mapper.walkMin) / (SIZES.PLAYER_BOUNDARY * 2);

        if (mapLayer) mapLayer.destroy({ children: true });
        state.dustFx.length = 0;   // 旧尘土随旧 mapLayer 销毁：清列表（同 engine.dispose，防残留条目撞已销毁对象）
        mapLayer = new PIXI.Container();
        pixiApp.stage.addChild(mapLayer);
        this.mapScene.layer = mapLayer;   // 壳字段：表现层叠层用（qchapter.js 章节色调 / 标题卡挂在它上面），逻辑层不读
        if (typeof clearSectGateFx === 'function') clearSectGateFx();   // 旧门随旧 mapLayer 销毁：清引用，下一帧 sync 幂等重建（2026-12-25 退出秘境崩溃修复）

        // 背景：N 段拼接，相邻段重叠 SEAM_OVERLAP 像素；交叉淡化在纹理 alpha 里（资产侧），直接叠
        const bg = new PIXI.Container();
        const step = segW - SEAM_OVERLAP;
        segTexes.forEach((t, i) => {
            const sp = new PIXI.Sprite(t);
            sp.position.set(i * step, 0);
            bg.addChild(sp);
        });
        mapLayer.addChild(bg);

        // 角色：阴影 + 立绘（锚点脚底中心）。纹理已由 initMapScene 预加载
        const hero = new PIXI.Container();
        const shadow = new PIXI.Graphics();
        const heroTex = PIXI.Assets.get(heroUrl) || PIXI.Texture.EMPTY;
        const sprite = new PIXI.Sprite(heroTex);
        hero.addChildAt(shadow, 0);
        hero.addChild(sprite);
        sprite.anchor.set(0.5, 1);
        mapLayer.addChild(hero);
        state.hero = hero; state.heroSprite = sprite; state.heroShadow = shadow;
        state.heroFacing = 1;
        state.heroUrl = heroUrl;

        // 只规范 y（地面 + 身高）；x/z 保留 player 壳上的位置——首次启动 / 切图是出生点（makePlayerShell），
        // 退出战斗则由 restoreMapScene 在建场景后 copyFrom 回战斗前的位置。这里若重置 x/z 等于每次建场景都把玩家拉回地图中段。
        this.mapScene.player.position.y = SIZES.GROUND_Y + SIZES.PLAYER_HEIGHT;

        // 输入绑定（只绑一次）
        this._qmapBindInput();

        // 敌人
        this.createPreGeneratedEnemies();
        // 宗门交互物悬浮层（野外：清空 + 隐藏）
        this._qmapBuildSectLayer();
        // 章节表现层（qchapter.js）：当前章色调叠层 + 右边界「继续深入」出口标；没挂 = 单章图，什么都不画
        if (typeof this._qchapterBuild === 'function') this._qchapterBuild();

        // 摄像机：立即定位到角色（不做平滑，避免开场滑动）
        const m = state.mapper;
        const p = this.mapScene.player.position;
        const px = m.toPx(p.x, p.z);
        const sw = pixiApp.screen.width;
        const camScale = Math.max(pixiApp.screen.height / m.segH, 0.5);
        state.cam = Math.max(0, Math.min(m.totalW - sw / camScale, px.x - sw / camScale * camAnchorX(this)));
        this._lastMapZone = undefined;   // 逻辑层的跨段基准：下帧按当前位置重新记录（刚建场景不触发刷新）

        // 渲染循环
        const self = this;
        if (state.tickerFn) pixiApp.ticker.remove(state.tickerFn);
        state.tickerFn = (ticker) => {
            if (!hasMapScene(self)) { pixiApp.ticker.remove(state.tickerFn); state.tickerFn = null; return; }
            self.animateMapScene(ticker);
        };
        pixiApp.ticker.add(state.tickerFn);

        console.log('[qmap] 2D 地图场景就绪');
    }

    // ==================== 输入 ====================

    P._qmapBindInput = function () {
        const canvas = pixiApp.canvas;
        if (canvas._qmapBound) return;
        canvas._qmapBound = true;
        canvas.addEventListener('pointerdown', (e) => {
            const game = window.game;
            if (!hasMapScene(game) || game.transientState.battle.inBattle) return;
            // 点在怪身上 = 选中：弹详情卡 + 走到它旁边 + 成为攻击目标（触屏没有 hover，点选是唯一入口）。
            // 走路由 map.js::selectEnemy 自己做（逻辑层拥有决策），这里不走 handleMouseClick
            const hit = game._qmapPickEnemy(e.clientX, e.clientY);
            if (hit) {
                game.hoverEnemy(hit);
                game.selectEnemy(hit);
                return;
            }
            // 地图间传送门（qchapter.js PIXI 场景层物件）：点门 = 传送，吃掉点击不行走。优先级：怪 > 门 > 空白行走
            // （2026-12-23 起 useMapPortal 只弹世界地图面板，不再直接传送；门命中 → 面板接管）
            const pw = typeof game._qchapterPickPortal === 'function' ? game._qchapterPickPortal(e.clientX, e.clientY) : null;
            if (pw) {
                if (typeof game.useMapPortal === 'function') game.useMapPortal(pw);
                return;
            }
            // 宗门传送门（qmap.js 场景层门）：点门 = 打开世界地图面板（旧 DOM 传送阵节点已退役），同样吃掉点击不行走
            if (typeof game._qmapSectGatePick === 'function' && game._qmapSectGatePick(e.clientX, e.clientY)) {
                if (typeof game.showMapSelectionPanel === 'function') game.showMapSelectionPanel();
                return;
            }
            // 点空白：取消选中 + 正常移动
            game.deselectEnemy();
            game.mapScene.scene.pointerX = e.clientX;
            game.mapScene.scene.pointerY = e.clientY;
            game.handleMouseClick();
            setTimeout(() => game.checkSceneMonsterCollision(), 0);
        });
        // 鼠标移到怪身上 → 详情卡；移开 / 离开画布 → 收起（卡本身显示逻辑在 map.js::hoverEnemy / unhoverEnemy）
        let hovered = null;
        canvas.addEventListener('pointermove', (e) => {
            const game = window.game;
            // 战斗中不响应（进战斗时 map.js::encounterEnemy 已 clearEnemyInfo 把卡收掉）
            if (!hasMapScene(game) || game.transientState.battle.inBattle) { hovered = null; return; }
            const hit = game._qmapPickEnemy(e.clientX, e.clientY);
            if (hit === hovered) return;
            hovered = hit;
            if (hit) game.hoverEnemy(hit); else game.unhoverEnemy();
        });
        canvas.addEventListener('pointerleave', () => {
            const game = window.game;
            hovered = null;
            if (hasMapScene(game) && !game.transientState.battle.inBattle) game.unhoverEnemy();
        });
    };

    // 屏幕坐标 → 命中的怪（info）或 null。不走 PIXI 交互系统（输入一直是原生 canvas 事件）：
    // 把 clientX/Y 换到 mapLayer 本地坐标（mapLayer.position = -cam × scale，scale = camScale），
    // 和每帧记在 entry 上的命中盒（脚底锚、向上 hitH、宽 hitW）比对。场景没建 / 没怪 → null。
    P._qmapPickEnemy = function (clientX, clientY) {
        const b3d = this.mapScene;
        if (!b3d || !mapLayer || !state.mapper) return null;
        const rect = pixiApp.canvas.getBoundingClientRect ? pixiApp.canvas.getBoundingClientRect() : { left: 0, top: 0 };
        const sx = pixiApp.screen.width / Math.max(1, rect.width || pixiApp.screen.width);
        const sy = pixiApp.screen.height / Math.max(1, rect.height || pixiApp.screen.height);
        const px = ((clientX - rect.left) * sx - mapLayer.position.x) / mapLayer.scale.x;
        const py = ((clientY - rect.top) * sy - mapLayer.position.y) / mapLayer.scale.y;
        // 多只怪重叠时取屏幕上更靠前（y 大）的那只——和视觉遮挡一致
        let best = null;
        for (const [, e] of state.enemies) {
            if (!e.info || !e.info.position || !e.hitW) continue;
            const ex = e.container.position.x, ey = e.container.position.y;
            if (Math.abs(px - ex) > e.hitW / 2) continue;
            if (py > ey + 6 || py < ey - e.hitH) continue;
            if (!best || ey > best.container.position.y) best = e;
        }
        return best ? best.info : null;
    };

    // 怪的详情卡锚点（屏幕坐标）：名字牌顶部中点再往上 6px。不在地图上的 info → null。
    // 和 _qmapPickEnemy 互为逆变换：layer → canvas 像素 → client（canvas 可能被 CSS 缩放）
    P._qmapEnemyCardAnchor = function (info) {
        const e = info && state.enemies.get(info);
        if (!e || !mapLayer || !state.mapper || e.cardAX === undefined) return null;
        const rect = pixiApp.canvas.getBoundingClientRect ? pixiApp.canvas.getBoundingClientRect() : { left: 0, top: 0 };
        // canvas 可能被 CSS 缩放（client 尺寸 ≠ 渲染尺寸）：层 → canvas 像素 → client；没布局时（0）按 1:1
        const kx = (rect.width || pixiApp.screen.width) / pixiApp.screen.width;
        const ky = (rect.height || pixiApp.screen.height) / pixiApp.screen.height;
        return {
            x: rect.left + (e.cardAX * mapLayer.scale.x + mapLayer.position.x) * kx,
            y: rect.top + (e.cardAY * mapLayer.scale.y + mapLayer.position.y) * ky,
        };
    };

    // 敌人身旁的双剑攻击按钮锚点（屏幕坐标）：立绘右侧、胸口高度，随镜头滚动 / 怪呼吸浮动每帧更新。
    // map.js::_positionEnemyAttackButton 用它摆 fixed 悬浮按钮；不在地图上的 info → null。
    P._qmapEnemyAttackAnchor = function (info) {
        const e = info && state.enemies.get(info);
        if (!e || !mapLayer || !state.mapper) return null;
        const rect = pixiApp.canvas.getBoundingClientRect ? pixiApp.canvas.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
        const kx = (rect.width || pixiApp.screen.width) / pixiApp.screen.width;
        const ky = (rect.height || pixiApp.screen.height) / pixiApp.screen.height;
        const scaleX = mapLayer.scale.x, scaleY = mapLayer.scale.y;
        const x = rect.left + (e.container.position.x * scaleX + mapLayer.position.x) * kx;
        const y = rect.top + ((e.container.position.y - (e.hitH || 100) * 0.45) * scaleY + mapLayer.position.y) * ky;
        const halfW = Math.max(30, (e.hitW || 80) * scaleX * kx * 0.62);
        return { x: x + halfW, y };
    };

    // ==================== 宗门交互物（DOM 悬浮层） ====================
    // 宗门无怪，把 dock 面板 / 传送阵 / 掌门"摆"在地上：每个 feature 一个 <button class="q-sect-node">，
    // 样式全在 index.html 的 .q-*；这里只建 DOM + 每帧把逻辑 x 换算成层内坐标 + 走近高亮。
    // 用 DOM 而不是 Pixi：图标 / 字体 / hover 全部复用现有 CSS，点击不进 _qmapPickEnemy 的拾取逻辑。

    /** 玩家在屏幕上的水平锚点（0..1）：野外 0.42（前方留多一点，看怪）；宗门 0.5（建筑左右对称，居中） */
    function camAnchorX(game) {
        return typeof game.isSectMap === 'function' && game.isSectMap() ? 0.5 : 0.42;
    }

    /** 世界 x（逻辑单位）→ #sect-feature-layer 内的像素坐标。layer 和 canvas 同一原点（都 absolute inset-0 在 game-area-container 里）。
     *  SECT_NODE_Z = 0：脚踩可行走带正中（y 0.77 = 广场法阵）。2026-12-19 试过踩上沿之上（走不到后面）——建筑 200px 高会压到
     *  背景主殿、玩家上沿离建筑脚只剩 11px 等于没解决；改用「挡住玩家时半透明」（_qmapSyncSectLayer），广场照常能走 */
    const SECT_NODE_Z = 0;

    /** 世界坐标（逻辑单位）→ #sect-feature-layer 内的像素坐标（已含 canvas client 缩放）。layer 和 canvas 同一原点
     *  （都 absolute inset-0 在 game-area-container 里）。z 省略 = SECT_NODE_Z（建筑脚） */
    function sectWorldToLayer(x, z = SECT_NODE_Z) {
        const m = state.mapper;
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
    P._qmapWorldToLayer = function (x, z) { return hasMapScene(this) ? sectWorldToLayer(x, z) : null; };

    // 世界坐标（逻辑单位）→ mapLayer 本地像素坐标（不含相机变换；相机 / 缩放由 mapLayer 变换统一携带）。
    // 给 PIXI 场景内物件定位用（qchapter.js 传送门）：和 _qmapWorldToLayer（client 屏幕坐标，DOM 层用）互为版本差；没有场景 → null
    P._qmapWorldToLocalPx = function (x, z) {
        return (hasMapScene(this) && state.mapper) ? state.mapper.toPx(x, z) : null;
    };

    // 卷轴总宽（卷轴像素）：章节色调叠层要盖满整张图
    P._qmapScrollWidth = function () { return (hasMapScene(this) && state.mapper) ? state.mapper.totalW : 0; };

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
        if (!layer || layer.classList.contains('hidden') || !state.mapper || !mapLayer) return;
        const px = this.mapScene && this.mapScene.player ? this.mapScene.player.position.x : 0;
        const nearR = (this.metadata.sect && this.metadata.sect.nearRange) || 5;
        // 建筑标高度跟角色走：角色在可行走带上的屏幕高 = segH × heroH.near × camScale（1280×800 下 ≈ 190px），
        // 建筑取 1.1 倍（Q 版角色大头短腿，建筑图内容居中占 75%，1.1 倍刚好"比人高一点"；1.4 倍实测占屏 38% 太压），
        // 写进 CSS 变量 --sect-node-h。之前 CSS 写死 56px——那是 FA 圆钮图标的尺寸，换成建筑图后只有角色 1/3 高，
        // 玩家 report「宗门图片太小、和人物 size 不匹配」。
        // 只在值变了才写 style（camScale 随窗口变，每帧都写会触发布局）
        const heroPx = state.mapper.segH * state.art.heroH.near * mapLayer.scale.y;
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
    function clearSectGateFx() { sectGateFx = null; }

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
            const at = state.mapper.toPx(wx, 0);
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
                fontFamily: '"Resource Han Rounded CN", "Microsoft YaHei", sans-serif', fontSize: 15, fontWeight: '700',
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

    // ==================== 每帧更新 ====================

    P.animateMapScene = function (ticker) {
        const s = state;
        if (!hasMapScene(this) || !s.hero || !s.heroSprite.texture || !s.heroSprite.texture.width) return;
        const dt = ticker ? Math.min(ticker.deltaMS / 1000, 0.05) : 0.016;
        const time = ticker ? ticker.lastTime / 1000 : performance.now() / 1000;
        const m = s.mapper, b3d = this.mapScene;

        // ---- S8.2 落步尘土：短命特效推进（进度 = (now-t0)/dur，过期移除 + destroy）----
        // e.g.destroyed 守卫（2026-12-28 玩家 report「地图上走路 Uncaught TypeError」）：进战斗 / 重建场景时
        // mapLayer.destroy({children:true}) 连尘土一起销毁，但 320ms 生命窗内的残留条目会被新场景的 ticker
        // 撞上——update 闭包里 e.g.scale 已被 destroy 置 null → TypeError。dispose / buildScene 都清 dustFx，
        // 这里再兜一层（真实 PIXI / 假 PIXI 都有 .destroyed 标）。
        for (let i = s.dustFx.length - 1; i >= 0; i--) {
            const e = s.dustFx[i];
            if (e.g.destroyed) { s.dustFx.splice(i, 1); continue; }
            const p = Math.min(1, (time * 1000 - e.t0) / e.dur);
            if (p >= 1) { if (e.g.parent) e.g.parent.removeChild(e.g); try { e.g.destroy(); } catch (_) {} s.dustFx.splice(i, 1); }
            else e.update(p, e);
        }
        // ---- 角色 ----
        const p = b3d.player.position;
        const px = m.toPx(p.x, p.z);
        s.hero.position.set(px.x, px.y);
        // 境界突破 / 换形象 / 跑动姿势：热切换立绘（纹理已在缓存里才切，避免闪烁）
        // S8.4b 两帧跑动循环（2026-12-28 用户 report「run 和原图没有切换的过程……没有脚步交替感」）：
        // 单帧 run 图拉着走没有交替感——经典二帧跑步循环 = 触地姿（双腿岔开 = run 图，身体最低）
        // ↔ 过渡姿（双腿并拢 = idle 图，身体最高），按步频相位交替：sin 正半周显 idle、负半周显 run，
        // 与下面的 bob 起伏同相位（高点并腿 / 低点岔腿触地，落步尘土也在负半周）——脚步交替感就出来了
        const posePhase = Math.sin(s.walkPhase);
        const wantUrl = QArt.heroUrl(this, this.isMoving ? (posePhase > 0 ? undefined : 'run') : undefined);
        if (wantUrl !== s.heroUrl) {
            const t = PIXI.Assets.get(wantUrl);
            if (t) { s.heroSprite.texture = t; s.heroUrl = wantUrl; }
            else { loadTex(wantUrl); }
        }
        // run 图未到（弱网/旧包）：纹理还挂在 idle 上 → 按 idle 登记算镜像；姿势图加载失败不拖垮行走
        const hh = m.heroHeight(p.z);
        const scale = hh / s.heroSprite.texture.height;
        s.heroSprite.scale.set(scale * s.heroFacing * artScaleX(s.heroUrl, 1), scale);
        // 行走起伏：平滑正弦（不要 abs(sin)——尖底波形每步在 0 处折角，看起来像"顿"）
        // 步频按移动速度换算：步幅 ≈ 0.35 身高，步频 = 速度(身高/秒) / 步幅 → 跑步步频自然更快
        if (this.isMoving) {
            const unitsPerSec = this.isFlying ? b3d.FLY_CLICK_SPEED : this.movementMode === 'run' ? b3d.RUN_CLICK_SPEED : b3d.WALK_CLICK_SPEED;
            const heroUnits = hh / m.pxPerUnit;                      // 角色高度（单位）
            s.walkPhase += dt * (unitsPerSec / (heroUnits * 0.35)) * Math.PI;   // 一个完整周期 = 2 步
            // S8.2 落步尘土：步频相位过零（脚落地）放一撮，同一步不重复（dustPhase 检查点）
            const floorA = Math.sin(s.walkPhase);
            if (floorA < -0.88 && s.dustPhase !== Math.floor(s.walkPhase / Math.PI) - (s.walkPhase < 0 ? 1 : 0)) {
                s.dustPhase = Math.floor(s.walkPhase / Math.PI) - (s.walkPhase < 0 ? 1 : 0);
                const dust = new PIXI.Graphics();
                dust.ellipse(0, 0, 14, 5).fill({ color: 0xcabeee, alpha: 0.28 });
                dust.position.set(s.hero.x + (Math.random() - 0.5) * 10, s.hero.y);
                mapLayer.addChild(dust);
                s.dustFx.push({ g: dust, t0: time * 1000, dur: 320, update: (p, e) => { if (e.g) { e.g.alpha = 0.28 * (1 - p); e.g.scale.set(1 + p * 0.8, 1 + p * 0.8); } } });
            }
        }
        const bob = this.isMoving
            ? Math.sin(s.walkPhase) * hh * 0.045                 // S8.2：上下起伏 ±4.5%（原 ±2.5%）
            : Math.sin(time * 2.2) * hh * 0.02;                   // S8.2：待机呼吸 ±2%（原 ±0.8%）
        s.heroSprite.y = -bob;
        // S8.2：前倾 4°（跑动感的基础姿态）+ 步频摆动 ±0.03——前倾恒定叠加，摆动随步频
        const lean = this.isMoving ? -0.07 : 0;
        s.heroSprite.rotation = (this.isMoving ? Math.sin(s.walkPhase * 0.5) * 0.03 : 0) + lean;
        // S8.2 步频横向舒缩：scale.x 随步频 ±2%——单帧立绘「像走路」的关键（脚交替时的身体摆动）
        const breatheK = this.isMoving ? (1 + Math.sin(s.walkPhase) * 0.02) : (1 + Math.sin(time * 2.2) * 0.012);
        s.heroSprite.scale.set(scale * s.heroFacing * artScaleX(s.heroUrl, 1) * breatheK, scale);
        const sw = s.heroSprite.texture.width * scale * 0.8;
        // 阴影随起伏略微缩放（跳起时影子小一点）
        const shadowK = 1 - bob / hh * 2;
        s.heroShadow.clear().ellipse(0, 0, sw / 2 * shadowK, sw * 0.14 * shadowK).fill({ color: 0x062a10, alpha: 0.35 });

        // 朝向：rotation.y = atan2(dx, dz)；|sin| 大才会左右翻转
        const ry = b3d.player.rotation.y || 0;
        if (Math.abs(Math.sin(ry)) > 0.25) s.heroFacing = Math.sin(ry) > 0 ? 1 : -1;

        // ---- 敌人 ----
        const art = s.art;
        for (const [, e] of s.enemies) {
            const info = e.info;
            if (!info || !info.position) continue;
            const ep = m.toPx(info.position.x, info.position.z);
            e.container.position.set(ep.x, ep.y);
            const eh = m.heroHeight(info.position.z) * e.baseScale;

            // 出场：0.35s 内从 0.85× 半透明"起身"到 1×（刷新出来的怪 / 任务 BOSS 不再凭空出现）
            if (e.spawnT < 1) {
                e.spawnT = Math.min(1, e.spawnT + dt / 0.35);
            }
            const spawnK = e.spawnT < 1 ? 1 - Math.pow(1 - e.spawnT, 3) : 1;   // easeOutCubic
            const spawnScale = 0.85 + 0.15 * spawnK;
            e.body.alpha = 0.35 + 0.65 * spawnK;
            let esw = eh * 0.5;   // 立绘宽度估值（没有立绘时按身高一半算，只影响关注环 / 阴影尺寸）

            if (e.sprite && e.sprite.texture) {
                const es = eh / e.sprite.texture.height;
                const faceLeft = p.x < info.position.x;
                // 立绘原图朝向不统一：查表决定要不要镜像（朝左的原图面向左边玩家时不再被"镜像反"）
                const artDir = artScaleX(e.artUrl || 'enemy--', faceLeft ? -1 : 1);
                // 呼吸：scale.y 在 1.00 ↔ 1.03 之间缓慢正弦（每只怪相位错开，不会再像"贴纸"）
                // BOSS / 精英呼吸更慢更稳重；普通怪快一点
                const breathRate = info.isBoss ? 1.4 : info.isElite ? 1.9 : 2.6;
                const breathAmp = info.isBoss ? 0.02 : info.isElite ? 0.025 : 0.03;
                const breathe = 1 + Math.sin(time * breathRate + e.phase) * breathAmp;
                // 待机摇摆：rotation ±0.02 弧度，和呼吸反相（吸进去时微仰、呼出来时微俯）
                const sway = Math.sin(time * breathRate * 0.5 + e.phase) * (info.isBoss ? 0.012 : 0.02);
                e.sprite.scale.set(es * spawnScale * artDir, es * spawnScale * breathe);
                e.sprite.rotation = sway * artDir;
                esw = e.sprite.texture.width * es * 0.7;
                // 脚底软阴影：三层同心椭圆渐变（比单层实心椭圆更像"踩在地上"），随呼吸略缩放
                const shK = 1 - (breathe - 1) * 3;
                e.shadow.clear();
                e.shadow.ellipse(0, 0, esw * 0.6 * shK, esw * 0.19 * shK).fill({ color: 0x062a10, alpha: 0.12 });
                e.shadow.ellipse(0, 0, esw * 0.45 * shK, esw * 0.14 * shK).fill({ color: 0x062a10, alpha: 0.2 });
                e.shadow.ellipse(0, 0, esw * 0.28 * shK, esw * 0.09 * shK).fill({ color: 0x062a10, alpha: 0.3 });
                // 精英光环 / BOSS 法阵：直径 ≈ 立绘宽度 × 1.6（脚踩中心，环延伸到身体两侧外），压扁成透视椭圆
                // BOSS 法阵双环反向旋转 + alpha 脉动；精英光环只脉动
                if (e.aura) {
                    const k = Math.max(esw * 0.8, eh * 0.5) / 100;
                    e.aura.scale.set(k, k * e.aura._baseScaleY);
                    if (e.aura._kind === 'ring') {
                        e.aura._outer.rotation += dt * 0.6;
                        e.aura._inner.rotation -= dt * 1.1;
                        e.aura.alpha = (0.85 + Math.sin(time * 2.4) * 0.15) * spawnK;
                    } else {
                        e.aura.alpha = (0.8 + Math.sin(time * 3) * 0.2) * spawnK;
                    }
                }
                // BOSS 周身粒子：按地图主题（火星/雪花/水泡/晶尘…），从脚底附近升起、绕身体飘
                if (info.isBoss && art && art.fx) {
                    if (!e.fx) { e.fx = makeBossParticles(art.fx); e.body.addChild(e.fx); }
                    updateBossParticles(e.fx, art.fx, time, dt, esw, eh);
                }
            }
            // 整体轻微上下浮动（飞行怪悬空更高）
            e.body.y = Math.sin(time * 2 + e.phase) * eh * 0.012 - (info.isFlying ? (info.position.y || 0) * 0.3 : 0);
            // 血条贴在立绘头顶上方 8px；名字牌（anchor 底部中点）贴在血条上沿再往上 3px（条壳带 2px 描边），和血条一起随 mapLayer 缩放
            e.hpBar.node.y = -eh - 8;
            const focused = s.focus === e;
            e.nameTag.y = e.hpBar.node.y - 13;
            e.nameTag.alpha = (0.85 + Math.sin(time * 3 + e.phase) * 0.15) * spawnK * (focused ? 1 : 0.78);
            const tagScale = (focused ? 1.18 : 1) * spawnScale;
            e.nameTag.scale.set(tagScale);
            // 关注环：半径 ≈ 立绘半宽 × 1.1（脚底），压扁成透视椭圆
            if (e.focusRing) {
                if (focused) {
                    if (!e.focusRing.visible) e.focusRing.visible = true;
                    const r = Math.max(esw * 0.55, eh * 0.3);
                    drawFocusRing(e.focusRing, r, time + e.phase);
                    e.focusRing.scale.set(1, e.focusRing._baseScaleY);
                } else if (e.focusRing.visible) {
                    e.focusRing.visible = false;
                }
            }
            e.container.zIndex = e.container.y;
            // 鼠标命中盒（_qmapPickEnemy 用）：脚底为锚，向上一个身高（含头顶血条 / 名字牌的一小段），宽 = 立绘宽
            // 没立绘时 esw 按身高一半估的（见上），够用——命中盒只是「鼠标是不是指着这只怪」
            e.hitW = esw * 1.1;
            e.hitH = eh + 14;
            // 详情卡锚点（_qmapEnemyCardAnchor 用）：名字牌顶部中点再往上 6px，卡的尖角对着这里。屏幕坐标，随 mapLayer 变换
            e.cardAX = e.container.position.x;
            e.cardAY = e.container.position.y + e.nameTag.y - e.nameTag.height * tagScale - 6;
        }

        // ---- 跨段检测：玩家进入新段时，由逻辑层决定刷不刷（map.js::onPlayerZoneChanged）；
        //      这里只负责为"还没有渲染体的怪"建立绘。----
        {
            const spawned = this.onPlayerZoneChanged(p.x);
            if (spawned) {
                for (const info of spawned) if (!state.enemies.has(info)) this._qmapSpawnEnemy(info);
            }
        }
        // ---- 章节边界：玩家走到本章左 / 右边界 → 逻辑层决定切不切（mapChapter.js::checkChapterEdge，自带冷却）。
        //      切章会 refreshSceneEnemies → initMapScene 重建场景，本帧循环到此为止（场景已被销毁）----
        if (typeof this.checkChapterEdge === 'function' && this.checkChapterEdge(p.x)) return;
        if (typeof this._qchapterTick === 'function') this._qchapterTick();
        // ---- 地标 / 迷雾（mapChapter.js，2026-12-20）：探索比例只涨不缩；走近地标第一次 → 日志。都在逻辑层，这里只每帧喂数据 ----
        if (typeof this.updateExploration === 'function') this.updateExploration(p.x);
        if (typeof this.checkLandmarkProximity === 'function') this.checkLandmarkProximity(p.x);

        // ---- 摄像机 ----
        const sw2 = pixiApp.screen.width, sh2 = pixiApp.screen.height;
        const camScale = Math.max(sh2 / m.segH, 0.5);
        mapLayer.scale.set(camScale);
        let cx = px.x - sw2 / camScale * camAnchorX(this);
        cx = Math.max(0, Math.min(m.totalW - sw2 / camScale, cx));
        s.cam += (cx - s.cam) * (1 - Math.exp(-dt * 6));
        mapLayer.position.set(-s.cam * camScale, 0);
        s.hero.zIndex = s.hero.y;
        // 小地图长条：视野框 + 玩家点每 6 帧刷新一次（弹窗隐藏时 renderMiniMap 自己会跳过）
        if (this.mapScene) this.mapScene.minimapCamera = { x: s.cam, viewW: sw2 / camScale, totalW: m.totalW };
        if ((s.mmTick = (s.mmTick || 0) + 1) % 6 === 0) this.renderMiniMap();
        // 关注目标随位置自动更新（2026-12-19 玩家 report：玩家站着不动 / 怪走开时，关注环和攻击按钮不会自己收）：
        // 每 6 帧重算一次（和迷你地图同频）；map.js::checkSceneMonsterCollision 在目标没变时不写 DOM，每帧成本只有 O(怪数) 距离计算
        if ((s.focusTick = (s.focusTick || 0) + 1) % 6 === 0
            && typeof this.checkSceneMonsterCollision === 'function'
            && !(this.transientState && this.transientState.battle && this.transientState.battle.inBattle)) {
            this.checkSceneMonsterCollision();
        }

        // ---- 地图敌人血条（不是 battle2d 的 updateHealthBars：那个刷的是战斗壳） ----
        this._qmapUpdateEnemyBars();
        // 敌人详情卡贴在怪的头顶：卡显示期间每帧跟一次（摄像机滚动 / 怪呼吸浮动都要跟）
        if (this._enemyCardShown && typeof this._positionEnemyCard === 'function') this._positionEnemyCard();
        // 双剑攻击按钮跟在关注目标身旁（没有关注目标时 map.js 自己提前 return）
        if (typeof this._positionEnemyAttackButton === 'function') this._positionEnemyAttackButton();
        // 宗门悬浮标跟地图滚动 + 走近高亮
        this._qmapSyncSectLayer();
        // 宗门传送门（场景层 PIXI 物件）：幂等建门 + 动画驱动（非宗门图里面自己隐藏 + 跳过）
        if (typeof this._qmapSectGateSync === 'function') this._qmapSectGateSync();
    };

    // ==================== 敌人 ====================

    P.createPreGeneratedEnemies = function () {
        const b3d = this.mapScene;
        b3d.enemies = [];
        b3d.obstacles = [];
        for (const [, e] of state.enemies) e.container.destroy({ children: true });
        state.enemies.clear();
        state.focus = null;

        const list = this.transientState.sceneMonsters || [];
        for (const info of list) this._qmapSpawnEnemy(info, true);   // 建场景：直接就位，不演出场动画
    };

    P._qmapSpawnEnemy = function (info, instant) {
        const b3d = this.mapScene;
        if (!b3d || !mapLayer || !state.mapper) return;
        if (state.enemies.has(info)) return;   // 以 info 对象为 key，同格多只怪互不覆盖

        const container = new PIXI.Container();
        const shadow = new PIXI.Graphics();
        const body = new PIXI.Container();
        container.addChild(shadow, body);
        // 头顶名字牌「名字 Lv.N」+ 血条：L2 ② 删掉了左下角敌人信息面板，地图上的怪必须自带名字。
        // 精英/BOSS 的辨识靠脚底光环 + 体型 + 立绘色调（见下方 aura）+ 名字颜色。
        const isBoss = !!info.isBoss, isElite = !!info.isElite;

        const bar = window.QBar.makeShell(0xff5252, isBoss ? 120 : isElite ? 100 : 80, { ghost: false, frame: 'map' });
        container.addChild(bar.node);
        const nameTag = makeNameTag(info);
        container.addChild(nameTag);
        // 关注环：玩家靠近（感知范围内最近的一只）时显示，map.js::showAttackConfirmation → _qmapSetFocusEnemy 驱动
        const focusRing = makeFocusRing();
        focusRing.y = 2;
        container.addChildAt(focusRing, 1);

        // 精英 / BOSS 的辨识度（不只靠放大）：
        //   精英：脚底金色光环（脉动）+ 立绘轻微暖色 tint
        //   BOSS：脚底紫金法阵（双层旋转环 + 外圈光晕）+ 立绘对比度/饱和度提升
        let aura = null;
        if (info.isBoss) aura = makeBossRing();
        else if (info.isElite) aura = makeEliteAura();
        if (aura) { aura.y = 2; container.addChildAt(aura, 1); }   // 在阴影之上、立绘之下

        mapLayer.addChild(container);

        const baseScale = info.isBoss ? 1.15 : info.isElite ? 0.8 : 0.6;
        const entry = {
            container, shadow, body, hpBar: bar, nameTag, focusRing, sprite: null, info, baseScale, aura,
            artUrl: ENEMY_ART[info.id] || null,                       // 立绘 URL：渲染循环按它查朝向表决定是否镜像
            phase: ((info.uid || 0) * 2.399963) % (Math.PI * 2),   // 呼吸相位按 uid 错开（黄金角），同屏怪不会同步起伏
            spawnT: instant ? 1 : 0,                                 // 出场进度 0→1：建场景时直接就位；跨段刷新出来的怪"起身"（不是凭空出现）
            fx: null                                                   // BOSS 周身粒子
        };
        state.enemies.set(info, entry);

        const shell = makeEnemyShell(info);
        b3d.enemies.push({ model: shell, info, active: true, healthBar: bar });

        // 立绘：预加载过就同步可用；没有（切图后 sceneMonsters 换了新怪、或图刚到）则按需加载，加载完替换占位
        const url = ENEMY_ART[info.id];
        const tex = url ? PIXI.Assets.get(url) : null;
        if (tex) {
            applyEnemySprite(entry, tex);
        } else {
            // 几何占位：Q 版圆球 + 眼睛，按精英/BOSS 换色
            const g = new PIXI.Graphics();
            const col = info.isBoss ? 0xab47bc : info.isElite ? 0xffb300 : 0x8d6e63;
            g.ellipse(0, -70, 62, 66).fill(col).stroke({ width: 7, color: 0x3e2723 });
            g.circle(-22, -80, 10).fill(0xffffff).stroke({ width: 4, color: 0x3e2723 });
            g.circle(22, -80, 10).fill(0xffffff).stroke({ width: 4, color: 0x3e2723 });
            g.circle(-20, -78, 4).fill(0x1b1b1b);
            g.circle(24, -78, 4).fill(0x1b1b1b);
            const ph = new PIXI.Container(); ph.addChild(g);
            ph._placeholder = true;
            body.addChild(ph);
            entry.sprite = ph;
            // 占位图高度 ~190px，给一个虚拟纹理尺寸供 animateMapScene 计算
            ph.texture = { width: 124, height: 190 };
            if (url) {
                loadTex(url).then(t => {
                    if (!t || !state.enemies.get(info) || entry.sprite !== ph || ph.destroyed) return;   // 期间被移除/已手动换图
                    applyEnemySprite(entry, t);
                });
            }
        }

        // 障碍推挤半径 = 立绘半宽（x 单位）：角色高 heroUnits = COLLISION_THRESHOLD / 0.8；立绘高 = heroUnits × baseScale，Q 版宽高比 ≈ 0.7
        // 以前固定 0.6（3D 时代的小数值），玩家能直接穿过怪的身体
        const obstacleR = (b3d.COLLISION_THRESHOLD / 0.8) * baseScale * 0.35;
        this.registerObstacle(info.position.x, info.position.z, obstacleR, 'enemy', !!info.isFlying, info.position.y || 0);
    };

    // 给敌人贴立绘（替换占位）：BOSS 提饱和对比、精英暖色 tint
    function applyEnemySprite(entry, tex) {
        const sp = new PIXI.Sprite(tex);
        sp.anchor.set(0.5, 1);
        const info = entry.info;
        if (info.isBoss) {
            // BOSS：提升饱和度和对比度，在同种怪里一眼认出（ColorMatrixFilter 第二个参数是 multiply）
            const f = new PIXI.ColorMatrixFilter();
            f.saturate(0.35);
            f.brightness(0.08, true);
            f.contrast(0.15);
            sp.filters = [f];
        } else if (info.isElite) {
            sp.tint = 0xfff1dc;   // 精英：轻微暖色
        }
        if (entry.sprite && entry.sprite._placeholder) entry.sprite.destroy({ children: true });
        entry.body.addChild(sp);
        entry.sprite = sp;
        if (entry.fx) entry.body.addChild(entry.fx);   // 粒子保持在立绘之上（飘在身体前面）
    }

    // 旧接口名：map.js forceSpawnQuestBoss 调用。只在地图上用（战斗场景不调它），
    // Babylon 版 createEnemyGroup 已随 3D 地图删除。
    P.createEnemyGroup = function (info) {
        this._qmapSpawnEnemy(info);
        const e = state.enemies.get(info);
        return e ? this.mapScene.enemies.find(x => x.info === info)?.model : null;
    };

    // ==================== 血条 ====================
    // 地图敌人血条只在帧循环里刷（_qmapUpdateEnemyBars）。createHealthBar(s) / updateHealthBars 是战斗场景的方法，
    // 由 battle2d.js 定义、逻辑层（combatlogic / game / equipment / UIManager）调用 —— 这里不再覆盖它们。
    // （2026-12 之前 qmap 覆盖了这三个方法再按 hasMapScene 分派回 BATTLE_IMPL，靠脚本加载顺序捕获被覆盖的实现。）

    P._qmapUpdateEnemyBars = function () {
        for (const [, e] of state.enemies) {
            if (!e.info) continue;
            const r = e.info.maxHp > 0 ? e.info.hp / e.info.maxHp : 0;
            if (e.hpBar.ratio !== r) e.hpBar.setRatio(r);
        }
    };

    // 关注目标（玩家感知范围内最近的一只怪）：头顶名字牌放大高亮 + 脚底金色关注环。
    // map.js::showAttackConfirmation / clearEnemyInfo 调用；info 为 null / 已不在地图上 → 取消关注。
    // 按引用比对 sceneMonsters 里的 info 对象（state.enemies 以它为 key），找不到就不亮任何环。
    P._qmapSetFocusEnemy = function (info) {
        const e = (info && state.enemies.get(info)) || null;   // 不在地图上的 info 等同取消关注
        const prev = state.focus;
        if (prev === e) return false;
        if (prev && prev.focusRing) prev.focusRing.visible = false;
        state.focus = e || null;
        return true;
    };

    // ==================== 点击 / 键盘 ====================

    P.handleMouseClick = function () {
        const b3d = this.mapScene;
        if (!b3d.player) return;
        if (this.transientState.battle.inBattle) return;

        const now = Date.now();
        const isDoubleClick = (now - this.lastClickTime) < b3d.DOUBLE_CLICK_THRESHOLD;
        this.lastClickTime = now;
        if (!this.isFlying) this.movementMode = isDoubleClick ? 'run' : 'walk';

        const pick = b3d.scene.pick(b3d.scene.pointerX, b3d.scene.pointerY);
        if (pick.hit && pick.pickedPoint) {
            this.movePlayerTo(new Vec3(pick.pickedPoint.x, b3d.GROUND_Y, pick.pickedPoint.z));
        }
    };

    P.handleKeyPress = function (e) {
        // 战斗中的技能快捷键（唯一的键盘入口：game.js 的 keydown 监听调到这里，qmap 覆盖了原 3D 版）
        if (this.transientState.battle.inBattle) {
            const c = document.getElementById('attack-skills');
            if (c) {
                const buttons = c.querySelectorAll('button');
                const keyMap = { 'h': 0, 'j': 1, 'k': 2, 'l': 3, ';': 4 };
                const k = e.key.toLowerCase();
                if (keyMap.hasOwnProperty(k) && buttons[keyMap[k]]) { buttons[keyMap[k]].click(); e.preventDefault(); return; }
            }
            return;
        }
        const b3d = this.mapScene;
        if (!b3d || !b3d.player) return;

        if (this.moveAnimationId) { cancelAnimationFrame(this.moveAnimationId); this.moveAnimationId = null; this.isMoving = false; }

        const speed = this.isFlying ? b3d.FLY_SPEED : this.movementMode === 'run' ? b3d.RUN_SPEED : b3d.WALK_SPEED;
        const B = b3d.PLAYER_BOUNDARY;
        let dx = 0, dz = 0;
        switch (e.key) {
            case 'w': case 'W': case 'ArrowUp': dz -= speed; break;
            case 's': case 'S': case 'ArrowDown': dz += speed; break;
            case 'a': case 'A': case 'ArrowLeft': dx -= speed; break;
            case 'd': case 'D': case 'ArrowRight': dx += speed; break;
            case 'q': case 'Q': if (this.isFlying) { this.flyKeys.q = true; e.preventDefault(); } break;
            case 'e': case 'E': if (this.isFlying) { this.flyKeys.e = true; e.preventDefault(); } break;
            case ' ': this.toggleFlight(); e.preventDefault(); break;
            case 'r': case 'R': this.refreshEnemies(); e.preventDefault(); break;
        }
        if (!dx && !dz) return;
        e.preventDefault();
        this.isMoving = true;
        if (this.moveTimer) clearTimeout(this.moveTimer);
        this.moveTimer = setTimeout(() => { this.isMoving = false; }, 300);

        const pos = b3d.player.position;
        const nx = Math.max(-B, Math.min(B, pos.x + dx));
        const nz = Math.max(-B, Math.min(B, pos.z + dz));
        const valid = this.getValidPosition(nx, nz);
        if (valid) {
            pos.x = valid.x; pos.z = valid.z;
            b3d.player.rotation.y = Math.atan2(dx, dz);
        }
    };

    P.toggleFlight = function () {
        if (this.transientState.battle.inBattle) return;
        if (!this.mapScene || !this.mapScene.player) return;
        this.isFlying = !this.isFlying;
        this.flyHeight = 0;
        this.movementMode = this.isFlying ? 'fly' : 'walk';
        this.flyKeys = { q: false, e: false };
    };

})();
