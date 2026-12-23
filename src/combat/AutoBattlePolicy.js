/**
 * AutoBattlePolicy - 自动战斗的纯决策规则
 *
 * 只做判定，不持有状态、不碰计时器 / DOM / 存档写入：
 *   1. 战斗内 decide()      —— 这一拍要不要普攻
 *   2. 地图上 decideHunt()  —— 这一拍打哪只怪 / 没怪可打时是否前往下一章
 *
 * 战斗内判定顺序：
 *   1. 在战斗中且自动战斗已开启
 *   2. 敌人没倒地（倒地 → 等关窗，不再出手）
 *   3. 灵力足够（>= MIN_ENERGY）
 *   4. 当前敌人颜色在 targetColors 内
 *
 * 地图寻怪判定顺序：
 *   1. 自动战斗已开启、灵力足够、在地图场景里
 *   2. 选出当前章节里颜色属于 targetColors 的最近一只活怪（hp > 0）
 *   3. 一只都没有时：还有下一章 → advance（走到右边界切章）；否则 idle
 *
 * 敌人颜色规则与原 game.js 内联逻辑保持一致：
 *   - Boss  → purple
 *   - 精英  → yellow
 *   - 普通  → 按敌我战力比：< 0.7 green，< 1.3 yellow，否则 red
 *
 * §11.1D（2026-12-23）等级上限：decideHunt 用 EnemyThreatTiers 分档（属性倍率制）。
 * 模块获取是【惰性】的（每次 decideHunt 解析 window/globalThis）——本文件保持「无 import、
 * 不依赖模块图」的原状；浏览器由 index.html 的 <script> 顺序注入 window.EnemyThreatTiers，
 * Vitest 里由测试把类挂到 globalThis（同浏览器语义）。拿不到 → 上限过滤自动关闭（老调用方兼容）。
 */
function _resolveEnemyThreatTiers() {
    if (typeof window !== 'undefined' && window.EnemyThreatTiers) return window.EnemyThreatTiers;
    if (typeof globalThis !== 'undefined' && globalThis.EnemyThreatTiers) return globalThis.EnemyThreatTiers;
    return null;
}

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
     * @param {boolean} [input.enemyDefeated]      单敌人已倒地（等关窗）→ 不再出手
     * @returns {{ shouldAttack: boolean, enemyColor: string|null, reason: string }}
     */
    static decide({ inBattle, enemy, playerStats, energy, settings, enemyDefeated = false }) {
        if (!settings || !settings.enabled) {
            return { shouldAttack: false, enemyColor: null, reason: 'disabled' };
        }
        if (!inBattle) {
            return { shouldAttack: false, enemyColor: null, reason: 'not-in-battle' };
        }
        // 敌人已倒地、正在等关窗（closeBattleModal 有 2 秒延迟）：不再出手，否则会冲到倒地的敌人身上再砍几下
        if (enemyDefeated) {
            return { shouldAttack: false, enemyColor: null, reason: 'enemy-defeated' };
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

    /**
     * 地图寻怪：从当前场景怪里选一只可自动战斗的最近目标；没有目标时决定是否前往下一章。
     *
     * §11 感知层（2026-12-23）：等级上限——danger/skull 档（属性倍率 > maxLevelRatio，默认 1.5）的怪
     * 不自动打（挂机不自寻死路）；`maxLevelRatio: 0` = 关闭上限。玩家等级 / 标准面板由 Controller 传入。
     *
     * @param {object} input
     * @param {object[]} input.monsters             transientState.sceneMonsters
     * @param {{x:number,z:number}|null} input.playerPos  mapScene.player.position
     * @param {object|null} input.playerStats       getActualStats()
     * @param {number} input.energy                 persistentState.player.energy
     * @param {object|null} input.settings          settings.autoBattleSettings
     * @param {boolean} [input.canAdvanceChapter]   当前章节后面还有没有下一章
     * @param {number} [input.playerLevel]          玩家总等级（§11 等级上限用；缺省不启用该过滤）
     * @param {function} [input.stdAtkFn]           (level)=>标准玩家 attack（属性倍率制；缺省按等级比退化）
     * @returns {{ action: 'hunt'|'advance'|'idle', reason: string, target: object|null, enemyColor: string|null }}
     */
    static decideHunt({ monsters, playerPos, playerStats, energy, settings, canAdvanceChapter = false, playerLevel = null, stdAtkFn = null }) {
        if (!settings || !settings.enabled) {
            return { action: 'idle', reason: 'disabled', target: null, enemyColor: null };
        }
        if (!(Number(energy) >= AutoBattlePolicy.MIN_ENERGY)) {
            return { action: 'idle', reason: 'insufficient-energy', target: null, enemyColor: null };
        }
        if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.z)) {
            return { action: 'idle', reason: 'no-map', target: null, enemyColor: null };
        }

        const targetColors = Array.isArray(settings.targetColors) ? settings.targetColors : [];
        // §11.1D：等级上限（属性倍率制）。undefined/缺字段 = 默认 1.5 启用（老档零迁移）；0 = 玩家显式关闭
        const cap = Number.isFinite(Number(settings.maxLevelRatio)) ? Number(settings.maxLevelRatio) : 1.5;
        const ETT = _resolveEnemyThreatTiers();
        const levelCapOn = cap > 0 && Number(playerLevel) > 0 && !!ETT;
        const tierOf = levelCapOn
            ? lv => ETT.tier(lv, playerLevel, stdAtkFn)
            : null;
        let best = null;
        for (const monster of Array.isArray(monsters) ? monsters : []) {
            if (!monster || !monster.position) continue;
            if (monster.hp !== undefined && !(Number(monster.hp) > 0)) continue;
            if (!Number.isFinite(monster.position.x) || !Number.isFinite(monster.position.z)) continue;

            const enemyColor = AutoBattlePolicy.computeEnemyColor(monster, playerStats);
            if (!targetColors.includes(enemyColor)) continue;

            if (tierOf) {
                const tier = tierOf(monster.level);
                if ((tier.key === 'danger' || tier.key === 'skull') && tier.multiplier > cap) continue;   // 超上限：挂机不打
            }

            const distance = Math.hypot(monster.position.x - playerPos.x, monster.position.z - playerPos.z);
            if (!best || distance < best.distance) best = { target: monster, enemyColor, distance };
        }

        if (best) {
            return { action: 'hunt', reason: 'target-found', target: best.target, enemyColor: best.enemyColor };
        }
        if (canAdvanceChapter) {
            return { action: 'advance', reason: 'no-target-advance', target: null, enemyColor: null };
        }
        return { action: 'idle', reason: 'no-target', target: null, enemyColor: null };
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
