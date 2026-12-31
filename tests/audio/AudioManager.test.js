/**
 * AudioManager 单元测试
 *
 * 测试目标：
 * 1. 事件监听器正确注册
 * 2. 战斗事件触发对应音效
 * 3. 音效配置可扩展
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventManager } from '../../src/core/EventManager.js';
import { AudioManager } from '../../src/audio/AudioManager.js';

describe('AudioManager', () => {
  let eventManager;
  let audioManager;
  let mockGame;

  beforeEach(() => {
    eventManager = new EventManager();

    // Mock AudioSystem
    mockGame = {
      audioSystem: {
        playSound: vi.fn(),
        playSkillSound: vi.fn(),
        stopBattleMusic: vi.fn()
      }
    };

    audioManager = new AudioManager(mockGame);
  });

  afterEach(() => {
    if (audioManager) {
      audioManager.destroy();
    }
    eventManager.clear();
  });

  // ========== 初始化测试 ==========

  describe('初始化', () => {
    test('应该成功创建AudioManager实例', () => {
      expect(audioManager).toBeDefined();
      expect(audioManager.game).toBe(mockGame);
    });

    test('应该包含音效配置映射', () => {
      expect(audioManager.soundConfig).toBeDefined();
      expect(audioManager.soundConfig['battle:attack']).toBeDefined();
      expect(audioManager.soundConfig['battle:victory']).toBeDefined();
    });

    test('应该包含技能音效映射', () => {
      expect(audioManager.skillSoundMap).toBeDefined();
      expect(audioManager.skillSoundMap['defense']).toBe('skill-defense-sound');
      expect(audioManager.skillSoundMap['heal']).toBe('skill-heal-sound');
    });
  });

  // ========== init() 测试 ==========

  describe('init()', () => {
    test('应该成功初始化并注册监听器', () => {
      audioManager.init(eventManager);

      expect(audioManager.eventManager).toBe(eventManager);
      expect(audioManager.listeners.length).toBeGreaterThan(0);
    });

    test('没有eventManager时应该输出警告', () => {
      const consoleSpy = vi.spyOn(console, 'warn');
      audioManager.init(null);

      expect(consoleSpy).toHaveBeenCalledWith('AudioManager: eventManager未提供');
    });
  });

  // ========== 战斗音效测试 ==========

  describe('战斗音效', () => {
    beforeEach(() => {
      audioManager.init(eventManager);
    });

    test('battle:attack 事件应该触发攻击音效', () => {
      eventManager.emit('battle:attack', {
        attacker: 'player',
        target: 'enemy'
      });

      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('attack-sound', 1, 200);
    });

    test('battle:victory 事件应该触发胜利音效（battle-end-sound 先出 150ms）', () => {
      vi.useFakeTimers();
      try {
        eventManager.emit('battle:victory', { enemy: 'test-enemy', isBoss: false });
        vi.advanceTimersByTime(150);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('victory-sound', 1, 1000);
      } finally {
        vi.useRealTimers();
      }
    });

    test('battle:defeat 事件应该触发失败音效（battle-end-sound 先出 150ms）', () => {
      vi.useFakeTimers();
      try {
        eventManager.emit('battle:defeat', { enemy: 'test-enemy' });
        vi.advanceTimersByTime(150);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('defeat-sound', 1, 1000);
      } finally {
        vi.useRealTimers();
      }
    });

    test('battle:skill 事件应该根据技能类型播放音效', () => {
      eventManager.emit('battle:skill', {
        skillType: 'defense',
        skillId: 'skill-1',
        skillTreeType: 'defense'
      });

      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-defense-sound', 0.7, 300);
    });

    test('battle:skill 事件有soundUrl时应该调用playSkillSound', () => {
      const testUrl = 'https://example.com/skill.mp3';
      eventManager.emit('battle:skill', {
        skillType: 'attack',
        soundUrl: testUrl
      });

      expect(mockGame.audioSystem.playSkillSound).toHaveBeenCalledWith(testUrl);
    });

    // ========== S1 音效修复（battle-presentation.md §三） ==========

    test('🐛 recovery 类型：skillTreeType=recovery → skill-heal-sound（修前匹配不到 heal 键，落到元素分支播攻击 / 雷音）', () => {
      eventManager.emit('battle:skill', { skillType: 'recovery', skillTreeType: 'recovery', skillElement: 'thunder' });
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-heal-sound', 0.6, 300);
      expect(mockGame.audioSystem.playSound).not.toHaveBeenCalledWith('skill-3-sound', expect.anything(), expect.anything());
    });

    test('skillSoundMap 的键 = realmSkills[].type（attack / defense / recovery / special），recovery → skill-heal-sound（修前只有 heal 别名）', () => {
      expect(audioManager.skillSoundMap.recovery).toBe('skill-heal-sound');
      expect(audioManager.skillSoundMap.defense).toBe('skill-defense-sound');
      expect(audioManager.skillSoundMap.special).toBe('skill-special-sound');
      expect(audioManager.skillSoundMap.attack).toBe('attack-sound');
    });

    test('payload 带 soundId（SkillFx 表查出来的每技能专属音效）时优先用它，不再走 type / element 猜测', () => {
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', skillElement: 'thunder', soundId: 'skill-1-sound' });
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-1-sound', 0.8, 300);
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(1);
    });

    test('soundId 优先于 soundUrl（预录 clip 是 voice 通道，不再劫持释放音效）', () => {
      eventManager.emit('battle:skill', { skillType: 'attack', soundUrl: 'https://x/s.mp3', soundId: 'skill-2-sound' });
      expect(mockGame.audioSystem.playSkillSound).not.toHaveBeenCalled();
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-2-sound', expect.anything(), expect.anything());
    });

    test('soundId 不认识（不在已知列表）→ 回落 type / element fallback，不抛', () => {
      eventManager.emit('battle:skill', { skillTreeType: 'defense', soundId: 'not-a-real-sound' });
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-defense-sound', 0.7, 300);
    });

    // ========== S5 每技能专属音效（battle-presentation.md §十三） ==========

    test('S5：payload.soundId = skill-sfx-13（每技能专属）在白名单 → playSound(skill-sfx-13, 0.8, 300)，不落回旧共享 fallback', () => {
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', skillElement: 'fire', soundId: 'skill-sfx-13' });
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-sfx-13', 0.8, 300);
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(1);
    });

    test('S5：knownSkillSounds = 24 个 skill-sfx-1..24 + 旧的 7 个共享 id；不认识的仍不在里面', () => {
      for (let i = 1; i <= 24; i++) expect(audioManager.knownSkillSounds.has(`skill-sfx-${i}`), `skill-sfx-${i}`).toBe(true);
      for (const k of ['attack-sound', 'skill-0-sound', 'skill-1-sound', 'skill-2-sound', 'skill-3-sound', 'skill-defense-sound', 'skill-heal-sound', 'skill-special-sound']) {
        expect(audioManager.knownSkillSounds.has(k), k).toBe(true);
      }
      expect(audioManager.knownSkillSounds.has('skill-sfx-0')).toBe(false);
      expect(audioManager.knownSkillSounds.has('skill-sfx-25')).toBe(false);
    });

    test('battle:damage：type=crit → critical-explosion-sound；其它 → hit-impact-sound（6 个零引用 wav 之二）', () => {
      const t0 = Date.now();
      eventManager.emit('battle:damage', { target: 'enemy', amount: 50, type: 'crit', timestamp: t0 });
      eventManager.emit('battle:damage', { target: 'enemy', amount: 20, type: 'red', timestamp: t0 + 1000 });   // 不同回合，不被去重
      const ids = mockGame.audioSystem.playSound.mock.calls.map(c => c[0]);
      expect(ids).toEqual(['critical-explosion-sound', 'hit-impact-sound']);
    });

    test('battle:damage：type=green（治疗飘字）/ blue（灵力）不播命中音', () => {
      eventManager.emit('battle:damage', { amount: 30, type: 'green' });
      eventManager.emit('battle:damage', { amount: 10, type: 'blue' });
      expect(mockGame.audioSystem.playSound).not.toHaveBeenCalled();
    });

    test('battle:damage：多敌人 AOE 同一帧多次飘字只触发一次（按 timestamp 去重）', () => {
      const ts = Date.now();
      eventManager.emit('battle:damage', { amount: 10, type: 'red', timestamp: ts });
      eventManager.emit('battle:damage', { amount: 10, type: 'red', timestamp: ts + 5 });
      eventManager.emit('battle:damage', { amount: 10, type: 'red', timestamp: ts + 10 });
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(1);
    });

    test('battle:dodge-success / battle:shield-break / battle:kill → dodge-sound / shield-break-sound / enemy-death-sound（零引用 wav 之三）', () => {
      eventManager.emit('battle:dodge-success', { position: {} });
      eventManager.emit('battle:shield-break', { position: {} });
      eventManager.emit('battle:kill', { position: {} });
      const ids = mockGame.audioSystem.playSound.mock.calls.map(c => c[0]);
      expect(ids).toEqual(['dodge-sound', 'shield-break-sound', 'enemy-death-sound']);
    });

    test('battle:dodge（calculateDodgeSkill 发的「闪避姿态激活」）不播 dodge-sound——那是技能音，不是闪避成功', () => {
      eventManager.emit('battle:dodge', { skillName: '追风步', dodgeBonus: 0.25, timestamp: 1 });
      expect(mockGame.audioSystem.playSound).not.toHaveBeenCalled();
    });

    test('battle:victory / battle:defeat：先播 battle-end-sound（零引用 wav 之四），150ms 后再叠胜利 / 失败音', () => {
      vi.useFakeTimers();
      try {
        eventManager.emit('battle:victory', { enemy: 'e', isBoss: false });
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(1);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('battle-end-sound', 0.8, 600);
        vi.advanceTimersByTime(149);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(1);   // 结束音先单独出头，胜利音还没叠上来
        vi.advanceTimersByTime(1);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('victory-sound', 1, 1000);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(2);

        mockGame.audioSystem.playSound.mockClear();
        eventManager.emit('battle:defeat', { enemy: 'e' });
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('battle-end-sound', 0.8, 600);
        vi.advanceTimersByTime(150);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('defeat-sound', 1, 1000);

        // destroy 取消还没到点的延迟音
        mockGame.audioSystem.playSound.mockClear();
        eventManager.emit('battle:victory', { enemy: 'e' });
        audioManager.destroy();
        vi.advanceTimersByTime(300);
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(1);   // 只有 battle-end，没有 victory
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // ========== S2 技能名语音（battle-presentation.md §四） ==========

  describe('技能名语音（SkillVoicePlayer 接线）', () => {
    let speakSpy;
    beforeEach(() => {
      vi.useFakeTimers();   // 语音延迟 120ms，断言前推进
      // 默认 tts 模式 + 假 synth（有一个中文音色），让 AudioManager 构造出的 voicePlayer 可用
      const synth = { speak: vi.fn(), cancel: vi.fn(), getVoices: vi.fn(() => [{ name: 'Huihui', lang: 'zh-CN' }]), addEventListener: vi.fn(), removeEventListener: vi.fn() };
      class U { constructor(t) { this.text = t; } }
      mockGame.persistentState = { settings: { audio: { voiceMode: 'tts', voiceVolume: 0.9, voiceRate: 1.1 } } };
      audioManager = new AudioManager(mockGame, { synth, SpeechSynthesisUtterance: U, bgmEl: null, doc: null });
      audioManager.init(eventManager);
      speakSpy = vi.spyOn(audioManager.voicePlayer, 'speak');
    });
    afterEach(() => { vi.useRealTimers(); });

    test('battle:skill 带 voiceLine / voice=true / manual=true → voicePlayer.speak(voiceLine, { clipUrl })；没 voiceKey → clipUrl null；SFX 照常播', () => {
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', soundId: 'skill-1-sound', voiceLine: '重击', voice: true, manual: true, voiceKey: null });
      vi.advanceTimersByTime(120);
      expect(speakSpy).toHaveBeenCalledWith('重击', expect.objectContaining({ clipUrl: null }));
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-1-sound', 0.8, 300);
    });

    test('2026-12-30 语音贴动画：payload.motion → targetMs（projectile 1100 / rush-multi 1170 / sword-rain 1010 / cast 600 / 未知 1100）；clipMs 随 voiceKey 带上', () => {
      const CASES = [['projectile', 1100], ['rush-multi', 1170], ['sword-rain', 1010], ['cast-aura', 600], ['melee', 1100]];
      CASES.forEach(([motion, want], i) => {
        eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, voiceLine: '重击', manual: true, voiceKey: 'skill-1', motion });
        vi.advanceTimersByTime(120);
        expect(speakSpy).toHaveBeenCalledWith('重击', expect.objectContaining({ targetMs: want }));
        vi.advanceTimersByTime(1600);   // 推过一个节流窗口（force 跳过不生效也要防假计时器堆积）
      });
    });

    test('2026-12-30 手动释放跳过 1.5s 节流（技能本身有冷却，节流只防自动战斗刷屏——自动 manual=false 根本不排语音）', () => {
      for (let i = 0; i < 2; i++) {
        eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, voiceLine: '重击', manual: true, voiceKey: 'skill-1', motion: 'projectile' });
        vi.advanceTimersByTime(120);
      }
      expect(speakSpy).toHaveBeenCalledTimes(2);
      expect(audioManager.voicePlayer._lastSpeakAt).toBeGreaterThan(0);
    });

    test('S6a：预录 clip——payload 只带 voiceKey，AudioManager 按玩家性别拼路径：男 → m/skill-13.mp3，女 → f/skill-13.mp3（<source type=audio/mpeg>），不走 TTS；每技能音效照常播', () => {
      const mkDoc = () => {
        const created = [];
        const doc = {
          createElement: (tag) => {
            const el = { tagName: tag.toUpperCase(), children: [], appendChild(c) { this.children.push(c); }, play: vi.fn(() => Promise.resolve()), pause: vi.fn(), remove: vi.fn() };
            if (el.tagName === 'AUDIO') created.push(el);
            return el;
          },
          body: { appendChild: vi.fn() },
        };
        return { doc, created };
      };
      mockGame.persistentState.settings.audio.voiceMode = 'both';
      const ttsSpeak = vi.spyOn(audioManager.voicePlayer.synth, 'speak');
      for (const [gender, g] of [['男', 'm'], ['女', 'f']]) {
        const { doc, created } = mkDoc();
        mockGame._user = { gender };
        audioManager.voicePlayer.doc = doc;
        audioManager.syncVoiceSettings();
        vi.advanceTimersByTime(2000);                                // 越过 SkillVoicePlayer 1.5s 节流
        eventManager.emit('battle:skill', {
          skillType: 'attack', skillTreeType: 'attack', skillId: 'spiritStonesenCore', imageId: 13,
          soundId: 'skill-sfx-13', voice: true, voiceLine: '紫焰掌！',
          voiceKey: 'skill-13', manual: true,
        });
        vi.advanceTimersByTime(120);
        // created[0] 是喝声 <audio>？——GruntBank 没登记素材 → 不建，所以只有念白 clip
        expect(created).toHaveLength(1);
        expect(created[0].children).toHaveLength(1);
        expect(created[0].children[0].src).toBe(`assets/audio/voice/skills/${g}/skill-13.mp3`);
        expect(created[0].children[0].type).toBe('audio/mpeg');
        expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-sfx-13', 0.8, 300);
      }
      expect(ttsSpeak).not.toHaveBeenCalled();
      // 没有性别（老存档 / 未登录）→ 缺省男
      const { doc, created } = mkDoc();
      delete mockGame._user;
      audioManager.voicePlayer.doc = doc;
      vi.advanceTimersByTime(2000);
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, voiceLine: '紫焰掌！', voiceKey: 'skill-13', manual: true });
      vi.advanceTimersByTime(120);
      expect(created[0].children[0].src).toBe('assets/audio/voice/skills/m/skill-13.mp3');
      // voiceKey 缺省（没预录的技能）→ clipUrl null → 交给 SkillVoicePlayer 回落 TTS（both 模式；TTS 路径本身由 SkillVoicePlayer.test.js 锁）
      vi.advanceTimersByTime(2000);
      const speakCalls = speakSpy.mock.calls.length;
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, voiceLine: '重击！', manual: true });
      vi.advanceTimersByTime(120);
      expect(speakSpy.mock.calls.length).toBe(speakCalls + 1);
      expect(speakSpy.mock.calls[speakCalls][0]).toBe('重击！');
      expect(speakSpy.mock.calls[speakCalls][1]).toEqual(expect.objectContaining({ clipUrl: null }));
      expect(created).toHaveLength(1);                                // 没有新建 clip <audio>
    });

    describe('S6a 喝声层（GruntBank 接线）', async () => {
      const GRUNT = await import('../../src/audio/GruntBank.js');
      const mkDoc = () => {
        const created = [];
        const doc = {
          createElement: (tag) => {
            const el = { tagName: tag.toUpperCase(), children: [], appendChild(c) { this.children.push(c); }, play: vi.fn(() => Promise.resolve()), pause: vi.fn(), remove: vi.fn() };
            if (el.tagName === 'AUDIO') created.push(el);
            return el;
          },
          body: { appendChild: vi.fn() },
        };
        return { doc, created };
      };

      test('素材没登记（GRUNT_MANIFEST 全 0）→ battle:skill 不建喝声 <audio>、playGrunt 返回 false，游戏照常（念白 / 音效不受影响）', () => {
        const { doc, created } = mkDoc();
        audioManager.voicePlayer.doc = doc;
        const saved = JSON.parse(JSON.stringify(GRUNT.GRUNT_MANIFEST));
        for (const g of ['m', 'f']) for (const ty of GRUNT.GRUNT_TYPES) GRUNT.GRUNT_MANIFEST[g][ty] = 0;
        try {
          expect(audioManager.playGrunt('attack')).toBe(false);
          eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', soundId: 'skill-sfx-1', voice: false, voiceLine: '重击！', manual: true });
          expect(created).toHaveLength(0);
          expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-sfx-1', 0.8, 300);
        } finally {
          Object.assign(GRUNT.GRUNT_MANIFEST.m, saved.m); Object.assign(GRUNT.GRUNT_MANIFEST.f, saved.f);
        }
      });

      test('登记了素材 → 每次释放随机播一条 assets/audio/voice/grunt/<m|f>/<type>-<n>.wav（<source type=audio/wav>），音量 = sfxVolume × 0.9（2026-12-30 喝声收敛起与 voice 无关的是普攻门控，本用例直接调 playGrunt）', () => {
        const { doc, created } = mkDoc();
        audioManager.voicePlayer.doc = doc;
        mockGame.persistentState.settings.audio.sfxVolume = 0.5;
        const saved = JSON.parse(JSON.stringify(GRUNT.GRUNT_MANIFEST));
        GRUNT.GRUNT_MANIFEST.m.attack = 3; GRUNT.GRUNT_MANIFEST.f.defense = 2; GRUNT.GRUNT_MANIFEST.f.attack = 0;   // f.attack 显式置 0（真实清单已登记 3）
        try {
          // 男：attack 3 条，rng 固定 → 第 2 条
          audioManager._gruntRng = () => 0.5;
          expect(audioManager.playGrunt('attack')).toBe(true);
          expect(created[0].children[0].src).toBe('assets/audio/voice/grunt/m/attack-2.wav');
          expect(created[0].children[0].type).toBe('audio/wav');
          expect(created[0].volume).toBeCloseTo(0.45);
          expect(created[0].play).toHaveBeenCalledTimes(1);
          // 女：defense 2 条，rng 0.5 → 1 + floor(0.5×2) = 第 2 条
          mockGame._user = { gender: '女' };
          expect(audioManager.playGrunt('defense')).toBe(true);
          expect(created[1].children[0].src).toBe('assets/audio/voice/grunt/f/defense-2.wav');
          // 女没登记 attack → 静默
          expect(audioManager.playGrunt('attack')).toBe(false);
          expect(created).toHaveLength(2);
          // 事件路径：普攻（voice=false）+ 非手动也播喝声
          mockGame._user = { gender: '男' };
          eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: false, manual: false });
          expect(created).toHaveLength(3);
          expect(created[2].children[0].src).toBe('assets/audio/voice/grunt/m/attack-2.wav');
          // payload 不带 skillTreeType（普攻路径的真实形态）→ 缺省 attack，不是 undefined 传进 GruntBank 变静默
          eventManager.emit('battle:skill', { skillType: 'attack', voice: false, manual: true });
          expect(created).toHaveLength(4);
          expect(created[3].children[0].src).toBe('assets/audio/voice/grunt/m/attack-2.wav');
        } finally {
          Object.assign(GRUNT.GRUNT_MANIFEST.m, saved.m); Object.assign(GRUNT.GRUNT_MANIFEST.f, saved.f);
          delete mockGame._user;
          mockGame.persistentState.settings.audio.sfxVolume = 0.8;
        }
      });

      test('2026-12-23 喝声收敛：只有普攻（skillType=attack 且 voice=false）播喝声；技能（voice=true，念名代替喝声）不播——不然念名+发力声两道人声叠一起', () => {
        const { doc, created } = mkDoc();
        audioManager.voicePlayer.doc = doc;
        const saved = JSON.parse(JSON.stringify(GRUNT.GRUNT_MANIFEST));
        GRUNT.GRUNT_MANIFEST.m.attack = 3;
        audioManager._gruntRng = () => 0.5;
        try {
          // 技能：voice=true → 念名，不播喝声
          eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, voiceLine: '重击！', manual: true });
          expect(created).toHaveLength(0);
          // 普攻：voice=false → 播喝声
          eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: false, manual: true });
          expect(created).toHaveLength(1);
          expect(created[0].children[0].src).toBe('assets/audio/voice/grunt/m/attack-2.wav');
        } finally {
          Object.assign(GRUNT.GRUNT_MANIFEST.m, saved.m); Object.assign(GRUNT.GRUNT_MANIFEST.f, saved.f);
        }
      });
    });

    // ========== 2026-12-31 战斗喊话（BarkBank）+ 宠物语音（PetVoiceBank）接线 ==========

    describe('战斗喊话（BarkBank 接线）', () => {
      let mkDoc;
      beforeEach(() => {
        const r = (() => {
          const created = [];
          const mkEl = (tag) => {
            const el = { tagName: tag.toUpperCase(), children: [], volume: 1, preload: '', _paused: true,
              appendChild(c) { this.children.push(c); }, pause() { this._paused = true; }, play() { this._paused = false; return Promise.resolve(); }, remove() {} };
            if (el.tagName === 'AUDIO') created.push(el);
            return el;
          };
          return { created, createElement: mkEl, body: { appendChild() {} } };
        })();
        mkDoc = () => r;
        audioManager.voicePlayer.doc = r;
      });

      test('enter：玩家线按性别选池；素材在库 → 独立 <audio> 播 wav（音量 = sfxVolume × 0.9）', () => {
        const { created } = mkDoc();
        mockGame._user = { gender: '女' };
        audioManager._barkRng = () => 0;
        audioManager.scheduleBark('enter', { src: 'player' });
        expect(created).toHaveLength(1);
        expect(created[0].children[0].src).toBe('assets/audio/voice/barks/f/enter-1.wav');
        expect(created[0].volume).toBeCloseTo(0.9);   // mockGame 没设 sfxVolume → 缺省 1 × BARK_VOLUME 0.9
      });

      test('2026-12-31 喊话贴窗口：超长 clip 变速不变调（>窗口 → rate=clipMs/windowMs 夹 [1,1.4]；短的原速）', () => {
        const { created } = mkDoc();
        mockGame._user = { gender: '女' };
        audioManager._barkRng = () => 0;   // f/enter-1（实测 5431ms）
        audioManager.scheduleBark('enter', { src: 'player' });
        expect(created[0].playbackRate).toBeCloseTo(1.4);   // 5431/2500 = 2.17 → 夹上限
        audioManager._barkRng = () => 0.4;   // f/enter-3（1905ms ≤ 2500 → 原速）
        audioManager._lastBarkAt.player = 0;
        audioManager.scheduleBark('enter', { src: 'player' });
        expect(created[1].playbackRate).toBeCloseTo(1);
      });

      test('enter 怪物线：monster 池不分性别，2026-12-31 起延迟 700ms 播（错开玩家喊话，不再被同刻去重掐掉）', () => {
        const { created } = mkDoc();
        audioManager._barkRng = () => 0.25;
        audioManager.scheduleBark('enter', { src: 'monster' });
        expect(created).toHaveLength(0);   // 延迟窗内还没建
        vi.advanceTimersByTime(700);
        expect(created).toHaveLength(1);
        expect(created[0].children[0].src).toBe('assets/audio/voice/barks/monster/enter-2.wav');
      });

      test('battle:enter 事件：玩家立即喊 + 怪物 700ms 后喊（两条都出，错开不叠）', () => {
        const { created } = mkDoc();
        mockGame._user = { gender: '女' };
        audioManager._barkRng = () => 0;
        eventManager.emit('battle:enter', {});
        expect(created).toHaveLength(1);              // 玩家立即
        vi.advanceTimersByTime(700);
        expect(created).toHaveLength(2);              // 怪物跟上
        expect(created[1].children[0].src).toBe('assets/audio/voice/barks/monster/enter-1.wav');
      });

      test('去重 / 冷却按声源分离：玩家喊完不占怪物的额度（旧实现怪物被同刻去重+冷却双拦，永远没声）', () => {
        const { created } = mkDoc();
        mockGame._user = { gender: '女' };
        audioManager._barkRng = () => 0;
        audioManager.scheduleBark('enter', { src: 'player' });
        expect(created).toHaveLength(1);
        audioManager.scheduleBark('enter', { src: 'monster' });   // 立即调（在延迟窗排队）
        audioManager.scheduleBark('enter', { src: 'player' });    // 同刻第二条玩家喊 → 该被拦
        vi.advanceTimersByTime(700);
        expect(created).toHaveLength(2);              // 玩家 1 + 怪物 1；同源第二喊被拦
        expect(created[1].children[0].src).toBe('assets/audio/voice/barks/monster/enter-1.wav');
      });

      test('副本连波：玩家/怪物冷却键分离，波 2 都能再喊', () => {
        vi.useFakeTimers();
        try {
          const { created } = mkDoc();
          mockGame._user = { gender: '女' };
          audioManager._barkRng = () => 0;
          eventManager.emit('battle:enter', {});      // 波 1：玩家+怪物
          vi.advanceTimersByTime(700);
          expect(created).toHaveLength(2);
          vi.advanceTimersByTime(8000);
          eventManager.emit('battle:enter', {});      // 波 2（10.7s 后）：各源冷却均已过
          vi.advanceTimersByTime(700);
          expect(created).toHaveLength(4);
        } finally {
          vi.useRealTimers();
        }
      });

      test('tts 回落：m/win 素材缺口 → 不建 <audio>，走 voicePlayer.speak（独立通道、force 跳节流）', () => {
        const { created } = mkDoc();
        const speakSpy = vi.spyOn(audioManager.voicePlayer, 'speak').mockReturnValue(true);
        audioManager._barkRng = () => 0.5;
        audioManager.scheduleBark('win', { src: 'player', gender: '男' });
        expect(created).toHaveLength(0);
        expect(speakSpy).toHaveBeenCalledWith('尘埃落定。', expect.objectContaining({ force: true, bark: true }));
        speakSpy.mockRestore();
      });

      test('怪物 win/lose/leave 没词 → null 静默（不建 audio、不 speak）', () => {
        const { created } = mkDoc();
        const speakSpy = vi.spyOn(audioManager.voicePlayer, 'speak').mockReturnValue(true);
        for (const kind of ['win', 'lose', 'leave']) {
          audioManager.scheduleBark(kind, { src: 'monster' });
          expect(created).toHaveLength(0);
          expect(speakSpy).not.toHaveBeenCalled();
        }
        speakSpy.mockRestore();
      });

      test('同刻去重：连续两条喊话 120ms 内只出第一条（入场玩家+怪物不叠成吵架）', () => {
        const { created } = mkDoc();
        mockGame._user = { gender: '女' };
        audioManager._barkRng = () => 0;
        audioManager.scheduleBark('enter', { src: 'player' });
        audioManager.scheduleBark('enter', { src: 'monster' });
        expect(created).toHaveLength(1);
      });

      test('冷却：同 kind 8s 内不重复（enter 每波战斗都触发，不能每波都喊）', () => {
        vi.useFakeTimers();
        try {
          const { created } = mkDoc();
          mockGame._user = { gender: '女' };
          audioManager._barkRng = () => 0;
          audioManager.scheduleBark('enter', { src: 'player' });   // t=0 播
          vi.advanceTimersByTime(3000);
          audioManager.scheduleBark('enter', { src: 'player' });   // t=3s：冷却中 → 拦
          expect(created).toHaveLength(1);
          vi.advanceTimersByTime(6000);   // t=9s > 8s 冷却过
          audioManager.scheduleBark('enter', { src: 'player' });
          expect(created).toHaveLength(2);
        } finally {
          vi.useRealTimers();
        }
      });

      test('barksEnabled=false：喊话与宠物语音全静默（设置面板「战斗喊话」开关，默认开）', () => {
        mockGame.persistentState.settings.audio.barksEnabled = false;
        const speakSpy = vi.spyOn(audioManager.voicePlayer, 'speak').mockReturnValue(true);
        const { created } = mkDoc();
        audioManager._barkRng = () => 0;
        audioManager.scheduleBark('enter', { src: 'player' });
        audioManager.scheduleBark('win', { src: 'player', gender: '男' });
        audioManager.schedulePetVoice('spirit_fox');
        eventManager.emit('battle:enter', {});
        vi.advanceTimersByTime(700);
        expect(created).toHaveLength(0);
        expect(speakSpy).not.toHaveBeenCalled();
        speakSpy.mockRestore();
      });

      test('手动出招掐喊话：battle:skill manual=true → cancelBark（喊话让路操作）；自动（manual 假值）不掐', () => {
        const cancelSpy = vi.spyOn(audioManager.voicePlayer, 'cancelBark').mockReturnValue(true);
        eventManager.emit('battle:skill', { skillTreeType: 'attack', voice: false, manual: true });
        expect(cancelSpy).toHaveBeenCalledTimes(1);
        eventManager.emit('battle:skill', { skillTreeType: 'attack', voice: false, manual: false });
        expect(cancelSpy).toHaveBeenCalledTimes(1);   // 自动战斗不掐
        cancelSpy.mockRestore();
      });
    });

    describe('宠物语音（PetVoiceBank 接线）', () => {
      let mkDoc;
      beforeEach(() => {
        const r = (() => {
          const created = [];
          const mkEl = (tag) => {
            const el = { tagName: tag.toUpperCase(), children: [], volume: 1, preload: '', _paused: true,
              appendChild(c) { this.children.push(c); }, pause() { this._paused = true; }, play() { this._paused = false; return Promise.resolve(); }, remove() {} };
            if (el.tagName === 'AUDIO') created.push(el);
            return el;
          };
          return { created, createElement: mkEl, body: { appendChild() {} } };
        })();
        mkDoc = () => r;
        audioManager.voicePlayer.doc = r;
      });

      test('battle:pet-attack → PetVoiceBank 查语音；素材缺口 → voicePlayer.speak(一句话版)（独立通道 force）', () => {
        const { created } = mkDoc();
        const speakSpy = vi.spyOn(audioManager.voicePlayer, 'speak').mockReturnValue(true);
        eventManager.emit('battle:pet-attack', { petId: 'spirit_fox' });
        expect(created).toHaveLength(0);
        expect(speakSpy).toHaveBeenCalledWith('看爪！', expect.objectContaining({ force: true, bark: true }));
        speakSpy.mockRestore();
      });

      test('petId 缺省从 transientState.pets[0].typeId 取（事件 payload 没带）', () => {
        const { created } = mkDoc();
        const speakSpy = vi.spyOn(audioManager.voicePlayer, 'speak').mockReturnValue(true);
        mockGame.transientState = { pets: [{ typeId: 'fire_crow' }] };
        eventManager.emit('battle:pet-attack', {});
        expect(created).toHaveLength(0);
        expect(speakSpy).toHaveBeenCalledWith('烧个精光！', expect.anything());
        speakSpy.mockRestore();
      });

      test('battle:pet-attack 没有 pets → 静默（payload 没带 petId、pets 空）', () => {
        const { created } = mkDoc();
        const speakSpy = vi.spyOn(audioManager.voicePlayer, 'speak').mockReturnValue(true);
        mockGame.transientState = { pets: [] };
        eventManager.emit('battle:pet-attack', {});
        expect(created).toHaveLength(0);
        expect(speakSpy).not.toHaveBeenCalled();
        speakSpy.mockRestore();
      });

      test('真人版在库（临时登记）→ 独立 <audio> 播 pets/<petId>.wav', () => {
        const { created } = mkDoc();
        audioManager._petVoiceManifestOverride = { spirit_fox: 1 };
        try {
          eventManager.emit('battle:pet-attack', { petId: 'spirit_fox' });
          expect(created).toHaveLength(1);
          expect(created[0].children[0].src).toBe('assets/audio/voice/pets/spirit_fox.wav');
        } finally {
          audioManager._petVoiceManifestOverride = null;
        }
      });
    });

    test('voice=false（普攻）或 manual 缺省 / false → 不 speak', () => {
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: false, manual: true, voiceLine: '重击' });
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, voiceLine: '重击' });           // manual 缺省
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, manual: false, voiceLine: '重击' });
      vi.advanceTimersByTime(120);
      expect(speakSpy).not.toHaveBeenCalled();
      // scheduleSkillVoice 的返回值逐个隔离三个条件（speak 没被调可能是被别的条件挡的）
      expect(audioManager.scheduleSkillVoice({ voice: true, voiceLine: '重击', manual: true })).toBe(true);
      expect(audioManager.scheduleSkillVoice({ voice: false, voiceLine: '重击', manual: true })).toBe(false);
      expect(audioManager.scheduleSkillVoice({ voice: true, voiceLine: '重击', manual: false })).toBe(false);
      expect(audioManager.scheduleSkillVoice({ voice: true, voiceLine: '重击' })).toBe(false);
    });

    test('voiceLine 缺省回落 skillName', () => {
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voice: true, manual: true, skillName: '万剑归宗' });
      vi.advanceTimersByTime(120);
      expect(speakSpy).toHaveBeenCalledWith('万剑归宗', expect.objectContaining({ clipUrl: null }));
    });

    test('settings.audio.voiceMode=off → voicePlayer 静默（speak 返回 false），SFX 不受影响', () => {
      mockGame.persistentState.settings.audio.voiceMode = 'off';
      audioManager.syncVoiceSettings();
      eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', soundId: 'skill-1-sound', voiceLine: '重击', voice: true, manual: true });
      vi.advanceTimersByTime(120);
      expect(speakSpy).toHaveBeenCalledTimes(1);
      expect(speakSpy.mock.results[0].value).toBe(false);
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-1-sound', 0.8, 300);
    });

    test('没有 speechSynthesis（旧浏览器）→ 构造不炸，voicePlayer.speak 返回 false', () => {
      const am2 = new AudioManager(mockGame, { synth: null, SpeechSynthesisUtterance: undefined, bgmEl: null, doc: null });
      am2.init(eventManager);
      expect(am2.voicePlayer.speak('重击')).toBe(false);
      am2.destroy();
    });

    test('voicePlayer 拿到 getBgmVolume：恢复 BGM 时按 settings.audio.bgmVolume 算（实机竞态：试听还在播时进战斗，onend 不能把 BGM 覆盖回旧值）', () => {
      const bgm = { volume: 1 };
      const am2 = new AudioManager(mockGame, { synth: null, SpeechSynthesisUtterance: undefined, bgmEl: bgm, doc: null });
      am2.init(eventManager);
      expect(typeof am2.voicePlayer.getBgmVolume).toBe('function');
      expect(am2.voicePlayer.getBgmVolume()).toBeNull();             // settings.audio.bgmVolume 不存在 → null → SkillVoicePlayer 退回「恢复原值」
      mockGame.persistentState.settings.audio.bgmVolume = 0.25;
      expect(am2.voicePlayer.getBgmVolume()).toBe(0.25);             // 和 AudioSystem.playSound('battle-music') 同一来源
      mockGame.persistentState.settings.audio.bgmVolume = 0.4;
      expect(am2.voicePlayer.getBgmVolume()).toBe(0.4);              // 实时读（不是 init 时快照）
      am2.destroy();
    });

    test('延迟 120ms 让释放音先出声：emit 后立刻没 speak，推进 120ms 才 speak', () => {
      vi.useFakeTimers();
      try {
        eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voiceLine: '重击', voice: true, manual: true });
        expect(speakSpy).not.toHaveBeenCalled();
        vi.advanceTimersByTime(119);
        expect(speakSpy).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(speakSpy).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    test('destroy() 取消还没到点的 120ms 语音定时器 + 销毁 voicePlayer', () => {
      vi.useFakeTimers();
      try {
        const vp = audioManager.voicePlayer;
        const destroySpy = vi.spyOn(vp, 'destroy');
        eventManager.emit('battle:skill', { skillType: 'attack', skillTreeType: 'attack', voiceLine: '重击', voice: true, manual: true });
        audioManager.destroy();
        vi.advanceTimersByTime(500);
        expect(speakSpy).not.toHaveBeenCalled();
        expect(destroySpy).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // ========== 音效委托测试 ==========

  describe('音效播放委托', () => {
    test('playSound 应该委托给 audioSystem', () => {
      audioManager.playSound('test-sound', 0.5, 500);

      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('test-sound', 0.5, 500);
    });

    test('playSkillSound 应该委托给 audioSystem', () => {
      const testUrl = 'https://example.com/skill.mp3';
      audioManager.playSkillSound(testUrl);

      expect(mockGame.audioSystem.playSkillSound).toHaveBeenCalledWith(testUrl);
    });

    test('stopBattleMusic 应该委托给 audioSystem', () => {
      audioManager.stopBattleMusic();

      expect(mockGame.audioSystem.stopBattleMusic).toHaveBeenCalled();
    });

    test('audioSystem未初始化时应该输出警告', () => {
      const badManager = new AudioManager({});
      const consoleSpy = vi.spyOn(console, 'warn');

      badManager.playSound('test');

      expect(consoleSpy).toHaveBeenCalledWith('AudioManager: audioSystem未初始化');
    });
  });

  // ========== 自定义音效映射测试 ==========

  describe('自定义音效映射', () => {
    test('应该能够添加自定义音效映射', () => {
      audioManager.init(eventManager);

      audioManager.addSoundMapping('custom:event', {
        soundId: 'custom-sound',
        volume: 0.8,
        timeout: 1000
      });

      eventManager.emit('custom:event', {});

      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('custom-sound', 0.8, 1000);
    });
  });

  // ========== 清理测试 ==========

  describe('destroy()', () => {
    test('应该清理所有监听器', () => {
      audioManager.init(eventManager);
      const initialCount = audioManager.listeners.length;

      audioManager.destroy();

      expect(audioManager.listeners.length).toBe(0);
    });

    test('清理后不应该再响应事件', () => {
      audioManager.init(eventManager);
      audioManager.destroy();

      eventManager.emit('battle:attack', {});

      expect(mockGame.audioSystem.playSound).not.toHaveBeenCalled();
    });
  });

  // ========== 集成测试 ==========

  describe('集成测试', () => {
    test('完整流程：初始化 → 触发事件 → 播放音效', () => {
      // 初始化
      audioManager.init(eventManager);

      // 触发攻击事件
      eventManager.emit('battle:attack', { attacker: 'player' });

      // 验证音效播放
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('attack-sound', 1, 200);

      // 触发技能事件
      eventManager.emit('battle:skill', { skillType: 'heal', skillTreeType: 'heal' });

      // 验证音效播放
      expect(mockGame.audioSystem.playSound).toHaveBeenCalledWith('skill-heal-sound', 0.6, 300);
    });

    test('多次事件触发应该多次播放音效', () => {
      audioManager.init(eventManager);

      eventManager.emit('battle:attack', {});
      eventManager.emit('battle:attack', {});
      eventManager.emit('battle:attack', {});

      expect(mockGame.audioSystem.playSound).toHaveBeenCalledTimes(3);
    });
  });
});
