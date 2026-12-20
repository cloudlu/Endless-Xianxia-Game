# 测试指南

**最后更新**: 2026-12-16
**相关文档**: [开发指南](./guides/development.md) | [REST API](./api/rest-api.md)「验证命令」 | [开发流程](./开发流程.md)

---

## 三层测试

| 命令 | 内容 | 耗时 |
|------|------|------|
| `npm run lint` | **ESLint** `no-undef`（页面脚本 + `src/` + 测试，95 个文件；`npm test` 已前置） | ~5s |
| `npm test` | **Vitest** 单元 / 回归（28 个文件，653 用例；先跑 lint） | ~3s |
| `npm run test:api` | API 端到端（`scripts/e2e-api.mjs`，临时目录 + 端口 3997，不碰真实数据） | ~5s |
| `npm run test:smoke` | 浏览器冒烟（`scripts/smoke-browser.mjs`，Playwright + 真实 Chrome：注册 → 登录 → 2D 战斗 12 回合，零 console 错误、零外网请求） | ~20s |

其它：`npm run test:watch`（监听）、`npm run test:coverage`（**当前未安装 `@vitest/coverage-v8`，需先 `npm i -D @vitest/coverage-v8`**）。

提交前至少跑 `npm test`（含 lint）；动了 `server.js` / 存档 / 充值再跑 `test:api`；动了场景、`index.html` 脚本顺序或资源加载再跑 `test:smoke`。

### 为什么有 lint

`node --check` 只查语法不查引用。2026-12 的 2D 迁移收口里，`qmap.js` 切文件时把 `const SEAM_OVERLAP = 240` 切丢了（9 处引用悬空，浏览器里地图场景 `ReferenceError`，游戏不可玩），`dungeon.js` 引用已删除的 `models.js::BATTLE_SCENES`——两者 `npm test` 都全绿（前者没沙箱测试，后者的测试沙箱自己塞了桩）。`eslint.config.js` 只开 `no-undef`：页面脚本是 `<script src>` 顺序加载、没有 import/export，所以项目全局（`EndlessCultivationGame` / `SIZES` / `QArt` …）按 `index.html` 的加载顺序登记成白名单。**新增顶层 class / `window.X` 时要在 `eslint.config.js` 的 `PROJECT` 表里登记**，否则会报。

---

## 目录结构（真实）

```
tests/
├── utils/                       # 测试工具（不是被测对象）
│   ├── loadRealGame.js          # 用 vm 加载真实 game.js / battle2d.js（可控 rAF + 时钟；PIXI 是空桩）
│   ├── loadBattle2d.js          # 用 vm 加载真实 qart / qfacing / qbar + battle2d 三件（记录式假 PIXI），mkGame / seedArt / setupScene
│   ├── MockFactory.js           # createTestPlayer / createTestEnemy / createTestSkill / createTestEquipment / sleep
│   ├── MockFactory.test.js      # ↑ 的形状自测
│   └── TestHelper.js            # createMockGame / createMockEventManager / wait
│
│   ── 以下：一个源码文件 ↔ 一个同名测试文件（docs/开发流程.md §3.3 / §9）──
├── game.test.js                 # game.js：calculateTotalLevel / createDifficultyButtons / performCraft / STAT_CAPS / addBattleLog
├── combat/
│   ├── CombatEngine.test.js     # src/combat/CombatEngine.js（含突破石掉落、多敌人 / AOE / 宠物）
│   ├── combatlogic.test.js      # combatlogic.js（closeBattleModal 顺序、battle:skill / victory / defeat 事件）
│   ├── battle2d.test.js         # battle2d.js（场景生命周期 / 动画时序 / 血条 / 多敌人 / 氛围层；也锁定 index.html 脚本顺序）
│   ├── battle2d-fx.test.js      # battle2d-fx.js（特效 / 抖屏 / 闪光）
│   └── battle2d-ui.test.js      # battle2d-ui.js（飘字 / tooltip / 技能按钮 / PetPreview2D）；fixture 见 utils/loadBattle2d.js
├── core/                        # EventManager、Progression、SaveMigration、PlayerStats（存档统计字段）、ConfigValidator、AuthPolicy（同名）
├── equipment/equipment.test.js  # equipment.js（生成 / 穿脱 / 属性公式）+ game.js 里经 equipmentSystem 的 equipItem
├── dungeon/dungeon.test.js      # dungeon.js（次数 / VIP / 完成奖励 / 难度 / 精英整池随机）
├── shop/jadeShop.test.js        # jadeShop.js（购买、重铸、装备箱、守卫不吞仙玉）
├── quest/dailyQuest.test.js     # dailyQuest.js
├── map/                         # map.js（卷轴布局 / 碰撞 / 寻路）、qmap.js（真实 initMapScene → buildScene 沙箱）、mapChapter.js（章节表 / 分布 / 切章 / 首通）
├── collection/                  # CollectionSystem（图鉴 + 副本敌人收集 + key 按可达集合推导）
├── server/                      # RechargeCodes（卡密）
├── ui/                          # UIManager、Toast、CollectionPanel（图鉴面板标签 / 立绘 / 计数）
├── audio/                       # AudioManager
│
└── regression/                  # 只放**跨文件契约**（单文件的回归并入同名测试文件）：attackEnemyNoFallback、combatRng、
                                 #   enemyHitCallback、qartQbar、sceneShellSplit、useSkillHealthBarRefresh
```

**命名规则**：测试文件名 = 被测源码文件名，一个源码文件只对应一个测试文件（不按主题拆分）。回归用例修好后并入同名测试文件；`tests/regression/` 只留跨两个以上源码文件的契约。测试文件不受 250 / 300 行限制。

---

## 怎么加载被测代码

项目没有打包器，根目录脚本通过 `<script>` 挂到 `window` / 全局原型上，**不能直接 `import`**。按文件类型选：

| 被测对象 | 方式 | 例子 |
|----------|------|------|
| `src/**` ES module | 直接 `import` | `import { CombatEngine } from '../../src/combat/CombatEngine.js'` |
| 根目录 `game.js` / `battle2d.js` 等 | `loadRealGame()` | `const { Game, flushRaf } = loadRealGame({ frameMs: 250, files: ['battle2d.js'] })` |
| `vipSystem.js` 等有 `module.exports` 兜底的 | `createRequire` 或 vm | — |
| 需要隔离的依赖 | 目前**没用** `vi.mock`；用 `Object.create(Game.prototype)` 造实例后按需打桩 | 见 `tests/combat/combatlogic.test.js`（`useSkill` 只在边界打桩） |

`loadRealGame` 返回 `{ Game, sandbox, flushRaf, clock }`：`Date.now()` 每读一次推进 `frameMs`，`requestAnimationFrame` 回调攒到 `flushRaf()` 一起执行——这是测 `battle2d.js` 动画时序的手段（见 `enemyHitCallback.test.js`）。

`loadRealGame` 的 `PIXI` 是空桩（只够让 `battle2d*.js` 的「PIXI 未加载则跳过」守卫通过）。要真的跑建场景，用 `tests/utils/loadBattle2d.js`：**记录式假 PIXI**（`FakeGraphics` 记录绘图调用、`FakeContainer` 记录 parent / children / destroy，元素级 DOM 也用同一个实现）+ 可控时钟 / rAF / 定时器，默认按 `index.html` 顺序加载 `qart / qfacing / qbar + battle2d 三件`，附 `mkGame()`（最小状态）/ `seedArt()`（两张地图两只怪的 QArt）/ `setupScene()`。三个 `battle2d*.test.js` 共用它。`tests/map/qmap.test.js` 另有一份（地图场景还补了 `document.getElementById('map-canvas')` 和 `Texture.from(canvas)`）。另注意 `sizes.js` 的顶层 `const SIZES` 是词法声明，**不是** sandbox 属性：脚本内可见、宿主要用 `vm.runInContext('SIZES', sandbox)` 取。

**`battle2d.js` 不是自足的**：`createBattleScene` 会调 `battle2d-ui.js` 的 `_b2dBuildSkillButtons` / `showBattleTooltip` / `hideBattleTooltip`，而 fx / ui 又用 `battle2d.js` 建的 `window.B2D`——所以沙箱里三件总是一起加载，测试文件按「被测」拆成三个同名文件即可。

沙箱默认带一个「什么元素都没有」的 `document`（`getElementById → null`，走源码的 `if (element)` 守卫）和透传宿主的 `setTimeout`（`vi.useFakeTimers()` 能接管）。源码在 vm 里跑，`vi.stubGlobal('document', …)` 挂的是宿主 `globalThis`、沙箱看不见——要断言「写到了哪个元素」就覆盖 `sandbox.document.getElementById`（见 `tests/dungeon/dungeon.test.js` 的 `fakeDom`）。`class X {}` 声明的模块（如 `dungeon.js`）加载后用 `vm.runInContext('X', sandbox)` 取。

**vm 实例不互通**：`loadRealGame()` 每调一次新建一个 sandbox，里面定义的 `Game` 永远在**它自己的** sandbox 里解析 `document` / `CombatEngine` / `eventManager`。给某个 `env.Game` 的方法提供 DOM 或全局，必须挂到**同一个** `env.sandbox` 上（`env.sandbox.eventManager = eventManager`、`env.sandbox.CombatEngine = CombatEngine`），不能挂到另一个 `loadRealGame()` 实例上，也不能指望 `vi.stubGlobal`。只有直接 `import` 进宿主的模块（如 `equipment.js`）才读 `globalThis`（`globalThis.SIZES` / `globalThis.CombatEngine`）。

---

## 写测试

```javascript
import { describe, test, expect, vi } from 'vitest';
import { createTestPlayer, createTestEnemy } from '../utils/MockFactory.js';

describe('伤害计算', () => {
  test('防御高于攻击时至少造成 1 点伤害', () => {
    const player = createTestPlayer({ attack: 10 });
    const enemy = createTestEnemy({ defense: 50 });
    const result = CombatEngine.calculatePlayerAttack(buildContext(player, enemy));
    expect(result.data.damage).toBe(1);
  });
});
```

**约定**
- 用 `vi.spyOn(CombatEngine, 'rng').mockReturnValue(0.99)` 控制命中 / 暴击 / 掉落判定（正式注入点，**不要**再 stub `Math.random`——引擎持有的是 `Math.random` 的引用副本，spy 不会生效）；`vitest.config.js` 已设 `restoreMocks: true`，不必手动 restore；直接赋值 `CombatEngine.rng = …` 的用例在 `afterEach` 里 `CombatEngine.resetRng()`
- 用 `vi.spyOn(console, 'error')` 断言「不该报错」或吞掉预期内的错误输出
- 测试名写行为（中文即可）：`'闪避后护盾效果应该保留'`
- 一个用例只测一件事；不要依赖执行顺序；不要 `vi.mock` 整个模块（现有用例都靠真实代码 + 打桩）
- 回归用例写进被测源码的同名测试文件（规则见上「目录结构」）；只有跨两个以上源码文件的契约才放 `tests/regression/`，文件名写契约（`sceneShellSplit.test.js` 对应「场景壳拆分」）
- **测真实代码，不测镜像**：不要把被测方法手抄进 mock 再断言 mock 发了事件——源码坏了测试照样绿。2026-12 清理的 `statCaps`（敌人侧封顶从未生效）、`addBattleLog` / `attackEnemy` / `battleEnd` / `useSkill` / `showDamage` / `showDodge` / `showEnergyChange`（后 7 个只 import 了 EventManager，被测方法全是手抄，其中 `showDodge` 测的 `battle:dodge` 事件源码里根本不存在）都是这样。要发事件就在 `sandbox` 上挂真实 `eventManager`（`src/core/EventManager.js` 的单例）。沙箱里塞的全局桩（如 `BATTLE_SCENES`）会掩盖源码对已删除模块的引用，能用 `loadRealGame` 就不要自己拼 ctx

---

## 回归测试流程（修 bug 必做）

1. 写一个**重现 bug** 的用例 → 跑 `npm test` 确认它**失败**
2. 修代码 → 再跑确认通过
3. **永远不要删回归用例**。它同时是「这个场景壳契约是什么」的活文档（`battle2d.test.js` 锁脚本顺序、`dungeon.test.js` 锁副本只复用 `_b2d` 壳不复用 `_qmap` 壳）
4. **修的是旧代码里的 bug、测试是新写的**时（不是修刚引入的回归），第 1 步改为「把 bug 手动放回去 → 确认新用例红 → 还原 → 绿」——否则你不知道这个用例到底能不能抓住那个 bug。2026-12 清理的假阳性测试（见「写测试」），每一个都是因为当初没做这一步
5. **改了老存档会走的路径（`loadGame` / 迁移 / 归一），一定要实机 reload 一次**——单测 fixture 往往一开始就把 `metadata` / 依赖系统塞齐，掩盖「加载顺序」这一类 bug。2026-12-20 经验曲线改造：单测全绿，实机重新登录直接「加载游戏失败」（`_migratePlayerProgress` 在 `fetchGameMetadata` 之前被调，读 `realmConfig` 崩）——**所有老玩家登录即崩**，单测一条都没抓到。写法：用 `delete g.metadata` 构造「metadata 没到」的时刻，锁「不崩、不夹 exp」
6. **反向验证工具不能并行跑**（`rv-edit.mjs` 共用 bak 会互相覆盖、恢复错文件——真出过一次：`EXP_BASE` 被留在注入值上）。串行跑，或确认工具已有串行锁
7. **改了「怪等级 / 经验 / 掉落」这一类数值公式，实机脚本里别用「玩家不会变」当前提**——新号一进游戏就在自动战斗，等到你断言时已经升了 1~2 级（`lv-check.mjs` 第一版断言「T=1 怪 ≤ 6」红：实际 T=2、怪 ≤ 7，行为对、断言错）。写法：断言用 `≤ s.T + 5` 这种相对式，或者先 `stopAutoBattle`
8. **实机脚本里「切章 / 进图后等固定毫秒再读 DOM」不可靠**——场景重建是异步的（`initMapScene` + 贴图加载，机器慢时远超 800ms），`lm-check.mjs` 第一版 ⑥ 就这样红过一次。写法：`page.waitForFunction(() => DOM 到了预期态, null, { timeout: 5000 })`，超时再报具体读到了什么
9. **写注释别用 `fa-xxx` 这种占位**——`fontAwesomeIcons.test.js` 扫全部源码里的 `fa-*` 字面量对照本地 CSS，注释里的占位名会被抓成「用了 Pro 图标」（`qchapter.js` 2026-12-20 真出过）。写成「fa- 前缀」
10. **「看着对」的渲染代码要有一个肉眼实验兜底**——`qmap.js` 的「Sprite 当 mask 做交叉淡化」写了注释、挂了 mask、单测锁了 `s.mask` 存在，**但 PixiJS 8 的 `sprite.mask` 走 stencil 只看 alpha>0**，渐变从来没渲染出来，靠雾带盖了 10 个版本才被玩家一句话戳破。验证渲染效果的办法：把两段 `tint` 成对比色（蓝 / 红）截图——是渐变就是对的，是硬切就是没生效。单测只能锁「结构」，**视觉契约要靠截图**
11. **「引用审计」查不出「没被引用」**——`audit-images.mjs --missing` 查的是「代码引用的文件在不在」，永远 0；玩家看到的「怪物没图」是反方向：某只怪**没有任何资源表引用它**（副本精英 `id = '精英矿石怪'`，`ENEMY_ART` 里当然没有）。所以资源覆盖要有**反向契约**：从「能生成的全集」（`enemyTypes` + 所有池子）出发，每一只都要走到「登记 → 文件在」（`artSlots.test.js`「敌人立绘覆盖」）。同理「图齐 ≠ 有图」：中间任何一段名字解析（中文名 → id）断了都白搭，端到端用真实 metadata 跑一遍（`dungeon.test.js` 遍历 4 本 × 3 难度查 `enemyUrl`），别用 `enemyTypes: []` 的 mock——那种 mock 恰好让「查不到走默认值」变成常态，bug 藏在下面
12. **「偶尔」= 状态被别处改了——实机用 `Object.defineProperty` 给可疑字段打 setter 桩记调用栈**——「BOSS 偶尔没攻击按钮」静态读代码三条链路都「看着对」，实机 timeline（每 250ms 快照 `_enemyTarget` / `_attackButtonEnemy`）一眼看出 `_enemyTarget` 在点选后 250ms 被清、按钮被路过怪抢走；setter 栈直接指到 `checkSceneMonsterCollision → showAttackConfirmation → _focusEnemyOnMap`。两条教训：① **注释里的承诺要验**（`_approachEnemy` 写着「走近时关注目标不会变——_enemyTarget 优先」，代码从来没做到；旧测试还把 bug 行为锁成了「走出感知范围 → 清掉」契约）；② 多个写者共用的状态（`_enemyTarget` 有 4 处写）要有一个「谁在什么条件下能写」的表，否则修一处漏一处
13. **玩家说「偶尔」+ 某一只特定怪 → 先查这只怪和别的怪有什么配置不同，再查通用逻辑**——v2.39 修完「按钮被路过怪抢走」后玩家说「周围怪清空了也不显示」，才回头查麒麟本体：`flying: true`，是整条链路里**唯一按怪物配置分支**的条件。通用逻辑的实机复现用的是当次随机抽到的 BOSS 山精（地面怪），恰好绕过了那个分支。教训：实机复现要用**玩家说的那只**（metadata 直接造），不要用随机刷出来碰巧像的；`Math.random()` 参与的条件（这里 `flyHeight`）要在它的**整个取值范围**两端各跑一次（y=8 过、y=22 挂 → 65% 概率）
14. **迁移坐标系时，只缩了一部分轴的尺度就是埋雷**——qmap 把交互距离全按 `heroUnits` 重算（`DETECTION_RANGE` / `COLLISION_THRESHOLD` / `FLY_COLLISION_THRESHOLD`），但 `position.y` / `GROUND_Y` / `BIRD_MIN~MAX` 还是 3D 时代的绝对值。任何一个「跨轴比较」（玩家 y vs 怪 y）都在拿两把不同的尺子量。删掉的判据应该是「2D 里这个轴还有没有状态变化」——玩家 y 从不离开地面，那所有基于 y 差的判定都是死代码带副作用
15. **平衡类数字只能来自脚本输出，不能心算**——2026-12-20 平衡重构一个会话里犯了三次、每次都是脚本抓出来的：① 设计文档写「T120 紫武 ≈ +200 攻」，模板基础攻其实是 5（心算按 10）→ 真实 +40；② 写「装备占裸身比例恒定」，实际是渐近（`≈ C × (0.92/G + 0.08)`，T80 12.9% → T2010 8.8%）；③ 写「T80 → T2010 收敛 ±3%」，实际 15%，只有 T631 → T2010 才 3.3%。规则：文档里每个「≈」都要能指到一条 `.oc-tmp/*.mjs` 的输出；脚本算完把数字**原样**抄进文档，不要「顺手四舍五入成整数」时再加工一次。更隐蔽的一类：**心算的时候输入本身就错了**（把玩家 T2010 防 77460 记成 7746、把怪攻当 36000 猜）——两个错叠在一起看起来像对的
16. **「模型 ↔ 真实实现」交叉验证抓的都是「模型对、实现错」**——`EnemyScaling.standardPlayerStats` 是 `game.js` 升级流程的复刻，21 个等级点逐一对拍才敢用；`SaveMigration._equivalentItemLevel` 二分出来的等价 T（level 1~6 → 1 / 46 / 89 / 133 / 176 / 217）单独用 vm 加载真实 `SaveMigration.js` 跑一遍（node 里 `import()` CJS 风格的 `module.exports` 文件拿到的是空对象，要 vm + `module` 进 context）。写法：模型函数边上写清「复刻自哪里、对拍了哪些点」，对拍用例用真实 `game.js` 走升级流程（`loadRealGame.js`），别用测试自己的 mock 属性表——那只是自己对自己
17. **全量套件一定要跑，哪怕你只改了一个模块**——装备缩放改 `calculateStatsFromTemplate` 的第 4 个参数时，先按 `grep` 找到 3 个调用方（生成 / 刷新 / 重铸），单模块 81/81 绿；全量一跑 `jadeShop.test.js` 红——`reforgeEquipment` 是**第 4 个**调用方（之前 grep 的是 `generateEquipment`，它是 `calculateStatsFromTemplate` 直接调）。另外删死代码前要 `grep` 两遍：调用方 + 「这个名字在测试里出现的位置」——删 `generateCraftedEquipment` 测试块时顺手把紧挨着的 `mkRealGame` / `GAME_SANDBOX` fixture 一起删了，40 条用例一起红。写法：删测试块先打印前后 10 行确认边界
18. **反向验证里的 `process.exit` 放在 `try` 里会跳过 `finally`**——`process.exit` 不展开栈，`finally` 的还原不会跑，源码被留在注入态（和第 6 条同类事故）。写法：`try` 里只给 `exitCode` 赋值，统一在 `finally` 之后 `process.exit(exitCode)`（`rv.mjs` 现在的样子）。唯一可以在 `try` 里直接退出的时机是「还没改任何文件」的参数校验
19. **按名字传参和按对象传参差一个 `.baseAttack`**——`raceTier(row, pool)` / `scaleEnemy(row, …)` 第一个参数是 `enemyTypes` 的**行对象**，临时脚本传了名字字符串 → `baseAttack` undefined → 回退中位 → 三档全是 1，差点当成 bug。另一个方向也出过：`analyze_balance.js` 的池子传了全局 `meta.enemyTypes`（不是本地图的 `mapEnemyMapping`），和 `map.js` 不同口径——脚本的 `!!` 契约标记全不可信（前期图全 weak、后期图全 strong）。**分析脚本和生产代码调同一个函数，参数口径必须一致**：把池子的解析写成一行同样的代码，并在脚本头部注释里写明「与 map.js 同口径」

---

## 2D 场景相关的测试手段

- `battle2d.test.js` / `battle2d-fx.test.js` / `battle2d-ui.test.js`：沙箱按 `index.html` 顺序加载真实的 `qart.js` / `qfacing.js` / `qbar.js` / `battle2d 三件`（记录式假 PIXI，fixture `tests/utils/loadBattle2d.js`）；`battle2d.test.js` 另读 `index.html` 断言加载顺序、`battle3d.js` / `models.js` 不再出现
- `qartQbar.test.js`：`qart.js` / `qfacing.js` / `qbar.js` 的行为契约（立绘分档、URL 三种 info 形状、朝向镜像、纹理缓存单次加载、血条残影 / 朴素模式）
- `sceneShellSplit.test.js`：源码级契约（文本扫描）——`battle3D` / `window.__*` / `_qmap` 标志 / `BATTLE_IMPL` / `initMap3DScene` 等 3D 时代命名不得回流；资源表只在 `qart.js`、朝向只在 `qfacing.js`、血条壳只在 `qbar.js`；战斗热路径无 debug `console.log`
- `map.test.js`：纯函数断言 2D 卷轴的三段布局 / 玩家边界（`SIZES.GROUND_Y` / `PLAYER_BOUNDARY`）、碰撞与寻路、场景壳复用
- `mapChapter.test.js`（2026-12-19，29 条）：章节表读取 / **每章分布 ≥ 1 普通 + 精英 + BOSS**（含配比下限和负境界保底）/ 切章 / 首通（断言真实 `player.exp` / `resources.spiritStones`，**不 mock 不存在的 `addExp`**）/ 边界触发（冷却 / 宗门 / 战斗中 / 末章）/ 真实 `game-metadata.js` ×10 图真实布点 24 只且 BOSS 在本章右段池。教训见 `TODO.md`：首通奖励第一版调了不存在的 `this.addExp()`，单测 mock 它才绿
- `enemyHitCallback.test.js` / `dungeon.test.js`：`loadRealGame` + 可控时钟，断言「命中回调在第几帧触发」「副本只复用 `_b2d` 壳不复用 `_qmap` 壳」
- 浏览器真实渲染（PixiJS、WebGL、立绘加载）**只能靠 `test:smoke`**，node 里测不到

---

## 覆盖率

`vitest.config.js` 的阈值：lines / functions / statements 60%，branches 50%（需先装 coverage provider）。目前**没有**覆盖率门禁接入提交流程，数值仅供参考。

已知薄弱覆盖：`vipSystem.js` 完全无测试；`qmap.js` 只有资源表 / 布局 / 场景壳选择被测到（`map.test.js` / `dungeon.test.js`），帧循环、分段刷新、小地图仅 smoke 间接覆盖；`mainQuest.js` / `petSystem.js` / `story-engine.js` / `realmSkillSystem.js` 仅少量或没有。

---

## 故障排查

- 单跑一个文件：`npx vitest run tests/regression/sceneShellSplit.test.js`
- 只跑名字匹配的用例：`npx vitest run -t "护盾"`
- 超时：默认 10s（`vitest.config.js`），单个用例可 `test('…', async () => { … }, 20000)`
- `combatRng.test.js`：`CombatEngine.rng` 注入契约（同 seed 同结果、源码无裸 `Math.random()`）+ `useSkill` 引擎不可用时快速失败（不扣蓝 / 不设防御 / 日志提示）
- `loadRealGame` 的用例若依赖动画帧，记得 `flushRaf()`，否则回调不会执行
- `restoreMocks: true` 在**每个用例结束后**还原所有 spy；同一用例内多次 `vi.spyOn(CombatEngine, 'rng').mockReturnValue(x)` 是允许的（后面的覆盖前面的），但用例之间不会保留

---

## CI

仓库**没有** `.github/workflows`。建议最小配置：push / PR 时 `npm install` → `npm test` → `npm run test:api`（smoke 需要浏览器，可只在 nightly 跑）。已记入 [TODO.md](../TODO.md)。

---

**记住**：每修一个 bug 就加一条回归用例，它既是保护网，也是「当时为什么这么改」的记录。🛡️
