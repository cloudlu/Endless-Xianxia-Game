/**
 * 回归：VIP 副本次数表覆盖全部 VIP 等级
 *
 * Bug（2026-12 评审发现）：dungeon.js getMaxAttempts 的表只列到 VIP 10，
 * VIP 11（圣者）/ 12（仙尊）走 `limits[vipLevel] || 3` 回退到 3 次/天——
 * 充了 2–3 万仙玉的最高级玩家，副本次数反而比 VIP 7 的 20 次少。
 *
 * 修复：表补齐 11/12，并改为「超出表范围取最高档」，以后再加等级也不会回退到最低档。
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

function loadDungeon() {
    const src = fs.readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');
    const ctx = { console, Math, JSON, Date, Array, Object, setTimeout, Audio: class { play() {} }, document: { getElementById: () => ({ classList: { add() {}, remove() {} } }) } };
    vm.createContext(ctx);
    vm.runInContext(src + '\nthis.DungeonSystem = DungeonSystem;', ctx, { filename: 'dungeon.js' });
    return ctx.DungeonSystem;
}

describe('DungeonSystem.getMaxAttempts', () => {
    const DungeonSystem = loadDungeon();
    const getMax = (vip) => DungeonSystem.prototype.getMaxAttempts.call({}, vip);

    it('VIP 0–12 每一级都有明确配置，且随等级单调不减', () => {
        const table = [];
        for (let v = 0; v <= 12; v++) table.push(getMax(v));
        expect(table.every(n => Number.isInteger(n) && n > 0)).toBe(true);
        for (let v = 1; v <= 12; v++) {
            expect(table[v], `VIP ${v} 不应少于 VIP ${v - 1}`).toBeGreaterThanOrEqual(table[v - 1]);
        }
    });

    it('VIP 11 / 12 不再回退到 3 次（修复前为 3）', () => {
        expect(getMax(11)).toBeGreaterThanOrEqual(20);
        expect(getMax(12)).toBeGreaterThanOrEqual(20);
    });

    it('超出表的等级取最高档，而不是最低档', () => {
        expect(getMax(13)).toBe(getMax(12));
        expect(getMax(99)).toBe(getMax(12));
    });
});
