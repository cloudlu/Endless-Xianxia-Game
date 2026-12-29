// mainQuest.js - 主线任务系统 + 剧情框架

class MainQuestSystem {
    constructor(game) {
        this.game = game;
        this.storyPageIndex = 0;
        this.typewriterTimer = null;

        // 创建剧情引擎实例
        this.storyEngine = new StoryEngine(game);

        // 任务缓存（运行时，不存储）
        this._questCache = {};
        // ID到名称的映射缓存（持久保存已完成任务的名称）
        this._questNameMap = {};

        // ✅ 构造函数中注册事件监听器（确保从存档加载时也能监听）
        this.registerEventListeners();
    }

    // ========== 任务模板生成引擎 ==========

    /**
     * 生成当前等级的主线任务 (2个任务/级)
     */
    generateQuestForLevel(realmIndex, stageNum, levelInStage) {
        const templates = this.selectQuestTemplates(realmIndex, stageNum, levelInStage);
        const quests = [];

        for (let i = 0; i < templates.length; i++) {
            const questId = `r${realmIndex}_s${stageNum}_l${levelInStage}_q${i + 1}`;
            const quest = this.generateQuestFromTemplate(templates[i], questId, realmIndex, stageNum, levelInStage, i);
            quests.push(quest);
        }

        return quests;
    }

    /**
     * 根据分配规则选择当前等级的任务模板
     */
    selectQuestTemplates(realmIndex, stageNum, levelInStage) {
        const config = this.game.metadata.questTemplateConfig;
        const theme = config.realmThemes[realmIndex];
        const realmStages = this.game.metadata.realmConfig[realmIndex].stages;
        const levelCap = realmStages[stageNum - 1].levelCap;
        const isStageLastLevel = (levelInStage === levelCap);
        const isBossLevel = (levelInStage % 5 === 0);
        const isStageStart = (levelInStage === 1);
        const isStageTransition = [4, 7, 10].includes(stageNum) && isStageStart;

        // 「南下 SouthwardScout」试点（2026-12-26，world-expansion-design.md 第二批③）：炼气 2 阶第 1 级
        // 插入 3 张连锁卡（草原狼 ×10 → 野牛精 ×8 → 精英 ×5）——真空期里给玩家一条看得见的任务线。
        // 外传卷（东海线）泛化时把这组特判改成数据驱动表。
        if (realmIndex === 1 && stageNum === 2 && levelInStage === 1) {
            return ['quest_wolf_pack', 'quest_bull_herd', 'quest_elite_sweep'];
        }

        if (stageNum === 10 && isStageLastLevel) {
            return ['kill_boss', 'kill_elite'];
        }

        if (isBossLevel && !isStageLastLevel) {
            return ['kill_boss', 'kill_elite'];
        }

        if (isStageStart && !isStageTransition) {
            return ['visit_map', 'kill_normal'];
        }

        if (levelInStage % 2 === 1) {
            const dungeon = this.selectDungeonTemplate(levelInStage);
            return ['kill_normal', dungeon];
        }

        const dungeon = this.selectDungeonTemplate(levelInStage);
        return ['kill_elite', dungeon];
    }

    /**
     * 选择副本任务模板（3 个资源副本按等级轮换）
     * @param {number} levelInStage - 阶段内等级
     * @returns {'dungeon_stone'|'dungeon_herb'|'dungeon_iron'}
     */
    selectDungeonTemplate(levelInStage) {
        const dungeons = ['dungeon_stone', 'dungeon_herb', 'dungeon_iron'];
        return dungeons[levelInStage % 3];
    }

    /**
     * 根据模板生成单个任务
     */
    generateQuestFromTemplate(templateType, questId, realmIndex, stageNum, levelInStage, questIndex) {
        const config = this.game.metadata.questTemplateConfig;
        const theme = config.realmThemes[realmIndex];
        const stageMult = config.stageMultiplier[stageNum - 1];
        const realmMult = config.realmMultiplier[realmIndex];
        const base = config.scalingBase;

        const realmName = theme.name;
        const stageConfig = this.game.metadata.realmConfig[realmIndex].stages[stageNum - 1];
        const stageLabel = stageConfig.name;
        const stageDisplay = `${realmName}${stageLabel}`;

        let objectives = [];
        let name = '';
        let description = '';
        let isMilestone = false;
        let storyTrigger = null;
        let templateTypeKey = templateType;

        switch (templateType) {
            case 'kill_normal': {
                const target = Math.max(3, Math.floor(base.baseKill * stageMult * (1 + levelInStage * 0.06)));
                objectives = [{ type: 'kill', subType: 'normal', target }];
                name = `${stageDisplay}·妖兽讨伐`;
                description = `击败${target}只普通妖兽`;
                break;
            }
            case 'kill_elite': {
                const target = Math.max(1, Math.floor(2 * stageMult * (1 + levelInStage * 0.05)));
                objectives = [{ type: 'kill', subType: 'elite', target }];
                name = `${stageDisplay}·精英猎杀`;
                description = `击败${target}只精英妖兽`;
                break;
            }
            case 'kill_boss': {
                // 2026-12-27：全 boss 不可达（前期）→ 降级为精英猎杀（宁降级不卡死）；保留 milestone 奖励
                const bossName = this.generateBossName(realmIndex, stageNum, levelInStage);
                if (!bossName) {
                    const target = Math.max(1, Math.floor(2 * stageMult * (1 + levelInStage * 0.05)));
                    objectives = [{ type: 'kill', subType: 'elite', target }];
                    name = `${stageDisplay}·精英猎杀`;
                    description = `击败${target}只精英妖兽（更强的敌人即将出现，先证明自己）`;
                    isMilestone = true;   // boss 槽位本来就是 milestone（5/10 级），奖励保住
                    break;
                }
                objectives = [{ type: 'kill_boss', targetBoss: bossName }];
                name = `${stageDisplay}·Boss挑战`;
                description = `击败${bossName}`;
                isMilestone = true;
                storyTrigger = `r${realmIndex}_boss_${bossName}`;
                break;
            }
            case 'dungeon_herb': {
                objectives = [{ type: 'dungeon', dungeonId: 'herb_garden', difficulty: 'easy' }];
                name = `${stageDisplay}·灵草园通关`;
                description = `通关灵草园副本`;
                templateTypeKey = 'dungeon';
                break;
            }
            case 'dungeon_iron': {
                objectives = [{ type: 'dungeon', dungeonId: 'iron_mine', difficulty: 'easy' }];
                name = `${stageDisplay}·玄铁矿通关`;
                description = `通关玄铁矿副本`;
                templateTypeKey = 'dungeon';
                break;
            }
            case 'dungeon_stone': {
                objectives = [{ type: 'dungeon', dungeonId: 'spirit_stone_mine', difficulty: 'easy' }];
                name = `${stageDisplay}·灵石矿脉通关`;
                description = `通关灵石矿脉副本`;
                templateTypeKey = 'dungeon';
                break;
            }
            case 'visit_map': {
                // 2026-12-20 地图重排：只从「玩家现在能进的」图里选。realmThemes.maps 现在可能含同境界后期才开的图
                // （武者 = 山峰 + 海滩，海滩要武者后期），新号 levelInStage=1 会 1%2=1 抽到海滩 → 任务目标进不去，主线卡死。
                // 按门槛过滤（没有门槛配置的图视为可进）；全都不能进时退回第一张（宁可疑也不卡死）。
                const realm = this.game.persistentState.player.realm;
                const reqTable = this.game.metadata.mapRealmRequirements || {};
                const reachable = theme.maps.filter(m => {
                    const req = reqTable[m];
                    if (!req) return true;
                    return realm.currentRealm > req.realm || (realm.currentRealm === req.realm && (realm.currentStage ?? 1) >= (req.stage ?? 1));
                });
                const mapPool = reachable.length ? reachable : [theme.maps[0]];
                const mapType = mapPool[levelInStage % mapPool.length];
                const mapName = config.mapNames[mapType] || mapType;
                objectives = [{ type: 'visit_map', targetMap: mapType }];
                name = `${stageDisplay}·地图探索`;
                description = `前往${mapName}探索`;
                break;
            }
            case 'quest_wolf_pack': {
                // 「南下侦查」试点链 q1：草原狼 ×10（species 怪种匹配，南平原左段怪池）
                objectives = [{ type: 'kill', subType: 'normal', species: '草原狼', target: 10 }];
                name = '南下侦查·狼群清剿';
                description = '击败 10 只草原狼——南下的第一道拦路虎';
                break;
            }
            case 'quest_bull_herd': {
                // q2：野牛精 ×8（中段怪池）
                objectives = [{ type: 'kill', subType: 'normal', species: '野牛精', target: 8 }];
                name = '南下侦查·野牛推平';
                description = '击败 8 只野牛精——别被它们冲散阵型';
                break;
            }
            case 'quest_elite_sweep': {
                // q3：任意精英 ×5（无 species；精英在左/中段刷）
                objectives = [{ type: 'kill', subType: 'elite', target: 5 }];
                name = '南下侦查·精英扫荡';
                description = '击败 5 只精英妖兽——侦查收尾';
                break;
            }
        }

        const isBossMilestone = (levelInStage % 5 === 0);
        const expReward = Math.floor(base.baseExp * stageMult * realmMult * (1 + levelInStage * 0.1));
        const spiritStonesReward = Math.floor(base.baseGold * stageMult * realmMult * (1 + levelInStage * 0.12));

        let rewards = { exp: expReward, spiritStones: spiritStonesReward };

        if (isBossMilestone || templateType === 'kill_boss') {
            rewards.skillPoints = Math.max(1, Math.ceil(stageNum * 0.3));
        }

        const realmStages = this.game.metadata.realmConfig[realmIndex].stages;
        const levelCap = realmStages[stageNum - 1].levelCap;
        const isFinalQuest = (stageNum === 10 && levelInStage === levelCap);

        return {
            id: questId,
            name,
            description,
            objectives,
            rewards,
            templateType: templateTypeKey,
            templateTypeKey,
            isMilestone,
            storyTrigger,
            isFinalQuest,
            questIndex,
            realm: realmIndex,
            stage: stageNum,
            level: levelInStage
        };
    }

    /**
     * 按境界阶段选取 Boss 名；无可达 boss 时返回 null（调用方降级 kill_boss 槽位为 kill_elite）。
     */
    generateBossName(realmIndex, stageNum, levelInStage) {
        const theme = this.game.metadata.questTemplateConfig.realmThemes[realmIndex];
        const fullPool = theme.bossPool;

        // 2026-12-20 地图重排：Boss 必须是玩家「现在能进的图」里的。2026-12-27 升级为按章节门槛判定
        // （见 _reachableBossPool）：草原之王 r1s8 才刷，炼气前期抽到 = 卡死。全不可达 → null → 调用方降级。
        const pool = this._reachableBossPool(fullPool, realmIndex);
        if (!pool.length) return null;

        if (stageNum === 10) {
            const realmStages = this.game.metadata.realmConfig[realmIndex].stages;
            const levelCap = realmStages[9].levelCap;
            if (levelInStage === levelCap) {
                return fullPool[fullPool.length - 1];   // 境界最终 Boss：到该格时全图已开（主岛终局格必可达）
            }
        }

        const bossIndex = Math.floor((levelInStage - 1) / 5) % pool.length;
        return pool[bossIndex];
    }

    /**
     * bossPool 里玩家当前境界能打到的 Boss。2026-12-27 升级：不只查「图门槛」——每张图首章无门槛
     * （平原 r1s1 就能进），但 boss 只在右段章节刷（草原之王 = 兽骨王庭 r1s8），图门槛过滤等于没查。
     * 现在按 boss 所在「章节」的 reqStage（mapChapters 右段）判定；boss 不在任何章节右段时回退图门槛。
     * 全部不可达 → 返回空池（generateQuestFromTemplate 降级 kill_boss 槽位为 kill_elite，宁降级不卡死）。
     */
    _reachableBossPool(bossPool, realmIndex) {
        const realm = this.game.persistentState.player.realm;
        const reqTable = this.game.metadata.mapRealmRequirements || {};
        const enemies = this.game.metadata.mapEnemyMapping || {};
        const chaptersByMap = this.game.metadata.mapChapters || {};
        const maps = this.game.metadata.questTemplateConfig.realmThemes[realmIndex].maps;
        return bossPool.filter(name => {
            const mapType = maps.find(m => (enemies[m] || []).includes(name));
            if (!mapType) return true;                                  // 不在主题图里：原样保留（外传图 boss 等）
            // 章节 reqStage 优先：boss 所在章节（右段含它的章节里门槛最低的）才是真门槛——
            // 草原之王在兽骨王庭(r1s8)和风语原(r1s10)都刷，8 阶就能打到，不该按 10 阶判定
            const chapters = chaptersByMap[mapType] || [];
            const candidates = chapters.filter(c => ((c.zones && c.zones[2]) || []).includes(name));
            const chapter = candidates
                .filter(c => c.reqStage)
                .sort((a, b) => (a.reqStage.realm - b.reqStage.realm) || (a.reqStage.stage - b.reqStage.stage))
                [0] || candidates[candidates.length - 1];
            const req = (chapter && chapter.reqStage) || reqTable[mapType];
            if (!req) return true;
            return realm.currentRealm > req.realm || (realm.currentRealm === req.realm && (realm.currentStage ?? 1) >= (req.stage ?? 1));
        });
    }

    /**
     * 获取/缓存当前等级的任务
     */
    getCurrentLevelQuests() {
        const mq = this.game.persistentState.mainQuest;
        const levelKey = `r${mq.currentRealm}_s${mq.currentStage}_l${mq.currentLevel}`;

        // 使用内存缓存（不存储到存档）
        if (this._questCache[levelKey]) {
            return this._questCache[levelKey];
        }

        const quests = this.generateQuestForLevel(mq.currentRealm, mq.currentStage, mq.currentLevel);

        // 缓存到内存
        this._questCache[levelKey] = quests;
        // 同时缓存 ID→名称 映射，用于显示已完成任务
        quests.forEach(q => {
            this._questNameMap[q.id] = q.name;
        });
        return quests;
    }

    /**
     * 初始化当前等级的任务
     */
    initLevelQuests(realmIndex, stageNum, levelInStage) {
        const mq = this.game.persistentState.mainQuest;
        mq.currentRealm = realmIndex;
        mq.currentStage = stageNum;
        mq.currentLevel = levelInStage;
        mq.currentLevelQuestIndex = 0;

        const quests = this.getCurrentLevelQuests();
        if (quests.length > 0) {
            mq.questData[quests[0].id] = this._newQuestState(quests[0]);
        }

        this.checkStageTransitionStory(realmIndex, stageNum, levelInStage);

        this.updateMainQuestUI();
        this.game.saveGameState();
    }

    /** 新任务的进度初始值：布尔型目标 false / reach_* 当前值 / 计数 0 */
    _newQuestState(quest) {
        return {
            objectives: quest.objectives.map(o => {
                let currentVal;
                if (o.type === 'visit_map' || o.type === 'kill_boss' || o.type === 'dungeon') {
                    currentVal = false;
                } else if (o.type === 'reach_level') {
                    currentVal = this.game.persistentState.player.realm?.currentLevel || 1;
                } else if (o.type === 'reach_stage') {
                    currentVal = this.game.persistentState.player.realm?.currentStage || 1;
                } else {
                    currentVal = 0;
                }
                return { ...o, current: currentVal };
            }),
            completed: false
        };
    }

    /**
     * 2026-12-20 地图重排兜底：登录时当前任务（currentLevelQuests[currentLevelQuestIndex]）在 questData 里没有进度 → 按新规则重建。
     * SaveMigration.ensureMapProgress 会把「目标图现在进不去」的任务进度删掉（旧森林 = 武者后期，现在 = 金丹），
     * 没有这一步 getCurrentQuestState 返回 null，所有进度追踪都跳过 → 主线卡死。幂等：有进度就不动。
     * @returns {boolean} 是否重建了
     */
    ensureCurrentQuestState() {
        const mq = this.game.persistentState.mainQuest;
        if (!mq || typeof mq.questData !== 'object' || !mq.questData) return false;
        const quest = this.getCurrentQuestDef();
        if (!quest) return false;
        if (mq.questData[quest.id]) return false;
        mq.questData[quest.id] = this._newQuestState(quest);
        console.warn('[主线任务] 当前任务没有进度（地图重排迁移），已按新目标重建:', quest.id);
        this.updateMainQuestUI();
        return true;
    }

    /**
     * 检查并触发阶段转换剧情
     */
    checkStageTransitionStory(realmIndex, stageNum, levelInStage) {
        if (levelInStage === 1 && [4, 7, 10].includes(stageNum)) {
            const sceneId = `r${realmIndex}_stage_${stageNum}_start`;
            const scene = this.storyEngine.getScene(sceneId);
            if (scene) {
                setTimeout(() => this.triggerStory(sceneId), 500);
            }
        }
    }

    /**
     * 显示日志叙事文字
     */
    showNarrativeLog(templateType, realmIndex, stageNum) {
        const config = this.game.metadata.questTemplateConfig;
        const templates = config.narrativeTemplates[templateType];
        if (!templates || templates.length === 0) return;

        const text = templates[Math.floor(CombatEngine.rand() * templates.length)];
        const theme = config.realmThemes[realmIndex];
        const stageConfig = this.game.metadata.realmConfig[realmIndex].stages[stageNum - 1];
        const stageDisplay = `${theme.name}${stageConfig.name}`;

        let nextGoal = '';
        if (stageNum < 4) nextGoal = '武者中期';
        else if (stageNum < 7) nextGoal = '修炼后期';
        else if (stageNum < 10) nextGoal = '境界巅峰';
        else nextGoal = '下一个境界';

        const mapName = config.mapNames[theme.maps[0]] || theme.maps[0];

        const narrative = text
            .replace(/\{stageName\}/g, stageDisplay)
            .replace(/\{mapName\}/g, mapName)
            .replace(/\{realmName\}/g, theme.name)
            .replace(/\{companion\}/g, theme.companion)
            .replace(/\{realmGoal\}/g, theme.realmGoal)
            .replace(/\{nextGoal\}/g, nextGoal);

        this.game.addBattleLog(`📜 ${narrative}`);
    }

    // ========== 主线任务核心逻辑 ==========

    /**
     * 初始化主线任务（新玩家/境界突破后调用）
     */
    /**
     * 初始化主线任务
     */
    initMainQuest(realmIndex) {
        const realm = this.game.persistentState.player.realm;
        const stageNum = realm?.currentStage || 1;
        const levelInStage = realm?.currentLevel || 1;

        this.initLevelQuests(realmIndex, stageNum, levelInStage);

        this.triggerStory(realmIndex + '_chapter_start');

        // ✅ 注册事件监听器，自动追踪任务进度
        this.registerEventListeners();
    }

    /**
     * 注册事件监听器（自动追踪任务进度）
     */
    registerEventListeners() {
        if (typeof window === 'undefined' || !window.eventManager) {
            console.warn('[主线任务] eventManager未加载，跳过事件监听注册');
            return;
        }

        // 避免重复注册
        if (this._eventListenersRegistered) {
            console.log('[主线任务] 事件监听器已注册，跳过重复注册');
            return;
        }

        // 监听敌人击杀事件
        window.eventManager.on('battle:victory', (event) => {
            console.log('[主线任务] 收到战斗胜利事件:', event);
            if (event && event.data) {
                // 2026-12-27 修复：enemy 可能是整个敌人对象（combatlogic 单敌路径 emit 整个对象）
                // 或名字字符串（旧形状）。原实现把对象直接当 name 用 → .includes 对对象调用抛
                // TypeError 被 EventManager 吞掉 → 野外杀 BOSS 的 kill_boss 任务永不计数。
                const enemy = event.data.enemy;
                const enemyName = (enemy && typeof enemy === 'object') ? (enemy.name || '') : (enemy || '');
                // 确定敌人类型
                let enemyType = 'normal';  // 默认是普通怪
                if (event.data.isBoss) {
                    enemyType = 'boss';
                } else if (event.data.isElite) {
                    enemyType = 'elite';
                }

                console.log('[主线任务] 敌人类型判定:', {
                    enemyName: enemyName,
                    isBoss: event.data.isBoss,
                    isElite: event.data.isElite,
                    enemyType: enemyType
                });

                this.trackMainQuestProgress('enemy_killed', {
                    name: enemyName,
                    type: enemyType,
                    isBoss: event.data.isBoss || false,
                    isElite: event.data.isElite || false
                });
            } else {
                console.warn('[主线任务] 战斗胜利事件数据无效:', event);
            }
        });

        // 监听副本完成事件（注意：事件名称为 dungeon:complete，追踪类型为 dungeon_completed）
        window.eventManager.on('dungeon:complete', (event) => {
            console.log('[主线任务] 收到副本完成事件:', event.data);
            if (event.data) {
                this.trackMainQuestProgress('dungeon_completed', {
                    dungeonId: event.data.dungeonId,
                    difficulty: event.data.difficulty
                });
            }
        });
        // 「访问地图」不走事件：game.js::travelToMap / loadGame 直接调用 trackMainQuestProgress('map_visited')。
        // 曾经的 map:visit 监听无人 emit，已删除；resource:collect 监听随 collect_* 任务改副本任务一并删除。

        this._eventListenersRegistered = true;
        console.log('✅ MainQuestSystem事件监听已注册');
    }

    /**
     * 统一进度追踪入口 — 被各钩子调用
     */
    trackMainQuestProgress(eventType, eventData) {
        // 第四批：幕制外传同走这条事件流（独立于主线任务状态，互不干扰）
        this.trackActProgress(eventType, eventData);
        const questState = this.getCurrentQuestState();
        if (!questState || questState.completed) {
            console.log('[主线任务] 无当前任务或任务已完成，跳过进度追踪');
            return;
        }

        const questDef = this.getCurrentQuestDef();
        if (!questDef) {
            console.log('[主线任务] 无法获取当前任务定义');
            return;
        }

        console.log('[主线任务] 追踪进度:', {
            eventType,
            eventData,
            questId: questDef.id,
            objectives: questState.objectives
        });

        let changed = false;

        for (const objective of questState.objectives) {
            if (objective.current === true || objective.current >= objective.target) continue;

            switch (objective.type) {
                case 'kill':
                    if (eventType === 'enemy_killed') {
                        // species（2026-12-26「南下侦查」试点）：指定怪种的 kill 目标——名字 includes 匹配
                        // （与 kill_boss 的 targetBoss 同语义，兼容「精英·草原狼」这类带前缀的显示名）
                        if ((!objective.subType || eventData.type === objective.subType)
                            && (!objective.species || (eventData.name && eventData.name.includes(objective.species)))) {
                            objective.current = (objective.current || 0) + 1;
                            changed = true;
                        }
                    }
                    break;

                case 'kill_boss':
                    if (eventType === 'enemy_killed' && eventData.isBoss) {
                        if (eventData.name && eventData.name.includes(objective.targetBoss)) {
                            objective.current = true;
                            changed = true;
                        }
                    }
                    break;

                case 'kill_elite':
                    if (eventType === 'enemy_killed' && eventData.isElite) {
                        if (!objective.subType || eventData.type === objective.subType) {
                            objective.current = (objective.current || 0) + 1;
                            changed = true;
                        }
                    }
                    break;

                case 'visit_map':
                    if (eventType === 'map_visited' && eventData.mapType === objective.targetMap) {
                        objective.current = true;
                        changed = true;
                    }
                    break;

                case 'dungeon':
                    if (eventType === 'dungeon_completed' && eventData.dungeonId === objective.dungeonId) {
                        console.log('[主线任务] 副本任务匹配:', {
                            dungeonId: eventData.dungeonId,
                            objectiveDungeonId: objective.dungeonId,
                            difficulty: eventData.difficulty,
                            objectiveDifficulty: objective.difficulty
                        });
                        if (!objective.difficulty || eventData.difficulty === objective.difficulty) {
                            objective.current = true;
                            changed = true;
                            console.log('[主线任务] 副本任务完成！');
                        }
                    }
                    break;

                case 'reach_level':
                    {
                        const currentLevel = this.game.persistentState.player.realm?.currentLevel || 1;
                        if (currentLevel !== objective.current) {
                            objective.current = Math.min(currentLevel, objective.target);
                            changed = true;
                        }
                    }
                    break;

                case 'reach_stage':
                    {
                        const currentStage = this.game.persistentState.player.realm?.currentStage || 1;
                        if (currentStage !== objective.current) {
                            objective.current = Math.min(currentStage, objective.target);
                            changed = true;
                        }
                    }
                    break;
            }
        }

        if (changed) {
            console.log('[主线任务] 进度已更新');
            this.updateMainQuestUI();

            // 检查任务是否完成
            if (this.isQuestComplete(questState)) {
                questState.completed = true;
                console.log('[主线任务] 任务已完成！');
                this.onMainQuestComplete(questDef);
            }

            this.game.saveGameState();
        }
    }

    /**
     * 检查任务是否完成
     */
    isQuestComplete(questState) {
        return questState.objectives.every(o =>
            o.current === true || o.current >= o.target
        );
    }

    /**
     * 任务完成处理
     */
    onMainQuestComplete(questDef) {
        const mq = this.game.persistentState.mainQuest;

        if (!mq.completedQuests.includes(questDef.id)) {
            mq.completedQuests.push(questDef.id);
        }

        this.grantQuestRewards(questDef);

        this.game.addBattleLog(`✨ 主线任务【${questDef.name}】已完成！`);
        this.showQuestCompletePopup(questDef);

        // 通知叙事节拍引擎（环境叙事）
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('quest:complete', {
                questId: questDef.id,
                questName: questDef.name
            });
        }

        if (questDef.isMilestone && questDef.storyTrigger) {
            setTimeout(() => {
                this.triggerStory(questDef.storyTrigger);
            }, 1500);
        } else if (questDef.templateTypeKey) {
            const templateType = questDef.templateTypeKey;
            this.showNarrativeLog(templateType, questDef.realm || mq.currentRealm, questDef.stage || mq.currentStage);
        }

        if (questDef.isFinalQuest) {
            const realmFinalSceneId = `r${mq.currentRealm}_realm_final`;
            setTimeout(() => {
                const scene = this.storyEngine.getScene(realmFinalSceneId);
                if (scene) {
                    this.triggerStory(realmFinalSceneId);
                }
            }, 3000);

            this.onRealmQuestLineComplete();
            return;
        }

        const currentQuests = this.getCurrentLevelQuests();
        if (mq.currentLevelQuestIndex < currentQuests.length - 1) {
            mq.currentLevelQuestIndex++;
            const nextQuest = currentQuests[mq.currentLevelQuestIndex];

            mq.questData[nextQuest.id] = {
                objectives: nextQuest.objectives.map(o => {
                    let currentVal;
                    if (o.type === 'visit_map' || o.type === 'kill_boss' || o.type === 'dungeon') {
                        currentVal = false;
                    } else if (o.type === 'reach_level') {
                        currentVal = this.game.persistentState.player.realm?.currentLevel || 1;
                    } else if (o.type === 'reach_stage') {
                        currentVal = this.game.persistentState.player.realm?.currentStage || 1;
                    } else {
                        currentVal = 0;
                    }
                    return { ...o, current: currentVal };
                }),
                completed: false
            };
            this.updateMainQuestUI();
        } else {
            this.game.addBattleLog(`📚 当前等级任务已全部完成，继续修炼升级以解锁新任务！`);

            // 玩家可能已经升到更高等级（通过每日任务奖励等），直接初始化新任务
            const realm = this.game.persistentState.player.realm;
            if (realm && (realm.currentLevel > mq.currentLevel || realm.currentStage !== mq.currentStage || realm.currentRealm !== mq.currentRealm)) {
                this.initLevelQuests(realm.currentRealm, realm.currentStage, realm.currentLevel);
            }
        }
    }

    /**
     * 奖励发放
     */
    grantQuestRewards(questDef) {
        const rewards = questDef.rewards;
        if (!rewards) return;

        if (rewards.exp) {
            this.game.persistentState.player.exp += rewards.exp;
        }

        if (rewards.spiritStones) {
            this.game.persistentState.resources.spiritStones = (this.game.persistentState.resources.spiritStones || 0) + rewards.spiritStones;
        }

        if (rewards.skillPoints) {
            this.game.persistentState.player.skillPoints = (this.game.persistentState.player.skillPoints || 0) + rewards.skillPoints;
        }

        if (questDef.rewardItems && this.game.equipmentSystem) {
            for (const item of questDef.rewardItems) {
                if (item.type === 'equipment') {
                    try {
                        this.game.equipmentSystem.generateAndAddEquipment(item.slot, item.rarity);
                    } catch (e) {
                        console.warn('生成装备奖励失败:', e);
                    }
                }
            }
        }

        // 宠物奖励
        if (rewards.pet && this.game.petSystem) {
            const petInstance = this.game.petSystem.createPetInstance(rewards.pet);
            if (petInstance) {
                this.game.petSystem.addPet(petInstance);
                this.game.petSystem.setActivePet(petInstance.instanceId);
                this.game.showNotification(`获得灵兽【${petInstance.name}】！`, 'success');
            }
        }

        this.game.updateUI();
        this.game.checkLevelUp();
    }

    /**
     * 境界任务线完成 → 通知玩家可以突破
     */
    onRealmQuestLineComplete() {
        const currentRealm = this.game.persistentState.mainQuest.currentRealm;

        if (currentRealm >= 5) {
            return;
        }

        const nextRealmName = this.game.metadata.realmConfig[currentRealm + 1]?.name || '下一境界';
        this.game.addBattleLog(`🌟 主线任务线已完成！你现在可以尝试突破到【${nextRealmName}境】了！`);
        this.showBreakthroughNotification(nextRealmName);
    }

    /**
     * 显示突破提示通知
     */
    showBreakthroughNotification(nextRealmName) {
        const notification = document.getElementById('breakthrough-notification');
        const realmNameEl = document.getElementById('next-realm-name');

        if (notification && realmNameEl) {
            realmNameEl.textContent = nextRealmName;
            notification.classList.remove('hidden');

            setTimeout(() => {
                notification.classList.add('hidden');
            }, 5000);
        }
    }

    /**
     * 获取当前任务状态
     */
    getCurrentQuestState() {
        const questDef = this.getCurrentQuestDef();
        if (!questDef) return null;

        return this.game.persistentState.mainQuest.questData[questDef.id] || null;
    }

    /**
     * 有没有「进行中」的主线任务（接了没做完）。给 game._updateSectBadge 算回宗门按钮的红点用（2026-12-19 起主线只在宗门看）
     * @returns {boolean}
     */
    hasUnfinishedQuest() {
        const questState = this.getCurrentQuestState();
        return !!questState && !questState.completed;
    }

    /**
     * 获取当前任务定义
     */
    getCurrentQuestDef() {
        const mq = this.game.persistentState.mainQuest;
        const currentQuests = this.getCurrentLevelQuests();

        if (!currentQuests || mq.currentLevelQuestIndex >= currentQuests.length) return null;
        return currentQuests[mq.currentLevelQuestIndex];
    }

    // ========== 剧情系统 ==========

    /**
     * 触发剧情播放
     */
    triggerStory(sceneId) {
        this.storyEngine.triggerStory(sceneId);
    }

    /**
     * 显示剧情覆盖层
     */
    showStoryOverlay(scene, pageIndex) {
        this.storyEngine.showStoryOverlay(scene, pageIndex);
    }

    /**
     * 剧情页面切换
     */
    nextStoryPage() {
        this.storyEngine.nextStoryPage();
    }

    /**
     * 关闭剧情覆盖层
     */
    closeStoryOverlay() {
        this.storyEngine.closeStoryOverlay();
    }

    /**
     * 打字机效果
     */
    typewriterEffect(element, text, speed = 30) {
        this.storyEngine.typewriterEffect(element, text, speed);
    }

    // ========== 剧情回顾 ==========

    /**
     * 显示剧情回顾列表
     */
    showStoryReview() {
        const container = document.getElementById('quest-tab-story-content');
        if (!container) return;

        const viewedScenes = this.game.persistentState.mainStory.viewedScenes || [];

        const chapters = {};
        for (const sceneId of viewedScenes) {
            const scene = this.storyEngine.getScene(sceneId);
            if (scene) {
                const chapter = scene.chapter || 0;
                if (!chapters[chapter]) chapters[chapter] = [];
                chapters[chapter].push({ id: sceneId, ...scene });
            }
        }

        let html = '';
        const realmNames = ['武者卷', '炼气卷', '筑基卷', '金丹卷', '元婴卷', '化神卷'];

        for (let i = 0; i <= 5; i++) {
            const scenes = chapters[i] || [];
            if (scenes.length === 0) continue;

            html += `
                <div class="mb-4">
                    <div class="text-sm font-bold text-gold-ink mb-2 flex items-center gap-2">
                        <i class="fa fa-book text-gold"></i>${realmNames[i]}
                        <span class="text-xs font-normal text-ink-soft">${scenes.length} 幕</span>
                    </div>
                    <div class="space-y-2">
                        ${scenes.map(s => `
                            <button class="q-list-row flex items-center justify-between text-sm text-ink" onclick="game.mainQuestSystem.replayStory('${s.id}')">
                                <span>${s.title}</span>
                                <i class="fa fa-play text-primary text-xs"></i>
                            </button>
                        `).join('')}
                    </div>
                </div>
            `;
        }

        if (html === '') {
            html = '<div class="text-ink-soft text-center py-8">暂无已解锁的剧情</div>';
        }

        container.innerHTML = html;
    }

    /**
     * 重播剧情
     */
    replayStory(sceneId) {
        const scene = this.storyEngine.getScene(sceneId);
        if (!scene) return;

        const modal = document.getElementById('main-quest-modal');
        if (modal) modal.classList.add('hidden');

        setTimeout(() => {
            this.game.persistentState.mainStory.currentScene = sceneId;
            this.storyEngine.storyPageIndex = 0;
            this.storyEngine.showStoryOverlay(scene, 0);
        }, 300);
    }

    // ========== 外传故事（Phase 5）==========

    /**
     * 有没有「已解锁且未做完」的外传线（2026-12-27 触达修复）。
     * 给任务面板外传 tab 角标 / 任务按钮红点用（宗门建筑感叹号 hasClaimableQuest 同源的判定口）。
     * 判定复用 _isSideStoryUnlocked（realmMin 门槛）+ 幕进度未全完成。
     */
    hasClaimableSideStory() {
        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        if (!sideStories.length) return false;
        const realm = this.game.persistentState.player?.realm?.currentRealm || 0;
        const affinitySys = this.game.affinitySystem;
        const doneMap = this._actProgressMap();
        return sideStories.some(story => {
            if (!Array.isArray(story.acts) || !story.acts.length) return false;
            if (!this._isSideStoryUnlocked(story, realm, affinitySys)) return false;
            const done = doneMap[story.id];
            return !done || done.doneActs.length < story.acts.length;
        });
    }

    /** 幕进度映射：{ [storyId]: { act, chain, doneActs } }（读 mainStory.sideActs，无则空表） */
    _actProgressMap() {
        return (this.game.persistentState.mainStory && this.game.persistentState.mainStory.sideActs) || {};
    }

    /**
     * 境界/阶段变化后检测新达到解锁门槛的外传线，弹「新外传解锁」Toast + 战斗日志。
     * 2026-12-27 触达修复：外传藏在任务面板第三 tab、此前零引导——玩家不知道开了新内容。
     * 幂等：同一故事只提示一次（seenUnlocks 存 mainStory，随档持久化）。
     * attemptBreakthrough 成功后调用（realm/stage 唯一变化点）。
     */
    checkSideStoryUnlocks(realmIndex, stageNum) {
        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        if (!sideStories.length) return;
        const ms = this.game.persistentState.mainStory;
        if (!ms) return;
        if (!Array.isArray(ms.seenUnlocks)) ms.seenUnlocks = [];
        for (const story of sideStories) {
            if (!Array.isArray(story.acts) || !story.acts.length) continue;
            if (ms.seenUnlocks.includes(story.id)) continue;
            const unlock = story.unlock || {};
            const realmOk = realmIndex >= (unlock.realmMin ?? 0);
            const stageOk = realmIndex > (unlock.realmMin ?? 0) || stageNum >= (unlock.stageMin ?? 1);
            if (!realmOk || !stageOk) continue;
            // 首幕还有 prevAct 之类的前置？第一幕 prevAct: null，解锁即玩；带 prevAct 的幕不在此提示（首幕提示已覆盖入口）
            const firstAct = story.acts[0];
            if (firstAct && firstAct.prevAct) continue;
            ms.seenUnlocks.push(story.id);
            const realmNames = ['武者', '炼气', '筑基', '金丹', '元婴', '化神'];
            this.game.addBattleLog?.(`【新外传解锁】「${story.title}」已开——任务面板 · 外传页签可接取。`);
            if (typeof window !== 'undefined' && window.eventManager) {
                window.eventManager.emit('sideStory:unlocked', {
                    storyId: story.id,
                    title: story.title,
                    realmName: realmNames[realmIndex] || '',
                    timestamp: Date.now()
                });
            }
        }
    }

    /**
     * 渲染外传故事列表
     */
    showSideStories() {
        const container = document.getElementById('quest-tab-side-content');
        if (!container) return;

        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        const affinitySys = this.game.affinitySystem;
        const realm = this.game.persistentState.player?.realm?.currentRealm || 0;
        const viewed = this.game.persistentState.mainStory.viewedScenes || [];

        if (sideStories.length === 0) {
            container.innerHTML = '<div class="text-ink-soft text-center py-8">暂无外传故事</div>';
            return;
        }

        let html = '<div class="space-y-2.5">';
        for (const story of sideStories) {
            const unlocked = this._isSideStoryUnlocked(story, realm, affinitySys);
            const storyId = `side_${story.id}`;
            const isViewed = viewed.includes(storyId) || viewed.includes(story.id);

            // 幕制外传（第四批）：按幕渲染——当前幕 = 可点（播开卷），链环进度条，已完成幕打勾
            if (unlocked && Array.isArray(story.acts) && story.acts.length) {
                const st = this._actState(story);
                html += `<div class="q-list-row q-list-row-story"><div class="text-sm font-bold text-ink mb-1">${story.title}</div>`;
                story.acts.forEach((act, i) => {
                    const idx = i + 1;
                    const done = st.doneActs.includes(idx);
                    const isCur = idx === Math.min(st.act, story.acts.length) && !done;
                    const actUnlocked = this._isActUnlocked(story, idx);
                    const steps = (st.chain || []).map((c, j) => {
                        const step = (act.chain || [])[j];
                        if (!step) return '';
                        const full = c.current === true || c.current >= (step.target || 1);
                        const label = step.type === 'visit_map' ? '抵达'
                            : step.type === 'kill_boss' ? `胜 ${step.targetBoss}`
                            : step.type === 'dungeon' ? '通关副本'
                            : `${step.species} ${c.current || 0}/${step.target}`;
                        return `<span class="${full ? 'text-life' : 'text-ink-soft'}">${full ? '✓ ' : ''}${label}</span>`;
                    }).filter(Boolean).join('<span class="text-ink-soft/40 mx-1">·</span>');
                    html += `<div class="text-xs mt-1 ${done ? 'text-ink-soft' : ''}">
                        ${done ? '<span class="text-life">✓</span>' : (isCur && actUnlocked ? `<button class="text-primary underline" onclick="game.mainQuestSystem.playSideStory('${story.id}')">▶</button>` : '<i class="fa fa-lock text-ink-soft text-[10px] mr-1"></i>')}
                        第${idx}幕「${act.title}」${done ? '（完成）' : ''}
                        ${isCur && actUnlocked ? `<div class="text-[11px] mt-0.5 flex flex-wrap gap-x-2">${steps}</div>` : ''}
                        ${isCur && actUnlocked ? (() => {
                            // 当前幕的地图直达入口（2026-12-28 用户 report「看完剧情不知道怎么进地图」）：
                            const vs = (act.chain || []).find(s => s.type === 'visit_map');
                            if (!vs?.targetMap) return '';
                            const unlocked2 = this.game.getMapUnlockHint(vs.targetMap).ok;
                            const mapName = this.game.metadata.mapBackgrounds?.find(bg => bg.type === vs.targetMap)?.name || vs.targetMap;
                            return `<div class="mt-1"><button class="text-primary underline text-[11px]" onclick="game.mainQuestSystem.travelToActMap('${story.id}', ${idx})">${unlocked2 ? `→ 前往${mapName}` : `→ 前往${mapName}（境界不足，传送可能被拒）`}</button></div>`;
                        })() : ''}
                    </div>`;
                });
                html += '</div>';
                continue;
            }

            if (unlocked) {
                html += `
                    <button class="q-list-row" onclick="game.mainQuestSystem.playSideStory('${story.id}')">
                        <div class="flex items-center justify-between">
                            <span class="text-sm font-bold text-ink">${story.title}${isViewed ? ' <span class="text-ink-soft text-xs font-normal">已观看</span>' : ''}</span>
                            <i class="fa fa-play text-primary text-xs"></i>
                        </div>
                        <div class="text-xs text-ink-soft mt-0.5">${(story.chapters || []).length} 章</div>
                    </button>
                `;
            } else {
                const reqs = this._sideStoryRequirements(story, realm);
                html += `
                    <div class="q-list-row q-list-row-locked">
                        <div class="flex items-center justify-between">
                            <span class="text-sm font-bold text-ink-soft"><i class="fa fa-lock text-xs mr-1"></i>???</span>
                            <span class="text-xs text-ink-soft">未解锁</span>
                        </div>
                        <div class="text-xs text-ink-soft mt-0.5">解锁条件：${reqs.join('，')}</div>
                    </div>
                `;
            }
        }
        html += '</div>';
        html += '<div class="text-ink-soft text-xs mt-3 text-center">提升人物好感度与境界可解锁更多外传</div>';
        container.innerHTML = html;
    }

    _isSideStoryUnlocked(story, realm, affinitySys) {
        const unlock = story.unlock || {};
        if (unlock.realmMin !== undefined && realm < unlock.realmMin) return false;
        if (unlock.affinity && affinitySys && !affinitySys.meetsAffinity(unlock.affinity)) return false;
        return true;
    }

    _sideStoryRequirements(story, realm) {
        const unlock = story.unlock || {};
        const reqs = [];
        if (unlock.realmMin !== undefined && realm < unlock.realmMin) {
            const names = ['武者', '炼气', '筑基', '金丹', '元婴', '化神'];
            reqs.push(`达到${names[unlock.realmMin] || unlock.realmMin + 1}境`);
        }
        if (unlock.affinity) {
            for (const [char, val] of Object.entries(unlock.affinity)) {
                reqs.push(`${char}好感度≥${val}`);
            }
        }
        return reqs.length ? reqs : ['特殊条件'];
    }

    /**
     * 播放外传故事（按章节连续播放）
     */
    playSideStory(storyId) {
        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        const story = sideStories.find(s => s.id === storyId);
        if (!story) return;

        const realm = this.game.persistentState.player?.realm?.currentRealm || 0;
        if (!this._isSideStoryUnlocked(story, realm, this.game.affinitySystem)) {
            console.warn('[外传] 未解锁:', storyId);
            return;
        }

        // 第四批幕制外传（story.acts 存在 = 任务链驱动）：播「当前应推进的幕」的开卷场景，
        // 链环由 trackMainQuestProgress 同一套 objective 机制推进（act 进度存 persistentState.mainStory.sideActs）
        if (Array.isArray(story.acts) && story.acts.length) {
            this._playActStory(story);
            return;
        }

        // 将外传所有章节合并为一个连续故事场景
        const sceneId = `side_${storyId}`;
        const allPages = [];
        for (const chapter of (story.chapters || [])) {
            if (chapter.title) {
                allPages.push({ text: `【${chapter.title}】`, speaker: '', speakerImage: 'assets/characters/character_01_narrator.jpg', mood: 'chapter' });
            }
            for (const p of (chapter.pages || [])) {
                allPages.push(p);
            }
        }

        if (allPages.length === 0) return;

        // 注册为临时场景
        const scene = { chapter: 5, title: story.title, pages: allPages };
        if (typeof window !== 'undefined' && window.StoryData?.mainStoryScenes) {
            window.StoryData.mainStoryScenes[sceneId] = scene;
        }
        if (this.game.metadata?.storyScenes?.scenes) {
            this.game.metadata.storyScenes.scenes[sceneId] = scene;
        }

        // 发放奖励（图鉴条目）
        const rewards = story.chapters?.flatMap(c => []) || [];
        const loreEntry = story.reward?.loreEntry;
        if (loreEntry && this.game.persistentState.mainStory.loreEntries) {
            const le = this.game.persistentState.mainStory.loreEntries;
            if (!le.includes(loreEntry)) le.push(loreEntry);
        }

        // 关闭任务面板并播放
        const modal = document.getElementById('main-quest-modal');
        if (modal) modal.classList.add('hidden');

        setTimeout(() => {
            this.triggerStory(sceneId);
        }, 300);
    }

    // ========== 幕制外传（第四批 §5：东海三幕 / 幽冥两幕）==========

    /**
     * 幕进度存取：persistentState.mainStory.sideActs = { [storyId]: { act: 当前幕(1-based), chain: [{current,...}], done: [] } }
     * 结构从 story.acts 惰性初始化（chain 的 current 全 0），存档兼容：老档没有 sideActs 字段 → 自动补。
     */
    _actState(story) {
        const ms = this.game.persistentState.mainStory;
        if (!ms.sideActs) ms.sideActs = {};
        let st = ms.sideActs[story.id];
        if (!st) {
            st = { act: 1, chain: (story.acts[0].chain || []).map(s => ({ current: s.type === 'visit_map' || s.type === 'kill_boss' || s.type === 'dungeon' ? false : 0 })), doneActs: [] };
            ms.sideActs[story.id] = st;
        }
        return st;
    }

    /** 当前幕是否解锁：境界阶段 + 前幕完成（act 1 只看境界） */
    _isActUnlocked(story, actIndex) {
        const act = story.acts[actIndex - 1];
        if (!act) return false;
        const p = this.game.persistentState.player;
        const realm = p?.realm?.currentRealm || 0;
        const stage = p?.realm?.currentStage || 1;
        if (realm < (act.unlock?.realmMin ?? 0)) return false;
        if (stage < (act.unlock?.stageMin ?? 1)) return false;
        if (act.prevAct) {
            const st = this._actState(story);
            if (!st.doneActs.includes(act.prevAct)) return false;
        }
        return true;
    }

    /**
     * 播当前幕的开卷场景（side_donghai_N / side_jiuyou_N），然后注册幕任务链进 sideActs。
     * 幕剧情 = 幕间叙事；链环进度在战斗 / 探图中静默推进（同 mainQuest 的 objective 机制）。
     */
    _playActStory(story) {
        const st = this._actState(story);
        // 幕已全部完成 → 重播终幕场景（纯回味，不再发奖）
        const actIndex = Math.min(st.act, story.acts.length);
        const act = story.acts[actIndex - 1];
        if (!this._isActUnlocked(story, actIndex)) {
            console.warn('[外传] 幕未解锁:', story.id, actIndex);
            return;
        }
        // 开卷场景 id 约定：side_{story 前缀}_{幕序}（donghai_legacy → side_donghai_N；jiuyou_lantern → side_jiuyou_N）
        const prefix = story.id.startsWith('donghai') ? 'donghai' : (story.id.startsWith('jiuyou') ? 'jiuyou' : story.id);
        const sceneId = `side_${prefix}_${actIndex}`;
        const scenes = (typeof window !== 'undefined' && window.StoryData?.mainStoryScenes) || {};
        const scene = scenes[sceneId];
        if (!scene) { console.warn('[外传] 缺场景:', sceneId); return; }

        // 开卷剧情播完 → 确认框指路（2026-12-28 用户 report「看完剧情没下文，不知道怎么进地图」）：
        // 第一幕链环的 visit_map 目标 = 本幕发生的地图，点了直接开传送（免费从宗门走）。
        // 每次播开卷都重挂（重播回味也指路），真正播完才消费（story-engine 一次性取出即清）。
        const visitStep = (act.chain || []).find(s => s.type === 'visit_map');
        if (visitStep?.targetMap) {
            const mapName = this.game.metadata.mapBackgrounds?.find(bg => bg.type === visitStep.targetMap)?.name || visitStep.targetMap;
            const bossStep = (act.chain || []).find(s => s.type === 'kill_boss');
            const mission = bossStep ? `击败「${bossStep.targetBoss}」` : '完成本幕试炼';
            scene.onComplete = async () => {
                const go = await this.game.showConfirmModal(
                    `${story.title} · 第${actIndex}幕`,
                    `试炼已在「${mapName}」开启：${mission}。现在就启程吗？\n（世界地图 → 东海烟波 页签也可随时前往；链环进度见任务面板 · 外传页签）`,
                    { confirmText: '立即前往' });
                if (go) this.game.travelToMap(visitStep.targetMap, { fromSect: true });
            };
        }

        // 关任务面板再播（和 playSideStory 同路径）
        const modal = document.getElementById('main-quest-modal');
        if (modal) modal.classList.add('hidden');
        setTimeout(() => this.triggerStory(sceneId), 300);
    }

    /**
     * 幕任务链进度推进（由 trackMainQuestProgress 的同一事件流调用；objective 匹配规则与主线同语义）。
     * @returns {boolean} 本幕链环是否有变化
     */
    trackActProgress(eventType, eventData) {
        let changed = false;
        const sideActs = this.game.persistentState.mainStory?.sideActs;
        if (!sideActs) return false;
        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        for (const story of sideStories) {
            if (!Array.isArray(story.acts)) continue;
            const st = sideActs[story.id];
            if (!st) continue;
            const actIndex = Math.min(st.act || 1, story.acts.length);
            const act = story.acts[actIndex - 1];
            if (!act || st.doneActs.includes(actIndex)) continue;
            const chain = st.chain || [];
            (act.chain || []).forEach((step, i) => {
                const cur = chain[i];
                if (!cur || cur.current === true || (typeof cur.current === 'number' && cur.current >= (step.target || 1))) return;
                if (step.type === 'kill') {
                    if (eventType === 'enemy_killed'
                        && (!step.subType || eventData.type === step.subType)
                        && eventData.name && eventData.name.includes(step.species)) {
                        cur.current = (cur.current || 0) + 1;
                        changed = true;
                    }
                } else if (step.type === 'visit_map') {
                    if (eventType === 'map_visited' && eventData.mapType === step.targetMap) {
                        cur.current = true;
                        changed = true;
                    }
                } else if (step.type === 'kill_boss') {
                    if (eventType === 'enemy_killed' && eventData.isBoss && eventData.name && eventData.name.includes(step.targetBoss)) {
                        cur.current = true;
                        changed = true;
                    }
                } else if (step.type === 'dungeon') {
                    if (eventType === 'dungeon_completed' && eventData.dungeonId === step.dungeonId) {
                        cur.current = true;
                        changed = true;
                    }
                }
            });
            // 链环全满 → 幕完成：发奖 + 指向下一幕
            if (!changed) continue;
            const complete = (act.chain || []).every((step, i) => {
                const cur = chain[i];
                return cur && (cur.current === true || cur.current >= (step.target || 1));
            });
            if (complete) {
                st.doneActs.push(actIndex);
                this._grantActReward(act);
                this.game.addBattleLog?.(`【外传·${story.title}】第 ${actIndex} 幕「${act.title}」完成！`);
                if (actIndex < story.acts.length) {
                    st.act = actIndex + 1;
                    // 链环状态按新幕重置（visit/kill_boss/dungeon = 布尔环，kill = 计数环）
                    st.chain = story.acts[actIndex].chain.map(s => ({ current: (s.type === 'visit_map' || s.type === 'kill_boss' || s.type === 'dungeon') ? false : 0 }));
                }
                this._syncActUI?.();
            }
        }
        return changed;
    }

    /**
     * 读所有幕制外传「进行中」的幕：返回 [{ storyId, act, mapType }]（世界图 pin 挂「📜 外传」角标用）。
     * 进行中 = 幕已开（_isActUnlocked）且未完成（不在 doneActs）。
     */
    getActiveSideActMaps() {
        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        const out = [];
        for (const story of sideStories) {
            if (!Array.isArray(story.acts)) continue;
            const st = this._actState(story);
            const actIndex = Math.min(st.act || 1, story.acts.length);
            if (st.doneActs.includes(actIndex)) continue;
            const act = story.acts[actIndex - 1];
            if (!act || !this._isActUnlocked(story, actIndex)) continue;
            const visitStep = (act.chain || []).find(s => s.type === 'visit_map');
            if (visitStep?.targetMap) out.push({ storyId: story.id, act: actIndex, mapType: visitStep.targetMap });
        }
        return out;
    }

    /**
     * 世界地图 pin 上的「📜 外传」点击入口（2026-12-28 用户意见「外传应该直接进传送阵地图」）：
     * 弹确认框说明本幕要做什么，确认 = 关世界图 + 直达目标图（免费从宗门走）。
     */
    async travelToActMapPrompt(storyId, actIndex) {
        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        const story = sideStories.find(s => s.id === storyId);
        const act = story?.acts?.[actIndex - 1];
        const visitStep = (act?.chain || []).find(s => s.type === 'visit_map');
        if (!visitStep?.targetMap) return;
        const mapName = this.game.metadata.mapBackgrounds?.find(bg => bg.type === visitStep.targetMap)?.name || visitStep.targetMap;
        const bossStep = (act.chain || []).find(s => s.type === 'kill_boss');
        const mission = bossStep ? `击败「${bossStep.targetBoss}」` : '完成本幕试炼';
        const go = await this.game.showConfirmModal(
            story ? `${story.title} · 第${actIndex}幕` : '外传试炼',
            `「${mapName}」正在推进外传试炼：${mission}。链环进度见任务面板 · 外传页签。现在就启程吗？`,
            { confirmText: '立即前往' });
        if (!go) return;
        const modal = document.getElementById('temp-map-modal');
        if (modal) modal.remove();
        this.game.travelToMap(visitStep.targetMap, { fromSect: true });
    }

    /**
     * 外传面板「前往」当前幕地图（2026-12-28）：先关任务面板再传送（传送后地图 UI 才在最上层）。
     * 境界没到门槛也尝试传送——travelToMap 自己会弹「需XX境」的提示，比按钮死锁更友好。
     */
    travelToActMap(storyId, actIndex) {
        const sideStories = (typeof window !== 'undefined' && window.StoryData?.sideStories) || [];
        const story = sideStories.find(s => s.id === storyId);
        const act = story?.acts?.[actIndex - 1];
        const visitStep = (act?.chain || []).find(s => s.type === 'visit_map');
        if (!visitStep?.targetMap) return;
        const modal = document.getElementById('main-quest-modal');
        if (modal) modal.classList.add('hidden');
        this.game.travelToMap(visitStep.targetMap, { fromSect: true });
    }

    /** 幕终点奖励：突破石 / 灵石直接进资源（F2P 闭环：外传是突破石的确定性来源之一） */
    _grantActReward(act) {        const res = this.game.persistentState.resources;
        if (!res) return;
        if (act.reward?.breakthroughStones) res.breakthroughStones = (res.breakthroughStones || 0) + act.reward.breakthroughStones;
        if (act.reward?.spiritStones) res.spiritStones = (res.spiritStones || 0) + act.reward.spiritStones;
    }

    // ========== UI 辅助方法 ==========

    /**
     * 获取当前境界的阶段显示名称
     */
    getStageDisplay(stageNum) {
        const realmIndex = this.game.persistentState.mainQuest.currentRealm;
        const realmNames = ['武者', '炼气', '筑基', '金丹', '元婴', '化神'];
        const realm = this.game.metadata.realmConfig[realmIndex];
        if (!realm) return '';

        const st = stageNum || (this.game.persistentState.player.realm?.currentStage || 1);
        const stage = realm.stages[st - 1];
        if (!stage) return `${realmNames[realmIndex]}第${st}阶`;
        return `${realmNames[realmIndex]}${stage.name}${st}阶`;
    }

    /**
     * 获取阶段的简短名称（不含境界前缀）
     */
    getStageShortName(stageNum) {
        const realmIndex = this.game.persistentState.mainQuest.currentRealm;
        const realm = this.game.metadata.realmConfig[realmIndex];
        if (!realm) return '';
        const stage = realm.stages[stageNum - 1];
        if (!stage) return `第${stageNum}阶`;
        return `${stage.name}${stageNum}阶`;
    }

    // ========== UI 渲染 ==========

    /**
     * 从任务ID重新生成任务名称（用于已完成任务的显示）
     */
    regenerateQuestNameFromId(questId) {
        // 解析 questId: r{realm}_s{stage}_l{level}_q{index}
        const match = questId.match(/^r(\d+)_s(\d+)_l(\d+)_q(\d+)$/);
        if (!match) return questId;

        const realmIndex = parseInt(match[1]);
        const stageNum = parseInt(match[2]);
        const levelInStage = parseInt(match[3]);
        const questIndex = parseInt(match[4]);

        // 获取当前等级的所有任务模板
        const templates = this.selectQuestTemplates(realmIndex, stageNum, levelInStage);

        // 根据索引选择对应模板
        if (questIndex < 1 || questIndex > templates.length) return questId;
        const templateType = templates[questIndex - 1];

        // 使用模板生成名称（简化版）
        const config = this.game.metadata.questTemplateConfig;
        const theme = config.realmThemes[realmIndex];
        const realmName = theme.name;
        const stageConfig = this.game.metadata.realmConfig[realmIndex]?.stages[stageNum - 1];
        const stageLabel = stageConfig?.name || '';
        const stageDisplay = `${realmName}${stageLabel}`;

        // 根据模板类型生成名称
        switch (templateType) {
            case 'kill_normal':
                return `${stageDisplay}·妖兽讨伐`;
            case 'kill_elite':
                return `${stageDisplay}·精英猎杀`;
            case 'kill_boss':
                return `${stageDisplay}·Boss挑战`;
            case 'dungeon_herb':
                return `${stageDisplay}·灵草园通关`;
            case 'dungeon_iron':
                return `${stageDisplay}·玄铁矿通关`;
            case 'dungeon_stone':
                return `${stageDisplay}·灵石矿脉通关`;
            case 'visit_map':
                return `${stageDisplay}·地图探索`;
            default:
                return questId;
        }
    }

    /**
     * 更新主线任务 UI
     */
    updateMainQuestUI() {
        const mq = this.game.persistentState.mainQuest;
        const questDef = this.getCurrentQuestDef();
        const questState = this.getCurrentQuestState();

        // 红点（2026-12-19 起挂回宗门按钮 #sect-badge，game._updateSectBadge 汇总两个任务系统）：主线有未完成任务 → 亮
        this.game._updateSectBadge?.();

        const contentEl = document.getElementById('quest-tab-current-content');
        if (!contentEl) return;

        if (!questDef || !questState) {
            contentEl.innerHTML = '<div class="text-ink-soft text-center py-8">暂无主线任务</div>';
            return;
        }

        const realmNames = ['武者', '炼气', '筑基', '金丹', '元婴', '化神'];
        const currentRealm = mq.currentRealm;
        const realmName = realmNames[currentRealm] || '未知';
        const currentStage = mq.currentStage;
        const currentLevel = mq.currentLevel;

        const stageConfig = this.game.metadata.realmConfig[currentRealm]?.stages[currentStage - 1];
        const levelCap = stageConfig?.levelCap || 10;
        const stageLabel = stageConfig?.name || '';
        const stageDisplay = `${realmName}${stageLabel}`;

        const currentQuests = this.getCurrentLevelQuests();
        const questInLevel = mq.currentLevelQuestIndex + 1;
        const totalQuestsInLevel = currentQuests.length;

        let objectivesHtml = '';
        for (let i = 0; i < questDef.objectives.length; i++) {
            const obj = questDef.objectives[i];
            const state = questState.objectives[i];
            const current = state?.current || 0;
            const target = obj.target;
            const isComplete = current === true || current >= target;

            let progressText = '';
            let progressPercent = 0;

            if (obj.type === 'kill') {
                const kindText = obj.species || (obj.subType === 'elite' ? '精英' : obj.subType === 'boss' ? 'Boss' : '怪物');
                progressText = `击败 ${current}/${target} 只${kindText}`;
                progressPercent = Math.min(100, (current / target) * 100);
            } else if (obj.type === 'kill_boss') {
                progressText = current ? `已击败 ${obj.targetBoss}` : `击败 ${obj.targetBoss}`;
                progressPercent = current ? 100 : 0;
            } else if (obj.type === 'collect') {
                const resourceNames = { herbs: '灵草', iron: '玄铁', spiritStones: '灵石' };
                progressText = `收集 ${current}/${target} ${resourceNames[obj.resource] || obj.resource}`;
                progressPercent = Math.min(100, (current / target) * 100);
            } else if (obj.type === 'visit_map') {
                const mapNames = {
                    'xianxia-mountain': '山峰',
                    'xianxia-beach': '海滩',
                    'xianxia-plains': '平原',
                    'xianxia-canyon': '峡谷',
                    'xianxia-desert': '沙漠',
                    'xianxia-lake': '湖泊',
                    'xianxia-forest': '森林',
                    'xianxia-volcano': '火山',
                    'xianxia-cave': '洞穴',
                    'xianxia-heaven': '仙境'
                };
                progressText = current ? `已到达 ${mapNames[obj.targetMap] || obj.targetMap}` : `前往 ${mapNames[obj.targetMap] || obj.targetMap}`;
                progressPercent = current ? 100 : 0;
            } else if (obj.type === 'dungeon') {
                const dungeonNames = {
                    'spirit_stone_mine': '灵石矿脉',
                    'herb_garden': '灵草园',
                    'iron_mine': '玄铁矿'
                };
                const difficultyNames = { 'easy': '简单', 'medium': '普通', 'hard': '困难' };
                const dungeonName = dungeonNames[obj.dungeonId] || '副本';
                const diffName = obj.difficulty ? difficultyNames[obj.difficulty] || '' : '';
                progressText = current ? `已通关 ${dungeonName}${diffName ? `(${diffName})` : ''}` : `通关 ${dungeonName}${diffName ? `(${diffName})` : ''}`;
                progressPercent = current ? 100 : 0;
            } else if (obj.type === 'reach_level') {
                const currentLevel = this.game.persistentState.player.realm?.currentLevel || 1;
                const stageLabel = this.getStageDisplay();
                // 目标 / 当前都换算成总等级（玩家可见数字）；进度百分比仍按阶段内算
                const targetTotal = this.game.getTotalLevelAt(target);
                const currentTotal = this.game.getLevelDisplay().total;
                progressText = currentLevel >= target ? `${stageLabel} 已达到 Lv.${targetTotal}` : `${stageLabel} 达到 Lv.${targetTotal} (当前: ${currentTotal}级)`;
                progressPercent = Math.min(100, (currentLevel / target) * 100);
            } else if (obj.type === 'reach_stage') {
                const currentStage = this.game.persistentState.player.realm?.currentStage || 1;
                const targetLabel = this.getStageDisplay(target);
                const currentLabel = this.getStageDisplay(currentStage);
                progressText = currentStage >= target ? `已突破到 ${targetLabel}` : `突破到 ${targetLabel} (当前: ${currentLabel})`;
                progressPercent = Math.min(100, (currentStage / target) * 100);
            }

            objectivesHtml += `
                <div class="flex items-center gap-3 ${isComplete ? 'opacity-60' : ''}">
                    <div class="q-check${isComplete ? ' q-check-done' : ''}"></div>
                    <div class="flex-1">
                        <div class="text-sm ${isComplete ? 'line-through text-ink-soft' : 'text-ink'}">${progressText}</div>
                        ${!isComplete && progressPercent > 0 ? `<div class="q-progress mt-1"><div class="q-progress-fill" style="--w: ${progressPercent}%"></div></div>` : ''}
                    </div>
                </div>
            `;
        }

        // 奖励标签（.q-tag-* 语义色：经验蓝 / 灵石黄 / 技能点紫）
        let rewardsHtml = '';
        const rewards = questDef.rewards || {};
        if (rewards.exp) rewardsHtml += `<span class="q-tag q-tag-blue">+${rewards.exp} 经验</span>`;
        if (rewards.spiritStones) rewardsHtml += `<span class="q-tag q-tag-yellow">+${rewards.spiritStones} 灵石</span>`;
        if (rewards.skillPoints) rewardsHtml += `<span class="q-tag q-tag-purple">+${rewards.skillPoints} 技能点</span>`;

        // 面板头等级行：总等级 + 阶段内进度「Lv.26（6/10）」。
        // 两个数同源 = mq 视角（任务所在的阶段 / 等级）：用 getTotalLevelAt(mq.currentLevel) 而不是玩家当前总等级，
        // 否则玩家通过任务奖励升级 / 突破后 mq 落后时，会出现「Lv.27（6/10）」这种自相矛盾的行
        const levelLine = `Lv.${this.game.getTotalLevelAt(currentLevel, { currentRealm, currentStage })}（${currentLevel}/${levelCap}）`;

        // 同阶段多任务：分段进度条（已完成绿 / 当前青 / 未开始淡墨）
        let levelQuestProgressHtml = '';
        if (totalQuestsInLevel > 1) {
            levelQuestProgressHtml = `
                <div class="mt-3 flex gap-1">
                    ${currentQuests.map((q, i) => {
                        const isDone = i < mq.currentLevelQuestIndex;
                        const isActive = i === mq.currentLevelQuestIndex;
                        return `<div class="flex-1 h-1.5 rounded-full ${isDone ? 'bg-green-500' : isActive ? 'bg-primary' : 'bg-ink/10'}"></div>`;
                    }).join('')}
                </div>
            `;
        }

        contentEl.innerHTML = `
            <!-- 进度概览 -->
            <div class="text-sm font-bold text-primary-ink mb-1">
                第${currentRealm + 1}卷 · ${realmName}之路
            </div>
            <div class="text-xs text-ink-soft mb-3">
                ${stageDisplay} · 第${currentStage}阶 · ${levelLine}
                <span class="ml-2">任务 ${questInLevel}/${totalQuestsInLevel}</span>
            </div>

            <!-- 当前任务卡片 -->
            <div class="q-card p-4 mb-3">
                <h3 class="text-base font-bold text-ink mb-1">${questDef.name}</h3>
                <p class="text-sm text-ink-soft mb-4">${questDef.description}</p>

                <!-- 目标列表 -->
                <div class="space-y-3 mb-4">
                    ${objectivesHtml}
                </div>

                ${levelQuestProgressHtml}

                <!-- 奖励预览 -->
                ${rewardsHtml ? `<div class="flex flex-wrap gap-2 pt-3 border-t-2 border-ink/10">${rewardsHtml}</div>` : ''}
            </div>

            <!-- 已完成任务 -->
            <div class="mt-2">
                <button id="toggle-completed-quests" class="text-sm text-ink-soft hover:text-ink flex items-center gap-2">
                    <i class="fa fa-chevron-right text-xs transition-transform"></i>
                    已完成任务 (${mq.completedQuests.length})
                </button>
                <div id="completed-quests-list" class="hidden mt-2 space-y-1 max-h-40 overflow-y-auto">
                    ${mq.completedQuests.map(id => {
                        // 优先从名称映射缓存查找
                        let name = this._questNameMap[id];
                        if (!name) {
                            // 从内存缓存中查找任务名称
                            for (const key in this._questCache) {
                                const cached = this._questCache[key];
                                const found = cached.find(q => q.id === id);
                                if (found) {
                                    name = found.name;
                                    this._questNameMap[id] = name; // 缓存起来
                                    break;
                                }
                            }
                        }
                        // 回退到 metadata 查找
                        if (!name) {
                            for (let r = 0; r <= 5; r++) {
                                const quests = this.game.metadata.mainStoryQuests[r] || [];
                                const q = quests.find(q => q.id === id);
                                if (q) {
                                    name = q.name;
                                    this._questNameMap[id] = name; // 缓存起来
                                    break;
                                }
                            }
                        }
                        // 最后从ID重新生成名称
                        if (!name || name === id) {
                            name = this.regenerateQuestNameFromId(id);
                            if (name !== id) {
                                this._questNameMap[id] = name; // 缓存起来
                            }
                        }
                        return `<div class="text-sm text-ink-soft flex items-center gap-2"><i class="fa fa-check-circle text-green-600"></i>${name}</div>`;
                    }).join('')}
                </div>
            </div>
        `;

        const toggleBtn = document.getElementById('toggle-completed-quests');
        const completedList = document.getElementById('completed-quests-list');
        if (toggleBtn && completedList) {
            toggleBtn.addEventListener('click', () => {
                const isHidden = completedList.classList.contains('hidden');
                completedList.classList.toggle('hidden');
                toggleBtn.querySelector('i').style.transform = isHidden ? 'rotate(90deg)' : '';
            });
        }
    }

    /**
     * 显示主线任务面板
     */
    showMainQuestPanel() {
        const modal = document.getElementById('main-quest-modal');
        if (modal) {
            modal.classList.remove('hidden');
            // 打开时回到「当前任务」tab（onShow 会刷新当前任务 + 剧情回顾）
            this.game.switchQuestTab('current');
            this.showStoryReview();
        }
    }

    /**
     * 隐藏主线任务面板
     */
    hideMainQuestPanel() {
        const modal = document.getElementById('main-quest-modal');
        if (modal) {
            modal.classList.add('hidden');
        }
    }

    /**
     * 显示任务完成弹窗
     */
    showQuestCompletePopup(questDef) {
        const popup = document.getElementById('quest-complete-popup');
        const titleEl = document.getElementById('quest-complete-title');
        const rewardsEl = document.getElementById('quest-complete-rewards');

        if (!popup || !titleEl || !rewardsEl) return;

        titleEl.textContent = `✨ ${questDef.name} 完成！`;

        // 奖励行用 .q-tag-*（旧的 -300 浅色字在纸底弹窗上看不清）
        const rewards = questDef.rewards || {};
        const rewardTags = [];
        if (rewards.exp) rewardTags.push(`<span class="q-tag q-tag-blue"><i class="fa fa-star mr-1"></i>经验 +${rewards.exp}</span>`);
        if (rewards.spiritStones) rewardTags.push(`<span class="q-tag q-tag-yellow"><i class="fa fa-coins mr-1"></i>灵石 +${rewards.spiritStones}</span>`);
        if (rewards.skillPoints) rewardTags.push(`<span class="q-tag q-tag-purple"><i class="fa fa-bolt mr-1"></i>技能点 +${rewards.skillPoints}</span>`);
        if (questDef.rewardItems) {
            for (const item of questDef.rewardItems) {
                if (item.type === 'equipment') {
                    const slotName = this.game.metadata.equipmentSlotConfig?.[item.slot]?.name || '装备';
                    const rarityName = item.rarity === 'white' ? '普通' : item.rarity === 'blue' ? '稀有' : '史诗';
                    rewardTags.push(`<span class="q-tag q-tag-green"><i class="fa fa-shield-halved mr-1"></i>${rarityName}${slotName}</span>`);
                }
            }
        }

        rewardsEl.innerHTML = rewardTags.length
            ? `<div class="flex flex-wrap justify-center gap-2">${rewardTags.join('')}</div>`
            : '<div class="text-ink-soft text-sm">无奖励</div>';

        popup.classList.remove('hidden');

        setTimeout(() => {
            popup.classList.add('hidden');
        }, 3000);
    }
}

// 导出
if (typeof module !== 'undefined' && module.exports) {
    module.exports = MainQuestSystem;
} else {
    window.MainQuestSystem = MainQuestSystem;
}
