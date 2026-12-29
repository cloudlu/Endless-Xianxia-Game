/**
 * battle2d 拆分契约（2026-12-29）：battle2d.js 2461 行按职责拆 3 文件，行为零变化。
 *
 * 锁四件事：
 *   1. 加载顺序契约：index.html / loadBattle2d 的文件序列里 3 文件齐全、battle2d.js 最先
 *      （B2D 命名空间由它建，fx/ui 与 anim/combat 都复用）
 *   2. 分工契约：动画系统在 battle2d-anim，多敌/副本连战编排 在 battle2d-combat，
 *      场景生命周期 / 帧循环 / 血条 / 防御特效留在主文件；rushTimeline 三件套随动画走
 *   3. 旧单体不再拥有搬走的方法（防两份实现）
 *   4. 真实行为：createBattleScene + playAttackAnimation 时序契约（hit 45% / end 100%）
 *      与多敌场景句柄形状
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadBattle2d, mkGame, seedArt, setupScene } from '../utils/loadBattle2d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = ['battle2d.js', 'battle2d-anim.js', 'battle2d-combat.js'];
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');

describe('battle2d 拆分（2026-12-29）：场景核心 + anim/combat 两模块，行为零变化', () => {
    it('index.html 加载顺序契约：3 文件齐全、battle2d.js 最先、fx/ui 在 anim 之后', () => {
        const html = read('index.html');
        const missing = FILES.filter(f => !html.includes(`src="${f}"`));
        expect(missing, '3 个文件都在 index.html').toEqual([]);
        const idx = FILES.map(f => html.indexOf(`src="${f}"`));
        expect(idx[0], 'battle2d.js 最先').toBe(Math.min(...idx));
        expect(html.indexOf('src="battle2d-fx.js"'), 'fx 在 combat 之后').toBeGreaterThan(idx[2]);
        expect(html.indexOf('src="battle2d-ui.js"'), 'ui 在 combat 之后').toBeGreaterThan(idx[2]);
    });

    it('loadBattle2d 默认清单同步：3 文件在默认序列、battle2d.js 最先、fx/ui 保持其后', () => {
        const src = read('tests/utils/loadBattle2d.js');
        const m = src.match(/for \(const f of \[([^\]]+)\]/);
        expect(m, 'loadBattle2d 的 for-of 装载行').toBeTruthy();
        const list = m[1];
        const idx = FILES.map(f => list.indexOf(`'${f}'`));
        expect(idx.every(i => i > 0), '3 文件都进 loadBattle2d 默认清单').toBe(true);
        expect(idx[0], 'battle2d.js 最先').toBe(Math.min(...idx));
        expect(list.indexOf("'battle2d-fx.js'"), 'fx 在 combat 之后').toBeGreaterThan(idx[2]);
    });

    it('分工契约：动画在 anim、多敌/连战编排 在 combat、生命周期/帧循环/血条/防御特效留主文件', () => {
        const main = read('battle2d.js');
        const anim = read('battle2d-anim.js');
        const combat = read('battle2d-combat.js');
        // 动画系统（play*Animation 全家 + 施法/motion 通道 + rushTimeline 三件套 + hit-stop/冲击包）
        for (const name of ['P.playAttackAnimation = function', 'P.playSkillAttackAnimation = function', 'P.playCastAnimation = function', 'P.playSkillAnimationByMotion = function', 'P._b2dMotionProjectile = function', 'P._b2dSlash = function', 'P._b2dMotionRushMulti = function', 'P._b2dMotionSwordRain = function', 'P.playEnemyAttackAnimation = function', 'P.playAttackAnimationToTarget = function', 'P.playDefenseAnimation = function', 'P.playPetAttackAnimation = function', 'P._b2dHitStop = function', 'P._b2dImpactPack = function', 'function rushTimeline', 'function rushStretch']) {
            expect(anim.includes(name), `anim 应有 ${name}`).toBe(true);
        }
        // 多敌/连战编排
        for (const name of ['P.createMultiEnemyBattleScene = function', 'P.replaceEnemyInBattle = function', 'P.createPetModel = function', 'P._b2dWhenReady = function', 'P._b2dRemoveActor = function', 'P.highlightTarget = function', 'P.removeEnemyModel = function']) {
            expect(combat.includes(name), `combat 应有 ${name}`).toBe(true);
        }
        // 留主文件：场景生命周期 / 帧循环 / 姿势贴图 / 受击 step / 销毁 / 血条 / 防御特效 / 锚点工具
        for (const name of ['P.createBattleScene = function', 'P._b2dLoadBg', 'P._b2dLayout', 'P._b2dAddActor', 'P._b2dAddEnemy', 'P._b2dTick', 'P._b2dHeroSwapTex', 'P._b2dStepHit', 'P._b2dDestroy', 'P.createHealthBars', 'P.updateHealthBars', 'P.createDefenseEffect', 'B2D.actorPos']) {
            expect(main.includes(name), `${name} 留主文件`).toBe(true);
        }
    });

    it('旧单体不再拥有搬走的方法（防两份实现）', () => {
        const main = read('battle2d.js');
        for (const name of ['P.playAttackAnimation', 'P.playCastAnimation', 'P.playEnemyAttackAnimation', 'P.playPetAttackAnimation', 'P.createMultiEnemyBattleScene', 'P.replaceEnemyInBattle', 'P.createPetModel']) {
            expect(main.includes(name), `主文件不应再有 ${name}`).toBe(false);
        }
    });

    it('真实行为：3 文件加载后 createBattleScene + playAttackAnimation 时序契约（hit 45% / end 100%）+ 多敌场景', async () => {
        const env = loadBattle2d({ frameMs: 50 });
        seedArt(env);
        const game = mkGame(env.Game);
        const { b3d } = await setupScene(env, game);
        expect(b3d).toBeTruthy();
        expect(b3d._b2d).toBe(true);
        // 动画：冲程时序契约（500ms 动画，hit ~45% = 225ms、end 100% = 500ms）。
        // 确定性推帧：清掉场景自身的帧循环，只跑攻击动画的 step（与 battle2d.test.js L148 同款）
        const step = () => { const cbs = env.sandbox.__rafQueue.splice(0, env.sandbox.__rafQueue.length); cbs.forEach(cb => cb()); };
        env.sandbox.__rafQueue.length = 0;
        env.clock.now = 1700000000000;   // startTime
        let hits = 0, ends = 0;
        game.playAttackAnimation(() => { hits++; }, () => { ends++; }, {});
        expect(b3d.isAttacking, '动画已启动').toBe(true);
        for (let f = 1; f <= 4; f++) { env.clock.now = 1700000000000 + 50 * (f - 1); step(); }
        expect(hits, 'hit 在 200ms 内未触发').toBe(0);
        env.clock.now = 1700000000000 + 50 * 5;   // 第 5 帧：elapsed=250ms → progress 0.5 ≥ 0.45
        step();
        expect(hits, 'hit 在 250ms 已触发').toBe(1);
        expect(ends, 'end 在 250ms 未触发').toBe(0);
        for (let f = 6; f <= 10; f++) { env.clock.now = 1700000000000 + 50 * f; step(); }
        expect(hits, 'hit 只触发一次').toBe(1);
        expect(ends, 'end 在 500ms 已触发').toBe(1);
        // 多敌：句柄形状（battleEnemies 数组 + 首敌 = enemy）——createMultiEnemyBattleScene 在 battle2d-combat.js
        const enemies = [
            { name: '狼A', id: 'a', hp: 10, maxHp: 10, position: { x: 10, z: 0, y: 0 }, level: 1, isFlying: false },
            { name: '狼B', id: 'b', hp: 10, maxHp: 10, position: { x: 10, z: 0, y: 0 }, level: 1, isFlying: false },
        ];
        game.createMultiEnemyBattleScene(enemies);
        await env.flushAll();
        const nb3d = game.battleScene;   // createMultiEnemyBattleScene 会重建场景，旧 b3d 引用失效
        expect(nb3d).toBeTruthy();
        expect(Array.isArray(nb3d.battleEnemies), '多敌数组').toBe(true);
        expect(nb3d.battleEnemies.length, '两只敌人都进场').toBe(2);
        expect(nb3d.enemy, '首敌 = enemy').toBe(nb3d.battleEnemies[0]);
    });
});
