/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

// 被测：src/combat/SkillFx.js（浏览器全局脚本，用 vm 加载；metadata / index.html 直接读）
// 设计：docs/systems/battle-presentation.md §一.2 / §三.3 音效矩阵 / §七 测试计划
const SRC = 'src/combat/SkillFx.js';
const meta = (await import(pathToFileURL(path.resolve('game-metadata.js')).href)).default;
const html = readFileSync('index.html', 'utf8');
const AUDIO_IDS = [...html.matchAll(/<audio id="([^"]+)"/g)].map(m => m[1]);
const qart = readFileSync('qart.js', 'utf8');

function load() {
    const win = {};
    const ctx = { window: win, Math, console, Object, Array, JSON };
    vm.createContext(ctx);
    vm.runInContext(readFileSync(SRC, 'utf8'), ctx);
    return win.SkillFx;
}
const F = load();

describe('SkillFx - 技能表现配置表（battle-presentation.md §一）', () => {
    describe('模块加载', () => {
        it('经典脚本挂 window.SkillFx（index.html 用 <script src>，与 EnemyScaling.js 同位）', () => {
            expect(F).toBeDefined();
            expect(F.SKILL_FX).toBeTypeOf('object');
            expect(Array.isArray(F.MOTIONS)).toBe(true);          // vm 另一个 realm 的 Array，不能用 instanceof
            expect(typeof F.getSkillFx).toBe('function');
        });
        it('index.html 用经典 <script src> 加载（非 module，同步执行），且在 combatlogic.js 之前；AudioManager.js 是 module 天然 defer，运行时一定晚于它', () => {
            const tag = '<script src="src/combat/SkillFx.js">';
            const i = html.indexOf(tag);
            expect(i).toBeGreaterThan(0);
            expect(html).not.toMatch(/<script type="module" src="src\/combat\/SkillFx\.js">/);   // 经典脚本才能挂 window 给逻辑层用
            expect(html.indexOf('<script src="combatlogic.js">')).toBeGreaterThan(i);
        });
    });

    describe('SKILL_FX 覆盖面', () => {
        it('真实 realmSkills 的 24 个 baseImageId 全部有条目 + 普攻 0', () => {
            const ids = meta.realmSkills.map(t => t.baseImageId);
            for (const id of ids) expect(F.SKILL_FX[id], 'imageId ' + id).toBeDefined();
            expect(F.SKILL_FX[0]).toBeDefined();
            expect(Object.keys(F.SKILL_FX).filter(k => k !== '0')).toHaveLength(ids.length);
        });
        it('每条 motion ∈ MOTIONS；soundId 是 index.html 里真实存在的 <audio id>', () => {
            for (const [id, fx] of Object.entries(F.SKILL_FX)) {
                expect(F.MOTIONS, id + ' motion').toContain(fx.motion);
                expect(AUDIO_IDS, id + ' soundId ' + fx.soundId).toContain(fx.soundId);
            }
        });
        it('fxKey 若非 null，必须是 qart.js::FX_ART 里登记的键（fx-<key>）；S1 阶段全部 null（贴图是 S4）', () => {
            const artKeys = [...qart.matchAll(/'(fx-[a-z-]+)'?:\s*'Images\/qstyle\/fx-[a-z-]+-cut\.webp'/g)].map(m => m[1]);
            let nonNull = 0;
            for (const [id, fx] of Object.entries(F.SKILL_FX)) {
                if (fx.fxKey === null || fx.fxKey === undefined) continue;
                nonNull++;
                expect(artKeys, id + ' fxKey ' + fx.fxKey).toContain('fx-' + fx.fxKey);
            }
            expect(nonNull).toBe(0);
        });
        it('普攻：motion=melee、voice=false、fxKey=null、soundId=attack-sound', () => {
            expect(F.SKILL_FX[0]).toMatchObject({ motion: 'melee', voice: false, fxKey: null, soundId: 'attack-sound' });
        });
        it('六个伤害技能的 motion 不是 rush（设计稿：projectile ×3 / rush-multi ×2 / sword-rain ×1）', () => {
            const atk = meta.realmSkills.filter(t => t.type === 'attack').map(t => F.SKILL_FX[t.baseImageId].motion);
            expect(atk.filter(m => m === 'projectile')).toHaveLength(3);
            expect(atk.filter(m => m === 'rush-multi')).toHaveLength(2);
            expect(atk.filter(m => m === 'sword-rain')).toHaveLength(1);
        });
        it('18 个非伤害技能 motion 都是 cast-*（玩家不出手）', () => {
            for (const t of meta.realmSkills) {
                if (t.type === 'attack') continue;
                expect(F.SKILL_FX[t.baseImageId].motion, t.baseDisplayName).toMatch(/^cast-(aura|heal|self)$/);
            }
        });
        it('防御 → cast-aura、恢复 → cast-heal、特殊 → cast-self', () => {
            const byType = { defense: 'cast-aura', recovery: 'cast-heal', special: 'cast-self' };
            for (const t of meta.realmSkills) {
                if (byType[t.type]) expect(F.SKILL_FX[t.baseImageId].motion, t.baseDisplayName).toBe(byType[t.type]);
            }
        });
    });

    describe('音效矩阵（§三.3）—— 修 recovery 键缺失 / 元素颜色反推', () => {
        it('6 个恢复技能 soundId 全是 skill-heal-sound（修前一个都不是）', () => {
            const rec = meta.realmSkills.filter(t => t.type === 'recovery');
            expect(rec).toHaveLength(6);
            for (const t of rec) expect(F.SKILL_FX[t.baseImageId].soundId, t.baseDisplayName).toBe('skill-heal-sound');
        });
        it('6 个防御 → skill-defense-sound；6 个特殊 → skill-special-sound', () => {
            for (const t of meta.realmSkills) {
                if (t.type === 'defense') expect(F.SKILL_FX[t.baseImageId].soundId).toBe('skill-defense-sound');
                if (t.type === 'special') expect(F.SKILL_FX[t.baseImageId].soundId).toBe('skill-special-sound');
            }
        });
        it('紫焰掌(13) 显式 element=fire 且不再用雷音；寂灭一击(17) 显式 thunder', () => {
            expect(F.SKILL_FX[13].element).toBe('fire');
            expect(F.SKILL_FX[13].soundId).not.toBe('skill-3-sound');
            expect(F.SKILL_FX[17].element).toBe('thunder');
            expect(F.SKILL_FX[17].soundId).toBe('skill-3-sound');
        });
        it('24 个技能全部 voice=true（普攻除外）', () => {
            for (const t of meta.realmSkills) expect(F.SKILL_FX[t.baseImageId].voice, t.baseDisplayName).toBe(true);
        });
    });

    describe('getSkillFx(imageId)', () => {
        it('已知 id 返回条目', () => { expect(F.getSkillFx(13)).toBe(F.SKILL_FX[13]); });
        it('未知 / undefined / null → 返回 SKILL_FX[0]，永不 undefined', () => {
            expect(F.getSkillFx(999)).toBe(F.SKILL_FX[0]);
            expect(F.getSkillFx(undefined)).toBe(F.SKILL_FX[0]);
            expect(F.getSkillFx(null)).toBe(F.SKILL_FX[0]);
            expect(F.getSkillFx('13')).toBe(F.SKILL_FX[13]);
        });
    });

    describe('清理 mixkit 外链（零外网依赖）', () => {
        it('game-metadata.js 的 realmSkills 不再有 baseSoundUrl', () => {
            for (const t of meta.realmSkills) expect(t.baseSoundUrl, t.id).toBeUndefined();
        });
        it('realmSkillSystem.js 不再继承 soundUrl（改继承 soundId）', () => {
            const src = readFileSync('realmSkillSystem.js', 'utf8');
            expect(src).not.toMatch(/baseSoundUrl/);
            expect(src).not.toMatch(/soundUrl:/);
            expect((src.match(/soundId:/g) || []).length).toBeGreaterThanOrEqual(2);
        });
        it('源码里没有 mixkit 域名', () => {
            const files = ['game-metadata.js', 'realmSkillSystem.js', 'combatlogic.js', 'src/audio/AudioManager.js', 'audio.js', 'battle2d.js', 'battle2d-ui.js'];
            for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/mixkit/);
        });
    });
});
