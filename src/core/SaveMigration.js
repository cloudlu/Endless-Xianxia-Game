/**
 * SaveMigration - 旧存档结构迁移（纯函数）
 *
 * 背包历史上出现过两种形状：
 *   A. 数组：[item, item, ...]
 *   B. 对象：{ items: [...], consumables: {...}, waypoints: [...] }
 *
 * 统一为：
 *   player.inventory   = 物品数组
 *   player.consumables = 消耗品计数对象（合成石/重铸石等）
 *   player.waypoints   = 已解锁传送点数组
 *
 * 迁移幂等：可安全在每次加载时执行，不会丢物品。
 */
class SaveMigration {
    static STARTING_WAYPOINT = 'xianxia-mountain';

    /**
     * @param {Object} player - persistentState.player
     * @returns {Object} 同一个 player 对象（就地修改）
     */
    static normalizePlayerInventory(player) {
        if (!player || typeof player !== 'object') return player;

        const raw = player.inventory;
        let items;
        let consumables;
        let waypoints;

        if (Array.isArray(raw)) {
            items = raw;
            consumables = SaveMigration._asObject(player.consumables);
            waypoints = Array.isArray(player.waypoints) ? player.waypoints : [];
        } else if (raw && typeof raw === 'object') {
            items = Array.isArray(raw.items) ? raw.items : [];
            consumables = SaveMigration._asObject(raw.consumables);
            waypoints = Array.isArray(raw.waypoints) ? raw.waypoints : [];
        } else {
            items = [];
            consumables = SaveMigration._asObject(player.consumables);
            waypoints = Array.isArray(player.waypoints) ? player.waypoints : [];
        }

        player.inventory = items;
        player.consumables = consumables;
        player.waypoints = waypoints;

        if (!waypoints.includes(SaveMigration.STARTING_WAYPOINT)) {
            waypoints.push(SaveMigration.STARTING_WAYPOINT);
        }

        return player;
    }

    static _asObject(value) {
        return (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};
    }
}

if (typeof window !== 'undefined') window.SaveMigration = SaveMigration;
if (typeof module !== 'undefined' && module.exports) module.exports = { SaveMigration };
