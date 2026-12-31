// battle2d-combat.js — 2D 战斗编排（多敌人 / 副本连战 / 灵宠入战）（2026-12-29 自 battle2d.js 拆出；行为零变化）
// 分工：createMultiEnemyBattleScene（多敌站位 + 点击选目标）/ replaceEnemyInBattle（副本连战只换敌人）/
//       createPetModel（灵宠入战）/ _b2dWhenReady（就绪队列）/ _b2dRemoveActor / highlightTarget / removeEnemyModel。
// 依赖：battle2d.js 先加载（window.B2D 与 actor 建摆 _b2dAddEnemy / 血条 createHealthBars 在其上）。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined' || !window.B2D) return;
    const P = EndlessCultivationGame.prototype;
    const B2D = window.B2D;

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
                B2D.unlockAnim(b3d);         // 看门狗登记全清（两把锁都复位了，旧登记不能留——否则会误强制复位新动画）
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
})();
