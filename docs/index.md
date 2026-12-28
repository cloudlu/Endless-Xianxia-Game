# 文档中心

无尽修仙项目文档索引。**最后更新**: 2026-12-28

> 原则：一份主题一份文档，只写现状；过程性报告不进 docs，结论进 CHANGELOG。规则见 [开发流程.md §4](./开发流程.md)。
> **归档**：旧实施记录 / 旧设计 / 过期评审在 [archive/](./archive/)——**只增不改**的历史快照，不随代码演进维护；新人不需要读。

---

## 快速导航

### 入口
- [README.md](../README.md) — 项目总览、技术栈、快速开始、架构现状与已知技术债
- [开发流程.md](./开发流程.md) — 六步法、设计/实现 Review 清单、文档同步硬要求、禁忌清单 ⭐
- [CHANGELOG.md](../CHANGELOG.md) — 权威更新日志（2026-12 段含 3D→2D 迁移全过程）
- [TODO.md](../TODO.md) — 待办（已按当前代码状态清理）

### 系统设计（`systems/`）
| 文档 | 内容 |
|------|------|
| [技能系统](./systems/skill-system.md) | 24 个技能树、伤害公式、境界压制 |
| [地图系统](./systems/map-system.md) | 境界需求、传送点、移动成本、**2D 卷轴呈现层**（`qmap.js`）、**世界结构终局 27 图**（四世界 / 新怪波次 / 剧情衔接）、**如何扩展新图**操作步骤 |
| [副本系统](./systems/dungeon.md) | 4 个副本 × 3 难度、奖励公式、VIP 次数 / 扫荡、场景复用规则 |
| [VIP 与充值](./systems/vip-system.md) | 一次性卡密、管理脚本、VIP 12 级加成、仙玉商店 |
| [平衡性](./systems/balance.md) | 现行属性 / 伤害 / 暴击 / 韧性公式（历史重构记录与调整历史在 [archive/](./archive/)） |
| [主线剧情与任务](./systems/main-story.md) | 110 个剧情场景、选项 / 好感度 / flag、模板任务、每日任务 |
| [安全设计](./systems/security.md) | 信任模型、认证、token、限流、静态白名单、原子写、存档天花板 |
| [音效](./systems/audio-system.md) · [图鉴](./systems/collection-system.md) | Web Audio 合成参数表；装备后缀池与全解锁奖励 |
| [战斗表现](./systems/battle-presentation.md) | 技能语音（TTS / 预录，S6a 男女声 + 喝声层接口 + 录音指南 §十四）· 每技能音效 · 六种技能运动模式 · 命中特效 + 技能光效叠贴图（13 张全部在用）· S8 打击感包（hit-stop / 姿态 / 远程增强）· **§二十 两帧跑动循环**（地图「飘」根治）· **§二十一 打击感定案**（光柱语言 / 爆点退场 / 战斗时钟域）。各轮实施记录在 [archive/](./archive/) |

### 开发指南（`guides/`）
| 文档 | 内容 |
|------|------|
| [开发指南](./guides/development.md) | 环境搭建、项目结构、脚本加载顺序、调试 |
| [战斗架构](./guides/combat-architecture.md) | CombatEngine ↔ combatlogic 分层现状、已知断层、新逻辑怎么放 |
| [事件系统](./guides/event-system.md) | EventManager API、现有事件表、死监听清单、UIManager 节流、加载顺序陷阱 |
| [测试指南](./TESTING.md) | 三层测试、真实目录、`loadRealGame` 用法、回归流程 |
| [贡献指南](./guides/contributing.md) | 提交流程与审核标准 |

### API / UI / 美术
- [REST API](./api/rest-api.md) — 接口文档与验证命令
- [UI 设计](./ui/design.md) — 主界面、战斗弹窗（2D）、模态框规范
- [美术资源总览](./art.md) — 10 个剧情角色立绘清单；Q 版地图 / 角色 / 怪物 / 灵宠的生成提示词、规格、处理脚本

### 归档（`archive/`）——历史快照，只增不改
> 新人不需要读；查「某轮当时怎么做的」才来。迭代结论一律看 [CHANGELOG](../CHANGELOG.md)。
| 文件 | 内容 |
|------|------|
| [battle-presentation-实施记录](./archive/battle-presentation-实施记录.md) | S2~S5 / S8.1~S8.3 各轮实施记录、旧 3D 光效对照、3D 时代效果类型表、更新历史 |
| [balance-重构全量与迭代历史](./archive/balance-重构全量与迭代历史.md) | 2026-12 平衡重构全量设计稿（已落地）、平衡性调整历史 |
| [ui-design-旧配色与迭代历史](./archive/ui-design-旧配色与迭代历史.md) | v1.x 旧配色（已废弃）、UI 更新历史 |
| [balance-review-2026-07](./archive/balance-review-2026-07.md) | 2026-07 平衡评审快照（已知未修平衡问题清单） |
| [art-longscroll-prompts](./archive/art-longscroll-prompts.md) | 地图长卷生成提示词库（历史波次） |
| [art-pose-prompts](./archive/art-pose-prompts.md) | 姿势立绘生成提示词库（历史波次） |
| [world-expansion-后续境界路线图](./archive/world-expansion-后续境界路线图.md) | 炼虚 → 渡劫设计锚点（只设计不实现；接入时每境界一个独立批次） |

---

## 按主题查找

| 我要改… | 看这些 |
|---------|--------|
| 战斗数值 / 公式 | [balance.md](./systems/balance.md) → [combat-architecture.md](./guides/combat-architecture.md) → `src/combat/CombatEngine.js` |
| 战斗表现（动画 / 飘字 / 特效） | [ui/design.md](./ui/design.md)「战斗弹窗」→ `battle2d.js` / `battle2d-fx.js` / `battle2d-ui.js` → [CHANGELOG](../CHANGELOG.md) 2026-12「战斗场景改为 2D」 |
| 探险地图（卷轴 / 分段 / 小地图） | [map-system.md](./systems/map-system.md)「2D 卷轴呈现层」→ `map.js`（逻辑）/ `qmap.js`（渲染） |
| 技能 | [skill-system.md](./systems/skill-system.md) → `game-metadata.js::realmSkills` → `combatlogic.js::useSkill` |
| 装备 / 背包 / 合成 | `equipment.js`、`game.js`（装备弹窗）；后缀池设计见 [collection-system.md](./systems/collection-system.md) |
| 副本 | [dungeon.md](./systems/dungeon.md) → `dungeon.js`、`game-metadata.js::resourceDungeons` |
| 充值 / VIP / 仙玉商店 | [vip-system.md](./systems/vip-system.md) → `src/server/RechargeCodes.js`、`scripts/recharge-codes.mjs` |
| 任务 / 剧情 | [main-story.md](./systems/main-story.md) → `mainQuest.js` / `dailyQuest.js` / `story-*.js` |
| 事件 / UI 刷新 | [event-system.md](./guides/event-system.md) |
| 存档 / 账号 / 限流 | [security.md](./systems/security.md) → `server.js`、`src/core/AuthPolicy.js`、`SaveMigration.js` |
| 脚本加载顺序 / 新增文件 | [development.md](./guides/development.md)「脚本加载顺序」+ `tests/combat/battle2d.test.js` 锁顺序（表现层三件各有同名测试文件） |
| 美术资源（生成 / 抠图 / 命名） | [art.md](./art.md) → `scripts/art/build_assets.py` → `qart.js::MAP_ART / ENEMY_ART / HERO_ART`（朝向表 `qfacing.js::ART_FACING`） |

---

## 学习路径

1. **新人**：README → development.md（跑起来）→ 开发流程.md → 改一个小数值走一遍流程
2. **改战斗**：balance.md（公式）→ combat-architecture.md（放哪一层）→ `tests/combat/CombatEngine.test.js`（怎么测）
3. **改表现**：ui/design.md → `battle2d.js` 顶部的 `B2D` 常量块 → `tests/combat/battle2d.test.js`（壳契约）

---

## 文档维护规则

| 改动 | 必须同步 |
|------|----------|
| 任何代码改动 | `CHANGELOG.md` `[Unreleased]` |
| 新增 / 删除文件、改加载顺序 | `README.md` 项目结构 + `guides/development.md` |
| API | `api/rest-api.md` |
| 配置结构（`game-metadata.js`） | 对应 `systems/*.md` 的 schema 段 |
| 2D 场景壳（`mapScene` / `battleScene`）形状 / 回调时序 | `guides/combat-architecture.md` + `systems/map-system.md` + `tests/regression/sceneShellSplit.test.js` |
| 测试数量 | `README.md`、`TESTING.md`、`api/rest-api.md`「验证命令」三处一致 |

删掉一份文档前，先 `grep -rn "<文件名>" docs README.md` 确认没有死链。
