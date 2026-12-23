/**
 * AutoBattleController - 自动战斗的调度与生命周期
 *
 * 职责只有两件事：
 *   1. 持有 / 清理自动战斗定时器（start / stop / isRunning）
 *   2. 每一拍读取游戏状态，交给 AutoBattlePolicy 决策；命中时执行：
 *      - 战斗内：game.attackEnemy()
 *      - 地图上：game._attackTarget(target)（走到怪旁边并进战斗）
 *      - 本图无目标且还有下一章：game.advanceAutoHuntChapter()（走到右边界切章）
 *
 * 不直接改 UI（顶部自动按钮 / 弹窗由 game.js 的薄包装同步），也不写存档开关字段。
 */
class AutoBattleController {
    /**
     * @param {EndlessCultivationGame} game
     * @param {{ intervalMs?: number }} [options]
     */
    constructor(game, { intervalMs = 1000 } = {}) {
        this.game = game;
        this.intervalMs = intervalMs;
        this.timer = null;
    }

    get isRunning() {
        return this.timer !== null;
    }

    start() {
        if (this.timer !== null) return;
        this.timer = setInterval(() => {
            this.tick();
        }, this.intervalMs);
    }

    stop() {
        if (this.timer !== null) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    /**
     * 执行一拍决策。返回 Policy 的决策结果，便于测试与调试。
     * 战斗内返回 decide() 的结果；地图上返回 decideHunt() 的结果。
     */
    tick() {
        const game = this.game;
        const settings = game?.persistentState?.settings?.autoBattleSettings;
        const battle = game?.transientState?.battle;
        const playerStats = typeof game?.getActualStats === 'function'
            ? game.getActualStats()
            : game?.persistentState?.player;

        if (battle && battle.inBattle) {
            // 单敌人已倒地（等 closeBattleModal 关窗的 2 秒里）：这一拍不出手
            const enemyDefeated = typeof game?._isSingleEnemyDefeated === 'function'
                ? game._isSingleEnemyDefeated()
                : false;
            const decision = AutoBattlePolicy.decide({
                inBattle: true,
                enemy: game?.transientState?.enemy || null,
                playerStats,
                energy: game?.persistentState?.player?.energy,
                settings,
                enemyDefeated
            });

            if (decision.shouldAttack) {
                game.attackEnemy();
            }
            return decision;
        }

        const decision = AutoBattlePolicy.decideHunt({
            monsters: game?.transientState?.sceneMonsters || [],
            playerPos: game?.mapScene?.player?.position || null,
            playerStats,
            energy: game?.persistentState?.player?.energy,
            settings,
            canAdvanceChapter: typeof game?.canAutoHuntAdvanceChapter === 'function'
                ? game.canAutoHuntAdvanceChapter()
                : false,
            // §11.1D 等级上限（2026-12-23）：玩家总等级 + 标准面板（属性倍率制，全图自适应）
            playerLevel: typeof game?.calculateTotalLevel === 'function'
                ? (() => { try { return game.calculateTotalLevel(); } catch { return null; } })()
                : null,
            stdAtkFn: (game?.metadata?.realmConfig && window.EnemyScaling)
                ? T => window.EnemyScaling.standardPlayerStats(T, game.metadata.realmConfig).attack
                : null
        });

        if (decision.action === 'hunt') {
            if (typeof game._attackTarget === 'function') game._attackTarget(decision.target);
        } else if (decision.action === 'advance') {
            if (typeof game.advanceAutoHuntChapter === 'function') game.advanceAutoHuntChapter();
        } else if (typeof game.onAutoHuntIdle === 'function') {
            game.onAutoHuntIdle(decision.reason);
        }
        return decision;
    }
}

// 挂载到全局（浏览器环境）
if (typeof window !== 'undefined') {
    window.AutoBattleController = AutoBattleController;
}

// 导出（Node/Vitest 环境）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AutoBattleController };
}
