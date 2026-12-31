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
    // 速度档 clamp 范围：下限 200ms——更快的拍会被 attackEnemy/useSkill 的连点守卫
    // （battleScene.isAttacking）静默拒绝，白转还绕过「每拍消耗 10 灵力」的平衡预设；
    // 上限 5000ms 只是防呆（弹窗档位最大 2000）。合法档位 = 弹窗三档 500/1000/2000
    static AUTO_BATTLE_INTERVAL_LIMITS = { min: 200, max: 5000 };
    static DEFAULT_INTERVAL = 1000;

    /**
     * @param {EndlessCultivationGame} game
     * @param {{ intervalMs?: number }} [options]
     */
    constructor(game, { intervalMs } = {}) {
        this.game = game;
        this.intervalMs = this.constructor._normalizeInterval(intervalMs);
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
     * 调整出拍间隔（2026-12-28 自动战斗速度调节）。
     * 运行中调用 → 热生效：重建定时器（isRunning 保持 true，已等待的时间不保留，
     * 新间隔从现在起算——「调快后立刻按新节奏出下一拍」是玩家对速度档的直觉预期）。
     * 非法值 / 类型不对 → 回落 1000 标准档；范围 clamp 到 [200, 5000]。
     * @param {number} ms
     */
    setIntervalMs(ms) {
        this.intervalMs = this.constructor._normalizeInterval(ms);
        if (this.timer !== null) {
            clearInterval(this.timer);
            this.timer = setInterval(() => {
                this.tick();
            }, this.intervalMs);
        }
    }

    /**
     * 间隔归一化：非法（非有限正数）→ 1000 标准档；范围 clamp [200, 5000] + 取整。
     * @param {*} ms
     * @returns {number}
     */
    static _normalizeInterval(ms) {
        const n = Number(ms);
        if (!Number.isFinite(n) || n <= 0) return AutoBattleController.DEFAULT_INTERVAL;
        const { min, max } = AutoBattleController.AUTO_BATTLE_INTERVAL_LIMITS;
        return Math.min(max, Math.max(min, Math.round(n)));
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
            // 动画锁看门狗（2026-12-31 切屏断链兜底）：切后台 rAF 停摆 → 锁可能挂死（登记已过期）。
            // 每拍先查一次：过期锁强制复位（_b2dCheckAnimLocks 只在「锁 = true 且超期」时动手，正常战斗零副作用）。
            // 没有该方法（老桩 / 场景未建）→ 跳过，决策照常。
            if (typeof game?._b2dCheckAnimLocks === 'function' && game.battleScene) {
                try { game._b2dCheckAnimLocks(game.battleScene); } catch (_) { /* 看门狗不挡出拍 */ }
            }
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
                enemyDefeated,
                // 技能档位输入（2026-12-28）：从 game 读装备技能快照 + 血量比；
                // game 侧没有该辅助时保持 undefined（Policy 走旧路径，零迁移）
                ...(() => {
                    const s = typeof game?._autoBattleSkillSnapshot === 'function'
                        ? game._autoBattleSkillSnapshot() : null;
                    return s ? { skills: s.skills, playerHpRatio: s.playerHpRatio } : {};
                })()
            });

            if (decision.shouldAttack) {
                // 技能档位（2026-12-28「智能技能选择 AI」）：action:'skill' → 放对应槽位技能；
                // manual:false（S2 语音设计）= 程序化调用不朗读技能名——自动战斗每秒一拍，
                // 朗读会连续 TTS 刷屏。action 缺省 'attack' → 照旧普攻（旧调用方零迁移）。
                if (decision.action === 'skill' && decision.skillType && typeof game.useSkill === 'function') {
                    game.useSkill(decision.skillType, { manual: false });
                } else {
                    game.attackEnemy();
                }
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
