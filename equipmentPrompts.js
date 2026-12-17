// 装备替换 / 潜力装备确认弹窗（equipmentPrompts.js）
// 从 game.js::showEquipReplacePrompt / showEquipUpgradePrompt 抽出（L3 Q 版重排 ⑪）。
// 两个弹窗 ~90% 重复：共用 _open() 拼壳，只差标题 / 图标 / 提示语 / 确认按钮文案。
// 壳走 .q-card-pop + .q-inset 对比卡 + .q-btn(-gold)；JS 只写内容和 data-*，不拼样式字符串。
(function () {
    class EquipmentPrompts {
        constructor(game) {
            this.game = game;
        }

        /** 新装备总战力更高（或空槽）→ 替换确认 */
        openReplace(newItem, currentItem) {
            const hasCurrent = !!currentItem;
            this._open({
                newItem,
                currentItem,
                icon: 'fa-exchange-alt',
                title: hasCurrent ? '获得更好的装备' : '获得装备',
                slotName: this.game.equipmentSystem.getSlotDisplayName(newItem.type),
                noteIcon: 'fa-check-circle',
                noteClass: 'q-msg-ok',
                note: hasCurrent ? '新装备战力更高，推荐替换' : '装备后可立即提升战力',
                confirmText: hasCurrent ? '替换装备' : '装备',
                confirmLog: hasCurrent
                    ? (n, c) => `${n.name} 替换了 ${c.name}！`
                    : (n) => `${n.name} 已装备！`,
                // 新装备此时不在背包里（掉落 / 购买直接交给本弹窗），确认时无需从背包移除
                removeFromInventory: false
            });
        }

        /** 总战力不如当前、但基础战力更高 → 潜力装备确认 */
        openUpgrade(newItem, currentItem) {
            this._open({
                newItem,
                currentItem,
                icon: 'fa-arrow-up',
                title: '发现潜力更高的装备',
                slotName: this.game.equipmentSystem.getSlotDisplayName(newItem.type),
                noteIcon: 'fa-info-circle',
                noteClass: 'q-msg-warn',
                note: '新装备基础属性更好，精炼后可超越当前装备',
                confirmText: '替换装备',
                confirmLog: (n, c) => `${n.name} 替换了 ${c.name}！`,
                // 潜力装备可能已在背包里（防御性移除；不在则跳过）
                removeFromInventory: true
            });
        }

        /** 对比卡：标签 + 装备名（品质色来自 equipmentSystem）+ 精炼 + 属性 + 战力 */
        _card(label, labelClass, item, colorClass, statsDesc, power) {
            if (!item) {
                return `<div class="q-inset rounded-2xl p-3">
                    <span class="q-tag ${labelClass}">${label}</span>
                    <div class="text-sm text-ink-soft font-bold mt-2">无装备</div>
                </div>`;
            }
            const name = String(item.name ?? '').replace(/</g, '&lt;');
            const safeStats = String(statsDesc).replace(/</g, '&lt;');
            return `<div class="q-inset rounded-2xl p-3">
                <span class="q-tag ${labelClass}">${label}</span>
                <div class="text-sm ${colorClass} font-bold mt-2">${name}</div>
                <div class="text-xs text-ink-soft mt-1">精炼: +${item.refineLevel || 0}</div>
                <div class="text-xs text-ink-soft">${safeStats}</div>
                <div class="text-xs text-gold-ink mt-1"><i class="fa fa-bolt mr-1"></i>战力: ${power}</div>
            </div>`;
        }

        _open(cfg) {
            const g = this.game;
            const { newItem, currentItem } = cfg;
            const es = g.equipmentSystem;
            const newPower = g.calculateEquipmentCombatPower(newItem);
            const curPower = currentItem ? g.calculateEquipmentCombatPower(currentItem) : 0;
            const newColor = es.getEquipmentColorClass(newItem);
            const curColor = currentItem ? es.getEquipmentColorClass(currentItem) : '';

            const overlay = document.createElement('div');
            overlay.className = 'fixed inset-0 bg-ink/40 flex items-center justify-center z-[200]';
            overlay.dataset.prompt = 'equip';
            overlay.innerHTML = `
            <div class="q-card q-card-pop bg-paper rounded-2xl w-11/12 max-w-sm border-2 border-ink/80 shadow-[0_8px_0_0_#3D2B2B] overflow-hidden">
                <div class="px-5 py-3.5 border-b-2 border-ink/10">
                    <h3 class="text-base font-bold text-gold-ink text-center flex items-center justify-center gap-2">
                        <i class="fa ${cfg.icon} text-gold"></i>${cfg.title}
                    </h3>
                </div>
                <div class="p-5">
                    <div class="grid grid-cols-2 gap-3 mb-4">
                        ${this._card('当前装备', 'q-tag-ink', currentItem, curColor, currentItem ? es.getStatsDescription(currentItem.stats) : '', curPower)}
                        ${this._card('新装备', 'q-tag-green', newItem, newColor, es.getStatsDescription(newItem.stats), newPower)}
                    </div>
                    <p class="text-xs ${cfg.noteClass} text-center mb-4">
                        <i class="fa ${cfg.noteIcon} mr-1"></i>${cfg.note}
                    </p>
                    <div class="flex gap-3">
                        <button data-action="cancel" class="q-btn flex-1">放入背包</button>
                        <button data-action="confirm" class="q-btn q-btn-gold flex-1">${cfg.confirmText}</button>
                    </div>
                </div>
            </div>`;

            document.body.appendChild(overlay);

            const close = () => overlay.remove();
            const cancel = () => {
                g.persistentState.player.inventory.push(newItem);
                g.addBattleLog(`${newItem.name} 已放入背包`);
                g.updateUI();
                close();
            };
            const confirm = () => {
                if (currentItem) g.persistentState.player.inventory.push(currentItem);
                g.persistentState.player.equipment[newItem.type] = null;
                if (cfg.removeFromInventory) {
                    const idx = g.persistentState.player.inventory.indexOf(newItem);
                    if (idx > -1) g.persistentState.player.inventory.splice(idx, 1);
                }
                g.equipItem(newItem);
                g.addBattleLog(cfg.confirmLog(newItem, currentItem));
                g.updateUI();
                close();
            };
            // 事件委托（data-action）；点遮罩 = 放入背包（和其它弹窗「遮罩 = 取消」一致）
            overlay.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-action]');
                if (btn) { btn.dataset.action === 'confirm' ? confirm() : cancel(); return; }
                if (e.target === overlay) cancel();
            });
        }
    }

    // UMD：浏览器挂 window，单测 / Node 走 module.exports（和 UIManager / collectionPanel 同款）
    if (typeof module !== 'undefined' && module.exports) module.exports = EquipmentPrompts;
    if (typeof window !== 'undefined') window.EquipmentPrompts = EquipmentPrompts;
})();
