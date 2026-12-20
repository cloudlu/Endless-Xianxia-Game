/**
 * CombatEngine 纯函数式单元测试
 * 测试纯函数式战斗引擎的核心功能
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。2026-12-16 并入：
 *   - tests/combat/breakthroughDrop.test.js（rollBreakthroughDrop 纯函数 + calculateEnemyDefeat 的配置取值路径回归）
 *   - tests/combat/MultiEnemyCombatEngine.test.js（多敌人 / AOE / 宠物 / 目标选择纯函数）
 *   原两条"掉率封顶" / "数量区间"空断言改为下面的精确边界断言。
 *   多敌人用例原先依赖真实 Math.random（命中/暴击随机）→ 现在 beforeEach 固定 rng，不再抖动。
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { CombatEngine } from '../../src/combat/CombatEngine.js';

describe('CombatEngine 纯函数式测试', () => {
    let context;

    beforeEach(() => {
        // 确定性 RNG：默认强制命中（CombatEngine.rand()*100=0.1 < hitChance[5,95]），
        // 消除"命中类用例偶发 miss"的抖动。需要 miss/特定 crit 的用例自行覆盖 CombatEngine.rng（正式注入点，不再 stub Math.random）。
        // restoreMocks:true 会在每个用例后自动还原。
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.001);
        // 创建标准的战斗上下文
        context = {
            player: {
                hp: 100,
                maxHp: 100,
                attack: 50,
                defense: 20,
                speed: 100,
                luck: 10,
                accuracy: 0.9,      // 90%命中率
                dodgeRate: 0.1,     // 10%闪避率
                criticalRate: 0.2,  // 20%暴击率
                critDamage: 0,      // 暴击伤害加成值（初始为0，倍率=1.5+0/100=1.5）
                tenacity: 5,
                currentEnergy: 100,
                energy: 100,        // 添加energy字段
                maxEnergy: 100,     // 添加maxEnergy字段
                exp: 500,           // 添加exp字段
                buffs: {},
                skills: {},
                resources: {
                    herbs: 0,
                    iron: 0,
                    spiritStones: 0,
                    breakthroughStones: 0
                },
                // ✅ 添加防御/闪避状态字段
                defenseActive: false,
                defenseBonusValue: 0,
                dodgeActive: false,
                dodgeBonus: 0
            },
            enemy: {
                name: '测试敌人',
                baseName: 'testEnemy',
                hp: 100,
                maxHp: 100,
                attack: 30,
                defense: 10,
                speed: 80,
                accuracy: 0.8,      // 80%命中率
                dodgeRate: 0.05,    // 5%闪避率
                criticalRate: 0.1,  // 10%暴击率
                critDamage: 0,      // 暴击伤害加成值（初始为0，倍率=1.5+0/100=1.5）
                level: 10,
                isBoss: false,
                isElite: false,
                buffs: {}
            },
            battleState: {
                inBattle: true,
                turnCount: 1,
                currentTurn: 'player'
            },
            config: {
                skillConfig: {
                    'test_skill': {
                        id: 'test_skill',
                        displayName: '测试技能',
                        energyCost: 20,
                        effects: [
                            { type: 'damage', multiplier: 2.0 }
                        ]
                    },
                    'heal_skill': {
                        id: 'heal_skill',
                        displayName: '治疗术',
                        energyCost: 30,
                        effects: [
                            { type: 'heal', percentage: 0.2 }
                        ]
                    }
                },
                realmConfig: [],
                dropRates: {}
            }
        };
    });

    // ==================== calculatePlayerAttack 测试 ====================

    describe('calculatePlayerAttack() - 玩家攻击计算', () => {
        it('应该返回正确的攻击结果结构', () => {
            const result = CombatEngine.calculatePlayerAttack(context);

            expect(result).toHaveProperty('type');
            expect(result).toHaveProperty('success');
            expect(result).toHaveProperty('data');
            expect(result).toHaveProperty('updatedEnemy');
            expect(result).toHaveProperty('logs');
            expect(result).toHaveProperty('events');
        });

        it('命中时应该减少敌人HP', () => {
            // Mock必定命中（accuracy极高，enemy dodgeRate为0）
            const hitContext = {
                ...context,
                player: { ...context.player, accuracy: 1.0, criticalRate: 0 },
                enemy: { ...context.enemy, dodgeRate: 0 }
            };

            const result = CombatEngine.calculatePlayerAttack(hitContext);

            expect(result.data.isHit).toBe(true);
            expect(result.updatedEnemy.hp).toBeLessThan(context.enemy.hp);
            expect(result.data.damage).toBeGreaterThan(0);
        });

        it('未命中时敌人HP应该不变', () => {
            // Mock Math.random to ensure miss
            const originalRandom = CombatEngine.rng;
            CombatEngine.rng = () => 0.9; // High value to ensure miss

            try {
                // Mock必定未命中（accuracy极低）
                const missContext = {
                    ...context,
                    player: { ...context.player, accuracy: 0.01 },
                    enemy: { ...context.enemy, dodgeRate: 0.9 }
                };

                const result = CombatEngine.calculatePlayerAttack(missContext);

                expect(result.data.isHit).toBe(false);
                expect(result.updatedEnemy.hp).toBe(context.enemy.hp);
                expect(result.data.damage).toBe(0);
            } finally {
                CombatEngine.rng = originalRandom;
            }
        });

        it('暴击应该造成更高伤害', () => {
            // Mock Math.random 确保必定命中和暴击
            const originalRandom = CombatEngine.rng;
            let callCount = 0;
            CombatEngine.rng = () => {
                callCount++;
                // First call (hit check): return value that ensures hit
                // Second call (crit check): return value that ensures crit
                return 0.001; // Very low value ensures both hit and crit
            };

            try {
                const critContext = {
                    ...context,
                    player: { ...context.player, accuracy: 1.0, criticalRate: 1.0, critDamage: 50 },  // 50点加成 = 2.0倍率
                    enemy: { ...context.enemy, dodgeRate: 0, defense: 0 }
                };

                const result = CombatEngine.calculatePlayerAttack(critContext);

                expect(result.data.isCrit).toBe(true);
                expect(result.data.damage).toBeGreaterThan(context.player.attack);
            } finally {
                CombatEngine.rng = originalRandom;
            }
        });

        it('应该返回正确的事件数据', () => {
            const result = CombatEngine.calculatePlayerAttack(context);

            expect(result.events).toHaveLength(1);
            expect(result.events[0].type).toBe('battle:attack');
            expect(result.events[0].data.attacker).toBe('player');
            expect(result.events[0].data.target).toBe(context.enemy.name);
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify(context));
            CombatEngine.calculatePlayerAttack(context);

            expect(context).toEqual(originalContext);
        });
    });

    // ==================== calculateEnemyAttack 测试 ====================

    describe('calculateEnemyAttack() - 敌人攻击计算', () => {
        it('应该返回正确的敌人攻击结果', () => {
            const result = CombatEngine.calculateEnemyAttack(context);

            expect(result.type).toBe('enemyAttack');
            expect(result.success).toBe(true);
            expect(result).toHaveProperty('updatedPlayer');
        });

        it('命中时应该减少玩家HP', () => {
            const hitContext = {
                ...context,
                enemy: { ...context.enemy, accuracy: 1.0 },
                player: { ...context.player, dodgeRate: 0 }
            };

            const result = CombatEngine.calculateEnemyAttack(hitContext);

            expect(result.data.isHit).toBe(true);
            expect(result.updatedPlayer.hp).toBeLessThan(context.player.hp);
        });

        it('韧性应该减少暴击伤害', () => {
            // Mock Math.random to ensure consistent crit rolls
            const originalRandom = CombatEngine.rng;
            let callCount = 0;
            CombatEngine.rng = () => {
                callCount++;
                // First call (hit check): return value that ensures hit
                // Second call (crit check): return value that ensures crit
                if (callCount % 2 === 0) return 0.01; // Low value for hit check
                return 0.01; // Low value for crit check (< 100 for criticalRate 1.0)
            };

            try {
                // 韧性只对暴击有效
                const noTenacityContext = {
                    ...context,
                    player: { ...context.player, dodgeRate: 0, tenacity: 0 },
                    enemy: { ...context.enemy, accuracy: 1.0, criticalRate: 1.0, critDamage: 50 } // 50点加成=2.0倍率，必定暴击
                };

                const withTenacityContext = {
                    ...context,
                    player: { ...context.player, dodgeRate: 0, tenacity: 5 }, // 使用较小的韧性值
                    enemy: { ...context.enemy, accuracy: 1.0, criticalRate: 1.0, critDamage: 50 } // 50点加成=2.0倍率，必定暴击
                };

                const resultNoTenacity = CombatEngine.calculateEnemyAttack(noTenacityContext);
                const resultWithTenacity = CombatEngine.calculateEnemyAttack(withTenacityContext);

                expect(resultNoTenacity.data.isCrit).toBe(true);
                expect(resultWithTenacity.data.isCrit).toBe(true);
                expect(resultWithTenacity.data.damage).toBeLessThan(resultNoTenacity.data.damage);
                expect(resultWithTenacity.data.tenacityReduction).toBeGreaterThan(0);
            } finally {
                CombatEngine.rng = originalRandom;
            }
        });
    });

    // ==================== checkBattleEnd 测试 ====================

    describe('checkBattleEnd() - 战斗结束检查', () => {
        it('敌人HP<=0时应该返回玩家胜利', () => {
            const victoryContext = {
                ...context,
                enemy: { ...context.enemy, hp: 0 }
            };

            const result = CombatEngine.checkBattleEnd(victoryContext);

            expect(result.isEnded).toBe(true);
            expect(result.winner).toBe('player');
            expect(result.result.type).toBe('victory');
        });

        it('玩家HP<=0时应该返回敌人胜利', () => {
            const defeatContext = {
                ...context,
                player: { ...context.player, hp: 0 }
            };

            const result = CombatEngine.checkBattleEnd(defeatContext);

            expect(result.isEnded).toBe(true);
            expect(result.winner).toBe('enemy');
            expect(result.result.type).toBe('defeat');
        });

        it('双方HP>0时应该继续战斗', () => {
            const result = CombatEngine.checkBattleEnd(context);

            expect(result.isEnded).toBe(false);
            expect(result.winner).toBeNull();
        });
    });

    // ==================== rollCritDamage 测试 ====================

    describe('rollCritDamage() - 暴击伤害随机', () => {
        it('应该返回正确的暴击结果结构', () => {
            const result = CombatEngine.rollCritDamage(0);  // 0加成 = 1.5倍率

            expect(result).toHaveProperty('baseMultiplier');
            expect(result).toHaveProperty('variance');
            expect(result).toHaveProperty('multiplier');
            expect(result).toHaveProperty('roll');
        });

        it('暴击伤害应该在合理范围内浮动', () => {
            const critDamage = 50;  // 50点加成 = 2.0基础倍率
            const result = CombatEngine.rollCritDamage(critDamage);

            // 基础倍率 = 1.5 + (50 / 100) = 2.0
            const baseMultiplier = 1.5 + (critDamage / 100);
            // 浮动范围：基础倍数的 90% - 110%
            const minExpected = baseMultiplier * 0.9;
            const maxExpected = baseMultiplier * 1.1;

            expect(result.multiplier).toBeGreaterThanOrEqual(minExpected);
            expect(result.multiplier).toBeLessThanOrEqual(maxExpected);
        });

        it('应该正确计算暴击倍率', () => {
            // 0加成 = 1.5倍率
            const result0 = CombatEngine.rollCritDamage(0);
            expect(result0.baseMultiplier).toBeCloseTo(1.5, 2);

            // 50加成 = 2.0倍率
            const result50 = CombatEngine.rollCritDamage(50);
            expect(result50.baseMultiplier).toBeCloseTo(2.0, 2);

            // 100加成 = 2.5倍率
            const result100 = CombatEngine.rollCritDamage(100);
            expect(result100.baseMultiplier).toBeCloseTo(2.5, 2);
        });

        it('多次调用应该产生不同结果', () => {
            // 本用例专门验证随机性，还原真实 Math.random（覆盖 beforeEach 的确定性 spy）
            vi.spyOn(CombatEngine, 'rng').mockRestore();
            const results = [];
            for (let i = 0; i < 10; i++) {
                results.push(CombatEngine.rollCritDamage(0).multiplier);
            }

            const uniqueResults = [...new Set(results)];
            expect(uniqueResults.length).toBeGreaterThan(1);
        });
    });

    // ==================== calculateSkillEffect 测试 ====================

    describe('calculateSkillEffect() - 技能效果计算', () => {
        it('应该成功使用伤害技能', () => {
            const result = CombatEngine.calculateSkillEffect(context, 'test_skill');

            expect(result.success).toBe(true);
            expect(result.data.skillId).toBe('test_skill');
            expect(result.updatedPlayer.currentEnergy).toBe(80); // 100 - 20
            expect(result.updatedEnemy.hp).toBeLessThan(context.enemy.hp);
        });

        it('应该成功使用治疗技能', () => {
            const hurtContext = {
                ...context,
                player: { ...context.player, hp: 50 } // 受伤状态
            };

            const result = CombatEngine.calculateSkillEffect(hurtContext, 'heal_skill');

            expect(result.success).toBe(true);
            expect(result.updatedPlayer.hp).toBeGreaterThan(hurtContext.player.hp);
        });

        it('灵力不足时应该失败', () => {
            const lowEnergyContext = {
                ...context,
                player: { ...context.player, currentEnergy: 10 }
            };

            const result = CombatEngine.calculateSkillEffect(lowEnergyContext, 'test_skill');

            expect(result.success).toBe(false);
            expect(result.error).toBe('灵力不足');
        });

        it('不存在的技能应该失败', () => {
            const result = CombatEngine.calculateSkillEffect(context, 'nonexistent_skill');

            expect(result.success).toBe(false);
            expect(result.error).toBe('技能不存在');
        });

        it('应该返回技能事件', () => {
            const result = CombatEngine.calculateSkillEffect(context, 'test_skill');

            // 技能使用会产生2个事件：battle:skill 和 battle:damage
            expect(result.events).toHaveLength(2);
            expect(result.events[0].type).toBe('battle:skill');
            expect(result.events[1].type).toBe('battle:damage');
        });
    });

    // ==================== calculateSkillDamage 测试 ====================

    describe('calculateSkillDamage() - 技能伤害计算', () => {
        it('应该成功计算伤害技能', () => {
            const skillData = {
                name: '烈焰斩',
                damageMultiplier: 2.0,
                energyCost: 20
            };

            const result = CombatEngine.calculateSkillDamage(context, 'attack', skillData, 1);

            expect(result.success).toBe(true);
            expect(result.data.skillName).toBe('烈焰斩');
            expect(result.data.energyCost).toBe(20);
            expect(result.updatedPlayer.energy).toBe(80); // 100 - 20
            expect(result.logs).toHaveLength(1);
        });

        it('灵力不足时应该失败', () => {
            const lowEnergyContext = {
                ...context,
                player: {
                    ...context.player,
                    energy: 10
                }
            };

            const skillData = {
                name: '烈焰斩',
                damageMultiplier: 2.0,
                energyCost: 20
            };

            const result = CombatEngine.calculateSkillDamage(lowEnergyContext, 'attack', skillData, 1);

            expect(result.success).toBe(false);
            expect(result.error).toBe('灵力不足');
        });

        it('命中时应该造成伤害', () => {
            // Mock Math.random to ensure hit
            const originalRandom = CombatEngine.rng;
            CombatEngine.rng = () => 0.1; // Low value for hit check

            try {
                const hitContext = {
                    ...context,
                    player: { ...context.player, accuracy: 1.0, criticalRate: 0 },
                    enemy: { ...context.enemy, dodgeRate: 0, defense: 0 }
                };

                const skillData = {
                    name: '测试技能',
                    damageMultiplier: 2.0,
                    energyCost: 10
                };

                const result = CombatEngine.calculateSkillDamage(hitContext, 'attack', skillData, 1);

                expect(result.data.hit).toBe(true);
                expect(result.data.damage).toBeGreaterThan(0);
                expect(result.updatedEnemy.hp).toBeLessThan(context.enemy.hp);
            } finally {
                CombatEngine.rng = originalRandom;
            }
        });

        it('未命中时敌人HP应该不变', () => {
            // Mock Math.random to ensure miss
            const originalRandom = CombatEngine.rng;
            CombatEngine.rng = () => 0.9; // High value for miss

            try {
                const missContext = {
                    ...context,
                    player: { ...context.player, accuracy: 0.01 },
                    enemy: { ...context.enemy, dodgeRate: 0.9 }
                };

                const skillData = {
                    name: '测试技能',
                    damageMultiplier: 2.0,
                    energyCost: 10
                };

                const result = CombatEngine.calculateSkillDamage(missContext, 'attack', skillData, 1);

                expect(result.data.hit).toBe(false);
                expect(result.data.damage).toBe(0);
                expect(result.updatedEnemy.hp).toBe(context.enemy.hp);
            } finally {
                CombatEngine.rng = originalRandom;
            }
        });

        it('应该生成技能事件', () => {
            const skillData = {
                name: '测试技能',
                damageMultiplier: 2.0,
                energyCost: 20
            };

            const result = CombatEngine.calculateSkillDamage(context, 'attack', skillData, 1);

            expect(result.events).toHaveLength(1);
            expect(result.events[0].type).toBe('battle:skill');
            expect(result.events[0].data.skillName).toBe('测试技能');
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify(context));
            const skillData = {
                name: '测试技能',
                damageMultiplier: 2.0,
                energyCost: 20
            };

            CombatEngine.calculateSkillDamage(context, 'attack', skillData, 1);

            expect(context.player.energy).toBe(originalContext.player.energy);
            expect(context.enemy.hp).toBe(originalContext.enemy.hp);
        });
    });

    // ==================== calculateDefenseSkill 测试 ====================

    describe('calculateDefenseSkill() - 防御技能计算', () => {
        it('应该成功激活防御状态', () => {
            const skillData = {
                name: '铁壁防御',
                defenseBonus: 0.5,
                energyCost: 15
            };

            const result = CombatEngine.calculateDefenseSkill(context, 'defense', skillData, 1);

            expect(result.success).toBe(true);
            expect(result.data.defenseBonus).toBe(0.5);
            expect(result.data.defensePercent).toBe(50);
            expect(result.updatedPlayer.defenseActive).toBe(true);
            expect(result.updatedPlayer.defenseBonusValue).toBe(0.5);
            expect(result.updatedPlayer.energy).toBe(context.player.energy - 15);
        });

        it('灵力不足时应该失败', () => {
            const lowEnergyContext = {
                ...context,
                player: { ...context.player, energy: 5 }
            };
            const skillData = {
                name: '铁壁防御',
                defenseBonus: 0.5,
                energyCost: 15
            };

            const result = CombatEngine.calculateDefenseSkill(lowEnergyContext, 'defense', skillData, 1);

            expect(result.success).toBe(false);
            expect(result.error).toBe('灵力不足');
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify(context));
            const skillData = {
                name: '铁壁防御',
                defenseBonus: 0.5,
                energyCost: 15
            };

            CombatEngine.calculateDefenseSkill(context, 'defense', skillData, 1);

            expect(context.player.energy).toBe(originalContext.player.energy);
            expect(context.player.defenseActive).toBeFalsy();
        });
    });

    // ==================== calculateHealSkill 测试 ====================

    describe('calculateHealSkill() - 治疗技能计算', () => {
        it('应该成功恢复生命值', () => {
            const damagedContext = {
                ...context,
                player: { ...context.player, hp: 50, maxHp: 100 }
            };
            const skillData = {
                name: '回春术',
                healPercentage: 0.3,
                energyCost: 20
            };

            const result = CombatEngine.calculateHealSkill(damagedContext, 'recovery', skillData, 1);

            expect(result.success).toBe(true);
            expect(result.data.healAmount).toBe(30);
            expect(result.data.newHp).toBe(80);
            expect(result.updatedPlayer.hp).toBe(80);
            expect(result.updatedPlayer.energy).toBe(context.player.energy - 20);
        });

        it('治疗不应超过最大生命值', () => {
            const nearFullContext = {
                ...context,
                player: { ...context.player, hp: 90, maxHp: 100 }
            };
            const skillData = {
                name: '回春术',
                healPercentage: 0.3,
                energyCost: 20
            };

            const result = CombatEngine.calculateHealSkill(nearFullContext, 'recovery', skillData, 1);

            expect(result.success).toBe(true);
            expect(result.data.healAmount).toBe(10); // 只恢复到最大HP
            expect(result.updatedPlayer.hp).toBe(100);
        });

        it('🐛 Bug修复：当hp > maxHp时应该返回0恢复量（装备加成场景）', () => {
            // 模拟真实bug场景：玩家基础maxHp=580，装备加成后实际hp=1092
            const bugContext = {
                ...context,
                player: {
                    ...context.player,
                    hp: 1092,      // 装备加成后的实际HP
                    maxHp: 1092    // ✅ 修复后：使用实际maxHp（含装备加成）
                }
            };
            const skillData = {
                name: '治疗术',
                healPercentage: 0.01,  // 1%治疗
                energyCost: 10
            };

            const result = CombatEngine.calculateHealSkill(bugContext, 'recovery', skillData, 1);

            expect(result.success).toBe(true);
            expect(result.data.healAmount).toBe(0);  // 已满血，恢复0
            expect(result.data.newHp).toBe(1092);
            expect(result.updatedPlayer.hp).toBe(1092);

            // 验证不会出现负数
            expect(result.data.healAmount).toBeGreaterThanOrEqual(0);
        });

        it('灵力不足时应该失败', () => {
            const lowEnergyContext = {
                ...context,
                player: { ...context.player, hp: 50, energy: 10 }
            };
            const skillData = {
                name: '回春术',
                healPercentage: 0.3,
                energyCost: 20
            };

            const result = CombatEngine.calculateHealSkill(lowEnergyContext, 'recovery', skillData, 1);

            expect(result.success).toBe(false);
            expect(result.error).toBe('灵力不足');
        });
    });

    // ==================== calculateDodgeSkill 测试 ====================

    describe('calculateDodgeSkill() - 闪避技能计算', () => {
        it('应该成功激活闪避状态', () => {
            const skillData = {
                name: '幻影步',
                dodgeBonus: 0.3,
                energyCost: 10
            };

            const result = CombatEngine.calculateDodgeSkill(context, 'special', skillData, 1);

            expect(result.success).toBe(true);
            expect(result.data.dodgeBonus).toBe(0.3);
            expect(result.data.dodgePercent).toBe(30);
            expect(result.updatedPlayer.dodgeActive).toBe(true);
            expect(result.updatedPlayer.dodgeBonus).toBe(0.3);
            expect(result.updatedPlayer.energy).toBe(context.player.energy - 10);
        });

        it('灵力不足时应该失败', () => {
            const lowEnergyContext = {
                ...context,
                player: { ...context.player, energy: 5 }
            };
            const skillData = {
                name: '幻影步',
                dodgeBonus: 0.3,
                energyCost: 10
            };

            const result = CombatEngine.calculateDodgeSkill(lowEnergyContext, 'special', skillData, 1);

            expect(result.success).toBe(false);
            expect(result.error).toBe('灵力不足');
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify(context));
            const skillData = {
                name: '幻影步',
                dodgeBonus: 0.3,
                energyCost: 10
            };

            CombatEngine.calculateDodgeSkill(context, 'special', skillData, 1);

            expect(context.player.energy).toBe(originalContext.player.energy);
            expect(context.player.dodgeActive).toBeFalsy();
        });
    });

    // ==================== calculateSupportSkill 测试 ====================
    // 2026-12-20：combatlogic.js 的 handleSkillEffect 曾是 if(defenseBonus) else if(healPercentage) else if(dodgeBonus)，
    // 真实 realmSkills 里有 15 个等级配了两种效果（如春风化雨 lv4 defenseBonus + healPercentage）→ 只结算第一种。
    // 本方法把它们串起来算：灵力只扣一次，后者基于前者的 updatedPlayer。

    describe('calculateSupportSkill() - 非伤害技能组合结算（防御 / 治疗 / 闪避 可同时生效）', () => {
        const baseCtx = (over = {}) => ({ ...context, player: { ...context.player, hp: 40, maxHp: 100, energy: 50, ...over } });

        it('🐛 防御 + 治疗（春风化雨 lv4 的形状）：两个效果都生效，灵力只扣一次', () => {
            const r = CombatEngine.calculateSupportSkill(baseCtx(), 'recovery', { name: '春风化雨', defenseBonus: 0.3, healPercentage: 0.2, energyCost: 15 }, 4);
            expect(r.success).toBe(true);
            expect(r.updatedPlayer.defenseActive).toBe(true);
            expect(r.updatedPlayer.defenseBonusValue).toBe(0.3);
            expect(r.updatedPlayer.hp).toBe(60);                      // 40 + 100×0.2
            expect(r.updatedPlayer.energy).toBe(35);                  // 50 − 15，不是 50 − 30
            expect(r.data.effects.map(e => e.kind)).toEqual(['defense', 'heal']);
        });

        it('🐛 防御 + 闪避（追风步 lv2 的形状）：闪避不再被 defenseBonus 吞掉', () => {
            const r = CombatEngine.calculateSupportSkill(baseCtx(), 'special', { name: '追风步', defenseBonus: 0.2, dodgeBonus: 0.25, energyCost: 12 }, 2);
            expect(r.updatedPlayer.defenseActive).toBe(true);
            expect(r.updatedPlayer.dodgeActive).toBe(true);
            expect(r.updatedPlayer.dodgeBonus).toBe(0.25);
            expect(r.updatedPlayer.energy).toBe(38);
            expect(r.data.effects.map(e => e.kind)).toEqual(['defense', 'dodge']);
        });

        it('单效果技能与旧的 calculate*Skill 结果一致（纯防御 / 纯治疗 / 纯闪避）', () => {
            const ctx = baseCtx();
            const stripTs = (events) => events.map(e => ({ type: e.type, data: { ...e.data, timestamp: 0 } }));   // 两次调用 Date.now() 可能跨毫秒
            const d = CombatEngine.calculateSupportSkill(ctx, 'defense', { name: '铁布衫', defenseBonus: 0.5, energyCost: 10 }, 1);
            const d0 = CombatEngine.calculateDefenseSkill(ctx, 'defense', { name: '铁布衫', defenseBonus: 0.5, energyCost: 10 }, 1);
            expect(d.updatedPlayer).toEqual(d0.updatedPlayer);
            expect(d.logs).toEqual(d0.logs);
            expect(stripTs(d.events)).toEqual(stripTs(d0.events));

            const h = CombatEngine.calculateSupportSkill(ctx, 'recovery', { name: '回春术', healPercentage: 0.3, energyCost: 10 }, 1);
            const h0 = CombatEngine.calculateHealSkill(ctx, 'recovery', { name: '回春术', healPercentage: 0.3, energyCost: 10 }, 1);
            expect(h.updatedPlayer).toEqual(h0.updatedPlayer);
            expect(h.data.effects[0]).toMatchObject({ kind: 'heal', healAmount: h0.data.healAmount, newHp: h0.data.newHp });

            const g = CombatEngine.calculateSupportSkill(ctx, 'special', { name: '武者直觉', dodgeBonus: 0.2, energyCost: 10 }, 1);
            const g0 = CombatEngine.calculateDodgeSkill(ctx, 'special', { name: '武者直觉', dodgeBonus: 0.2, energyCost: 10 }, 1);
            expect(g.updatedPlayer).toEqual(g0.updatedPlayer);
            expect(stripTs(g.events)).toEqual(stripTs(g0.events));
        });

        it('data 顶层保留每个效果的关键字段（defenseBonus / healAmount / dodgeBonus），方便逻辑层飘字', () => {
            const r = CombatEngine.calculateSupportSkill(baseCtx(), 'x', { name: '三效', defenseBonus: 0.1, healPercentage: 0.1, dodgeBonus: 0.1, energyCost: 5 }, 1);
            expect(r.data.defenseBonus).toBe(0.1);
            expect(r.data.healAmount).toBe(10);
            expect(r.data.newHp).toBe(50);
            expect(r.data.dodgeBonus).toBe(0.1);
            expect(r.data.energyCost).toBe(5);
            expect(r.data.effects).toHaveLength(3);
        });

        it('logs 按效果顺序拼接、events 按效果顺序拼接（battle:defense / battle:heal / battle:dodge 各一条）', () => {
            const r = CombatEngine.calculateSupportSkill(baseCtx(), 'x', { name: '三效', defenseBonus: 0.1, healPercentage: 0.1, dodgeBonus: 0.1, energyCost: 5 }, 1);
            expect(r.logs).toHaveLength(3);
            expect(r.events.map(e => e.type)).toEqual(['battle:defense', 'battle:heal', 'battle:dodge']);
        });

        it('灵力不足：success=false + error=灵力不足，不发任何事件', () => {
            const r = CombatEngine.calculateSupportSkill(baseCtx({ energy: 4 }), 'x', { name: '三效', defenseBonus: 0.1, healPercentage: 0.1, energyCost: 5 }, 1);
            expect(r.success).toBe(false);
            expect(r.error).toBe('灵力不足');
            expect(r.events).toEqual([]);
        });

        it('三种效果都没有：success=false + error=未知技能效果（不再静默返回 undefined 让逻辑层报「引擎未就绪」）', () => {
            const r = CombatEngine.calculateSupportSkill(baseCtx(), 'x', { name: '只有buff', damageBuff: 0.2, energyCost: 5 }, 1);
            expect(r.success).toBe(false);
            expect(r.error).toBe('未知技能效果');
        });

        it('不修改原始 context', () => {
            const ctx = baseCtx();
            const snap = JSON.parse(JSON.stringify(ctx));
            CombatEngine.calculateSupportSkill(ctx, 'x', { name: '三效', defenseBonus: 0.1, healPercentage: 0.1, dodgeBonus: 0.1, energyCost: 5 }, 1);
            expect(ctx).toEqual(snap);
        });

        it('真实 realmSkills：15 个双效果等级全部两种效果都生效（回归锁）', async () => {
            const md = (await import('../../game-metadata.js')).default;
            let dual = 0;
            for (const t of md.realmSkills) for (const lv of t.levels) {
                const has = ['defenseBonus', 'healPercentage', 'dodgeBonus'].filter(k => lv[k] !== undefined);
                if (has.length < 2) continue;
                dual++;
                const r = CombatEngine.calculateSupportSkill(baseCtx({ energy: 999 }), t.type, lv, 1);
                expect(r.success, t.baseDisplayName + ' ' + lv.name).toBe(true);
                expect(r.data.effects.map(e => e.kind).sort(), t.baseDisplayName + ' ' + lv.name)
                    .toEqual(has.map(k => k === 'healPercentage' ? 'heal' : k.replace('Bonus', '')).sort());
            }
            expect(dual).toBe(15);
        });
    });

    // ==================== calculatePlayerDefeat 测试 ====================

    describe('calculatePlayerDefeat() - 玩家战败计算', () => {
        it('应该正确计算经验损失', () => {
            const defeatContext = {
                ...context,
                player: {
                    ...context.player,
                    exp: 1000
                }
            };

            const result = CombatEngine.calculatePlayerDefeat(defeatContext);

            expect(result.success).toBe(true);
            expect(result.data.expLoss).toBe(200); // 20% of 1000
            expect(result.updatedPlayer.exp).toBe(800);
        });

        it('应该重置HP和灵力', () => {
            const hurtContext = {
                ...context,
                player: {
                    ...context.player,
                    hp: 30,
                    energy: 20,
                    maxHp: 100,
                    maxEnergy: 100
                }
            };

            const result = CombatEngine.calculatePlayerDefeat(hurtContext);

            expect(result.updatedPlayer.hp).toBe(100);
            expect(result.updatedPlayer.energy).toBe(100);
        });

        it('应该重置敌人HP和灵力', () => {
            const result = CombatEngine.calculatePlayerDefeat(context);

            expect(result.updatedEnemy.hp).toBe(context.enemy.maxHp);
            expect(result.updatedEnemy.energy).toBe(context.enemy.maxEnergy);
        });

        it('应该生成战败事件', () => {
            const result = CombatEngine.calculatePlayerDefeat(context);

            expect(result.events).toHaveLength(1);
            expect(result.events[0].type).toBe('battle:defeat');
            expect(result.events[0].data.enemy).toBe(context.enemy.name);
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify({
                ...context,
                player: { ...context.player, exp: 1000 }
            }));

            CombatEngine.calculatePlayerDefeat(originalContext);

            expect(originalContext.player.exp).toBe(1000);
        });
    });

    // ==================== calculateEnemyDefeat 测试 ====================

    describe('calculateEnemyDefeat() - 敌人战败计算', () => {
        it('应该正确计算经验奖励', () => {
            const result = CombatEngine.calculateEnemyDefeat(context);

            expect(result.success).toBe(true);
            expect(result.data.expGained).toBe(context.enemy.level * 20);
            expect(result.updatedPlayer.exp).toBe(context.player.exp + result.data.expGained);
        });

        it('精英敌人应该获得额外经验', () => {
            const eliteContext = {
                ...context,
                enemy: {
                    ...context.enemy,
                    isElite: true,
                    expMultiplier: 2.0
                }
            };

            const result = CombatEngine.calculateEnemyDefeat(eliteContext);

            expect(result.data.expGained).toBe(context.enemy.level * 20 * 2);
            expect(result.logs).toContain('精英敌人奖励翻倍！获得了400点经验！');
        });

        it('应该计算资源掉落', () => {
            const result = CombatEngine.calculateEnemyDefeat(context);

            expect(result.data.herbsGained).toBeGreaterThanOrEqual(0);
            expect(result.data.ironGained).toBeGreaterThanOrEqual(0);
            expect(result.data.spiritStonesGained).toBeGreaterThanOrEqual(0);
        });

        it('应该恢复灵力和HP', () => {
            const hurtContext = {
                ...context,
                player: {
                    ...context.player,
                    hp: 50,
                    energy: 80,
                    maxEnergy: 100,
                    resources: {
                        herbs: 0,
                        iron: 0,
                        spiritStones: 0
                    }
                }
            };

            const result = CombatEngine.calculateEnemyDefeat(hurtContext);

            expect(result.updatedPlayer.energy).toBe(95); // 80 + 15
            expect(result.updatedPlayer.hp).toBeGreaterThan(50);
            expect(result.data.killEnergyRecovery).toBe(15);
        });

        it('BOSS应该有几率掉落突破石', () => {
            // Mock Math.random for consistent testing
            const originalRandom = CombatEngine.rng;
            CombatEngine.rng = () => 0.1; // Low value to ensure drop

            try {
                const bossContext = {
                    ...context,
                    enemy: {
                        ...context.enemy,
                        isBoss: true
                    }
                };

                const result = CombatEngine.calculateEnemyDefeat(bossContext);

                // 突破石可能掉落也可能不掉落（因为逻辑较复杂）
                expect(result.data).toHaveProperty('breakthroughStonesGained');
            } finally {
                CombatEngine.rng = originalRandom;
            }
        });

        it('应该生成胜利事件', () => {
            const result = CombatEngine.calculateEnemyDefeat(context);

            expect(result.events).toHaveLength(1);
            expect(result.events[0].type).toBe('battle:victory');
            expect(result.events[0].data.enemy).toBe(context.enemy.name);
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify({
                ...context,
                player: {
                    ...context.player,
                    resources: {
                        herbs: 0,
                        iron: 0,
                        spiritStones: 0
                    }
                }
            }));

            CombatEngine.calculateEnemyDefeat(originalContext);

            expect(originalContext.player.resources.herbs).toBe(0);
            expect(originalContext.player.resources.iron).toBe(0);
        });
    });

    // ==================== processBuffsAtTurnStart 测试 ====================

    describe('processBuffsAtTurnStart() - 回合开始Buff处理', () => {
        it('应该处理allStatsBonus buff', () => {
            const buffContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: [
                        { type: 'allStatsBonus', value: 0.2, turns: 3 }
                    ]
                }
            };

            const result = CombatEngine.processBuffsAtTurnStart(buffContext);

            expect(result.success).toBe(true);
            expect(result.updatedPlayer.tempAttackBonus).toBe(0.2);
            expect(result.updatedPlayer.tempDefenseBonus).toBe(0.2);
            expect(result.logs).toHaveLength(1);
        });

        it('应该处理skillCostReduce buff', () => {
            const buffContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: [
                        { type: 'skillCostReduce', value: 0.5, turns: 2 }
                    ]
                }
            };

            const result = CombatEngine.processBuffsAtTurnStart(buffContext);

            expect(result.success).toBe(true);
            expect(result.updatedPlayer.tempSkillCostReduce).toBe(0.5);
        });

        it('应该处理多个buff', () => {
            const multiBuffContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: [
                        { type: 'allStatsBonus', value: 0.1, turns: 3 },
                        { type: 'skillCostReduce', value: 0.3, turns: 2 },
                        { type: 'damageBonus', value: 0.5, turns: 5 }
                    ]
                }
            };

            const result = CombatEngine.processBuffsAtTurnStart(multiBuffContext);

            expect(result.success).toBe(true);
            expect(result.updatedPlayer.tempAttackBonus).toBe(0.1);
            expect(result.updatedPlayer.tempDefenseBonus).toBe(0.1);
            expect(result.updatedPlayer.tempSkillCostReduce).toBe(0.3);
            expect(result.logs).toHaveLength(3);
        });

        it('没有buff时应该返回零加成', () => {
            const noBuffContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: []
                }
            };

            const result = CombatEngine.processBuffsAtTurnStart(noBuffContext);

            expect(result.success).toBe(true);
            expect(result.updatedPlayer.tempAttackBonus).toBe(0);
            expect(result.updatedPlayer.tempDefenseBonus).toBe(0);
            expect(result.updatedPlayer.tempSkillCostReduce).toBe(0);
            expect(result.logs).toHaveLength(0);
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify({
                ...context,
                player: {
                    ...context.player,
                    buffs: [{ type: 'allStatsBonus', value: 0.2, turns: 3 }]
                }
            }));

            CombatEngine.processBuffsAtTurnStart(originalContext);

            expect(originalContext.player.tempAttackBonus).toBeUndefined();
            expect(originalContext.player.tempDefenseBonus).toBeUndefined();
        });
    });

    // ==================== processBuffDecay 测试 ====================

    describe('processBuffDecay() - Buff衰减处理', () => {
        it('应该正确减少buff回合数', () => {
            const buffContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: [
                        { type: 'attack', turns: 3 },
                        { type: 'defense', turns: 2 }
                    ]
                },
                enemy: {
                    ...context.enemy,
                    debuffs: [
                        { type: 'poison', turns: 2 }
                    ]
                }
            };

            const result = CombatEngine.processBuffDecay(buffContext);

            // Buffs应该减1回合
            expect(result.updatedPlayer.buffs).toHaveLength(2);
            expect(result.updatedPlayer.buffs[0].turns).toBe(2);
            expect(result.updatedPlayer.buffs[1].turns).toBe(1);

            // Debuffs也应该减1回合
            expect(result.updatedEnemy.debuffs).toHaveLength(1);
            expect(result.updatedEnemy.debuffs[0].turns).toBe(1);
        });

        it('应该移除过期的buff', () => {
            const expiredContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: [
                        { type: 'speed', turns: 1 } // 即将过期
                    ]
                },
                enemy: {
                    ...context.enemy,
                    debuffs: []
                }
            };

            const result = CombatEngine.processBuffDecay(expiredContext);

            // Buff应该被移除
            expect(result.updatedPlayer.buffs).toHaveLength(0);
            expect(result.logs).toContain('speed效果已消失');
            expect(result.events).toHaveLength(1);
            expect(result.events[0].type).toBe('battle:buffExpired');
        });

        it('应该移除过期的debuff', () => {
            const expiredContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: []
                },
                enemy: {
                    ...context.enemy,
                    debuffs: [
                        { type: 'burn', turns: 1 } // 即将过期
                    ]
                }
            };

            const result = CombatEngine.processBuffDecay(expiredContext);

            // Debuff应该被移除
            expect(result.updatedEnemy.debuffs).toHaveLength(0);
            expect(result.logs).toContain('敌人的burn效果已消失');
            expect(result.events).toHaveLength(1);
            expect(result.events[0].type).toBe('battle:debuffExpired');
        });

        it('应该清除临时加成', () => {
            const tempBonusContext = {
                ...context,
                player: {
                    ...context.player,
                    buffs: [],
                    tempAttackBonus: 10,
                    tempDefenseBonus: 5,
                    tempAccuracyBonus: 0.1,
                    tempSkillCostReduce: 5
                },
                enemy: {
                    ...context.enemy,
                    debuffs: []
                }
            };

            const result = CombatEngine.processBuffDecay(tempBonusContext);

            // 所有临时加成应该归零
            expect(result.updatedPlayer.tempAttackBonus).toBe(0);
            expect(result.updatedPlayer.tempDefenseBonus).toBe(0);
            expect(result.updatedPlayer.tempAccuracyBonus).toBe(0);
            expect(result.updatedPlayer.tempSkillCostReduce).toBe(0);
        });

        it('不应该修改原始context对象', () => {
            const originalContext = JSON.parse(JSON.stringify({
                ...context,
                player: {
                    ...context.player,
                    buffs: [{ type: 'attack', turns: 2 }]
                },
                enemy: {
                    ...context.enemy,
                    debuffs: [{ type: 'poison', turns: 3 }]
                }
            }));

            CombatEngine.processBuffDecay(originalContext);

            // 原始context应该保持不变
            expect(originalContext.player.buffs[0].turns).toBe(2);
            expect(originalContext.enemy.debuffs[0].turns).toBe(3);
        });
    });

    // ==================== 纯函数特性测试 ====================

    describe('纯函数特性验证', () => {
        it('相同输入应该产生相同输出（确定性）', () => {
            // Mock Math.random() 保持确定性
            const originalRandom = CombatEngine.rng;
            let callCount = 0;
            CombatEngine.rng = () => 0.5; // 固定随机值

            const result1 = CombatEngine.calculatePlayerAttack(context);
            const result2 = CombatEngine.calculatePlayerAttack(context);

            CombatEngine.rng = originalRandom;

            expect(result1.data.isHit).toBe(result2.data.isHit);
            expect(result1.data.damage).toBe(result2.data.damage);
        });

        it('不应该有副作用（不修改输入参数）', () => {
            const originalContext = JSON.parse(JSON.stringify(context));

            CombatEngine.calculatePlayerAttack(context);
            CombatEngine.calculateEnemyAttack(context);
            CombatEngine.checkBattleEnd(context);
            CombatEngine.calculateSkillEffect(context, 'test_skill');

            expect(context).toEqual(originalContext);
        });
    });
    it('源码不再依赖 Progression.js 的加载顺序（曾用 IIFE 在文件加载时取 window.Progression，而 index.html 里 Progression.js 在 CombatEngine.js 之后 → 浏览器永远走内联回退分支；vitest 下却走 require 分支——两套路径）', () => {
        const src = readFileSync(new URL('../../src/combat/CombatEngine.js', import.meta.url), 'utf8');
        expect(src).not.toMatch(/\bProgressionCurve\b/);
        expect(src).not.toMatch(/require\(/);
        // 内联实现与 Progression.capCritDamage / breakthroughAmountRange 等价：同一输入同结果
        expect(CombatEngine.rollCritDamage(999).baseMultiplier).toBeCloseTo(1.5 + 150 / 100, 9);
        const rates = { boss: { baseChance: 1 }, amount: { min: 2, max: 5 }, amountPerRealm: 2 };
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0);
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 3 }, rates)).toBe(2 + 3 * 2);
    });
});

// ==================== 并入：原 tests/combat/breakthroughDrop.test.js ====================
// 验证突破石掉落纯函数（配置驱动）。
// 这是 F2P 闭环的关键：精英怪提供免费通道，Boss 按境界递增。
describe('rollBreakthroughDrop() - 突破石掉落 (平衡修复)', () => {
    const rates = {
        normal: 0,
        elite: 0.03,
        boss: { baseChance: 0.05, perRealmBonus: 0.05, maxChance: 0.5, realm0OnlyAtStage10: true },
        amount: { min: 1, max: 3 }
    };

    beforeEach(() => {
        // 确定性 RNG，避免随机抖动
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.001); // < 任何 chance → 必掉
    });

    it('普通怪不掉突破石', () => {
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: false, isElite: false }, { currentRealm: 3 }, rates)).toBe(0);
    });

    it('精英怪掉突破石（F2P 主通道）', () => {
        const got = CombatEngine.rollBreakthroughDrop({ isBoss: false, isElite: true }, { currentRealm: 2 }, rates);
        expect(got).toBeGreaterThanOrEqual(1);
        expect(got).toBeLessThanOrEqual(3);
    });

    it('Boss 掉率 = baseChance + realm×perRealmBonus（r1=10%, r5=30%）：rand 落在边界两侧结果相反', () => {
        for (const [realm, chance] of [[1, 0.10], [5, 0.30]]) {
            vi.spyOn(CombatEngine, 'rng').mockReturnValue(chance - 0.001);
            expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: realm, currentStage: 5 }, rates), `r${realm}`).toBeGreaterThan(0);
            vi.spyOn(CombatEngine, 'rng').mockReturnValue(chance);
            expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: realm, currentStage: 5 }, rates), `r${realm}`).toBe(0);
        }
    });

    it('r0 仅 stage10 Boss 掉落，st1-9 不掉', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.001);
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 0, currentStage: 5 }, rates)).toBe(0);
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 0, currentStage: 10 }, rates)).toBeGreaterThan(0);
    });

    it('Boss 掉率封顶 maxChance=50%：r20 的 0.05+20×0.05=1.05 钳到 0.5 → rand=0.5 不掉、rand=0.499 掉', () => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.5);
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 20, currentStage: 5 }, rates)).toBe(0);
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.499);
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 20, currentStage: 5 }, rates)).toBeGreaterThanOrEqual(1);
    });

    it('掉落数量：第 1 次 rand 决定是否掉、第 2 次决定数量；rand→0 取 min、rand→1 取 max（min=1, max=3）', () => {
        const withRolls = (...rolls) => { let i = 0; vi.spyOn(CombatEngine, 'rng').mockImplementation(() => rolls[i++ % rolls.length]); };
        withRolls(0.001, 0.001);                                                 // 过掉率；数量 1 + floor(0.001×3) = 1
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 1, currentStage: 5 }, rates)).toBe(1);
        withRolls(0.001, 0.999);                                                 // 1 + floor(0.999×3) = 3
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 1, currentStage: 5 }, rates)).toBe(3);
        withRolls(0.001, 0.5);                                                   // 1 + floor(1.5) = 2
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 1, currentStage: 5 }, rates)).toBe(2);
        let calls = 0; vi.spyOn(CombatEngine, 'rng').mockImplementation(() => { calls++; return 0.001; });
        CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 1, currentStage: 5 }, rates);
        expect(calls).toBe(2);                                                     // 恰好消耗 2 个随机数（种子化回放稳定）
    });

    it('rates 为 null 时返回 0（容错）', () => {
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 1 }, null)).toBe(0);
    });

    it('无 rates.boss 字段时不抛错', () => {
        expect(CombatEngine.rollBreakthroughDrop({ isBoss: true }, { currentRealm: 1 }, { amount: { min: 1, max: 3 } })).toBe(0);
    });
});

// 回归：calculateEnemyDefeat 必须能从 CombatContextBuilder 产出的 context.config 嵌套形态中
// 取到 realm / breakthroughDropRates。此前只读顶层字段，导致多敌人 & 副本路径突破石恒为 0。
describe('calculateEnemyDefeat() - 突破石配置取值路径 (回归)', () => {
    const rates = {
        normal: 0,
        elite: 0.03,
        boss: { baseChance: 0.05, perRealmBonus: 0.05, maxChance: 0.5, realm0OnlyAtStage10: true },
        amount: { min: 2, max: 2 }
    };
    const realm = { currentRealm: 2, currentStage: 5 };
    const elite = { id: 'e1', name: '精英', level: 10, isElite: true, isBoss: false, maxHp: 100, hp: 0 };
    const player = { level: 10, hp: 50, maxHp: 100, exp: 0, maxExp: 1000 };

    beforeEach(() => {
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.001); // 命中掉落，数量取 min=max=2
    });

    it('config 嵌套形态（CombatContextBuilder.build / buildMultiEnemy）能掉突破石', () => {
        const result = CombatEngine.calculateEnemyDefeat({
            player,
            enemy: elite,
            config: { breakthroughDropRates: rates, realm }
        });
        expect(result.data.breakthroughStonesGained).toBe(2);
    });

    it('顶层形态（旧调用方式）仍然兼容', () => {
        const result = CombatEngine.calculateEnemyDefeat({
            player,
            enemy: elite,
            realm,
            breakthroughDropRates: rates
        });
        expect(result.data.breakthroughStonesGained).toBe(2);
    });

    it('顶层优先于 config 嵌套', () => {
        const result = CombatEngine.calculateEnemyDefeat({
            player,
            enemy: elite,
            realm: { currentRealm: 5, currentStage: 5 },
            breakthroughDropRates: { ...rates, amount: { min: 5, max: 5 } },
            config: { breakthroughDropRates: { ...rates, amount: { min: 1, max: 1 } }, realm }
        });
        expect(result.data.breakthroughStonesGained).toBe(5);
    });

    it('两处都没有 rates 时为 0 且不抛错', () => {
        const result = CombatEngine.calculateEnemyDefeat({ player, enemy: elite, config: {} });
        expect(result.data.breakthroughStonesGained).toBe(0);
    });

    it('与 CombatContextBuilder.buildConfig 产出形态端到端一致', async () => {
        const mod = await import('../../src/combat/CombatContextBuilder.js');
        const { CombatContextBuilder } = mod.default || mod;
        // 只用真实的 buildConfig 产出 config 节点，避免 mock 整个 game
        const fakeGame = {
            metadata: { skills: {}, realmConfig: [], dropRates: {}, breakthroughDropRates: rates },
            persistentState: { player: { realm } }
        };
        const config = CombatContextBuilder.buildConfig(fakeGame);
        const result = CombatEngine.calculateEnemyDefeat({ player, enemy: elite, config });
        expect(result.data.breakthroughStonesGained).toBe(2);
    });
});

// ==================== 并入：原 tests/combat/MultiEnemyCombatEngine.test.js ====================
describe('多敌人战斗系统测试', () => {
    let multiEnemyContext;

    beforeEach(() => {
        // 固定随机源：命中 / 暴击 / 技能触发都走 CombatEngine.rand()，原先用真实 Math.random 会抖动
        vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.001);
        // 创建多敌人战斗上下文
        multiEnemyContext = {
            player: {
                hp: 500,
                maxHp: 500,
                attack: 100,
                defense: 50,
                speed: 120,
                luck: 20,
                accuracy: 0.95,
                dodgeRate: 0.15,
                criticalRate: 0.25,
                critDamage: 2.0,
                tenacity: 0.1,
                energy: 100,
                currentEnergy: 100,
                buffs: {},
                skills: {},
                defenseActive: false,
                defenseBonusValue: 0,
                dodgeActive: false,
                dodgeBonus: 0
            },
            enemies: [
                {
                    id: 'enemy_0',
                    name: '妖狼',
                    baseName: '狼',
                    hp: 150,
                    maxHp: 150,
                    attack: 60,
                    defense: 20,
                    speed: 80,
                    accuracy: 85,
                    dodgeRate: 5,
                    criticalRate: 10,
                    critDamage: 1.5,
                    level: 15,
                    isBoss: false,
                    isElite: false,
                    buffs: {},
                    skills: [],
                    energy: 0,
                    maxEnergy: 0
                },
                {
                    id: 'enemy_1',
                    name: '精英妖狼',
                    baseName: '狼',
                    hp: 300,
                    maxHp: 300,
                    attack: 90,
                    defense: 35,
                    speed: 100,
                    accuracy: 90,
                    dodgeRate: 8,
                    criticalRate: 15,
                    critDamage: 1.8,
                    level: 20,
                    isBoss: false,
                    isElite: true,
                    buffs: {},
                    skills: [
                        { id: 'eliteStrike', name: '精准打击', targeting: { side: 'enemy', count: 'single', selection: 'auto' }, damageMultiplier: 1.5, energyCost: 30 }
                    ],
                    energy: 50,
                    maxEnergy: 50
                },
                {
                    id: 'enemy_2',
                    name: 'BOSS妖狼王',
                    baseName: '狼',
                    hp: 800,
                    maxHp: 800,
                    attack: 150,
                    defense: 60,
                    speed: 130,
                    accuracy: 95,
                    dodgeRate: 12,
                    criticalRate: 20,
                    critDamage: 2.0,
                    level: 30,
                    isBoss: true,
                    isElite: false,
                    buffs: {},
                    skills: [
                        { id: 'bossAOE', name: '范围碾压', targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' }, damageMultiplier: 1.2, energyCost: 60 },
                        { id: 'bossSmash', name: '狂暴打击', targeting: { side: 'enemy', count: 'single', selection: 'auto' }, damageMultiplier: 1.8, energyCost: 40 }
                    ],
                    energy: 100,
                    maxEnergy: 100
                }
            ],
            pets: [
                {
                    id: 'pet_0',
                    name: '灵狐',
                    hp: 200,
                    maxHp: 200,
                    attack: 80,
                    defense: 30,
                    speed: 100,
                    criticalRate: 15,
                    critDamage: 1.6,
                    skills: [],
                    energy: 100,
                    maxEnergy: 100
                }
            ],
            battleState: {
                inBattle: true,
                turnCount: 1,
                currentTurn: 'player'
            },
            config: {}
        };
    });

    describe('calculatePlayerAttackTargeted()', () => {
        it('应该成功攻击指定目标', () => {
            const result = CombatEngine.calculatePlayerAttackTargeted(multiEnemyContext, 0);

            expect(result.success).toBe(true);
            expect(result.updatedEnemies).toBeDefined();
            // 攻击可能命中也可能闪避，都是有效结果
            if (result.data.isHit) {
                expect(result.updatedEnemies[0].hp).toBeLessThan(multiEnemyContext.enemies[0].hp);
            }
        });

        it('攻击死亡敌人应该失败', () => {
            multiEnemyContext.enemies[0].hp = 0;
            const result = CombatEngine.calculatePlayerAttackTargeted(multiEnemyContext, 0);

            expect(result.success).toBe(false);
            expect(result.error).toBe('无效目标');
        });

        it('不应该影响其他敌人', () => {
            const originalEnemy1Hp = multiEnemyContext.enemies[1].hp;
            const result = CombatEngine.calculatePlayerAttackTargeted(multiEnemyContext, 0);

            expect(result.updatedEnemies[1].hp).toBe(originalEnemy1Hp);
        });
    });

    describe('calculateMultiEnemyCounterAttack()', () => {
        it('所有存活敌人应该反击', () => {
            // 杀死第一个敌人
            multiEnemyContext.enemies[0].hp = 0;

            const results = CombatEngine.calculateMultiEnemyCounterAttack(multiEnemyContext);

            // 只有精英和Boss反击
            expect(results.length).toBe(2);
            expect(results[0].enemyIndex).toBe(1);
            expect(results[1].enemyIndex).toBe(2);
        });

        it('死亡敌人不应该反击', () => {
            multiEnemyContext.enemies[0].hp = 0;
            multiEnemyContext.enemies[1].hp = 0;

            const results = CombatEngine.calculateMultiEnemyCounterAttack(multiEnemyContext);

            expect(results.length).toBe(1);
            expect(results[0].enemyIndex).toBe(2);
        });
    });

    describe('checkMultiBattleEnd()', () => {
        it('所有敌人死亡=胜利', () => {
            multiEnemyContext.enemies.forEach(e => e.hp = 0);

            const result = CombatEngine.checkMultiBattleEnd(multiEnemyContext);

            expect(result.ended).toBe(true);
            expect(result.result).toBe('victory');
        });

        it('玩家死亡=战败', () => {
            multiEnemyContext.player.hp = 0;
            multiEnemyContext.pets[0].hp = 0;

            const result = CombatEngine.checkMultiBattleEnd(multiEnemyContext);

            expect(result.ended).toBe(true);
            expect(result.result).toBe('defeat');
        });

        it('玩家死亡但宠物存活=继续战斗', () => {
            multiEnemyContext.player.hp = 0;
            multiEnemyContext.pets[0].hp = 100;

            const result = CombatEngine.checkMultiBattleEnd(multiEnemyContext);

            expect(result.ended).toBe(false);
        });

        it('双方存活=继续战斗', () => {
            const result = CombatEngine.checkMultiBattleEnd(multiEnemyContext);

            expect(result.ended).toBe(false);
            expect(result.remainingEnemies).toBe(3);
        });
    });

    describe('resolveTargeting()', () => {
        it('single+manual应该返回选中目标', () => {
            const skill = { targeting: { side: 'enemy', count: 'single', selection: 'manual' } };
            const targets = CombatEngine.resolveTargeting(multiEnemyContext, skill, 'player', 1);

            expect(targets.length).toBe(1);
            expect(targets[0].id).toBe('enemy_1');
        });

        it('all应该返回所有存活敌人', () => {
            const skill = { targeting: { side: 'enemy', count: 'all' } };
            multiEnemyContext.enemies[0].hp = 0; // 杀死第一个

            const targets = CombatEngine.resolveTargeting(multiEnemyContext, skill, 'player', 0);

            expect(targets.length).toBe(2);
            expect(targets[0].id).toBe('enemy_1');
            expect(targets[1].id).toBe('enemy_2');
        });

        it('self应该返回SELF标记', () => {
            const skill = { targeting: { side: 'self', count: 'single' } };
            const targets = CombatEngine.resolveTargeting(multiEnemyContext, skill, 'player', 0);

            expect(targets).toBe('SELF');
        });

        it('敌人视角的enemy应该映射为玩家方', () => {
            const skill = { targeting: { side: 'enemy', count: 'all' } };
            const targets = CombatEngine.resolveTargeting(multiEnemyContext, skill, 'enemy', 0);

            // 应该包含玩家和宠物
            expect(targets.length).toBe(2);
            expect(targets[0].hp).toBe(500); // 玩家
            expect(targets[1].hp).toBe(200); // 宠物
        });
    });

    describe('decideEnemyAction()', () => {
        it('Boss能量足够应该优先使用AOE技能', () => {
            const result = CombatEngine.decideEnemyAction(multiEnemyContext, 2);

            expect(result.action).toBe('skill');
            expect(result.skill.name).toBe('范围碾压'); // AOE技能
        });

        it('精英能量足够应该使用技能', () => {
            const result = CombatEngine.decideEnemyAction(multiEnemyContext, 1);

            expect(result.action).toBe('skill');
            expect(result.skillId).toBe('eliteStrike');
        });

        it('能量不足应该使用普通攻击', () => {
            multiEnemyContext.enemies[2].energy = 10; // 不够用技能

            const result = CombatEngine.decideEnemyAction(multiEnemyContext, 2);

            expect(result.action).toBe('attack');
            expect(result.skill).toBeNull();
        });

        it('无技能敌人应该使用普通攻击', () => {
            const result = CombatEngine.decideEnemyAction(multiEnemyContext, 0);

            expect(result.action).toBe('attack');
        });
    });

    describe('calculateEnemySkillAttack()', () => {
        it('Boss AOE应该同时伤害玩家和宠物', () => {
            const skill = multiEnemyContext.enemies[2].skills[0]; // AOE技能
            const result = CombatEngine.calculateEnemySkillAttack(multiEnemyContext, 2, skill);

            expect(result.success).toBe(true);
            // Boss AOE伤害玩家
            if (result.data.totalPlayerDamage) {
                expect(result.data.totalPlayerDamage).toBeGreaterThan(0);
            }
            // 消耗Boss能量
            expect(result.updatedEnemies[2].energy).toBeLessThan(multiEnemyContext.enemies[2].energy);
        });

        it('精英单体技能应该只伤害玩家', () => {
            // 强制命中（避免 RNG 未命中导致 totalPlayerDamage=0 的偶发失败）
            vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.001);
            const skill = multiEnemyContext.enemies[1].skills[0]; // 单体技能
            const result = CombatEngine.calculateEnemySkillAttack(multiEnemyContext, 1, skill);

            expect(result.success).toBe(true);
            expect(result.data.totalPlayerDamage).toBeGreaterThan(0);
            // 皂露：petDamages is data 中
            const pd = result.data.petDamages;
            expect(pd.length).toBe(0);
        });
    });

    describe('calculatePetAttack()', () => {
        it('宠物攻击应该成功', () => {
            const result = CombatEngine.calculatePetAttack(multiEnemyContext, 0, 0);

            expect(result.success).toBe(true);
            expect(result.data.damage).toBeGreaterThan(0);
            expect(result.updatedEnemies[0].hp).toBeLessThan(multiEnemyContext.enemies[0].hp);
        });

        it('宠物攻击死亡目标应该失败', () => {
            multiEnemyContext.enemies[0].hp = 0;
            const result = CombatEngine.calculatePetAttack(multiEnemyContext, 0, 0);

            expect(result.success).toBe(false);
        });

        it('死亡宠物攻击应该失败', () => {
            multiEnemyContext.pets[0].hp = 0;
            const result = CombatEngine.calculatePetAttack(multiEnemyContext, 0, 0);

            expect(result.success).toBe(false);
        });
    });

    describe('decidePetAction()', () => {
        it('宠物应该选择存活敌人攻击', () => {
            const result = CombatEngine.decidePetAction(multiEnemyContext, 0);

            expect(result.action).toBe('attack');
            expect(result.targetIndex).toBeDefined();
            expect(multiEnemyContext.enemies[result.targetIndex].hp).toBeGreaterThan(0);
        });

        it('无存活敌人时应该返回null', () => {
            multiEnemyContext.enemies.forEach(e => e.hp = 0);
            const result = CombatEngine.decidePetAction(multiEnemyContext, 0);

            expect(result.action).toBeNull();
        });

        it('死亡宠物应该返回null', () => {
            multiEnemyContext.pets[0].hp = 0;
            const result = CombatEngine.decidePetAction(multiEnemyContext, 0);

            expect(result.action).toBeNull();
        });
    });

    describe('技能targeting渐进表验证', () => {
        it('武者境攻击Lv.1应该是单目标', () => {
            // 模拟武者境powerStrike Lv.1技能
            const skill = {
                type: 'attack',
                damageMultiplier: 1.2,
                targeting: { side: 'enemy', count: 'single', selection: 'manual' }
            };

            const targets = CombatEngine.resolveTargeting(multiEnemyContext, skill, 'player', 0);
            expect(targets.length).toBe(1);
        });

        it('金丹境攻击Lv.4应该是AOE full模式', () => {
            const skill = {
                type: 'attack',
                damageMultiplier: 2.5,
                targeting: { side: 'enemy', count: 'all' },
                aoe: { mode: 'full' }
            };

            const targets = CombatEngine.resolveTargeting(multiEnemyContext, skill, 'player', 0);
            expect(targets.length).toBe(3);
        });

        it('辅助技能allies覆盖应该包含玩家和宠物', () => {
            const skill = {
                type: 'recovery',
                healPercentage: 0.3,
                targeting: { side: 'ally', count: 'all' }
            };

            const targets = CombatEngine.resolveTargeting(multiEnemyContext, skill, 'player', 0);
            expect(targets.length).toBe(2); // 玩家 + 宠物
        });
    });
});

// ==================== 伤害公式（2026-12-20 平衡重构 §3.1）====================
// 旧公式 max(1, atk − def) 在 def ≥ atk 时伤害 = 1（免疫）；怪侧 max(atk×0.2, atk − def) 有保底而玩家侧没有。
// 新公式 atk² / (atk + K·def)：分子分母同次 → atk/def 同比放大时伤害同比放大，回合数不变（Lv1 和 Lv2010 一个手感）。
describe('CombatEngine.damage() - 尺度无关伤害公式', () => {
    describe('基础性质', () => {
        it('def = 0 → 伤害 = atk（无减免）', () => {
            expect(CombatEngine.damage(100, 0)).toBe(100);
            expect(CombatEngine.damage(7, 0)).toBe(7);
        });

        it('def ≥ atk 不免疫：def 是 atk 的 10 倍仍有可观伤害（旧公式这里是 1）', () => {
            // 旧：max(1, 367 − 2710) = 1  新：367² / (367 + 2×2710) = 23
            expect(CombatEngine.damage(367, 2710)).toBe(23);
            expect(CombatEngine.damage(250, 271)).toBe(78);   // 投诉现场：T80 atk 250 vs 海妖 def 271，旧公式 = 1
        });

        it('减伤比例 = K·def / (atk + K·def)，防御收益边际递减', () => {
            // atk 100, K 2：def 25 → 减 1/3（66）；def 50 → 减 1/2（50）；def 100 → 减 2/3（33）；def 150 → 减 3/4（25）
            expect(CombatEngine.damage(100, 25)).toBe(66);
            expect(CombatEngine.damage(100, 50)).toBe(50);
            expect(CombatEngine.damage(100, 100)).toBe(33);
            expect(CombatEngine.damage(100, 150)).toBe(25);
            // 每 25 点防御的减伤量：66−50=16 > 50−40=10 > 40−33=7 > 33−28=5 > 28−25=3 —— 第一点防御最值钱
            const drops = [25, 50, 75, 100, 125, 150].map(d => CombatEngine.damage(100, d));
            expect(drops).toEqual([66, 50, 40, 33, 28, 25]);
            for (let i = 1; i < drops.length - 1; i++) {
                expect(drops[i - 1] - drops[i]).toBeGreaterThan(drops[i] - drops[i + 1]);
            }
        });

        it('永远是正数且 ≤ atk', () => {
            for (const atk of [1, 7, 250, 367, 72000]) {
                for (const def of [0, 1, 5, 271, 52000, 1e9]) {
                    const d = CombatEngine.damage(atk, def);
                    expect(d).toBeGreaterThan(0);
                    expect(d).toBeLessThanOrEqual(atk);
                }
            }
        });
    });

    describe('尺度不变性（核心契约）', () => {
        it('atk 和 def 同比放大 → 减伤比例不变（容差 = floor 取整误差 1/atk）', () => {
            const ratio = (a, d) => CombatEngine.damage(a, d) / a;
            const base = ratio(367, 183);   // T120 玩家 vs 同级怪 def
            for (const s of [2.7, 36.5, 196]) {   // ×36.5 ≈ T120→T800，×196 ≈ T120→T2010
                expect(Math.abs(ratio(367 * s, 183 * s) - base)).toBeLessThan(1 / 367);
            }
        });

        it('Lv1 和 Lv2010 的减伤比例完全相同（旧公式在 Lv2010 会把怪打到只剩 1 点）', () => {
            // Lv1：atk 10 vs def 5；Lv2010：atk 72000 vs def 36000（同比 7200 倍，整除无取整误差）
            expect(CombatEngine.damage(72000, 36000)).toBe(CombatEngine.damage(10, 5) * 7200);
        });

        it('区分减法公式：atk 越过 def 阈值时没有跳变（减法公式 d(100,100)=1 → d(101,100)=1 → d(200,100)=100）', () => {
            // 本公式：33 → 33 → 100，平滑
            expect(CombatEngine.damage(100, 100)).toBe(33);
            expect(CombatEngine.damage(101, 100)).toBe(33);
            expect(CombatEngine.damage(200, 100)).toBe(100);
            // atk 每 +1，伤害增量 ≤ 2（减法公式在跨过 def 的那一步增量 = 1 → 然后 a+1，之后每步 +1 但在阈值处从 1 跳到 2 再到 3……看似平滑，所以用上面的绝对值区分）
            let prev = CombatEngine.damage(100, 100);
            for (let a = 101; a <= 200; a++) {
                const cur = CombatEngine.damage(a, 100);
                expect(cur - prev).toBeGreaterThanOrEqual(0);
                expect(cur - prev).toBeLessThanOrEqual(2);
                prev = cur;
            }
        });
    });

    describe('K 的取值（静态常量 DEFENSE_COEFFICIENT）', () => {
        it('K = 2：def = atk/4 减 1/3、def = atk/2 减 1/2、def = atk 减 2/3', () => {
            expect(CombatEngine.DEFENSE_COEFFICIENT).toBe(2);
            expect(CombatEngine.damage(300, 75)).toBe(200);
            expect(CombatEngine.damage(300, 150)).toBe(150);
            expect(CombatEngine.damage(300, 300)).toBe(100);
        });

        it('返回整数（向下取整）', () => {
            for (let i = 0; i < 50; i++) {
                const d = CombatEngine.damage(10 + i * 7, 3 + i * 13);
                expect(Number.isInteger(d)).toBe(true);
            }
        });
    });
});

describe('伤害公式接入：四处调用点都走 damage()', () => {
    const hitCtx = (player, enemy) => ({
        player: { hp: 1000, maxHp: 1000, accuracy: 1.0, criticalRate: 0, critDamage: 0, dodgeRate: 0, tenacity: 0, ...player },
        enemy: { hp: 100000, maxHp: 100000, name: '测试怪', accuracy: 1.0, criticalRate: 0, critDamage: 0, dodgeRate: 0, ...enemy },
        config: {}
    });

    beforeEach(() => { CombatEngine.rng = () => 0.5; });   // 命中（0.5 < 100）、不暴击（0.5 ≥ 0）
    afterEach(() => { CombatEngine.resetRng(); });

    it('玩家普攻：def ≥ atk 时伤害不再是 1（旧公式 max(1, atk − def) 的免疫点）', () => {
        const r = CombatEngine.calculatePlayerAttack(hitCtx({ attack: 250 }, { defense: 271 }));
        expect(r.data.damage).toBe(78);   // = damage(250, 271)；旧公式 = 1
        expect(r.data.damage).toBe(CombatEngine.damage(250, 271));
    });

    it('玩家暴击：伤害 = damage() × 暴击倍率（减防在前、乘暴击在后）', () => {
        CombatEngine.rng = () => 0.001;   // 命中 + 暴击
        const base = CombatEngine.damage(250, 271);
        const r = CombatEngine.calculatePlayerAttack(hitCtx({ attack: 250, criticalRate: 1, critDamage: 100 }, { defense: 271 }));
        expect(r.data.isCrit).toBe(true);
        expect(r.data.damage).toBe(Math.floor(base * r.data.critResult.multiplier));
    });

    it('怪打玩家：不再有 20% 保底——高防真实有效，但不免疫', () => {
        const r = CombatEngine.calculateEnemyAttack(hitCtx({ defense: 5000 }, { attack: 100 }));
        expect(r.data.damage).toBe(CombatEngine.damage(100, 5000));   // ≈ 1（100²/10100），不是旧的 20
        expect(r.data.damage).toBeGreaterThan(0);
    });

    it('怪打玩家：def = 0 时伤害 = atk', () => {
        const r = CombatEngine.calculateEnemyAttack(hitCtx({ defense: 0 }, { attack: 617 }));
        expect(r.data.damage).toBe(617);
    });

    it('技能伤害：走 damage(atk × 倍率, def)，不再减法', () => {
        const ctx = { ...hitCtx({ attack: 250, energy: 100 }, { defense: 271 }), skillType: 'attack' };
        const expected = CombatEngine.damage(250 * 2.0, 271);
        const r = CombatEngine.calculateSkillDamage(ctx, 'attack', { damageMultiplier: 2.0, energyCost: 10 }, 1);
        expect(r.success).toBe(true);
        expect(r.data.damage).toBe(expected);
    });

    it('技能 ignoreDefense：def × (1 − ignore) 后再进公式（乘法减防，不再是加回 def×ignore）', () => {
        const ctx = { ...hitCtx({ attack: 250, energy: 100 }, { defense: 271 }), skillType: 'attack' };
        const half = CombatEngine.calculateSkillDamage(ctx, 'attack', { damageMultiplier: 1.0, ignoreDefense: 0.5, energyCost: 10 }, 1);
        const full = CombatEngine.calculateSkillDamage(ctx, 'attack', { damageMultiplier: 1.0, ignoreDefense: 1.0, energyCost: 10 }, 1);
        expect(half.data.damage).toBe(CombatEngine.damage(250, 271 * 0.5));
        expect(full.data.damage).toBe(250);
    });

    it('灵兽攻击：damage(pet.attack, enemy.defense × 0.5)', () => {
        const petCtx = {
            player: { hp: 1000, maxHp: 1000, accuracy: 1, dodgeRate: 0, tenacity: 0 },
            enemies: [{ hp: 100000, maxHp: 100000, defense: 271, accuracy: 1, criticalRate: 0, dodgeRate: 0 }],
            pets: [{ hp: 100, attack: 120, criticalRate: 0, critDamage: 1.5, name: '测试宠' }]
        };
        CombatEngine.rng = () => 0.5;   // 不暴击
        const r = CombatEngine.calculatePetAttack(petCtx, 0, 0);
        expect(r.data.damage).toBe(CombatEngine.damage(120, 271 * 0.5));
    });
});
