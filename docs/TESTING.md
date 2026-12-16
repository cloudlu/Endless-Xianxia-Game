# 测试指南

**最后更新**: 2026-12-16
**相关文档**: [开发指南](./guides/development.md) | [REST API](./api/rest-api.md)「验证命令」 | [开发流程](./开发流程.md)

---

## 三层测试

| 命令 | 内容 | 耗时 |
|------|------|------|
| `npm test` | **Vitest** 单元 / 回归（41 个文件，623 用例） | ~3s |
| `npm run test:api` | API 端到端（`scripts/e2e-api.mjs`，临时目录 + 端口 3997，不碰真实数据） | ~5s |
| `npm run test:smoke` | 浏览器冒烟（`scripts/smoke-browser.mjs`，Playwright + 真实 Chrome：注册 → 登录 → 2D 战斗 12 回合，零 console 错误、零外网请求） | ~20s |

其它：`npm run test:watch`（监听）、`npm run test:coverage`（**当前未安装 `@vitest/coverage-v8`，需先 `npm i -D @vitest/coverage-v8`**）。

提交前至少跑 `npm test`；动了 `server.js` / 存档 / 充值再跑 `test:api`；动了场景、`index.html` 脚本顺序或资源加载再跑 `test:smoke`。

---

## 目录结构（真实）

```
tests/
├── utils/
│   ├── loadRealGame.js        # 用 vm 加载真实 game.js / battle2d.js（可控 rAF + 时钟）
│   ├── MockFactory.js         # createTestPlayer / createTestEnemy / createTestSkill / createTestEquipment / sleep
│   ├── TestHelper.js          # createMockGame / createMockEventManager / wait
│   └── example.test.js
├── combat/                    # CombatEngine、useSkill、attackEnemy、battleEnd、statCaps、MultiEnemyCombatEngine
│   └── battle2d.test.js       # 2D 战斗场景：也锁定 index.html 脚本顺序
├── core/                      # EventManager、Progression、SaveMigration、ConfigValidator、AuthPolicy
├── equipment/                 # equipmentSystem
├── dungeon/                   # dungeonCompletion
├── map/                       # scrollLayout（2D 卷轴布局）
├── regression/                # 已修复 bug 的回归（见下）
├── server/                    # RechargeCodes（卡密）
├── ui/                        # UIManager
├── audio/                     # AudioManager
└── collection/                # CollectionSystem
```

---

## 怎么加载被测代码

项目没有打包器，根目录脚本通过 `<script>` 挂到 `window` / 全局原型上，**不能直接 `import`**。按文件类型选：

| 被测对象 | 方式 | 例子 |
|----------|------|------|
| `src/**` ES module | 直接 `import` | `import { CombatEngine } from '../../src/combat/CombatEngine.js'` |
| 根目录 `game.js` / `battle2d.js` 等 | `loadRealGame()` | `const { Game, flushRaf } = loadRealGame({ frameMs: 250, files: ['battle2d.js'] })` |
| `vipSystem.js` 等有 `module.exports` 兜底的 | `createRequire` 或 vm | — |
| 需要隔离的依赖 | 目前**没用** `vi.mock`；用 `Object.create(Game.prototype)` 造实例后按需打桩 | 见 `tests/combat/useSkill.test.js` |

`loadRealGame` 返回 `{ Game, sandbox, flushRaf, clock }`：`Date.now()` 每读一次推进 `frameMs`，`requestAnimationFrame` 回调攒到 `flushRaf()` 一起执行——这是测 `battle2d.js` 动画时序的手段（见 `enemyHitCallback.test.js`）。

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
- 回归测试放 `tests/regression/`，文件名对应用例（`dungeonQmapScene.test.js` 对应「副本误复用地图壳」那次修复）

---

## 回归测试流程（修 bug 必做）

1. 写一个**重现 bug** 的用例 → 跑 `npm test` 确认它**失败**
2. 修代码 → 再跑确认通过
3. **永远不要删回归用例**。它同时是「这个场景壳契约是什么」的活文档（`battle2d.test.js` 锁脚本顺序、`dungeonQmapScene.test.js` 锁 `_qmap` 排除逻辑）

---

## 2D 场景相关的测试手段

- `battle2d.test.js`：沙箱按 `index.html` 顺序加载真实的 `qart.js` / `qfacing.js` / `qbar.js` / `battle2d*.js`（记录式假 PIXI），另读 `index.html` 断言加载顺序、`battle3d.js` / `models.js` 不再出现
- `qartQbar.test.js`：`qart.js` / `qfacing.js` / `qbar.js` 的行为契约（立绘分档、URL 三种 info 形状、朝向镜像、纹理缓存单次加载、血条残影 / 朴素模式）
- `sceneShellSplit.test.js`：源码级契约（文本扫描）——`battle3D` / `window.__*` / `_qmap` 标志 / `BATTLE_IMPL` / `initMap3DScene` 等 3D 时代命名不得回流；资源表只在 `qart.js`、朝向只在 `qfacing.js`、血条壳只在 `qbar.js`；战斗热路径无 debug `console.log`
- `scrollLayout.test.js`：纯函数断言 2D 卷轴的三段布局 / 玩家边界（`SIZES.GROUND_Y` / `PLAYER_BOUNDARY`）
- `enemyHitCallback.test.js` / `dungeonQmapScene.test.js`：`loadRealGame` + 可控时钟，断言「命中回调在第几帧触发」「副本只复用 `_b2d` 壳不复用 `_qmap` 壳」
- 浏览器真实渲染（PixiJS、WebGL、立绘加载）**只能靠 `test:smoke`**，node 里测不到

---

## 覆盖率

`vitest.config.js` 的阈值：lines / functions / statements 60%，branches 50%（需先装 coverage provider）。目前**没有**覆盖率门禁接入提交流程，数值仅供参考。

已知薄弱覆盖：`vipSystem.js`、`jadeShop.js`、`dailyQuest.js` 完全无测试；`qmap.js` 只有资源表 / 布局 / 场景壳选择被测到（`scrollLayout` / `dungeonQmapScene`），帧循环、分段刷新、小地图仅 smoke 间接覆盖；`mainQuest.js` 仅少量。

---

## 故障排查

- 单跑一个文件：`npx vitest run tests/regression/sceneShellSplit.test.js`
- 只跑名字匹配的用例：`npx vitest run -t "护盾"`
- 超时：默认 10s（`vitest.config.js`），单个用例可 `test('…', async () => { … }, 20000)`
- `combatRng.test.js`：`CombatEngine.rng` 注入契约（同 seed 同结果、源码无裸 `Math.random()`）+ `useSkill` 引擎不可用时快速失败（不扣蓝 / 不设防御 / 日志提示）
- `loadRealGame` 的用例若依赖动画帧，记得 `flushRaf()`，否则回调不会执行
- `restoreMocks: true` 会还原 **所有** spy——同一用例内 `mockReturnValue` 之后又调了别的方法，返回值可能已被重置

---

## CI

仓库**没有** `.github/workflows`。建议最小配置：push / PR 时 `npm install` → `npm test` → `npm run test:api`（smoke 需要浏览器，可只在 nightly 跑）。已记入 [TODO.md](../TODO.md)。

---

**记住**：每修一个 bug 就加一条回归用例，它既是保护网，也是「当时为什么这么改」的记录。🛡️
