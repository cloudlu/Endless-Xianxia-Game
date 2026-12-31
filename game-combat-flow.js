// game-combat-flow.js — 战斗流程与成长域（自 game.js class 拆出；行为零变化）
//
// 分工：战败/升级/属性/战力/突破 + CombatEngine 集成 attackEnemy + 战斗日志/逃跑（2026-12-29 TODO L116）
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined') return;
    const P = EndlessCultivationGame.prototype;

    P.showPlayerDefeatedAnimation = function () {
        if (!this.battleScene || !this.battleScene.player) return;
        
        const player = this.battleScene.player;
        
        // 玩家倒地动画
        let animationProgress = 0;
        const animationDuration = 1000; // 动画持续时间（毫秒）
        const startTime = Date.now();
        const originalPosition = player.position.clone();
        const originalRotation = player.rotation.clone();
        
        const defeatAnimation = () => {
            const elapsed = Date.now() - startTime;
            animationProgress = Math.min(elapsed / animationDuration, 1);
            
            // 玩家逐渐倒下
            const fallProgress = animationProgress;
            
            // 位置：逐渐降低
            player.position.y = originalPosition.y - fallProgress * 1.5;
            
            // 旋转：逐渐向前倒下
            player.rotation.z = originalRotation.z + fallProgress * Math.PI / 2;
            
            if (animationProgress < 1) {
                requestAnimationFrame(defeatAnimation);
            }
        };
        
        defeatAnimation();
    }

    /**
     * 升到指定等级所需经验（按【总等级】，2026-12-19 起；传 realm.currentLevel 会跨大境界后一杀多级）。
     * 旧实现按 maxExp *= 1.5 指数增长（100 → 2.5M 只需 24 级），后期必然卡死。
     * 改为多项式曲线：EXP_BASE × 总等级^EXP_EXPONENT（1.40，2026-12-23 四轮：1.35→1.40，
     * 升级频率 5.8→7.3 只/级@T96 降 26%——「几只一级」体感修复；到化神总时长 9.8→10.5 天 +7%，
     * 因为瓶颈在突破石闸(62,411 颗≈7.9 天)不在经验，多出的 0.7 天本来也要在石头闸排队）。
     * 早期节奏接近原版，后期增长可控。
     */
    P.getExpRequiredForLevel = function (level = this.calculateTotalLevel()) {
        if (typeof window !== 'undefined' && window.Progression) {
            return window.Progression.expRequiredForLevel(level);
        }
        const lv = Math.max(1, Math.floor(Number(level) || 1));
        // 降级路径（无 Progression 的测试沙箱 / 旧环境）：与 Progression.EXP_EXPONENT 保持同值（改曲线两处同步）
        const exponent = (typeof Progression !== 'undefined' && Progression.EXP_EXPONENT) || 1.40;
        return Math.floor(40 * Math.pow(lv, exponent));
    }

    // 检查升级（支持一次获得大量经验连升多级）
    P.checkLevelUp = function () {
        const player = this.persistentState.player;
        if (!player || !player.realm) return;

        const realm = player.realm;
        const currentRealmConfig = this.metadata.realmConfig[realm.currentRealm];
        if (!currentRealmConfig) return;
        const currentStageConfig = currentRealmConfig.stages[realm.currentStage - 1];
        if (!currentStageConfig) return;

        // 旧存档迁移：maxExp 仍是旧指数曲线的天文数字，重置为当前等级对应的新曲线值
        // （不在此处截断 exp：溢出的经验应通过下面的循环转换为等级）
        this._migratePlayerProgress(false);

        const realmBonus = {
            0: { hp: 20, atk: 3, def: 2, energy: 10 },  // 武者
            1: { hp: 30, atk: 4, def: 3, energy: 15 },  // 炼气
            2: { hp: 50, atk: 6, def: 4, energy: 20 },  // 筑基
            3: { hp: 80, atk: 10, def: 6, energy: 30 }, // 金丹
            4: { hp: 120, atk: 15, def: 10, energy: 50 }, // 元婴
            5: { hp: 200, atk: 25, def: 15, energy: 80 }  // 化神
        };
        const bonus = realmBonus[realm.currentRealm] || realmBonus[0];

        let levelUps = 0;
        // 单次最多结算 10 级，避免异常经验值造成死循环/刷屏
        while (player.exp >= player.maxExp && realm.currentLevel < currentStageConfig.levelCap && levelUps < 10) {
            levelUps++;
            const oldLevel = realm.currentLevel;
            realm.currentLevel++;
            player.exp -= player.maxExp;
            player.maxExp = this.getExpRequiredForLevel(this.calculateTotalLevel());

            // 提升属性
            player.attack += bonus.atk;
            player.defense += bonus.def;
            player.maxHp += bonus.hp;
            player.luck += 1;
            player.maxEnergy += bonus.energy;

            // 升级时恢复 30%（2026-12-23 资源墙 §10.1③：原来升一级瞬间满血满蓝——越级刷怪每杀 4~5 只就升一级，
            // 场场被「升级回满」清零损耗，等级压制形同虚设。30% = 有缓解但不清场，战斗里连升几级也攒得住损耗）
            const actualStats = this.getActualStats();
            player.hp = Math.min(actualStats.maxHp, player.hp + Math.floor(actualStats.maxHp * 0.3));
            player.energy = Math.min(actualStats.maxEnergy, player.energy + Math.floor(actualStats.maxEnergy * 0.3));

            // 播放升级声音
            if (this.audioSystem?.playSound) {
                this.audioSystem.playSound('levelup-sound', 1, 2000);
            }

            this.addBattleLog(`恭喜你升级到${this.getLevelDisplay().total}级！灵力上限提升了${bonus.energy}点！`);

            // ✅ 触发升级事件（totalLevel = 玩家可见的总等级，Toast / 面板用；newLevel 是阶段内等级）
            if (typeof window !== 'undefined' && window.eventManager) {
                window.eventManager.emit('player:levelup', {
                    newLevel: realm.currentLevel,
                    totalLevel: this.getLevelDisplay().total,
                    oldLevel,
                    realm: realm.currentRealm,
                    stage: realm.currentStage,
                    timestamp: Date.now()
                });
            }

            // 主线任务进度追踪 - 达到等级
            if (this.mainQuestSystem) {
                this.mainQuestSystem.trackMainQuestProgress('level_up', {
                    newLevel: realm.currentLevel
                });
            }

            // 升级后：仅在当前等级所有任务完成时才初始化新任务
            if (this.mainQuestSystem && this.persistentState.mainQuest) {
                const mq = this.persistentState.mainQuest;
                const currentQuests = this.mainQuestSystem.getCurrentLevelQuests();
                const isAllDone = !currentQuests || currentQuests.length === 0 ||
                    mq.currentLevelQuestIndex >= currentQuests.length ||
                    (mq.currentLevelQuestIndex === currentQuests.length - 1 &&
                     mq.questData[currentQuests[mq.currentLevelQuestIndex]?.id]?.completed);
                if (isAllDone) {
                    this.mainQuestSystem.initLevelQuests(realm.currentRealm, realm.currentStage, realm.currentLevel);
                }
            }

            // 触发升级动画
            this.triggerLevelUpAnimation();
            console.log('升级逻辑执行完成');
        }

        if (realm.currentLevel >= currentStageConfig.levelCap && player.exp >= player.maxExp) {
            // 达到当前阶段等级上限，提示突破
            this.addBattleLog(`已达到${currentStageConfig.name}等级上限，需要突破到下一阶段！`);
            player.exp = player.maxExp; // 封顶，避免溢出经验无限累积
        }
    }
    
    // 触发升级动画
    P.triggerLevelUpAnimation = function () {
        const levelElement = document.getElementById('level-modal');
        if (levelElement) {
            levelElement.classList.add('level-up-animation');
            setTimeout(() => {
                levelElement.classList.remove('level-up-animation');
            }, 1000);
        }
    }
    
    // 当前角色 Q 版立绘（qart.js 资源表，与地图 / 战斗共用一套；旧 male/female-character-N.png 只有 1..5，化神境会拼出不存在的第 6 张）
    P.getCharacterArtUrl = function () {
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        if (this._user && this._user.loggedIn && this._user.gender && QArt && typeof QArt.heroUrl === 'function') {
            return QArt.heroUrl(this);
        }
        return 'Images/default-character.png';
    }

    // 根据性别更新人物形象
    P.updateCharacterBodyImage = function () {
        const characterBodyElement = document.getElementById('character-body');
        const characterAvatarElement = document.getElementById('character-avatar');
        const imageSrc = this.getCharacterArtUrl();

        // 更新人物立绘
        if (characterBodyElement) {
            characterBodyElement.src = imageSrc;
        }

        // 更新头像
        if (characterAvatarElement) {
            characterAvatarElement.src = imageSrc;
        }
    }
    
    // 更新人物装备显示

    
    // 计算境界加成
    P.calculateRealmBonus = function () {
        const realm = this.persistentState.player.realm;
        const currentRealmConfig = this.metadata.realmConfig[realm.currentRealm];
        const currentStageConfig = currentRealmConfig.stages[realm.currentStage - 1];
        
        // 基础加成（当前阶段）
        const baseBonus = currentStageConfig.bonus;
        
        // 累计加成（前面所有阶段）
        let totalBonus = { attack: 0, defense: 0, hp: 0, luck: 0 };
        
        // 计算当前境界之前所有境界的加成
        for (let i = 0; i < realm.currentRealm; i++) {
            const previousRealm = this.metadata.realmConfig[i];
            const maxStage = previousRealm.stages[previousRealm.stages.length - 1];
            totalBonus.attack += maxStage.bonus.attack;
            totalBonus.defense += maxStage.bonus.defense;
            totalBonus.hp += maxStage.bonus.hp;
            totalBonus.luck += maxStage.bonus.luck;
        }
        
        // 计算当前境界之前所有阶段的加成
        for (let i = 0; i < realm.currentStage - 1; i++) {
            const previousStage = currentRealmConfig.stages[i];
            totalBonus.attack += previousStage.bonus.attack;
            totalBonus.defense += previousStage.bonus.defense;
            totalBonus.hp += previousStage.bonus.hp;
            totalBonus.luck += previousStage.bonus.luck;
        }
        
        // 添加当前阶段的加成
        totalBonus.attack += baseBonus.attack;
        totalBonus.defense += baseBonus.defense;
        totalBonus.hp += baseBonus.hp;
        totalBonus.luck += baseBonus.luck;
        
        return totalBonus;
    }

    /**
     * 获取玩家的所有实际属性（包含装备、境界和VIP加成）
     * @returns {Object} 包含所有实际属性的对象
     */
    P.getActualStats = function (opts = {}) {
        // 使用 getter 获取装备效果（自动缓存）
        const ee = this.equipmentEffects || {};
        const p = this.persistentState.player;
        const rb = this.metadata.realmConfig ? this.calculateRealmBonus() : { attack: 0, defense: 0, hp: 0, luck: 0, speed: 0 };
        // opts.excludeBattleTemp = 战力口径（2026-12-28 用户 report「打完怪战力下降」）：
        // 战斗临时 buff（tempAttackBonus/tempDefenseBonus）只该影响战斗数值，不该进战力面板——
        // 否则战斗中战力虚高、clearBattleStates 清零后打完怪弹红字「战力 ↓」，玩家以为变弱了。
        const excludeBattleTemp = !!opts.excludeBattleTemp;

        // 先计算基础+装备+境界的属性
        // 注意：内部统一使用小数格式（0.05表示5%），显示时才转换为百分比
        const baseStats = {
            attack: p.attack + (ee.attack || 0) + rb.attack,
            defense: p.defense + (ee.defense || 0) + rb.defense,
            hp: p.hp,  // 当前血量（无加成）
            maxHp: p.maxHp + (ee.hp || 0) + rb.hp,
            speed: (p.speed || 0) + (ee.speed || 0) + (rb.speed || 0),
            luck: p.luck + (ee.luck || 0) + rb.luck,
            // 百分比属性：玩家基础需要转换为小数格式（除以100），装备已是小数格式
            // 幸运加成：命中率 +luck×0.001(每点幸运+0.1%)，暴击率 +luck×0.0005(每点幸运+0.05%)
            criticalRate: ((p.criticalRate || 5) / 100) + (ee.criticalRate || 0) + ((p.luck + (ee.luck || 0) + rb.luck) * 0.0005),
            // 速度加成：闪避率 +(speed-10)×0.0025 (每10点速度超基础+2.5%闪避)
            dodgeRate: ((p.dodgeRate || 0) / 100) + (ee.dodgeRate || 0) + Math.max(0, ((p.speed || 0) + (ee.speed || 0) + (rb.speed || 0) - 10) * 0.0025),
            // 幸运加成：命中率 +luck×0.001
            accuracy: ((p.accuracy || 100) / 100) + (ee.accuracy || 0) + ((p.luck + (ee.luck || 0) + rb.luck) * 0.001),
            tenacity: ((p.tenacity || 0) / 100) + (ee.tenacity || 0),
            moveSpeed: ((p.moveSpeed || 0) / 100) + (ee.moveSpeed || 0),
            energyRegen: ((p.energyRegen || 0) / 100) + (ee.energyRegen || 0),
            maxEnergy: (p.maxEnergy || 100) + (ee.maxEnergy || 0),  // 最大灵力（含装备加成）
            critDamage: (p.critDamage || 0) + (ee.critDamage || 0)  // 暴击伤害值（用于计算暴击倍率）
        };

        // VIP 加成（统一 mul_pct 阶段）：attack/defense/maxHp 按百分比乘法叠加，
        // critBonus 加到暴击率（add，百分点→小数）。
        // 移自 equipment.calculateEquipmentEffects()，避免缓存脏数据 & 裸体玩家加成为 0。
        if (this.vipSystem) {
            const vb = this.vipSystem.getBonus();
            if (vb.attackBonus > 0) baseStats.attack = Math.floor(baseStats.attack * (1 + vb.attackBonus / 100));
            if (vb.defenseBonus > 0) baseStats.defense = Math.floor(baseStats.defense * (1 + vb.defenseBonus / 100));
            if (vb.hpBonus > 0) baseStats.maxHp = Math.floor(baseStats.maxHp * (1 + vb.hpBonus / 100));
            if (vb.critBonus > 0) baseStats.criticalRate += vb.critBonus / 100;
        }

        // 战斗中临时百分比加成（allStatsBonus buff）—— mul_pct 加法叠加
        // tempAttackBonus/tempDefenseBonus 在回合开始由 processBuffsAtTurnStart 计算、
        // 战斗结束由 clearBattleStates 清零；非战斗时为 0，不影响日常属性。
        // 战力口径（excludeBattleTemp）跳过这段：战斗中不虚高、打完不回落。
        if (!excludeBattleTemp) {
            const tempAtk = Number(p.tempAttackBonus) || 0;
            const tempDef = Number(p.tempDefenseBonus) || 0;
            if (tempAtk) baseStats.attack = Math.floor(baseStats.attack * (1 + tempAtk));
            if (tempDef) baseStats.defense = Math.floor(baseStats.defense * (1 + tempDef));
        }

        return EndlessCultivationGame.applyStatCaps(baseStats);
    }

    /**
     * 玩家输出画像（2026-12-23 领先型 VIP 平衡 §8.2①；§9 起补 level）：
     * 普攻期望输出所需的最小集合——普攻攻、暴击（面板小数）、暴伤（额外 %）、出战宠物每回合出手、玩家总等级。
     * 宠物取当前上阵宠物（activatePetForBattle 填的 transientState.pets），与战斗里每回合出手的是同一只。
     * 不含技能：技能是玩家操作收益，世界不补偿（balance-redesign §8.2①）。
     * @returns {{ attack: number, defense: number, level: number, critRate: number, critDamage: number,
     *             petAttack: number|null, petCritRate: number, petCritMult: number }}
     */
    P.getPlayerPowerProfile = function () {
        // getActualStats 依赖 equipmentEffects getter / vipSystem（测试桩可能没有）——缺就按裸装基准算
        let s = null;
        try { s = this.getActualStats(); } catch { s = null; }
        const totalLevel = Math.max(1, Math.round(this.calculateTotalLevel?.() || 1));
        if (!s || !(Number(s.attack) > 0)) {
            const std = (typeof window !== 'undefined' && window.EnemyScaling && this.metadata?.realmConfig)
                ? window.EnemyScaling.standardPlayerStats(totalLevel, this.metadata.realmConfig)
                : { attack: 10, defense: 5 };
            s = { attack: std.attack, defense: std.defense ?? 5, criticalRate: 0.05, critDamage: 0 };
        }
        const pet = this.transientState?.pets?.[0] || null;
        return {
            attack: s.attack,
            defense: s.defense ?? 5,
            level: totalLevel,
            critRate: s.criticalRate ?? 0.05,
            critDamage: s.critDamage ?? 0,
            petAttack: pet ? pet.attack : null,
            petCritRate: pet ? (pet.criticalRate || 0) : 0,
            petCritMult: pet ? (pet.critDamage || 1.5) : 1.5,
        };
    }

    /**
     * 获取敌人的实际属性（统一属性计算）
     * 敌人没有装备，只有基础属性
     * @returns {Object} 包含所有实际属性的对象
     */
    P.getEnemyActualStats = function () {
        const e = this.transientState.enemy;
        if (!e) return null;

        // 敌人属性：直接使用基础值，但需要转换百分比属性为小数格式
        // 注意：敌人的 accuracy/dodge/criticalRate 存储的是百分比格式（如90表示90%）
        // 速度和幸运也会影响命中、暴击和闪避
        const speed = e.speed || 10;
        const luck = e.luck || 0;

        const stats = {
            attack: e.attack || 0,
            defense: e.defense || 0,
            hp: e.hp || 0,
            maxHp: e.maxHp || 0,
            speed: speed,
            luck: luck,
            // 百分比属性转换为小数格式（90% → 0.9）
            // 幸运加成：命中率 +luck×0.001，暴击率 +luck×0.0005
            criticalRate: ((e.criticalRate || 0) / 100) + (luck * 0.0005),
            // 速度加成：闪避率 +(speed-10)×0.0025
            dodgeRate: ((e.dodge || 0) / 100) + Math.max(0, (speed - 10) * 0.0025),
            // 幸运加成：命中率 +luck×0.001
            accuracy: ((e.accuracy || 90) / 100) + (luck * 0.001),
            tenacity: ((e.tenacity || 0) / 100),
            moveSpeed: ((e.moveSpeed || 0) / 100),
            energyRegen: ((e.energyRegen || 0) / 100),
            maxEnergy: e.maxEnergy || 100,
            critDamage: e.critDamage || 0  // 敌人暴击伤害值
        };

        // 与玩家侧 getActualStats() 一致：百分比属性按 STAT_CAPS 封顶
        // （这行曾写在 return {...} 之后——不可达，敌人命中 / 闪避 / 暴击从未封顶；2026-12 no-undef 扫出来的）
        return EndlessCultivationGame.applyStatCaps(stats);
    }

    /**
     * 计算暴击倍率（线性公式）
     * critDamage值越高，暴击倍率越高
     * 公式：暴击倍率 = 1.5 + (critDamage / 100)
     * @param {number} critDamageValue - 暴击伤害值
     * @returns {Object} { multiplier, name }
     */
    P.rollCritDamage = function (critDamageValue) {
        // 暴击伤害加成封顶（倍率 ≤ 3.0），与 STAT_CAPS / Progression 保持一致
        const critDmg = (typeof window !== 'undefined' && window.Progression)
            ? window.Progression.capCritDamage(critDamageValue)
            : Math.min(150, Math.max(0, Number(critDamageValue) || 0));
        // 线性公式：基础1.5倍，每100点暴伤增加1倍
        const multiplier = 1.5 + (critDmg / 100);
        return { multiplier: Math.round(multiplier * 100) / 100, name: '暴击' };
    }

    /**
     * 绑定自定义tooltip到元素（与背包tooltip风格一致）
     * @param {HTMLElement} element - 目标元素
     * @param {Function} contentGetter - 获取tooltip内容的函数
     */
    P.bindCustomTooltip = function (element, contentGetter) {
        if (!element) return;

        // 移除原生title属性
        const originalTitle = element.title;
        element.removeAttribute('title');
        element.dataset.originalTitle = originalTitle || '';

        // 鼠标进入 - 显示tooltip
        element.addEventListener('mouseenter', (e) => {
            // ✅ 清理旧的tooltip（防止多个tooltip同时存在）
            document.querySelectorAll('#custom-stat-tooltip').forEach(tooltip => tooltip.remove());

            const content = typeof contentGetter === 'function' ? contentGetter() : contentGetter;
            if (!content) return;

            const tooltip = document.createElement('div');
            tooltip.className = 'q-tip q-tip-fixed';
            tooltip.id = 'custom-stat-tooltip';
            tooltip.innerHTML = content;
            tooltip.style.pointerEvents = 'none';

            document.body.appendChild(tooltip);

            // 计算位置（确保不超出屏幕）
            const rect = element.getBoundingClientRect();
            const tooltipRect = tooltip.getBoundingClientRect();

            let left = rect.left;
            let top = rect.bottom + 8;

            // 如果右边超出屏幕，向左对齐
            if (left + tooltipRect.width > window.innerWidth - 10) {
                left = window.innerWidth - tooltipRect.width - 10;
            }

            // 如果下边超出屏幕，显示在上方
            if (top + tooltipRect.height > window.innerHeight - 10) {
                top = rect.top - tooltipRect.height - 8;
            }

            tooltip.style.left = `${Math.max(10, left)}px`;
            tooltip.style.top = `${top}px`;
        });

        // 鼠标离开 - 隐藏tooltip
        element.addEventListener('mouseleave', () => {
            const tooltip = document.getElementById('custom-stat-tooltip');
            if (tooltip) {
                tooltip.remove();
            }
        });
    }

    /**
     * 获取属性详细来源（用于UI显示）
     * @returns {Object} 包含各部分加成详情
     */
    P.getStatsBreakdown = function () {
        const p = this.persistentState.player;
        const ee = this.equipmentEffects || {};
        const rb = this.metadata.realmConfig ? this.calculateRealmBonus() : { attack: 0, defense: 0, hp: 0, luck: 0, speed: 0 };
        const vipBonus = this.vipSystem ? this.vipSystem.getBonus() : { attackBonus: 0, defenseBonus: 0, hpBonus: 0, critBonus: 0 };

        return {
            attack: {
                base: p.attack,
                equipment: ee.attack || 0,
                realm: rb.attack,
                vipPercent: vipBonus.attackBonus,
                final: Math.floor((p.attack + (ee.attack || 0) + rb.attack) * (1 + (vipBonus.attackBonus || 0) / 100))
            },
            defense: {
                base: p.defense,
                equipment: ee.defense || 0,
                realm: rb.defense,
                vipPercent: vipBonus.defenseBonus,
                final: Math.floor((p.defense + (ee.defense || 0) + rb.defense) * (1 + (vipBonus.defenseBonus || 0) / 100))
            },
            maxHp: {
                base: p.maxHp,
                equipment: ee.hp || 0,
                realm: rb.hp,
                vipPercent: vipBonus.hpBonus,
                final: Math.floor((p.maxHp + (ee.hp || 0) + rb.hp) * (1 + (vipBonus.hpBonus || 0) / 100))
            },
            luck: {
                base: p.luck,
                equipment: ee.luck || 0,
                realm: rb.luck,
                final: p.luck + (ee.luck || 0) + rb.luck
            },
            speed: {
                base: p.speed || 0,
                equipment: ee.speed || 0,
                realm: rb.speed || 0,
                final: (p.speed || 0) + (ee.speed || 0) + (rb.speed || 0)
            },
            criticalRate: {
                base: (p.criticalRate || 5) / 100,  // 转换为小数
                equipment: ee.criticalRate || 0,
                luckBonus: ((p.luck + (ee.luck || 0) + (rb.luck || 0)) * 0.001),  // 幸运加成
                vip: (vipBonus.critBonus || 0) / 100,  // VIP加成也转为小数
                final: ((p.criticalRate || 5) / 100) + (ee.criticalRate || 0) + ((p.luck + (ee.luck || 0) + (rb.luck || 0)) * 0.001) + ((vipBonus.critBonus || 0) / 100)
            },
            dodgeRate: {
                base: (p.dodgeRate || 0) / 100,
                equipment: ee.dodgeRate || 0,
                speedBonus: Math.max(0, ((p.speed || 0) + (ee.speed || 0) + (rb.speed || 0) - 10) * 0.005),  // 速度加成
                final: ((p.dodgeRate || 0) / 100) + (ee.dodgeRate || 0) + Math.max(0, ((p.speed || 0) + (ee.speed || 0) + (rb.speed || 0) - 10) * 0.005)
            },
            accuracy: {
                base: (p.accuracy || 100) / 100,
                equipment: ee.accuracy || 0,
                luckBonus: ((p.luck + (ee.luck || 0) + (rb.luck || 0)) * 0.002),  // 幸运加成
                final: ((p.accuracy || 100) / 100) + (ee.accuracy || 0) + ((p.luck + (ee.luck || 0) + (rb.luck || 0)) * 0.002)
            },
            tenacity: {
                base: (p.tenacity || 0) / 100,
                equipment: ee.tenacity || 0,
                final: ((p.tenacity || 0) / 100) + (ee.tenacity || 0)
            },
            moveSpeed: {
                base: (p.moveSpeed || 0) / 100,
                equipment: ee.moveSpeed || 0,
                final: ((p.moveSpeed || 0) / 100) + (ee.moveSpeed || 0)
            },
            energyRegen: {
                base: (p.energyRegen || 0) / 100,
                equipment: ee.energyRegen || 0,
                final: ((p.energyRegen || 0) / 100) + (ee.energyRegen || 0)
            },
            maxEnergy: {
                base: p.maxEnergy || 100,
                equipment: ee.maxEnergy || 0,
                final: (p.maxEnergy || 100) + (ee.maxEnergy || 0)
            },
            critDamage: {
                base: p.critDamage || 0,
                equipment: ee.critDamage || 0,
                final: (p.critDamage || 0) + (ee.critDamage || 0)
            }
        };
    }

    /**
     * 生成属性详情提示文本
     * @param {string} statName - 属性名称 (attack/defense/maxHp等)
     * @returns {string} 提示文本
     */
    P.getStatTooltip = function (statName) {
        const breakdown = this.getStatsBreakdown();
        const stat = breakdown[statName];
        if (!stat) return '';

        // 比率类属性（内部小数，显示乘 100）：单一来源 EquipmentSystem.isRatioStat
        const isPercentage = EquipmentSystem.isRatioStat(statName);

        // 格式化函数：百分比属性乘100显示
        const formatValue = (val) => isPercentage ? (val * 100).toFixed(1) : Math.floor(val);
        // 单位后缀
        const unit = isPercentage ? '%' : '';

        const lines = [];
        lines.push(`<div class="flex justify-between gap-4"><span class="text-light/60">基础</span><span class="text-ink font-medium">${formatValue(stat.base)}${unit}</span></div>`);

        if (stat.equipment > 0) {
            lines.push(`<div class="flex justify-between gap-4"><span class="text-light/60">装备</span><span class="text-accent-ink">+${formatValue(stat.equipment)}${unit}</span></div>`);
        }

        if (stat.realm > 0) {
            lines.push(`<div class="flex justify-between gap-4"><span class="text-light/60">境界</span><span class="text-spirit-ink">+${formatValue(stat.realm)}${unit}</span></div>`);
        }

        // 显示幸运加成（暴击率、命中率）
        if (stat.luckBonus && stat.luckBonus > 0) {
            lines.push(`<div class="flex justify-between gap-4"><span class="text-light/60">幸运加成</span><span class="text-yellow-400">+${formatValue(stat.luckBonus)}${unit}</span></div>`);
        }

        // 显示速度加成（闪避率）
        if (stat.speedBonus && stat.speedBonus > 0) {
            lines.push(`<div class="flex justify-between gap-4"><span class="text-light/60">速度加成</span><span class="text-cyan-400">+${formatValue(stat.speedBonus)}${unit}</span></div>`);
        }

        if (stat.vip && stat.vip > 0) {
            lines.push(`<div class="flex justify-between gap-4"><span class="text-light/60">VIP</span><span class="text-gold-ink">+${formatValue(stat.vip)}${unit}</span></div>`);
        }

        lines.push(`<div class="border-t border-line/20 my-1"></div>`);
        lines.push(`<div class="flex justify-between gap-4"><span class="text-light/70 font-medium">最终</span><span class="text-ink font-bold">${formatValue(stat.final)}${unit}</span></div>`);

        return lines.join('');
    }

    /**
     * 获取属性tooltip纯文本版本（用于主UI的title属性）
     */
    P.getStatTooltipPlain = function (statName) {
        const breakdown = this.getStatsBreakdown();
        const stat = breakdown[statName];
        if (!stat) return '';

        const isPercentage = EquipmentSystem.isRatioStat(statName);
        const formatValue = (val) => isPercentage ? (val * 100).toFixed(1) : Math.floor(val);
        const unit = isPercentage ? '%' : '';

        const lines = [];
        lines.push(`基础: ${formatValue(stat.base)}${unit}`);
        if (stat.equipment > 0) lines.push(`装备: +${formatValue(stat.equipment)}${unit}`);
        if (stat.realm > 0) lines.push(`境界: +${formatValue(stat.realm)}${unit}`);
        if (stat.luckBonus > 0) lines.push(`幸运: +${formatValue(stat.luckBonus)}${unit}`);
        if (stat.speedBonus > 0) lines.push(`速度: +${formatValue(stat.speedBonus)}${unit}`);
        if (stat.vip > 0) lines.push(`VIP: +${formatValue(stat.vip)}${unit}`);
        lines.push(`──────`);
        lines.push(`最终: ${formatValue(stat.final)}${unit}`);

        return lines.join('\n');
    }

    // ========== 战力系统 ==========

    /**
     * 通用战力计算
     * @param {Object} stats - 含 attack/defense/hp/speed/luck/criticalRate/dodgeRate/accuracy/tenacity
     * @returns {number} 战力值
     */
    /**
     * 递减收益函数（类似韧性公式）
     * 基础值内的部分正常计算，超出部分收益减半
     */
    P.calculateDiminishingValue = function (value, baseline, weightAbove, weightBelow) {
        if (value <= baseline) {
            return value * weightBelow;
        }
        return baseline * weightBelow + (value - baseline) * weightAbove;
    }

    /**
     * 计算战力（基于属性）
     * 百分比属性使用递减收益：超过阈值后收益减半
     */
    P.calculateCombatPower = function (stats) {
        const BASE = EndlessCultivationGame.COMBAT_POWER_BASE;
        const W = EndlessCultivationGame.COMBAT_POWER_WEIGHTS;
        const PW = EndlessCultivationGame.COMBAT_POWER_PCT_WEIGHTS;
        const PB = EndlessCultivationGame.COMBAT_POWER_PCT_BASELINE;

        let power = 0;

        // 平坦属性：全量计算
        power += (stats.attack || 0) * W.attack;
        power += (stats.defense || 0) * W.defense;
        power += (stats.hp || 0) * W.hp;
        power += (stats.speed || 0) * W.speed;
        power += (stats.luck || 0) * W.luck;
        power += (stats.critDamage || 0) * (W.critDamage || 0.5);  // v2.3新增

        // 百分比属性：使用递减收益
        // 暴击率：0-50%正常权重，50%以上收益减半
        const critValue = (stats.criticalRate || 0) - (PB.criticalRate || 0);
        if (critValue > 0) {
            power += this.calculateDiminishingValue(
                critValue + PB.criticalRate,
                0.50,  // 50%是分界点
                PW.criticalRate * 0.5,  // 超出部分权重减半
                PW.criticalRate
            ) - PB.criticalRate * PW.criticalRate;
        }

        // 闪避率：0-50%正常权重，50%以上收益减半
        const dodgeValue = (stats.dodgeRate || 0) - (PB.dodgeRate || 0);
        if (dodgeValue > 0) {
            power += this.calculateDiminishingValue(
                dodgeValue + PB.dodgeRate,
                0.50,
                PW.dodgeRate * 0.5,
                PW.dodgeRate
            ) - PB.dodgeRate * PW.dodgeRate;
        }

        // 命中率：0-120%正常权重，120%以上收益减半
        const accValue = (stats.accuracy || 0) - (PB.accuracy || 0);
        if (accValue > 0) {
            power += this.calculateDiminishingValue(
                accValue + PB.accuracy,
                1.20,  // 120%是分界点
                PW.accuracy * 0.5,
                PW.accuracy
            ) - PB.accuracy * PW.accuracy;
        }

        // 韧性：0-50%正常权重，50%以上收益减半
        const tenacityValue = (stats.tenacity || 0) - (PB.tenacity || 0);
        if (tenacityValue > 0) {
            power += this.calculateDiminishingValue(
                tenacityValue + PB.tenacity,
                0.50,
                PW.tenacity * 0.5,
                PW.tenacity
            );
        }

        return Math.floor(power * BASE / 100);
    }

    /**
     * 计算玩家总战力（基础 + 装备 + 境界加成）
     */
    P.calculatePlayerCombatPower = function () {
        // 2026-12-28 用户 report「打完怪战力下降」：战力用常态口径（excludeBattleTemp）——
        // 战斗临时 buff 不进战力，战斗中不虚高、clearBattleStates 清零后打完怪不再弹红字 ↓。
        const stats = this.getActualStats({ excludeBattleTemp: true });
        return this.calculateCombatPower({
            attack: stats.attack,
            defense: stats.defense,
            hp: stats.maxHp,
            speed: stats.speed,
            luck: stats.luck,
            criticalRate: stats.criticalRate,
            dodgeRate: stats.dodgeRate,
            accuracy: stats.accuracy,
            tenacity: stats.tenacity,
            critDamage: stats.critDamage  // v2.3新增
        });
    }

    // 精炼绑槽位（2026-12-23）：等级存 player.refineLevels[slot]，换装备不重炼。
    // 兼容读取：refineLevels 结构缺失时按身上装备的旧 item.refineLevel 就地搬入（老存档无 SaveMigration 环境时的兜底）
    P.getRefineLevels = function () {
        const player = this.persistentState?.player;
        if (!player) return {};
        if (!player.refineLevels) {
            player.refineLevels = {};
            const eq = player.equipment || {};
            for (const slot of Object.keys(eq)) {
                const lv = Number(eq[slot]?.refineLevel) || 0;
                if (lv > 0) player.refineLevels[slot] = lv;
            }
        }
        return player.refineLevels;
    }

    /**
     * 计算单件装备战力（含精炼加成）——精炼读槽位等级（绑槽位不绑装备，2026-12-23）
     * @param {Object} item
     * @param {{ ignoreRefine?: boolean }} [opts] ignoreRefine=true 只算基础战力（潜力比较用）
     */
    P.calculateEquipmentCombatPower = function (item, opts = {}) {
        if (!item || !item.stats) return 0;
        const refineLevel = opts.ignoreRefine ? 0 : (this.getRefineLevels()[item.slot || item.type] || 0);
        const effectiveStats = {};
        for (const stat in item.stats) {
            // 精炼加成走唯一公式入口（和进战斗的 calculateEquipmentEffects / 精炼面板显示同一份；
            // 以前这里手抄一份，百分比属性按 base×N×0.1、实战却只 +0.5%/级 → 自动装备判「值得换」实战不变强）
            effectiveStats[stat] = item.stats[stat] + EquipmentSystem.refineBonus(stat, item.stats[stat], refineLevel);
        }
        return this.calculateCombatPower(effectiveStats);
    }

    /**
     * 计算敌人战力
     */
    P.calculateEnemyCombatPower = function (enemyInfo) {
        return this.calculateCombatPower({
            attack: enemyInfo.attack,
            defense: enemyInfo.defense,
            hp: enemyInfo.maxHp,
            speed: enemyInfo.speed,
            luck: enemyInfo.luck
        });
    }

    /**
     * 显示战力变化浮动提示
     */
    P.showCombatPowerChange = function (delta, oldPower = null, newPower = null) {
        if (delta === 0) return;

        const isPositive = delta > 0;
        const colorClass = isPositive ? 'text-green-400' : 'text-red-400';

        // 如果提供了新旧战力，显示动态滚动效果
        if (oldPower !== null && newPower !== null) {
            this.showCombatPowerAnimation(oldPower, newPower, isPositive);
        } else {
            // 降级方案：显示简单的数值差
            const sign = isPositive ? '+' : '';
            const notification = document.createElement('div');
            notification.className = `fixed top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-[100] pointer-events-none ${colorClass} font-bold text-2xl animate-bounce transition-opacity duration-1000`;
            notification.textContent = `⚔ 战力 ${sign}${delta}`;
            document.body.appendChild(notification);

            setTimeout(() => {
                notification.style.opacity = '0';
                setTimeout(() => notification.remove(), 1000);
            }, 1500);
        }

        const sign = isPositive ? '+' : '';
        this.addBattleLog(`⚔ 战力变化: ${sign}${delta}`);
    }

    /**
     * 显示战力动画效果（从旧值滚动到新值）
     */
    P.showCombatPowerAnimation = function (oldPower, newPower, isPositive) {
        const colorClass = isPositive ? 'text-green-400' : 'text-red-400';
        const arrow = isPositive ? '↑' : '↓';

        // 创建容器
        const container = document.createElement('div');
        container.className = `fixed top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-[100] pointer-events-none`;

        // 创建标题
        const title = document.createElement('div');
        title.className = 'text-center text-ink-faint text-sm mb-1';
        title.textContent = '⚔ 战力';

        // 创建数字显示
        const numberDisplay = document.createElement('div');
        numberDisplay.className = `${colorClass} font-bold text-4xl text-center tabular-nums`;
        numberDisplay.textContent = oldPower.toLocaleString();

        // 创建箭头和变化值
        const deltaDisplay = document.createElement('div');
        const delta = newPower - oldPower;
        const sign = delta > 0 ? '+' : '';
        deltaDisplay.className = `text-center ${colorClass} text-lg font-bold mt-1`;
        deltaDisplay.textContent = `${arrow} ${sign}${delta.toLocaleString()}`;

        container.appendChild(title);
        container.appendChild(numberDisplay);
        container.appendChild(deltaDisplay);
        document.body.appendChild(container);

        // 动画参数
        const duration = 500; // 总动画时间
        const frameRate = 60;
        const totalFrames = Math.floor(duration / 1000 * frameRate);
        let currentFrame = 0;

        // 数字滚动动画
        const animate = () => {
            currentFrame++;
            const progress = currentFrame / totalFrames;

            // 使用 easeOutCubic 缓动函数
            const easeProgress = 1 - Math.pow(1 - progress, 3);

            // 计算当前显示的值
            const currentValue = Math.floor(oldPower + (newPower - oldPower) * easeProgress);
            numberDisplay.textContent = currentValue.toLocaleString();

            if (currentFrame < totalFrames) {
                requestAnimationFrame(animate);
            } else {
                // 动画完成，显示最终值
                numberDisplay.textContent = newPower.toLocaleString();

                // 1秒后淡出
                setTimeout(() => {
                    container.style.transition = 'opacity 0.5s';
                    container.style.opacity = '0';
                    setTimeout(() => container.remove(), 500);
                }, 1000);
            }
        };

        // 添加出现动画
        container.style.opacity = '0';
        container.style.transform = 'translate(-50%, -50%) scale(0.5)';
        container.style.transition = 'all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)';

        requestAnimationFrame(() => {
            container.style.opacity = '1';
            container.style.transform = 'translate(-50%, -50%) scale(1)';
            // 开始数字滚动动画
            requestAnimationFrame(animate);
        });
    }

    // 计算总等级（基于境界、阶段和当前等级）
    // loadGame 第一遍（L5077 _normalizePlayerInventory / L5079 _migratePlayerProgress）跑在 fetchGameMetadata 之前，
    // 此时 this.metadata 是 undefined：按阶段内等级近似（偏小），只用于防御性逻辑——写存档的调用方必须等 metadata 到了。
    // （2026-12-20 实机：这里直接取 .realmConfig 抛 TypeError → loadGameState catch → logout → 全员登不了）
    P.calculateTotalLevel = function () {
        const realm = this.persistentState?.player?.realm;
        const realmConfig = this.metadata?.realmConfig;
        if (!realm) return 1;
        if (!realmConfig) return Math.max(1, realm.currentLevel || 1);

        // 累加之前所有境界的等级
        let totalLevel = 0;
        for (let i = 0; i < realm.currentRealm; i++) {
            const currentRealmConfig = realmConfig[i];
            if (currentRealmConfig && currentRealmConfig.stages) {
                for (const stage of currentRealmConfig.stages) {
                    totalLevel += stage.levelCap;
                }
            }
        }

        // 累加当前境界之前阶段的等级
        const currentRealmConfig = realmConfig[realm.currentRealm];
        if (currentRealmConfig && currentRealmConfig.stages) {
            for (let i = 0; i < realm.currentStage - 1; i++) {
                totalLevel += currentRealmConfig.stages[i].levelCap;
            }
        }

        // 加上当前阶段的当前等级
        totalLevel += realm.currentLevel;

        return totalLevel;
    }

    /**
     * 玩家可见等级的唯一真相源（2026-12-19）。
     * 突破时 realm.currentLevel 重置为 1，但怪物等级 / 经验 / 难度锁都按 calculateTotalLevel() 算——
     * 面板「3阶 · Lv.6」和怪「雪原狼 Lv.57」同屏两套数字。可见出口（人物面板 / 顶栏 / 升级日志 /
     * 突破提示 / 主线）全部从这里取 total；阶段内进度（inStage / cap）只在需要时当后缀。
     * 内部公式（经验 / 属性 / 上限 / 突破判定）不动。
     * @returns {{ total: number, inStage: number, cap: number, stageName: string }}
     */
    P.getLevelDisplay = function () {
        const realm = this.persistentState?.player?.realm;
        const inStage = realm?.currentLevel || 1;
        const stageConfig = realm && this.metadata?.realmConfig?.[realm.currentRealm]?.stages?.[realm.currentStage - 1];
        return {
            total: this.metadata?.realmConfig && realm ? this.calculateTotalLevel() : inStage,
            inStage,
            cap: stageConfig?.levelCap || 0,
            stageName: stageConfig?.name || ''
        };
    }

    /**
     * 阶段内等级 → 总等级（主线「达到 N 级」目标 / 任务面板头换算到玩家看到的数字）
     * @param {number} inStageLevel 阶段内等级（1..levelCap）
     * @param {{ currentRealm?: number, currentStage?: number }} [at] 以哪个境界 / 阶段为基准（缺省 = 玩家当前）
     */
    P.getTotalLevelAt = function (inStageLevel, at = {}) {
        const realm = this.persistentState?.player?.realm;
        const currentRealm = at.currentRealm ?? realm?.currentRealm ?? 0;
        const currentStage = at.currentStage ?? realm?.currentStage ?? 1;
        // 之前所有境界的等级 + 本境界之前阶段 + 本阶段内等级
        let total = inStageLevel;
        const cfg = this.metadata?.realmConfig;
        if (!cfg) return inStageLevel;
        for (let i = 0; i < currentRealm; i++) {
            for (const s of (cfg[i]?.stages || [])) total += s.levelCap || 0;
        }
        for (let i = 0; i < currentStage - 1; i++) {
            total += cfg[currentRealm]?.stages?.[i]?.levelCap || 0;
        }
        return total;
    }

    /**
     * 突破门槛的显示文本：「Lv.70（圆满 20/20）」= 总等级 + 阶段内进度
     * @returns {string}
     */
    P.getBreakthroughTargetText = function () {
        const realm = this.persistentState?.player?.realm;
        const stageConfig = realm && this.metadata?.realmConfig?.[realm.currentRealm]?.stages?.[realm.currentStage - 1];
        const cap = stageConfig?.levelCap || 0;
        return `Lv.${this.getTotalLevelAt(cap)}（${stageConfig?.name || ''} ${cap}/${cap}）`;
    }

    /**
     * 突破按钮 tooltip / 面板提示的完整句（updateBreakthroughState 两处共用）
     */
    P.getBreakthroughHint = function () {
        return `需要达到 ${this.getBreakthroughTargetText()}才能突破`;
    }



    // 清理装备的colorClass属性

    
    // 获取突破所需突破石数量
    P.getRequiredBreakthroughStones = function (realmIndex, stage) {
        // 从realmConfig中获取突破石数量，并按境界缩放（旧表数值严重偏大）
        const realmConfig = this.metadata.realmConfig[realmIndex];
        const stageConfig = realmConfig.stages[stage - 1];
        const raw = stageConfig.breakthroughStones || 0;
        const scale = this.metadata.breakthroughStoneRequirementScale ?? 1;
        if (typeof window !== 'undefined' && window.Progression) {
            return window.Progression.requiredBreakthroughStones(raw, scale, realmIndex);
        }
        // 兜底：与 Progression.resolveRequirementScale 等价的最小实现
        let s = 1;
        if (typeof scale === 'number') {
            if (Number.isFinite(scale) && scale > 0) s = scale;
        } else if (scale && typeof scale === 'object') {
            const perRealm = Array.isArray(scale.perRealm) ? scale.perRealm[realmIndex] : undefined;
            if (typeof perRealm === 'number' && Number.isFinite(perRealm) && perRealm > 0) {
                s = perRealm;
            } else if (typeof scale.base === 'number' && Number.isFinite(scale.base) && scale.base > 0) {
                s = scale.base;
            }
        }
        if (raw <= 0) return 0;
        return Math.max(1, Math.ceil(raw * s));
    }

    // 显示突破条件满足的提示
    P.showBreakthroughReadyNotification = function () {
        const notification = document.getElementById('breakthrough-notification');
        if (notification) {
            const nextRealmNameEl = document.getElementById('next-realm-name');
            const realm = this.persistentState.player.realm;

            // 计算下一阶段/境界名称
            const realmNames = ['武者', '炼气', '筑基', '金丹', '元婴', '化神'];
            let nextName = '';

            if (realm.currentStage < 10) {
                // 下一阶段
                const stageNames = ['初期', '中期', '后期', '巅峰'];
                const nextStageIndex = Math.floor((realm.currentStage) / 3);
                nextName = `${realmNames[realm.currentRealm]}${stageNames[nextStageIndex] || ''}`;
            } else {
                // 下一境界
                nextName = realm.currentRealm < 5 ? `${realmNames[realm.currentRealm + 1]}初期` : '化神巅峰';
            }

            if (nextRealmNameEl) {
                nextRealmNameEl.textContent = nextName;
            }

            notification.classList.remove('hidden');
            this.addBattleLog(`🌟 突破条件已满足！可以进行境界突破了！`);

            setTimeout(() => {
                notification.classList.add('hidden');
            }, 5000);
        }
    }

    // 尝试突破

    /**
     * 顶部 HUD 突破按钮 → 独立确认弹窗（2026-12-29 用户定案：突破与技能修炼分离）。
     * 打开时按当下状态填充内容 + 决定按钮亮灰；条件不满足也允许打开（按钮灰 + 需求列表
     * 说明缺什么——玩家不用再猜「按钮为什么灰」）。
     */
    P.openBreakthroughConfirmModal = function () {
        const modal = document.getElementById('breakthrough-confirm-modal');
        if (!modal) return;
        this._breakthroughConfirmOpen = true;
        this.updateBreakthroughConfirmModal();
        modal.classList.remove('hidden');
    }

    P.closeBreakthroughConfirmModal = function () {
        const modal = document.getElementById('breakthrough-confirm-modal');
        if (modal) modal.classList.add('hidden');
        this._breakthroughConfirmOpen = false;
    }

    /**
     * 突破资格判定（纯查询，无 DOM 写入）：updateBreakthroughState（驱动 UI）与
     * updateBreakthroughConfirmModal（填充弹窗）共用——两个方法互相调用会无限递归
     * （state 开窗时回调弹窗刷新、弹窗又要读状态），状态读取必须走这条无副作用通道。
     */
    P._getBreakthroughEligibility = function () {
        if (!this.metadata.realmConfig) {
            return { canBreakthrough: false, hasEnoughLevel: false, hasEnoughStones: false, requiredStones: 0, levelCap: 0 };
        }
        const realm = this.persistentState.player.realm;
        const currentStageConfig = this.metadata.realmConfig[realm.currentRealm].stages[realm.currentStage - 1];
        const levelCap = currentStageConfig.levelCap;
        const requiredStones = this.getRequiredBreakthroughStones(realm.currentRealm, realm.currentStage);
        const hasEnoughLevel = realm.currentLevel >= levelCap;
        const hasEnoughStones = (this.persistentState.resources.breakthroughStones || 0) >= requiredStones;
        return { canBreakthrough: hasEnoughLevel && hasEnoughStones, hasEnoughLevel, hasEnoughStones, requiredStones, levelCap };
    }

    /**
     * 突破确认弹窗内容：当前境界 → 下一境界 / 需求清单（等级 / 突破石）/ 确认按钮亮灰。
     * updateBreakthroughState 在弹窗开着时会回调本方法同步（等级/石头变化即时反映）。
     */
    P.updateBreakthroughConfirmModal = function () {
        const fromEl = document.getElementById('breakthrough-confirm-from');
        const toEl = document.getElementById('breakthrough-confirm-to');
        const reqEl = document.getElementById('breakthrough-confirm-requirements');
        const btn = document.getElementById('breakthrough-confirm-btn');
        if (!fromEl || !toEl || !reqEl || !btn) return;

        const realm = this.persistentState.player.realm;
        const cfg = this.metadata.realmConfig;

        // 阶段名以 metadata 的 stages[n].name 为准（游戏实际划分：1-3 初期 / 4-6 中期 / 7-9 后期 / 10 巅峰，
        // 但个别境界可能不同——写死数学分段会和面板/顶栏对不上）。最高境界之后的「阶段」是「圆满」。
        const stageLabel = (ri, si) => {
            if (si >= 10) return '圆满';
            return cfg[ri]?.stages?.[si - 1]?.name || `${si}阶`;
        };
        const fromText = `${cfg[realm.currentRealm]?.name || '未知'}·${stageLabel(realm.currentRealm, realm.currentStage)}`;
        let toStage = realm.currentStage + 1, toRealm = realm.currentRealm, toText;
        if (toStage > 10) { toStage = 1; toRealm += 1; }
        if (toRealm >= cfg.length) {
            toText = '已臻化神巅峰（圆满）';
        } else {
            toText = `${cfg[toRealm]?.name || '未知'}·${stageLabel(toRealm, toStage)}`;
        }
        fromEl.textContent = fromText;
        toEl.textContent = toText;

        // 需求清单：等级 / 突破石，各自 ✓ / ✗
        const st = this._getBreakthroughEligibility();
        const levelCap = st.levelCap;
        const requiredStones = st.requiredStones;
        const stones = Math.floor(this.persistentState.resources.breakthroughStones || 0);
        const rows = [
            st.hasEnoughLevel
                ? `<div class="text-green-400"><i class="fa fa-check"></i> 等级已达标（${this.getBreakthroughTargetText()}）</div>`
                : `<div class="text-red-400"><i class="fa fa-xmark"></i> 等级未达：${this.getBreakthroughHint()}</div>`,
            st.hasEnoughStones
                ? `<div class="text-green-400"><i class="fa fa-check"></i> 突破石已备齐（${requiredStones} 个）</div>`
                : `<div class="text-red-400"><i class="fa fa-xmark"></i> 突破石不足：需要 ${requiredStones}，当前 ${stones}</div>`,
        ];
        reqEl.innerHTML = rows.join('');

        btn.disabled = !st.canBreakthrough;
    }

    // 尝试突破
    P.attemptBreakthrough = function () {
        const realm = this.persistentState.player.realm;
        const currentRealmConfig = this.metadata.realmConfig[realm.currentRealm];
        const currentStageConfig = currentRealmConfig.stages[realm.currentStage - 1];
        
        // 检查等级是否达到上限（提示用总等级门槛 + 阶段内进度，和面板 / 顶栏的数字对得上）
        if (realm.currentLevel < currentStageConfig.levelCap) {
            this.showNotification(`等级未达到当前阶段上限（${this.getBreakthroughTargetText()}），无法突破！`, 'warning');
            return false;
        }
        
        // 检查突破石是否足够
        const requiredStones = this.getRequiredBreakthroughStones(realm.currentRealm, realm.currentStage);
        if (this.persistentState.resources.breakthroughStones < requiredStones) {
            this.showNotification(`突破石不足（需要 ${requiredStones}，当前 ${Math.floor(this.persistentState.resources.breakthroughStones || 0)}），无法突破！`, 'warning');
            return false;
        }

        // 已达到最高境界：先判断再扣石头（旧版先扣后判，会把突破石吞掉）
        const isMaxRealm = realm.currentStage >= 10 && realm.currentRealm >= this.metadata.realmConfig.length - 1;
        if (isMaxRealm) {
            this.showNotification('已达到最高境界，无法继续突破！', 'info');
            return false;
        }
        
        // 执行突破
        this.persistentState.resources.breakthroughStones -= requiredStones;
        
        // 更新境界/阶段/等级
        if (realm.currentStage < 10) {
            // 同一境界内突破
            realm.currentStage++;
            realm.currentLevel = 1;
        } else {
            // 突破到下一个大境界
            realm.currentRealm++;
            realm.currentStage = 1;
            realm.currentLevel = 1;
        }

        // 突破后阶段内等级回到 1，经验条按新阶段的总等级曲线重置（曲线按总等级算，突破不再「变快」）
        const player = this.persistentState.player;
        player.exp = 0;
        player.maxExp = this.getExpRequiredForLevel(this.calculateTotalLevel());

        // 发放突破奖励
        this.addBattleLog('突破成功！');
        this.updateCharacterBodyImage();

        // 世界地图迷雾：境界到了门槛的图现在「听说」了（不用再打开地图才发现）
        const newlyFound = this.refreshMapDiscovery();
        for (const t of newlyFound) {
            const m = this.metadata.mapBackgrounds.find(bg => bg.type === t);
            this.addBattleLog(`境界精进，听闻远方有一处「${m?.name || t}」…已在世界地图上标出。`);
        }
        // 角色面板开着时立即刷新（按钮 / 需求提示 / 境界 / 等级 / 立绘 / 经验条）；面板关着也只多一次 DOM 查找
        if (typeof this.updateCharacterModal === 'function') {
            this.updateCharacterModal();
        }

        // 技能树面板开着时立即重渲染（2026-12-27 bug fix 根因 C）：突破成功后阶段变了，但
        // 面板的节点角标 / 详情按钮 / 头部境界还停在旧状态，必须刷新页面才重新计算
        // =「刚开始可以升级时点击无效」。三重守卫：方法存在 + metadata 完整（realmSkills，
        // mock metadata 的测试环境自然跳过）+ 面板在 DOM 里（头部元素存在）。
        // （2026-12-29 注：突破入口已迁顶部 HUD 按钮，面板开着时的同步重渲染仍然保留——
        // 玩家完全可能开着修炼室面板时从顶部按钮突破。）
        if (typeof this.updateSkillTreeModal === 'function'
            && this.metadata?.realmSkills
            && document.getElementById('skill-tree-realm')) {
            this.updateSkillTreeModal();
        }

        // ✅ 触发突破成功事件
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('player:breakthrough', {
                realm: realm.currentRealm,
                stage: realm.currentStage,
                level: realm.currentLevel,
                timestamp: Date.now()
            });
        }

        // 成功弹窗（阻断式）：面板本身变化很小（1 阶 → 2 阶只是两个数字），
        // 战斗日志又默认收起，没有这个弹窗玩家会以为点击没生效
        // 文案：2026-12-19 起可见等级是总等级（突破后不降反升），不再写旧版那句「归 1」；
        // 阶段内进度用「初期 1/10」表达，和突破提示 / 主线面板同一套
        const realmName = this.metadata.realmConfig[realm.currentRealm].name;
        const stageName = this.metadata.realmConfig[realm.currentRealm].stages[realm.currentStage - 1].name;
        const d = this.getLevelDisplay();
        this.showAlertModal('突破成功', `你突破到了【${realmName}${stageName}${realm.currentStage}阶】！当前 Lv.${d.total}（${stageName} ${d.inStage}/${d.cap}），继续修炼解锁新的主线任务。`, 'success');

        // 外传触达（2026-12-27）：realm/stage 变了，可能有新外传线过门槛——弹「新外传解锁」提示
        if (this.mainQuestSystem?.checkSideStoryUnlocks) {
            this.mainQuestSystem.checkSideStoryUnlocks(realm.currentRealm, realm.currentStage);
        }

        // 突破表现（2026-12-27 用户 report「应该有声音动画」）：光环动画 + 专属音效（player:breakthrough 事件驱动）
        this.playBreakthroughFx(realm.currentRealm, realm.currentStage);

        // 顶部 HUD 突破按钮 / 确认弹窗同步（2026-12-29 迁顶后必接：按钮转灰、弹窗内容刷新到新境界）
        this.updateBreakthroughState();

        // 主线任务 - 境界提升时启动下一境任务
        if (realm.currentStage === 1 && this.mainQuestSystem) {
            this.mainQuestSystem.initMainQuest(realm.currentRealm);
        } else if (this.mainQuestSystem) {
            this.mainQuestSystem.initLevelQuests(realm.currentRealm, realm.currentStage, realm.currentLevel);
        }

        return true;
    }

    /**
     * 突破光环动画（2026-12-27 用户 report「突破应该有声音动画，不是一个简单的 popup」）：
     * 全屏固定层——金紫双色脉冲环 ×3 + 上升粒子 + 四角光晕，纯 CSS keyframes，2.4s 后整层移除（用完即删）。
     * 音效由 AudioManager 监听 player:breakthrough 事件负责（battle-end + levelup 叠放）；本方法只管视觉。
     * 无 DOM 环境（测试 / 逻辑层）静默跳过。文案参数用于层内的大字展示。
     */
    P.playBreakthroughFx = function (realmIndex, stageNum) {
        if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
        const realmNames = ['武者', '炼气', '筑基', '金丹', '元婴', '化神'];
        const label = `${realmNames[realmIndex] || ''}${stageNum}阶`;
        const doc = document;
        const layer = doc.createElement('div');
        layer.id = 'breakthrough-fx';
        layer.innerHTML = `
            <div class="bt-ring"></div>
            <div class="bt-ring bt-ring-2"></div>
            <div class="bt-ring bt-ring-3"></div>
            <div class="bt-beam"></div>
            <div class="bt-label">${label}</div>
            <div class="bt-sub">突破成功</div>
        `;
        for (let i = 0; i < 14; i++) {
            const p = doc.createElement('div');
            p.className = 'bt-particle';
            p.style.left = (50 + (Math.random() * 60 - 30)) + '%';
            p.style.animationDelay = (Math.random() * 0.9) + 's';
            p.style.animationDuration = (1.1 + Math.random() * 0.9) + 's';
            layer.appendChild(p);
        }
        doc.body.appendChild(layer);
        // 播完即删（整段 keyframes 2.4s + 缓冲）；重复触发时先删旧层防叠影
        if (this._btFxTimer) clearTimeout(this._btFxTimer);
        this._btFxTimer = setTimeout(() => {
            this._btFxTimer = null;
            const old = doc.getElementById('breakthrough-fx');
            if (old) old.remove();
        }, 2400);
    }

    /**
     * 更新突破按钮状态（统一方法）
     * @returns {object} { canBreakthrough, hasEnoughLevel, hasEnoughStones, requiredStones, levelCap }
     */
    P.updateBreakthroughState = function () {
        // 顶部 HUD 突破按钮（2026-12-29 用户定案：突破从技能树面板迁出，随身入口——
        // 可突破时亮（金色高亮），否则灰；tooltip 说明缺什么。原技能树面板头部按钮随
        // 「突破/技能修炼分离」从面板删除。）
        const hudBtn = document.getElementById('breakthrough-hud-btn');
        // 旧面板头部提示行已删；#breakthrough-requirement-modal 保留为 hidden 容器兼容写入
        const breakthroughRequirement = document.getElementById('breakthrough-requirement-modal');

        if (!this.metadata.realmConfig) {
            return { canBreakthrough: false, hasEnoughLevel: false, hasEnoughStones: false };
        }

        const st = this._getBreakthroughEligibility();
        const { canBreakthrough, hasEnoughLevel, hasEnoughStones, requiredStones, levelCap } = st;

        // 顶部按钮：灰态 = disabled + 去高亮；亮态 = 金色高亮（.hud-top-btn-ready，CSS 负责外观）
        if (hudBtn) {
            hudBtn.disabled = !canBreakthrough;
            hudBtn.classList.toggle('hud-top-btn-ready', canBreakthrough);
            hudBtn.setAttribute('data-tooltip',
                !hasEnoughLevel ? this.getBreakthroughHint()
                    : !hasEnoughStones ? `突破石不足：需要 ${requiredStones}，当前 ${Math.floor(this.persistentState.resources.breakthroughStones || 0)}`
                        : '已满足突破条件！点击闭关突破');
        }

        // 兼容写入旧提示容器（hidden，无视觉；#breakthrough-requirement-skilltree 随面板头部删除）
        if (breakthroughRequirement) {
            const currentStones = this.persistentState.resources.breakthroughStones || 0;
            if (hasEnoughLevel && hasEnoughStones) {
                breakthroughRequirement.textContent = '✓ 已满足突破条件，点击突破';
                breakthroughRequirement.className = 'text-center text-xs text-green-400';
            } else if (!hasEnoughLevel) {
                breakthroughRequirement.textContent = this.getBreakthroughHint();
                breakthroughRequirement.className = 'text-center text-xs text-light/50';
            } else {
                breakthroughRequirement.textContent = `突破需要 ${requiredStones} 个突破石（当前 ${currentStones}）`;
                breakthroughRequirement.className = 'text-center text-xs text-yellow-400';
            }
        }

        // 突破确认弹窗开着时同步刷新（等级/石头在弹窗开着期间变化是边缘情况，但刷新免费）
        if (this._breakthroughConfirmOpen && typeof this.updateBreakthroughConfirmModal === 'function') {
            this.updateBreakthroughConfirmModal();
        }

        // 满足突破条件时显示提示（只提示一次）
        if (canBreakthrough && !this._breakthroughNotified) {
            this._breakthroughNotified = true;
            this.showBreakthroughReadyNotification();
        } else if (!canBreakthrough) {
            this._breakthroughNotified = false;
        }

        return { canBreakthrough, hasEnoughLevel, hasEnoughStones, requiredStones, levelCap };
    }

    P.addBattleLog = function (message) {
        // ✅ 新功能：触发事件（如果 eventManager 存在）
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('battle:log', {
                message,
                timestamp: Date.now()
            });
        }

        // 确保battle对象存在
        if (!this.transientState.battle) {
            this.transientState.battle = {
                inBattle: false,
                battleLog: []
            };
        }
        // 确保battleLog数组存在
        if (!this.transientState.battle.battleLog) {
            this.transientState.battle.battleLog = [];
        }
        this.transientState.battle.battleLog.push(message);
        // 限制日志长度
        if (this.transientState.battle.battleLog.length > 10) {
            this.transientState.battle.battleLog.shift();
        }

        // 更新UI（不影响原有逻辑）
        this.updateBattleLogUI(message);
    }

    // 更新战斗日志UI（只写面板内容；「最后一条」的出口是 Toast，不再有最小化态）
    P.updateBattleLogUI = function (message) {
        const battleLogContent = document.getElementById('battle-log-content');
        if (!battleLogContent) return;
        const logEntry = document.createElement('p');
        logEntry.textContent = message;
        logEntry.className = 'text-ink-soft';
        battleLogContent.appendChild(logEntry);

        // 限制显示数量
        while (battleLogContent.children.length > 50) {
            battleLogContent.removeChild(battleLogContent.firstChild);
        }

        // 自动滚动到底部
        battleLogContent.scrollTop = battleLogContent.scrollHeight;
    }

    // 战斗日志面板：显示 / 隐藏切换。默认隐藏（入口是右下 #battle-log-fab），展开态记 localStorage，刷新后保持
    P.toggleBattleLogWindow = function (forceOpen) {
        const battleLogWindow = document.getElementById('battle-log-window');
        const toggleBtn = document.getElementById('battle-log-fab');
        if (!battleLogWindow) return;

        const willOpen = typeof forceOpen === 'boolean' ? forceOpen : battleLogWindow.classList.contains('hidden');
        battleLogWindow.classList.toggle('hidden', !willOpen);
        if (toggleBtn) {
            toggleBtn.classList.toggle('on', willOpen);
            toggleBtn.setAttribute('aria-expanded', String(willOpen));
        }
        try { localStorage.setItem('battleLogOpen', willOpen ? '1' : '0'); } catch (e) { /* 隐私模式下不可写：只是不记忆，不影响使用 */ }
    }

    // 点面板 / 入口以外的地方 → 收起（document 级 pointerdown，由 bindEvents 挂）
    P.closeBattleLogIfOutside = function (event) {
        const battleLogWindow = document.getElementById('battle-log-window');
        if (!battleLogWindow || battleLogWindow.classList.contains('hidden')) return;
        if (event.target && event.target.closest && event.target.closest('#battle-log-window, #battle-log-fab')) return;
        this.toggleBattleLogWindow(false);
    }

    // 登录 / 读档后按 localStorage 恢复日志面板展开态（没记录过 = 保持隐藏）
    P.restoreBattleLogWindow = function () {
        let open = false;
        try { open = localStorage.getItem('battleLogOpen') === '1'; } catch (e) { /* 读不到 = 隐藏 */ }
        this.toggleBattleLogWindow(open);
    }

    // 逃跑（右下逃跑按钮 flee-btn；v2.0 战斗画面没有 × 按钮）。
    // 普通战斗：消耗 FLEE_ENERGY_COST 灵力（和一次技能同价；不足时不能逃），敌人留在地图上（restoreMapScene 看 enemy.hp > 0 就不删怪）；
    // 副本中：不能逃跑（flee-btn 禁用），外部触发时转发到「退出副本」确认流程（和 exit-dungeon-btn 一致）。
    P.fleeBattle = function () {
        if (!this.transientState.battle || !this.transientState.battle.inBattle) {
            this.closeBattleModal();
            return;
        }
        if (this.dungeon && this.dungeon.currentDungeon) {
            const exitBtn = document.getElementById('exit-dungeon-btn');
            if (exitBtn) exitBtn.click();
            return;
        }
        const cost = EndlessCultivationGame.FLEE_ENERGY_COST;
        const player = this.persistentState.player;
        if (!player || (player.energy || 0) < cost) {
            this.addBattleLog(`灵力不足，无法逃跑！需要${cost}灵力`);
            return;
        }
        player.energy = Math.max(0, player.energy - cost);
        // 和 useSkill 同一套刷新：battle:energy 让 UIManager 刷顶栏灵力条，updateHealthBars 刷画布血条 / 灵力条
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('battle:energy', { energy: player.energy, timestamp: Date.now() });
        }
        if (this.battleScene && typeof this.updateHealthBars === 'function') {
            this.updateHealthBars();
        }
        this.addBattleLog(`你消耗${cost}灵力，逃离了战斗。`);
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('battle:leave', { timestamp: Date.now() });
        }
        this.closeBattleModal();
    }

    // 切换小地图弹窗显示/隐藏

    P.updateBattleLog = function () {
        // 悬浮战斗日志窗口会通过 addBattleLog 自动更新，这里不需要额外处理
        // 保留此方法以保持向后兼容
    }
    

    // 加载游戏
    P.loadGame = async function () {
        try {
            // 保存用户信息（内存中的 _user）
            const userInfo = { ...this._user };

            // 只从服务器加载（如果已登录）
            if (this._user.loggedIn) {
                const serverGameState = await this.loadFromServer();

                if (serverGameState) {
                    if (serverGameState.success && serverGameState.gameState) {
                        this.addBattleLog('从服务器加载游戏成功！');

                        // 加载存档数据（不包含 user）
                        const { user, ...gameData } = serverGameState.gameState;
                        this.persistentState = gameData;

                        // 恢复用户信息到内存
                        this._user = userInfo;

                        // 背包结构统一（数组 / {items,...} 两种历史形状 → 数组 + consumables + waypoints）
                        this._normalizePlayerInventory();
                        // 进度曲线迁移（旧指数曲线 maxExp → 新多项式曲线，避免经验条显示 250 万）
                        this._migratePlayerProgress();

                        // 重置临时数据
                        this.transientState = {
                            enemy: null,
                            enemies: [],
                            pets: [],
                            sceneMonsters: [],
                            battle: { inBattle: false, battleLog: [], battleMode: 'single', selectedTargetIndex: 0 }
                        };

                        // 清空计算缓存
                        this._computedCache = {
                            equipmentEffects: null,
                            questCache: null
                        };

                        // 补充缺失的资源副本数据（v2.0新增）
                        if (this.persistentState.player && !this.persistentState.player.resourceDungeons) {
                            console.log('[数据迁移] 添加资源副本数据...');
                            this.persistentState.player.resourceDungeons = {};
                            // 如果dungeon系统已初始化，调用其初始化方法
                            if (this.dungeon) {
                                this.dungeon.initAllDungeonData();
                            }
                        }

                        // 先加载 metadata（初始化需要从 metadata 读取配置）
                        await this.fetchGameMetadata();

                        // 存档迁移（老存档）：当前地图索引（缺字段 / 地图列表调整后越界）、
                        // 早期版本写进存档顶层的战斗临时状态（battle / enemy / mapEnemyMapping，现在没人读）。
                        // 必须在 generateMiniMap / initMapScene 之前，卷轴地图按这个索引取背景和怪物
                        if (typeof window !== 'undefined' && window.SaveMigration) {
                            window.SaveMigration.ensureMapState(this.persistentState, this.metadata.mapBackgrounds);
                            window.SaveMigration.pruneTransientKeys(this.persistentState);
                            // 2026-12-20 地图重排：老存档里目标图现在进不去的主线任务 → 删进度（下面 ensureCurrentQuestState 按新规则重建）
                            window.SaveMigration.ensureMapProgress(this.persistentState, this.metadata);
                        } else if (this.persistentState.currentBackgroundIndex === undefined) {
                            this.persistentState.currentBackgroundIndex = 0;
                            this.persistentState.mapIndexVersion = 2;
                        }
                        // 存档统计字段（created / playSeconds / kills）：老存档幂等补 0
                        if (typeof window !== 'undefined' && window.PlayerStats) {
                            window.PlayerStats.ensure(this.persistentState);
                        }
                        // 进度曲线再归一一次：上面第一次调时 metadata 还没到（只能按阶段内等级近似），现在 realmConfig 有了 → 按总等级算
                        this._migratePlayerProgress();
                        // 从这一刻起计在线时长（下一次保存时累加进去）
                        this._playSince = Date.now();

                        // 检查是否是新玩家，需要初始化
                        if (this.persistentState.player?.isNewPlayer) {
                            console.log('检测到新玩家，开始初始化游戏状态...');
                            this.initializeNewPlayer();
                            delete this.persistentState.player.isNewPlayer; // 移除标记
                            this.saveGameState(); // 保存初始化后的状态
                        }
                        // 装备 realm / itemLevel 迁移：第一遍 _normalizePlayerInventory 跳过了（metadata 没到、总等级不准），
                        // 这里补——必须在新号 initializeNewPlayer 之后（realm 字段在那里才补齐）
                        this._migrateEquipmentFields();
                        // S2 技能语音设置：老存档没有 settings.audio → 补默认（只补缺的键）。排在 initializeNewPlayer 之后——新号的 settings 在那里才建。
                        // audioManager.init() 在 initAfterLogin（loadGame 之后）才调 → 那时 readVoiceSettings 读到的已是补好的值
                        this._ensureAudioSettings();
                        // §11.1D（2026-12-23）：老档补 autoBattleSettings.maxLevelRatio 默认 1.5（等级压制挂机上限）
                        this._ensureAutoBattleDefaults();

                        // 清理装备的colorClass属性
                        this.equipmentSystem.cleanupEquipmentColorClass();

                        // 主线任务系统数据迁移（兼容旧存档）
                        if (!this.persistentState.mainQuest) {
                            this.persistentState.mainQuest = {
                                currentRealm: 0,
                                currentStage: 1,
                                currentLevel: 1,
                                currentLevelQuestIndex: 0,
                                currentQuestIndex: 0,
                                completedQuests: [],
                                questData: {}
                            };
                        } else {
                            // 迁移旧存档到新的模板系统字段
                            if (this.persistentState.mainQuest.currentStage === undefined) {
                                this.persistentState.mainQuest.currentStage = this.persistentState.player?.realm?.currentStage || 1;
                            }
                            if (this.persistentState.mainQuest.currentLevel === undefined) {
                                this.persistentState.mainQuest.currentLevel = this.persistentState.player?.realm?.currentLevel || 1;
                            }
                            if (this.persistentState.mainQuest.currentLevelQuestIndex === undefined) {
                                this.persistentState.mainQuest.currentLevelQuestIndex = 0;
                            }
                            // 移除旧存档中的 generatedCache（不再存储）
                            if (this.persistentState.mainQuest.generatedCache !== undefined) {
                                delete this.persistentState.mainQuest.generatedCache;
                            }
                        }
                        if (!this.persistentState.mainStory) {
                            this.persistentState.mainStory = {
                                viewedScenes: [],
                                currentScene: null
                            };
                        }

                        // 剧情系统新字段数据迁移（兼容旧存档）
                        const ms = this.persistentState.mainStory;
                        if (!ms.choices) ms.choices = {};
                        if (!ms.flags) ms.flags = {};
                        if (!ms.affinity) {
                            ms.affinity = {
                                '村长': 0, '师尊': 0, '师兄': 0, '弟子': 0,
                                '长老': 0, '故友': 0, '天道之音': 0, '神秘旅者': 0, '小霜': 0
                            };
                        }
                        if (ms.affinity['小霜'] === undefined) ms.affinity['小霜'] = 0;
                        if (!ms.beatHistory) ms.beatHistory = {};
                        if (!ms.loreEntries) ms.loreEntries = [];

                        // 老存档好感度补发迁移：根据已观看的剧情场景补发对应角色好感度，
                        // 使外传等好感度门槛内容可被解锁（仅执行一次）
                        this._migrateStoryAffinityForVeteranSaves();
                        if (!this.persistentState.dailyQuests) {
                            this.persistentState.dailyQuests = {
                                lastRefreshDate: null,
                                quests: [],
                                activityPoints: 0,
                                streak: 0,
                                totalCompleted: 0,
                                completedToday: false
                            };
                        }

                        // VIP系统数据迁移（兼容旧存档）
                        if (!this.persistentState.vip) {
                            this.persistentState.vip = { level: 0, totalRecharged: 0 };
                        }
                        if (this.persistentState.resources.jade === undefined) {
                            this.persistentState.resources.jade = 0;
                        }

                        // 图鉴系统数据迁移（兼容旧存档）
                        if (!this.persistentState.collection) {
                            this.persistentState.collection = {
                                enemies: [],
                                equipmentTypes: [],
                                rewardedCategories: []
                            };
                        }

                        // 宠物系统数据迁移（兼容旧存档）
                        if (!this.persistentState.player.pets) {
                            this.persistentState.player.pets = {
                                owned: [],
                                activePetId: null
                            };
                        }

                        // 背包分页状态初始化（兼容旧存档）
                        if (!this.inventoryPagination) {
                            this.inventoryPagination = {
                                currentPage: 1,
                                totalPages: 1,
                                itemsPerPage: SIZES.INVENTORY_PAGE_SIZE || 50,
                                currentEquipmentType: 'all' // ✅ 修复：添加默认装备类型
                            };
                        }

                        // 检查临时状态是否过期
                        this.checkTemporaryStats();
                    } else {
                        // 如果token无效，重定向到登录页面
                        if (serverGameState.error === 'Invalid token' || serverGameState.error === 'No token provided') {
                            console.warn('Token无效，正在退出登录...');
                            this.logout();
                            return null;
                        }
                    }
                } else {
                    console.error('服务器端加载失败:', serverGameState?.error || '未知错误');
                    this.addBattleLog('从服务器加载存档失败，请重新登录');
                    this.logout();
                    return null; // ✅ 添加 return，防止继续执行
                }
            } else {
                this.addBattleLog('访客模式无法加载游戏！');
                return null;
            }
        } catch (error) {
            this.addBattleLog('游戏加载失败！');
            console.error('加载游戏失败:', error);
            this.logout();
            return null; // ✅ 添加 return，防止继续执行
        }
    }
    
    // 计算武器精炼所需材料

    

    


    // 保存游戏状态
    // @param {{ keepalive?: boolean }} [opts] - keepalive 仅在页面即将卸载时使用：
    //   浏览器对 keepalive 请求有 ~64KB 的总量上限，存档已接近该体积，常规保存不能用它。
    P.saveGameState = async function (opts = {}) {
        try {
            if (this._user.loggedIn) {
                console.log('💾 准备保存游戏状态...');

                const token = localStorage.getItem('cultivationToken');

                // 把玩家当前所在的地图段写进存档（地图场景里才写；战斗中不动旧值），重新登录回到该段开头
                if (typeof this._recordMapZone === 'function') this._recordMapZone();
                // 累计在线时长：把上一段累加进 playSeconds 并重新计时（必须在 JSON.stringify 之前）
                this._flushPlayTime();

                // 直接保存 persistentState，无需过滤
                const response = await fetch('/api/save', {
                    method: 'POST',
                    keepalive: opts.keepalive === true,
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({ gameState: this.persistentState })
                });

                const result = await response.json();
                if (!result.success) {
                    console.error('服务器端保存失败:', result.error);
                    if (!this._loggingOut && (result.error === 'Invalid token' || result.error === 'No token provided')) {
                        this.logout();
                    }
                } else {
                    console.log('✅ 游戏状态保存成功');
                    if (typeof result.serverTime === 'number') {
                        this._serverTimeOffset = result.serverTime - Date.now();
                    }
                }
            }
        } catch (error) {
            console.error('保存游戏状态失败:', error);
        }
    }
    
    /**
     * 服务器对齐后的当前时间（毫秒）。
     * _serverTimeOffset 在 /api/load、/api/save 成功响应时更新。
     * 断网/未登录时回退到本地时间。
     */

    // ==================== 纯函数式CombatEngine集成 ====================

    /**
     * 构建战斗上下文（供纯函数式CombatEngine使用）
     */
    P.buildCombatContext = function () {
        if (!this.combatContextBuilder) {
            console.warn('CombatContextBuilder未初始化');
            return null;
        }
        return this.combatContextBuilder.build(this);
    }

    /**
     * 玩家攻击敌人（纯函数式 CombatEngine）
     * 从 combatlogic.js 迁移到纯函数式架构
     */
    P.attackEnemy = function () {
        // 只有在战斗模式中才能使用普通攻击
        if (!this.transientState.battle.inBattle) {
            this.addBattleLog('只有在战斗模式中才能使用普通攻击！');
            return;
        }

        // 单敌人已倒地：胜负已分，正在等 closeBattleModal（2 秒延迟）关窗。这期间自动战斗 tick / 手动连点
        // 都不能再砍——以前会冲到倒地的敌人身上再打几下（用户反馈：敌人倒地后还继续攻击）。
        // 多敌人模式按目标各自的 hp 结算，不在这里拦。
        if (this.transientState.battle.battleMode !== 'multi' && this._isSingleEnemyDefeated()) {
            return;
        }

        // 连点守卫（2026-12-26 玩家 report「点击技能够快会发生攻击多次」）：上一发攻击动画还没播完
        // 又点了一刀 → 直接拒绝。以前动画层 playAttackAnimation 虽然会忽略新动画（不执行回调），
        // 但回合照推、buff 照衰减，白消耗一个回合；多敌人模式下回调会被 useSkillMultiEnemy
        // 之外的路径触发多次结算。与 useSkill 的守卫同一哲学。
        if (this.battleScene && this.battleScene.isAttacking) {
            return;
        }

        // 确保战斗场景已初始化
        if (!this.battleScene || !this.battleScene.player || !this.battleScene.enemy) {
            this.addBattleLog('战斗场景未初始化！');
            return;
        }

        // 回合开始：结算上一回合 buff 衰减并应用当前 buff（全属性加成等）
        if (typeof this._beginCombatTurn === 'function') {
            this._beginCombatTurn();
        }

        // ========== 1. 构建战斗上下文 ==========
        const context = this.buildCombatContext();
        if (!context) {
            // combatContextBuilder 未初始化是启动期 bug（game.js 构造函数里 new），不是运行时可恢复状态。
            // 以前这里回退到 260 行的 attackEnemy_Deprecated 旧路径，静默掩盖问题；现在直接报错并结束本次行动。
            console.error('❌ CombatContextBuilder 未初始化，attackEnemy 中止');
            this.addBattleLog('战斗引擎未就绪，请刷新页面');
            return;
        }

        // ========== 2. 调用纯函数计算玩家攻击结果 ==========
        const playerResult = this.combatEngine.calculatePlayerAttack(context);

        // ========== 3. 播放攻击动画 ==========
        this.playAttackAnimation(
            // === 碰撞回调：玩家到达敌人位置时 ===
            () => {
                if (playerResult.data.isHit) {
                    // 创建冲击特效
                    if (this.battleScene.enemy) {
                        const hitPosition = this.battleScene.enemy.position.clone();
                        hitPosition.y = 1.0;
                        const effectColor = playerResult.data.isCrit ? '#ffcc00' : '#ffffff';
                        this.createAttackEffect(hitPosition, effectColor);
                    }

                    // 应用伤害
                    this.transientState.enemy.hp = playerResult.updatedEnemy.hp;

                    // 显示伤害和日志
                    if (playerResult.data.isCrit) {
                        this.showDamage(this.battleScene.enemy, playerResult.data.damage, 'crit');
                        
                        // 暴击特效
                        if (this.battleScene && this.battleScene.enemy) {
                            const critPosition = this.battleScene.enemy.position.clone();
                            critPosition.y = 1.0;
                            this.createCriticalHitEffect(critPosition, 'gold');
                        }

                        // 相机震动和光照闪光
                        this.cameraShake(0.08, 250);
                        this.lightFlash(3.0, 200, { r: 1.0, g: 0.9, b: 0.6 });
                    } else {
                        this.showDamage(this.battleScene.enemy, playerResult.data.damage, 'red');
                    }

                    this.playEnemyHitAnimation();

                    // 检查敌人是否死亡
                    if (playerResult.updatedEnemy.hp <= 0) {
                        // 敌人死亡特效
                        if (this.battleScene && this.battleScene.enemy) {
                            const deathPosition = this.battleScene.enemy.position.clone();
                            deathPosition.y = 1.0;
                            this.createKillEffect(deathPosition);
                            this.emitBattleFxEvent('battle:kill', deathPosition);
                        }
                        
                        // 击杀震动和闪光
                        this.cameraShake(0.12, 400);
                        this.lightFlash(4.0, 300, { r: 1.0, g: 0.95, b: 0.9 });
                        
                        this.enemyDefeated();
                        return;
                    }
                } else {
                    this.showDodge(this.battleScene.enemy, '闪避！');
                    
                    // 闪避残影特效
                    if (this.battleScene && this.battleScene.enemy) {
                        const dodgePosition = this.battleScene.enemy.position.clone();
                        dodgePosition.y = 1.0;
                        this.createDodgeEffect(dodgePosition);
                        this.emitBattleFxEvent('battle:dodge-success', dodgePosition);
                    }
                }

                // 触发事件
                playerResult.events.forEach(event => {
                    if (typeof eventManager !== 'undefined') {
                        eventManager.emit(event.type, event.data);
                    }
                });

                // 添加日志
                playerResult.logs.forEach(log => {
                    this.addBattleLog(log);
                });
            },
            // === 结束回调：玩家返回后，触发敌人反击 ===
            () => {
                // 多敌人模式：所有存活敌人反击
                if (this.transientState.battle.battleMode === 'multi') {
                    // 先同步当前目标HP到enemies数组
                    const targetIndex = this.transientState.battle.selectedTargetIndex || 0;
                    if (this.transientState.enemies?.[targetIndex]) {
                        this.transientState.enemies[targetIndex].hp = this.transientState.enemy.hp;
                    }
                    // 所有敌人反击
                    this.processAllEnemyCounterAttacks();
                    // 检查战斗结束
                    const endCheck = this.combatEngine.checkMultiBattleEnd(
                        this.combatContextBuilder.buildMultiEnemy(this)
                    );
                    if (endCheck.ended) {
                        if (endCheck.result === 'defeat') this.playerDefeated();
                    }
                    return;
                }

                if (this.transientState.enemy.hp <= 0) return;

                // ========== 4. 计算敌人攻击 ==========
                const enemyResult = this.combatEngine.calculateEnemyAttack({
                    ...context,
                    enemy: playerResult.updatedEnemy
                });

                // 播放敌人攻击动画
                this.playEnemyAttackAnimation(
                    // 敌人碰撞回调
                    () => {
                        if (!enemyResult.data.isHit) {
                            this.showDodge(this.battleScene.player, '闪避！');
                            this.addBattleLog(`${this.transientState.enemy.name}的攻击被你闪避了`);
                        } else {
                            // ========== 处理防御状态 ==========
                            let finalDamage = enemyResult.data.damage;

                            // 检查免疫
                            if (this.persistentState.player.immuneNextAttack) {
                                this.persistentState.player.immuneNextAttack = false;
                                this.addBattleLog(`你完全免疫了${this.transientState.enemy.name}的攻击！`);
                                return;
                            }

                            // 检查防御状态
                            if (this.persistentState.player.defenseActive) {
                                const reductionRate = this.persistentState.player.defenseBonusValue || 0.5;
                                finalDamage = Math.max(1, Math.floor(enemyResult.data.damage * (1 - reductionRate)));

                                const critText = enemyResult.data.isCrit
                                    ? `💥暴击！(+${Math.floor(((enemyResult.data.critResult?.multiplier || 1.5) - 1) * 100)}%) `
                                    : '';
                                const reductionText = enemyResult.data.tenacityReduction > 0
                                    ? ` 韧性减免${Math.floor(enemyResult.data.tenacityReduction * 100)}%`
                                    : '';

                                this.addBattleLog(`${critText}${this.transientState.enemy.name}！对你造成了${finalDamage}点伤害！（防御减免${Math.floor(reductionRate * 100)}%${reductionText}）`);

                                // 清除防御状态和特效
                                this.persistentState.player.defenseActive = false;
                                this.persistentState.player.defenseBonusValue = 0;
                                this.removeDefenseEffect();
                            } else {
                                // 无防御，正常伤害
                                if (enemyResult.data.isCrit) {
                                    const critPercent = Math.floor((enemyResult.data.critResult.multiplier - 1) * 100);
                                    const reductionText = enemyResult.data.tenacityReduction > 0
                                        ? ` 韧性减免${Math.floor(enemyResult.data.tenacityReduction * 100)}%`
                                        : '';
                                    this.addBattleLog(`💥暴击！(+${critPercent}%) ${this.transientState.enemy.name}！对你造成了${finalDamage}点伤害！${reductionText}`);
                                } else {
                                    this.addBattleLog(`${this.transientState.enemy.name}对你造成了${finalDamage}点伤害！`);
                                }
                            }

                            // ========== 护盾吸收 ==========
                            // 与 combatlogic.js 的旧攻击路径保持一致：防御减免后的伤害先由护盾承担
                            let actualDamage = finalDamage;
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

                                    // 护盾破碎特效
                                    if (this.battleScene && this.battleScene.player) {
                                        const shieldBreakPosition = this.battleScene.player.position.clone();
                                        shieldBreakPosition.y = 1.0;
                                        this.createShieldBreakEffect(shieldBreakPosition);
                                        this.emitBattleFxEvent('battle:shield-break', shieldBreakPosition);
                                    }
                                }
                            }

                            // 应用伤害
                            this.persistentState.player.hp = Math.max(0, this.persistentState.player.hp - actualDamage);

                            if (actualDamage > 0) {
                                if (enemyResult.data.isCrit) {
                                    this.showDamage(this.battleScene.player, actualDamage, 'crit');
                                } else {
                                    this.showDamage(this.battleScene.player, actualDamage, 'red');
                                }

                                this.playPlayerHitAnimation();
                            }
                        }

                        // 触发事件
                        enemyResult.events.forEach(event => {
                            if (typeof eventManager !== 'undefined') {
                                eventManager.emit(event.type, event.data);
                            }
                        });

                        // 日志说明：上面四个分支（闪避 / 防御 / 暴击 / 普攻）已经各自写了一条日志，
                        // 而 CombatEngine.generateEnemyAttackLogs 生成的正是同一句话（数值还是防御减免前的）。
                        // 此前这里再把 enemyResult.logs 叠加上去，导致每次被击中日志都重复两行；现在不再叠加。
                        // （曾用 defenseConsumed 标记只在防御分支跳过，这本身就是重复问题的半个修复）

                        // 检查玩家是否死亡
                        if (this.persistentState.player.hp <= 0) {
                            this.playerDefeated();
                        }
                    },
                    // 敌人结束回调
                    () => {
                        this.updateHealthBars();
                        // 宠物自动攻击（单敌人模式）
                        if (this.transientState.pets && this.transientState.pets.length > 0) {
                            this.executePetAttack();
                        }
                    }
                );
            },
            // S7：crit 透传给表现层——暴击时命中帧叠 fx-ring（金）；未暴击只走 fx-slash
            { crit: playerResult.data.isCrit === true }
        );
    }

    /**
     * 获取技能元素类型（包装CombatEngine）
     * @param {Object} skill - 技能对象
     * @returns {string} 元素类型
     */
    P.getSkillElementType = function (skill) {
        if (this.combatEngine) {
            return this.combatEngine.getSkillElementType(skill);
        }
        return this.getSkillElementType_Deprecated(skill);
    }

    /**
     * 旧版技能元素类型判断（重命名）
     * @deprecated 使用 getSkillElementType() 代替
     */
    P.getSkillElementType_Deprecated = function (skill) {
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
    }
})();
