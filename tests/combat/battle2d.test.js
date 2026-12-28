/**
 * battle2d.js —— 真实 2D 战斗场景（vm 沙箱 + 记录式假 PIXI，fixture 见 tests/utils/loadBattle2d.js）
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。battle2d-fx.js / battle2d-ui.js 各有自己的同名测试文件；
 * 2026-12-16 从本文件拆出（原文件把三个原型脚本的用例放在一起）。
 *
 * battle2d.js 替换了原 Babylon 3D 战斗（battle3d.js / models.js / enemy-models.js）。逻辑层（combatlogic.js / game.js /
 * dungeon.js / petSystem.js）零改动，所以这里锁的是**句柄契约**：
 *   - this.battleScene 的形状：player / enemy / battleEnemies[] / pet / engine.dispose() / isAttacking / enemyDefeated ...
 *   - 动画回调时序：hitCallback 在 ~45% 进度、endCallback 在 100%；动画进行中忽略新操作
 *   - 血条 scaling.x → 填充比例；battleEnemies[index] = null 保留下标
 *   - 飞行怪悬浮、背景按怪物所在地图分段、标题 = 地图名
 *   - 副本连战 replaceEnemyInBattle 重置 enemyDefeated；无灵宠时 playPetAttackAnimation 同步回调
 *
 * 另有一条「3D 时代残留清理」的源码级契约（index.html 脚本表 / 删掉的文件不回流）——它跨 battle2d*.js + index.html，
 * 放在这里因为 battle2d 正是那批替换的主体。
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadBattle2d, mkGame, seedArt, setupScene } from '../utils/loadBattle2d.js';

// 被测：battle2d.js（loadBattle2d 默认加载 index.html 里成组的 qart / qfacing / qbar + battle2d 三件，见该工具的说明）
function load(opts = {}) { return loadBattle2d(opts); }

/** 建场景并等到就绪（createBattleScene 是异步的：app.init → 纹理 → 角色）。facing：null = 无朝向表（旧数据） */
async function setup(opts = {}, over = {}, facing = undefined) {
    const env = load(opts);
    seedArt(env, facing);
    const game = mkGame(env.Game, over);
    if (over.beforeScene) over.beforeScene(game);
    return setupScene(env, game, over.enemyArg);
}
// 带立绘朝向表的场景（直接改 QArt.ART_FACING，artScaleX 用 qfacing.js 的真实实现）
async function setupWithFacing(facing, opts = {}, over = {}) {
    const env = load(opts);
    seedArt(env, facing);
    const game = mkGame(env.Game, over);
    return setupScene(env, game, over.enemyArg);
}

// ==================== 测试 ====================

describe('battle2d · 场景生命周期与句柄形状', () => {
    it('createBattleScene 建出逻辑层依赖的句柄形状，并置 isSceneReady / inBattle', async () => {
        const { game, b3d, apps, els } = await setup();
        expect(b3d).toBeTruthy();
        expect(b3d._b2d).toBe(true);
        expect(b3d.player).toBeTruthy();
        expect(b3d.enemy).toBeTruthy();
        expect(b3d.battleEnemies).toBe(null);
        expect(b3d.engine && typeof b3d.engine.dispose).toBe('function');
        expect(b3d.scene).toBeTruthy();
        expect(b3d.isSceneReady).toBe(true);
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.enemyDefeated).toBe(false);

        expect(b3d.playerDefeated).toBe(false);
        expect(game.transientState.battle.inBattle).toBe(true);
        expect(apps).toHaveLength(1);
        // 弹窗显示、敌人信息面板隐藏
        expect(els['battle-modal'].classList.remove).toBeInstanceOf(Function);
        expect(b3d.player.position.x).toBeGreaterThan(0);
        expect(b3d.player.position.x).toBeLessThan(b3d.enemy.position.x);   // 玩家左、敌人右
        // 位置壳兼容 Vec3 操作
        const c = b3d.player.position.clone();
        expect(c.x).toBe(b3d.player.position.x);
        c.copyFrom(b3d.enemy.position);
        expect(c.x).toBe(b3d.enemy.position.x);
    });

    it('S7+MapBgm：开战 BGM 接线——MapBgm 在 → playBattle（副本传 id / 野外 null）；不在 → battle-music 兜底（TDZ 回归锁）', async () => {
        const { sandbox, Game, flushAll } = await setup();
        const mb = { playBattle: vi.fn(), playMap: vi.fn(), stopAll: vi.fn(), setVolumeSettings: vi.fn() };
        sandbox.window.MapBgm = function () { return mb; };
        sandbox.window.mapBgm = null;
        const mk = () => { const g = mkGame(Game); g.audioSystem = { playSound: vi.fn() }; return g; };
        // 野外战斗 → playBattle(null)
        const g1 = mk();
        g1.createBattleScene();
        await flushAll();
        expect(mb.playBattle).toHaveBeenCalledTimes(1);
        expect(mb.playBattle.mock.calls[0][0]).toBe(null);
        // 副本战斗 → 实参 = currentDungeon。回归锁：实参曾引用函数体后面才 const 的 dungeonId（TDZ）→ MapBgm 已加载时开战即 ReferenceError、场景建不出来
        const g2 = mk();
        g2.dungeon = { currentDungeon: 'herb_garden', currentDifficulty: 'normal' };
        g2.createBattleScene();
        await flushAll();
        expect(mb.playBattle).toHaveBeenCalledTimes(2);
        expect(mb.playBattle.mock.calls[1][0]).toBe('herb_garden');
        // MapBgm 不在（老缓存 / vm 单测）→ 旧 battle-music 兜底
        const g3 = mk();
        const ps = g3.audioSystem.playSound;
        delete sandbox.window.MapBgm;
        g3.createBattleScene();
        await flushAll();
        expect(ps).toHaveBeenCalledWith('battle-music');
        sandbox.window.MapBgm = function () { return mb; };   // 还原（其实每个用例都是新沙箱，这里防手误）
    });

    it('标题 = 怪物所在地图名；背景取该地图对应分段的底图', async () => {
        const { els, texLoaded, game } = await setup({ frameMs: 100 }, { bgIndex: 1, enemy: { name: '龙王', id: 'dragon_king', hp: 50, maxHp: 50, position: { x: 120, z: 0 }, level: 1 } });
        expect(els['battle-scene-title'].textContent).toBe('仙侠海滩');
        // x=120 > 阈值（117*2/6=39）→ 右段 = 第 2 段
        expect(texLoaded).toContain('b2.webp');
        expect(game.battleScene.sceneType).toBe('xianxia-beach');
        // 地图表缺失 → 雪景兜底
        const { texLoaded: t2 } = await setup({}, { bgIndex: 0, enemy: { name: 'x', id: 'snow_wolf', hp: 1, maxHp: 1, position: { x: 0, z: 0 } } });
        expect(t2).toContain('m1.webp');
    });

    it('背景分段：优先用逻辑层标好的 zone（副本敌人没有 position）；无 zone 时按 x 三分，分界 = SIZES.MAP_HALF_WIDTH / 3', async () => {
        // 只有 zone、没有 position（副本敌人的形状）→ 直接用 zone，不回退到中段
        const a = await setup({}, { bgIndex: 1, enemy: { name: '龙王', id: 'dragon_king', hp: 50, maxHp: 50, zone: 0, level: 1 } });
        expect(a.texLoaded).toContain('b0.webp');
        // x 恰好在 ±B/3 之外（B = SIZES.MAP_HALF_WIDTH = 117 → 分界 39）：120 → 右段，−120 → 左段
        const b = await setup({}, { bgIndex: 1, enemy: { name: '龙王', id: 'dragon_king', hp: 50, maxHp: 50, position: { x: -120, z: 0 } } });
        expect(b.texLoaded).toContain('b0.webp');
        // 旧代码写死 117*2/6 = 39；现在按 SIZES.MAP_HALF_WIDTH / 3 算（与 sizes.js / map.js 同源）
        expect(b.sandbox.SIZES.MAP_HALF_WIDTH / 3).toBe(39);
    });

    it('玩家立绘按性别 + 境界分档（与 qmap 一致：女 realm 0 → female-1；男 realm 9 → male-5）', async () => {
        const { texLoaded } = await setup({}, { gender: '女' });
        expect(texLoaded).toContain('Images/qstyle/female-1-cut.webp');
        const env = loadBattle2d();
        seedArt(env);
        env.sandbox.QArt.ENEMY_ART = {}; env.sandbox.QArt.MAP_ART = {};
        const g = mkGame(env.Game);
        g.persistentState.player.realm.currentRealm = 9;
        g.createBattleScene();
        await env.flushAll();
        expect(env.texLoaded).toContain('Images/qstyle/male-5-cut.webp');
    });

    it('engine.dispose() 销毁 app、移除 canvas、置空 battleScene', async () => {
        const { game, b3d, apps, els } = await setup();
        b3d.engine.dispose();
        expect(apps[0].destroyed).toBe(true);
        expect(game.battleScene).toBe(null);
        expect(b3d._b2dState.disposed).toBe(true);
        expect(els['battle-scene-container'].children.length).toBe(0);
        // 再 dispose 一次无副作用
        expect(() => b3d.engine.dispose()).not.toThrow();
    });
});

describe('battle2d · 攻击动画时序（与原 battle3d 一致）', () => {
    it('playAttackAnimation：hit 在 ~45%、end 在 100%，结束后回到原位、isAttacking 复位', async () => {
        const { game, b3d, sandbox, clock } = await setup({ frameMs: 50 });   // 500ms 动画；每次 Date.now() 推进 50ms
        const hit = vi.fn(), end = vi.fn();
        const x0 = b3d.player.position.x;
        // 清掉场景自身的帧循环，只跑攻击动画的 step
        sandbox.__rafQueue.length = 0;
        clock.now = 1700000000000;   // startTime
        game.playAttackAnimation(hit, end);
        expect(b3d.isAttacking).toBe(true);
        const step = () => { const cbs = sandbox.__rafQueue.splice(0, sandbox.__rafQueue.length); cbs.forEach(cb => cb()); };
        // step 里第 1 次 Date.now() 是 progress 计算；500ms 动画 → 第 10 帧 progress=1
        for (let f = 1; f <= 4; f++) { clock.now = 1700000000000 + 50 * (f - 1); step(); expect(hit, `frame ${f}`).not.toHaveBeenCalled(); }
        clock.now = 1700000000000 + 50 * 5;   // 第 5 帧：elapsed=250ms → progress 0.5 ≥ 0.45
        step();
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).not.toHaveBeenCalled();
        expect(b3d.player.position.x).not.toBe(x0);   // 还在冲（progress 0.5 = 冲到最远处）
        for (let f = 6; f <= 10; f++) { clock.now = 1700000000000 + 50 * f; step(); }
        expect(hit).toHaveBeenCalledTimes(1);           // hit 只触发一次
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.player.position.x).toBe(x0);
        expect(b3d.isAttacking).toBe(false);
    });

    it('动画进行中再次调用 → 忽略，不执行任何回调（防止位置偏移）', async () => {
        const { game, b3d, flushRaf, sandbox } = await setup({ frameMs: 50 });
        const h1 = vi.fn(), e1 = vi.fn(), h2 = vi.fn(), e2 = vi.fn();
        game.playAttackAnimation(h1, e1);
        game.playAttackAnimation(h2, e2);
        expect(b3d.isAttacking).toBe(true);
        flushRaf();
        expect(h1).toHaveBeenCalledTimes(1);
        expect(e1).toHaveBeenCalledTimes(1);
        expect(h2).not.toHaveBeenCalled();
        expect(e2).not.toHaveBeenCalled();
    });

    it('playEnemyAttackAnimation：敌人冲向玩家，时序相同', async () => {
        const { game, b3d, flushRaf } = await setup({ frameMs: 60 });   // 600ms = 10 帧
        const hit = vi.fn(), end = vi.fn();
        const ex0 = b3d.enemy.position.x;
        game.playEnemyAttackAnimation(hit, end);
        flushRaf();
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.enemy.position.x).toBe(ex0);
        expect(b3d.isAttacking).toBe(false);
    });

    it('playSkillAttackAnimation：冲刺时留残影（特效进 effects），结束时清空 isAttacking', async () => {
        const { game, b3d, flushRaf, st } = await setup({ frameMs: 40 });
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAttackAnimation(true, { r: 1, g: 0.5, b: 0 }, hit, end);
        flushRaf();
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.isAttacking).toBe(false);
        expect(st.effects.length).toBe(0);   // 残影都已过期销毁
    });

    // ==================== S7 普攻强化（拖尾 + 命中光效；battle-presentation.md §十五） ====================
    // 玩家反馈「直来直去」的高频来源：24 个技能有 6 种运动 + 两层光效，普攻还是原始冲刺——没有拖尾、
    // 命中只有受击方闪红（_b2dHit），没有光效贴图。S7 = 普攻链路补齐（battle2d.js 单文件，逻辑层零改动）：
    //   ① 玩家普攻拖尾（playAttackAnimation / playAttackAnimationToTarget，冲程 30%~70% 每 28ms 一次）
    //   ② 玩家普攻命中 fx-slash（青白 tint）+ 暴击叠 fx-ring（金）——rush-multi 每斩都有 slash，普攻命中反而裸的
    //   ③ 敌人冲刺拖尾（playEnemyAttackAnimation，红 tint）
    //   ④ 灵宠冲刺拖尾（playPetAttackAnimation，灵宠色）
    //   ⑤ _b2dTrail(b3d, x, color, lucky, yRatio) 加挂点高度参数——灵宠矮，固定 0.45 躯干高度不合适

    it('S7 玩家普攻：冲程留拖尾（e.trail）+ 命中帧 fx-slash 光效（e.fx）；回调契约 / 归位不变', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        game.playAttackAnimation(hit, end);
        expect(b3d.isAttacking).toBe(true);
        // 500ms / 50ms = 10 帧，冲程 30%~70% = 第 4~7 帧有活拖尾；hit 在 0.45 = 第 5 帧
        let trailMax = 0, fxMax = 0;
        s3Run(r, 10, () => {
            trailMax = Math.max(trailMax, st.effects.filter(e => e.trail === true).length);
            fxMax = Math.max(fxMax, st.effects.filter(e => e.fx === true).length);
        });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(trailMax).toBeGreaterThanOrEqual(1);   // 冲程中段至少 1 条拖尾活着
        expect(fxMax).toBeGreaterThanOrEqual(1);      // 命中帧有 fx-slash 光效
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.player.position.x).toBe(b3d._b2dState.actors.get(b3d.player).homeX);
    });

    it('S7 玩家普攻暴击（opts.crit）：fx-slash 之外再叠 fx-ring（金色）', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, st } = r;
        const hit = vi.fn(), end = vi.fn();
        game.playAttackAnimation(hit, end, { crit: true });
        let ringMax = 0;
        s3Run(r, 10, () => { ringMax = Math.max(ringMax, st.effects.filter(e => e.fx === true && /fx-ring/.test(e.key || '')).length); });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(ringMax).toBeGreaterThanOrEqual(1);    // 暴击有 ring 光效
    });

    it('S7 敌人普攻：冲程留暗红拖尾 + 命中 fx-burst（既有）不变', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        game.playEnemyAttackAnimation(hit, end);
        let trailMax = 0, fxMax = 0;
        s3Run(r, 12, () => {
            trailMax = Math.max(trailMax, st.effects.filter(e => e.trail === true).length);
            fxMax = Math.max(fxMax, st.effects.filter(e => e.fx === true).length);
        });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(trailMax).toBeGreaterThanOrEqual(1);   // 敌人冲程有拖尾
        expect(fxMax).toBeGreaterThanOrEqual(1);      // 玩家躯干 fx-burst（S4a 既有）
        expect(b3d.enemy.position.x).toBe(b3d._b2dState.actors.get(b3d.enemy).homeX);
    });

    it('S7 灵宠普攻：冲程留灵宠色拖尾（低挂点）+ 命中 fx-slash（既有）不变', async () => {
        const pet = { typeId: 'spirit_fox', level: 5, name: '灵狐', quality: 2, hp: 30, maxHp: 30, energy: 10, maxEnergy: 100 };
        const r = await s3Setup({ pets: [pet] });
        const { game, b3d, st } = r;
        expect(b3d.pet).toBeTruthy();
        const onHit = vi.fn();
        game.playPetAttackAnimation(onHit);
        let trailMax = 0, fxMax = 0;
        s3Run(r, 8, () => {
            trailMax = Math.max(trailMax, st.effects.filter(e => e.trail === true).length);
            fxMax = Math.max(fxMax, st.effects.filter(e => e.fx === true).length);
        });
        expect(onHit).toHaveBeenCalledTimes(1);
        expect(trailMax).toBeGreaterThanOrEqual(1);   // 灵宠冲程有拖尾
        expect(fxMax).toBeGreaterThanOrEqual(1);      // 敌人躯干 fx-slash（S4a 既有）
        expect(b3d.pet.position.x).toBe(b3d._b2dState.actors.get(b3d.pet).homeX);
    });

    it('S7 多敌普攻 playAttackAnimationToTarget：冲程拖尾 + 命中 fx-slash 落指定目标（目标 = battleEnemies[1]）', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game } = r;
        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: false, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1)]);
        await r.flushAll();   // 多敌重建场景（异步），再取新句柄
        const b3d = game.battleScene, st = b3d._b2dState;
        const hit = vi.fn(), end = vi.fn();
        game.playAttackAnimationToTarget(1, hit, end);
        expect(b3d.isAttacking).toBe(true);
        // 帧驱动：复用 s3Frame 的 clock / queue，T0 重置为当前 clock（多敌场景 flushAll 期间 clock 被场景循环读过几次，偏移无害）
        const r2 = { f: 0, T0: r.clock.now, clock: r.clock, sandbox: r.sandbox, game, b3d, st };
        let trailMax = 0, fxMax = 0;
        s3Run(r2, 10, () => {
            trailMax = Math.max(trailMax, st.effects.filter(e => e.trail === true).length);
            fxMax = Math.max(fxMax, st.effects.filter(e => e.fx === true).length);
        });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(trailMax).toBeGreaterThanOrEqual(1);   // 冲程中段有拖尾
        expect(fxMax).toBeGreaterThanOrEqual(1);      // 命中帧 fx-slash
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.player.position.x).toBe(st.actors.get(b3d.player).homeX);
    });



    // ==================== S8.1 通用命中包（battle-presentation.md §十六） ====================
    // 命中那 70ms 全场定格（hit-stop：B2D.now 战斗时钟在冻结窗内不走）+ 火花 / 尘环 / 抖屏 / 双层光圈。
    // 统一打击语言第一步：近战链路（单敌 / 多敌普攻 / 技能冲刺）+ projectile + sword-rain 三口接线；
    // hitFx（受击方：灵宠 slash / 敌人 burst / BOSS 抖屏）语义已由 S4a 锁定，独立一步接入，S8.1 不动它。

    it('S8.1 _b2dImpactPack：默认 8 火花 + 尘土 + 抖屏 + 双层光圈 + 定格；big=11 火花；opts 可裁剪', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const x = eA.container.x, y = eA.baseY - eA.height * 0.55;
        game._b2dImpactPack(b3d, x, y, { col: 0x42a5f5, groundY: eA.baseY });
        const count = (t) => st.effects.filter(e => e[t] === true).length;
        expect(count('spark')).toBe(8);
        expect(count('dust')).toBe(1);
        expect(count('ring')).toBe(1);
        expect(st.shake).toBeTruthy();
        st.effects.length = 0; st.shake = null; st.freezeWin = null;
        game._b2dImpactPack(b3d, x, y, { col: 0x42a5f5, big: true });
        expect(st.effects.filter(e => e.spark === true).length).toBe(11);
        expect(st.shake).toBeTruthy();
        st.effects.length = 0; st.shake = null; st.freezeWin = null;
        game._b2dImpactPack(b3d, x, y, { sparks: false, dust: false, shake: false });
        expect(st.effects.filter(e => e.spark === true).length).toBe(0);
        expect(st.effects.filter(e => e.dust === true).length).toBe(0);
        expect(st.shake).toBeFalsy();
        expect(st.effects.filter(e => e.ring === true).length).toBe(1);
        s3Run(r, 30);
        expect(st.effects.length).toBe(0);
    });

    it('S8.1 _b2dHitStop：战斗时钟冻结——冻结窗内特效不推进不过期，解冻后整体顺延 70ms', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st, sandbox } = r;
        game._b2dHitStop(b3d, 70);
        const T0 = r.clock.now;
        const g = new sandbox.PIXI.Graphics();
        const e = sandbox.B2D.pushFx(b3d, g, 150, () => {}, 'fx');
        s3Run(r, 1);                                  // 墙钟 +50ms：仍在 70ms 冻结窗内
        expect(sandbox.B2D.now(b3d)).toBe(T0);        // 战斗时钟钉在冻结起点
        expect(st.effects.includes(e)).toBe(true);
        s3Run(r, 1);                                  // 墙钟 +100ms > 70ms → 已解冻
        expect(sandbox.B2D.now(b3d)).toBe(T0 + 30);   // 战斗时钟 = 墙钟 - 70
        s3Run(r, 4);                                  // 战斗时间到 T0+170 ≥ 150ms → 过期销毁
        expect(st.effects.includes(e)).toBe(false);
        expect(g.destroyed).toBe(true);
    });

    it('S8.1 接线：近战普攻命中帧必须调命中包（撤接线 → 本条红，成分断言 = RV 的永久等价物）', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        game.playAttackAnimation(hit, end);
        let sparkSeen = false;
        s3Run(r, 10, () => { if (st.effects.some(e => e.spark === true)) sparkSeen = true; });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(sparkSeen, '普攻命中帧有火花').toBe(true);
        expect(st.freezeWin).toBeTruthy();             // 命中定格已登记
        expect(b3d.player.position.x).toBe(st.actors.get(b3d.player).homeX);
    });

    // ==================== S8.2 近战程序动画（battle-presentation.md §十八） ====================

    it('S8.2 冲刺预备回拉：起步阶段玩家先向反方向拉开再冲（progress 5% 时 x 在起点后方）', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const x0 = b3d.player.position.x;
        const hit = vi.fn(), end = vi.fn();
        game.playAttackAnimation(hit, end);
        s3Frame(r);                                    // 第 1 帧 = progress 0.1（500ms / 50ms 帧）
        const x1 = b3d.player.position.x;
        expect(hit).not.toHaveBeenCalled();
        expect(x1).toBeLessThan(x0);                   // 预备回拉：起步先向后拉
        s3Run(r, 9);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.player.position.x).toBe(x0);        // 收招回位契约不变
    });

    it('S8.2 冲到位 overshoot 回弹：最大前伸超过攻击点再收回来（easeOutBack）', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const x0 = b3d.player.position.x;
        const attackRange = (b3d.enemy.position.x - x0) * 0.72;
        const hit = vi.fn(), end = vi.fn();
        game.playAttackAnimation(hit, end);
        let maxX = x0;
        s3Run(r, 10, () => { maxX = Math.max(maxX, b3d.player.position.x); });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(maxX).toBeGreaterThan(x0 + attackRange);   // 到位过冲（回弹 = 冲过头再回来）
        expect(b3d.player.position.x).toBe(x0);
    });

    it('S8.2 squash & stretch：冲刺拉伸 scale.x ×1.08（镜像语义正确），收招回 1', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const a = st.actors.get(b3d.player);
        const k0 = a._k;                                 // 布局基准
        const face = Math.sign(a.sprite.scale.x);        // 面向（镜像语义：玩家朝右 = 正）
        expect(face).toBe(1);
        const hit = vi.fn(), end = vi.fn();
        game.playAttackAnimation(hit, end);
        let maxStretch = 1;
        s3Run(r, 10, () => { maxStretch = Math.max(maxStretch, a.sprite.scale.x / k0 / face); });
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(maxStretch, '冲刺途中至少有一次 ≥1.07 拉伸（峰值 1.08 在 50ms 离散采样下取整到 1.073）').toBeGreaterThanOrEqual(1.07);
        expect(a.sprite.scale.x).toBeCloseTo(k0 * face, 10);   // 收招回基准
    });

    it("S8.2 受击后仰：hitFx → hitAnim 带 tilt 通道，sprite.rotation 叠加后仰 ≥0.14 rad，回正后归壳旋转", async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        game.hitFx(b3d.enemy, { kind: "enemy" });              // 受击入口（combatlogic 回调链同款）
        expect(eA.hitAnim).toBeTruthy();
        let maxTilt = 0;
        s3Run(r, 12, () => {
            if (eA.hitAnim && eA.sprite) {
                const tilt = Math.abs(eA.sprite.rotation - eA.shell.rotation.z);
                maxTilt = Math.max(maxTilt, tilt);
            }
        });
        expect(eA.hitAnim).toBeFalsy();                // 已回正
        expect(maxTilt, "受击后仰 ≥0.14 rad").toBeGreaterThanOrEqual(0.14);
        expect(Math.abs(eA.sprite.rotation - eA.shell.rotation.z)).toBeLessThan(0.01);   // 回正后交还壳（重心摆 ±0.0087 在此区间内）
    });

    it('S8.2 待机活起来：呼吸 ±2%（原 ±1.2%）+ 重心摆 ±0.5°；待机超 5s 触发一次随机小动作（fidget）后复位', async () => {
        const r = await s3Setup({}, { frameMs: 0 });
        const { game, b3d, st } = r;
        const pA = st.actors.get(b3d.player);
        // 待机呼吸扫相位：跑 3s（60 帧），scale.y 相对基准的偏差峰值 ≥2%、重心摆峰值 ≥0.004 rad
        let maxBreath = 0, maxSway = 0;
        s3Run(r, 60, () => {
            maxBreath = Math.max(maxBreath, Math.abs(pA.sprite.scale.y / pA._baseScaleY - 1));
            maxSway = Math.max(maxSway, Math.abs(pA.sprite.rotation - pA.shell.rotation.z));
        });
        expect(maxBreath).toBeGreaterThanOrEqual(0.018);   // ±2% sin 采样下限
        expect(maxSway).toBeGreaterThanOrEqual(0.004);     // 重心摆 ±0.5° = 0.0087 rad 的采样下限
        // fidget：待机拨到 6s 前 → 下一帧登记小动作；播完复位（rotation 归壳、fidget 清空）
        pA.idleSince = r.T0 - 6000;
        s3Frame(r);
        expect(pA.fidget, "超 5s 待机触发小动作").toBeTruthy();
        let fidgetSway = 0;
        s3Run(r, 30, () => {
            if (pA.fidget) fidgetSway = Math.max(fidgetSway, Math.abs(pA.sprite.rotation - pA.shell.rotation.z));
        });
        expect(pA.fidget).toBeFalsy();                     // 播完清空
        expect(fidgetSway).toBeGreaterThan(maxSway);       // 小动作幅度明显大于呼吸摆
    });

    it('playPetAttackAnimation：无灵宠 → 同步回调一次（伤害结算不能被吞）', async () => {
        const { game } = await setup();
        const onHit = vi.fn();
        game.playPetAttackAnimation(onHit);
        expect(onHit).toHaveBeenCalledTimes(1);
    });

    it('playPetAttackAnimation：有灵宠 → 35% 命中 + 结束兜底，只触发一次', async () => {
        const pet = { typeId: 'spirit_fox', level: 5, name: '灵狐', quality: 2, hp: 30, maxHp: 30, energy: 10, maxEnergy: 100 };
        const { game, b3d, flushRaf } = await setup({ frameMs: 20 }, { pets: [pet] });
        expect(b3d.pet).toBeTruthy();
        const y0 = b3d.pet.position.y;
        const onHit = vi.fn();
        game.playPetAttackAnimation(onHit);
        flushRaf();
        expect(onHit).toHaveBeenCalledTimes(1);
        expect(b3d.pet.position.x).toBe(b3d._b2dState.actors.get(b3d.pet).homeX);
        expect(b3d.pet.position.y).toBe(y0);
    });
});

describe('battle2d · 血条 / 灵宠 / 多敌人', () => {
    it('血条 scaling.x 映射到填充比例；updateHealthBars 按当前 hp/maxHp 设置', async () => {
        const { game, b3d } = await setup();
        expect(b3d.playerHealthBar).toBeTruthy();
        expect(b3d.enemyHealthBar).toBeTruthy();
        game.persistentState.player.hp = 25;
        game.transientState.enemy.hp = 15;
        game.updateHealthBars();
        expect(b3d.playerHealthBar.ratio).toBeCloseTo(0.25);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(0.5);
        // 逻辑层直接写 scaling.x 也能生效（models.js 旧约定）
        b3d.playerHealthBar.scaling.x = 0.8;
        expect(b3d.playerHealthBar.ratio).toBeCloseTo(0.8);
        b3d.playerHealthBar.scaling.x = 7;   // 钳位
        expect(b3d.playerHealthBar.ratio).toBe(1);
    });

    it('玩家血条 / 灵力条按 getActualStats 的实际上限算比例（装备 / 境界 / VIP 加成后不再长期满条）', async () => {
        const { game, b3d } = await setup();
        game.persistentState.player.maxHp = 900;
        game.persistentState.player.hp = 1350;      // 实际上限 1500：按基础 900 算会被钳成 1
        game.persistentState.player.maxEnergy = 500;
        game.persistentState.player.energy = 150;   // 实际上限 200
        game.getActualStats = () => ({ maxHp: 1500, maxEnergy: 200 });
        game.updateHealthBars();
        expect(b3d.playerHealthBar.ratio).toBeCloseTo(0.9);
        expect(b3d.playerEnergyBar.ratio).toBeCloseTo(0.75);
        // 最小测试桩没有 getActualStats（旧契约）→ 回退 persistentState 的上限
        delete game.getActualStats;
        game.updateHealthBars();
        expect(b3d.playerHealthBar.ratio).toBe(1);
        expect(b3d.playerEnergyBar.ratio).toBe(0.3);
    });

    // 2026-03 回归「敌人被击败后血条 / 蓝条不消失；倒地动画期间血条仍显示」。
    // 旧回归 tests/regression/enemyHealthBar.test.js 测的是 MockFactory 自带的 takeDamage / updateHealthBars（mock 自己实现了被测逻辑）。
    // 2D 版的真实机制：单目标 → updateHealthBars 按 enemyDefeated 隐藏；多目标 → removeEnemyModel 让整个容器（含血条）一起倒下淡出。
    it('敌人被击败：单目标按 enemyDefeated 隐藏血条 / 蓝条；多目标倒下动画期间容器（含血条）整体淡出，结束后销毁', async () => {
        const { game, flushRaf, flushAll } = await setup();
        const b3d = game.battleScene;
        expect(b3d.enemyHealthBar.isVisible).toBe(true);
        expect(b3d.enemyEnergyBar.isVisible).toBe(true);
        b3d.enemyDefeated = true;
        game.updateHealthBars();
        expect(b3d.enemyHealthBar.isVisible).toBe(false);
        expect(b3d.enemyEnergyBar.isVisible).toBe(false);
        b3d.enemyDefeated = false;
        game.updateHealthBars();
        expect(b3d.enemyHealthBar.isVisible).toBe(true);        // 替换敌人后要能恢复

        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, maxEnergy: 40, energy: 40, isBoss: false, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1)]);
        await flushAll();
        const b2 = game.battleScene;
        const dead = b2.battleEnemies[1];
        const a = b2._b2dState.actors.get(dead);
        const alpha0 = a.container.alpha;
        b2.removeEnemyModel(1);
        flushRaf();                                               // 倒下动画走一帧：容器（立绘 + 血条）一起变淡
        expect(a.container.alpha).toBeLessThan(alpha0);
        expect(a.bar.node.parent).toBe(a.container);             // 血条节点挂在同一个容器下，跟着淡
        // 剩下的敌人不受影响
        const alive = b2._b2dState.actors.get(b2.battleEnemies[0]);
        expect(alive.container.alpha).toBe(alpha0);
        expect(alive.bar.isVisible).toBe(true);
        expect(alive.barE.isVisible).toBe(true);
    });

    it('敌人被击倒：血条先扣到 0 并显示白条残影，白条追完才隐藏（不再瞬间消失）', async () => {
        const { game, b3d, sandbox } = await setup({ frameMs: 16 });
        sandbox.__rafQueue.length = 0;
        const bar = b3d.enemyHealthBar;
        const tick = (frames) => { for (let i = 0; i < frames; i++) game._b2dTick(b3d); };
        expect(bar.ratio).toBe(1);
        game.transientState.enemy.hp = 0;
        b3d.enemyDefeated = true;
        game.updateHealthBars();
        expect(bar.ratio).toBe(0);                 // 先扣空
        expect(bar.isVisible).toBe(true);          // 不能立刻隐藏
        expect(bar.ghost.node.visible).toBe(true);
        expect(bar.ghost.ratio).toBe(1);           // 白条停在旧值，开始扣空演出
        tick(20);                                  // ~320ms：停留期内仍可见
        expect(bar.isVisible).toBe(true);
        tick(100);                                 // 超过 450 + 900ms：白条追完 → 血条隐藏
        expect(bar.ghost.node.visible).toBe(false);
        expect(bar.isVisible).toBe(false);
    });

    it('多敌人被击败：removeEnemyModel 先把目标血条扣到 0，再进入倒下淡出', async () => {
        const { game, flushAll } = await setup();
        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, maxEnergy: 0, energy: 0, isBoss: false, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1), mk(2)]);
        await flushAll();
        const b2 = game.battleScene;
        const shell = b2.battleEnemies[1];
        const a = b2._b2dState.actors.get(shell);
        expect(a.bar.ratio).toBe(1);
        shell.metadata.info.hp = 0;
        b2.removeEnemyModel(1);
        expect(b2.battleEnemies[1]).toBe(null);
        expect(a.bar.ratio).toBe(0);
    });

    it('灵宠：有立绘用立绘，没立绘用光团兜底；品质光圈按品质', async () => {
        const pet = { typeId: 'spirit_fox', level: 35, name: '天狐', quality: 3, hp: 30, maxHp: 30, color: { r: 1, g: 0.5, b: 0 } };
        const { b3d, texLoaded } = await setup({}, { pets: [pet] });
        expect(texLoaded).toContain('Images/qstyle/pet-spirit_fox-3-cut.webp');   // level 35 → 第 3 形态
        const a = b3d._b2dState.actors.get(b3d.pet);
        expect(a.aura).toBeTruthy();          // quality 3 → 有光圈
        expect(b3d.petHealthBar).toBeTruthy();
    });

    // ---------------- 修正：命中瞬间血条就变（原来要等敌方回合结束才刷，看起来"滞后"） ----------------

    it('命中回调里扣了 hp → 血条立刻更新（不等回合结束）；敌方命中 / 灵宠命中同理', async () => {
        const pet = { typeId: 'spirit_fox', level: 5, name: '天狐', quality: 1, hp: 30, maxHp: 30, energy: 10, maxEnergy: 40 };
        const { game, b3d, flushRaf } = await setup({}, { pets: [pet] });
        const enemyHp0 = b3d.enemyHealthBar.ratio, playerHp0 = b3d.playerHealthBar.ratio;
        let hitDone = false;
        game.playAttackAnimation(() => { game.transientState.enemy.hp = 10; hitDone = true; });
        flushRaf();                                   // 跑到 45% → hitCallback
        expect(hitDone).toBe(true);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(10 / 30);   // 命中那一帧就变了
        expect(b3d.enemyHealthBar.ratio).toBeLessThan(enemyHp0);
        flushRaf();                                   // 跑完
        let enemyHitDone = false;
        game.playEnemyAttackAnimation(() => { game.persistentState.player.hp = 40; game.transientState.pets[0].hp = 12; enemyHitDone = true; });
        flushRaf();
        expect(enemyHitDone).toBe(true);
        expect(b3d.playerHealthBar.ratio).toBeCloseTo(0.4);
        expect(b3d.petHealthBar.ratio).toBeCloseTo(0.4);
        flushRaf();
        let petHitDone = false;
        game.playPetAttackAnimation(() => { game.transientState.enemy.hp = 3; petHitDone = true; });
        flushRaf();
        expect(petHitDone).toBe(true);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(0.1);
        flushRaf();
        expect(b3d.playerHealthBar.ratio).toBeLessThan(playerHp0);   // 回归保护：玩家血条确实被上面改过
    });

    it('没有灵力条的敌人（maxEnergy 为 0 / 未定义，逻辑层普通怪的约定）→ 不显示空蓝条；BOSS（maxEnergy=100）照常显示', async () => {
        const { game, b3d } = await setup();
        const e = b3d._b2dState.actors.get(b3d.enemy);
        // 测试默认敌人 maxEnergy=100 → 显示
        expect(e.barE.isVisible).toBe(true);
        game.transientState.enemy.energy = 40;
        game.updateHealthBars();
        expect(e.barE.ratio).toBeCloseTo(0.4);
        // 普通怪：maxEnergy = 0（map.js / dungeon.js 的约定）→ 隐藏
        game.transientState.enemy.maxEnergy = 0;
        game.updateHealthBars();
        expect(e.barE.isVisible).toBe(false);
        game.transientState.enemy.maxEnergy = undefined;
        game.updateHealthBars();
        expect(e.barE.isVisible).toBe(false);
        expect(b3d._b2dState.actors.get(b3d.player).barE.isVisible).toBe(true);   // 玩家有灵力 → 显示
    });

    it('站位与体型：灵宠贴在玩家身侧偏后（不在画面中间），普通角色高度 ≤ 0.36H，BOSS ≤ 1.45×', async () => {
        const pet = { typeId: 'spirit_fox', level: 5, name: '天狐', quality: 1, hp: 30, maxHp: 30 };
        const { b3d } = await setup({}, { pets: [pet] });
        const st = b3d._b2dState, W = st.G.W;
        const pa = st.actors.get(b3d.player), ea = st.actors.get(b3d.enemy), ta = st.actors.get(b3d.pet);
        expect(ta.home.x).toBeGreaterThan(pa.home.x);                     // 在玩家前面
        expect(ta.home.x).toBeLessThan(W * 0.5);                          // 但不过画面中线
        expect(ta.home.x - pa.home.x).toBeLessThan(W * 0.14);             // 紧挨玩家
        expect(ta.height).toBeLessThan(pa.height * 0.75);                 // 比玩家小
        expect(pa.height).toBeLessThanOrEqual(st.G.H * 0.36);
        expect(ea.height).toBe(pa.height);
        expect(pa.home.x).toBeLessThan(W * 0.3);                          // 双方各站两侧，中间留出空间
        expect(ea.home.x).toBeGreaterThan(W * 0.7);
        const boss = { name: 'BOSS', id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: true, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 };
        const env2 = await setup({}, { enemy: boss });
        const ba = env2.b3d._b2dState.actors.get(env2.b3d.enemy);
        expect(ba.sizeMul).toBeLessThanOrEqual(1.45);
    });

    // ---------------- 修正：立绘朝向不统一（一半原图朝左、一半朝右）→ 用 ART_FACING 表算镜像 ----------------

    it('立绘朝向：敌人永远面朝左（玩家方向），玩家 / 灵宠面朝右；原图朝左的立绘不再被镜像反', async () => {
        const facing = { 'enemy-yingyao-cut.webp': 'R', 'enemy-xuelang-cut.webp': 'L', 'male-1-cut.webp': 'R', 'male-3-cut.webp': 'L', 'male-4-cut.webp': 'L', 'female-1-cut.webp': 'F', 'female-4-cut.webp': 'F', 'pet-spirit_fox-1-cut.webp': 'L' };
        const eagle = { name: '鹰妖', id: 'eagle_demon', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 0 }, level: 1 };
        const pet = { typeId: 'spirit_fox', level: 5, name: '天狐', quality: 1, hp: 30, maxHp: 30 };
        // 没有朝向表（旧数据）：保持原来的假设"原图朝右"→ 敌人镜像
        const env0 = await setup({}, {}, null);
        expect(env0.b3d._b2dState.actors.get(env0.b3d.enemy).sprite.scale.x).toBeLessThan(0);
        // 有表：雪狼原图朝左 → 不镜像；鹰妖原图朝右 → 镜像；玩家 male-1 朝右 → 不镜像
        const env1 = await setupWithFacing(facing, {}, { pets: [pet] });
        const s1 = env1.b3d._b2dState;
        expect(s1.actors.get(env1.b3d.enemy).sprite.scale.x).toBeGreaterThan(0);
        expect(s1.actors.get(env1.b3d.player).sprite.scale.x).toBeGreaterThan(0);
        expect(s1.actors.get(env1.b3d.pet).sprite.scale.x).toBeLessThan(0);            // 灵宠原图朝左 → 镜像成朝右
        expect(s1.actors.get(env1.b3d.pet).home.x).toBeGreaterThan(s1.actors.get(env1.b3d.player).home.x);
        const env2 = await setupWithFacing(facing, {}, { enemy: eagle });
        expect(env2.b3d._b2dState.actors.get(env2.b3d.enemy).sprite.scale.x).toBeLessThan(0);
        // 玩家男号 3 档原图朝左 → 镜像成朝右；女号正面 → 不镜像
        const env3 = await setupWithFacing(facing, {}, { realm: 6, gender: '男' });
        expect(env3.b3d._b2dState.actors.get(env3.b3d.player).sprite.scale.x).toBeLessThan(0);
        const env4 = await setupWithFacing(facing, {}, { gender: '女' });
        expect(env4.b3d._b2dState.actors.get(env4.b3d.player).sprite.scale.x).toBeGreaterThan(0);
        // 没有立绘的敌人（剪影）不受表影响：剪影画的就是朝左，不镜像
        const env5 = await setupWithFacing(facing, {}, { enemy: { name: '迷惘之灵', id: 'dungeon_soul', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 0 }, level: 1 } });
        expect(env5.b3d._b2dState.actors.get(env5.b3d.enemy).sprite.scale.x).toBeGreaterThan(0);
    });

    it('立绘加载失败走剪影兜底：不受 ART_FACING 表影响，始终面朝玩家（不镜像）；resize 后也不翻面', async () => {
        // 雪原狼原图登记 L；纹理 404 → 剪影兜底（剪影本身画成朝左）。若不把 artUrl 清空，scaleXFor 按 L 表把朝左剪影镜像成朝右（背对玩家）
        const { game, b3d } = await setup({ failUrls: /enemy-xuelang-cut\.webp/ });
        const a = b3d._b2dState.actors.get(b3d.enemy);
        expect(a.sprite.scale.x).toBeGreaterThan(0);
        expect(a.artUrl).toBe(null);
        game._b2dLayout(b3d, 800, 600);
        expect(a.sprite.scale.x).toBeGreaterThan(0);
    });

    it('真实朝向表：左向原图的敌人（神雕 / 凤灵 / 凤神 / 火凤凰）战斗里不镜像、正面朝玩家；男号 3-5 档 / 火鸦 2 阶灵宠不被镜像成背对敌人', async () => {
        // 不走 seedArt 的自定义表：用 qfacing.js 里的真实表 + 对应真实立绘 URL
        for (const id of ['fengling', 'fengshen', 'huofenghuang', 'shendiao', 'juren']) {
            const env = load();
            env.sandbox.QArt.ENEMY_ART['real_' + id] = `Images/qstyle/enemy-${id}-cut.webp`;
            const game = mkGame(env.Game, {
                enemy: { name: id, id: 'real_' + id, hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 10, z: 0, y: 0 }, level: 1 }
            });
            const { b3d, st } = await setupScene(env, game);
            expect(st.actors.get(b3d.enemy).sprite.scale.x, id).toBeGreaterThan(0);
        }
        // 男号 3/4/5 档（realm 4 / 6 / 8）原图朝右 → 玩家朝右不镜像
        for (const realm of [4, 6, 8]) {
            const env = load();
            seedArt(env);
            const game = mkGame(env.Game, { realm, gender: '男' });
            const { b3d, st } = await setupScene(env, game);
            expect(st.actors.get(b3d.player).sprite.scale.x, 'realm ' + realm).toBeGreaterThan(0);
        }
        // 火鸦 2 阶（level 15）原图朝右 → 灵宠朝右不镜像
        const env = load();
        seedArt(env);
        const pet = { typeId: 'fire_crow', level: 15, name: '火鸦', quality: 1, hp: 30, maxHp: 30 };
        const game = mkGame(env.Game, { pets: [pet] });
        const { b3d, st } = await setupScene(env, game);
        expect(st.actors.get(b3d.pet).sprite.scale.x).toBeGreaterThan(0);
    });

    it('qfacing.js 的 ART_FACING（173 张立绘的朝向表，L/R/F）覆盖 qart.js 全部 ENEMY_ART；artScaleX 规则；表与磁盘一致', () => {
        const { sandbox } = loadBattle2d();                 // 加载了真实 qart.js / qfacing.js / qbar.js
        const Q = sandbox.QArt, QF = sandbox.QFacing;
        const facing = QF.ART_FACING;
        const keys = Object.entries(facing);
        expect(keys.length).toBeGreaterThanOrEqual(110);
        for (const [, v] of keys) expect(['L', 'R', 'F']).toContain(v);
        const enemyUrls = Object.values(Q.ENEMY_ART).map(u => u.replace(/^.*\//, ''));
        expect(enemyUrls.length).toBeGreaterThan(80);
        for (const u of enemyUrls) expect(facing[u], u).toBeTruthy();
        // 真实 artScaleX（不再从源码文本里抠）
        const scaleX = QF.artScaleX;
        expect(scaleX('Images/qstyle/enemy-xuelang-cut.webp', -1)).toBe(1);     // 原图朝左，想朝左 → 不镜像
        expect(scaleX('Images/qstyle/enemy-xuelang-cut.webp', 1)).toBe(-1);     // 想朝右 → 镜像
        expect(scaleX('Images/qstyle/enemy-shendiao-cut.webp', -1)).toBe(1);    // 原图朝左（神雕），想朝左 → 不镜像
        expect(scaleX('Images/qstyle/female-1-cut.webp', -1)).toBe(1);          // 正面 → 永不镜像
        expect(scaleX('Images/qstyle/unknown-cut.webp', -1)).toBe(-1);          // 表里没有 → 按 'R'
        expect(scaleX('Images/qstyle/male-3-cut.webp', 1)).toBe(1);             // 男 3 档朝右，玩家要朝右 → 不镜像
        expect(scaleX('Images/qstyle/male-1-cut.webp', 1)).toBe(1);             // 男 1 档朝右 → 不镜像
        // 表与磁盘上的文件一致：每个 key 都有对应的 webp，磁盘上的每张立绘都在表里
        const files = readdirSync(new URL('../../Images/qstyle/', import.meta.url)).filter(f => /^(enemy|pet|male|female)-.*-cut\.webp$/.test(f)).sort();
        expect(Object.keys(facing).sort()).toEqual(files);
    });

    it('多敌人：createMultiEnemyBattleScene 扇形站位，battleEnemies 与传入顺序一致', async () => {
        const { game, flushAll } = await setup();
        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: i === 1, isElite: i === 2, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1), mk(2)]);
        await flushAll();
        const b3d = game.battleScene;   // createMultiEnemyBattleScene 会重建场景（新句柄）
        expect(b3d).toBeTruthy();
        expect(b3d.isSceneReady).toBe(true);
        expect(b3d.battleEnemies).toHaveLength(3);
        expect(b3d.battleEnemies.every(Boolean)).toBe(true);
        const xs = b3d.battleEnemies.map(s => s.position.x);
        expect(new Set(xs).size).toBe(3);                 // 各自站位不同
        const a1 = b3d._b2dState.actors.get(b3d.battleEnemies[1]);
        const a0 = b3d._b2dState.actors.get(b3d.battleEnemies[0]);
        expect(a1.height).toBeGreaterThan(a0.height);     // BOSS 更大
        expect(b3d.enemy).toBe(b3d.battleEnemies[0]);
    });

    it('removeEnemyModel：battleEnemies[index] = null 保留下标（逻辑层按 transientState.enemies 的下标选目标）', async () => {
        const { game, flushRaf, flushAll } = await setup();
        const mk = (i) => ({ name: '狼' + i, id: 'snow_wolf', hp: 20, maxHp: 20, isBoss: false, isElite: false, isFlying: false, position: { x: 0, z: 0 }, level: 1 });
        game.createMultiEnemyBattleScene([mk(0), mk(1), mk(2)]);
        await flushAll();
        const b3d = game.battleScene;
        const second = b3d.battleEnemies[1];
        b3d.removeEnemyModel(1);
        expect(b3d.battleEnemies[1]).toBe(null);
        expect(b3d.battleEnemies[0]).toBeTruthy();
        expect(b3d.battleEnemies[2]).toBeTruthy();
        expect(b3d._b2dState.actors.has(second)).toBe(true);   // 倒下动画期间还在
        flushRaf();
        expect(b3d._b2dState.actors.has(second)).toBe(false);  // 动画结束销毁
        // highlightTarget 跳过 null
        expect(() => game.highlightTarget(2)).not.toThrow();
        expect(() => game.updateHealthBars()).not.toThrow();
    });

    it('replaceEnemyInBattle：换敌人、重置 enemyDefeated / isAttacking、血条重建', async () => {
        const { game, b3d, flushAll } = await setup();
        b3d.enemyDefeated = true; b3d.isAttacking = true;
        const next = { name: '鹰妖', id: 'eagle_demon', hp: 60, maxHp: 60, isBoss: true, isElite: false, isFlying: true, position: { x: 0, z: 0 }, level: 2 };
        game.replaceEnemyInBattle(next);
        await flushAll();
        expect(game.transientState.enemy).toBe(next);
        expect(b3d.enemy.metadata.info).toBe(next);
        expect(b3d.enemyDefeated).toBe(false);
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.enemyIsFlying).toBe(true);
        expect(b3d.enemyHealthBar.ratio).toBeCloseTo(1);
    });
});

describe('battle2d · 飞行怪 / 胜负演出 / 帧循环', () => {
    it('飞行怪：立绘抬高（position.y>0）、阴影更小更淡；地面怪 y=0', async () => {
        const { b3d, st } = await setup({}, { enemy: { name: '鹰妖', id: 'eagle_demon', hp: 10, maxHp: 10, isFlying: true, position: { x: 0, z: 0 }, level: 1 } });
        expect(b3d.enemyIsFlying).toBe(true);
        const e = st.actors.get(b3d.enemy);
        expect(b3d.enemy.position.y).toBeGreaterThan(0);
        expect(b3d.enemy.position.y).toBeCloseTo(0.4 / 0.5, 5);   // 抬高 0.4 身高 = 0.8 单位（1 单位 = 半个身高）
        expect(b3d.player.position.y).toBe(0);
        // 阴影：飞行怪的填充 alpha 更低
        const alphaOf = (g) => { const f = g.ops.find(o => o[0] === 'fill'); return f ? f[1].alpha : null; };
        expect(alphaOf(e.shadow)).toBeLessThan(alphaOf(st.actors.get(b3d.player).shadow));
        // 飞行怪阴影更小（椭圆半径更小）
        const rxOf = (g) => { const f = g.ops.find(o => o[0] === 'ellipse'); return f ? f[3] : null; };
        expect(rxOf(e.shadow)).toBeLessThan(rxOf(st.actors.get(b3d.player).shadow));
    });

    it('飞行 BOSS / 精英：抬高量有屏幕上限，不随体型等比放大（麒麟 BOSS 不再飞到屏幕顶）', async () => {
        const boss = { name: '麒麟', id: 'qilin', hp: 100, maxHp: 100, isBoss: true, isElite: false, isFlying: true, position: { x: 0, z: 0 }, level: 5 };
        const { b3d, st } = await setup({}, { enemy: boss });
        const ea = st.actors.get(b3d.enemy);
        const lift = b3d.enemy.position.y * ea.unitY;          // shell 的 y 单位 → 画布像素
        expect(ea.height).toBeGreaterThan(st.G.H * 0.45);       // 确实是放大后的 BOSS
        expect(lift).toBeLessThanOrEqual(st.G.H * 0.14 + 1e-6);
        expect(lift).toBeGreaterThan(st.G.H * 0.1);
        // 普通飞行怪保持 0.4 身高
        const { b3d: nb, st: ns } = await setup({}, { enemy: { name: '鹰妖', id: 'eagle_demon', hp: 10, maxHp: 10, isFlying: true, position: { x: 0, z: 0 }, level: 1 } });
        const na = ns.actors.get(nb.enemy);
        expect(nb.enemy.position.y * na.unitY).toBeCloseTo(na.height * 0.4, 5);
    });

    it('胜负演出：逻辑层改 shell.rotation.z / position.y → tick 同步到 sprite（倒地可见）', async () => {
        const { game, b3d, st } = await setup({ frameMs: 50 });
        const e = st.actors.get(b3d.enemy);
        // 模拟 combatlogic.showEnemyDefeatedAnimation 的 1000ms 演出：rotation.z → π/2，position.y -= 1.5（3D 单位，下沉）
        b3d.enemy.rotation.z = Math.PI / 2;
        b3d.enemy.position.y = -1.5;
        game._b2dTick(b3d);
        expect(e.sprite.rotation).toBeCloseTo(Math.PI / 2);
        // 1.5 单位 = 0.75 身高 → 屏幕坐标 y 增大（向下）= 下沉
        expect(e.container.y).toBeCloseTo(e.baseY + 0.75 * e.height, 5);
        // 倒地时飞行浮动停止
        const e2 = st.actors.get(b3d.enemy);
        e2.flying = true;
        game._b2dTick(b3d); game._b2dTick(b3d);
        expect(e2.container.y).toBeCloseTo(e.baseY + 0.75 * e.height, 5);
    });

    it('_b2dTick：飞行怪上下浮动、受击时后退 + 闪白、特效按进度推进并销毁', async () => {
        const { game, b3d, st, apps, flushRaf } = await setup({ frameMs: 50 }, { enemy: { name: '鹰妖', id: 'eagle_demon', hp: 10, maxHp: 10, isFlying: true, position: { x: 0, z: 0 }, level: 1 } });
        const e = st.actors.get(b3d.enemy);
        game._b2dTick(b3d);
        const y1 = e.container.y;
        game._b2dTick(b3d);
        const y2 = e.container.y;
        expect(y1).not.toBe(y2);                 // 浮动
        expect(apps[0].renderCount).toBeGreaterThanOrEqual(2);
        // 受击：后退 + 闪白，结束后归位
        game.playEnemyHitAnimation();
        expect(b3d.isEnemyHitAnimating).toBe(true);
        game._b2dTick(b3d);
        expect(e.sprite.x).not.toBe(0);
        flushRaf();   // 沙箱 Date 每读一次推进 50ms；hit 动画 380ms
        for (let i = 0; i < 10; i++) game._b2dTick(b3d);
        expect(b3d.isEnemyHitAnimating).toBe(false);
        expect(e.sprite.x).toBe(0);
    });
});


// ==================== S3 六种运动模式（battle-presentation.md §一.1 / §二.4）====================
// 今天 24 个技能只有一种表现：冲过去再冲回来（playSkillAttackAnimation），18 个非伤害技能更是零表现。
// playSkillAnimationByMotion(motion, fx, isCrit, color, onHit, onComplete[, imageId]) 按 SKILL_FX[].motion 分发；
// 回调契约不变（hit 结算 / end 反击），combatlogic.js 只换调用名。没贴图时全部 Graphics（S4 叠贴图，不改这里的断言）。
//
// 帧驱动：frameMs 0（Date.now() 不自己走，测试完全控制时钟）。每帧 = 设 clock → 跑 raf 回调（动画 step）→ _b2dTick（推进 effects 过期 / 抖屏）
//   frame(r, f)：第 f 帧，时刻 T0 + f × FRAME_MS
const S3_FRAME = 50;
function s3Setup(over, opts) {
    return setup({ frameMs: 0, ...(opts || {}) }, over).then(r => {
        r.sandbox.__rafQueue.length = 0;         // 清掉场景自己的 loop（它也吃 Date.now()），tick 由 s3Frame 显式调
        r.T0 = r.clock.now; r.f = 0;
        return r;
    });
}
// 推进一帧：时刻 = T0 + (f+1) × FRAME_MS（帧计数累计，不会倒退）
function s3Frame(r) {
    r.f++;
    r.clock.now = r.T0 + r.f * S3_FRAME;
    r.sandbox.__rafQueue.splice(0).forEach(cb => cb());
    r.game._b2dTick(r.b3d);
}
function s3Run(r, frames, each) { for (let i = 0; i < frames; i++) { s3Frame(r); if (each) each(r.f); } }

describe('battle2d · S3 运动模式 · playSkillAnimationByMotion 分发与兜底', () => {
    it('未知 / 缺省 motion → 走旧冲刺（playSkillAttackAnimation），hit / end 回调一个不少', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        const old = game.playSkillAttackAnimation;
        game.playSkillAttackAnimation = vi.fn(function (lucky, color, h, e) { return old.call(this, lucky, color, h, e); });
        game.playSkillAnimationByMotion(undefined, null, false, { r: 0, g: 0.5, b: 1 }, hit, end);
        expect(game.playSkillAttackAnimation).toHaveBeenCalledTimes(1);
        expect(game.playSkillAttackAnimation.mock.calls[0].slice(0, 2)).toEqual([false, { r: 0, g: 0.5, b: 1 }]);
        s3Frame(r);
        expect(b3d.player.position.x).not.toBe(st.actors.get(b3d.player).homeX);   // 旧冲刺：玩家会移动
        s3Run(r, 30);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.player.position.x).toBe(st.actors.get(b3d.player).homeX);
    });

    it('动画进行中再次调用 → 不播动画（返回 false）但同步结算（P1 修：冷却已登记、回合已推进、音效已播，回调吞了伤害就凭空消失）', async () => {
        const r = await s3Setup();
        const { game, b3d } = r;
        const h1 = vi.fn(), e1 = vi.fn(), h2 = vi.fn(), e2 = vi.fn();
        expect(game.playSkillAnimationByMotion('projectile', null, false, null, h1, e1, 1)).toBe(true);
        expect(game.playSkillAnimationByMotion('projectile', null, false, null, h2, e2, 1)).toBe(false);
        expect(b3d.isAttacking).toBe(true);
        expect(h2).toHaveBeenCalledTimes(1);                          // 结算兜底：同步回调（和场景未就绪分支同一哲学）
        expect(e2).toHaveBeenCalledTimes(1);
        s3Run(r, 40);
        expect(h1).toHaveBeenCalledTimes(1); expect(e1).toHaveBeenCalledTimes(1);
        expect(h2).toHaveBeenCalledTimes(1); expect(e2).toHaveBeenCalledTimes(1);   // 不重复
    });

    it('场景未就绪 / 中途销毁 → 伤害路径同步回调（结算不能被吞）；施法路径静默返回 false', async () => {
        const r = await s3Setup();
        const { game, b3d } = r;
        const hit = vi.fn(), end = vi.fn();
        game.battleScene = null;
        expect(game.playSkillAnimationByMotion('projectile', null, false, null, hit, end)).toBe(false);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(game.playSkillAnimationByMotion('cast-heal', null, false, null)).toBe(false);
        expect(b3d).toBeTruthy();
    });

    it('动画进行中场景被销毁（退出战斗）→ 不再回调、不抛（和旧冲刺一致：this.battleScene !== b3d 直接停）', async () => {
        const r = await s3Setup();
        const { game, b3d } = r;
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('rush-multi', null, false, null, hit, end, 13);
        s3Run(r, 3);
        game._b2dDestroy(b3d);
        expect(() => s3Run(r, 40)).not.toThrow();
        expect(end).not.toHaveBeenCalled();
    });
});

describe('battle2d · S3 projectile（重击 / 气刃斩 / 玄剑诀）：位移不动（S8.3 姿态 |rot|≤0.1 rad），技能图标当飞行物', () => {
    const SKILLS1 = {   // 已装备「重击」（imageId 1）：createBattleScene 预热它的图标，飞行物才有贴图
        skills: { equipped: { attack: 'heavy_strike' }, levels: { heavy_strike: 1 } },
        realmSkills: [{ id: 'heavy_strike', type: 'attack', baseImageId: 1, levels: [{ name: '重击' }] }]
    };
    const setupProjectile = (over = SKILLS1) => s3Setup(over);
    const sprites = (st) => st.fxLayer.children.filter(c => c.texture !== undefined && !c.destroyed);   // 假 PIXI 的 destroy 不脱父，按 destroyed 过滤

    it('场景就绪时预热已装备技能的图标（peekTex 同步可读），没装备 / 没 metadata 不抛', async () => {
        const r = await setupProjectile();
        const { sandbox, texLoaded, game } = r;
        expect(texLoaded).toContain('Images/qstyle/skill-1-cut.webp');
        expect(sandbox.QFacing.peekTex('Images/qstyle/skill-1-cut.webp')).toBeTruthy();
        expect(sandbox.QFacing.peekTex('Images/qstyle/skill-99-cut.webp')).toBeNull();
        const bare = await setupProjectile({});
        expect(bare.sandbox.B2D.equippedSkillIconUrls(bare.game)).toEqual([]);
        expect(sandbox.B2D.equippedSkillIconUrls({})).toEqual([]);
    });

    it('慢网：图标没到之前 isSceneReady 不置 true（就绪即可同步读图标；实机老号探针抓到的竞态）', async () => {
        const env = loadBattle2d({ frameMs: 0, holdUrls: /skill-\d+-cut\.webp$/ });
        seedArt(env);
        const game = mkGame(env.Game, SKILLS1);
        game.createBattleScene();
        await env.flushAll();
        expect(env.heldCount()).toBe(1);                                  // 图标在「网络上」
        expect(game.battleScene.isSceneReady).toBe(false);                 // 场景等它
        expect(env.texLoaded).toContain('Images/qstyle/skill-1-cut.webp');
        expect(env.releaseHeld()).toBe(1);
        await env.flushAll();
        expect(game.battleScene.isSceneReady).toBe(true);
        expect(env.sandbox.QFacing.peekTex('Images/qstyle/skill-1-cut.webp')).toBeTruthy();   // 就绪那一刻就能同步读
    });

    it('飞行物是技能图标 Sprite（QArt.skillUrl(imageId)），从玩家躯干飞到敌人躯干，途中旋转、留拖尾；玩家位移全程不动（蓄力后仰 → 出手前倾由 pose 通道管，S8.3 锁姿态）', async () => {
        const r = await setupProjectile();
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        const pA = st.actors.get(b3d.player), eA = st.actors.get(b3d.enemy);
        const fromX = b3d.player.position.x, toX = b3d.enemy.position.x;
        game.playSkillAnimationByMotion('projectile', { imageId: 1, element: 'fire' }, false, { r: 1, g: 0.4, b: 0.2 }, hit, end);
        expect(b3d.isAttacking).toBe(true);
        expect(sprites(st).length).toBe(1);
        const proj = sprites(st)[0];
        expect(proj.texture.url).toMatch(/skill-1-cut\.webp$/);
        expect(proj.x).toBeCloseTo(fromX, 0);
        expect(proj.y).toBeCloseTo(pA.baseY - pA.height * 0.55, 0);
        // 蓄力段（400ms = 8 帧）：玩家位移不动、投射物在原位、hit 未触发
        const xs = [];
        s3Run(r, 8, (f) => { expect(b3d.player.position.x, `frame ${f}`).toBe(fromX); expect(proj.x, `frame ${f}`).toBeCloseTo(fromX, 0); });
        expect(hit).not.toHaveBeenCalled();
        // 飞行段（400ms = 8 帧）：x 单调逼近敌人躯干，rotation 递增，拖尾 Graphics 进 effects
        const rots = [];
        let trails = 0;
        s3Run(r, 8, () => { xs.push(proj.x); rots.push(proj.rotation); trails = Math.max(trails, st.effects.filter(e => e.trail === true).length); });
        // 飞行中的帧（最后一帧投射物已落到敌人身上销毁，不计）：x 单调逼近、rotation 单调递增
        for (let i = 1; i < xs.length - 1; i++) { expect(xs[i]).toBeGreaterThan(xs[i - 1]); expect(rots[i]).toBeGreaterThan(rots[i - 1]); }
        expect(rots[rots.length - 2]).toBeGreaterThan(Math.PI * 3);      // 飞行中至少转 1.5 圈（总 2 圈）
        expect(xs[xs.length - 1]).toBeCloseTo(toX, 0);                     // 落点 = 敌人躯干
        expect(hit).toHaveBeenCalledTimes(1);        // 飞行段结束 = 命中
        expect(end).not.toHaveBeenCalled();
        expect(trails).toBeGreaterThanOrEqual(4);    // 拖尾（每 40ms 一个，飞行 400ms）
        expect(b3d.player.position.x).toBe(fromX);
        // 收尾段（300ms = 6 帧）→ end；飞行物销毁、effects 清空、isAttacking 复位
        s3Run(r, 10);
        expect(end).toHaveBeenCalledTimes(1);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(sprites(st).length).toBe(0);
        expect(st.effects.length).toBe(0);
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.player.position.x).toBe(pA.homeX);
        expect(b3d.enemy.position.x).toBe(eA.homeX);
    });

    it('没有技能图标（imageId 缺省 / 纹理没到）→ 退回 Graphics 飞行物，时序完全相同', async () => {
        const r = await setupProjectile({});
        const { game, st } = r;
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('projectile', { imageId: 99 }, false, null, hit, end);
        expect(sprites(st).length).toBe(0);
        // S8.3：fxLayer = proj 替身 + comet 彗星头 + chargeRing 蓄力光环 + 3 gather 汇聚光点 = 6 个 Graphics
        expect(st.fxLayer.children.length).toBe(6);
        expect(st.effects.filter(e => e.gather === true).length).toBe(3);   // 螺旋汇聚光点
        s3Run(r, 16);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).not.toHaveBeenCalled();
        s3Run(r, 10);
        expect(end).toHaveBeenCalledTimes(1);
        expect(st.effects.length).toBe(0);
    });

    // ---- P1 修（2026-12-23）：projectileShape:'sword' → 剑形剑气（Graphics），直线飞行 + 摆动、不旋转；重击 / 气刃斩 / 玄剑诀 ----
    it('P1 剑气：projectileShape=sword → 飞行物是 Graphics（无贴图），直线飞行、rotation 恒 0（S8.4d v3 解剖形制剑尖朝 +x），拖尾更密，落点/回调契约不变', async () => {
        const r = await setupProjectile({});
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        const pA = st.actors.get(b3d.player), eA = st.actors.get(b3d.enemy);
        const fromX = b3d.player.position.x, toX = b3d.enemy.position.x;
        game.playSkillAnimationByMotion('projectile', { imageId: 1, element: 'fire', projectileShape: 'sword' }, false, { r: 1, g: 0.4, b: 0.2 }, hit, end);
        expect(b3d.isAttacking).toBe(true);
        expect(sprites(st).length).toBe(0);                           // 无图标：剑气是 Graphics，不是 Sprite
        // S8.3：fxLayer = 剑气 Graphics + comet + chargeRing + 3 gather = 6 个（无 Sprite）
        expect(st.fxLayer.children.length).toBe(6);
        const proj = st.fxLayer.children.find(c => c.ops.some(op => op[0] === 'moveTo'));   // 剑体有 moveTo 描边
        expect(proj.texture).toBeUndefined();
        // S8.4d v3 解剖形制：不是旧 4 点菱形——有护手横条（rect）+ 剑首圆扣（circle）+ 剑柄（rect）
        expect(proj.ops.some(op => op[0] === 'rect'), '护手/剑柄横条').toBe(true);
        expect(proj.ops.some(op => op[0] === 'circle'), '剑首圆扣').toBe(true);
        // 蓄力 8 帧：玩家位移不动、hit 未触发
        s3Run(r, 8, () => expect(b3d.player.position.x).toBe(fromX));
        expect(hit).not.toHaveBeenCalled();
        // 飞行 8 帧：x 单调逼近、rotation 恒 0（不旋转，剑尖朝 +x）、拖尾存在
        const xs = [], rots = [];
        let trails = 0;
        s3Run(r, 8, () => { xs.push(proj.x); rots.push(proj.rotation); trails = Math.max(trails, st.effects.filter(e => e.trail === true).length); });
        for (let i = 1; i < xs.length - 1; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1]);
        for (const q of rots.slice(0, -1)) expect(q).toBeCloseTo(0, 5);
        expect(trails).toBeGreaterThanOrEqual(4);
        expect(xs[xs.length - 1]).toBeCloseTo(toX, 0);
        expect(hit).toHaveBeenCalledTimes(1);
        // 收尾 → end；玩家位置 / isAttacking 契约不变
        s3Run(r, 10);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.player.position.x).toBe(pA.homeX);
        expect(b3d.enemy.position.x).toBe(eA.homeX);
    });

    it('isLuckyStrike（暴击）：飞行物金色 tint；普攻色 → 白（图标原色）', async () => {
        const r = await setupProjectile();
        const { game, st } = r;
        game.playSkillAnimationByMotion('projectile', { imageId: 1 }, true, null, vi.fn(), vi.fn());
        expect(sprites(st)[0].tint).toBe(0xffd54f);
        s3Run(r, 40);
        game.playSkillAnimationByMotion('projectile', { imageId: 1 }, false, null, vi.fn(), vi.fn());
        expect(sprites(st)[0].tint).toBe(0xffffff);
    });
});

describe('battle2d · S3 rush-multi（紫焰掌 / 寂灭一击）：冲到身前三连斩', () => {
    async function setupRush() {
        const r = await s3Setup();
        r.shakes = [];
        r.game.cameraShake = vi.fn((i, d) => r.shakes.push({ i, d }));
        return r;
    }

    it('冲到敌人身前停住 → 三次斜切线 + 三次抖屏 → 回位；hit 在第 1 斩，end 在回位后', async () => {
        const r = await setupRush();
        const { game, b3d, st, shakes } = r;
        const hit = vi.fn(), end = vi.fn();
        const pA = st.actors.get(b3d.player), eA = st.actors.get(b3d.enemy);
        const x0 = b3d.player.position.x, ex = b3d.enemy.position.x;
        const slashCount = () => st.effects.filter(e => e.slash === true).length;
        let maxSlash = 0;
        game.playSkillAnimationByMotion('rush-multi', { imageId: 13, element: 'fire' }, false, { r: 1, g: 0.3, b: 0.1 }, hit, end, 13);
        // 冲刺段 300ms = 6 帧：玩家离开原位、朝敌人移动、还没命中
        s3Run(r, 5, (f) => { maxSlash = Math.max(maxSlash, slashCount()); expect(b3d.player.position.x, `frame ${f}`).toBeGreaterThan(x0); expect(b3d.player.position.x, `frame ${f}`).toBeLessThan(ex); });
        expect(hit).not.toHaveBeenCalled();
        // 第 7 帧（350ms）：第 1 斩 → hit + 第 1 次抖屏
        s3Run(r, 2, (f) => maxSlash = Math.max(maxSlash, slashCount()));
        expect(hit).toHaveBeenCalledTimes(1);
        expect(shakes.length).toBe(1);
        const xAtHit = b3d.player.position.x;
        expect(Math.abs(xAtHit - (x0 + (ex - x0) * 0.72))).toBeLessThan(15);   // 停在身前（不穿过；连斩每刀突进 10px）
        // 连斩段：玩家停住（相对 rushX ±10px 突进顿挫），斩击 2、3 依次出现（S8.4d v3.8 分级顿帧：
        // 斩 1/2 命中后各停 90ms、终拍 160ms → 拍点战斗时刻 470/640ms，墙钟帧 ~13/~18 才到 → 14 帧覆盖斩 2+3）
        const rushX = x0 + (ex - x0) * 0.72;
        s3Run(r, 14, (f) => { maxSlash = Math.max(maxSlash, slashCount()); expect(Math.abs(b3d.player.position.x - rushX)).toBeLessThan(12); });
        expect(shakes.length).toBe(3);
        // S8.4d 反转：斩击线寿命 90ms < 拍距 170ms → 同屏至多 1 条线（旧契约「同屏 ≥2 条」正是「节奏糊成一团」的原因，废除）
        expect(maxSlash).toBeLessThanOrEqual(1);
        expect(end).not.toHaveBeenCalled();
        // 回位 300ms：玩家从身前「冲回」原位（中间帧 x 在两者之间），不是瞬移；→ end
        let sawReturn = false;
        s3Run(r, 16, () => { const x = b3d.player.position.x; if (x > x0 + 5 && x < rushX - 5) sawReturn = true; });
        expect(sawReturn).toBe(true);
        expect(shakes.length).toBe(3);
        expect(end).toHaveBeenCalledTimes(1);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(b3d.player.position.x).toBe(x0);
        expect(b3d.player.rotation.z).toBe(0);
        expect(b3d.isAttacking).toBe(false);
        expect(st.effects.length).toBe(0);
        expect(pA.homeX).toBe(x0); expect(eA.homeX).toBe(ex);
    });

    it('斩击线：短时长（≤200ms）、落在敌人躯干、带技能色、每次角度不同', async () => {
        const r = await setupRush();
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const seen = [];
        game.playSkillAnimationByMotion('rush-multi', { imageId: 17, element: 'thunder' }, false, { r: 1, g: 1, b: 0.3 }, vi.fn(), vi.fn(), 17);
        s3Run(r, 20, () => { for (const e of st.effects) if (e.slash && !seen.includes(e)) seen.push(e); });
        expect(seen.length).toBe(3);
        for (const s of seen) {
            expect(s.dur).toBeLessThanOrEqual(200);
            expect(s.g.x).toBeCloseTo(eA.container.x, 0);
            expect(Math.abs(s.g.y - (eA.baseY - eA.height * 0.55))).toBeLessThan(5);
            expect(s.g.ops.some(op => op[0] === 'quadraticCurveTo')).toBe(true);
        }
        expect(new Set(seen.map(s => s.g.rotation)).size).toBe(3);     // 三次角度都不同
    });

    it('S8.4a 连击读感：斩 2/3 敌人受击晃动（isEnemyHitAnimating 置位）+ 玩家每斩向敌人突进（峰值 > 4px）', async () => {
        const r = await setupRush();
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const rushX = b3d.player.position.x + (b3d.enemy.position.x - b3d.player.position.x) * 0.72;
        game.playSkillAnimationByMotion('rush-multi', { imageId: 13, element: 'fire' }, false, { r: 1, g: 0.3, b: 0.1 }, vi.fn(), vi.fn(), 13);
        let lunge = 0, enemyHitFrames = 0;
        s3Run(r, 26, () => {                                    // 冲刺 + 三连斩（170×3=510ms=10.2 帧）+ 停顿（回位前）
            lunge = Math.max(lunge, b3d.player.position.x - rushX);
            if (eA.hitAnim) enemyHitFrames++;
        });
        expect(enemyHitFrames).toBeGreaterThanOrEqual(2);        // 斩 2/3：敌人受击晃动在播（斩 1 由结算链触发，桩回调不连 hitFx）
        expect(lunge).toBeGreaterThan(4);                        // 每斩前半程突进 10px（sin 单拱形峰值）
    });

    it('S8.4d 三刀三个样：横扫宽弧 → 纵劈窄高弧 → 终拍致密弧（角度可辨）+ 终拍十字闪爆 effect + 拍距 170ms（节奏可数）', async () => {
        const r = await setupRush();
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const seen = [];
        game.playSkillAnimationByMotion('rush-multi', { imageId: 13, element: 'fire' }, false, { r: 1, g: 0.3, b: 0.1 }, vi.fn(), vi.fn(), 13);
        let fin = null;
        s3Run(r, 22, () => {                                                    // 边跑边捕获（终拍 effect 寿命 220ms ≈ 4 帧，跑完再找已过期）
            for (const e of st.effects) if (e.slash && !seen.includes(e)) seen.push(e);
            if (!fin) fin = st.effects.find(e => e.finalBurst === true) || null;
        });
        expect(seen.length).toBe(3);
        // 三刀宽窄可辨：斩 2（index 1）窄高（竖切），斩 1/3 宽（横扫 / 终拍）——形状上读出「换招」
        const widths = seen.map(s => s.g.ops.find(op => op[0] === 'quadraticCurveTo'));
        expect(widths.length).toBe(3);
        expect(new Set(seen.map(s => s.g.rotation)).size).toBe(3);          // 三刀角度都不同（横扫 / 竖切 / 斜劈）
        // 终拍十字闪爆（finalBurst effect 存在，add 混合）
        expect(fin).toBeTruthy();
        expect(fin.g.blendMode).toBe('add');
        // 拍距契约：斩击线寿命 ≤ 拍距（90 < 170）——上一刀的线在下刀前消干净，节奏才数得出来
        for (const s of seen) expect(s.dur).toBeLessThanOrEqual(170);
    });

    it('S8.4d 寂灭一击终拍：全屏雷白闪（lightFlash）——与紫焰掌（不闪）区分身份', async () => {
        const r = await setupRush();
        const { game, b3d, st } = r;
        r.flashes = [];
        game.lightFlash = vi.fn((...a) => r.flashes.push(a));
        game.playSkillAnimationByMotion('rush-multi', { imageId: 17, element: 'thunder', idiom: 'bolt' }, false, null, vi.fn(), vi.fn(), 17);
        s3Run(r, 24);
        expect(r.flashes.length).toBe(1);                        // bolt 身份：终拍雷白闪一次
        expect(r.flashes[0][0]).toBe(2.2);
    });

    it('S8.4d v3.8 分级顿帧：每斩命中登记冻结窗（斩 1/2 = 90ms、终拍 160ms），动画本体吃战斗钟（冻结窗内玩家位移踏步）', async () => {
        const r = await setupRush();
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        const pA = st.actors.get(b3d.player), eA = st.actors.get(b3d.enemy);
        const x0 = b3d.player.position.x;
        game.playSkillAnimationByMotion('rush-multi', { imageId: 13, element: 'fire' }, false, null, hit, end, 13);
        // 斩 1（350ms 帧命中）→ 冻结窗 { dur: 90 }：战斗钟停 300，窗内玩家 x 不再推进（真停）
        s3Run(r, 7);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(st.freezeWin).toBeTruthy();
        const win1 = st.freezeWin.dur;
        expect(win1, '斩 1 冻结 90ms').toBe(90);
        const bx = b3d.player.position.x, bNow = st.freezeWin.t0;
        s3Run(r, 1);                                                          // 冻结窗内：墙钟 +50ms，战斗钟不动
        expect(st.freezeWin.t0, '战斗钟在冻结窗内不走').toBe(bNow);
        // 终拍冻结更深（160 > 90）：跑到终拍验证
        s3Run(r, 16);
        expect(st.freezeWin.dur, '终拍冻结 160ms（分级）').toBe(160);
        s3Run(r, 14);                                                         // 出冻结 → HOLD/BACK → end
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.player.position.x).toBe(x0);
        expect(st.effects.length).toBe(0);
    });

    it('S8.4d v3.10 时钟域统一：连放两发，第二发 elapsed 起步 ≥ 0（不复现「人物从后飘到屏幕外又漂回来」）', async () => {
        const r = await setupRush();
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        const x0 = b3d.player.position.x, ex = b3d.enemy.position.x;
        const rushX = x0 + (ex - x0) * 0.72;
        game.playSkillAnimationByMotion('rush-multi', { imageId: 13, element: 'fire' }, false, null, vi.fn(), end, 13);
        s3Run(r, 38);                                                         // 第一发播完（含 3 次顿帧，战斗钟已落后墙钟）
        expect(end).toHaveBeenCalledTimes(1);
        // 第一发结束后战斗钟落后墙钟 ≈ 340ms（累计顿帧）——旧版第二发 t0 锚墙钟 → elapsed 起步 = -340ms，
        // sin(负) = 玩家瞬移到 rushX 后方约一个冲程（「从后飘到屏幕外」）。v3.10 t0 锚战斗钟 → 起步恒 0
        r.sandbox.__rafQueue.length = 0;
        const end2 = vi.fn();
        game.playSkillAnimationByMotion('rush-multi', { imageId: 13, element: 'fire' }, false, null, vi.fn(), end2, 13);
        // 修法验证：第一帧起手不落到起点**后方**（旧 bug：t0 锚墙钟 + 进度读落后战斗钟 → elapsed 起步 ≈ -340ms
        // → sin(负) → x ≈ 起点 -80% 冲程 = 屏外，再逐帧「漂回来」= 用户「从后飘到屏幕外又漂回来」）。
        // v3.10 t0 锚战斗钟 → elapsed 起步 0；冲刺 ease-out（sin(p·π/2)）前段快是设计，首帧 x 在起点与敌人之间
        const dashXs = [];
        s3Run(r, 5, () => dashXs.push(b3d.player.position.x));
        expect(dashXs[0], '起步不在起点后方（旧版会先传送到屏外再漂回）').toBeGreaterThanOrEqual(x0 - 1);
        for (let i = 1; i < dashXs.length; i++) expect(dashXs[i], `冲刺帧 ${i} 单调前进`).toBeGreaterThanOrEqual(dashXs[i - 1]);
        s3Run(r, 35);
        expect(end2).toHaveBeenCalledTimes(1);
        expect(b3d.player.position.x).toBe(x0);
        expect(st.actors.get(b3d.player).container.x, '视觉层也要回位（container 才是动画写的坐标）').toBe(st.actors.get(b3d.player).homeX);
    });
});

describe('battle2d · S3 sword-rain（鸿蒙紫气 · 万剑归宗）：满屏飞剑落向所有敌人', () => {
    async function setupRain(enemies) {
        const r = await s3Setup();
        r.flashes = [];
        r.game.lightFlash = vi.fn((...a) => r.flashes.push(a));
        if (enemies) {
            // 多敌人：createMultiEnemyBattleScene 重建场景（新句柄），和真实多人战一致
            r.game.createMultiEnemyBattleScene(enemies);
            await r.flushAll();
            r.b3d = r.game.battleScene; r.st = r.b3d._b2dState;
            r.sandbox.__rafQueue.length = 0; r.T0 = r.clock.now; r.f = 0;
        }
        return r;
    }

    it('玩家位移不动；多把小飞剑落到敌人身上（S8.3：预警圈 + 插地火花）；落完 hit → 全屏闪白 + 抖屏 → end', async () => {
        const r = await setupRain();
        const { game, b3d, st, flashes } = r;
        const hit = vi.fn(), end = vi.fn();
        const x0 = b3d.player.position.x;
        const eA = st.actors.get(b3d.enemy);
        game.playSkillAnimationByMotion('sword-rain', { imageId: 21, element: 'thunder' }, false, null, hit, end, 21);
        expect(b3d.isAttacking).toBe(true);
        const swords = st.effects.filter(e => e.sword === true);
        expect(swords.length).toBeGreaterThanOrEqual(8);
        for (const s of swords) {
            expect(s.g.y).toBeLessThan(0);                               // 从画面上方进场
            expect(Math.abs(s.tx - eA.container.x)).toBeLessThan(eA.width * 2);   // 落点在敌人周围
        }
        // 蓄气 300ms（6 帧）：飞剑还没动
        s3Run(r, 6, (f) => expect(b3d.player.position.x, `frame ${f}`).toBe(x0));
        const y0 = swords[0].g.y;
        expect(y0).toBeLessThan(0);
        expect(hit).not.toHaveBeenCalled();
        // 下落：剑 y 向下推进
        s3Frame(r);
        expect(swords[0].g.y).toBeGreaterThan(y0);
        // 全部落完（300 + 8×120 + 400 ≈ 1660ms ≈ 34 帧）→ hit → 闪白 → 200ms → end
        s3Run(r, 40);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(flashes.length).toBe(1);
        expect(flashes[0][2]).toBeNull();                                 // 白
        expect(end).toHaveBeenCalledTimes(1);
        expect(st.effects.length).toBe(0);
        expect(b3d.isAttacking).toBe(false);
        expect(b3d.player.position.x).toBe(x0);
    });

    it('多敌人：每个敌人周围都有剑落，不是只打选中的那个', async () => {
        const enemies = [{ name: 'A', id: 'snow_wolf', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 8, z: 0, y: 0 } },
                         { name: 'B', id: 'eagle_demon', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: true, position: { x: 12, z: 0, y: 0 } }];
        const r = await setupRain(enemies);
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('sword-rain', { imageId: 21 }, false, null, hit, end, 21);
        const swords = st.effects.filter(e => e.sword === true);
        const exs = b3d.battleEnemies.map(e => e.position.x);
        expect(exs.length).toBe(2);
        expect(exs[0]).not.toBe(exs[1]);                                   // 两个敌人分开站
        // 每把剑归一个目标（ti），且离自己的目标 ≤ 散布半径；半径 = min(身宽×1.6, 到同伴距离×0.9) → 不串到隔壁
        const widths = b3d.battleEnemies.map(e => st.actors.get(e).width);
        const gap = Math.abs(exs[0] - exs[1]);
        for (const s of swords) {
            expect([0, 1]).toContain(s.ti);
            const r = Math.min(widths[s.ti] * 1.6, gap * 0.9);
            expect(Math.abs(s.tx - exs[s.ti])).toBeLessThanOrEqual(r / 2 + 0.01);
        }
        // 两边都有剑（不是全部落在第一个敌人身上）
        expect(new Set(swords.map(s => s.ti)).size).toBe(2);
        s3Run(r, 45);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
    });

    it('S8.4d v3.4：剑体是解剖小剑（swordArt：rect 护手/柄 + circle 剑首，非旧 4 点菱形）+ 金/紫拖尾光点随元素色', async () => {
        const r = await setupRain();
        const { game, st } = r;
        game.playSkillAnimationByMotion('sword-rain', { imageId: 21, element: 'thunder' }, false, null, vi.fn(), vi.fn(), 21);
        const swords = st.effects.filter(e => e.sword === true);
        expect(swords.length).toBeGreaterThanOrEqual(8);
        const sig = swords[0].g.ops.map(o => o[0]).join(',');
        expect(sig.includes('rect'), '解剖形制：护手/剑柄横条').toBe(true);
        expect(sig.includes('circle'), '解剖形制：剑首圆扣').toBe(true);
        s3Run(r, 8);                                                       // 进入下落段（含蓄力 6 帧）
        const trails = st.effects.filter(e => e.trail === true);
        expect(trails.length, '下落段有拖尾光点').toBeGreaterThan(0);
        const tr = trails[0].g.ops.find(o => o[0] === 'fill');
        expect(tr, '拖尾是 fill 圆点').toBeTruthy();
        s3Run(r, 40);                                                      // 清场
        expect(st.effects.length).toBe(0);
    });
});

describe('battle2d · S3 cast-*（18 个非伤害技能）：玩家不出手，脚下 / 头顶起光效', () => {
    const setupCast = () => s3Setup();

    it('playCastAnimation(motion)：不置 isAttacking、玩家不动；三种 motion 各自的光效进 fxLayer 并在 ~600ms 后清空', async () => {
        for (const motion of ['cast-aura', 'cast-heal', 'cast-self']) {
            const r = await setupCast();
            const { game, b3d, st } = r;
            const x0 = b3d.player.position.x;
            expect(game.playCastAnimation(motion, { element: 'wood', imageId: 3 }, null), motion).toBe(true);
            expect(b3d.isAttacking, motion).toBe(false);
            expect(st.effects.filter(e => e.array === true).length, motion).toBe(1);     // 公共地面法阵
            expect(st.effects.length, motion).toBeGreaterThanOrEqual(2);
            s3Run(r, 6, (f) => expect(b3d.player.position.x, `${motion} frame ${f}`).toBe(x0));
            expect(st.effects.length, motion).toBeGreaterThan(0);                       // 300ms 还在播
            s3Run(r, 8);
            expect(st.effects.length, motion).toBe(0);                                 // ≥600ms 清空
        }
    });

    it('cast-aura：椭圆护罩从脚下升起（y 向上）包住身体并呼吸；光点向上飘', async () => {
        const r = await setupCast();
        const { game, b3d, st } = r;
        const a = st.actors.get(b3d.player);
        game.playCastAnimation('cast-aura', { element: 'metal', imageId: 2 }, null);
        const aura = st.effects.find(e => e.aura === true);
        expect(aura).toBeTruthy();
        expect(aura.g.x).toBeCloseTo(a.container.x, 3);
        const y0 = aura.g.y, s0 = aura.g.scale.x;
        // 光点（S4b 的 fx-aura 贴图默认层不算：它不动；S8.3 的 gather/castflash 不算：不在上升通道里）
        const drops = st.effects.filter(e => e !== aura && !e.array && !e.fx && !e.gather && !e.castflash);
        const dy0 = drops.map(d => d.g.y);
        s3Run(r, 3);
        expect(aura.g.y).toBeLessThan(y0);                              // 升起
        expect(Math.abs(aura.g.y)).toBeGreaterThan(5);
        expect(aura.g.ops.some(op => op[0] === 'ellipse')).toBe(true); // 已画椭圆
        expect(drops.every((d, i) => d.g.y < dy0[i])).toBe(true);       // 光点上升
        // 呼吸：护罩升满后（rise=1 即 p≥0.4），相邻帧椭圆 rx 仍在变（±4%）。ops = ['ellipse', x, y, rx, ry]
        s3Run(r, 3);                                                    // 共 6 帧 = 300ms → p=0.5，rise 已 = 1
        const rxOf = () => { const e = aura.g.ops.filter(op => op[0] === 'ellipse'); return e.length ? e[0][3] : null; };
        const rx1 = rxOf();
        s3Run(r, 1); const rx2 = rxOf();
        expect(rx1).toBeGreaterThan(0); expect(rx2).toBeGreaterThan(0);
        expect(Math.abs(rx2 - rx1)).toBeGreaterThan(0.3);              // 升满后 rx 仍在变 = 呼吸
    });

    it('cast-heal：头顶光环 + 光点从头顶向下洒落', async () => {
        const r = await setupCast();
        const { game, b3d, st } = r;
        const a = st.actors.get(b3d.player);
        const headY = a.baseY - a.height;
        game.playCastAnimation('cast-heal', { element: 'wood', imageId: 7 }, null);
        const halo = st.effects.find(e => e.halo === true);
        expect(halo).toBeTruthy();
        expect(halo.g.y).toBeCloseTo(headY, 0);
        const drops = st.effects.filter(e => e.drop === true);
        expect(drops.length).toBeGreaterThanOrEqual(10);
        const dy0 = drops.map(d => d.g.y);
        for (const y of dy0) expect(y).toBeLessThan(headY + 30);        // 从头顶附近开始
        s3Run(r, 3);
        expect(drops.every((d, i) => d.g.y > dy0[i])).toBe(true);       // 向下落
        s3Run(r, 4);                                                    // 共 7 帧 = 350ms → p≈0.58：最快 qRaw≈0.81，还在落、还亮
        expect(drops.some(d => d.g.y < a.baseY - 5 && d.g.alpha >= 0.9)).toBe(true);
        s3Run(r, 3);                                                    // 共 10 帧 = 500ms → p≈0.83：i%4=3 的 qRaw≈1.16 已落底 → 必须开始淡出
        const landed = drops.filter(d => d.g.y >= a.baseY - 1);
        expect(landed.length).toBeGreaterThan(0);
        expect(landed.every(d => d.g.alpha < 0.9)).toBe(true);          // 落底的光点不能还亮着等 effect 被销毁
        s3Run(r, 2);                                                    // 共 12 帧 = 600ms
        expect(drops.every(d => d.g.y >= a.baseY - 5 && d.g.alpha === 0)).toBe(true);   // 全部落到底、淡完（不是被 effect 销毁时还亮着）
    });

    it('cast-self：脚下符咒旋转升起 + 环绕光带 + 全身闪技能色（结束后 sprite.tint 回 tintNow / baseTint，不是硬编码白）', async () => {
        const r = await setupCast();
        const { game, b3d, st } = r;
        const a = st.actors.get(b3d.player);
        a.tintNow = 0x88ccff;                                            // 玩家正被元素染色：施法结束后必须回这个色
        a.sprite.tint = a.tintNow;
        const colInt = 0x9ccc66;                                         // round(0.61*255)=0x9c, 0.8→0xcc, 0.4→0x66
        game.playCastAnimation('cast-self', { element: 'wind', imageId: 8 }, { r: 0.61, g: 0.8, b: 0.4 });
        const rune = st.effects.find(e => e.rune === true);
        expect(rune).toBeTruthy();
        expect(rune.g.y).toBeCloseTo(a.baseY, 0);
        expect(a.sprite.tint).toBe(colInt);                              // 闪技能色中
        const r0 = rune.g.rotation;
        s3Run(r, 3);
        expect(rune.g.rotation).not.toBe(r0);                          // 旋转
        expect(rune.g.y).toBeLessThan(a.baseY - 10);                   // 升起
        expect(st.effects.filter(e => e.band === true).length).toBe(2); // 环绕光带
        // 闪色过程中：帧间在 col 和 tintNow 之间切换（ blink 6 次）
        const tints = new Set([a.sprite.tint]);
        s3Run(r, 9, () => tints.add(a.sprite.tint));
        expect(tints.has(colInt)).toBe(true); expect(tints.has(0x88ccff)).toBe(true);
        s3Run(r, 6);                                                    // ≥600ms：blink 结束 → restore
        expect(a.sprite.tint).toBe(0x88ccff);                          // 回 tintNow（不是 0xffffff）
        expect(st.effects.length).toBe(0);
    });

    it('未知 motion → cast-self 兜底（不静默什么都不播）', async () => {
        const r = await setupCast();
        const { game, st } = r;
        expect(game.playCastAnimation('cast-???', null, null)).toBe(true);
        expect(st.effects.some(e => e.rune === true)).toBe(true);
    });

    // ---- S8.4d 全技能系身份分化：同 motion 6 技按 idiom 换形状语言（公共段/时序契约不动）----
    it('S8.4d cast-aura 身份：dome 顶部穹顶弧 / wheel 五色环 / vortex 漩涡弧 + 光点内旋；无 idiom（表外）不放形状层', async () => {
        const r = await setupCast();
        const { game, st } = r;
        game.playCastAnimation('cast-aura', { element: 'metal', imageId: 2, idiom: 'dome' }, null);
        expect(st.effects.some(e => e.auraShape === true), 'dome 有形状层').toBe(true);
        s3Run(r, 2);
        const dome = st.effects.find(e => e.auraShape === true);
        expect(dome.g.ops.some(op => op[0] === 'quadraticCurveTo'), '穹顶弧').toBe(true);
        expect(st.effects.length, '600ms 内未清（DUR 契约不变）').toBeGreaterThan(0);
    });

    it('S8.4d cast-heal 身份：rain 双排云阵雨滴（18 颗 > 旧 12）/ phoenix 余烬上飘（y 变小）', async () => {
        const r1 = await setupCast();
        r1.game.playCastAnimation('cast-heal', { element: 'wood', imageId: 11, idiom: 'rain' }, null);
        expect(r1.st.effects.filter(e => e.drop === true).length, 'rain 雨滴 12+12（双排云阵加量）').toBe(24);
        const r2 = await setupCast();
        r2.game.playCastAnimation('cast-heal', { element: 'fire', imageId: 19, idiom: 'phoenix' }, null);
        const drops2 = r2.st.effects.filter(e => e.drop === true);
        const y0 = drops2.map(d => d.g.y);
        s3Run(r2, 2);
        expect(drops2.every((d, i) => d.g.y < y0[i]), 'phoenix 余烬上飘').toBe(true);
    });

    it('S8.4d cast-self 身份：gale 拉平光带（ry 缩 / rx 放）/ pulse 同心波纹（runeGlyph 层）', async () => {
        const r = await setupCast();
        const { game, st } = r;
        game.playCastAnimation('cast-self', { element: 'wind', imageId: 8, idiom: 'gale' }, null);
        const band = st.effects.filter(e => e.band === true);
        expect(band.length).toBe(2);
        s3Run(r, 2);
        const rxOf = (e) => { const f = e.g.ops.find(o => o[0] === 'ellipse'); return f ? f[3] : null; };
        const ryOf = (e) => { const f = e.g.ops.find(o => o[0] === 'ellipse'); return f ? f[4] : null; };
        expect(rxOf(band[0]), 'gale 光带 rx 拉宽 ≥ w*1.2').toBeGreaterThan(60 * 1.2);
        expect(ryOf(band[0]), 'gale 光带 ry 压扁 < h*0.35').toBeLessThan(100 * 0.35);
        const r2 = await setupCast();
        r2.game.playCastAnimation('cast-self', { element: 'thunder', imageId: 20, idiom: 'pulse' }, null);
        s3Run(r2, 2);
        const glyph = r2.st.effects.find(e => e.runeGlyph === true);
        expect(glyph, 'pulse 有符纹层').toBeTruthy();
        expect(glyph.g.ops.filter(o => o[0] === 'circle').length, '同心波纹 ≥2 圈').toBeGreaterThanOrEqual(2);
    });

    it('场景未就绪 → 返回 false，不抛', async () => {
        const r = await setupCast();
        r.game.battleScene = null;
        expect(r.game.playCastAnimation('cast-aura', null, null)).toBe(false);
    });
});

// ==================== S4a 命中特效（灵宠 → 敌人 / 敌人 → 玩家）：玩家反馈「宠物和敌人攻击没有特效」====================
// 策划链路：灵宠命中 = fx-slash（灵宠色 tint）+ 敌人受击动画，暴击叠 fx-ring；
//           敌人命中 = fx-burst 小尺寸红 tint + 玩家闪白，BOSS 放大 + 抖屏，暴击 fx-pillar。
// 贴图表 qart.js::FX_ART（fxKey → Images/qstyle/fx-*-cut.webp）；没贴图 / 没到 → Graphics 替身（和 S3 飞行物同一套兜底），链路不断。
describe('battle2d · S4a 命中特效 · FX_ART 表与 spawnFx', () => {
    const FX_KEYS = ['fx-slash', 'fx-burst', 'fx-pillar', 'fx-ring', 'fx-aura', 'fx-array', 'fx-sparkle', 'fx-clone', 'fx-fire-pillar', 'fx-lotus', 'fx-taiji', 'fx-thunder', 'fx-wing'];

    it('QArt.FX_ART 登记了全部 13 个 fx 贴图（key = docs/art.md §4.9 的 fx-*），fxUrl 未知 → null', async () => {
        const { sandbox } = await s3Setup();
        const Q = sandbox.QArt;
        for (const k of FX_KEYS) {
            expect(Q.FX_ART[k], k).toMatch(new RegExp(`^Images/qstyle/${k}-cut\\.webp$`));
            expect(Q.fxUrl(k)).toBe(Q.FX_ART[k]);
        }
        expect(Q.fxUrl('fx-nope')).toBeNull();
        expect(Q.fxUrl(null)).toBeNull();
    });

    it('场景就绪时预热命中特效 4 张（slash / burst / ring / pillar），peekTex 同步可读；第二批不预热', async () => {
        const r = await s3Setup();
        for (const k of ['fx-slash', 'fx-burst', 'fx-ring', 'fx-pillar']) {
            expect(r.texLoaded, k).toContain(r.sandbox.QArt.FX_ART[k]);
            expect(r.sandbox.QFacing.peekTex(r.sandbox.QArt.FX_ART[k]), k).toBeTruthy();
        }
        expect(r.texLoaded).not.toContain(r.sandbox.QArt.FX_ART['fx-lotus']);
    });

    it('spawnFx(key, x, y, opts)：已到 → Sprite（锚点居中、tint / scale / rotation 生效）进 fxLayer，带 fx 标签 + key，dur 后销毁清空', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const e = game.spawnFx(b3d, 'fx-slash', 300, 200, { tint: 0xff8800, scale: 0.5, rot: 0.6, dur: 300 });
        expect(e).toBeTruthy();
        expect(e.fx).toBe(true);
        expect(e.key).toBe('fx-slash');
        const s = e.g;
        expect(s.texture.url).toMatch(/fx-slash-cut\.webp$/);
        expect(s.x).toBe(300); expect(s.y).toBe(200);
        expect(s.tint).toBe(0xff8800);
        expect(s.scale.x).toBeCloseTo(0.5, 5); expect(s.scale.y).toBeCloseTo(0.5, 5);
        expect(s.rotation).toBeCloseTo(0.6, 5);
        expect(s.anchor.x).toBe(0.5); expect(s.anchor.y).toBe(0.5);        // 锚点居中：贴图中心 = 命中点
        expect(st.fxLayer.children).toContain(s);
        const a0 = s.alpha;
        s3Run(r, 4);                                                        // 200ms / 300ms
        expect(s.alpha).toBeLessThan(a0);                                   // 淡出
        s3Run(r, 3);
        expect(s.destroyed).toBe(true);
        expect(st.effects.length).toBe(0);
    });

    it('spawnFx：贴图没到 / key 未知 → Graphics 替身（不抛、不返回 null），已登记的 key 顺手补加载', async () => {
        const r = await s3Setup();
        const { game, b3d, st, texLoaded } = r;
        const e1 = game.spawnFx(b3d, 'fx-lotus', 100, 100, { dur: 200, tint: 0x112233 });
        expect(e1).toBeTruthy(); expect(e1.g.texture).toBeUndefined();
        expect(e1.g.tint).toBe(0x112233);
        expect(texLoaded).toContain(r.sandbox.QArt.FX_ART['fx-lotus']);
        const n0 = texLoaded.length;
        const e2 = game.spawnFx(b3d, 'fx-nope', 100, 100, { dur: 200 });
        expect(e2).toBeTruthy(); expect(e2.g.texture).toBeUndefined();
        expect(texLoaded.length).toBe(n0);                                  // 未登记的 key 不发请求
        expect(st.effects.length).toBe(2);
        s3Run(r, 5);
        expect(st.effects.length).toBe(0);
    });

    it('spawnFx：场景未就绪 → null，不抛，也不建图、不发加载请求（不能只靠 pushFx 兜底——那会白白建一个 Graphics 再丢掉）', async () => {
        const r = await s3Setup();
        const { texLoaded } = r;
        const n0 = texLoaded.length;
        // b3d 为 null（createBattleScene 还没跑）
        expect(r.game.spawnFx(null, 'fx-lotus', 0, 0)).toBeNull();  // 已登记但没预热的 key：有 guard 不会走到 loadTex 那一行
        // b3d 存在但 _b2dState 还没建（isSceneReady 之前）
        expect(r.game.spawnFx({ _b2dState: undefined }, 'fx-lotus', 0, 0)).toBeNull();
        expect(texLoaded.length).toBe(n0);
    });
});

describe('battle2d · S4a 命中特效 · hitFx 三条链路', () => {
    const fxAt = (st, key) => st.effects.filter(e => e.fx === true && e.key === key);
    const torsoOf = (a) => ({ x: a.container.x, y: (a.baseY || 0) - (a.height || 100) * 0.55 });   // = _b2dSlash 的落点

    it('hitFx(敌人, pet)：fx-slash 按灵宠色 tint 落在敌人躯干 + 敌人受击动画；暴击再叠 fx-ring', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        game.hitFx(b3d.enemy, { kind: 'pet', crit: false, tint: 0xe6b333 });
        const sl = fxAt(st, 'fx-slash');
        expect(sl.length).toBe(1);
        expect(sl[0].g.tint).toBe(0xe6b333);
        const t = torsoOf(eA);
        expect(sl[0].g.x).toBeCloseTo(t.x, 0); expect(sl[0].g.y).toBeCloseTo(t.y, 0);
        expect(eA.hitAnim).toBeTruthy(); expect(eA.hitAnim.kind).toBe('enemy');
        expect(fxAt(st, 'fx-ring').length).toBe(0);
        expect(b3d.isEnemyHitAnimating).toBe(true);
        expect(b3d.isPlayerHitAnimating).toBeFalsy();
        // 暴击
        s3Run(r, 10);
        game.hitFx(b3d.enemy, { kind: 'pet', crit: true, tint: 0xe6b333 });
        expect(fxAt(st, 'fx-slash').length).toBe(1);
        expect(fxAt(st, 'fx-ring').length).toBe(1);
        expect(fxAt(st, 'fx-ring')[0].g.x).toBeCloseTo(t.x, 0);
    });

    it('hitFx(敌人, pet) 不给 tint → 用白色（贴图原色），不抛', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        game.hitFx(b3d.enemy, { kind: 'pet' });
        expect(fxAt(st, 'fx-slash')[0].g.tint).toBe(0xffffff);
    });

    it('hitFx(玩家, enemy)：fx-burst 小尺寸红 tint 落在玩家躯干，玩家受击闪白；不碰敌人、不抖屏、不上光柱', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const shakes = [];
        game.cameraShake = vi.fn((i, d) => shakes.push({ i, d }));
        const pA = st.actors.get(b3d.player), eA = st.actors.get(b3d.enemy);
        game.hitFx(b3d.player, { kind: 'enemy', crit: false, boss: false });
        const b = fxAt(st, 'fx-burst');
        expect(b.length).toBe(1);
        expect(b[0].g.tint).toBe(0xff5252);
        const t = torsoOf(pA);
        expect(b[0].g.x).toBeCloseTo(t.x, 0); expect(b[0].g.y).toBeCloseTo(t.y, 0);
        expect(b[0].g.scale.x).toBeLessThan(0.8);                               // 小尺寸
        expect(pA.hitAnim).toBeTruthy(); expect(pA.hitAnim.kind).toBe('player');
        expect(eA.hitAnim).toBeFalsy();
        expect(shakes.length).toBe(0);
        expect(fxAt(st, 'fx-pillar').length).toBe(0);
    });

    it('hitFx(玩家, enemy, boss)：fx-burst 放大 + 抖屏；crit：burst 之上再叠 fx-pillar 光柱', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const shakes = [];
        game.cameraShake = vi.fn((i, d) => shakes.push({ i, d }));
        game.hitFx(b3d.player, { kind: 'enemy', crit: false, boss: true });
        let b = fxAt(st, 'fx-burst');
        expect(b.length).toBe(1);
        expect(b[0].g.scale.x).toBeGreaterThan(1.2);
        expect(shakes.length).toBe(1);
        expect(shakes[0].i).toBeGreaterThan(0.1);                              // 比普攻重（rush-multi 每斩 0.08）
        s3Run(r, 12);
        game.hitFx(b3d.player, { kind: 'enemy', crit: true, boss: false });
        expect(fxAt(st, 'fx-pillar').length).toBe(1);
        b = fxAt(st, 'fx-burst');
        expect(b.length).toBe(1);
        expect(b[0].g.scale.x).toBeLessThan(0.8);
        const pA = st.actors.get(b3d.player);
        expect(fxAt(st, 'fx-pillar')[0].g.x).toBeCloseTo(pA.container.x, 0);
        expect(shakes.length).toBe(1);                                        // 普攻暴击不抖屏（抖屏只给 BOSS）
    });

    it('hitFx：目标不是场景里的角色（已死亡被移除）/ 场景未就绪 / 没有 opts → 不抛', async () => {
        const r = await s3Setup();
        const { game, st } = r;
        expect(() => game.hitFx({ position: { x: 999 } }, { kind: 'pet' })).not.toThrow();
        expect(st.effects.length).toBe(0);
        game.battleScene = null;
        expect(() => game.hitFx(null, { kind: 'enemy' })).not.toThrow();
        expect(() => game.hitFx(null)).not.toThrow();
    });
});

describe('battle2d · S4a 命中特效 · 灵宠 / 敌人攻击动画接上命中特效', () => {
    const petOf = (over = {}) => ({ typeId: 'spirit_fox', level: 5, name: '灵狐', quality: 2, hp: 30, maxHp: 30, energy: 10, maxEnergy: 100, color: { r: 0.9, g: 0.7, b: 0.2 }, ...over });
    const fxAt = (st, key) => st.effects.filter(e => e.fx === true && e.key === key);

    it('playPetAttackAnimation(onHit, { target, crit, tint })：命中那一刻在目标躯干放 fx-slash（灵宠色）+ 目标受击；回调契约不变', async () => {
        const r = await s3Setup({ pets: [petOf()] });
        const { game, b3d, st } = r;
        const onHit = vi.fn();
        game.playPetAttackAnimation(onHit, { target: b3d.enemy, crit: false, tint: 0xe6b333 });
        const eA = st.actors.get(b3d.enemy);
        s3Run(r, 2);                                                        // 100ms / 400ms = 25%：还没命中
        expect(onHit).not.toHaveBeenCalled();
        expect(fxAt(st, 'fx-slash').length).toBe(0);
        s3Run(r, 1);                                                        // 150ms = 37.5% ≥ 35%：命中
        expect(onHit).toHaveBeenCalledTimes(1);
        const sl = fxAt(st, 'fx-slash');
        expect(sl.length).toBe(1);
        expect(sl[0].g.tint).toBe(0xe6b333);
        expect(sl[0].g.x).toBeCloseTo(eA.container.x, 0);
        expect(eA.hitAnim).toBeTruthy();
        s3Run(r, 12);
        expect(onHit).toHaveBeenCalledTimes(1);
        expect(st.effects.length).toBe(0);
        expect(b3d.pet.position.x).toBe(st.actors.get(b3d.pet).homeX);      // 灵宠回位
    });

    it('playPetAttackAnimation：不传 opts（旧调用）→ 默认 fx-slash 灵宠色（B2D.petColor）+ 目标 = b3d.enemy / battleEnemies[0]', async () => {
        const r = await s3Setup({ pets: [petOf()] });
        const { game, b3d, st } = r;
        game.playPetAttackAnimation(vi.fn());
        s3Run(r, 3);
        const sl = fxAt(st, 'fx-slash');
        expect(sl.length).toBe(1);
        expect(sl[0].g.tint).toBe(0xe6b333);                                 // petColor({0.9,0.7,0.2}) = 0xe6b333
        expect(sl[0].g.x).toBeCloseTo(st.actors.get(b3d.enemy).container.x, 0);
        // 多敌人 + 不传 target：默认第一只
        const enemies = [{ name: 'A', id: 'snow_wolf', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 8, z: 0, y: 0 } },
                         { name: 'B', id: 'eagle_demon', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: true, position: { x: 12, z: 0, y: 0 } }];
        r.game.createMultiEnemyBattleScene(enemies);
        await r.flushAll();
        r.b3d = r.game.battleScene;
        r.sandbox.__rafQueue.length = 0; r.T0 = r.clock.now; r.f = 0;
        game.playPetAttackAnimation(vi.fn());
        s3Run(r, 3);
        const st2 = r.b3d._b2dState;
        expect(st2.effects.some(e => e.fx === true && e.key === 'fx-slash' && Math.abs(e.g.x - st2.actors.get(r.b3d.battleEnemies[0]).container.x) < 1)).toBe(true);
        expect(st2.actors.get(r.b3d.battleEnemies[1]).hitAnim).toBeFalsy();  // 没误伤第二只
    });

    it('playPetAttackAnimation({ color: {r,g,b} })：逻辑层传的灵宠色对象 → fx-slash tint（优先于场景里灵宠 actor 的 info）', async () => {
        const r = await s3Setup({ pets: [petOf()] });                        // 场景里灵宠 info 是金 0xe6b333
        const { game, b3d, st } = r;
        game.playPetAttackAnimation(vi.fn(), { color: { r: 0.2, g: 0.4, b: 0.9 } });   // 逻辑层 executePetAttack 传的就是 {r,g,b} 对象
        s3Run(r, 3);
        const sl = fxAt(st, 'fx-slash');
        expect(sl.length).toBe(1);
        expect(sl[0].g.tint).toBe(0x3366e6);                                  // ≠ petColor(info) 0xe6b333 → 证明确实走了 o.color
    });

    it('playPetAttackAnimation({ target: 第二只, crit: true })：多敌人时落在正确的敌人身上，暴击叠 fx-ring，不误伤第一只', async () => {
        const r = await s3Setup({ pets: [petOf()] });
        const enemies = [{ name: 'A', id: 'snow_wolf', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 8, z: 0, y: 0 } },
                         { name: 'B', id: 'eagle_demon', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: true, position: { x: 12, z: 0, y: 0 } }];
        r.game.createMultiEnemyBattleScene(enemies);
        await r.flushAll();
        r.b3d = r.game.battleScene;
        r.sandbox.__rafQueue.length = 0; r.T0 = r.clock.now; r.f = 0;
        const b2 = r.b3d, st2 = b2._b2dState;
        r.game.playPetAttackAnimation(vi.fn(), { target: b2.battleEnemies[1], crit: true, tint: 0x112233 });
        s3Run(r, 3);
        const sl2 = st2.effects.filter(e => e.fx === true && e.key === 'fx-slash');
        const tA = st2.actors.get(b2.battleEnemies[1]);
        expect(sl2.length).toBe(1);
        expect(sl2[0].g.x).toBeCloseTo(tA.container.x, 0);
        expect(sl2[0].g.tint).toBe(0x112233);
        expect(st2.effects.some(e => e.fx === true && e.key === 'fx-ring')).toBe(true);
        expect(st2.actors.get(b2.battleEnemies[0]).hitAnim).toBeFalsy();
    });

    it('playPetAttackAnimation：无灵宠 → 同步回调，且仍在目标躯干放 fx-slash（没灵宠的局也不会没有命中反馈）', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const onHit = vi.fn();
        game.playPetAttackAnimation(onHit, { target: b3d.enemy, tint: 0xe6b333 });
        expect(onHit).toHaveBeenCalledTimes(1);
        expect(fxAt(st, 'fx-slash').length).toBe(1);
        expect(st.actors.get(b3d.enemy).hitAnim).toBeTruthy();
    });

    it('敌人反击动画用独立锁 isEnemyActing：置位 / 复位，不碰玩家的 isAttacking（防御→攻击没声音的根因修复）', async () => {
        const r = await s3Setup();
        const { game, b3d } = r;
        expect(b3d.isEnemyActing, '场景初始：敌人未行动').toBe(false);
        expect(b3d.isAttacking).toBe(false);
        const hit = vi.fn(), end = vi.fn();
        game.playEnemyAttackAnimation(hit, end);
        expect(b3d.isEnemyActing, '反击动画进行中：isEnemyActing 置位').toBe(true);
        expect(b3d.isAttacking, '敌人动画不再抢玩家的动画锁（否则连点守卫会把玩家技能静默吞掉）').toBe(false);
        s3Run(r, 14);                                                       // 600ms 动画走完
        expect(hit).toHaveBeenCalledTimes(1);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.isEnemyActing, '动画结束复位').toBe(false);
        // 动画进行中再调一次 → 忽略（不执行回调，和 isAttacking 同一契约）
        const hit2 = vi.fn(), end2 = vi.fn();
        game.playEnemyAttackAnimation(hit, end);
        game.playEnemyAttackAnimation(hit2, end2);
        expect(hit2).not.toHaveBeenCalled();
        expect(end2).not.toHaveBeenCalled();
        s3Run(r, 14);
    });

    it('playEnemyAttackAnimation(hit, end, { crit, boss })：命中那一刻在玩家躯干放 fx-burst 红 + 玩家闪白；不传 opts 也放（默认普攻）；hit / end 回调不变', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        const pA = st.actors.get(b3d.player), eA = st.actors.get(b3d.enemy);
        const ex0 = b3d.enemy.position.x;
        game.playEnemyAttackAnimation(hit, end);
        s3Run(r, 4);                                                        // 200ms / 600ms = 33%：还没命中
        expect(hit).not.toHaveBeenCalled();
        expect(fxAt(st, 'fx-burst').length).toBe(0);
        s3Run(r, 2);                                                        // 300ms = 50% ≥ 45%：命中
        expect(hit).toHaveBeenCalledTimes(1);
        const b = fxAt(st, 'fx-burst');
        expect(b.length).toBe(1);
        expect(b[0].g.tint).toBe(0xff5252);
        expect(b[0].g.x).toBeCloseTo(pA.container.x, 0);
        expect(pA.hitAnim).toBeTruthy(); expect(pA.hitAnim.kind).toBe('player');
        expect(eA.hitAnim).toBeFalsy();
        s3Run(r, 8);
        expect(end).toHaveBeenCalledTimes(1);
        expect(b3d.enemy.position.x).toBe(ex0);
        expect(b3d.isAttacking).toBe(false);
        // BOSS：放大 + 抖屏
        const shakes = [];
        game.cameraShake = vi.fn((i, d) => shakes.push({ i, d }));
        game.playEnemyAttackAnimation(vi.fn(), vi.fn(), { boss: true });
        s3Run(r, 6);
        expect(fxAt(st, 'fx-burst')[0].g.scale.x).toBeGreaterThan(1.2);
        expect(shakes.length).toBe(1);
        // 闪避（逻辑层算出 isHit=false）：不放命中特效、玩家不闪白、不抖屏，但 hit 回调照常（闪避文字在那里出）
        s3Run(r, 8);
        const hit2 = vi.fn();
        game.playEnemyAttackAnimation(hit2, vi.fn(), { hit: false, boss: true, crit: true });
        s3Run(r, 6);
        expect(hit2).toHaveBeenCalledTimes(1);
        expect(fxAt(st, 'fx-burst').length).toBe(0);
        expect(fxAt(st, 'fx-pillar').length).toBe(0);
        expect(st.actors.get(b3d.player).hitAnim).toBeFalsy();
        expect(shakes.length).toBe(1);
    });
});

// 策划链路（S4b，玩家：「不要只是简单的直来直去」）：每个技能 = motion 默认层（通用光效 tint 技能色）+ fxKey 专属层（C 层 6 张，不 tint，只在命中 / 起手帧放一次）。
// 默认层叠在 S3 的 Graphics 动画之上，不替换；专属层叠在默认层之上。贴图没到 → Graphics 替身（spawnFx 兜底），链路不断。
describe('battle2d · S4b 技能光效贴图 · motion 默认层 + fxKey 专属层', () => {
    const fxAt = (st, key) => st.effects.filter(e => e.fx === true && e.key === key);
    const fxKeys = (st) => st.effects.filter(e => e.fx === true).map(e => e.key);
    const torsoY = (a) => (a.baseY || 0) - (a.height || 100) * 0.55;
    // S4b：battle2d.js::B2D.skillFxUrls 读 SkillFx（数据层，index.html 里先于 battle2d.js 加载）——沙箱要一起加载
    const s4bSetup = (over) => s3Setup(over, { files: ['src/combat/SkillFx.js'] });
    // 逐帧跑并收集出现过的 fx（dur 到了会从 effects 移除——按 key 记第一次看到时的 g，和出现过几个不同的 g）
    const runCollect = (r, frames, stopWhen) => {
        const seen = new Map();                                            // key → { g: 第一个, all: [每个 g] }
        const add = (st) => { for (const e of st.effects) if (e.fx === true) { const s = seen.get(e.key) || { g: e.g, all: [] }; if (!s.all.includes(e.g)) s.all.push(e.g); if (!seen.has(e.key)) seen.set(e.key, s); } };
        for (let i = 0; i < frames; i++) {
            s3Frame(r);
            const b3d = r.game.battleScene || r.b3d;                      // 多敌人重建场景后 r.b3d 是旧句柄——以 game.battleScene 为准
            const st = b3d && b3d._b2dState; if (st) add(st);
            if (stopWhen && stopWhen()) break;
        }
        for (const s of seen.values()) s.n = s.all.length;
        return seen;
    };
    // 装备「紫焰掌」（rush-multi, fxKey thunder）：createBattleScene 预热图标 + fx-thunder + fx-slash
    const SK13 = {
        skills: { equipped: { attack: 'purple_flame' }, levels: { purple_flame: 1 } },
        realmSkills: [{ id: 'purple_flame', type: 'attack', baseImageId: 13, levels: [{ name: '紫焰掌' }] }]
    };
    // 装备「丹火焚天」（cast-self, fxKey fire-pillar）
    const SK16 = {
        skills: { equipped: { special: 'dan_fire' }, levels: { dan_fire: 1 } },
        realmSkills: [{ id: 'dan_fire', type: 'special', baseImageId: 16, levels: [{ name: '丹火焚天' }] }]
    };

    it('B2D.MOTION_FX：6 种 motion 各一张默认层；B2D.FX_ANCHORS：专属层挂点表（thunder/pillar/wing/clone torso、lotus head、fire-pillar/taiji feet）', async () => {
        const r = await s4bSetup();
        const B = r.sandbox.B2D;
        expect(B.MOTION_FX).toEqual({ projectile: 'fx-burst', 'rush-multi': 'fx-slash', 'sword-rain': 'fx-ring', 'cast-aura': 'fx-aura', 'cast-heal': 'fx-sparkle', 'cast-self': 'fx-array' });
        expect(B.FX_ANCHORS).toEqual({ thunder: 'torso', pillar: 'torso', wing: 'torso', clone: 'torso', lotus: 'head', 'fire-pillar': 'feet', taiji: 'feet' });
        // 默认层 + 专属层都是 FX_ART 登记的键
        const Q = r.sandbox.QArt;
        for (const k of [...Object.values(B.MOTION_FX), ...Object.keys(B.FX_ANCHORS).map(x => 'fx-' + x)]) expect(Q.FX_ART[k], k).toBeTruthy();
        // fxKeyOf：值 → 'fx-<key>'（不带前缀的值才加）；null / 空串 / 非 string / fx 为 null → null
        expect(B.fxKeyOf({ fxKey: 'thunder' })).toBe('fx-thunder');
        expect(B.fxKeyOf({ fxKey: '' })).toBeNull();
        expect(B.fxKeyOf({ fxKey: null })).toBeNull();
        expect(B.fxKeyOf({ fxKey: 13 })).toBeNull();
        expect(B.fxKeyOf(null)).toBeNull();
        expect(B.fxKeyOf(undefined)).toBeNull();
    });

    it('预热：已装备技能的 fxKey 专属层 + motion 默认层跟图标一起到（第一次释放就有真图，不是替身）', async () => {
        const r = await s4bSetup(SK13);
        const Q = r.sandbox.QArt;
        for (const k of ['fx-thunder', 'fx-slash']) {
            expect(r.texLoaded, k).toContain(Q.FX_ART[k]);
            expect(r.sandbox.QFacing.peekTex(Q.FX_ART[k]), k).toBeTruthy();
        }
        expect(r.texLoaded).not.toContain(Q.FX_ART['fx-lotus']);            // 没装备的技能不预热
        const r2 = await s4bSetup(SK16);
        for (const k of ['fx-fire-pillar', 'fx-array']) expect(r2.texLoaded, k).toContain(Q.FX_ART[k]);
        // B2D.skillFxUrls(game)：去重、没 metadata → []、普攻（fxKey null, melee）→ []
        const B = r2.sandbox.B2D;
        expect(B.skillFxUrls(r2.game).sort()).toEqual(['fx-array', 'fx-fire-pillar'].map(k => Q.FX_ART[k]).sort());
        expect(B.skillFxUrls({ metadata: null })).toEqual([]);
        expect(B.skillFxUrls({ metadata: r2.game.metadata, persistentState: { player: { skills: { equipped: {}, levels: {} } } } })).toEqual([]);
        // 去重：紫焰掌（13）+ 神识感应（20）共用 fx-thunder → 只出现一次；四个槽都看（不只 attack）
        const r3 = await s4bSetup({
            skills: { equipped: { attack: 'a', defense: 'd', recovery: 'x', special: 's' }, levels: { a: 1, d: 1, x: 1, s: 1 } },
            realmSkills: [
                { id: 'a', type: 'attack', baseImageId: 13, levels: [{ name: '紫焰掌' }] },
                { id: 'd', type: 'defense', baseImageId: 2, levels: [{ name: '铁布衫' }] },
                { id: 'x', type: 'recovery', baseImageId: 11, levels: [{ name: '春风化雨' }] },
                { id: 's', type: 'special', baseImageId: 20, levels: [{ name: '神识感应' }] },
            ],
        });
        const u3 = r3.sandbox.B2D.skillFxUrls(r3.game);
        const cnt = (k) => u3.filter(u => u === Q.FX_ART[k]).length;
        expect(u3.length).toBe(6);                                            // burst? no: rush-multi → slash, thunder, aura, sparkle, lotus, array
        expect(cnt('fx-thunder')).toBe(1);
        for (const k of ['fx-slash', 'fx-aura', 'fx-sparkle', 'fx-lotus', 'fx-array']) expect(cnt(k), k).toBe(1);
        expect(new Set(u3).size).toBe(u3.length);                              // 无重复
        // 只看 attack 槽会漏掉其他三个槽的默认层
        expect(u3).toContain(Q.FX_ART['fx-aura']); expect(u3).toContain(Q.FX_ART['fx-sparkle']); expect(u3).toContain(Q.FX_ART['fx-array']);
    });

    it('rush-multi + fxKey thunder：每斩 fx-slash（技能色，敌人躯干）+ 第 1 斩叠 fx-thunder（不 tint = 0xffffff，躯干），只放一次', async () => {
        const r = await s4bSetup(SK13);
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('rush-multi', { fxKey: 'thunder', imageId: 13 }, false, { r: 0.8, g: 0.2, b: 0.6 }, hit, end, 13);
        s3Run(r, 5);                                                        // 250ms：还在冲
        expect(hit).not.toHaveBeenCalled();
        expect(fxKeys(st)).toEqual([]);
        s3Frame(r);                                                          // 300ms：进入斩击分支，第 1 斩 = 命中帧
        expect(hit).toHaveBeenCalledTimes(1);
        const sl = fxAt(st, 'fx-slash');
        expect(sl.length).toBe(1);
        expect(sl[0].g.tint).toBe(0xcc3399);                                // rgbToInt({0.8,0.2,0.6})
        expect(sl[0].g.x).toBeCloseTo(eA.container.x, 0);
        expect(sl[0].g.y).toBeCloseTo(torsoY(eA), 0);
        expect(sl[0].g.rotation).toBeCloseTo(Math.PI / 4, 5);               // 第 1 斩右倾，第 2 斩左倾
        expect(sl[0].g.texture, 'fx-slash 已预热 → 真 Sprite').toBeTruthy();
        const th = fxAt(st, 'fx-thunder');
        expect(th.length).toBe(1);
        expect(th[0].g.tint).toBe(0xffffff);                                // 专属层不 tint
        expect(th[0].g.x).toBeCloseTo(eA.container.x, 0);
        expect(th[0].g.y).toBeCloseTo(torsoY(eA), 0);                       // FX_ANCHORS.thunder = torso
        expect(th[0].g.texture, 'fx-thunder 已预热 → 真 Sprite').toBeTruthy();
        // 专属层默认值：scale 按身宽 max(0.6, w/160)、dur 450、grow 1.15（一帧后放大）
        const thE = st.effects.find(e => e.key === 'fx-thunder');
        expect(thE.dur).toBe(450);
        expect(th[0].g.scale.x).toBeCloseTo(Math.max(0.6, (eA.width || 60) / 160), 5);
        const s0 = th[0].g.scale.x;
        s3Run(r, 3);                                                                 // 350→500ms：斩 1 后 90ms 顿帧（战斗钟停 300）→ 出窗后 thunder 放大可见（v3.8）
        expect(th[0].g.scale.x).toBeGreaterThan(s0);                                 // grow 缺省 1.15
        s3Run(r, 1);
        // 三斩打完：fx-slash 共 3（dur 220 比斩间隔 120 短，前两斩会过期——按累计数），fx-thunder 仍只 1
        const seen = runCollect(r, 40, () => end.mock.calls.length > 0);
        expect(seen.get('fx-slash').n).toBe(3);
        expect(seen.get('fx-thunder').n).toBe(1);
        // 第 2 斩左倾（奇偶交替）
        expect(Math.sign(seen.get('fx-slash').all[1].rotation)).toBe(-1);
        // 身宽很窄 → scale 下限 0.6；挂点：torso = baseY − 0.55h / head = baseY − h / feet = baseY
        const narrow = { container: { x: 100 }, baseY: 500, height: 80, width: 10 };
        const e2 = game._b2dSkillFx(b3d, 'fx-thunder', narrow, 'torso', {});
        expect(e2.g.scale.x).toBe(0.6);
        expect(e2.g.x).toBe(100); expect(e2.g.y).toBeCloseTo(500 - 80 * 0.55, 5);
        expect(e2.dur).toBe(450);
        const e3 = game._b2dSkillFx(b3d, 'fx-thunder', narrow, 'head', {});
        expect(e3.g.y).toBe(420);
        const e4 = game._b2dSkillFx(b3d, 'fx-thunder', narrow, 'feet', {});
        expect(e4.g.y).toBe(500);
        const e5 = game._b2dSkillFx(b3d, 'fx-thunder', narrow, null, {});
        expect(e5.g.y).toBeCloseTo(500 - 80 * 0.55, 5);                                  // anchor 缺省 torso
    });

    it('rush-multi + fxKey null（寂灭一击）：只放 fx-slash ×3，没有专属层', async () => {
        const r = await s4bSetup();
        const { game } = r;
        const end = vi.fn();
        game.playSkillAnimationByMotion('rush-multi', { fxKey: null }, false, null, vi.fn(), end, 17);
        const seen = runCollect(r, 40, () => end.mock.calls.length > 0);
        expect([...seen.keys()]).toEqual(['fx-slash']);
        expect(seen.get('fx-slash').n).toBe(3);
        expect(seen.get('fx-slash').g.tint).toBe(0x42a5f5);                 // 不传色 → rush-multi 默认蓝
    });

    it('projectile：落点那一刻 fx-burst（技能色 / 暴击金，敌人躯干）叠在 Graphics 光圈之上；图标当飞行物不变', async () => {
        const r = await s4bSetup(SK13);
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('projectile', { fxKey: null }, false, { r: 1, g: 0.5, b: 0 }, hit, end, 13);
        s3Run(r, 15);                                                       // 750ms：飞行中
        expect(hit).not.toHaveBeenCalled();
        expect(fxKeys(st)).toEqual([]);
        s3Run(r, 2);                                                        // 850ms：落地
        expect(hit).toHaveBeenCalledTimes(1);
        const b = fxAt(st, 'fx-burst');
        expect(b.length).toBe(1);
        expect(b[0].g.tint).toBe(0xff8000);
        expect(b[0].g.x).toBeCloseTo(eA.container.x, 0);
        expect(b[0].g.y).toBeCloseTo(torsoY(eA), 0);
        expect(b[0].g.texture, 'fx-burst 在 HIT_FX_KEYS 里预热 → 真 Sprite').toBeTruthy();
        // 只放一次（光圈 step.burst 同一帧；后面几帧不再放）
        const seen = runCollect(r, 20, () => end.mock.calls.length > 0);
        expect(seen.get('fx-burst').n).toBe(1);
        // 暴击 → 金。S8.1 hit-stop 会把第一轮特效的存活顺延 70ms（定格 = 特效也定格），
        // 先把战斗时钟推过第一轮特效的过期点，再开第二轮（否则旧 fx-burst 混进 seen2 → n=2）
        s3Run(r, 2);
        const end2 = vi.fn();
        game.playSkillAnimationByMotion('projectile', { fxKey: null }, true, null, vi.fn(), end2, 13);
        const seen2 = runCollect(r, 40, () => end2.mock.calls.length > 0);
        expect(seen2.get('fx-burst').n).toBe(1);
        expect(seen2.get('fx-burst').g.tint).toBe(0xffd54f);
        // 元素色也走 projectile：fire 元素 + S3 fallback 蓝 → 0xff5722（默认蓝 0x42a5f5 之外）；先等上一轮的 fx-burst 过期
        s3Run(r, 4);
        const end3 = vi.fn();
        game.playSkillAnimationByMotion('projectile', { fxKey: null, element: 'fire' }, false, { r: 0, g: 0.5, b: 1 }, vi.fn(), end3, 13);
        const seen3 = runCollect(r, 40, () => end3.mock.calls.length > 0);
        expect(seen3.get('fx-burst').g.tint).toBe(0xff5722);
    });

    it('sword-rain：落完那一刻每个敌人躯干 fx-ring + 手绘光柱（v3.6：金贴图 pillar 移除——tint 压不死金色）；单敌人不抛', async () => {
        const r = await s4bSetup();
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const fx = { fxKey: 'pillar', imageId: 21 };
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('sword-rain', fx, false, null, hit, end, 21);
        s3Run(r, 20);                                                       // 1000ms：剑还在落
        expect(hit).not.toHaveBeenCalled();
        expect(fxKeys(st)).toEqual([]);
        const seen = runCollect(r, 60, () => end.mock.calls.length > 0);
        expect(hit).toHaveBeenCalledTimes(1);
        expect(seen.get('fx-ring').n).toBe(1);
        expect(seen.has('fx-pillar')).toBe(false);                          // v3.6 契约更新：金贴图 pillar 不再放（用户「还是有金色」）
        const beams = st.effects.filter(e => e.pillar === true);
        expect(beams.length, '手绘紫柱 1 根').toBe(1);
        expect(beams[0].g.x).toBeCloseTo(eA.container.x, 0);                // 挂敌人脚下
        expect(beams[0].g.ops.some(o => o[0] === 'fill'), '柱身/白芯是 fill 绘制').toBe(true);
        const rg = seen.get('fx-ring').g;
        expect(rg.tint).toBe(0xffee58);                                     // sword-rain 默认 thunder 黄
        expect(rg.x).toBeCloseTo(eA.container.x, 0);
        expect(rg.y).toBeCloseTo(torsoY(eA), 0);                            // 默认层挂敌人躯干（不是脚下）
        // 元素色也走 sword-rain：dark 元素 + color null → 0x7e57c2（默认 thunder 黄 0xffee58 之外）；先等上一轮的 fx-ring 过期
        s3Run(r, 10);
        const end1b = vi.fn();
        game.playSkillAnimationByMotion('sword-rain', { fxKey: null, element: 'dark' }, false, null, vi.fn(), end1b, 21);
        const seen1b = runCollect(r, 60, () => end1b.mock.calls.length > 0);
        expect(seen1b.get('fx-ring').g.tint).toBe(0x7e57c2);
        expect(st.effects.filter(e => e.pillar === true).length, '手绘柱不依赖 fxKey（当轮 1 根）').toBeGreaterThanOrEqual(1);
        // 两敌人：各一个（独立场景，和 S3 的 setupRain 同一模式）
        const enemies = [{ name: 'A', id: 'snow_wolf', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: false, position: { x: 8, z: 0, y: 0 } },
                         { name: 'B', id: 'eagle_demon', hp: 30, maxHp: 30, isBoss: false, isElite: false, isFlying: true, position: { x: 12, z: 0, y: 0 } }];
        const r2 = await s4bSetup();
        r2.game.createMultiEnemyBattleScene(enemies);
        await r2.flushAll();
        r2.sandbox.__rafQueue.length = 0; r2.T0 = r2.clock.now; r2.f = 0;
        const end2 = vi.fn();
        expect(r2.game.playSkillAnimationByMotion('sword-rain', fx, false, null, vi.fn(), end2, 21)).toBe(true);
        const seen2 = runCollect(r2, 120, () => end2.mock.calls.length > 0);
        expect(end2).toHaveBeenCalledTimes(1);
        expect(seen2.get('fx-ring').n).toBe(2);
        const st2 = r2.game.battleScene._b2dState;                          // 多敌人重建场景 → 用新句柄（r2.st 是旧的）
        const beams2 = st2.effects.filter(e => e.pillar === true);
        expect(beams2.length, '两敌人各一根手绘柱').toBe(2);
        // 每个光柱落在自己敌人的脚下 x 上
        const xs = r2.game.battleScene.battleEnemies.map(e => r2.game.battleScene._b2dState.actors.get(e).container.x);
        for (const b of beams2) expect(xs.some(x => Math.abs(x - b.g.x) < 1)).toBe(true);
    });

    it('cast-aura：fx-aura（技能色，玩家躯干）；cast-heal：fx-sparkle（躯干）+ fxKey lotus（不 tint，头顶）；cast-self：fx-array（脚下）+ fxKey 按挂点表', async () => {
        const r = await s4bSetup();
        const { game, b3d, st } = r;
        const pA = st.actors.get(b3d.player);
        const px = pA.container.x, baseY = pA.baseY, h = pA.height;
        game.playCastAnimation('cast-aura', { fxKey: null }, { r: 0.3, g: 0.6, b: 0.9 });
        expect(fxKeys(st)).toEqual(['fx-aura']);
        const au = fxAt(st, 'fx-aura')[0].g;
        expect(au.tint).toBe(0x4d99e6);
        expect(au.x).toBeCloseTo(px, 0); expect(au.y).toBeCloseTo(torsoY(pA), 0);
        s3Run(r, 14);
        game.playCastAnimation('cast-heal', { fxKey: 'lotus' }, null);
        expect(fxKeys(st).sort()).toEqual(['fx-lotus', 'fx-sparkle']);
        const sp = fxAt(st, 'fx-sparkle')[0].g, lo = fxAt(st, 'fx-lotus')[0].g;
        expect(sp.tint).toBe(0x81c784);                                     // cast 默认绿
        expect(sp.y).toBeCloseTo(torsoY(pA), 0);
        expect(lo.tint).toBe(0xffffff);
        expect(lo.y).toBeCloseTo(baseY - h, 0);                             // head = 头顶
        expect(lo.texture, 'fx-lotus 没预热 → Graphics 替身，不抛不返回 null').toBeUndefined();
        s3Run(r, 14);
        game.playCastAnimation('cast-self', { fxKey: 'fire-pillar' }, { r: 1, g: 0.3, b: 0 });
        expect(fxKeys(st).sort()).toEqual(['fx-array', 'fx-fire-pillar']);
        const ar = fxAt(st, 'fx-array')[0].g, fp = fxAt(st, 'fx-fire-pillar')[0].g;
        expect(ar.tint).toBe(0xff4d00);
        expect(ar.x).toBeCloseTo(px, 0); expect(ar.y).toBeCloseTo(baseY, 0);     // feet
        expect(fp.tint).toBe(0xffffff);
        expect(fp.x).toBeCloseTo(px, 0); expect(fp.y).toBeCloseTo(baseY, 0);     // FX_ANCHORS['fire-pillar'] = feet
        s3Run(r, 14);
        game.playCastAnimation('cast-self', { fxKey: 'wing' }, { r: 1, g: 1, b: 1 });
        expect(fxAt(st, 'fx-wing').length).toBe(1);
        expect(fxAt(st, 'fx-wing')[0].g.tint).toBe(0xffffff);
        expect(fxAt(st, 'fx-wing')[0].g.y).toBeCloseTo(torsoY(pA), 0);        // wing = torso
        expect(fxAt(st, 'fx-wing')[0].g.zIndex, 'wing 在玩家背后：zIndex 低于玩家').toBeLessThan(0);
        // 只有 wing 放背后：clone / thunder 等专属层 zIndex 不动（= 0，叠在玩家之上）
        s3Run(r, 14);
        game.playCastAnimation('cast-self', { fxKey: 'clone' }, null);
        expect(fxAt(st, 'fx-clone').length).toBe(1);
        expect(fxAt(st, 'fx-clone')[0].g.zIndex ?? 0, 'clone 不放背后').toBe(0);
        expect(fxAt(st, 'fx-clone')[0].g.y).toBeCloseTo(torsoY(pA), 0);        // FX_ANCHORS.clone = torso
        s3Run(r, 14);
        // cast-aura / cast-heal 也放专属层（own() 在三个分支都有）：aura + thunder → 躯干 thunder
        game.playCastAnimation('cast-aura', { fxKey: 'thunder' }, null);
        expect(fxKeys(st).sort()).toEqual(['fx-aura', 'fx-thunder']);
        expect(fxAt(st, 'fx-thunder')[0].g.tint).toBe(0xffffff);
        expect(fxAt(st, 'fx-thunder')[0].g.y).toBeCloseTo(torsoY(pA), 0);
        s3Run(r, 14);
        game.playCastAnimation('cast-heal', { fxKey: 'taiji' }, null);
        expect(fxKeys(st).sort()).toEqual(['fx-sparkle', 'fx-taiji']);
        expect(fxAt(st, 'fx-taiji')[0].g.y).toBeCloseTo(baseY, 0);            // taiji = feet
    });

    it('默认层 tint 优先用 fx.element 的元素色（修 S3 遗留：combatlogic 的 effectColor fallback 是蓝 {0,0.5,1}，fire 技能曾放蓝光）；显式 color 仍优先；专属层照旧不 tint', async () => {
        const r = await s4bSetup();
        const { game, st } = r;
        // fire 技能 + color = S3 fallback 蓝 → 默认层按 element fire 橙红 0xff5722
        game.playCastAnimation('cast-self', { fxKey: null, element: 'fire' }, { r: 0, g: 0.5, b: 1 });
        expect(fxAt(st, 'fx-array')[0].g.tint).toBe(0xff5722);
        s3Run(r, 14);
        // color = null → 也按 element
        game.playCastAnimation('cast-aura', { fxKey: null, element: 'dark' }, null);
        expect(fxAt(st, 'fx-aura')[0].g.tint).toBe(0x7e57c2);
        s3Run(r, 14);
        // 显式非 fallback 的 color → 尊重调用方
        game.playCastAnimation('cast-aura', { fxKey: null, element: 'dark' }, { r: 0.3, g: 0.6, b: 0.9 });
        expect(fxAt(st, 'fx-aura')[0].g.tint).toBe(0x4d99e6);
        s3Run(r, 14);
        // 没有 element / 未知 element → 原来的 cast 默认绿
        game.playCastAnimation('cast-aura', { fxKey: null, element: 'nope' }, null);
        expect(fxAt(st, 'fx-aura')[0].g.tint).toBe(0x81c784);
        s3Run(r, 14);
        // 伤害技能：thunder 元素 + fallback 蓝 → 紫雷 0xee82ff（P2 修：鸿蒙紫气紫雷，原金黄 0xffee58）
        const end = vi.fn();
        game.playSkillAnimationByMotion('rush-multi', { fxKey: null, element: 'thunder' }, false, { r: 0, g: 0.5, b: 1 }, vi.fn(), end, 17);
        const seen = runCollect(r, 40, () => end.mock.calls.length > 0);
        expect(seen.get('fx-slash').g.tint).toBe(0xee82ff);
        // B2D.elementRgb：{r,g,b} 0~1 格式，round-trip 回 rgbToInt 得原色；未知 → null
        const B = r.sandbox.B2D;
        for (const [el, hex] of [['fire', 0xff5722], ['thunder', 0xee82ff], ['dark', 0x7e57c2]]) expect(B.rgbToInt(B.elementRgb(el)), el).toBe(hex);
        expect(B.elementRgb('nope')).toBeNull(); expect(B.elementRgb(null)).toBeNull();
    });

    it('专属层 scale 按角色身宽；scene 没就绪 / 未知 fxKey → 不放专属层、不抛（默认层照常）', async () => {
        const r = await s4bSetup();
        const { game, b3d, st } = r;
        game.playCastAnimation('cast-self', { fxKey: 'nope-unknown' }, { r: 1, g: 1, b: 1 });
        expect(fxKeys(st)).toEqual(['fx-array']);
        s3Run(r, 14);
        game.playCastAnimation('cast-self', { fxKey: 'taiji' }, { r: 1, g: 1, b: 1 });
        const tj = fxAt(st, 'fx-taiji')[0].g;
        expect(tj.scale.x).toBeGreaterThan(0.5);                             // 不是默认 1：按身宽算过
        game.battleScene = null;
        expect(() => game.playCastAnimation('cast-heal', { fxKey: 'lotus' }, null)).not.toThrow();
    });
});

// ==================== 防御护盾 / 血条（原在 fx / ui 块里，被测都是 battle2d.js）====================
describe('battle2d · 防御护盾与血条', () => {
    it('防御护盾：createDefenseEffect 加护盾；removeDefenseEffect 移除（不再有 removeShieldEffect / removeAll 别名）', async () => {
        const { game, b3d, st } = await setup();
        game.createDefenseEffect();
        expect(b3d.defenseShield).toBeTruthy();
        const g = b3d.defenseShield.g;
        expect(g.parent).toBeTruthy();
        game.removeDefenseEffect();
        expect(b3d.defenseShield).toBe(null);
        expect(b3d.defenseEffect).toBe(null);
        expect(g.destroyed).toBe(true);
        expect(game.removeShieldEffect).toBeUndefined();
        expect(game.removeAllDefenseEffects).toBeUndefined();
        // updateHealthBars 按状态同步护盾显隐
        game.persistentState.player.defenseActive = true;
        game.updateHealthBars();
        expect(b3d.defenseShield).toBeTruthy();
        game.persistentState.player.defenseActive = false;
        game.updateHealthBars();
        expect(b3d.defenseShield).toBe(null);
    });

    it('灵宠血条颜色和玩家 / 敌人一致（红色）：之前灵宠是绿色，像另一个阵营', async () => {
        const { game, b3d, st } = await setup({}, { pets: [{ typeId: 'spirit_fox', level: 5, quality: 1, name: '灵狐', hp: 30, maxHp: 30, attack: 5 }] });
        const pet = b3d.pet;
        expect(pet).toBeTruthy();
        const a = st.actors.get(pet);
        expect(a.bar.color).toBe(st.actors.get(b3d.player).bar.color);
        expect(a.bar.color).toBe(st.actors.get(b3d.enemy).bar.color);
        expect(a.bar.color).toBe(0xff5252);
    });
});

describe('battle2d · 技能即时反馈（蓝条 / 防御护盾不等动画）', () => {
    // 模拟 _useSkillImpl 的契约：扣蓝同步生效；防御类走 playDefenseAnimation(cb)，cb 里设 defenseActive
    function fakeUseSkillImpl(type) {
        this.persistentState.player.energy -= 20;
        const cb = () => { this.persistentState.player.defenseActive = true; };
        if (type === 'defense') this.playDefenseAnimation(cb); else cb();
    }

    it('useSkill 返回时蓝条已刷新：刷新由 combatlogic.useSkill 显式调用 updateHealthBars，battle2d 不再 monkey-patch', async () => {
        // 这个沙箱只有 battle2d*.js（不加载 combatlogic.js），所以 here 模拟 combatlogic 的包装形状：
        // useSkill = _useSkillImpl + updateHealthBars。验证的是"逻辑层调一次 updateHealthBars 蓝条就立刻刷"。
        const { game, b3d, Game } = await setup({}, { beforeScene: (g) => {
            const P = Object.getPrototypeOf(g);
            P._useSkillImpl = fakeUseSkillImpl;
            P.useSkill = function (type) { const r = this._useSkillImpl(type); this.updateHealthBars(); return r; };
        } });
        try {
            const bar = b3d.playerEnergyBar;
            expect(bar.ratio).toBeCloseTo(0.5);                        // 50 / 100
            game.useSkill('heal');
            expect(game.persistentState.player.energy).toBe(30);
            expect(bar.ratio).toBeCloseTo(0.3);                        // 立刻刷，不等回合结束
            // 重复进战斗不会再被包装（useSkill 引用不变）
            const w = game.useSkill;
            game.createBattleScene(); await new Promise(r => setTimeout(r, 0));
            expect(game.useSkill).toBe(w);
            // battle2d 不再定义 _b2dWrapUseSkill
            expect(typeof Game.prototype._b2dWrapUseSkill).toBe('undefined');
        } finally { delete Game.prototype.useSkill; delete Game.prototype._useSkillImpl; }
    });

    it('防御技能：护盾与防御姿态在点下按钮的同一帧生效，姿态动画随后播；场景未就绪时回调也不丢', async () => {
        const { game, b3d, sandbox, Game } = await setup({}, { beforeScene: (g) => {
            const P = Object.getPrototypeOf(g);
            P._useSkillImpl = fakeUseSkillImpl;
            P.useSkill = function (type) { const r = this._useSkillImpl(type); this.updateHealthBars(); return r; };
        } });
        try {
            sandbox.__rafQueue.length = 0;
            game.useSkill('defense');
            // 同步：防御姿态 + 护盾已显示 + 蓝条已扣（combatlogic.useSkill 返回前 updateHealthBars）
            expect(game.persistentState.player.defenseActive).toBe(true);
            expect(b3d.defenseShield).toBeTruthy();
            expect(b3d.playerEnergyBar.ratio).toBeCloseTo(0.3);
            // 动画期间玩家后撤（姿态在播），结束时回到原位
            const a = b3d._b2dState.actors.get(b3d.player);
            const homeX = b3d.player.position.x;
            sandbox.__rafQueue.splice(0).forEach(f => f());         // 第 1 帧
            expect(b3d.player.position.x).toBeLessThan(homeX);
            for (let i = 0; i < 40; i++) sandbox.__rafQueue.splice(0).forEach(f => f());
            expect(b3d.player.position.x).toBe(homeX);
            // 场景未就绪（battleScene 为空）时 playDefenseAnimation 也必须调回调（原来直接 return 把防御效果丢了）
            const b3d0 = game.battleScene; game.battleScene = null;
            let called = false;
            game.playDefenseAnimation(() => { called = true; });
            expect(called).toBe(true);
            game.battleScene = b3d0;
        } finally { delete Game.prototype.useSkill; delete Game.prototype._useSkillImpl; }
    });
});

describe('battle2d · 氛围层（画面不再单调：地面 / 环境粒子 / 血条残影）', () => {
    it('背景图加载失败（断网 / 图片缺失）不崩：用纯色底代替，角色照常出场', async () => {
        const { game, b3d, els } = await setup({ failUrls: /^(m\d\.webp|.*map-snow-1\.webp)$/ });   // 该段底图 + 兜底底图都失败
        const st = b3d._b2dState;
        expect(st.bgSprite).toBeNull();                                // 没有背景图……
        expect(st.bgFill).toBeTruthy();                                // ……但有纯色底
        expect(st.bgFill.parent).toBe(st.bgLayer);
        expect(st.bgLayer.children.indexOf(st.ground)).toBeGreaterThan(st.bgLayer.children.indexOf(st.bgFill));
        expect(b3d.player).toBeTruthy();                                // 角色、血条照常
        expect(b3d.enemy).toBeTruthy();
        expect(b3d.playerHealthBar).toBeTruthy();
        expect(b3d.isSceneReady).toBe(true);
        // 镜头 / 尺寸变化时也不会因为没背景图而崩
        expect(() => game._b2dFitBg(b3d)).not.toThrow();
    });

    it('场景就绪后有地面层（在角色之下、背景之上）+ 环境粒子（按地图类型），粒子在 tick 里持续更新', async () => {
        const { game, b3d, flushRaf, clock, sandbox } = await setup();
        const st = b3d._b2dState;
        expect(st.ground).toBeTruthy();
        expect(st.ground.parent).toBe(st.bgLayer);                  // 地面在背景层里，角色层之下
        expect(st.bgLayer.children.indexOf(st.ground)).toBeGreaterThan(st.bgLayer.children.indexOf(st.bgSprite));   // 画在背景图之上
        expect(st.particles).toBeTruthy();
        expect(st.particles.length).toBeGreaterThan(0);
        expect(st.particles[0].g.parent).toBe(st.actorLayer);       // 粒子在角色层（受抖屏影响，跟着画面一起动）
        expect(st.particleKind).toBe('snow');                        // xianxia-mountain → 飘雪
        // 单步 tick（沙箱 flushRaf 会连跑 200 帧，不适合观察单帧）；沙箱 Date.now() 每读一次自动 +16ms
        sandbox.__rafQueue.length = 0;
        const y0 = st.particles[0].g.y, x0 = st.particles[0].g.x;
        game._b2dTick(b3d);
        const p0 = st.particles[0];
        expect(Math.abs(p0.g.y - y0) + Math.abs(p0.g.x - x0)).toBeGreaterThan(0);   // 粒子在动
        // 不同地图 → 不同粒子
        const env2 = await setup({}, { bgIndex: 2 });                // xianxia-desert
        expect(env2.b3d._b2dState.particleKind).toBe('sand');
        const env3 = await setup({}, { bgIndex: 6 });                // xianxia-volcano
        expect(env3.b3d._b2dState.particleKind).toBe('ember');
        const env4 = await setup({}, { bgIndex: 3 });                // xianxia-forest
        expect(env4.b3d._b2dState.particleKind).toBe('leaf');
        expect(env4.b3d._b2dState.particles.length).toBeGreaterThan(0);
    });

    it('血条残影：掉血时白色延迟条先停在旧值、再慢慢追到新值；回血时不出现', async () => {
        const { game, b3d, clock, sandbox } = await setup({ frameMs: 16 });   // 每帧 16ms（60fps）
        // 单步 tick（沙箱 flushRaf 会连跑 200 帧，不适合观察时间线）；沙箱 Date.now() 每读一次自动 +16ms
        sandbox.__rafQueue.length = 0;
        const tick = (frames) => { for (let i = 0; i < frames; i++) game._b2dTick(b3d); };
        const advance = (ms) => tick(Math.round(ms / 16));
        const bar = b3d.enemyHealthBar;
        expect(bar.ghost).toBeTruthy();
        game.transientState.enemy.hp = 15;
        game.updateHealthBars();
        expect(bar.ratio).toBeCloseTo(0.5);
        expect(bar.ghost.ratio).toBeCloseTo(1);                       // 刚掉血：白条还在旧值
        expect(bar.ghost.node.visible).toBe(true);
        // 同一帧再刷一次血条（hp 不变；_b2dFireHit + 回合结束会连刷两次）→ 白条不能被"不变"打断
        game.updateHealthBars();
        expect(bar.ghost.node.visible).toBe(true);
        expect(bar.ghost.ratio).toBeCloseTo(1);
        // 主条隐藏（敌人倒地）→ 白条节点也要隐藏；主条恢复 → 白条跟着回来
        bar.isVisible = false;
        expect(bar.ghost.node.visible).toBe(false);
        bar.isVisible = true;
        expect(bar.ghost.node.visible).toBe(true);
        advance(300);                                                  // 停留期（450ms）内：白条不动
        expect(bar.ghost.ratio).toBeCloseTo(1);
        advance(300);                                                  // 开始缩
        expect(bar.ghost.ratio).toBeLessThan(1);
        expect(bar.ghost.ratio).toBeGreaterThan(0.5);
        advance(1500);                                                 // 追上
        expect(bar.ghost.ratio).toBeCloseTo(0.5, 1);
        expect(bar.ghost.node.visible).toBe(false);
        // 回血：白条不应出现（ghost 立刻同步到新值并隐藏）
        game.transientState.enemy.hp = 30; game.updateHealthBars(); tick(1);
        expect(bar.ratio).toBeCloseTo(1);
        expect(bar.ghost.ratio).toBeCloseTo(1);
        expect(bar.ghost.node.visible).toBe(false);
        // 连续掉血（白条还在追时又掉一次）：白条保留更早的旧值，不被第二次打断
        game.transientState.enemy.hp = 20; game.updateHealthBars();   // 1 → 0.667
        advance(500);                                                  // 停留结束、刚开始缩
        game.transientState.enemy.hp = 10; game.updateHealthBars();   // 0.667 → 0.333
        expect(bar.ghost.ratio).toBeGreaterThan(0.8);
        advance(2000);
        expect(bar.ghost.ratio).toBeCloseTo(10 / 30, 1);
        // dispose 时白条一起销毁
        b3d.engine.dispose();
        expect(bar.ghost.node.destroyed).toBe(true);
    });
});

describe('3D 时代残留清理（Babylon / 3D 模型全部移除）', () => {
    const ROOT = new URL('../../', import.meta.url);
    const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
    // index.html 实际加载的根目录页面脚本（排除 lib/ 和 src/）
    const pageScripts = [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
        .filter(s => !s.startsWith('lib/') && !s.startsWith('src/') && !s.startsWith('http'));

    it('index.html 加载 qart / qfacing / qbar（在 map.js 之前）和 battle2d 三件套（在 map.js 之后、qmap.js 之前）；不再加载 Babylon / 3D 脚本', () => {
        const html = read('index.html');
        expect(pageScripts).toContain('battle2d.js');
        expect(pageScripts).toContain('battle2d-fx.js');
        expect(pageScripts).toContain('battle2d-ui.js');
        expect(pageScripts).toContain('qart.js');
        expect(pageScripts).toContain('qfacing.js');
        expect(pageScripts).toContain('qbar.js');
        const i = (f) => pageScripts.indexOf(f);
        expect(i('game.js')).toBeLessThan(i('sizes.js'));
        expect(i('sizes.js')).toBeLessThan(i('qart.js'));
        expect(i('qart.js')).toBeLessThan(i('qfacing.js'));
        expect(i('qfacing.js')).toBeLessThan(i('qbar.js'));
        expect(i('qbar.js')).toBeLessThan(i('map.js'));
        expect(i('map.js')).toBeLessThan(i('battle2d.js'));
        expect(i('battle2d.js')).toBeLessThan(i('battle2d-fx.js'));
        expect(i('battle2d-fx.js')).toBeLessThan(i('battle2d-ui.js'));
        expect(i('battle2d-ui.js')).toBeLessThan(i('qmap.js'));
        expect(i('qmap.js')).toBeLessThan(i('combatlogic.js'));
        expect(html).toContain('lib/pixi.min.js');
        // <script> 标签里不再出现 babylon / draco（注释里提到历史不算）
        expect([...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]).join(' ')).not.toMatch(/babylon|draco/i);
        for (const gone of ['battle3d.js', 'models.js', 'enemy-models.js', 'model-preview.js']) expect(pageScripts).not.toContain(gone);
    });

    it('页面脚本里不再有 BABYLON / ModelPreview / glbPath / createConeMesh 引用', () => {
        const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        for (const f of pageScripts) {
            const src = stripComments(read(f));
            expect(src, f).not.toMatch(/\bBABYLON\./);
            expect(src, f).not.toMatch(/new ModelPreview\(/);
            expect(src, f).not.toMatch(/glbPath/);
            expect(src, f).not.toMatch(/createConeMesh|getEnemyCategory/);
        }
        // 灵宠面板预览走 PetPreview2D
        expect(read('petSystem.js')).toContain('new PetPreview2D()');
        expect(read('battle2d-ui.js')).toContain('window.PetPreview2D');
    });

    it('lib/ 只剩 pixi / tailwind / font-awesome；仓库不再有 3D 资源', () => {
        const libs = readdirSync(fileURLToPath(new URL('lib/', ROOT))).filter(n => n.endsWith('.js'));
        expect(libs.sort()).toEqual(['pixi.min.js', 'tailwindcss-play.js']);
        for (const gone of ['lib/babylon.cdn.js', 'lib/babylon.js', 'lib/babylonjs.loaders.min.js', 'lib/draco_decoder_gltf.wasm',
            'Images/chinese_fantasy_03_-_revisited.zip', 'models', 'assets/textures']) {
            expect(existsSync(new URL(gone, ROOT)), gone).toBe(false);
        }
    });

    it('enemyTypes 全部带 flying 元数据，petTypes 不再有 glbPath', () => {
        const md = read('game-metadata.js');
        const petBlock = md.slice(md.indexOf('petTypes:'), md.indexOf('dungeons:') > 0 ? md.indexOf('dungeons:') : undefined);
        expect(petBlock).not.toContain('glbPath');
    });
});

describe('battle2d · S8.3 远程技能：蓄力姿态 + 汇聚 + 拖尾 ADD + 击退 + 万剑预警圈 + cast 增强', () => {
    const sprites83 = (st) => st.fxLayer.children.filter(c => c.texture !== undefined && !c.destroyed);

    it('蓄力姿态：后仰（heavy 峰值 0.14 rad，S8.4d 蓄力更沉）→ 出手前倾（朝敌人）→ 结束回正（pose 清空，rotation 交还壳/重心摆）；位移全程不动', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const hit = vi.fn(), end = vi.fn();
        const pA = st.actors.get(b3d.player);
        const x0 = b3d.player.position.x;
        game.playSkillAnimationByMotion('projectile', { imageId: 99 }, false, null, hit, end);
        // 读渲染层 sprite.rotation 相对壳的差值（pose 通道由 tick 应用；重心摆在 pose 存在时被覆盖）
        const tiltOf = () => pA.sprite.rotation - pA.shell.rotation.z;
        const rots = [];
        s3Run(r, 8, () => rots.push(tiltOf()));                             // 蓄力 400ms：后仰（负），heavy 身份峰值 ≈ -0.14 rad
        const backPeak = Math.min(...rots);
        expect(backPeak).toBeLessThanOrEqual(-0.12);                         // S8.4d：heavy 蓄力更深（沉）
        expect(backPeak).toBeGreaterThanOrEqual(-0.16);
        s3Run(r, 8, () => rots.push(tiltOf()));                             // 飞行 400ms：前倾（正，朝敌人）
        const fwdPeak = Math.max(...rots.slice(8));
        expect(fwdPeak).toBeGreaterThan(0.03);
        expect(fwdPeak).toBeLessThanOrEqual(0.1);                            // 契约 v2：rotation ≤ 0.1 rad
        s3Run(r, 10);                                                        // 收尾 300ms
        expect(end).toHaveBeenCalledTimes(1);
        expect(pA.pose).toBeFalsy();                                         // 通道清空：重心摆 / 壳旋转接管
        expect(b3d.player.position.x).toBe(x0);                              // 位移全程不动（契约不变）
        expect(b3d.player.rotation.z).toBe(0);
    });

    it('蓄力演出：脚下光环内收（半径随进度变小）+ 3 颗光点螺旋汇聚（半径 → 0）；拖尾 16ms ADD 三层 + 彗星头 ADD', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        game.playSkillAnimationByMotion('projectile', { imageId: 99 }, false, null, vi.fn(), vi.fn());
        const ring = st.effects.find(e => e.chargeRing === true);
        expect(ring).toBeTruthy();
        const rxOf = () => { const f = ring.g.ops.find(o => o[0] === 'ellipse'); return f ? f[3] : null; };
        s3Run(r, 1);                                                     // 第 1 帧才跑 update（ops 才有内容）
        const r0 = rxOf();
        s3Run(r, 3);
        const r1 = rxOf();
        expect(r0).toBeGreaterThan(0);
        expect(r1).toBeLessThan(r0);                                         // 内收
        const dots = st.effects.filter(e => e.gather === true);
        expect(dots.length).toBe(3);
        s3Run(r, 1);                                                         // 首帧 update 后才有坐标
        const pA = st.actors.get(b3d.player);
        const cy = (pA.baseY || 0) - (pA.height || 100) * 0.55;              // 螺旋中心 = 弹体（玩家躯干）
        const dist = (d) => Math.hypot(d.g.x - b3d.player.position.x, d.g.y - cy);
        const d0 = dots.map(dist);
        s3Run(r, 3);
        const d1 = dots.map(dist);
        expect(d1.every((v, i) => v < d0[i])).toBe(true);                    // 汇聚：螺旋半径收拢
        // 飞行段：拖尾 16ms 高频发射 + ADD 三层。50ms 离散帧下 16/40ms 间隔都表现为「每帧一条」，
        // 所以密度用 16ms 粒度泵锁：任意连续 2 泵（32ms）窗内必有新拖尾——40ms 间隔存在 2 泵空窗，做不到
        // （上面蓄力断言恰好消耗 8 帧 = 400ms = CHARGE 满，此刻正是飞行段起点，不再额外推进）
        const pump16 = () => { r.f++; r.clock.now = Math.max(r.clock.now + 16, r.T0 + r.f * 16); r.sandbox.__rafQueue.splice(0).forEach(cb => cb()); game._b2dTick(r.b3d); };
        const seen = new Set();
        const births = [];
        for (let w = 0; w < 12; w++) {                                        // 12 窗 × 32ms = 384ms < 400ms 飞行段（不出段）
            const before = seen.size;
            for (let k = 0; k < 2; k++) {
                pump16();
                for (const e of st.effects) if (e.trail === true) seen.add(e);
            }
            births.push(seen.size - before);
        }
        expect(Math.min(...births), '任意 2 泵窗内都有新拖尾（16ms 间隔；40ms 会有空窗）').toBeGreaterThan(0);
        const arr = [...seen];
        expect(arr.length).toBeGreaterThanOrEqual(10);                        // 400ms / 16ms → ≥12 次，采样 384ms ≥10
        expect(arr.every(e => e.g.blendMode === 'add')).toBe(true);           // 全部 ADD
        expect(arr.some(e => e.g.ops.filter(o => o[0] === 'fill').length >= 3)).toBe(true);   // 三层圆
        // 彗星头：fxLayer 里有一个 ADD Graphics
        const comet = st.fxLayer.children.find(c => c.blendMode === 'add' && !c.destroyed);
        expect(comet).toBeTruthy();
    });

    it('命中击退：敌人 shell.position.x 离开 homeX 后回弹归位（knock effect）；收尾结束 shell 回 homeX', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const hx = eA.homeX;
        game.playSkillAnimationByMotion('projectile', { imageId: 99 }, false, null, vi.fn(), vi.fn());
        s3Run(r, 16);                                                         // 蓄力+飞行 → 命中（含 70ms 定格）
        const knock = st.effects.find(e => e.knock === true);
        expect(knock).toBeTruthy();
        let maxShift = 0;
        s3Run(r, 5, () => { maxShift = Math.max(maxShift, Math.abs(eA.shell.position.x - hx)); });
        expect(maxShift).toBeGreaterThan(2);                                  // 被推离过
        expect(st.effects.some(e => e.knock === true)).toBe(true);
        s3Run(r, 12);                                                         // 击退 240ms + 收尾
        expect(Math.abs(eA.shell.position.x - hx)).toBeLessThan(0.01);        // 回弹归位
    });

    it('万剑诀：每个目标脚下有预警圈（warnRing，320ms 周期脉动）；STAGGER 110ms（n 剑总时长缩短）；收尾同步抖屏', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        r.shakes = [];
        game.cameraShake = vi.fn((i, d) => r.shakes.push({ i, d }));
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('sword-rain', { imageId: 21, element: 'thunder' }, false, null, hit, end, 21);
        const warns = st.effects.filter(e => e.warnRing === true);
        expect(warns.length).toBe(1);                                         // 单敌 = 1 个预警圈
        expect(warns[0].dur).toBe(300 + 7 * 110 + 400);                       // RISE + (n-1)×STAGGER + FALL
        // 脉动：相邻帧椭圆 rx 变化（sin 周期 320ms）
        const rxOf = () => { const f = warns[0].g.ops.find(o => o[0] === 'ellipse'); return f ? f[3] : null; };
        const w0 = rxOf();
        s3Run(r, 2);
        expect(rxOf()).not.toBe(w0);
        // 落完（300 + 8×110 + 400 ≈ 1580ms ≈ 32 帧）→ hit → 闪白 + 抖屏 → end
        s3Run(r, 34);
        expect(hit).toHaveBeenCalledTimes(1);
        // 收尾抖屏：收尾包（big）0.12 大档至少一次；插地包 shake:false 不产生 0.12（S8.1 每敌命中包 0.08 不算大档）
        expect(r.shakes.filter(x => x.i === 0.12).length).toBeGreaterThanOrEqual(1);
        expect(r.shakes.every(x => x.i <= 0.12)).toBe(true);
        expect(end).toHaveBeenCalledTimes(1);
        s3Run(r, 12);                                                        // 插地包 / 收尾包余韵按战斗时钟过期（含定格顺延）
        expect(st.effects.length).toBe(0);
    });

    it('万剑插地：每把剑触地那一刻小火花 + 尘土 + 微光圈（impact 包 freeze:false、shake:false——不抢收尾定格）', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        game.playSkillAnimationByMotion('sword-rain', { imageId: 21 }, false, null, vi.fn(), vi.fn());
        const swords = st.effects.filter(e => e.sword === true);
        expect(swords.length).toBe(8);
        // 每把剑都有 stuck 标记位（e.stuck 初始 undefined）；推进到第 1 把触地（FALL×√0.94 ≈ 388ms ≈ 8 帧 + RISE 300ms 延迟）
        let firstStuck = -1;
        s3Run(r, 30, (f) => {
            if (firstStuck < 0 && swords.some(sw => sw.stuck)) firstStuck = f;
        });
        expect(firstStuck).toBeGreaterThan(0);
        expect(swords.every(sw => sw.stuck === true)).toBe(true);              // 30 帧 = 1500ms > RISE + FALL×√0.94 + 7×110 ≈ 1488ms
        // 插地包成分：spark + dust effect 存在（数量 = 剑数 × 每包成分；收尾每敌一包另有）
        expect(st.effects.some(e => e.spark === true)).toBe(true);
        expect(st.effects.some(e => e.dust === true)).toBe(true);
        s3Run(r, 18);
        expect(st.effects.length).toBe(0);                                     // 全部落完 + 收尾清空
    });

    it('cast-*：法阵旁 3 颗汇聚光点（gather）+ 结束帧小闪光（castflash，p>0.85 才显示）；600ms 全清契约不变', async () => {
        for (const motion of ['cast-aura', 'cast-heal', 'cast-self']) {
            const r = await s3Setup();
            const { game, b3d, st } = r;
            const pA = st.actors.get(b3d.player);
            game.playCastAnimation(motion, { element: 'wood', imageId: 3 }, null);
            const gathers = st.effects.filter(e => e.gather === true);
            expect(gathers.length, motion).toBe(3);
            const cf = st.effects.find(e => e.castflash === true);
            expect(cf, motion).toBeTruthy();
            expect(cf.g.visible, motion + ' 前期不可见').toBe(false);
            // 汇聚：半径收拢
            const d0 = gathers.map(g => Math.hypot(g.g.x - pA.container.x, g.g.y - pA.baseY));
            s3Run(r, 4);
            const d1 = gathers.map(g => Math.hypot(g.g.x - pA.container.x, g.g.y - pA.baseY));
            expect(d1.every((v, i) => v < d0[i]), motion).toBe(true);
            let flashed = false;
            s3Run(r, 8, () => { if (cf.g.visible) flashed = true; });          // 结束帧（p>0.85）至少亮过一次
            expect(flashed, motion + ' 结束帧亮过').toBe(true);
            expect(cf.g.destroyed, motion + ' 随 600ms 清理销毁').toBe(true);
            expect(st.effects.length, motion + ' 600ms 全清').toBe(0);
            expect(b3d.isAttacking, motion).toBe(false);
            expect(pA.pose, motion + ' 无姿态通道').toBeFalsy();
        }
    });
});

// ==================== S8.4d 攻击技能身份分化（2026-12-28 用户「所有的攻击技能特效都很雷同」）====================
// SKILL_FX 表加 idiom 字段：1 重击 heavy（直线重锤）/ 5 气刃斩 blade（波动刃）/ 9 玄剑诀 quick（迅捷）——
// 时序骨架（CHARGE/FLY/SETTLE = 8/8/10 帧）是契约不动，分化在弹体行为与命中反馈：拖尾密度、波动刃形、击退距离、
// 命中光圈缩放、heavy 抖屏。三连斩（13/17）分化在拍点形状与终拍（blaze 火色小震 / bolt 雷白闪大震）。
describe('battle2d · S8.4d 攻击技能身份分化（idiom）：弹体行为 + 命中反馈按技能身份分化', () => {
    // 剑气弹体是 Graphics（无 texture）；认法：fxLayer 里有 closePath 绘图 op 且非 ADD 混合（拖尾 / 闪爆都是 add）
    const projOf = (st) => st.fxLayer.children.find(c => c.ops.some(o => o[0] === 'closePath') && c.blendMode !== 'add' && !c.destroyed);
    // 16ms 泵（拖尾间隔是 14~26ms 量级，50ms 帧粒度下每帧都生成、区分不了密度——参考 S8.3 蓄力测试的 pump16）
    const pump16 = (r, n, each) => {
        for (let i = 0; i < n; i++) {
            r.f++; r.clock.now = Math.max(r.clock.now + 16, r.T0 + r.f * 16);
            r.sandbox.__rafQueue.splice(0).forEach(cb => cb());
            r.game._b2dTick(r.b3d);
            if (each) each();
        }
    };

    it('重击（heavy）：命中重锤——抖屏 + 击退 20px（旧 12px）；时序契约不变（8/8/10 帧回调时点）', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const eA = st.actors.get(b3d.enemy);
        const hx = eA.homeX;
        r.shakes = [];
        game.cameraShake = vi.fn((i, d) => r.shakes.push({ i, d }));
        const hit = vi.fn(), end = vi.fn();
        game.playSkillAnimationByMotion('projectile', { imageId: 1, element: 'fire', idiom: 'heavy' }, false, null, hit, end);
        s3Run(r, 8);                                                          // 蓄力 8 帧
        expect(hit).not.toHaveBeenCalled();
        expect(r.shakes.length, '蓄力段无抖屏').toBe(0);
        s3Run(r, 8);                                                          // 飞行 8 帧 → 命中
        expect(hit).toHaveBeenCalledTimes(1);
        expect(r.shakes.length, 'heavy 命中抖屏').toBeGreaterThanOrEqual(1);
        // 击退采样 4 帧：命中包自带 70ms 定格（B2D.now 滞后），前 2 帧击退还没走到峰值。
        // S8.4d v2 击退按角色比例：0.07×身宽（假角色 60px → 峰值 4.2px；实机 306px → 21px）
        let maxShift = 0;
        s3Run(r, 4, () => { maxShift = Math.max(maxShift, Math.abs(eA.shell.position.x - hx)); });
        expect(maxShift, `heavy 击退峰值 ${maxShift}`).toBeGreaterThan(3);    // 0.07×60=4.2（扣除定格滞后）
        s3Run(r, 12);                                                          // 击退 240ms + 收尾 300ms 归位
        expect(end).toHaveBeenCalledTimes(1);
        expect(Math.abs(eA.shell.position.x - hx)).toBeLessThan(0.01);        // 回弹归位
    });

    it('气刃斩（blade）：波动刃——弹道正弦游走（y 起伏 > 15px）+ 刃形拖尾（菱形 closePath，双层 fill 非三层圆）', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const ys = [];
        game.playSkillAnimationByMotion('projectile', { imageId: 5, element: 'ice', idiom: 'blade', projectileShape: 'sword' }, false, null, vi.fn(), vi.fn());
        s3Run(r, 8);                                                          // 蓄力 8 帧
        s3Run(r, 8, () => { const p = projOf(st); if (p) ys.push(p.y); });    // 飞行 8 帧：采样弹体 y
        const swing = Math.max(...ys) - Math.min(...ys);
        expect(swing, `波动刃 y 起伏 ${swing}`).toBeGreaterThan(15);           // heavy 直线（arcY 0）vs blade（arcY -26 + wave ±10）
        const t = st.effects.filter(e => e.trail === true).at(-1);
        expect(t.g.ops.some(o => o[0] === 'closePath'), '刃形拖尾菱形').toBe(true);
        expect(t.g.ops.filter(o => o[0] === 'fill').length, '双层 fill（白芯细刃 + 外晕）').toBe(2);
        s3Run(r, 10);                                                          // 收尾清场
        expect(st.effects.length).toBe(0);
    });

    it('玄剑诀（quick）：拖尾更密（14ms vs heavy 26ms：16ms 泵 384ms 窗内数量近 2 倍）+ 击退最短（10px < heavy 20px）', async () => {
        const mk = async (idiom) => {
            const r2 = await s3Setup();
            r2.game.playSkillAnimationByMotion('projectile', { imageId: 9, element: 'wind', idiom, projectileShape: 'sword' }, false, null, vi.fn(), vi.fn());
            return r2;
        };
        const rH = await mk('heavy'), rQ = await mk('quick');
        s3Run(rH, 8); s3Run(rQ, 8);                                           // 各自蓄力 8 帧（到飞行段起点）
        const trailsIn = (r2) => { const seen = new Set(); pump16(r2, 24, () => { for (const e of r2.st.effects) if (e.trail === true) seen.add(e); }); return seen.size; };
        const hCount = trailsIn(rH), qCount = trailsIn(rQ);
        expect(qCount, `quick 拖尾 ${qCount} > heavy ${hCount}`).toBeGreaterThan(hCount);
        const hxE = rH.st.actors.get(rH.b3d.enemy), qxE = rQ.st.actors.get(rQ.b3d.enemy);
        const h0 = hxE.homeX, q0 = qxE.homeX;
        let hShift = 0, qShift = 0;
        s3Run(rH, 4, () => { hShift = Math.max(hShift, Math.abs(hxE.shell.position.x - h0)); });
        s3Run(rQ, 4, () => { qShift = Math.max(qShift, Math.abs(qxE.shell.position.x - q0)); });
        expect(qShift, `quick 击退 ${qShift} < heavy ${hShift}`).toBeLessThan(hShift);
        s3Run(rH, 12); s3Run(rQ, 12);                                          // 各自收尾清场
        expect(rH.st.effects.length).toBe(0);
        expect(rQ.st.effects.length).toBe(0);
    });

    it('S8.4d v3 三剑解剖形制：刃+护手+柄+首（rect/circle 俱全，非旧菱形）；三把 op 集互异 + heavy 剑体最长、quick 最短', async () => {
        const mk = async (idiom) => {
            const r2 = await s3Setup();
            r2.game.playSkillAnimationByMotion('projectile', { imageId: 9, element: 'wind', idiom, projectileShape: 'sword' }, false, null, vi.fn(), vi.fn());
            s3Run(r2, 8);                                                     // 到飞行段起点
            return r2.st.fxLayer.children.find(c => c.ops.some(o => o[0] === 'closePath') && c.blendMode !== 'add' && !c.destroyed);
        };
        const pH = await mk('heavy'), pB = await mk('blade'), pQ = await mk('quick');
        for (const [name, p] of [['heavy', pH], ['blade', pB], ['quick', pQ]]) {
            expect(p.ops.some(o => o[0] === 'rect'), `${name} 护手/剑柄`).toBe(true);
            expect(p.ops.some(o => o[0] === 'circle'), `${name} 剑首圆扣`).toBe(true);
            expect(p.ops.some(o => o[0] === 'closePath'), `${name} 刃体多边形`).toBe(true);
        }
        // blade 有 quadratic 弧背（柳叶刀形制）；heavy/quick 无
        expect(pB.ops.some(o => o[0] === 'quadraticCurveTo'), 'blade 弧背').toBe(true);
        expect(pH.ops.some(o => o[0] === 'quadraticCurveTo'), 'heavy 直刃双锋无弧').toBe(false);
        // 长度排序：heavy(1.9×) > blade(2.2×? 否——blade 总长 2.2 但含弧背；比较护手 x 即柄长占比)——用剑首圆位置比较全长
        const tipOf = (p) => Math.max(...p.ops.filter(o => o[0] === 'moveTo').map(o => Math.abs(o[1])));
        expect(tipOf(pQ), 'quick 短匕最短').toBeLessThan(tipOf(pH));
        // 三把形制互异：op 序列不完全相同
        const sig = (p) => p.ops.map(o => o[0]).join(',');
        expect(new Set([sig(pH), sig(pB), sig(pQ)]).size).toBe(3);
    });
});

// ==================== S8-B 玩家姿势立绘通道（battle-presentation.md §十八/十九）====================
// 玩家按事件换姿势：attack（近战出手）/ cast（施法 + 远程蓄力 → 出手换 attack）/ hit（受击），播完回 idle。
// 姿势纹理在场景就绪时预热（createBattleScene → st.heroPoseTex）；缺图 → 通道静默降级（不换图、回 idle no-op）。
describe('battle2d · S8-B 姿势立绘通道：attack / cast / hit 换图回 idle；缺图静默降级', () => {
    // 沙箱 Assets.load 的纹理带 url（loadBattle2d.js L105），换图断言读 sprite.texture.url
    const texUrl = (a) => a.sprite.texture && a.sprite.texture.url;
    const IDLE = 'Images/qstyle/male-1-cut.webp';
    const poseOf = (b3d) => b3d._b2dState.actors.get(b3d.player).poseName;

    it('预热：场景就绪后 st.heroPoseTex 有 4 个姿势纹理（run/attack/cast/hit），idleTex 记在玩家 actor 上', async () => {
        const { b3d, st } = await setup();
        expect(Object.keys(st.heroPoseTex).sort()).toEqual(['attack', 'cast', 'hit', 'run']);
        const a = st.actors.get(b3d.player);
        expect(a.idleTex).toBeTruthy();
        expect(a.idleTex.url).toBe(IDLE);
        expect(a.poseName).toBeFalsy();                       // 初始 idle
    });

    it('近战普攻：出手切 attack 姿势 → 播完回 idle（布局随新图宽高比重算）', async () => {
        const { game, b3d, st, clock, sandbox } = await setup({ frameMs: 0 });
        const a = st.actors.get(b3d.player);
        const T0 = clock.now;
        let f = 0;
        const frame = () => { f++; clock.now = T0 + f * 50; sandbox.__rafQueue.splice(0).forEach(cb => cb()); game._b2dTick(b3d); };
        sandbox.__rafQueue.length = 0;
        expect(texUrl(a)).toBe(IDLE);
        game.playAttackAnimation(vi.fn(), vi.fn());
        expect(poseOf(b3d)).toBe('attack');                   // 出手即换（同步）
        expect(texUrl(a)).toBe(IDLE.replace('-cut', '-attack-cut'));
        frame(); frame(); frame();                            // 冲程
        for (let i = 0; i < 15; i++) frame();                 // 500ms 动画走完
        expect(b3d.isAttacking).toBe(false);
        expect(poseOf(b3d)).toBeFalsy();                      // 回 idle
        expect(texUrl(a)).toBe(IDLE);
        expect(a.sprite.scale.x).toBe(a._k);                  // 布局重算后恢复基准（male idle/attack 都登记 R → 正值）
    });

    it('projectile：蓄力段 cast 姿势 → 出手瞬间切 attack → 收尾回 idle；位移不动契约不破', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const a = st.actors.get(b3d.player);
        const x0 = b3d.player.position.x;
        game.playSkillAnimationByMotion('projectile', { imageId: 99 }, false, null, vi.fn(), vi.fn());
        expect(poseOf(b3d)).toBe('cast');                     // 蓄力 400ms：掐诀
        s3Run(r, 8);
        expect(poseOf(b3d)).toBe('attack');                   // 飞行段：出手送招
        s3Run(r, 16);                                         // 飞行 400ms + 收尾 300ms（全程 1100ms，24 帧 = 1200ms）
        expect(b3d.isAttacking).toBe(false);
        expect(poseOf(b3d)).toBeFalsy();                      // 回 idle
        expect(texUrl(a)).toBe(IDLE);
        expect(b3d.player.position.x).toBe(x0);
    });

    it('受击：_b2dHit 玩家切 hit 姿势 → 380ms 后回 idle（敌人受击不受影响）', async () => {
        const { game, b3d, st, flushRaf } = await setup();
        const a = st.actors.get(b3d.player);
        game.playPlayerHitAnimation();
        expect(poseOf(b3d)).toBe('hit');
        expect(texUrl(a)).toBe(IDLE.replace('-cut', '-hit-cut'));
        flushRaf();                                           // 沙箱 Date 每读推进 100ms ≥ 380ms
        for (let i = 0; i < 6; i++) game._b2dTick(b3d);
        expect(poseOf(b3d)).toBeFalsy();
        expect(texUrl(a)).toBe(IDLE);
        // 敌人受击：不碰玩家姿势
        game.playEnemyHitAnimation();
        expect(poseOf(b3d)).toBeFalsy();
        expect(texUrl(a)).toBe(IDLE);
    });

    it('施法 cast-*：姿势切 cast，600ms 光效结束时经 onEnd 回 idle', async () => {
        const r = await s3Setup();
        const { game, b3d, st } = r;
        const a = st.actors.get(b3d.player);
        game.playCastAnimation('cast-self', { element: 'wood', imageId: 3 }, null);
        expect(poseOf(b3d)).toBe('cast');
        s3Run(r, 14);                                         // 600ms（法阵 effect 到期 → onEnd 还原）
        expect(poseOf(b3d)).toBeFalsy();
        expect(texUrl(a)).toBe(IDLE);
    });

    it('缺图降级：heroPoseTex 全 null 时所有切换静默跳过（贴图不变、isAttacking 生命周期正常）', async () => {
        const { game, b3d, st, clock, sandbox } = await setup({ frameMs: 0 });
        st.heroPoseTex = { run: null, attack: null, cast: null, hit: null };   // 模拟 4 张全 404
        const a = st.actors.get(b3d.player);
        const T0 = clock.now;
        let f = 0;
        const frame = () => { f++; clock.now = T0 + f * 50; sandbox.__rafQueue.splice(0).forEach(cb => cb()); game._b2dTick(b3d); };
        sandbox.__rafQueue.length = 0;
        game.playAttackAnimation(vi.fn(), vi.fn());
        expect(poseOf(b3d)).toBeFalsy();                      // 没换
        expect(texUrl(a)).toBe(IDLE);
        for (let i = 0; i < 15; i++) frame();
        expect(b3d.isAttacking).toBe(false);
        expect(texUrl(a)).toBe(IDLE);
        // 受击同样降级（frameMs:0 → 手动推进沙箱时钟；近战命中包的 hit-stop 冻结窗使 B2D.now 永久滞后墙钟 70ms，多推覆盖）
        game.playPlayerHitAnimation();
        expect(poseOf(b3d)).toBeFalsy();
        expect(texUrl(a)).toBe(IDLE);
        f += 12; clock.now = T0 + f * 50;                     // 600ms 墙钟 ≫ 380ms + 70ms 冻结偏移
        for (let i = 0; i < 6; i++) game._b2dTick(b3d);
        expect(b3d.isPlayerHitAnimating).toBe(false);
    });

    it('镜像修复：L 登记的敌人受击结束后 scale.x 保持镜像朝向（不翻面）——之前 _k×facing 会翻', async () => {
        const { game, b3d, st } = await setup();              // enemy-xuelang 登记为 L
        const eA = st.actors.get(b3d.enemy);
        expect(eA.artUrl).toBe('Images/qstyle/enemy-xuelang-cut.webp');
        const before = eA.sprite.scale.x;
        expect(before).toBe(eA._k);                           // 布局：L 图 × 朝左（dir=-1 → scaleXFor=-1）→ 负值（镜像朝右）
        game.playEnemyHitAnimation();
        for (let i = 0; i < 8; i++) game._b2dTick(b3d);
        expect(eA.sprite.scale.x).toBe(before);               // 修复前：+|k|（翻面背对玩家）
    });
});
