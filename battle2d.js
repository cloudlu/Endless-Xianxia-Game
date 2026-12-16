// battle2d.js — 2D Q 版战斗场景核心（PixiJS），替换原 Babylon 3D 战斗（battle3d.js / models.js / enemy-models.js）
//
// 设计要点（与 qmap.js 一致）：
//   1. 保持 this.battleScene 的句柄形状：player / enemy / battleEnemies[] / pet / engine.dispose() / isAttacking /
//      enemyDefeated / playerDefeated / playerStartX / enemyStartX / *HealthBar.scaling.x 等。
//      逻辑层（combatlogic.js / game.js / dungeon.js / petSystem.js）零改动，只是 position 的单位从 3D 世界单位变成像素。
//   2. 角色立绘直接复用地图的 Q 版资源：玩家 Images/qstyle/{gender}-{tier}-cut.webp，怪物 window.__qmapEnemyArt[id]，
//      灵宠 Images/qstyle/pet-{typeId}-{stage}-cut.webp（立绘缺失时用品质色光团兜底，功能不受影响）。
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

    // 供特效 / 文字模块复用
    const B2D = window.__B2D = window.__B2D || {};
    B2D.Vec3 = function Vec3(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; };
    B2D.Vec3.prototype.clone = function () { return new B2D.Vec3(this.x, this.y, this.z); };
    B2D.Vec3.prototype.add = function (v) { return new B2D.Vec3(this.x + v.x, this.y + v.y, this.z + v.z); };
    B2D.Vec3.prototype.copyFrom = function (v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; };
    B2D.Vec3.prototype.set = function (x, y, z) { this.x = x; this.y = y; this.z = z; return this; };
    B2D.state = (game) => game.battleScene && game.battleScene._b2dState;
    const Vec3 = B2D.Vec3;

    // ==================== 资源 ====================

    const HERO_TIERS = [2, 4, 6, 8];   // 每档的上界（不含）：realm < 2 → 组1，< 4 → 组2 ...（与 qmap 一致）
    B2D.heroUrl = function (game) {
        const g = game && game._user && game._user.gender;
        const gender = (g === '女' || g === 'female') ? 'female' : 'male';
        const realm = (game && game.persistentState.player && game.persistentState.player.realm && game.persistentState.player.realm.currentRealm) || 0;
        let tier = 0;
        while (tier < HERO_TIERS.length && realm >= HERO_TIERS[tier]) tier++;
        return `Images/qstyle/${gender}-${tier + 1}-cut.webp`;
    };
    // 怪物立绘：复用 qmap 的 ENEMY_ART（qmap.js 末尾挂到 window.__qmapEnemyArt，同一份真相源）
    B2D.enemyUrl = function (info) {
        const id = info && (info.id || (info.baseName && info.id) || (info.metadata && info.metadata.info && info.metadata.info.id));
        const t = window.__qmapEnemyArt;
        return (id && t && t[id]) || null;
    };
    // 灵宠：进化阶段按等级（与 petTypes.evolveLevels = [1,10,30] 一致）
    // 进化阶段号（1 起）：level 达到的最大 evolveLevels 下标 + 1。与 petSystem.getEvolutionStage 同规则
    B2D.stageOf = function (level, evolveLevels) {
        const l = (level || 1), ev = Array.isArray(evolveLevels) && evolveLevels.length ? evolveLevels : [1, 10, 30];
        let s = 1;
        for (let i = 0; i < ev.length; i++) if (l >= ev[i]) s = i + 1;
        return s;
    };
    B2D.petStage = function (petInfo) { return B2D.stageOf(petInfo && petInfo.level); };
    B2D.petUrl = function (petInfo) { return petInfo && petInfo.typeId ? `Images/qstyle/pet-${petInfo.typeId}-${B2D.petStage(petInfo)}-cut.webp` : null; };
    // 立绘朝向：AI 生成的图朝向不统一（一半朝左、一半朝右），qmap 的 ART_FACING 表记录每张原图脸朝哪边。
    // 想让角色脸朝 dir（+1 右 / -1 左）时 scale.x 的符号由表决定；没有 url（剪影兜底，画的就是朝左）或没有表 → 保持原逻辑
    B2D.scaleXFor = function (a, dir) {
        if (!a || !a.artUrl || typeof window.__qmapArtScaleX !== 'function') return dir;
        return window.__qmapArtScaleX(a.artUrl, dir);
    };
    B2D.petColor = function (petInfo) {
        const c = petInfo && petInfo.color;
        if (!c) return 0x4caf50;
        return ((Math.round(c.r * 255) << 16) | (Math.round(c.g * 255) << 8) | Math.round(c.b * 255)) >>> 0;
    };

    const texCache = {};
    B2D.loadTex = function (url) {
        if (!texCache[url]) texCache[url] = PIXI.Assets.load(url).catch(() => null);
        return texCache[url];
    };

    // 血条壳：兼容 battleScene.*HealthBar 的 scaling.x / position / isVisible（与 qmap makeBarShell 同形状）。
    // 逻辑层直接写 bar.scaling.x = 0.5（models.js 旧约定）→ setter 把它映射成填充比例
    // 残影（ghost）：掉血时白条先停在旧值、再慢慢缩到新值（格斗游戏的标准做法），回血时直接同步不出现。
    // ghost 挂在壳的 node 里、画在主条之下；需要每帧 stepGhost(now, dt)（_b2dTick 负责）
    B2D.GHOST_HOLD = 450;     // 掉血后白条停留（毫秒）
    B2D.GHOST_DRAIN = 900;    // 之后从旧值缩到新值所用的时间（毫秒）
    // 底图加载失败时的纯色底（按地图类型取大地色），没有的用通用青灰
    B2D.FALLBACK_BG = {
        'xianxia-mountain': 0x4a5d73, 'xianxia-beach': 0x6b8fa3, 'xianxia-plains': 0x5f7a4a, 'xianxia-canyon': 0x8a5a3c,
        'xianxia-desert': 0xb89a62, 'xianxia-lake': 0x4f7a8a, 'xianxia-forest': 0x3f5e3a, 'xianxia-volcano': 0x5a3028,
        'xianxia-cave': 0x3a3640, 'xianxia-heaven': 0x8aa3c0
    };
    B2D.makeBarShell = function (color, width, opts) {
        opts = opts || {};
        const g = new PIXI.Graphics();
        const ghostG = opts.ghost === false ? null : new PIXI.Graphics();
        const shell = {
            node: g, color, width: width || 90, _ratio: 1,
            position: { x: 0, y: 0, z: 0 },
            parent: null,
            get isVisible() { return g.visible; },
            set isVisible(v) { g.visible = !!v; shell.draw(); },
            get ratio() { return this._ratio; },
            setRatio(r) {
                r = Math.max(0, Math.min(1, r));
                const was = this._ratio;
                this._ratio = r;
                if (ghostG) {
                    if (r < was) {                       // 掉血：白条停在旧值（若已有白条在追，保留更早的旧值）
                        if (!shell.ghost.visible) shell.ghost.ratio = was;
                        shell.ghost.hold = B2D.GHOST_HOLD; shell.ghost.visible = true;
                    } else if (r > was) {                 // 回血：白条直接同步并隐藏
                        shell.ghost.ratio = r; shell.ghost.visible = false;
                    }                                     // 不变：不动白条（它可能正在追）
                }
                this.draw();
            },
            ghost: ghostG ? { node: ghostG, ratio: 1, hold: 0, visible: false } : null,
            draw() {
                const w = this.width;
                g.clear();
                g.rect(-w / 2 - 2, -2, w + 4, 14).fill(0x26150f);
                if (this._ratio > 0) g.rect(-w / 2, 0, w * this._ratio, 10).fill(this.color);
                if (ghostG) {
                    const show = g.visible && shell.ghost.visible;         // 主条隐藏时白条也不显示
                    ghostG.visible = !!show;
                    ghostG.clear();
                    if (show && shell.ghost.ratio > this._ratio) {
                        ghostG.rect(-w / 2 + w * this._ratio, 0, w * (shell.ghost.ratio - this._ratio), 10).fill({ color: 0xfff3c4, alpha: 0.85 });
                    }
                }
            },
            stepGhost(now, dt) {
                const gh = shell.ghost;
                if (!ghostG || !gh || !gh.visible) return;
                if (gh.hold > 0) { gh.hold -= dt; return; }      // 停留期：白条不动
                // 从旧值缩到当前值：按比例速度缩（满条 → 空条用 GHOST_DRAIN 毫秒），帧率无关
                const step = Math.min(50, dt) / B2D.GHOST_DRAIN;
                if (gh.ratio > shell._ratio + 0.004) { gh.ratio = Math.max(shell._ratio, gh.ratio - step); shell.draw(); }
                else { gh.ratio = shell._ratio; gh.visible = false; shell.draw(); }
            },
            dispose() { g.destroy(); if (ghostG) ghostG.destroy(); }
        };
        const self = shell;
        shell.scaling = {
            _x: 1,
            get x() { return this._x; },
            set x(v) { this._x = v; self.setRatio(typeof v === 'number' ? v : 1); },
            y: 1, z: 1
        };
        shell.draw();
        return shell;
    };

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

    // useSkill 包装（挂一次）：防御 / 治疗 / 闪避类技能在 useSkill 里同步扣蓝 / 回蓝 / 设防御姿态，
    // 但 combatlogic 只发飘字不刷条（要等敌人回合结束）。呈现层在它返回时立刻刷一次（幂等）。
    // combatlogic.js 在 battle2d.js 之后加载，所以不能在文件加载时包装——第一次建战斗场景时挂
    P._b2dWrapUseSkill = function () {
        const proto = Object.getPrototypeOf(this);
        const orig = proto && proto.useSkill;
        if (typeof orig !== 'function' || orig.__b2dWrapped) return;
        const wrapped = function (...args) {
            const r = orig.apply(this, args);
            if (this.battleScene && this.battleScene._b2d && typeof this.updateHealthBars === 'function') this.updateHealthBars();
            return r;
        };
        wrapped.__b2dWrapped = true;
        Object.defineProperty(proto, 'useSkill', { value: wrapped, writable: true, configurable: true, enumerable: orig.enumerable !== false });
    };

    // 创建 2D 战斗场景（替代 battle3d.createBattleScene）
    P.createBattleScene = function (enemyInfo) {
        this._b2dWrapUseSkill();
        if (this.moveAnimationId) { cancelAnimationFrame(this.moveAnimationId); this.moveAnimationId = null; }
        if (this.movementInterval) { clearInterval(this.movementInterval); this.movementInterval = null; }
        if (this.moveTimer) { clearTimeout(this.moveTimer); this.moveTimer = null; }
        this.isMoving = false;

        this.audioSystem.playSound('battle-music');
        const enemyInfoPanel = document.getElementById('enemy-info-panel');
        if (enemyInfoPanel) enemyInfoPanel.classList.add('hidden');
        const battleModal = document.getElementById('battle-modal');
        if (battleModal) battleModal.classList.remove('hidden');
        this.transientState.battle.inBattle = true;

        // 卸掉之前的场景壳：地图壳（this.mapScene）或上一场战斗壳（this.battleScene）。
        // 拆分 battle3D 之后不再需要 _b2d / _qmap 标志来区分——两个属性就是两种壳。
        if (this.battleScene) this._b2dDestroy(this.battleScene);
        if (this.mapScene) { try { this.mapScene.engine.dispose(); } catch (e) { /* ignore */ } this.mapScene = null; }

        const container = document.getElementById('battle-modal-3d-container');
        if (!container) { console.error('找不到 battle-modal-3d-container'); return; }
        while (container.firstChild) container.removeChild(container.firstChild);

        // 标题：怪物所在地图名
        const titleEl = document.getElementById('battle-scene-title');
        const bg = this.metadata && this.metadata.mapBackgrounds ? this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex] : null;
        if (titleEl) titleEl.textContent = (bg && bg.name) || '战斗';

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
            isAttacking: false, isPlayerHitAnimating: false, isEnemyHitAnimating: false,
            enemyDefeated: false, playerDefeated: false, enemyIsFlying: false,
            sceneType: (bg && bg.type) || null, isSceneReady: false,
            _b2dState: {
                app: null, stage: null, root: null, bgLayer: null, actorLayer: null, fxLayer: null, flashLayer: null,
                actors: new Map(), effects: [], rafId: 0, running: false, disposed: false, lastT: 0,
                playerHome: null, enemyHome: null, petHome: null, enemySlots: [], G: null,
                shake: null, flash: null, disposer: [], bgSprite: null, bgSeg: 1, bgDim: null, bgFill: null, onReady: null,
                ground: null, particles: [], particleKind: null, particleRect: null, lastFrame: 0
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
            Promise.all([
                this._b2dLoadBg(b3d, eInfo),
                B2D.loadTex(heroUrl),
                eUrl ? B2D.loadTex(eUrl) : Promise.resolve(null),
                pUrl ? B2D.loadTex(pUrl) : Promise.resolve(null)
            ]).then(([, heroTex, enemyTex, petTex]) => {
                if (this.battleScene !== b3d) return;
                const p = this._b2dAddActor(b3d, 'player', heroTex, { home: st.playerHome, facing: 1, artUrl: heroUrl, barColor: 0xff5252, energyColor: 0x42a5f5, barWidth: 150, tooltip: 'player' });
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
        const art = window.__qmapMapArt && window.__qmapMapArt[b3d.sceneType];
        let seg = 1;
        if (eInfo && Number.isInteger(eInfo.zone) && eInfo.zone >= 0 && eInfo.zone <= 2) {
            seg = eInfo.zone;
        } else if (eInfo && eInfo.position && typeof eInfo.position.x === 'number') {
            // 分界 = ±B/3（getZoneBounds(1) 的右端）；没有 map.js 时直接按 SIZES 算
            const B = (typeof this.getZoneBounds === 'function') ? this.getZoneBounds(1)[1] * 3
                     : (typeof SIZES !== 'undefined' && SIZES.MAP_HALF_WIDTH) || 117;
            seg = eInfo.position.x < -B / 3 ? 0 : eInfo.position.x > B / 3 ? 2 : 1;
        }
        st.bgSeg = seg;
        let tex = art ? await B2D.loadTex(art.segments[seg]) : null;
        if (!tex) tex = await B2D.loadTex('Images/qstyle/map-snow-1.webp');
        if (tex) {
            const sp = new PIXI.Sprite(tex);
            sp.anchor.set(0.5);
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
        st.bgDim.clear().rect(-W / 2 - 400, -H / 2 - 400, W + 800, H + 800).fill({ color: 0x000000, alpha: 0.42 });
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
        // 飞行怪：立绘抬高 0.4 身高，阴影留在地面。壳的 position.y 用 3D 单位（1 单位 = 半个身高），与 tick 的换算一致
        a.unitY = h * 0.5;
        a.homeY_units = a.flying ? (h * 0.4) / a.unitY : 0;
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
            // 剪影自己就是画成朝左的 → 不镜像（artUrl 置空，scaleXFor 直接返回 facing，再在这里把 facing 定为 +1）
            a.facing = 1;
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

    P._b2dTick = function (b3d) {
        const st = b3d._b2dState;
        if (!st.running) return;
        const now = Date.now();
        const dt = st.lastFrame ? Math.min(64, now - st.lastFrame) : 16.67;
        st.lastT = now; st.lastFrame = now;
        const t = now * 0.001;

        for (const [, a] of st.actors) {
            if (!a.sprite) continue;
            const sh = a.shell;
            // 血条残影：白条停留后慢慢追到新值
            if (a.bar) a.bar.stepGhost(now, dt);
            if (a.barE) a.barE.stepGhost(now, dt);
            // 飞行怪悬浮（倒地后停止浮动）；地面怪轻微呼吸
            const falling = Math.abs(sh.rotation.z) > 0.01;
            const bob = (a.flying && !falling) ? Math.sin(t * 2.4 + a.phase) * (a.height || 100) * 0.03 : 0;
            // position.y 对外是 3D 语义（逻辑层胜负演出按 -= 1.5 "单位"下沉；飞行悬浮高度也是单位）：
            // 渲染时 1 单位 = 半个身高，这样 1.5 单位的下沉在视觉上就是倒地
            const unitY = (a.height || 100) * 0.5;
            a.container.position.set(sh.position.x, (a.baseY || 0) - sh.position.y * unitY + bob + (a.extraOffsetY || 0));
            // 倒地旋转（逻辑层 showXxxDefeatedAnimation 改 shell.rotation.z）：以脚底为轴
            if (a.sprite.rotation !== sh.rotation.z) a.sprite.rotation = sh.rotation.z;
            a.sprite.scale.y = (a._baseScaleY || 1) * (1 + Math.sin(t * 2.2 + a.phase) * (a.flying ? 0 : 0.012));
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

    // 受击：后退 / 晃动 / 闪白。类型由 _b2dHit 决定
    P._b2dHit = function (a, kind) {
        a.hitAnim = { t0: Date.now(), dur: 380, kind, dx: (kind === 'enemy' ? 1 : -1) * 22 };
        if (a.sprite) a.sprite.tint = 0xffffff;
        if (a.kind === 'enemy') this.battleScene.isEnemyHitAnimating = true; else this.battleScene.isPlayerHitAnimating = true;
    };
    P._b2dStepHit = function (now, a) {
        const hp = a.hitAnim;
        const p = Math.min(1, (now - hp.t0) / hp.dur);
        if (p >= 1) {
            a.hitAnim = null; a.sprite.x = 0; a.sprite.tint = a.tintNow || a.baseTint;
            // 旋转交还给壳（胜负演出的倒地旋转可能正在进行，不能在这里清零）
            a.sprite.rotation = a.shell.rotation.z;
            if (a.kind === 'enemy') this.battleScene.isEnemyHitAnimating = false; else this.battleScene.isPlayerHitAnimating = false;
            return;
        }
        a.sprite.x = hp.dx * Math.sin(p * Math.PI);
        // 受击晃动叠加在壳的倒地旋转之上
        a.sprite.rotation = a.shell.rotation.z + (hp.dx > 0 ? 1 : -1) * 0.12 * Math.sin(p * Math.PI * 2) * (1 - p);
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
    // position.x 用像素；progress < 0.5 用 sin(progress·π)，和原实现一致
    function rushTimeline(shell, fromX, toX, progress, tilt) {
        const range = toX - fromX;
        if (progress < 0.5) shell.position.x = fromX + Math.sin(progress * Math.PI) * range;
        else shell.position.x = fromX + Math.sin((1 - progress) * Math.PI) * range;
        if (tilt !== undefined) shell.rotation.z = tilt;
        return shell.position.x;
    }

    P.playAttackAnimation = function (hitCallback, endCallback) {
        const b3d = this.battleScene;
        if (!b3d || b3d._qmap || !b3d.player || !b3d.enemy) return;   // _qmap = 探险地图壳，不是战斗场景
        if (b3d.isAttacking) return;   // 动画进行中忽略新操作（不执行任何回调，防止位置偏移）
        b3d.isAttacking = true;
        const player = b3d.player, enemy = b3d.enemy;
        const originalX = player.position.x;
        const attackRange = (enemy.position.x - originalX) * 0.72;   // 冲到敌人身前，不穿过
        const startTime = Date.now(), animationDuration = 500;
        let hitFired = false;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            rushTimeline(player, originalX, originalX + attackRange, progress, -Math.sin(progress * Math.PI) * 0.12);
            if (!hitFired && progress >= 0.45) { hitFired = true; this._b2dFireHit(b3d, hitCallback); }
            if (progress < 1) requestAnimationFrame(step);
            else { player.position.x = originalX; player.rotation.z = 0; b3d.isAttacking = false; if (endCallback) endCallback(); }
        };
        requestAnimationFrame(step);
        this.audioSystem.playSound('attack-sound', 1, 200);
    };

    P.playSkillAttackAnimation = function (isLuckyStrike = false, skillColor = { r: 0, g: 0.5, b: 1 }, hitCallback, endCallback) {
        const b3d = this.battleScene;
        if (!b3d || b3d._qmap || !b3d.player || !b3d.enemy) return;   // _qmap = 探险地图壳，不是战斗场景
        if (b3d.isAttacking) return;
        b3d.isAttacking = true;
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
            if (!hitFired && progress >= 0.45) { hitFired = true; this._b2dFireHit(b3d, hitCallback); }
            if (progress < 1) requestAnimationFrame(step);
            else { player.position.x = originalX; player.rotation.z = 0; b3d.isAttacking = false; if (endCallback) endCallback(); }
        };
        requestAnimationFrame(step);
    };

    P.playEnemyAttackAnimation = function (hitCallback, endCallback) {
        const b3d = this.battleScene;
        if (!b3d || b3d._qmap || !b3d.enemy || !b3d.player) return;   // _qmap = 探险地图壳，不是战斗场景
        if (b3d.isAttacking) return;
        b3d.isAttacking = true;
        const enemy = b3d.enemy, player = b3d.player;
        const originalX = enemy.position.x;
        const attackRange = (player.position.x - originalX) * 0.72;
        const startTime = Date.now(), animationDuration = 600;
        let hitFired = false;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            rushTimeline(enemy, originalX, originalX + attackRange, progress, Math.sin(progress * Math.PI) * 0.12);
            if (!hitFired && progress >= 0.45) { hitFired = true; this._b2dFireHit(b3d, hitCallback); }
            if (progress < 1) requestAnimationFrame(step);
            else { enemy.position.x = originalX; enemy.rotation.z = 0; b3d.isAttacking = false; if (endCallback) endCallback(); }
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
        let hitFired = false;
        const step = () => {
            if (this.battleScene !== b3d) return;
            const progress = Math.min((Date.now() - startTime) / animationDuration, 1);
            rushTimeline(player, originalX, originalX + attackRange, progress, -Math.sin(progress * Math.PI) * 0.12);
            if (!hitFired && progress >= 0.45) { hitFired = true; this._b2dFireHit(b3d, onHit); }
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

    P.playPetAttackAnimation = function (onHit) {
        const b3d = this.battleScene;
        const pet = b3d && b3d._b2d ? b3d.pet : null;
        // 没有灵宠模型（没灵宠 / 场景没建好）：直接同步结算，和原实现一致（伤害与击杀不能被吞掉）
        if (!pet || !b3d._b2dState.actors.has(pet)) { if (onHit) onHit(); if (b3d && b3d._b2d) this.updateHealthBars(); return; }
        const st = b3d._b2dState;
        const a = st.actors.get(pet);
        const originalX = pet.position.x;
        const targetX = (b3d.enemy && b3d.enemy.position.x) || (b3d.battleEnemies && b3d.battleEnemies[0] && b3d.battleEnemies[0].position.x) || originalX + 200;
        const rushRange = (targetX - originalX) * 0.6;
        const startTime = Date.now(), duration = 400;
        let hitFired = false;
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
            // 命中点 35%：单边阈值 + hitFired 去重（掉帧也不会漏）
            if (!hitFired && progress >= 0.35) { hitFired = true; if (onHit) { this._b2dFireHit(b3d, onHit); onHit = null; } }
            if (progress < 1) requestAnimationFrame(step);
            else {
                pet.position.x = originalX; pet.position.y = a.homeY;
                // 兜底：极端掉帧导致 onHit 从未触发时补一次（伤害结算与敌人死亡处理一定执行）
                if (!hitFired && onHit) { this._b2dFireHit(b3d, onHit); onHit = null; }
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
        const maxHp = ps.maxHp || 100, hp = Math.max(0, ps.hp || 0);
        const maxE = ps.maxEnergy || 100, en = Math.max(0, ps.energy || 0);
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
            a.bar.isVisible = !(shell === b3d.enemy && b3d.enemyDefeated);
        }
        const pets = this.transientState.pets;
        if (b3d.petHealthBar && pets && pets.length) {
            const pt = pets[0];
            b3d.petHealthBar.scaling.x = pct(pt.hp, pt.maxHp);
            if (b3d.petEnergyBar) b3d.petEnergyBar.scaling.x = pct(pt.energy || 0, pt.maxEnergy || 100);
        }
        // 防御护盾的有无（原 models.js 在这里同步护盾显隐）
        if (ps.defenseActive || ps.shieldValue > 0) {
            if (!b3d.defenseShield && typeof this.createDefenseEffect === 'function') this.createDefenseEffect();
        } else if (b3d.defenseShield && typeof this.removeShieldEffect === 'function') {
            this.removeShieldEffect();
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
    P.removeShieldEffect = P.removeDefenseEffect;
    P.removeAllDefenseEffects = function () { this.removeDefenseEffect(); };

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
    P._b2dTrail = function (b3d, x, color, lucky) {
        const st = b3d._b2dState, a = st.actors.get(b3d.player);
        if (!a) return;
        const g = new PIXI.Graphics();
        const col = ((Math.round((color.r || 0) * 255) << 16) | (Math.round((color.g || 0) * 255) << 8) | Math.round((color.b || 0) * 255)) >>> 0;
        g.circle(0, -(a.height || 100) * 0.45, (a.width || 60) * 0.35).fill({ color: lucky ? 0xffd54f : col, alpha: 0.35 });
        g.x = x; g.y = a.baseY || 0;
        st.fxLayer.addChild(g);
        st.effects.push({ g, t0: Date.now(), dur: 260, update: (p) => { g.alpha = (1 - p) * 0.6; g.scale.set(1 + p * 0.6); } });
    };
})();
