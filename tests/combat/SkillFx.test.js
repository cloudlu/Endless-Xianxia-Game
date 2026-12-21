/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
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
// S5：每技能专属 soundId 的白名单在 AudioManager —— 表和白名单不许漂移（ESM 纯模块，node 直接 import）
const { AudioManager } = await import('../../src/audio/AudioManager.js');
const wavInfo = (p) => {
    const b = readFileSync(p);
    let fmt = null, data = null;
    for (let o = 12; o + 8 <= b.length;) {
        const id = b.toString('ascii', o, o + 4), sz = b.readUInt32LE(o + 4);
        if (id === 'fmt ') fmt = { ch: b.readUInt16LE(o + 10), sr: b.readUInt32LE(o + 12), byteRate: b.readUInt32LE(o + 16), bits: b.readUInt16LE(o + 22) };
        if (id === 'data') data = { off: o + 8, size: sz };
        o += 8 + sz + (sz & 1);
    }
    let peak = 0;
    if (data && fmt && fmt.bits === 16) for (let i = data.off; i + 1 < data.off + data.size; i += 2) { const v = Math.abs(b.readInt16LE(i)); if (v > peak) peak = v; }
    return {
        riff: b.toString('ascii', 0, 4), wave: b.toString('ascii', 8, 12), size: b.length, peak, fmt, data,
        dur: fmt && data ? data.size / fmt.byteRate : 0,
    };
};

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

    describe('音效矩阵（§三.3）—— 修 recovery 键缺失 / 元素颜色反推；S5 起每技能专属音效', () => {
        it('S1 回归（旧共享 fallback 仍在）：skill-heal-sound / skill-defense-sound / skill-special-sound / skill-0..3-sound 都还是 index.html 里的 <audio id>', () => {
            for (const id of ['skill-0-sound', 'skill-1-sound', 'skill-2-sound', 'skill-3-sound', 'skill-defense-sound', 'skill-heal-sound', 'skill-special-sound']) expect(AUDIO_IDS, id).toContain(id);
        });
        it('紫焰掌(13) 显式 element=fire；寂灭一击(17) 显式 thunder（S1 修元素反推）', () => {
            expect(F.SKILL_FX[13].element).toBe('fire');
            expect(F.SKILL_FX[17].element).toBe('thunder');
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

    // ==================== S5 预录语音 + 每技能音效（battle-presentation.md §十三） ====================

    describe('S5 预录语音（voiceUrl → assets/audio/voice/skills/skill-<id>.wav）', () => {
        it('24 个技能都有 voiceUrl，文件真实存在（RIFF/WAVE，> 5KB，非静音），24 条内容两两不同', () => {
            const urls = new Set(), bodies = new Set();
            for (const t of meta.realmSkills) {
                const id = t.baseImageId, fx = F.SKILL_FX[id];
                expect(fx.voiceUrl, t.baseDisplayName).toBe(`assets/audio/voice/skills/skill-${id}.wav`);
                const info = wavInfo(fx.voiceUrl);
                expect(info.riff, fx.voiceUrl).toBe('RIFF');
                expect(info.wave, fx.voiceUrl).toBe('WAVE');
                expect(info.size, fx.voiceUrl).toBeGreaterThan(5000);
                expect(info.peak, fx.voiceUrl + ' 非静音').toBeGreaterThan(1000);
                expect(info.fmt, fx.voiceUrl).toMatchObject({ ch: 1, sr: 22050, bits: 16 });
                expect(info.dur, fx.voiceUrl + ' 时长').toBeGreaterThan(0.6);
                expect(info.dur, fx.voiceUrl + ' 时长').toBeLessThan(5);
                bodies.add(readFileSync(fx.voiceUrl).toString('base64'));
                urls.add(fx.voiceUrl);
            }
            expect(urls.size).toBe(24);
            expect(bodies.size).toBe(24);
        });
        it('普攻 0 不朗读：voice=false 且没有 voiceUrl；24 个技能 voice=true', () => {
            expect(F.SKILL_FX[0].voice).toBe(false);
            expect(F.SKILL_FX[0].voiceUrl).toBeUndefined();
            for (const t of meta.realmSkills) expect(F.SKILL_FX[t.baseImageId].voice, t.baseDisplayName).toBe(true);
        });
        it('assets/audio/voice/skills/ 只有这 24 个 wav（没有孤儿素材 / 没有漏登记）', () => {
            const files = readdirSync('assets/audio/voice/skills').filter(f => !f.startsWith('.')).sort();
            expect(files).toEqual(meta.realmSkills.map(t => `skill-${t.baseImageId}.wav`).sort());
        });
    });

    describe('S5 每技能音效（soundId = skill-sfx-<imageId> → assets/audio/skills/skill-<id>.wav）', () => {
        it('24 个技能 soundId 两两不同（skill-sfx-<imageId>），不再 6 个恢复 / 防御 / 特殊共用一条', () => {
            const ids = meta.realmSkills.map(t => F.SKILL_FX[t.baseImageId].soundId);
            expect(new Set(ids).size).toBe(24);
            for (const t of meta.realmSkills) expect(F.SKILL_FX[t.baseImageId].soundId, t.baseDisplayName).toBe(`skill-sfx-${t.baseImageId}`);
            expect(ids).not.toContain('skill-heal-sound');              // 旧共享 id 只做 type fallback
        });
        it('index.html 里每个 skill-sfx-<id> 都是真实 <audio id> + <source type="audio/wav">，指向真实存在（RIFF/WAVE，> 5KB，非静音）的 wav', () => {
            const bodies = new Set();
            for (const t of meta.realmSkills) {
                const id = t.baseImageId, sid = `skill-sfx-${id}`;
                const m = new RegExp(`<audio id="${sid}"[^>]*>\\s*<source src="([^"]+)" type="audio/wav">\\s*</audio>`).exec(html);
                expect(m, sid + ' 在 index.html').toBeTruthy();
                expect(m[1]).toBe(`assets/audio/skills/skill-${id}.wav`);
                const info = wavInfo(m[1]);
                expect(info.riff, m[1]).toBe('RIFF');
                expect(info.wave, m[1]).toBe('WAVE');
                expect(info.size, m[1]).toBeGreaterThan(5000);
                expect(info.peak, m[1] + ' 非静音').toBeGreaterThan(1000);
                expect(info.fmt, m[1]).toMatchObject({ ch: 1, sr: 22050, bits: 16 });
                expect(info.dur, m[1] + ' 时长').toBeGreaterThan(0.5);
                expect(info.dur, m[1] + ' 时长').toBeLessThan(1.5);
                bodies.add(readFileSync(m[1]).toString('base64'));
            }
            expect(bodies.size).toBe(24);
        });
        it('assets/audio/skills/ 的 24 个 wav 与 gen-skill-sfx.mjs 的合成结果逐字节一致（素材与脚本不漂移）', async () => {
            const vm = await import('node:vm');
            const gen = await import('../../scripts/audio/gen-skill-sfx.mjs');
            const ctx = { window: {}, Math, console, Object, Array, JSON };
            vm.createContext(ctx);
            vm.runInContext(readFileSync('src/combat/SkillFx.js', 'utf8'), ctx);
            const items = gen.buildSkillSfx(meta, ctx.window.SkillFx.SKILL_FX);
            expect(items.map(i => i.id)).toEqual(meta.realmSkills.map(t => t.baseImageId));
            for (const it of items) {
                const committed = readFileSync(`assets/audio/skills/skill-${it.id}.wav`);
                expect(gen.encodeWav(it.pcm).equals(committed), `skill-${it.id}.wav`).toBe(true);
            }
        });
        it('assets/audio/skills/ 只有这 24 个 wav（没有孤儿素材）', () => {
            const files = readdirSync('assets/audio/skills').filter(f => !f.startsWith('.')).sort();
            expect(files).toEqual(meta.realmSkills.map(t => `skill-${t.baseImageId}.wav`).sort());
        });
        it('AudioManager 白名单覆盖 SKILL_FX 全表：24 个 skill-sfx-<id> + 普攻 attack-sound 都在 knownSkillSounds（表和白名单不漂移）', () => {
            const am = new AudioManager({});
            for (const [id, fx] of Object.entries(F.SKILL_FX)) {
                expect(am.knownSkillSounds.has(fx.soundId), `SKILL_FX[${id}].soundId=${fx.soundId}`).toBe(true);
            }
            expect(am.knownSkillSounds.has('skill-sfx-25')).toBe(false);
            expect(am.knownSkillSounds.has('not-a-real-sound')).toBe(false);
        });
        it('生成脚本在仓库里：scripts/audio/gen-skill-voice.ps1 + gen-skill-voice.mjs（预录）+ scripts/audio/gen-skill-sfx.mjs（合成音）', () => {
            expect(existsSync('scripts/audio/gen-skill-voice.ps1')).toBe(true);
            expect(existsSync('scripts/audio/gen-skill-voice.mjs')).toBe(true);
            expect(existsSync('scripts/audio/gen-skill-sfx.mjs')).toBe(true);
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
