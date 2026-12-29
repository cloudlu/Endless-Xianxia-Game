// 游戏核心数据结构和状态管理
class EndlessCultivationGame {
    // ========== 药水 Q 版图标（背包 / 商店共用一份）==========
    static POTION_IMAGES = {
        health_potion: 'Images/qstyle/potion-health-cut.webp',
        energy_potion: 'Images/qstyle/potion-energy-cut.webp',
        attack_potion: 'Images/qstyle/potion-attack-cut.webp',
        defense_potion: 'Images/qstyle/potion-defense-cut.webp',
        speed_potion: 'Images/qstyle/potion-speed-cut.webp',
        luck_potion: 'Images/qstyle/potion-luck-cut.webp'
    };

    // ========== 战力系统配置 ==========
    // 战力基数（调大此值可整体放大战力数字，提升爽感）
    static COMBAT_POWER_BASE = 100;

    // 战力权重配置（平坦属性）
    static COMBAT_POWER_WEIGHTS = {
        attack: 3.0,
        defense: 2.0,
        hp: 0.15,
        speed: 1.0,
        luck: 0.5,
        critDamage: 0.5  // 暴击伤害值权重（v2.3新增）
    };

    // 设置面板允许的 voiceMode（S2 技能语音，battle-presentation.md §四.2）；_ensureAudioSettings / setAudioSetting 用
    static AUDIO_VOICE_MODES = new Set(['off', 'tts', 'clip', 'both']);

    // 百分比属性权重（只计算超出基础值的部分）
    // 注意：stats使用小数格式（0.05表示5%），权重相应调整为原来的100倍
    static COMBAT_POWER_PCT_WEIGHTS = {
        criticalRate: 2500,
        dodgeRate: 2500,
        accuracy: 2000,
        tenacity: 1500
    };

    // 百分比属性基础值（低于此部分不计入战力）
    // 注意：使用小数格式（0.05表示5%），与getActualStats()返回格式一致
    static COMBAT_POWER_PCT_BASELINE = {
        criticalRate: 0.05,  // 5%
        dodgeRate: 0.05,     // 5%
        accuracy: 1.0,       // 100%
        tenacity: 0
    };

    // ========== 属性封顶配置（防膨胀）==========
    // 百分比类属性的上限，避免装备+境界+VIP+buff 叠加突破平衡（如 100%+ 暴击/闪避）。
    // 调整这些值即可独立调节平衡上限，互不牵连。0/undefined 表示不封顶。
    static STAT_CAPS = {
        criticalRate: 0.75,  // 暴击率 ≤ 75%（不保证必暴）
        dodgeRate: 0.50,     // 闪避率 ≤ 50%（不破坏近战体感）
        accuracy: 0.95,      // 命中率 ≤ 95%（与 hitChance 上限对齐）
        tenacity: 0.60,      // 暴击减免 ≤ 60%
        critDamage: 150      // 暴击伤害加成 ≤ 150 → 暴击倍率 ≤ 3.0（防止装备堆叠失控）
    };

    /** 逃跑消耗的灵力（与一次技能同价；不足时不能逃） */
    static FLEE_ENERGY_COST = 10;

    /** buff 药水增益持续回合数（2026-12-29 用户定案「回合制生效」：attack/defense/speed 用；luck=整场不受此限） */
    static POTION_BUFF_TURNS = 5;

    /** 对返回的 stats 对象按 STAT_CAPS 封顶（就地修改并返回） */
    static applyStatCaps(stats) {
        if (!stats) return stats;
        for (const [stat, cap] of Object.entries(EndlessCultivationGame.STAT_CAPS)) {
            if (cap !== undefined && cap > 0 && typeof stats[stat] === 'number' && stats[stat] > cap) {
                stats[stat] = cap;
            }
        }
        return stats;
    }

    constructor() {
        // ========== 新架构：数据按生命周期分类 ==========

        // 持久化数据 - 需要保存到服务器（不包含 user，user 从服务器获取）
        this.persistentState = {
            player: {},         // 玩家属性（不含资源）
            resources: {        // 统一资源系统 (v2.0清理 - 删除wood/gold)
                spiritStones: 0,
                jade: 0,
                herbs: 0,
                iron: 0,
                breakthroughStones: 0
            },
            currentBackgroundIndex: 0,   // 0 = 宗门（mapBackgrounds[0]），新号出生地
            mapIndexVersion: 2,           // 下标方案 v2（宗门插入后）；缺这个标记的存档会被 SaveMigration 当老档整体 +1
            settings: {},       // 游戏设置
            mainQuest: {},      // 主线任务
            mainStory: {},      // 主线剧情
            dailyQuests: {},    // 每日任务
            vip: {},            // VIP系统
            collection: {}      // 图鉴系统
        };

        // 用户信息 - 内存中保存，不从存档加载
        this._user = {
            userId: null,
            username: null,
            loggedIn: false,
            role: 'player'
        };

        // 临时数据 - 不保存，运行时生成
        this.transientState = {
            enemy: null,        // 当前敌人（单敌人兼容）
            enemies: [],        // 多敌人战斗敌人数组
            pets: [],           // 当前出战宠物
            sceneMonsters: [],  // 场景怪物
            battle: {           // 战斗状态
                inBattle: false,
                battleLog: [],
                battleMode: 'single',        // 'single' | 'multi'
                selectedTargetIndex: 0       // 多敌人时选中的目标索引
            }
        };

        // 计算属性缓存 - 不保存，运行时计算
        this._computedCache = {
            equipmentEffects: null,
            questCache: null
        };

        // 服务器时间偏移（毫秒）：/api/load、/api/save 成功响应时更新，用于每日刷新对齐
        this._serverTimeOffset = 0;
        // 在线时长计时起点（毫秒）；null = 未登录。_flushPlayTime 把段时长累加进存档统计
        this._playSince = null;

        // 游戏计时器
        this.timers = {
            resourceTimer: null,
            afkTimer: null
        };

        // 初始化装备系统（浏览器环境使用window，Node环境使用require的模块）
        const EquipmentSystemClass = typeof window !== 'undefined' ? window.EquipmentSystem : require('./equipment');
        this.equipmentSystem = new EquipmentSystemClass(this);
        // 装备面板渲染（src/ui/EquipmentPanel.js：从 equipment.js 抽出的 DOM 方法；equipmentSystem 只留纯逻辑）
        const EquipmentPanelClass = typeof window !== 'undefined' ? window.EquipmentPanel : require('./src/ui/EquipmentPanel');
        this.equipmentPanel = EquipmentPanelClass ? new EquipmentPanelClass(this) : null;

        // 初始化境界技能系统
        const RealmSkillSystemClass = typeof window !== 'undefined' ? window.RealmSkillSystem : require('./realmSkillSystem');
        this.realmSkillSystem = new RealmSkillSystemClass(this);

        // 初始化主线任务系统
        const MainQuestSystemClass = typeof window !== 'undefined' ? window.MainQuestSystem : require('./mainQuest');
        this.mainQuestSystem = new MainQuestSystemClass(this);

        // 初始化每日任务系统
        const DailyQuestSystemClass = typeof window !== 'undefined' ? window.DailyQuestSystem : require('./dailyQuest');
        this.dailyQuestSystem = new DailyQuestSystemClass(this);

        // 初始化剧情节拍引擎（环境叙事）
        if (typeof window !== 'undefined' && window.StoryBeatEngine) {
            this.storyBeatEngine = new window.StoryBeatEngine(this);
        }

        // 初始化好感度系统
        if (typeof window !== 'undefined' && window.AffinitySystem) {
            this.affinitySystem = new window.AffinitySystem(this);
        }

        // 初始化VIP系统
        const VIPSystemClass = typeof window !== 'undefined' ? window.VIPSystem : require('./vipSystem').VIPSystem;
        this.vipSystem = new VIPSystemClass(this);

        // 初始化仙玉商店
        const JadeShopClass = typeof window !== 'undefined' ? window.JadeShop : require('./jadeShop').JadeShop;
        this.jadeShop = new JadeShopClass(this);

        // 初始化图鉴系统
        const CollectionSystemClass = typeof window !== 'undefined' ? window.CollectionSystem : require('./collectionSystem').CollectionSystem;
        this.collectionSystem = new CollectionSystemClass(this);
        // 图鉴面板渲染（collectionPanel.js：从 game.js 抽出的 renderCollection 系列）
        const CollectionPanelClass = typeof window !== 'undefined' ? window.CollectionPanel : require('./collectionPanel');
        this.collectionPanel = CollectionPanelClass ? new CollectionPanelClass(this) : null;
        // 装备替换 / 潜力装备确认弹窗（equipmentPrompts.js：从 game.js 抽出的 showEquipReplacePrompt / showEquipUpgradePrompt）
        const EquipmentPromptsClass = typeof window !== 'undefined' ? window.EquipmentPrompts : require('./equipmentPrompts');
        this.equipmentPrompts = EquipmentPromptsClass ? new EquipmentPromptsClass(this) : null;

        // 初始化宠物系统
        const PetSystemClass = typeof window !== 'undefined' ? window.PetSystem : null;
        if (PetSystemClass) {
            this.petSystem = new PetSystemClass(this);
            this.petSystem.init();
        }

        // 初始化音频系统
        const AudioSystemClass = typeof window !== 'undefined' ? window.AudioSystem : require('./audio');
        this.audioSystem = new AudioSystemClass(this);

        // 初始化事件驱动的音频管理器
        const AudioManagerClass = typeof window !== 'undefined' ? window.AudioManager : null;
        if (AudioManagerClass) {
            this.audioManager = new AudioManagerClass(this);
        } else {
            console.warn('AudioManager类未加载，事件驱动音频不可用');
        }

        // 初始化事件驱动的UI管理器
        const UIManagerClass = typeof window !== 'undefined' ? window.UIManager : null;
        if (UIManagerClass) {
            this.uiManager = new UIManagerClass(this);
        } else {
            console.warn('UIManager类未加载，事件驱动UI不可用');
        }

        // 初始化纯函数式战斗引擎
        const CombatEngineClass = typeof window !== 'undefined' ? window.CombatEngine : null;
        const CombatContextBuilderClass = typeof window !== 'undefined' ? window.CombatContextBuilder : null;
        if (CombatEngineClass && CombatContextBuilderClass) {
            this.combatEngine = CombatEngineClass;
            this.combatContextBuilder = CombatContextBuilderClass;
            console.log('✅ 纯函数式战斗引擎已初始化');
        } else {
            console.warn('CombatEngine或CombatContextBuilder类未加载，纯函数式战斗不可用');
        }

        // 初始化自动战斗调度器（纯决策在 AutoBattlePolicy；未加载时包装方法会懒初始化 / 安全跳过）。
        // 速度档先按标准档建——构造时存档未载入，读档后 initAfterLogin 会按存档同步
        const AutoBattleControllerClass = typeof window !== 'undefined' ? window.AutoBattleController : null;
        this.autoBattleController = AutoBattleControllerClass ? new AutoBattleControllerClass(this) : null;

        // 初始化游戏
        this.initGame();
    }

    // ==================== 用户信息 Getter/Setter ====================

    // 兼容性：persistentState.user 指向 _user
    get user() {
        return this._user;
    }

    set user(value) {
        Object.assign(this._user, value);
    }

    // ==================== 计算属性 Getter ====================

    // 获取装备效果（懒加载 + 缓存）
    get equipmentEffects() {
        if (this._computedCache.equipmentEffects) {
            return this._computedCache.equipmentEffects;
        }
        this._computedCache.equipmentEffects = this.equipmentSystem.calculateEquipmentEffects();
        return this._computedCache.equipmentEffects;
    }

    // 清除装备效果缓存（装备变化时调用）
    invalidateEquipmentEffectsCache() {
        this._computedCache.equipmentEffects = null;
    }

    // 初始化游戏
    initGame() {
        // 设置默认选中的装备槽位
        this.selectedRefineSlot = 'weapon';
        
        // 初始化场景壳相关变量（mapScene = 地图 / battleScene = 战斗，互斥）
        this.isMoving = false;
        this.mouseTarget = null;
        
        // 检查保存的登录状态（异步）
        this.loadUserFromSession();
    }
    
    // 登录成功后初始化游戏
    initAfterLogin() {
        console.log('开始初始化登录后系统...');

        // 初始化资源副本系统
        if (typeof DungeonSystem !== 'undefined') {
            this.dungeon = new DungeonSystem(this);
            this.dungeon.initAllDungeonData();
        } else {
            console.error('DungeonSystem未定义，跳过副本系统初始化');
        }

        // 初始化事件驱动的音频管理器
        if (this.audioManager && typeof window !== 'undefined' && window.eventManager) {
            this.audioManager.init(window.eventManager);
            console.log('✅ AudioManager已初始化');
        } else {
            console.warn('⚠️ AudioManager或eventManager未加载，跳过音频管理器初始化');
        }

        // S2 技能名横幅：battle2d-ui.js 加载时 eventManager 还不存在（event-manager-browser.js 是 module）→ 这里绑
        if (typeof this._bindSkillCalloutListener === 'function' && window.eventManager) {
            this._bindSkillCalloutListener(window.eventManager);
        }

        // 初始化事件驱动的UI管理器
        if (this.uiManager && typeof window !== 'undefined' && window.eventManager) {
            this.uiManager.init(window.eventManager);
            console.log('✅ UIManager已初始化');
        } else {
            console.warn('⚠️ UIManager或eventManager未加载，跳过UI管理器初始化');
        }

        // ✅ 重置战斗状态（防止页面刷新后残留战斗状态）
        if (this.transientState.battle) {
            this.transientState.battle.inBattle = false;
            console.log('✅ 重置战斗状态为 false');
        }

        // 登录和加载完成后继续初始化
        this.preloadImages();
        
        // 加载纹理（提前加载，确保地图场景初始化时纹理已准备好）
        this.loadTextures();
        
        // 确保所有装备都有refineLevel属性
            for (const slot in this.persistentState.player.equipment) {
                const item = this.persistentState.player.equipment[slot];
                if (item && item.refineLevel === undefined) {
                    item.refineLevel = 0;
                }
            }

            // 数据迁移：统一背包/消耗品/传送点结构（详见 _normalizePlayerInventory）
            this._normalizePlayerInventory();

            // 初始化地图邻接表
            this.adjacencyMap = this.buildAdjacencyMap(this.getConnections());

            // 初始化图鉴系统（确保数据结构存在）
            this.collectionSystem.init();

            // 计算初始装备效果
            this.equipmentSystem.calculateEquipmentEffects();
        
        // 延迟执行需要map.js的方法
        setTimeout(() => {
            // 当前地图索引兜底（loadGame 已迁移；这里是未登录 / 迁移未执行的兜底），必须先于 generateMiniMap / initMapScene
            if (typeof window !== 'undefined' && window.SaveMigration) {
                window.SaveMigration.ensureMapState(this.persistentState, this.metadata && this.metadata.mapBackgrounds);
            } else if (this.persistentState.currentBackgroundIndex === undefined) {
                this.persistentState.currentBackgroundIndex = 0; // 默认宗门（出生地；SaveMigration 非法值也回退到这里）
                this.persistentState.mapIndexVersion = 2;         // 没有 SaveMigration 时也要打标记，否则下次登录会被当老档 +1
            }

            // 只有在没有保存的场景怪物数据时才生成新的
            if (typeof this.generateMiniMap === 'function') {
                this.generateMiniMap();
            }
            
            // 初始化地图场景（initMapScene 由 qmap.js 提供；逻辑层单独跑时跳过）
            if (typeof this.initMapScene === 'function') {
                this.initMapScene();
            }

            // BGM（2026-12-22）：登录落在野外图 → 直接播该图当前章的章节曲（宗门静默；MapBgm 未加载时跳过）
            if (window.MapBgm) {
                if (!window.mapBgm) window.mapBgm = new MapBgm();
                window.mapBgm.playMap(this);
            }
            
            // 更新 UI 和绑定事件
            this.updateMapBackground(); // 设置初始地图背景
            this._syncSectHud();        // 宗门 / 野外的 HUD 差异（登录时按存档所在图）
            this._applyHudArt();        // HUD 资源胶囊 → Q 版图标（没出图的 FA 原样顶着）
            this._applyDockArt();       // 顶部随身按钮图标 → Q 版图标（同上；qart.js::DOCK_ART 登记一张换一张）
            this.updateCharacterBodyImage();
            this.updateUI();
            this.updateAdminControls(); // 根据用户角色更新管理控制按钮
            this.bindEvents();
            // 从存档恢复自动战斗：同步 dock 按钮状态，已开启则启动调度器（进战斗后由 Policy 判定是否出手）
            this.syncAutoBattleDockButton();
            // 速度档同步（2026-12-28）：存档 intervalMs → 调度器（undefined → 1000 标准档）
            if (this.persistentState.settings?.autoBattleSettings?.intervalMs) {
                this.setAutoBattleInterval(this.persistentState.settings.autoBattleSettings.intervalMs);
            }
            if (this.persistentState.settings?.autoBattleSettings?.enabled) {
                this.startAutoBattle();
            }
            // 渲染VIP充值和仙玉商店UI（价目表异步加载后渲染）
            this.vipSystem.loadRechargeCodes().then(() => {
                this.renderRechargePackages();
            });
            this.renderVIPShopItems();
            // 开始属性恢复（生命/灵力自动恢复）
            this.startStatRegeneration();

            // 初始化主线任务系统
            // 始终验证当前等级的任务是否正确初始化
            if (this.persistentState.mainQuest && this.mainQuestSystem) {
                const mq = this.persistentState.mainQuest;
                const realm = this.persistentState.player.realm?.currentRealm || 0;
                const stage = this.persistentState.player.realm?.currentStage || 1;
                const level = this.persistentState.player.realm?.currentLevel || 1;

                // 检查是否需要重新初始化任务（保留已有进度）
                const hasQuestData = mq.questData && Object.keys(mq.questData).length > 0;

                if (!hasQuestData) {
                    // 无存档数据，初始化新任务
                    mq.questData = {};
                    try {
                        this.mainQuestSystem.initLevelQuests(realm, stage, level);
                        console.log('[主线任务] 初始化新任务 -', realm, '境', stage, '阶', level, '级');
                        // 新号开篇剧情：initMainQuest 里的 triggerStory('{realm}_chapter_start') 只在下面 catch 兜底才走到，
                        // 正常路径从来没播过（2026-12-19 实机发现：出生在宗门、剧情覆盖层没出现）。
                        // 只在「一页都没看过」时播——老存档 / 看过的不重播；storyEngine 自己有 currentScene 守卫
                        const viewed = this.persistentState.mainStory?.viewedScenes;
                        if (this.mainQuestSystem && Array.isArray(viewed) && viewed.length === 0) {
                            this.mainQuestSystem.triggerStory(realm + '_chapter_start');
                        }
                    } catch (e) {
                        console.error('[主线任务] 初始化失败:', e);
                        if (this.mainQuestSystem) {
                            this.mainQuestSystem.initMainQuest(realm);
                        }
                    }
                } else if (mq.currentLevel !== level) {
                    // 玩家等级发生变化，检查旧任务是否全部完成
                    const allCompleted = Object.values(mq.questData).every(q => q.completed);
                    if (allCompleted) {
                        // 旧任务已全部完成，初始化新等级任务
                        mq.questData = {};
                        try {
                            this.mainQuestSystem.initLevelQuests(realm, stage, level);
                            console.debug('[主线任务] 升级后初始化新任务 -', realm, '境', stage, '阶', level, '级');
                        } catch (e) {
                            console.error('[主线任务] 初始化失败:', e);
                        }
                    } else {
                        // 旧任务未完成，保留当前任务进度
                        console.debug('[主线任务] 保留未完成任务 - 当前等级', level, '任务等级', mq.currentLevel);
                        this.mainQuestSystem.updateMainQuestUI();
                    }
                } else {
                    // 同等级，恢复已有进度（任务缓存会在首次访问时自动生成）
                    this.mainQuestSystem.getCurrentLevelQuests();
                    // 2026-12-20 地图重排迁移：SaveMigration.ensureMapProgress 删掉的卡死任务在这里按新目标重建（幂等）
                    this.mainQuestSystem.ensureCurrentQuestState();
                    this.mainQuestSystem.updateMainQuestUI();
                    console.log('[主线任务] 恢复任务进度 -', realm, '境', stage, '阶', level, '级');
                }

                // 检查当前位置是否已满足 visit_map 类型的目标
                const currentMapType = this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex]?.type;
                if (currentMapType && this.mainQuestSystem) {
                    this.mainQuestSystem.trackMainQuestProgress('map_visited', { mapType: currentMapType });
                }

                // 初始化每日任务系统
                if (this.dailyQuestSystem) {
                    this.dailyQuestSystem.initDailyQuests();
                }
            }
        }, 100);
    }
    
    // 从服务器获取游戏元数据
    async fetchGameMetadata() {
        try {
            // 获取token
            const token = localStorage.getItem('cultivationToken');
            if (!token) {
                throw new Error('用户未登录，无法获取游戏数据');
            }
            
            // 确保使用正确的端口和路径
            // cache: no-store —— 元数据随代码更新（图路径 / 商品 image 等字段），浏览器对无 Cache-Control 头的响应会启发式缓存，
            // 刷新后仍拿旧表（玩家 report：宗门建筑标接上图后仍显示 FA 圆钮）；服务端 server.js 也下了 no-store，两头都堵
            const response = await fetch('/api/metadata', {
                cache: 'no-store',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            const data = await response.json();
            
            // 检查响应结构
            if (!data.success || !data.metadata) {
                throw new Error('无效的元数据响应');
            }
            
            const metadata = data.metadata;

            // 保存metadata引用供后续使用
            this.metadata = metadata;

            // 合并剧情数据（从 story-data.js 加载的 window.StoryData）
            if (typeof window !== 'undefined' && window.StoryData?.mainStoryScenes) {
                this.metadata.storyScenes = this.metadata.storyScenes || {};
                this.metadata.storyScenes.scenes = window.StoryData.mainStoryScenes;
            }

            // 启动配置自检：把配置错误前移到启动期可见（report-only，不阻断）
            if (typeof window !== 'undefined' && window.ConfigValidator) {
                try {
                    window.ConfigValidator.validate(this.metadata, window.StoryData);
                } catch (e) { console.error('[ConfigValidator] 自检异常:', e); }
            }

            // 添加辅助方法
            this.metadata.getSkillById = function(skillId) {
                // 从技能树系统中查找技能
                if (this.realmSkills) {
                    for (let skillTree of this.realmSkills) {
                        // 在技能树的等级中查找
                        if (skillTree.levels) {
                            for (let level of skillTree.levels) {
                                // 检查是否匹配技能树ID或技能名称
                                if (skillTree.id === skillId || level.name === skillId) {
                                    return {
                                        ...level,
                                        id: skillTree.id,
                                        treeName: skillTree.name,
                                        type: skillTree.type,
                                        realmRequired: skillTree.realmRequired
                                    };
                                }
                            }
                        }
                    }
                }
                return null;
            };

            // 为所有技能添加 targeting 和 aoe 元数据（基于境界+类型+等级渐进表）
            this._enrichSkillsWithTargeting();

            // 更新游戏状态中的元数据
          
            if (metadata.dropRates) {
                this.metadata.dropRates = metadata.dropRates;
            }

            this.addBattleLog('从服务器加载游戏数据成功！');
        } catch (error) {
            console.error('获取元数据失败:', error);
            throw error;
        }
    }

    // 为所有技能添加 targeting 和 aoe 元数据（基于境界+类型+等级渐进表）
    _enrichSkillsWithTargeting() {
        if (!this.metadata || !this.metadata.realmSkills) return;

        // 攻击技能 AOE 渐进表：[realm][levelIndex] → { targeting, aoe }
        const ATTACK_TARGETING = {
            0: [ // 武者 powerStrike
                { targeting: { side: 'enemy', count: 'single', selection: 'manual' } },
                { targeting: { side: 'enemy', count: 'single', selection: 'manual' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.3 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.5 } },
            ],
            1: [ // 炼气 qiBlade
                { targeting: { side: 'enemy', count: 'single', selection: 'manual' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.3 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.5 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.7 } },
            ],
            2: [ // 筑基 foundationSlash
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.3 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.5 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.7 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
            ],
            3: [ // 金丹 spiritStonesenCore
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.5 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.7 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
            ],
            4: [ // 元婴 infantStrike
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'splash', splashRatio: 0.7 } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
            ],
            5: [ // 化神 deityFist
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
                { targeting: { side: 'enemy', count: 'all' }, aoe: { mode: 'full' } },
            ],
        };

        // 辅助技能覆盖渐进表：defense/recovery/special [realm][levelIndex] → targeting
        const SUPPORT_TARGETING = {
            0: [ // 武者
                { targeting: { side: 'self', count: 'single' } },
                { targeting: { side: 'self', count: 'single' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
            ],
            1: [ // 炼气
                { targeting: { side: 'self', count: 'single' } },
                { targeting: { side: 'self', count: 'single' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
            ],
            2: [ // 筑基
                { targeting: { side: 'self', count: 'single' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
            ],
            3: [ // 金丹
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
            ],
            4: [ // 元婴
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
            ],
            5: [ // 化神
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
                { targeting: { side: 'ally', count: 'all' } },
            ],
        };

        for (const skillTree of this.metadata.realmSkills) {
            const realm = skillTree.realmRequired;
            const type = skillTree.type;

            if (!skillTree.levels) continue;

            for (let i = 0; i < skillTree.levels.length; i++) {
                const level = skillTree.levels[i];

                if (type === 'attack') {
                    const table = ATTACK_TARGETING[realm];
                    if (table && table[i]) {
                        level.targeting = table[i].targeting;
                        if (table[i].aoe) level.aoe = table[i].aoe;
                    }
                } else {
                    // defense, recovery, special
                    const table = SUPPORT_TARGETING[realm];
                    if (table && table[i]) {
                        level.targeting = table[i].targeting;
                    }
                }
            }
        }

        console.log('✅ 技能 targeting/aoe 元数据已注入');
    }

    // 预加载图片
    preloadImages() {
        // 预加载人物形象图片
        const maleCharacter = new Image();
        maleCharacter.src = 'Images/male-character.png';
        
        const femaleCharacter = new Image();
        femaleCharacter.src = 'Images/female-character.png';
        
        const defaultCharacter = new Image();
        defaultCharacter.src = 'Images/default-character.png';
        
        // 预加载装备图片：身上 8 件套按玩家当前境界的变体图（图没出的 404 静默，非阻塞）。
        // 分境界变体方案（方案 B）的运行时配套——境界提升后 updateCharacterEquipmentDisplay 会换新变体，浏览器按需拉取。
        const slotConfig = this.metadata.equipmentSlotConfig || {};
        const realm = this.persistentState.player.realm?.currentRealm || 0;
        for (const slot in slotConfig) {
            const url = (Array.isArray(slotConfig[slot].imagesByRealm) && slotConfig[slot].imagesByRealm[realm])
                || slotConfig[slot].image;
            if (!url) continue;
            const img = new Image();
            img.src = url;
        }

        this.addBattleLog('图片预加载中...');
    }
    
    // 加载纹理
    loadTextures() {
        // 存储纹理
        this.textures = {};
    }

    // ===== 地图移动系统 =====

    // 获取地图连接定义（线性路线）
    getConnections() {
        return [
            ["xianxia-mountain", "xianxia-beach"],
            ["xianxia-beach", "xianxia-plains"],
            ["xianxia-plains", "xianxia-canyon"],
            ["xianxia-canyon", "xianxia-desert"],
            ["xianxia-desert", "xianxia-lake"],
            ["xianxia-lake", "xianxia-forest"],
            ["xianxia-forest", "xianxia-volcano"],
            ["xianxia-volcano", "xianxia-cave"],
            ["xianxia-cave", "xianxia-heaven"]
        ];
    }

    // 构建邻接表（双向）
    buildAdjacencyMap(connections) {
        const adjacencyMap = {};

        connections.forEach(([mapA, mapB]) => {
            if (!adjacencyMap[mapA]) adjacencyMap[mapA] = [];
            if (!adjacencyMap[mapB]) adjacencyMap[mapB] = [];

            adjacencyMap[mapA].push(mapB);
            adjacencyMap[mapB].push(mapA);
        });

        return adjacencyMap;
    }

    // 检查两个地图是否相邻
    isAdjacentMap(currentMapType, targetMapType) {
        if (currentMapType === targetMapType) return false;

        if (!this.adjacencyMap) {
            this.adjacencyMap = this.buildAdjacencyMap(this.getConnections());
        }

        const adjacentMaps = this.adjacencyMap[currentMapType] || [];
        return adjacentMaps.includes(targetMapType);
    }

    // 宗门（mapBackgrounds[0].type === 'sect'）：可行走、无怪的枢纽。不传参看当前图；传 type 按类型判断
    isSectMap(type) {
        if (type !== undefined) return type === 'sect';
        return this.metadata.mapBackgrounds?.[this.persistentState.currentBackgroundIndex]?.type === 'sect';
    }

    /**
     * 宗门交互物分发（qmap.js::_qmapSyncSectLayer 建 DOM 节点，点击调这里）
     * @param {string} featureId  metadata.sect.features[].id
     */
    _interactSectFeature(featureId) {
        if (!this.isSectMap()) return false;
        const f = (this.metadata.sect?.features || []).find(x => x.id === featureId);
        if (!f) return false;

        if (f.kind === 'panel') return this._sectOpen(f.action);
        if (f.kind === 'teleport') {
            this.showMapSelectionPanel();          // 在宗门里打开 → 节点 onclick 自带 fromSect
            return true;
        }
        if (f.kind === 'npc') {
            // 掌门 = 剧情入口（2026-12-28 拆分：任务归任务榜，剧情归掌门——两个入口不再都开任务面板）。
            // ① 剧情正在播 → 恢复 overlay（storyEngine 有 currentScene 守卫，不重入）
            if (this.persistentState.mainStory?.currentScene) {
                const overlay = document.getElementById('story-overlay');
                if (overlay) overlay.classList.remove('hidden');
                return true;
            }
            // ② 有「接了任务还没看的过场剧情」（里程碑任务带 storyTrigger 且未看过）→ 播它
            const storyId = this._sectMasterStoryId();
            if (storyId) { this.mainQuestSystem?.triggerStory(storyId); return true; }
            // ③ 兜底：掌门专属短对话（按主线章节轮换的嘱咐，不写 viewedScenes、不弹任务面板）
            return this._sectMasterChat();
        }
        return false;
    }

    /**
     * 宗门建筑 → 开对应面板。2026-12-19 起「办事」功能（商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉 / 充值）
     * 只在宗门：dock 上这些按钮已删，建筑是唯一入口，所以这里直接调系统方法（不再借 dock 按钮 click）。
     * @param {string} action  metadata.sect.features[].action
     * @returns {boolean} 有这个 action → true
     */
    _sectOpen(action) {
        const open = {
            jade:       () => this.openVIPShopModal(),                       // 仙玉阁 = 仙玉商店（弹窗里有充值卡密入口）
            shop:       () => this.openShopModal(),
            dailyQuest: () => this.dailyQuestSystem?.showDailyQuestPanel(),
            mainQuest:  () => this.mainQuestSystem?.showMainQuestPanel(),
            skills:     () => this.openSkillTreeModal(),
            dungeon:    () => this.showDungeonList(),
            pets:       () => this.openPetManagementModal(),
            collection: () => this.openCollectionModal(),
            sectHall:   () => this.showAlertModal('宗门大殿', '宗门建设中，敬请期待。')
        };
        const fn = open[action];
        if (!fn) return false;
        fn();
        return true;
    }

    /**
     * 掌门待播剧情 id：当前主线里程碑任务带 storyTrigger、场景存在、且玩家没看过 → 返回（点掌门补播）。
     * 剧情本来在接任务时自动触发（mainQuest.js::checkStoryTriggers）；这里兜「玩家当时跳过了 / 没看到」的情况。
     * @returns {string|null}
     */
    _sectMasterStoryId() {
        const quest = this.mainQuestSystem?.getCurrentQuestDef?.();
        const trigger = quest?.storyTrigger;
        if (!trigger) return null;
        const ms = this.persistentState.mainStory;
        if (!ms || ms.currentScene) return null;                 // 有剧情在播时不叠加
        if (ms.viewedScenes?.includes(trigger)) return null;     // 看过的不重播
        // 场景必须真的存在（storyEngine.getScene 兼容 window.StoryData / require 双源）
        const engine = this.mainQuestSystem?.storyEngine;
        if (!engine || !engine.getScene(trigger)) return null;
        return trigger;
    }

    /**
     * 掌门兜底短对话：没有剧情可播时点掌门给一句按主线章节轮换的嘱咐（showAlertModal 单页）。
     * 有意不写 viewedScenes——这是氛围对话，不是剧情；也不开任务面板（那是任务榜的事）。
     * @returns {boolean} 总是 true（交互已处理）
     */
    _sectMasterChat() {
        const chapter = this.persistentState.player?.realm?.currentRealm ?? 0;
        const lines = [
            '「山下妖兽又躁动起来了。你的功夫还嫩着，先去任务榜领几个差事练练手。」',
            '「修行如登山，莫要贪快。灵力根基不稳，境界越高摔得越疼。」',
            '「峡谷的方向近来不太平……你若去，记得结伴，别逞英雄。」',
            '「金丹一途，讲究水火既济。湖心的青玉柱下，或许有你要的答案。」',
            '「宗门上下都看着你呢。别给为师丢人，也别把自己的命丢在外头。」',
            '「天外有天。星穹之上的东西，连我也只见过一面……小心行事。」'
        ];
        const title = chapter === 0 ? '掌门的嘱咐' : `掌门（${chapter + 1} 卷）`;
        this.showAlertModal(title, lines[Math.min(chapter, lines.length - 1)]);
        return true;
    }

    /**
     * 回宗门按钮上的红点（#sect-badge）：野外有可交的主线 / 每日任务时亮，提醒玩家回家交任务。
     * 2026-12-19 起这两个面板只在宗门（dock 按钮删了，原 #main-quest-badge / #daily-quest-badge 一起删），
     * 所以红点从 dock 挪到「回家」按钮上；两个任务系统改状态后都调这里，不各写各的。
     */
    _updateSectBadge() {
        const badge = typeof document !== 'undefined' ? document.getElementById('sect-badge') : null;
        if (!badge) return;
        const mq = this.mainQuestSystem?.hasUnfinishedQuest?.() ?? false;
        const dq = this.dailyQuestSystem?.hasClaimableQuest?.() ?? false;
        // 外传触达（2026-12-27）：有已解锁未完成的外传线也亮红点——外传藏在任务面板第三 tab，
        // 没有任何引导时玩家根本不知道要去点它（hasClaimableSideStory 判定口在 mainQuest）
        const side = this.mainQuestSystem?.hasClaimableSideStory?.() ?? false;
        badge.classList.toggle('hidden', !(mq || dq || side));
    }

    /**
     * 是否有「已学习且现在就能升级」的功法（2026-12-27 bug fix：修炼室建筑可升级提示）。
     * 与 canUpgradeSkill 同一套判据（等级/境界/阶段/灵力），只是遍历全部已学树。
     * 修炼室建筑角标（qmap.js _qmapSyncSectLayer）与未来 HUD 红点共用这个判定源。
     */
    hasUpgradableSkill() {
        const levels = this.persistentState?.player?.skills?.levels;
        if (!levels || !this.metadata?.realmSkills) return false;
        return this.metadata.realmSkills.some(tree => {
            const level = levels[tree.id] || 0;
            if (level === 0) return false; // 没学过的不提示（提示了也升不了）
            return this.canUpgradeSkill(tree, level).canUpgrade;
        });
    }

    /**
     * 切图后同步「宗门 / 野外」的 HUD 差异：只切 body.in-sect，显隐全在 CSS。
     * 由 onMapChanged / initMapScene 之后的 qmap 建场景调用；测试里可直接调。
     */
    _syncSectHud() {
        if (typeof document === 'undefined' || !document.body) return;
        const inSect = this.isSectMap();
        document.body.classList.toggle('in-sect', inSect);
        // 敌人身旁的攻击按钮：宗门里永远隐藏（没怪可打）；回野外由 map.js::showEnemyInfo 按距离重新亮起（切图后 enemy 本来就清空）
        if (inSect) {
            const atk = document.getElementById('enemy-attack-btn');
            if (atk) atk.classList.add('hidden');
        }
    }

    /**
     * HUD 资源胶囊换 Q 版图标（B10）：`.hud-pill[data-art]` 里的 FA `<i>` → `<img class="hud-pill-img">`。
     * 图表在 qart.js::HUD_ART（res-{id}-cut.webp 出一张登记一张）；没登记 / QArt 没挂 → FA 原样顶着。
     * 幂等：换过的（已有 img）跳过；只动 `<i>`，数值 span 归 UIManager 管。
     */
    _applyHudArt() {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        if (!QArt || typeof QArt.hudUrl !== 'function') return;
        document.querySelectorAll('.hud-pill[data-art]').forEach(pill => {
            if (pill.querySelector('img.hud-pill-img')) return;
            const url = QArt.hudUrl(pill.dataset.art);
            if (!url) return;
            const i = pill.querySelector('i.fa');
            if (!i) return;
            const img = document.createElement('img');
            img.className = 'hud-pill-img';
            img.src = url;
            img.alt = '';
            img.onerror = () => img.remove();       // 404 → img 移除，CSS 让紧跟的 FA <i> 重新显示
            pill.insertBefore(img, i);
        });
    }

    /**
     * 顶部随身按钮换 Q 版图标（B9）：`.hud-top-btn` 按 id 查 qart.js::DOCK_ART，有图就往按钮里插一个
     * `<img class="dock-icon-img">`（CSS：有 img 时 FA / 文字隐掉，图居中）。没登记 / QArt 没挂 → FA 原样顶着，不多发请求。
     * 幂等：已有 img 的按钮跳过。
     */
    _applyDockArt() {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        if (!QArt || typeof QArt.dockUrl !== 'function') return;
        document.querySelectorAll('.hud-top-btn').forEach(btn => {
            if (btn.querySelector('img.dock-icon-img')) return;
            const url = QArt.dockUrl(btn.id);
            if (!url) return;
            const img = document.createElement('img');
            img.className = 'dock-icon-img';
            img.src = url;
            img.alt = '';
            img.onerror = () => img.remove();       // 404 → FA 回来
            btn.appendChild(img);
        });
    }

    /**
     * 传送灵石价格（2026-12-23：用户「传送是不是应该从灵力要求改成灵石要求，然后距离越远要求灵石越多」）。
     * 距离 = mapConnections 邻接表的最短路径步数（BFS，无权图）；价格 = 10 + 10×步数，宗门出发减半向上取整。
     *   传送点（waypoint）/ 回宗门 / 从宗门出发 = 0（传送点是花功夫解锁的永久设施，宗门是家）；
     *   同图 = 0（没有同图守卫时至少不多收钱）；邻接表没配（找不到路径）= 兜底 60（最远的图也就 5 步，60 = 打消滥用）。
     * 返回价格数字；纯查询不发日志不改状态。
     */
    getTeleportCost(targetMapType, options = {}) {
        const { free = false, fromSect = false } = options;
        if (free) return 0;
        const currentMapType = this.metadata.mapBackgrounds[
            this.persistentState.currentBackgroundIndex
        ]?.type;
        // 回宗门 / 从宗门看野外 = 免费（宗门是家；面板调用不传 free 也能拿到对的价格）
        if (targetMapType === 'sect' || currentMapType === 'sect') return 0;
        if (targetMapType === currentMapType) return 0;

        const conn = this.metadata.mapConnections || {};
        // BFS：从当前图走到目标图的最少步数
        const dist = new Map([[currentMapType, 0]]);
        const queue = [currentMapType];
        while (queue.length) {
            const cur = queue.shift();
            if (cur === targetMapType) break;
            for (const next of conn[cur] || []) {
                if (!dist.has(next)) {
                    dist.set(next, dist.get(cur) + 1);
                    queue.push(next);
                }
            }
        }
        const steps = dist.get(targetMapType);
        const base = Number.isFinite(steps) ? 10 + 10 * steps : 60;
        return fromSect ? Math.ceil(base / 2) : base;
    }

    travelToMap(targetMapType, options = {}) {
        // 解构选项参数
        const {
            bypassAdjacentCheck = false,  // 兼容保留（2026-12-23 起相邻限制已删，没有检查可绕过，仅签名兼容）
            teleportType = null,          // 'waypoint', 'item', 'admin', null
            fromSect = false,             // 从宗门出发：0 灵石；境界门槛照旧（不限相邻已是全局规则）
            entry = 'start'               // 进图落点：'start' = 第 1 章村口（默认）；'end' = 最后一章右边界尽头（从下一张图的村口传送门回来）
        } = options;

        const currentMapType = this.metadata.mapBackgrounds[
            this.persistentState.currentBackgroundIndex
        ]?.type;
        const toSect = targetMapType === 'sect';
        const leaveSect = fromSect || currentMapType === 'sect';

        // 检查1：境界限制（宗门没有门槛——它是家；回宗门是任何境界、任何位置的保底出口）
        if (!toSect) {
            if (!this.metadata.mapRealmRequirements[targetMapType]) {
                this.addBattleLog('找不到目标地图的境界需求配置！');
                return false;
            }
            const hint = this.getMapUnlockHint(targetMapType);
            if (!hint.ok) {
                // 「需要什么 + 当前是什么」：玩家看一眼就知道该突破到哪
                const targetName = this.metadata.mapBackgrounds.find(bg => bg.type === targetMapType)?.name || targetMapType;
                const realm = this.persistentState.player.realm;
                const curRealm = this.metadata.realmConfig?.[realm.currentRealm];
                const curStage = curRealm?.stages?.[realm.currentStage - 1]?.name || '';
                this.addBattleLog(`境界不足！${targetName} ${hint.text}（当前 ${curRealm?.name || '?'}${curStage}）才能进入。`);
                return false;
            }
        }

        // 检查2（2026-12-23 已删）：相邻地图限制——统一为「任意已解锁地图可直达」，境界门槛承担 gating；
        // 地理推进感由「走到边界自动深入下一章」和章节解锁链保留。bypassAdjacentCheck 仅签名兼容。

        // 检查3：传送费用（2026-12-23 灵力 → 灵石按距离计价，用户「距离越远要求灵石越多」）：
        //   传送点 / 进出宗门免费；野外按最短路距离 10 + 10×步（宗门出发减半向上取整）
        const teleportCost = this.getTeleportCost(targetMapType, {
            free: teleportType === 'waypoint' || toSect || leaveSect,
            fromSect,
        });
        const stones = this.persistentState.resources.spiritStones || 0;
        if (stones < teleportCost) {
            this.addBattleLog(`灵石不足！传送需要 ${teleportCost} 灵石（当前 ${stones}）。`);
            return false;
        }

        // 查找目标地图索引
        const targetIndex = this.metadata.mapBackgrounds.findIndex(
            bg => bg.type === targetMapType
        );

        if (targetIndex === -1) {
            this.addBattleLog('找不到目标地图！');
            return false;
        }

        // 执行移动
        this.persistentState.resources.spiritStones = stones - teleportCost;
        this.persistentState.currentBackgroundIndex = targetIndex;
        // 传送落点（2026-12-24 用户规则：「地图传送阵应该出现在出入相接的地方，地图内部只有退出重新登录
        // 或刷新页面才从上一次所在章节的地方开始」）：
        //   entry:'end'（从下一张图的村口门回来）→ 最后一章尽头「从哪来回哪去」；默认 → 第 1 章村口。
        //   **目标图上次玩到的章节记录（mapChapter[type]）必须清掉**——它是「刷新 / 重登续玩」的记忆，
        //   传送时会旧记忆复燃，让人出现在图中间的第 3 章（bug：山峰→海滩落在第 3 章）。
        //   传送 = 走门 = 落在门相接处；续玩记忆只在 loadGame / 刷新时生效。
        const atEnd = entry === 'end' && !toSect;
        if (!this.persistentState.mapChapter || typeof this.persistentState.mapChapter !== 'object') {
            this.persistentState.mapChapter = {};
        }
        if (atEnd && typeof this.getMapChapterCount === 'function' && this.getMapChapterCount() > 1) {
            // 此时 currentBackgroundIndex 已是目标图：_chapterMapId() 解析到的就是它
            this.persistentState.mapChapter[targetMapType] = this.getMapChapterCount() - 1;
        } else {
            // 清掉目标图的续玩章节（默认落村口 = 第 1 章）；刷新 / 重登走 loadGame 的章节恢复，不经这里
            delete this.persistentState.mapChapter[targetMapType];
        }
        this.persistentState.mapZone = atEnd ? 2 : 0;
        this.persistentState.mapAtEnd = atEnd;
        // 世界地图面板（临时 DOM）是这次传送的入口：成功后关掉，失败时留着让玩家换目标
        const mapModal = typeof document !== 'undefined' && document.getElementById('temp-map-modal');
        if (mapModal) mapModal.remove();
        this.updateMapBackground();
        this.generateMiniMap();
        // 卷轴场景（背景/怪物立绘/镜头）按地图类型加载，切图后要重建；玩家回到新地图出生点
        if (typeof this.onMapChanged === 'function') this.onMapChanged();
        // 宗门 / 野外的 HUD 差异（回宗门按钮、刷怪按钮、攻击按钮）
        this._syncSectHud();

        const mapInfo = this.metadata.mapBackgrounds[targetIndex];

        // 根据移动类型显示不同消息
        if (toSect) {
            this.addBattleLog(`回到 ${mapInfo.name}。`);
        } else if (leaveSect && teleportType !== 'waypoint') {
            this.addBattleLog(`从宗门出发，前往 ${mapInfo.name}。`);
        } else if (teleportType === 'waypoint') {
            this.addBattleLog(`通过传送点，瞬间到达 ${mapInfo.name}！`);
        } else if (teleportType === 'item') {
            this.addBattleLog(`使用传送符，传送到了 ${mapInfo.name}！`);
        } else {
            this.addBattleLog(`消耗 ${teleportCost} 灵石，移动到了 ${mapInfo.name}！`);
        }

        // 首次访问处理（宗门没有"首次探索"——它是出生地，不走 onMapVisit 的 100 exp / 50 灵石）
        if (!toSect) this.onMapVisit(targetMapType);

        // 主线 / 每日任务进度追踪 - 地图访问（宗门不计入"去过某地图"）
        if (!toSect) {
            if (this.mainQuestSystem) {
                this.mainQuestSystem.trackMainQuestProgress('map_visited', { mapType: targetMapType });
            }

            if (this.dailyQuestSystem) {
                this.dailyQuestSystem.trackDailyQuestProgress('map_visited', { mapType: targetMapType });
            }
        }

        // BGM（2026-12-22）：切图 → 换目标图的章节曲（MapBgm.playMap 幂等；
        // 回宗门 targetMapType='sect' → _chapterMapId() 为 null → playMap 内部 stop 静默）
        if (window.MapBgm) {
            if (!window.mapBgm) window.mapBgm = new MapBgm();
            window.mapBgm.playMap(this);
        }

        // ✅ 触发地图切换事件
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('map:change', {
                mapIndex: targetIndex,
                mapType: targetMapType,
                mapName: mapInfo.name,
                spiritStonesCost: teleportCost,
                timestamp: Date.now()
            });
        }

        return true;
    }

    /**
     * 某张地图的门槛（单一真相源：世界地图节点 / travelToMap 拒绝提示 / 传送点列表都从这里取文案）。
     * 2026-12-19 玩家 report「不知道第二张图怎么解锁」：原来锁定的世界地图节点只有「🔒名字」，不写条件。
     * 2026-12-20 门槛从大境界细化到阶段（metadata.mapRealmRequirements.{realm, stage, name}）：
     *   经验曲线改按总等级后，海滩 = 炼气 要 2,127 杀 / 5.9h——新号前 6 小时只能待在山峰。现在海滩 = 武者中期（163 杀 / 0.5h）。
     *   比较规则：realm 高 → 开；同 realm → stage ≥ 门槛；stage 缺省（老配置形状）= 1。宗门没有门槛（不在表里 → ok）。
     * 2026-12-20 晚 地图重排：**去过的图（有传送点）永远可进**——门槛只在「第一次进入」时生效。
     *   重排后老玩家亮亮 T71 在海滩（新门槛 T91），没有这条她回宗门后就进不去自己正在刷的图了。
     * @returns {{ ok: boolean, text: string, realmRequired: number, stageRequired: number, realmName: string, stageName: string, gateOk: boolean }}
     *   text：锁定时「需武者中期」（境界 + 阶段名，阶段名取 realmConfig），已解锁 / 无配置为 ''
     *   gateOk：只看境界够不够门槛（不含「去过」）；ok && !gateOk = 靠传送点进的高境界图（重排后老玩家），面板要标「险」
     */
    getMapUnlockHint(mapType) {
        const req = this.metadata.mapRealmRequirements?.[mapType];
        if (!req) return { ok: true, text: '', realmRequired: 0, stageRequired: 1, realmName: '', stageName: '', gateOk: true };
        const realm = this.persistentState.player.realm;
        const stageRequired = Math.max(1, req.stage ?? 1);
        const gateOk = realm.currentRealm > req.realm || (realm.currentRealm === req.realm && (realm.currentStage ?? 1) >= stageRequired);
        // 去过 = 有传送点：传送阵认地方，不认境界
        const visited = (this.persistentState.player.waypoints || []).includes(mapType);
        const ok = gateOk || visited;
        const stageName = this.metadata.realmConfig?.[req.realm]?.stages?.[stageRequired - 1]?.name || '';
        return { ok, text: ok ? '' : `需${req.name}${stageName}`, realmRequired: req.realm, stageRequired, realmName: req.name, stageName, gateOk };
    }

    // 获取当前可进入的地图列表（宗门不是"可进入的野外图"，不在这里——它有自己的入口：#return-sect-btn）
    getAvailableMaps() {
        const currentMapType = this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex]?.type;

        return this.metadata.mapBackgrounds
            .map((mapBg, index) => ({ mapBg, index }))
            .filter(({ mapBg }) => mapBg.type !== 'sect')
            .map(({ mapBg, index }) => {
                const hint = this.getMapUnlockHint(mapBg.type);
                const isCurrent = mapBg.type === currentMapType;

                return {
                    index,
                    type: mapBg.type,
                    name: mapBg.name,
                    realmRequired: hint.realmRequired,
                    stageRequired: hint.stageRequired,
                    realmName: hint.realmName,
                    stageName: hint.stageName,
                    isUnlocked: hint.ok,
                    unlockText: hint.text,       // 锁定时的条件文案（「需武者中期」），面板直接显示
                    // 2026-12-20 地图重排：靠传送点进来的高境界图（去过但境界没到门槛）→ 能点，但标「险」
                    dangerText: hint.ok && hint.gateOk === false ? `险·${hint.realmName}${hint.stageName}妖兽` : '',
                    isDiscovered: this.isMapDiscovered(mapBg.type),   // 迷雾：未发现 = 面板上只是暗轮廓，不显示名字 / 条件
                    isCurrent
                };
            });
    }

    /**
     * 世界地图迷雾（2026-12-20）：每张图三个状态
     *   未发现（迷雾里，只有暗轮廓）→ 已发现·锁定（迷雾散开，显示名字 + 门槛）→ 已解锁（可去）。
     * 发现记录存 player.discoveredMaps（和 waypoints 并列，老存档按 waypoints 回填）。
     * 发现规则（metadata.worldMapFog）：到过它 / 境界达到门槛 / 到过它的相邻图（听说了那里）；发现后不回迷雾。
     */
    _normalizeDiscoveredMaps() {
        const player = this.persistentState?.player;
        if (!player) return [];
        if (!Array.isArray(player.discoveredMaps)) player.discoveredMaps = [];
        const discovered = player.discoveredMaps;
        const cfg = this.metadata?.worldMapFog || {};
        // 默认发现（出生地）+ 去过的图（waypoints）幂等补齐
        for (const t of [...(cfg.discoveredByDefault || []), ...(player.waypoints || [])]) {
            if (!discovered.includes(t)) discovered.push(t);
        }
        return discovered;
    }

    /** 某张图是否已被发现（不再被迷雾遮住）。不看配置表 = 视为已发现（不拦） */
    isMapDiscovered(mapType) {
        const discovered = this._normalizeDiscoveredMaps();
        if (discovered.includes(mapType)) return true;
        if (mapType === 'sect') return true;
        if (!this.metadata?.mapRealmRequirements?.[mapType]) return true;
        // 发现是派生状态（不依赖「什么时候结算」）：境界达门槛 → 听说；到过它的任一相邻图 → 听说
        return this._discoverReasons(mapType).length > 0;
    }

    /** 这张图为什么被发现（空数组 = 还在迷雾里）：'visited' / 'realm' / 'neighbor' */
    _discoverReasons(mapType) {
        const reasons = [];
        const player = this.persistentState?.player;
        if ((player?.waypoints || []).includes(mapType)) reasons.push('visited');
        if (this.getMapUnlockHint(mapType).ok) reasons.push('realm');
        const neighbors = this.metadata?.mapConnections?.[mapType] || [];
        const visited = player?.waypoints || [];
        // 只看「到过」的相邻图——听说不会连锁传播（去过山峰知道海滩，但不会因此知道海滩另一头的平原）
        if (this.metadata?.worldMapFog?.discoverFromNeighbors !== false && neighbors.some(n => visited.includes(n))) {
            reasons.push('neighbor');
        }
        return reasons;
    }

    /**
     * 把当前按规则应发现的图固化到 player.discoveredMaps（给日志 / 存档用）。
     * 发现本身是派生的（isMapDiscovered 随时按规则算），这里只负责「谁是新发现的」这个事件。
     * @returns {string[]} 本次新固化的地图类型
     */
    refreshMapDiscovery() {
        const discovered = this._normalizeDiscoveredMaps();
        const newFound = [];
        const wilds = (this.metadata?.mapBackgrounds || []).filter(bg => bg.type !== 'sect');
        for (const bg of wilds) {
            if (discovered.includes(bg.type)) continue;
            if (this._discoverReasons(bg.type).length) {
                discovered.push(bg.type);
                newFound.push(bg.type);
            }
        }
        return newFound;
    }

    // 地图首次访问处理
    onMapVisit(mapType) {
        // 确保背包/传送点结构已统一
        this._normalizePlayerInventory();
        const waypoints = this.persistentState.player.waypoints;

        // 首次访问解锁传送点
        if (!waypoints.includes(mapType)) {
            waypoints.push(mapType);

            const map = this.metadata.mapBackgrounds.find(bg => bg.type === mapType);
            this.addBattleLog(`解锁了 ${map.name} 的传送点！`);

            // 首次探索奖励
            const bonus = { exp: 100, spiritStones: 50 };
            this.persistentState.player.exp += bonus.exp;
            this.persistentState.resources.spiritStones = (this.persistentState.resources.spiritStones || 0) + bonus.spiritStones;
            this.addBattleLog(`首次探索！获得 ${bonus.exp} 经验和 ${bonus.spiritStones} 灵石`);
        }

        // 到过这里 → 它自己 + 听说过的相邻图都不再是迷雾（发现是派生的，refresh 只负责报「新发现」）
        const heard = this.refreshMapDiscovery().filter(t => t !== mapType);
        for (const t of heard) {
            const m = this.metadata.mapBackgrounds.find(bg => bg.type === t);
            this.addBattleLog(`听闻远方有一处「${m?.name || t}」…已在世界地图上标出。`);
        }

        // 2026-12-20 地图重排：传送点永久可进，但老玩家「去过」的图可能已变成高境界图（萌萌 T129 有森林传送点，森林现在 = 金丹中期 756 级起）。
        // 境界没到门槛却靠传送点进来的 → 明确警告，别让玩家以为能打
        const req = this.metadata.mapRealmRequirements?.[mapType];
        if (req) {
            const realm = this.persistentState.player.realm;
            const gateOk = realm.currentRealm > req.realm || (realm.currentRealm === req.realm && (realm.currentStage ?? 1) >= (req.stage ?? 1));
            if (!gateOk) {
                const stageName = this.metadata.realmConfig?.[req.realm]?.stages?.[Math.max(1, req.stage ?? 1) - 1]?.name || '';
                // 怪等级按 mapType 查第 1 章区间（不用 getEnemyLevelRange：那个看的是当前所在图，onMapVisit 可能在切图前被调）
                const chapters = this.metadata.mapChapters?.[mapType];
                const lo = Array.isArray(chapters) && chapters[0] && Array.isArray(chapters[0].level) ? chapters[0].level[0] : null;
                const lv = Number.isFinite(lo) ? `（此处妖兽 Lv${lo} 起）` : '';
                this.addBattleLog(`⚠ 此地早已不是你记忆中的模样——${req.name}${stageName}的妖兽盘踞于此${lv}，小心！`);
            }
        }
    }

    // 传送到已解锁的传送点
    teleportToWaypoint(mapType) {
        // 确保传送点数据结构已统一
        this._normalizePlayerInventory();
        const waypoints = this.persistentState.player?.waypoints || [];

        if (!waypoints.length) {
            this.addBattleLog('尚未解锁任何传送点！');
            return false;
        }

        if (!waypoints.includes(mapType)) {
            this.addBattleLog('尚未解锁该地图的传送点！');
            return false;
        }

        return this.travelToMap(mapType, {
            bypassAdjacentCheck: true,
            teleportType: 'waypoint'
        });
    }

    /**
     * 世界地图（2026-12-20 迷雾版）：底图全亮是主角，上面盖一层「迷雾」按已发现的地标挖洞；节点是地标 pin（图标 + 名字），不再是圆圈 + 连线。
     *   未发现：迷雾里只有一颗微弱的「?」星点（不知道那是什么）
     *   已发现·锁定：迷雾散开，pin 灰 + 门槛小字（「需武者中期」），不可点
     *   已解锁：pin 亮、可点；当前位置脉冲
     * 坐标 / 图标 / 挖洞半径全部来自 metadata.worldMapLandmarks（单一真相源），不在这里写死。
     */
    showMapSelectionPanel() {
        const maps = this.getAvailableMaps();
        const landmarks = this.metadata.worldMapLandmarks || {};
        const inSect = this.isSectMap();
        // 从宗门打开（光门）：不限相邻 + 免费；野外打开：任意已解锁地图、按距离收灵石
        const travelOpts = inSect ? ", { fromSect: true }" : '';
        // 点了野外传送门（村口门 / 尽头门）弹的面板：记住门的方向（useMapPortal 写入）——
        // 玩家点「门指向的那张图」时按门的方向落点（村口门去上一张 = 落那张图尽头「从哪来回哪去」；
        // 尽头门去下一张 = 落村口 = 默认）。点别的图 / 关面板 = 标记失效，回到默认村口落点。消费后即清。
        const portalEntry = this.transientState && this.transientState.portalEntry;
        if (this.transientState) this.transientState.portalEntry = null;
        const portalOpts = (mapType) => {
            if (inSect || !portalEntry || portalEntry.target !== mapType) return travelOpts;
            // start 门 → 落上一张图的尽头；end 门 → 落下一张图的村口（默认，不用标）
            return portalEntry.which === 'start' ? ", { entry: 'end' }" : '';
        };
        // SVG mask / filter 的 id 按弹窗实例唯一化（旧弹窗没关再开一个 → 两个同 id 的 <mask> 会串）；
        // 第四批页签：每页一套 mask / filter（id 加页后缀），互不串扰
        const maskId = `fog-mask-${Date.now().toString(36)}`, softId = `fog-soft-${Date.now().toString(36)}`;

        // 迷雾遮罩（每页一套）：整个迷雾层是一个 SVG（viewBox 100×56.25 = 容器 16:9）。
        //   <mask> 里：白 rect = 全遮；每个已发现地标一个黑色椭圆（高斯模糊柔边）= 洞。SVG 内部引用 mask，兼容性 100%
        //   （试过 CSS mask: url(#mask-element) —— Chrome 把 <mask> 当图像处理，maskUnits 不生效，整张图变成全露）
        // 迷雾本体 = 两层噪声纹理 <image>（stitchTiles 无缝）叠在深蓝底色上，全部套同一个 mask；纹理用 CSS transform 缓慢飘动
        // 没发现的地标不挖洞；发现但锁定 / 已解锁都挖（看得见地方，只是去不去的问题）。
        // 页签解锁口径：已固化集合 + 到访传送点（和 isMapDiscovered 的「visited/realm/neighbor」三源等价）。
        // 页内任一图已发现 → 该世界页签解锁；迷雾挖洞另走 isMapDiscovered（见 holesFor）
        // 2026-12-28 修：构建集合前先把按规则应发现的图固化（境界过门槛 / 到过邻图=「听说」）。
        // 之前只靠存档里的固化集合，境界达标但没触发固化事件的存档（如炼气六阶老档）会看不到已解锁的东海页签。
        this.refreshMapDiscovery();
        const discoveredSet = new Set([]
            .concat(this.persistentState.player?.discoveredMaps || [])
            .concat(this.persistentState.player?.waypoints || []));
        const holesFor = (types) => types
            .filter(t => t === 'sect' || this.isMapDiscovered(t))
            .map(t => {
                const lm = landmarks[t];
                if (!lm) return '';
                const rx = lm.radius * 1.15, ry = lm.radius * 1.15 * 0.5625 * 0.95;     // 容器 16:9 → 纵向乘 0.5625 才是屏幕上的正圆；×1.15 让地标周围多露一圈景
                return `<ellipse cx="${lm.x}" cy="${lm.y * 0.5625}" rx="${rx}" ry="${ry}" filter="url(#${softId})"/>`;
            })
            .join('');
        const noise = (seed, freq, oct, color) => `data:image/svg+xml;utf8,${encodeURIComponent(
            `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='600'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='${oct}' seed='${seed}' stitchTiles='stitch'/><feColorMatrix values='${color}'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>`)}`;
        const fogFor = (pageId, holes) => `
            <svg class="world-map-fog" viewBox="0 0 100 56.25" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                    <filter id="${softId}-${pageId}" x="-50%" y="-50%" width="200%" height="200%">
                        <feGaussianBlur stdDeviation="2.2"/>
                    </filter>
                    <mask id="${maskId}-${pageId}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="56.25">
                        <rect x="0" y="0" width="100" height="56.25" fill="white"/>
                        ${holes}
                    </mask>
                </defs>
                <g mask="url(#${maskId}-${pageId})">
                    <rect x="0" y="0" width="100" height="56.25" fill="#0d1533" opacity="0.86"/>
                    <image class="fog-tex fog-tex-a" href="${noise(7, 0.008, 3, '0 0 0 0 0.55  0 0 0 0 0.62  0 0 0 0 0.85  0 0 0 0.55 0')}" x="0" y="0" width="100" height="56.25" preserveAspectRatio="xMidYMid slice" opacity="0.4"/>
                    <image class="fog-tex fog-tex-b" href="${noise(21, 0.016, 2, '0 0 0 0 0.35  0 0 0 0 0.42  0 0 0 0 0.7  0 0 0 0.5 0')}" x="0" y="0" width="100" height="56.25" preserveAspectRatio="xMidYMid slice" opacity="0.3"/>
                </g>
            </svg>`;

        // 第四批页签：世界分页渲染（worldMapPages 4 页）。默认激活 = 玩家当前所在图的那一页
        const pages = this.metadata.worldMapPages || [{ id: 'main', label: '九州主岛', bg: 'world-map', alwaysUnlocked: true, maps: Object.keys(landmarks).filter(t => t !== 'sect') }];
        const currentMapType = this.metadata.mapBackgrounds?.[this.persistentState.currentBackgroundIndex]?.type;
        const activePage = pages.find(p => p.maps.includes(currentMapType))?.id || 'main';
        // 外传进行中标记（2026-12-28 用户意见「外传应该直接在传送阵地图里」）：读幕制外传的
        // 当前幕 visit_map 目标——这张图上正在推进试炼，世界图 pin 直接挂「📜 外传」角标 + 点击直达。
        const sideActTargets = this.mainQuestSystem?.getActiveSideActMaps?.() || [];

        let html = `
        <style>
            .world-map-container {
                position: relative;
                width: 100%;
                aspect-ratio: 16 / 9;
                max-height: 62vh;
                border-radius: 14px;
                overflow: hidden;
                background: #0b1020;
                box-shadow: 0 20px 50px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(96,165,250,0.25);
            }
            .world-map-bg {
                position: absolute;
                inset: 0;
            }
            .world-map-bg img {
                width: 100%;
                height: 100%;
                object-fit: cover;
                display: block;
            }
            /* 迷雾层：一个 SVG（<mask> 挖洞 + 两层噪声纹理 <image>）；纹理用 CSS transform 缓慢飘动 */
            .world-map-fog {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                pointer-events: none;
                z-index: 2;
                overflow: hidden;
            }
            .fog-tex {
                transform-box: fill-box;
                transform-origin: 0 0;
                will-change: transform;
            }
            .fog-tex-a { animation: fog-drift-a 70s linear infinite; }
            .fog-tex-b { animation: fog-drift-b 110s linear infinite; }
            @keyframes fog-drift-a {
                from { transform: translate(0, 0); }
                to   { transform: translate(-6%, -6%); }
            }
            @keyframes fog-drift-b {
                from { transform: translate(0, 0); }
                to   { transform: translate(5%, 4%); }
            }
            /* 迷雾边缘的微光（洞口一圈淡淡的冷光，像雾在散） */
            .world-map-fog-glow {
                position: absolute;
                inset: 0;
                pointer-events: none;
                z-index: 3;
                box-shadow: inset 0 0 80px rgba(10, 14, 30, 0.6);
            }

            /* ---------- 地标 pin ---------- */
            .map-pin {
                position: absolute;
                z-index: 10;
                transform: translate(-50%, -100%);
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 3px;
                cursor: pointer;
                transition: transform 0.25s ease, filter 0.25s ease;
                filter: drop-shadow(0 4px 6px rgba(0,0,0,0.55));
            }
            .map-pin .pin-icon {
                width: 38px;
                height: 38px;
                border-radius: 50% 50% 50% 4px;
                transform: rotate(-45deg);
                display: flex;
                align-items: center;
                justify-content: center;
                background: linear-gradient(135deg, #4a9eff, #3b82f6);
                border: 2px solid rgba(255,255,255,0.85);
                box-shadow: 0 0 16px rgba(74,158,255,0.6);
            }
            .map-pin .pin-icon i {
                transform: rotate(45deg);
                color: #fff;
                font-size: 15px;
                text-shadow: 0 1px 2px rgba(0,0,0,0.5);
            }
            .map-pin .pin-name {
                font-size: 12px;
                font-weight: 700;
                color: #fff;
                line-height: 1.2;
                padding: 2px 9px;
                border-radius: 999px;
                background: rgba(10, 14, 30, 0.78);
                border: 1px solid rgba(96,165,250,0.4);
                white-space: nowrap;
                text-shadow: 0 1px 2px rgba(0,0,0,0.8);
                transition: opacity 0.2s;
            }
            /* 标签放上方：图标下、名字上，pin 的锚点还是图标尖（底部） */
            .map-pin.label-up .pin-name { order: -1; }
            .map-pin.label-up { gap: 2px; }

            .map-pin.unlocked:hover {
                transform: translate(-50%, -100%) scale(1.18);
                filter: drop-shadow(0 6px 14px rgba(74,158,255,0.8));
                z-index: 20;
            }
            .map-pin.unlocked:hover .pin-name { background: rgba(30, 58, 138, 0.95); }

            .map-pin.current .pin-icon {
                background: linear-gradient(135deg, #10b981, #059669);
                border-color: #d1fae5;
                box-shadow: 0 0 22px rgba(16,185,129,0.9);
                animation: pin-pulse 1.8s ease-in-out infinite;
            }
            .map-pin.current .pin-name {
                border-color: rgba(52,211,153,0.8);
                background: rgba(6, 78, 59, 0.9);
            }
            .map-pin.current { cursor: default; }
            @keyframes pin-pulse {
                0%, 100% { box-shadow: 0 0 14px rgba(16,185,129,0.6); }
                50%      { box-shadow: 0 0 30px rgba(16,185,129,1); }
            }

            /* 已发现·锁定：灰石 pin + 金色门槛小字；不可点 */
            .map-pin.locked {
                cursor: not-allowed;
                filter: grayscale(0.6) drop-shadow(0 4px 6px rgba(0,0,0,0.55));
            }
            .map-pin.locked .pin-icon {
                background: linear-gradient(135deg, #4b5563, #374151);
                border-color: rgba(209,213,219,0.5);
                box-shadow: 0 0 8px rgba(0,0,0,0.5);
            }
            .map-pin.locked .pin-icon i { color: #d1d5db; }
            .map-pin.locked .pin-name {
                color: #d1d5db;
                border-color: rgba(148,163,184,0.35);
                background: rgba(20, 22, 32, 0.85);
            }
            .map-pin .pin-req {
                font-size: 10px;
                font-weight: 700;
                color: #fde68a;
                padding: 1px 7px;
                border-radius: 999px;
                background: rgba(20, 18, 30, 0.9);
                border: 1px solid rgba(253,230,138,0.35);
                white-space: nowrap;
            }
            .map-pin.label-up .pin-req { order: -2; }

            /* 2026-12-20 地图重排：去过但境界没到门槛的图（靠传送点能进）——可点的红边 pin + 「险」标 */
            .map-pin.unlocked.danger .pin-icon {
                background: linear-gradient(135deg, #7f1d1d, #991b1b);
                border-color: rgba(252,165,165,0.8);
                box-shadow: 0 0 16px rgba(239,68,68,0.6);
            }
            .map-pin.unlocked.danger .pin-name {
                color: #fecaca;
                border-color: rgba(239,68,68,0.6);
            }
            .map-pin .pin-danger {
                color: #fecaca;
                border-color: rgba(239,68,68,0.55);
                background: rgba(40, 10, 10, 0.9);
            }

            /* 宗门：家，暖青色，永远可去 */
            .map-pin.sect-home .pin-icon {
                background: linear-gradient(135deg, #6ee7b7, #2dd4bf);
                border-color: #f0fdfa;
                box-shadow: 0 0 18px rgba(45,212,191,0.65);
            }
            .map-pin.sect-home .pin-icon i { color: #062a26; text-shadow: none; }
            .map-pin.sect-home .pin-name {
                color: #062a26;
                background: rgba(204,251,241,0.92);
                border-color: rgba(45,212,191,0.8);
                text-shadow: none;
            }
            .map-pin.sect-home:hover {
                transform: translate(-50%, -100%) scale(1.18);
                filter: drop-shadow(0 6px 14px rgba(45,212,191,0.8));
                z-index: 20;
            }

            /* 未发现：迷雾里的一颗微弱星点，不知道是什么 */
            .map-pin.undiscovered {
                cursor: help;
                transform: translate(-50%, -50%);
                filter: none;
                pointer-events: none;
            }
            .map-pin.undiscovered .pin-dot {
                width: 10px;
                height: 10px;
                border-radius: 50%;
                background: rgba(186, 200, 240, 0.55);
                box-shadow: 0 0 12px rgba(186,200,240,0.5);
                animation: dot-twinkle 3.2s ease-in-out infinite;
            }
            @keyframes dot-twinkle {
                0%, 100% { opacity: 0.25; transform: scale(0.8); }
                50%      { opacity: 0.8;  transform: scale(1.1); }
            }
            /* 传送灵石价（2026-12-23 按距离计价）：金色小标签贴 pin 名下；免费 = 淡青 */
            .map-pin .pin-cost {
                color: #ffd98e;
                background: rgba(10, 14, 30, 0.78);
                border-color: rgba(255, 196, 107, 0.45);
            }
            .map-pin .pin-cost-free {
                color: #a9e6df;
                background: rgba(10, 14, 30, 0.78);
                border-color: rgba(110, 231, 183, 0.4);
            }
            /* 外传进行中角标（2026-12-28）：紫色卷轴标贴 pin 名下——这张图上有未完成的外传幕 */
            .map-pin .pin-side {
                color: #e9d5ff;
                background: rgba(30, 16, 46, 0.9);
                border-color: rgba(192, 132, 252, 0.55);
            }

            /* ---------- 世界页签（第四批 worldMapPages）：页签栏 + 每页底图/迷雾/pin ---------- */
            .wm-tabbar {
                display: flex;
                gap: 8px;
                margin-bottom: 10px;
                flex-wrap: wrap;
            }
            .wm-tab {
                padding: 7px 18px;
                border-radius: 999px;
                font-size: 13px;
                font-weight: 700;
                color: #cbd5f5;
                background: rgba(30, 41, 69, 0.65);
                border: 1px solid rgba(96, 165, 250, 0.25);
                cursor: pointer;
                transition: all 0.2s ease;
            }
            .wm-tab:hover { background: rgba(45, 62, 100, 0.85); color: #fff; }
            .wm-tab.locked {
                cursor: not-allowed;
                color: #64748b;
                border-style: dashed;
                background: rgba(18, 24, 40, 0.55);
            }
            .wm-tab.locked:hover { background: rgba(18, 24, 40, 0.55); color: #64748b; }
            /* 当前激活的页签（2026-12-28 补：之前漏了这个样式，四个页签长得一样、看不出显示的是哪个世界） */
            .wm-tab.wm-tab-active {
                color: #fff;
                background: linear-gradient(135deg, rgba(59, 130, 246, 0.45), rgba(99, 102, 241, 0.35));
                border-color: rgba(147, 197, 253, 0.75);
                box-shadow: 0 0 14px rgba(96, 165, 250, 0.35);
            }
            /* 页签小字（锁定条件提示 / 📍当前位置） */
            .wm-tab .wm-tab-hint { font-size: 11px; font-weight: 400; opacity: 0.75; }
            .wm-tab .wm-tab-here { font-size: 12px; margin-left: 4px; }
            /* 默认只显示当前页；JS 开面板时给当前世界的页加 wm-page-active */
            .wm-page { display: none; }
            .wm-page-active { display: block; }
            .wm-page-locked .wm-locked-hint {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 8px;
                color: #94a3b8;
                font-size: 14px;
                letter-spacing: 1px;
                text-shadow: 0 2px 6px rgba(0,0,0,0.8);
            }
        </style>
        <div class="wm-tabbar">
            ${pages.map(p => {
                const locked = !p.alwaysUnlocked && !p.maps.some(t => discoveredSet.has(t));
                const entryName = (landmarks[p.entry] || {}).name || p.entry;
                const hint = p.alwaysUnlocked ? '' : (locked ? `<span class="wm-tab-hint">（找到「${entryName}」解锁）</span>` : '');
                // 当前所在世界：页签上直接标出来（打开面板 = 看到脚下世界，其它世界页签切换）
                const here = p.maps.includes(currentMapType) ? `<span class="wm-tab-here">📍</span>` : '';
                const actCls = p.id === activePage ? ' wm-tab-active' : '';
                return `<div class="wm-tab wm-tab-${p.id}${actCls}${locked ? ' locked' : ''}"
                    ${locked ? '' : `onclick="game._wmSwitchTab('${p.id}')"`}>
                    <span>${p.label}</span>${here}${hint}
                </div>`;
            }).join('')}
        </div>
        ${pages.map(p => {
            // 页解锁 = alwaysUnlocked 或页内任一图已发现；锁定页 = 整页迷雾剪影（底图压暗 + 提示语），不露任何节点
            const pageUnlocked = p.alwaysUnlocked || p.maps.some(t => discoveredSet.has(t));
            if (!pageUnlocked) {
                return `<div class="world-map-container wm-page wm-page-${p.id} wm-page-locked">
                    <div class="world-map-bg" style="opacity:0.16"><img src="Images/qstyle/${p.bg}.webp" alt="" onerror="this.parentElement.style.opacity=0"></div>
                    <div class="wm-locked-hint"><i class="fa fa-lock"></i> 尚未发现这片天地——「${p.label}」的入口还在迷雾深处。</div>
                </div>`;
            }
            // 本页地标：按页内 maps 顺序取坐标（坐标相对本页底图；没有坐标的图不画）
            const pageMaps = p.maps.map(t => ({ t, lm: landmarks[t] })).filter(x => x.lm);
            // 迷雾挖洞：只挖本页已发现的图（宗门洞只在主岛页——holesFor 里 sect 常挖，非主岛页剔除）
            const holes = holesFor(p.id === 'main' ? ['sect', ...p.maps] : p.maps);
            const pinsHtml = pageMaps.map(({ t, lm }) => {
                const map = maps.find(m => m.type === t);
                if (!map) return '';
                if (!map.isDiscovered) {
                    // 迷雾里：只有星点，没有名字 / 条件
                    return `<div class="map-pin undiscovered" style="left: ${lm.x}%; top: ${lm.y}%;"><span class="pin-dot"></span></div>`;
                }
                const labelCls = `label-${lm.label || 'down'}`;
                if (map.isCurrent) {
                    return `<div class="map-pin current ${labelCls}" style="left: ${lm.x}%; top: ${lm.y}%;">
                        <span class="pin-icon"><i class="fa fa-${lm.icon}"></i></span>
                        <span class="pin-name">📍 ${lm.name}</span>
                    </div>`;
                }
                if (map.isUnlocked) {
                    // 去过但境界没到门槛（传送点老玩家）：可点，挂「险」；pin 上标传送灵石价
                    const danger = map.dangerText ? ` danger ${labelCls}` : ` ${labelCls}`;
                    const cost = this.getTeleportCost(t, { fromSect: inSect });
                    const costTag = cost > 0
                        ? `<span class="pin-req pin-cost">${cost} 灵石</span>`
                        : `<span class="pin-req pin-cost-free">免费</span>`;
                    // 外传进行中：紫标 + 点击弹「去做外传」确认框（传送过去就能推进链环）
                    const act = sideActTargets.find(a => a.mapType === t);
                    const sideTag = act ? `<span class="pin-req pin-side">📜 外传</span>` : '';
                    const click = act
                        ? `game.mainQuestSystem.travelToActMapPrompt('${act.storyId}', ${act.act})`
                        : `game.travelToMap('${t}'${portalOpts(t)})`;
                    return `<div class="map-pin unlocked${danger}" style="left: ${lm.x}%; top: ${lm.y}%;"
                        onclick="${click}">
                        <span class="pin-icon"><i class="fa fa-${lm.icon}"></i></span>
                        <span class="pin-name">${lm.name}</span>
                        ${costTag}
                        ${sideTag}
                        ${map.dangerText ? `<span class="pin-req pin-danger">${map.dangerText}</span>` : ''}
                    </div>`;
                }
                // 已发现·锁定：写明条件（「需武者中期」）
                return `<div class="map-pin locked ${labelCls}" style="left: ${lm.x}%; top: ${lm.y}%;">
                    <span class="pin-icon"><i class="fa fa-${lm.icon}"></i></span>
                    <span class="pin-name">${lm.name}</span>
                    ${map.unlockText ? `<span class="pin-req">${map.unlockText}</span>` : ''}
                </div>`;
            }).join('');
            // 宗门 pin：主岛页才有（家）
            const sectPin = p.id === 'main' ? (() => {
                const sectLm = landmarks.sect || { x: 20, y: 60, name: '宗门', icon: 'home', label: 'down' };
                const sectTag = inSect ? '' : `<span class="pin-req pin-cost-free">免费</span>`;
                return `<div class="map-pin ${inSect ? 'current' : 'sect-home'} label-${sectLm.label}"
                    style="left: ${sectLm.x}%; top: ${sectLm.y}%;"
                    onclick="${inSect ? "document.getElementById('temp-map-modal')?.remove()" : "game.travelToMap('sect')"}">
                    <span class="pin-icon"><i class="fa fa-${sectLm.icon}"></i></span>
                    <span class="pin-name">${inSect ? '📍 ' : ''}${sectLm.name}</span>
                    ${sectTag}
                </div>`;
            })() : '';
            // 渲染时就写死 wm-page-active（2026-12-28 用户 report「打开要先选图才显示图」：
            // 之前的内联 <script> 激活当前页，但 showSimpleMapModal 走 innerHTML 注入——
            // innerHTML 里的 <script> 按规范不执行，激活从来没生效，打开面板全隐藏 → 只能手动点页签）
            return `<div class="world-map-container wm-page wm-page-${p.id}${p.id === activePage ? ' wm-page-active' : ''}">
                <div class="world-map-bg"><img src="Images/qstyle/${p.bg}.webp" alt="${p.label}地图" onerror="this.parentElement.style.opacity=0"></div>
                ${fogFor(p.id, holes)}
                <div class="world-map-fog-glow"></div>
                ${sectPin}
                ${pinsHtml}
            </div>`;
        }).join('')}`;

        const discoveredCount = maps.filter(m => m.isDiscovered).length;
        html += `
        <div class="text-center mt-4 p-3 rounded-lg bg-dark/50 border border-primary/10">
            <p class="text-sm text-light/70 flex items-center justify-center gap-4 flex-wrap">
                <span class="flex items-center gap-1.5">
                    <i class="fa fa-mouse-pointer text-primary text-xs"></i>
                    <span>点击地标前往</span>
                </span>
                <span class="w-px h-4 bg-primary/30"></span>
                <span class="flex items-center gap-1.5">
                    <i class="fa fa-bolt text-spirit text-xs"></i>
                    <span>${inSect ? '传送门出发：全部免费' : '传送按距离收费 · 10 灵石 + 10×站数'}</span>
                </span>
                <span class="w-px h-4 bg-primary/30"></span>
                <span class="flex items-center gap-1.5">
                    <i class="fa fa-map-marker text-life text-xs"></i>
                    <span>当前位置</span>
                </span>
                <span class="w-px h-4 bg-primary/30"></span>
                <span class="flex items-center gap-1.5">
                    <span class="text-teal-300 text-xs">🏠</span>
                    <span>宗门 = 回家（免费）</span>
                </span>
                <span class="w-px h-4 bg-primary/30"></span>
                <span class="flex items-center gap-1.5">
                    <i class="fa fa-compass text-amber-300/80 text-xs"></i>
                    <span>已探明 ${discoveredCount} / ${maps.length}</span>
                </span>
            </p>
            <p class="text-xs text-light/40 mt-2">迷雾深处尚有未知之地——提升境界、去未知的地方走走，会打听到它们的位置。</p>
        </div>`;

        // 显示在模态框中（激活当前世界页已在渲染时写死 wm-page-active / wm-tab-active，
        // 不再需要运行时脚本——innerHTML 里的 <script> 不执行，之前那段从未生效）
        this.showSimpleMapModal(html);
    }

    /**
     * 世界图页签切换（第四批 worldMapPages）：只切 CSS 类，不重建面板（迷雾/坐标都是静态渲染好的）。
     * 锁定页签没有 onclick，到不了这里。
     * @param {string} pageId worldMapPages[].id
     */
    _wmSwitchTab(pageId) {
        const modal = typeof document !== 'undefined' ? document.getElementById('temp-map-modal') : null;
        if (!modal) return;
        modal.querySelectorAll('.wm-page').forEach(el => el.classList.toggle('wm-page-active', el.classList.contains(`wm-page-${pageId}`)));
        modal.querySelectorAll('.wm-tab').forEach(el => el.classList.toggle('wm-tab-active', el.classList.contains(`wm-tab-${pageId}`)));
    }

    // 简单地图选择弹窗
    showSimpleMapModal(html) {
        // 创建临时模态框
        let modal = document.createElement('div');
        modal.id = 'temp-map-modal';
        modal.className = 'fixed inset-0 bg-ink/40 flex items-center justify-center z-50';
        modal.innerHTML = `
            <div class="relative bg-dark-card rounded-xl p-5 w-[95vw] max-w-5xl mx-4 max-h-[90vh] overflow-auto border border-primary/30 backdrop-blur-sm shadow-2xl">
                <!-- 装饰性背景 -->
                <div class="absolute top-0 right-0 w-72 h-72 bg-primary/5 rounded-full blur-3xl pointer-events-none"></div>
                <div class="absolute bottom-0 left-0 w-64 h-64 bg-spirit/5 rounded-full blur-3xl pointer-events-none"></div>
                <div class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-accent/3 rounded-full blur-3xl pointer-events-none"></div>

                <!-- 内容区域（2026-12-28 用户「传送阵不应该有第一个界面」：去掉「修仙世界」大标题横幅，点开就是世界地图本身） -->
                <div class="relative z-10">
                    ${html}
                </div>
                <!-- 关闭按钮 -->
                <button onclick="document.getElementById('temp-map-modal').remove()"
                    class="relative z-10 mt-4 w-full px-4 py-2.5 rounded-lg bg-paper-2 to-gray-500 text-white font-medium hover:opacity-80 transition-all hover:shadow-lg hover:shadow-gray-500/30 flex items-center justify-center gap-2">
                    <i class="fa fa-times"></i> 关闭地图
                </button>
            </div>
        `;
        document.body.appendChild(modal);

        // 点击背景关闭
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.remove();
            }
        });
    }

    // 检查保存的登录状态
    async loadUserFromSession() {
        // 防止无限跳转循环
        const redirectCount = parseInt(sessionStorage.getItem('redirectCount') || '0');
        if (redirectCount > 3) {
            console.error('检测到跳转循环，停止自动跳转');
            sessionStorage.removeItem('redirectCount');
            this.addBattleLog('登录状态异常，请刷新页面或手动登录');
            return;
        }

        try {
            // 从 localStorage 中获取 token 和用户信息
            const token = localStorage.getItem('cultivationToken');
            const userStr = localStorage.getItem('cultivationUser');

            if (token && userStr) {
                try {
                    const userInfo = JSON.parse(userStr);

                    // 设置用户信息（loadGame 需要检查登录状态）
                    this._user = {
                        loggedIn: true,
                        username: userInfo.username,
                        userId: userInfo.userId,
                        gender: userInfo.gender,
                        role: userInfo.role || 'player'
                    };

                    // 加载游戏状态（等待完成）
                    const loadResult = await this.loadGame();

                    // ✅ 如果加载失败，停止后续初始化
                    if (loadResult === null) {
                        console.error('游戏加载失败，停止初始化');
                        return;
                    }

                    // ✅ 清理存档中可能残留的临时数据（防止脏数据）
                    this.transientState.enemy = null;
                    this.transientState.enemies = [];
                    this.transientState.pets = [];
                    this.transientState.sceneMonsters = [];
                    this.transientState.battle = { inBattle: false, battleLog: [], battleMode: 'single', selectedTargetIndex: 0 };
                    console.log('✅ 已清理临时数据（enemy, enemies, pets, sceneMonsters, battle）');

                    // 登录成功，清除跳转计数
                    sessionStorage.removeItem('redirectCount');

                    // 显示登录成功消息
                    this.addBattleLog(`登录成功！欢迎回来，${userInfo.username}！`);

                    // 登录成功后初始化游戏
                    this.initAfterLogin();
                } catch (parseError) {
                    console.error('解析用户信息失败:', parseError);
                    // 清除无效的登录状态，但不立即跳转
                    localStorage.removeItem('cultivationToken');
                    localStorage.removeItem('cultivationUser');
                    this.addBattleLog('登录状态已过期，请重新登录');

                    // 记录跳转次数
                    sessionStorage.setItem('redirectCount', (redirectCount + 1).toString());

                    // 延迟跳转，避免循环
                    setTimeout(() => {
                        window.location.href = 'login.html';
                    }, 2000);
                }
            } else {
                // 未登录，延迟跳转到登录页面（给页面加载时间）
                console.log('未找到登录信息，2秒后跳转到登录页面');
                sessionStorage.setItem('redirectCount', (redirectCount + 1).toString());

                setTimeout(() => {
                    window.location.href = 'login.html';
                }, 2000);
            }
        } catch (error) {
            console.error('检查登录状态失败:', error);
            // 发生错误，清除状态并延迟跳转
            localStorage.removeItem('cultivationToken');
            localStorage.removeItem('cultivationUser');
            sessionStorage.setItem('redirectCount', (redirectCount + 1).toString());

            setTimeout(() => {
                window.location.href = 'login.html';
            }, 2000);
        }
    }
    
    // 更新管理员控制按钮的显示状态
    updateAdminControls() {
        const isAdmin = this._user.role === 'admin';
        console.debug("新功能，待开发！");
    }

    // 可复用的条形更新函数（统一更新条形和文本显示）
    // elementPrefix: 元素ID前缀，如 'hp' 或 'energy'
    // current: 当前值
    // max: 最大值
    // suffixes: { bar: '-bar', display: '-display' } 后缀配置（可选，使用默认值）
    updateProgressBar(elementPrefix, current, max, suffixes = { bar: '-bar', display: '-display' }) {
        // ✅ 委托给 UIManager 处理（渐进式重构）
        if (this.uiManager && typeof this.uiManager.updateProgressBar === 'function') {
            return this.uiManager.updateProgressBar(elementPrefix, current, max, suffixes);
        }

        // 降级方案：如果 UIManager 不可用，保留原有逻辑
        const percentage = max > 0 ? (current / max) * 100 : 0;

        // 更新条形宽度
        const barElement = document.getElementById(elementPrefix + suffixes.bar);
        if (barElement) {
            barElement.style.width = `${Math.min(percentage, 100)}%`;
        }

        // 更新文本显示
        const displayElement = document.getElementById(elementPrefix + suffixes.display);
        if (displayElement) {
            displayElement.textContent = `${Math.floor(current)}/${Math.floor(max)}`;
        }
    }

    // 更新UI显示（✅ 已重构为委托给 UIManager）
    updateUI() {
        // ✅ 性能优化：委托给 UIManager 的细粒度更新系统
        if (this.uiManager && typeof this.uiManager.forceUpdateAll === 'function') {
            return this.uiManager.forceUpdateAll();
        }

        // ⚠️ 降级方案：如果 UIManager 不可用，使用旧的完整更新逻辑
        console.warn('[性能警告] UIManager不可用，使用旧的updateUI方法');

        // 确保persistentState和resources对象存在
        if (!this.persistentState) {
            this.persistentState = {};
        }
        if (!this.persistentState.resources) {
            this.persistentState.resources = {
                spiritStones: 0,
                jade: 0,
                herbs: 0,
                iron: 0,
                breakthroughStones: 0
            };
        }
        if (!this.persistentState.player) {
            this.persistentState.player = {
                energy: 100,
                maxEnergy: 100
            };
        }

        // 更新灵力条（使用统一函数更新主页面和人物面板）
        const energyCurrent = this.persistentState.player.energy || 0;
        const energyMax = this.persistentState.player.maxEnergy || 100;
        this.updateProgressBar('energy', energyCurrent, energyMax);  // 主页面
        this.updateProgressBar('energy', energyCurrent, energyMax, { bar: '-bar-modal', display: '-display-modal' });  // 人物面板

        // 保留旧的 energy 元素兼容性
        const energyElement = document.getElementById('energy');
        if (energyElement) {
            energyElement.textContent = Math.floor(energyCurrent);
        }

        // 新增：更新max-energy显示
        const maxEnergyElement = document.getElementById('max-energy');
        if (maxEnergyElement) {
            maxEnergyElement.textContent = energyMax;
        }

        // ✅ v2.0资源系统重构：更新资源显示
        // 灵石（spiritStones）
        const spiritStonesElement = document.getElementById('spirit-stones');
        if (spiritStonesElement) {
            spiritStonesElement.textContent = Math.floor(this.persistentState.resources.spiritStones || 0);
        }

        // 灵草（herbs）
        const herbsElement = document.getElementById('herbs');
        if (herbsElement) {
            herbsElement.textContent = Math.floor(this.persistentState.resources.herbs || 0);
        }

        // 玄铁（iron）
        const ironElement = document.getElementById('iron');
        if (ironElement) {
            ironElement.textContent = Math.floor(this.persistentState.resources.iron || 0);
        }

        // 计算装备效果
        this.equipmentSystem.calculateEquipmentEffects();

        // 使用统一方法获取最终属性
        const stats = this.getActualStats();
        const statsBreakdown = this.getStatsBreakdown();  // 用于获取各部分加成
        const realmBonus = {
            attack: statsBreakdown.attack.realm,
            defense: statsBreakdown.defense.realm,
            hp: statsBreakdown.maxHp.realm,
            luck: statsBreakdown.luck.realm,
            speed: statsBreakdown.speed.realm
        };

        const finalAttack = stats.attack;
        const finalDefense = stats.defense;
        const finalHp = this.persistentState.player.hp;  // 当前血量直接使用
        const finalLuck = stats.luck;
        const finalSpeed = stats.speed;
        const finalMaxHp = stats.maxHp;

        // 更新玩家属性显示
        // （旧版这里还写 #level「境界 阶段名 N阶 X级」——index.html 没有这个元素，死代码；2026-12-19 删。
        //   可见等级由 updateCharacterModal（#level-modal）/ UIManager.updateRealmInfo（顶栏）从 getLevelDisplay 取）
        const expElement = document.getElementById('exp');
            if (expElement) {
                expElement.textContent = this.persistentState.player.exp;
            }
            const maxExpElement = document.getElementById('max-exp');
            if (maxExpElement) {
                maxExpElement.textContent = this.persistentState.player.maxExp;
            }
            // 更新经验条
            const expBarElement = document.getElementById('exp-bar');
            if (expBarElement) {
                const expPercentage = (this.persistentState.player.exp / this.persistentState.player.maxExp) * 100;
                expBarElement.style.width = `${Math.min(expPercentage, 100)}%`;
            }
            // 更新突破石显示
            const breakthroughStonesElement = document.getElementById('breakthrough-stones');
            if (breakthroughStonesElement) {
                breakthroughStonesElement.textContent = `${this.persistentState.resources.breakthroughStones || 0}`;
            }
            // 更新仙玉显示
            const jadeElement = document.getElementById('jade');
            if (jadeElement) {
                jadeElement.textContent = `${this.persistentState.resources.jade || 0}`;
            }
            // 更新VIP等级显示
            const vipBadgeElement = document.getElementById('nav-vip-badge');
            if (vipBadgeElement) {
                const vipLevel = this.persistentState.vip?.level || 0;
                const vipInfo = this.vipSystem.getVIPInfo();
                vipBadgeElement.textContent = vipLevel > 0 ? `VIP${vipLevel}·${vipInfo.label}` : '';
                vipBadgeElement.style.display = vipLevel > 0 ? 'flex' : 'none';
            }
            // 更新突破按钮状态
            this.updateBreakthroughState();

            const attackElement = document.getElementById('attack');
            if (attackElement) {
                const baseAttack = this.persistentState.player.baseAttack || (this.persistentState.player.attack - this.equipmentEffects.attack);
                const baseFinalAttack = baseAttack + this.equipmentEffects.attack;
                if (this.persistentState.player.tempAttack) {
                    attackElement.innerHTML = `${Math.floor(baseFinalAttack)}<span class="text-yellow-400">(${Math.floor(finalAttack)})</span>`;
                } else {
                    attackElement.textContent = Math.floor(finalAttack);
                }
                // 主UI使用简化版tooltip（纯文本）
                attackElement.title = this.getStatTooltipPlain('attack');
            }
            const defenseElement = document.getElementById('defense');
            if (defenseElement) {
                const baseDefense = this.persistentState.player.baseDefense || (this.persistentState.player.defense - this.equipmentEffects.defense);
                const baseFinalDefense = baseDefense + this.equipmentEffects.defense;
                if (this.persistentState.player.tempDefense) {
                    defenseElement.innerHTML = `${Math.floor(baseFinalDefense)}<span class="text-yellow-400">(${Math.floor(finalDefense)})</span>`;
                } else {
                    defenseElement.textContent = Math.floor(finalDefense);
                }
                // 主UI使用简化版tooltip（纯文本）
                defenseElement.title = this.getStatTooltipPlain('defense');
            }
            const hpDisplayElement = document.getElementById('hp-display');
            if (hpDisplayElement) {
                hpDisplayElement.textContent = `${Math.floor(finalHp)}/${Math.floor(finalMaxHp)}`;
            }

            // 保留旧的 hp 元素兼容性（某些地方可能还在使用）
            const hpElement = document.getElementById('hp');
            if (hpElement) {
                hpElement.textContent = Math.floor(finalHp);
            }

            // 更新血条（使用统一函数更新主页面和人物面板）
            this.updateProgressBar('hp', finalHp, finalMaxHp);  // 主页面
            this.updateProgressBar('hp', finalHp, finalMaxHp, { bar: '-bar-modal', display: '-display-modal' });  // 人物面板

            // 新增：更新max-hp显示
            const maxHpElement = document.getElementById('max-hp');
            if (maxHpElement) {
                maxHpElement.textContent = Math.floor(finalMaxHp);
            }

            // 新增：更新导航栏境界显示
            if (this.metadata.realmConfig) {
                const realm = this.persistentState.player.realm;
                const realmName = this.metadata.realmConfig[realm.currentRealm].name;
                const stageConfig = this.metadata.realmConfig[realm.currentRealm].stages[realm.currentStage - 1];
                const stageName = stageConfig.name;

                // 更新导航栏境界
                const navRealmName = document.getElementById('nav-realm-name');
                if (navRealmName) {
                    navRealmName.textContent = `${realmName}期`;
                }
                const navRealmStage = document.getElementById('nav-realm-stage');
                if (navRealmStage) {
                    navRealmStage.textContent = `· ${stageName}`;
                }
                // 更新境界阶数
                const navRealmLevel = document.getElementById('nav-realm-level');
                if (navRealmLevel) {
                    navRealmLevel.textContent = `（${realm.currentStage}阶）`;
                }

                // 更新人物面板境界显示
                const realmDisplay = document.getElementById('realm-display');
                if (realmDisplay) {
                    realmDisplay.textContent = `${realmName}期 · ${stageName}`;
                }
            }
            const luckElement = document.getElementById('luck');
            if (luckElement) {
                const baseLuck = this.persistentState.player.baseLuck || (this.persistentState.player.luck - this.equipmentEffects.luck);
                const baseFinalLuck = baseLuck + this.equipmentEffects.luck + realmBonus.luck;
                if (this.persistentState.player.tempLuck) {
                    luckElement.innerHTML = `${Math.floor(baseFinalLuck)}<span class="text-yellow-400">(${Math.floor(finalLuck)})</span>`;
                } else {
                    luckElement.textContent = Math.floor(finalLuck);
                }
            }
            const speedElement = document.getElementById('speed');
            if (speedElement) {
                const baseSpeed = this.persistentState.player.baseSpeed || (this.persistentState.player.speed - (this.equipmentEffects.speed || 0));
                const baseFinalSpeed = baseSpeed + (this.equipmentEffects.speed || 0) + (realmBonus.speed || 0);
                if (this.persistentState.player.tempSpeed) {
                    speedElement.innerHTML = `${Math.floor(baseFinalSpeed)}<span class="text-yellow-400">(${Math.floor(finalSpeed)})</span>`;
                } else {
                    speedElement.textContent = Math.floor(finalSpeed);
                }
            }

            // 更新暴击率显示（使用getActualStats获取小数格式，乘100显示百分比）
            const criticalRateElement = document.getElementById('critical-rate');
            if (criticalRateElement) {
                const criticalRate = stats.criticalRate;
                criticalRateElement.textContent = Math.floor(criticalRate * 100);
            }

        // 更新战力显示
        const combatPower = this.calculatePlayerCombatPower();
        const cpElement = document.getElementById('combat-power');
        if (cpElement) cpElement.textContent = combatPower.toLocaleString();
        const cpModalElement = document.getElementById('combat-power-modal');
        if (cpModalElement) cpModalElement.textContent = combatPower.toLocaleString();
        
        // 更新人物装备显示
        if (this.equipmentPanel) this.equipmentPanel.updateCharacterEquipmentDisplay();
        
        // 更新挂机时间显示
        const afkTimeElement = document.getElementById('afk-time');
        if (afkTimeElement) {
            afkTimeElement.textContent = this.formatTime(this.persistentState.settings.afkTime);
        }

        // 更新战斗日志
        this.updateBattleLog();
        
        // 更新用户信息
        const currentUserNav = document.getElementById('current-user-nav');
        const survivorName = document.getElementById('survivor-name');

        if (currentUserNav && this._user.username) {
            currentUserNav.textContent = this._user.username;
        }
        if (survivorName && this._user.username) {
            survivorName.textContent = this._user.username;
        }
        
        // 更新精炼信息
        if (this.equipmentPanel) this.equipmentPanel.updateRefineInfo(this.selectedRefineSlot);
        
    }
    
    // 格式化时间
    formatTime(seconds) {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    
    // 开始属性恢复（生命/灵力）
    startStatRegeneration() {
        this.timers.resourceTimer = setInterval(() => {
            this.regeneratePlayerStats();
        }, 1000);
    }

    // 停止战斗音乐（移至 audio.js）
    stopBattleMusic() {
        // placeholder to avoid undefined calls
    }

    // 玩家属性自动恢复（生命/灵力）。
    // 2026-12-23 资源墙 §10.1①：战斗中暂停【基础】自动回复（0.5% 血 / 2% 蓝每秒）——损血损耗必须能攒起来，
    // 否则墙被秒级回复擦掉（打 190 级怪损 96% 一会儿就满了）。装备自带 hpRegen / energyRegen 保留：
    // 装备续航是 build 价值（投入越多越强），也是战斗内唯一的回复手段（配合药剂每场 3 瓶）。
    // 地图行走 / 挂机（不在战斗中）完全不受影响。
    regeneratePlayerStats() {
        if (this.transientState?.battle?.inBattle) return;   // 战斗中：基础回复停，装备回复走 CombatEngine 内部结算
        // 生命自动恢复（百分比恢复）
        const actualMaxHp = this.getActualStats().maxHp;
        if (this.persistentState.player.hp < actualMaxHp) {
            // 基础恢复0.5% + 装备加成百分比
            const hpRegenPercent = 0.5 + (this.equipmentEffects?.hpRegen || 0);
            const hpRegenRate = actualMaxHp * hpRegenPercent / 100;
            this.persistentState.player.hp = Math.min(
                this.persistentState.player.hp + hpRegenRate,
                actualMaxHp  // 恢复到加成后的最大血量
            );
        }

        // 灵力自动恢复（百分比恢复）
        const actualMaxEnergy = this.getActualStats().maxEnergy || this.persistentState.player.maxEnergy;
        if (this.persistentState.player && this.persistentState.player.energy !== undefined) {
            if (this.persistentState.player.energy < actualMaxEnergy) {
                // 基础恢复2% + 装备加成（energyRegen已是小数格式，乘100转为百分比）
                const stats = this.getActualStats();
                const baseRegenPercent = 2;
                const equipRegenBonus = (stats.energyRegen || 0) * 100; // 小数转百分比
                const energyRegenPercent = baseRegenPercent + equipRegenBonus;
                const energyRegenRate = actualMaxEnergy * energyRegenPercent / 100;
                this.persistentState.player.energy = Math.min(
                    this.persistentState.player.energy + energyRegenRate,
                    actualMaxEnergy
                );
            }
        } else {
            // 确保灵力属性存在
            if (!this.persistentState.player) {
                this.persistentState.player = {};
            }
            if (this.persistentState.player.energy === undefined) {
                this.persistentState.player.energy = 100;
            }
            if (this.persistentState.player.maxEnergy === undefined) {
                this.persistentState.player.maxEnergy = 100;
            }
        }

        // ✅ 细粒度UI更新：只更新血条和灵力显示（不使用forceUpdateAll）
        if (this.uiManager) {
            this.uiManager.updateHealthBars();
            this.uiManager.updateEnergyDisplay();
        } else {
            // 降级方案
            this.updateHealthBars();
        }
    }
    

    // 绑定事件
    bindEvents() {
        
        // 安全的事件绑定函数
        const bindEvent = (selector, event, callback) => {
            try {
                const element = document.querySelector(selector);
                if (element) {
                    element.addEventListener(event, callback);
                    (`成功绑定 ${event} 事件到 ${selector}`);
                } else {
                    (`未找到元素 ${selector}`);
                }
            } catch (error) {
                console.error(`绑定事件到 ${selector} 时出错:`, error);
            }
        };
        
        // 离开战斗按钮（v2.0 不显示，离开走右下逃跑；保留绑定以防外部触发）
        bindEvent('#close-battle-modal', 'click', () => {
            this.fleeBattle();
        });

        // 攻击按钮
        bindEvent('#attack-btn', 'click', () => {
            // 多敌人战斗模式：设置目标后走现有攻击流程
            if (this.transientState.battle.battleMode === 'multi') {
                const targetIndex = this.transientState.battle.selectedTargetIndex || 0;
                const target = this.transientState.enemies?.[targetIndex];
                const targetMesh = this.battleScene?.battleEnemies?.[targetIndex];
                if (!target || target.hp <= 0) {
                    this.addBattleLog('无效目标！');
                    return;
                }
                // 临时设置单敌人上下文，复用现有attackEnemy完整动画
                this.transientState.enemy = target;
                if (this.battleScene) {
                    this.battleScene.enemy = targetMesh;
                }
                this.attackEnemy();
            } else {
                // 单敌人模式：普通攻击
                this.attackEnemy();
            }
        });

        // 自动战斗按钮 - 打开配置弹窗
        bindEvent('#auto-battle-btn', 'click', () => {
            this.openAutoBattleModal();
        });

        // 自动战斗配置弹窗
        bindEvent('#close-auto-battle-modal', 'click', () => {
            this.closeAutoBattleModal();
        });

        // 点击弹窗外部关闭
        const autoBattleModal = document.getElementById('auto-battle-modal');
        if (autoBattleModal) {
            autoBattleModal.addEventListener('click', (e) => {
                if (e.target === autoBattleModal) {
                    this.closeAutoBattleModal();
                }
            });
        }

        // 弹窗内的自动战斗目标颜色设置
        bindEvent('#modal-auto-battle-green', 'change', () => {
            this.updateAutoBattleTargetColorsFromModal();
        });
        bindEvent('#modal-auto-battle-yellow', 'change', () => {
            this.updateAutoBattleTargetColorsFromModal();
        });
        bindEvent('#modal-auto-battle-red', 'change', () => {
            this.updateAutoBattleTargetColorsFromModal();
        });
        bindEvent('#modal-auto-battle-purple', 'change', () => {
            this.updateAutoBattleTargetColorsFromModal();
        });
        // §11.1D：等级压制上限开关（勾 = 1.5 / 不勾 = 0 关闭）
        bindEvent('#modal-auto-battle-level-cap', 'change', () => {
            this.updateAutoBattleTargetColorsFromModal();
        });

        // 攻击速度三档单选（2026-12-28 自动战斗速度调节）：change → 存档 + 调度器热生效
        for (const id of ['modal-auto-battle-speed-slow', 'modal-auto-battle-speed-normal', 'modal-auto-battle-speed-fast']) {
            bindEvent(`#${id}`, 'change', (e) => {
                if (e?.target?.checked) this.setAutoBattleInterval(Number(e.target.value));
            });
        }

        // 弹窗内的开始/停止自动战斗按钮
        bindEvent('#modal-toggle-auto-battle-btn', 'click', () => {
            this.toggleAutoBattle();
        });

        // 手动攻击按钮
        bindEvent('#manual-attack-btn', 'click', () => {
            if (this.transientState.battle.battleMode === 'multi') {
                const targetIndex = this.transientState.battle.selectedTargetIndex || 0;
                const target = this.transientState.enemies?.[targetIndex];
                const targetMesh = this.battleScene?.battleEnemies?.[targetIndex];
                if (!target || target.hp <= 0) {
                    this.addBattleLog('无效目标！');
                } else {
                    this.transientState.enemy = target;
                    if (this.battleScene) this.battleScene.enemy = targetMesh;
                    this.attackEnemy();
                }
            } else {
                this.attackEnemy();
            }
            this.closeAutoBattleModal();
        });

        // 头像下拉菜单（状态条）：点头像切换，点菜单项执行，点外部收起
        bindEvent('#character-info-trigger', 'click', (e) => {
            const menu = document.getElementById('avatar-menu');
            if (!menu) return;
            // 菜单已展开时再点头像 → 收起，不打开人物详情；收起状态下点击 → 展开菜单
            if (!menu.classList.contains('open')) {
                e.stopPropagation();
                menu.classList.add('open');
                this._avatarMenuOpen = true;
                return;
            }
            menu.classList.remove('open');
            this._avatarMenuOpen = false;
        });
        document.addEventListener('click', (e) => {
            const menu = document.getElementById('avatar-menu');
            if (!menu || !menu.classList.contains('open')) return;
            if (menu.contains(e.target) || e.target.closest('#character-info-trigger')) return;
            menu.classList.remove('open');
            this._avatarMenuOpen = false;
        });
        bindEvent('#avatar-menu-character', 'click', () => {
            document.getElementById('avatar-menu')?.classList.remove('open');
            this.openCharacterModal();
        });

        // 退出登录 / 注销账号（从头像菜单进入）
        bindEvent('#avatar-menu-logout', 'click', () => {
            document.getElementById('avatar-menu')?.classList.remove('open');
            this.logout();
        });
        bindEvent('#avatar-menu-delete', 'click', () => {
            document.getElementById('avatar-menu')?.classList.remove('open');
            this.openDeleteAccountModal();
        });

        // 设置弹窗（S2 技能语音）：头像菜单「设置」打开；关闭按钮 / 点遮罩关；分段按钮选 voiceMode；range 调音量语速；试听
        bindEvent('#avatar-menu-settings', 'click', () => {
            document.getElementById('avatar-menu')?.classList.remove('open');
            this.openSettingsModal();
        });
        bindEvent('#close-settings-modal', 'click', () => this.closeSettingsModal());
        // §11.1C：越级攻击确认弹窗开关（勾 = 弹窗确认；不勾 = 直接开打，怪卡/名字牌档位标记仍显示）
        bindEvent('#settings-suppression-confirm', 'change', (e) => {
            const s = this.persistentState?.settings;
            if (!s) return;
            s.suppressionConfirm = e.target.checked;
            if (typeof this.saveGameState === 'function') this.saveGameState();
        });
        // S8.2：战斗震荡效果开关（勾 = 命中/技能/BOSS 抖屏；不勾 = cameraShake 入口直接短路）
        bindEvent('#settings-camera-shake', 'change', (e) => {
            const s = this.persistentState?.settings;
            if (!s) return;
            s.cameraShake = e.target.checked;
            if (typeof this.saveGameState === 'function') this.saveGameState();
        });
        const settingsModal = document.getElementById('settings-modal');
        if (settingsModal) {
            settingsModal.addEventListener('click', (e) => { if (e.target === settingsModal) this.closeSettingsModal(); });
        }
        document.querySelectorAll('[data-voice-mode]').forEach(btn => {
            btn.addEventListener('click', () => this.pickAudioVoiceMode(btn.getAttribute('data-voice-mode')));
        });
        document.querySelectorAll('[data-audio-key]').forEach(input => {
            const key = input.getAttribute('data-audio-key');
            // 地图音乐勾选框：读 checked（布尔），不走 range 的 parseFloat 路径
            if (key === 'mapBgmEnabled' && input.type === 'checkbox') {
                const applySwitch = () => {
                    if (!this.setAudioSetting('mapBgmEnabled', !!input.checked)) return;
                };
                input.addEventListener('change', applySwitch);
                return;
            }
            const apply = () => {
                if (!this.setAudioSetting(key, parseFloat(input.value))) return;
                const labelId = { voiceVolume: 'voice-volume-val', voiceRate: 'voice-rate-val', bgmVolume: 'bgm-volume-val', sfxVolume: 'sfx-volume-val' }[key];
                const label = labelId ? document.getElementById(labelId) : null;
                if (label) label.textContent = key === 'voiceRate' ? `${Number(input.value).toFixed(2)}×` : `${Math.round(parseFloat(input.value) * 100)}%`;
            };
            input.addEventListener('input', apply);
            input.addEventListener('change', apply);
        });
        bindEvent('#voice-preview-btn', 'click', () => this.previewVoice());

        // 注销账号弹窗
        bindEvent('#close-delete-account-modal', 'click', () => {
            this.closeDeleteAccountModal();
        });

        bindEvent('#cancel-delete-account', 'click', () => {
            this.closeDeleteAccountModal();
        });

        bindEvent('#confirm-delete-account', 'click', () => {
            this.confirmDeleteAccount();
        });

        // 点击弹窗外部关闭
        const deleteAccountModal = document.getElementById('delete-account-modal');
        if (deleteAccountModal) {
            deleteAccountModal.addEventListener('click', (e) => {
                if (e.target === deleteAccountModal) {
                    this.closeDeleteAccountModal();
                }
            });
        }

        // 自动战斗目标颜色设置（导航栏 - 保留兼容性）
        bindEvent('#auto-battle-green', 'change', () => {
            this.updateAutoBattleTargetColors();
        });
        bindEvent('#auto-battle-yellow', 'change', () => {
            this.updateAutoBattleTargetColors();
        });
        bindEvent('#auto-battle-red', 'change', () => {
            this.updateAutoBattleTargetColors();
        });

        // ❌ 已移除自动挂机开关（v2.0 - 使用autoBattleSettings替代）
        // ❌ 已移除资源采集弹窗（v2.0资源系统重构）
        // bindEvent('#collect-resources-btn', 'click', () => {
        //     this.openCollectResourcesModal();
        // });

        // bindEvent('#close-collect-resources-modal', 'click', () => {
        //     this.closeCollectResourcesModal();
        // });

        // const collectModal = document.getElementById('collect-resources-modal');
        // if (collectModal) {
        //     collectModal.addEventListener('click', (e) => {
        //         if (e.target === collectModal) {
        //             this.closeCollectResourcesModal();
        //         }
        //     });
        // }

        // ❌ 已移除自动采集checkbox的事件绑定（v2.0资源系统重构）
        // bindEvent('#modal-auto-collect-spiritWood', 'change', () => { ... });
        // bindEvent('#modal-auto-collect-blackIron', 'change', () => { ... });
        // bindEvent('#modal-auto-collect-spiritCrystal', 'change', () => { ... });

        // ❌ 已移除自动采集按钮事件（v2.0资源系统重构）
        // bindEvent('#modal-toggle-auto-collect-btn', 'click', () => {
        //     this.toggleAutoCollect();
        // });

        // ❌ 已移除手动采集按钮事件绑定（v2.0资源系统重构）
        // 资源现在只能通过资源副本获取

        // 灵石商店：2026-12-19 起只在宗门坊市开（_sectOpen action=shop），dock 按钮已删
        bindEvent('#close-shop-modal', 'click', () => {
            this.closeShopModal();
        });

        // 点击商店弹窗外部关闭
        const shopModal = document.getElementById('shop-modal');
        if (shopModal) {
            shopModal.addEventListener('click', (e) => {
                if (e.target === shopModal) {
                    this.closeShopModal();
                }
            });
        }

        // ==================== 充值卡密：2026-12-19 起入口在仙玉商店里（#vip-shop-recharge-btn，宗门仙玉阁开），dock 充值按钮已删 ====================
        bindEvent('#vip-shop-recharge-btn', 'click', () => {
            this.closeVIPShopModal();
            this.openRechargeModal();
        });
        bindEvent('#close-recharge-modal', 'click', () => {
            this.closeRechargeModal();
        });
        const rechargeModal = document.getElementById('recharge-modal');
        if (rechargeModal) {
            rechargeModal.addEventListener('click', (e) => {
                if (e.target === rechargeModal) this.closeRechargeModal();
            });
        }
        // 卡密兑换：按钮 + 输入框回车（旧版是 HTML 里的 inline onclick / onkeydown）
        bindEvent('#recharge-submit-btn', 'click', () => {
            this.confirmRecharge();
        });
        bindEvent('#recharge-code-input', 'keydown', (e) => {
            if (e.key === 'Enter') this.confirmRecharge();
        });

        // ==================== 仙玉商店：2026-12-19 起只在宗门仙玉阁开（_sectOpen action=jade），dock 按钮已删 ====================
        bindEvent('#close-vip-shop-modal', 'click', () => {
            this.closeVIPShopModal();
        });
        const vipShopModal = document.getElementById('vip-shop-modal');
        if (vipShopModal) {
            vipShopModal.addEventListener('click', (e) => {
                if (e.target === vipShopModal) this.closeVIPShopModal();
            });
        }
        // 仙玉商品购买：事件委托（和灵石商店一致，按钮 data-item-id）
        bindEvent('#vip-shop-items', 'click', (e) => {
            const btn = e.target.closest('.q-buy');
            if (!btn || btn.classList.contains('q-buy-disabled')) return;
            const itemId = btn.dataset.itemId;
            if (itemId) this.buyVIPItem(itemId);
        });

        // 图鉴：2026-12-19 起只在宗门图鉴阁开（game.js::_sectOpen action=collection），dock 按钮已删
        bindEvent('#close-collection-modal', 'click', () => {
            this.closeCollectionModal();
        });
        const collectionModal = document.getElementById('collection-modal');
        if (collectionModal) {
            collectionModal.addEventListener('click', (e) => {
                if (e.target === collectionModal) this.closeCollectionModal();
            });
        }
        bindEvent('#collection-enemy-tab', 'click', () => {
            this.renderCollection('enemy');
        });
        bindEvent('#collection-equip-tab', 'click', () => {
            this.renderCollection('equipment');
        });
        bindEvent('#collection-pet-tab', 'click', () => {
            this.renderCollection('pet');
        });
        // 图鉴子 tab（境界 / 副本 / 品质）：事件委托，按钮 data-realm / data-rarity（旧版 inline onclick="game.renderCollection(...)"）
        bindEvent('#collection-subtabs', 'click', (e) => {
            const btn = e.target.closest('.q-tab[data-realm]');
            if (!btn) return;
            const tab = document.getElementById('collection-enemy-tab')?.classList.contains('active') ? 'enemy'
                : document.getElementById('collection-pet-tab')?.classList.contains('active') ? 'pet' : 'equipment';
            const realm = Number(btn.dataset.realm);
            const rarity = Number(btn.dataset.rarity || 0);
            this.renderCollection(tab, realm, rarity);
        });

        // 宠物管理按钮
        bindEvent('#pet-manage-btn', 'click', () => {
            this.openPetManagementModal();
        });
        bindEvent('#close-pet-modal', 'click', () => {
            this.closePetManagementModal();
        });
        const petModal = document.getElementById('pet-management-modal');
        if (petModal) {
            petModal.addEventListener('click', (e) => {
                if (e.target === petModal) this.closePetManagementModal();
            });
        }
        // 灵兽卡片：一次 click 事件委托（旧版每张卡 / 每个按钮 inline onclick 拼实例 ID）
        // 按钮 data-action 分发；点卡片其它区域 = 预览
        bindEvent('#pet-management-content', 'click', (e) => {
            const btn = e.target.closest('[data-action]');
            if (btn) {
                const { action, petId } = btn.dataset;
                if (action === 'active') this.petSystem.setActivePet(petId);
                else if (action === 'rest') this.petSystem.setActivePet(null);
                else if (action === 'feed') { this.petSystem._handleFeed(petId); return; }
                else if (action === 'release') { this.petSystem._handleRelease(petId); return; }
                this.petSystem.renderPetManagementPanel();
                return;
            }
            const card = e.target.closest('.pet-card');
            const pet = card && this.persistentState.player.pets.owned.find(p => p.instanceId === card.dataset.petId);
            if (pet) this.petSystem.showPetPreview(pet);
        });

        // 退出登录：从头像菜单进入（绑定见上方「头像下拉菜单」）

        // 战斗日志面板（默认隐藏）：右下入口 / 标题栏 / 关闭按钮 → 显示隐藏切换；点面板外部收起；按 localStorage 恢复展开态
        bindEvent('#battle-log-fab', 'click', () => {
            this.toggleBattleLogWindow();
        });
        bindEvent('#battle-log-window .cursor-pointer', 'click', (e) => {
            if (e.target.closest('#close-battle-log-btn')) return; // 关闭按钮自己已处理
            this.toggleBattleLogWindow();
        });
        bindEvent('#close-battle-log-btn', 'click', () => {
            this.toggleBattleLogWindow(false);
        });
        document.addEventListener('pointerdown', (event) => {
            this.closeBattleLogIfOutside(event);
        });
        this.restoreBattleLogWindow();

        // 敌人身旁的双剑攻击按钮 #enemy-attack-btn 由 map.js::_focusEnemyOnMap / clearEnemyInfo 直接绑 onclick（有关注目标就出现）

        // 小地图弹窗切换
        bindEvent('#toggle-mini-map-btn', 'click', () => {
            this.toggleMiniMapPopup();
        });

        bindEvent('#close-mini-map-btn', 'click', () => {
            this.toggleMiniMapPopup(false);
        });
        // 小地图长条：点击走到对应位置；打开时强制重绘（隐藏期间跳过了绘制）
        bindEvent('#minimap-canvas', 'click', (e) => {
            this.onMiniMapClick(e);
        });
        bindEvent('#toggle-mini-map-btn', 'click', () => {
            this.renderMiniMap(true);
        });
        
        // 背包按钮
        bindEvent('#open-inventory-btn', 'click', () => {
            this.showInventory();
        });

        // 主线 / 每日 / 副本：2026-12-19 起只在宗门开（任务榜 / 日常 / 秘境建筑 → _sectOpen），dock 按钮已删
        bindEvent('#close-dungeon-list', 'click', () => {
            this.hideDungeonList();
        });
        bindEvent('#close-dungeon-complete', 'click', () => {
            this.closeDungeonComplete();
        });

        // ==================== 通用提示 / 确认 / 选择框（关闭事件只绑一次；旧版 showAlertModal / showSelectionModal 每次调用重写 .onclick） ====================
        // 确认框开着 → 按结果结算；否则只是普通提示框 → 直接关
        const settleAlert = (result) => {
            if (this._confirmResolve) this._confirmResolve(result);
            else this.hideAlertModal();
        };
        bindEvent('#close-alert-modal', 'click', () => settleAlert(true));
        bindEvent('#cancel-alert-modal', 'click', () => settleAlert(false));
        const alertModalEl = document.getElementById('alert-modal');
        if (alertModalEl) {
            alertModalEl.addEventListener('click', (e) => {
                if (e.target === alertModalEl) settleAlert(false);
            });
        }
        bindEvent('#close-selection-modal', 'click', () => this.hideSelectionModal());
        bindEvent('#cancel-selection', 'click', () => this.hideSelectionModal());
        const selectionModalEl = document.getElementById('selection-modal');
        if (selectionModalEl) {
            selectionModalEl.addEventListener('click', (e) => {
                if (e.target === selectionModalEl) this.hideSelectionModal();
            });
        }
        // 点遮罩关闭列表（通关界面是结果页，必须点「返回副本列表」，不給遮罩关闭）
        const dungeonListEl = document.getElementById('dungeon-list-container');
        if (dungeonListEl) {
            dungeonListEl.addEventListener('click', (e) => {
                if (e.target === dungeonListEl) this.hideDungeonList();
            });
        }

        // 关闭主线任务模态框
        bindEvent('#close-quest-modal', 'click', () => {
            this.mainQuestSystem.hideMainQuestPanel();
        });

        // 主线任务标签页切换（5 个 tab 统一由 this.switchQuestTab 管理；dailyQuest.showDailyQuestPanel 也走它）
        bindEvent('#quest-tab-current-btn', 'click', () => this.switchQuestTab('current'));
        bindEvent('#quest-tab-story-btn', 'click', () => this.switchQuestTab('story'));
        bindEvent('#quest-tab-side-btn', 'click', () => this.switchQuestTab('side'));
        bindEvent('#quest-tab-affinity-btn', 'click', () => this.switchQuestTab('affinity'));
        bindEvent('#quest-tab-daily-btn', 'click', () => this.switchQuestTab('daily'));

        // 剧情覆盖层点击翻页
        bindEvent('#story-overlay', 'click', (e) => {
            // 如果点到了选项按钮，忽略（由选项自己处理）
            if (e.target.closest('#story-choices')) return;
            this.mainQuestSystem.nextStoryPage();
        });

        // 境界突破（2026-12-29 用户定案：突破从技能树面板迁出 → 顶部 HUD 独立按钮 + 独立确认弹窗）
        bindEvent('#breakthrough-hud-btn', 'click', () => {
            this.openBreakthroughConfirmModal();
        });
        bindEvent('#close-breakthrough-confirm', 'click', () => {
            this.closeBreakthroughConfirmModal();
        });
        const breakthroughConfirmModal = document.getElementById('breakthrough-confirm-modal');
        if (breakthroughConfirmModal) {
            breakthroughConfirmModal.addEventListener('click', (e) => {
                if (e.target === breakthroughConfirmModal) this.closeBreakthroughConfirmModal();
            });
        }
        bindEvent('#breakthrough-confirm-btn', 'click', () => {
            const ok = this.attemptBreakthrough();
            if (ok) this.closeBreakthroughConfirmModal();
            // 失败：attemptBreakthrough 自己弹 warning，弹窗保持打开（需求清单已说明缺什么）
        });

        // 技能装备配置（2026-12-29 用户定案：顶部「技能」= 独立配置界面，四槽位点选即装备；
        // 修炼升级走宗门修炼室建筑——地图上修炼室有可升级「!」角标，点建筑进技能树面板）
        bindEvent('#skill-config-btn', 'click', () => {
            this.openSkillConfigModal();
        });
        bindEvent('#close-skill-config-modal', 'click', () => {
            this.closeSkillConfigModal();
        });
        // 点击遮罩关闭
        const skillConfigModal = document.getElementById('skill-config-modal');
        if (skillConfigModal) {
            skillConfigModal.addEventListener('click', (e) => {
                if (e.target === skillConfigModal) {
                    this.closeSkillConfigModal();
                }
            });
        }

        // 关闭技能树模态窗口（2026-12-27：删掉下面的重复绑定块——关一次面板走两遍 close）
        bindEvent('#close-skill-tree-modal', 'click', () => {
            this.closeSkillTreeModal();
        });

        // 点击模态窗口外部关闭
        const skillTreeModal = document.getElementById('skill-tree-modal');
        if (skillTreeModal) {
            skillTreeModal.addEventListener('click', (e) => {
                if (e.target === skillTreeModal) {
                    this.closeSkillTreeModal();
                }
            });
        }

        // 人物详情弹框：从头像菜单进入（绑定见上方「头像下拉菜单」）

        // 关闭人物详情弹框
        bindEvent('#close-character-modal', 'click', () => {
            this.closeCharacterModal();
        });

        // 点击人物弹框外部关闭
        const characterModal = document.getElementById('character-modal');
        if (characterModal) {
            characterModal.addEventListener('click', (e) => {
                if (e.target === characterModal) {
                    this.closeCharacterModal();
                }
            });
        }

        // 人物弹框内的装备槽点击
        document.querySelectorAll('.equipment-slot-modal').forEach(slot => {
            slot.addEventListener('click', () => {
                const selectedSlot = slot.dataset.slot;
                this.selectedRefineSlot = selectedSlot;
                // 更新精炼信息
                if (this.equipmentPanel) this.equipmentPanel.updateRefineInfoModal(selectedSlot);
                // 更新选中样式
                document.querySelectorAll('.equipment-slot-modal').forEach(s => {
                    s.classList.remove('border-accent', 'border-gold', 'selected');
                    s.classList.add('border-primary/30');
                });
                slot.classList.remove('border-primary/30');
                slot.classList.add('border-gold');
                // 选中态用 box-shadow 金环（.q-slot.selected）：描边色被 equipment.updateSingleEquipmentSlot 按品质内联写入，class 盖不住
                slot.classList.add('selected');
                // 「背包」页跟着换部位
                if (this.equipTab === 'bag') this.renderEquipBagList();
            });

            // 双击装备槽脱下装备（走唯一入口 unequip；空槽 / 背包满由它日志 + 返回 reason）
            slot.addEventListener('dblclick', () => {
                this.unequipSelectedSlot(slot.dataset.slot);
            });
        });

        // 人物面板「精炼 / 背包」页签 + 卸下按钮 + 背包入口（2026-12-21 B 方案）
        bindEvent('#equip-tab-btn-refine', 'click', () => { this.switchEquipTab('refine'); });
        bindEvent('#equip-tab-btn-bag', 'click', () => { this.switchEquipTab('bag'); });
        bindEvent('#unequip-slot-btn-modal', 'click', () => { this.unequipSelectedSlot(); });
        // 背包按钮：2026-12-23 移除人物面板独立入口（顶部 HUD #open-inventory-btn 已覆盖完整背包；面板内「背包」页签覆盖按部位浏览）

        // 人物弹框内的精炼按钮
        bindEvent('#refine-weapon-btn-modal', 'click', () => {
            const slot = this.selectedRefineSlot || 'weapon';
            this.equipmentSystem.refineEquipment(slot);
            if (this.equipmentPanel) this.equipmentPanel.updateRefineInfoModal(slot);
            if (this.equipTab === 'bag') this.renderEquipBagList();
        });

        // 人物弹框内的刷新按钮
        bindEvent('#refresh-equipment-btn-modal', 'click', () => {
            const slot = this.selectedRefineSlot || 'weapon';
            this.equipmentSystem.previewRefreshStats(slot);
        });

        // 修炼室（技能树面板）内的突破按钮已随「突破/技能修炼分离」删除（2026-12-29 用户定案）：
        // 突破走顶部 HUD 按钮 + 独立确认弹窗

        // 人物弹框内的自动装备按钮
        bindEvent('#auto-equip-btn-modal', 'click', () => {
            this.equipmentSystem.autoEquipBestGear();
        });

        // 关闭技能详情面板（2026-12-29 删除死绑定：原详情关闭按钮 id 在 HTML 里不存在，
        // bindEvent 对缺失元素静默跳过；详情面板的复位现在只由 closeSkillTreeModal 统一做）

        // 为装备槽位添加点击事件
        try {
            const equipmentSlots = document.querySelectorAll('.equipment-slot');
            equipmentSlots.forEach(slot => {
                slot.addEventListener('click', () => {
                        const selectedSlot = slot.dataset.slot;
                        if (this.equipmentPanel) this.equipmentPanel.updateRefineInfo(selectedSlot);
                        // 存储当前选中的装备槽位
                        this.selectedRefineSlot = selectedSlot;
                        // 更新装备槽位的样式
                        document.querySelectorAll('.equipment-slot').forEach(s => {
                            s.classList.remove('border-accent');
                        });
                        slot.classList.add('border-accent');
                    });
                
                // 双击卸下（走唯一入口 unequip）
                slot.addEventListener('dblclick', () => {
                    this.unequipItem(slot.dataset.slot);
                });
            });
            (`成功绑定 ${equipmentSlots.length} 个装备槽位事件`);
        } catch (error) {
            console.error('绑定装备槽位事件时出错:', error);
        }
        
        // 精炼装备按钮
        bindEvent('#refine-weapon-btn', 'click', () => {
            const slot = this.selectedRefineSlot || 'weapon';
            this.equipmentSystem.refineEquipment(slot);
        });

        // 刷新装备属性按钮
        bindEvent('#refresh-equipment-btn', 'click', () => {
            const slot = this.selectedRefineSlot || 'weapon';
            this.equipmentSystem.previewRefreshStats(slot);
        });



        // 一键装备最好的装备按钮
        bindEvent('#auto-equip-btn', 'click', () => {
            this.equipmentSystem.autoEquipBestGear();
        });
        
        // 特殊技按钮
        bindEvent('#skill-0', 'click', () => {
            this.useSkill();
        });

        bindEvent('#skill-1', 'click', () => {
            this.useSkill();
        });

        bindEvent('#skill-2', 'click', () => {
            this.useSkill();
        });


        bindEvent('#skill-3', 'click', () => {
            this.useSkill();
        });

        bindEvent('#skill-4', 'click', () => {
            this.useSkill();
        });

        bindEvent('#skill-5', 'click', () => {
            this.useSkill();
        });

        // 商店购买：事件委托（商品卡由 renderShop 从 metadata 生成，按钮带 data-item-id）
        bindEvent('#shop-items', 'click', (e) => {
            const btn = e.target.closest('.q-buy');
            if (!btn || btn.classList.contains('q-buy-disabled')) return;
            const itemId = btn.dataset.itemId;
            if (itemId) this.buyShopItem(itemId);
        });
        
        // 注销账号按钮
        bindEvent('#delete-account-btn', 'click', () => {
            this.deleteAccount();
        });

        // 刷新敌人按钮
        bindEvent('#refresh-enemy-btn', 'click', () => {
            // 重新布点 + 重建卷轴场景（只调 generateMiniMap 的话画面还是旧怪，打不死）
            this.refreshSceneEnemies();
        });

        // 召唤任务Boss按钮
        bindEvent('#spawn-quest-boss-btn', 'click', () => {
            this.forceSpawnQuestBoss();
        });

        // 地图移动按钮
        bindEvent('#travel-map-btn', 'click', () => {
            this.showMapSelectionPanel();
        });

        // 回宗门（野外显示；宗门里 CSS body.in-sect 隐藏）：0 灵力、不限相邻、不看境界
        bindEvent('#return-sect-btn', 'click', () => {
            if (this.isSectMap()) return;
            this.travelToMap('sect');
        });
        
        // 初始化所有按钮的tooltip
        this.initTooltips();
        
        // 添加键盘事件监听器，控制人物移动和关闭模态窗口
        document.addEventListener('keydown', (e) => {
            // ESC键关闭战斗模态
            if (e.key === 'Escape') {
                const battleModal = document.getElementById('battle-modal');
                if (battleModal && !battleModal.classList.contains('hidden')) {
                    this.closeBattleModal();
                    //this.restoreUILayout();
                    return;
                }
            }
            this.handleKeyPress(e);
        });

        // 键盘松开事件（飞行升降按键状态清除）
        document.addEventListener('keyup', (e) => {
            const key = e.key.toLowerCase();
            if (this.flyKeys) {
                if (key === 'q') this.flyKeys.q = false;
                if (key === 'e') this.flyKeys.e = false;
            }
        });
        
        // 添加页面卸载时保存数据的事件监听器
        window.addEventListener('beforeunload', () => {
            this._flushPlayTime();
            this.saveGameState({ keepalive: true });
        });

        // 存档统计：击杀数（battle:victory 是单敌 / 多敌全灭 / 副本三个来源的汇合点）
        if (typeof window !== 'undefined' && window.eventManager && window.PlayerStats) {
            window.eventManager.on('battle:victory', () => {
                window.PlayerStats.addKill(this.persistentState);
            });
        }
        // 章节门槛（2026-12-20）：野外打死本章 BOSS → 记达标，深入下一章的路开了（mapChapter.js::onChapterBossKilled）
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.on('battle:victory', (e) => {
                const enemy = e && e.data && e.data.enemy;
                if (!enemy || !enemy.isBoss || e.data.dungeonId) return;
                if (typeof this.onChapterBossKilled === 'function') this.onChapterBossKilled(enemy);
            });
        }

        // 添加定期保存机制
        setInterval(() => {
            this.saveGameState();
        }, 60000); // 每60秒自动保存

        // ==================== 资源副本事件绑定 ====================

        // 副本按钮委托事件（动态生成的按钮需要委托）
        document.addEventListener('click', (e) => {
            // 副本挑战按钮
            if (e.target.closest('.dungeon-btn')) {
                const btn = e.target.closest('.dungeon-btn');
                const dungeonId = btn.dataset.dungeon;
                const difficulty = btn.dataset.difficulty;

                if (dungeonId && difficulty && !btn.disabled) {
                    // 进入战斗前关掉列表（战斗壳 z 更高，但通关 / 退出后 showDungeonList 会重新打开）
                    this.hideDungeonList();
                    // 悟道秘境使用多敌人波次战斗
                    if (dungeonId === 'exp_dungeon') {
                        this.dungeon.enterWaveDungeon(dungeonId, difficulty);
                    } else {
                        this.dungeon.enterDungeon(dungeonId, difficulty);
                    }
                }
            }

            // 扫荡按钮
            if (e.target.closest('.sweep-btn')) {
                const btn = e.target.closest('.sweep-btn');
                const dungeonId = btn.dataset.dungeon;
                const difficulty = btn.dataset.difficulty;

                if (dungeonId && difficulty && !btn.disabled) {
                    this.dungeon.sweepDungeon(dungeonId, difficulty);
                }
            }

            // 退出副本按钮（在战斗场景中）
            if (e.target.closest('#exit-dungeon-btn')) {
                if (this.dungeon.currentDungeon) {
                    this.dungeon.exitDungeonManually();
                }
            }
        });
    }

    // 显示玩家被击败的动画（倒地效果）
    showPlayerDefeatedAnimation() {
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
    getExpRequiredForLevel(level = this.calculateTotalLevel()) {
        if (typeof window !== 'undefined' && window.Progression) {
            return window.Progression.expRequiredForLevel(level);
        }
        const lv = Math.max(1, Math.floor(Number(level) || 1));
        // 降级路径（无 Progression 的测试沙箱 / 旧环境）：与 Progression.EXP_EXPONENT 保持同值（改曲线两处同步）
        const exponent = (typeof Progression !== 'undefined' && Progression.EXP_EXPONENT) || 1.40;
        return Math.floor(40 * Math.pow(lv, exponent));
    }

    // 检查升级（支持一次获得大量经验连升多级）
    checkLevelUp() {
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
    triggerLevelUpAnimation() {
        const levelElement = document.getElementById('level-modal');
        if (levelElement) {
            levelElement.classList.add('level-up-animation');
            setTimeout(() => {
                levelElement.classList.remove('level-up-animation');
            }, 1000);
        }
    }
    
    // 当前角色 Q 版立绘（qart.js 资源表，与地图 / 战斗共用一套；旧 male/female-character-N.png 只有 1..5，化神境会拼出不存在的第 6 张）
    getCharacterArtUrl() {
        const QArt = typeof window !== 'undefined' ? window.QArt : null;
        if (this._user && this._user.loggedIn && this._user.gender && QArt && typeof QArt.heroUrl === 'function') {
            return QArt.heroUrl(this);
        }
        return 'Images/default-character.png';
    }

    // 根据性别更新人物形象
    updateCharacterBodyImage() {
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
    calculateRealmBonus() {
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
    getActualStats(opts = {}) {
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
    getPlayerPowerProfile() {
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
    getEnemyActualStats() {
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
    rollCritDamage(critDamageValue) {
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
    bindCustomTooltip(element, contentGetter) {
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
    getStatsBreakdown() {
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
    getStatTooltip(statName) {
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
    getStatTooltipPlain(statName) {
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
    calculateDiminishingValue(value, baseline, weightAbove, weightBelow) {
        if (value <= baseline) {
            return value * weightBelow;
        }
        return baseline * weightBelow + (value - baseline) * weightAbove;
    }

    /**
     * 计算战力（基于属性）
     * 百分比属性使用递减收益：超过阈值后收益减半
     */
    calculateCombatPower(stats) {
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
    calculatePlayerCombatPower() {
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
    getRefineLevels() {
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
    calculateEquipmentCombatPower(item, opts = {}) {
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
    calculateEnemyCombatPower(enemyInfo) {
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
    showCombatPowerChange(delta, oldPower = null, newPower = null) {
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
    showCombatPowerAnimation(oldPower, newPower, isPositive) {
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
    calculateTotalLevel() {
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
    getLevelDisplay() {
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
    getTotalLevelAt(inStageLevel, at = {}) {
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
    getBreakthroughTargetText() {
        const realm = this.persistentState?.player?.realm;
        const stageConfig = realm && this.metadata?.realmConfig?.[realm.currentRealm]?.stages?.[realm.currentStage - 1];
        const cap = stageConfig?.levelCap || 0;
        return `Lv.${this.getTotalLevelAt(cap)}（${stageConfig?.name || ''} ${cap}/${cap}）`;
    }

    /**
     * 突破按钮 tooltip / 面板提示的完整句（updateBreakthroughState 两处共用）
     */
    getBreakthroughHint() {
        return `需要达到 ${this.getBreakthroughTargetText()}才能突破`;
    }



    // 清理装备的colorClass属性

    
    // 获取突破所需突破石数量
    getRequiredBreakthroughStones(realmIndex, stage) {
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
    showBreakthroughReadyNotification() {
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
    openBreakthroughConfirmModal() {
        const modal = document.getElementById('breakthrough-confirm-modal');
        if (!modal) return;
        this._breakthroughConfirmOpen = true;
        this.updateBreakthroughConfirmModal();
        modal.classList.remove('hidden');
    }

    closeBreakthroughConfirmModal() {
        const modal = document.getElementById('breakthrough-confirm-modal');
        if (modal) modal.classList.add('hidden');
        this._breakthroughConfirmOpen = false;
    }

    /**
     * 突破资格判定（纯查询，无 DOM 写入）：updateBreakthroughState（驱动 UI）与
     * updateBreakthroughConfirmModal（填充弹窗）共用——两个方法互相调用会无限递归
     * （state 开窗时回调弹窗刷新、弹窗又要读状态），状态读取必须走这条无副作用通道。
     */
    _getBreakthroughEligibility() {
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
    updateBreakthroughConfirmModal() {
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
    attemptBreakthrough() {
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
    playBreakthroughFx(realmIndex, stageNum) {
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
    updateBreakthroughState() {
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

    // ==================== 技能装备配置（2026-12-29 用户定案：顶部「技能」= 独立配置界面） ====================
    // 战斗技能栏是 attack/defense/recovery/special 四个槽位（battle2d-ui.js::SKILL_TYPES），
    // 每槽从已学功法（skills.levels[id] > 0）里装备一个（skills.equipped[type] = 功法 id）。
    // 本面板只管「装备哪门功法」；升级/学习仍在宗门修炼室（技能树面板）。

    /**
     * 打开技能装备配置面板。战斗中锁入口（战斗内锁定配置是「突破/配置分离」定案的另一半——
     * 右键换技能已删，这个面板入口同理不许在战斗中开，堵住「战斗中换技能带干净冷却上场」的漏勺）。
     */
    openSkillConfigModal() {
        if (this.transientState?.battle?.inBattle) {
            this._skillConfigToast('战斗中无法更换技能配置', '请战前在顶部「技能」中配置', 'gold', 'fa-shield-halved');
            return;
        }
        const modal = document.getElementById('skill-config-modal');
        if (!modal) return;
        this.renderSkillConfigModal();
        modal.classList.remove('hidden');
    }

    closeSkillConfigModal() {
        const modal = document.getElementById('skill-config-modal');
        if (modal) modal.classList.add('hidden');
    }

    /**
     * 渲染四槽位配置界面：每槽列出该类型的**已学**功法卡（未学的不显示——学功法去修炼室），
     * 当前装备的高亮 + 「出战中」角标；点卡即装备（换装 = 覆盖该槽）。槽位无已学功法时给
     * 指路修炼室的空态。装备后重渲染本面板 + 刷新战斗技能栏（下一场战斗用新配置）。
     */
    renderSkillConfigModal() {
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
    _skillConfigIconUrl(tree) {
        const lv = this.persistentState.player.skills.levels?.[tree.id] || 0;
        const imageId = tree.levels?.[lv - 1]?.imageId ?? tree.baseImageId;
        const QArt = typeof window !== 'undefined' && window.QArt;
        return (QArt && typeof QArt.skillUrl === 'function') ? QArt.skillUrl(imageId) : `Images/skill-${imageId == null ? 1 : imageId}.jpg`;
    }

    /**
     * 装备功法到槽位（换装 = 覆盖）：写 skills.equipped[type]，提示 + 双面板刷新
     * （配置面板重渲染、战斗技能栏即时换图标——下一场战斗生效；战斗中走不到这里，入口已锁）。
     */
    equipSkillToSlot(type, skillTreeId) {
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
    _skillConfigToast(title, sub, tone, icon) {
        if (typeof window !== 'undefined' && typeof window.showToastMessage === 'function') {
            window.showToastMessage(title, sub, tone, icon);
        } else {
            console.log(`[技能配置] ${title} ${sub || ''}`);
        }
    }

    // ==================== 技能树系统 ====================

    // 打开技能树模态窗口
    openSkillTreeModal() {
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
    closeSkillTreeModal() {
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
    openCharacterModal() {
        const modal = document.getElementById('character-modal');
        if (modal) {
            modal.classList.remove('hidden');
            // 更新弹框内的数据
            this.updateCharacterModal();
            // 面板关闭期间可能已升级 / 获得突破石，重新计算突破按钮状态
            this.updateBreakthroughState();
            // 「精炼 / 背包」页签：恢复上次停在的页（默认精炼），背包页数据是打开时现算的
            this.switchEquipTab(this.equipTab || 'refine');
        }
    }

    // 关闭人物详情弹框
    closeCharacterModal() {
        const modal = document.getElementById('character-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // 更新人物详情弹框内容
    updateCharacterModal() {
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
    updateCharacterBodyImageModal() {
        const characterBodyModal = document.getElementById('character-body-modal');
        if (characterBodyModal) {
            characterBodyModal.src = this.getCharacterArtUrl();
        }
    }

    // 更新技能树模态窗口内容
    // 刷新技能树面板头部（境界 + 灵力）。updateSkillTreeModal 负责整个面板；本方法只动头部两个数字，
    // 供升级回调等局部刷新场景用（2026-12-27 bug fix：升级扣了灵力但头部不刷，玩家以为没生效）。
    _refreshSkillTreeHeader() {
        const realmEl = document.getElementById('skill-tree-realm');
        if (realmEl) {
            realmEl.textContent = (this.metadata.realmConfig?.[this.persistentState.player.realm.currentRealm]?.name || '未知境界') + '境';
        }
        const energyEl = document.getElementById('skill-tree-energy');
        if (energyEl) {
            energyEl.textContent = `${Math.floor(this.persistentState.player.energy)}/${this.persistentState.player.maxEnergy}`;
        }
    }

    updateSkillTreeModal() {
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
    generateRealmTabs() {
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
    showRealmSkillTree(realmIndex) {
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
    generateSkillNodes(realmIndex) {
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
    showSkillDetail(skillTree, realmIndex, nodeElement) {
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
    canUpgradeSkill(skillTree, currentLevel) {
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
    upgradeSkill(skillTreeId) {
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
    openAutoBattleModal() {
        const modal = document.getElementById('auto-battle-modal');
        if (modal) {
            this.syncAutoBattleSettingsToModal();
            modal.classList.remove('hidden');
        }
    }

    // 关闭自动战斗配置弹窗
    closeAutoBattleModal() {
        const modal = document.getElementById('auto-battle-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // 同步自动战斗设置到弹窗
    syncAutoBattleSettingsToModal() {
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
    toggleAutoBattle() {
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
    updateAutoBattleDockButton(enabled) {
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
    syncAutoBattleDockButton() {
        const s = this.persistentState && this.persistentState.settings && this.persistentState.settings.autoBattleSettings;
        this.updateAutoBattleDockButton(!!(s && s.enabled));
    }

    // 更新自动战斗目标颜色（从弹窗读取）
    updateAutoBattleTargetColorsFromModal() {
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
    openDeleteAccountModal() {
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
    closeDeleteAccountModal() {
        const modal = document.getElementById('delete-account-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // ========== 设置弹窗（S2 技能语音：battle-presentation.md §四.2） ==========
    // 入口在头像菜单「设置」。分段按钮选 voiceMode（off / tts / clip / both），range 调 voiceVolume / voiceRate / bgmVolume / sfxVolume。

    openSettingsModal() {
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

    closeSettingsModal() {
        document.getElementById('settings-modal')?.classList.add('hidden');
    }

    /** 按当前 settings.audio 刷新弹窗控件（高亮 voiceMode 分段、range 填值、百分比文案、支持提示） */
    _renderAudioSettings() {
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
    pickAudioVoiceMode(mode) {
        const ok = this.setAudioSetting('voiceMode', mode);
        if (!ok) return false;
        document.querySelectorAll('[data-voice-mode]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-voice-mode') === mode);
        });
        return true;
    }

    /** 试听：强制朗读一句（跳过 1.5s 节流）；voiceMode=off 提示先开启；没有中文音色提示不支持 */
    previewVoice() {
        const audio = this.persistentState?.settings?.audio;
        const vp = this.audioManager?.voicePlayer;
        const toast = (msg) => (typeof this.showToast === 'function' ? this.showToast(msg) : console.log(msg));
        if (!audio || audio.voiceMode === 'off') { toast('语音已关闭：先开启一种语音模式再试听'); return false; }
        if (!vp || !vp.hasZhVoice) { toast('浏览器语音：当前设备 / 浏览器没有中文音色，无法朗读'); return false; }
        return vp.speak('重击！万剑归宗！', { force: true });
    }

    // 确认注销账号
    confirmDeleteAccount() {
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
    openShopModal() {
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
    renderShop() {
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
    closeShopModal() {
        const modal = document.getElementById('shop-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    // ==================== VIP充值系统 ====================

    openRechargeModal() {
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

    closeRechargeModal() {
        const modal = document.getElementById('recharge-modal');
        if (modal) modal.classList.add('hidden');
    }

    // 兑换卡密（一张卡密对应一个档位，只能用一次；档位由服务端按卡密决定）
    async confirmRecharge() {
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
    _setRechargeMessage(msgEl, text, ok) {
        msgEl.textContent = text;
        msgEl.className = `recharge-message text-sm mt-2 ${ok ? 'q-msg-ok' : 'q-msg-err'}`;
    }

    // ==================== 仙玉商店 ====================

    openVIPShopModal() {
        const modal = document.getElementById('vip-shop-modal');
        if (modal) {
            this.renderVIPShopItems();
            modal.classList.remove('hidden');
        }
    }

    closeVIPShopModal() {
        const modal = document.getElementById('vip-shop-modal');
        if (modal) modal.classList.add('hidden');
    }

    // ==================== 图鉴系统 ====================

    openCollectionModal(tab) {
        const modal = document.getElementById('collection-modal');
        if (modal) modal.classList.remove('hidden');
        this.renderCollection(tab || 'enemy', 0, 0);
    }

    closeCollectionModal() {
        const modal = document.getElementById('collection-modal');
        if (modal) modal.classList.add('hidden');
    }

    openPetManagementModal() {
        const modal = document.getElementById('pet-management-modal');
        if (modal) modal.classList.remove('hidden');
        if (this.petSystem) this.petSystem.renderPetManagementPanel();
    }

    closePetManagementModal() {
        const modal = document.getElementById('pet-management-modal');
        if (modal) modal.classList.add('hidden');
        if (this.petSystem) this.petSystem.disposePetPreview();
    }

    renderCollection(tab, realmIdx = 0, rarityIdx = 0) {
        // 渲染逻辑在 collectionPanel.js（L3 Q 版重排抽出）；子 tab 点击走 #collection-subtabs 事件委托
        if (this.collectionPanel) this.collectionPanel.render(tab || 'enemy', realmIdx, rarityIdx);
    }

    // 购买仙玉商品
    buyVIPItem(itemId) {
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
    renderRechargePackages() {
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
    renderVIPShopItems() {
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
    updateAutoBattleTargetColors() {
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
    _getAutoBattleController() {
        if (this.autoBattleController) return this.autoBattleController;
        const AutoBattleControllerClass = typeof window !== 'undefined' ? window.AutoBattleController : null;
        if (!AutoBattleControllerClass) return null;
        this.autoBattleController = new AutoBattleControllerClass(this, {
            intervalMs: this.persistentState?.settings?.autoBattleSettings?.intervalMs,
        });
        return this.autoBattleController;
    }

    // 开始自动战斗（门面：只负责 UI 同步 + 启动调度器；是否出手由 AutoBattlePolicy 判定）
    startAutoBattle() {
        this.syncAutoBattleDockButton();
        const controller = this._getAutoBattleController();
        if (controller) controller.start();
    }

    // 停止自动战斗
    stopAutoBattle() {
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
    setAutoBattleInterval(ms) {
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

    // 开始挂机计时器
    startAfkTimer() {
        if (!this.timers.afkTimer) {
            this.timers.afkTimer = setInterval(() => {
                this.persistentState.settings.afkTime++;
                // 不需要频繁更新UI，挂机时间不是关键显示内容
            }, 1000);
        }
    }
    
    // 停止挂机计时器
    stopAfkTimer() {
        if (this.timers.afkTimer) {
            clearInterval(this.timers.afkTimer);
            this.timers.afkTimer = null;
        }
    }

    // ❌ 已移除 collectResource() 函数（v2.0资源系统重构）
    // 资源现在只能通过资源副本获取

    // 添加战斗日志
    addBattleLog(message) {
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
    updateBattleLogUI(message) {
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
    toggleBattleLogWindow(forceOpen) {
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
    closeBattleLogIfOutside(event) {
        const battleLogWindow = document.getElementById('battle-log-window');
        if (!battleLogWindow || battleLogWindow.classList.contains('hidden')) return;
        if (event.target && event.target.closest && event.target.closest('#battle-log-window, #battle-log-fab')) return;
        this.toggleBattleLogWindow(false);
    }

    // 登录 / 读档后按 localStorage 恢复日志面板展开态（没记录过 = 保持隐藏）
    restoreBattleLogWindow() {
        let open = false;
        try { open = localStorage.getItem('battleLogOpen') === '1'; } catch (e) { /* 读不到 = 隐藏 */ }
        this.toggleBattleLogWindow(open);
    }

    // 逃跑（右下逃跑按钮 flee-btn；v2.0 战斗画面没有 × 按钮）。
    // 普通战斗：消耗 FLEE_ENERGY_COST 灵力（和一次技能同价；不足时不能逃），敌人留在地图上（restoreMapScene 看 enemy.hp > 0 就不删怪）；
    // 副本中：不能逃跑（flee-btn 禁用），外部触发时转发到「退出副本」确认流程（和 exit-dungeon-btn 一致）。
    fleeBattle() {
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
        this.closeBattleModal();
    }

    // 切换小地图弹窗显示/隐藏
    toggleMiniMapPopup(show = null) {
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
    showSelectionModal(title, description, items, onSelect) {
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
    hideSelectionModal() {
        const modal = document.getElementById('selection-modal');
        modal.classList.add('hidden');
    }

    // 显示提示模态框
    showAlertModal(title, message, type = 'info') {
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
    showConfirmModal(title, message, opts = {}) {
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
    showNotification(message, type = 'info') {
        const titles = {
            info: '提示',
            warning: '警告',
            error: '错误',
            success: '成功'
        };
        this.showAlertModal(titles[type] || '提示', message, type);
    }

    // 隐藏提示模态框
    hideAlertModal() {
        const modal = document.getElementById('alert-modal');
        modal.classList.add('hidden');
    }

    // 显示获得装备的弹框
    showEquipmentObtainModal(equipment, boxName, callback) {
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
    updateBattleLog() {
        // 悬浮战斗日志窗口会通过 addBattleLog 自动更新，这里不需要额外处理
        // 保留此方法以保持向后兼容
    }
    

    // 加载游戏
    async loadGame() {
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
    async saveGameState(opts = {}) {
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
    getServerNow() {
        const offset = Number(this._serverTimeOffset);
        return Date.now() + (Number.isFinite(offset) ? offset : 0);
    }

    /**
     * 把「上次计时点 → 现在」这段在线时长累加进 persistentState.playerStats.playSeconds，并重新计时。
     * 调用点：saveGameState（每次保存）、beforeunload（关页前的最后一段）。
     * _playSince 为 null（未登录 / 刚加载完）时只记起点不加时长。
     */
    _flushPlayTime() {
        if (typeof window === 'undefined' || !window.PlayerStats || !this.persistentState) return;
        const now = Date.now();
        if (this._playSince !== null && this._playSince !== undefined) {
            window.PlayerStats.addPlaySeconds(this.persistentState, (now - this._playSince) / 1000);
        }
        this._playSince = now;
    }

    /** 服务器对齐后的日期字符串 YYYY-MM-DD（按本地时区切日，保持与旧存档 lastRefreshDate 一致） */
    getServerDateString() {
        const now = new Date(this.getServerNow());
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    /** 服务器日期标签（UTC，toDateString 格式，兼容副本 lastReset 旧值） */
    getServerDayString() {
        return new Date(this.getServerNow()).toDateString();
    }

    // 从服务器加载
    async loadFromServer() {
        try {
            const token = localStorage.getItem('cultivationToken');

            const response = await fetch('/api/load', {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            const data = await response.json();
            // 记录服务器时间偏移：每日任务/副本次数按服务器时间刷新，防止改本地时钟
            if (typeof data?.serverTime === 'number') {
                this._serverTimeOffset = data.serverTime - Date.now();
            }
            // 非 2xx 时显式标记失败，避免 404/401 的 {error} 被上层当作有效存档
            if (!response.ok) {
                console.error('服务器端加载失败:', response.status, data?.error);
                return { ...data, success: false, httpStatus: response.status };
            }
            return data;

        } catch (error) {
            console.error('服务器端加载出错:', error);
            return null;
        }
    }

    // 初始化新玩家
    initializeNewPlayer() {
        console.log('正在初始化新玩家数据...');

        // 1. 初始化玩家属性（从metadata）
        if (this.metadata.player?.initialStats) {
            Object.assign(this.persistentState.player, this.metadata.player.initialStats);
        }

        // 2. 初始化资源（v2.0资源系统重构 - 统一到 resources）
        if (!this.persistentState.resources) {
            this.persistentState.resources = {
                spiritStones: 0,
                jade: 0,
                herbs: 0,
                iron: 0,
                breakthroughStones: 0
            };
        }

        // 3. 初始化装备和背包
        this.persistentState.player.equipment = {};
        // 注意：equipmentEffects 现在是 getter，会自动计算，无需初始化
        this.persistentState.player.inventory = [];   // 装备和物品
        this.persistentState.player.consumables = {}; // 消耗品计数（合成石、重铸石等）
        this.persistentState.player.waypoints = [];   // 解锁的传送点
        this.persistentState.player.discoveredMaps = [];   // 世界地图上已被发现（走出迷雾）的图：见 isMapDiscovered / refreshMapDiscovery

        // 4. 初始化技能（使用新的技能树系统）
        if (this.metadata.realmSkills && this.realmSkillSystem) {
            this.realmSkillSystem.initializeDefaultSkillTrees();
        }

        // 5. 初始化设置（从metadata）
        if (this.metadata.player?.defaultSettings) {
            this.persistentState.settings = JSON.parse(JSON.stringify(this.metadata.player.defaultSettings));
        }

        // 6. 初始化战斗状态
        if (this.metadata.player?.defaultBattleState) {
            this.transientState.battle = JSON.parse(JSON.stringify(this.metadata.player.defaultBattleState));
        }

        // 7. 计算初始装备效果
        this.equipmentSystem.calculateEquipmentEffects();

        // 8. 初始化地图状态：新号出生在宗门（mapBackgrounds[0]）；第一次去野外通过传送阵 / 世界地图
        this.persistentState.currentBackgroundIndex = 0;
        this.persistentState.mapIndexVersion = 2;    // 下标方案 v2（宗门插入后）；没有这个标记的存档会被 SaveMigration 当老档 +1
        this.persistentState.mapZone = 0;
        this.persistentState.mapChapter = {};          // 章节化：{ [mapType]: 当前章（0 起）}，缺图 = 第 1 章
        this.persistentState.clearedChapters = {};    // 章节化：{ [mapType]: number[] } 各图已首通的章
        this.transientState.sceneMonsters = [];

        // 8b. 经验条按曲线归一：initialStats.maxExp 只是初始值，真相源是 Progression（否则新号首屏 0/100、首杀后才变 0/40）
        this._migratePlayerProgress(true);

        // 9. 初始化主线任务系统
        this.persistentState.mainQuest = {
            currentRealm: 0,
            currentStage: 1,
            currentLevel: 1,
            currentLevelQuestIndex: 0,
            currentQuestIndex: 0,  // 保留兼容
            completedQuests: [],
            questData: {}
        };
        this.persistentState.mainStory = {
            viewedScenes: [],
            currentScene: null,
            choices: {},        // { 'sceneId:pageIndex': 'choiceText' }
            flags: {},          // { 'flag_name': true/false }
            affinity: {         // 好感度
                '村长': 0, '师尊': 0, '师兄': 0, '弟子': 0,
                '长老': 0, '故友': 0, '天道之音': 0, '神秘旅者': 0, '小霜': 0
            },
            beatHistory: {},    // { 'r0_s1': ['beat1','beat2'], totalBeatsThisRealm: 2, lastBeatTimestamp: 0 }
            loreEntries: []     // 已解锁的图鉴条目
        };

        // 10. 初始化每日任务系统
        this.persistentState.dailyQuests = {
            lastRefreshDate: null,
            quests: [],
            activityPoints: 0,
            streak: 0,
            totalCompleted: 0,
            completedToday: false
        };

        // 11. 初始化VIP系统
        this.persistentState.vip = { level: 0, totalRecharged: 0 };

        // 11b. 存档统计：创建时刻（服务器对齐后的 now），漏斗分析的时间轴起点
        if (typeof window !== 'undefined' && window.PlayerStats) {
            window.PlayerStats.initialize(this.persistentState, this.getServerNow());
        }

        // 12. 初始化图鉴系统
        this.persistentState.collection = {
            enemies: [],
            equipmentTypes: [],
            rewardedCategories: []
        };

        // 宠物系统
        this.persistentState.player.pets = {
            owned: [],
            activePetId: null
        };

        // 13. 初始化背包分页状态
        this.inventoryPagination = {
            currentPage: 1,
            totalPages: 1,
            itemsPerPage: SIZES.INVENTORY_PAGE_SIZE || 50,
            currentEquipmentType: 'all'  // 当前选中的装备类型（'all'表示全部）
        };

        console.log('新玩家初始化完成');
        this.addBattleLog('欢迎来到无尽修仙的世界！踏入修仙之路，成就无上仙道！');
    }

    /**
     * 背包数据规范化（幂等迁移）
     * 历史上 inventory 出现过两种形状：
     *   A. 数组：[item, item, ...]
     *   B. 对象：{ items: [...], consumables: {...}, waypoints: [...] }
     * 统一为：player.inventory = 物品数组；player.consumables = 消耗品；player.waypoints = 传送点。
     * 迁移可安全重复执行，不会丢失物品。
     */
    _normalizePlayerInventory() {
        const player = this.persistentState?.player;
        if (!player) return;

        if (typeof window !== 'undefined' && window.SaveMigration) {
            window.SaveMigration.normalizePlayerInventory(player);
            // 怪物改名（图鉴 key / 剧情 key）迁移，幂等
            window.SaveMigration.migrateEnemyNames(this.persistentState);
            // 装备补 realm / itemLevel（2026-12-20 平衡重构 §3.3：装备按掉落时的玩家等级缩放）；老装备 stats 只升不降。
            // 要准确的总等级 → metadata 没到（loadGame 第一遍）时跳过，loadGame 第二遍 _migrateEquipmentFields 补
            if (this.metadata?.realmConfig) {
                window.SaveMigration.migrateEquipmentFields(player, this.calculateTotalLevel(), this.metadata, window.EnemyScaling);
            }
            return;
        }

        // 兜底：与 SaveMigration.normalizePlayerInventory 等价的最小实现
        const raw = player.inventory;
        let items;
        let consumables;
        let waypoints;

        if (Array.isArray(raw)) {
            items = raw;
            consumables = (player.consumables && typeof player.consumables === 'object') ? player.consumables : {};
            waypoints = Array.isArray(player.waypoints) ? player.waypoints : [];
        } else if (raw && typeof raw === 'object') {
            items = Array.isArray(raw.items) ? raw.items : [];
            consumables = (raw.consumables && typeof raw.consumables === 'object') ? raw.consumables : {};
            waypoints = Array.isArray(raw.waypoints) ? raw.waypoints : [];
        } else {
            items = [];
            consumables = (player.consumables && typeof player.consumables === 'object') ? player.consumables : {};
            waypoints = Array.isArray(player.waypoints) ? player.waypoints : [];
        }

        player.inventory = items;
        player.consumables = consumables;
        player.waypoints = waypoints;
        // 兜底：老装备至少补上 realm / itemLevel。itemLevel = 1 → growth 1 → 攻防血不缩放；
        // 真正的迁移（等价 T + 重算 stats 只升不降）在 SaveMigration.migrateEquipmentFields
        for (const it of [...items, ...Object.values(player.equipment || {})]) {
            if (!it || typeof it !== 'object' || it.type === 'consumable') continue;
            if (!Number.isInteger(it.realm)) it.realm = Math.min(5, Math.max(0, (Number(it.level) || 1) - 1));
            if (!(Number(it.itemLevel) >= 1)) it.itemLevel = 1;
        }

        // 宗门是家、山峰是新手图：永远有传送点（老存档只有山峰，这里幂等补上宗门）
        if (!player.waypoints.includes('sect')) {
            player.waypoints.unshift('sect');
        }
        if (!player.waypoints.includes('xianxia-mountain')) {
            player.waypoints.push('xianxia-mountain');
        }
    }

    /**
     * 进度曲线迁移（幂等）
     * 旧版 maxExp 按 1.5^(level-1) 指数增长，真实存档已出现 25 万~250 万的天文数字；
     * 2026-12-19 之前又按阶段内等级算 100 × lv^EXP_EXPONENT。这里将 maxExp 归一到当前曲线（EXP_BASE × 总等级^EXP_EXPONENT）。
     * @param {boolean} clampExp - true：同时把 exp 截断到 maxExp（加载时用，最多保留一整级经验）；
     *                             false：保留溢出经验，交给 checkLevelUp 循环结算多级。
     */
    /**
     * 装备字段迁移（realm / itemLevel / stats 重算，SaveMigration.migrateEquipmentFields 幂等）。
     * _normalizePlayerInventory 在 loadGame 第一遍（metadata 未到）会跳过这一步——总等级算不准会写错 itemLevel 且「只升不降」会把错值固化，
     * 所以 loadGame 第二遍（fetchGameMetadata 之后）单独调这里。
     */
    _migrateEquipmentFields() {
        const player = this.persistentState?.player;
        if (!player || !this.metadata?.realmConfig) return false;
        if (typeof window === 'undefined' || !window.SaveMigration) return false;
        window.SaveMigration.migrateEquipmentFields(player, this.calculateTotalLevel(), this.metadata, window.EnemyScaling);
        // 精炼绑槽位（2026-12-23）：身上装备的 refineLevel 一次性搬入 player.refineLevels[slot]（幂等）
        window.SaveMigration.migrateRefineToSlots(player);
        return true;
    }

    /**
     * settings.audio 补默认（S2 技能语音；battle-presentation.md §四.2）。老存档没有这一块 → 按 metadata.player.defaultSettings.audio 补，
     * 只补缺的键、已有值保留；voiceMode 非法值回落 'tts'。幂等。返回是否改了东西。
     * 必须在 metadata 到了之后调（loadGame 第二遍）；新号的 settings 在 initializeNewPlayer 才建 → 排在它之后。
     */
    _ensureAudioSettings() {
        const settings = this.persistentState?.settings;
        const defaults = this.metadata?.player?.defaultSettings?.audio;
        if (!settings || !defaults) return false;
        if (!settings.audio || typeof settings.audio !== 'object') settings.audio = {};
        let changed = false;
        for (const k of Object.keys(defaults)) {
            if (settings.audio[k] === undefined) { settings.audio[k] = defaults[k]; changed = true; }
        }
        if (!EndlessCultivationGame.AUDIO_VOICE_MODES.has(settings.audio.voiceMode)) { settings.audio.voiceMode = 'tts'; changed = true; }
        return changed;
    }

    /**
     * 自动战斗设置补默认（§11.1D 2026-12-23）：老档没有 maxLevelRatio → 补 1.5（属性倍率上限，
     * danger/skull 档的怪挂机自动跳过）。只补缺的键、已有值（含玩家故意设的 0=关闭）保留。幂等。
     * @returns {boolean} 是否改了东西
     */
    _ensureAutoBattleDefaults() {
        const abs = this.persistentState?.settings?.autoBattleSettings;
        if (!abs) return false;
        if (abs.maxLevelRatio === undefined) { abs.maxLevelRatio = 1.5; return true; }
        return false;
    }

    /**
     * 设置面板写一项 settings.audio（voiceMode / voiceVolume / voiceRate / bgmVolume / mapBgmEnabled / sfxVolume）。
     * 未知键 / 非法 voiceMode / 非布尔 mapBgmEnabled / 非数字音量键返回 false 不写；写入后 audioManager.syncVoiceSettings() + 存档。
     */
    setAudioSetting(key, value) {
        const defaults = this.metadata?.player?.defaultSettings?.audio;
        const audio = this.persistentState?.settings?.audio;
        if (!audio || !defaults || !(key in defaults)) return false;
        if (key === 'voiceMode' && !EndlessCultivationGame.AUDIO_VOICE_MODES.has(value)) return false;
        if (key === 'mapBgmEnabled' && typeof value !== 'boolean') return false;
        if (key !== 'voiceMode' && key !== 'mapBgmEnabled' && typeof value !== 'number') return false;
        audio[key] = value;
        if (this.audioManager && typeof this.audioManager.syncVoiceSettings === 'function') this.audioManager.syncVoiceSettings();
        // BGM（2026-12-22）：调 bgmVolume → 正在播的章节曲 / 战斗曲实时变声（AudioSystem 的缩放只在 play 时读一次）；
        // 调 mapBgmEnabled → 开关地图章节曲（setVolumeSettings 内部会调 setMapEnabled）
        if (window.mapBgm && typeof window.mapBgm.setVolumeSettings === 'function') window.mapBgm.setVolumeSettings(audio);
        if (typeof this.saveGameState === 'function') this.saveGameState();
        return true;
    }

    _migratePlayerProgress(clampExp = true) {
        const player = this.persistentState?.player;
        if (!player || !player.realm) return;
        // loadGame 在 fetchGameMetadata 之前就调这里；曲线按总等级算需要 realmConfig，metadata 没到时只能按阶段内等级近似。
        // 近似值偏小（总等级 ≥ 阶段内等级），拿它夹 exp 会把玩家攒的经验夹没（实机 2026-12-20 抓到：4220 → 40），
        // 所以第一次只做防御性清理（非有限 / 负数），真正的归一 + 夹在 metadata 到了之后 loadGame 的第二次调用
        const hasMeta = !!this.metadata?.realmConfig;
        if (!Number.isFinite(player.exp) || player.exp < 0) player.exp = 0;
        if (!Number.isFinite(player.maxExp)) player.maxExp = this.getExpRequiredForLevel(Math.max(1, player.realm.currentLevel || 1));
        if (!hasMeta) return;

        const expectedMaxExp = this.getExpRequiredForLevel(this.calculateTotalLevel());
        if (player.maxExp !== expectedMaxExp) {
            player.maxExp = expectedMaxExp;
        }
        if (clampExp && player.exp > player.maxExp) {
            player.exp = player.maxExp;
        }
    }

    /**
     * 老存档好感度补发迁移（一次性）
     * 旧玩家在新好感度系统上线前已看过剧情，按已观看的场景补发好感度，
     * 使外传等好感度门槛内容可被解锁。
     */
    _migrateStoryAffinityForVeteranSaves() {
        const ms = this.persistentState.mainStory;
        if (!ms || ms._veteranAffinityGranted) return;

        const map = (typeof window !== 'undefined' && window.StoryData?.sceneAffinityMap) || {};
        const viewed = ms.viewedScenes || [];
        const affinity = ms.affinity || (ms.affinity = {});

        let granted = 0;
        for (const sceneId of viewed) {
            const bonus = map[sceneId];
            if (!bonus) continue;
            for (const [char, amount] of Object.entries(bonus)) {
                if (affinity[char] === undefined) affinity[char] = 0;
                affinity[char] += amount;
                granted += amount;
            }
        }

        ms._veteranAffinityGranted = true;
        if (granted > 0) {
            console.log(`[剧情迁移] 老存档补发好感度共 ${granted} 点，基于 ${viewed.length} 个已观看场景`);
            this.saveGameState?.();
        }
    }

    // 显示合成菜单
    showCraftMenu() {
        // 直接打开背包，因为合成功能已经整合到背包中
        this.showInventory();
    }
    
    // 初始化合成界面
    initCraftInterface() {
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
    updateFusionStoneCount() {
        const fusionStoneCount = this.persistentState.player.consumables?.fusion_stone || 0;
        const countElement = document.getElementById('fusion-stone-count');
        if (countElement) {
            countElement.textContent = `拥有: ${fusionStoneCount}`;
        }
    }
    
    // 绑定拖放事件
    bindDragAndDrop() {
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
    dropItemToCraftSlot(index, slot) {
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
    updateCraftSuccessRate() {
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
    performCraft(skipInventoryUpdate = false) {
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
    getNextRarity(rarity) {
        return this.equipmentSystem.getNextRarity(rarity);
    }

    // 获取可用于合成的3件装备（公共方法）
    getCraftableEquipmentIndices(inventory) {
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
    autoAddToCraftSlots() {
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
    isAutoCrafting = false;
    autoCraftInterval = null;
    
    // 一键合成功能
    async autoCraft() {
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
    stopAutoCraft() {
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
    checkCraftableEquipment() {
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
    getEquipmentTypeName(type) {
        return this.metadata.equipmentSlotConfig?.[type]?.name || type;
    }
    
    // 获取品质的中文名称
    getRarityDisplayName(rarity) {
        // E8：中文名统一读 metadata.equipmentRarities[].displayName（唯一来源；不再手抄 rarityNames）
        const table = this.metadata?.equipmentRarities;
        const info = Array.isArray(table) ? table.find(r => r && r.name === rarity) : null;
        return (info && info.displayName) || '';
    }
    
    // 自动合成装备
    
    
    // 登出
    async logout() {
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
    async deleteAccount(password) {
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
    async _submitDeleteAccount(password) {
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
    equipItem(item) {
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
    unequipItem(slot) {
        return this.equipmentSystem.unequip(slot).ok;
    }
    
    // 比较装备好坏
    compareEquipment(newItem, currentItem) {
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
    checkAndEquipBetterGear(item) {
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
    checkAndEquipBetterGearWithPrompt(item) {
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
    showEquipReplacePrompt(newItem, currentItem) {
        this.equipmentPrompts?.openReplace(newItem, currentItem);
    }

    /**
     * 显示潜力装备替换确认弹窗
     */
    showEquipUpgradePrompt(newItem, currentItem) {
        this.equipmentPrompts?.openUpgrade(newItem, currentItem);
    }
    
    // 购买商店物品（v2.0资源系统重构：使用灵石）
    buyShopItem(itemId) {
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
    resetTemporaryStats() {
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
    checkTemporaryStats() {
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
    useConsumable(item) {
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
    _canApplyPotionBuff(potion) {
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

    _applyPotionBuff(potion) {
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
    _tickPotionBuffs() {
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
    _reclaimPotionBuffSlot() {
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
    _applyInstantPotion(item) {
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
    usePotionInBattle() {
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
    _potionIconUrl(potion) {
        const key = { heal: 'health', energy: 'energy', attack: 'attack', defense: 'defense', speed: 'speed', luck: 'luck' }[potion.effect];
        return key ? `Images/qstyle/potion-${key}-cut.webp` : null;
    }

    /**
     * 战斗内选药纸贴（2026-12-29 重排：长列表 → 图标卡片网格）。
     * 同名药水一张卡：图标 + 名字 + ×N 数量徽章；最多 6 种 = 网格 2×3，不再滚动。
     * 点卡直接消耗一瓶（同名多瓶时从背包移除第一瓶）；置灰卡不可点。
     */
    _showBattlePotionMenu(items) {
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
    _consumePotionInBattle(potion) {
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
    usePotion() {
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
    _showNonBattlePotionMenu(items) {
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
    showDisassembleModal(item, inventory, index, opts = {}) {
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
    switchQuestTab(activeId) {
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
    switchEquipTab(tabId) {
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
    getEquipBagItems(slot) {
        const s = slot || this.selectedRefineSlot || 'weapon';
        const inv = this.persistentState.player.inventory || [];
        return inv
            .filter(item => item && item.type === s)
            .map(item => ({ item, power: this.calculateEquipmentCombatPower(item) }))
            .sort((a, b) => b.power - a.power);
    }

    /** 渲染人物面板「背包」页：身上对比基准 + 列表（每行：品质色名字 / 境界 / 精炼 / 战力 ▲ / 属性 / [装备] [分解]） */
    renderEquipBagList() {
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
    unequipSelectedSlot(slot) {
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
    showInventory() {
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
    renderEquipmentWithFilter(equipmentItems) {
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
    bindEquipmentTypeTabs() {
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
    createItemElement(item, index, container) {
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
    initTooltips() {
        document.querySelectorAll('.custom-tooltip').forEach(tooltip => {
            tooltip.remove();
        });
    }

    /**
     * 检查背包是否已满
     * @returns {boolean} - true表示背包已满
     */
    isInventoryFull() {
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
    addToInventory(item) {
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
    getInventoryCapacity() {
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
    updateInventoryCapacity() {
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
    updateInventoryPagination() {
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
    inventoryPrevPage() {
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
    inventoryNextPage() {
        if (this.inventoryPagination.currentPage < this.inventoryPagination.totalPages) {
            this.inventoryPagination.currentPage++;
            // ✅ 只重新渲染装备，不重置分页
            const inventory = this.persistentState.player.inventory;
            const equipmentItems = inventory.filter(item => item.type !== 'consumable');
            this.renderEquipmentWithFilter(equipmentItems);
        }
    }

    // ==================== 资源副本系统 ====================

    /**
     * 显示副本列表界面
     */
    showDungeonList() {
        const container = document.getElementById('dungeon-list-container');
        if (!container) return;

        container.classList.remove('hidden');
        this.renderDungeonList();
    }

    /** 关闭副本列表（关闭按钮 / 点挑战进入战斗时调用） */
    hideDungeonList() {
        const container = document.getElementById('dungeon-list-container');
        if (container) container.classList.add('hidden');
    }

    /**
     * 渲染副本列表
     */
    renderDungeonList() {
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
    _dungeonCoverUrl(dungeon) {
        return `Images/qstyle/dungeon-${dungeon.id}.webp`;
    }

    /**
     * 创建副本卡片（样式走 .q-dungeon-card；封面 + 标题圆盘都用秘境场景图，圆盘语义色按 dungeon.type）
     */
    createDungeonCard(dungeonId, dungeon) {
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
    createDifficultyButtons(dungeonId, dungeon) {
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
    hasClearedDungeon(dungeonId, difficulty) {
        const playerData = this.persistentState.player.resourceDungeons;
        return playerData && playerData[dungeonId] && playerData[dungeonId].cleared[difficulty];
    }

    /**
     * 显示副本通关界面
     */
    showDungeonComplete(reward) {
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
    closeDungeonComplete() {
        const container = document.getElementById('dungeon-complete-container');
        if (container) {
            container.classList.add('hidden');
        }
        this.showDungeonList();
    }

    // ==================== 纯函数式CombatEngine集成 ====================

    /**
     * 构建战斗上下文（供纯函数式CombatEngine使用）
     */
    buildCombatContext() {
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
    attackEnemy() {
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
    getSkillElementType(skill) {
        if (this.combatEngine) {
            return this.combatEngine.getSkillElementType(skill);
        }
        return this.getSkillElementType_Deprecated(skill);
    }

    /**
     * 旧版技能元素类型判断（重命名）
     * @deprecated 使用 getSkillElementType() 代替
     */
    getSkillElementType_Deprecated(skill) {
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




















};

// 检查渲染库（PixiJS，地图和战斗场景都用它）是否加载完成
function checkRenderLibLoaded() {
    if (typeof PIXI !== 'undefined') {
        window.game = new EndlessCultivationGame();
    } else {
        setTimeout(checkRenderLibLoaded, 100);
    }
}

// 初始化游戏
window.onload = function() {
    checkRenderLibLoaded();
};
