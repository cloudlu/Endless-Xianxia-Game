/**
 * battle2d-fx.js —— 2D 战斗特效（刀光 / 暴击 / 技能爆发 / 治疗 / 闪避 / 击杀 / 护盾破裂；抖屏 / 闪光）
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。2026-12-16 从 battle2d.test.js 拆出。
 *
 * battle2d-fx.js 全部用 PIXI.Graphics 程序化绘制，推进到 battleScene._b2dState.effects，由 battle2d.js 的 tick 驱动。
 * 它依赖 battle2d.js 建的 window.B2D（resolvePos / state），而 battle2d.js 又在 createBattleScene 里调 battle2d-ui.js 的
 * 技能按钮——所以沙箱里三件总是一起加载（见 tests/utils/loadBattle2d.js）；「被测」是本文件。
 * 这里锁的契约：
 *   - 每个 create*Effect 进 st.effects，并在各自时长后 destroy 且从数组移除
 *   - cameraShake 抖 root 位置、时长后归零；lightFlash 加闪光层、时长后移除
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadBattle2d, mkGame, seedArt, setupScene } from '../utils/loadBattle2d.js';

function load(opts = {}) { return loadBattle2d(opts); }

/** 建场景并等到就绪（createBattleScene 是异步的：app.init → 纹理 → 角色） */
async function setup(opts = {}, over = {}) {
    const env = load(opts);
    seedArt(env);
    const game = mkGame(env.Game, over);
    return setupScene(env, game, over.enemyArg);
}

// ==================== 测试 ====================

describe('battle2d-fx · 特效与屏幕效果', () => {
    it('createAttackEffect / CriticalHit / SkillBurst / Heal / Dodge / ShieldBreak / Kill 都进 effects 并在时长后销毁', async () => {
        const { game, b3d, st } = await setup({ frameMs: 50 });
        const pos = { x: b3d.enemy.position.x, y: 1, z: 0 };
        const n0 = st.effects.length;
        game.createAttackEffect(pos, '#ffcc00');
        game.createCriticalHitEffect(pos, 'gold');
        game.createSkillBurstEffect(pos, 'fire');
        game.createSkillChargeEffect(pos, { r: 0, g: 1, b: 0 }, 400);
        game.createHealEffect();
        game.createDodgeEffect(pos);
        game.createShieldBreakEffect(pos);
        game.createKillEffect(pos);
        expect(st.effects.length).toBe(n0 + 8);
        const before = st.effects.map(e => e.g);
        // 推进 ≥ 1 秒（最长的特效 900ms）
        for (let i = 0; i < 30; i++) game._b2dTick(b3d);
        expect(st.effects.length).toBe(0);
        expect(before.every(g => g.destroyed)).toBe(true);
    });

    it('cameraShake 抖动 root 位置并在时长后归零、lightFlash 加闪光层并在时长后移除', async () => {
        const { game, b3d, st } = await setup({ frameMs: 50 });
        game.cameraShake(0.08, 250);
        game.lightFlash(3, 200, { r: 1, g: 0.9, b: 0.6 });
        let moved = false;
        for (let i = 0; i < 3; i++) { game._b2dTick(b3d); if (st.root.x !== 0 || st.root.y !== 0) moved = true; }
        expect(moved).toBe(true);
        expect(st.flash).toBeTruthy();
        // v3.9 契约：加色发光（blendMode 'add'）而非盖色矩形——旧版深色元素（dark/earth）= 全屏黑一下（用户复验）
        expect(st.flash.g.blendMode).toBe('add');
        expect(st.flash.a0).toBeLessThanOrEqual(0.5);
        for (let i = 0; i < 12; i++) game._b2dTick(b3d);
        expect(st.flash).toBe(null);
        expect(st.shake).toBe(null);
        expect(st.root.x).toBe(0);
        expect(st.root.y).toBe(0);
    });
});

// ==================== 元素色表 ====================
// 真实 SkillFx 表 × 真实色表：每个技能的 element 都要能查到色，否则爆点 / 横幅描边落 fallback 蓝。
// S4a 顺带修的 bug：SKILL_FX 的 3 个雷技能写 thunder，色表只有 lightning。
describe('battle2d-fx · ELEMENT_COLORS 覆盖 SKILL_FX 用到的全部元素', () => {
    it('SKILL_FX 每个非 null element 都能 elementColorHex 出非 fallback 色；thunder = lightning 同色', () => {
        const env = load({ files: ['src/combat/SkillFx.js'] });
        const { B2D, SkillFx } = env.sandbox;
        const fallback = '#3b2f2f';
        const used = new Set();
        for (const row of Object.values(SkillFx.SKILL_FX)) if (row.element) used.add(row.element);
        expect(used.size).toBeGreaterThan(5);
        for (const el of used) {
            expect(B2D.elementColorHex(el), el).not.toBe(fallback);
        }
        expect(B2D.elementColorHex('thunder')).toBe(B2D.elementColorHex('lightning'));
        expect(B2D.elementColorHex('nope')).toBe(fallback);
        expect(B2D.elementColorHex('nope', '#000000')).toBe('#000000');
    });

    // S4b：battle2d.js 的光效贴图默认层 tint 走 elementRgb → rgbToInt，要和 elementColorHex 同一个色表
    it('elementRgb：SKILL_FX 每个元素 → {r,g,b} 0~1，round-trip rgbToInt 回同一色；和 elementColorHex 同表；未知 / null → null', () => {
        const env = load({ files: ['src/combat/SkillFx.js'] });
        const { B2D, SkillFx } = env.sandbox;
        const used = new Set();
        for (const row of Object.values(SkillFx.SKILL_FX)) if (row.element) used.add(row.element);
        for (const el of used) {
            const rgb = B2D.elementRgb(el);
            expect(rgb, el).toBeTruthy();
            expect(Object.keys(rgb).sort()).toEqual(['b', 'g', 'r']);
            const hex = B2D.rgbToInt(rgb);
            expect('#' + hex.toString(16).padStart(6, '0'), el).toBe(B2D.elementColorHex(el));
        }
        expect(B2D.elementRgb('thunder')).toEqual(B2D.elementRgb('lightning'));
        expect(B2D.elementRgb('nope')).toBeNull();
        expect(B2D.elementRgb(null)).toBeNull();
        expect(B2D.elementRgb(undefined)).toBeNull();
    });

    // P0 修（2026-12-23）：逻辑层（combatlogic.js）的蓄力 / 闪光 / 爆点色改读 SkillFx.ELEMENT_RGB（fx.element），
    // 它必须和表现层的 ELEMENT_COLORS 是同一套色，否则「命中爆点 Graphics 一色、贴图 tint 另一色」两个颜色打架。
    it('P0 两表不漂移：SkillFx.ELEMENT_RGB 每个元素 round-trip 后 = B2D.elementColorHex 同名元素', () => {
        const env = load({ files: ['src/combat/SkillFx.js'] });
        const { B2D, SkillFx } = env.sandbox;
        for (const [el, rgb] of Object.entries(SkillFx.ELEMENT_RGB)) {
            const hex = B2D.rgbToInt(rgb);
            expect('#' + hex.toString(16).padStart(6, '0'), el).toBe(B2D.elementColorHex(el));
        }
        // SKILL_FX 用到的每个元素都能查到色（缺一即绿 fallback）
        for (const row of Object.values(SkillFx.SKILL_FX)) {
            if (!row.element) continue;
            expect(SkillFx.ELEMENT_RGB[row.element], row.element).toBeTruthy();
            expect(B2D.elementColorHex(row.element), row.element).not.toBe('#3b2f2f');
        }
        // elementColorOf：fx 行 → 元素色；未知 / 无元素 → fallback；可自定义 fallback
        expect(SkillFx.elementColorOf({ element: 'fire' })).toEqual(SkillFx.ELEMENT_RGB.fire);
        expect(SkillFx.elementColorOf(null)).toEqual({ r: 0, g: 0.5, b: 1 });
        expect(SkillFx.elementColorOf({ element: 'nope' })).toEqual({ r: 0, g: 0.5, b: 1 });
        expect(SkillFx.elementColorOf({ element: 'nope' }, { r: 1, g: 1, b: 1 })).toEqual({ r: 1, g: 1, b: 1 });
    });
});
