/**
 * AutoBattlePolicy 技能档位 TDD 红测试
 *
 * 设计（TODO「智能技能选择 AI」剩余部分）：
 *   策略层重构已落地（Policy/Controller），但战斗内 decide() 只普攻不放技能。
 *   本轮给 decide() 加「技能档位」：颜色匹配后，从装备技能里选出
 *   「冷却归零 + 灵力够 + 值得放」的一个，返回 action:'skill'；
 *   技能不可用时 fallback 普攻（现有行为逐位保留）。
 *
 * 契约兼容：decide() 现有三字段（shouldAttack/enemyColor/reason）不变，
 * 新增 action（缺省 'attack'）+ skillType。Controller 按 action 分发。
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { AutoBattlePolicy } from '../../src/combat/AutoBattlePolicy.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

beforeAll(() => { globalThis.EnemyThreatTiers = globalThis.EnemyThreatTiers || {}; });

const defaultSettings = () => ({
    enabled: true,
    targetColors: ['green', 'yellow', 'red'],
    useSkills: true,                       // 新开关：自动战斗放技能（默认开）
});
const playerStats = { attack: 20, defense: 10, maxHp: 100 };

// 组装 decide 的输入（默认：普攻可通过的一切条件 + 可用技能包）
const decide = (overrides = {}) => AutoBattlePolicy.decide({
    inBattle: true,
    enemy: { attack: 5, defense: 0, maxHp: 0, isBoss: false, isElite: false },
    playerStats,
    energy: 50,
    settings: defaultSettings(),
    ...overrides,
});

// 可用技能包：attack 槽伤害技（冷却 2、耗 14）、defense 槽 buff 技（耗 8）、
// recovery 槽治疗技（耗 10）。都冷却归零、灵力都够。
const readySkills = (overrides = {}) => ({
    attack:    { id: 'powerStrike', name: '重击', damageMultiplier: 2.5, energyCost: 14, cooldown: 2, cooldownLeft: 0 },
    defense:   { id: 'ironShell',   name: '铁甲', energyCost: 8,  cooldown: 0, cooldownLeft: 0 },
    recovery:  { id: 'healWave',    name: '回春', energyCost: 10, cooldown: 0, cooldownLeft: 0, healMultiplier: 0.3 },
    special:   null,
    ...overrides,
});

describe('AutoBattlePolicy.decide 技能档位（新增，向后兼容）', () => {
    it('无技能输入（旧调用方不传 skills）→ 行为与旧版逐位一致（action 缺省 attack）', () => {
        const r = decide({ skills: undefined });
        expect(r.shouldAttack).toBe(true);
        expect(r.enemyColor).toBe('green');
        expect(r.reason).toBe('target-matched');
        expect(r.action).toBe('attack');
        expect(r.skillType).toBeUndefined();
    });

    it('useSkills 开关关闭 → 只普攻（action attack）', () => {
        const s = defaultSettings(); s.useSkills = false;
        const r = decide({ settings: s, skills: readySkills() });
        expect(r.action).toBe('attack');
    });

    it('attack 槽伤害技可用 → 优先放伤害技（action skill, skillType attack）', () => {
        const r = decide({ skills: readySkills() });
        expect(r.action).toBe('skill');
        expect(r.shouldAttack).toBe(true);                 // 兼容字段：放技能也是「出手」
        expect(r.skillType).toBe('attack');
        expect(r.reason).toBe('skill-ready');
    });

    it('伤害技冷却中 → 放辅助技（defense buff 可用时选 defense）', () => {
        const r = decide({ skills: readySkills({ attack: { id: 'powerStrike', name: '重击', damageMultiplier: 2.5, energyCost: 14, cooldown: 2, cooldownLeft: 2 } }) });
        expect(r.action).toBe('skill');
        expect(r.skillType).toBe('defense');
    });

    it('伤害技冷却中、辅助技也在冷却 → fallback 普攻', () => {
        const r = decide({
            skills: readySkills({
                attack: { id: 'powerStrike', damageMultiplier: 2.5, energyCost: 14, cooldown: 2, cooldownLeft: 2 },
                defense: { id: 'ironShell', energyCost: 8, cooldown: 0, cooldownLeft: 1 },
                recovery: { id: 'healWave', energyCost: 10, cooldown: 0, cooldownLeft: 3 },
            }),
        });
        expect(r.action).toBe('attack');
        expect(r.reason).toBe('target-matched');
    });

    it('灵力不够放任何技能（但够普攻 10）→ 普攻兜底', () => {
        const r = decide({
            energy: 12,
            skills: readySkills({
                attack: { id: 'powerStrike', damageMultiplier: 2.5, energyCost: 20, cooldown: 2, cooldownLeft: 0 },
                defense: { id: 'ironShell', energyCost: 30, cooldown: 0, cooldownLeft: 0 },
                recovery: { id: 'healWave', energyCost: 25, cooldown: 0, cooldownLeft: 0 },
            }),
        });
        expect(r.action).toBe('attack');
    });

    it('recover 技：hp 满时不放（浪费），hp < 70% 才放', () => {
        // hp 满（100/100）：recovery 被跳过
        const full = decide({ skills: readySkills({ attack: null }) });
        expect(full.skillType).not.toBe('recovery');
        // 掉血（hp 50/100 = 50%）：attack 槽空、defense 槽冷却中 → 放 recovery
        const hurt = decide({
            playerHpRatio: 0.5,
            skills: readySkills({ attack: null, defense: { id: 'ironShell', energyCost: 8, cooldown: 0, cooldownLeft: 2 } }),
        });
        expect(hurt.action).toBe('skill');
        expect(hurt.skillType).toBe('recovery');
    });

    it('冷却字段缺失的技能（旧数据）→ 视为冷却归零可用', () => {
        const r = decide({ skills: readySkills({ attack: { id: 'basic', damageMultiplier: 1.8, energyCost: 12 } }) });
        expect(r.action).toBe('skill');
        expect(r.skillType).toBe('attack');
    });
});

describe('AutoBattleController 技能执行分发（真实源码接线）', () => {
    // Controller 源码裸引用 AutoBattlePolicy 全局（经典脚本顺序注入）——ESM 直 import 沙箱里
    // 没有该绑定（ReferenceError），必须像 AutoBattleController.test.js 一样用 loadRealGame
    // 把两个文件装进同一 vm 上下文。桩走真实 _autoBattleSkillSnapshot（端到端：快照 → Policy → 分发）
    const FILES = ['src/combat/AutoBattlePolicy.js', 'src/combat/AutoBattleController.js', 'combatlogic.js'];

    const mkGame = (env, { withSkills }) => {
        const G = env.Game;
        const g = Object.create(G.prototype);
        g.persistentState = {
            player: {
                hp: 100, maxHp: 100, energy: 50,
                skills: withSkills ? {
                    equipped: { attack: 'powerStrike' },
                    levels: { powerStrike: 1 },
                } : {},
            },
            settings: { autoBattleSettings: defaultSettings() },
        };
        g.transientState = {
            battle: { inBattle: true, battleMode: 'single', selectedTargetIndex: 0, skillCooldowns: {} },
            enemy: { name: '怪', attack: 5, defense: 0, maxHp: 100, hp: 100 },
        };
        g.metadata = { realmSkills: withSkills ? [{
            id: 'powerStrike', baseDisplayName: '重击',
            levels: [{ name: '重击', damageMultiplier: 2.5, energyCost: 14, cooldown: 2 }],
        }] : [] };
        g.getActualStats = vi.fn(() => ({ attack: 20, defense: 10, maxHp: 100 }));
        g.attackEnemy = vi.fn();
        g.useSkill = vi.fn();
        g._isSingleEnemyDefeated = vi.fn(() => false);
        g.getSkillCostReduce = vi.fn(() => 0);
        return g;
    };

    it('伤害技可用 → tick 调 game.useSkill(attack, {manual:false})，不普攻（不朗读：每秒一拍 TTS 会刷屏）', () => {
        const env = loadRealGame({ files: FILES });
        const g = mkGame(env, { withSkills: true });
        const c = new env.sandbox.AutoBattleController(g);
        const d = c.tick();
        expect(g.useSkill).toHaveBeenCalledWith('attack', { manual: false });
        expect(g.attackEnemy).not.toHaveBeenCalled();
        expect(d.action).toBe('skill');
        expect(d.skillType).toBe('attack');
    });

    it('没有装备技能 → 照旧普攻（fallback 行为不变）', () => {
        const env = loadRealGame({ files: FILES });
        const g = mkGame(env, { withSkills: false });
        const c = new env.sandbox.AutoBattleController(g);
        const d = c.tick();
        expect(g.attackEnemy).toHaveBeenCalledTimes(1);
        expect(g.useSkill).not.toHaveBeenCalled();
        expect(d.action).toBe('attack');
    });
});
