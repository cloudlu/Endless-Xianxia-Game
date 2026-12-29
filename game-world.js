// game-world.js — 世界与 UI 事件域（自 game.js class 拆出；行为零变化）
//
// 分工：地图移动 / 世界地图面板 / 地图发现 / 宗门 HUD / 会话加载 / updateUI / bindEvents（2026-12-29 TODO L116）
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined') return;
    const P = EndlessCultivationGame.prototype;

    // ===== 地图移动系统 =====

    // 获取地图连接定义（线性路线）
    P.getConnections = function () {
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
    P.buildAdjacencyMap = function (connections) {
        const adjacencyMap = {};

        connections.forEach(([mapA, mapB]) => {
            if (!adjacencyMap[mapA]) adjacencyMap[mapA] = [];
            if (!adjacencyMap[mapB]) adjacencyMap[mapB] = [];

            adjacencyMap[mapA].push(mapB);
            adjacencyMap[mapB].push(mapA);
        });

        return adjacencyMap;
    }


    // 宗门（mapBackgrounds[0].type === 'sect'）：可行走、无怪的枢纽。不传参看当前图；传 type 按类型判断
    P.isSectMap = function (type) {
        if (type !== undefined) return type === 'sect';
        return this.metadata.mapBackgrounds?.[this.persistentState.currentBackgroundIndex]?.type === 'sect';
    }

    /**
     * 宗门交互物分发（qmap.js::_qmapSyncSectLayer 建 DOM 节点，点击调这里）
     * @param {string} featureId  metadata.sect.features[].id
     */
    P._interactSectFeature = function (featureId) {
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
    P._sectOpen = function (action) {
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
    P._sectMasterStoryId = function () {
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
    P._sectMasterChat = function () {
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
    P._updateSectBadge = function () {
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
    P.hasUpgradableSkill = function () {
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
    P._syncSectHud = function () {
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
    P._applyHudArt = function () {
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
    P._applyDockArt = function () {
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
    P.getTeleportCost = function (targetMapType, options = {}) {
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

    P.travelToMap = function (targetMapType, options = {}) {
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
    P.getMapUnlockHint = function (mapType) {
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
    P.getAvailableMaps = function () {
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
    P._normalizeDiscoveredMaps = function () {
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
    P.isMapDiscovered = function (mapType) {
        const discovered = this._normalizeDiscoveredMaps();
        if (discovered.includes(mapType)) return true;
        if (mapType === 'sect') return true;
        if (!this.metadata?.mapRealmRequirements?.[mapType]) return true;
        // 发现是派生状态（不依赖「什么时候结算」）：境界达门槛 → 听说；到过它的任一相邻图 → 听说
        return this._discoverReasons(mapType).length > 0;
    }

    /** 这张图为什么被发现（空数组 = 还在迷雾里）：'visited' / 'realm' / 'neighbor' */
    P._discoverReasons = function (mapType) {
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
    P.refreshMapDiscovery = function () {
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
    P.onMapVisit = function (mapType) {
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


    /**
     * 世界地图（2026-12-20 迷雾版）：底图全亮是主角，上面盖一层「迷雾」按已发现的地标挖洞；节点是地标 pin（图标 + 名字），不再是圆圈 + 连线。
     *   未发现：迷雾里只有一颗微弱的「?」星点（不知道那是什么）
     *   已发现·锁定：迷雾散开，pin 灰 + 门槛小字（「需武者中期」），不可点
     *   已解锁：pin 亮、可点；当前位置脉冲
     * 坐标 / 图标 / 挖洞半径全部来自 metadata.worldMapLandmarks（单一真相源），不在这里写死。
     */
    P.showMapSelectionPanel = function () {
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
    P._wmSwitchTab = function (pageId) {
        const modal = typeof document !== 'undefined' ? document.getElementById('temp-map-modal') : null;
        if (!modal) return;
        modal.querySelectorAll('.wm-page').forEach(el => el.classList.toggle('wm-page-active', el.classList.contains(`wm-page-${pageId}`)));
        modal.querySelectorAll('.wm-tab').forEach(el => el.classList.toggle('wm-tab-active', el.classList.contains(`wm-tab-${pageId}`)));
    }

    // 简单地图选择弹窗
    P.showSimpleMapModal = function (html) {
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
    P.loadUserFromSession = async function () {
        // 防止无限跳转循环
        const redirectCount = parseInt(sessionStorage.getItem('redirectCount') || '0');
        if (redirectCount > 3) {
            console.error('检测到跳转循环，停止自动跳转');
            sessionStorage.removeItem('redirectCount');
            this.revealGameIfSplashed();   // 停在错误提示页时不锁遮罩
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

                    // ✅ 如果加载失败，停止后续初始化（揭遮罩——失败页不能锁死在背景图上）
                    if (loadResult === null) {
                        console.error('游戏加载失败，停止初始化');
                        this.revealGameIfSplashed();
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

                    // 延迟跳转，避免循环（跳转前揭遮罩——不把失效页锁死在背景图上）
                    this.revealGameIfSplashed();
                    setTimeout(() => {
                        window.location.href = 'login.html';
                    }, 2000);
                }
            } else {
                // 未登录，延迟跳转到登录页面（给页面加载时间）
                console.log('未找到登录信息，2秒后跳转到登录页面');
                sessionStorage.setItem('redirectCount', (redirectCount + 1).toString());

                // 跳转前揭遮罩
                this.revealGameIfSplashed();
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

            // 跳转前揭遮罩
            this.revealGameIfSplashed();
            setTimeout(() => {
                window.location.href = 'login.html';
            }, 2000);
        }
    }

    /**
     * 揭开启动遮罩 #boot-splash（2026-12-29）：加 .boot-reveal 淡出、400ms 后移除节点。
     * 幂等（已揭开就跳过）；遮罩不存在（测试沙箱 / 已移除）无害。
     * 调用点：initAfterLogin 尾段（UI 首帧 + bindEvents 完）与 loadUserFromSession 的各跳转分支前。
     */
    P.revealGameIfSplashed = function () {
        const splash = typeof document !== 'undefined' ? document.getElementById('boot-splash') : null;
        if (!splash || splash.classList.contains('boot-reveal')) return;
        splash.classList.add('boot-reveal');
        setTimeout(() => splash.remove(), 450);
    }
    
    // 更新管理员控制按钮的显示状态
    P.updateAdminControls = function () {
        const isAdmin = this._user.role === 'admin';
        console.debug("新功能，待开发！");
    }

    // 可复用的条形更新函数（统一更新条形和文本显示）
    // elementPrefix: 元素ID前缀，如 'hp' 或 'energy'
    // current: 当前值
    // max: 最大值
    // suffixes: { bar: '-bar', display: '-display' } 后缀配置（可选，使用默认值）
    P.updateProgressBar = function (elementPrefix, current, max, suffixes = { bar: '-bar', display: '-display' }) {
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
    P.updateUI = function () {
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
    P.formatTime = function (seconds) {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    
    // 开始属性恢复（生命/灵力）
    P.startStatRegeneration = function () {
        this.timers.resourceTimer = setInterval(() => {
            this.regeneratePlayerStats();
        }, 1000);
    }

    // 停止战斗音乐（移至 audio.js）
    P.stopBattleMusic = function () {
        // placeholder to avoid undefined calls
    }

    // 玩家属性自动恢复（生命/灵力）。
    // 2026-12-23 资源墙 §10.1①：战斗中暂停【基础】自动回复（0.5% 血 / 2% 蓝每秒）——损血损耗必须能攒起来，
    // 否则墙被秒级回复擦掉（打 190 级怪损 96% 一会儿就满了）。装备自带 hpRegen / energyRegen 保留：
    // 装备续航是 build 价值（投入越多越强），也是战斗内唯一的回复手段（配合药剂每场 3 瓶）。
    // 地图行走 / 挂机（不在战斗中）完全不受影响。
    P.regeneratePlayerStats = function () {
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
    P.bindEvents = function () {
        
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
                const { action, petId, eggId, feedTimes } = btn.dataset;
                if (action === 'hatch') { this.petSystem._handleHatch(eggId); return; }            // 灵兽园孵化（2026-12-29）
                if (action === 'stoneFeed') { this.petSystem._handleStoneFeed(petId, Number(feedTimes) || 1); return; }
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

        // 形象切换器（2026-12-29）：‹ › 循环「自动 + 5 档」，大图实时预览；入口只在人物面板（战斗外）
        bindEvent('#appearance-prev', 'click', () => { this._appearanceCyclePrev(); });
        bindEvent('#appearance-next', 'click', () => { this._appearanceCycleNext(); });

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
})();
