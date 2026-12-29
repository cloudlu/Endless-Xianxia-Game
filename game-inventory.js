// game-inventory.js — 合成与背包域（自 game.js class 拆出；行为零变化）
//
// 分工：合成系统 + 背包/装备对比/商店购买/药水 buff/任务 tab（2026-12-29 TODO L116）
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined') return;
    const P = EndlessCultivationGame.prototype;

    P.showCraftMenu = function () {
        // 直接打开背包，因为合成功能已经整合到背包中
        this.showInventory();
    }
    
    // 初始化合成界面
    P.initCraftInterface = function () {
        // 清空所有槽位（外观走 CSS .q-craft-slot，这里只写内容）
        const slots = document.querySelectorAll('[craft-data-slot]');
        slots.forEach(slot => {
            slot.innerHTML = '<div class="text-xs text-ink-soft text-center">拖放装备</div>';
            slot.dataset.itemId = '';
        });

        // 清空结果槽位
        const resultSlot = document.getElementById('craft-result-slot');
        resultSlot.innerHTML = '<div class="text-xs text-ink-soft text-center">合成结果</div>';

        // 重置成功率
        document.getElementById('craft-success-rate').textContent = '0%';

        // 更新合成石数量显示
        this.updateFusionStoneCount();

        // 重置合成石复选框
        const useFusionStoneCheckbox = document.getElementById('use-fusion-stone');
        if (useFusionStoneCheckbox) {
            useFusionStoneCheckbox.checked = false;
            // 绑定复选框变化事件
            useFusionStoneCheckbox.onchange = () => {
                this.updateCraftSuccessRate();
            };
        }

        // 禁用合成按钮
        const confirmCraftBtn = document.getElementById('confirm-craft');
        if (confirmCraftBtn) {
            confirmCraftBtn.disabled = true;
            confirmCraftBtn.classList.add('opacity-50', 'cursor-not-allowed');
        }

        // 绑定拖放事件
        this.bindDragAndDrop();
    }

    // 更新合成石数量显示
    P.updateFusionStoneCount = function () {
        const fusionStoneCount = this.persistentState.player.consumables?.fusion_stone || 0;
        const countElement = document.getElementById('fusion-stone-count');
        if (countElement) {
            countElement.textContent = `拥有: ${fusionStoneCount}`;
        }
    }
    
    // 绑定拖放事件
    P.bindDragAndDrop = function () {
        const inventoryItems = document.querySelectorAll('#inventory-equipment > div, #inventory-consumables > div');
        const craftSlots = document.querySelectorAll('[craft-data-slot]');
        
        // 为背包物品添加拖拽事件
        inventoryItems.forEach(itemElement => {
            itemElement.draggable = true;
            itemElement.addEventListener('dragstart', (e) => {
                const index = itemElement.dataset.index;
                e.dataTransfer.setData('text/plain', index);
            });
        });
        
        // 为合成槽位添加拖放事件（拖入高亮走 .q-craft-slot.drag-over）
        craftSlots.forEach(slot => {
            slot.addEventListener('dragover', (e) => {
                e.preventDefault();
                slot.classList.add('drag-over');
            });
            
            slot.addEventListener('dragleave', () => {
                slot.classList.remove('drag-over');
            });
            
            slot.addEventListener('drop', (e) => {
                e.preventDefault();
                slot.classList.remove('drag-over');
                const index = e.dataTransfer.getData('text/plain');
                this.dropItemToCraftSlot(index, slot);
            });
        });
    }
    
    // 处理物品拖放到合成槽位
    P.dropItemToCraftSlot = function (index, slot) {
        const inventory = this.persistentState.player.inventory;
        const item = inventory[index];
        
        // 检查是否是装备
        if (!(this.equipmentSystem.isEquipmentType(item.type) || item.type === 'equipment' || item.equipmentType)) {
            this.addBattleLog('只能合成装备！');
            return;
        }
        
        // 显示装备信息（外观走 CSS .q-craft-item；品质色只给名字）
        const itemType = item.equipmentType || item.type;
        const rarityColor = this.equipmentSystem.getRarityColor(item.rarity || 'white');

        slot.innerHTML = `
            <div class="q-craft-item">
                <i class="fa ${this.equipmentSystem.getEquipmentIcon(itemType)} q-craft-icon"></i>
                <div class="q-craft-name ${rarityColor}">${item.name}</div>
            </div>
        `;
        
        slot.dataset.itemId = index;
        
        // 更新成功率
        this.updateCraftSuccessRate();
    }
    
    // 获取装备图标


    // 更新合成成功率（DOM 层只收集槽位物品 / 渲染文案；校验与成功率在 EquipmentSystem.previewCraft）
    P.updateCraftSuccessRate = function () {
        const slots = document.querySelectorAll('[craft-data-slot]');
        const items = [];
        const confirmCraftBtn = document.getElementById('confirm-craft');
        const rateElement = document.getElementById('craft-success-rate');

        slots.forEach(slot => {
            const itemId = slot.dataset.itemId;
            if (itemId) {
                const item = this.persistentState.player.inventory[itemId];
                if (item) items.push(item);
            }
        });

        const useFusionStoneCheckbox = document.getElementById('use-fusion-stone');
        const info = this.equipmentSystem.previewCraft(items, {
            useFusionStone: !!(useFusionStoneCheckbox && useFusionStoneCheckbox.checked)
        });

        if (!info.ok) {
            if (info.reason === 'need_three') {
                rateElement.textContent = '需要3件装备';
                rateElement.title = '';
            } else if (info.reason === 'rainbow') {
                rateElement.textContent = '无法继续合成';
                rateElement.title = info.message;
            } else {
                rateElement.textContent = '条件不满足';
                rateElement.title = info.title || '';
            }
            // 禁用合成按钮
            if (confirmCraftBtn) {
                confirmCraftBtn.disabled = true;
                confirmCraftBtn.classList.add('opacity-50', 'cursor-not-allowed');
            }
            return info;
        }

        rateElement.textContent = info.bonusRate > 0 ? `${info.rate}% (+${info.bonusRate}%)` : `${info.baseRate}%`;
        rateElement.title = info.bonusRate > 0 ? `基础${info.baseRate}% + 合成石${info.bonusRate}%` : '';
        // 启用合成按钮
        if (confirmCraftBtn) {
            confirmCraftBtn.disabled = false;
            confirmCraftBtn.classList.remove('opacity-50', 'cursor-not-allowed');
        }
        return info;
    }
    
    // 执行合成（DOM 层只收集槽位物品 / 播放音效和结果动画；合成逻辑在 EquipmentSystem.craft）
    P.performCraft = function (skipInventoryUpdate = false) {
        const slots = document.querySelectorAll('[craft-data-slot]');
        const items = [];

        slots.forEach(slot => {
            const itemId = slot.dataset.itemId;
            if (itemId) {
                const item = this.persistentState.player.inventory[itemId];
                if (item) items.push(item);
            }
        });

        const useFusionStoneCheckbox = document.getElementById('use-fusion-stone');
        const useFusionStone = !!(useFusionStoneCheckbox && useFusionStoneCheckbox.checked);
        const outcome = this.equipmentSystem.craft(items, { useFusionStone });

        if (!outcome.ok) {
            const msg = outcome.reason === 'mismatch' ? `合成失败！${outcome.message}` : outcome.message;
            this.addBattleLog(msg);
            return outcome;
        }

        if (outcome.usedFusionStone) {
            this.addBattleLog('使用了合成石，成功率+20%！');
        }

        const { success, equipment: newEquipment } = outcome.result;
        const resultSlot = document.getElementById('craft-result-slot');

        if (success) {
            this.addBattleLog(`合成成功！获得了${newEquipment.rarityDisplayName} ${newEquipment.name}！`);

            // 播放合成成功声音
            const successSound = document.getElementById('craft-success-sound');
            if (successSound) {
                successSound.currentTime = 0;
                successSound.play();
                // 2秒后停止播放
                setTimeout(() => {
                    successSound.pause();
                    successSound.currentTime = 0;
                }, 2000);
            }

            // 显示合成成功动画，使用装备品质对应的颜色
            const newEquipmentColorClass = this.equipmentSystem.getEquipmentColorClass(newEquipment);
            resultSlot.innerHTML = `
                <div class="q-craft-item">
                    <i class="fa ${this.equipmentSystem.getEquipmentIcon(newEquipment.type)} q-craft-icon"></i>
                    <div class="q-craft-name ${newEquipmentColorClass}">${newEquipment.name}</div>
                </div>
            `;
        } else {
            this.addBattleLog(`合成失败！获得了${newEquipment.rarityDisplayName} ${newEquipment.name}！`);

            // 播放合成失败声音
            const failSound = document.getElementById('craft-fail-sound');
            if (failSound) {
                failSound.currentTime = 0;
                failSound.play();
                // 2秒后停止播放
                setTimeout(() => {
                    failSound.pause();
                    failSound.currentTime = 0;
                }, 2000);
            }

            // 显示合成失败动画，使用装备品质对应的颜色
            const failedEquipmentColorClass = this.equipmentSystem.getEquipmentColorClass(newEquipment);
            resultSlot.innerHTML = `
                <div class="q-craft-item q-craft-fail">
                    <i class="fa ${this.equipmentSystem.getEquipmentIcon(newEquipment.type)} q-craft-icon"></i>
                    <div class="q-craft-name ${failedEquipmentColorClass}">${newEquipment.name}</div>
                </div>
            `;
        }
        
        // 更新UI
        this.updateUI();
        
        // 3秒后重新显示背包，更新物品（如果不是一键合成模式）
        if (!skipInventoryUpdate) {
            setTimeout(() => {
                this.showInventory();
            }, 3000);
        }
        return outcome;
    }
    
    // 获取下一个品质（品质顺序 / craftNext 在 EquipmentSystem）
    P.getNextRarity = function (rarity) {
        return this.equipmentSystem.getNextRarity(rarity);
    }

    // 获取可用于合成的3件装备（公共方法）
    P.getCraftableEquipmentIndices = function (inventory) {
        // 按类型、等级、品质分组装备，排除正在穿戴的装备
        const equipmentGroups = {};
        inventory.forEach((item, index) => {
            // 检查装备是否正在穿戴
            const isEquipped = this.equipmentSystem.isEquipmentEquipped(item);
            if (isEquipped) {
                return; // 跳过正在穿戴的装备
            }

            if (this.equipmentSystem.isEquipmentType(item.type) || item.type === 'equipment' || item.equipmentType) {
                const type = item.equipmentType || item.type;
                const level = item.level || 1;
                const rarity = item.rarity || 'white';

                // ✅ 跳过彩色装备（已经是最高品质，无法继续升级）
                if (rarity === 'rainbow') {
                    return;
                }

                const key = `${type}_${level}_${rarity}`;

                if (!equipmentGroups[key]) {
                    equipmentGroups[key] = [];
                }
                equipmentGroups[key].push(index);
            }
        });

        // 找到有3个或以上相同类型、等级、品质装备的组
        for (const key in equipmentGroups) {
            if (equipmentGroups[key].length >= 3) {
                return equipmentGroups[key].slice(0, 3);
            }
        }

        return null;
    }

    // 一键添加装备到合成槽
    P.autoAddToCraftSlots = function () {
        const inventory = this.persistentState.player.inventory;
        const craftSlots = document.querySelectorAll('[craft-data-slot]');

        // 清空现有槽位
        craftSlots.forEach(slot => {
            slot.innerHTML = '<div class="text-xs text-light/60">拖放装备</div>';
        });

        // 使用公共方法获取符合条件的3件装备
        const selectedIndices = this.getCraftableEquipmentIndices(inventory);

        if (!selectedIndices) {
            this.addBattleLog('没有找到符合条件的3件装备（相同类型、等级、品质且未穿戴，彩色装备除外）！');
            return;
        }

        // 添加到槽位
        for (let i = 0; i < selectedIndices.length; i++) {
            const index = selectedIndices[i];
            const slot = craftSlots[i];
            const item = inventory[index];
            const itemType = item.equipmentType || item.type;
            const rarityColor = this.equipmentSystem.getRarityColor(item.rarity || 'white');

            if (slot) {
                slot.innerHTML = `
                    <div class="text-xs ${rarityColor} text-center">
                        <i class="fa ${this.equipmentSystem.getEquipmentIcon(itemType)}"></i><br>
                        ${item.name}
                    </div>
                `;
                slot.dataset.itemId = index;
            }
        }

        // 更新成功率
        this.updateCraftSuccessRate();

        this.addBattleLog(`已添加3件装备到合成槽！`);
    }


    // 一键合成相关变量
    P.isAutoCrafting = false;
    P.autoCraftInterval = null;
    
    // 一键合成功能
    P.autoCraft = async function () {
        // 检查是否已经在进行一键合成
        if (this.isAutoCrafting) {
            return;
        }
        
        this.isAutoCrafting = true;
        let craftedCount = 0;
        
        // 添加停止按钮
        const autoCraftBtn = document.getElementById('auto-craft');
        if (autoCraftBtn) {
            autoCraftBtn.innerHTML = '<i class="fa fa-stop"></i> 停止合成';
            autoCraftBtn.onclick = () => this.stopAutoCraft();
        }
        
        try {
            // 循环合成，直到没有可合成的装备为止
            while (this.isAutoCrafting) {
                const craftSlots = document.querySelectorAll('[craft-data-slot]');
                const currentInventory = this.persistentState.player.inventory || [];

                // 清空所有合成槽位
                craftSlots.forEach(slot => {
                    slot.innerHTML = '<div class="text-xs text-light/60">拖放装备</div>';
                    slot.dataset.itemId = '';
                });

                // 使用公共方法获取符合条件的3件装备
                const indices = this.getCraftableEquipmentIndices(currentInventory);

                if (!indices) {
                    break; // 没有可合成的装备
                }

                // 动态显示装备放入圆圈（每个间隔200ms）
                for (let i = 0; i < indices.length; i++) {
                    if (!this.isAutoCrafting) break;

                    const index = indices[i];
                    const slot = craftSlots[i];
                    const item = currentInventory[index];
                    const itemType = item.equipmentType || item.type;
                    const rarityColor = this.equipmentSystem.getRarityColor(item.rarity || 'white');

                    // 确保槽位存在
                    if (slot) {
                        slot.innerHTML = `
                            <div class="text-xs ${rarityColor} text-center">
                                <i class="fa ${this.equipmentSystem.getEquipmentIcon(itemType)}"></i><br>
                                ${item.name}
                            </div>
                        `;
                        slot.dataset.itemId = index;
                    }

                    // 等待200ms
                    await new Promise(resolve => setTimeout(resolve, 200));
                }

                if (!this.isAutoCrafting) break;

                // 更新成功率
                this.updateCraftSuccessRate();

                // 等待500ms
                await new Promise(resolve => setTimeout(resolve, 500));

                if (!this.isAutoCrafting) break;

                // 执行合成，跳过背包更新
                this.performCraft(true);
                craftedCount++;

                // 等待2秒后进行下一次合成，给用户足够时间看到合成结果
                await new Promise(resolve => setTimeout(resolve, 2000));
            }
            
            if (craftedCount > 0) {
                this.addBattleLog(`一键合成完成！共合成了${craftedCount}次装备。（彩色装备已跳过）`);
            } else {
                this.addBattleLog('没有足够的装备进行合成！（彩色装备无法合成）');
            }
        } finally {
            // 恢复一键合成按钮
            if (autoCraftBtn) {
                autoCraftBtn.innerHTML = '<i class="fa fa-magic"></i> 一键合成';
                autoCraftBtn.onclick = () => this.autoCraft();
            }
            this.isAutoCrafting = false;
            
            // 一键合成完成后更新背包显示
            setTimeout(() => {
                this.showInventory();
            }, 1000);
        }
    }
    
    // 停止一键合成
    P.stopAutoCraft = function () {
        this.isAutoCrafting = false;
        const autoCraftBtn = document.getElementById('auto-craft');
        if (autoCraftBtn) {
            autoCraftBtn.innerHTML = '<i class="fa fa-magic"></i> 一键合成';
            autoCraftBtn.onclick = () => this.autoCraft();
        }
        this.addBattleLog('一键合成已停止！');
    }
    
    // 检查装备是否正在穿戴

    // 检查可合成的装备
    P.checkCraftableEquipment = function () {
        const inventory = this.persistentState.player.inventory || [];
        const equipmentByTypeLevelRarity = {};
        
        // 按类型、等级和品质分组装备
        inventory.forEach(item => {
            // 检查是否是装备类型
            if (this.equipmentSystem.isEquipmentType(item.type) || item.type === 'equipment' || item.equipmentType) {
                const equipmentType = item.equipmentType || item.type;
                const level = item.level || 1;
                const rarity = item.rarity || 'white';
                const key = `${equipmentType}_${level}_${rarity}`;
                
                if (!equipmentByTypeLevelRarity[key]) {
                    equipmentByTypeLevelRarity[key] = {
                        type: equipmentType,
                        level: level,
                        rarity: rarity,
                        items: [],
                        typeName: this.getEquipmentTypeName(equipmentType)
                    };
                }
                
                equipmentByTypeLevelRarity[key].items.push(item);
            }
        });
        
        // 筛选出有至少3个同类型、同等级、同品质装备的组合
        return Object.values(equipmentByTypeLevelRarity).filter(craftable => {
            return craftable.items.length >= 3;
        });
    }
    
    // 获取装备类型的中文名称
    P.getEquipmentTypeName = function (type) {
        return this.metadata.equipmentSlotConfig?.[type]?.name || type;
    }
    
    // 获取品质的中文名称
    P.getRarityDisplayName = function (rarity) {
        // E8：中文名统一读 metadata.equipmentRarities[].displayName（唯一来源；不再手抄 rarityNames）
        const table = this.metadata?.equipmentRarities;
        const info = Array.isArray(table) ? table.find(r => r && r.name === rarity) : null;
        return (info && info.displayName) || '';
    }
    
    // 自动合成装备
    
    
    // 登出
    P.logout = async function () {
        try {
            // 保存当前用户的游戏状态到服务器
            if (this._user.loggedIn) {
                // token 已过期/无效时 saveGameState 内部会再次调用 logout()，用守卫避免递归
                this._loggingOut = true;
                try {
                    await this.saveGameState();
                } finally {
                    this._loggingOut = false;
                }
            }
            
            // 调用服务器端登出API
            const token = localStorage.getItem('cultivationToken');
            if (token) {
                await fetch('/api/logout', {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`
                    }
                });
            }
            
            // 清除localStorage中的token和用户信息
            localStorage.removeItem('cultivationToken');
            localStorage.removeItem('cultivationUser');

            // 立即重定向到登录页面，添加logout参数以触发强制清除
            // 使用 replace 方法避免浏览器历史记录问题
            setTimeout(() => {
                // 清除跳转计数
                sessionStorage.removeItem('redirectCount');
                // 使用 replace 方法确保不会回到已登录状态，并添加logout参数
                window.location.replace('login.html?logout=true');
            }, 100);
        } catch (error) {
            console.error('登出错误:', error);
            // 即使出错，也要清除本地存储并重定向到登录页面
            localStorage.removeItem('cultivationToken');
            localStorage.removeItem('cultivationUser');
            sessionStorage.removeItem('redirectCount');
            window.location.replace('login.html?logout=true');
        }
    }
    
    // 注销用户：已提供密码时直接提交服务端校验；不带参数走旧版密码输入框（#delete-account-btn）
    P.deleteAccount = async function (password) {
        if (typeof password === 'string') {
            return this._submitDeleteAccount(password);
        }
        try {
            const self = this; // 保存this引用

            // 创建密码输入模态框
            const modalHtml = `
                <div id="password-modal" class="fixed inset-0 bg-ink/40 flex items-center justify-center z-50">
                    <div class="bg-dark border border-glass rounded-xl p-6 max-w-md w-full">
                        <h3 class="text-xl font-bold text-accent mb-4">确认注销账号</h3>
                        <p class="text-light mb-4">请输入密码以确认注销账号：</p>
                        <div class="mb-4">
                            <input type="password" id="delete-password" class="w-full bg-dark/50 border border-glass rounded-lg px-4 py-2 text-light focus:outline-none">
                        </div>
                        <div class="flex space-x-3">
                            <button id="cancel-delete" class="flex-1 bg-dark border border-glass rounded-lg px-4 py-2 text-light hover:bg-dark/80 flex items-center justify-center">
                                <i class="fa fa-times mr-2"></i>取消
                            </button>
                            <button id="confirm-delete" class="flex-1 bg-danger rounded-lg px-4 py-2 text-white hover:bg-danger/80 flex items-center justify-center">
                                <i class="fa fa-trash mr-2"></i>确认注销
                            </button>
                        </div>
                    </div>
                </div>
            `;

            // 添加模态框到页面
            document.body.insertAdjacentHTML('beforeend', modalHtml);

            // 获取模态框元素
            const modal = document.getElementById('password-modal');
            const passwordInput = document.getElementById('delete-password');
            const cancelBtn = document.getElementById('cancel-delete');
            const confirmBtn = document.getElementById('confirm-delete');

            // 聚焦密码输入框
            passwordInput.focus();

            // 回车键确认
            passwordInput.addEventListener('keypress', function(e) {
                if (e.key === 'Enter') {
                    confirmBtn.click();
                }
            });

            // 取消按钮点击事件
            cancelBtn.addEventListener('click', function() {
                modal.remove();
            });

            // 确认按钮点击事件
            confirmBtn.addEventListener('click', async function() {
                const password = passwordInput.value;

                if (!password) {
                    self.showAlertModal('提示', '请输入密码', 'warning');
                    return;
                }

                modal.remove();
                await self._submitDeleteAccount(password);
            });
        } catch (error) {
            console.error('注销用户失败:', error);
            this.addBattleLog('注销用户失败，请稍后再试');
        }
    }

    /**
     * 提交注销请求（密码只由服务端 /api/delete-account 用 bcrypt 校验）。
     * @returns {Promise<boolean>} 是否注销成功
     */
    P._submitDeleteAccount = async function (password) {
        try {
            const token = localStorage.getItem('cultivationToken');
            const response = await fetch('/api/delete-account', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ password })
            });
            let result = {};
            try { result = await response.json(); } catch { /* 非 JSON 响应 */ }

            if (response.ok && result.success) {
                this.addBattleLog('账号注销成功！');
                // 清除本地存储的token和用户信息
                localStorage.removeItem('cultivationToken');
                localStorage.removeItem('cultivationUser');
                sessionStorage.removeItem('redirectCount'); // 清除跳转计数
                // 重定向到登录页面
                setTimeout(() => {
                    window.location.href = 'login.html?logout=true';
                }, 2000);
                return true;
            }

            const reason = result.error === 'Invalid password' ? '密码错误' : (result.error || '请稍后再试');
            this.showAlertModal('注销失败', reason, 'warning');
            this.addBattleLog(`注销失败：${reason}`);
            return false;
        } catch (error) {
            console.error('注销用户失败:', error);
            this.showAlertModal('注销失败', '网络异常，请稍后再试', 'warning');
            this.addBattleLog('注销用户失败，请稍后再试');
            return false;
        }
    }

    // 计算装备效果

    
    // 显示装备菜单 / 卸下菜单：2026-12-21 删除。唯一入口是 #equip-item-btn / #unequip-item-btn（game.js 绑定），
    // 但这两个 id 在 index.html 里从未存在 → 两个方法零可达。穿脱走 backpack 右键「装备」/ 人物面板槽位双击，
    // 统一入口见 EquipmentSystem.equip / unequip（TODO E4）
    // 装备物品（薄转发 → EquipmentSystem.equip，唯一状态变更入口；保留方法名给现有调用方 / 测试）
    P.equipItem = function (item) {
        // 兼容旧事件契约（UIManager / 测试监听 equipment:equip）
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('equipment:equip', {
                item,
                replacedItem: this.persistentState.player.equipment[item.type] || null,
                slot: item.type,
                timestamp: Date.now()
            });
        }
        return this.equipmentSystem.equip(item);
    }
    
    // 卸下物品（薄转发 → EquipmentSystem.unequip；保留方法名给现有调用方）
    P.unequipItem = function (slot) {
        return this.equipmentSystem.unequip(slot).ok;
    }
    
    // 比较装备好坏
    P.compareEquipment = function (newItem, currentItem) {
        if (!currentItem) {
            // 当前没有装备，新装备更好
            return true;
        }
        
        // 计算装备评分
        const calculateScore = (item) => {
            let score = 0;
            if (item.stats) {
                // 权重设置
                const weights = {
                    attack: 2,     // 攻击权重最高
                    defense: 1.5,  // 防御次之
                    hp: 0.5,       // 生命值次之
                    luck: 1        // 幸运值
                };
                
                for (const stat in item.stats) {
                    if (weights[stat]) {
                        score += item.stats[stat] * weights[stat];
                    }
                }
            }
            // 考虑装备品质加成
            if (item.rarityMultiplier) {
                score *= item.rarityMultiplier;
            }
            return score;
        };
        
        const newScore = calculateScore(newItem);
        const currentScore = calculateScore(currentItem);
        
        return newScore > currentScore;
    }
    
    // 检查并自动穿戴更好的装备
    P.checkAndEquipBetterGear = function (item) {
        const currentItem = this.persistentState.player.equipment[item.type];

        // 没有当前装备，直接穿上（equip 默认 fromInventory=true，会自己从背包移除）
        if (!currentItem) {
            this.equipItem(item);
            return true;
        }

        // 比较总战力（含精炼——精炼绑槽位，同槽位候选装备精炼等级相同，比较自动退化为纯基础战力比）
        const newItemPower = this.calculateEquipmentCombatPower(item);
        const currentItemPower = this.calculateEquipmentCombatPower(currentItem);

        if (newItemPower > currentItemPower) {
            this.equipItem(item);
            return true;
        }

        // 总战力打平但基础更高 → 提示潜力装备
        const newItemBase = this.calculateEquipmentCombatPower(item, { ignoreRefine: true });
        const currentItemBase = this.calculateEquipmentCombatPower(currentItem, { ignoreRefine: true });

        if (newItemBase > currentItemBase) {
            this.showEquipUpgradePrompt(item, currentItem);
            return true; // 不放入背包，等用户确认
        }

        return false;
    }

    /**
     * 检查并提示用户是否装备更好的装备（非战斗场景使用）
     * @param {Object} item - 新装备
     * @returns {boolean} - true表示处理完成（装备或显示提示），false表示应放入背包
     */
    P.checkAndEquipBetterGearWithPrompt = function (item) {
        const currentItem = this.persistentState.player.equipment[item.type];

        // ✅ 触发事件
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('equipment:check', {
                newItem: item,
                currentItem,
                slot: item.type,
                timestamp: Date.now()
            });
        }

        // 没有当前装备，直接穿上
        if (!currentItem) {
            this.showEquipReplacePrompt(item, null);
            return true;
        }

        // 比较总战力（含精炼——精炼绑槽位，同槽位候选装备精炼等级相同）
        const newItemPower = this.calculateEquipmentCombatPower(item);
        const currentItemPower = this.calculateEquipmentCombatPower(currentItem);

        if (newItemPower > currentItemPower) {
            // 新装备战力更高，显示替换提示
            this.showEquipReplacePrompt(item, currentItem);
            return true;
        }

        // 总战力不如当前，但基础战力更高 → 提示潜力装备
        const newItemBase = this.calculateEquipmentCombatPower(item, { ignoreRefine: true });
        const currentItemBase = this.calculateEquipmentCombatPower(currentItem, { ignoreRefine: true });

        if (newItemBase > currentItemBase) {
            this.showEquipUpgradePrompt(item, currentItem);
            return true; // 不放入背包，等用户确认
        }

        return false;
    }

    /**
     * 显示装备替换确认弹窗（非战斗场景，新装备更强时）
     */
    P.showEquipReplacePrompt = function (newItem, currentItem) {
        this.equipmentPrompts?.openReplace(newItem, currentItem);
    }

    /**
     * 显示潜力装备替换确认弹窗
     */
    P.showEquipUpgradePrompt = function (newItem, currentItem) {
        this.equipmentPrompts?.openUpgrade(newItem, currentItem);
    }
    
    // 购买商店物品（v2.0资源系统重构：使用灵石）
    P.buyShopItem = function (itemId) {
        const item = this.metadata.shop.items.find(item => item.id === itemId);

        if (!item) {
            this.addBattleLog('无效的商品！');
            return;
        }

        // 检查灵石是否足够
        if ((this.persistentState.resources.spiritStones || 0) < item.price) {
            this.addBattleLog(`灵石不足，无法购买 ${item.name}！`);
            return;
        }

        // 扣除灵石
        this.persistentState.resources.spiritStones = (this.persistentState.resources.spiritStones || 0) - item.price;
        
        if (item.type === 'consumable') {
            // 药水类物品放入背包
            this.persistentState.player.inventory.push(item);
            this.addBattleLog(`购买了 ${item.name}，已放入背包！`);
        } else if (item.type === 'random_equipment') {
            // 随机装备箱：根据玩家境界生成随机白色装备
            const realm = this.persistentState.player.realm;
            const equipmentLevel = realm.currentRealm + 1;

            // 随机选择装备类型（随机源走 CombatEngine.rand()）
            const types = Object.keys(this.metadata.equipmentSlotConfig || {});
            const randomType = types[Math.floor(CombatEngine.rand() * types.length)];

            // 使用装备系统生成随机装备
            const equipment = this.equipmentSystem.generateEquipment(
                randomType,
                equipmentLevel,
                item.rarity || 'white'
            );

            // 显示获得装备的弹框
            this.showEquipmentObtainModal(equipment, item.name, (confirmed) => {
                // 图鉴：记录购买获得的装备
                if (this.collectionSystem) {
                    this.collectionSystem.recordEquipment(equipment);
                }

                // 检查并提示用户是否装备更好的装备（非战斗场景）
                const equipped = this.checkAndEquipBetterGearWithPrompt(equipment);
                if (!equipped) {
                    this.persistentState.player.inventory.push(equipment);
                    this.addBattleLog(`${equipment.name} 已放入背包！`);
                } else {
                    this.addBattleLog(`${equipment.name}！`);
                }

                // 更新UI
                this.updateUI();

                // 更新血条显示
                if (typeof this.updateHealthBars === 'function') {
                    this.updateHealthBars();
                }

                // 商店开着 → 刷新余额和「买不起」态
                this.renderShop();
            });
            return; // 提前返回，UI更新在回调中处理
        } else if (item.type === 'equipment') {
            // 固定装备类物品（保留兼容性）
            const equipment = {
                id: item.id,
                name: item.name,
                type: item.equipmentType,
                equipmentType: item.equipmentType,
                level: item.level,
                stats: item.stats,
                description: item.description,
                rarity: 'white',
            rarityDisplayName: '白色',
            rarityMultiplier: 1
            };

            // 图鉴：记录购买获得的装备
            if (this.collectionSystem) {
                this.collectionSystem.recordEquipment(equipment);
            }

            // 检查并提示用户是否装备更好的装备（非战斗场景）
            const equipped = this.checkAndEquipBetterGearWithPrompt(equipment);
            if (!equipped) {
                this.persistentState.player.inventory.push(equipment);
                this.addBattleLog(`购买了 ${item.name}，已放入背包！`);
            } else {
                this.addBattleLog(`购买了 ${item.name}！`);
            }
        }

        // 更新UI
        this.updateUI();

        // 更新血条显示
        if (typeof this.updateHealthBars === 'function') {
            this.updateHealthBars();
        }

        // 商店开着 → 刷新余额和「买不起」态（只重渲染商品区，不影响其他面板）
        this.renderShop();
    }
    
    // 重置临时状态
    P.resetTemporaryStats = function () {
        // 重置临时攻击和防御状态
        if (this.persistentState.player) {
            // 移除临时状态属性
            delete this.persistentState.player.baseAttack;
            delete this.persistentState.player.baseDefense;
            delete this.persistentState.player.baseSpeed;
            delete this.persistentState.player.baseLuck;
            delete this.persistentState.player.tempAttack;
            delete this.persistentState.player.tempDefense;
            delete this.persistentState.player.tempSpeed;
            delete this.persistentState.player.tempLuck;
            delete this.persistentState.player.tempAttackExpires;
            delete this.persistentState.player.tempDefenseExpires;
            delete this.persistentState.player.tempSpeedExpires;
            delete this.persistentState.player.tempLuckExpires;
        }
    }

    // 检查临时状态是否过期
    P.checkTemporaryStats = function () {
        if (!this.persistentState.player) return;
        
        const now = Date.now();
        
        // 检查攻击药水效果
        if (this.persistentState.player.tempAttackExpires) {
            const attackExpires = this.persistentState.player.tempAttackExpires;
            if (now > attackExpires) {
                // 攻击药水效果已过期
                if (this.persistentState.player.baseAttack) {
                    this.persistentState.player.attack = this.persistentState.player.baseAttack;
                }
                delete this.persistentState.player.baseAttack;
                delete this.persistentState.player.tempAttack;
                delete this.persistentState.player.tempAttackExpires;
            } else {
                // 攻击药水效果仍然有效，重新设置计时器
                const remainingTime = attackExpires - now;
                setTimeout(() => {
                    if (this.persistentState.player && this.persistentState.player.baseAttack) {
                        this.persistentState.player.attack = this.persistentState.player.baseAttack;
                        this.persistentState.player.tempAttack = null;
                        this.persistentState.player.tempAttackExpires = null;
                        this.addBattleLog('攻击药水的效果消失了！');
                        // ✅ 细粒度更新：只更新玩家属性
                        if (this.uiManager && typeof this.uiManager.updatePlayerStats === 'function') {
                            this.uiManager.updatePlayerStats();
                        }
                    }
                }, remainingTime);
            }
        }
        
        // 检查防御药水效果
        if (this.persistentState.player.tempDefenseExpires) {
            const defenseExpires = this.persistentState.player.tempDefenseExpires;
            if (now > defenseExpires) {
                // 防御药水效果已过期
                if (this.persistentState.player.baseDefense) {
                    this.persistentState.player.defense = this.persistentState.player.baseDefense;
                }
                delete this.persistentState.player.baseDefense;
                delete this.persistentState.player.tempDefense;
                delete this.persistentState.player.tempDefenseExpires;
            } else {
                // 防御药水效果仍然有效，重新设置计时器
                const remainingTime = defenseExpires - now;
                setTimeout(() => {
                    if (this.persistentState.player && this.persistentState.player.baseDefense) {
                        this.persistentState.player.defense = this.persistentState.player.baseDefense;
                        this.persistentState.player.tempDefense = null;
                        this.persistentState.player.tempDefenseExpires = null;
                        this.addBattleLog('防御药水的效果消失了！');
                        this.updateUI();
                    }
                }, remainingTime);
            }
        }

        // 检查速度药水效果
        if (this.persistentState.player.tempSpeedExpires) {
            const speedExpires = this.persistentState.player.tempSpeedExpires;
            if (now > speedExpires) {
                if (this.persistentState.player.baseSpeed) {
                    this.persistentState.player.speed = this.persistentState.player.baseSpeed;
                }
                delete this.persistentState.player.baseSpeed;
                delete this.persistentState.player.tempSpeed;
                delete this.persistentState.player.tempSpeedExpires;
            } else {
                const remainingTime = speedExpires - now;
                setTimeout(() => {
                    if (this.persistentState.player && this.persistentState.player.baseSpeed) {
                        this.persistentState.player.speed = this.persistentState.player.baseSpeed;
                        this.persistentState.player.tempSpeed = null;
                        this.persistentState.player.tempSpeedExpires = null;
                        this.addBattleLog('速度药水的效果消失了！');
                        this.updateUI();
                    }
                }, remainingTime);
            }
        }

        // 检查幸运药水效果
        if (this.persistentState.player.tempLuckExpires) {
            const luckExpires = this.persistentState.player.tempLuckExpires;
            if (now > luckExpires) {
                if (this.persistentState.player.baseLuck) {
                    this.persistentState.player.luck = this.persistentState.player.baseLuck;
                }
                delete this.persistentState.player.baseLuck;
                delete this.persistentState.player.tempLuck;
                delete this.persistentState.player.tempLuckExpires;
            } else {
                const remainingTime = luckExpires - now;
                setTimeout(() => {
                    if (this.persistentState.player && this.persistentState.player.baseLuck) {
                        this.persistentState.player.luck = this.persistentState.player.baseLuck;
                        this.persistentState.player.tempLuck = null;
                        this.persistentState.player.tempLuckExpires = null;
                        this.addBattleLog('幸运药水的效果消失了！');
                        this.updateUI();
                    }
                }, remainingTime);
            }
        }
    }

    // 使用消耗品
    P.useConsumable = function (item) {
        // buff 药（attack/defense/speed/luck）→ 回合制增益槽（2026-12-29 用户定案：回合制生效、
        // 失效前不可重用、重复提示无法叠加）；heal/energy 走原即时链。
        if (item.effect === 'attack' || item.effect === 'defense' || item.effect === 'speed' || item.effect === 'luck') {
            this._applyPotionBuff(item);
        } else {
            this._applyInstantPotion(item);
        }
    }

    /**
     * buff 药水回合制改造（2026-12-29 用户定案「使用了一次就应该等失效之后才可以玩家使用，
     * 应该改为回合制生效，重复使用提示无法叠加使用；幸运药水也要改描述」）。
     * 旧机制三宗罪：①「30 秒」是现实时间不是回合数（回合制游戏里手快=亏）；②重复喝只是无声
     * 刷新 30 秒（玩家不知道没叠加）；③幸运药水战斗中喝了没任何作用（luck 只影响战后装备掉落
     * 权重，30 秒内打不完 = 白喝，陷阱道具）。
     * 新机制（单一增益槽 player.buffPotion，同时只能挂一份）：
     *   attack/defense/speed —— 立即按 base×(1+value) 提升，持续 POTION_BUFF_TURNS(5) 个玩家回合
     *     （combatlogic::_beginCombatTurn 每回合调 _tickPotionBuffs -1，到 0 按增量回收）；
     *   luck —— 整场战斗（掉落结算在 clearBattleStates 之前，天然吃到加成；占槽到战斗结束回收）。
     *   增益存在期间再喝任何 buff 药 → 提示「无法叠加」不消耗；战斗外禁用（加成只在回合内成立）。
     */
    /**
     * buff 药水使用校验（先校验后扣药——失败不消耗）：战斗外禁用；增益槽被占 → 提示「无法叠加」。
     * @returns {boolean} true = 可用并消耗
     */
    P._canApplyPotionBuff = function (potion) {
        const player = this.persistentState.player;
        const KIND = ['attack', 'defense', 'speed', 'luck'];
        if (!KIND.includes(potion.effect)) return false;
        if (!this.transientState?.battle?.inBattle) {
            this._skillConfigToast('战斗外无法使用', '增益只覆盖战斗回合，进战斗后再喝', 'gold', 'fa-flask');
            return false;
        }
        if (player.buffPotion) {
            this._skillConfigToast('无法叠加使用', `「${player.buffPotion.name}」还在生效中，等它失效后再喝`, 'gold', 'fa-flask');
            return false;
        }
        return true;
    }

    P._applyPotionBuff = function (potion) {
        const player = this.persistentState.player;
        const KIND = {
            attack: { prop: 'attack', temp: 'tempAttack', base: 'baseAttack' },
            defense: { prop: 'defense', temp: 'tempDefense', base: 'baseDefense' },
            speed: { prop: 'speed', temp: 'tempSpeed', base: 'baseSpeed' },
            luck: { prop: 'luck', temp: 'tempLuck', base: 'baseLuck' },
        };
        const kind = KIND[potion.effect];
        if (!kind) return;
        // base 缺失（测试桩/极端存档）：回退到当前值或 0，杜绝 NaN 写进属性
        const base = (player[kind.base] !== undefined && player[kind.base] !== null) ? player[kind.base]
            : (typeof player[kind.prop] === 'number' ? player[kind.prop] : 0);
        const gain = Math.floor(base * potion.value);
        // 注意：测试桩实例是 Object.create(prototype)，static 类字段必须走 this.constructor 取
        const buffTurns = (this.constructor && this.constructor.POTION_BUFF_TURNS) || 5;
        player.buffPotion = { effect: potion.effect, name: potion.name, value: potion.value, gain, turns: potion.effect === 'luck' ? Infinity : buffTurns };
        player[kind.temp] = gain;                          // 增益增量记账（面板括号显示用）
        player[kind.prop] = base + gain;                   // 立即生效
        if (potion.effect === 'luck') {
            this.addBattleLog(`使用了 ${potion.name}，战利品掉率提升中（本场战斗有效）！`);
        } else {
            this.addBattleLog(`使用了 ${potion.name}，提升了 ${Math.round(potion.value * 100)}%，持续 ${buffTurns} 回合！`);
        }
    }

    /**
     * 玩家回合开始时递减 buff 药水增益（combatlogic.js::_beginCombatTurn 编排，游戏本体只提供方法）。
     * luck（turns=Infinity）永不到期，战斗结束时随槽位回收；到 0 按增量回收属性、清槽并提示。
     */
    P._tickPotionBuffs = function () {
        const player = this.persistentState.player;
        const slot = player.buffPotion;
        if (!slot || slot.turns === Infinity) return;
        slot.turns--;
        if (slot.turns <= 0) {
            const PROP = { attack: 'attack', defense: 'defense', speed: 'speed', luck: 'luck' };
            player[PROP[slot.effect]] -= slot.gain;        // 按增量回收（装备/升级中途变化也正确）
            const TEMP = { attack: 'tempAttack', defense: 'tempDefense', speed: 'tempSpeed', luck: 'tempLuck' };
            player[TEMP[slot.effect]] = null;              // temp 记账一并清（面板括号消失）
            player.buffPotion = undefined;
            this.addBattleLog(`${slot.name}的效果消失了！`);
            this.updateUI();
        }
    }

    /**
     * buff 药水增益槽回收（clearBattleStates 调用）：按槽位记录把属性减回、清 temp 记账与槽位。
     * 回合制改造后唯一「无视 turn 计数」的回收口——luck（整场）从这条回收；attack/defense/speed
     * 正常走 _tickPotionBuffs 到期回收，战斗提前结束（逃跑/胜利）时也从这里兜底回收。
     */
    P._reclaimPotionBuffSlot = function () {
        const player = this.persistentState.player;
        const slot = player.buffPotion;
        if (!slot) return;
        const PROP = { attack: 'attack', defense: 'defense', speed: 'speed', luck: 'luck' };
        player[PROP[slot.effect]] -= slot.gain;
        const TEMP = { attack: 'tempAttack', defense: 'tempDefense', speed: 'tempSpeed', luck: 'tempLuck' };
        player[TEMP[slot.effect]] = null;
        player.buffPotion = undefined;
    }

    /** heal/energy 即时链（原 useConsumable switch 原样搬来；buff 分支已分流到 _applyPotionBuff） */
    P._applyInstantPotion = function (item) {
        switch (item.effect) {
            case 'heal':
                // 恢复生命值
                const actualMaxHp = this.getActualStats().maxHp;  // ✅ 使用实际maxHp（含装备加成）
                const healAmount = Math.floor(actualMaxHp * item.value);
                this.persistentState.player.hp = Math.min(this.persistentState.player.hp + healAmount, actualMaxHp);
                this.addBattleLog(`使用了 ${item.name}，恢复了 ${healAmount} 点生命值！`);
                break;
            case 'energy':
                // 恢复灵力（用实际 maxEnergy 含装备加成；2026-12-23 修复：原来读面板 maxEnergy，彩装下回不满）
                const actualMaxEnergy = this.getActualStats().maxEnergy || this.persistentState.player.maxEnergy;
                this.persistentState.player.energy = actualMaxEnergy;
                this.addBattleLog(`使用了 ${item.name}，灵力恢复满了！`);
                break;
        }
    }

    /**
     * 战斗内用药（2026-12-23 资源墙 §10.1⑤）：战斗中基础回复已停（§10.1①），药剂是唯一的主动回复手段。
     * 规则：回血（effect=heal）/ 回蓝（effect=energy）每场各限 3 瓶、每回合各限 1 瓶——计数挂在
     * transientState.battle.potionsUsed { heal, energy }，clearBattleStates 清零；本回合已用 → 提示不消耗。
     * buff 药（attack/defense/speed/luck）不受场限（30 秒时长本身就是限制）。
     * 非战斗时走 usePotion()（背包面板路径）。
     */
    P.usePotionInBattle = function () {
        if (!this.transientState?.battle?.inBattle) { this.usePotion(); return; }   // 兜底：非战斗走原路径
        const potions = (this.persistentState.player.inventory || []).filter(item => item.type === 'consumable');
        if (potions.length === 0) {
            this.addBattleLog('背包里没有药水！（商店可购买：生命药水 50 / 灵力药水 30 灵石）');
            return;
        }
        const used = this.transientState.battle.potionsUsed
            || (this.transientState.battle.potionsUsed = { heal: 0, energy: 0 });
        const LIMIT = 3;
        // 战斗内菜单：**按药水种类合并**（2026-12-29 用户「药水多了之后长长的列表很难选择」）——
        // 同名药水叠成一张卡 ×N，卡面带 Q 版图标 + 数量徽章；限制状态整卡置灰。
        // （走专用纸贴菜单——showSelectionModal 是面板级弹窗，战斗中层级不对）
        const byName = new Map();
        for (const potion of potions) {
            if (!byName.has(potion.name)) byName.set(potion.name, { potion, count: 0 });
            byName.get(potion.name).count++;
        }
        const items = [...byName.values()].map(({ potion, count }) => {
            const kind = potion.effect === 'heal' ? 'heal' : potion.effect === 'energy' ? 'energy' : null;
            const capped = kind && used[kind] >= LIMIT;
            const perTurnBlocked = kind && used[`${kind}ThisTurn`];
            const suffix = capped ? '（本场已用完）' : perTurnBlocked ? '（本回合已用过）' : '';
            return { name: potion.name + suffix, description: potion.description || '', disabled: !!(capped || perTurnBlocked), potion, count };
        });
        this._showBattlePotionMenu(items);
    }

    /** 药水种类 → Q 版图标（Images/qstyle/potion-{key}-cut.webp，qart.js 同款资源）；未知种类回退烧瓶 FA 由调用方兜底 */
    P._potionIconUrl = function (potion) {
        const key = { heal: 'health', energy: 'energy', attack: 'attack', defense: 'defense', speed: 'speed', luck: 'luck' }[potion.effect];
        return key ? `Images/qstyle/potion-${key}-cut.webp` : null;
    }

    /**
     * 战斗内选药纸贴（2026-12-29 重排：长列表 → 图标卡片网格）。
     * 同名药水一张卡：图标 + 名字 + ×N 数量徽章；最多 6 种 = 网格 2×3，不再滚动。
     * 点卡直接消耗一瓶（同名多瓶时从背包移除第一瓶）；置灰卡不可点。
     */
    P._showBattlePotionMenu = function (items) {
        const existing = document.getElementById('battle-potion-menu');
        if (existing) existing.remove();
        const menu = document.createElement('div');
        menu.id = 'battle-potion-menu';
        menu.className = 'absolute bottom-20 right-4 z-50 bg-dark-card rounded-xl border-2 border-spirit/50 shadow-2xl p-2.5 w-72';
        // 战斗内顶部用量统计（2026-12-29 用户「先做没有提醒用了多少」）：回血/回蓝 各「已用 N/3」，
        // 本回合已用的类别标黄点。非战斗打开没有场限概念，不显示这行。
        const inBattleNow = !!this.transientState?.battle?.inBattle;
        const pu = inBattleNow ? (this.transientState.battle.potionsUsed || {}) : null;
        const usageRow = inBattleNow ? `
            <div class="flex items-center gap-3 text-[10px] text-ink-soft px-1 pb-1.5">
                <span class="font-bold text-ink">本场已用</span>
                <span class="${pu.heal > 0 ? 'text-red-400 font-bold' : ''}">回血 ${pu.heal || 0}/3</span>
                <span class="${pu.energy > 0 ? 'text-spirit font-bold' : ''}">回蓝 ${pu.energy || 0}/3</span>
                <span class="flex items-center gap-1 ${pu.healThisTurn ? 'text-yellow-400' : ''}">${pu.healThisTurn ? '<span class="w-1.5 h-1.5 rounded-full bg-yellow-400 inline-block"></span>' : ''}本回合</span>
            </div>` : '';
        // 图标卡片网格（2026-12-29：长列表 → 2 列卡片；同名合并 ×N 徽章；点卡即用一瓶）
        menu.innerHTML =
            `<div class="text-xs text-ink-soft px-1 pb-1.5">背包药剂（点卡使用一瓶）</div>` +
            usageRow +
            `<div class="grid grid-cols-2 gap-1.5">` +
            items.map((it, i) => {
                const iconUrl = this._potionIconUrl(it.potion);
                // 卡片副行：战斗内回复类药显示「本回合已用 / 本场还能喝 N」；其余显示描述
                let sub = it.description || '';
                if (inBattleNow) {
                    const kind = it.potion.effect === 'heal' ? 'heal' : it.potion.effect === 'energy' ? 'energy' : null;
                    if (kind) {
                        const left = Math.max(0, 3 - (pu[kind] || 0));
                        sub = it.disabled ? '不可用' : `本场还能喝 ${left} 瓶`;
                    }
                }
                return `
                <button data-idx="${i}" ${it.disabled ? 'disabled' : ''}
                    class="relative text-left px-2 py-1.5 rounded-lg border border-ink/15 ${it.disabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-paper-3 active:translate-y-px'} bg-paper flex items-center gap-2">
                    ${iconUrl
                        ? `<img src="${iconUrl}" alt="" class="w-8 h-8 object-contain shrink-0" onerror="this.remove()">`
                        : `<span class="w-8 h-8 rounded-md q-inset flex items-center justify-center shrink-0"><i class="fa fa-flask text-spirit text-sm"></i></span>`}
                    <span class="min-w-0">
                        <span class="block text-xs font-bold text-ink truncate">${it.name}</span>
                        <span class="block text-[10px] text-ink-soft truncate">${sub}</span>
                    </span>
                    ${it.count > 1 ? `<span class="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-spirit text-white text-[10px] font-bold flex items-center justify-center shadow">×${it.count}</span>` : ''}
                </button>`;
            }).join('') +
            `</div>` +
            `<button data-idx="-1" class="w-full text-center px-3 py-1.5 rounded-lg hover:bg-paper-3 text-xs text-ink-soft mt-1.5">取消</button>`;
        menu.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-idx]');
            if (!btn) return;
            const idx = Number(btn.dataset.idx);
            menu.remove();
            if (idx < 0) return;
            this._consumePotionInBattle(items[idx].potion);
        });
        const battleRoot = document.getElementById('battle-modal') || document.body;
        battleRoot.appendChild(menu);
        // 点外面关闭
        setTimeout(() => {
            const close = (ev) => {
                if (menu.contains(ev.target)) return;
                menu.remove();
                document.removeEventListener('pointerdown', close);
            };
            document.addEventListener('pointerdown', close);
        }, 0);
    }

    /** 战斗内消耗一瓶药：限次校验 → 从背包移除 → useConsumable 复用原效果链 → 计数 */
    P._consumePotionInBattle = function (potion) {
        if (!potion) return;
        const kind = potion.effect === 'heal' ? 'heal' : potion.effect === 'energy' ? 'energy' : null;
        const inBattle = !!this.transientState?.battle?.inBattle;
        const LIMIT = 3;
        const used = this.transientState.battle.potionsUsed
            || (this.transientState.battle.potionsUsed = { heal: 0, energy: 0 });
        if (potion.effect === 'attack' || potion.effect === 'defense' || potion.effect === 'speed' || potion.effect === 'luck') {
            // buff 药：先校验后扣药（2026-12-29 回合制改造）——校验失败不消耗
            if (!this._canApplyPotionBuff(potion)) return;
            const idx = this.persistentState.player.inventory.indexOf(potion);
            if (idx > -1) this.persistentState.player.inventory.splice(idx, 1);
            this._applyPotionBuff(potion);
            return;
        }
        if (kind && inBattle) {   // 场限/回限只在战斗内生效（非战斗打开没有「本场」概念）
            if (used[kind] >= LIMIT) { this.addBattleLog(`${potion.name}本场已用完（限 ${LIMIT} 瓶）！`); return; }
            if (used[`${kind}ThisTurn`]) { this.addBattleLog(`本回合已经用过${potion.name}了！`); return; }
        }
        const inventoryIndex = this.persistentState.player.inventory.indexOf(potion);
        if (inventoryIndex > -1) this.persistentState.player.inventory.splice(inventoryIndex, 1);
        this.useConsumable(potion);   // 复用原效果链（回血/回蓝/buff + 战斗日志）
        if (kind && inBattle) {
            used[kind]++;
            used[`${kind}ThisTurn`] = true;
        }
    }

    // 使用药水（非战斗，2026-12-29 与战斗内菜单统一：同名合并 ×N + 图标卡片网格，替代 showSelectionModal 长列表）
    P.usePotion = function () {
        // 过滤背包中的药水
        const potions = this.persistentState.player.inventory.filter(
            item => item.type === 'consumable'
        );

        if (potions.length === 0) {
            this.showAlertModal('提示', '背包中没有药水！', 'warning');
            return;
        }

        // 同名合并成一张卡 ×N（与战斗内选药菜单同一份数据口径）
        const byName = new Map();
        for (const potion of potions) {
            if (!byName.has(potion.name)) byName.set(potion.name, { potion, count: 0 });
            byName.get(potion.name).count++;
        }
        const items = [...byName.values()].map(({ potion, count }) => ({
            name: potion.name, description: potion.description || '', disabled: false, potion, count
        }));
        this._showNonBattlePotionMenu(items);
    }

    /** 非战斗选药浮层：复用战斗菜单的网格卡片，但挂 body 居中（无战斗根容器），消耗走同一条 _consumePotionInBattle（限次计数只在战斗生效） */
    P._showNonBattlePotionMenu = function (items) {
        const existing = document.getElementById('battle-potion-menu');
        if (existing) existing.remove();
        this._showBattlePotionMenu(items);
        // 战斗菜单挂在 battle-modal（或 body）右下；非战斗改成屏幕居中的普通浮层
        const menu = document.getElementById('battle-potion-menu');
        if (!menu) return;
        menu.classList.remove('absolute', 'bottom-20', 'right-4');
        menu.classList.add('fixed', 'left-1/2', 'top-1/2', '-translate-x-1/2', '-translate-y-1/2', 'z-[60]');
        if (menu.parentElement !== document.body) document.body.appendChild(menu);
    }

    // 显示分解确认模态框
    /**
     * 分解确认弹窗。
     * @param {Object} item
     * @param {Object[]} inventory  所在数组（确认时 splice）
     * @param {number} index        在 inventory 里的下标
     * @param {Object} [opts]       2026-12-21：从人物面板「背包」页调时传 { after: () => void }——默认 after 是 showInventory()（会打开背包面板，
     *                              人物面板里分解不该把背包弹出来）；index 也会在点击确认时重新解析（列表渲染到点击之间背包可能变了）
     */
    P.showDisassembleModal = function (item, inventory, index, opts = {}) {
        const returns = this.equipmentSystem.calculateDisassembleReturns(item);
        const itemName = item.name || '未知装备';
        const stonesAmount = returns.spiritStones || 0;
        const ironAmount = returns.iron || 0;

        const modal = document.getElementById('disassemble-modal');
        const infoDiv = document.getElementById('disassemble-modal-info');
        const confirmBtn = document.getElementById('confirm-disassemble');
        const cancelBtn = document.getElementById('cancel-disassemble');

        if (!modal || !infoDiv || !confirmBtn || !cancelBtn) return;

        // 设置分解信息
        infoDiv.innerHTML = `
            <div class="mb-3">
                <span class="text-light/60">装备：</span>
                <span class="text-ink font-medium">${itemName}</span>
            </div>
            <div class="bg-dark/30 rounded p-3 mb-3">
                <p class="text-sm text-light/70 mb-2">分解可获得：</p>
                <div class="flex justify-around">
                    <div class="text-center">
                        <i class="fa fa-gem text-accent mb-1"></i>
                        <p class="text-sm text-light/60">灵石</p>
                        <p class="text-lg font-bold text-success">${stonesAmount}</p>
                    </div>
                    <div class="text-center">
                        <i class="fa fa-gem text-accent mb-1"></i>
                        <p class="text-sm text-light/60">玄铁</p>
                        <p class="text-lg font-bold text-success">${ironAmount}</p>
                    </div>
                </div>
            </div>
        `;

        // 移除旧的事件监听器
        const newConfirmBtn = confirmBtn.cloneNode(true);
        confirmBtn.parentNode.replaceChild(newConfirmBtn, confirmBtn);
        const newCancelBtn = cancelBtn.cloneNode(true);
        cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);

        // 添加新的事件监听器
        newConfirmBtn.addEventListener('click', () => {
            // 点击时重新解析下标（列表渲染 → 点击之间背包可能已变）；找不到就不动背包，只发材料兜底
            const i = inventory.indexOf(item);
            if (i > -1) inventory.splice(i, 1);
            this.persistentState.resources.spiritStones = (this.persistentState.resources.spiritStones || 0) + stonesAmount;
            this.persistentState.resources.iron = (this.persistentState.resources.iron || 0) + ironAmount;
            this.addBattleLog(`分解 ${itemName} 获得了 ${stonesAmount} 灵石, ${ironAmount} 玄铁！`);
            this.updateUI();
            if (typeof opts.after === 'function') opts.after(); else this.showInventory();
            modal.classList.add('hidden');
        });

        newCancelBtn.addEventListener('click', () => {
            modal.classList.add('hidden');
        });

        // 点击模态框外部关闭
        modal.onclick = (e) => {
            if (e.target === modal) {
                modal.classList.add('hidden');
            }
        };

        // 显示模态框
        modal.classList.remove('hidden');
    }

    /**
     * 任务面板 tab 切换（当前 / 剧情回顾 / 外传 / 人物关系 / 每日）。
     * 选中态只切 .active（CSS .q-tab.active 负责外观）；dailyQuest.showDailyQuestPanel 也走这里，
     * 之前它自己 toggle 一串以资源名 spiritStones 拼的无效颜色 class，而且只处理 3 个 tab（漏 side / affinity）。
     */
    P.switchQuestTab = function (activeId) {
        const QUEST_TABS = [
            { id: 'current',  content: 'quest-tab-current-content',  btn: 'quest-tab-current-btn',  onShow: () => this.mainQuestSystem.updateMainQuestUI?.() },
            { id: 'story',    content: 'quest-tab-story-content',    btn: 'quest-tab-story-btn',    onShow: () => this.mainQuestSystem.showStoryReview() },
            { id: 'side',     content: 'quest-tab-side-content',     btn: 'quest-tab-side-btn',     onShow: () => this.mainQuestSystem.showSideStories?.() },
            { id: 'affinity', content: 'quest-tab-affinity-content', btn: 'quest-tab-affinity-btn', onShow: () => this.affinitySystem?.renderAffinityPanel() },
            { id: 'daily',    content: 'quest-tab-daily-content',    btn: 'quest-tab-daily-btn',    onShow: () => this.dailyQuestSystem.updateDailyQuestUI() }
        ];
        for (const tab of QUEST_TABS) {
            const contentEl = document.getElementById(tab.content);
            const btnEl = document.getElementById(tab.btn);
            if (!contentEl || !btnEl) continue;
            contentEl.classList.toggle('hidden', tab.id !== activeId);
            btnEl.classList.toggle('active', tab.id === activeId);
            if (tab.id === activeId) {
                try { tab.onShow?.(); } catch (e) { console.warn('tab onShow error', e); }
            }
        }
        // 外传触达（2026-12-27）：外传 tab 有「已解锁未完成」的线时亮「新」角标（hasClaimableSideStory 同源判定）
        const sideBtn = document.getElementById('quest-tab-side-btn');
        if (sideBtn) {
            const side = this.mainQuestSystem?.hasClaimableSideStory?.() ?? false;
            sideBtn.classList.toggle('q-tab-new', side);
        }
    }

    /**
     * 人物面板「精炼 / 背包」页签（2026-12-21 B 方案：人物面板变成换装中心）。
     * 「背包」页 = 当前选中槽位部位的背包装备列表（按战力降序，比身上强的标 ▲），点「装备」直接穿上、身上那件自动回包。
     * 解决的玩家问题：「装备卸下后不知道怎么手动选择穿戴」——卸下 → 切到背包页看到它 → 点一下穿回，一个面板内闭环。
     * @param {'refine'|'bag'} tabId
     */
    P.switchEquipTab = function (tabId) {
        this.equipTab = tabId;
        const refineBtn = document.getElementById('equip-tab-btn-refine');
        const bagBtn = document.getElementById('equip-tab-btn-bag');
        const refinePane = document.getElementById('equip-tab-refine');
        const bagPane = document.getElementById('equip-tab-bag');
        if (!refinePane || !bagPane) return;
        const isBag = tabId === 'bag';
        refinePane.classList.toggle('hidden', isBag);
        bagPane.classList.toggle('hidden', !isBag);
        refineBtn?.classList.toggle('active', !isBag);
        bagBtn?.classList.toggle('active', isBag);
        if (isBag) this.renderEquipBagList();
    }

    /** 当前选中槽位的背包装备（战力降序）；selectedRefineSlot 无效时回退 weapon */
    P.getEquipBagItems = function (slot) {
        const s = slot || this.selectedRefineSlot || 'weapon';
        const inv = this.persistentState.player.inventory || [];
        return inv
            .filter(item => item && item.type === s)
            .map(item => ({ item, power: this.calculateEquipmentCombatPower(item) }))
            .sort((a, b) => b.power - a.power);
    }

    /** 渲染人物面板「背包」页：身上对比基准 + 列表（每行：品质色名字 / 境界 / 精炼 / 战力 ▲ / 属性 / [装备] [分解]） */
    P.renderEquipBagList = function () {
        const listEl = document.getElementById('equip-bag-list');
        const emptyEl = document.getElementById('equip-bag-empty');
        const wearingEl = document.getElementById('equip-bag-wearing');
        const wearingPowerEl = document.getElementById('equip-bag-wearing-power');
        const slotNameEl = document.getElementById('equip-tab-slot-name');
        const countEl = document.getElementById('equip-tab-bag-count');
        if (!listEl || !emptyEl) return;

        const slot = this.selectedRefineSlot || 'weapon';
        const es = this.equipmentSystem;
        const slotName = es.getSlotDisplayName(slot);
        const inv = this.persistentState.player.inventory || [];
        const entries = this.getEquipBagItems(slot);
        const wearing = this.persistentState.player.equipment[slot] || null;
        const wearingPower = wearing ? this.calculateEquipmentCombatPower(wearing) : 0;

        if (slotNameEl) slotNameEl.textContent = `${slotName} · 背包 ${entries.length} 件`;
        if (countEl) countEl.textContent = entries.length ? `(${inv.filter(i => i && i.type !== 'consumable').length})` : '';
        if (wearingEl) wearingEl.textContent = wearing ? wearing.name : '无';
        if (wearingPowerEl) wearingPowerEl.textContent = wearing ? `战力 ${wearingPower}` : '';

        listEl.innerHTML = '';
        emptyEl.classList.toggle('hidden', entries.length > 0);

        for (const { item, power } of entries) {
            const colorClass = es.getEquipmentColorClass(item);
            const isBetter = power > wearingPower;
            const refine = this.getRefineLevels()[slot] || 0;   // 精炼绑槽位（2026-12-23）：显示槽位等级，穿上即为此精炼
            const badge = es.getRealmBadge(item);
            const row = document.createElement('div');
            row.className = `q-inset rounded-xl p-2 text-xs ${isBetter ? 'ring-2 ring-success/60' : ''}`;
            row.innerHTML = `
                <div class="flex items-center gap-2">
                    <span class="${colorClass} font-bold truncate">${String(item.name ?? '').replace(/</g, '&lt;')}</span>
                    ${badge ? `<span class="q-realm-inline q-realm-${badge.idx}" title="境界：${badge.name}">${badge.short}</span>` : ''}
                    ${refine ? `<span class="text-gold-ink font-bold">+${refine}</span>` : ''}
                    <span class="ml-auto shrink-0 ${isBetter ? 'text-success font-bold' : 'text-ink-soft'}">
                        <i class="fa fa-bolt mr-0.5"></i>${power}${isBetter ? ' <i class="fa fa-caret-up"></i>' : ''}
                    </span>
                </div>
                <div class="text-ink-soft truncate mt-0.5">${es.getStatsDescription(item.stats)}</div>
                <div class="flex gap-1.5 mt-1.5">
                    <button class="q-btn q-btn-gold flex-1 !py-1 !text-xs" data-equip-bag="equip" data-tooltip="${isBetter ? '战力更高，推荐装备' : '战力不如身上，仍可装备'}"><i class="fa fa-hands"></i> 装备</button>
                    <button class="q-btn flex-1 !py-1 !text-xs" data-equip-bag="disassemble" data-tooltip="分解成灵石 / 玄铁"><i class="fa fa-recycle"></i> 分解</button>
                </div>`;
            row.querySelector('[data-equip-bag="equip"]').addEventListener('click', () => {
                es.equip(item);
                this.renderEquipBagList();
            });
            row.querySelector('[data-equip-bag="disassemble"]').addEventListener('click', () => {
                this.showDisassembleModal(item, inv, inv.indexOf(item), { after: () => this.renderEquipBagList() });
            });
            listEl.appendChild(row);
        }
    }

    /** 卸下当前选中槽位（人物面板「卸下」按钮 / 槽位双击）；背包满时弹提示 */
    P.unequipSelectedSlot = function (slot) {
        const s = slot || this.selectedRefineSlot || 'weapon';
        const res = this.equipmentSystem.unequip(s);
        if (!res.ok && res.reason === 'inventory_full') {
            this.showAlertModal?.('背包已满', '背包满了，先把一些装备分解或合成再卸下', 'warning');
        } else if (res.ok && this.equipTab === 'bag') {
            this.renderEquipBagList();
        }
        return res;
    }

    // 显示背包
    P.showInventory = function () {
        try {
            // ✅ 清理所有旧的tooltip（防止残留）
            document.querySelectorAll('#item-tooltip').forEach(tooltip => tooltip.remove());

            // 确保背包存在
            if (!this.persistentState.player.inventory) {
                this.persistentState.player.inventory = [];
            }

            // 重置分页到第1页（保持当前装备类型筛选）
            this.inventoryPagination.currentPage = 1;

            const inventory = this.persistentState.player.inventory;
            const inventoryModal = document.getElementById('inventory-modal');
            const inventoryEquipment = document.getElementById('inventory-equipment');
            const inventoryConsumables = document.getElementById('inventory-consumables');

            // ✅ 显示背包容量
            this.updateInventoryCapacity();

            // 清空物品列表
            inventoryEquipment.innerHTML = '';
            inventoryConsumables.innerHTML = '';

            // 分类物品
            const equipmentItems = inventory.filter(item => item.type !== 'consumable');
            const consumableItems = inventory.filter(item => item.type === 'consumable');

            if (inventory.length === 0) {
                // 显示空背包消息
                const emptyMessage = document.createElement('div');
                emptyMessage.className = 'col-span-full text-center py-16 text-light/70';
                emptyMessage.textContent = '背包是空的！';
                inventoryEquipment.appendChild(emptyMessage);

                // 隐藏分页控件
                const paginationDiv = document.getElementById('inventory-pagination');
                if (paginationDiv) paginationDiv.classList.add('hidden');
            } else {
                // ✅ 渲染装备（支持类型筛选 + 分页）
                this.renderEquipmentWithFilter(equipmentItems);

                // 创建消耗品物品格子
                if (consumableItems.length === 0) {
                    const emptyMessage = document.createElement('div');
                    emptyMessage.className = 'col-span-full text-center py-16 text-light/70';
                    emptyMessage.textContent = '没有消耗品！';
                    inventoryConsumables.appendChild(emptyMessage);
                } else {
                    consumableItems.forEach((item, index) => {
                        // 找到原始索引
                        const originalIndex = inventory.indexOf(item);
                        this.createItemElement(item, originalIndex, inventoryConsumables);
                    });
                }
            }

            // ✅ 绑定装备类型子Tab点击事件
            this.bindEquipmentTypeTabs();

            // 绑定Tab切换事件（选中态只切 .active，外观由 CSS .q-tab.active 负责）
            document.getElementById('tab-equipment').onclick = () => {
                document.getElementById('tab-equipment').classList.add('active');
                document.getElementById('tab-consumables').classList.remove('active');

                // 显示装备区域，隐藏消耗品区域
                document.getElementById('inventory-equipment').classList.remove('hidden');
                document.getElementById('inventory-consumables').classList.add('hidden');

                // ✅ 显示类型子Tab和分页控件
                const typeTabsDiv = document.getElementById('equipment-type-tabs');
                if (typeTabsDiv) typeTabsDiv.classList.remove('hidden');
                const paginationDiv = document.getElementById('inventory-pagination');
                if (paginationDiv) paginationDiv.classList.remove('hidden');
            };

            document.getElementById('tab-consumables').onclick = () => {
                document.getElementById('tab-consumables').classList.add('active');
                document.getElementById('tab-equipment').classList.remove('active');

                // 显示消耗品区域，隐藏装备区域
                document.getElementById('inventory-consumables').classList.remove('hidden');
                document.getElementById('inventory-equipment').classList.add('hidden');

                // ✅ 隐藏类型子Tab和分页控件
                const typeTabsDiv = document.getElementById('equipment-type-tabs');
                if (typeTabsDiv) typeTabsDiv.classList.add('hidden');
                const paginationDiv = document.getElementById('inventory-pagination');
                if (paginationDiv) paginationDiv.classList.add('hidden');
            };
            
            // 显示模态框
            inventoryModal.classList.remove('hidden');
            
            // 初始化合成界面
            this.initCraftInterface();
            
            // 绑定清空按钮事件
            document.getElementById('clear-craft').onclick = () => {
                this.initCraftInterface();
            };
            
            // 绑定合成按钮事件
            document.getElementById('confirm-craft').onclick = () => {
                this.performCraft();
            };
            
            // 绑定一键合成按钮事件
            document.getElementById('auto-craft').onclick = () => {
                this.autoCraft();
            };

            // 绑定一键添加按钮事件
            document.getElementById('auto-add').onclick = () => {
                this.autoAddToCraftSlots();
            };
            
            // 绑定关闭按钮事件
            document.getElementById('close-inventory').addEventListener('click', () => {
                // ✅ 清理所有tooltip
                document.querySelectorAll('#item-tooltip').forEach(tooltip => tooltip.remove());
                inventoryModal.classList.add('hidden');
            });

            // ✅ 绑定分页按钮事件
            document.getElementById('inventory-prev-page')?.addEventListener('click', () => {
                this.inventoryPrevPage();
            });

            document.getElementById('inventory-next-page')?.addEventListener('click', () => {
                this.inventoryNextPage();
            });

            // 点击模态框外部关闭
            inventoryModal.addEventListener('click', (e) => {
                if (e.target === inventoryModal) {
                    // ✅ 清理所有tooltip
                    document.querySelectorAll('#item-tooltip').forEach(tooltip => tooltip.remove());
                    inventoryModal.classList.add('hidden');
                }
            });
        } catch (error) {
            console.error('显示背包失败:', error);
        }
    }

    // ✅ 渲染装备（支持类型筛选 + 分页）
    P.renderEquipmentWithFilter = function (equipmentItems) {
        const inventory = this.persistentState.player.inventory;
        const inventoryEquipment = document.getElementById('inventory-equipment');
        const paginationDiv = document.getElementById('inventory-pagination');

        // 清空装备区域
        inventoryEquipment.innerHTML = '';

        if (equipmentItems.length === 0) {
            const emptyMessage = document.createElement('div');
            emptyMessage.className = 'col-span-full text-center py-16 text-light/70';
            emptyMessage.textContent = '没有装备！';
            inventoryEquipment.appendChild(emptyMessage);
            if (paginationDiv) paginationDiv.classList.add('hidden');
            return;
        }

        // ✅ 按当前类型筛选
        const currentType = this.inventoryPagination.currentEquipmentType;
        let filteredItems = equipmentItems;

        if (currentType !== 'all') {
            filteredItems = equipmentItems.filter(item => {
                const itemType = item.equipmentType || item.type;
                return itemType === currentType;
            });
        }

        if (filteredItems.length === 0) {
            const emptyMessage = document.createElement('div');
            emptyMessage.className = 'col-span-full text-center py-16 text-light/70';
            const slotConfig = this.equipmentSystem.getSlotConfig(currentType);
            emptyMessage.textContent = `没有${slotConfig?.name || currentType}类装备！`;
            inventoryEquipment.appendChild(emptyMessage);
            if (paginationDiv) paginationDiv.classList.add('hidden');
            return;
        }

        // ✅ 分页
        const itemsPerPage = 40; // 每页显示40个物品
        this.inventoryPagination.totalPages = Math.ceil(filteredItems.length / itemsPerPage);

        // 确保当前页在有效范围内
        if (this.inventoryPagination.currentPage > this.inventoryPagination.totalPages) {
            this.inventoryPagination.currentPage = 1;
        }

        const startIndex = (this.inventoryPagination.currentPage - 1) * itemsPerPage;
        const endIndex = Math.min(startIndex + itemsPerPage, filteredItems.length);
        const pageItems = filteredItems.slice(startIndex, endIndex);

        // 渲染物品
        pageItems.forEach(item => {
            const originalIndex = inventory.indexOf(item);
            this.createItemElement(item, originalIndex, inventoryEquipment);
        });

        // ✅ 更新分页控件
        this.updateInventoryPagination();
    }

    // ✅ 绑定装备类型子Tab点击事件
    P.bindEquipmentTypeTabs = function () {
        const typeTabs = document.querySelectorAll('.equipment-type-tab');
        const inventory = this.persistentState.player.inventory;
        const equipmentItems = inventory.filter(item => item.type !== 'consumable');

        typeTabs.forEach(tab => {
            tab.onclick = () => {
                // 更新选中状态（只切 .active）
                typeTabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');

                // 更新当前类型
                const selectedType = tab.dataset.type;
                this.inventoryPagination.currentEquipmentType = selectedType;
                this.inventoryPagination.currentPage = 1;

                // 重新渲染装备
                this.renderEquipmentWithFilter(equipmentItems);
            };
        });

        // ✅ 恢复当前选中的Tab状态
        const currentType = this.inventoryPagination.currentEquipmentType;
        const activeTab = document.querySelector(`.equipment-type-tab[data-type="${currentType}"]`);
        if (activeTab) {
            typeTabs.forEach(t => t.classList.remove('active'));
            activeTab.classList.add('active');
        }
    }

    // 创建物品元素（格子外观走 CSS .q-item；品质用描边 class）
    P.createItemElement = function (item, index, container) {
        const itemElement = document.createElement('div');
        // 品质描边（白 / 蓝 / 紫 / 金 / 彩 → border-*-400 / border-line/40）；消耗品无品质
        const rarityBorder = item.type === 'consumable' ? '' : this.equipmentSystem.getEquipmentColor(item.rarityDisplayName || item.rarity, 'border');
        itemElement.className = `q-item${rarityBorder ? ' ' + rarityBorder : ''}`;
        itemElement.dataset.index = index;

        // 物品品质颜色（tooltip 里用）
        const rarityColor = item.type === 'consumable' ? 'text-ink' : this.equipmentSystem.getEquipmentColorClass(item);

        // 消耗品显示图片
        if (item.type === 'consumable') {
            // 根据药水类型获取图片（与商店共用同一份 Q 版映射）
            const imagePath = EndlessCultivationGame.POTION_IMAGES[item.id];

            if (imagePath) {
                itemElement.innerHTML = `
                    <img src="${imagePath}" alt="${item.name}" class="q-item-img">
                `;
            } else {
                // 未配置图片的消耗品不再拼不存在的默认图路径，退回纸片圆底 + FA 图标
                itemElement.innerHTML = `
                    <i class="fa fa-flask q-item-icon"></i>
                    <div class="q-item-name">${item.name}</div>
                `;
            }
        } else {
            // 装备显示图标（从统一配置获取）
            const itemIcon = this.equipmentSystem.getEquipmentIcon(item.type);
            // 境界角标（玩家：「怎么知道现在是什么阶段的装备」——名字前缀是 境界×品质 交叉的，「青铜」在武者是彩装、在炼气是白装，无法反推）
            const realmBadge = this.equipmentSystem.getRealmBadge(item);

            itemElement.innerHTML = `
                <i class="fa ${itemIcon} q-item-icon"></i>
                <div class="q-item-name">${item.name}</div>
                ${realmBadge ? `<span class="${realmBadge.className}" title="境界：${realmBadge.name}">${realmBadge.short}</span>` : ''}
            `;
        }

        // 绑定鼠标悬停事件（tooltip 外观走 CSS .q-tip；这里只定位置）
        itemElement.addEventListener('mouseenter', (e) => {
            // ✅ 清理旧的tooltip（防止多个tooltip同时存在）
            document.querySelectorAll('#item-tooltip').forEach(tooltip => tooltip.remove());

            // 创建提示框
            const tooltip = document.createElement('div');
            tooltip.className = 'q-tip';
            tooltip.style.left = `${e.pageX + 10}px`;
            tooltip.style.top = `${e.pageY + 10}px`;
            tooltip.style.pointerEvents = 'none';
            tooltip.id = 'item-tooltip';

            // 生成物品信息
            let info = `<div class="q-tip-name ${rarityColor}">${item.name}</div>`;
            if (item.type === 'consumable') {
                info += `<div class="q-tip-row">类型: 消耗品</div>`;
                info += `<div class="q-tip-desc">${item.description || '无描述'}</div>`;
            } else {
                info += `<div class="q-tip-row">类型: 装备 (${this.equipmentSystem.getSlotDisplayName(item.type)})</div>`;
                info += `<div class="q-tip-row">境界: ${this.equipmentSystem.getRealmName(item) || '未知'}</div>`;
                if (item.stats) {
                    info += `<div class="q-tip-desc">${this.equipmentSystem.getStatsDescription(item.stats)}</div>`;
                }
                info += `<div class="q-tip-row">品质: <span class="${rarityColor}">${item.rarityDisplayName || '白色'}</span></div>`;
                // 精炼绑槽位（2026-12-23）：显示该槽位等级——背包里这件装备穿上后即为此精炼
                const slotRefine = this.getRefineLevels()[item.slot || item.type] || 0;
                if (slotRefine > 0) {
                    info += `<div class="q-tip-row">精炼: +${slotRefine}（槽位）</div>`;
                }
            }
            tooltip.innerHTML = info;

            // 添加到文档
            document.body.appendChild(tooltip);
        });
        
        // 绑定鼠标离开事件
        itemElement.addEventListener('mouseleave', () => {
            // 移除提示框
            const tooltip = document.getElementById('item-tooltip');
            if (tooltip) {
                tooltip.remove();
            }
        });
        
        // 绑定鼠标移动事件
        itemElement.addEventListener('mousemove', (e) => {
            // 更新提示框位置
            const tooltip = document.getElementById('item-tooltip');
            if (tooltip) {
                tooltip.style.left = `${e.pageX + 10}px`;
                tooltip.style.top = `${e.pageY + 10}px`;
            }
        });
        
        // 绑定拖拽事件
        itemElement.draggable = true;
        itemElement.addEventListener('dragstart', (e) => {
            const index = itemElement.dataset.index;
            e.dataTransfer.setData('text/plain', index);
        });
        
        // 绑定左键点击事件
        itemElement.addEventListener('click', (e) => {
            // 检查是否是拖拽操作
            if (e.defaultPrevented) {
                return; // 如果是拖拽操作，不执行点击事件
            }
            
            e.stopPropagation(); // 阻止事件冒泡
            
            const inventory = this.persistentState.player.inventory;
            
            if (item.type === 'consumable') {
                // 消耗品直接使用
                inventory.splice(index, 1);
                this.useConsumable(item);
                this.updateUI();
                this.showInventory();
            } else {
                // 显示操作菜单（装备）
                const contextMenu = document.getElementById('context-menu');

                // 对比行（2026-12-21）：身上同部位 → 这件，战力高标 ▲。以前右键「使用/装备」没有任何对比，
                // 玩家不知道换了是变强还是变弱（和获得装备弹窗 / 人物面板背包页用同一个 calculateEquipmentCombatPower）
                const compareEl = document.getElementById('context-compare');
                const useLabel = document.getElementById('context-use-label');
                if (useLabel) useLabel.textContent = '装备';      // 装备不该叫「使用」
                if (compareEl) {
                    const wearing = this.persistentState.player.equipment[item.type] || null;
                    const newPower = this.calculateEquipmentCombatPower(item);
                    const curPower = wearing ? this.calculateEquipmentCombatPower(wearing) : 0;
                    const better = newPower > curPower;
                    const esc = (s) => String(s ?? '').replace(/</g, '&lt;');
                    compareEl.innerHTML = wearing
                        ? `身上：<span class="${this.equipmentSystem.getEquipmentColorClass(wearing)} font-bold">${esc(wearing.name)}</span> <span class="text-ink-soft">战力 ${curPower}</span><br>` +
                          `这件：<span class="text-ink font-bold">${esc(item.name)}</span> <span class="${better ? 'text-success font-bold' : 'text-ink-soft'}">战力 ${newPower}${better ? ' <i class="fa fa-caret-up"></i>' : ''}</span>`
                        : `<span class="text-ink-soft">该部位未装备</span><br>这件：<span class="text-ink font-bold">${esc(item.name)}</span> <span class="text-success font-bold">战力 ${newPower} <i class="fa fa-caret-up"></i></span>`;
                    compareEl.classList.remove('hidden');
                }

                // 先显示再量尺寸：display:none 时 offsetWidth/offsetHeight 为 0，
                // 旧实现先量后显示 → 边界检查永远通过，首次弹出固定在鼠标处（视口外则被裁）
                contextMenu.style.left = '0px';
                contextMenu.style.top = '0px';
                contextMenu.classList.remove('hidden');

                // 计算鼠标位置，确保菜单在可视区域内
                let left = e.clientX;
                let top = e.clientY;
                
                // 获取菜单尺寸
                const menuWidth = contextMenu.offsetWidth;
                const menuHeight = contextMenu.offsetHeight;
                
                // 检查是否会超出屏幕右侧
                if (left + menuWidth > window.innerWidth) {
                    left = window.innerWidth - menuWidth - 10;
                }
                
                // 检查是否会超出屏幕底部
                if (top + menuHeight > window.innerHeight) {
                    top = window.innerHeight - menuHeight - 10;
                }
                
                // 设置菜单位置
                contextMenu.style.left = `${left}px`;
                contextMenu.style.top = `${top}px`;
                contextMenu.style.position = 'fixed';
                contextMenu.style.zIndex = '9999';

                // 绑定菜单选项点击事件
                document.getElementById('context-use').onclick = () => {
                    // 装备：走唯一入口（equip 默认 fromInventory=true，自己从背包移除；以前这里先 splice 再 equipItem，冗余）
                    contextMenu.classList.add('hidden');
                    document.getElementById('context-compare')?.classList.add('hidden');
                    this.equipItem(item);
                    this.updateUI();
                    this.showInventory();
                };
                
                document.getElementById('context-disassemble').onclick = () => {
                    // 分解 - 使用自定义模态框
                    contextMenu.classList.add('hidden');
                    document.getElementById('context-compare')?.classList.add('hidden');
                    this.showDisassembleModal(item, inventory, index);
                };
                
                document.getElementById('context-drop').onclick = async () => {
                    // 丢弃（Q 版确认框，替代原生 confirm）
                    contextMenu.classList.add('hidden');
                    document.getElementById('context-compare')?.classList.add('hidden');
                    if (!(await this.showConfirmModal('丢弃装备', `确定要丢弃 ${item.name} 吗？丢弃后无法找回。`, { danger: true, confirmText: '丢弃' }))) return;
                    inventory.splice(index, 1);
                    this.addBattleLog(`已丢弃 ${item.name}！`);
                    this.updateUI();
                    this.showInventory();
                };
            }
        });
        
        // 点击其他地方关闭菜单
        document.addEventListener('click', (e) => {
            const contextMenu = document.getElementById('context-menu');
            if (contextMenu && !contextMenu.contains(e.target)) {
                contextMenu.classList.add('hidden');
                document.getElementById('context-compare')?.classList.add('hidden');
            }
        });
        
        container.appendChild(itemElement);
    }
    
    // 获取属性描述

    
    // 初始化tooltip
    // L3 起 tooltip 只由 CSS 伪元素负责（index.html 的 [data-tooltip]::after，纸白 + 墨描边）。
    // 旧实现在 hover 时用 JS 再画一个深灰 .custom-tooltip，和 CSS 的叠成双重提示；
    // 且只对 bindEvents 时刻已在 DOM 里的元素生效，动态创建的按钮从未有过 JS tooltip。
    // 这里只负责清掉历史残留（旧会话里可能挂在 body 上的节点）。
    P.initTooltips = function () {
        document.querySelectorAll('.custom-tooltip').forEach(tooltip => {
            tooltip.remove();
        });
    }

    /**
     * 检查背包是否已满
     * @returns {boolean} - true表示背包已满
     */
    P.isInventoryFull = function () {
        if (!this.persistentState.player.inventory) {
            this.persistentState.player.inventory = [];
        }
        const maxSize = SIZES.MAX_INVENTORY_SIZE || 50;
        return this.persistentState.player.inventory.length >= maxSize;
    }

    /**
     * 统一添加物品到背包（带容量检查）
     * @param {Object} item - 要添加的物品
     * @returns {boolean} - true表示添加成功，false表示背包已满
     */
    P.addToInventory = function (item) {
        if (!this.persistentState.player.inventory) {
            this.persistentState.player.inventory = [];
        }

        // 检查背包是否已满
        if (this.isInventoryFull()) {
            this.addBattleLog('⚠️ 背包已满！无法添加更多物品！');
            return false;
        }

        // 添加物品
        this.persistentState.player.inventory.push(item);
        return true;
    }

    /**
     * 获取背包容量信息
     * @returns {Object} - {current: 当前数量, max: 最大容量, percent: 使用百分比}
     */
    P.getInventoryCapacity = function () {
        if (!this.persistentState.player.inventory) {
            this.persistentState.player.inventory = [];
        }
        const current = this.persistentState.player.inventory.length;
        const max = SIZES.MAX_INVENTORY_SIZE || 50;
        const percent = Math.floor((current / max) * 100);
        return { current, max, percent };
    }

    /**
     * 更新背包容量显示
     */
    P.updateInventoryCapacity = function () {
        const capacity = this.getInventoryCapacity();
        const capacityElement = document.getElementById('inventory-capacity');

        if (capacityElement) {
            // 根据容量使用情况显示不同颜色
            let colorClass = 'text-ink';
            if (capacity.percent >= 90) {
                colorClass = 'text-red-400';
            } else if (capacity.percent >= 70) {
                colorClass = 'text-yellow-400';
            }

            capacityElement.innerHTML = `
                <span class="${colorClass}">${capacity.current}</span>
                <span class="text-ink-faint">/</span>
                <span class="text-ink-soft">${capacity.max}</span>
            `;
        }
    }

    /**
     * 更新背包分页控件
     */
    P.updateInventoryPagination = function () {
        const paginationDiv = document.getElementById('inventory-pagination');
        const pageInfo = document.getElementById('inventory-page-info');
        const prevBtn = document.getElementById('inventory-prev-page');
        const nextBtn = document.getElementById('inventory-next-page');

        if (!paginationDiv) return;

        // 显示分页控件
        paginationDiv.classList.remove('hidden');

        // 更新页码信息
        if (pageInfo) {
            pageInfo.textContent = `第 ${this.inventoryPagination.currentPage} 页 / 共 ${this.inventoryPagination.totalPages} 页`;
        }

        // 更新按钮状态
        if (prevBtn) {
            prevBtn.disabled = this.inventoryPagination.currentPage <= 1;
        }

        if (nextBtn) {
            nextBtn.disabled = this.inventoryPagination.currentPage >= this.inventoryPagination.totalPages;
        }
    }

    /**
     * 背包上一页
     */
    P.inventoryPrevPage = function () {
        if (this.inventoryPagination.currentPage > 1) {
            this.inventoryPagination.currentPage--;
            // ✅ 只重新渲染装备，不重置分页
            const inventory = this.persistentState.player.inventory;
            const equipmentItems = inventory.filter(item => item.type !== 'consumable');
            this.renderEquipmentWithFilter(equipmentItems);
        }
    }

    /**
     * 背包下一页
     */
    P.inventoryNextPage = function () {
        if (this.inventoryPagination.currentPage < this.inventoryPagination.totalPages) {
            this.inventoryPagination.currentPage++;
            // ✅ 只重新渲染装备，不重置分页
            const inventory = this.persistentState.player.inventory;
            const equipmentItems = inventory.filter(item => item.type !== 'consumable');
            this.renderEquipmentWithFilter(equipmentItems);
        }
    }
})();
