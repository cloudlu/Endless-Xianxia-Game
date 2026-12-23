// 装备界面渲染模块 (src/ui/EquipmentPanel.js)
// TODO E7：从 equipment.js 抽出的全部 DOM 渲染方法（人物装备槽 / 境界角标 / 精炼区 / 详情 / 刷新确认弹窗）。
// 原则：equipment.js 只留纯逻辑；这里只读写 DOM，所有装备数据 / 公式 / 状态变更都经 this.game.equipmentSystem。
// 与 collectionPanel.js 同款：浏览器经典脚本挂在 window.EquipmentPanel，Node/vitest 走 module.exports。

class EquipmentPanel {
    constructor(game) {
        this.game = game;
    }

    /** 逻辑层（EquipmentSystem） */
    get es() {
        return this.game.equipmentSystem;
    }

    // 更新人物装备显示
    updateCharacterEquipmentDisplay() {
        if (!this.game.persistentState.player?.equipment) {
            return;
        }

        const equipment = this.game.persistentState.player.equipment;

        // 遍历所有装备槽位（从统一配置获取）
        for (const slot of this.es.getAllSlotTypes()) {
            const config = this.es.getSlotConfig(slot);
            const elementId = `character-${slot}`;
            const element = document.getElementById(elementId);
            const elementModal = document.getElementById(`${elementId}-modal`);
            const item = equipment[slot];

            // 更新主界面装备槽
            if (element) {
                this.updateSingleEquipmentSlot(element, item, slot, config.image);
            }
            // 更新弹框内装备槽
            if (elementModal) {
                this.updateSingleEquipmentSlot(elementModal, item, slot, config.image);
            }
        }
    }

    // 更新单个装备槽的通用方法
    updateSingleEquipmentSlot(element, item, slot, imageUrl) {
        if (item) {
            // 显示装备并设置图片：分境界变体图优先（getSlotImage 按 item.realm 派生），404 时回退传入的单图
            const url = this.es.getSlotImage(slot, item) || imageUrl || '';
            element.style.opacity = '1';
            element.style.display = ''; // 重置display，防止之前onerror导致的display:none
            element.src = url;
            element.onerror = url !== imageUrl
                ? function() { element.src = imageUrl || ''; element.onerror = function() { this.style.display = 'none'; }; }
                : function() { this.style.display = 'none'; };

            // 根据装备品质设置边框颜色
            const container = element.parentElement;
            if (container) {
                const rarity = item.rarityDisplayName || item.rarity;
                container.style.borderColor = this.es.getEquipmentColor(rarity, 'color');

                // 隐藏占位图标（图标是container的第二个子元素）
                const placeholderIcon = container.querySelector('i.fa');
                if (placeholderIcon) {
                    placeholderIcon.style.display = 'none';
                }

                // 境界角标（玩家：「怎么知道现在是什么阶段的装备」——槽位原来只有图标 + 名字）
                this.renderRealmBadge(container, item);
            }
        } else {
            // 隐藏装备
            element.style.opacity = '0';
            element.src = '';
            const container = element.parentElement;
            if (container) {
                container.style.borderColor = 'rgba(61, 43, 43, 0.15)';   // 空槽：墨色淡描边（Q 版纸底，与 .q-slot 默认一致）

                // 显示占位图标
                const placeholderIcon = container.querySelector('i.fa');
                if (placeholderIcon) {
                    placeholderIcon.style.display = '';
                }

                // 空槽：拿掉角标
                this.renderRealmBadge(container, null);
            }
        }
    }

    /**
     * 在容器右上角放 / 更新 / 移除境界角标（.q-realm-badge，样式在 index.html）。
     * 文案和 class 来自 equipmentSystem.getRealmBadge（纯函数），这里只管 DOM。
     * @param {HTMLElement} container
     * @param {Object|null} item  null / 非装备 → 移除
     */
    renderRealmBadge(container, item) {
        const badge = this.es.getRealmBadge(item);
        let el = container.querySelector(':scope > .q-realm-badge');
        if (!badge) {
            if (el) el.remove();
            return;
        }
        if (!el) {
            el = document.createElement('span');
            container.appendChild(el);
        }
        if (el.className !== badge.className) el.className = badge.className;
        if (el.textContent !== badge.short) el.textContent = badge.short;
        const title = badge.name;
        if (el.getAttribute('title') !== title) el.setAttribute('title', `境界：${title}`);
    }

    // 更新弹框内的装备槽显示
    updateCharacterEquipmentDisplayModal() {
        if (!this.game.persistentState.player?.equipment) {
            return;
        }

        const equipment = this.game.persistentState.player.equipment;

        // 从统一配置获取所有槽位
        for (const slot of this.es.getAllSlotTypes()) {
            const config = this.es.getSlotConfig(slot);
            const elementId = `character-${slot}-modal`;
            const element = document.getElementById(elementId);
            const item = equipment[slot];

            if (element) {
                this.updateSingleEquipmentSlot(element, item, slot, config.image);
            }
        }
    }

    // 更新精炼信息UI
    updateRefineInfo(selectedSlot = 'weapon') {
        const item = this.game.persistentState.player.equipment[selectedSlot];
        const refineInfo = document.getElementById('refine-info');

        // 如果主界面的精炼面板不存在，直接返回（新界面设计）
        if (!refineInfo) {
            return;
        }

        // 从统一配置获取装备图片：身上装备的境界变体优先，否则槽位单图
        const equipmentImage = (item && this.es.getSlotImage(selectedSlot, item))
            || this.es.getSlotConfig(selectedSlot).image;

        if (item) {
            // 精炼绑槽位（2026-12-23）：等级读槽位，装备不再携带 refineLevel
            const slotRefine = this.game.getRefineLevels()[selectedSlot] || 0;

            // 显示精炼信息
            refineInfo.classList.remove('hidden');

            // 更新装备图片
            const refineImage = document.getElementById('refine-equipment-image');
            const refineIcon = document.getElementById('refine-equipment-icon');
            if (refineImage && refineIcon) {
                const imgSrc = equipmentImage || '';
                if (imgSrc) {
                    refineImage.src = imgSrc;
                    refineImage.style.opacity = '1';
                    refineImage.style.display = 'block';
                    refineIcon.style.display = 'none';
                    refineImage.onerror = function() {
                        refineImage.style.opacity = '0';
                        refineIcon.style.display = 'block';
                    };
                }
            }

            // 更新装备名称
            const refineWeaponNameElement = document.getElementById('refine-weapon-name');
            if (refineWeaponNameElement) {
                refineWeaponNameElement.textContent = item.name;
                // 设置装备颜色
                const colorClass = this.es.getEquipmentColorClass(item);
                refineWeaponNameElement.className = `text-xs font-medium ${colorClass}`;
            }

            // 更新精炼等级
            const refineWeaponLevelElement = document.getElementById('refine-weapon-level');
            if (refineWeaponLevelElement) {
                refineWeaponLevelElement.textContent = `+${slotRefine}`;
            }

            // 计算下一级精炼所需材料（cap 按身上装备境界）
            const refineRequirementsElement = document.getElementById('refine-requirements');
            if (refineRequirementsElement) {
                const realm = Math.min(5, Math.max(0, Math.floor(Number(item.realm ?? (Number(item.level) - 1)) || 0)));
                const cap = Math.min(EquipmentSystem.REFINE_MAX_LEVEL, EquipmentSystem.REFINE_CAPS_BY_REALM[realm] || 20);
                if (slotRefine < cap) {
                    const cost = this.es.calculateRefineCost(slotRefine);
                    refineRequirementsElement.textContent =
                        `灵石:${cost.spiritStones} 玄铁:${cost.iron}`;
                } else {
                    refineRequirementsElement.textContent = `已达当前境界上限 +${cap}`;
                }
            }
        } else {
            // 没有装备时隐藏精炼信息
            if (refineInfo) {
                refineInfo.classList.add('hidden');
            }
        }
    }

    // 更新弹框内的精炼信息
    updateRefineInfoModal(selectedSlot = 'weapon') {
        const item = this.game.persistentState.player.equipment[selectedSlot];
        const refineInfoModal = document.getElementById('refine-info-modal');

        // 从统一配置获取装备图片：身上装备的境界变体优先，否则槽位单图
        const equipmentImage = (item && this.es.getSlotImage(selectedSlot, item))
            || this.es.getSlotConfig(selectedSlot).image;

        if (item) {
            // 精炼绑槽位（2026-12-23）：等级读槽位，装备不再携带 refineLevel
            const slotRefine = this.game.getRefineLevels()[selectedSlot] || 0;

            // 更新装备图片
            const refineImage = document.getElementById('refine-equipment-image-modal');
            const refineIcon = document.getElementById('refine-equipment-icon-modal');
            if (refineImage && refineIcon) {
                const imgSrc = equipmentImage || '';
                if (imgSrc) {
                    refineImage.src = imgSrc;
                    refineImage.style.opacity = '1';
                    refineImage.style.display = 'block';
                    refineIcon.style.display = 'none';
                    refineImage.onerror = function() {
                        refineImage.style.opacity = '0';
                        refineIcon.style.display = 'block';
                    };
                }
            }

            // 更新装备名称
            const refineWeaponNameModal = document.getElementById('refine-weapon-name-modal');
            if (refineWeaponNameModal) {
                refineWeaponNameModal.textContent = item.name;
                const colorClass = this.es.getEquipmentColorClass(item);
                refineWeaponNameModal.className = `text-sm font-medium ${colorClass}`;
            }

            // 更新精炼等级
            const refineWeaponLevelModal = document.getElementById('refine-weapon-level-modal');
            if (refineWeaponLevelModal) {
                refineWeaponLevelModal.textContent = `+${slotRefine}`;
            }

            // 计算下一级精炼所需材料（cap 按身上装备境界）
            const realmCap = Math.min(5, Math.max(0, Math.floor(Number(item.realm ?? (Number(item.level) - 1)) || 0)));
            const cap = Math.min(EquipmentSystem.REFINE_MAX_LEVEL, EquipmentSystem.REFINE_CAPS_BY_REALM[realmCap] || 20);
            const requirementsModal = document.getElementById('refine-requirements-modal');
            if (requirementsModal) {
                if (slotRefine < cap) {
                    const cost = this.es.calculateRefineCost(slotRefine);
                    requirementsModal.textContent = `灵石:${cost.spiritStones} 玄铁:${cost.iron}`;
                } else {
                    requirementsModal.textContent = `已达当前境界上限 +${cap}`;
                }
            }

            // 更新装备属性详情
            this.updateRefineEquipmentStats(item);
        } else {
            // 没有装备时重置
            const refineImage = document.getElementById('refine-equipment-image-modal');
            const refineIcon = document.getElementById('refine-equipment-icon-modal');
            if (refineImage) refineImage.style.opacity = '0';
            if (refineIcon) refineIcon.style.display = 'block';

            const refineWeaponNameModal = document.getElementById('refine-weapon-name-modal');
            if (refineWeaponNameModal) {
                refineWeaponNameModal.textContent = '无';
                refineWeaponNameModal.className = 'text-sm font-medium text-ink';
            }

            const refineWeaponLevelModal = document.getElementById('refine-weapon-level-modal');
            if (refineWeaponLevelModal) {
                refineWeaponLevelModal.textContent = '+0';
            }

            const requirementsModal = document.getElementById('refine-requirements-modal');
            if (requirementsModal) {
                requirementsModal.textContent = '请选择装备';
            }

            // 隐藏装备属性面板
            const statsPanel = document.getElementById('refine-equipment-stats-panel');
            if (statsPanel) {
                statsPanel.classList.add('hidden');
            }
        }

    }

    // 更新精炼面板中的装备属性显示（显示原属性和加成）
    updateRefineEquipmentStats(item) {
        const statsPanel = document.getElementById('refine-equipment-stats-panel');
        const statsContainer = document.getElementById('refine-equipment-stats');

        if (!statsPanel || !statsContainer || !item || !item.stats) {
            if (statsPanel) statsPanel.classList.add('hidden');
            return;
        }

        // 显示属性面板
        statsPanel.classList.remove('hidden');

        const ES = this.es.constructor;
        const statNames = ES.STAT_NAMES;

        // 格式化属性值：比率类带 %，critDamage / 整数属性是整数（critDamage 以前被 PERCENTAGE_STATS 判成百分比，20 → 「2000.0%」）
        const formatValue = ES.formatStatValue;

        // 生成属性HTML
        const statsHtml = [];

        // 按优先级排序
        const statOrder = ['attack', 'defense', 'hp', 'luck', 'speed', 'criticalRate', 'critDamage', 'dodgeRate', 'tenacity', 'accuracy', 'moveSpeed', 'energyRegen'];

        for (const stat of statOrder) {
            if (!item.stats[stat]) continue;

            // item.stats 存储的是基础属性（精炼不会修改它）；精炼绑槽位（2026-12-23）——等级读槽位
            const baseValue = item.stats[stat];
            const refineLevel = this.game.getRefineLevels()[item.slot || item.type] || 0;

            // 精炼加成走唯一公式入口（和进战斗的 calculateEquipmentEffects / 战力比较同一份）
            const bonusValue = ES.refineBonus(stat, baseValue, refineLevel);

            const statName = statNames[stat] || stat;
            const baseStr = formatValue(stat, baseValue);

            if (refineLevel > 0 && bonusValue > 0) {
                // 有精炼加成，显示基础+加成
                const bonusStr = formatValue(stat, bonusValue);
                statsHtml.push(`
                    <div class="flex justify-between items-center py-0.5">
                        <span class="text-light/70">${statName}</span>
                        <div class="flex items-center gap-1">
                            <span class="text-light/80">${baseStr}</span>
                            <span class="text-accent text-xs">+${bonusStr}</span>
                        </div>
                    </div>
                `);
            } else {
                // 无精炼加成，只显示基础值
                statsHtml.push(`
                    <div class="flex justify-between items-center py-0.5">
                        <span class="text-light/70">${statName}</span>
                        <span class="text-light/80">${baseStr}</span>
                    </div>
                `);
            }
        }

        statsContainer.innerHTML = statsHtml.join('');
    }

    // 更新装备详情面板
    updateEquipmentDetailPanel(slot, item, imageMap) {
        const detailPanel = document.getElementById('equipment-detail-panel');
        if (!detailPanel) return;

        if (item) {
            detailPanel.classList.remove('hidden');

            // 更新装备图片：装备的境界变体优先，404 回退传入的单图
            const detailImage = document.getElementById('detail-equipment-image');
            const detailIcon = document.getElementById('detail-equipment-icon');
            if (detailImage && detailIcon) {
                const fallback = imageMap[slot] || '';
                const imgSrc = this.es.getSlotImage(slot, item) || fallback;
                if (imgSrc) {
                    detailImage.src = imgSrc;
                    detailImage.style.opacity = '1';
                    detailImage.style.display = 'block';
                    detailIcon.style.display = 'none';
                    detailImage.onerror = imgSrc !== fallback
                        ? function() { detailImage.src = fallback; detailImage.onerror = function() { detailImage.style.opacity = '0'; detailIcon.style.display = 'block'; }; }
                        : function() { detailImage.style.opacity = '0'; detailIcon.style.display = 'block'; };
                }
            }

            // 更新装备名称
            const detailName = document.getElementById('detail-equipment-name');
            if (detailName) {
                detailName.textContent = item.name;
                const colorClass = this.es.getEquipmentColorClass(item);
                detailName.className = `text-sm font-bold ${colorClass}`;
            }

            // 更新等级和精炼
            const detailLevel = document.getElementById('detail-equipment-level');
            if (detailLevel) {
                detailLevel.textContent = this.es.getRealmName(item) || `Lv.${item.level}`;
            }

            const detailRefine = document.getElementById('detail-equipment-refine');
            if (detailRefine) {
                detailRefine.textContent = `+${this.game.getRefineLevels()[slot] || 0}`;
            }

            // 更新属性列表
            const detailStats = document.getElementById('detail-equipment-stats');
            if (detailStats && item.stats) {
                const statsHtml = this.es.getStatsDescription(item.stats).split(', ').map(stat =>
                    `<div class="flex items-center gap-1"><i class="fa fa-circle text-accent text-xs" style="font-size: 4px;"></i>${stat}</div>`
                ).join('');
                detailStats.innerHTML = statsHtml;
            }
        } else {
            detailPanel.classList.add('hidden');
        }
    }

    // 显示刷新确认模态框
    showRefreshConfirmModal(slot, oldStats, newStats, oldName, newName, cost) {
        // 移除已存在的模态框
        const existingModal = document.getElementById('refresh-confirm-modal');
        if (existingModal) {
            existingModal.remove();
        }

        // 生成属性对比HTML
        const comparisonHtml = this.generateStatsComparisonHtml(oldStats, newStats);

        const modalHtml = `
            <div id="refresh-confirm-modal" class="fixed inset-0 bg-ink/40 flex items-center justify-center z-50">
                <div class="bg-dark border border-glass rounded-xl p-6 max-w-lg w-full mx-4">
                    <h3 class="text-xl font-bold text-accent mb-2 text-center">装备属性刷新预览</h3>
                    <div class="text-center text-sm text-light/70 mb-3">${this.es.getSlotDisplayName(slot)} · ${oldName} → ${newName}</div>

                    <div class="bg-dark/50 rounded-lg p-4 mb-4">
                        <div class="text-xs text-light/60 mb-2 text-center">
                            消耗: <span class="text-light/80">${cost.herbs}</span> 灵草,
                            <span class="text-light/80">${cost.iron}</span> 玄铁,
                            <span class="text-light/80">${cost.spiritStones}</span> 灵石
                        </div>

                        <div class="border-t border-glass/30 pt-3 mt-2">
                            <div class="space-y-1">
                                ${comparisonHtml}
                            </div>
                        </div>
                    </div>

                    <div class="flex space-x-3">
                        <button id="cancel-refresh-btn" class="flex-1 bg-dark border border-glass rounded-lg px-4 py-2 text-light hover:bg-dark/80 transition-all flex items-center justify-center">
                            <i class="fa fa-times mr-2"></i> 取消
                        </button>
                        <button id="confirm-refresh-btn" class="flex-1 bg-success rounded-lg px-4 py-2 text-ink font-medium hover:bg-success/80 transition-all flex items-center justify-center">
                            <i class="fa fa-check mr-2"></i> 确认刷新
                        </button>
                    </div>
                </div>
            </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);

        // 绑定按钮事件
        document.getElementById('cancel-refresh-btn').addEventListener('click', () => {
            this.es.cancelRefreshStats();
        });

        document.getElementById('confirm-refresh-btn').addEventListener('click', () => {
            this.es.confirmRefreshStats();
        });
    }

    // 生成属性对比HTML（显示变化情况）
    generateStatsComparisonHtml(oldStats, newStats) {
        const ES = this.es.constructor;
        const statNames = ES.STAT_NAMES;

        // 格式化属性值（带正号）：比率类带 %，critDamage / 整数属性是整数
        const formatValue = (stat, value) => `+${ES.formatStatValue(stat, value)}`;

        // 获取所有涉及的属性
        const allStats = new Set([...Object.keys(oldStats), ...Object.keys(newStats)]);
        const lines = [];

        // 按优先级排序
        const statOrder = ['attack', 'defense', 'hp', 'luck', 'speed', 'criticalRate', 'critDamage', 'dodgeRate', 'tenacity', 'accuracy', 'moveSpeed', 'energyRegen'];
        const sortedStats = [...allStats].sort((a, b) => {
            return statOrder.indexOf(a) - statOrder.indexOf(b);
        });

        for (const stat of sortedStats) {
            if (!statNames[stat]) continue;

            const oldValue = oldStats[stat];
            const newValue = newStats[stat];
            const statName = statNames[stat];

            if (oldValue !== undefined && newValue !== undefined) {
                // 属性都存在，比较变化
                if (newValue > oldValue) {
                    // 变好了
                    lines.push(`
                        <div class="flex justify-between items-center py-1">
                            <span class="text-light/80">${statName}</span>
                            <div class="flex items-center space-x-2">
                                <span class="text-light/50 line-through">${formatValue(stat, oldValue)}</span>
                                <span class="text-success">→ ${formatValue(stat, newValue)} ↑</span>
                            </div>
                        </div>
                    `);
                } else if (newValue < oldValue) {
                    // 变差了
                    lines.push(`
                        <div class="flex justify-between items-center py-1">
                            <span class="text-light/80">${statName}</span>
                            <div class="flex items-center space-x-2">
                                <span class="text-light/50 line-through">${formatValue(stat, oldValue)}</span>
                                <span class="text-danger">→ ${formatValue(stat, newValue)} ↓</span>
                            </div>
                        </div>
                    `);
                } else {
                    // 没变化
                    lines.push(`
                        <div class="flex justify-between items-center py-1">
                            <span class="text-light/80">${statName}</span>
                            <span class="text-light/70">${formatValue(stat, newValue)}</span>
                        </div>
                    `);
                }
            } else if (oldValue === undefined && newValue !== undefined) {
                // 新增属性
                lines.push(`
                    <div class="flex justify-between items-center py-1">
                        <span class="text-light/80">${statName}</span>
                        <span class="text-accent">${formatValue(stat, newValue)} +新增</span>
                    </div>
                `);
            } else if (oldValue !== undefined && newValue === undefined) {
                // 删除属性
                lines.push(`
                    <div class="flex justify-between items-center py-1">
                        <span class="text-light/50">${statName}</span>
                        <span class="text-light/40 line-through">${formatValue(stat, oldValue)} -移除</span>
                    </div>
                `);
            }
        }

        return lines.join('');
    }

    // 生成属性列表HTML（保留用于其他地方）
    generateStatsListHtml(stats, colorClass) {
        const ES = this.es.constructor;
        const statNames = ES.STAT_NAMES;

        const lines = [];
        for (const stat in stats) {
            if (statNames[stat]) {
                const value = stats[stat];
                let valueStr;
                if (ES.PERCENTAGE_STATS.includes(stat)) {
                    valueStr = `+${(value * 100).toFixed(1)}%`;
                } else {
                    valueStr = `+${value}`;
                }
                lines.push(`<div class="${colorClass}">${statNames[stat]}: ${valueStr}</div>`);
            }
        }

        return lines.join('');
    }

    // 关闭刷新确认模态框
    closeRefreshConfirmModal() {
        const modal = document.getElementById('refresh-confirm-modal');
        if (modal) {
            modal.remove();
        }
    }
}

// 导出 - 支持浏览器和Node环境
if (typeof module !== 'undefined' && module.exports) {
    module.exports = EquipmentPanel;
} else if (typeof window !== 'undefined') {
    window.EquipmentPanel = EquipmentPanel;
}
