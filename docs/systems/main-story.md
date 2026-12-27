# 主线剧情与任务系统

**最后更新**: 2026-12-16
**实现文件**: `story-data.js`（剧情数据：场景 / 叙事节拍 / 角色背景 / 世界观条目）、`story-engine.js`（全屏剧情播放：翻页 / 打字机 / 选项 / 好感度 / flag）、`story-beat-engine.js`（任务间环境叙事）、`mainQuest.js`（主线任务生成 / 进度 / 触发）、`dailyQuest.js`（每日任务）、`affinitySystem.js`（好感度）、`game.js`（状态初始化 + 钩子）
**相关文档**: [地图系统](./map-system.md) | [副本系统](./dungeon.md) | [事件系统](../guides/event-system.md)

> 本文由 v2.1（2026-03）按代码现状重写。旧文档的「42 个里程碑场景 / 场景定义在 game-metadata.js / 8 种任务模板含 collect_*」均已过时；末尾「系统可玩性提升（规划中）」占位段删除（灵宠已实现，见 README；其余项目无设计稿，不进文档）。

---

## 一、三层叙事

| 层 | 载体 | 触发 | 数据 |
|----|------|------|------|
| **里程碑剧情** | 全屏覆盖层 `#story-overlay`，立绘 + 打字机 + 选项 | 进入新境界 / 阶段过渡 / Boss 击杀 / 境界圆满 | `StoryData.mainStoryScenes`（**110 个场景**） |
| **环境叙事（beat）** | 轻量文字提示，不打断玩法 | 任务完成（`quest:complete`） | `StoryData.interQuestBeats`（17 条） |
| **日志叙事** | 战斗日志一句话 | 任务完成 | `questTemplateConfig.narrativeTemplates` |

### 场景 id 规则

| 类型 | id | 数量 | 触发点（`mainQuest.js`） |
|------|----|------|--------------------------|
| 境界开篇 | `{realm}_chapter_start` | 6 | 新号：`game.js` 登录初始化 `!hasQuestData` 分支 `initLevelQuests` 成功后、`viewedScenes` 为空时 `mainQuestSystem.triggerStory(realm + '_chapter_start')`（2026-12-19 修：之前只有 `initMainQuest` 会播，而它只在 `initLevelQuests` 抛异常的 catch 里才被调 → **新号开篇从来没播过**）；突破进新境界：`initMainQuest(realm)` |
| 阶段过渡 | `r{realm}_stage_{4,7,10}_start` | 18 | 进入第 4 / 7 / 10 阶段第 1 级 |
| Boss 战后 | `r{realm}_boss_{bossName}` | 12 | `isMilestone` 任务完成（`storyTrigger`） |
| 境界圆满 | `r{realm}_realm_final` | 6 | 第 10 阶段最后一级任务完成（`isFinalQuest`） |
| 任务后短剧 | `{quest}_complete`（如 `sect_mission_complete`、`foundation_plains_complete`） | 25 | **无触发点**——`storyTrigger` 全指向 `realm{N}_Q{n}` 支线 / `r{realm}_boss_*`，这批是早期遗留数据（2026-12-19 删了武者卷 5 段「村庄 → 上山拜师」，和出生在宗门冲突） |
| 突破 | `realm_breakthrough_{1..5}` | 5 | 突破境界 |
| 支线故事 | `realm{N}_Q{n}`（`StoryData.sideStories`，带 `unlock`） | 34 | 境界 ≥ `realmMin` 且好感度达标 |
| 飞升结局 | `final_ascending` | 1 | 第六卷圆满 |

> 全部在 `story-data.js`。`game-metadata.js::storyScenes.scenes` 是**空对象**（历史遗留），`StoryEngine.getScene` 两个地方都查，实际只命中 `StoryData`。

### 选项 / 好感度 / flag

- 场景某一页可带 `choices: [{ text, next, affinity: {角色: +n}, flags: {名: true} }]`；选后跳到 `_pageMap[next]` 页
- `affinity` 累加到 `persistentState.mainStory.affinity[角色]`（初始化表 9 个角色：村长 / 师尊 / 师兄 / 弟子 / 长老 / 故友 / 天道之音 / 神秘旅者 / 小霜）。**2026-12-19 起武者卷开篇 `0_chapter_start` 的好感度 key 是「掌门」**（出生地在宗门，喊话的从村长改成掌门）。注意初始化表里**没有**掌门——`StoryEngine.handleChoice` 原来是 `if (affinity[char] !== undefined)` 守卫，表外角色直接丢；现改成走 `affinitySystem.addAffinity(char, n)`（单一入口：会存档、表外角色自动建 key；mock 没有 `affinitySystem` 时按同样语义手写）。剧情里写新角色不用再改三处初始化表
- **武者卷开篇 `0_chapter_start`（2026-12-19 改写）**：出生地是宗门（v2.21），所以是「青云宗外门弟子 + 妖兽袭山门 + 掌门喊话」，不再有山村 / 村长；**第 5 页是引导页**——宗门里没有怪，新号第一个任务（模板 `visit_map → xianxia-mountain`）要出门，明说「去仙侠山峰迎击」（2026-12-23 文案更新：宗门传送阵退役，现在是「掌门指向宗门右侧的蓝色传送门」）。分支页（`_pageMap`）不再带 `next`，走完线性回到引导页（`_lastLinearIndex + 1`）。武者卷 5 段「村庄 → 上山拜师」旧剧情（`awaken_complete` 等）已删——零触发点且和新开场矛盾
- `flags` 写入 `mainStory.flags`，供后续条件判断
- `sceneAffinityMap`：场景播放完自动加好感度（与选项叠加）
- 支线故事（`StoryData` 中带 `unlock` 的场景）按境界 + 好感度门槛解锁（`_isSideStoryUnlocked`），完成后可解锁 `loreEntries`（世界观条目，6 条：永恒寒冬真相 / 苍玄子的选择 / 六位化神 / 师尊往事 / 神秘旅者 / 师兄商会）

---

## 二、世界观

极北永冬之地，苍玄子以封印将世界时间停在「冬」。玩家是第六位化神，打破封印飞升。六卷：

| 卷 | 境界 | 标题 | 伴随角色 | 目标 |
|----|------|------|---------|------|
| 一 | 武者 | 武者之路 | 师尊 | 突破武者极限 |
| 二 | 炼气 | 炼气有成 | 师兄 | 筑基凝真 |
| 三 | 筑基 | 筑基求真 | 弟子 | 结成金丹 |
| 四 | 金丹 | 金丹大道 | 长老 | 碎丹成婴 |
| 五 | 元婴 | 元婴无双 | 故友 | 元神合道 |
| 六 | 化神 | 化神超脱 | 天道之音 | 打破寒冬，飞升 |

---

## 三、主线任务（模板生成，`mainQuest.js`）

每个等级生成 **2 个**任务，id `r{realm}_s{stage}_l{level}_q{1,2}`。

### 模板选取（`selectQuestTemplates`）

| 条件 | 模板 |
|------|------|
| 第 10 阶段最后一级 | `kill_boss` + `kill_elite`（`isFinalQuest` → 圆满剧情） |
| 每 5 级（非末级） | `kill_boss` + `kill_elite`（`isMilestone` → Boss 剧情） |
| 阶段第 1 级（非 4/7/10 阶段） | `visit_map` + `kill_normal` |
| 奇数级 | `kill_normal` + `dungeon_{stone,herb,iron}`（按 `level % 3` 轮换） |
| 偶数级 | `kill_elite` + `dungeon_*` |

共 **7 种模板**：`kill_normal` / `kill_elite` / `kill_boss` / `visit_map` / `dungeon_stone` / `dungeon_herb` / `dungeon_iron`。旧的 `collect_*`（资源采集）已被副本任务替代，由 `selectDungeonTemplate(levelInStage)` 按 `levelInStage % 3` 轮换三个资源副本。

> **2026-12-27 bug 修复**：① `kill_boss` 的 Boss 可达性过滤升级为**按章节门槛**（`_reachableBossPool` 查 Boss 所在章节 reqStage，不再只查图门槛——草原之王 r1s8 才刷，炼气前期接到它=卡死）；全不可达时该等级点**降级为精英猎杀**（milestone 奖励保留），8 阶起草原之王合法回归。② 单挑副本胜利事件补 `isBoss/isElite` 字段（原与波次副本口径不一致）；③ mainQuest 监听器兼容 `battle:victory` 的 `enemy` 对象/字符串两种形状（原对象形状 `.includes` 抛 TypeError 被吞 → 野外杀 Boss 任务永不计数）。回归测试 `tests/regression/questBossReachability.test.js`（11 条）。

### 数值（`questTemplateConfig`）

```
stageMultiplier  = [1.0, 1.3, 1.6, 2.0, 2.4, 2.8, 3.3, 3.8, 4.3, 5.0]
realmMultiplier  = [1.0, 1.5, 2.2, 3.2, 4.5, 6.5]
scalingBase      = { baseKill: 5, baseCollect: 8, baseExp: 80, baseGold: 40 }

kill_normal 目标 = max(3, floor(5 × stageMult × (1 + level × 0.06)))
kill_elite 目标 = max(1, floor(2 × stageMult × (1 + level × 0.05)))
```

### 进度来源

| 目标类型 | 驱动方式 |
|----------|----------|
| 击杀（普通 / 精英 / Boss） | `battle:victory` 事件（`combatlogic.js:835` 发）→ `trackMainQuestProgress('enemy_killed', …)` |
| 副本 | `dungeon:complete` 事件 |
| 访问地图 | 由 `game.js::travelToMap` / `loadGame` 直接调用 `trackMainQuestProgress('map_visited', …)` 和 `trackDailyQuestProgress('map_visited', …)`（不走事件；曾有 `map:visit` 死监听，2026-12 已删） |
| 资源采集 | 监听 `resource:collect`（`mainQuest.js:407`），**无人发送**——`collect_*` 任务已改成副本任务后的残留 |

---

## 四、每日任务（`dailyQuest.js`）

- 每天（服务器时间，`getServerDayString()`）随机 3 个不重复，模板池 8 种：`daily_kill_normal / kill_elite / kill_boss`、`daily_dungeon_{stone,herb,iron,exp}`、`daily_visit_map`
- 基础值 `dailyQuestConfig.baseValues: { kill: 10, collect: 12, boss: 1, exp: 60, spiritStones: 30, activity: 10 }`，按 `stageMult × realmMult` 缩放
- 连续完成：3 / 5 / 7 / 14 / 30 天 → 奖励 +50% / +80% / +100% / +150% / +200%，额外活跃度 30 / 60 / 100 / 200 / 500，称号「小有成就」→「一月大成」
- 活跃度目前**只累计不兑换**（无商店）

---

## 五、存档结构

```javascript
persistentState.mainQuest = {                 // 任务进度（与剧情状态分开存）
  currentRealm, currentStage, currentLevel,    // 任务所在的境界 / 阶段 / 阶段内等级（mq 视角，面板头显示时用 game.getTotalLevelAt(currentLevel, { currentRealm, currentStage }) 换算成总等级）
  currentLevelQuestIndex,                     // 当前等级内做到第几个任务
  completedQuests: [],
  questData: { [questId]: { progress, completed, … } }
}
persistentState.mainStory = {                 // 剧情状态
  viewedScenes: ['0_chapter_start', …],
  currentScene: null,
  choices: { '[sceneId:pageIndex]': '选项文本' },
  flags: { [name]: true },
  affinity: { 村长: 0, 师尊: 0, … },           // 9 角色
  beatHistory: { 'r0_s1': { beats: [...], totalBeatsThisRealm, lastBeatTimestamp } },
  loreEntries: ['winter_seal', …],
  sideActs: {                                  // 幕制外传进度（2026-12-27 第四批，story.acts 存在的外传用）
    [storyId]: { act: 1,                       // 当前幕（1-based，指向正在推进的幕）
                 chain: [{ current: 0 }, …],   // 当前幕链环进度：kill = 计数、visit_map/kill_boss/dungeon = true/false
                 doneActs: [1, …] }            // 已完成幕号（发奖后记录）
  },
  seenUnlocks: ['donghai_legacy', …]           // 已提示过解锁的外传线（2026-12-27 触达修复：checkSideStoryUnlocks 幂等用）
}
persistentState.dailyQuests = { lastRefreshDate, quests: [], activityPoints, streak, totalCompleted, completedToday }
```

任务定义**不进存档**：每级 2 个任务按 `r{realm}_s{stage}_l{level}` 现算并缓存在内存（`_questCache`），只存进度。

> **2026-12-27 外传触达修复**：外传有 6 幕内容但玩家看不到（藏第三 tab、零引导）。补三处：`hasClaimableSideStory()`（已解锁未完成的线——回宗门按钮红点 + 任务面板外传 tab「新」角标的判定源）、`checkSideStoryUnlocks(realm, stage)`（attemptBreakthrough 成功后弹「新外传解锁」Toast + 战斗日志，`seenUnlocks` 幂等）。幕间 realmMin 门槛（3/4/5）与所在图 mapRealmRequirements 持平（海屋 r1s2 / 归墟 r3s5 / 冥泽 r4s6），是有意的内容节奏，**不调**——调了会造出「链环要求去图门槛不够的图」的死任务。

### 幕制外传（2026-12-27 第四批：东海「龙宫遗诏」三幕 + 幽冥「幽冥灯影」两幕）

`StoryData.sideStories` 里带 `acts` 数组的外传走幕制（老外传无 `acts`，整卷连播不受影响）：

- **解锁**：外传整体 `unlock.realmMin`（面板出现）；幕解锁 = `act.unlock.{realmMin, stageMin}` + `prevAct ∈ doneActs`（第一幕无 prevAct）。`_isActUnlocked` 判定。
- **播放**：`playSideStory` → 有 `acts` 时 `_playActStory` 播当前幕的开卷场景（`side_donghai_N` / `side_jiuyou_N`，约定 `side_{前缀}_{幕序}`）。
- **推进**：`trackActProgress` 挂在 `trackMainQuestProgress` 同一事件流入口（`enemy_killed` / `map_visited` / `dungeon_completed`），objective 匹配语义与主线一致（`kill` 按 `eventData.name.includes(species)`、boss 环要求 `isBoss`）。链环全满 → 幕完成：`_grantActReward` 发 `act.reward.{breakthroughStones, spiritStones}` 进 `persistentState.resources`，`act` 指向下一幕、`chain` 按新幕重置。
- **面板**：外传面板按幕渲染——当前幕 ▶ 可点、链环进度条（✓ 绿色 = 满）、锁幕 🔒；全部完成后重播终幕场景（不再发奖）。
- **数据契约测试**：`tests/story/worldExpansionStory.test.js` 锁「链环引用真实数据」（visit 图在 `mapRealmRequirements`、kill 怪在 `enemyTypes` 且在所在图池、dungeon id 在 `resourceDungeons`）+ 幕制行为全链路（推进→发奖→解锁链→二幕通关 170 突破石 + 50000 灵石）。

---

## 六、相关测试

`dailyQuest.js` / `mainQuest.js` 目前**无直接单测**（仅 `loadRealGame` 流程回归间接覆盖）。已记入 TODO。

---

## 变更历史

| 日期 | 内容 |
|------|------|
| 2026-12-26 | **「南下侦查」试点任务线 + kill 目标怪种匹配**：炼气 2 阶第 1 级（r1_s2_l1）插入 3 张连锁主线卡——「狼群清剿」草原狼×10 →「野牛推平」野牛精×8 →「精英扫荡」精英×5（全平原怪池），真空期里给玩家一条看得见的任务线（世界扩容设计稿第二批③）。机制新增 kill objective `species` 怪种匹配（名字 includes，与 kill_boss 同语义）+ 进度文本带怪名（「击败 3/10 只草原狼」）。复用现有主线面板/事件/推进，零 UI 改动；外传卷（东海线）泛化时把 `selectQuestTemplates` 特判改数据驱动表。`tests/quest/mainQuest.test.js` 新 5 |
| 2026-12-26 | **巅峰剧情指错 Boss**（玩家 report「武道巅峰让我杀冰霜巨人，可我都打到第二张地图了」）：六卷 `stage_10_start` 巅峰剧情的平行结构是「指向本境界 bossPool 末位 = 最终考验」（炼气草原之王 / 筑基沙漠之王 / 金丹森林守护者 / 元婴火山领主 / 化神元始天尊），唯独武者卷指了冰霜巨人（pool[0]，开篇 5 级就杀过的怪）——台词「击败冰霜巨人，修仙之路才算真正开始」放在巅峰自相矛盾，还把玩家往回指。修：`r0_stage_10_start` 文案改为指向龙王（武者境最终 Boss，海滩；主线任务 stage 10 最后一关让杀的也正是它）。`game.test.js` +1（六卷巅峰剧情指向 bossPool 末位） |
| 2026-12 | 文档按现状重写；`collect_*` 任务已在 2026-07 改为副本任务 |
| 2026-03-22 | v2.1：模板任务系统 + 每日任务 + 六卷剧情 + 叙事节拍 + 好感度 / flag |
