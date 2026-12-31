# 战斗表现设计：技能语音 · 每技能音效 · 每技能特效

**最后更新**: 2026-12-21
**状态**: S1 音效修复 + S2 语音 TTS + S3 运动模式 + S4a 命中特效 已落地（2026-12-20，`c204553` / `c5da41d` / S3 `a44f066`（`combatlogic.js` 错位，S4a `a9fe7e5` 修）/ `a9fe7e5` + `8fd3e6c`）；**S4b 技能光效叠贴图已落地（2026-12-21，§十二）**——13 张图全部接入；**S5 每技能音效已落地（§十三）**；**S6a 男女声 + 台词 + 喝声层已落地（2026-12-21，§十四）**——接口全通，喝声等真人录音（§十四.4 录音指南）。回答玩家反馈「战斗场景太简单了，技能释放能不能播放技能的声音（读技能名 / 特定技能声音），能不能多做一些攻击特效，不要只是直来直去」+ 后续「要声临其境、分男女」。
**数字来源**: 本文所有计数均由 `node .oc-tmp/fx-design-facts.mjs` 产出（项目根目录运行）。数字以脚本输出为准，不手算。
**相关文档**: [音效系统](./audio-system.md)（SFX 清单 / 语音通道设计稿）| [技能系统](./skill-system.md) | [美术资源](../art.md) | [战斗架构](../guides/combat-architecture.md) | [UI 设计](../ui/design.md) 战斗弹窗

---

## 〇、一页结论

| 问题 | 结论 |
|---|---|
| 有没有设计原稿？ | **音效有一份**：`audio-system.md` §「技能释放音效与技能名语音」（2026-12-19，明确标注未实现）。**特效没有**：`design.md` 战斗弹窗一节只写了氛围层与飘字，技能特效只存在于 `battle2d-fx.js` 的注释里。3D 时代的 Babylon 粒子实现已在 `bae3171`（2026-12-16）删除，**只剩接口签名**，可作效果类型对照（§六） |
| 为什么「直来直去」 | 6 个伤害技能**全部**走同一条 `rushTimeline`（冲到敌人 72% 处 → 撞击 → 回位），`playSkillAttackAnimation` 只收 `effectColor` 一个表现参数，技能树 `type` / `id` 从未传到动画层。`battle2d-fx.js` 的 10 个方法全是 `PIXI.Graphics` 程序化圆环 / 粒子（Graphics 9 处 / Sprite 0 处），无贴图、无序列帧。**另一半问题**：18 个非伤害技能没有出手动画，万象归一（全等级）和分身术 / 丹火焚天（lv1）释放时零表现（§一） |
| 音效有什么问题 | ① `recovery` 类型在 `AudioManager.skillSoundMap` 里没有键（只有 `heal`）→ **6 个恢复技能没有一个播 `skill-heal-sound`**（3 个播雷 `skill-3`、3 个播攻击 `skill-0`）；② 元素由 `effectColor` **反推**（紫焰掌金色 → 「雷」、寂灭一击紫色 → 「雷」）；③ mixkit 外链是**死配置**：`useSkill` 直接取 `levels[]`，`soundUrl` 恒 null，外链从未在释放路径上播出；④ 6 个本地 wav 有文件但零引用（`hit-impact` / `critical-explosion` / `dodge` / `shield-break` / `enemy-death` / `battle-end`），恰好是「命中 / 暴击 / 闪避 / 护盾破 / 击杀 / 战斗结束」六个视觉已有、声音缺位的表现点 |

> **路线已定（2026-12-20 评审）**：按设计稿分两步落地；语音 **TTS 先行、预录可替换**；特效走**贴图资产路线**——**单帧光效贴图 + 程序运动**，**不做序列帧**（`art.md` §2.0「怪物活起来」已踩过「生成多帧图会闪烁不一致」的坑，不重蹈）。

---

## 一、技能身份表（本文档的核心数据）

技能现在没有自己的「身份」：表现全靠 `type`（4 种）+ `effectColor`（反推 4 种元素）猜，所以 24 个技能只能有 4 × 4 种表现。解法是给每棵树一个**显式的表现配置** `SKILL_FX[imageId]`，与数值配置（`realmSkills[].levels[]`）分离——调平衡不碰表现，换表现不碰数值。

### 1. 六种运动模式（按效果结构分组，与技能图标语义对齐）

| 运动模式 | 技能（`imageId 名`） | 数量 | 画面 |
|---|---|---|---|
| **projectile** 投射物 | 1 重击 · 5 气刃斩 · 9 玄剑诀 | 3 | 玩家原地起手（蓄力 400ms）→ **剑形剑气**（P2 修，2026-12-23：`projectileShape:'sword'`，Graphics 剑体，直线 + 微幅摆动、不旋转、拖尾更密）从玩家飞向敌人 → 命中爆点。旧版拿方形技能图标在空中转 2 圈，读不出「剑气」（玩家观感「扔技能过去」的来源）；未配 `projectileShape` 的 projectile 技能仍走图标 |
| **rush-multi** 多段突进 | 13 紫焰掌 · 17 寂灭一击 | 2 | 冲到敌人身前 → 三连斩（每次 120ms，屏幕斜切线 + 抖屏）→ 回位 |
| **sword-rain** 万剑归宗 | 21 鸿蒙紫气 | 1 | 玩家原地举剑蓄力 → 满屏小飞剑从上方落向所有敌人 → 全屏闪白 |
| **cast-aura** 自身起阵 | 2 铁布衫 · 6 真气护盾 · 10 灵甲术 · 14 金光护体 · 18 五行神护 · 22 混沌神盾 | 6 | 玩家**不出手**：脚下法阵展开 + 护罩贴图从脚下升起包住身体 + 光点上升 |
| **cast-heal** 自身回血 | 3 耐力恢复 · 7 回春术 · 11 春风化雨 · 15 涅槃之光 · 19 彩羽凰涅槃 · 23 天道神佑 | 6 | 玩家**不出手**：头顶贴图（葫芦 / 灵泉 / 莲花 / 金丹…）浮现 → 光点从头顶洒落到全身 → 绿色飘字 |
| **cast-self** 自身增益 | 4 武者直觉 · 8 追风步 · 12 分身术 · 16 丹火焚天 · 20 神识感应 · 24 万象归一 | 6 | 玩家**不出手**：脚下符咒贴图旋转升起 → 环绕光带 → 全身闪一下技能色 |

> 分组依据（脚本 §1 / §2 输出）：6 个伤害技能满级全是 `count=all aoe=y`，走同一条冲刺；18 个非伤害技能的 `targeting.side` 是 `ally`（50 级）或 `self`（15 级），`useSkill` 对它们**不播任何出手动画**——只有 `defenseBonus` 走 `playDefenseAnimation`（原地举盾），`healPercentage` / `dodgeBonus` 各有一个结果特效。**零表现**的有：万象归一（4 级都只有 `damageBuff / allStatsBonus / energyRecover`）、分身术 / 丹火焚天的 lv1（只有 `damageBuff`）——释放时没有前摇、动画、特效，只有一行战斗日志。
>
> ✅ 顺带发现的**逻辑层 bug，已于 2026-12-20 修复**（commit 在设计稿之后）：`handleSkillEffect` 曾是 `if (defenseBonus) … else if (healPercentage) … else if (dodgeBonus)`，**15 个技能等级配了 2 种效果但只结算第一种**（如春风化雨 lv4 `defenseBonus + healPercentage` → 治疗永远不生效；追风步 lv2 以上 `dodgeBonus` 永远不生效）。修法：`CombatEngine.calculateSupportSkill` 把三种效果按 防御 → 治疗 → 闪避 串行结算（灵力只扣一次，后者基于前者的 `updatedPlayer`），`data.effects[]` 列出每个生效效果，逻辑层按 effects 各出一次飘字 / 特效。`CombatEngine.test.js` +9（含「真实 realmSkills 15 个双效果等级全部生效」回归锁）、`combatlogic.test.js` +3、`combatRng.test.js` 桩引擎跟上新接口；反向验证 5 组全红。

### 2. 配置表 `SKILL_FX`（新文件 `src/combat/SkillFx.js`，纯数据 + 纯函数，不碰 PIXI）

```js
// 节选。完整 24 条见 src/combat/SkillFx.js（以代码为准）；key = realmSkills[].baseImageId（与 qart.js::SKILL_ART 同一坐标系）
// fxKey = §二.2 清单里的键（去掉 fx- 前缀）；null = 该技能只放 motion 默认层、不放专属层
// ⚠️ 本节选曾与代码漂移（S2 时代的 soundId / voice 旧值），2026-12-23 起只示意字段形状——读表以 src/combat/SkillFx.js 为准
class SkillFx {
    static SKILL_FX = {
        0:  { motion: 'melee',        fxKey: null,          element: null,       soundId: 'attack-sound',         voice: false, projectileShape: null     }, // 普攻
        1:  { motion: 'projectile',   fxKey: null,          element: 'fire',     soundId: 'skill-sfx-1',          voice: false, projectileShape: 'sword'  }, // 重击：剑形剑气（P2 修）
        2:  { motion: 'cast-aura',    fxKey: null,          element: 'metal',    soundId: 'skill-sfx-2',          voice: false, projectileShape: null     },
        11: { motion: 'cast-heal',    fxKey: 'lotus',       element: 'wood',     soundId: 'skill-sfx-11',         voice: false, projectileShape: null     }, // 春风化雨：头顶莲花
        13: { motion: 'rush-multi',   fxKey: 'thunder',     element: 'fire',     soundId: 'skill-sfx-13',         voice: true,  projectileShape: null     }, // 紫焰掌：第 1 斩叠 thunder
        16: { motion: 'cast-self',    fxKey: 'fire-pillar', element: 'fire',     soundId: 'skill-sfx-16',         voice: true,  projectileShape: null     },
        21: { motion: 'sword-rain',   fxKey: 'pillar',      element: 'thunder',  soundId: 'skill-sfx-21',         voice: true,  projectileShape: null     }, // 鸿蒙紫气：每个落点一根光柱（thunder = 紫雷，P3 修）
        // … 24 棵全表见 src/combat/SkillFx.js + §三.3 音效矩阵
    };
    static MOTIONS = ['melee', 'projectile', 'rush-multi', 'sword-rain', 'cast-aura', 'cast-heal', 'cast-self'];
    static ELEMENT_HEX = { fire: 0xff5722, ice: 0x4fc3f7, wind: 0x81c784, earth: 0xbcaaa4, water: 0x29b6f6, dark: 0x7e57c2, light: 0xfff59d, wood: 0x66bb6a, metal: 0xcfd8dc, thunder: 0xee82ff, lightning: 0xee82ff };
    static getSkillFx(imageId) { return SkillFx.SKILL_FX[imageId] || SkillFx.SKILL_FX[0]; }
    static elementColorOf(fx, fallback) { /* fx.element → {r,g,b} 0~1；未知 → fallback（缺省蓝）*/ }
}
```

> **P0 修（2026-12-23）**：逻辑层（`combatlogic.js::useSkill`）的元素 / 颜色单一来源改为 `fx.element`（`skillElement`、蓄力 `createSkillChargeEffect`、释放 `lightFlash`、命中爆点 `createSkillBurstEffect` 四处）。此前读 `skill.effectColor`——数值表（`realmSkills[].levels[]`）里没有这个字段，四个消费点恒 fallback 蓝、`getSkillElementType` 恒 `'wind'`（命中爆点恒绿、横幅描边恒绿）。`SkillFx.ELEMENT_HEX`（新）与 `battle2d-fx.js::ELEMENT_COLORS` 是同一套色，`battle2d-fx.test.js` 锁两表不漂移。`fx` 未加载 / 无 `element` 时回落旧链路（`getSkillElementType(skill)`），旧表现层沙箱行为不变。
>
> **v3.9 修（2026-12-28，用户「所有技能都会先黑屏一次，就是屏幕颜色不一样」）**：`lightFlash` 的 2D 实现（`battle2d-fx.js`）从**盖色矩形**（alpha 0.5 纯色蒙屏）改**加色发光**（`blendMode 'add'`，alpha ≤ 0.5 提亮）。根因 = 3D 原版语义是「调光照强度（照亮）」，2D 直译成「盖色矩形（蒙暗）」方向反了——每次技能前摇 `useSkill` 无条件 `lightFlash(2.5, 150, 元素色)`，深色元素（dark 深紫 / earth 灰褐 / metal 灰）就是黑屏一下，紫技能蒙紫屏、雷技能蒙紫屏、全都「先变色一下」。add 混合下元素色只会提亮画面：fire 橙光涌起、thunder 紫光泛起，白闪（color null）语义不变。生命期契约不动（`st.flash` 加层 → tick 淡出 → 时长后移除）。

> **v3.10 修（2026-12-28，用户「紫焰掌以及后面2个攻击技能还是有问题，还是有屏幕不对，还有就是人物动作奇怪，从后飘到屏幕外又漂回来」）**：v3.8 顿帧引入的**时钟域错配**系统性修复。战斗钟在顿帧后**永久落后墙钟**（落后量 = 累计顿帧时长，这是停顿语义本身，不能出窗跳回墙钟——会吞掉停顿）；病灶是四处「**t0 锚墙钟、进度读战斗钟**」的域错配：①rush-multi 动画 t0（下一发 elapsed 起步 ≈ -340ms，`sin(负)` = 玩家起手瞬移到冲刺终点后方约一个冲程 = 屏外，再逐帧「漂回来」，一发比一发远）；②flash/shake t0（进度负 → alpha 超发、持续翻倍 = 「屏幕不对」）；③`_b2dHit` 受击晃动 t0（晃动先反向再回弹）；④`_b2dTrail` 残影 t0。修法 = **锚点统一战斗钟**（`t0: B2D.now(b3d)`）；顺带修 rush-multi 冻结窗内突进曲线**弹回抽搐**（elapsed 钉在拍点 → inSlash 钳 0 → x 从 rushX+10 弹回 rushX；改保持冻结前位移 lungeX）。测试：新增「连放两发第二发起手不落起点后方」回归（防 v3.8 旧病复发），128 → 全量 1824 绿。

> **v3.11 修（2026-12-28，用户「玩家反应所有的技能结束后都有最后线条和光圈，不太需要吧」+「（爆点）有必要存在吗」）**：**命中元素爆点（`createSkillBurstEffect`）从战斗链路退场**。它是 S8.4d 之前时代的产物——当时技能命中几乎没有别的特效，它是唯一的元素反馈；现在每次命中已有两层专用反馈（S4b motion 默认层贴图 + S8.1 命中包：火花/尘环/定格/抖屏），爆点是叠上去的第三层装饰（环扩散 + 粒子飞散 + 三道斜切线，600ms 长尾），且 21 收尾时与手绘紫柱叠两根竖条（用户「奇怪的紫色的收敛」）。两层处理：①爆点内的收缩竖条先删（竖向光柱 = 打击落点的语言，由 sword-rain 手绘柱独家承担）；②combatlogic 命中回调不再调爆点（删除 L208-218 接线）。函数本体保留（battle2d-fx 生命期测试锁它），未来若要「指定元素大爆炸」的独立演出可复用。`combatlogic.test.js` P0 用例反转：`createSkillBurstEffect` 断言 `not.toHaveBeenCalled`（元素色链路的其余断言不变）。

字段说明：

| 字段 | 类型 | 说明 |
|---|---|---|
| `motion` | `MOTIONS` 之一 | 运动模式，决定玩家动不动、贴图怎么飞、命中点在哪；**S4b 起还决定默认层贴图**（`battle2d.js::MOTION_FX[motion]`） |
| `fxKey` | string \| null | **专属层**光效贴图键 → `qart.js::FX_ART['fx-' + fxKey]`（§二.2 清单 C 层 + `fx-pillar`），值不带 `fx-` 前缀；挂点查 `battle2d.js::FX_ANCHORS[fxKey]`（`torso / head / feet`），不 tint，只在命中 / 起手帧放一次。`null` = 只放 motion 默认层（S4b 前 = 纯 Graphics）。9 个技能有值（7 个键）：13 `thunder` / 21 `pillar` / 11、19 `lotus` / 8 `wing` / 12 `clone` / 16 `fire-pillar` / 20 `thunder` / 24 `taiji` |
| `element` | string \| null | 显式元素（`fire/ice/thunder/wind/metal/wood…`），**不再从颜色反推**；用于爆点着色 / `createSkillBurstEffect`；**S4b 起也是贴图默认层的 tint 来源**（`skillColor`：`combatlogic` 传的 fallback 蓝 / null → `elementRgb(element)`）；**P0 修（2026-12-23）起还是逻辑层蓄力 / 闪光 / 爆点 / payload.skillElement 的单一来源** |
| `projectileShape` | string \| null \| 可选 | **投射物本体形状**（P2 修，2026-12-23）：`'sword'` = 剑形剑气（Graphics，直线 + 微幅摆动、不旋转）；缺省 = 技能图标贴图（旋转 2 圈）。1 / 5 / 9 有值 |
| `soundId` | `<audio id>` | 该技能的**释放**音效（本地 wav，替代今天的 type/element 猜测） |
| `sfxHit` | `<audio id>` \| 可选 | 该技能**命中**时叠加的音效（缺省 `hit-impact-sound`，暴击固定叠 `critical-explosion-sound`） |
| `voice` | boolean | 是否朗读技能名（普攻 false；**2026-12-23 起 24 个技能全 true**，见 §十六） |
| `voiceLine` | string \| 可选 | 朗读文本，缺省 `baseDisplayName`；台词版（「万剑归宗——起！」）在这里写 |
| `voiceKey` | string \| 可选 | 预录念白键（S6a）→ `assets/audio/voice/skills/{m\|f}/<voiceKey>.mp3`；null = 走 TTS。24 个技能全有（`skill-<imageId>`） |

解析优先级：`SKILL_FX[imageId]` → 缺项回落到按 `type` 的默认项 → 再回落 `SKILL_FX[0]`（永不 undefined）。

### 3. 时间轴（以 projectile 为例，其余模式见 §二）

```
t=0      battle:skill 事件 → SFX 释放音 + 技能名语音（语音延迟 120ms，让 SFX 先出声）
t=0~400  蓄力：玩家不动，技能图标在玩家躯干从 0.2× 长到 1.0×（createSkillChargeEffect 的光点聚拢仍在）
t=400    图标从玩家躯干出发，400ms 飞向敌人躯干（easeIn 加速，旋转 2 圈，每 40ms 一个拖尾圆点）
t=800    hit 回调（伤害结算 / 飘字 / 血条归位的回调时序不变）→ 图标贴到敌人躯干销毁，技能色光圈 300ms 扩散淡出
t=1100   end 回调 → 敌人反击（现有流程）
```

其余模式的时长（实现常量，`battle2d.js`）：rush-multi = 冲 300 + 三连斩 3×120（hit 在第 1 斩，每斩抖屏 0.08/160ms）+ 停 60 + 回 300 = **1020ms**；sword-rain = 举剑 300 + 每把剑错开 120ms 下落 400（≥8 把）+ 闪白 200 = **≈1700ms**（8 把）；cast-* = **600ms**（不置 `isAttacking`，不阻塞下一回合）。

回调契约不变：`onHit` / `onComplete` 两个回调，`hit` 时写回 hp，`end` 时触发反击——`combatlogic.js` 只换了调用名（`playSkillAttackAnimation` → `playSkillAnimationByMotion(fx.motion, fx, …, imageId)`）。

### 3.1 动画锁分离：玩家的 `isAttacking` vs 敌人的 `isEnemyActing`（2026-12-26）

`isAttacking` 是**玩家动作**的动画锁（普攻 / 伤害技能动画 500~1100ms），`_useSkillImpl` / `attackEnemy` 入口的连点守卫判它——上一发玩家动画没播完就再点 → 拒绝（防多刀）。敌人回合动画（`playEnemyAttackAnimation`，600ms，多敌人串行更长）**必须用独立的 `isEnemyActing`**，不能复用 `isAttacking`：否则反击窗口内玩家点攻击技能会在 `battle:skill` 事件发出之前被守卫静默吞掉（无声 / 无伤害 / 无日志）。防御 / 恢复技能没有动画锁照常能用，恰好给了「轮到我了」的手感——「先防御再攻击没声音」就是这么必现的（玩家 report 2026-12-26）。双方动画移动的是不同 actor（敌人冲程 vs 玩家冲程），并发没有位置冲突。

掉帧兜底：三种伤害 motion 的 `hit` 都有「极端掉帧整段跳过」的补发（`fireHit()` 去重），投射物落点先贴到敌人躯干再销毁（不会在半路消失）；场景中途销毁 → 同步回调（和 `playPetAttackAnimation` 一致），结算不被吞。

---

## 二、特效贴图资产（路线：单帧光效 + 程序运动）

### 1. 为什么不做序列帧

`art.md` §2.0「怪物活起来」记录的结论：AI 生成的多帧图之间**闪烁不一致**（笔触 / 颜色 / 光晕每帧不同），所以怪物动画用的是「一张立绘 + 运行时程序动画」。技能特效同理：**一张高质量的光效贴图**（爆炸 / 斩击 / 护罩 / 法阵）+ PixiJS 的位移 / 缩放 / 旋转 / 淡出 / 拖尾，比 8 帧序列帧稳定且体积小 8 倍。

### 2. 贴图清单（`Images/qstyle/fx-{key}.png` → `-cut.webp`，绿幕 1:1，共 13 张：A 4 + B 3 + C 6）

> **提示词已写好**：[`art.md` §4.9](../art.md)（通用前缀 / 后缀 + 每张主体描述，按第一批 A+B / 第二批 C 分批）。第一批 7 张到了就能接 S4，不用等齐。

分三层，**可以分批出图**，没出的自动退回现有 Graphics（`loadTex` 失败返回 null → 走旧路径）：

| 层 | key | 用途 | 使用者 | 数量 |
|---|---|---|---|---|
| **A 命中爆点**（第一批） | `fx-slash` | 斜切斩击（三道平行刀光，可 tint） | 重击 / 气刃斩 / 玄剑诀 / 紫焰掌 / 寂灭一击 的命中 | 4 |
| | `fx-burst` | 径向爆炸（光球 + 冲击环） | 通用技能命中（替代 Graphics 版 `createSkillBurstEffect`） | |
| | `fx-pillar` | 竖直光柱 | 万剑归宗 / 暴击 | |
| | `fx-ring` | 地面冲击环 | 普攻命中 / 击杀 | |
| **B 自身施法**（第一批） | `fx-aura` | 椭圆护罩（半透明，可染色 tint） | 6 个防御技能 | 3 |
| | `fx-array` | 地面法阵（圆环 + 符文刻度） | 防御 / 特殊技能起手 | |
| | `fx-sparkle` | 上升光点簇 | 治疗 / 增益 | |
| **C 专属主体**（第二批） | `fx-fire-pillar` | 火柱 | 丹火焚天（16） | |
| | `fx-thunder` | 落雷（竖直锯齿闪电） | 紫焰掌（13，显式 element=thunder）/ 神识感应（20） | |
| | `fx-lotus` | 金色莲花 | 春风化雨（11）/ 彩羽凰涅槃（19） | |
| | `fx-clone` | 半透明残影 | 分身术（12） | |
| | `fx-wing` | 光翼 | 追风步（8） | |
| | `fx-taiji` | 旋转太极 | 万象归一（24） | 6 |
| **D 复用** | — | **投射物本体直接用技能图标** `skill-{imageId}-cut.webp`（已有 25 张，900px 透明菱形） | projectile 模式的飞行物；cast 模式头顶浮现的图标 | 0（已有） |

> 层 D 是零出图的关键：技能图标本身就是「青铜飞剑剑气 / 燃烧大刀 / 三柄飞剑 / 破甲长枪」，放大后当飞行物语义完全对。

**通用要素**（每张都要）：Q版国风卡通游戏特效、粗描边平涂、**主体居中占 70%、四周留 15% 空白让拖尾 / 缩放不裁边**、纯绿色背景 `#00FF00`（走绿幕抠图 `chroma_fx.py`，**不要写「透明背景」**——元宝会出灰白棋盘格）、光晕用半透明渐变、**无水印无文字、无角色、无武器独立主体**（武器来自技能图标）。**光效本身不用绿色系 / 黄绿色**——抠图按含绿量算透明度，带绿的光晕会被当成半透明转白；治疗 / 木系的绿色靠运行时 tint，贴图出金白色。**光效中心 = 画面中心**（Sprite 锚点 0.5/0.5，抠图后按内容 bbox 裁切）。

### 3. 分层数据怎么挂

`SKILL_FX[imageId].fxKey` 只挂**一张主体贴图**（命中爆点或施法主体），其余由运动模式隐含：

| 模式 | 贴图组合 |
|---|---|
| `projectile` | 飞行物 = `skill-{imageId}-cut.webp`；爆点 = `fx-{fxKey}`（缺省 `fx-slash`）；蓄力 = Graphics（现有） |
| `rush-multi` | 每段斩击 = `fx-slash`（tint 技能色，三段交替 ±25° 旋转）；终段爆点 = `fx-{fxKey}` |
| `sword-rain` | 飞剑 = `skill-21-cut.webp` 缩 0.25× 分 12 把落下；地面 = `fx-ring` ×N；全屏 `fx-pillar` |
| `cast-aura` | 脚下 = `fx-array`；护罩 = `fx-aura`（tint 技能色）；持续期护罩复用现有 `createDefenseEffect` 的呼吸 |
| `cast-heal` | 头顶浮现 `skill-{imageId}-cut.webp`（上浮 + 淡出）；光点 = `fx-sparkle`；第二层专属 `fx-lotus` 等（有则叠） |
| `cast-self` | 脚下 `fx-array` 旋转升起；专属 `fx-{fxKey}`；结束全身闪技能色（现有 `lightFlash` 降到 1.5） |

### 4. 代码接入点（全部在表现层，逻辑层零改动）

| 位置 | 改动 |
|---|---|
| `qart.js` | ✅ 2026-12-20（S4a）：新增 `FX_ART` 资源表（**静态字符串逐条登记**，像 `SKILL_ART`——`audit-images.mjs` 对非 `DYNAMIC_PREFIX` 的前缀按静态引用审计，用模板串会被判 missing；13 键 = `fx-slash / fx-burst / fx-pillar / fx-ring / fx-aura / fx-array / fx-sparkle / fx-clone / fx-fire-pillar / fx-lotus / fx-taiji / fx-thunder / fx-wing`）+ `fxUrl(key)`（未知 → `null`） |
| `build_assets.py` | ~~`PREFIXES` 加 `"fx-"`；`art.md` §2.9 命名表加一行~~ ✅ 2026-12-20：新增 `FX_PREFIXES = ("fx-",)` → **`chroma_fx.py`**（alpha-only，不能用角色那套 `chroma_green.py`，见 `art.md` §4.9）；13 张 `fx-*-cut.webp` 已输出 |
| `audit-images.mjs` | 不改。`fx-` 贴图未出图期间在 `FX_ART` 行尾加 `// 图待出`（已支持的豁免标记）——S4a 提交时 13 张已全部到位，`--missing` 0 |
| `battle2d.js` | `_b2dState.effects` 驱动器**不改**——`{ g, t0, dur, update(p) }` 的 `g` 可以是任何 `DisplayObject`（Sprite / Container）。S3 新增 `B2D.pushFx(b3d, g, dur, update, tag)`（带标签的 effects 入口）与 `P.playSkillAnimationByMotion(motion, fx, isCrit, color, onHit, onComplete[, imageId])`：按 `motion` 分发到 `_b2dMotionProjectile / RushMulti / SwordRain`；`melee` / 未知 → 旧冲刺 `playSkillAttackAnimation`（保留）；`P.playCastAnimation(motion, fx, color)` 三种施法光效。**S4a 新增**：`P.spawnFx(b3d, key, x, y, { tint, scale, rot, dur, alpha, grow, hold })`（`peekTex(QArt.fxUrl(key))` 有 → `PIXI.Sprite` 锚点居中；没到 / key 未登记 → Graphics 光团替身并顺手 `loadTex`，不返回 null）+ `P.hitFx(target, { kind: 'pet' \| 'enemy', crit, boss, tint })`（命中特效统一出口，落点 = `B2D.torso(actor)`）+ `B2D.attackTargetShell`；`playPetAttackAnimation(onHit, opts)` / `playEnemyAttackAnimation(hit, end, opts)` 接 opts；`createBattleScene` 的 `Promise.all` 多等一组 `B2D.HIT_FX_KEYS`（4 张命中贴图预热）。**S4b 新增**：`B2D.MOTION_FX`（6 种 motion → 默认层 key）+ `B2D.FX_ANCHORS`（专属层 key → `torso / head / feet` 挂点）+ `B2D.fxKeyOf(fx)`（`fx.fxKey` → `fx-<key>`，值不带前缀）+ `B2D.skillFxUrls(game)`（已装备技能的默认层 + 专属层 URL，并入 `Promise.all` 预热）+ `P._b2dSkillFx(b3d, key, actor, anchor, opts)`（按挂点算坐标 → `spawnFx`；scale 缺省按身宽）+ `P._b2dSkillFxOwn(b3d, fx, actor, opts)`（专属层统一出口：key 未登记 / 没挂点 → 不放）；6 个挂点各一行调用（projectile `step.burst` 块 / rush-multi `while` 每斩 + 第 1 斩专属层 / sword-rain 落完 `for (ta of tAs)` / `playCastAnimation` 公共法阵后 + 各分支 `own()`）；`B2D.skillColor(color, fx)` + `battle2d-fx.js::B2D.elementRgb`（修 S3 遗留：`combatlogic` 的 `effectColor` fallback 蓝 → 按 `fx.element` 取色，4 处 `rgbToInt(color, X)` 改 `rgbToInt(B2D.skillColor(color, fx), X)`） |
| `battle2d-fx.js` | ~~新增 `createSpriteFx(key, position, opts)`~~ **S4a 改为放在 `battle2d.js::spawnFx`**（表现层主文件统一管 Sprite 生命周期；`battle2d-fx.js` 的 `create*Effect` 仍全是 Graphics，~~S4b 再接贴图~~ S4b 的贴图也走 `spawnFx`，本文件不直接建 Sprite）。S4a 顺带：`ELEMENT_COLORS` 加 `thunder` 别名（= `lightning` `#ffee58`，`SKILL_FX` 3 个雷技能写的是 `thunder`，之前落 fallback）。**S4b**：`B2D.elementRgb(element)` → `{r,g,b}` 0~1（`rgbToInt` 的输入格式；未知 → `null`），给 `battle2d.js::skillColor` 用 |
| `combatlogic.js` | `useSkill` 里 `playSkillAttackAnimation(isLuckyStrike, color, …)` 改为 `playSkillAnimationByMotion(fx.motion, fx, isLuckyStrike, color, …, imageId)`（`imageId` 单独作第 7 参，`fx` 保持是表里的原行不往里写字段）；非伤害技能结算后 `playCastAnimation(fx.motion, fx, null)`（有 `defenseBonus` 的仍是 `playDefenseAnimation(cb)` 同帧进防御，施法动画叠在后面；`typeof` 守卫旧表现层）；`battle:skill` payload 加 `imageId` / `motion` / `soundId`。**S4a**：三处攻击动画调用加 opts——单敌人回合 `playEnemyAttackAnimation(hit, end, { crit, boss, hit })`、多敌人 `executeSingleEnemyAttack` 同（`boss` 看攻击者 `enemies[i].isBoss` 不是 `transientState.enemy`）、灵宠 `playPetAttackAnimation(onHit, { target, crit, color })`（`target` = `battleEnemies[目标下标]` 回落 `enemy`，`color` = `pets[i].color` 的 `{r,g,b}` 原样，表现层转 int）。表现层旧版不认 opts 也照常（多一个参数被忽略） |
| `index.html` | 脚本顺序：`SkillFx.js` 是 ESM 纯数据，逻辑层通过 `game.combatEngine` 或直接 `window.SkillFx` 读——与 `EnemyScaling.js` 同一位置 |

---

## 三、技能音效：修 fallback + 每技能专属

### 1. 现状问题（脚本 §3 / §4 / §5 输出）

| # | 问题 | 证据 | 影响 |
|---|---|---|---|
| ① | `AudioManager.skillSoundMap` 没有 `recovery` 键（写的是 `heal`），而 `realmSkills[].type` 是 `recovery` | `skill-heal-sound` 被播次数 **0** | 6 个恢复技能：耐力恢复 / 回春术 / 春风化雨 播**攻击**音 `skill-0`；涅槃之光 / 彩羽凰涅槃 / 天道神佑（紫）播**雷**音 `skill-3` |
| ② | 元素由 `effectColor` 反推，无显式字段 | `CombatEngine.getSkillElementType` | 紫焰掌（金）、寂灭一击（紫）判成「雷」；气刃斩（青蓝）判成「冰」 |
| ③ | `baseSoundUrl` 24 处 mixkit 外链是死配置 | 89 个 level 无一带 `soundUrl`；`useSkill` 直接取 `levels[]` → emit 的 `soundUrl` 恒 null | 释放路径从未播过外链；但 `realmSkillSystem.getCurrentSkill` 返回的对象带它，是「零外网依赖」承诺的漏洞 |
| ④ | 6 个 wav 零引用 | `hit-impact` / `critical-explosion` / `dodge` / `shield-break` / `enemy-death` / `battle-end` | 命中 / 暴击 / 闪避 / 护盾破 / 击杀 / 结束六个视觉都有的点**没有声音** |
| ⑤ | `battle:damage` / `battle:dodge` 监听器是空壳 | `AudioManager.js:118-128` | 挂点已存在但没接 |

### 2. 方案

**(a) 每技能显式音效**：`SKILL_FX[imageId].soundId` 直接指定本地 `<audio id>`，`battle:skill` payload 新增 `soundId`，`AudioManager` 优先用它；payload 没带（旧调用方 / 测试）才走 type/element fallback。fallback 的 `heal` → 补 `recovery`。

**(b) 命中音效接 `battle:damage`**：`showDamage` 已在每次飘字时发 `{ type, amount }`。监听器改为：`type === 'crit'` → `critical-explosion-sound`，其余红 / 白 → `hit-impact-sound`（音量 0.5）。多敌人 AOE 一回合会有多次飘字 → 同一帧内只触发一次（按 `timestamp` 去重，窗口值实施时按实测定，不预设）。逻辑层零改动。

**(c) 补三个事件**（逻辑层发、`AudioManager` 收）：`battle:dodge-success`（`createDodgeEffect` 处——注意**不是** `battle:dodge`，那是 `CombatEngine.calculateDodgeSkill` 发的「闪避姿态激活」，技能音已由 `battle:skill` 播）、`battle:shield-break`（`createShieldBreakEffect` 调用点旁，单敌人 `combatlogic.js` / 多敌人 `game.js` 各一处）、`battle:kill`（`createKillEffect` 处，同样两处）→ 对应 `dodge` / `shield-break` / `enemy-death` 三个零引用 wav。六个调用点统一走 `emitBattleFxEvent(type, position)`（`combatlogic.js`，`typeof eventManager` 守卫）。`battle-end-sound` 在 `battle:victory` / `battle:defeat` 时先出 150ms（`END_SOUND_LEAD_MS`），再叠胜利 / 失败音；`destroy()` 取消未到点的延迟。

**(d) 清理 mixkit**：`realmSkills[].baseSoundUrl` 24 处删除，`realmSkillSystem.js` 两处的 `soundUrl` 继承改为从 `SKILL_FX` 取本地 `soundId`（`skillSoundId(imageId)` helper，`typeof SkillFx` 守卫）；`docs/systems/skill-system.md` 示例同步。`audio.js::playSkillSound(url)` 保留（预录技能音效 / 语音 clip 要用）。

**(e) 实施记录（2026-12-20，commit 见 CHANGELOG）**：`battle:damage` 去重窗口实测定 **80ms**（`HIT_SOUND_WINDOW_MS`）——多敌人 AOE 的多次飘字在同一同步调用栈里发出（`Date.now()` 几乎相同），不同回合的飘字至少隔几百毫秒，80ms 能分开两者。`soundId` 白名单 = `skillSoundMap` 的值集合（`knownSkillSounds`），payload 带了不认识的 `soundId` 时 `console.warn` + 回落 type / element。`SkillFx.js` 是经典脚本（`<script src>`，紧挨 `EnemyScaling.js`），`index.html` 里 `AudioManager.js` 的 module 标签位置在它之前也没关系——module 天然 defer，运行时一定晚于同步脚本。

### 3. 音效矩阵（24 棵树，实施后）

| 系 | imageId | 释放音（`soundId`） | 命中音 | 说明 |
|---|---|---|---|---|
| 攻击 | 1 重击 | `skill-1-sound`（火） | `hit-impact` | 剑气 / 重斩 |
| | 5 气刃斩 | `skill-2-sound`（冰） | `hit-impact` | 青蓝刀气 |
| | 9 玄剑诀 | `skill-0-sound` | `hit-impact` | 飞剑 |
| | 13 紫焰掌 | `skill-1-sound` | `hit-impact` | 紫焰显式 element=fire（**不再被判雷**） |
| | 17 寂灭一击 | `skill-3-sound`（雷） | `hit-impact` | 雷电长剑，显式 thunder |
| | 21 鸿蒙紫气 | `skill-3-sound` | `critical-explosion` | 万剑归宗，命中音加重 |
| 防御 | 2/6/10/14/18/22 | `skill-defense-sound` | — | 不变 |
| 恢复 | 3/7/11/15/19/23 | `skill-heal-sound` | — | **修复后才会播到** |
| 特殊 | 4/8/12/16/20/24 | `skill-special-sound` | — | 不变 |
| 普攻 | 0 | `attack-sound`（现有，`battle2d.js` 直播） | `hit-impact` | 新增命中音 |

> 现有本地 7 个技能 wav 是按「元素 / 系」合成的（`skill_cast` / `element_burst` / `skill_ice` / `skill_thunder` / `skill_defense` / `skill_heal` / `skill_special`），**没有按技能的**。**S5 已补 24 条每技能专属音效**（`scripts/audio/gen-skill-sfx.mjs`，纯 Node 程序合成，零依赖）：`assets/audio/skills/skill-<imageId>.wav`（22.05kHz / 16-bit / mono，时长 0.62~1.0s，单条 26.7~43.1KB、共 828.8KB；音色 = `fx.element` 基频 / 波形 / 扫频 / 噪声 / 泛音 + `fx.motion` 音型 + id 移调 `(id×7)%12` 半音，噪声按 `mulberry32(id)` 播种 → 重跑逐字节一致）。接线走 `SKILL_FX[imageId].soundId = 'skill-sfx-<imageId>'`（**不是** `soundUrl`），`index.html` 增 24 个 `<audio id="skill-sfx-N">`；上表 7 个共享 id 保留作 type / element fallback。详见 §十三。

---

## 四、技能名语音（Voice 通道，TTS 先行）

### 1. 行为

| 项 | 规定 |
|---|---|
| 触发 | `battle:skill` 事件（与 SFX 同源），**延迟 120ms** 让释放音先出声 |
| 朗读文本 | `SKILL_FX[imageId].voiceLine`，缺省 `baseDisplayName`（「重击」「万剑归宗」）；可写台词版（「万剑归宗——起！」） |
| 语言 / 音色 | `lang='zh-CN'`；优先 `voices` 里 `lang` 以 `zh` 开头的条目；没有中文音色 → **静默跳过**（不读拼音、不读英文） |
| 单通道 | 新语音直接 `cancel()` 旧的，不排队；自动战斗连续放技能时不会堆叠 |
| BGM 压低 | `onstart` 把 `battle-music` 音量压到 30%，`onend` / `onerror` / 超时（`max(1200, 字数 × 260ms)`）恢复；`battle:skill` 没有语音可播时不压 |
| 普攻 | **不朗读** |
| 自动战斗 | 最小间隔 1.5s：距上次朗读 < 1.5s 的跳过（避免刷屏） |
| 预录覆盖 | **S6a 起按性别**：`SKILL_FX[imageId].voiceKey`（24 棵树全填 `skill-<imageId>`；普攻 null）+ 玩家性别 → `SkillVoicePlayer.clipUrlFor(voiceKey, gender)` → `assets/audio/voice/skills/{m\|f}/<voiceKey>.mp3`（逻辑层只发 key，不知道性别；性别在 `AudioManager.playerGender()` 读 `game._user.gender`——和立绘 `qart.js::heroUrl` 同源，缺省男）。`voiceMode` 允许时用 `<audio>` 播 clip，不走 TTS。**2026-12-30 语音贴动画**：`AudioManager.scheduleSkillVoice` 按 `payload.motion` 查动画窗口（projectile 1100 / rush-multi 1170 / sword-rain 1010 / cast 600ms），clip 实测时长（`skillClipDurations.js`，`scripts/audio/gen-clip-durations.mjs` 生成）比窗口长 → `playbackRate` 变速不变调压进去（夹 1.6×，`preservesPitch`）；比窗口短原速照播。TTS 同理按字数×260ms / 窗口调 rate（夹 [1,2]）。手动释放 `force` 跳过 1.5s 节流（技能自带冷却；自动战斗 `manual=false` 不排语音）；clip 超时兜底从写死 2.4s 改为按实际播放时长 + 1s（修长念白被掐尾）。`voiceMode`：`clip` 只用 clip（**没有 clipUrl → 静默，不回落 TTS**）；`both` 有 clip 用 clip、没 clip 回落 TTS；`tts` 只走 TTS。**2026-12-23 起 24 个技能全部念名**（用户：「每个技能都读名字，只有普通攻击不读」；S6a 时只 7 个大招，见 §十六），普攻 `voice: false`。clip 是 edge-tts 占位（`scripts/audio/gen-skill-voice.mjs`：男 Yunjian / Yunxi、女 Xiaoxiao / Xiaoyi，按系切音色 + rate / pitch；48 条 mp3 共 482.3KB，单条 6.0~14.1KB），**真人录音同名替换即生效**。S5 的 24 条 SAPI wav（1422.3KB）已删 |
| 不可用降级 | 无 `speechSynthesis` / 无中文音色 / `voiceMode === 'off'` → 静默，SFX 不受影响 |

### 2. 设置项（`persistentState.settings.audio`，`defaultSettings` 新增）

```js
audio: { bgmVolume: 0.25, sfxVolume: 0.8, voiceVolume: 1.0, voiceMode: 'tts', voiceRate: 1.05 }
// voiceMode: 'off' | 'tts' | 'clip' | 'both'（both = 有 clip 用 clip、没有回落 TTS）
```

UI：头像菜单 →「设置」弹窗（`#settings-modal`，q-card）：「技能语音」四段分段按钮（关 / 朗读 / 仅预录 / 预录优先，`data-voice-mode`）+ 四条 `.q-range` 滑条（语音音量 / 语速 / 背景音乐 / 音效）+ 「试听」按钮 + 支持状态提示（`#voice-support-hint`：有中文音色 / 没有）。老存档没有 `settings.audio` → `loadGame` 里 `_ensureAudioSettings()` 按 `metadata.player.defaultSettings.audio` **逐键补缺**（已有的值不动，非法 `voiceMode` 回落 `'tts'`，幂等，不动其它设置）；服务端 `/api/metadata` 还是旧表（没有 `audio` 默认）时**不补**——语音保持关闭，SFX 不受影响。

### 3. 已知的 TTS 现实约束（设计时就要接受）

- **Chrome 有「无用户手势不发声」策略**：首句必须在用户点击之后（进入战斗 / 点技能都算），进入战斗后的首次朗读没问题；页面加载后自动战斗直接开打的第一句可能被吞——接受。
- **国内 Chromium 内核浏览器 / 部分手机**：`speechSynthesis` 存在但 `getVoices()` 为空或没有 zh 音色。按上表「静默跳过」处理，**不做英文兜底**。
- **音色不一致**：Windows（Huihui）、macOS（Tingting）、Android、iOS 各不同，机械感程度也不同——这是选「TTS 先行」时已接受的代价；`voiceUrl` 预录是正解。
- **`getVoices()` 异步**：首次调用可能为空，要监听 `voiceschanged`。实现时 `SkillVoicePlayer` 构造即 `getVoices()` 并挂一次性监听。
- **iOS 静音键**：TTS 走系统音频通道，静音键可能静掉 TTS 但不影响 `<audio>`。接受。

### 4. 模块

`src/audio/SkillVoicePlayer.js`（ESM，纯 JS，可测；不 import PIXI / DOM——DOM 节点全部注入）：

```js
new SkillVoicePlayer({ synth, SpeechSynthesisUtterance, bgmEl, doc, settings, getBgmVolume })
speak(text, { clipUrl, force }) → boolean     // 返回「有没有真的发起播放」
stop()  destroy()  setSettings(s)  get isPlaying()  get hasZhVoice()
```

- 常量：`VOICE_THROTTLE_MS = 1500`、`VOICE_MIN_TIMEOUT_MS = 1200`、`VOICE_MS_PER_CHAR = 260`、`BGM_DUCK_RATIO = 0.3`。`{ force: true }` 绕过节流（设置面板「试听」用）。
- `synth` 缺省 `window.speechSynthesis`；音色只取 `lang` 以 `zh` 开头的（优先 `zh-CN` 精确匹配）；`getVoices()` 异步 → 构造即取一次并挂 `voiceschanged` 监听刷新。
- `voiceMode`：`off` 静默；`tts` 只走 synth；`clip` 有 `clipUrl` 建 `<audio>`（mime 按扩展名），没有 clipUrl **静默**（不回落 TTS）；`both` 有 clip 用 clip、没 clip 回落 TTS。clip 路径的节流 / 压 BGM / 超时和 TTS 一致。
- BGM 压低 = `onstart` 记录 `bgmEl.volume` → 设 30% → `onend` / `onerror` / 超时恢复。**恢复目标优先问 `getBgmVolume()`**（`AudioManager` 注入：读 `settings.audio.bgmVolume`，和 `playSound('battle-music')` 同一来源），没注入才恢复记录的原值——否则「试听还在播时进战斗」会把 `playSound` 刚设的 `bgmVolume` 覆盖回旧值（实机抓到，见 §九）。
- 超时兜底用 `setTimeout`，`onend` 里 `clearTimeout`；测试用 `vi.useFakeTimers()` 推进。
- `AudioManager.init()` 构造它（`settings` 来自 `readVoiceSettings()`，`game` 没有 `persistentState.settings.audio` → 全默认 = `off`）；`battle:skill` 监听里调 `scheduleSkillVoice(payload)`：`voice === true && manual === true` 才进，延迟 `VOICE_DELAY_MS = 120`（让释放音先出声），`destroy()` 清定时器 + `voicePlayer.destroy()`。

`combatlogic.js::useSkill(skillType, opts = {})` → `_useSkillImpl` → `useSkillMultiEnemy`，`opts.manual` 缺省 `true`（UI 按钮 / 测试直接调算手动；自动战斗 / 程序调用传 `{ manual: false }`，不朗读也不显示横幅）。`battle:skill` payload 新增 `voice`（`SKILL_FX.voice === true`）/ `voiceLine`（`fx.voiceLine ?? baseDisplayName ?? skillDisplayName`）/ `voiceUrl`（`fx.voiceUrl ?? null`）/ `manual`。

---

## 五、技能名横幅（Skill Callout）

语音配一个视觉锚点：释放瞬间画布上方中位弹出技能名（`voiceLine`），技能色描边（`B2D.elementColorHex(element)`，`battle2d-fx.js` 导出），从 1.3× 缩到 1.0×（300ms）停 600ms 后上浮 40px 淡出（600ms）。实现放 `battle2d-ui.js`（和飘字同层，HTML 元素叠画布，`.q-skill-callout` 单例——新的顶掉旧的），由 `battle:skill` 事件驱动，**`manual !== false && voiceLine` 非空时显示**。普攻（`voiceLine: null`）不显示。**S6a 起显示条件和「念不念名」（`payload.voice`）解耦**：17 个只喝声的技能横幅照常；`voiceLine` 带 TTS 韵律标点（！……。），横幅用 `calloutText()` 去掉——只留汉字 / 字母 / 数字。

**绑定时机**：`battle2d-ui.js` 是经典脚本，而 `index.html` 里 `event-manager-browser.js` 是 `<script type="module">`（延迟到所有经典脚本之后执行）——`battle2d-ui.js` 加载时 `window.eventManager` 还不存在。所以监听必须由 `game.js::initAfterLogin` 显式绑：`this._bindSkillCalloutListener(window.eventManager)`（幂等；换 `em` 时解绑旧的）。模块级「若全局 `eventManager` 已存在就绑」只是给沙箱 / 其它加载顺序兜底。

---

## 六、分步落地

每步独立可上线、TDD 红→绿、文档同 commit。

| 步 | 内容 | 改动面 | 验收 |
|---|---|---|---|
| **S1 音效修复**（无新资产）✅ 2026-12-20 已落地 | ① `recovery` 补键；② `battle:skill` payload 加 `imageId` + `soundId` + `motion`（从 `SKILL_FX`），`AudioManager` 优先 `soundId`；③ `battle:damage` 接 `hit-impact` / `critical-explosion`（80ms 去重）；④ 补 `battle:dodge-success` / `shield-break` / `kill` 事件 + 监听，`battle-end-sound` 叠在 victory / defeat 前；⑤ 删 mixkit 24 处 | `SkillFx.js`（新）、`combatlogic.js`、`game.js`、`AudioManager.js`、`game-metadata.js`、`realmSkillSystem.js`、`index.html`、`eslint.config.js`、`tests/utils/loadRealGame.js` | 6 个恢复技能播 `skill-heal-sound`；6 个零引用 wav 全部有触发点；`audit` 无 mixkit；`SkillFx.test.js` 18 条（新）+ `AudioManager.test.js` +11 + `combatlogic.test.js` +7 + `enemyHitCallback.test.js` +2；反向验证 19 组全红；`index.html` 20 个 `<audio>` 全部有引用（修前 6 个零引用） |
| **S2 语音 TTS** ✅ 2026-12-20 已落地 | `SkillVoicePlayer.js`（新）+ `AudioManager` 语音通道 + `useSkill(opts)` payload 加 `voice / voiceLine / voiceUrl / manual` + `settings.audio`（`defaultSettings` + `_ensureAudioSettings` + `setAudioSetting`）+ 设置弹窗（头像菜单 → 设置）+ 技能名横幅（`_bindSkillCalloutListener`） | `src/audio/SkillVoicePlayer.js`（新 263 行）、`src/audio/AudioManager.js`、`combatlogic.js`、`battle2d-ui.js`、`battle2d-fx.js`、`audio.js`（音量按 `settings.audio` 缩放）、`game.js`、`game-metadata.js`、`index.html` | 手动释放技能：payload `voice: true` + 120ms 后 TTS 朗读技能名（本机 Chrome 3 个 zh-CN 音色实测 `onstart` 压 BGM 0.25 → 0.075、`onend` 恢复）；横幅按元素描边（重击 = wind `#81c784`）；`voiceMode='off'` / `manual:false` / 普攻 → 不读不显示；老存档无 `settings.audio` → 补默认且 `afkTime` 等自定义值保留；新号 + 老号 Playwright 实机零 pageerror。单测：`SkillVoicePlayer.test.js` 23 条（新）、`AudioManager.test.js` 30 → 38、`combatlogic.test.js` 27 → 31、`battle2d-ui.test.js` 10 → 16、`SkillFx.test.js` 18 → 23、`game.test.js` 43 → 54、`audio.test.js` 7 条（新）；逆向验证 41 组全红（§九） |
| **S3 运动模式（纯程序，无新资产）** ✅ 2026-12-20 已落地（§十） | `playSkillAnimationByMotion`：projectile（图标当飞行物）/ rush-multi / sword-rain；`useSkill` 改调它；非伤害技能结算后 `playCastAnimation`（cast-aura / cast-heal / cast-self）；`qfacing.peekTex` 同步读已到纹理；`createBattleScene` 预热已装备技能图标（并入 `Promise.all`，慢网也要等到） | `battle2d.js`、`combatlogic.js`、`qfacing.js`、`tests/utils/loadBattle2d.js`、`tests/utils/loadRealGame.js` | 24 个技能 = 3 projectile + 2 rush-multi + 1 sword-rain + 18 cast，6 种运动模式各不相同；回调时序（hit / end）不变；`battle2d.test.js` 42 → 61、`combatlogic.test.js` 31 → 36；逆向验证 58 组全红（§十.5）；实机抓到 1 个竞态（图标预热不等，§十.3）；新号 + 老号 Playwright 零 pageerror |
| **S4a 命中特效（13 张图 + 灵宠 / 敌人命中链路）** ✅ 2026-12-20 已落地（§十一） | 13 张 `fx-*-cut.webp` + `chroma_fx.py`；`qart.js::FX_ART / fxUrl`；`battle2d.js::spawnFx`（贴图 → Sprite，没图 → Graphics 替身）+ `hitFx`（灵宠→敌人 `fx-slash` 灵宠色 + 受击，暴击叠 `fx-ring`；敌人→玩家 `fx-burst` 红 0.7× + 闪白，BOSS 1.4× + 抖屏，暴击叠 `fx-pillar`；闪避不放）；`playPetAttackAnimation / playEnemyAttackAnimation` 接 opts；预热 4 张命中贴图；`ELEMENT_COLORS.thunder` | `qart.js`、`battle2d.js`、`combatlogic.js`、`battle2d-fx.js`、`scripts/art/build_assets.py`、`scripts/art/chroma_fx.py`（新）、`Images/qstyle/fx-*-cut.webp`（13 新）、`docs/art.md` §4.9、`tests/regression/artSlots.test.js` | 玩家：「宠物和敌人攻击没有特效」→ 每次命中都有贴图光效 + 受击；`audit-images --missing` 0；贴图没到 / 场景没就绪自动退回 Graphics（链路不断）；`battle2d.test.js` 61 → 77、`combatlogic.test.js` 36 → 44、`battle2d-fx.test.js` 2 → 3；逆向验证 §十一.4；新号 + 老号 Playwright 零 pageerror（真实纹理 944×900 / 1326×709 等） |
| **S4b 技能光效叠贴图** ✅ 2026-12-21 已落地（§十二） | **两层叠加、不替换**：① motion 默认层（A/B 层 7 张，tint = 元素色）——projectile 落点 `fx-burst` / rush-multi 每斩 `fx-slash` / sword-rain 落完每个敌人 `fx-ring` / cast-aura `fx-aura` / cast-heal `fx-sparkle` / cast-self `fx-array`；② `fxKey` 专属层（C 层 6 张 + `fx-pillar`，**不 tint**，只在命中 / 起手帧放一次，挂点表 `FX_ANCHORS`）——13 `thunder` / 21 `pillar` / 11、19 `lotus` 头顶 / 8 `wing` 背后 / 12 `clone` / 16 `fire-pillar` 脚下 / 20 `thunder` / 24 `taiji` 脚下。已装备技能的默认层 + 专属层跟图标一起预热（第一次释放就是真图）。**顺带修 S3 遗留**：`combatlogic` 的 `effectColor` fallback 蓝 → 贴图 / Graphics 按元素色（fire 橙红、thunder 金黄、metal 银白……） | `battle2d.js`（+83 / −6 行）、`battle2d-fx.js`（`elementRgb`）、`src/combat/SkillFx.js`（9 个 `fxKey`）、`tests/combat/battle2d.test.js`、`tests/combat/battle2d-fx.test.js`、`tests/combat/SkillFx.test.js` | 13 张图全部有归属（7 默认 + 6 专属；`fx-pillar` 两用）；`battle2d.test.js` 77 → 86、`battle2d-fx.test.js` 3 → 4、`SkillFx.test.js` 23（fxKey 契约从「全 null」改为 9 个技能的具体值）；贴图没到 → Graphics 替身、key 未登记 → 不放专属层（链路不断）；新号 + 老号 Playwright 零 pageerror，真放：重击 `fx-burst 0xff5722` 真 Sprite、紫焰掌 3 slash + 1 thunder、鸿蒙紫气 ring 1614px + pillar 720px |
| **S5 预录语音 + 每技能音效** ✅ 2026-12-21 已落地（§十三）；预录 wav 部分已被 S6a 替代 | 24 条预录语音（Windows SAPI zh-CN → wav，`gen-skill-voice.{mjs,ps1}`）+ 24 条程序合成每技能音效（`gen-skill-sfx.mjs`）；`SKILL_FX[imageId]` 增 `voiceUrl` + `soundId: 'skill-sfx-<imageId>'`；`index.html` 增 24 个 `<audio id="skill-sfx-N">`；`AudioManager.knownSkillSounds` 覆盖 24 个新 id + 旧 7 个共享 id | `assets/audio/voice/skills/`（24 wav）、`assets/audio/skills/`（24 wav）、`src/combat/SkillFx.js`、`index.html`、`src/audio/AudioManager.js`、`scripts/audio/`（3 脚本）+ 3 个测试文件 | 24 条 `voiceUrl` 文件存在（RIFF/WAVE、非静音、时长 1.11~1.65s、内容两两不同）；24 条 sfx 与 `index.html` / `AudioManager` 白名单 / 脚本合成结果逐字节一致；`voiceMode='both'` 播 `<audio><source type="audio/wav">` 不走 TTS；`voiceMode='clip'` 由 `SkillVoicePlayer` 既有测试锁住；`SkillFx.test.js` +8、`AudioManager.test.js` +3；RV 29 / 29 红；全量 1488 / 1488 |
| **S6a 男女声 + 台词 + 喝声层** ✅ 2026-12-21 已落地（§十四） | 三轮试音结论：**TTS 念得出「像」，念不出「喊」**（文本加「哈」/ 参数推极限 / 后期压缩过载混响都补不了气势）→ 分层：**喝声层**用真人录音（`src/audio/GruntBank.js`，素材位留空、没登记静默）+ **念白层**只给 7 个大招、按性别选音色。`SKILL_FX[imageId]` 的 `voiceUrl` → `voiceKey`（逻辑层不知道性别）+ 24 句 `voiceLine`（TTS 韵律标点）；`SkillVoicePlayer.clipUrlFor(key, gender)`；`AudioManager.playerGender()` 读 `game._user.gender`（和立绘同源）+ `playGrunt(type)`；横幅条件 `voice` → `voiceLine` + 去标点；`combatlogic.js` payload `voiceUrl` → `voiceKey` | `src/audio/GruntBank.js`（新）、`SkillVoicePlayer.js`、`AudioManager.js`、`src/combat/SkillFx.js`、`combatlogic.js`（1 字段）、`battle2d-ui.js`、`scripts/audio/gen-skill-voice.mjs`（改 edge-tts）、`assets/audio/voice/skills/{m,f}/`（14 mp3）+ 5 个测试文件 | `clipUrlFor` 男 / 女 / 缺省路径；payload 带 `voiceKey` 不带 `voiceUrl`；男女按 `_user.gender` 切 `m/` `f/`；S6a 时 7 个大招 `voice=true`（**2026-12-23 起 24 个全念，见 §十六**）；24 句 `voiceLine` ≤ 6 字只含中文 + 韵律标点、男女同文；14 条 mp3 真实存在；`GruntBank` 清单为 0 → 不建 `<audio>`、登记后随机播 `grunt/<g>/<type>-<n>.wav`（音量 = `sfxVolume × 0.9`，普攻 / 非手动也播）；横幅 `voice=false` 照常 + 去标点 + `voiceLine=null` 不显示；RV 见 §十四 |
| **S7 普攻强化包** ✅ 2026-12-22 已落地（§十五） | 玩家原话「不要直来直去」的高频来源是**普攻**：24 个技能有 6 种运动 + 两层光效（S3/S4b），普攻还是裸冲刺。补齐 4 条链路——玩家普攻（单敌 / 多敌）冲程拖尾 + 命中帧 `fx-slash`（青白灵气色，暴击叠金 `fx-ring`）、敌人冲程暗红拖尾、灵宠冲程灵宠色拖尾（低挂点）；`_b2dTrail` 加 `yRatio` 挂点参数 + `trail` tag + 无 `_b2dState` 静默防御（最小战斗壳不炸）；`game.js::attackEnemy` 把 `playerResult.data.isCrit` 透传给 `playAttackAnimation` 第三参 `{ crit }` | `battle2d.js`（+65/−11）、`game.js`（+3）、`tests/combat/battle2d.test.js`（+4）、`tests/regression/enemyHitCallback.test.js`（+1） | TDD 红→绿（玩家普攻 2 条首轮红；敌人 / 灵宠条目补红验证）；`enemyHitCallback` 最小壳 12 条曾因 `_b2dTrail` 直读 `_b2dState` 全红——防御修复后 16/16；crit 透传条目补红验证（撤透传 → 红 → 恢复）；回归 `battle2d` 90 / `battle2d-fx`+`ui`+`combatlogic` 163 / `enemyHitCallback` 15 全绿；`battle2d.test.js` 86 → 90；RV 见 §十五 |

S1 和 S2 对应玩家诉求的前半句（声音），S3 + S4 对应后半句（特效）。**S3 是「不再直来直去」的最小闭环**——不等出图就能让 24 个技能动起来。

---

## 七、测试计划（文件名 = 被测源码名）

| 测试文件 | 锁的契约 |
|---|---|
| `tests/combat/SkillFx.test.js`（新） | 24 棵树每个 `imageId` 都有 `SKILL_FX` 条目；`motion ∈ MOTIONS`；`soundId` 对应的 `<audio id>` 在 `index.html` 里存在；`fxKey` 若非 null 则 `fx-<key>` 在 `qart.js::FX_ART` 里登记（S4b 起为 9 个技能的具体值，见下）；`getSkillFx(未知)` 返回 `SKILL_FX[0]` |
| `tests/audio/AudioManager.test.js`（扩） | `soundId` 优先于 type fallback、优先于 `soundUrl`；不认识的 `soundId` 回落；`recovery` → `skill-heal-sound`（含 `skillSoundMap.recovery` 键）；`battle:damage` crit → `critical-explosion`、red / white → `hit-impact`、green 不响、同帧去重（80ms）；`battle:dodge-success` / `shield-break` / `kill` 各播对应音；`battle:dodge`（姿态激活）**不**播；victory / defeat 前 `battle-end-sound` 先出 150ms，`destroy()` 取消延迟 |
| `tests/audio/SkillVoicePlayer.test.js`（新，23 → **24**，S6a +1） | 假 `speechSynthesis`：`speak` 调 `SpeechSynthesisUtterance(lang='zh-CN')`、`voice` 只取 zh（优先精确 `zh-CN`）；无 zh 音色不发声（返回 false）；新 speak 先 `cancel`；`onstart` 压 BGM 30%、`onend` 恢复，**恢复目标优先 `getBgmVolume()`**（实机竞态）；超时 `max(1200, 字数×260ms)` 恢复（fake timers）；1.5s 节流 + `{force}` 绕过；`stop()` / `destroy()` 清监听；`clipUrl` 走 `<audio>`（mime 按扩展名）不走 synth，`clip` 模式无地址回落 TTS；`voiceMode='off'` 不发声；`setSettings` 热更新。**S6a**：`clipUrlFor(key, gender)` / `genderKeyOf` / `VOICE_CLIP_DIR`——男 / 缺省 / `''` → `m`、女 → `f`，路径 `assets/audio/voice/skills/<g>/<key>.mp3`；`null` / `''` / 非字符串 → null |
| `tests/audio/AudioManager.test.js`（30 → 38 → 41 → **43**，S5 +3 / S6a 净 +2） | `init()` 构造 `voicePlayer`（settings 来自 `persistentState.settings.audio`，缺省 `off`）并注入 `getBgmVolume`（实时读 `bgmVolume`）；`battle:skill` 且 `voice===true && manual===true` → 120ms 后 `speak(voiceLine)`；`voice=false` / `manual` 缺省 / `manual:false` 各自隔离不读；`voiceMode='off'` 时 `speak` 返回 false 而 SFX 照常；`voiceLine` 缺省回落 `skillName`；无 `speechSynthesis` 不炸；`destroy()` 清定时器 + 销毁 voicePlayer；`syncVoiceSettings()`。S5：payload `soundId='skill-sfx-13'` → `playSound('skill-sfx-13', 0.8, 300)`；`knownSkillSounds` = 24 个 `skill-sfx-1..24` + 旧 7 个共享 id。**S6a（S5 的 clip 用例改写 + 喝声层 +2）**：payload 只带 `voiceKey` → 男 `_user.gender='男'` 建 `<audio>` src `…/m/skill-13.mp3`、女 `…/f/skill-13.mp3`、无性别缺省男（`<source type="audio/mpeg">`、`synth.speak` 不调、SFX 照常）；没 `voiceKey` → `speak(text, { clipUrl: null })` 且不建 `<audio>`；**喝声层**——`GRUNT_MANIFEST` 全 0 → `playGrunt` 返回 false、`battle:skill` 不建 `<audio>`、SFX 不受影响；登记 `m.attack=3` / `f.defense=2` + `_gruntRng` 固定 → `attack` 第 2 条 `grunt/m/attack-2.wav`（`<source type="audio/wav">`、音量 = `sfxVolume 0.5 × 0.9`）、女 `defense-2`、女 `attack` 没登记 → false；事件路径普攻（`voice=false`）+ `manual:false` 也播喝声 |
| `tests/audio/audio.test.js`（新，7 条） | `getAudioSettings()`；`playSound('battle-music')` 用 `bgmVolume`；其它 SFX = `volume × sfxVolume / 0.8`；`playSkillSound` 音量 = `sfxVolume`；没有 `settings.audio` 时和以前完全一样（`sfxVolume` 默认 0.8 → 系数 1） |
| `tests/combat/combatlogic.test.js`（扩） | `battle:skill` payload 新增 `imageId` / `soundId` / `motion`（`toMatchObject`，旧断言不破坏）；**S2：`voice` / `voiceLine` / `manual`；`opts.manual` 缺省 true、`{manual:false}` 透传；`SKILL_FX.voiceLine` 优先于 `baseDisplayName`；普攻 `voice=false`**；**S6a 改写 2 条既有断言**：重击（1）`payload.voice=false`（~~S6a 起只喝声~~ **2026-12-23 起改 true，全念**）、`voiceLine='重击！'`、`voiceKey='skill-1'`、**`voiceUrl` 为 undefined**（字段已删——逻辑层不知道性别）、`soundId='skill-sfx-1'`；紫焰掌（13）`voice=true` + `voiceKey='skill-13'`；「表里有 voiceLine / voiceKey 时优先」用例临时覆盖 `voiceKey='heavy_strike'` 后 `finally` **还原原值**（不再 `delete`）；普攻 `voice=false` 且 `voiceKey=null`；沙箱默认加载 `SkillFx`（`loadRealGame`）；技能路径三处 `emitBattleFxEvent`（闪避 / 击杀 / 护盾破，真实 `triggerEnemyCounterattack`）；非伤害技能调 `playCastAnimation(motion, …)`（S3） |
| `tests/combat/battle2d-ui.test.js`（10 → 16） | **S2 横幅**：文本 / class / 元素描边色（fire → `#e57373`、ice → `#64b5f6`、缺省墨色 `#3b2f2f`）、挂 `#battle-scene-container` 顶部中位；动画阶段（300ms 缩放 / 600ms 保持 / 600ms 上浮淡出，总时长后移除）；单例（新的顶掉旧的）；容器不在不炸；`_bindSkillCalloutListener(em)`：幂等；换 em 解绑旧的；`loadBattle2d({ eventManager: true })` 注入最小 pub/sub。**S6a 改写事件驱动用例**：显示条件 = `manual !== false && voiceLine` 非空——`voice=false` + `voiceLine='铁布衫。'` 照常显示且文本 **`'铁布衫'`**（去标点）、`'回春术……'` → `'回春术'`、`'寂灭一击！'` → `'寂灭一击'`；普攻 `voiceLine=null` 不显示（不能渲染成空横幅）、`manual:false` 不显示（**同时断言「元素没被换」**——单例会掩盖误显示） |
| `tests/regression/enemyHitCallback.test.js`（扩，S7：14 → **15**） | 普攻路径（`game.js::attackEnemy` → 敌人回合碰撞回调）三处 `emitBattleFxEvent`：击杀 / 闪避 / 护盾破。**S7**：玩家普攻暴击 `crit` 透传表现层（`playAttackAnimation` 第三参 `{ crit }`，暴击 `{crit:true}` / 未暴击 `{crit:false}` 不是 undefined）；最小战斗壳（无 `_b2dState`）驱动真实动画不炸（`_b2dTrail` 静默跳过） |
| `tests/combat/battle2d.test.js`（42 → 61 → 77 → 86 → 90 → 93 → **94**，S3 +19 / S4a +16 / S4b +9 / S7 +4 / **2026-12-26 敌人动画独立锁 +1**；`combatlogic.test.js` 同日 64 → 66 → **67** = 连点守卫 +2、反击窗口放行 +1；复现三件套 `repro-defense-then-attack.test.js` +3：逻辑层 / 表现层 / AudioManager 音频层） | **S3**：① 分发——三种伤害 motion 各自的 `onHit` / `onComplete` 恰好一次且顺序 hit→end（`_b2dTick` 推帧 + `Date.now` 假时钟）；`fx` 参数按引用原样透传（`toBe(SkillFx.getSkillFx(id))`，不往表行里写字段）；`melee` / 未知 motion → 旧冲刺；场景未就绪 → 同步回调返回 `false`；② projectile——玩家全程不动、Sprite 从玩家躯干出发（首帧位置）、落点 = 敌人躯干、暴击 tint `0xffd54f`、拖尾圆点带 `trail` 标签、极端掉帧（一帧跳 2 秒）hit 仍恰好一次、图标贴图没到 → Graphics 剑形替身；③ rush-multi——冲到 `0.72×` 停住（不穿过敌人）、三道 `slash` 标签、每道抖屏 `0.08/160`、hit 在第 1 道、回程是动画不是瞬移（中途帧 x 介于两者之间）、`b3d.isAttacking` 复位；④ sword-rain——≥8 把 `sword` 标签、`e.tx` 落在对应敌人附近、**两敌人 48px 时 spread ≤ 间距×0.9**（不串到邻座）、闪白、单敌人不抛；⑤ cast-*——三种各不移动玩家、不置 `isAttacking`、600ms 后 effects 清空、`cast-heal` 的 drop 在 p=1 时 alpha 全 0（曾经 >1）、未知 motion → `cast-self`、`restore()` 后 sprite.tint 回 `tintNow || baseTint`、场景未就绪返回 false；⑥ 预热——`createBattleScene` 后 `peekTex(图标)` 可同步读、**慢网（`loadBattle2d({ holdUrls })`）：图标没到之前 `isSceneReady` 不置 true**（实机老号竞态）、没装备 / 没 metadata 返回 `[]`。**S4a（+16）**：① `QArt.FX_ART` 13 键逐条 = `Images/qstyle/{key}-cut.webp`、`fxUrl` 未知 / null → null；场景就绪后 4 张命中贴图 `peekTex` 有值、`fx-lotus` 不预热；② `spawnFx`——已到 → `PIXI.Sprite`（`anchor 0.5/0.5`、`texture.url` 对、x / y / tint / scale / rotation 生效、进 `fxLayer`）、带 `fx` 标签 + `key`、中途 alpha 下降、dur 后 `destroyed` 且 `effects` 清空；没到 / 未知 key → Graphics 替身（`g.texture` undefined）不抛不返回 null、已登记 key 顺手 `loadTex`、未知 key 不发请求；场景未就绪（`b3d` null 或 `_b2dState` 未建）→ null **且不发加载请求**（早期 guard 不是靠 `pushFx` 兜底——那样会白白建一个 Graphics 再丢掉；逆向验证 B2 抓到的盲点）；③ `hitFx`——灵宠→敌人：`fx-slash` 落 `torso(enemy)`（= `_b2dSlash` 同一公式）、tint = 灵宠色、`hitAnim.kind 'enemy'`、`isEnemyHitAnimating`、不碰玩家；暴击叠 `fx-ring`；不给 tint → 白；敌人→玩家：`fx-burst` tint `0xff5252` 落 `torso(player)`、scale < 0.8、`hitAnim.kind 'player'`、敌人不受击、不抖屏、无光柱；BOSS：scale > 1.2 + `cameraShake(0.12, 200)` 恰 1 次；暴击叠 `fx-pillar` 落玩家 x、普通暴击不抖屏；目标不在场景 / 场景未就绪 / 无 opts 不抛；④ `playPetAttackAnimation(onHit, { target, crit, tint })`——35% 那一帧（第 3 帧 / 150ms）出 `fx-slash` + 目标受击，之前 1 帧都没有；回调恰 1 次；12 帧后 effects 清空、灵宠回 `homeX`；不传 opts → tint = `B2D.petColor` + 目标 = `battleEnemies[0]`（多敌人场景重建后验证）；`{ color: {r,g,b} }`（逻辑层 `executePetAttack` 实际传的）→ tint = `rgbToInt(color)` **优先于**场景里灵宠 actor 的 `info` 色（逆向验证 B32 抓到的盲点——沙箱里两者恰好同色，用一个不同的色才能区分）；`target` = 第二只 → 落第二只、不误伤第一只；无灵宠 → 同步回调**且仍放** `fx-slash`；⑤ `playEnemyAttackAnimation(hit, end, { crit, boss, hit })`——45% 那一帧（第 6 帧 / 300ms）出 `fx-burst` + 玩家闪白，之前没有；不传 opts 也放；end 后敌人回 `ex0`、`isAttacking false`；BOSS 放大 + 抖屏 1 次；`hit: false`（闪避）→ hit 回调照常但**无** burst / pillar / 受击 / 抖屏。**S4b（+9）**：① `B2D.MOTION_FX` 6 种 motion 各一张默认层、`B2D.FX_ANCHORS` 挂点表（thunder / pillar / wing / clone = torso、lotus = head、fire-pillar / taiji = feet），默认层 + 专属层都是 `FX_ART` 登记的键；② 预热——装备紫焰掌 → `fx-thunder` + `fx-slash` 跟图标一起到（`peekTex` 有值）、`fx-lotus` 不预热；装备丹火焚天 → `fx-fire-pillar` + `fx-array`；`skillFxUrls` 去重 / 没 metadata → `[]` / 没装备 → `[]`；③ rush-multi + thunder——250ms 还没斩、300ms 第 1 斩 = 命中帧：`fx-slash` 落敌人躯干（技能色、右倾 π/4、真 Sprite）+ `fx-thunder`（`0xffffff`、躯干、真 Sprite）；三斩共 3 slash（dur 220 < 斩间隔——按出现过的不同 Sprite 数）+ thunder 仍 1；`fxKey` null → 只有 slash ×3（默认蓝）；④ projectile——750ms 飞行中无 fx、850ms 落地 `fx-burst` 落敌人躯干（技能色 / 暴击金）且只放一次；⑤ sword-rain——1000ms 剑还在落无 fx、落完每个敌人 `fx-ring`（thunder 黄）+ `fx-pillar`（白，躯干）；两敌人各 2 个、光柱落在自己敌人的 x 上；⑥ cast-*——`fx-aura` / `fx-sparkle` 躯干、`fx-array` 脚下（技能色）；`cast-heal` + lotus → `fx-lotus` 头顶不 tint（没预热 → Graphics 替身不抛）；`cast-self` + fire-pillar → 脚下；+ wing → 躯干且 `zIndex < 0`（背后）；⑦ **元素色**——`fx.element` fire + color = fallback 蓝 → 默认层 `0xff5722`；color null → 按 element；显式非 fallback 的 color → 尊重调用方；未知 element → 原 cast 默认绿；`elementRgb` round-trip `rgbToInt` 回原色、未知 → null；⑧ 未知 fxKey → 不放专属层（默认层照常）、`taiji` 的 scale 按身宽 > 0.5、场景没就绪不抛。旧 cast-aura 测试的「光点」过滤加 `!e.fx`（贴图默认层不动，不算光点） |
| `tests/combat/combatlogic.test.js`（31 → 36 → **44**，S3 +13 / S4a +8） | 真实 `SkillFx` 表：`useSkill` 对 projectile / rush-multi / sword-rain 三种伤害技能调 `playSkillAnimationByMotion(motion, fx, isCrit, color, hitCb, endCb, imageId)`——`motion` 与表一致、`fx` 是表里的同一行、`imageId` 单独作第 7 参；伤害技能**不**调 `playCastAnimation`；非伤害技能按表调 `playCastAnimation(motion, fx, null)` 且**不**调伤害动画；有 `defenseBonus` 的技能同帧进防御（`playDefenseAnimation`）**且**施法动画仍出；`playCastAnimation` 不存在（旧表现层）不抛；普攻（`imageId 0` / `melee`）走旧冲刺；灵力不足 / 不在战斗中 → 两个动画都不调；回调契约——`hitCb` 写回 hp、`endCb` 触发反击（和 S1 之前一致）。**S4a（+8，真实 `triggerEnemyCounterattack` / `executeSingleEnemyAttack` / `executePetAttack`）**：敌人回合 `playEnemyAttackAnimation(hit, end, { crit, boss, hit })` 三项都来自 `calculateEnemyAttack` + `transientState.enemy`（`toEqual` 全等）；普通敌人 = `{ false, false, true }`；闪避 → `hit: false` 且回调里 `showDodge` + 不扣血；旧表现层只收 `(hit, end)` 不抛且回调里结算 80 hp；多敌人 `executeSingleEnemyAttack(i)`——`boss` 看 `enemies[i].isBoss` **不是** `transientState.enemy`、动画期间 `battleScene.enemy` 临时指向攻击者、`endCb` 后恢复、第二只闪避 → `hit: false`；灵宠 `playPetAttackAnimation(onHit, { target, crit, color })`——多敌人 `target` = `battleEnemies[目标下标]`（不是 `enemy`）、`crit` = `isCrit`、`color` 是 `pets[i].color` **同一个对象**；单敌人 `target` = `battleScene.enemy`、多敌人 `battleEnemies` 缺下标回落 `enemy`；`battleScene` 为 null → `target` undefined 不抛、同步回调里写回 hp |
| `tests/combat/battle2d-fx.test.js`（2 → 3 → **4**，S4a +1 / S4b +1） | `createSpriteFx` 有纹理建 Sprite、无纹理回退 Graphics；每个进 `st.effects` 并在时长后销毁。**S4a**：真实 `SKILL_FX` × 真实 `ELEMENT_COLORS`——每个非 null `element` 都 `elementColorHex` 出非 fallback 色（≥6 种）、`thunder` = `lightning`、未知 → fallback / 自定义 fallback。**S4b**：`elementRgb`——每个元素 → `{r,g,b}` 0~1，round-trip `rgbToInt` 回的色 = `elementColorHex`（同一张表）；`thunder` = `lightning`；未知 / null / undefined → `null` |
| `tests/combat/SkillFx.test.js`（23 → 31 → **37**，S4b 改 1 条 / S5 +8 / S6a 净 +6） | `fxKey` 契约：9 个专属技能 `{ 13: thunder, 21: pillar, 11: lotus, 19: lotus, 8: wing, 12: clone, 16: fire-pillar, 20: thunder, 24: taiji }`（`toEqual` 全等），值不带 `fx-` 前缀，且 `fx-<key>` 必须在 `qart.js::FX_ART` 登记；普攻 `fxKey: null`。S5：24 棵树 `voiceKey` 齐全（普攻 null）；`soundId` ×24 两两不同 = `skill-sfx-<id>`，`index.html` 每个 `<audio id="skill-sfx-N">` + `<source … type="audio/wav">`、目录只有这 24 个；`assets/audio/skills/*.wav` 与 `gen-skill-sfx.mjs::buildSkillSfx` 逐字节一致；`AudioManager.knownSkillSounds` 覆盖全表；2 个生成脚本在仓库（S5 的 `.ps1` 已删）；旧 7 个共享 `<audio id>` 仍在。**S6a（净 +6 = 新 describe 9 条 − S5 块 4 条 `voiceUrl` 旧用例改写合并 + 1）**：① `voiceKey` ×24 = `skill-<id>` 且表里**没有** `voiceUrl`；② 24 句 `voiceLine`：非空、去标点后 1~6 字、只含中文 + 韵律标点（`！。……—`）、攻击系全以 `！` 收、恢复系至少 1 句 `……` 收；③ `voice=true`（~~S6a 恰好 `[13,16,17,19,21,22,24]`~~ **2026-12-23 起恰好 [1..24]，普攻 0 false**）；④ `clipUrlFor` 男 / 女 / 缺省 / 空 key；⑤ clip：`m/` `f/` 各恰好 24 个 mp3（~~7 个~~ **2026-12-23 全念**）（`toEqual`——多 / 少都红）、> 2KB、mp3 文件头、S5 的 `skill-1.wav` 已删；⑥ `GruntBank`：`GRUNT_TYPES`、`urlFor` 路径 + 超出登记数 / 不认识的 type / 性别隔离 → null；⑦ `pickUrl` rng 边界（0 → 第 1 条、0.999999 → 第 N 条）、`countFor`；⑧ `GRUNT_MANIFEST` 结构（男女 × 四系整数 ≥ 0）**且与目录一致**（说有 N 条 → 目录里恰好 `type-1..N.wav`；说 0 → 目录里没有该 type；目录里不许有未登记的 type） |
| `tests/art/artSlots.test.js`（现有） | `audit-images --missing` 为 0（`FX_ART` 的 `图待出` 豁免生效） |

---

## 十四、S6a 实施记录（2026-12-21）：男女声 + 台词 + 喝声层

目标：玩家反馈 S5 的预录语音「偏平淡，没有真实游戏里的战斗感」，要「声临其境」且「分男女」。本节记录**三轮试音的结论**（为什么最终是分层方案）、实现、以及**真人素材怎么录**。

### 1. 三轮试音：TTS 的上限在哪

| 轮 | 变量 | 样本 | 结论 |
|---|---|---|---|
| 1 | 音色（Yunjian / Yunxi / Xiaoxiao / Xiaoyi）× 台词「技能名！」 | 8 条 | 神经音色比 SAPI 自然，但都是「朗读」 |
| 2 | A 文本层（`寂灭一击——哈！` / 纯 `哈！` / 长拖）、B 参数层（rate +25% / pitch +8Hz / 慢 + 低）、C 女声、D 恢复系气声 | 14 条 | **B2（rate +25% + pitch +8Hz）比 A 组好**——「用力感」来自音高上扬 + 节奏紧；**A2 / A4 的「哈」没有气势**——TTS 是在「念一个写哈的字」 |
| 3 | 后期链：压缩 → tanh 过载 → 低频增强 → 混响 → 前置气声 + 低频冲击；3 连发 | 10 条（44.1kHz wav） | **后期处理没有帮助**——「喊」的物理本质（气流冲击 / 声带收紧 / 音量爆发）不是 EQ 能伪造的 |

**结论**：TTS 念得出「像」，念不出「喊」。真实动作游戏的战斗语音是两种素材混用——**喝声层**（「哈！」「嘿！」「呃啊！」无语义发力声，真人录音，每次攻击随机播）+ **台词层**（技能名念白，只给大招）。喝声层气势来自这里；TTS 只负责「念得像」的那部分。

### 2. 实现（改动面）

| 层 | 改动 | 文件 |
|---|---|---|
| 数据 | `SKILL_FX[id].voiceUrl`（绝对路径）→ **`voiceKey: 'skill-<id>'`**（24 棵树，普攻 null）；新增 **`voiceLine`** 24 句（TTS 韵律标点）；**`voice` 只有 7 个大招 true**（13 / 16 / 17 / 19 / 21 / 22 / 24：每系最高阶 + 攻击系多 2 个高阶），其余 17 个 false = 只喝声 | `src/combat/SkillFx.js` |
| 逻辑 | payload `voiceUrl` → `voiceKey`（1 个字段；**逻辑层不知道性别**——它不读 `_user`） | `combatlogic.js` |
| 念白 | `clipUrlFor(voiceKey, gender)` → `assets/audio/voice/skills/{m\|f}/<key>.mp3`；`genderKeyOf('女')='f'` 其它 `'m'` | `src/audio/SkillVoicePlayer.js` |
| 喝声 | **新模块 `GruntBank`**：`GRUNT_TYPES` / `GRUNT_MANIFEST`（男女 × 四系各有几条）/ `urlFor` / `pickUrl(type, gender, rng)` / `countFor`——纯数据 + 纯函数，**清单为 0 时一切返回 null**（素材后补、游戏照常） | `src/audio/GruntBank.js`（新） |
| 接线 | `playerGender()` 读 `game._user.gender`（和立绘 `qart.js::heroUrl` 同源）；`scheduleSkillVoice` 用 `voiceKey` 拼 clipUrl；**`playGrunt(skillTreeType)`** 每次 `battle:skill` 都调（普攻 / 非手动也播；和「念不念名」无关），动态建 `<audio>` 直出（不压 BGM——喝声是 SFX 层）、音量 = `sfxVolume × 0.9`、`_gruntRng` 可注入 | `src/audio/AudioManager.js` |
| 横幅 | 显示条件 `voice===true` → **`voiceLine` 非空**（17 个只喝声的技能横幅照常）；`calloutText()` 去韵律标点 | `battle2d-ui.js` |
| 素材 | `gen-skill-voice.mjs` 改调 **edge-tts**（微软 Edge 神经音色，pip 包；只在生成时联网）：男 Yunjian（攻击 / 特殊）/ Yunxi（防御 / 恢复）、女 Xiaoxiao（攻击 / 防御）/ Xiaoyi（恢复）；按系 rate / pitch（攻击 +25% / +8Hz = 试音 B2）；5 次重试 + 间隔（服务端限流 `ConnectionClosedBeforeAudio`）；**删 S5 的 `gen-skill-voice.ps1` + 24 条 SAPI wav** | `scripts/audio/gen-skill-voice.mjs`、`assets/audio/voice/skills/{m,f}/` |

素材数字（`.oc-tmp/s6a-doc-facts.mjs`）：14 条 mp3（男女各 7）共 **138.1KB**（m 74.5 / f 63.6，单条 6.5~13.9KB）——S5 的 24 条 SAPI wav 是 1422.3KB。

24 句台词（男女同文异演——横幅只有一个来源；标点是给 TTS 的韵律提示，横幅去掉）：

| 系 | 演法 | 台词 |
|---|---|---|
| 攻击 | 短喝，尾音下压 | 重击！· 气刃斩！· 玄剑诀！· **紫焰掌！**· **寂灭一击！**· **鸿蒙紫气！** |
| 防御 | 沉稳，气声 | 铁布衫。· 真气护盾。· 灵甲术。· 金光护体！· 五行神护！· **混沌神盾！** |
| 恢复 | 轻缓，拖尾 | 耐力恢复……· 回春术……· 春风化雨。· 涅槃之光！· **彩羽凰涅槃！**· 天道神佑！ |
| 特殊 | 念白式 | 武者直觉。· 追风步！· 分身术！· **丹火焚天！**· 神识感应。· **万象归一！** |

（粗体 = `voice: true` 的大招，7 句。）

### 3. 单测（TDD 红 → 绿）

- 首轮 **8 红**（`GruntBank` 不存在、`voiceKey` / `voiceLine` 没填、`voice` 18 个没改、mp3 没生成）+ 28 绿 → 实现后 `SkillFx.test.js` 31 → **37**（净 +6：新 describe「S6a 男女预录语音」5 条 + 「S6a 喝声层」4 条，减去 S5 块 4 条 `voiceUrl` 旧用例被改写合并；数字由 `.oc-tmp/count-s6a.mjs` 产出）、`AudioManager.test.js` 41 → **43**（S5 clip 用例改写 + 喝声层 +2）、`SkillVoicePlayer.test.js` 23 → **24**（+1）、`combatlogic.test.js` 改写 3 条（条数不变 52）、`battle2d-ui.test.js` 改写 1 条（条数不变 16）。5 个文件合计 **163 → 172**（干净树）；全量 **1488 → 1497**（+9，干净 worktree，61 文件，12s）。明细见 §七。
- 写测试时抓到的坑：① 横幅是单例——`voice=false` 的技能若误不显示，用例里「元素没被换」的断言会掩盖，所以每次都要比 `textContent`；② `SkillVoicePlayer` 1.5s 节流——连续 emit 前要推进时间，否则第二个 clip 不建；③ `urlFor('attack', 1)` 在清单为 0 时返回 null 是**正确**行为，测试要先登记再断言路径；④ 逆向验证抓到一个盲区——「payload 不带 `skillTreeType`（普攻路径的真实形态）→ 缺省 `attack`」这条接线，事件用例原来显式传了 `skillTreeType`，撤掉 `|| 'attack'` 不红；补了一条不带该字段的 emit 断言（同用例内，条数不变）。⑤ RV 脚本本身的两个 bug（撤销时写回了被 mutate 的 buffer；`addFile` 收到函数没调用）让第一轮 10 组假 MISS + FINAL 1 红——修脚本后**完整重跑**，不信局部补跑。
- 逆向验证 **54 组：53 红 / 1 控制组**（`V11` 春风化雨 `。`→`……` 是演法细节、测试故意不锁）。覆盖：`voiceKey` 漏填 / 指错 / 普攻也填 / `voiceUrl` 残留、`voiceLine` 非法标点 / 超长 / 攻击系尾标点 / 恢复系拖尾、念名名单多 1 / 少 1、`GruntBank` 类型表 / `n` 上界 / 性别 / rng 取整 / type 校验 / 目录名 / 清单与目录漂移 / 孤儿素材 / 未登记 type、`clipUrlFor` 性别 / 扩展名 / 空 key / 目录、`AudioManager` 念白恒男 / 性别读错 / 喝声恒男 / 不用注入 rng / 不播 / 事件没接 / type 缺省 / 传错字段 / 音量不乘 / mime 写死 / 没登记也建 / 不 `play()` / 不传 `voiceKey`、payload 不带 `voiceKey` / 恒 null / `voice` 恒 true / `voiceLine` 不读表、横幅按 `voice` 门控 / 不去标点 / 空横幅 / 去掉汉字、mp3 删 2 / 孤儿 / S5 wav 残留 / 清空 / 假头、删 `GruntBank.js` / 生成脚本 / `.ps1` 复活。
- 主树全量 **1575 / 1575**（62 文件，含同事 WIP）；干净 worktree **1497 / 1497**（61 文件，12s——`.oc-tmp/full-s6a.mjs`）。

### 4. 真人素材录音指南（给开发者）

两套素材，**同名替换即生效，不改代码**。

> **录音进度（2026-12-30 首批 / 2026-12-31 更新）**：技能念白 24 × 男女（男声缺特殊系 6 句走 TTS）、普攻喝声 attack 3 × 男女已录完入库。战斗喊话素材（男入场 5 / 女入场 5 + 女胜利 3 / 怪物 5）**已接线**（2026-12-31 §二十：BarkBank 清单登记 13 条真人 wav，缺口走 TTS 合成；录音到货同名入库 + 改 `BARK_MANIFEST` 数字即取代合成音）。宠物语音拟声 + 一句话版未录——PetVoiceBank 接线完成，全 0 登记走 TTS 一句话版（`battle:pet-attack` 事件已挂）。入库用 `scripts/audio/import-voice.mjs`（m4a → 转码 / 裁静音 / 响度归一 / 按名归位）。
#### 4.1 喝声（GruntBank）—— 每次释放都播，优先录

**目录与命名**：`assets/audio/voice/grunt/<m|f>/<type>-<n>.wav`

| `type` | 对应技能系 | 怎么发声 | 条数建议 |
|---|---|---|---|
| `attack` | 攻击（重击 / 气刃斩 / 玄剑诀 / 紫焰掌 / 寂灭一击 / 鸿蒙紫气）+ **普攻** | 短促爆发：「哈！」「喝！」「嘿！」——**0.2~0.4s**，起音要快、尾音要收干净，不要拖 | 6~10 条（最常播，多一些防重复疲劳） |
| `defense` | 防御（铁布衫 / 真气护盾 / 灵甲术 / 金光护体 / 五行神护 / 混沌神盾） | 沉稳低喝：「嗯！」「呃——」带气压，**0.3~0.5s**，像绷紧身体 | 4~6 条 |
| `recovery` | 恢复（耐力恢复 / 回春术 / 春风化雨 / 涅槃之光 / 彩羽凰涅槃 / 天道神佑） | 长呼气：「呼——」「哈啊——」放松的吐气声，**0.4~0.7s**，不是喊 | 4~6 条 |
| `special` | 特殊（武者直觉 / 追风步 / 分身术 / 丹火焚天 / 神识感应 / 万象归一） | 短念白式喝声：「起！」「着！」或一声轻「喝」，**0.3~0.5s** | 4~6 条 |

**2026-12-23 更新**：喝声层收敛——只有普攻播喝声（技能念名了，不再叠发力声）。起步只需录 `attack` 2~3 条；`defense / recovery / special` 暂时用不上（清单填 0 = 静默，以后想用再录）。

**男女差别只在「音色 + 演法」** / 条数 / 文件名规则完全一样**：同一个 `attack-1.wav` 名字，`m/` 下是男声短喝、`f/` 下是女声短喝；女声不用刻意压低或模仿男声——**按各自最自然的发力声录**，游戏按 `_user.gender` 选目录。条数可以不一样（清单男女分开填）。

**录完后要做的唯一一件事**：改 `src/audio/GruntBank.js` 的 `GRUNT_MANIFEST`——

```js
export const GRUNT_MANIFEST = {
    m: { attack: 8, defense: 5, recovery: 4, special: 5 },   // ← 填实际条数
    f: { attack: 6, defense: 4, recovery: 4, special: 4 },
};
```

`tests/combat/SkillFx.test.js` 会校验清单与目录一致（说 8 条 → 目录里恰好 `attack-1.wav`…`attack-8.wav`），不一致测试红。没录的系填 0 就是静默。

#### 4.2 技能念白（预录 clip）—— 24 句 × 男女（2026-12-23 全念）

**目录与命名**：`assets/audio/voice/skills/<m|f>/skill-<imageId>.mp3`（14 个文件名现在已被 edge-tts 占位——**同名覆盖**）

| 文件 | 台词 | 演法 |
|---|---|---|
| `skill-13.mp3` | 紫焰掌！ | 短喝，掌风感 |
| `skill-17.mp3` | 寂灭一击！ | 低沉爆发 |
| `skill-21.mp3` | 鸿蒙紫气！ | 拉长「鸿蒙」再收「紫气」 |
| `skill-22.mp3` | 混沌神盾！ | 沉稳，带气压 |
| `skill-19.mp3` | 彩羽凰涅槃！ | 上扬，「涅槃」重读 |
| `skill-16.mp3` | 丹火焚天！ | 怒喝 |
| `skill-24.mp3` | 万象归一！ | 念白式，大气 |

其余 17 个技能念名 = 各自技能名（`SKILL_FX[].voiceLine`，韵律标点见 §四），同名规则 `skill-<imageId>.mp3`——**真人录音请覆盖全部 24 个**，不只是上面 7 个大招。

念白**不需要**改任何配置——`SKILL_FX.voiceKey` 已指向 `skill-<id>`，`clipUrlFor` 只认路径。以后想加普通技能的念白（让 18 个 `voice: false` 的也念），把对应 `voice` 改 true + 放 mp3 即可。

#### 4.3 录音规格

| 项 | 要求 | 为什么 |
|---|---|---|
| 格式 | **wav**（念白可以 mp3）或 mp3；`<source type>` 按扩展名自动给 | `SkillVoicePlayer.mimeFor` / `AudioManager.playGrunt` 按后缀判 mime |
| 采样率 / 位深 / 声道 | 任意（建议 44.1kHz / 16-bit / mono） | 浏览器 `<audio>` 直接解 |
| 响度 | **峰值 −1 dBFS 左右，条与条之间响度一致**（不要一条大一条小） | 喝声固定 × `sfxVolume × 0.9`，没有 AGC |
| 静音 | 首尾各留 ≤ 50ms；不要超过 100ms | 喝声要在按下按钮的瞬间出声，前置静音 = 延迟感 |
| 底噪 | 录的时候关风扇 / 空调；手机录用「语音备忘录」贴近嘴 15cm | 后期不降噪 |
| 男女分开 | `m/` 放男声、`f/` 放女声 | 按 `game._user.gender` 选目录 |

**试听办法**：设置 → 语音 → 切到「仅预录」或「预录优先」，放一个大招（13 紫焰掌等）就能听到念白；喝声不需要设置，每次释放都会播（录完 + 清单改了之后）。

#### 4.4 验证清单（录完跑一遍）

```
node node_modules/vitest/vitest.mjs run tests/combat/SkillFx.test.js tests/audio/AudioManager.test.js
```
- `manifest 与目录一致` 绿 → 清单和文件对上了
- `大招 clip 素材` 绿 → 14 个 mp3 都在且 > 2KB

### 5. 遗留 / 说明

- **喝声素材现在是空的**（`GRUNT_MANIFEST` 全 0）——这是本轮的交付状态：接口、路径、清单、接线、测试全部就位，等真人录音。录之前游戏和 S5 一样可玩（大招念 TTS、普通技能不念）。
- `voiceMode` 默认仍是 `'tts'`：预录 mp3 要玩家切「仅预录 / 预录优先」才生效。喝声不受 `voiceMode` 影响（它是 SFX 层）。
- edge-tts 是**占位**：音色是神经网络的「念」，真人录音替换后才是最终效果。
- 没做 Playwright 实机探针（按团队决定）；真实 `<audio>` 自动播放策略（首次手势前 `play()` 被拒）由 `.catch(() => {})` 静默兜底，S5 之前就是这样。
- `gen-skill-voice.mjs` 需要 `pip install edge-tts` + `PYTHON` 环境变量指向 python（默认 `python`）；素材已提交，日常不需要跑。

---

## 十六、全念模式（2026-12-23）：24 个技能全部念名 + 喝声收敛到普攻

用户决策（2026-12-23）：「我希望每个技能都读名字，只有普通攻击不读技能」——S6a 的「只念 7 个大招」是当时防刷屏的收敛，用户回访后反转：念名的信息量 > 防重复，且 1.5s 节流（`VOICE_THROTTLE_MS`）仍在，自动战斗连发不会轰炸。

### 1. 改动面

| 位置 | 改动 |
|---|---|
| `src/combat/SkillFx.js` | 17 个技能 `voice: false` → `true`（1..24 全念；普攻 0 仍 false）——`voiceLine` / `voiceKey` 本来就 24 棵树全填，零新增文案 |
| `src/audio/AudioManager.js` | 喝声门控：`if (voice !== true) this.playGrunt(...)`——**技能念名后不再叠发力声**（两道人声）；普攻（voice=false，不念名）照播喝声 |
| `scripts/audio/gen-skill-voice.mjs` | 零改动（按 `voice === true` 自动扩量）→ 重新生成 clip：14 条 → **48 条**（24 × 男女，edge-tts 占位，48 条 mp3 共 482.3KB，单条 6.0~14.1KB） |
| 测试 | `SkillFx.test.js` 2 条改期望（全念 [1..24] / clip 目录 24 个）；`AudioManager.test.js` +1 条喝声收敛（技能不播 / 普攻播）；`combatlogic.test.js` 1 条 payload 期望同步（重击 voice=true） |

### 2. 验证

- 红 3 条（先改测试）→ 实现 → **82/82 绿**（SkillFx + AudioManager）；combat / audio / regression 回归 **884/884**。
- RV ×2：① `skill-1` voice 翻回 false → 恰好 1 红；② 喝声门控禁用 → 恰好 1 红。均恢复绿。
- 录音影响（§十四.4 已同步）：每人录 **24 句念名**（同名覆盖占位 mp3）+ **attack 喝声 2~3 条**即可；defense / recovery / special 喝声暂用不上（清单填 0 = 静默）。宠物攻击音 / 战斗喊话未接线（TODO）。

---
## 十九、S8.3 远程技能打击感（2026-12-28）

> 承接 §十七（S8.1 命中包）/ §十八（S8.2 近战程序动画）。目标：远程技能（projectile / 万剑诀 / cast-*）补齐同一套「蓄力 → 释放 → 命中」的打击语言。**零贴图、全 Graphics、零全屏 filter**；isAttacking 双锁契约不动。

### 19.1 施法姿态通道（契约 v2）

- **通道所有权**：动画 rAF step 只写数据 `a.pose = { rot }`，渲染由 `_b2dTick` 统一应用（`sprite.rotation = shell.rotation.z + pose.rot`）。原因：tick 里「壳同步 → 重心摆 → fidget → pose」是一条覆盖链，动画直接设 sprite.rotation 会被下一帧 tick 吃掉。
- **优先级**：受击 hitAnim > pose > fidget > 重心摆（受击时 pose 暂时让位，`_b2dStepHit` 结束后 pose 继续接管）。
- **姿态语言（projectile）**：蓄力 400ms 后仰（0 → **−0.1 rad** 单拱，远离敌人蓄势）→ 飞行 400ms 前倾送招（**+0.08 rad** 朝敌人单拱回正）→ 结束 `pose = null` 交还壳。
- **契约 v2（用户拍板「更新」）**：S3 projectile 测试「玩家全程不动」重写为「**玩家位移不动**（`position.x` 恒定）+ 姿态 `|rotation| ≤ 0.1 rad`」——旋转是自由通道，位移/时序契约不动（hit 仍 400ms 末、end 仍 1100ms）。
- **测试观察口**：断言读渲染层 `sprite.rotation − shell.rotation.z`（不是 pose.rot 数据）——撤掉 tick 应用行测试必须红（RV1 验证过）。

### 19.2 projectile 蓄力与飞行（零贴图）

| 段 | 演出 | 实现 |
|---|---|---|
| 蓄力 400ms | 脚下光环**内收**（1.4× → 0.5× 身宽，alpha 渐亮）+ **3 颗光点螺旋汇聚**进弹体（绕 2.5 圈、半径 → 0）+ 弹体从小变大（原行为）+ 玩家后仰 | `chargeRing` / `gather`×3 effect，Graphics |
| 飞行 400ms | 拖尾 40ms → **16ms**、单圆 → **三层 additive 圆**（外晕 0.14 / 中芯 0.3 / 白核 0.55，blendMode 'add'）+ **彗星头**（20/11/5 半径三层 ADD 光晕贴弹体走）+ 玩家前倾 | 拖尾每发一个 Graphics，ADD 单 draw call |
| 命中 | S8.1 命中包（火花/尘环/抖屏/定格，暴击 big 档）+ **敌人击退** | `knock` effect：shell.position.x 离 homeX 12px 单拱回弹，**B2D.now 同源**（§十七 冻结窗内击退也定格，命中包 70ms 定格不会白打） |
| 收尾 300ms | 技能色光圈扩散（原行为）→ end | — |

- 剑气分支（projectileShape='sword'）拖尾同升三层 ADD（24ms 间隔），语言统一只密度不同。
- **测试注**：50ms 离散帧下 16ms/40ms 间隔都表现为「每帧一条」，密度锁不住——测试用 **16ms 粒度泵**（pump16，时钟绝对制不倒流）：任意连续 2 泵窗（32ms）内必有新拖尾；40ms 间隔存在 2 泵空窗，做不到即红（RV2 验证）。

### 19.3 万剑诀（sword-rain）连环节奏

- **落点预警圈**：每个目标脚下双椭圆（外圈技能色 + 内圈白），**320ms 周期正弦脉动**，从起手持续到落完——「万剑将至」读感；多敌时每个目标一个。
- **每剑插地反馈**：剑尖触地那一刻（q ≥ 0.94，只触发一次）→ 小火花 + 尘土 + 微光圈（复用 S8.1 `_b2dImpactPack`，`freeze:false` + `shake:false` 裁剪档——8 把剑每把都定格就糊了）+ 剑身微倾 ±3.7°（确定性伪随机）。
- **节奏**：STAGGER 120ms → **110ms**（连环插地的「哒哒哒」更密）；落完收尾 = 全屏闪白 + **同步 0.12 大档抖屏**（收尾每敌命中包另有 0.08 小档，测试锁「0.12 ≥1 次且全部 ≤0.12」）。
- 总时长：300 + 8×110 + 400 ≈ 1580ms（原 1660ms）。

### 19.4 cast-*（18 个非伤害技能）

- **汇聚光点**：3 颗光点从身侧螺旋收进脚下法阵（前 75% 收完，尾部留给法阵淡出），`gather` 标签。
- **结束帧小闪光**：法阵收束那一刻（p > 0.85）脚下白光一闪，effect **dur = 600 与光效同步** → 老契约「600ms 全清」不动（`effects.length === 0` 断言零改动）。

### 19.5 性能底线与 RV 清单

- 全程 Graphics + `blendMode = 'add'`（ PIXI v7 字符串 API，lib/pixi.min.js 实测支持；假 PIXI 直接挂属性，测试可断言）。**无新贴图、无全屏 filter、无逐帧对象分配**（拖尾 Graphic 仍是短命对象，但 300ms 生命期内复用同一实例画三层）。
- RV ×5（各恰好 1~2 红）：①撤 tick pose 应用 → 姿态红；②拖尾回 40ms + 去 ADD → 密度红；③撤 knock → 击退红；④撤 warnRing → 预警圈红；⑤撤 castflash → cast 红。

---

## 二十、S8.4c 两帧跑动循环（2026-12-28 落地）：地图跑动「飘」的根治

> 玩家 report「跑动走动都是飘」的地图侧根治（战斗侧 = §二十一）。单帧 run 图拉着走没有交替感，是「贴图滑行」观感的根源。

### 20.1 机制

- **二帧跑步循环**：`qmap.js::posePhase = sin(walkPhase)` 按步频相位交替姿势图——正半周显 **idle 图（过渡姿：双腿并拢、身体最高）**，负半周显 **run 图（触地姿：双腿岔开、身体最低）**；与 bob 起伏同相位（高点并腿 / 低点岔腿触地），**落步尘土**也在负半周（触地那一刻扬尘）。脚步交替感由此而来，`qmap.js` L909-950。
- **bob 起伏**：跟 `posePhase` 同源的垂直位移，幅度按角色比例表达（角色高 ≈ 0.34H）。
- **弱网兜底**：run 图未到（纹理加载失败 / 旧包）不拖垮行走——仍挂 idle 纹理，按 idle 登记算镜像。

### 20.2 契约

- 落地提交 `b7a80bd feat(qmap): S8.4c 两帧跑动循环`；姿势图资产与朝向表见 `docs/art.md` §二（`ART_FACING` / `qfacing.js`）。
- 迭代结论（幅度调参 / 尘土频率）进 CHANGELOG，本文只记现状机制。

---

## 二十一、S8.4d 打击感定案（2026-12-28）：光柱语言 / 爆点退场 / 时钟域

> v3.4~v3.11 六轮玩家复验迭代后的**现状定案**。每轮的过程记录在 CHANGELOG（v3.x 条目）与 archive 实施记录；本节只写「现在是什么样、为什么」。

### 21.1 光柱语言（打击落点专属）

- **竖向光柱 = 「打击落点」的语言**：只出现在**被命中方**身上（玩家/敌人被击处），施法者不放柱。唯一实现 = sword-rain（21 万剑诀）收尾手绘紫柱（`battle2d.js` L1733-1754，Graphics 柱身 + 白芯 + 地面环）。
- 玩家身上的蓄力光柱已移除（v3.7）：蓄力反馈 = 脚下双环（外环元素色扩张 0.6→1.8× 身宽 + 内环白）。
- 色彩惯例：元素紫雷 `0xee82ff`（`ELEMENT_HEX.thunder`）、暴击/幸运金 `0xffd54f`、白芯 `0xffffff`。

### 21.2 命中元素爆点退场（v3.11）

- `createSkillBurstEffect`（环 + 粒子飞散 + 三道斜切线，600ms 长尾）是 S8.4d 之前时代的产物——当时命中几乎没有别的特效；现在命中已有两层专用反馈（S4b motion 默认层贴图 + S8.1 命中包），爆点是叠上去的第三层装饰。**战斗链路不再调用**（`combatlogic.js` 命中回调已删接线）；函数本体保留（battle2d-fx 生命期测试锁它），未来「指定元素大爆炸」独立演出可复用。
- 爆点语言 = **向外爆**（环扩散 + 粒子飞散 + 斜切）；竖向收缩类元素（细条收窄）一律不用——「收缩竖条」读感是「收敛」不是爆炸。

### 21.3 lightFlash 语义（v3.9 定案）

- `lightFlash` = **加色发光**（`blendMode 'add'`，alpha ≤ 0.5），不是盖色矩形——3D 原语义是「照亮」，2D 直译成蒙屏方向反了（「每个技能前摇先黑屏一下」的根因）。契约锁在 `tests/combat/battle2d-fx.test.js`（blendMode === 'add' + a0 ≤ 0.5）。

### 21.4 战斗时钟域（v3.10 定案）

- `B2D.now(b3d)`：冻结窗（hit-stop）内钉在 `w.t0`，出窗后 = `w.t0 + max(0, 墙钟 - (wall0+dur))`。**永久落后墙钟（= 累计顿帧量）是特性**，不是 bug。
- 铁律：**所有演出层 t0 锚点必须用 `B2D.now(b3d)`**——墙钟锚定会在下一发动画起步产生负 elapsed（sin(负) = 后飘出屏）。四处锚点（rush-multi 动画 t0 / flash / shake / `_b2dHit` 晃动 / `_b2dTrail` 残影）均已锚战斗钟。
- 三连斩分级顿帧：斩 1/2 = 90ms、终拍 160ms；动画本体读战斗钟 `B2D.now`（v3.8）。

---

## 历史与实施记录

S2~S5 / S8.1~S8.3 各轮实施记录、旧 3D 光效对照、历史归档已移至 [archive/battle-presentation-实施记录.md](../archive/battle-presentation-实施记录.md)（章节编号保留原样，主线有跳号属正常）。当前版本迭代结论一律进 CHANGELOG。



---

## 历史与迭代记录

本文件的历史章节（## / 八、附：3D / 更新历史）已移至 archive/，迭代结论一律进 CHANGELOG。

---
## 二十、战斗喊话（barks）+ 宠物语音（2026-12-31 接线，先合成音后真人）

### 20.1 BarkBank（战斗喊话层）

- **时机池**：enter 入场 / win 胜利 / lose 失败 / leave 撤退，各一个池；玩家线 `{m\|f}/`，怪物线 `monster/`（共用，不分性别）。- **先合成后取代**（2026-12-31 用户拍板）：`pickBark(kind, {src, gender})` → 真人 wav 在库（`BARK_MANIFEST` 登记）→ 播文件；缺口 → `BARK_TEXTS` 文案交 TTS 合成（`bark: true` 独立通道——不占技能念白单通道、不互掐）。录音入库后改清单数字即自动取代，代码零改动。- **事件**：`battle:enter`（createBattleScene 发）/ `battle:victory` / `battle:defeat` / `battle:leave`（fleeBattle 发，2026-12-31 新增）。- **防刷屏（2026-12-31 修订）**：同刻去重不再需要——**怪物线延迟 700ms** 错开玩家（旧实现同刻去重把怪物拦死，玩家报告「没听到怪物声音」）；冷却**按声源分离**（player / monster 各 8s——旧实现按 kind 记，玩家 enter 占住冷却怪物没份）。**时长适配**：超长 clip（女声入场最高 5.4s）播放端变速不变调压进窗口（enter 2.5s / 其它 2.0s，夹 1.4×；时长表 `barkClipDurations.js`，生成脚本 `gen-bark-durations.mjs`，单位门测试锁毫秒）。**不锁操作 + 可跳过（2026-12-31 用户三问拍板）**：喊话永不阻塞输入；玩家**手动出招即掐掉在播喊话**（`battle:skill manual=true → voicePlayer.cancelBark()`，自动战斗不掐）；设置面板「战斗喊话」开关 `barksEnabled`（默认开，喊话+宠物语音总闸；关了不影响技能念白）。- **清单现状**：m enter 5 / f enter 5 + win 3 / monster enter 5 = **13 条真人 wav 已登记**；其余走 TTS。win/lose/leave 文案男女同一套（男声 C/D/E 组未录，合成补）。
### 20.2 PetVoiceBank（宠物语音层）

- **事件**：`battle:pet-attack`（executePetAttack 冲锋动画起点发；payload.petId 缺省查 `pets[0].typeId`）。- **文案**：拟声版（咻呀！/咚！）合成效果差 → TTS 用**一句话版**（看爪！/压扁你！）；真人拟声 wav（`pets/<petId>.wav`）到位后登记取代。- **冷却 6s**：宠物每回合出手，防刷屏。- **清单现状**：5 只全 0（未录），全走 TTS。
### 20.3 测试

- `BarkBank.test.js` 6 条：manifest↔目录一致 / clip 分流 / TTS 回落 / 怪物池 / 未知 kind / genderKey。- `PetVoiceBank.test.js` 4 条：未知宠物 / TTS 一句话版 / clip 登记路径 / manifest↔目录一致。- `AudioManager.test.js` +10 条：barks 6（性别池 / 怪物池 / TTS 回落 / 静默 / 同刻去重 / 冷却）+ 宠物 4（TTS / petId 缺省 / 静默 / 真人版 clip）。- 全量 2026 绿、eslint 0。

### 20.4 不锁操作 + 可跳过 + 总开关（2026-12-31 用户三问拍板）

- **喊话禁不禁操作？不禁。** 理由：①喊话是纯装饰层，锁 2.5s 操作毁手感（怪物喊话恰在开场最想操作的时刻）；②此前「语音比动画慢」的教训——任何「等声音」的设计都会重演。方向反过来：**操作时喊话主动让路**。- **手动出招即跳过**：`battle:skill` 且 `manual=true` → `voicePlayer.cancelBark()`（只掐 bark 标记的；自动战斗不掐——怪物入场喊话不被系统自己误杀）。- **念白 > 喊话**：`speak(..., { bark: true })` 遇念白在播 → 静默放弃（顺手修掉宠物 TTS 掐念白的暗坑——旧 speak 无条件 stop()）；bark 不占念白 1.5s 节流。- **总开关**：设置面板「战斗喊话」`barksEnabled`（默认开；老档 `_ensureAudioSettings` 自动补 true）——喊话 + 宠物语音总闸，关闭不影响技能念白。- **测试**：SkillVoicePlayer 4（让路 / 念白掐喊话 / cancelBark TTS / cancelBark clip）+ AudioManager 2（开关全静默 / manual 掐喊话）+ UI 契约 1（checkbox + 布尔校验）+ 元数据/补默认期望同步 11；RV ×3 各恰好 1 红。
