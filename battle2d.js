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

    // ==================== 动画锁看门狗（2026-12-31 玩家 report「切屏回来自动战斗卡死，只能刷新」） ====================
    // 病灶：所有攻击动画 = rAF step 链，动画锁（isAttacking / isEnemyActing）只在链自然走完的分支复位。
    // 切后台标签页 rAF 停摆 → 链挂起；切回瞬间挂起的 hit / end 回调级联一大段结算，任何一步抛异常
    // （先例：tests/regression/enemyHitCallback.test.js 记录的同款断链）→ step 末尾的
    // requestAnimationFrame(step) 不再执行 → 锁永不复位 → 自动战斗每一拍都被 attackEnemy / useSkill
    // 的连点守卫（isAttacking）静默拒绝 → 战斗僵死。「不是每次都出现」取决于切走时正处哪个动画段、
    // 回调是否踩中异常。防御 = 三层：① 置锁登记到期时刻，tick 每拍 + visibilitychange 回前台各查一次，
    // 超期强制复位（P._b2dCheckAnimLocks）② 回调异常隔离（B2D.safeCall）③ 回前台即时查（game.js::_bindVisibilityResume）。
    B2D.ANIM_LOCK_MAX_MS = 5000;   // 单把锁的宽裕上限：最长动画剑雨 ~1.4s（多敌按 total 重登记），5s ≈ 3 倍余量
    // 置锁登记（key: 'player' | 'enemy'）——绝对到期时刻版。动画函数里已在手边有 startTime / t0，
    // 复用它而不是再读一次时钟：测试沙箱的 FakeDate 每次 Date.now() 推进一帧，多读一次会把
    // 动画起点推移一帧（帧数契约测试全偏）。生产环境等价（少一次系统调用）。
    B2D.lockAnimAt = function (b3d, key, deadlineMs) {
        const st = b3d && b3d._b2dState;
        if (!st) return;
        if (!st.animLocks) st.animLocks = {};
        st.animLocks[key] = deadlineMs;
    };
    // 置锁登记（相对时长版）：没有现成时刻时用（内部读一次墙钟）。重复置锁覆盖旧登记。
    B2D.lockAnim = function (b3d, key, maxMs) {
        B2D.lockAnimAt(b3d, key, Date.now() + (maxMs || B2D.ANIM_LOCK_MAX_MS));
    };
    // 清登记。不传 key = 全清（replaceEnemyInBattle 换敌人批量复位锁时用）。
    B2D.unlockAnim = function (b3d, key) {
        const st = b3d && b3d._b2dState;
        if (!st || !st.animLocks) return;
        if (key) delete st.animLocks[key];
        else st.animLocks = {};
    };
    // 动画回调隔离：hit / end 回调在 rAF step 链里执行，回调抛异常会连带杀死 step 末尾的
    // requestAnimationFrame(step)（链断 → 锁死 → 自动战斗僵死）。包一层只记错不抛：链照常走完、
    // 锁照常复位——回调可以迟一拍（看门狗兜底），不能把整个回合卡死（同 playSkillAnimationByMotion P1 修哲学）。
    B2D.safeCall = function (fn, label) {
        try { return fn(); }
        catch (e) { console.error('[battle2d] 动画回调异常（' + (label || '回调') + '）→ 已隔离，动画照常收尾:', e); return undefined; }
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
        // 入场喊话（2026-12-31 §十六）：战斗场景建好即发，AudioManager scheduleBark enter（玩家+怪物，同刻去重挡叠音）
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('battle:enter', { timestamp: Date.now() });
        }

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
                freezeWin: null,   // S8.1 hit-stop 冻结窗 { t0, dur }——战斗时钟 B2D.now 在窗内不走
                animLocks: {}      // 动画锁看门狗登记表（B2D.lockAnim 置 / B2D.unlockAnim 清 / _b2dCheckAnimLocks 查）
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
        // 动画锁看门狗：每帧查一次（正常路径锁早已自然复位、登记也被清，这里是纯查表零开销）
        this._b2dCheckAnimLocks(b3d);
        if (st.app) st.app.render();
    };

    // 看门狗检查（独立方法：tick 每帧调 + game.js 的 visibilitychange 回前台调——切后台 rAF 停摆期间
    // tick 不跑，回前台第一帧 / 第一拍必须有人查）。锁置位超过登记的到期时刻 → 强制复位 + 清登记 +
    // 玩家归位。只在「锁 = true 且登记已过期」时才动手，正常战斗（锁自然复位）零副作用。
    // 注：hit / end 回调**不补发**——断链场景下补发结算可能重复扣血 / 重复反击，宁可这一刀沉没
    // （等价于玩家切走时那一拍本来就没打完），看门狗只负责「让下一拍能出手」。
    P._b2dCheckAnimLocks = function (b3d) {
        const st = b3d && b3d._b2dState;
        if (!st || !st.animLocks) return;
        const keys = Object.keys(st.animLocks);
        if (keys.length === 0) return;   // 空表：零时间读取（测试沙箱 FakeDate 每读一次推一帧，不能污染帧推进）
        const now = Date.now();
        for (const key of keys) {
            if (now < st.animLocks[key]) continue;   // 未到期：动画可能还在正常播
            B2D.unlockAnim(b3d, key);
            if (key === 'player' && b3d.isAttacking) {
                b3d.isAttacking = false;
                const pa = st.actors.get(b3d.player);
                if (pa && pa.homeX !== undefined) b3d.player.position.x = pa.homeX;   // 冲程中断归位（否则人钉在敌人身上）
                if (b3d.player) b3d.player.rotation.z = 0;
                if (typeof this._b2dHeroRestorePose === 'function') this._b2dHeroRestorePose(b3d);   // anim 模块未加载时跳过（方法在其上定义）
                console.warn('[battle2d] 玩家动画锁超时强制复位（切屏断链兜底）');
            } else if (key === 'enemy' && b3d.isEnemyActing) {
                b3d.isEnemyActing = false;
                const ea = st.actors.get(b3d.enemy);
                if (ea && ea.homeX !== undefined) b3d.enemy.position.x = ea.homeX;
                if (b3d.enemy) b3d.enemy.rotation.z = 0;
                console.warn('[battle2d] 敌人动画锁超时强制复位（切屏断链兜底）');
            }
        }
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
