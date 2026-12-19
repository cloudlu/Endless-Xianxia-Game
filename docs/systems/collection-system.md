# 图鉴系统设计文档

**最后更新**: 2026-12-19

## 概述

图鉴系统记录玩家击杀过的敌人和获取过的装备，提供分类全解锁奖励。

## 文件结构

| 文件 | 说明 |
|------|------|
| `collectionSystem.js` | CollectionSystem class — 图鉴记录、查询、奖励检查 |
| `collection.test.js` | Vitest 单元测试（待实现） |

---

## 一、装备后缀池重构

### 1.1 背景

原有14个后缀跨6个境界共享，组合过多（14×5×8=560种装备名），无法穷举图鉴。

### 1.2 新方案

每种装备类型 **6个唯一后缀**，按境界提供变体。`nameSuffixes` 从扁平数组改为二维数组（6境界 × 6后缀）。

| 类型 | 后缀概念 | 中文 |
|------|---------|------|
| weapon | 剑、刀、枪、棍、斧、杖 | 武器 |
| armor | 袍、衣、铠、甲、衫、褂 | 护甲（不全以"甲"结尾） |
| helmet | 冠、帽、盔、巾、环、带 | 头盔 |
| boots | 靴、鞋、履、步、行、踏 | 靴子 |
| pants | 裙、裳、裤、绔、袴、服 | 下裳 |
| amulet | 符、佩、牌、坠、珠、玉 | 护符 |
| spiritTreasure | 珠、鼎、鉴、钟、莲、塔 | 灵宝 |
| magicArtifact | 杖、扇、铃、印、幡、鼎 | 法器 |

共 **48个全局唯一后缀**，每个有6个境界变体（288个字符串）。

### 1.3 装备对象新增 suffix 字段

`generateEquipment()` 返回对象新增 `suffix` 字段，供图鉴追踪：

```js
{ id, name, type, suffix, level, ... }
```

---

## 二、数据结构

### 2.1 gameState.collection

```js
gameState.collection = {
    enemies: [],            // 已解锁敌人key列表
    equipmentTypes: [],     // 已解锁装备key列表
    rewardedCategories: []  // 已领取奖励的分类key列表
};
```

### 2.2 Key 格式

| 图鉴 | Key 格式 | 示例 |
|------|---------|------|
| 敌人（普通） | `baseName` | `"雪原狼"` |
| 敌人（精英） | `baseName_elite` | `"雪原狼_elite"` |
| 敌人（Boss） | `BOSS` + baseName | `"BOSS雪原狼"` |
| 装备 | `type_rarity_suffix` | `"weapon_purple_宝剑"` |
| 敌人奖励分类 | `enemy_地图名` | `"enemy_仙霞山"` |
| 装备奖励分类 | `equipment_境界idx_品质` | `"equipment_3_purple"` |

### 2.3 哪些格存在：按实际生成表推导（2026-12-19）

**问题**：原来给每张地图的**每个** baseName 都生成 普通 / `_elite` / `BOSS` 三格，但生成规则是精英只在左 / 中段、BOSS 只在右段池随机（`map.js`），副本精英固定 `enemy_types[0]`——约 68 个 BOSS 格 + 9 个副本精英格**数学上永远点不亮**，大部分地图的「全图鉴奖励」不可达（玩家 report「有怪物没有办法获取图鉴」，`建议.md` §3.2）。

**规则**（`CollectionSystem.reachableMapKeys` / `reachableDungeonKeys`，`getEnemyCategories()` 只列这些）：

| 格 | 存在条件 |
|----|---------|
| `xxx`（普通） | `xxx` 在该地图的 `mapEnemyMapping` 里 |
| `xxx_elite`（精英） | `xxx` 在该地图**任一章的 左段 ∪ 中段**池里 |
| `BOSSxxx` | `xxx` 在该地图**任一章的右段**池里 |

- 分段池取法和 `map.js::getEnemyZonePool` 同一规则：`mapEnemyZones[mapId][zone]`，未配置时按 `mapEnemyMapping` 顺序三等分（`zonePoolOf`）。分段池改动两边自动一致，契约 `tests/regression/collectionKeyReachable.test.js` 用真实 `game-metadata.js` + 真实 `map.js` 锁住。
- **章节化（2026-12-19，`mapChapter.js`）**：一张野外图有 N 章、每章一套三段池（`metadata.mapChapters[mapId][].zones`），`reachableMapKeys` 取**所有章的并集**——后续章重新分组后每种怪都能在某一章当 BOSS / 精英，对应格才点得亮（洞穴 / 仙境原来右段只 1 种怪，BOSS 格只 1 个 → 现在 4~5 个）。第 1 章 = 原 `mapEnemyZones`，所以老玩家已点亮的格不会失效。真实契约测试用真实 `mapChapter.js::getChapterZonePool` 遍历每一章。
- 副本：`enemy_types` 每个敌种都有 普通 + 精英 格（`dungeon.js` 精英改成**从整池随机**，原来固定 `[0]`），`boss_type` 一格。
- 顺序：按 `mapEnemyMapping` 顺序，每个 baseName 挨着列它的普通 / 精英 / BOSS 格（和旧版一致，面板里同一个怪的几格相邻）。
- **老存档**：已有的 key 全部仍合法（新集合是旧集合的子集），不丢进度；残留的不可达 key 不清、不崩，只是不再计入分母。
- 总条目：297 → 208（2026-12-19 图鉴修「不可达格」）→ **235**（同日章节化：地图 131 → 205 = 89 普通 + 65 精英 + 51 BOSS，副本 30 不变；山峰 20 → 21）。章节化只**增加**可达格，老存档已点亮的全部仍有效。
- 没做的另一方案（物种制：1 物种 3 星，key 去后缀）记在 `TODO.md`，需要老存档迁移 + 面板重做。

### 2.4 旧存档兼容

`loadGame` 迁移代码中自动初始化 `collection` 字段。

---

## 三、图鉴统计

| 图鉴 | 总条目 | 分类维度 | 分类数 | 全解锁奖励 |
|------|--------|---------|--------|-----------|
| 敌人 | 208（2026-12-19 前 297，其中 89 格不可达） | 10张地图 + 4 副本 | 14 | 经验+2500，灵草+50，灵石+100 |
| 装备 | 1440 | 6境界×5品质 | 30 | 对应境界保底品质装备箱×1 |

**总条目**: 208 + 1440 = **1648**
**奖励分类**: 14 + 30 = **44个**

---

## 四、Class API 参考

### CollectionSystem

| 方法 | 参数 | 返回值 | 说明 |
|------|------|--------|------|
| `getEnemyProgress()` | - | `{unlocked, total}` | 敌人图鉴进度（total = 可达格数，见 §2.3） |
| `getEnemyCategories()` | - | `[{ mapId, name, realm, realmName, enemyKeys }]` | 10 张地图 + 4 副本；`enemyKeys` 只含实际可生成的 key |
| `getEnemyTotal()` | - | `number` | 可达格总数（当前 208） |
| `static reachableMapKeys(mapping, zones, mapId)` | - | `string[]` | 某地图可达 key（§2.3 规则；面板 / 契约测试也用） |
| `static reachableDungeonKeys(dungeon)` | - | `string[]` | 某副本可达 key |
| `static zonePoolOf(mapping, zones, mapId, zone)` | - | `string[]` | 和 `map.js::getEnemyZonePool` 同一取法（含三等分兜底） |
| `getEquipmentProgress()` | - | `{unlocked, total}` | 装备图鉴进度 |
| `isEnemyUnlocked(key)` | `string` | `boolean` | 是否已解锁 |
| `isEquipmentUnlocked(key)` | `string` | `boolean` | 是否已解锁 |
| `recordEnemy(enemy)` | `object` | - | 记录击杀敌人 |
| `recordEquipment(equipment)` | `object` | - | 记录获取装备 |
| `checkAndGrantRewards()` | - | - | 检查并发放分类全解锁奖励 |

---

## 五、追踪钩子

### 5.1 敌人击杀

**位置**: `combatlogic.js` → `enemyDefeated()` 开头
```js
const key = enemy.isBoss ? 'BOSS' + enemy.baseName
        : enemy.isElite ? enemy.baseName + '_elite'
        : enemy.baseName;
this.collectionSystem.recordEnemy(key);
```

### 5.2 装备获取

**位置**: `combatlogic.js` → `enemyDefeated()` 装备掉落后 + `game.js` → `buyVIPItem()` 装备箱购买后
```js
const key = equipment.type + '_' + equipment.rarity + '_' + equipment.suffix;
this.collectionSystem.recordEquipment(key);
```

---

## 六、UI 元素

面板实现：`collectionPanel.js`（`tests/ui/CollectionPanel.test.js`）。敌人格标签**带变体前缀**：普通「雪原狼」/ 精英「精英雪原狼」/ BOSS「BOSS神雕」，和战斗里看到的名字一致（2026-12-19 前精英 / BOSS 格把后缀剥掉，和普通格同名同图；key 改成按可达集合后每个怪格数不同，不分前缀玩家分不清哪格是哪格）。立绘仍按剥前后缀的 `enemyTypes[].id` 查，未解锁由 CSS 剪影。

| 元素ID | 类型 | 说明 |
|--------|------|------|
| `#collection-btn` | 导航栏按钮 | 打开图鉴弹窗（2026-12-19 起图鉴入口归宗门建筑，dock 不再有） |
| `#collection-modal` | 弹窗 | 图鉴主界面（敌人/装备/灵兽 Tab） |
| `#collection-total` | 弹窗内 | 总解锁进度 |
| `#collection-enemy-tab` | Tab按钮 | 切换敌人图鉴 |
| `#collection-equip-tab` | Tab按钮 | 切换装备图鉴 |
| `#collection-content` | 弹窗内 | 图鉴内容区域（动态渲染） |

---

**创建日期**: 2026-03-16
**最后更新**: 2026-12-19
