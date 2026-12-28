# 事件系统与 UI 更新

**最后更新**: 2026-12-16
**实现文件**: `src/core/EventManager.js`（EventEmitter，ES module）、`event-manager-browser.js`（挂到 `window.eventManager`）、`src/ui/UIManager.js`（事件 → UI 更新调度）
**相关文档**: [开发指南](./development.md) | [测试框架](../TESTING.md) | [战斗架构](./combat-architecture.md)

> 本文由原 `docs/EVENT_MANAGER_USAGE.md`、`docs/architectures/EVENT_MANAGER_DESIGN.md`、`docs/refactor/EVENT_DRIVEN_UPDATES.md`、`docs/refactor/UI_UPDATE_REFACTOR_PROGRESS.md` 四份合并；旧文档里大量「设想代码」（套装效果、成就、`process.env` 调试日志等）并未落地，已删除，本文只写现状。

---

## 一、EventManager API（`src/core/EventManager.js`）

全局单例：浏览器里是 `window.eventManager`（由 `event-manager-browser.js` 以 `type="module"` 方式导入并挂载），Node 测试里 `import { eventManager } from '../src/core/EventManager.js'`。

| 方法 | 说明 |
|------|------|
| `on(name, callback, { priority = 0, once = false, context = null })` | 注册监听，返回取消函数；`priority` 大的先执行（同优先级按注册顺序，插入时二分查找保持有序） |
| `once(name, callback, options)` | 只触发一次 |
| `off(name, callback)` | 注销；事件无监听器时删除该事件 |
| `emit(name, data = {}, async = false)` | 同步分发（默认）或入队异步分发 |
| `clear(name?)` | 清空指定事件或全部 |
| `listenerCount(name?)` / `eventNames()` / `getStats()` / `setDebug(bool)` | 调试与统计 |

事件对象固定形状：`{ name, data, timestamp, canceled }`。

**规则**：
- 事件名必须是 `module:action` 格式（不含 `:` 只在 debug 下警告，不报错）
- 监听器各自 try/catch：一个监听器出错只 `console.error`，不影响其他；`NODE_ENV=development` 下会抛 `EventManagerError('CALLBACK_ERROR')`
- 监听器可设 `event.canceled = true` 中断后续监听器
- `async = true` 的事件按队列逐个处理，每个之间 `setTimeout(0)` 让出主线程

> 测试：`tests/core/eventManager.test.js`。

---

## 二、现有事件一览（按代码 grep，2026-12）

| 事件 | 发出方 | 监听方 | data |
|------|--------|--------|------|
| `battle:attack` | `combatlogic.js`（普攻） | `AudioManager`、`UIManager`（playerStats） | 攻击信息 |
| `battle:skill` | `combatlogic.js`（用技能） | `AudioManager`（SFX + 技能名语音 120ms 后）、`battle2d-ui.js`（技能名横幅，`initAfterLogin` 绑）、`UIManager`（playerStats） | `{ skillType, skillId, skillName, energyCost, soundUrl, skillTreeType, skillElement, imageId, soundId, motion, voice, voiceLine, voiceUrl, manual, timestamp }`——`voice`（`SKILL_FX.voice === true`）/ `voiceLine` / `voiceUrl` 给语音通道；`manual` = `useSkill(type, opts)` 的 `opts.manual`（缺省 `true`；程序 / 自动战斗传 `false` → 不朗读、不显示横幅） |
| `battle:damage` | `battle2d-ui.js`（飘字时） | `AudioManager`（命中 / 暴击音，80ms 去重）、`UIManager`（healthBars） | `{ target, amount, type, timestamp }` |
| `battle:dodge` | `combatlogic.js`（`calculateSupportSkill` 闪避效果结算 = **闪避姿态激活**，不是闪避成功） | `UIManager`（healthBars） | `{ skillName, dodgeBonus, timestamp }` |
| `battle:dodge-success` | `combatlogic.js` / `game.js`（敌方攻击被闪避，`createDodgeEffect` 调用点） | `AudioManager`（`dodge-sound`） | `{ x, y, timestamp }` |
| `battle:shield-break` | `combatlogic.js`（单敌人反击）/ `game.js`（多敌人回合），`createShieldBreakEffect` 调用点 | `AudioManager`（`shield-break-sound`） | `{ x, y, timestamp }` |
| `battle:kill` | `combatlogic.js`（技能击杀）/ `game.js`（普攻击杀），`createKillEffect` 调用点 | `AudioManager`（`enemy-death-sound`） | `{ x, y, timestamp }` |
| `battle:energy` | `battle2d-ui.js`（灵力飘字） | `UIManager`（energy） | `{ target, amount, timestamp }` |
| `battle:log` | `game.js::addBattleLog` | `UIManager`（battleLog） | 日志文本 |
| `battle:victory` | `combatlogic.js`、`dungeon.js` | `mainQuest`、`dailyQuest`、`collectionSystem`、`UIManager`（exp/资源/属性） | 敌人信息 |
| `battle:defeat` | `combatlogic.js` | `UIManager`（playerStats） | — |
| `equipment:equip` | `game.js`（穿/脱装备） | `UIManager`（playerStats） | 装备信息 |
| `equipment:check` | `game.js` | `UIManager`（playerStats） | — |
| `equipment:drop` | `combatlogic.js` | — | 掉落信息 |
| `player:levelup` | `game.js` | `UIManager`（playerStats/exp/realm） | 新等级 |
| `player:breakthrough` | `game.js` | — | 新境界 |
| `skill:upgrade` | `game.js` | — | 技能信息 |
| `recharge:success` | `game.js` | `UIManager`（vip/resource/playerStats） | 充值信息 |
| `map:change` | `game.js` | — | 地图信息 |
| `quest:complete` | `mainQuest.js` | `story-beat-engine.js` | 任务信息 |
| `dungeon:complete` | `dungeon.js` | `mainQuest`、`dailyQuest` | `{ dungeon, difficulty, rewards }` |

**死监听（2026-12-28 已清理）**：
- ~~`battle:start`、`battle:multiEnemyUpdate`、`battle:targetSelected`：只有 `UIManager` / `AudioManager` 注册，无 `emit`~~ 三者已处理——`battle:start` 全库 0 引用（文档条目自身就是最后痕迹）；`battle:multiEnemyUpdate` / `battle:targetSelected` 的 UIManager 监听 + `multiEnemyPanel` 更新链 + `#multi-enemy-panel` DOM 整链删除（2026-03-29 引入后从未有 emit 方；多敌人切目标的 UI 反馈走 `battleScene.highlightTarget`，面板是 3D 时代残留）
- `battle:dodge` 曾在这张表里（文档当时记「只作为 `CombatEngine` 结果对象的 `type` 字段出现」——实际 `handleSkillEffect` 三个分支都会 `emit` `result.events`，审计脚本漏了）：它是「闪避**姿态**激活」。闪避**成功**（敌方攻击被闪开）是 2026-12-20 新增的另一个事件 `battle:dodge-success`，两者不要混。

> 历史（2026-12-16 已清理）：曾有 `map:visit`（`mainQuest` / `dailyQuest` / `story-beat-engine` 三处监听）和 `resource:collect`（`mainQuest`）两组死监听——全项目从未 `emit`。「访问地图」进度一直由 `game.js::travelToMap` / `loadGame` 直接调用 `track*Progress('map_visited', …)` 驱动，监听是冗余的；`collect` 类任务早已改成副本任务（`dungeon_stone / herb / iron`）。现已删除。`story-beat-engine` 的叙事节拍因此只由 `quest:complete` 触发（`interQuestBeats` 的条件本来也只有 `realm / stageRange / chance`，不按地图区分）。

---

## 三、UIManager（`src/ui/UIManager.js`）

**定位**：事件 → 细粒度 UI 更新的调度器。`game.js` 在构造时 `new UIManager(this)` 并 `init(window.eventManager)`。

- `addListener(event, () => scheduleUpdate(...types))`：把事件映射到更新类型
- `scheduleUpdate(...types)`：把类型放进 `pendingUpdates`，50ms 节流后 `flushUpdates()` → `executeUpdate(type)` 按类型只刷对应 DOM
- 更新类型：`healthBars` / `energy` / `playerStats` / `expAndLevel` / `resource` / `realm` / `battleLog` / `multiEnemyPanel` / `vip` / `userInfo`
- `updatePlayerStats()` 顺带：清 `equipmentEffects` 缓存（`invalidateEquipmentEffectsCache`）、算战力、与 `lastCombatPower` 比较不同则 `showCombatPowerChange`（数字滚动动画）
- `forceUpdateAll()` / `destroy()`：全量刷新 / 清监听与定时器

**节流的意义**：一场战斗里 `battle:damage` + `battle:energy` + `battle:attack` 连发，UI 只在 50ms 窗口后刷一次，而不是每个事件刷一次全量 `updateUI()`。

---

## 四、组合更新原则（写新事件时必读）

任何**影响玩家属性**的事件，其监听方的更新类型必须覆盖完整链路，否则 UI 会残留旧值：

```
装备 / VIP / 境界 ──→ equipmentEffects ──┐
基础属性 ──────────────────────────────┼──→ getActualStats() ──→ playerStats
                                          │
经验/等级 ──→ expAndLevel ──→ 可能突破 ──→ realm
```

| 场景 | 必须 schedule 的更新类型 |
|------|--------------------------|
| 升级 | `playerStats` + `expAndLevel` + `realm` |
| 突破 | `playerStats` + `expAndLevel` + `realm` + `resource` |
| 充值成功 | `playerStats` + `resource` + `vip` |
| 战斗胜利 | `playerStats` + `expAndLevel` + `resource` |
| 穿/脱装备 | `playerStats`（内部会清装备缓存 + 刷战力） |

---

## 五、怎么写新事件

```javascript
// 发送方：只发事实，不关心谁听
window.eventManager.emit('dungeon:fail', { dungeon: id, difficulty });

// 监听方：用 on 返回的函数在 destroy 时注销，避免重复注册
this._offFail = window.eventManager.on('dungeon:fail', (e) => { ... });
```

- 命名 `module:action`，全小写，动作用 camelCase（`player:levelup` 已存在，沿用小写不要写成 `levelUp`）
- `data` 用纯数据（可序列化），不要塞 `game` / DOM 引用
- 监听器里不要再 `emit` 同名事件（无循环检测）
- 需要保证顺序时用 `priority`，不要依赖注册顺序
- 性能敏感路径（每帧）不要走事件总线；战斗内高频飘字已经是事件，UIManager 靠节流兜底

---

## 六、浏览器加载顺序（为什么现在能跑、哪里脆弱）

`event-manager-browser.js` 是 `type="module"`（deferred，DOM 解析完后执行）；`index.html` 里其它普通 `<script>` 同步执行，其中 `mainQuest.js` / `dailyQuest.js` / `collectionSystem.js` / `story-beat-engine.js` 在**构造函数**里就 `window.eventManager.on(...)`。

当前能工作的前提：这些系统都在 `game.js` 构造函数里 `new`，而 `game.js` 要等到 `window.onload` 才 `new EndlessCultivationGame()`（且先轮询 `PIXI` 存在）——`load` 事件一定晚于模块脚本执行，所以 `window.eventManager` 此时已就绪。

脆弱点：
- `mainQuest` / `dailyQuest` / `collectionSystem` 的构造函数**没有判空** `window.eventManager`；只有 `story-beat-engine` 做了「未加载则 1s 后重试」。若将来把 `game.js` 实例化提前到 `DOMContentLoaded`、或把 `event-manager-browser.js` 改成动态加载，前三个会直接 `TypeError`
- 新增系统时：要么在构造函数里判空 + 延迟重试（照 `story-beat-engine` 写法），要么把注册放到 `game.js` 的 `bindEvents()` 之后调用

**不要**在普通脚本文件顶层直接调用 `window.eventManager.on`（文件同步执行时模块脚本还没跑）。

---

## 七、变更历史

| 日期 | 内容 |
|------|------|
| 2026-03-24 | `UIManager` 细粒度更新 + 50ms 节流 + 战力变化自动提示；装备操作改为立即更新 |
| 2026-03 | `EventManager` 落地（优先级 / once / async 队列 / 错误隔离），战斗 / 任务 / 副本接入 |
