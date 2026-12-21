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
        it('fxKey：专属层贴图键（值不带 fx- 前缀），必须是 qart.js::FX_ART 登记的键；S4b 填 9 个专属技能（7 个键：thunder / lotus 各 2 个技能共用），其余 null = 只放 motion 默认层', () => {
            const artKeys = [...qart.matchAll(/'(fx-[a-z-]+)'?:\s*'Images\/qstyle\/fx-[a-z-]+-cut\.webp'/g)].map(m => m[1]);
            const byId = {};
            for (const [id, fx] of Object.entries(F.SKILL_FX)) {
                if (fx.fxKey === null || fx.fxKey === undefined) continue;
                expect(artKeys, id + ' fxKey ' + fx.fxKey).toContain('fx-' + fx.fxKey);
                expect(fx.fxKey, id + ' fxKey 不带前缀').not.toMatch(/^fx-/);
                byId[id] = fx.fxKey;
            }
            // docs/art.md §4.9 C 层 6 张 + 鸿蒙紫气的 fx-pillar：每张恰好归属 1~2 个技能，13 张全部有用处
            expect(byId).toEqual({
                13: 'thunder',        // 紫焰掌
                21: 'pillar',         // 鸿蒙紫气（万剑归宗：每个落点一根光柱）
                11: 'lotus', 19: 'lotus',   // 春风化雨 / 彩羽凰涅槃（头顶莲花，不 tint）
                8: 'wing',            // 追风步（背后翅膀）
                12: 'clone',          // 分身术（身侧分身）
                16: 'fire-pillar',    // 丹火焚天（脚下火柱）
                20: 'thunder',        // 神识感应（torso 雷）
                24: 'taiji',          // 万象归一（脚下太极）
            });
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

    // ==================== S2 设置面板（battle-presentation.md §四.2 / §六） ====================

    describe('defaultSettings.audio（game-metadata.js）', () => {
        it('新号默认：voiceMode=tts、voiceVolume=1.0、voiceRate=1.05、bgmVolume=0.25、sfxVolume=0.8', () => {
            expect(meta.player.defaultSettings.audio).toEqual({ bgmVolume: 0.25, sfxVolume: 0.8, voiceVolume: 1.0, voiceMode: 'tts', voiceRate: 1.05 });
        });
    });

    describe('设置弹窗 #settings-modal（index.html ↔ game.js 契约）', () => {
        const GAME = readFileSync('game.js', 'utf8');
        const slice = (from, to) => { const i = html.indexOf(from); expect(i, from).toBeGreaterThanOrEqual(0); const j = html.indexOf(to, i); expect(j, to).toBeGreaterThan(i); return html.slice(i, j); };
        const tag = (id) => { const m = new RegExp(`<[^>]*id="${id}"[^>]*>`).exec(html); return m ? m[0] : ''; };

        it('头像菜单有「设置」入口 #avatar-menu-settings，在人物详情和退出登录之间', () => {
            // 截到菜单最后一个按钮（#avatar-menu-delete）——不用多行标记（含 \n 的标记在 CRLF 检出下会失效）
            const menu = slice('<div id="avatar-menu">', 'id="avatar-menu-delete"');
            const i1 = menu.indexOf('id="avatar-menu-character"'), i2 = menu.indexOf('id="avatar-menu-settings"'), i3 = menu.indexOf('id="avatar-menu-logout"');
            expect(i1).toBeGreaterThan(0);
            expect(i2).toBeGreaterThan(i1);
            expect(i3).toBeGreaterThan(i2);
            // 是 <button> 且带 fa-cog 图标
            expect(menu).toMatch(/<button id="avatar-menu-settings"><i class="fa fa-cog"><\/i>设置<\/button>/);
        });

        it('弹窗用 Q 版壳 .q-card + .q-close，不在 #alert-modal 与「<!-- 战斗模态窗口」之间（commonModalsContract 切片）', () => {
            const m = tag('settings-modal');
            expect(m).toMatch(/class="fixed inset-0[^"]*hidden"/);
            expect(html).toMatch(/id="settings-modal"[^>]*>\s*<div class="q-card[^"]*"/);
            expect(tag('close-settings-modal')).toMatch(/q-close/);
            const iSettings = html.indexOf('id="settings-modal"'), iAlert = html.indexOf('<div id="alert-modal"');
            expect(iSettings).toBeLessThan(iAlert);
        });

        it('voiceMode 四档分段按钮 data-voice-mode = off / tts / clip / both；音量 / 语速 / BGM 用 data-audio-key + type=range；有试听按钮和「不支持」提示位', () => {
            expect(html).toMatch(/id="voice-mode-off"[^>]*data-voice-mode="off"/);
            expect(html).toMatch(/id="voice-mode-tts"[^>]*data-voice-mode="tts"/);
            expect(html).toMatch(/id="voice-mode-clip"[^>]*data-voice-mode="clip"/);
            expect(html).toMatch(/id="voice-mode-both"[^>]*data-voice-mode="both"/);
            for (const k of ['voiceVolume', 'voiceRate', 'bgmVolume', 'sfxVolume']) {
                const tag = new RegExp(`<input[^>]*id="audio-${k}"[^>]*>`).exec(html)?.[0] || '';
                expect(tag).toMatch(new RegExp(`data-audio-key="${k}"`));
                expect(tag).toMatch(/type="range"/);
            }
            expect(tag('voice-preview-btn')).toMatch(/q-btn/);
            expect(tag('voice-support-hint')).not.toBe('');
        });

        it('game.js 绑定：#avatar-menu-settings 开弹窗、#close-settings-modal / 点遮罩关；data-voice-mode 点选 → setAudioSetting(voiceMode)；range input → setAudioSetting(key)', () => {
            expect(GAME).toMatch(/bindEvent\('#avatar-menu-settings',\s*'click'/);
            expect(GAME).toMatch(/bindEvent\('#close-settings-modal',\s*'click'/);
            expect(GAME).toMatch(/prototype\.openSettingsModal\s*=\s*function|^\s*openSettingsModal\(\)\s*\{/m);
            expect(GAME).toMatch(/prototype\.closeSettingsModal\s*=\s*function|^\s*closeSettingsModal\(\)\s*\{/m);
            expect(GAME).toMatch(/data-voice-mode/);
            expect(GAME).toMatch(/data-audio-key/);
            expect(GAME).toMatch(/voice-preview-btn/);
        });
    });
});
