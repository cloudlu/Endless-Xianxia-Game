/**
 * EnemyThreatTiers - 等级压制的感知层纯函数（balance-redesign §11，2026-12-23）
 *
 * 数值墙（§8~§10）已标定，但等级差从未被「翻译」给玩家：怪卡按战力比说「势均」
 * （归一化刻意把越级战做成势均 → 反向误导），名字牌只标 BOSS/精英，自动战斗只认颜色。
 * 本模块把「怪等级 vs 玩家等级」分档，供三处消费：
 *   - qmap.js::makeNameTag  → 名字牌换色 / ⚠ ☠ 标记（WoW 骷髅头语言）
 *   - map.js::_fillEnemyCard → 压制行「高于你 N 级 · 修为约 ×M」
 *   - AutoBattlePolicy.decideHunt → maxLevelRatio 过滤（挂机不自寻死路）
 *
 * 设计原则（§11.0）：压制感不按裸等级差，按「属性倍率」——本作前期线性（+110 级 = ×2.2）
 * 后期超线性（+100 级 = ×1.06），裸级差在海滩是真墙、在天境不存在。
 * multiplier = 怪等级标准面板 ÷ 玩家等级标准面板（与 §9.1 深度税同源），全图自适应；
 * 标准面板取不到（测试桩 / 无 realmConfig）→ 按 (怪级/玩家级) 等级比退化，行为仍可用。
 *
 * 阈值（用户定案 >1.5× 确认档）：
 *   equal   ≤1.2×  —— 名字牌原色、卡上不显示压制行（同级 / 接近同级零打扰）
 *   warning 1.2~1.5× —— 名字牌黄；卡行黄
 *   danger  >1.5×  —— 名字牌红 + ⚠；卡行红；进战斗前确认弹窗；自动战斗默认跳过
 *   skull   >2×    —— 名字牌红 + ☠；其余同 danger
 */
class EnemyThreatTiers {
    static TIER = { WARN: 1.2, DANGER: 1.5, SKULL: 2.0 };

    static KEYS = { EQUAL: 'equal', WARNING: 'warning', DANGER: 'danger', SKULL: 'skull' };

    /**
     * 等级压制档位。
     * @param {number} enemyLevel   怪等级
     * @param {number} playerLevel  玩家总等级（calculateTotalLevel）
     * @param {function} [stdAtkFn] (level) => 标准玩家 attack（standardPlayerStats 的薄包装）；缺省按等级比退化
     * @returns {{ key: 'equal'|'warning'|'danger'|'skull', multiplier: number, levelGap: number }}
     */
    static tier(enemyLevel, playerLevel, stdAtkFn) {
        const el = Math.max(1, Math.floor(Number(enemyLevel) || 1));
        const pl = Math.max(1, Math.floor(Number(playerLevel) || 1));
        const levelGap = el - pl;
        // 打低级怪不产生压制（回低级图轻松是应得的）——档位一律 equal
        if (levelGap <= 0) return { key: EnemyThreatTiers.KEYS.EQUAL, multiplier: 1, levelGap: 0 };

        let multiplier = el / pl;   // 退化：等级比
        if (typeof stdAtkFn === 'function') {
            try {
                const ea = Number(stdAtkFn(el));
                const pa = Number(stdAtkFn(pl));
                if (Number.isFinite(ea) && Number.isFinite(pa) && pa > 0) multiplier = ea / pa;
            } catch { /* 桩缺 realmConfig → 保持等级比 */ }
        }

        // 分档用原始值（1.5116 确实越线就是 danger）；显示值单独舍入到 0.1（×1.5 读作「约 1.5 倍」）
        const m = multiplier;
        const T = EnemyThreatTiers.TIER;
        const key = m > T.SKULL ? EnemyThreatTiers.KEYS.SKULL
            : m > T.DANGER ? EnemyThreatTiers.KEYS.DANGER
            : m > T.WARN ? EnemyThreatTiers.KEYS.WARNING
            : EnemyThreatTiers.KEYS.EQUAL;
        return { key, multiplier: Math.round(m * 10) / 10, levelGap };
    }

    /**
     * 名字牌视觉（makeNameTag 消费）：档位 → 文字色 + 标记后缀。
     * equal 不改色（BOSS 金 / 精英黄 / 普通白原样），danger 起一律红——压制信息优先级最高。
     * @returns {{ color: number|null, badge: string }}  color null = 保持原色；badge 拼在 Lv.N 后
     */
    static nameplateStyle(tierKey) {
        switch (tierKey) {
            case EnemyThreatTiers.KEYS.WARNING: return { color: 0xfff176, badge: '' };
            case EnemyThreatTiers.KEYS.DANGER: return { color: 0xff8a80, badge: ' ⚠' };
            case EnemyThreatTiers.KEYS.SKULL: return { color: 0xff5252, badge: ' ☠' };
            default: return { color: null, badge: '' };
        }
    }
}

// 挂载到全局（浏览器环境，同 EnemyScaling / CombatEngine 模式）
if (typeof window !== 'undefined') {
    window.EnemyThreatTiers = EnemyThreatTiers;
}

// 导出（Node/Vitest 环境）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { EnemyThreatTiers };
}
