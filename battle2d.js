// battle2d.js — 2D Q 版战斗场景核心（PixiJS），替换原 Babylon 3D 战斗（battle3d.js / models.js / enemy-models.js）
//
// 设计要点（与 qmap.js 一致）：
//   1. 保持 this.battleScene 的句柄形状：player / enemy / battleEnemies[] / pet / engine.dispose() / isAttacking /
//      enemyDefeated / playerDefeated / playerStartX / enemyStartX / *HealthBar.scaling.x 等。
//      逻辑层（combatlogic.js / game.js / dungeon.js / petSystem.js）零改动，只是 position 的单位从 3D 世界单位变成像素。
//   2. 角色立绘直接复用地图的 Q 版资源：玩家 Images/qstyle/{gender}-{tier}-cut.webp，怪物按 ENEMY_ART[id]，
//      灵宠 Images/qstyle/pet-{typeId}-{stage}-cut.webp（立绘缺失时用品质色光团兜底，功能不受影响）。
//      资源表 / URL 计算 / 纹理缓存 / Vec3 都来自 qart.js，血条壳来自 qbar.js（与 qmap.js 共用同一份）。
//   3. 背景 = 怪物所在地图那一段的底图（压暗），弹窗标题显示地图名。
//   4. 动画用 requestAnimationFrame + Date.now() 推进（和原 battle3d 一致），回调时序不变：
//      hitCallback 在 ~45% 进度（玩家冲到敌人身上），endCallback 在 100%（回到原位后触发敌人反击）。
//   5. 飞行怪（enemyTypes[].flying）悬浮：立绘抬高、阴影缩小变淡、缓慢上下浮动。
//
// 特效 / 文字叠层分别在 battle2d-fx.js / battle2d-ui.js（共享 this.battleScene._b2dState）。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined') return;
    const P = EndlessCultivationGame.prototype;

    // 供特效 / 文字模块（battle2d-fx.js / battle2d-ui.js）复用：这是跨文件的正式接口，不是调试钩子
    const B2D = window.B2D = window.B2D || {};
    // 资源表 / 立绘 URL 来自 qart.js，朝向 / 纹理缓存 / Vec3 来自 qfacing.js，血条壳来自 qbar.js（与地图渲染共用同一份）
    const QArt = window.QArt, QFacing = window.QFacing, QBar = window.QBar;
    if (!QArt || !QFacing || !QBar) { console.error('[battle2d] qart.js / qfacing.js / qbar.js 未加载（应排在 battle2d.js 之前）'); return; }
    const Vec3 = B2D.Vec3 = QFacing.Vec3;
    B2D.state = (game) => game.battleScene && game.battleScene._b2dState;

    // ==================== 资源（委托 qart.js，这里只保留 battle2d 特有的） ====================

    B2D.heroUrl = QArt.heroUrl;
    B2D.enemyUrl = QArt.enemyUrl;
    B2D.stageOf = QArt.stageOf;
    B2D.petStage = function (petInfo) { return QArt.stageOf(petInfo && petInfo.level); };
    B2D.petUrl = QArt.petUrl;
    // 立绘朝向：AI 生成的图朝向不统一（一半朝左、一半朝右），qart.js 的 ART_FACING 表记录每张原图脸朝哪边。
    // 想让角色脸朝 dir（+1 右 / -1 左）时 scale.x 的符号由表决定；没有 url（剪影兜底，画的就是朝左）→ 保持原逻辑
    B2D.scaleXFor = function (a, dir) {
        if (!a || !a.artUrl) return dir;
        return QFacing.artScaleX(a.artUrl, dir);
    };
    B2D.petColor = function (petInfo) {
        const c = petInfo && petInfo.color;
        if (!c) return 0x4caf50;
        return ((Math.round(c.r * 255) << 16) | (Math.round(c.g * 255) << 8) | Math.round(c.b * 255)) >>> 0;
    };

    B2D.loadTex = QFacing.loadTex;
    B2D.peekTex = QFacing.peekTex;

    // 血条壳委托 qbar.js::makeShell（战斗条带残影 + scaling.x setter，默认就是这个形态）；常量保留给 tick 用
    B2D.GHOST_HOLD = QBar.GHOST_HOLD;
    B2D.GHOST_DRAIN = QBar.GHOST_DRAIN;
    // 底图加载失败时的纯色底（按地图类型取大地色），没有的用通用青灰
    B2D.FALLBACK_BG = {
        'xianxia-mountain': 0x4a5d73, 'xianxia-beach': 0x6b8fa3, 'xianxia-plains': 0x5f7a4a, 'xianxia-canyon': 0x8a5a3c,
        'xianxia-desert': 0xb89a62, 'xianxia-lake': 0x4f7a8a, 'xianxia-forest': 0x3f5e3a, 'xianxia-volcano': 0x5a3028,
        'xianxia-cave': 0x3a3640, 'xianxia-heaven': 0x8aa3c0
    };
    B2D.makeBarShell = function (color, width, opts) { return QBar.makeShell(color, width, opts); };

    // 角色壳：battleScene.player / enemy / battleEnemies[i] / pet。position 是像素坐标（y = 离地高度），动画只改它，每帧同步到 sprite
    B2D.makeActorShell = function (name) {
        return {
            _b2d: true, name,
            position: new Vec3(0, 0, 0),
            rotation: new Vec3(0, 0, 0),
            scaling: { x: 1, y: 1, z: 1 },
            metadata: {},
            dispose() {},
            getAbsolutePosition() { return this.position; }
        };
    };

    // ==================== 场景生命周期 ====================
    // （曾经这里有 _b2dWrapUseSkill：运行时 monkey-patch 逻辑层 useSkill 以在返回时刷血条。
    //   2026-12 拆分场景壳时收回 combatlogic.js —— useSkill 自己在结算后调 updateHealthBars()。）

    // 创建 2D 战斗场景（替代 battle3d.createBattleScene）
    P.createBattleScene = function (enemyInfo) {
        if (this.moveAnimationId) { cancelAnimationFrame(this.moveAnimationId); this.moveAnimationId = null; }
        if (this.movementInterval) { clearInterval(this.movementInterval); this.movementInterval = null; }
        if (this.moveTimer) { clearTimeout(this.moveTimer); this.moveTimer = null; }
        this.isMoving = false;

        // BGM（2026-12-22）：副本战斗播专属曲（herb_garden→forest 等，MapBgm.DUNGEON_BATTLE），其余随机池挑一首（连场避开上一首）。
        // 元素音量走 audio.js 的 bgmVolume 缩放；退出战斗由 restoreMapScene → mapBgm.playMap 切回地图章节曲。
        if (window.MapBgm) {
            if (!window.mapBgm) window.mapBgm = new MapBgm();
            // 注意：这里不能引用下面的 const dungeonId（L110 才声明，TDZ）——内联同样的表达式
            window.mapBgm.playBattle(((this.dungeon && this.dungeon.currentDungeon) || null));
        } else {
            this.audioSystem.playSound('battle-music');   // MapBgm 未加载（老缓存）→ 兜底旧行为
        }
        const battleModal = document.getElementById('battle-modal');
        if (battleModal) battleModal.classList.remove('hidden');
        this.transientState.battle.inBattle = true;

        // 卸掉之前的场景壳：地图壳（this.mapScene）或上一场战斗壳（this.battleScene）。
        // 拆分 battle3D 之后不再需要 _b2d / _qmap 标志来区分——两个属性就是两种壳。
        if (this.battleScene) this._b2dDestroy(this.battleScene);
        if (this.mapScene) { try { this.mapScene.engine.dispose(); } catch (e) { /* ignore */ } this.mapScene = null; }

        const container = document.getElementById('battle-scene-container');
        if (!container) { console.error('找不到 battle-scene-container'); return; }
        while (container.firstChild) container.removeChild(container.firstChild);

        // 标题：副本内显示秘境名，地图战斗显示所在地图名
        const titleEl = document.getElementById('battle-scene-title');
        const bg = this.metadata && this.metadata.mapBackgrounds ? this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex] : null;
        const dungeonId = (this.dungeon && this.dungeon.currentDungeon) || null;
        const dungeonCfg = dungeonId && this.metadata && this.metadata.resourceDungeons ? this.metadata.resourceDungeons[dungeonId] : null;
        if (titleEl) titleEl.textContent = (dungeonCfg && dungeonCfg.name) || (bg && bg.name) || '战斗';

        const eInfo = enemyInfo || this.transientState.enemy || null;
        const petInfo = (this.transientState.pets && this.transientState.pets[0]) || null;

        const b3d = this.battleScene = {
            _b2d: true, _qmap: false,
            engine: null, scene: null, canvas: null, container,
            player: null, enemy: null, battleEnemies: null, pet: null,
            playerHealthBar: null, playerEnergyBar: null, enemyHealthBar: null, enemyEnergyBar: null,
            petHealthBar: null, petEnergyBar: null, petAnimationGroups: null, petSkeleton: null,
            defenseShield: null, defenseEffect: null,
            particleSystems: [], obstacles: [],
            playerStartX: 0, enemyStartX: 0,
            isAttacking: false, isEnemyActing: false, isPlayerHitAnimating: false, isEnemyHitAnimating: false,
            enemyDefeated: false, playerDefeated: false, enemyIsFlying: false,
            sceneType: (bg && bg.type) || null, isSceneReady: false,
            dungeonId: dungeonId || null,
            dungeonDifficulty: (this.dungeon && this.dungeon.currentDifficulty) || null,
            _b2dState: {
                app: null, stage: null, root: null, bgLayer: null, actorLayer: null, fxLayer: null, flashLayer: null,
                actors: new Map(), effects: [], rafId: 0, running: false, disposed: false, lastT: 0,
                playerHome: null, enemyHome: null, petHome: null, enemySlots: [], G: null,
                shake: null, flash: null, disposer: [], bgSprite: null, bgSeg: 1, bgDim: null, bgFill: null, onReady: null,
                ground: null, particles: [], particleKind: null, particleRect: null, lastFrame: 0,
                freezeWin: null   // S8.1 hit-stop 冻结窗 { t0, dur }——战斗时钟 B2D.now 在窗内不走
            }
        };
        const st = b3d._b2dState;

        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'width:100%;height:100%;display:block;';
        container.appendChild(canvas);
        b3d.canvas = canvas; st.canvas = canvas;

        const app = new PIXI.Application();
        app.init({ canvas, resizeTo: container, background: '#0b0f14', antialias: true, autoStart: false }).then(() => {
            if (this.battleScene !== b3d) { app.destroy(true); return; }   // 期间已退出战斗
            b3d.engine = {
                _b2d: true,
                get isDisposed() { return st.disposed; },
                resize: () => { app.resize(); this._b2dLayout(b3d, app.renderer.width, app.renderer.height); },
                dispose: () => this._b2dDestroy(b3d)
            };
            b3d.scene = { _b2d: true };
            // 逻辑层有两种调用方式：this.highlightTarget(i) 和 this.battleScene.highlightTarget(i)
            b3d.highlightTarget = (i) => this.highlightTarget(i);
            b3d.removeEnemyModel = (i) => this.removeEnemyModel(i);
            st.app = app; st.stage = app.stage; st.root = new PIXI.Container();
            st.bgLayer = new PIXI.Container(); st.actorLayer = new PIXI.Container(); st.fxLayer = new PIXI.Container(); st.flashLayer = new PIXI.Container();
            st.root.addChild(st.bgLayer, st.actorLayer, st.fxLayer, st.flashLayer);
            app.stage.addChild(st.root);

            this._b2dLayout(b3d, app.renderer.width, app.renderer.height);
            const onResize = () => { if (this.battleScene === b3d) this._b2dLayout(b3d, app.renderer.width, app.renderer.height); };
            window.addEventListener('resize', onResize);
            st.disposer.push(() => window.removeEventListener('resize', onResize));

            const heroUrl = B2D.heroUrl(this);
            const eUrl = B2D.enemyUrl(eInfo);
            const pUrl = B2D.petUrl(petInfo);
            // S3：已装备的 4 个技能图标预热（projectile 模式拿图标当飞行物，动画要同步开始，不能等异步加载）。
            // 必须和立绘一起等：isSceneReady 早于图标到达 → 进战斗立刻放技能会退回 Graphics 替身（实机老号探针抓到的竞态）。
            // 单张失败不拖垮场景（loadTex 内部 catch → null，peekTex 读不到就退回替身）
            const iconUrls = B2D.equippedSkillIconUrls(this);
            // S4a：命中特效 4 张也一起等（灵宠 → 敌人 / 敌人 → 玩家每次命中都要同步建 Sprite）
            const hitFxUrls = B2D.HIT_FX_KEYS.map(k => QArt.fxUrl(k)).filter(Boolean);
            // S4b：已装备技能的 motion 默认层 + fxKey 专属层（第一次释放就是真图）
            const skillFxUrls = B2D.skillFxUrls(this);
            // S8-B：玩家姿势立绘 4 张一起预热（run/attack/cast/hit；缺图 loadTex 兜底 null，不拖垮场景）
            const poseUrls = B2D.HERO_POSE_ORDER.map(p => QArt.heroUrl(this, p));
            Promise.all([
                this._b2dLoadBg(b3d, eInfo),
                B2D.loadTex(heroUrl),
                eUrl ? B2D.loadTex(eUrl) : Promise.resolve(null),
                pUrl ? B2D.loadTex(pUrl) : Promise.resolve(null),
                Promise.all(iconUrls.map(u => B2D.loadTex(u))),
                Promise.all(hitFxUrls.map(u => B2D.loadTex(u))),
                Promise.all(skillFxUrls.map(u => B2D.loadTex(u))),
                Promise.all(poseUrls.map(u => B2D.loadTex(u)))
            ]).then(([, heroTex, enemyTex, petTex, , , , poseTexes]) => {
                if (this.battleScene !== b3d) return;
                // S8-B：姿势纹理表（姿势名 → 纹理；null = 缺图，通道静默降级）。idle 纹理记在 actor 上供还原
                st.heroPoseTex = {};
                B2D.HERO_POSE_ORDER.forEach((p, i) => { st.heroPoseTex[p] = poseTexes[i] || null; });
                const p = this._b2dAddActor(b3d, 'player', heroTex, { home: st.playerHome, facing: 1, artUrl: heroUrl, barColor: 0xff5252, energyColor: 0x42a5f5, barWidth: 150, tooltip: 'player' });
                p.idleTex = heroTex;   // S8-B：还原 idle 用（_b2dHeroRestorePose）
                b3d.player = p.shell;
                if (eInfo) {
                    const e = this._b2dAddEnemy(b3d, eInfo, enemyTex, 0);
                    b3d.enemy = e.shell;
                    b3d.enemyIsFlying = !!eInfo.isFlying;
                }
                if (petInfo) this._b2dAddPet(b3d, petInfo, petTex);
                this.createHealthBars();
                this.updateHealthBars();
                this._b2dAddParticles(b3d);
                st.running = true; st.lastT = Date.now(); st.lastFrame = st.lastT;
                const loop = () => { if (!st.running || this.battleScene !== b3d) return; this._b2dTick(b3d); st.rafId = requestAnimationFrame(loop); };
                st.rafId = requestAnimationFrame(loop);
                this._b2dFadeIn(b3d);
                b3d.isSceneReady = true;
                // 技能按钮（HTML 层）在场景就绪时生成，与原 battle3d 一致
                this._b2dBuildSkillButtons();
                if (typeof st.onReady === 'function') { const f = st.onReady; st.onReady = null; f(); }
            });
        });
    };

    P._b2dLoadBg = async function (b3d, eInfo) {
        const st = b3d._b2dState;
        // 怪物在地图哪一段（左/中/右），就用那一段底图。段号优先取逻辑层标好的 eInfo.zone（map.js::_placeZoneMonsters）；
        // 没有段号（副本敌人 / 旧存档）时按 x 三分，边界和 map.js::getZoneBounds 同源（SIZES.MAP_HALF_WIDTH），不写死数字
        const art = QArt.MAP_ART[b3d.sceneType];
        let seg = 1;
        if (eInfo && Number.isInteger(eInfo.zone) && eInfo.zone >= 0 && eInfo.zone <= 2) {
            seg = eInfo.zone;
        } else if (eInfo && eInfo.position && typeof eInfo.position.x === 'number') {
            // 没有段号就按 x 三分；边界走 map.js::zoneOfX（与 sizes.js / map.js 同源），没有 map.js 时按 SIZES 算
            if (typeof this.zoneOfX === 'function') {
                seg = this.zoneOfX(eInfo.position.x);
            } else {
                const B = (typeof SIZES !== 'undefined' && SIZES.MAP_HALF_WIDTH) || 117;
                seg = eInfo.position.x < -B / 3 ? 0 : eInfo.position.x > B / 3 ? 2 : 1;
            }
        }
        st.bgSeg = seg;
        // 副本战斗：优先用秘境场景图 dungeon-{秘境id}.webp（简单 / 普通 / 困难共用同一张，难度靠 tint 区分）
        let tex = b3d.dungeonId ? await B2D.loadTex(`Images/qstyle/dungeon-${b3d.dungeonId}.webp`) : null;
        if (!tex) tex = art ? await B2D.loadTex(art.segments[seg]) : null;
        if (!tex) tex = await B2D.loadTex('Images/qstyle/map-snow-1.webp');
        if (tex) {
            const sp = new PIXI.Sprite(tex);
            sp.anchor.set(0.5);
            if (b3d.dungeonId && b3d.dungeonDifficulty === 'hard') sp.tint = 0xffd9cf;
            else if (b3d.dungeonId && b3d.dungeonDifficulty === 'easy') sp.tint = 0xe8fff2;
            st.bgSprite = sp; st.bgLayer.addChild(sp);
        } else {
            // 断网 / 图片缺失：两张底图都没到。用按地图配色 Sky→大地的纯色底代替，战斗照常进行
            // （原来 new Sprite(null) 会抛 "reading 'texture'"，Promise.all 整个 reject，角色永远不出场）
            st.bgSprite = null;
            const fill = new PIXI.Graphics();
            const W = st.app ? st.app.renderer.width : 800, H = st.app ? st.app.renderer.height : 600;
            fill.rect(-W / 2 - 400, -H / 2 - 400, W + 800, H + 800).fill({ color: B2D.FALLBACK_BG[b3d.sceneType] || 0x2a3b4c });
            fill.position.set(W / 2, H / 2);
            st.bgFill = fill; st.bgLayer.addChild(fill);
        }
        const dim = new PIXI.Graphics();
        st.bgDim = dim; st.bgLayer.addChild(dim);
        this._b2dFitBg(b3d);
        this._b2dLayoutGround(b3d);          // 背景图是异步到的：重画地面，保证它压在背景图之上、角色之下
    };

    P._b2dFitBg = function (b3d) {
        const st = b3d._b2dState;
        if (!st.app || !st.bgSprite || !st.bgSprite.texture) return;
        const W = st.app.renderer.width, H = st.app.renderer.height, t = st.bgSprite.texture;
        const k = Math.max(W / t.width, H / t.height) * 1.06;   // 略放大：镜头晃动时不会露出边缘
        st.bgSprite.scale.set(k);
        st.bgSprite.position.set(W / 2, H / 2);
        // 画面压暗层：v2.0 全屏战斗后背景图本身就是场景，只轻微压暗让角色 / 飘字更突出（旧值 0.42 是白卡外壳时代的）
        st.bgDim.clear().rect(-W / 2 - 400, -H / 2 - 400, W + 800, H + 800).fill({ color: 0x000000, alpha: 0.18 });
        st.bgDim.position.set(W / 2, H / 2);
    };

    // 站位（像素）：玩家左、敌人右，灵宠紧贴玩家身前偏后（不挡玩家、不站画面中间）。
    // position.y 表示"离地高度"，脚底在 ground 线
    P._b2dLayout = function (b3d, W, H) {
        const st = b3d._b2dState;
        const ground = H * 0.84;
        st.G = { W, H, ground, scale: Math.max(0.55, Math.min(1.6, H / 620)) };
        st.playerHome = { x: W * 0.22, y: ground };
        st.enemyHome = { x: W * 0.74, y: ground };
        // 灵宠在玩家斜前方（更靠前景 → 略低），不挡玩家身体、不站画面中间
        st.petHome = { x: W * 0.30, y: ground + H * 0.06 };
        // 多敌人：扇形站位（最多 4 只），整体在右侧 58%~88%
        st.enemySlots = [
            { x: W * 0.66, y: ground + H * 0.02 },
            { x: W * 0.80, y: ground - H * 0.05 },
            { x: W * 0.60, y: ground - H * 0.13 },
            { x: W * 0.86, y: ground - H * 0.17 },
        ];
        b3d.playerStartX = st.playerHome.x;
        b3d.enemyStartX = st.enemyHome.x;
        this._b2dFitBg(b3d);
        this._b2dLayoutGround(b3d);
        if (st.particles) st.particleRect = { W, H };
        for (const [, a] of st.actors) this._b2dApplyLayout(b3d, a);
    };

    P._b2dApplyLayout = function (b3d, a) {
        const st = b3d._b2dState, G = st.G;
        if (!G || !a.sprite) return;
        // 角色高度按画布高度的比例定（与立绘原始像素无关）：普通 = 0.34H，BOSS 1.45×，精英 1.2×，灵宠 0.62×
        const h = G.H * 0.34 * (a.sizeMul || 1);
        const k = h / (a.texHeight || 900);
        a._k = k;
        a.sprite.scale.set(k * B2D.scaleXFor(a, a.facing || 1), k);
        a._baseScaleY = k;
        a.height = h;
        a.width = (a.texWidth || 900) * k;
        a.home = a.home || st.playerHome;
        a.baseY = a.home.y;
        // 飞行怪：整体抬高按基准身高（0.34H）算，不随 sizeMul 等比放大（否则 BOSS / 精英会飞到屏幕顶），阴影留在地面。
        // 壳的 position.y 用 3D 单位（1 单位 = 半个身高），与 tick 的换算一致
        a.unitY = h * 0.5;
        a.homeY_units = a.flying ? (G.H * 0.34 * 0.4) / a.unitY : 0;
        if (a.homeX === undefined) { a.homeX = a.home.x; a.homeY = a.homeY_units; }
        if (a.shell && !a.placed) { a.shell.position.set(a.homeX, a.homeY_units, 0); a.placed = true; }
        const sw = Math.max(18, a.width * 0.5 * (a.flying ? 0.6 : 1));
        a.shadow.clear();
        a.shadow.ellipse(0, 0, sw, sw * 0.22).fill({ color: 0x000000, alpha: a.flying ? 0.16 : 0.32 });
        a.shadow.position.set(a.home.x, a.home.y);
        if (a.shadow.parent !== st.actorLayer) { a.shadow.removeFromParent(); st.actorLayer.addChildAt(a.shadow, 0); }
        this._b2dPlaceBars(b3d, a);
    };

    // ==================== 氛围层：地面 + 环境粒子 ====================
    // 画面不再"角色贴在背景图上"：脚底下一条柔和的地面带（近处深、远处淡）+ 按地图类型飘的环境粒子
    B2D.PARTICLE_KIND = {
        snow:    { color: 0xffffff, size: [1.5, 3.2], vy: [18, 34], vx: [-10, 10], sway: 18, n: 46, alpha: 0.85 },
        sand:    { color: 0xe8d2a0, size: [1.2, 2.6], vy: [6, 14], vx: [40, 90], sway: 6, n: 40, alpha: 0.6 },
        ember:   { color: 0xffa64d, size: [1.4, 3], vy: [-30, -14], vx: [-8, 8], sway: 14, n: 36, alpha: 0.9 },
        leaf:    { color: 0x9ccc65, size: [2.5, 4.5], vy: [14, 26], vx: [12, 40], sway: 30, n: 26, alpha: 0.85 },
        firefly: { color: 0xfff2a8, size: [1.5, 2.8], vy: [-6, 6], vx: [-8, 8], sway: 40, n: 30, alpha: 0.9, blink: true },
        dust:    { color: 0xffffff, size: [1, 2], vy: [-5, 5], vx: [-6, 6], sway: 20, n: 24, alpha: 0.35, blink: true }
    };
    B2D.PARTICLE_BY_MAP = {
        'xianxia-mountain': 'snow', 'xianxia-forest': 'leaf', 'xianxia-lake': 'firefly', 'xianxia-desert': 'sand',
        'xianxia-cave': 'firefly', 'xianxia-heaven': 'dust', 'xianxia-volcano': 'ember', 'xianxia-beach': 'dust',
        'xianxia-plains': 'leaf', 'xianxia-canyon': 'sand'
    };
    B2D.particleKindFor = function (sceneType) {
        return B2D.PARTICLE_BY_MAP[sceneType] || 'dust';
    };

    P._b2dAddGround = function (b3d) {
        const st = b3d._b2dState;
        if (!st.app || st.ground) return;
        const W = st.app.renderer.width, H = st.app.renderer.height, G = st.G;
        const g = new PIXI.Graphics();
        // 远景雾带（地平线附近一抹淡色，让背景和地面有过渡）
        g.rect(-W / 2, G.ground - H * 0.22, W, H * 0.22).fill({ color: 0xdfe9e4, alpha: 0.05 });
        // 地面：从地平线上方一点开始到底部，由透明到深色（8 段阶梯模拟渐变，上边缘和背景图自然衔接，不切硬边）
        const top = G.ground - H * 0.10;
        const segs = 8, span = H * 0.5;
        for (let i = 0; i < segs; i++) {
            const a = Math.pow((i + 1) / segs, 1.6) * 0.34;
            g.rect(-W / 2, top + (span / segs) * i, W, span / segs + 1).fill({ color: 0x0c1a18, alpha: a });
        }
        // 地平线：一条很淡的亮线
        g.rect(-W / 2, G.ground - H * 0.02, W, 2).fill({ color: 0xffffff, alpha: 0.08 });
        g.position.set(W / 2, 0);
        st.ground = g;
        st.bgLayer.addChild(g);           // 背景之上、角色之下（bgDim 之后）
    };

    P._b2dLayoutGround = function (b3d) {
        const st = b3d._b2dState;
        if (!st.app) return;
        if (st.ground) { st.ground.destroy(); st.ground = null; }
        this._b2dAddGround(b3d);
    };

    P._b2dAddParticles = function (b3d) {
        const st = b3d._b2dState;
        if (!st.app) return;
        this._b2dClearParticles(b3d);
        const W = st.app.renderer.width, H = st.app.renderer.height;
        const kind = B2D.particleKindFor(b3d.sceneType);
        const cfg = B2D.PARTICLE_KIND[kind];
        st.particleKind = kind;
        st.particles = [];
        st.particleRect = { W, H };
        const rnd = (r) => r[0] + Math.random() * (r[1] - r[0]);
        for (let i = 0; i < cfg.n; i++) {
            const s = new PIXI.Graphics();
            const sz = rnd(cfg.size);
            if (kind === 'leaf') { s.ellipse(0, 0, sz * 1.6, sz * 0.8).fill({ color: cfg.color, alpha: cfg.alpha }); s.rotation = Math.random() * Math.PI; }
            else s.circle(0, 0, sz).fill({ color: cfg.color, alpha: cfg.alpha });
            s.position.set(Math.random() * W, Math.random() * H);
            st.particles.push({ g: s, vx: rnd(cfg.vx), vy: rnd(cfg.vy), sway: cfg.sway * (0.5 + Math.random()), phase: Math.random() * Math.PI * 2, alpha: cfg.alpha, blink: !!cfg.blink, rot: (Math.random() - 0.5) * 2 });
            st.actorLayer.addChild(s);      // 在角色层里、角色之上：飘在画面前景
        }
    };

    P._b2dClearParticles = function (b3d) {
        const st = b3d._b2dState;
        if (st.particles) for (const p of st.particles) { try { p.g.destroy(); } catch (_) { /* ignore */ } }
        st.particles = [];
    };

    P._b2dStepParticles = function (b3d, now, dt) {
        const st = b3d._b2dState;
        if (!st.particles || !st.particles.length || !st.particleRect) return;
        const { W, H } = st.particleRect;
        const t = now * 0.001;
        const d = Math.min(64, dt) / 16.67;       // 帧率无关：以 60fps 为基准
        for (const p of st.particles) {
            const g = p.g;
            g.x += (p.vx + Math.sin(t * 1.3 + p.phase) * p.sway) * d;
            g.y += p.vy * d;
            if (p.rot) g.rotation += p.rot * 0.02 * d;
            if (p.blink) g.alpha = p.alpha * (0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.2 + p.phase * 3)));
            // 出界 → 从另一边回来
            if (g.x < -12) g.x = W + 12; else if (g.x > W + 12) g.x = -12;
            if (g.y < -12) g.y = H + 12; else if (g.y > H + 12) g.y = -12;
        }
    };

    P._b2dPlaceBars = function (b3d, a) {
        // 血条 / 灵力条挂在角色头顶上方（条高 14 + 间隙），不能压住立绘的头顶（兜底剪影有耳朵）
        if (a.bar) { a.bar.node.y = -(a.height || 100) - 34; a.bar.node.x = 0; if (a.bar.ghost) a.bar.ghost.node.y = a.bar.node.y; }
        if (a.barE) { a.barE.node.y = -(a.height || 100) - 19; a.barE.node.x = 0; if (a.barE.ghost) a.barE.ghost.node.y = a.barE.node.y; }
    };

    // 加一个角色：container{ sprite(锚点脚底中心) + 血条 + 灵力条 }；阴影独立放在 actorLayer 底部
    P._b2dAddActor = function (b3d, kind, tex, opts) {
        const st = b3d._b2dState;
        const container = new PIXI.Container();
        const sprite = tex ? new PIXI.Sprite(tex) : new PIXI.Graphics().circle(0, -60, 50).fill(0x9e9e9e);
        if (tex) sprite.anchor.set(0.5, 1);
        container.addChild(sprite);
        st.actorLayer.addChild(container);
        const a = {
            kind, container, sprite, shadow: new PIXI.Graphics(),
            texWidth: tex ? tex.width : 120, texHeight: tex ? tex.height : 110,
            facing: opts.facing || 1, sizeMul: opts.sizeMul || 1, flying: !!opts.flying,
            artUrl: opts.artUrl || null,                                 // 立绘 URL → 查朝向表决定是否镜像
            flip: 0,                                                    // 记录当前朝向（+1 右 / -1 左），受击后退时朝向不变
            home: opts.home || null,
            shell: B2D.makeActorShell(kind), phase: Math.random() * Math.PI * 2,
            homeX: undefined, homeY: undefined, placed: false,
            bar: null, barE: null, hitAnim: null, baseTint: 0xffffff, spriteBaseY: 0, extraOffsetY: 0
        };
        if (opts.barColor !== undefined) a.bar = B2D.makeBarShell(opts.barColor, opts.barWidth || 90);
        if (opts.energyColor !== undefined) a.barE = B2D.makeBarShell(opts.energyColor, opts.barWidth || 90);
        if (a.bar) container.addChild(a.bar.node);
        if (a.barE) container.addChild(a.barE.node);
        // 残影白条：挂在主条之前（画在下面），位置跟主条一致
        for (const b of [a.bar, a.barE]) if (b && b.ghost) { container.addChildAt(b.ghost.node, container.children.indexOf(b.node)); b.ghost.node.y = b.node.y; }
        st.actors.set(a.shell, a);
        a.shell.metadata.actor = a;
        if (opts.tooltip) {
            sprite.eventMode = 'static';
            sprite.on('pointerover', () => this.showBattleTooltip(opts.tooltip));
            sprite.on('pointerout', () => this.hideBattleTooltip());
        }
        this._b2dApplyLayout(b3d, a);
        return a;
    };

    P._b2dAddEnemy = function (b3d, info, tex, slotIndex) {
        const st = b3d._b2dState;
        const isBoss = !!info.isBoss, isElite = !!info.isElite;
        const home = slotIndex > 0 ? st.enemySlots[slotIndex] : st.enemyHome;
        const a = this._b2dAddActor(b3d, 'enemy', tex, {
            home, facing: -1, sizeMul: isBoss ? 1.45 : isElite ? 1.2 : 1.0, flying: !!info.isFlying, artUrl: B2D.enemyUrl(info),
            barColor: 0xff5252, energyColor: 0x42a5f5, barWidth: isBoss ? 180 : 120, tooltip: 'enemy'
        });
        a.baseTint = isBoss ? 0xffe9a8 : isElite ? 0xfff1c4 : 0xffffff;
        a.tintNow = a.baseTint;
        a.sprite.tint = a.baseTint;
        a.info = info;
        a.shell.metadata.info = info;
        if (!tex) {
            // 没有立绘的敌人：画一只"妖兽剪影"兜底（身体 + 头 + 耳 + 眼 + 獠牙），按 BOSS / 精英 / 普通配色
            // 剪影自己就是画成朝左的 → 不镜像（artUrl 必须置空，否则 scaleXFor 仍按 ART_FACING 表镜像，加载失败的怪会背对玩家）
            a.facing = 1;
            a.artUrl = null;
            a.sprite.scale.set(a._k, a._k);
            const col = isBoss ? 0x8e3b8e : isElite ? 0x3f6fb5 : 0x6d7a4a;
            const g = new PIXI.Graphics();
            // 身体（椭圆）+ 头（圆）+ 耳朵（三角）
            g.ellipse(0, -46, 44, 38).fill({ color: col, alpha: 0.95 });
            g.circle(0, -96, 32).fill({ color: col, alpha: 0.95 });
            g.moveTo(-28, -116).lineTo(-16, -150).lineTo(-6, -120).closePath().fill(col);
            g.moveTo(28, -116).lineTo(16, -150).lineTo(6, -120).closePath().fill(col);
            // 眼睛（斜眼，凶）+ 瞳孔
            g.moveTo(-24, -104).lineTo(-6, -98).lineTo(-24, -92).closePath().fill(0xffffff);
            g.moveTo(24, -104).lineTo(6, -98).lineTo(24, -92).closePath().fill(0xffffff);
            g.circle(-16, -98, 4).fill(isBoss ? 0xffd54f : 0x222222);
            g.circle(16, -98, 4).fill(isBoss ? 0xffd54f : 0x222222);
            // 嘴 + 獠牙
            g.moveTo(-14, -80).quadraticCurveTo(0, -68, 14, -80).stroke({ width: 3, color: 0x222222 });
            g.moveTo(-10, -78).lineTo(-7, -68).lineTo(-4, -78).closePath().fill(0xffffff);
            g.moveTo(10, -78).lineTo(7, -68).lineTo(4, -78).closePath().fill(0xffffff);
            // 粗描边（Q 版国风）
            g.ellipse(0, -46, 44, 38).stroke({ width: 5, color: 0x2a2a2a, alpha: 0.85 });
            g.circle(0, -96, 32).stroke({ width: 5, color: 0x2a2a2a, alpha: 0.85 });
            if (isBoss) g.ellipse(0, -60, 60, 96).stroke({ width: 4, color: 0xffd54f, alpha: 0.7 });
            a.sprite.destroy();
            a.sprite = g; a.texWidth = 120; a.texHeight = 150;
            a.baseTint = a.tintNow = 0xffffff;   // 剪影已按品种配色，不再叠 BOSS 金色 tint
            a.container.addChildAt(g, 0);
            // 旧 sprite 上的 tooltip 事件要搬到新 Graphics 上
            g.eventMode = 'static';
            g.on('pointerover', () => this.showBattleTooltip('enemy'));
            g.on('pointerout', () => this.hideBattleTooltip());
            this._b2dApplyLayout(b3d, a);
        }
        if (isBoss) {    // BOSS 脚底紫金光晕
            const ring = new PIXI.Graphics();
            ring.ellipse(0, 0, a.width * 0.55, a.width * 0.16).fill({ color: 0x6a1b9a, alpha: 0.35 });
            ring.ellipse(0, 0, a.width * 0.42, a.width * 0.12).stroke({ width: 3, color: 0xffd54f, alpha: 0.9 });
            ring.position.set(home.x, home.y);
            a.ring = ring; st.actorLayer.addChildAt(ring, 0);
        }
        return a;
    };

    P._b2dAddPet = function (b3d, petInfo, tex) {
        const st = b3d._b2dState;
        // 血条颜色和玩家 / 敌人一致（红色）：之前是绿色，看起来像另一个阵营
        const a = this._b2dAddActor(b3d, 'pet', tex, { home: st.petHome, facing: 1, sizeMul: 0.62, artUrl: B2D.petUrl(petInfo), barColor: 0xff5252, energyColor: 0x42a5f5, barWidth: 90, tooltip: 'pet' });
        a.info = petInfo;
        if (!tex) {
            // 没立绘：品质色光团兜底（表情 + 外圈），功能不受影响
            const q = petInfo.quality || 0;
            const g = new PIXI.Graphics();
            const col = B2D.petColor(petInfo);
            g.circle(0, -50, 46).fill({ color: col, alpha: 0.9 });
            g.circle(-14, -62, 9).fill(0xffffff).circle(-14, -62, 4).fill(0x222222);
            g.circle(14, -62, 9).fill(0xffffff).circle(14, -62, 4).fill(0x222222);
            g.moveTo(-10, -40).quadraticCurveTo(0, -30, 10, -40).stroke({ width: 3, color: 0x222222 });
            g.circle(0, -50, 50).stroke({ width: 4, color: 0xffffff, alpha: 0.5 });
            if (q >= 2) g.circle(0, -50, 58).stroke({ width: 2, color: 0xffd54f, alpha: 0.9 });
            a.sprite.destroy();
            a.sprite = g; a.texWidth = 120; a.texHeight = 110;
            a.container.addChildAt(g, 0);
            this._b2dApplyLayout(b3d, a);
        }
        const q = petInfo.quality || 0;   // 品质光圈
        if (q >= 1) {
            const aura = new PIXI.Graphics();
            aura.ellipse(0, 0, 40, 12).stroke({ width: 3, color: q >= 3 ? 0xffd54f : q === 2 ? 0x64b5f6 : 0x81c784, alpha: 0.9 });
            aura.position.set(a.home.x, a.home.y);
            a.aura = aura; st.actorLayer.addChildAt(aura, 0);
        }
        b3d.pet = a.shell;
        return a;
    };

    // ==================== 帧循环 ====================

    P._b2dTick = function (b3d, nowArg) {
        const st = b3d._b2dState;
        if (!st.running) return;
        // S8.1 hit-stop：战斗时钟 = 墙钟，冻结窗内钉在冻结起点（时间不走），出窗后从墙钟扣掉冻结量——单调不回退
        const now = nowArg === undefined ? B2D.now(b3d) : nowArg;
        const dt = st.lastFrame ? Math.min(64, now - st.lastFrame) : 16.67;
        st.lastT = now; st.lastFrame = now;
        const t = now * 0.001;

        for (const [, a] of st.actors) {
            if (!a.sprite) continue;
            const sh = a.shell;
            // 血条残影：白条停留后慢慢追到新值
            if (a.bar) a.bar.stepGhost(now, dt);
            if (a.barE) a.barE.stepGhost(now, dt);
            // 敌人被击败：红条先扣到 0，白条追完后才隐藏（让玩家看清最后一击）
            if (b3d.enemyDefeated && sh === b3d.enemy && a.bar && a.bar.isVisible
                && (!a.bar.ghost || !a.bar.ghost.visible)) {
                a.bar.isVisible = false;
            }
            // 飞行怪悬浮（倒地后停止浮动）；地面怪轻微呼吸
            const falling = Math.abs(sh.rotation.z) > 0.01;
            const bob = (a.flying && !falling) ? Math.sin(t * 2.4 + a.phase) * (a.height || 100) * 0.03 : 0;
            // position.y 对外是 3D 语义（逻辑层胜负演出按 -= 1.5 "单位"下沉；飞行悬浮高度也是单位）：
            // 渲染时 1 单位 = 半个身高，这样 1.5 单位的下沉在视觉上就是倒地
            const unitY = (a.height || 100) * 0.5;
            a.container.position.set(sh.position.x, (a.baseY || 0) - sh.position.y * unitY + bob + (a.extraOffsetY || 0));
            // 倒地旋转（逻辑层 showXxxDefeatedAnimation 改 shell.rotation.z）：以脚底为轴
            if (a.sprite.rotation !== sh.rotation.z) a.sprite.rotation = sh.rotation.z;
            a.sprite.scale.y = (a._baseScaleY || 1) * (1 + Math.sin(t * 2.2 + a.phase) * (a.flying ? 0 : 0.02));   // S8.2：呼吸 ±2%（原 ±1.2%）——胸口起伏可读
            // S8.2 重心摆：待机时左右 ±0.5°（重心在两脚间缓慢转移，与呼吸反相——吸气挺身时微向一侧）
            if (!a.hitAnim && !a.fidget && !falling && !(a.flying)) {
                a.sprite.rotation = sh.rotation.z + Math.sin(t * 1.1 + a.phase) * 0.0087;
            }
            // S8.2 fidget：待机超 5s 触发一次随机小动作（掸尘 / 抖肩，600ms 单拱形摆动），播完清空——「活起来」的点睛
            if (!a.fidget && !a.hitAnim && !falling && sh.position.x === (a.homeX === undefined ? sh.position.x : a.homeX)) {
                if (a.idleSince === undefined) a.idleSince = now;
                if (now - a.idleSince > 5000) { a.fidget = { t0: now, dur: 600, dir: Math.random() < 0.5 ? 1 : -1 }; a.idleSince = now; }
            } else if (a.fidget === undefined || a.fidget === null) {
                a.idleSince = now;   // 动画 / 受击期间：重置待机计时
            }
            if (a.fidget) {
                const fp = (now - a.fidget.t0) / a.fidget.dur;
                if (fp >= 1) { a.fidget = null; a.sprite.rotation = sh.rotation.z; }
                else {
                    a.sprite.rotation = sh.rotation.z + a.fidget.dir * 0.06 * Math.sin(fp * Math.PI);
                    a.sprite.scale.y = (a._baseScaleY || 1) * (1 + Math.sin(fp * Math.PI) * 0.015);   // 小动作伴随轻微耸肩
                }
            }
            // S8.3 施法姿态通道：远程蓄力后仰 / 出手前倾（a.pose.rot 由动画 step 每帧写数据，tick 在这里统一应用——
            // 动画直接设 sprite.rotation 会被上面的壳同步 + 重心摆覆盖链吃掉）。受击 hitAnim 优先（后面 _b2dStepHit 再覆盖）。
            if (a.pose && !a.hitAnim) a.sprite.rotation = sh.rotation.z + a.pose.rot;
            if (a.shadow) {
                // 阴影留在地面；角色升得越高（飞行 / 跳跃）阴影越小
                const lift = sh.position.y * unitY + bob;
                const k = Math.max(0.6, 1 - lift / ((a.height || 100) * 3));
                a.shadow.scale.set(k, k);
                a.shadow.x = sh.position.x;
                a.shadow.y = a.home.y;
            }
            if (a.ring) a.ring.x = sh.position.x;
            if (a.hitAnim) this._b2dStepHit(now, a);
            this._b2dPlaceBars(b3d, a);
        }

        // 特效：按进度驱动（battle2d-fx.js 往 st.effects 里推 { g, t0, dur, update(p) }）
        for (let i = st.effects.length - 1; i >= 0; i--) {
            const e = st.effects[i];
            const p = Math.min(1, (now - e.t0) / e.dur);
            e.update(p, e);
            if (p >= 1) { this._b2dEndEffect(e); st.effects.splice(i, 1); }
        }
        // 环境粒子（雪 / 沙 / 火星 / 落叶 / 萤火 / 微尘）
        this._b2dStepParticles(b3d, now, dt);
        // 抖屏 / 闪光
        if (st.shake) {
            const p = Math.min(1, (now - st.shake.t0) / st.shake.dur);
            if (p >= 1) { st.root.position.set(0, 0); st.shake = null; }
            else {
                const k = (1 - p) * st.shake.amp;
                st.root.position.set((Math.random() * 2 - 1) * k, (Math.random() * 2 - 1) * k * 0.6);
            }
        }
        if (st.flash) {
            const p = Math.min(1, (now - st.flash.t0) / st.flash.dur);
            if (p >= 1) { st.flash.g.destroy(); st.flash = null; }
            else st.flash.g.alpha = (1 - p) * st.flash.a0;
        }
        if (st.app) st.app.render();
    };

    // ==================== S8-B 姿势贴图通道（battle-presentation.md §十八/十九） ====================
    // 玩家按事件换姿势立绘：attack（近战出手）/ cast（施法 + 远程蓄力）/ hit（受击），播完回 idle。
    // 缺姿势图（预热失败 / 旧包没有该图）→ 不换，通道静默降级（rotation 姿态通道照常工作，S8.3 行为不变）。
    // 各姿势图宽高比不同 → 换图后走 _b2dApplyLayout 重算 _k / 宽高 / 阴影 / 血条位（角色高度恒 0.34H，与原图像素无关）。
    B2D.HERO_POSE_ORDER = ['run', 'attack', 'cast', 'hit'];
    P._b2dHeroSwapTex = function (b3d, tex, poseName) {
        const a = b3d && b3d._b2dState && b3d._b2dState.actors.get(b3d.player);
        if (!a || !a.sprite || !tex) return false;
        if (a.poseName === poseName) return poseName != null;   // 同姿势重复换 = no-op（hit 连击 / cast 重叠场景）
        a.sprite.texture = tex;
        a.texWidth = tex.width; a.texHeight = tex.height;
        a.poseName = poseName;
        this._b2dApplyLayout(b3d, a);
        return true;
    };
    // 换到指定姿势：没图（null）→ false（保持当前贴图）
    P._b2dHeroPose = function (b3d, pose) {
        const t = b3d && b3d._b2dState && b3d._b2dState.heroPoseTex ? b3d._b2dState.heroPoseTex[pose] : null;
        return t ? this._b2dHeroSwapTex(b3d, t, pose) : false;
    };
    // 回 idle：本来就在 idle（poseName = null，比如姿势图缺没换过）→ no-op
    P._b2dHeroRestorePose = function (b3d) {
        const st = b3d && b3d._b2dState;
        const a = st && st.actors.get(b3d.player);
        if (!a || !a.poseName || !a.idleTex) return false;
        return this._b2dHeroSwapTex(b3d, a.idleTex, null);
    };

    // 受击：后退 / 晃动 / 闪白。类型由 _b2dHit 决定
    P._b2dHit = function (a, kind, opts) {
        // S8.4d quick 短版受击晃动（140ms / 半幅）：连斩第 2/3 刀用——380ms 全幅晃动三次完全重叠，拍与拍糊成一团；
        // v3.8 分级顿帧后 quick 升 220ms 中幅（90ms 冻结窗内画面停住、出窗后还要读得出反应——140ms 太短）；
        // 缺省（结算链 / 玩家受击）走旧 380ms 全幅，行为不变
        const quick = !!(opts && opts.quick);
        // v3.10：t0 锚战斗钟（tick 用 B2D.now 步进 hitAnim——墙钟锚在顿帧后起步为负，晃动先反向再回弹 = 「动作奇怪」的另一半）
        a.hitAnim = { t0: B2D.now(this.battleScene), dur: quick ? 220 : 380, kind, dx: (kind === 'enemy' ? 1 : -1) * (quick ? 13 : 22), tilt: (kind === 'enemy' ? 1 : -1) * (quick ? 0.11 : 0.18) };
        if (a.sprite) a.sprite.tint = 0xffffff;
        if (a.kind === 'player') this._b2dHeroPose(this.battleScene, 'hit');   // S8-B：玩家受击切 hit 姿势（_b2dStepHit 结束还原）
        if (a.kind === 'enemy') this.battleScene.isEnemyHitAnimating = true; else this.battleScene.isPlayerHitAnimating = true;
    };
    P._b2dStepHit = function (now, a) {
        const hp = a.hitAnim;
        const p = Math.min(1, (now - hp.t0) / hp.dur);
        if (p >= 1) {
            a.hitAnim = null; a.sprite.x = 0; a.sprite.tint = a.tintNow || a.baseTint;
            // S8.2：恢复布局基准（squash & stretch 或镜像修正）——乘 B2D.scaleXFor(a, …) 而不是裸 facing：
            // L 登记的图（enemy-xuelang、female-3 run/attack）要镜像朝右时 scale.x 是负的，恢复成 _k×facing 会瞬间翻面
            if (a._k && a.sprite) a.sprite.scale.x = a._k * B2D.scaleXFor(a, a.facing || 1);
            // 旋转交还给壳（胜负演出的倒地旋转可能正在进行，不能在这里清零）
            a.sprite.rotation = a.shell.rotation.z;
            if (a.kind === 'enemy') this.battleScene.isEnemyHitAnimating = false; else this.battleScene.isPlayerHitAnimating = false;
            if (a.kind === 'player') this._b2dHeroRestorePose(this.battleScene);   // S8-B：hit 姿势播完回 idle（姿势缺图时 no-op）
            return;
        }
        a.sprite.x = hp.dx * Math.sin(p * Math.PI);
        // 受击晃动叠加在壳的倒地旋转之上
        a.sprite.rotation = a.shell.rotation.z + (hp.dx > 0 ? 1 : -1) * 0.12 * Math.sin(p * Math.PI * 2) * (1 - p);
        // S8.2 受击后仰：向受击方向大幅倾斜，先仰后缓慢回正（sin(p·π) 单拱形，0.18 rad ≈ 10°）
        a.sprite.rotation = a.shell.rotation.z + hp.tilt * Math.sin(p * Math.PI);
        if (p > 0.25) a.sprite.tint = a.tintNow || a.baseTint;
    };

    P._b2dEndEffect = function (e) {
        if (e.g) { try { e.g.destroy(); } catch (_) { /* ignore */ } }
        if (e.parts) e.parts.forEach(g => { try { g.destroy(); } catch (_) { /* ignore */ } });
        if (e.onEnd) e.onEnd();
    };

    P._b2dFadeIn = function (b3d) {
        const st = b3d._b2dState;
        st.root.alpha = 0;
        const t0 = Date.now(), dur = 500;
        const step = () => {
            if (this.battleScene !== b3d || !st.running) return;
            const p = Math.min(1, (Date.now() - t0) / dur);
            st.root.alpha = p;
            if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    };

    P._b2dDestroy = function (b3d) {
        const st = b3d && b3d._b2dState;
        if (!st || st.disposed) return;
        st.disposed = true; st.running = false;
        cancelAnimationFrame(st.rafId);
        st.disposer.forEach(f => { try { f(); } catch (_) { /* ignore */ } });
        this._b2dClearParticles(b3d);
        // 血条壳显式销毁（真实 PIXI 下 app.destroy 会连带销毁，这里保证假环境 / 句柄残留时也干净）
        for (const [, a] of st.actors) for (const b of [a.bar, a.barE]) if (b && !b.node.destroyed) b.dispose();
        if (st.app) { try { st.app.destroy(true); } catch (_) { /* ignore */ } }
        st.actors.clear(); st.effects.length = 0;
        if (st.canvas && st.canvas.parentNode) st.canvas.parentNode.removeChild(st.canvas);
        if (this.battleScene === b3d) this.battleScene = null;
    };

    // ==================== 动画（接口与时序和原 battle3d.js 完全一致） ====================

    // 角色在画布上的像素位置（特效 / 伤害数字用）。y 取躯干高度（脚底上方 0.55 身高）
    B2D.actorPos = function (game, target) {
        const st = B2D.state(game);
        if (!st) return { x: 0, y: 0 };
        const a = target && st.actors.get(target._b2d ? target : (target.metadata && target.metadata.actor) ? target : null);
        const actor = a || (target && target.metadata && target.metadata.actor) || (target && target._b2d ? st.actors.get(target) : null);
        if (!actor || !actor.sprite) return { x: 0, y: 0 };
        return { x: actor.container.x, y: actor.container.y - (actor.height || 100) * 0.55 };
    };

    // 通用"冲向目标再回来"的时间线：0→45% 冲过去（hit 回调），45%→100% 回来（end 回调）
    // S8.2 程序动画：先蓄后发——预备回拉（0~8%，向后拉 ≤12px）→ 带过冲的冲程（8%~100%，越过目标点 8% 再弹回，
    // easeOutCubic 出手 + easeOutBack 收招）。hit 帧仍在 45%（回调时序契约不变）；tilt 参数保留（rotation.z 由调用方每帧覆盖）
    function rushTimeline(shell, fromX, toX, progress, tilt) {
        const range = toX - fromX;
        if (progress < 0.12) {
            // 预备回拉：向后拉最多 12px（快拉慢停）
            shell.position.x = fromX - Math.sin(progress / 0.12 * Math.PI / 2) * 12;
            return shell.position.x;
        }
        const q = (progress - 0.12) / 0.88;            // 归一 0~1
        if (q < 0.5) {
            // 冲程前半：快出 + 冲过头（峰值 108% 出现在 q=0.5 = progress 0.54）
            const e = 1 - Math.pow(1 - q * 2, 3);           // easeOutCubic 0→1
            shell.position.x = fromX + range * (e * (1.08 - q * 2 * 0.08));   // 线性回收过冲量，峰值=108%
            shell.rotation.z = -Math.sin(progress * Math.PI) * 0.12;
        } else {
            // 冲程后半：从 108% 弹回 0（easeOutBack——回弹收招，中段会小幅越过 0 再归零）
            const r = (q - 0.5) * 2;
            shell.position.x = fromX + range * (1.08 * (1 - easeOutBack(r)));
            shell.rotation.z = -Math.sin(progress * Math.PI) * 0.12;
        }
        return shell.position.x;
    }

    // S8.2：easeOutBack（过冲回弹曲线，s 参数调过冲幅度——1.70158 是经典值）
    function easeOutBack(x) {
        const c1 = 1.70158, c3 = c1 + 1;
        const x1 = x - 1;
        return 1 + c3 * x1 * x1 * x1 + c1 * x1 * x1;
    }

    // S8.2：冲刺拉伸通道——返回当前 progress 下的 scale.x 倍率（峰值 1.08 在过冲峰值附近，收招归 1）。
    // 主循环每帧 sprite.scale.x = _k × face × rushStretch(progress)；布局 / 受击 / 布局重排都以其为临时覆盖。
    function rushStretch(progress) {
        if (progress === undefined) return 1;
        if (progress < 0.12) return 0.94 + (progress / 0.12) * 0.06;      // 预备段压扁蓄力（0.94→1）
        const q = (progress - 0.12) / 0.88;
        if (q < 0.5) return 1 + q * 2 * 0.08;                             // 冲程前半 1→1.08
        const r = (q - 0.5) * 2;
        return 1.08 - r * 0.08;                                            // 后半 1.08→1
    }

    P.playAttackAnimation = function (hitCallback, endCallback, opts) {
        const b3d = this.battleScene;
        if (!b3d || !b3d.player || !b3d.enemy) return;   // 场景中途被销毁（_b2dDestroy 置 null）→ 不播
        if (b3d.isAttacking) return;   // 动画进行中忽略新操作（不执行任何回调，防止位置偏移）
        b3d.isAttacking = true;
        this._b2dHeroPose(b3d, 'attack');   // S8-B：近战出手切 attack 姿势（收尾还原）
        const player = b3d.player, enemy = b3d.enemy;
        const originalX = player.position.x;
        const attackRange = (enemy.position.x - originalX) * 0.72;   // 冲到敌人身前，不穿过
        const startTime = Date.now(), animationDuration = 500;
        const o = opts || {};
        let hitFired = false, trailT = 0, s8ScaleActive = false;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            rushTimeline(player, originalX, originalX + attackRange, progress, -Math.sin(progress * Math.PI) * 0.12);
            // S8.2 squash & stretch：冲刺拉伸 scale.x（镜像语义：乘 scaleXFor 而非裸 facing——L 登记的姿势图如 female-3-attack 要镜像）
            {
                const pa = b3d._b2dState && b3d._b2dState.actors.get(player);
                if (pa && pa.sprite && pa._k) {
                    pa.sprite.scale.x = pa._k * B2D.scaleXFor(pa, pa.facing || 1) * rushStretch(progress);
                    s8ScaleActive = true;
                }
            }
            // S7：冲程 30%~70% 每 28ms 一次拖尾（和技能冲刺同一语汇）
            if (progress > 0.3 && progress < 0.7 && Date.now() - trailT > 28) {
                trailT = Date.now();
                this._b2dTrail(b3d, player.position.x, B2D.ATTACK_TRAIL_COLOR, false);
            }
            // S7：命中帧 fx-slash（青白 tint）；暴击再叠 fx-ring（金）——普攻命中不再裸奔
            if (!hitFired && progress >= 0.45) {
                hitFired = true;
                const ea = b3d._b2dState && b3d._b2dState.actors.get(enemy);
                if (ea) {
                    const tp = B2D.torso(ea);
                    this.spawnFx(b3d, 'fx-slash', tp.x, tp.y, { tint: B2D.ATTACK_FX_TINT, scale: Math.max(0.7, (ea.width || 60) / 180), rot: (Math.random() - 0.5) * 1.2, dur: 260, grow: 1.35 });
                    if (o.crit === true) this.spawnFx(b3d, 'fx-ring', tp.x, tp.y, { tint: 0xffd54f, scale: 0.9, dur: 320, grow: 1.8, alpha: 0.95 });
                    // S8.1：命中包（火花 + 尘环 + 抖屏 + 定格 + 双层光圈）；暴击 big 档
                    this._b2dImpactPack(b3d, tp.x, tp.y, { col: B2D.ATTACK_FX_TINT, big: o.crit === true, groundY: ea.baseY });
                }
                this._b2dFireHit(b3d, hitCallback);
            }
            if (progress < 1) requestAnimationFrame(step);
            else {
                player.position.x = originalX; player.rotation.z = 0; b3d.isAttacking = false;
                if (s8ScaleActive) { const pa = b3d._b2dState && b3d._b2dState.actors.get(player); if (pa && pa.sprite && pa._k) pa.sprite.scale.x = pa._k * B2D.scaleXFor(pa, pa.facing || 1); }   // 乘 scaleXFor：L 图镜像修正（与 _b2dStepHit 同款修复）
                this._b2dHeroRestorePose(b3d);   // S8-B：attack 姿势播完回 idle
                if (endCallback) endCallback();
            }
        };
        requestAnimationFrame(step);
        this.audioSystem.playSound('attack-sound', 1, 200);
    };

    P.playSkillAttackAnimation = function (isLuckyStrike = false, skillColor = { r: 0, g: 0.5, b: 1 }, hitCallback, endCallback) {
        const b3d = this.battleScene;
        if (!b3d || !b3d.player || !b3d.enemy) return;
        if (b3d.isAttacking) return;
        b3d.isAttacking = true;
        this._b2dHeroPose(b3d, 'attack');   // S8-B：近战技能切 attack 姿势（收尾还原）
        const player = b3d.player, enemy = b3d.enemy;
        const originalX = player.position.x;
        const attackRange = (enemy.position.x - originalX) * 0.72;
        const startTime = Date.now(), animationDuration = 800;
        let hitFired = false, trailT = 0;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            // 冲刺时身体前倾（比普攻更明显）
            rushTimeline(player, originalX, originalX + attackRange, progress, -Math.sin(progress * Math.PI) * 0.35);
            // 冲刺路径上留残影/灵气拖尾（30%-70%）
            if (progress > 0.3 && progress < 0.7 && Date.now() - trailT > 28) {
                trailT = Date.now();
                this._b2dTrail(b3d, player.position.x, { r: skillColor.r, g: skillColor.g, b: skillColor.b }, isLuckyStrike);
            }
            if (!hitFired && progress >= 0.45) {
                hitFired = true;
                const ea = b3d._b2dState && b3d._b2dState.actors.get(enemy);
                if (ea) {
                    const tp = B2D.torso(ea);
                    this._b2dImpactPack(b3d, tp.x, tp.y, { col: B2D.rgbToInt(skillColor, 0x42a5f5), big: isLuckyStrike === true, groundY: ea.baseY });
                }
                this._b2dFireHit(b3d, hitCallback);
            }
            if (progress < 1) requestAnimationFrame(step);
            else {
                player.position.x = originalX; player.rotation.z = 0; b3d.isAttacking = false;
                this._b2dHeroRestorePose(b3d);   // S8-B：attack 姿势播完回 idle
                if (endCallback) endCallback();
            }
        };
        requestAnimationFrame(step);
    };

    // ==================== S3 六种运动模式（battle-presentation.md §一.1 / §二.4） ====================
    // 以前 24 个技能只有一种表现：冲过去再冲回来；18 个非伤害技能零表现。这里按 SKILL_FX[].motion 分发：
    //   projectile  玩家不动，技能图标当飞行物飞向敌人（重击 / 气刃斩 / 玄剑诀）
    //   rush-multi  冲到身前三连斩（紫焰掌 / 寂灭一击）
    //   sword-rain  满屏飞剑落向所有敌人（鸿蒙紫气）
    //   cast-*      玩家不出手，脚下 / 头顶起光效（playCastAnimation，18 个非伤害技能）
    // 回调契约不变：hit（结算）/ end（反击），combatlogic.js 只换调用名。没贴图时全部 Graphics（S4 叠贴图）。

    // ==================== S8.1 通用命中包（battle-presentation.md §十六） ====================
    // 打击感三件套：① B2D.now 战斗时钟（hit-stop 的实现底座）② _b2dHitStop 定格 ③ _b2dImpactPack 命中包。
    // 「统一打击语言」：近战普攻 / projectile / sword-rain / hitFx（灵宠 + 敌人）五条命中链路全部改调它。

    // 战斗时钟：冻结窗内钉在冻结起点（hit-stop 定格），出窗后 = 起点之后正常走墙钟——时间单调不回退。
    // 演出层读时间统一走它（effects 进度 / 动画 elapsed / 拖尾节拍）；墙钟仍用于登记 freeze 窗本身。
    // v3.8：窗记 { t0=登记时的战斗时刻, wall0=登记墙钟 }——连斩逐拍登记窗时战斗钟已落后墙钟，
    // 旧公式（t0=墙钟）会把战斗钟向前跳 = 上一拍刚生成的特效瞬间过期（三连斩分级顿帧实测踩中）。
    // v3.10（用户「人物从后飘到屏幕外又漂回来 / 屏幕不对」）：**滞后是特性不是 bug**——战斗钟落后墙钟
    // 的量 = 累计顿帧（停顿语义要求出窗后钟连续前进、后续拍点顺延），**不能**出窗跳回墙钟（那会把
    // 停顿吞掉）。真正的病灶是「t0 锚墙钟、进度读战斗钟」的域错配：战斗钟每顿一次永久落后一截，
    // 下一个动画 elapsed 起步为负（≈ -累计顿帧）→ sin(负) = 玩家向后飘出屏再飘回；flash/shake 的
    // t0 墙钟、步进读落后钟 → 进度负 → alpha 超发、持续翻倍。修法 = 锚点统一战斗钟（见各调用点），
    // 本函数公式保持 v3.8 连续语义
    B2D.now = function (b3d) {
        const st = b3d && b3d._b2dState;
        if (!st) return Date.now();
        const w = st.freezeWin;
        if (!w) return Date.now();
        return w.t0 + Math.max(0, Date.now() - (w.wall0 + w.dur));
    };
    // hit-stop：登记一个冻结窗（多次命中顺延窗口），hit 回调在冻结**前**已发（伤害数字先出，画面再定格）。
    // v3.10：起点 = B2D.now（冻结中 = 窗起点（顺延不回跳）；窗已过期 = 连续战斗时刻（不跳变））——两种情况同一式
    P._b2dHitStop = function (b3d, dur) {
        const st = b3d && b3d._b2dState;
        if (!st || st.disposed) return;
        st.freezeWin = { t0: B2D.now(b3d), wall0: Date.now(), dur: dur || 70 };
    };

    // 命中包 = hit-stop 定格 70ms（`freeze:false` 可关）+ 火花（白线）+ 地面尘环 + 抖屏 + 双层光圈（外技能色 + 内白）。
    // opts: { col, big, groundY, sparks, dust, shake, freeze }。big = 暴击/重击档（11 火花 + 更大半径）；
    // groundY 提供时尘环贴地（否则以 y 为中心）；裁剪档供多落点场景（sword-rain 每敌一包，定格只登记一次窗口）。
    P._b2dImpactPack = function (b3d, x, y, opts) {
        const st = b3d && b3d._b2dState;
        if (!st) return;
        const o = opts || {};
        const col = o.col === undefined ? 0xffffff : o.col;
        const big = o.big === true;
        if (o.freeze !== false) this._b2dHitStop(b3d, 70);
        if (o.shake !== false) this.cameraShake(big ? 0.1 : 0.08, 160);
        if (o.sparks !== false) {
            const n = big ? 11 : 8;
            for (let i = 0; i < n; i++) {
                const ang = Math.random() * Math.PI * 2, len = (big ? 26 : 18) + Math.random() * 10;
                const g = new PIXI.Graphics();
                g.moveTo(0, 0).lineTo(len, 0).stroke({ width: big ? 3 : 2, color: 0xffffff, alpha: 0.95 });
                g.position.set(x, y);
                g.rotation = ang;
                const d = 240 + Math.random() * 120;
                const dx = Math.cos(ang), dy = Math.sin(ang), R = big ? 46 : 30;
                B2D.pushFx(b3d, g, d, (p) => {
                    g.alpha = 1 - p;
                    g.position.set(x + dx * p * R, y + dy * p * R + p * p * 24);   // + p²·24 = 火花受重力下坠
                    g.scale.set(1, 1 - p * 0.6);
                }, 'spark');
            }
        }
        if (o.dust !== false) {
            const gy = o.groundY === undefined ? y : o.groundY;
            const g = new PIXI.Graphics();
            g.position.set(x, gy);
            B2D.pushFx(b3d, g, 320, (p) => {
                g.clear();
                g.ellipse(0, 0, 8 + p * (big ? 36 : 24), (8 + p * (big ? 36 : 24)) * 0.32)
                 .stroke({ width: 2, color: 0xd7ccc8, alpha: 0.5 * (1 - p) });
                g.ellipse(0, 0, (8 + p * (big ? 36 : 24)) * 0.55, (8 + p * (big ? 36 : 24)) * 0.18)
                 .stroke({ width: 1, color: 0xffffff, alpha: 0.35 * (1 - p) });
            }, 'dust');
        }
        // 双层光圈：外层技能色 + 内层白——命中点的「能量释放」读感
        const rg = new PIXI.Graphics();
        rg.position.set(x, y);
        B2D.pushFx(b3d, rg, 300, (p) => {
            rg.clear();
            rg.circle(0, 0, 14 + p * (big ? 44 : 30)).stroke({ width: 3 * (1 - p) + 1, color: col, alpha: 0.85 * (1 - p) });
            rg.circle(0, 0, 7 + p * (big ? 24 : 16)).stroke({ width: 2 * (1 - p) + 1, color: 0xffffff, alpha: 0.9 * (1 - p) });
        }, 'ring');
    };

    // 往场景里放一个带标签的特效：g 进 fxLayer，update(progress) 每帧调，结束 destroy。标签供测试 / 调试识别
    // t0 用战斗时钟（B2D.now）登记：冻结窗内新放的特效进度从解冻才开始走（t0 与进度时钟同源，否则 p<0）
    B2D.pushFx = function (b3d, g, dur, update, tag) {
        const st = b3d && b3d._b2dState;
        if (!st || !g) return null;
        st.fxLayer.addChild(g);
        const e = { g, t0: B2D.now(b3d), dur, update };
        if (tag) e[tag] = true;
        st.effects.push(e);
        return e;
    };

    // {r,g,b} 0~1 → 0xRRGGBB
    B2D.rgbToInt = function (c, fallback) {
        if (!c || typeof c.r !== 'number') return fallback === undefined ? 0xffffff : fallback;
        return ((Math.round(c.r * 255) << 16) | (Math.round(c.g * 255) << 8) | Math.round(c.b * 255)) >>> 0;
    };

    // ---- S4a 命中特效（玩家：「宠物和敌人攻击没有特效」）：灵宠 → 敌人 fx-slash + 受击，敌人 → 玩家 fx-burst + 闪白 ----
    // 场景就绪时预热的 4 张命中贴图（其余 9 张按需）；qart.js::FX_ART 没有（旧文件）→ 空数组，spawnFx 全走 Graphics 替身
    B2D.HIT_FX_KEYS = ['fx-slash', 'fx-burst', 'fx-ring', 'fx-pillar'];
    B2D.fxUrl = function (key) { return (typeof QArt.fxUrl === 'function' ? QArt.fxUrl(key) : null); };
    // 躯干落点（和 _b2dSlash 同一公式）
    B2D.torso = function (a) { return { x: a.container.x, y: (a.baseY || 0) - (a.height || 100) * 0.55 }; };

    // 往场景里放一张光效贴图：有纹理 → Sprite（锚点居中）；没纹理 / key 未登记 → Graphics 光团替身（不返回 null，链路不断）。
    // opts: { tint, scale, dur(默认 300), rot, alpha(起始透明度，默认 1), grow(结束时的放大倍率，默认 1.25), hold(前多少 ms 保持不淡) }
    // 动画：淡出 + 轻微放大；dur 后销毁。已登记的 key 没纹理时顺手补加载（下一次命中就有真图）
    P.spawnFx = function (b3d, key, x, y, opts) {
        const st = b3d && b3d._b2dState;
        if (!st) return null;
        const o = opts || {};
        const dur = o.dur === undefined ? 300 : o.dur;
        const tint = o.tint === undefined ? 0xffffff : o.tint;
        const scale = o.scale === undefined ? 1 : o.scale;
        const url = B2D.fxUrl(key);
        const tex = url ? B2D.peekTex(url) : null;
        let g;
        if (tex) {
            g = new PIXI.Sprite(tex);
            g.anchor.set(0.5, 0.5);
            if (o.flipX) g.scale.x = -Math.abs(scale); else g.scale.set(scale, scale);
        } else {
            g = new PIXI.Graphics();
            const R = 44 * scale;
            g.circle(0, 0, R).fill({ color: tint, alpha: 0.35 })
             .circle(0, 0, R * 0.55).fill({ color: tint, alpha: 0.8 })
             .circle(0, 0, R * 0.25).fill({ color: 0xffffff, alpha: 0.95 })
             .moveTo(-R * 1.2, -R * 0.6).quadraticCurveTo(0, R * 0.1, R * 1.2, -R * 0.6).stroke({ width: 3, color: 0xffffff, alpha: 0.9 })
             .moveTo(-R * 1.0, R * 0.8).quadraticCurveTo(0, R * 0.3, R * 1.0, R * 0.8).stroke({ width: 2, color: tint, alpha: 0.8 });
            g.scale.set(1, 1);
            if (url) B2D.loadTex(url);                                       // 没到 / 还在路上：补一次，下次命中用真图
        }
        g.position.set(x, y);
        g.tint = tint;
        if (o.rot) g.rotation = o.rot;
        g.alpha = o.alpha === undefined ? 1 : o.alpha;
        const hold = o.hold || 0, grow = o.grow === undefined ? 1.25 : o.grow;
        const s0x = g.scale.x, s0y = g.scale.y, a0 = g.alpha;
        const e = B2D.pushFx(b3d, g, dur, (p) => {
            const fade = hold > 0 ? Math.max(0, (p * dur - hold) / Math.max(1, dur - hold)) : p;
            g.alpha = a0 * (1 - fade);
            const k = 1 + (grow - 1) * p;
            g.scale.set(s0x * k, s0y * k);
        }, 'fx');
        if (e) e.key = key;
        return e;
    };

    // 命中特效统一出口。target = 被打的角色壳（b3d.enemy / battleEnemies[i] / b3d.player）；opts = { kind: 'pet' | 'enemy', crit, boss, tint }
    //   灵宠 → 敌人：fx-slash（灵宠色 tint）盖在躯干 + 敌人受击（_b2dHit enemy）；暴击再叠 fx-ring
    //   敌人 → 玩家：fx-burst 小尺寸红 tint（贴图原色是橙红，红 tint 乘法后仍偏红）+ 玩家闪白（_b2dHit player）；
    //                 BOSS 放大 1.4× + 抖屏；暴击再叠 fx-pillar 光柱（BOSS 暴击 = 三样全上）
    // 目标不在场景里（已死亡被移除 / 场景换了）→ 不抛不放
    P.hitFx = function (target, opts) {
        const b3d = this.battleScene;
        const st = b3d && b3d._b2dState;
        const a = st && target && st.actors.get(target);
        if (!a) return false;
        const o = opts || {};
        const tp = B2D.torso(a);
        if (o.kind === 'pet') {
            this.spawnFx(b3d, 'fx-slash', tp.x, tp.y, { tint: o.tint === undefined ? 0xffffff : o.tint, scale: Math.max(0.8, (a.width || 60) / 160), rot: (Math.random() - 0.5) * 1.2, dur: 260, grow: 1.35 });
            this._b2dHit(a, 'enemy');
            if (o.crit === true) this.spawnFx(b3d, 'fx-ring', tp.x, tp.y, { tint: o.tint === undefined ? 0xffd54f : o.tint, scale: 0.9, dur: 320, grow: 1.8, alpha: 0.95 });
            return true;
        }
        if (o.kind === 'enemy') {
            const boss = o.boss === true;
            this.spawnFx(b3d, 'fx-burst', tp.x, tp.y, { tint: 0xff5252, scale: boss ? 1.4 : 0.7, dur: boss ? 360 : 280, grow: boss ? 1.5 : 1.3 });
            this._b2dHit(a, 'player');
            if (boss && typeof this.cameraShake === 'function') this.cameraShake(0.12, 200);
            if (o.crit === true) this.spawnFx(b3d, 'fx-pillar', tp.x, tp.y, { tint: 0xff8a80, scale: boss ? 1.2 : 0.9, dur: 380, grow: 1.15, hold: 80 });
            return true;
        }
        return false;
    };

    // 解析攻击目标壳：优先 opts.target（多敌人时逻辑层传 battleEnemies[i]），否则 b3d.enemy / battleEnemies[0] / b3d.player
    B2D.attackTargetShell = function (b3d, explicit) {
        if (explicit) return explicit;
        if (!b3d) return null;
        if (b3d.enemy) return b3d.enemy;
        const list = b3d.battleEnemies;
        if (list && list.length) { for (const s of list) if (s) return s; }
        return b3d.player || null;
    };

    // ---- S4b 技能光效贴图（玩家：「不要只是简单的直来直去」）：每个技能 = motion 默认层 + fxKey 专属层 ----
    // 默认层：每种 motion 一张通用光效（A/B 层，tint 技能色），叠在 S3 的 Graphics 动画之上、不替换
    // 专属层：SkillFx.SKILL_FX[id].fxKey（C 层 6 张 + fx-pillar，画的是专属主体）→ 不 tint（0xffffff），只在命中 / 起手帧放一次
    // 挂点：torso = 躯干（B2D.torso 同一公式）/ head = 头顶 / feet = 脚底
    B2D.MOTION_FX = { projectile: 'fx-burst', 'rush-multi': 'fx-slash', 'sword-rain': 'fx-ring', 'cast-aura': 'fx-aura', 'cast-heal': 'fx-sparkle', 'cast-self': 'fx-array' };
    B2D.FX_ANCHORS = { thunder: 'torso', pillar: 'torso', wing: 'torso', clone: 'torso', lotus: 'head', 'fire-pillar': 'feet', taiji: 'feet' };
    B2D.fxKeyOf = function (fx) { return fx && typeof fx.fxKey === 'string' && fx.fxKey ? 'fx-' + fx.fxKey : null; };
    // 技能色解析（S4b 修 S3 遗留）：combatlogic.js 传的 color 是 skill.effectColor || {0,0.5,1}——数值表里没有 effectColor，
    // 所以 24 个技能的 Graphics / 贴图全是 fallback 蓝（6 个雷技能尤其明显）。这里把「fallback 蓝 / null」替换成 SkillFx.element 的元素色；
    // 显式传的其他色（灵宠色 / 测试 / 手工调用）照用。返回 {r,g,b} 或 null（调用方再给 motion 自己的默认）
    B2D.S3_FALLBACK_COLOR = { r: 0, g: 0.5, b: 1 };
    B2D.skillColor = function (color, fx) {
        const isFallback = !color || (color.r === 0 && color.g === 0.5 && color.b === 1);
        if (!isFallback) return color;
        return (fx && typeof B2D.elementRgb === 'function' && B2D.elementRgb(fx.element)) || null;
    };

    // 已装备技能会用到的光效贴图 URL（默认层 + 专属层，去重；没 skills / metadata → []）——createBattleScene 和图标一起预热，
    // 第一次释放就是真 Sprite 而不是 Graphics 替身
    B2D.skillFxUrls = function (game) {
        const ps = game && game.persistentState && game.persistentState.player;
        if (!ps || !ps.skills || !ps.skills.equipped || !game.metadata) return [];
        if (typeof SkillFx === 'undefined' || !SkillFx || typeof SkillFx.getSkillFx !== 'function') return [];
        const out = [];
        const push = (k) => { if (!k) return; const u = B2D.fxUrl(k); if (u && !out.includes(u)) out.push(u); };
        for (const skillType of ['attack', 'defense', 'recovery', 'special']) {
            const eq = B2D.equippedSkill ? B2D.equippedSkill(game, skillType) : null;
            const id = eq && eq.skillTree && eq.skillTree.baseImageId;
            if (id == null) continue;
            const sfx = SkillFx.getSkillFx(id);
            push(B2D.MOTION_FX[sfx.motion]);
            push(B2D.fxKeyOf(sfx));
        }
        return out;
    };

    // 按 actor 挂点放一张：anchor 缺省 torso；scale 缺省按角色身宽（图标 900 宽 → 敌人 / 玩家身宽的 ~0.9）；behind = 放到角色层下面（wing 背后）
    // 返回 spawnFx 的结果（null = 场景未就绪 / key 未登记）
    P._b2dSkillFx = function (b3d, key, a, anchor, opts) {
        if (!b3d || !a || !key) return null;
        const o = opts || {};
        const an = anchor || 'torso';
        const x = a.container.x, baseY = a.baseY || 0, h = a.height || 100;
        const y = an === 'feet' ? baseY : (an === 'head' ? baseY - h : baseY - h * 0.55);
        const scale = o.scale === undefined ? Math.max(0.6, (a.width || 60) / 160) : o.scale;
        const e = this.spawnFx(b3d, key, x, y, { tint: o.tint === undefined ? 0xffffff : o.tint, scale, dur: o.dur === undefined ? 450 : o.dur, grow: o.grow === undefined ? 1.15 : o.grow, rot: o.rot, alpha: o.alpha, hold: o.hold });
        if (e && o.behind) e.g.zIndex = -1;
        return e;
    };
    // 专属层：fx.fxKey → 按挂点表放一次。opts.tint 可选（S8.4d v3.4：鸿蒙紫气 pillar 染紫——贴图本色金、技能是紫雷）。
    // key 未登记 / 没挂点 → 不放
    P._b2dSkillFxOwn = function (b3d, fx, a, opts) {
        const key = B2D.fxKeyOf(fx);
        if (!key || !B2D.FX_ANCHORS[fx.fxKey]) return null;
        return this._b2dSkillFx(b3d, key, a, B2D.FX_ANCHORS[fx.fxKey], opts);
    };

    // 帧驱动的时间线：fn(progress) 每帧调用直到 progress ≥ 1；场景换了就停（不再调 fn / done）
    B2D.timeline = function (game, b3d, dur, fn, done) {
        const t0 = Date.now();
        const step = () => {
            if (game.battleScene !== b3d) return;
            const p = Math.min(1, (Date.now() - t0) / dur);
            fn(p);
            if (p < 1) requestAnimationFrame(step);
            else if (done) done();
        };
        requestAnimationFrame(step);
    };

    // 总入口：按 motion 分发。返回 false = 被忽略（动画进行中 / 场景未就绪且没有回调可兜底）
    // imageId：飞行物用的技能图标（combatlogic 传 skillTree.baseImageId；手工调用可写进 fx.imageId）
    P.playSkillAnimationByMotion = function (motion, fx, isCrit = false, color = null, onHit, onComplete, imageId) {
        const b3d = this.battleScene;
        if (!b3d || !b3d.player || !b3d.enemy || !b3d._b2d) {
            // 场景中途被销毁：结算不能被吞——同步回调（和 playPetAttackAnimation 的兜底一致）
            if (typeof onHit === 'function') this._b2dFireHit(b3d, onHit);
            if (typeof onComplete === 'function') onComplete();
            return false;
        }
        if (b3d.isAttacking) {
            // P1 修（2026-12-23）：动画进行中再来一发 → 播放保持被忽略（防止两个动画打架），但**结算不能被吞**。
            // 旧版直接 return false：此时冷却已登记、回合已推进、battle:skill 已发（音效已播），回调一吞伤害就凭空消失。
            // 与上面场景未就绪分支同一哲学：同步回调（结算兜底），返回 false = 没播动画。
            if (typeof onHit === 'function') this._b2dFireHit(b3d, onHit);
            if (typeof onComplete === 'function') onComplete();
            return false;
        }
        const iconId = imageId !== undefined && imageId !== null ? imageId : (fx && fx.imageId !== undefined ? fx.imageId : null);
        switch (motion) {
            case 'projectile':  return this._b2dMotionProjectile(b3d, fx, isCrit, color, onHit, onComplete, iconId);
            case 'rush-multi':  return this._b2dMotionRushMulti(b3d, fx, isCrit, color, onHit, onComplete);
            case 'sword-rain':  return this._b2dMotionSwordRain(b3d, fx, isCrit, color, onHit, onComplete);
            default:            this.playSkillAttackAnimation(isCrit, color || { r: 0, g: 0.5, b: 1 }, onHit, onComplete); return true;
        }
    };

    // 画一枚「剑形」光片（飞剑 / 投射物替身）：len 长、wid 宽，主色 col + 白芯
    B2D.swordShape = function (g, len, wid, col) {
        g.moveTo(-len / 2, 0).lineTo(0, -wid / 2).lineTo(len / 2, 0).lineTo(0, wid / 2).closePath().fill({ color: col, alpha: 0.9 });
        g.moveTo(-len / 2, 0).lineTo(0, -wid / 4).lineTo(len / 2, 0).lineTo(0, wid / 4).closePath().fill({ color: 0xffffff, alpha: 0.85 });
        return g;
    };

    // S8.4d v3.2 飞剑解剖形制（用户「1 太大 / 2 有点像刀还不是很像」）。
    // 剑 = 剑刃 + 护手 + 剑柄 + 剑首四件套；按 idiom 换形制——三把三种武器：
    //   heavy 巨剑：直刃双锋（六边形刃 + 白芯剑脊）+ 宽护手 + 长柄——v3.2 收细（刃宽 0.12→0.08L，全长 1.9→1.5×身宽）
    //   blade 柳叶刀：刀形三要素——脊背拱起、**刀尖下叩**（tip 低于脊峰）、单刃微弹；**圆盘护手**（刀的标志，
    //     区别于剑的十字护手）+ 血槽白线——v3.1 是对称叶形 + 矩形护手，读不出「刀」
    //   quick 短匕：直脊 + belly curve 弧刃单刃 + 宽护手 + 大圆剑首
    // 剑尖一律朝 +x（飞行方向）；剑柄向 -x 延伸（v3.1 修）。假 PIXI 无 arc——弧线一律 quadraticCurveTo 近似
    B2D.swordArt = function (g, L, idiom, col, lucky) {
        const main = lucky ? 0xffd54f : col;
        const bladeFrac = idiom === 'quick' ? 0.6 : idiom === 'blade' ? 0.82 : 0.74;
        const blade = L * bladeFrac, tipX = L / 2, guardX = tipX - blade;
        const wb = L * (idiom === 'quick' ? 0.13 : idiom === 'blade' ? 0.085 : 0.08);   // 刃宽基准（heavy v3.2 收细）
        if (idiom === 'blade') {
            // 柳叶刀（v3.3）：脊背一条连续弓形曲线拱起后**下叩到尖**（tip 低于脊根）+ 刃缘饱满弧收回刀根
            // → 根宽尖窄的单刃刀剪影（v3.2 双 quadratic 对称叶形还不够「刀」）；闭合竖边藏在圆盘护手后
            const tipY = wb * 0.35;
            g.moveTo(guardX, -wb * 0.5)                                        // 刀根（护手处最厚）
             .quadraticCurveTo(tipX - blade * 0.35, -wb * 1.6, tipX, tipY)     // 脊背：弓形拱起 → 下叩
             .quadraticCurveTo(tipX - blade * 0.5, wb * 0.9, guardX, wb * 0.5) // 刃缘：腹部饱满弧
             .closePath().fill({ color: main, alpha: 0.92 });
            // 血槽白线：平行脊背
            g.moveTo(tipX - blade * 0.15, tipY - wb * 0.3).quadraticCurveTo(tipX - blade * 0.4, -wb * 0.9, guardX + blade * 0.08, -wb * 0.28).stroke({ width: 1.5, color: 0xffffff, alpha: 0.75 });
        } else if (idiom === 'quick') {
            // 短匕：直脊（上缘直线）+ 弧刃（下缘 belly curve）——单刃刀读感
            g.moveTo(guardX, -wb / 2).lineTo(tipX, 0)
             .quadraticCurveTo(guardX + blade * 0.35, wb * 0.55, guardX, wb / 2)
             .closePath().fill({ color: main, alpha: 0.92 });
            g.moveTo(tipX, 0).lineTo(guardX + blade * 0.12, -wb * 0.18).stroke({ width: 2, color: 0xffffff, alpha: 0.8 });
        } else {
            // 巨剑：直刃双锋（六边形刃）+ 白芯剑脊
            g.moveTo(tipX, 0)
             .lineTo(tipX - blade * 0.32, -wb / 2)
             .lineTo(guardX, -wb / 2).lineTo(guardX, wb / 2)
             .lineTo(tipX - blade * 0.32, wb / 2)
             .closePath().fill({ color: main, alpha: 0.92 });
            g.moveTo(tipX, 0).lineTo(guardX, 0).stroke({ width: Math.max(2, wb * 0.16), color: 0xffffff, alpha: 0.75 });
        }
        // 护手：blade 用圆盘（刀的标志）；heavy/quick 用十字横条
        if (idiom === 'blade') {
            const gr = Math.max(5, wb * 0.95);
            g.circle(guardX, 0, gr).fill({ color: lucky ? 0xffe082 : 0xd7e3ea, alpha: 0.95 });
            g.circle(guardX, 0, gr * 0.55).fill({ color: 0x6d4c41, alpha: 0.9 });
        } else {
            const gw = wb * (idiom === 'heavy' ? 1.7 : 1.6), gh = Math.max(4, wb * 0.28);
            g.rect(guardX - gh / 2, -gw / 2, gh, gw).fill({ color: lucky ? 0xffe082 : 0xd7e3ea, alpha: 0.95 });
        }
        // 剑柄：从护手向 -x（柄在护手后面，不插进刃根）+ 剑首圆扣（柄末端）
        const handleLen = (L - blade) * 0.9, hw = Math.max(3, wb * 0.3);
        g.rect(guardX - (idiom === 'blade' ? wb * 0.95 : Math.max(4, wb * 0.28) / 2) - handleLen, -hw / 2, handleLen, hw).fill({ color: 0x6d4c41, alpha: 0.95 });
        g.circle(guardX - (idiom === 'blade' ? wb * 0.95 : Math.max(4, wb * 0.28) / 2) - handleLen, 0, Math.max(3, wb * (idiom === 'quick' ? 0.55 : idiom === 'blade' ? 0.5 : 0.4))).fill({ color: lucky ? 0xffd54f : 0xb0bec5, alpha: 0.95 });
        // v3.5 可选白描边（g._outline）：小尺寸弹体靠亮边读形（剑雨 96px 小剑用户「基本看不清楚」）
        if (g._outline) {
            const oc = g._outline;
            if (idiom === 'blade') {
                const tipY = wb * 0.35;
                g.moveTo(guardX, -wb * 0.5)
                 .quadraticCurveTo(tipX - blade * 0.35, -wb * 1.6, tipX, tipY)
                 .quadraticCurveTo(tipX - blade * 0.5, wb * 0.9, guardX, wb * 0.5)
                 .closePath().stroke({ width: 1.5, color: oc, alpha: 0.9 });
            } else if (idiom === 'quick') {
                g.moveTo(guardX, -wb / 2).lineTo(tipX, 0)
                 .quadraticCurveTo(guardX + blade * 0.35, wb * 0.55, guardX, wb / 2)
                 .closePath().stroke({ width: 1.5, color: oc, alpha: 0.9 });
            } else {
                g.moveTo(tipX, 0)
                 .lineTo(tipX - blade * 0.32, -wb / 2)
                 .lineTo(guardX, -wb / 2).lineTo(guardX, wb / 2)
                 .lineTo(tipX - blade * 0.32, wb / 2)
                 .closePath().stroke({ width: 1.5, color: oc, alpha: 0.9 });
            }
        }
        return g;
    };

    // 技能图标贴图：已到 → Sprite（锚点居中，缩放后见 _b2dMotionProjectile）；没加载 / 没到 / 失败 → null（调用方放 Graphics 替身）。
    // 图标在 createBattleScene 里预热（B2D.equippedSkillIconUrls），正常情况下第一次放技能就有
    P._b2dIconSprite = function (imageId) {
        if (imageId == null) return null;
        const url = QArt.skillUrl(imageId);
        const tex = B2D.peekTex(url);
        if (!tex) { B2D.loadTex(url); return null; }     // 顺手补加载（下次就有）
        const s = new PIXI.Sprite(tex);
        s.anchor.set(0.5, 0.5);
        return s;
    };

    // 已装备技能的图标 URL（去重；没有 skills / metadata → []）。B2D.equippedSkill 在 battle2d-ui.js（运行时已加载）
    B2D.equippedSkillIconUrls = function (game) {
        const ps = game && game.persistentState && game.persistentState.player;
        if (!ps || !ps.skills || !ps.skills.equipped || !game.metadata) return [];
        const out = [];
        for (const skillType of ['attack', 'defense', 'recovery', 'special']) {
            const eq = B2D.equippedSkill ? B2D.equippedSkill(game, skillType) : null;
            const id = eq && eq.skillTree && eq.skillTree.baseImageId;
            if (id != null && !out.includes(QArt.skillUrl(id))) out.push(QArt.skillUrl(id));
        }
        return out;
    };

    // ---- projectile：蓄力 400ms（玩家不动）→ 飞行物 400ms 飞向敌人躯干 → hit → 300ms 收尾 → end ----
    // P1 修（2026-12-23）：飞行物形状按 fx.projectileShape 分流——
    //   'sword' = 剑形剑气（Graphics，B2D.swordShape）：直线飞行 + 微幅正弦摆动，不旋转、拖尾更密。重击 / 气刃斩 / 玄剑诀——
    //           三者的 voiceLine 都是「剑气 / 刀气 / 飞剑」，旧版拿方形技能图标在空中转 2 圈，读不出「剑气」（玩家：「扔技能过去」观感的来源）。
    //   缺省   = 技能图标贴图（旧行为）：easeIn 飞行、旋转 2 圈、每 40ms 拖尾。测试（S3 projectile describe 块）锁这个契约。
    P._b2dMotionProjectile = function (b3d, fx, isCrit, color, onHit, onComplete, imageId) {
        const st = b3d._b2dState, game = this;
        b3d.isAttacking = true;
        const pA = st.actors.get(b3d.player), eA = st.actors.get(b3d.enemy);
        const col = B2D.rgbToInt(B2D.skillColor(color, fx), 0x42a5f5);
        const lucky = isCrit === true;
        // S8.4d 身份分化 v2（用户复验「我看不出来不同啊」）：v1 参数是绝对 px、按测试假角色（宽 60）调的，
        // 实机角色高 ≈ 0.34H（306px+），v1 的 ±10px 波动 / 9~16px 拖尾只占身高 3~5%——肉眼不可分辨。v2 全改**角色比例**：
        //   heavy 重击：巨剑（全长 1.5×身宽，v3.2 从 1.9 收细）低平直线 + 命中重锤（抖屏 / 击退 0.07×身宽 / 大光圈）
        //   blade 气刃斩：长刀（2.2×身宽）**大幅波动弹道**（±0.16×身高）+ 弧顶俯冲
        //   quick 玄剑诀：短匕（1.1×身宽）**高速**（飞行 260ms）+ 密尾——「三剑三形三速」
        // 时序骨架 CHARGE/FLY/SETTLE 帧数契约（8/8/10 帧）仍锁——quick 260ms 在 50ms 帧粒度下同样 8 帧内命中
        const idiom = (fx && fx.idiom) || 'heavy';
        const IDIOM = {
            heavy: { fly: 400, len: 1.5, wid: 0.42, arcY: 0.02, wave: 0, trailMs: 26, trailR: 0.05, settle: 1.3, knock: 0.07, shake: 0.10 },
            blade: { fly: 400, len: 2.2, wid: 0.22, arcY: 0.10, wave: 1, trailMs: 18, trailR: 0.065, settle: 1.0, knock: 0.05, shake: 0.06 },
            quick: { fly: 260, len: 1.1, wid: 0.30, arcY: 0.03, wave: 0, trailMs: 14, trailR: 0.045, settle: 0.8, knock: 0.04, shake: 0.05 },
        }[idiom] || { fly: 400, len: 1.9, wid: 0.42, arcY: 0.02, wave: 0, trailMs: 26, trailR: 0.05, settle: 1.3, knock: 0.07, shake: 0.10 };
        const CHARGE = 400, FLY = IDIOM.fly, SETTLE = 300;
        const fromX = b3d.player.position.x, toX = b3d.enemy.position.x;
        const torso = (a) => (a.baseY || 0) - (a.height || 100) * 0.55;
        const fromY = torso(pA), toY = torso(eA);
        const isSword = !!(fx && fx.projectileShape === 'sword');
        let proj = null;
        if (isSword) {
            // S8.4d v3：飞剑用解剖形制（刃+护手+柄+首，B2D.swordArt）——「三剑三形」可辨；
            // 尺寸按敌身宽比例，剑尖朝 +x（飞行方向）、rotation 置 0（解剖形制横竖不对称，旧 π/2 会把剑尖转朝上）
            const sw = eA.width || 60;
            proj = new PIXI.Graphics();
            B2D.swordArt(proj, Math.max(64, sw * IDIOM.len), idiom, lucky ? 0xffd54f : col, lucky);
            proj.rotation = 0;
        } else {
            proj = this._b2dIconSprite(imageId);
            if (proj) {
                // 图标贴图 900×900：缩到敌人身宽的一半左右
                const k = ((eA.width || 60) * 0.9) / Math.max(1, proj.width || 900);
                proj.scale.set(k, k);
                proj.tint = lucky ? 0xffd54f : 0xffffff;
            } else {
                proj = new PIXI.Graphics();
                B2D.swordArt(proj, 72, idiom, lucky ? 0xffd54f : col, lucky);
            }
        }
        // S8.3 姿态通道：蓄力后仰 → 出手前倾 → 回正（rAF step 只写 a.pose.rot 数据，_b2dTick 统一应用）
        const pPose = st.actors.get(b3d.player);
        if (pPose) pPose.pose = { rot: 0 };
        // S8-B：蓄力段 cast 姿势（掐诀）→ 飞行段 attack 姿势（送招）；收尾（isAttacking=false 处）还原 idle
        this._b2dHeroPose(b3d, 'cast');
        let poseCastDone = false;
        // S8.3 蓄力演出：脚下光环内收（外圈 → 贴脚收拢）+ 3 颗光点螺旋汇聚进弹体（零贴图，全 Graphics）
        const chargeRing = new PIXI.Graphics();
        chargeRing.position.set(fromX, pA.baseY || 0);
        B2D.pushFx(b3d, chargeRing, CHARGE, (p) => {
            chargeRing.clear();
            const r = (pA.width || 60) * (1.4 - p * 0.9);      // 1.4× → 0.5×：内收
            chargeRing.ellipse(0, 0, r, r * 0.35).stroke({ width: 2.5, color: lucky ? 0xffd54f : col, alpha: 0.35 + p * 0.45 });
            chargeRing.ellipse(0, 0, r * 0.7, r * 0.7 * 0.35).stroke({ width: 1, color: 0xffffff, alpha: 0.5 * (0.3 + p * 0.7) });
        }, 'chargeRing');
        const CHARGE_DOTS = 3;
        for (let i = 0; i < CHARGE_DOTS; i++) {
            const dot = new PIXI.Graphics();
            const phase = i * (Math.PI * 2 / CHARGE_DOTS);
            const drift = ((i * 613) % 100) / 100 - 0.5;
            B2D.pushFx(b3d, dot, CHARGE, (p) => {
                dot.clear();
                const ang = phase + p * Math.PI * 2.5;         // 螺旋：绕 2.5 圈收进弹体
                const rr = (pA.width || 60) * 1.2 * (1 - p);   // 半径 1.2× → 0
                dot.circle(0, 0, 3.5 - p * 1.5).fill({ color: lucky ? 0xffd54f : col, alpha: 0.9 });
                dot.position.set(fromX + Math.cos(ang) * rr, (pA.baseY || 0) - (pA.height || 100) * 0.55 + Math.sin(ang) * rr * 0.55 + drift * 12);
            }, 'gather');
        }
        // S8.3 彗星头：三层 additive 光晕，渲染序紧贴 proj 之前（fxLayer 子节点序 = 渲染序，comet 在 proj 下层不遮弹体）
        const comet = new PIXI.Graphics();
        comet.visible = false;
        comet.blendMode = 'add';
        st.fxLayer.addChild(comet);
        // S8.3 弹体基准 scale.y（蓄力 grow 只走 x——单帧立绘的 squash & stretch 语义）
        const baseScaleY0 = proj.scale ? proj.scale.y : 1;
        proj.position.set(fromX, fromY);
        proj.visible = false;
        st.fxLayer.addChild(proj);
        let trailT = 0, hitFired = false;
        const fireHit = () => { if (!hitFired) { hitFired = true; game._b2dFireHit(b3d, onHit); } };
        // 落点：投射物贴到敌人躯干再销毁（掉帧时飞行段可能被整段跳过，不能在半路消失）
        const landProjectile = () => {
            if (proj) {
                proj.position.set(toX, toY); proj.destroy(); proj = null;
                // S8.1：命中包只在投射物落地那一刻放一次（收尾段每帧都会调 landProjectile，不能重复放）
                this._b2dImpactPack(b3d, toX, toY, { col: lucky ? 0xffd54f : col, big: lucky, groundY: eA.baseY });
                // S8.3 敌人击退：命中方向 12px 单拱形后移回弹（knock effect，B2D.now 同源——冻结窗内击退也定格）
                const kg = new PIXI.Graphics();                // 击退挂在 effect 上走 tick 推进（和火焰花同架构）
                kg.position.set(0, 0);
                B2D.pushFx(b3d, kg, 240, () => { }, 'knock');
                const last = st.effects[st.effects.length - 1];
                                last.homeX = eA.homeX; last.actor = eA; last.dir = pA.container.x < eA.container.x ? 1 : -1;
                last.update = (p) => { eA.shell.position.x = eA.homeX + last.dir * IDIOM.knock * (eA.width || 60) * Math.sin(p * Math.PI); };
            }
            fireHit();
        };
        const t0 = Date.now();
        const step = () => {
            if (game.battleScene !== b3d) return;
            const elapsed = Date.now() - t0;
            if (elapsed < CHARGE) {
                // 蓄力：飞行物在玩家躯干处从小变大（「起手」）；玩家后仰蓄势（0 → 0.1 rad 单拱）
                const p = elapsed / CHARGE;
                proj.visible = true;
                const k = 0.2 + p * 0.8;
                if (proj.scale && proj.baseScale === undefined) proj.baseScale = proj.scale.x;
                if (proj.scale) proj.scale.set((proj.baseScale || 1) * k, (baseScaleY0) * k);
                // S8.4d：蓄力深度按身份——重锤后仰深（沉），薄刃/迅捷浅（快节奏流派）
                if (pPose) pPose.pose.rot = (idiom === 'heavy' ? 0.14 : 0.08) * Math.sin(p * Math.PI) * -1;   // 后仰（负 = 逆时针，远离敌人）
            } else if (elapsed < CHARGE + FLY) {
                // 飞行：easeIn 加速逼近；玩家前倾送招（朝敌人 +0.08 rad 单拱回正）
                if (!poseCastDone) { poseCastDone = true; this._b2dHeroPose(b3d, 'attack'); }   // S8-B：出手瞬间 cast → attack
                const p = (elapsed - CHARGE) / FLY;
                const e = p * p;
                if (pPose) pPose.pose.rot = 0.08 * Math.sin(Math.min(1, p * 1.4) * Math.PI) * (pA.container.x < eA.container.x ? 1 : -1);
                if (isSword) {
                    // S8.4d v3：弹道按身份——heavy 低平直线 / blade 大幅波动（±0.08×身高正弦 3 拱 + 弧顶俯冲）/ quick 微弧快飞；
                    // 拖尾半径按身宽比例。blade 波动幅度 = 身高 16% 合计——实机 ≈49px，肉眼可辨
                    proj.position.set(
                        fromX + (toX - fromX) * e,
                        fromY + (toY - fromY) * e + Math.sin(p * Math.PI) * -(IDIOM.arcY * (eA.height || 100)) + (IDIOM.wave ? Math.sin(p * Math.PI * 6) * 0.08 * (eA.height || 100) : 0)
                    );
                    if (elapsed - trailT > IDIOM.trailMs) {
                        trailT = elapsed;
                        // S8.3 拖尾：三层 additive（S8.4d：blade 是细长双段「刃尾」——白芯细刃 + 外晕；heavy/quick 圆晕）
                        const tg = new PIXI.Graphics();
                        const tr = IDIOM.trailR * (eA.width || 60);
                        if (idiom === 'blade') {
                            tg.moveTo(-tr, 0).lineTo(0, 2).lineTo(tr, 0).lineTo(0, -2).closePath().fill({ color: 0xffffff, alpha: 0.4 });
                            tg.moveTo(-tr * 0.6, 0).lineTo(0, 5).lineTo(tr * 0.6, 0).lineTo(0, -5).closePath().fill({ color: lucky ? 0xffd54f : col, alpha: 0.28 });
                        } else {
                            tg.circle(0, 0, tr).fill({ color: lucky ? 0xffd54f : col, alpha: 0.16 });
                            tg.circle(0, 0, Math.ceil(tr / 2)).fill({ color: lucky ? 0xffd54f : col, alpha: 0.32 });
                            tg.circle(0, 0, 3).fill({ color: 0xffffff, alpha: 0.5 });
                        }
                        tg.blendMode = 'add';
                        tg.position.set(proj.position.x, proj.position.y);
                        B2D.pushFx(b3d, tg, 260, (q) => { tg.alpha = (1 - q) * 0.7; tg.scale.set(1 + q * 0.8); }, 'trail');
                    }
                } else {
                    // 图标：旋转 2 圈 + 抛物线感 + 拖尾（旧行为，测试锁定）
                    proj.position.set(fromX + (toX - fromX) * e, fromY + (toY - fromY) * e + Math.sin(p * Math.PI) * -30);
                    proj.rotation = p * Math.PI * 4;
                    if (proj.scale) proj.scale.set((proj.baseScale || 1) * (1 + p * 0.2), (baseScaleY0) * (1 + p * 0.2));
                    if (elapsed - trailT > 16) {
                        trailT = elapsed;
                        // S8.3 拖尾：三层 additive 圆（外晕 / 中芯 / 白核）——blendMode ADD 单 draw call 发光
                        const tg = new PIXI.Graphics();
                        tg.circle(0, 0, 14).fill({ color: lucky ? 0xffd54f : col, alpha: 0.14 });
                        tg.circle(0, 0, 8).fill({ color: lucky ? 0xffd54f : col, alpha: 0.3 });
                        tg.circle(0, 0, 4).fill({ color: 0xffffff, alpha: 0.55 });
                        tg.blendMode = 'add';
                        tg.position.set(proj.position.x, proj.position.y);
                        B2D.pushFx(b3d, tg, 300, (q) => { tg.alpha = (1 - q) * 0.8; tg.scale.set(1 + q * 0.9); }, 'trail');
                    }
                }
                // 彗星头：三层 additive 光晕贴着弹体走（渲染序紧贴 proj 后 = 拖尾之上）
                if (comet) {
                    comet.clear();
                    comet.position.set(proj.position.x, proj.position.y);
                    comet.circle(0, 0, 20).fill({ color: lucky ? 0xffd54f : col, alpha: 0.16 });
                    comet.circle(0, 0, 11).fill({ color: lucky ? 0xffd54f : col, alpha: 0.28 });
                    comet.circle(0, 0, 5).fill({ color: 0xffffff, alpha: 0.5 });
                    comet.visible = elapsed < CHARGE + FLY;
                }
                if (p >= 1) { landProjectile(); }
            } else {
                if (comet) comet.visible = false;
                landProjectile();                                    // 极端掉帧：飞行段被整段跳过，也要落在敌人身上再命中
                // 命中后的余韵：技能色光圈在敌人躯干扩散（只放一次）
                if (!step.burst) {
                    step.burst = true;
                    const bg = new PIXI.Graphics();
                    bg.position.set(toX, toY);
                    // S8.4d：命中光圈按身份缩放（heavy 大而沉 / quick 小而快）；heavy 命中那下带抖屏（重锤落地感）
                    B2D.pushFx(b3d, bg, SETTLE, (q) => {
                        bg.clear();
                        bg.circle(0, 0, 20 * IDIOM.settle + q * (eA.width || 60) * 1.2 * IDIOM.settle).stroke({ width: Math.max(1, 8 * (1 - q)), color: lucky ? 0xffd54f : col, alpha: 1 - q });
                        bg.circle(0, 0, 10 * IDIOM.settle + q * 30 * IDIOM.settle).stroke({ width: 2, color: 0xffffff, alpha: (1 - q) * 0.8 });
                    });
                    if (idiom === 'heavy' && game.cameraShake) game.cameraShake(IDIOM.shake, 180);
                    // S4b 默认层：fx-burst 盖在光圈上（暴击金 / 技能色）
                    game._b2dSkillFx(b3d, B2D.MOTION_FX.projectile, eA, 'torso', { tint: lucky ? 0xffd54f : col, dur: SETTLE, grow: 1.4 * IDIOM.settle });
                }
                if (elapsed >= CHARGE + FLY + SETTLE) {
                    b3d.isAttacking = false;
                    if (pPose) pPose.pose = null;          // S8.3：姿态通道交还（tick 恢复重心摆 / 壳旋转）
                    this._b2dHeroRestorePose(b3d);         // S8-B：姿势回 idle（cast/attack 都覆盖）
                    if (onComplete) onComplete();
                    return;
                }
            }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        return true;
    };

    // 斜切线：S8.4d 三刀三个样（用户「看不出来三连斩节奏」→ 每刀形状可辨）：
    //   斩 1 横扫大弧：宽月牙（横扫感）/ 斩 2 纵劈竖切：窄高弧（下劈感）/ 斩 3 终拍：致密多层月牙（收招重击感）
    //   共同点：都带白芯描边、落在敌人躯干、寿命 90ms（不跨拍——上一刀的线在下刀前消干净，节奏才能数出来）
    P._b2dSlash = function (b3d, eA, col, index, lucky) {
        const g = new PIXI.Graphics();
        const w = (eA.width || 60) * (index === 1 ? 0.55 : 1.4);      // 斩 2 窄（竖切），斩 1/3 宽（横扫）
        const h = (eA.height || 100) * (index === 1 ? 1.15 : 0.9);
        const tilt = index === 0 ? Math.PI / 8 : index === 1 ? Math.PI / 2 - Math.PI / 12 : (Math.PI / 4);
        const life = 90;
        // 月牙 = 两段 quadratic 拼的弧带 + 白芯描边；斩 3 终拍再叠两层致密弧（密度读出「最后一刀最重」）
        g.moveTo(-w / 2, -h / 2).quadraticCurveTo(0, 0, w / 2, h / 2)
         .moveTo(-w / 2, -h / 2 + 10).quadraticCurveTo(0, 10, w / 2, h / 2 + 10)
         .stroke({ width: 6, color: lucky ? 0xffd54f : col, alpha: 0.95 });
        g.moveTo(-w / 2, -h / 2).quadraticCurveTo(0, 0, w / 2, h / 2).stroke({ width: 2, color: 0xffffff, alpha: 0.9 });
        if (index === 2) {
            g.moveTo(-w / 2, -h / 2 + 22).quadraticCurveTo(0, 22, w / 2, h / 2 + 22)
             .moveTo(-w / 2, -h / 2 - 12).quadraticCurveTo(0, -12, w / 2, h / 2 - 12)
             .stroke({ width: 4, color: lucky ? 0xffd54f : col, alpha: 0.7 });
        }
        g.position.set(eA.container.x, (eA.baseY || 0) - (eA.height || 100) * 0.55);
        g.rotation = tilt;
        return B2D.pushFx(b3d, g, life, (p) => { g.alpha = 1 - p; g.scale.set(1 + p * 0.15, 1 + p * 0.15); }, 'slash');
    };

    // ---- rush-multi：冲到敌人身前（300ms）→ 三连斩 → 停 60ms → 回位（300ms）→ end ----
    // S8.4a（用户「三连斩还是直接过去直接回来」）：每斩 = 突进 10px + 斩击线 + 敌人受击晃动 + 抖屏——
    // 旧版玩家停在 rushX 只做 ±6px 微颤、斩击线 160ms 即逝、敌人只有第 1 斩有结算反馈 → 读不出「连击」。
    // S8.4d（用户「基本看不出来三连斩节奏」）：三拍清晰化——
    //   ① 斩间隔 120→170ms（人眼数拍下限 ≈150ms，一拍一刀能数出来）；斩击线寿命 160→90ms（不跨拍，上一刀的线在下刀前消干净）
    //   ② 敌人受击晃动走短版（140ms / 半幅，_b2dHit 加 opts）——380ms 全幅晃动三次完全重叠成一团糊
    //   ③ 拍点形状分化：斩 1 横扫大弧 / 斩 2 纵劈竖切 / 斩 3 十字闪爆收尾（「三刀三个样」）；
    //      收尾按 fx.idiom 换色换震幅：blaze（13 紫焰掌）火焰色小震 / bolt（17 寂灭一击）雷白闪 + 大震
    // 时序契约更新：RUSH 300 / SLASH 170×3 / HOLD 60 / BACK 300，hit 第 1 斩、end 回位后（测试同步更新）
    P._b2dMotionRushMulti = function (b3d, fx, isCrit, color, onHit, onComplete) {
        const st = b3d._b2dState, game = this;
        b3d.isAttacking = true;
        this._b2dHeroPose(b3d, 'attack');   // S8-B：三连斩切 attack 姿势（收尾还原）
        const player = b3d.player, enemy = b3d.enemy;
        const eA = st.actors.get(enemy);
        const col = B2D.rgbToInt(B2D.skillColor(color, fx), 0x42a5f5);
        const lucky = isCrit === true;
        const idiom = (fx && fx.idiom) || 'blaze';
        const originalX = player.position.x;
        const rushX = originalX + (enemy.position.x - originalX) * 0.72;
        const RUSH = 300, SLASH = 170, SLASHES = 3, HOLD = 60, BACK = 300;
        // v3.8 分级顿帧（用户「分段攻击还是太快了，击中的时候停顿多一些」）：动画本体改读战斗时钟 B2D.now——
        // 每斩命中登记冻结窗（斩 1/2 = 90ms、终拍 160ms），「撞上 → 世界停一下（玩家也停）→ 下一拍」。
        // 墙钟版在停顿时动画照跑，停顿只在特效上，读不出。slashesDone 推进用斩起点战斗时刻比较，
        // 冻结窗内战斗钟不走 → 进度自然踏步；总时长相应加长（3×90 + 160 = 430ms 顿帧预算）
        // v3.10 修：起点 t0 必须也锚战斗钟——旧 t0=墙钟 + 进度读战斗钟（钟在顿帧后永久落后墙钟），
        // 第二发技能 elapsed 起步为负（≈-340ms），sin(负) = 玩家先向后窜近一个冲程再飘回（用户
        // 「从后飘到屏幕外又漂回来」，一发比一发远）。锚同域后 elapsed ≥ 0 恒成立
        const FREEZE = 90, FREEZE_FIN = 160;
        const slashStart = [RUSH, RUSH + SLASH, RUSH + SLASH * 2];
        const slashEnd = slashStart.map(v => v + SLASH);
        const tHold0 = slashEnd[SLASHES - 1];
        const tBack0 = tHold0 + HOLD;
        let hitFired = false, slashesDone = 0, lungeX = rushX;
        const fireHit = () => { if (!hitFired) { hitFired = true; game._b2dFireHit(b3d, onHit); } };
        const t0 = B2D.now(b3d);
        const step = () => {
            if (game.battleScene !== b3d) return;
            const elapsed = B2D.now(b3d) - t0;                       // 战斗时钟：冻结窗内不走 → 全场真停
            if (elapsed < RUSH) {
                const p = elapsed / RUSH;
                player.position.x = originalX + Math.sin(p * Math.PI / 2) * (rushX - originalX);
                player.rotation.z = -Math.sin(p * Math.PI) * 0.35;
            } else if (elapsed < slashEnd[SLASHES - 1]) {
                player.rotation.z = 0;
                while (slashesDone < SLASHES && elapsed >= slashStart[slashesDone]) {
                    // 每一斩：拍点形状分化 + 分级顿帧 + 抖屏 + 敌人晃动；S4b 默认层 fx-slash 盖在斩击图形上
                    // S8.4d 三刀三个样：斩 1 横扫大弧（月牙）/ 斩 2 纵劈竖切（窄高弧）/ 斩 3 十字闪爆（终拍，按身份换色震）
                    game._b2dSlash(b3d, eA, col, slashesDone, lucky);
                    game._b2dSkillFx(b3d, B2D.MOTION_FX['rush-multi'], eA, 'torso', { tint: lucky ? 0xffd54f : col, rot: (slashesDone % 2 === 0 ? 1 : -1) * Math.PI / 4, dur: 220, grow: 1.35 });
                    if (slashesDone === 0) game._b2dSkillFxOwn(b3d, fx, eA);      // 专属层只放一次（第 1 斩 = 命中帧；13 紫焰掌 fx-thunder）
                    if (game.cameraShake) game.cameraShake(slashesDone === SLASHES - 1 ? (idiom === 'bolt' ? 0.16 : 0.12) : 0.08, slashesDone === SLASHES - 1 ? 220 : 160);
                    // 分级顿帧：斩 1/2 = 90ms、终拍 160ms——hit 回调在冻结前已发（伤害数字先出，画面再停）
                    game._b2dHitStop(b3d, slashesDone === SLASHES - 1 ? FREEZE_FIN : FREEZE);
                    if (slashesDone > 0) game._b2dHit(eA, 'enemy', { quick: true });   // 斩 2/3 敌人受击晃动（220ms 中幅，顿帧出窗后仍可读）
                    if (slashesDone === 0) fireHit();
                    if (slashesDone === SLASHES - 1) {
                        // 终拍闪爆：十字白闪 + 身份色环（blaze 火色 / bolt 雷白，加色 ONLY——白十字在环之上）
                        const fin = new PIXI.Graphics();
                        fin.position.set(eA.container.x, (eA.baseY || 0) - (eA.height || 100) * 0.55);
                        fin.blendMode = 'add';
                        B2D.pushFx(b3d, fin, 220, (q) => {
                            fin.clear();
                            const L = (eA.width || 60) * (2.2 - q * 0.8);
                            fin.moveTo(-L, 0).lineTo(L, 0).stroke({ width: 6 * (1 - q) + 1, color: 0xffffff, alpha: (1 - q) * 0.9 });
                            fin.moveTo(0, -L).lineTo(0, L).stroke({ width: 6 * (1 - q) + 1, color: 0xffffff, alpha: (1 - q) * 0.9 });
                            fin.circle(0, 0, L * 0.55).stroke({ width: 3, color: idiom === 'bolt' ? 0xee82ff : (lucky ? 0xffd54f : col), alpha: (1 - q) * 0.8 });
                        }, 'finalBurst');
                        if (idiom === 'bolt' && game.lightFlash) game.lightFlash(2.2, 140, null);   // 寂灭一击终拍全屏雷白闪
                    }
                    slashesDone++;
                }
                // 突进曲线：每斩前半程向敌人突 10px（sin 单拱形），后半程收回——「每一刀都在发力」而不是原地微颤。
                // v3.10：冻结窗内（elapsed 钉在拍点、inSlash 恒 0）**保持当前 x**（真停）——旧版重算恒 rushX，
                // 突进的 10px 瞬间弹回 = 命中后小抽搐
                const cur = Math.min(slashesDone, SLASHES - 1);
                const inSlash = elapsed - slashStart[cur];
                if (inSlash < 0) {
                    player.position.x = lungeX;                    // 冻结踏步：保持冻结前位移（不弹回）
                } else {
                    lungeX = rushX + Math.sin(Math.min(1, Math.min(SLASH, inSlash) / (SLASH * 0.5)) * Math.PI) * 10;
                    player.position.x = lungeX;
                }
            } else if (elapsed < tHold0 + HOLD) {
                player.position.x = rushX;
            } else if (elapsed < tBack0 + BACK) {
                const p = (elapsed - tBack0) / BACK;
                player.position.x = rushX - Math.sin(p * Math.PI / 2) * (rushX - originalX);
                player.rotation.z = Math.sin(p * Math.PI) * 0.12;
            } else {
                player.position.x = originalX;
                player.rotation.z = 0;
                b3d.isAttacking = false;
                this._b2dHeroRestorePose(b3d);   // S8-B：attack 姿势播完回 idle
                fireHit();                                   // 极端掉帧兜底：hit 一定触发
                if (onComplete) onComplete();
                return;
            }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        return true;
    };

    // ---- sword-rain：玩家不动（举剑蓄力 300ms）→ N 段小飞剑从屏幕上方落到所有敌人（每段 120ms 错开）→ 落完 hit → 全屏闪白 → end ----
    P._b2dMotionSwordRain = function (b3d, fx, isCrit, color, onHit, onComplete) {
        const st = b3d._b2dState, game = this;
        b3d.isAttacking = true;
        const pA = st.actors.get(b3d.player);
        const col = B2D.rgbToInt(B2D.skillColor(color, fx), 0xffee58);
        const lucky = isCrit === true;
        const targets = (b3d.battleEnemies && b3d.battleEnemies.length ? b3d.battleEnemies.filter(Boolean) : [b3d.enemy]);
        const tAs = targets.map(t => st.actors.get(t)).filter(Boolean);
        const W = st.G ? st.G.W : 800;
        const RISE = 300, SWORDS_PER = 5, STAGGER = 110, FALL = 400, FLASH = 200;
        const totalSwords = Math.max(8, SWORDS_PER * tAs.length);
        let hitFired = false;
        const fireHit = () => { if (!hitFired) { hitFired = true; game._b2dFireHit(b3d, onHit); } };
        // S8.3 落点预警圈：每个目标脚下椭圆脉动（320ms 周期），从起手持续到落完——「万剑将至」的铺垫
        const WARN = 320;
        for (const ta of tAs) {
            const wg = new PIXI.Graphics();
            wg.position.set(ta.container.x, ta.baseY || 0);
            const wr = (ta.width || 60) * 1.6;
            B2D.pushFx(b3d, wg, RISE + (totalSwords - 1) * STAGGER + FALL, (p) => {
                wg.clear();
                const k = 0.85 + 0.15 * Math.sin(p * Math.PI * 2 * ((RISE + (totalSwords - 1) * STAGGER + FALL) / WARN));
                wg.ellipse(0, 0, wr * k, wr * 0.35 * k).stroke({ width: 4, color: lucky ? 0xffd54f : col, alpha: 0.6 });
                wg.ellipse(0, 0, wr * 0.62 * k, wr * 0.62 * 0.35 * k).stroke({ width: 2, color: 0xffffff, alpha: 0.4 });
            }, 'warnRing');
        }
        // 举剑蓄力：脚下双环（v3.7：外环随蓄力扩张 0.6→1.8×身宽 + 内环白——原单环太弱；玩家光柱已移除）
        const ring = new PIXI.Graphics();
        ring.position.set(pA.container.x, pA.baseY || 0);
        B2D.pushFx(b3d, ring, RISE + totalSwords * STAGGER + FALL, (p) => {
            ring.clear();
            const riseP = Math.min(1, p * (RISE + totalSwords * STAGGER) / RISE / 1.25);   // 蓄力段内完成扩张
            const r = (pA.width || 60) * (0.6 + riseP * 1.2);
            ring.ellipse(0, 0, r, r * 0.35).stroke({ width: 4.5, color: lucky ? 0xffd54f : col, alpha: 0.7 * (1 - p) });
            ring.ellipse(0, 0, r * 0.6, r * 0.6 * 0.35).stroke({ width: 2, color: 0xffffff, alpha: 0.45 * (1 - p) });
        });
        // v3.7：玩家身上的蓄力光柱移除（用户「玩家身上也有紫色光柱有意义吗」——光柱的语言 = 打击落点，
        // 套在施法者身上语义混乱）。蓄力段反馈回到地面语言：加粗双环（外环随蓄力扩到 1.8×、内环白），
        // 「蓄」读感由环的扩张 + 剑雨本体承担
        const t0 = Date.now();
        const swords = [];
        this._b2dHeroPose(b3d, 'cast');   // S8-B：举剑蓄力切 cast 姿势（收尾 settle 里还原）
        // 散布半径 = 目标身宽 ×1.6；多敌人时不超过到最近同伴距离的 0.9（每把剑都落在「离它最近的敌人」身上，不串到隔壁）
        const spreadOf = (ta) => {
            const base = (ta.width || 60) * 1.6;
            let gap = Infinity;
            for (const o of tAs) if (o !== ta) gap = Math.min(gap, Math.abs(o.container.x - ta.container.x));
            return Math.min(base, gap * 0.9);
        };
        for (let i = 0; i < totalSwords; i++) {
            const ta = tAs[i % tAs.length];
            // S8.4d v3.5：剑体 64→96px + 白描边（用户「小剑基本看不清楚」）——96 ≈ 敌身宽 0.31，下落 400ms 里可辨；
            // 色随元素（鸿蒙紫气 = 紫雷 0xee82ff，暴击金惯例）
            const g = new PIXI.Graphics();
            B2D.swordArt(g, 96, 'quick', lucky ? 0xffd54f : col, lucky);
            g._outline = 0xffffff;                                 // swordArt 白描边（假 PIXI 记 op、真 PIXI 画线）——小而快的目标靠亮边读形
            const spread = spreadOf(ta);
            const tx = ta.container.x + (((i * 7919) % 100) / 100 - 0.5) * spread;   // 确定性伪随机：同一敌人周围散开
            const startY = -(st.G ? st.G.H : 600) * 0.6;
            const endY = (ta.baseY || 0) - (ta.height || 100) * 0.55;
            g.position.set(tx, startY);
            g.rotation = Math.PI / 2;              // 剑尖朝下
            g.visible = false;
            let tailT = 0;                                        // 拖尾节流
            const e = B2D.pushFx(b3d, g, FALL, (p) => {
                g.visible = true;
                const q = p * p;
                g.position.y = startY + (endY - startY) * q;
                g.alpha = p > 0.85 ? (1 - p) / 0.15 : 1;
                // 紫色光点尾（v3.4）：每 60ms 一枚元素色小光点沿剑的轨迹落下——小剑拖同色尾，连贯
                if (Date.now() - tailT > 60) {
                    tailT = Date.now();
                    const tg = new PIXI.Graphics();
                    tg.circle(0, 0, 4 + (i % 3)).fill({ color: lucky ? 0xffd54f : col, alpha: 0.35 })
                      .circle(0, 0, 2).fill({ color: 0xffffff, alpha: 0.6 });
                    tg.blendMode = 'add';
                    tg.position.set(tx, g.position.y);
                    B2D.pushFx(b3d, tg, 300, (q2) => { tg.alpha = (1 - q2) * 0.6; tg.scale.set(1 + q2 * 0.6); }, 'trail');
                }
                // S8.3 插地反馈（只触发一次，q≥0.94 ≈ 剑尖触地）：小火花 + 尘土 + 微光圈（freeze:false——每把剑都定格就糊了）
                if (!e.stuck && q >= 0.94) {
                    e.stuck = true;
                    g.rotation = Math.PI / 2 + ((i * 37) % 21 - 10) / 160;   // 插地后剑身微倾（±3.7°，确定性）
                    game._b2dImpactPack(b3d, tx, endY, {
                        col: lucky ? 0xffd54f : col, big: false, freeze: false, shake: false, groundY: ta.baseY,
                        sparks: true, dust: true
                    });
                }
            }, 'sword');
            e.tx = tx;
            e.ti = i % tAs.length;                                     // 所属目标序号（测试观察：散布约束 = 每把剑离自己的目标 ≤ 半径）
            e.delay = RISE + i * STAGGER;
            e.t0 = t0 + e.delay;                     // 延后开始（tick 按 t0 算进度；<0 的进度按 0 处理）
            swords.push(e);
        }
        const total = RISE + (totalSwords - 1) * STAGGER + FALL;
        const step = () => {
            if (game.battleScene !== b3d) return;
            const elapsed = Date.now() - t0;
            if (elapsed < total) { requestAnimationFrame(step); return; }
            fireHit();
            if (game.lightFlash) game.lightFlash(3.0, FLASH, null);
            if (game.cameraShake) game.cameraShake(0.12, 240);   // S8.3：收尾闪白同步一次抖屏（大档）——落完全场「压秤」
            // S4b：落完那一刻每个敌人 fx-ring（元素色 / 暴击金）+ 收尾光柱
            // v3.6：fx-pillar 金贴图层彻底移除（用户「还是有金色」——贴图本色金、tint 乘法压不死，
            // v3.5「照放做加厚」是错误保留），手绘紫柱是唯一光柱
            for (const ta of tAs) {
                game._b2dSkillFx(b3d, B2D.MOTION_FX['sword-rain'], ta, 'torso', { tint: lucky ? 0xffd54f : col, dur: 420, grow: 1.6 });
                // 手绘紫光柱（v3.5）：底宽上收、白芯贯穿、地面椭圆环——360px 高，肉眼可辨
                const pc = new PIXI.Graphics();
                const px0 = ta.container.x, pBase = ta.baseY || 0, pH = (ta.height || 100) * 3.6, pw0 = (ta.width || 60) * 0.55;
                pc.position.set(px0, pBase);
                B2D.pushFx(b3d, pc, 500, (p) => {
                    pc.clear();
                    const fade = p > 0.55 ? (1 - p) / 0.45 : 1;
                    const wk = 1 - p * 0.55;                       // 柱身上收
                    // 外晕柱身（宽）
                    pc.moveTo(-pw0 * wk, 0).lineTo(-pw0 * 0.35 * wk, -pH).lineTo(pw0 * 0.35 * wk, -pH).lineTo(pw0 * wk, 0).closePath()
                      .fill({ color: lucky ? 0xffd54f : col, alpha: 0.22 * fade });
                    // 白芯（细，贯穿全高）
                    pc.moveTo(-pw0 * 0.18 * wk, 0).lineTo(-pw0 * 0.07 * wk, -pH).lineTo(pw0 * 0.07 * wk, -pH).lineTo(pw0 * 0.18 * wk, 0).closePath()
                      .fill({ color: 0xffffff, alpha: 0.75 * fade });
                    // 地面环
                    pc.ellipse(0, 0, pw0 * (1.1 + p * 0.8), pw0 * 0.3 * (1.1 + p * 0.8)).stroke({ width: 3, color: lucky ? 0xffd54f : col, alpha: 0.8 * fade });
                }, 'pillar');
                const tp2 = B2D.torso(ta);   // S8.1：每敌命中包（big 档，尘环贴地）——v3.4 色随元素（暴击金惯例不变）
                game._b2dImpactPack(b3d, tp2.x, tp2.y, { col: lucky ? 0xffd54f : col, big: true, groundY: ta.baseY });
            }
            game._b2dHitStop(b3d, 70);   // S8.1：万剑落完全场定格（每敌命中包已含定格，此处显式再登记一次同刻窗口 = 无害重设）
            const t1 = Date.now();
            const settle = () => {
                if (game.battleScene !== b3d) return;
                if (Date.now() - t1 < FLASH) { requestAnimationFrame(settle); return; }
                b3d.isAttacking = false;
                this._b2dHeroRestorePose(b3d);   // S8-B：cast 姿势回 idle
                if (onComplete) onComplete();
            };
            requestAnimationFrame(settle);
        };
        requestAnimationFrame(step);
        return true;
    };

    // ---- cast-*：玩家不出手。返回 true = 已播；false = 场景未就绪 ----
    //   cast-aura  脚下法阵展开 + 椭圆护罩从脚下升起包住身体 + 光点上升（6 个防御技能）
    //   cast-heal  头顶光点洒落到全身 + 头顶光环（6 个恢复技能）
    //   cast-self  脚下符咒旋转升起 + 环绕光带 + 全身闪一下技能色（6 个特殊技能）
    P.playCastAnimation = function (motion, fx, color) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d || !b3d.player) return false;
        const st = b3d._b2dState;
        const a = st.actors.get(b3d.player);
        if (!a) return false;
        const col = B2D.rgbToInt(B2D.skillColor(color, fx), 0x81c784);
        const px = a.container.x, baseY = a.baseY || 0, h = a.height || 100, w = a.width || 60;
        const headY = baseY - h;
        const kind = (motion === 'cast-aura' || motion === 'cast-heal') ? motion : 'cast-self';
        const DUR = 600;
        // S8.4d 全技能系身份分化（测试反馈「其他技能特效雷同程度也很高」）：同 motion 的 6 个技能按 idiom 换
        // 形状语言——防御系护罩形状、恢复系头顶光核、特殊系符咒形态；**公共段（法阵/汇聚/闪光）与时序 DUR 不动**（契约锁）
        const idiom = (fx && fx.idiom) || null;
        this._b2dHeroPose(b3d, 'cast');   // S8-B：施法切 cast 姿势（法阵光效结束时经 onEnd 回 idle）

        // S8.3 汇聚光点：3 颗光点从身侧螺旋收进脚下法阵中心（施法「聚气」读感；零贴图）
        for (let i = 0; i < 3; i++) {
            const dot = new PIXI.Graphics();
            const phase = i * (Math.PI * 2 / 3);
            B2D.pushFx(b3d, dot, DUR, (p) => {
                const q = Math.min(1, p * 1.25);               // 前 75% 收完，尾部时间留给法阵淡出
                const ang = phase + q * Math.PI * 2;
                const rr = w * 1.3 * (1 - q);                  // 半径 1.3× → 0
                dot.clear();
                dot.circle(0, 0, 3.5 - q * 1.5).fill({ color: col, alpha: 0.9 });
                dot.position.set(px + Math.cos(ang) * rr, baseY + Math.sin(ang) * rr * 0.35);
            }, 'gather');
        }
        // S8.3 结束帧小闪光：法阵收束那一刻（p>0.85）在施法者脚下亮一下白光（和光效同 dur=600 → 老契约「600ms 全清」不动）
        const flash = new PIXI.Graphics();
        flash.position.set(px, baseY);
        flash.visible = false;
        B2D.pushFx(b3d, flash, DUR, (p) => {
            flash.visible = p > 0.85;
            if (!flash.visible) return;
            flash.clear();
            const q = (p - 0.85) / 0.15;
            flash.ellipse(0, 0, w * (0.5 + q * 0.9), w * (0.5 + q * 0.9) * 0.35)
                 .fill({ color: 0xffffff, alpha: 0.35 * (1 - q) });
        }, 'castflash');

        // 公共：地面法阵（同心环 + 刻度）从 0 展开、旋转、淡出——onEnd 还原 idle 姿势（光效与施法同 600ms，收尾同一帧）
        const array = new PIXI.Graphics();
        array.position.set(px, baseY);
        B2D.pushFx(b3d, array, DUR, (p) => {
            array.clear();
            const r = w * 0.9 * Math.min(1, p * 3);
            const alpha = p > 0.7 ? (1 - p) / 0.3 : 1;
            array.ellipse(0, 0, r, r * 0.35).stroke({ width: 3, color: col, alpha: 0.8 * alpha });
            array.ellipse(0, 0, r * 0.7, r * 0.7 * 0.35).stroke({ width: 1.5, color: 0xffffff, alpha: 0.6 * alpha });
            for (let i = 0; i < 8; i++) {
                const ang = i * Math.PI / 4 + p * Math.PI * 0.5;
                array.moveTo(Math.cos(ang) * r * 0.75, Math.sin(ang) * r * 0.75 * 0.35).lineTo(Math.cos(ang) * r * 0.95, Math.sin(ang) * r * 0.95 * 0.35).stroke({ width: 2, color: col, alpha: 0.7 * alpha });
            }
        }, 'array');
        st.effects[st.effects.length - 1].onEnd = () => { try { this._b2dHeroRestorePose(b3d); } catch (_) { /* ignore */ } };
        // S4b 默认层：cast-aura → fx-aura 躯干 / cast-heal → fx-sparkle 躯干 / cast-self → fx-array 脚下（技能色）
        const own = (opts) => this._b2dSkillFxOwn(b3d, fx, a, opts);
        if (kind === 'cast-aura') this._b2dSkillFx(b3d, B2D.MOTION_FX['cast-aura'], a, 'torso', { tint: col, dur: DUR, grow: 1.3 });
        else if (kind === 'cast-heal') this._b2dSkillFx(b3d, B2D.MOTION_FX['cast-heal'], a, 'torso', { tint: col, dur: DUR, grow: 1.3 });
        else this._b2dSkillFx(b3d, B2D.MOTION_FX['cast-self'], a, 'feet', { tint: col, dur: DUR, grow: 1.3 });

        if (kind === 'cast-aura') {
            // 护罩：竖椭圆，从脚底升到躯干中心并放大到包住身体，呼吸脉动，最后淡出
            const aura = new PIXI.Graphics();
            aura.position.set(px, baseY);
            B2D.pushFx(b3d, aura, DUR, (p) => {
                aura.clear();
                const rise = Math.min(1, p * 2.5);
                const rx = w * 0.75 * (0.5 + rise * 0.5) * (1 + Math.sin(p * Math.PI * 3) * 0.04);
                const ry = h * 0.62 * (0.5 + rise * 0.5) * (1 + Math.sin(p * Math.PI * 3) * 0.04);
                const cy = -h * 0.5 * rise;
                aura.position.y = baseY;
                const alpha = p > 0.65 ? (1 - p) / 0.35 : 1;
                aura.ellipse(0, cy, rx, ry).fill({ color: col, alpha: 0.18 * alpha }).stroke({ width: 3, color: col, alpha: 0.9 * alpha });
                aura.ellipse(0, cy, rx * 0.92, ry * 0.92).stroke({ width: 1, color: 0xffffff, alpha: 0.6 * alpha });
                aura.y = cy;                                  // 测试观察：护罩 y 从 0（脚底）升到 -h/2
            }, 'aura');
            // 光点上升（S8.4d：vortex 漩涡反向内旋，wheel 五色轮切向旋转，其余向上飘）
            for (let i = 0; i < 8; i++) {
                const s = new PIXI.Graphics();
                const ang = (i * 2.399) % (Math.PI * 2);
                const sx = px + Math.cos(ang) * w * 0.7, sy = baseY - ((i * 37) % 40);
                s.position.set(sx, sy);
                s.circle(0, 0, 3 + (i % 3)).fill({ color: 0xffffff, alpha: 0.9 });
                B2D.pushFx(b3d, s, DUR, (p) => {
                    if (idiom === 'vortex') { const rr = w * 0.7 * (1 - p); s.position.set(px + Math.cos(ang + p * 5) * rr, baseY - h * 0.55 * p); }
                    else if (idiom === 'wheel') { s.position.set(px + Math.cos(ang + p * Math.PI * 2) * w * 0.95, sy - p * h * 0.5); }
                    else { s.position.y = sy - p * h * 0.8; }
                    s.alpha = 1 - p;
                });
            }
            // S8.4d 护罩形状语言（叠在护罩主体上，同 DUR；不碰护罩 y/呼吸 → 既有契约零破坏）
            //   dome 铁布衫：顶部圆顶弧（穹顶）/ bubble 真气护盾：2 圈呼吸圆泡 / plates 灵甲术：6 片环绕甲片
            //   flash 金光护体：p≈0.45 金白爆闪 + 光柱 / wheel 五行神护：5 色同心环轮转 / vortex 混沌神盾：反向双漩涡弧
            if (idiom) {
                const shape = new PIXI.Graphics();
                shape.position.set(px, baseY);
                const WHEEL = [0xff5722, 0x4fc3f7, 0x81c784, 0xfff59d, 0xbcaaa4];
                B2D.pushFx(b3d, shape, DUR, (p) => {
                    shape.clear();
                    const alpha = p > 0.65 ? (1 - p) / 0.35 : 1;
                    if (idiom === 'dome') {
                        const rr = w * (0.9 + Math.sin(p * Math.PI * 3) * 0.05);
                        shape.moveTo(-rr, -h * 0.5).quadraticCurveTo(0, -h * 0.5 - rr * 0.75, rr, -h * 0.5).stroke({ width: 3, color: col, alpha: 0.85 * alpha });
                        shape.moveTo(-rr * 0.8, -h * 0.5).quadraticCurveTo(0, -h * 0.5 - rr * 0.55, rr * 0.8, -h * 0.5).stroke({ width: 1, color: 0xffffff, alpha: 0.5 * alpha });
                    } else if (idiom === 'bubble') {
                        for (let k = 0; k < 2; k++) {
                            const rr = w * (0.95 + k * 0.18) * (1 + Math.sin(p * Math.PI * 4 + k) * 0.05);
                            shape.circle(0, -h * 0.52, rr).stroke({ width: k ? 1 : 2.5, color: k ? 0xffffff : col, alpha: (k ? 0.5 : 0.8) * alpha });
                        }
                    } else if (idiom === 'plates') {
                        for (let k = 0; k < 6; k++) {
                            const ang = k * Math.PI / 3 + p * 0.8;
                            const ox = Math.cos(ang) * w * 1.05, oy = -h * 0.5 + Math.sin(ang) * h * 0.42;
                            shape.moveTo(ox - 10, oy).lineTo(ox, oy - 16).lineTo(ox + 10, oy).lineTo(ox, oy + 8).closePath().stroke({ width: 2, color: col, alpha: 0.85 * alpha });
                        }
                    } else if (idiom === 'flash') {
                        if (p > 0.4 && p < 0.62) {
                            const q = (p - 0.4) / 0.22;
                            shape.moveTo(0, -h).lineTo(0, -h * 1.5).stroke({ width: 10 * (1 - q), color: 0xfff59d, alpha: (1 - q) * 0.9 });
                            shape.circle(0, -h * 0.55, w * (0.3 + q * 1.2)).stroke({ width: 4 * (1 - q) + 1, color: 0xffffff, alpha: (1 - q) * 0.85 });
                        }
                    } else if (idiom === 'wheel') {
                        for (let k = 0; k < 5; k++) {
                            const rr = w * (0.35 + k * 0.16) * (1 + Math.sin(p * Math.PI * 2) * 0.04);
                            shape.circle(0, -h * 0.52, rr).stroke({ width: 2.5, color: WHEEL[k], alpha: 0.7 * alpha });
                        }
                        shape.circle(0, -h * 0.52, w * 0.28).fill({ color: 0xffffff, alpha: 0.25 * alpha });
                    } else if (idiom === 'vortex') {
                        for (let k = 0; k < 2; k++) {
                            // 反向双漩涡弧：quadratic 近似弧段（假 PIXI 无 arc；真 PIXI 两边一致）
                            const a0 = p * 5 + k * Math.PI;
                            const rr = w * (0.55 + k * 0.3);
                            const mid = a0 + 0.8;
                            shape.moveTo(Math.cos(a0) * rr, -h * 0.5 + Math.sin(a0) * rr * 0.5)
                                 .quadraticCurveTo(Math.cos(mid) * rr * 1.15, -h * 0.5 + Math.sin(mid) * rr * 0.58, Math.cos(a0 + 1.6) * rr, -h * 0.5 + Math.sin(a0 + 1.6) * rr * 0.5)
                                 .stroke({ width: 3, color: k ? 0xffffff : col, alpha: 0.8 * alpha });
                        }
                    }
                }, 'auraShape');
            }
            own({ dur: DUR });
            return true;
        }

        if (kind === 'cast-heal') {
            // 头顶光环：一颗亮核在头顶浮现、放大、淡出（S8.4d：光核形状按 idiom 分化，halo 主体契约不动）
            const halo = new PIXI.Graphics();
            halo.position.set(px, headY);
            B2D.pushFx(b3d, halo, DUR, (p) => {
                halo.clear();
                const r = w * 0.35 * (0.4 + Math.min(1, p * 2) * 0.6);
                const alpha = p > 0.6 ? (1 - p) / 0.4 : 1;
                halo.circle(0, 0, r).fill({ color: 0xffffff, alpha: 0.55 * alpha }).stroke({ width: 2, color: col, alpha: 0.8 * alpha });
                halo.circle(0, 0, r * 1.6).stroke({ width: 1.5, color: col, alpha: 0.5 * alpha });
            }, 'halo');
            own({ dur: DUR });                                              // 春风化雨 / 彩羽凰涅槃：fx-lotus 头顶
            // S8.4d 头顶光核形状语言（叠在 halo 上，同 DUR）
            //   stream 耐力恢复：光柱细流 / sprout 回春术：头顶双叶新芽 / pillar 涅槃之光：高光柱
            //   phoenix 彩羽凰涅槃：双翼弧光 / haloRing 天道神佑：头顶大光环；rain 用云阵（下面单独）
            if (idiom && idiom !== 'rain') {
                const crown = new PIXI.Graphics();
                crown.position.set(px, headY);
                B2D.pushFx(b3d, crown, DUR, (p) => {
                    crown.clear();
                    const alpha = p > 0.6 ? (1 - p) / 0.4 : 1;
                    if (idiom === 'stream') {
                        crown.moveTo(-3, 0).lineTo(-3, h * 0.55).lineTo(3, h * 0.55).lineTo(3, 0).closePath().fill({ color: col, alpha: 0.3 * alpha });
                        crown.circle(0, 0, w * 0.3 * (1 - p * 0.3)).stroke({ width: 1.5, color: 0xffffff, alpha: 0.6 * alpha });
                    } else if (idiom === 'sprout') {
                        for (const dir of [-1, 1]) {
                            crown.moveTo(0, 2).quadraticCurveTo(dir * w * 0.3, -w * 0.3, dir * w * 0.5, -w * 0.42).stroke({ width: 3, color: 0x66bb6a, alpha: 0.9 * alpha });
                        }
                        crown.moveTo(0, 2).lineTo(0, -w * 0.15).stroke({ width: 2, color: 0x3e8e41, alpha: 0.9 * alpha });
                    } else if (idiom === 'pillar') {
                        crown.rect(-w * 0.16, -h * 0.9, w * 0.32, h * 0.9).fill({ color: 0xfff59d, alpha: 0.28 * alpha });
                        crown.rect(-w * 0.16, -h * 0.9, w * 0.32, h * 0.9).stroke({ width: 2, color: col, alpha: 0.7 * alpha });
                    } else if (idiom === 'phoenix') {
                        for (const dir of [-1, 1]) {
                            crown.moveTo(0, 0).quadraticCurveTo(dir * w * 0.9, -h * 0.18, dir * w * 1.5, h * 0.12).stroke({ width: 4 * (1 - p * 0.5), color: 0xff5722, alpha: 0.85 * alpha });
                            crown.moveTo(0, 0).quadraticCurveTo(dir * w * 0.6, -h * 0.3, dir * w * 1.1, -h * 0.05).stroke({ width: 2, color: 0xffd54f, alpha: 0.7 * alpha });
                        }
                    } else if (idiom === 'haloRing') {
                        const rr = w * (0.7 + p * 0.5);
                        crown.ellipse(0, -w * 0.1, rr, rr * 0.3).stroke({ width: 3.5, color: 0xfff59d, alpha: 0.85 * alpha });
                        crown.ellipse(0, -w * 0.1, rr * 0.85, rr * 0.3 * 0.85).stroke({ width: 1.5, color: 0xffffff, alpha: 0.6 * alpha });
                    }
                }, 'haloCrown');
            }
            // 光点从头顶洒落到脚（S8.4d：rain 春风化雨 = 顶部云阵横排 + 密雨直落；phoenix 羽火余烬上飘；其余直落）
            const rainRows = idiom === 'rain' ? 2 : 0;
            const dropsN = 12 + rainRows * 6;
            for (let i = 0; i < dropsN; i++) {
                const d = new PIXI.Graphics();
                const dx = px + (((i * 613) % 100) / 100 - 0.5) * w * (idiom === 'rain' ? 1.5 : 1.1);
                const dy = idiom === 'rain'
                    ? headY - 12 - (i % rainRows) * 10                          // 云阵：头顶上方两排
                    : headY + ((i * 29) % 25) - 10;
                d.position.set(dx, dy);
                d.circle(0, 0, 2.5 + (i % 3)).fill({ color: i % 2 ? 0xffffff : col, alpha: 0.95 });
                B2D.pushFx(b3d, d, DUR, (p) => {
                    // 速度略有差异（i%4），但都在 ~85% 进度前落到底；落底后按超出量淡出（qRaw 从 1 到 rate≈1.15~1.39 → alpha 1 → 0）
                    const rate = 1.15 + (i % 4) * 0.08;
                    const qRaw = p * rate, q = Math.min(1, qRaw);
                    if (idiom === 'phoenix') { d.position.y = dy - p * h * 0.5; }   // 余烬上飘
                    else { d.position.y = dy + (baseY - dy) * q; }
                    d.alpha = q < 1 ? 0.95 : Math.max(0, 0.95 - (qRaw - 1) / (rate - 1) * 0.95);
                }, 'drop');
            }
            return true;
        }

        // cast-self：脚下符咒（旋转的方框 + 十字）升起 + 环绕光带 + 全身闪技能色
        // S8.4d 符咒形态语言（公共方框/十字主体不动 → 既有测试零破坏；按 idiom 叠形）：
        //   eye 武者直觉：符顶「瞳」环 + 波纹 / gale 追风步：水平流线 3 条（速度感）/ mirror 分身术：两侧镜像小方框
        //   eruption 丹火焚天：上升火苗 3 缕 / pulse 神识感应：同心波纹外扩 / condense 万象归一：内敛小太极圈
        if (idiom) {
            const glyph = new PIXI.Graphics();
            glyph.position.set(px, baseY);
            B2D.pushFx(b3d, glyph, DUR, (p) => {
                glyph.clear();
                const alpha = p > 0.7 ? (1 - p) / 0.3 : 1;
                const rise = Math.min(1, p * 1.5);
                const gy = -h * 0.9 * rise;
                glyph.position.y = baseY + gy;
                if (idiom === 'eye') {
                    glyph.circle(0, -6, w * 0.3).stroke({ width: 2, color: col, alpha: 0.9 * alpha });
                    glyph.circle(0, -6, w * 0.12).fill({ color: 0xffffff, alpha: 0.8 * alpha });
                    glyph.moveTo(-w * 0.45, -6).lineTo(w * 0.45, -6).stroke({ width: 1, color: col, alpha: 0.6 * alpha });
                } else if (idiom === 'gale') {
                    for (let k = 0; k < 3; k++) {
                        const yy = -h * (0.2 + k * 0.22);
                        glyph.moveTo(-w * 0.7, yy).lineTo(w * 0.7, yy - 6).stroke({ width: 2, color: k === 1 ? 0xffffff : col, alpha: 0.8 * alpha });
                    }
                } else if (idiom === 'mirror') {
                    for (const dir of [-1, 1]) {
                        const rr = w * 0.3;
                        glyph.rect(dir * w * 1.15 - rr, -rr - 8, rr * 2, rr * 2).stroke({ width: 2, color: dir < 0 ? 0xffffff : col, alpha: 0.75 * alpha });
                    }
                } else if (idiom === 'eruption') {
                    for (let k = 0; k < 3; k++) {
                        const ox = (k - 1) * w * 0.35;
                        glyph.moveTo(ox, 0).quadraticCurveTo(ox + 6, -h * 0.2 - k * 8, ox, -h * (0.3 + k * 0.08)).stroke({ width: 3.5, color: k === 1 ? 0xffd54f : col, alpha: 0.85 * alpha });
                    }
                } else if (idiom === 'pulse') {
                    for (let k = 0; k < 3; k++) {
                        const rr = w * (0.2 + ((p * 1.2 + k * 0.33) % 1) * 1.1);
                        glyph.circle(0, -6, rr).stroke({ width: 2, color: k ? 0xffffff : col, alpha: 0.7 * alpha * (1 - ((p * 1.2 + k * 0.33) % 1)) });
                    }
                } else if (idiom === 'condense') {
                    const rr = w * 0.5 * (1 - p * 0.72);
                    glyph.circle(0, -6, rr).stroke({ width: 2.5, color: 0x7e57c2, alpha: 0.85 * alpha });
                    glyph.moveTo(-rr, -6).lineTo(rr, -6).stroke({ width: 1.5, color: 0xffffff, alpha: 0.6 * alpha });
                }
            }, 'runeGlyph');
        }
        // 环绕光带：两条椭圆弧绕身体转（S8.4d：gale 追风步光带拉平拉宽 = 掠过感；其余不变）
        const rune = new PIXI.Graphics();
        rune.position.set(px, baseY);
        B2D.pushFx(b3d, rune, DUR, (p) => {
            rune.clear();
            const rise = Math.min(1, p * 1.5);
            const r = w * 0.45;
            const alpha = p > 0.7 ? (1 - p) / 0.3 : 1;
            rune.position.y = baseY - h * 0.9 * rise;
            rune.rotation = p * Math.PI * 2;
            rune.rect(-r, -r, r * 2, r * 2).stroke({ width: 3, color: col, alpha: 0.9 * alpha });
            rune.rect(-r * 0.6, -r * 0.6, r * 1.2, r * 1.2).stroke({ width: 1.5, color: 0xffffff, alpha: 0.7 * alpha });
            rune.moveTo(-r, 0).lineTo(r, 0).moveTo(0, -r).lineTo(0, r).stroke({ width: 2, color: col, alpha: 0.8 * alpha });
        }, 'rune');
        // 环绕光带：两条椭圆弧绕身体转
        for (let k = 0; k < 2; k++) {
            const band = new PIXI.Graphics();
            band.position.set(px, baseY - h * 0.5);
            B2D.pushFx(b3d, band, DUR, (p) => {
                band.clear();
                const alpha = p > 0.7 ? (1 - p) / 0.3 : 1;
                // S8.4d：gale 追风步光带拉平拉宽（ry×0.55 / rx×1.35）= 水平掠过感
                const flat = idiom === 'gale';
                const ry = h * (0.35 + k * 0.15) * (flat ? 0.55 : 1), rx = w * ((0.9 + k * 0.3) * (flat ? 1.35 : 1));
                band.ellipse(0, 0, rx, ry * 0.35).stroke({ width: 2.5, color: k ? 0xffffff : col, alpha: 0.75 * alpha });
            }, 'band');
        }
        // 专属层（cast-self）：wing 背后（zIndex −1）/ clone 身侧 / fire-pillar & taiji 脚下 / thunder 躯干——挂点表 FX_ANCHORS
        own({ dur: DUR, behind: fx && fx.fxKey === 'wing' });
        // 全身闪技能色：sprite.tint 先 col，结束后回 tintNow / baseTint（和 _b2dStepHit 的收尾一致）
        if (a.sprite) {
            a.sprite.tint = col;
            const restore = () => { if (st.actors.get(b3d.player) === a && a.sprite) a.sprite.tint = a.tintNow || a.baseTint; };
            const t0 = Date.now();
            const blink = () => {
                if (this.battleScene !== b3d || !st.running) { restore(); return; }
                const p = (Date.now() - t0) / DUR;
                if (p >= 1) { restore(); return; }
                if (a.sprite) a.sprite.tint = (Math.floor(p * 6) % 2 === 0) ? col : (a.tintNow || a.baseTint);
                requestAnimationFrame(blink);
            };
            requestAnimationFrame(blink);
        }
        return true;
    };

    // opts（S4a，可选）：{ crit, boss, hit }——命中那一刻在玩家躯干放 fx-burst（BOSS 放大 + 抖屏，暴击叠光柱）。
    //   hit === false（逻辑层已算出闪避 / 免疫）→ 不放命中特效，闪避文字由逻辑层 showDodge 负责。不传 opts = 普攻命中，也放
    // 动画锁（2026-12-26 玩家 report「防御后再用攻击技能没声音」）：敌人回合用独立的 isEnemyActing，
    // **不再置 isAttacking**——玩家的连点守卫（_useSkillImpl / attackEnemy 判 isAttacking）只该拦「上一发玩家动画
    // 还没播完」，不该拦敌人的反击动画。旧版两者共用一把锁 → 反击 600ms 窗口内点攻击技能会在 battle:skill
    // 事件发出之前被静默吞掉（无声 / 无伤害 / 无日志）；防御技能没有动画锁照常能用，恰好给了「轮到我了」的手感，
    // 接着出招必撞窗口 → 必现。双方动画移动的是不同 actor（敌人冲程 vs 玩家冲程），并发没有位置冲突。
    P.playEnemyAttackAnimation = function (hitCallback, endCallback, opts) {
        const b3d = this.battleScene;
        if (!b3d || !b3d.enemy || !b3d.player) return;
        if (b3d.isEnemyActing) return;
        b3d.isEnemyActing = true;
        const enemy = b3d.enemy, player = b3d.player;
        const originalX = enemy.position.x;
        const attackRange = (player.position.x - originalX) * 0.72;
        const startTime = Date.now(), animationDuration = 600;
        const o = opts || {};
        let hitFired = false, trailT = 0;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            rushTimeline(enemy, originalX, originalX + attackRange, progress, Math.sin(progress * Math.PI) * 0.12);
            // S7：敌人冲程拖尾（暗红——受击红和 fx-burst 红的中间值，读得出「这是敌人的攻势」）
            if (progress > 0.3 && progress < 0.7 && Date.now() - trailT > 28) {
                trailT = Date.now();
                this._b2dTrail(b3d, enemy.position.x, { r: 0.75, g: 0.25, b: 0.25 }, false);
            }
            if (!hitFired && progress >= 0.45) {
                hitFired = true;
                if (o.hit !== false) this.hitFx(player, { kind: 'enemy', crit: o.crit === true, boss: o.boss === true });
                this._b2dFireHit(b3d, hitCallback);
            }
            if (progress < 1) requestAnimationFrame(step);
            else { enemy.position.x = originalX; enemy.rotation.z = 0; b3d.isEnemyActing = false; if (endCallback) endCallback(); }
        };
        requestAnimationFrame(step);
        this.audioSystem.playSound('attack-sound', 1, 180);
    };

    // 多敌人：冲向指定目标
    P.playAttackAnimationToTarget = function (targetIndex, onHit, onComplete) {
        const b3d = this.battleScene;
        const target = b3d && b3d.battleEnemies && b3d.battleEnemies[targetIndex];
        if (!b3d || !b3d._b2d || !b3d.player || !target) return;
        if (b3d.isAttacking) return;
        b3d.isAttacking = true;
        const player = b3d.player;
        const originalX = player.position.x;
        const attackRange = (target.position.x - originalX) * 0.72;
        const startTime = Date.now(), animationDuration = 500;
        let hitFired = false, trailT = 0;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            rushTimeline(player, originalX, originalX + attackRange, progress, -Math.sin(progress * Math.PI) * 0.12);
            // S7：拖尾 + 命中光效，和单敌普攻同一语汇
            if (progress > 0.3 && progress < 0.7 && Date.now() - trailT > 28) {
                trailT = Date.now();
                this._b2dTrail(b3d, player.position.x, B2D.ATTACK_TRAIL_COLOR, false);
            }
            if (!hitFired && progress >= 0.45) {
                hitFired = true;
                const ta = b3d._b2dState && b3d._b2dState.actors.get(target);
                if (ta) {
                    const tp = B2D.torso(ta);
                    this.spawnFx(b3d, 'fx-slash', tp.x, tp.y, { tint: B2D.ATTACK_FX_TINT, scale: Math.max(0.7, (ta.width || 60) / 180), rot: (Math.random() - 0.5) * 1.2, dur: 260, grow: 1.35 });
                    // S8.1：命中包（多敌普攻与单敌同一语言）
                    this._b2dImpactPack(b3d, tp.x, tp.y, { col: B2D.ATTACK_FX_TINT, groundY: ta.baseY });
                }
                this._b2dFireHit(b3d, onHit);
            }
            if (progress < 1) requestAnimationFrame(step);
            else { player.position.x = originalX; player.rotation.z = 0; b3d.isAttacking = false; if (onComplete) onComplete(); }
        };
        requestAnimationFrame(step);
        this.audioSystem.playSound('attack-sound', 1, 200);
    };

    // 防御姿态：回调（扣蓝 + defenseActive）同步先执行——玩家点下去的同一帧就进入防御、护盾显示，
    // 后撤半步 + 下蹲只是姿态演出随后播。场景未就绪时回调也必须执行（原来直接 return 把防御效果丢了）
    P.playDefenseAnimation = function (callback) {
        const b3d = this.battleScene;
        if (callback) { callback(); if (b3d && b3d._b2d && typeof this.updateHealthBars === 'function') this.updateHealthBars(); }
        if (!b3d || !b3d._b2d || !b3d.player) return;
        const player = b3d.player, st = b3d._b2dState;
        const a = st.actors.get(player);
        if (!a) return;
        const startTime = Date.now(), animationDuration = 600;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            // 后撤半步 + 下蹲（压扁），像"稳住架势"
            player.position.x = a.homeX - Math.sin(progress * Math.PI) * 18;
            if (a.sprite) a.sprite.scale.y = a._baseScaleY * (1 - Math.sin(progress * Math.PI) * 0.08);
            if (progress < 1) requestAnimationFrame(step);
            else { player.position.x = a.homeX; if (a.sprite) a.sprite.scale.y = a._baseScaleY; }
        };
        requestAnimationFrame(step);
    };

    P.playEnemyHitAnimation = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const a = b3d.enemy && b3d._b2dState.actors.get(b3d.enemy);
        if (!a) return;
        this._b2dHit(a, 'enemy');
    };

    P.playPlayerHitAnimation = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const a = b3d.player && b3d._b2dState.actors.get(b3d.player);
        if (!a) return;
        this._b2dHit(a, 'player');
    };

    P.playPetHitAnimation = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const a = b3d.pet && b3d._b2dState.actors.get(b3d.pet);
        if (!a) return;
        this._b2dHit(a, 'pet');
    };

    // 命中回调统一出口：逻辑层在回调里扣 hp / 灵力，这里紧接着刷血条 —— 命中那一帧血条就变，
    // 不用等整个回合（敌方回合结束）结束才 updateHealthBars（那正是"血条滞后"的来源）。
    // 逻辑层自己也会在回合末再刷一次，重复调用无害（幂等）。
    P._b2dFireHit = function (b3d, cb) {
        if (typeof cb === 'function') cb();
        if (this.battleScene === b3d && b3d && b3d._b2d && typeof this.updateHealthBars === 'function') this.updateHealthBars();
    };

    // opts（S4a，可选）：{ target, crit, color }——命中那一刻在目标躯干放 fx-slash（灵宠色：color {r,g,b} / 场景里灵宠的 info / 兜底绿）+ 目标受击，
    //   暴击叠 fx-ring。target = 多敌人时逻辑层传 battleEnemies[i]，不传 = b3d.enemy / battleEnemies[0]。
    //   没灵宠模型时同步结算（伤害与击杀不能被吞），命中特效照样放——玩家反馈的正是「宠物和敌人攻击没有特效」
    P.playPetAttackAnimation = function (onHit, opts) {
        const b3d = this.battleScene;
        const o = opts || {};
        const pet = b3d && b3d._b2d ? b3d.pet : null;
        const targetShell = B2D.attackTargetShell(b3d, o.target);
        const fireHit = (cb) => {
            if (b3d && b3d._b2d) {
                const petA = pet && b3d._b2dState.actors.get(pet);
                // 灵宠色：o.tint（int，直接给）> o.color（{r,g,b}，逻辑层从 pet.color 传）> 场景里灵宠 actor 的 info > petColor 兜底绿
                const tint = o.tint !== undefined ? o.tint : B2D.rgbToInt(o.color, B2D.petColor(petA && petA.info));
                this.hitFx(targetShell, { kind: 'pet', crit: o.crit === true, tint });
            }
            // 命中那一帧血条就变（_b2dFireHit = 回调 + updateHealthBars）；场景没了就直接调
            if (cb) { if (b3d && b3d._b2d) this._b2dFireHit(b3d, cb); else cb(); }
        };
        // 没有灵宠模型（没灵宠 / 场景没建好）：直接同步结算，和原实现一致（伤害与击杀不能被吞掉）
        if (!pet || !b3d._b2dState.actors.has(pet)) { fireHit(onHit); if (b3d && b3d._b2d) this.updateHealthBars(); return; }
        const st = b3d._b2dState;
        const a = st.actors.get(pet);
        const originalX = pet.position.x;
        const targetX = (targetShell && targetShell.position.x) || originalX + 200;
        const rushRange = (targetX - originalX) * 0.6;
        const startTime = Date.now(), duration = 400;
        let hitFired = false, trailT = 0;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const elapsed = Date.now() - startTime;
            const progress = Math.min(elapsed / duration, 1);
            if (progress < 0.4) {
                pet.position.x = originalX + Math.sin(progress / 0.4 * Math.PI / 2) * rushRange;
            } else {
                const rp = (progress - 0.4) / 0.6;
                pet.position.x = originalX + rushRange - Math.sin(rp * Math.PI / 2) * rushRange;
            }
            // 冲刺时跳跃
            pet.position.y = a.homeY + Math.sin(Math.min(progress / 0.4, 1) * Math.PI) * 40;
            // S7：灵宠冲程拖尾（灵宠色；yRatio 0.3——灵宠矮，挂点低一点）
            if (progress > 0.15 && progress < 0.45 && Date.now() - trailT > 28) {
                trailT = Date.now();
                this._b2dTrail(b3d, pet.position.x, B2D.rgbToInt(o.color, B2D.petColor(a.info)), false, 0.3);
            }
            // 命中点 35%：单边阈值 + hitFired 去重（掉帧也不会漏）
            if (!hitFired && progress >= 0.35) { hitFired = true; fireHit(onHit); onHit = null; }
            if (progress < 1) requestAnimationFrame(step);
            else {
                pet.position.x = originalX; pet.position.y = a.homeY;
                // 兜底：极端掉帧导致 onHit 从未触发时补一次（伤害结算与敌人死亡处理一定执行）
                if (!hitFired && onHit) { fireHit(onHit); onHit = null; }
            }
        };
        requestAnimationFrame(step);
        if (this.audioSystem) this.audioSystem.playSound('attack-sound', 0.6, 100);
    };

    // ==================== 副本连战：只换敌人，场景复用（替代 enemy-models.replaceEnemyInBattle） ====================

    // 场景就绪后执行（createBattleScene 是异步的；已就绪则直接跑）
    P._b2dWhenReady = function (b3d, fn) {
        const st = b3d && b3d._b2dState;
        if (!st) return;
        if (b3d.isSceneReady) { fn(); return; }
        const prev = st.onReady;
        st.onReady = () => { if (prev) prev(); fn(); };
    };

    P.replaceEnemyInBattle = function (newEnemy) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d || !b3d.scene) { console.error('战斗场景未初始化'); return; }
        const st = b3d._b2dState;
        this.transientState.enemy = newEnemy;
        const url = B2D.enemyUrl(newEnemy);
        this._b2dWhenReady(b3d, () => {
            // 卸掉旧敌人（含多敌人列表）
            const old = b3d.battleEnemies && b3d.battleEnemies.length ? b3d.battleEnemies.filter(Boolean) : (b3d.enemy ? [b3d.enemy] : []);
            b3d.battleEnemies = null;
            for (const shell of old) { const a = st.actors.get(shell); if (a) this._b2dRemoveActor(b3d, a); }
            b3d.enemy = null;
            b3d.enemyHealthBar = null; b3d.enemyEnergyBar = null;
            const add = (tex) => {
                if (this.battleScene !== b3d) return;
                const e = this._b2dAddEnemy(b3d, newEnemy, tex, 0);
                b3d.enemy = e.shell;
                this.createHealthBars();
                b3d.isAttacking = false;
                b3d.isEnemyActing = false;   // 换敌人重置敌人回合锁（副本连战：旧敌人动画不再锁新敌人的反击）
                // 重置击败标志（关键！否则新敌人血条不会更新）
                b3d.enemyDefeated = false;
                b3d.enemyIsFlying = !!newEnemy.isFlying;
                this.updateHealthBars();
            };
            if (url) B2D.loadTex(url).then(tex => add(tex)); else add(null);
        });
    };

    // 灵宠模型（petSystem.activatePetForBattle 调用）。场景已就绪时立即加入，否则等 createBattleScene 建好后再加
    P.createPetModel = function (battlePet) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const st = b3d._b2dState;
        const url = B2D.petUrl(battlePet);
        this._b2dWhenReady(b3d, () => {
            if (b3d.pet) { const a = st.actors.get(b3d.pet); if (a) this._b2dRemoveActor(b3d, a); b3d.pet = null; }
            b3d.petHealthBar = null; b3d.petEnergyBar = null;
            const add = (tex) => {
                if (this.battleScene !== b3d) return;
                this._b2dAddPet(b3d, battlePet, tex);
                this.createHealthBars();
                this.updateHealthBars();
            };
            if (url) B2D.loadTex(url).then(tex => add(tex)); else add(null);
        });
    };

    // ==================== 多敌人战斗 ====================

    P.createMultiEnemyBattleScene = function (enemies) {
        if (!enemies || enemies.length === 0) return;
        this.createBattleScene(enemies[0]);
        const b3d = this.battleScene;
        if (!b3d) return;
        const st = b3d._b2dState;
        // createBattleScene 是异步建场景的；等就绪后把单敌人换成多敌人站位
        st.onReady = () => {
            if (b3d.enemy) { const a = st.actors.get(b3d.enemy); if (a) this._b2dRemoveActor(b3d, a); b3d.enemy = null; }
            b3d.battleEnemies = [];
            b3d.enemyHealthBar = null; b3d.enemyEnergyBar = null;
            Promise.all(enemies.map(e => { const u = B2D.enemyUrl(e); return u ? B2D.loadTex(u) : Promise.resolve(null); })).then(texes => {
                if (this.battleScene !== b3d) return;
                enemies.forEach((e, i) => {
                    const a = this._b2dAddEnemy(b3d, e, texes[i], i);
                    a.shell.metadata.index = i;
                    b3d.battleEnemies.push(a.shell);
                    // 点击选择目标
                    if (a.sprite && a.sprite.on) a.sprite.on('pointertap', () => { if (typeof this.selectBattleTarget === 'function') this.selectBattleTarget(i); });
                });
                b3d.enemy = b3d.battleEnemies[0];
                b3d.enemyIsFlying = !!enemies[0].isFlying;
                this.createHealthBars();
                this.updateHealthBars();
            });
        };
    };

    P._b2dRemoveActor = function (b3d, a) {
        const st = b3d._b2dState;
        st.actors.delete(a.shell);
        a.container.destroy({ children: true });
        if (a.shadow) a.shadow.destroy();
        if (a.ring) a.ring.destroy();
        if (a.aura) a.aura.destroy();
        if (a.selRing) a.selRing.destroy();
    };

    // 目标高亮：多敌人战斗用金色脚圈标出当前目标；单敌人场景只调 tint
    P.highlightTarget = function (targetIndex) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const st = b3d._b2dState;
        const list = (b3d.battleEnemies && b3d.battleEnemies.length) ? b3d.battleEnemies : (b3d.enemy ? [b3d.enemy] : []);
        for (let i = 0; i < list.length; i++) {
            const shell = list[i];
            if (!shell) continue;   // 已被击败的位置是 null（保留下标）
            const a = st.actors.get(shell);
            if (!a) continue;
            const on = list.length > 1 ? i === targetIndex : true;
            // 目标：原色 + 脚底金圈；非目标：略压暗（普通怪 baseTint 本身是白色，仅靠圈区分不够醒目）
            a.tintNow = on ? (a.baseTint || 0xffffff) : 0xa8a8a8;   // 受击闪白结束后恢复到这个值
            if (a.sprite && a.sprite.tint !== undefined && !a.hitAnim) a.sprite.tint = a.tintNow;
            if (list.length > 1) {
                if (!a.selRing) {
                    a.selRing = new PIXI.Graphics();
                    st.actorLayer.addChild(a.selRing);
                }
                const w = (a.width || 100) * 0.5;
                a.selRing.clear().ellipse(0, 0, w, w * 0.28).stroke({ width: 3, color: 0xffd54f, alpha: 0.95 });
                a.selRing.position.set(a.home.x, a.home.y);
                a.selRing.visible = on;
            }
        }
    };

    // 多敌人战斗：移除一个被击败的敌人（倒下动画后销毁）
    P.removeEnemyModel = function (index) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const st = b3d._b2dState;
        const list = (b3d.battleEnemies && b3d.battleEnemies.length) ? b3d.battleEnemies : null;
        const shell = list ? list[index] : null;
        if (!shell) return;
        const a = st.actors.get(shell);
        // 倒下动画：position.y 按 3D 单位下沉（1 单位 = 半个身高）+ rotation.z 旋转 + 淡出，结束后移除
        if (a) {
            // 被击败：先把血条扣到 0（白条残影继续追），再播倒下淡出
            if (a.bar) a.bar.scaling.x = 0;
            const y0 = shell.position.y, r0 = shell.rotation.z;
            a.fall = { t0: Date.now(), dur: 600 };
            // 保留下标：battleEnemies[index] = null（逻辑层按 transientState.enemies 的下标选目标，下标必须一一对应）
            if (list) list[index] = null;
            if (b3d.enemy === shell) b3d.enemy = null;
            const step = () => {
                if (this.battleScene !== b3d || !st.actors.has(shell)) return;
                const p = Math.min(1, (Date.now() - a.fall.t0) / a.fall.dur);
                shell.position.y = y0 - p * 1.5;
                shell.rotation.z = r0 + p * Math.PI / 2;
                a.container.alpha = 1 - p * 0.9;
                if (p < 1) requestAnimationFrame(step);
                else this._b2dRemoveActor(b3d, a);
            };
            requestAnimationFrame(step);
        }
    };

    // ==================== 血条（与原 models.js 接口一致；血条壳已挂在角色容器上，这里只登记引用 + 更新比例） ====================

    P.createHealthBar = function (color) { return B2D.makeBarShell(color || 0xff0000, 90); };

    P.createHealthBars = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const st = b3d._b2dState;
        const pick = (shell) => { const a = shell && st.actors.get(shell); return a || null; };
        const p = pick(b3d.player);
        if (p) { b3d.playerHealthBar = p.bar; b3d.playerEnergyBar = p.barE; }
        const e = pick(b3d.enemy);
        if (e) { b3d.enemyHealthBar = e.bar; b3d.enemyEnergyBar = e.barE; }
        const pet = pick(b3d.pet);
        if (pet) { b3d.petHealthBar = pet.bar; b3d.petEnergyBar = pet.barE; }
    };

    // 逻辑层直接改 battleScene.*HealthBar.scaling.x / isVisible（models.js 旧约定）→ 壳的 setter 已映射到比例，这里只需读状态

    P.updateHealthBars = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const ps = this.persistentState.player;
        let maxHp = ps.maxHp || 100, maxE = ps.maxEnergy || 100;
        // 玩家实际最大生命 / 灵力含装备、境界、VIP 加成（getActualStats）；用基础值算比例会在实际血量 > 基础上限时一直钳在 1
        if (typeof this.getActualStats === 'function') {
            try {
                const actual = this.getActualStats() || {};
                if (Number(actual.maxHp) > 0) maxHp = Number(actual.maxHp);
                if (Number(actual.maxEnergy) > 0) maxE = Number(actual.maxEnergy);
            } catch (_) { /* 最小测试桩 / 属性未就绪 → 回退 persistentState 上限 */ }
        }
        const hp = Math.max(0, ps.hp || 0), en = Math.max(0, ps.energy || 0);
        const pct = (v, m) => (m > 0 ? Math.max(0, Math.min(1, v / m)) : 0);
        if (b3d.playerHealthBar) b3d.playerHealthBar.scaling.x = pct(hp, maxHp);
        if (b3d.playerEnergyBar) b3d.playerEnergyBar.scaling.x = pct(en, maxE);
        const enemies = (b3d.battleEnemies && b3d.battleEnemies.length) ? b3d.battleEnemies : (b3d.enemy ? [b3d.enemy] : []);
        for (const shell of enemies) {
            if (!shell) continue;
            const info = shell.metadata && shell.metadata.info;
            const a = b3d._b2dState.actors.get(shell);
            if (!a || !info) continue;
            a.bar.scaling.x = pct(info.hp, info.maxHp);
            // 灵力条：只有真的会用灵力的敌人才显示（普通怪 maxEnergy 为 0 / 未定义 → 一条空蓝条没有意义）
            if (a.barE) {
                const eMax = Number(info.maxEnergy) || 0;
                a.barE.isVisible = eMax > 0 && !(shell === b3d.enemy && b3d.enemyDefeated);
                if (eMax > 0) a.barE.scaling.x = pct(info.energy || 0, eMax);
            }
            // 被击败：血条先扣到 0（白条残影开始追），白条还在追时保持可见，追完由 _b2dTick 隐藏
            const defeated = shell === b3d.enemy && b3d.enemyDefeated;
            a.bar.isVisible = !defeated || !!(a.bar.ghost && a.bar.ghost.visible);
        }
        const pets = this.transientState.pets;
        if (b3d.petHealthBar && pets && pets.length) {
            const pt = pets[0];
            b3d.petHealthBar.scaling.x = pct(pt.hp, pt.maxHp);
            if (b3d.petEnergyBar) b3d.petEnergyBar.scaling.x = pct(pt.energy || 0, pt.maxEnergy || 100);
        }
        // 防御护盾的有无（原 models.js 在这里同步护盾显隐；2D 版防御姿态和护盾是同一个蓝色椭圆，见 createDefenseEffect）
        if (ps.defenseActive || ps.shieldValue > 0) {
            if (!b3d.defenseShield) this.createDefenseEffect();
        } else if (b3d.defenseShield) {
            this.removeDefenseEffect();
        }
        // 技能冷却显示同步（2026-12-28）：每个回合结束（攻击 / 反击 / 宠物）都会刷血条 → 顺带刷新技能按钮
        // 的冷却遮罩和剩余回合数。技能释放时冷却刚登记（本回合显示中），下一回合开始 _beginCombatTurn 递减。
        if (typeof this.updateSkillCooldownDisplay === 'function') {
            this.updateSkillCooldownDisplay();
        }
    };

    // ==================== 防御 / 护盾（几何体版本） ====================

    P.createDefenseEffect = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d || !b3d.player) return;
        const st = b3d._b2dState, a = st.actors.get(b3d.player);
        if (!a || b3d.defenseShield) return;
        const g = new PIXI.Graphics();
        const w = (a.width || 100) * 0.6, h = (a.height || 200) * 0.62;
        g.ellipse(0, -(a.height || 200) * 0.5, w, h).fill({ color: 0x64b5f6, alpha: 0.18 }).stroke({ width: 3, color: 0x90caf9, alpha: 0.9 });
        a.container.addChildAt(g, 1);
        b3d.defenseShield = { g, a };
        b3d.defenseEffect = b3d.defenseShield;
        // 呼吸
        st.effects.push({ t0: Date.now(), dur: 1e9, g: null, persist: [g], update: (p, e) => { g.alpha = 0.75 + Math.sin(Date.now() * 0.004) * 0.2; g.x = 0; } });
    };

    P.removeDefenseEffect = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        if (b3d.defenseShield) {
            const s = b3d.defenseShield;
            if (s.g && s.g.parent) s.g.parent.removeChild(s.g);
            if (s.g) { try { s.g.destroy(); } catch (_) { /* ignore */ } }
            const st = b3d._b2dState;
            const i = st.effects.findIndex(e => e.persist && e.persist[0] === s.g);
            if (i >= 0) { st.effects[i].persist = null; st.effects.splice(i, 1); }
            b3d.defenseShield = null; b3d.defenseEffect = null;
        }
    };

    // ==================== 胜负演出（逻辑层 combatlogic.showEnemyDefeatedAnimation / game.showPlayerDefeatedAnimation 自己改 position/rotation） ====================

    // 退出战斗：combatlogic.closeBattleModal 会 engine.dispose() + 清容器 + battleScene = null + restoreMapScene
    // 这里只需保证 dispose 彻底（_b2dDestroy）；closeBattleModal 的"清容器"会对已移除的 canvas 容器再清一遍，无害。

    // ==================== 目标位置：给特效 / 伤害数字 ====================

    // 把逻辑层传来的 target（角色壳）或 position（裸坐标 {x,y,z}）转成画布像素坐标。
    // 忽略传入的 y（3D 躯干高度 1.0），按角色实际躯干算。
    B2D.resolvePos = function (game, target, position) {
        const st = B2D.state(game);
        if (!st) return null;
        let a = null;
        if (target && st.actors.has(target)) a = st.actors.get(target);
        if (!a && target && target.metadata && target.metadata.actor && st.actors.has(target)) a = st.actors.get(target);
        const pos = position || (target && typeof target.x === 'number' ? target : (target && target.position) || null);
        if (!a && pos && typeof pos.x === 'number') {
            // 只给了坐标：按 x 找最近的角色
            let best = null, bd = Infinity;
            for (const [, x] of st.actors) { const d = Math.abs(x.shell.position.x - pos.x); if (d < bd) { bd = d; best = x; } }
            a = best;
        }
        if (!a) return null;
        const sh = a.shell;
        return {
            x: sh.position.x,
            y: (a.baseY || 0) - sh.position.y * ((a.height || 100) * 0.5) - (a.height || 100) * 0.55,
            actor: a
        };
    };

    // 残影拖尾（技能冲刺）
    P._b2dTrail = function (b3d, x, color, lucky, yRatio) {
        const st = b3d._b2dState;
        if (!st) return;   // 最小战斗壳（enemyHitCallback 回归测试）没有 _b2dState——和 spawnFx 一样静默跳过，动画本体不受影响
        const a = st.actors.get(b3d.player);
        if (!a) return;
        const g = new PIXI.Graphics();
        const col = (typeof color === 'number') ? color : ((Math.round((color.r || 0) * 255) << 16) | (Math.round((color.g || 0) * 255) << 8) | Math.round((color.b || 0) * 255)) >>> 0;
        g.circle(0, -(a.height || 100) * (yRatio === undefined ? 0.45 : yRatio), (a.width || 60) * 0.35).fill({ color: lucky ? 0xffd54f : col, alpha: 0.35 });
        g.x = x; g.y = a.baseY || 0;
        st.fxLayer.addChild(g);
        // v3.10：t0 锚战斗钟（effects 由 _b2dTick 用 B2D.now 步进——t0 留在墙钟域则顿帧期间进度为负，alpha 超发）
        st.effects.push({ g, t0: B2D.now(b3d), dur: 260, trail: true, update: (p) => { g.alpha = (1 - p) * 0.6; g.scale.set(1 + p * 0.6); } });
    };

    // 普攻拖尾 / 命中光效色（青白「灵气」——技能用元素色，普攻中性色不抢戏；S7）
    B2D.ATTACK_TRAIL_COLOR = { r: 0.7, g: 0.92, b: 0.95 };
    B2D.ATTACK_FX_TINT = 0xb3ebf2;
})();
