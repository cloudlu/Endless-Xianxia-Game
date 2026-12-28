/**
 * AutoBattleController —— 自动战斗调度器 + game.js 门面
 *
 * 回归背景（2026-12）：
 *   combatlogic.js 末尾的 prototype 覆盖把 game.js 的 toggle/start/stopAutoBattle 整个盖掉，
 *   旧版读写已废弃的 settings.autoBattle、非战斗时 start 直接 return、不看 enabled / 目标颜色，
 *   导致自动战斗完全不工作。现在：
 *     - combatlogic.js 不再定义这三个方法
 *     - game.js 的门面委托给 AutoBattleController（定时器）+ AutoBattlePolicy（纯决策）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const FILES = ['combatlogic.js', 'src/combat/EnemyThreatTiers.js', 'src/combat/AutoBattlePolicy.js', 'src/combat/AutoBattleController.js'];

function mkGame(env, { inBattle = true, enabled = true, energy = 50, enemy } = {}) {
    const g = createGameInstance(env.Game);
    g.persistentState = {
        settings: {
            autoBattleSettings: {
                enabled,
                targetColors: ['green', 'yellow', 'red']
            }
        },
        player: { energy, maxEnergy: 100, hp: 100, maxHp: 100 }
    };
    g.transientState = {
        enemy: enemy || { attack: 5, defense: 0, maxHp: 0, isBoss: false, isElite: false },
        battle: { inBattle, battleMode: 'single', selectedTargetIndex: 0 }
    };
    g.getActualStats = vi.fn(() => ({ attack: 20, defense: 10, maxHp: 100 }));
    g.attackEnemy = vi.fn();
    g.syncAutoBattleDockButton = vi.fn();
    g.autoBattleController = new env.sandbox.AutoBattleController(g);
    return g;
}

describe('AutoBattleController（真实源码 + 假定时器）', () => {
    let env;

    beforeEach(() => {
        vi.useFakeTimers();
        env = loadRealGame({ files: FILES });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('tick：命中目标颜色时调用 game.attackEnemy()，并返回决策', () => {
        const g = mkGame(env);
        const decision = g.autoBattleController.tick();
        // 2026-12-28 契约更新：成功路径新增 action:'attack'（智能技能 AI 向后兼容扩展）
        expect(decision).toEqual({ shouldAttack: true, enemyColor: 'green', reason: 'target-matched', action: 'attack' });
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    it('tick：战斗外 / 开关关闭 / 灵力不足 / 目标颜色不符都不出手', () => {
        const cases = [
            mkGame(env, { inBattle: false }),
            mkGame(env, { enabled: false }),
            mkGame(env, { energy: 9 }),
            mkGame(env, { enemy: { isBoss: true } })
        ];
        for (const g of cases) {
            g.autoBattleController.tick();
            expect(g.attackEnemy).not.toHaveBeenCalled();
        }
    });

    it('start 幂等、每秒 tick 一次；stop 后不再 tick', () => {
        const g = mkGame(env);
        g.autoBattleController.start();
        g.autoBattleController.start();
        expect(g.autoBattleController.isRunning).toBe(true);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(3);

        g.autoBattleController.stop();
        expect(g.autoBattleController.isRunning).toBe(false);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(3);
    });

    it('战斗外开启：调度器持续运行，进入战斗后的下一拍自动出手', () => {
        const g = mkGame(env, { inBattle: false });
        g.autoBattleController.start();
        vi.advanceTimersByTime(2000);
        expect(g.attackEnemy).not.toHaveBeenCalled();

        g.transientState.battle.inBattle = true;
        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    // 2026-12-20 玩家 report：开自动战斗后敌人倒地了还继续攻击。
    // enemyDefeated → closeBattleModal 有 2 秒延迟，这期间 inBattle 还是 true；tick 要看真实源码的 _isSingleEnemyDefeated
    it('敌人倒地后的 2 秒关窗窗口（inBattle 仍 true）：tick 不再出手；多敌人模式不受影响', () => {
        const g = mkGame(env);
        expect(typeof g._isSingleEnemyDefeated).toBe('function');
        // 正常打：出手
        g.autoBattleController.start();
        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
        // 敌人倒地（hp ≤ 0）→ 接下来两拍都不出手，决策 reason = enemy-defeated
        g.transientState.enemy.hp = 0;
        vi.advanceTimersByTime(2000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
        expect(g.autoBattleController.tick()).toEqual({ shouldAttack: false, enemyColor: null, reason: 'enemy-defeated' });
        // 只打 _defeated 标（hp 还没扣）也同样拦
        g.transientState.enemy.hp = 50;
        g.transientState.enemy._defeated = true;
        expect(g.autoBattleController.tick().reason).toBe('enemy-defeated');
        // 多敌人模式：按目标各自 hp 结算，不拦
        g.transientState.battle.battleMode = 'multi';
        expect(g.autoBattleController.tick().shouldAttack).toBe(true);
    });

    function mkMapGame({ monsters = [], canAdvance = false, enabled = true, energy = 50, targetColors = ['green', 'yellow', 'red'], playerPos = { x: 0, z: 0 }, playerLevel = 86, maxLevelRatio } = {}) {
        const g = mkGame(env, { inBattle: false, enabled, energy });
        g.persistentState.settings.autoBattleSettings.targetColors = targetColors;
        if (maxLevelRatio !== undefined) g.persistentState.settings.autoBattleSettings.maxLevelRatio = maxLevelRatio;
        g.transientState.sceneMonsters = monsters;
        g.mapScene = { player: { position: playerPos } };
        g.canAutoHuntAdvanceChapter = vi.fn(() => canAdvance);
        g._attackTarget = vi.fn();
        g.advanceAutoHuntChapter = vi.fn();
        g.onAutoHuntIdle = vi.fn();
        // §11.1D：Controller 从 game 取玩家总等级 + 标准面板 → 传给 Policy 做 level-capped 过滤
        g.calculateTotalLevel = vi.fn(() => playerLevel);
        g.metadata = { realmConfig: null };   // null → Controller 不给 stdAtkFn,Policy 按等级比退化
        return g;
    }

    it('地图上：有目标颜色匹配的怪 → 调用 game._attackTarget(target) 走过去开战（不调 attackEnemy）', () => {
        const target = { name: '狼', attack: 5, defense: 0, maxHp: 0, position: { x: 12, z: 0 } };
        const g = mkMapGame({ monsters: [target] });
        const decision = g.autoBattleController.tick();
        expect(decision.action).toBe('hunt');
        expect(decision.target).toBe(target);
        expect(g._attackTarget).toHaveBeenCalledWith(target);
        expect(g.attackEnemy).not.toHaveBeenCalled();
        expect(g.advanceAutoHuntChapter).not.toHaveBeenCalled();
    });

    it('地图上：勾选 Boss（purple）后 Boss 会被寻怪并开战；未勾选时 Boss 被跳过', () => {
        const king = { name: '麒麟', isBoss: true, attack: 999, position: { x: 10, z: 0 } };
        const off = mkMapGame({ monsters: [king], canAdvance: true });
        expect(off.autoBattleController.tick().action).toBe('advance');
        expect(off._attackTarget).not.toHaveBeenCalled();

        const on = mkMapGame({ monsters: [king], targetColors: ['green', 'yellow', 'red', 'purple'] });
        expect(on.autoBattleController.tick()).toMatchObject({ action: 'hunt', enemyColor: 'purple', target: king });
        expect(on._attackTarget).toHaveBeenCalledWith(king);
    });

    it('地图上：没有可打目标 → 还有下一章则调 advanceAutoHuntChapter；最后一章则 onAutoHuntIdle(no-target)', () => {
        const boss = { name: '麒麟', isBoss: true, attack: 999, position: { x: 5, z: 0 } };
        const g = mkMapGame({ monsters: [boss], canAdvance: true });
        expect(g.autoBattleController.tick()).toMatchObject({ action: 'advance', reason: 'no-target-advance' });
        expect(g.advanceAutoHuntChapter).toHaveBeenCalledTimes(1);

        const last = mkMapGame({ monsters: [boss], canAdvance: false });
        expect(last.autoBattleController.tick()).toMatchObject({ action: 'idle', reason: 'no-target' });
        expect(last.advanceAutoHuntChapter).not.toHaveBeenCalled();
        expect(last.onAutoHuntIdle).toHaveBeenCalledWith('no-target');
    });

    it('战斗中不寻怪（即使 mapScene / sceneMonsters 还在）', () => {
        const target = { name: '狼', attack: 5, defense: 0, maxHp: 0, position: { x: 1, z: 0 } };
        const g = mkMapGame({ monsters: [target] });
        g.transientState.battle.inBattle = true;
        g.autoBattleController.tick();
        expect(g._attackTarget).not.toHaveBeenCalled();
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    // ---- §11.1D（2026-12-23）：等级压制上限——Controller 透传 playerLevel / stdAtkFn 给 Policy ----
    describe('§11.1D 等级上限（Controller → Policy 透传）', () => {
        it('danger/skull 的怪（等级 >1.5× 玩家级）挂机自动跳过；全超标 → advance/idle', () => {
            const far = { name: '远怪', attack: 5, defense: 0, maxHp: 0, position: { x: 3, z: 0 }, level: 186 };   // 2.16× → skull
            const ok = { name: '近怪', attack: 5, defense: 0, maxHp: 0, position: { x: 9, z: 0 }, level: 96 };    // 1.12× → equal
            const g = mkMapGame({ monsters: [far, ok] });
            const d = g.autoBattleController.tick();
            expect(d).toMatchObject({ action: 'hunt', target: ok });          // 超标的近怪被跳过
            expect(g._attackTarget).toHaveBeenCalledWith(ok);
            // 只剩超标怪：还有下一章 → advance（挂机不自寻死路，继续推进）
            const g2 = mkMapGame({ monsters: [far], canAdvance: true });
            expect(g2.autoBattleController.tick().action).toBe('advance');
            expect(g2._attackTarget).not.toHaveBeenCalled();
        });

        it('maxLevelRatio 0 = 关闭上限（checkbox 取消勾选）；老档 undefined → 默认 1.5 生效', () => {
            const danger = { name: '越级', attack: 5, defense: 0, maxHp: 0, position: { x: 1, z: 0 }, level: 160 };
            const off = mkMapGame({ monsters: [danger], maxLevelRatio: 0 });
            expect(off.autoBattleController.tick()).toMatchObject({ action: 'hunt', target: danger });
            const legacy = mkMapGame({ monsters: [danger], canAdvance: false });   // 没写 maxLevelRatio → undefined
            expect(legacy.autoBattleController.tick().action).toBe('idle');
        });
    });
});

describe('game.js 自动战斗门面（combatlogic.js 不再覆盖）', () => {
    let env;

    beforeEach(() => {
        vi.useFakeTimers();
        env = loadRealGame({ files: FILES });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('combatlogic.js 源码不再定义 toggleAutoBattle / startAutoBattle / stopAutoBattle 的 prototype 版本', () => {
        const src = readFileSync(new URL('../../combatlogic.js', import.meta.url), 'utf8');
        expect(src).not.toMatch(/prototype\.toggleAutoBattle\s*=/);
        expect(src).not.toMatch(/prototype\.startAutoBattle\s*=/);
        expect(src).not.toMatch(/prototype\.stopAutoBattle\s*=/);
        // 其它真实方法仍在：确认 combatlogic 确实加载了
        expect(src).toMatch(/prototype\.useSkill\s*=/);
    });

    it('toggleAutoBattle：读写 autoBattleSettings.enabled（不是废弃的 settings.autoBattle），并启动/停止调度器', () => {
        const g = mkGame(env, { enabled: false });
        g.persistentState.settings.autoBattle = false;
        g.persistentState.settings.autoBattleSettings.targetColors = ['green', 'yellow', 'red'];

        g.toggleAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(true);
        expect(g.persistentState.settings.autoBattle).toBe(false);
        expect(g.autoBattleController.isRunning).toBe(true);

        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);

        g.toggleAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(false);
        expect(g.autoBattleController.isRunning).toBe(false);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    it('先开启再进战斗：toggle 不因当前不在战斗而丢失开关，进战斗后自动出手', () => {
        const g = mkGame(env, { enabled: false, inBattle: false });
        g.toggleAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(true);

        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).not.toHaveBeenCalled();

        g.transientState.battle.inBattle = true;
        vi.advanceTimersByTime(1000);
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
    });

    it('stopAutoBattle：关闭 enabled（Escape 等直接调用也能停干净）并清理定时器', () => {
        const g = mkGame(env, { enabled: true });
        g.startAutoBattle();
        expect(g.autoBattleController.isRunning).toBe(true);

        g.stopAutoBattle();
        expect(g.persistentState.settings.autoBattleSettings.enabled).toBe(false);
        expect(g.autoBattleController.isRunning).toBe(false);
        vi.advanceTimersByTime(3000);
        expect(g.attackEnemy).not.toHaveBeenCalled();
    });

    it('懒初始化：实例上没有 autoBattleController 时，门面从 window.AutoBattleController 创建', () => {
        const g = mkGame(env);
        g.autoBattleController = null;
        g.startAutoBattle();
        expect(g.autoBattleController).toBeInstanceOf(env.sandbox.AutoBattleController);
        expect(g.autoBattleController.isRunning).toBe(true);
        g.autoBattleController.stop();
    });

    it('弹窗目标颜色读写包含 Boss（purple）：勾选 / 取消会同步进 autoBattleSettings.targetColors 与弹窗复选框', () => {
        const g = mkGame(env, { enabled: false });
        const box = (checked) => ({ checked, classList: { add() {}, remove() {} } });
        const els = {
            'modal-auto-battle-green': box(true),
            'modal-auto-battle-yellow': box(true),
            'modal-auto-battle-red': box(true),
            'modal-auto-battle-purple': box(false),
            'modal-toggle-auto-battle-btn': { innerHTML: '', classList: { add() {}, remove() {} } }
        };
        env.sandbox.document = { getElementById: id => els[id] || null };

        g.updateAutoBattleTargetColorsFromModal();
        expect(g.persistentState.settings.autoBattleSettings.targetColors).toEqual(['green', 'yellow', 'red']);

        els['modal-auto-battle-purple'].checked = true;
        g.updateAutoBattleTargetColorsFromModal();
        expect(g.persistentState.settings.autoBattleSettings.targetColors).toEqual(['green', 'yellow', 'red', 'purple']);

        g.syncAutoBattleSettingsToModal();
        expect(els['modal-auto-battle-purple'].checked).toBe(true);
        g.persistentState.settings.autoBattleSettings.targetColors = ['green', 'purple'];
        g.syncAutoBattleSettingsToModal();
        expect(els['modal-auto-battle-purple'].checked).toBe(true);
        expect(els['modal-auto-battle-green'].checked).toBe(true);
        expect(els['modal-auto-battle-yellow'].checked).toBe(false);
        expect(els['modal-auto-battle-red'].checked).toBe(false);
    });
});
