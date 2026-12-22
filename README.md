# 无尽修仙 (Endless Cultivation)

<div align="center">

![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)
![Platform](https://img.shields.io/badge/platform-Web-orange.svg)

**一个基于 PixiJS 的 2D Q 版国风修仙放置网页游戏**

[功能特性](#功能特性) • [快速开始](#快速开始) • [系统说明](#系统说明) • [技术架构](#技术架构)

</div>

---

## 📖 目录

- [项目简介](#项目简介)
- [功能特性](#功能特性)
- [技术栈](#技术栈)
- [快速开始](#快速开始)
- [项目结构](#项目结构)
- [核心系统](#核心系统)
- [游戏机制](#游戏机制)
- [API 文档](#api-文档)
- [开发指南](#开发指南)
- [部署说明](#部署说明)
- [常见问题](#常见问题)

---

## 🎮 项目简介

**无尽修仙 (Endless Cultivation)** 是一款以修仙为题材的 2D Q 版国风放置网页游戏。玩家从"武者境"开始修炼，通过战斗、升级技能、装备强化等方式不断提升境界，最终达到"化神境"的巅峰。

### 核心玩法
- 🗡️ **回合制战斗**：策略性的技能释放和战斗系统
- 🎯 **技能树系统**：6大境界 × 4系技能树 = 24个技能树，96个技能等级
- ⚔️ **装备系统**：武器、护甲、头盔、下裳、靴子、灵宝、法器、护符共8种装备
- 🗺️ **2D 卷轴地图探索**：PixiJS 绘制的 2.5D 横版卷轴（10 张地图 × 3 段手绘风场景），2.5 头身 Q 版立绘，实时战斗
- 💾 **云端存档**：基于 Node.js 的后端服务，支持用户注册、登录、存档

---

## ✨ 功能特性

### 用户系统
- ✅ 用户注册与登录
- ✅ 密码加密存储（bcrypt）
- ✅ Token 认证机制
- ✅ 角色性别选择
- ✅ 管理员权限系统

### 战斗系统
- ✅ 回合制战斗机制
- ✅ 2D Q 版战斗场景（PixiJS 立绘 + 程序化动效）
- ✅ 技能特效与音效
- ✅ 自动战斗模式
- ✅ 战斗日志记录

### 技能系统
- ✅ 24个技能树（6境界 × 4系）
- ✅ 96个技能等级
- ✅ 4种技能类型：攻击、防御、恢复、特殊
- ✅ 技能升级与解锁机制
- ✅ 技能特效与音效

### 装备系统
- ✅ 8种装备槽位：武器、护甲、头盔、下裳、靴子、灵宝、法器、护符
- ✅ 装备品质：白、蓝、紫、金、彩 5种品质
- ✅ 装备前缀按境界×品质分级（30种前缀组合）
- ✅ 装备强化系统（精炼等级 0-10级）
- ✅ 装备属性刷新与合成
- ✅ 装备属性加成

### 资源系统
- ✅ 木材、铁矿、水晶等资源
- ✅ 自动资源采集
- ✅ 资源存储上限机制
- ✅ 资源交易与购买

### 地图系统
- ✅ 2D 卷轴地图探索（10 张地图 × 3 段）
- ✅ 7x7 小地图显示（43+ 敌人/地图）
- ✅ 怪物生成与分布
- ✅ 区域探索
- ✅ 空中飞行敌人（鸟类、幽灵类）
- ✅ 点击移动碰撞检测
- ✅ 小地图点击跑向敌人

### 剧情与任务系统
- ✅ 主线剧情播放（打字机效果、角色立绘、分支选项）
- ✅ 任务间叙事节拍（按境界/地图条件随机触发，不打断节奏）
- ✅ 主线任务（境界推进触发剧情）[mainQuest.js](mainQuest.js)
- ✅ 日常任务系统 [dailyQuest.js](dailyQuest.js)
- ✅ 角色好感度/关系等级（影响支线解锁）[affinitySystem.js](affinitySystem.js)

### 养成与经济系统
- ✅ 副本系统（多难度波次，含精英/BOSS）[dungeon.js](dungeon.js)
- ✅ 宠物/灵兽系统（2D 立绘预览、战斗展示、3 段进化）[petSystem.js](petSystem.js)
- ✅ 图鉴/收藏系统（怪物、装备、宠物收集）[collectionSystem.js](collectionSystem.js)
- ✅ 装备图鉴记录（击败敌人自动入册）
- ✅ VIP 与充值系统 [vipSystem.js](vipSystem.js)
- ✅ 灵玉商店 [jadeShop.js](jadeShop.js)
- ✅ 程序化音效合成 [audio-synthesizer.js](audio-synthesizer.js)
- ✅ 大地图章节 BGM（10 图 × 3 章各一首，切图/切章/进出战斗自动切换）+ 战斗 BGM（6 首随机池 + 4 副本专属曲）[src/audio/MapBgm.js](src/audio/MapBgm.js)

---

## 🛠️ 技术栈

### 前端
- **HTML5** - 页面结构
- **CSS3** - 样式设计
- **JavaScript (ES6+)** - 游戏逻辑
- **PixiJS 8** - 2D 渲染引擎（地图卷轴 + 战斗场景 + 灵宠预览）
- **Tailwind CSS** - UI 框架
- **Font Awesome** - 图标库

### 后端
- **Node.js** - 运行环境
- **Express.js** - Web 框架
- **bcrypt** - 密码加密
- **CORS** - 跨域支持

### 数据存储
- **JSON 文件系统** - 用户数据与游戏存档（`users/`、`saves/`，运行时生成）

### 开发与测试
- **Vitest** - 单元/回归测试（653 用例 / 28 个文件，`npm test` 运行；先过 lint。测试文件与被测源码同名，见 `docs/TESTING.md`）
- **ESLint** - 只开 `no-undef`（页面脚本顺序加载、无 import，所以项目全局在 `eslint.config.js` 里登记成白名单；`npm run lint`）
- **纯原生 ES6+** - 无打包工具，脚本通过 `<script>` 直接加载，类挂载到 `window.*`

---

## 🚀 快速开始

### 前置要求

- Node.js >= 14.0.0
- npm >= 6.0.0
- 现代浏览器（支持 WebGL）

### 安装步骤

1. **克隆项目**
   ```bash
   git clone <your-repository-url>
   cd endlessWinter
   ```

2. **安装依赖**
   ```bash
   npm install
   ```

3. **启动服务器**
   ```bash
   npm start
   # 或
   node server.js
   ```

4. **访问游戏**
   
   打开浏览器访问：`http://localhost:3002`

### 首次运行

1. 点击"注册"按钮创建账号
2. 填写用户名、密码和性别
3. 登录后即可开始游戏

---

## 📁 项目结构

> **注意**：所有源文件平铺在仓库根目录，没有 `js/` 或 `server/` 子目录。

```
endlessWinter/
├── 📄 index.html              # 主游戏页面（含 UI 与脚本引用）
├── 📄 login.html              # 登录/注册页面
├── 🖥️ server.js               # Express 服务器（账号 + JSON 云存档）
│
├── 🎮 game.js                 # 游戏核心逻辑（主类，~8500 行）
├── ⚔️ combatlogic.js          # 战斗应用/UI 层（调用 CombatEngine；~1850 行）
├── 🎨 battle2d.js / battle2d-fx.js / battle2d-ui.js  # 2D Q 版战斗场景（PixiJS；壳挂在 this.battleScene）
├── 🖼️ qart.js / qfacing.js / qbar.js  # 2D 表现层共享：资源表 / 立绘朝向 + 纹理缓存 / 血条壳（地图和战斗都用）
├── 🗺️ map.js                  # 探险地图逻辑层（怪物分布 / 寻路 / 碰撞；~1470 行）
├── 🖼️ qmap.js                 # 2D Q 版卷轴地图渲染层（PixiJS，覆盖 map.js 的呈现方法；~1200 行）
├── 🎯 realmSkillSystem.js     # 境界技能系统
├── ⚙️ equipment.js            # 装备系统
├── 🏯 dungeon.js              # 副本系统
├── 📜 mainQuest.js            # 主线任务 + 剧情触发
├── 📅 dailyQuest.js           # 日常任务
├── 💎 jadeShop.js             # 灵玉商店
├── 🐾 petSystem.js            # 宠物/灵兽系统
├── 📚 collectionSystem.js     # 图鉴/收藏系统
├── 🤝 affinitySystem.js       # 角色好感度系统
├── 🎬 story-engine.js         # 剧情播放引擎（打字机/分支/立绘）
├── 📖 story-data.js           # 剧情数据（从 metadata 抽离）
├── 🎭 story-beat-engine.js    # 任务间叙事节拍引擎
├── 📐 sizes.js                # 地图坐标基准（MAP_HALF_WIDTH / GROUND_Y）、碰撞阈值、背包容量
├── 🔊 audio.js / audio-synthesizer.js         # 音效与合成
├── 👑 vipSystem.js            # VIP 系统
├── 📊 game-metadata.js        # 游戏元数据（技能/装备/敌人配置）
│
├── 📂 src/                    # 重构后的新架构（纯函数 + 事件驱动）
│   ├── ⚙️ combat/             #   纯函数战斗引擎 + 上下文构建器
│   ├── 🎙️ core/EventManager.js #  事件总线
│   ├── 🖥️ ui/UIManager.js     #   细粒度 UI 更新管理
│   └── 🔊 audio/AudioManager.js
│
├── 📂 tests/                  # Vitest 测试套件（653 用例；一个源码文件 ↔ 一个同名测试文件）
├── 📂 docs/                   # 项目文档（系统 / 指南 / 开发流程 / 测试）
├── 📂 Images/                 # 游戏图片（装备/角色/技能图标；Images/qstyle/ 为 Q 版立绘与地图分段）
├── 📂 assets/                 # 静态资源（音效、剧情人物立绘）
├── 📂 lib/                    # 第三方库（PixiJS、Tailwind、Font Awesome，均本地化）；lib/fonts/ 为圆体子集（资源圆体，OFL）
│
├── 📂 saves/  📂 users/       # 运行时数据（已 gitignore）
├── 📂 config/  📂 data/       # 配置与 token（已 gitignore）
├── 📄 package.json / vitest.config.js / eslint.config.js / server.js
└── 📄 README.md / TODO.md / CHANGELOG.md
```

---

## 🎯 核心系统

### 1. 技能树系统

游戏共有 **6个境界**，每个境界包含 **4个技能树**，共计 **24个技能树**，**96个技能等级**。

#### 境界划分
| 境界 | 等级 | 解锁条件 |
|------|------|----------|
| 武者境 | 0 | 初始解锁 |
| 炼气境 | 1 | 完成武者境修炼 |
| 筑基境 | 2 | 完成炼气境修炼 |
| 金丹境 | 3 | 完成筑基境修炼 |
| 元婴境 | 4 | 完成金丹境修炼 |
| 化神境 | 5 | 完成元婴境修炼 |

#### 技能类型
- **攻击型**：造成伤害，倍率递增
- **防御型**：减少伤害，百分比递增
- **恢复型**：恢复生命值，百分比递增
- **特殊型**：特殊效果（如暴击、吸血等）

#### 技能升级
- 每个技能树有4个等级（Lv.1 - Lv.4）
- 需要满足境界要求和阶段要求
- 消耗灵力（能量）释放技能
- 技能等级越高，效果越强

**详细设计文档**：参见 [docs/systems/skill-system.md](./docs/systems/skill-system.md)

---

### 2. 装备系统

#### 装备槽位（8种）
| 槽位 | 定位 | 核心属性 |
|------|------|----------|
| **武器** | 物理攻击主输出 | 攻击、速度、幸运、暴击率 |
| **护甲** | 身体防护 | 防御、生命、速度、闪避率 |
| **头盔** | 头部防护 | 防御、生命、幸运、精准 |
| **下裳** | 下身防护 | 防御、生命、速度、韧性 |
| **靴子** | 足部防护 | 防御、幸运、速度、移速 |
| **灵宝** | 修炼辅助 | 幸运、生命、灵力恢复、速度 |
| **法器** | 战斗强化 | 攻击、防御、生命、暴击率 |
| **护符** | 佩戴型护身物 | 幸运、生命、速度、灵力恢复 |

#### 装备品质
- 白色（1条属性）→ 蓝色（2条）→ 紫色（3条）→ 金色（4条）→ 彩色（5条）

#### 装备命名
- 前缀按**境界×品质**分级：武者期白色装备为"凡铁剑"，化神期彩色为"造化剑"
- 后缀修仙化：飞履、仙裳、灵符、灵珠等

#### 装备强化
- **精炼等级**：0-10级
- **精炼效果**：每级提升装备属性百分比
- **精炼消耗**：金币 + 材料

#### 装备商店
- 使用资源购买装备
- 不同装备有不同的属性加成
- 稀有度系统（普通、稀有、史诗、传说）

---

### 3. 战斗系统

#### 战斗流程
1. 玩家选择技能
2. 计算伤害（基础伤害 × 技能倍率 × 装备加成）
3. 应用防御减伤
4. 扣除生命值
5. 检查战斗结果

#### 战斗模式
- **手动战斗**：玩家主动选择技能
- **自动战斗**：AI自动选择最优技能
- **快速战斗**：跳过动画，快速结算

#### 战斗场景
- 2D Q 版立绘 + 程序化动画（冲刺 / 受击 / 倒地 / 飞行怪悬浮）
- 多敌人扇形站位、血条 / 灵力条 / 防御护盾
- 程序化技能特效（PIXI.Graphics）+ 镜头震动 / 闪光 + 伤害数字叠层
- 血条与状态显示

---

### 4. 资源系统

#### 资源类型
- **木材（Wood）**：基础建设材料
- **铁矿（Iron）**：装备打造材料
- **水晶（Crystal）**：高级强化材料
- **金币（Gold）**：通用货币

#### 资源获取
- 自动采集（每秒增长）
- 战斗掉落
- 任务奖励
- 商店购买

#### 资源上限
- 每种资源有存储上限
- 升级仓库提升上限
- 超过上限不再增长

---

### 5. 用户系统

#### 用户数据
```javascript
{
  username: "玩家用户名",
  password: "加密后的密码",
  gender: "male/female",
  role: "player/admin",
  playerData: {
    level: 等级,
    exp: 经验值,
    realm: 境界,
    stage: 阶段,
    // ... 更多属性
  }
}
```

#### 认证流程
1. 用户注册/登录
2. 服务器生成 Token
3. 客户端保存 Token
4. 每次请求携带 Token
5. 服务器验证 Token 有效性

---

## 🏗️ 架构现状（重构进行中）

项目正在从「单文件大类」向「分层 + 事件驱动」架构迁移，`src/` 是重构后的新区：

### 三层战斗架构
```
combatlogic.js        应用/UI 层：动画、特效、状态应用（副作用）
    ↓ 调用
CombatContextBuilder  上下文层：把 game 对象转成纯数据
    ↓ 传递
src/combat/CombatEngine.js  纯函数层：伤害/命中/暴击计算，无副作用、可测试
```

- 战斗核心计算已迁至 [src/combat/CombatEngine.js](src/combat/CombatEngine.js)
- 副作用与 UI 方法按设计保留在 `combatlogic.js`
- 分层现状、已知断层与新逻辑放置规则见 [docs/guides/combat-architecture.md](docs/guides/combat-architecture.md)
- ⚠️ **迁移未完全生效**：`attackEnemy` / `useSkill` 已切到 CombatEngine，但 `enemyDefeated` / `playerDefeated` / `processBuffsAtTurnStart` / `processBuffDecay` 因 combatlogic.js 同名 prototype 覆盖，实际仍跑老 inline 路径（相应的 game.js 包装器死代码已清理）。后续真正切到 CombatEngine 是未尽事项。
- 开发流程规范见 [docs/开发流程.md](docs/开发流程.md)（六步法、SOLID 检查、文档同步硬要求）

### 事件驱动 UI
- [src/core/EventManager.js](src/core/EventManager.js) - 事件总线
- [src/ui/UIManager.js](src/ui/UIManager.js) - 细粒度 UI 更新 + 节流，替代高频全量刷新
- 任务、日常、收藏、装备、升级、突破等系统均通过事件解耦；现有事件表与死监听清单见 [docs/guides/event-system.md](docs/guides/event-system.md)

### 启动配置自检
- [src/core/ConfigValidator.js](src/core/ConfigValidator.js) - 启动时校验 metadata 引用完整性（enemyTypes 唯一性、mapEnemyMapping/dungeons 引用存在、boss 剧情 scene 存在、技能树 levels、数值范围），report-only 不阻断。曾一举挖出花仙子 name 碰撞等潜伏问题。

### 属性封顶
- `EndlessCultivationGame.STAT_CAPS` 对暴击率(≤0.75)/闪避(≤0.50)/命中(≤0.95)/暴抗(≤0.60) 封顶，防装备+境界+VIP+buff 叠加破平衡。

### 装备属性公式
- **唯一入口** `EquipmentSystem.calculateStatsFromTemplate()`（`equipment.js`）：掉落生成 / 刷新 / 仙玉商店重铸 / 合成四条路径共用；百分比属性（`EquipmentSystem.PERCENTAGE_STATS`）按 `base × pctMultiplier × pctFactor` 算、不乘等级。随机源 `CombatEngine.rand()`，洗牌 `CombatEngine.shuffle()`（均匀 Fisher–Yates）。配置表由 `ConfigValidator` 规则 9 校验。

### 已知技术债
- `game.js` 仍是 ~8400 行的「上帝类」，是后续拆分的重点
- **场景壳已拆成两个属性、表现层共享部分已抽出**（2026-12-16）：`this.mapScene`（qmap 地图壳）/ `this.battleScene`（battle2d 战斗壳），互斥存在，调用方不再读 `_qmap` / `_b2d` 标志；资源表 / 立绘 URL / 朝向 / 纹理缓存 / Vec3 / 血条壳收在 `qart.js` / `qfacing.js` / `qbar.js`，`window.__*` 全局归零，qmap 不再覆盖 battle2d 的血条方法（`tests/regression/sceneShellSplit.test.js` + `qartQbar.test.js` 锁定）。遗留：`qmap.js` 800 行 / `battle2d.js` 1063 行仍偏大。详见 [docs/开发流程.md](docs/开发流程.md) §7 阶段 4
- 后端用 JSON 文件存储，存在并发写入风险，不可横向扩展
- 立绘/地图原图（png/jpg）已 gitignore，只提交 webp；大文件若再多应改用 Git LFS 或 CDN
- 战斗判定 + 装备生成 / 商店 / 每日任务已种子化（`CombatEngine.rng`，2026-12-16）；`map.js` / `dungeon.js` 的怪物属性生成仍直接 `Math.random()`；暴击/minDamage 公式不对称、单体 / 多体奖励结算各写一遍等见 [docs/systems/balance-review-2026-07.md](docs/systems/balance-review-2026-07.md)

---

## 🎲 游戏机制

### 境界压制
高境界 Lv.1 > 低境界 Lv.4

### 属性系统
- **生命值（HP）**：角色生命，归零则失败
- **灵力（Energy）**：释放技能消耗
- **攻击力（Attack）**：伤害基础
- **防御力（Defense）**：减伤基础
- **速度（Speed）**：行动顺序

### 成长曲线
- **经验值**：战斗获得，升级需要
- **境界提升**：完成特定条件解锁
- **技能点**：升级获得，用于技能升级

### 战斗公式
```
最终伤害 = (基础攻击 × 技能倍率 × 装备加成) × (1 - 防御减伤率)
```

---

## 🌐 API 文档

### 认证 API

#### 注册
```
POST /api/register
Body: { username, password, gender }
Response: { success: true, token, user }
```

#### 登录
```
POST /api/login
Body: { username, password }
Response: { success: true, token, user }
```

### 游戏 API

#### 获取游戏元数据
```
GET /api/metadata
Headers: { Authorization: "Bearer <token>" }
Response: { success: true, metadata }
```

#### 保存游戏
```
POST /api/save
Headers: { Authorization: "Bearer <token>" }
Body: { gameState }
Response: { success: true }
```

#### 加载游戏
```
GET /api/load
Headers: { Authorization: "Bearer <token>" }
Response: { success: true, gameState }
```

#### 充值卡密
```
GET  /api/recharge/packages   Headers: { Authorization: "Bearer <token>" }
POST /api/recharge            Headers: { Authorization: "Bearer <token>" }
                              Body: { code: "ABCD-EFGH" }
                              Response: { success, jade, totalJade, message, vipLevel, vipLeveledUp }
```
卡密一次性、全局唯一（每张只能兑换一次，不分用户），文件 `config/vipcode.json`（按 `DATA_ROOT` 定位）。管理只走命令行、不暴露 HTTP 接口：

```bash
node scripts/recharge-codes.mjs gen   --jade 60,360,6480 --count 3   # 按档位批量生成（每档 3 张）
node scripts/recharge-codes.mjs list                                 # 用量（按档位分组）
node scripts/recharge-codes.mjs list --unused                        # 只列未用的卡
node scripts/recharge-codes.mjs revoke ABCD-EFGH                    # 作废未用的卡
node scripts/recharge-codes.mjs revoke ABCD-EFGH --used             # 撤销已用卡：恢复为可用；存档需按提示手动回滚
```

---

## 💻 开发指南

### 代码规范
- 使用 ES6+ 语法
- 类和模块化开发
- 统一的元数据管理（game-metadata.js）
- 清晰的注释

### 添加新技能
1. 在 `game-metadata.js` 中添加技能数据
2. 配置技能参数（伤害倍率、消耗等）
3. 添加技能图标到 `Images/skills/`
4. 测试技能平衡性

### 添加新装备
1. 在 `game-metadata.js` 的 `equipmentSlotConfig` 中添加槽位配置
2. 在 `equipmentTemplates` 中添加装备模板（属性、后缀）
3. 准备装备图片到 `Images/` 目录
4. 所有系统自动适配（合成、精炼、掉落、UI等）

### 调试技巧
```javascript
// 在浏览器控制台中
game.persistentState   // 持久化状态（玩家/存档数据，会被保存）
game.transientState    // 临时状态（当前场景、敌人等，不保存）
game.metadata          // 游戏元数据（技能/装备/敌人配置）
game.combatEngine      // 纯函数战斗引擎
game.uiManager         // UI 更新管理器
```

---

## 🚢 部署说明

### 本地部署
```bash
npm start
```

### 生产环境部署

#### 使用 PM2
```bash
npm install -g pm2
pm2 start server.js --name endless-cultivation
```

#### 使用 Docker
```dockerfile
FROM node:14
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
EXPOSE 3002
CMD ["node", "server.js"]
```

#### 环境变量
- `PORT`: 服务端口（默认 3002）
- `NODE_ENV`: 运行环境（development/production）

---

## ❓ 常见问题

### Q: 游戏无法启动？
**A**: 检查以下几点：
1. Node.js 版本是否 >= 14
2. 依赖是否安装完成（`npm install`）
3. 端口 3002 是否被占用

### Q: 地图 / 战斗场景无法显示？
**A**: 
1. 检查浏览器是否支持 WebGL（PixiJS 默认走 WebGL 渲染器）
2. 确认 `lib/pixi.min.js` 能正常加载（网络面板 200）
3. 尝试其他浏览器（Chrome、Firefox）

### Q: 存档丢失？
**A**: 
1. 检查 `saves/` 目录权限
2. 确保服务器正常启动
3. 查看服务器日志

### Q: 服务端突然退出？
**A**: 查看 `logs/crash.log`（`npm run dev` 启动时终端也会打印绝对路径）。未捕获异常、未处理的 Promise、端口占用（`EADDRINUSE`）都会带时间和堆栈追加到这里；同步写入，退出前保证落盘。同一个文件还记**生命周期行**：`[started]`（端口 + `DATA_ROOT`）/ `[SIGINT]`（Ctrl+C）/ `[SIGTERM]`。

**「服务停了但 `crash.log` 里没有崩溃堆栈」** = 不是程序崩溃，是进程被外部终止了（任务管理器 / `Stop-Process -Force` / `taskkill /F` / 系统关机）——`TerminateProcess` 不给进程任何机会写东西，什么语言的什么 handler 都收不到。看最后一行 `[started]` 的时间就知道最后一次是谁什么时候起的、之后有没有活着。2026-12-20 就出过一次：实机验证脚本按名字全杀 `node server.js`，每跑一次杀一次正式服务。**生产用 pm2 / nssm 托管**（见上），被杀会自动拉起；同机跑测试 / 实机脚本时用 `PORT=39xx DATA_ROOT=<临时目录>`，别和正式服务抢端口和数据目录。

### Q: 如何修改游戏数值？
**A**:
1. 修改 `game-metadata.js` 中的元数据
2. 重启服务器

---

## 📝 更新日志

完整历史见 [CHANGELOG.md](CHANGELOG.md)（Keep a Changelog 格式；`[Unreleased]` 段记录 2026-12 起的 3D→2D 迁移、卡密充值、安全加固、平衡调整等）。

近期主要变更（详见 CHANGELOG）：
- 2026-12：探险地图改为 2D Q 版卷轴、战斗场景改为 2D Q 版（PixiJS v8），移除 Babylon.js 与全部 3D 资源
- 2026-12：充值改为一次性卡密（全局唯一）+ 管理脚本
- 2026-12：资源本地化零外网依赖 + Express 5 升级
- 2026-07：经验曲线 / 突破石经济 / buff 回合结算调整

---

## 🤝 贡献指南

欢迎贡献代码、报告问题或提出建议！

1. Fork 项目
2. 创建功能分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

---

## 📄 许可证

本项目采用 MIT 许可证 - 详见 [LICENSE](LICENSE) 文件

---

## 👨‍💻 作者

开发团队 - 无尽战斗项目组

---

## 🙏 致谢

- [PixiJS](https://pixijs.com/) - 高性能 2D 渲染引擎
- [Tailwind CSS](https://tailwindcss.com/) - 实用的 CSS 框架
- [Express.js](https://expressjs.com/) - 灵活的 Node.js 框架
- [Eric Matyas (soundimage.org)](https://soundimage.org/) - 全部背景音乐（大地图章节曲 30 首 + 战斗曲 10 首，Royalty-Free 授权）
- 所有贡献者和玩家

---

<div align="center">

**⭐ 如果这个项目对你有帮助，请给一个 Star ⭐**

</div>
