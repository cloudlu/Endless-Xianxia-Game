/**
 * game.js —— 真实 EndlessCultivationGame（loadRealGame 沙箱加载 game.js，createGameInstance 造带真实原型的实例）
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。game.js 里经由 equipmentSystem 的装备穿戴 / 合成公式
 * （equipItem / generateCraftedEquipment）在 tests/equipment/equipment.test.js；attackEnemy 的命中回调在
 * tests/regression/enemyHitCallback.test.js（跨 game.js + battle2d.js + CombatEngine 的契约）。
 * 2026-12-16 并入：tests/regression/dungeonDifficultyLock.test.js（createDifficultyButtons）、tests/combat/statCaps.test.js。
 * 原 tests/combat/addBattleLog.test.js 把方法手抄在 mock 里再断言 mock 发了事件（源码坏了照样绿），已删，改为下面的真实源码用例。
 *
 * 这里锁住的 bug：
 *   1. 副本难度按钮用不存在的 player.level 做门槛：`undefined < level_req` 恒为 false → UI 上所有难度都不锁定。
 *   2. 合成成功率表有两份手抄（performCraft / 死代码 craftEquipment+checkCraftSuccess）且数值不一致 → 删死代码；
 *      合成掷骰与随机装备箱的 Math.random 改 CombatEngine.rand()。
 *   3. getEnemyActualStats 曾因 return 位置错误从未封顶（statCaps 回归）。
 *
 * 分块：calculateTotalLevel ｜ createDifficultyButtons ｜ performCraft ｜ STAT_CAPS / applyStatCaps / getActualStats ｜ addBattleLog ｜ fleeBattle
 *
 * 沙箱注意：vm 里定义的方法永远在它自己的 sandbox 里解析 document / CombatEngine / eventManager——
 * 要给某个 env.Game 的方法提供 DOM 或全局，必须挂到**同一个** env.sandbox 上（不同 loadRealGame() 实例不互通）。
 */
import { describe, it, expect, test, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadRealGame, createGameInstance } from './utils/loadRealGame.js';
import { loadGameSrc } from './utils/loadGameSrc.js';
import metadata from '../game-metadata.js';
import EquipmentSystem from '../equipment.js';
import { CombatEngine } from '../src/combat/CombatEngine.js';
import { eventManager } from '../src/core/EventManager.js';

const env = loadRealGame();
const { Game } = env;
/** 沙箱全局 = 浏览器 window（loadRealGame 里 sandbox.window = sandbox）。往这里挂 SaveMigration / EnemyScaling 等价于 index.html 加载的经典脚本 */
const SANDBOX = env.sandbox;

/** 真实 sizes.js（EquipmentSystem 读浏览器全局 SIZES；顶层 const 是词法绑定，用独立 vm 加载后从 module.exports 取） */
const SIZES = (() => { const ctx = { module: { exports: {} } }; vm.runInNewContext(readFileSync(new URL('../sizes.js', import.meta.url), 'utf8'), ctx); return ctx.module.exports; })();

/** game.js 源码（源码契约用：比如「成功率表只有一份」；2026-12-29 拆分后 = 5 文件拼接） */
const GAME = loadGameSrc();

/** mulberry32：确定性 [0, 1) PRNG */
function seeded(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** 解析 HTML 里的难度按钮：返回 { easy: {disabled, lockedText}, ... } */
function parseButtons(html) {
    const out = {};
    const re = /<button[^>]*data-difficulty="(easy|medium|hard)"[^>]*>([\s\S]*?)<\/button>/g;
    let m;
    while ((m = re.exec(html))) {
        const diff = m[1];
        const tag = html.slice(html.lastIndexOf('<button', m.index), m.index + m[0].length);
        out[diff] = {
            disabled: /\bdisabled\b/.test(tag),
            showsLockHint: html.slice(m.index, m.index + m[0].length).includes('解锁'),
        };
    }
    return out;
}

function makeGame(realm, { attempts = 0, maxAttempts = 3, cleared = false, withSaveMigration = false } = {}) {
    const game = createGameInstance(Game);
    game.metadata = metadata;
    game.persistentState = { player: { realm }, vip: { level: 0 } };
    game.dungeon = { getCurrentAttempts: () => attempts, getMaxAttempts: () => maxAttempts };
    game.hasClearedDungeon = () => cleared;
    if (withSaveMigration) {
        // 记录型 SaveMigration 桩：只关心 migrateEquipmentFields 有没有被调、传的 totalLevel 是多少
        game.__migrateEquipmentCalls = 0;
        game.__migrateEquipmentArgs = [];
        SANDBOX.SaveMigration = {
            normalizePlayerInventory() {},
            migrateEnemyNames() {},
            ensureAppearance() {},   // 形象切换字段迁移（2026-12-29）——本组用例不关心它，但要防 TypeError
            migrateEquipmentFields(player, totalLevel) { game.__migrateEquipmentCalls++; game.__migrateEquipmentArgs.push(totalLevel); },
        };
    } else if (SANDBOX.SaveMigration) {
        delete SANDBOX.SaveMigration;   // 不带 SaveMigration 的用例必须走兜底分支，避免串台
    }
    return game;
}

describe('calculateTotalLevel', () => {
    // 期望值从 game-metadata.js 的 realmConfig 手算：武者境界 10 段，levelCap 10×3 / 20×3 / 30×4
    it('新号（realm 0 / stage 1 / level 1）总等级 = 1', () => {
        expect(makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 }).calculateTotalLevel()).toBe(1);
    });
    it('同一境界：已完成段按各自 levelCap 累加（stage 3 / level 5 → 10 + 10 + 5）', () => {
        expect(makeGame({ currentRealm: 0, currentStage: 3, currentLevel: 5 }).calculateTotalLevel()).toBe(25);
    });
    it('跨境界：之前境界的全部 levelCap 计入（realm 1 / stage 1 / level 1 → 武者 210 + 1）', () => {
        const wuzhe = metadata.realmConfig[0].stages.reduce((s, x) => s + x.levelCap, 0);
        expect(wuzhe).toBe(210);
        expect(makeGame({ currentRealm: 1, currentStage: 1, currentLevel: 1 }).calculateTotalLevel()).toBe(211);
    });

    // 🐛 实机 2026-12-20（Playwright 复现）：登录即被踢回 login.html。loadGameState 第一次调 _normalizePlayerInventory
    // （L5077）在 fetchGameMetadata（L5107）之前 → migrateEquipmentFields(player, this.calculateTotalLevel(), …)
    // → this.metadata.realmConfig 抛 TypeError → catch → logout()。55164c5 平衡重构引入，之后所有账号都登不了。
    it('🐛 metadata 未到（loadGame 第一遍）：不抛，按阶段内等级近似（与 _migratePlayerProgress 同策略）', () => {
        const g = makeGame({ currentRealm: 1, currentStage: 3, currentLevel: 7 });
        g.metadata = undefined;
        expect(() => g.calculateTotalLevel()).not.toThrow();
        expect(g.calculateTotalLevel()).toBe(7);
        g.metadata = { realmConfig: null };
        expect(g.calculateTotalLevel()).toBe(7);
        g.persistentState.player = {};
        expect(g.calculateTotalLevel()).toBe(1);
    });

    it('有 metadata 时结果与无 metadata 近似值的关系：总等级 ≥ 阶段内等级（近似值只用于防御，不用于写存档）', () => {
        const g = makeGame({ currentRealm: 1, currentStage: 3, currentLevel: 7 });
        const exact = g.calculateTotalLevel();
        // 期望值从 metadata 算：武者全部 levelCap + 第二境界前 2 段 levelCap + 7
        const wuzhe = metadata.realmConfig[0].stages.reduce((s, x) => s + x.levelCap, 0);
        const expectExact = wuzhe + metadata.realmConfig[1].stages.slice(0, 2).reduce((s, x) => s + x.levelCap, 0) + 7;
        expect(expectExact).toBe(237);
        expect(exact).toBe(expectExact);
        g.metadata = undefined;
        expect(g.calculateTotalLevel()).toBe(7);
        expect(exact).toBeGreaterThan(g.calculateTotalLevel());
    });

    it('🐛 _normalizePlayerInventory 在 metadata 未到时不调 migrateEquipmentFields（装备缩放要准确的总等级；等 loadGame 第二遍 metadata 到了再迁）', () => {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 }, { withSaveMigration: true });
        g.persistentState.player.inventory = [];
        g.metadata = undefined;
        expect(() => g._normalizePlayerInventory()).not.toThrow();
        expect(g.__migrateEquipmentCalls).toBe(0);
        g.metadata = metadata;
        g._normalizePlayerInventory();
        expect(g.__migrateEquipmentCalls).toBe(1);
        expect(g.__migrateEquipmentArgs[0]).toBe(1);
    });

    it('loadGame 第二遍（fetchGameMetadata 之后）调 _migrateEquipmentFields 补装备迁移——源码契约', () => {
        expect(Game.prototype._migrateEquipmentFields.toString()).toContain('migrateEquipmentFields');
        const src = Game.prototype.loadGame.toString();
        const iFetch = src.indexOf('await this.fetchGameMetadata()');
        const iEquip = src.indexOf('this._migrateEquipmentFields()');
        expect(iFetch).toBeGreaterThan(0);
        expect(iEquip).toBeGreaterThan(iFetch);
        // 新号的 realm 字段在 initializeNewPlayer 里才补齐 → 装备迁移必须排在它之后（2026-12-20 实机第二层）
        const iNewPlayer = src.indexOf('this.initializeNewPlayer()');
        expect(iNewPlayer).toBeGreaterThan(0);
        expect(iEquip).toBeGreaterThan(iNewPlayer);
        // 第一遍 _normalizePlayerInventory 仍在 fetchGameMetadata 之前（顺序本身不变，靠内部守卫）
        expect(src.indexOf('this._normalizePlayerInventory()')).toBeLessThan(iFetch);
    });
});

// ==================== S2 设置项：settings.audio（battle-presentation.md §四.2） ====================

describe('_ensureAudioSettings（settings.audio 补默认，老存档幂等）', () => {
    const DEFAULTS = { bgmVolume: 0.25, barksEnabled: true, mapBgmEnabled: true, sfxVolume: 0.8, voiceVolume: 1.0, voiceMode: 'tts', voiceRate: 1.05 };

    it('老存档没有 settings.audio → 按 metadata.player.defaultSettings.audio 补；其它设置项不动', () => {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        g.persistentState.settings = { autoPlay: true, afkTime: 7 };
        expect(g._ensureAudioSettings()).toBe(true);
        expect(g.persistentState.settings.audio).toEqual(DEFAULTS);
        expect(g.persistentState.settings.autoPlay).toBe(true);
        expect(g.persistentState.settings.afkTime).toBe(7);
    });

    it('已有 settings.audio 但缺字段（旧版本只有 voiceMode）→ 只补缺的，已有值保留', () => {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        g.persistentState.settings = { audio: { voiceMode: 'off' } };
        expect(g._ensureAudioSettings()).toBe(true);
        expect(g.persistentState.settings.audio).toEqual({ ...DEFAULTS, voiceMode: 'off' });
        // 再调一次：幂等，不报「补了」
        expect(g._ensureAudioSettings()).toBe(false);
        expect(g.persistentState.settings.audio).toEqual({ ...DEFAULTS, voiceMode: 'off' });
    });

    it('voiceMode 非法值（手改存档）→ 回落 tts', () => {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        g.persistentState.settings = { audio: { voiceMode: 'loud' } };
        g._ensureAudioSettings();
        expect(g.persistentState.settings.audio.voiceMode).toBe('tts');
    });

    it('metadata 未到 / 没有 settings → 不炸、返回 false', () => {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        g.metadata = undefined;
        expect(g._ensureAudioSettings()).toBe(false);
        g.metadata = metadata;
        g.persistentState = {};
        expect(g._ensureAudioSettings()).toBe(false);
    });

    it('loadGame 第二遍调 _ensureAudioSettings（在 initializeNewPlayer 之后——新号的 settings 在那里才建），且早于 audioManager.init()（init 时 readVoiceSettings 读到的已是补好的值）', () => {
        const src = Game.prototype.loadGame.toString();
        const iNew = src.indexOf('this.initializeNewPlayer()');
        const iAudio = src.indexOf('this._ensureAudioSettings()');
        expect(iNew).toBeGreaterThan(0);
        expect(iAudio).toBeGreaterThan(iNew);
        // audioManager.init() 不在 loadGame 的代码里（在 initAfterLogin，loadGame 之后调）→ 不会读到没补默认的 settings。
        // 剥掉注释再查：注释里提到它不算
        const code = src.split(/\r?\n/).filter(l => !/^\s*\/\//.test(l)).join('\n');
        expect(code).not.toMatch(/this\.audioManager\.init\(/);
        const initSrc = Game.prototype.initAfterLogin.toString();
        expect(initSrc).toContain('this.audioManager.init(');
        // S2 横幅监听：battle2d-ui.js 是经典脚本，加载时 window.eventManager 还不存在（event-manager-browser.js 是 module，延迟执行）
        // → 必须在这里（eventManager 已就绪）显式绑
        expect(initSrc).toContain('this._bindSkillCalloutListener(window.eventManager)');
    });

    it('setAudioSetting(key, value)：写入 settings.audio、saveGameState、audioManager.syncVoiceSettings', () => {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        g.persistentState.settings = {};
        g._ensureAudioSettings();
        const sync = vi.fn(); g.audioManager = { syncVoiceSettings: sync };
        const save = vi.fn(); g.saveGameState = save;
        expect(g.setAudioSetting('voiceMode', 'off')).toBe(true);
        expect(g.persistentState.settings.audio.voiceMode).toBe('off');
        expect(sync).toHaveBeenCalledTimes(1);
        expect(save).toHaveBeenCalledTimes(1);
        expect(g.setAudioSetting('nope', 1)).toBe(false);     // 未知键不写
        expect(g.setAudioSetting('voiceMode', 'loud')).toBe(false);   // 非法值不写
    });

    it('setAudioSetting(mapBgmEnabled)：布尔写入 + 联动 mapBgm.setMapEnabled（经 setVolumeSettings），非布尔拒绝', () => {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        g.persistentState.settings = {};
        g._ensureAudioSettings();
        const mapBgmCalls = [];
        g.audioManager = { syncVoiceSettings: vi.fn() };
        g.saveGameState = vi.fn();
        SANDBOX.window = SANDBOX.window || SANDBOX;
        const orig = SANDBOX.mapBgm;
        SANDBOX.mapBgm = {
            setVolumeSettings: (a) => mapBgmCalls.push(a.mapBgmEnabled),
            setMapEnabled: (v) => mapBgmCalls.push(v),
        };
        try {
            expect(g.setAudioSetting('mapBgmEnabled', false)).toBe(true);
            expect(g.persistentState.settings.audio.mapBgmEnabled).toBe(false);
            expect(mapBgmCalls).toContain(false);   // 经 setVolumeSettings 传到 mapBgm
            expect(g.setAudioSetting('mapBgmEnabled', 'off')).toBe(false);   // 非布尔 → 不写
            expect(g.persistentState.settings.audio.mapBgmEnabled).toBe(false);
        } finally {
            if (orig === undefined) delete SANDBOX.mapBgm; else SANDBOX.mapBgm = orig;
        }
    });
});

describe('设置弹窗（openSettingsModal / closeSettingsModal / _renderAudioSettings / pickAudioVoiceMode / previewVoice）', () => {
    /** 极简 DOM：记 classList / textContent / style，querySelector 只认 id */
    function mkEl(id, attrs = {}) {
        const el = {
            id, className: '', textContent: '', value: '', disabled: false, _cls: new Set(), _attrs: attrs,
            classList: { add(...c) { c.forEach(x => el._cls.add(x)); }, remove(...c) { c.forEach(x => el._cls.delete(x)); }, contains: (c) => el._cls.has(c), toggle(c, f) { if (f === undefined) f = !el._cls.has(c); f ? el._cls.add(c) : el._cls.delete(c); return f; } },
            getAttribute: (n) => (n in el._attrs ? el._attrs[n] : null),
            addEventListener() {},
        };
        Object.defineProperty(el, 'hidden', { get() { return el._hidden || false; }, set(v) { el._hidden = v; } });
        return el;
    }
    function mkDoc(ids) {
        const els = {};
        for (const id of ids) {
            const attrs = {};
            if (id.startsWith('voice-mode-')) attrs['data-voice-mode'] = id.slice('voice-mode-'.length);
            if (id.startsWith('audio-')) attrs['data-audio-key'] = id.slice('audio-'.length);
            els[id] = mkEl(id, attrs);
        }
        return {
            els,
            getElementById: (id) => els[id] || null,
            querySelectorAll: (sel) => sel === '[data-voice-mode]' ? Object.values(els).filter(e => e.id.startsWith('voice-mode-')) : sel === '[data-audio-key]' ? Object.values(els).filter(e => e.id.startsWith('audio-')) : [],
            createElement: () => mkEl('tmp'),
            body: mkEl('body'),
        };
    }
    const IDS = ['settings-modal', 'voice-mode-off', 'voice-mode-tts', 'voice-mode-clip', 'voice-mode-both',
        'audio-voiceVolume', 'audio-voiceRate', 'audio-bgmVolume', 'audio-sfxVolume', 'voice-volume-val', 'voice-rate-val', 'bgm-volume-val', 'sfx-volume-val',
        'audio-mapBgmEnabled',
        'voice-preview-btn', 'voice-support-hint'];

    function mkGameWithDoc() {
        const g = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        g.persistentState.settings = {};
        g._ensureAudioSettings();
        const doc = mkDoc(IDS);
        SANDBOX.document = doc;                  // vm 里的方法解析的是沙箱全局 document，不是 g.document
        return { g, doc };
    }
    afterEach(() => { delete SANDBOX.document; });

    it('openSettingsModal：移除 hidden、按 settings.audio 高亮当前 voiceMode 分段按钮、range 填当前值、显示百分比', () => {
        const { g, doc } = mkGameWithDoc();
        g.setAudioSetting = vi.fn(); g.saveGameState = vi.fn();
        g.persistentState.settings.audio.voiceMode = 'clip';
        g.persistentState.settings.audio.voiceVolume = 0.7;
        g.persistentState.settings.audio.bgmVolume = 0.25;
        g.openSettingsModal();
        expect(doc.els['settings-modal']._cls.has('hidden')).toBe(false);
        expect(doc.els['voice-mode-clip']._cls.has('active')).toBe(true);
        expect(doc.els['voice-mode-tts']._cls.has('active')).toBe(false);
        expect(doc.els['audio-voiceVolume'].value).toBe('0.7');
        expect(doc.els['voice-volume-val'].textContent).toBe('70%');
        expect(doc.els['bgm-volume-val'].textContent).toBe('25%');
        expect(doc.els['voice-support-hint'].textContent).toContain('浏览器语音');
        // 地图音乐开关：checked 跟随 mapBgmEnabled（缺省 = 开）
        expect(doc.els['audio-mapBgmEnabled'].checked).toBe(true);
        g.persistentState.settings.audio.mapBgmEnabled = false;
        g._renderAudioSettings();
        expect(doc.els['audio-mapBgmEnabled'].checked).toBe(false);
    });

    it('closeSettingsModal：加 hidden', () => {
        const { g, doc } = mkGameWithDoc();
        g.openSettingsModal();
        g.closeSettingsModal();
        expect(doc.els['settings-modal']._cls.has('hidden')).toBe(true);
    });

    it('pickAudioVoiceMode(mode)：调 setAudioSetting(voiceMode) 成功后切 active；非法 mode / setAudioSetting 返回 false 不动', () => {
        const { g, doc } = mkGameWithDoc();
        g.openSettingsModal();
        g.setAudioSetting = vi.fn((k, v) => ['off', 'tts', 'clip', 'both'].includes(v));
        g.pickAudioVoiceMode('both');
        expect(g.setAudioSetting).toHaveBeenCalledWith('voiceMode', 'both');
        expect(doc.els['voice-mode-both']._cls.has('active')).toBe(true);
        expect(doc.els['voice-mode-clip']._cls.has('active')).toBe(false);
        g.pickAudioVoiceMode('loud');
        expect(g.setAudioSetting).toHaveBeenLastCalledWith('voiceMode', 'loud');
        expect(doc.els['voice-mode-both']._cls.has('active')).toBe(true);       // 失败 → 不切
    });

    it('previewVoice：voicePlayer 存在且有中文音色 → speak(试听文案, { force: true })，不提示不支持；没有 zh 音色 → 提示「当前设备不支持」且不 speak', () => {
        const { g, doc } = mkGameWithDoc();
        g.showToast = vi.fn();
        const speak = vi.fn(() => true);
        g.audioManager = { voicePlayer: { speak, hasZhVoice: true } };
        g.previewVoice();
        expect(speak).toHaveBeenCalledWith(expect.stringContaining('重击'), { force: true });
        expect(g.showToast).not.toHaveBeenCalledWith(expect.stringContaining('当前设备'));
        const speak2 = vi.fn();
        g.audioManager = { voicePlayer: { speak: speak2, hasZhVoice: false } };
        g.previewVoice();
        expect(speak2).not.toHaveBeenCalled();
        expect(g.showToast).toHaveBeenCalledWith(expect.stringContaining('当前设备'));
    });

    it('previewVoice：voiceMode=off → 只提示「先开启」，不 speak', () => {
        const { g, doc } = mkGameWithDoc();
        g.persistentState.settings.audio.voiceMode = 'off';
        g.showToast = vi.fn();
        const speak = vi.fn();
        g.audioManager = { voicePlayer: { speak, hasZhVoice: true } };
        g.previewVoice();
        expect(speak).not.toHaveBeenCalled();
        expect(g.showToast).toHaveBeenCalledWith(expect.stringContaining('先开启'));
    });
});

describe('createDifficultyButtons（真实源码）', () => {
    test('代码里不再引用不存在的 player.level', () => {
        expect(Game.prototype.createDifficultyButtons.toString()).not.toMatch(/player\??\.level\b/);
        expect(Game.prototype.createDifficultyButtons.toString()).toContain('calculateTotalLevel()');
    });

    test('新号（总等级 1）：简单可挑战，普通/困难锁定并显示 "Lv.X解锁"', () => {
        const game = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        expect(game.calculateTotalLevel()).toBe(1);

        const html = game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine);
        const btn = parseButtons(html);

        expect(btn.easy.disabled).toBe(false);
        expect(btn.easy.showsLockHint).toBe(false);
        expect(btn.medium.disabled).toBe(true);
        expect(btn.medium.showsLockHint).toBe(true);
        expect(btn.hard.disabled).toBe(true);
        expect(btn.hard.showsLockHint).toBe(true);
        expect(html).toContain('Lv.10解锁');
        expect(html).toContain('Lv.20解锁');
    });

    test('总等级 25：全部难度解锁', () => {
        const game = makeGame({ currentRealm: 0, currentStage: 3, currentLevel: 5 });
        expect(game.calculateTotalLevel()).toBe(25);

        const btn = parseButtons(game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine));
        for (const d of ['easy', 'medium', 'hard']) {
            expect(btn[d].disabled, d).toBe(false);
            expect(btn[d].showsLockHint, d).toBe(false);
        }
    });

    test('恰好达到门槛（总等级 10）时普通难度解锁（边界为 >=）', () => {
        const game = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 10 });
        expect(game.calculateTotalLevel()).toBe(10);

        const btn = parseButtons(game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine));
        expect(btn.medium.disabled).toBe(false);
        expect(btn.hard.disabled).toBe(true);
    });

    test('次数用尽时即使等级达标也禁用（但不显示解锁提示）', () => {
        const game = makeGame({ currentRealm: 0, currentStage: 3, currentLevel: 5 }, { attempts: 3 });
        const btn = parseButtons(game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine));
        expect(btn.hard.disabled).toBe(true);
        expect(btn.hard.showsLockHint).toBe(false);
    });
});

describe('performCraft（真实源码）—— 合成成功率表 + 随机源', () => {
    let uid = 0;
    const eq = (type, rarity, level = 1) => ({ id: `t${++uid}`, name: `${rarity}${type}`, type, level, rarity, refineLevel: 0, stats: { attack: 1 } });

    /** 合成界面 DOM：3 个槽位指向背包索引；合成石勾选框；结果槽 */
    function craftDom(sandbox, { itemIds = [0, 1, 2], useStone = false } = {}) {
        const slots = itemIds.map((id, i) => ({ dataset: { itemId: String(id) }, i }));
        const result = { innerHTML: '' };
        const checkbox = { checked: useStone };
        sandbox.document.querySelectorAll = (sel) => (sel === '[craft-data-slot]' ? slots : []);
        sandbox.document.getElementById = (id) => ({ 'use-fusion-stone': checkbox, 'craft-result-slot': result, 'craft-success-sound': null, 'craft-fail-sound': null }[id] || null);
        return { slots, result, checkbox };
    }

    /** 必须用 env.Game：vm 里定义的方法永远在它自己的 sandbox 里解析 document / CombatEngine，和别的 loadRealGame() 实例不互通 */
    function mkCraftGame(env, { rarity = 'white', stones = 0, count = 3, level = 1 } = {}) {
        const g = createGameInstance(env.Game);
        g.persistentState = { player: { inventory: Array.from({ length: count }, () => eq('weapon', rarity, level)), consumables: { fusion_stone: stones }, realm: { currentRealm: 0 }, equipment: {} }, resources: {} };
        g.metadata = metadata;
        g.equipmentSystem = new EquipmentSystem(g);
        g.equipmentSystem.getEquipmentColorClass = vi.fn(() => '');
        g.equipmentSystem.getEquipmentIcon = vi.fn(() => '');
        g.addBattleLog = vi.fn();
        g.updateUI = vi.fn();
        g.collectionSystem = { recordEquipment: vi.fn() };
        env.sandbox.CombatEngine = CombatEngine;
        return g;
    }

    beforeEach(() => { globalThis.SIZES = SIZES; globalThis.CombatEngine = CombatEngine; CombatEngine.resetRng(); });
    afterEach(() => { CombatEngine.resetRng(); });

    it('不是 3 件 → 日志"需要3个装备"，不动背包、不掷骰子', () => {
        const env = loadRealGame();
        craftDom(env.sandbox, { itemIds: [0, 1] });
        const g = mkCraftGame(env, { count: 2 });
        CombatEngine.rng = vi.fn(() => 0);
        g.performCraft();
        expect(g.addBattleLog).toHaveBeenCalledWith('需要3个装备才能合成！');
        expect(g.persistentState.player.inventory).toHaveLength(2);
        expect(CombatEngine.rng).not.toHaveBeenCalled();
    });

    it('类型 / 等级 / 品质不一致 → 日志带原因，不动背包', () => {
        const env = loadRealGame();
        craftDom(env.sandbox);
        const g = mkCraftGame(env);
        g.persistentState.player.inventory[1] = eq('armor', 'white');
        g.performCraft();
        expect(g.addBattleLog.mock.calls[0][0]).toContain('类型不匹配');
        expect(g.persistentState.player.inventory).toHaveLength(3);
    });

    it('彩色（最高品质）拒绝合成', () => {
        const env = loadRealGame();
        craftDom(env.sandbox);
        const g = mkCraftGame(env, { rarity: 'rainbow' });
        g.performCraft();
        expect(g.addBattleLog).toHaveBeenCalledWith('彩色装备已经是最高品质，无法继续合成！');
        expect(g.persistentState.player.inventory).toHaveLength(3);
    });

    /** 以 rand()=r 跑一次合成，返回是否成功（按日志判断） */
    const succeeds = (rarity, r, stones = 0, level = 1) => {
        const env = loadRealGame();
        craftDom(env.sandbox, { useStone: stones > 0 });
        const g = mkCraftGame(env, { rarity, stones, level });
        CombatEngine.rng = () => r;
        g.performCraft();
        return g.addBattleLog.mock.calls.some(c => String(c[0]).startsWith('合成成功'));
    };

    it('武者期基准表（白 100 / 蓝 100 / 紫 90 / 金 40；边界为 r×100 < rate）', () => {
        const cases = [['white', 1.00], ['blue', 1.00], ['purple', 0.90], ['gold', 0.40]];
        for (let i = 1; i < cases.length; i++) expect(cases[i][1]).toBeLessThanOrEqual(cases[i - 1][1]);
        for (const [rarity, rate] of cases) {
            if (rate < 1) expect(succeeds(rarity, rate), `${rarity} r=${rate}`).toBe(false);
            expect(succeeds(rarity, rate - 0.001), `${rarity} r=${rate - 0.001}`).toBe(true);
        }
        // 白 / 蓝武者期必成：任何 rand() 都成功
        expect(succeeds('white', 0.999)).toBe(true);
        expect(succeeds('blue', 0.999)).toBe(true);
    });

    it('境界递减：白蓝紫 ×0.88；金 → 彩单独陡降 40 × 0.75^档（武者 40 → 金丹 16 → 化神 9）；同 rand() 下武者成、金丹败', () => {
        const gold = [1, 2, 3, 4, 5, 6].map(l => EquipmentSystem.craftSuccessRate('gold', l));
        expect(gold).toEqual([40, 30, 22, 16, 12, 9]);                         // floor(40 × 0.75^(n−1))
        for (let i = 1; i < gold.length; i++) expect(gold[i]).toBeLessThan(gold[i - 1]);
        // 用户：「金丹应该比武者装备难很多」—— 金丹只有武者的 40%（相对），不是象征性的几个点
        expect(gold[3] / gold[0]).toBeLessThanOrEqual(0.4);
        // 行为：r = 0.35 → 武者 35 < 40 成；金丹 35 ≥ 16 败
        expect(succeeds('gold', 0.35, 0, 1)).toBe(true);
        expect(succeeds('gold', 0.35, 0, 4)).toBe(false);
        // 低品质也跟着境界走但只 ×0.88：武者白装必成，化神白装 r=0.6 败（100 × 0.88⁵ = 52.8 → 52）
        expect(EquipmentSystem.craftSuccessRate('white', 6)).toBe(52);
        expect(EquipmentSystem.craftSuccessRate('purple', 6)).toBe(47);
        expect(succeeds('white', 0.6, 0, 6)).toBe(false);
    });

    it('level 夹紧 1–6、非数字回 1：craftSuccessRate(r, 0) = craftSuccessRate(r, 1)，r=9 = r=6', () => {
        expect(EquipmentSystem.craftSuccessRate('gold', 0)).toBe(EquipmentSystem.craftSuccessRate('gold', 1));
        expect(EquipmentSystem.craftSuccessRate('gold', 9)).toBe(EquipmentSystem.craftSuccessRate('gold', 6));
        expect(EquipmentSystem.craftSuccessRate('gold', 'x')).toBe(40);
        expect(EquipmentSystem.craftSuccessRate('gold', 2.7)).toBe(EquipmentSystem.craftSuccessRate('gold', 2));
    });

    it('合成石 +20%（固定，用户定不动）：在境界倍率之后再加；武者金 40 → 60、金丹金 16 → 36、武者白 100 + 20 钳到 100', () => {
        expect(succeeds('gold', 0.59, 1, 1)).toBe(true);
        expect(succeeds('gold', 0.60, 1, 1)).toBe(false);
        expect(succeeds('gold', 0.35, 1, 4)).toBe(true);
        expect(succeeds('gold', 0.36, 1, 4)).toBe(false);
        expect(succeeds('white', 0.999, 1, 1)).toBe(true);
    });

    it('合成成功率 / 逻辑单一来源：EquipmentSystem.craftSuccessRate + craft；game.js 只收集槽位、调 previewCraft / craft', () => {
        expect(EquipmentSystem.craftSuccessRate('white', 1)).toBe(100);
        expect(EquipmentSystem.craftSuccessRate('blue', 1)).toBe(100);
        expect(EquipmentSystem.craftSuccessRate('purple', 1)).toBe(90);
        expect(EquipmentSystem.craftSuccessRate('gold', 1)).toBe(40);
        expect(EquipmentSystem.craftSuccessRate('rainbow', 1)).toBe(70);      // 不在表里 → 默认（彩装不可合成，performCraft 先拦）
        expect(EquipmentSystem.CRAFT_RATES).toEqual({
            white: { base: 100, decay: 0.88 },
            blue: { base: 100, decay: 0.88 },
            purple: { base: 90, decay: 0.88 },
            gold: { base: 40, decay: 0.75 },
        });
        expect(EquipmentSystem.CRAFT_REALM_DECAY).toBe(0.88);
        expect(EquipmentSystem.CRAFT_FUSION_STONE_BONUS).toBe(20);
        expect(EquipmentSystem.RARITY_ORDER).toEqual(['white', 'blue', 'purple', 'gold', 'rainbow']);
        // 源码契约：game.js 预览调 previewCraft、结算调 craft，不再自己算成功率 / 手抄表；实现在 equipment.js
        // 2026-12-29 game 拆分：updateCraftSuccessRate / performCraft / getNextRarity 都在 game-inventory.js（挂载形态）
        const invIdx = (sig) => GAME.indexOf(`    P.${sig.replace(/\(.*/, '')} = `);
        const preview = GAME.slice(invIdx('updateCraftSuccessRate('), invIdx('performCraft('));
        const settle = GAME.slice(invIdx('performCraft('), invIdx('getNextRarity('));
        expect(preview).toContain('previewCraft(');
        expect(settle).toContain('.craft(');
        expect(preview).not.toContain('craftSuccessRate(');
        expect(settle).not.toContain('craftSuccessRate(');
        expect(GAME).not.toMatch(/case 'rainbow':\s*successRate = 30/);
        expect(GAME).not.toMatch(/successRate = (90|80|60)\b/);
        expect(GAME).not.toMatch(/bonusRate = 20;/);
        const EQUIP_SRC = readFileSync(new URL('../equipment.js', import.meta.url), 'utf8');
        expect(EQUIP_SRC).toContain('CRAFT_FUSION_STONE_BONUS');
        expect(EQUIP_SRC).toMatch(/craft\(items, \{ useFusionStone = false \} = \{\}\) \{/);
    });

    it('成功：消耗 3 件材料、新装备品质升一级、图鉴记录；失败：消耗 3 件、返还 1 件原品质', () => {
        const run = (r) => {
            const env = loadRealGame();
            craftDom(env.sandbox);
            const g = mkCraftGame(env, { rarity: 'blue', level: 6 });   // 化神蓝装 52%（武者期蓝装必成，测不了失败分支）
            const before = [...g.persistentState.player.inventory];
            CombatEngine.rng = () => r;
            g.performCraft();
            return { g, before, after: g.persistentState.player.inventory };
        };
        const ok = run(0);                                            // 0 < 52 → 成功
        expect(ok.before.every(it => !ok.after.includes(it))).toBe(true);
        expect(ok.after).toHaveLength(1);
        expect(ok.after[0].rarity).toBe('purple');
        expect(ok.g.collectionSystem.recordEquipment).toHaveBeenCalledWith(ok.after[0]);
        expect(ok.g.addBattleLog.mock.calls[0][0]).toMatch(/^合成成功/);

        const fail = run(0.99);                                       // 99 ≥ 52 → 失败
        expect(fail.after).toHaveLength(1);
        expect(fail.after[0].rarity).toBe('blue');
        expect(fail.g.collectionSystem.recordEquipment).not.toHaveBeenCalled();
        expect(fail.g.addBattleLog.mock.calls[0][0]).toMatch(/^合成失败/);
    });

    it('勾选合成石且有库存 → 加成 20%、扣 1 颗；没勾选或没库存 → 不扣', () => {
        const env = loadRealGame();
        craftDom(env.sandbox, { useStone: true });
        const g = mkCraftGame(env, { rarity: 'gold', stones: 1, level: 4 });
        CombatEngine.rng = () => 0.3;                                 // 金丹金装：30 ≥ 16（不加石必败）、30 < 16+20=36 → 合成石决定了这一把的成败
        g.performCraft();
        expect(g.persistentState.player.consumables.fusion_stone).toBe(0);
        expect(g.addBattleLog.mock.calls.some(c => String(c[0]).startsWith('合成成功'))).toBe(true);
        expect(g.addBattleLog).toHaveBeenCalledWith('使用了合成石，成功率+20%！');

        const env2 = loadRealGame();
        craftDom(env2.sandbox, { useStone: false });
        const g2 = mkCraftGame(env2, { rarity: 'gold', stones: 5 });
        CombatEngine.rng = () => 0.5;
        g2.performCraft();
        expect(g2.persistentState.player.consumables.fusion_stone).toBe(5);
    });

    it('随机源走 CombatEngine.rand()：Math.random 调用 0 次，同种子结果一致', () => {
        const spy = vi.spyOn(Math, 'random').mockImplementation(() => 0.5);
        try {
            const run = () => {
                const env = loadRealGame();
                craftDom(env.sandbox);
                const g = mkCraftGame(env, { rarity: 'purple' });
                CombatEngine.rng = seeded(777);
                g.performCraft();
                return { log: g.addBattleLog.mock.calls.map(c => c[0]), inv: g.persistentState.player.inventory.map(it => `${it.rarity}:${it.name}`) };
            };
            expect(run()).toEqual(run());
            expect(spy).toHaveBeenCalledTimes(0);
        } finally { spy.mockRestore(); }
    });
});

// ==================== 来源：tests/combat/statCaps.test.js ====================
const CAPS = Game.STAT_CAPS;
const applyStatCaps = (s) => Game.applyStatCaps(s);

describe('属性封顶 STAT_CAPS · applyStatCaps 纯函数', () => {
    it('暴击率超过 75% 应夹回 0.75', () => {
        expect(applyStatCaps({ criticalRate: 1.2 }).criticalRate).toBe(0.75);
        expect(applyStatCaps({ criticalRate: 2.0 }).criticalRate).toBe(0.75);
    });

    it('闪避率超过 50% 应夹回 0.50', () => {
        expect(applyStatCaps({ dodgeRate: 0.9 }).dodgeRate).toBe(0.5);
    });

    it('命中率超过 95% 应夹回 0.95', () => {
        expect(applyStatCaps({ accuracy: 1.5 }).accuracy).toBe(0.95);
    });

    it('韧性超过 60% 应夹回 0.60', () => {
        expect(applyStatCaps({ tenacity: 0.8 }).tenacity).toBe(0.6);
    });

    it('critDamage over 150 should be capped to 150 (multiplier <= 3.0)', () => {
        expect(applyStatCaps({ critDamage: 300 }).critDamage).toBe(150);
        expect(applyStatCaps({ critDamage: 50 }).critDamage).toBe(50);
    });

    it('未超限的值保持不变', () => {
        const s = applyStatCaps({ criticalRate: 0.3, dodgeRate: 0.2, accuracy: 0.85, tenacity: 0.4 });
        expect(s).toEqual({ criticalRate: 0.3, dodgeRate: 0.2, accuracy: 0.85, tenacity: 0.4 });
    });

    it('非封顶属性（attack/hp/speed）不受影响', () => {
        const s = applyStatCaps({ attack: 99999, hp: 50000, speed: 200, criticalRate: 5 });
        expect(s.attack).toBe(99999);
        expect(s.hp).toBe(50000);
        expect(s.criticalRate).toBe(0.75);
    });

    it('null 安全', () => {
        expect(applyStatCaps(null)).toBeNull();
    });

    it('STAT_CAPS 上限值合理（策划可调）', () => {
        // 契约：上限必须是 (0,1] 区间，且闪避 < 暴击（闪避更破坏体感）
        expect(CAPS.criticalRate).toBeGreaterThan(0);
        expect(CAPS.criticalRate).toBeLessThanOrEqual(1);
        expect(CAPS.dodgeRate).toBeLessThan(CAPS.criticalRate);
    });
});

describe('属性封顶 · 两侧入口都必须走 applyStatCaps', () => {
    /** 一个全属性都超限的敌人（accuracy / dodge / criticalRate 按百分比存） */
    const overEnemy = { name: '测试怪', attack: 99999, defense: 1, hp: 1, maxHp: 1, speed: 200, luck: 9999, accuracy: 150, dodge: 95, criticalRate: 120, tenacity: 90, critDamage: 400 };

    it('getEnemyActualStats：超限的命中 / 闪避 / 暴击 / 韧性 / 暴伤全部夹回上限（曾因 return 位置错误从未封顶）', () => {
        const g = createGameInstance(Game);
        g.transientState = { enemy: overEnemy };
        const s = g.getEnemyActualStats();
        expect(s.accuracy).toBe(CAPS.accuracy);
        expect(s.dodgeRate).toBe(CAPS.dodgeRate);
        expect(s.criticalRate).toBe(CAPS.criticalRate);
        expect(s.tenacity).toBe(CAPS.tenacity);
        expect(s.critDamage).toBe(CAPS.critDamage);
        // 非封顶属性不动
        expect(s.attack).toBe(99999);
        expect(s.speed).toBe(200);
    });

    it('getEnemyActualStats：未超限的敌人按百分比换算后保持原值', () => {
        const g = createGameInstance(Game);
        g.transientState = { enemy: { name: '测试怪', attack: 10, defense: 3, hp: 30, maxHp: 30, speed: 10, luck: 0, accuracy: 80, dodge: 10, criticalRate: 20, tenacity: 10, critDamage: 50 } };
        const s = g.getEnemyActualStats();
        expect(s.accuracy).toBeCloseTo(0.8, 9);
        expect(s.dodgeRate).toBeCloseTo(0.1, 9);
        expect(s.criticalRate).toBeCloseTo(0.2, 9);
        expect(s.tenacity).toBeCloseTo(0.1, 9);
        expect(s.critDamage).toBe(50);
    });

    it('getEnemyActualStats：没有敌人 → null', () => {
        const g = createGameInstance(Game);
        g.transientState = { enemy: null };
        expect(g.getEnemyActualStats()).toBeNull();
    });

    it('getActualStats（玩家侧）同样封顶——对照，保证两侧一致', () => {
        const g = createGameInstance(Game);
        g.transientState = { player: {} };
        g.persistentState = { player: { attack: 100, defense: 50, hp: 500, maxHp: 1000, speed: 10, luck: 0, accuracy: 120, dodgeRate: 80, criticalRate: 95, tenacity: 80, critDamage: 200 } };
        g._computedCache = { equipmentEffects: {} }; g.metadata = {};
        g.vipSystem = null;
        const s = g.getActualStats();
        expect(s.criticalRate).toBe(CAPS.criticalRate);
        expect(s.dodgeRate).toBe(CAPS.dodgeRate);
        expect(s.accuracy).toBe(CAPS.accuracy);
        expect(s.tenacity).toBe(CAPS.tenacity);
        expect(s.critDamage).toBe(CAPS.critDamage);
        expect(s.attack).toBe(100);
    });

    it('战力口径排除战斗临时 buff（2026-12-28 用户 report「打完怪战力下降」）：excludeBattleTemp 忽略 tempAttack/DefenseBonus，默认口径保留', () => {
        const g = createGameInstance(Game);
        g.transientState = { player: {} };
        g.persistentState = { player: { attack: 100, defense: 50, hp: 500, maxHp: 1000, speed: 10, luck: 0, tempAttackBonus: 0.5, tempDefenseBonus: 0.5 } };
        g._computedCache = { equipmentEffects: {} }; g.metadata = {};
        g.vipSystem = null;
        // 默认口径（战斗数值）：buff 生效 → 攻 100×1.5 = 150、防 50×1.5 = 75
        const battle = g.getActualStats();
        expect(battle.attack).toBe(150);
        expect(battle.defense).toBe(75);
        // 战力口径：忽略临时 buff → 攻 100 / 防 50（和没上 buff 的常态一致）
        const calm = g.getActualStats({ excludeBattleTemp: true });
        expect(calm.attack).toBe(100);
        expect(calm.defense).toBe(50);
        // 战力值：上着 buff 算出来的战力 = 不上 buff 的战力（战斗中不虚高、打完怪不会回落）
        g.persistentState.player.tempAttackBonus = 0;
        g.persistentState.player.tempDefenseBonus = 0;
        const powerCalm = g.calculatePlayerCombatPower();
        g.persistentState.player.tempAttackBonus = 0.5;
        g.persistentState.player.tempDefenseBonus = 0.5;
        expect(g.calculatePlayerCombatPower()).toBe(powerCalm);
    });
});

// ==================== addBattleLog（真实源码；替代原 tests/combat/addBattleLog.test.js 的手抄 mock 版）====================
describe('addBattleLog（真实源码）', () => {
    let env, g;
    beforeEach(() => { eventManager.clear(); env = loadRealGame(); env.sandbox.eventManager = eventManager; g = createGameInstance(env.Game); g.transientState = {}; g.updateBattleLogUI = vi.fn(); });
    afterEach(() => eventManager.clear());

    it('发 battle:log（message + timestamp）、追加到 battleLog、刷新 UI——三者顺序：事件先于状态', () => {
        const seen = [];
        eventManager.on('battle:log', (e) => seen.push(['event', e.data.message, g.transientState.battle ? g.transientState.battle.battleLog.length : 'no-battle']));
        g.addBattleLog('第一条');
        expect(seen).toEqual([['event', '第一条', 'no-battle']]);           // 事件发出时 battleLog 还没建（事件在状态之前）
        expect(g.transientState.battle.battleLog).toEqual(['第一条']);
        expect(g.updateBattleLogUI).toHaveBeenCalledWith('第一条');
        expect(typeof g.transientState.battle.battleLog.length).toBe('number');
    });

    it('事件 data 带 timestamp；同一条消息多次调用发多次', () => {
        const cb = vi.fn(); eventManager.on('battle:log', cb);
        g.addBattleLog('a'); g.addBattleLog('b'); g.addBattleLog('a');
        expect(cb).toHaveBeenCalledTimes(3);
        expect(cb.mock.calls.map(c => c[0].data.message)).toEqual(['a', 'b', 'a']);
        expect(cb.mock.calls[0][0].data.timestamp).toBeGreaterThan(0);
    });

    it('battleLog 超过 10 条时丢最旧的', () => {
        for (let i = 0; i < 12; i++) g.addBattleLog(`m${i}`);
        expect(g.transientState.battle.battleLog).toHaveLength(10);
        expect(g.transientState.battle.battleLog[0]).toBe('m2');
        expect(g.transientState.battle.battleLog[9]).toBe('m11');
    });

    it('transientState.battle 已存在但没有 battleLog → 先建数组', () => {
        g.transientState = { battle: { inBattle: true } };
        g.addBattleLog('x');
        expect(g.transientState.battle).toEqual({ inBattle: true, battleLog: ['x'] });
    });

    it('eventManager 不存在时不抛（typeof 守卫），日志仍进 battleLog', () => {
        delete env.sandbox.eventManager;
        expect(() => g.addBattleLog('无事件总线')).not.toThrow();
        expect(g.transientState.battle.battleLog).toEqual(['无事件总线']);
    });

    it('任意字符串（空串 / HTML / emoji / 超长）原样透传', () => {
        const cb = vi.fn(); eventManager.on('battle:log', cb);
        const msgs = ['', '<b>粗体</b>', '💥暴击', 'x'.repeat(1000)];
        msgs.forEach(m => g.addBattleLog(m));
        expect(cb.mock.calls.map(c => c[0].data.message)).toEqual(msgs);
        expect(g.updateBattleLogUI.mock.calls.map(c => c[0])).toEqual(msgs);
    });
});

// ==================== fleeBattle（真实源码；v2.0 全屏战斗的逃跑按钮）====================
describe('fleeBattle（真实源码）', () => {
    let env, g, exitBtn;
    beforeEach(() => {
        eventManager.clear();
        env = loadRealGame();
        env.sandbox.eventManager = eventManager;
        exitBtn = { clicked: 0, click() { this.clicked++; } };
        env.sandbox.document = { getElementById: (id) => (id === 'exit-dungeon-btn' ? exitBtn : null) };
        g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true }, enemy: { name: '野狼', hp: 80, maxHp: 100 } };
        g.persistentState = { player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100 } };
        g.updateBattleLogUI = vi.fn();
        g.closeBattleModal = vi.fn(() => { g.transientState.battle.inBattle = false; });
        g.updateHealthBars = vi.fn();
        g.battleScene = { _b2d: true };          // 有战斗壳才会刷画布血条（和 useSkill 的守卫一致）
        g.dungeon = { currentDungeon: null };
    });
    afterEach(() => eventManager.clear());

    it('普通战斗：扣 FLEE_ENERGY_COST 灵力、发 battle:energy 刷新灵力条、记一条日志、关闭战斗弹窗（敌人不删）', () => {
        const energyEvents = [];
        eventManager.on('battle:energy', (e) => energyEvents.push(e.data));
        g.fleeBattle();
        const cost = env.Game.FLEE_ENERGY_COST;
        expect(cost).toBe(10);
        expect(g.persistentState.player.energy).toBe(50 - cost);
        expect(energyEvents).toHaveLength(1);
        expect(energyEvents[0].energy).toBe(40);
        expect(g.updateHealthBars).toHaveBeenCalledTimes(1);
        expect(g.transientState.battle.battleLog).toEqual([`你消耗${cost}灵力，逃离了战斗。`]);
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(g.transientState.enemy.hp).toBe(80);          // 敌人满血留在地图上
    });

    it('灵力不足：不扣灵力、不关弹窗、只提示；刚好等于消耗时可以逃', () => {
        const energyEvents = [];
        eventManager.on('battle:energy', (e) => energyEvents.push(e.data));
        g.persistentState.player.energy = 9;
        g.fleeBattle();
        expect(g.persistentState.player.energy).toBe(9);
        expect(energyEvents).toHaveLength(0);
        expect(g.closeBattleModal).not.toHaveBeenCalled();
        expect(g.transientState.battle.battleLog).toEqual(['灵力不足，无法逃跑！需要10灵力']);
        g.persistentState.player.energy = 10;
        g.fleeBattle();
        expect(g.persistentState.player.energy).toBe(0);
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
    });

    it('副本中：不扣灵力、不记日志，转发到 exit-dungeon-btn（退出副本确认流程）', () => {
        g.dungeon.currentDungeon = 'spirit_stone_mine';
        g.fleeBattle();
        expect(exitBtn.clicked).toBe(1);
        expect(g.persistentState.player.energy).toBe(50);
        expect(g.transientState.battle.battleLog).toBeUndefined();   // 没走过 addBattleLog
        expect(g.closeBattleModal).not.toHaveBeenCalled();
    });

    it('不在战斗中：直接 closeBattleModal，不扣灵力', () => {
        g.transientState.battle.inBattle = false;
        g.fleeBattle();
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(g.persistentState.player.energy).toBe(50);
    });
});
