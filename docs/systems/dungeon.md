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
| 灵石矿脉 💎 | `spirit_stone_mine` | 灵石 + 经验 | 矿石怪 / 石巨人 / 矿工幽灵 | 精英石巨人 | `assets/audio/dungeon_mine.wav` |
| 灵草园 🌿 | `herb_garden` | 灵草 + 经验 | 藤蔓怪 / 花仙子 / 树精 | 千年树妖 | `assets/audio/dungeon_forest.wav` |
| 玄铁矿 ⛏️ | `iron_mine` | 玄铁 + 经验 | 铁甲兽 / 矿石魔 / 熔岩怪 | 熔岩巨人 | `assets/audio/dungeon_lava.wav` |
| 悟道秘境 🧠 | `exp_dungeon` | 经验（+ 技能点首通） | 心魔 / 幻影 / 道障 / 迷惘之灵 | 心魔化身 | `assets/audio/dungeon_mystical.wav` |

副本音乐由 `generate-dungeon-music.js` 程序化合成（Web Audio API）。

---

## 难度设计

### 难度维度

| 维度 | 简单 `easy` | 普通 `medium` | 困难 `hard` |
|------|------|------|------|
| 敌人数量 | 3 | 5 | 7 |
| 敌人构成 | 普通 ×3 | 普通 ×4 + 精英 ×1（倒数第 2） | 普通 ×5 + 精英 ×1 + BOSS ×1（末位） |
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

完全复用探险场景的线性成长公式（与 `map.js` 一致），再乘难度与类型倍率：

```
base'   = base + (level − 1) × base × growthRate      growthRate: HP 0.5 / 攻防 0.3 / 速度幸运 0.2
HP/攻/防 = floor( base' × difficultyMod × typeMod )     typeMod: 普通 1.0 / 精英 2.5 / BOSS 5.0
速度/幸运 = floor( base' × (1 + bonus) )                bonus: 精英 +0.5 / BOSS +1.0
```

`base` 取 `metadata.enemyTypes[].baseHp / baseAttack / baseDefense / baseSpeed / baseLuck`；副本专属怪（如「心魔」「迷惘之灵」）若未在 `enemyTypes` 中定义，回退默认值（50 / 10 / 5 / 8 / 5）并 `console.warn`。`ConfigValidator` 启动时会校验 `dungeons` 的引用完整性。

> 已知冗余：HP/攻/防公式里的 `(1 + bonus) × … / (1 + bonus)` 互相抵消，等价于不乘；见 [TODO.md](../../TODO.md)。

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
| `tests/dungeon/dungeon.test.js`、`tests/map/map.test.js`（restoreMapScene 段） | 回归测试（含真实链路的返回点用例） |

---

## 变更历史

| 日期 | 内容 |
|------|------|
| 2026-12 | 难度锁改用 `calculateTotalLevel()`；场景复用改走 2D 战斗场景（原 Babylon 3D 已移除）；次数重置改按服务器时间 |
| 2026-07 | 副本首通固定发放突破石（F2P 突破石通道，见 [balance-review-2026-07.md](./balance-review-2026-07.md)） |
| 2026-03-21 | v2.0：移除自动采集，副本成为资源主来源；VIP 扫荡；经验副本「悟道秘境」 |
