# 待办事项

> 已按 2026-12-16 的代码状态清理。已完成项（测试框架、EventManager、CombatEngine 纯函数层、多敌人战斗、卷轴地图布局）移出；
> 历史 TODO 原文见 git 记录。
>
> 开发任何一项前先读 [docs/开发流程.md](docs/开发流程.md)（六步法：设计 Review → 文档清单 → 实现 → 实现 Review）。

---

## 📝 设计变更日志

### 2026-03-08: 境界需求配置变更（v1.15）
- 将境界需求改为按线性路线递进
- 取消原计划的复杂网络连接（保留 `mapConnections` 供未来扩展）
- 新增相邻地图移动限制
- 新增传送系统预留接口

详见 [docs/systems/map-system.md](docs/systems/map-system.md)。

---

## 🎨 Q 版 UI 改版（已完成 2026-12-17，遗留三项见末尾）

来源：2026-12，地图 / 战斗场景已是 Q 版，UI 整体跟进。设计规范见 [docs/ui/design.md](docs/ui/design.md) v2.0「配色方案与设计语言」。分层推进，每层独立提交、先 review 再进下一层。

- [x] ~~**L1 Token 层**~~ 2026-12-16：暖纸色板 + 圆体子集 + 调色板浅档翻转 + 源码级 `text-white`/`bg-black`/`gray`/`white-alpha` 迁移；`login.html` 同步。
- [x] ~~**L2 ① 顶栏 + dock**~~ 2026-12-16：44px 状态条（头像菜单收纳人物详情 / 退出 / 注销）+ 72px 底部 Q 版 dock（10 个功能入口 + 自动 + 圆形攻击按钮，红点角标）；地图 `fixed top/bottom` 铺满；日志默认收起（2026-12-17 玩家 report 后改为**默认隐藏 + 入口按钮**，见下方「玩家 report」）；统一弹窗外壳选择器。**2026-12-19 再改**：dock 改**右下角竖排悬浮**（地图铺到底，`--hud-dock: 0`；≤720px 退回横栏），只留 5 个随身按钮（背包 / 技能 / 灵兽 / 自动 / 攻击），商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉 / 充值 归宗门建筑（唯一入口），任务红点挪到右上角 🏠 `#sect-badge`；日志入口挪左下。契约 `tests/regression/sectGate.test.js`。
- [x] ~~**L2 ①' 战斗弹窗全屏简化**~~ 2026-12-16：去卡片外壳 / 标题栏，画布铺满视口；技能栏浮右下 + 逃跑按钮（`fleeBattle`，消耗 10 灵力）；左上角无地图名 / ×，左下角无宠物血条。
- [x] ~~**L2 ② 敌人头顶标签 + 悬停卡**~~ 2026-12-16：删除 `#enemy-info-panel` / `#confirm-attack-btn`；`qmap.js` 头顶名字牌「名字 Lv.N」+ 关注目标金环 / 名字放大（`_qmapSetFocusEnemy`）；左下悬停卡 `#enemy-hover-card`（默认 hidden；**2026-12-17 改为鼠标悬停 / 点选才显示，接近不弹**）；修 `map.js` 未判空引用；掉率抽成 `_enemyDropRates`。
- [x] ~~**L2 ③ 攻击区收口**~~ 2026-12-16（并入 L2 ②）：dock `#dock-attack-btn` 直接绑 `onclick → encounterEnemy`，删除 `bindDockAttackButton` 的 MutationObserver + `onclick` 拦截；感知范围内即亮（`.attack-ready-off` 禁用态）。~~「地图点击敌人 = 选中」**不做**~~——**2026-12-17 翻回来做了一半**（点怪 = 钉住详情卡），**2026-12-18 做完**：点怪 = 走到它旁边 + 成为攻击目标（`_enemyTarget`），见「玩家 report」。
- [x] ~~**L2 ④ 日志 toast**~~ 2026-12-16：`src/ui/Toast.js` 订阅 6 个关键事件（升级 / 突破 / 掉落 / 技能 / 副本 / 充值），顶部纸贴、最多 3 条、2.6s 自动消失；战斗逐击不弹；任务完成不弹（已有专属弹窗）。
- [x] ~~**L3 ① 共享件 + 角色面板**~~ 2026-12-17：`.q-card / .q-inset / .q-btn / .q-close / .q-stat / .q-slot` 纸贴词汇；`gold / primary / accent` 加 `-ink` 可读档（做字色一律 `-ink`）；`initTooltips` 退化为清残留（消除 CSS + JS 双重 tooltip）；角色面板两列布局一屏可见。契约：`tests/regression/characterPanelContract.test.js`。
- [x] ~~**L3 ② 背包面板**~~ 2026-12-17：`.q-tab / .q-item / .q-tip / .q-craft-slot / .q-menu-item`；tab 只切 `.active`；物品格 / tooltip / 合成槽外观从 JS 移到 CSS；删死 UI `#item-details`；修操作菜单先量后显示被裁 bug。契约：`tests/regression/inventoryPanelContract.test.js`。
- [x] ~~**L3 ③ 技能树面板**~~ 2026-12-17：节点弃用黑底 3D 图标（33 张 + 背景图），改 `.q-skill-node` 纸贴圆盘 + FA 类型图标；三态；tab 只切 `.active`；升级按钮 `.q-btn`、修图标被 `textContent` 抹掉；`.q-tag-*`；`spirit-ink`；`primary-ink` 加深到 `#15736E`。新增 FA 图标存在性契约 `fontAwesomeIcons.test.js`（抓出 `fa-sword` / `fa-backpack` 等 5 个 Pro 图标）。契约：`tests/regression/skillTreePanelContract.test.js`。
- [x] ~~**L3 ④ 任务面板**~~ 2026-12-17：`switchQuestTab` 提升为 game 方法、只切 `.active`（修 dailyQuest 假 class + 漏 tab bug）；5 个内容区 JS 不拼样式（`.q-card / .q-inset / .q-check / .q-progress / .q-tag-* / .q-list-row / .q-btn-*`）；4 个附属弹窗纸贴；好感等级色 `.q-aff-N`。契约：`tests/regression/questPanelContract.test.js`。
- [x] ~~**L3 ⑤ 商店面板**~~ 2026-12-17：商品从 `metadata.shop.items` 渲染（旧 HTML 手抄 7 张卡已漂移）；图标弃用黑底药水图，改 `.q-shop-icon` 纸黄圆盘 + FA 语义色；购买改事件委托；买不起 disabled + 「灵石不足」。契约：`tests/regression/shopPanelContract.test.js`。
- [x] ~~**L3 ⑥ 副本面板**~~ 2026-12-17：卡片 / 难度 / 通关界面去样式字符串（`.q-dungeon-card / .q-dungeon-icon-* / .q-diff-* / .q-sweep`）；图标直接用 `dungeon.icon`（删 JS 里的 `iconMap` / `colorMap`）；网格 3 → 2 列；inline `onclick` 关闭改 `bindEvent`；点挑战先关列表。契约：`tests/regression/dungeonPanelContract.test.js`。
- [x] ~~**L3 ⑦ 通用弹窗 + 充值 + 仙玉商店**~~ 2026-12-17：alert / selection / equipment-obtain 纸贴壳 + 语义圆盘 / 序号行；充值 `.q-inset` + `.q-input` + `.q-btn-gold` + inline onclick → `bindEvent`；仙玉商店复用 `.q-shop-*` + 买不起 disabled + 事件委托。契约：`tests/regression/commonModalsContract.test.js`、`tests/regression/rechargePanelContract.test.js`。
- [x] ~~**L3 ⑧ 灵兽面板**~~ 2026-12-17：卡片 `data-pet-id` + `data-action` 事件委托（替代每卡 / 每按钮 inline onclick）；`.q-pet-card(-active/-selected)` / `.q-pet-q{0..3}` 品质徽章 / `.q-pet-stat` 胶囊 / `.q-pet-preview` 淡青绿舞台。契约：`tests/regression/petPanelContract.test.js`。遗留：`_handleFeed` / `_handleRelease` 仍用原生 `confirm()`（待换 `showSelectionModal` / `showAlertModal`）。
- [x] ~~**L3 ⑨ 图鉴面板**~~ 2026-12-17：抽出 `collectionPanel.js`（235 行，`game.js` −398 行）；主 tab `.q-tab` toggle、子 tab `data-*` 委托 + 品质语义色、格子 `.q-cg-*`、徽章 `_rewardBadge()` 一处、说明面板静态 `<details class="q-collapse">`。顺带修两个线上 bug（地图名漏 id / 奖励文案不一致）。契约：`tests/regression/collectionPanelContract.test.js`。
- [x] ~~**L3 面板逐个重排（续）**~~ 充值 / 仙玉商店 / 灵兽 / 图鉴 / 通用弹窗全部完成（L3 ①–⑨）。收尾：~~原生 `confirm()`~~（L3 ⑩）；~~裸 `text-gold` → `text-gold-ink`~~（L3 ⑪）；~~品质色白装用「浅灰白 + 描边」~~（L3 ⑫：冷灰白系 `#5F6B7A / #C9BAB2 / #EEF1F4`，单一来源 `getEquipmentColor()`）；~~剧情覆盖层 `#story-overlay` 文本框 `bg-dark-card/95 border-gold/30` 旧壳~~（L3 ⑬：galgame 纸贴 `.q-story-*`，全站最后一处旧壳）。**L3 Q 版化全部完成（含剧情覆盖层）。****装备图标仍是黑底方块旧素材**（`Images/weapon-sword.jpg` 等 8 张槽位图；角色面板装备槽 / 精炼区 / 背包 tooltip 用到）——需要一套 Q 版透明底装备图（商店药水图 / 技能图已用 FA 图标替代，可同样处理）；~~消耗品默认图 `Images/potion-default.jpg` 不存在（404）~~（2026-12-18 已修）。
- [ ] **Q 版化遗留 · 装备图标素材**：8 张黑底槽位图（见上）二选一——出 Q 版透明底图，或像商店药水 / 技能节点那样改 `.q-shop-icon` 式纸黄圆盘 + FA 语义图标（`equipment.getEquipmentIcon` 已有 FA 名映射，可直接复用）。~~同时处理 `Images/potion-default.jpg` 404~~（已修：未配图的消耗品退回 FA `fa-flask` 纸片图标）。提示词与接入步骤见 `docs/art.md` 2.6 / 2.7
- [ ] **Q 版化遗留 · 副本入口实机回归**：`BATTLE_SCENES` 移除后「进副本 → 战斗 → 结算 → 退出」整条路径没在真实浏览器里走过一遍（单测 + smoke 只覆盖逻辑层）；用 Playwright 跑一次，重点看 `dungeon.js` 进出场景壳的切换
- [ ] **Q 版化遗留 · 敌人属性封顶平衡**：`game-metadata.js` 里有 accuracy > 95 / dodge > 50 的怪——命中 / 闪避公式下玩家几乎打不中 / 怪几乎不被打中。是数值设计决定（封顶 / 改公式 / 调表），不是 bug，需定方案后改
- [x] ~~**装备 · 界面入口分散，卸下后不知道去哪穿回**~~ 2026-12-21 **按 B 方案做完**（人物面板变换装中心）。玩家 report「装备卸下后不知道怎么手动选择穿戴」，原状：① 人物面板只能看身上 / 双击卸下（11px 小字提示），看不到背包装备；② 背包右键「使用/装备」无对比、看不到身上；③ 只有获得装备弹窗有对比卡。现在：
  - **人物面板「精炼 / 背包」页签**（`#equip-tab-btn-refine/bag` → `game.switchEquipTab`）：精炼页 = 原内容原样；背包页 `#equip-tab-bag` = **当前选中槽位部位**的背包装备列表（`game.getEquipBagItems` 按 `calculateEquipmentCombatPower` 降序；`renderEquipBagList` 每行：品质色名 / 行内境界标 `.q-realm-inline` / 精炼 / 战力，**比身上强的才 ▲ + `ring-success`**；顶部「身上：X 战力 N」基准）。点「装备」→ `es.equip(item)` 旧装自动回包；「分解」→ 复用 `showDisassembleModal(item, inv, idx, { after })`（新加 `opts.after`，不再把背包面板弹出来）。点装备槽单击 → 列表跟切部位；`openCharacterModal` 恢复上次页签；`refreshAfterEquipmentChange` 停在背包页时跟刷（别的入口换装 ▲ 要变）。闭环：卸下 → 它出现在列表里（带 ▲）→ 点一下穿回
  - **「卸下」按钮放页签行**（`#unequip-slot-btn-modal` → `unequipSelectedSlot`，两个页都可见——第一版放精炼页里，实机 Playwright 一跑就发现停在背包页时看不到）；双击卸下保留；背包满 `showAlertModal` 提示
  - 操作按钮三列：`[境界突破] [自动装备] [背包]`，「背包」= `showInventory()` 看全部 / 消耗品 / 合成；装备栏提示 11px → `text-xs`「点击槽位 → 下方看精炼 / 背包同部位」
  - **背包右键菜单**：第一项「使用/装备」→「装备」（`#context-use-label`）；顶部 `#context-compare` 对比行「身上：X 战力 N / 这件：Y 战力 M ▲」（身上空 → 「该部位未装备」）；关菜单时一起隐藏；`context-use` 删掉冗余的 `inventory.splice`（equip 自己移除）；背包面板提示文案加「按部位看：头像 → 人物 → 点装备槽 → 背包页」
  - 测试：`equipment.test.js` +6（列表排序 / ▲ 严格大于 / 空态 / 点装备后旧装回列表 / 切页签 / 卸下闭环，最小 DOM stub 挂 `GAME_SANDBOX.document`）、`characterPanelContract.test.js` +3、`inventoryPanelContract.test.js` +1；**实机** `scripts/smoke-equipment-ui.mjs`（新，Playwright，7 步：面板 → 背包页 → 装备 → 卸下 → 切部位 → 重开保页签 → 右键菜单对比行，零 console.error）
  - 原计划三条里的「单击弹菜单 卸下/精炼/对比」没做——页签 + 列表行按钮已经覆盖同样功能，弹菜单反而多一层
 
---

## 🐛 玩家 report（2026-12-17 起，按严重程度排；每条走六步法：红测试复现 → 修 → 反向验证 → 同 commit 文档）

- [x] ~~**HUD · 右下角战斗日志窗口没有消失**~~ 2026-12-17：它从来不会消失——常驻窗口只有展开 / 收起两态，收起也占一块。改为默认完全隐藏 + dock 上方 `#battle-log-fab` 入口 + 点外部关闭 + `localStorage.battleLogOpen` 记忆展开态；「最小化显示最后一条」整块删除（Toast 是唯一出口）。契约 `tests/regression/hudOverlayContract.test.js`。
- [x] ~~**HUD · 左下角属性窗口接近敌人就出现**~~ 2026-12-17：L2 ② 的「关注目标 → 弹卡」触发是点击移动后的距离判定，不是悬停。拆成：接近只亮地图关注环 + 攻击按钮；卡由 `hoverEnemy`（qmap `pointermove` → `_qmapPickEnemy`）/ `selectEnemy`（点怪钉住，不移动玩家）驱动。顺带 Q 版化这张卡（L2 做的，L3 漏了）。实机 27/27。
- [x] ~~**敌人卡 · 贴到怪头顶 + 内容砍到两行**~~ 2026-12-18（玩家：「弹窗出现在怪物头顶比较好」「内容简化、图标和文字提示不要」「名字等级地图上本来就有」）：从左下 300px 信息面板改成 tooltip——只留 强弱判定（`_enemyThreat`：速杀 / 势均 / 危险 / 慎重 / BOSS）+ 战力小字 + 蓝及以上掉落品质名；名字 / 等级 / HP / 攻防速运 / 徽章 / 图标 / 操作提示全删。锚点 = 名字牌顶部中点上 6px（qmap 每帧记 `cardAX / cardAY` → `_qmapEnemyCardAnchor` → `_positionEnemyCard`），每帧跟怪走，钳视口，太靠上翻 `.below`；`pointer-events: none` 防卡截胡鼠标把自己关掉。实机 30/30。**教训**：tooltip 不要复述场景里已有的信息（名字牌 / 血条 / 光环），只回答场景看不出来的问题。
- [x] ~~**HUD · 点选怪是否也应成为攻击目标**~~ 2026-12-18（玩家定：「点击敌人应该走到敌人附近，然后攻击按钮就可以攻击」）：`selectEnemy` 设 `_enemyTarget` + 立刻 `showAttackConfirmation` + `_approachEnemy` 走到离怪 4 单位处；`checkSceneMonsterCollision` 里点选目标优先于最近怪（失效自动退回）；点空白取消。实机 37/37。
- [x] ~~**HUD · 按钮亮着就能隔着 60 单位开打**~~ 2026-12-18（玩家：「为什么点击怪物直接显示攻击而不是走近敌人，到了敌人附近才显示攻击」）：亮 = 目标锁定、按 = 打它——`onclick` 绑 `_attackTarget`，离怪 ≤ 感知范围 × 0.6 直接打，不够近先走过去、到了自动进战斗；`_attackWalking` 防重复发起，任何别的移动经 `movePlayerTo` 复位（中途改主意到了不打）。实机 40/40。
- [x] ~~**地图 · 有些怪不跟着玩家转向**~~ 2026-12-18：`qfacing.js::ART_FACING` 里 37 张敌人登记 F（永不镜像），逐张放大复核只有 8 张真正对称，其余 29 张是 3/4 侧面 → 改 L / R。`qartQbar.test.js` 钉死 F 名单。**教训**：AI 出图朝向登记用拼图放大看，别信缩略图里的「像正面」。
- [x] ~~**自动战斗点了没反应**~~ 2026-12-18：`combatlogic.js` 末尾的 `prototype.toggle/start/stopAutoBattle` 把 `game.js` 的 class 方法盖掉，旧版还读写废弃字段、非战斗时直接 return。拆成 `AutoBattlePolicy`（纯决策）+ `AutoBattleController`（定时器），`game.js` 门面唯一入口；读档恢复开关。实机 10/10（开启 → 进战斗 4.2s 出手 4 次 → 关闭 0 次 → 刷新恢复）。**教训**：同名 `prototype.*` 和 `class` 方法并存时后者被加载顺序吃掉——契约测试钉住「combatlogic 不再定义这三个」。
- [x] ~~**资源 404 四连**~~ 2026-12-18：神秘旅者立绘 `character_11` → 实际 `character_03`；化神境人物立绘拼出不存在的第 6 张 → `getCharacterArtUrl()` 走 `qart.js::heroUrl`；`potion-default.jpg` → 退回 FA 图标；`gen_enemy_art.py` 读已归并的 `docs/ai-art-prompts.md` → 改 `art.md`（`build_assets.py` 顺带支持 `equip-` / `potion-` 前缀，`art.md` 补副本怪 / 装备槽 / 药水提示词）。
- [x] ~~**敌人卡 · 站着不动怪走开**~~ 2026-12-19：`checkSceneMonsterCollision` 只在点击移动 / 场景建好时跑，玩家站着不动、怪走开时关注环 / 攻击按钮不会自动收。现在 `qmap.js::animateMapScene` 每 6 帧（和迷你地图同频，战斗中跳过）调一次 `checkSceneMonsterCollision`；逻辑层用 `_focusEnemyInfo` 记住上次写进 DOM 的关注目标，目标没变时不重复 `showAttackConfirmation` / `clearEnemyInfo`（不重建卡片、不重绑 `onclick`），目标消失 / 走出感知范围时自动清一次，空场景不再每帧 warn / 重写 DOM。`showAttackConfirmation` / `clearEnemyInfo` 同步维护 `_focusEnemyInfo`。`map.test.js` +2（目标没变不重复写 DOM / 怪离开后自动清且只清一次）、`qmap.test.js` +1（每 6 帧调用、战斗中不跑）。
- [x] ~~**开发流程 · 契约测试切 CSS 的坑**~~ 2026-12-17：`index.html` 的注释里也有 `<style` 字样，`HTML.lastIndexOf('<style')` 会切到注释上、丢掉词汇表前半段（`storyOverlayContract` 侥幸通过因为规则在后半段）。已改成按行首 `\n    <style>` 定位；全 `tests/` 搜过只有这两个文件切 CSS。**经验**：切 HTML 里的块用行首锚点，别用裸 `indexOf('<tag')`——注释 / 文案里随时可能出现同样的字串。
- [x] ~~**战斗 · 飞行 BOSS（麒麟）太高**~~ 2026-12-19：`battle2d.js::_b2dApplyLayout` 飞行抬高写的是 `0.4 × h`，而 `h = 0.34H × sizeMul`，BOSS 1.45× 后抬高 0.197H（+ 0.03h 悬浮）接近屏幕顶。改为按基准身高 `0.34H × 0.4` 算抬高（普通飞行怪仍 = 0.4 自身身高 0.8 单位；BOSS 封顶 0.136H），抬高量不再随体型放大；`unitY` 不变，阴影 / 飘字 `resolvePos` / 血条位置自动跟随。`battle2d.test.js` +1（BOSS 抬高 ≤ 0.14H 且 > 0.1H，普通怪仍 0.4 身高）。**教训**：按比例抬高时先想清楚比例乘的是「基准尺寸」还是「放大后的尺寸」。
- [x] ~~**战斗 · 敌人被击倒血条不先扣空**~~ 2026-12-19：两处原因——① `combatlogic.js::_useSkillImpl` 的伤害技能在 hit 回调飘字 / 扣蓝，却把 `enemy.hp = result.updatedEnemy.hp` 拖到 end 回调（+440ms），血条和飘字根本不同帧；② 击杀后 `enemyDefeated` 置位 / `removeEnemyModel` 置 null，`updateHealthBars` 当帧直接隐藏 / 跳过血条，红条从没画到 0。修：hit 回调命中即写 hp，扣蓝 / 扣血 / 飘字 / `updateHealthBars` 同一回调；血量条被击败时先 `scaling.x = 0`，白条残影还在追时保持可见，`_b2dTick` 在白条追完后才隐藏；多敌人 `removeEnemyModel` 先扣空再播倒下淡出；`enemyDefeated()` 后补刷一次血条（不改奖励 / 关窗时序）。`tests/combat/combatlogic.test.js` +2（hit 回调写 hp + 刷新 / 击杀后 `enemyDefeated` 再刷）、`battle2d.test.js` +2（单目标扣空→450ms 停留→白条追完隐藏；多目标 `removeEnemyModel` 前扣空）。**教训**：击杀演出不能靠「隐藏元素」代替「数值归零动画」；表现层需要先看到 0 再消失。
- [x] ~~**战斗 · 玩家和宠物血条 / 蓝条扣除不明显**~~ 2026-12-19：bug 原因——`battle2d.js::updateHealthBars` 用的是 `persistentState.player.maxHp / maxEnergy`（基础上限），而玩家实际血量 / 灵力含装备 / 境界 / VIP 加成（`getActualStats()`；存档「亮亮」hp 1378 / maxHp 900、energy 657 / maxEnergy 500）→ 比例被钳成 1，掉一大截血条仍满格；顶栏 `UIManager.updateEnergyDisplay` 同样用基础上限。改为优先取 `getActualStats().maxHp / maxEnergy`（缺失 / 抛错回退旧字段），`UIManager.updateEnergyDisplay` 同步。宠物条本身数值正确（`getPetStats` 与 `buildBattlePet` 一致），「不明显」来自：单敌人战斗敌人根本不打灵宠 / 技能才打宠物、宠物攻击不耗灵力（蓝条永远满）且条宽仅 90px；属于数值与演出设计，本次不改战斗公式。`battle2d.test.js` +1（实际 1500/200 时 1350→0.9、150→0.75，无 `getActualStats` 回退）、`UIManager.test.js` +1（75/200→37.5%，异常回退）。**教训**：血条比例的分母必须和战斗引擎用的「实际属性」同一来源；「看起来没动」先查是不是被 clamp 在 1。
- [x] ~~**战斗 · 敌人有时不面向玩家**~~ 2026-12-19：`battle2d.js::_b2dAddEnemy` 无立绘走妖兽剪影兜底时只设了 `a.facing = 1`，没清空 `a.artUrl`；`scaleXFor` 仍按 `ART_FACING` 表查原图朝向，`L` 类怪（如雪原狼）把本就朝左的剪影镜像成朝右 → 背对玩家，resize 重排后也错。修：剪影兜底时 `a.artUrl = null`；`battle2d.test.js` +1（雪原狼纹理 404 → 剪影 `scale.x > 0`、`artUrl` 为 null、`_b2dLayout` 重排后仍 > 0）。**教训**：兜底分支必须把「决定外观的上游状态」一起清掉，半清状态会被后面的通用函数重新消费。**2026-12-19 二次修复（玩家：还是没完全修好）**：剪影只是其中一条路——更多时候是 `qfacing.js::ART_FACING` 表本身登记反了：上一版「逐张复核」把 8 张敌人全记成 `R`，其中有 4 张原图明明朝左（凤灵 fengling / 凤神 fengshen / 火凤凰 huofenghuang / 神雕 shendiao）→ 战斗里朝左看时被镜像成朝右背对玩家；另 4 张其实是正面（冰精 juren / 森林蜘蛛 senlinzhizhu / 山魈 shanxiao / 游侠 youxia）→ 改 `F`。同时发现灵宠 2、3 阶有 7 张原图朝右却记成 `L`（火鸦 2/3、玄龟 3、灵狐 1/2、雷鹰 2/3）、男号 3-5 档 3 张原图朝右却记成 `L`（高级男号战斗里背对敌人）→ 全部改 `R`；敌人立绘实际全部朝左 / 正面（表里已无敌人 `R`），F 名单定为 12 张。测试：`qartQbar` 用例改为锁「敌人无 R + F 12 张 + 4 张左向原图 + 灵宠 / 男号 R 名单」；`battle2d.test.js` 新增真实表 + 真实 URL 的战斗用例（这 5 只怪 + 男号 4/6/8 境 + 火鸦 2 阶的 `sprite.scale.x > 0`）；反向验证：还原旧表 3 条红。**教训**：判朝向看脸 / 喙 / 视线朝哪边，不看身体或尾巴甩向哪边；「逐张复核」必须由独立测试锁住产物（锁 F/R 名单），不能只靠人眼看一张拼图。
- [x] ~~**宗门 · 建筑图片太小、和人物 size 完全不匹配**~~ 2026-12-19：CSS 写死 56px——那是 v2.23 换 FA 圆钮时的尺寸，建筑图接上后只有角色（≈ 181px）1/3 高，而且不随窗口变。改成 `qmap.js::_qmapSyncSectLayer` 每帧按 `segH × heroH.near × camScale`（角色屏幕高）× 1.1 写 CSS 变量 `--sect-node-h`（1280×800 下 200px），只在值变了才写；放大后原间距 12（≈ 190px）会叠 → 11 个建筑 x 整体拉到 18、`nearRange` 5 → 7（出生仍只亮掌门；两建筑正中一个都不亮）。实机 `node-check.mjs` 21/21（9 建筑 200px / 0 重叠 / 1600×1000 下 252px 跟着变）。契约 `sectGate.test.js`「建筑标高度」+「间距 > 建筑宽」。**教训**：换素材类型（FA 字形 → 建筑图）时尺寸必须重估——「有图用图」只换了内容没换盒子。
- [x] ~~**宗门 · 人在宗门走动会被建筑遮住**（用户：「建筑位置在中间合理嘛？是不是应该往后移一下」）~~ 2026-12-19 晚：根因是层级——`#sect-feature-layer` 永远在 canvas 之上，玩家是 canvas 里的 sprite，走到建筑同一列就被盖；56px 时不明显，放大到 200px 后暴露。**试了「建筑脚抬到可行走带上沿之上」不行**：建筑 200 + 玩家 181 比 438px 的行走带还高，抬上去压到背景主殿、玩家上沿离建筑脚只剩 11px 等于没解决；限制玩家 z 又少半个广场。改成标准做法：`_qmapSyncSectLayer` 每帧判「x 上和建筑盒重叠 + 玩家头顶在建筑脚线之上」→ `.q-sect-node-behind`（建筑 opacity 0.38、名字贴 0.55、0.15s 过渡），走近高亮照旧叠加；建筑脚留在带子正中（广场法阵），背景主殿不被压。顺带 `nearRange` 7 → 8（≥ 建筑半宽 + 玩家半身 ≈ 127px，否则「不高亮但半透明」）。实机 `node-check.mjs` 32/32（站修炼室正后方 / 同线 / 两建筑正中 / 出生点 / 新建筑各一张截图）。契约 `sectGate.test.js`「半透明」+ `sectMap.test.js`「nearRange ≥ 半宽」。**遗留**：dock 右下竖排那 ~90px 是视口右侧盲区，建筑恰好走到屏幕右缘会被盖一半（走两步就不压），没动相机锚点
- [x] ~~**剧情 · 初始在宗门，是不是和剧情冲突**~~ 2026-12-19：两件事。① 开场 `0_chapter_start` 还是「山村少年 / 村庄妖兽来袭 / 村长」——改成「青云宗外门弟子 / 妖兽袭山门 / 掌门喊话」，分支页「村民 / 王婶」→「同门 / 师弟师妹」；武者卷 5 段「村庄 → 上山拜师」旧剧情（`awaken_complete` 等）零触发点 → 删（含 `sceneAffinityMap`）。**宗门里没有怪**，新号第一个任务是模板生成的 `visit_map → xianxia-mountain`，所以加第 5 页引导「妖兽自山下涌来，宗门广场上一只也没有，去仙侠山峰迎击（传送阵在掌门东侧）」——分支页走完线性回到它。② **顺手发现的老 bug：新号开篇剧情从来没播过**——`triggerStory('{realm}_chapter_start')` 只在 `initMainQuest` 里，而登录初始化走 `initLevelQuests`，`initMainQuest` 只是它抛异常时的 catch 兜底（之前实机脚本都是 `skipStory` 兜底「有就跳」，所以没发现）。`game.js` 登录初始化 `!hasQuestData` 分支成功后补「`viewedScenes` 为空就播」（老存档 / 看过的不重播）。③ **再顺手**：选项好感度 `affinity: { '掌门': 2 }` 实际是 no-op——`StoryEngine.handleChoice` 的 `affinity[char] !== undefined` 守卫把初始化表（9 角色）之外的 key 直接丢；改走 `affinitySystem.addAffinity`（单一入口、会存档、表外角色自动建 key）。**不走「出生点改回山峰」**（用户：「如果去了宗门还是在山峰杀怪是不是很奇怪呢」——宗门 = 家、野外 = 历练）。实机 `node-check.mjs` 剧情 5 页逐页 + 刷新不重播。契约 `sectGate.test.js` 开场 describe 6 条。
- [x] ~~**副本 · 秘境弹「第 N 个敌人」出戏；退出后宗门刷出敌人、人站在宗门左边**（玩家：「不应该弹出来第几个敌人，应该在上面显示第几轮第几个」「秘境副本会出现退出后宗门里面刷新出敌人了，玩家出现在宗门左边，而不是秘境入口」）~~ 2026-12-19 晚：**两个根因**。① `dungeon.js::startNextBattle` / `startWave` 用 `showNotification` 报进度——它就是 `showAlertModal` 的包装，打着打着弹「第 2/5 个敌人」要点确定。改成 `#battle-modal` 内顶部居中的常驻进度贴 `#dungeon-progress`（`.hud-pill` 风格、和「退出副本」同排）：资源副本「副本名 · 第 N / M 个」、波次副本「副本名 · 第 N / M 轮」（「波」是开发术语，文案统一成「轮」）；进度同时写战斗日志，弹窗删掉。② **进副本不存 `mapState`**：`restoreMapScene` 恢复的是**上次野外遇怪**存的旧状态——山峰的怪带进宗门场景、人回到山峰遇怪的位置；`mapState` 为空时走 `generateMiniMap` 回出生点（宗门出生点 −4 = 掌门左边 = 玩家说的「宗门左边」）。`enterDungeon` / `enterWaveDungeon` 检查通过后先 `game.saveMapState()`（和 `encounterEnemy` 同一个入口），退出 / 通关 → `closeBattleModal` → `restoreMapScene` 回到秘境门口、宗门无怪。**集成用例走真实链路**（`tests/map/map.test.js`：真实 `enterDungeon → exitDungeon → closeBattleModal → restoreMapScene`，预埋一份山峰旧 `mapState` 当诱饵），去掉 `saveMapState` 红在 `x = −100`（山峰旧位置）。`dungeon.test.js` +5（saveMapState 两个入口 / 进度贴文案两种副本 / 不弹窗 / 三条收尾路径收起 / HTML 契约）。实机 `dgn-check.mjs` 15/15（进度贴「灵石矿洞 · 第 1 / 3 个」→「第 2 / 3 个」无弹窗；退出后 x=30 monsters=0；通关后同样回门口）。**教训**：`showNotification` 名字像 toast 实际是模态框——战斗中途的任何进度信息都不该走它；「退出回到哪」要在**进入时**存，不是在退出时猜。
- [x] ~~**战斗 · 是否需要实时查看玩家与敌人状态**~~ 2026-12-19（设计结论，不改代码）：现状已有头顶血条 / 灵力条（含扣血白条残影，本次又修了扣空与实际上限）、悬停角色 tooltip（HP / 灵力 / 攻防速幸运 / 命中闪避暴击暴伤韧性）与顶栏蓝条 / 血条；战斗中实时看数值可用「头顶条 + 悬停 tooltip」组合，不需要再加常驻面板挡画面。已知不足（记录待办）：tooltip 是悬停瞬间快照、不会随伤害实时刷新；多敌人模式下悬停任意怪读的都是 `transientState.enemy`（当前选中 / 主目标）而非被悬停的那只；若要更直观可在血条旁加数值或让 tooltip 实时跟随目标。**2026-12-19 追问「悬停还有意义吗？一般游戏会设计这种悬停吗？」**：结论——悬停只是桌面鼠标的顺带快捷方式，不应作为战斗看信息的唯一 / 主入口。实时和移动端游戏里悬停很少是主交互（没有 hover、边打边移动光标容易丢、`pointer-events` 还会挡点击）：常见做法是点击选中 / 长按查看目标详情（固定在选定目标或屏幕角落、随伤害实时更新），玩家 / 灵宠状态常驻顶栏或左下角；MOBA / ARPG 只在选中目标时显示目标信息，回合制 RPG 多为点击 / 切换目标看详情。建议：把战斗内「悬停 tooltip」降级为桌面快捷方式，主路径改成选中目标后展示一张实时刷新的目标卡（触屏长按等价），玩家 / 灵宠条补上数值；待定方案后实施。
- [x] ~~**等级 · 突破后「掉回 1 级」、面板 Lv.6 对怪 Lv.27（设计决定，用户：「玩家每次等级重置为 0 是合理的设计吗？是不是等级直接加上去比较好？」）~~** 2026-12-19：**内部不动，可见出口统一总等级**。重置本身不改变击杀数（怪按 `calculateTotalLevel()` 给经验），伤的是体感和数字一致性；直接删那一行会让总经验需求变约 17 倍（经验公式按阶段内等级算）。新增 `game.getLevelDisplay()` / `getTotalLevelAt()` / `getBreakthroughTargetText()` 唯一真相源，顶栏 / 人物面板 / 升级日志 / 突破提示 / 突破成功弹窗 / 主线目标 / 主线面板头 7 处出口改总等级，阶段内进度以后缀「（初期 6/10）」保留。`tests/game/game.test.js` +16，实机 `lv-check.mjs` 14/14。**教训**：① 「可见数字」和「内部单位」分离时，所有出口必须从同一个函数取值，不能各自从原始字段拼——主线面板头就是「总等级取 player、阶段进度取 mq」两个来源拼一行，玩家通过任务奖励升级后会自相矛盾；② 契约测试的 regex 里全角括号会被 edit 工具做「typographic variant」归一化成半角，用 `\uFF08` / `\uFF09` 写；③ `loadRealGame` 沙箱里的 `document` 是沙箱自己的，`vi.stubGlobal('document')` 改不到它，要直接赋 `sandbox.document`。
- [x] ~~**图鉴 · 玩家 report「有怪物没有办法获取图鉴」**（严重）~~ 2026-12-19 走**方案 2「保留 3 条 key，按实际生成表生成」**：`getEnemyCategories()` 只列真能生成的 key（普通 = mapping 全集 / 精英 = 左 ∪ 中段池 / BOSS = 右段池；分段取法和 `map.js::getEnemyZonePool` 同一规则），副本精英改成从 `enemy_types` 整池随机。总数 297 → 208，老存档 key 全部仍合法。顺带：面板精英 / BOSS 格标签加前缀（原来和普通格同名同图）、`ConfigValidator` 补上从未生效的 `resourceDungeons` 校验、新文件 `tests/ui/CollectionPanel.test.js`。契约 `tests/regression/collectionKeyReachable.test.js`；实机 `ck-check.mjs` 6/6。**方案 1（物种制 1 物种 3 星，key 去后缀 + 老存档迁移 + 面板重做）没做**——如果要改成那种，再开一项。
  - 原分析：根因 = `建议.md` §3.2 的规则 bug——`collectionSystem.js:70-71` 给每个 baseName 生成普通 / `_elite` / `BOSS` 三条 key，但精英只在左 / 中段出、BOSS 只在右段池随机，约 68 个 BOSS key 数学上永远点不亮；副本精英固定 `enemy_types[0]`（`dungeon.js:315/997`）。
- [x] ~~**存档 · 补统计字段（创建时间 / 累计在线秒 / 累计击杀）→ 才能「跑存档漏斗」代替整晚模拟**~~ 2026-12-19：`src/core/PlayerStats.js` + `game.js` 三个钩子（新号写 `created`、`saveGameState` / `beforeunload` 累加在线秒、`battle:victory` 计击杀）+ 只读脚本 `scripts/analysis/funnel.mjs`。老存档补 0 = 未知，不拿 mtime 冒充。实机 `ps-check.mjs` 8/8。**注意**：本地 4 个老存档都没有统计字段，漏斗数据要等玩家登录新版后才有意义；顺手修了升级纸贴 `Lv.N` 还是阶段内等级的漏网之鱼。
- [x] ~~**世界地图 · 锁定节点不写解锁条件（玩家不知道第二张图怎么解锁）**~~ 2026-12-19：节点只有「🔒海滩」，没有条件；`travelToMap` 的拒绝提示「需要达到 炼气 期」中间多个空格、也不说当前是什么境界。新增 `game.getMapUnlockHint(mapType)` 单一真相源（`{ ok, text: '需炼气期', realmRequired, realmName }`），三个出口都从它取：世界地图锁定节点圆下方挂金色小字 `.req`、`getAvailableMaps()[].unlockText`、拒绝提示「境界不足！仙侠海滩 需炼气期（当前 武者初期）才能进入。」。**门槛数值不动**（海滩仍炼气）。`game.test.js` +7（hint / unlockText / 节点渲染 / 锁定不可点 / 境界够了小字消失 / 拒绝文案 / 三出口走同一函数）。实机 `wm-check.mjs` 5/5。
- [x] ~~**地图 · 「一个地图一下就走完了」→ 章节化**（用户追加要求：「保证每一章节都有对应的普通，精英和 boss 怪物」）~~ 2026-12-19 晚：分析——卷轴 2.77 屏 / 24 只 / 8.2s 走完，问题不是「太短」而是**走完一遍什么都没变**（段级刷新循环、怪等级 = 玩家 ±1、`mapRewardMultipliers` 死配置）。方案：每张野外图 **3 章**（`metadata.mapChapters`），每章自己的三段种族池 + `levelOffset` 0/2/4；第 1 章 = 原 `mapEnemyZones` 原样（老玩家无感）；走到右边界 → 首通 + 进下一章，左边界 → 退回。逻辑层新文件 `mapChapter.js`（章节表 / 分布（保底 ≥ 1 普通 / 精英 / BOSS）/ 切章 / 边界触发（冷却）/ 首通），表现层新文件 `qchapter.js`（色调叠层 / 标题卡 / 出口标 / 章节点），`map.js` 只加 `poolOf` 透传 + 委托（1533 行不再膨胀），`qmap.js` 只加 3 处钩子。存档 `mapChapter { [mapType]: 章 }` / `clearedChapters { [mapType]: [] }`（`SaveMigration` 幂等）。图鉴 key 改并集所有章的池（洞穴 / 仙境 BOSS 格 1 → 4~5，总数 208 → 235）。`ConfigValidator` 校验 `mapChapters`（每章 3 段非空、右段 = BOSS 区、名字在本图 mapping、第 1 章 = `mapEnemyZones`）。测试 `mapChapter.test.js` 29 条 + SaveMigration 3 + ConfigValidator 6 + 图鉴 2 + sectMap 行为锁定；反向验证 6 处全红（**抓到一个缺口**：去掉 `Math.max(1, …)` BOSS 保底测试仍绿——当前配比 `ceil(24 × 0.08) = 2` 恰好掩盖，补「负境界保底」用例锁死）。实机 `ch-check.mjs` **12/12**（第 1 章 24 只 chapter=0 + BOSS 在右段池 → 小地图 3 节点当前 ① → 右边界切第 2 章：存档 / cleared=[0] / 标题卡 / 返回标 / tint / 怪重摆 chapter=1 / `player.exp` 真加 / x=−108 → 第 3 章「尽头」+ 再走「最深处」不切 → 左边界退回不发奖 → 刷新持久化 → 宗门不画 → 零 JS 错误）。**实机前抓到的 bug**：首通奖励第一版写 `this.addExp()`——游戏里根本没这个方法，单测 mock 了它才绿，实机一分经验没发；改成项目惯例 `player.exp += …; checkLevelUp()`。**教训**：单测不要 mock 不存在的封装——`typeof this.xxx === 'function'` 守卫 + mock 会让「没发奖」看起来像「发了」。
- [x] ~~**地图 · 「一直开不了第二张地图」→ 门槛细化到阶段**~~ 2026-12-20（经验曲线改总等级后的连锁）：海滩 = 炼气从 ~250 杀变成 **2,127 杀 / 5.9h**，10 张图挤在 6 个境界点上（最后一张 1451 级 / 78h）。修法：`mapRealmRequirements` 加 `stage`，10 张图按击杀节奏重排（海滩武者中期 163 杀 / 0.5h → 森林武者后期 → 平原炼气前期 → 湖泊炼气中期 → 峡谷筑基前期 → 沙漠筑基后期 → 洞穴金丹前期 → 仙境金丹后期 → 火山元婴中期 ≈ 54% 进度）；`getMapUnlockHint` 比较「realm 高 → 开；同 realm 看 stage」，文案「需武者中期」；配比 / 图鉴分类跟 realm 走。测试 `game.test.js` describe 重写（+2 节奏契约）；反向验证 2 处；实机 `gate-check.mjs` 8/8。**没动**：`mapRewardMultipliers` 死配置、敌人等级固定区间（见「地图章节化」区）
- [x] ~~**敌人等级固定区间**~~ 2026-12-20：怪等级不再 = 玩家 ±1——每章配 `level: [lo, hi]`（10 张图 30 章按门槛表推导，山峰 1–10 … 火山 1710–2009），`mapChapter.js::rollEnemyLevel` 区间随机 + 软上限「玩家 + 5」、不低于下限。经验 / 掉落公式不动（按怪等级算，回旧图自然递减）。测试 +5；反向验证 3 处；实机 `lv-check.mjs` 9/9。**待观察**：深入第 3 章在玩家练上去之前被软上限压成「玩家 + 5」，是否有「深入没意义」的体感
- [ ] **地图 · 「刚解锁就能打」体感**：~~门槛前移后海滩怪配比按武者算（BOSS 8% / 精英 25%），但怪等级仍 = 玩家 ±1，和山峰一样难——「换图」只换皮不换难度~~ 2026-12-20 和「敌人等级固定区间」一起解决了：海滩怪 = 31–50 固定，刚解锁时第 1 章同级、第 3 章更强
- [x] ~~**等级 · 「打一两个怪就能升级」→ 经验曲线按总等级算**（用户定「业界标准 / 中档」）~~ 2026-12-20：**根因**是升级需求按阶段内等级（突破归 1）算、杀怪经验按总等级（×20）给——两头不是同一个数，每次突破后暴涨：炼气 1 级一杀升 6 级，炼气 10 阶段共 55 杀 vs 武者 407。12-19 只统一了显示层，当时文档还写「重置不改变击杀数」（认知错误，已改）。修法：`Progression.expRequiredForLevel(总等级) = 40 × T^1.35`，`game.js` 四调用点全传 `calculateTotalLevel()`；满级 43,683 杀（≈ 100 小时），`EXP_BASE` 唯一旋钮 + 平衡契约锁形状。**实机抓到两个单测 mock 掩盖的 bug**：① `loadGame` 在 `fetchGameMetadata` 之前调 `_migratePlayerProgress` → 读 `realmConfig` 崩，**所有老玩家登录即「加载游戏失败」**；② 无 metadata 时按近似曲线夹 exp，4220 → 40。修法：无 metadata 只做防御性清理，metadata 到了再调一次。实机 `exp-check.mjs` 6/6。**教训**：① 单测 fixture 一开始就给 `metadata`，掩盖了「加载顺序」这一类 bug——老存档路径一定要实机 reload 一次；② `rv-edit.mjs` 不能并行（共用 `.bak`），已加锁。

---

## 🔧 架构收口（高优先级）

来源：2026-12 的 3D→2D 迁移。迁移本身走的是「保持 `this.battle3D` 句柄形状不变、逻辑层零改动」的策略，
这让迁移风险很低，但留下了下面这些收口工作。

### A. 场景壳契约统一
- [x] ~~`this.battle3D` 改名~~ 2026-12-16：拆成 `this.mapScene`（qmap 地图壳）/ `this.battleScene`（battle2d 战斗壳）两个属性，互斥存在。源码 265 处 + 测试 85 处替换；`dungeon.js` 的 `!_qmap`、`map.js` 的 `player._qmap`、`refreshSceneEnemies` 的 `!_b2d` 全部消失；销毁统一到 `map.js::_disposeSceneShells()`。契约测试 `tests/regression/sceneShellSplit.test.js`
- [x] ~~`battle2d.js` 各 `play*` 动画的 `!b3d._qmap` 守卫~~ 2026-12-16 已删（壳只可能是战斗壳）
- [x] ~~`qmap.js::createHealthBar(s)` / `updateHealthBars` 仍按 `isQmap(this)` 分派到 `BATTLE_IMPL`~~ 2026-12-16：qmap 不再覆盖这三个方法（它们是 battle2d / 逻辑层的战斗血条契约），地图敌人血条改由帧循环调 `_qmapUpdateEnemyBars()`；`BATTLE_IMPL` 和 `isQmap` 删除（异步守卫改名 `hasMapScene`）。`createHealthBar(s)` 在 battle2d 之外零调用，不需要改独立名
- [ ] `Vec3`（x/y/z + `clone/add/copyFrom`）在 2D 里只剩 x/z 有意义、y 是「半个身高的单位数」——改为明确的 2D 坐标类型，`position.y` 的下沉动画改用像素
- [x] ~~3D 时代命名清理：`initMap3DScene` / `animateMap3D` / `#battle-modal-3d-container`~~ 2026-12-16：改为 `initMapScene` / `animateMapScene` / `#battle-scene-container`（源码 + 测试 + 文档 76 处；`createHealthBars` 是 battle2d 多敌人血条的真实方法，不是遗留，不改名）
- [x] ~~`sizes.js` 里只剩 3D 模型才用的身体尺寸常量（`QUAD_*` / `SERPENT_*` / `BIRD_BODY_*` / `AQUA_*` / `HUMANOID_*` / `PLANT_*` / `GOLEM_*` / `GHOST_*` / `HEALTH_BAR_Y_*` / `getHealthBarY` / `ENEMY_SCALE_*`）~~ 2026-12-16 删除（142 → 37 行）；`SKY_SIZE` 及其魔法系数派生（`× 0.47`）改为直接声明 `MAP_HALF_WIDTH: 117`，与 `SPAWN_X` / 测试断言的真实基准一致（此前运行时算出 118，测试按 117）。`PLAYER_BOUNDARY` 保留为同值别名

### B. 表现层去重
- [x] ~~`qmap.js` 与 `battle2d.js` 各有一份 `Vec3` / `makeBarShell` / `HERO_TIERS` + 立绘分档 / `texCache` + `loadTex`~~ 2026-12-16：抽到 `qart.js`（`MAP_ART` / `ENEMY_ART` / `HERO_ART` / `HERO_TIERS` + `heroUrl` / `enemyUrl` / `petUrl` / `stageOf`，252 行）、`qfacing.js`（`ART_FACING` + `artScaleX` + `loadTex` + `Vec3`，78 行）、`qbar.js`（血条壳 `makeShell`，78 行；`ghost: false` = 地图朴素条）。`qmap.js` 1090 → 800 行。行为契约 `tests/regression/qartQbar.test.js`，源码契约 `sceneShellSplit.test.js`
- [x] ~~`window.__qmapMapArt` / `__qmapEnemyArt` / `__qmapArtFacing` / `__qmapArtScaleX` / `__B2D` / `__qmapHeroUrl` / `__qmapApp` 跨文件全局~~ 2026-12-16：前四个变成 `window.QArt` / `window.QFacing`（正式模块接口），`__B2D` → `window.B2D`（battle2d 三件套的正式接口），`__qmapHeroUrl` / `__qmapApp` 零读取、删除。页面脚本 `window.__*` 归零（契约测试锁定）
- [x] ~~`qmap.js` 顶部在加载时捕获 `battle2d` 的 `createHealthBar(s)` / `updateHealthBars`（`BATTLE_IMPL`，隐含加载顺序依赖）~~ 2026-12-16 删除，见 A
- [ ] `qmap.js` 单文件 800 行混了程序化纹理 / 坐标映射 / 场景壳 / 输入 / 帧循环 / 小地图 → 按职责拆分（资源表已抽出）

### C. 表现层不越界进逻辑层
- [x] ~~`battle2d.js::_b2dWrapUseSkill` 运行时 monkey-patch `useSkill`~~ 2026-12-16 已删：`combatlogic.js` 里 `useSkill` 成为薄包装（`_useSkillImpl` + `updateHealthBars()`），`tests/regression/useSkillHealthBarRefresh.test.js` 锁定
- [x] ~~`qmap.js` 帧循环里直接调 `refreshZoneIfEmpty` + `addBattleLog`~~ 2026-12-16 移回 `map.js::onPlayerZoneChanged(playerX)`：帧循环只传玩家 x、为返回的怪建立绘；刷不刷 / 日志在逻辑层
- [x] ~~`qmap.js::handleKeyPress` 复制了 `map.js` 的技能快捷键表 `h/j/k/l/;` → 保留一处~~ 2026-12-16 核实：`map.js` 已没有 `handleKeyPress`（逻辑层单独跑时不处理键盘），`qmap.js` 是唯一实现，注释已改
- [ ] `battle2d.js` 防御姿态（`defenseActive`）和护盾（`shieldValue`）在视觉上是**同一个**蓝色椭圆（`createDefenseEffect` 不区分、`defenseEffect === defenseShield`），`updateHealthBars` 按 `defenseActive || shieldValue > 0` 显隐。3D 时代是两个独立效果（黄球 + 蓝环）。要么视觉上分开，要么文档写明"2D 版合并"。当前「合并」行为已由 `tests/combat/battle2d.test.js` 的真实用例锁定（2026-12-16）；原来断言相反行为（`removeDefenseEffect` 保留护盾）的 `shieldEffect.test.js` 测的是 `MockFactory` 自带方法，已删除——决定分开时改那条真实用例即可

### D. 文件体量（开发流程 §3.1：类 ≤250 行、新文件 ≤300 行）
- [ ] `game.js` ~7960 行（Q 版化 L3 抽出 `collectionPanel.js` / `equipmentPrompts.js` 后从 8412 降下来）：按职责拆（状态/存档、背包/商店/合成、任务、UI 事件绑定、设置），原型方法分文件挂载
- [ ] `combatlogic.js` 1507 行：`useSkill` 单方法 ~370 行，伤害技能/非伤害技能/效果应用拆函数；两处 `skill.effects / buffs / debuffs / shield / energyRecover` 应用块完全重复
- [ ] `equipment.js` 1572 行：生成 / 精炼 / 合成 / 图鉴拆分（2026-12-16 已先把属性公式收敛到 `calculateStatsFromTemplate` 一个入口，拆分时不会再复制公式）。**具体拆法 + 先修的 bug 见 E 节**
- [ ] `map.js` ~1400 行：布局生成 / 寻路碰撞 / 场景生命周期 / 小地图拆分
- [ ] `qmap.js` 803 行 / `battle2d.js` 1063 行：见 A / B 节

### E. 装备逻辑收口（2026-12-20 用户问「装备处理是不是统一在一个地方」时审计；和 D 的 `equipment.js` 拆分是同一件事，先修 bug 再拆）

现状：装备逻辑散在 `equipment.js`（1671 行，逻辑 + DOM 渲染混放）/ `game.js`（~900 行：穿脱 / 合成 / 战力）/ `jadeShop.js`（重铸）/ `equipmentPrompts.js`（换装）四处。生成 / 属性公式 / `itemLevel` 解析**已经**是唯一入口（`generateEquipment` / `calculateStatsFromTemplate` / `resolveItemLevel`），不要动；要收的是下面这些。

- [x] ~~**E1 · 精炼加成公式三份不一致（数值 bug）**~~ 2026-12-21 修：`EquipmentSystem.refineBonus(stat, base, N)` 静态纯函数——比率属性 `base × N × 0.1`（无保底）、整数 `max(N, floor(base × N × 0.1))`，三处（`calculateEquipmentEffects` 进战斗 / `updateRefineEquipmentStats` 面板 / `game.calculateEquipmentCombatPower` 战力）全改调它。**设计决策**（存档数据：亮亮 16 件 +10、萌萌 8 件，精炼过的百分比属性基数 0.1–0.25）：按 UI 承诺「基础属性 +10%/级」走；旧实战公式 `0.005×N` 固定值在 0.1 基数上是 +50%、在 0.25 上是 +20%，超比例。`critDamage` 保持在 `PERCENTAGE_STATS`（生成时和比率属性同尺度），新增 `isRatioStat`（= PERCENTAGE_STATS 去 critDamage）给显示 / tooltip 用——以前 `critDamage: 20` 在精炼面板 / tooltip / 刷新对比卡显示成「2000.0%」。顺带：`STAT_NAMES` 字典三处手抄收成一份 + `formatStatValue`；`game.getActualStats` 里一个从未使用的 `percentageStats` 死变量删掉；`game.js` 两处 tooltip 的手抄列表改引 `isRatioStat`。测试 `equipment.test.js` 84（+3：公式形状 / 三处一致 / 源码契约不再手抄），反向验证 3 红
  - 原：`calculateEquipmentEffects` L1367 百分比 `0.005 × N`；`updateRefineEquipmentStats` L840 / `calculateEquipmentCombatPower` L3464 `base × N × 0.1`。后果：暴击 0.112 的金武 +10，面板显示 +11.2%、自动装备按 +11.2% 判「值得换」、实战只 +5%
- [x] ~~**E2 · `PERCENTAGE_STATS` 四份手抄**~~ 2026-12-21 和 E1 一起修：`game.js` L3016（死变量，删）/ L3282 / L3329（tooltip，改引 `isRatioStat`）/ L3458（战力，改调 `refineBonus`）
- [x] ~~**E3 · 「卸下装备」两套实现，行为不同**~~ 2026-12-21 和 E4 一起修：唯一实现 `EquipmentSystem.unequip(slot) → { ok, item, reason: 'empty' | 'inventory_full' }`（容量检查在确保 inventory 是数组之后、装备留槽位、日志统一「卸下了 X，已放回背包！」）；`game.unequipItem` 变薄转发、`equipment.unequipEquipment` 变别名；人物面板 / 主界面槽位双击都走它
- [x] ~~**E4 · 换装四个入口各写一遍「旧装回包 → 新装进槽 → 清缓存 → 刷 UI」**~~ 2026-12-21 修：`EquipmentSystem.equip(item, { fromInventory = true, deferRefresh = false }) → { ok, replaced, reason }` 唯一状态变更入口（inventory 兜底成数组 / 从背包移除 / 旧装回包 / 清缓存 / 发 `equipment:changed` / `refreshAfterEquipmentChange`）。四个入口全部改调它：`game.equipItem` 薄转发（保留 `equipment:equip` 事件契约给 UIManager / 测试）/ `autoEquipBestGear` 逐件 `equip(deferRefresh)` 结束刷一次（**修了漏刷人物面板装备槽**）/ `equipmentPrompts.confirm` 直接 `equip(newItem, { fromInventory: cfg.removeFromInventory })`（删掉手写的「置 null → splice → push 旧装」）/ `checkAndEquipBetterGear` 删手动 splice。`UIManager` 新增监听 `equipment:changed` → `playerStats` + `healthBars`；`refreshAfterEquipmentChange` 有 `uiManager` 时不再手刷 `updateUI` / `updateHealthBars`（交给监听），只补人物面板两个刷新。测试 +4（`autoEquipBestGear` 首次有真实用例：两件换装只刷一次 / 没更好的不动 / 同战力不换；UIManager 监听回调登记 playerStats+healthBars）
  - 顺带修测试 fixture：`equipment.test.js` 第二个 `beforeAll` 整体替换 `globalThis.window = { EnemyScaling }`，会把 `window.eventManager` 一起抹掉 → 改合并
- [x] **E5 · 合成逻辑在 `game.js`，和 DOM 分不开**：`performCraft`（L6217）/ `autoCraft`（L6499）/ `getCraftableEquipmentIndices` / `getNextRarity` / `updateCraftSuccessRate` 约 500 行，`performCraft` 里一边算成功率一边 `querySelectorAll('[craft-data-slot]')` 读 `dataset.itemId`，还有 `setTimeout` 动画。~~成功率表写了**两份**（L6170 预览 / L6291 结算，同一次合成查两次）；品质顺序 `['white','blue','purple','gold','rainbow']` 写了两份（`equipment.js` L50 / `game.js` L6405）；`rainbow: 30` 成功率是死代码（彩装不可合成，L6284 先拦）~~ **2026-12-21 已收**：`EquipmentSystem.craftSuccessRate(rarity)` 一处（预览 / 结算都调它）+ `CRAFT_FUSION_STONE_BONUS` + `RARITY_ORDER` 共享，死分支删。**同批做掉数值调整**（用户：「概率根据品质调整，低等级容易些，高等级难些」→「不同玩家阶段的装备也需要递减成功率，金丹应该比武者装备难很多」→ 选 A 方案）：`craftSuccessRate(rarity, level) = floor(基准 × 衰减^(level−1))`，配置 `CRAFT_RATES`——白/蓝 100×0.88、紫 90×0.88、**金 40×0.75**（金 → 彩 武者 40 → 金丹 16 → 化神 9）。武者白 / 蓝必成（停留最久、失败只有挫败）。模拟（`.oc-tmp/rainbow-sim.mjs`）：全员 ×0.88 时全套彩装武者 1.3h / 金丹 1.7h / 化神 1.9h（境界的 5%），40×0.75 后 2.2h / 4.1h / 5.2h（金丹是武者 1.9 倍；炼气 2.7h、筑基 3.4h、元婴 4.7h）。失败返还 1 件原品质能再合，真实有效产出 = p / (1 − (1−p)/3)：旧 60% 其实是 69%，新武者 40% → 50%、金丹 16% → 22%。合成石 +20% 不动。**结构性上限**：光调成功率最多把化神拉到 ~6h（境界 14%），后段装备目标需别的机制（不在本次范围）。`tests/game.test.js` 边界 + 源码契约，反向验证 4 组全红。**剩余**：`EquipmentSystem.craft(items, { useFusionStone }) → { ok, result, rate, reason }` 纯逻辑，DOM 层只负责收集物品 / 渲染槽位。**2026-12-21 已收**：`EquipmentSystem.validateCraft` / `previewCraft` / `craft` / `getNextRarity` / 实例 `craftSuccessRate`；`game.js::updateCraftSuccessRate` 只调 `previewCraft`，`performCraft` 只收集 3 件物品 + 调 `craft` 结算 + 刷新 UI（校验 / 扣石 / 抽品质 / 失败返还全在纯逻辑）。`tests/equipment/equipment.test.js` +8 条，`tests/game.test.js` 源码契约改。
- [x] **E6 · 重铸在 `jadeShop.js`**（L166 `reforgeEquipment`）：商店类里的装备操作，自己拼 `shuffle + calculateStatsFromTemplate + 补 itemLevel`。搬到 `equipment.js`，`jadeShop` 只负责扣石头。**2026-12-21 已收**：`EquipmentSystem.validateReforge(slot)` / `applyReforge(slot, prepared)`；`JadeShop.reforgeEquipment` 只做校验 → 扣重铸石 → 委托 → 存盘，不再含属性重算 / 洗牌 / 随机。`equipment.test.js` +3 条。
- [x] **E7 · `equipment.js` 逻辑 + DOM 混放**：`updateCharacterEquipmentDisplay` / `updateSingleEquipmentSlot` / `renderRealmBadge` / `updateRefineInfo(Modal)` / `updateRefineEquipmentStats` / `updateEquipmentDetailPanel` / `showRefreshConfirmModal` / `generateStatsComparisonHtml` 10+ 个方法直接 `document.getElementById`。单测要测「一键装备后背包里少了什么」得先 mock `addBattleLog` / `updateHealthBars` / `updateCharacterModal` / `uiManager`。修法：抽 `src/ui/EquipmentPanel.js`（和 `collectionPanel.js` 同款），`equipment.js` 只留纯逻辑。**和 D 节 `equipment.js` 拆分是同一件事**。**2026-12-21 已收**：12 个 DOM 方法整体迁到 `src/ui/EquipmentPanel.js`（`es` getter → `game.equipmentSystem`；`index.html` 在 `game.js` 前加载；`Game` 构造器创建 `this.equipmentPanel`，所有刷新调用点改走 panel）；`equipment.js` 零 `document.` / `getElementById`，`previewRefreshStats` / `confirmRefreshStats` / `cancelRefreshStats` 保留为纯状态准备逻辑、弹窗渲染由 panel 负责。新增 `tests/ui/EquipmentPanel.test.js`（源码分层 / 接线 / 槽位渲染），`tests/equipment/equipment.test.js` 的 mock 与源码契约同步更新。
- [x] **E8 · 品质查表散落 5 处**，加一个品质要在 5 个文件里找：`equipmentRarities`（`game-metadata.js`，multiplier / pctMultiplier / statCount）/ 刷新消耗 `rarityMultipliers`（`equipment.js` L948）/ 分解返还 switch（L378）/ 合成成功率 switch（`game.js` ×2）/ 中文名 `rarityNames`（`game.js` L6651）。合成一张进 `game-metadata.js`（`craftSuccess` / `craftNext` / `disassemble: { spiritStones, iron }` / `displayName`），`ConfigValidator` 已在校验 `equipmentRarities`，顺手校验新字段。**2026-12-21 已收**：`equipmentRarities` 五个品质补齐 `craftSuccess { base, decay }` / `craftNext` / `disassemble { spiritStones, iron }` / `refreshCostMultiplier` / `displayName`；`equipment.js` 的 `craftSuccessRate` / `getNextRarity` / `calculateDisassembleReturns` / `calculateRefreshCost` 优先读 metadata、静态表仅作无 metadata 兜底；`game.getRarityDisplayName` 只读 metadata `displayName`；`ConfigValidator` 校验新字段（均可选，craftNext 做引用完整性检查）。`equipment.test.js` +4 条、`ConfigValidator.test.js` +1 条（含真实表一致性契约）。

顺序：E1 + E2（有真实数值 bug，半天）→ E3 + E4（和「卸下后手动穿戴」UI 改法一起做，两者改同一块代码）→ E5 + E6 → E7 + E8。E1 改战力数值，动手前先和用户对「精炼到底该加多少」。

---

## ⚔️ 战斗引擎

> 分层现状见 [docs/guides/combat-architecture.md](docs/guides/combat-architecture.md)

- [ ] `enemyDefeated` / `playerDefeated` / `processBuffsAtTurnStart` / `processBuffDecay` 仍跑 combatlogic 的 inline 路径（CombatEngine 已有对应纯函数但被同名 prototype 覆盖）→ 切换并删旧路径；单体 / 多敌人两条路径的奖励逻辑目前各写一遍
- [x] ~~两套 context 构建~~ **误报**：单体和多体都走 `game.js::buildCombatContext()` → `CombatContextBuilder.build(game)`（`game.js:8209` / `dungeon.js:1045` / `combatlogic.js`），多敌走 `buildMultiEnemy`。上下文构建已统一（2026-12-16 核实）
- [x] `attackEnemy_Deprecated`（260 行）/ prototype 版 `calculateEnemyAttack` / `getSkillElementType_Deprecated` 已删（2026-12-16，净删 ~350 行）。`buildCombatContext` 返回 null 改为快速失败，`tests/regression/attackEnemyNoFallback.test.js` 锁定
- [x] ~~战斗判定种子化 RNG：`CombatEngine.js` 17 处、`combatlogic.js` 4 处 `Math.random()` 用于命中 / 暴击 / 行为 / 掉落~~ 2026-12-16：全部走 `CombatEngine.rand()`（静态 `CombatEngine.rng`，默认 `Math.random`；测试 / 回放替换成种子化 PRNG，`resetRng()` 复位）。没用 context 字段：`rollCritDamage` / `rollBreakthroughDrop` / `rollInt` 不接收 context，`combatlogic.js` 的掉落 / 自动战斗循环也在 context 之外，静态入口一处覆盖。契约 `tests/regression/combatRng.test.js`；40 处测试 stub 从 `vi.spyOn(Math, 'random')` 改为正式接口 `vi.spyOn(CombatEngine, 'rng')`
- [x] ~~装备 / 商店 / 任务的随机源~~ 2026-12-16：`equipment.js` 11 处、`jadeShop.js`、`game.js`（合成掷骰 / 随机装备箱）、`dailyQuest.js` 的洗牌全部走 `CombatEngine.rand()` / `CombatEngine.shuffle()`；`tests/equipment/equipment.test.js` / `tests/shop/jadeShop.test.js` / `tests/game.test.js` 锁定 `Math.random` 0 次
- [ ] 属性生成种子化 RNG：`map.js` 7 处、`dungeon.js` 4 处 `Math.random()`（怪物属性 / 副本掉落）、`petSystem.js` 2 处、`mainQuest.js` / `collectionSystem.js` 各 1 处、`dailyQuest.js` L209（`visit_map` 目标随机取一张已解锁地图）→ 同样走可注入入口（待决定是否与 `CombatEngine.rng` 共用一个全局种子，还是各系统独立）
- [x] ~~`src/combat/CombatEngine.js` 的 `ProgressionCurve` 在浏览器里永远是 `null`~~ 2026-12-16 删掉 IIFE + 两处三元，只保留内联实现（即浏览器实际跑的路径；与 `Progression.capCritDamage` / `breakthroughAmountRange` 等价，`Progression.test.js` 逐点守卫一致）。`CombatEngine.js` 不再依赖任何脚本的加载顺序
- [ ] 暴击 / minDamage 公式不对称（见平衡评审）

---

## 📡 事件系统

> 事件表见 [docs/guides/event-system.md](docs/guides/event-system.md)

- [x] ~~死监听清理：`map:visit`（3 处）、`resource:collect`（1 处）~~ 2026-12-16 已删（全项目从未 `emit`；进度由 `game.js::travelToMap` / `loadGame` 直接调用驱动）
- [x] ~~`story-beat-engine` 的「进入地图触发叙事」路径~~ 已删该监听；`interQuestBeats` 条件本来就不按地图区分，行为不变
- [ ] `battle:start` / `battle:multiEnemyUpdate` / `battle:targetSelected`：`UIManager` / `AudioManager` 注册了但无人发——待步 5 整理战斗事件时一并处理（`battle:dodge` 2026-12-20 已核实不是死监听：`handleSkillEffect` 一直有 emit，是「闪避姿态激活」；闪避成功另立 `battle:dodge-success`）
- [ ] `mainQuest` / `dailyQuest` / `collectionSystem` 构造函数直接 `window.eventManager.on(...)` 不判空（只有 `story-beat-engine` 有延迟重试）；当前靠 `game.js` 在 `window.onload` 才实例化才没出事 → 加判空或把注册延后
- [x] `mainQuest.js::selectCollectResource` → `selectDungeonTemplate(levelInStage)`（2026-12-16）；同时删掉 `generateQuestFromTemplate` / `getQuestName` 里不可达的 `collect_*` case 和 `trackMainQuestProgress` 的 `case 'collect'`

---

## 💰 VIP / 仙玉商店

- [x] ~~`jadeShop.js::reforgeEquipment` 先扣重铸石再查模板，模板缺失时 `return` 失败——**石头被吞**。先校验再扣~~ 2026-12-16 修复；同日 `buyItem('equipment_box')` 的同类问题（先扣仙玉再生成装备）一起修：`checkEquipmentBoxReady()` 只读守卫。`tests/shop/jadeShop.test.js`（18 条：购买 / 仙玉不足 / 突破石 / 经验升级 / 重铸石合成石入 consumables / 装备箱等级品质 / 守卫失败不扣仙玉 / 重铸走统一公式）
- [ ] `vipSystem.js` 等级计算、`applyBonuses`、扣款发货仍**零单元测试**；`jadeShop.js` 的 `buyItem` 已有覆盖，`getItems` 展示 / 仙玉余额同步未测
- [x] `dungeon.js::getMaxAttempts` 只列到 VIP 10，VIP 11–12 回退到 3 次/天（2026-12-16 补齐 25/30 并改为取最高档，`tests/regression/dungeonVipAttempts.test.js`）
- [ ] `dungeon.js::generateDungeonEnemy` 的 HP/攻防公式里 `(1 + bonus) × … / (1 + bonus)` 互相抵消，等价于不乘；速度/幸运又真的乘了 `(1 + bonus)`——注释与公式不一致，确认设计意图后删掉冗余

---

## 🎨 表现层功能

- [x] ~~`battle2d.js::_b2dLoadBg` 的 `117 * 2` 硬编码~~ 2026-12-16：优先读 `eInfo.zone`，回退按 `getZoneBounds` / `SIZES.MAP_HALF_WIDTH` 三分
- [x] ~~三等分段边界 `-B/3` 在多处各写一遍~~ 2026-12-16 收敛到 `map.js::zoneOfX(x, boundary)`：`_recordMapZone` / `onPlayerZoneChanged` / `battle2d._b2dLoadBg` 都用它（`getZoneBounds` 返回区间，和它互补）
- [ ] qmap 的 `ART_FACING`（114 张立绘朝向表）手工维护，目前靠测试比对 `Images/qstyle/` 文件数兜底 → 考虑从文件名/侧车文件生成
- [ ] 飘字 / tooltip 仍是 HTML 元素挂在 Pixi 容器上（`battle2d-ui.js`），依赖容器 `position: relative`，缩放/多分辨率时坐标需复核
- [ ] **战斗技能表现重做**（玩家：「战斗场景太简单了，技能释放能不能播放技能的声音（读技能名 / 特定技能声音），能不能多做一些攻击特效，不要只是直来直去」）。设计稿 [`docs/systems/battle-presentation.md`](docs/systems/battle-presentation.md) v1.0（2026-12-20 评审：分两步落地 / TTS 先行 / 单帧光效贴图 + 程序运动，不做序列帧）。现状：24 棵树同一条冲刺、`recovery` 音效键缺失（6 个恢复技能没有一个播 `skill-heal-sound`）、元素从 `effectColor` 反推、mixkit 外链死配置、6 个 wav 零引用、特效零贴图。落地顺序 **S1** 音效修复 → **S2** 语音 TTS → **S3** 六种运动模式（不等出图）→ **S4** 13 张光效贴图 → **S5** 预录语音。数字由 `.oc-tmp/fx-design-facts.mjs` 产出、`fx-doc-verify.mjs` 反向验证
  - [x] ~~**S1 音效修复**~~ 2026-12-20：`src/combat/SkillFx.js`（新，`SKILL_FX[imageId]` 纯数据表 + `getSkillFx`）、`battle:skill` payload 带 `imageId` / `soundId` / `motion`、`AudioManager` 优先 `soundId`（白名单回落）+ `recovery` 键 + `battle:damage` 命中 / 暴击音（80ms 去重）+ 新事件 `battle:dodge-success` / `shield-break` / `kill` + `battle-end-sound` 叠 victory / defeat、删 `baseSoundUrl` ×24、`realmSkillSystem` 改继承 `soundId`。20 个 `<audio>` 全部有引用、源码零 mixkit。测试 +38（`SkillFx.test.js` 新 18）、反向验证 19 组全红。详见 `battle-presentation.md` §三.2(e)
  - [x] ~~**S2 语音 TTS**：`SkillVoicePlayer.js` + `settings.audio` + 技能名横幅~~ 2026-12-20：`src/audio/SkillVoicePlayer.js`（新，ESM + 依赖注入：zh 音色过滤、单通道 `cancel`、1.5s 节流、BGM 压 30% + 超时兜底、`voiceMode off|tts|clip|both`、clip 走 `<audio>`）、`AudioManager.init()` 构造它并在 `battle:skill`（`voice && manual`）120ms 后朗读、`useSkill(type, opts)` payload 加 `voice / voiceLine / voiceUrl / manual`、`settings.audio`（`defaultSettings` + `loadGame` 里 `_ensureAudioSettings` 逐键补缺 + `setAudioSetting`）、设置弹窗（头像菜单 → 设置：四段 voiceMode + 四条滑条 + 试听 + 支持提示）、`AudioSystem` 音量按 `settings.audio` 缩放、技能名横幅 `.q-skill-callout`（元素描边、单例、`initAfterLogin` 显式绑）。**实机抓到 2 个单测没抓到的 bug**：横幅监听从未绑上（`event-manager-browser.js` 是 ESM，经典脚本加载时拿不到 `eventManager`）、试听还在播时进战斗 BGM 被恢复成旧值（改 `getBgmVolume` 注入）。测试 +63（`SkillVoicePlayer.test.js` 新 23、`audio.test.js` 新 7）、反向验证 41 组全红（4 个盲点补断言）、Playwright 新号 + 老号零报错。详见 `battle-presentation.md` §九
  - [x] ~~**S3 六种运动模式**：`playSkillAnimationByMotion`，`useSkill` 改调它，`SKILL_FX[].motion` 开始被消费~~ 2026-12-20：`battle2d.js::playSkillAnimationByMotion(motion, fx, isCrit, color, onHit, onComplete[, imageId])` 按 motion 分发——projectile（蓄力 400 → 技能图标当飞行物飞 400 + 拖尾 → 落点光圈 300）/ rush-multi（冲 300 → 三连斩 3×120 每斩抖屏 → 停 60 → 回 300，回程是动画）/ sword-rain（≥8 把剑各带目标下标、错开 120 下落 400、spread ≤ 邻座间距×0.9 不串位）；非伤害技能结算后 `playCastAnimation(motion, fx, color)`（cast-aura / cast-heal / cast-self，600ms，不置 `isAttacking`）。`qfacing.peekTex` 同步读已到纹理；`createBattleScene` 预热已装备技能图标**并入 `Promise.all`**（实机老号竞态：`isSceneReady` 早于图标到达 → 飞行物退回 Graphics）。`melee` / 未知 → 旧冲刺；场景未就绪 → 同步回调；三种伤害 motion 极端掉帧 hit 仍恰好一次。测试 +32（`battle2d.test.js` 42 → 61、`combatlogic.test.js` 31 → 36；`loadBattle2d` 加 `holdUrls` 慢网模拟）、逆向验证 58 组全红、Playwright 新号 + 老号零报错（真实纹理 900×900 → 飞行物 175px）。详见 `battle-presentation.md` §十
  - [x] ~~**S4a 命中特效**：13 张图落地 + 灵宠 / 敌人命中链路接贴图~~ 2026-12-20：`qart.js::FX_ART` 13 键 + `fxUrl`；`battle2d.js::spawnFx`（贴图 → Sprite 锚点居中淡出放大 / 没图 → Graphics 替身并补加载）+ `hitFx(target, { kind, crit, boss, tint })`（灵宠→敌人 `fx-slash` 灵宠色 + 受击、暴击叠 `fx-ring`；敌人→玩家 `fx-burst` 红 0.7× + 闪白、BOSS 1.4× + 抖屏、暴击叠 `fx-pillar`；闪避不放）；`playPetAttackAnimation / playEnemyAttackAnimation` 接 opts，`combatlogic.js` 三处调用传 `{ crit, boss, hit }` / `{ target, crit, color }`；预热 4 张命中贴图。顺带：`ELEMENT_COLORS.thunder` 别名；**S3 提交的 `combatlogic.js` 行错位修复**（`git apply` 跨 EOL patch 坑，见 CHANGELOG）。测试 +24（`battle2d.test.js` 61 → 77、`combatlogic.test.js` 36 → 44、`battle2d-fx.test.js` 2 → 3）、逆向验证 50 组全红 + 2 盲点补断言、Playwright 新号 + 老号零报错（真实纹理 `fx-slash` 944×900 / `fx-ring` 1326×709）。详见 `battle-presentation.md` §十一
  - [x] ~~**S4b 技能光效叠贴图**：~~13 张 `fx-*` 出图 + `build_assets.py` 加前缀 + `FX_ART` 登记~~ **2026-12-20 已完成**：13 张 `fx-*-cut.webp`（900 高 RGBA，124～312 KB）；`build_assets.py` 新增 `FX_PREFIXES` → **`chroma_fx.py`**（新，alpha-only：实心像素保留原色、半透明转白——`chroma_green.py` 的 tol=60 会删掉 `fx-aura` 罩面 / `fx-ring` 外圈，despill 会把半透明橙光晕压成土黄；反推前景的「正确解混合」也救不回来，淡青白 50% 和淡绿 70% 在 RGB 上不可区分，详见 `art.md` §4.9）。~~**剩**：S3 的六种 motion 各叠一层贴图 + `SKILL_FX[].fxKey`，走 `battle2d.js::spawnFx`。~~ **2026-12-21 已落地**：**两层叠加不替换**——motion 默认层（`MOTION_FX`：projectile `fx-burst` / rush-multi 每斩 `fx-slash` / sword-rain 落完 `fx-ring` / cast-aura `fx-aura` / cast-heal `fx-sparkle` / cast-self `fx-array`，tint 元素色）+ `fxKey` 专属层（C 层 6 张，`FX_ANCHORS` 挂点 torso / head / feet，固定 `0xffffff` 不 tint，只在命中 / 起手帧放一次；9 个技能 / 7 个键：13 thunder / 21 pillar / 11、19 lotus / 8 wing / 12 clone / 16 fire-pillar / 20 thunder / 24 taiji）。`skillFxUrls(game)` 把已装备技能的两层并入 `createBattleScene` 预热。**顺带修 S3 遗留**：`combatlogic` 的 `effectColor` fallback 蓝让 24 个技能全放蓝光 → `battle2d.js::skillColor` + `battle2d-fx.js::elementRgb` 按 `fx.element` 取色（fire `0xff5722` / thunder `0xffee58` / metal `0xcfd8dc`），逻辑层不动。测试 +10（`battle2d.test.js` 77 → 86、`battle2d-fx.test.js` 3 → 4、`SkillFx.test.js` fxKey 契约改 1 条）、Playwright 新号 + 老号零报错（紫焰掌 3 slash + 1 thunder 真 Sprite、鸿蒙紫气 ring 1614px + pillar 720px）。**tint 注意**（已按此执行）：贴图实心部分是原色（金黄 / 橙红 / 紫白），`Sprite.tint` 是乘法——通用光效可 tint 技能色，专属主体**不要 tint**（金黄 × 青 = 黄绿）。详见 `battle-presentation.md` §十二
  - [x] ~~**S5 预录语音 + 每技能音效**（可选）~~ 2026-12-21：`scripts/audio/gen-skill-voice.mjs` + `gen-skill-voice.ps1`（Windows SAPI zh-CN Huihui，文案「技能名 + ！」）生成 `assets/audio/voice/skills/skill-<imageId>.wav` ×24（22.05kHz / 16-bit / mono，1.11~1.65s，共 1422.3KB，内容两两不同）→ `SKILL_FX[id].voiceUrl`（普攻 0 不填），`voiceMode='clip'` / `'both'` 播 `<audio>`（`mimeFor` → `audio/wav`），`'tts'` 仍走 TTS；`scripts/audio/gen-skill-sfx.mjs`（纯 Node 程序合成：元素 + motion + id 移调，`mulberry32` 播种可复现）生成 `assets/audio/skills/skill-<imageId>.wav` ×24（0.62~1.0s，共 828.8KB）→ `SKILL_FX[id].soundId = 'skill-sfx-<imageId>'` + `index.html` 24 个 `<audio id="skill-sfx-N">` + `AudioManager.knownSkillSounds` 覆盖 24 新 id（旧 7 个共享 id 保留作 fallback）。`combatlogic.js` / `SkillVoicePlayer.js` / `audio.js` 零改动。测试 +11（`SkillFx.test.js` 23 → 31、`AudioManager.test.js` 38 → 41、`combatlogic.test.js` 改写 1 条）、逆向验证 29 组全红、全量 1488 / 1488（干净 worktree）、无 Playwright（按决定只单测 + RV）。详见 `battle-presentation.md` §十三
  - [x] **S6a 男女声 + 台词 + 喝声层**（2026-12-21，玩家：「偏平淡，没有战斗感」→「分男女」→「自己录，有参与感」）：三轮试音证明 **TTS 念不出「喊」**（加「哈」/ 推参数 / 后期处理都没用）→ 分层。① `SKILL_FX[id].voiceUrl` → `voiceKey`（逻辑层不知道性别）+ 24 句 `voiceLine`（韵律标点，男女同文）；念名收到 **7 个大招**（13 / 16 / 17 / 19 / 21 / 22 / 24）。② `SkillVoicePlayer.clipUrlFor(key, gender)` + `AudioManager.playerGender()`（读 `_user.gender`，和立绘同源）→ `assets/audio/voice/skills/{m|f}/<key>.mp3`；`gen-skill-voice.mjs` 改 edge-tts（男女各 2 音色按系切），14 条占位 mp3 共 138.1KB，S5 的 24 条 SAPI wav + `.ps1` 删。③ **`src/audio/GruntBank.js`**：喝声清单 + 随机选；`AudioManager.playGrunt(type)` 每次释放都播（普攻 / 非手动也播），**清单为 0 → 静默**——接口就位，等真人录音。④ 横幅条件 `voice` → `voiceLine`（只喝声的技能照常显示）+ 去标点。测试 +9（`SkillFx.test.js` 31 → 37、`AudioManager.test.js` 41 → 43、`SkillVoicePlayer.test.js` 23 → 24）+ 改写 4 条；逆向验证 54 组 53 红 / 1 控制组；干净 worktree 全量 1497 / 1497（61 文件）。**录音指南在 `battle-presentation.md` §十四.4**：喝声 `grunt/<m|f>/<type>-<n>.wav`（attack 6~10 / defense 4~6 / recovery 4~6 / special 4~6），录完改 `GRUNT_MANIFEST`；大招念白同名覆盖 `skills/<m|f>/skill-<id>.mp3` 不改代码。详见 §十四
  - [ ] **S6b 声像 + 混响**（可选，等 S6a 真人素材到位后评估）：共享 `AudioContext` 管线、按 actor x 给 pan、场景 IR；碰真实音频设备，**必须 Playwright**；iOS 首次手势前 `resume()` 风险
- [x] ~~🐛 **`handleSkillEffect` 只结算第一种效果**（写 battle-presentation.md 时顺带发现，是逻辑 bug 不是表现问题）。`combatlogic.js` 非伤害技能走 `if (defenseBonus) … else if (healPercentage) … else if (dodgeBonus)`，而 **15 个技能等级配了两种效果**：春风化雨 / 涅槃之光 / 五行神护 / 彩羽凰涅槃 / 混沌神盾 / 天道神佑 的 lv3~4（`defenseBonus + healPercentage` → **治疗永远不生效**）、追风步 / 分身术 / 丹火焚天的 lv2~4（`defenseBonus + dodgeBonus` → **闪避永远不生效**）。技能说明写了、实际没发生。~~ 2026-12-20 修：`CombatEngine.calculateSupportSkill` 组合结算（防御 → 治疗 → 闪避 串行、灵力只扣一次、`data.effects[]`），`useSkill` 按 effects 各出一次飘字 / 特效；「未知技能效果」（只有 `damageBuff` 的万象归一）不再 `return` 跳掉 `energyRecover` / `buffs`。顺手删 `calculateHealSkill` 两处 `console.log` DEBUG。测试 +12、反向验证 5 组全红

---

## 🎮 玩法

### 宗门枢纽（2026-12-19 已落地第一版，用户决策「一步到位」）
- [x] ~~可行走宗门：`mapBackgrounds[0]` 改为无怪的「青云宗」，新号出生在掌门前；9 个功能 + 传送阵 + 掌门作为 DOM 悬浮标摆在地上（走近高亮 / 点击开面板）；右上角 🏠 回宗门；进出 0 灵力不限相邻不看境界~~ 契约 `tests/regression/sectMap.test.js` 22 条 + Playwright `sect-check.mjs` 19/19；文档 `docs/ui/design.md` v2.21 / `docs/systems/map-system.md` / `docs/art.md` §2.1 地图 0
- [x] ~~**宗门背景图** `map-sect-1/2/3.webp`~~ 2026-12-19 接上（2720×1536 → 2048×1152；接缝 v2.22–v2.36 靠 `seam.fog: 1.4` 盖，v2.37 起雾带删、由 `seam_fix.py` 资产侧处理）
- [x] ~~老存档 `currentBackgroundIndex` 数字下标整体 +1（山峰 0 → 1）——测试阶段直接改存档文件，**上线前**要么写一次性迁移、要么清档（用户决策：现在不写迁移代码）~~ 2026-12-19 晚用户改决策「老存档先迁移」→ 写了：`SaveMigration.ensureMapState` 对无 `mapIndexVersion` 标记的存档做一次合法下标 +1（+1 后越界钳最后一张；+1 前就越界的不动，照旧回退 0 = 宗门），新号 `initializeNewPlayer` 直接带标记 = 2。**代价**：宗门上线当天、这段代码之前建的测试号没标记，会被多 +1 落到下一张图（标准做法不特判，用户确认）。反向验证 3 处全红
- [ ] 宗门建设 / 等级系统（用户决策：**本轮不做**，等宗门美术到了再评估）
- [ ] 掌门专属对话（现在 `kind: 'npc'` 直接开主线面板；剧情引擎没有「NPC 对话」概念，任务驱动的剧情在接任务时自动触发。2026-12-19 晚起开篇剧情会在登录时播一次，之后点掌门仍只开面板）
- [ ] 建筑标加「进入动画」（`appearance` 从脚下弹出，未实现）；走近高亮目前只放大 1.18 + 青环，可考虑加名字贴变色。2026-12-19 晚建筑标已放大到角色 1.1 倍高（`--sect-node-h`），间距 18

### 缺图（2026-12-19 全项目审计，清单 + 提示词在 `docs/art.md` §三 / §四；**13 张当晚出图并接入 + B11 2 张深夜出图接入，清单清零**）
- [x] ~~「有图没接」三处：图鉴敌人格 FA → 立绘（未解锁剪影）/ 装备槽位行 → `equip-*-cut.webp` / 副本标题圆盘 → 封面裁圆~~ `tests/regression/artSlots.test.js` + 实机 `art-check.mjs` 10/10
- [x] ~~B1 宗门背景 3~~ 已接 `map-sect-1/2/3.webp`
- [x] ~~B2 宗门建筑标 9~~ 绿幕版已出并接（`features[].image` → `_qmapBuildSectLayer` `<img>` + 椭圆投影；404 / 老存档回退 FA）；实机 `live-check.mjs`
- [x] ~~B3 仙玉商店 14~~ 绿幕版已出并接（`SHOP_ITEMS[].image` → `<img class="q-shop-icon-img">`；FA 兜底）
- [x] ~~B4 白装宝箱 1~~ 2026-12-19：`shop.items.white_equipment_box.image` + `renderShop` 的 `potionArt` → 通用 `itemArt`（`item.image` 优先 → `POTION_IMAGES` → FA，404 回退）
- [x] ~~A1 技能图标 25 张~~ 2026-12-19：原图实为绿幕（不是推断的不透明底牌），`skill-` 回 `PREFIXES` → 25 张 `skill-{id}-cut.webp`，`qart.js::SKILL_ART` 0..24 全登记；按钮 `.q-skill-btn` 透明底 + `object-contain`（透明菱形底牌不能裁角）；实机 `a1b4-check.mjs`
- [x] ~~A2 世界地图底图 1~~ 2026-12-19：`Images/qstyle/world-map.png`（2048×1152，非绿幕整图）→ `process_maps.py --single world-map`（右下元宝水印 = 镜像 + 大半径模糊 + 上 / 左线性羽化，云层上不见矩形边）→ `world-map.webp` 292 KB；`showMapSelectionPanel` 换引用；节点坐标不变，和新图地理对得上（宗门节点正好落在左下建筑群）
- [x] ~~B9 dock 接入代码~~ 2026-12-19：`qart.js::DOCK_ART`（空表）+ `dockUrl` + `game.js::_applyDockArt`（登记一张注入一张 `<img class="dock-icon-img">`，404 移除回 FA；CSS `:has()` 隐 FA、文字挪底边）；`artSlots.test.js` 真实方法 + 登记必在磁盘
- [x] ~~B9 dock 5~~（背包 / 技能 / 灵兽 / 自动 / 攻击）2026-12-19 晚：`build_assets.py` 增量抠 13 张（0 残留绿）→ `qart.js::DOCK_ART` 登记 5 行（背包图按 `docs/art.md` §4.9 命名表叫 `dock-inventory`，按钮 id 是 `open-inventory-btn`）。**实机发现老 bug**：「自动」的 `updateAutoBattleDockButton` 每次 `innerHTML` 整体重写，把注入的 img 抹掉（5 张里唯独它是 FA）→ 改成只改 `<i>` / `<span>` + 再调 `_applyDockArt`；契约 `artSlots.test.js` B9
- [x] ~~B2+ 建筑 2~~（仙玉阁 / 宗门大殿）2026-12-19 晚：出图 923×900 / 860×900，`// 图待出` 豁免删，audit 待出 0
- [x] ~~B10 HUD 6~~（灵石 / 灵草 / 玄铁 / 突破石 / 仙玉 / 战力）2026-12-19 晚：`qart.js::HUD_ART` 登记 6 行，key 和 `data-art` 一一对应（契约）；实机 16×16 全加载
- [x] ~~B11 剧情角色~~ 2026-12-19 深夜：`执事` / `玩家` 各 1 张按 `docs/art.md` §4.8 提示词出图（1248×1888 png）→ 右下角「元宝」水印裁底去除（→ 1248×1746 jpg，`patch_watermark` 镜像贴片会带进袖子 / 破坏褶皱，不适用）→ `story-data.js` 7 处 `speakerImage` 从旁白图换掉（执事 1 + 玩家 6）；audit 待出 0 / missing 0。png 原图 `.gitignore` 不入库
- [x] ~~玩家 report「有部分怪物没有图片」（含副本）~~ 2026-12-20 接手 review：**图全在**（`enemyTypes` 104 → `ENEMY_ART` 103 → 磁盘 102，地图 / 副本 / 任务池名字全部能查到 id 且有登记），缺的是名字解析——`dungeon.js::generateDungeonEnemy` 拿「精英矿石怪」全名精确查 `enemyTypes` 查不到 → 默认属性 + `id` 退化 → 副本精英一直是占位圆球（BOSS 正常）。修：按 `type` 剥前缀再查；`dungeon.test.js` +6、`artSlots.test.js` +5「敌人立绘覆盖」三层契约（防「图齐但没接」再犯）；实机困难矿脉精英 / BOSS 截图有立绘
- [ ] **`wind_demon`（风魔）删不删**：`enemyTypes` 里的死配置（五灵系模板残留：风灵 / 风魔 / 风神，风魔没进任何池子，没图也没图鉴格），`docs/art.md` §2.5 早已建议删。`artSlots.test.js` 暂时豁免它；要么删行、要么哪天接进池子（那要先出图）
- [x] ~~玩家 report「最右边的 BOSS（第一章第三层）偶尔没出现攻击按钮」+「离得远的怪反而有攻击标识、重叠的怪没有」~~ 2026-12-20 两轮：① 通用逻辑——`checkSceneMonsterCollision` 按「距离 ≥ 感知范围」清 `_enemyTarget`，远处点 BOSS 第一拍就清，按钮被路过小怪一路抢（实机 timeline：250ms 后绑给精英山魈）；修：`selectEnemy` 走路期间置 `_attackWalking`，走向目标时不按距离清。② **真正来源**——麒麟 `flying: true`，飞行怪按「高度差 > 17」跳过，但 y 轴尺度没缩（麒麟 y 8~25），**65% 刷出来就够不着** → 按钮落到远处的怪 / 独处时清掉。2D 里玩家 y 恒在地面，这个判定没有合法场景 → 删。实机修后麒麟贴身 / 独处 / 飞高全部 `focus=麒麟`。`map.test.js` 共 +7
- [x] ~~运维 report「服务端几次自动停止、无 crash 日志」~~ 2026-12-20：**是我实机脚本按名字全杀 `node server.js` 误杀的**（`Stop-Process -Force` = `TerminateProcess`，收不到任何信号）。`CrashLog.writeLifecycle` 补 `started` / `SIGINT` / `SIGTERM` 行；开发流程禁忌 11；README FAQ 加「无堆栈 = 被外部终止」的判别。**待运维**：正式服务换 pm2 / nssm 托管（被杀自动拉起），别裸 `node server.js`
- [ ] C 类 85 张旧图清理（`Images/*.jpg` 顶层 60 + `qstyle/` 中间产物，含这次换下的 `Images/world_map.jpg`）：先跑 `node scripts/art/audit-images.mjs`
- [x] ~~第一批废图~~ 用户已用绿幕版覆盖原图（棋盘格 / 白底 png 不复存在），`-cut.png` 中间产物已 gitignore
- [ ] **旧 12 张写实立绘右下角「元宝 AI生成」水印**（2026-12-19 深夜接 B11 时发现）：`character_11` **完全没处理**、`character_12` 只做了淡化（轮廓还在），其余 10 张（3 月的）未核。B11 两张用的是**裁底 7.5%**（见 `docs/art.md` §4.8），对旧图同样适用（人物都是四分之三身、脚没入画）——批量跑一遍即可，不需要重出

### 地图章节化（2026-12-19 落地，`mapChapter.js` + `qchapter.js`；文档 `docs/systems/map-system.md` §章节）
- [x] ~~每张野外图 3 章、每章自己的三段种族池（普通 / 精英 / BOSS 齐全）+ 等级偏移；走到右边界进下一章 / 左边界退回；首通经验 / 灵石；色调叠层 + 标题卡 + 出口标 + 小地图章节点~~ 契约 `tests/map/mapChapter.test.js` 29 条 + 实机 `ch-check.mjs` 12/12
- [x] ~~**地标 / 迷雾**（`建议.md` §5 的另一半，**用户 2026-12-20 排序：本轮做**）：章节内按 x 放 2~3 个地标（石碑 / 营地 / 传送点）给「走过去」一个目标；小地图未走过的区域遮雾、走近揭开。现在只有边界出口标~~ 2026-12-20 完成：每章 2 个地标 `mapChapters[].landmarks`（60 个，主题化）+ `visitedLandmarks` / `explored` 存档；`qchapter.js` 木牌到访变淡打勾、小地图右侧雾 + 雾里怪不画。**减法**：不按章重置迷雾、不发奖励、主场景不遮。`mapChapter.test.js` +9、实机 `lm-check.mjs` 10/10。遗留：小地图地标菱形只有颜色没 icon（canvas 不便画 FA）；木牌和怪名标签同一高度，极端情况会叠（走两步就不叠）
- [x] ~~**敌人等级固定区间**~~ 2026-12-20 完成，见「玩家 report」区（每章 `level: [lo, hi]`，`rollEnemyLevel` 软上限 玩家 + 5）
- [ ] **加宽卷轴**：章节化解决了「走完没变化」，但每章仍是 2.77 屏；段图 `2048×1152 × 3`，加宽 = 出图 + `qart.js` 分段 + 接缝，成本高，等玩家反馈。**2026-12-20 用户问「一张图能不能只用一层，是不是太小」**：一段 ≈ 1.1 屏，单段 = 24 只怪挤一屏（密度 ×3）、地标 / 出口标叠在一起——不行；三段拼零接缝只能重出 21:9 整图（AI 超宽图中间糊）。「每章一段」（3 章 = 3 张各自整图）也要重出 30 张且每章仍 1.1 屏。结论：**接缝已由 `seam_fix.py` 修好，保留三段**；真要加宽再考虑 21:9 整图
- [x] ~~`mapRewardMultipliers`（`game-metadata.js`）仍是死配置——没有任何代码读它。章节化后每章首通奖励走 `mapChapter.js` 常量，这张表要么接上（按章掉落倍率）要么删~~ 2026-12-20 删（用户决定）：经验按「怪等级 = 玩家总等级 × 20」给，再按图乘 1.2~4× 会破坏刚修好的曲线（仙境 4× = 每 7 杀升一级）；`dropRate` 想分地图再单独设计。`sectMap.test.js` 锁「metadata 无此 key + 逻辑文件不引用」
- [ ] **突破石对照表**（用户 2026-12-20：先观察不改）：`breakthroughStoneRequirementScale` 已把炼气 125 → 13、全境 ~49；等级变慢 25 倍后石头不再是瓶颈。把「每阶段升级击杀 vs 攒够石头击杀」的对照写进 `balance.md` 作调参基线

### 减法项（`建议.md` §1 / §7，用户 2026-12-20：**本轮不做，留 TODO**）
- [ ] **VIP 12 → 6 档**（`vipSystem.js` L40-52：13 档累计仙玉 0~30,000，attack 3→40 / def 0→30 / hp 0→30 / crit 0→12；零单测）。压缩后老玩家 `vip.level` 按 `totalRecharged` 重算（存档有字段，幂等）。单机 + 卡密没有 PvP，12 档是页游模板
- [ ] **技能分支 + 灵力百分比消耗**（`建议.md` §1.2.2）：24 棵「树」实际是线性升级无分支；`maxEnergy` 每级 +10（武者）~ +80（化神）、初始 100 → 化神满级数万，技能耗能固定几十 → 后期「耗蓝」策略消失。加内容不是修 bug：24 棵 × 2 路线设计 + 技能等级迁移。灵力百分比可以单独立项（`energyCost` → `ceil(maxEnergy × ratio)`）
- [ ] **装备 8 槽 → 6 槽**（`equipmentSlotConfig`：weapon / helmet / armor / spiritTreasure / pants / boots / magicArtifact / amulet，建议.md 说三个饰品定位重叠）。合并意味着老玩家身上 2/3 饰品要处理，槽位 / 背包 / 图鉴 / 精炼 / UI 全改——风险收益比差；要做先从「新饰品不再掉落」软着陆
- [ ] **活跃度 / 好感度**（`建议.md` §1.2.1）：`dailyQuest.js` 只累加 `activityPoints` 无兑换出口（假奖励）；`affinitySystem.js` 只写 `affinity` 解锁 34 个支线，对战斗零反馈（设计选择不是 bug）。建议：活跃度先隐藏数字（半天），商店留到有策划案；好感度不动

### 自动战斗
- [ ] 智能技能选择 AI（当前为固定策略，`startAutoBattle`）
- [ ] 自动战斗速度调节

### 新手引导
- [ ] 交互式教程（首次进入宗门时提示：走到建筑前点它开面板 / 传送阵去野外 / 野外右上角 🏠 回家）。**已做的一半（2026-12-19）**：开篇剧情第 5 页文字引导「去仙侠山峰迎击，传送阵在掌门东侧」+ 第一个任务 `visit_map → xianxia-mountain`——但没有视觉指引（箭头 / 高亮传送阵 / 自动寻路），新号仍要自己找传送阵在哪
- [ ] 新手礼包与首充奖励

### 内容扩展（需先出设计）
- [ ] 新增副本类型：仙缘秘境（随机事件）/ 试炼之塔（无限层级）
- [ ] 装备打造系统（配方 / 材料 / 保底）
- [ ] 装备套装效果
- [ ] 技能组合（连招）系统

> 评估后暂不做：速度条（ATB）——已决策保持回合制；AI 队友系统——工程量大，等 `game.js` 拆分后再评估。

---

## 🧪 测试

- [x] ~~排查其余「测镜像不测源码」的用例~~ 2026-12-16 全量审计 42 个测试文件：4 个假阳性（`equipmentUnequip` / `equipmentStatsUpdate` / `enemyHealthBar` / `shieldEffect`）全在 `MockFactory` 自带方法上演示逻辑再断言自己，`dungeonCompletion` 12 条 mock 了真正的修复点 `closeBattleModal`，`example.test.js` 测 mock 的 `takeDamage`。处理：前 4 个删除（真实行为分别落到真实 `EquipmentSystem`（后并入 `tests/equipment/equipment.test.js`）、`UIManager.test.js` +3、`battle2d.test.js` +1、已有用例），`dungeonCompletion` 重写为真实 `dungeon.js + combatlogic.closeBattleModal`（后并入 `tests/dungeon/dungeon.test.js` + `tests/combat/combatlogic.test.js`），`MockFactory` 改为纯数据工厂（删掉全部内置方法）。每个替换都做了反向验证（把原 bug 放回去必红）。源码契约类（`sceneShellSplit` / `combatRng` 源码段 / `qartQbar`）保留——它们只声称防回流，文件头已写明
- [x] ~~第二轮：7 个「事件化」假阳性 + 测试文件按主题命名~~ 2026-12-16：`addBattleLog` / `attackEnemy` / `battleEnd` / `useSkill` / `showDamage` / `showDodge` / `showEnergyChange` 只 import EventManager、被测方法手抄在 mock 里（`showDodge` 测的 `battle:dodge` 事件源码里不存在）→ 删除，真实事件契约落到 `tests/game.test.js` / `tests/combat/combatlogic.test.js`。同时立规则「测试文件名 = 被测源码文件名」（`docs/开发流程.md` §3.3 / §9），42 → 26 个文件；`scrollLayout` → `map.test.js`、`example` → `MockFactory.test.js`、`statCaps` / `breakthroughDrop` / `MultiEnemyCombatEngine` 并入同名文件。全部 26 个文件经审计脚本核对命名
- [ ] `equipment.js` 1572 行现有 53 条真实用例（生成 / 公式 / 穿脱 / 合成公式 / 随机源），但 `refineEquipment` / `calculateDisassembleReturns` / `autoEquipBestGear` / 图鉴展示仍未测；`combatlogic.js` 1507 行只有 `closeBattleModal` + 事件契约 15 条，`useSkill` 的各技能类型结算（护盾 / 闪避 / 持续伤害 / buff）依赖 `tests/regression/combatRng.test.js` 的快速失败用例间接覆盖
- [x] ~~`battle2d.test.js`（1183 行）把 `battle2d.js` / `battle2d-fx.js` / `battle2d-ui.js` 三个文件的表现层用例放一起~~ 2026-12-16 拆成三个同名文件；共享 fixture（记录式假 PIXI / 沙箱 / `mkGame` / `seedArt` / `setupScene`）抽到 `tests/utils/loadBattle2d.js`。拆的时候暴露：`battle2d.js::createBattleScene` 调 `battle2d-ui.js` 的 `_b2dBuildSkillButtons` / `showBattleTooltip` / `hideBattleTooltip`——三个文件互相依赖，沙箱里必须一起加载（已写进 `loadBattle2d.js` 头部与 TESTING.md）
- [ ] `vipSystem.js` 仍完全无测试（`applyBonuses` / 等级计算）
- [ ] 覆盖率报告（`npm run test:coverage`）目前未装 `@vitest/coverage-v8`，装上后给核心战斗系统定 80% 目标
- [x] ~~qmap 帧循环（分段刷新 / 小地图刷新）目前无直接单测，只有 Playwright 冒烟间接覆盖~~ 2026-12-16：`tests/map/qmap.test.js`（8 条）在假 PIXI / DOM 里跑真实 `initMapScene → buildScene → animateMapScene`，锁壳句柄形状 / 坐标映射 / 三段拼接 / 每帧回调逻辑层 / 小地图 6 帧节流。起因：步 6 切文件丢 `SEAM_OVERLAP`，626 用例全绿、浏览器里地图场景 `ReferenceError`
- [ ] CI：目前无 `.github/workflows`，`npm run lint` + `npm test` + `npm run test:api` 应在 push 时自动跑
- [ ] `eslint.config.js` 的 `PROJECT` 白名单是手工维护的——新增顶层 class / `window.X` 忘登记会 lint 报错（安全方向），但删了全局不会提醒清理白名单；可考虑从 `index.html` 脚本顺序 + 各文件顶层声明自动推导

---

## 🕸️ 后端 / 运维

- [ ] JSON 文件存储的并发写入风险（多进程/横向扩展时丢数据）→ 单进程锁或迁移到 SQLite
- [ ] 登录名/ID 类标识限制为 ASCII（Windows 服务端代码页 GBK 下中文键写 JSON 易乱码，已有 `AuthPolicy` 兜底，应前置拦截）
- [ ] 大文件（webp 立绘/地图段）改用 Git LFS 或 CDN
