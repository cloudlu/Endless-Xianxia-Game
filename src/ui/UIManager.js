/**
 * UIManager - 统一的UI管理系统
 *
 * 职责：
 * - 监听游戏事件，自动更新UI
 * - 消除分散在各个模块中的UI更新代码
 * - 提供统一的UI更新接口
 * - 细粒度UI更新（按需更新，不更新所有）
 *
 * 架构演进：
 * - 阶段1：委托机制（已实现）- game.js 委托给 UIManager
 * - 阶段2：细粒度更新（进行中）- 拆分 updateUI 为多个小方法
 * - 阶段3：完全迁移（未来）- UI逻辑完全在 UIManager 中
 */

class UIManager {
    constructor(game) {
        this.game = game;
        this.eventManager = null;
        this.listeners = [];

        // UI更新节流（防止频繁更新）
        this.updateTimer = null;
        this.pendingUpdates = new Set();
        this.updateDelay = 50; // 50ms节流

        // 战力变化追踪（自动显示战力变化）
        this.lastCombatPower = null;
    }

    /**
     * 初始化 - 注册所有UI更新事件监听器
     */
    init(eventManager) {
        if (!eventManager) {
            console.warn('UIManager: eventManager未提供');
            return;
        }

        this.eventManager = eventManager;

        // 关键事件纸贴（升级 / 掉落 / 突破…）：独立模块，这里只负责挂载和销毁（Toast 自己订阅规则表里的事件）
        const ToastClass = typeof window !== 'undefined' ? window.Toast : null;
        if (ToastClass) {
            this.toast = new ToastClass();
            this.toast.init(eventManager, this.game);
        }

        // ========== 战斗系统UI更新（细粒度）==========
        // battle:victory / battle:defeat 顺带刷突破按钮：精英掉突破石、副本结算发突破石都在这两个事件前后
        this.addListener('battle:damage', () => this.scheduleUpdate('healthBars'));
        this.addListener('battle:energy', () => this.scheduleUpdate('energy'));
        this.addListener('battle:attack', () => this.scheduleUpdate('playerStats'));
        this.addListener('battle:skill', () => this.scheduleUpdate('playerStats'));
        this.addListener('battle:victory', () => this.scheduleUpdate('expAndLevel', 'resource', 'playerStats', 'breakthrough'));
        this.addListener('battle:defeat', () => this.scheduleUpdate('playerStats', 'breakthrough'));
        this.addListener('battle:dodge', () => this.scheduleUpdate('healthBars'));
        this.addListener('battle:log', () => this.scheduleUpdate('battleLog'));
        this.addListener('battle:multiEnemyUpdate', () => this.scheduleUpdate('multiEnemyPanel'));
        this.addListener('battle:targetSelected', () => this.scheduleUpdate('multiEnemyPanel'));

        // ========== 装备系统UI更新（细粒度）==========
        // equipment:changed = 穿 / 脱的唯一变更事件（EquipmentSystem.equip / unequip / autoEquipBestGear 都发），
        // 替代各入口手写的「uiManager.updatePlayerStats() || game.updateUI()」守卫。
        // 刷的粒度：playerStats（HUD 攻防 / 血条 / 战力）+ healthBars（装备 hp 变了血条上限要跟着变）。
        this.addListener('equipment:changed', () => this.scheduleUpdate('playerStats', 'healthBars'));
        // 旧事件（game.equipItem 入口仍发 equipment:equip；equipment:check 是「捡到装备时」的检查事件，不是变更）
        this.addListener('equipment:equip', () => this.scheduleUpdate('playerStats'));
        this.addListener('equipment:check', () => this.scheduleUpdate('playerStats'));

        // ========== 玩家升级UI更新 ==========
        this.addListener('player:levelup', () => this.scheduleUpdate('playerStats', 'expAndLevel', 'realm', 'breakthrough'));

        // ========== 玩家突破UI更新 ==========
        this.addListener('player:breakthrough', () => this.scheduleUpdate('playerStats', 'expAndLevel', 'realm', 'resource', 'breakthrough'));

        // ========== 地图切换UI更新 ==========
        this.addListener('map:change', () => this.scheduleUpdate('energy', 'resource'));

        // ========== 充值成功UI更新 ==========
        this.addListener('recharge:success', () => this.scheduleUpdate('playerStats', 'resource', 'vip'));

        // ========== 玩家状态UI更新 ==========
        // 可以扩展更多事件...

        console.log('✅ UIManager 初始化完成（细粒度更新模式）');
    }

    /**
     * 添加事件监听器（记录以便清理）
     */
    addListener(eventName, callback) {
        if (!this.eventManager) {
            console.warn(`UIManager: 无法添加监听器 ${eventName}，eventManager未初始化`);
            return;
        }

        this.eventManager.on(eventName, callback);
        this.listeners.push({ eventName, callback });
    }

    /**
     * 调度UI更新（带节流，支持多个更新类型）
     */
    scheduleUpdate(...updateTypes) {
        updateTypes.forEach(type => this.pendingUpdates.add(type));

        // 如果已经有定时器，不需要重复创建
        if (this.updateTimer) {
            return;
        }

        // 设置节流定时器
        this.updateTimer = setTimeout(() => {
            this.flushUpdates();
            this.updateTimer = null;
        }, this.updateDelay);
    }

    /**
     * 执行所有待处理的UI更新（细粒度）
     */
    flushUpdates() {
        // 优先级：先更新紧急的（血条），再更新次要的（资源）
        const updateOrder = [
            'healthBars',
            'multiEnemyPanel',
            'energy',
            'playerStats',
            'expAndLevel',
            'resource',
            'realm',
            'vip',
            'breakthrough',
            'battleLog'
        ];

        // 按优先级执行更新
        updateOrder.forEach(updateType => {
            if (this.pendingUpdates.has(updateType)) {
                this.executeUpdate(updateType);
            }
        });

        // 清空待处理列表
        this.pendingUpdates.clear();
    }

    /**
     * 执行具体的UI更新
     */
    executeUpdate(updateType) {
        switch (updateType) {
            case 'healthBars':
                this.updateHealthBars();
                break;
            case 'multiEnemyPanel':
                this.updateMultiEnemyPanel();
                break;
            case 'energy':
                this.updateEnergyDisplay();
                break;
            case 'playerStats':
                this.updatePlayerStats();
                break;
            case 'expAndLevel':
                this.updateExpAndLevel();
                break;
            case 'resource':
                this.updateResourceDisplay();
                break;
            case 'realm':
                this.updateRealmInfo();
                break;
            case 'vip':
                this.updateVIPInfo();
                break;
            case 'breakthrough':
                this.updateBreakthroughState();
                break;
            case 'battleLog':
                this.updateBattleLog();
                break;
            default:
                console.warn(`UIManager: 未知的更新类型 ${updateType}`);
        }
    }

    // ==================== 细粒度UI更新方法 ====================

    /**
     * 更新血条（高频调用）
     */
    updateHealthBars() {
        if (typeof this.game.updateHealthBars === 'function') {
            try {
                this.game.updateHealthBars();
            } catch (error) {
                console.error('UIManager: 更新血条失败', error);
            }
        }
    }

    /**
     * 更新多敌人面板（多敌人战斗时显示）
     */
    updateMultiEnemyPanel() {
        const panel = document.getElementById('multi-enemy-panel');
        if (!panel) return;

        const enemies = this.game.transientState?.enemies;
        const battleMode = this.game.transientState?.battle?.battleMode;
        const selectedIdx = this.game.transientState?.battle?.selectedTargetIndex || 0;

        if (!enemies || enemies.length === 0 || battleMode !== 'multi') {
            panel.classList.add('hidden');
            return;
        }

        panel.classList.remove('hidden');

        // 生成敌人卡片
        let html = '';
        enemies.forEach((enemy, i) => {
            const isDead = enemy.hp <= 0;
            const isSelected = i === selectedIdx && !isDead;
            const hpPercent = Math.max(0, (enemy.hp / enemy.maxHp) * 100);
            const isBoss = enemy.isBoss;
            const isElite = enemy.isElite;
            const borderClass = isDead ? 'border-line/20 opacity-40' :
                                isSelected ? 'border-green-400 ring-2 ring-green-400/50' :
                                isBoss ? 'border-purple-400/60' :
                                isElite ? 'border-yellow-400/60' :
                                'border-red-400/40';
            // Q 版敌人卡片：类型淡色底（100 档为浅 tint，暖纸上墨字可读），死亡 = 纸底 + 半透明
            const bgClass = isDead ? 'bg-paper-2' :
                           isBoss ? 'bg-purple-100' :
                           isElite ? 'bg-yellow-100' :
                           'bg-red-100';

            html += `
            <div class="enemy-card flex-shrink-0 w-36 ${bgClass} backdrop-blur-sm rounded-lg px-3 py-2 border-2 ${borderClass} cursor-pointer transition-all hover:scale-105 ${isDead ? 'pointer-events-none' : ''}"
                 onclick="window.game && window.game.selectTarget(${i})" data-enemy-index="${i}">
                <div class="text-xs font-bold truncate ${isDead ? 'text-ink-soft line-through' : 'text-ink'}">
                    ${isBoss ? '<i class="fa fa-star text-purple-400 mr-1"></i>' : ''}${isElite ? '<i class="fa fa-diamond text-yellow-400 mr-1"></i>' : ''}${enemy.name}
                </div>
                <div class="text-xs text-ink-soft">Lv.${enemy.level || '?'}</div>
                <div class="w-full h-2 bg-paper-3 rounded-full mt-1 overflow-hidden">
                    <div class="h-full rounded-full transition-all ${hpPercent > 50 ? 'bg-green-500' : hpPercent > 25 ? 'bg-yellow-500' : 'bg-red-500'}" style="width:${hpPercent}%"></div>
                </div>
                <div class="text-xs text-ink-soft mt-0.5">${Math.max(0, Math.floor(enemy.hp))}/${enemy.maxHp}</div>
                ${enemy.skills && enemy.skills.length > 0 ? `<div class="text-xs text-purple-300 mt-0.5"><i class="fa fa-bolt"></i> ${enemy.energy || 0}/${enemy.maxEnergy || 0}</div>` : ''}
                ${isSelected && !isDead ? '<div class="text-xs text-green-400 font-bold mt-0.5">▸ 目标</div>' : ''}
            </div>`;
        });

        panel.innerHTML = html;
    }

    /**
     * 更新灵力显示（中频调用）
     */
    updateEnergyDisplay() {
        const player = this.game.persistentState?.player;
        if (!player) return;

        const energyCurrent = player.energy || 0;
        let energyMax = player.maxEnergy || 100;
        // 实际最大灵力含装备加成（getActualStats）；否则能量高于基础上限时顶栏蓝条一直像满的
        if (typeof this.game.getActualStats === 'function') {
            try {
                const actual = this.game.getActualStats() || {};
                if (Number(actual.maxEnergy) > 0) energyMax = Number(actual.maxEnergy);
            } catch (_) { /* 属性未就绪 → 回退基础上限 */ }
        }

        // 更新进度条（主页和人物面板）
        this.updateProgressBar('energy', energyCurrent, energyMax);
        this.updateProgressBar('energy', energyCurrent, energyMax, {
            bar: '-bar-modal',
            display: '-display-modal'
        });
    }

    /**
     * 更新资源显示（低频调用）
     */
    updateResourceDisplay() {
        const resources = this.game.persistentState?.resources;
        if (!resources) return;

        this.updateElement('spirit-stones', Math.floor(resources.spiritStones || 0));
        this.updateElement('herbs', Math.floor(resources.herbs || 0));
        this.updateElement('iron', Math.floor(resources.iron || 0));
        this.updateElement('breakthrough-stones', resources.breakthroughStones || 0);
        this.updateElement('jade', resources.jade || 0);
    }

    /**
     * 更新玩家属性（中频调用）
     */
    updatePlayerStats() {
        if (typeof this.game.getActualStats !== 'function') return;

        const player = this.game.persistentState?.player;
        if (!player) return;

        // ✅ 重要：先清除缓存，再重新计算装备效果
        if (typeof this.game.invalidateEquipmentEffectsCache === 'function') {
            this.game.invalidateEquipmentEffectsCache();
        }

        const stats = this.game.getActualStats();

        // 更新HP（主页/人物面板实际存在的元素）
        const hp = player.hp;
        const maxHp = stats.maxHp;
        this.updateElement('hp-display', `${Math.floor(hp)}/${Math.floor(maxHp)}`);

        // 更新血条
        this.updateProgressBar('hp', hp, maxHp);
        this.updateProgressBar('hp', hp, maxHp, {
            bar: '-bar-modal',
            display: '-display-modal'
        });

        // 更新战力显示并自动检测变化
        if (typeof this.game.calculatePlayerCombatPower === 'function') {
            const combatPower = this.game.calculatePlayerCombatPower();
            this.updateElement('combat-power', combatPower.toLocaleString());
            this.updateElement('combat-power-modal', combatPower.toLocaleString());

            // ✅ 自动显示战力变化
            if (this.lastCombatPower !== null && combatPower !== this.lastCombatPower) {
                const delta = combatPower - this.lastCombatPower;
                if (typeof this.game.showCombatPowerChange === 'function') {
                    this.game.showCombatPowerChange(delta, this.lastCombatPower, combatPower);
                }
            }
            this.lastCombatPower = combatPower;
        }
    }

    /**
     * 更新经验和等级（低频调用）
     */
    updateExpAndLevel() {
        const player = this.game.persistentState?.player;
        if (!player) return;

        // 更新经验值（人物面板使用 *-modal 一组 id；主页没有经验条）
        this.updateElement('exp-modal', Math.floor(player.exp));
        this.updateElement('max-exp-modal', Math.floor(player.maxExp));

        // 更新经验条
        const expBarElement = document.getElementById('exp-bar-modal');
        if (expBarElement) {
            const expPercentage = player.maxExp > 0 ? (player.exp / player.maxExp) * 100 : 0;
            expBarElement.style.width = `${Math.min(expPercentage, 100)}%`;
        }
    }

    /**
     * 更新境界信息（低频调用）
     */
    updateRealmInfo() {
        const player = this.game.persistentState?.player;
        if (!player?.realm || !this.game.metadata?.realmConfig) return;

        const realm = player.realm;
        const realmName = this.game.metadata.realmConfig[realm.currentRealm].name;
        const stageConfig = this.game.metadata.realmConfig[realm.currentRealm].stages[realm.currentStage - 1];
        const stageName = stageConfig.name;

        // 更新导航栏（等级 = 总等级，和人物面板 / 怪物名字牌同一套数字；见 game.getLevelDisplay）
        this.updateElement('nav-realm-name', `${realmName}期`);
        this.updateElement('nav-realm-stage', `· ${stageName}`);
        this.updateElement('nav-realm-level', `（${realm.currentStage}阶 · Lv.${this.game.getLevelDisplay().total}）`);

        // 更新人物面板
        this.updateElement('realm-display', `${realmName}期 · ${stageName}`);
    }

    /**
     * 更新突破按钮 / 需求提示（低频调用）
     * 计算在 game.updateBreakthroughState（唯一真相源）；这里只负责在对应事件后把它调起来。
     */
    updateBreakthroughState() {
        if (typeof this.game.updateBreakthroughState === 'function') {
            this.game.updateBreakthroughState();
        }
    }

    /**
     * 更新VIP信息（低频调用）
     */
    updateVIPInfo() {
        const vipLevel = this.game.persistentState?.vip?.level || 0;
        const vipBadgeElement = document.getElementById('nav-vip-badge');

        if (vipBadgeElement) {
            if (vipLevel > 0 && this.game.vipSystem?.getVIPInfo) {
                const vipInfo = this.game.vipSystem.getVIPInfo();
                vipBadgeElement.textContent = `VIP${vipLevel}·${vipInfo.label}`;
                vipBadgeElement.style.display = 'flex';
            } else {
                vipBadgeElement.style.display = 'none';
            }
        }
    }

    /**
     * 更新战斗日志
     */
    updateBattleLog() {
        // 战斗日志通常已经在 addBattleLog 中更新了
        // 这里可以预留扩展
    }

    // ==================== 通用UI辅助方法 ====================

    /**
     * 更新进度条（核心UI组件）
     */
    updateProgressBar(elementPrefix, current, max, suffixes = { bar: '-bar', display: '-display' }) {
        const percentage = max > 0 ? (current / max) * 100 : 0;

        const barElement = document.getElementById(elementPrefix + suffixes.bar);
        if (barElement) {
            barElement.style.width = `${Math.min(percentage, 100)}%`;
        }

        const displayElement = document.getElementById(elementPrefix + suffixes.display);
        if (displayElement) {
            displayElement.textContent = `${Math.floor(current)}/${Math.floor(max)}`;
        }
    }

    /**
     * 更新DOM元素文本（辅助方法）
     */
    updateElement(elementId, value) {
        const element = document.getElementById(elementId);
        if (element) {
            element.textContent = value;
        }
    }

    /**
     * 更新用户信息显示（用户名）
     */
    updateUserInfo() {
        const currentUserNav = document.getElementById('current-user-nav');
        const survivorName = document.getElementById('survivor-name');

        if (currentUserNav && this.game._user?.username) {
            currentUserNav.textContent = this.game._user.username;
        }
        if (survivorName && this.game._user?.username) {
            survivorName.textContent = this.game._user.username;
        }
    }

    /**
     * 立即强制更新所有UI（不节流，仅用于特殊情况）
     */
    forceUpdateAll() {
        this.updateUserInfo();
        this.updateEnergyDisplay();
        this.updateResourceDisplay();
        this.updatePlayerStats();
        this.updateExpAndLevel();
        this.updateRealmInfo();
        this.updateVIPInfo();
        // 突破按钮 / 需求提示：旧版 updateUI 里的逻辑迁移时漏掉了，
        // 导致按钮永远停留在 HTML 初始的 disabled（满级 + 突破石够也点不了）
        this.updateBreakthroughState();
    }

    /**
     * 清理所有监听器
     */
    destroy() {
        if (!this.eventManager) {
            return;
        }

        // 清理定时器
        if (this.updateTimer) {
            clearTimeout(this.updateTimer);
            this.updateTimer = null;
        }

        // 移除所有监听器
        this.listeners.forEach(({ eventName, callback }) => {
            this.eventManager.off(eventName, callback);
        });

        this.listeners = [];
        this.pendingUpdates.clear();

        if (this.toast) {
            this.toast.destroy();
            this.toast = null;
        }

        console.log('UIManager 已清理');
    }
}

// 导出 - 支持浏览器和Node环境
if (typeof module !== 'undefined' && module.exports) {
    module.exports = UIManager;
} else if (typeof window !== 'undefined') {
    window.UIManager = UIManager;
}
