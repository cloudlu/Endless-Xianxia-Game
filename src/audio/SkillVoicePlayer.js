/**
 * SkillVoicePlayer — 技能名语音（battle-presentation.md §四）
 *
 * Voice 通道，和 SFX 通道（AudioManager → AudioSystem.playSound）并行：
 *   - TTS 先行：window.speechSynthesis，只认 lang 以 zh 开头的音色，没有就静默（不读拼音 / 英文）
 *   - 预录 clip：SKILL_FX[imageId].voiceKey + 玩家性别 → clipUrlFor() → <audio> 播 mp3，不走 TTS；voiceMode 控制来源
 *   - 单通道：新语音直接 cancel() 旧的，不排队
 *   - BGM 压低：onstart 把 bgmEl（#battle-music）音量压到 30%，onend / onerror / 超时恢复；没语音可播时不压
 *   - 节流：1.5s 内第二次跳过（自动战斗 / 连点刷屏）
 *   - 不可用降级：无 speechSynthesis / 无中文音色 / voiceMode='off' → 静默，返回 false，SFX 不受影响
 *
 * 纯 JS、依赖注入（synth / SpeechSynthesisUtterance / bgmEl / doc / settings），不碰 PIXI、不碰 DOM 查询。
 * 由 AudioManager 持有；browser 全局在工厂函数 defaultDeps() 里取，测试传假对象。
 */

export const VOICE_THROTTLE_MS = 1500;
export const VOICE_MIN_TIMEOUT_MS = 1200;
export const VOICE_MS_PER_CHAR = 260;
export const BGM_DUCK_RATIO = 0.3;

/** 预录念白 clip 目录：assets/audio/voice/skills/{m|f}/<voiceKey>.mp3（S6a；文件可由开发者录音同名替换） */
export const VOICE_CLIP_DIR = 'assets/audio/voice/skills';

/** '男' → 'm'，'女' → 'f'，其它（老存档 / 缺省）→ 'm'。和 GruntBank.genderKey 同一规则 */
export function genderKeyOf(gender) {
    return gender === '女' ? 'f' : 'm';
}

/**
 * 按 voiceKey + 性别拼预录念白地址（S6a）。逻辑层只发 voiceKey，性别在表现层补——逻辑层不读 _user。
 * @param {string|null} voiceKey  SKILL_FX[id].voiceKey（如 'skill-13'）
 * @param {string} [gender]       game._user.gender（'男' / '女'）
 * @returns {string|null}         key 为空 → null（调用方回落 TTS / 静默）
 */
export function clipUrlFor(voiceKey, gender) {
    if (!voiceKey || typeof voiceKey !== 'string') return null;
    return `${VOICE_CLIP_DIR}/${genderKeyOf(gender)}/${voiceKey}.mp3`;
}

export class SkillVoicePlayer {
    /**
     * @param {object} deps
     * @param {SpeechSynthesis|null} [deps.synth]        缺省 window.speechSynthesis
     * @param {Function}            [deps.SpeechSynthesisUtterance]
     * @param {HTMLAudioElement}    [deps.bgmEl]          #battle-music，用于压低 / 恢复
     * @param {Document}            [deps.doc]            创建 clip 的 <audio>，缺省 document
     * @param {object}              [deps.settings]       { voiceMode, voiceVolume, voiceRate }（settings.audio）
     */
    constructor(deps = {}) {
        const d = { ...defaultDeps(), ...deps };
        this.synth = d.synth || null;
        this.SpeechSynthesisUtterance = d.SpeechSynthesisUtterance || null;
        this.bgmEl = d.bgmEl || null;
        this.doc = d.doc || null;
        this.getBgmVolume = typeof d.getBgmVolume === 'function' ? d.getBgmVolume : null;   // 恢复 BGM 时问「当前应是多少」
        this.settings = { voiceMode: 'off', voiceVolume: 1, voiceRate: 1.05, ...(d.settings || {}) };

        this.voices = [];
        this._zhVoice = null;
        this._current = null;           // 当前 utterance 或 clip <audio>
        this._currentKind = null;       // 'tts' | 'clip'
        this._timeout = null;
        this._bgmOriginalVolume = null; // 压低时记原音量；null = 当前没压
        this._lastSpeakAt = -Infinity;
        this.THROTTLE_MS = VOICE_THROTTLE_MS;

        // getVoices() 可能首次为空（异步）：构造即取一次 + 挂 voiceschanged 监听
        if (this.synth && typeof this.synth.getVoices === 'function') {
            this._refreshVoices();
            if (typeof this.synth.addEventListener === 'function') {
                this._onVoicesChanged = () => this._refreshVoices();
                this.synth.addEventListener('voiceschanged', this._onVoicesChanged);
            }
        }
    }

    /** 重新取音色表，挑中文音色：优先精确 zh-CN，否则第一个 zh* */
    _refreshVoices() {
        try {
            const all = this.synth.getVoices() || [];
            this.voices = Array.isArray(all) ? all : [];
        } catch (e) {
            this.voices = [];
        }
        const zh = this.voices.filter(v => typeof v?.lang === 'string' && v.lang.toLowerCase().startsWith('zh'));
        this._zhVoice = zh.find(v => v.lang.toLowerCase() === 'zh-cn') || zh[0] || null;
    }

    setSettings(settings) {
        Object.assign(this.settings, settings || {});
    }

    get isPlaying() {
        return this._current !== null;
    }

    /** 有没有中文音色可用（设置面板显示「当前设备不支持朗读」用） */
    get hasZhVoice() {
        return !!this._zhVoice;
    }

    /**
     * 朗读一句。
     * @param {string} text          朗读文本（技能名或台词）
     * @param {object} [opts]
     * @param {string} [opts.clipUrl]  预录 clip 地址；voiceMode 允许时优先
     * @param {number} [opts.clipMs]   clip 实际时长 ms（素材库实测；用于贴动画变速 + 超时兜底，缺省不变速）
     * @param {number} [opts.targetMs] 技能动画窗口 ms（2026-12-30 语音贴动画：clip 比窗口长就变速不变调压进去）
     * @param {boolean} [opts.force]   跳过节流（设置面板试听）
     * @returns {boolean} 是否真的开始播了（false = 静默跳过）
     */
    speak(text, opts = {}) {
        const mode = this.settings.voiceMode ?? 'off';
        if (mode === 'off') return false;
        if (!text || typeof text !== 'string') return false;

        const clipUrl = opts.clipUrl || null;
        const wantClip = (mode === 'clip' || mode === 'both') && !!clipUrl;
        if (mode === 'clip' && !clipUrl) return false;       // 仅预录：没有 clip 就静默，不回落 TTS
        if (wantClip && !this.doc) return false;

        const useTts = !wantClip && (mode === 'tts' || mode === 'both');
        if (useTts && (!this.synth || !this.SpeechSynthesisUtterance || !this._zhVoice)) return false;

        const now = Date.now();
        // bark 喊话不占念白节流（喊话冷却由 AudioManager 按声源管）；force 跳节流（试听）
        if (!opts.bark && !opts.force && now - this._lastSpeakAt < this.THROTTLE_MS) return false;
        if (!opts.bark) this._lastSpeakAt = now;

        // 喊话独立通道（2026-12-31）：bark 让路——念白在播时喊话静默放弃（念白优先，不叠两道人声）。
        if (opts.bark && this._current) return false;

        if (opts.bark) {
            // bark 不走下面的单通道 stop()：不能反过来掐掉别的语音；clip 喊话也打 bark 标记
            const okBark = wantClip ? this._playClip(clipUrl, opts) : this._speakTts(text, opts);
            if (okBark) this._currentBark = true;
            return okBark;
        }

        this.stop();                                          // 单通道：cancel 旧的（会顺带恢复 BGM）

        if (wantClip) return this._playClip(clipUrl, opts);
        return this._speakTts(text, opts);
    }

    _speakTts(text, opts = {}) {
        let u;
        try {
            u = new this.SpeechSynthesisUtterance(text);
        } catch (e) {
            return false;
        }
        u.lang = 'zh-CN';
        u.voice = this._zhVoice;
        u.volume = Number.isFinite(this.settings.voiceVolume) ? this.settings.voiceVolume : 1;
        // 2026-12-30 语音贴动画：估算语速 = 字数×260ms / 动画窗口，夹 [1, 2]（TTS 引擎 rate<1 会拖；>2 变调难听）。
        // 没带 targetMs → 维持用户设置的 voiceRate（设置面板 0.5~2 可调）。
        const userRate = Number.isFinite(this.settings.voiceRate) ? this.settings.voiceRate : 1.05;
        if (Number.isFinite(opts.targetMs) && opts.targetMs > 0) {
            const est = text.length * VOICE_MS_PER_CHAR;
            u.rate = Math.max(1, Math.min(2, (est / opts.targetMs) * userRate));
        } else {
            u.rate = userRate;
        }

        u.onstart = () => this._onVoiceStart();
        u.onend = () => this._onVoiceEnd();
        u.onerror = () => this._onVoiceEnd();
        this._current = u;
        this._currentKind = 'tts';
        try {
            this.synth.speak(u);
        } catch (e) {
            this._current = null;
            this._currentKind = null;
            return false;
        }
        // 超时兜底：浏览器可能既不 onend 也不 onerror（Chrome 已知）；onend 里 clearTimeout
        this._armTimeout(Math.max(VOICE_MIN_TIMEOUT_MS, text.length * VOICE_MS_PER_CHAR));
        return true;
    }

    _playClip(url, opts = {}) {
        const audio = this.doc.createElement('audio');
        audio.preload = 'auto';
        audio.volume = Number.isFinite(this.settings.voiceVolume) ? this.settings.voiceVolume : 1;
        // 2026-12-30 语音贴动画：clip 比动画窗口长 → 变速不变调压进去（rate 夹 [1, 1.6]——>1.6 听感发急）。
        // clipMs 缺省（未知时长）→ 原速，不猜。浏览器不认 preservesPitch 也不报错（老 API 会忽略）。
        const clipMs = Number.isFinite(opts.clipMs) && opts.clipMs > 0 ? opts.clipMs : null;
        const targetMs = Number.isFinite(opts.targetMs) && opts.targetMs > 0 ? opts.targetMs : null;
        let rate = 1;
        if (clipMs && targetMs && clipMs > targetMs) rate = Math.min(1.6, clipMs / targetMs);
        audio.playbackRate = rate;
        audio.preservesPitch = true;   // 变速不变调；不认此属性的浏览器赋值无副作用（老 Safari 用 webkitPreservesPitch，忽略即可）
        const source = this.doc.createElement('source');
        source.src = url;
        source.type = mimeFor(url);
        audio.appendChild(source);
        if (this.doc.body && typeof this.doc.body.appendChild === 'function') this.doc.body.appendChild(audio);

        audio.onplaying = () => this._onVoiceStart();
        audio.onended = () => this._onVoiceEnd(true);
        audio.onerror = () => this._onVoiceEnd(true);
        this._current = audio;
        this._currentKind = 'clip';
        const p = audio.play ? audio.play() : null;
        if (p && typeof p.catch === 'function') {
            p.catch(() => this._onVoiceEnd(true));
        }
        // 超时兜底按实际播放时长算（clipMs / rate + 1s 余量）；不知道时长维持旧值 2.4s——
        // 之前写死 2.4s 会把 2.3s+ 的长念白在收尾前掐掉（onended 不来 → BGM 一直压着）。
        this._armTimeout(clipMs ? (clipMs / rate) + 1000 : VOICE_MIN_TIMEOUT_MS * 2);
        return true;
    }

    _armTimeout(ms) {
        this._clearTimeout();
        this._timeout = setTimeout(() => {
            this._timeout = null;
            // 超时：认为卡死 → cancel 并恢复 BGM（先记下 kind 再清字段）
            const kind = this._currentKind;
            const cur = this._current;
            this._current = null;
            this._currentKind = null;
            this._restoreBgm();
            if (kind === 'tts' && this.synth) {
                try { this.synth.cancel(); } catch (e) { /* noop */ }
            } else if (kind === 'clip' && cur && typeof cur.pause === 'function') {
                try { cur.pause(); } catch (e) { /* noop */ }
            }
        }, ms);
    }

    _clearTimeout() {
        if (this._timeout !== null) {
            clearTimeout(this._timeout);
            this._timeout = null;
        }
    }

    _onVoiceStart() {
        this._duckBgm();
    }

    _onVoiceEnd(removeEl = false) {
        this._clearTimeout();
        const el = this._current;
        this._current = null;
        this._currentKind = null;
        this._restoreBgm();
        if (removeEl && el && el !== null && typeof el.remove === 'function' && el.tagName === 'AUDIO') {
            try { el.remove(); } catch (e) { /* noop */ }
        }
    }

    _duckBgm() {
        if (!this.bgmEl || this._bgmOriginalVolume !== null) return;
        this._bgmOriginalVolume = this.bgmEl.volume;
        this.bgmEl.volume = this._bgmOriginalVolume * BGM_DUCK_RATIO;
    }

    _restoreBgm() {
        if (!this.bgmEl || this._bgmOriginalVolume === null) return;
        // 优先恢复到「当前应有的 BGM 音量」（getBgmVolume：AudioSystem 按 settings.audio.bgmVolume 算）——
        // 压低期间 BGM 可能已被重新设置（试听还在播时进战斗：playSound('battle-music') 已把音量设成 bgmVolume），不能覆盖回旧值
        const target = this.getBgmVolume ? this.getBgmVolume() : this._bgmOriginalVolume;
        this.bgmEl.volume = (typeof target === 'number' && Number.isFinite(target)) ? Math.max(0, Math.min(1, target)) : this._bgmOriginalVolume;
        this._bgmOriginalVolume = null;
    }

    /**
     * 掐掉在播的喊话（2026-12-31：玩家手动出招 → 喊话让路操作）。
     * 只掐带 bark 标记的（_currentBark），技能念白不受影响。幂等。
     */
    cancelBark() {
        if (!this._currentBark) return false;
        this._currentBark = false;
        this.stop();
        return true;
    }

    /** 停止当前语音（cancel / pause）+ 恢复 BGM + 清超时。幂等。 */
    stop() {
        this._clearTimeout();
        const cur = this._current;
        const kind = this._currentKind;
        this._current = null;
        this._currentKind = null;
        this._currentBark = false;
        this._restoreBgm();
        if (!cur) return;
        if (kind === 'tts' && this.synth) {
            try { this.synth.cancel(); } catch (e) { /* noop */ }
        } else if (kind === 'clip') {
            try { cur.pause(); if (typeof cur.remove === 'function') cur.remove(); } catch (e) { /* noop */ }
        }
    }

    /** 释放：stop + 摘 voiceschanged 监听 */
    destroy() {
        this.stop();
        if (this.synth && this._onVoicesChanged && typeof this.synth.removeEventListener === 'function') {
            this.synth.removeEventListener('voiceschanged', this._onVoicesChanged);
        }
        this._onVoicesChanged = null;
    }
}

/** 按扩展名给 <source type>（audio.js::playSkillSound 写死 audio/mpeg，这里 clip 不限 mp3） */
export function mimeFor(url) {
    const m = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(String(url || ''));
    const ext = (m ? m[1] : '').toLowerCase();
    return { mp3: 'audio/mpeg', mpeg: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm' }[ext] || '';
}

function defaultDeps() {
    const w = typeof window !== 'undefined' ? window : {};
    return {
        synth: w.speechSynthesis || null,
        SpeechSynthesisUtterance: typeof w.SpeechSynthesisUtterance === 'function' ? w.SpeechSynthesisUtterance : null,
        bgmEl: typeof document !== 'undefined' ? document.getElementById('battle-music') : null,
        doc: typeof document !== 'undefined' ? document : null,
    };
}
