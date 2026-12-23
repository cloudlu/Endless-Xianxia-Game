# UI 界面设计文档

**最后更新**: 2026-12-21（v2.42：**人物面板 = 换装中心（精炼 / 背包 页签）**（玩家 2026-12-20：「装备卸下后不知道怎么手动选择穿戴」）。装备 UI 原来三个面板各管一段：人物面板只看身上 / 双击卸下（11px 小字）、背包右键「使用/装备」没对比、只有获得弹窗有对比卡。B 方案：① 人物面板装备区加 `.q-tab` 页签「精炼 / 背包」（`#equip-tab-btn-refine / -bag` → `game.switchEquipTab`，精炼页 = 原内容原样）；**背包页 = 当前选中槽位部位**的背包装备列表（`game.getEquipBagItems` 按 `calculateEquipmentCombatPower` 降序；每行品质色名 + 行内境界标 `.q-realm-inline` + 精炼 + 战力，**比身上强的才 ▲ + `ring-success`**；顶部「身上：X · 战力 N」基准）。「装备」走唯一入口 `es.equip(item)`（旧装自动回包）；「分解」复用 `showDisassembleModal(item, inv, idx, { after })`——新加 `opts.after`，人物面板里分解不再把背包面板弹出来。点装备槽 → 列表跟切部位；`openCharacterModal` 恢复上次页签；`refreshAfterEquipmentChange` 停在背包页时跟刷（别的入口换装 ▲ 要变）。闭环：卸下 → 它出现在列表里（带 ▲）→ 点一下穿回。② **「卸下」按钮放页签行**（`#unequip-slot-btn-modal` → `unequipSelectedSlot`）——第一版放精炼页里，实机 Playwright 一跑就发现停在背包页时看不到；双击卸下保留；背包满 `showAlertModal`。③ 操作按钮三列 `[境界突破] [自动装备] [背包]`，提示 11px → `text-xs`。④ 背包右键菜单第一项「使用/装备」→「装备」（`#context-use-label`），顶部 `#context-compare` 对比行「身上：X 战力 N / 这件：Y 战力 M ▲」（身上空 → 「该部位未装备」），关菜单一起隐藏；删冗余 `inventory.splice`。实机 `scripts/smoke-equipment-ui.mjs` 7 步零 console.error。v2.41：**装备境界角标**（玩家：「怎么知道现在是什么阶段的装备」）——装备模板名前缀是境界 × 品质交叉的（「青铜」在武者是彩装、在炼气是白装），光看名字判断不出境界。背包格子 / 装备栏槽位右上角加 16px 实底小方块 `武/炼/筑/丹/婴/神`（`.q-realm-badge` + `.q-realm-{0..5}` 递进色阶，和品质描边是两个维度），tooltip / 精炼区「等级」→「境界」。文案只由 `equipment.getRealmBadge(item)` 给、DOM 只由 `renderRealmBadge` 碰。v2.40：**飞行怪刷高了就选不中**（玩家：「离得远的怪反而有攻击标识、和玩家几乎重叠的怪没有」+「麒麟周围怪清空了也不显示按钮」——两条同一根因）。`checkSceneMonsterCollision` 对飞行怪按「玩家高度 − 怪高度 > `FLY_COLLISION_THRESHOLD`」跳过：y 轴尺度（`BIRD_MIN 8 ~ MAX 25`）没按 heroUnits 缩放，阈值被 qmap 改成 heroUnits × 1.5 ≈ 17，玩家离地恒 2 → **麒麟（`flying: true`，第一章第三层）y > 19 时（65%）被跳过** → 按钮落到下一只最近的怪 / 周围没怪就清掉。2D 卷轴里玩家 `position.y` 从不离开地面，这个「够不着」没有合法场景 → 删掉。实机：麒麟贴身 + 地面怪 13 外，修前 `focus=山精 / hidden`，修后 `focus=麒麟 / shown`；独处飞高修前 `focus=null`，修后麒麟。v2.39：**远处点 BOSS 攻击按钮被路过小怪抢走**（玩家：「最右边的 BOSS 偶尔没出现攻击按钮」）——`checkSceneMonsterCollision` 按「距离 ≥ 感知范围」清 `_enemyTarget`，远处点 BOSS 第一拍就清掉，走过去路上按钮被路过小怪一路换、到了 BOSS 脚边谁更近绑谁。修：`selectEnemy` 走路期间置 `_attackWalking`，走向目标时不按距离清（键盘移动复位后照常清）。实机 timeline 修前 `btnEnemy` 250ms 内从 BOSS 变成精英山魈、一路换 5 次；修后全程 BOSS、够近准时出现。同批：**服务端生命周期日志**（运维：「服务端几次自动停止、无 crash 日志」——是我实机脚本按名字全杀 `node server.js` 误杀的，`TerminateProcess` 收不到任何信号；补 `started` / `SIGINT` / `SIGTERM` 单行记录 + 开发流程禁忌 11）。v2.38：**副本精英 / BOSS 没立绘修复**（玩家：「有部分怪物没有图片」）——`dungeon.js::generateDungeonEnemy` 拿「精英xxx」全名查 `enemyTypes` 查不到 → 默认属性 + `id` 退化 → `ENEMY_ART` 无 → 精英在副本战斗里一直是几何占位圆球，名字还被拼成「精英精英xxx」；图其实全在（全量对账 104 怪 / 102 图 0 缺）。修：按 `type` 剥前缀再查（BOSS 不剥，「精英石巨人」是真名）。`artSlots.test.js` 新增「敌人立绘覆盖」三层契约防再犯。v2.37：**地图接缝修复——删雾带 / 交叉淡化真正生效 / 小地图雾跟主题色**（玩家：「拼接地图的迷雾很奇怪」）。根因两条：① AI 出图 vignette（火山边缘亮度只有中间 39%）+ 段间色差 → 两段暗边叠成暗带；② **PixiJS 8 的 `sprite.mask` 走 stencil 不做 alpha 渐变**，原「Sprite 当 mask 交叉淡化」从未生效（tint 实验：蓝红硬切），所以才有 3 层程序雾带盖接缝。修法：`scripts/art/seam_fix.py` 资产侧「去暗角 + 段间亮度对齐 + 接缝侧 alpha 渐变」33 张 webp 重生成；`qmap.js` 删雾层 / mask / `getFadeMaskTexture`；`qart.js` 删 `seam` 配置；小地图雾改「第 3 段主题色压暗 55% + 12% 羽化 + 无暖光亮线」。实机 11 张图接缝各截 1 张，暗带 / 雾柱消失，只剩两段「各画一块山石」的轻微重影（内容层面）。v2.36：**自动战斗扩展为地图侧完整循环 + HUD 顶部化**——自动寻怪（`AutoBattlePolicy.decideHunt` 选目标颜色内最近活怪 → `game._attackTarget` 走过去开战；无目标且 `canAutoHuntAdvanceChapter` → 走到右边界切下一章；最后一章 / 无目标 → 日志提示一次）；自动战斗弹窗新增「Boss（紫色）」勾选项（`#modal-auto-battle-purple`，默认关）；HUD 改版：背包 / 技能 / 灵兽 / 自动 四个纸贴小按钮收进顶部状态条（`.hud-top-actions` / `.hud-top-btn`），删除 `#hud-dock` / `--hud-dock` / `.dock-btn`，地图 100% 铺满（`bottom: 0`）；攻击按钮改为敌人身旁 `#enemy-attack-btn` 双剑交叉脉冲悬浮圆钮（默认 `hidden`，`_qmapEnemyAttackAnchor` 每帧喂屏幕锚点，`_positionEnemyAttackButton` 钳视口并让开 44px 状态条）。v2.35：**地标 / 迷雾**（`建议.md` §5 的另一半）——每章 2 个地标木牌 `.q-landmark`（FA icon + 名字、纸黄、随摄像机浮动）给「走过去」一个目标，走近第一次战斗日志「名：desc」、木牌变淡打勾；小地图未走过的右侧盖暗褐雾 + 暖光边线，**雾里怪点 / 地标不画**，走近揭开（`explored[图][章]` 单调不缩）。30 章 60 个地标按章节主题写。减法：不发奖励、不按章重置、主场景不遮。v2.34：**敌人等级固定区间**——怪等级不再跟玩家走，每章 `level: [lo, hi]`（山峰 1–10 … 火山 1710–2009）+ 软上限「玩家 + 5」，回旧图能碾压、深入更强。v2.33：**地图门槛细化到阶段**（经验曲线改总等级后的连锁：海滩 = 炼气要 2,127 杀 / 5.9h）——`mapRealmRequirements` 加 `stage`，10 张图按击杀节奏重排，海滩武者中期 163 杀；锁定节点小字 / 拒绝提示改「需武者中期」。v2.32：**经验曲线按总等级算 + `EXP_BASE` 100 → 40**（玩家：「打一两个怪就能升级」）——需求按阶段内等级（突破归 1）/ 供给按总等级（×20）两头不是同一个数，炼气 1 级一杀升 6 级；改 `40 × T^1.35`、`game.js` 四调用点全传 `calculateTotalLevel()`，满级 43,683 杀；实机抓到 `loadGame` 在 metadata 前调 `_migratePlayerProgress` 让所有老玩家登录即崩。v2.31：**地图章节化 HUD**（玩家：「一个地图一下就走完了」）——每张野外图 3 章、每章自己的三段种族池（普通 / 精英 / BOSS 齐全）；左上角地图名旁「仙侠山峰 · 第 2 章 冰封瀑布」；切章 / 进图时居中纸片标题卡「第 N 章 / 章名」2.2s 淡出；右边界「深入 →」出口标（最后一章灰字「尽头」）、非第 1 章左边界「← 返回」，随摄像机滚动；小地图弹窗顶部章节点条 ①②③ + 章名（当前金底 / 已通绿字）；后续章整张卷轴乘法色调叠层（`mapChapters[].tint / tintAlpha`）。逻辑在 `mapChapter.js`，表现 `qchapter.js`。v2.30：**世界地图锁定节点写明解锁条件**（玩家：「不知道第二张图怎么解锁」）——🔒名字 + 圆下方金色小字「需炼气期」（v2.33 起细化到阶段：「需武者中期」），文案来自 `game.getMapUnlockHint` 单一真相源（世界地图节点 / `getAvailableMaps().unlockText` / `travelToMap` 拒绝提示三个出口同源），拒绝提示改「境界不足！仙侠海滩 需炼气期（当前 武者初期）才能进入。」；门槛数值不动（v2.33 改）。v2.29：**玩家可见等级统一「总等级」**（玩家：「玩家每次等级重置为 0 是合理的设计吗？是不是等级直接加上去比较好？」）——突破时 `realm.currentLevel` 归 1，面板「3阶 · Lv.6」和怪「雪原狼 Lv.26」同屏两套数字。**数值零改动**，只改可见出口：新增 `game.getLevelDisplay()` / `getTotalLevelAt()` / `getBreakthroughTargetText()` 唯一真相源，顶栏徽章「（3阶 · Lv.26）」、人物面板「3阶 · Lv.26」、升级日志「恭喜你升级到27级」、突破提示「需要达到 Lv.30（初期 10/10）才能突破」、突破成功弹窗「当前 Lv.31（中期 1/20）」、主线目标 / 面板头，阶段内进度以后缀保留；顺手删 `updateUI` 的死 `#level` 和不存在的 `#breakthrough-btn` tooltip。v2.28：**秘境副本进度贴替代弹窗 + 退出回秘境门口**——战斗中「第 N/M 个敌人」从要点确定的 `showNotification` 弹窗改成顶部常驻 `.hud-pill` 进度贴 `#dungeon-progress`；进副本前 `saveMapState` 记返回点，退出 / 通关后回到秘境门口、宗门不再刷进山峰的怪。v2.27：**13 张图接入 + 建筑挡人时半透明**——仙玉阁 / 宗门大殿 / dock 5 / HUD 6 当晚出图，`build_assets.py` 增量抠完接入（HUD 16px、dock 36px、建筑同角色比例），缺图清单只剩 B11；修一个老 bug：dock「自动」按钮 `updateAutoBattleDockButton` 整体 `innerHTML` 重写把注入的 img 抹掉 → 只改 `<i>` / `<span>`。**玩家 report「人在宗门走动会被建筑遮住」**：悬浮层永远在 canvas 之上，玩家走到建筑同一列就被盖——试过把建筑脚抬到可行走带上沿之上（压背景主殿、余量只剩 11px）不行，改成标准做法：`_qmapSyncSectLayer` 判「x 盒重叠 + 头顶在建筑脚线之上」加 `.q-sect-node-behind`（建筑 0.38 / 名字贴 0.55），`nearRange` 7 → 8 对齐建筑半宽。v2.26：**宗门建筑尺寸跟角色 + 开场剧情对上出生地**——建筑标从 CSS 写死 56px（FA 图标尺寸，只有角色 1/3 高）改成 `qmap.js::_qmapSyncSectLayer` 每帧按角色屏幕高 × 1.1 写 `--sect-node-h`（1280×800 下 200px、随窗口变），间距 12 → 18 不叠；开篇 `0_chapter_start` 改成「青云宗外门弟子 / 掌门喊话」+ 第 5 页「去仙侠山峰（传送阵）」引导（宗门无怪，第一个任务就要出门）；武者卷 5 段村庄旧剧情删；**顺手修两个老 bug**：新号开篇剧情从来没播过（只在 `initLevelQuests` 抛异常的 catch 里才触发）、选项好感度对初始化表外角色（掌门）是 no-op。v2.25：**「办事」功能归宗门**——商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉（含充值卡密）只在宗门建筑里，dock 只留背包 / 技能 / 灵兽 / 自动 / 攻击 5 个随身按钮并改成**右下竖排悬浮**（`--hud-dock: 0` 地图铺到底，≤ 720px 退回横栏）；建筑 9 → 11（加仙玉阁 / 宗门大殿，以掌门为中心对称）；任务红点挪到右上角 🏠 `#sect-badge`；世界地图换 Q 版底图 `world-map.webp`（`process_maps.py --single`）；B9 dock 图标接入代码（`DOCK_ART` + `_applyDockArt`）；`audit-images.mjs` 加「图待出」豁免。v2.24：A1 战斗技能栏 25 张 Q 版图标接入（原图实为绿幕，按钮透明底 + `object-contain`）/ B4 灵石商店白装宝箱接入（`item.image` 优先的通用 `itemArt`）/ **元数据禁缓存**——`/api/metadata` 被浏览器启发式缓存导致「图接上了宗门建筑标仍是 FA」，客户端 `fetch` + 服务端响应头双 `no-store`；v2.23：宗门建筑标 / 仙玉商店商品图接入（B2 / B3 绿幕版）——FA 圆钮换 `<img>`、404 / 老存档自动回退 FA；B10 HUD 的接入代码先就位（`HUD_ART` 资源表出一张登记一张）；详见文末版本表）；v2.22：图鉴 / 副本三处「有图没接」——图鉴敌人格从 `fa-user / star / crown` 换成敌人立绘，**未解锁剪影**（`brightness(0)` + 0.35，图鉴不露脸）；装备槽位行换 `equip-*-cut.webp`；副本卡片标题圆盘换封面图圆形裁切。宗门接上自己的三段背景图 `map-sect-1/2/3`；**世界地图加宗门节点**（山峰正下方，永远可点 = 0 灵力回家）。规则：有图用图、FA 只兜底（资源表缺项 / mock 没挂 `QArt` 不炸）；提示词需要透明时写「纯绿色背景 #00FF00」（「透明背景」会出棋盘格伪透明）。缺图清单 + 提示词见 `docs/art.md` §三 / §四；v2.21：宗门枢纽——`mapBackgrounds[0]` 变成可行走、无怪的宗门「青云宗」，新号出生在掌门前；dock 的 9 个功能 + 传送阵 + 掌门作为 DOM 悬浮标摆在地上（走近高亮、点击开面板）；进出 0 灵力不限相邻、不看境界，不进世界地图 / 每日任务 / 首访奖励；右上角 🏠 回宗门；`body.in-sect` 一处切 HUD；v2.20：攻击按钮「亮 = 目标锁定、按 = 打它」——不够近先走过去、到了自动进战斗；`encounterEnemy` 本身不判距离；敌人朝向表逐张复核（37 张 F 里 29 张其实是侧面，登记错就永远不转向）；v2.19：点怪 = 走到它旁边 + 成为攻击目标（`_enemyTarget` 优先于最近怪，点空白取消）；v2.18：敌人详情卡贴到怪头顶——从左下角 300px 信息面板改成两行 tooltip：强弱判定 + 战力小字 + 蓝及以上掉落品质名；名字 / 等级 / HP / 攻防速 / 徽章 / 图标 / 操作提示全删（地图名字牌 + 血条 + 光环已有）；每帧跟怪走、钳视口、太靠上翻到下方；v2.17：HUD 两块浮层按玩家 report 重做——战斗日志默认隐藏 + 入口按钮 + 记忆展开态；敌人详情卡「接近不弹、悬停 / 点选才显示」+ Q 版化；v2.16：剧情覆盖层 galgame 纸贴（场景底 / 无框立绘 / 纸白文本框 / 选项词汇），全站最后一处旧壳清零；v2.15：品质色单一来源——白装冷灰白系（字 `#5F6B7A` / 描边 `#C9BAB2` / 底 `#EEF1F4`），掉率标签 `.q-tag.q-rarity-*`；v2.14：装备替换 / 潜力装备确认弹窗重排 + 抽出 `equipmentPrompts.js`；属性明细 tooltip 纸贴；全站裸 `text-gold` 做文字色清零；v2.13：Q 版确认框 `showConfirmModal` 替代全站原生 `confirm()`；v2.12：图鉴面板重排 + 抽出 collectionPanel.js；修地图名漏 id / 奖励文案不一致两个线上 bug；v2.11：灵兽面板重排（卡片 / 品质徽章 / 预览舞台）；v2.10：通用弹窗（alert / selection / equipment-obtain）+ 充值 + 仙玉商店重排；v2.9：副本面板重排（卡片 / 难度 / 通关界面）；v2.8：商店面板重排（商品从 metadata 渲染）；v2.7：任务面板重排（5 tab + 每日 / 附属弹窗）；v2.6：技能树面板重排 + FA 图标契约；v2.5：背包面板重排；v2.4：L3 面板内部词汇 + 角色面板重排；v2.3：关键事件纸贴 Toast；v2.2：敌人关注目标）

## 概述

极简主界面 + 详情弹框的设计模式，让玩家专注于游戏内容。**v2.0 起 UI 与 Q 版地图 / 战斗场景统一为「暖纸卷轴」风格**（见下文配色方案与设计语言）。

---

## 主界面设计（v2.0 手游式布局）

```
┌──────────────────────────────────────────────────────────────────────────┐
│ [头像▾] 名字 [武者期·初期（1阶）] │ 血 ▮▮▮▮ 100/100 灵 ▮▮▮▮ 100/100 │ ◆44 ☘0 ◆0 ★0 ◆0 │ [背包][技能][灵兽][自动] ⚡68 │ ← 44px 状态条
├──────────────────────────────────────────────────────────────────────────┤
│ [📍 仙侠山峰]                                              [⟳][🐉][🌐][🗺] │
│                                                                          │
│                     探索地图（2D 卷轴，PixiJS，铺满整屏）                   │
│                                                                          │
│                 ╭──────────────╮                                           │
│                 │ 势均 · 战力 51 │ ← 敌人详情卡贴在怪头顶（鼠标移到怪身上 / 点一下怪）    │
│                 ╰──────▽───────╯        (⚔) ← 40px 双剑攻击按钮贴在敌人身旁（走进攻击距离才出现） │
│                                                                              │
│                                                                              │
│ [📜]                                                                         │ ← 日志入口左下贴底
└──────────────────────────────────────────────────────────────────────────┘
```

### 顶部状态条（`nav`，高 `--hud-top` = 44px）

- 单行不换行（`nav > .hud-row` 为 `flex-nowrap`），元素从左到右：头像▾ / 名字 / 境界徽章 / VIP 徽章 ｜ 血条 + 灵力条（两行，各 `w-24`，`#hp-bar` `#energy-bar` `#hp-display` `#energy-display`）｜ 资源胶囊 `.hud-pill`（灵石 / 灵草 / 玄铁 / 突破石 / 仙玉，窄屏逐个 `hidden`）｜ **顶部随身入口 `.hud-top-actions`**（v2.36：背包 `#open-inventory-btn` / 技能 `#skill-tree-btn` / 灵兽 `#pet-manage-btn` / 自动 `#auto-battle-btn`，`.hud-top-btn` 纸贴小按钮，≤ 1100px 只留图标）｜ 右端战力胶囊
- **境界徽章显示总等级（v2.29）**：`#nav-realm-level`「（3阶 · Lv.26）」——`Lv.N` 是 `game.getLevelDisplay().total`（= 怪物名字牌的 `Lv.N`），不是阶段内等级。旧版只有「（3阶）」，等级只在人物面板出现、而且是阶段内的「Lv.6」——同一屏和「雪原狼 Lv.26」对不上。所有可见等级出口（顶栏 / 人物面板 `#level-modal` / 升级日志 / 升级纸贴 / 突破提示 / 突破成功弹窗 / 主线目标 / 主线面板头）统一从 `getLevelDisplay()` / `getTotalLevelAt()` 取，阶段内进度以后缀「（初期 6/10）」保留；见 `docs/systems/balance.md`「境界 · 阶段 · 等级」
- **点头像弹下拉菜单 `#avatar-menu`**（纸白 + 墨描边 + 硬阴影）：人物详情 / 退出登录 / 注销账号。旧顶栏的 `logout-btn` / `delete-account-nav-btn` 已移除，`character-info-trigger` 的点击改为切换菜单
- 战斗中蓝条即时刷新（`battle2d.js` 在 `useSkill` 返回时刷一次 `updateHealthBars`，不等敌方回合结束）

### 主游戏区域（`#game-area-container`）

- `position: fixed; top: var(--hud-top); bottom: 0` —— v2.36 起 dock 整体移除，`--hud-dock` 变量删除，地图从状态条一直铺到窗口底 100%；PixiJS 以 `resizeTo: #battle-area` 自动跟随，**nav 高度只在这一个 CSS 变量里编码**（旧值 `top: 80px` 硬编码已删）
- 左上：当前地图名胶囊（野外多章图后面接「· 第 N 章 章名」`#q-chapter-label`）；右上：4 个 `.hud-icon-btn`（刷新敌人 / 召唤任务 Boss / 世界地图 / 小地图）+ 小地图弹窗（多章图顶部有章节点条 `#q-chapter-dots`）+ **回宗门 🏠 `#return-sect-btn`**（野外显示；里面挂任务红点 `#sect-badge`，见「宗门枢纽」）
- **章节化 HUD**（v2.31，`qchapter.js`，宗门 / 单章图不画）：① 标题卡 `#q-chapter-title`——切章 / 进图时居中亮 2.2s，纸片风两层（小字「第 N 章」金色字距 4px + 大字章名 30px），`.q-chapter-title-in / -out` 过渡 0.35s；② 出口标 `.q-chapter-sign`——贴在卷轴左 / 右边界内侧 6 单位，随摄像机滚动（`_qmapWorldToLayer` 换算，和宗门悬浮标同一套），`qChapterBob` 上下浮动 1.6s；右「深入 →」暖橙、最后一章 `.q-chapter-sign-end` 灰「尽头」不浮动、左「← 返回」冷蓝只在非第 1 章；③ **地图间传送门**（2026-12-22 二次迁层：DOM 按钮迁入 **PIXI 场景层**，用户「人物的头被传送阵遮住」——DOM 门永远画在 canvas 上无解；**2026-12-23 起点门不直接传送 → 弹世界地图面板**，和宗门光门交互统一）：`_qchapterPortalSync` 在 `mapLayer` 里建门（贴地光圈底座 `portal-array` + 站立蓝色光门 `portal-gate` §4.11 + 蓝系贴纸字名牌 + 2 颗上升光点），`container.zIndex = 底座中心 y` 参与人物 / 怪的 y 排序——走近画在门前、走远被门挡；底座直径 10 逻辑单位 / 门高 19 ≈ 1.65 角色高（宽按贴图 546:900 等比），底座 24s 自转 + 门体 3.6s 呼吸（脚底 anchor 缩放）+ alpha 呼吸（PIXI 无 drop-shadow，替代 CSS 光晕脉动）；门图没到 / 404 → 门体隐藏只剩底座；境界不够 → tint 灰 + alpha 0.65 + 相位冻结 + 名牌「 · 未解锁」（canvas 上没有 title 了）；点击 `_qchapterPickPortal` 几何判定，`qmap.js` pointerdown 接线**怪 > 门 > 行走**，点门 = `useMapPortal` → `showMapSelectionPanel()`；**落点方向**（2026-12-24 用户 bug「从海滩回到山峰，人没出现在尽头传送门而是入口」——面板接管后门方向信息丢了）：`useMapPortal` 把门方向记进 `transientState.portalEntry = { which, target }`，面板生成 HTML 时消费即清——点「门指向的那张图」按门的方向落点：村口门（start）去上一张 = `travelToMap(prev, { entry: 'end' })` 落尽头（从哪来回哪去）、尽头门（end）去下一张 = 落村口（默认无需标记）；点别的图 / 关面板重开 = 标记失效回默认；非传送章仍显示 `.q-chapter-sign` 文字标，两者互斥；③½ **层间边界光效**（2026-12-23，用户「层与层之间只有文字显示可以去下一层或者上一层，没有投入感，是不是可以考虑在层与层之间地图边缘加入一些光亮变化显示有路可走」）：`_qchapterEdgeGlow` 在 `mapLayer` 里给中段章节的左右边界贴纵向光带（3 条竖条模拟柔边，外淡内亮）+ 3 颗错拍上升光点（2.6 / 3.5 / 4.4s，带底 → 带顶 alpha 0→1→0），随相机滚动——走到边缘能看见「路在延伸」；**几何贴死卷轴端点**（2026-12-24 用户「提示线没有靠边」——初版沿出口标内缩 6 单位几何，右带离边缘差 6 单位 ≈145px 像浮在图中间）：左带 x=0 起、右带右缘 = 卷轴右端点（`_qmapScrollWidth` 总宽 − 带宽 ≈1.2 逻辑单位）；右边界（非末章）暖金 = 前路、左边界（非首章）冷蓝 = 来路；本章 BOSS 没打（`getChapterGate().needBoss`）→ 右光带压灰（路可见但封着，文字标已有「需先击败 BOSS」）；**第 1 章左（村口传送门）/ 最后一章右（地图间传送门）不加**——那里已有站立光门，光带会打架（用户明确要求）；`zIndex 1e6−1`（人物 / 怪之上、色调叠层之下），切章 mapLayer 重建时随层销毁（`_qchapterBuild` 清闭包状态）；④ 章节点条 `.q-chapter-dot`——小地图弹窗 `#mini-map` 顶部 flex 等分胶囊，`is-cur` 金底 / `is-cleared` 绿字 + ✓，`em` 章名超长省略
- 不固定在角落：敌人详情卡 `#enemy-hover-card` 贴在**怪的头顶**（默认 `hidden`，**鼠标移到怪身上 / 点一下怪才显示**，见下方「敌人关注目标」；靠近不弹卡）
- **左下**：战斗日志入口 `#battle-log-fab`（`.hud-icon-btn`，📜；`bottom: 8px` 贴底）；面板 `#battle-log-window` 默认**完全隐藏**，点入口展开为可滚动列表，再点 / 点面板外部关闭；展开态记 `localStorage.battleLogOpen`（v2.17 之前是常驻窗口 + 「收起只剩最后一行」，从来不消失——玩家 report）
- **敌人身旁**：`#enemy-attack-btn` 40px 双剑交叉动态悬浮圆钮（默认 `hidden`，走进攻击距离（≤ 感知范围 × 0.42，约 1 个角色身高）才出现在关注目标右侧；见下方「顶部随身按钮与敌人身旁攻击按钮」）
- **右下**：v2.36 起无 dock，地图铺满到边

### 敌人关注目标（v2.2，L2 ②：头顶名字牌 + 悬停卡 + dock 攻击按钮；v2.17 拆开「选中」和「显示」；v2.18 卡贴到怪头顶 + 内容砍到两行；v2.19 点怪 = 走过去 + 成为攻击目标；v2.20 按钮按下去不够近先走、到了自动打）

常驻的「敌人信息面板」已删除。玩家的**关注目标** = 感知范围（`DETECTION_RANGE`，2.5 个角色高）内最近的一只怪，由 `map.js::checkSceneMonsterCollision` 在每次点击地图后判定；**点选的怪优先**（v2.19，见下）。

**v2.19 的关键改动：点怪 = 走过去 + 攻击按钮打它。** v2.17 时点怪只钉卡不动，攻击按钮仍打感知范围内**最近**的一只——玩家点了 A 走过去按攻击却打了 B。现在 `selectEnemy(info)`（没坐标的怪除外）：设 `_enemyTarget` → 立刻 `showAttackConfirmation(info)`（关注环 + 按钮直接绑它）→ `_approachEnemy`：从玩家这一侧走到离怪 `APPROACH_DISTANCE`（4 x 单位，在感知范围内、又没踩到脚底）处，已经在感知范围 60% 内就不走；到达后重判一次。`checkSceneMonsterCollision` 开头先校验 `_enemyTarget`（还在 `sceneMonsters` 里 / **没在走向它时**在感知范围内），任一条不满足就清掉；有效时它就是关注目标，**最近怪不参与竞争**。**「走向它时不按距离清」是 2026-12-20 补的**（玩家 report「最右边的 BOSS 偶尔没出现攻击按钮」）：远处点 BOSS 时目标一开始就在感知范围外，第一拍就被清掉，走过去的路上按钮被路过的小怪一路抢走、到了 BOSS 脚边谁更近绑谁（`_approachEnemy` 注释里「走近时关注目标不会变」从来没成立过）。现在 `selectEnemy` 走路期间置 `_attackWalking`（和按钮走过去攻击同一个标记），键盘 / 别的移动经 `movePlayerTo` 复位它，下一拍距离 ≥ 范围照常清——玩家自己走开仍然放弃。**飞行怪不按高度跳过（2026-12-20 删）**：2D 卷轴里玩家 `position.y` 恒 = 地面 + 身高（飞行只是视觉偏移，从不写回 y），「玩家高度 − 怪高度 > `FLY_COLLISION_THRESHOLD`」没有合法触发场景；y 轴尺度（`BIRD_MIN 8 ~ MAX 25`）又没按 heroUnits 缩放，阈值被 qmap 改成 heroUnits × 1.5 ≈ 17 → **麒麟（`flying: true`，第一章第三层）刷高（y > 19，概率 65%）就被跳过**，按钮落到下一只最近的怪（远处有标识）/ 周围没怪就 `clearEnemyInfo`（重叠的没标识）——两条玩家 report 同一根因。`deselectEnemy`（点空白）/ `clearEnemyInfo`（离开范围 / 进战斗）清 `_enemyTarget`，前者清完立刻重判 → 回落到最近怪。

**v2.20 的关键改动：按钮「亮 = 目标已锁定、按 = 打它」。** 玩家：「为什么点击怪物直接显示攻击而不是走近敌人，到了敌人附近才显示攻击？」——v2.19 点完怪按钮**立刻**亮（走路的 3 秒里要有「点中了」的反馈，而且和「接近就在感知范围内亮」一致），但亮着的按钮按下去 `encounterEnemy` **不管多远都开打**：60 单位外点一下再按攻击，怪在屏幕另一头也进战斗。两个改法里选了 (a+)：**亮的意思是「这是你的目标」，按的意思是「打它」；不够近就先走过去，到了直接进战斗**，不做「到了才亮」（那会和「接近就亮」成两套规则）。`_focusEnemyOnMap` 把按钮 `onclick` 绑到 `_attackTarget(enemy)`：离怪 ≤ 感知范围 × 0.6（≈ 15.7 x 单位，和 `_approachEnemy` 的「已近不走」同一个阈值——按「走到怪旁边」和按「打它」停下的位置一致）→ 直接 `encounterEnemy`；否则 `_approachEnemy(enemy, onArrive)` 走过去，到了 `onArrive` 直接进战斗，**不用再按一次**。走路期间 `_attackWalking = true`：再按不重复发起（`movePlayerTo` 会取消上一次重走，玩家会「闪」一下）；**任何别的移动**（点空白 → `deselectEnemy`、小地图点击、任务寻路）都经 `movePlayerTo` 开头复位它，到达时据此决定还打不打——中途改主意不会被打断后莫名其妙进战斗。距离只在按钮 onclick 里判：`encounterEnemy` 还有副本 / 任务 Boss / 自动战斗等调用方，不能动；没坐标的虚拟怪也不判。

**v2.17 的关键改动：接近 ≠ 弹卡。** 旧版关注目标一变就把左下角的卡弹出来（300px 宽、带掉率列表），玩家一靠近就被挡住一大块，而且 `checkSceneMonsterCollision` 只在点击移动时跑，站着不动怪走开卡也不收——玩家 report 的「接近敌人属性窗口就出现」就是这个。现在**关注目标只管地图高亮 + 攻击按钮**，卡由鼠标驱动：

**v2.18 的关键改动：卡贴到怪头顶 + 内容砍到两行。** 玩家：「弹窗是不是出现在怪物头顶比较好？」「内容应该简化，小图标有的不用再显示，文字提示不需要」「名字 等级是不是也不需要，地图上怪物本来就有」。定位从「角落里的信息面板」变成 **tooltip**——tooltip 只回答地图上看不出来的问题，不复述地图上已有的：

| 地图上已有（卡上**不再**显示） | 卡上只留的（地图上看不出来） |
|---|---|
| 名字 + 等级（名字牌「冰原熊 Lv.1」）、HP（头顶血条）、精英 / BOSS（名字牌颜色 + 脚底光环 + 体型） | **强弱判定** `_enemyThreat`：普通怪按敌我战力比 `速杀`（< 0.7，绿）/ `势均`（< 1.3，黄）/ `危险`（红）；精英固定「慎重」（黄 + 内描边——它有隐藏倍率，战力数字低估它）；BOSS 固定「BOSS」（紫）。战力数字留小字给想算的人 |
| 攻 / 防 / 速 / 运 四个数（非线性公式下拿到也做不了决策）、头像圈 + FA 图标（鼠标正指着怪本体）、徽章、操作提示文案 | **掉落**：只列蓝及以上品质名（`.q-tag.q-rarity-*`，无百分比——玩家关心「掉不掉好东西」不关心 28% 还是 26%）；纯白掉的怪这一行整行 `hidden` |

| 触发 | 调用 | 效果 |
|---|---|---|
| 靠近怪（点击移动后判定） | `showAttackConfirmation(enemy)` → `showEnemyInfo` | 名字牌放大 + 脚底金环；攻击按钮只在攻击距离内亮（`_positionEnemyAttackButton` 每帧按距离显隐）；**卡不显示**（内容也不再预填——卡只在悬停 / 点选时填，见 v2.18） |
| 鼠标移到怪身上 | `qmap` canvas `pointermove` → `_qmapPickEnemy` → `hoverEnemy(info)` | 卡显示；可以悬停**非关注目标**（地图远处的怪）；不改关注环 / 攻击按钮 |
| 鼠标移开 / 离开画布 | `unhoverEnemy()` | 卡隐藏（有点选的怪 → 换成它的内容） |
| 点一下怪 | canvas `pointerdown` 命中 → `hoverEnemy` + `selectEnemy(info)` | 卡钉住（移开鼠标也不消失）+ **立刻成为关注目标 + 攻击按钮打它** + **玩家走到它旁边**（v2.19；停在离怪 4 单位处，已经在感知范围内就不走）。触屏没有 hover，这是唯一入口 |
| **按攻击按钮** | `onclick` → `_attackTarget(enemy)`（v2.20） | 离怪 ≤ 攻击距离（感知范围 × 0.42 ≈ 1 个角色身高）→ 直接进战斗；不够近 → 走到它旁边、**到了自动进战斗**（不用再按）。走路中再按不重复发起；中途点空白 / 别的移动 → 到了也不打 |
| 点空白 | `deselectEnemy()` + 正常移动 | 取消钉住（鼠标还在怪身上则保持显示）+ 取消攻击目标 → 关注回落到最近怪（v2.19）+ 取消「走过去打」（v2.20） |
| 离开感知范围 / 进战斗 | `clearEnemyInfo()`（`encounterEnemy` 开头也调） | 悬停 / 点选 / 攻击目标 / 关注全清，卡隐藏，按钮禁用 |
| 点选目标自己失效（被打死 / 走出感知范围且没在走向它） | `checkSceneMonsterCollision` 开头校验 | 清 `_enemyTarget`，退回最近怪 |
| 走向点选目标途中（`_attackWalking`，`selectEnemy` / 按钮走过去攻击共用） | 距离 ≥ 感知范围**不清** | 按钮一路绑它（远了隐藏、够近出现）；键盘 / 别的移动复位标记后照常清 |
| 飞行怪（`flying: true`，含麒麟）刷得高 | 和地面怪一样参与「最近怪」竞争 | **不按高度跳过**（2026-12-20 删：2D 里玩家 y 恒在地面，没有「够不着」的场景；阈值 17 < 麒麟 y 8~25 的大半） |

- 两个正交状态 `game._enemyHover` / `game._enemyPin`；卡上显示的怪 = `_enemyCardSubject()`（悬停 > 点选），`showEnemyInfo` 填卡时优先用它——玩家移动导致关注目标换了，不会把鼠标下那只怪的卡换掉。`game._enemyCardShown` 给 qmap 帧循环用：卡显示期间才每帧重定位（隐藏时零开销）
- `_qmapPickEnemy(clientX, clientY)`：不走 PIXI 交互系统（输入一直是原生 canvas 事件），把 client 坐标换到 `mapLayer` 本地坐标，和每帧记在 entry 上的命中盒（脚底锚、向上 `hitH`、宽 `hitW` = 立绘宽 × 1.1）比对；重叠时取 y 更大（屏幕上更靠前）的那只。`pointermove` 内部去重（同一只 / 空白上移动不重复调逻辑层）
- 三个联动：

- **地图上（`qmap.js`）**：每只怪头顶有名字牌「名字 Lv.N」（`PIXI.Text`，资源圆体 15px 700，墨色 4px 描边；BOSS 金 `#FFD54F` / 精英浅黄 `#FFF59D` / 普通白），在血条上方，随 `mapLayer` 一起缩放；关注目标的名字牌放大 1.18× + 不透明，其余 0.78 透明度；脚下金色关注环（双环 + 墨色垫底，半径脉动 ±5%，`scale.y = 0.3` 压成透视椭圆）。`_qmapSetFocusEnemy(info)` 设置 / 取消（`null` 或不在地图上的 info = 取消），怪的容器销毁（`scene.remove` / `createPreGeneratedEnemies` / `dispose`）时同步清空
- **详情卡 `#enemy-hover-card`**（v2.18：贴在怪头顶的小 tooltip，`.q-tip-card`——`fixed` + `pointer-events: none` + 纸白 / 墨描边 2px / 12px 圆角 / 硬阴影，`::before` 尖角朝下对着名字牌；两行：强弱胶囊 `#enemy-threat`（`.q-threat-easy / even / hard / elite / boss`，JS 只切 class）+ 战力小字 `#enemy-combat-power` / 掉落行 `#enemy-drop-rates`（`.q-tip-drops`））。v2.17 的 300px `.q-card-pop` 面板（头像 / 名字 / 徽章 / 等级 HP / 攻防速运 / 百分比掉率 / 操作提示）整块删除；精英 / BOSS 描边色 `hover-elite` / `hover-boss` 也删——光环已经说明一切
  - **位置**：`qmap.js` 每帧把锚点记在 entry 上（`cardAX / cardAY` = 名字牌顶部中点再往上 6px，`mapLayer` 本地坐标）；`game._qmapEnemyCardAnchor(info)` 把它换到屏幕坐标（和 `_qmapPickEnemy` 互逆：layer → canvas 像素 → client）；`map.js::_positionEnemyCard()` 把卡**底边**贴在锚点上方 6px、水平居中，左右出界钳进视口留 8px，尖角 `--q-tip-x` 跟锚点但不出卡；怪太靠上（上方放不下）→ 翻到锚点下方并加 `.below`（尖角朝上）。卡显示期间 `animateMapScene` 每帧调它——摄像机滚动 / 怪呼吸浮动都跟得上；`_applyEnemyCardVisibility` 显示时立刻定位一次（不等下一帧，避免先在旧位置闪一下）。`pointer-events: none` 是必须的：卡盖着名字牌，若它能接鼠标，移到卡上就触发「离开怪」把卡自己关了
- **敌人身旁双剑攻击按钮 `#enemy-attack-btn`**（v2.36 改版，替代原 dock 的 `#dock-attack-btn`）：`onclick` 绑 `_attackTarget(enemy)`（v2.20：够近直接 `encounterEnemy`，不够近先走到怪旁边、到了自动进战斗）；`_positionEnemyAttackButton()` **先按距离决定显隐**——地图上的怪只有在攻击距离内（`dist ≤ attackRangeFor(ms)` = 感知范围 × 0.42，实测 ≈ 11 x 单位 ≈ 1 个角色身高）才移除 `.hidden`、`aria-disabled="false"`，更远则保持 `.hidden`（虚拟怪没有坐标时不判距）；可见时用 `_qmapEnemyAttackAnchor(enemy)` 的屏幕坐标定位（怪右侧胸口高度，`translate: -50% -50%` 居中），钳进视口（边距 24px）且让开顶部 44px 状态条；qmap 每帧调一次跟随镜头 / 怪呼吸浮动并自动收放。离开感知范围 / 进战斗 → `clearEnemyInfo()` 隐藏卡、取消关注、按钮加回 `.hidden`、`aria-disabled="true"` 并解绑 `onclick`。关注目标 = 点选的怪（`_enemyTarget`，有效时）> 感知范围内最近的一只（v2.19）
- **关注范围 ≠ 攻击范围**：感知范围（2.5 身高）只负责地图关注环 / 名字牌放大；攻击按钮只在攻击距离（约 1 身高）出现，按下去就能直接打，不会再出现「隔老远原地开打」。`_attackTarget` / `_approachEnemy` 的「够近不走」/ 按钮显隐三处共用 `attackRangeFor(ms)`（同一阈值）。点怪或自动寻怪时若还远，角色会先走到 `APPROACH_DISTANCE = 4` 处，到了按钮亮起 / 自动进战斗
- 契约：`tests/regression/hudOverlayContract.test.js`（日志壳 / 日志行为 / 卡壳 `.q-tip-card` / 卡内容只有两块 / 卡行为 + 定位 + qmap 输入）、`tests/map/map.test.js`「敌人关注目标」（`_enemyThreat` 分档 / 掉落过滤白装 / `_positionEnemyCard` 钳位与翻转 / `hoverEnemy` / `selectEnemy` / `unhoverEnemy` / `deselectEnemy` 状态机）、`tests/map/qmap.test.js`（`_qmapPickEnemy` 命中盒 + `_qmapEnemyCardAnchor` 锚点 + 三个 pointer 事件）；实机 `hud-check.mjs`（锚点贴合 gap ≤ 8px / 居中 ±2px、摄像机滚动后仍贴合、内容格式）

### 宗门枢纽（v2.21，`mapBackgrounds[0].type === 'sect'`，可行走、无怪）

宗门是玩家的**家**和所有「办事」功能的物理入口：新号出生在这里，**商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉（含充值）/ 技能 / 灵兽**都「摆」在地上一个建筑标（v2.25 起这些功能**只在宗门**，dock 不再有入口）。它不是野外图——不在世界地图里、不刷怪、没有境界门槛、进出 0 灵力不限相邻。

| 项 | 规则 |
|---|---|
| 数据 | `game-metadata.js::mapBackgrounds[0] = { type: 'sect', name: '青云宗' }`（山峰挪到 index 1）；`metadata.sect.features` **10 条** `{ id, kind, action / npc, x, label, icon, image }`，`kind: panel` 带 `action`（功能名，v2.25 起替代 dock 按钮 id `panel`）→ `game.js::_sectOpen(action)` 按 `SECT_ACTIONS` 表**直接调系统方法**、`npc` 掌门开主线面板（`teleport` kind 已随传送阵退役删除，宗门传送走右边界蓝色光门，见「布局」行）（剧情是任务驱动的，接任务时自动触发；没剧情在播时点掌门 = `_sectOpen('mainQuest')`） |
| 布局 | x 等距 **18**（v2.26 起，原 12）：**仙玉阁 −90** / 坊市 −72 / 日常 −54 / 任务榜 −36 / 修炼室 −18 / **掌门 0** / 秘境 18 / 灵兽园 36 / 图鉴阁 54 / **宗门大殿 72**（2026-12-22 传送阵退役后右翼左移一格补位，5 + 4 连续无空档；10 建筑 + 掌门居中不再满对称）；`nearRange` **8**（< 间距一半，两建筑正中一个都不亮）；出生点 `getSpawnX` 在宗门 = **−4**（掌门前，离掌门 4 ≤ 7、离修炼室 14 > 7，出生就只亮掌门）；摄像机锚点宗门 0.5（居中）、野外 0.42。**传送阵节点已退役（2026-12-22）**：宗门传送改立与野外统一的蓝色光门（qmap.js `_qmapSectGateSync`，场景层 PIXI 物件，x = B−6 右边界，点门开世界地图面板），features 里不再有 `teleport` 项 |
| 功能归属 | **宗门专属**（用户：「随时都可以用不合理」）：坊市 = 灵石商店、任务榜 = 主线、日常 = 每日任务、秘境 = 副本、图鉴阁 = 图鉴、仙玉阁 = 仙玉商店（标题栏带「充值卡密」→ 充值弹窗）。**随身也在 dock**：背包 / 技能（修炼室）/ 灵兽（灵兽园）——野外能用，宗门建筑是「氛围入口」；自动 / 攻击只在 dock。宗门大殿 = 未来的宗门建设入口，现在点了 `showAlertModal('宗门大殿', '建设中')` |
| 红点 | 主线 / 每日面板不在 dock 后，野外打完怪要有「回宗门交任务」的提示：右上角 🏠 `#return-sect-btn` 里挂 `#sect-badge`（`.hud-badge`，v2.25）= `mainQuestSystem.hasUnfinishedQuest() \|\| dailyQuestSystem.hasClaimableQuest()`，`game.js::_updateSectBadge()` 一处写；两个系统在 `updateMainQuestUI` / `updateDailyQuestUI` 顶部调它（**面板 DOM 守卫之前**——野外没开过任务弹窗时红点也要先算对）。语义和原来 dock 上的一对 badge 一致：主线**有进行中的任务**亮、每日**有可领**亮 |
| 进出 | `travelToMap('sect')` 永远可进（不看境界 / 免费）；`travelToMap(type, { fromSect: true })` 从宗门出发：免费，**境界门槛照旧**；野外 → 2026-12-23 起不限相邻，任意已解锁地图直达，传送按距离收灵石（`10 + 10×站数`，宗门出发免费；灵力完全留给战斗）。`isSectMap(type?)` 一处判断 |
| 不参与 | `getAvailableMaps()` 过滤宗门（世界地图 10 节点）；`dailyQuest visit_map` 不选它；`onMapVisit` 首访奖励不给它（出生地没有「首访」）；`createEnemyDistribution` 宗门短路返回全空（`generateMiniMap` / `refreshZoneIfEmpty` 自然不刷）；`forceSpawnQuestBoss` 宗门里提示去野外 |
| 传送点 | `waypoints` 永远含 `'sect'`（`SaveMigration.normalizePlayerInventory` 和 `game._normalizePlayerInventory` 幂等补齐，宗门排最前）；`teleportToWaypoint('sect')` 永远成功 |
| HUD | 只切 `body.in-sect`，显隐全在 CSS：宗门里 `#return-sect-btn` / `#refresh-enemy-btn` / `#spawn-quest-boss-btn` 隐藏、`game.js::_syncSectHud` 给 `#enemy-attack-btn` 加 `.hidden`；野外反之。右上角 🏠 `#return-sect-btn`（`hud-icon-btn`，`position: relative` 承载 badge）= 回宗门，`bindEvent` 一次；里面挂任务红点 `#sect-badge`（见上「红点」行） |
| 悬浮层 | `#sect-feature-layer`（`absolute inset-0 z-10 pointer-events-none`，和 `map-canvas` 同一原点）；`qmap.js::_qmapBuildSectLayer` 建场景时按 features 建 `<button class="q-sect-node q-sect-node-{kind}" data-feature>`（纸片圆标 + 名字贴，`.q-*` 词汇）+ 顶部说明纸贴 `.q-sect-banner`；野外清空 + `hidden`。**v2.23 起圆标里是建筑图**：feature 有 `image`（`game-metadata.js` 10 个都登记了 `sect-{id}-cut.webp`，v2.27 全部出图，404 自动回 FA）→ `<img class="q-sect-node-img">` + 按钮 `.q-sect-node-has-img`（圆钮去底色去描边，`::after` 椭圆投影贴在建筑脚下，走近青环照旧），`data-fa` + `onerror` 回退该 feature 的 FA `icon`（图 404 / 老存档）。**v2.26 建筑尺寸跟角色**：`_qmapSyncSectLayer` 每帧算 `segH × heroH.near × camScale`（角色在可行走带上的屏幕高，1280×800 下 ≈ 181px）× 1.1 写到层的 CSS 变量 `--sect-node-h`（≈ 200px；之前 CSS 写死 56px——那是 FA 图标尺寸，建筑只有角色 1/3 高，玩家 report），只在值变了才写；窗口变大建筑跟着大。名字贴 13px、投影按比例放大。`_qmapSyncSectLayer` 每帧把逻辑 x 换算成层内坐标（`mapper.toPx` → `mapLayer` 变换 → canvas client 缩放，和 `_qmapEnemyCardAnchor` 同一套）+ 走近（`|dx| ≤ nearRange`，v2.27 起 8）加 `.q-sect-node-near`（放大 1.18 + 青环）。**v2.27 挡人半透明**（玩家 report「人在宗门走动会被建筑遮住」）：层永远在 canvas 之上，玩家走到建筑同一列就被整个盖掉；建筑 200 + 玩家 181 比 438px 的行走带还高，「建筑抬到后缘」排不开（试过：压背景主殿、余量 11px）→ 同一帧里判「x 上和建筑盒重叠（半宽 + 玩家半身）+ 玩家头顶在建筑脚线之上」加 `.q-sect-node-behind`（建筑 `opacity 0.38`、名字贴 0.55、0.15s 过渡），走近高亮照旧叠加——「进屋时屋顶变透明」的常规做法。`nearRange` 8 ≈ 半宽 + 半身（127px），不会出现「不高亮但半透明」。点击 → `game._interactSectFeature(id)`；`pointer-events: auto` 只开在按钮上，不挡地图拖动 / 点怪。间距 18 单位 ≈ 285px > 建筑宽 200，相邻不叠；1280 宽一屏看到 5 个（任务榜 → 灵兽园），其余走出去看 |
| 美术 | `qart.js::MAP_ART.sect` = 自己的三段 `map-sect-1/2/3.webp`（v2.22 接入，2720×1536 → 2048×1152）；接缝 v2.22–v2.36 靠 `seam.fog: 1.4` 雾带盖中段两侧前景山石硬切，**v2.37 起雾带删除**，由 `seam_fix.py` 资产侧处理（去暗角 + alpha 交叉淡化）；世界地图底图 `world-map.webp`（v2.25，左下角宗门建筑群正好承接宗门节点） |

- 世界地图面板在传送成功后自动关闭（`travelToMap` 成功路径里 `#temp-map-modal.remove()`；失败时留着让玩家换目标）；从宗门打开时图例文案改为「传送门出发：全部免费」（入口 = 右边界蓝色光门，点门 `showMapSelectionPanel()`，面板按 `isSectMap()` 自带 `fromSect`）。**锁定节点写明条件**（2026-12-19）：🔒名字 + 圆下方金色胶囊小字 `.map-node-abs.locked .req`「需炼气期」（文案来自 `game.getMapUnlockHint`，顶栏 `${name}期` 同款），境界够了小字消失、节点变蓝可点。**已解锁 pin 标传送价**（2026-12-23 灵石计价）：`.pin-req.pin-cost` 金色「N 灵石」（`getTeleportCost` 实时算）/ `.pin-cost-free` 淡青「免费」（宗门 / 当前图 / 宗门出发）
- 契约：`tests/regression/sectMap.test.js`（24 用例：metadata 形状 / `travelToMap` 四条路径真实方法 / `getAvailableMaps` / onclick 带 `fromSect` / `getSpawnX` / `createEnemyDistribution` / `forceSpawnQuestBoss` / `dailyQuest` / `MAP_ART.sect` / `index.html` 层 + 按钮 + CSS）；实机 `sect-check.mjs` 19/19（**2026-12-19 基线，传送阵退役 / 光门接入后未复跑**；流程里的「走到传送阵只亮它」对应 DOM 节点已删，现为点右边界光门开世界地图）
- **老存档**：`currentBackgroundIndex` 是数字下标，山峰 0 → 1、海滩 1 → 2……测试阶段直接改存档文件（用户决定，不写迁移代码）

### 关键事件纸贴（v2.3，L2 ④：`src/ui/Toast.js`）

战斗日志不再常驻后，升级 / 掉落 / 突破这些「值得高兴一下」的反馈只剩这一个出口。业务代码零改动 —— Toast 订阅 `eventManager` 上**已有**的事件：

| 事件 | 图标 | 标题 | 副标题 | 色调 |
|---|---|---|---|---|
| `player:levelup` | ⭐ | 升级 | `Lv.N · 武者中期`（境界 + 阶段名从 `metadata.realmConfig` 取） | gold |
| `player:breakthrough` | 🔥 | 突破 | `炼气中期` | purple |
| `equipment:drop` | 🎁 | 装备名 | 获得装备（边框按品质 `border-quality-*`；没带装备不弹） | spirit |
| `skill:upgrade` | ✨ | 技能升级 | 技能树名（`metadata.realmSkills`） | spirit |
| `dungeon:complete` | 🏆 | 副本通关 | 副本名（`metadata.resourceDungeons`） | gold |
| `recharge:success` | 💎 | 充值成功 | `仙玉 总额 · VIP N` | gold |

- `quest:complete` **不弹**：主线完成已有带奖励明细的专属弹窗（`#quest-complete-popup`），再弹 toast 是重复提示
- 容器 `#toast-layer`：`fixed` 顶部居中（`top: var(--hud-top) + 10px`，`z-[70]`），`pointer-events-none` 不挡点击；`flex-col` 纵向堆叠
- 单条 `.toast`：纸白胶囊（`#FDF1DC` + 2px 墨描边 + 4px 硬阴影，`rounded 18px`）+ 圆形图标圈（色调底）+ 标题 / 副标题
- 时序：进入 `translate: 0 -18px → 0`（弹性 `cubic-bezier(.34,1.56,.64,1)`，用 `translate` 属性不占 `transform`）→ 停留 2.6s → `toast-out` 上飘淡出 0.4s → 移除
- 最多 3 条同屏，第 4 条进来时最旧的立刻移除（计时器一并清掉）；战斗逐击事件（`battle:damage` / `attack` / `skill`）**不在白名单**（会刷屏）
- `UIManager.init` 挂载（`window.Toast` 存在时），`destroy` 一并销毁；规则表 `Toast.RULES`，`render(payload, game) → model | null`
- 注意：`EventManager` 回调收到的是包装后的 `event`（`{ name, data, … }`），payload 在 `event.data`

### 顶部随身按钮与敌人身旁攻击按钮（v2.36：移除 `#hud-dock`，地图铺满）

- **形态**：原右下竖排 dock 整体删除（`#hud-dock` / `.dock-btn` / `--hud-dock` / `.attack-ready-off` 全部移除），`#game-area-container` `bottom: 0` 地图从状态条铺满到窗口底；战斗日志入口 `#battle-log-fab` 贴底 `bottom: 8px`
- **顶部随身按钮**：`.hud-top-actions`（`display: flex; gap: 4px; flex-shrink: 0`）放在资源胶囊和战力之间，4 个 `.hud-top-btn`（纸白 + 墨描边 + 2px 硬阴影，30px 高，图标 13px 语义色 + 11px 文字）：背包 `#open-inventory-btn` / 技能 `#skill-tree-btn` / 灵兽 `#pet-manage-btn` / 自动 `#auto-battle-btn`。窄屏 `@media (max-width: 1279px)` 收起文字只留 30px 图标；≤ 1150px 收起玩家名 / 境界等级，≤ 820px 收起突破石 / 仙玉胶囊和血灵数字，≤ 720px 收起灵草 / 玄铁并缩到 28×28，≤ 520px 收起境界阶段并缩窄血 / 灵条，≤ 400px 再收起灵石胶囊和境界徽章——逐级保证状态条不横向溢出
- **自动按钮**：点击只打开自动战斗设置弹窗（开关在弹窗里）；开启时 `.auto-on` 绿底 + ⏸ 自动中
- **图标接入（B9）**：沿用 `qart.js::DOCK_ART`（key = 顶部按钮 id，出一张登记一张）+ `dockUrl(btnId)`；`game.js::_applyDockArt`（init 调）对 `.hud-top-btn` 登记一张注入一张 `<img class="dock-icon-img">`（22px `object-contain`），CSS `.hud-top-btn:has(.dock-icon-img) i.fa / > span { visibility: hidden }`；图 404 img 自删 → FA 回来。`updateAutoBattleDockButton` 只改 `<i>` / `<span>` 后再调 `_applyDockArt`，不会抹掉 img（沿用 v2.27 修复）
- **敌人身旁双剑攻击按钮 `#enemy-attack-btn`**：`position: fixed; z-index: 40; 40×40 圆形红色渐变 + 2px 墨描边`，内部两个 `.fa-khanda`（18px）旋转 ±45° 交叉（`.sword-l` / `.sword-r` 往复摆动）+ 整体呼吸脉冲 `enemy-attack-pulse`；默认 `.hidden`；`map.js::_focusEnemyOnMap` 绑 `_attackTarget`，`clearEnemyInfo` 加回 `.hidden` 并解绑；`_positionEnemyAttackButton` 每帧按攻击距离决定显隐，可见时按 `qmap.js::_qmapEnemyAttackAnchor` 的屏幕坐标（立绘右侧、胸口高度）摆放，钳进视口 24px 边距、顶部让开 44px 状态条；`animateMapScene` 每帧调它。装在 `#game-area-container` 内，z 低于 `#battle-modal`（100）
- 契约：`tests/regression/sectGate.test.js`（顶部 4 按钮 + 无 dock + 地图铺底 + 攻击按钮悬浮动画 + 窄屏只留图标）、`tests/regression/artSlots.test.js`（顶部按钮图标注入）、`tests/regression/hudOverlayContract.test.js`（日志入口左下贴底）、`tests/map/map.test.js`（攻击按钮显示 / 隐藏 / 定位且钳位）、`tests/map/qmap.test.js`（锚点）

### 统一弹窗外壳

所有 `fixed inset-0 bg-ink/40` 遮罩的第一层子元素由 CSS 选择器 `.fixed.inset-0 > div:first-child` 统一为：纯白底 + 2px 墨描边 + `20px` 圆角 + 硬阴影（`#battle-modal` 是全屏纸底，排除；`#story-overlay` 是全屏场景底 `.q-story-stage`，自身排除，它的首子元素「章节横匾」用 `:not(#story-chapter-title)` 排除——横匾自己的 `.q-story-title` 是金褐描边 + 3px 硬阴影的胶囊，和卡片规则不同）。

### 面板内部共享件（v2.4，L3）

面板内部不再各写一套 Tailwind 渐变 / 半透明，统一用下面这组「纸贴」词汇（`index.html` 里 `.q-*` 普通类，可用 Tailwind 微调尺寸）：

| 类 | 用途 | 规格 |
|---|---|---|
| `.q-card` | 内容卡（白） | `#FFFFFF` + 2px 墨描边 + `16px` 圆角 + `0 3px 0 0` 墨硬阴影 |
| `.q-inset` | 凹陷层（纸黄）——卡片里的分区 / 属性格 | `#FDF1DC` + 2px 墨 12% 描边，无阴影；可叠在 `.q-card` 上 |
| `.q-h3` | 区块小标题 | 13px / 700 + 图标 13px，间距 6px |
| `.q-close` | 关闭圆钮 | 34px 圆 + 墨描边 + 硬阴影；hover 粉底红 × |
| `.q-btn` | 按钮 | 纸白 + 墨描边 + 硬阴影；hover 上浮 2px、按下沉 2px；`:disabled` 灰化 55% |
| `.q-btn-gold` / `.q-btn-primary` | 主按钮（金底 / 青底） | **都是墨字**（`#F6B73C` 上白字 1.8:1、`#2FB5B0` 上白字 2.5:1 都不可读；墨字 7.7:1 / 5.3:1） |
| `.q-stat` / `.q-stat-label` / `.q-stat-value` | 属性格 | 凹陷层 + 语义色 12px 粗体标签 + 墨色 15px 数值（`tabular-nums`） |
| `.q-power` | 总战力条 | 金底墨字，24px |
| `.q-slot` / `.q-slot.selected` | 装备槽（方形） | 白底 + 图标 + 11px 标签；描边色由 `equipment.updateSingleEquipmentSlot` 按品质**内联**写入；选中态用 `box-shadow` 金环（class 盖不过内联 border）；右上角境界角标 `.q-realm-badge`（v2.41） |
| `.q-tab` / `.q-tab.active` | 页签（背包主 Tab / 类型 Tab） | 纸白 + 淡墨描边；选中 = 青底墨字 + 墨描边。**JS 只切 `.active`**，不再 toggle 渐变 class |
| `.q-btn-sm` / `.q-btn-danger` | 小按钮 / 危险按钮 | 小号 13px 2px 硬阴影；危险 = 红字红描边红硬阴影（hover 粉底） |
| `.q-item` / `.q-item-icon` / `.q-item-name` / `.q-item-img` | 背包物品格 | 方形纸白卡 + 18px 图标 + 10px 墨字名；品质描边由 JS 加 `border-*-400` class（Tailwind 工具类优先级高于 `.q-item`）；格内右上角境界角标 `.q-realm-badge`（v2.41） |
| `.q-realm-badge` / `.q-realm-{0..5}` | 装备**境界**角标（v2.41；背包格子 / 装备栏 / 获得弹窗 / 操作菜单共用） | 16px 圆角小方块 + 墨描边 + 硬阴影，白字 10px 粗体，文案 `武 / 炼 / 筑 / 丹 / 婴 / 神`（`realmConfig[].short`）；底色按境界递进 `#6B7A8C` 石青 → `#2E8B8B` 青 → `#2F8F5B` 绿 → `#D9822B` 丹橙 → `#7A4FB8` 紫 → `#B8231D` 赤金；默认骑在格子外角（`top/right: -5px`），`.q-item > .q-realm-badge` 因 `overflow: hidden` 改贴格内（`2px`）。**和品质色是两个维度**：境界 = 实底小方块，品质 = 描边 + 字色。文案 + class 只由 `equipment.getRealmBadge(item)` 给，DOM 只由 `renderRealmBadge(container, item)` 碰（`:scope > .q-realm-badge` 建 / 改 / 删） |
| `.q-tip` / `.q-tip-name` / `.q-tip-row` / `.q-tip-desc` | 物品悬停卡（JS 建节点、定位置） | 纸白 + 墨描边 + 硬阴影，`max-width 240px`；名字 13px 品质色 |
| `.q-tip-card` / `.q-tip-card.below` | 敌人详情卡 `#enemy-hover-card`（v2.18，贴怪头顶） | 同一套纸贴外观（纸白 / 墨描边 2px / 12px 圆角 / 硬阴影 3px）；`fixed` + `pointer-events: none`；`::before` 尖角朝下，水平位置 `--q-tip-x`（JS 写）；`.below` 尖角翻到下沿朝上 |
| `.q-threat` / `.q-threat-{easy,even,hard,elite,boss}` | 敌人详情卡的强弱判定胶囊 | 同色淡底 + 深字：速杀绿 `#E3F4EA / #177A52`、势均黄 `#FFF3D6 / #8A5A0B`、危险红 `#FDECEA / #C5281D`、慎重黄 + 金内描边、BOSS 紫 `#F1E9FB / #6D28D9` |
| `.q-tip-drops` | 敌人详情卡的掉落行 | `flex-wrap` 间距 4px；内部 `.q-tag.q-rarity-*` 缩小到 11px / `padding 1px 7px` |
| `.q-craft-slot` / `.q-craft-slot.drag-over` / `.q-craft-result` / `.q-craft-item` | 合成槽 | 64px 圆 + 虚线描边；拖入 = 青实线 + 浅青底 + 放大；结果槽实线墨描边；失败 `q-shake` 抖动 |
| `.q-menu-item` / `.q-menu-item-danger` | 右键 / 操作菜单项（`#context-menu`，纸贴 `.q-card`） | 13px 墨字 + 图标；hover 纸黄；危险项红字 hover 粉底 |
| `.q-skill-node` / `-locked` / `-upgradeable` / `.q-skill-disc` / `.q-skill-lv` / `.q-skill-up` | 技能树节点 | 84px 纸贴圆盘（3px 墨描边 + 4px 硬阴影）+ 32px 类型图标 + 12px 名字 + 青底等级胶囊；锁定 = 纸黄底淡墨锁 + 白底等级；可升级 = 金色外环 + 右上角金角标（`q-bob` 浮动） |
| `.q-skill-board` / `.q-skill-hub` / `.q-skill-link-*` | 技能树画板 | 淡墨点阵纸面 + 中心金色太极枢纽 + 四向 3px 虚线（位置与 `generateSkillNodes` 的百分比一致：上 16 / 下 84 / 左 22 / 右 78） |
| `.q-tag` / `.q-tag-{red,blue,green,yellow,purple,orange,ink}` | 小属性标签（技能详情 / 任务奖励 / 通用） | 999px 胶囊，淡色底 + 语义深字（`#FDECEA`/`#C5281D` …） |
| `.q-progress` / `>-fill` / `>-done` / `>-streak` | 进度条（任务目标 / 每日 / 好感度 / 连续天数） | 10px 纸黄槽 + 2px 墨描边；填充青 / 绿 / 橙；**进度走 CSS 变量 `style="--w: 40%"`**，不再写内联 `width` |
| `.q-check` / `.q-check-done` | 目标勾选圆点 | 20px 空心墨圈 → 完成绿底 + 勾 |
| `.q-list-row` / `.q-list-row-locked` | 可点列表行（剧情回顾 / 外传） | 纸白圆角行，hover 纸黄 + 墨描边；锁定行 60% 不透明 + 不可点 |
| `.q-card-pop` | 弹出小卡（奖励 / 任务完成 / 突破提示） | `.q-card` + `q-pop` 入场弹跳 |
| `.q-aff-{1..5}` | 好感度等级色 | 陌生淡墨 → 相识绿 → 信任金褐 → 挚友橙 → 生死之交红（`affinitySystem.getTier` 返回 class 名） |
| `.q-shop-item` / `.q-shop-icon(-heal/-energy/-attack/-defense/-speed/-luck/-box)` / `.q-shop-price` / `.q-buy(-disabled)` / `.q-shop-broke` | 商店商品卡（`game.renderShop` 生成） | 纸贴卡 + 48px 纸黄圆盘 + FA 语义色图标（心红 / 电紫 / 火橙 / 盾金 / 风青 / 三叶草绿 / 箱墨）+ 金底价格胶囊；买不起 = 淡按钮 + 红字「灵石不足」 |
| `.q-dungeon-card` / `.q-dungeon-icon(-spirit_stones/-herbs/-iron/-exp)` / `.q-diff(-easy/-medium/-hard/-locked/-lv)` / `.q-sweep(-locked)` | 副本卡片（`game.createDungeonCard` 生成） | 纸贴卡 + 语义色圆盘（按 `dungeon.type`）；难度按钮「淡底 + 语义深字」（绿 / 金褐 / 红）+ 右侧次数 + 下方解锁要求；锁定 / 次数用完 = 纸黄淡墨；扫荡紫淡底 |
| `.q-alert(-info/-warning/-error/-success)` | 通用提示框图标圆盘（`showAlertModal` 切语义 class） | 40px 圆盘，四色淡底 + 深字（青 / 金褐 / 红 / 绿） |
| `.q-list-row-flex` / `.q-list-num` | 通用选择框选项行 | `.q-list-row` 的横排修饰 + 28px 序号圆盘 |
| `.q-input` / `.q-msg-ok` / `.q-msg-err` | 输入框（卡密）/ 结果消息 | 纸白凹陷输入框，聚焦青环；消息绿 / 红深字 |
| `.q-shop-icon-(box/purple/gold/rainbow/breakthrough/exp/reforge/fusion/pet)` | 仙玉商店图标语义色 | 复用 `.q-shop-icon`，按商品 `type` / 宝箱品质。**v2.23 起只做兜底**：`JadeShop.SHOP_ITEMS[].image`（14 件全登记 `shop-{key}-cut.webp`）有值 → `<img class="q-shop-icon-img">`（和灵石商店药水同一套 class，48px 圆盘内 `object-fit: contain`），`data-fa` + `onerror` 回退语义色 FA；灵石商店药水 / 白装宝箱也是 `item.image` 这套（白装宝箱图已在磁盘，等 `potionArt → itemArt` 改造） |
| `.q-pet-preview` / `.q-pet-preview-label` | 灵兽面板预览舞台 + 标签胶囊 | 淡青绿渐变舞台（托粗描边平涂立绘）+ 墨描边；标签白底胶囊（position 在 CSS 里） |
| `.q-pet-card(-active/-selected)` / `.q-pet-name` | 灵兽卡片（`petSystem.renderPetManagementPanel` 生成） | 纸白卡；出战 = 淡绿底 + 绿描边 + 绿底阴影；预览选中 = 青色光环；名字墨字（出战绿） |
| `.q-pet-q0..3` | 灵兽品质徽章 | 凡品灰蓝 / 灵品紫 / 仙品金褐 / 神品红——淡底 + 同色描边 + 深字（替代内联 `background:${color}22; color:${color}`） |
| `.q-pet-stat` | 灵兽属性胶囊 | 纸黄淡底 + FA 图标 + 墨字数值 |
| `.q-cg-group(-done)` / `.q-cg-title` / `.q-cg-grid(-4)` / `.q-cg-cell(.q-cg-on)` / `.q-cg-icon` / `.q-cg-sub(-name)` | 图鉴分组卡 / 格子 / 装备槽位子卡（`collectionPanel.js` 生成） | 纸白分组卡（全解锁 = 绿描边 + 绿底阴影）；格子纸黄淡墨（未解锁 = 灰图标 + 灰字）/ 淡绿 + 绿字（已解锁）；敌人种类用 FA user / star / crown 区分普通 / 精英 / Boss |
| `.q-rarity-{white,blue,purple,gold,rainbow}` / `.q-tab.active.q-rarity-*` / `.q-progress > .q-rarity-fill` / `.q-tag.q-rarity-*` | 装备品质语义色（CSS 变量 `--qc` / `--qb`） | 品质子 tab 选中 = 品质淡底 + 品质描边 + 品质深字；进度条同色；标签形态（敌人悬停卡掉率）字 `--qc` / 底 `--qb` / 描边 `--qc`，彩虹 = 渐变描边（`padding-box` + `border-box` 双背景，保留胶囊圆角）。**白 = 冷灰白系** `#5F6B7A / #EEF1F4`（暖纸底上靠冷灰和蓝紫金彩区分） |
| `.quality-white` / `.border-quality-white` | 白装文字 / 描边（`equipment.getEquipmentColor('white')` 返回的 class） | `#5F6B7A` / `#C9BAB2`，与 `.q-rarity-white` / `.q-pet-q0` 同源；全站品质色只经 `getEquipmentColor()` 一个入口 |
| `.q-collapse` / `.q-collapse-summary` / `.q-collapse-arrow` | 可折叠说明（原生 `<details>`，无 JS） | 纸黄卡一行标题 + 箭头，展开后箭头翻转 |
| `.q-tip-fixed` | 属性明细 tooltip（`bindCustomTooltip`：`fixed` + `style.left/top` 定位） | 复用 `.q-tip` 外观（纸白 + 墨描边 + 硬阴影），只改定位 |
| `.q-msg-ok` / `.q-msg-warn` / `.q-msg-err` | 一行结果提示文字（确认框 / 装备对比弹窗） | 绿 `#177A52` / 金褐 `#8A5A0B` / 红 `#C5281D` 加粗，配 FA 图标 |
| `.q-story-stage` / `.q-story-title` / `.q-story-speaker` / `.q-story-box` / `.q-story-choices` / `.q-story-choice` / `.q-story-hint` / `.q-story-portrait` | 剧情覆盖层 galgame 纸贴 | 场景底 = 纸黄四层渐变 + `::after` 地面带；横匾 = 纸白胶囊 + 金褐描边 + 3px 硬阴影；名牌 = 纸黄 + `::before` FA `message`；文本框 = 纸白 + 墨描边 + 4px 硬阴影；选项 = 纸白按钮（hover 纸黄抬起 1px / 按下 2px）；继续提示 = FA 角标上下浮动；立绘无框 + 底部渐隐 |

**可读性 token**（`tailwind.config.theme.extend.colors`）：`gold` / `primary` / `accent` / `spirit` 改为对象形式 `{ DEFAULT, ink, … }`——`DEFAULT` 保持原值给底色 / 图标 / 描边（`bg-gold` `border-gold` `from-gold-dark to-gold` 全部不变），**文字一律用 `*-ink` 档**：`gold-ink #8A5A0B`（白 5.7 / 纸黄 5.2）、`primary-ink` / `accent-ink #15736E`（白 5.7 / 纸黄 5.1）、`spirit-ink #5B4BC4`（白 6.3 / 纸黄 5.7）。规则：面板 HTML 里不出现 `text-gold` / `text-accent` / `text-primary` / `text-spirit`（无 `-ink` 后缀，`<i>` 图标除外）和 `text-light/NN`（NN < 70）。

**图标只用本地 Font Awesome Free 里有的**（`tests/regression/fontAwesomeIcons.test.js` 锁住）：`fa-sword` / `fa-backpack` / `fa-bat` / `fa-wolf-pack` / `fa-tree-alt` 都是 Pro 图标，本地没有，写上去不会报错只会静默空白。武器图标统一用 `fa-khanda`，背包用 `fa-box-open`。

**悬停提示只由 CSS 负责**：`[data-tooltip]::after` 纸白提示（L1）是唯一出口；`game.js::initTooltips` 退化为只清历史残留（旧实现用 JS 再画一个深灰 `.custom-tooltip`，和 CSS 的叠成双重提示，且动态创建的按钮从未有过 JS tooltip）。

### 角色面板（`#character-modal`，v2.4 重排）

```
┌──────────────────────────────────────────────────────────────┐
│ 👤 人物详情                                               ◎× │
│ ┌──────────┐  基础属性                                        │
│ │          │  [生命 ███████ 100/100] [灵力 ███████ 100/100]   │
│ │  立绘    │  [攻击 10] [防御 5] [速度 10] [幸运 2]            │
│ │ 3:4 相框 │  [暴击 5%] [命中 95%] [闪避 0%] [韧性 0%]        │
│ │          │  [暴伤 0] [ 总战力 ██████ 68 ]                    │
│ └──────────┘  装备栏 [头盔][武器][护甲][灵宝][下裳][靴子][法器][护符] │
│ 武者期·初期 1阶 Lv.1    [精炼*] [背包 (3)] 武器·背包 2 件   [卸下] │
│ ▬▬▬▬▬ 88/100 [图] 装备 青钢剑 +3 材料 │ [精炼装备] [刷新属性]   │
│                （背包页：身上：青钢剑 战力 68 / ▸ 新剑 +2 ⚡120▲ [装备][分解]）
│ [境界突破] [自动装备] [背包]                                      │
│ 拥有资源 灵石/灵草/玄铁/突破石                                 │
└──────────────────────────────────────────────────────────────┘
```

- 外壳 `w-[960px] max-w-[96vw] max-h-[92vh]`；左列固定 280px，右列 `flex-1`。1280×800 下外壳 960×691，**全部内容一屏可见，无需滚动**（旧三列布局装备栏被截断）
- 立绘：`.q-card` 相框（`aspect-[3/4]`，`bg-paper-2`），**境界信息放相框下方的纸条里**，不再用 `absolute bottom-0` 渐变叠在图上（旧 `from-dark/90` 在 L1 的 `dark = 纸底` 语义下实际是一层白雾，盖住立绘下 1/4 且金字不可读）
- 境界名 `text-gold-ink` 16px/700；阶 / 等级 12px 墨；经验条 `bg-primary` + `tabular-nums`
- **等级 = 总等级（v2.29）**：`#level-modal` 写 `game.getLevelDisplay().total`，三阶 6/10 显示「3阶 · Lv.26」而不是阶段内的「Lv.6」；突破需求行 `#breakthrough-requirement-modal`「需要达到 Lv.30（初期 10/10）才能突破」= 总等级门槛 + 阶段内进度。旧版直接拿 `realm.currentLevel` 显示，和怪物名字牌的 `Lv.26` 对不上（见「顶部状态条」和 `docs/systems/balance.md`「境界 · 阶段 · 等级」）
- 属性格 4 列网格（生命 / 灵力各跨 2 列）；标签语义色（`red-400` `blue-400` `cyan-400` …——L1 翻转后的深档）；百分号小字 `text-ink-soft`；总战力 `.q-power` 跨 3 列
- 装备栏 8 格一行 `.q-slot`，带中文小标签（空槽也看得出是什么位置）；点击 → 选中 + `.selected` 金环 + 精炼区 / **背包页列表**跟着切部位，双击卸下（也有「卸下」按钮，v2.42）
- **「精炼 / 背包」页签（v2.42）**：页签行 = `[精炼*] [背包 (N)]` + 右侧 `部位 · 背包 N 件` 小字 + **`[卸下]`**（放这里是因为两个页都要能卸——停在背包页时看不到精炼页里的按钮）。精炼页 = 原内容（大图 / 名字 / 材料 / 属性 / 两个按钮）。背包页 `#equip-tab-bag`：顶部「身上：X · 战力 N」基准 + 当前部位背包装备列表 `#equip-bag-list`（`game.getEquipBagItems` 按 `calculateEquipmentCombatPower` 降序；每行品质色名 / 行内境界标 `.q-realm-inline` / `+精炼` / `⚡战力`，**严格大于身上才 ▲ + `ring-success/60`**；`[装备]` → `es.equip(item)` 旧装自动回包、`[分解]` → `showDisassembleModal(…, { after: 刷列表 })`）；空态卡 `#equip-bag-empty`。「背包 (N)」= 背包里非消耗品总数。`openCharacterModal` 恢复上次停在的页（默认精炼）；`equipment.refreshAfterEquipmentChange` 停在背包页时跟刷
- 精炼区横向：92px 装备图 ｜ 装备名（品质色）/ **境界**（`gold-ink`；v2.41 起「等级」改「境界」，文案来自 `getRealmName(item)`——`realmName` 快照 → `realmConfig` → `Lv.N` 兜底）/ 材料 / 属性明细 ｜ 说明 + 两个按钮（`data-tooltip` 代替旧的 `group-hover` 自定义浮层）。**精炼加成（2026-12-21）= 基础属性 × 10% / 级**（和按钮文案「基础属性 +10%/级」一致；比例属性不取整、整数属性 `max(N, floor(base × N × 0.1))`——旧固定 `0.005 × N` 对 0.1 的基础值等于 +50%/级，小基础值被过度放大），出口统一 `EquipmentSystem.refineBonus(stat, base, level)` + `formatRefineBonus`
- 操作按钮三列 `[境界突破] [自动装备] [背包]`（v2.42：加「背包」= `showInventory()` 看全部部位 / 消耗品 / 合成）；装备栏上方提示 `text-xs`「点击槽位 → 下方看精炼 / 背包同部位」
- 所有 id 与旧版一致（`game.js::updateCharacterModal` / `equipment.js::updateRefineInfoModal` / `updateCharacterEquipmentDisplayModal` 按 id 定位，零改动）；契约由 `tests/regression/characterPanelContract.test.js` 锁住（v2.42 加页签 / 列表 / 卸下 / 背包入口契约）

### 背包面板（`#inventory-modal`，v2.5 重排）

```
┌────────────────────────────────────────────────────────────────────────┐
│ 🎒 背包  8/400                                                      ◎× │
│ ┌──────────────────────────────────────────┐  ┌─ 合成装备 三件同品质→一件 ─┐│
│ │ [█ 装备 (选中)] [  消耗品  ]              │  │ [+ 一键添加] [✨ 一键合成]    ││
│ │ [全部*][武器][头盔][护甲][灵宝][下裳][靴子]…│  │        (拖放装备)          ││
│ │ ┌───┐┌───┐┌───┐┌───┐┌───┐┌───┐┌───┐┌───┐  │  │  (拖放)  (结果)  (拖放)     ││
│ │ │剑 ││剑+││盔 ││靴 ││镜 ││玉 ││符 ││锁 │  │  │        (拖放装备)          ││
│ │ └───┘└───┘└───┘└───┘└───┘└───┘└───┘└───┘  │  │  ┌ 合成成功率 ───────┐     ││
│ │      ‹  第 1 页 / 共 1 页  ›              │  │  │       0%          │     ││
│ │  👆 点击装备 → 装备/分解/丢弃（菜单顶部有对比）│  │  └──────────────────┘     ││
│ └──────────────────────────────────────────┘  │  ☐ 使用合成石   拥有: 0     ││
│                                               │  [🔄 清空] [✓ 合成(禁用)]   ││
│                                               └──────────────────────────┘│
└────────────────────────────────────────────────────────────────────────┘
```

- 外壳 `max-w-6xl max-h-[88vh]`；左 `flex-1`（Tab + 类型 Tab + 10 列格子网格 + 分页），右 320px `.q-card` 合成区。1280×800 下 1152×645，`overflow: 0`
- 容量 `8/400` 放标题旁（`#inventory-capacity`），当前数墨色、≥70% 黄、≥90% 红
- **Tab 选中态只切 `.active`**：旧 JS 对两个主 Tab / 九个类型 Tab toggle 五六个渐变 + 文字色 class（`bg-gradient-to-r from-primary/20 to-accent/10 text-primary border-primary/30` ↔ `text-light/60`），纸底上 2.5:1 且 JS 与样式耦合；现在 CSS 一处定义
- 物品格 `.q-item`（`game.js::createItemElement` 只写 `className = 'q-item <品质 border class>'` + 内容）；名字从 8px 品质色改成 10px 墨色（品质靠描边）；装备格右上角境界角标 `武/炼/筑/丹/婴/神`（`.q-realm-badge`，v2.41——玩家「怎么知道现在是什么阶段的装备」；装备模板名前缀是境界 × 品质交叉的，「青铜」在武者是彩装、在炼气是白装，光看名字判断不出境界）
- **物品 tooltip** 改 `.q-tip`（纸白 + 墨描边），JS 只定位置；行文案 `text-light/60/70` → 墨色三级；装备行「等级」→「境界」（v2.41）
- 合成槽 `.q-craft-slot`：拖入高亮从 `border-accent` class 改为 `.drag-over`；槽内装备 / 结果 `.q-craft-item`（图标 + 品质色名字），失败 `q-shake` 抖动。成功率文案实时读 `EquipmentSystem.craftSuccessRate(rarity, level)`（2026-12-21 起 品质 × 境界二维：`CRAFT_RATES` 白/蓝 100×0.88、紫 90×0.88、金 → 彩 40×0.75；预览和结算同表；合成石 +20% 固定；标题旁小字「境界越高成功率越低」）
- **死 UI 已删**：旧 `#item-details`（物品详情 + 使用/分解/丢弃/取消 4 按钮）从未被任何 JS 引用，一直 `hidden`——左键点击装备格的真实交互是弹 `#context-menu` 操作菜单；现在底部有一行操作提示
- 右键菜单 `#context-menu` 改 `.q-card` 纸贴 + `.q-menu-item`；**修 bug**：旧实现先量 `offsetWidth` 再 `remove('hidden')`，`display:none` 时尺寸为 0 → 边界检查永远通过，靠视口边缘时菜单被裁
- **右键菜单对比行（v2.42）**：第一项「使用/装备」→「装备」（`#context-use-label`；装备不该叫「使用」）；顶部 `#context-compare` 两行「身上：X 战力 N / 这件：Y 战力 M ▲」（身上空 → 「该部位未装备」；▲ = `newPower > curPower`，和获得弹窗 / 人物面板背包页同一个 `calculateEquipmentCombatPower`——以前右键没有任何对比，玩家不知道换了是变强还是变弱）；关菜单时一起隐藏（`context-use` / 分解 / 丢弃 / 点空白四处）。`context-use` 走 `equipItem` → `EquipmentSystem.equip` 唯一入口（删掉以前先 `inventory.splice` 再装备的冗余）
- 分解弹窗 `#disassemble-modal` 按钮改 `.q-btn` / `.q-btn-danger`（旧 `bg-paper-2 text-white` 纸黄底白字 1.1:1）
- 契约：`tests/regression/inventoryPanelContract.test.js`（id 契约 / tab 只切 active / JS 不拼样式 class / Q 版词汇 / 菜单先显示再量）

### 技能树面板（`#skill-tree-modal`，v2.6 重排）

```
┌──────────────────────────────────────────────────────────────────────┐
│ ✨ 技能树  修炼功法与技能                                         ◎× │
│ ★ 境界：武者境 │ ⚡ 灵力：100/100                       技能点：0    │
│ [武者境(选中)]                                                       │
│ ┌────────────────────────────────────┐ ┌─────────────────────────┐ │
│ │            (⚔) 强力打击系            │ │ (⚔) 强力打击系    Lv.2  │ │
│ │             Lv.2/4 ↻               │ │      武者境 · 攻击技能    │ │
│ │                ┊                    │ │ ┌─────────────────────┐ │ │
│ │ (❤) 耐力恢复系 ┄┄┄ (☯) ┄┄┄ (🛡) 铁布衫系 │ │ │ 全力一击，造成1.3倍伤害 │ │
│ │  Lv.0/3             Lv.1/2          │ │ └─────────────────────┘ │ │
│ │                ┊                    │ │ [伤害 1.3x] [消耗 14]      │ │
│ │            (✦) 武者直觉系            │ │ 需要后期阶段                │ │
│ │             Lv.0/2                  │ │ [ ⊘ 无法升级 ]            │ │
│ └────────────────────────────────────┘ └─────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────┘
```

- 外壳 `max-w-4xl h-[90vh]`：头部（标题）→ 境界 / 灵力 / 技能点条 → 境界 tab 行 → 左画板 `flex-1` + 右详情 320px（`bg-paper-2/60` 凹陷感）
- **节点不再用图片**：旧素材 `Images/skill-N.jpg` 是「黑底 + 金光」写实 3D 图标（右上角带水印），在纸白面板上是一个黑方块；33 张 + 1.5MB 的 `skill-tree.jpg` 背景全部不再引用。现在 `.q-skill-disc` 纸贴圆盘 + Font Awesome 类型图标（攻击 `fa-khanda` 红 / 防御 `fa-shield-halved` 金 / 恢复 `fa-heart` 绿 / 特殊 `fa-star` 紫），名字 + 等级胶囊在圆盘下
- 三态：已解锁 = 白底彩图标 + 青底等级；锁定 = 纸黄底淡墨锁 + 白底等级（`q-skill-node-locked`）；可升级 = 金色外环 + 右上角金色 ↑ 角标（`q-skill-node-upgradeable`，`q-bob` 浮动）
- 画板 `.q-skill-board` 淡墨点阵纸面；中心 `.q-skill-hub` 金色太极；四条 `.q-skill-link-*` 虚线用百分比定位（上下左右四个方向，不需要斜线）
- 境界 tab `.q-tab` + `.active`（旧 JS toggle `border-purple text-purple` ↔ `border-transparent text-light/50`）
- 详情面板：头部类型图标 `#skill-detail-icon`（`q-skill-icon-<type>` 语义色）、等级胶囊 `q-inset`、描述 `q-inset` 纸黄、属性 `.q-tag-*`（旧 `bg-red/20 text-red-200` 在纸底上是浅字）、升级按钮 `.q-btn`（旧 JS 每次 `showSkillDetail` 重写 className 为紫渐变 / `bg-dark/50` 两套，且 `textContent = '升级'` 把 `<i>` 图标抹掉——现在 `innerHTML` 文案 + 图标一起写）
- 文字色：境界 `gold-ink`、灵力 / 消耗 `spirit-ink`（新增 `#5B4BC4`）、技能点 `accent-ink`
- 契约：`tests/regression/skillTreePanelContract.test.js`（id 契约 / tab 只切 active / 节点不引用图片素材 / 升级按钮不重写样式字符串 / Q 版词汇）；`tests/regression/fontAwesomeIcons.test.js`（全源码 `fa-*` 必须在本地 FA Free 里存在）

### 任务面板（`#main-quest-modal`，v2.7 重排）

```
┌──────────────────────────────────────────────────────────────┐
│ 📖 任务  主线 · 剧情 · 每日                                ◎× │
│ [当前任务(选中)] [剧情回顾] [外传故事] [人物关系] [每日任务]    │
│ ┌──────────────────────────────────────────────────────────┐ │
│ │ 第1卷 · 武者之路                              （primary-ink）│ │
│ │ 武者初期 · 第1阶 · Lv.1/10  任务 2/2                        │ │
│ │ ┌─ q-card ────────────────────────────────────────────┐   │ │
│ │ │ 武者初期 · 妖兽讨伐                                  │   │ │
│ │ │ ◯ 击败 0/5 个怪物                                   │   │ │
│ │ │ ▓▓▓▓▓▓▓▓░░░░░░░  (q-progress · 分段：绿/青/淡墨)       │   │ │
│ │ │ [+88 经验] [+44 灵石]        (q-tag-blue / -yellow)   │   │ │
│ │ └──────────────────────────────────────────────────────┘   │ │
│ │ › 已完成任务 (1)                                             │ │
│ └──────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

- **每日任务不是独立面板**：宗门「日常」建筑（`action: 'dailyQuest'`）→ `dailyQuest.showDailyQuestPanel()` → 打开 `#main-quest-modal` 并切到「每日任务」tab（v2.25 前是 dock 的 `#daily-quest-btn`）
- 外壳 `max-w-2xl max-h-[80vh] flex-col`：头部 → 5 个 `.q-tab` → 可滚动内容区（旧壳 `bg-dark-card` + `text-gold` 标题 + `text-light/60` 关闭）
- **tab 切换统一走 `game.switchQuestTab(id)`**（从 `bindEvents` 局部闭包提升为方法，只 `toggle('active')` / `toggle('hidden')`）。旧实现有两套：`game.js` toggle `text-gold border-gold`，`dailyQuest.showDailyQuestPanel` toggle `text-spiritStones border-spiritStones`——`spiritStones` 是**资源名不是颜色 token**，这些 class 静默无效，而且只处理 3 个 tab（漏 side / affinity，从每日切回外传时两个 tab 同时高亮）
- 内容区 JS 不拼样式字符串：任务卡 `.q-card`、说明框 `.q-inset`、目标勾选 `.q-check(-done)`、进度 `.q-progress` + `--w` 变量、奖励 `.q-tag-*`、列表行 `.q-list-row(-locked)`、按钮 `.q-btn(-gold/-primary/-sm)`
- 清除的无效 / 不可见 class：`bg-/text-/border-spiritStones`（无效）×15 处；`border-white/10` `bg-white/20`（纸底上不可见）；`text-blue-300` 等浅字（L1 翻转后虽然可读，但和 `.q-tag` 统一）；紫粉渐变按钮 `from-purple-600 to-pink-500 text-white`
- 附属弹窗一并纸贴：`#daily-reward-popup`（奖励）、`#instant-complete-modal`（速通确认）、`#quest-complete-popup`（任务完成）、`#breakthrough-notification`（突破提示）——旧的是 `from-green-900 / from-purple-900 / from-amber-900 / from-indigo-900` 深色渐变底 + 墨字不可读；奖励行 JS 也改 `.q-tag-*`
- 好感度等级色 `getTier()` 从返回 Tailwind class（`text-red-400`）改为 `.q-aff-N`
- 契约：`tests/regression/questPanelContract.test.js`（id 契约 / 初始态 / switchQuestTab 只切 active / 无效 class 清零 / 进度条变量 / 按钮词汇 / 附属弹窗）

### 商店面板（`#shop-modal`，v2.8 重排）

```
┌──────────────────────────────────────────────────────────────┐
│ 🏪 修仙商店  灵石换丹药 · 装备箱                           ◎× │
│ 🪙 我的灵石：20                🏰 灵石可通过资源副本获取      │
│ ┌─────────────────────────────┐ ┌──────────────────────────┐ │
│ │ (❤) 生命药水                │ │ (⚡) 灵力药水             │ │
│ │      恢复50%最大生命值       │ │      恢复满灵力           │ │
│ │      🪙50  灵石不足  [购买]  │ │      🪙30  灵石不足 [购买] │ │
│ └─────────────────────────────┘ └──────────────────────────┘ │
│ …（7 件，metadata.shop.items 有几件就渲染几件）                │
└──────────────────────────────────────────────────────────────┘
```

- **商品从 `metadata.shop.items` 渲染**（`game.renderShop()`），旧 HTML 手抄了 7 张卡——名称 / 描述 / 价格是第二份副本，已经漂移（HTML 写「恢复50%灵力」，metadata 是「恢复满灵力」；「持续30秒」整个漏掉）
- 图标弃用 `Images/*-potion.jpg`（黑底 + 发光 + 水印写实图，48px 圆裁后是一个黑点）：`.q-shop-icon` 纸黄圆盘 + FA 图标按 `effect` 语义映射（heal `fa-heart-pulse` 红 / energy `fa-bolt` 紫 / attack `fa-fire` 橙 / defense `fa-shield-halved` 金 / speed `fa-wind` 青 / luck `fa-clover` 绿 / 装备箱 `fa-box-open` 墨）
- 购买走**事件委托**（`#shop-items` 上一次 `click`，按钮 `data-item-id`），替代 7 个 `bindEvent('#buy-xxx')`
- **买不起时按钮 disabled** + 红字「灵石不足」（旧版只在点了之后 `addBattleLog` 报错）；`buyShopItem` 成功后 `renderShop()` 刷新余额和按钮态
- 外壳：`bg-paper` 纸贴 + `.q-close` + 余额条（`#shop-balance`）；商品区 `grid-cols-1 sm:grid-cols-2`
- 契约：`tests/regression/shopPanelContract.test.js`（id 契约 / HTML 不再手抄商品 / 从 metadata 渲染 / 事件委托 / disabled 态 / Q 版外壳 / 图标在本地 FA 里存在）

### 副本面板（`#dungeon-list-container` + `#dungeon-complete-container`，v2.9 重排）

```
┌──────────────────────────────────────────────────────────────────┐
│ 🏰 资源副本                                                  ◎× │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ ℹ 资源副本是获取资源的唯一途径。VIP玩家可扫荡并拥有更多挑战次数。 │ │
│ └──────────────────────────────────────────────────────────────┘ │
│ ┌───────────────────────────────┐ ┌─────────────────────────────┐ │
│ │ (💎) 灵石矿脉                 │ │ (🌿) 灵草园                 │ │
│ │      深入矿脉采集灵石         │ │      采摘珍稀灵草           │ │
│ │ ┌──────────────────────────┐ │ │ ┌─────────────────────────┐ │ │
│ │ │ 简单               0/3  │ │ │ │ 简单              0/3  │ │ │
│ │ └──────────────────────────┘ │ │ └─────────────────────────┘ │ │
│ │ ┌──────────────────────────┐ │ │ ┌─────────────────────────┐ │ │
│ │ │ 普通    Lv.10解锁   0/3 │ │ │ │ 普通   Lv.10解锁  0/3  │ │ │
│ │ └──────────────────────────┘ │ │ └─────────────────────────┘ │ │
│ │ ┌──────────────────────────┐ │ │ ┌─────────────────────────┐ │ │
│ │ │ 困难    Lv.20解锁   0/3 │ │ │ │ 困难   Lv.20解锁  0/3  │ │ │
│ │ └──────────────────────────┘ │ │ └─────────────────────────┘ │ │
│ │ 👑 VIP特权: VIP1可扫荡       │ │ 👑 VIP特权: VIP1可扫荡      │ │
│ └───────────────────────────────┘ └─────────────────────────────┘ │
│ ┌───────────────────────────────┐ ┌─────────────────────────────┐ │
│ │ (🧊) 玄铁矿   …               │ │ (🧠) 悟道秘境  …            │ │
│ └───────────────────────────────┘ └─────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

- **全动态面板**：壳在 HTML，卡片 / 难度按钮 / 通关奖励都由 `game.js` 生成——旧的全是拼样式字符串：卡片 `from-slate-800 to-slate-900` 深蓝渐变 + `text-ink` 墨字标题（L1 翻转后深底上直接消失，截图里标题是一团黑）；难度按钮 `from-green-600 / from-yellow-600 / from-red-600` + `text-white`；扫荡紫渐变；通关界面 `text-yellow-400` 标题 + 四色 `-400` 奖励行 + 蓝渐变按钮
- 卡片 `.q-dungeon-card`：图标圆盘 `.q-dungeon-icon-${dungeon.type}`（spirit_stones 蓝 / herbs 绿 / iron 橙 / exp 紫），**图标直接用 `dungeon.icon`**（metadata 已有，旧 JS 自己维护 `iconMap` / `colorMap` 两份映射——而且 `iron_mine` 的图标被映射成 `fa-gem`，和灵石矿撞图标）
- 难度按钮 `.q-diff.q-diff-${diff}`：淡底 + 语义深字（绿 / 金褐 / 红，同 `.q-tag`），右次数、下解锁要求（`.q-diff-lv`）；**锁定 / 次数用完统一 `.q-diff-locked`**（旧版 `opacity-50 cursor-not-allowed` 和 `disabled` 各写一遍）；`.dungeon-btn` / `.sweep-btn` 是 `document` 级事件委托的钩子，保留
- 扫荡 `.q-sweep`：紫淡底 + `fa-broom`，只在 VIP1 + 已通关时渲染，和难度按钮等高
- 网格 3 列 → **2 列**：4 张卡 2×2（旧版第 4 张落单，`overflow: 130`）
- 关闭按钮从 inline `onclick="document.getElementById(...).classList.add('hidden')"` 改 `#close-dungeon-list` + `bindEvent`，遮罩可关；通关界面 `#close-dungeon-complete`
- **点「挑战」时先 `hideDungeonList()`**（旧版列表不关，留在战斗壳后面，通关 / 退出后再 `showDungeonList`）；扫荡直接出通关界面前也先收起列表
- 通关界面 `.q-card-pop`：标题 `text-gold-ink` + `fa-trophy`，奖励 `.q-tag-blue/green/orange/purple`，返回 `.q-btn-primary`
- **战斗中的进度贴 `#dungeon-progress`**（v2.28，2026-12-19）：`#battle-modal` 内顶部居中 `top-3 left-1/2`、`.hud-pill !h-8 !bg-paper/95`、`pointer-events-none`，和右上「退出副本」同排；`<i class="fa fa-dungeon">` + `<span id="dungeon-progress-text">`。文案「副本名 · 第 N / M 个」（资源副本）/「副本名 · 第 N / M 轮」（波次副本），`dungeon.js::showDungeonProgress` 写、`hideDungeonProgress` 随退出按钮一起收。**替代的是 `showNotification` 弹窗**（它 = `showAlertModal` 要点确定，打着打着弹「第 2/5 个敌人」出戏——玩家 report）
- 契约：`tests/regression/dungeonPanelContract.test.js`（id 契约 / 2 列 / 卡片不拼样式 + 用 metadata icon / 难度 locked 单一 class / 委托钩子保留 / 挑战后关列表 / 通关界面 / metadata icon 在本地 FA 里存在）

### 通用弹窗（`#alert-modal` / `#selection-modal` / `#equipment-obtain-modal`，v2.10 重排）

```
┌──────────────────────────────┐   ┌────────────────────────────────────┐
│ (⚠) 提示                     │   │ 选择要使用的药水                ◎× │
│                              │   │ 点击选择要使用的药水                │
│ 确定要退出副本吗？退出将消耗  │   │ ┌──────────────────────────────┐   │
│ 1次挑战次数且无法获得奖励。  │   │ │ ① 生命药水                 › │   │
│                              │   │ │   恢复50%最大生命值           │   │
│                   [✓ 确定]  │   │ └──────────────────────────────┘   │
└──────────────────────────────┘   │ ┌──────────────────────────────┐   │
                                   │ │ ② 灵力药水                 › │   │
                                   │ └──────────────────────────────┘   │
                                   │                           [× 取消] │
                                   └────────────────────────────────────┘
```

- 三个全系统共用的弹窗。旧壳 `bg-dark border border-glass`（纸白但无描边 / 阴影）+ `text-light` 标题 + `text-accent` 标题（2.0:1）+ `text-light/70` 描述 + 选项行 `bg-dark/50 border-glass/50` + 手写 `bg-accent` 按钮
- alert：`.q-card` 纸贴 + `.q-alert.q-alert-{info|warning|error|success}` 圆盘图标（`showAlertModal` 只切语义 class，不再每次重写 `fa fa-xxx text-accent text-2xl mr-3` 整条 className）+ `.q-btn-primary` 确定
- selection：`.q-card` + `.q-close` + 选项 `.q-list-row.q-list-row-flex` + 序号 `.q-list-num` + 取消 `.q-btn`
- equipment-obtain（JS 拼整个弹窗）：`.q-card-pop` + `.q-inset` 装备卡（品质描边仍走内联 `border-color`——品质色是数据）+ `.q-btn-primary`
- **确认框 `showConfirmModal(title, message, { danger, confirmText, cancelText }) → Promise<boolean>`（v2.13）**：复用 `#alert-modal` 壳 + 多一个「取消」按钮 `#cancel-alert-modal`（`.q-btn`，默认 `hidden`）。`danger` = 红色确认 `.q-btn-danger`（放生 / 丢弃 / 退出副本）+ `q-alert-warning` 圆盘；否则 `.q-btn-primary` + `q-alert-info`。消息区 `whitespace-pre-line`（原生 `confirm` 的 `\n` 继续按行显示）。确定 → `true`；取消 / 点遮罩 → `false`；连点两次 → 上一个先按 `false` 结算（Promise 不悬挂）。**浏览器原生 `confirm()` 已全站清零**：灵兽喂食 / 放生（`petSystem._confirm`）、丢弃装备、退出副本全部 `await showConfirmModal`；无宿主 UI（单测）时直接放行。`showAlertModal / showSelectionModal` 不再每次调用重写 `.onclick`——关闭 / 取消 / 遮罩在 `bindEvents` 里 `bindEvent` 一次
- 契约：`tests/regression/commonModalsContract.test.js`（三壳纸贴 / 无 border-glass / 无 text-light / showAlertModal 不重写 className / 选项行词汇 / 确认框取消按钮 / `.onclick` 只绑一次 / Promise 结算 / 原生 confirm 清零）

### 装备替换 / 潜力装备确认弹窗（JS 动态拼壳，v2.14 重排 + 抽出 `equipmentPrompts.js`）

```
┌──────────────────────────────────────────┐
│ ⇄ 获得更好的装备                           │  ← text-gold-ink + FA（DEFAULT 金做图标）
├──────────────────────────────────────────┤
│ ┌ 当前装备 ──────┐  ┌ 新装备 ───────┐    │  ← .q-inset + .q-tag-ink / .q-tag-green
│ │ 旧铁剑（品质色）│  │ 新灵剑（品质色）│    │  ← 装备名 class 来自 equipmentSystem.getEquipmentColorClass
│ │ 精炼: +0       │  │ 精炼: +0       │    │
│ │ 攻击: +50      │  │ 攻击: +80      │    │
│ │ ⚡战力: 150     │  │ ⚡战力: 240     │    │  ← .text-gold-ink + fa-bolt
│ └────────────────┘  └────────────────┘    │
│        ✓ 新装备战力更高，推荐替换            │  ← .q-msg-ok / .q-msg-warn
│ [ 放入背包 ]        [   替换装备   ]        │  ← .q-btn / .q-btn-gold
└──────────────────────────────────────────┘
```

- 旧版 `game.js::showEquipReplacePrompt / showEquipUpgradePrompt` 两个方法 ~90% 重复，各自拼深色壳：`bg-dark-card border-gold/40` + `text-gold` 标题 + `text-red-400 / text-green-400` 硬编码语义色 + 裸 `text-gold`「⚔ 战力」emoji + 渐变按钮 `from-gold-dark to-gold text-black` + 各自 `querySelector(...).addEventListener`。这是全站最后两处裸 `text-gold` 做文字色
- 抽到 **`equipmentPrompts.js`（130 行，UMD 同 UIManager）**：`openReplace(new, cur)` / `openUpgrade(new, cur)` 共用 `_open(cfg)`——标题 / 图标 / 提示语 / 按钮文案 / 日志由 cfg 驱动；对比卡 `_card()`；事件走 `data-action` 委托。`game.js` 8106 → 7966 行，两个入口只剩委托
- **行为对齐两处**：① 旧版点遮罩没反应（必须点按钮）→ 遮罩 = 放入背包（和其它弹窗「遮罩 = 取消」一致）；② 旧版确认换装后不调 `updateUI`（HUD 战力要等下次刷新）→ 确认后立即刷新
- 品质色（装备名）仍来自 `equipmentSystem.getEquipmentColorClass`——品质色是数据，允许 `-400` 深档 class 变量；语义标签（当前 / 新）走 `.q-tag-*`，不硬编码
- 顺带：**属性明细 tooltip**（`bindCustomTooltip`）壳 `bg-dark/95 border-accent/50 backdrop-blur` → `.q-tip.q-tip-fixed`（复用物品悬停卡外观）；`getStatTooltip` 数值行裸 `text-accent / text-spirit / text-gold`（DEFAULT 亮色在纸底 ~2:1）→ `-ink` 档；剧情说话人 `text-gold/80` → `text-gold-ink`。剧情章节标题当时还豁免（v2.16 改 `.q-story-title` 后全站裸 `text-gold` 只剩 `<i>` 图标）
- 契约：`tests/regression/equipmentPromptsContract.test.js`（文件 / 委托 / 加载顺序 / 壳词汇 / 无裸 text-gold 做文字色 / 对比卡 / 两个弹窗差异 / 行为 / 全站裸 text-gold 清零 / tooltip）

### 剧情覆盖层 `#story-overlay`（galgame 纸贴，v2.16；全站最后一处旧壳）

```
┌──────────────────────────────────────────────────────────┐  .q-story-stage：纸黄渐变 + 云纹（纯 CSS）
│                   ╭─ 第一卷 · 武者之路 ─╮                   │  .q-story-title 纸白胶囊 + 金褐描边 + 3px 硬阴影
│   ┌──────────┐    ╰────────────────────╯                   │
│   │  立绘     │   ┌───────────────────────────────────┐    │
│   │  无框     │   │ 💬 村长                              │    │  .q-story-box 纸白 + 墨描边 2px + 4px 硬阴影 18px
│   │  64vh    │   │ 正文 text-ink 15px / 28px 行高        │    │  .q-story-speaker 纸黄名牌（::before FA message）
│   │  底部渐隐  │   │ ┌ 选项 1 ┐ ┌ 选项 2 ┐ ┌ 选项 3 ┐      │    │  .q-story-choice 纸白按钮（hover 纸黄抬起）
│   └──────────┘   │                              4 / 4  │    │  页码 mt-auto 钉底
│                  └───────────────────────────────────┘    │
│                      ▽ 点击继续                              │  .q-story-hint（FA chevron-down 上下浮动）
└──────────────────────────────────────────────────────────┘  ::after 地面带（z-index -1，不吃点击）
```

- **旧版是全站最后一处旧壳**：覆盖层 `bg-paper` 不透明整页（3D→2D 迁移时场景图 / 视频层已删，只剩一张纸）；立绘 `rounded-2xl shadow-2xl` 框成一张「照片」+ 金色光晕；文本框 `bg-dark-card/95 backdrop-blur-sm border-gold/30`（色阶翻转后深底变纸色，但半透明 + 金 30% 描边 + 模糊都是深色主题遗留）；章节标题 `text-gold opacity-80` 浮在纸上（~1.4:1）；选项按钮 `story-engine.js` 拼样式串 `bg-white/5 hover:bg-gold/15 border-gold/30`
- **场景底 `.q-story-stage`**：四层渐变（顶部亮 / 底部暖 + 两侧云斑）+ `::after` 底部 22vh 地面带（`z-index: -1`——覆盖层 `fixed + z-index` 自成层叠上下文，所以地面在覆盖层底色之上、所有流内子元素之下；`pointer-events: none` 不吃翻页点击）。无图片依赖
- **立绘 `.q-story-portrait`**：`max-h-[64vh] max-w-[380px] object-bottom`，无框无圆角，`mask-image` 底部 30% 渐隐融入地面；旧版的金色光晕（立绘自带暖光）去掉，只留一个墨色投影
- **文本框 `#story-box.q-story-box`**：`flex-col` 顶对齐（不再 `justify-center`——短句在 36vh 高的框里居中会留一大块空），内部顺序固定：名牌 → 正文 → 选项（紧跟正文）→ 页码（`mt-auto` 钉底）
- **选项 `renderChoices`**：改用 `createElement('button')` + `textContent`（旧版 `innerHTML` 把剧情文案当 HTML 拼——顺手堵了注入面）；class 固定 `q-story-choice`，`data-index`，`addEventListener` + `stopPropagation`（不冒泡到覆盖层翻页）不变
- **卡片规则豁免改动**：`.fixed.inset-0 > div:first-child` → `:not(#story-chapter-title)`；`#story-overlay` 只豁免 `border / box-shadow / border-radius`（不再 `background: transparent !important`——那会抹掉场景底渐变）
- 契约：`tests/regression/storyOverlayContract.test.js`（场景底 / 卡片规则豁免 / 文本框 / 横匾 + 名牌 / 立绘 / 选项词汇 / 文本框内顺序 / renderChoices 行为 / game.js 翻页委托）

### 充值 + 仙玉商店（`#recharge-modal` / `#vip-shop-modal`，v2.10 重排）

- 充值：壳 `bg-dark-card backdrop-blur` + `text-yellow-400` 标题 → 纸贴 + `.q-close`；状态条 `bg-yellow-900/20`（纸底上几乎透明）→ `.q-inset`（紫宝石余额 + 金冠 VIP）；卡密输入 `bg-paper/80 border-yellow-500/30` → `.q-input`（聚焦青环）；兑换按钮黄渐变黑字 → `.q-btn-gold`；**inline `onclick="game.confirmRecharge()"` / `onkeydown` → `bindEvent`**；结果消息 `text-green-400 / text-red-400` 每次重写 className → `_setRechargeMessage()` 只切 `.q-msg-ok / .q-msg-err`；价目卡黄渐变 → `.q-card` + `.q-tag-purple`
- 仙玉商店：壳 `border-purple-500/30` + `text-purple-400` 标题 → 纸贴；**商品复用 `.q-shop-item` 同款**（图标圆盘按 `type` / 宝箱品质：紫 / 金 / 彩宝箱、突破石蓝、修为丹绿星、重铸橙、合成青、灵兽蛋蛋）+ `.q-shop-price` 金底价签 + `.q-buy`；**买不起 disabled + 「仙玉不足」**（旧版紫渐变 `text-white` 按钮点了才报错）；**inline `onclick="game.buyVIPItem(...)"` → `#vip-shop-items` 事件委托**；14 件商品整壳 `overflow-y-auto` 溢出 256px → flex-col 只商品区滚动，`overflow: 0`；`buyVIPItem` 成功后 `renderVIPShopItems()` 刷新余额和按钮态
- **入口（v2.25）**：两个都只在宗门**仙玉阁**建筑里（dock 的 `#vip-shop-btn` / `#recharge-btn` 已删）。仙玉商店标题栏右侧「充值卡密」按钮 `#vip-shop-recharge-btn`（`.q-btn-sm`）→ `closeVIPShopModal()` 再 `openRechargeModal()`（充值是低频操作，不值得单独一个建筑 / dock 位；用户选定）
- 契约：`tests/regression/rechargePanelContract.test.js`（两壳纸贴 / 无 -300/400 浅字 / 输入框和按钮词汇 / 无 inline onclick / 价目卡 / 消息语义 class / 商品复用 .q-shop-* / 事件委托 / FA 图标存在）

### 灵兽面板（`#pet-management-modal`，v2.11 重排）

```
┌──────────────────────────────────────────┐
│ 🐾 灵兽管理                           × │
│ ┌──────────────────────────────────────┐ │
│ │        （Q 版灵兽立绘 · 浮动）        │ │  ← .q-pet-preview 淡青绿舞台
│ │ [仙品 小狐 Lv.12]                    │ │  ← .q-pet-preview-label 胶囊
│ └──────────────────────────────────────┘ │
│ ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ │  ← .q-pet-card-active 绿描边
│ ┃ 小狐 [仙品] Lv.12 [出战中]     [休息] ┃ │
│ ┃ ♥428 ⚡68 🛡32 🌬44 暴击22.6%         ┃ │  ← .q-pet-stat 胶囊
│ ┃ ██████░░░░░░░░░ EXP 300/1000         ┃ │  ← .q-progress
│ ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛ │
│ ┌──────────────────────────────────────┐ │
│ │ 灰灰 [凡品] Lv.3   [出战][喂食][放生] │ │  ← .q-btn-sm(-primary/-danger)
│ └──────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

- 壳 `bg-dark-card backdrop-blur` + `border-green-500/30` + `text-green-400` 标题 → 纸贴 + `.q-close`
- **每张卡 inline `onclick="game.petSystem.showPetPreview(game.persistentState.player.pets.owned.find(p=>p.instanceId==='…'))"` + 三个按钮各自 inline `onclick`** → `data-pet-id` + `data-action`，`#pet-management-content` 上一次 click 委托（按钮分发 active / rest / feed / release；点卡片其它区域 = 预览）
- 出战卡 `bg-green-900/40 border-green-500/50` + `text-green-400` 名字 → `.q-pet-card-active`（淡绿底 + 绿描边 + 绿底阴影）+ `.q-tag-green` 出战中；预览选中 `ring-2 ring-green-400/60` → `.q-pet-card-selected`（`classList.toggle`）
- 品质徽章内联 `background:${color}22; color:${color}`（凡品 `#9ca3af` 灰在纸底上 2.5:1）→ `.q-pet-q{0..3}` 淡底 + 同色描边 + 深字；预览标签同款
- 三色 700 实底按钮（绿出战 / 蓝喂食 / 红放生，无文字色 class）→ `.q-btn-sm`（出战 `.q-btn-primary`、放生 `.q-btn-danger`）
- 经验条内联 `width` + `bg-blue-500` → `.q-progress` + `--w` 变量
- 预览舞台：旧版深青绿渐变（为深色 UI 设计）→ `.q-pet-preview` 淡青绿渐变 + 墨描边（`position: relative` 顺带修了标签相对 `#pet-management-content` 定位的旧 bug——JS 生成的容器原本没有 `relative`）
- `_handleFeed` / `_handleRelease` 仍用原生 `confirm()`（Q 版化范围外，记 TODO）
- 契约：`tests/regression/petPanelContract.test.js`（壳纸贴 / id 契约 / 卡片不拼样式不 inline onclick / 品质徽章语义 class / 按钮词汇 / 经验条 / 事件委托 / 预览标签和高亮只切 class）

### 图鉴面板（`#collection-modal`，v2.12 重排 + 抽出 `collectionPanel.js`）

```
┌──────────────────────────────────────────────────────────┐
│ 📖 图鉴  已解锁 28/1757 (1.6%)                         × │
│ [敌人图鉴] [装备图鉴] [灵兽图鉴]        ← .q-tab(.active) │
│ ▸ ℹ 图鉴玩法说明                            ˅           │  ← details.q-collapse（默认折叠）
│ [武者境 (28/30)] [炼气境 (0/27)] … [副本 (0/30)]         │  ← 子 tab .q-tab + data-realm（委托）
│ ┌ 仙侠山峰 (28/30)                    🎁经验+2500 ────┐  │  ← .q-cg-group + .q-tag-ink
│ │ 👤雪原狼   ⭐雪原狼   👑雪原狼  …                     │  │  ← .q-cg-cell(.q-cg-on)
│ └──────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

- 壳 `bg-dark-card backdrop-blur` + `border-indigo-500/30` + `text-indigo-400` 标题 → 纸贴 + `.q-close`；整壳 `overflow-y-auto` 溢出 186px → flex-col，只 `#collection-content` 滚动，`overflow: 0`
- **说明面板**：常量 HTML 却由 JS 每次 `renderCollection` 重写（`from-indigo-900/30` 渐变 + `text-yellow-300 / purple-300 / green-300` 浅字）→ 搬到 HTML 静态 `<details class="q-collapse">`，默认折叠（52px；展开 170px），不挤内容区；JS 不再写 `#collection-help`
- **主 tab**：每次 render 整条重写 `className`（`bg-blue-600 / bg-green-600 text-white`）→ `.q-tab` + `classList.toggle('active')`
- **子 tab**：inline `onclick="game.renderCollection('enemy', N)"` + `bg-indigo-600 / bg-orange-600 text-white`、品质子 tab `bg-blue-600 … text-ink` 实底 → `.q-tab` + `data-realm` / `data-rarity`，`#collection-subtabs` 上一次 click 委托；品质选中态 `.q-tab.active.q-rarity-{name}`（CSS 变量 `--qc / --qb`：淡底 + 品质描边 + 品质深字）
- **格子**：`bg-green-900/30 border-green-500/30 text-green-400`（已解锁）/ `text-ink-faint`（未解锁）→ `.q-cg-cell`（纸黄淡墨 + 灰图标）/ `.q-cg-on`（淡绿 + 绿字 + 彩色图标）；敌人种类 emoji 👤/⭐/👑 → FA `fa-user / fa-star / fa-crown`；灵兽品质格内联 `style="color: …"` → `.q-pet-q{N}`
- **奖励徽章**：三处各写一份 `text-green-400 ✅ / text-yellow-300 🎉 / text-ink-faint 🎁` → `_rewardBadge()` 一处：`.q-tag-green` 已领 / `.q-tag-yellow` 可领 / `.q-tag-ink` 未达成（完整奖励说明放 `title`）
- **进度条**：内联 `width` + `bg-blue-500 / bg-green-500 / 品质实底` → `.q-progress` + `--w` + `.q-rarity-fill`
- **渲染逻辑抽出 `collectionPanel.js`（235 行）**：`renderCollection / renderEnemyCollection / renderEquipmentCollection / renderPetCollection` ~400 行从 `game.js` 移到 `CollectionPanel`（UMD，和 `UIManager` 同款）；`game.js` 8453 → 8055 行，只留 `openCollectionModal / closeCollectionModal / renderCollection`（委托）+ 事件绑定
- **顺带修两个线上 bug**（见 CHANGELOG）：地图名漏 id（`metadata.mapNames` → `questTemplateConfig.mapNames`）；奖励文案「灵木+100」与实际发放不一致（`CollectionSystem.ENEMY_REWARD` 单一来源 + `describeEnemyReward()`）
- 契约：`tests/regression/collectionPanelContract.test.js`（壳纸贴 / id 契约 / 主 tab .q-tab / 静态折叠说明 / 子 tab data-* 无 inline onclick / 格子词汇 / 品质语义色 / 徽章 helper / 奖励文案单一来源 / FA 图标存在 / 事件委托 / 面板文件 ≤300 行 + UMD + 加载顺序）

### 战斗弹窗（`#battle-modal`，v2.0 全屏）

- **无卡片外壳**：`#battle-modal` 是 `fixed inset-0`，`#battle-scene-container` `absolute inset-0` 铺满整个视口，PixiJS 画布 `resizeTo` 它；地图段底图 `cover` 铺满画布（`_b2dFitBg` ×1.06），压暗层 0.18（旧 0.42）
- **左上角不放任何东西**（地图名 / × 都去掉了，离开战斗只用右下逃跑）；右上角只有副本中的「退出副本」按钮（`#exit-dungeon-btn`）。`#battle-scene-title` / `#close-battle-modal` 保留 DOM（`battle2d.js` 写入 / 测试断言）但 `hidden`
- **右下：技能栏 `#attack-skills` 浮在画布上**——普通攻击 + 4 类技能（48px 圆钮，`battle2d-ui.js::_b2dBuildSkillButtons`）+ **逃跑 `#flee-btn`**（纸底墨描边，消耗 `FLEE_ENERGY_COST` = 10 灵力；副本中或灵力不足时禁用）。快捷键 `h / j / k / l / ;` 按 `#attack-skills` 内按钮索引 0–4 映射，逃跑在末尾不占快捷键
- **左下角不显示宠物属性**：`#pet-health-panel` 加 `.battle-hidden`（JS 仍 toggle `hidden`，CSS `display:none !important` 兜底）；灵宠的血条在 PixiJS 画布里
- 底部居中：多敌人选择面板
- 画布容器 id 是 3D 时代遗留（内容是 PixiJS 2D）；`closeBattleModal` 会**清空 `#battle-scene-container` 全部子节点**，所以浮动 UI 必须放在容器外、与它同级
- 背景 = 怪物所在地图那一段的底图（按 `position.x` 三分）
- 玩家立绘左、多敌人扇形站位右侧；飞行怪按基准身高（0.34H）抬高 0.4，不随 BOSS / 精英体型等比放大（封顶 0.136H），阴影留在地面
- 血条（红 `ff5252`，玩家 / 敌人 / 灵宠统一）+ 灵力条（蓝，`maxEnergy` 为 0 时隐藏）+ 防御护盾
- 掉血时淡黄白条残影停 450ms 再用 900ms 追到新值（回血不出现）
- 伤害 / 灵力 / 闪避文字是 HTML 元素叠在画布上（锚点在头顶，`battle2d-ui.js`）
- 地面渐变带 + 按地图类型飘的环境粒子（雪 / 落叶 / 风沙 / 火星 / 萤火 / 微尘）
- 逃跑 = `game.fleeBattle()`：消耗 `FLEE_ENERGY_COST`（10）灵力，不足时按钮禁用 + 日志提示；普通战斗敌人留在地图上；副本中禁用（外部触发时转发到「退出副本」确认流程）。灵力刷新走 `battle:energy` 事件（UIManager 刷顶栏）+ `updateHealthBars()`（刷画布）

---

## 人物详情弹框

### 布局结构

```
┌─────────────────────────────────────────────────────────────────┐
│                        人物详情                        [×]      │
├─────────────────┬─────────────────┬─────────────────────────────┤
│                 │                 │                             │
│   人物立绘       │    基础属性     │       装备精炼              │
│   (大图)         │    (2×3格)     │                             │
│                 │                 │                             │
│   境界/等级      │    装备槽       │   [装备大图]                │
│   突破石数量     │    (2×3格)     │   装备名称/等级             │
│                 │                 │   精炼材料需求              │
│   [境界突破]     │                 │   [精炼] [刷新]             │
│   [自动装备]     │    详细属性     │                             │
│                 │    (显示全部)   │                             │
│                 │                 │                             │
└─────────────────┴─────────────────┴─────────────────────────────┘
```

### 左侧区域：人物立绘
- 尺寸：1:1 正方形
- 境界光环效果
- 底部境界/等级/经验条显示
- 突破石数量
- 境界突破按钮
- 自动装备按钮

### 中间区域：属性 + 装备
**基础属性**（2列3行）：
- 攻击力 | 防御力
- 生命值 | 速度
- 幸运   | 暴击率
- 命中率 | 闪避率

**装备槽**（2列3行）：
- 头盔 | 护甲
- 武器 | 裤子
- 靴子 | 饰品

**点击装备显示详情**：
- 装备名称、等级、品质
- 装备属性列表
- 精炼等级

### 右侧区域：装备精炼
- 装备大图（96×96px）
- 装备名称（品质颜色）
- 精炼等级
- 精炼材料需求
- 精炼按钮
- 刷新按钮

---

## 配色方案与设计语言（v2.0 Q 版「暖纸卷轴」）

**原则**：地图与战斗场景已是 Q 版（厚深棕描边 + 平涂糖果色 + 高亮水彩），UI 必须和它同语言——**暖纸底 + 墨色字 + 糖果色强调 + 贴纸式硬阴影**，而不是旧版的深色玻璃拟态。

### 色板（`index.html` / `login.html` 的 `tailwind.config`，单一来源）

| 语义 | Token | 值 | 来源 / 用途 |
|------|-------|-----|------------|
| 纸底三层 | `paper` / `paper-2` / `paper-3` | `#FFF8EC` / `#FDF1DC` / `#F5E3C6` | 页面 → 面板 → 凹陷层（输入框、进度轨道） |
| 墨色三级 | `ink` / `ink-soft` / `ink-faint` | `#3D2B2B` / `#7A6560` / `#B3A29A` | 正文 / 次要 / 占位、禁用 |
| 描边 | `line` | `#3D2B2B` | 与立绘描边同色；分隔线用 `line/20` |
| 主色 | `primary` / `secondary` / `accent` / `primary-ink` / `accent-ink` | `#2FB5B0` / `#259C98` / `#4FC9C4` / `#15736E` / `#15736E` | 男主腰带青；DEFAULT 做底色 / 图标 / 描边，**做字色一律用 `-ink`**（白 5.7 / 纸黄 5.1） |
| 金 | `gold` / `gold-dark` / `gold-ink` | `#F6B73C` / `#C98A1B` / `#8A5A0B` | 境界、突破、重要按钮（金底配墨字）；**金字用 `gold-ink`**（5.7:1，`gold` 本身当字色只有 1.8:1） |
| 灵力 | `spirit` / `spirit-light` / `spirit-ink` | `#7C6BE8` / `#A79BF0` / `#5B4BC4` | 灵力条、技能树（紫底配白字）；**紫字用 `spirit-ink`**（6.3:1，DEFAULT 4.1） |
| 生命 / 成功 | `life` / `success` | `#4CC38A` | HP 条、成功按钮 |
| 危险 | `danger` | `#EF5F6B` | 红点、删除、敌人 HP（珊瑚红而非正红） |

**旧名保留但语义翻转**（旧 class 不用改）：`dark` → 纸底 `#FFF8EC`，`dark-card` → 纯白 `#FFFFFF`，`light` → 墨色 `#3D2B2B`。

### Tailwind 调色板浅档翻转

旧 UI 大量用 `text-*-200/300/400` 当「深底上的可读字色」（约 180 处：`text-yellow-400` 金装名、`text-purple-400` 紫装名、`text-green-400` 加成数值……）。暖纸上这些浅色对比度只有 1.5–2.5:1，所以 `tailwind.config` 把每个色族的 **200 / 300 / 400 重定向到同色相的 700 / 650 / 600 深度**（向墨色偏 10% 统一色温）；`50 / 100`（淡 tint 底）与 `500–900`（按钮实底）不变。`gray` 整族换成墨色系暖棕灰。

> Play CDN 的 `theme.extend.colors` 是**深合并**（已验证 `yellow.400` 单档覆盖不影响 `yellow.500`），所以可以只写需要改的档。

### 形状语言

- 圆角：面板 `rounded-q-lg`(1.25rem)，按钮/标签 `rounded-q`(1rem) 或胶囊 `rounded-full`；输入框 `rounded-lg`
- 描边：面板/按钮 **2px 实线墨色**（`border-2 border-ink`），面板内分隔 `border-line/20`
- 硬阴影（`shadow-q-sm` / `q` / `q-lg` / `q-hover`）：`0 Npx 0 0 #3D2B2B` —— 底边实色 + 一层柔和投影；按钮按下 `translate-y-[2px]` + 阴影变短
- 主按钮：青色实底 + 墨字；次级按钮：`paper-2` 底 + 墨描边 + 墨字；危险按钮：`danger` 底 + 白字；金色按钮：金底 + 墨字
- 遮罩：`bg-ink/40`（墨色半透明，不再是冷黑）；战斗弹窗为纸底实色；剧情覆盖层为纸黄渐变场景底 `.q-story-stage`（v2.16）

### 字体

**资源圆体 Resource Han Rounded CN**（SIL OFL 1.1），本地 woff2 子集（Regular 400 / Bold 700，各 ≈ 0.7MB），栈：`'Resource Han Rounded CN','PingFang SC','Microsoft YaHei','Noto Sans SC',Arial`。`@font-face` 用 `font-display: swap`，弱网先渲染系统字体不阻塞。子集生成见 `docs/guides/development.md`「字体子集」。

### 文字可读性规则（源码级，已通过脚本一次性迁移）

| 旧写法 | 新写法 | 条件 |
|--------|--------|------|
| `text-white` | `text-ink` | 同一 class 属性内**无**饱和底（`bg-gradient`/`bg-primary`/`bg-*-NNN`） |
| `text-white/70~80` / `/30~60` | `text-ink-soft` / `text-ink-faint` | 同上 |
| `text-white` | 保留 | 同一 class 内有饱和底；**但** `bg-accent` / `bg-success` / `bg-gold` / `from-yellow-*`（浅底）→ `text-ink` |
| `hover:text-white` | 保留 | 同 class 有 `hover:bg-*-NNN`；否则 `hover:text-ink` |
| `bg-black/70~80`（`fixed inset-0`） | `bg-ink/40` | 弹窗遮罩 |
| `bg-black/30~60`（HUD 浮层） | `bg-paper/80~95` | 敌人面板、日志、HUD 按钮 |
| `bg-black`（实底）/ `bg-black/85`（剧情） | `bg-paper` / `.q-story-stage`（剧情，v2.16） | 战斗弹窗、剧情覆盖层 |
| `bg-gray-700` / `hover:bg-gray-600` | `bg-paper-3` / `hover:bg-ink/10` | 次级按钮、进度轨道、未选中 tab |
| `from-gray-600 to-gray-500` 渐变按钮 | `bg-paper-2 border-2 border-ink` | 取消 / 退出类按钮 |
| `text-gray-200~600` | `text-ink` / `text-ink-soft` / `text-ink-faint` | — |
| `bg-white/5~10` / `hover:bg-white/10` | `bg-paper-2` / `hover:bg-paper-3` | 凹陷层；饱和底上的 `bg-white/20` 徽章保留 |
| `border-white/10~30` | `border-line/20` | 分隔线 |

品质色仍走 `equipment.js getEquipmentColor`（**白 = `quality-white` / `border-quality-white`（冷灰白系，v2.15）**；蓝 / 紫 / 金 / 彩 = `blue-400` / `purple-400` / `yellow-400` / `pink-400`），经色阶翻转后在暖纸上可读；`color` hex 与 class 保持一致供 `style.borderColor` 使用。

---

## 旧版配色（v1.x，已废弃，留作对照）

| 元素 | 颜色 |
|------|------|
| 主色调 | #4a9eff (primary) |
| 金色强调 | #ffd700 (gold) |
| 灵力色 | #7c3aed (spirit) |
| 深色背景 | #0f0f1a (dark) |
| 生命值 | #ef4444 (red) |
| 攻击力 | #ef4444 (red) |
| 防御力 | #3b82f6 (blue) |
| 速度 | #06b6d4 (cyan) |
| 幸运 | #eab308 (yellow) |

---

## 交互设计

### 点击头像
- 打开人物详情弹框
- 自动选中第一个装备槽（头盔）
- 更新精炼面板信息

### 点击装备槽
- 高亮选中状态（金色边框）
- 更新右侧精炼面板
- 显示装备详细信息（名称/属性/品质）

### 装备详情显示
- 在中间区域底部显示
- 包含：装备名称、品质、等级、精炼等级、属性列表

---

## 响应式设计

- 桌面：三列布局（立绘 | 属性装备 | 精炼）
- 平板：两列布局（立绘+属性 | 装备+精炼）
- 手机：单列布局（垂直堆叠）

---

## 更新历史

| 版本 | 日期 | 更新内容 |
|------|------|----------|
| v2.42 | 2026-12-21 | **人物面板 = 换装中心（精炼 / 背包 页签）+ 背包右键菜单对比行**（玩家 2026-12-20：「装备卸下后不知道怎么手动选择穿戴」；用户在 A（弹菜单）/ B（页签）里选 B）。装备 UI 原来三个面板各管一段：① 人物面板只看身上 / 双击卸下（11px 小字提示）、看不到背包装备；② 背包右键「使用/装备」没有任何对比、看不到身上；③ 只有获得装备弹窗有「当前 vs 新」对比卡。**现在**：人物面板装备区加 `.q-tab` 页签（`#equip-tab-btn-refine / -bag` → `game.switchEquipTab`；精炼页 = 原内容原样包进 `#equip-tab-refine`）。背包页 `#equip-tab-bag` = **当前选中槽位部位**的背包装备列表：`game.getEquipBagItems(slot)` 过滤 + 按 `calculateEquipmentCombatPower` 降序；`renderEquipBagList` 每行品质色名 + 行内境界标 `.q-realm-inline`（`.q-realm-badge` 是 absolute，列表行里会飘）+ `+精炼` + `⚡战力`，**严格大于身上才 ▲ + `ring-success/60`**；顶部「身上：X · 战力 N」基准 + `部位 · 背包 N 件`；`[装备]` → `es.equip(item)` 唯一入口（旧装自动回包）；`[分解]` → `showDisassembleModal(item, inv, idx, { after })`——`showDisassembleModal` 新加 `opts.after`，默认仍是 `showInventory()`，人物面板里分解不再把背包面板弹出来（确认时按 `indexOf(item)` 重新解析下标）。点装备槽 → 列表跟切部位；`openCharacterModal` 恢复上次停在的页（默认精炼）；`equipment.refreshAfterEquipmentChange` 停在背包页时跟刷（别的入口换装 ▲ 要变）。**「卸下」按钮放页签行**（`#unequip-slot-btn-modal` → `game.unequipSelectedSlot`，背包满 `showAlertModal`）——第一版放精炼页里，实机 Playwright 一跑就发现停在背包页时看不到；双击卸下保留。操作按钮两列 → 三列 `[境界突破] [自动装备] [背包]`（`#open-inventory-btn-modal` → `showInventory()`）；装备栏提示 11px → `text-xs`。背包右键菜单：第一项「使用/装备」→「装备」（`#context-use-label`），顶部 `#context-compare` 对比行「身上：X 战力 N / 这件：Y 战力 M ▲」（身上空 → 「该部位未装备」），关菜单四处一起隐藏；`context-use` 删掉先 `inventory.splice` 再装备的冗余；背包面板底部提示加「按部位看：头像 → 人物 → 点装备槽 → 背包页」。**闭环**：卸下 → 它出现在列表里（带 ▲）→ 点一下穿回。测试：`equipment.test.js` +6（最小 DOM stub 挂 `GAME_SANDBOX.document`——沙箱看不见宿主 `vi.stubGlobal`）、`characterPanelContract` +3、`inventoryPanelContract` +1；实机 `scripts/smoke-equipment-ui.mjs`（新，Playwright，7 步零 console.error，抓到「卸下按钮藏在另一页」）。同批：精炼加成改「基础属性 × 10% / 级」（`refineBonus`，见角色面板说明 + `balance.md`）；合成成功率 品质 × 境界二维（`EquipmentSystem.craftSuccessRate(rarity, level)` 一处，以前预览 / 结算两份 switch；`CRAFT_RATES` 白/蓝 100×0.88、紫 90×0.88、金 → 彩 40×0.75）|
| v1.18 | 2026-03-10 | 极简主界面重构，人物详情弹框设计 |
| v1.20 | 2026-03-10 | 模态框统一美化，修复多个UI问题：世界地图/技能树/背包样式优化，修复裤子装备合成、技能图片显示问题 |
| v1.21 | 2026-12-16 | 同步 2026-12 的 2D 迁移：探索地图改为 2D 卷轴 + 卷轴长条小地图；新增战斗弹窗设计（2D 立绘 / 血条残影 / 飘字锚点 / 氛围层）；顶栏蓝条即时刷新 |
| v2.0 | 2026-12-16 | **L1 Q 版 Token 层**：配色改为「暖纸卷轴」（纸底 / 墨色 / 糖果强调），`dark`/`light` 旧名语义翻转；Tailwind 调色板 200–400 档重定向为深色（暖纸可读）；本地资源圆体子集；形状语言（`rounded-q*` / `shadow-q-*` 硬阴影）；源码级 `text-white`/`bg-black`/`gray`/`white-alpha` → 语义 token 迁移；tooltip / 品质色 / login.html 同步 |
| v2.1 | 2026-12-16 | **L2 ① 主界面重排**：nav 两行 → 44px 单行状态条（头像菜单收纳人物详情 / 退出 / 注销）；11 个功能入口 → 72px 底部 Q 版 dock（统一纸白贴纸 + 语义色图标 + 红点角标）+「自动」开关 + 圆形攻击按钮；地图 `fixed top/bottom` 铺满中间（nav 高度只在 `--hud-top` / `--hud-dock` 变量里）；战斗日志默认收起；统一弹窗外壳选择器 |
| v2.2 | 2026-12-16 | **L2 ② 敌人关注目标**：删除常驻敌人信息面板 `#enemy-info-panel` 和 `#confirm-attack-btn`；`qmap.js` 给每只怪画头顶名字牌「名字 Lv.N」+ 关注目标金环 / 名字放大；左下悬停卡 `#enemy-hover-card`（默认 hidden）显示关注目标详情；dock 攻击按钮直接绑 `encounterEnemy`（删除 MutationObserver 镜像 hack），感知范围内即亮 |
| v2.3 | 2026-12-16 | **L2 ④ 关键事件纸贴 `src/ui/Toast.js`**：订阅 `eventManager` 上已有的 6 个业务事件（升级 / 突破 / 掉落 / 技能 / 副本 / 充值），顶部居中弹纸贴（最多 3 条、停留 2.6s 自动消失、品质边框）；战斗逐击事件和 `quest:complete`（已有专属弹窗）不弹。补上 L2 ① 收起日志后丢失的关键反馈出口 |
| v2.4 | 2026-12-17 | **L3 ① 面板内部共享件 + 角色面板重排**：`.q-card / .q-inset / .q-btn / .q-close / .q-stat / .q-slot` 一组纸贴词汇；`gold / primary / accent / spirit` 调色板改对象形式并加 `-ink` 可读档（DEFAULT 不变）；`initTooltips` 退化为清残留（消除 CSS + JS 双重 tooltip）；角色面板三列 → 左右两列，全部内容一屏可见，立绘不再被白雾渐变覆盖，总战力金底墨字 |
| v2.5 | 2026-12-17 | **L3 ② 背包面板重排**：新增 `.q-tab / .q-item / .q-tip / .q-craft-slot / .q-menu-item / .q-btn-sm / .q-btn-danger`；tab 选中态从 JS toggle 渐变 class 改为只切 `.active`；物品格 / tooltip / 合成槽外观从 JS 字符串移到 CSS；删除从未被引用的死 UI `#item-details`；修操作菜单先量尺寸后显示导致靠边被裁的 bug |
| v2.6 | 2026-12-17 | **L3 ③ 技能树面板重排 + FA 图标契约**：节点不再用 `Images/skill-*.jpg` 黑底 3D 图标（33 张 + 1.5MB 背景图全部弃用），改 `.q-skill-node` 纸贴圆盘 + 类型图标；三态（解锁 / 锁定 / 可升级）；境界 tab 只切 `.active`；升级按钮不再每次重写样式字符串、修图标被 `textContent` 抹掉；新增 `.q-tag-*` 属性标签、`spirit-ink` token；`primary-ink` / `accent-ink` 加深到 `#15736E`（原 `#1B8C87` 白底只有 4.1:1）；新增 `fontAwesomeIcons.test.js`——抓出 `fa-sword` / `fa-backpack` / `fa-bat` / `fa-wolf-pack` / `fa-tree-alt` 五个本地 FA Free 没有的 Pro 图标（静默空白） |
| v2.7 | 2026-12-17 | **L3 ④ 任务面板重排**（5 tab + 每日任务 + 4 个附属弹窗）：`switchQuestTab` 提升为 `game` 方法、只切 `.active`——修 `dailyQuest.showDailyQuestPanel` 用资源名拼无效颜色 class 且漏两个 tab 的 bug；内容区 JS 不拼样式（`.q-card / .q-inset / .q-check / .q-progress(--w) / .q-tag-* / .q-list-row / .q-btn-*`）；清除 `spiritStones` 假 class ×15、`border-white/10` 等纸底不可见 class、紫粉渐变按钮；`#daily-reward-popup` / `#instant-complete-modal` / `#quest-complete-popup` / `#breakthrough-notification` 改纸贴；好感度等级色 `.q-aff-N`；新增 `.q-tag-orange/ink` |
| v2.8 | 2026-12-17 | **L3 ⑤ 商店面板重排**：商品从 `metadata.shop.items` 渲染（旧 HTML 手抄 7 张卡，描述已漂移）；图标弃用 `Images/*-potion.jpg` 黑底写实图，改 `.q-shop-icon` 纸黄圆盘 + FA 语义色；购买改事件委托（`data-item-id`）；买不起时按钮 disabled + 「灵石不足」（旧版点了才报错）；新增 `.q-shop-item / .q-shop-price / .q-buy(-disabled) / .q-shop-broke` |
| v2.9 | 2026-12-17 | **L3 ⑥ 副本面板重排**（卡片 / 难度 / 通关界面）：卡片 `from-slate-800 to-slate-900` 深底 + 墨字标题 → `.q-dungeon-card` 纸贴 + `.q-dungeon-icon-${type}` 语义圆盘，图标直接用 `dungeon.icon`（删 JS 里的 `iconMap` / `colorMap`）；难度按钮 `.q-diff-{easy,medium,hard}` 淡底深字，锁定 / 次数用完统一 `.q-diff-locked`；扫荡 `.q-sweep`；网格 3 列 → 2 列（4 张卡 2×2，overflow 130 → 0）；inline `onclick` 关闭改 `bindEvent`；点挑战先 `hideDungeonList()`；通关界面 `.q-card-pop` + `.q-tag-*` 奖励 |
| v2.10 | 2026-12-17 | **L3 ⑦ 通用弹窗 + 充值 + 仙玉商店重排**：alert / selection / equipment-obtain 三个共用弹窗统一纸贴壳（`.q-alert-{type}` 语义圆盘、`.q-list-row-flex` + `.q-list-num` 选项行、`.q-card-pop`）；`showAlertModal` 不再重写 className；充值 `.q-inset` 状态条 + `.q-input` + `.q-btn-gold` + inline onclick → `bindEvent` + `_setRechargeMessage` 切 `.q-msg-ok/err`；仙玉商店商品复用 `.q-shop-*`（14 件，overflow 256 → 0）+ 买不起 disabled + 事件委托 |
| v2.11 | 2026-12-17 | **L3 ⑧ 灵兽面板重排**：壳 `bg-dark-card` + `text-green-400` 标题 → 纸贴；卡片每张 inline `onclick` 拼 `find(p=>p.instanceId===…)` + 按钮各自 inline onclick → `data-pet-id` + `data-action` 事件委托；出战卡 `bg-green-900/40` → `.q-pet-card-active`；品质徽章内联 `background:${color}22`（凡品灰 2.5:1）→ `.q-pet-q{0..3}`；700 实底按钮 → `.q-btn-sm`；预览舞台深青绿 → `.q-pet-preview` 淡青绿 + 标签胶囊（顺带修 `relative` 缺失） |
| v2.12 | 2026-12-17 | **L3 ⑨ 图鉴面板重排 + 抽出 `collectionPanel.js`**：壳纸贴；说明面板 JS 重写 → 静态 `<details class="q-collapse">`；主 tab `className` 整条重写 → `.q-tab` toggle；子 tab inline onclick + `bg-indigo-600 text-white` → `data-*` 委托 + 品质语义色 `.q-tab.active.q-rarity-*`；格子 `.q-cg-cell(.q-cg-on)`；徽章 `_rewardBadge()` 一处；~400 行渲染从 `game.js` 抽出。修两个线上 bug：地图名漏 id、奖励文案不一致 |
| v2.13 | 2026-12-17 | **L3 ⑩ Q 版确认框**：浏览器原生 `confirm()`（灵兽喂食 / 放生、丢弃装备、退出副本）→ `showConfirmModal() → Promise<boolean>`（`#alert-modal` 壳 + 隐藏的取消按钮；`danger` 红色确认 + 警告圆盘）；`showAlertModal / showSelectionModal` 的 `.onclick` 每次重写 → `bindEvents` 绑一次 |
| v2.14 | 2026-12-17 | **L3 ⑪ 装备替换 / 潜力装备确认弹窗**：两个 ~90% 重复的 JS 拼深色壳 → 抽出 `equipmentPrompts.js`（`.q-card-pop` + `.q-inset` 对比卡 + `.q-tag-*` + `.q-btn(-gold)`，`data-action` 委托）；属性明细 tooltip → `.q-tip-fixed`；全站裸 `text-gold` 做文字色清零（tooltip 数值 `-ink` 档、剧情说话人） |
| v2.15 | 2026-12-17 | **L3 ⑫ 品质色单一来源**：白装三处不一致（`text-ink-soft` / `border-line/40`、`.quality-white #9C8C85`、`.q-rarity-white #5F6B7A`）→ 统一冷灰白系（字 `#5F6B7A` / 描边 `#C9BAB2` / 底 `#EEF1F4`），只经 `getEquipmentColor()`；`map.js` 掉率标签五套内联 `bg-*/text-*` → `.q-tag.q-rarity-{name}`（JS 不持有颜色 class） |
| v2.16 | 2026-12-17 | **L3 ⑬ 剧情覆盖层 galgame 纸贴（全站最后一处旧壳）**：`bg-paper` 整页 → `.q-story-stage` 场景底（渐变 + 地面带）；立绘去框去光晕、64vh、底部渐隐；文本框 `bg-dark-card/95 backdrop-blur border-gold/30` → `.q-story-box`（顶对齐，选项紧跟正文）；章节标题裸 `text-gold opacity-80` → `.q-story-title` 金褐胶囊（裸 `text-gold` 豁免取消）；选项按钮 JS 拼样式串 → `.q-story-choice` + `createElement`/`textContent`；卡片规则 `:not(#story-chapter-title)` |
| v2.17 | 2026-12-17 | **HUD 浮层按玩家 report 重做**：「右下角战斗日志窗口没有消失」——它是常驻窗口只有展开 / 收起两态，收起也占一块 → 默认完全 `hidden`，入口 `#battle-log-fab`（`.hud-icon-btn`），面板 `.q-card.q-card-pop`，点外部关闭，`localStorage.battleLogOpen` 记忆；「最小化显示最后一条」整块删除（Toast 是唯一出口）；「左下角属性窗口接近敌人就出现」——旧版关注目标一变就弹卡 → 接近只亮关注环 + 攻击按钮，卡由 `hoverEnemy`（qmap `pointermove` + `_qmapPickEnemy` 命中）/ `selectEnemy`（`pointerdown` 点怪，不移动玩家）驱动，`_enemyHover` / `_enemyPin` 两个正交状态；进战斗 `clearEnemyInfo` 收卡。卡壳 Q 版化：`.q-card.q-card-pop`、徽章 `.q-tag-*`、裸 `text-accent` / `text-danger` / `text-gold-dark` → `-ink` 档、⚔ emoji → FA |
| v2.18 | 2026-12-18 | **敌人详情卡贴到怪头顶 + 内容砍到两行**（玩家：「弹窗出现在怪物头顶比较好」「内容简化、图标和文字提示不要」「名字等级地图上本来就有」）：定位从「角落信息面板」变 tooltip——只回答地图上看不出来的「打不打得过」「掉了什么」。壳 `.q-tip-card`（`fixed` + `pointer-events: none` + `::before` 尖角 `--q-tip-x`）；内容 = 强弱胶囊 `_enemyThreat`（速杀 / 势均 / 危险 按敌我战力比 0.7 / 1.3 分档，精英「慎重」，BOSS「BOSS」）+ 战力小字 + 蓝及以上掉落品质名（纯白掉整行隐藏）；删 头像图标 / 名字 / 等级 / HP / 攻防速运 / 精英 BOSS 徽章 / 百分比 / 操作提示 / `hover-elite` `hover-boss` 描边。定位：qmap 每帧记锚点 `cardAX / cardAY`（名字牌顶部中点上 6px）→ `_qmapEnemyCardAnchor` 换屏幕坐标 → `map.js::_positionEnemyCard` 底边贴锚点上 6px、水平居中、左右钳 8px、太靠上翻 `.below`；卡显示期间帧循环每帧调，`_enemyCardShown` 为 false 时零开销 |
| v2.19 | 2026-12-18 | **点怪 = 走过去 + 攻击按钮打它**（玩家：「点击敌人应该走到敌人附近，然后攻击按钮就可以攻击」）：v2.17 的 `selectEnemy` 只钉卡不动，按钮仍打最近的一只——点了 A 走过去却打了 B。现在 `selectEnemy`（有坐标的怪）设 `_enemyTarget` + 立刻 `showAttackConfirmation`（关注环 + 按钮直接绑它）+ `_approachEnemy`（从玩家这一侧走到离怪 `APPROACH_DISTANCE = 4` 处，已在感知范围 60% 内不走，到达后重判）；`checkSceneMonsterCollision` 先校验 `_enemyTarget`（在场景里 / 飞行高度 / 感知范围内），有效则最近怪不参与竞争，失效则清掉退回最近怪；`deselectEnemy`（点空白）/ `clearEnemyInfo` 清它。常量放模块级（挂 prototype 在 mock game 上是 undefined → NaN）。`map.test.js` +9（目标优先 / 失效回退 / 走路 / 已近不走 / 无坐标 / 无壳不抛 / 取消）、`hudOverlayContract` +1 |
| v2.21 | 2026-12-19 | **朝向表二次修正（按原图重看脸 / 喙 / 视线朝向）+ 战斗五连修**：`qfacing.js::ART_FACING` 上一版把 8 张敌人记成 R，实际 4 张朝左（fengling / fengshen / huofenghuang / shendiao → 改 L）、4 张正面（juren / senlinzhizhu / shanxiao / youxia → 改 F）；灵宠 7 张 + 男号 3-5 档原图朝右却记 L → 改 R；敌人表已无 R、F 12 张。`battle2d.js`：飞行抬高按基准身高 `0.34H × 0.4` 不随体型放大；玩家血 / 蓝上限取 `getActualStats()`；击倒先扣空 + 白条残影追完再隐藏、多敌 `removeEnemyModel` 先扣空；剪影兜底清 `artUrl`。`combatlogic.js`：伤害技能 hit 回调即写 `enemy.hp` 并刷新血条。测试锁 `qartQbar` 名单 + `battle2d` 真实表战斗用例 |
| v2.22 | 2026-12-19 | **图鉴 / 副本三处「有图没接」+ 缺图审计 + 宗门地图接图 + 世界地图宗门节点**（用户：「很多图片没有 Q 版」「应该用图片的现在没用图片的也要找出来」「世界地图是不是缺了宗门」）。审计结论：静态引用 0 缺失，但 25 张技能图标 + 世界地图底图还是旧 3D 水印图；宗门 9 建筑标 / 仙玉商店 14 件 / dock 12 / HUD 6 全是 FA 顶着。图早就在磁盘上的三处直接接上：图鉴敌人格 → `enemy-*-cut.webp`（`_enemyArtUrl` 按中文名查 id；**未解锁剪影** `.q-cg-cell-off` = `brightness(0)` + 0.35，图鉴不露脸）、装备槽位行 → `equip-*-cut.webp`、副本标题圆盘 → 封面图圆形裁切（`_dungeonCoverUrl` 一处）。有图用图、FA 兜底。**宗门背景**接上 `map-sect-1/2/3.webp`（`process_maps.py` 统一缩到 2048×1152；接缝 `seam.fog: 1.4`）。**世界地图加宗门节点**（山峰正下方 (4,93)，永远可点 = 0 灵力回家；在宗门时是 current 绿 + 📍，在野外是暖青 + 🏠；连线虚线）——回答「宗门在哪里」。`tests/regression/artSlots.test.js` 10 条 + `sectMap` / `qartQbar` 新增 3 条；实机 10/10 + 12/12；`scripts/art/audit-images.mjs` 引用审计工具。**提示词规则**：需要透明的一律写「纯绿色背景 #00FF00」（「透明背景」会出棋盘格伪透明），`chroma_green.py` 入口拒绝非绿幕图 |
| v2.23 | 2026-12-19 | **宗门建筑标 + 仙玉商店商品图接入（B2 / B3）+ A1 / B10 接入代码就位**（用户按 §4.4 / §4.5 绿幕提示词重出 23 张）。统一规则**「有 image 用 `<img>`，否则 / 404 回退 FA」**：B2 `features[].image` ×9 → `qmap.js::_qmapBuildSectLayer` `<img class="q-sect-node-img">`（圆钮去底色 56px + `::after` 椭圆投影，和角色脚下阴影同语言）；B3 `SHOP_ITEMS[].image` ×14 → `renderVIPShopItems` `<img class="q-shop-icon-img">`。**踩坑**：`onerror` 里 `this.outerHTML = …` 之后再 `this.closest()` 是 null（元素已脱离 DOM）——先 `var n = this.closest(…)` 再替换。**A1**：`battle2d-ui.js` 4 处 `Images/skill-N.jpg` 收口到 `skillImg()` → `QArt.skillUrl(imageId)`，`SKILL_TYPES.icon` 改存 `imageId`，`qart.js::SKILL_ART` 出一张登记一张，没登记回退旧 jpg（实机验证回退路径与改前一致）。**B10**：HUD 6 个 pill 加 `data-art="res-{id}"`，`game.js::_applyHudArt`（init 调）把 `<img class="hud-pill-img">` 插在 FA `<i>` 前，**CSS `.hud-pill-img + i.fa { display: none }` 遮住 FA**——img 404 自删后 FA 自动回来，零 JS 状态；玄铁 `fa-gem` → `fa-cubes` 止血（和仙玉撞色）。`HUD_ART` 登记的是 HUD 上实际有的 6 个：灵石 / 灵草 / 玄铁 / **突破石** / 仙玉 / 战力（§4.7 原写的「逃跑」不在 HUD 上，已改）。管线：`build_assets.py` 拆 `PREFIXES`（绿幕 → `-cut.webp`）/ `OPAQUE_PREFIXES`（`skill-` 自带不透明底牌 → 同名 `.webp`，走绿幕会被入口校验拒）；`audit-images.mjs` 跳过整行注释。`artSlots.test.js` 10 → 19（资源表 → 磁盘 9 + 14）；全量 965；实机 `pending-check.mjs` 13/13 + `live-check.mjs` 6/6 |
| v2.24 | 2026-12-19 | **A1 技能栏 25 张接入 + B4 白装宝箱接入 + 元数据禁缓存**（用户：「白色宝箱图片还没有替代，skill 图片已经有了可以替代，宗门里面的图片怎么都没有用上？」）。**A1**：25 张 `skill-N.png` 实际是**绿幕**（8 个边缘采样点全绿），不是按提示词推断的不透明底牌——`build_assets.py` 的 `skill-` 从 `OPAQUE_PREFIXES` 改回 `PREFIXES`，走 `chroma_green.py` 出 `skill-{id}-cut.webp`（900×900 RGBA，底牌约占 60%、四角透明），`qart.js::SKILL_ART` 0..24 全登记。按钮：旧 `btn-primary bg-primary / bg-accent` 圆底 + `object-cover` 会**从透明处露出底色方块、裁掉菱形四角** → 改 `#attack-skills button.q-skill-btn`（透明底、48px）+ `<img class="q-skill-btn-img">`（`object-contain`），未装备 `.q-skill-btn-img-off`（0.5 + 灰度，替代原 `opacity-50`）。`_b2dRefreshSkillButtons` 同步（删多余的 `classList.remove('opacity-50')`）。**B4**：`game-metadata.js::shop.items.white_equipment_box.image` 登记 `shop-box-white-cut.webp`；`renderShop` 的 `potionArt`（只认 `consumable`，宝箱是 `random_equipment`）→ 通用 `itemArt`：`item.image` 优先 → 药水 `POTION_IMAGES` → FA；`<img>` 带 `data-fa` + `onerror`（404 回退该商品 key 的 FA）。**宗门图「没显示」根因**：`/api/metadata` 没下 `Cache-Control` 时浏览器**启发式缓存** JSON 响应，刷新拿到的仍是没有 `image` 字段的旧表 → `qmap.js` 走 FA 分支（仙玉商店能显示是因为 `jadeShop.js` 是 `<script>` 直加载不走 metadata）。服务端 `no-store` 在 `bba3ce0` 已加，但老服务器进程不会热更新响应头——客户端 `fetchGameMetadata` 的 `fetch` 也加 `cache: 'no-store'`，两头都堵 + 契约测试锁住。`artSlots.test.js` 19 → 26（A1 真实沙箱 `skillUrl(0..24)` + CSS 契约 / B4 三条真实方法 / metadata 缓存契约）；反向验证 HEAD 源码 6 红；全量 972；实机 `a1b4-check.mjs` 9/9（技能栏 5 `<img>` 全 Q 版、宝箱 `<img>` 加载、建筑标 9/9、`Cache-Control: no-store`） |
| v2.25 | 2026-12-19 | **「办事」功能归宗门 + dock 右下竖排 + 世界地图 Q 版底图 + B9 dock 接入代码**（用户：「任务 / 秘境 / 主线 / 商店应该在宗门，随时都可以用不合理」「图鉴 / 仙玉 / 充值也应该是宗门里面的功能」「dock 现在占住太多地方了」）。**规则**：商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉（含充值卡密）**只在宗门建筑**；dock 只留背包 / 技能 / 灵兽 / 自动 / 攻击 5 个随身按钮（`index.html` 删 7 按钮 + 2 旧 badge，`game.js` 删 7 个 `bindEvent`）。`metadata.sect.features[].panel`（dock 按钮 id）→ `action`（功能名），`_interactSectFeature` 不再 `.click()` 已删按钮 → `game.js::_sectOpen(action)` 按 `SECT_ACTIONS` 表直接调系统方法；掌门没剧情在播也走 `_sectOpen('mainQuest')`。**建筑 9 → 11**（以掌门为中心左右对称）：加仙玉阁 `jade-pavilion`（x −60，`action: 'jade'`）+ 宗门大殿 `sect-hall`（x +60，`action: 'sectHall'` → 建设中提示，宗门建设入口占位）；两张图待出（`// 图待出` 豁免 audit，404 回 FA）。**充值入口**并入仙玉商店标题栏「充值卡密」`#vip-shop-recharge-btn`。**红点**：`mainQuest.js::hasUnfinishedQuest()` / `dailyQuest.js::hasClaimableQuest()` + `game.js::_updateSectBadge()` 汇总到右上角 🏠 里的 `#sect-badge`（`.hud-badge`），两个系统在面板 DOM 守卫**之前**调它——野外没开过任务弹窗也算得对。**dock 布局**：72px 横栏 → 右下竖排悬浮（column，无背景，`--hud-dock: 0` 地图铺到底 684 → 756px），tooltip 向左弹，≤ 720px 退回横栏；日志入口 `#battle-log-fab` 右下 → 左下。**B9 接入**：`qart.js::DOCK_ART` + `dockUrl`，`game.js::_applyDockArt` 登记一张注入一张 `<img class="dock-icon-img">`（36px），CSS `:has()` 隐 FA、文字挪底边，404 自删。**A2 世界地图**：`Images/qstyle/world-map.png` → `process_maps.py --single world-map`（新入口；`patch_watermark(soft=True)` 云层上羽化修补）→ `world-map.webp` 292 KB，节点坐标不变、实机核对落在对应地形。**审计**：`audit-images.mjs` 加「图待出」豁免（行尾 `// 图待出` 不算 missing，单列提醒），`artSlots.test.js` 跑 `--missing` 断言 0。测试：新增 `sectGate.test.js` 17 条（含真实 `MainQuestSystem` / `DailyQuestSystem` 红点亮灭）；`sectMap` / `artSlots` +4 / `hudOverlayContract` 更新；反向验证 13 红；全量 993；实机 `dock-check.mjs` 27/27 |
| v2.31 | 2026-12-19 | **地图章节化 HUD**（玩家：「一个地图一下就走完了」；用户：「保证每一章节都有对应的普通，精英和 boss 怪物」）。每张野外图 3 章，每章自己的三段种族池；走到右边界进下一章、左边界退回，每章首通经验 / 灵石。HUD 四件：左上角地图名旁章节名、切章标题卡（纸片风 2.2s）、边界出口标（右「深入 →」/ 末章「尽头」/ 非首章左「← 返回」，随摄像机滚动 + 浮动）、小地图弹窗章节点条 ①②③（当前金底 / 已通绿字）；后续章卷轴乘法色调叠层。表现层独立 `qchapter.js`（`qmap.js` 只加 3 处钩子：建场景末尾 `_qchapterBuild`、帧循环 `checkChapterEdge` + `_qchapterTick`、暴露 `_qmapWorldToLayer / _qmapScrollWidth`）；**场景壳契约新增 `mapScene.layer`**（mapLayer 引用，表现层叠层用，逻辑层不读）。实机 `ch-check.mjs` 12/12 |
| v2.41 | 2026-12-20 | **装备境界角标**（玩家：「玩家的装备如何能够知道现在是什么阶段的装备」；随平衡重构 §3.3 一起落地）。背包格子 / 装备栏槽位 / 获得弹窗 / 操作菜单右上角加 16px 实底小方块 `武/炼/筑/丹/婴/神`（`.q-realm-badge` + `.q-realm-{0..5}`，境界递进色 石青 → 青 → 绿 → 丹橙 → 紫 → 赤金，和品质描边是两个维度）；tooltip / 精炼区 / 菜单描述「等级」→「境界」。规则：文案 + class 只由 `equipment.getRealmBadge(item)` 纯函数给（`item.realm` → `realmConfig[].short`，缩写缺失时按名字 1 字 / 首字 / 次字兜底），DOM 只由 `renderRealmBadge(container, item)` 碰（`:scope > .q-realm-badge` 建 / 改 / 删，复用节点）。`.q-item` 是 `overflow: hidden` 所以角标贴格内 2px，其余骑外角 −5px。背包格子 `createItemElement` 仍是 `innerHTML` 拼（角标一次性写进去），装备槽 / 弹窗走 `renderRealmBadge` 增量更新 |
| v2.40 | 2026-12-20 | **飞行怪刷高了就选不中 → 攻击按钮落到远处的怪 / 消失**（玩家两条 report：「离得远的怪反而有攻击标识、和玩家几乎重叠的怪没有」+「最右边的 BOSS 麒麟（第一章第三层）周围怪清空了也不显示按钮」）。根因：`checkSceneMonsterCollision` 对 `isFlying` 怪按「玩家高度 − 怪高度 > `FLY_COLLISION_THRESHOLD` 就 `continue`」。这是 3D→2D 迁移的回归：`sizes.js` 原阈值 28 ≥ `BIRD_MAX 25 + PLAYER_HEIGHT 2`（地面玩家够得着所有飞行怪），qmap 把它改成 `heroUnits × 1.5 ≈ 17` 但 y 轴尺度没缩 → 麒麟 `y = 8 + random(17)`，y > 19.13 时（65%）被跳过。而 2D 卷轴里玩家 `position.y` 恒 = 地面 + 身高（`toggleFlight` 只改 `isFlying` 标记，悬浮是 `body.y` 视觉偏移），「玩家飞起来才撞得到」根本没有对应状态——检查只剩副作用。实机复现：手造麒麟贴身（z=2）+ 地面怪 13 外，`flyY=8 → focus=麒麟`，`flyY=22 → focus=山精 / hidden=true`，麒麟独处 `flyY=22 → focus=null`。修：删掉两处高度检查（循环里的 `continue` + 点选目标校验）。`map.test.js` +4（刷高贴身拿按钮 / 独处成为关注目标 / 点选飞行怪保留 / 源码契约不含 `isFlying`）+ 旧「飞太高跳过」用例改为只测「不在场景里」；反向验证红；`qmap.test.js` 的 `FLY_COLLISION_THRESHOLD = heroUnits × 1.5` 契约保留（障碍推挤 `movePlayer` 还在用） |
| v2.39 | 2026-12-20 | **远处点 BOSS 攻击按钮被路过小怪抢走**（玩家：「最右边的 BOSS（第一章第三层）偶尔没出现攻击按钮」）。实机 timeline 复现：站在离 BOSS 60 单位处 `selectEnemy(boss)` → 250ms 后 `_enemyTarget = null`、`_attackButtonEnemy` 变成路过的「精英山魈」，之后随走过的怪一路换（山魈 → 雪原狼 → 山精 → …），到 BOSS 脚边才回到 BOSS——BOSS 脚边有小怪更近时就绑小怪（按钮摆在别处 / 距离 > 11 隐藏）。根因：`checkSceneMonsterCollision` 开头「目标距离 ≥ 感知范围就清 `_enemyTarget`」没区分「玩家走开了」和「正在走过去」（`_approachEnemy` 注释「走近时关注目标不会变」从未成立）。修：`selectEnemy` 走路期间置 `_attackWalking`（和按钮走过去攻击共用，`movePlayerTo` 开头复位）；校验改成 `!this._attackWalking && dist >= DETECTION_RANGE`。玩家键盘走开 → `movePlayerTo` 复位标记 → 下一拍照常清。测试：`map.test.js` +3（走向时保留目标不被近怪顶掉 / `selectEnemy` 置标记·够近不置 / 复位后照常清）+ 旧「走出范围清掉」用例补 `_attackWalking = false` 前置；`hudOverlayContract` 契约改；反向验证 2 处红；实机 timeline 修后 `target` / `btnEnemy` 全程 BOSS，+2000ms（距 7.1）按钮准时出现 |
| v2.38 | 2026-12-20 | **副本精英 / BOSS 没立绘修复**（玩家：「有部分怪物没有图片」，接手另一个开发的 review）。全量对账脚本（`.oc-tmp/enemy-audit.mjs`）：`enemyTypes` 104 行 → `ENEMY_ART` 103 登记 → 磁盘 102 张，地图池 89 名 / 副本 17 名 / 任务 12 名全部能查到 id 且有图——**资产侧零缺失**。真因在 `dungeon.js::generateDungeonEnemy`：按 `enemy.name` 精确查 `enemyTypes`，但 `generateEnemyQueue` / `generateWaveEnemies` 传进来的是拼好的 `'精英' + enemy_types[i]` → 查不到 → `console.warn` + 默认属性（HP 50 / 攻 10 / 防 5）+ `id = '精英矿石怪'` → `ENEMY_ART` 无 → 立绘几何占位；且 L407 再拼一次 → `name = '精英精英矿石怪'`。BOSS 因 `boss_type`「精英石巨人」是真名所以正常。修法：`baseName = type === 'elite' ? name.replace(/^精英/, '') : type === 'boss' ? name.replace(/^BOSS/, '') : name`，查到行后 `name` 用 `baseName` 重拼。**坑**：「精英石巨人」既是 `boss_type` 本名（`elite_stone_giant`）也是「精英 + 石巨人」的拼法——第一版「先原名查、查不到再剥」会让精英石巨人串成 BOSS 那行（`collectionKeyReachable` 回归抓到 `精英石巨人_elite` 不在图鉴），所以必须按 `type` 决定剥不剥。测试：`dungeon.test.js` +6（真实 metadata + 真实 `ENEMY_ART`）、`artSlots.test.js` +5「敌人立绘覆盖」（① `enemyTypes` 全表有登记 + 文件在 ② 池子名字都在 `enemyTypes` ③ 引用到的都有立绘 ④ `ENEMY_ART` key 都是真 id / 磁盘图都被登记 ⑤ webp 头）；反向验证 3 + 3 全红；实机困难矿脉第 6 个（精英矿工幽灵）/ 第 7 个（BOSS 精英石巨人）截图有立绘。`wind_demon`（风魔）确认是死配置（`art.md` §2.5 早已记） |
| v2.37 | 2026-12-20 | **地图接缝修复——删雾带 / 交叉淡化真正生效 / 小地图雾跟主题色**（玩家：「拼接地图的迷雾很奇怪」）。`seam_probe.py` 量出 AI 出图 vignette：火山边缘亮度只有中间 39%、峡谷 55%，两段暗边叠加 = 暗带；**更关键**：tint 实验（段 1 蓝 / 段 2 红）发现两段之间是硬切——PixiJS 8 的 `sprite.mask` 走 stencil 只看 alpha>0，原「Sprite 当 mask 做交叉淡化」从未生效，所以才靠 3 层雾带盖。修法：`scripts/art/seam_fix.py`（去暗角：接缝侧 240px 内列亮度乘增益到第 1 段中间亮度；段间对齐：每段整张对到同一目标；alpha 交叉淡化：接缝侧 alpha 线性渐变，输出 RGBA WebP，体积持平）33 张全部重生成；`qmap.js` 删 `getFadeMaskTexture` / 雾层 / mask，直接叠；`qart.js` 删 `seam`（12 条）；小地图雾 `darkenHex(theme[2], 0.55)` + 羽化 `W × 0.12` + 0.62→0.86 渐浓、删暖光亮线。测试：`map.test.js` +1（mock `addColorStop` 记录色值；锁雾色 / 羽化宽 / 无亮线）、`qmap.test.js` 改「段无 mask / 无子节点、`MAP_ART` 无 `seam`」+ `SEAM_OVERLAP` 引用数 7→6；反向验证 3 处全红；实机 11 张图接缝截图 + tint 实验（蓝→红渐变）|
| v2.36 | 2026-12-20 | **地图侧自动战斗闭环 + HUD 顶部化**（用户：「自动战斗加上自动找怪，打完自动继续，清完自动去下一章」「把自动战斗、技能、灵兽放顶部，移除 dock」「靠近敌人时在敌人旁边显示双剑交叉攻击按钮」，并新增「Boss（紫色）」选项）。`AutoBattlePolicy.decideHunt({ monsters, playerPos, playerStats, energy, settings, canAdvanceChapter })` 纯决策：开关开 + 灵力 ≥ 10 + 玩家坐标有效时，从 `sceneMonsters` 选 `targetColors` 内最近存活怪（`hp` 未定义或 > 0）→ `hunt`；无目标且 `canAutoHuntAdvanceChapter()` → `advance`；否则 `idle`（`no-target` / `insufficient-energy` 等）。`AutoBattleController.tick()` 战斗外走 `decideHunt` → `game._attackTarget(target)` / `game.advanceAutoHuntChapter()` / `game.onAutoHuntIdle(reason)`（日志按 reason 去重）。`mapChapter.js::canAutoHuntAdvanceChapter / advanceAutoHuntChapter`（非章节图 / 宗门 / 最后一章 false；走到右边界由 `checkChapterEdge` 切章；`_autoAdvanceWalking` 防重复、`switchChapter` / 手动移动复位）。弹窗新增 `#modal-auto-battle-purple`（默认关）并同步进 `targetColors`。HUD：`#hud-dock` / `.dock-btn` / `--hud-dock` / `.attack-ready-off` 删除，顶部 `.hud-top-actions` 4 个 `.hud-top-btn`（背包 / 技能 / 灵兽 / 自动），`#game-area-container bottom: 0`，`#battle-log-fab` / `#battle-log-window bottom: 8px`；`#dock-attack-btn` → `#enemy-attack-btn`（`#game-area-container` 内 fixed 双剑交叉脉冲圆钮，默认 `.hidden`；`qmap.js::_qmapEnemyAttackAnchor` + 帧循环 `_positionEnemyAttackButton`）。测试：`AutoBattlePolicy` +5、`AutoBattleController` +5、`mapChapter` +2、`map.test.js` 攻击按钮新契约 + 定位钳位、`sectGate` / `artSlots` / `hudOverlayContract` 改顶部按钮契约 |
| v2.35 | 2026-12-20 | **地标 / 迷雾**（`建议.md` §5 的另一半）：每章 `landmarks: [{ x, name, icon, desc }]` ×2（30 章 60 个，主题化）；`mapChapter.js::getChapterLandmarks / checkLandmarkProximity`（走近 ±6 第一次 → `visitedLandmarks[图][章]` + 日志，不发奖励）/ `getExploredRatio / updateExploration`（`explored[图][章]` 最远 x 比例，单调不缩）。表现：`qchapter.js` 木牌 `.q-landmark`（纸黄、FA icon、到访变淡 + `fa-check`、初态按存档）+ `map.js::renderMiniMap` 右侧雾（暗褐 0.78 + 羽化 + 暖光线）、雾里怪 / 地标不画、地标菱形（到访绿 / 未到访金）。宗门 / 单章图不遮。`SaveMigration` 两字段幂等、`ConfigValidator` 校验形状。测试 +12；反向验证 4 处；实机 `lm-check.mjs` 10/10 |
| v2.34 | 2026-12-20 | **敌人等级固定区间**（`建议.md` §2.2D；门槛前移后「换图只换皮不换难度」也是它）。改前怪等级永远 = 玩家总等级 ± 1 + 章 `levelOffset`——玩家变强怪跟着变强，回旧图碾压不成立。每章配 `level: [lo, hi]`（10 张图 30 章按门槛表推导：山峰 1–10 / 11–20 / 21–30 … 火山 1111–1409 / 1410–1709 / 1710–2009），`mapChapter.js::getEnemyLevelRange / rollEnemyLevel`：区间随机 → 软上限「玩家 + 5」（误入高图不被秒）→ 不低于下限（高图怪不能比低图还弱）。经验 / 掉落公式不动（按怪等级算，回旧图自然递减）。没配 `level` 的章退化旧行为。`ConfigValidator` 校验 `level` 形状。测试 +5；反向验证 3 处；实机 `lv-check.mjs` 9/9 |
| v2.33 | 2026-12-20 | **地图门槛从「大境界」细化到「阶段」**（经验曲线改总等级后的连锁：海滩 = 炼气从 ~250 杀变成 2,127 杀 / 5.9h，新号前 6 小时只能待在山峰；10 张图挤在 6 个境界点上，最后一张 1451 级 / 78h 才开）。`mapRealmRequirements` 加 `stage`，10 张图按击杀节奏重排：山峰武者初期 → **海滩武者中期（163 杀 / 0.5h）** → 森林武者后期 → 平原炼气前期 → 湖泊炼气中期 → 峡谷筑基前期 → 沙漠筑基后期 → 洞穴金丹前期 → 仙境金丹后期 → 火山元婴中期（≈ 54% 进度）。`getMapUnlockHint` 比较「realm 高 → 开；同 realm → `currentStage ≥ stage`」，返回多带 `stageRequired / stageName`，文案「需武者中期」（阶段名取 `realmConfig`）；世界地图节点小字 / 拒绝提示「境界不足！仙侠海滩 需武者中期（当前 武者初期）才能进入。」/ `getAvailableMaps().unlockText` 三出口同源。配比（BOSS 8%+2%/境）和图鉴分类跟 realm 走——门槛前移的图配比随之下降。测试 `game.test.js` describe 重写 +2（配置形状 / 节奏契约）；反向验证 2 处；实机 `gate-check.mjs` 8/8 |
| v2.32 | 2026-12-20 | **经验曲线按总等级算 + `EXP_BASE` 100 → 40——修「打一两个怪就能升级」**（玩家 report；用户定「业界标准 / 中档」）。**根因**：升级需求按**阶段内等级**算（`100 × lv^1.35`，每次突破归 1），杀怪经验按**怪等级 = 玩家总等级**给（`×20`）——两头不是同一个数，每次突破后升级速度暴涨：武者巅峰 → 炼气那一刻需求 100 / 供给 4220，**一杀升 6 级**；炼气 10 个阶段总共只要 55 杀（武者 407）。v2.29「可见等级统一总等级」只修了显示，公式没动；当时还写了「重置本身不改变击杀数」——**认知错误，已在 `balance.md` 改正**。**修法**：需求侧也用总等级——`Progression.expRequiredForLevel(总等级) = 40 × T^1.35`，`game.js` 四个调用点全传 `calculateTotalLevel()`。每级击杀 `≈ 2 × T^0.35`：Lv.1 → 2 杀、Lv.210 → 13 杀、Lv.2010 → 29 杀，单调递增、突破处无锯齿；满级 43,683 杀（精英 / BOSS 倍率后 ≈ 3 万多，≈ 100 小时）。**老存档**：`_migratePlayerProgress` 幂等归一不送级；**实机抓到两个单测 mock 掩盖的 bug**：① `loadGame` 在 `fetchGameMetadata` 之前调 `_migratePlayerProgress` → 读 `realmConfig` 崩，所有老玩家登录即「加载游戏失败」；② 无 metadata 时按近似曲线夹 exp，4220 → 40。修法：无 metadata 只做防御性清理，metadata 到了再调一次。新号 `initializeNewPlayer` 末尾也归一（否则首屏经验条 0/100）。测试 `Progression.test.js` 曲线 describe 重写 + 平衡契约、`game.test.js` +7、`attemptBreakthrough.test.js` 改总等级 11；反向验证 5 处全红；实机 `exp-check.mjs` **6/6** |
| v2.30 | 2026-12-19 | **世界地图锁定节点写明解锁条件**（玩家：「不知道第二张图怎么解锁」）。原来锁定的节点只有「🔒海滩」不写条件；点传送时的拒绝提示「需要达到 炼气 期」中间多个空格、不说当前是什么境界。新增 `game.getMapUnlockHint(mapType)` → `{ ok, text: '需炼气期', realmRequired, realmName }` 单一真相源，三个出口同源：① 锁定节点圆下方金色胶囊小字 `.map-node-abs.locked .req`（`top: calc(100% + 2px)`，65px 圆放不下两行；`#fde68a` 字 + 深底 + 金边，和地图底图分离），境界够了自动消失、节点变蓝可点；② `getAvailableMaps()[].unlockText`；③ 拒绝提示「境界不足！仙侠海滩 需炼气期（当前 武者初期）才能进入。」。**门槛数值不动**。测试 `game.test.js` +7；反向验证 3 处；实机 `wm-check.mjs` 5/5（新号 9 个锁定节点各带条件 → 改炼气后海滩可点） |
| v2.29 | 2026-12-19 | **玩家可见等级统一「总等级」**（玩家：「玩家每次等级重置为 0 是合理的设计吗？是不是等级直接加上去比较好？」）。**根因**：突破时 `realm.currentLevel` 归 1，可见出口直接拿它显示——人物面板「3阶 · Lv.6」和怪「雪原狼 Lv.26」同屏两套数字；突破完数字归 1 读成「我变弱了」；突破提示「需要达到 Lv.10」和怪物等级对不上。**决定：内部不动（经验 `100 × lv^1.35` / 属性 / 上限 / 突破判定全按阶段内等级），只改可见出口**——删掉重置会让总经验需求变约 17 倍，且重置本身不改变击杀数（怪按总等级给经验）。新增 `game.getLevelDisplay()` → `{ total, inStage, cap, stageName }`、`getTotalLevelAt(inStageLevel, at?)`（主线面板头用 **mq 视角**换算，避免「总等级取 player、进度取 mq」两个来源拼一行）、`getBreakthroughTargetText()`。7 处出口：顶栏徽章 `#nav-realm-level`「（3阶 · Lv.26）」（原来没有等级）、人物面板 `#level-modal`「3阶 · Lv.26」、升级日志「恭喜你升级到27级」、突破提示「需要达到 Lv.30（初期 10/10）才能突破」（tooltip / 面板 / warning 三处同一句）、突破成功弹窗「当前 Lv.31（中期 1/20）」替代「等级重置为 1」、主线 `reach_level`「达到 Lv.25 (当前: 26级)」、主线面板头「Lv.26（6/10）」。顺手删两处死代码：`updateUI` 写不存在的 `#level`、`updateBreakthroughState` 的 `#breakthrough-btn` tooltip。测试 `game.test.js` +16（行为 + 源码契约）；`attemptBreakthrough.test.js` warning 断言 `/Lv\.20/` → `/Lv\.50（中期 20\/20）/`；反向验证 4 处红→绿；全量 1026；实机 `lv-check.mjs` **14/14**（新号 Lv.1 → 三阶 Lv.6 顶栏 / 面板「Lv.26」→ 山峰怪「雪原狼 Lv.26/27」同屏对上 → 突破提示 / warning → 主线面板头同源 → 升级 27 同步 → 突破 30 → 31 不归 1） |

| v2.28 | 2026-12-19 | **秘境副本进度贴替代弹窗 + 退出回秘境门口**（玩家：「不应该弹出来第几个敌人，应该在上面显示第几轮第几个，太出戏了」「退出后宗门里面刷新出敌人了，玩家出现在宗门左边，而不是秘境入口」）。**弹窗**：`startNextBattle` / `startWave` 的进度走 `showNotification`——它就是 `showAlertModal` 的包装，打着打着要点确定。改成 `#battle-modal` 内顶部居中常驻 `#dungeon-progress`（`.hud-pill !h-8`、和「退出副本」同排、`pointer-events-none`）：资源副本「副本名 · 第 N / M 个」、波次副本「副本名 · 第 N / M 轮」（「波」统一成「轮」），同时写战斗日志。**退出位置**：根因是进副本不存 `mapState`——`restoreMapScene` 恢复的是上次野外遇怪的旧状态（山峰的怪带进宗门、人回到山峰位置）或 `generateMiniMap` 回出生点（宗门出生点 −4 = 掌门左边）。`enterDungeon` / `enterWaveDungeon` 先 `game.saveMapState()`。测试 `map.test.js` +1 走真实链路（预埋山峰旧 `mapState` 当诱饵）、`dungeon.test.js` +5；实机 `dgn-check.mjs` 15/15 |
| v2.27 | 2026-12-19 | **13 张图接入 + 建筑挡人时半透明 + dock「自动」img 被抹修复**（玩家：「图片已经出了」「为什么现在人在宗门走动会被建筑遮住，是不是没有控制好位置？建筑位置在中间合理嘛？是不是应该往后移动一下」）。**接入**：`build_assets.py` 增量抠 13 张（0 残留绿）→ 仙玉阁 / 宗门大殿删 `// 图待出`、`qart.js::HUD_ART` 6 行 + `DOCK_ART` 5 行登记；背包图按命名表叫 `dock-inventory`（代码注释模板原来写成 `dock-open-inventory`，以 `docs/art.md` 为准）。**老 bug**：dock「自动」按钮 `updateAutoBattleDockButton` 每次整体 `innerHTML` 重写，把 `_applyDockArt` 注入的 img 抹掉（实机 5 张里唯独它是 FA）→ 只改 `<i>` / `<span>` + 再调 `_applyDockArt`。**遮挡**：根因是层级——悬浮层永远在 canvas 之上；用户直觉「往后移」试过（建筑脚抬到行走带上沿之上）：建筑 200 + 玩家 181 比 438px 行走带还高，抬上去压背景主殿、玩家上沿离建筑脚只剩 11px 等于没解决；限制玩家 z 又少半个广场。改成标准做法 `_qmapSyncSectLayer` 判「x 盒重叠 + 头顶在建筑脚线之上」→ `.q-sect-node-behind`（建筑 0.38 / 名字贴 0.55），建筑脚留带子正中；`nearRange` 7 → 8 对齐建筑半宽。实机 `node-check.mjs` 32/32；契约 `sectGate` 半透明 / `sectMap` nearRange ≥ 半宽 / `artSlots` HUD 6 + 自动按钮 |
| v2.26 | 2026-12-19 | **宗门建筑尺寸跟角色 + 开场剧情对上出生地 + 新号开篇剧情修复**（玩家：「宗门图片太小了啊，和人物 size 完全不匹配」「现在初始地在宗门，是不是和剧情冲突啊」）。**建筑尺寸**：CSS 写死 56px 是 v2.23 FA 圆钮图标的尺寸，换成建筑图后只有角色（≈ 181px）1/3 高——`qmap.js::_qmapSyncSectLayer` 每帧按 `segH × heroH.near × camScale`（角色屏幕高）× **1.1** 算出 `--sect-node-h` 写到 `#sect-feature-layer`（只在值变了才写），CSS `width / height: var(--sect-node-h, 56px)`；1280×800 下 200px，1600×1000 下 252px 跟着变；名字贴 13px、投影按比例。放大后间距 12（≈ 190px）会叠 → 11 个建筑 x 整体拉开到 **18**（±90，≈ 285px），`nearRange` 5 → 7。**剧情冲突**：出生在宗门（v2.21）后 `0_chapter_start` 还是「山村少年 / 村庄妖兽来袭 / 村长」——改成「青云宗外门弟子 / 妖兽袭山门 / 掌门喊话」（好感度 key 村长 → 掌门），分支页「村民 / 王婶」→「同门 / 师弟师妹」；**加第 5 页引导**「妖兽自山下涌来，宗门广场上一只也没有，去仙侠山峰迎击（传送阵）」——宗门无怪，新号第一个任务（模板 `visit_map → xianxia-mountain`）就得出门，明说从哪走。不走「出生点改回山峰」：剧情本来就有「上山拜师」，在山峰打完还得回宗门，来回更怪。武者卷 5 段「村庄 → 上山拜师」旧剧情（`awaken_complete` 等）零触发点、和新开场矛盾 → 删（含 `sceneAffinityMap` 5 行）。**顺手修的两个老 bug**（实机跑开场才发现）：① 新号开篇剧情**从来没播过**——`triggerStory('{realm}_chapter_start')` 只在 `initMainQuest` 里，而登录初始化走 `initLevelQuests`，`initMainQuest` 只是它抛异常时的 catch 兜底 → `game.js` 登录初始化 `!hasQuestData` 分支成功后补一句「`viewedScenes` 为空就播」（老存档 / 看过的不重播）；② 选项好感度 `affinity: { '掌门': 2 }` 是 no-op——`story-engine.js::handleChoice` 的 `affinity[char] !== undefined` 守卫把初始化表（9 角色）之外的 key 直接丢 → 改走 `affinitySystem.addAffinity`（单一入口、会存档、表外角色自动建 key；mock 没系统时按同语义手写）。测试 `sectGate.test.js` 17 → 25（间距 / 尺寸源码契约 / 开场文案 / 引导页 / 真实模板第一任务指向山峰 / 旧剧情已删 / 开篇触发源码 / **真实 `StoryEngine.handleChoice` 掌门好感度 +2**）；反向验证 9 红；全量 1001；实机 `node-check.mjs` **21/21**（剧情 5 页逐页 + 刷新不重播 / 任务 visit_map / 9 建筑全 200px / 0 重叠 / 出生只亮掌门 / 窗口变大跟着变 / x=18 只亮传送阵 / x=9 都不亮） |
| v2.21 | 2026-12-19 | **宗门枢纽（可行走、无怪的 `mapBackgrounds[0]`）**（用户决策「一步到位」：宗门放 index 0、建筑用 DOM 悬浮层、掌门 = 唯一 NPC 且只做主线入口、背景先借山峰）。规则：`travelToMap('sect')` 永远可进、0 灵力、不看境界不看相邻；从宗门出发 `{ fromSect: true }` 跳相邻 0 灵力但境界门槛照旧；野外 → 野外不变。不进 `getAvailableMaps` / `dailyQuest visit_map` / `onMapVisit` 首访；`createEnemyDistribution` 宗门短路全空。布局：9 个 features 等距 12、掌门居中 x = 0、出生点 `getSpawnX` = −4（出生只亮掌门）、`nearRange` 5 任何时刻最多亮一个；摄像机锚点 0.5。HUD 只切 `body.in-sect`（CSS 管 🏠 回宗门 / 刷新敌人 / 召唤 BOSS / 攻击按钮显隐）。悬浮层 `#sect-feature-layer` 由 `qmap.js` 每帧按 `mapLayer` 变换定位（和敌人卡同一套换算），`pointer-events` 只在按钮上。世界地图传送成功后面板自动关 + 从宗门打开时图例改文案。`waypoints` 永远含 `sect`（`SaveMigration` + `game` 两处幂等补齐）。`tests/regression/sectMap.test.js` 22 用例 + `SaveMigration.test.js` +1 + `map.test.js` 契约更新；实机 19/19 |
| v2.20 | 2026-12-18 | **攻击按钮「亮 = 目标锁定、按 = 打它」+ 敌人朝向表复核**（玩家：「为什么点击怪物直接显示攻击而不是走近敌人，到了敌人附近才显示」「有些怪物不会跟着玩家移动方向」）。① 按钮：v2.19 点完怪按钮立刻亮（走路期间要有「点中了」的反馈，且和「接近就在感知范围内亮」一致），但按下去 `encounterEnemy` 不管多远都开打。两个改法（a 够近才打 / b 到了才亮）选 (a+)：`onclick` 绑 `_attackTarget(enemy)`——离怪 ≤ 感知范围 × 0.6（≈ 15.7，和 `_approachEnemy` 的「已近不走」同阈值）直接打；否则 `_approachEnemy(enemy, onArrive)` 走过去，到了 `onArrive` 直接进战斗。`_attackWalking` 标志：走路中再按不重复发起；**任何别的移动都经 `movePlayerTo` 开头复位**（点空白 `deselectEnemy` / 小地图 / 任务寻路），到达时据此决定还打不打。距离只在按钮 onclick 里判——`encounterEnemy` 还有副本 / 任务 Boss / 自动战斗等调用方。② 朝向：`qfacing.js::ART_FACING` 之前 37 张敌人登记 `F`（正面 = 永不镜像），逐张复核后只有 8 张真正左右对称（beikejing / shijing / shuiguai / yanguai / shanjing / shujing / zhongruguai / rongyanshilaimu），其余 29 张是侧面或 3/4 侧面（两只眼睛都看得见就被当成了正面）→ 改 L / R，`qmap.js` 的 `faceLeft = p.x < info.position.x` 现在对它们生效。`qartQbar.test.js` 钉死 F 名单（新增怪登记 F 必须改测试 = 强迫人工确认）。`map.test.js` +6、`hudOverlayContract` +1、`qartQbar` +1 |

### v1.20 详细更新说明

#### 模态框美化
- **背包模态框**：紫色主题 + 动画图标 + 装饰背景
- **技能树模态框**：响应式设计（w-11/12 max-w-6xl h-[90vh]），保持灵活性
- **世界地图模态框**：统一风格 + 图标化提示栏

#### 功能修复
- **裤子装备合成**：添加`pants`类型到装备检查逻辑
- **技能图片显示**：使用`baseImageId`替代`levels[].imageId`
- **装备合成槽位置**：0%边缘位置（紧凑布局）

#### 设计决策
- 技能树模态框**不使用固定尺寸**，保持响应式以适配不同屏幕
- 装备合成槽位于**0%边缘**，更紧凑地围绕中心结果
