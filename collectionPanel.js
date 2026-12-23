// 图鉴面板渲染模块 (collectionPanel.js)
// 从 game.js 的 renderCollection / renderEnemyCollection / renderEquipmentCollection / renderPetCollection 抽出。
// 原则：JS 只写内容 + data-* + 语义 class（active / -on / -done）；视觉在 index.html 的 .q-* 词汇里。
// 子 tab 点击由 game.js 在 #collection-subtabs 上事件委托（data-realm / data-rarity）。

class CollectionPanel {
    constructor(game) {
        this.game = game;
    }

    /** 入口：tab = 'enemy' | 'equipment' | 'pet' */
    render(tab, realmIdx = 0, rarityIdx = 0) {
        const content = document.getElementById('collection-content');
        if (!content) return;

        this._toggleMainTabs(tab);
        this._renderTotal();

        const subtabs = document.getElementById('collection-subtabs');
        if (tab === 'enemy') this.renderEnemy(content, subtabs, realmIdx);
        else if (tab === 'pet') this.renderPet(content, subtabs);
        else this.renderEquipment(content, subtabs, realmIdx, rarityIdx);
    }

    _toggleMainTabs(tab) {
        const tabs = { enemy: 'collection-enemy-tab', equipment: 'collection-equip-tab', pet: 'collection-pet-tab' };
        for (const [name, id] of Object.entries(tabs)) {
            const btn = document.getElementById(id);
            if (btn) btn.classList.toggle('active', name === tab);
        }
    }

    _renderTotal() {
        const cs = this.game.collectionSystem;
        const totalEl = document.getElementById('collection-total');
        if (!totalEl || !cs) return;
        const parts = [cs.getEnemyProgress(), cs.getEquipmentProgress(), cs.getPetProgress()];
        const unlocked = parts.reduce((s, p) => s + p.unlocked, 0);
        const total = parts.reduce((s, p) => s + p.total, 0);
        const pct = total > 0 ? (unlocked / total * 100).toFixed(1) : '0';
        totalEl.textContent = `已解锁 ${unlocked}/${total} (${pct}%)`;
    }

    /** 子 tab 按钮（境界 / 副本 / 品质）；extraClass = 品质语义色 */
    _subtab(label, attrs, active, extraClass = '') {
        const data = Object.entries(attrs).map(([k, v]) => `data-${k}="${v}"`).join(' ');
        return `<button class="q-tab${active ? ' active' : ''}${active && extraClass ? ' ' + extraClass : ''}" ${data}>${label}</button>`;
    }

    /** 分组头：标题 + 进度 + 奖励徽章 */
    _groupHead(title, unlocked, total, done, pending = '') {
        return `
            <div class="flex items-center justify-between gap-2 mb-1">
                <span class="q-cg-title">${title} <span class="text-ink-soft font-normal">(${unlocked}/${total})</span></span>
                ${this._rewardBadge(done, unlocked === total && total > 0, pending)}
            </div>`;
    }

    /**
     * 奖励徽章（敌人 / 装备 / 灵兽三处共用）
     * @param {boolean} rewarded 已领
     * @param {boolean} allComplete 全解锁（可领）
     * @param {string}   [pending] 未达成时的完整奖励说明（放 title；badge 文案取第一段）
     */
    _rewardBadge(rewarded, allComplete, pending = '') {
        if (rewarded) return '<span class="q-tag q-tag-green"><i class="fa fa-check mr-1"></i>奖励已领</span>';
        if (allComplete) return '<span class="q-tag q-tag-yellow"><i class="fa fa-gift mr-1"></i>可领取</span>';
        if (!pending) return '';
        const safe = String(pending).replace(/"/g, '');
        return `<span class="q-tag q-tag-ink" title="全解锁奖励：${safe}"><i class="fa fa-gift mr-1"></i>${safe.split(/[，,]/)[0]}</span>`;
    }

    /** 进度条行（.q-progress + --w 变量）；rarity = 品质名（white / blue / …），驱动 .q-rarity-fill 的语义色 */
    _progressRow(unlocked, total, rarity = '') {
        const pct = total > 0 ? (unlocked / total * 100) : 0;
        return `<div class="q-progress mb-1"><div class="q-rarity-fill${rarity ? ' q-rarity-' + rarity : ''}" style="--w: ${pct}%"></div></div>`;
    }

    // ==================== 敌人图鉴 ====================

    renderEnemy(container, subtabsContainer, selectedRealmIdx = 0) {
        const cs = this.game.collectionSystem;
        const collection = this.game.persistentState.collection;
        const realmConfig = this.game.metadata.realmConfig || [];
        const categories = cs.getEnemyCategories();
        const mapCategories = categories.filter(c => c.realm >= 0);
        const dungeonCategories = categories.filter(c => c.realm < 0);
        const dungeonIdx = realmConfig.length;   // 副本 tab 在最后一个

        // 按境界分组（地图）
        const byRealm = {};
        for (const cat of mapCategories) {
            if (!byRealm[cat.realm]) byRealm[cat.realm] = { name: cat.realmName, maps: [] };
            byRealm[cat.realm].maps.push(cat);
        }
        const count = (cats) => cats.reduce((s, c) => s + c.enemyKeys.filter(k => collection.enemies.includes(k)).length, 0);
        const totalOf = (cats) => cats.reduce((s, c) => s + c.enemyKeys.length, 0);

        if (subtabsContainer) {
            let html = '<div class="flex flex-wrap gap-1.5">';
            for (let i = 0; i < realmConfig.length; i++) {
                const cats = byRealm[i]?.maps || [];
                html += this._subtab(`${realmConfig[i].name}境 (${count(cats)}/${totalOf(cats)})`, { realm: i }, i === selectedRealmIdx);
            }
            html += this._subtab(`副本 (${count(dungeonCategories)}/${totalOf(dungeonCategories)})`, { realm: dungeonIdx }, selectedRealmIdx === dungeonIdx);
            subtabsContainer.innerHTML = html + '</div>';
        }

        const cats = selectedRealmIdx === dungeonIdx ? dungeonCategories : (byRealm[selectedRealmIdx]?.maps || []);
        const emptyMsg = selectedRealmIdx === dungeonIdx ? '暂无副本数据' : '该境界暂无地图';
        container.innerHTML = cats.length
            ? `<div class="flex flex-col gap-3">${cats.map(cat => this._enemyGroup(cat, collection)).join('')}</div>`
            : `<div class="text-center text-ink-soft py-8 text-sm">${emptyMsg}</div>`;
    }

    /**
     * 图鉴 key → 立绘 URL。key 是怪物中文名（`baseName = enemyType.name`）：普通 `xxx` / 精英 `xxx_elite` / Boss `BOSSxxx`；
     * ENEMY_ART 以 `enemyTypes[].id` 为键，所以先剥前后缀再按名字查 id。资源表没登记 / 测试环境没挂 QArt → null（调用方回退 FA）
     */
    _enemyArtUrl(key) {
        const name = key.startsWith('BOSS') ? key.slice(4) : key.endsWith('_elite') ? key.slice(0, -6) : key;
        const id = (this.game.metadata.enemyTypes || []).find(e => e.name === name)?.id;
        const enemyUrl = (typeof window !== 'undefined' && window.QArt && window.QArt.enemyUrl) || null;
        return (id && enemyUrl && enemyUrl({ id })) || null;
    }

    /** 一个地图 / 副本的敌人格子组 */
    _enemyGroup(cat, collection) {
        const unlocked = cat.enemyKeys.filter(k => collection.enemies.includes(k)).length;
        const total = cat.enemyKeys.length;
        const rewarded = collection.rewardedCategories.includes(`enemy_${cat.mapId}`);
        const cells = cat.enemyKeys.map(key => {
            const on = collection.enemies.includes(key);
            // 标签带变体前缀（「精英xxx」/「BOSSxxx」），和战斗里看到的名字一致；
            // 2026-12-19 图鉴改成「按实际可生成集合」后每个怪的格数不同（左段怪只有普通+精英、右段怪只有普通+BOSS），
            // 剥掉后缀会让精英格和普通格同名同图，玩家分不清哪格是哪格。
            let name = key, artName = key, fallback = 'fa-user';
            if (key.startsWith('BOSS')) { fallback = 'fa-crown'; artName = key.slice(4); }
            else if (key.endsWith('_elite')) { fallback = 'fa-star'; name = '精英' + key.slice(0, -6); artName = key.slice(0, -6); }
            // 立绘：有图用图（未解锁的由 CSS 剪影，不露脸）；没图 → 回退 FA
            const art = this._enemyArtUrl(key);
            const icon = art
                ? `<img class="q-cg-img" src="${art}" alt="${artName}" loading="lazy">`
                : `<i class="fa ${fallback}"></i>`;
            return `<div class="q-cg-cell${on ? ' q-cg-on' : ' q-cg-cell-off'}" title="${name}${on ? '' : '（未解锁）'}">
                        <div class="q-cg-icon">${icon}</div><span>${name}</span></div>`;
        }).join('');
        return `<div class="q-cg-group${unlocked === total && total > 0 ? ' q-cg-group-done' : ''}">
            ${this._groupHead(cat.name, unlocked, total, rewarded, this._enemyRewardDesc())}
            <div class="q-cg-grid">${cells}</div>
        </div>`;
    }

    /** 敌人图鉴奖励文案：从 collectionSystem 取单一来源（旧版 UI 手写的资源和实际发放不一致） */
    _enemyRewardDesc() {
        const CS = this.game.collectionSystem?.constructor;
        return (CS && typeof CS.describeEnemyReward === 'function') ? CS.describeEnemyReward() : '全解锁奖励';
    }

    // ==================== 装备图鉴 ====================

    renderEquipment(container, subtabsContainer, selectedRealmIdx = 0, selectedRarityIdx = 0) {
        const cs = this.game.collectionSystem;
        const collection = this.game.persistentState.collection;
        const md = this.game.metadata;
        const realmConfig = md.realmConfig || [];
        const rarities = md.equipmentRarities || [];
        const currentRarity = rarities[selectedRarityIdx];

        if (subtabsContainer) {
            let html = '<div class="flex flex-col gap-1.5">';
            html += '<div class="flex flex-wrap gap-1.5">';
            for (let i = 0; i < realmConfig.length; i++) {
                html += this._subtab(`${realmConfig[i].name}境`, { realm: i, rarity: selectedRarityIdx }, i === selectedRealmIdx);
            }
            html += '</div><div class="flex flex-wrap gap-1.5">';
            for (let i = 0; i < rarities.length; i++) {
                html += this._subtab(rarities[i].displayName, { realm: selectedRealmIdx, rarity: i }, i === selectedRarityIdx, `q-rarity-${rarities[i].name}`);
            }
            subtabsContainer.innerHTML = html + '</div></div>';
        }

        if (!currentRarity) {
            container.innerHTML = '<div class="text-center text-ink-soft py-8 text-sm">无数据</div>';
            return;
        }

        const category = cs.getEquipmentCategories().find(c => c.realmIdx === selectedRealmIdx && c.rarity.name === currentRarity.name);
        const equipKeys = category?.equipKeys || [];
        const unlocked = equipKeys.filter(k => collection.equipmentTypes.includes(k)).length;
        const total = equipKeys.length;
        const rewarded = collection.rewardedCategories.includes(`equipment_${selectedRealmIdx}_${currentRarity.name}`);

        let html = `<div class="mb-3">
            <div class="flex items-center justify-between gap-2 mb-1">
                <span class="text-sm font-bold text-ink">${realmConfig[selectedRealmIdx]?.name || ''}境 · ${currentRarity.displayName}品质 <span class="text-ink-soft font-normal">(${unlocked}/${total})</span></span>
                ${this._rewardBadge(rewarded, unlocked === total && total > 0, `保底${currentRarity.displayName}装备箱×1`)}
            </div>
            ${this._progressRow(unlocked, total, currentRarity.name)}
        </div>`;

        html += '<div class="flex flex-col gap-2">';
        for (const template of (md.equipmentTemplates || [])) {
            const suffixes = Array.isArray(template.nameSuffixes[0]) ? template.nameSuffixes[selectedRealmIdx] : template.nameSuffixes;
            if (!suffixes) continue;
            const slot = (md.equipmentSlotConfig || {})[template.type] || {};
            // 槽位图标：分境界变体（imagesByRealm[idx]）优先，图没出全时 onerror 回退 slot.image 单图；mock metadata 没带 → 回退 FA
            const realmImg = Array.isArray(slot.imagesByRealm) ? slot.imagesByRealm[selectedRealmIdx] : '';
            const slotIcon = realmImg
                ? `<img class="q-cg-slot-img" src="${realmImg}" alt="" loading="lazy" onerror="this.src='${slot.image || ''}'">`
                : (slot.image
                    ? `<img class="q-cg-slot-img" src="${slot.image}" alt="" loading="lazy">`
                    : `<i class="fa ${slot.fallbackIcon || 'fa-box'} text-ink-soft"></i>`);
            const cells = suffixes.map(suffix => {
                const on = collection.equipmentTypes.includes(`${selectedRealmIdx}_${template.type}_${currentRarity.name}_${suffix}`);
                return `<div class="q-cg-cell${on ? ' q-cg-on' : ''}" title="${suffix}${on ? '' : '（未解锁）'}"><span>${suffix}</span></div>`;
            }).join('');
            html += `<div class="q-cg-sub">
                <div class="q-cg-sub-name mb-1.5">${slotIcon} ${slot.name || template.type}</div>
                <div class="q-cg-grid">${cells}</div>
            </div>`;
        }
        container.innerHTML = html + '</div>';
    }

    // ==================== 灵兽图鉴 ====================

    renderPet(container, subtabsContainer) {
        const collection = this.game.persistentState.collection;
        const petTypes = this.game.metadata.petTypes || [];
        const qualities = (typeof PetSystem !== 'undefined' ? PetSystem.QUALITIES : []);
        if (subtabsContainer) subtabsContainer.innerHTML = '';

        const progress = this.game.collectionSystem.getPetProgress();
        let html = `<div class="mb-3">
            <div class="text-sm font-bold text-ink mb-1">灵兽图鉴 <span class="text-ink-soft font-normal">(${progress.unlocked}/${progress.total})</span></div>
            ${this._progressRow(progress.unlocked, progress.total)}
            <div class="text-xs text-ink-soft mt-1.5">收集同一灵兽的全部品质可获得仙玉+200、突破石+10</div>
        </div>`;

        html += '<div class="flex flex-col gap-2">';
        for (const petType of petTypes) {
            const allCollected = [0, 1, 2, 3].every(q => collection.pets.includes(`${petType.id}_${q}`));
            const rewarded = collection.rewardedCategories.includes(`pet_all_${petType.id}`);
            const cells = [0, 1, 2, 3].map(q => {
                const on = collection.pets.includes(`${petType.id}_${q}`);
                const qi = qualities[q] || { name: `品质${q}`, multiplier: 1 };
                return `<div class="q-cg-cell${on ? ' q-cg-on' : ''}">
                            <span class="q-pet-q q-pet-q${q}">${qi.name}</span>
                            <span class="text-[11px] mt-0.5">${qi.multiplier}x</span>
                            <span class="text-[11px]">${on ? '已获得' : '???'}</span>
                        </div>`;
            }).join('');
            html += `<div class="q-cg-group${allCollected ? ' q-cg-group-done' : ''}">
                ${this._groupHead(petType.name, [0, 1, 2, 3].filter(q => collection.pets.includes(`${petType.id}_${q}`)).length, 4, rewarded)}
                <div class="q-cg-grid q-cg-grid-4">${cells}</div>
            </div>`;
        }
        container.innerHTML = html + '</div>';
    }
}

// 导出 - 支持浏览器和Node环境
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CollectionPanel;
} else if (typeof window !== 'undefined') {
    window.CollectionPanel = CollectionPanel;
}
