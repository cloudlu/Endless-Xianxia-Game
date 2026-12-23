/**
 * EnemyThreatTiers 测试（balance-redesign §11，2026-12-23）
 *
 * 压制感知档位的纯函数契约：
 *   - 阈值边界：1.2 / 1.5 / 2.0（>比较，压线值归下档）
 *   - 属性倍率制：multiplier 用标准面板比（等级比在超线性期失真），stdAtkFn 缺失 / 抛错按等级比退化
 *   - 低级怪一律 equal（不产生压制）；levelGap 与 multiplier 舍入
 */
import { describe, it, expect } from 'vitest';
import { EnemyThreatTiers } from '../../src/combat/EnemyThreatTiers.js';

describe('EnemyThreatTiers - 等级压制感知档位（§11）', () => {
    // 线性期标准面板（atk ≈ 2.9/级，不取整——取整的舍入误差会把 1.198 推过 1.2 线）
    const linearAtk = T => T * 2.9;

    it('阈值边界：≤1.2 equal / 1.2~1.5 warning / >1.5 danger / >2 skull（原始值分档，显示值舍入到 0.1）', () => {
        const tier = (el, pl) => EnemyThreatTiers.tier(el, pl, linearAtk);
        // 线性期 multiplier = el/pl（2.9 约掉）
        expect(tier(103, 86)).toMatchObject({ key: 'equal', multiplier: 1.2 });   // 1.198 → 显示 1.2
        expect(tier(105, 86).key).toBe('warning');      // 1.221 > 1.2（原始值分档）
        expect(tier(110, 86)).toMatchObject({ key: 'warning', multiplier: 1.3 }); // 1.279
        expect(tier(120, 86).key).toBe('warning');      // 1.395
        expect(tier(130, 86)).toMatchObject({ key: 'danger', multiplier: 1.5 });  // 1.512 > 1.5 → danger（显示 1.5）
        expect(tier(180, 86)).toMatchObject({ key: 'skull', multiplier: 2.1 });   // 2.093 > 2
        expect(tier(200, 86).key).toBe('skull');        // 2.33（用户场景：90 打 200）
    });

    it('超线性期用标准面板比而不是等级比：+100 级在高境界只是 equal', () => {
        // 化神期：+100 级只 ×1.06——等级差大但面板差小
        const hyperAtk = T => (T > 1900 ? 48000 : 45500);   // 1901+ 一档、1900 及以下一档（差 5.5%）
        const r = EnemyThreatTiers.tier(2000, 1900, hyperAtk);
        expect(r.key).toBe('equal');                    // 面板比 48000/45500 = 1.055 → 舍入 1.1 ≤ 1.2
        expect(r.multiplier).toBe(1.1);
        // 无 stdAtkFn → 按等级比退化（2000/1900 = 1.053 → 舍入 1.1 → equal，同结果但路径不同）
        expect(EnemyThreatTiers.tier(2000, 1900).multiplier).toBe(1.1);
    });

    it('打低级怪一律 equal（不产生压制）；levelGap 钳到 0', () => {
        const r = EnemyThreatTiers.tier(50, 86, linearAtk);
        expect(r.key).toBe('equal');
        expect(r.multiplier).toBe(1);
        expect(r.levelGap).toBe(0);
    });

    it('stdAtkFn 抛错（桩缺 realmConfig）→ 按等级比退化，不抛', () => {
        const boom = () => { throw new Error('no realmConfig'); };
        const r = EnemyThreatTiers.tier(200, 86, boom);
        expect(r.key).toBe('skull');                    // 200/86 = 2.33
        expect(r.multiplier).toBe(2.3);                 // 舍入到 0.1
        expect(r.levelGap).toBe(114);
    });

    it('非法输入钳位：等级 <1 按 1 处理', () => {
        expect(EnemyThreatTiers.tier(0, 0, linearAtk).key).toBe('equal');
        expect(EnemyThreatTiers.tier(200, -5, linearAtk).key).toBe('skull');
    });

    it('nameplateStyle：equal 原色（color null）/ warning 黄 / danger 红+⚠ / skull 红+☠', () => {
        const S = EnemyThreatTiers.nameplateStyle;
        expect(S('equal').color).toBeNull();
        expect(S('equal').badge).toBe('');
        expect(S('warning').color).toBe(0xfff176);
        expect(S('danger')).toMatchObject({ color: 0xff8a80, badge: ' ⚠' });
        expect(S('skull')).toMatchObject({ color: 0xff5252, badge: ' ☠' });
    });
});
