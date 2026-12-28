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
| 预录覆盖 | **S6a 起按性别**：`SKILL_FX[imageId].voiceKey`（24 棵树全填 `skill-<imageId>`；普攻 null）+ 玩家性别 → `SkillVoicePlayer.clipUrlFor(voiceKey, gender)` → `assets/audio/voice/skills/{m\|f}/<voiceKey>.mp3`（逻辑层只发 key，不知道性别；性别在 `AudioManager.playerGender()` 读 `game._user.gender`——和立绘 `qart.js::heroUrl` 同源，缺省男）。`voiceMode` 允许时用 `<audio>` 播 clip，不走 TTS。`voiceMode`：`clip` 只用 clip（**没有 clipUrl → 静默，不回落 TTS**）；`both` 有 clip 用 clip、没 clip 回落 TTS；`tts` 只走 TTS。**2026-12-23 起 24 个技能全部念名**（用户：「每个技能都读名字，只有普通攻击不读」；S6a 时只 7 个大招，见 §十六），普攻 `voice: false`。clip 是 edge-tts 占位（`scripts/audio/gen-skill-voice.mjs`：男 Yunjian / Yunxi、女 Xiaoxiao / Xiaoyi，按系切音色 + rate / pitch；48 条 mp3 共 482.3KB，单条 6.0~14.1KB），**真人录音同名替换即生效**。S5 的 24 条 SAPI wav（1422.3KB）已删 |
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

## 八、附：3D 时代的效果类型对照（`git show bae3171^:battle3d.js`）

Babylon `ParticleSystem` 实现，贴图统一 `assets/textures/flare.png`（已删）。只作**效果语汇**参考，不恢复代码：

| 旧方法 | 效果 | 本方案的对应 |
|---|---|---|
| `createSwordQiEffect` | 剑气飞行 | `projectile` 模式 |
| `playAOEAnimation` | 范围攻击演出 | `sword-rain` / 多敌人逐个飞抵 |
| `playHitReaction` / `_animateKnockback` / `_animateStagger` | 受击后退 / 踉跄 | 现有 `playEnemyHitAnimation`（后退 + 闪红）；可加踉跄 |
| `createHealingEffect`（与 `createHealEffect` 并存过） | 持续回血 | `cast-heal` + `hot` 技能的持续光点 |
| 场景装饰：`createFireSparkParticles` / `createSnowflakeParticles` / `createLavaGeyser` / `createNebulaVortexParticles` / `createWaterRippleParticles` | 火星 / 雪花 / 熔岩泉 / 星云 / 水波 | 已由 `battle2d.js::PARTICLE_KIND`（6 种环境粒子）替代 |

---

## 九、S2 实施记录（2026-12-20）

### 1. 实机抓到的 2 个 bug（单测全绿、实机才暴露）

| # | 现象 | 根因 | 修法 | 锁定测试 |
|---|---|---|---|---|
| 1 | 战斗中放技能，**横幅从不出现** | `battle2d-ui.js` 模块级 `eventManager.on('battle:skill', …)`——但 `index.html` 里 `event-manager-browser.js` 是 `<script type="module">`（所有经典脚本之后才执行），`battle2d-ui.js` 加载时 `window.eventManager` 是 `undefined` → 从未绑上。单测的沙箱是「先注入 em 再加载脚本」，掩盖了真实顺序 | `battle2d-ui.js` 导出 `P._bindSkillCalloutListener(em)`（幂等 / 换 em 解旧），`game.js::initAfterLogin` 显式调 `this._bindSkillCalloutListener(window.eventManager)` | `battle2d-ui.test.js`「`_bindSkillCalloutListener(em)` 绑定…」「幂等…」；`game.test.js` `initAfterLogin` 源码契约 |
| 2 | 试听还在播时进战斗，**BGM 音量被恢复成 1.0**（压过了 `bgmVolume=0.25`） | 试听 `onstart` 记录 `_bgmOriginalVolume = 1`（BGM 还没播过）；期间 `createBattleScene` → `playSound('battle-music')` 设成 0.25；随后 `onend` 无条件恢复成记录的 1 | `SkillVoicePlayer` 新增 `getBgmVolume` 注入，`_restoreBgm` 优先用它（`AudioManager.init()` 注入：实时读 `settings.audio.bgmVolume`），没注入才恢复原值 | `SkillVoicePlayer.test.js`「恢复用『当前应有 BGM 音量』…」；`AudioManager.test.js`「voicePlayer 拿到 getBgmVolume…」 |

教训：**模块级事件绑定在经典脚本 + ESM 混用的页面里不可靠**，一律在实例初始化（`initAfterLogin`）里显式绑。Playwright 实机验证是 `loadGame` 改动的硬要求（`开发流程.md` §8 禁忌 #12），这两条都是它抓到的。

### 2. 实机验证结果（`.oc-tmp/probe-s2.mjs new` / `old`，headless Chrome 1259）

- **环境**：生产服务器（3002）进程内存里还是旧 `game-metadata.js`，`/api/metadata` 返回的 `defaultSettings` 没有 `audio`。探针用 `page.route` 把本地新表换进去（= 服务器升级后的真实情形）。这也验证了**降级路径**：服务端没升级时 `_ensureAudioSettings` 找不到默认 → 不补 → `voiceMode` 读到 `off` → 语音静默、SFX 不受影响。
- **新号**：`settings.audio` = 默认（`voiceMode: tts`）→ 弹窗打开、`tts` 高亮、滑条填当前值（1 / 0.25 / 1.05）→ 点「预录优先」→ `both` + 高亮切换 → 滑条 → `voiceVolume: 0.5` + 标签 `50%` → `voicePlayer.settings` 同步 → 遮罩关 / 关按钮 / 头像菜单入口 全通。
- **老号**（真实形状：`isNewPlayer: false`、`realm 0/1/1`、4 个技能已学、**无 `settings.audio`**、`afkTime: 3` 自定义值）：补默认 `audio` 且 `afkTime` 保留；其余同新号。
- **战斗**：`useSkill('attack', { manual: true })` → payload `{ skillName: '重击', voice: true, voiceLine: '重击', voiceUrl: null, manual: true, soundId: 'skill-1-sound', motion: 'projectile' }` → `voicePlayer.speak('重击')` 返回 `true`（本机 Chrome 有 Huihui / Kangkang / Yaoyao 3 个 zh-CN 音色，**TTS 真的播了**）→ `onstart` 压 BGM 0.25 → **0.075** → `onend` 恢复 0.25；横幅 `.q-skill-callout` 文本「重击」、描边 `rgb(129, 199, 132)`（wind `#81c784`）。`{ manual: false }` → 不读、不显示；普攻 → 不发 `battle:skill`、不显示。
- 全程 **零 pageerror / console.error**。

### 3. 逆向验证（`.oc-tmp/rv-s2.mjs`，在 HEAD + 仅 S2 的干净 worktree 上跑）

**41 组全部变红，恢复后 61 文件 1410/1410 全绿**。每组撤回一处实现 → 相关测试文件必须 ≥N 条红。首轮 38 组跑出 **4 个盲点**（撤回了却 0 红），都补了断言：

- `AudioManager` 的 `manual` 判断：原断言只看「没 speak」——被 `voice=false` 分支掩盖 → 改为逐个隔离 `scheduleSkillVoice` 返回值。
- 横幅 `manual` 判断：单例行为掩盖（误显示时新元素顶掉旧的，`children.length` 不变）→ 同时断言元素没被换 + 文案没变。
- `index.html` 设置入口：`indexOf('avatar-menu-settings')` 子串匹配到 `-x` 后缀 → 改为精确正则。
- `_bindSkillCalloutListener` / `getBgmVolume`：两个实机 bug 各加 2～3 组。

### 4. 遗留

- `SKILL_FX` 目前 **0 条** `voiceLine` / `voiceUrl`——全部回落 `baseDisplayName`；台词版和预录 clip 等出素材时填表即可（S5）。
- 自动战斗今天不调 `useSkill`（走别的路径），所以 `manual` 判断在自动战斗里还没有真实触发点；1.5s 节流是防御。
- `AudioSynthesizer`（`audio-synthesizer.js`）仍是死代码，未动。

---

## 十、S3 实施记录（2026-12-20）

### 1. 实现落点（纯程序，零新资产）

| 位置 | 内容 |
|---|---|
| `battle2d.js`（+447 行） | `B2D.pushFx(b3d, g, dur, update, tag)`——带标签的 effects 入口（`e[tag] = true`，测试 / 调试按标签过滤）；`B2D.rgbToInt`、`B2D.timeline`、`B2D.swordShape`、`B2D.peekTex`、`B2D.equippedSkillIconUrls`；`P.playSkillAnimationByMotion(motion, fx, isCrit, color, onHit, onComplete[, imageId])` 分发 → `_b2dMotionProjectile` / `_b2dSlash` + `_b2dMotionRushMulti` / `_b2dMotionSwordRain`；`P.playCastAnimation(motion, fx, color)` 三种施法光效 |
| `combatlogic.js`（+16 / −4） | `imageId` / `fx` 提到 `if (eventManager)` 守卫之上（动画要用，不能只在有事件总线时才算）；伤害路径改调 `playSkillAnimationByMotion(fx ? fx.motion : null, fx, isLuckyStrike, skillEffectColor, hitCb, endCb, imageId)`；非伤害路径 `playCast()`（`typeof` 守卫）在 `handleSkillEffect()` / `playDefenseAnimation()` 之后同帧调 |
| `qfacing.js`（+5 / −2） | `texReady[url]` 记录已到的纹理，`peekTex(url)` 同步读——动画开始那一刻要同步建 Sprite，不能等异步 `loadTex` |
| `tests/utils/loadBattle2d.js` | `holdUrls` 选项（匹配的 URL 挂起到 `releaseHeld()`，模拟慢网）、`releaseHeld` / `heldCount` |
| `tests/utils/loadRealGame.js` | `without` 选项（跳过默认脚本——`class SkillFx` 是词法绑定，`delete window.SkillFx` 模拟不了「不存在」） |

### 2. 时间轴常量（`battle2d.js`，单位 ms）

| motion | 常量 | 总长 | hit 点 |
|---|---|---|---|
| projectile | `CHARGE 400` / `FLY 400` / `SETTLE 300` | 1100 | 800（落点贴到敌人躯干再销毁 → 光圈 300 扩散） |
| rush-multi | `RUSH 300` / `SLASH 120 × 3` / `HOLD 60` / `BACK 300` | 1020 | 第 1 斩（≈420），每斩 `cameraShake(0.08, 160)` |
| sword-rain | `RISE 300` / `STAGGER 120` / `FALL 400` / `FLASH 200`，数量 `max(8, 5 × 敌人数)` | 1740（8 把） | 举剑结束（300），之后每把剑落地各一次视觉、hit 回调仍只一次 |
| cast-* | `DUR 600` | 600 | 无（不置 `isAttacking`） |

实机（Playwright，真实 PixiJS 8.14.3）：新号 projectile **1112** / rush-multi **1041** / sword-rain **1777**；老号 **1128 / 1055 / 1796**（比常量多 10～50ms = raf 粒度）。

### 3. 实机抓到的 1 个 bug（单测全绿、老号探针才暴露）

| 现象 | 根因 | 修法 | 锁定测试 |
|---|---|---|---|
| **老号**进战斗立刻放技能，飞行物退回 Graphics 剑形（新号正常） | 图标预热原来是 `createBattleScene` 里「发了 `loadTex` 就不管」（不 await），而 `isSceneReady` 在立绘 `Promise.all` 后就置 true——图标（4 张 × 900² webp）比立绘晚到几十毫秒，沙箱里 `Assets.load` 是 `Promise.resolve` 永远立刻到，测不出来。老号只是碰巧立绘缓存热、图标冷 | 预热并入同一个 `Promise.all`（和英雄 / 敌人 / 灵宠立绘**并行**等，不增加等待；单张失败 `loadTex` 内部 catch → null，不拖垮场景） | `battle2d.test.js`「慢网：图标没到之前 isSceneReady 不置 true」——`holdUrls: /skill-\d+-cut\.webp$/` → `flushAll` 后 `heldCount 1` 且 `isSceneReady false` → `releaseHeld()` → `isSceneReady true` 且 `peekTex` 有值 |

另一个不是 bug 但记一下：projectile 结束那一帧探针读到 `effects.length = 1`——`isAttacking` 在 `elapsed ≥ CHARGE+FLY+SETTLE` 置 false，收尾光圈是 hit 时（`= CHARGE+FLY`）才建的、同一时刻过期，探针 50ms 轮询恰好卡在「`isAttacking` 已 false、下一帧 `_b2dTick` 还没跑」之间。下一帧即清，无泄漏。

### 4. 实机验证（`.oc-tmp/probe-s3.mjs new` / `old`，headless Chrome 1259，零 pageerror / console.error）

- `peekTex` 返回真实纹理：`skill-1/2/4` 900×900、`skill-3` 901×900（出图裁边差异，无影响）；projectile 飞行物 `scale 0.195` → **175px** 宽（沙箱 FakeTexture 300 宽时是 ~58px——所以实机必须复核一次尺寸），暴击 tint `0xffd54f`。
- 三种伤害 motion 真实跑通：`hit 1 / end 1 / isAttacking false / playerX 不变`；三种 cast 后 `sprite.tint` 回 `16777215`。
- `useSkill('attack', { manual: true })` 真实链路：`playSkillAnimationByMotion` 收到 `{ motion: 'projectile', fx: true, isLucky, color, imageId: 1 }`；`defense / recovery / special` 三个槽各调 `playCastAnimation`（`cast-self / cast-heal / cast-aura`）。
- 探针账号 `probe_s3_new` / `probe_s3_old` 用后已删。

### 5. 逆向验证（`.oc-tmp/rv-s3.mjs`，HEAD + 仅 S3 的干净 worktree）

**58 组全部变红**（含 baseline / final 两次全绿对照），恢复后 **130 / 130**（battle2d / combatlogic / battle2d-fx / SkillFx 四个文件）。`RV_ONLY=B39` 环境变量可只跑前缀匹配的组（改完某组后快速复验，不必等 15 分钟）。首轮 57/58 的最后一个 MISS 是 `e.ti`（目标下标）没被任何断言碰到——加了直接约束。

### 6. 遗留

- ~~`ELEMENT_COLORS` 没有 `thunder` 键（`SKILL_FX` 的 3 个雷技能写的是 `thunder`，表里只有 `lightning`）→ 爆点色 / 横幅描边落 fallback 蓝。~~ ✅ S4a 一并修（别名 `thunder = lightning #ffee58`，`battle2d-fx.test.js` 加了「真实 SKILL_FX × 真实色表」契约锁）。
- 自动战斗仍不经 `useSkill`（S2 起记录），所以自动战斗里的普攻还是旧冲刺——这是对的（普攻就该是冲刺）。
- `melee` 只给普攻（`imageId 0`）——普攻就该是冲刺，不走新模式；万剑归一 / 鸿蒙紫气是 `sword-rain`，多敌人时 `e.ti` 按下标轮流分配。

---

## 十一、S4a 实施记录（2026-12-20）

玩家：「宠物和敌人攻击没有特效」。S3 让 24 个技能动起来了，但**灵宠冲锋到 35% 只扣血、敌人冲锋到 45% 只闪血条**——没有命中帧。S4a 把已出好的 13 张光效图接进**命中链路**（技能本身的贴图叠加是 S4b）。

### 1. 实现落点

| 位置 | 内容 |
|---|---|
| `qart.js` | `FX_ART` 13 键（静态字符串，`audit-images` 按静态引用审计）+ `fxUrl(key)`（未知 / null → `null`） |
| `battle2d.js::spawnFx(b3d, key, x, y, opts)` | `peekTex(fxUrl(key))` 有纹理 → `PIXI.Sprite`，`anchor.set(0.5, 0.5)`，`tint` / `scale` / `rot` / `alpha` 生效；`pushFx(…, 'fx')` 打标签 + `e.key`；动画 = 淡出（可 `hold` 前段不淡）+ 放大到 `grow` 倍；`dur` 后销毁。**没纹理 / key 未登记 → Graphics 光团替身**（三层同心圆 + 两道弧线，`R = 44 × scale`），已登记的 key 顺手 `loadTex`（下一次命中就是真图），未登记的不发请求；场景未就绪 → `null`。默认 `dur 300` / `grow 1.25` |
| `battle2d.js::hitFx(target, opts)` | 命中特效统一出口。`target` 是角色壳（`b3d.enemy` / `battleEnemies[i]` / `b3d.player`），不在 `st.actors` 里（已死亡被移除 / 场景换了）→ 返回 `false` 不抛。落点 `B2D.torso(a) = { x: container.x, y: baseY − height × 0.55 }`（抽自 `_b2dSlash`，斩击和命中同一处） |
| `battle2d.js::B2D.attackTargetShell(b3d, explicit)` | 灵宠攻击的目标壳：`opts.target` → `b3d.enemy` → `battleEnemies` 第一个非空 → `b3d.player` |
| `battle2d.js::playPetAttackAnimation(onHit, opts)` | `opts = { target, crit, color }`。命中帧（35%）先 `hitFx(target, { kind: 'pet', crit, tint })` 再 `_b2dFireHit`（血条同步）。**无灵宠模型 → 同步回调且仍放 `fx-slash`**。tint 优先级：`o.tint`（int，测试 / 内部用）> `o.color`（`{r,g,b}`，逻辑层从 `pet.color` 传）> 场景里灵宠 actor 的 `info`（`B2D.petColor`）> 兜底绿 |
| `battle2d.js::playEnemyAttackAnimation(hit, end, opts)` | `opts = { crit, boss, hit }`。命中帧（45%）`o.hit !== false` 才 `hitFx(player, { kind: 'enemy', crit, boss })`；hit 回调照常（闪避文字在逻辑层 `showDodge`）。不传 opts = 普攻命中，也放 |
| `battle2d.js::createBattleScene` | `Promise.all` 第 6 项：`HIT_FX_KEYS`（slash / burst / ring / pillar）预热——**和 S3 图标预热同一个坑**（`isSceneReady` 不能早于命中贴图到达，否则第一下命中是 Graphics 替身）。其余 9 张按需 `loadTex` |
| `combatlogic.js` | 三处调用传 opts（见 §二.4）。灵宠 `color` 传 `{r,g,b}` 对象而不是 int——逻辑层不碰 PIXI 色值，和技能 `effectColor` 同一约定 |
| `battle2d-fx.js` | `ELEMENT_COLORS.thunder = 0xffee58`（= `lightning`） |

### 2. 命中特效矩阵

| 链路 | 基础 | 暴击叠加 | BOSS 叠加 | 备注 |
|---|---|---|---|---|
| 灵宠 → 敌人 | `fx-slash` 灵宠色 tint，scale `max(0.8, 敌人体宽 / 160)`，随机斜角 ±0.6 rad，260ms，grow 1.35 | `fx-ring`（tint 同灵宠色，缺省金 `0xffd54f`），0.9× → 1.8×，320ms | — | + `_b2dHit(enemy)` 受击后退 |
| 敌人 → 玩家 | `fx-burst` 红 `0xff5252`，0.7×，280ms，grow 1.3 | `fx-pillar` 淡红 `0xff8a80`，0.9×，380ms，hold 80 | `fx-burst` 1.4×（360ms，grow 1.5）+ `cameraShake(0.12, 200)` | + `_b2dHit(player)` 闪白。**闪避不放任何命中特效**。BOSS + 暴击 = burst 大 + pillar + 抖屏三样全上 |

设计取舍：敌人命中用 **小尺寸** burst（0.7×）——敌人打玩家每回合都有，太大会挡血条；BOSS 才放大 + 抖屏。灵宠命中用 **大尺寸** slash（≥0.8×）——灵宠色 tint 让它像「灵宠的攻击」而不是通用火花。`fx-pillar` 不给 BOSS 基础层（每回合一根光柱太重），只给暴击。

### 3. 实机验证（`.oc-tmp/probe-s4a.mjs new` / `old`，headless Chrome 1259，PixiJS 8.14.3，零 pageerror / console.error）

- 4 张预热贴图真实纹理：`fx-slash` **944×900**、`fx-burst` 902×900、`fx-ring` **1326×709**、`fx-pillar` 592×900；`fx-lotus` 未预热（`peekTex` null）✓。新号 / 老号一致。
- `spawnFx('fx-slash', scale 0.5)` → `instanceof PIXI.Sprite`，宽 **472 = 944 × 0.5**，`anchor [0.5, 0.5]`，150ms 时 alpha 0.51 / scale 0.56，300ms 后 `destroyed`、`effects` 0、`fxLayer` 0。
- `hitFx` 三条链路落点 = 躯干：敌人 (944, 468)、玩家 (281, 468)；灵宠 slash tint `0xe6b333` scale 1.22（敌人宽 195 → `max(0.8, 195/160)`）；BOSS+暴击 burst 1.4× **1263px** 宽 + pillar 1.2× + 抖屏 `(0.12, 200)` 恰 1 次。
- 真实 `triggerEnemyCounterattack`（`CombatEngine.rand` 固定 0.5 保证命中不暴击）：`opts { crit: false, boss: false, hit: true }`，命中帧 `fx-burst` 真 Sprite + 玩家闪白，hp 100000 → 99999，敌人回位 944.24，`isAttacking` 复位——**这条同时验证了 S3 错位修复**（HEAD `a44f066` 的版本在这一步抛 `ReferenceError: playCast is not defined`）。
- 真实 `executePetAttack`：`opts { target: enemy, crit: false, color: { r: 0.9, g: 0.7, b: 0.2 } }`，`fx-slash` tint `0xe6b333`（逻辑层传 `{r,g,b}` → 表现层 `rgbToInt`）。探针场景没灵宠模型 → 走无灵宠分支（同步回调 + 仍放特效）✓。
- `useSkill` 四个槽（attack / defense / recovery / special）全部不抛，`attack → projectile`，三个辅助槽各走 cast。
- 探针账号 `probe_s4a_new` / `probe_s4a_old`（及 S3 遗留的 `probe_s3_*`）用后已删。

### 4. 逆向验证（`.oc-tmp/rv-s4a.mjs`，HEAD + 仅 S4a 的干净 worktree）

**52 组：50 组红 + 2 个盲点（B2：`spawnFx` 场景未就绪的早期 guard——撤回后 `pushFx` 兜底让返回值仍是 null，断言碰不到 → 补「不发加载请求」；B32：`playPetAttackAnimation` 的 `o.color` 路径——沙箱里灵宠 actor 的 `info` 色恰好等于测试传的色 → 补「`o.color` 优先于 `info`」）各补 1 条断言，`.oc-tmp/tdd-b2.mjs` / `tdd-b32.mjs` 验红→绿**，恢复后 **131 / 131**（battle2d / combatlogic / battle2d-fx 三个文件；分三段跑：B1–B21 → C / F / Q → B22–B36）。每组红 = 有失败且总数不变（撤回的是行为不是语法）。`RV_ONLY=B1` 环境变量可只跑前缀匹配的组。反向验证期间不能和另一个 vitest 实例并发（共享 `node_modules/.vite` 缓存，曾挂死 60 分钟）——脚本已加 180s 单组超时 + 任何退出路径同步恢复 worktree。

其中 C11–C13 三组专门锁 S3 错位修复（`playCast` 定义挪到调用之后 / `const fx` 挪回块内 / `defenseBonus` 分支不调 `playCast`），F1 锁 `thunder` 别名，Q1/Q2 锁 `FX_ART` 表。

### 5. S3 提交的 `combatlogic.js` 行错位——怎么发现、怎么修

worktree 上先跑出 55 个红，`ReferenceError: playCast is not defined`——不是 S4a 的：**HEAD `a44f066` 本身就坏**。S3 暂存时 `stage-mine.mjs` 用 `git apply --cached --unidiff-zero` 把 CRLF 工作树的 `-U0` patch 应用到 LF 的 index，patch 行尾的 `\r` 让 hunk 行号漂移：`const imageId / fx` 落进了 `if (eventManager)` 块内，两处 `playCast()` 落进了下一个函数。当时检查了「语法 OK + `_defeated` 0 + 行数 1509」都过——**语法能 parse 不等于行号对**。线上没坏（生产服务器直接服务工作树，同事已在工作树里手动修了；他的 4 个 hunk 正是修这个）。

修法随 S4a 提交：`.oc-tmp/pick-hunks.mjs` / `build-s4a-cl.mjs` 在 **HEAD 内容上按行号直接应用选中的 hunk**（每个 hunk 的 `-` 行必须和 HEAD 对应行逐字一致，否则报错；不经 `git apply`），提交前在 **HEAD + 仅本次文件的干净 worktree** 跑全量，契约断言（`playCast` 定义 1 / 调用 2 都在 `_useSkillImpl` 内、`const fx` 在 `if (eventManager)` 前、`triggerEnemyCounterattack` 开头无游离调用）进脚本。

### 6. 遗留

- ~~S4b：六种 motion 各叠一层贴图，走 `spawnFx`，`SKILL_FX[].fxKey` 待加。~~ ✅ 2026-12-21 已落地（§十二）。
- `fx-slash` 944 宽 > 900：出图裁边时多出一截，`-cut.webp` 不是严格 1:1；`fx-ring` 1326×709 是横长图。目前都按 scale 控制尺寸，不影响；下次出图注意画布。
- 多敌人回合 `executeSingleEnemyAttack` 的 `hit` 看 `result.data.isHit !== false`——`calculateEnemyAttack` 闪避时 `damage = 0`，所以即使传 `hit: true` 也不会扣血；表现层和结算一致。

---

## 十二、S4b 实施记录（2026-12-21）

玩家：「不要只是简单的直来直去」。S3 让 24 个技能动起来了，但运动本体仍是 Graphics 线框；S4a 把 13 张图接进了命中链路（灵宠 / 敌人）。S4b 把剩下的**技能释放**接上贴图。

### 1. 方案定稿（和用户确认的两点）

**两层叠加、不替换**：每个技能 = ① motion 默认层（通用光效，`tint` = 元素色）+ ② `fxKey` 专属层（C 层 6 张画的是专属主体，**不 tint**，只在命中 / 起手帧放一次）。默认层叠在 S3 的 Graphics 动画之上，专属层叠在默认层之上。

| imageId | 技能 | motion | 默认层（挂点） | `fxKey` 专属层（挂点） |
|---|---|---|---|---|
| 1 / 5 / 9 | 重击 / 气刃斩 / 玄剑诀 | projectile | `fx-burst`（敌人躯干，`step.burst` 块） | — |
| 13 | 紫焰掌 | rush-multi | `fx-slash` ×3（每斩，敌人躯干） | `thunder`（torso，第 1 斩一次） |
| 17 | 寂灭一击 | rush-multi | `fx-slash` ×3 | — |
| 21 | 鸿蒙紫气 | sword-rain | `fx-ring`（每个敌人躯干，落完那一刻） | `pillar`（torso，每个落点一根） |
| 2 / 6 / 10 / 14 / 18 / 22 | 6 防御 | cast-aura | `fx-aura`（玩家躯干） | — |
| 3 / 7 / 15 / 23 | 4 恢复 | cast-heal | `fx-sparkle`（躯干） | — |
| 11 / 19 | 春风化雨 / 彩羽凰涅槃 | cast-heal | `fx-sparkle` | `lotus`（head） |
| 4 | 武者直觉 | cast-self | `fx-array`（feet） | — |
| 8 | 追风步 | cast-self | `fx-array` | `wing`（torso，`zIndex −1` 背后） |
| 12 | 分身术 | cast-self | `fx-array` | `clone`（torso） |
| 16 | 丹火焚天 | cast-self | `fx-array` | `fire-pillar`（feet） |
| 20 | 神识感应 | cast-self | `fx-array` | `thunder`（torso） |
| 24 | 万象归一 | cast-self | `fx-array` | `taiji`（feet） |

13 张全部有归属：7 张默认层（`fx-burst / fx-slash / fx-ring / fx-aura / fx-sparkle / fx-array` + 命中链路的 `fx-pillar`）+ 6 张专属层（`fx-thunder / fx-pillar / fx-lotus / fx-wing / fx-clone / fx-fire-pillar / fx-taiji`，其中 `fx-pillar` 两用）。`fxKey` 值沿用 S1 定的契约：**不带 `fx-` 前缀**（`SkillFx.test.js` 原断言 `artKeys toContain('fx-' + fx.fxKey)`）。

设计稿 §六 原写「sword-rain 闪白帧 `fx-sparkle`、cast-heal `fx-lotus`」——按 `art.md` §4.9 的分层改为：sword-rain 落点 `fx-ring`（横长光环更像落剑冲击），`fx-lotus` 归 2 个有「莲 / 凰」意象的恢复技能当专属层。

### 2. 实现（`battle2d.js` +83 / −6 行、`battle2d-fx.js` +5、`SkillFx.js` 14 / 13；逻辑层零改动）

- `B2D.MOTION_FX` / `B2D.FX_ANCHORS` / `B2D.fxKeyOf` 三张常量表；`B2D.skillFxUrls(game)` 按已装备技能算「默认层 + 专属层」URL，并入 `createBattleScene` 的 `Promise.all` 预热——**第一次释放就是真 Sprite**（S3 图标 / S4a 命中贴图同一个坑）。
- `P._b2dSkillFx(b3d, key, actor, anchor, opts)`：按挂点算坐标（`feet` = `baseY`、`head` = `baseY − h`、`torso` = `B2D.torso` 同一公式）→ `spawnFx`；scale 缺省 `max(0.6, 身宽 / 160)`。`P._b2dSkillFxOwn(b3d, fx, actor, opts)`：专属层统一出口，key 未登记 / 没挂点 → 不放（默认层照常）。
- 6 个挂点各一行：projectile `step.burst` 块（已保证只放一次）/ rush-multi `while` 每斩 + `slashesDone === 0` 时专属层 / sword-rain 落完 `for (const ta of tAs)` / `playCastAnimation` 公共法阵之后按 `kind` 放默认层 + 各分支 `own()`。
- **顺带修 S3 遗留**：`combatlogic.js` 传给表现层的 `color` 是 `skill.effectColor || { r: 0, g: 0.5, b: 1 }`——数值表里没有 `effectColor`，所以 24 个技能的 Graphics / 贴图**全是 fallback 蓝**（实机探针 (2) 第一轮抓到：重击 fire 的 `fx-burst` 是 `0x80ff`）。不改逻辑层：`battle2d-fx.js` 加 `B2D.elementRgb(element)`（`ELEMENT_COLORS` → `{r,g,b}` 0~1），`battle2d.js` 加 `B2D.skillColor(color, fx)`（`color` 为 null 或等于 fallback 蓝 → 按 `fx.element` 取色；显式其他色照用），4 处 `rgbToInt(color, X)` 改 `rgbToInt(B2D.skillColor(color, fx), X)`。修后实机：重击 / 紫焰掌 fire `0xff5722`、铁布衫 metal `0xcfd8dc`、回春术 wood `0x66bb6a`、鸿蒙紫气 thunder `0xffee58`。`combatlogic.test.js` 原断言「`color` 缺省色照旧传」仍绿（逻辑层没改）。

### 3. 实机验证（`.oc-tmp/probe-s4b.mjs new` / `old`，headless Chrome 1259，PixiJS 8.14.3，零 pageerror / console.error）

新号 + 老号结果一致（探针账号已删）：

| 步 | 验证 | 结果 |
|---|---|---|
| (1) | 新号默认装备（重击 #1 / 铁布衫 #2 / 回春术 #3 / 武者直觉 #4）→ `skillFxUrls` 预热 | `fx-burst 902×900` / `fx-aura 589×900` / `fx-sparkle 489×900` / `fx-array 1034×900` 全真纹理；`fx-lotus` / `fx-thunder` 未预热 ✓ |
| (2) | 真实 `useSkill('attack')` 重击 | 落点 `fx-burst` **真 Sprite** 1108px，落敌人躯干 x=944，tint `0xff5722`；另一 `fx-burst 0xff5252` @ 281 = 敌人反击的 `hitFx`（S4a） |
| (3) | `useSkill('defense' / 'recovery' / 'special')` | `fx-aura 0xcfd8dc` / `fx-sparkle 0x66bb6a` / `fx-array 0x81c784` 各 1 真 Sprite，落玩家 x=281 |
| (4) | 换装紫焰掌 → 重建场景 → 真放 | `fx-thunder 387×900` 预热；3 slash（`0xff5722`）+ 1 thunder（`0xffffff`）全真 Sprite 落敌人 x=944；`isAttacking` 复位 |
| (5) | 换装鸿蒙紫气 → 真放 | `playSkillAnimationByMotion('sword-rain', fx, …, 21)` 收到 `fx.fxKey: 'pillar'`；落完 `fx-ring` 1614px（`0xffee58`）+ `fx-pillar` 720px（`0xffffff`）真 Sprite；hp 1000000 → 999975；采样 `A/11 → A/2 → -/0` 动画全程推进 |

探针坑两个：① `__probeWatch` 收集了 PIXI 对象进数组 → `JSON.stringify` 循环引用，改成只记数量 / tint / x；② (5) 一度 `calls: []`——`useSkill` 因**灵力不足**早返回（鸿蒙紫气 `energyCost` 高，(4) 刚放过），`__probeReset` 一开始设错了位置（`transientState.player.energy`），真位置是 `persistentState.player.energy`。

### 4. 单测（TDD 红 → 绿）

- `SkillFx.test.js`：`fxKey` 契约从「全 null」改为 `toEqual` 全等 9 个技能 / 7 个键（多填 / 少填 / 拼错都红）+ 值不带前缀 + `fx-<key>` 在 `FX_ART` 登记。1 条红 → 填表绿。
- `battle2d.test.js` 77 → 86（+9）：常量表 / 预热 / rush-multi ×2 / projectile / sword-rain / cast ×2。首轮 8 条红全是「功能不存在」（`MOTION_FX` undefined、0 个 fx、`fx-thunder` 未预热）。测试侧修了 4 处：`s3Setup(over, opts)` 原来没把 `opts` 透传给 `setup`（`files: ['src/combat/SkillFx.js']` 加不进沙箱）；fx 的 `dur` 比「斩间隔 / 落完」短，按 `effects` 当帧数会漏——加 `runCollect` 逐帧收集出现过的不同 Sprite；rush-multi 300ms 那一帧已进斩击分支（`elapsed < RUSH` 不含等号）；多敌人重建场景后 `r.b3d` 是旧句柄，以 `game.battleScene` 为准。旧 cast-aura 测试的「光点」过滤加 `!e.fx`。
- `battle2d-fx.test.js` 3 → 4：`elementRgb` round-trip `rgbToInt` 回 `elementColorHex` 同色。
- 实现侧修了 1 处：`skillFxUrls` 的 `ps` 漏了 `.player`（`equippedSkillIconUrls` 是 `persistentState.player`），首轮预热返回 `[]`。
- **逆向验证 84 组**（`.oc-tmp/rv-s4b.mjs`，干净 worktree `wt-s4b` = HEAD `8fd3e6c` + 仅 6 个 S4b 文件；baseline 165）：首轮 68 红 + 16 待定 → 12 处真盲点各补断言（`fxKeyOf` 空串 / `skillFxUrls` 去重、四槽、读 `player` / `_b2dSkillFx` scale 缺省与 0.6 下限、torso / head / feet 挂点、dur 450、grow / slash 奇偶方向 / ring 挂点 / cast-aura + cast-heal 的 `own()` / 非 wing 不放背后 / projectile + sword-rain 元素色）→ `RV_ONLY` 14 组复跑全红；3 组 `find` 串撞了 `equippedSkillIconUrls` 的同名行（B22 / B26 / B27）改唯一；2 组 typeof / 冗余守卫（B21 / B27）不进 RV。最终 **82 / 82 红，恢复后 165 / 165**。全量 **1477 / 1477**（61 文件，同一 worktree）、lint 0。

### 5. 遗留

- 专属层只有 1 帧，不做序列帧（和整体方案一致：单帧光效 + 程序运动）。
- `combatlogic.js` 的 `effectColor` fallback 蓝仍在逻辑层（`{ r: 0, g: 0.5, b: 1 }`），表现层 `skillColor` 兜住；以后数值表真加了 `effectColor`，表现层自动尊重。
- `fx-clone` / `fx-wing` 的实机观感（分身 / 背后翅膀的 scale、遮挡）没有人工看过——单测锁了挂点和 `zIndex`，下次实机走一遍分身术 / 追风步。

---

## 二十、S8-B 姿势立绘 + S8.4 打击感三轮（2026-12-28）

> 承接 §十八（S8.2 程序动画）/ §十九（S8.3 远程打击）。四笔功能提交：`2bf19f3`（S8-B 素材+通道）、`9822515`（S8.4a 连击读感）、`dbaa5eb`（S8.4b 地图跑动）、`b7a80bd`（S8.4c 两帧跑动循环）。另附技能测试 demo（`0377b1f` / `5a53932` / `0b578c1`）。用户验收「现在很好」。

### 1. S8-B 玩家姿势立绘（40 张 + 战斗事件换图通道）

- **素材**：10 角色（male/female × 5 档）× run/attack/cast/hit = 40 张 `-cut.webp` 入库；idle 复用既有 10 张。`famale-5-*` 拼写已改名。
- **朝向登记**（qfacing.js ART_FACING，逐张放大复核）：male 20 张全 `R`；**female-3-run/attack = `L`**（朝左，需镜像）；female-1/2/4-run/attack = `R`；female 全部 cast/hit = `F`（正面永不镜像）。磁盘扫描契约（battle2d.test.js L749）要求新图必须先登记。
- **通道设计**（battle2d.js）：`st.heroPoseTex[pose]` 纹理表 + `a.poseName` 当前姿势 + `a.idleTex` 还原源；换图走 `_b2dHeroSwapTex` → `_b2dApplyLayout` 重算布局；缺图（null）→ 静默降级不换图。4 张姿势图随场景预热；7 处动画钩子：近战普攻/技能/rush-multi 切 `attack`，projectile 蓄力 `cast` → 出手换 `attack`，剑雨/施法切 `cast`，受击切 `hit`，播完全部回 idle。
- **顺手修镜像 bug**：受击/冲刺恢复点 `_k * facing` → `_k * B2D.scaleXFor(a, a.facing||1)`（3 处）——实证 `L` 图敌人受击后翻面背对玩家；S8.4a 又补 1 处（普攻冲刺拉伸）。
- **测试**：battle2d 姿势通道 7 用例 + qartQbar pose 参数断言。

### 2. S8.4a rush-multi 连击读感

用户「三连斩还是直接过去直接回来」：旧版玩家停在身前只做 ±6px 微颤、斩击线 160ms 即逝、敌人只有第 1 斩有结算反馈。改：每斩前半程向敌人突进 10px（sin 单拱）+ 斩 2/3 显式 `_b2dHit(enemy)` 受击晃动（斩 1 仍由结算链触发，避免互相覆盖 hitAnim）。时序契约不动（RUSH 300 / SLASH 120×3 / HOLD 60 / BACK 300，hit 第 1 斩、end 回位后）。容差 8→15px 适配突进。

### 3. S8.4b 地图跑动接 run 图 + dustFx 崩溃修复

用户两个 report：①「地图上走路 Uncaught TypeError（qmap.js:919）」——落步尘土 Graphics 挂在 mapLayer 上，进战斗/重建场景时 `mapLayer.destroy({children:true})` 连尘土一起销毁，但 `state.dustFx` 数组不清，320ms 生命窗内的残留条目被新场景 ticker 撞上 `e.g.scale`（已置 null）→ TypeError。修三层：`engine.dispose` 清列表 + buildScene 重建清列表 + update 循环 `destroyed` 守卫。②「地图上跑看不出来人在跑」——单帧 idle 立绘 + ±4.5% 起伏假装在跑，run 姿势图一直没接进 qmap。修：建场景时同性别 5 档 run 图随场景预加载，`animateMapScene` isMoving 热切换 run 图、停下回 idle（走既有 wantUrl 缓存检查，缺图静默降级）。

### 4. S8.4c 两帧跑动循环

用户「run 和原图没有切换的过程……没有脚步交替感」：单帧 run 图一路拉到底读不出交替。经典二帧跑步循环：触地姿（双腿岔开 = run 图，身体最低）↔ 过渡姿（双腿并拢 = idle 图，身体最高），按步频相位交替——`sin(walkPhase)` 正半周显 idle、负半周显 run，与既有 bob 起伏**同相位**（高点并腿 / 低点岔腿触地，落步尘土也在负半周）——图、起伏、尘土三者同拍，零新资产。测试改为循环交替断言（40 帧采样 run 与 idle 都出现；停下 10 帧全 idle）。

### 4b. S8.4d 攻击技能身份分化 + 三连斩节奏清晰化（2026-12-28，测试人员反馈）

测试人员「所有的攻击技能特效都很雷同……基本看不出来三连斩节奏」；随后扩到全技能系「其他技能特效雷同程度也很高，最好不同技能的特效都能够有一些区别」。

**雷同根因**：6 个攻击技能只有 3 套 motion 骨架——1/5/9 共用 projectile（仅元素色不同）、13/17 共用 rush-multi（仅色不同）、21 独占 sword-rain；公共段（蓄力光环 + 光点汇聚 + 彗星拖尾 + 命中包）每发全放。三连斩读不出：SLASH=120ms < 人眼数拍下限（≈150ms/拍）、斩击线寿命 160ms 跨拍糊团、敌人 380ms 受击晃动三次完全重叠。

**`idiom` 身份字段**（SkillFx.js SKILL_FX 表驱动；**缺省/表外 fx 走旧行为 → 既有契约零破坏**）：

| 技能 | idiom | 演出分化 |
|---|---|---|
| 1 重击 | heavy | 蓄力后仰 0.14 rad（沉）、命中抖屏 + 击退 20px + 大光圈 |
| 5 气刃斩 | blade | 波动刃：弹道正弦游走 ±10px + 高弧，菱形双层刃尾 |
| 9 玄剑诀 | quick | 拖尾 14ms 密尾、光圈 0.8×、击退 10px（干脆） |
| 13 紫焰掌 | blaze | 终拍十字闪爆火色小震 |
| 17 寂灭一击 | bolt | 终拍十字闪爆 + **全屏雷白闪**（lightFlash 2.2）+ 大震 |
| 21 鸿蒙紫气 | storm | sword-rain v3.6：剑体 96px 紫色解剖小剑（swordArt quick 形制 + **白描边**，剑尖朝下）+ 同色光点尾 + 插地/命中包随元素色；**蓄力光柱**（玩家身后窄柱升起 + 白芯，v3.5 新增——原版只有细环「太细」）；收尾**手绘紫柱**（宽柱身 0.55×身宽 + 白芯 + 地面环）——fx-pillar 金贴图 **v3.6 彻底移除**（tint 乘法压不死金色本色，用户两轮复验「还是有金色」），手绘柱是唯一光柱 |
| 2/6/10/14/18/22 防御系 | dome/bubble/plates/flash/wheel/vortex | 护罩形状层：穹顶弧/呼吸圆泡/环绕甲片/金光爆闪+光柱/五色环轮/漩涡弧；vortex 光点内旋、wheel 切向旋转 |
| 3/7/11/15/19/23 恢复系 | stream/sprout/rain/pillar/phoenix/haloRing | 头顶光核：细流柱/双叶新芽/顶部云阵+密雨（18 滴）/高光柱/双翼弧光+余烬上飘/大光环 |
| 4/8/12/16/20/24 特殊系 | eye/gale/mirror/eruption/pulse/condense | 符纹层：瞳环/水平流线+光带拉平/镜像方框/上升火苗/同心波纹/内敛太极圈 |

**三连斩节奏**：斩间隔 120→170ms、斩击线寿命 160→90ms（不跨拍）、敌人受击短版（`_b2dHit(a,kind,{quick:true})` 140ms 半幅）、三刀形状分化（横扫宽弧 / 纵劈窄高弧 / 致密终拍弧）+ 终拍十字闪爆。旧契约「同屏 ≥2 条斩击线」正是糊团的原因，**反转为 ≤1 条**。

**v3.8 分级顿帧**（用户「分段攻击还是太快了，能不能在击中的时候停顿多一些」——合理，即行业标准 hit-stop）：rush-multi 动画本体从墙钟改读**战斗时钟 B2D.now**，每斩命中登记冻结窗——斩 1/2 = **90ms**（普攻 70 → 深）、终拍 = **160ms**（终结感）；「撞上 → 全场（含玩家）真停 → 下一拍」。敌人斩 2/3 晃动 140→**220ms 中幅**（顿帧出窗后仍可读）。配套修 B2D.now 连续登记窗的**时钟前跳** bug（旧公式 t0=墙钟，连斩逐拍登记会把战斗钟向前跳 = 上一拍特效瞬间过期；改记 t0=登记时战斗时刻 + wall0=登记墙钟）。快感的本质：不是拍距快，是每拍「撞击→世界停一下」。

**测试**：battle2d 116→124（+8）；蓄力峰值契约随 heavy 更新（|rot| 0.1→0.14 rad）。全量 1815 绿。坑：假 PIXI 无 `arc` → 弧线一律 `quadraticCurveTo` 近似；终拍 effect 寿命短于采样窗 → 测试要边跑边捕获。

### 5. 技能测试 demo（skill-test.html）

用户要「只测试技能的 demo」（其他技能等级低试不了）。`scripts/make-skill-demo.mjs` 从 index.html **机械派生** skill-test.html（全量 DOM + 50 脚本链零缺件；index.html 变更后重跑同步）+ `skill-test.metadata.js`（ES module 快照——原文件在 server.js 伺服黑名单）。demo 层零游戏代码改动：免登录 stub（掐 login 跳转 + `/api/*` 本地短路）+ 控制器（24 技全学满级 + 零冷却零耗蓝 + 木桩不死不还手 + 底部换招条 + 性别/形象档切换）。
两个坑：① `player.skills` 结构真实链路由服务器 `/api/load` 补（server.js L507），demo 短路后 `initializeNewPlayer` 读 `skills.levels` 炸——控制器前置补齐（与 server.js 同形状）；② 补齐代码曾插在 `const P` 声明前 → TDZ ReferenceError——改全路径 `game.persistentState.player.skills = ...`。产物必须放**仓库根目录**（server.js 静态白名单不伺服 `demos/`）。

### 6. 遗留

- run 姿势战斗侧未用（战斗位移靠壳移动，地图侧 S8.4b/c 已接）。
- 3~4 帧跑步序列动画（更顺滑）需要 20~30 张新图，待用户观感反馈再定。
- demo 的 skill-test.html / skill-test.metadata.js 是生成产物，手改会被下次生成覆盖。

---

## 十三、S5 实施记录（2026-12-21）

目标（设计 §六 可选步）：24 条预录语音 + 24 条每技能专属音效——技能语音不再依赖本机 TTS 音色，技能释放音不再 6 个技能共用一条。**逻辑层零改动**（`combatlogic.js` 不动：S2 已把 `fx.voiceUrl` / `fx.soundId` 放进 payload）；不碰 `loadGame` / 存档；本轮按用户决定**只做单测 + 逆向验证，无 Playwright 实机探针**。

### 1. 素材与生成脚本

| 素材 | 生成 | 规格（`.oc-tmp/s5-doc-facts.mjs` 输出） | 接线 |
|---|---|---|---|
| 24 条预录语音 `assets/audio/voice/skills/skill-<imageId>.wav` | `scripts/audio/gen-skill-voice.mjs`（从 `game-metadata.js` 读 24 个 `baseDisplayName`，写 UTF-8 manifest）→ `scripts/audio/gen-skill-voice.ps1`（Windows SAPI `Microsoft Huihui Desktop`，rate +2，`SetOutputToWaveFile`）；文案「技能名 + ！」 | 22.05kHz / 16-bit / mono，1.11~1.65s，47.8~71.2KB，共 1422.3KB；24 条内容两两不同 | `SKILL_FX[id].voiceUrl` → `AudioManager.scheduleSkillVoice` → `SkillVoicePlayer.speak(text, { clipUrl })`；`voiceMode='clip'` 只用 clip（无 clipUrl 静默）、`'both'` 有 clip 用 clip 否则回落 TTS、`'tts'` 仍走 TTS |
| 24 条每技能音效 `assets/audio/skills/skill-<imageId>.wav` | `scripts/audio/gen-skill-sfx.mjs`（纯 Node、零依赖、`mulberry32` 播种 → 确定性可复现） | 22.05kHz / 16-bit / mono，0.62~1.0s，26.7~43.1KB，共 828.8KB | `SKILL_FX[id].soundId = 'skill-sfx-<id>'`，`index.html` 24 个 `<audio id="skill-sfx-N">`（`<source type="audio/wav">`），`AudioManager.knownSkillSounds` 加入 24 个新 id（旧 7 个共享 id 保留作 type / element fallback） |

音色设计（`gen-skill-sfx.mjs`）：`ELEMENT_SFX[fx.element]` 给基频 / 波形 / 扫频 / 二倍频 / 噪声量 / 亮度（8 种元素：fire 低沉上扫 + 噼啪、ice 高频清亮、wind 气声、thunder 低频爆裂、metal 金属泛音、light 明亮、wood 温润、dark 低鸣），`fx.motion` 给音型（projectile 蓄力→射出、rush-multi 三连斩、sword-rain 6 连落剑 + 落点、cast-aura 三音和弦、cast-heal 上行琶音、cast-self 两音上跳），再按 `(id×7)%12` 半音移调 + `0.86 + (id%4)×0.08` 倍率错开同元素 / 同 motion 的技能（24 条元素分布：fire 4 / metal 3 / wood 4 / wind 3 / ice 1 / light 4 / thunder 3 / dark 2）；末尾 tanh 软削波 + 峰值归一 0.86 + 3ms 淡入 / 30ms 淡出。

`gen-skill-voice.ps1` **只允许 ASCII**：Windows PowerShell 5.1 按 ANSI 读无 BOM 的 `.ps1`，中文注释会把解析搞坏（首次运行即踩到：`ParserError: MissingExpressionAfterToken`）；中文只放 UTF-8 manifest JSON。

### 2. 实现（改动面）

- `src/combat/SkillFx.js`：24 棵树 `soundId` 从共享 id 改为 `skill-sfx-<imageId>`，`voice: true` 行增加 `voiceUrl: 'assets/audio/voice/skills/skill-<imageId>.wav'`（普攻 0 不变：`attack-sound` / `voice: false` / 无 `voiceUrl`）；表注释同步。`voiceLine` 仍留空（缺省回退 `baseDisplayName`）。
- `index.html`：`skill-special-sound` 后插入 24 个 `<audio id="skill-sfx-N" preload="auto" volume="1" loop="false"><source src="assets/audio/skills/skill-N.wav" type="audio/wav"></audio>`（+97 行）。旧 7 个共享 `<audio id>` 保留。
- `src/audio/AudioManager.js`：`knownSkillSounds` 在 `skillSoundMap` 值之外加 `skill-sfx-1..24`（+2 行）；`battle:skill` 的 `soundId` 优先逻辑不变。
- `combatlogic.js` / `SkillVoicePlayer.js` / `audio.js`：**零改动**（每技能音效走 `playSound` + `<audio id>`，不走 `playSkillSound`，所以不涉及它写死的 `audio/mpeg`）。
- 新增 `scripts/audio/gen-skill-voice.mjs`、`gen-skill-voice.ps1`、`gen-skill-sfx.mjs`。

### 3. 单测（TDD 红 → 绿）

- 首轮 10 条红（`SkillFx.test.js` 6、`AudioManager.test.js` 3、`combatlogic.test.js` 1）+ 既有 116 条绿。
- `SkillFx.test.js` 23 → **31**（+8）；`AudioManager.test.js` 38 → **41**（+3）；`combatlogic.test.js` 改写 1 条既有 payload 断言（条数不变，clean tree 该文件 52 条）。明细见 §七 表。
- `combatlogic.test.js` 那条改写：`payload.voiceUrl` 从 null → `assets/audio/voice/skills/skill-1.wav`、`payload.soundId` = `skill-sfx-1`；「SKILL_FX 有 voiceLine / voiceUrl 时优先」用例的 `finally` 从 `delete` 改成还原旧值——S5 后表里自带 `voiceUrl`，`delete` 会把预录配置弄丢（这条是写测试时提前发现的坑）。
- 首轮之后补强素材断言：chunk 级 WAV 解析（`fmt ` / `data` chunk → 时长 / 采样率 / 位深 / 声道 / PCM 峰值），非静音、voice 24 条内容两两不同、sfx 与 `gen-skill-sfx.mjs::encodeWav(buildSkillSfx(...))` 逐字节一致、`gen-skill-voice.mjs` 也在仓库里。
- **逆向验证 29 组全红**（`.oc-tmp/rv-s5.mjs`，干净 worktree `wt-s5` = HEAD `1b7a24e` + 仅 S5 文件；`index.html` / `combatlogic.test.js` 用 `pick-hunks` 只取本次 hunk——`combatlogic.test.js` 的同事 `_defeated` hunk 不进；baseline 124）：`voiceUrl` 缺失 / 指错文件 / 普攻也填（V1~V5）、`soundId` 回退共享 / 重复 / 未登记（V6~V8）、`index.html` 缺 `<audio>` / source 错 / type 错（V9~V12）、`AudioManager` 白名单不加 / 只到 23 / 从 0 起 / 不走 `soundId` / clipUrl 恒 null（V13~V17）、`combatlogic` payload `voiceUrl` / `soundId` 恒 null（V18~V19）、wav 清零（V20~V21）、缺素材 / 孤儿素材 / voice 内容重复 / sfx 改 1 字节（V22~V26）、删生成脚本（V27~V29）→ **29 / 29 红，恢复后 124 / 124**。全量 **1488 / 1488**（61 文件，同一 worktree）、lint 0、EOL 单一。

### 4. 遗留 / 说明

- 预录语音是 Windows SAPI 合成音色（Huihui），不是真人 / 商业 AI 配音——比运行时 TTS 稳（不依赖浏览器中文音色），但仍是机械音；要换更好音色只需同名替换 `assets/audio/voice/skills/skill-<id>.wav`（`voiceUrl` 不变）。
- `voiceMode` 默认仍是 `'tts'`（S2 既定）：预录 clip 需玩家在设置里切到「仅预录 / 预录优先」才生效；是否把默认改成 `both` 不在本轮范围。
- 音效音量平衡 / 听感（是否刺耳、和 BGM 比例）未做人工试听 + 实机探针；单测只锁「文件存在、格式合法、非静音、接线正确」。
- `gen-skill-voice.ps1` 仅 Windows PowerShell 可跑；素材已提交，日常开发不需要重跑。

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

## 十五、S7 实施记录（2026-12-22）：普攻强化包——拖尾 + 命中光效

玩家原话「战斗太简单、不要直来直去」的高频来源：24 个技能有 6 种运动 + 两层光效（S3/S4b），**普攻**还是原始冲刺——没有拖尾、命中只有受击方闪红。普攻是战斗里最高频的动作，观感权重最大。S7 = 普攻链路补齐，**改动面 `battle2d.js`（+65 / −11）+ `game.js`（+3：crit 透传）**，逻辑层其余零改动，全部复用 S4a/S4b 基建（`spawnFx` / `hitFx` / `_b2dTrail`）。

### 1. 改动面（battle2d.js 8 处编辑，4 条链路；game.js 1 处）

| 链路 | 改动 |
|---|---|
| `_b2dTrail(b3d, x, color, lucky, yRatio)` | 加第 5 参数 `yRatio`（挂点高度比例，缺省 0.45 = 躯干；灵宠矮传 0.3）；`color` 收 `{r,g,b}` **或 int**；effects 加 `trail: true` tag；**无 `_b2dState` 静默 return**（`enemyHitCallback` 回归的最小战斗壳没有 2D 状态——不防御会 12 条全炸，见 §十五.3） |
| `playAttackAnimation(hit, end, opts)`（单敌普攻） | 签名加 `opts`；冲程 30%~70% 每 28ms `_b2dTrail`（`B2D.ATTACK_TRAIL_COLOR` 青白）；hit 帧（0.45）`fx-slash`（`B2D.ATTACK_FX_TINT`，按敌人宽度缩放）+ `opts.crit` 叠 `fx-ring`（金） |
| `playAttackAnimationToTarget`（多敌普攻） | 同上（无 opts——多敌普攻路径暂无 crit 透传，挂点用目标 actor） |
| `playEnemyAttackAnimation`（敌人普攻） | 冲程拖尾（暗红 `{0.75, 0.25, 0.25}`）；命中链路不动（S4a 的 `hitFx enemy` burst/抖屏/暴击 pillar 已在） |
| `playPetAttackAnimation`（灵宠普攻） | 冲程拖尾（灵宠色 `rgbToInt(o.color, petColor(info))`，yRatio 0.3）；命中链路不动（S4a `hitFx pet` 已在） |
| 常量 | `B2D.ATTACK_TRAIL_COLOR = {r:0.7, g:0.92, b:0.95}`（青白「灵气」）、`B2D.ATTACK_FX_TINT = 0xb3ebf2`——技能用元素色，普攻中性色不抢戏 |
| `game.js::attackEnemy`（crit 接线） | `playAttackAnimation(hit, end, { crit: playerResult.data.isCrit === true })`——暴击信息本来就在调用点算好，之前只用来选 `createAttackEffect` 颜色，现在透传表现层（未暴击传 `false` 不是 undefined——表现层 `o.crit === true` 全等判断） |

**回调契约不变**（hit / end 时序、`isAttacking` 门控、归位逻辑一行没动）；`playAttackAnimation` 新 `opts` 是**追加参数**，现有调用 `playAttackAnimation(hit, end)` 完全兼容（`o = opts || {}`）。

### 2. 测试（TDD 红 → 绿 + 1 次补红验证）

- `tests/combat/battle2d.test.js` +4 条（S7 块）：①玩家普攻拖尾（`e.trail`）+ 命中 `fx-slash`（`e.fx`）+ 回调/归位不变；②暴击 `fx-ring` 叠加（`e.key` 含 `fx-ring`）；③敌人冲程暗红拖尾 + 既有 `fx-burst` 不变；④灵宠冲程灵宠色拖尾（低挂点）+ 既有 `fx-slash` 不变。测试用 S3 的帧驱动（`s3Setup`/`s3Run`，frameMs 0 完全控时钟）。
- 首轮 2 红（玩家普攻 2 条）→ 实现 → 绿；敌人 / 灵宠 2 条是**补写**的（实现后补），做了**补红验证**：临时撤掉敌人拖尾注入 → 该测试红 → 恢复。灵宠条目写的时候踩了 `s3Setup` 参数坑（`pets` 要放 `over` 不是 `opts`——`s3Setup(over, opts)`）。
- `tests/regression/enemyHitCallback.test.js` +1 条：玩家普攻暴击 `crit` 透传（暴击 `{crit:true}` / 未暴击 `{crit:false}`）——先做**补红验证**（临时撤掉 game.js 的第三参 → 红 → 恢复），再恢复接线。
- 回归：`battle2d.test.js` **86 → 90**（+4）；`battle2d-fx` / `battle2d-ui` / `combatlogic` 163 条全绿；**`enemyHitCallback` 最小战斗壳 16/16**（曾 12 条全红，见 §十五.3）；crit 透传后 15/15。
- **合并周（2026-12-22）补 1 条**：`playAttackAnimationToTarget`（多敌普攻）此前被我改了实现却没落测试（当时插入脚本三次都没落盘，虚惊——文件没坏，但覆盖确实是 0）。补：多敌场景 `createMultiEnemyBattleScene` + s3 帧驱动锁「冲程拖尾 + 命中 fx-slash + 回调 / 归位不变」。修了两个用例自身 bug：`s3Setup` 返回无 `env` 字段（`flushAll` 直接在顶层）、`r2` 缺 `T0` → `clock.now = NaN` → progress 永远 0。`battle2d.test.js` 90 → **92**。
- 没做 Playwright（按团队决定）。

### 3. 事故记录（诚实写进文档）

实现过程中发生两件事，都如实记录：

1. **`git checkout -- battle2d.js` 事故**（Taboo #6 禁止的操作，笔误触发）：把 S7 未提交的实现回滚到 HEAD，随后在旧文件上注入敌人拖尾导致 7 个测试失败。处置：清理残留注入 → 从编辑记录**重做全部 8 处编辑** → 90/90 绿。
2. **回归面收窄漏跑最小壳**：最初只回归了 `battle2d` 4 个文件，漏了 `enemyHitCallback.test.js`——它用**没有 `_b2dState` 的最小战斗壳**驱动真实 `playAttackAnimation` / `playEnemyAttackAnimation`，S7 注入的 `_b2dTrail` 直读 `_b2dState.actors` → `TypeError` → 12 条全红。处置：`_b2dTrail` 加静默防御（和 `spawnFx` 同一模式），16/16 绿。**这暴露了「动画函数被两套测试基建消费」（battle2d 帧驱动全套 + enemyHitCallback 最小壳），后续改动画函数必须跑两边的回归**。

3. **合并 MapBgm WIP 时抓出 TDZ 事故**（2026-12-22，接手同事的 BGM 工作时的 review 发现）：`battle2d.js::createBattleScene` 的开战 BGM 接线 `window.mapBgm.playBattle(dungeonId || null)` 引用了函数体**后面**才 `const` 声明的 `dungeonId`（L110）——MapBgm 已加载的生产环境**每次开战 ReferenceError、战斗场景建不出来**。测试没抓到的原因：`battle2d.test.js` 的 vm 沙箱没有 `window.MapBgm`，永远走 else 分支（battle-music 兜底）。处置：内联表达式修复 + 新用例锁「副本传 id / 野外 null / 未加载兜底」，RV：把 bug 放回去 → 恰好 1 红（`Cannot access 'dungeonId' before initialization`）→ 恢复。**教训**：新接线引用函数体内的局部变量时，先检查声明顺序；给「沙箱里没有的全局」写分支时，必须有用例注入该全局走 then 分支。
4. **副本音乐叠加**（同一次 review 发现）：`dungeon.js::playDungeonMusic` 进副本照播旧 `dungeon_*.wav`，而 MapBgm 同时播副本专属曲（同一批旋律的 ogg 版）——**两首一起响**。修复：`playDungeonMusic` 加守卫（MapBgm 已加载 → 只停旧 wav 不播）；MapBgm 未加载（老缓存）旧行为原样。RV：禁用守卫 → 1 红 → 恢复。`dungeon.test.js` 28 → **30**。
**教训**：未提交工作的恢复只能用脚本从编辑记录重建，永远不要用 `git checkout --`；写批量编辑脚本时每写一段就跑语法检查，不要攒一个大脚本；改共享动画函数后，回归面必须覆盖所有消费该函数的测试基建。

### 4. 遗留

- `playAttackAnimationToTarget` 仍没接 `opts`（多敌模式的 crit 信息不通到表现层；`attackEnemyTargeted` 本身是无调用方的死代码，多敌普攻实际走 `useSkill('attack')` → melee 路径，影响面待查）——单敌路径已在 S7 接通（`game.js::attackEnemy` 第三参）；多敌链路的**拖尾 + fx-slash 已有测试锁**（2026-12-22 合并周补），crit 透传仍缺。
- 敌人拖尾挂在玩家 actor 的躯干高度公式上（`_b2dTrail` 内部用 `st.actors.get(b3d.player)` 是历史设计），敌人比玩家高 / 矮时拖尾高度略有偏差——视觉可接受，真要修给 `_b2dTrail` 加 actor 参数。
- ~~战斗 BGM 素材包未接线未提交~~ **2026-12-22 已由 MapBgm 接线并随合并提交**（`src/audio/MapBgm.js` + 40 个 `<audio>` 元素；`docs/systems/audio-system.md` 有完整接线表）。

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
## 十七、S8.1 实施记录（2026-12-28）：通用命中包——hit-stop 定格 + 火花 / 尘环 / 抖屏 / 双层光圈

玩家反馈「打击感」缺口的底层原因：命中 = 受击方闪红 + 平移，命中瞬间**没有时间感**（无定格）、没有空间感（无火花 / 尘环）、没有镜头感（无抖屏）、没有能量感（无光圈）——画面在命中那一刻「无反应」。S8.1 把这四件事做成一个可复用的命中包，五条命中链路（近战普攻 / 技能冲刺 / projectile / sword-rain / 后续接入 hitFx）说同一种打击语言。

### 1. 三个新原语

| 原语 | 定义 | 说明 |
|---|---|---|
| `B2D.now(b3d)` | 冻结窗内钉在冻结起点，出窗后 = `w.t0 + max(0, 墙钟 − (t0+dur))` | 战斗时钟。**单调不回退**（不像「墙钟减总冻结量」方案会把时间拨回去，会复活已过期特效并改写 t0）。演出层所有读时间的地方（effects 进度 / 动画 elapsed / 拖尾节拍）都换它 |
| `game._b2dHitStop(b3d, dur)` | 登记 `st.freezeWin = { t0, dur }` | hit-stop 定格。hit 回调在冻结**前**已发（伤害数字先出，画面再定格）；end 顺延 70ms 无害（只触发反击）。重复命中重设窗口起点 |
| `game._b2dImpactPack(b3d, x, y, { col, big, groundY, sparks, dust, shake })` | 火花 8（big 11）条白线 + 地面尘环 + 抖屏 0.08~0.1/160ms + 双层光圈（外技能色 + 内白） | 统一打击语言。全 Graphics 零贴图；opts 裁剪档供多落点场景 |

### 2. 五口接线

| 链路 | 接线点 | 档位 |
|---|---|---|
| 近战普攻 `playAttackAnimation` | 命中帧（45%）敌人躯干 | big = crit |
| 多敌普攻 `playAttackAnimationToTarget` | 同上（指定目标躯干） | big = crit |
| 技能冲刺 `playSkillAttackAnimation` | 命中帧（45%）敌人躯干 | big = crit |
| projectile `landProjectile` | 投射物销毁那一刻（**在 `if (proj)` 里**——收尾段每帧都调 landProjectile，不防会重复放 6 遍） | big = lucky |
| sword-rain 收尾 | 落完那一刻每敌一包 + 全场定格 70ms | big 恒 true |

### 2b. 范围收敛：hitFx（受击方）不动

hitFx 的三条链路（灵宠 → 敌人 fx-slash / 敌人 → 玩家 fx-burst / BOSS 抖屏 / 暴击 fx-pillar）的抖屏 / 光效语义已由 S4a 的 8 条测试锁定（「普通命中不抖屏」的语义是「**敌人打玩家**不抖屏」——给玩家的画面强刺激应该让玩家自己的命中更重；「BOSS 打玩家才抖屏」）。给受击方也加命中包会破坏「攻击方=强反馈」的镜头语言，所以 S8.1 收敛为「**攻击方**五口」，hitFx 留到 S8.4 的独立评估步（与契约重写一起做，每处抖屏语义逐条 review）。

### 3. 测试：S3 帧数锚没有被 70ms 冻结破坏

- 新增 2 条（attle2d.test.js 94 → 96：命中包成分可裁剪 + 冻结窗时序）；其余 94 条**零改动**全绿——S3 的帧数锚（projectile 8+8+6 帧契约、rush-multi 第 7 帧第 1 斩 / 3 斩 3 抖屏、sword-rain ~34 帧收尾）**没有被 70ms 冻结破坏**：动画 elapsed / effects 进度 / 抖屏 p 都读 B2D.now（冻结窗内钉住），墙钟一直在走，**帧序号没变**——定格期间帧序号照常推进（rAF 不等冻结），动画/特效整体顺延但帧数不变。
- TODO L197 的预判「锁精确帧数的测试各 +1 帧」**没有发生**：演出时钟与帧序号解耦。
- 遗留到 S8.3/S8.4：hitFx 接入评估、万剑诀每剑插地小火花（110ms 错开）+ 预警圈。

### 4. 验证

- 红 3 条（先写测试：`_b2dImpactPack` / `_b2dHitStop` / `B2D.now` 全部 not a function）→ 实现 → S8.1 组 3/3 绿 → battle2d.test.js 97/97 → combat 459/459 → **全量 74 文件 1776/1776 + eslint 0**。
- 中途两处设计修正：① 命中包并入 hit-stop（接线口忘了调 `_b2dHitStop`，被新增的接线测试抓出——红测试先行的价值）；② `pushFx` 的 t0 改用 `B2D.now` 登记（与进度时钟同源：冻结瞬间放的特效进度从解冻起算，不会 p<0；也顺延了「暴击轮 fx-burst n=2」的根因）。
- RV ×2 已做（撤改 → 跑 → 恢复，各恰好 1 红）：① 撤 `playAttackAnimation` 的 `_b2dImpactPack` 调用行 → S8.1 接线测试红；② 注释掉命中包内 `_b2dHitStop` 登记行 → S8.1 冻结窗时序测试红。接线契约由新增的「S8.1 接线」测试永久锁定。
- demo `demos/animation-compare.html` 的 hit-stop / 尘土 / 抖屏参数以本节为准（70ms / 320ms 尘环 / 160ms 抖屏 / 双层光圈 300ms）。

---
## 十八、S8.2 实施记录（2026-12-28）：程序动画——先蓄后发 + squash & stretch + 受击后仰 + 待机活起来 + 地图跑动

玩家原话「人物太死板」「跑动走动都是飘」。S8.2 不加一张贴图，全部用程序通道（位移曲线 / 缩放 / 旋转 / 短命粒子）把「活起来」做出来。零位移契约不动：位置时序锚（hit 在 45%、end 收位）原值全绿；旋转 / 缩放是自由通道（S3 测试没锁）。

### 1. 战斗侧（battle2d.js）

| 通道 | 实现 | 参数 |
|---|---|---|
| 冲刺预备回拉 | rushTimeline 升级：progress 0~12% 向后拉（sin easeOut），峰值 12px——「先蓄后发」 | 12px / 60ms |
| 到位 overshoot | 冲程分两半：前半 easeOutCubic 冲过头（峰值 108% @ progress 0.565），后半 easeOutBack 弹回收招 | 8% 过冲 |
| squash & stretch | rushStretch(progress)：预备段压扁 0.94→1 → 冲程拉伸 1→1.08 → 收招归 1；sprite.scale.x = _k × facing × stretch（镜像语义正确） | ±8% / 峰值 1.08 |
| 受击后仰 | _b2dHit 登记 tilt 通道（±0.18 rad ≈ 10°，方向 = 受击方向）；_b2dStepHit 叠加 sin(p·π) 单拱形，回正后交还壳旋转 | 0.18 rad / 380ms |
| 待机呼吸 | scale.y ±1.2% → ±2%，重心摆 ±0.5°（sin t×1.1，与呼吸错拍） | ±2% / ±0.0087 rad |
| 待机 fidget | 待机超 5s 触发随机小动作（600ms 单拱 0.06 rad + 耸肩 1.5%），播完清空重新计时；受击 / 动画期间挂起并重置计时 | 5s / 600ms |

### 2. 地图侧（qmap.js）

| 通道 | 实现 | 参数 |
|---|---|---|
| 跑动起伏 | ±2.5% → ±4.5%（walkPhase 正弦不变，幅度加大） | ±4.5% |
| 前倾 | 移动中恒定 −4°（0.07 rad）+ 步频摆动 ±0.03 叠加 | 4° |
| 步频横向舒缩 | scale.x = 布局 × artScaleX × breatheK（移动 ±2% / 待机 ±1.2%）——单帧立绘「像走路」的关键 | ±2% |
| 待机呼吸 | ±0.8% → ±2% | ±2% |
| 落步尘土 | 步频相位过零（sin < −0.88）放一撮 Graphics 椭圆（320ms 扩散淡出），state.dustFx 短命特效数组驱动（qmap 无 battle2d 的 effects 系统，自建 12 行迷你版） | 320ms / 每步一撮 |
| easeOut 减速 | map.js 点击滑行：最后 3 单位内位移线性衰减到 35%——到达渐停不「急刹车」。waypoint / 边界 / 摄像机 / onArrival 契约不动 | 3 单位 / 35% |

袍摆摆动不做：立绘是单帧贴图，没有骨骼可弯——真袍摆需要序列帧或网格变形，超出「零贴图」底线，留给后续美术资产升级。

### 3. 测试与验证

- 红 5 条先行（battle 4 + qmap 2，其中待机合并 1 条）：预备回拉 / overshoot / squash & stretch / 受击后仰 / 待机呼吸+fidget / 起伏+前倾 / 步频舒缩+尘土。
- 中途两处发现：① easeOutBack 初版公式漏写平方项（c1·x¹ 而非 c1·x²），中段出现负值会把角色弹到 1.28 倍处——写测试时手算曲线抓出；② 受击后仰测试初版走 playAttackAnimation 桩回调，hitAnim 永不登记（hitAnim 由 combatlogic 回调链的 hitFx 触发，表现层桩不连逻辑层）——改为直接调 hitFx（= 真实回调链入口），这也是「表现层测试必须显式触发受击」的契约记录。
- 旧测试 1 条更新：后仰回正断言 toBe(壳) → |rot − 壳| < 0.01（重心摆是新的待机常态，回正 ≠ 冻结）。其余 1778 条零改动全绿。
- 全量 74 文件 1783/1783 + eslint 0；RV ×2（回拉幅度归零 → 预备回拉红；breatheK 置 1 → 步频舒缩红）各恰好 1 红后恢复。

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
## 更新历史

- **v2.0（2026-12-23）** — 特效 review 修复包（P0 元素数据 + P1 投射物观感/吞回调 + P2 杂项）。① **P0**：逻辑层元素单一来源改 `fx.element`——此前 `skill.effectColor` 在数值表里不存在，`useSkill` 的 payload.skillElement / 蓄力 / 闪光恒 fallback 蓝、命中爆点 `getSkillElementType` 恒 `'wind'`（24 个技能爆点恒绿、横幅描边恒绿）；`SkillFx.ELEMENT_HEX/ELEMENT_RGB/elementColorOf` 新增，与 `battle2d-fx.js::ELEMENT_COLORS` 同一套色（测试锁两表不漂移），fx 未加载回落旧链路。② **P1**：重击 / 气刃斩 / 玄剑诀 `projectileShape:'sword'`——剑形剑气（Graphics，直线 + 摆动、不旋转、拖尾 24ms），替代「方形图标空中转 2 圈」（玩家观感「扔技能过去」的来源）；未配形状的 projectile 仍走图标（测试锁定）。③ **P1**：`playSkillAnimationByMotion` 的 `isAttacking` 分支不再吞回调——动画照旧忽略（防位置打架），但 `onHit`/`onComplete` 同步补发（与场景未就绪分支同一哲学：冷却已登记、回合已推进、音效已播，结算不能凭空消失）。④ **P2**：thunder 元素色金黄 `0xffee58` → 紫雷 `0xee82ff`（鸿蒙紫气名字是「紫气」；寂灭一击 / 神识感应一起变紫雷）；`qart.js::SKILL_ART` 注释按 metadata 重标（旧注释大面积错标 type）；本文件 §一.2 节选去掉 S2 时代旧值（以代码为准）。测试：`combatlogic.test.js` 60 → 64（P0 三色 + payload）、`battle2d.test.js` 92 → 94（剑气时序 + isAttacking 结算）、`battle2d-fx.test.js` 3 → 4（两表不漂移）、`SkillFx.test.js` +1（projectileShape 契约）；全量 1665 / 1665、lint 0。§一.1 / §一.2 / 字段表已更新。
- **v1.10（2026-12-23）** — 全念模式（§十六）：用户「每个技能都读名字，只有普通攻击不读」——`SkillFx.js` 17 个 `voice:false→true`（24 技能全念，普攻除外）；`AudioManager` 喝声收敛（`voice!==true` 才播——念名与发力声不叠加，普攻照播）；clip 重新生成 14 → 48 条（24×男女 edge-tts 占位，真人录音同名替换）。`SkillFx` 2 条 / `AudioManager` +1 / `combatlogic` 1 条测试同步，RV ×2 各恰好 1 红；§四 / §六 / §七 / §十四.4 相应更新。
- **v1.9（2026-12-22）** — S7 合并周收尾：① `playAttackAnimationToTarget` 补测试（90 → 92）——S7 改过实现但用例三次都没落盘，覆盖为 0，补齐并修用例自身 2 个 bug（`s3Setup` 返回无 `env`、帧驱动 `r2` 缺 `T0` → clock NaN）；② 接手同事 MapBgm WIP 的 review 抓出 **TDZ 事故**（开战 BGM 接线引用了后面才 const 的 `dungeonId` → MapBgm 已加载时每次开战 ReferenceError）→ 修复 + 新用例锁接线（副本 id / 野外 null / 未加载 battle-music 兜底）+ RV；③ 副本音乐叠加修复（`playDungeonMusic` 守卫：MapBgm 在 → 旧 wav 只停不播）+ dungeon.test.js 28 → 30 + RV。§十五.2 / §十五.3（+第 3、4 条事故）/ §十五.4 / §七 已更新。战斗 BGM 全链路（MapBgm）见 `docs/systems/audio-system.md` 新节与 CHANGELOG。
- **v1.8（2026-12-22）** — S7 落地（§十五）：普攻强化包——玩家普攻拖尾 + 命中 `fx-slash`（暴击叠金 `fx-ring`）、敌人 / 灵宠冲程拖尾；`_b2dTrail` 加 `yRatio` 挂点参数 + `trail` tag + 无 `_b2dState` 静默防御；`game.js::attackEnemy` 透传 `{ crit }`（暴击金环在生产路径真正可达，不再是死分支）。`battle2d.js` +65/−11 + `game.js` +3，逻辑层其余零改动；`battle2d.test.js` 86 → 90、`enemyHitCallback.test.js` 14 → 15；普攻观感和技能冲刺同一语汇（青白灵气色，不抢元素色戏）。§六 加 S7 行 / §七 测试表更新；§十五.3 记录两件事（`git checkout --` 事故 + 最小壳回归漏跑抓出 `_b2dTrail` 无防御——教训：改共享动画函数必须跑两套消费方回归）。
- **v1.7（2026-12-21）** — S6a 落地（§十四）。三轮试音结论：TTS 念不出「喊」（文本加「哈」/ 参数推极限 / 后期压缩过载混响都没用）→ 分层：喝声层真人录音（`GruntBank`，素材位留空）+ 念白层只给 7 个大招、按性别选音色。实施修正：① `voiceUrl`（绝对路径）→ `voiceKey`（逻辑层不知道性别，`AudioManager` 读 `game._user.gender` 拼）；② 念名从 24 个收到 7 个（每系最高阶 + 攻击系多 2 个）——「每次放技能都念一遍」是平淡感的来源之一；③ 横幅条件从 `voice` 改成 `voiceLine`（只喝声的技能横幅照常）+ 去韵律标点；④ S5 的 SAPI wav / `.ps1` 删掉，换 edge-tts mp3（1422KB → 138KB）；⑤ `GruntBank` 用清单（`GRUNT_MANIFEST`）而不是扫目录——纯模块能在 node 里测，且「说有 N 条 → 目录恰好 N 条」有测试锁。§四 预录行 / §五 / §六 S6a 行 / §七 测试表已更新；§十四.4 是给开发者的录音指南。
- **v1.6（2026-12-21）** — S5 落地。实施修正：① 每技能音效走 `soundId = skill-sfx-<imageId>` + `index.html` `<audio id>` + `AudioManager.knownSkillSounds` 白名单，不是原稿 §三.3 说的 `SKILL_FX[].soundUrl` / `audio.js::playSkillSound`（后者把 `<source type>` 写死 `audio/mpeg`，而 `soundId` 白名单优先级已排最前）；② 预录语音用 wav（`SkillVoicePlayer.mimeFor` 按扩展名给 `audio/wav`），不是原稿的 mp3；③ `voiceMode='clip'` 无 clipUrl **静默不回落 TTS**（S2 代码 + 既有测试如此），§四 文案按代码对齐（`both` 才有「没 clip 回落 TTS」）；④ 文案「技能名 + ！」、`voiceLine` 留空回退 `baseDisplayName`；⑤ `gen-skill-voice.ps1` 强制 ASCII（PS 5.1 ANSI 解析坑）。§三.3 注、§四.1 / §四.4、§六 S5 行、§七 测试表已按实际更新；新增 §十三 实施记录（RV 29 / 29 红、全量 1488 / 1488）。
- **v1.5（2026-12-21）** — S4b 落地。实施修正：① 两层叠加不替换（设计稿「每个 motion 一张固定图」→ 默认层 + `fxKey` 专属层，13 张全部有归属）；② sword-rain 默认层 `fx-ring`（原稿 `fx-sparkle`）、`fx-lotus` 改为 11 / 19 的专属层（原稿 cast-heal 默认层）；③ 预热扩到已装备技能的默认层 + 专属层（S3 / S4a 同一个坑）；④ 顺带修 S3 遗留——`effectColor` fallback 蓝让 24 个技能全放蓝光，表现层按 `fx.element` 取色（`skillColor` + `elementRgb`），逻辑层不动。§一.2 节选 / 字段说明、§二.4 接入点表、§六 S4b 行、§七 测试表、§十一.6 已按实际更新；新增 §十二 实施记录（含逆向验证 82 / 82 红、全量 1477 / 1477）。
- **v1.4（2026-12-20）** — S4a 落地。实施修正：① `createSpriteFx`（原放 `battle2d-fx.js`）改为 `battle2d.js::spawnFx` + `hitFx` 两个入口——Sprite 生命周期归表现层主文件，`hitFx` 把「什么链路放什么图」收在一张表里；② 灵宠 tint 走 `color: {r,g,b}` 对象（逻辑层不碰 PIXI 色值，和技能 `effectColor` 同约定），表现层 `rgbToInt`；③ 敌人命中加 `hit` 开关——逻辑层已算出闪避时**不放**命中特效（闪避文字已有），比表现层猜准；④ 无灵宠模型时**仍放** `fx-slash`（玩家反馈的就是「宠物攻击没特效」，没灵宠模型的局也不该空）；⑤ 命中贴图预热并入 `createBattleScene` 的 `Promise.all`（S3 图标预热同一个坑）；⑥ `ELEMENT_COLORS.thunder` 别名（S3 遗留）。§六 S4 行拆成 S4a / S4b，§二.4 接入点表、§七 测试表、§十.6 已按实际更新；新增 §十一 实施记录（含 S3 提交 `combatlogic.js` 行错位的根因与修法）。

- **v1.3（2026-12-20）** — S3 落地。实施修正：① `imageId` 作第 7 个独立参数传给 `playSkillAnimationByMotion`，不往 `fx` 表行里写字段（`fx` 保持引用同一性，测试可 `toBe`）；② 图标预热并入 `createBattleScene` 的 `Promise.all`（实机老号竞态：`isSceneReady` 早于图标到达）；③ `loadBattle2d` 加 `holdUrls`、`loadRealGame` 加 `without` 两个测试基建选项；④ sword-rain 加 `spreadOf` 约束（spread ≤ 到最近友方的间距 × 0.9），多敌人 48px 并排时剑不会落到邻座身上。§一.3 时间轴改为实际常量、§二.4 接入点表、§六 S3 行、§七 测试表已按实际更新；新增 §十 实施记录。
- **v1.2（2026-12-20）** — S2 落地。实施修正：① 横幅监听从 `battle2d-ui.js` 模块级改为 `initAfterLogin` 显式绑（ESM `event-manager-browser.js` 延迟执行，经典脚本加载时拿不到 `eventManager`）；② BGM 恢复目标改为 `getBgmVolume()` 注入（实机竞态）；③ `voiceMode` 四值 `off | tts | clip | both`（原稿「仅预录」在无 clip 时回落 TTS，名实相符）；④ `useSkill(opts.manual)` 缺省 true（原稿「自动战斗默认关」——自动战斗今天不经 `useSkill`，改为显式 `{ manual: false }` 才不朗读）；⑤ `AudioSystem.playSound / playSkillSound` 顺带按 `settings.audio` 缩放音量（`bgmVolume` / `sfxVolume`，没设置时和以前完全一样）。§四.4 模块签名、§五 绑定时机、§六 S2 行、§七 测试表已按实际更新；新增 §九 实施记录。
- **v1.1（2026-12-20）** — S1 落地。实施修正：① 闪避成功的事件改名 `battle:dodge-success`（原稿写 `battle:dodge`，但那个名字已被 `calculateDodgeSkill` 用作「闪避姿态激活」，`UIManager` 在听）；② 去重窗口实测定 80ms；③ `battle-end-sound` 接入 victory / defeat；④ `SkillFx.js` 定为经典脚本挂 `window`（逻辑层是经典脚本，不能 import）。§三.2 加 (e) 实施记录。
- **v1.0（2026-12-20）** — 初稿。现状审计（脚本 `.oc-tmp/fx-design-facts.mjs`）：24 棵树同一条冲刺、`recovery` 音效键缺失、元素颜色反推、mixkit 死配置、6 个 wav 零引用、特效零贴图。路线评审：分两步落地 / TTS 先行 / 贴图资产（单帧光效 + 程序运动，不做序列帧）。提出 `SKILL_FX` 表、六种运动模式、13 张光效贴图清单、S1~S5 分步、测试计划。

