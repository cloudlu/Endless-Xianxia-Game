/**
 * AutoBattleController - 自动战斗的调度与生命周期
 *
 * 职责只有两件事：
 *   1. 持有 / 清理自动战斗定时器（start / stop / isRunning）
 *   2. 每一拍读取游戏状态，交给 AutoBattlePolicy 决策；命中时调用 game.attackEnemy()
 *
 * 不直接改 UI（dock 按钮 / 弹窗由 game.js 的薄包装同步），也不写存档开关字段。
 * 是否在战斗中由 Policy 判断，因此可以安全地「在战斗外开启、进入战斗后自动生效」。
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
     */
    tick() {
        const game = this.game;
        const settings = game?.persistentState?.settings?.autoBattleSettings;
        const battle = game?.transientState?.battle;
        const playerStats = typeof game?.getActualStats === 'function'
            ? game.getActualStats()
            : game?.persistentState?.player;

        const decision = AutoBattlePolicy.decide({
            inBattle: !!(battle && battle.inBattle),
            enemy: game?.transientState?.enemy || null,
            playerStats,
            energy: game?.persistentState?.player?.energy,
            settings
        });

        if (decision.shouldAttack) {
            game.attackEnemy();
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
