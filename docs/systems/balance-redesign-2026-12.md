# 平衡重构方案：等级 × 战力 × 怪物强度（2026-12-20 待 review）

> 状态：**提案，未写代码**。来源：玩家投诉「120 多级打不过 80 级的普通怪」。
> 全部数字由脚本复刻游戏公式算出（`.oc-tmp/balance-*.mjs`，不入库），可复现；表格数据直接取自脚本输出，未手算。
> review 通过后按 `docs/开发流程.md` 走 TDD + 文档同 commit；设计有改动先改本文档。

---

## 0. 一句话结论

**不是某个系数偏了，是三条曲线不在同一个尺度上**，再叠加一个**会归零的减法伤害公式**：

| 层 | 现状 | 问题 |
|---|---|---|
| 怪物成长 | `base × (1 + 0.5·(L−1))`：**百分比线性** | 每个种族一个 base，104 个种族 = 104 条斜率不同的直线；同 Lv 下最强/最弱种族攻差 **7 倍**、防差 **10 倍**、血差 **40 倍** |
| 玩家成长 | **绝对值线性**（每级 +3/2/20 武者 → +25/15/200 化神）+ 突破跳变 | 装备只按**境界**缩放（`base × (realm+1) × rarity`，1~6 倍），满级彩装 +10 才 **+486 攻**，占裸身 1% |
| 伤害公式 | 玩家打怪 `max(1, atk − def)`；怪打玩家 `max(atk×0.2, atk − def)` | **防御 ≥ 攻击 → 伤害 = 1（免疫）**；怪侧有 20% 保底而**玩家侧没有** → 公式本身偏向怪物 |

三个问题相乘，结果就是「等级和战力完全对不上」：战力 1.98 倍（T120 vs 海妖 Lv80）却打不过；而武者段（T1~210）同级普通怪本来就已经是五五开。

---

## 1. 诊断（全部可复现）

### 1.1 投诉现场复现

玩家 T120（武者七 Lv15，裸装 atk 349 / def 231 / hp 2360）在「珊瑚龙宫」（`level: [71,90]`）打海妖 Lv80（`baseHp 120 / baseAttack 25 / baseDefense 11`）：

| | 旧公式 | 每击伤害 | 结果 |
|---|---|---|---|
| T120 打海妖 Lv80 | atk 349 − def **271** | 78 | 海妖 4860 血 → **63 刀**；海妖每击 max(617×0.2, 617−231) = 386，玩家 2360 血 → **7 刀死**。**玩家必死** |
| T80 打海妖 Lv80 | atk 243 − def 271 | **1** | 4860 刀 = 实质免疫 |

旧公式下「120 级打不过 80 级怪」的根因：**海妖 baseDefense 11 是山精的 2.2 倍，L80 防 = base × 24 = 271 > 玩家 atk 243~349**。怪按百分比成长，玩家按绝对值成长——怪防在 L80 就到了玩家攻击的 79%，而玩家要再练 40 级才能反超。

### 1.2 全图扫描（旧公式，标准玩家 = 同级裸装，无装备/VIP/技能）

| 章节 | Lv | 玩家 atk/def/hp | 普通怪 atk/def/hp | 结果 |
|---|---|---|---|---|
| 雪原入口 | 6 | 25/15/200 | 17/5/98 雪原狼 | 5 刀 / 被 3 刀杀 — **负** |
| 冰封瀑布 | 16 | 55/35/400 | 60/22/408 冰原熊 | 12 刀 / 被 3 刀杀 — **负** |
| 渔村小船 | 41 | 130/85/900 | 208/78/1575 鱼精 | 32 刀 / 被 7 刀杀 — **负** |
| 珊瑚龙宫 | 81 | 250/165/1700 | 625/275/4920 海妖 | **玩家伤害 1**，4645 刀 |
| 小桥花香 | 111 | 340/231/3400 | 1020/…/… 花妖 | 怪 3 刀秒人 |
| 石桥柳岸 | 269 | 1100/821/1.4w | …/1139/… 水仙 | **玩家伤害 1** |

全图 30 章，**标准玩家在 1/3 的章节普通怪都打不动**。这就是「等级和战力不匹配」的真实规模。

### 1.3 同 Lv 玩家 vs 怪（山精 = 中位种族，脚本 `balance-curves.mjs` 输出；玩家曲线 = `EnemyScaling.standardPlayerStats`，已与 game.js 逐点交叉验证）

| Lv | 玩家 atk / 怪 atk | 玩家 def / 怪 def | 玩家 hp / 怪 hp | 境界 |
|---|---|---|---|---|
| 1 | 10 / 12 = 0.83 | 5 / 5 = 1.00 | 100 / 48 = 2.08 | 武者 |
| 20 | 64 / 80 = 0.80 | 41 / 33 = 1.24 | 460 / 504 = 0.91 | 武者 |
| 80 | 243 / 296 = 0.82 | 159 / 123 = 1.29 | 1660 / 1944 = 0.85 | 武者 |
| 120 | 349 / 440 = 0.79 | 231 / 183 = 1.26 | 2360 / 2904 = 0.81 | 武者 |
| 300 | 981 / 1088 = 0.90 | 693 / 453 = 1.53 | 6980 / 7224 = 0.97 | 炼气 7 |
| 800 | 5965 / 2888 = 2.07 | 4454 / 1203 = 3.70 | 5.0w / 1.9w = 2.63 | 金丹 6 |
| 2010 | 4.9w / 7208 = 6.8 | 3.9w / 3003 = 12.9 | 43.3w / 4.8w = 9.0 | 化神 10 |

武者段（T1~210）全程：玩家攻比怪低 ~20%，怪血比玩家多——**同级普通怪五五开**；炼气起玩家靠突破 bonus 反超，T2010 玩家是怪的 6.8 倍——**碾压**。两个极端都不对，而且中间没有过渡。

> 2026-12-20 修正：早先版本的表和 `balance-v3.mjs` 模型把玩家每级增量算成「当前境界增量 × (T−1)」（T2010 → 72260），是错的。真实曲线：升级次数 = (T−1) − 突破次数（阶段突破 currentLevel 归 1、不加属性），每次加「当时境界」的增量，再加 `calculateRealmBonus`。T2010 = 48735/38730/433350。修正后的验证脚本 `balance-v4.mjs` 直接调用 `EnemyScaling.standardPlayerStats`，结果见 §3.2。

### 1.4 伤害公式的两个硬伤（`src/combat/CombatEngine.js`）

- L71 玩家打怪 `max(1, atk − def)`：def ≥ atk 时永远 1 点 → **免疫**。
- L133 怪打玩家 `max(atk×0.2, atk − def)`：怪侧有 20% 保底 → **堆防御对怪永远无效超过 80%**，而玩家没有对应保底。同一张地图里，怪对玩家「永远打得动」，玩家对怪「可能完全打不动」。

### 1.5 现有战力公式本身没问题，但输入失真

`calculateCombatPower` = `atk×3 + def×2 + hp×0.15 + speed×1 + luck×0.5`（+ 百分比属性）。公式是合理的线性加权；战力 1.98 倍却打不过，是因为输入的怪防 271 已经 ≥ 玩家攻——减法公式下「战力高」和「打得动」脱钩。**修好成长曲线和伤害公式后，战力公式不用动。**

---

## 2. 设计目标（skill 平衡铁律：先定基线）

| 对手 | 击杀回合 | 玩家损血 | 说明 |
|---|---|---|---|
| 普通怪（同级、裸装标准玩家） | **3~4 刀** | **15~25%** | 可连续打 3~4 只不用回城（击杀回血 35% |
| 精英怪 | **6~8 刀** | **25~35%** | 打 2 只要回一次 |
| BOSS | **15+ 刀** | **55~65%** | 单挑险胜，带药/装备才稳 |
| 越级 | 每差 10 级 → 回合数 +1 档、损血 +10% | | +30 级普通怪 ≈ 同级精英 |
| 降级 | −20 级以内 2~3 刀、损血 <15% | | 回旧图有碾压感，但不至于 1 刀秒（经验另有衰减） |

---

## 3. 方案（三层各自独立，可分批落地）

### 3.1 伤害公式：改成尺度无关的比值形式（必做，最高优先级）

```
伤害 = atk² / (atk + K·def)        K = 2
```

- 分子分母同次 → **atk/def 同比放大时回合数不变**（Lv1 和 Lv2010 一个手感）。
- def = atk 时减伤 33%；def = 2·atk 时减伤 50%；**永远不会免疫**，也永远有防御收益（边际递减）。
- 玩家侧和怪侧**用同一个公式**，删掉怪侧的 20% 保底和玩家侧的 `max(1, …)`（公式天然 > 0）。
- 暴击：`伤害 × 暴击倍率`（现行乘法不变）。技能：`baseSkillDamage = dmg(atk × damageMultiplier, def)`，`ignoreDefense` 改为 `def × (1 − ignoreDefense)`。灵兽 L1511：`dmg(pet.attack, enemy.defense × 0.5)`。

**验证（`balance-v3.mjs`，K=2）**：反推系数跨等级漂移 < 15%（普通怪 hp 系数 0.26→0.22、atk 系数 1.25→1.44，全程两组常数即可），对比 v2 的「带常数减伤公式」在 T≥800 全部触底。

### 3.2 怪物成长：以「同级标准玩家」为尺，种族差异用 tier 表达（必做）

```
标准玩家 P(T) = { atk(T), def(T), hp(T) }    ← 复用现行玩家成长曲线（不动玩家数字）
怪(L) = P(L) × 系数[kind] × tier[race]
```

| kind | hp | atk | def | 设计意图 |
|---|---|---|---|---|
| 普通 | **0.25** | **1.3** | **0.5** | 怪攻高、血少、防低 → 3~4 刀杀，但每击疼 |
| 精英 | **0.5** | **0.9** | **0.8** | 血厚一倍、攻反而低一点 → 拉长战斗 |
| BOSS | **0.95** | **0.75** | **1.0** | 血 = 玩家血、防 = 玩家防 → 15+ 刀 |

- 玩家先手：普通 3 刀杀 → 吃 2 击，损 19%；精英 7 刀 → 吃 6 击，损 32%；BOSS 15 刀 → 损 56%（T120，mid 种族）。
- `tier[race]`：种族三档 **0.9 / 1.0 / 1.1**，按 `baseAttack` 在**当前地图的种族池**里三等分（`enemyTypes[].tier` 可显式覆盖）。
  - 为什么是地图池不是全局：`baseAttack` 本质是「地图进度」的编码（山峰 7~18、天界 34~67），全局分位会让山峰全是 weak、天界全是 strong——把章节 `level` 区间已经承担的难度差再叠一层（实测：天界 strong 普通 5 刀损 37%、BOSS 25 刀损 94%）。
  - 为什么 ±10% 不是 ±15%：tier 同时乘 hp / atk / def，伤害公式对 def 非线性 → ±15% 时 strong BOSS 损血 63~86%、weak BOSS 30~38%，一档顶半个 kind。
  - 主线 BOSS 没有地图上下文 → `EnemyScaling.poolFor()` 按名字找它所属的图；副本按该副本的 `enemy_types` 池。
- `baseHp / baseAttack / baseDefense` 字段**保留但不再参与计算**（只作图鉴展示），避免一次性删 104 行配置。
- 验证（`analyze_balance.js`，真实玩家曲线，10 图 × 3 章 × 首/中/尾三采样，603 格）：

  | 档 | 普通 | 精英 | BOSS |
  |---|---|---|---|
  | weak（0.9） | 3~4 刀 / 损 13~19% | 6~8 刀 / 21~27% | 13~17 刀 / 32~42% |
  | **mid（1.0，契约）** | **3~4 刀 / 18~26%** | **7~11 刀 / 32~37%** | **15~22 刀 / 56~60%** |
  | strong（1.1） | 4~5 刀 / 26~35% | 9~12 刀 / 46~50% | 18~26 刀 / 77~81% |

  - **同档内漂移 ≤ 10%**（Lv1 → Lv2010）：这是「怪 = 玩家 × 系数」结构的直接收益——旧模型里反推系数漂移 15% 的问题不存在了。
  - 投诉现场：海妖 Lv80 从 `hp 4860 / atk 617 / def 271` 变成 `hp 3xx / atk 3xx / def 7x`（beach 池里 mid 档）；T80 玩家 3 刀 / 损 19%。
  - 越级：武者段 +10 级普通怪损 39%，+20 级 66%，+30 级 100%（7 刀全挨打）；T600+ 每级增量占比小，+30 级只多损 2%。
  - 战力比（怪 / 玩家，现行 `calculateCombatPower` 公式）：普通 0.84~0.90，精英 0.77~0.80，BOSS 0.81~0.86，全程稳定。
- speed / luck 不随等级涨：旧公式 `speed = base × (1 + 0.2(L−1))` → L100 闪避 `dodgeRate = (speed−10)×0.0025` 早就顶到上限；新值 = 种族 `baseSpeed`、luck 1。
- 副本：同一标尺，kind 系数 + 难度倍率（简单 0.8 / 普通 1 / 困难 1.5，三维同乘）；旧的 `typeMod`（精英 ×2.5 / BOSS ×5）删除——再乘 5 会出 6 倍攻的 BOSS。
- 单测守卫（`tests/combat/EnemyScaling.test.js`）：`standardPlayerStats` 与真实 `game.js` 升级流程逐点一致（21 个 T 值覆盖所有境界边界）；`realmBonus` 表 / 初始属性两处一致；全程刀数 / 损血契约；每张图都有三档。

### 3.3 装备：境界可见 + 数据层拆分 + 按等级缩放（与 3.1/3.2 同一 commit，用户 2026-12-20 定）

#### 问题 A：玩家看不出装备是什么境界

`item.realmName` 已经存了（`generateEquipment` L1525），但只在三个隐蔽处显示：获得弹窗（`game.js` L5013）、装备详情面板（`equipment.js` L875）、背包 tooltip（`game.js` L7574，标签还写成「等级」）。玩家看得最多的两个地方——**背包格子（L7548）和装备栏槽位（`equipment.js` L619/686）只有图标 + 名字**。

唯一能「猜」的线索是名字前缀，但前缀是 `equipmentPrefixesByRealm[境界][品质]` 交叉的：`青铜` 在武者是彩装、在炼气是白装——**同一个词两个境界**，无法反推。

#### 问题 B：`item.level` 一个字段三种含义

```js
level = realm.currentRealm + 1   // 所有生成入口（掉落 L120 / 商城 jadeShop L158 / 图鉴奖励 collectionSystem L327 / 合成 L5948 / 刷新 L981）
```
| 用法 | 位置 | 对不对 |
|---|---|---|
| 缩放因子 `base × level × rarity` | `calculateStatsFromTemplate` L88 | 数值上只有 1~6 倍：满级彩武（base 5）+135 攻 = 裸身 48735 的 0.3%；T120 紫武 +33 攻 = 裸身 349 的 9.5%——装备形同虚设（旧文档写的「+486 / +200」是心算，base 当成了 10） |
| 当玩家等级过滤 `item.level <= calculateTotalLevel()` | `game.js` L6512、`equipment.js` L1406 | **死的**：1~6 和 1~2010 比，永远 true |
| 境界档（合成要求相同） | `game.js` L6052 / L5882 | 对的 |

#### 方案

**数据层**：拆成两个语义清晰的字段，`item.level` 保留为境界档（向后兼容、合成/图鉴/名字全不用动）：
- `item.level`：1~6，境界档（不变；**不再是缩放因子**）
- `item.realm`：0~5，= `level − 1`（新增，方便比较）
- `item.itemLevel`：掉落时的玩家总等级 T（新增，用于缩放）
- 缩放：攻 / 防 / 血 `= floor(base × rarityMultiplier × growth(itemLevel, 维))`，其中

  ```
  growth(T, 维) = 1 + (standardPlayerStats(T)[维] / PLAYER_INITIAL[维] − 1) × EQUIP_GROWTH_SHARE      // EQUIP_GROWTH_SHARE = 0.08
  ```

  实现在 `EnemyScaling.equipmentGrowth`（和玩家曲线 `standardPlayerStats` 住一起），`EquipmentSystem.growthMultiplier` 只是转发。T=1 → growth=1 → **与旧公式 `base × level(=1) × rarity` 数值完全一致**（新手装备不变、迁移有锚点）。其它整数属性（speed / luck / maxEnergy）不缩放（小数值固定加成，按攻的倍率放大到 T2010 没意义）；百分比属性不变（已有 `pctFactor` 按境界缩）。
- **为什么是跟玩家曲线而不是线性**（设计过程，脚本 `.oc-tmp/equip-scale*.mjs` / `equip-check.mjs`，真实模板 + 真实玩家曲线）：
  - 线性 `(1 + 0.02 × T)`：T120 紫武 +200 攻 = 裸身 57%——**一件装备比人强**；T2010 彩武 +6.7k 只有 14%——占比全程从 57% 掉到 14%，前重后轻。（初稿文档里的这组数是心算的，weapon 模板 base 是 5 不是 10，真实线性只有 11% / 1%。）
  - `growth × ε`：占比 ≈ `C × (0.92 / G + 0.08)`，C = base×mult/初始攻，G = 玩家攻成长倍率——**有界且不稀释**。真实数据（紫武，base 5 × 2.2）：

    | T | 玩家攻 | G | growth | 紫武攻 | 占裸身 | 白武占比 | 彩武占比 |
    |---|---|---|---|---|---|---|---|
    | 1 | 10 | 1.0 | 1.00 | 11 | 110% | 50% | 220% |
    | 10 | 37 | 3.7 | 1.22 | 13 | 35% | 16% | 73% |
    | 30 | 91 | 9.1 | 1.65 | 18 | 20% | 8.8% | 41% |
    | 80 | 232 | 23.2 | 2.78 | 30 | 12.9% | 5.6% | 27% |
    | 120 | 349 | 34.9 | 3.71 | 40 | 11.5% | 5.2% | 24% |
    | 210 | 610 | 61.0 | 5.80 | 63 | 10.3% | 4.8% | 21% |
    | 631 | 3065 | 306.5 | 25.4 | 279 | 9.1% | 4.1% | 19% |
    | 2010 | 48735 | 4873.5 | 390.8 | 4298 | 8.8% | 4.0% | 18% |

    T1~T10 装备占裸身 35%~220% 是**模板 base = 初始攻一半**的既有行为（旧公式 T1 紫 11 攻 = 110%，没变），不在本次范围。T80 起紫武稳定在 9%~13%，旧公式 T2010 彩武是 0.14%。
  - ε 的选择：0.05 装备感知偏弱；0.1 彩装在 T10 一刀秒普通怪。0.08（`.oc-tmp/equip-boss.mjs`，新伤害公式 + 新怪物缩放，mid 档，全套按 statCount 期望）：全套紫 vs 同级 BOSS 损 **28~39%**（裸装 56~57%）、全套彩 **9~23%**——「重要但非主导」。
- 所有生成入口的 `itemLevel`：掉落 / 商城宝箱 / 图鉴奖励 = 玩家当前总等级（`resolveItemLevel` 缺省回退 `game.calculateTotalLevel()`；图鉴奖励不按境界起点——否则高境界玩家领奖拿到低等级数值）。合成升品质：三件材料 `itemLevel` 最大值。刷新 / 重铸：**保留装备自己的 `itemLevel`**（重铸一件 T500 老装备不等于按 T2010 重新掉落）。
- 删掉 L6512 / L1406 的死过滤（它唯一的实际作用是顺带挡掉没有 `level` 的消耗品，改为显式 `type !== 'consumable'`）。`showEquipMenu` 描述用 `getRealmName(item)`。
- 删除两份无调用方的手抄公式：`EquipmentSystem.calculateEquipmentStats`、`game.js::generateCraftedEquipment + calculateCraftedEquipmentStats`（唯一入口 = `equipmentSystem.generateEquipment` / `calculateStatsFromTemplate`）。

**显示层**：
- 背包格子 + 装备栏槽位：右上角境界角标（`武 / 炼 / 筑 / 丹 / 婴 / 神`），class `q-realm-badge q-realm-0~5`（圆角小方块 + 递进色阶，和品质的描边色在维度上错开）。单字缩写来自 `realmConfig[].short`（新增字段，配置驱动）。
- tooltip / 详情 / 获得弹窗：「等级: 武者」→「**境界：** 武者」。
- 装备菜单（L6523）：`等级: 1` → `武者`。
- 纯函数 `equipmentSystem.getRealmBadge(item)` → `{ idx, short, name, className }`，所有显示点共用；`renderRealmBadge(container, item)` 是唯一碰 DOM 的地方（放 / 更新 / 移除）。`getRealmName(item)`：`realmName` 快照 → `realmConfig` → `Lv.N`。

**存档迁移**（`SaveMigration.migrateEquipmentFields(player, totalLevel, metadata, EnemyScaling)`，幂等、每次加载）：
- **调用时机（2026-12-20 实机修正）**：`loadGame` 第二遍、`fetchGameMetadata` 之后、`initializeNewPlayer` 之后——`game.js::_migrateEquipmentFields()`。`_normalizePlayerInventory`（`loadGame` 第一遍，metadata 未到）只在 `metadata?.realmConfig` 存在时才调迁移。原因：`totalLevel` 要准确（`itemLevel` 只升不降，拿近似值会把错值固化），且新号的 `player.realm` 在 `initializeNewPlayer` 才补齐。第一版把调用放在第一遍 → `calculateTotalLevel` 取 `this.metadata.realmConfig` 抛 TypeError → **全员登录即被踢回 login.html**（禁忌 #12）。
- `item.realm` 缺失 → `level − 1`（钳 0~5）
- `item.itemLevel` 缺失 → 旧装备按旧公式反推等价 T：`growth` 单调 → 二分找 T 使 `growth(T, attack) ≈ level`，钳到 `[1, totalLevel]`。真实等价 T：**level 1~6 → 1 / 46 / 89 / 133 / 176 / 217**（≈ 43 × (level−1) + 1）。
- `stats` 按新公式重算，攻防血取 `max(旧, 新)`——**只升不降**（旧存档可能被 GM / 旧 bug 给了超大数值，迁移不能削）；其它属性 / `refineLevel` / 百分比属性原值不动。
- 残缺条目（无 level / 无 stats）→ realm 0 + itemLevel 1，不重算。
- **玩家感知**：老装备数值不变（只升不降），但化神玩家一件旧 level 6 装备只有 T217 的数值（紫武 66 攻 vs 新掉落 ~4300）——需要重新打装备。这是有意的：给高境界玩家一个重新获取装备的理由；角标让「这件是哪个境界」一眼可见。

### 3.4 战力公式：不动

输入修好后，普通/精英/BOSS 战力自然落在玩家的 0.85 / 0.76 / 0.82 倍（脚本验证全程稳定），和小地图红黄绿阈值（`ep > pp×1.5` 红 / `> pp` 黄）语义一致。

---

## 4. 改动面（实施清单——2026-12-20 已按此落地）

| 文件 | 改动 | 测试 |
|---|---|---|
| `src/combat/CombatEngine.js` | 新增 `DEFENSE_COEFFICIENT = 2` + `damage(atk, def)`；玩家普攻/暴击、怪攻、技能（`ignoreDefense` → `def × (1−ignore)`）、灵兽四处改为走它；删怪侧 20% 保底 | `tests/combat/CombatEngine.test.js` +15：不免疫、减伤比例表、尺度不变性、区分减法公式（无跳变）、四个接入点 |
| `src/combat/EnemyScaling.js`（新） | `KIND_COEFFICIENTS` / `RACE_TIERS` / `standardPlayerStats(T, realmConfig)`（复刻玩家曲线）/ `locate` / `raceTier(type, pool)`（池内三等分）/ `poolFor` / `scaleEnemy`；`index.html` 在 `CombatEngine` 之后、`game.js` 之前加载 | `tests/combat/EnemyScaling.test.js`（新，52 用例）：系数快照、玩家曲线绝对值 + **与真实 game.js 升级流程 21 点交叉验证**、两处一致守卫、分档规则、每图三档、全程契约 |
| `map.js::createEnemy` L946-959 | `window.EnemyScaling.scaleEnemy(种族, L, kind, 本地图池, realmConfig)`；speed/luck 不再随级涨 | `tests/map/map.test.js` +6：属性 = scaleEnemy、投诉现场、kind 系数关系、speed/luck 固定、地图池分档、quest BOSS |
| `map.js::forceSpawnQuestBoss` | 同上，池 = `poolFor(种族, mapEnemyMapping, enemyTypes)` | 同上 |
| `dungeon.js::generateDungeonEnemy` | `scaleEnemy(row, L, type, 副本 enemy_types 池, realmConfig) × difficultyMod`；**删 `typeMod`**；加第 3 参 `poolNames`（两个调用方传 `dungeon.enemy_types`） | `tests/dungeon/dungeon.test.js` L172/186/229 三条改为新语义（含「查不到也不落默认值」） |
| `game-metadata.js` | **不改**（`enemyTypes[].tier` 可选字段，不配就按池分位） | — |
| `analyze_balance.js` | 重写：import metadata + 真实 EnemyScaling，按图 × 章 × 段 × 种族输出刀数/损血，`--player T` / `--json` | — |
| `game.js` | L6512 死过滤删除（保留 `type !== 'consumable'`），描述用 `getRealmName`；合成传三件材料 `itemLevel` 最大值；获得弹窗 / 背包格子 / tooltip 带境界；`_normalizePlayerInventory` 有 `realmConfig` 才调 `migrateEquipmentFields`，`_migrateEquipmentFields()` 在 `loadGame` 第二遍（`initializeNewPlayer` 之后）补调（见 §3.3 调用时机）；**删 `generateCraftedEquipment` + `calculateCraftedEquipmentStats`**（无调用方的手抄公式） | `tests/equipment/equipment.test.js`（源码断言 + 行为）、`tests/game.test.js`（时序契约） |
| `equipment.js` | `calculateStatsFromTemplate(…, itemLevel = 1)` 第 6 参：攻防血 `floor(base × mult × growth)`，`speed/luck/maxEnergy` 不缩放；`generateEquipment(type, level, rarity, itemLevel)` 第 4 参 + `resolveItemLevel`（缺省 / 非法 → `calculateTotalLevel()` → 1）+ 新字段 `realm` / `itemLevel`；`getRealmBadge` / `getRealmName` 纯函数；`renderRealmBadge` 唯一碰 DOM；刷新保留 `item.itemLevel`；L1406 死过滤删除；**删 `calculateEquipmentStats`**（无调用方的手抄公式） | `tests/equipment/equipment.test.js` +32：缩放数值 / T1 锚点 / 占比有界 / 字段 / 角标行为（DOM stub）/ 刷新保留 / 源码守卫 |
| `src/combat/EnemyScaling.js` | 新增 `equipmentGrowth(T, 维, realmConfig)` + `EQUIP_GROWTH_SHARE = 0.08`（玩家曲线知识的唯一归宿） | 同上（4 组反向验证：缩放 6 红 / 字段 6 红 / 迁移 3 红 / ε 5 红） |
| `src/core/SaveMigration.js` | 新增 `migrateEquipmentFields(player, totalLevel, metadata, EnemyScaling)`：补 `realm` / 等价 T（二分）/ 重算 stats 取 max，幂等 | `tests/equipment/equipment.test.js` 7 条：等价 T / 钳 / 幂等 / 只升不降 / 残缺条目 / game.js 调用 |
| `jadeShop.js::reforgeEquipment` | 传 `equipment.itemLevel`（重铸不按当前等级重算）；无 itemLevel 的老装备顺手补 `itemLevel` / `realm` | `tests/shop/jadeShop.test.js` +1（反向验证 1 红） |
| `jadeShop.js::generateEquipmentBox` / `collectionSystem.js` L327 | 不传 → `resolveItemLevel` 缺省玩家当前等级（图鉴奖励不按境界起点） | 现有测试 |
| `game-metadata.js` | `realmConfig[].short`（`武/炼/筑/丹/婴/神`，UI 角标用；`getRealmBadge` 对没写 short 的配置回退规则推导） | `equipment.test.js`（short 优先 + 回退） |
| `index.html` | `.q-realm-badge` + `.q-realm-0~5` CSS（覆盖 `.q-slot > span`；`.q-item > .q-realm-badge` 贴格内） | 源码断言 |
| 测试基建 | `tests/utils/loadRealGame.js` 默认加载 `EnemyScaling.js`；`map.test.js` / `mapChapter.test.js` 沙箱注入 `window.EnemyScaling` | — |
| 文档 | `docs/systems/balance.md` §平衡目标 + 公式；`CHANGELOG.md`；`docs/ui/design.md`（角标）；`docs/TESTING.md` 经验 | — |

**不动的**：玩家成长曲线（`realmBonus` / `realmConfig.stages.bonus`）、经验曲线、`rollEnemyLevel`（软上限 +5）、`calculateCombatPower`、VIP/技能/灵兽加成、`item.level` 的含义（仍是境界档）。

---

## 5. 老存档迁移

- **玩家属性**：不动（玩家曲线不改）→ 无迁移。
- **场景里的怪**：`transientState.sceneMonsters` 不持久化（刷新即重生成）→ 无迁移。
- **装备**：`SaveMigration.migrateEquipmentFields`（§3.3），幂等、每次加载；老装备按等价 T（二分，level 1~6 → T 1/46/89/133/176/217）补 `itemLevel` + 重算 stats 取 max，只升不降。**老装备数值不变但相对新掉落变弱**（化神玩家的旧 level 6 只有 T217 数值）——有意为之，CHANGELOG 说明。
- **战力数字**：玩家战力不变（老装备）；怪的战力会变（因为怪数值变了），排行榜/截图对比会有差异——在 CHANGELOG 说明。

---

## 6. 风险与回滚

| 风险 | 等级 | 对策 |
|---|---|---|
| 玩家觉得怪「变弱了」（原来打不动的现在能打） | 低 | 这正是目的；精英/BOSS 系数保证仍有挑战 |
| 越级打怪变得太容易（软上限 +5 之外） | 中 | §2 越级目标：+30 级 ≈ 精英；上线后看 `logs/` 死亡率 |
| 技能 `ignoreDefense` 语义变化 | 中 | 改为乘法减防（`def × (1 − ignore)`），效果更直观；测试锁定 |
| 3.3 装备重算影响已在用装备 | 中 | 老装备 stats 只升不降（`max(旧, 新)`），玩家数值不会变低；但相对新掉落变弱——角标 + CHANGELOG 说明，高境界玩家重新打装备是预期行为 |
| `wind_demon` 等死配置 | 无 | 不参与 tier 映射，沿用 TODO 删除计划 |

---

## 7. 自评（skill 三轮 severity 分级）

**Round 1 — Critical**
- ✅ 「玩家侧无保底 → 免疫」：3.1 公式天然 > 0，消除。
- ✅ 「104 条斜率」：3.2 统一到标准玩家曲线 + 3 档 tier，消除。

**Round 2 — Major**
- ⚠️ 精英 atk 系数 0.9 < 普通 1.3：「精英攻比普通低」反直觉。**保留**——精英的价值在血厚（战斗长、总伤高），不在每击更疼；UI 上精英的威胁色由战力决定，战力仍然更高（hp 权重）。若要精英更凶，调 atk 到 1.1。
- ⚠️ strong 档 BOSS 损 77~81%（契约 65%）：**接受**。strong = 「这张图里最强的种族」，它的 BOSS 裸装打就该掉八成血、带装备/药才稳。再往下压 tier（±5%）三档就没区别了。
- ⚠️ 武者段越级 +30 级普通怪 = 100% 损（7 刀全挨打）：**接受**，这是「真的打不过」而不是旧的「打 1 点」。高境界（T600+）每级增量占比小，越级惩罚自然变弱——若要全程一致的越级惩罚，需把怪的 L 映射改为「相对玩家 T 的比例」而非绝对等级，留待后续。
- ⚠️ 实施中发现并修正的两个设计错误（原稿 → 实施）：
  - 玩家曲线模型 `playerAt` 把「当前境界增量 × (T−1)」当真实曲线（T2010 → 72260），实际分段累加 + 突破归 1 不加属性（T2010 = 48735）。`EnemyScaling.standardPlayerStats` 与真实 `game.js` 升级流程 21 点交叉验证后才定稿。
  - tier 全局分位 → 地图池分位（见 §3.2）。
  - §3.3 装备初稿的线性公式 `(1 + 0.02 × T)` 和「T120 紫武 +200 攻 / 满级彩装 +486」：**心算错误**（weapon 模板 base 是 5 不是 10），且线性公式前重后轻（T120 占 57%、T2010 占 14%）。改为跟玩家曲线 `growth × 0.08`（占比有界 9%~13%），数字全部来自脚本 `equip-check.mjs` / `doc-table.mjs`。
  - 「占比恒定」也不准确：`growth = 1 + (G−1)ε` 的常数 1 让低 T 占比偏高，真实是 `≈ C × (0.92/G + 0.08)` **渐近**收敛（T80 12.9% → T631 9.1% → T2010 8.8%）。测试断言先写成 ±3% 被真实数据打回（T80→T210 差 15%），改为「T631 后 < 3.5%」。

**Round 3 — Minor**
- ⚠️ `jadeShop.reforgeEquipment`（重铸）是第三个调 `calculateStatsFromTemplate` 的入口，实施时漏了——全量跑测试（`jadeShop.test.js` 锁着旧「×10」语义）才暴露。重铸传装备自己的 `itemLevel`，否则 T2010 玩家重铸老装备等于白捡等级。
- ⚠️ `showEquipMenu` 的死过滤顺带挡掉了消耗品（`undefined <= N` 为 false）：删过滤时要显式保留 `type !== 'consumable'`。
- ⚠️ 老装备等价 T（1/46/89/133/176/217）远低于境界起点（1/211/371/631/991/1451）：化神玩家的旧装备在新公式下只有 T217 数值。接受（只升不降、给高境界玩家重新打装备的理由），但要在 CHANGELOG 写清楚。
- ✅ 怪 `speed/luck` 成长（+20%/级）：实施时顺手处理了——不再随等级涨（`EnemyScaling.scaleEnemy` 返回 `baseSpeed` / `luck 1`），闪避不会再堆到上限。
- ✅ `analyze_balance.js`：重写为 import metadata + 真实 `EnemyScaling`，按图 × 章 × 段 × 种族输出刀数 / 损血并标越界（原来正则抠配置 + 手抄旧公式 + 错误的玩家估算，三处都和真实不一致）。
- 副本 `typeMod`（精英 ×2.5 / BOSS ×5）删除：新系数已含 kind 差异；难度倍率 0.8 / 1 / 1.5 保留，三维同乘。`scale` 字段调用方还在传但从未被读——留待 UI（体型）用。

**结论：可进入实施。先做 3.1 + 3.2（一个 commit，含测试和文档），3.3 单独立项。**
（2026-12-20 用户决定 3.3 并入同一 commit。实施状态见 §4。）

---

# 8. 领先型 VIP 平衡改造（2026-12-23，用户已批准方向）

## 8.0 一句话结论

怪物缩放从「只看同级裸装标准玩家」升级为「按该玩家相对标准玩家的输出优势部分归一化」：
裸装玩家战斗完全不变，装备 / VIP / 宠物把玩家变强多少，怪就吸收一部分（α = 0.6），剩下 40% 留给玩家当领先感。
VIP 的乐趣从「属性碾压同级」转为「进度领先」（推图更深、精炼更快、副本次数更多）。

## 8.1 诊断（全部复现过）

投诉：亮亮（VIP12/T86）与萌萌（VIP6/T146）打同级普通怪 1~2 刀、精英 2~3 刀、BOSS 4~5 刀、损血 0~11%——
「碾压同级 +5 怪」。用 `.oc-tmp/real-duel-sim.mjs`（真实 EnemyScaling / CombatEngine / equipment.js / metadata 全部 vm 加载真实实现）复现：

| 玩家 | 普通怪 | 精英 | BOSS | 期望 |
|---|---|---|---|---|
| 亮亮 T86 | 1 刀 | 2 刀 | 4~5 刀 | 3~5 / 6~11 / ≥13 |
| 萌萌 T146 | 1~2 刀 | 2~3 刀 | 4~5 刀 | 同上 |

根因（按影响排序）：
1. **装备时代差**：怪按裸装标准玩家反推；彩装全套 + 精炼把玩家输出推到标准玩家 3~5 倍（D 值）。
2. **暴击溢出**：彩装精炼把暴击率推到 57%/72%（面板），每刀期望伤害 ×1.3+，且封顶 75% 后仍全额生效。
3. **每回合无脑重击**：`powerStrike` 耗蓝 14/16，灵力回复是每秒百分比（2% + 装备 energyRegen×100，彩装精炼把 energyRegen 推到 50%+/秒）→ 战斗中永远够蓝，每回合 1.3~1.4×。
4. **宠物每回合额外出手**：神品 Lv55 冰晶蝶 atk≈211、92% 暴击，打半防 ≈ 半个玩家的输出。
5. **越级软上限**：`rollEnemyLevel` 把误入高图的怪压到玩家 +5（用户「越级碾压」的直接来源）。

## 8.2 已批准的方案（五件事）

### ① 怪物缩放：输出优势部分归一化（`EnemyScaling.normalizeByPower`，核心改动）

```
D = 玩家普攻期望输出（伤害公式 × 暴击期望 + 宠物每回合输出打半防）
    ÷ 同级标准玩家普攻期望输出（同一只未缩放怪做参照、5% 暴击、无宠物）
f = clamp(1 + α × (D − 1), 0.25, 4.5)      α = 0.6（吸收 60%，留 40% 领先感）
hp  × f
atk × f^0.4（攻温和抬升：保「玩家先手」的体感，损血不至于爆表）
def 不动（伤害公式对 def 非线性，再乘 f 会让高 f 段伤害塌到 1 点）
```

- 参照系刻意**不含技能**：技能是玩家操作收益，世界不补偿（否则放不放技能刀数一样）。
- D 的分子分母都是普攻口径 → 暴击、宠物、装备、VIP 全部进分子；裸装玩家 D = 1 → f = 1 → **战斗与旧版完全一致**。
- 参数由 `.oc-tmp/real-duel-sim.mjs` 标定（α ∈ {0.35, 0.6, 1.0} × atkExp ∈ {0.25, 0.4} 全矩阵扫描），
  验证矩阵：裸装 12 个等级段 + f2p（紫装+3）+ whale（彩装+10/VIP12/灵品宠）+ 两个真实存档 + 越级场景。
- 标定结果（mid 种族、T = 怪等级）：裸装全程 f=1.00（普通 3~4 / 精英 7~10 / BOSS 15~22 刀，契约原样）；
  亮亮 T86 → 2/4~5/8 刀、萌萌 T146 → 2/4~5/8 刀（目标：2~3 / 4~6 / 8~10 刀）；
  whale 档 T86 → 2/4/7 刀；f2p 档 → 2~3/4~6/9~12 刀。
- 接线点（4 处，全在怪生成后、进战斗前）：`map.js::createEnemy`、`map.js::forceSpawnQuestBoss`、
  `dungeon.js::generateEnemies`（副本，含难度倍率后归一化）、`tests` 守卫。

### ② 暴击平滑（结算侧，面板显示不变）

`CombatEngine.effectiveCriticalRate(rate)`：≤ 50% 全额；> 50% 部分打五折（75% 面板 → 62.5% 有效）。
只改结算掷点前的暴击率（`calculatePlayerAttack` / `calculateSkillDamage` / `calculatePetAttack` / 多敌人），
面板 / 存档 / 装备数值 / `STAT_CAPS` 一律不动——「面板显示 75%」和「实际每 100 刀暴 62.5 次」并存，
玩家感知不到异常（暴击仍是正收益），但溢出投资边际收益减半。

### ③ 重击冷却（逻辑层）

`_useSkillImpl` 增加按技能冷却：`powerStrike`（重击）冷却 2 回合（`battle.skillCooldowns[skillId]`，
放技能时置 2、每次 `_beginCombatTurn` 递减；冷却中提示「重击调整中（还有 N 回合）」并 return，不扣蓝不进回合）。
效果：重击从「每回合 1.3~1.4×」变「平均 1.15~1.2×」——配合 ①②，手动玩家的操作上限回归合理区间；
自动战斗不受影响（它只普攻，本来就摸不到技能）。

### ④ 越级软上限替换为自适应怪（`mapChapter.js::rollEnemyLevel`）

删除 `if (playerLevel < r.lo) lv = Math.min(lv, playerLevel + 5)`。
误入高图的怪不再压等级——而是按玩家实际战力归一化（①的 normalizeByPower）：
- 打得过 → 怪吸收玩家优势，回到契约刀数（f2p T30 打 Lv61 BOSS = 11 刀 / 损 67%，艰险但可过）；
- 打不过（D < 1）→ f 下探到 0.25，怪「软」下来而不是直接免疫，但 T30 打 Lv50 BOSS 仍 100% 损血 = 真的打不过。
越级路径从「等级压制」改为「战力压制」，萌萌 T146 直接去打海滩第三章 Lv210 BOSS：10 刀 / 损 50%（旧软上限 = 压到 151 后 4~5 刀）。

### ⑤ 精炼不动

三处入口统一（2026-12-21 刚做的）+ UI 承诺「基础属性 +10%/级」刚上线，压精炼等于打脸。
精炼保持现状；它在 ① 里作为「玩家输出优势」的一部分被怪吸收 60%。

## 8.3 目标与实测

目标体感（用户批准）：免费玩家 普通 3~5 刀 / 精英 6~11 刀 / BOSS ≥13 刀；VIP 玩家 2~3 / 4~6 / 8~10 刀。
实测（`.oc-tmp/real-duel-sim.mjs`，mid 种族）：

| 玩家 | 普通 | 精英 | BOSS |
|---|---|---|---|
| 裸装（基准，不变） | 3~4 刀 | 7~10 刀 | 15~22 刀 |
| 亮亮 T86（真实档） | 2 刀 / 损 9% | 4~5 刀 / 15% | 8 刀 / 26% |
| 萌萌 T146（真实档） | 2 刀 / 损 9% | 4~5 刀 / 15% | 8 刀 / 25% |
| whale T86（上限档） | 2 刀 | 4 刀 | 7~8 刀 |

VIP 领先感来源（保持现状、不再加码）：推图更深（领先型核心）、精炼 3.3 天 vs 免费 16 天、
副本 免费 3 次 / VIP6 12 次 / VIP12 30 次、VIP 属性加成（进 D 分子，怪吸收 60% 后仍留 40%）。

## 8.4 改动面

| 文件 | 改动 |
|---|---|
| `src/combat/EnemyScaling.js` | + `normalizeByPower(enemy, level, playerProfile)`；+ `PLAYER_REFERENCE`（标准玩家参照口径） |
| `src/combat/CombatEngine.js` | + `effectiveCriticalRate`；4 处暴击掷点改用有效暴击 |
| `combatlogic.js` | 重击冷却（`battle.skillCooldowns`）；`_beginCombatTurn` 递减 |
| `mapChapter.js` | 删软上限（line 102） |
| `map.js` / `dungeon.js` | 4 处怪生成接 `normalizeByPower` |
| `analyze_balance.js` | `duel` 升级为真实玩家（装备+VIP+技能+宠物）口径 |
| 测试 | `EnemyScaling.test.js`（归一化契约）/ `mapChapter.test.js`（软上限断言重写）/ `combatlogic.test.js`（冷却） |

## 8.5 风险与回滚

| 风险 | 等级 | 对策 |
|---|---|---|
| 玩家发现打怪变慢（1 刀 → 2 刀） | 中 | 变慢 = 归一化生效；UI 战报不变、伤害数字只随面板涨，无「血条变厚」的突变感。CHANGELOG 明说「怪会随你的成长变强」 |
| 宠物大的玩家刀数仍偏快 | 低 | D 分子已含宠物；若实测仍快，把宠物输出权重单独调低（ petW 系数留口） |
| 副本高难度（1.5×）+ 归一化叠加 | 低 | 副本先按难度倍率缩放再归一化（归一化看的是原始同 kind 怪），矩阵已验证 |
| 冷却影响老玩家肌肉记忆 | 低 | 冷却只在按太快的间隙提示；自动战斗不受影响 |
| 参数想再收紧 | — | 只动 `ALPHA`（0.35 更宽松 / 1.0 全吸收，矩阵都跑过）和 `F_CAP` |

**结论：实施顺序 = ② 暴击平滑 + ③ 重击冷却 + ④ 软上限替换 + ① 归一化接线（一个 commit，含测试和文档）。⑤ 不动。**

# 9. 越级压制修正：参照换玩家等级 + 深度税（2026-12-23 第二轮，用户定案）

## 9.0 一句话结论

§8 上线后用户实测反馈两个问题：① 亮亮 T86 在海滩 3 章（171–210 带）打 190 级普通怪仍然 2 刀——「等级压制完全没有真实体验感」；② 墙的位置不能人人一样，**VIP / 装备越好墙越往后挪**。根因是 §8 的参照系取了**怪等级**的标准玩家：越级越深，参照面板越大，吸收越弱（怪级 190 时 D 只剩 1.57 → f=1.35），等级差几乎不产生阻力。

**定案原则（用户原话）**：VIP = 打得更快 + 走得更远，**但钱买不到等级**——越级部分等级必须自己扛；投入越多（VIP 加成 / 装备 / 宠物），墙越往后挪，不固定在同一章卡死所有人。

## 9.1 参数定稿（.oc-tmp/final-calib.mjs 全矩阵标定）

```
D = 玩家普攻期望输出 ÷ 【玩家等级】标准玩家同口径输出   ← 参照系从怪等级换成玩家等级（同级时两系恒等，§8 同级契约全部保持）
f = clamp(1 + 0.6×(D−1), 0.25, 4.5)                    ← 优势吸收不变（α/F_CAP/F_FLOOR 不动）
ratio = 怪等级标准面板 ÷ 玩家等级标准面板                ← 「越了多少」的度量：用属性比例不用等级差
g = 1 + 0.15×max(0, ratio−1)，上限 ×2.5                ← 深度税：只乘 hp，攻不乘
最终怪：hp × f × g；atk × f^0.15（从 0.4 降）；def 不乘  ← 降攻指数是墙位阶梯的关键（见 9.2）
```

- **ratio 为什么不用等级差**：本作属性前期线性（atk/级≈2.9，+100 级=×2.2）后期超线性（化神 +100 级只=×1.06）。固定「+100 级」的税在海滩=真墙、在天境=不存在；ratio 就是地图带宽背后的数（海滩章间 ×1.36、天境 ×1.12），自动适配所有图和未来的带宽调整。
- **g 只压血不压攻**：越级刀数变多（阻力可感），损血主要由 f^ATK_EXP 承担（不会被秒在墙前）；墙的「打不动」由 f×g 复合越过损血 100% 线给出。
- **同级恒等**：怪等级=玩家等级 → ratio=1 → g=1；参照两系恒等 → §8.3 目标带、裸装锚点、已提交测试全部不动。

## 9.2 落点实测（海滩带「虾兵」mid 档，普通怪；实用墙=损≥70%，硬墙=损100%）

| 账号（T86 同起点） | 实用墙 | 硬墙 | 相对自己的带 |
|---|---|---|---|
| 裸装 | 150 | 171 | +0.5 章 |
| f2p（攻×1.8/暴 25%） | 171 | 171 | +0.8 章 |
| 亮亮 VIP12 | 171 | **213** | +1.5 章 |
| whale（攻×3.0/VIP12） | 190 | 213 | +2 章 |
| 萌萌 T146 | 270 | 300 | +2 章（已入平原） |

墙随投入单调后移（裸装 171 → 亮亮 213 → 萌萌 300），同级契约复核：亮亮 2/5/9、萌萌 2/5/10 刀（f=3.42/2.22，g=1.00）。越级体感：亮亮打 190 级普通怪 7 刀/损 98%（敢打但血亏），213 起两三刀内被杀——压制感来自「刀数×损血同步上涨」，不是伤害数字的一刀秒（属性曲线下 1 刀秒要到 +400 级，不在可达内容内）。

## 9.3 改动面

| 文件 | 改动 |
|---|---|
| `src/combat/EnemyScaling.js` | `NORMALIZE` + `ATK_EXP 0.4→0.15`、+ `DEPTH_TAX 0.15 / TAX_CAP 2.5`；`normalizeByPower` 参照换玩家等级（profile 需带 `level`）、+ 深度税 g；诊断字段 + g/ratio |
| `game.js` | `getPlayerPowerProfile` 补 `level`（calculateTotalLevel） |
| 测试 | `EnemyScaling.test.js`：同级恒等锚点重算（攻指数变了）；+ 墙位阶梯（裸装墙 < 亮亮墙）、越级刀数单调递增、g 同级=1 |
| `analyze_balance.js` | powerProfile 补 level；文档口径同步 |

## 9.4 风险与回滚

| 风险 | 等级 | 对策 |
|---|---|---|
| 玩家在墙前损血感知变强 | 中 | 这是定案要求的「等级压制感」；墙在自己带 +1.5~2 章，正常推进不受影响 |
| 高境界（超线性期）墙变得极远 | 低 | ratio 用属性比例，天境章间 ×1.12 → g 增长自动放缓；墙由 f 主导，不会消失 |
| §8 已发布体感回退（同级不变） | — | 同级恒等是数学保证（ratio=1，两参照系同值），无需迁移 |
| 参数想再收紧/放松 | — | `DEPTH_TAX`（0.1 松 / 0.2 紧，矩阵跑过）与 `ATK_EXP`（墙位梯度主旋钮） |

# 10. 资源墙：损耗必须能攒起来（2026-12-23 第三轮，用户实测反馈定案）

## 10.0 一句话结论

§9 上线后用户实测：200 级小怪仍轻松打死、每杀一只升一级、技能随便放、BOSS 无伤磨死。诊断出**四个恢复机制把损血墙整体抵消**——§9 的「墙」只建了刀数的一半，损耗那一半被秒级回复擦掉了：

| # | 机制 | 位置 | 抵消效果 |
|---|---|---|---|
| 1 | 战斗中自动回复照常跑（HP 0.5%/秒 + 装备加成；灵力 2%/秒 + **装备 energyRegen**，亮亮彩装法宝 0.16 → ≈18%/秒） | `game.js::startStatRegeneration` 全局秒 tick，战斗不停 | 损血秒回、蓝永远花不完 →「技能随便用」 |
| 2 | 击杀回血 15% maxHp | `combatlogic.js:1443`（多敌路径 898 同理） | 打 190 级怪损 96%，怪一死回 15%，损耗攒不起来 |
| 3 | **升级满血满蓝** | `game.js::checkLevelUp` 2954-2957 | 越级怪 = 怪等级×20 经验，每级 1.9 万 → 杀 4~5 只升一级，每次瞬间满状态；**越级刷怪成了全游戏最快升级方式，激励循环反向** |
| 4 | 药剂有购买（灵石商店 `health_potion` 50/`energy_potion` 30）有 `useConsumable`，但战斗界面无入口 | `game.js:7277 usePotion` 只在背包/面板可达 | 打不过没有资源手段，也没有资源消耗 |

## 10.1 定案（用户逐条拍板）

1. **战斗中暂停基础自动回复**（`regeneratePlayerStats` 加 `inBattle` 守卫，跳过 HP+灵力两段）——**只停基础段（0.5%/2%），装备自带 hpRegen / energyRegen 保留**：装备回蓝是 build 价值，正是「投入越多越强」；自动战斗挂机在地图上不受影响（不在战斗中）。
2. **击杀回血 15% 保留**（同级挂机续航靠它；墙区一只 15% 配合其他三招墙照样成立）。
3. **升级回复 100%→30%**（`checkLevelUp`）——战斗中连升不再瞬间清空本场损耗。
4. **越级经验衰减**：`exp = floor(玩家总等级 × 20 × min(1.5, 怪等级 ÷ 玩家总等级))`——**怪等级 ≤1.5×玩家时与现行逐位相同**（含 expMultiplier），超出部分封顶 1.5 倍。效果：杀 Lv200 怪的经验 4000→2580，每级杀数 4~5→7+，「每杀一升」消失；同级/打自己带的玩家零感知；VIP 深度收益保留（同级怪仍是 1.5×/只，仍比同级玩家升得快）。
5. **战斗界面加药剂按钮**：复用 `usePotion`/`useConsumable`（商店买成品药——用户确认：怪物掉落材料留给未来炼丹系统，写入 TODO）；**回血/回蓝药剂每场各限 3 颗、每回合 1 颗**，buff 药剂（攻/防/速/运）不受场限（30 秒时长本身就是限制）。入口用选药弹窗（非战斗的 `showSelectionModal` 路径在战斗中不可用 → 战斗内走专用纸贴列表）。

## 10.2 墙的最终形态（亮亮 T86 实测口径）

- 150 级怪：6 刀/损 45% → 出场剩 ~55% 血（可刷，轻微压力）；
- 190 级怪：7 刀/损 96% → 击杀回 15% 后 **剩 19%**，下一只必死或必磕药 → **资源墙**（每场 3 瓶 50% 药 = 3 只怪预算）；
- 213 级+：中途被杀 → 硬墙。
- 同级玩法零变化：损 5~20%，退出战斗后地图秒级回复照旧。
- 灵力侧：战斗内无基础回蓝后，无回蓝装备 ≈ 5~6 发技能后见底 → 普攻穿插成为操作；彩装法宝（+18%/秒）依然近乎无限 → **回蓝装备第一次有了真实价值**。

## 10.3 改动面

| 文件 | 改动 |
|---|---|
| `game.js` | `regeneratePlayerStats` 加 inBattle 守卫（跳基础回复段）；`checkLevelUp` 升级回复 100%→30%；+ `usePotionInBattle`（限 3/回合 1/类型计数）+ 战斗界面按钮接线 |
| `combatlogic.js` | 击杀经验走「玩家等级 × min(1.5, 怪级/玩家级)」封顶（两处 expGained） |
| 测试 | `game.test.js`（regen 守卫/升级 30%）/ `combatlogic.test.js`（经验封顶同级恒等+越级封顶/战斗用药限次） |
| `TODO.md` | 炼丹系统（材料→丹药，怪物掉原材料） |

## 10.4 风险与回滚

| 风险 | 等级 | 对策 |
|---|---|---|
| 无回蓝装备玩家战斗续航骤降 | 中 | 这是定案目标（技能从「随便用」变资源）；3 瓶灵力药/场兜底；冷却 2 回合已把技能频率压到 1/3 |
| 老玩家感知「回复变慢」 | 低 | 只战斗内暂停，地图/挂机不变；CHANGELOG 说明 |
| 越级经验衰减误伤推进激励 | 低 | 1.5×封顶 = 越级仍比同级赚，只是不再指数级；「打更深的怪更划算」保留 |
| 药剂消耗把灵石拉爆 | 低 | 50/30 灵石 vs BOSS 掉落几百灵石，消耗量级可承受；价格可后续调 |
| 想回退 | — | regen 守卫 / 升级 30% / 经验封顶 / 药剂限次四个开关相互独立，可单独回滚 |

# 11. 压制感感知层：把「等级差」翻译给玩家（2026-12-23 第四轮，用户定案 A+B+C+D / 阈值 1.5×）——已提交 `ac9fa61`

## 11.0 一句话结论

§8~§10 三轮把数值墙标定到位，但用户实测仍觉得「90 级打 200 级很奇怪」——**数值层是对的，感知层是缺的**：全链路（点怪 → 攻击按钮 → 进战斗）零等级信息，怪卡还在用「战力比」说「势均」（归一化刻意把越级战做成势均 → 卡面反向误导），自动战斗只认颜色会把 90 级玩家带进 200 级怪群。本轮只补**感知与许可层**，战斗数值 / 墙位 / VIP 优势全部不动。

**设计原则：压制感不按裸等级差，按「属性倍率」**——本作前期线性（海滩 +110 级 = 属性 ×2.2，真压制）后期超线性（化神 +100 级 = ×1.06，几乎同级），裸级差在海滩是真墙、在天境不存在。度量 = `ratio = 怪等级标准面板 ÷ 玩家等级标准面板`（与 §9.1 深度税同源），自动适配全部地图与境界阶段，带宽数值改了也自动跟随。

## 11.1 四件套定案（用户拍板：A+B+C+D 全套 / 阈值 >1.5×）

| # | 改动 | 阈值 | 效果 |
|---|---|---|---|
| A | 怪卡「压制」行：`高于你 N 级 · 修为约 ×M` | 全档显示（equal 不显示） | 等级差第一次可见，且直接给属性倍率翻译 |
| B | 名字牌视觉档位（WoW 骷髅头语言） | ≤1.2× 原色 / 1.2~1.5× 黄 / >1.5× 红+⚠ / >2× 红+☠ | 全图扫一眼知道谁惹得起；例：Lv90 vs Lv200 海滩 = 2.1× → ☠ |
| C | 越级攻击确认弹窗 | >1.5×（danger/skull）触发，每怪一次 | 手滑点怪 / 走路撞怪的防线；可坚持——**不硬禁**，保「墙随投入后移」 |
| D | 自动战斗等级上限 `maxLevelRatio` | 默认 1.5，0 = 关闭 | 挂机不再自寻死路；核心玩家可关 |
| ✗ | 硬禁止打高级怪 | — | **不做**——墙位又变回人人一样，违背 §9 定案 |

**档位函数**：共享纯函数 `EnemyThreatTiers.tier(enemyLevel, playerLevel, stdAtkFn)` → `{ key, multiplier, levelGap }`，阈值 `TIER = { WARN: 1.2, DANGER: 1.5, SKULL: 2.0 }`，multiplier = 怪级标准 atk ÷ 玩家级标准 atk（stdAtk 缺失时按 ratio 直接用等级比退化）。档位：`equal`(≤1.2) / `warning`(1.2~1.5) / `danger`(>1.5) / `skull`(>2)。

**A+B 实现**：`qmap.js::makeNameTag` 按 tier 换色/加后缀标记（B 金色、精英黄、普通白原色在 equal 档不动；warning 黄、danger/skull 红 + ⚠/☠）；`map.js::_fillEnemyCard` 在战力行下加压制行（warning/danger/skull 档显示 `高于你 N 级 · 修为约 ×M`）。
**C 实现**：`_attackTarget` 入口判 danger/skull → `await showConfirmModal('等级压制', '对方高出你 N 级（修为约为同级标准的 M 倍，压制中），仍要挑战？', { danger: true, confirmText: '仍要挑战' })`；确认后 `enemy._suppressionConfirmed = true` 不再重复弹；取消则不发起攻击。虚拟怪（副本/任务 BOSS）不走此检查（副本本来就有难度选择）。
**D 实现**：`AutoBattlePolicy.decideHunt` 在颜色过滤后加一道 tier 过滤（danger/skull 且 `maxLevelRatio > 0` 时跳过，reason `level-capped`）；设置项 `autoBattleSettings.maxLevelRatio`（默认 1.5，老档 `_ensureDefaultSettings` 补默认）；自动战斗弹窗加 checkbox「跳过远超自己等级的怪（推荐）」。
**玩家等级**统一取 `calculateTotalLevel()`。

## 11.2 改动面

| 文件 | 改动 |
|---|---|
| `src/combat/EnemyThreatTiers.js`（新） | 纯函数 tier 分类（Node/浏览器双环境挂载，同 CombatEngine 模式） |
| `qmap.js` | makeNameTag 按 tier 换色/加标记 |
| `map.js` | _fillEnemyCard 加压制行；_attackTarget 加确认弹窗 |
| `src/combat/AutoBattlePolicy.js` | decideHunt 加 maxLevelRatio 过滤 |
| `game.js` | 老档 settings 补 maxLevelRatio 默认；自动战斗弹窗 checkbox 接线（sync/update 两处） |
| `index.html` | 自动战斗弹窗加 checkbox |
| 测试 | `tests/combat/EnemyThreatTiers.test.js`（档位边界）/ `AutoBattlePolicy` 相关（level-capped）/ map 确认弹窗 |

## 11.3 风险与回滚

| 风险 | 等级 | 对策 |
|---|---|---|
| 确认弹窗打断自动战斗挂机流程 | 低 | 自动战斗走 decideHunt 已被 D 过滤，不会弹窗；手动点怪才弹 |
| 名字牌颜色与精英/BOSS 色混淆 | 中 | elite 黄 / boss 金只在 equal/warning 档保留原色，danger 起一律红+标记——压制信息优先级最高 |
| 老档无 maxLevelRatio 字段 | 低 | 读设置处 `?? 1.5` 兜底，不迁移 |
| 想回退 | — | 四件相互独立：A/B 纯展示、C 一个 await、D 一个 filter，可单独摘除 |
