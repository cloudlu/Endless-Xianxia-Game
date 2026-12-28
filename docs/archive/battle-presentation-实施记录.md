# 归档：systems/battle-presentation.md 的历史章节

> 本文件由 2026-12-28 文档整理从主线拆出：**只增不改**——内容是当时的历史快照，不随代码演进维护。
> 现状设计看主线文档；迭代结论看 CHANGELOG.md。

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


---

## 2026-12-28 第二轮：docs/systems/battle-presentation.md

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



---

