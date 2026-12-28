# 战斗架构：CombatEngine 与 combatlogic 的分层现状

**最后更新**: 2026-12-20
**相关文档**: [平衡性公式](../systems/balance.md) | [事件系统](./event-system.md) | [技能系统](../systems/skill-system.md) | [TODO](../../TODO.md)

> 本文替代 `docs/refactor/` 下的 10 份迁移报告（2026-03，互相矛盾：有的写「100% 完成」，实际 `enemyDefeated` 等仍走旧路径）。只写现状。

---

## 一、三层结构

```
┌──────────────────────────────────────────────────────────────────┐
│ 应用层（有状态、有 UI）                                            │
│   game.js::attackEnemy            单体普攻（calculatePlayerAttack）│
│   combatlogic.js::attackEnemyTargeted / useSkillMultiEnemy       │
│                                   多敌人（*Targeted / Multi*）     │
│   combatlogic.js::useSkill        技能（calculate*Skill）          │
│   combatlogic.js::triggerEnemyCounterattack / executeEnemyAttack │
│                                   敌方回合                        │
│   combatlogic.js::executePetAttack 灵宠回合                       │
│   combatlogic.js::enemyDefeated / playerDefeated                 │
│                                   ⚠️ 仍为 inline 旧路径           │
│   game.js::toggle/start/stopAutoBattle   自动战斗门面（薄转发）    │
│   src/combat/AutoBattleController.js     自动战斗定时调度          │
├──────────────────────────────────────────────────────────────────┤
│ 上下文构建（纯数据）                                               │
│   src/combat/CombatContextBuilder.js   buildMultiEnemy(game)（在用）│
│                                        build(game)（单体版，无调用方）│
│   game.js::buildCombatContext            单体内联构建器（attackEnemy 在用）│
│   src/combat/AutoBattlePolicy.js         自动战斗纯决策（颜色 / 灵力 / 开关）│
├──────────────────────────────────────────────────────────────────┤
│ 计算层（纯函数、无 this、无 DOM/Pixi）                             │
│   src/combat/CombatEngine.js  static 方法，输入 context → 输出      │
│   { success, type, data, updatedPlayer / updatedEnemy / updatedEnemies, │
│     logs, events }                                                 │
└──────────────────────────────────────────────────────────────────┘
```

**应用层的一次调用固定为四步**：构建 context → 调 CombatEngine → 把 `updated*` 写回 `persistentState` / `transientState` → 播动画 / 飘字 / 日志（通过 `this.battleScene` 壳和 `showDamage` 等方法）。

---

## 二、CombatEngine 已提供且被调用的方法

| 方法 | 调用方 | 说明 |
|------|--------|------|
| `calculatePlayerAttack(ctx)` | `game.js::attackEnemy` | 命中 / 暴击 / 伤害；普攻 `max(1, atk − def)`，暴击 `floor(atk × multiplier) − def` |
| `calculatePlayerAttackTargeted(ctx, i)` | `attackEnemyTargeted` | 多敌人版本 |
| `calculateSkillDamage(ctx, type, skill, lv)` | `useSkill` | 伤害技能 |
| `calculateSupportSkill(ctx, type, skill, lv)` | `useSkill` | 非伤害技能（防御 / 治疗 / 闪避**组合**结算，灵力只扣一次；2026-12-20 替代 `useSkill` 里三选一的 `calculateDefenseSkill` / `calculateHealSkill` / `calculateDodgeSkill` 直调——那三个方法仍在，被它按效果顺序串行调用，单测各自锁定） |
| `calculateEnemyAttack(ctx)` | `triggerEnemyCounterattack` / `executeSingleEnemyAttack` | 含韧性减伤 |
| `calculateEnemySkillAttack(ctx, i, skill)` | `executeEnemySkill` | Boss / 精英技能 |
| `decideEnemyAction(ctx, i)` / `decidePetAction(ctx, i)` | 敌方 / 灵宠回合 | 行为选择（含随机） |
| `calculatePetAttack(ctx, i, target)` | `executePetAttack` | |
| `checkMultiBattleEnd(ctx)` | `attackEnemyTargeted` / `game.js` | |
| `calculateEnemyDefeat(ctx)` | `processAllEnemiesDefeated` | **单体** `enemyDefeated` 不用它 |
| `rollBreakthroughDrop(ctx)` | `enemyDefeated` | 突破石掉落（唯一被旧路径调用的引擎方法之一） |
| `getSkillElementType(skill)` | `game.js` | |
| `rollCritDamage(critDamage)` | 引擎内部 | 暴伤封顶走 `Progression.capCritDamage` |

**CombatEngine 已实现但未被调用**（被 combatlogic 同名 prototype 覆盖）：`processBuffsAtTurnStart`、`processBuffDecay`、`calculatePlayerDefeat`。

---

## 三、已知断层（按严重度）

### 🔴 `enemyDefeated` / `playerDefeated` 仍是 inline 路径
经验 / 掉落 / 突破石 / 任务事件 / 背包写入全在 combatlogic.js 的 150+ 行方法里，`calculateEnemyDefeat` 只在多敌人流程被调用。单体和多敌人两条路径的奖励逻辑**各写一遍**。

### ~~🔴 `Math.random()` 在计算层内部~~ → 🟢 已清理（2026-12-16）
~~`CombatEngine.js` 约 14 处（命中 / 暴击 / 敌人行为 / 掉落），`combatlogic.js` 另有 ~6 处，`map.js` / `dungeon.js` 在属性生成里也有。无法做战斗回放 / 种子测试。~~ 现在 `CombatEngine.js` 17 处 + `combatlogic.js` 4 处全部走 `CombatEngine.rand()`——静态 `CombatEngine.rng`（默认 `Math.random`），测试 / 回放替换成种子化 PRNG，`CombatEngine.resetRng()` 复位。**没用 context 字段**：`rollCritDamage` / `rollBreakthroughDrop` / `rollInt` 不接收 context，`combatlogic.js` 的掉落 / 自动战斗循环也在 context 之外，静态入口一处覆盖、调用方零改动。契约 `tests/regression/combatRng.test.js`。详见 [balance-review-2026-07.md](../archive/balance-review-2026-07.md)。

**2026-12-16 扩展到战斗之外**：装备生成 / 刷新 / 重铸 / 合成掷骰（`equipment.js`、`jadeShop.js`、`game.js::performCraft` / 随机装备箱）、每日任务抽取（`dailyQuest.js`）也全部走 `CombatEngine.rand()`；洗牌统一 `CombatEngine.shuffle(arr)`（静态，均匀 Fisher–Yates，走 `rand()`，`EquipmentSystem.shuffle` 委托给它）——**项目里不要再写 `arr.sort(() => Math.random() - 0.5)`**（有偏）。这些路径的测试锁定 `Math.random` 调用 0 次（`tests/equipment/equipment.test.js`、`tests/shop/jadeShop.test.js`、`tests/game.test.js`）。遗留：`map.js` / `dungeon.js` 的怪物属性生成、精英判定仍直接 `Math.random()`（见 TODO）。

### 🟠 单体 / 多体共用 builder，但奖励结算仍各写一遍
单体路径（`attackEnemy` / `useSkill` / `triggerEnemyCounterattack`）和多体路径都走 `game.js::buildCombatContext()` → `CombatContextBuilder.build(game)`，副本多敌走 `buildMultiEnemy`。上下文构建已统一；**但**单体 `enemyDefeated`（inline 150 行）和多体 `processAllEnemiesDefeated → CombatEngine.calculateEnemyDefeat` 的奖励逻辑仍各写一遍，曾出过一次「多体路径丢突破石」的不一致。

### 🟡 已清理：废弃代码不再在链路上（2026-12-16）
- ~~`attackEnemy_Deprecated`（combatlogic.js，260 行）~~ 已删。`buildCombatContext` 返回 null 现在是**快速失败**：`console.error` + 战斗日志「战斗引擎未就绪」+ return——不再静默回退到旧路径
- ~~`calculateEnemyAttack`（prototype，`@deprecated`）~~ 已删；引擎版 `CombatEngine.calculateEnemyAttack` 是唯一实现
- ~~`getSkillElementType_Deprecated`（combatlogic.js 的 prototype 副本）~~ 已删。`game.js` class 内的同名 ~20 行纯函数（按 `effectColor` 推元素）**保留**，作为 `combatEngine` 缺失时的兜底——无副作用，无递归风险
- ~~`useSkill` 内「纯函数式引擎不可用，使用旧逻辑」fallback 分支~~ 2026-12-16 已删：引擎缺失 / 上下文构建失败 / 结果不可识别三种情况都走**快速失败**（`console.error` + 战斗日志「战斗引擎未就绪，请刷新页面」+ 不动状态），与 `attackEnemy` 一致。旧 fallback 绕过 `CombatEngine` 直接改 `persistentState`（扣蓝 / 设防御 / 回血），是平衡验证的盲区。契约 `tests/regression/combatRng.test.js`
- **`useSkill` 的结构**（2026-12-16）：对外入口是薄包装 `useSkill = _useSkillImpl(...) + updateHealthBars()`。技能结算在 `_useSkillImpl`（~500 行，单体；多敌人转 `useSkillMultiEnemy`），返回前统一刷一次血条 / 灵力条（防御 / 治疗 / 闪避类技能同步扣蓝，不等敌人回合结束）。伤害技能在命中回调里就写回 `enemy.hp` 并刷新血条（与伤害飘字 / 扣蓝同帧，原实现拖到 end 回调滞后 440ms）；击杀后 `enemyDefeated()` 再刷一次，渲染层先扣到 0 并让白条残影追完再隐藏。已删 `battle2d.js::_b2dWrapUseSkill` 运行时 monkey-patch——渲染层不再改逻辑层 prototype。契约由 `tests/regression/useSkillHealthBarRefresh.test.js`、`tests/combat/combatlogic.test.js`、`tests/combat/battle2d.test.js` 锁定

### 🟡 `useSkill` 单方法 ~370 行
伤害技能 / 非伤害技能 / 效果应用 / Boss 技能 / 护盾吸收 / 灵力扣减全在一个函数；两处 `skill.effects / buffs / debuffs / shield / energyRecover` 应用块完全重复。

---

### 🟢 自动战斗已拆出（2026-12-18）
以前 `combatlogic.js` 末尾用 `EndlessCultivationGame.prototype.toggle/start/stopAutoBattle` 覆盖了 `game.js` 的 class 方法，且旧版读写已废弃的 `settings.autoBattle`、非战斗时 `startAutoBattle` 直接 return、不看 `enabled` / 目标颜色 / 灵力门槛。现在：
- `src/combat/AutoBattlePolicy.js`：纯决策（不持有状态、不碰计时器 / DOM）
  - 战斗内 `decide({ inBattle, enemy, playerStats, energy, settings, skills?, playerHpRatio? })` → `{ shouldAttack, enemyColor, reason, action?, skillType? }`；敌人颜色 Boss `purple` / 精英 `yellow` / 普通按战力比 `green` / `yellow` / `red`；每次普攻最低灵力 `MIN_ENERGY = 10`；弹窗勾选「Boss（紫色）」把 `purple` 加进 `targetColors` 后自动战斗也会打 Boss（默认不含 `purple`）
  - **技能档位（2026-12-28「智能技能选择 AI」收口）**：颜色匹配成功后先 `pickSkill({ skills, energy, playerHpRatio })` 按优先级 `attack > defense > recovery > special` 挑「可用且值得放」的（槽位有技能 + 冷却归零（`cooldownLeft` 缺失视为 0 兼容旧数据）+ 灵力够 + recovery 需 hp < 70%——满血放治疗 = 浪费回合）；命中 → `action:'skill'` + `skillType`（槽位名），没有 → fallback 普攻（`action:'attack'`，缺省值，旧调用方零迁移）。开关 `settings.useSkills` 缺省 true
  - 地图侧（2026-12-20）`decideHunt({ monsters, playerPos, playerStats, energy, settings, canAdvanceChapter })` → `{ action: 'hunt' | 'advance' | 'idle', reason, target, enemyColor }`：`enabled && energy >= 10 && playerPos` 时，从 `sceneMonsters` 选颜色在 `targetColors` 内、坐标合法且存活的最近怪（`hp` 未定义或 `> 0`）；无目标且 `canAdvanceChapter` → `advance`，否则 `idle`
- `src/combat/AutoBattleController.js`：只持有定时器，`start/stop/isRunning` + `tick()`（**档位间隔**，2026-12-28 速度调节：慢 2000 / 标准 1000 / 快 500ms，`setIntervalMs()` 运行中热生效；存档 `autoBattleSettings.intervalMs`，undefined → 1000 老档零迁移；**下限 0.5s 刻意设计**——更快的拍会被连点守卫 `battleScene.isAttacking` 静默拒绝，速度上限由攻击动画时长物理决定）：
  - 战斗中：调 `decide`（先经 `game._autoBattleSkillSnapshot()` 拿装备技能快照 + 血量比，game 没有该辅助时不传 → Policy 走旧路径）→ `action:'skill'` 时 `game.useSkill(skillType, { manual:false })`（**`manual:false` = 程序化调用不朗读技能名**，每秒一拍 TTS 会刷屏）→ 否则 `game.attackEnemy()`
  - 地图上：调 `decideHunt` → `hunt` 时 `game._attackTarget(target)`（离得近直接开战，远则走过去到了自动开战）；`advance` 时 `game.advanceAutoHuntChapter()`（走到当前章右边界触发切章，`mapChapter.js::canAutoHuntAdvanceChapter` 判非宗门 / 非最后一章）；`idle` 时 `game.onAutoHuntIdle(reason)`（同一 reason 只写一次日志）
  - 战斗结束回到地图后调度器仍在跑：清完本章可打怪 → 自动接着找下一只 / 下一章，形成完整循环
- `mapChapter.js`：`canAutoHuntAdvanceChapter()` / `advanceAutoHuntChapter()`（`_autoAdvanceWalking` 走路期间不重复发起；`switchChapter` / 手动移动复位）
- `game.js` 的 `toggle/start/stopAutoBattle` 保留为唯一门面：同步 `autoBattleSettings.enabled` 与 UI，转发给 controller；`initAfterLogin` 从存档恢复开关与调度器；弹窗 `#modal-auto-battle-purple` 与 `syncAutoBattleSettingsToModal` / `updateAutoBattleTargetColorsFromModal` 读写 `purple`
- `combatlogic.js` 不再定义这三个同名 prototype 方法
- **Escape 不是停自动战斗的入口**：战斗中 Escape 由 `game.js` keydown 接管 = `closeBattleModal`（退出战斗）；自动战斗开关是跨战斗的，退出一场不关（下一场自动打）。`qmap.js::handleKeyPress` 里战斗分支先 `return`，原来写在后面 `switch` 里的 `case 'Escape': stopAutoBattle()` 是死代码，已删
- 契约：`tests/combat/AutoBattlePolicy.test.js`（`decide` / `decideHunt` / Boss 选项）、`tests/combat/AutoBattleController.test.js`（战斗内调度 + 地图寻怪 / 跨章 / 弹窗紫色读写）、`tests/map/mapChapter.test.js`（自动推进章）、`tests/map/qmap.test.js`（战斗中只认技能键 / 攻击按钮锚点）

## 四、写新的战斗逻辑时

1. **数值判定**（命中、伤害、暴击、掉落）→ 加到 `CombatEngine` 的 static 方法，输入只从 `context` 取，返回 `data + updated*`，不发事件、不碰 DOM
2. **副作用顺序**（先扣灵力再判定？护盾先于 HP？）→ 留在应用层，但写成独立小函数而不是 `useSkill` 里的又一段 `if`
3. **表现**（动画、飘字、特效）→ 只通过 `this.battleScene` 壳和 `showDamage` / `addBattleLog`，**不要**在引擎层引用
4. 用 `CombatContextBuilder` 构建 context，不要再往 `buildCombatContext` 里加字段
5. 给引擎方法补 `tests/combat/CombatEngine.test.js` 用例，`vi.spyOn(Math, 'random')` 固定判定

---

## 五、相关测试

`tests/combat/`：`CombatEngine.test.js`（纯函数：计算 / 突破石掉落 / 多敌人·AOE·宠物；不依赖 `Progression.js` 加载顺序）、`combatlogic.test.js`（应用层 `combatlogic.js`：`loadRealGame` + 边界打桩，`useSkill` → `battle:skill`、`enemyDefeated` / `playerDefeated` → `battle:victory` / `battle:defeat` 的 payload 契约、`closeBattleModal` 顺序）、`battle2d.test.js` / `battle2d-fx.test.js` / `battle2d-ui.test.js`（表现层三件各一个同名文件：句柄契约 / 动画时序 / 特效 / 飘字与 `battle:damage` / `battle:energy` 事件 / 脚本顺序）。`game.js` 的 `attackEnemy`（经 `CombatEngine.calculatePlayerAttack` 产出的 `battle:attack`）、`STAT_CAPS` / `applyStatCaps`、`addBattleLog` 在 `tests/game.test.js`。

`tests/map/qmap.test.js`：地图场景在假 PIXI / DOM 里真实建出来（`initMapScene → buildScene → animateMapScene`），锁 `SEAM_OVERLAP` 拼接、壳句柄形状、帧循环回调 `onPlayerZoneChanged`。
