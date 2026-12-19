# 开发指南

## 设计原则

1. 每次修改时确保代码尽可能重用，防止重复性代码
2. 重构必须不影响已有功能
3. 功能修改时，如果是修改已有功能模块，确保旧功能正确删除
4. 按需更新文档（硬性规则见 [docs/开发流程.md](../开发流程.md) §4）
5. 单个文件不能太大，如果太大需要考虑重构（类 ≤ 250 行、新文件 ≤ 300 行，见开发流程 §3.1）
6. 含中文的文件只用编辑工具改，不用 shell 文本替换（乱码风险，已三次踩坑）

## 快速开始

### 环境要求
- Node.js >= 14.0.0
- 现代浏览器（Chrome/Firefox/Edge）
- 代码编辑器（推荐 VSCode）

### 本地运行

1. 安装依赖
```bash
npm install
```

2. 启动服务器
```bash
npm start
```

3. 访问游戏
```
http://localhost:3002
```

## 项目结构说明

### 核心文件

- `index.html` - 游戏主页面（含 `tailwind.config`：Q 版「暖纸卷轴」色板 / 字体 / 圆角 / 硬阴影的唯一来源，`login.html` 同步一份）
- `login.html` - 登录注册页面
- `game.js` - 游戏核心逻辑
- `server.js` - 后端服务器
- `lib/fonts/` - 本地圆体子集 woff2（资源圆体，Regular / Bold）

### 模块文件

- `combatlogic.js` - 战斗逻辑
- `battle2d.js` / `battle2d-fx.js` / `battle2d-ui.js` - 2D Q 版战斗场景（PixiJS：场景与动画 / 特效 / 文字叠层 + 技能按钮 + 灵宠预览）
- `qmap.js` - 2D Q 版卷轴地图渲染（PixiJS）
- `map.js` - 地图系统（逻辑层）
- `mapChapter.js` - 地图章节化逻辑层（每图 N 章、切章、首通；配置 `metadata.mapChapters`）
- `qchapter.js` - 章节表现层（色调叠层 / 标题卡 / 边界出口标 / 小地图章节点）
- `realmSkillSystem.js` - 境界技能系统
- `equipment.js` - 装备系统
- `audio.js` - 音效系统
- `game-metadata.js` - 游戏元数据
- `sizes.js` - 场景尺寸配置
- `mainQuest.js` - 主线任务系统
- `dailyQuest.js` - 每日任务系统

### 文档目录

```
docs/
├── 开发流程.md          # 开发流程规范（六步法、Review 清单、文档同步硬要求）
├── index.md             # 文档索引（按主题查找表）
├── TESTING.md           # 测试指南（三层测试、loadRealGame、回归流程）
├── art.md               # 美术资源总览（剧情角色立绘 + Q 版资源提示词库）
├── systems/             # 系统设计（一份主题一份文档）
│   ├── skill-system.md
│   ├── map-system.md（含 2D 卷轴呈现层）
│   ├── dungeon.md / vip-system.md
│   ├── balance.md / balance-review-2026-07.md
│   ├── main-story.md / security.md
│   └── audio-system.md / collection-system.md
├── guides/              # 开发指南
│   ├── development.md / contributing.md
│   ├── combat-architecture.md   # CombatEngine ↔ combatlogic 分层现状
│   └── event-system.md          # EventManager / UIManager / 事件表
├── api/rest-api.md
└── ui/design.md
```

> 过程性报告（迁移报告、进度、评估）不进 docs；结论写进 CHANGELOG。

## 主要类说明

### EndlessCultivationGame

主游戏类，管理游戏状态。

```javascript
class EndlessCultivationGame {
    constructor() {
        // 数据按生命周期分类
        this.persistentState = {}  // 持久化数据（保存到服务器）
        this.transientState = {}   // 临时数据（运行时生成，不保存）
        this._computedCache = {}   // 计算属性缓存（不保存）
        this.timers = {}           // 计时器
        this.metadata = null       // 元数据（从服务器加载）
    }

    // 计算属性 getter（懒加载 + 缓存）
    get equipmentEffects() { ... }

    // 清除装备效果缓存（装备变化时调用）
    invalidateEquipmentEffectsCache() { ... }
}
```

### EquipmentSystem

装备系统管理。

```javascript
class EquipmentSystem {
    calculateEquipmentEffects()  // 计算装备效果
    refineEquipment(slot)        // 强化装备
}
```

### RealmSkillSystem

境界技能系统（原技能树系统）。

```javascript
class RealmSkillSystem {
    getAvailableSkills()  // 获取可用技能
    upgradeSkill(id)      // 升级技能
}
```

### MainQuestSystem

主线任务系统。

```javascript
class MainQuestSystem {
    trackMainQuestProgress(eventType, eventData)  // 追踪任务进度
    onMainQuestComplete(questDef)                 // 任务完成处理
}
```

### DailyQuestSystem

每日任务系统。

```javascript
class DailyQuestSystem {
    trackDailyQuestProgress(eventType, eventData)  // 追踪每日任务进度
    claimDailyQuestReward(questIndex)              // 领取奖励
}
```

## 数据结构

### 玩家数据

```javascript
player = {
    name: "玩家名",
    level: 1,
    realm: 0,      // 境界
    stage: 1,      // 阶段
    maxHp: 100,
    attack: 10,
    defense: 5
}
```

### 装备数据

```javascript
equipment = {
    weapon: { attack: 10, refineLevel: 0 },
    armor: { defense: 15, refineLevel: 0 }
}
```

## 添加新功能

### 添加新技能

1. 在 `game-metadata.js` 中添加技能数据
2. 配置技能参数
3. 添加技能图标

### 添加新装备

1. 在装备系统定义装备
2. 添加到商店
3. 测试效果

### 添加新敌人

1. 定义敌人数据
2. 设置属性和掉落
3. 添加到地图生成

## 调试技巧

### 浏览器控制台

```javascript
// 查看持久化数据（保存到服务器的数据）
game.persistentState

// 查看临时数据（运行时数据，不保存）
game.transientState

// 查看计算属性缓存（运行时计算，不保存）
game._computedCache

// 修改属性
game.persistentState.player.attack = 1000

// 清除装备效果缓存（下次访问时重新计算）
game.invalidateEquipmentEffectsCache()

// 更新界面
game.updateUI()
```

### 服务器日志

查看服务器输出的日志信息。

## 常见问题

### 端口被占用
修改 `server.js` 中的端口号。

### 地图 / 战斗场景无法显示？
1. 检查浏览器是否支持 WebGL（PixiJS 默认走 WebGL 渲染器，不可用时回退 Canvas）
2. 确认 `lib/pixi.min.js` 能正常加载（网络面板 200）
3. 确认脚本按顺序加载（见上文「脚本加载顺序」），控制台不应有 `PIXI is not defined` / `EndlessCultivationGame is not defined`
4. 地图/战斗立绘是 webp，确认 `Images/qstyle/` 下的文件存在（qmap 未配置的地图会 `console.warn` 并回退到雪景资源）

### 存档问题
检查 `saves/` 目录权限。

### 字体：圆体子集如何生成 / 更新
UI 字体是 **资源圆体 Resource Han Rounded CN**（SIL OFL 1.1），只打包用到的字形：
`lib/fonts/RHR-CN-Regular.woff2` / `RHR-CN-Bold.woff2`（各 ≈ 0.7MB，`@font-face` 在 `index.html` / `login.html` 头部，`font-display: swap`）。
子集 = **源码全部字符**（HTML/JS/JSON/MD，覆盖所有静态文案与剧情）+ ASCII / 拉丁补充 / 通用标点 / CJK 标点 / 全角字符 / 箭头与制表符 + **GB2312 一级字 3755 个兜底**（玩家名等动态文本）。
当新增了含生僻字的文案（例如新剧情、新装备名）且浏览器里显示为系统字体「穿帮」时，重新生成：

```powershell
# 1) 下载 RHR-CN-<版本>.7z（https://github.com/CyanoHao/Resource-Han-Rounded/releases），7z 解出 Regular / Bold 两个 ttf
# 2) 收集字符集（临时脚本，思路同上；常用字用 Python 标准库 gb2312 编解码器遍历 0xB0A1–0xD7F9 即可，不必下载字表）
# 3) 子集化（fonttools + brotli）
pyftsubset ResourceHanRoundedCN-Regular.ttf --text-file=charset.txt --flavor=woff2 --layout-features='*' --no-hinting --desubroutinize --name-IDs='*' --notdef-outline --output-file=lib/fonts/RHR-CN-Regular.woff2
# 4) 用 fontTools 检查 family / weight / 样本字符覆盖，然后 npm run test:smoke 看页面实际渲染
```

字体文件走 `lib/fonts/`（和 `lib/tailwindcss-play.js` 一样本地化，零外网依赖；smoke 测试会把任何非本站请求判为回归）。

## 代码规范

- 使用 ES6+ 语法
- 添加清晰注释
- 统一命名规范
- 模块化开发

## 性能优化

- 预加载资源（立绘 / 地图段纹理按 url 缓存，`PIXI.Assets.load` 去重）
- PixiJS Application 为页面级单例，重建地图只重建 `mapLayer`，不重建 renderer
- 弹窗隐藏时跳过小地图绘制；环境粒子帧率无关、出界回绕，不无限增长
- 避免内存泄漏（换场景时 `destroy({ children: true })`，`PetPreview2D.attach` 先摘 ticker 再 destroy）

## 更多资源

- PixiJS: https://pixijs.com/
- Express.js: https://expressjs.com/
- Tailwind CSS: https://tailwindcss.com/
