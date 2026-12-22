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
 * 本文件直接加载真实的 game.js / battle2d.js 源码并驱动真实回调。
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import { EventManager } from '../../src/core/EventManager.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

/** 创建一个带真实原型的游戏实例，并打桩所有特效/UI 相关方法（战斗壳用最小 stub） */
function createGame(Game, sandbox) {
    const game = createGameInstance(Game);
    // S1 音效：表现层事件（battle:dodge-success / battle:shield-break / battle:kill）由 attackEnemy 流程发出
    const eventManager = new EventManager();
    sandbox.eventManager = eventManager;
    game.__events = eventManager;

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
    // 最小战斗壳：battle2d 的攻击动画只读写 shell.position.x / shell.rotation.z（和原 battle3d 一致）
    game.battleScene = {
        player: { position: { x: 0, y: 0, z: 0, clone() { return { x: this.x, y: this.y, z: this.z }; } }, rotation: { x: 0, y: 0, z: 0 } },
        enemy: { position: { x: 5, y: 0, z: 0, clone() { return { x: this.x, y: this.y, z: this.z }; } }, rotation: { x: 0, y: 0, z: 0 } },
        playerStartX: 0,
        enemyStartX: 5,
        scene: {},
    };

    game.combatEngine = CombatEngine;
    game.audioSystem = { playSound: vi.fn() }; // battle2d.js 动画入口会播放音效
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
    game.createDodgeEffect = vi.fn();
    game.createKillEffect = vi.fn();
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

    return game;
}

/**
 * 驱动一次完整的「玩家攻击 → 敌人反击 → 碰撞回调」流程：
 *  1) 真实 playAttackAnimation 使用 requestAnimationFrame，推进到结束（玩家攻击回调 + 结束回调）
 *  2) 结束回调里调用真实 playEnemyAttackAnimation，推进到 ≥45% 触发碰撞回调（本测试的被测对象）
 */
function runOneRound(game, flushRaf) {
    const errors = [];
    const origError = console.error;
    console.error = (...args) => { errors.push(args.map(String).join(' ')); };

    try {
        game.attackEnemy();

        // 玩家攻击动画：推进直到结束回调执行（结束回调会同步调用 playEnemyAttackAnimation）
        flushRaf();
        // 敌人攻击动画：推进到碰撞点
        flushRaf();
    } finally {
        console.error = origError;
    }
    return errors;
}

/** 取出「以玩家为目标」的伤害数字调用（玩家攻击敌人那一步也会调用 showDamage，目标是 enemy） */
function damageShownOnPlayer(game) {
    return game.showDamage.mock.calls
        .filter(c => c[0] === game.battleScene.player)
        .map(c => c[1]);
}

/** 取出战斗日志里描述「敌人这一击」的行（game.js 手写的 + 引擎生成的都算） */
function enemyHitLogs(game) {
    return game.addBattleLog.mock.calls
        .map(c => String(c[0]))
        .filter(t => /对你造成|你受到.*伤害|被你闪避/.test(t));
}

describe('敌方攻击命中回调（真实 attackEnemy 流程）', () => {
    let Game, game, flushRaf;

    beforeEach(() => {
        // combatlogic.js：emitBattleFxEvent（S1 表现层事件）定义在那里，game.js 的 attackEnemy 运行时调用
        const loaded = loadRealGame({ frameMs: 250, files: ['combatlogic.js'] });
        Game = loaded.Game;
        flushRaf = loaded.flushRaf;
        game = createGame(Game, loaded.sandbox);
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
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(game, flushRaf);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBeLessThan(hpBefore);
        // 事件派发与日志都应正常执行（异常会跳过它们）
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('对你造成了'));
        // 没死时不应该触发死亡
        expect(game.playerDefeated).not.toHaveBeenCalled();
    });

    test('普攻命中：战斗日志里这一击只记一行（引擎日志不再叠加）', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        const hpBefore = game.persistentState.player.hp;

        runOneRound(game, flushRaf);

        const hitLogs = enemyHitLogs(game);
        expect(hitLogs).toHaveLength(1);
        // 数值是实际扣掉的 HP
        expect(hitLogs[0]).toContain(`对你造成了${hpBefore - game.persistentState.player.hp}点伤害`);
    });

    test('暴击命中：只记一行，且带暴击标记', () => {
        // 夹具默认敌人 criticalRate=0（永不暴击），这里显式打开
        game.transientState.enemy.criticalRate = 0.5;
        game.transientState.enemy.critDamage = 1.5;
        // Math.random 固定 0.49 → 敌人命中(49 < 90)且暴击(49 < 50)；0.5 会卡在 50<50 的边界上不暴击
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.49);

        runOneRound(game, flushRaf);

        const hitLogs = enemyHitLogs(game);
        expect(hitLogs).toHaveLength(1);
        expect(hitLogs[0]).toContain('暴击');
    });

    test('S7 玩家普攻暴击：crit 透传表现层（playAttackAnimation 第三参），未暴击为 false', () => {
        const orig = Game.prototype.playAttackAnimation;
        const seen = [];
        const spy = vi.spyOn(game, 'playAttackAnimation').mockImplementation(function (...args) {
            seen.push(args[2]);
            return orig.apply(this, args);
        });

        // 暴击一击：玩家 criticalRate 打开 + rng 0.49（< 0.5 → 暴击；accuracy=1 必命中）
        game.persistentState.player.criticalRate = 0.5;
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.49);
        runOneRound(game, flushRaf);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(seen[0]).toEqual({ crit: true });

        // 对照：rng 0.5 不暴击 → opts.crit = false（不是 undefined——表现层靠全等判断）
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        runOneRound(game, flushRaf);
        expect(seen[1]).toEqual({ crit: false });
    });

    test('敌人攻击致死：必须调用 playerDefeated()（异常曾导致该判定被跳过）', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        game.persistentState.player.hp = 1;

        const errors = runOneRound(game, flushRaf);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(0);
        expect(game.playerDefeated).toHaveBeenCalledTimes(1);
    });

    test('玩家处于防御状态：减伤生效、防御被消耗、日志不重复', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        game.persistentState.player.defenseActive = true;
        game.persistentState.player.defenseBonusValue = 0.5;

        const errors = runOneRound(game, flushRaf);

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
        vi.spyOn(CombatEngine, 'rng').mockImplementation(() => (seq.length ? seq.shift() : 0.999));
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(game, flushRaf);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(hpBefore);
        expect(game.showDodge).toHaveBeenCalledWith(game.battleScene.player, '闪避！');
        // 闪避分支也必须走到日志（game.js 自己写，引擎日志不再叠加）
        const hitLogs = enemyHitLogs(game);
        expect(hitLogs).toHaveLength(1);
        expect(hitLogs[0]).toBe(`${game.transientState.enemy.name}的攻击被你闪避了`);
    });

    // ---------- 护盾吸收（曾缺失：主攻击路径无视护盾直接扣血） ----------

    test('护盾全额吸收：HP 不变、护盾按伤害扣减、不播受击动画', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        game.persistentState.player.shieldValue = 1000;
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(game, flushRaf);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(hpBefore);
        expect(game.persistentState.player.shieldValue).toBeLessThan(1000);
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringMatching(/^护盾吸收了\d+点伤害！剩余护盾：/));
        expect(game.playPlayerHitAnimation).not.toHaveBeenCalled();
        expect(damageShownOnPlayer(game)).toEqual([]);
        expect(game.createShieldBreakEffect).not.toHaveBeenCalled();
    });

    test('护盾部分吸收：护盾清零、溢出伤害扣 HP、播放破碎特效', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        game.persistentState.player.shieldValue = 5; // 敌人伤害 = 30 - 5 = 25 > 5
        const hpBefore = game.persistentState.player.hp;
        const brk = vi.fn();
        game.__events.on('battle:shield-break', brk);

        const errors = runOneRound(game, flushRaf);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.shieldValue).toBe(0);
        expect(game.persistentState.player.hp).toBeLessThan(hpBefore);
        expect(game.createShieldBreakEffect).toHaveBeenCalledTimes(1);
        expect(game.playPlayerHitAnimation).toHaveBeenCalledTimes(1);
        // S1：护盾破碎音效事件（AudioManager → shield-break-sound），与特效同点发出
        expect(brk).toHaveBeenCalledTimes(1);
        expect(brk.mock.calls[0][0].data).toMatchObject({ x: 0, y: 1 });
        // 伤害数字显示的是护盾之后的实际伤害
        const shown = damageShownOnPlayer(game);
        expect(shown).toHaveLength(1);
        expect(shown[0]).toBe(hpBefore - game.persistentState.player.hp);
    });

    test('S1 普攻击杀：发 battle:kill（与 createKillEffect 同点，带敌人躯干坐标）', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        game.transientState.enemy.hp = 1;                  // 玩家 atk 10 − def 5 = 5 > 1
        const kill = vi.fn();
        game.__events.on('battle:kill', kill);

        runOneRound(game, flushRaf);

        expect(game.enemyDefeated).toHaveBeenCalledTimes(1);
        expect(game.createKillEffect).toHaveBeenCalledTimes(1);
        expect(kill).toHaveBeenCalledTimes(1);
        expect(kill.mock.calls[0][0].data).toMatchObject({ x: 5, y: 1 });
    });

    test('S1 普攻被敌人闪避：发 battle:dodge-success（不是 battle:dodge——那是闪避姿态技能事件）', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        game.transientState.enemy.dodgeRate = 1;           // 0.5 < 1 → 必闪
        const dodgeOk = vi.fn(), dodgePose = vi.fn();
        game.__events.on('battle:dodge-success', dodgeOk);
        game.__events.on('battle:dodge', dodgePose);

        runOneRound(game, flushRaf);

        expect(game.showDodge).toHaveBeenCalledWith(game.battleScene.enemy, '闪避！');
        expect(game.createDodgeEffect).toHaveBeenCalledTimes(1);
        expect(dodgeOk).toHaveBeenCalledTimes(1);
        expect(dodgePose).not.toHaveBeenCalled();
    });

    test('护盾 + 防御：先防御减免、再护盾吸收', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        game.persistentState.player.defenseActive = true;
        game.persistentState.player.defenseBonusValue = 0.5;
        game.persistentState.player.shieldValue = 1000;
        const hpBefore = game.persistentState.player.hp;

        const errors = runOneRound(game, flushRaf);

        expect(errors).toEqual([]);
        expect(game.persistentState.player.hp).toBe(hpBefore);
        expect(game.persistentState.player.defenseActive).toBe(false);
        // 敌人 atk 30 vs 玩家 def 5 → damage() = floor(900/40) = 22（旧减法公式是 25）→ 防御减免 50% → 护盾吸收 floor(11)
        expect(game.persistentState.player.shieldValue).toBe(1000 - 11);
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('防御减免50%'));
        expect(game.addBattleLog).toHaveBeenCalledWith('护盾吸收了11点伤害！剩余护盾：989');
    });
});

/**
 * 2026-12-20 玩家 report：开启自动战斗后，敌人倒地后还继续攻击。
 *
 * 根因：enemyDefeated() 结算完后 closeBattleModal 有 2 秒延迟（看倒地动画），这期间
 * transientState.battle.inBattle 仍是 true；AutoBattleController 每 1 秒 tick 一次，
 * 只看 inBattle → 又调 attackEnemy() → 玩家冲到倒地的敌人身上再砍。
 * 修复：attackEnemy() 入口 + AutoBattleController.tick() 都看 game._isSingleEnemyDefeated()。
 */
describe('敌人倒地后不再出手（真实 attackEnemy 流程）', () => {
    let Game, game, flushRaf;

    beforeEach(() => {
        const loaded = loadRealGame({ frameMs: 250, files: ['combatlogic.js'] });
        Game = loaded.Game;
        flushRaf = loaded.flushRaf;
        game = createGame(Game, loaded.sandbox);
        // 这一节要跑真实的 enemyDefeated 流程，不要 mock
        delete game.enemyDefeated;
        game.showEnemyDefeatedAnimation = vi.fn();
        game.checkLevelUp = vi.fn();
        game.getActualStats = () => ({ maxHp: 100 });
        game.persistentState.resources = { herbs: 0, iron: 0, spiritStones: 0, breakthroughStones: 0 };
        game.persistentState.player.exp = 0;
        game.persistentState.player.energy = 100;
        game.persistentState.player.maxEnergy = 100;
        game.equipmentSystem = { generateEquipmentDrop: vi.fn(() => null) };
        game.metadata = {};                                   // 无 breakthroughDropRates → 跳过突破石掉落
        game.closeBattleModal = vi.fn();
    });

    test('一击击杀 → enemyDefeated 发一次 battle:victory；之后 2 秒窗口内再 attackEnemy（自动战斗 tick）不出手', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        const victories = [];
        game.__events.on('battle:victory', (e) => victories.push(e.data));
        game.transientState.enemy.hp = 1;                       // 一刀死
        game.persistentState.player.attack = 1000;

        runOneRound(game, flushRaf);                            // 第一刀：击杀
        expect(victories).toHaveLength(1);
        expect(game.transientState.battle.inBattle).toBe(true); // closeBattleModal 还没跑（2 秒延迟）
        expect(game.transientState.enemy.hp).toBeLessThanOrEqual(0);

        // 自动战斗 tick 在窗口内连砍 3 刀：都不该出手（没有攻击动画、没有伤害数字、没有第二次 victory）
        game.showDamage.mockClear();
        game.audioSystem.playSound.mockClear();
        runOneRound(game, flushRaf);
        runOneRound(game, flushRaf);
        runOneRound(game, flushRaf);
        expect(victories).toHaveLength(1);
        expect(game.showDamage).not.toHaveBeenCalled();
        expect(game.audioSystem.playSound).not.toHaveBeenCalled();
        expect(game.addBattleLog).not.toHaveBeenCalledWith('只有在战斗模式中才能使用普通攻击！');
    });

    test('_defeated 标已打但 hp 还没扣到 0（极端时序）→ 同样不出手；多敌人模式不拦', () => {
        game.transientState.enemy._defeated = true;
        runOneRound(game, flushRaf);
        expect(game.showDamage).not.toHaveBeenCalled();
        game.transientState.battle.battleMode = 'multi';
        expect(() => game.attackEnemy()).not.toThrow();
    });
});
