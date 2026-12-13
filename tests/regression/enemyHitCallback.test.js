/**
 * 敌方攻击命中回调 回归测试
 *
 * 背景：game.js attackEnemy() 的「敌人攻击 → 碰撞回调」里，defenseConsumed 曾被声明在
 * if/else 的块作用域内、却在块外读取，导致每次敌人命中玩家都抛
 *   ReferenceError: defenseConsumed is not defined
 * 异常发生在 requestAnimationFrame 回调中，后续的事件派发与 playerDefeated() 死亡判定全部被跳过
 * （表现为：玩家永远不会被打死、战斗流程卡住）。
 *
 * 之前的测试只覆盖 mock 出来的 attackEnemy，因此无法发现真实实现里的错误。
 * 本文件直接加载真实的 game.js / battle3d.js 源码并驱动真实回调。
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { CombatEngine } from '../../src/combat/CombatEngine.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

/**
 * 加载真实的 game.js + battle3d.js，返回 EndlessCultivationGame 构造函数（不实例化）。
 * 两个文件顶层只有类声明 / 原型挂载 / 场景配置常量，没有其它副作用。
 */
function loadRealGameClass() {
    // battle3d.js 顶部的场景配置用到了 BABYLON.Color3/Color4；这里只需要它们能被构造（纯数据）
    const Color3 = class Color3 { constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; } };
    const Color4 = class Color4 { constructor(r = 0, g = 0, b = 0, a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; } };

    // 可控时钟：battle3d.js 用 Date.now() 计算动画进度，每执行一帧推进 FRAME_MS
    const clock = { now: 1700000000000 };
    const FRAME_MS = 250; // > 单帧即可越过 45% 碰撞点（动画时长 400~600ms）
    const FakeDate = class FakeDate extends Date {
        constructor(...args) {
            if (args.length === 0) super(clock.now);
            else super(...args);
        }
        static now() {
            const t = clock.now;
            clock.now += FRAME_MS; // 每次读取时间视为推进一帧
            return t;
        }
    };

    const sandbox = {
        // battle3d.js 的动画用 requestAnimationFrame；提供一个可手动触发的版本
        requestAnimationFrame: (cb) => { sandbox.__rafQueue.push(cb); return sandbox.__rafQueue.length; },
        cancelAnimationFrame: () => {},
        BABYLON: { Color3, Color4 },
        console,
        Date: FakeDate,
        Math,
        JSON,
    };
    sandbox.__clock = clock;
    sandbox.__rafQueue = [];
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;

    const context = vm.createContext(sandbox);
    // class 声明是词法绑定，不会挂到全局对象上，因此在脚本末尾显式取值
    const getGame = () => vm.runInContext('EndlessCultivationGame', context);
    vm.runInContext(readFileSync(join(ROOT, 'game.js'), 'utf8'), context, { filename: 'game.js' });
    vm.runInContext(readFileSync(join(ROOT, 'battle3d.js'), 'utf8'), context, { filename: 'battle3d.js' });

    const Game = getGame();
    return { Game, sandbox };
}

/** 创建一个带真实原型的游戏实例，并打桩所有 3D/特效/UI 相关方法 */
function createGame(Game) {
    const game = Object.create(Game.prototype);

    game.transientState = {
        battle: { inBattle: true, battleMode: 'single', selectedTargetIndex: 0 },
        enemy: { name: '测试敌人', hp: 100, maxHp: 100, attack: 30, defense: 10, accuracy: 0.9, criticalRate: 0, dodgeRate: 0, critDamage: 1.5, level: 1 },
        pets: [],
    };
    game.persistentState = {
        player: {
            name: '测试玩家', hp: 100, maxHp: 100, attack: 10, defense: 5, accuracy: 1, criticalRate: 0,
            dodgeRate: 0, critDamage: 1.5, shieldValue: 0,
            defenseActive: false, defenseBonusValue: 0, immuneNextAttack: false,
        },
    };
    game.battle3D = {
        player: { position: { x: 0, y: 0, z: 0, clone() { return { x: this.x, y: this.y, z: this.z }; } } },
        enemy: { position: { x: 0, y: 0, z: 0, clone() { return { x: this.x, y: this.y, z: this.z }; } } },
        playerStartX: 0,
        enemyStartX: 5,
        scene: {},
    };

    game.combatEngine = CombatEngine;
    game.audioSystem = { playSound: vi.fn() }; // battle3d.js 动画入口会播放音效
    game.combatContextBuilder = {
        build(g) {
            return {
                player: {
                    ...g.persistentState.player,
                    name: g.persistentState.player.name || '玩家',
                    maxHp: g.persistentState.player.maxHp,
                },
                enemy: { ...g.transientState.enemy },
                config: {},
            };
        },
    };

    const noop = () => {};
    game._beginCombatTurn = noop;
    game.addBattleLog = vi.fn();
    game.showDamage = vi.fn();
    game.showDodge = vi.fn();
    game.createAttackEffect = noop;
    game.createCriticalHitEffect = noop;
    game.createDodgeEffect = noop;
    game.createKillEffect = noop;
    game.cameraShake = noop;
    game.lightFlash = noop;
    game.removeDefenseEffect = vi.fn();
    game.playPlayerHitAnimation = vi.fn();
    game.playEnemyHitAnimation = vi.fn();
    game.createShieldBreakEffect = vi.fn();
    game.enemyDefeated = vi.fn();
    game.playerDefeated = vi.fn();
    game.updateHealthBars = vi.fn();
    game.executePetAttack = vi.fn();
    game.BABYLON = undefined; // 未走到的分支才用到

    return game;
}

/**
 * 驱动一次完整的「玩家攻击 → 敌人反击 → 碰撞回调」流程：
 *  1) 真实 playAttackAnimation 使用 requestAnimationFrame，推进到结束（玩家攻击回调 + 结束回调）
 *  2) 结束回调里调用真实 playEnemyAttackAnimation，推进到 ≥45% 触发碰撞回调（本测试的被测对象）
 */
function runOneRound(sandbox, game) {
    const errors = [];
    const origError = console.error;
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };

    try {
        game.attackEnemy();

        // 玩家攻击动画：推进直到结束回调执行（结束回调会同步调用 playEnemyAttackAnimation）
        flushRaf(sandbox);
        // 敌人攻击动画：推进到碰撞点
        flushRaf(sandbox);
    } finally {
        console.error = origError;
    }
    return errors;
}

/** 反复执行 rAF 队列直到为空；每次 Date.now() 读取都会推进一帧（见 FakeDate），因此动画会自然走到终点 */
function flushRaf(sandbox) {
    const queue = sandbox.__rafQueue;
    let guard = 0;
    while (queue.length && guard++ < 1000) {
        const cbs = queue.splice(0, queue.length);
        cbs.forEach(cb => cb());
    }
}

/** 取出「以玩家为目标」的伤害数字调用（玩家攻击敌人那一步也会调用 showDamage，目标是 enemy） */
function damageShownOnPlayer(game) {
    return game.showDamage.mock.calls
        .filter(c => c[0] === game.battle3D.player)
        .map(c => c[1]);
}

describe('敌方攻击命中回调（真实 attackEnemy 流程）', () => {
    let Game, sandbox, game;

    beforeEach(() => {
        const loaded = loadRealGameClass();
        Game = loaded.Game;
        sandbox = loaded.sandbox;
        game = createGame(Game);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test('加载到真实的 EndlessCultivationGame.attackEnemy / playEnemyAttackAnimation', () => {
        expect(typeof Game.prototype.attackEnemy).toBe('function');
        expect(typeof Game.prototype.playEnemyAttackAnimation).toBe('function');
        expect(Game.prototype.playEnemyAttackAnimation.toString()).toContain('hitCallback');
    });

    test('敌人命中玩家：不抛 ReferenceError，HP 扣减，且执行到死亡判定', () => {
        // Math.random 固定 → 玩家必命中、敌人必命中且不暴击
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(sandbox, game);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBeLessThan(hpBefore);
        // 事件派发与日志都应正常执行（异常会跳过它们）
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('对你造成了'));
        // 没死时不应该触发死亡
        expect(game.playerDefeated).not.toHaveBeenCalled();
    });

    test('敌人攻击致死：必须调用 playerDefeated()（异常曾导致该判定被跳过）', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        game.persistentState.player.hp = 1;

        const errors = runOneRound(sandbox, game);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(0);
        expect(game.playerDefeated).toHaveBeenCalledTimes(1);
    });

    test('玩家处于防御状态：减伤生效、防御被消耗、日志不重复', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        game.persistentState.player.defenseActive = true;
        game.persistentState.player.defenseBonusValue = 0.5;

        const errors = runOneRound(sandbox, game);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.defenseActive).toBe(false);
        expect(game.removeDefenseEffect).toHaveBeenCalled();

        const defenseLogs = game.addBattleLog.mock.calls
            .map(c => String(c[0]))
            .filter(t => t.includes('对你造成了'));
        // 防御日志只出现一次（引擎自身的命中日志不再叠加）
        expect(defenseLogs).toHaveLength(1);
        expect(defenseLogs[0]).toContain('防御减免50%');
    });

    test('玩家闪避：不扣血、不抛异常（闪避分支不进入 else 块，是旧声明位置的错误触发点）', () => {
        // Math.random 调用顺序：①玩家命中 ②玩家暴击 ③敌人命中(0.999*100 > hitChance → 未命中)
        const seq = [0.5, 0.5, 0.999];
        vi.spyOn(Math, 'random').mockImplementation(() => (seq.length ? seq.shift() : 0.999));
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(sandbox, game);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(hpBefore);
        expect(game.showDodge).toHaveBeenCalledWith(game.battle3D.player, '闪避！');
        // 闪避分支也必须走到日志派发（引擎的"未命中"日志）
        expect(game.addBattleLog).toHaveBeenCalled();
    });

    // ---------- 护盾吸收（曾缺失：主攻击路径无视护盾直接扣血） ----------

    test('护盾全额吸收：HP 不变、护盾按伤害扣减、不播受击动画', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        game.persistentState.player.shieldValue = 1000;
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(sandbox, game);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(hpBefore);
        expect(game.persistentState.player.shieldValue).toBeLessThan(1000);
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringMatching(/^护盾吸收了\d+点伤害！剩余护盾：/));
        expect(game.playPlayerHitAnimation).not.toHaveBeenCalled();
        expect(damageShownOnPlayer(game)).toEqual([]);
        expect(game.createShieldBreakEffect).not.toHaveBeenCalled();
    });

    test('护盾部分吸收：护盾清零、溢出伤害扣 HP、播放破碎特效', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        game.persistentState.player.shieldValue = 5; // 敌人伤害 = 30 - 5 = 25 > 5
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(sandbox, game);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.shieldValue).toBe(0);
        expect(game.persistentState.player.hp).toBeLessThan(hpBefore);
        expect(game.createShieldBreakEffect).toHaveBeenCalledTimes(1);
        expect(game.playPlayerHitAnimation).toHaveBeenCalledTimes(1);
        // 伤害数字显示的是护盾之后的实际伤害
        const shown = damageShownOnPlayer(game);
        expect(shown).toHaveLength(1);
        expect(shown[0]).toBe(hpBefore - game.persistentState.player.hp);
    });

    test('护盾 + 防御：先防御减免、再护盾吸收', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        game.persistentState.player.defenseActive = true;
        game.persistentState.player.defenseBonusValue = 0.5;
        game.persistentState.player.shieldValue = 1000;
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(sandbox, game);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(hpBefore);
        expect(game.persistentState.player.defenseActive).toBe(false);
        // 敌人伤害 25 → 防御减免 50% → 护盾应恰好吸收 12（floor(12.5)）
        expect(game.persistentState.player.shieldValue).toBe(1000 - 12);
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('防御减免50%'));
        expect(game.addBattleLog).toHaveBeenCalledWith('护盾吸收了12点伤害！剩余护盾：988');
    });
});
