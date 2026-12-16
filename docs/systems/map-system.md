# 🗺️ 地图系统设计文档

**最后更新**: 2026-12-16
**版本**: v2.0（2D 卷轴）
**实现文件**: `map.js`（逻辑层：分布 / 寻路 / 碰撞 / 场景生命周期，~1470 行）、`qmap.js`（2D 卷轴渲染层，PixiJS，~1200 行，覆盖 `map.js` 的呈现方法）、`game.js`（地图切换 / 传送 / 首访）、`sizes.js`（坐标基准）
**相关文档**: [副本系统](./dungeon.md) | [平衡性](./balance.md) | [UI 设计](../ui/design.md) | [美术资源](../art.md)

> 本文由 v1.17 精简而来：删除三段「原设计（已废弃）」、不存在的测试脚本、过时行号；新增「2D 卷轴呈现层」。

---

## 🎯 设计目标

1. **线性递进**：玩家按固定路线推进，地图按境界解锁（境界是下限，高境界可回低图刷材料）
2. **相邻限制**：只能走到相邻地图，传送点可绕过
3. **横版卷轴**：每张地图是一条 3 段的横向长卷，出生点在最左（村口），越往右越强，BOSS 在最右段

---

## 🏔️ 地图配置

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

### 地图境界需求与路线（`mapRealmRequirements` / `mapConnections`）

```
仙境 ← 洞穴 ← 火山 ← 森林 ← 湖泊 ← 沙漠 ← 峡谷 ← 平原 ← 海滩 ← 山峰
(化神)  (化神) (元婴) (元婴) (元婴) (金丹) (金丹) (筑基) (炼气) (武者)
```

| 地图 id | 名称 | 境界需求 | Q 版资源（`Images/qstyle/map-*-{1,2,3}.webp`） | 氛围粒子 |
|---------|------|---------|------|------|
| `xianxia-mountain` | 山峰 | 武者 | snow | 雪 `snow` |
| `xianxia-beach` | 海滩 | 炼气 | beach | 水泡 `bubble` |
| `xianxia-plains` | 平原 | 筑基 | plains | 落叶 `leaf` |
| `xianxia-canyon` | 峡谷 | 金丹 | canyon | 沙尘 `sand` |
| `xianxia-desert` | 沙漠 | 金丹 | desert | 沙尘 `sand` |
| `xianxia-lake` | 湖泊 | 元婴 | lake | 水泡 `bubble` |
| `xianxia-forest` | 森林 | 元婴 | forest | 落叶 / 萤光 `leaf` |
| `xianxia-volcano` | 火山 | 元婴 | volcano | 火星 `ember` |
| `xianxia-cave` | 洞穴 | 化神 | cave | 闪烁 `spark` |
| `xianxia-heaven` | 仙境 | 化神 | heaven | 晶尘 `spark` |

金丹 2 张、元婴 3 张，其余各 1 张。资源表在 `qart.js::MAP_ART`（`window.QArt`，按 `mapBackgrounds[i].type` 索引，10 张全部登记；`MAP_ART_FALLBACK` 指向雪景，仅供将来新增地图未配资源时兜底 + `console.warn`）。每张地图还登记 `walk`（可行走带）、`heroH`（远/近立绘高度）、`seam`（接缝雾色）、`minimap`（三段主题色）。

---

## 🚶 地图移动

### 相邻限制

- `getConnections()`：线性连接（见上图）
- `buildAdjacencyMap()` → `isAdjacentMap(current, target)`
- `travelToMap(target, { bypassAdjacentCheck, teleportType })`：不相邻则提示「只能移动到相邻的地图！当前可到达: …」

### 移动成本

| 方式 | 灵力 | 说明 |
|------|------|------|
| 正常移动 | 10 | 受相邻限制 |
| 传送点 `teleportType: 'waypoint'` | 0 | 需已解锁；绕过相邻限制 |
| 道具 `teleportType: 'item'` | 0 | 传送符（**未实现**，入口预留） |
| 管理员 `teleportType: 'admin'` | 0 | 测试用 |

### 传送点与首访奖励

- 首次进入地图：`onMapVisit(mapType)` → 解锁 `player.inventory.waypoints`，奖励 **100 经验 + 50 灵石**
- `teleportToWaypoint(mapType)`：目标在 `waypoints` 里才能传送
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
- 地图状态跨战斗靠 `this.mapState`（`playerPosition` + `sceneMonsters`），不靠壳本身
- 销毁的唯一入口是 `map.js::_disposeSceneShells()`（粒子 + `engine.dispose()` + 置 null），`closeBattleModal` / `restoreMapScene` 共用
- `dungeon.js` 判断「战斗场景可复用」= `this.game.battleScene?.isSceneReady`，不再需要标志
- 源码契约由 `tests/regression/sceneShellSplit.test.js` 锁定

### 坐标与分段

- 唯一基准 `SIZES.MAP_HALF_WIDTH = 117`（可行走半宽）；`GROUND_Y = −25`、`PLAYER_HEIGHT = 2`。`PLAYER_BOUNDARY` 是同值别名（3D 时代的名字，`map.js` / `qmap.js` / `dungeon.js` 仍在读）
- 逻辑坐标：`x ∈ [−117, 117]` 横向、`z` 纵深（可行走带）、`y` 高度（飞行）。渲染层把 `(x, z)` 映射到卷轴像素
- **三等分段**：左 `[−B, −B/3)`、中 `[−B/3, B/3)`、右 `[B/3, B]`。`map.js::getZoneBounds`、`map.js` 的玩家段判定、`qmap.js` 的跨段检测三处必须用同一套边界（注释已互相锁定）；`battle2d.js::_b2dLoadBg` 选战斗底图时优先读怪物对象的 `zone` 字段，没有时按同一分界三分
- 每张地图 3 张 2048×1152 的段图拼接，相邻段重叠 `SEAM_OVERLAP = 240px`（`qmap.js` 顶层常量，交叉淡化 + 雾带遮盖；`tests/map/qmap.test.js` 锁拼接坐标）
- 出生点 `SPAWN_X = −108`（左段村口，离左边界 9 单位），出生点右侧 `SPAWN_CLEAR_X = 12` 内不放怪；中/右段入口带 `ZONE_ENTRY_CLEAR_X = 17`

### 怪物分布

- 每段 `ZONE_ENEMY_COUNT = [8, 8, 8]`，按境界从 `mapEnemyZones` 取池；精英 / BOSS 在右段
- 立绘：资源表在 `qart.js`（与战斗场景共用）——`ENEMY_ART`（`Images/qstyle/enemy-*.webp`，89 种，由 `scripts/art/gen_enemy_art.py` 生成）、`HERO_TIERS = [2, 4, 6, 8]` 按境界选玩家立绘档、`heroUrl` / `enemyUrl` / `petUrl`；朝向表 `ART_FACING` 和镜像计算 `artScaleX` 在 `qfacing.js`，决定是否镜像
- 立绘按 `z` 做 zIndex 排序（近大远小），脚底三层椭圆软阴影，BOSS 双环法阵 + 主题粒子

### 帧循环（`animateMapScene`）每帧做什么

1. 玩家移动 / 飞行 / 待机动画，怪物呼吸 + 摇摆
2. **跨段检测**：`zone = p.x < −B/3 ? 0 : p.x < B/3 ? 1 : 2`，变化时调 `refreshZoneIfEmpty(zone)`，打空则只为该段建渲染体并写一条日志
3. 摄像机：跟随 `x`，指数平滑（`1 − e^(−6dt)`），钳制在地图总宽内
4. 小地图每 6 帧刷新一次（弹窗隐藏时跳过）
5. `updateHealthBars()`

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

- 世界地图面板：显示连接线、可到达地图、境界需求、传送点解锁状态
- 探索区域：PixiJS 画布 + 底部卷轴长条小地图（三段主题色 + 视野框 + 白点玩家 / 红点怪）
- 点击怪 → 左下角敌人信息面板；靠近自动进入战斗（弹窗见 [UI 设计](../ui/design.md)）

---

## 🧪 测试

- `tests/map/scrollLayout.test.js`：三段边界 / 出生点 / 入口带 / 玩家边界（`SIZES.GROUND_Y`、`PLAYER_BOUNDARY`）纯函数断言
- `tests/regression/dungeonQmapScene.test.js`：副本不得复用 `_qmap` 地图壳
- 浏览器渲染（PixiJS / 立绘加载 / 摄像机）靠 `npm run test:smoke`
- 手动：山峰 → 海滩应成功、山峰 → 沙漠应失败；首访新图得 100 exp + 50 灵石；传送到未解锁地图应失败

---

## 📚 相关文档

- [CHANGELOG.md](../../CHANGELOG.md) · [balance.md](./balance.md) · [development.md](../guides/development.md) · [ui/design.md](../ui/design.md) · [art.md](../art.md)

## 🔗 相关代码

| 位置 | 内容 |
|------|------|
| `game-metadata.js` → `mapRealmRequirements` / `mapConnections` / `mapEnemyZones` / `mapBackgrounds` | 配置 |
| `game.js` → `getConnections` / `isAdjacentMap` / `travelToMap` / `onMapVisit` / `teleportToWaypoint` / `showMapSelectionPanel` | 地图切换 |
| `map.js` → `createEnemyDistribution` / `createEnemy` / `getZoneBounds` / `refreshZoneIfEmpty` / `encounterEnemy` | 逻辑层 |
| `qmap.js` → `MAP_ART` / `ENEMY_ART` / `ART_FACING` / `initMapScene` / `animateMapScene` | 渲染层 |
| `sizes.js` → `MAP_HALF_WIDTH` / `GROUND_Y` / `PLAYER_BOUNDARY`（别名） | 坐标基准 |

---

## 变更历史

| 日期 | 内容 |
|------|------|
| 2026-12 | 探险地图改为 2D Q 版卷轴（PixiJS），三段式布局 + 出生点 / 入口带 + 卷轴长条小地图；移除 Babylon 3D 地图 |
| 2026-03-22 | v1.17 文档整理 |
| 2026-03-08 | v1.15：境界需求改线性递进；相邻地图限制；传送点 + 首访奖励 |
