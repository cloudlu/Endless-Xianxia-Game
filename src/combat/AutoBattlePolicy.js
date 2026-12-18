/**
 * AutoBattlePolicy - 自动战斗的纯决策规则
 *
 * 只做判定，不持有状态、不碰计时器 / DOM / 存档写入：
 *   输入当前战斗上下文 + autoBattleSettings，输出「这一拍要不要普攻」。
 *
 * 判定顺序：
 *   1. 在战斗中且自动战斗已开启
 *   2. 灵力足够（>= MIN_ENERGY）
 *   3. 当前敌人颜色在 targetColors 内
 *
 * 敌人颜色规则与原 game.js 内联逻辑保持一致：
 *   - Boss  → purple（弹窗没有 purple 选项，因此默认不会被自动攻击）
 *   - 精英  → yellow
 *   - 普通  → 按敌我战力比：< 0.7 green，< 1.3 yellow，否则 red
 */
class AutoBattlePolicy {
    /** 每次自动普攻的最低灵力要求（与原实现一致） */
    static MIN_ENERGY = 10;

    static ENEMY_POWER = { attack: 2, defense: 1.5, maxHp: 0.1 };
    static GREEN_RATIO = 0.7;
    static YELLOW_RATIO = 1.3;

    /**
     * 把敌人归类为颜色标签
     * @param {object|null} enemy
     * @param {object|null} playerStats getActualStats() 的结果
     * @returns {'purple'|'yellow'|'green'|'red'}
     */
    static computeEnemyColor(enemy, playerStats) {
        if (!enemy) return 'red';
        if (enemy.isBoss) return 'purple';
        if (enemy.isElite) return 'yellow';

        const enemyPower =
            (Number(enemy.attack) || 0) * AutoBattlePolicy.ENEMY_POWER.attack +
            (Number(enemy.defense) || 0) * AutoBattlePolicy.ENEMY_POWER.defense +
            (Number(enemy.maxHp) || 0) * AutoBattlePolicy.ENEMY_POWER.maxHp;
        const playerPower = playerStats
            ? (Number(playerStats.attack) || 0) * AutoBattlePolicy.ENEMY_POWER.attack +
              (Number(playerStats.defense) || 0) * AutoBattlePolicy.ENEMY_POWER.defense +
              (Number(playerStats.maxHp) || 0) * AutoBattlePolicy.ENEMY_POWER.maxHp
            : 0;

        if (playerPower <= 0) return 'red';

        const powerRatio = enemyPower / playerPower;
        if (powerRatio < AutoBattlePolicy.GREEN_RATIO) return 'green';
        if (powerRatio < AutoBattlePolicy.YELLOW_RATIO) return 'yellow';
        return 'red';
    }

    /**
     * @param {object} input
     * @param {boolean} input.inBattle
     * @param {object|null} input.enemy            transientState.enemy
     * @param {object|null} input.playerStats      getActualStats()
     * @param {number} input.energy                persistentState.player.energy
     * @param {object|null} input.settings         settings.autoBattleSettings
     * @returns {{ shouldAttack: boolean, enemyColor: string|null, reason: string }}
     */
    static decide({ inBattle, enemy, playerStats, energy, settings }) {
        if (!settings || !settings.enabled) {
            return { shouldAttack: false, enemyColor: null, reason: 'disabled' };
        }
        if (!inBattle) {
            return { shouldAttack: false, enemyColor: null, reason: 'not-in-battle' };
        }
        if (!(Number(energy) >= AutoBattlePolicy.MIN_ENERGY)) {
            return { shouldAttack: false, enemyColor: null, reason: 'insufficient-energy' };
        }

        const enemyColor = AutoBattlePolicy.computeEnemyColor(enemy, playerStats);
        const targetColors = Array.isArray(settings.targetColors) ? settings.targetColors : [];
        if (!targetColors.includes(enemyColor)) {
            return { shouldAttack: false, enemyColor, reason: 'color-not-targeted' };
        }

        return { shouldAttack: true, enemyColor, reason: 'target-matched' };
    }
}

// 挂载到全局（浏览器环境）
if (typeof window !== 'undefined') {
    window.AutoBattlePolicy = AutoBattlePolicy;
}

// 导出（Node/Vitest 环境）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AutoBattlePolicy };
}
