// 战斗逻辑模块 (combatlogic.js)
// 包含战斗计算、技能系统、伤害计算、升级检查等

// ==================== 战斗控制 ====================

// L145 结算路径切换（2026-12-28）：CombatEngine 纯函数是结算数学的单一真相源。
// 引擎类通常经 game 构造函数注入（game.js L213：this.combatEngine = window.CombatEngine），
// 但大量既有测试桩只 createGameInstance 不注入引擎、或注入的是**局部桩对象**（只桩了被测的
// 那一个方法，如 { calculateSkillDamage: vi.fn() }）——按方法探测：对象上有所需方法才走引擎，
// 否则回退本地实现（语义 = 旧 prototype 版逐位等价）。浏览器里 window.CombatEngine 恒为
// 完整类 → 恒走引擎；沙箱测试里由测试文件显式挂 sandbox.CombatEngine（同 combatlogic.test.js L1032 现状）。
function _getCombatEngine(game, method) {
    const e = game.combatEngine || (typeof CombatEngine !== 'undefined' ? CombatEngine : null);
    if (e && typeof e[method] === 'function') return e;
    return null;
}

// 表现层事件（battle-presentation.md §三.2(c)）：闪避成功 / 护盾破碎 / 击杀 三个瞬间 → 对应三个本地 wav
// 逻辑层只发事件（带世界坐标），AudioManager 收了播音；create*Effect 仍是表现层画特效。
// 2026-12-20 之前这三个音效 wav 零引用——视觉有、声音没有。
// 注意 battle:dodge 是 CombatEngine.calculateDodgeSkill 的「闪避姿态激活」（技能音已由 battle:skill 播），闪避成功用 battle:dodge-success 区分。
EndlessCultivationGame.prototype.emitBattleFxEvent = function(type, position) {
    if (typeof eventManager === 'undefined' || !eventManager) return;
    if (!position) position = null;
    eventManager.emit(type, position ? { x: position.x, y: position.y, timestamp: Date.now() } : { timestamp: Date.now() });
};

// 使用技能（对外入口）：结算 + 表现收口。
// 技能释放后立即刷一次血条 / 灵力条（命中回调里扣了 hp，不等整个回合结束）。
// 以前这件事由 battle2d.js::_b2dWrapUseSkill 在运行时 monkey-patch 本方法完成（渲染层改逻辑层的 prototype），
// 2026-12 拆分场景壳时收回逻辑层：这里显式调用，battle2d 不再碰 useSkill。
// opts.manual（S2 技能语音）：缺省 true = 玩家手点（battle2d-ui 技能按钮 / 键盘）；程序化调用传 false → 不朗读技能名。
EndlessCultivationGame.prototype.useSkill = function(skillType = 'attack', opts = {}) {
    const r = this._useSkillImpl(skillType, opts);
    if (this.transientState && this.transientState.battle && this.transientState.battle.inBattle
        && this.battleScene && typeof this.updateHealthBars === 'function') {
        this.updateHealthBars();
    }
    return r;
};

// 技能结算实现（攻击 / 防御 / 恢复 / 特殊；单体；多敌人转 useSkillMultiEnemy）
// 2026-12-28 拆函数（TODO 架构收口 D）：原 ~408 行单方法拆成 5 个 prototype 方法——
//   _resolveSkillToUse          校验链（装备/学习/树/等级数据）+ 减耗预览 → 解析对象或 null
//   _checkSkillGates            进回合前的门（冷却 / 灵力 / 连点守卫）
//   _emitSkillEvent             battle:skill 事件 payload 组装 + emit
//   _applySkillOutcomeEffects   六种通用效果（能量/免疫/护盾/effects/buffs/debuffs）——原伤害/辅助两路各一份重复块，收成单一实现
//   _useDamageSkill / _useSupportSkill  两条技能分支各自编排（碰撞回调动画 / 施法动画）——主流程 = 纯编排层
//   _useSkillImpl               主流程编排（薄了：校验 → 门 → 进回合 → 发事件 → 二选一分发）
// 行为逐字段不变；「恢复了0点灵力」的空日志在辅助路径随合并消失（统一为伤害路径的 >0 守卫版）。
EndlessCultivationGame.prototype._resolveSkillToUse = function (skillType) {
    // 获取指定类型的装备技能
    const equippedSkillId = this.persistentState.player.skills.equipped?.[skillType];
    if (!equippedSkillId) {
        const typeNames = { attack: '攻击', defense: '防御', recovery: '恢复', special: '特殊' };
        this.addBattleLog(`${typeNames[skillType] || skillType}槽位没有装备技能！右键选择技能`);
        return null;
    }
    // 获取技能等级
    const skillLevel = this.persistentState.player.skills.levels?.[equippedSkillId] || 0;
    if (skillLevel === 0) {
        this.addBattleLog(`技能尚未学习！`);
        return null;
    }
    // 获取技能树数据
    const skillTree = this.metadata.realmSkills?.find(tree => tree.id === equippedSkillId);
    if (!skillTree) {
        this.addBattleLog(`找不到技能树：${equippedSkillId}`);
        return null;
    }
    // 获取当前等级的技能数据
    const baseSkill = skillTree.levels[skillLevel - 1];
    if (!baseSkill) {
        this.addBattleLog(`找不到技能数据：${equippedSkillId} Level ${skillLevel}`);
        return null;
    }
    // 技能消耗减免：从当前 buff 预览减耗（幂等，不推进回合），
    // 灵力不足时直接返回，不消耗本回合 buff 持续时间。
    const costReduce = this.getSkillCostReduce();
    const effectiveEnergyCost = Math.max(0, Math.ceil((baseSkill.energyCost || 0) * (1 - costReduce)));
    const skill = { ...baseSkill, energyCost: effectiveEnergyCost };
    // 技能显示名称（优先使用baseDisplayName，否则使用name）
    const displayName = skillTree.baseDisplayName || skill.name || '未知技能';
    return { skill, skillTree, skillLevel, equippedSkillId, displayName };
};

// 进回合前的门：冷却中 / 灵力不足 / 伤害技能连点守卫 → true = 放行
EndlessCultivationGame.prototype._checkSkillGates = function (skill, skillTree, equippedSkillId, isDamageSkill) {
    // 技能冷却（2026-12-23 领先型 VIP 平衡 §8.2③）：强攻型技能不能每回合无脑连发。
    // 起因：灵力是每秒百分比回复（2% + 装备 energyRegen，彩装精炼下秒回满）→ 重击 14 耗蓝形同虚设，
    // 每回合 1.3~1.4× 成为「VIP 碾压同级」的来源之一。冷却 2 回合 = 平均 1.15~1.2×，手动操作上限回归合理。
    // 数据驱动：只拦 metadata 里配了 cooldown 的技能（当前只有重击 powerStrike 全档），防御 / 恢复 buff 不受影响。
    // 冷却中：不扣蓝、不进回合（buff 不衰减），只提示。自动战斗不受影响（它只普攻）。
    const skillCooldown = skill.cooldown || 0;
    if (skillCooldown > 0) {
        const cds = this.transientState.battle.skillCooldowns
            || (this.transientState.battle.skillCooldowns = {});
        const cdLeft = cds[equippedSkillId] || 0;
        if (cdLeft > 0) {
            this.addBattleLog(`${skillTree.baseDisplayName || skill.name || '未知技能'}调整气息中（还需 ${cdLeft} 回合）！`);
            // 2026-12-28 用户定案：按钮灰显 + 剩余回合角标已是冷却提示，点击不再弹 toast——
            // toast 反而打断操作（灰的就行，玩家看一眼按钮就知道状态）。战斗日志保留（战斗记录里可查）。
            return false;
        }
    }
    // 确保有足够的灵力
    if (this.persistentState.player.energy < skill.energyCost) {
        this.addBattleLog(`灵力不足！需要${skill.energyCost}灵力`);
        return false;
    }
    // 连点守卫（2026-12-26 玩家 report「点击技能够快会发生攻击多次」）：伤害技能的上一发动画还没播完
    // （isAttacking）又点了一发 → 在进回合之前直接拒绝。以前会照常进回合、扣蓝，走到 battle2d 的
    // 「动画忙 → 同步结算」兜底 → 每点一次 = 多一刀伤害 + 多一整轮敌人反击。
    // 只拦伤害技能（有动画冲刺/飞行物的）；防御/恢复走 playDefenseAnimation / playCastAnimation
    // 不置 isAttacking，且防御要求「点下同一帧生效」，不拦。
    if (isDamageSkill && this.battleScene && this.battleScene.isAttacking) {
        return false;
    }
    return true;
};

// battle:skill 事件 payload（表现字段 battle-presentation.md §一.2）：按 imageId 查 SkillFx 表，
// 把 soundId / motion / voice 放进 payload，AudioManager / battle2d 按 payload 分发，不再靠 type + effectColor 反推猜。
// SkillFx 未加载 → fx 全 null（消费方自行 fallback）。只在灵力够、_beginCombatTurn 之后发。
EndlessCultivationGame.prototype._emitSkillEvent = function ({ skillType, skill, skillTree, skillLevel, equippedSkillId, displayName, fx, manual }) {
    const imageId = skill.imageId !== undefined ? skill.imageId : (skillTree.baseImageId ?? null);
    // P0 修（2026-12-23）：元素单一来源 = fx.element。之前读 skill.effectColor——数值表（realmSkills[].levels[]）里没有这个字段，
    // skillElement / 蓄力色 / 闪光色恒 fallback 蓝、getSkillElementType 恒 'wind'（命中爆点恒绿，横幅描边恒绿）。
    // fx 没有 element（SkillFx 未加载 → fx=null；树没配 baseImageId → 回落普攻项 element=null）→ 走旧链路 getSkillElementType(skill)，行为不变。
    const skillElement = (fx && fx.element) ? fx.element : this.getSkillElementType(skill);
    const skillEffectColor = (fx && fx.element) ? SkillFx.elementColorOf(fx) : (skill.effectColor || { r: 0, g: 0.5, b: 1 });
    if (typeof eventManager === 'undefined' || !eventManager) {
        return { imageId, skillElement, skillEffectColor };   // 事件不发，表现字段照常返回（两条分支共用）
    }
    // getSkillFx 契约：未知 / null → 普攻项，永不 undefined（所以 imageId 缺省时 soundId / motion 也有值）
    // S2 技能名语音：voice = 这棵树要不要念名（2026-12-23 全念模式起 24 个技能全 true，普攻 false）；voiceLine 缺省 baseDisplayName（「重击」），可配台词版；
    // voiceKey 预录念白（S6a）→ 表现层按玩家性别拼 assets/audio/voice/skills/{m|f}/<key>.mp3，null = 走 TTS。AudioManager 只在 manual !== false 时读。
    eventManager.emit('battle:skill', {
        skillType,
        skillId: equippedSkillId,
        skillName: displayName,
        energyCost: skill.energyCost,
        soundUrl: skill.soundUrl || null,
        imageId,
        soundId: fx ? fx.soundId : null,
        motion: fx ? fx.motion : null,
        voice: fx ? fx.voice === true : false,
        voiceLine: (fx && fx.voiceLine) || skillTree.baseDisplayName || displayName || null,
        voiceKey: (fx && fx.voiceKey) || null,
        manual,
        skillTreeType: skillTree.type || 'attack',
        skillElement,                                     // P0 修：= fx.element（非伤害技能路径也用；fx null 时走旧链路 getSkillElementType）
        timestamp: Date.now()
    });
    return { imageId, skillElement, skillEffectColor };
};

// 六种通用技能效果（伤害路径碰撞回调尾部 / 辅助路径结算尾部原本各有一份**完全重复**的块，2026-12-28 收成单一实现）：
// energyRecover（封顶 maxEnergy-energy，恢复 0 不记日志）/ immuneNextAttack / shield（含护盾特效）/
// effects（processSkillEffects 分发）/ buffs（player.buffs 追加）/ debuffs（enemy.debuffs 追加）。
EndlessCultivationGame.prototype._applySkillOutcomeEffects = function (skill) {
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
};

// 主流程（拆分后 = 编排层）：校验 → 门 → 进回合 → 发事件 → 伤害 / 辅助分支
EndlessCultivationGame.prototype._useSkillImpl = function(skillType = 'attack', opts = {}) {
    if (!this.transientState.battle.inBattle) {
        this.addBattleLog('只有在战斗模式中才能使用技能！');
        return;
    }

    // 单敌人已倒地（等 closeBattleModal 关窗的 2 秒里）：自动战斗 / 手动连点不再放技能
    if (typeof this._isSingleEnemyDefeated === 'function' && this._isSingleEnemyDefeated()) {
        return;
    }

    // 多敌人模式下使用技能（攻击指定目标）
    if (this.transientState.battle.battleMode === 'multi') {
        this.useSkillMultiEnemy(skillType, opts);
        return;
    }

    const resolved = this._resolveSkillToUse(skillType);
    if (!resolved) return;
    const { skill, skillTree, skillLevel, equippedSkillId, displayName } = resolved;

    const isDamageSkill = !!(skill.damageMultiplier || skill.criticalMultiplier);
    if (!this._checkSkillGates(skill, skillTree, equippedSkillId, isDamageSkill)) return;

    // 灵力足够：正式进入本回合（结算上一回合 buff 衰减 + 应用当前 buff）
    // 冷却钟只随攻击行动走（2026-12-28 玩家 report「使用一次辅助技能就会自己减少一回合冷却」）：
    // 辅助技能（防御/恢复/特殊）照常进回合（buff 衰减 / 药剂复位 / 回合开始结算不受影响），
    // 但不递减技能冷却——否则放一个辅助就白减一回合，辅助连放两下就能把强攻技的 2 回合冷却
    // 全部跳掉（§8.2③ 防连发的平衡目的落空）。普攻 / 伤害技能缺省递减。
    this._beginCombatTurn({ tickSkillCooldown: isDamageSkill });

    // 冷却登记放在 _beginCombatTurn 之后：递减发生在每个「新的」回合开始，本回合刚放的不能被自己消耗掉
    const skillCooldown = skill.cooldown || 0;
    if (skillCooldown > 0) {
        this.transientState.battle.skillCooldowns[equippedSkillId] = skillCooldown;
    }

    // ✅ 触发事件（battle:skill）；表现字段（imageId / 元素 / 颜色）由 emit 封装返回给两条分支共用
    const fx = (typeof SkillFx !== 'undefined' && SkillFx && typeof SkillFx.getSkillFx === 'function') ? SkillFx.getSkillFx(resolved.skill.imageId !== undefined ? resolved.skill.imageId : skillTree.baseImageId) : null;
    const manual = opts.manual !== false;
    const presentation = this._emitSkillEvent({ skillType, skill, skillTree, skillLevel, equippedSkillId, displayName, fx, manual });
    const imageId = presentation.imageId;
    const skillEffectColor = presentation.skillEffectColor;

    // ✅ 技能音效由AudioManager通过battle:skill事件自动播放

    // 两条分支各自编排（2026-12-28 拆函数）：伤害走碰撞回调动画、辅助走施法动画
    if (isDamageSkill) {
        this._useDamageSkill({ skillType, skill, skillLevel, displayName, fx, imageId, skillEffectColor });
    } else {
        this._useSupportSkill({ skillType, skill, skillLevel, fx });
    }
};

// === 伤害类技能分支（2026-12-28 拆函数自 _useSkillImpl）：纯函数式计算 + 碰撞回调动画 ===
// 行为逐行不变；原外层局部变量（skillType/skill/skillLevel/displayName/fx/imageId/skillEffectColor）改为入参。
EndlessCultivationGame.prototype._useDamageSkill = function ({ skillType, skill, skillLevel, displayName, fx, imageId, skillEffectColor }) {
        // ✅ 使用纯函数式计算伤害
        const context = this.buildCombatContext();
        if (!context) {
            console.error('❌ 构建战斗上下文失败');
            return;
        }

        const result = this.combatEngine.calculateSkillDamage(context, skillType, skill, skillLevel);

        // 提取计算结果
        const { hit, damage: playerDamage, isCrit: playerCrit, isLuckyStrike, critResult: playerCritResult } = result.data;

        // ✅ 技能释放前摇能量聚集特效
        if (this.battleScene && this.battleScene.player) {
            const chargePosition = this.battleScene.player.position.clone();
            chargePosition.y = 1.0;
            const skillColor3 = skillEffectColor;
            this.createSkillChargeEffect(chargePosition, skillColor3, 400);
        }

        // ✅ 技能释放时光照闪光
        this.lightFlash(2.5, 150, skillEffectColor);

        // S3：按 SKILL_FX.motion 分发动画（projectile / rush-multi / sword-rain；未知 → 旧冲刺）。回调契约不变。
        // imageId 单独传（fx 是表里的原行，不往里写东西）：飞行物拿技能图标当贴图
        this.playSkillAnimationByMotion(fx ? fx.motion : null, fx, isLuckyStrike, skillEffectColor,
            // 碰撞回调：到达敌人时显示伤害
            () => {
                // ✅ 应用能量消耗（使用纯函数式结果）
                this.persistentState.player.energy = result.updatedPlayer.energy;
                this.showEnergyChange(this.battleScene.player, -skill.energyCost);
                // ✅ 命中即写回敌人 hp（与飘字 / 血条同一回调，不再等 end 回调导致血条滞后）
                if (hit && playerDamage > 0) {
                    this.transientState.enemy.hp = result.updatedEnemy.hp;
                }

                if (hit) {
                    // v3.11：命中元素爆点退场（用户「所有的技能结束后都有最后线条和光圈，不太需要吧」+「有必要存在吗」）
                    // ——它是 S8.4d 之前时代的产物（当时命中几乎没有别的特效，它是唯一元素反馈）；现在命中已有
                    // 两层专用反馈（S4b motion 默认层贴图 + S8.1 命中包：火花/尘环/定格/抖屏），爆点是叠上去的
                    // 第三层装饰（环+粒子+三道斜切线，600ms 长尾）。删除 = 命中反馈只走专用层，`createSkillBurstEffect`
                    // 函数本体保留（battle2d-fx 生命期测试锁它；未来若要「指定元素大爆炸」可复用）但战斗链路不再调
                    this.showDamage(this.battleScene.enemy, playerDamage, playerCrit ? 'crit' : 'red');
                    this.playEnemyHitAnimation();
                    if (playerCrit) {
                        const critPercent = Math.floor((playerCritResult.multiplier - 1) * 100);
                        this.addBattleLog(`💥暴击！(+${critPercent}%) 你使用了${displayName}，对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);

                        // ✅ 暴击爆炸特效
                        if (this.battleScene && this.battleScene.enemy) {
                            const critPosition = this.battleScene.enemy.position.clone();
                            critPosition.y = 1.0;
                            this.createCriticalHitEffect(critPosition, 'red');
                        }

                        // ✅ 暴击时相机震动 + 红色光照闪光
                        this.cameraShake(0.1, 280);
                        this.lightFlash(3.5, 220, { r: 1.0, g: 0.7, b: 0.5 });
                    } else if (isLuckyStrike) {
                        this.addBattleLog(`你使用了${displayName}，触发了暴击！对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);

                        // ✅ 暴击爆炸特效
                        if (this.battleScene && this.battleScene.enemy) {
                            const critPosition = this.battleScene.enemy.position.clone();
                            critPosition.y = 1.0;
                            this.createCriticalHitEffect(critPosition, 'red');
                        }

                        // ✅ 幸运暴击也震动
                        this.cameraShake(0.1, 280);
                        this.lightFlash(3.5, 220, { r: 1.0, g: 0.7, b: 0.5 });
                    } else {
                        this.addBattleLog(`你使用了${displayName}，对${this.transientState.enemy.name}造成了${playerDamage}点伤害！`);
                    }
                } else {
                    this.addBattleLog(`你的${displayName}被${this.transientState.enemy.name}闪避了！`);
                    this.showDodge(this.battleScene.enemy, '闪避！');
                    // ✅ 闪避残影特效
                    if (this.battleScene && this.battleScene.enemy) {
                        const dodgePosition = this.battleScene.enemy.position.clone();
                        dodgePosition.y = 1.0;
                        this.createDodgeEffect(dodgePosition);
                        this.emitBattleFxEvent('battle:dodge-success', dodgePosition);
                    }
                }
                // 血条 / 灵力条：扣血、扣蓝与飘字同一回调刷新
                this.updateHealthBars();
            },
            // 结束回调：应用状态、触发反击
            () => {
                if (playerDamage > 0 && hit) {
                    // ✅ 应用伤害到敌人（使用纯函数式结果；命中回调已写入，这里保持幂等）
                    this.transientState.enemy.hp = result.updatedEnemy.hp;
                    if (this.transientState.enemy.hp <= 0) {
                        // ✅ 技能击杀特效
                        if (this.battleScene && this.battleScene.enemy) {
                            const killPosition = this.battleScene.enemy.position.clone();
                            killPosition.y = 1.0;
                            this.createKillEffect(killPosition);
                            this.emitBattleFxEvent('battle:kill', killPosition);
                        }
                        // ✅ 技能击杀时强烈震动 + 彩色闪光
                        this.cameraShake(0.12, 400);
                        this.lightFlash(4.0, 300, skillEffectColor);
                        this.enemyDefeated();
                        // enemyDefeated 可能置位 enemyDefeated / 多敌人移除目标：立刻再刷一次血条，让扣空演出开始
                        this.updateHealthBars();
                        // 单敌人模式：战斗结束，无需反击
                        // 多敌人模式：继续让剩余敌人反击
                        if (this.transientState.battle.battleMode !== 'multi') {
                            return;
                        }
                    }
                }
                // 应用buff/debuff等效果（2026-12-28 拆函数：通用效果单一实现，原两路重复块收成 _applySkillOutcomeEffects）
                this._applySkillOutcomeEffects(skill);
                // 敌人反击
                this.triggerEnemyCounterattack();
            },
            imageId
        );
        return;
};

// === 非伤害类技能分支（2026-12-28 拆函数自 _useSkillImpl）：纯函数式组合结算 + 施法动画 ===
// 行为逐行不变；原外层局部变量（skillType/skill/skillLevel/fx）改为入参，handleSkillEffect 闭包照旧。
EndlessCultivationGame.prototype._useSupportSkill = function ({ skillType, skill, skillLevel, fx }) {

    // 技能效果处理函数
    const handleSkillEffect = () => {
        // ✅ 使用纯函数式计算
        if (this.combatEngine && this.combatContextBuilder) {
            // 构建战斗上下文
            const context = this.buildCombatContext();
            if (!context) {
                console.error('❌ 构建战斗上下文失败');
                this.addBattleLog('战斗引擎未就绪，请刷新页面');
                return;
            }

            // 防御 / 治疗 / 闪避 组合结算（2026-12-20：之前是 if / else-if 三选一，
            // 15 个双效果等级的第二种永远不生效——春风化雨 lv4 的治疗、追风步 lv2+ 的闪避）。
            // 顺序固定 防御 → 治疗 → 闪避，灵力只扣一次，data.effects 列出每个生效的效果。
            const result = this.combatEngine.calculateSupportSkill(context, skillType, skill, skillLevel);

            if (result && result.success) {
                // 应用结果到玩家状态（合并后的 updatedPlayer：energy / hp / defense* / dodge* 一次写回）
                this.persistentState.player.energy = result.updatedPlayer.energy;
                if (result.updatedPlayer.hp !== undefined) this.persistentState.player.hp = result.updatedPlayer.hp;
                if (result.updatedPlayer.defenseActive !== undefined) {
                    this.persistentState.player.defenseActive = result.updatedPlayer.defenseActive;
                    this.persistentState.player.defenseBonusValue = result.updatedPlayer.defenseBonusValue;
                }
                if (result.updatedPlayer.dodgeActive !== undefined) {
                    this.persistentState.player.dodgeActive = result.updatedPlayer.dodgeActive;
                    this.persistentState.player.dodgeBonus = result.updatedPlayer.dodgeBonus;
                }

                // 日志：每个效果一行 + 表现（飘字 / 特效）按效果类型各来一次
                result.logs.forEach(log => this.addBattleLog(log));
                const applied = new Set(result.data.effects.map(e => e.kind));
                if (applied.has('heal')) {
                    this.showDamage(this.battleScene.player, result.data.healAmount, 'green');
                    if (typeof this.createHealEffect === 'function') this.createHealEffect();
                }
                if (applied.has('dodge') && this.battleScene && this.battleScene.player && typeof this.createDodgeEffect === 'function') {
                    const playerPosition = this.battleScene.player.position.clone();
                    playerPosition.y = 1.0;
                    this.createDodgeEffect(playerPosition);
                }

                // 触发事件（battle:defense / battle:heal / battle:dodge 各一条）
                result.events.forEach(event => {
                    if (typeof eventManager !== 'undefined') {
                        eventManager.emit(event.type, event.data);
                    }
                });
            } else if (result && result.error === '灵力不足') {
                // 灵力不足：和以前一样只记日志、不动状态（useSkill 入口已校验过一次，这里是引擎的二次守卫）
                this.addBattleLog(result.logs[0]);
                return;
            } else if (result && result.error === '未知技能效果') {
                // 引擎不认识的效果组合（如只有 damageBuff / allStatsBonus 的万象归一）：
                // 技能已经释放（进回合、发事件），灵力照扣、日志说明，然后继续走下面的通用效果处理
                // （energyRecover / buffs / shield …），不再把它们一起跳掉。
                this.addBattleLog(result.logs[0]);
                this.persistentState.player.energy = Math.max(0, this.persistentState.player.energy - skill.energyCost);
                if (this.battleScene && this.battleScene.player && typeof this.showEnergyChange === 'function') {
                    this.showEnergyChange(this.battleScene.player, -skill.energyCost);
                }
            } else {
                // 引擎不可用 / 返回了无法识别的结果：快速失败（2026-12 删除了"降级到旧逻辑"的 fallback——
                // 它绕过 CombatEngine 直接改 persistentState，是平衡验证的盲区）。日志给玩家，状态不动。
                console.error('战斗引擎未返回技能结算结果:', skillType, skill && skill.id, result);
                this.addBattleLog('战斗引擎未就绪，请刷新页面');
                return;
            }
        } else {
            // 引擎本身没挂上（CombatEngine.js / CombatContextBuilder.js 未加载）：同样快速失败，不走旧逻辑
            console.error('战斗引擎未加载，无法使用技能:', skillType);
            this.addBattleLog('战斗引擎未就绪，请刷新页面');
            return;
        }

        // 处理其他效果（护盾、能量恢复、buff/debuff等）——2026-12-28 拆函数：与伤害路径共用 _applySkillOutcomeEffects
        // （差异收敛：辅助路径原来没有「恢复了0点灵力」的 >0 守卫，统一后不再记空日志）
        this._applySkillOutcomeEffects(skill);
    };

    // S3：非伤害技能也有起手——结算完播施法动画（cast-aura / cast-heal / cast-self，玩家不出手）。
    // 有 defenseBonus 仍走 playDefenseAnimation(cb)：点下按钮同一帧进入防御的契约不变，施法动画叠在它之后。
    // typeof 守卫：旧 battle2d.js / 沙箱没有 playCastAnimation 时结算照常
    const castMotion = fx ? fx.motion : null;
    const playCast = () => {
        if (castMotion && typeof this.playCastAnimation === 'function') this.playCastAnimation(castMotion, fx, null);
    };
    if (skill.defenseBonus) {
        this.playDefenseAnimation(handleSkillEffect);
        playCast();
    } else {
        handleSkillEffect();
        playCast();
    }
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
                this.showDodge(this.battleScene.player, '闪避！');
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
                        if (this.battleScene && this.battleScene.player) {
                            const shieldBreakPosition = this.battleScene.player.position.clone();
                            shieldBreakPosition.y = 1.0;
                            this.createShieldBreakEffect(shieldBreakPosition);
                            this.emitBattleFxEvent('battle:shield-break', shieldBreakPosition);
                        }
                    }
                }
                if (actualDamage > 0) {
                    this.persistentState.player.hp -= actualDamage;
                    if (this.persistentState.player.hp < 0) this.persistentState.player.hp = 0;
                    this.playPlayerHitAnimation();
                    this.showDamage(this.battleScene.player, actualDamage, 'red');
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
        },
        // S4a：命中特效 opts（表现层在命中那一刻放 fx-burst + 玩家闪白；暴击叠光柱，BOSS 放大 + 抖屏；闪避不放）
        { crit: enemyCrit === true, boss: this.transientState.enemy.isBoss === true, hit: enemyHit === true }
    );
};

// 敌人被击败
// 单敌人模式的「敌人已倒地」判定：enemyDefeated() 已结算过（_defeated 标）或 hp 已 ≤ 0。
// 用途：attackEnemy / useSkill / AutoBattleController 在 closeBattleModal 的 2 秒延迟窗口内不再出手。
// 多敌人模式（副本 / 群战）按目标各自的 hp 结算，不用这个。
EndlessCultivationGame.prototype._isSingleEnemyDefeated = function () {
    const b = this.transientState && this.transientState.battle;
    if (!b || b.battleMode === 'multi') return false;
    const e = this.transientState.enemy;
    if (!e) return false;
    return e._defeated === true || (typeof e.hp === 'number' && e.hp <= 0);
};

// 击杀经验（2026-12-23 资源墙 §10.1④）：玩家总等级 × 20 × min(1.5, 怪等级 ÷ 玩家总等级)。
// 越级经验封顶——怪级 ≤1.5×玩家级时与旧公式（怪等级×20）逐位相同，超出部分不再无上限。
// 越级越多怪攻越高本就越难，旧公式还给指数级经验 = 激励玩家去打自己打不动的怪（还升级回满血）。
// 总等级取不到（测试桩缺 realm/metadata 抛错或返回非正数）→ 退化为旧公式（怪等级×20），行为不变。
EndlessCultivationGame.prototype._calculateKillExp = function (enemyLevel, expMultiplier) {
    const lv = Math.max(1, Math.floor(Number(enemyLevel) || 1));
    const mult = Number(expMultiplier) || 1;
    let playerLevel = null;
    try {
        const v = this.calculateTotalLevel?.();
        if (Number.isFinite(v) && v > 0) playerLevel = Math.max(1, Math.floor(v));
    } catch { playerLevel = null; }                     // 桩缺 realm / metadata：按旧公式
    if (!playerLevel) return Math.floor(lv * 20 * mult);
    return Math.floor(playerLevel * 20 * Math.min(1.5, lv / playerLevel) * mult);
};

EndlessCultivationGame.prototype.enemyDefeated = function() {
    // 单敌人模式重入保护：敌人已倒地（倒地动画 + 奖励已发）又被打了一下（自动战斗 / 手动连点在 closeBattleModal
    // 的 2 秒延迟窗口内）→ 不再重复发奖励 / 事件 / 日志，只保留这一次击杀。多敌人模式按目标逐个结算，不受影响。
    // 只看 _defeated 标（不能看 hp：第一次进来时 hp 刚被扣到 ≤ 0）。标打在 transientState.enemy 上
    // （不依赖 battleScene 是否存在）；进新战斗时 enemy 是新对象，自然复位。
    if (this.transientState.battle.battleMode !== 'multi') {
        if (!this.transientState.enemy) return;
        if (this.transientState.enemy._defeated) return;
        this.transientState.enemy._defeated = true;
    }

    // 多敌人模式
    if (this.transientState.battle.battleMode === 'multi') {
        const targetIndex = this.transientState.battle.selectedTargetIndex || 0;
        const target = this.transientState.enemies?.[targetIndex];
        if (target) {
            this.addBattleLog(`${target.name}被击败了！`);
            // 倒地动画 + 移除立绘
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
            expGained: this._calculateKillExp(this.transientState.enemy.level, expMultiplier),
            timestamp: Date.now()
        });
    }

    // ✅ 图鉴记录由CollectionSystem通过battle:victory事件自动处理

    // 显示敌人倒地的画面
    this.showEnemyDefeatedAnimation();

    // 设置敌人被击败状态
    if (this.battleScene) {
        this.battleScene.enemyDefeated = true;
    }

    // ✅ 胜利音效由AudioManager通过battle:victory事件自动播放

    // 获得经验（2026-12-23 资源墙 §10.1④：越级经验封顶——原来 = 怪等级×20 无上限，
    // 杀 200 级怪 4000 经验 → 每杀 4~5 只升一级 + 升级回满血，越级刷怪成了最快的升级方式，
    // 等级压制的激励循环整个是反的。现在 = 玩家总等级×20×min(1.5, 怪级/玩家级)：
    // 怪级 ≤1.5×玩家级时与旧公式逐位相同（同级/打自己带的玩家零感知），越级超出部分封顶 1.5 倍——
    // 「打更深的怪更划算」保留（仍比同级 1.5 倍/只），但不再指数级。
    const expMultiplier = this.transientState.enemy.expMultiplier || 1;
    const expGained = this._calculateKillExp(this.transientState.enemy.level, expMultiplier);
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
    const herbsGained = Math.floor((this.transientState.enemy.level * 5 + this.combatEngine.rand() * 5) * resourceMultiplier);
    const ironGained = Math.floor((this.transientState.enemy.level * 2 + this.combatEngine.rand() * 3) * resourceMultiplier);
    const spiritStonesGained = Math.floor((this.transientState.enemy.level * 1 + this.combatEngine.rand() * 2) * resourceMultiplier);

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
        this.showDamage(this.battleScene.player, actualHpRecovered, 'green');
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

    // 检查升级（2026-12-29 玩家「秘境战斗过程中不应该升级」：副本内每杀一只怪不再当场升级——
    // exp 照常累加，升级检查延后到副本收尾统一结算（单挑通关 giveReward / 波次通关 completeWaveDungeon，
    // 两处本就调 checkLevelUp）。野外战斗不受影响，保持当场升级。副本判定与下方胜利转发同源：this.dungeon.currentDungeon）
    if (!(this.dungeon && this.dungeon.currentDungeon)) {
        this.checkLevelUp();
    }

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
    // 幂等守卫（2026-12-29 多敌死亡结算补齐后需要）：同步路径（checkMultiBattleEnd defeat 分支）与
    // 反击队尾结算可能都触发——重复调用会重复发 battle:defeat、重复扣 20% 经验、重复弹 defeat 演出。
    // 首次调用即置 playerDefeated 标志，再进直接 no-op。
    if (this.battleScene?.playerDefeated) return;
    if (this.transientState.battle.inBattle === false) return;   // 副本败北链 onBattleDefeat 已把 inBattle 复位

    // ✅ 触发事件
    if (typeof eventManager !== 'undefined' && eventManager) {
        eventManager.emit('battle:defeat', {
            enemy: this.transientState.enemy.name,
            expLoss: Math.floor(this.persistentState.player.exp * 0.2),
            timestamp: Date.now()
        });
    }

    if (this.battleScene) {
        this.battleScene.playerDefeated = true;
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

    // 销毁战斗壳（battleScene）。单一入口在 map.js::_disposeSceneShells，和 restoreMapScene 共用
    if (typeof this._disposeSceneShells === 'function') {
        this._disposeSceneShells();
    } else if (this.battleScene && this.battleScene.engine) {
        try { this.battleScene.engine.dispose(); } catch (e) { console.log('清理战斗场景引擎时出错:', e); }
        this.battleScene = null;
    }

    // 清理容器
    const container = document.getElementById('battle-scene-container');
    if (container) {
        while (container.firstChild) {
            container.removeChild(container.firstChild);
        }
    }

    // ✅ 最后重置战斗状态
    if (this.transientState.battle) {
        this.transientState.battle.inBattle = false;
    }

    // 恢复地图场景
    this.restoreMapScene();
};

// 显示敌人被击败动画
EndlessCultivationGame.prototype.showEnemyDefeatedAnimation = function() {
    if (!this.battleScene || !this.battleScene.enemy) return;

    const enemy = this.battleScene.enemy;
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

// 自动战斗已移交 src/combat/AutoBattlePolicy.js（纯决策）+ AutoBattleController.js（定时调度）；
// game.js 的 toggleAutoBattle / startAutoBattle / stopAutoBattle 是唯一入口。
// 这里不再定义同名 prototype 方法，避免加载顺序覆盖 class 方法。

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
                this.showDamage(this.battleScene.player, healAmount, 'green');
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

// 自动战斗技能快照（2026-12-28「智能技能选择 AI」）：把「装备了什么技能 / 冷却还剩几回合 /
// 灵力够不够 / 血量比」打包给 AutoBattlePolicy——策略层只做判定，不直接摸 game 内部结构
// （§架构分层：Policy 无状态不碰 game，Controller 只转发快照）。
// 槽位名与 equipped 技能槽一一对应：attack / defense / recovery / special。
// 灵力快照用「当前灵力」（Controller tick 时传入的 energy 同源）；冷却读 transientState.battle.skillCooldowns
EndlessCultivationGame.prototype._autoBattleSkillSnapshot = function () {
    const player = this.persistentState?.player;
    const equipped = player?.skills?.equipped;
    if (!equipped) return null;                              // 没有装备槽结构（旧档/桩）→ 不启用技能档位

    const cds = this.transientState?.battle?.skillCooldowns || {};
    const hpRatio = (() => {
        try {
            const st = this.getActualStats();
            return st?.maxHp > 0 ? Math.max(0, Math.min(1, player.hp / st.maxHp)) : 1;
        } catch { return 1; }
    })();

    const readSlot = (type) => {
        const id = equipped[type];
        if (!id) return null;                                // 槽位没装技能
        const level = player.skills.levels?.[id] || 0;
        if (level === 0) return null;                        // 未学习（装备了但没升级）
        const tree = this.metadata?.realmSkills?.find(t => t.id === id);
        if (!tree) return null;
        const data = tree.levels?.[level - 1];
        if (!data) return null;
        return {
            id,
            name: tree.baseDisplayName || data.name || id,
            damageMultiplier: data.damageMultiplier,
            criticalMultiplier: data.criticalMultiplier,
            energyCost: data.energyCost || 0,
            cooldown: data.cooldown || 0,
            cooldownLeft: cds[id] || 0,
        };
    };

    return {
        skills: {
            attack: readSlot('attack'),
            defense: readSlot('defense'),
            recovery: readSlot('recovery'),
            special: readSlot('special'),
        },
        playerHpRatio: hpRatio,
    };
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

// 处理回合开始时的buff效果（2026-12-28 L145 路径切换：数学核心 = CombatEngine.processBuffsAtTurnStart
// 纯函数，单一真相源——此前 prototype 本地实现与引擎版语义漂移（skillCostReduce 引擎版是赋值覆盖
// 而非 max 聚合、无 90% 封顶），且引擎版没被运行时执行（「测镜像不测源码」）。编排层职责：把 player
// 交给引擎、把结果写回；事件 / 日志 / DOM 集成仍在 combatlogic（§架构分层注释见文件头）
EndlessCultivationGame.prototype.processBuffsAtTurnStart = function() {
    const player = this.persistentState?.player;
    if (!player) return;

    const engine = _getCombatEngine(this, 'processBuffsAtTurnStart');
    if (!engine) {
        player.tempAttackBonus = 0;
        player.tempDefenseBonus = 0;
        player.tempAccuracyBonus = 0;
        player.tempSkillCostReduce = 0;
        for (const buff of (player.buffs || [])) {
            if (buff.type === 'allStatsBonus') {
                player.tempAttackBonus += buff.value || 0;
                player.tempDefenseBonus += buff.value || 0;
            } else if (buff.type === 'skillCostReduce') {
                player.tempSkillCostReduce = Math.max(player.tempSkillCostReduce, buff.value || 0);
            }
        }
        player.tempSkillCostReduce = Math.min(0.9, player.tempSkillCostReduce);
        return;
    }
    const result = engine.processBuffsAtTurnStart({ player });

    // 引擎返回「应清零后累加」的四项临时加成，写回 player（与原 prototype 就地实现行为等价：
    // 无 buff 时引擎返回全 0，等价于原「先清零」段）
    player.tempAttackBonus = result.updatedPlayer.tempAttackBonus;
    player.tempDefenseBonus = result.updatedPlayer.tempDefenseBonus;
    player.tempAccuracyBonus = result.updatedPlayer.tempAccuracyBonus;
    player.tempSkillCostReduce = result.updatedPlayer.tempSkillCostReduce;
};

/**
 * 玩家行动开始：结算上一回合的 buff 衰减，再应用当前 buff。
 * 只在一个“玩家行动”的入口调用一次（普通攻击 / 技能），避免重复衰减。
 * @param {Object} [opts]
 * @param {boolean} [opts.tickSkillCooldown=true] 是否递减技能冷却（2026-12-28 玩家 report）：
 *   冷却钟只随攻击行动（普攻 / 伤害技能）走；辅助技能传 false——它们照常进回合，
 *   但放一个辅助就白减一回合冷却 = 「辅助连放两下跳掉强攻技 2 回合冷却」，§8.2③ 防连发落空。
 */
EndlessCultivationGame.prototype._beginCombatTurn = function(opts = {}) {
    const tickSkillCooldown = opts.tickSkillCooldown !== false;
    if (this._combatTurnActive) {
        // 上一回合没有显式结束（例如敌人被秒杀、直接胜利）——补一次衰减
        this._combatTurnActive = false;
        this.processBuffDecay();
    }
    this._combatTurnActive = true;
    // 技能冷却递减（2026-12-23 平衡 §8.2③）：每个玩家攻击回合消耗 1 层（辅助技能回合不递减，见 opts）。
    // 减到 0 直接 delete：冷却表是「冷却中」的唯一事实源，残留 0 值条目没有意义（UI 判 cdLeft > 0）
    if (tickSkillCooldown) {
        const cds = this.transientState?.battle?.skillCooldowns;
        if (cds) {
            for (const id of Object.keys(cds)) {
                if (cds[id] > 0) cds[id]--;
                if (cds[id] <= 0) delete cds[id];
            }
        }
    }
    // 药剂「每回合 1 瓶」标记复位（§10.1⑤）
    const pu = this.transientState?.battle?.potionsUsed;
    if (pu) { delete pu.healThisTurn; delete pu.energyThisTurn; }
    this._tickPotionBuffs();   // buff 药水回合计时（2026-12-29 用户定案：回合制生效，attack/defense/speed 5 回合到期回收）
    this.processBuffsAtTurnStart();
};

// 处理回合结束时的buff/debuff衰减（2026-12-28 L145 路径切换：数学核心 = CombatEngine.processBuffDecay。
// 引擎版会产出 battle:buffExpired / battle:debuffExpired 事件对象，但 prototype 版从未发过——为行为
// 等价这里**不透传**（原版没有的行为不新增），事件对象留给未来「buff 到期 UI 提示」feature 用。
// 敌人 debuffs 写回带防御：多敌人模式 transientState.enemy 可能为空（与原版同款守卫）
EndlessCultivationGame.prototype.processBuffDecay = function() {
    const player = this.persistentState?.player;
    const enemy = this.transientState?.enemy;

    const engine = _getCombatEngine(this, 'processBuffDecay');
    if (!engine) {
        // 回退（测试桩无引擎）：旧 prototype 就地实现（行为逐位等价）
        if (Array.isArray(player?.buffs)) {
            player.buffs = player.buffs.filter(buff => {
                buff.turns--;
                if (buff.turns <= 0) { this.addBattleLog(`${buff.type}效果已消失`); return false; }
                return true;
            });
        }
        if (enemy && Array.isArray(enemy.debuffs)) {
            enemy.debuffs = enemy.debuffs.filter(debuff => {
                debuff.turns--;
                if (debuff.turns <= 0) { this.addBattleLog(`敌人的${debuff.type}效果已消失`); return false; }
                return true;
            });
        }
        if (player) {
            player.tempAttackBonus = 0;
            player.tempDefenseBonus = 0;
            player.tempAccuracyBonus = 0;
            player.tempSkillCostReduce = 0;
        }
        return;
    }
    const result = engine.processBuffDecay({
        player: player || {},
        enemy: enemy || {},
    });

    if (player) {
        player.buffs = result.updatedPlayer.buffs;
        player.tempAttackBonus = 0;
        player.tempDefenseBonus = 0;
        player.tempAccuracyBonus = 0;
        player.tempSkillCostReduce = 0;
        for (const log of result.logs) this.addBattleLog(log);
    }
    if (enemy) {
        enemy.debuffs = result.updatedEnemy.debuffs;
        for (const log of result.logs) this.addBattleLog(log);   // 敌方日志同源透传（原版就有「敌人的X效果已消失」）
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

    // 技能冷却清零（2026-12-23 平衡 §8.2③：冷却只跨回合，不跨战斗）
    if (this.transientState.battle) {
        this.transientState.battle.skillCooldowns = {};
        // 战斗内用药计数清零（2026-12-23 资源墙 §10.1⑤：每场限 3 瓶是「每场」）
        this.transientState.battle.potionsUsed = null;
    }

    // ✅ 清理玩家战斗状态
    if (this.persistentState.player) {
        this.persistentState.player.shieldValue = 0;  // 护盾值
        this.persistentState.player.defenseActive = false;  // 防御姿态
        this.persistentState.player.defenseBonusValue = 0;  // 防御加成
        this.persistentState.player.dodgeActive = false;  // 闪避姿态
        this.persistentState.player.dodgeBonus = 0;  // 闪避加成
        this.persistentState.player.immuneNextAttack = false;  // 免疫下次攻击
        this.persistentState.player.buffs = [];  // 持续增益
        this._reclaimPotionBuffSlot();   // buff 药水增益槽回收（2026-12-29 回合制改造：luck 整场，战斗结束统一回收）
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

        // 命中特效
        if (this.battleScene?.battleEnemies?.[targetIndex]) {
            this.showDamage(this.battleScene.battleEnemies[targetIndex], result.data.damage, result.data.isCrit ? 'crit' : 'red');
        }
    } else {
        this.addBattleLog(`攻击${this.transientState.enemies[targetIndex].name}但未命中！`);
    }

    // 检查目标是否被击败
    if (this.transientState.enemies[targetIndex].hp <= 0) {
        this.addBattleLog(`${this.transientState.enemies[targetIndex].name}被击败了！`);
        // 移除立绘（倒下动画在 battle2d 里）
        if (this.battleScene?.removeEnemyModel) {
            this.battleScene.removeEnemyModel(targetIndex);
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
EndlessCultivationGame.prototype.useSkillMultiEnemy = function(skillType = 'attack', opts = {}) {
    const targetIndex = this.transientState.battle.selectedTargetIndex || 0;
    const target = this.transientState.enemies?.[targetIndex];
    const targetMesh = this.battleScene?.battleEnemies?.[targetIndex];

    if (!target || target.hp <= 0) {
        this.addBattleLog('无效目标！');
        return;
    }

    // 保存当前单敌人引用
    const savedEnemy = this.transientState.enemy;
    const savedEnemyMesh = this.battleScene?.enemy;

    // 临时设置为选中的目标（让现有useSkill正常工作）
    this.transientState.enemy = target;
    if (this.battleScene) {
        this.battleScene.enemy = targetMesh;
    }

    // 临时切换为单敌人模式，防止 useSkill 再次路由到这里
    const savedBattleMode = this.transientState.battle.battleMode;
    this.transientState.battle.battleMode = 'single';
    this.useSkill(skillType, opts);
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
    // 2026-12-29 玩家 report「玩家血扣光了还站着」：多敌反击链此前没有任何死亡结算——
    // attackEnemyTargeted 里的 checkMultiBattleEnd 是同步执行，反击还是 setTimeout 排队（800ms/只），
    // 查的还是反击前的满血；之后每只敌人的扣血散在各自回调里，没有任何人再看玩家 hp。
    // 修法 = 队列门 + 队尾结算：每只敌人出手前查玩家 hp（≤0 直接跳过，不再鞭尸），
    // 全部反击 + 能量回复之后统一做死亡检查（playerDefeated 幂等，inBattle 已复位时 no-op）。
    const delayBetweenAttacks = 800;
    aliveEnemies.forEach(({ enemy, index }, queuePos) => {
        setTimeout(() => {
            // 玩家已被先前的反击打死：后续敌人不再出手（与单敌链同语义——倒地即战斗结束）
            if (this.persistentState.player.hp <= 0) return;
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
        // 统一死亡结算（2026-12-29）：反击全部落地后看一眼玩家 hp——被反击打死必须进败北链
        // （playerDefeated：battle:defeat 事件 / 倒地动画 / 副本 onBattleDefeat 强制退出）。
        // 单敌链在命中回调尾查（L583），多敌链此前漏了这一眼。
        if (this.persistentState.player.hp <= 0) this.playerDefeated();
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

    // 播放攻击动画（临时设置 battleScene.enemy 为该敌人）
    const savedEnemyMesh = this.battleScene?.enemy;
    const enemyMesh = this.battleScene?.battleEnemies?.[enemyIndex];
    if (this.battleScene) this.battleScene.enemy = enemyMesh;

    this.playEnemyAttackAnimation(
        () => {
            // 命中回调
            if (finalDamage > 0) {
                this.persistentState.player.hp = Math.max(0, this.persistentState.player.hp - finalDamage);
                const critText = result.data.isCrit ? '暴击！' : '';
                this.addBattleLog(`${critText}${enemy.name}对你造成了${finalDamage}点伤害！`);
                this.playPlayerHitAnimation();
                if (this.battleScene?.player) {
                    this.showDamage(this.battleScene.player, finalDamage, 'red');
                }
            } else if (damage > 0) {
                this.addBattleLog(`${enemy.name}的攻击被护盾完全抵挡！`);
            }
        },
        () => {
            // 完成回调：恢复引用
            if (this.battleScene) this.battleScene.enemy = savedEnemyMesh;
        },
        // S4a：命中特效 opts（多敌人：攻击者临时挂在 battleScene.enemy 上，表现层放 fx-burst 到玩家躯干；闪避不放）
        { crit: result.data.isCrit === true, boss: enemy.isBoss === true, hit: result.data.isHit !== false }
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

    // 高亮目标（脚底金圈 + 非目标压暗）
    if (this.battleScene?.highlightTarget) {
        this.battleScene.highlightTarget(index);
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
            if (this.battleScene) {
                this.battleScene.enemy = this.battleScene.battleEnemies?.[i];
            }
            // 更新高亮
            if (typeof this.highlightTarget === 'function') {
                this.highlightTarget(i);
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
        // 宠物语音（§十七）：冲锋起点发事件（AudioManager 查 PetVoiceBank——真人 wav 缺 → TTS 一句话版；6s 冷却）
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('battle:pet-attack', { petId: pet.typeId || null, timestamp: Date.now() });
        }
        this.playPetAttackAnimation(() => {
            // 日志
            result.logs.forEach(log => this.addBattleLog(log));

            // 伤害数字
            const targetIndex = decision.targetIndex;
            const targetMesh = this.battleScene?.battleEnemies?.[targetIndex] || this.battleScene?.enemy;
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
        },
        // S4a：命中特效 opts——target = 多敌人时 battleEnemies[目标下标]，否则 battleScene.enemy（场景没建好 → undefined，表现层自己回落），
        //   crit 来自 calculatePetAttack（灵宠必中，没有 hit），color = pets[i].color（{r,g,b}，表现层转 int 给 fx-slash tint）
        {
            target: (this.battleScene?.battleEnemies || [])[decision.targetIndex] || this.battleScene?.enemy,
            crit: result.data.isCrit === true,
            color: pet.color
        });

        // 每轮只让一只宠物攻击（简化动画时序）
        return;
    }
};
