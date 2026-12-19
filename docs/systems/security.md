# 安全设计

**最后更新**: 2026-12-19
**实现文件**: `server.js`（Express：认证 / token / 限流 / 静态白名单 / 存档合并）、`src/core/AuthPolicy.js`（用户名规则、密码策略）、`src/core/SaveMigration.js`（存档结构迁移）、`src/server/RechargeCodes.js`（卡密）、`scripts/reset-password.js`
**相关文档**: [VIP / 充值](./vip-system.md) | [REST API](../api/rest-api.md) | [开发指南](../guides/development.md)

> 本文由 2026-03 的「方案 1/2/3 对比 + 已知问题 + P0/P1/P2 建议」压成现状版。三个「已知问题」（inventory 结构不一致 / 技能重复初始化 / isNewPlayer 绕过）均已修复，不再保留过程记录。

---

## 一、信任模型

**方案 1：后端最小骨架 + 前端生成。**

| 层 | 职责 |
|----|------|
| 服务端（`server.js`） | 注册 / 登录 / token；存档读写；**权威字段合并**（`vip` / `totalRecharged` / `jade` 天花板）；卡密充值 |
| 客户端（`game.js`） | 从 `/api/metadata` 读配置并初始化完整状态；全部游戏数值计算 |

**服务端不信任客户端的哪些字段**（`mergeSave` 规则，`server.js:399` 起）：

- `vip`（`level` / `totalRecharged` / `redeemedCodes`）**完全以服务端存档为准**，客户端改了也会被覆盖
- `resources.jade` 以服务端 `totalRecharged` 为**天花板**：只能因花销减少，不能凭空增加
- 全新玩家：丢弃客户端传来的 `vip`，`jade` 置 0（防止首次存档注入 `totalRecharged` 抬高天花板）
- 只有 `/api/recharge` 能产生 `jade` 并提升 `totalRecharged`

其余字段（等级、装备、副本进度等）仍由客户端计算、服务端原样保存——这是方案 1 的既定边界。**引入排行榜 / PVP / 交易前必须升级**（见「六、仍需注意」）。

---

## 二、账号

| 项 | 规则 | 位置 |
|----|------|------|
| 用户名 | 2–20 位，中文 / 字母 / 数字 / 下划线；排除 Windows 保留设备名（`CON` `NUL` `COM1`…） | `AuthPolicy.js` |
| 密码 | 最短 **6 位**（`AuthPolicy.PASSWORD_MIN`）；`bcrypt` cost **12** | `AuthPolicy.js:25`、`server.js:282` |
| 忘记密码 | **无 HTTP 重置接口**。管理员本地执行 `node scripts/reset-password.js <用户名>`：生成随机密码并清除该用户全部 token | `scripts/reset-password.js` |
| 注册竞态 | 用户文件 `fs.writeFileSync(..., { flag: 'wx' })` 原子创建；同名并发注册第二个直接失败，不会覆盖对方密码 | `server.js:294` |
| 用户名枚举 | 登录 / 注册 / 注销统一错误文案 | `server.js` |
| 注销 | `delete-account` 绑定 **token 中的用户**，忽略请求体里的 `username`，并清空该用户全部 token | `server.js` |

用户文件路径只由 token 中的 username 推导，再经 `resolveUserFile()` 做目录前缀双重校验——请求里的任何字段都不参与路径拼接。

---

## 三、Token

| 项 | 规则 |
|----|------|
| 生成 | `crypto.randomBytes(32).toString('base64url')`（CSPRNG） |
| 有效期 | `TOKEN_TTL_MS = 7 天`（`server.js:18`） |
| 存储 | 服务端用户文件内的 token 列表（可多端登录） |
| 幽灵 token | `verifyToken` 同时校验用户文件存在；残留 token 返回 401 并自动清除 |
| 旧格式 | 启动即丢弃，不兼容 |

---

## 四、限流

内存滑动窗口（按 IP），`server.js:150`：

| 限流器 | 保护对象 | 阈值 | 环境变量 |
|--------|----------|------|----------|
| `authLimiter` | `/api/login` `/api/register` `/api/delete-account`（bcrypt 端点） | 10 次 / 分钟 | `OC_RATELIMIT_AUTH_PER_MIN` |
| `rechargeLimiter` | `/api/recharge`（卡密猜测） | 10 次 / 分钟 | `OC_RATELIMIT_RECHARGE_PER_MIN` |

超限返回 `429`。Map 超过 10 000 条时清理空窗口。

> **单进程级别**。多实例部署或反向代理后面需要换共享存储（Redis）并设置 `trust proxy`，否则按代理 IP 计数。

---

## 五、请求与响应

| 风险 | 措施 | 位置 |
|------|------|------|
| 任意文件读取 | 静态目录白名单：仅 `assets/` `Images/` `lib/` `src/`（`index: false`）；`/src/server` 显式 404；根目录只放行 `*.html` / `*.js` 且排除 `ROOT_JS_DENYLIST`（`server.js` `game-metadata.js` `analyze_balance.js` `generate-dungeon-music.js` `vitest.config.js`）；其余路径显式 404，不回退 `index.html`、不列目录 | `server.js:699–725` |
| 路径穿越 | 用户名白名单 + `path.basename` + `resolveUserFile()` 前缀校验 | `server.js`、`AuthPolicy.js` |
| 畸形 JSON | 统一错误中间件：`400 { error: 'Malformed JSON body' }` | `server.js:729` |
| 超大请求体 | `express.json({ limit: '2mb' })` → `413` | `server.js:26` |
| 堆栈泄露 | 错误响应一律 JSON，不回传 Express 默认 HTML 错误页 | `server.js:729` |
| 客户端时间作弊 | 每日任务刷新 / 副本次数重置按**服务器时间**：load / save 响应带 `serverTime`，客户端 `getServerNow()` 以此为基准 | `game.js`、`dailyQuest.js`、`dungeon.js` |

---

## 六、存档完整性

| 项 | 规则 |
|----|------|
| 原子写 | 所有 JSON 写入走 `writeJsonAtomic()`：先写 `.tmp` 再 `fs.renameSync`（`server.js:102`），断电 / 崩溃不会留下半个文件 |
| 结构迁移 | 加载时 `SaveMigration.ensure*()` 统一补齐字段；`inventory` 对象 → `inventory[] + consumables + waypoints` 数组形式；`mapZone` 非法值回退村口；缺字段一律视为旧档补默认值，不报错。统计字段由 `PlayerStats.ensure()` 补 0（见下） |
| 损坏文件 | `RechargeCodes` 读到损坏的卡密文件时**拒绝写入**（`_parseError`，`RechargeCodes.js:57–65`），防止一次 generate / redeem 把损坏内容覆盖掉、所有未用卡密丢失 |
| 运维脚本 | `scripts/reset-password.js`（唯一一个；重置密码 + 清 token）。存档 / 卡密的备份靠部署侧定期拷贝 `users/` `saves/` `data/`，项目内没有专门工具。**只读分析**：`scripts/analysis/funnel.mjs`（存档漏斗，见下） |

### 存档统计字段 `playerStats`（2026-12-19）

**目的**：「第二张图解锁太慢」这类进度问题以前只能靠估算或跑整晚模拟——存档里没有任何时间戳和击杀数。现在每个存档带三个字段，离线脚本聚合出「境界 × 阶段 × 在线时长」分布。

| 字段 | 含义 | 写入点 |
|------|------|--------|
| `created` | 账号创建时刻（毫秒，`getServerNow()` 服务器对齐） | `initializeNewPlayer` → `PlayerStats.initialize` |
| `playSeconds` | 累计在线秒数 | `_flushPlayTime()`：每次 `saveGameState`（定时 / 事件触发）和 `beforeunload` 把上一段累加进来 |
| `kills` | 累计击杀数 | `battle:victory` 事件 → `PlayerStats.addKill`（单敌 / 多敌全灭 / 副本三个来源的汇合点） |

- **老存档**：三个字段都是 `0` = 未知。`PlayerStats.ensure` 幂等补齐，不做任何猜测（不会用文件 mtime 冒充创建时间）。`funnel.mjs` 把它们单列「无统计数据」，不混进时长桶。
- **客户端写、客户端存**：`/api/save` 原样接收。这是**统计不是反作弊**——可以改，不用于排行榜 / 校验 / 任何影响玩法的判定。
- **`scripts/analysis/funnel.mjs`**（只读、离线）：`node scripts/analysis/funnel.mjs [--bucket 30] [--realm 1] [--json]`。只输出聚合数字，不打印账号名 / 路径；总等级按 `calculateTotalLevel` 同一公式离线复算。`DATA_ROOT` 同 `server.js`。

---

## 七、卡密充值

- 卡密文件 `data/recharge-codes.json`，代码用 CSPRNG 生成、批次写入、原子落盘
- 兑换：校验 → 标记已用 → `totalRecharged += jade` → 重算 VIP 等级，一次原子写内完成
- 细则与 VIP 等级表见 [vip-system.md](./vip-system.md)

---

## 八、仍需注意

1. **限流是单进程内存版**——多实例部署前换 Redis + `trust proxy`
2. **数值仍在客户端算**——方案 1 的边界；排行榜 / PVP / 玩家间交易任何一个上线前，必须把对应字段改成服务端权威
3. **密码重置依赖管理员本地操作**——没有邮件 / 短信通道；用户量上来后要考虑自助找回
4. **`docs/` `tests/` `.git/` 不对外**——静态白名单已覆盖，但新增顶层目录时注意不要加进 `STATIC_DIRS`

---

## 九、安全编码规范（新增接口时）

1. 路径只从 token 推导，**绝不**拼接 `req.body` 里的字段
2. 新的写操作端点走 `writeJsonAtomic()`，不要直接 `fs.writeFileSync` 覆盖
3. 涉及 bcrypt / 卡密的端点挂对应 limiter
4. 错误响应用 `res.status(n).json({ error })`，不要把异常对象或堆栈透给客户端
5. 任何会产生货币 / 提升 VIP 的逻辑只能走 `/api/recharge`，并在 `mergeSave` 里保持服务端权威
6. 新增静态目录要评估：是否含配置、密钥、服务端模块

---

## 变更历史

| 日期 | 内容 |
|------|------|
| 2026-12-19 | 存档统计字段 `playerStats`（created / playSeconds / kills）+ 只读漏斗脚本 `scripts/analysis/funnel.mjs`；明确「统计不是反作弊」 |
| 2026-12-16 | 文档压成现状版；删除 2026-03 方案对比与已修复问题 |
| 2026-12-13 | 安全加固落地：静态白名单、原子写、限流、`wx` 注册、token 清理、权威字段合并 |
| 2026-03 | 方案 1 设计稿 |
