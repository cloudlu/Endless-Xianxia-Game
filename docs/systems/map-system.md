# 🗺️ 地图系统设计文档

**最后更新**: 2026-12-19
**版本**: v2.0（2D 卷轴）
**实现文件**: `map.js`（逻辑层：分布 / 寻路 / 碰撞 / 场景生命周期，~1540 行）、`mapChapter.js`（章节化逻辑层：章节表 / 分布 / 切章 / 首通，~180 行，2026-12-19）、`qmap.js`（2D 卷轴渲染层，PixiJS，~1050 行，覆盖 `map.js` 的呈现方法）、`qchapter.js`（章节表现层：色调 / 标题卡 / 出口标 / 章节点）、`game.js`（地图切换 / 传送 / 首访）、`sizes.js`（坐标基准）
**相关文档**: [副本系统](./dungeon.md) | [平衡性](./balance.md) | [UI 设计](../ui/design.md) | [美术资源](../art.md)

> 本文由 v1.17 精简而来：删除三段「原设计（已废弃）」、不存在的测试脚本、过时行号；新增「2D 卷轴呈现层」。

---

## 🎯 设计目标

1. **线性递进**：玩家按固定路线推进，地图按境界解锁（境界是下限，高境界可回低图刷材料）
2. **相邻限制已删（2026-12-23）**：任意已解锁地图可直达，传送按距离收灵石（`10 + 10×最短站数`，宗门出发免费）；境界门槛承担 gating（传送点免费但不绕过境界）
3. **横版卷轴**：每张地图是一条 3 段的横向长卷，出生点在最左（村口），越往右越强，BOSS 在最右段
4. **宗门是家**（2026-12-19）：`mapBackgrounds[0]` 是无怪的宗门「青云宗」，新号出生在这里；进出免费、不限相邻、不看境界，它是任何玩家的保底出口。详见 [宗门枢纽](#-宗门枢纽mapbackgrounds0--sect)

---

## 🏔️ 地图配置

### 宗门枢纽（`mapBackgrounds[0]` = `sect`）

| 项 | 规则 |
|---|---|
| 数据 | `{ type: 'sect', name: '青云宗' }`；`metadata.sect = { type, nearRange: 8, features: [10 条] }`，每条 `{ id, kind: 'panel' \| 'npc', action / npc, x, label, icon, image }`——`kind: 'panel'` 带 `action`（功能名，2026-12-19 起替代 dock 按钮 id `panel`，`game.js::_sectOpen` 按表直接调系统方法）；10 个建筑 x 等距 18（掌门居中 0，左翼 5 个 −90…−18、右翼 4 个 18…72；2026-12-22 传送阵退役后右翼左移补位），`nearRange` 8（≥ 建筑半宽 + 玩家半身 ≈ 127px，< 间距一半，任何时刻最多亮一个）；建筑标高度 = 角色屏幕高 × 1.1（`qmap.js::_qmapSyncSectLayer` 每帧写 `--sect-node-h`，2026-12-19 晚从 CSS 写死 56px 改过来），10 张图全出；玩家走到建筑同一列（x 盒重叠 + 头顶在建筑脚线之上）该建筑半透明（`.q-sect-node-behind`，层在 canvas 之上不透明会盖掉角色） |
| 不参与 | 不在 `mapRealmRequirements` / `mapEnemyMapping` / `mapEnemyZones` / `mapConnections` 里（`mapRewardMultipliers` 2026-12-20 已删——从未有代码读它）；`getAvailableMaps()` 过滤它（世界地图只有 10 张野外图）；`dailyQuest visit_map` 不选它；`onMapVisit` 首访奖励不给它（出生地没有「首访」） |
| 进出 | `travelToMap('sect')` 永远 `true`（免费、不看境界）；`travelToMap(type, { fromSect: true })` 从宗门出发：免费，**境界门槛照旧**；野外 → 不限相邻（2026-12-23 起，任意已解锁地图直达，传送按距离收灵石） |
| 刷怪 | `createEnemyDistribution()` 在宗门短路返回 `{ boss: 0, elite: 0, zones: [[], [], []] }`——`generateMiniMap` / `refreshZoneIfEmpty` 都从这个分布拿怪，自然什么都不放；`forceSpawnQuestBoss` 在宗门提示「请先前往野外地图」 |
| 出生点 | `getSpawnX()` 在宗门返回 **−4**（掌门 x = 0 前 4 单位）；野外仍是 `SPAWN_X = −108` |
| 传送点 | `waypoints` 永远含 `'sect'`（`SaveMigration.normalizePlayerInventory` 和 `game._normalizePlayerInventory` 幂等补齐，排最前）；`teleportToWaypoint('sect')` 永远成功 |
| 入口 | 野外右上角 🏠 `#return-sect-btn`（`bindEvent`）；宗门内点右边界蓝色光门（`qmap.js::_qmapSectGateSync`，x = B−6，旧传送阵 DOM 节点已退役）→ `showMapSelectionPanel()`（面板按 `isSectMap()` 自带 `fromSect`） |

判断一处：`game.isSectMap(type?)`——不传参看当前图，传 type 按类型判断。`map.js` / `dailyQuest.js` 调它时用 `typeof this.isSectMap === 'function'` 守卫（单测的 mock game 可能没挂这个方法）。

交互物的呈现（DOM 悬浮层、走近高亮、点击分发、HUD 显隐）见 [UI 设计 · 宗门枢纽](../ui/design.md#宗门枢纽v221mapbackgrounds0type--sect可行走无怪)。

### 境界

| 索引 | 名称 | 阶段等级上限 |
|------|------|-------------|
| 0 | 武者 | 10 → 20 → 30 |
| 1 | 炼气 | 10 → 15 → 20 → 25 |
| 2 | 筑基 | 20 → 25 → 30 → 35 |
| 3 | 金丹 | 30 → 35 → 40 → 45 |
| 4 | 元婴 | 40 → 45 → 50 → 55 |
| 5 | 化神 | 50 → 55 → 60 → 65 |

来源：`game-metadata.js` → `realmConfig`

### 地图门槛与路线（`mapRealmRequirements` / `mapConnections`）

**2026-12-20 门槛从「大境界」细化到「阶段」**（`{ realm, stage, name }`）。背景：经验曲线改按总等级（`40 × T^1.35`）后，海滩 = 炼气 要 **2,127 杀 / 5.9h**——新号前 6 小时只能待在山峰，玩家「一直开不了第二张地图」比改曲线前更严重了（10 张图挤在 6 个境界点上，最后一张 1451 级才开）。现在按击杀节奏分布，10 张图覆盖到元婴中期（≈ 54% 击杀进度），之后是元婴 / 化神的 endgame 养成：

| 地图 id | 名称 | 门槛 | 总等级 | 累计击杀 | 间隔 | Q 版资源（`Images/qstyle/map-*-{1,2,3}.webp`） | 氛围粒子 |
|---------|------|------|------|------|------|------|------|
| `sect` | 青云宗（宗门） | **无**（永远可进） | — | — | — | `sect`（`map-sect-{1,2,3}.webp`，自己的三段图） | 无（无 BOSS） |
| `xianxia-mountain` | 山峰 | 武者初期（stage 1） | 1 | 0 | — | snow | 雪 `snow` |
| `xianxia-beach` | 海滩 | **武者中期**（stage 4） | 31 | 163 | 0.5h | beach | 水泡 `bubble` |
| `xianxia-forest` | 森林 | 武者后期（stage 7） | 91 | 693 | 1.5h | forest | 落叶 / 萤光 `leaf` |
| `xianxia-plains` | 平原 | 炼气前期（stage 1） | 211 | 2,127 | 4.0h | plains | 落叶 `leaf` |
| `xianxia-lake` | 湖泊 | 炼气中期（stage 4） | 241 | 2,547 | 1.2h | lake | 水泡 `bubble` |
| `xianxia-canyon` | 峡谷 | 筑基前期（stage 3） | 411 | 5,202 | 7.4h | canyon | 沙尘 `sand` |
| `xianxia-desert` | 沙漠 | 筑基后期（stage 7） | 481 | 6,420 | 3.4h | desert | 沙尘 `sand` |
| `xianxia-cave` | 洞穴 | 金丹前期（stage 2） | 661 | 9,827 | 9.5h | cave | 闪烁 `spark` |
| `xianxia-heaven` | 仙境 | 金丹后期（stage 7） | 826 | 13,233 | 9.5h | heaven | 晶尘 `spark` |
| `xianxia-volcano` | 火山 | 元婴中期（stage 4） | 1,111 | 19,705 | 18h | volcano | 火星 `ember` |

#### 新世界 27 图（第四批，2026-12-27 接入：东海 6 + 九幽 6 + 星穹 3 + 大罗玉京预留）

> 设计全文（世界结构 / 每图章节表 / 新怪清单 / 剧情线 / 提示词 / 后续境界路线图）见 [world-expansion-design.md](./world-expansion-design.md)（已定稿）。本节只记运行时事实。

**四世界布局**：主岛（九州，10 图）+ 东海烟波（6）+ 九幽冥泽（6）+ 星穹天域（3，大罗玉京预留第 4 节点）。跨世界入口：主岛海滩码头 → 东海海雾列岛（炼气 2 阶）、主岛洞穴深处裂隙 → 九幽忘川源（元婴 3 阶）、九幽之底 → 星穹黄泉古道（化神 4 阶）。`mapConnections` 已配反向边。

**世界图页签**（`game.js::showMapSelectionPanel`）：面板按 `worldMapPages`（4 页）渲染，每页自己的底图（`page.bg` → `Images/qstyle/world-map-{key}.webp`）+ 独立 SVG 迷雾（mask/filter id 带页后缀防串扰）+ 页内 pin；页解锁 = `alwaysUnlocked`（主岛）或页内任一图已发现（`discoveredMaps`+`waypoints`）；锁定页签灰显带引导「找到「入口图名」解锁」、锁定页 = 底图压暗剪影不露节点；宗门 pin 只在主岛页；`_wmSwitchTab` 纯 CSS 类切换。

**门槛与新怪**：15 张新图全部进 `mapRealmRequirements`（带 stage）/ `mapEnemyMapping` / `mapEnemyZones` / `mapChapters`（45 章）/ `mapBackgrounds`；新怪 47 只进 `enemyTypes`（跨图共享怪显式 `tier` 防「同怪不同池分位漂移」，`EnemyScaling.raceTier` 优先读字段）。波 6 四图（酆都/黄泉/天枢/银河）怪池零复用；东海/九幽世界内共享主岛怪 = 设计契约。

**剧情线**（`story-data.js::sideStories` + `mainQuest.js` 幕制外传）：东海「龙宫遗诏」三幕（炼气 2 阶起）+ 幽冥「幽冥灯影」两幕（元婴 6 阶起）——幕任务链走主线同款 objective（`visit_map` / `kill` species / `kill_boss` / `dungeon`），进度存 `persistentState.mainStory.sideActs`，挂在 `trackMainQuestProgress` 同一事件流；链环全满 → 幕完成自动发突破石/灵石 + 解锁下一幕。场景 `side_donghai_1..3` / `side_jiuyou_1..2`。

**测试**：`tests/map/worldExpansion.test.js`（门槛单调/章池全图可达/零复用/跨世界连接/页签/ENEMY_ART）+ `tests/story/worldExpansionStory.test.js`（契约镜像/幕制行为全链路）；老测试口径 scope 主岛 `xianxia-*`（新世界 = 平行支线带）。

击杀按「同等级普通怪 = 总等级 × 20 经验」算（精英 1.5× / BOSS 2× 会再快些），自动战斗 10 秒/只。门槛表 `game.test.js` 锁：10 张全带 `stage`、严格递增、海滩 ≤ 200 杀 / 森林 ≤ 800 / 平原 ≤ 2,200 / 最后一张 ≤ 满级 60%。**比较规则**：realm 高 → 开；同 realm → `currentStage ≥ stage`；`stage` 缺省（老配置形状 `{ realm }`）= 1。

**怪物配比跟 realm 走**（`map.js::createEnemyDistribution` / `mapChapter.js::createChapterDistribution`：BOSS 8%+2%/境、精英 25%+5%/境）——门槛前移的图配比也随之下降，和玩家进度匹配；`collectionSystem` 图鉴分类的 `realm / realmName` 同理。`name` 字段仍是境界名，阶段名从 `realmConfig[realm].stages[stage-1].name` 取（不在门槛表重复写）。

路线（`mapConnections`，网状不是线性）：山峰 ↔ 海滩 ↔ 森林 ↔ 平原 ↔ 峡谷 / 湖泊 ↔ 沙漠 / 洞穴 ↔ 仙境 / 火山；从宗门出发不限相邻、0 灵力。

资源表在 `qart.js::MAP_ART`（`window.QArt`，按 `mapBackgrounds[i].type` 索引，11 条全部登记（10 野外 + 宗门）；`MAP_ART_FALLBACK` 指向雪景，仅供将来新增地图未配资源时兜底 + `console.warn`）。每张野外地图还登记 `walk`（可行走带）、`heroH`（远/近立绘高度）、`minimap`（三段主题色）、`fx`（BOSS 粒子）；宗门条目没有 `fx`（无 BOSS）。接缝**不再有运行时配置**（v2.37 删 `seam` 雾色 / 雾量：交叉淡化做进了 WebP 的 alpha，见 §拼接）。

**门槛文案单一真相源**：`game.getMapUnlockHint(mapType)` → `{ ok, text, realmRequired, stageRequired, realmName, stageName }`，锁定时 `text` =「需武者中期」（境界名 + 门槛阶段的名称，如「中期」「大圆满」），已解锁 / 宗门 / 无配置为 `''`。三个出口都从这里取，不各拼各的：

| 出口 | 用法 |
|------|------|
| 世界地图节点（`showMapSelectionPanel`） | `getAvailableMaps()[].unlockText` → 锁定节点圆下方挂金色小字 `.req`「需武者中期」；2026-12-19 前只有「🔒名字」不写条件（玩家 report「不知道第二张图怎么解锁」） |
| `travelToMap` 拒绝提示 | 「境界不足！仙侠海滩 需武者中期（当前 武者初期）才能进入。」（需要什么 + 当前是什么） |
| 以后传送点列表 / 任务目标 | 直接读 `unlockText` |

---

## 🚶 地图移动

### 相邻限制

- `getConnections()`：线性连接（见上图）；**宗门不在链上**——它和任何野外图都不相邻，进出都绕过相邻检查
- `buildAdjacencyMap()` → `isAdjacentMap(current, target)`
- `travelToMap(target, { bypassAdjacentCheck(兼容保留，已无相邻检查), teleportType, fromSect, entry })`：2026-12-23 起**不限相邻**——任意已解锁野外地图直达；传送收费见下表；境界门槛照旧

### 移动成本（2026-12-23 灵力 → 灵石按距离计价）

价格 = `game.getTeleportCost(target, { free, fromSect })`：`mapConnections` 邻接表 BFS 最短站数 × 10 + 10（宗门出发减半向上取整；邻接表找不到路径兜底 60）。世界地图面板每个已解锁 pin 实时标价（金色「N 灵石」/ 免费）。

| 方式 | 灵石 | 说明 |
|------|------|------|
| 正常传送 | 10 + 10×站数 | 相邻 20、跨 1 图 30……最远 6 站 70；**灵力完全不再用于传送**（留给战斗技能 / 逃跑） |
| 回宗门 `travelToMap('sect')` | 0 | 永远可进（不看境界）；宗门是家 |
| 从宗门出发 `{ fromSect: true }` | 0 | 宗门出发全免费；**境界门槛照旧**（世界地图上锁住的节点照旧点不了）。宗门里打开世界地图时节点的 onclick 自动带这个参数 |
| 传送点 `teleportType: 'waypoint'` | 0 | 需已解锁；花功夫解锁的永久设施，传送性价比最高的方式 |
| 道具 `teleportType: 'item'` | 0 | 传送符（**未实现**，入口预留） |
| 管理员 `teleportType: 'admin'` | 0 | 测试用 |

传送成功后 `#temp-map-modal`（世界地图面板）自动关闭；失败时留着让玩家换目标。

### 传送点与首访奖励

- 首次进入**野外**地图：`onMapVisit(mapType)` → 解锁 `player.inventory.waypoints`，奖励 **100 经验 + 50 灵石**；宗门不走这里（它是出生地）
- `teleportToWaypoint(mapType)`：目标在 `waypoints` 里才能传送（宗门永远在）
- 同时调用 `mainQuestSystem.trackMainQuestProgress('map_visited', …)` 和 `dailyQuestSystem.trackDailyQuestProgress('map_visited', …)`（直接调用，不走事件；见 [事件系统](../guides/event-system.md)）

---

## 🗺️ 2D 卷轴呈现层（`qmap.js`）

### 分层

```
map.js（逻辑层，不含 PIXI）                 qmap.js（渲染层，IIFE，覆盖 map.js 的呈现方法）
├─ createEnemyDistribution  按境界/地图生成分布   ├─ initMapScene     建 Pixi 容器、铺 3 段背景、小地图
├─ createEnemy              属性 / 位置 / 段      ├─ createPreGeneratedEnemies  为 sceneMonsters 建立绘 + 血条
├─ getZoneBounds / zoneOfX / _mapBoundary  三段边界  ├─ animateMapScene       帧循环：立绘动画 / 调 onPlayerZoneChanged(p.x) / 摄像机 / 小地图
├─ refreshZoneIfEmpty       某段打空后重刷       ├─ handleKeyPress / handleMouseClick / toggleFlight
├─ 寻路 / 碰撞 / 飞行                             ├─ animateMapScene       帧循环：立绘动画 / 调 onPlayerZoneChanged(p.x) / 敌人血条 / 摄像机 / 小地图
└─ 场景生命周期（init / dispose：_disposeSceneShells）└─ 方法名是 3D 时代遗留，内容全是 PixiJS

表现层共享（地图和战斗都从这里取，加载顺序在 map.js / battle2d.js 之前）：
  qart.js     MAP_ART / ENEMY_ART / HERO_ART / HERO_TIERS + heroUrl / enemyUrl / petUrl / stageOf   → window.QArt
  qfacing.js  ART_FACING（114 张立绘朝向）+ artScaleX + loadTex（单一纹理缓存）+ Vec3             → window.QFacing
  qbar.js     血条壳 makeShell(color, width, { ghost, frame })：战斗条带残影，地图条 ghost:false      → window.QBar
```

逻辑层**只**通过 `this.mapScene` 壳（qmap 建的地图壳：`player.position.{x,y,z}`、`PLAYER_BOUNDARY`、`minimapCamera`、`isSceneReady`）访问场景，不引用 `PIXI`。

### 场景壳生命周期（2026-12 拆分 `battle3D` 之后）

| 属性 | 谁建 | 谁读 | 内容 |
|------|------|------|------|
| `this.mapScene` | `qmap.js::initMapScene` | `map.js`（全部地图逻辑）、`qmap.js` | `PLAYER_BOUNDARY`、`minimapCamera`、`enemies`、`obstacles`、`player`（地图坐标） |
| `this.battleScene` | `battle2d.js::createBattleScene` | `combatlogic.js` / `game.js` / `petSystem.js` / `battle2d*.js` / `dungeon.js` | `battleEnemies`、`pet`、`_b2dState`、`player` / `enemy`（画布局部像素） |

- **两者互斥**：任一时刻最多一个非 null。进战斗时 `createBattleScene` 先销毁地图壳；战后 `closeBattleModal` → `_disposeSceneShells()` 销毁战斗壳 → `restoreMapScene()` 重建地图壳
- 地图状态跨战斗靠 `this.mapState`（`playerPosition` + `sceneMonsters`），不靠壳本身。**存它的有两个入口**：野外遇怪 `encounterEnemy`、进副本 `dungeon.enterDungeon` / `enterWaveDungeon`（2026-12-19 加——以前副本不存，退出时恢复的是上次野外遇怪的旧状态：山峰的怪刷进宗门、人站错地方）
- 销毁的唯一入口是 `map.js::_disposeSceneShells()`（粒子 + `engine.dispose()` + 置 null），`closeBattleModal` / `restoreMapScene` 共用
- `dungeon.js` 判断「战斗场景可复用」= `this.game.battleScene?.isSceneReady`，不再需要标志
- 源码契约由 `tests/regression/sceneShellSplit.test.js` 锁定

### 坐标与分段

- 唯一基准 `SIZES.MAP_HALF_WIDTH = 117`（可行走半宽）；`GROUND_Y = −25`、`PLAYER_HEIGHT = 2`。`PLAYER_BOUNDARY` 是同值别名（3D 时代的名字，`map.js` / `qmap.js` / `dungeon.js` 仍在读）
- 逻辑坐标：`x ∈ [−117, 117]` 横向、`z` 纵深（可行走带）、`y` 高度（飞行）。渲染层把 `(x, z)` 映射到卷轴像素
- **三等分段**：左 `[−B, −B/3)`、中 `[−B/3, B/3)`、右 `[B/3, B]`。`map.js::getZoneBounds`、`map.js` 的玩家段判定、`qmap.js` 的跨段检测三处必须用同一套边界（注释已互相锁定）；`battle2d.js::_b2dLoadBg` 选战斗底图时优先读怪物对象的 `zone` 字段，没有时按同一分界三分
- 每张地图 3 张 2048×1152 的段图拼接，相邻段重叠 `SEAM_OVERLAP = 240px`（`qmap.js` 顶层常量；`tests/map/qmap.test.js` 锁拼接坐标）。**交叉淡化在资产侧做进 WebP 的 alpha**（`scripts/art/seam_fix.py`，v2.37）：接缝侧边缘 240px 内 alpha 线性渐变（seg1 右 1→0、seg2 左 0→1 右 1→0、seg3 左 0→1），同一步还去边缘暗角（AI 出图 vignette，火山边缘只有中间 39% 亮度）+ 段间亮度对齐（每段整张对到第 1 段中间亮度）。运行时直接叠三段，重叠区 α = (1−t) + t = 1，无黑缝。**不能用 `sprite.mask`**：PixiJS 8 的 mask 走 stencil（只看 alpha>0），v7「Sprite 当 mask 有软边」在 v8 不成立——实测 mask 纹理 alpha 0→255 正确、渲染仍是硬切，所以原来的交叉淡化从未生效，才靠 3 层程序雾带盖接缝（雾柱比暗带更扎眼，玩家：「拼接地图的迷雾很奇怪」）。雾层 / `getFadeMaskTexture` / `MAP_ART.seam` 全部删除。`scripts/art/seam_probe.py` 量段图边缘列亮度（诊断用）。**重出段图后必须重跑 `seam_fix.py`**（从原始 webp 读，已处理过的不能叠乘）
- 出生点 `SPAWN_X = −108`（左段村口，离左边界 9 单位），出生点右侧 `SPAWN_CLEAR_X = 12` 内不放怪；中/右段入口带 `ZONE_ENTRY_CLEAR_X = 17`。**宗门例外**：`getSpawnX()` 返回 −4（掌门 x = 0 前），所有「回到出生点」的地方（`initMapScene` / `onMapChanged`）都经它，不用在别处硬编码

### 怪物分布

- 每段 `ZONE_ENEMY_COUNT = [8, 8, 8]`，按境界从 `mapEnemyZones` 取池；精英 / BOSS 在右段。**宗门 0 只**：`createEnemyDistribution` 对 `isSectMap()` 短路返回全空分布
- 立绘：资源表在 `qart.js`（与战斗场景共用）——`ENEMY_ART`（`Images/qstyle/enemy-*.webp`，89 种，由 `scripts/art/gen_enemy_art.py` 生成）、`HERO_TIERS = [2, 4, 6, 8]` 按境界选玩家立绘档、`heroUrl` / `enemyUrl` / `petUrl`；朝向表 `ART_FACING` 和镜像计算 `artScaleX` 在 `qfacing.js`，决定是否镜像
- 立绘按 `z` 做 zIndex 排序（近大远小），脚底三层椭圆软阴影，BOSS 双环法阵 + 主题粒子

### 章节（2026-12-19，`mapChapter.js`）

玩家反馈「一个地图一下就走完了」——卷轴只有 2.77 屏，走到右边界就没了，且怪等级永远 = 玩家 ±1，走完一遍什么都没变。章节化后**一张野外图 = N 章**（目前 10 张图各 3 章），每章有自己的一套三段种族池，**每章都有普通 / 精英 / BOSS**；走到右边界不是「图走完了」而是「进入下一章」。

- **配置** `metadata.mapChapters[mapType] = [{ name, zones: [[左],[中],[右]], level: [lo, hi], landmarks: [{ x, name, icon, desc }], tint?, tintAlpha? }]`。**第 1 章永远 = `mapEnemyZones` 原样**（`ConfigValidator` 锁定）——老玩家进图无感；未配 `mapChapters` 的图退化为单章
- **池**：`getChapterZonePool(zone)` 优先当前章配置（按 `enemyTypes` 过滤），退化到 `getEnemyZonePool`。普通 = 三段池并集；精英 = 左 + 中段；BOSS = 右段。后续章**重新分组**（例：山峰第 2 章右段 = 冰霜巨人 / 神雕，第 3 章 = 冰霜巨人 / 麒麟），每种怪都能在某一章当 BOSS / 精英 → 图鉴对应格可达（洞穴 / 仙境原来右段只 1 种怪，BOSS 格只有 1 个）
- **分布** `createChapterDistribution()`：配比沿用 `createEnemyDistribution` 的境界公式（`bossRatio = 0.08 + 境界 × 0.02`、`eliteRatio = 0.25 + 境界 × 0.05`），但**保底每章 ≥ 1 普通 / 精英 / BOSS**（`Math.max(1, …)`；上限 BOSS ≤ 右段 − 2、精英 ≤ 左中段 − 2）。宗门全空
- **等级（2026-12-20 固定区间）**：每章配 `level: [lo, hi]`，怪等级 = 区间内随机整数，再过**软上限「玩家总等级 + 5」**（误入高图的低级玩家不被秒），但**不低于区间下限**（高图怪不能比低图还弱）。`mapChapter.js::getEnemyLevelRange()` → `{ lo, hi, fixed }`，`rollEnemyLevel()` 掷点；`createEnemy` 只调它。没配 `level` 的章退化为旧行为（玩家总等级 ± 1，先封顶 +3，再 + `levelOffset`）。区间按门槛表推导（`mapChapter.test.js` 锁：每图第 1 章下限 = 该图门槛的总等级，上一张图第 3 章上限 + 1；最后一章封顶 2009）：

  | 地图 | 第 1 章 | 第 2 章 | 第 3 章 |
  |------|------|------|------|
  | 山峰 | 1–10 | 11–20 | 21–30 |
  | 海滩 | 31–50 | 51–70 | 71–90 |
  | 森林 | 91–130 | 131–170 | 171–210 |
  | 平原 | 211–220 | 221–230 | 231–240 |
  | 湖泊 | 241–296 | 297–353 | 354–410 |
  | 峡谷 | 411–433 | 434–456 | 457–480 |
  | 沙漠 | 481–540 | 541–600 | 601–660 |
  | 洞穴 | 661–715 | 716–770 | 771–825 |
  | 仙境 | 826–920 | 921–1015 | 1016–1110 |
  | 火山 | 1111–1409 | 1410–1709 | 1710–2009 |

  **为什么**：改前怪等级永远 = 玩家 ±1，玩家变强怪跟着变强，「回旧图碾压」不成立、门槛前移后「换图只换皮不换难度」。固定后：怪属性 / 经验（`怪等级 × 20`）/ 掉落都按区间算 → 回旧图怪弱经验少，**深入**（第 3 章 ≈ 下一张图门槛 − 1）怪强经验多。刚解锁时第 1 章怪 = 玩家同级（和改前完全一样），第 3 章在玩家练上去之前被软上限压到「玩家 + 5」。经验 / 掉落公式不动。
- **布点** `generateChapterMonsters()`：复用 `_placeZoneMonsters`（种子固定，布局稳定），种族池经可选参数 `poolOf(zone)` 透传到 `createEnemy`——**不**运行时改写 `getEnemyZonePool`。`generateMiniMap` 挂了 `mapChapter.js` 就委托给它；`refreshZoneIfEmpty` 同样走章节分布 + 章节池。怪对象带 `chapter` 字段
- **切章** `switchChapter(dir)`：写 `persistentState.mapChapter[mapType]`，`refreshSceneEnemies()` 重摆怪 + 重建场景，玩家落到新章村口（`SPAWN_X`，`mapZone = 0`），`mapScene.chapterFx = { index, name, dir }` 交给表现层。到头 / 宗门 / 战斗中 → false
- **边界触发** `checkChapterEdge(playerX)`（qmap 帧循环每帧调）：`|x| ≥ B − 4` 算走到头；右边界 → `onChapterExitReached()`（首通）+ `switchChapter(+1)`；左边界（第 1 章的村口不算）→ `switchChapter(−1)`。冷却 2.5s 防刷屏
- **首通** `clearedChapters[mapType]: number[]`：每图每章一次，经验 300 / 灵石 60 × `(1 + 章 × 0.5)` × `(1 + 境界)`，直接写 `player.exp` / `resources.spiritStones` + `checkLevelUp()`（项目惯例，没有 `addExp` 封装）
- **存档** `SaveMigration.ensureMapState`：`mapChapter`（`{ [mapType]: 章 }`）/ `clearedChapters`（`{ [mapType]: [] }`）缺 / 非法 → `{}`；幂等。章数上界不校验（`getCurrentChapterIndex` 自己钳位，地图改章数后老存档不崩）
- **存档 · 地图下标 v2**（2026-12-19 宗门上线）：宗门插到 `mapBackgrounds[0]`，旧档 `0 = 山峰` 整体 +1。靠 `persistentState.mapIndexVersion = 2` 保证只做一次：没有标记 = 旧方案 → **合法**下标 +1（+1 后越界钳到最后一张；+1 前就越界的不动，下面照旧回退 0 = 宗门）→ 打标记。`initializeNewPlayer` 直接带标记；缺 `SaveMigration` 的两个 `else` 兜底分支也要打（`game.js` 两处），否则下次登录会被当老档。**代价**：宗门上线当天、迁移代码上线前建的测试号没有标记，会被多 +1 落到下一张图（已和用户确认按标准做法，不特判）
- **表现** `qchapter.js`：章节色调叠层（`PIXI.Graphics` multiply，`tint` / `tintAlpha`，盖满卷轴）、标题卡「第 N 章 · 名」（切章 / 进图亮 2.2s）、边界出口标（右「深入 →」/ 最后一章「尽头」、非第 1 章左「← 返回」，随摄像机滚动）、左上角地图名旁「· 第 N 章 名」、小地图弹窗顶部章节点条 ①②③（当前高亮 / 已通打勾）、**边界光带**（`_qchapterEdgeGlow`，2026-12-23：中段章节左右边界纵向光带 + 上升光点，**贴死卷轴端点** 2026-12-24，BOSS 未除右带压灰、首章左 / 末章右传送门处不建）、**地标木牌**（见下）。宗门 / 单章图全部不画

> 配比 / 池 / 等级 / 首通数值集中在 `mapChapter.js` 顶部常量 + `game-metadata.js::mapChapters`，调平衡不用碰逻辑。

### 地标 / 迷雾（2026-12-20，`mapChapter.js`）

`建议.md` §5 的另一半：章节化后每章仍是「走到右边界就切」，中间没有目标。**地标**给「走过去」一个理由，**迷雾**让小地图右侧先藏着。

- **地标配置** `mapChapters[].landmarks: [{ x: 0~1 相对位置, name, icon: "fa-*", desc }]`，30 章每章 2 个（山峰 猎户木屋 / 结冰溪流 … 火山 魔像残躯 / 熔殿大门）。`x` 严格递增、都在 (0, 1)、第 1 章第一个离出生点 > 10%（`mapChapter.test.js` 真实 metadata 契约）；`icon` 必须是 FA6 free solid（`ConfigValidator` + `fontAwesomeIcons.test.js` 双重校验，Pro 名会静默空白）
- **解析** `getChapterLandmarks()` → `[{ index, rx, wx, name, icon, desc, visited }]`：`rx` 相对位置（非法钳 0~1、非数取 0.5）、`wx = −B + rx × 2B` 绝对世界 x、`visited` 查存档。`name` 缺的项不收；宗门 / 没配 → `[]`
- **到访** `checkLandmarkProximity(playerX)`（qmap 帧循环每帧调，`LANDMARK_REACH = 6` ≈ 屏宽 7%）：第一次进半径 → `visitedLandmarks[mapType][章].push(index)` + 日志「名：desc」，返回地标；已到访 / 战斗中 / 非数字 → `null`。**不给奖励**——首通已有经验 / 灵石，地标再发会把「走过去」变成刷奖励
- **探索** `updateExploration(playerX)`（帧循环每帧调）：`explored[mapType][章] = max(旧, (x + B) / 2B)`，下限 `EXPLORED_MIN = 0.03`（出生点不算 0）、**单调递增**（往回走不缩）。`getExploredRatio()` 读当前章；宗门 / 单章 → 1（不遮雾）
- **存档** `visitedLandmarks = { [mapType]: number[][] }`（每章已到访下标，非负整数去重）、`explored = { [mapType]: number[] }`（每章 0~1 比例，越界钳位）。`SaveMigration.ensureMapState` 幂等兜底，缺字段 → `{}`；不改章数上界
- **表现**：`qchapter.js` 每个地标一块 `.q-landmark` 木牌（FA icon + 名字，纸黄小牌、2.4s 浮动），随摄像机滚动；初态按存档（切章 / 重载回来不闪一帧「未到访」），到访后 `.is-visited`（变淡、icon 换 `fa-check`、停止浮动）。`map.js::renderMiniMap`：`explored` 比例右侧盖雾（**雾色 = 第 3 段主题色压暗 55%**（`darkenHex`），雾边 0.62 → 最右 0.86 越深越浓，羽化 = 长条宽 12%；v2.37 改——原来统一暗褐 + 18px 羽化 + 暖光亮线，在雪地 / 海滩这类冷色图上发脏、像「拼接」），**雾里的怪点 / 地标点不画**；地标画小菱形（到访绿 / 未到访金）。雾只在小地图上，主场景不遮——主场景有跨段刷怪，遮了会「看不见怪却被打」
- **减法**（用户定）：不按章重置迷雾（重进图全亮，没有「再探一次」的价值）；地标不发奖励；主场景不遮雾；点小地图雾区允许走过去（这就是探索）

### 帧循环（`animateMapScene`）每帧做什么

1. 玩家移动 / 飞行 / 待机动画，怪物呼吸 + 摇摆
2. **跨段检测**：`zone = p.x < −B/3 ? 0 : p.x < B/3 ? 1 : 2`，变化时调 `refreshZoneIfEmpty(zone)`，打空则只为该段建渲染体并写一条日志
3. **章节边界**：`checkChapterEdge(p.x)`（`mapChapter.js`）——走到本章左 / 右边界就切章；切章会 `refreshSceneEnemies → initMapScene` 重建场景，本帧循环到此 `return`（场景已销毁）。随后 `_qchapterTick()` 同步出口标 / 章节名 / 地标木牌
4. **地标 / 迷雾**：`updateExploration(p.x)` 探索比例只涨不缩；`checkLandmarkProximity(p.x)` 走近地标第一次 → 日志。都在逻辑层，帧循环只喂坐标
5. 摄像机：跟随 `x`，指数平滑（`1 − e^(−6dt)`），钳制在地图总宽内；玩家在屏幕上的水平锚点野外 0.42（前方留多一点看怪）、**宗门 0.5**（建筑左右对称，居中）
6. 小地图每 6 帧刷新一次（弹窗隐藏时跳过；雾 / 地标菱形一起画）
7. `updateHealthBars()`
8. 敌人详情卡跟怪走；**宗门悬浮标跟地图滚动 + 走近高亮**（`_qmapSyncSectLayer`，野外层隐藏时零开销）

> ⚠️ 第 2 步是渲染层直接调用逻辑层方法并写战斗日志——**表现层越界**，应移回 `map.js`（帧循环只发「跨段」信号）。已记入 TODO。

### 已知技术债（3D → 2D 遗留）

| 项 | 现状 | 方向 |
|----|------|------|
| ~~句柄名 `this.battle3D`~~ | **已拆**（2026-12-16）：`this.mapScene`（地图壳）/ `this.battleScene`（战斗壳）两个属性，互斥存在；调用方不再读 `_qmap` / `_b2d` 标志 | `sceneShellSplit.test.js` 锁定 |
| `Vec3`（x/y/z + clone/add/copyFrom） | 2D 里 y 只是高度 | 改为 2D 坐标类型 |
| ~~`initMap3DScene` / `animateMap3D` / `#battle-modal-3d-container`~~ | **已改名**（2026-12-16）：`initMapScene` / `animateMapScene` / `#battle-scene-container` | `sceneShellSplit.test.js` 锁定 |
| ~~`qmap.js` 与 `battle2d.js` 各一份 `Vec3` / `makeBarShell` / `HERO_TIERS` / `texCache`~~ | **已抽**（2026-12-16）：`qart.js`（资源表 + URL 计算）、`qfacing.js`（朝向 / 纹理缓存 / Vec3）、`qbar.js`（血条壳），`window.__qmap*` 全局归零 | `qartQbar.test.js` + `sceneShellSplit.test.js` 锁定 |
| ~~`qmap.js` 加载时捕获 `battle2d` 的血条方法（`BATTLE_IMPL`）~~ | **已删**（2026-12-16）：qmap 不再覆盖 `createHealthBar(s)` / `updateHealthBars`（它们是战斗血条契约），地图敌人血条走 `_qmapUpdateEnemyBars()`；`isQmap` 改名 `hasMapScene`（纯时序守卫） | — |
| ~~`_b2dWrapUseSkill`~~ | **已删**（2026-12-16）：`combatlogic.useSkill` 是薄包装（`_useSkillImpl` + `updateHealthBars()`），渲染层不再碰逻辑层 prototype | `useSkillHealthBarRefresh.test.js` |
| ~~`qmap.js` 帧循环里 `refreshZoneIfEmpty` + `addBattleLog`~~ | **已移回**（2026-12-16）：`map.js::onPlayerZoneChanged(playerX)` 决定刷不刷 + 打日志，帧循环只为返回的怪建立绘 | — |
| 段边界 `-B/3` 多处各写 | `map.js::zoneOfX` 是唯一实现；`getZoneBounds` 返回区间 | — |
| `ART_FACING` 114 条手工维护 | 测试比对磁盘文件数兜底 | 从文件名生成 |

---

## 🎮 UI

- 世界地图面板：显示连接线、可到达地图、门槛、传送点解锁状态；**不含宗门**（宗门有自己的 🏠 入口）；从宗门打开时图例写「传送门出发：全部免费」（野外打开写「传送按距离收费 · 10 灵石 + 10×站数」，2026-12-23 不限相邻 + 灵石计价）。**锁定节点写明条件**：🔒名字 + 圆下方金色小字「需武者中期」（`.map-node-abs.locked .req`，2026-12-19），境界够了小字消失、节点变蓝可点。**已解锁 pin 标价**（2026-12-23）：金色「N 灵石」/ 淡青「免费」。**落点方向**（2026-12-24）：点野外传送门弹的面板，`useMapPortal` 把门方向记进 `transientState.portalEntry`——面板点「门指向的那张图」按门的方向落点（村口门去上一张 = 落那张图尽头「从哪来回哪去」；尽头门去下一张 = 落村口默认），点别的图 = 默认村口；标记在面板生成 HTML 时消费即清。**传送落点总规则**（2026-12-24 用户定稿：「地图传送阵应该出现在出入相接的地方，地图内部只有退出重新登录，或者刷新页面才从上一次所在章节的地方开始」）：传送进图**一律落在出入相接处**——默认 = 第 1 章村口、`entry:'end'` = 最后一章尽头；`travelToMap` 同时**清掉目标图的续玩章节记忆**（`persistentState.mapChapter[type]`，默认落点时 `delete`、entry:'end' 时写最后一章）——它只服务于刷新 / 重登的「续玩」恢复，传送时若复燃会让人出现在图中间（bug：上次玩到海滩第 3 章，山峰→海滩却出现在第 3 章）
- 探索区域：PixiJS 画布 + 底部卷轴长条小地图（三段主题色 + 视野框 + 地标菱形 + 白点玩家 / 红点怪 + **右侧迷雾**：未走过的区域暗褐遮住、雾里怪点不画，走近揭开）；**小地图弹窗顶部章节点条** ①②③ + 章名（当前金底、已通绿字 `.q-chapter-dot`）
- **章节化 HUD**（`qchapter.js`，2026-12-19）：左上角地图名旁「仙侠山峰 · 第 2 章 冰封瀑布」；切章 / 进图时居中标题卡（纸片风，2.2s 淡出）；右边界「深入 →」出口标（最后一章灰字「尽头」）、非第 1 章左边界「← 返回」；后续章整张卷轴乘法色调叠层（`mapChapters[].tint / tintAlpha`）
- **地标木牌**（`qchapter.js`，2026-12-20）：本章每个地标一块 `.q-landmark`（FA icon + 名字，纸黄小牌，站在可行走带中线之上），随摄像机滚动；走近到访后变淡打勾。到访时战斗日志「猎户木屋：屋檐挂着风干的兽肉，主人不知去向。」
- 点击怪 → 头顶敌人详情卡；靠近自动进入战斗（弹窗见 [UI 设计](../ui/design.md)）
- 宗门：`#sect-feature-layer` DOM 悬浮层（9 个 `.q-sect-node` 建筑标 + 顶部说明纸贴），`body.in-sect` 切换 🏠 回宗门 / 刷新敌人 / 召唤 BOSS / 攻击按钮的显隐（见 [UI 设计 · 宗门枢纽](../ui/design.md#宗门枢纽v221mapbackgrounds0type--sect可行走无怪)）

---

## 🧪 测试

- `tests/map/map.test.js`：三段边界 / 出生点 / 入口带 / 玩家边界（`SIZES.GROUND_Y`、`PLAYER_BOUNDARY`）纯函数断言；真实 metadata 遍历含宗门（断言 0 只）
- `tests/regression/sectMap.test.js`：宗门跨文件契约 22 条——metadata 形状 / `travelToMap` 四条路径（进宗门 / 出宗门 / 野外老规则 / 境界门槛）真实方法 / `getAvailableMaps` 过滤 / 世界地图 onclick 带 `fromSect` / `getSpawnX` / `createEnemyDistribution` 短路 / `forceSpawnQuestBoss` / `dailyQuest visit_map` / `MAP_ART.sect` / `index.html` 层 + 按钮 + CSS
- `tests/regression/dungeonQmapScene.test.js`：副本不得复用 `_qmap` 地图壳
- `tests/map/mapChapter.test.js`：章节表读取 / 每章分布 ≥ 1 普通 + 精英 + BOSS（含配比下限 2 / 6 和负境界保底）/ 切章 / 首通（真实字段 `player.exp` / `resources.spiritStones`）/ 边界触发（冷却 / 宗门 / 战斗中 / 最后一章）/ **地标**（解析 → 绝对 x / 容错 / 到访只触发一次 + 日志 / 按图按章隔离 / 战斗守卫）/ **迷雾**（比例单调不缩 / 钳位 / 宗门 = 1）/ 真实 metadata ×10（每章三段非空、第 1 章 = `mapEnemyZones`、真实布点 24 只且 BOSS 在本章右段池、**30 章每章 ≥ 2 地标 x 递增**）
- `tests/regression/collectionKeyReachable.test.js`：图鉴 key 并集所有章节的池（洞穴「BOSS钻地怪」/ 仙境「BOSS天将」现在可达）；总数 235 = 地图 205 + 副本 30
- `tests/core/ConfigValidator.test.js`：`mapChapters` 形状校验（含 `landmarks`：数组 / `x ∈ [0,1]` / `name` `desc` 非空 / `icon` fa- 前缀）+ 真实配置 0 错误
- `tests/core/SaveMigration.test.js`：`mapChapter` / `clearedChapters` / `explored` / `visitedLandmarks` 幂等兜底；**地图下标 v2 迁移**（老档 +1 / 越界钳最后一张 / +1 前越界回 0 / 只做一次 / 已打标记不动）；`tests/game/game.test.js` 锁新号 `initializeNewPlayer` 带标记
- `tests/regression/fontAwesomeIcons.test.js`：扫全部源码里的 `fa-*` 名字（含 metadata 地标 `icon`）对照本地 `all.min.css`——Pro 图标静默空白，这里抓
- 浏览器渲染（PixiJS / 立绘加载 / 摄像机）靠 `npm run test:smoke`；宗门实机流程靠 Playwright 脚本 `sect-check.mjs`（出生 → 悬浮标 → 点右边界光门 → 世界地图 → 山峰 → 回宗门 → 刷新）
- **接缝**：单测只能锁「段 sprite 无 mask / 无雾层」契约——淡化在纹理 alpha 里，单测看不见。实机两招：① 玩家站在接缝处（世界 x = (segW − 120) / pxPerUnit − B）截图；② 把 `bg.children[0].tint = 0x4040ff`、`[1].tint = 0xff4040`——两段之间必须是**渐变**（硬切 = mask 又回来了 / 资产没跑 `seam_fix.py`）。资产侧 `python scripts/art/seam_probe.py <主题>` 看边缘列亮度 / 接缝叠加区 vs 两侧
- 手动：山峰 → 海滩应成功、山峰 → 沙漠应失败；首访新图得 100 exp + 50 灵石；传送到未解锁地图应失败；**野外任意位置点 🏠 应回宗门且灵力不变**

---

## 📚 相关文档

- [CHANGELOG.md](../../CHANGELOG.md) · [balance.md](./balance.md) · [development.md](../guides/development.md) · [ui/design.md](../ui/design.md) · [art.md](../art.md)

## 🔗 相关代码

| 位置 | 内容 |
|------|------|
| `game-metadata.js` → `mapRealmRequirements` / `mapConnections` / `mapEnemyZones` / `mapChapters` / `mapBackgrounds` / `sect` | 配置 |
| `game.js` → `getConnections` / `isAdjacentMap` / `isSectMap` / `travelToMap` / `onMapVisit` / `teleportToWaypoint` / `showMapSelectionPanel` / `_interactSectFeature` / `_syncSectHud` | 地图切换 + 宗门 |
| `map.js` → `createEnemyDistribution` / `createEnemy` / `getZoneBounds` / `getSpawnX` / `refreshZoneIfEmpty` / `encounterEnemy` | 逻辑层 |
| `mapChapter.js` → `getMapChapterCount` / `getChapterConfig` / `getCurrentChapterIndex` / `getChapterZonePool` / `createChapterDistribution` / `generateChapterMonsters` / `switchChapter` / `checkChapterEdge` / `onChapterExitReached` / `getChapterLandmarks` / `checkLandmarkProximity` / `getExploredRatio` / `updateExploration` | 章节逻辑层（切章 / 首通 / 分布 / 地标 / 迷雾） |
| `qmap.js` → `MAP_ART` / `ENEMY_ART` / `ART_FACING` / `initMapScene` / `animateMapScene` / `_qmapBuildSectLayer` / `_qmapSyncSectLayer` / `_qmapWorldToLayer` | 渲染层 |
| `qchapter.js` → `_qchapterBuild` / `_qchapterSync` / `_qchapterTick` / `_qchapterShowTitle` | 章节表现层（色调 / 标题卡 / 出口标 / 章节点 / 地标木牌） |
| `map.js` → `renderMiniMap` / `darkenHex` | 小地图（视野框 / 怪点 / 地标菱形 / 迷雾 / 玩家点） |
| `sizes.js` → `MAP_HALF_WIDTH` / `GROUND_Y` / `PLAYER_BOUNDARY`（别名） | 坐标基准 |
| `scripts/art/process_maps.py` → 缩放 + 修水印 → WebP；`scripts/art/seam_fix.py` → 去暗角 + 段间对齐 + alpha 交叉淡化（**缩放后、上线前必跑**）；`seam_probe.py` → 量边缘亮度（诊断） | 资产预处理 |

---

## 变更历史

| 日期 | 内容 |
|------|------|
| 2026-12-26 | **主岛扩章 49 章 + reqStage 数值铺设（§6 表，零美术）**：10 图 3 章 → 49 章（山峰 6 / 海滩 5 / 平原 6 / 峡谷 5 / 沙漠 5 / 湖泊 4 / 森林 4 / 洞穴 4 / 火山 4 / 仙境 6），老怪池轮换重切等级带（全带连续无缺口、并集=mapping）；49 章全配 `reqStage` 阶段闸（首章不配沿用 Boss 闸；章下限 T 反查 realmConfig 阶段 + 同图严格递增）——平原深入风语原需炼气 10 阶、仙境终章需化神 9 阶。每境界通图内容 ≈20~30 分钟。「风魔洞窟」章 Boss 暂老怪轮换（风魔立绘未到货，artSlots 门拦收编）。`chapterExpansion.test.js` 新 6 / `mapChapter.test.js` 形状不变式泛化（3 章→≥3 章 49 章终局） |
| 2026-12-26 | **章节阶段闸（reqStage）+ 宗门建筑感叹号**（世界扩容设计稿第二批；背景：玩家炼气 10 分钟通平原后被筑基闸挡住，真空期缺可见进度）：① `mapChapters` 每章可配 `reqStage: { realm, stage }`——下一章不满足境界/阶段时即使打了本章 BOSS 也深入不了（`getChapterGate` 新增 `needStage / stageHint / stageReq`，`switchChapter` 拒绝并提示「前路被境界屏障封锁——还需 炼气2阶（当前 炼气1阶）」；Boss 闸与阶段闸分开发提示）；回退（−1）永不拦，老数据没配 reqStage → 行为与从前一致（零迁移）；境界名读 `mapRealmRequirements[].name`。② 野外出口标文案优先级「境界屏障 > 需先击败 BOSS > 深入」（`qchapter.js`）。③ 宗门建筑感叹号：`_qmapSyncSectLayer` 给任务建筑挂 `.q-sect-node-alert`（金色「!」浮动角标）——主线有未完成任务 → 任务榜亮、每日做完可领 → 日常建筑亮、做完/领完灭（与回宗门按钮红点同源判定）。`mapChapter.test.js` +3 / `sectGate.test.js` +2 / `game.test.js` +1。~~待办：reqStage 数值由第三批扩章表填~~（本批已铺满 49 章） |
| 2026-12-26 | **「南下侦查」试点任务线**：炼气 2 阶第 1 级（r1_s2_l1）插入 3 张连锁主线卡（草原狼×10 → 野牛精×8 → 精英×5，全平原怪池）——真空期里给玩家一条看得见的任务线；机制新增 kill objective `species` 怪种匹配（名字 includes，与 kill_boss 同语义）+ 进度文本带怪名。复用现有主线面板/事件/推进，零 UI 改动；外传卷（东海线）泛化时把 `selectQuestTemplates` 特判改数据驱动表。`tests/quest/mainQuest.test.js` 新 5 |
| 2026-12-25 | **退出秘境回宗门 TypeError 崩溃**（玩家 report，当日两次同栈报错：`_qmapSectGateSync` 读 null）：`sectGateFx` 是模块级变量、宗门光门物件挂在 `mapLayer` 里——重建场景（退出战斗 `restoreMapScene → initMapScene`）时旧 `mapLayer.destroy` 连门一起销毁，但引用没清 → 每帧 sync 拿陈旧引用对已销毁 sprite 设 `texture` / `scale.set` → 真机 PIXI TypeError，ticker 每帧崩、画面卡死。L733 注释写着「场景销毁时置 null」但**从未接线**。修：`clearSectGateFx()` 接到两处销毁点（引擎壳 `dispose` / `buildScene` 重建层时）+ sync 开头陈旧引用守卫（门不在当前 layer → 清掉重建，防外部 destroy 漏网）。野外门（`qchapter.js`）同款问题当年就修过（`_qchapterBuild` 开头 `portalFx = null`），宗门门漏了——直到黑屏修复让场景总能重建出来才暴露。`qmap.test.js` +1（重建场景 → 下一帧幂等重建新门） |
| 2026-12-25 | **退出副本后宗门背景变黑**（玩家 report「有时变黑看不到」）：`#map-canvas` 是全局单例画布，PIXI Application 默认每帧渲染，进副本时地图层被销毁 → 画布只剩底色 `#0b1a14`（黑）；退出副本 `restoreMapScene → initMapScene` 预加载背景段图，旧逻辑**任一段加载失败 → `console.error` + return**——`buildScene` 不执行、`isSceneReady` 恒 false，黑屏；且 `qfacing.loadTex` 把失败结果**永久缓存**（`catch(() => null)` 存进 `texCache`）→ 一次偶发失败（弱网 / 404）后**每次进图都黑**。修三层兜底：① 失败段用已到的段顶替（不 return，照常 `buildScene`）；② `loadTex` 失败不再永久缓存（下次重试，网络恢复自愈）；③ 全部段失败 → `Texture.EMPTY` 纯色底占位（可玩 > 好看）。附带加固：`ensurePixi` 失败不再缓存 rejected promise、`initMapScene` 的 `Promise.all` 补 catch（不再 unhandled rejection）。`qmap.test.js` +3 |
| 2026-12-20 | **接缝修复——删雾带 / 修交叉淡化 / 小地图雾**（玩家：「拼接地图的迷雾很奇怪」）：根因两条——① AI 出图 vignette（火山边缘亮度只有中间 39%）+ 段间色差，两段暗边叠成暗带；② **PixiJS 8 的 `sprite.mask` 走 stencil 不做 alpha 渐变**，原「Sprite 当 mask 交叉淡化」从未生效（实测 mask alpha 0→255 正确、渲染硬切），所以才有 3 层雾带盖接缝。修法：`scripts/art/seam_fix.py` 资产侧「去暗角 + 段间亮度对齐 + 接缝侧 alpha 渐变」33 张 webp 全部重生成（RGBA，体积持平）；`qmap.js` 删雾层 / `getFadeMaskTexture` / mask，直接叠；`qart.js` 删 `seam` 配置。小地图雾改主题色暗版 + 12% 羽化 + 无亮线。`map.test.js` +1（雾色 / 羽化 / 无亮线），`qmap.test.js` 改「无 mask / 无雾层」契约；反向验证 3 处；实机 11 张图接缝各截 1 张 + tint 实验（蓝→红渐变确认）|
| 2026-12-20 | **地标 / 迷雾**（`建议.md` §5 的另一半）：每章 2 个地标 `mapChapters[].landmarks: [{ x, name, icon, desc }]`（30 章 60 个，主题化：山峰 猎户木屋 / 寒极山门 … 火山 魔像残躯 / 熔殿大门）；`mapChapter.js::getChapterLandmarks / checkLandmarkProximity`（走近 ±6 第一次 → `visitedLandmarks[图][章]` + 日志 desc，不给奖励）/ `getExploredRatio / updateExploration`（`explored[图][章]` 最远 x 比例，单调不缩，下限 0.03）。表现 `qchapter.js` 木牌（到访变淡打勾）+ `map.js::renderMiniMap` 右侧雾 + 雾里怪 / 地标不画 + 地标菱形。`SaveMigration` 两字段幂等、`ConfigValidator` 校验 `landmarks` 形状。测试 `mapChapter.test.js` +9 / `SaveMigration.test.js` +2 / `ConfigValidator.test.js` +1；反向验证 4 处；实机 `lm-check.mjs` 10/10 |
| 2026-12-20 | **敌人等级固定区间**（`mapChapters[].level: [lo, hi]` 取代 `levelOffset`）：改前怪等级永远 = 玩家 ±1，玩家变强怪跟着变强。10 张图 30 章按门槛表推导（山峰 1–10/11–20/21–30 … 火山 1111–1409/1410–1709/1710–2009），`mapChapter.js::getEnemyLevelRange / rollEnemyLevel`，软上限「玩家 + 5」防误入高图被秒、不低于下限。经验 / 掉落公式不动（按怪等级算，回旧图自然递减）。`ConfigValidator` 校验 `level` 形状；没配 `level` 的章退化旧行为。测试 `mapChapter.test.js` +4 / `ConfigValidator.test.js` +1；反向验证 3 处；实机 `lv-check.mjs` 9/9 |
| 2026-12-20 | **门槛细化到阶段**（`mapRealmRequirements` 加 `stage`）：经验曲线改总等级后海滩 = 炼气要 2,127 杀 / 5.9h，新号前 6 小时只能待在山峰。10 张图按击杀节奏重排（海滩武者中期 163 杀、森林武者后期、平原炼气前期 … 火山元婴中期 ≈ 54% 进度）；`getMapUnlockHint` 返回 `stageRequired / stageName`，文案「需武者中期」；比较「realm 高 → 开，同 realm 看 stage」。配比 / 图鉴分类跟 realm 走。测试 `game.test.js` describe 重写（+2：配置形状 / 节奏契约）；反向验证 2 处；实机 `gate-check.mjs` 8/8 |
| 2026-12-19 | **老存档地图下标迁移 v2**：宗门插到 `mapBackgrounds[0]` 后旧档 `0 = 山峰` 落地变宗门、其余错一张——`SaveMigration.ensureMapState` 对无 `mapIndexVersion` 标记的存档做一次合法下标 +1（越界钳最后一张），新号 `initializeNewPlayer` 直接带标记 = 2。反向验证 3 处（去 +1 / 去标记 / 去新号标记）全红 |
| 2026-12-19 | **地图章节化**（`mapChapter.js` + `qchapter.js`）：每张野外图 3 章、每章自己的三段种族池（普通 / 精英 / BOSS 齐全）+ `levelOffset` 0/2/4；走到右边界进下一章、左边界退回；每章首通经验 / 灵石；章节色调叠层 + 标题卡 + 出口标 + 小地图章节点。第 1 章 = 原 `mapEnemyZones`，老玩家进图无感；图鉴 BOSS / 精英格按所有章并集（205 地图格，洞穴 / 仙境 BOSS 格 1 → 4~5）。**场景壳契约新增 `mapScene.layer`**（mapLayer 引用，表现层叠层用；逻辑层不读）|
| 2026-12-19 | 锁定节点写明解锁条件：`game.getMapUnlockHint` 单一真相源 → 世界地图节点金色小字「需炼气期」/ `getAvailableMaps().unlockText` / `travelToMap` 拒绝提示「需要什么 + 当前是什么」；门槛数值不动 |
| 2026-12-19 | 宗门枢纽：`mapBackgrounds[0]` 改为无怪可行走的宗门「青云宗」，新号出生在掌门前；进出 0 灵力不限相邻不看境界；不进世界地图 / 每日任务 / 首访奖励；DOM 悬浮标 + 🏠 回宗门 + `body.in-sect` HUD；`waypoints` 永远含 `sect` |
| 2026-12 | 探险地图改为 2D Q 版卷轴（PixiJS），三段式布局 + 出生点 / 入口带 + 卷轴长条小地图；移除 Babylon 3D 地图 |
| 2026-03-22 | v1.17 文档整理 |
| 2026-03-08 | v1.15：境界需求改线性递进；相邻地图限制；传送点 + 首访奖励 |
