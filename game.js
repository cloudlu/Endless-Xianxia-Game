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
            // 启动遮罩揭开（2026-12-29）：UI 首帧 + 事件绑定完 = 游戏就绪，淡出 #boot-splash
            this.revealGameIfSplashed();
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

        // 1b. 人物形象切换（2026-12-29）：默认自动跟随境界（appearance.tier = null）
        if (typeof window !== 'undefined' && window.SaveMigration) {
            window.SaveMigration.ensureAppearance(this.persistentState.player);
        } else {
            this.persistentState.player.appearance = { tier: null };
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
            // 形象切换字段（2026-12-29）：老存档补 player.appearance = { tier: null }（自动跟随境界），幂等
            window.SaveMigration.ensureAppearance(player);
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
        if (key === 'barksEnabled' && typeof value !== 'boolean') return false;
        if (key !== 'voiceMode' && key !== 'mapBgmEnabled' && key !== 'barksEnabled' && typeof value !== 'number') return false;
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
};

// ==================== 切屏回前台恢复（2026-12-31 玩家 report「切屏回来自动战斗卡死」） ====================
// 后台标签页 rAF 停摆：挂起中的动画 step 链冻结、动画锁不复位；切回第一帧 rAF 恢复后挂起的回调级联
// 结算，任何一步异常都会让链断掉（锁死 → 自动战斗僵死，先例 tests/regression/enemyHitCallback.test.js）。
// 回前台立即查一次动画锁看门狗（登记过期的锁强制复位，见 battle2d.js::_b2dCheckAnimLocks），不等
// 第一帧渲染 / 下一拍 tick——把僵死窗口压到最短。document 不可见时什么都不做（rAF 本来就停着）。
(function () {
    function onVisibilityResume() {
        if (document.visibilityState !== 'visible') return;   // 只处理「回前台」方向
        const game = window.game;
        const b3d = game && game.battleScene;
        if (b3d && typeof game._b2dCheckAnimLocks === 'function') game._b2dCheckAnimLocks(b3d);
    }
    if (typeof window !== 'undefined' && typeof document !== 'undefined'
        && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', onVisibilityResume);
    }
})();

// 检查渲染库（PixiJS，地图和战斗场景都用它）是否加载完成
function checkRenderLibLoaded() {
    if (typeof PIXI !== 'undefined') {
        window.game = new EndlessCultivationGame();
    } else {
        setTimeout(checkRenderLibLoaded, 100);
    }
}

// 初始化游戏
// 2026-12-29 刷新性能：原挂 window.onload——要等全部 61 张图 + 46 个音频下载完才 boot，
// 存档 api/load 被拖到 4.6s（perf8 实测）。挂 DOMContentLoaded：游戏初始化与图片/音频下载并行，
// boot 提前 ~3 秒；defer 脚本全部执行完才触发 DCL（此时 PIXI / EquipmentSystem / 各补丁原型都已就绪）。
//   readyState 判断（interactive 分支）是给「脚本在 defer 窗口执行」场景的：此时 DCL 必然未触发，
//   注册即可；不能走 else 直接 boot——game.js 是 defer 链第一个游戏文件，此时 game-world.js 等
//   补丁尚未执行（loadUserFromSession 还不在原型上，实机 100% 复现 ReferenceError）。
//   vm 测试沙箱（loadRealGame）：document 无 addEventListener → 跳过、不 boot。
//     沙箱从不自动实例化（旧 window.onload 赋值同样从不被触发；测试用 createGameInstance / new Game 自行构造）。
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', checkRenderLibLoaded);
}
