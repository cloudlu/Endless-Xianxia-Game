// qmap-actors.js — 2D Q 版地图渲染层·敌人与帧循环（生成 / 每帧更新 / 移动输入）
// 由 qmap.js（1314 行单体，2026-12-29 TODO L107）拆分而来；行为零变化。
// 分工：本文件 = animateMapScene 每帧主循环（角色动画 / 敌人动画 / 摄像机 / 跨段回调）+
//       敌人生成与贴图 + 血条刷新 + 关注目标 + 点击移动 / 键盘移动 / 飞行切换。
//       共享状态读 window.QM（qmap-core.js 建）。
// 依赖：qmap-core.js 必须先加载（QM 命名空间 + 兼容壳工厂）。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined' || !window.QM) return;

    const P = EndlessCultivationGame.prototype;
    const QM = window.QM;
    const QArt = window.QArt;
    const { artScaleX, loadTex, Vec3 } = window.QFacing;
    const { ENEMY_ART } = QArt;

    // ==================== 每帧更新 ====================

    P.animateMapScene = function (ticker) {
        const s = QM.state;
        const mapLayer = QM.getLayer();
        const pixiApp = QM.getApp();
        if (!QM.hasMapScene(this) || !s.hero || !s.heroSprite.texture || !s.heroSprite.texture.width) return;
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
                    if (!e.fx) { e.fx = QM.makeBossParticles(art.fx); e.body.addChild(e.fx); }
                    QM.updateBossParticles(e.fx, art.fx, time, dt, esw, eh);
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
                    QM.drawFocusRing(e.focusRing, r, time + e.phase);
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
                for (const info of spawned) if (!s.enemies.has(info)) this._qmapSpawnEnemy(info);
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
        let cx = px.x - sw2 / camScale * QM.camAnchorX(this);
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
        for (const [, e] of QM.state.enemies) e.container.destroy({ children: true });
        QM.state.enemies.clear();
        QM.state.focus = null;

        const list = this.transientState.sceneMonsters || [];
        for (const info of list) this._qmapSpawnEnemy(info, true);   // 建场景：直接就位，不演出场动画
    };

    P._qmapSpawnEnemy = function (info, instant) {
        const b3d = this.mapScene;
        const mapLayer = QM.getLayer();
        if (!b3d || !mapLayer || !QM.state.mapper) return;
        if (QM.state.enemies.has(info)) return;   // 以 info 对象为 key，同格多只怪互不覆盖

        const container = new PIXI.Container();
        const shadow = new PIXI.Graphics();
        const body = new PIXI.Container();
        container.addChild(shadow, body);
        // 头顶名字牌「名字 Lv.N」+ 血条：L2 ② 删掉了左下角敌人信息面板，地图上的怪必须自带名字。
        // 精英/BOSS 的辨识靠脚底光环 + 体型 + 立绘色调（见下方 aura）+ 名字颜色。
        const isBoss = !!info.isBoss, isElite = !!info.isElite;

        const bar = window.QBar.makeShell(0xff5252, isBoss ? 120 : isElite ? 100 : 80, { ghost: false, frame: 'map' });
        container.addChild(bar.node);
        const nameTag = QM.makeNameTag(info);
        container.addChild(nameTag);
        // 关注环：玩家靠近（感知范围内最近的一只）时显示，map.js::showAttackConfirmation → _qmapSetFocusEnemy 驱动
        const focusRing = QM.makeFocusRing();
        focusRing.y = 2;
        container.addChildAt(focusRing, 1);

        // 精英 / BOSS 的辨识度（不只靠放大）：
        //   精英：脚底金色光环（脉动）+ 立绘轻微暖色 tint
        //   BOSS：脚底紫金法阵（双层旋转环 + 外圈光晕）+ 立绘对比度/饱和度提升
        let aura = null;
        if (info.isBoss) aura = QM.makeBossRing();
        else if (info.isElite) aura = QM.makeEliteAura();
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
        QM.state.enemies.set(info, entry);

        const shell = QM.makeEnemyShell(info);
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
                    if (!t || !QM.state.enemies.get(info) || entry.sprite !== ph || ph.destroyed) return;   // 期间被移除/已手动换图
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
        const e = QM.state.enemies.get(info);
        return e ? this.mapScene.enemies.find(x => x.info === info)?.model : null;
    };

    // ==================== 血条 ====================
    // 地图敌人血条只在帧循环里刷（_qmapUpdateEnemyBars）。createHealthBar(s) / updateHealthBars 是战斗场景的方法，
    // 由 battle2d.js 定义、逻辑层（combatlogic / game / equipment / UIManager）调用 —— 这里不再覆盖它们。
    // （2026-12 之前 qmap 覆盖了这三个方法再按 hasMapScene 分派回 BATTLE_IMPL，靠脚本加载顺序捕获被覆盖的实现。）

    P._qmapUpdateEnemyBars = function () {
        for (const [, e] of QM.state.enemies) {
            if (!e.info) continue;
            const r = e.info.maxHp > 0 ? e.info.hp / e.info.maxHp : 0;
            if (e.hpBar.ratio !== r) e.hpBar.setRatio(r);
        }
    };

    // 关注目标（玩家感知范围内最近的一只怪）：头顶名字牌放大高亮 + 脚底金色关注环。
    // map.js::showAttackConfirmation / clearEnemyInfo 调用；info 为 null / 已不在地图上 → 取消关注。
    // 按引用比对 sceneMonsters 里的 info 对象（state.enemies 以它为 key），找不到就不亮任何环。
    P._qmapSetFocusEnemy = function (info) {
        const e = (info && QM.state.enemies.get(info)) || null;   // 不在地图上的 info 等同取消关注
        const prev = QM.state.focus;
        if (prev === e) return false;
        if (prev && prev.focusRing) prev.focusRing.visible = false;
        QM.state.focus = e || null;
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
