/**
 * AudioManager - 事件驱动的音频管理系统
 *
 * 功能：
 * - 监听战斗事件，自动播放对应音效
 * - 解耦音频播放逻辑和游戏逻辑
 * - 支持音效配置和扩展
 */

import { SkillVoicePlayer, clipUrlFor } from './SkillVoicePlayer.js';
import { pickUrl as pickGrunt } from './GruntBank.js';
import { SKILL_CLIP_MS } from './skillClipDurations.js';
import { pickBark } from './BarkBank.js';
import { pickPetVoice } from './PetVoiceBank.js';

// 2026-12-31 喊话贴窗口：enter 目标 2.5s（入场词与 BGM/开战音效叠，长了糊）/ 其它 2.0s；
// clip 比窗口长 → playbackRate 变速不变调压进去（夹 1.4×——喊话是「喊」，比念白 1.6× 更紧）。
const BARK_WINDOW_ENTER_MS = 2500;
const BARK_WINDOW_TALK_MS = 2000;

// barks 实测时长表（毫秒）：src/audio/barkClipDurations.js（scripts/audio/gen-bark-durations.mjs 生成）。
// 没有时长 → 原速照播，不猜。
import { BARK_CLIP_MS } from './barkClipDurations.js';

// 2026-12-30 语音贴动画：motion → 动画窗口 ms（battle2d-anim.js 实测总时长——
//   projectile 蓄力400+飞400+落点300=1100（quick 飞行 260 → 总 960，取整窗口 1100 统一）；
//   rush-multi 冲300+斩170×3+停60+回300=1170；sword-rain 起300+错110+落400+闪200=1010；
//   cast-aura/heal/self 600。melee / 未知 → default（普攻不念名，default 只是兜底）。
// 语音 ≥ 窗口 → 播放端变速压进去；语音 < 窗口 → 原速照播（不拉伸）。
const MOTION_WINDOW_MS = {
    projectile: 1100,
    'rush-multi': 1170,
    'sword-rain': 1010,
    'cast-aura': 600,
    'cast-heal': 600,
    'cast-self': 600,
    default: 1100,
};

// AudioManager 核心类
class AudioManager {
    // voiceDeps（S2 技能语音）：透传给 SkillVoicePlayer 的依赖注入（synth / SpeechSynthesisUtterance / bgmEl / doc），
    // 测试传假对象；缺省由 SkillVoicePlayer 自己从 window / document 取
    constructor(game, voiceDeps = null) {
        this.game = game;
        this.eventManager = null;
        this.listeners = [];

        // 技能名语音（battle-presentation.md §四）：battle:skill 延迟 120ms 让释放音先出声；普攻 / 非手动不读
        this.VOICE_DELAY_MS = 120;
        this.voiceTimers = new Set();
        this.voicePlayer = null;
        this._voiceDeps = voiceDeps;

        // 喝声层（S6a）：每次释放按系随机播一条真人录音；GruntBank 没登记素材 → 静默。rng 可注入（测试）
        this.GRUNT_VOLUME = 0.9;
        this._gruntRng = Math.random;

        // 战斗喊话层（2026-12-31，battle-presentation.md §十六）：BarkBank 挑一条（真人 wav 或 TTS 回落），
        // 独立 <audio> / 独立 TTS 通道（bark:true——不占 SkillVoicePlayer 单通道，不与技能念白互掐）。
        // 同刻去重不再需要：怪物线延迟 700ms 错开；冷却按声源分离。
        this.BARK_VOLUME = 0.9;
        this.BARK_COOLDOWN_MS = 8000;
        this.BARK_MONSTER_DELAY_MS = 700;
        this._barkRng = Math.random;
        this._lastBarkAt = {};        // srcKey → 上次播的时刻（player / monster 分离）
        this.barkTimers = new Set();  // 怪物延迟播放的定时器（destroy 清理）

        // 宠物语音层（2026-12-31，§十七）：宠物每次出手随机一条（真人 wav 缺 → TTS 一句话版）。
        this.PET_VOICE_VOLUME = 0.9;
        this.PET_VOICE_COOLDOWN_MS = 6000;
        this._lastPetVoiceAt = 0;
        this._petVoiceManifestOverride = null;   // 测试注入口（真人版在库用例临时登记）

        // 音效配置映射
        this.soundConfig = {
            // 战斗事件 → 音效ID映射
            'battle:attack': {
                soundId: 'attack-sound',
                volume: 1,
                timeout: 200
            },
            'battle:victory': {
                soundId: 'victory-sound',
                volume: 1,
                timeout: 1000
            },
            'battle:defeat': {
                soundId: 'defeat-sound',
                volume: 1,
                timeout: 1000
            }
        };

        // 技能类型 → 音效ID映射（payload 没带 soundId 时的 fallback，同时是 soundId 的白名单）
        // 2026-12-20：键是 realmSkills[].type，恢复系是 'recovery' 不是 'heal'——之前写错导致 skill-heal-sound 播放次数为 0
        this.skillSoundMap = {
            'attack': 'attack-sound',
            'defense': 'skill-defense-sound',
            'recovery': 'skill-heal-sound',      // realmSkills[].type 的真实值（2026-12-20 修：之前只有下面的 'heal' 别名，真实技能匹配不到）
            'heal': 'skill-heal-sound',          // 别名，保留给旧调用方 / 测试
            'special': 'skill-special-sound',
            '1': 'skill-1-sound',
            '2': 'skill-2-sound',
            '3': 'skill-3-sound',
            '0': 'skill-0-sound'
        };
        // S5：每技能专属音效 skill-sfx-1..24（SkillFx.SKILL_FX[imageId].soundId）也进白名单；
        // 旧的 7 个共享 id 仍保留（type / element fallback 用）。表与白名单的一致性由 SkillFx.test.js 锁住。
        this.knownSkillSounds = new Set(Object.values(this.skillSoundMap));
        for (let i = 1; i <= 24; i++) this.knownSkillSounds.add(`skill-sfx-${i}`);

        // battle:damage 去重：多敌人 AOE 同一回合多次飘字只响一次命中音（窗口内按 timestamp 去重）
        this.lastHitSoundAt = -Infinity;
        this.HIT_SOUND_WINDOW_MS = 80;
        // 战斗结束：battle-end-sound 先出这么久，再叠 victory / defeat
        this.END_SOUND_LEAD_MS = 150;
        this.endSoundTimers = new Set();
    }

    /**
     * 初始化 - 注册所有事件监听器
     */
    init(eventManager) {
        if (!eventManager) {
            console.warn('AudioManager: eventManager未提供');
            return;
        }

        this.eventManager = eventManager;

        // 技能名语音：从 settings.audio 读 voiceMode / voiceVolume / voiceRate（老存档没有 settings.audio → 全默认 = off）
        // getBgmVolume：语音结束恢复 BGM 时问「当前应是多大」= settings.audio.bgmVolume（和 AudioSystem.playSound('battle-music') 同一来源）
        this.voicePlayer = new SkillVoicePlayer({
            ...(this._voiceDeps || {}),
            settings: this.readVoiceSettings(),
            getBgmVolume: () => {
                const v = this.game?.persistentState?.settings?.audio?.bgmVolume;
                return typeof v === 'number' ? v : null;
            },
        });

        // 注册战斗音效监听器
        this.registerBattleSounds();

        console.log('AudioManager 初始化完成');
    }

    /**
     * 注册战斗音效监听器
     */
    registerBattleSounds() {
        // 攻击音效
        this.addListener('battle:attack', (event) => {
            this.playSound('attack-sound', 1, 200);
        });

        // 技能音效
        // 优先级：payload.soundId（combatlogic 按 SkillFx 表查出的每技能专属音效，须在白名单内）
        //        > soundUrl（预录 clip）> type / element fallback
        this.addListener('battle:skill', (event) => {
            const { soundUrl, soundId, skillTreeType, skillElement, voice, voiceLine, voiceKey, manual, skillName, motion } = event.data;
            // 手动出招 → 掐掉在播的喊话（操作优先，喊话让路；自动战斗不掐——怪物喊话不被系统自己误杀）
            if (manual && this.voicePlayer && typeof this.voicePlayer.cancelBark === 'function') this.voicePlayer.cancelBark();
            this.scheduleSkillVoice({ voice, voiceLine, voiceKey, manual, skillName, motion });
            // 喝声层（S6a）：释放瞬间随机一条真人发力声，和释放音效叠放。
            // 2026-12-23 收敛：只给**普攻**（voice=false——技能念名代替喝声，两道人声不叠加）；
            // 载荷缺 skillTreeType（普攻路径真实形态）→ 缺省 attack。
            if (voice !== true) this.playGrunt(skillTreeType || 'attack');

            if (soundId && this.knownSkillSounds.has(soundId)) {
                this.playSound(soundId, 0.8, 300);
                return;
            }
            if (soundId) {
                console.warn(`AudioManager: payload.soundId "${soundId}" 不在已知列表，回落 type/element`);
            }

            // 如果有自定义音效URL，使用playSkillSound
            if (soundUrl) {
                this.playSkillSound(soundUrl);
                return;
            }

            // 根据技能类型和元素选择音效
            if (skillTreeType === 'defense') {
                this.playSound('skill-defense-sound', 0.7, 300);
            } else if (skillTreeType === 'recovery' || skillTreeType === 'heal') {
                this.playSound('skill-heal-sound', 0.6, 300);
            } else if (skillTreeType === 'special') {
                this.playSound('skill-special-sound', 0.6, 300);
            } else {
                // 攻击系：根据元素类型选择音效
                if (skillElement === 'fire') {
                    this.playSound('skill-1-sound', 0.8, 300);
                } else if (skillElement === 'ice') {
                    this.playSound('skill-2-sound', 0.7, 300);
                } else if (skillElement === 'thunder') {
                    this.playSound('skill-3-sound', 0.7, 300);
                } else {
                    // 默认攻击音效
                    this.playSound('skill-0-sound', 0.7, 300);
                }
            }
        });

        // 胜利 / 失败：battle-end-sound 先出头（150ms），再叠胜利 / 失败音（battle-presentation.md §三.2(c)，原本零引用的 wav）
        const playEndThen = (soundId) => {
            this.playSound('battle-end-sound', 0.8, 600);
            const t = setTimeout(() => {
                this.endSoundTimers.delete(t);
                this.playSound(soundId, 1, 1000);
            }, this.END_SOUND_LEAD_MS);
            this.endSoundTimers.add(t);
        };
        this.addListener('battle:victory', (event) => { playEndThen('victory-sound'); this.scheduleBark('win', { src: 'player' }); });

        // 失败音效
        this.addListener('battle:defeat', (event) => { playEndThen('defeat-sound'); this.scheduleBark('lose', { src: 'player' }); });

        // 入场喊话（§十六）：battle2d.js createBattleScene 战斗场景建好时 emit（玩家 + 怪物各一次机会，同刻去重挡叠音）
        this.addListener('battle:enter', () => {
            this.scheduleBark('enter', { src: 'player' });
            this.scheduleBark('enter', { src: 'monster' });
        });

        // 撤退喊话（§十六）：fleeBattle 成功离开时 emit
        this.addListener('battle:leave', () => this.scheduleBark('leave', { src: 'player' }));

        // 宠物攻击语音（§十七）：executePetAttack 冲锋动画起点 emit；payload.petId 缺省查 pets[0].typeId
        this.addListener('battle:pet-attack', (event) => {
            const data = event.data || {};
            const petId = data.petId
                || ((this.game.transientState.pets && this.game.transientState.pets[0] && this.game.transientState.pets[0].typeId) || null);
            this.schedulePetVoice(petId);
        });

        // 突破（2026-12-27 用户 report「突破应该有声音」）：此前 player:breakthrough 没人监听，突破静默。
        // 与战斗胜利同构：battle-end-sound 先出头（150ms），再叠 levelup-sound（升级音色，比 victory 更「进阶」感）
        this.addListener('player:breakthrough', () => {
            this.playSound('battle-end-sound', 0.8, 600);
            const t = setTimeout(() => {
                this.endSoundTimers.delete(t);
                this.playSound('levelup-sound', 1, 2000);
            }, this.END_SOUND_LEAD_MS);
            this.endSoundTimers.add(t);
        });

        // 命中音效（battle-presentation.md §三.2(b)）：showDamage 每次飘字都发 battle:damage
        //   crit → critical-explosion-sound；red / white（受伤 / 免伤白字）→ hit-impact-sound；green（治疗）/ 其它不响
        //   多敌人 AOE 同一回合多次飘字 → HIT_SOUND_WINDOW_MS 内只响一次
        this.addListener('battle:damage', (event) => {
            const { type, timestamp } = event.data || {};
            if (type !== 'crit' && type !== 'red' && type !== 'white') return;
            const now = typeof timestamp === 'number' ? timestamp : Date.now();
            if (now - this.lastHitSoundAt < this.HIT_SOUND_WINDOW_MS) return;
            this.lastHitSoundAt = now;
            if (type === 'crit') {
                this.playSound('critical-explosion-sound', 0.6, 400);
            } else {
                this.playSound('hit-impact-sound', 0.5, 300);
            }
        });

        // 闪避成功（敌方攻击被玩家闪避，battle2d / game.js 的 createDodgeEffect 调用点发）
        // 注意：battle:dodge 是 CombatEngine.calculateDodgeSkill 的「闪避姿态激活」事件（技能音已由 battle:skill 播），不在这里接
        this.addListener('battle:dodge-success', () => {
            this.playSound('dodge-sound', 0.5, 300);
        });

        // 护盾破碎
        this.addListener('battle:shield-break', () => {
            this.playSound('shield-break-sound', 0.6, 400);
        });

        // 击杀
        this.addListener('battle:kill', () => {
            this.playSound('enemy-death-sound', 0.6, 400);
        });
    }

    /**
     * settings.audio 的语音三项（voiceMode / voiceVolume / voiceRate）；没有 settings.audio → 默认 off（老存档）
     */
    readVoiceSettings() {
        const a = this.game?.persistentState?.settings?.audio;
        return {
            voiceMode: a?.voiceMode ?? 'off',
            voiceVolume: a?.voiceVolume ?? 1,
            voiceRate: a?.voiceRate ?? 1.05,
        };
    }

    /** 设置面板改了 settings.audio 之后调（或 AudioManager 构造后 settings 才到） */
    syncVoiceSettings() {
        if (this.voicePlayer) this.voicePlayer.setSettings(this.readVoiceSettings());
    }

    /**
     * 技能名语音：延迟 VOICE_DELAY_MS 让释放音先出声。只手动释放（manual !== false）且 payload.voice 为 true 的技能读；普攻不读。
     * 预录 clip（S6a）：payload.voiceKey + 玩家性别 → clipUrlFor()；性别在表现层补（逻辑层不读 _user）。
     * 2026-12-30 语音贴动画：payload.motion → 动画窗口 targetMs + SKILL_CLIP_MS 查素材实测时长 →
     * speak({ targetMs, clipMs })——clip 比窗口长就在播放端变速不变调压进去（素材不动）。
     * manual=true（手点，技能自带冷却）→ force 跳过 1.5s 节流；自动战斗 manual=false 根本不排语音。
     * 返回是否排了语音（测试用）。
     */
    scheduleSkillVoice({ voice, voiceLine, voiceKey, manual, skillName, motion } = {}) {
        if (!this.voicePlayer || voice !== true || manual !== true) return false;
        const text = voiceLine || skillName || '';
        if (!text) return false;
        const clipUrl = clipUrlFor(voiceKey, this.playerGender());
        const targetMs = MOTION_WINDOW_MS[motion] ?? MOTION_WINDOW_MS.default;
        const g = (this.playerGender() === '女') ? 'f' : 'm';
        const clipMs = (voiceKey && SKILL_CLIP_MS[g] && SKILL_CLIP_MS[g][voiceKey]) || null;
        const t = setTimeout(() => {
            this.voiceTimers.delete(t);
            if (!this.voicePlayer) return;
            this.voicePlayer.speak(text, { clipUrl, targetMs, clipMs, force: true });
        }, this.VOICE_DELAY_MS);
        this.voiceTimers.add(t);
        return true;
    }

    /** 玩家性别（和立绘 qart.js::heroUrl 同一来源 game._user.gender）；没有 → undefined → clipUrlFor 缺省男 */
    playerGender() {
        const u = this.game && this.game._user;
        return (u && typeof u.gender === 'string') ? u.gender : undefined;
    }

    /**
     * 喝声层（S6a）：按技能系随机一条真人录音，动态建 <audio> 直出（不压 BGM——喝声是 SFX 层，不是念白）。
     * GruntBank 没登记 / 该性别没素材 → null → 不播。返回是否播了（测试用）。
     * 用 playSkillSound 不行：audio.js 把 <source type> 写死 audio/mpeg，喝声是 wav。
     */
    playGrunt(skillTreeType) {
        const url = pickGrunt(skillTreeType, this.playerGender(), this._gruntRng);
        if (!url) return false;
        const doc = (this.voicePlayer && this.voicePlayer.doc) || (typeof document !== 'undefined' ? document : null);
        if (!doc || typeof doc.createElement !== 'function') return false;
        const settings = (this.game && this.game.persistentState && this.game.persistentState.settings && this.game.persistentState.settings.audio) || {};
        const sfx = Number.isFinite(settings.sfxVolume) ? settings.sfxVolume : 1;
        const audio = doc.createElement('audio');
        audio.preload = 'auto';
        audio.volume = Math.max(0, Math.min(1, sfx * this.GRUNT_VOLUME));
        const source = doc.createElement('source');
        source.src = url;
        source.type = url.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg';
        audio.appendChild(source);
        if (doc.body && typeof doc.body.appendChild === 'function') doc.body.appendChild(audio);
        const p = audio.play && audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => { /* 素材缺失 / 未手势解锁：静默 */ });
        return true;
    }

    /**
     * 战斗喊话（§十六 / §二十）：BarkBank.pickBark 挑一条——真人 wav 在库播独立 <audio>；
     * 缺口交 TTS 合成（voiceMode 允许时，bark:true 独立通道不占技能念白单通道）。
     * 2026-12-31 修（用户报告「没听到怪物声音」）：
     *   ① 怪物线延迟 BARK_MONSTER_DELAY_MS=700ms 播（错开玩家喊话——旧实现同刻去重把怪物拦死）；
     *   ② 冷却按声源分离（旧实现 _lastBarkAt 只按 kind，玩家 enter 占住 8s 冷却，怪物永远没份）；
     *   ③ 超长 clip 变速不变调压进窗口（enter 2.5s / 其它 2.0s，夹 [1, 1.4]——喊话比念白更紧）。
     * 没词（怪物 win/lose/leave）→ 静默。返回是否播了（延迟排队的也返回 true）。
     */
    scheduleBark(kind, { src = 'player', gender } = {}) {
        // 设置面板「战斗喊话」开关（2026-12-31）：关 → 喊话/宠物语音全静默；缺省/老档补默认 = true
        const bs = (this.game && this.game.persistentState && this.game.persistentState.settings && this.game.persistentState.settings.audio) || {};
        if (bs.barksEnabled === false) return false;
        const now = Date.now();
        const key = src === 'monster' ? 'monster' : 'player';
        if (now - (this._lastBarkAt[key] || 0) < this.BARK_COOLDOWN_MS) return false;
        const g = key === 'player' ? (gender || this.playerGender()) : undefined;
        const bark = pickBark(kind, { src: key, gender: g, rng: this._barkRng });
        if (!bark) return false;
        this._lastBarkAt[key] = now;
        if (bark.voice !== 'clip' || !bark.url) {   // TTS 回落（含防御：没 url 不建空 audio）
            if (!this.voicePlayer) return false;
            return this.voicePlayer.speak(bark.text, { force: true, bark: true });
        }
        const playClip = () => {
            const doc = (this.voicePlayer && this.voicePlayer.doc) || (typeof document !== 'undefined' ? document : null);
            if (!doc || typeof doc.createElement !== 'function') return false;
            const settings = (this.game && this.game.persistentState && this.game.persistentState.settings && this.game.persistentState.settings.audio) || {};
            const sfx = Number.isFinite(settings.sfxVolume) ? settings.sfxVolume : 1;
            const audio = doc.createElement('audio');
            audio.preload = 'auto';
            audio.volume = Math.max(0, Math.min(1, sfx * this.BARK_VOLUME));
            // 贴窗口：clip 实测时长 > 喊话窗口 → playbackRate 压进去（夹 1.4×，preservesPitch 变速不变调）
            // 时长表键 = m|f|monster + 文件名（enter-1），不是声源语义键和完整 url
            const tblKey = key === 'monster' ? 'monster' : (g === '女' ? 'f' : 'm');
            const fileKey = (bark.url.split('/').pop() || '').replace(/\.wav$/, '');
            const tbl = BARK_CLIP_MS[tblKey] || {};
            const clipMs = Number.isFinite(tbl[fileKey]) ? tbl[fileKey] : null;
            const winMs = kind === 'enter' ? BARK_WINDOW_ENTER_MS : BARK_WINDOW_TALK_MS;
            audio.playbackRate = clipMs && clipMs > winMs ? Math.min(1.4, clipMs / winMs) : 1;
            if (audio.playbackRate > 1) audio.preservesPitch = true;
            const source = doc.createElement('source');
            source.src = bark.url;
            source.type = 'audio/wav';
            audio.appendChild(source);
            if (doc.body && typeof doc.body.appendChild === 'function') doc.body.appendChild(audio);
            const p = audio.play && audio.play();
            if (p && typeof p.catch === 'function') p.catch(() => { /* 静默 */ });
            return true;
        };
        if (key === 'monster') {
            const t = setTimeout(() => {
                this.barkTimers.delete(t);
                if (!this.voicePlayer) return;
                playClip();
            }, this.BARK_MONSTER_DELAY_MS);
            this.barkTimers.add(t);
            return true;
        }
        return playClip();
    }

    /**
     * 宠物语音（§十七）：PetVoiceBank.pickPetVoice——真人 wav 缺 → TTS 一句话版（force 跳节流）。
     * 同 kind 冷却（宠物每回合出手，6s 冷却防刷屏）。返回是否播了。
     */
    schedulePetVoice(petId) {
        const bs = (this.game && this.game.persistentState && this.game.persistentState.settings && this.game.persistentState.settings.audio) || {};
        if (bs.barksEnabled === false) return false;
        if (!petId) return false;
        const now = Date.now();
        if (now - this._lastPetVoiceAt < this.PET_VOICE_COOLDOWN_MS) return false;
        const manifest = this._petVoiceManifestOverride || null;
        const voice = pickPetVoice(petId, { manifest });
        if (!voice) return false;
        this._lastPetVoiceAt = now;
        if (voice.voice === 'clip') {
            const doc = (this.voicePlayer && this.voicePlayer.doc) || (typeof document !== 'undefined' ? document : null);
            if (!doc || typeof doc.createElement !== 'function') return false;
            const settings = (this.game && this.game.persistentState && this.game.persistentState.settings && this.game.persistentState.settings.audio) || {};
            const sfx = Number.isFinite(settings.sfxVolume) ? settings.sfxVolume : 1;
            const audio = doc.createElement('audio');
            audio.preload = 'auto';
            audio.volume = Math.max(0, Math.min(1, sfx * this.PET_VOICE_VOLUME));
            const source = doc.createElement('source');
            source.src = voice.url;
            source.type = 'audio/wav';
            audio.appendChild(source);
            if (doc.body && typeof doc.body.appendChild === 'function') doc.body.appendChild(audio);
            const p = audio.play && audio.play();
            if (p && typeof p.catch === 'function') p.catch(() => { /* 静默 */ });
            return true;
        }
        if (!this.voicePlayer) return false;
        return this.voicePlayer.speak(voice.text, { force: true, bark: true });
    }

    /**
     * 添加事件监听器（记录以便清理）
     */
    addListener(eventName, callback) {
        if (!this.eventManager) {
            console.warn(`AudioManager: 无法添加监听器 ${eventName}，eventManager未初始化`);
            return;
        }

        this.eventManager.on(eventName, callback);
        this.listeners.push({ eventName, callback });
    }

    /**
     * 播放声音（委托给AudioSystem）
     */
    playSound(id, volume = 0.25, timeout = null) {
        if (!this.game.audioSystem) {
            console.warn('AudioManager: audioSystem未初始化');
            return;
        }

        this.game.audioSystem.playSound(id, volume, timeout);
    }

    /**
     * 播放技能音效（委托给AudioSystem）
     */
    playSkillSound(soundUrl) {
        if (!this.game.audioSystem) {
            console.warn('AudioManager: audioSystem未初始化');
            return;
        }

        this.game.audioSystem.playSkillSound(soundUrl);
    }

    /**
     * 停止战斗音乐
     */
    stopBattleMusic() {
        if (!this.game.audioSystem) {
            console.warn('AudioManager: audioSystem未初始化');
            return;
        }

        this.game.audioSystem.stopBattleMusic();
    }

    /**
     * 添加自定义音效映射
     */
    addSoundMapping(eventName, soundConfig) {
        this.soundConfig[eventName] = soundConfig;

        // 注册监听器
        this.addListener(eventName, (event) => {
            const config = this.soundConfig[eventName];
            if (config) {
                this.playSound(config.soundId, config.volume, config.timeout);
            }
        });
    }

    /**
     * 清理所有监听器
     */
    destroy() {
        if (!this.eventManager) {
            return;
        }

        // 移除所有注册的监听器
        this.listeners.forEach(({ eventName, callback }) => {
            this.eventManager.off(eventName, callback);
        });

        // 取消还没到点的 victory / defeat 延迟音 + 怪物喊话延迟（destroy 后不再出声）
        this.endSoundTimers.forEach(t => clearTimeout(t));
        this.endSoundTimers.clear();
        this.barkTimers.forEach(t => clearTimeout(t));
        this.barkTimers.clear();

        // 取消还没到点的技能语音延迟 + 销毁 voicePlayer（停掉正在读的、摘 voiceschanged 监听）
        this.voiceTimers.forEach(t => clearTimeout(t));
        this.voiceTimers.clear();
        if (this.voicePlayer) {
            this.voicePlayer.destroy();
            this.voicePlayer = null;
        }

        this.listeners = [];
        console.log('AudioManager 已清理');
    }
}

// ✅ 多环境适配导出
// ES6导出（用于测试环境和现代打包工具）
export { AudioManager };

// 同时挂载到全局对象（用于浏览器环境的传统脚本）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AudioManager;
} else if (typeof window !== 'undefined') {
    window.AudioManager = AudioManager;
}