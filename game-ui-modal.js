// game-ui-modal.js — 弹窗与面板 UI 域（自 game.js class 拆出；行为零变化）
//
// 分工：技能树/技能配置/角色面板/设置/商店VIP/图鉴/挂机 + 通用模态框 + 副本 UI（2026-12-29 TODO L116）
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined') return;
    const P = EndlessCultivationGame.prototype;

    // ==================== 技能装备配置（2026-12-29 用户定案：顶部「技能」= 独立配置界面） ====================
    // 战斗技能栏是 attack/defense/recovery/special 四个槽位（battle2d-ui.js::SKILL_TYPES），
    // 每槽从已学功法（skills.levels[id] > 0）里装备一个（skills.equipped[type] = 功法 id）。
    // 本面板只管「装备哪门功法」；升级/学习仍在宗门修炼室（技能树面板）。

    /**
     * 打开技能装备配置面板。战斗中锁入口（战斗内锁定配置是「突破/配置分离」定案的另一半——
     * 右键换技能已删，这个面板入口同理不许在战斗中开，堵住「战斗中换技能带干净冷却上场」的漏勺）。
     */
    P.openSkillConfigModal = function () {
        if (this.transientState?.battle?.inBattle) {
            this._skillConfigToast('战斗中无法更换技能配置', '请战前在顶部「技能」中配置', 'gold', 'fa-shield-halved');
            return;
        }
        const modal = document.getElementById('skill-config-modal');
        if (!modal) return;
        this.renderSkillConfigModal();
        modal.classList.remove('hidden');
    }

    P.closeSkillConfigModal = function () {
        const modal = document.getElementById('skill-config-modal');
        if (modal) modal.classList.add('hidden');
    }

    /**
     * 渲染四槽位配置界面：每槽列出该类型的**已学**功法卡（未学的不显示——学功法去修炼室），
     * 当前装备的高亮 + 「出战中」角标；点卡即装备（换装 = 覆盖该槽）。槽位无已学功法时给
     * 指路修炼室的空态。装备后重渲染本面板 + 刷新战斗技能栏（下一场战斗用新配置）。
     */
    P.renderSkillConfigModal = function () {
        const slotsEl = document.getElementById('skill-config-slots');
        if (!slotsEl) return;
        const realm = this.persistentState.player.realm;
        const realmName = this.metadata.realmConfig?.[realm.currentRealm]?.name || '未知';
        const realmHeader = document.getElementById('skill-config-realm');
        const energyHeader = document.getElementById('skill-config-energy');
        if (realmHeader) realmHeader.textContent = `${realmName}期`;
        if (energyHeader) energyHeader.textContent = `${Math.floor(this.persistentState.player.energy)}/${this.persistentState.player.maxEnergy}`;

        const SKILL_TYPE_NAME = { attack: '攻击', defense: '防御', recovery: '恢复', special: '特殊' };
        const SKILL_TYPE_ICON = { attack: 'fa-khanda', defense: 'fa-shield-halved', recovery: 'fa-heart', special: 'fa-star' };
        const trees = this.metadata.realmSkills || [];
        const levels = this.persistentState.player.skills.levels || {};
        const equipped = this.persistentState.player.skills.equipped || {};

        slotsEl.innerHTML = '';
        for (const type of ['attack', 'defense', 'recovery', 'special']) {
            const learned = trees.filter(t => t.type === type && (levels[t.id] || 0) > 0);
            const equippedId = equipped[type];
            const slot = document.createElement('div');
            slot.className = 'q-skill-cfg-slot q-card rounded-xl p-3';
            const cur = learned.find(t => t.id === equippedId);
            const curLv = cur ? (levels[cur.id] || 0) : 0;
            const curLvData = cur?.levels?.[curLv - 1];
            const curName = cur ? (curLvData?.displayName || cur.baseDisplayName || cur.name || '？') : null;
            slot.innerHTML = `
                <div class="flex items-center justify-between mb-2">
                    <div class="flex items-center gap-2">
                        <span class="w-7 h-7 rounded-lg q-inset flex items-center justify-center"><i class="fa ${SKILL_TYPE_ICON[type]} text-spirit text-sm"></i></span>
                        <span class="font-bold text-ink">${SKILL_TYPE_NAME[type]}槽位</span>
                    </div>
                    <span class="text-xs ${cur ? 'text-green-700 font-bold' : 'text-ink-soft'}">${cur ? `出战：${curName} Lv.${curLv}` : '未装备'}</span>
                </div>
            `;
            if (!learned.length) {
                const empty = document.createElement('div');
                empty.className = 'text-sm text-ink-soft q-inset rounded-lg p-3 flex items-center gap-2';
                empty.innerHTML = `<i class="fa fa-seedling text-spirit"></i>还没有已学的${SKILL_TYPE_NAME[type]}功法——去宗门「修炼室」学习。`;
                slot.appendChild(empty);
            } else {
                const row = document.createElement('div');
                row.className = 'flex gap-2 flex-wrap';
                for (const tree of learned) {
                    const lv = levels[tree.id] || 0;
                    const lvData = tree.levels[lv - 1];
                    const isEq = tree.id === equippedId;
                    // 名称口径与 realmSkillSystem.getCurrentSkill 一致：等级 displayName → 功法 baseDisplayName（玩家可读技能名）
                    // → 功法名。等级的 name 是内部 id（heavyStrike_lv1），绝不能见人。
                    const name = lvData?.displayName || tree.baseDisplayName || tree.name;
                    const desc = lvData?.description || '';
                    const card = document.createElement('button');
                    card.className = `q-skill-cfg-card flex-1 min-w-[180px] text-left rounded-xl p-2.5 border-2 transition-all ${isEq ? 'border-spirit bg-paper-2 shadow-[0_2px_0_0_#3D2B2B]' : 'border-line/40 bg-paper hover:border-spirit/50'}`;
                    card.setAttribute('data-tooltip', `${name} Lv.${lv}${desc ? '：' + desc : ''}${isEq ? '（出战中）' : '（点击装备）'}`);
                    card.innerHTML = `
                        <div class="flex items-center gap-2">
                            <img src="${this._skillConfigIconUrl(tree)}" alt="${name}" class="w-9 h-9 object-contain shrink-0" onerror="this.style.display='none'">
                            <div class="min-w-0">
                                <div class="text-sm font-bold text-ink truncate">${name} <span class="text-xs text-spirit-ink">Lv.${lv}</span></div>
                                <div class="text-xs text-ink-soft truncate">${isEq ? '✓ 出战中' : (desc || '点击装备')}</div>
                            </div>
                        </div>
                    `;
                    card.addEventListener('click', () => {
                        this.equipSkillToSlot(type, tree.id);
                    });
                    row.appendChild(card);
                }
                slot.appendChild(row);
            }
            slotsEl.appendChild(slot);
        }
    }

    /** 功法卡小图标：复用战斗技能栏同款 Q 版图（skill-{imageId}-cut.webp），取当前等级或功法底图。 */
    P._skillConfigIconUrl = function (tree) {
        const lv = this.persistentState.player.skills.levels?.[tree.id] || 0;
        const imageId = tree.levels?.[lv - 1]?.imageId ?? tree.baseImageId;
        const QArt = typeof window !== 'undefined' && window.QArt;
        return (QArt && typeof QArt.skillUrl === 'function') ? QArt.skillUrl(imageId) : `Images/skill-${imageId == null ? 1 : imageId}.jpg`;
    }

    /**
     * 装备功法到槽位（换装 = 覆盖）：写 skills.equipped[type]，提示 + 双面板刷新
     * （配置面板重渲染、战斗技能栏即时换图标——下一场战斗生效；战斗中走不到这里，入口已锁）。
     */
    P.equipSkillToSlot = function (type, skillTreeId) {
        const tree = (this.metadata.realmSkills || []).find(t => t.id === skillTreeId);
        if (!tree || tree.type !== type) return;
        if ((this.persistentState.player.skills.levels?.[skillTreeId] || 0) <= 0) {
            this._skillConfigToast('还没学会这门功法', '先到宗门「修炼室」学习', 'gold', 'fa-seedling');
            return;
        }
        if (!this.persistentState.player.skills.equipped) {
            this.persistentState.player.skills.equipped = { attack: null, defense: null, recovery: null, special: null };
        }
        this.persistentState.player.skills.equipped[type] = skillTreeId;
        const lv = this.persistentState.player.skills.levels[skillTreeId] || 0;
        const name = tree.levels?.[lv - 1]?.displayName || tree.baseDisplayName || tree.name;
        this._skillConfigToast(`${name} 已装备`, '下一场战斗生效', 'spirit', 'fa-hand-sparkles');
        this.renderSkillConfigModal();
        // 战斗技能栏按钮即时刷新（关面板就能看到新功法顶上去）
        if (typeof this.updateBattleSkillButtons === 'function') this.updateBattleSkillButtons();
    }

    /**
     * 技能配置的轻提示：走 Toast 非阻塞（操作反馈不打断玩家——换装/锁定说明不需要玩家点确定）。
     * Toast 未挂（单测沙箱 / 脚本时序）→ 退回 console，主流程不受影响。
     */
    P._skillConfigToast = function (title, sub, tone, icon) {
        if (typeof window !== 'undefined' && typeof window.showToastMessage === 'function') {
            window.showToastMessage(title, sub, tone, icon);
        } else {
            console.log(`[技能配置] ${title} ${sub || ''}`);
        }
    }

    // ==================== 技能树系统 ====================

    // 打开技能树模态窗口
    P.openSkillTreeModal = function () {
        const modal = document.getElementById('skill-tree-modal');
        if (!modal) {
            console.error('技能树模态窗口未找到');
            return;
        }

        // 更新模态窗口信息
        this.updateSkillTreeModal();
        // 修炼室头部有突破按钮（2026-12-23 迁入）：打开时刷新等级/突破石状态
        this.updateBreakthroughState();
        // 右侧详情面板确保可见（2026-12-29 bug⑤ fix：旧版 close 会给整个面板藏 hidden 且没人
        // 摘掉 → 关过一次面板右栏就永久消失。这里自愈历史脏状态，兜住升级前刷新过的会话。）
        const detailPanel = document.getElementById('skill-detail-panel');
        if (detailPanel) {
            detailPanel.classList.remove('hidden');
        }

        // 显示模态窗口
        modal.classList.remove('hidden');
    }

    // 关闭技能树模态窗口
    P.closeSkillTreeModal = function () {
        const modal = document.getElementById('skill-tree-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
        // 详情面板复位到默认提示态（2026-12-29 bug⑤ fix：旧实现给整个 #skill-detail-panel 加
        // hidden——但重开面板的 openSkillTreeModal / 点节点的 showSkillDetail 都不会摘掉它，
        // 关过一次面板右栏就永远 display:none（320px 的栏整个消失），玩家看到「左侧角标提示
        // 可升级、右边却没有升级按钮，刷新才能升」。面板本身永远可见，显隐只在内部两块切换。）
        const placeholder = document.getElementById('skill-detail-placeholder');
        const content = document.getElementById('skill-detail-content');
        if (content) content.classList.add('hidden');
        if (placeholder) placeholder.classList.remove('hidden');
    }

    // 打开人物详情弹框
    P.openCharacterModal = function () {
        const modal = document.getElementById('character-modal');
        if (modal) {
            modal.classList.remove('hidden');
            // 更新弹框内的数据
            this.updateCharacterModal();
            // 「形象切换器」复位预览态（上次按到未解锁档没确认，重开面板不该残留灰度预览）
            this._appearancePreviewTier = undefined;
            this.renderAppearanceSwitcher();
            // 面板关闭期间可能已升级 / 获得突破石，重新计算突破按钮状态
            this.updateBreakthroughState();
            // 「精炼 / 背包」页签：恢复上次停在的页（默认精炼），背包页数据是打开时现算的
            this.switchEquipTab(this.equipTab || 'refine');
        }
    }

    // 关闭人物详情弹框
    P.closeCharacterModal = function () {
        const modal = document.getElementById('character-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // 更新人物详情弹框内容
    P.updateCharacterModal = function () {
        if (!this.persistentState.player) return;

        // 更新境界显示
        if (this.metadata.realmConfig) {
            const realm = this.persistentState.player.realm;
            const realmName = this.metadata.realmConfig[realm.currentRealm].name;
            const stageConfig = this.metadata.realmConfig[realm.currentRealm].stages[realm.currentStage - 1];
            const stageName = stageConfig.name;

            const realmDisplay = document.getElementById('realm-display-modal');
            if (realmDisplay) {
                realmDisplay.textContent = `${realmName}期 · ${stageName}`;
            }

            // 更新阶数显示
            const realmStageModal = document.getElementById('realm-stage-modal');
            if (realmStageModal) {
                realmStageModal.textContent = realm.currentStage;
            }

            // 突破需求提示已由 updateBreakthroughState() 统一处理
        }

        // 更新等级（玩家可见 = 总等级，阶段内进度看旁边的「N阶」和突破提示；见 getLevelDisplay）
        const levelModal = document.getElementById('level-modal');
        if (levelModal && this.persistentState.player.realm) {
            levelModal.textContent = this.getLevelDisplay().total;
        }

        // 更新经验
        const expModal = document.getElementById('exp-modal');
        const maxExpModal = document.getElementById('max-exp-modal');
        const expBarModal = document.getElementById('exp-bar-modal');
        if (expModal && maxExpModal) {
            expModal.textContent = Math.floor(this.persistentState.player.exp);
            maxExpModal.textContent = Math.floor(this.persistentState.player.maxExp);
            if (expBarModal) {
                const expPercent = (this.persistentState.player.exp / this.persistentState.player.maxExp) * 100;
                expBarModal.style.width = `${expPercent}%`;
            }
        }

        // ✅ v2.0资源系统重构：更新资源显示（模态框）
        const spiritStonesModal = document.getElementById('spirit-stones-modal');
        const herbsModal = document.getElementById('herbs-modal');
        const ironModal = document.getElementById('iron-modal');
        const stonesModal = document.getElementById('breakthrough-stones-modal');

        if (spiritStonesModal) {
            spiritStonesModal.textContent = Math.floor(this.persistentState.resources.spiritStones || 0);
        }
        if (herbsModal) {
            herbsModal.textContent = Math.floor(this.persistentState.resources.herbs || 0);
        }
        if (ironModal) {
            ironModal.textContent = Math.floor(this.persistentState.resources.iron || 0);
        }
        if (stonesModal) {
            stonesModal.textContent = Math.floor(this.persistentState.resources.breakthroughStones || 0);
        }

        // 更新属性
        this.equipmentSystem.calculateEquipmentEffects();

        // 使用统一方法获取最终属性
        const stats = this.getActualStats();

        const finalAttack = stats.attack;
        const finalDefense = stats.defense;
        const finalLuck = stats.luck;
        const finalSpeed = stats.speed;

        const attackModalEl = document.getElementById('attack-modal');
        if (attackModalEl) {
            const baseAttack = this.persistentState.player.baseAttack || (this.persistentState.player.attack - this.equipmentEffects.attack);
            if (this.persistentState.player.tempAttack) {
                attackModalEl.innerHTML = `${Math.floor(baseAttack + this.equipmentEffects.attack)}<span class="text-yellow-400 ml-1">→ ${Math.floor(finalAttack)}</span>`;
            } else {
                attackModalEl.textContent = Math.floor(finalAttack);
            }
            // 使用自定义tooltip
            this.bindCustomTooltip(attackModalEl, () => this.getStatTooltip('attack'));
        }

        const defenseModalEl = document.getElementById('defense-modal');
        if (defenseModalEl) {
            const baseDefense = this.persistentState.player.baseDefense || (this.persistentState.player.defense - this.equipmentEffects.defense);
            if (this.persistentState.player.tempDefense) {
                defenseModalEl.innerHTML = `${Math.floor(baseDefense + this.equipmentEffects.defense)}<span class="text-yellow-400 ml-1">→ ${Math.floor(finalDefense)}</span>`;
            } else {
                defenseModalEl.textContent = Math.floor(finalDefense);
            }
            // 使用自定义tooltip
            this.bindCustomTooltip(defenseModalEl, () => this.getStatTooltip('defense'));
        }

        const maxHpAttrModal = document.getElementById('max-hp-attr-modal');
        if (maxHpAttrModal) {
            maxHpAttrModal.textContent = Math.floor(stats.maxHp);
            // 使用自定义tooltip
            this.bindCustomTooltip(maxHpAttrModal, () => this.getStatTooltip('maxHp'));
        }

        const speedModalEl = document.getElementById('speed-modal');
        if (speedModalEl) {
            if (this.persistentState.player.tempSpeed) {
                speedModalEl.innerHTML = `${Math.floor(this.persistentState.player.speed)}<span class="text-yellow-400 ml-1">→ ${Math.floor(finalSpeed)}</span>`;
            } else {
                speedModalEl.textContent = Math.floor(finalSpeed);
            }
            // 使用自定义tooltip
            this.bindCustomTooltip(speedModalEl, () => this.getStatTooltip('speed'));
        }

        const luckModalEl = document.getElementById('luck-modal');
        if (luckModalEl) {
            if (this.persistentState.player.tempLuck) {
                luckModalEl.innerHTML = `${Math.floor(this.persistentState.player.luck)}<span class="text-yellow-400 ml-1">→ ${Math.floor(finalLuck)}</span>`;
            } else {
                luckModalEl.textContent = Math.floor(finalLuck);
            }
            // 使用自定义tooltip
            this.bindCustomTooltip(luckModalEl, () => this.getStatTooltip('luck'));
        }

        const criticalRateModal = document.getElementById('critical-rate-modal');
        if (criticalRateModal) {
            // 百分比属性：显示时乘100转换为百分比格式
            criticalRateModal.textContent = Math.floor(stats.criticalRate * 100);
            // 使用自定义tooltip
            this.bindCustomTooltip(criticalRateModal, () => this.getStatTooltip('criticalRate'));
        }

        // 更新命中和闪避
        const accuracyModal = document.getElementById('accuracy-modal');
        if (accuracyModal) {
            // 百分比属性：显示时乘100转换为百分比格式
            accuracyModal.textContent = Math.floor(stats.accuracy * 100);
            // 使用自定义tooltip
            this.bindCustomTooltip(accuracyModal, () => this.getStatTooltip('accuracy'));
        }

        const dodgeModal = document.getElementById('dodge-modal');
        if (dodgeModal) {
            // 百分比属性：显示时乘100转换为百分比格式
            dodgeModal.textContent = Math.floor(stats.dodgeRate * 100);
            // 使用自定义tooltip
            this.bindCustomTooltip(dodgeModal, () => this.getStatTooltip('dodgeRate'));
        }

        // 更新韧性显示
        const tenacityModal = document.getElementById('tenacity-modal');
        if (tenacityModal) {
            tenacityModal.textContent = Math.floor((stats.tenacity || 0) * 100);
            this.bindCustomTooltip(tenacityModal, () => this.getStatTooltip('tenacity'));
        }

        // 更新暴击伤害显示
        const critDamageModal = document.getElementById('crit-damage-modal');
        if (critDamageModal) {
            critDamageModal.textContent = stats.critDamage || 0;
            this.bindCustomTooltip(critDamageModal, () => `
                <div class="font-bold text-rose-400 mb-1">暴击伤害值</div>
                <div class="text-light/70">影响高倍率暴击的概率</div>
                <div class="text-light/60 text-[10px] mt-1">每10点提升1%高倍率概率</div>
            `);
        }

        // 更新人物立绘
        this.updateCharacterBodyImageModal();

        // 更新装备显示
        if (this.equipmentPanel) this.equipmentPanel.updateCharacterEquipmentDisplayModal();

        // 更新精炼信息
        if (this.equipmentPanel) this.equipmentPanel.updateRefineInfoModal(this.selectedRefineSlot || 'weapon');
    }

    // 更新弹框内人物立绘
    P.updateCharacterBodyImageModal = function () {
        const characterBodyModal = document.getElementById('character-body-modal');
        if (characterBodyModal) {
            characterBodyModal.src = this.getCharacterArtUrl();
        }
    }

    // ==================== 人物形象自由切换（2026-12-29 用户定案） ====================
    // 交互：人物面板立绘左右按钮循环「自动 → 档1..档5」；大图实时预览（所见即所得）；
    // 未解锁档只灰度预览不穿上；入口只在人物面板（战斗弹窗全屏天然挡住，无锁代码）。

    /** 形象循环长度：1 个「自动」位 + 5 个档位（QArt.HERO_TIERS 4 个阈值 → 5 档；取不到时兜底 4 档） */
    P._appearanceCycleLength = function () {
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        const tiers = QArt && QArt.HERO_TIERS ? QArt.HERO_TIERS.length : 4;
        return 1 + tiers + 1;
    }

    /** 当前循环位置：预览态（按到未解锁档）→ preview+1；否则 appearance.tier null/缺 → 0（自动）、tier+1 */
    P._appearanceCyclePos = function () {
        if (this._appearancePreviewTier !== undefined && this._appearancePreviewTier !== null) {
            return this._appearancePreviewTier + 1;
        }
        const tier = this.persistentState?.player?.appearance?.tier;
        return (tier === null || tier === undefined) ? 0 : tier + 1;
    }

    /**
     * 左右按钮循环（dir = -1 / +1，环绕）。
     * 位置 → 档：0 = 自动（清 tier 回跟随）；1..5 = 固定档 0..4 —— **已解锁才写档**（越权档只预览：
     * 大图灰度 + 状态行锁标提示，再按一下就过去，不弹提示打断）。
     */
    P._appearanceCycle = function (dir) {
        const len = this._appearanceCycleLength();
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        const realm = this.persistentState?.player?.realm?.currentRealm || 0;
        const unlockedMax = QArt && QArt.heroTier ? QArt.heroTier(realm) : 0;   // 已解锁最高档 index
        const pos = (this._appearanceCyclePos() + dir + len) % len;
        const wantTier = pos - 1;                          // -1 = 自动位
        if (wantTier >= 0 && wantTier > unlockedMax) {
            this._appearancePreviewTier = wantTier;        // 未解锁：只预览，不写 appearance
        } else {
            this._appearancePreviewTier = undefined;
            if (wantTier < 0) this.clearAppearanceTier();
            else this.setAppearanceTier(wantTier);
        }
        this.updateCharacterBodyImageModal();
        this.renderAppearanceSwitcher();
    }

    P._appearanceCyclePrev = function () { this._appearanceCycle(-1); }
    P._appearanceCycleNext = function () { this._appearanceCycle(1); }

    /**
     * 渲染切换器状态行：进度点 ●○○○○（当前档金色）+ 模式文字（自动跟随 / 已固定：xx / 🔒 上级境界解锁）。
     * 大图灰度也在这里同步（预览未解锁档时 grayscale）。
     */
    P.renderAppearanceSwitcher = function () {
        const statusEl = document.getElementById('appearance-status');
        if (!statusEl) return;
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        const realm = this.persistentState?.player?.realm?.currentRealm || 0;
        const unlockedMax = QArt && QArt.heroTier ? QArt.heroTier(realm) : 0;
        const preview = this._appearancePreviewTier;
        const activeTier = (preview !== undefined && preview !== null) ? preview
            : (QArt && QArt.effectiveHeroTier ? QArt.effectiveHeroTier(this) : 0);
        const tierName = (t) => ['凡人', '炼气', '筑基', '金丹', '元婴', '化神'][t + 1] || ('档' + (t + 1));
        const dots = Array.from({ length: 5 }, (_, i) =>
            `<span class="${i === activeTier ? 'text-gold-ink' : 'text-ink-faint'}">●</span>`).join('');
        const locked = preview !== undefined && preview !== null && preview > unlockedMax;
        const tierNow = this.persistentState?.player?.appearance?.tier;
        const modeText = locked
            ? `<span class="text-ink-soft">🔒 ${tierName(preview)}形象 · 上级境界解锁</span>`
            : (tierNow === null || tierNow === undefined)
                ? `自动跟随境界（当前 ${tierName(unlockedMax)}）`
                : `已固定：${tierName(tierNow)}`;
        statusEl.innerHTML = `<span class="flex items-center gap-0.5 text-[10px]">${dots}</span><span class="text-[11px] text-ink-soft">${modeText}</span>`;
        // 大图：预览未解锁档 → 直接换那张立绘的灰度版（玩家提前看到下一形态长什么样，再按一下就过去，不打断）；其它 → 真实形象
        const img = document.getElementById('character-body-modal');
        if (img && QArt && QArt.heroTierUrl) {
            const url = (locked && preview !== null) ? QArt.heroTierUrl(this, preview) : this.getCharacterArtUrl();
            if (img.dataset.appearanceUrl !== url) {
                img.dataset.appearanceUrl = url;
                img.src = url;
            }
        }
        if (img) img.style.filter = locked ? 'grayscale(1) opacity(0.55)' : '';
    }

    /**
     * 固定形象档（越权拒绝——tier 不得高于当前境界解锁档；UI 侧不会发，防御存档手改/控制台调用）。
     * @param {number} tier 档 index（0 起）
     */
    P.setAppearanceTier = function (tier) {
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        const p = this.persistentState.player;
        if (!p.appearance || typeof p.appearance !== 'object') p.appearance = { tier: null };
        const realm = p.realm?.currentRealm || 0;
        const unlockedMax = QArt && QArt.heroTier ? QArt.heroTier(realm) : 0;
        if (!Number.isInteger(tier) || tier < 0 || tier > unlockedMax) return;   // 越权/非法静默拒绝
        p.appearance.tier = tier;
        this.updateCharacterBodyImage();               // 面板外立绘 + 头像同步
        this._skillConfigToast('形象已切换', '地图立即更换，战斗下一场生效', 'spirit', 'fa-wand-magic-sparkles');
    }

    /** 回到自动跟随境界 */
    P.clearAppearanceTier = function () {
        const p = this.persistentState.player;
        if (!p.appearance || typeof p.appearance !== 'object') p.appearance = { tier: null };
        p.appearance.tier = null;
        this.updateCharacterBodyImage();
    }

    // 更新技能树模态窗口内容
    // 刷新技能树面板头部（境界 + 灵力）。updateSkillTreeModal 负责整个面板；本方法只动头部两个数字，
    // 供升级回调等局部刷新场景用（2026-12-27 bug fix：升级扣了灵力但头部不刷，玩家以为没生效）。
    P._refreshSkillTreeHeader = function () {
        const realmEl = document.getElementById('skill-tree-realm');
        if (realmEl) {
            realmEl.textContent = (this.metadata.realmConfig?.[this.persistentState.player.realm.currentRealm]?.name || '未知境界') + '境';
        }
        const energyEl = document.getElementById('skill-tree-energy');
        if (energyEl) {
            energyEl.textContent = `${Math.floor(this.persistentState.player.energy)}/${this.persistentState.player.maxEnergy}`;
        }
    }

    P.updateSkillTreeModal = function () {
        // 面板不在 DOM（元素全 null）时跳过——attemptBreakthrough 成功路径现在也会调本方法
        // （2026-12-27 bug fix 根因 C），玩家没开技能树面板时不该抛 TypeError。
        const realmEl = document.getElementById('skill-tree-realm');
        if (!realmEl) return;
        // 更新顶部信息
        const realmName = this.metadata.realmConfig?.[this.persistentState.player.realm.currentRealm]?.name || '未知境界';
        realmEl.textContent = realmName + '境';
        const energyEl = document.getElementById('skill-tree-energy');
        if (energyEl) {
            energyEl.textContent =
                `${Math.floor(this.persistentState.player.energy)}/${this.persistentState.player.maxEnergy}`;
        }

        // 生成境界Tabs
        this.generateRealmTabs();

        // 默认显示当前境界的技能树
        this.showRealmSkillTree(this.persistentState.player.realm.currentRealm);
    }

    // 生成境界选择Tabs
    P.generateRealmTabs = function () {
        const tabsContainer = document.getElementById('skill-realm-tabs');
        if (!tabsContainer) return;

        tabsContainer.innerHTML = '';
        const currentRealm = this.persistentState.player.realm.currentRealm;

        // 只显示当前已达到的境界（选中态只切 .active，外观由 CSS .q-tab.active 负责）
        this.metadata.realmConfig.forEach((realmConfig, realmIndex) => {
            if (realmIndex > currentRealm) return;

            const tab = document.createElement('button');
            tab.className = `q-tab${realmIndex === currentRealm ? ' active' : ''}`;
            tab.textContent = realmConfig.name + '境';
            tab.dataset.realm = realmIndex;

            tab.addEventListener('click', () => {
                this.showRealmSkillTree(realmIndex);
                // 更新tab样式
                tabsContainer.querySelectorAll('button').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
            });

            tabsContainer.appendChild(tab);
        });
    }

    // 显示指定境界的技能树
    P.showRealmSkillTree = function (realmIndex) {
        const container = document.getElementById('skill-tree-container');
        if (!container) return;

        // 创建技能树可视化（L3：纸贴节点 + 虚线连线；不再铺 Images/skill-tree.jpg 黑底背景图）
        container.innerHTML = `
            <div class="relative w-full h-full q-skill-board">
                <!-- 四向虚线连线（中心 → 节点位置；节点在上下左右，不需要斜线） -->
                <div class="q-skill-links">
                    <div class="q-skill-link q-skill-link-up"></div>
                    <div class="q-skill-link q-skill-link-right"></div>
                    <div class="q-skill-link q-skill-link-left"></div>
                    <div class="q-skill-link q-skill-link-down"></div>
                </div>
                <!-- 中心枢纽 -->
                <div class="q-skill-hub"><i class="fa fa-yin-yang"></i></div>
                <!-- 技能节点叠加层 -->
                <div id="skill-nodes-layer" class="absolute inset-0">
                    <!-- 节点将在这里动态生成 -->
                </div>
            </div>
        `;

        // 生成技能节点
        this.generateSkillNodes(realmIndex);
    }

    // 生成技能节点（外观走 CSS .q-skill-node 系列；图标按技能类型）
    P.generateSkillNodes = function (realmIndex) {
        const nodesLayer = document.getElementById('skill-nodes-layer');
        if (!nodesLayer) return;

        // 重渲染前清空节点层（2026-12-27 bug fix）：升级回调里直接调本方法（不经过
        // showRealmSkillTree 的 innerHTML 重建），旧节点带着旧监听和旧 canUpgrade 状态
        // 留在 DOM 里 → 每升一级叠加 4 个重叠节点、点击命中旧节点行为错乱。
        nodesLayer.innerHTML = '';

        // 获取该境界的所有技能树
        const realmSkillTrees = this.metadata.realmSkills.filter(tree => tree.realmRequired === realmIndex);

        // 按类型分配位置（四个方向）
        const positions = [
            { type: 'attack', x: '50%', y: '16%', label: '攻击技能', icon: 'fa-khanda' },
            { type: 'defense', x: '78%', y: '50%', label: '防御技能', icon: 'fa-shield-halved' },
            { type: 'recovery', x: '22%', y: '50%', label: '恢复技能', icon: 'fa-heart' },
            { type: 'special', x: '50%', y: '84%', label: '特殊技能', icon: 'fa-star' }
        ];

        positions.forEach(pos => {
            const skillTree = realmSkillTrees.find(tree => tree.type === pos.type);
            if (!skillTree) return;

            const currentLevel = this.persistentState.player.skills.levels?.[skillTree.id] || 0;
            const maxLevel = skillTree.levels.length;
            const isUnlocked = currentLevel > 0;
            const canUpgrade = this.canUpgradeSkill(skillTree, currentLevel);

            // 创建节点
            const node = document.createElement('div');
            node.className = `q-skill-node q-skill-${pos.type}${isUnlocked ? '' : ' q-skill-node-locked'}${
                canUpgrade.canUpgrade ? ' q-skill-node-upgradeable' : ''
            } absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer`;
            node.style.left = pos.x;
            node.style.top = pos.y;
            node.dataset.skillType = pos.type;

            node.innerHTML = `
                <div class="q-skill-disc">
                    <i class="fa ${isUnlocked ? pos.icon : 'fa-lock'}"></i>
                </div>
                <div class="q-skill-name">${skillTree.name}</div>
                <div class="q-skill-lv${isUnlocked ? '' : ' q-skill-lv-locked'}">Lv.${currentLevel}/${maxLevel}</div>
                ${canUpgrade.canUpgrade ? '<div class="q-skill-up"><i class="fa fa-arrow-up"></i></div>' : ''}
            `;

            // 点击事件
            node.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showSkillDetail(skillTree, realmIndex, node);
            });

            nodesLayer.appendChild(node);
        });
    }

    // 显示技能详情面板
    P.showSkillDetail = function (skillTree, realmIndex, nodeElement) {
        const detailPanel = document.getElementById('skill-detail-panel');
        if (!detailPanel) return;

        const currentLevel = this.persistentState.player.skills.levels?.[skillTree.id] || 0;
        const maxLevel = skillTree.levels.length;
        const currentSkill = currentLevel > 0 ? skillTree.levels[currentLevel - 1] : null;
        const nextSkill = currentLevel < maxLevel ? skillTree.levels[currentLevel] : null;
        const canUpgrade = this.canUpgradeSkill(skillTree, currentLevel);

        // 更新详情面板内容
        document.getElementById('skill-detail-name').textContent = skillTree.name;

        // 等级显示
        document.getElementById('skill-detail-level').textContent =
            currentLevel > 0 ? `Lv.${currentLevel}` : '未学习';

        document.getElementById('skill-detail-type').textContent =
            `${this.metadata.realmConfig[realmIndex].name}境 · ${
                skillTree.type === 'attack' ? '攻击技能' :
                skillTree.type === 'defense' ? '防御技能' :
                skillTree.type === 'recovery' ? '恢复技能' : '特殊技能'
            }`;

        document.getElementById('skill-detail-desc').textContent =
            currentSkill?.description || '未学习此技能';

        // 技能属性 - 紧凑标签（.q-tag-* 语义色，CSS 负责外观）
        const statsDiv = document.getElementById('skill-detail-stats');
        statsDiv.innerHTML = '';
        if (currentSkill) {
            const stats = [];

            if (currentSkill.damageMultiplier) {
                stats.push(`<span class="q-tag q-tag-red">伤害 ${currentSkill.damageMultiplier}x</span>`);
            }
            if (currentSkill.defenseBonus) {
                stats.push(`<span class="q-tag q-tag-blue">减伤 ${Math.round(currentSkill.defenseBonus * 100)}%</span>`);
            }
            if (currentSkill.healPercentage) {
                stats.push(`<span class="q-tag q-tag-green">恢复 ${Math.round(currentSkill.healPercentage * 100)}%</span>`);
            }
            if (currentSkill.dodgeBonus) {
                stats.push(`<span class="q-tag q-tag-yellow">闪避 +${Math.round(currentSkill.dodgeBonus * 100)}%</span>`);
            }
            stats.push(`<span class="q-tag q-tag-purple">消耗 ${currentSkill.energyCost}</span>`);

            statsDiv.innerHTML = stats.join('');
        }

        // 详情头部的类型图标
        const typeIcon = { attack: 'fa-khanda', defense: 'fa-shield-halved', recovery: 'fa-heart', special: 'fa-star' }[skillTree.type] || 'fa-magic';
        const iconEl = document.getElementById('skill-detail-icon');
        if (iconEl) iconEl.className = `fa ${typeIcon} q-skill-icon-${skillTree.type} text-lg`;

        // 升级成本
        const costDiv = document.getElementById('skill-upgrade-cost');
        if (nextSkill && canUpgrade.canUpgrade) {
            costDiv.innerHTML = `<span class="text-spirit-ink font-bold">${nextSkill.energyCost} 灵力</span>`;
        } else if (currentLevel >= maxLevel) {
            costDiv.innerHTML = '<span class="text-gold-ink text-xs font-bold">已满级</span>';
        } else {
            costDiv.innerHTML = `<span class="text-red-400 text-xs">${canUpgrade.reason}</span>`;
        }

        // 升级按钮（外观走 .q-btn；文案 + 图标一起写，旧实现 textContent 会把 <i> 抹掉）
        const upgradeBtn = document.getElementById('skill-upgrade-btn');
        upgradeBtn.disabled = !canUpgrade.canUpgrade;

        if (canUpgrade.canUpgrade) {
            upgradeBtn.className = 'q-btn q-btn-primary w-full';
            upgradeBtn.innerHTML = '<i class="fa fa-arrow-up"></i> 升级';
        } else {
            upgradeBtn.className = 'q-btn w-full';
            upgradeBtn.innerHTML = currentLevel >= maxLevel ? '<i class="fa fa-check"></i> 已满级' : '<i class="fa fa-ban"></i> 无法升级';
        }

        // 移除旧的点击事件监听器
        const newUpgradeBtn = upgradeBtn.cloneNode(true);
        upgradeBtn.parentNode.replaceChild(newUpgradeBtn, upgradeBtn);

        // 添加新的点击事件
        if (canUpgrade.canUpgrade) {
            newUpgradeBtn.addEventListener('click', () => {
                this.upgradeSkill(skillTree.id);
                // 2026-12-27 bug fix：无论成败都重渲染（失败也把按钮/角标对齐当下状态）+
                // 刷新头部灵力（以前只在打开面板时刷新，升级扣了灵力玩家看不见 =「没生效」）。
                this.generateSkillNodes(realmIndex);
                this.showSkillDetail(skillTree, realmIndex, nodeElement);
                this._refreshSkillTreeHeader();
            });
        }

        // 显示详情内容
        const placeholder = document.getElementById('skill-detail-placeholder');
        const content = document.getElementById('skill-detail-content');

        if (placeholder) placeholder.classList.add('hidden');
        if (content) content.classList.remove('hidden');
    }

    // 检查是否可以升级技能
    P.canUpgradeSkill = function (skillTree, currentLevel) {
        const player = this.persistentState.player;
        const nextSkill = skillTree.levels[currentLevel];

        // 检查是否满级
        if (currentLevel >= skillTree.levels.length) {
            return { canUpgrade: false, reason: '已满级' };
        }

        // 检查境界要求
        if (player.realm.currentRealm < skillTree.realmRequired) {
            return { canUpgrade: false, reason: '境界不足' };
        }

        // 检查阶段要求
        if (nextSkill.stageRequired && player.realm.currentStage < nextSkill.stageRequired) {
            const realmName = this.metadata.realmConfig[player.realm.currentRealm]?.stages[nextSkill.stageRequired - 1]?.name || nextSkill.stageRequired;
            return { canUpgrade: false, reason: `需要${realmName}阶段` };
        }

        // 检查灵力消耗
        if (player.energy < nextSkill.energyCost) {
            return { canUpgrade: false, reason: `灵力不足 (需要${nextSkill.energyCost})` };
        }

        return { canUpgrade: true, reason: '' };
    }

    // 升级技能
    P.upgradeSkill = function (skillTreeId) {
        if (!this.realmSkillSystem) {
            console.error('技能树系统未初始化');
            return false;
        }

        const result = this.realmSkillSystem.upgradeSkillTree(skillTreeId);
        const success = !!(result && result.ok);

        if (success) {
            this.addBattleLog('技能升级成功！');

            // ✅ 触发技能升级事件
            if (typeof window !== 'undefined' && window.eventManager) {
                window.eventManager.emit('skill:upgrade', {
                    skillTreeId: skillTreeId,
                    timestamp: Date.now()
                });
            }
        } else {
            // 2026-12-27 bug fix：失败不再静默——「点了没反应」就是这里的静默 return false。
            // 渲染详情时 canUpgradeSkill 判 true，点击当下重校验可能已不满足（灵力被战斗消耗、
            // 阶段门槛差一点），弹 warning 让玩家知道为什么没升。
            this.showNotification(`升级失败：${result?.reason || '条件不满足'}`, 'warning');
        }

        return success;
    }

    // 根据稀有度和类型获取装备颜色

    // 打开自动战斗配置弹窗
    P.openAutoBattleModal = function () {
        const modal = document.getElementById('auto-battle-modal');
        if (modal) {
            this.syncAutoBattleSettingsToModal();
            modal.classList.remove('hidden');
        }
    }

    // 关闭自动战斗配置弹窗
    P.closeAutoBattleModal = function () {
        const modal = document.getElementById('auto-battle-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // 同步自动战斗设置到弹窗
    P.syncAutoBattleSettingsToModal = function () {
        const settings = this.persistentState.settings.autoBattleSettings;

        // 同步复选框状态
        const modalGreen = document.getElementById('modal-auto-battle-green');
        const modalYellow = document.getElementById('modal-auto-battle-yellow');
        const modalRed = document.getElementById('modal-auto-battle-red');
        const modalPurple = document.getElementById('modal-auto-battle-purple');

        if (modalGreen) {
            modalGreen.checked = settings.targetColors.includes('green');
        }
        if (modalYellow) {
            modalYellow.checked = settings.targetColors.includes('yellow');
        }
        if (modalRed) {
            modalRed.checked = settings.targetColors.includes('red');
        }
        if (modalPurple) {
            modalPurple.checked = settings.targetColors.includes('purple');
        }

        // §11.1D：等级上限开关（maxLevelRatio 1.5 = 勾选 / 0 = 关闭；老档 undefined 按 1.5 视为勾选）
        const modalCap = document.getElementById('modal-auto-battle-level-cap');
        if (modalCap) {
            const cap = Number(settings.maxLevelRatio);
            modalCap.checked = !Number.isFinite(cap) || cap > 0;
        }

        // 攻击速度三档（2026-12-28）：存档 intervalMs → 单选（undefined/1000 → 标准档）
        const speedToId = { 2000: 'modal-auto-battle-speed-slow', 500: 'modal-auto-battle-speed-fast' };
        const speedEl = document.getElementById(speedToId[settings.intervalMs] || 'modal-auto-battle-speed-normal');
        if (speedEl) speedEl.checked = true;

        // 同步按钮状态
        const modalBtn = document.getElementById('modal-toggle-auto-battle-btn');
        if (modalBtn) {
            if (settings.enabled) {
                modalBtn.innerHTML = '<i class="fa fa-pause"></i> 停止自动战斗';
                modalBtn.classList.remove('from-green-600', 'to-green-500');
                modalBtn.classList.add('from-red-600', 'to-red-500');
            } else {
                modalBtn.innerHTML = '<i class="fa fa-play"></i> 开始自动战斗';
                modalBtn.classList.remove('from-red-600', 'to-red-500');
                modalBtn.classList.add('from-green-600', 'to-green-500');
            }
        }
    }

    // 切换自动战斗
    P.toggleAutoBattle = function () {
        this.persistentState.settings.autoBattleSettings.enabled = !this.persistentState.settings.autoBattleSettings.enabled;
        const modalBtn = document.getElementById('modal-toggle-auto-battle-btn');

        if (this.persistentState.settings.autoBattleSettings.enabled) {
            this.updateAutoBattleDockButton(true);
            if (modalBtn) {
                modalBtn.innerHTML = '<i class="fa fa-pause"></i> 停止自动战斗';
                modalBtn.classList.remove('from-green-600', 'to-green-500');
                modalBtn.classList.add('from-red-600', 'to-red-500');
            }
            this.startAutoBattle();
        } else {
            this.updateAutoBattleDockButton(false);
            if (modalBtn) {
                modalBtn.innerHTML = '<i class="fa fa-play"></i> 开始自动战斗';
                modalBtn.classList.remove('from-red-600', 'to-red-500');
                modalBtn.classList.add('from-green-600', 'to-green-500');
            }
            this.stopAutoBattle();
        }
    }

    // 顶部「自动」按钮：只反映开关状态（图标 + 文字 + 高亮），点击仍是打开自动战斗设置弹窗。
    // 只改 <i>/<span>，不要 innerHTML 整体重写——会把 _applyDockArt 注入的 <img class="dock-icon-img"> 抹掉
    // （2026-12-19 实机：图接上后唯独「自动」还是 FA）。末尾再调一次 _applyDockArt（幂等）：img 被 404 自删后也能回来
    P.updateAutoBattleDockButton = function (enabled) {
        const btn = document.getElementById('auto-battle-btn');
        if (!btn) return;
        btn.classList.toggle('auto-on', !!enabled);
        const i = btn.querySelector('i.fa');
        if (i) i.className = enabled ? 'fa fa-pause text-white' : 'fa fa-bolt text-gold-dark';
        const label = btn.querySelector('span');
        if (label) { label.textContent = enabled ? '自动中' : '自动'; label.className = enabled ? 'text-white' : ''; }
        btn.setAttribute('data-tooltip', enabled ? '自动战斗进行中（点击设置）' : '自动进行战斗，消耗灵力');
        this._applyDockArt();
    }

    // 从存档恢复顶部「自动」按钮状态（toggleAutoBattle 只在点击时刷新，读档后不会同步）
    P.syncAutoBattleDockButton = function () {
        const s = this.persistentState && this.persistentState.settings && this.persistentState.settings.autoBattleSettings;
        this.updateAutoBattleDockButton(!!(s && s.enabled));
    }

    // 更新自动战斗目标颜色（从弹窗读取）
    P.updateAutoBattleTargetColorsFromModal = function () {
        const targetColors = [];

        const modalGreen = document.getElementById('modal-auto-battle-green');
        const modalYellow = document.getElementById('modal-auto-battle-yellow');
        const modalRed = document.getElementById('modal-auto-battle-red');
        const modalPurple = document.getElementById('modal-auto-battle-purple');

        if (modalGreen && modalGreen.checked) {
            targetColors.push('green');
        }
        if (modalYellow && modalYellow.checked) {
            targetColors.push('yellow');
        }
        if (modalRed && modalRed.checked) {
            targetColors.push('red');
        }
        if (modalPurple && modalPurple.checked) {
            targetColors.push('purple');
        }

        // 同步到导航栏中的复选框（如果存在）
        const navGreen = document.getElementById('auto-battle-green');
        const navYellow = document.getElementById('auto-battle-yellow');
        const navRed = document.getElementById('auto-battle-red');
        const navPurple = document.getElementById('auto-battle-purple');

        if (navGreen) navGreen.checked = targetColors.includes('green');
        if (navYellow) navYellow.checked = targetColors.includes('yellow');
        if (navRed) navRed.checked = targetColors.includes('red');
        if (navPurple) navPurple.checked = targetColors.includes('purple');

        this.persistentState.settings.autoBattleSettings.targetColors = targetColors;

        // §11.1D：等级上限开关（勾 = 1.5 / 不勾 = 0 关闭）
        const modalCap = document.getElementById('modal-auto-battle-level-cap');
        if (modalCap) {
            this.persistentState.settings.autoBattleSettings.maxLevelRatio = modalCap.checked ? 1.5 : 0;
        }
    }

    // 打开注销账号弹窗
    P.openDeleteAccountModal = function () {
        const modal = document.getElementById('delete-account-modal');
        if (modal) {
            // 清空密码输入
            const passwordInput = document.getElementById('delete-account-password');
            if (passwordInput) {
                passwordInput.value = '';
            }
            // 隐藏错误提示
            const errorMsg = document.getElementById('delete-password-error');
            if (errorMsg) {
                errorMsg.classList.add('hidden');
            }
            modal.classList.remove('hidden');
        }
    }

    // 关闭注销账号弹窗
    P.closeDeleteAccountModal = function () {
        const modal = document.getElementById('delete-account-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // ========== 设置弹窗（S2 技能语音：battle-presentation.md §四.2） ==========
    // 入口在头像菜单「设置」。分段按钮选 voiceMode（off / tts / clip / both），range 调 voiceVolume / voiceRate / bgmVolume / sfxVolume。

    P.openSettingsModal = function () {
        const modal = document.getElementById('settings-modal');
        if (!modal) return;
        this._renderAudioSettings();
        // §11.1C：越级攻击确认开关（settings.suppressionConfirm 缺省 = 开；老档零迁移）
        const confirmBox = document.getElementById('settings-suppression-confirm');
        if (confirmBox) confirmBox.checked = this.persistentState?.settings?.suppressionConfirm !== false;
        // S8.2：战斗震荡开关（settings.cameraShake 缺省 = 开；老档零迁移）
        const shakeBox = document.getElementById('settings-camera-shake');
        if (shakeBox) shakeBox.checked = this.persistentState?.settings?.cameraShake !== false;
        modal.classList.remove('hidden');
    }

    P.closeSettingsModal = function () {
        document.getElementById('settings-modal')?.classList.add('hidden');
    }

    /** 按当前 settings.audio 刷新弹窗控件（高亮 voiceMode 分段、range 填值、百分比文案、支持提示） */
    P._renderAudioSettings = function () {
        const audio = this.persistentState?.settings?.audio || {};
        document.querySelectorAll('[data-voice-mode]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-voice-mode') === audio.voiceMode);
        });
        const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;
        const LABEL_ID = { voiceVolume: 'voice-volume-val', voiceRate: 'voice-rate-val', bgmVolume: 'bgm-volume-val', sfxVolume: 'sfx-volume-val' };
        // 地图音乐开关：勾选框 checked 跟随 mapBgmEnabled（不走 range/百分比路径）
        const mapSw = document.getElementById('audio-mapBgmEnabled');
        if (mapSw) mapSw.checked = audio.mapBgmEnabled !== false;
        document.querySelectorAll('[data-audio-key]').forEach(input => {
            const key = input.getAttribute('data-audio-key');
            if (key === 'mapBgmEnabled') return;   // 勾选框上面已处理
            if (!(key in audio)) return;
            const v = Number(audio[key]) || 0;
            input.value = String(v);
            const label = LABEL_ID[key] ? document.getElementById(LABEL_ID[key]) : null;
            if (label) label.textContent = key === 'voiceRate' ? `${v.toFixed(2)}×` : pct(v);
        });
        const hint = document.getElementById('voice-support-hint');
        if (hint) {
            const ok = !!this.audioManager?.voicePlayer?.hasZhVoice;
            hint.textContent = ok
                ? '浏览器语音：已就绪（有中文音色）。战斗中手动放技能会朗读技能名。'
                : '浏览器语音：当前设备 / 浏览器没有中文音色，朗读会静默——可改用「仅预录」模式，或换 Chrome / Edge。';
        }
    }

    /** 点 voiceMode 分段按钮：写设置，成功才切高亮 */
    P.pickAudioVoiceMode = function (mode) {
        const ok = this.setAudioSetting('voiceMode', mode);
        if (!ok) return false;
        document.querySelectorAll('[data-voice-mode]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-voice-mode') === mode);
        });
        return true;
    }

    /** 试听：强制朗读一句（跳过 1.5s 节流）；voiceMode=off 提示先开启；没有中文音色提示不支持 */
    P.previewVoice = function () {
        const audio = this.persistentState?.settings?.audio;
        const vp = this.audioManager?.voicePlayer;
        const toast = (msg) => (typeof this.showToast === 'function' ? this.showToast(msg) : console.log(msg));
        if (!audio || audio.voiceMode === 'off') { toast('语音已关闭：先开启一种语音模式再试听'); return false; }
        if (!vp || !vp.hasZhVoice) { toast('浏览器语音：当前设备 / 浏览器没有中文音色，无法朗读'); return false; }
        return vp.speak('重击！万剑归宗！', { force: true });
    }

    // 确认注销账号
    P.confirmDeleteAccount = function () {
        const passwordInput = document.getElementById('delete-account-password');
        const errorMsg = document.getElementById('delete-password-error');

        if (!passwordInput) return;

        const password = passwordInput.value;

        // 只做非空检查：密码是服务端 bcrypt 哈希，客户端没有、也不该持有可比对的口令；
        // 真正的校验由 /api/delete-account 完成（客户端存档里没有也不该有明文口令可比）
        if (!password) {
            if (errorMsg) {
                errorMsg.classList.remove('hidden');
            }
            return;
        }

        // 密码非空：关弹窗，提交服务端校验并注销
        if (errorMsg) {
            errorMsg.classList.add('hidden');
        }
        this.closeDeleteAccountModal();
        return this.deleteAccount(password);
    }
    
    // ❌ 已移除自动收集资源系统（v2.0资源系统重构）
    // 资源现在只能通过资源副本获取
    // toggleAutoCollect() { ... } - 已删除
    // startAutoCollect() { ... } - 已删除
    // stopAutoCollect() { ... } - 已删除

    // 打开资源采集弹窗
    // ❌ 已移除资源采集弹窗（v2.0资源系统重构）
    // openCollectResourcesModal() { ... }
    // closeCollectResourcesModal() { ... }

    // 打开商店弹窗
    P.openShopModal = function () {
        const modal = document.getElementById('shop-modal');
        if (modal) {
            this.renderShop();
            modal.classList.remove('hidden');
        }
    }

    /**
     * 渲染商店商品（单一数据源：metadata.shop.items；旧 HTML 手抄了 7 张卡，描述已经和 metadata 漂移）。
     * 外观走 CSS .q-shop-*。图标取 URL 收口到 itemArt：item.image 优先（宝箱等商品图）→ 药水表 POTION_IMAGES → 没有就走 FA 语义圆盘。
     */
    P.renderShop = function () {
        const container = document.getElementById('shop-items');
        if (!container) return;

        const items = this.metadata.shop?.items || [];
        const stones = this.persistentState.resources?.spiritStones || 0;
        const ICONS = { heal: 'fa-heart-pulse', energy: 'fa-bolt', attack: 'fa-fire', defense: 'fa-shield-halved', speed: 'fa-wind', luck: 'fa-clover', box: 'fa-box-open' };
        // 图标 key：药水按 effect，装备箱按 type
        const iconKey = (item) => item.type === 'random_equipment' ? 'box' : (item.effect || 'box');
        // 图标 URL：商品自己登记的 image（B4 白装宝箱）> 药水 Q 版表 > null（FA）
        const itemArt = (item) => item.image || (item.type === 'consumable' ? EndlessCultivationGame.POTION_IMAGES[item.id] : null) || null;

        const balance = document.getElementById('shop-balance');
        if (balance) balance.textContent = stones;

        container.innerHTML = items.map(item => {
            const key = iconKey(item);
            const canAfford = stones >= item.price;
            const art = itemArt(item);
            const faIcon = ICONS[key] || 'fa-box-open';
            // 图 404 / 路径错 → onerror 把 <img> 换回 FA（data-fa 存 FA 节点、属性用单引号；和 B2 / B3 同一套写法）
            return `
                <div class="q-shop-item">
                    <div class="q-shop-icon q-shop-icon-${key}">${art ? `<img class="q-shop-icon-img" src="${art}" alt="${item.name}" data-fa="<i class='fa ${faIcon}'></i>" onerror="this.outerHTML=this.dataset.fa">` : `<i class="fa ${faIcon}"></i>`}</div>
                    <div class="flex-1 min-w-0">
                        <h4 class="text-sm font-bold text-ink">${item.name}</h4>
                        <p class="text-xs text-ink-soft leading-snug mt-0.5">${item.description}</p>
                        <div class="flex items-center gap-2 mt-1.5">
                            <span class="q-shop-price"><i class="fa fa-coins"></i>${item.price}</span>
                            ${!canAfford ? '<span class="q-shop-broke">灵石不足</span>' : ''}
                        </div>
                    </div>
                    <button class="q-buy${canAfford ? '' : ' q-buy-disabled'}" data-item-id="${item.id}" ${canAfford ? '' : 'disabled'}>购买</button>
                </div>
            `;
        }).join('');
    }

    // 关闭商店弹窗
    P.closeShopModal = function () {
        const modal = document.getElementById('shop-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // ==================== VIP充值系统 ====================

    P.openRechargeModal = function () {
        const modal = document.getElementById('recharge-modal');
        if (modal) {
            // 更新余额和VIP显示
            const jadeDisplay = document.getElementById('recharge-jade-balance');
            if (jadeDisplay) jadeDisplay.textContent = this.persistentState.resources.jade || 0;
            const vipDisplay = document.getElementById('recharge-vip-level');
            if (vipDisplay) {
                const level = this.persistentState.vip?.level || 0;
                const info = this.vipSystem.getVIPInfo();
                vipDisplay.textContent = level > 0 ? `VIP${level}·${info.label}` : '普通修士';
            }
            this.renderRechargePackages();
            const msgEl = document.getElementById('recharge-message');
            if (msgEl) { msgEl.textContent = ''; msgEl.classList.add('hidden'); }
            modal.classList.remove('hidden');
        }
    }

    P.closeRechargeModal = function () {
        const modal = document.getElementById('recharge-modal');
        if (modal) modal.classList.add('hidden');
    }

    // 兑换卡密（一张卡密对应一个档位，只能用一次；档位由服务端按卡密决定）
    P.confirmRecharge = async function () {
        const input = document.getElementById('recharge-code-input');
        const btn = document.getElementById('recharge-submit-btn');
        const msgEl = document.getElementById('recharge-message');
        if (!input || !msgEl) return;

        const code = input.value.trim();
        if (!code) {
            this._setRechargeMessage(msgEl, '请输入充值卡密', false);
            return;
        }
        if (btn && btn.disabled) return;   // 请求进行中，防重复点击
        if (btn) btn.disabled = true;

        try {
            const result = await this.vipSystem.recharge(code);
            msgEl.classList.remove('hidden');

            if (result.success) {
                this._setRechargeMessage(msgEl, result.message, true);
                input.value = '';

                // 更新余额显示
                const jadeDisplay = document.getElementById('recharge-jade-balance');
                if (jadeDisplay) jadeDisplay.textContent = result.totalJade || this.persistentState.resources.jade;
                const vipDisplay = document.getElementById('recharge-vip-level');
                if (vipDisplay) {
                    const level = this.persistentState.vip?.level || 0;
                    const info = this.vipSystem.getVIPInfo();
                    vipDisplay.textContent = level > 0 ? `VIP${level}·${info.label}` : '普通修士';
                }

                // ✅ 触发充值成功事件
                if (typeof window !== 'undefined' && window.eventManager) {
                    window.eventManager.emit('recharge:success', {
                        jade: result.totalJade || this.persistentState.resources.jade,
                        vipLevel: this.persistentState.vip?.level || 0,
                        timestamp: Date.now()
                    });
                }

                this.addBattleLog(result.message);
            } else {
                this._setRechargeMessage(msgEl, result.message, false);
            }
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    /** 充值结果消息：只切 .q-msg-ok / .q-msg-err 语义 class */
    P._setRechargeMessage = function (msgEl, text, ok) {
        msgEl.textContent = text;
        msgEl.className = `recharge-message text-sm mt-2 ${ok ? 'q-msg-ok' : 'q-msg-err'}`;
    }

    // ==================== 仙玉商店 ====================

    P.openVIPShopModal = function () {
        const modal = document.getElementById('vip-shop-modal');
        if (modal) {
            this.renderVIPShopItems();
            modal.classList.remove('hidden');
        }
    }

    P.closeVIPShopModal = function () {
        const modal = document.getElementById('vip-shop-modal');
        if (modal) modal.classList.add('hidden');
    }

    // ==================== 图鉴系统 ====================

    P.openCollectionModal = function (tab) {
        const modal = document.getElementById('collection-modal');
        if (modal) modal.classList.remove('hidden');
        this.renderCollection(tab || 'enemy', 0, 0);
    }

    P.closeCollectionModal = function () {
        const modal = document.getElementById('collection-modal');
        if (modal) modal.classList.add('hidden');
    }

    P.openPetManagementModal = function () {
        const modal = document.getElementById('pet-management-modal');
        if (modal) modal.classList.remove('hidden');
        if (this.petSystem) this.petSystem.renderPetManagementPanel();
    }

    P.closePetManagementModal = function () {
        const modal = document.getElementById('pet-management-modal');
        if (modal) modal.classList.add('hidden');
        if (this.petSystem) this.petSystem.disposePetPreview();
    }

    P.renderCollection = function (tab, realmIdx = 0, rarityIdx = 0) {
        // 渲染逻辑在 collectionPanel.js（L3 Q 版重排抽出）；子 tab 点击走 #collection-subtabs 事件委托
        if (this.collectionPanel) this.collectionPanel.render(tab || 'enemy', realmIdx, rarityIdx);
    }

    // 购买仙玉商品
    P.buyVIPItem = function (itemId) {
        const result = this.jadeShop.buyItem(itemId);
        const msgEl = document.getElementById('vip-shop-message');
        if (msgEl) {
            msgEl.textContent = result.message;
            msgEl.className = `text-center text-sm px-5 pt-3 ${result.success ? 'q-msg-ok' : 'q-msg-err'}`;
            msgEl.classList.remove('hidden');
        }

        if (result.success) {
            // 装备箱掉落处理
            if (result.equipment) {
                // 图鉴：记录获取装备
                if (this.collectionSystem) {
                    this.collectionSystem.recordEquipment(result.equipment);
                }

                // 检查并提示用户是否装备更好的装备（非战斗场景）
                const equipped = this.checkAndEquipBetterGearWithPrompt(result.equipment);
                if (!equipped) {
                    if (!Array.isArray(this.persistentState.player.inventory)) {
                        this.persistentState.player.inventory = [];
                    }
                    this.persistentState.player.inventory.push(result.equipment);
                    this.addBattleLog(`获得${result.equipment.rarityDisplayName} ${result.equipment.name}，已放入背包！`);
                } else {
                    this.addBattleLog(`获得${result.equipment.rarityDisplayName} ${result.equipment.name}！`);
                }
            }
            // 更新UI
            this.updateUI();
            this.updateHealthBars();
            // 刷新仙玉余额和「买不起」态
            this.renderVIPShopItems();

            // 3秒后隐藏消息
            setTimeout(() => { if (msgEl) msgEl.classList.add('hidden'); }, 3000);
        }
    }

    // 渲染价目表（只展示，不含卡密；兑换走上方统一输入框）
    P.renderRechargePackages = function () {
        const container = document.getElementById('recharge-packages');
        if (!container) return;

        const packages = this.vipSystem.getRechargeCodes();
        container.innerHTML = packages.length ? packages.map((pkg) => `
            <div class="q-card px-4 py-3 flex items-center justify-between">
                <span class="text-ink font-bold text-sm">${pkg.label}</span>
                <span class="q-tag q-tag-purple"><i class="fa fa-gem mr-1"></i>${pkg.jade}仙玉</span>
            </div>
        `).join('') : '<div class="col-span-2 text-ink-soft text-xs py-2 text-center">暂无套餐信息</div>';
    }

    // 渲染仙玉商店商品（复用灵石商店的 .q-shop-* 词汇；图标按商品 type / 宝箱品质语义映射）
    P.renderVIPShopItems = function () {
        const container = document.getElementById('vip-shop-items');
        if (!container) return;

        const jade = this.persistentState.resources?.jade || 0;
        const ICONS = {
            box: 'fa-box-open', purple: 'fa-box-open', gold: 'fa-box-open', rainbow: 'fa-box-open',
            breakthrough: 'fa-gem', exp: 'fa-star', reforge: 'fa-rotate', fusion: 'fa-compress', pet: 'fa-egg'
        };
        // 图标 key：宝箱按品质；突破石（type=item）按 item 字段；其余按 type
        const iconKey = (item) => {
            if (item.type === 'equipment_box') return item.rarity || 'box';
            if (item.type === 'item') return item.item === 'breakthrough_stone' ? 'breakthrough' : 'box';
            return item.type;
        };

        const balance = document.getElementById('vip-shop-jade-balance');
        if (balance) balance.textContent = jade;

        container.innerHTML = JadeShop.SHOP_ITEMS.map(item => {
            const key = iconKey(item);
            const canAfford = jade >= item.jade;
            // 有图用图（JadeShop.SHOP_ITEMS[].image，和灵石商店药水同一套 .q-shop-icon-img）；没登记 → FA
            const iconHtml = item.image
                ? `<img class="q-shop-icon-img" src="${item.image}" alt="" data-fa="<i class='fa ${ICONS[key] || 'fa-box-open'}'></i>" onerror="this.outerHTML=this.dataset.fa">`
                : `<i class="fa ${ICONS[key] || 'fa-box-open'}"></i>`;
            return `
                <div class="q-shop-item">
                    <div class="q-shop-icon q-shop-icon-${key}">${iconHtml}</div>
                    <div class="flex-1 min-w-0">
                        <h4 class="text-sm font-bold text-ink">${item.name}</h4>
                        <p class="text-xs text-ink-soft leading-snug mt-0.5">${item.desc}</p>
                        <div class="flex items-center gap-2 mt-1.5">
                            <span class="q-shop-price"><i class="fa fa-gem"></i>${item.jade}</span>
                            ${!canAfford ? '<span class="q-shop-broke">仙玉不足</span>' : ''}
                        </div>
                    </div>
                    <button class="q-buy${canAfford ? '' : ' q-buy-disabled'}" data-item-id="${item.id}" ${canAfford ? '' : 'disabled'}>购买</button>
                </div>
            `;
        }).join('');
    }

    // ❌ 已移除自动采集相关功能（v2.0资源系统重构）
  
    // 更新自动战斗目标颜色（兼容旧导航栏复选框；元素已移除，逐项判空）
    P.updateAutoBattleTargetColors = function () {
        const targetColors = [];
        const green = document.getElementById('auto-battle-green');
        const yellow = document.getElementById('auto-battle-yellow');
        const red = document.getElementById('auto-battle-red');
        const purple = document.getElementById('auto-battle-purple');
        if (green && green.checked) targetColors.push('green');
        if (yellow && yellow.checked) targetColors.push('yellow');
        if (red && red.checked) targetColors.push('red');
        if (purple && purple.checked) targetColors.push('purple');
        this.persistentState.settings.autoBattleSettings.targetColors = targetColors;
    }

    // ❌ 已移除自动采集资源类型更新（v2.0资源系统重构）
    // updateAutoCollectResourceTypes() 已不再使用

    // 懒初始化自动战斗调度器（测试用 createGameInstance 绕过构造函数时也能拿到）。
    // 速度档从存档恢复（2026-12-28）：autoBattleSettings.intervalMs undefined → 1000 标准档
    P._getAutoBattleController = function () {
        if (this.autoBattleController) return this.autoBattleController;
        const AutoBattleControllerClass = typeof window !== 'undefined' ? window.AutoBattleController : null;
        if (!AutoBattleControllerClass) return null;
        this.autoBattleController = new AutoBattleControllerClass(this, {
            intervalMs: this.persistentState?.settings?.autoBattleSettings?.intervalMs,
        });
        return this.autoBattleController;
    }

    // 开始自动战斗（门面：只负责 UI 同步 + 启动调度器；是否出手由 AutoBattlePolicy 判定）
    P.startAutoBattle = function () {
        this.syncAutoBattleDockButton();
        const controller = this._getAutoBattleController();
        if (controller) controller.start();
    }

    // 停止自动战斗
    P.stopAutoBattle = function () {
        if (this.persistentState?.settings?.autoBattleSettings) {
            this.persistentState.settings.autoBattleSettings.enabled = false;
        }
        const controller = this._getAutoBattleController();
        if (controller) controller.stop();
        this.syncAutoBattleDockButton();
    }

    // 自动战斗速度调节（2026-12-28 TODO）：持久化 intervalMs 进 autoBattleSettings（undefined →
    // 1000 标准档，老档零迁移）+ 调度器热生效（运行中调速，下一拍立刻按新间隔出）。弹窗三档
    // 单选（慢 2000 / 标准 1000 / 快 500）change 事件调这里；clamp 在 Controller 侧统一做
    P.setAutoBattleInterval = function (ms) {
        const s = this.persistentState?.settings?.autoBattleSettings;
        if (!s) return;
        s.intervalMs = ms;                                    // 原样存档（UI 档位即合法值）
        const controller = this._getAutoBattleController();
        if (controller) controller.setIntervalMs(ms);
    }
    
    // ❌ 已移除自动挂机系统（v2.0 - 使用autoBattleSettings替代）
    // toggleAutoPlay() { ... } - 已删除
    // startAutoPlay() { ... } - 已删除
    // stopAutoPlay() { ... } - 已删除
    // ❌ 已移除自动收集资源（v2.0资源系统重构）
    // 资源现在只能通过资源副本获取
    // startAutoCollect() { ... } - 已删除

    // ❌ 已移除自动收集资源系统（v2.0资源系统重构）
    // stopAutoCollect() { ... } - 已删除

    

    // ❌ 已移除 collectResource() 函数（v2.0资源系统重构）
    // 资源现在只能通过资源副本获取

    // 添加战斗日志

    P.toggleMiniMapPopup = function (show = null) {
        const popup = document.getElementById('mini-map-popup');
        if (!popup) return;

        if (show === null) {
            // 切换状态
            popup.classList.toggle('hidden');
        } else if (show) {
            popup.classList.remove('hidden');
        } else {
            popup.classList.add('hidden');
        }
    }

    // ==================== 模态框工具函数 ====================

    // 显示选择模态框
    P.showSelectionModal = function (title, description, items, onSelect) {
        const modal = document.getElementById('selection-modal');
        const titleElement = document.getElementById('selection-modal-title');
        const descElement = document.getElementById('selection-modal-description');
        const contentElement = document.getElementById('selection-modal-content');

        titleElement.textContent = title;
        descElement.textContent = description || '';

        // 清空内容
        contentElement.innerHTML = '';

        // 添加选项（.q-list-row 纸贴行 + .q-list-num 序号圆盘）
        items.forEach((item, index) => {
            const itemElement = document.createElement('div');
            itemElement.className = 'q-list-row q-list-row-flex';
            itemElement.innerHTML = `
                <span class="q-list-num">${index + 1}</span>
                <div class="flex-1 min-w-0">
                    <div class="text-ink font-medium">${item.name}</div>
                    <div class="text-ink-soft text-sm">${item.description || ''}</div>
                </div>
                <i class="fa fa-chevron-right text-ink-faint"></i>
            `;
            itemElement.addEventListener('click', () => {
                this.hideSelectionModal();
                if (onSelect) onSelect(index);
            });
            contentElement.appendChild(itemElement);
        });

        // 显示模态框（关闭 / 取消事件在 bindEvents 里 bindEvent 一次）
        modal.classList.remove('hidden');
    }

    // 隐藏选择模态框
    P.hideSelectionModal = function () {
        const modal = document.getElementById('selection-modal');
        modal.classList.add('hidden');
    }

    // 显示提示模态框
    P.showAlertModal = function (title, message, type = 'info') {
        const modal = document.getElementById('alert-modal');
        const titleElement = document.getElementById('alert-modal-title');
        const messageElement = document.getElementById('alert-modal-message');
        const iconElement = document.getElementById('alert-modal-icon');

        titleElement.textContent = title;
        messageElement.textContent = message;

        // 根据类型切语义 class（图标 + 配色在 CSS 里；不再重写整条 className 字符串）
        const icons = {
            info: 'fa-info-circle',
            warning: 'fa-exclamation-triangle',
            error: 'fa-times-circle',
            success: 'fa-check-circle'
        };
        const type_ = icons[type] ? type : 'info';
        iconElement.className = `q-alert q-alert-${type_}`;
        iconElement.innerHTML = `<i class="fa ${icons[type_]}"></i>`;

        modal.classList.remove('hidden');
        // 关闭事件在 bindEvents 里 bindEvent 一次（旧版每次调用都重写 .onclick）
    }

    /**
     * Q 版确认框（替代浏览器原生确认对话框）：复用 #alert-modal 壳，多一个「取消」按钮。
     * @param {string} title
     * @param {string} message
     * @param {{ danger?: boolean, confirmText?: string, cancelText?: string }} [opts] danger = 红色确认按钮（放生 / 丢弃 / 退出副本）
     * @returns {Promise<boolean>} 确定 → true；取消 / 点遮罩 → false
     */
    P.showConfirmModal = function (title, message, opts = {}) {
        return new Promise((resolve) => {
            // 上一个确认框还没关（连点）→ 先按取消结算，防止 Promise 悬挂
            if (this._confirmResolve) this._confirmResolve(false);

            const modal = document.getElementById('alert-modal');
            const cancelBtn = document.getElementById('cancel-alert-modal');
            const okBtn = document.getElementById('close-alert-modal');
            this.showAlertModal(title, message, opts.danger ? 'warning' : 'info');

            cancelBtn.textContent = opts.cancelText || '取消';
            cancelBtn.classList.remove('hidden');
            okBtn.innerHTML = `<i class="fa fa-check"></i> ${opts.confirmText || '确定'}`;
            okBtn.classList.toggle('q-btn-danger', !!opts.danger);
            okBtn.classList.toggle('q-btn-primary', !opts.danger);

            const finish = (result) => {
                this._confirmResolve = null;
                cancelBtn.classList.add('hidden');
                okBtn.classList.remove('q-btn-danger');
                okBtn.classList.add('q-btn-primary');
                okBtn.innerHTML = '<i class="fa fa-check"></i> 确定';
                this.hideAlertModal();
                resolve(result);
            };
            this._confirmResolve = finish;
        });
    }

    // 显示通知（简化版本，直接调用alertModal）
    P.showNotification = function (message, type = 'info') {
        const titles = {
            info: '提示',
            warning: '警告',
            error: '错误',
            success: '成功'
        };
        this.showAlertModal(titles[type] || '提示', message, type);
    }

    // 隐藏提示模态框
    P.hideAlertModal = function () {
        const modal = document.getElementById('alert-modal');
        modal.classList.add('hidden');
    }

    // 显示获得装备的弹框
    P.showEquipmentObtainModal = function (equipment, boxName, callback) {
        // 移除已存在的模态框
        const existingModal = document.getElementById('equipment-obtain-modal');
        if (existingModal) {
            existingModal.remove();
        }

        // 获取装备颜色
        const colorClass = this.equipmentSystem.getEquipmentColorClass(equipment);
        const borderColor = this.equipmentSystem.getEquipmentColor(equipment.rarity, 'color');

        // 获取装备属性描述
        const statsDesc = this.equipmentSystem.getStatsDescription(equipment.stats);

        // 装备类型名称（从统一配置获取）
        const typeName = this.metadata.equipmentSlotConfig?.[equipment.type]?.name || '装备';

        const modalHtml = `
            <div id="equipment-obtain-modal" class="fixed inset-0 bg-ink/40 flex items-center justify-center z-50">
                <div class="q-card q-card-pop max-w-md w-full mx-4 p-6">
                    <h3 class="text-xl font-bold text-gold-ink mb-4 text-center">
                        <i class="fa fa-gift mr-2"></i> ${boxName}
                    </h3>

                    <div class="q-inset rounded-2xl p-4 mb-4 border-2" style="border-color: ${borderColor}">
                        <div class="text-center mb-3">
                            <div class="text-lg font-bold ${colorClass}">${equipment.name}</div>
                            <div class="text-sm text-ink-soft">境界：${this.equipmentSystem.getRealmName(equipment) || '等级' + equipment.level} · ${equipment.rarityDisplayName || '白色'}${typeName}</div>
                        </div>

                        <div class="text-sm text-ink text-center">
                            ${statsDesc || '无属性'}
                        </div>
                    </div>

                    <div class="text-center text-sm text-ink-soft mb-4">
                        点击确认后将自动装备或放入背包
                    </div>

                    <button id="confirm-equipment-obtain" class="q-btn q-btn-primary w-full">
                        <i class="fa fa-check"></i> 确认
                    </button>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);

        // 绑定确认按钮事件
        document.getElementById('confirm-equipment-obtain').addEventListener('click', () => {
            // 移除模态框
            const modal = document.getElementById('equipment-obtain-modal');
            if (modal) {
                modal.remove();
            }
            // 执行回调
            if (callback) {
                callback(true);
            }
        });
    }

    // 更新战斗日志UI

    // ==================== 资源副本系统 ====================

    /**
     * 显示副本列表界面
     */
    P.showDungeonList = function () {
        const container = document.getElementById('dungeon-list-container');
        if (!container) return;

        container.classList.remove('hidden');
        this.renderDungeonList();
    }

    /** 关闭副本列表（关闭按钮 / 点挑战进入战斗时调用） */
    P.hideDungeonList = function () {
        const container = document.getElementById('dungeon-list-container');
        if (container) container.classList.add('hidden');
    }

    /**
     * 渲染副本列表
     */
    P.renderDungeonList = function () {
        const dungeons = this.metadata.resourceDungeons;
        if (!dungeons) return;

        const container = document.getElementById('dungeon-cards');
        if (!container) return;

        container.innerHTML = '';

        Object.keys(dungeons).forEach(dungeonId => {
            const dungeon = dungeons[dungeonId];
            const card = this.createDungeonCard(dungeonId, dungeon);
            container.appendChild(card);
        });
    }

    /** 秘境场景图 URL（卡片封面 + 标题圆盘共用一处；战斗背景 battle2d.js 也拼同一个路径） */
    P._dungeonCoverUrl = function (dungeon) {
        return `Images/qstyle/dungeon-${dungeon.id}.webp`;
    }

    /**
     * 创建副本卡片（样式走 .q-dungeon-card；封面 + 标题圆盘都用秘境场景图，圆盘语义色按 dungeon.type）
     */
    P.createDungeonCard = function (dungeonId, dungeon) {
        const card = document.createElement('div');
        card.className = 'q-dungeon-card';
        const cover = this._dungeonCoverUrl(dungeon);

        card.innerHTML = `
            <div class="q-dungeon-cover">
                <img src="${cover}" alt="${dungeon.name}" loading="lazy">
            </div>

            <div class="dungeon-header flex items-center gap-3">
                <div class="q-dungeon-icon q-dungeon-icon-${dungeon.type}"><img class="q-dungeon-icon-img" src="${cover}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('i'), { className: 'fa ${dungeon.icon}' }))"></div>
                <div class="min-w-0">
                    <h3 class="text-base font-bold text-ink">${dungeon.name}</h3>
                    <p class="text-xs text-ink-soft leading-snug mt-0.5">${dungeon.description}</p>
                </div>
            </div>

            <div class="difficulty-buttons flex flex-col gap-2">
                ${this.createDifficultyButtons(dungeonId, dungeon)}
            </div>

            <div class="dungeon-info text-xs text-ink-soft">
                <p><i class="fa fa-crown text-gold-ink mr-1"></i>VIP特权: VIP1可扫荡</p>
            </div>
        `;

        return card;
    }

    /**
     * 创建难度按钮（.dungeon-btn / .sweep-btn 是 document 级事件委托的钩子，必须保留）
     */
    P.createDifficultyButtons = function (dungeonId, dungeon) {
        const difficulties = ['easy', 'medium', 'hard'];
        const difficultyNames = { easy: '简单', medium: '普通', hard: '困难' };

        const vipLevel = this.persistentState.vip?.level || 0;
        const canSweep = vipLevel >= 1;

        let html = '';

        difficulties.forEach(diff => {
            const config = dungeon.difficulties[diff];
            const currentAttempts = this.dungeon.getCurrentAttempts(dungeonId, diff);
            const maxAttempts = this.dungeon.getMaxAttempts(vipLevel);
            const hasRemaining = currentAttempts < maxAttempts;
            // 注意：玩家没有独立的 level 字段（等级由 realm.{currentRealm,currentStage,currentLevel} 表达）。
            // 此前用 (不存在的) level 与 level_req 比较，undefined < N 恒为 false，UI 上所有难度都不显示锁定；
            // 与 dungeon.js 保持一致，使用 calculateTotalLevel()
            const isLocked = this.calculateTotalLevel() < config.level_req;
            const hasCleared = this.hasClearedDungeon(dungeonId, diff);
            const blocked = isLocked || !hasRemaining;

            html += `
                <div class="difficulty-row flex gap-2">
                    <button class="dungeon-btn q-diff q-diff-${diff}${blocked ? ' q-diff-locked' : ''}"
                        data-dungeon="${dungeonId}"
                        data-difficulty="${diff}"
                        ${blocked ? 'disabled' : ''}>
                        <span class="flex justify-between items-center">
                            <span>${difficultyNames[diff]}</span>
                            <span class="text-xs font-bold">${currentAttempts}/${maxAttempts}</span>
                        </span>
                        ${isLocked ? `<span class="q-diff-lv">Lv.${config.level_req}解锁</span>` : ''}
                    </button>
                    ${canSweep && hasCleared ? `
                        <button class="sweep-btn q-sweep${!hasRemaining ? ' q-sweep-locked' : ''}"
                            data-dungeon="${dungeonId}"
                            data-difficulty="${diff}"
                            ${!hasRemaining ? 'disabled' : ''}>
                            <i class="fa fa-broom mr-1"></i>扫荡
                        </button>
                    ` : ''}
                </div>
            `;
        });

        return html;
    }

    /**
     * 检查是否已通关
     */
    P.hasClearedDungeon = function (dungeonId, difficulty) {
        const playerData = this.persistentState.player.resourceDungeons;
        return playerData && playerData[dungeonId] && playerData[dungeonId].cleared[difficulty];
    }

    /**
     * 显示副本通关界面
     */
    P.showDungeonComplete = function (reward) {
        const container = document.getElementById('dungeon-complete-container');
        if (!container) return;

        // 扫荡不走战斗：通关界面直接盖在列表上，先把列表收起来
        this.hideDungeonList();
        container.classList.remove('hidden');

        // 渲染奖励（样式走 .q-tag-*，颜色按资源语义）
        const rewardDiv = document.getElementById('dungeon-reward');
        if (rewardDiv) {
            let rewardHtml = '<h3 class="text-2xl font-bold text-gold-ink mb-4"><i class="fa fa-trophy mr-2"></i>副本通关！</h3>';
            rewardHtml += '<div class="flex flex-wrap justify-center gap-2">';

            if (reward.spirit_stones) {
                rewardHtml += `<span class="q-tag q-tag-blue"><i class="fa fa-gem mr-1"></i>灵石 +${reward.spirit_stones.toLocaleString()}</span>`;
            }

            if (reward.herbs) {
                rewardHtml += `<span class="q-tag q-tag-green"><i class="fa fa-leaf mr-1"></i>灵草 +${reward.herbs}</span>`;
            }

            if (reward.iron) {
                rewardHtml += `<span class="q-tag q-tag-orange"><i class="fa fa-cubes mr-1"></i>玄铁 +${reward.iron}</span>`;
            }

            if (reward.exp) {
                rewardHtml += `<span class="q-tag q-tag-purple"><i class="fa fa-star mr-1"></i>经验 +${reward.exp.toLocaleString()}</span>`;
            }

            if (reward.skillPoints) {
                rewardHtml += `<span class="q-tag q-tag-purple"><i class="fa fa-bolt mr-1"></i>技能点 +${reward.skillPoints}</span>`;
            }

            rewardHtml += '</div>';
            rewardDiv.innerHTML = rewardHtml;
        }
    }

    /**
     * 关闭副本通关界面
     */
    P.closeDungeonComplete = function () {
        const container = document.getElementById('dungeon-complete-container');
        if (container) {
            container.classList.add('hidden');
        }
        this.showDungeonList();
    }
})();
