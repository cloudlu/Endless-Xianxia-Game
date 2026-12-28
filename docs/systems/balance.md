## 📋 文档说明

本文档详细记录了《无尽修仙》游戏的平衡性设计，包括玩家属性成长、敌人属性生成、战斗伤害计算、战力系统。

**最后更新**: 2026-12-26
**版本**: v2.9
**维护者**: 游戏平衡团队

> 本文只保留**现行公式与配置**和**调整历史摘要**。2026-03-17 的平衡分析报告、装备需求修改提案、v2.4 暴击实施过程记录已删除（结论均已落地，见「调整历史」节）；已知未修复的平衡问题见 [../archive/balance-review-2026-07.md](../archive/balance-review-2026-07.md)。2026-12 平衡重构的设计稿与调整历史在 [../archive/balance-重构全量与迭代历史.md](../archive/balance-重构全量与迭代历史.md)。

---

## 🎯 核心平衡理念

### 设计原则
1. **线性成长**: 玩家和敌人都应遵循线性成长曲线，避免指数级增长
2. **挑战适中**: 玩家应该能够在不频繁回复的情况下连续战斗2-3个敌人
3. **随机趣味**: 适度的随机性提高游戏趣味性，但不应影响整体平衡
4. **整数属性**: 所有可见的属性值都应该是整数

### 平衡目标（2026-12-20 平衡重构后，`analyze_balance.js` 全程验证）
- 普通怪物：3~5 刀，玩家损失 ≤30% 最大HP（mid 档实测 17~26%）
- 精英怪物：6~11 刀，玩家损失 ≤40%（mid 档实测 32~37%）
- BOSS：≥13 刀，玩家损失 ≤65%（mid 档实测 36~57%；strong 种族 BOSS 75~82%，需要装备 / 药）
- 连续战斗：击败 2~3 个普通怪后才需要回复（击杀回血 35%）
- 越级：+30 级普通怪 = 「真的打不过」而不是旧的「打 1 点」（武者段 7 刀全挨打、损 100%；高境界每级增量占比小，越级惩罚自然变弱）；同级 mid 档损血全程在契约内
- 装备：单件武器占裸身攻 白 ~4~6% / 紫 ~9~13% / 彩 ~18~27%；全套紫 vs 同级 BOSS 损 28~39%（裸装 56~57%）

---

## 👤 玩家属性系统

### 境界 · 阶段 · 等级：三层数字与「玩家可见等级」（2026-12-19 显示层；2026-12-20 经验曲线跟进）

内部数据只有一组：`player.realm = { currentRealm, currentStage, currentLevel }`。`currentLevel` 是**阶段内**等级（1..levelCap），突破时重置为 1（`game.js::attemptBreakthrough`）。升级属性、阶段上限、突破判定仍按这个阶段内等级算。

**经验曲线从 2026-12-20 起按【总等级】算**：`Progression.expRequiredForLevel(总等级) = 40 × 总等级^1.35`，`game.js` 四个调用点（`getExpRequiredForLevel` 默认参 / `checkLevelUp` / `attemptBreakthrough` / `_migratePlayerProgress`）全部传 `calculateTotalLevel()`。

> **12-19 的认知错误（已修正）**：当时写「经验公式按阶段内等级算……重置本身不改变击杀数（怪按总等级给经验）」。前半句是对的，后半句**反了**——需求按阶段内（每次突破归 100）、供给按总等级（×20），两边不是同一个数，所以**每次突破后升级速度暴涨**：武者巅峰 → 炼气那一刻需求 100 / 供给 4220，一杀升 6 级；炼气 10 个阶段总共只要 55 杀（武者 407）。玩家 report「打一两个怪就能升级」（2026-12-19 晚）。显示层统一总等级只修了「数字对不上」，没修这个。

**为什么不是「删掉重置」而是「曲线改总等级」**：删掉重置要重调所有 `currentLevel` 引用（属性 / 阶段上限 / 突破判定 / 主线），而且怪等级 / 副本锁本来就已经按总等级算——把需求侧也换成总等级，两边就是同一个数，`每级击杀 = ceil(40 × T^1.35 / 20T) ≈ 2 × T^0.35`，全程单调递增、突破处无锯齿。

| | 旧（12-19 前） | 新（12-20 起） |
|---|---|---|
| 公式 | `100 × 阶段内^1.35` | `40 × 总等级^1.35` |
| 新号 Lv.1 → 2 | 5 杀 | 2 杀 |
| 武者初期 Lv.10 | 12 杀 | 5 杀 |
| 武者巅峰 Lv.210 | 3 杀 | 13 杀 |
| 炼气前期 Lv.211（刚突破） | **1 杀升 6 级** | 14 杀 |
| 化神大圆满 Lv.2010 | 20 杀 | 29 杀 |
| 满级总击杀 | ≈ 1,600 | **43,683**（自动战斗 10 秒/只 ≈ 120 小时；精英 1.5× / BOSS 2× 压到 ≈ 3 万多） |

注意旧版武者境内部也**不均匀**：初期 12 杀一级、巅峰 3 杀一级（怪经验跟总等级涨、需求跟阶段内等级涨，越往后越快），突破时再跳一次。新曲线每级 `ceil(40 × T^1.35 / 20T)`：T=1 → 2，T=210 → 13，T=2010 → 29，全程只往上走。

`EXP_BASE = 40` 是用户定的「业界标准 / 中档」：一周（≈ 1 万杀）/ 一个月（≈ 3 万）/ 一个季度（≈ 7.5 万）三档里选中间——和当前内容量（10 图 × 3 章 + 4 副本）匹配。调节奏只改这一个常量；平衡契约 `Progression.test.js` 锁「每级击杀单调不降、全程 ≤ 30 杀、满级 2 万 ~ 6 万杀」。

**老存档**：`_migratePlayerProgress` 幂等归一 `maxExp` 到新曲线。`loadGame` 在 `fetchGameMetadata` 之前就调它一次——那时算不了总等级（要 `realmConfig`），**只做防御性清理、不夹 exp**（拿阶段内近似值夹会把玩家攒的经验夹没，实机抓到 4220 → 40）；metadata 到了之后再调一次真正归一 + 夹到 maxExp（不送级）。新号 `initializeNewPlayer` 末尾也调一次（`initialStats.maxExp` 只是初始值，否则首屏经验条 0/100）。

**可见出口统一总等级**（12-19）：唯一真相源 `game.getLevelDisplay()` → `{ total, inStage, cap, stageName }`，`game.getTotalLevelAt(inStageLevel, at?)` 把阶段内等级换算成总等级（主线「达到 N 级」目标 / 任务面板头用）。

| 出口 | 改前 | 改后 |
|------|------|------|
| 顶栏徽章 `#nav-realm-level` | `（3阶）` | `（3阶 · Lv.26）` |
| 人物面板 `#level-modal` | `3阶 · Lv.6` | `3阶 · Lv.26` |
| 升级日志 | 「恭喜你升级到6级」 | 「恭喜你升级到27级」 |
| 突破提示（tooltip / 面板 / warning） | 「需要达到 Lv.10 才能突破」 | 「需要达到 Lv.30（初期 10/10）才能突破」= 总等级门槛 + 阶段内进度 |
| 突破成功弹窗 | 「等级重置为 1，继续修炼…」 | 「当前 Lv.31（中期 1/20），继续修炼…」 |
| 主线 `reach_level` 目标 | 「达到 5 级 (当前: 6级)」 | 「达到 Lv.25 (当前: 26级)」 |
| 主线面板头 | `Lv.6/10` | `Lv.26（6/10）`（mq 视角，两个数同源） |

契约：`tests/game/game.test.js`「玩家可见等级统一用总等级」（行为 + 源码契约，含「不再写等级重置」）；`tests/regression/attemptBreakthrough.test.js` 锁 Lv.50（中期 20/20）形态的 warning。

### 初始属性（1级）
来源：[game-metadata.js:1974-1992](game-metadata.js#L1974-L1992)

```javascript
{
  hp: 100,
  maxHp: 100,
  attack: 10,
  defense: 5,
  luck: 2,
  speed: 10,
  energy: 100,
  maxEnergy: 100,
  accuracy: 100,
  dodge: 5
}
```

### 升级属性成长
来源：[game.js:1006-1010](game.js#L1006-L1010)

```javascript
每升一级固定增长：
- maxHp: +20
- hp: 重置为 maxHp
- attack: +3
- defense: +2
- luck: +1
- maxEnergy: +10
- energy: 重置为 maxEnergy
```

### 属性成长曲线（前10级）

| 等级 | HP | Attack | Defense | Luck | Energy |
|-----|-----|--------|---------|------|--------|
| 1 | 100 | 10 | 5 | 2 | 100 |
| 2 | 120 | 13 | 7 | 3 | 110 |
| 3 | 140 | 16 | 9 | 4 | 120 |
| 4 | 160 | 19 | 11 | 5 | 130 |
| 5 | 180 | 22 | 13 | 6 | 140 |
| 6 | 200 | 25 | 15 | 7 | 150 |
| 7 | 220 | 28 | 17 | 8 | 160 |
| 8 | 240 | 31 | 19 | 9 | 170 |
| 9 | 260 | 34 | 21 | 10 | 180 |
| 10 | 280 | 37 | 23 | 11 | 190 |

**成长特点**：
- ✅ 线性固定值增长
- ✅ 每级提升稳定可预期
- ✅ HP成长率: 20/级
- ✅ Attack成长率: 3/级
- ✅ Defense成长率: 2/级


**等级计算方式**：
- ~~敌人等级 = 玩家等级 ± 随机浮动~~ **2026-12-20 改为固定区间**：敌人等级 = 本章 `mapChapters[].level: [lo, hi]` 内随机整数，再过软上限「玩家总等级 + 5」（误入高图的低级玩家不被秒）、不低于区间下限（`mapChapter.js::rollEnemyLevel`）。区间按门槛表推导：每图第 1 章下限 = 该图门槛的总等级，上一张图第 3 章上限 + 1（山峰 1–10 / 11–20 / 21–30 … 火山 1111–1409 / 1410–1709 / 1710–2009），完整表见 `map-system.md` §章节化
- 保证「刚解锁时第 1 章怪 = 玩家同级」；玩家升级后回旧图怪不变 → 碾压成立、经验（`怪等级 × 20`）自然递减
- 没配 `level` 的章仍走旧式（玩家总等级 ± 1 + `levelOffset`）


#### 敌人生成流程

来源：[`map.js::createEnemy`](../../map.js)（2026-12-20 起属性走 `EnemyScaling.scaleEnemy`）

```javascript
// 1. 确定敌人类型（普通/精英/BOSS）
const enemyType = enemyDistribution[enemyIndex]; // 从分布数组中获取
const kind = isBoss ? 'boss' : (isElite ? 'elite' : 'normal');

// 2. 获取当前地图类型 + 本地图种族池（解析成 enemyTypes 行）
const mapType = this.metadata.mapBackgrounds[this.gameState.currentBackgroundIndex].type;
// 例如: "xianxia-desert"
const mapPool = (this.metadata.mapEnemyMapping[mapType] || [])
    .map(n => this.metadata.enemyTypes.find(e => e.name === n)).filter(Boolean);

// 3. 从地图敌人列表中随机选择
const randomEnemyName = mapEnemies[Math.floor(Math.random() * mapEnemies.length)];
// 例如: "沙漠巨蜥"
const selectedEnemyType = this.metadata.enemyTypes.find(enemy => enemy.name === randomEnemyName);

// 4+5. 属性 = 同级标准玩家 × 系数[kind] × 种族档（按 mapPool 分位）—— 唯一入口 EnemyScaling
const scaled = window.EnemyScaling.scaleEnemy(selectedEnemyType, enemyLevel, kind, mapPool, this.metadata.realmConfig);
// { hp, attack, defense, speed: baseSpeed, luck: 1, tier }
```

#### 飞行敌人系统

来源：[map.js:838-864](map.js#L838-L864), [sizes.js:97-100](sizes.js#L97-L100)

部分敌人类型（鸟类和幽灵类）会生成在空中，而非地面：

```javascript
// 飞行敌人高度常量
BIRD_MIN_HEIGHT: 8,       // 最低飞行高度（相对地面）
BIRD_MAX_HEIGHT: 25,      // 最高飞行高度（相对地面）
FLY_COLLISION_THRESHOLD: 5, // 飞行碰撞垂直检测阈值

// 飞行敌人判定 - 通过敌人名称关键词匹配类别
const category = this.getEnemyCategory(selectedEnemyType.name);
// BIRD: '雕', '鹰', '鹤', '凤凰', '蝙蝠', '秃鹫', '鸟'
// GHOST: '幽灵', '暗影', '魂', '鬼', '影', '灵体'

const isFlyingEnemy = category === 'BIRD' || category === 'GHOST';
const flyHeight = isFlyingEnemy ?
    SIZES.BIRD_MIN_HEIGHT + Math.random() * (SIZES.BIRD_MAX_HEIGHT - SIZES.BIRD_MIN_HEIGHT) : 0;
```

**碰撞规则**：
- 地面玩家不会与空中敌人发生物理碰撞（可以走到空中敌人正下方）
- 飞行中的玩家需要在相近高度（±5 单位）才能触发碰撞和互动
- 小地图点击飞行敌人时，玩家移动到敌人下方位置

#### 敌人血条高度系统

来源：[sizes.js:147-155](sizes.js#L147-L155)

血条高度按敌人类别设置，避免与模型重叠：

```javascript
HEALTH_BAR_Y_HUMANOID: 2.6,   // 人形（山妖、妖魔等）
HEALTH_BAR_Y_QUAD: 1.5,       // 四足兽（狼、熊、豹等）
HEALTH_BAR_Y_BIRD: 2.0,       // 飞行类（雕、鹰、鹤等）
HEALTH_BAR_Y_SERPENT: 0.8,    // 蛇虫类（蛇、蜥蜴等）
HEALTH_BAR_Y_AQUA: 1.0,       // 水生类（鱼、蟹、龟等）
HEALTH_BAR_Y_PLANT: 3.2,      // 植物类（树精、花妖等）
HEALTH_BAR_Y_GOLEM: 3.1,      // 岩石巨人（石怪、岩怪等）
HEALTH_BAR_Y_GHOST: 1.9,      // 幽灵类（幽灵、暗影等）
```

**设计原则**：血条Y位置 = 模型最高点 + 0.3~0.7 单位间距

### 敌人刷新机制

来源：[map.js:19-32](map.js#L19-L32)

```javascript
// 刷新敌人分布
EndlessCultivationGame.prototype.refreshEnemies = function() {
    // 1. 清空场景怪物数据
    this.gameState.sceneMonsters = [];

    // 2. 重新生成小地图
    this.generateMiniMap(); // 重新生成所有敌人

    // 3. 更新UI
    this.updateUI();
}
```

### 敌人颜色标识系统

来源：[map.js:63-84](map.js#L63-L84), [game.js:2012-2036](game.js#L2012-L2036)

使用战力公式（详见战力系统章节）计算敌人和玩家战力，根据比值使用颜色标识危险等级：

```javascript
const enemyPower = this.calculateEnemyCombatPower(enemyInfo);
const playerPower = this.calculatePlayerCombatPower();

if (enemyPower > playerPower * 1.5) {
    // 红色：危险（战斗力 > 玩家1.5倍）
    enemyIconColor = 'text-red-500';
} else if (enemyPower > playerPower) {
    // 黄色：警告（战斗力 > 玩家）
    enemyIconColor = 'text-yellow-500';
} else {
    // 绿色：安全（战斗力 < 玩家）
    enemyIconColor = 'text-green-500';
}

// 特殊标识
if (isBoss) {
    enemyIconColor = 'text-purple-500'; // BOSS：紫色
} else if (isElite) {
    enemyIconColor = 'text-yellow-500'; // 精英：黄色
}
```

**颜色含义**：
- 🟢 **绿色**: 战斗力 < 玩家（安全）
- 🟡 **黄色**: 战斗力 ≈ 玩家（警告）或 精英怪
- 🔴 **红色**: 战斗力 > 玩家1.5倍（危险）
- 🟣 **紫色**: BOSS级敌人

---

## 👹 敌人属性系统

### 敌人基础属性配置
来源：[game-metadata.js:82-380](game-metadata.js#L82-L380)

游戏共包含 **88个独特敌人**，分布在 **10个主题鲜明的地图** 中。

示例敌人（雪原狼）：
```javascript
{
  name: "雪原狼",
  baseHp: 30,
  baseAttack: 8,
  baseDefense: 2,
  baseSpeed: 12,
  baseAccuracy: 95,
  baseDodge: 15,
  expMultiplier: 1,
  resourceMultiplier: 1
}
```

### 当前属性生成公式（2026-12-20 平衡重构 §3.2）
来源：[`src/combat/EnemyScaling.js::scaleEnemy`](../../src/combat/EnemyScaling.js)——`map.js::createEnemy` / `forceSpawnQuestBoss`、`dungeon.js::generateDungeonEnemy` 三个生成点**唯一**入口

```javascript
// 怪 = 同级标准玩家 × 系数[kind] × 种族档[tier]
const P = EnemyScaling.standardPlayerStats(level, realmConfig);   // 复刻玩家曲线（与 game.js 升级流程 21 点交叉验证）
const k = KIND_COEFFICIENTS[kind];   // normal {hp .25, atk 1.3, def .5} | elite {.5, .9, .8} | boss {.95, .75, 1.0}
const t = RACE_TIERS[tier];          // weak 0.9 | mid 1.0 | strong 1.1 —— 按【本地图种族池】baseAttack 三等分位
hp       = floor(P.maxHp    × k.hp  × t)
attack   = floor(P.attack  × k.atk × t)
defense  = floor(P.defense × k.def × t)
speed    = enemyType.baseSpeed（不再随级涨）      luck = 1
```

**设计说明**：
- **标准玩家曲线为锚**：同一等级的怪和玩家在同一标尺上，不管玩家曲线怎么改，怪的相对难度不变。旧的「`base × (1 + g·(L−1))`」104 条直线已删（同 Lv 最强 / 最弱攻差 7 倍、血差 40 倍；海妖 Lv80 防 271 > T80 玩家攻 243 → 减法公式下免疫——玩家 report「120 级打不过 80 级怪」的根源）。
- **kind 系数**：普通怪血少攻高（快打快死）；精英血厚攻低（战斗长、总伤高，不在每击更疼）；BOSS 血 95% / 攻 75% / 防 100%（一场硬仗）。
- **种族档**：`baseAttack` 本质是「地图进度」编码（山峰 7~18、天界 34~67），所以按**本地图**的种族池分位，不是全局（全局分位会让前期图全 weak、后期图全 strong，等于把章节等级区间已经承担的难度差再叠一层）。同 `baseAttack` 同档；池只有 1~2 种 → 只有 weak / mid。`enemyTypes[].tier` 可选字段可直接指定。
- **speed / luck 不随级涨**：旧的 +20%/级 让高级怪闪避堆到上限（`dodgeRate = (speed−10) × 0.0025`）。
- **副本**：同一公式再乘 `difficultyMod`（简单 0.8 / 普通 1 / 困难 1.5，三维同乘）；旧的 `typeMod`（精英 ×2.5 / BOSS ×5）已删（kind 系数已含差异，再乘 5 出 6 倍攻 BOSS）。
- `enemyTypes[].baseHp / baseAttack / baseDefense` 仍留在配置里，只作图鉴展示和种族分位。

**全程刀数 / 损血**（`node analyze_balance.js`，10 图 × 3 章 × 首/中/尾，603 格；损血 = 玩家不穿装备、不吃药）：

| 种族档 | 普通怪 | 精英 | BOSS |
|---|---|---|---|
| weak（234 格） | 3~4 刀 / 损 13~19% | 6~9 刀 / 损 21~27% | 13~19 刀 / 损 32~42% |
| **mid（228 格，契约）** | **3~4 刀 / 损 17~26%** | **7~11 刀 / 损 32~37%** | **15~22 刀 / 损 36~60%** |
| strong（141 格） | 4~5 刀 / 损 26~35% | 9~12 刀 / 损 45~50% | 18~26 刀 / 损 75~82% |

契约：普通 3~5 刀 & ≤30%、精英 6~11 刀 & ≤40%、BOSS ≥13 刀 & ≤65%，定义在 **mid 档**——weak 全程在契约内，strong 是预期偏离（「这张图里最强的种族」，BOSS 裸装打掉八成血、带装备 / 药才稳）。mid 档从 T1 到 T2010 的损血：普通 18~26% / 精英 32~36% / BOSS 36~57%（`analyze_balance.js --json` 按 T 分组），没有「前期轻松后期打不动」的单调漂移。

### 所有敌人类型基础属性

| 敌人名称 | HP | Attack | Defense | Speed | 特点 |
|---------|-----|--------|---------|-------|------|
| 雪原狼 | 30 | 8 | 2 | 12 | 快速低防 |
| 冰原熊 | 60 | 12 | 4 | 8 | 高HP高攻 |
| 冰霜巨人 | 100 | 18 | 6 | 6 | 超高HP |
| 妖狐 | 40 | 10 | 3 | 14 | 高闪避 |
| 山精 | 80 | 15 | 5 | 7 | 均衡型 |
| 火灵 | 50 | 20 | 2 | 15 | 高攻低防 |
| 土妖 | 120 | 16 | 8 | 5 | 超高防御 |
| 风魔 | 60 | 18 | 3 | 16 | 高速高攻 |

### 地图专属敌人系统（v2.0 新增）

**设计理念**：
- ✅ 每个地图都有独特的敌人群
- ✅ 避免玩家在不同地图遇到相同敌人
- ✅ 提升探索新鲜感
- ✅ 主题契合度优先

**跨地图冲突解决方案**：
- 🔴 **严重冲突**：风魔（4个地图）→ 完全移除，用专属敌人替换
- 🟡 **中等冲突**：雷兽（3个地图）→ 保留在仙境，其他地图替换
- 🟢 **轻微冲突**：海滩/湖泊重复（6个）→ 完全区分（海水系 vs 淡水系）

---

### 10个地图敌人配置详情

> **2026-12-20 起下面各节标题里的「Realm N」是地图的配比 / 分类等级，不再是解锁门槛**。门槛已细化到阶段（`mapRealmRequirements.{realm, stage}`）：海滩武者中期、森林武者后期、平原炼气前期、湖泊炼气中期、峡谷筑基前期、沙漠筑基后期、洞穴金丹前期、仙境金丹后期、火山元婴中期——完整表见 `map-system.md` §地图门槛与路线。

#### 1. 山峰地图 (Realm 0 - 武者期)

**敌人列表**：
```
["雪原狼", "冰原熊", "山妖", "岩怪", "神雕", "石精", "山魈", "山精", "冰霜巨人", "麒麟"]
```

**主题**: 雪山、岩石、飞禽
**敌人数量**: 10个
**难度分布**:
- 🟢 绿色 (60%): 雪原狼、冰原熊、山妖、岩怪、神雕、石精
- 🟡 黄色 (30%): 山魈、山精、麒麟
- 🔴 红色 (10%): 冰霜巨人

**特点**: 新手友好地图，60%绿色敌人，使用雪系敌人（雪原狼、冰原熊、冰霜巨人）

---

#### 2. 海滩地图 (Realm 1 - 炼气期)

**敌人列表**：
```
["鱼精", "蟹将", "虾兵", "鲛人", "贝壳精", "海马精", "海妖", "海怪", "龙王"]
```

**主题**: 海洋生物、海水系
**敌人数量**: 9个
**难度分布**:
- 🟢 绿色 (50%): 鱼精、蟹将、虾兵、鲛人、贝壳精
- 🟡 黄色 (33%): 海马精、海妖、龙王
- 🔴 红色 (17%): 海怪

**特点**: 海洋主题鲜明，新增4个专属敌人（蟹将、虾兵、贝壳精、海马精）

---

#### 3. 平原地图 (Realm 2 - 筑基期)

**敌人列表**：
```
["草原狼", "野牛精", "鹰妖", "草原巨兽", "草原狮", "游侠", "风狼", "花豹", "草原之王"]
```

**主题**: 草原动物、风系
**敌人数量**: 9个
**难度分布**:
- 🟢 绿色 (44%): 草原狼、野牛精、鹰妖、草原巨兽
- 🟡 黄色 (44%): 草原狮、游侠、风狼、花豹
- 🔴 红色 (12%): 草原之王

**特点**: 草原生态丰富（狼、牛、鹰、狮、豹），新增3个专属敌人

---

#### 4. 峡谷地图 (Realm 3 - 金丹期)

**敌人列表**：
```
["峡谷巨鹰", "石巨人", "峡谷之风", "岩怪", "峡谷蜥蜴", "鹰王", "秃鹫", "岩蛇", "峡谷领主"]
```

**主题**: 峭壁生物、岩石、风
**敌人数量**: 9个
**难度分布**:
- 🟢 绿色 (33%): 峡谷之风、峡谷蜥蜴、岩蛇
- 🟡 黄色 (56%): 峡谷巨鹰、石巨人、岩怪、鹰王、秃鹫
- 🔴 红色 (11%): 峡谷领主

**特点**: 峡谷生态完整，新增4个专属敌人（峡谷之风、秃鹫、岩蛇、峡谷领主）

---

#### 5. 沙漠地图 (Realm 3 - 金丹期)

**敌人列表**：
```
["沙妖", "蝎精", "蛇怪", "沙漠巨蜥", "沙虫", "沙暴魔", "土妖", "仙人掌精", "沙漠之王"]
```

**主题**: 沙漠生物、风沙
**敌人数量**: 9个
**难度分布**:
- 🟢 绿色 (43%): 蛇怪、沙虫、沙暴魔、仙人掌精
- 🟡 黄色 (43%): 沙妖、蝎精、沙漠巨蜥、土妖
- 🔴 红色 (14%): 沙漠之王

**特点**: 沙漠特色明显，新增3个专属敌人（沙暴魔、仙人掌精、沙漠之王）

---

#### 6. 湖泊地图 (Realm 4 - 元婴期)

**敌人列表**：
```
["水怪", "蛟蛇", "龟妖", "鲤鱼精", "水仙", "淡水鲛人", "湖妖", "湖怪", "湖龙王"]
```

**主题**: 淡水生物、水系
**敌人数量**: 9个
**难度分布**:
- 🟢 绿色 (44%): 水怪、蛟蛇、龟妖、鲤鱼精
- 🟡 黄色 (33%): 水仙、淡水鲛人、湖妖
- 🔴 红色 (22%): 湖怪、湖龙王

**特点**: **与海滩完全区分**，淡水生态系统，新增5个专属敌人

---

#### 7. 森林地图 (Realm 4 - 元婴期)

**敌人列表**：
```
["树精", "花妖", "狐仙", "鹿灵", "木怪", "藤蔓怪", "森林蜘蛛", "花仙子", "妖狐王", "森林守护者"]
```

**主题**: 植物、自然精灵
**敌人数量**: 10个
**难度分布**:
- 🟢 绿色 (60%): 树精、花妖、狐仙、藤蔓怪、森林蜘蛛、花仙子
- 🟡 黄色 (30%): 鹿灵、木怪、森林守护者
- 🔴 红色 (10%): 妖狐王

**特点**: 植物和自然精灵主题，新增4个专属敌人

---

#### 8. 火山地图 (Realm 4 - 元婴期)

**敌人列表**：
```
["火灵", "熔岩史莱姆", "火焰精", "熔岩巨兽", "火凤凰", "凤凰", "火山领主"]
```

**主题**: 火焰、熔岩
**敌人数量**: 7个
**难度分布**:
- 🟢 绿色 (29%): 火灵、熔岩史莱姆
- 🟡 黄色 (29%): 火焰精、熔岩巨兽
- 🔴 红色 (42%): 火凤凰、凤凰、火山领主

**特点**: 高难度挑战地图，火焰主题，新增1个专属敌人（熔岩史莱姆）

---

#### 9. 洞穴地图 (Realm 5 - 化神期)

**敌人列表**：
```
["洞穴蝙蝠", "蜘蛛精", "蚯蚓怪", "洞穴幽灵", "土妖", "岩怪", "石精", "暗影蝙蝠", "地下蠕虫"]
```

**主题**: 地下生物、暗影
**敌人数量**: 9个
**难度分布**:
- 🟢 绿色 (0%): 无
- 🟡 黄色 (78%): 洞穴蝙蝠、蜘蛛精、蚯蚓怪、洞穴幽灵、岩怪、石精、暗影蝙蝠
- 🔴 红色 (22%): 土妖、地下蠕虫

**特点**: 地下生态系统，新增2个专属敌人（暗影蝙蝠、地下蠕虫）

---

#### 10. 仙境地图 (Realm 5 - 化神期)

**敌人列表**：
```
["天女", "仙鹤", "云兽", "雷兽", "风神", "天将", "仙人", "元始天尊"]
```

**主题**: 天界生物、仙界
**敌人数量**: 8个
**难度分布**:
- 🟢 绿色 (25%): 天女、仙鹤
- 🟡 黄色 (62.5%): 云兽、雷兽、风神、天将、仙人
- 🔴 红色 (12.5%): 元始天尊

**特点**: 终极地图，神话主题，新增5个专属敌人，元始天尊为终极Boss

---

### 新增敌人统计

| 地图 | 新增敌人数 | 新增敌人列表 |
|------|----------|------------|
| 山峰 | 3 | 雪原狼、冰原熊、冰霜巨人 |
| 海滩 | 4 | 蟹将、虾兵、贝壳精、海马精 |
| 平原 | 3 | 草原狮、花豹、草原之王 |
| 峡谷 | 4 | 峡谷之风、秃鹫、岩蛇、峡谷领主 |
| 沙漠 | 3 | 沙暴魔、仙人掌精、沙漠之王 |
| 湖泊 | 5 | 鲤鱼精、淡水鲛人、湖妖、湖怪、湖龙王 |
| 森林 | 4 | 藤蔓怪、森林蜘蛛、花仙子、森林守护者 |
| 火山 | 1 | 熔岩史莱姆 |
| 洞穴 | 2 | 暗影蝙蝠、地下蠕虫 |
| 仙境 | 5 | 天女、风神、天将、仙人、元始天尊 |
| **总计** | **34** | - |

---

## ⚔️ 战力系统

### 战力公式（v2.3 更新 - 递减收益）

来源：[game.js:2418-2499](game.js#L2418-L2499)

战力是一个综合属性评估指标，用于直观展示玩家和敌人的整体实力。

```javascript
战力 = (平坦属性加成 + 百分比属性加成（递减收益）) × 基数 / 100

平坦属性加成 = attack × 3.0 + defense × 2.0 + hp × 0.15 + speed × 1.0 + luck × 0.5 + critDamage × 0.5

百分比属性加成（递减收益）=
  + 递减计算(criticalRate, 0.50, 2500)  // 0-50%正常权重，50%以上减半
  + 递减计算(dodgeRate, 0.50, 2500)     // 0-50%正常权重，50%以上减半
  + 递减计算(accuracy, 1.20, 2000)      // 0-120%正常权重，120%以上减半
  + 递减计算(tenacity, 0.50, 1500)      // 0-50%正常权重，50%以上减半

递减计算公式：
if (属性值 <= 阈值) {
  战力 = (属性值 - 基础值) × 权重
} else {
  战力 = (阈值 - 基础值) × 权重 + (属性值 - 阈值) × 权重 × 0.5
}
```

**v2.3 重要更新**（2026-03-19）：
- ✅ 降低衍生属性系数（幸运/速度 → 百分比属性 降低50%）
- ✅ 降低百分比属性权重（所有百分比属性权重 降低50%）
- ✅ 使用递减收益（超过阈值后战力收益减半，实际效果不变）

### 战力配置

来源：[game.js:3-34](game.js#L3-L34)

| 配置项 | 值 | 说明 |
|--------|-----|------|
| `COMBAT_POWER_BASE` | 100 | 战力基数，可调整以放大数值 |
| `attack` 权重 | 3.0 | 攻击力权重 |
| `defense` 权重 | 2.0 | 防御力权重 |
| `hp` 权重 | 0.15 | 生命值权重 |
| `speed` 权重 | 1.0 | 速度权重 |
| `luck` 权重 | 0.5 | 幸运值权重 |
| `criticalRate` 权重 | 2500 | 暴击率权重（v2.3从5000降低）|
| `dodgeRate` 权重 | 2500 | 闪避率权重（v2.3从5000降低）|
| `accuracy` 权重 | 2000 | 命中率权重（v2.3从4000降低）|
| `tenacity` 权重 | 1500 | 韧性权重（v2.3从3000降低）|
| `critDamage` 权重 | 0.5 | 暴击伤害权重 |

**百分比属性基础值**：
- `criticalRate` 基础值：5%（低于5%不计入战力）
- `dodgeRate` 基础值：5%（低于5%不计入战力）
- `accuracy` 基础值：100%（低于100%不计入战力）
- `tenacity` 基础值：0%

### 战力计算方法

来源：[game.js:2418-2500](game.js#L2418-L2500)

1. **`calculateDiminishingValue(value, baseline, weightAbove, weightBelow)`** - 递减收益辅助函数
2. **`calculateCombatPower(stats)`** - 通用战力计算公式（使用递减收益）
3. **`calculatePlayerCombatPower()`** - 玩家总战力（基础 + 装备 + 境界加成）
4. **`calculateEquipmentCombatPower(item)`** - 单件装备战力（含精炼加成）
5. **`calculateEnemyCombatPower(enemyInfo)`** - 敌人战力

### 战力显示位置

| 位置 | 元素ID | 说明 |
|------|--------|------|
| 顶部导航栏 | `combat-power` | 玩家总战力 |
| 人物面板 | `combat-power-modal` | 玩家总战力（大字体） |
| 敌人信息面板 | `enemy-combat-power` | 敌人战力 |
| 装备tooltip | - | 单件装备战力 |
| 人物面板「背包」页 | `equip-bag-wearing-power` / 列表行 | 身上这件 vs 背包同部位每件的战力；**严格大于身上才 ▲**（v2.9，2026-12-21） |
| 背包右键菜单 | `context-compare` | 「身上：X 战力 N / 这件：Y 战力 M ▲」对比行（v2.9） |
| 获得装备弹窗 | `equipmentPrompts._card` | 当前 vs 新（v2.14 起已有） |

> 四处「这件 vs 身上」用的是**同一个** `calculateEquipmentCombatPower`，不会出现列表说更强、弹窗说更弱。

### 战力变化提示

来源：[game.js:2500-2520](game.js#L2500-L2520)

当战力发生变化时（升级、装备/卸下装备、精炼、刷新属性），会显示浮动提示：

- 屏幕中央显示 `⚔ 战力 +XX`（绿色）或 `⚔ 战力 -XX`（红色）
- 使用 `animate-bounce` 动画，1.5秒后淡出
- 同时在战斗日志中记录变化

### 战力数值参考（v2.3 更新）

| 阶段 | 预估战力 | 说明 |
|------|----------|------|
| 1级无装备 | ~350 | 仅基础属性 |
| 7级无装备 | ~352 | 基础属性成长 |
| 7级有装备 | ~4,200 | 装备提升约12倍 |
| 10级有装备 | ~5,000-8,000 | 基础装备 + 境界加成 |
| 满级满配 | ~10,000-15,000 | 顶级装备 + 满精炼 |

**调整建议**：若玩家反馈数值不够爽快，可调大 `COMBAT_POWER_BASE` 基数值。

### v2.3 战力平衡修改详解

**问题诊断**（萌萌存档7级）：
- 修改前战力：10,196
- 修改后战力：4,209（↓58.7%）
- 战力差距：20倍 → 8.4倍（合理范围）

**核心问题**：
1. ❌ 幸运/速度过高，衍生百分比属性爆炸
2. ❌ 百分比属性权重过高（占比90%）
3. ❌ 战力虚高，不能反映实际战斗力

**修改内容**：

**修改1：降低衍生公式系数**
来源：[game.js:2119-2125](game.js#L2119-L2125)

```javascript
// 幸运 → 暴击率: 0.001 → 0.0005 (降低50%)
criticalRate: ... + ((luck) * 0.0005)

// 速度 → 闪避率: 0.005 → 0.0025 (降低50%)
dodgeRate: ... + ((speed - 10) * 0.0025)

// 幸运 → 命中率: 0.002 → 0.001 (降低50%)
accuracy: ... + ((luck) * 0.001)
```

**效果**：
- 幸运117 → 暴击率加成：11.7% → 5.85%
- 速度119 → 闪避率加成：54.5% → 27.25%
- 幸运117 → 命中率加成：23.4% → 11.7%

**修改2：降低百分比属性权重**
来源：[game.js:19-24](game.js#L19-L24)

```javascript
// 所有百分比属性权重降低50%
criticalRate: 5000 → 2500
dodgeRate: 5000 → 2500
accuracy: 4000 → 2000
tenacity: 3000 → 1500
```

**修改3：战力计算使用递减收益**
来源：[game.js:2418-2499](game.js#L2418-L2499)

```javascript
// 超过阈值后，战力收益减半
暴击率/闪避率：0-50%正常，50%以上减半
命中率：0-120%正常，120%以上减半
韧性：0-50%正常，50%以上减半
```

**修改效果对比**：

| 属性 | 修改前 | 修改后 | 改善 |
|------|--------|--------|------|
| 暴击率 | 64.7% | 58.85% | ↓5.85% |
| 闪避率 | 79.5% | 47.25% | ↓32.25% ⭐ |
| 命中率 | 153.4% | 141.7% | ↓11.7% |
| **战力** | **10,196** | **4,209** | **↓58.7%** ⭐⭐ |
| **战力占比（百分比属性）** | **90.2%** | **76.2%** | ↓14% ✅ |

**战斗体验改善**：

| 场景 | 修改前 | 修改后 |
|------|--------|--------|
| 闪避率 | 79.5%（基本无敌）| 47.25%（有来有往）✅ |
| 敌人实际命中率 | 19.5% | 50.1% ✅ |
| 暴击率 | 64.7%（2/3攻击暴击）| 58.85%（约一半暴击）✅ |
| 战力差距（vs BOSS）| 20倍 | 8.4倍 ✅ |
| 装备提升倍数 | 6.8倍 | 12倍 ✅ |

**设计理念**：
1. ✅ 使用递减收益，不使用硬性上限
2. ✅ 保留后期成长空间
3. ✅ 鼓励均衡发展，避免单一属性堆叠
4. ✅ 战力能准确反映实际战斗力
5. ✅ 战斗有策略性，不再是碾压

## ⚔️ 战斗伤害计算

### 伤害公式（2026-12-20 平衡重构 §3.1）
来源：[`src/combat/CombatEngine.js::damage(atk, def)`](../../src/combat/CombatEngine.js)——玩家普攻 / 暴击、怪攻、技能（`ignoreDefense` → `def × (1 − ignore)`）、灵兽四处**唯一**入口

```javascript
// 攻防双方同一条公式（玩家打怪、怪打玩家、技能、灵兽）
damage = Math.max(1, Math.floor(atk * atk / (atk + DEFENSE_COEFFICIENT * def)))   // DEFENSE_COEFFICIENT = 2
```

**设计说明**：
- 双曲线：`def = 0` → 伤害 = atk；`def = atk` → atk / 3；`def → ∞` → 伤害 → 0 但恒 > 0。**无免疫**（旧公式玩家侧 `atk − def` 最低 1 = 打不动；怪侧 20% 保底 = 高防玩家的防御对怪毫无意义）
- 尺度不变：atk / def 同乘 k 伤害不变 → 玩家曲线和怪物曲线按比例放大时，刀数 / 损血比例全程稳定（`tests/combat/CombatEngine.test.js`「尺度不变性」）
- 减伤比例只看 `def / atk`：`def = atk × 0.5` → 减伤 33%；`def = atk` → 67%；`def = 2 atk` → 80%（无跳变，不像减法公式在 `def = atk` 处突变）
- 对比旧公式（`atk30 / def5`）：玩家侧旧 25 → 新 22；怪侧旧 `max(6, 25) = 25` → 新 22
- 高境界（T2010 玩家 atk 48735 / def 38730，天界普通怪三档，`scaleEnemy(row, 2010, 'normal', 池)`）：

  | 怪 | tier | 怪攻 | 怪防 | 怪→玩家 旧 | 怪→玩家 新 | 玩家→怪 旧 | 玩家→怪 新 |
  |---|---|---|---|---|---|---|---|
  | 天女 | 0.9 | 57019 | 17428 | 18289 | 24176 | 31307 | 28413 |
  | 云兽 | 1.0 | 63355 | 19365 | 24625 | 28504 | 29370 | 27154 |
  | 天将 | 1.1 | 69691 | 21301 | 30961 | 33005 | 27434 | 26003 |

  双曲线的要点不是「更疼 / 更轻」，而是**防御全程有意义且无断点**：减法公式在 `def ≥ atk` 时玩家侧跳到 1（免疫）、怪侧跳到 20% 保底（防御归零）；双曲线的减伤比例 `2·def/(atk+2·def)` 对 `def/atk` 单调、平滑。旧的 20% 保底设计初衷（v2.1「高防御玩家只掉 1 血」）是因为玩家和怪各用一条公式——现在双方同一条，不需要保底。损血契约（普通 ≤30% / 精英 ≤40% / BOSS ≤65%）由 `analyze_balance.js` 全图全章验证，不是靠公式直觉。

> 旧公式（v2.1，已废）：玩家 `max(1, atk − def)`；怪 `max(floor(atk × 0.2), atk − def)`。见「调整历史」v2.8。

### 命中率计算
来源：[combatlogic.js:36-37](combatlogic.js#L36-L37)

```javascript
// 命中判定
hitChance = Math.min(95, accuracy - dodge)
isHit = Math.random() * 100 < hitChance
```

**命中机制**：
- 基础命中: 玩家 accuracy - 敌人 dodge
- 上限: 95%（必定有5%闪避几率）
- 下限: 无限制（可能完全无法命中）

### 击败敌人后的恢复
来源：[combatlogic.js:448-455](combatlogic.js#L448-L455)

```javascript
// 击杀后恢复
hpRecoveryPercent = 0.35  // 35% 最大HP（v1.1）
hpRecovery = Math.floor(maxHp * hpRecoveryPercent)
energyRecovery = 15       // 固定15点灵力
```

**恢复机制**：
- HP恢复: 35% 最大HP（2024-03-07从20%提升）
- 灵力恢复: 固定15点
- 资源获得: 基于敌人等级和resourceMultiplier

---

## 💥 暴击伤害系统 (v2.3 新增)

来源：[game.js:2173-2200](game.js#L2173-L2200)

### 线性暴击倍率公式

暴击伤害不再是随机档位，而是根据 `critDamage` 属性线性增加倍率：

```javascript
// 暴击倍率 = 基础1.5倍 + (critDamage / 100)
multiplier = 1.5 + (critDamage / 100)

// 显示百分比加成
critPercent = Math.floor((multiplier - 1) * 100)
```

### critDamage 属性影响

每 100 点 `critDamage` 增加 1 倍暴击伤害（加成值封顶 150，见下）：

- 0 critDamage → 1.5x 倍率（+50% 伤害）
- 100 critDamage → 2.5x 倍率（+150% 伤害）
- 150 critDamage → 3.0x 倍率（+200% 伤害，**上限**）
- 200 critDamage → 仍为 3.0x（超出部分无效）

### 暴击伤害示例

假设基础伤害 100，不同 `critDamage` 下的暴击伤害：

| critDamage | 倍率 | 百分比加成 | 基础伤害100的暴击伤害 | 韧性30%减免后 |
|------------|------|----------|---------------------|--------------|
| 0 | 1.5x | +50% | 150 | 115 |
| 50 | 2.0x | +100% | 200 | 154 |
| 100 | 2.5x | +150% | 250 | 192 |
| 150 | 3.0x | +200% | 300 | 231 |
| 200 | 3.0x（封顶） | +200% | 300 | 231 |

### 暴伤封顶（2026-12）

暴击伤害加成封顶 **150**（倍率 ≤ 3.0），在 `STAT_CAPS.critDamage`、`applyStatCaps()` 与 `CombatEngine.rollCritDamage()` 三处同时生效。`CombatEngine.js` 里是内联的 `min(150, max(0, x))`（不依赖 `Progression.js` 的加载顺序），`src/core/Progression.js` 另有同名实现 `Progression.capCritDamage` / `MAX_CRIT_DAMAGE`，`tests/core/Progression.test.js` 守卫两份一致。原因是装备可无限堆叠暴伤，不封顶则后期数值失控。

### 战斗日志显示

玩家暴击时显示：
```
💥暴击！(+100%) 你对雪原狼造成了200点伤害！
```

敌人暴击时显示：
```
💥暴击！(+100%) 冰原熊！对你造成了180点伤害！ 韧性减免23%
```

### 设计理念

1. **线性成长**：暴击伤害随 `critDamage` 线性增长，收益稳定可预期
2. **属性直观**：每100点暴伤 = 1倍额外伤害，简单易懂
3. **明确目标**：玩家可以精确计算投资暴伤属性的收益
4. **平衡考虑**：基础1.5倍，需要100点暴伤才能达到2.5倍，成长适度；封顶 3.0 倍防止堆叠失控

---

## 🛡️ 韧性系统 (v2.3 新增)

来源：[combatlogic.js](combatlogic.js) 敌人暴击处理

### 韧性作用

韧性减少敌人对玩家造成的暴击伤害。

### 减免公式（递减设计）

```javascript
// 韧性 → 暴击伤害减免比例
reduction = tenacity / (tenacity + 1)

// 最终暴击倍率
finalMultiplier = critMultiplier × (1 - reduction)
```

### 韧性收益表

| 韧性 | 减免比例 | 边际收益 | 累计收益 |
|------|---------|---------|---------|
| 0.1 (10%) | 9.1% | +9.1% | 9.1% |
| 0.3 (30%) | 23.1% | +14.0% | 23.1% |
| 0.5 (50%) | 33.3% | +10.2% | 33.3% |
| 1.0 (100%) | 50.0% | +16.7% | 50.0% |
| 2.0 (200%) | 66.7% | +16.7% | 66.7% |
| 3.0 (300%) | 75.0% | +8.3% | 75.0% |
| ∞ | 100% | →0% | 100% |

### 设计特点

1. **永不溢出**：韧性永远不会"浪费"，收益持续存在
2. **收益递减**：堆得越高效率越低，自然形成软上限
3. **数学优雅**：简单的递减公式，易于理解
4. **锚点清晰**：韧性100%时减免50%，是个合理的参考点

### 实战效果示例

敌人终极暴击3.0x，玩家韧性不同时的伤害：

| 玩家韧性 | 减免比例 | 最终倍率 | 基础伤害100 |
|---------|---------|---------|------------|
| 0% | 0% | 3.0x | 300 |
| 30% | 23.1% | 2.3x | 231 |
| 50% | 33.3% | 2.0x | 200 |
| 100% | 50.0% | 1.5x | 150 |
| 200% | 66.7% | 1.0x | 100 |

---

## 📐 统一属性计算系统 (v2.3 新增)

来源：[game.js:2095-2169](game.js#L2095-L2169)

### 设计理念

玩家和敌人使用统一的属性计算方法，确保战斗逻辑一致性。

### 玩家属性计算 (getActualStats)

```javascript
// 基础属性
attack = base + equipment + realm
defense = base + equipment + realm
maxHp = base + equipment + realm

// 百分比属性（内部使用小数格式）
criticalRate = (base/100) + equipment + (luck × 0.001)
dodgeRate = (base/100) + equipment + max(0, (speed-10) × 0.005)
accuracy = (base/100) + equipment + (luck × 0.002)
tenacity = (base/100) + equipment
critDamage = base + equipment  // 整数值，影响暴击倍率
```

### 敌人属性计算 (getEnemyActualStats)

```javascript
// 敌人没有装备，只有基础属性
attack = base
defense = base

// 百分比属性同样受幸运和速度影响
criticalRate = (base/100) + (luck × 0.001)
dodgeRate = (base/100) + max(0, (speed-10) × 0.005)
accuracy = (base/100) + (luck × 0.002)
```

### 属性关联表

| 属性 | 来源 | 影响因素 | 受影响属性 |
|------|------|---------|-----------|
| luck | 基础+装备+境界 | - | 命中率、暴击率 |
| speed | 基础+装备+境界 | - | 闪避率 |
| critDamage | 基础+装备 | - | 暴击倍率 |
| tenacity | 基础+装备 | - | 暴击伤害减免 |

### 幸运的影响

- 每点幸运 → 命中率 +0.2% (luck × 0.002)
- 每点幸运 → 暴击率 +0.1% (luck × 0.001)

### 速度的影响

- 基础速度 10
- 速度超过10后，每点 → 闪避率 +0.5% ((speed-10) × 0.005)

### 模拟场景1：1级玩家 vs 1级雪原狼

**战斗属性**：
- 玩家：HP 100, Attack 10, Defense 5
- 雪原狼：HP 30, Attack 8, Defense 2

**伤害计算**：
- 玩家伤害: max(1, 10 - 2) = 8
- 敌人伤害: max(1, 8 - 5) = 3

**战斗回合**：
- 击杀雪原狼需要: ⌈30 / 8⌉ = 4回合
- 玩家受到伤害: 3 × 4 = 12 HP
- 战斗后恢复: 100 × 35% = 35 HP
- **净收益**: +23 HP ✅

### 模拟场景2：2级玩家 vs 2级雪原狼

**战斗属性**：
- 玩家：HP 120, Attack 13, Defense 7
- 雪原狼（新公式平均）：HP 45, Attack 10, Defense 3

**伤害计算**：
- 玩家伤害: max(1, 13 - 3) = 10
- 敌人伤害: max(1, 10 - 7) = 3

**战斗回合**：
- 击杀雪原狼需要: ⌈45 / 10⌉ = 5回合
- 玩家受到伤害: 3 × 5 = 15 HP
- 战斗后恢复: 120 × 35% = 42 HP
- **净收益**: +27 HP ✅

### 模拟场景3：2级玩家 vs 2级精英雪原狼

**战斗属性**：
- 玩家：HP 120, Attack 13, Defense 7
- 精英雪原狼（新公式平均）：HP 56, Attack 13, Defense 4

**伤害计算**：
- 玩家伤害: max(1, 13 - 4) = 9
- 敌人伤害: max(1, 13 - 7) = 6

**战斗回合**：
- 击杀精英雪原狼需要: ⌈56 / 9⌉ = 7回合
- 玩家受到伤害: 6 × 7 = 42 HP
- 战斗后恢复: 120 × 35% = 42 HP
- **净收益**: 0 HP ✅（正好恢复）

### 模拟场景4：3级玩家 vs 3级普通雪原狼

**战斗属性**：
- 玩家：HP 140, Attack 16, Defense 9
- 雪原狼（新公式平均）：HP 60, Attack 13, Defense 4

**伤害计算**：
- 玩家伤害: max(1, 16 - 4) = 12
- 敌人伤害: max(1, 13 - 9) = 4

**战斗回合**：
- 击杀雪原狼需要: ⌈60 / 12⌉ = 5回合
- 玩家受到伤害: 4 × 5 = 20 HP
- 战斗后恢复: 140 × 35% = 49 HP
- **净收益**: +29 HP ✅

---

## 🎲 随机性设计

### 随机源

| 路径 | 来源 | 可注入 |
|------|------|--------|
| 战斗判定（命中 / 暴击 / 行为 / 掉落）、装备生成 / 刷新 / 重铸 / 合成掷骰、每日任务抽取、洗牌 | `CombatEngine.rand()` → 静态 `CombatEngine.rng`（默认 `Math.random`） | ✅ `CombatEngine.rng = seededFn`；`CombatEngine.resetRng()` 复位 |
| 怪物属性浮动（`map.js` / `dungeon.js`）、精英判定、其它零散 | 直接 `Math.random()` | ❌（见 TODO） |

`CombatEngine.shuffle(arr)` 是均匀 Fisher–Yates（走 `rand()`），项目里**不要**再写 `arr.sort(() => Math.random() - 0.5)`——它有偏：6 个元素时首元素落到第 0 位的概率 28.6%、第二个只有 10.9%（期望各 16.7%）。2026-12-16 之前装备属性挑选（`equipment.js` ×2）、仙玉商店重铸、每日任务抽取都用的是这种有偏洗牌。

### 随机浮动机制

```javascript
const randomFactor = () => 0.85 + Math.random() * 0.3
// 范围: 0.85 ~ 1.15 (±15%)
```

**设计目的**：
1. **提高趣味性**: 同等级敌人略有差异
2. **增加策略性**: 需要根据实际敌人强度调整战术
3. **避免单调**: 每次战斗体验略有不同

**示例**：2级雪原狼的HP范围
- 最小值: ⌊45 × 0.85⌋ = 38
- 平均值: 45
- 最大值: ⌊45 × 1.15⌋ = 51

### 精英怪生成概率

```javascript
const isElite = Math.random() < 0.15  // 15%概率
```

**精英怪特点**：
- 属性加成: 1.25倍
- 经验加成: 1.25倍
- 资源加成: 1.25倍
- 名称前缀: "精英"

---

## 🔧 平衡性调整建议

### 调整方法论

1. **数据收集**
   - 记录玩家战斗日志
   - 统计玩家死亡率
   - 分析资源消耗速度

2. **模拟测试**
   - 使用本档提供的战斗模拟公式
   - 测试不同等级的战斗结果
   - 验证连续战斗可行性

3. **参数微调**
   - 敌人成长率（当前: HP 50%, Attack/Defense 30%）
   - 精英怪加成（当前: 1.25倍）
   - 击杀恢复比例（当前: 35%）

### 常见调整场景

#### 场景1：玩家死亡率过高

**症状**：玩家频繁死亡，体验受挫

**可能调整**：
```javascript
// 方案1：降低敌人成长率
- baseHp * 0.5  → baseHp * 0.4
- baseAttack * 0.3 → baseAttack * 0.25

// 方案2：提升击杀恢复
- hpRecoveryPercent = 0.35 → 0.45

// 方案3：降低精英怪加成
- eliteBonus = 1.25 → 1.15
```

#### 场景2：游戏过于简单

**症状**：玩家毫无压力，失去挑战

**可能调整**：
```javascript
// 方案1：提高敌人成长率
- baseHp * 0.5 → baseHp * 0.6
- baseAttack * 0.3 → baseAttack * 0.35

// 方案2：降低击杀恢复
- hpRecoveryPercent = 0.35 → 0.25

// 方案3：提高精英怪概率
- Math.random() < 0.15 → 0.20
```

#### 场景3：后期难度崩坏

**症状**：高等级敌人过强或过弱

**可能调整**：
```javascript
// 引入等级递减机制
const levelFactor = Math.min(1, 10 / level)  // 10级后成长减速
const hp = Math.floor((baseHp + (level - 1) * baseHp * 0.5 * levelFactor) * randomFactor())
```

---

## 📝 平衡性测试清单

### 基础测试项

- [ ] 1级玩家 vs 1级普通怪：损失 < 20% HP
- [ ] 2级玩家 vs 2级普通怪：损失 < 20% HP
- [ ] 3级玩家 vs 3级普通怪：损失 < 20% HP
- [ ] 1级玩家 vs 1级精英怪：损失 < 35% HP
- [ ] 2级玩家 vs 2级精英怪：损失 < 35% HP
- [ ] 连续战斗3个普通怪：不需额外回复
- [ ] 连续战斗2个精英怪：不需额外回复

### 极端情况测试

- [ ] 5级玩家 vs 1级怪：秒杀，零损伤
- [ ] 1级玩家 vs 5级怪：合理死亡
- [ ] 10级玩家 vs 10级怪：损失 15-25% HP
- [ ] 精英怪出现率：约15%
- [ ] 敌人属性浮动：±15%范围内

### 长期游戏测试

- [ ] 1-10级升级过程流畅
- [ ] 资源获取速度合理
- [ ] 装备掉落频率适中
- [ ] 经验值增长曲线平滑

---

## 📚 相关代码位置（2026-12 校正）

> 行号会漂移，以下为 2026-12-16 的位置；找公式时直接 grep 表达式更可靠。

### 玩家属性系统
- 初始属性：`game-metadata.js` → `player.initialStats`
- 升级成长 / 装备 / VIP / 境界加成叠加链：`game.js` 的 `levelUp` / `getActualStats()`、`vipSystem.js::applyBonuses()`

### 敌人属性系统
- 基础配置：`game-metadata.js` → `enemyTypes`（基础属性）、`mapEnemyMapping` / `mapEnemyZones`（各地图敌人池）
- 属性生成（线性成长，HP 50% / 攻防 30%）：`map.js::createEnemy`（grep `baseHp * 0.5`）与 `dungeon.js::generateDungeonEnemy`

### 战斗系统
- 伤害 / 命中 / 暴击 / 韧性公式：`src/combat/CombatEngine.js`（`calculatePlayerAttack` / `calculateEnemyAttack` / `rollCritDamage`）
- 暴伤封顶：`CombatEngine.rollCritDamage()` 内联 `min(150, max(0, x))`；常量定义在 `src/core/Progression.js`（`Progression.MAX_CRIT_DAMAGE` / `capCritDamage`），两份实现由 `tests/core/Progression.test.js` 守卫一致。突破石掉落区间同理（`Progression.breakthroughAmountRange` ↔ `CombatEngine.rollBreakthroughDrop` 内联）
- 技能伤害 / 击杀恢复 / 掉落：`combatlogic.js`（`useSkill` / `enemyDefeated`，仍为 inline 路径，见 [README 架构现状](../../README.md)）

### 装备生成与合成
- 属性公式（**唯一入口**）：`equipment.js::calculateStatsFromTemplate(template, statNames, level, rarity, varianceFn?, itemLevel = 1)`——掉落生成 / 刷新 / 重铸（仙玉商店）/ 合成四条路径全部经由它；百分比属性清单 `EquipmentSystem.PERCENTAGE_STATS`
  - 攻 / 防 / 血：`max(1, floor(base × rarityMultiplier × growth(itemLevel, 维) × variance))`，`growth = EnemyScaling.equipmentGrowth`（2026-12-20 平衡重构 §3.3，见本文档「平衡重构设计稿」）
  - 其它整数属性（speed / luck / maxEnergy）：`max(1, floor(base × rarityMultiplier × variance))`——小数值固定加成，不缩放
  - 百分比属性：`round3(base × pctMultiplier × pctFactor[realm] × variance)`
  - `level`（境界档 1~6）**不再是缩放因子**：只决定 `pctFactor` / 名字前缀池 / 合成匹配
- 装备对象字段：`level`（境界档）/ `realm`（0~5 = level − 1）/ `itemLevel`（掉落时玩家总等级 T，数值缩放用）/ `realmName`（快照）；显示用 `getRealmBadge(item)` → `{ idx, short, name, className }`、`getRealmName(item)`
- `itemLevel` 来源：掉落 / 商城宝箱 / 图鉴奖励 = 玩家当前总等级（`resolveItemLevel` 缺省回退 `game.calculateTotalLevel()`）；合成 = 三件材料 `itemLevel` 最大值；刷新 / 重铸 = 装备自己的 `itemLevel`（不按当前等级重算）
- 品质 → `statCount` / `multiplier` / `pctMultiplier`：`game-metadata.js` → `equipmentRarities`；境界 → `pctFactor` / 角标缩写 `short`：`realmConfig[i]`；前缀 / 后缀：`equipmentPrefixesByRealm` + 模板 `nameSuffixes[realm][...]`
- 随机源：`EquipmentSystem.rand()` → `CombatEngine.rand()`（静态可注入 PRNG）；洗牌 `CombatEngine.shuffle()`（均匀 Fisher–Yates）
- 合成：`game.js::performCraft`（成功率按品质查表 + 合成石 +20%，随机源 `CombatEngine.rand()`）；`getNextRarity` 固定升级路径。旧 `craftEquipment` / `checkCraftSuccess`（2026-12-16）、`generateCraftedEquipment` / `calculateCraftedEquipmentStats`（2026-12-20，无调用方的手抄公式副本）已删
- 存档迁移：`SaveMigration.migrateEquipmentFields(player, totalLevel, metadata, EnemyScaling)`——老装备补 `realm` / 等价 `itemLevel`、stats 重算取 `max(旧, 新)`，幂等
- 配置校验：`src/core/ConfigValidator.js` 规则 9（装备表）

---

## 🔍 调试与监控

### 控制台调试命令

```javascript
// 查看当前玩家属性
console.log('Player:', game.persistentState.player);

// 查看当前敌人属性
console.log('Enemy:', game.transientState.enemy);

// 模拟战斗伤害（2026-12-20 起双方同一条双曲线：CombatEngine.damage）
const playerDamage = CombatEngine.damage(game.persistentState.player.attack, game.transientState.enemy.defense);
const enemyDamage = CombatEngine.damage(game.transientState.enemy.attack, game.persistentState.player.defense);
console.log(`Player damage: ${playerDamage}, Enemy damage: ${enemyDamage}`);

// 刷新敌人分布（使用 map.js 的方法）
game.generateMiniMap();
```

### 平衡性监控指标

建议在开发环境中添加以下监控：

1. **战斗统计**
   - 平均战斗回合数
   - 玩家平均HP损失
   - 死亡率

2. **资源流动**
   - HP药水使用频率
   - 资源获取速度
   - 经验获取速度

3. **敌人分布**
   - 精英怪出现频率
   - 敌人属性分布
   - 掉落品质分布

---

## 📖 附录

### 属性缩写对照

| 缩写 | 全称 | 说明 |
|-----|------|------|
| HP | Health Points | 生命值 |
| Attack | Attack Power | 攻击力 |
| Defense | Defense Power | 防御力 |
| Speed | Speed | 速度 |
| Luck | Luck | 幸运值 |
| Energy | Energy | 灵力 |

### 成长曲线图表

玩家与敌人HP成长对比（雪原狼）：

```
HP
300 |                    Player
250 |                  *
200 |              *
150 |          *   │   Enemy (Old) ✗
100 |      *   │   *   │   *   │   *   │   ✗
 50 |  *   │   *   │   *   │   *   │   ✗   │
  0 |_________________________________________
      1   2   3   4   5   6   7   8   9  10  Level

HP
140 |                    Player
120 |                  *       Enemy (New) ✓
100 |              *       *
 80 |          *       *       *
 60 |      *       *       *
 40 |  *       *       *
  0 |_________________________________________
      1   2   3   4   5   6   7   8   9  10  Level
```


---

## 历史与迭代记录

2026-12-20~23 平衡重构全量设计稿、迭代历史、旧记录已移至 [archive/balance-重构全量与迭代历史.md](../archive/balance-重构全量与迭代历史.md)。现行公式只看本文 §一~§九。



---

