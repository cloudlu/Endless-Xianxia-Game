# VIP 与充值系统

**最后更新**: 2026-12-16
**实现文件**: `vipSystem.js`（VIP 等级与加成）、`jadeShop.js`（仙玉商店）、`src/server/RechargeCodes.js`（服务端卡密）、`scripts/recharge-codes.mjs`（管理脚本）、`server.js`（`/api/recharge*`）
**相关文档**: [副本系统](./dungeon.md)（VIP 次数 / 扫荡）| [安全设计](./security.md) | [REST API](../api/rest-api.md)

> 本文替代原 `vip-system.md`。旧文档描述的是「7 个公开固定码、每用户每档一次」，该机制已于 2026-12 废弃。

---

## 一、总览

```
玩家                      客户端 vipSystem.js              服务端 server.js                 config/vipcode.json
 │  输入卡密 ──────────────▶ POST /api/recharge ─────────────▶ verifyToken + 限流(10/分钟)
 │                              │                                │ RechargeCodes.redeem(code, user)
 │                              │                                │   ├ 未用过 → 标记 usedBy/usedAt，写回文件
 │                              │                                │   └ 已用/不存在 → 拒绝
 │                              │◀── { success, jade, totalJade, vipLevel, vipLeveledUp }
 │◀── 余额 / VIP 等级更新       │
 │                              └─ emit('recharge:success') → UIManager 刷 vip / resource / playerStats
 │
 ├─ GET /api/recharge/packages ──────────────────────────────▶ 价目表（不含卡密）
 └─ 仙玉商店（jadeShop.js）─ 购买宝箱 / 突破石 / 修为丹 / 重铸石 / 合成石 / 灵宠蛋
```

- **卡密一次性、全局唯一**：一张卡只能兑一次，不分用户。兑换记录写在卡密文件里
- **仙玉**：资源 `resources.jade`，只能通过充值获得（产出速率为 0），可无限累积，在仙玉商店消费
- **VIP 等级**：按**累计充值** `vip.totalRecharged` 自动解锁（消费仙玉不降级），12 级，给永久属性加成
- 服务端是仙玉 / VIP 的**权威**：存档上传时 `vip.totalRecharged` 以服务端记录为天花板，`resources.jade` 以服务端记录为上限（防止客户端伪造）。只有 `/api/recharge` 能抬高这两个值

---

## 二、卡密

### 文件格式（`config/vipcode.json`，不入库；路径按 `DATA_ROOT` 定位）

```json
{
  "packages": [{ "jade": 6480, "label": "648元档" }],
  "codes": {
    "ABCD-EFGH": { "jade": 6480, "label": "648元档", "usedBy": "alice", "usedAt": "2026-12-01T..." },
    "JKLM-NPQR": { "jade": 60,   "label": "6元档",   "usedBy": null,  "usedAt": null }
  },
  "legacyBackfill": true
}
```

- 卡密格式：`XXXX-XXXX`，字符集去掉 `0/O/1/I/L` 等易混字符，CSPRNG 无偏生成（拒绝采样）
- 旧格式（`[{ code, jade, label }]` 数组）启动时自动迁移：每个旧码变一张一次性卡；老玩家存档 `vip.redeemedCodes` 里记过的码回填为已用（`legacyBackfill` 标记，只回填一次）
- **热加载**：每次 `listPackages / stats / redeem / generate` 都重读文件，管理脚本生成新卡后不用重启
- **损坏保护**：JSON 解析失败后所有写操作一律拒绝（否则一次 generate 会覆盖掉所有未用的卡）
- **并发**：Node 单线程 + `redeem()` 全同步（read → write 无 await），同一张卡的两个请求天然串行
- 原子写：写临时文件后 `rename`

### 管理脚本 `scripts/recharge-codes.mjs`

```bash
node scripts/recharge-codes.mjs gen   --jade 60,360,6480 --count 3        # 三个档位各生成 3 张
node scripts/recharge-codes.mjs gen   --jade 6480 --label 648元档 --count 10
node scripts/recharge-codes.mjs list                                     # 用量（按档位：已用/可用）
node scripts/recharge-codes.mjs list --unused                            # 只列未用（发给玩家）
node scripts/recharge-codes.mjs revoke ABCD-EFGH                         # 作废一张未用的卡
node scripts/recharge-codes.mjs revoke ABCD-EFGH --used                  # 撤销已用卡（恢复可用）
```

> `revoke --used` 只恢复卡密，**不改玩家存档**——已到账的仙玉 / VIP 累计需管理员手动处理。

### API

| 方法 | 路径 | 鉴权 | 说明 |
|------|------|------|------|
| GET | `/api/recharge/packages` | Bearer token | 返回 `{ success, packages: [{ jade, label }] }`，不含卡密 |
| POST | `/api/recharge` | Bearer token + `rechargeLimiter`（默认 10 次/分钟，`OC_RATELIMIT_RECHARGE_PER_MIN`） | body `{ code }`；成功返回 `{ success, jade, label, totalJade, vipLevel, vipLeveledUp, message }`，失败 400（空码）/ 404（无存档）/ 200 + `success:false`（已用 / 无效） |

---

## 三、VIP 等级（`VIPSystem.VIP_LEVELS`）

| 等级 | 称号 | 累计充值（仙玉） | 攻击% | 防御% | 生命% | 暴击（加点） |
|------|------|------------------|-------|-------|-------|--------------|
| 0 | 普通修士 | 0 | — | — | — | — |
| 1 | 入门弟子 | 60 | +3 | — | — | — |
| 2 | 外门弟子 | 360 | +5 | +2 | — | — |
| 3 | 内门弟子 | 680 | +8 | +4 | +3 | — |
| 4 | 精英弟子 | 1280 | +10 | +6 | +5 | +2 |
| 5 | 核心弟子 | 2000 | +13 | +8 | +7 | +3 |
| 6 | 长老候选 | 3280 | +16 | +10 | +10 | +4 |
| 7 | 执事长老 | 5000 | +18 | +12 | +12 | +5 |
| 8 | 副掌门 | 6480 | +22 | +15 | +15 | +6 |
| 9 | 掌门 | 10000 | +25 | +18 | +18 | +7 |
| 10 | 太上长老 | 15000 | +30 | +20 | +20 | +8 |
| 11 | 圣者 | 20000 | +35 | +25 | +25 | +10 |
| 12 | 仙尊 | 30000 | +40 | +30 | +30 | +12 |

- `getLevel()`：遍历表找最后一个 `totalRecharged >= requiredJade` 的等级
- `applyBonuses(baseStats)`：攻击 / 防御 / 生命按百分比乘（`floor`），暴击直接加 `criticalRate` 点数；返回新对象不改原对象
- 加成通过 `getActualStats()` 的属性链叠加（装备 × 境界 × VIP，见 [事件系统 §四](../guides/event-system.md)）
- 副本特权（每日次数 / 扫荡）按 VIP 等级查表，见 [副本系统](./dungeon.md)

> 调数值：VIP 等级表在 `vipSystem.js::VIP_LEVELS`（代码内常量，不在 `game-metadata.js`）。

---

## 四、仙玉商店（`jadeShop.js::SHOP_ITEMS`）

| 商品 | 价格（仙玉） | 效果 |
|------|--------------|------|
| 紫装宝箱 | 100 | 保底紫色品质装备（`generateEquipmentBox`） |
| 金装宝箱 | 300 | 保底金色 |
| 彩装宝箱 | 800 | 保底彩色 |
| 突破石×5 / ×20 | 50 / 180 | `resources.breakthroughStones` |
| 修为丹 / 高级修为丹 | 30 / 100 | +500 / +2000 经验 |
| 重铸石 | 80 | `consumables.reforge_stone`，重铸一件装备的随机属性 |
| 合成石 | 50 | `consumables.fusion_stone`，合成成功率 +20% |
| 灵狐蛋 / 玄龟蛋 | 200 | 灵宠，品质随机（凡 60% / 灵 25% / 仙 12% / 神 3%） |
| 火鸦蛋 / 冰蝶蛋 | 250 | 同上 |
| 雷鹰蛋 | 300 | 同上 |

- 购买在**客户端**完成（`buyItem` 直接扣 `resources.jade` 并发放）；服务端只在存档上传时把 `jade` 夹到服务端记录的上限内，所以伪造购买不会凭空多出仙玉，但**已花的仙玉不会因存档回滚而被退回**
- `reforgeEquipment(slot)`：消耗 1 颗重铸石，按品质 `statCount` 用 Fisher–Yates 重抽属性条目与数值；**所有校验（槽位有装备 / 有石头 / 模板与品质表存在）通过后才扣石头**（`tests/regression/jadeShopReforge.test.js`）

---

## 五、存档字段

```javascript
persistentState.resources.jade            // 仙玉余额
persistentState.vip = {
  level: 0,             // 冗余缓存，真实等级由 getLevel() 按 totalRecharged 算
  totalRecharged: 0,    // 累计充值（服务端权威）
  redeemedCodes: []     // 旧机制遗留，仅用于一次性卡密迁移时回填
}
persistentState.player.consumables.reforge_stone / fusion_stone
```

旧存档兼容：加载时 `vip` 缺失则初始化 `{ level: 0, totalRecharged: 0, redeemedCodes: [] }`，`jade` 缺失则 0。

---

## 六、测试

- `tests/server/RechargeCodes.test.js`：卡密兑换 / 已用拒绝 / 生成无重复 / 旧格式迁移 / 回填 / 损坏文件拒写 / revoke / restoreUsed
- `tests/api/*`（`npm run test:api`）：`/api/recharge` 全链路 + 限流 + 存档 `jade` 天花板
- ⚠️ **客户端 `vipSystem.js` 目前没有任何单元测试**（等级计算、`applyBonuses` 未覆盖）；`jadeShop.js` 的重铸有回归用例，扣款发货未覆盖。已记入 TODO

---

## 七、变更历史

| 日期 | 内容 |
|------|------|
| 2026-12 | 一次性卡密（全局唯一）替代公开固定码；管理脚本；存档上传 `jade` / `totalRecharged` 以服务端为上限 |
| 2026-03 | VIP 12 级 + 仙玉商店 + 固定码充值（已废弃） |
