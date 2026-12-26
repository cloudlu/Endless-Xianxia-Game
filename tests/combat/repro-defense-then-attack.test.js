// 复现 + 回归锁：防御技能 → 攻击技能，攻击技能声音不播（用户 report 2026-12-26）
//
// 根因：敌人反击动画 playEnemyAttackAnimation 复用玩家的 isAttacking 动画锁（600ms 窗口）→
// 玩家随后点攻击技能撞进窗口，被 _useSkillImpl 的连点守卫（cc39112）在 battle:skill 事件
// 发出之前静默吞掉（无声 / 无伤害 / 无日志）。防御技能没有动画锁照常能用，给了「轮到我了」
// 的手感，接着出招必撞窗口 → 必现。
//
// 修复：battle2d.js 敌人动画改用独立锁 isEnemyActing。
// 本文件锁三件事：
//   ① 逻辑层契约：反击动画窗口（isAttacking=false）内攻击技能照常发 battle:skill；
//   ② 表现层契约：playEnemyAttackAnimation 置/复位 isEnemyActing、不碰 isAttacking；
//   ③ 音频层契约：防御→攻击序列真实跑 AudioManager，skill-sfx-2 → skill-sfx-1 都被 playSound。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import { loadBattle2d, mkGame, seedArt, setupScene } from '../utils/loadBattle2d.js';
import { eventManager } from '../../src/core/EventManager.js';
import { EventManager } from '../../src/core/EventManager.js';
import { AudioManager } from '../../src/audio/AudioManager.js';

describe('复现：防御后攻击技能声音不播（isEnemyActing 独立锁）', () => {
  beforeEach(() => { eventManager.clear(); });
  afterEach(() => { eventManager.clear(); });

  // 防御+攻击双技能实例（铁布衫 cast-aura + 蓄力击 projectile）
  function mkBothSkillsGame(env) {
    const g = createGameInstance(env.Game);
    const enemy = { id: 'wolf', name: '狼', hp: 100, maxHp: 100 };
    g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy, pets: [] };
    g.persistentState = { player: { energy: 50, maxEnergy: 100, hp: 50, maxHp: 100, skills: { equipped: { defense: 'iron_shirt', attack: 'power_strike' }, levels: { iron_shirt: 1, power_strike: 2 } }, buffs: [] } };
    g.metadata = { realmSkills: [
      { id: 'iron_shirt', type: 'defense', baseDisplayName: '铁布衫', baseImageId: 2, levels: [{ name: 'L1', energyCost: 10, defenseBonus: 0.5 }] },
      { id: 'power_strike', type: 'attack', baseDisplayName: '蓄力击', baseImageId: 1, levels: [{ name: 'L1', energyCost: 10 }, { name: 'L2', energyCost: 20, damageMultiplier: 1.5 }] },
    ] };
    g.getSkillCostReduce = () => 0;
    g.getSkillElementType = () => 'metal';
    g._beginCombatTurn = vi.fn();
    g.buildCombatContext = vi.fn(() => ({}));
    g.combatEngine = {
      calculateSkillDamage: vi.fn(() => ({
        success: true,
        data: { hit: true, damage: 30, isCrit: false, isLuckyStrike: false, critResult: {} },
        updatedEnemy: { hp: 70 },
        updatedPlayer: { energy: 30 },
        logs: [], events: [],
      })),
      calculateSupportSkill: vi.fn(() => ({
        success: true,
        data: { effects: [{ kind: 'defense' }] },
        updatedPlayer: { energy: 40, defenseActive: true, defenseBonusValue: 0.5 },
        logs: ['获得防御'],
        events: [{ type: 'battle:defense', data: {} }],
      })),
    };
    g.combatContextBuilder = {};
    g.battleScene = { isAttacking: false, player: { position: { clone() { return { x: 0, y: 0 }; } } }, enemy: { position: { clone() { return { x: 1, y: 0 }; } } } };
    g.showDamage = vi.fn(); g.showEnergyChange = vi.fn(); g.createHealEffect = vi.fn();
    g.createDodgeEffect = vi.fn(); g.createDefenseEffect = vi.fn(); g.removeDefenseEffect = vi.fn();
    g.playDefenseAnimation = vi.fn((cb) => cb());
    g.playCastAnimation = vi.fn(() => true);
    g.addBattleLog = vi.fn();
    g.updateHealthBars = vi.fn();
    g.createSkillChargeEffect = vi.fn(); g.lightFlash = vi.fn(); g.createSkillBurstEffect = vi.fn();
    g.playEnemyHitAnimation = vi.fn(); g.showDodge = vi.fn();
    g.cameraShake = vi.fn(); g.createCriticalHitEffect = vi.fn(); g.createKillEffect = vi.fn();
    g.triggerEnemyCounterattack = vi.fn();
    g.playSkillAnimationByMotion = vi.fn((motion, fx, lucky, color, hit, end) => { g._hitCb = hit; g._endCb = end; });
    return g;
  }

  it('① 逻辑层：防御→攻击同实例切换，两个 battle:skill 都发', () => {
    const env = loadRealGame({ files: ['combatlogic.js'] });
    env.sandbox.eventManager = eventManager;
    const g = mkBothSkillsGame(env);
    const skillSpy = vi.fn();
    eventManager.on('battle:skill', skillSpy);

    g.useSkill('defense');
    g.useSkill('attack');
    expect(skillSpy).toHaveBeenCalledTimes(2);
    // loadRealGame 沙箱加载了真实 SkillFx 表 → soundId = skill-sfx-<imageId>（和真机一致）
    expect(skillSpy.mock.calls[0][0].data.soundId).toBe('skill-sfx-2');    // 铁布衫 baseImageId 2
    expect(skillSpy.mock.calls[1][0].data.soundId).toBe('skill-sfx-1');    // 蓄力击 baseImageId 1
    expect(g._hitCb).toBeTypeOf('function');
  });

  it('② 表现层：敌人反击动画置/复位 isEnemyActing，不碰 isAttacking', async () => {
    const env = loadBattle2d({ frameMs: 0 });
    seedArt(env);
    const game = mkGame(env.Game);
    const { b3d } = await setupScene(env, game);
    env.sandbox.__rafQueue.length = 0;
    const T0 = env.clock.now;
    const frame = () => { env.clock.now += 50; env.sandbox.__rafQueue.splice(0).forEach(cb => cb()); game._b2dTick(b3d); };

    const hit = vi.fn(), end = vi.fn();
    game.playEnemyAttackAnimation(hit, end);
    expect(b3d.isEnemyActing).toBe(true);
    expect(b3d.isAttacking).toBe(false);
    for (let i = 0; i < 14; i++) frame();
    expect(hit).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
    expect(b3d.isEnemyActing).toBe(false);
  });

  it('③ 音频层：防御→攻击序列真实跑 AudioManager，两个 soundId 都被 playSound', () => {
    // 假 AudioSystem：记录 playSound
    const plays = [];
    const mockGame = { audioSystem: { playSound: (...a) => plays.push(a), playSkillSound: vi.fn(), stopBattleMusic: vi.fn() }, _user: { gender: '男' } };
    const em = new EventManager();
    const am = new AudioManager(mockGame);
    am.init(em);

    // 模拟 combatlogic 真实 payload（防御=铁布衫 skill-sfx-2 / 攻击=重击 skill-sfx-1，沙箱无 SkillFx 时手填）
    em.emit('battle:skill', {
      skillType: 'defense', skillId: 'iron_shirt', skillName: '铁布衫', energyCost: 10,
      soundUrl: null, imageId: 2, soundId: 'skill-sfx-2', motion: 'cast-aura',
      voice: true, voiceLine: '铁布衫。', voiceKey: 'skill-2', manual: true,
      skillTreeType: 'defense', skillElement: 'metal', timestamp: Date.now(),
    });
    em.emit('battle:skill', {
      skillType: 'attack', skillId: 'power_strike', skillName: '蓄力击', energyCost: 20,
      soundUrl: null, imageId: 1, soundId: 'skill-sfx-1', motion: 'projectile',
      voice: true, voiceLine: '重击！', voiceKey: 'skill-1', manual: true,
      skillTreeType: 'attack', skillElement: 'fire', timestamp: Date.now(),
    });

    const ids = plays.map(p => p[0]);
    expect(ids).toContain('skill-sfx-2');
    expect(ids).toContain('skill-sfx-1');
    am.destroy();
  });
});
