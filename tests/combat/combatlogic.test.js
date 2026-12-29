/**
 * combatlogic.js —— 真实 combatlogic.js（loadRealGame 沙箱加载 game.js + combatlogic.js）
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。
 * 2026-12-16 并入：tests/dungeon/dungeonCompletion.test.js 的 closeBattleModal 块；原 tests/combat/useSkill.test.js /
 * battleEnd.test.js 把方法手抄在 mock 里再断言 mock 发了事件（源码坏了照样绿；useSkill 版还漏了灵力门槛 / 减耗 /
 * soundUrl 等字段，battleEnd 版把 battle:victory 的 enemy 写成了名字——真实是对象），已删，改为下面的真实源码用例。
 *
 * Bug（2026-03，closeBattleModal）：
 *   1. 战斗背景音乐在战斗结束后继续播放
 *   2. 战斗结束后无法移动，提示"正在战斗中"（inBattle 没复位）
 *   3. 战斗结束后探索地图变成背景色（game-area-container 没显示 / 地图壳没恢复）
 *
 * 契约（closeBattleModal 的顺序）：
 *   tooltip → 隐藏 modal → 显示地图 → 停战斗音乐 → 清战斗临时状态 → 销毁战斗壳 → 清容器 → inBattle=false → 恢复地图
 *
 * 事件契约（AudioManager / UIManager / CollectionSystem 都靠这些事件）：
 *   battle:skill  { skillType, skillId, skillName, energyCost(减耗后), soundUrl, skillTreeType, skillElement, timestamp }——
 *                只在灵力够、_beginCombatTurn 之后发；不发的情况：不在战斗 / 没装备 / 未学习 / 灵力不足
 *   battle:victory{ enemy(对象), isBoss, isElite, expGained = floor(level×20×expMultiplier), timestamp }
 *   battle:defeat { enemy(名字), expLoss = floor(exp×0.2), timestamp }
 *
 * 只在边界打桩：audioSystem / restoreMapScene / DOM（记录式，挂在 sandbox 上——源码在 sandbox 里跑，不走宿主 globalThis）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { eventManager } from '../../src/core/EventManager.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';

/** 记录式 DOM：只有 classList.add / remove / firstChild / removeChild，记录每次操作 */
function fakeDom(sandbox, ids) {
    const els = Object.fromEntries(ids.map(id => {
        const el = { id, hidden: false, ops: [], children: [], firstChild: null,
            classList: { add: (...c) => { el.ops.push(['add', ...c]); if (c.includes('hidden')) el.hidden = true; }, remove: (...c) => { el.ops.push(['remove', ...c]); if (c.includes('hidden')) el.hidden = false; } },
            removeChild(c) { el.ops.push(['removeChild', c]); el.children = el.children.filter(x => x !== c); el.firstChild = el.children[0] || null; return c; } };
        return [id, el];
    }));
    sandbox.document = { getElementById: vi.fn((id) => els[id] || null) };
    return els;
}

/** 真实 game 原型 + 最小状态；边界打桩 */
function mkGame(Game, { inBattle = true } = {}) {
    const g = createGameInstance(Game);
    g.transientState = { battle: { inBattle, isPlayerTurn: true, turnCount: 3 }, enemy: { name: 'BOSS', hp: 0, maxHp: 100 }, enemies: [{ hp: 0 }], pets: [] };
    g.persistentState = { player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100 } };
    g.audioSystem = { stopBattleMusic: vi.fn() };
    g.restoreMapScene = vi.fn();
    g.hideBattleTooltip = vi.fn();
    g.clearBattleStates = vi.fn(() => { g.transientState.pets = []; g.transientState.enemies = []; });
    g._disposeSceneShells = vi.fn(() => { g.battleScene = null; });
    g.battleScene = { engine: { dispose: vi.fn() }, _b2d: true };
    return g;
}

describe('closeBattleModal（真实 combatlogic.js）—— 三个 bug 的修复都在这里', () => {
    let env, g, sandbox;
    beforeEach(() => { env = loadRealGame({ files: ['combatlogic.js'] }); g = mkGame(env.Game); sandbox = env.sandbox; });

    it('bug 3：隐藏 battle-modal、显示 game-area-container、清空 battle-scene-container', () => {
        const els = fakeDom(sandbox, ['battle-modal', 'game-area-container', 'battle-scene-container', 'exit-dungeon-btn']);
        const canvas = { tag: 'canvas' };
        els['battle-scene-container'].children = [canvas]; els['battle-scene-container'].firstChild = canvas;
        g.closeBattleModal();
        expect(els['battle-modal'].hidden).toBe(true);
        expect(els['game-area-container'].hidden).toBe(false);
        expect(els['game-area-container'].ops).toContainEqual(['remove', 'hidden']);
        expect(els['battle-scene-container'].children).toEqual([]);
        expect(g.restoreMapScene).toHaveBeenCalledTimes(1);
    });

    it('bug 1：停战斗音乐（audioSystem.stopBattleMusic）', () => {
        fakeDom(sandbox, []);
        g.closeBattleModal();
        expect(g.audioSystem.stopBattleMusic).toHaveBeenCalledTimes(1);
    });

    it('bug 2：inBattle 复位为 false，且 clearBattleStates 在销毁战斗壳之前调用', () => {
        fakeDom(sandbox, []);
        const order = [];
        g.clearBattleStates = vi.fn(() => order.push('clear'));
        g._disposeSceneShells = vi.fn(() => { order.push('dispose'); g.battleScene = null; });
        g.closeBattleModal();
        expect(g.transientState.battle.inBattle).toBe(false);
        expect(order).toEqual(['clear', 'dispose']);
        expect(g.battleScene).toBeNull();
    });

    it('没有 _disposeSceneShells 时降级直接 dispose 引擎（dispose 抛错也不中断收尾）', () => {
        fakeDom(sandbox, []);
        delete g._disposeSceneShells;
        g.battleScene = { engine: { dispose: vi.fn(() => { throw new Error('boom'); }) }, _b2d: true };
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        expect(() => g.closeBattleModal()).not.toThrow();
        expect(g.battleScene).toBeNull();
        expect(g.transientState.battle.inBattle).toBe(false);
        expect(g.restoreMapScene).toHaveBeenCalledTimes(1);
        log.mockRestore();
    });

    it('DOM 元素缺失 / transientState.battle 缺失时安全', () => {
        fakeDom(sandbox, []);
        g.transientState.battle = undefined;
        g.battleScene = null;
        expect(() => g.closeBattleModal()).not.toThrow();
    });

    it('顺序契约：停音乐 → 清临时状态 → 销毁壳 → inBattle=false → 恢复地图', () => {
        fakeDom(sandbox, ['battle-modal']);
        const order = [];
        g.audioSystem.stopBattleMusic = vi.fn(() => order.push('music'));
        g.clearBattleStates = vi.fn(() => order.push('clear'));
        g._disposeSceneShells = vi.fn(() => { order.push('dispose'); g.battleScene = null; });
        g.restoreMapScene = vi.fn(() => order.push('restore'));
        g.closeBattleModal();
        expect(order).toEqual(['music', 'clear', 'dispose', 'restore']);
        expect(g.transientState.battle.inBattle).toBe(false);
    });
});

// ==================== useSkill → battle:skill（真实 _useSkillImpl；替代原 tests/combat/useSkill.test.js）====================
describe('useSkill → battle:skill 事件（真实源码）', () => {
    let env, g;
    beforeEach(() => { eventManager.clear(); env = loadRealGame({ files: ['combatlogic.js'] }); env.sandbox.eventManager = eventManager; g = mkSkillGame(env); });
    afterEach(() => eventManager.clear());

    /** 真实 game 原型 + 单敌人战斗状态；防御技能走引擎分支（buildCombatContext 返回 null → 发完事件后快速失败，正好只测事件） */
    function mkSkillGame(env) {
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { hp: 100, name: '怪' } };
        g.persistentState = { player: { energy: 50, maxEnergy: 100, hp: 50, maxHp: 100, skills: { equipped: { attack: 'power_strike', defense: 'iron_body' }, levels: { power_strike: 2, iron_body: 1 } } } };
        g.logs = []; g.addBattleLog = (s) => g.logs.push(s);
        g.metadata = { realmSkills: [
            { id: 'power_strike', type: 'attack', baseDisplayName: '蓄力击', levels: [{ name: '蓄力击 Lv1', energyCost: 10 }, { name: '蓄力击 Lv2', energyCost: 20, damageMultiplier: 1.5, soundUrl: 'sfx/power.mp3' }] },
            { id: 'iron_body', type: 'defense', levels: [{ name: '铁躯', energyCost: 10, defenseBonus: 0.3 }] },
        ] };
        g.getSkillCostReduce = () => 0;
        g.getSkillElementType = () => 'metal';
        g._beginCombatTurn = vi.fn();
        g.buildCombatContext = vi.fn(() => null);           // 伤害类技能：上下文构建失败 → 发完事件 return
        g.battleScene = { player: { position: { clone() { return { x: 0, y: 0 }; } } } };
        g.playDefenseAnimation = (cb) => cb();
        g.showDamage = vi.fn(); g.showEnergyChange = vi.fn();
        g.createHealEffect = vi.fn(); g.createDodgeEffect = vi.fn(); g.createDefenseEffect = vi.fn();
        g.combatEngine = { calculateDefenseSkill: vi.fn(), calculateHealSkill: vi.fn(), calculateDodgeSkill: vi.fn(), rand: () => 0.5 };
        return g;
    }

    it('攻击技能：发 battle:skill，data = { skillType, skillId, skillName(baseDisplayName), energyCost, soundUrl, skillTreeType, skillElement, timestamp }', () => {
        const cb = vi.fn(); eventManager.on('battle:skill', cb);
        g.useSkill('attack');
        expect(cb).toHaveBeenCalledTimes(1);
        const ev = cb.mock.calls[0][0];
        expect(ev.name).toBe('battle:skill');
        expect(ev.data).toMatchObject({ skillType: 'attack', skillId: 'power_strike', skillName: '蓄力击', energyCost: 20, soundUrl: 'sfx/power.mp3', skillTreeType: 'attack', skillElement: 'metal' });   // 夹具没有 baseImageId → fx=null → 走旧链路 getSkillElementType（桩 'metal'）
        expect(ev.data.timestamp).toBeGreaterThan(0);
    });

    it('防御技能同样发事件（skillTreeType = defense，soundUrl 缺省为 null）；_beginCombatTurn 在事件之前调用', () => {
        const order = [];
        g._beginCombatTurn = vi.fn(() => order.push('turn'));
        eventManager.on('battle:skill', () => order.push('event'));
        g.useSkill('defense');
        expect(order).toEqual(['turn', 'event']);
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.persistentState.player.energy = 50;
        g.useSkill('defense');
        expect(payload).toMatchObject({ skillType: 'defense', skillId: 'iron_body', skillName: '铁躯', energyCost: 10, soundUrl: null, skillTreeType: 'defense' });
    });

    it('S1：payload 带 imageId（skillTree.baseImageId）+ soundId + motion（从 SkillFx 表按 imageId 查）', () => {
        const { SkillFx } = env.sandbox;                 // loadRealGame 已加载 src/combat/SkillFx.js（与 index.html 一致）
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.metadata.realmSkills[0].baseImageId = 13;          // 蓄力击 → 用紫焰掌的 id 查表
        g.useSkill('attack');
        expect(payload.imageId).toBe(13);
        expect(payload.soundId).toBe(SkillFx.getSkillFx(13).soundId);
        expect(payload.motion).toBe(SkillFx.getSkillFx(13).motion);
    });

    it('S1：skillTree 没有 baseImageId（测试桩 / 旧配置）→ imageId null，soundId / motion 退回普攻项（getSkillFx 契约）', () => {
        const { SkillFx } = env.sandbox;
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.useSkill('attack');
        expect(payload.imageId).toBeNull();
        expect(payload.soundId).toBe(SkillFx.SKILL_FX[0].soundId);
        expect(payload.motion).toBe('melee');
    });

    it('S1：沙箱与 index.html 一致默认加载 SkillFx（loadRealGame），payload 的 soundId / motion 一定有值（getSkillFx 永不 undefined 契约）', () => {
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.useSkill('attack');
        expect(payload.soundId).toBeTypeOf('string');
        expect(payload.motion).toBe('melee');
        expect(payload.soundId).toBe('attack-sound');
    });

    // ========== S2 技能名语音（battle-presentation.md §四）：payload 的 voice 字段 ==========

    it('S2→S6a→全念（2026-12-23）：payload 带 voice（SKILL_FX.voice，24 个技能全 true，普攻除外）+ voiceLine（SKILL_FX.voiceLine ?? baseDisplayName）+ voiceKey（SKILL_FX.voiceKey，表现层按性别拼路径）+ manual；不带 voiceUrl（逻辑层不知道性别）', () => {
        const { SkillFx } = env.sandbox;
        g.metadata.realmSkills[0].baseImageId = 1;          // 重击：2026-12-23 起也念名
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.useSkill('attack');
        expect(payload.voice).toBe(true);                     // 24 个技能 voice=true（全念）
        expect(payload.voiceLine).toBe('重击！');              // 表里 24 句台词版（TTS 韵律标点）
        expect(payload.voiceKey).toBe('skill-1');             // 预录键（每技能一条 clip）
        expect(payload.voiceUrl).toBeUndefined();              // S5 的绝对路径字段已删
        expect(payload.soundId).toBe('skill-sfx-1');          // S5：每技能专属音效
        expect(payload.manual).toBe(true);                    // battle2d-ui 的技能按钮是手动入口
        expect(SkillFx.getSkillFx(1).voice).toBe(true);
        // 大招：13 紫焰掌 voice=true + voiceKey=skill-13（语义不变）
        g.metadata.realmSkills[0].baseImageId = 13;
        g.useSkill('attack');
        expect(payload.voice).toBe(true);
        expect(payload.voiceLine).toBe('紫焰掌！');
        expect(payload.voiceKey).toBe('skill-13');
    });

    it('S2：manual 缺省 true——useSkill(type) 直接调（UI 按钮 / 测试）算手动；opts.manual=false 是程序调用（不朗读）', () => {
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.useSkill('attack');
        expect(payload.manual).toBe(true);
        g.useSkill('attack', { manual: false });
        expect(payload.manual).toBe(false);
    });

    it('S2：SKILL_FX 有 voiceLine / voiceKey 时 payload 带它（台词版 / 预录键），不读 baseDisplayName；临时覆盖后还原（不 delete）', () => {
        const { SkillFx } = env.sandbox;
        g.metadata.realmSkills[0].baseImageId = 1;
        const oldLine = SkillFx.SKILL_FX[1].voiceLine, oldKey = SkillFx.SKILL_FX[1].voiceKey;
        SkillFx.SKILL_FX[1].voiceLine = '重击——破！';
        SkillFx.SKILL_FX[1].voiceKey = 'heavy_strike';
        try {
            let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
            g.useSkill('attack');
            expect(payload.voiceLine).toBe('重击——破！');
            expect(payload.voiceKey).toBe('heavy_strike');
        } finally {
            // 还原表里的真实值（S6a 起 [1] 自带 voiceLine / voiceKey；delete 会把配置弄丢）
            SkillFx.SKILL_FX[1].voiceLine = oldLine;
            SkillFx.SKILL_FX[1].voiceKey = oldKey;
        }
    });

    it('S2：普攻（imageId 缺省 → SKILL_FX[0]）voice=false 且 voiceKey=null——AudioManager 据此不念名（喝声层仍播 attack）', () => {
        const { SkillFx } = env.sandbox;
        g.metadata.realmSkills[0].baseImageId = undefined;
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.useSkill('attack');
        expect(payload.voice).toBe(false);
        expect(SkillFx.SKILL_FX[0].voice).toBe(false);
    });

    it('energyCost 是减耗后的值：减耗 50% → 20 变 10', () => {
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.getSkillCostReduce = () => 0.5;
        g.useSkill('attack');
        expect(payload.energyCost).toBe(10);
    });

    it('不发事件的情况：不在战斗 / 槽位没装备 / 技能未学习 / 灵力不足（且不进入回合）', () => {
        const cb = vi.fn(); eventManager.on('battle:skill', cb);
        g.transientState.battle.inBattle = false; g.useSkill('attack');           // 不在战斗
        g.transientState.battle.inBattle = true; g.useSkill('recovery');          // recovery 槽没装备
        g.persistentState.player.skills.levels.power_strike = 0; g.useSkill('attack'); // 未学习
        g.persistentState.player.skills.levels.power_strike = 2; g.persistentState.player.energy = 5; g.useSkill('attack'); // 灵力不足
        expect(cb).not.toHaveBeenCalled();
        expect(g._beginCombatTurn).not.toHaveBeenCalled();
        expect(g.logs).toContain('灵力不足！需要20灵力');
    });

    it('技能冷却（2026-12-23 平衡 §8.2③）：配了 cooldown 的技能释放后进冷却，冷却中不发事件、不进回合、不扣蓝；递减由 _beginCombatTurn 负责', () => {
        g.metadata.realmSkills[0].levels[1].cooldown = 2;    // 蓄力击 Lv2 配冷却（真实 metadata 的 powerStrike 全档都配了 2）
        const cb = vi.fn(); eventManager.on('battle:skill', cb);
        g.persistentState.player.energy = 50;
        g.useSkill('attack');                                 // 第 1 次：正常释放，进冷却
        expect(cb).toHaveBeenCalledTimes(1);
        expect(g.transientState.battle.skillCooldowns.power_strike).toBe(2);
        // 扣蓝发生在引擎回调（buildCombatContext 为 null 的桩下不触发），这里只断言冷却登记
        g.logs = [];
        const notify = vi.fn(); g.showNotification = notify;
        g.useSkill('attack');                                 // 冷却中：不发事件、不进回合、不扣蓝
        expect(cb).toHaveBeenCalledTimes(1);
        expect(g._beginCombatTurn).toHaveBeenCalledTimes(1);
        expect(g.logs).toContain('蓄力击调整气息中（还需 2 回合）！');
        // 2026-12-28 用户定案：按钮灰显 + 回合角标已是冷却指示，点击不再弹 toast（灰的就行）
        expect(notify).not.toHaveBeenCalled();
        // 每过一回合递减 1（真实 _beginCombatTurn；上面桩没跑递减，这里手动走真实逻辑）
        const realTurn = env.Game.prototype._beginCombatTurn;
        realTurn.call(g);                                     // 回合 +1 → 2→1
        g.useSkill('attack');
        expect(cb).toHaveBeenCalledTimes(1);
        expect(g.logs).toContain('蓄力击调整气息中（还需 1 回合）！');
        realTurn.call(g);                                     // 回合 +2 → 1→0，冷却结束
        g.useSkill('attack');
        expect(cb).toHaveBeenCalledTimes(2);
    });

    it('没配 cooldown 的技能不受冷却影响（数据驱动：夹具 iron_body 没配 → 不登记）', () => {
        g.useSkill('defense');
        expect(g.transientState.battle.skillCooldowns?.iron_body).toBeUndefined();
    });

    it('防御/恢复/特殊也走冷却（2026-12-28 用户定案）：配了 cooldown 的防御技释放后同样登记，冷却中被拦、不扣蓝不进回合', () => {
        g.metadata.realmSkills[1].levels[0].cooldown = 2;    // 铁躯（夹具的 defense 槽技能）配冷却——真实 metadata 里全部 89 级都配了
        g.persistentState.player.energy = 50;
        g.useSkill('defense');                               // 第 1 次：正常开盾，进冷却
        expect(g.transientState.battle.skillCooldowns.iron_body).toBe(2);
        expect(g._beginCombatTurn).toHaveBeenCalledTimes(1);
        g.logs = [];
        const notify = vi.fn(); g.showNotification = notify;
        g.useSkill('defense');                               // 冷却中：被拦
        expect(g.transientState.battle.skillCooldowns.iron_body).toBe(2);   // 没重置
        expect(g._beginCombatTurn).toHaveBeenCalledTimes(1); // 没进新回合
        expect(g.logs).toContain('铁躯调整气息中（还需 2 回合）！');
        expect(notify).not.toHaveBeenCalled();               // 灰显已是提示，不弹 toast
    });

    it('辅助技能不推冷却钟（2026-12-28 玩家 report「使用一次辅助技能就会自己减少一回合冷却」）：辅助技照常登记/进回合，但不递减其它技能的冷却；递减只随攻击回合走', () => {
        // 关键：夹具默认把 _beginCombatTurn 桩掉了——「辅助技进回合时顺带递减」发生在真实实现里，
        // 这里换上真实实现（真实递减 + 真实 tickSkillCooldown 分支），红验才有意义
        g._beginCombatTurn = env.Game.prototype._beginCombatTurn;
        g._combatTurnActive = false;
        // 攻击技放一发 → 登记 { power_strike: 2 }
        g.metadata.realmSkills[0].levels[1].cooldown = 2;
        g.useSkill('attack');
        expect(g.transientState.battle.skillCooldowns.power_strike).toBe(2);
        // 防御技放一发 → 自己照常登记、照常进回合（真实实现跑了一遍），但攻击技的冷却纹丝不动
        // （旧行为：辅助进回合无差别递减 → power_strike 被减到 1，辅助连放两下冷却全跳掉）
        g.metadata.realmSkills[1].levels[0].cooldown = 2;
        g.persistentState.player.energy = 50;
        g.useSkill('defense');
        expect(g.transientState.battle.skillCooldowns.iron_body).toBe(2);
        expect(g.transientState.battle.skillCooldowns.power_strike).toBe(2);   // ★ 关键断言（旧行为 = 1）
        // 真实实现的 tick 选项语义：辅助回合（false）谁都不减
        g._beginCombatTurn.call(g, { tickSkillCooldown: false });
        expect(g.transientState.battle.skillCooldowns.power_strike).toBe(2);
        expect(g.transientState.battle.skillCooldowns.iron_body).toBe(2);
        // 攻击回合（缺省 true）才递减
        g._beginCombatTurn.call(g);
        expect(g.transientState.battle.skillCooldowns.power_strike).toBe(1);
        expect(g.transientState.battle.skillCooldowns.iron_body).toBe(1);
        g._beginCombatTurn.call(g);                          // ps 1→0（删除）、ib 1→0（删除）
        expect(g.transientState.battle.skillCooldowns.power_strike).toBeUndefined();
        // 冷却结束：攻击技能再放正常释放
        g.persistentState.player.energy = 50;
        g.useSkill('attack');
        expect(g.logs[g.logs.length - 1] || '').not.toContain('调整气息中');
    });

    it('冷却递减到 0 时从表里删除（不残留 0 值条目，UI 角标据此消失）', () => {
        g.metadata.realmSkills[0].levels[1].cooldown = 2;
        g.useSkill('attack');                                // 登记 { power_strike: 2 }
        const realTurn = env.Game.prototype._beginCombatTurn;
        realTurn.call(g);                                    // 2→1
        realTurn.call(g);                                    // 1→0 → delete
        expect(g.transientState.battle.skillCooldowns).toEqual({});
    });

    it('eventManager 不存在时不抛（typeof 守卫），技能照常结算', () => {
        delete env.sandbox.eventManager;
        expect(() => g.useSkill('attack')).not.toThrow();
        expect(g._beginCombatTurn).toHaveBeenCalledTimes(1);
    });

    // ==================== §10.1⑤ 战斗内用药：每场限 3 瓶、每回合 1 瓶（资源墙 2026-12-23）====================
    describe('§10.1⑤ 战斗内药剂（usePotionInBattle）', () => {
        const mkPotionGame = () => {
            g.transientState.battle.inBattle = true;
            // 用稳定引用（对象身份），不用 inventory[i] 索引——消耗后索引漂移
            g.HEAL = { id: 'health_potion', name: '生命药水', type: 'consumable', effect: 'heal', value: 0.5, description: '恢复50%最大生命值' };
            g.ENERGY = { id: 'energy_potion', name: '灵力药水', type: 'consumable', effect: 'energy', value: 1, description: '恢复满灵力' };
            g.ATTACK = { id: 'attack_potion', name: '攻击药水', type: 'consumable', effect: 'attack', value: 0.2 };
            g.persistentState.player.inventory = [g.HEAL, g.ENERGY, g.ATTACK];
            g.persistentState.player.hp = 20; g.persistentState.player.maxHp = 100;
            g.persistentState.player.energy = 10; g.persistentState.player.maxEnergy = 100;
            g.persistentState.player.attack = 100;   // buff 药（2026-12-29 回合制改造）按基础值算增益，桩要有基础攻击
            g.getActualStats = () => ({ maxHp: 100, maxEnergy: 100 });
            g.useConsumable = vi.fn();
            g._showBattlePotionMenu = vi.fn();
            return g;
        };

        it('回血药每场限 3 瓶：第 4 瓶被拦、不消耗背包、不变计数', () => {
            mkPotionGame();
            // 补 3 瓶额外同款：共 4 瓶生命药水（稳定引用，消耗 splice 后索引会漂移）
            const HP2 = { id: 'hp2', name: '生命药水', type: 'consumable', effect: 'heal', value: 0.5 };
            const HP3 = { id: 'hp3', name: '生命药水', type: 'consumable', effect: 'heal', value: 0.5 };
            const HP4 = { id: 'hp4', name: '生命药水', type: 'consumable', effect: 'heal', value: 0.5 };
            g.persistentState.player.inventory.push(HP2, HP3, HP4);
            // 3 瓶要分 3 个回合喝（每回合限 1 瓶）——真实 _beginCombatTurn 复位 ThisTurn 标
            const realTurn = env.Game.prototype._beginCombatTurn;
            g._consumePotionInBattle(g.HEAL);
            realTurn.call(g);
            g._consumePotionInBattle(HP2);
            realTurn.call(g);
            g._consumePotionInBattle(HP3);
            expect(g.useConsumable).toHaveBeenCalledTimes(3);
            expect(g.transientState.battle.potionsUsed.heal).toBe(3);
            const logsBefore = g.logs.length;
            g._consumePotionInBattle(HP4);                                     // 第 4 瓶（新回合也行）：场限拦截
            expect(g.useConsumable).toHaveBeenCalledTimes(3);                  // 效果链没走
            expect(g.persistentState.player.inventory).toHaveLength(3);        // 背包：ENERGY + ATTACK + HP4（3 瓶回血已耗）
            expect(g.logs.length).toBe(logsBefore + 1);
            expect(g.logs.at(-1)).toContain('已用完');
        });

        it('每回合限 1 瓶：同回合第二瓶回血药被拦；_beginCombatTurn 复位后可用', () => {
            mkPotionGame();
            g._consumePotionInBattle(g.HEAL);
            expect(g.transientState.battle.potionsUsed.heal).toBe(1);
            expect(g.transientState.battle.potionsUsed.healThisTurn).toBe(true);
            const consumed = g.useConsumable.mock.calls.length;
            g.persistentState.player.inventory.push({ id: 'hp2', name: '生命药水', type: 'consumable', effect: 'heal', value: 0.5 });
            const second = g.persistentState.player.inventory.at(-1);
            g._consumePotionInBattle(second);                                  // 同回合另一瓶
            expect(g.useConsumable.mock.calls.length).toBe(consumed);          // 被拦
            expect(g.logs.at(-1)).toContain('本回合');
            const realTurn = env.Game.prototype._beginCombatTurn;
            realTurn.call(g);                                                  // 新回合 → ThisTurn 标记复位
            expect(g.transientState.battle.potionsUsed.healThisTurn).toBeUndefined();
            g._consumePotionInBattle(second);
            expect(g.useConsumable.mock.calls.length).toBe(consumed + 1);      // 新回合可用
        });

        it('回蓝药独立计数（各 3 瓶互不挤占）；buff 药（attack）不受场限；战斗外走 usePotion 原路径', () => {
            mkPotionGame();
            g._consumePotionInBattle(g.ENERGY);
            expect(g.transientState.battle.potionsUsed.energy).toBe(1);
            expect(g.transientState.battle.potionsUsed.heal).toBe(0);          // 独立
            // buff 药（attack）2026-12-29 回合制改造：走「先校验后扣药」专用链（_canApplyPotionBuff →
            // _applyPotionBuff），不再经 useConsumable / 不占 heal/energy 场限计数；
            // 增益槽空 + 战斗内 → 校验通过、消耗背包、槽位挂上
            const invBefore = g.persistentState.player.inventory.length;
            g.persistentState.player.buffPotion = undefined;
            g._consumePotionInBattle(g.ATTACK);
            expect(g.persistentState.player.buffPotion.effect).toBe('attack');  // 槽位挂上
            expect(g.persistentState.player.buffPotion.turns).toBe(5);          // 5 回合
            expect(g.persistentState.player.inventory).toHaveLength(invBefore - 1); // 背包消耗
            expect(g.persistentState.player.attack).toBe(120);                  // 立即生效（基础100×1.2）
            // 战斗外兜底：走 usePotion() 原路径（背包面板）
            g.transientState.battle.inBattle = false;
            g.usePotion = vi.fn();
            g.usePotionInBattle();
            expect(g.usePotion).toHaveBeenCalledTimes(1);
        });

        it('战斗结束清计数：clearBattleStates 后 potionsUsed 归零（新战斗重新数 3 瓶）', () => {
            mkPotionGame();
            g._consumePotionInBattle(g.HEAL);
            expect(g.transientState.battle.potionsUsed.heal).toBe(1);
            const real = env.Game.prototype.clearBattleStates;
            real.call(g);                                                     // 真实源码
            expect(g.transientState.battle.potionsUsed).toBeNull();
        });
    });

    it('🐛 非伤害技能（真实 CombatEngine）：防御 + 治疗 两个效果都写回 player，灵力只扣一次，两行日志、治疗飘字', async () => {
        const { CombatEngine: Real } = await import('../../src/combat/CombatEngine.js');
        g.persistentState.player.skills.equipped = { recovery: 'chun_feng' };
        g.persistentState.player.skills.levels = { chun_feng: 4 };
        g.persistentState.player.hp = 40; g.persistentState.player.maxHp = 100; g.persistentState.player.energy = 50;
        g.metadata.realmSkills = [{ id: 'chun_feng', type: 'recovery', baseDisplayName: '春风化雨', levels: [{}, {}, {}, { name: '春风化雨 Lv4', energyCost: 15, defenseBonus: 0.3, healPercentage: 0.2 }] }];
        g.combatEngine = Real;
        g.combatContextBuilder = {};
        g.buildCombatContext = vi.fn(() => ({ player: { ...g.persistentState.player }, enemy: g.transientState.enemy }));
        g.createDefenseEffect = vi.fn();
        g.useSkill('recovery');
        // 旧代码：if(defenseBonus) 命中后就不再看 healPercentage → hp 仍 40、只有 1 行日志
        expect(g.persistentState.player.defenseActive).toBe(true);
        expect(g.persistentState.player.hp).toBe(60);
        expect(g.persistentState.player.energy).toBe(35);
        expect(g.logs.filter(l => /防御|伤害减少/.test(l))).toHaveLength(1);
        expect(g.logs.filter(l => /恢复.*生命/.test(l))).toHaveLength(1);
        expect(g.showDamage).toHaveBeenCalledWith(g.battleScene.player, 20, 'green');
        expect(g.createHealEffect).toHaveBeenCalledTimes(1);
    });

    it('🐛 防御 + 闪避：闪避写回 dodgeActive / dodgeBonus（旧代码被 defenseBonus 吞掉）', async () => {
        const { CombatEngine: Real } = await import('../../src/combat/CombatEngine.js');
        g.persistentState.player.skills.equipped = { special: 'zhui_feng' };
        g.persistentState.player.skills.levels = { zhui_feng: 2 };
        g.metadata.realmSkills = [{ id: 'zhui_feng', type: 'special', levels: [{}, { name: '追风步 Lv2', energyCost: 12, defenseBonus: 0.2, dodgeBonus: 0.25 }] }];
        g.combatEngine = Real;
        g.combatContextBuilder = {};
        g.buildCombatContext = vi.fn(() => ({ player: { ...g.persistentState.player }, enemy: g.transientState.enemy }));
        g.useSkill('special');
        expect(g.persistentState.player.defenseActive).toBe(true);
        expect(g.persistentState.player.dodgeActive).toBe(true);
        expect(g.persistentState.player.dodgeBonus).toBe(0.25);
        expect(g.createDodgeEffect).toHaveBeenCalledTimes(1);
    });

    it('三种效果都没有（只有 damageBuff + energyRecover 的万象归一，真实 CombatEngine）：日志「未知技能效果」，但不 return——energyRecover 等通用效果照常结算，不报「引擎未就绪」', async () => {
        const { CombatEngine: Real } = await import('../../src/combat/CombatEngine.js');
        g.persistentState.player.skills.equipped = { special: 'wan_xiang' };
        g.persistentState.player.skills.levels = { wan_xiang: 1 };
        g.metadata.realmSkills = [{ id: 'wan_xiang', type: 'special', levels: [{ name: '万象归一', energyCost: 10, damageBuff: 0.2, energyRecover: 20 }] }];
        g.combatEngine = Real;
        g.combatContextBuilder = {};
        g.buildCombatContext = vi.fn(() => ({ player: { ...g.persistentState.player }, enemy: g.transientState.enemy }));
        expect(() => g.useSkill('special')).not.toThrow();
        expect(g.logs.some(l => /未知技能效果/.test(l))).toBe(true);
        expect(g.logs.some(l => /引擎未就绪/.test(l))).toBe(false);
        expect(g.logs.some(l => /恢复了20点灵力/.test(l))).toBe(true);   // 通用效果没被 return 跳掉
        expect(g.persistentState.player.energy).toBe(60);                 // 50 − 10（结算时扣）+ 20（energyRecover）
    });
});

// ==================== S3 运动模式路由：combatlogic 按 SKILL_FX.motion 调对应动画 ====================
// battle-presentation.md §二.4：useSkill 伤害路径 playSkillAttackAnimation → playSkillAnimationByMotion(fx.motion, fx, …)，
// 非伤害路径结算后调 playCastAnimation(fx.motion, fx, color)。回调契约（hit 结算 / end 反击）不变。
describe('S3 · useSkill 按 motion 分发动画（真实 SkillFx 表）', () => {
    /** 伤害技能：imageId 可配（走 SKILL_FX[imageId].motion）；动画桩记录调用名 + 回调 */
    function mkMotionGame(env, imageId, { lucky = false } = {}) {
        const g = createGameInstance(env.Game);
        const enemy = { id: 'wolf', name: '狼', hp: 100, maxHp: 100 };
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy, pets: [] };
        g.persistentState = { player: { energy: 50, maxEnergy: 100, hp: 50, maxHp: 100, skills: { equipped: { attack: 'my_skill' }, levels: { my_skill: 1 } }, buffs: [] } };
        g.metadata = { realmSkills: [{ id: 'my_skill', type: 'attack', baseDisplayName: '我的技能', baseImageId: imageId, levels: [{ name: 'L1', energyCost: 10, damageMultiplier: 1.5 }] }] };
        g.getSkillCostReduce = () => 0;
        g.getSkillElementType = () => 'metal';
        g._beginCombatTurn = vi.fn();
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine = {
            calculateSkillDamage: vi.fn(() => ({
                success: true,
                data: { hit: true, damage: 30, isCrit: false, isLuckyStrike: lucky, critResult: {} },
                updatedEnemy: { hp: 70 }, updatedPlayer: { energy: 40 }, logs: [], events: [],
            })),
        };
        g.battleScene = { player: { position: { clone() { return { x: 0, y: 0 }; } } }, enemy: { position: { clone() { return { x: 1, y: 0 }; } } } };
        for (const k of ['createSkillChargeEffect', 'lightFlash', 'createSkillBurstEffect', 'playEnemyHitAnimation', 'showDamage', 'showDodge',
            'showEnergyChange', 'cameraShake', 'createCriticalHitEffect', 'createKillEffect', 'createDodgeEffect', 'triggerEnemyCounterattack', 'updateHealthBars']) g[k] = vi.fn();
        g.calls = [];
        g.playSkillAnimationByMotion = vi.fn((motion, fx, isLucky, color, hit, end) => { g.calls.push({ motion, fx, isLucky, color }); g._hitCb = hit; g._endCb = end; });
        g.playSkillAttackAnimation = vi.fn(() => { throw new Error('S3 后伤害路径不应再直接调 playSkillAttackAnimation'); });
        g.playCastAnimation = vi.fn(() => true);
        return { g, enemy };
    }

    it.each([[1, 'projectile'], [13, 'rush-multi'], [17, 'rush-multi'], [21, 'sword-rain']])('伤害技能 imageId %i → playSkillAnimationByMotion(motion=%s, fx=SKILL_FX 项, isLucky, color, hit, end)', (imageId, motion) => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { SkillFx } = env.sandbox;
        const { g, enemy } = mkMotionGame(env, imageId);
        g.useSkill('attack');
        expect(g.playSkillAnimationByMotion).toHaveBeenCalledTimes(1);
        const [m, fx, isLucky, color, hit, end, iconId] = g.playSkillAnimationByMotion.mock.calls[0];
        expect(m).toBe(motion);
        expect(fx).toBe(SkillFx.getSkillFx(imageId));            // 同一张表的对象（不拷贝，S4 填 fxKey 后表现层直接读到）
        expect(iconId).toBe(imageId);                               // 第 7 参：飞行物拿技能图标（fx 行里没有 imageId，不往表里写）
        expect(isLucky).toBe(false);
        expect(color).toEqual(SkillFx.elementColorOf(fx));         // P0 修：color = fx.element 的元素色（不再恒 fallback 蓝）
        expect(hit).toBeTypeOf('function');
        expect(end).toBeTypeOf('function');
        // 回调契约不变：hit 扣血、end 反击
        expect(enemy.hp).toBe(100);
        hit();
        expect(enemy.hp).toBe(70);
        end();
        expect(g.triggerEnemyCounterattack).toHaveBeenCalledTimes(1);
    });

    it('SkillFx 未加载 → fx=null、motion=null 交给表现层兜底（表现层回落旧冲刺）', () => {
        // class 声明是词法绑定：必须真的不加载脚本（without），事后删 window.SkillFx 拦不住
        const env = loadRealGame({ files: ['combatlogic.js'], without: ['src/combat/SkillFx.js'] });
        expect(env.sandbox.SkillFx).toBeUndefined();                                   // 没挂 window
        const { g } = mkMotionGame(env, 1);
        g.useSkill('attack');
        expect(g.playSkillAnimationByMotion.mock.calls[0][0]).toBeNull();
        expect(g.playSkillAnimationByMotion.mock.calls[0][1]).toBeNull();
    });

    // ---- P0 修（2026-12-23）：元素单一来源 = fx.element。之前 skill.effectColor 在数值表里不存在 →
    //      蓄力/闪光恒 fallback 蓝、skillElement 恒 'wind'（爆点恒绿）、color 恒蓝。 ----
    it('P0：真实表下元素链路 = fx.element（重击 fire，不再恒 wind）+ color = 元素色；v3.11：命中爆点退场', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        env.sandbox.eventManager = eventManager;                      // useSkill 发事件进共享 eventManager
        const { SkillFx } = env.sandbox;
        const { g, enemy } = mkMotionGame(env, 1);                    // 重击（imageId 1）= fire
        let payload = null; eventManager.on('battle:skill', (e) => { payload = e.data; });
        g.useSkill('attack');
        // 事件 payload（AudioManager 元素分支 / 横幅描边读它）：= fx.element，不再恒 'wind'
        expect(payload.skillElement).toBe(SkillFx.getSkillFx(1).element);
        g._hitCb();                                                                   // 命中回调里（动画桩不自动触发，手动打一帧）
        // v3.11 反转：命中爆点不再放（用户「所有的技能结束后都有最后线条和光圈，不太需要吧」——
        // 命中反馈已有两层专用反馈：motion 默认层贴图 + S8.1 命中包，爆点是叠上去的第三层装饰）
        expect(g.createSkillBurstEffect).not.toHaveBeenCalled();
        // color = 元素色（不再恒 fallback 蓝）：重击 fire = ELEMENT_RGB.fire
        const color = g.playSkillAnimationByMotion.mock.calls[0][3];
        expect(color).toEqual(SkillFx.ELEMENT_RGB.fire);
        // 蓄力特效收同一个元素色（之前恒 fallback 蓝）
        expect(g.createSkillChargeEffect).toHaveBeenCalledWith(expect.anything(), color, 400);
        // 释放闪光也用元素色
        expect(g.lightFlash).toHaveBeenCalledWith(2.5, 150, color);
        expect(enemy.hp).toBe(70);                                                    // 伤害结算照常
    });

    it('P0：SkillFx 未加载 → 旧链路不变（skillElement 走 getSkillElementType 桩、color 恒 fallback 蓝）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'], without: ['src/combat/SkillFx.js'] });
        const { g } = mkMotionGame(env, 1);
        g.useSkill('attack');
        expect(g.playSkillAnimationByMotion.mock.calls[0][3]).toEqual({ r: 0, g: 0.5, b: 1 });
    });

    it('skillTree 没有 baseImageId → getSkillFx(null) = 普攻项 melee', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { SkillFx } = env.sandbox;
        const { g } = mkMotionGame(env, 1);
        g.metadata.realmSkills[0].baseImageId = undefined;
        g.useSkill('attack');
        const [m, fx] = g.playSkillAnimationByMotion.mock.calls[0];
        expect(m).toBe('melee');
        expect(fx).toBe(SkillFx.SKILL_FX[0]);
    });

    it('暴击（isLuckyStrike）→ isLucky=true 透传', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g } = mkMotionGame(env, 1, { lucky: true });
        g.useSkill('attack');
        expect(g.playSkillAnimationByMotion.mock.calls[0][2]).toBe(true);
    });

    // ---- 非伤害技能：18 个今天零表现的技能，S3 后结算完播施法动画 ----
    function mkSupportGame(env, imageId, skillProps) {
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { id: 'wolf', name: '狼', hp: 100, maxHp: 100 }, pets: [] };
        g.persistentState = { player: { energy: 50, maxEnergy: 100, hp: 50, maxHp: 100, skills: { equipped: { [skillProps.slot || 'defense']: 'sp' }, levels: { sp: 1 } } } };
        const lvl = { name: 'L1', energyCost: 10, ...(skillProps.level || {}) };
        g.metadata = { realmSkills: [{ id: 'sp', type: skillProps.type || 'defense', baseDisplayName: '辅助', baseImageId: imageId, levels: [lvl] }] };
        g.getSkillCostReduce = () => 0;
        g.getSkillElementType = () => 'metal';
        g._beginCombatTurn = vi.fn();
        // 引擎分支成功（effects 为空 → 只扣灵力），让通用效果（energyRecover）也能结算到——测的是路由 + 顺序
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine = { calculateSupportSkill: vi.fn(() => ({ success: true, data: { effects: [] }, updatedPlayer: { energy: 40 }, logs: [], events: [] })) };
        g.combatContextBuilder = {};
        g.battleScene = { player: { position: { clone() { return { x: 0, y: 0 }; } } } };
        g.showDamage = vi.fn(); g.showEnergyChange = vi.fn(); g.createHealEffect = vi.fn(); g.createDodgeEffect = vi.fn(); g.createDefenseEffect = vi.fn();
        g.playDefenseAnimation = vi.fn((cb) => cb());
        g.playCastAnimation = vi.fn(() => true);
        g.playSkillAnimationByMotion = vi.fn();
        return g;
    }

    it.each([[2, 'cast-aura'], [3, 'cast-heal'], [4, 'cast-self'], [24, 'cast-self']])('非伤害技能 imageId %i（motion=%s）→ 结算后 playCastAnimation(motion, fx, color)，不走冲刺', (imageId, motion) => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { SkillFx } = env.sandbox;
        const g = mkSupportGame(env, imageId, { level: { energyRecover: 5 } });
        const order = [];
        g.combatEngine.calculateSupportSkill = vi.fn(() => { order.push('settle'); return { success: true, data: { effects: [] }, updatedPlayer: { energy: 40 }, logs: [], events: [] }; });
        g.playCastAnimation = vi.fn(() => { order.push('cast'); return true; });
        g.useSkill('defense');
        expect(g.playCastAnimation).toHaveBeenCalledTimes(1);
        const [m, fx] = g.playCastAnimation.mock.calls[0];
        expect(m).toBe(motion);
        expect(fx).toBe(SkillFx.getSkillFx(imageId));
        expect(g.playSkillAnimationByMotion).not.toHaveBeenCalled();
        expect(g.playDefenseAnimation).not.toHaveBeenCalled();   // 没有 defenseBonus 不走进防御姿态
        // 顺序：先结算（灵力已回）再播施法动画
        expect(order).toEqual(['settle', 'cast']);
        expect(g.persistentState.player.energy).toBe(45);
    });

    it('cast-aura + defenseBonus（铁布衫）：仍走 playDefenseAnimation(cb)（点下按钮同一帧进入防御），再叠施法动画', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = mkSupportGame(env, 2, { level: { defenseBonus: 0.3 } });
        const order = [];
        g.playDefenseAnimation = vi.fn((cb) => { order.push('defense'); cb(); });
        g.playCastAnimation = vi.fn(() => { order.push('cast'); return true; });
        g.useSkill('defense');
        expect(order).toEqual(['defense', 'cast']);
        expect(g.playCastAnimation.mock.calls[0][0]).toBe('cast-aura');
    });

    it('playCastAnimation 不存在（旧 battle2d.js / 沙箱）→ typeof 守卫，不抛，结算照常', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = mkSupportGame(env, 3, { level: { energyRecover: 5 } });
        delete g.playCastAnimation;
        // 实例上删了还不够：battle2d.js 在原型上挂了 playCastAnimation。模拟旧 battle2d.js = 原型上也没有
        const proto = env.Game.prototype, saved = proto.playCastAnimation;
        delete proto.playCastAnimation;
        try {
            expect(() => g.useSkill('defense')).not.toThrow();
        } finally { proto.playCastAnimation = saved; }
        expect(g.persistentState.player.energy).toBe(45);
    });
});

// ==================== 伤害技能命中回调：扣血 / 扣蓝与飘字同帧 ====================
// ==================== S4a · 命中特效的 opts 从逻辑层传到表现层（玩家：「宠物和敌人攻击没有特效」）====================
// 表现层（battle2d.js）在命中那一刻放 fx-slash / fx-burst + 受击动画，但它不知道暴击 / BOSS / 闪避 / 多敌人的目标是谁——
// 这些只有逻辑层知道。三处调用点把 opts 传下去；表现层旧版（不认 opts）也不受影响（多一个参数被忽略）。
describe('S4a · 灵宠 / 敌人攻击动画收到命中特效 opts（真实 combatlogic.js）', () => {
    function mkEnemyTurnGame(env, { isHit = true, isCrit = false, isBoss = false } = {}) {
        const g = createGameInstance(env.Game);
        const enemy = { id: 'wolf', name: '狼', hp: 100, maxHp: 100, isBoss, energy: 0 };
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy, pets: [] };
        g.persistentState = { player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100, defenseActive: false, dodgeRate: 0, buffs: [] } };
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine = {
            calculateEnemyAttack: vi.fn(() => ({
                success: true,
                data: { isHit, damage: 20, isCrit, critResult: { multiplier: 1.5 }, tenacityReduction: 0 },
                updatedPlayer: { dodgeActive: false, dodgeBonus: 0 }, logs: [], events: [],
            })),
        };
        g.battleScene = { player: { position: { clone() { return { x: 0, y: 0 }; } } }, enemy: { position: { clone() { return { x: 1, y: 0 }; } } } };
        for (const k of ['showDamage', 'showDodge', 'addBattleLog', 'updateHealthBars', 'createCriticalHitEffect', 'emitBattleFxEvent', 'checkPlayerDefeat', 'processAllEnemyCounterAttacks']) g[k] = vi.fn();
        g.audioSystem = { playSound: vi.fn() };
        g.playEnemyAttackAnimation = vi.fn((hit, end, opts) => { g._opts = opts; g._hitCb = hit; g._endCb = end; });
        return { g, enemy };
    }
    function mkPetGame(env, { isCrit = false, multi = false } = {}) {
        const g = createGameInstance(env.Game);
        const enemies = multi
            ? [{ name: 'A', hp: 100, maxHp: 100 }, { name: 'B', hp: 100, maxHp: 100 }]
            : null;
        const enemy = { id: 'wolf', name: '狼', hp: 100, maxHp: 100 };
        const pet = { typeId: 'spirit_fox', name: '灵狐', hp: 30, maxHp: 30, attack: 10, energy: 10, color: { r: 0.9, g: 0.7, b: 0.2 } };
        g.transientState = { battle: { inBattle: true, battleMode: multi ? 'multi' : 'single' }, enemy, enemies, pets: [pet] };
        g.persistentState = { player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100, buffs: [] } };
        g.combatContextBuilder = { buildMultiEnemy: vi.fn(() => ({})), build: vi.fn(() => ({})) };
        g.combatEngine = {
            decidePetAction: vi.fn(() => ({ action: 'attack', targetIndex: 1 })),
            calculatePetAttack: vi.fn(() => ({
                success: true,
                data: { damage: 12, isCrit, petName: '灵狐' },
                updatedEnemies: [{ hp: 100 }, { hp: 88 }], updatedEnemy: { hp: 88 }, logs: ['灵狐攻击B'], events: [],
            })),
        };
        g.battleScene = { player: {}, enemy: { position: { clone() { return { x: 1, y: 0 }; } } }, battleEnemies: enemies ? [{}, {}] : null };
        for (const k of ['showDamage', 'addBattleLog', 'updateHealthBars', 'autoSelectNextTarget', 'enemyDefeated', 'processAllEnemiesDefeated', 'highlightTarget']) g[k] = vi.fn();
        g.petSystem = { updatePetHealthPanel: vi.fn() };
        g.audioSystem = { playSound: vi.fn() };
        g.playPetAttackAnimation = vi.fn((onHit, opts) => { g._petOpts = opts; g._petHit = onHit; });
        return { g, enemy, pet };
    }

    it('敌人回合：playEnemyAttackAnimation(hit, end, { crit, boss, hit })——暴击 / BOSS / 命中三项都来自 calculateEnemyAttack + transientState.enemy', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g } = mkEnemyTurnGame(env, { isCrit: true, isBoss: true });
        g.triggerEnemyCounterattack();
        expect(g.playEnemyAttackAnimation).toHaveBeenCalledTimes(1);
        expect(g._opts).toEqual({ crit: true, boss: true, hit: true });
        expect(typeof g._hitCb).toBe('function');
        expect(typeof g._endCb).toBe('function');
    });

    it('敌人回合：普通敌人不暴击 → { crit: false, boss: false, hit: true }（表现层「不传 opts = 普攻」的等价显式形式）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g } = mkEnemyTurnGame(env);
        g.triggerEnemyCounterattack();
        expect(g._opts).toEqual({ crit: false, boss: false, hit: true });
    });

    it('敌人回合：玩家闪避（isHit=false）→ opts.hit=false：表现层不放命中特效，闪避文字照常出', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g } = mkEnemyTurnGame(env, { isHit: false });
        g.triggerEnemyCounterattack();
        expect(g._opts.hit).toBe(false);
        g._hitCb();
        expect(g.showDodge).toHaveBeenCalledTimes(1);
        expect(g.persistentState.player.hp).toBe(100);
    });

    it('敌人回合：旧表现层只收 (hit, end) 也照常工作（多出的 opts 被忽略），回调里结算伤害', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g } = mkEnemyTurnGame(env);
        g.playEnemyAttackAnimation = vi.fn((hit) => hit());
        expect(() => g.triggerEnemyCounterattack()).not.toThrow();
        expect(g.persistentState.player.hp).toBe(80);
        expect(g.showDamage).toHaveBeenCalledTimes(1);
    });

    it('多敌人回合 executeSingleEnemyAttack(i)：opts 的 crit / boss / hit 来自该敌人自己的 result + enemies[i].isBoss，不是 transientState.enemy', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g } = mkEnemyTurnGame(env, { isCrit: true, isBoss: false });
        const enemies = [{ name: 'A', hp: 100, maxHp: 100, isBoss: false }, { name: 'B', hp: 100, maxHp: 100, isBoss: true }];
        g.transientState.enemies = enemies;
        g.transientState.enemy = enemies[0];                                   // transientState.enemy 是 A（非 BOSS）——opts 必须按 B 算
        g.persistentState.player.shieldValue = 0;
        g.combatContextBuilder = { buildMultiEnemy: vi.fn(() => ({ enemies })) };
        const meshB = { position: { clone() { return { x: 2, y: 0 }; } } };
        g.battleScene.battleEnemies = [{}, meshB];
        const saved = g.battleScene.enemy;
        g.playPlayerHitAnimation = vi.fn();
        g.executeSingleEnemyAttack(1);
        expect(g.playEnemyAttackAnimation).toHaveBeenCalledTimes(1);
        expect(g._opts).toEqual({ crit: true, boss: true, hit: true });
        expect(g.battleScene.enemy).toBe(meshB);                               // 动画期间 battleScene.enemy 临时指向攻击者（表现层取它的位置）
        g._endCb();
        expect(g.battleScene.enemy).toBe(saved);                               // 完成后恢复
        expect(g.showDodge).not.toHaveBeenCalled();
        // 第二只闪避 → hit: false
        g.combatEngine.calculateEnemyAttack = vi.fn(() => ({ success: true, data: { isHit: false, damage: 0, isCrit: false, critResult: null, tenacityReduction: 0 }, updatedPlayer: {}, logs: [], events: [] }));
        g.executeSingleEnemyAttack(0);
        expect(g._opts).toEqual({ crit: false, boss: false, hit: false });
    });

    it('灵宠回合：playPetAttackAnimation(onHit, { target, crit, color })——多敌人时 target = battleEnemies[目标下标]（不是 enemy），crit 来自 isCrit，color = pets[i].color 原样（{r,g,b}，表现层转 int）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g, pet } = mkPetGame(env, { isCrit: true, multi: true });
        g.executePetAttack();
        expect(g.playPetAttackAnimation).toHaveBeenCalledTimes(1);
        expect(g._petOpts.crit).toBe(true);
        expect(g._petOpts.target).toBe(g.battleScene.battleEnemies[1]);
        expect(g._petOpts.color).toBe(pet.color);
        expect(typeof g._petHit).toBe('function');
    });

    it('灵宠回合：单敌人 → target = battleScene.enemy；不暴击 → crit: false；多敌人但 battleEnemies 缺该下标 → 回落 enemy', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g } = mkPetGame(env);
        g.executePetAttack();
        expect(g._petOpts.target).toBe(g.battleScene.enemy);
        expect(g._petOpts.crit).toBe(false);
        const r2 = mkPetGame(env, { multi: true });
        r2.g.battleScene.battleEnemies = null;
        r2.g.executePetAttack();
        expect(r2.g._petOpts.target).toBe(r2.g.battleScene.enemy);
    });

    it('灵宠回合：场景没建好（battleScene 为 null）→ target undefined 不抛；回调契约不变（同步回调里写回 hp）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g, pet } = mkPetGame(env);
        g.battleScene = null;
        g.playPetAttackAnimation = vi.fn((onHit, opts) => { g._petOpts = opts; onHit(); });
        expect(() => g.executePetAttack()).not.toThrow();
        expect(g._petOpts).toEqual({ target: undefined, crit: false, color: pet.color });
        expect(pet.hp).toBe(30);
        expect(g.addBattleLog).toHaveBeenCalledWith('灵狐攻击B');
    });
});

describe('伤害技能回调时序（血条 / 飘字同步）', () => {
    function mkDamageSkillGame(env, { hpAfterHit = 70 } = {}) {
        const g = createGameInstance(env.Game);
        const enemy = { id: 'wolf', name: '狼', hp: 100, maxHp: 100 };
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy, pets: [] };
        g.persistentState = { player: { energy: 50, maxEnergy: 100, hp: 50, maxHp: 100, skills: { equipped: { attack: 'power_strike' }, levels: { power_strike: 2 } }, buffs: [] } };
        g.metadata = { realmSkills: [{ id: 'power_strike', type: 'attack', baseDisplayName: '蓄力击', levels: [{ name: 'L1', energyCost: 10 }, { name: 'L2', energyCost: 20, damageMultiplier: 1.5 }] }] };
        g.getSkillCostReduce = () => 0;
        g.getSkillElementType = () => 'metal';
        g._beginCombatTurn = vi.fn();
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine = {
            calculateSkillDamage: vi.fn(() => ({
                success: true,
                data: { hit: true, damage: 30, isCrit: false, isLuckyStrike: false, critResult: {} },
                updatedEnemy: { hp: hpAfterHit },
                updatedPlayer: { energy: 30 },
                logs: [], events: [],
            })),
        };
        g.battleScene = {
            player: { position: { clone() { return { x: 0, y: 0 }; } } },
            enemy: { position: { clone() { return { x: 1, y: 0 }; } } },
        };
        g.createSkillChargeEffect = vi.fn(); g.lightFlash = vi.fn(); g.createSkillBurstEffect = vi.fn();
        g.playEnemyHitAnimation = vi.fn(); g.showDamage = vi.fn(); g.showDodge = vi.fn(); g.showEnergyChange = vi.fn();
        g.cameraShake = vi.fn(); g.createCriticalHitEffect = vi.fn(); g.createKillEffect = vi.fn(); g.createDodgeEffect = vi.fn();
        g.triggerEnemyCounterattack = vi.fn(); g.removeDefenseEffect = vi.fn();
        g.addBattleLog = vi.fn();
        // S3：伤害路径经 playSkillAnimationByMotion（这里的技能树没有 baseImageId → motion = melee，表现层回落旧冲刺）
        g.playSkillAnimationByMotion = vi.fn((motion, fx, lucky, color, hit, end) => { g._hitCb = hit; g._endCb = end; });
        g.hpSeenAtUpdate = [];
        g.updateHealthBars = vi.fn(() => g.hpSeenAtUpdate.push(enemy.hp));
        return { g, enemy };
    }

    it('hit 回调立即写 enemy.hp 并刷新血条（此时已能看到新血量），不等 end 回调', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g, enemy } = mkDamageSkillGame(env);
        g.useSkill('attack');
        expect(g._hitCb).toBeTypeOf('function');
        expect(g._endCb).toBeTypeOf('function');
        expect(enemy.hp).toBe(100);                      // 动画尚未到命中点
        expect(g.hpSeenAtUpdate).toEqual([100]);         // useSkill 返回时的刷新还是旧值
        g._hitCb();
        expect(enemy.hp).toBe(70);                       // 命中回调里就扣血
        expect(g.showDamage).toHaveBeenCalledWith(g.battleScene.enemy, 30, 'red');
        expect(g.showEnergyChange).toHaveBeenCalledWith(g.battleScene.player, -20);
        expect(g.hpSeenAtUpdate[g.hpSeenAtUpdate.length - 1]).toBe(70);   // 刷条时 hp 已是新值（与飘字同帧）
        expect(g.persistentState.player.energy).toBe(30);
        g._endCb();
        expect(g.triggerEnemyCounterattack).toHaveBeenCalledTimes(1);
    });

    it('技能击杀：击杀回调里先扣到 0、enemyDefeated 后立刻再刷一次血条（交给渲染层做扣空演出再隐藏）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g, enemy } = mkDamageSkillGame(env, { hpAfterHit: 0 });
        g.enemyDefeated = vi.fn();
        g.useSkill('attack');
        g._hitCb();
        expect(enemy.hp).toBe(0);
        expect(g.hpSeenAtUpdate[g.hpSeenAtUpdate.length - 1]).toBe(0);
        const before = g.updateHealthBars.mock.calls.length;
        g._endCb();
        expect(g.enemyDefeated).toHaveBeenCalledTimes(1);
        expect(g.updateHealthBars.mock.calls.length).toBeGreaterThan(before);   // enemyDefeated 置位后再刷一次
    });

    // ===== S1 音效：表现层事件（battle-presentation.md §三.2(c)）=====
    // 这三个事件由 create*Effect 调用点发出，AudioManager 接 → dodge / shield-break / enemy-death 三个原本零引用的 wav

    function mkEventEnv() {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        env.sandbox.eventManager = eventManager;
        return env;
    }

    it('S1：技能被敌人闪避 → 发 battle:dodge-success（带 position）；不是 battle:dodge（那是闪避姿态激活的技能事件）', () => {
        const env = mkEventEnv();
        const { g } = mkDamageSkillGame(env);
        g.combatEngine.calculateSkillDamage = vi.fn(() => ({
            success: true, data: { hit: false, damage: 0, isCrit: false, isLuckyStrike: false, critResult: {} },
            updatedEnemy: { hp: 100 }, updatedPlayer: { energy: 30 }, logs: [], events: [],
        }));
        const dodgeOk = vi.fn(), dodgePose = vi.fn();
        eventManager.on('battle:dodge-success', dodgeOk);
        eventManager.on('battle:dodge', dodgePose);
        g.useSkill('attack');
        g._hitCb();
        expect(g.createDodgeEffect).toHaveBeenCalledTimes(1);
        expect(dodgeOk).toHaveBeenCalledTimes(1);
        expect(dodgePose).not.toHaveBeenCalled();
        expect(dodgeOk.mock.calls[0][0].data).toMatchObject({ x: 1, y: 1 });   // enemy.position.clone() 后 y 抬到躯干高度
    });

    // ===== 连点守卫（2026-12-26 玩家 report「点击技能够快会发生攻击多次」）=====
    // 根因：_useSkillImpl 入口没有「动画进行中」守卫——快速连点时第二发在上一发动画播完前进来，
    // 回合照推、灵力照扣，走到 battle2d.playSkillAnimationByMotion 的「动画忙 → 同步结算」兜底
    // （当时为了「结算不能被吞」加的）→ 每点一次 = 多一刀伤害 + 多一整轮敌人反击。
    // 契约：isAttacking 为 true → 入口直接拒绝（不进回合、不扣蓝、不结算），与「倒地不出手」同一哲学。
    it('连点守卫：isAttacking 进行中再点伤害技能 → 入口直接拒绝，不进回合不扣蓝不结算', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const { g, enemy } = mkDamageSkillGame(env);
        g.battleScene.isAttacking = true;
        g.useSkill('attack');
        expect(g._beginCombatTurn, '动画进行中不该进回合').not.toHaveBeenCalled();
        expect(enemy.hp).toBe(100);
        expect(g._hitCb).toBeUndefined();                    // 没有任何结算回调被排队
        expect(g.persistentState.player.energy).toBe(50);    // 灵力没扣
    });

    it('连点守卫只拦伤害技能：isAttacking 判断在伤害路径；防御/恢复类没有动画锁，不受影响', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { id: 'wolf', name: '狼', hp: 100, maxHp: 100 }, pets: [] };
        g.persistentState = { player: { energy: 50, maxEnergy: 100, hp: 50, maxHp: 100, skills: { equipped: { defense: 'sp' }, levels: { sp: 1 } } } };
        g.metadata = { realmSkills: [{ id: 'sp', type: 'defense', baseDisplayName: '辅助', baseImageId: 3, levels: [{ name: 'L1', energyCost: 10, energyRecover: 5 }] }] };
        g.getSkillCostReduce = () => 0;
        g._beginCombatTurn = vi.fn();
        g.buildCombatContext = vi.fn(() => ({}));
        g.combatEngine = { calculateSupportSkill: vi.fn(() => ({ success: true, data: { effects: [] }, updatedPlayer: { energy: 40 }, logs: [], events: [] })) };
        g.combatContextBuilder = {};
        g.battleScene = { isAttacking: true, player: { position: { clone() { return { x: 0, y: 0 }; } } } };
        g.showDamage = vi.fn(); g.showEnergyChange = vi.fn(); g.createHealEffect = vi.fn(); g.createDodgeEffect = vi.fn(); g.createDefenseEffect = vi.fn();
        g.playDefenseAnimation = vi.fn((cb) => cb());
        g.playCastAnimation = vi.fn(() => true);
        g.useSkill('defense');
        expect(g.persistentState.player.energy, '防御/恢复没有动画锁，不拦').toBeLessThan(50);
    });

    it('S1：技能击杀 → 发 battle:kill（带 position）', () => {
        const env = mkEventEnv();
        const { g } = mkDamageSkillGame(env, { hpAfterHit: 0 });
        g.enemyDefeated = vi.fn();
        const kill = vi.fn();
        eventManager.on('battle:kill', kill);
        g.useSkill('attack');
        g._hitCb();
        expect(kill).not.toHaveBeenCalled();           // 命中回调不发，结束回调才发（和 createKillEffect 同点）
        g._endCb();
        expect(g.createKillEffect).toHaveBeenCalledTimes(1);
        expect(kill).toHaveBeenCalledTimes(1);
    });

    it('S1：技能命中但未击杀 → 不发 battle:kill', () => {
        const env = mkEventEnv();
        const { g } = mkDamageSkillGame(env);
        const kill = vi.fn();
        eventManager.on('battle:kill', kill);
        g.useSkill('attack');
        g._hitCb(); g._endCb();
        expect(kill).not.toHaveBeenCalled();
    });

    // ===== 2026-12-26 玩家 report「先防御再攻击技能没声音」=====
    // 根因：敌人反击动画 playEnemyAttackAnimation 复用玩家的 isAttacking 动画锁（600ms）→ 玩家随后点攻击技能
    // 撞进反击窗口，被 _useSkillImpl 的连点守卫在 battle:skill 事件发出**之前**静默吞掉（无声 / 无伤害 / 无日志）。
    // 防御技能没有动画锁照常能用，恰好给了「轮到我了」的手感 → 接着出招必撞窗口 → 必现。
    // 修复：敌人动画独立锁 isEnemyActing（battle2d.js）；这里锁逻辑层契约：反击动画窗口内攻击技能照常放（事件照发、照进回合）。
    it('反击动画窗口内（isAttacking 不置位）攻击技能照常发 battle:skill、照常进回合', () => {
        const env = mkEventEnv();
        const { g } = mkDamageSkillGame(env);
        const skillSpy = vi.fn();
        eventManager.on('battle:skill', skillSpy);
        // 模拟敌人反击动画进行中（修复后 isAttacking 不再被敌人动画置位）
        g.battleScene.isAttacking = false;
        g.useSkill('attack');
        expect(g._beginCombatTurn).toHaveBeenCalledTimes(1);
        expect(skillSpy).toHaveBeenCalledTimes(1);
        // 沙箱没加载 SkillFx → fx=null → soundId=null → payload 回落普攻项 attack-sound（见 combatlogic L131 / L149）
        expect(skillSpy.mock.calls[0][0].data.soundId).toBe('attack-sound');
    });

    it('S1：敌人反击把玩家护盾打爆 → 发 battle:shield-break（真实 triggerEnemyCounterattack + CombatEngine，护盾 5 < 伤害）', async () => {
        const env = mkEventEnv();
        const { g } = mkDamageSkillGame(env);
        const { CombatEngine: Real } = await import('../../src/combat/CombatEngine.js');
        env.sandbox.CombatEngine = Real;
        g.combatEngine = Real;
        g.buildCombatContext = () => ({ player: { ...g.persistentState.player, name: '玩家', defense: 0, dodgeRate: 0 }, enemy: { ...g.transientState.enemy, attack: 60, accuracy: 1, criticalRate: 0 }, config: {} });
        delete g.triggerEnemyCounterattack;              // 用原型上的真实方法（mkDamageSkillGame 默认打了桩）
        g.persistentState.player.shieldValue = 5;
        g.persistentState.player.defenseActive = false;
        g.audioSystem = { playSound: vi.fn() };             // 真实 triggerEnemyCounterattack 会播敌人攻击音
        g.createShieldBreakEffect = vi.fn();
        const brk = vi.fn();
        eventManager.on('battle:shield-break', brk);
        vi.spyOn(Real, 'rng').mockReturnValue(0.5);     // 命中（50 < 95）、不暴击（criticalRate 0）
        g.playEnemyAttackAnimation = (hitCb) => hitCb();   // 敌人攻击动画：同步触发碰撞回调（护盾结算在里面）
        g.useSkill('attack');
        g._hitCb(); g._endCb();                        // end 回调 → triggerEnemyCounterattack → 护盾破
        expect(g.createShieldBreakEffect).toHaveBeenCalledTimes(1);
        expect(brk).toHaveBeenCalledTimes(1);
        expect(brk.mock.calls[0][0].data).toMatchObject({ x: 0, y: 1 });
        Real.rng.mockRestore();
    });
});

// ==================== enemyDefeated / playerDefeated → battle:victory / battle:defeat（替代原 tests/combat/battleEnd.test.js）====================
describe('enemyDefeated / playerDefeated 事件（真实源码）', () => {
    let env, g;
    beforeEach(() => {
        eventManager.clear();
        env = loadRealGame({ files: ['combatlogic.js', 'battle2d-ui.js'] }); env.sandbox.eventManager = eventManager; env.sandbox.CombatEngine = CombatEngine;
        g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { hp: 0, maxHp: 100, maxEnergy: 50, name: '测试敌人', level: 3, isBoss: false, isElite: true, expMultiplier: 1.5 } };
        g.persistentState = { player: { exp: 100, hp: 0, maxHp: 100, energy: 0, maxEnergy: 100 }, resources: { herbs: 0, iron: 0, spiritStones: 0, breakthroughStones: 0 } };
        g.logs = []; g.addBattleLog = (s) => g.logs.push(s);
        g.battleScene = {};
        g.showEnemyDefeatedAnimation = vi.fn(); g.showPlayerDefeatedAnimation = vi.fn();
        g.closeBattleModal = vi.fn();
        g.getActualStats = () => ({ maxHp: 100 });
        g.metadata = {};                                   // 无 breakthroughDropRates → 跳过突破石掉落分支
        g.combatEngine = CombatEngine;                     // 资源掉落用 this.combatEngine.rand()（浏览器里就是 CombatEngine 类）
        g.equipmentSystem = { generateEquipmentDrop: vi.fn(() => null) };   // 装备掉落（equipment.test.js 已测）这里只打桩
    });
    afterEach(() => eventManager.clear());

    it('enemyDefeated：发 battle:victory，enemy 是对象（不是名字）、isBoss / isElite、expGained 按 §10.1④ 封顶公式', () => {
        // §10.1④ 越级经验封顶：exp = floor(玩家总等级×20×min(1.5, 怪级/玩家级)×expMultiplier)
        // 桩 calculateTotalLevel=1：怪级 3 ≥ 1.5×1 → 封顶 1.5 → 45（旧公式怪级×20×1.5 = 90）
        const cb = vi.fn(); eventManager.on('battle:victory', cb);
        g.enemyDefeated();
        expect(cb).toHaveBeenCalledTimes(1);
        const ev = cb.mock.calls[0][0];
        expect(ev.name).toBe('battle:victory');
        expect(ev.data.enemy).toBe(g.transientState.enemy);
        expect(ev.data.isBoss).toBe(false);
        expect(ev.data.isElite).toBe(true);
        expect(ev.data.expGained).toBe(45);   // min(1.5, 3/1)=1.5 封顶生效（旧公式是 90）
        expect(ev.data.timestamp).toBeGreaterThan(0);
        expect(g.persistentState.player.exp).toBe(100 + 45);
        expect(g.battleScene.enemyDefeated).toBe(true);
    });

    it('§10.1④ _calculateKillExp：怪级 ≤1.5×玩家级时与旧公式逐位相同；越级封顶 1.5×；桩退化回旧公式', () => {
        // 同带（怪级 = 1.2×玩家级）：不封顶，= 旧公式
        g.calculateTotalLevel = () => 100;
        expect(g._calculateKillExp(120, 1)).toBe(2400);                 // 与怪级×20 同值
        // 越级（怪级 = 3×玩家级）：封顶 1.5 → 3000（旧公式 6000）
        expect(g._calculateKillExp(300, 1)).toBe(3000);
        // 低级怪（怪级 = 0.5×玩家级）：按实际比例，= 旧公式
        expect(g._calculateKillExp(50, 1)).toBe(1000);
        // expMultiplier 透传
        expect(g._calculateKillExp(120, 1.5)).toBe(3600);
        // calculateTotalLevel 抛错（桩缺 realm/metadata）→ 退化为旧公式怪级×20
        g.calculateTotalLevel = () => { throw new Error('no realm in stub'); };
        expect(g._calculateKillExp(300, 1)).toBe(6000);
    });

    it('enemyDefeated：没有 expMultiplier 按 1；事件在加经验之前发出', () => {
        delete g.transientState.enemy.expMultiplier;
        let expAtEmit = null;
        eventManager.on('battle:victory', (e) => { expAtEmit = g.persistentState.player.exp; });
        g.enemyDefeated();
        expect(expAtEmit).toBe(100);
        expect(g.persistentState.player.exp).toBe(130);   // 100 + 30（§10.1④：桩总等级 1，min(1.5, 3/1)=1.5 封顶 → 1×20×1.5=30；旧公式 160）
    });

    it('playerDefeated：发 battle:defeat，enemy 是名字、expLoss = floor(exp×0.2)；之后扣经验、HP / 灵力回满、敌人回满', () => {
        const cb = vi.fn(); eventManager.on('battle:defeat', cb);
        g.playerDefeated();
        expect(cb).toHaveBeenCalledTimes(1);
        const ev = cb.mock.calls[0][0];
        expect(ev.name).toBe('battle:defeat');
        expect(ev.data).toMatchObject({ enemy: '测试敌人', expLoss: 20 });
        expect(ev.data.timestamp).toBeGreaterThan(0);
        expect(g.persistentState.player.exp).toBe(80);
        expect(g.persistentState.player.hp).toBe(100);
        expect(g.persistentState.player.energy).toBe(100);
        expect(g.transientState.enemy.hp).toBe(100);
        expect(g.transientState.enemy.energy).toBe(50);
        expect(g.battleScene.playerDefeated).toBe(true);
    });

    it('多敌人模式的 enemyDefeated 不发 battle:victory（走 processAllEnemiesDefeated 分支）', () => {
        const cb = vi.fn(); eventManager.on('battle:victory', cb);
        g.transientState.battle.battleMode = 'multi';
        g.transientState.enemies = [{ name: 'A' }];
        g.removeEnemyModel = vi.fn(); g.allEnemiesDefeated = () => false; g.autoSelectNextTarget = vi.fn();
        g.enemyDefeated();
        expect(cb).not.toHaveBeenCalled();
        expect(g.autoSelectNextTarget).toHaveBeenCalledTimes(1);
    });

    // 2026-12-20 玩家 report：开自动战斗后敌人倒地了还继续攻击。
    // enemyDefeated → closeBattleModal 有 2 秒延迟，这期间再调 enemyDefeated 会重复发奖励 / 事件
    it('单敌人重入保护：第二次 enemyDefeated 不再发事件 / 经验 / 日志（_defeated 标）', () => {
        const cb = vi.fn(); eventManager.on('battle:victory', cb);
        g.enemyDefeated();
        expect(g.transientState.enemy._defeated).toBe(true);
        expect(g.persistentState.player.exp).toBe(100 + 45);   // §10.1④ 封顶：只发一次
        const logsAfterFirst = g.logs.length;
        g.enemyDefeated();
        g.enemyDefeated();
        expect(cb).toHaveBeenCalledTimes(1);
        expect(g.persistentState.player.exp).toBe(145);
        expect(g.logs.length).toBe(logsAfterFirst);
    });

    it('_isSingleEnemyDefeated：单敌人 hp ≤ 0 或 _defeated → true；满血 / 没敌人 / 多敌人 → false', () => {
        expect(g._isSingleEnemyDefeated()).toBe(true);                 // beforeEach 里 hp: 0
        g.transientState.enemy.hp = 50;
        expect(g._isSingleEnemyDefeated()).toBe(false);
        g.transientState.enemy._defeated = true;
        expect(g._isSingleEnemyDefeated()).toBe(true);
        g.transientState.enemy = null;
        expect(g._isSingleEnemyDefeated()).toBe(false);
        g.transientState.enemy = { hp: 0, _defeated: true };
        g.transientState.battle.battleMode = 'multi';
        expect(g._isSingleEnemyDefeated()).toBe(false);               // 多敌人不适用
    });

    it('useSkill：单敌人已倒地 → 不放技能（在查装备 / 技能树之前就返回，不出战斗日志）', () => {
        g.transientState.battle.inBattle = true;
        g.transientState.enemy.hp = 50;
        g.transientState.enemy._defeated = true;
        g.persistentState.player.skills = { equipped: {}, levels: {} };   // 没装备技能：没被拦的话会打「槽位没有装备技能」日志
        const before = g.logs.length;
        g.useSkill('attack');
        expect(g.logs.length).toBe(before);
        // 没倒地 → 正常走到后面的校验（会打日志）
        delete g.transientState.enemy._defeated;
        g.useSkill('attack');
        expect(g.logs.length).toBe(before + 1);
    });
});

// ==================== useSkill 结算字段直接覆盖（L278 测试缺口收口） ====================
// 此前这些字段只有 tests/regression/combatRng.test.js 的快速失败用例间接覆盖——
// 改坏 shield / dodgeActive / debuffs / buffs / energyRecover / immuneNextAttack 的写回，
// 全量测试照样绿。本块用真实 CombatEngine + 真实 combatlogic.useSkill，只桩表现层。
describe('useSkill 结算字段写回（真实源码 + 真实引擎）', () => {
    let env, g;

    /** 真实原型 + 单敌战斗 + 真实引擎；技能数据按用例覆写 realmSkills */
    function mkSettleGame() {
        const g = createGameInstance(env.Game);
        g.transientState = {
            battle: { inBattle: true, battleMode: 'single', skillCooldowns: {} },
            enemy: { name: '怪', hp: 100, maxHp: 100, debuffs: [] },
            pets: [],
        };
        g.persistentState = {
            player: {
                hp: 50, maxHp: 100, energy: 50, maxEnergy: 100, shieldValue: 0,
                skills: { equipped: {}, levels: {} }, buffs: [],
            },
        };
        g.logs = []; g.addBattleLog = (s) => g.logs.push(s);
        g.metadata = { realmSkills: [] };
        g.getSkillCostReduce = () => 0;
        g.getSkillElementType = () => 'metal';
        g._beginCombatTurn = vi.fn();
        g.combatEngine = CombatEngine;                        // 真实引擎（import 的同一个）
        g.combatContextBuilder = {};
        g.buildCombatContext = vi.fn(() => ({
            player: { ...g.persistentState.player, dodgeRate: 0, defense: 10, tenacity: 0 },
            enemy: { ...g.transientState.enemy, accuracy: 1, criticalRate: 0.05, attack: 20, energy: 0 },
        }));
        g.battleScene = { player: { position: { clone() { return { x: 0, y: 0 }; } } } };
        g.playDefenseAnimation = (cb) => cb();
        g.playEnemyAttackAnimation = (cb) => cb();            // 反击动画：同步执行碰撞回调
        g.showDamage = vi.fn(); g.showEnergyChange = vi.fn(); g.showDodge = vi.fn();
        g.updateHealthBars = vi.fn(); g.removeDefenseEffect = vi.fn();
        g.createHealEffect = vi.fn(); g.createDodgeEffect = vi.fn(); g.createDefenseEffect = vi.fn();
        return g;
    }

    beforeEach(() => {
        eventManager.clear();
        env = loadRealGame({ files: ['combatlogic.js'] });
        env.sandbox.eventManager = eventManager;
        g = mkSettleGame();
    });
    afterEach(() => eventManager.clear());

    it('护盾技（skill.shield）：shieldValue 累加 + 日志 + createDefenseEffect', () => {
        g.metadata.realmSkills = [{ id: 'shield_wall', type: 'defense', baseDisplayName: '护体罡气', levels: [{ name: '护体罡气', energyCost: 12, shield: 30 }] }];
        g.persistentState.player.skills.equipped = { defense: 'shield_wall' };
        g.persistentState.player.skills.levels = { shield_wall: 1 };
        g.useSkill('defense');
        expect(g.persistentState.player.shieldValue).toBe(30);
        expect(g.logs.some(l => /护盾/.test(l))).toBe(true);
        expect(g.createDefenseEffect).toHaveBeenCalledTimes(1);
    });

    it('护盾技叠加：已有 shieldValue 15 → 再放 30 = 45（累加语义，不是覆盖）', () => {
        g.metadata.realmSkills = [{ id: 'shield_wall', type: 'defense', baseDisplayName: '护体罡气', levels: [{ name: '护体罡气', energyCost: 12, shield: 30 }] }];
        g.persistentState.player.skills.equipped = { defense: 'shield_wall' };
        g.persistentState.player.skills.levels = { shield_wall: 1 };
        g.persistentState.player.shieldValue = 15;
        g.useSkill('defense');
        expect(g.persistentState.player.shieldValue).toBe(45);
    });

    it('免疫技（skill.immuneNextAttack）：置位 + 日志；反击时消耗（immune → 不掉血）', () => {
        g.metadata.realmSkills = [{ id: 'aegis', type: 'special', baseDisplayName: '金钟罩', levels: [{ name: '金钟罩', energyCost: 15, immuneNextAttack: true }] }];
        g.persistentState.player.skills.equipped = { special: 'aegis' };
        g.persistentState.player.skills.levels = { aegis: 1 };
        g.useSkill('special');
        expect(g.persistentState.player.immuneNextAttack).toBe(true);
        expect(g.logs.some(l => /免疫/.test(l))).toBe(true);

    // 敌人反击：immune 消耗——掉血 0（用真实引擎算敌人攻击。注入确定性 rng 保证命中：
    // 命中判定 rand()*100 < hitChance（上限 95），0.9×100=90 必命中（不进 !enemyHit 分支），immune 才会被消耗
    g.transientState.enemy.isBoss = false;
    g.persistentState.player.immuneNextAttack = true;
    const hpBefore = g.persistentState.player.hp;
    const origRng = CombatEngine.rng;
    CombatEngine.rng = () => 0.9;
    try {
        g.triggerEnemyCounterattack();
    } finally {
        CombatEngine.rng = origRng;
    }
    expect(g.persistentState.player.immuneNextAttack).toBe(false);   // 消耗掉
    expect(g.persistentState.player.hp).toBe(hpBefore);              // 完全免疫 → 不掉血
});

    it('debuff 技（skill.debuffs）：写入 enemy.debuffs（type/value/turns 保真）+ 日志', () => {
        g.metadata.realmSkills = [{ id: 'poison_blade', type: 'attack', baseDisplayName: '毒刃', levels: [{ name: '毒刃', energyCost: 10, damageMultiplier: 1.2, debuffs: [{ type: 'poison', value: 5, turns: 3 }] }] }];
        g.persistentState.player.skills.equipped = { attack: 'poison_blade' };
        g.persistentState.player.skills.levels = { poison_blade: 1 };
        // 伤害路径结算在动画回调里：同步执行两个回调（碰撞 → 结束）
        g.playSkillAnimationByMotion = (motion, fx, lucky, color, onHit, onEnd) => { onHit(); onEnd(); };
        g.playSkillAttackAnimation = vi.fn();
        g.lightFlash = vi.fn(); g.cameraShake = vi.fn(); g.playEnemyHitAnimation = vi.fn();
        g.createSkillChargeEffect = vi.fn(); g.createCriticalHitEffect = vi.fn(); g.createKillEffect = vi.fn(); g.createDodgeEffect = vi.fn();
        g.triggerEnemyCounterattack = vi.fn();
        g.useSkill('attack');
        expect(g.transientState.enemy.debuffs).toEqual([{ type: 'poison', value: 5, turns: 3 }]);
        expect(g.logs.some(l => /减益/.test(l))).toBe(true);
    });

    it('buff 技（skill.buffs）：写入 player.buffs（type/value/turns 保真）+ 日志', () => {
        g.metadata.realmSkills = [{ id: 'war_cry', type: 'special', baseDisplayName: '战吼', levels: [{ name: '战吼', energyCost: 10, buffs: [{ type: 'damageBonus', value: 0.3, turns: 3 }] }] }];
        g.persistentState.player.skills.equipped = { special: 'war_cry' };
        g.persistentState.player.skills.levels = { war_cry: 1 };
        g.useSkill('special');
        expect(g.persistentState.player.buffs).toEqual([{ type: 'damageBonus', value: 0.3, turns: 3 }]);
        expect(g.logs.some(l => /增益/.test(l))).toBe(true);
    });

    it('damageBuff 效果（skill.effects 里的 damageBuff → processSkillEffects → player.buffs）+ energyRecover 封顶', () => {
        g.metadata.realmSkills = [{ id: 'wan_xiang', type: 'special', baseDisplayName: '万象归一', levels: [{ name: '万象归一', energyCost: 10, energyRecover: 999, effects: [{ type: 'damageBuff', value: 0.25, turns: 3 }] }] }];
        g.persistentState.player.skills.equipped = { special: 'wan_xiang' };
        g.persistentState.player.skills.levels = { wan_xiang: 1 };
        g.processSkillEffects = vi.fn((effects) => {                     // 桩掉 effects 分发（它自己已有测试）
            for (const e of effects) g.persistentState.player.buffs.push({ type: 'damageBonus', value: e.value, turns: e.turns });
        });
        g.useSkill('special');
        expect(g.processSkillEffects).toHaveBeenCalledWith([{ type: 'damageBuff', value: 0.25, turns: 3 }]);
        expect(g.persistentState.player.buffs).toEqual([{ type: 'damageBonus', value: 0.25, turns: 3 }]);
        // energyRecover 999 但 maxEnergy 100、当前 40（扣了 10）→ 恢复封顶 60 → 满蓝 100
        expect(g.persistentState.player.energy).toBe(100);
        expect(g.logs.some(l => /恢复了60点灵力/.test(l))).toBe(true);
    });
});

// ==================== useSkill 拆函数（2026-12-28，TODO 架构收口 D）====================
// _useSkillImpl 原 ~408 行单方法，拆成 5 个 prototype 方法。契约：
//   1. 拆分后行为逐字段一致（下面的真实源码用例 + 既有 1883 条回归保护）
//   2. 两处完全重复的「通用效果应用块」（伤害路径 L299-323 / 辅助路径 L410-433）收成 _applySkillOutcomeEffects
//      单一实现（差异：伤害路径 energyRecover 日志有 >0 守卫、辅助路径没有 → 统一用有守卫版）
//   3. 源码结构锁定：5 个方法存在、_useSkillImpl 不再内联通用效果块
describe('useSkill 拆函数 · 源码结构 + 行为契约（2026-12-28）', () => {
    const SRC = readFileSync(new URL('../../combatlogic.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

    it('源码结构：6 个拆分方法存在，_useSkillImpl 主体不再内联 effects/buffs/debuffs 应用块', () => {
        for (const m of ['_resolveSkillToUse', '_checkSkillGates', '_emitSkillEvent', '_applySkillOutcomeEffects', '_useDamageSkill', '_useSupportSkill']) {
            expect(SRC.match(new RegExp(`prototype\\.${m} = function`)), m + ' 应存在').toBeTruthy();
        }
        // 通用效果块只出现一次（原两处重复）
        expect(SRC.match(/if \(skill\.energyRecover\)/g)?.length).toBe(1);
        expect(SRC.match(/if \(skill\.immuneNextAttack\)/g)?.length).toBe(1);
        expect(SRC.match(/if \(skill\.debuffs && skill\.debuffs\.length > 0\)/g)?.length).toBe(1);
    });

    it('_resolveSkillToUse：没装备 / 未学习 / 找不到树 / 找不到等级数据 → 各记日志返回 null（与原内联行为一致）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' } };
        g.persistentState = { player: { skills: { equipped: {}, levels: {} } } };
        g.metadata = {};
        g.addBattleLog = vi.fn(l => g.logs.push(l));
        g.logs = [];
        expect(g._resolveSkillToUse('attack')).toBeNull();
        expect(g.logs.some(l => /没有装备技能/.test(l))).toBe(true);

        g.logs = [];
        g.persistentState.player.skills.equipped = { attack: 's1' };
        g.persistentState.player.skills.levels = {};
        expect(g._resolveSkillToUse('attack')).toBeNull();
        expect(g.logs.some(l => /尚未学习/.test(l))).toBe(true);

        g.logs = [];
        g.persistentState.player.skills.levels = { s1: 1 };
        g.metadata.realmSkills = [];
        expect(g._resolveSkillToUse('attack')).toBeNull();
        expect(g.logs.some(l => /找不到技能树/.test(l))).toBe(true);

        g.logs = [];
        g.metadata.realmSkills = [{ id: 's1', levels: [] }];
        expect(g._resolveSkillToUse('attack')).toBeNull();
        expect(g.logs.some(l => /找不到技能数据/.test(l))).toBe(true);
    });

    it('_resolveSkillToUse：减耗预览正确（costReduce 0.2、energyCost 10 → effective 8 向上取整），返回完整解析对象', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' } };
        g.persistentState = { player: { skills: { equipped: { attack: 's1' }, levels: { s1: 2 } } } };
        g.metadata = { realmSkills: [{ id: 's1', baseDisplayName: '测试技', type: 'attack', levels: [{ name: 'Lv1', energyCost: 10 }, { name: 'Lv2', energyCost: 10 }] }] };
        g.getSkillCostReduce = () => 0.2;
        g.addBattleLog = vi.fn();
        const r = g._resolveSkillToUse('attack');
        expect(r).toBeTruthy();
        expect(r.skill.energyCost).toBe(8);
        expect(r.skillTree).toBeTruthy();
        expect(r.skillLevel).toBe(2);
        expect(r.equippedSkillId).toBe('s1');
        expect(r.displayName).toBe('测试技');
    });

    it('_applySkillOutcomeEffects：六种通用效果逐字段写回（energyRecover 封顶 + immune + shield + effects + buffs + debuffs）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { name: '狼', hp: 10 } };
        g.persistentState = { player: { energy: 40, maxEnergy: 100, hp: 50, maxHp: 100, buffs: [] } };
        g.addBattleLog = vi.fn(l => g.logs.push(l));
        g.logs = [];
        g.createDefenseEffect = vi.fn();
        g.processSkillEffects = vi.fn((effects) => {
            for (const e of effects) g.persistentState.player.buffs.push({ type: 'damageBonus', value: e.value, turns: e.turns });
        });
        g._applySkillOutcomeEffects({
            energyRecover: 999,          // 封顶到 maxEnergy - energy = 60
            immuneNextAttack: true,
            shield: 30,
            effects: [{ type: 'damageBuff', value: 0.25, turns: 3 }],
            buffs: [{ type: 'atkBuff', value: 5, turns: 2 }],
            debuffs: [{ type: 'defDebuff', value: 3, turns: 2 }],
        });
        expect(g.persistentState.player.energy).toBe(100);
        expect(g.persistentState.player.immuneNextAttack).toBe(true);
        expect(g.persistentState.player.shieldValue).toBe(30);
        expect(g.createDefenseEffect).toHaveBeenCalledTimes(1);
        expect(g.persistentState.player.buffs).toEqual([
            { type: 'damageBonus', value: 0.25, turns: 3 },
            { type: 'atkBuff', value: 5, turns: 2 },
        ]);
        expect(g.transientState.enemy.debuffs).toEqual([{ type: 'defDebuff', value: 3, turns: 2 }]);
        expect(g.logs.some(l => /恢复了60点灵力/.test(l))).toBe(true);
        expect(g.logs.some(l => /免疫状态/.test(l))).toBe(true);
        expect(g.logs.some(l => /30点护盾/.test(l))).toBe(true);
    });

    it('_applySkillOutcomeEffects：energyRecover 封顶为 0 时不再记「恢复了0点灵力」（统一后的 >0 守卫）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { name: '狼', hp: 10 } };
        g.persistentState = { player: { energy: 100, maxEnergy: 100, hp: 50, maxHp: 100, buffs: [] } };
        g.addBattleLog = vi.fn(l => g.logs.push(l));
        g.logs = [];
        g._applySkillOutcomeEffects({ energyRecover: 20 });
        expect(g.persistentState.player.energy).toBe(100);
        expect(g.logs.some(l => /恢复了0点/.test(l))).toBe(false);
    });
});

// ==================== 多敌反击死亡结算（2026-12-29 玩家 report「玩家血扣光了还站着」）====================
// 多敌反击链（attackEnemyTargeted → processAllEnemyCounterAttacks → setTimeout 排队反击）此前没有
// 任何死亡结算：checkMultiBattleEnd 是同步执行（反击还没落地）、executeSingleEnemyAttack 扣血无检查、
// 之后没有任何人再看玩家 hp → 血条空了战斗还在打。修法 = 队列门 + 队尾结算 + playerDefeated 幂等。
describe('多敌反击死亡结算（2026-12-29）', () => {
    /** 多敌环境：两只敌人都必然命中、固定伤害；玩家 hp 可配置 */
    function mkMultiGame(env, { playerHp = 100, damage = 50 } = {}) {
        const g = createGameInstance(env.Game);
        g.transientState = {
            battle: { inBattle: true, battleMode: 'multi', selectedTargetIndex: 0 },
            enemies: [{ name: 'A', hp: 100, maxHp: 100 }, { name: 'B', hp: 100, maxHp: 100 }],
            // playerDefeated 结算会读 enemy.name / 回满 enemy.hp——给个真对象（多敌模式下这是「当前目标」兼容字段）
            enemy: { name: 'A', hp: 100, maxHp: 100, maxEnergy: 50 },
            pets: [],
        };
        g.persistentState = { player: { hp: playerHp, maxHp: 100, energy: 100, maxEnergy: 100, exp: 1000, shieldValue: 0, defenseActive: false, dodgeActive: false } };
        g.combatContextBuilder = { buildMultiEnemy: vi.fn(() => ({ enemies: g.transientState.enemies, player: g.persistentState.player, pets: [] })) };
        g.combatEngine = {
            calculateEnemyAttack: vi.fn(() => ({ success: true, data: { isHit: true, damage, isCrit: false, critResult: null, tenacityReduction: 0 } })),
            decideEnemyAction: vi.fn(() => ({ action: 'attack' })),
            calculateEnemySkillAttack: vi.fn(() => ({ success: false })),
        };
        // 动画桩：同步完成命中 + 完成（真实动画异步走 rAF；这里只关心结算链）
        g.playEnemyAttackAnimation = vi.fn((hit, end) => { hit(); end(); });
        g.playPlayerHitAnimation = vi.fn();
        g.showDamage = vi.fn();
        g.showDodge = vi.fn();
        g.updateHealthBars = vi.fn();
        g.addBattleLog = vi.fn(l => (g.logs = g.logs || []).push(l));
        // 队尾结算走真实 playerDefeated：表现 / 收尾步骤打桩（2s 后的 closeBattleModal 定时器也别踩 undefined）
        g.showPlayerDefeatedAnimation = vi.fn();
        g.closeBattleModal = vi.fn();
        g.getActualStats = () => ({ maxHp: 100 });
        g.battleScene = { enemy: null, player: { position: { clone: () => ({ x: 0, y: 0 }) } } };
        return g;
    }

    it('队尾结算：反击把玩家打死 → 能量回复定时器里触发 playerDefeated（败北链不再漏）', async () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = mkMultiGame(env, { playerHp: 60, damage: 50 });
        eventManager.clear();
        env.sandbox.eventManager = eventManager;
        const cb = vi.fn(); eventManager.on('battle:defeat', cb);
        g.processAllEnemyCounterAttacks();   // 启动反击队列（第一只 t=0 setTimeout、第二只 t=800）
        await new Promise(r => setTimeout(r, 2100));  // 两只反击（t=0 / t=800）+ 能量回复+死亡结算定时器（t = 2×800+200 = 1800）
        // 两只 50 伤：60 → 10 → 0 → 队尾 playerDefeated（HP 回满 100、扣 20% 经验）
        expect(cb).toHaveBeenCalledTimes(1);
        expect(g.persistentState.player.exp).toBe(800);
        expect(g.persistentState.player.hp).toBe(100);   // playerDefeated 结算里 HP 回满
        eventManager.clear();
    });

    it('队列门：玩家被打死后，排队在后面的敌人不再出手（不再鞭尸）', async () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        const g = mkMultiGame(env, { playerHp: 50, damage: 50 });
        eventManager.clear();
        env.sandbox.eventManager = eventManager;
        const cb = vi.fn(); eventManager.on('battle:defeat', cb);
        g.processAllEnemyCounterAttacks();   // 启动反击队列（第一只 t=0 setTimeout、第二只 t=800）
        await new Promise(r => setTimeout(r, 2100));  // 队列门拦下第二只的窗口（t=800 后玩家 hp=0 → return）
        // 第一只 50 伤直接打死（50 → 0），队列门拦下第二只：动画只放了一次
        expect(g.playEnemyAttackAnimation).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenCalledTimes(1);
        eventManager.clear();
    });

    it('playerDefeated 幂等：同步路径（checkMultiBattleEnd）与队尾结算双触发也不重复结算（重复 battle:defeat / 重复扣经验都不发生）', () => {
        const env = loadRealGame({ files: ['combatlogic.js'] });
        eventManager.clear();
        env.sandbox.eventManager = eventManager;
        const g = createGameInstance(env.Game);
        g.transientState = { battle: { inBattle: true, battleMode: 'multi' }, enemies: [{ name: 'A', hp: 10 }], enemy: { name: 'A', hp: 10, maxHp: 10, maxEnergy: 50 }, pets: [] };
        g.persistentState = { player: { hp: 0, maxHp: 100, energy: 0, maxEnergy: 100, exp: 1000 } };
        g.battleScene = {};
        g.showPlayerDefeatedAnimation = vi.fn();
        g.closeBattleModal = vi.fn();
        g.getActualStats = () => ({ maxHp: 100 });
        const cb = vi.fn(); eventManager.on('battle:defeat', cb);
        try {
            g.playerDefeated();
            g.playerDefeated();   // 第二次应被幂等守卫拦下
            expect(cb).toHaveBeenCalledTimes(1);
            expect(g.persistentState.player.exp).toBe(800);   // 只扣一次 20%（1000 → 800）
            expect(g.persistentState.player.hp).toBe(100);    // 结算仍完整执行（HP 回满）
        } finally {
            eventManager.clear();
        }
    });
});
