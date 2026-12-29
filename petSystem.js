// 宠物系统模块 (petSystem.js)
// 宠物管理：创建、激活、战斗、经验/升级

class PetSystem {
    constructor(game) {
        this.game = game;
    }

    // 品质配置
    static QUALITIES = [
        { id: 0, name: '凡品', multiplier: 1.0, color: '#9ca3af' },   // gray
        { id: 1, name: '灵品', multiplier: 1.3, color: '#a78bfa' },   // purple
        { id: 2, name: '仙品', multiplier: 1.7, color: '#fbbf24' },   // gold
        { id: 3, name: '神品', multiplier: 2.2, color: '#f87171' },   // rainbow/red
    ];

    // 品质抽取概率 (凡品60% / 灵品25% / 仙品12% / 神品3%)
    static QUALITY_WEIGHTS = [60, 25, 12, 3];

    /**
     * 初始化（旧存档兼容）
     */
    init() {
        if (!this.game.persistentState.player.pets) {
            this.game.persistentState.player.pets = {
                owned: [],
                activePetId: null
            };
        }
        // 旧存档迁移：补 quality 字段
        const owned = this.game.persistentState.player.pets.owned;
        if (owned) {
            owned.forEach(pet => {
                if (pet.quality === undefined) pet.quality = 0;
            });
        }
        console.log('✅ PetSystem初始化完成');
    }

    // ========== 宠物创建 ==========

    /**
     * 随机抽取品质（加权随机）
     */
    _rollQuality() {
        const weights = PetSystem.QUALITY_WEIGHTS;
        const total = weights.reduce((s, w) => s + w, 0);
        let roll = CombatEngine.rand() * total;
        for (let i = 0; i < weights.length; i++) {
            roll -= weights[i];
            if (roll <= 0) return i;
        }
        return 0;
    }

    /**
     * 从元数据创建宠物实例
     */
    createPetInstance(petTypeId, forceQuality) {
        const petType = this.game.metadata.petTypes?.find(p => p.id === petTypeId);
        if (!petType) {
            console.error(`❌ 宠物类型未找到: ${petTypeId}`);
            return null;
        }

        const quality = forceQuality !== undefined ? forceQuality : this._rollQuality();

        const instance = {
            instanceId: 'pet_' + Date.now() + '_' + Math.floor(CombatEngine.rand() * 10000),
            typeId: petTypeId,
            name: petType.evolutionStages[0],
            quality: quality,
            level: 1,
            exp: 0,
            maxExp: this._calcMaxExp(1)
        };

        return instance;
    }

    /**
     * 计算宠物当前属性
     */
    getPetStats(petInstance) {
        const petType = this.game.metadata.petTypes?.find(p => p.id === petInstance.typeId);
        if (!petType) return { hp: 100, attack: 10, defense: 5, speed: 8, critRate: 5, critDamage: 1.5 };

        const level = petInstance.level || 1;
        const base = petType.baseStats;
        const growth = petType.growthPerLevel;

        // 品质加成
        const quality = petInstance.quality || 0;
        const qualityMultiplier = PetSystem.QUALITIES[quality]?.multiplier || 1.0;

        return {
            hp: Math.floor((base.hp + (level - 1) * growth.hp) * qualityMultiplier),
            attack: Math.floor((base.attack + (level - 1) * growth.attack) * qualityMultiplier),
            defense: Math.floor((base.defense + (level - 1) * growth.defense) * qualityMultiplier),
            speed: Math.floor((base.speed + (level - 1) * growth.speed) * qualityMultiplier),
            critRate: (base.critRate + (level - 1) * growth.critRate) * qualityMultiplier,
            critDamage: petType.critDamage || 1.5
        };
    }

    /**
     * 获取宠物进化阶段显示名
     */
    getEvolutionStage(petInstance) {
        const petType = this.game.metadata.petTypes?.find(p => p.id === petInstance.typeId);
        if (!petType) return petInstance.name;

        let stage = 0;
        for (let i = petType.evolveLevels.length - 1; i >= 0; i--) {
            if (petInstance.level >= petType.evolveLevels[i]) {
                stage = i;
                break;
            }
        }
        return petType.evolutionStages[stage] || petType.evolutionStages[0];
    }

    // ========== 宠物管理 ==========

    /**
     * 获取当前激活的宠物实例
     */
    getActivePet() {
        const pets = this.game.persistentState.player.pets;
        if (!pets || !pets.owned || pets.owned.length === 0) return null;

        // 如果没有设置出战宠物，自动选第一只
        if (!pets.activePetId && pets.owned.length > 0) {
            pets.activePetId = pets.owned[0].instanceId;
        }

        return pets.owned.find(p => p.instanceId === pets.activePetId) || null;
    }

    /**
     * 设置出战宠物
     */
    setActivePet(instanceId) {
        this.game.persistentState.player.pets.activePetId = instanceId;
        this.game.saveGameState();
    }

    /**
     * 添加宠物到拥有列表
     */
    addPet(petInstance) {
        if (!petInstance) return;
        this.game.persistentState.player.pets.owned.push(petInstance);
        // 记录到图鉴
        if (this.game.collectionSystem) {
            this.game.collectionSystem.recordPet(petInstance);
        }
        this.game.saveGameState();
    }

    /**
     * 放生宠物 — 回收灵石（品质×等级×10）+ 突破石（品质×2）
     */
    releasePet(instanceId) {
        const pets = this.game.persistentState.player.pets;
        const index = pets.owned.findIndex(p => p.instanceId === instanceId);
        if (index === -1) return { success: false, message: '宠物不存在！' };

        const pet = pets.owned[index];
        if (pet.instanceId === pets.activePetId) {
            return { success: false, message: '出战宠物不能放生，请先休息！' };
        }

        // 计算回收资源
        const qualityMultiplier = PetSystem.QUALITIES[pet.quality || 0]?.multiplier || 1.0;
        const spiritStonesReturn = Math.floor(qualityMultiplier * pet.level * 10);
        const stoneReturn = Math.floor(qualityMultiplier * 2);

        // 发放资源
        if (spiritStonesReturn > 0) {
            this.game.persistentState.resources.spiritStones =
                (this.game.persistentState.resources.spiritStones || 0) + spiritStonesReturn;
        }
        if (stoneReturn > 0) {
            this.game.persistentState.resources.breakthroughStones =
                (this.game.persistentState.resources.breakthroughStones || 0) + stoneReturn;
        }

        // 移除宠物
        pets.owned.splice(index, 1);
        this.game.saveGameState();

        return {
            success: true,
            message: `放生【${pet.name}】，获得灵石+${spiritStonesReturn}，突破石+${stoneReturn}`,
            spiritStones: spiritStonesReturn,
            stones: stoneReturn
        };
    }

    /**
     * 喂食宠物 — 将目标宠物作为狗粮喂给出战宠物
     * 提供的经验 = 目标等级 × 品质倍率 × 30
     */
    feedPetToActive(fodderId) {
        const pets = this.game.persistentState.player.pets;
        const activePet = this.getActivePet();
        if (!activePet) return { success: false, message: '没有出战宠物！' };

        const fodderIndex = pets.owned.findIndex(p => p.instanceId === fodderId);
        if (fodderIndex === -1) return { success: false, message: '狗粮宠物不存在！' };

        const fodder = pets.owned[fodderIndex];
        if (fodder.instanceId === pets.activePetId) {
            return { success: false, message: '不能喂食出战宠物！' };
        }
        if (fodder.instanceId === activePet.instanceId) {
            return { success: false, message: '不能喂食自己！' };
        }

        // 计算经验
        const qualityMultiplier = PetSystem.QUALITIES[fodder.quality || 0]?.multiplier || 1.0;
        const expGain = Math.floor(fodder.level * qualityMultiplier * 30);

        // 移除狗粮
        pets.owned.splice(fodderIndex, 1);

        // 给出战宠物加经验
        this.grantExpToActivePet(expGain);

        return {
            success: true,
            message: `喂食【${fodder.name}】，${activePet.name}获得${expGain}经验！`,
            expGain: expGain
        };
    }

    // ========== 经验/升级 ==========

    /**
     * 给激活的宠物增加经验
     */
    grantExpToActivePet(amount) {
        const pet = this.getActivePet();
        if (!pet) return;

        pet.exp += amount;
        let leveled = false;

        while (pet.exp >= pet.maxExp && pet.level < 100) {
            pet.exp -= pet.maxExp;
            pet.level++;
            pet.maxExp = this._calcMaxExp(pet.level);
            leveled = true;

            // 检查进化
            const newName = this.getEvolutionStage(pet);
            if (newName !== pet.name) {
                this.game.showNotification(`宠物进化！${pet.name} → ${newName}`, 'success');
                pet.name = newName;
            }
        }

        if (leveled) {
            const stats = this.getPetStats(pet);
            this.game.addBattleLog(`宠物【${pet.name}】升级到 Lv.${pet.level}！HP:${stats.hp} 攻击:${stats.attack}`);
        }

        this.game.saveGameState();
    }

    _calcMaxExp(level) {
        return Math.floor(50 + level * 30 + level * level * 2);
    }

    // ========== 战斗集成 ==========

    /**
     * 构建战斗数据对象（给 transientState.pets）
     */
    buildBattlePet(petInstance) {
        const stats = this.getPetStats(petInstance);
        const petType = this.game.metadata.petTypes?.find(p => p.id === petInstance.typeId);
        const qualityInfo = PetSystem.QUALITIES[petInstance.quality || 0];

        return {
            id: petInstance.instanceId,
            typeId: petInstance.typeId,
            name: petInstance.name,
            qualityName: qualityInfo?.name || '凡品',
            qualityColor: qualityInfo?.color || '#9ca3af',
            quality: petInstance.quality || 0,
            type: petType?.type || '兽',
            hp: stats.hp,
            maxHp: stats.hp,
            attack: stats.attack,
            defense: stats.defense,
            speed: stats.speed,
            criticalRate: stats.critRate,
            critDamage: stats.critDamage,
            skills: [],
            energy: 100,
            maxEnergy: 100,
            level: petInstance.level,
            color: petType?.color || { r: 0.3, g: 0.7, b: 0.4 }
        };
    }

    /**
     * 战斗开始时激活宠物
     */
    activatePetForBattle() {
        const pet = this.getActivePet();
        if (!pet) return;

        const battlePet = this.buildBattlePet(pet);
        this.game.transientState.pets = [battlePet];

        // 创建3D模型
        if (typeof this.game.createPetModel === 'function') {
            this.game.createPetModel(battlePet);
        }

        // 显示血条面板
        const petPanel = document.getElementById('pet-health-panel');
        if (petPanel) petPanel.classList.remove('hidden');

        this.updatePetHealthPanel();
    }

    /**
     * 更新宠物血条DOM
     */
    updatePetHealthPanel() {
        const pets = this.game.transientState.pets;
        if (!pets || pets.length === 0) return;

        const pet = pets[0];
        const qualityInfo = PetSystem.QUALITIES[pet.quality || 0];
        const nameEl = document.getElementById('pet-name');
        const barEl = document.getElementById('pet-hp-bar');
        const textEl = document.getElementById('pet-hp-text');
        const energyBarEl = document.getElementById('pet-energy-bar');
        const energyTextEl = document.getElementById('pet-energy-text');

        if (nameEl) {
            const qualityBadge = `<span style="color:${pet.qualityColor}">${pet.qualityName || '凡品'}</span>`;
            nameEl.innerHTML = `${pet.name} <span class="text-xs">${qualityBadge}</span> Lv.${pet.level || 1}`;
        }
        if (barEl && pet.maxHp > 0) {
            const percent = Math.max(0, (pet.hp / pet.maxHp) * 100);
            barEl.style.width = percent + '%';
            // 颜色随HP变化
            if (percent > 50) barEl.className = 'h-full bg-green-500 transition-all duration-300';
            else if (percent > 25) barEl.className = 'h-full bg-yellow-500 transition-all duration-300';
            else barEl.className = 'h-full bg-red-500 transition-all duration-300';
        }
        if (textEl) textEl.textContent = `${Math.max(0, Math.floor(pet.hp))}/${pet.maxHp}`;

        // 能量条
        if (energyBarEl && pet.maxEnergy > 0) {
            const ep = Math.max(0, (pet.energy / pet.maxEnergy) * 100);
            energyBarEl.style.width = ep + '%';
        }
        if (energyTextEl) energyTextEl.textContent = `${Math.floor(pet.energy || 0)}/${pet.maxEnergy || 100}`;

        // 宠物死亡时
        const petPanel = document.getElementById('pet-health-panel');
        if (petPanel && pet.hp <= 0) {
            nameEl.textContent = `${pet.name} (已倒下)`;
        }
    }

    /**
     * 战斗结束时清理
     */
    deactivatePet() {
        this.game.transientState.pets = [];
        // Stop bone animations
        if (this.game.battleScene?.petAnimationGroups) {
            this.game.battleScene.petAnimationGroups.forEach(ag => ag.stop());
            this.game.battleScene.petAnimationGroups = null;
        }
        if (this.game.battleScene) {
            this.game.battleScene.petSkeleton = null;
        }
        const petPanel = document.getElementById('pet-health-panel');
        if (petPanel) petPanel.classList.add('hidden');
    }

    // ========== 2D 预览（PixiJS；替换原 Babylon 的 ModelPreview） ==========

    _ensurePreview() {
        if (!this._preview) {
            this._preview = new PetPreview2D();
            this._preview.init('pet-preview-canvas');
        }
    }

    showPetPreview(petInstance) {
        if (!petInstance) return;
        this._ensurePreview();

        const petType = this.game.metadata.petTypes?.find(t => t.id === petInstance.typeId);
        const quality = petInstance.quality || 0;
        const color = petType?.color || { r: 0.3, g: 0.7, b: 0.4 };

        // 记录当前选中的灵兽
        this._previewPetId = petInstance.instanceId;

        // 立绘按进化阶段取（evolveLevels = [1, 10, 30] → 1 / 2 / 3 形态）；没有立绘时预览器用品质色光团兜底
        this._preview.show({
            typeId: petInstance.typeId,
            level: petInstance.level,
            evolveLevels: petType?.evolveLevels,
            quality: quality,
            color: color
        });

        // 更新标签
        const label = document.getElementById('pet-preview-label');
        const qualityInfo = PetSystem.QUALITIES[quality];
        if (label) {
            const q = PetSystem.QUALITIES[petInstance.quality || 0];
            label.innerHTML = `<span class="q-pet-q q-pet-q${petInstance.quality || 0}">${q.name}</span> <span class="text-ink font-bold">${petInstance.name}</span> Lv.${petInstance.level}`;
        }

        // 刷新面板高亮
        this._updateCardHighlight();
    }

    _updateCardHighlight() {
        const cards = document.querySelectorAll('.pet-card');
        cards.forEach(card => {
            // 只切语义 class（选中 = 预览中的那张卡）
            card.classList.toggle('q-pet-card-selected', card.dataset.petId === this._previewPetId);
        });
    }

    disposePetPreview() {
        if (this._preview) {
            this._preview.dispose();
            this._preview = null;
        }
        this._previewPetId = null;
    }

    // ========== 宠物管理UI ==========

    /**
     * 渲染宠物管理面板
     */
    renderPetManagementPanel() {
        const pets = this.game.persistentState.player.pets;
        const container = document.getElementById('pet-management-content');
        if (!container) return;

        if (!pets.owned || pets.owned.length === 0) {
            container.innerHTML = '<p class="text-ink-soft text-sm text-center py-4">还没有灵兽，通过主线任务或灵石商店获取</p>';
            if (this._preview) this._preview.clear();
            return;
        }

        // 2D 预览区域（PixiJS）：canvas 每次都重建，预览器用 attach() 换到新 canvas 上（app 复用逻辑在 PetPreview2D 里）
        // 舞台底色 / 描边走 .q-pet-preview（和地图 / 战斗的 Q 版国风同色系；立绘是粗描边平涂，纯纸白底托不住）
        let html = `<div id="pet-preview-container" class="q-pet-preview w-full h-48 mb-3">
            <canvas id="pet-preview-canvas" class="w-full h-full"></canvas>
            <div id="pet-preview-label" class="q-pet-preview-label"></div>
        </div>`;

        html += '<div class="flex flex-col gap-2">';
        pets.owned.forEach(pet => {
            const stats = this.getPetStats(pet);
            const isActive = pet.instanceId === pets.activePetId;
            const petType = this.game.metadata.petTypes?.find(t => t.id === pet.typeId);
            const qualityInfo = PetSystem.QUALITIES[pet.quality || 0];

            html += `
            <div class="pet-card q-pet-card${isActive ? ' q-pet-card-active' : ''}"
                 data-pet-id="${pet.instanceId}">
                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="q-pet-name">${pet.name}</span>
                        <span class="q-pet-q q-pet-q${pet.quality || 0}">${qualityInfo.name}</span>
                        <span class="text-xs text-ink-soft">Lv.${pet.level}</span>
                        ${isActive ? '<span class="q-tag q-tag-green">出战中</span>' : ''}
                    </div>
                    <div class="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span class="q-pet-stat"><i class="fa fa-heart-pulse text-danger"></i><b>${stats.hp}</b></span>
                        <span class="q-pet-stat"><i class="fa fa-bolt text-warning"></i><b>${stats.attack}</b></span>
                        <span class="q-pet-stat"><i class="fa fa-shield-halved text-primary"></i><b>${stats.defense}</b></span>
                        <span class="q-pet-stat"><i class="fa fa-wind text-spirit"></i><b>${stats.speed}</b></span>
                        <span class="q-pet-stat">暴击 <b>${stats.critRate.toFixed(1)}%</b></span>
                    </div>
                    <div class="flex items-center gap-2 mt-1.5">
                        <div class="q-progress flex-1"><div class="q-progress-fill" style="--w: ${pet.maxExp > 0 ? (pet.exp / pet.maxExp * 100) : 0}%"></div></div>
                        <span class="text-xs text-ink-soft tabular-nums">EXP ${pet.exp}/${pet.maxExp}</span>
                    </div>
                </div>
                <div class="flex gap-1 shrink-0">
                    ${isActive
                        ? `<button class="q-btn q-btn-sm" data-action="rest" data-pet-id="${pet.instanceId}">休息</button>`
                        : `<button class="q-btn q-btn-sm q-btn-primary" data-action="active" data-pet-id="${pet.instanceId}">出战</button>
                           <button class="q-btn q-btn-sm" data-action="feed" data-pet-id="${pet.instanceId}">喂食</button>
                           <button class="q-btn q-btn-sm q-btn-danger" data-action="release" data-pet-id="${pet.instanceId}">放生</button>`
                    }
                </div>
            </div>`;
        });
        html += '</div>';
        container.innerHTML = html;

        // 初始化 2D 预览并自动展示出战灵兽
        // 面板 innerHTML 刚重建：canvas 是新节点，预览器要 attach 到新 canvas（否则 app 还绑在脱离 DOM 的旧 canvas 上 → 预览空白）
        this._ensurePreview();
        this._preview.attach('pet-preview-canvas');
        const activePet = pets.owned.find(p => p.instanceId === pets.activePetId);
        if (activePet) {
            // 使用 rAF 确保canvas已完成布局
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    this.showPetPreview(activePet);
                });
            });
        } else {
            this._preview.clear();
            const label = document.getElementById('pet-preview-label');
            if (label) label.textContent = '点击灵兽卡片预览';
        }
    }

    /**
     * 处理喂食操作（带确认）
     */
    _handleFeed(fodderId) {
        const pets = this.game.persistentState.player.pets;
        const activePet = this.getActivePet();
        const fodder = pets.owned.find(p => p.instanceId === fodderId);
        if (!activePet || !fodder) return;

        const qualityMultiplier = PetSystem.QUALITIES[fodder.quality || 0]?.multiplier || 1.0;
        const expGain = Math.floor(fodder.level * qualityMultiplier * 30);
        const qualityName = PetSystem.QUALITIES[fodder.quality || 0]?.name || '凡品';

        // Q 版确认框（替代原生 confirm；\n 在弹窗里按行显示）
        return this._confirm('喂食灵兽',
            `确认将【${qualityName} ${fodder.name}】Lv.${fodder.level} 喂给【${activePet.name}】？\n预计获得 ${expGain} 经验`,
            { confirmText: '喂食' }).then((confirmed) => {
            if (!confirmed) return;
            const result = this.feedPetToActive(fodderId);
            this._notifyResult(result);
            this.renderPetManagementPanel();
        });
    }

    /**
     * 处理放生操作（带确认）
     */
    _handleRelease(instanceId) {
        const pets = this.game.persistentState.player.pets;
        const pet = pets.owned.find(p => p.instanceId === instanceId);
        if (!pet) return;

        const qualityMultiplier = PetSystem.QUALITIES[pet.quality || 0]?.multiplier || 1.0;
        const spiritStonesReturn = Math.floor(qualityMultiplier * pet.level * 10);
        const stoneReturn = Math.floor(qualityMultiplier * 2);
        const qualityName = PetSystem.QUALITIES[pet.quality || 0]?.name || '凡品';

        return this._confirm('放生灵兽',
            `确认放生【${qualityName} ${pet.name}】Lv.${pet.level}？\n回收：灵石+${spiritStonesReturn}，突破石+${stoneReturn}`,
            { danger: true, confirmText: '放生' }).then((confirmed) => {
            if (!confirmed) return;
            const result = this.releasePet(instanceId);
            this._notifyResult(result);
            this.renderPetManagementPanel();
        });
    }

    /** 确认框：宿主有 showConfirmModal（浏览器）→ Q 版弹窗；没有（单测 / 无 UI）→ 直接放行 */
    _confirm(title, message, opts) {
        return this.game?.showConfirmModal ? this.game.showConfirmModal(title, message, opts) : Promise.resolve(true);
    }

    _notifyResult(result) {
        this.game.showNotification?.(result.message, result.success ? 'success' : 'error');
    }
}

// 挂载到全局（浏览器环境）
if (typeof window !== 'undefined') {
    window.PetSystem = PetSystem;
}

// 导出（Node/Vitest 环境）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { PetSystem };
}
