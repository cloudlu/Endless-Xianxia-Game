/**
 * 动画锁看门狗 —— 切屏回来自动战斗卡死的回归测试（2026-12-31 玩家 report）
 *
 * 病灶（详见 battle2d.js「动画锁看门狗」注释块）：
 *   攻击动画 = rAF step 链，动画锁（isAttacking / isEnemyActing）只在链自然走完时复位。
 *   切后台标签页 rAF 停摆 → 链挂起；切回瞬间挂起的 hit / end 回调级联结算，任何一步抛异常
 *   → step 末尾的 requestAnimationFrame(step) 不再执行 → 锁永不复位 → 自动战斗每一拍被
 *   attackEnemy / useSkill 的连点守卫静默拒绝 → 战斗僵死，只能刷新。
 *
 * 三层防御（本文件逐层锁）：
 *   ① 看门狗：置锁登记到期时刻 → _b2dCheckAnimLocks 超期强制复位（tick 每帧 + visibilitychange 各查一次）
 *   ② 回调隔离：B2D.safeCall 包住 hit / end 回调——回调抛异常不再炸断 step 链
 *   ③ 回前台感知：game.js 的 visibilitychange 监听回前台即时查锁（源码契约）
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadBattle2d, mkGame, seedArt, setupScene } from '../utils/loadBattle2d.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (f) => readFileSync(`${ROOT}/${f}`, 'utf8');

// 建场景 + 清掉场景自身帧循环（确定性推帧，与 battle2d.test.js 同款）。
// 注意 setupScene 返回 {...env, game, b3d, st}——env 自身字段已展开在返回值上。
async function setup(opts = {}) {
    const env = loadBattle2d(opts);
    seedArt(env);
    const game = mkGame(env.Game);
    const scene = await setupScene(env, game);
    scene.sandbox.__rafQueue.length = 0;
    return scene;
}

/** 推一帧（执行当前 rAF 队列里的所有回调）——参数是沙箱（setupScene 返回值上的 sandbox 字段） */
function stepFrame(sandbox) {
    const cbs = sandbox.__rafQueue.splice(0, sandbox.__rafQueue.length);
    cbs.forEach(cb => cb());
}

describe('看门狗基础设施（lockAnimAt / unlockAnim / safeCall）', () => {
    it('lockAnimAt 登记 / unlockAnim 清除：空表时 _b2dCheckAnimLocks 零动作', async () => {
        const scene = await setup();
        const { game, b3d } = scene;
        expect(b3d._b2dState.animLocks).toEqual({});
        // 空表检查：无异常、不动锁
        expect(() => game._b2dCheckAnimLocks(b3d)).not.toThrow();
        expect(b3d.isAttacking).toBe(false);
        // 登记后可查到，清除后消失
        scene.sandbox.B2D.lockAnimAt(b3d, 'player', 1700000000000 + 5000);
        expect(b3d._b2dState.animLocks.player).toBe(1700000000000 + 5000);
        scene.sandbox.B2D.unlockAnim(b3d, 'player');
        expect(b3d._b2dState.animLocks.player).toBeUndefined();
        // 不传 key = 全清
        scene.sandbox.B2D.lockAnimAt(b3d, 'player', 0);
        scene.sandbox.B2D.lockAnimAt(b3d, 'enemy', 0);
        scene.sandbox.B2D.unlockAnim(b3d);
        expect(b3d._b2dState.animLocks).toEqual({});
    });

    it('B2D.safeCall：回调正常 → 返回值透传；回调抛异常 → 记 console.error 不抛（step 链不被炸断）', async () => {
        const scene = await setup();
        const B2D = scene.sandbox.B2D;
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(B2D.safeCall(() => 42, '测试')).toBe(42);
        expect(() => B2D.safeCall(() => { throw new Error('boom'); }, '测试')).not.toThrow();
        expect(errSpy).toHaveBeenCalledTimes(1);
        expect(errSpy.mock.calls[0][0]).toContain('测试');
        errSpy.mockRestore();
    });
});

describe('第①层：锁超时强制复位', () => {
    it('动画进行中登记未到期 → 检查不动锁；时钟越过到期时刻 → 强制复位 + 玩家归位 + 清登记', async () => {
        const { game, b3d, clock } = await setup({ frameMs: 50 });
        const hit = vi.fn(), end = vi.fn();
        const x0 = b3d.player.position.x;
        clock.now = 1700000000000;
        game.playAttackAnimation(hit, end);
        expect(b3d.isAttacking).toBe(true);
        expect(b3d._b2dState.animLocks.player).toBe(1700000000000 + 5000);
        // 冲程中断：把玩家挪离原位（模拟断链时钉在敌人身上）
        b3d.player.position.x = x0 + 100;
        // 未到期：检查是 no-op（锁还在、位置不动）
        game._b2dCheckAnimLocks(b3d);
        expect(b3d.isAttacking).toBe(true);
        expect(b3d.player.position.x).toBe(x0 + 100);
        // 越过到期时刻（5s 后）：强制复位 + 归位
        clock.now = 1700000000000 + 5001;
        game._b2dCheckAnimLocks(b3d);
        expect(b3d.isAttacking, '锁强制复位').toBe(false);
        expect(b3d.player.position.x, '冲程中断归位').toBe(x0);
        expect(b3d._b2dState.animLocks.player, '登记清除').toBeUndefined();
        // 复位后自动战斗的连点守卫放行：attackEnemy 不再被 isAttacking 拒绝（句柄形状契约）
        expect(b3d.isAttacking).toBe(false);
    });

    it('敌人锁（isEnemyActing）同样超期复位 + 归位', async () => {
        const { game, b3d, clock } = await setup({ frameMs: 50 });
        const ex0 = b3d.enemy.position.x;
        clock.now = 1700000000000;
        game.playEnemyAttackAnimation(vi.fn(), vi.fn());
        expect(b3d.isEnemyActing).toBe(true);
        b3d.enemy.position.x = ex0 + 80;
        clock.now = 1700000000000 + 5001;
        game._b2dCheckAnimLocks(b3d);
        expect(b3d.isEnemyActing, '敌人锁强制复位').toBe(false);
        expect(b3d.enemy.position.x, '敌人归位').toBe(ex0);
    });

    it('挂起的 rAF step 在锁被看门狗复位后照常走完：锁不再被旧链翻回 true', async () => {
        // 场景：断链后旧动画 step 还挂在 rAF 队列里（真机 = 切回瞬间恢复），看门狗先把锁复位了。
        // 旧 step 再跑时必须「发现自己已不是持有者」而安静收场，不得把 isAttacking 翻回 true。
        const { game, b3d, clock, sandbox } = await setup({ frameMs: 50 });
        const hit = vi.fn(), end = vi.fn();
        clock.now = 1700000000000;
        game.playAttackAnimation(hit, end);
        expect(b3d.isAttacking).toBe(true);
        // 看门狗复位（时钟越过到期时刻）
        clock.now = 1700000000000 + 5001;
        game._b2dCheckAnimLocks(b3d);
        expect(b3d.isAttacking).toBe(false);
        // 旧链恢复：走完剩余帧
        for (let f = 0; f < 12; f++) { clock.now = 1700000000000 + 5001 + 50 * (f + 1); stepFrame(sandbox); }
        expect(b3d.isAttacking, '旧链走完不得翻回 true').toBe(false);
    });
});

describe('第②层：回调异常隔离（hit / end 炸了链照常走完）', () => {
    it('hit 回调抛异常 → 不炸 step 链：end 照常触发、锁照常复位', async () => {
        const { game, b3d, clock, sandbox } = await setup({ frameMs: 50 });
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const end = vi.fn();
        clock.now = 1700000000000;
        game.playAttackAnimation(() => { throw new Error('结算炸了'); }, end);
        for (let f = 0; f < 12; f++) { clock.now = 1700000000000 + 50 * (f + 1); stepFrame(sandbox); }
        expect(end, 'end 回调照常触发（链没断）').toHaveBeenCalledTimes(1);
        expect(b3d.isAttacking, '锁照常复位').toBe(false);
        expect(errSpy, '异常被记录').toHaveBeenCalledTimes(1);
        errSpy.mockRestore();
    });

    it('end 回调抛异常 → 锁已先复位（复位在回调之前），链断也无害', async () => {
        const { game, b3d, clock, sandbox } = await setup({ frameMs: 50 });
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const hit = vi.fn();
        clock.now = 1700000000000;
        game.playAttackAnimation(hit, () => { throw new Error('反击编排炸了'); });
        for (let f = 0; f < 12; f++) { clock.now = 1700000000000 + 50 * (f + 1); stepFrame(sandbox); }
        expect(hit).toHaveBeenCalledTimes(1);
        expect(b3d.isAttacking, '锁在 end 回调之前已复位').toBe(false);
        errSpy.mockRestore();
    });
});

describe('第③层：AutoBattleController.tick 每拍查看门狗', () => {
    it('锁挂死（登记过期）时下一拍 tick 自动复位，攻击得以出手', async () => {
        // 真 battle2d 场景壳（挂死现场）+ 真 AutoBattleController
        const { loadRealGame } = await import('../utils/loadRealGame.js');
        const battle = await setup({ frameMs: 50 });
        const b3d = battle.b3d;
        const env2 = loadRealGame({ files: ['combatlogic.js', 'src/combat/AutoBattlePolicy.js', 'src/combat/AutoBattleController.js'] });
        const g2 = Object.create(env2.Game.prototype);
        g2.persistentState = { settings: { autoBattleSettings: { enabled: true, targetColors: ['green'] } }, player: { energy: 50, maxEnergy: 100, hp: 100, maxHp: 100 } };
        g2.transientState = { enemy: { attack: 5, defense: 0, maxHp: 0, isBoss: false, isElite: false, hp: 30 }, battle: { inBattle: true, battleMode: 'single', selectedTargetIndex: 0 } };
        g2.getActualStats = () => ({ attack: 20, defense: 10, maxHp: 100 });
        let fired = 0;
        g2.attackEnemy = () => { fired++; };
        g2.battleScene = b3d;   // 同一个挂死场景壳
        // 挂死现场：锁 = true、登记已过期
        b3d.isAttacking = true;
        b3d._b2dState.animLocks.player = 1700000000000;
        const controller = new env2.sandbox.AutoBattleController(g2);
        const decision = controller.tick();
        expect(b3d.isAttacking, 'tick 先复位挂死锁').toBe(false);
        expect(fired, '复位后这一拍正常出手').toBe(1);
        expect(decision.shouldAttack).toBe(true);
    });
});

describe('源码契约（防回归）', () => {
    it('game.js 绑定 visibilitychange 回前台查锁； battle2d.js 有 _b2dCheckAnimLocks', () => {
        const gameSrc = read('game.js');
        expect(gameSrc).toContain("document.addEventListener('visibilitychange', onVisibilityResume)");
        expect(gameSrc).toContain('_b2dCheckAnimLocks');
        const b2d = read('battle2d.js');
        expect(b2d).toContain('P._b2dCheckAnimLocks = function');
        // 每帧查（tick 内调用）
        expect(b2d).toContain('this._b2dCheckAnimLocks(b3d)');
    });

    it('全部 6 处玩家置锁点都有看门狗登记；敌人置锁点登记 enemy 键；解锁点清登记', () => {
        const anim = read('battle2d-anim.js');
        const lockCount = (anim.match(/isAttacking = true/g) || []).length;
        const regCount = (anim.match(/lockAnimAt\(b3d, 'player'/g) || []).length;
        expect(lockCount, '玩家置锁点数').toBe(6);
        expect(regCount, '登记数与置锁点一致').toBe(lockCount);
        expect(anim).toContain("lockAnimAt(b3d, 'enemy'");
        // 收尾解锁（isAttacking = false 后紧跟 unlockAnim）
        expect(anim).toContain("B2D.unlockAnim(b3d, 'player')");
        expect(anim).toContain("B2D.unlockAnim(b3d, 'enemy')");
        // hit / end 回调出口走 safeCall（_b2dFireHit + 各 end）
        expect(anim).toContain("B2D.safeCall(cb, 'hit 结算')");
    });

    it('replaceEnemyInBattle 换敌人时全清登记（旧登记不得误杀新动画）', () => {
        const combat = read('battle2d-combat.js');
        expect(combat).toContain('B2D.unlockAnim(b3d)');
    });
});
