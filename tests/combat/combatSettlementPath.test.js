// ============================================================
// S8.4d 之后：L145 结算路径切换 TDD
// 「测镜像不测源码」病根（TODO 战斗引擎节）：CombatEngine 四个结算纯函数
// 有单元测试，但运行时 combatlogic 的同名 prototype 把它们覆盖，
// 跑的是没被测的那份。本轮：①先修引擎纯函数的三处语义漂移（红）；
// ②切路径（prototype 的数学核心改为调引擎）；③反向验证。
// 测试文件名惯例 = 被测源码名：本文件主测 CombatEngine.js 的 buff 结算
// 纯函数与 combatlogic.js 的接线，取名 combatSettlementPath.test.js。
// ============================================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

describe('CombatEngine.processBuffsAtTurnStart —— 语义对齐 prototype 版（切路径前置修复）', () => {
    // prototype 版（combatlogic.js，运行时真身）语义：
    //   ① skillCostReduce 多个 buff 取 Math.max（「避免无限叠加」注释）
    //   ② 最终 Math.min(0.9, ...) 防御性封顶
    // 切换前引擎 L1071 是赋值覆盖（两个该类型 buff → 静默取最后一个）、无封顶
    it('多个 skillCostReduce buff → 取 max（不是最后一个写入的）', () => {
        const ctx = {
            player: {
                buffs: [
                    { type: 'skillCostReduce', value: 0.5, turns: 3 },
                    { type: 'skillCostReduce', value: 0.3, turns: 2 },
                ],
            },
        };
        const r = CombatEngine.processBuffsAtTurnStart(ctx);
        expect(r.updatedPlayer.tempSkillCostReduce).toBe(0.5);
    });

    it('封顶：skillCostReduce 0.95 → 0.9（prototype 的防御性封顶）', () => {
        const ctx = { player: { buffs: [{ type: 'skillCostReduce', value: 0.95, turns: 1 }] } };
        const r = CombatEngine.processBuffsAtTurnStart(ctx);
        expect(r.updatedPlayer.tempSkillCostReduce).toBe(0.9);
    });
});

describe('CombatEngine.processBuffDecay —— 清临时加成对齐 prototype 版', () => {
    it('decay 后 4 项临时加成全部清零（含 tempAccuracyBonus）', () => {
        const ctx = {
            player: { hp: 50, maxHp: 100, energy: 3, maxEnergy: 100, exp: 100, tempAccuracyBonus: 30, buffs: [] },
            enemy: { name: '测试敌人', debuffs: [] },
        };
        const r = CombatEngine.processBuffDecay(ctx);
        expect(r.updatedPlayer.tempAccuracyBonus).toBe(0);
        expect(r.updatedPlayer.tempAttackBonus).toBe(0);
        expect(r.updatedPlayer.tempDefenseBonus).toBe(0);
        expect(r.updatedPlayer.tempSkillCostReduce).toBe(0);
    });

    it('turns 递减 + 到期过滤 + 事件（现状行为，回归锚）', () => {
        const ctx = {
            player: { hp: 50, maxHp: 100, buffs: [{ type: 'allStatsBonus', value: 0.2, turns: 1 }, { type: 'skillCostReduce', value: 0.3, turns: 3 }] },
            enemy: { name: '测试敌人', debuffs: [{ type: 'poison', turns: 2 }] },
        };
        const r = CombatEngine.processBuffDecay(ctx);
        expect(r.updatedPlayer.buffs).toHaveLength(1);            // turns:1 的到期移除
        expect(r.updatedPlayer.buffs[0].turns).toBe(2);           // 3-1
        expect(r.updatedEnemy.debuffs[0].turns).toBe(1);          // 2-1
        expect(r.logs.some(l => l.includes('效果已消失'))).toBe(true);
    });
});

describe('_calculateKillExp 语义进引擎（killExp 单一真相源）——切路径前置', () => {
    // prototype 版（combatlogic）：总等级取不到 → 退化旧公式（怪级×20）
    // 切换前引擎 calculateEnemyDefeat 还是 level × 20（无封顶）——多敌人路径
    // （combatlogic processAllEnemiesDefeated 在用）已经和单敌路径公式漂移
    it('引擎侧经验公式支持 totalLevel：同带 = 旧公式、越级封顶 1.5×', () => {
        // 怪级 3 ≥ 1.5×玩家级 1 → 封顶 1.5：floor(1×20×1.5×1.5) = 45（旧公式 90）
        const capped = CombatEngine.calculateEnemyDefeat({
            player: { exp: 0, hp: 50, maxHp: 100, energy: 0, maxEnergy: 100, resources: {}, totalLevel: 1 },
            enemy: { name: '怪', level: 3, expMultiplier: 1.5, isBoss: false, isElite: false, maxHp: 100, hp: 0 },
        });
        expect(capped.data.expGained).toBe(45);
        // 同带（怪级 = 1.2×玩家级）：不封顶 = 旧公式怪级×20：floor(100×20×1.2) = 2400
        const same = CombatEngine.calculateEnemyDefeat({
            player: { exp: 0, hp: 50, maxHp: 100, energy: 0, maxEnergy: 100, resources: {}, totalLevel: 100 },
            enemy: { name: '怪', level: 120, expMultiplier: 1, maxHp: 100, hp: 0 },
        });
        expect(same.data.expGained).toBe(2400);
        // 低级怪：floor(100×20×0.5) = 1000
        const low = CombatEngine.calculateEnemyDefeat({
            player: { exp: 0, hp: 50, maxHp: 100, energy: 0, maxEnergy: 100, resources: {}, totalLevel: 100 },
            enemy: { name: '怪', level: 50, expMultiplier: 1, maxHp: 100, hp: 0 },
        });
        expect(low.data.expGained).toBe(1000);
    });

    it('totalLevel 缺失（旧调用方）→ 退化旧公式怪级×20，行为不变', () => {
        const ctx = {
            player: { exp: 0, hp: 50, maxHp: 100, energy: 0, maxEnergy: 100, resources: {} },
            enemy: { name: '怪', level: 5, expMultiplier: 2, maxHp: 100, hp: 0 },
        };
        const r = CombatEngine.calculateEnemyDefeat(ctx);
        expect(r.data.expGained).toBe(200);                      // 5×20×2
    });
});

// ==================== 切路径接线（真实 combatlogic.js） ====================
describe('combatlogic 结算路径接线（真实源码）', () => {
    let env, g;
    beforeEach(() => {
        env = loadRealGame({ files: ['combatlogic.js'] });
        env.sandbox.CombatEngine = CombatEngine;                  // 沙箱全局引擎（同 combatlogic.test.js L1032 惯例）
        g = createGameInstance(env.Game);
        g.persistentState = { player: { hp: 50, maxHp: 100, energy: 0, maxEnergy: 100, exp: 0, buffs: [{ type: 'skillCostReduce', value: 0.95, turns: 3 }, { type: 'allStatsBonus', value: 0.2, turns: 1 }] } };
        g.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { name: '怪', hp: 10, maxHp: 100, debuffs: [{ type: 'poison', turns: 1 }] } };
        g.logs = []; g.addBattleLog = (s) => g.logs.push(s);
        g.combatEngine = CombatEngine;
    });

    it('processBuffsAtTurnStart 走引擎：spy 断言被调 + max/封顶语义生效', () => {
        const spy = vi.spyOn(CombatEngine, 'processBuffsAtTurnStart');
        g.processBuffsAtTurnStart();
        expect(spy).toHaveBeenCalledTimes(1);
        expect(g.persistentState.player.tempSkillCostReduce).toBe(0.9);   // 0.95 封顶
    });

    it('processBuffDecay 走引擎：buffs/debuffs 过滤 + 4 项清零 + 日志透传', () => {
        const spy = vi.spyOn(CombatEngine, 'processBuffDecay');
        g.processBuffDecay();
        expect(spy).toHaveBeenCalledTimes(1);
        expect(g.persistentState.player.buffs).toHaveLength(1);           // turns:1 的 allStatsBonus 到期
        expect(g.persistentState.player.buffs[0].type).toBe('skillCostReduce');
        expect(g.transientState.enemy.debuffs).toHaveLength(0);           // poison turns:1 到期
        expect(g.persistentState.player.tempSkillCostReduce).toBe(0);
        expect(g.logs.some(l => l.includes('效果已消失'))).toBe(true);
    });
});

// ==================== 反向验证（撤回切换必须红） ====================
describe('反向验证：撤回引擎路径 → 回退实现仍保语义；但 spy 证明正常路径走引擎', () => {
    it('无引擎（旧桩场景）→ 回退实现保留 max+封顶语义（撤回引擎路径后行为仍正确）', () => {
        const env2 = loadRealGame({ files: ['combatlogic.js'] });
        const g2 = createGameInstance(env2.Game);                 // 沙箱没挂 CombatEngine、game.combatEngine 未定义
        g2.persistentState = { player: { hp: 50, maxHp: 100, energy: 0, maxEnergy: 100, exp: 0, buffs: [{ type: 'skillCostReduce', value: 0.95, turns: 3 }] } };
        g2.transientState = { battle: { inBattle: true, battleMode: 'single' }, enemy: { name: '怪', hp: 10, maxHp: 100, debuffs: [] } };
        g2.logs = []; g2.addBattleLog = (s) => g2.logs.push(s);
        g2.combatEngine = undefined;
        g2.processBuffsAtTurnStart();
        expect(g2.persistentState.player.tempSkillCostReduce).toBe(0.9);
    });
});
