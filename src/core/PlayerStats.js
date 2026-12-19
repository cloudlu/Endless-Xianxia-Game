/**
 * PlayerStats - 存档里的累计统计（纯函数，就地修改 persistentState.playerStats）
 *
 * 字段：
 *   created      账号创建时刻（毫秒，服务器对齐后的 getServerNow()）；老存档为 0 = 未知
 *   playSeconds  累计在线秒数（每次保存把上一段累加进来）
 *   kills        累计击杀数（battle:victory 一次 = 1）
 *
 * 用途：存档漏斗分析（scripts/analysis/funnel.mjs）——「第二张图解锁到底卡在哪」
 * 需要每个号的时间轴，以前存档里没有任何时间戳和击杀数，只能靠估算。
 *
 * 客户端写、客户端存：只做统计，不做反作弊（可被改，不用于排行榜 / 校验）。
 */
class PlayerStats {
    static FIELDS = ['created', 'playSeconds', 'kills'];

    /** 老存档 / 坏值兜底：缺字段补 0，非法值（负 / NaN / 非数字）回退 0，小数向下取整。幂等。 */
    static ensure(persistentState) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;
        if (!persistentState.playerStats || typeof persistentState.playerStats !== 'object') {
            persistentState.playerStats = {};
        }
        const ps = persistentState.playerStats;
        for (const k of PlayerStats.FIELDS) {
            const v = ps[k];
            ps[k] = (typeof v === 'number' && Number.isFinite(v) && v > 0) ? Math.floor(v) : 0;
        }
        return persistentState;
    }

    /** 新号：创建时刻 = 服务器对齐后的 now */
    static initialize(persistentState, now) {
        PlayerStats.ensure(persistentState);
        persistentState.playerStats.created = (typeof now === 'number' && Number.isFinite(now) && now > 0) ? Math.floor(now) : 0;
        return persistentState;
    }

    static addKill(persistentState) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;
        PlayerStats.ensure(persistentState);
        persistentState.playerStats.kills += 1;
        return persistentState;
    }

    /** @param {number} seconds 本段在线秒数（可带小数，累加时向下取整到秒） */
    static addPlaySeconds(persistentState, seconds) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;
        if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return persistentState;
        PlayerStats.ensure(persistentState);
        persistentState.playerStats.playSeconds += Math.floor(seconds);
        return persistentState;
    }

    /** 账号存在了多久（毫秒）；老存档 created = 0 → null（未知） */
    static sinceCreated(persistentState, now) {
        const ps = persistentState && persistentState.playerStats;
        if (!ps || !ps.created) return null;
        return Math.max(0, now - ps.created);
    }

    /**
     * 漏斗脚本用的聚合字段
     * @param {Object} persistentState
     * @param {number} now
     * @param {number} [totalLevel] 总等级（由 game.calculateTotalLevel 算；脚本离线复算同一公式）
     */
    static summary(persistentState, now, totalLevel = null) {
        PlayerStats.ensure(persistentState);
        const ps = persistentState.playerStats;
        const realm = (persistentState.player && persistentState.player.realm) || {};
        return {
            created: ps.created,
            sinceCreatedMs: PlayerStats.sinceCreated(persistentState, now),
            playSeconds: ps.playSeconds,
            playHours: Math.round(ps.playSeconds / 360) / 10,   // 一位小数：3661s → 1.0h
            kills: ps.kills,
            realm: realm.currentRealm ?? 0,
            stage: realm.currentStage ?? 1,
            level: realm.currentLevel ?? 1,
            totalLevel
        };
    }
}

if (typeof window !== 'undefined') window.PlayerStats = PlayerStats;
if (typeof module !== 'undefined' && module.exports) module.exports = { PlayerStats };
