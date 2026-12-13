// 战斗逻辑模块 (combatlogic.js)
// 包含战斗计算、技能系统、伤害计算、升级检查等

// ==================== 战斗控制 ====================

// 攻击敌人（玩家回合）- 旧版，已被纯函数式版本替代
// @deprecated 使用 game.attackEnemy() 代替
EndlessCultivationGame.prototype.attackEnemy_Deprecated = function() {
    // 只有在战斗模式中才能使用普通攻击
    if (!this.transientState.battle.inBattle) {
        this.addBattleLog('只有在战斗模式中才能使用普通攻击！');
        return;
    }

    // 确保战斗场景已初始化
    if (!this.battle3D || !this.battle3D.player || !this.battle3D.enemy) {
        this.addBattleLog('战斗场景未初始化！');
        return;
    }

    // ✅ 触发事件
    if (typeof eventManager !== 'undefined' && eventManager) {
        eventManager.emit('battle:attack', {
            attacker: 'player',
            target: this.transientState.enemy.name,
            timestamp: Date.now()
        });
    }

    // 获取实际属性（包含装备和境界加成）
    const playerStats = this.getActualStats();
    const enemyStats = this.getEnemyActualStats();

    const finalAttack = playerStats.attack;
    const finalDefense = playerStats.defense;
    const finalAccuracy = playerStats.accuracy;
    const finalDodge = playerStats.dodgeRate;
    const finalCriticalRate = playerStats.criticalRate;
    const playerCritDamage = playerStats.critDamage;
    const playerTenacity = playerStats.tenacity || 0;

    const enemyAttack = enemyStats.attack;
    const enemyDefense = enemyStats.defense;
    const enemyAccuracy = enemyStats.accuracy;
    const enemyDodge = enemyStats.dodgeRate;
    const enemyCriticalRate = enemyStats.criticalRate;
    const enemyCritDamage = enemyStats.critDamage;

    // 预计算所有伤害和命中（动画前确定随机值）
    // 注意：accuracy/dodgeRate/criticalRate 内部是小数格式（0.05表示5%），判定时乘100转为百分比
    const playerHitChance = Math.min(95, Math.max(5, finalAccuracy * 100 - enemyDodge * 100));
    const playerHit = Math.random() * 100 < playerHitChance;
    // 暴击判定：命中后才判定暴击
    const playerCrit = playerHit && Math.random() * 100 < finalCriticalRate * 100;
    // 暴击伤害：使用新的随机系统
    let playerCritResult = null;
    const playerDamage = playerCrit
        ? (() => {
            playerCritResult = this.rollCritDamage(playerCritDamage);
            return Math.max(1, Math.floor(finalAttack * playerCritResult.multiplier) - enemyDefense);
        })()
        : Math.max(1, finalAttack - enemyDefense);

    // 敌人伤害预计算（使用统一函数，避免代码重复）
    const {
        enemyHit,
        enemyDamage,
        enemyCrit,
        enemyCritResult,
        tenacityReduction
    } = this.calculateEnemyAttack(finalDefense, enemyAccuracy, finalDodge, false);

        // 播放攻击动画
    this.playAttackAnimation(
        // === 碰撞回调：玩家到达敌人位置时（撞击感） ===
        () => {
            if (playerHit) {
                // ✅ 命中时创建冲击特效（在敌人躯干位置）
                if (this.battle3D.enemy) {
                    const hitPosition = this.battle3D.enemy.position.clone();
                    hitPosition.y = 1.0; // ✅ 躯干高度

                    // 暴击时金色冲击波，普通攻击白色冲击波
                    const effectColor = playerCrit ? '#ffcc00' : '#ffffff';
                    this.createAttackEffect(hitPosition, effectColor);
                }

                // ✅ Debug: 攻击前的敌人HP
                console.log('=== [攻击敌人] 攻击前 ===');
                console.log('敌人名称:', this.transientState.enemy.name);
                console.log('敌人HP:', this.transientState.enemy.hp, '/', this.transientState.enemy.maxHp);
                console.log('伤害值:', playerDamage);

                this.transientState.enemy.hp -= playerDamage;
                if (this.transientState.enemy.hp < 0) this.transientState.enemy.hp = 0;

                console.log('攻击后HP:', this.transientState.enemy.hp);

                // 暴击显示
                if (playerCrit) {
                    this.showDamage(this.battle3D.enemy, playerDamage, 'crit');
                    const critPercent = Math.floor((playerCritResult.multiplier - 1) * 100);
                    this.addBattleLog(`💥暴击！(+${critPercent}%) 你对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);

                    // ✅ 暴击爆炸特效
                    if (this.battle3D && this.battle3D.enemy) {
                        const critPosition = this.battle3D.enemy.position.clone();
                        critPosition.y = 1.0;
                        this.createCriticalHitEffect(critPosition, 'gold');
                    }

                    // ✅ 暴击时相机震动 + 光照闪光
                    this.cameraShake(0.08, 250);
                    this.lightFlash(3.0, 200, new BABYLON.Color3(1.0, 0.9, 0.6));
                } else {
                    this.showDamage(this.battle3D.enemy, playerDamage, 'red');
                    this.addBattleLog(`你对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);
                }
                this.playEnemyHitAnimation();

                console.log('检查敌人是否死亡，当前HP:', this.transientState.enemy.hp, '<= 0 ?', this.transientState.enemy.hp <= 0);
                if (this.transientState.enemy.hp <= 0) {
                    console.log('✅ 敌人HP归零，调用enemyDefeated');
                    // ✅ 敌人死亡爆炸特效
                    if (this.battle3D && this.battle3D.enemy) {
                        const deathPosition = this.battle3D.enemy.position.clone();
                        deathPosition.y = 1.0;
                        this.createKillEffect(deathPosition);
                    }
                    // ✅ 击杀时强烈震动 + 白色闪光
                    this.cameraShake(0.12, 400);
                    this.lightFlash(4.0, 300, new BABYLON.Color3(1.0, 0.95, 0.9));
                    this.enemyDefeated();
                    return;
                }
            } else {
                this.addBattleLog(`你的攻击被${this.transientState.enemy.name}闪避了！`);
                this.showDodge(this.battle3D.enemy, '闪避！');
                // ✅ 闪避残影特效
                if (this.battle3D && this.battle3D.enemy) {
                    const dodgePosition = this.battle3D.enemy.position.clone();
                    dodgePosition.y = 1.0;
                    this.createDodgeEffect(dodgePosition);
                }
            }
        },
        // === 结束回调：玩家返回后，触发敌人反击 ===
        () => {
            if (this.transientState.enemy.hp <= 0) return;

            // 播放敌人攻击动画（先播放动画，在碰撞回调中判定闪避/防御/伤害）
            this.playEnemyAttackAnimation(
                // 敌人碰撞回调：敌人到达玩家位置时，先判定闪避再消耗状态
                () => {
                    if (!enemyHit) {
                        // 闪避成功，不消耗任何防御状态
                        this.addBattleLog(`你闪避了${this.transientState.enemy.name}的攻击！`);
                        this.showDodge(this.battle3D.player, '闪避！');
                    } else if (this.persistentState.player.immuneNextAttack) {
                        this.persistentState.player.immuneNextAttack = false;
                        this.addBattleLog(`你完全免疫了${this.transientState.enemy.name}的攻击！`);
                    } else if (this.persistentState.player.defenseActive) {
                        let finalEnemyDamage = Math.max(1, Math.floor(enemyDamage * 0.5));
                        if (this.transientState.enemy.isBoss && this.transientState.enemy.energy >= 50) {
                            const skillDamage = Math.floor(enemyDamage * 1.5);
                            finalEnemyDamage = Math.max(1, Math.floor((skillDamage) * 0.5));
                            this.transientState.enemy.energy -= 50;
                            this.addBattleLog(`${this.transientState.enemy.name}释放了技能，对你造成了${finalEnemyDamage}点伤害！（防御减免50%）`);
                        } else if (enemyCrit) {
                            const critPercent = Math.floor((enemyCritResult.multiplier - 1) * 100);
                            const reductionText = tenacityReduction > 0 ? ` 韧性减免${Math.floor(tenacityReduction * 100)}%` : '';
                            this.addBattleLog(`💥暴击！(+${critPercent}%) ${this.transientState.enemy.name}！对你造成了${finalEnemyDamage}点伤害！（防御减免50%${reductionText}）`);
                        } else {
                            this.addBattleLog(`${this.transientState.enemy.name}对你造成了${finalEnemyDamage}点伤害！（防御减免50%）`);
                        }
                        this.persistentState.player.defenseActive = false;
                        this.removeDefenseEffect();

                        // 护盾吸收
                        let actualDamage = finalEnemyDamage;
                        if (this.persistentState.player.shieldValue && this.persistentState.player.shieldValue > 0) {
                            if (this.persistentState.player.shieldValue >= actualDamage) {
                                this.persistentState.player.shieldValue -= actualDamage;
                                this.addBattleLog(`护盾吸收了${actualDamage}点伤害！剩余护盾：${this.persistentState.player.shieldValue}`);
                                actualDamage = 0;
                            } else {
                                const absorbed = this.persistentState.player.shieldValue;
                                actualDamage -= this.persistentState.player.shieldValue;
                                this.persistentState.player.shieldValue = 0;
                                this.addBattleLog(`护盾吸收了${absorbed}点伤害，护盾破碎！剩余伤害：${actualDamage}`);

                                // ✅ 护盾破碎特效
                                if (this.battle3D && this.battle3D.player) {
                                    const shieldBreakPosition = this.battle3D.player.position.clone();
                                    shieldBreakPosition.y = 1.0;
                                    this.createShieldBreakEffect(shieldBreakPosition);
                                }
                            }
                        }
                        if (actualDamage > 0) {
                            this.persistentState.player.hp -= actualDamage;
                            if (this.persistentState.player.hp < 0) this.persistentState.player.hp = 0;
                            this.playPlayerHitAnimation();
                            this.showDamage(this.battle3D.player, actualDamage, 'red');
                        }
                    } else {
                        let finalEnemyDamage = enemyDamage;
                        if (this.transientState.enemy.isBoss && this.transientState.enemy.energy >= 50) {
                            const skillDamage = Math.floor(enemyDamage * 1.5);
                            finalEnemyDamage = skillDamage;
                            this.transientState.enemy.energy -= 50;
                            this.addBattleLog(`${this.transientState.enemy.name}释放了技能，对你造成了${finalEnemyDamage}点伤害！`);
                        } else if (enemyCrit) {
                            const critPercent = Math.floor((enemyCritResult.multiplier - 1) * 100);
                            const reductionText = tenacityReduction > 0 ? ` 韧性减免${Math.floor(tenacityReduction * 100)}%` : '';
                            this.addBattleLog(`💥暴击！(+${critPercent}%) ${this.transientState.enemy.name}！对你造成了${finalEnemyDamage}点伤害！${reductionText}`);
                        } else {
                            this.addBattleLog(`${this.transientState.enemy.name}对你造成了${finalEnemyDamage}点伤害！`);
                        }

                        // 护盾吸收
                        let actualDamage = finalEnemyDamage;
                        if (this.persistentState.player.shieldValue && this.persistentState.player.shieldValue > 0) {
                            if (this.persistentState.player.shieldValue >= actualDamage) {
                                this.persistentState.player.shieldValue -= actualDamage;
                                this.addBattleLog(`护盾吸收了${actualDamage}点伤害！剩余护盾：${this.persistentState.player.shieldValue}`);
                                actualDamage = 0;
                            } else {
                                const absorbed = this.persistentState.player.shieldValue;
                                actualDamage -= this.persistentState.player.shieldValue;
                                this.persistentState.player.shieldValue = 0;
                                this.addBattleLog(`护盾吸收了${absorbed}点伤害，护盾破碎！剩余伤害：${actualDamage}`);

                                // ✅ 护盾破碎特效
                                if (this.battle3D && this.battle3D.player) {
                                    const shieldBreakPosition = this.battle3D.player.position.clone();
                                    shieldBreakPosition.y = 1.0;
                                    this.createShieldBreakEffect(shieldBreakPosition);
                                }
                            }
                        }
                        if (actualDamage > 0) {
                            this.persistentState.player.hp -= actualDamage;
                            if (this.persistentState.player.hp < 0) this.persistentState.player.hp = 0;
                            this.playPlayerHitAnimation();
                            this.showDamage(this.battle3D.player, actualDamage, 'red');
                        }
                    }
                },
                // 敌人结束回调
                () => {
                    if (this.transientState.enemy.isBoss) {
                        this.transientState.enemy.energy = Math.min(this.transientState.enemy.energy + 20, this.transientState.enemy.maxEnergy);
                    }
                    if (this.persistentState.player.hp <= 0) {
                        this.playerDefeated();
                    }
                    // ✅ UI更新由UIManager通过battle:attack事件自动处理
                }
            );
        }
    );

    // ✅ 攻击音效由AudioManager通过battle:attack事件自动播放
};

// 使用技能攻击敌人（按类型使用装备的技能）
EndlessCultivationGame.prototype.useSkill = function(skillType = 'attack') {
    if (!this.transientState.battle.inBattle) {
        this.addBattleLog('只有在战斗模式中才能使用技能！');
        return;
    }

    // 多敌人模式下使用技能（攻击指定目标）
    if (this.transientState.battle.battleMode === 'multi') {
        this.useSkillMultiEnemy(skillType);
        return;
    }

    // 获取指定类型的装备技能
    const equippedSkillId = this.persistentState.player.skills.equipped?.[skillType];

    if (!equippedSkillId) {
        const typeNames = { attack: '攻击', defense: '防御', recovery: '恢复', special: '特殊' };
        this.addBattleLog(`${typeNames[skillType] || skillType}槽位没有装备技能！右键选择技能`);
        return;
    }

    // 获取技能等级
    const skillLevel = this.persistentState.player.skills.levels?.[equippedSkillId] || 0;
    if (skillLevel === 0) {
        this.addBattleLog(`技能尚未学习！`);
        return;
    }

    // 获取技能树数据
    const skillTree = this.metadata.realmSkills?.find(tree => tree.id === equippedSkillId);
    if (!skillTree) {
        this.addBattleLog(`找不到技能树：${equippedSkillId}`);
        return;
    }

    // 获取当前等级的技能数据
    const baseSkill = skillTree.levels[skillLevel - 1];
    if (!baseSkill) {
        this.addBattleLog(`找不到技能数据：${equippedSkillId} Level ${skillLevel}`);
        return;
    }

    // 技能消耗减免：从当前 buff 预览减耗（幂等，不推进回合），
    // 灵力不足时直接返回，不消耗本回合 buff 持续时间。
    const costReduce = this.getSkillCostReduce();
    const effectiveEnergyCost = Math.max(0, Math.ceil((baseSkill.energyCost || 0) * (1 - costReduce)));
    const skill = { ...baseSkill, energyCost: effectiveEnergyCost };

    // 获取技能显示名称（优先使用baseDisplayName，否则使用name）
    const skillDisplayName = skillTree.baseDisplayName || skill.name || '未知技能';

    // 确保有足够的灵力
    if (this.persistentState.player.energy < skill.energyCost) {
        this.addBattleLog(`灵力不足！需要${skill.energyCost}灵力`);
        return;
    }

    // 灵力足够：正式进入本回合（结算上一回合 buff 衰减 + 应用当前 buff）
    this._beginCombatTurn();

    // ✅ 触发事件
    if (typeof eventManager !== 'undefined' && eventManager) {
        eventManager.emit('battle:skill', {
            skillType,
            skillId: equippedSkillId,
            skillName: skillDisplayName,
            energyCost: skill.energyCost,
            soundUrl: skill.soundUrl || null,
            skillTreeType: skillTree.type || 'attack',
            skillElement: this.getSkillElementType(skill),
            timestamp: Date.now()
        });
    }

    // ✅ 技能音效由AudioManager通过battle:skill事件自动播放

    // === 伤害类技能：使用纯函数式计算 + 碰撞回调动画 ===
    if (skill.damageMultiplier || skill.criticalMultiplier) {
        // ✅ 使用纯函数式计算伤害
        const context = this.buildCombatContext();
        if (!context) {
            console.error('❌ 构建战斗上下文失败');
            return;
        }

        const result = this.combatEngine.calculateSkillDamage(context, skillType, skill, skillLevel);
        console.log('📊 [纯函数式] 伤害技能计算结果:', result);

        // 提取计算结果
        const { hit, damage: playerDamage, isCrit: playerCrit, isLuckyStrike, critResult: playerCritResult } = result.data;

        const skillEffectColor = skill.effectColor || { r: 0, g: 0.5, b: 1 };

        // ✅ 技能释放前摇能量聚集特效
        if (this.battle3D && this.battle3D.player) {
            const chargePosition = this.battle3D.player.position.clone();
            chargePosition.y = 1.0;
            const skillColor3 = new BABYLON.Color3(
                skillEffectColor.r,
                skillEffectColor.g,
                skillEffectColor.b
            );
            this.createSkillChargeEffect(chargePosition, skillColor3, 400);
        }

        // ✅ 技能释放时光照闪光
        this.lightFlash(2.5, 150, new BABYLON.Color3(
            skillEffectColor.r,
            skillEffectColor.g,
            skillEffectColor.b
        ));

        this.playSkillAttackAnimation(isLuckyStrike, skillEffectColor,
            // 碰撞回调：到达敌人时显示伤害
            () => {
                // ✅ 应用能量消耗（使用纯函数式结果）
                this.persistentState.player.energy = result.updatedPlayer.energy;
                this.showEnergyChange(this.battle3D.player, -skill.energyCost);
                this.updateHealthBars();

                if (hit) {
                    // ✅ 创建技能爆发特效（元素爆炸，在敌人躯干位置）
                    if (this.battle3D.enemy) {
                        const burstPosition = this.battle3D.enemy.position.clone();
                        burstPosition.y = 1.0; // ✅ 躯干高度

                        this.createSkillBurstEffect(
                            burstPosition,
                            this.getSkillElementType(skill)
                        );
                    }

                    this.showDamage(this.battle3D.enemy, playerDamage, playerCrit ? 'crit' : 'red');
                    this.playEnemyHitAnimation();
                    if (playerCrit) {
                        const critPercent = Math.floor((playerCritResult.multiplier - 1) * 100);
                        this.addBattleLog(`💥暴击！(+${critPercent}%) 你使用了${skillDisplayName}，对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);

                        // ✅ 暴击爆炸特效
                        if (this.battle3D && this.battle3D.enemy) {
                            const critPosition = this.battle3D.enemy.position.clone();
                            critPosition.y = 1.0;
                            this.createCriticalHitEffect(critPosition, 'red');
                        }

                        // ✅ 暴击时相机震动 + 红色光照闪光
                        this.cameraShake(0.1, 280);
                        this.lightFlash(3.5, 220, new BABYLON.Color3(1.0, 0.7, 0.5));
                    } else if (isLuckyStrike) {
                        this.addBattleLog(`你使用了${skillDisplayName}，触发了暴击！对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);

                        // ✅ 暴击爆炸特效
                        if (this.battle3D && this.battle3D.enemy) {
                            const critPosition = this.battle3D.enemy.position.clone();
                            critPosition.y = 1.0;
                            this.createCriticalHitEffect(critPosition, 'red');
                        }

                        // ✅ 幸运暴击也震动
                        this.cameraShake(0.1, 280);
                        this.lightFlash(3.5, 220, new BABYLON.Color3(1.0, 0.7, 0.5));
                    } else {
                        this.addBattleLog(`你使用了${skillDisplayName}，对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);
                    }
                } else {
                    this.addBattleLog(`你的${skillDisplayName}被${this.transientState.enemy.name}闪避了！`);
                    this.showDodge(this.battle3D.enemy, '闪避！');
                    // ✅ 闪避残影特效
                    if (this.battle3D && this.battle3D.enemy) {
                        const dodgePosition = this.battle3D.enemy.position.clone();
                        dodgePosition.y = 1.0;
                        this.createDodgeEffect(dodgePosition);
                    }
                }
            },
            // 结束回调：应用状态、触发反击
            () => {
                if (playerDamage > 0 && hit) {
                    // ✅ 应用伤害到敌人（使用纯函数式结果）
                    this.transientState.enemy.hp = result.updatedEnemy.hp;
                    if (this.transientState.enemy.hp <= 0) {
                        // ✅ 技能击杀特效
                        if (this.battle3D && this.battle3D.enemy) {
                            const killPosition = this.battle3D.enemy.position.clone();
                            killPosition.y = 1.0;
                            this.createKillEffect(killPosition);
                        }
                        // ✅ 技能击杀时强烈震动 + 彩色闪光
                        this.cameraShake(0.12, 400);
                        this.lightFlash(4.0, 300, new BABYLON.Color3(
                            skillEffectColor.r,
                            skillEffectColor.g,
                            skillEffectColor.b
                        ));
                        this.enemyDefeated();
                        // 单敌人模式：战斗结束，无需反击
                        // 多敌人模式：继续让剩余敌人反击
                        if (this.transientState.battle.battleMode !== 'multi') {
                            return;
                        }
                    }
                }
                // 应用buff/debuff等效果
                if (skill.energyRecover) {
                    const recoverAmount = Math.min(skill.energyRecover, this.persistentState.player.maxEnergy - this.persistentState.player.energy);
                    this.persistentState.player.energy += recoverAmount;
                    if (recoverAmount > 0) this.addBattleLog(`恢复了${recoverAmount}点灵力！`);
                }
                if (skill.immuneNextAttack) { this.persistentState.player.immuneNextAttack = true; this.addBattleLog(`你获得了免疫状态，下次攻击将被完全抵挡！`); }
                if (skill.shield) {
                    this.persistentState.player.shieldValue = (this.persistentState.player.shieldValue || 0) + skill.shield;
                    this.addBattleLog(`获得了${skill.shield}点护盾！当前护盾：${this.persistentState.player.shieldValue}`);
                    // ✅ 创建护盾特效
                    if (typeof this.createDefenseEffect === 'function') {
                        this.createDefenseEffect();
                    }
                }
                if (skill.effects && skill.effects.length > 0) this.processSkillEffects(skill.effects);
                if (skill.buffs && skill.buffs.length > 0) {
                    if (!this.persistentState.player.buffs) this.persistentState.player.buffs = [];
                    skill.buffs.forEach(b => this.persistentState.player.buffs.push({ type: b.type, value: b.value, turns: b.turns }));
                    this.addBattleLog(`获得了${skill.buffs.length}个持续增益效果！`);
                }
                if (skill.debuffs && skill.debuffs.length > 0) {
                    if (!this.transientState.enemy.debuffs) this.transientState.enemy.debuffs = [];
                    skill.debuffs.forEach(d => this.transientState.enemy.debuffs.push({ type: d.type, value: d.value, turns: d.turns }));
                    this.addBattleLog(`对敌人施加了${skill.debuffs.length}个减益效果！`);
                }
                // 敌人反击
                this.triggerEnemyCounterattack();
            }
        );
        return;
    }

    // === 非伤害类技能：使用纯函数式计算 ===
    // 技能效果处理函数
    const handleSkillEffect = () => {
        // ✅ 使用纯函数式计算
        if (this.combatEngine && this.combatContextBuilder) {
            // 构建战斗上下文
            const context = this.buildCombatContext();
            if (!context) {
                console.error('❌ 构建战斗上下文失败');
                return;
            }

            let result;
            // 根据技能类型调用不同的纯函数
            if (skill.defenseBonus) {
                result = this.combatEngine.calculateDefenseSkill(context, skillType, skill, skillLevel);
            } else if (skill.healPercentage) {
                result = this.combatEngine.calculateHealSkill(context, skillType, skill, skillLevel);
            } else if (skill.dodgeBonus) {
                result = this.combatEngine.calculateDodgeSkill(context, skillType, skill, skillLevel);
            }

            if (result && result.success) {
                console.log('📊 [纯函数式] 技能计算结果:', result);

                // 应用结果到玩家状态
                this.persistentState.player.energy = result.updatedPlayer.energy;

                if (skill.defenseBonus) {
                    this.persistentState.player.defenseActive = result.updatedPlayer.defenseActive;
                    this.persistentState.player.defenseBonusValue = result.updatedPlayer.defenseBonusValue;
                    this.addBattleLog(result.logs[0]);

                    // 触发事件
                    result.events.forEach(event => {
                        if (typeof eventManager !== 'undefined') {
                            eventManager.emit(event.type, event.data);
                        }
                    });
                } else if (skill.healPercentage) {
                    this.persistentState.player.hp = result.updatedPlayer.hp;
                    this.addBattleLog(result.logs[0]);
                    this.showDamage(this.battle3D.player, result.data.healAmount, 'green');

                    // ✅ 创建治疗特效
                    if (typeof this.createHealEffect === 'function') {
                        this.createHealEffect();
                    }

                    // 触发事件
                    result.events.forEach(event => {
                        if (typeof eventManager !== 'undefined') {
                            eventManager.emit(event.type, event.data);
                        }
                    });
                } else if (skill.dodgeBonus) {
                    this.persistentState.player.dodgeActive = result.updatedPlayer.dodgeActive;
                    this.persistentState.player.dodgeBonus = result.updatedPlayer.dodgeBonus;
                    this.addBattleLog(result.logs[0]);

                    // ✅ 创建闪避技能释放特效
                    if (this.battle3D && this.battle3D.player && typeof this.createDodgeEffect === 'function') {
                        const playerPosition = this.battle3D.player.position.clone();
                        playerPosition.y = 1.0;
                        this.createDodgeEffect(playerPosition);
                    }

                    // 触发事件
                    result.events.forEach(event => {
                        if (typeof eventManager !== 'undefined') {
                            eventManager.emit(event.type, event.data);
                        }
                    });
                }
            } else if (result && !result.success) {
                // 灵力不足等错误
                this.addBattleLog(result.logs[0]);
                return;
            }
        } else {
            // ❌ 降级到旧逻辑（如果纯函数式引擎不可用）
            console.warn('⚠️ 纯函数式引擎不可用，使用旧逻辑');
            this.persistentState.player.energy -= skill.energyCost;
            this.showEnergyChange(this.battle3D.player, -skill.energyCost);

            if (skill.defenseBonus) {
                this.persistentState.player.defenseActive = true;
                this.persistentState.player.defenseBonusValue = skill.defenseBonus;
                this.addBattleLog(`你使用了${skillDisplayName}，防御姿态已激活！下次受到的伤害减少${Math.floor(skill.defenseBonus * 100)}%！`);
            } else if (skill.healPercentage) {
                const actualMaxHp = this.getActualStats().maxHp;
                const healAmount = Math.floor(actualMaxHp * skill.healPercentage);
                this.persistentState.player.hp = Math.min(this.persistentState.player.hp + healAmount, actualMaxHp);
                this.addBattleLog(`你使用了${skillDisplayName}，恢复了${healAmount}点生命值！`);
                this.showDamage(this.battle3D.player, healAmount, 'green');
                if (typeof this.createHealEffect === 'function') {
                    this.createHealEffect();
                }
            } else if (skill.dodgeBonus) {
                this.persistentState.player.dodgeActive = true;
                this.persistentState.player.dodgeBonus = skill.dodgeBonus;
                this.addBattleLog(`你使用了${skillDisplayName}，提高了闪避率！`);
                if (this.battle3D && this.battle3D.player && typeof this.createDodgeEffect === 'function') {
                    const playerPosition = this.battle3D.player.position.clone();
                    playerPosition.y = 1.0;
                    this.createDodgeEffect(playerPosition);
                }
            }
        }

        // 处理其他效果（护盾、能量恢复、buff/debuff等）
        if (skill.energyRecover) {
            const recoverAmount = Math.min(skill.energyRecover, this.persistentState.player.maxEnergy - this.persistentState.player.energy);
            this.persistentState.player.energy += recoverAmount;
            this.addBattleLog(`恢复了${recoverAmount}点灵力！`);
        }
        if (skill.immuneNextAttack) { this.persistentState.player.immuneNextAttack = true; this.addBattleLog(`你获得了免疫状态，下次攻击将被完全抵挡！`); }
        if (skill.shield) {
            this.persistentState.player.shieldValue = (this.persistentState.player.shieldValue || 0) + skill.shield;
            this.addBattleLog(`获得了${skill.shield}点护盾！当前护盾：${this.persistentState.player.shieldValue}`);
            if (typeof this.createDefenseEffect === 'function') {
                this.createDefenseEffect();
            }
        }
        if (skill.effects && skill.effects.length > 0) this.processSkillEffects(skill.effects);
        if (skill.buffs && skill.buffs.length > 0) {
            if (!this.persistentState.player.buffs) this.persistentState.player.buffs = [];
            skill.buffs.forEach(b => this.persistentState.player.buffs.push({ type: b.type, value: b.value, turns: b.turns }));
            this.addBattleLog(`获得了${skill.buffs.length}个持续增益效果！`);
        }
        if (skill.debuffs && skill.debuffs.length > 0) {
            if (!this.transientState.enemy.debuffs) this.transientState.enemy.debuffs = [];
            skill.debuffs.forEach(d => this.transientState.enemy.debuffs.push({ type: d.type, value: d.value, turns: d.turns }));
            this.addBattleLog(`对敌人施加了${skill.debuffs.length}个减益效果！`);
        }
    };

    if (skill.defenseBonus) {
        this.playDefenseAnimation(handleSkillEffect);
    } else {
        handleSkillEffect();
    }
};

/**
 * 计算敌人攻击（统一函数，避免代码重复）
 * @deprecated 已废弃，使用 CombatEngine.calculateEnemyAttack() 代替
 * @param {number} finalDefense - 玩家防御力
 * @param {number} enemyAccuracy - 敌人命中率（小数格式，如0.95表示95%）
 * @param {number} finalDodge - 玩家闪避率（小数格式，如0.50表示50%）
 * @param {boolean} useDodgeBonus - 是否使用闪避技能加成（默认false）
 * @returns {Object} { enemyHit, enemyDamage, enemyCrit, enemyCritResult, tenacityReduction }
 */
EndlessCultivationGame.prototype.calculateEnemyAttack = function(finalDefense, enemyAccuracy, finalDodge, useDodgeBonus = false) {
    const enemyStats = this.getEnemyActualStats();
    const playerStats = this.getActualStats();
    const enemyAttack = enemyStats.attack;
    const enemyCriticalRate = enemyStats.criticalRate;
    const enemyCritDamage = enemyStats.critDamage;
    const playerTenacity = playerStats.tenacity || 0;

    // 敌人伤害计算
    const enemyMinDamage = Math.floor(enemyAttack * 0.2);
    const enemyBaseDamage = Math.max(enemyMinDamage, enemyAttack - finalDefense);

    // 命中判定
    let enemyHitChance = Math.min(95, Math.max(5, (enemyAccuracy - finalDodge) * 100));

    // 闪避技能加成（仅在useDodgeBonus=true时生效）
    if (useDodgeBonus && this.persistentState.player.dodgeActive && this.persistentState.player.dodgeBonus) {
        enemyHitChance -= this.persistentState.player.dodgeBonus * 100;
        enemyHitChance = Math.max(5, enemyHitChance);
        this.persistentState.player.dodgeActive = false;
        this.persistentState.player.dodgeBonus = 0;
    }

    const enemyHit = Math.random() * 100 < enemyHitChance;

    // 暴击判定和伤害（应用韧性减免）
    let enemyCritResult = null;
    let tenacityReduction = 0;
    const enemyCrit = enemyHit && Math.random() * 100 < enemyCriticalRate * 100;
    const enemyDamage = enemyCrit
        ? (() => {
            enemyCritResult = this.rollCritDamage(enemyCritDamage);
            // 韧性减免：reduction = tenacity / (tenacity + 1)
            tenacityReduction = playerTenacity / (playerTenacity + 1);
            const reducedMultiplier = enemyCritResult.multiplier * (1 - tenacityReduction);
            return Math.max(1, Math.floor(enemyBaseDamage * Math.max(reducedMultiplier, 1.1)));
        })()
        : enemyBaseDamage;

    return {
        enemyHit,
        enemyDamage,
        enemyCrit,
        enemyCritResult,
        tenacityReduction
    };
};

// 敌人反击通用函数（供技能使用）
EndlessCultivationGame.prototype.triggerEnemyCounterattack = function() {
    // 多敌人模式： 所有存活敌人依次反击
    if (this.transientState.battle.battleMode === 'multi') {
        this.processAllEnemyCounterAttacks();
        return;
    }
    // ✅ 使用纯函数式计算敌人攻击
    const context = this.buildCombatContext();
    if (!context) {
        console.error('❌ 构建战斗上下文失败');
        return;
    }

    const result = this.combatEngine.calculateEnemyAttack(context);
    console.log('📊 [纯函数式] 敌人反击计算结果:', result);

    const { isHit: enemyHit, damage: enemyDamage, isCrit: enemyCrit, critResult: enemyCritResult, tenacityReduction } = result.data;

    let isImmune = false;
    let finalEnemyDamage = enemyDamage;

    // ✅ 应用闪避技能状态重置（如果使用过）
    if (result.data.dodgeUsed) {
        this.persistentState.player.dodgeActive = result.updatedPlayer.dodgeActive;
        this.persistentState.player.dodgeBonus = result.updatedPlayer.dodgeBonus;
    }

    this.playEnemyAttackAnimation(
        // 碰撞回调
        () => {
            if (!enemyHit) {
                this.addBattleLog(`你闪避了${this.transientState.enemy.name}的攻击！`);
                this.showDodge(this.battle3D.player, '闪避！');
            } else if (this.persistentState.player.immuneNextAttack) {
                this.persistentState.player.immuneNextAttack = false;
                this.addBattleLog(`你完全免疫了${this.transientState.enemy.name}的攻击！`);
                isImmune = true;
            } else if (this.persistentState.player.defenseActive) {
                const reductionRate = this.persistentState.player.defenseBonusValue || 0.5;
                finalEnemyDamage = Math.max(1, Math.floor(enemyDamage * (1 - reductionRate)));
                if (this.transientState.enemy.isBoss && this.transientState.enemy.energy >= 50) {
                    finalEnemyDamage = Math.max(1, Math.floor(enemyDamage * 1.5 * (1 - reductionRate)));  // 技能伤害×1.5，然后防御减免
                    this.transientState.enemy.energy -= 50;
                    this.addBattleLog(`${this.transientState.enemy.name}释放了技能，对你造成了${finalEnemyDamage}点伤害！（防御减免${Math.floor(reductionRate * 100)}%）`);
                } else if (enemyCrit) {
                    const critPercent = Math.floor((enemyCritResult.multiplier - 1) * 100);
                    const reductionText = tenacityReduction > 0 ? ` 韧性减免${Math.floor(tenacityReduction * 100)}%` : '';
                    this.addBattleLog(`💥暴击！(+${critPercent}%) ${this.transientState.enemy.name}！对你造成了${finalEnemyDamage}点伤害！（防御减免${Math.floor(reductionRate * 100)}%${reductionText}）`);
                } else {
                    this.addBattleLog(`${this.transientState.enemy.name}对你造成了${finalEnemyDamage}点伤害！（防御减免${Math.floor(reductionRate * 100)}%）`);
                }
                this.persistentState.player.defenseActive = false;
                this.persistentState.player.defenseBonusValue = 0;
                this.removeDefenseEffect();
            } else {
                if (this.transientState.enemy.isBoss && this.transientState.enemy.energy >= 50) {
                    const skillDmg = Math.floor(enemyDamage * 1.5);
                    finalEnemyDamage = enemyDamage + skillDmg;
                    this.transientState.enemy.energy -= 50;
                    this.addBattleLog(`${this.transientState.enemy.name}释放了技能，对你造成了${finalEnemyDamage}点伤害！`);
                } else if (enemyCrit) {
                    finalEnemyDamage = enemyDamage;
                    const critPercent = Math.floor((enemyCritResult.multiplier - 1) * 100);
                    const reductionText = tenacityReduction > 0 ? ` 韧性减免${Math.floor(tenacityReduction * 100)}%` : '';
                    this.addBattleLog(`💥暴击！(+${critPercent}%) ${this.transientState.enemy.name}！对你造成了${finalEnemyDamage}点伤害！${reductionText}`);
                } else {
                    finalEnemyDamage = enemyDamage;
                    this.addBattleLog(`${this.transientState.enemy.name}对你造成了${finalEnemyDamage}点伤害！`);
                }
            }

            if (!isImmune && enemyHit) {
                let actualDamage = finalEnemyDamage;
                if (this.persistentState.player.shieldValue && this.persistentState.player.shieldValue > 0) {
                    if (this.persistentState.player.shieldValue >= actualDamage) {
                        this.persistentState.player.shieldValue -= actualDamage;
                        this.addBattleLog(`护盾吸收了${actualDamage}点伤害！剩余护盾：${this.persistentState.player.shieldValue}`);
                        actualDamage = 0;
                    } else {
                        const absorbed = this.persistentState.player.shieldValue;
                        actualDamage -= this.persistentState.player.shieldValue;
                        this.persistentState.player.shieldValue = 0;
                        this.addBattleLog(`护盾吸收了${absorbed}点伤害，护盾破碎！剩余伤害：${actualDamage}`);

                        // ✅ 护盾破碎特效
                        if (this.battle3D && this.battle3D.player) {
                            const shieldBreakPosition = this.battle3D.player.position.clone();
                            shieldBreakPosition.y = 1.0;
                            this.createShieldBreakEffect(shieldBreakPosition);
                        }
                    }
                }
                if (actualDamage > 0) {
                    this.persistentState.player.hp -= actualDamage;
                    if (this.persistentState.player.hp < 0) this.persistentState.player.hp = 0;
                    this.playPlayerHitAnimation();
                    this.showDamage(this.battle3D.player, actualDamage, 'red');
                }
            }
        },
        // 结束回调
        () => {
            if (this.transientState.enemy.isBoss) {
                this.transientState.enemy.energy = Math.min(this.transientState.enemy.energy + 20, this.transientState.enemy.maxEnergy);
            }
            // 宠物自动攻击（单敌人模式）
            if (this.transientState.pets && this.transientState.pets.length > 0) {
                this.executePetAttack();
            }
            // 更新所有血条/蓝条
            this.updateHealthBars();
            if (this.persistentState.player.hp <= 0) this.playerDefeated();
            // ✅ UI更新由UIManager通过battle:attack事件自动处理
        }
    );
};

// 敌人被击败
EndlessCultivationGame.prototype.enemyDefeated = function() {
    // 多敌人模式
    if (this.transientState.battle.battleMode === 'multi') {
        const targetIndex = this.transientState.battle.selectedTargetIndex || 0;
        const target = this.transientState.enemies?.[targetIndex];
        if (target) {
            this.addBattleLog(`${target.name}被击败了！`);
            // 3D倒地动画+移除
            this.removeEnemyModel(targetIndex);
        }
        // 检查是否所有敌人被击败
        if (this.allEnemiesDefeated()) {
            this.processAllEnemiesDefeated();
        } else {
            // 自动切换到下一个存活敌人
            this.autoSelectNextTarget();
        }
        return;
    }

    // ✅ 单敌人模式的原始逻辑
    // 触发事件
    if (typeof eventManager !== 'undefined' && eventManager) {
        const expMultiplier = this.transientState.enemy.expMultiplier || 1;
        eventManager.emit('battle:victory', {
            enemy: this.transientState.enemy,
            isBoss: this.transientState.enemy.isBoss || false,
            isElite: this.transientState.enemy.isElite || false,
            expGained: Math.floor(this.transientState.enemy.level * 20 * expMultiplier),
            timestamp: Date.now()
        });
    }

    // ✅ 图鉴记录由CollectionSystem通过battle:victory事件自动处理

    // 显示敌人倒地的画面
    this.showEnemyDefeatedAnimation();

    // 设置敌人被击败状态
    if (this.battle3D) {
        this.battle3D.enemyDefeated = true;
    }

    // ✅ 胜利音效由AudioManager通过battle:victory事件自动播放

    // 获得经验
    const expMultiplier = this.transientState.enemy.expMultiplier || 1;
    const expGained = Math.floor(this.transientState.enemy.level * 20 * expMultiplier);
    this.persistentState.player.exp += expGained;

    // 宠物获得经验（玩家经验的50%）
    if (this.petSystem && expGained > 0) {
        this.petSystem.grantExpToActivePet(Math.floor(expGained * 0.5));
    }

    // 精英怪额外提示
    if (this.transientState.enemy.isElite) {
        this.addBattleLog(`你击败了${this.transientState.enemy.name}！`);
        this.addBattleLog(`精英敌人奖励翻倍！获得了${expGained}点经验！`);
    } else {
        this.addBattleLog(`你击败了${this.transientState.enemy.name}，获得了${expGained}点经验！`);
    }

    // 获得资源（v2.0资源系统统一 - 使用新资源）
    const resourceMultiplier = this.transientState.enemy.resourceMultiplier || 1;
    const herbsGained = Math.floor((this.transientState.enemy.level * 5 + Math.random() * 5) * resourceMultiplier);
    const ironGained = Math.floor((this.transientState.enemy.level * 2 + Math.random() * 3) * resourceMultiplier);
    const spiritStonesGained = Math.floor((this.transientState.enemy.level * 1 + Math.random() * 2) * resourceMultiplier);

    this.persistentState.resources.herbs += herbsGained;
    this.persistentState.resources.iron += ironGained;
    this.persistentState.resources.spiritStones += spiritStonesGained;

    this.addBattleLog(`获得了${herbsGained}灵草，${ironGained}玄铁，${spiritStonesGained}灵石！`);

    // 杀死敌人恢复灵力
    const killEnergyRecovery = 15;
    this.persistentState.player.energy = Math.min(this.persistentState.player.energy + killEnergyRecovery, this.persistentState.player.maxEnergy);
    this.addBattleLog(`杀死敌人恢复了${killEnergyRecovery}点灵力！`);

    // 杀死敌人恢复生命值
    const hpRecoveryPercent = 0.35; // 恢复35%最大HP（从20%提升）
    const actualMaxHp = this.getActualStats().maxHp;  // ✅ 使用实际maxHp（含装备加成）
    const hpRecovery = Math.floor(actualMaxHp * hpRecoveryPercent);
    const actualHpRecovered = Math.min(hpRecovery, actualMaxHp - this.persistentState.player.hp);
    if (actualHpRecovered > 0) {
        this.persistentState.player.hp += actualHpRecovered;
        this.addBattleLog(`战斗胜利恢复了${actualHpRecovered}点生命值！`);
        this.showDamage(this.battle3D.player, actualHpRecovered, 'green');
    }

    // 装备掉落
    const droppedEquipment = this.equipmentSystem.generateEquipmentDrop();
    if (droppedEquipment) {
        // ✅ 图鉴记录：触发装备掉落事件
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('equipment:drop', {
                equipment: droppedEquipment,
                source: 'enemy_drop',
                timestamp: Date.now()
            });
        }

        const equipped = this.checkAndEquipBetterGear(droppedEquipment);
        if (!equipped) {
            this.persistentState.player.inventory.push(droppedEquipment);
            this.addBattleLog(`获得了${droppedEquipment.rarityDisplayName} ${droppedEquipment.name}，已放入背包！`);
        } else {
            this.addBattleLog(`获得了${droppedEquipment.rarityDisplayName} ${droppedEquipment.name}，属性更好，已自动装备！`);
        }
    } else {
        this.addBattleLog(`敌人没有掉落装备。`);
    }

    // 突破石掉落（配置驱动，与 CombatEngine 共用同一纯函数，避免双套不一致）
    if (this.combatEngine && this.metadata.breakthroughDropRates) {
        const stonesGained = this.combatEngine.rollBreakthroughDrop(
            this.transientState.enemy,
            this.persistentState.player.realm,
            this.metadata.breakthroughDropRates
        );
        if (stonesGained > 0) {
            this.persistentState.resources.breakthroughStones = (this.persistentState.resources.breakthroughStones || 0) + stonesGained;
            this.addBattleLog(`获得了${stonesGained}个突破石！`);
        }
    }

    // ✅ 主线任务和每日任务进度追踪由对应系统通过battle:victory事件自动处理

    // 检查升级
    this.checkLevelUp();

    // ✅ UI更新由UIManager通过battle:victory事件自动处理

    // ========== 副本战斗胜利处理 ==========
    // 如果是副本战斗，通知副本系统
    if (this.dungeon && this.dungeon.currentDungeon) {
        // 副本战斗胜利，不立即关闭战斗界面
        setTimeout(() => {
            this.dungeon.onBattleVictory();
        }, 1000);
    } else {
        // 普通战斗结束，延迟后关闭战斗模态窗口并返回主界面
        setTimeout(() => {
            this.closeBattleModal();
        }, 2000);
    }
};

// 玩家被击败
EndlessCultivationGame.prototype.playerDefeated = function() {
    // ✅ 触发事件
    if (typeof eventManager !== 'undefined' && eventManager) {
        eventManager.emit('battle:defeat', {
            enemy: this.transientState.enemy.name,
            expLoss: Math.floor(this.persistentState.player.exp * 0.2),
            timestamp: Date.now()
        });
    }

    if (this.battle3D) {
        this.battle3D.playerDefeated = true;
    }

    // 播放玩家倒地动画
    this.showPlayerDefeatedAnimation();

    // ✅ 失败音效由AudioManager通过battle:defeat事件自动播放

    this.addBattleLog(`你被${this.transientState.enemy.name}击败了！`);

    // 经验损失惩罚（损失20%经验）
    const expLoss = Math.floor(this.persistentState.player.exp * 0.2);
    this.persistentState.player.exp = Math.floor(this.persistentState.player.exp * 0.8);
    this.addBattleLog(`你失去了 ${expLoss} 点经验！(20%)`);

    // 重置玩家HP和灵力
    const actualMaxHp = this.getActualStats().maxHp;  // ✅ 使用实际maxHp（含装备加成）
    this.persistentState.player.hp = actualMaxHp;
    this.persistentState.player.energy = this.persistentState.player.maxEnergy;

    // 重置敌人HP/灵力
    this.transientState.enemy.hp = this.transientState.enemy.maxHp;
    this.transientState.enemy.energy = this.transientState.enemy.maxEnergy;

    // ✅ UI更新由UIManager通过battle:defeat事件自动处理

    // ========== 副本战斗失败处理 ==========
    // 如果是副本战斗，通知副本系统
    if (this.dungeon && this.dungeon.currentDungeon) {
        // 副本战斗失败
        setTimeout(() => {
            this.dungeon.onBattleDefeat();
        }, 2000);
    } else {
        // 普通战斗失败，关闭战斗模态窗口
        setTimeout(() => {
            this.closeBattleModal();
        }, 2000);
    }
};

// ==================== 升级系统 ====================

// 检查升级 - 使用 game.js 中的实现
// 注意：此函数在 game.js 中已有完整实现，这里保留为空以避免覆盖

// 尝试突破境界 - 使用 game.js 中的实现
// 注意：此函数在 game.js 中已有完整实现，这里保留为空以避免覆盖

// 触发升级动画 - 使用 game.js 中的实现
// 注意：此函数在 game.js 中已有完整实现，这里保留为空以避免覆盖

// 装备掉落 - 使用 equipmentSystem.generateEquipmentDrop()
// 注意：此函数已移至 equipment.js

// ==================== 战斗UI管理 ====================

// 关闭战斗模态窗口
EndlessCultivationGame.prototype.closeBattleModal = function() {
    // ✅ 清理战斗tooltip
    if (typeof this.hideBattleTooltip === 'function') {
        this.hideBattleTooltip();
    }

    const battleModal = document.getElementById('battle-modal');
    if (battleModal) {
        battleModal.classList.add('hidden');
    }

    // ✅ 显示主游戏区域（探险地图）
    const gameAreaContainer = document.getElementById('game-area-container');
    if (gameAreaContainer) {
        gameAreaContainer.classList.remove('hidden');
    }

    // 停止战斗音乐
    this.audioSystem.stopBattleMusic();

    // ✅ 先清理所有战斗临时状态（必须在清理引擎之前）
    if (typeof this.clearBattleStates === 'function') {
        this.clearBattleStates();
    }

    // 清理3D场景
    if (this.battle3D && this.battle3D.engine) {
        try {
            this.battle3D.engine.dispose();
        } catch (e) {
            console.log('清理战斗场景引擎时出错:', e);
        }
    }

    // 清理容器
    const container = document.getElementById('battle-modal-3d-container');
    if (container) {
        while (container.firstChild) {
            container.removeChild(container.firstChild);
        }
    }

    // ✅ 然后清理 battle3D 对象
    this.battle3D = null;

    // ✅ 最后重置战斗状态
    if (this.transientState.battle) {
        this.transientState.battle.inBattle = false;
    }

    // 恢复地图场景
    this.restoreMapScene();
};

// 显示敌人被击败动画
EndlessCultivationGame.prototype.showEnemyDefeatedAnimation = function() {
    if (!this.battle3D || !this.battle3D.enemy) return;

    const enemy = this.battle3D.enemy;
    const originalPosition = enemy.position.clone();
    const originalRotation = enemy.rotation.clone();

    let animationProgress = 0;
    const animationDuration = 1000;
    const startTime = Date.now();

    const defeatAnimation = () => {
        const elapsed = Date.now() - startTime;
        animationProgress = Math.min(elapsed / animationDuration, 1);

        const fallProgress = animationProgress;

        enemy.position.y = originalPosition.y - fallProgress * 1.5;
        enemy.rotation.z = originalRotation.z + fallProgress * Math.PI / 2;

        if (animationProgress < 1) {
            requestAnimationFrame(defeatAnimation);
        }
    };

    defeatAnimation();
};

// ==================== 自动战斗 ====================

// 切换自动战斗
EndlessCultivationGame.prototype.toggleAutoBattle = function() {
    this.persistentState.settings.autoBattle = !this.persistentState.settings.autoBattle;

    if (this.persistentState.settings.autoBattle) {
        this.startAutoBattle();
        this.addBattleLog('已开启自动战斗');
    } else {
        this.stopAutoBattle();
        this.addBattleLog('已关闭自动战斗');
    }
};

// 开始自动战斗
EndlessCultivationGame.prototype.startAutoBattle = function() {
    if (!this.transientState.battle.inBattle) return;

    this.persistentState.settings.autoBattle = true;
    this.transientState.battle.autoBattleLoop = setInterval(() => {
        // 简单的自动攻击逻辑
        if (Math.random() < 0.3) {
            this.attackEnemy();
        }
    }, 1000);
};

// 停止自动战斗
EndlessCultivationGame.prototype.stopAutoBattle = function() {
    this.persistentState.settings.autoBattle = false;
    if (this.transientState.battle.autoBattleLoop) {
        clearInterval(this.transientState.battle.autoBattleLoop);
        this.transientState.battle.autoBattleLoop = null;
    }
};

// ==================== 技能效果处理 ====================

// 处理技能组合效果
EndlessCultivationGame.prototype.processSkillEffects = function(effects) {
    for (const effect of effects) {
        switch (effect.type) {
            case 'dodgeBonus':
                this.persistentState.player.dodgeActive = true;
                this.persistentState.player.dodgeBonus = effect.value;
                this.addBattleLog(`闪避率提升${Math.floor(effect.value * 100)}%！`);
                break;
            case 'energyRecover':
                const recoverAmount = Math.min(effect.value, this.persistentState.player.maxEnergy - this.persistentState.player.energy);
                this.persistentState.player.energy += recoverAmount;
                this.addBattleLog(`恢复了${recoverAmount}点灵力！`);
                break;
            case 'defenseBonus':
                this.persistentState.player.defenseActive = true;
                this.persistentState.player.defenseBonusValue = effect.value;
                this.addBattleLog(`防御提升，下次受伤减少${Math.floor(effect.value * 100)}%！`);
                break;
            case 'accuracyBonus':
                this.persistentState.player.tempAccuracyBonus = (this.persistentState.player.tempAccuracyBonus || 0) + effect.value;
                this.addBattleLog(`命中提升${Math.floor(effect.value * 100)}%！`);
                break;
            case 'healPercentage':
                // 使用公共方法获取实际最大血量
                const actualMaxHp = this.getActualStats().maxHp;
                const healAmount = Math.floor(actualMaxHp * effect.value);
                this.persistentState.player.hp = Math.min(this.persistentState.player.hp + healAmount, actualMaxHp);
                this.addBattleLog(`恢复了${healAmount}点生命值！`);
                this.showDamage(this.battle3D.player, healAmount, 'green');
                break;
            case 'allStatsBonus':
                // 全属性加成
                if (!this.persistentState.player.buffs) {
                    this.persistentState.player.buffs = [];
                }
                this.persistentState.player.buffs.push({
                    type: 'allStatsBonus',
                    value: effect.value,
                    turns: effect.turns || 3
                });
                this.addBattleLog(`全属性提升${Math.floor(effect.value * 100)}%，持续${effect.turns || 3}回合！`);
                break;
        }
    }
};

// 技能消耗减免（只读预览，不推进回合）：取所有 skillCostReduce buff 的最大值，封顶 90%
EndlessCultivationGame.prototype.getSkillCostReduce = function() {
    const buffs = this.persistentState?.player?.buffs;
    if (!Array.isArray(buffs) || buffs.length === 0) return 0;

    let reduce = 0;
    for (const buff of buffs) {
        if (buff.type === 'skillCostReduce') {
            reduce = Math.max(reduce, Number(buff.value) || 0);
        }
    }
    return Math.min(0.9, Math.max(0, reduce));
};

// 处理回合开始时的buff效果
EndlessCultivationGame.prototype.processBuffsAtTurnStart = function() {
    const player = this.persistentState?.player;
    if (!player) return;

    // 先清零再累加：同一回合内重复调用（例如技能路由）不会把加成叠加多次
    player.tempAttackBonus = 0;
    player.tempDefenseBonus = 0;
    player.tempAccuracyBonus = 0;
    player.tempSkillCostReduce = 0;

    if (!player.buffs || player.buffs.length === 0) {
        return;
    }

    for (const buff of player.buffs) {
        switch (buff.type) {
            case 'damageBonus':
                // 伤害加成已在使用技能时应用
                break;
            case 'allStatsBonus':
                // 全属性加成（value 为小数，例如 0.2 = +20%）
                player.tempAttackBonus += buff.value || 0;
                player.tempDefenseBonus += buff.value || 0;
                break;
            case 'skillCostReduce':
                // 技能消耗减少（多个取最大值，避免无限叠加）
                player.tempSkillCostReduce = Math.max(player.tempSkillCostReduce, buff.value || 0);
                break;
        }
    }

    // 防御性封顶：临时技能消耗减免不超过 90%
    player.tempSkillCostReduce = Math.min(0.9, player.tempSkillCostReduce);
};

/**
 * 玩家行动开始：结算上一回合的 buff 衰减，再应用当前 buff。
 * 只在一个“玩家行动”的入口调用一次（普通攻击 / 技能），避免重复衰减。
 */
EndlessCultivationGame.prototype._beginCombatTurn = function() {
    if (this._combatTurnActive) {
        // 上一回合没有显式结束（例如敌人被秒杀、直接胜利）——补一次衰减
        this._combatTurnActive = false;
        this.processBuffDecay();
    }
    this._combatTurnActive = true;
    this.processBuffsAtTurnStart();
};

// 处理回合结束时的buff/debuff衰减
EndlessCultivationGame.prototype.processBuffDecay = function() {
    // 处理玩家buff衰减
    if (Array.isArray(this.persistentState?.player?.buffs)) {
        this.persistentState.player.buffs = this.persistentState.player.buffs.filter(buff => {
            buff.turns--;
            if (buff.turns <= 0) {
                this.addBattleLog(`${buff.type}效果已消失`);
                return false;
            }
            return true;
        });
    }

    // 处理敌人debuff衰减（多敌人模式下 transientState.enemy 可能为空，需防御）
    const enemy = this.transientState?.enemy;
    if (enemy && Array.isArray(enemy.debuffs)) {
        enemy.debuffs = enemy.debuffs.filter(debuff => {
            debuff.turns--;
            if (debuff.turns <= 0) {
                this.addBattleLog(`敌人的${debuff.type}效果已消失`);
                return false;
            }
            return true;
        });
    }

    // 清除临时加成
    if (this.persistentState.player) {
        this.persistentState.player.tempAttackBonus = 0;
        this.persistentState.player.tempDefenseBonus = 0;
        this.persistentState.player.tempAccuracyBonus = 0;
        this.persistentState.player.tempSkillCostReduce = 0;
    }
};

/**
 * 清理所有战斗临时状态（退出战斗时统一调用）
 * 用途：战斗胜利、战斗失败、手动退出战斗时都会调用此函数
 */
EndlessCultivationGame.prototype.clearBattleStates = function() {
    console.log('清理战斗临时状态...');

    // 回合状态复位（下次战斗重新从干净的回合开始）
    this._combatTurnActive = false;

    // ✅ 清理玩家战斗状态
    if (this.persistentState.player) {
        this.persistentState.player.shieldValue = 0;  // 护盾值
        this.persistentState.player.defenseActive = false;  // 防御姿态
        this.persistentState.player.defenseBonusValue = 0;  // 防御加成
        this.persistentState.player.dodgeActive = false;  // 闪避姿态
        this.persistentState.player.dodgeBonus = 0;  // 闪避加成
        this.persistentState.player.immuneNextAttack = false;  // 免疫下次攻击
        this.persistentState.player.buffs = [];  // 持续增益
        this.persistentState.player.tempAttackBonus = 0;  // 临时攻击加成
        this.persistentState.player.tempDefenseBonus = 0;  // 临时防御加成
        this.persistentState.player.tempAccuracyBonus = 0;  // 临时命中加成
        this.persistentState.player.tempSkillCostReduce = 0;  // 临时技能消耗减少
    }

    // ✅ 清理敌人战斗状态
    if (this.transientState.enemy) {
        this.transientState.enemy.debuffs = [];  // 持续减益
    }

    // ✅ 移除所有防御相关特效（护盾圆环和防御球体）
    if (typeof this.removeAllDefenseEffects === 'function') {
        this.removeAllDefenseEffects();
    }
};

// ==================== 技能特效辅助函数 ====================

/**
 * 根据技能属性获取元素类型（用于特效）
 * @param {Object} skill - 技能对象
 * @returns {string} 元素类型 ('fire', 'ice', 'thunder', 'wind')
 */
/**
 * 获取技能元素类型（旧版）
 * @deprecated 使用 game.getSkillElementType() 代替
 */
EndlessCultivationGame.prototype.getSkillElementType_Deprecated = function(skill) {
    if (!skill || !skill.effectColor) return 'wind';

    const color = skill.effectColor;

    // 红色系 -> 火元素
    if (color.r > 0.7 && color.g < 0.5 && color.b < 0.5) {
        return 'fire';
    }
    // 蓝色系 -> 冰元素
    else if (color.b > 0.7 && color.r < 0.5 && color.g < 0.7) {
        return 'ice';
    }
    // 黄色/紫色系 -> 雷元素
    else if ((color.r > 0.7 && color.g > 0.7) || (color.r > 0.5 && color.b > 0.5)) {
        return 'thunder';
    }
    // 绿色/白色系 -> 风元素
    else {
        return 'wind';
    }
};

// ==================== 多敌人战斗系统 ====================

/**
 * 攻击指定目标（多敌人模式）
 * @param {number} targetIndex - 目标敌人索引
 */
EndlessCultivationGame.prototype.attackEnemyTargeted = function(targetIndex) {
    if (!this.transientState.battle.inBattle) {
        this.addBattleLog('只有在战斗模式中才能使用普通攻击！');
        return;
    }

    const enemies = this.transientState.enemies;
    if (!enemies || !enemies[targetIndex] || enemies[targetIndex].hp <= 0) {
        this.addBattleLog('无效目标！');
        return;
    }

    // 回合开始：结算上一回合 buff 衰减并应用当前 buff
    this._beginCombatTurn();

    // 构建多敌人上下文
    const context = this.combatContextBuilder.buildMultiEnemy(this);

    // 调用纯函数计算
    const result = this.combatEngine.calculatePlayerAttackTargeted(context, targetIndex);

    if (!result.success) {
        this.addBattleLog(result.error || '攻击失败');
        return;
    }

    // 应用结果
    this.transientState.enemies[targetIndex].hp = result.updatedEnemies[targetIndex].hp;
    this.transientState.enemy = this.transientState.enemies[targetIndex]; // 同步兼容

    // 日志和UI
    if (result.data.isHit) {
        const critText = result.data.isCrit ? '暴击！' : '';
        this.addBattleLog(`${critText}对${this.transientState.enemies[targetIndex].name}造成${result.data.damage}点伤害！`);

        // 3D特效
        if (this.battle3D?.battleEnemies?.[targetIndex]) {
            this.showDamage(this.battle3D.battleEnemies[targetIndex], result.data.damage, result.data.isCrit ? 'crit' : 'red');
        }
    } else {
        this.addBattleLog(`攻击${this.transientState.enemies[targetIndex].name}但未命中！`);
    }

    // 检查目标是否被击败
    if (this.transientState.enemies[targetIndex].hp <= 0) {
        this.addBattleLog(`${this.transientState.enemies[targetIndex].name}被击败了！`);
        // 3D移除效果
        if (this.battle3D?.removeEnemyModel) {
            this.battle3D.removeEnemyModel(targetIndex);
        }
    }

    // 所有敌人反击
    this.processAllEnemyCounterAttacks();

    // 检查战斗结束
    const endCheck = this.combatEngine.checkMultiBattleEnd(
        this.combatContextBuilder.buildMultiEnemy(this)
    );
    if (endCheck.ended) {
        if (endCheck.result === 'victory') {
            this.processAllEnemiesDefeated();
        } else {
            this.playerDefeated();
        }
    }
};

/**
 * 多敌人模式下的技能使用（垫片：临时设置单目标上下文，复用现有useSkill）
 */
EndlessCultivationGame.prototype.useSkillMultiEnemy = function(skillType = 'attack') {
    const targetIndex = this.transientState.battle.selectedTargetIndex || 0;
    const target = this.transientState.enemies?.[targetIndex];
    const targetMesh = this.battle3D?.battleEnemies?.[targetIndex];

    if (!target || target.hp <= 0) {
        this.addBattleLog('无效目标！');
        return;
    }

    // 保存当前单敌人引用
    const savedEnemy = this.transientState.enemy;
    const savedEnemyMesh = this.battle3D?.enemy;

    // 临时设置为选中的目标（让现有useSkill正常工作）
    this.transientState.enemy = target;
    if (this.battle3D) {
        this.battle3D.enemy = targetMesh;
    }

    // 临时切换为单敌人模式，防止 useSkill 再次路由到这里
    const savedBattleMode = this.transientState.battle.battleMode;
    this.transientState.battle.battleMode = 'single';
    this.useSkill(skillType);
    // 恢复多敌人模式（回调中会检测到multi并正确路由）
    this.transientState.battle.battleMode = savedBattleMode;

    // 注意：不需要恢复savedEnemy，因为useSkill的回调是异步的
    // 回调中会检测多敌人模式并正确处理
};

/**
 * 多敌人模式技能攻击动画
 */
EndlessCultivationGame.prototype.playSkillAttackAnimationMulti = function(isCrit, effectColor, targetMesh, targetIndex, onHit, onComplete) {
    // 使用普通攻击动画但朝向指定目标
    this.playAttackAnimationToTarget(targetIndex, onHit, onComplete);
};

/**
 * 处理所有敌人的反击（多敌人模式）
 */
EndlessCultivationGame.prototype.processAllEnemyCounterAttacks = function() {
    const enemies = this.transientState.enemies;
    if (!enemies || enemies.length === 0) return;

    // 收集所有存活敌人
    const aliveEnemies = enemies
        .map((e, i) => ({ enemy: e, index: i }))
        .filter(({ enemy }) => enemy.hp > 0);

    if (aliveEnemies.length === 0) return;

    // 依次反击（串行动画，每个敌人之间间隔800ms）
    const delayBetweenAttacks = 800;
    aliveEnemies.forEach(({ enemy, index }, queuePos) => {
        setTimeout(() => {
            if (enemy.hp <= 0) return; // 可能在等待期间被杀死

            // Boss/精英检查是否使用技能
            if ((enemy.isBoss || enemy.isElite) && enemy.skills && enemy.skills.length > 0) {
                const context = this.combatContextBuilder.buildMultiEnemy(this);
                const decision = this.combatEngine.decideEnemyAction(context, index);

                if (decision.action === 'skill' && decision.skill) {
                    this.executeEnemySkill(index, decision.skill);
                    return;
                }
            }

            // 普通攻击
            this.executeSingleEnemyAttack(index);
        }, queuePos * delayBetweenAttacks);
    });

    // 敌人能量回复（在所有攻击结束后）
    setTimeout(() => {
        for (const enemy of enemies) {
            if (enemy.hp > 0 && enemy.maxEnergy > 0) {
                enemy.energy = Math.min(enemy.maxEnergy, (enemy.energy || 0) + 20);
            }
        }
    }, aliveEnemies.length * delayBetweenAttacks + 200);

    // 宠物自动攻击（在敌人反击和能量恢复之后）
    const petAttackDelay = aliveEnemies.length * delayBetweenAttacks + 500;
    setTimeout(() => {
        this.executePetAttack();
    }, petAttackDelay);
};

/**
 * 执行单个敌人的普通攻击
 * @param {number} enemyIndex - 敌人索引
 */
EndlessCultivationGame.prototype.executeSingleEnemyAttack = function(enemyIndex) {
    const enemy = this.transientState.enemies[enemyIndex];
    if (!enemy || enemy.hp <= 0) return;

    // 构建上下文（单敌人视角）
    const context = this.combatContextBuilder.buildMultiEnemy(this);
    const singleContext = { ...context, enemy };

    const result = this.combatEngine.calculateEnemyAttack(singleContext);
    if (!result.success) return;

    // 应用伤害
    const damage = result.data.damage;
    let finalDamage = damage;

    // 检查护盾等（复用现有逻辑）
    if (finalDamage > 0 && this.persistentState.player.shieldValue > 0) {
        if (this.persistentState.player.shieldValue >= finalDamage) {
            this.persistentState.player.shieldValue -= finalDamage;
            this.addBattleLog(`护盾吸收了${finalDamage}点伤害！`);
            finalDamage = 0;
        } else {
            finalDamage -= this.persistentState.player.shieldValue;
            this.addBattleLog(`护盾破碎！剩余伤害：${finalDamage}`);
            this.persistentState.player.shieldValue = 0;
        }
    }

    // 播放攻击动画（临时设置 battle3D.enemy 为该敌人）
    const savedEnemyMesh = this.battle3D?.enemy;
    const enemyMesh = this.battle3D?.battleEnemies?.[enemyIndex];
    if (this.battle3D) this.battle3D.enemy = enemyMesh;

    this.playEnemyAttackAnimation(
        () => {
            // 命中回调
            if (finalDamage > 0) {
                this.persistentState.player.hp = Math.max(0, this.persistentState.player.hp - finalDamage);
                const critText = result.data.isCrit ? '暴击！' : '';
                this.addBattleLog(`${critText}${enemy.name}对你造成了${finalDamage}点伤害！`);
                this.playPlayerHitAnimation();
                if (this.battle3D?.player) {
                    this.showDamage(this.battle3D.player, finalDamage, 'red');
                }
            } else if (damage > 0) {
                this.addBattleLog(`${enemy.name}的攻击被护盾完全抵挡！`);
            }
        },
        () => {
            // 完成回调：恢复引用
            if (this.battle3D) this.battle3D.enemy = savedEnemyMesh;
        }
    );

    // 清除防御状态
    this.persistentState.player.defenseActive = false;
    this.persistentState.player.dodgeActive = false;
};

/**
 * 执行敌人技能（Boss/精英）
 * @param {number} enemyIndex - 敌人索引
 * @param {Object} skill - 技能对象
 */
EndlessCultivationGame.prototype.executeEnemySkill = function(enemyIndex, skill) {
    const enemy = this.transientState.enemies[enemyIndex];
    if (!enemy || enemy.hp <= 0) return;

    const context = this.combatContextBuilder.buildMultiEnemy(this);
    const result = this.combatEngine.calculateEnemySkillAttack(context, enemyIndex, skill);

    if (!result.success) return;

    // 应用玩家伤害
    if (result.data.totalPlayerDamage > 0) {
        let finalDamage = result.data.totalPlayerDamage;

        // 护盾检查
        if (this.persistentState.player.shieldValue > 0) {
            if (this.persistentState.player.shieldValue >= finalDamage) {
                this.persistentState.player.shieldValue -= finalDamage;
                finalDamage = 0;
            } else {
                finalDamage -= this.persistentState.player.shieldValue;
                this.persistentState.player.shieldValue = 0;
            }
        }

        if (finalDamage > 0) {
            this.persistentState.player.hp = Math.max(0, this.persistentState.player.hp - finalDamage);
        }
    }

    // 应用宠物伤害
    if (result.updatedPets) {
        for (let i = 0; i < result.updatedPets.length; i++) {
            if (this.transientState.pets[i]) {
                this.transientState.pets[i].hp = result.updatedPets[i].hp;
            }
        }
    }

    // 消耗敌人能量
    enemy.energy = Math.max(0, (enemy.energy || 0) - (skill.energyCost || 0));

    // 日志
    result.logs.forEach(log => this.addBattleLog(log));

    // 更新UI
    if (this.uiManager?.updateHealthBars) {
        this.uiManager.updateHealthBars();
    }
};

/**
 * 选择目标（多敌人模式）
 * @param {number} index - 目标索引
 */
EndlessCultivationGame.prototype.selectTarget = function(index) {
    const enemies = this.transientState.enemies;
    if (!enemies || index < 0 || index >= enemies.length || enemies[index].hp <= 0) {
        return;
    }
    this.transientState.battle.selectedTargetIndex = index;

    // 3D高亮目标
    if (this.battle3D?.highlightTarget) {
        this.battle3D.highlightTarget(index);
    }

    // UI更新
    if (this.uiManager?.updateTargetSelection) {
        this.uiManager.updateTargetSelection(index);
    }
};

/**
 * 检查所有敌人是否被击败
 */
EndlessCultivationGame.prototype.allEnemiesDefeated = function() {
    const enemies = this.transientState.enemies;
    return !enemies || enemies.every(e => e.hp <= 0);
};

/**
 * 处理所有敌人被击败
 */
EndlessCultivationGame.prototype.processAllEnemiesDefeated = function() {
    this.addBattleLog('所有敌人被击败！');

    // 如果是副本多敌人战斗，直接交给副本处理（奖励/波次/退出）
    if (this.dungeon && this.dungeon.currentDungeon && this.transientState.battle.battleMode === 'multi') {
        this.transientState.battle.inBattle = false;
        this.dungeon.onWaveBattleVictory();
        return;
    }

    // 非副本多敌人模式 — 收集总奖励
    let totalExp = 0;
    let totalResources = { spiritStones: 0, iron: 0, herbs: 0 };
    let totalBreakthroughStones = 0;

    for (let i = 0; i < this.transientState.enemies.length; i++) {
        const context = { ...this.combatContextBuilder.build(this), enemy: this.transientState.enemies[i] };
        const defeatResult = this.combatEngine.calculateEnemyDefeat(context);
        totalExp += defeatResult.data.expGained || 0;
        totalBreakthroughStones += defeatResult.data.breakthroughStonesGained || 0;
        if (defeatResult.data.resourceDrop) {
            totalResources.spiritStones += defeatResult.data.resourceDrop.spiritStones || 0;
            totalResources.iron += defeatResult.data.resourceDrop.iron || 0;
            totalResources.herbs += defeatResult.data.resourceDrop.herbs || 0;
        }
    }

    // 应用总奖励
    if (this.persistentState.player.exp !== undefined) {
        this.persistentState.player.exp += totalExp;
    }
    // 宠物获得经验（玩家经验的50%）
    if (this.petSystem && totalExp > 0) {
        this.petSystem.grantExpToActivePet(Math.floor(totalExp * 0.5));
    }
    if (this.persistentState.resources) {
        this.persistentState.resources.spiritStones = (this.persistentState.resources.spiritStones || 0) + totalResources.spiritStones;
        this.persistentState.resources.iron = (this.persistentState.resources.iron || 0) + totalResources.iron;
        this.persistentState.resources.herbs = (this.persistentState.resources.herbs || 0) + totalResources.herbs;
    }

    // 应用突破石（修复：多敌人路径此前丢弃了 calculateEnemyDefeat 的 breakthroughStonesGained）
    if (totalBreakthroughStones > 0) {
        this.persistentState.resources.breakthroughStones = (this.persistentState.resources.breakthroughStones || 0) + totalBreakthroughStones;
        this.addBattleLog(`获得了${totalBreakthroughStones}个突破石！`);
    }

    // 恢复玩家HP（基于总经验）
    const playerStats = this.getActualStats();
    const healAmount = Math.floor(playerStats.maxHp * 0.15);
    this.persistentState.player.hp = Math.min(playerStats.maxHp, this.persistentState.player.hp + healAmount);

    this.addBattleLog(`获得经验：${totalExp}，灵石：${totalResources.spiritStones}，铁矿：${totalResources.iron}，草药：${totalResources.herbs}`);

    // 关闭战斗
    this.transientState.battle.inBattle = false;
    this.transientState.enemies = [];
    this.transientState.enemy = null;

    // 检查升级
    if (typeof this.checkLevelUp === 'function') {
        this.checkLevelUp();
    }

    // UI更新
    if (this.uiManager?.closeBattleModal) {
        this.uiManager.closeBattleModal();
    }
};

/**
 * 自动选择下一个存活敌人作为目标
 */
EndlessCultivationGame.prototype.autoSelectNextTarget = function() {
    const enemies = this.transientState.enemies;
    if (!enemies) return;

    // 找到第一个存活的敌人
    for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].hp > 0) {
            this.transientState.battle.selectedTargetIndex = i;
            this.transientState.enemy = enemies[i];
            if (this.battle3D) {
                this.battle3D.enemy = this.battle3D.battleEnemies?.[i];
            }
            // 更新高亮
            if (typeof this.highlightTarget === 'function') {
                this.highlightTarget(i);
            }
            // 更新多敌人UI面板
            if (this.uiManager) {
                this.uiManager.updateMultiEnemyPanel();
            }
            return;
        }
    }
};

/**
 * 宠物自动攻击回合
 */
EndlessCultivationGame.prototype.executePetAttack = function() {
    const pets = this.transientState.pets;
    if (!pets || pets.length === 0) return;

    for (let i = 0; i < pets.length; i++) {
        const pet = pets[i];
        if (pet.hp <= 0) continue;

        // 仅多敌人战斗模式下宠物攻击
        const enemies = this.transientState.enemies;
        if (!enemies || enemies.length === 0) {
            // 单敌人模式也支持宠物
            if (!this.transientState.enemy || this.transientState.enemy.hp <= 0) continue;
        }

        const context = this.combatContextBuilder.buildMultiEnemy
            ? this.combatContextBuilder.buildMultiEnemy(this)
            : this.combatContextBuilder.build(this);

        const decision = this.combatEngine.decidePetAction(context, i);
        if (!decision.action || decision.targetIndex === undefined) continue;

        const result = this.combatEngine.calculatePetAttack(context, i, decision.targetIndex);
        if (!result.success) continue;

        // 应用伤害
        if (enemies && enemies.length > 0) {
            for (let j = 0; j < result.updatedEnemies.length; j++) {
                if (enemies[j]) {
                    enemies[j].hp = result.updatedEnemies[j].hp;
                }
            }
        } else if (this.transientState.enemy) {
            // 单敌人模式
            const targetEnemy = result.updatedEnemies?.[decision.targetIndex] || result.updatedEnemy;
            if (targetEnemy) this.transientState.enemy.hp = targetEnemy.hp;
        }

        // 宠物冲锋动画 + 伤害显示
        this.playPetAttackAnimation(() => {
            // 日志
            result.logs.forEach(log => this.addBattleLog(log));

            // 3D伤害数字
            const targetIndex = decision.targetIndex;
            const targetMesh = this.battle3D?.battleEnemies?.[targetIndex] || this.battle3D?.enemy;
            if (targetMesh && result.data.damage > 0) {
                this.showDamage(targetMesh, result.data.damage, result.data.isCrit ? 'crit' : 'red');
            }

            // 更新宠物血条
            if (this.petSystem) this.petSystem.updatePetHealthPanel();

            // 检查目标是否被击败
            const target = enemies?.[targetIndex] || this.transientState.enemy;
            if (target && target.hp <= 0) {
                this.addBattleLog(`${target.name}被击败了！`);
                // 注意：单敌人模式下 transientState.enemies 是 []（truthy），必须用 length>0 区分，
                // 否则会误走多敌人分支（removeEnemyModel 空操作 + autoSelectNextTarget）导致不倒地、不关窗
                if (enemies && enemies.length > 0 && this.removeEnemyModel) {
                    this.removeEnemyModel(targetIndex);
                    if (this.allEnemiesDefeated()) {
                        this.processAllEnemiesDefeated();
                        return;
                    }
                    this.autoSelectNextTarget();
                } else {
                    // 单敌人模式
                    this.enemyDefeated();
                }
            }
        });

        // 每轮只让一只宠物攻击（简化动画时序）
        return;
    }
};
