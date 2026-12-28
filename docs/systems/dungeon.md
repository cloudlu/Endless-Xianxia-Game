# 副本系统设计文档

**最后更新**: 2026-12-19
**实现文件**: `dungeon.js`（DungeonSystem，~1150 行）、配置在 `game-metadata.js` 的 `resourceDungeons`
**相关系统**: [VIP 与充值](./vip-system.md) | [平衡性](./balance.md) | [战斗架构](../guides/combat-architecture.md)

> 本文由原 `dungeon-system.md` / `dungeon-system-v2.md` / `dungeon-difficulty.md` 三份合并（三份内容 90% 重复，且含未落地的设想代码）。

---

## 概述

副本是资源（灵石 / 灵草 / 玄铁）与经验的主要来源之一（另一来源是探险地图击杀掉落）。每个副本 3 个难度，难度决定敌人数量、等级修正与奖励；连续战斗复用同一个 2D 战斗场景，只换敌人。

| 副本 | id | 产出 | 敌人池 | BOSS | 背景音乐 |
|------|----|------|--------|------|----------|
| 灵石矿脉 💎 | `spirit_stone_mine` | 灵石 + 经验 | 矿石怪 / 石巨人 / 矿工幽灵 | 精英石巨人 | `battle-mine`（MapBgm.DUNGEON_BATTLE） |
| 灵草园 🌿 | `herb_garden` | 灵草 + 经验 | 藤蔓怪 / 花仙子 / 树精 | 千年树妖 | `battle-forest`（MapBgm.DUNGEON_BATTLE） |
| 玄铁矿 ⛏️ | `iron_mine` | 玄铁 + 经验 | 铁甲兽 / 矿石魔 / 熔岩怪 | 熔岩巨人 | `battle-lava`（MapBgm.DUNGEON_BATTLE） |
| 悟道秘境 🧠 | `exp_dungeon` | 经验（+ 技能点首通） | 心魔 / 幻影 / 道障 / 迷惘之灵 | 心魔化身 | `battle-mystical`（MapBgm.DUNGEON_BATTLE） |

副本音乐由 `src/audio/MapBgm.js` 接管（2026-12-22；副本曲 = DUNGEON_BATTLE 映射，开战时 `createBattleScene` 接线播放）。旧的 4 首 `dungeon_*.wav` + 生成脚本 `generate-dungeon-music.js` 已于 2026-12-28 删除（MapBgm 永远加载，旧 wav 兜底路径在真实玩家路径上 0%，只会叠音）。

---

## 难度设计

### 难度维度

| 维度 | 简单 `easy` | 普通 `medium` | 困难 `hard` |
|------|------|------|------|
| 敌人数量 | 3 | 5 | 7 |
| 敌人构成 | 普通 ×3 | 普通 ×4 + 精英 ×1（**末位压轴**） | 普通 ×5 + 精英 ×1（倒数第 2）+ BOSS ×1（末位） |
| 普通怪等级修正 | 玩家总等级 − 2 | 玩家总等级 | 玩家总等级 + 2 |
| 精英 / BOSS 等级 | — | 精英 = 玩家等级 | 精英 / BOSS = 玩家等级 + 2 |
| 难度倍率 `difficultyMod` | ×0.8 | ×1.0 | ×1.5 |

- 普通怪类型从 `enemy_types` 随机抽取；精英也从 `enemy_types` **整池随机**（2026-12-19 前固定 `'精英' + enemy_types[0]`，其余敌种的精英图鉴格永远点不亮，见 `collection-system.md` §2.3）；BOSS 取 `boss_type`
- 「玩家等级」用的是 `calculateTotalLevel()`（境界 × 阶段折算的总等级），不是 `player.level`
- 等级门槛 `level_req`：资源副本三个难度为 1 / 10 / 20，悟道秘境为 1 / 15 / 30

### 奖励

基础奖励按难度配置（`difficulties[difficulty].reward`），最终奖励：

```
finalReward = floor( baseReward × realmBonus × (1 + vipBonus) )
```

| 境界 | realmBonus | | VIP 等级 | vipBonus |
|------|-----------|---|---------|----------|
| 武者 | ×1.0 | | 0 | +0% |
| 炼气 | ×1.5 | | 1–3 | +10% |
| 筑基 | ×2.0 | | 4–6 | +20% |
| 金丹 | ×3.0 | | 7+ | +30% |
| 元婴 | ×5.0 | | | |
| 化神 | ×10.0 | | | |

基础奖励一览（境界 / VIP 加成前）：

| 副本 | 简单 | 普通 | 困难 |
|------|------|------|------|
| 灵石矿脉 | 1000 灵石 + 2000 exp | 3000 灵石 + 5000 exp | 10000 灵石 + 15000 exp |
| 灵草园 | 30 灵草 + 2000 exp | 100 灵草 + 5000 exp | 300 灵草 + 15000 exp |
| 玄铁矿 | 60 玄铁 + 2000 exp | 200 玄铁 + 5000 exp | 600 玄铁 + 15000 exp |
| 悟道秘境 | 8000 exp | 25000 exp | 60000 exp |

首通奖励 `first_clear_bonus`：资源副本为对应资源额外 +50%（灵石矿脉 500 / 1500 / 5000，其余同比例）；悟道秘境为额外 50% exp + 技能点 1 / 2 / 3。

> 调数值一律改 `game-metadata.js` 的 `resourceDungeons`，不改代码。

---

## 敌人属性生成（`generateDungeonEnemy`）

2026-12-20 平衡重构后与探险场景**同一标尺**（`src/combat/EnemyScaling.js::scaleEnemy`，见 [balance.md](./balance.md)「平衡重构设计稿」§3.2），再乘难度倍率：

```
P        = EnemyScaling.standardPlayerStats(level, realmConfig)         同级标准玩家（裸装）
tier     = raceTier(row, 本副本 enemy_types 池)                           weak 0.9 / mid 1.0 / strong 1.1
HP/攻/防 = floor( P.{maxHp,attack,defense} × KIND_COEFFICIENTS[type] × tier × difficultyMod )
           KIND_COEFFICIENTS: 普通 hp .25 / atk 1.3 / def .5 · 精英 .5 / .9 / .8 · BOSS .95 / .75 / 1.0
           difficultyMod: 简单 0.8 / 普通 1.0 / 困难 1.5（三维同乘）
速度      = baseSpeed（不随级涨）    幸运 = 1
```

旧的 `typeMod`（精英 ×2.5 / BOSS ×5）已删：kind 系数里已经含精英 / BOSS 的差异，再乘 5 会出 6 倍攻的 BOSS。`baseHp / baseAttack / baseDefense` 仍留在 `enemyTypes` 里，只作图鉴展示和种族分位。

`base` 取 `metadata.enemyTypes[].baseHp / baseAttack / baseDefense / baseSpeed / baseLuck`。**名字解析**：调用方传进来的 `name` 按 `type` 规则剥前缀再查——精英传的是 `'精英' + enemy_types[i]`（前缀是 `generateEnemyQueue` 拼的），剥掉 `精英` 查；BOSS 传的是 `boss_type` 原名（**不剥**——「精英石巨人」本身就是 `enemyTypes` 里独立的一行 `elite_stone_giant`，和「精英 + 石巨人」同名但是两只不同的怪）；普通传原名。最终 `name` 用查到的那行重新拼一次（`精英${baseName}` / `BOSS${baseName}`）。

> **2026-12-20 bug（玩家 report「有部分怪物没有图片」）**：之前直接拿全名精确匹配 `enemyTypes` → 精英 `'精英矿石怪'` 永远查不到 → `console.warn` + **默认属性（HP 50 / 攻 10 / 防 5，比同波普通怪还弱）** + `id` 退化为名字 → `ENEMY_ART['精英矿石怪']` 查不到 → 地图 / 战斗立绘全是几何占位圆球，且最终 `name` 被拼成「精英精英矿石怪」。BOSS 因为 `boss_type` 是真名所以一直正常。修后 4 本 × 3 难度每只怪都有立绘（`tests/dungeon/dungeon.test.js` 用真实 metadata + 真实 `ENEMY_ART` 锁；`tests/regression/artSlots.test.js` 锁「所有能生成的怪都有登记」）。真查不到才回退：2026-12-20 起回退为一个 mid 档空壳 `{ name, baseSpeed: 8 }`，属性按同级标准玩家算（之前是固定 50 / 10 / 5，比同波普通怪还弱）并 `console.warn`。`ConfigValidator` 启动时会校验 `resourceDungeons` 的引用完整性。

> 已知冗余（已随 2026-12-20 重构消失）：旧 HP/攻/防公式里的 `(1 + bonus) × … / (1 + bonus)` 互相抵消；现在走 `scaleEnemy`，没有这层。

---

## VIP 特权

### 每日挑战次数（`getMaxAttempts`）

| VIP 等级 | 每副本每日次数 |
|---------|---------------|
| 0 | 3 |
| 1–2 | 5 |
| 3–4 | 8 |
| 5–6 | 12 |
| 7–10 | 20 |
| 11 | 25 |
| 12 | 30 |

> 超出表的等级取最高档（`tests/regression/dungeonVipAttempts.test.js` 锁定单调性）。

### 扫荡（`sweepDungeon`）

- 条件：VIP 1+ 且已通关该难度至少一次（`cleared[difficulty]`）且有剩余次数
- 效果：一次性结算所有剩余次数，奖励 = 单次奖励 × 剩余次数（`calculateReward` 同一套公式，不吃境界 / VIP 加成以外的任何折扣）
- 入口：副本弹窗的「扫荡」按钮，`data-dungeon` / `data-difficulty` 属性路由到 `sweepDungeon(dungeonId, difficulty)`

---

## 每日重置

- 已用次数按「服务器对齐的日期字符串」重置（`getServerDayString()`，防改本地时钟刷次数），旧存档的 `Date#toDateString()` 格式兼容
- 存档结构：`persistentState.player.resourceDungeons[dungeonId] = { cleared: {easy, medium, hard}, attempts: {easy: {count, lastReset}, …} }`

---

## 战斗流程

```
进入副本 → 选难度 → checkLevelRequirement / hasRemainingAttempts
→ saveMapState()（记返回点：进副本前的地图 + 玩家位置 + 场景怪，2026-12-19 加）
→ 进入战斗弹窗（隐藏 #game-area-container，显示 #exit-dungeon-btn + 顶部进度贴 #dungeon-progress）
→ 第 1 个敌人：createBattleScene(enemy)
→ 胜利 → onBattleVictory → 下一个敌人：replaceEnemyInBattle(enemy)（场景复用，只换演员）+ 进度贴更新
→ 全部击败 → 发放奖励 + 首通奖励 → consumeAttempt → 评价 / 返回副本列表
失败 / 手动退出 → exitDungeonManually：恢复 playerStateBackup，关闭战斗弹窗
退出 / 通关 → closeBattleModal → restoreMapScene：按上面存的返回点恢复（人站在秘境门口，宗门里没有怪）
```

**返回点**（2026-12-19 玩家 report「秘境退出后宗门刷出敌人、人站在宗门左边」）：`enterDungeon` / `enterWaveDungeon` 在检查通过后先 `game.saveMapState()`。以前不存——`restoreMapScene` 恢复的是**上次野外遇怪**存的旧 `mapState`（山峰的怪刷进宗门场景、人回到山峰遇怪的位置），或者 `mapState` 为空走 `generateMiniMap` 回村口 / 宗门出生点。集成用例 `tests/map/map.test.js`「从宗门进副本再退出」走真实 `enterDungeon → exitDungeon → closeBattleModal → restoreMapScene` 链路，去掉 `saveMapState` 必红（位置变成 −100 = 山峰旧位置）。

**进度贴**（同日 report「弹出来第几个敌人太出戏」）：`showDungeonProgress()` / `hideDungeonProgress()`——`#battle-modal` 内顶部居中、`.hud-pill` 风格、和右上「退出副本」同排；资源副本「副本名 · 第 N / M 个」、波次副本「副本名 · 第 N / M 轮」。进副本 / 换敌人 / 换轮只写进度贴 + 战斗日志，**不再 `showNotification`**（那是 `showAlertModal` 包装，要点确定）。回归用例 `tests/dungeon/dungeon.test.js`「副本进度与返回点」。

**场景复用规则**：`this.game.battleScene?.isSceneReady` 时才 `replaceEnemyInBattle`。地图壳在另一个属性 `this.game.mapScene`（2026-12 拆分前两者共用 `battle3D`，靠 `!_qmap` 排除，曾导致进副本偶次崩溃）。回归用例 `tests/regression/dungeonQmapScene.test.js`。

**难度锁**（2026-12 修复）：`level_req` 对「困难」按 `calculateTotalLevel()` 校验，之前用 `player.level` 导致高境界玩家也进不去困难（回归用例 `tests/regression/dungeonDifficultyLock.test.js`）。

---

## 相关代码

| 位置 | 内容 |
|------|------|
| `game-metadata.js` → `resourceDungeons` | 副本 / 难度 / 奖励 / 敌人池配置 |
| `dungeon.js` → `DungeonSystem` | 次数 / 扫荡 / 奖励 / 敌人队列 / 流程编排 |
| `battle2d.js` → `createBattleScene` / `replaceEnemyInBattle` | 2D 战斗场景建立与复用 |
| `index.html` → `#dungeon-progress` | 副本顶部进度贴（`dungeon.js::showDungeonProgress` 写文字） |
| `tests/dungeon/dungeon.test.js`、`tests/map/map.test.js`（restoreMapScene 段） | 回归测试（含真实链路的返回点用例；「副本 · 每只怪都能查到 enemyTypes 行」用真实 metadata + 真实 `ENEMY_ART` 锁立绘 / 属性 / 双前缀 / 「精英石巨人」歧义） |
| `tests/regression/artSlots.test.js` →「敌人立绘覆盖」 | 所有能生成的怪（`enemyTypes` 全表 + 地图 / 副本池）→ `ENEMY_ART` → 磁盘文件三层契约（死配置 `wind_demon` 豁免单列） |

---

## 变更历史

| 日期 | 内容 |
|------|------|
| 2026-12-25 | **资源副本宠物不出战**（玩家 report）：`startNextBattle`（资源副本单挑路径）从不调 `activatePetForBattle`——冷启动登录清了 `transientState.pets` → 整场无宠物；野外打完一场再进副本 → 继承残血/死亡宠物（`decidePetAction` 对 hp≤0 返回 null，永远不出手）。修：每场开打前重新激活（`buildBattlePet` 重建满血宠物）。悟道秘境 `startWave` 原本就有激活（波次每波重新激活 = 死亡波间复活），排布瑕疵同步修——medium 精英移末位压轴（无 BOSS，旧规则精英倒数第二、末位落普通怪收尾，难度倒挂「第 4 精英、第 5 普通怪」）；hard 不变（精英倒数第二 + BOSS 末位）。`dungeon.test.js` 32 → 37 |
| 2026-12-24 | **悟道秘境扫荡按钮永远不出现**（玩家 report）：波次通关 `completeWaveDungeon` 漏了 `markDungeonCleared`（→ `cleared` 永远 false → 扫荡按钮不渲染）、漏了 `checkFirstClearBonus`（首通技能点发不出）和 `dungeon:complete` 事件（主线 / 每日任务进度不走）；`giveReward` 静默丢弃 `skillPoints`，一并补上。`dungeon.test.js` 30 → 32 |
| 2026-12-20 | **副本精英 / BOSS 没立绘 + 属性落默认值**（玩家 report「有部分怪物没有图片」）：`generateDungeonEnemy` 拿「精英xxx」全名精确查 `enemyTypes` 查不到 → 默认属性 + `id` 退化 → 占位圆球 + 名字「精英精英xxx」。改为按 `type` 剥前缀再查（BOSS 不剥——`boss_type`「精英石巨人」是真名）。`dungeon.test.js` +6、`artSlots.test.js` +5（立绘覆盖三层契约）|
| 2026-12 | 难度锁改用 `calculateTotalLevel()`；场景复用改走 2D 战斗场景（原 Babylon 3D 已移除）；次数重置改按服务器时间 |
| 2026-07 | 副本首通固定发放突破石（F2P 突破石通道，见 [archive/balance-review-2026-07.md](../archive/balance-review-2026-07.md)） |
| 2026-03-21 | v2.0：移除自动采集，副本成为资源主来源；VIP 扫荡；经验副本「悟道秘境」 |
