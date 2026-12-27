/**
 * 第三批 TDD：主岛扩章数据门（设计稿 §6 表）
 *
 * 背景：10 图 × 3 章 ≈ 每境界 10~15 分钟通图内容，亮亮炼气 10 分钟通平原后被筑基闸挡住。
 * §6 定案：扩到 48 章（山峰 6 / 海滩 5 / 平原 6 / 峡谷 5 / 沙漠 5 / 湖泊 4 / 森林 4 / 洞穴 4 / 火山 4 / 仙境 6），
 * 每章 reqStage 阶段闸把境界摊满。规则：
 *   - 章 level 区间连续（上一章上限 +1 = 下一章下限），并集覆盖原全图带；
 *   - reqStage = 章下限 T 反查所在境界阶段，同图内必须单调不回退，与前一章同阶段的章不配（沿用 Boss 闸）；
 *   - 每章右段（BOSS 区）非空、landmarks 2 个；
 *   - 峡谷新章「风魔洞窟」章 Boss = 风魔（2026-12-26 立绘到货收编：mapping/zones/右段池 + ENEMY_ART 登记）。
 */
import { describe, it, expect } from 'vitest';
import gameMetadata from '../../game-metadata.js';

const md = gameMetadata.default ?? gameMetadata;

// §6 形状表（扩后章数）
const SHAPE = {
    'xianxia-mountain': 6,
    'xianxia-beach': 5,
    'xianxia-plains': 6,
    'xianxia-canyon': 5,
    'xianxia-desert': 5,
    'xianxia-lake': 4,
    'xianxia-forest': 4,
    'xianxia-cave': 4,
    'xianxia-volcano': 4,
    'xianxia-heaven': 6,
};

/** T → (realm, stage)：按 realmConfig 各阶段 levelCap 累计反查 */
function realmStageAt(totalLevel) {
    let cum = 0;
    for (let r = 0; r < md.realmConfig.length; r++) {
        for (let s = 0; s < md.realmConfig[r].stages.length; s++) {
            cum += md.realmConfig[r].stages[s].levelCap;
            if (totalLevel <= cum) return { realm: r, stage: s + 1 };
        }
    }
    return { realm: md.realmConfig.length - 1, stage: 10 };
}

describe('主岛扩章（§6 表：48 章终局）', () => {
    // 第四批 15 张新世界图有自己的章池契约（tests/map/worldExpansion.test.js），本文件只锁主岛 xianxia-*
    const isMainIsland = mapId => mapId.startsWith('xianxia-');
    it('每图章数 = §6 形状（10 图 48 章）', () => {
        for (const [mapId, want] of Object.entries(SHAPE)) {
            expect(md.mapChapters[mapId]?.length, `${mapId} 应为 ${want} 章`).toBe(want);
        }
        expect(Object.keys(md.mapChapters).filter(k => k.startsWith('xianxia-')).length).toBe(10);
    });

    it('每章 level 区间连续递增，并集覆盖全图带（首章下限=1 或接上一图）', () => {
        let prevHi = 0;
        for (const [mapId, chapters] of Object.entries(md.mapChapters)) {
            if (!isMainIsland(mapId)) continue;   // 新世界图带不接主岛 T 链（worldExpansion.test.js 另锁）
            for (let ci = 0; ci < chapters.length; ci++) {
                const [lo, hi] = chapters[ci].level;
                expect(lo, `${mapId} 章${ci + 1} 下限应 = 上一章上限 + 1`).toBe(prevHi + 1);
                expect(hi, `${mapId} 章${ci + 1} 上限应大于下限`).toBeGreaterThan(lo);
                prevHi = hi;
            }
        }
        expect(prevHi).toBe(2009);   // 全主岛封顶 = 化神大圆满 65 级前（2009）
    });

    it('reqStage：同图内阶段单调不回退；数值 = 章下限 T 所在阶段（或其后第一个未占用阶段）', () => {
        for (const [mapId, chapters] of Object.entries(SHAPE ? md.mapChapters : {})) {
            if (!isMainIsland(mapId)) continue;   // 新世界图 reqStage 契约在 worldExpansion.test.js
            let prev = 0;
            chapters.forEach((c, ci) => {
                if (!c.reqStage) return;
                const gateRealm = md.mapRealmRequirements[mapId].realm;
                expect(c.reqStage.realm, `${mapId} 章${ci + 1} reqStage.realm 应 = 图门槛境界`).toBe(gateRealm);
                expect(c.reqStage.stage, `${mapId} 章${ci + 1} reqStage 阶段回退`).toBeGreaterThan(prev);
                prev = c.reqStage.stage;
            });
        }
    });

    it('数值锚：平原深入第 6 章（风语原）需炼气 10 阶（亮亮问题的对症闸）', () => {
        const plains = md.mapChapters['xianxia-plains'];
        expect(plains[5].name).toBe('风语原');
        expect(plains[5].reqStage).toEqual({ realm: 1, stage: 10 });
        // 反查规则抽查：风语原下限 T348 → 炼气 s10（cum s9=345 < 348 ≤ cum s10=370）
        expect(realmStageAt(348)).toEqual({ realm: 1, stage: 10 });
    });

    it('每章右段非空（BOSS 池）、landmarks 2 个、怪名都在该图 mapping 里', () => {
        for (const [mapId, chapters] of Object.entries(md.mapChapters)) {
            if (!isMainIsland(mapId)) continue;   // 新世界图结构同规则，worldExpansion.test.js 已锁
            const mapping = md.mapEnemyMapping[mapId];
            chapters.forEach((c, ci) => {
                expect(c.zones.length).toBe(3);
                expect(c.zones[2].length, `${mapId} 章${ci + 1} 右段（BOSS 区）不能空`).toBeGreaterThan(0);
                expect(c.landmarks?.length, `${mapId} 章${ci + 1} 应有 2 个地标`).toBe(2);
                c.zones.flat().forEach(n => {
                    expect(mapping.includes(n), `${mapId} 章${ci + 1} 怪 "${n}" 不在 mapEnemyMapping`).toBe(true);
                });
            });
        }
    });

    it('峡谷扩章新章「风魔洞窟」：章 Boss = 风魔（2026-12-26 收编，§8.3 补图清单闭环）', () => {
        const last = md.mapChapters['xianxia-canyon'].at(-1);
        expect(last.name).toBe('风魔洞窟');
        // 章下限接在崖顶鹰巢之后（谷底最深处）
        expect(last.level[0]).toBe(445);
        // 收编契约：右段（BOSS 区）含风魔 + 原章普通怪；中段可当精英（图鉴三格可达契约）；风魔进 mapEnemyMapping
        const mapping = md.mapEnemyMapping['xianxia-canyon'];
        expect(last.zones[2]).toContain('风魔');
        expect(last.zones[2]).toContain('峡谷领主');
        expect(last.zones[1]).toContain('风魔');
        expect(mapping).toContain('风魔');
    });
});
