/**
 * audio.js —— AudioSystem（<audio> 元素播放：playSound / stopBattleMusic / playSkillSound）
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。
 * 这里锁的契约（S2 设置项，battle-presentation.md §四.2）：
 *   - playSound 的音量按 settings.audio 缩放：battle-music 用 bgmVolume；其它 SFX 用 sfxVolume / 0.8（默认 0.8 → 调用方音量不变）
 *   - 老存档没有 settings.audio → 行为与之前完全一致（不缩放）
 *   - playSkillSound 的元素音量也按 sfxVolume 缩放（之前写死 1）
 *   - 循环 / 超时暂停逻辑不变
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../../audio.js', import.meta.url), 'utf8');

function load({ settings = undefined } = {}) {
    const els = {};
    const mkEl = (id) => ({
        id, volume: 0, loop: false, currentTime: 5, _paused: false, play: vi.fn(() => Promise.resolve()), pause: vi.fn(),
        appendChild: vi.fn(), children: [],
    });
    const created = [];
    const document = {
        getElementById: (id) => els[id] || null,
        createElement: (tag) => { const e = mkEl('new'); e.tagName = tag.toUpperCase(); created.push(e); return e; },
        body: { appendChild: vi.fn() },
    };
    const ctx = { document, console: { log: vi.fn() }, setTimeout: (fn) => { fn(); return 1; }, clearTimeout: vi.fn(), module: { exports: {} } };
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const AudioSystem = ctx.module.exports;
    const game = { persistentState: settings === undefined ? {} : { settings: { audio: settings } } };
    return { sys: new AudioSystem(game), els, mkEl, created, document };
}

const DEFAULTS = { bgmVolume: 0.25, sfxVolume: 0.8, voiceVolume: 1, voiceMode: 'tts', voiceRate: 1.05 };

describe('AudioSystem.playSound 音量按 settings.audio 缩放', () => {
    it('battle-music：元素音量 = bgmVolume（不再用调用方默认 0.25），loop=true', () => {
        const { sys, els, mkEl } = load({ settings: { ...DEFAULTS, bgmVolume: 0.6 } });
        els['battle-music'] = mkEl('battle-music');
        sys.playSound('battle-music');
        expect(els['battle-music'].volume).toBeCloseTo(0.6);
        expect(els['battle-music'].loop).toBe(true);
        expect(els['battle-music'].play).toHaveBeenCalledTimes(1);
    });

    it('SFX：元素音量 = 调用方音量 × sfxVolume / 0.8（默认 0.8 → 不变；调到 0.4 → 减半）', () => {
        const d = load({ settings: DEFAULTS });
        d.els['skill-1-sound'] = d.mkEl('skill-1-sound');
        d.sys.playSound('skill-1-sound', 0.8, 300);
        expect(d.els['skill-1-sound'].volume).toBeCloseTo(0.8);
        const h = load({ settings: { ...DEFAULTS, sfxVolume: 0.4 } });
        h.els['skill-1-sound'] = h.mkEl('skill-1-sound');
        h.sys.playSound('skill-1-sound', 0.8, 300);
        expect(h.els['skill-1-sound'].volume).toBeCloseTo(0.4);
        expect(h.els['skill-1-sound'].loop).toBe(false);
    });

    it('老存档没有 settings.audio → 行为与之前一致：battle-music 0.25、SFX 用调用方音量', () => {
        const { sys, els, mkEl } = load();
        els['battle-music'] = mkEl('battle-music');
        els['x'] = mkEl('x');
        sys.playSound('battle-music');
        sys.playSound('x', 0.5);
        expect(els['battle-music'].volume).toBeCloseTo(0.25);
        expect(els['x'].volume).toBeCloseTo(0.5);
    });

    it('元素不存在 → 不炸、不建元素', () => {
        const { sys, created } = load({ settings: DEFAULTS });
        expect(() => sys.playSound('nope')).not.toThrow();
        expect(created.length).toBe(0);
    });
});

describe('AudioSystem.playSkillSound', () => {
    it('首次创建 <audio>（含 <source type=audio/mpeg>），元素音量 = sfxVolume（默认 0.8）；再次播复用同一元素', () => {
        const { sys, els, created, document } = load({ settings: DEFAULTS });
        document.getElementById = (id) => (id.startsWith('skill-sound-') ? (els[id] || null) : null);
        document.body.appendChild = (e) => { els[e.id] = e; };
        sys.playSkillSound('sfx/a.mp3');
        expect(created.length).toBe(2);                                  // audio + source
        expect(created[0].tagName).toBe('AUDIO');
        expect(created[1].tagName).toBe('SOURCE');
        expect(created[1].type).toBe('audio/mpeg');
        expect(created[0].volume).toBeCloseTo(0.8);
        sys.playSkillSound('sfx/a.mp3');
        expect(created.length).toBe(2);                                  // 复用
    });

    it('没有 settings.audio → 元素音量 1（之前写死的值）', () => {
        const { sys, els, created, document } = load();
        document.getElementById = (id) => (id.startsWith('skill-sound-') ? (els[id] || null) : null);
        document.body.appendChild = (e) => { els[e.id] = e; };
        sys.playSkillSound('sfx/a.mp3');
        expect(created[0].volume).toBe(1);
    });
});

describe('AudioSystem.stopBattleMusic', () => {
    it('暂停并归零 currentTime；元素不在不炸', () => {
        const { sys, els, mkEl } = load();
        const m = mkEl('battle-music'); els['battle-music'] = m;
        sys.stopBattleMusic();
        expect(m.pause).toHaveBeenCalledTimes(1);
        expect(m.currentTime).toBe(0);
        expect(() => sys.stopBattleMusic()).not.toThrow();
    });

    it('2026-12-22 BGM 扩展：window.MapBgm 缺失时只停 battle-music、不炸（MapBgm 是独立 <script>，vm 未加载）', () => {
        const { sys, els, mkEl } = load();
        for (const id of ['battle-1', 'battle-4', 'battle-forest', 'battle-mystical']) els[id] = mkEl(id);
        sys.stopBattleMusic();
        expect(els['battle-1'].pause).not.toHaveBeenCalled();
        expect(els['battle-forest'].pause).not.toHaveBeenCalled();
    });
});
