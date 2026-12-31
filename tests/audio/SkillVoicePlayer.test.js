/**
 * SkillVoicePlayer 单元测试（battle-presentation.md §四）
 *
 * 测试目标（全部走依赖注入的假 synth / 假 <audio>，不碰真实 speechSynthesis）：
 * 1. TTS：中文音色选择 / 无中文音色静默 / 单通道 cancel 旧的 / 超时兜底恢复 BGM
 * 2. BGM 压低与恢复：onstart 压到 30%，onend / onerror / 超时恢复；无语音可播时不压
 * 3. 预录 clip：voiceMode / clipUrl 优先于 TTS；clip 结束恢复 BGM
 * 4. 节流：1.5s 内第二次跳过
 * 5. voiceMode='off' / 无 synth → 静默，isPlaying 恒 false，BGM 不动
 * 6. stop()：取消当前 + 恢复 BGM
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { SkillVoicePlayer, VOICE_THROTTLE_MS } from '../../src/audio/SkillVoicePlayer.js';
import { SKILL_CLIP_MS } from '../../src/audio/skillClipDurations.js';

/** 假 SpeechSynthesisUtterance：记下 text / lang / voice / volume / rate，回调挂在实例上由测试手动触发 */
function makeSynth({ voices = [], hasUtterance = true } = {}) {
    const spoken = [];
    class FakeUtterance {
        constructor(text) { this.text = text; this.lang = ''; this.voice = null; this.volume = 1; this.rate = 1; }
    }
    const synth = {
        speak: vi.fn((u) => { spoken.push(u); if (synth.autoStart) queueMicrotask(() => u.onstart && u.onstart({})); }),
        cancel: vi.fn(() => { const u = spoken[spoken.length - 1]; if (u && synth.onCancel) synth.onCancel(u); }),
        getVoices: vi.fn(() => voices),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    };
    return { synth, utteranceCtor: hasUtterance ? FakeUtterance : undefined, spoken, voices };
}

function makeBgm(volume = 0.4) {
    return { volume, _paused: false, pause() { this._paused = true; }, play() { this._paused = false; return Promise.resolve(); } };
}

const ZH = { name: 'Huihui', lang: 'zh-CN', voiceURI: 'Huihui', localService: true };
const EN = { name: 'Zira', lang: 'en-US', voiceURI: 'Zira', localService: true };

describe('SkillVoicePlayer', () => {
    let env;
    let bgm;

    beforeEach(() => {
        vi.useFakeTimers();
        env = makeSynth({ voices: [EN, ZH] });
        bgm = makeBgm(0.4);
    });
    afterEach(() => { vi.useRealTimers(); });

    const mk = (overrides = {}) => {
        const { settings: extraSettings, ...rest } = overrides;
        return new SkillVoicePlayer({
            synth: env.synth, SpeechSynthesisUtterance: env.utteranceCtor,
            bgmEl: bgm, settings: { voiceMode: 'tts', voiceVolume: 1, voiceRate: 1.05, ...(extraSettings || {}) }, ...rest,
        });
    };

    // ========== 中文音色 ==========

    describe('TTS 音色选择', () => {
        test('有中文音色：speak 调 synth.speak，utterance lang=zh-CN、voice 是第一个 zh 条目、volume / rate 来自 settings', () => {
            const v = mk();
            expect(v.speak('重击')).toBe(true);
            expect(env.synth.speak).toHaveBeenCalledTimes(1);
            const u = env.spoken[0];
            expect(u.text).toBe('重击');
            expect(u.lang).toBe('zh-CN');
            expect(u.voice).toBe(ZH);
            expect(u.volume).toBe(1);
            expect(u.rate).toBe(1.05);
        });

        test('zh 开头都算（zh-TW / zh-HK）：优先精确 zh-CN，否则第一个 zh*', () => {
            const tw = { name: 'Yating', lang: 'zh-TW' }, hk = { name: 'Sinji', lang: 'zh-HK' };
            const e2 = makeSynth({ voices: [EN, hk, tw] });
            const v = mk({ synth: e2.synth, SpeechSynthesisUtterance: e2.utteranceCtor });
            v.speak('万剑归宗');
            expect(e2.spoken[0].voice).toBe(hk);
            const e3 = makeSynth({ voices: [tw, ZH] });
            const v3 = mk({ synth: e3.synth, SpeechSynthesisUtterance: e3.utteranceCtor });
            v3.speak('万剑归宗');
            expect(e3.spoken[0].voice).toBe(ZH);
        });

        test('没有中文音色 → 静默跳过：不调 speak、返回 false、BGM 不动', () => {
            const e = makeSynth({ voices: [EN] });
            const v = mk({ synth: e.synth, SpeechSynthesisUtterance: e.utteranceCtor });
            expect(v.speak('重击')).toBe(false);
            expect(e.synth.speak).not.toHaveBeenCalled();
            expect(bgm.volume).toBe(0.4);
        });

        test('getVoices() 首次为空 → 构造时监听 voiceschanged，触发后重新取', () => {
            const e = makeSynth({ voices: [] });
            const v = mk({ synth: e.synth, SpeechSynthesisUtterance: e.utteranceCtor });
            expect(e.synth.addEventListener).toHaveBeenCalledWith('voiceschanged', expect.any(Function));
            expect(v.speak('重击')).toBe(false);
            // 模拟浏览器异步拿到音色
            e.synth.getVoices.mockReturnValue([EN, ZH]);
            e.synth.addEventListener.mock.calls[0][1]();
            expect(v.speak('重击')).toBe(true);
            expect(e.spoken[0].voice).toBe(ZH);
        });
    });

    // ========== 单通道 + BGM ==========

    describe('单通道 + BGM 压低', () => {
        test('新语音直接 cancel 旧的（不排队），且 cancel 时恢复 BGM', () => {
            const v = mk();
            v.speak('重击');
            env.spoken[0].onstart({});
            expect(bgm.volume).toBeCloseTo(0.4 * 0.3);
            vi.advanceTimersByTime(VOICE_THROTTLE_MS);
            v.speak('万剑归宗');
            expect(env.synth.cancel).toHaveBeenCalledTimes(1);
            expect(env.synth.speak).toHaveBeenCalledTimes(2);
        });

        test('onstart 压 BGM 到 30%，onend 恢复原音量', () => {
            const v = mk();
            v.speak('重击');
            expect(bgm.volume).toBe(0.4);                 // onstart 之前不压
            env.spoken[0].onstart({});
            expect(bgm.volume).toBeCloseTo(0.12);
            expect(v.isPlaying).toBe(true);
            env.spoken[0].onend({});
            expect(bgm.volume).toBe(0.4);
            expect(v.isPlaying).toBe(false);
        });

        test('onerror 恢复 BGM', () => {
            const v = mk();
            v.speak('重击');
            env.spoken[0].onstart({});
            env.spoken[0].onerror({ error: 'synthesis-failed' });
            expect(bgm.volume).toBe(0.4);
            expect(v.isPlaying).toBe(false);
        });

        test('超时兜底：max(1200, 字数 × 260ms) 后仍未 onend → 恢复 BGM 并 cancel；onend 里 clearTimeout（超时后不再二次 cancel）', () => {
            const v = mk();
            v.speak('重击');                                 // 2 字 → max(1200, 520) = 1200
            env.spoken[0].onstart({});
            vi.advanceTimersByTime(1199);
            expect(bgm.volume).toBeCloseTo(0.12);
            vi.advanceTimersByTime(1);
            expect(bgm.volume).toBe(0.4);
            expect(env.synth.cancel).toHaveBeenCalledTimes(1);  // 超时 cancel

            const v2 = mk();
            v2.speak('春风化雨凤凰涅槃混沌神盾天道神佑');      // 16 字 → 4160
            env.spoken[1].onstart({});
            vi.advanceTimersByTime(4159);
            expect(bgm.volume).toBeCloseTo(0.12);
            vi.advanceTimersByTime(1);
            expect(bgm.volume).toBe(0.4);

            const v3 = mk();
            v3.speak('短');
            env.spoken[2].onstart({});
            env.spoken[2].onend({});                          // 正常结束
            const cancelCount = env.synth.cancel.mock.calls.length;
            vi.advanceTimersByTime(5000);
            expect(env.synth.cancel.mock.calls.length).toBe(cancelCount);   // 超时定时器已被清掉
            expect(bgm.volume).toBe(0.4);
        });

        test('没有 bgmEl → 不压也不炸', () => {
            const v = mk({ bgmEl: null });
            expect(() => { v.speak('重击'); env.spoken[0].onstart({}); env.spoken[0].onend({}); }).not.toThrow();
        });

        test('恢复用「当前应有 BGM 音量」而不是压低前的旧值（实机竞态：试听还在播时进战斗，playSound 已把 BGM 设成 bgmVolume，onend 不能把它覆盖回 1）', () => {
            const v = mk({ getBgmVolume: () => 0.25 });
            bgm.volume = 1;                                   // 试听时 BGM 还没播过，volume 默认 1
            v.speak('重击', { force: true });
            env.spoken[0].onstart({});                        // 压：1 × 0.3
            expect(bgm.volume).toBeCloseTo(0.3);
            bgm.volume = 0.25;                                // 这期间进战斗：playSound('battle-music') 设成 bgmVolume
            env.spoken[0].onend({});                          // 恢复 → 应该是 0.25（当前应有），不是 1
            expect(bgm.volume).toBe(0.25);
            // 没提供 getBgmVolume → 退回「恢复原值」
            const v2 = mk();
            bgm.volume = 0.6; v2.speak('重击', { force: true }); env.spoken[1].onstart({}); env.spoken[1].onend({});
            expect(bgm.volume).toBe(0.6);
        });

        test('onstart 之前就 cancel（连续两次 speak，第一次还没出声）：BGM 不该被第二次的 cancel 恢复成「没压过」的错值', () => {
            const v = mk();
            v.speak('重击');
            env.spoken[0].onstart({});                        // 压中
            vi.advanceTimersByTime(VOICE_THROTTLE_MS);
            v.speak('万剑归宗');                              // cancel 第一个 → 恢复
            expect(bgm.volume).toBe(0.4);
            env.spoken[1].onstart({});                        // 第二个开始 → 再压
            expect(bgm.volume).toBeCloseTo(0.12);
            env.spoken[1].onend({});
            expect(bgm.volume).toBe(0.4);
        });
    });

    // ========== 预录 clip ==========

    describe('预录 clip（voiceMode）', () => {
        test('S6a：clipUrlFor(voiceKey, gender) —— 男 / 缺省 → m/，女 → f/，路径 assets/audio/voice/skills/<g>/<key>.mp3；key 空 → null', async () => {
            const { clipUrlFor, genderKeyOf, VOICE_CLIP_DIR } = await import('../../src/audio/SkillVoicePlayer.js');
            expect(VOICE_CLIP_DIR).toBe('assets/audio/voice/skills');
            expect(genderKeyOf('男')).toBe('m');
            expect(genderKeyOf('女')).toBe('f');
            expect(genderKeyOf(undefined)).toBe('m');
            expect(genderKeyOf('')).toBe('m');
            expect(clipUrlFor('skill-13', '男')).toBe('assets/audio/voice/skills/m/skill-13.mp3');
            expect(clipUrlFor('skill-13', '女')).toBe('assets/audio/voice/skills/f/skill-13.mp3');
            expect(clipUrlFor('skill-13')).toBe('assets/audio/voice/skills/m/skill-13.mp3');
            expect(clipUrlFor(null, '女')).toBeNull();
            expect(clipUrlFor('', '女')).toBeNull();
            expect(clipUrlFor(13, '女')).toBeNull();
        });

        test("voiceMode='clip' 且有 clipUrl → 不走 TTS，播 <audio>（新建元素，type 按扩展名），onended 恢复 BGM", () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'clip' }, doc });
            v.speak('重击', { clipUrl: 'assets/audio/voice/skills/power_strike.mp3' });
            expect(env.synth.speak).not.toHaveBeenCalled();
            expect(doc.created.length).toBe(1);
            const audio = doc.created[0];
            expect(audio.src).toBe('assets/audio/voice/skills/power_strike.mp3');
            expect(audio.volume).toBe(1);
            audio.onplaying && audio.onplaying();
            expect(bgm.volume).toBeCloseTo(0.12);
            audio.onended && audio.onended();
            expect(bgm.volume).toBe(0.4);
        });

        test('2026-12-30 语音贴动画：speak 带 targetMs → clip 设 playbackRate（preservesPitch 变速不变调）；clip 时长没超就原速', () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'clip' }, doc });
            // clip 原速播 2.0s、动画窗口 1.1s → rate = 2.0/1.1 ≈ 1.82 → 夹到上限 1.6
            const a1 = (() => { v.speak('寂灭一击', { clipUrl: 'x1.mp3', clipMs: 2000, targetMs: 1100 }); return doc.created[0]; })();
            expect(a1.playbackRate).toBeCloseTo(1.6);
            expect(a1.preservesPitch).toBe(true);
            vi.advanceTimersByTime(VOICE_THROTTLE_MS);
            // clip 0.9s ≤ 动画 1.1s → 原速 1.0
            const a2 = (() => { v.speak('重击', { clipUrl: 'x2.mp3', clipMs: 900, targetMs: 1100 }); return doc.created[1]; })();
            expect(a2.playbackRate).toBeCloseTo(1.0);
            vi.advanceTimersByTime(VOICE_THROTTLE_MS);
            // clipMs 没带（未知时长）→ 原速，不猜
            const a3 = (() => { v.speak('玄剑诀', { clipUrl: 'x3.mp3', targetMs: 1100 }); return doc.created[2]; })();
            expect(a3.playbackRate).toBeCloseTo(1.0);
        });

        test('2026-12-30 语音贴动画：TTS 用 targetMs 推 rate（rate=字数×260ms/targetMs，夹 [1, 2]）', () => {
            const v = mk({ settings: { voiceMode: 'tts', voiceRate: 1.0 } });
            v.speak('寂灭一击', { targetMs: 1100 });   // 4 字 × 260 = 1040ms 原速就够 → rate 1.0×用户设置
            expect(env.spoken[0].rate).toBe(1.0);
            vi.advanceTimersByTime(VOICE_THROTTLE_MS);
            v.speak('鸿蒙紫气万剑归宗', { targetMs: 1100 });   // 8 字 × 260 = 2080ms / 1100 = 1.89 → <2 生效
            expect(env.spoken[1].rate).toBeCloseTo(1.89, 1);
        });

        test('clip 超时兜底放宽：已知 clipMs 时按 clipMs/rate + 1s，缺省仍 2.4s', () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'clip' }, doc });
            v.speak('万象归一', { clipUrl: 'x.mp3', clipMs: 3300, targetMs: 1100 });   // rate 1.6 → 播 3300/1.6≈2063ms
            vi.advanceTimersByTime(2800);
            const audio = doc.created[0];
            audio.onended && audio.onended();     // 没被超时掐（2800ms < 3300/1.6+1000≈3063ms）→ 正常收尾
            expect(bgm.volume).toBe(0.4);
        });

        test('2026-12-30 单位门集成：真实表量级（毫秒）→ 短念白原速 / 长念白压 1.6× / 超时兜底覆盖整个播放期', () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'clip' }, doc });
            // 秒单位回退时 clipMs=0.9 → 超时算出 1001ms → 念白 1s 整被掐（玩家报告「只播放一半」）；变速也恒不生效。
            // 本用例参数取自 skillClipDurations.js 真实毫秒值，任何一侧单位漂移都红。
            v.speak('重击', { clipUrl: 'a.mp3', clipMs: SKILL_CLIP_MS.m['skill-1'], targetMs: 1100 });   // 872ms ≤ 1100 → 原速
            expect(doc.created[0].playbackRate).toBeCloseTo(1);
            vi.advanceTimersByTime(VOICE_THROTTLE_MS);
            v.speak('万象归一', { clipUrl: 'b.mp3', clipMs: SKILL_CLIP_MS.f['skill-24'], targetMs: 600 }); // 3302/600=5.5 → 夹 1.6
            const audio = doc.created[1];
            expect(audio.playbackRate).toBeCloseTo(1.6);
            audio.onplaying && audio.onplaying();   // 假元素不自动派发，手动触发 → BGM 压低
            // 播放期 = 3302/1.6 ≈ 2064ms；超时兜底 = 2064+1000 ≈ 3064ms。推进 3s：不得掐（掐了会 pause + 恢复 BGM）
            vi.advanceTimersByTime(3000);
            expect(audio._paused).toBe(false);
            expect(bgm.volume).toBeCloseTo(0.12);
            vi.advanceTimersByTime(200);          // 3200ms > 3064ms → 兜底掐掉
            expect(audio._paused).toBe(true);
            expect(bgm.volume).toBe(0.4);
        });

        test("voiceMode='both'：有 clipUrl 用 clip，没有回落 TTS", () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'both' }, doc });
            v.speak('重击', { clipUrl: 'x.mp3' });
            expect(doc.created.length).toBe(1);
            expect(env.synth.speak).not.toHaveBeenCalled();
            vi.advanceTimersByTime(VOICE_THROTTLE_MS);
            v.speak('万剑归宗', {});
            expect(env.synth.speak).toHaveBeenCalledTimes(1);
        });

        test("voiceMode='clip' 但没有 clipUrl → 静默（不回落 TTS）", () => {
            const v = mk({ settings: { voiceMode: 'clip' } });
            expect(v.speak('重击', {})).toBe(false);
            expect(env.synth.speak).not.toHaveBeenCalled();
        });

        test("voiceMode='tts'：即使有 clipUrl 也走 TTS", () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'tts' }, doc });
            v.speak('重击', { clipUrl: 'x.mp3' });
            expect(env.synth.speak).toHaveBeenCalledTimes(1);
            expect(doc.created.length).toBe(0);
        });

        test('clip 的 type 按扩展名：.mp3 → audio/mpeg，.ogg → audio/ogg，.wav → audio/wav', () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'clip' }, doc });
            for (const u of ['a.mp3', 'b.ogg', 'c.wav']) { v.speak('x', { clipUrl: u }); vi.advanceTimersByTime(VOICE_THROTTLE_MS); }
            expect(doc.created.map(a => a.children[0].type)).toEqual(['audio/mpeg', 'audio/ogg', 'audio/wav']);
        });
    });

    // ========== 节流 / 关闭 / 不可用 ==========

    describe('节流 / 关闭 / 不可用', () => {
        test('1.5s 内第二次 speak 跳过（返回 false，不 cancel 也不 speak）', () => {
            const v = mk();
            v.speak('重击');
            env.spoken[0].onstart({});
            env.spoken[0].onend({});
            vi.advanceTimersByTime(1000);
            expect(v.speak('万剑归宗')).toBe(false);
            expect(env.synth.speak).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(500);
            expect(v.speak('万剑归宗')).toBe(true);
            expect(env.synth.speak).toHaveBeenCalledTimes(2);
        });

        test('speak 传 { force: true } 不节流（预留给设置面板试听）', () => {
            const v = mk();
            v.speak('重击');
            env.spoken[0].onend({});
            expect(v.speak('重击', { force: true })).toBe(true);
        });

        test("voiceMode='off' → 静默：不 speak、不 cancel、BGM 不动", () => {
            const v = mk({ settings: { voiceMode: 'off', voiceVolume: 1, voiceRate: 1 } });
            expect(v.speak('重击')).toBe(false);
            expect(env.synth.speak).not.toHaveBeenCalled();
            expect(env.synth.cancel).not.toHaveBeenCalled();
            expect(bgm.volume).toBe(0.4);
        });

        test('无 synth（浏览器不支持）→ 静默且不炸；构造时不调 getVoices', () => {
            const v = mk({ synth: null, SpeechSynthesisUtterance: undefined });
            expect(v.speak('重击')).toBe(false);
            expect(v.isPlaying).toBe(false);
        });

        test('空文本 → 静默', () => {
            const v = mk();
            expect(v.speak('')).toBe(false);
            expect(v.speak(null)).toBe(false);
            expect(env.synth.speak).not.toHaveBeenCalled();
        });

        test('stop()：cancel 当前 + 恢复 BGM + 清超时；没在播时调也不炸', () => {
            const v = mk();
            v.stop();
            v.speak('重击');
            env.spoken[0].onstart({});
            v.stop();
            expect(env.synth.cancel).toHaveBeenCalled();
            expect(bgm.volume).toBe(0.4);
            expect(v.isPlaying).toBe(false);
            const n = env.synth.cancel.mock.calls.length;
            vi.advanceTimersByTime(5000);
            expect(env.synth.cancel.mock.calls.length).toBe(n);
        });

        test('setSettings 运行时切换 voiceMode 生效（设置面板下拉）', () => {
            const v = mk();
            v.setSettings({ voiceMode: 'off', voiceVolume: 0.5, voiceRate: 1 });
            expect(v.speak('重击')).toBe(false);
        });
    });

    // ========== 2026-12-31 喊话独立通道（bark）==========

    describe('喊话独立通道（bark:true）', () => {
        test('speak 带 bark:true：正在念技能念白时不被掐掉（念白优先，喊话静默放弃）', () => {
            const v = mk();
            v.speak('万剑归宗');                 // 念白在播
            env.spoken[0].onstart({});
            expect(v.speak('先退，不恋战。', { force: true, bark: true })).toBe(false);
            expect(env.synth.speak).toHaveBeenCalledTimes(1);   // 念白不受影响
            expect(v.isPlaying).toBe(true);                    // 念白还在播
        });

        test('speak 带 bark:true：没念白在播 → 正常播喊话；技能念白来了 → 掐掉喊话（念白优先）', () => {
            const v = mk();
            expect(v.speak('先退，不恋战。', { force: true, bark: true })).toBe(true);
            env.spoken[0].onstart({});
            v.speak('万剑归宗');                 // 念白不带 bark → 单通道 stop 掐掉喊话
            expect(env.synth.speak).toHaveBeenCalledTimes(2);
            expect(env.synth.cancel).toHaveBeenCalled();        // 喊话被 cancel
        });

        test('cancelBark()：掐掉在播的喊话 TTS，不动技能念白', () => {
            const v = mk();
            v.speak('万剑归宗');                 // 念白
            env.spoken[0].onstart({});
            v.cancelBark();
            expect(env.synth.cancel).not.toHaveBeenCalled();   // 念白不受影响
            expect(v.isPlaying).toBe(true);
            vi.advanceTimersByTime(5000);        // 念白播完（超时兜底清场）
            v.speak('先退，不恋战。', { force: true, bark: true });   // 喊话顶上
            env.spoken[1].onstart({});
            v.cancelBark();
            expect(env.synth.cancel).toHaveBeenCalled();       // 喊话被 cancel
            expect(v.isPlaying).toBe(false);
        });

        test('cancelBark()：喊话 clip 在播 → pause + remove；没在播时调也不炸', () => {
            const doc = makeDoc();
            const v = mk({ settings: { voiceMode: 'clip', voiceVolume: 1, voiceRate: 1 }, doc });
            v.speak('先退，不恋战。', { clipUrl: 'assets/audio/voice/barks/f/leave-1.wav', force: true, bark: true });
            expect(doc.created).toHaveLength(1);
            v.cancelBark();
            expect(doc.created[0]._paused).toBe(true);         // pause 了
            const n = doc.created.length;
            v.cancelBark();                                    // 幂等不炸
            expect(doc.created.length).toBe(n);
        });
    });
});

/** 极简 document：createElement('audio') 返回带 play/pause/load、可 dispatchEvent 的假元素 */
function makeDoc() {
    const created = [];
    const mkEl = (tag) => {
        const el = {
            tagName: tag.toUpperCase(), children: [], listeners: {}, volume: 1, src: '', preload: '', _paused: true,
            appendChild(c) { this.children.push(c); if (c.tagName === 'SOURCE') this.src = c.src; return c; },
            addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
            removeEventListener(t, fn) { (this.listeners[t] || []).filter(f => f !== fn); },
            dispatchEvent(e) { for (const fn of (this.listeners[e.type] || [])) fn(e); },
            pause() { this._paused = true; },
            play() { this._paused = false; return Promise.resolve(); },
            load() {},
            remove() {},
        };
        return el;
    };
    return {
        created,
        createElement(tag) { const el = mkEl(tag); if (tag === 'audio') { el.__sources = []; created.push(el); } return el; },
        body: { appendChild() {} },
    };
}
