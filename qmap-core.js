// qmap-core.js — 2D Q 版地图渲染层·核心（Pixi 单例 / 坐标映射 / 场景入口）
// 由 qmap.js（1314 行单体，2026-12-29 TODO L107）拆分而来；行为零变化。
// 分工：本文件 = Pixi 单例 + 接缝常量 + 坐标映射 + 兼容壳 + 运行时状态 + initMapScene / buildScene；
//       输入拾取 → qmap-input.js；宗门层 / 传送门 → qmap-sect.js；敌人 / 帧循环 → qmap-actors.js。
//
// 设计要点（沿自单体）：
//   1. 保持 this.mapScene 的字段形状：player.position.{x,y,z}（带 clone/add/copyFrom）、engine.dispose 等
//   2. 坐标系沿用 3D 语义：x 横向、z 纵深、y 高度；渲染层把 (x, z) 映射到卷轴像素
//   3. Pixi Application 是页面级单例；initMapScene 只重建 mapLayer
//   4. 10 张地图的 Q 版资源登记在 qart.js::MAP_ART；未登记的地图用 MAP_ART_FALLBACK 兜底 + console.warn
//   5. 战斗场景由 battle2d*.js 负责；资源表 / 立绘 URL 来自 qart.js，朝向 / 纹理缓存 / Vec3 来自 qfacing.js，
//      血条壳来自 qbar.js —— 本文件只负责地图渲染核心，不向 battle2d 暴露任何 window.__qmap* 全局
//
// 跨文件共享（原单体的模块闭包变量）：
//   共享状态走 window.QM 命名空间（照搬 battle2d.js 的 window.B2D 模式）：
//     QM.state       运行时状态（mapper/hero/enemies/cam/...）
//     QM.ensurePixi  Pixi Application 单例
//     QM.getLayer    当前 mapLayer（buildScene 建、dispose 销毁）
//     QM.hasMapScene 时序守卫
//     QM.camAnchorX  玩家屏幕锚点（input / actors 都要用）
//   本文件必须先于其余三个 qmap-*.js 加载（index.html 与 loadRealGame 的顺序契约有锁）。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined') return;

    const P = EndlessCultivationGame.prototype;

    // 资源表 / 立绘 URL 在 qart.js，朝向 / 纹理缓存 / Vec3 在 qfacing.js（与 battle2d*.js 共用同一份真相源）
    const QArt = window.QArt, QFacing = window.QFacing;
    if (!QArt || !QFacing) { console.error('[qmap] qart.js / qfacing.js 未加载（应排在 qmap*.js 之前）'); return; }
    const { MAP_ART, MAP_ART_FALLBACK, HERO_ART, ENEMY_ART } = QArt;
    const { artScaleX, loadTex, Vec3 } = QFacing;

    // ==================== 跨文件共享命名空间 ====================
    const QM = window.QM = window.QM || {};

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
    QM.ensurePixi = ensurePixi;

    // ==================== 接缝处理 ====================

    // 相邻段重叠像素；makeMapper / buildScene 按它算总宽和段间距。
    // 交叉淡化在资产侧做进纹理的 alpha（scripts/art/seam_fix.py：去边缘暗角 + 段间亮度对齐 + 接缝侧 alpha 渐变），
    // 运行时直接叠：重叠区 α = (1−t) + t = 1，无黑缝、无暗带。
    // 不能用 sprite.mask：PixiJS 8 的 mask 走 stencil（只看 alpha>0，不做渐变），v7「Sprite 当 mask 有软边」在 v8 不成立
    // （2026-12-20 实测：mask 纹理 alpha 0→255 正确，渲染出来仍是硬切——所以当年的交叉淡化从来没生效，才靠雾带盖接缝）
    const SEAM_OVERLAP = 240;
    QM.SEAM_OVERLAP = SEAM_OVERLAP;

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
    QM.makeMapper = makeMapper;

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
    QM.state = state;

    // 地图壳是否仍在（this.mapScene 只在地图场景里非 null，进战斗时被销毁）。
    // 用于异步回调（预加载 / ticker / 点击）里判断「期间有没有切场景」——这是时序守卫，与渲染风格无关。
    const hasMapScene = (game) => !!(game && game.mapScene);
    QM.hasMapScene = hasMapScene;

    // mapLayer 访问器（buildScene 建、dispose 销毁；input/sect/actors 只读）
    QM.getLayer = () => mapLayer;
    QM.getApp = () => pixiApp;

    // 玩家在屏幕上的水平锚点（0..1）：野外 0.42（前方留多一点，看怪）；宗门 0.5（建筑左右对称，居中）。
    // buildScene（core）与 animateMapScene 的摄像机段（actors）共用；原单体在宗门层段定义，拆分后归 core
    //（唯一真相源：宗门/野外分支都只是读 isSectMap，不依赖宗门层实现）
    function camAnchorX(game) {
        return typeof game.isSectMap === 'function' && game.isSectMap() ? 0.5 : 0.42;
    }
    QM.camAnchorX = camAnchorX;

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
    QM.makeEliteAura = makeEliteAura;

    // 头顶名字牌：「名字 Lv.N」白字 + 墨描边（Q 版贴纸字），颜色按 BOSS 金 / 精英黄 / 普通白。
    // §11 感知层（2026-12-23）：等级压制档位换色——warning 黄 / danger 红+⚠ / skull 红+☠（WoW 骷髅头语言）。
    // tier 由调用方算好挂在 info._threatTier（qmap 不持有 game 引用，玩家等级由 map.js 刷新时写入 info）。
    // 文字用页面 @font-face 的资源圆体（index.html 已 preload；Pixi Text 走 canvas 2D，字体已加载即可直接用）
    const NAME_FONT = '"Resource Han Rounded CN", "Microsoft YaHei", sans-serif';
    QM.NAME_FONT = NAME_FONT;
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
    QM.makeNameTag = makeNameTag;

    // 选中 / 关注目标的脚下指示环（金色双环，和精英光环区分：精英光环是常驻光晕，这个是细线环 + 脉动）
    function makeFocusRing() {
        const g = new PIXI.Graphics();
        g._kind = 'focusRing';
        g._baseScaleY = 0.3;
        g.visible = false;
        return g;
    }
    QM.makeFocusRing = makeFocusRing;
    function drawFocusRing(g, r, phase) {
        const k = 1 + Math.sin(phase * 4) * 0.05;   // 半径脉动 ±5%
        g.clear();
        g.circle(0, 0, r * k).stroke({ width: 7, color: 0x3e2723, alpha: 0.9 });   // 深色垫底（浅色雪地上金色才看得清）
        g.circle(0, 0, r * k).stroke({ width: 4, color: 0xffd54f, alpha: 1 });
        g.circle(0, 0, r * 0.72 * k).stroke({ width: 2, color: 0xffd54f, alpha: 0.7 });
    }
    QM.drawFocusRing = drawFocusRing;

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
    QM.makeBossRing = makeBossRing;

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
    QM.makeBossParticles = makeBossParticles;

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
    QM.updateBossParticles = updateBossParticles;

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
    QM.makeEnemyShell = makeEnemyShell;

    // 引擎壳：兼容 engine.dispose() / engine.resize()
    function makeEngineShell() {
        return {
            get isDisposed() { return !mapLayer; },
            resize() { if (pixiApp && pixiApp.renderer && pixiApp.resizeTo) pixiApp.resize(); },
            dispose() {
                if (mapLayer) { mapLayer.destroy({ children: true }); mapLayer = null; }
                // 宗门门引用清理由 qmap-sect.js 挂到 QM.clearSectGateFx（门物件挂在 mapLayer 里，随销毁一起没了）；
                // 顺序契约保证 sect 已加载（core 最先、其余随后），保守按存在性判
                if (typeof QM.clearSectGateFx === 'function') QM.clearSectGateFx();
                state.dustFx.length = 0;   // 尘土条目随 mapLayer 一起销毁：清列表（否则残留条目在新场景 ticker 里撞已销毁的 g → TypeError）
                state.enemies.clear();
                state.focus = null;
                state.hero = null;
            }
        };
    }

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
        if (typeof QM.clearSectGateFx === 'function') QM.clearSectGateFx();   // 旧门随旧 mapLayer 销毁：清引用，下一帧 sync 幂等重建（2026-12-25 退出秘境崩溃修复）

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

})();
