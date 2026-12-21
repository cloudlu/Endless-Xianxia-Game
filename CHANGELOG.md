# 更新日志

所有重要的更改都将记录在此文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)，
并且本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased] - 2026-12

### 变更
- 💥 **S4a 命中特效：灵宠和敌人的每次命中都有贴图光效 + 受击反馈——13 张光效贴图落地**（玩家：「宠物和敌人攻击没有特效」——battle-presentation.md §十一，S4a）。**做之前**：灵宠冲锋到 35% 只扣血、敌人冲锋到 45% 只闪一下血条，没有任何命中帧；13 张 `fx-*` 光效图已出但零引用。**做了什么**（数字由 `.oc-tmp/s4a-doc-facts.mjs` 产出）：① `qart.js::FX_ART` 13 键静态登记（`fx-slash / burst / pillar / ring / aura / array / sparkle / clone / fire-pillar / lotus / taiji / thunder / wing`）+ `fxUrl(key)`；`Images/qstyle/fx-*-cut.webp` 13 张（900 高 RGBA）+ `scripts/art/chroma_fx.py`（alpha-only 抠图）+ `build_assets.py::FX_PREFIXES`。② `battle2d.js::spawnFx(b3d, key, x, y, opts)`（+123 / −8）：`peekTex(fxUrl(key))` 有 → `PIXI.Sprite` 锚点居中、tint / scale / rotation / alpha 生效、淡出 + 轻微放大、dur 后销毁；**没到 / key 未登记 → Graphics 光团替身**（不返回 null，链路不断；已登记 key 顺手补加载，下一次命中就是真图）。③ `battle2d.js::hitFx(target, { kind, crit, boss, tint })` 命中特效统一出口，落点 = `B2D.torso(actor)`（和 `_b2dSlash` 同一公式）：**灵宠 → 敌人** `fx-slash` 灵宠色 tint（scale 按敌人体宽 `max(0.8, w/160)`、随机斜角、260ms）+ `_b2dHit(enemy)`，暴击叠 `fx-ring`（1.8× 扩散 320ms）；**敌人 → 玩家** `fx-burst` 红 `0xff5252` 0.7×（280ms）+ `_b2dHit(player)` 闪白，BOSS 1.4× + `cameraShake(0.12, 200)`，暴击叠 `fx-pillar` 光柱（380ms，hold 80）；闪避（逻辑层 `isHit=false`）**不放**——闪避文字已有。④ `playPetAttackAnimation(onHit, { target, crit, color })`：35% 那一帧 `hitFx` + `_b2dFireHit`（血条同步）；无灵宠模型 → 同步回调**且仍放** `fx-slash`（没灵宠的局也不会没有命中反馈）；`target` 不传 = `battleEnemies[0]` 回落 `enemy`；tint 优先级 `o.tint`（int）> `o.color`（`{r,g,b}`）> 场景里灵宠 actor 的 `info` > 兜底绿。`playEnemyAttackAnimation(hit, end, { crit, boss, hit })`：45% 那一帧 `hitFx`；不传 opts = 普攻也放；`hit === false` 跳过。⑤ `combatlogic.js` 三处调用传 opts（+13 / −2）：单敌人回合 `{ crit: enemyCrit, boss: transientState.enemy.isBoss, hit: enemyHit }`；多敌人 `executeSingleEnemyAttack(i)` 的 `boss` 看**攻击者** `enemies[i].isBoss` 不是 `transientState.enemy`；灵宠 `{ target: battleEnemies[目标下标] || enemy, crit: isCrit, color: pet.color }`（`color` 是 `{r,g,b}` 对象原样传，表现层转 int——逻辑层不碰 PIXI 色值）。旧表现层不认 opts 照常工作。⑥ `createBattleScene` 的 `Promise.all` 多等一组 `B2D.HIT_FX_KEYS`（slash / burst / ring / pillar 4 张，其余 9 张按需）——和 S3 图标预热同一个坑不踩第二次。⑦ `battle2d-fx.js::ELEMENT_COLORS` 加 `thunder` 别名（S3 遗留）。**实机**（新号 + 老号，真实 PixiJS 8.14.3，零 pageerror）：4 张预热贴图真实纹理 `fx-slash` **944×900** / `fx-burst` 902×900 / `fx-ring` **1326×709** / `fx-pillar` 592×900，`fx-lotus` 未预热 `peekTex` null；`spawnFx('fx-slash', scale 0.5)` → `instanceof PIXI.Sprite`、宽 472 = 944×0.5、anchor `[0.5, 0.5]`、150ms 时 alpha 0.51 / scale 0.56、300ms 后 `destroyed`；`hitFx` 三条链路 Sprite 落点 (944, 468) / (281, 468) = 躯干，BOSS+暴击 burst 1.4× + pillar 1.2× + 抖屏 `(0.12, 200)` 恰 1 次；真实 `triggerEnemyCounterattack` → `opts {crit:false, boss:false, hit:true}`、命中帧 `fx-burst` 真 Sprite + 玩家闪白 + hp 100000→99999 + 敌人回位；真实 `executePetAttack` → `opts {target: enemy, crit: false, color: {r:0.9,g:0.7,b:0.2}}`、`fx-slash` tint `0xe6b333`。**测试**：`battle2d.test.js` 61 → 77（FX_ART/spawnFx 6 / hitFx 5 / 攻击动画接特效 5）、`combatlogic.test.js` 36 → 44（三处调用点 opts 契约 + 旧表现层兼容 + 多敌人 boss 归属）、`battle2d-fx.test.js` 2 → 3（真实 `SKILL_FX` × 真实色表契约）；`loadBattle2d` 的 `FakeSprite.anchor.set` 记录 x / y（和真 PixiJS 一致可读）。**逆向验证 52 组：50 红 + 2 盲点（B2 / B32）各补 1 条断言并 tdd 验红→绿，恢复后 131 / 131**（干净 worktree，HEAD + 仅 S4a；`RV_ONLY=B1` 可只跑前缀组）。全量 1466 / 1466（61 文件，在「将要提交的 tree」上跑——不含同事未提交的 37 条）、lint 0、EOL 单一。探针账号 `probe_s4a_*` 用后已删
- ⚔️ **S3 六种运动模式：24 个技能不再走同一条冲刺——投射物 / 三连斩 / 万剑归宗 / 三种施法光效**（玩家：「能不能做多一些攻击特效啊，不要只是简单的直来直去」——battle-presentation.md §一 / §十，S3；纯程序、零新资产）。**做之前**：6 个伤害技能全走 `rushTimeline`，`playSkillAttackAnimation` 只收 `effectColor`；18 个非伤害技能释放零表现。**做了什么**（数字由 `.oc-tmp/s3-doc-facts.mjs` 产出）：① `battle2d.js::playSkillAnimationByMotion(motion, fx, isCrit, color, onHit, onComplete[, imageId])`（+447 行）——`SKILL_FX` 25 行 = melee 1（普攻）/ projectile 3 / rush-multi 2 / sword-rain 1 / cast-aura 6 / cast-heal 6 / cast-self 6。**projectile**（重击 / 气刃斩 / 玄剑诀）：`CHARGE 400` 玩家不动、技能图标在躯干从 0.2× 长到 1.0× → `FLY 400` 图标当飞行物 easeIn 飞向敌人躯干、旋转 2 圈、每 40ms 一个拖尾圆点 → 落点先贴到敌人躯干再销毁 → 技能色光圈 `SETTLE 300` 扩散淡出；暴击 tint `0xffd54f`。**rush-multi**（紫焰掌 / 寂灭一击）：`RUSH 300` 冲到 `0.72×` 停住 → 三连斩 `SLASH 120 × 3`（每斩 `cameraShake(0.08, 160)`，hit 在第 1 斩，玩家 ±6px 晃）→ `HOLD 60` → `BACK 300` 回程是动画不是瞬移。**sword-rain**（鸿蒙紫气）：举剑 `RISE 300` → `max(8, 5 × 敌人数)` 把剑各带目标下标 `e.ti`、`STAGGER 120` 错开 `FALL 400` 下落、**spread ≤ 到最近友方的间距 × 0.9**（多敌人 48px 并排时不落到邻座）→ `FLASH 200` 闪白。**cast-***（18 个非伤害技能）：`cast-aura` 脚下椭圆光环上浮 + 8 个上升光点 / `cast-heal` 头顶光环 + 12 个下落光点（alpha 在 p=1 全归 0）/ `cast-self` 旋转符文 + 2 条光环 + 立绘 tint 闪烁（`restore()` 回 `tintNow || baseTint`）；`DUR 600`、不置 `isAttacking` 不阻塞下一回合。`melee` / 未知 motion → 旧冲刺 `playSkillAttackAnimation`（保留）；场景未就绪 → 同步回调返回 `false`；三种伤害 motion 极端掉帧（一帧跳 2 秒）hit 仍恰好一次（`fireHit()` 去重）。② `combatlogic.js::useSkill`：`imageId` / `fx` 提到 `if (eventManager)` 之上，伤害路径改调 `playSkillAnimationByMotion(fx.motion, fx, …, imageId)`（`fx` 保持是表里的原行，`imageId` 单独作第 7 参）；非伤害路径 `playCast()`（`typeof` 守卫旧表现层）在 `handleSkillEffect()` / `playDefenseAnimation()` 之后同帧调。③ `qfacing.js`：`texReady[url]` + `peekTex(url)` 同步读已到纹理（动画要同步建 Sprite）。④ `createBattleScene` 预热已装备的 4 个技能图标。**实机抓到 1 个竞态**（Playwright 老号探针）：**老号**进战斗立刻放技能飞行物退回 Graphics 剑形、新号正常——预热原来是「发了 `loadTex` 就不管」，`isSceneReady` 在立绘 `Promise.all` 后就置 true，图标比立绘晚到几十毫秒；沙箱 `Assets.load` 是 `Promise.resolve` 永远测不出。修：预热并入同一个 `Promise.all`（和立绘并行，不增加等待；单张失败不拖垮场景）；`loadBattle2d` 加 `holdUrls` 选项（挂起到 `releaseHeld()`）锁「图标没到之前 `isSceneReady` 不置 true」。**实机**（新号 + 老号，真实 PixiJS 8.14.3，零 pageerror）：`peekTex` 900×900 真实纹理 → 飞行物 `scale 0.195` = **175px**（沙箱 FakeTexture 300 宽时 58px——尺寸必须实机复核）；projectile / rush-multi / sword-rain 新号 **1112 / 1041 / 1777ms**、老号 **1128 / 1055 / 1796**；`useSkill('attack')` 真实链路 `motion: 'projectile', imageId: 1`，三个辅助槽各走对应 cast；cast 后 `sprite.tint` 回 `16777215`。**测试**：`battle2d.test.js` 42 → 61（分发 4 / projectile 5 / rush-multi 2 / sword-rain 2 / cast 6 + 慢网预热 1）、`combatlogic.test.js` 31 → 36（真实 `SkillFx` 表：三种伤害 motion 各自的参数 / `fx` 是同一行 / `imageId` 第 7 参 / 非伤害调 cast 不调伤害动画 / `defenseBonus` 同帧进防御且施法仍出 / 旧表现层不抛 / 灵力不足不调）、`loadRealGame` 加 `without` 选项（`class SkillFx` 是词法绑定，`delete window.SkillFx` 模拟不了「不存在」）。**逆向验证 58 组全红、恢复后 130 / 130**（干净 worktree；`RV_ONLY=B39` 可只跑前缀组）——首轮 57/58，最后一个 MISS 是 `e.ti` 没被断言碰到。全量 **1442 / 1442**（61 文件，HEAD + 仅本次 S3 文件的干净 worktree；工作树含同事未提交的地图 / 任务改动时 1473）、lint 0、EOL 单一（LF / CRLF 两种行尾各跑一遍全绿）。探针账号 `probe_s3_*` 用后已删。**顺带发现**：`ELEMENT_COLORS` 没有 `thunder` 键（3 个雷技能写的是 `thunder`，表里只有 `lightning`）→ 爆点色落 fallback 蓝，S4a 修
- 🎭 **战斗表现设计稿（技能语音 · 每技能音效 · 每技能特效）**（玩家：「战斗场景太简单了，技能释放能不能播放技能的声音，比如读技能名称，或者特定技能声音，怎么设计，还有就是能不能做多一些攻击特效啊，不要只是简单的直来直去的，看看现有有没有设计原稿可以参考，还是要重新设计」）。**调研结论**（全部脚本产出，`.oc-tmp/fx-design-facts.mjs`）：① 音效有一份设计原稿（`audio-system.md` §技能释放音效与技能名语音，2026-12-19，未实现），**特效没有**——`design.md` 战斗弹窗只写了氛围层，3D 时代 Babylon 粒子实现在 `bae3171` 删除后只剩接口签名；② 「直来直去」根因：6 个伤害技能全走同一条 `rushTimeline`，`playSkillAttackAnimation` 只收 `effectColor` 一个表现参数，`battle2d-fx.js` 10 个方法全是 `PIXI.Graphics`（Sprite 0 处）；18 个非伤害技能没有出手动画，万象归一全等级 + 分身术 / 丹火焚天 lv1 **释放零表现**；③ 音效 fallback 的 bug：`AudioManager.skillSoundMap` 没有 `recovery` 键 → 6 个恢复技能没有一个播 `skill-heal-sound`（3 个播雷、3 个播攻击）；元素由 `effectColor` 反推（紫焰掌金 → 雷）；`baseSoundUrl` 24 处 mixkit 外链是**死配置**（`useSkill` 直接取 `levels[]`，89 级无一带 `soundUrl`，外链从未播出）；6 个本地 wav 零引用（命中 / 暴击 / 闪避 / 护盾破 / 击杀 / 结束——视觉都有、声音没有），`battle:damage` / `battle:dodge` 监听器是空壳。**路线**（用户评审）：分两步落地；语音 **TTS 先行、预录可替换**；特效走**贴图资产**——**单帧光效 + 程序运动，不做序列帧**（`art.md` §2.0 已记录 AI 多帧闪烁不一致的坑）。**设计**：新文档 `docs/systems/battle-presentation.md` v1.0——`SKILL_FX[imageId]` 表现配置表（纯数据，与数值配置分离）、六种运动模式（projectile / rush-multi / sword-rain / cast-aura / cast-heal / cast-self，**投射物本体直接用已有技能图标**，零出图）、13 张光效贴图（A 命中 4 + B 施法 3 + C 专属 6，`fx-` 前缀走现有绿幕管线，`audit-images` 静态登记 + `图待出` 豁免）、音效矩阵、Voice 通道（单通道 / 压 BGM / 超时兜底 / 无中文音色静默）、S1~S5 分步、测试计划。`fx-doc-verify.mjs` 反向验证 37 项全 OK（抓出初稿 3 处错：「4 个特殊技能零表现」实为 1+2、「14 张」实为 13、`dodge-sound` 零引用被注释行误判）。**顺带发现逻辑 bug**（已记 TODO，未修）：`handleSkillEffect` 是 `if/else-if` 链，**15 个技能等级配了两种效果只结算第一种**（春风化雨 lv4 治疗永远不生效、追风步 lv2+ 闪避永远不生效）。`docs/index.md` 加索引；`audio-system.md` 原设计稿指向新文档；`TODO.md` 表现层功能 +2

### 修复
- 🚨 **S3 提交 `a44f066` 的 `combatlogic.js` 行错位——`const fx` 声明在 `if (eventManager)` 块内（块外 `ReferenceError: fx is not defined`）、两处 `playCast()` 被插进 `triggerEnemyCounterattack` 函数体（每次敌人反击抛 `ReferenceError: playCast is not defined`、非伤害技能不播施法动画）**。根因不在代码：暂存时用 `git apply --cached --unidiff-zero` 把 **CRLF 工作树**的 `-U0` patch 应用到 **LF 的 index**，patch 行尾的 `\r` 让 hunk 行号漂移——语法检查通过（文件能 parse）、行数对、关键字计数对，但两段代码落在了下一个函数里。线上没坏（生产服务器直接服务工作树，同事在工作树里已经手动修了），坏的是 git HEAD。修法（随 S4a 提交）：① `.oc-tmp/pick-hunks.mjs` / `build-s4a-cl.mjs` 改为**在 HEAD 内容上按行号直接应用选中的 hunk**（每个 hunk 的 `-` 行必须和 HEAD 对应行逐字一致，否则报错；不经 `git apply`）；② 提交前在 **HEAD + 仅本次文件的干净 worktree** 上跑全量测试（这次的 1464 / 1466，2 个失败是 worktree 没有未提交的 webp）；③ 契约断言进脚本：`playCast()` 定义 1 处 / 调用 2 处都在 `_useSkillImpl` 内、`const fx` 在 `if (eventManager)` 之前、`triggerEnemyCounterattack` 开头没有游离调用；④ 反向验证 C11–C13 三组专门锁「挪回去就红」。教训：**语法 OK ≠ 行号对**——`git apply` 处理跨 EOL 的 patch 不可信，暂存后必须在暂存内容上跑测试
- 🚨 **全员登录即被踢回 login.html——`calculateTotalLevel` 在 metadata 未到时抛 TypeError（玩家：「现在登录不了了，出现错误自动回到登录页面」）**。**根因**：`55164c5` 平衡重构在 `_normalizePlayerInventory` 里新增 `migrateEquipmentFields(player, this.calculateTotalLevel(), …)`，而它在 `loadGame` **第一遍**（`fetchGameMetadata` 之前 30 行）就被调 → `this.metadata.realmConfig` 抛 → `loadGameState` catch → `logout()`。**与 S1 音效提交（c204553）无关**——是 55164c5 引入、新号 / 老号都中招，玩家在 S1 上线后才 report。**单测全绿的原因**：`tests/game.test.js::makeGame` 永远注入 `metadata`，`loadRealGame` 沙箱不装 `SaveMigration`（走兜底分支），时序从未被测到——和 CHANGELOG 上一条「实机抓到两个 bug（单测 mock 了 metadata 才绿）」**同一根因第三次**。**修法**（`game.js`）：① `calculateTotalLevel` 自带守卫——`realm` 缺失 → 1、`realmConfig` 缺失 → 阶段内等级近似（与 `_migratePlayerProgress` 同策略，近似值只用于防御）；② `_normalizePlayerInventory` 只在 `this.metadata?.realmConfig` 存在时调 `migrateEquipmentFields`（装备 `itemLevel` 只升不降，拿不准的总等级会固化错值）；③ 新增 `_migrateEquipmentFields()`，在 `loadGame` **第二遍**调——且必须排在 `initializeNewPlayer()` **之后**（新号 `player.realm` 在那里才补齐，第一版放前面 → 实机第二层报 `reading 'currentRealm'`）。**Playwright 实机**（`.oc-tmp/repro-login.mjs` + `probe-old-save.mjs`，Chromium-1259 真实浏览器）：修前 → 2 秒内跳 `login.html?logout=true` + pageerror 栈直指 `calculateTotalLevel`；修后新号 → canvas 渲染、`hp 100 / realm 0`、12 秒零错误；老号（造「55164c5 之前的存档」：realm 1/3/7、旧公式 level 6 装备无 `itemLevel`）→ 不被踢、`totalLevel 237`、装备迁成 `itemLevel 217 / realm 5`（旧公式等价 T，钳 ≤ 237）、零错误。**测试**：`game.test.js` +4（无 metadata 不抛且近似 / `realm` 缺失 → 1 / 总等级 ≥ 近似值，期望值从 metadata 动态算——第一版心算 257 实际 237 又错一次 / `_normalizePlayerInventory` 等 metadata 到了才迁 / `loadGame` 源码契约：迁移在 `fetchGameMetadata` 和 `initializeNewPlayer` 之后）；`makeGame` 加 `withSaveMigration` 选项往沙箱 `window` 装记录型桩。反向验证 5 组全红（去守卫 ×2 / 不等 metadata / 删第二遍 / 挪到 `initializeNewPlayer` 前）。全量 **1347 / 1347**（59 文件）、lint 0。**教训入禁忌 #12**：`loadGame` 里 `fetchGameMetadata` 之前的代码碰 `this.metadata` = 全员登不了，单测测不到，改动必跑实机。探针账号 `probe_s1_x` 用后已删。
- 🔊 **S1 音效修复：6 个恢复技能终于播治疗音、命中 / 暴击 / 闪避 / 护盾破 / 击杀 / 战斗结束六个瞬间有声音了**（玩家：「技能释放能不能播放技能的声音」（battle-presentation.md §三，S1）。**修了什么**（数字由 `.oc-tmp/s1-doc-facts.mjs` 产出）：① `AudioManager.skillSoundMap` 补 `recovery` 键（之前只有 `heal` 别名，而 `realmSkills[].type` 是 `recovery` → `skill-heal-sound` 播放次数 **0**，6 个恢复技能播的是攻击 / 雷音）；② 新 `src/combat/SkillFx.js`——`SKILL_FX[imageId]` 纯数据表（25 条 = 24 棵树 + 普攻，`motion / element / soundId / voice / fxKey`，经典脚本挂 `window`），`useSkill` 的 `battle:skill` payload 新增 `imageId / soundId / motion`，`AudioManager` 优先 `soundId`（白名单 = `skillSoundMap` 值集合，不认识的回落 type / element 并 warn）；③ `battle:damage` 接命中音：`crit` → `critical-explosion-sound`、`red / white` → `hit-impact-sound`、`green` 不响，**80ms** 去重（AOE 同帧多次飘字只响一次）；④ 新事件 `battle:dodge-success` / `battle:shield-break` / `battle:kill`——由 `combatlogic.js::emitBattleFxEvent` 在六个 `create*Effect` 调用点发出（技能路径 ×3 + 普攻路径 ×3），对应三个零引用 wav；**闪避成功没叫 `battle:dodge`**，因为那个名字已被 `calculateDodgeSkill` 用作「闪避姿态激活」（`UIManager` 在听）；⑤ `battle-end-sound` 在 `battle:victory` / `defeat` 时先出 150ms 再叠胜利 / 失败音，`destroy()` 取消未到点的；⑥ 删 `game-metadata.js` 的 `baseSoundUrl` ×24（mixkit 外链死配置，`useSkill` 取 `levels[]` 所以从未播出），`realmSkillSystem.js` 两处改继承 `soundId`。**结果**：`index.html` 20 个 `<audio>` 全部有引用（修前 6 个零引用）、源码零 mixkit。**测试**：`tests/combat/SkillFx.test.js`（新 18 条：25 条目全覆盖 / motion ∈ MOTIONS / soundId 都是真的 `<audio id>` / 6 个恢复技能全是 `skill-heal-sound` / 24 个技能 `voice=true` 普攻 false / `getSkillFx` 永不 undefined / 源码无 mixkit）、`AudioManager.test.js` +11、`combatlogic.test.js` +7（payload 三字段 + 技能路径三个事件，护盾破用真实 `triggerEnemyCounterattack`）、`enemyHitCallback.test.js` +2（普攻路径击杀 / 闪避）；`loadRealGame` 沙箱默认加载 `SkillFx.js`（与 index.html 一致）；`eslint.config.js` 加 `SkillFx` / `EnemyScaling` 全局。反向验证 19 组全红。全量 **1343 / 1343**（59 文件）、lint 0。**踩坑**：① `calculateEnemyAttack` 的 `hitChance = min(95, …)` → 桩 `rng` 返回 0.99 是 miss 不是 hit；② `player.dodgeRate` 缺失 → `NaN` 比较恒 false → 测试夹具要补 `dodgeRate: 0`；③ vm 沙箱里 `instanceof Array` 跨 realm 为 false，用 `Array.isArray`
- 🗣️ **S2 技能名语音：手动放技能时 TTS 朗读技能名 + 画布上方弹出技能名横幅 + 设置弹窗（语音模式 / 音量 / 语速 / 试听）**（玩家：「比如读技能名称」——battle-presentation.md §四 / §五，S2）。**做了什么**（数字由 `.oc-tmp/s2-docs-facts.mjs` 产出）：① 新 `src/audio/SkillVoicePlayer.js`（263 行，ESM + 全依赖注入）：`speak(text, { clipUrl, force })`——只取 `lang` 以 `zh` 开头的音色（优先精确 `zh-CN`），没有 → 静默返回 false（不读拼音 / 英文）；新语音直接 `cancel()` 旧的（单通道，自动战斗不堆叠）；1.5s 节流（`{ force }` 绕过，试听用）；`onstart` 把 `#battle-music` 压到 30%，`onend` / `onerror` / 超时 `max(1200, 字数 × 260ms)` 恢复；`voiceMode off | tts | clip | both`——`clip` / `both` 有 `clipUrl` 建 `<audio>`（mime 按扩展名）不走 synth，没有地址**回落 TTS**。② `AudioManager.init()` 构造它（settings 读 `persistentState.settings.audio`，没有 → `off`），注入 `getBgmVolume`（实时读 `settings.audio.bgmVolume`）；`battle:skill` 监听里 `voice === true && manual === true` 才进，延迟 **120ms** 让释放音先出声；`destroy()` 清定时器 + 销毁。③ `combatlogic.js::useSkill(type, opts = {})` → `_useSkillImpl` → `useSkillMultiEnemy` 透传 `opts`；payload 加 `voice`（`SKILL_FX.voice === true`）/ `voiceLine`（`fx.voiceLine ?? baseDisplayName ?? skillDisplayName`）/ `voiceUrl` / `manual`（**缺省 true**——UI 按钮算手动；程序 / 自动战斗传 `{ manual: false }` 不朗读不显示）。④ `game-metadata.js::defaultSettings.audio = { bgmVolume: 0.25, sfxVolume: 0.8, voiceVolume: 1.0, voiceMode: 'tts', voiceRate: 1.05 }`；`game.js` 新 `_ensureAudioSettings()`（`loadGame` 第二遍调，在 `_migrateEquipmentFields()` 之后——按 metadata 默认**逐键补缺**、非法 `voiceMode` 回落 `tts`、幂等、不动其它设置项）+ `setAudioSetting(key, value)`（校验 → 写 → `syncVoiceSettings` → `saveGameState`）+ 设置弹窗 `openSettingsModal / closeSettingsModal / _renderAudioSettings / pickAudioVoiceMode / previewVoice`；`AUDIO_VOICE_MODES` 白名单。⑤ `index.html`：头像菜单「设置」入口（人物详情和退出登录之间，`fa-cog`）+ `#settings-modal`（q-card：`voice-mode-{off,tts,clip,both}` 四段 + `audio-{voiceVolume,voiceRate,bgmVolume,sfxVolume}` 四条 `.q-range` + `#voice-preview-btn` + `#voice-support-hint`）。⑥ `audio.js::AudioSystem.playSound / playSkillSound` 音量按 `settings.audio` 缩放（BGM 用 `bgmVolume`；其它 = `volume × sfxVolume / 0.8`，没设置时和以前完全一样）。⑦ 技能名横幅 `battle2d-ui.js::renderSkillCallout`：`.q-skill-callout` 单例，`B2D.elementColorHex(element)` 描边（`battle2d-fx.js` 新导出），300ms 1.3× → 1.0× / 600ms 保持 / 600ms 上浮 40px 淡出；`battle:skill` 且 `voice === true && manual !== false` 才显示，普攻不显示。**实机抓到 2 个单测没抓到的 bug**（Playwright 新号 + 老号，`.oc-tmp/probe-s2.mjs`）：① **横幅从不出现**——`battle2d-ui.js` 模块级 `eventManager.on(...)`，但 `index.html` 里 `event-manager-browser.js` 是 `<script type="module">`（所有经典脚本之后才执行），加载时 `window.eventManager` 是 `undefined` → 从未绑上；单测沙箱「先注入 em 再加载脚本」掩盖了真实顺序。修：`P._bindSkillCalloutListener(em)`（幂等 / 换 em 解旧），`game.js::initAfterLogin` 显式调。② **试听还在播时进战斗，BGM 被恢复成 1.0**——`onstart` 记录的原值是 1（BGM 还没播过），期间 `createBattleScene` → `playSound` 设成 0.25，随后 `onend` 无条件恢复成 1。修：`_restoreBgm` 优先用 `getBgmVolume()`。**实机结果**：新号 `settings.audio` = 默认、弹窗打开 / `tts` 高亮 / 滑条填值 / 切 `both` / 滑条 → `50%` / `voicePlayer.settings` 同步 / 遮罩关 / 头像菜单入口全通；老号（`isNewPlayer: false`、无 `settings.audio`、`afkTime: 3` 自定义值）→ 补默认且 `afkTime` 保留；战斗中 `useSkill('attack', { manual: true })` → payload `{ voice: true, voiceLine: '重击', manual: true, … }` → `speak('重击')` 返回 true（本机 Chrome 有 Huihui / Kangkang / Yaoyao 3 个 zh-CN 音色，TTS 真的播了）→ BGM 0.25 → **0.075** → 恢复 0.25 → 横幅「重击」描边 `rgb(129, 199, 132)`（wind）；`{ manual: false }` / 普攻 → 不读不显示；**零 pageerror**。生产服务器进程内存里还是旧 `game-metadata.js`（`/api/metadata` 无 `audio` 默认）→ 探针 `page.route` 换成本地新表；顺带验证了降级：服务端没升级时 `_ensureAudioSettings` 不补、`voiceMode` 读到 `off`、SFX 不受影响。**测试**：`SkillVoicePlayer.test.js`（新 23 条）、`audio.test.js`（新 7 条：`playSound` 用 `bgmVolume` / SFX 系数 / 无设置 = 老行为）、`AudioManager.test.js` 30 → 38、`combatlogic.test.js` 27 → 31（payload 四字段 / `manual` 透传 / `SKILL_FX.voiceLine` 优先）、`battle2d-ui.test.js` 10 → 16（横幅样式 / 动画 / 单例 / `_bindSkillCalloutListener` 幂等；`loadBattle2d` 加 `eventManager: true` 注入最小 pub/sub）、`SkillFx.test.js` 18 → 23（`defaultSettings.audio` 契约 / HTML 结构 / 设置入口精确正则）、`game.test.js` 43 → 54、`characterPanelContract` 白名单加 `settings-modal`。**逆向验证 41 组全红、恢复后 1410 / 1410**（61 文件，在 HEAD + 仅 S2 的干净 worktree 上跑）——首轮 38 组抓出 **4 个盲点**（撤回了却 0 红）：`AudioManager` 的 `manual` 被 `voice=false` 分支掩盖（改为逐个隔离 `scheduleSkillVoice` 返回值）；横幅 `manual` 被单例行为掩盖（误显示时新元素顶掉旧的、`children.length` 不变 → 同时断言元素没被换 + 文案没变）；HTML 设置入口 `indexOf` 子串匹配到 `-x`（改精确正则）；两个实机 bug 各加 2～3 组。lint 0。探针账号 `probe_s2_new` / `probe_s2_old` 用后已删。**遗留**：`SKILL_FX` 0 条 `voiceLine` / `voiceUrl`（全回落 `baseDisplayName`，台词版 / 预录等 S5 出素材填表）；自动战斗今天不经 `useSkill`，`manual` 判断在自动战斗里还没有真实触发点，1.5s 节流是防御
- 🧪 **非伤害技能只结算第一种效果——春风化雨 lv4 的治疗、追风步 lv2+ 的闪避从来没生效过**（写战斗表现设计稿时对账 `realmSkills` 发现）。`combatlogic.js::handleSkillEffect` 是 `if (defenseBonus) … else if (healPercentage) … else if (dodgeBonus)` 三选一，而真实配置里 **15 个等级配了两种效果**（脚本计数：春风化雨 / 涅槃之光 / 五行神护 / 彩羽凰涅槃 / 混沌神盾 / 天道神佑 lv3~4 `defenseBonus + healPercentage`；追风步 / 分身术 / 丹火焚天 lv2~4 `defenseBonus + dodgeBonus`）→ 第二种永远不结算，技能说明写了、实际没发生。另一个连带问题：三种效果都没有的技能（只有 `damageBuff + allStatsBonus + energyRecover` 的**万象归一**全等级、分身术 / 丹火焚天 lv1）走到 `result === undefined` → 「战斗引擎未就绪，请刷新页面」+ `return`——**`energyRecover` 也被一起跳掉**。**修**：`CombatEngine.calculateSupportSkill(context, type, skill, lv)`（新，纯函数）按 防御 → 治疗 → 闪避 固定顺序串行调现有三个方法，**灵力只扣一次**（第 2、3 步传 `energyCost: 0` 副本）、后者基于前者的 `updatedPlayer`（治疗看到扣完灵力的 player、闪避看到治疗后的），`data.effects[]` 列出每个生效效果 + 顶层并排保留 `defenseBonus / healAmount / newHp / dodgeBonus`；`useSkill` 改调它，按 `effects` 各出一次飘字 / 特效 / 事件（以前每技能最多一种）。「未知技能效果」单独分支：记日志、灵力照扣（技能确实释放了）、**不 return**，继续走 `energyRecover / buffs / shield` 通用处理；「引擎返回 undefined」仍是快速失败不动状态（`combatRng.test.js` 契约）。顺手删 `calculateHealSkill` 两处 `console.log` DEBUG（每次治疗刷两行控制台）。**测试**：`CombatEngine.test.js` +9（双效果各生效 / 单效果与旧方法 `updatedPlayer` 全等 / 灵力不足 / 未知效果 / 不改 context / **真实 realmSkills 15 个双效果等级全部生效回归锁**）、`combatlogic.test.js` +3（真实引擎：hp 40→60 + 两行日志 + 治疗飘字；`dodgeActive` 写回；万象归一 `energyRecover` 不被跳掉）、`combatRng.test.js` 桩引擎从三个方法改为桩 `calculateSupportSkill`（契约不变）；反向验证 5 组全红（改回三选一 / 每步扣灵力 / 不链式 / 未知效果 return / undefined 误入未知分支）。全量 **1305 / 1305**（58 文件）、lint 0。**教训**：① `edit` 工具改 CRLF 测试文件后行尾变 LF（`git diff` 整文件噪音）——改完必查 `bareLF` 并转回；② 「与旧方法 `events` 全等」断言里 `timestamp: Date.now()` 跨毫秒 flaky——比较前抹掉时间戳
- ⚖️ **平衡重构：伤害公式 / 怪物缩放 / 装备缩放（玩家 report「120 多级打不过 80 级普通怪」「等级战斗力和怪物战斗力完全不匹配」「怎么知道现在是什么阶段的装备」）**。三个根因：① 伤害公式玩家 `max(1, atk−def)` / 怪 `max(20% atk, atk−def)` 两条——海妖 Lv80 防 271 > T80 玩家攻 243 → 玩家打怪 **1 点 / 免疫**，怪打玩家 20% 保底 → 高防玩家的防御对怪毫无意义；② 怪物属性 = 104 条「`base × (1 + g·(L−1))`」直线，同 Lv 最强 / 最弱攻差 7 倍、血差 40 倍，和玩家曲线无关；③ 装备整数属性 `base × level(1~6) × rarity`，T2010 满级彩武 +135 攻 = 裸身 0.3%。**修**：（1）`CombatEngine.damage(atk, def) = max(1, floor(atk²/(atk+2·def)))`——玩家普攻 / 暴击、怪攻、技能（`ignoreDefense` 改乘法减防）、灵兽四处同一条：无免疫、尺度不变、减伤比例只看 `def/atk`；（2）`src/combat/EnemyScaling.js`（新）：`scaleEnemy(row, L, kind, 本地图种族池) = standardPlayerStats(L) × KIND_COEFFICIENTS{普通 .25/1.3/.5 · 精英 .5/.9/.8 · BOSS .95/.75/1} × RACE_TIERS{weak .9 / mid 1 / strong 1.1 按本地图池 baseAttack 三等分}`，`standardPlayerStats` 复刻玩家曲线并与真实 `game.js` 升级流程 21 点交叉验证，speed / luck 不再随级涨；`map.js` ×2 + `dungeon.js` ×1 接入，副本 `typeMod` 删；（3）装备攻 / 防 / 血 `floor(base × rarity × growth(itemLevel))`，`growth = 1 + (玩家该维成长倍率 − 1) × 0.08`——紫武占裸身 T80 12.9% → T2010 8.8%（有界不稀释，旧公式 T2010 0.14%）；`item.level` 仍是境界档，新增 `item.realm` / `item.itemLevel`（掉落时玩家总等级），所有生成入口传它（合成 = 材料最大值，刷新 / 重铸 = 装备自己的）；（4）**装备境界可见**：背包格子 / 装备栏右上角 `武/炼/筑/丹/婴/神` 角标（`getRealmBadge` 纯函数 + `renderRealmBadge` 唯一碰 DOM，`realmConfig[].short` 新字段），tooltip / 详情 / 菜单「等级」→「境界」；（5）删死代码：两份无调用方的手抄公式（`calculateEquipmentStats`、`generateCraftedEquipment`）+ 两处永远 true 的 `item.level <= calculateTotalLevel()`；（6）`SaveMigration.migrateEquipmentFields`（幂等）：老装备 `realm = level − 1`、`itemLevel` = 旧公式等价 T（二分：level 1~6 → T 1/46/89/133/176/217，钳到玩家总等级）、stats 取 `max(旧, 新)` 只升不降。**数据**（`analyze_balance.js` 重写 + `.oc-tmp/equip-*.mjs`，603 格）：mid 档普通 3~4 刀 / 损 17~26%、精英 7~11 / 32~37%、BOSS 15~22 / 36~57%，全程稳定；全套紫 vs 同级 BOSS 损 28~39%（裸 56~57%）。**玩家感知**：怪「变弱了」（原来打不动的现在能打——正是目的）；老装备数值不变但相对新掉落变弱（化神玩家旧 level 6 装备只有 T217 数值，需要重新打装备——有意为之）；怪的战力数字变化。`analyze_balance.js` 顺手修了池：之前用全局 `enemyTypes` 分位（前期图全 weak、后期图全 strong），现与 `map.js` 同口径。测试：`EnemyScaling.test.js` 新 52、`CombatEngine.test.js` +15、`equipment.test.js` +33、`map.test.js` +6、`dungeon.test.js` 3 改、`jadeShop.test.js` +1、`enemyHitCallback.test.js` 数值更新；全量 **1292 / 1292**、lint 0；反向验证 8 组全红（伤害 / 缩放 / 字段 / 迁移 / ε / createEnemy / 重铸 / 角标）。设计文档 `docs/systems/balance-redesign-2026-12.md`；`balance.md` v2.8
- 🦅 **飞行怪刷高了就选不中——「离得远的怪反而有攻击标识、重叠的怪没有」+「麒麟周围怪清空了也不显示按钮」**（玩家两条 report，同一根因；也是 v2.39 那条的真正来源）。`checkSceneMonsterCollision` 对 `isFlying` 怪按「玩家高度 − 怪高度 > `FLY_COLLISION_THRESHOLD` 就跳过」——3D→2D 迁移的回归：`sizes.js` 原阈值 28 够得着所有飞行怪（`BIRD_MAX 25 + 身高 2`），qmap 把它改成 `heroUnits × 1.5 ≈ 17` 但 y 轴尺度（`BIRD 8~25`）没缩 → **麒麟（`flying: true`，第一章第三层）y > 19 时（65%）被跳过** → 按钮落到下一只最近的怪（远处的有标识）/ 周围没怪就 `clearEnemyInfo`（重叠的没标识）。2D 卷轴里玩家 `position.y` 恒在地面（飞行只是视觉），这个「够不着」没有合法场景。实机：麒麟贴身 + 地面怪 13 外，`flyY=22 → focus=山精 / hidden`；独处 `→ focus=null`。修后都是麒麟、按钮显示。删两处高度检查；`map.test.js` +4、旧「飞太高跳过」用例改语义；反向验证红\n- ⚔️ **远处点 BOSS，攻击按钮被路过的小怪抢走**（玩家：「最右边的 BOSS（第一章第三层）偶尔没出现攻击按钮」）。实机 timeline 复现：离 BOSS 60 单位点它 → **250ms 后 `_enemyTarget` 被清、按钮绑给路过的「精英山魈」**，一路随走过的怪换了 5 次，到 BOSS 脚边才回来；BOSS 脚边有小怪更近时就绑小怪（摆在别处 / 距离 > 攻击距离隐藏）→「偶尔没出现」。根因：`checkSceneMonsterCollision` 开头「目标距离 ≥ 感知范围就清 `_enemyTarget`」把「玩家走开了」和「正在走过去」混在一起——远处点 BOSS 时目标一开始就在范围外，第一拍就清（`_approachEnemy` 注释里「走近时关注目标不会变」从来没成立）。修：`selectEnemy` 走路期间置 `_attackWalking`（和按钮走过去攻击同一个标记，`movePlayerTo` 开头复位），校验改成「没在走向它 && 距离 ≥ 范围」才清；键盘走开 → 复位 → 下一拍照常清。`map.test.js` +3、`hudOverlayContract` 契约改；反向验证 2 处红；实机修后 `target` / `btnEnemy` 全程 BOSS，够近（距 7.1）按钮准时出现
- 📝 **服务端生命周期日志 + 禁忌 11：按名字全杀进程**（运维：「服务端几次自动停止、没有 crash 日志」）。**是我的实机脚本造成的**：每跑一次实机验证都执行 `Get-Process node | Where CommandLine -match 'server\.js' | Stop-Process -Force`——不区分自己起的临时服务和运维的正式服务，今天至少杀了 6 次。`Stop-Process -Force` = `TerminateProcess`，进程瞬间消失，什么都写不了——「无 crash 日志的自动停止」指纹就是这个。`CrashLog` 本身没问题，但它只记「崩了」，分不出「没启动过 / 被强杀 / 正常退出」：现在 `writeLifecycle` 在启动（端口 + DATA_ROOT）/ `SIGINT` / `SIGTERM` 各写一行到同一个 `crash.log`，下次至少能看到最后一次启动是什么时候（Windows 上 `kill()` 不触发信号 handler，Ctrl+C 真键盘才触发；被强杀永远无解，要靠 pm2 / nssm 托管自动拉起）。`CrashLog.test.js` +3；开发流程禁忌 11：实机脚本只准 `server.kill()` 自己 spawn 的子进程，临时服务用 39xx 端口 + 临时 `DATA_ROOT`
- 👾 **副本精英 / BOSS 没立绘 + 属性落默认值 + 名字双前缀**（玩家 report「有部分怪物没有图片」，接手另一个开发的 review）。全量对账（`enemyTypes` 104 → `ENEMY_ART` 103 → 磁盘 102；地图池 89 名 / 副本 17 名 / 任务 12 名）：**图全在、登记全对**，缺的是名字解析——`dungeon.js::generateDungeonEnemy` 拿调用方拼好的「精英矿石怪」全名去 `enemyTypes` 精确匹配 → 查不到 → `console.warn` + **默认属性（HP 50 / 攻 10 / 防 5，比同波普通怪还弱）** + `id` 退化为名字 → `ENEMY_ART` 无 → 地图 / 战斗里精英一直是几何占位圆球，且最终 `name` 再拼一次成「精英精英矿石怪」。BOSS 因 `boss_type`「精英石巨人」本身是真名所以一直正常。修：按 `type` 剥前缀再查（**BOSS 不剥**——「精英石巨人」是 `enemyTypes` 里独立一行 `elite_stone_giant`，和「精英 + 石巨人」同名但是两只怪；第一版「先原名后剥」试探在这里串行，被 `collectionKeyReachable` 回归抓到）。顺带发现 `wind_demon`（风魔）是死配置（不在任何池子，`art.md` 早已记录建议删）。测试：`dungeon.test.js` +6（真实 metadata + 真实 `ENEMY_ART`：精英 / BOSS 查行 → `id` / 属性 / 立绘、歧义、4 本 × 3 难度全遍历、双前缀、查不到才 warn）、`artSlots.test.js` +5（「敌人立绘覆盖」三层契约：`enemyTypes` 全表 → `ENEMY_ART` → 磁盘、所有池子名字 → `enemyTypes`、磁盘图 → 被登记、webp 头校验）；反向验证 3 + 3 全红；实机困难矿脉精英（矿工幽灵）/ BOSS（精英石巨人）截图有立绘、`console.warn` 0

### 变更
- 🌫️ **地图接缝修复——删雾带 / 交叉淡化真正生效 / 小地图雾跟主题色**（玩家：「拼接地图的迷雾很奇怪」）。`seam_probe.py` 量出两条根因：① AI 出图自带 vignette——每段左右边缘亮度只有中间的 39%~97%（火山 0.39 / 峡谷 0.55），交叉淡化把两张暗边各 50% 叠在一起 = 一条暗带；② **更关键：PixiJS 8 的 `sprite.mask` 走 stencil（只看 alpha>0，不做渐变）**，原「Sprite 当 mask 做交叉淡化」从未生效——tint 实验（段 1 蓝 / 段 2 红）两段之间是硬切，所以当年才加 3 层程序雾带盖接缝，而雾柱比暗带更扎眼。修法：**资产侧**新增 `scripts/art/seam_fix.py`（去暗角：接缝侧 240px 内列亮度乘增益到第 1 段中间亮度、smoothstep 曲线 + 120px 列平滑；段间对齐：每段整张对到同一目标；alpha 交叉淡化：接缝侧 alpha 线性渐变输出 RGBA WebP）33 张 webp 全部重生成（体积持平）；`qmap.js` 删 `getFadeMaskTexture` / 雾层 / mask，三段直接叠（重叠区 α = (1−t)+t = 1）；`qart.js` 删 12 条 `seam` 配置；小地图雾 `map.js::darkenHex(theme[2], 0.55)`（第 3 段主题色暗版，雪地 / 海滩不再发脏）+ 羽化 18px → `W×0.12` + 0.62→0.86 渐浓、删暖光亮线。测试：`map.test.js` +1（mock `addColorStop` 记录色值；锁雾色 / 羽化宽 / 无亮线）、`qmap.test.js` 改「段无 mask / 无子节点、`MAP_ART` 无 `seam`」+ `SEAM_OVERLAP` 引用数 7→6；反向验证 3 处全红；实机 11 张图（10 野外 + 宗门）接缝各截 1 张——暗带 / 雾柱消失，只剩两段「各画一块山石」的轻微重影（内容层面，重出图才能消）。**重出段图后必须重跑 `seam_fix.py`**（`--src` 从原始 webp 读，已处理过的叠乘会过曝）
- 🧬 **野外 3 章怪物分布重排——每章一组互不重复的怪，且每种怪都能当普通 / 精英 / BOSS**（用户 2026-12-20：「一个图 3 个章节敌人的分布不合理啊，都是重复的怪……确保不同层有不同的怪物，同种怪物都有普通、精英和 boss」）。改前每章都把整张图的怪池切三份，3 章之间同一种怪最多出现 3 次（如山峰 3 章都有雪原狼 / 山精 / 山魈），「换章」只是换位置；改后把每张图的 `mapEnemyMapping` 按主题 / 强度**划分成 3 个互不相交的组**（每图仍 3 章、每章 = 1 组，并集 = 整张图）：`xianxia-mountain` 雪原狼/山精/山魈 → 冰原熊/山妖/岩怪/石精 → 神雕/冰霜巨人/麒麟，海滩 鱼虾蟹 → 贝壳/海马/鲛人 → 海妖/海怪/龙王，其余 8 图同理（89 种怪全部覆盖、跨章零重复）。每章三段池按同一组排：**左 + 中 = 组内全体**（所以组内每种怪都能当精英）、**右段 = 组内全体**（每种怪都能当 BOSS，BOSS 仍只从右段出）；`mapEnemyZones` 同步为第 1 章的三段池（`ConfigValidator` 的「第 1 章 = mapEnemyZones」契约保持）。图鉴随之每种怪三格全可达：山峰 21 → **30**，地图合计 205 → **267**，全图鉴 235 → **297**（副本 30 不变）。测试：`collectionKeyReachable.test.js` 改为「每图每种怪都有 普通/精英/BOSS 三格」契约 + 新总数；`mapChapter.test.js` 新增「3 章互不重复、并集 = mapping、组内每种怪都能当精英和 BOSS」；`map.test.js` / `CollectionPanel.test.js` 适配新分区（第 1 章 = `mapEnemyZones`、右段取非雪原狼的怪）。`npm test` 57 文件 / 1172 用例全绿。
- ⚔️ **攻击按钮缩小 + 只有走到攻击距离内才出现**（用户反馈：「攻击按钮太大了」「离敌人还比较远就能原地攻击，有点出戏」）。按钮 54×54 / 3px 描边 / 23px 剑 → **40×40 / 2px 描边 / 18px 剑**，视口钳位边距 36 → 24px。新增 `ATTACK_RANGE_RATIO = 0.42`（`attackRangeFor(ms)` = 感知范围 × 0.42，实测 ≈ 11 x 单位 ≈ 1 个角色身高，旧值 0.6 ≈ 1.5 身高），三处共用同一阈值：`_attackTarget` 够近才原地进战斗、`_approachEnemy`「已近不走」、`_positionEnemyAttackButton` **按距离决定 `#enemy-attack-btn` 显隐**（地图上的怪超出攻击距离保持 `.hidden` / `aria-disabled=true`，走进来才亮、走远自动收；虚拟怪无坐标不判距）。感知范围（2.5 身高）仍只负责关注环 / 名字牌放大；点怪或自动寻怪还远时先走到 `APPROACH_DISTANCE = 4` 再开战。测试：`map.test.js` 阈值 / 边距更新 + 新增「远了隐藏、够近才显示」用例，`hudOverlayContract.test.js` 同步契约；文档 `docs/ui/design.md` 更新。
- 🔁 **自动战斗扩展到地图侧完整循环 + HUD 改版（顶部随身按钮 / 敌人身旁双剑攻击按钮 / Boss 紫色选项）**（用户 2026-12-20：「自动战斗加上自动找怪，打完自动继续，清完自动去下一章」「把自动战斗、技能、灵兽的入口改成顶部按钮，把 dock 去掉让地图铺满」「靠近敌人时在敌人旁边显示双剑交叉的动态攻击按钮」，并要求弹窗加 Boss 勾选）。**自动寻怪**：`AutoBattlePolicy.decideHunt({ monsters, playerPos, playerStats, energy, settings, canAdvanceChapter })` 纯决策——开关开 + 灵力 ≥ 10 + 地图壳有效时，从 `sceneMonsters` 选 `targetColors` 内最近存活怪（`hp` 未定义或 > 0）；无目标且 `canAutoHuntAdvanceChapter()` → `advance`，否则 `idle`。`AutoBattleController.tick()` 战斗外分派：`hunt` → `game._attackTarget(target)`（走过去开战，战斗内下一拍自动普攻）、`advance` → `game.advanceAutoHuntChapter()`（`mapChapter.js` 走到本章右边界触发切章；非章节图 / 宗门 / 最后一章返回 false；`_autoAdvanceWalking` 防重复、`switchChapter` / 手动移动复位）、`idle` → `game.onAutoHuntIdle(reason)`（同一原因只写一次日志）。战斗中仍只走 `decide()`。**Boss 选项**：自动战斗弹窗新增 `#modal-auto-battle-purple`（默认关），`syncAutoBattleSettingsToModal` / `updateAutoBattleTargetColorsFromModal` 读写 `purple`。**HUD**：删除 `#hud-dock` / `.dock-btn` / `--hud-dock` / `.attack-ready-off`，`#game-area-container` `bottom: 0` 地图铺满；背包 / 技能 / 灵兽 / 自动 四个 `.hud-top-btn` 收进顶部状态条 `.hud-top-actions`（≤1279px 只留图标并逐级收起非关键信息），`_applyDockArt` selector 改 `.hud-top-btn`，`updateAutoBattleDockButton` 仍只改 `<i>` / `<span>` 不抹图标；`#battle-log-fab` / `#battle-log-window` 改 `bottom: 8px`。攻击按钮 `#dock-attack-btn` → `#enemy-attack-btn`（`#game-area-container` 内 fixed 红圆 + 两个旋转 `fa-khanda` 交叉摆动 + 呼吸脉冲，默认 `.hidden`；`qmap.js::_qmapEnemyAttackAnchor` 每帧喂锚点，`map.js::_positionEnemyAttackButton` 钳视口并让开 44px 状态条；`clearEnemyInfo` 隐藏并解绑）。测试：`AutoBattlePolicy` +5、`AutoBattleController` +5、`mapChapter` +2、`map.test.js` 攻击按钮新契约 + 定位钳位、`sectGate` / `artSlots` / `hudOverlayContract` 改顶部按钮契约；`npm test` 55 文件 1159 用例全绿
- 📍 **地标 / 迷雾——章节内「走过去」有目标、小地图右侧先藏着**（`建议.md` §5 的另一半，用户 2026-12-20 排序本轮做）。章节化后每章仍是「走到右边界就切」，中间没东西。**地标**：每章配 `landmarks: [{ x: 0~1, name, icon, desc }]` 2 个，30 章 60 个按章节主题写（山峰 猎户木屋 / 结冰溪流 / 断桥 / 寒极山门，海滩 晒网架 / 搁浅的小船 / 珊瑚门 / 龙宫殿柱 … 火山 凤凰巢 / 熔岩瀑布 / 魔像残躯 / 熔殿大门）。`mapChapter.js::getChapterLandmarks()` 解析（相对 x → 绝对世界 x + 到访态）、`checkLandmarkProximity(playerX)` 走近 ±6 第一次 → `visitedLandmarks[图][章]` + 战斗日志「名：desc」；已到访 / 战斗中不触发。**不给奖励**——首通已有经验 / 灵石，地标再发就把「走过去」变成刷奖励。**迷雾**：`updateExploration(playerX)` 每帧记 `explored[图][章] = max(旧, (x + B) / 2B)`，单调递增（往回走不缩）、下限 0.03；小地图 `explored` 比例右侧盖暗褐雾 + 羽化边 + 暖光线，**雾里的怪点 / 地标点不画**；宗门 / 单章图不遮。表现 `qchapter.js` 每个地标一块 `.q-landmark` 木牌（FA icon + 名字、纸黄、随摄像机浮动），到访后变淡 + `fa-check`、初态按存档建（切章 / 重载不闪一帧「未到访」）。**减法**（用户定）：不按章重置迷雾、主场景不遮雾（跨段刷怪，遮了「看不见怪却被打」）、点雾区允许走过去。`SaveMigration.ensureMapState` 两字段幂等兜底（比例越界钳位 / 下标非负整数去重）；`ConfigValidator` 校验 `landmarks` 形状（数组 / `x ∈ [0,1]` / `name` `desc` 非空 / `icon` fa- 前缀）。`mapChapter.js` 正好 250 行（上限）。测试 `mapChapter.test.js` +9（解析 / 容错 / 到访一次 + 日志 / 按图按章隔离 / 战斗守卫 / 比例单调 / 钳位 / 真实 metadata 30 章契约）、`SaveMigration.test.js` +2、`ConfigValidator.test.js` +1；反向验证 4 处（去 visited 守卫 / 比例不取 max / x 不钳位 / 迁移不过滤）全红。**两个写测试时的坑**：① `fontAwesomeIcons.test.js` 扫源码里所有 `fa-*` 字面量——我在 `qchapter.js` 注释里写「fa-xxx 形式」被抓成缺图标，改措辞；② 实机脚本「切章后等 800ms 读 DOM」不可靠（场景重建异步、贴图加载慢时更久），改 `waitForFunction` 等木牌文本 / 到访态。**实机还抓到一处样式漏**：`.q-landmark` 没写 `top: 50%`，木牌全贴在屏幕顶上（`rect.y = 10`）。实机 `lm-check.mjs` **10/10**（新号第 1 章 2 块木牌 + 探索 3.8% → 走近猎户木屋：日志 + `visitedLandmarks` + `is-visited` + 探索 23% → 再走近不重复、往回走不缩 → 小地图雾区像素纯雾色无怪点 → 切第 2 章木牌重建 断桥 / 冻住的路标 + 第 2 章探索归 3% → 重载后切回第 1 章木牌仍 `is-visited` → 宗门无木牌 + 比例 1 → 零 JS 错误）
- 👾 **敌人等级固定区间——修「玩家变强怪跟着变强，回旧图碾压不成立」**（`建议.md` §2.2D；门槛前移后「换图只换皮不换难度」也是它）。改前 `createEnemy` 怪等级 = 玩家总等级 ± 1 + 章 `levelOffset`。**修法**：每章配 `level: [lo, hi]`，`mapChapter.js::getEnemyLevelRange()` 读区间、`rollEnemyLevel()` 掷点：区间内随机 → 过**软上限「玩家总等级 + 5」**（误入高图的低级玩家不被秒）→ **不低于区间下限**（高图怪不能比低图还弱）。10 张图 30 章按门槛表推导——每图第 1 章下限 = 该图门槛的总等级、上一张图第 3 章上限 + 1，最后一章封顶 2009（化神大圆满 65 级前）：山峰 1–10 / 11–20 / 21–30，海滩 31–50 / 51–70 / 71–90，森林 91–130 / … / 210，平原 211–220 / … / 240，湖泊 241–296 / … / 410，峡谷 411–433 / … / 480，沙漠 481–540 / … / 660，洞穴 661–715 / … / 825，仙境 826–920 / … / 1110，火山 1111–1409 / … / 2009。经验（`怪等级 × 20`）/ 掉落公式**不动**——按怪等级算，回旧图怪弱经验少，深入（第 3 章 ≈ 下一张图门槛 − 1）怪强经验多；刚解锁时第 1 章怪 = 玩家同级（和改前一样），第 3 章被软上限压到「玩家 + 5」。没配 `level` 的章退化旧行为（`levelOffset` 保留兼容）。`ConfigValidator` 校验 `level` 形状（两个 ≥ 1 整数、lo ≤ hi）。测试 `mapChapter.test.js` +4（区间随机 / 软上限 / `getEnemyLevelRange` 三态 / 真实 metadata 30 章契约）、`ConfigValidator.test.js` +1；反向验证 3 处（去软上限 / 忽略 `level` / 海滩下标改 30）全红；实机 `lv-check.mjs` **9/9**（新号 T=1 怪 ≤ 6 → T=25 三章各自区间 → T=60 回第 1 章怪仍 ≤ 10 → T=33 海滩怪 31–38 → T=10 强进海滩怪 ≥ 31 → 重载保持 → 零 JS 错误）。
- 🧹 **删死配置 `mapRewardMultipliers`**（用户决定）：`game-metadata.js` 里按图 1.2~4× 的经验 / 掉率倍率表，**从未有代码读它**（章节化审计时发现）。不接上的理由：经验现在按「怪等级 = 玩家总等级 × 20」给，再按图乘 4× = 仙境每 7 杀升一级，会把刚修好的曲线再破坏；`dropRate` 想分地图再单独设计。`sectMap.test.js` +1 锁「metadata 无此 key + 8 个逻辑文件不引用」；反向验证红
- 🗺️ **地图门槛从「大境界」细化到「阶段」——修新曲线下「前 6 小时只能待在山峰」**（经验曲线改总等级后的连锁反应）。改曲线前海滩 = 炼气要 ~250 杀；改后要 **2,127 杀 / 5.9h**，10 张图挤在 6 个境界点上（最后一张 1451 级 / 78h 才开）——玩家「一直开不了第二张地图」比之前更严重。**修法**：`mapRealmRequirements` 加 `stage`（`{ realm, stage, name }`），10 张图按击杀节奏重排：山峰武者初期 → **海滩武者中期（163 杀 / 0.5h）** → 森林武者后期（693）→ 平原炼气前期（2,127）→ 湖泊炼气中期 → 峡谷筑基前期 → 沙漠筑基后期 → 洞穴金丹前期 → 仙境金丹后期 → 火山元婴中期（19,705 ≈ 54% 进度），之后是元婴 / 化神 endgame。`game.getMapUnlockHint` 比较「realm 高 → 开；同 realm → `currentStage ≥ stage`；`stage` 缺省 = 1」，返回多带 `stageRequired / stageName`，文案「需武者中期」（阶段名从 `realmConfig` 取，不在门槛表重复写）；`getAvailableMaps()` 透传。**配比跟 realm 走**（`map.js` / `mapChapter.js` BOSS 8%+2%/境、精英 25%+5%/境）——门槛前移的图配比也随之下降，和玩家进度匹配；图鉴分类同理。`analyze_balance.js` 的正则仍兼容。测试 `game.test.js` 世界地图 describe 重写（+2：10 张全带 `stage` / 严格递增 / 节奏契约海滩 ≤ 200 杀 … 最后一张 ≤ 满级 60%）；反向验证 2 处（比较改回只看 realm / 海滩改回炼气）；实机 `gate-check.mjs` **8/8**（新号 hint「需武者中期」+ 节点小字 → 武者 3 阶被拒「当前 武者初期」→ 武者 4 阶节点可点 + 真落地海滩 → 炼气前期 7 张图状态 → 零 JS 错误）。
- 📈 **经验曲线按总等级算 + EXP_BASE 100 → 40——修「打一两个怪就能升级」**（玩家 report；用户定「业界标准 / 中档」）。**根因**：升级需求按**阶段内等级**算（`100 × lv^1.35`，每次突破归 1），杀怪经验按**怪等级 = 玩家总等级**给（`×20`）——两头不是同一个数，每次突破后升级速度暴涨：武者巅峰 → 炼气那一刻需求 100 / 供给 4220，**一杀升 6 级**；炼气 10 个阶段总共只要 55 杀（武者 407），满级 ≈ 1,600 杀。12-19「可见等级统一总等级」只修了显示，公式没动；当时 `balance.md` 还写了「重置不改变击杀数」——认知错误，已改。**修法**：需求侧也用总等级——`Progression.expRequiredForLevel(总等级) = 40 × 总等级^1.35`，`game.js` 四个调用点（`getExpRequiredForLevel` 默认参 / `checkLevelUp` / `attemptBreakthrough` / `_migratePlayerProgress`）全部传 `calculateTotalLevel()`。每级击杀 `≈ 2 × T^0.35`：Lv.1 → 2 杀、Lv.210 → 13 杀、Lv.2010 → 29 杀，全程单调递增、突破处无锯齿；满级 43,683 杀（精英 1.5× / BOSS 2× 后 ≈ 3 万多，自动战斗 10 秒/只 ≈ 100 小时）。`EXP_BASE` 是唯一节奏旋钮，`Progression.test.js` 锁平衡契约（单调不降、全程 ≤ 30 杀、满级 2 万 ~ 6 万）。**老存档**：`_migratePlayerProgress` 幂等归一 `maxExp`，不送级。**实机抓到两个 bug（单测 mock 了 metadata 才绿）**：① `loadGame` 在 `fetchGameMetadata` **之前**就调 `_migratePlayerProgress`，新实现走 `calculateTotalLevel()` 读 `realmConfig` → **所有老玩家登录即「加载游戏失败」**；② 第一次调用时算不了总等级，按阶段内近似值夹 exp → 玩家攒的 4220 经验被夹成 40。修法：没有 metadata 时只做防御性清理（非有限 / 负数）不动 `maxExp` 不夹 exp，metadata 到了之后 `loadGame` 再调一次真正归一。**顺手**：新号 `initializeNewPlayer` 末尾也归一一次（`initialStats.maxExp` 100 → 40 只是初始值，否则首屏经验条 0/100、首杀后才变 0/40）。测试 `Progression.test.js` 曲线 describe 重写 + 平衡契约；`game.test.js` +6（炼气一杀不升级 / 14 杀升一级 / 突破后 maxExp 按总等级 / 迁移不崩不夹 / 新号归一 / 源码契约四调用点 + loadGame 两次）；`attemptBreakthrough.test.js` bug 3 断言改总等级 11。反向验证 5 处全红（`checkLevelUp` 改回阶段内 / `EXP_BASE` 改回 100 / `_migratePlayerProgress` 改回阶段内 / 新号不归一 / 去掉 metadata 守卫）。实机 `exp-check.mjs` **6/6**（新号 maxExp 40 → 首杀 20 exp 不升 → 第二杀升 Lv.2 maxExp 101 → 炼气 211 级一杀 4220 仍 1 级 → reload 不崩、exp 4220 / maxExp 54934 持久化、`mapIndexVersion` 2 → 零 JS 错误）。**工具教训**：`rv-edit.mjs` 并行跑会共用 `.bak` 互相覆盖（真出过一次：`EXP_BASE` 被留在注入值上）——已加串行锁 + 按 label 命名 bak。文档 `docs/systems/balance.md` §玩家属性系统重写。
- 💾 **老存档地图下标迁移 v2**（用户：「老存档先迁移」；之前决策是上线前再说）。宗门 2026-12-19 插到 `mapBackgrounds[0]`，旧档 `currentBackgroundIndex: 0` 原意是山峰，落地变宗门、其余下标全部错一张。`SaveMigration.ensureMapState` 对**没有 `mapIndexVersion` 标记**的存档做一次性迁移：旧方案下**合法**的下标 +1（+1 后越界 → 钳到最后一张，不是回退 0；+1 前就越界 → 不动，走原有「回退 0」），然后打 `mapIndexVersion = 2`；第二次加载不再动。新号 `initializeNewPlayer` 直接带标记；`game.js` 两处没有 `SaveMigration` 的 `else` 兜底分支也打标记（否则下次登录被当老档）。测试 `SaveMigration.test.js` 重写索引 describe（+1 / 越界钳最后一张 / +1 前越界回 0 / 只做一次 / 已打标记不动 / 其它 fixture 统一打标记），`game.test.js` +1 锁新号带标记；反向验证 3 处（去 +1 / 去标记 / 去新号标记）全红。**已知代价**：宗门上线当天、这段代码之前建的测试号没有标记，会被多 +1 落到下一张图——按业界标准做法不特判，用户确认。
- 🗺️ **地图章节化——修「一个地图一下就走完了」（用户：「保证每一章节都有对应的普通，精英和 boss 怪物」）**。**分析**：卷轴 2.77 屏 / 24 只 / 8.2s 走完——问题不是「太短」，是**走完一遍什么都没变**：段级刷新循环（打空一段跨雾再回来又是满的）、怪等级永远 = 玩家 ±1、`mapRewardMultipliers` 死配置。**方案**：每张野外图 = **3 章**（`metadata.mapChapters[mapType] = [{ name, zones: [[左],[中],[右]], levelOffset?, tint?, tintAlpha? }]`，10 张图全配），每章自己的三段种族池——普通 = 三段并集、精英 = 左 + 中段、BOSS = 右段，**每章都有普通 / 精英 / BOSS**（`createChapterDistribution` 保底 `Math.max(1, …)`，上限 BOSS ≤ 右段 − 2）；后续章重新分组让每种怪都能在某一章当 BOSS / 精英（山峰第 2 章右段冰霜巨人 / 神雕、第 3 章冰霜巨人 / 麒麟），`levelOffset` 0 / 2 / 4。**第 1 章永远 = 原 `mapEnemyZones`**（`ConfigValidator` 锁定）——老玩家进图无感；未配 `mapChapters` 的图退化为单章。走到右边界 → `onChapterExitReached()` 记首通（经验 300 / 灵石 60 × `(1 + 章 × 0.5)` × `(1 + 境界)`，写 `player.exp` / `resources.spiritStones` + `checkLevelUp`）+ `switchChapter(+1)`；左边界 → 退回（第 1 章村口不算）；冷却 2.5s；到头提示「已到本图最深处」。**逻辑层新文件 `mapChapter.js`**（179 行，章节表 / 分布 / 布点 / 切章 / 边界触发 / 首通，不碰 PIXI / DOM）：布点复用 `_placeZoneMonsters`，种族池经可选参数 `poolOf(zone)` 透传到 `createEnemy`——**不**运行时改写 `getEnemyZonePool`；`generateMiniMap` / `refreshZoneIfEmpty` 挂了 `mapChapter.js` 就委托，怪对象带 `chapter`。**表现层新文件 `qchapter.js`**（色调叠层 `PIXI.Graphics` multiply 盖满卷轴 / 标题卡「第 N 章 · 名」2.2s / 边界出口标「深入 →」「尽头」「← 返回」随摄像机滚动 / 左上角章节名 / 小地图弹窗章节点条 ①②③ 当前金底已通绿字）；`qmap.js` 只加 3 处钩子（建场景末尾 `_qchapterBuild`、帧循环 `checkChapterEdge(p.x)` 切章后 `return` + `_qchapterTick`、暴露 `_qmapWorldToLayer / _qmapScrollWidth`），`map.js` 1533 行零膨胀。**场景壳契约新增 `mapScene.layer`**（mapLayer 引用，表现层叠层用；逻辑层不读）。存档 `mapChapter { [mapType]: 章 }`（每张图各自记进度）+ `clearedChapters { [mapType]: number[] }`，`SaveMigration.ensureMapState` 幂等兜底、上界不校验（`getCurrentChapterIndex` 钳位，改章数老存档不崩）。**图鉴**：`reachableMapKeys` 改并集所有章节的池——洞穴「BOSS钻地怪」/ 仙境「BOSS天将」等原来数学上不可达的格现在可达；总数 208 → **235**（地图 205 + 副本 30；山峰 20 → 21）。`ConfigValidator` 加 `mapChapters` 校验（每图非空数组 / 每章 `name` / 3 段非空 / 右段为空单独报「这章会没有 BOSS」/ 名字在本图 `mapEnemyMapping` / `levelOffset` 有限数 / `tintAlpha ∈ [0,1]`）。测试：新 `tests/map/mapChapter.test.js` **29**（章节表 / 每章分布 ≥ 1 普通 + 精英 + BOSS + 配比下限 2 / 6 + 负境界保底 / 切章 / 首通真实字段 / 边界触发冷却 / 宗门 / 战斗中 / 末章 / 真实 metadata ×10 真实布点 24 只 BOSS 在本章右段池），`SaveMigration.test.js` +3，`ConfigValidator.test.js` +6，`collectionKeyReachable.test.js` 改并集 + 2，`sectMap.test.js` 字符窗口 600 → 900 + 行为锁定。反向验证 6 处全红（去掉 BOSS 保底 / 池透传 / 首通去重 / 冷却 / 战斗守卫 / 图鉴只取第 1 章）——**其中 BOSS 保底第一轮没红**：当前配比 `ceil(24 × 0.08) = 2` 恰好掩盖，补「负境界保底 1」用例才锁死。全量 **55 文件 / 1112 用例**；lint 0；audit 0。实机 `ch-check.mjs` **12/12**（第 1 章 24 只 chapter=0 + BOSS 在右段池 + 标签 / 出口标 / 标题卡 → 小地图 3 节点当前 ① → 右边界切第 2 章：存档 / cleared=[0] / 标题卡 / 返回标 / tint / 怪重摆 chapter=1 / `player.exp` 真加 / x=−108 / 日志「—— 第 2 章 · 冰封瀑布 ——」→ 第 3 章「尽头」+ 再走「最深处」不切且记第 3 章首通 → 左边界退回不发奖 → 刷新仍在第 2 章 → 宗门全部不画 → 零 JS 错误）。**实机前抓到的 bug**：首通奖励第一版写 `this.addExp()` + `typeof` 守卫——游戏里**没有**这个方法，单测 `game.addExp = vi.fn()` 让它绿了，实机一分经验没发；改成项目惯例（`collectionSystem` / `dailyQuest` 同款）直接写字段 + `checkLevelUp()`。**教训**：单测不要 mock 不存在的封装——守卫 + mock 会把「没执行」伪装成「执行了」。文档：`docs/systems/map-system.md`（新 §章节 + 帧循环 + UI + 测试 + 代码表 + 变更历史）、`docs/ui/design.md` v2.31、`TODO.md`（章节化未做项：地标 / 迷雾、敌人等级固定区间、加宽、`mapRewardMultipliers` 死配置）。
- 🗺️ **世界地图锁定节点写明解锁条件**（玩家：「不知道第二张图怎么解锁」）。原来锁定的节点只有「🔒海滩」，不写要什么条件；点传送时的拒绝提示「需要达到 炼气 期」中间多个空格、也不说玩家现在是什么境界。新增 `game.getMapUnlockHint(mapType)` 单一真相源（`{ ok, text, realmRequired, realmName }`，锁定时 `text` =「需炼气期」和顶栏同款），三个出口都从它取、不各拼各的：① 世界地图锁定节点圆下方挂金色小字 `.map-node-abs.locked .req`「需炼气期 / 需筑基期 / 需金丹期 …」，境界够了自动消失、节点变蓝可点；② `getAvailableMaps()[].unlockText`（面板 / 以后传送点列表直接读）；③ 拒绝提示改成「境界不足！仙侠海滩 需炼气期（当前 武者初期）才能进入。」。**门槛数值不动**（`mapRealmRequirements` 维持：海滩炼气 / 平原筑基 / 峡谷沙漠金丹 / 湖泊森林火山元婴 / 洞穴仙境化神）。测试 `tests/game/game.test.js` +7（hint 三态 / `unlockText` / 节点渲染带条件小字 / 锁定无 onclick / 炼气后海滩无 req 可点 / 拒绝文案 / 源码契约三出口走同一函数）；反向验证 3 处（hint 恒 ok / 不渲染 req / 旧文案）全红→绿。实机 `wm-check.mjs` **5/5**（新号 9 个锁定节点各带条件小字、海滩「需炼气期」挂在圆下方不可点 → 拒绝文案 → 改成炼气后海滩 unlocked 可点、平原「需筑基期」→ 零 JS 错误）。文档：`docs/systems/map-system.md`（门槛文案单一真相源表 + UI）、`docs/ui/design.md`、`TODO.md`。
- 📕 **图鉴 key 按「实际可生成集合」推导——修「有怪物没有办法获取图鉴」**（玩家 report；`建议.md` §3.2 🔴 P0）。根因是规则和生成逻辑对不上：`collectionSystem.js` 给每张地图的**每个** baseName 都生成 普通 / `_elite` / `BOSS` 三格，但 `map.js` 精英只在左 / 中段出、BOSS 只在右段池随机——约 68 个 BOSS 格数学上永远点不亮，大部分地图的「全图鉴奖励」不可达；副本精英固定 `enemy_types[0]`，其余敌种的精英格同样不可达（4 个副本共 9 格）。**修法（方案 2，不改数据模型 / 不迁移老存档 / 面板结构不动）**：`getEnemyCategories()` 只列真能生成的 key——`reachableMapKeys()`：普通 = `mapEnemyMapping` 全集、精英 = 左 ∪ 中段池、BOSS = 右段池，分段池取法和 `map.js::getEnemyZonePool` 同一规则（`zonePoolOf`，含未配 `mapEnemyZones` 时的三等分兜底），顺序仍按 `mapEnemyMapping` 每怪相邻；`reachableDungeonKeys()`：`enemy_types` 每敌种 普通 + 精英、`boss_type` 一格。`dungeon.js` 两处精英改成**从 `enemy_types` 整池随机**（顺便让每次副本的精英不一样）。总数 297 → **208**（地图 131 + 副本 30；山峰 30 → 20），老存档已有 key 全部仍合法（新集合是旧集合子集），残留的不可达 key 不清不崩。**面板顺带修一处**：精英 / BOSS 格标签原来剥掉后缀，和普通格同名同图——以前三格一样看惯了，现在每个怪格数不同（左段怪只有普通+精英、右段怪只有普通+BOSS），「雪原狼 / 雪原狼」像重复条目；改成「精英雪原狼」/「BOSS神雕」，和战斗里名字一致。`ConfigValidator` 顺带修一条**死契约**：原来只校验 `metadata.dungeons`，但真实 `game-metadata.js` 里的键是 `resourceDungeons`——这段校验从未对线上配置生效，现在两张表都查。测试：`tests/regression/collectionKeyReachable.test.js` 6 条（真实 metadata + 真实 `map.js::getEnemyZonePool` + 真实 `dungeon.js`：每个图鉴 key 都能被某段某类型生成 / 右段 BOSS 都有格 / 副本生成队列的每个敌人 key 都在图鉴 / 副本精英整池随机 / 山峰 20 格 / 总数 208）；`CollectionSystem.test.js` +6、`dungeon.test.js` +4、`ConfigValidator.test.js` +1；新文件 `tests/ui/CollectionPanel.test.js` 7 条（`collectionPanel.js` 此前没有同名测试，补上「一源一测」欠账：标签前缀 / 立绘按剥后缀 id / FA 回退 / 已解锁态 / 组头计数 / ≤300 行）。反向验证 5 处（key 推导 / 两处精英 / validator / 面板标签）全红→绿。全量 54 文件 / 1066 用例；lint 0。实机 `ck-check.mjs` **6/6**（山峰 20 格且 BOSS = 神雕 / 冰霜巨人 / 麒麟 → 总数 208 → 图鉴面板境界页签 武者 20 / 炼气 18 / 筑基 18 / 金丹 36 / 元婴 52 / 化神 34 / 副本 30 → 4 个副本每个敌种都当过精英 → 老存档残留不可达 key 不崩 → 零 JS 错误）。文档：`docs/systems/collection-system.md`（新 §2.3 规则 + 统计表 + API + UI 标签）、`docs/TESTING.md`、`TODO.md`。
- 📊 **存档统计字段 `playerStats`（created / playSeconds / kills）+ 只读漏斗脚本——「跑存档漏斗」代替整晚模拟**——「跑存档漏斗」代替整晚模拟**（用户：「没有时间模拟跑一个晚上」）。存档里原来没有任何时间戳和击杀数（`users/*.json` 只有 password / gender / role，`saves/*.json` 只有状态），「第二张图解锁太慢」只能靠估算。新增 `src/core/PlayerStats.js`（纯函数，75 行）：`created` = 账号创建时刻（`initializeNewPlayer` 写 `getServerNow()`）、`playSeconds` = 累计在线秒（`_flushPlayTime()` 在每次 `saveGameState` 和 `beforeunload` 把上一段累加进存档，页面关掉前的最后一段不丢）、`kills` = 累计击杀（挂 `battle:victory`——单敌 / 多敌全灭 / 副本三个来源的汇合点）。老存档 `PlayerStats.ensure` 幂等补 0 = 未知，不拿文件 mtime 冒充创建时间。**统计不是反作弊**：客户端写客户端存，可被改，不用于排行榜 / 校验。`scripts/analysis/funnel.mjs`（只读、离线）：聚合「境界 × 阶段 × 在线时长桶」分布 + 各阶段平均击杀 / 平均在线分钟 + 当前地图，`--bucket 30` `--realm 1` `--json`；只输出聚合数字不打印账号；老存档单列「无统计数据」不污染分布。**顺手修上一轮漏的一处出口**：升级纸贴（`src/ui/Toast.js`）的 `Lv.N` 还是阶段内等级——`player:levelup` 事件 payload 加 `totalLevel`，纸贴优先用它。测试：`tests/core/PlayerStats.test.js` 10 条（ensure 幂等 / 非法值回退 / addKill / addPlaySeconds / summary）、`game.test.js` +6（钩子源码契约 + `fnBody` 支持 `async` 方法）、`Toast.test.js` 升级纸贴改断言总等级；反向验证 4 处（addKill / initialize / flush / toast）全红→绿。全量 52 文件 / 1041 用例；lint 0。实机 `ps-check.mjs` **8/8**（新号 `created ≈ now` → 存档落盘 → 在线 3 秒后 `playSeconds` 增量和墙上时钟对得上 → 山峰击杀雪原狼 `kills +1` 走真实 `enemyDefeated` → 升级纸贴「升级Lv.2 · 武者初期」→ 漏斗脚本认出 1 个有统计的号 → 老存档 `ensure` 补 0 → 零 JS 错误）。文档：`docs/systems/security.md`（新小节「存档统计字段」+ 运维脚本行）、`docs/TESTING.md`、`TODO.md`。
- 🔢 **玩家可见等级统一「总等级」（突破不再「掉回 1 级」；面板 / 怪物名字牌 / 突破提示同一套数字）**。突破时 `realm.currentLevel` 重置为 1，可见出口直接显示它——人物面板「3 阶 Lv.6」和怪「雪原狼 Lv.27」同屏两套数字，突破完数字归 1 玩家读成「我变弱了」，突破提示「需要达到 Lv.10」和怪物等级对不上。**数值零改动**（经验 `100 × lv^1.35` / 属性 / 上限 / 突破判定全按阶段内等级，一行不动），只改 7 处可见出口：新增 `game.getLevelDisplay()` → `{ total, inStage, cap, stageName }`、`getTotalLevelAt(inStageLevel, at?)`、`getBreakthroughTargetText()` 作唯一真相源。顶栏徽章「（3阶 · Lv.26）」（原来没有等级）、人物面板「3阶 · Lv.26」、升级日志「恭喜你升级到27级」、突破提示「需要达到 Lv.30（初期 10/10）才能突破」（总等级门槛 + 阶段内进度）、突破成功弹窗「当前 Lv.31（中期 1/20）」替代「等级重置为 1」、主线 `reach_level` 目标「达到 Lv.25 (当前: 26级)」、主线面板头「Lv.26（6/10）」（mq 视角，两个数同源——玩家通过任务奖励升级 / 突破后 `mq` 落后时不会出现「Lv.27（6/10）」自相矛盾）。顺手删两处死代码：`updateUI` 写不存在的 `#level`、`updateBreakthroughState` 的 `#breakthrough-btn` tooltip（HUD 突破按钮早已改到 dock / 宗门）。**为什么不直接删重置那一行**：经验公式按阶段内等级算，删掉 = 武者境 210 级连续，总经验需求变约 17 倍，且重置本身不改变击杀数（怪按总等级给经验）——伤的是体感，显示层改掉就够。测试：`tests/game/game.test.js` +16（`getLevelDisplay` / `getTotalLevelAt` 含指定基准 / 4 个出口的真实 game.js 行为 / 7 条源码契约含「不再写等级重置」）；`attemptBreakthrough.test.js` 的 warning 断言从 `/Lv\.20/` 改 `/Lv\.50（中期 20\/20）/`（它锁的本来就是那句让人困惑的文案）；反向验证 4 处（面板 / 升级日志 / 突破 tooltip / 主线 / 顶栏）全红→绿。全量 51 文件 / 1026 用例；lint 0；audit 0。实机 `lv-check.mjs` **14/14**（新号「（1阶 · Lv.1）」→ 三阶 Lv.6 顶栏 / 面板「Lv.26」→ 山峰怪「雪原狼 Lv.26/27」同屏对上 → 突破提示 / warning 文案 → 主线面板头两个数同源 → 升级 27 面板 / 顶栏同步 → 突破 30 → 31 不归 1、弹窗「当前 Lv.31（中期 1/20）」→ 零 JS 错误）。文档：`docs/systems/balance.md` v2.7（新小节「境界 · 阶段 · 等级」+ 调整历史）、`docs/systems/main-story.md`（`mq.currentLevel` 是阶段内等级）、`docs/ui/design.md` v2.29。
- 🏔️ **秘境副本：进度贴替代弹窗 + 退出后回到秘境门口（玩家：「秘境副本不应该弹出来第几个敌人，应该在上面显示第几轮第几个，太出戏了」「秘境副本会出现退出后宗门里面刷新出敌人了，玩家出现在宗门左边，而不是秘境入口」）**。**弹窗**：`dungeon.js::startNextBattle` / `startWave` 用 `showNotification` 报「第 N/M 个敌人」——它就是 `showAlertModal` 的包装，打着打着要点确定。改成 `#battle-modal` 内顶部居中的常驻进度贴 `#dungeon-progress`（`.hud-pill` 风格、和右上「退出副本」同排）：资源副本「副本名 · 第 N / M 个」、波次副本「副本名 · 第 N / M 轮」（文案「波」统一成「轮」）；进度同时写战斗日志，弹窗删掉。**退出位置 / 刷怪**：根因是**进副本不存 `mapState`**——`restoreMapScene` 恢复的是上次野外遇怪存的旧状态（山峰的怪带进宗门场景、人回到山峰遇怪位置），`mapState` 为空时走 `generateMiniMap` 回出生点（宗门出生点 −4 = 掌门左边）。`enterDungeon` / `enterWaveDungeon` 检查通过后先 `game.saveMapState()`（和 `encounterEnemy` 同一入口）；退出 / 通关 → `closeBattleModal` → `restoreMapScene` 回到秘境门口、宗门无怪。测试：`tests/map/map.test.js` +1 **走真实链路**（真实 `enterDungeon → exitDungeon → closeBattleModal → restoreMapScene`，预埋山峰旧 `mapState` 当诱饵；去掉 `saveMapState` 红在 x=−100）、`dungeon.test.js` +5（saveMapState 两入口 / 进度贴两种文案 / 不弹窗 / 三条收尾路径收起 / HTML 契约）；反向验证 4 处全红→绿。全量 51 文件 / 1010 用例；lint 0；audit 0。实机 `dgn-check.mjs` **15/15**（进度贴「灵石矿洞 · 第 1 / 3 个」→「第 2 / 3 个」无弹窗 / 退出后 x=30、monsters=0、地图回来 / 通关后同样回门口 / 零 JS 错误）。文档：`docs/systems/dungeon.md`（流程图 + 返回点 + 进度贴）、`docs/systems/map-system.md`（`mapState` 两个存入口）、`TODO.md`。顺手修 `map.js::getSpawnX` 过时注释（修炼室 −12 / nearRange 6 → −18 / 8）。
- 🎭 **B11 剧情立绘 2 张出图接入（`执事` / `玩家`，缺图清单清零）**。按 `docs/art.md` §4.8 提示词出图（1248×1888 png）：执事深靛蓝 + 铜冠 + 名册（金丹境宣布灵石减半的那一页）、玩家月白 + 墨青外袍 + 背剑（金丹 / 元婴境 6 页内心独白）——颜色避开了师兄蓝 / 弟子绿 / 长老紫。**水印坑**：右下角「元宝 AI生成」在 y ≈ 0.93h 以下；`process_maps.py::patch_watermark`（给 2048 宽地图设计的镜像贴片）在这两张上**失败**——执事那张把左侧袖子镜像进右下角、玩家那张 soft 模式糊出一块矩形灰斑；改用「只修字形像素」的扩散填充也不行（笔画密集区中值被水印本身拉高，漏检一半，剩下的更难看）。最终**裁掉底部 7.5%**（→ 1248×1746，比例 0.715 比 2:3 略矮；显示 `max-h-[40vh]` + 底部渐变透明，看不出差异）→ JPEG q92（462 / 432 KB）。`story-data.js` 7 处 `speakerImage` 从 `character_01_narrator` 换成 `character_13_steward` / `character_14_player`（引擎每页直接读 `page.speakerImage`，没有按名查表，所以逐处改）；audit missing 0 / 待出 0。`.gitignore` 加 `assets/characters/*.png`（原图不入库，和 `Images/qstyle` 同规则）+ `__pycache__/`。**顺带发现**：旧 12 张写实立绘里 `character_11` 的水印**根本没处理过**、`character_12` 只做了淡化——角色立绘的水印一直没真正干净，记 TODO。
- 🏯 **13 张图接入 + 宗门建筑挡人时半透明 + dock「自动」img 被抹修复（玩家：「图片已经出了」「为什么现在人在宗门走动会被建筑遮住，是不是没有控制好位置？建筑位置在中间合理嘛？是不是应该往后移动一下」）**。**接入**：13 张原图（dock 5 + 建筑 2 + HUD 6）`build_assets.py` 增量抠成 `-cut.webp`（0 残留绿；sheet 核过）→ `game-metadata.js` 仙玉阁 / 宗门大殿删 `// 图待出`，`qart.js::HUD_ART` 6 行 + `DOCK_ART` 5 行登记。**命名坑**：背包图按 `docs/art.md` §4.9 命名表叫 `dock-inventory`，`qart.js` 注释模板写成 `dock-open-inventory`（按按钮 id）——audit 立刻抓到 missing 1，以文档为准改代码。**老 bug（实机才露）**：dock「自动」按钮 `updateAutoBattleDockButton` 每次整体 `innerHTML` 重写，把 `_applyDockArt` 注入的 `<img>` 抹掉——5 张里唯独它还是 FA。改成只改 `<i>` 的 class + `<span>` 的文字，末尾再调 `this._applyDockArt()`（幂等：img 被 404 自删后也能回来）。**遮挡根因**：`#sect-feature-layer` z-10 永远在 canvas 之上，玩家是 canvas 里的 sprite——走到建筑同一列就被整个盖掉；原来 56px 时不明显，放大到 200px 后暴露。**用户的「往后移」试过**（建筑脚从 `toPx(x, 0)` 抬到行走带上沿之上 `walk.yMin − 0.015`，实机 `node-2b-top.png`）：建筑 200 + 玩家 181 比 438px 的行走带还高，抬上去压到背景主殿、玩家走到上沿离建筑脚只剩 11px 等于没解决；限制玩家 z ≥ 0 又少半个广场且点上半带手感怪。**改成标准做法**：`_qmapSyncSectLayer` 每帧判「x 上和建筑盒重叠（`dxPx < 半宽 + 玩家半身`）+ 玩家头顶在建筑脚线之上（`pHero.y − heroPx < p.y + 10`）」→ `.q-sect-node-behind`（建筑 `opacity 0.38`、名字贴 0.55、0.15s 过渡），走近高亮照旧叠加——「进屋时屋顶变透明」。`sectWorldToLayer(x, z = SECT_NODE_Z)` 加 z 参数算玩家脚的真实 y；`makeMapper` 暴露 `boundary`。`nearRange` 7 → **8**：实机 x=−8 离掌门 126px「不 near 但 behind」——走近半径必须 ≥ 建筑半宽 100 + 玩家半身 27，8 < 9 仍保证最多亮一个。建筑脚留在带子正中（广场法阵），背景主殿不被压。测试 `sectGate.test.js` +1（半透明源码契约 + 用真实 `MAP_ART` 复算 z=−117 / 0 / 60 / 117 全 behind + 18 单位 > 半宽、7 单位 < 半宽）、`sectMap.test.js` 出生不双亮改从 metadata 读 + nearRange ≥ 半宷新契约、`artSlots.test.js` 26 → 32（11 建筑全在磁盘 / HUD 真实方法 6 pill 全换 + 未登记不动 + null 不动 / HUD 登记 6 张在磁盘且 key 和 `data-art` 一一对应 / 自动按钮切换后 img 还在）。反向验证 HEAD 源码 + 新测试：sectGate 1 红 / sectMap 1 红 / artSlots 3 红 → 全绿。全量 51 文件 / 1004 用例；lint 0；`audit --missing` 0、待出 0。实机 `node-check.mjs` **32/32**：11 建筑全有图 0 个 404 / HUD 6 `<img>` 16×16 加载 / dock 5 `<img>` 36×36 加载 + FA 隐掉 / 站修炼室正后方只它半透明 0.38 / 同线仍半透明 + near 叠加 / 两建筑正中都不透明 / 出生点掌门半透明（原右肩被袖子盖）/ 仙玉阁 + 宗门大殿 img 加载 + 正方形 + 走近高亮 / 零 JS 错误。文档：`docs/art.md`（§2.1 标题 / §3.2 B2 11 ✅ + 遮挡规则 / B9 ✅ + 坑 / B10 ✅ / §3.4 剩余 2 张 / §4.4 两行 ✅）、`TODO.md`（缺图段 13 张勾掉 + 玩家 report +1）、`docs/ui/design.md` v2.27、`docs/systems/map-system.md`。**遗留**：dock 右下竖排那 ~90px 是视口右侧盲区，建筑恰好走到屏幕右缘会被盖一半（走两步就不压），没动相机锚点。
- 🏯 **宗门建筑尺寸跟角色 + 开场剧情对上出生地 + 新号开篇剧情修复（玩家：「宗门图片太小了啊，和人物 size 完全不匹配」「现在初始地在宗门，是不是和剧情冲突啊」）**。**建筑尺寸**：`.q-sect-node-has-img .q-sect-node-icon` 写死 56px——那是 v2.23 换 FA 圆钮时的尺寸，建筑图接上后只有角色（1280×800 下 ≈ 181px）1/3 高，而且不随窗口变。改成 `qmap.js::_qmapSyncSectLayer` 每帧算 `state.mapper.segH × state.art.heroH.near × mapLayer.scale.y`（角色在可行走带上的屏幕高）× **1.1** → `layer.style.setProperty('--sect-node-h', 'Npx')`（缓存在 `layer._nodeH`，只在变了才写，不每帧触发布局），CSS `width / height: var(--sect-node-h, 56px)`（56 只是没跑前的兜底）；名字贴 12 → 13px、`::after` 投影按变量比例放大。放大后间距 12 单位（≈ 190px）会叠 → `metadata.sect.features` 11 个 x 整体拉到 **18**（仙玉阁 −90 … 宗门大殿 +90，仍在 `MAP_HALF_WIDTH` 117 内），`nearRange` 5 → 7（出生点 −4 仍只亮掌门：离掌门 4 ≤ 7、离修炼室 14 > 7；两建筑正中一个都不亮）。**剧情冲突**：出生在宗门（v2.21）后 `0_chapter_start` 还是「山村少年 / 村庄妖兽来袭 / 村长」——改成「青云宗外门弟子 / 妖兽袭山门 / 掌门喊话」（speaker 村长 → 掌门，立绘 `character_04_master`），选项 affinity key 村长 → 掌门，`_pageMap` 三页「村民 / 王婶 / 村口」→「同门 / 师弟师妹 / 山门」；**加第 5 页引导**「妖兽自山下涌来，宗门广场上一只也没有，掌门指向东侧的传送阵：去仙侠山峰迎击」——宗门无怪，新号第一个任务（模板 `['visit_map', 'kill_normal']`，`initLevelQuests` 只激活第一个）就得出门，明说从哪走；分支页不带 `next`，走完线性回到 `_lastLinearIndex + 1` = 引导页。不走「出生点改回山峰」（用户：「如果去了宗门还是在山峰杀怪是不是很奇怪呢」）。武者卷 5 段「村庄 → 上山拜师」旧剧情（`awaken_complete` / `seek_master_complete` / `train_complete` / `first_battle_complete` / `warrior_peak_complete`）`storyTrigger` 全部指向别处 = 零触发点、和新开场矛盾 → 删，连同 `sceneAffinityMap` 对应 5 行；旧静态表 `mainStoryQuests[0][0].description` 的「村民」也改掉（只做 id → 名字回退，但别留矛盾文案）。**顺手修的两个老 bug**（实机跑开场才发现）：① **新号开篇剧情从来没播过**——`triggerStory('{realm}_chapter_start')` 只在 `mainQuest.js::initMainQuest` 里，而登录初始化（`game.js` 主线初始化 `!hasQuestData` 分支）走 `initLevelQuests`，`initMainQuest` 只是它抛异常时的 catch 兜底；之前实机脚本都是 `skipStory` 兜底「有就跳」所以没发现。现在 `initLevelQuests` 成功后 `viewedScenes` 为空就 `mainQuestSystem.triggerStory(realm + '_chapter_start')`（老存档 / 看过的不重播；`storyEngine` 自己有 `currentScene` 守卫）。② **选项好感度对初始化表外角色是 no-op**——`story-engine.js::handleChoice` 的 `if (affinity[char] !== undefined)` 把表（`game.js` 新号初始化 / `affinitySystem.defaultAffinity`，9 角色）之外的 key 直接丢，开场改成掌门后那 2 点根本没加。改走 `this.game.affinitySystem.addAffinity(char, n)`（单一入口：会存档、表外角色自动建 key），没有系统（单测 mock）时按同样语义手写。测试 `tests/regression/sectGate.test.js` 17 → 25：宗门大殿 x=90 / x 等距 18 + 对称 + `nearRange < 9` + 间距 18 × pxPerUnit > 建筑宽 / `_qmapSyncSectLayer` 源码契约（heroPx 公式、× 1.1、`setProperty`、`_nodeH` 守卫）+ CSS `var(--sect-node-h` 且无写死 56px / 新 describe「开场剧情对得上出生地」6 条（`0_chapter_start` 含「青云宗的一名外门弟子」+ speaker 掌门、无「村庄 / 村长 / 村民 / 王婶」/ 末页引导含「仙侠山峰 + 传送阵」且紧跟选择页、分支页无 `next` / 真实 `MainQuestSystem.initLevelQuests(0,1,1)` 第一个任务是 `visit_map → xianxia-mountain`、文案无「村民」/ 旧静态表描述 / 5 段旧剧情 `undefined` / 开篇触发源码 + `initMainQuest` 老路径保留 / **真实 `StoryEngine.handleChoice`**：9 角色表 + `AffinitySystem` 下掌门 +2、存档、村长不动、师尊 +1）。反向验证：HEAD 源码（7 文件）+ 新测试 9 红 → 恢复 25 绿。全量 51 文件 / 1001 用例；lint 干净。实机 `node-check.mjs` **21/21**：开场自动播（标题「第一卷 · 武者之路」）→ 旁白 → 外门弟子 → 掌门喊话 + 师尊立绘 → 3 选项 → 分支 → 引导页 5/5 → 结束且 `viewedScenes` 记了 → **刷新不重播** / 激活任务 `visit_map → xianxia-mountain` / 11 建筑标 9 有图 / `--sect-node-h` = 角色 181 × 1.1 ≈ 200（canvas 756）、9 个有图全 200 / 相邻 0 重叠 / 出生只亮掌门 / 404 只有 2 张待出 / 1600×1000 → 252px / x=18 只亮传送阵 / x=9 都不亮 / 零 JS 错误。文档：`docs/ui/design.md` v2.26（宗门表布局 / 悬浮层行）、`docs/art.md` §2.1 / §3.2 B2（尺寸规则 + 出图要求）、`docs/systems/map-system.md` 宗门行、`docs/systems/main-story.md`（开篇触发点改写 + `{quest}_complete` 25 段无触发点 + 掌门好感度说明）、`TODO.md` 玩家 report +2 / 宗门段 / 新手引导段。**出图清单不变：13 张**（dock 5 + 建筑 2 + HUD 6）。
- 🏯 **「办事」功能归宗门：dock 只留随身 5 按钮、改右下竖排；世界地图换 Q 版底图（用户：「任务 / 秘境 / 主线 / 商店应该在宗门，随时都可以用不合理」「图鉴 / 仙玉 / 充值也应该是宗门里面的功能」「dock 现在占住太多地方了」）**。**规则**：商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉（含充值卡密）**只在宗门建筑里**——`index.html` 删 7 个 dock 按钮 + 2 个旧 badge，`game.js` 删对应 7 个 `bindEvent`；`metadata.sect.features[].panel`（dock 按钮 id）改成 `action`（功能名），`game.js::_interactSectFeature` 的 `panel` 分支不再 `getElementById(f.panel).click()`（按钮没了）→ `_sectOpen(action)` 按 `SECT_ACTIONS` 表**直接调系统方法**（`openShopModal` / `showMainQuestPanel` / `showDailyQuestPanel` / `showDungeonList` / `openCollectionModal` / `openVIPShopModal` / `openSkillTreeModal` / `openPetManagementModal`）；掌门 NPC 分支同样走 `_sectOpen('mainQuest')`。**充值**并入仙玉阁：仙玉商店标题栏加「充值卡密」按钮 `#vip-shop-recharge-btn`（关仙玉商店 → 开充值弹窗；充值是卡密制低频操作，不值得占 dock）。**建筑 9 → 11**：加**仙玉阁** `jade-pavilion`（x=−60，`action: 'jade'`）和**宗门大殿** `sect-hall`（x=+60，`action: 'sectHall'`，宗门建设入口——功能未做，点了 `showAlertModal` 提示「建设中」；放最右是为了 11 个建筑以掌门为中心**左右对称**，用户选定）。两张建筑图待出（`// 图待出` 豁免，404 回退 FA）。**红点**：主线 / 每日面板从 dock 删后，野外打完怪没提示「回宗门交任务」→ `mainQuest.js::hasUnfinishedQuest()` / `dailyQuest.js::hasClaimableQuest()` 两个纯查询 + `game.js::_updateSectBadge()` 汇总写右上角 🏠 `#return-sect-btn` 里的 `#sect-badge`（任一为真就亮）；两个系统原来写 `#main-quest-badge` / `#daily-quest-badge` 的地方改调 `game._updateSectBadge?.()`，`updateDailyQuestUI` 的调用放在面板 DOM 守卫**之前**（野外没开过任务弹窗时红点也要先算对）。**dock 布局**：72px 整条横栏 → **右下角竖排悬浮**（`#hud-dock` `flex-direction: column`，无背景无上边框，`--hud-dock: 0` 地图铺到底，1280×800 下地图 684 → 756px）；tooltip 从向上弹改向左弹（上下都是按钮）；分隔 `.hud-sep` 改横杠；≤ 720px 媒体查询退回横栏。战斗日志入口 `#battle-log-fab` 从 dock 上方（右下）挪到**左下**（右下给 dock）。战斗时 dock 仍被 `#battle-modal`（z 100）盖住。**B9 接入代码**：`qart.js::DOCK_ART`（空表 + 注释模板）+ `dockUrl(btnId)`；`game.js::_applyDockArt`（init 调）按按钮 id 查表，登记一张注入一张 `<img class="dock-icon-img">`（36px `object-contain`），CSS `:has(.dock-icon-img)` 隐 FA、文字挪底边；404 img 自删 FA 回来。**A2 世界地图**：用户出的 `Images/qstyle/world-map.png`（2048×1152，Q 版浮空岛 + 左下角宗门建筑群）→ `process_maps.py --single world-map`（新入口；`patch_watermark(soft=True)`：右下元宝水印在云层上，硬镜像会露矩形边 → 补丁大半径模糊 + 只有上 / 左两边渐变的蒙版贴回）→ `world-map.webp` 292 KB；`showMapSelectionPanel` 换引用，节点坐标不变（实机核对：湖泊 / 火山 / 洞穴 / 仙境 / 宗门节点都落在新图对应地形上）。**审计工具**：`audit-images.mjs` 加「图待出」豁免（引用行尾 `// 图待出` 不算 missing、单列提醒），`artSlots.test.js` 跑 `--missing` 断言为 0。测试：新增 `tests/regression/sectGate.test.js` 17 条（metadata action / 11 建筑对称 / dock 5 按钮 + 7 已删 / 红点 DOM + CSS / 充值入口 / 竖排 CSS + 窄屏回退 / 战斗层级 / `_sectOpen` 源码 + 真实方法 / 野外不开面板 / 已删按钮无死绑定 / **真实 `MainQuestSystem` + `DailyQuestSystem`** 跑红点亮灭 / A2 引用 + WebP 头）；`sectMap.test.js` `PANEL_IDS` 契约改 `action`；`artSlots.test.js` +4（`_applyDockArt` 真实方法 / `DOCK_ART` 导出 + CSS / 登记必在磁盘 / audit 为 0）；`hudOverlayContract.test.js` 日志位置改左下。反向验证：HEAD 源码 + 新测试 13 红 / 恢复 17 绿。全量 51 文件 / 993 用例；lint 干净；`audit --missing` = 0。实机 `dock-check.mjs` **27/27**：dock 5 按钮 / 7 已删 / 竖排 column 无背景 / 地图 bottom=800 / 列贴右下 / 横杠分隔 / 日志左下不叠 / 11 建筑标（9 有图 + 2 FA 兜底，404 只有那两张）/ 点仙玉阁 → 仙玉商店 → 充值卡密 → 充值弹窗 / 宗门大殿「建设中」/ 7 个建筑各开对应面板 / 野外 `in-sect` false + 🏠 显示 + 红点 = `mq || dq` / 世界地图 `world-map.webp` 2048 加载 / 600 宽退回横栏 72px / 零 JS 错误。文档：`docs/art.md` §2.1（11 建筑）/ §2.9（`--single` + 图待出）/ §3.1 A2 ✅ / §3.2 B2 +2 / B9 5 张 + 接入 / B11 修正（真缺的是 `执事` / `玩家`）/ §3.4 剩余 15 / §4.4 + §4.6 + §4.8 提示词；`TODO.md` L2 ① 注记 + 缺图段；`docs/ui/design.md` v2.25。
- 🎨 **A1 战斗技能栏 25 张 Q 版图标接入 + B4 灵石商店白装宝箱接入 + 元数据禁缓存**（用户：「白色宝箱图片还没有替代，skill 图片已经有了可以替代，宗门里面的图片怎么都没有用上？」）。**A1**：25 张 `skill-N.png` 到货，实为**绿幕**（8 个边缘采样点全绿）——不是按提示词推断的「不透明底牌」，`build_assets.py` 的 `skill-` 从 `OPAQUE_PREFIXES` 改回 `PREFIXES`，走 `chroma_green.py` 出 `skill-{id}-cut.webp`（900×900 RGBA，底牌约占 60%、四角透明），`qart.js::SKILL_ART` 0..24 全登记（普攻 0 = 白圆牌横剑；攻红 1/5/9/…、防蓝 4/8/…、回绿 3/7/…、特紫 2/6/…）。**踩坑**：技能按钮是 48px 圆钮 + `object-cover`，透明菱形底牌会**被裁掉四角、从透明处露出 `bg-primary` / `bg-accent` 底色方块**——改 `#attack-skills button.q-skill-btn`（透明底）+ `<img class="q-skill-btn-img">`（`object-contain`），未装备态从 Tailwind `opacity-50` 改 `.q-skill-btn-img-off`（0.5 + 灰度）；`_b2dRefreshSkillButtons` 同步（删多余的 `classList.remove('opacity-50')`）。**B4**：`game-metadata.js::shop.items.white_equipment_box.image` 登记 `shop-box-white-cut.webp`；`renderShop` 的 `potionArt` 只认 `type === 'consumable'`，宝箱是 `random_equipment` 永远走不到 → 改通用 `itemArt`：`item.image` 优先 → 药水表 `POTION_IMAGES` → FA；`<img>` 带 `data-fa` + `onerror`（404 回退该商品 key 的 FA，和 B2 / B3 同一套写法）。**宗门建筑标「没显示」根因**：`/api/metadata` 没有 `Cache-Control` 头时浏览器对 GET 响应**启发式缓存**，刷新后拿到的仍是没有 `image` 字段的旧表 → `qmap.js::_qmapBuildSectLayer` 走 FA 分支（仙玉商店能显示是因为 `jadeShop.js` 是 `<script>` 直接加载，不走 metadata）。离职同事加的服务端 `Cache-Control: no-store` 已在 `bba3ce0` 合入，但**老服务器进程不会热更新响应头**——客户端 `fetchGameMetadata` 的 `fetch` 也加 `cache: 'no-store'`，不依赖服务器重启；契约测试锁住客户端 + 服务端两头。测试 `artSlots.test.js` 19 → 26（A1：真实沙箱 `skillUrl(0..24)` 全指向磁盘上的 `-cut.webp` + 表外 id 回退旧 jpg、按钮 CSS 契约；B4：真实 `shop.items` 7 张图 / 老表无 image 回退 FA / 404 `data-fa` 兜底；metadata 缓存契约）；反向验证 HEAD 源码 6 红 / 恢复 26 绿。全量 50 文件 / 972 用例；lint 干净；`audit --missing` = 0。实机 `a1b4-check.mjs`：技能栏 5 `<img>` 全 Q 版且加载、按钮背景 `rgba(0,0,0,0)` + `object-fit: contain`、灵石商店 7 张图（含宝箱）0 FA、宗门建筑标 9/9、`/api/metadata` 响应头 `no-store`、零 404 零报错。文档：`docs/art.md` §2.9 / §3.4 / §4.1（`skill-` 改绿幕）/ §3.1 A1 ✅ / §3.2 B4 ✅ / 剩余 22 张；`TODO.md` B4 / A1 勾掉。
- 🎨 **宗门建筑标 + 仙玉商店商品图接入（B2 / B3 绿幕版 2026-12-19 已出）+ A1 / B10 接入代码就位**。**B2**：`game-metadata.js::sect.features[].image` 登记 `sect-{id}-cut.webp` ×9；`qmap.js::_qmapBuildSectLayer` 有 `image` 渲染 `<img class="q-sect-node-img">` + `.q-sect-node-has-img`（圆钮去底色、56px、`::after` 椭圆投影——和角色脚下阴影同语言），`data-fa` + `onerror` 回退该 feature 的 FA。**踩坑**：`onerror` 里先 `this.outerHTML = …` 再 `this.closest()` → null（元素已脱离 DOM），要先取父节点。**B3**：`jadeShop.js::SHOP_ITEMS[].image` ×14（突破石 ×5/×20 共用一张），`renderVIPShopItems` 有 `image` 用 `<img class="q-shop-icon-img">`（和灵石商店药水同一套 class），否则 `ICONS` FA。**A1**：`battle2d-ui.js` 4 处 `Images/skill-N.jpg` 收口到 `skillImg()` → `QArt.skillUrl(imageId)`，`SKILL_TYPES.icon` 文件名改 `imageId`，`qart.js::SKILL_ART` 出一张登记一张、没登记回退旧 jpg（实机验证回退路径和改前一致）。**B10**：HUD 6 pill 加 `data-art="res-{id}"`，`game.js::_applyHudArt`（init 调）把 `<img class="hud-pill-img">` 插在 FA `<i>` 前，CSS `.hud-pill-img + i.fa { display: none }` 遮住 FA——img 404 自删后 FA 自动回来；玄铁 `fa-gem` → `fa-cubes` 止血（和仙玉撞色）。**管线**：`build_assets.py` 拆 `PREFIXES`（绿幕 → `-cut.webp`）/ `OPAQUE_PREFIXES`（`skill-` 自带底牌 → 同名 `.webp`，不走 `chroma_green.py`）；`audit-images.mjs` 跳过整行注释。测试 `artSlots.test.js` 10 → 19（源码契约 + slice 真实方法：无 image → FA、有 image → `<img>`、404 回退；资源表 → 磁盘 9 + 14）；全量 50 文件 / 965 用例；lint 干净。实机 `pending-check.mjs` 13/13 + `live-check.mjs` 6/6（9 建筑标 + 14 商品图 naturalWidth>0、走近高亮、点击开面板、零 404 零报错）。`audit-images.mjs --missing` = 0。B4 白装宝箱图已在磁盘，等灵石商店 `potionArt` hunk（用户未提交）合入后接。
- 🎨 **缺图审计 + 三处「有图没接」接上 + 宗门地图接图 + 世界地图宗门节点**（用户：「很多图片都没有对应的 Q 版」「应该用图片的现在没用图片的也要找出来」；次日：「宗门地图和建筑标已生成，看看能不能用；世界地图提示词是不是缺了宗门」）。审计方法：扫全部源码图片引用（静态引用 **0 缺失**）→ 动态拼接逐个核对 → 找 FA / emoji 顶着**内容位**的位置（关闭 × / 箭头 / 勾叉这类操作图标不算）→ 对照 `Images/qstyle/` 磁盘现状（405 张）。结论写进 `docs/art.md` §三（缺图清单 + §四 提示词，约 70 张）：**A 类「线上但不是 Q 版」**——战斗技能栏 25 张旧 3D 黑底图还带「元宝 AI生成」水印（每场战斗必见）、世界地图底图 1 张；**B 类「FA 顶内容位」**——宗门背景 3 + 宗门 9 建筑标、仙玉商店 14 件商品（宝箱 / 突破石 / 修为丹 / 重铸石 / 融合石 / 宠物蛋 ×5 全是 `fa-box-open` / `fa-egg`）、灵石商店白装宝箱、dock 12 个按钮、HUD 6 个资源 pill（玄铁 / 仙玉两个 `fa-gem` 撞色）、剧情 3 个角色无图。**本轮直接接上的三处（图早就在磁盘上）**：① 图鉴敌人格 `fa-user / fa-star / fa-crown` → 敌人立绘 `enemy-*-cut.webp`（`collectionPanel.js::_enemyArtUrl`：图鉴 key 是中文名 `baseName`，`ENEMY_ART` 以 id 为键，要先按 `enemyTypes.name` 查 id；普通 / 精英 / BOSS 三变体共用一张立绘）；**未解锁的格子剪影**（`.q-cg-cell-off` → `brightness(0)` + 0.35，图鉴不露脸，img 仍输出保证布局一致 + 解锁不闪）。② 图鉴装备槽位行 `slot.fallbackIcon` → `equipmentSlotConfig.image`（`equip-*-cut.webp` 8/8）。③ 副本卡片标题旁圆盘 `dungeon.icon`（FA 齿轮，和封面重复）→ 封面图圆形裁切（`game.js::_dungeonCoverUrl` 一处拼 URL，封面 + 圆盘共用，`dungeon.icon` 只做 `onerror` 兜底）。三处都是「有图用图、FA 兜底」——资源表缺项 / 单测 mock 没挂 `QArt` 时回退 FA 不炸。新增工具 `scripts/art/audit-images.mjs`（引用 ↔ 磁盘三方对照，`--missing` 非 0 退出码 1；删旧图前必跑）。测试：新增 `tests/regression/artSlots.test.js` 10 条（源码契约 + `vm` 跑真实 `CollectionPanel` 方法 + 磁盘存在 + CSS 剪影），`collectionPanelContract` / `dungeonPanelContract` 两条旧断言从「FA 名单锁死」改成「FA 只兜底」；反向验证：还原三文件 → 9 红 / 恢复 → 10 绿。实机 `art-check.mjs` 10/10（副本 4 卡封面 + 圆盘加载 / 图鉴敌人 30 格全 `<img>` 且 4 解锁彩色 + 26 剪影 / 装备 8 行槽位图标 / 灵兽不受影响 / 零 404 / 零报错）。全量 50 文件 / 954 用例；lint 干净。**宗门地图**（B1）：用户出的 `map-sect-1/2/3`（2720×1536）→ `process_maps.py` 新增等比缩放到 `TARGET_SIZE` 2048×1152（野外统一尺寸，snow 重跑哈希一致）→ `qart.js::MAP_ART.sect` 切到自己的三段、删 `placeholder`。接缝实测 1→2 边缘色差 34.9（野外基准 14–22）——中段两侧各有一块**前景山石**硬切，不是透视断裂；用已有的雾带系统 `seam.fog: 1.4` + 云白色盖住（实机 OK）。**世界地图宗门节点**：`showMapSelectionPanel` 的 `mapPositions` 没有 sect（13e59f4 时规则「宗门不进世界地图」），玩家看不出「我在哪 / 家在哪」。加 `SECT_POS = {x:4, y:93}`（山峰 (5,80) 正下方，65px 节点 / 520px 容器，13% 垂直间隔刚好不重叠——第一版 (3,86) 和山峰叠了，实机截图发现）；宗门不在 `getAvailableMaps()`，单独画：在宗门 → `current` + 📍、点击只关弹窗（`travelToMap` 没有同图守卫，会白白重建场景）；在野外 → `sect-home`（暖青）+ 🏠、`travelToMap('sect')` 0 灵力回家；连线 `sect→山峰` 虚线；图例加「宗门 = 回家（不耗灵力）」。契约反转：`sectMap.test.js` 原有一条「mapPositions 不含宗门」改成「宗门作为独立节点画在山峰正下方」，新增真实方法测试（野外 / 宗门两种 HTML）；`qartQbar.test.js` 新增 MAP_ART.sect 三段文件名 + WebP 文件头解析尺寸 2048×1152。实机 `sect-art-check.mjs` 12/12。**教训**：① **提示词不要写「透明背景」**——元宝不会出真透明 PNG，出的是灰白棋盘格伪装（9 张建筑标 + 掌门全部 RGB 无 alpha，各图棋盘格明度不同，没法色键抠），要写「纯绿色背景 #00FF00」走现有 `chroma_green.py`；`docs/art.md` §4.4–4.7 全部改口，§2.9 命名表统一 `-cut.webp`，`build_assets.py::PREFIXES` 加 sect-/shop-/dock-/res-/skill-；`chroma_green.py` 加入口校验（8 个边缘采样点 ≥ 6 个是绿，否则拒绝退出 1），白底 / 棋盘格图不再产出全不透明的错 `-cut`。② 世界地图提示词缺了两块：没有宗门（节点表现在有了）、地形「从左到右」和实际百分比坐标对不上——§4.2 已加「左下角宗门建筑群」+ 节点坐标对照表，并注明「地形对不上改 `mapPositions` 比改图便宜」。③ Playwright 里 `loading="lazy"` 的图在视口外不会加载——`complete && naturalWidth` 断言前先把 `loading` 改 `eager` 并等 `onload`，否则误判「全部没加载」；④ CSS `filter` 作用在父元素上时子元素的 `filter: none` 抵消不了（滤镜在父级合成后才应用）——「锁定灰度 / 解锁彩色」要么加在子级、要么按状态类分别写。全量 50 文件 / 956 用例；lint 干净；反向验证 4 红 / 37 绿。
- 🏯 **宗门枢纽：`mapBackgrounds[0]` 变成可行走、无怪的宗门「青云宗」，新号出生在掌门前（用户决策「一步到位」：宗门放 index 0 / 建筑用 DOM 悬浮层 / 掌门 = 唯一 NPC 只做主线入口 / 背景先借山峰）**。宗门是家：`travelToMap('sect')` 永远可进（0 灵力、不看境界、不看相邻）；从宗门出发 `travelToMap(type, { fromSect: true })` 跳相邻 + 0 灵力但**境界门槛照旧**；野外 → 野外老规则不变（线性链相邻 + 10 灵力）。一处判断 `isSectMap(type?)`。不参与：`getAvailableMaps()` 过滤它（世界地图 10 节点）、`dailyQuest visit_map` 不选它、`onMapVisit` 首访奖励不给它、`createEnemyDistribution` 宗门短路返回全空（`generateMiniMap` / `refreshZoneIfEmpty` 自然不刷）、`forceSpawnQuestBoss` 提示去野外。`waypoints` 永远含 `sect`（`SaveMigration.normalizePlayerInventory` + `game._normalizePlayerInventory` 幂等补齐、排最前；`teleportToWaypoint('sect')` 永远成功）。布局：`metadata.sect.features` 9 条（坊市 −48 / 日常 −36 / 任务榜 −24 / 修炼室 −12 / **掌门 0** / 传送阵 12 / 秘境 24 / 灵兽园 36 / 图鉴阁 48，等距 12、以掌门对称），`nearRange: 5`（< 间距一半，任何时刻最多亮一个），出生点 `getSpawnX()` 宗门 = −4（离掌门 4 ≤ 5、离修炼室 8 > 5：出生就只亮掌门），摄像机锚点宗门 0.5 / 野外 0.42。**悬浮层** `#sect-feature-layer`（`absolute inset-0 pointer-events-none`）：`qmap.js::_qmapBuildSectLayer` 建场景时按 features 建 `<button class="q-sect-node q-sect-node-{kind}">`（纸片圆标 + 名字贴 `.q-*` 词汇 + 顶部说明纸贴 `.q-sect-banner`），野外清空 + `hidden`；`_qmapSyncSectLayer` 每帧把逻辑 x 换算成层内坐标（`mapper.toPx` → `mapLayer` 变换 → canvas client 缩放，和 `_qmapEnemyCardAnchor` 同一套）+ 走近 `.q-sect-node-near`（放大 1.18 + 青环）；`pointer-events: auto` 只开在按钮上，不挡地图拖动 / 点怪。点击 → `game._interactSectFeature(id)`：`panel` 走真实 dock 按钮的 `click()`（不复制绑定逻辑）、`teleport` 开世界地图（节点 onclick 自带 `fromSect`）、`npc` 掌门开主线面板（剧情是任务驱动的，接任务时自动触发；正在播的剧情不重入）。**HUD** 只切 `body.in-sect`，显隐全在 CSS：宗门里 `#return-sect-btn`（右上角新 🏠）/ `#refresh-enemy-btn` / `#spawn-quest-boss-btn` 隐藏、攻击按钮 `.attack-ready-off`；野外反之。顺带修两个世界地图的老问题：传送成功后 `#temp-map-modal` 自动关（原来面板一直盖着新地图）；从宗门打开时图例改「传送阵出发：不耗灵力、不限相邻」。`qart.js::MAP_ART.sect` 借山峰三段图（`placeholder` 标记，真图待出，提示词在 `docs/art.md` §2.1 地图 0）。测试：新增 `tests/regression/sectMap.test.js` 22 条（metadata 形状 / `travelToMap` 四条路径真实方法 / `getAvailableMaps` / onclick 带 `fromSect` / `getSpawnX` / `createEnemyDistribution` / `forceSpawnQuestBoss` / `dailyQuest` / `MAP_ART.sect` / `index.html` 层 + 按钮 + CSS），`SaveMigration.test.js` +1（老存档幂等补宗门），`map.test.js` 真实 metadata 遍历含宗门断言 0 只；反向验证：HEAD 源码 → sectMap 16 红 + SaveMigration 4 红。Playwright 实机 19/19：出生在宗门（idx 0 / 名字 / `in-sect` / 0 怪 / waypoints）→ HUD 显隐 → 9 个悬浮标一屏且无重叠 → 出生只亮掌门 → 走到传送阵只亮它 → 开世界地图 10 节点不含宗门 + onclick `fromSect` → 真实点「山峰」节点 5 灵力（< 老规则 10）到达 + 面板自动关 → 山峰 24 怪 + 🏠 出现 + 悬浮层隐藏 → 开场剧情跳过后点 🏠 回宗门 → 坊市开商店 → 掌门开主线 → 真实点击悬浮标 → 刷新仍在宗门 → 零页面报错。**老存档**：`currentBackgroundIndex` 数字下标整体 +1——测试阶段直接改存档文件（用户决策）。**教训**：① 宗门出生点别用「N 倍身高」做走近半径——Q 版角色 ~20 单位高，0.9 身高会同时亮三个，按建筑间距定；② 在 `initMapScene` 里新加 `const self` 会和外层 `self` 撞 TDZ（`Cannot access 'self' before initialization`），用 `this`；③ 世界地图面板在传送后不关是老 bug，宗门的传送阵让它必现。49 文件 / 944 用例；lint 干净。
- 🐛 **修复（二次）：战斗里敌人仍有时背对玩家 / 灵宠和高级男号也会背对敌人——朝向表 `ART_FACING` 登记反了**。上一版「逐张复核」把 8 张敌人全登记 `R`：其中凤灵 / 凤神 / 火凤凰 / 神雕原图朝左却记 `R` → 战斗朝左时被镜像成朝右；冰精 / 森林蜘蛛 / 山魈 / 游侠其实是正面 → 改 `F`。同时复核出灵宠 2、3 阶 7 张（火鸦 2/3、玄龟 3、灵狐 1/2、雷鹰 2/3）与男号 3-5 档原图朝右却记 `L`（朝右时被镜像成朝左）→ 改 `R`。现在敌人表无 `R`（全部朝左 / 正面，F 12 张），灵宠 / 男号朝右侧不镜像。测试：`tests/regression/qartQbar.test.js` 锁名单 + `tests/combat/battle2d.test.js` 真实表战斗用例（`sprite.scale.x > 0`）；旧表下 3 条红。**教训**：判朝向看脸 / 喙 / 视线，不看身体或尾巴；复核结果必须用名单测试钉死。
- 🎯 **敌人关注目标自动收起（玩家 report：站着不动 / 怪走开时关注环与攻击按钮不自动收）**。原因：`map.js::checkSceneMonsterCollision` 只在点击移动 / 场景建好时跑，玩家站着不动、场景怪物离开感知范围后不会重算。现在 `qmap.js::animateMapScene` 每 6 帧（和迷你地图同频；战斗中跳过）调一次 `checkSceneMonsterCollision`；逻辑层用 `_focusEnemyInfo` 记录上次写进 DOM 的关注目标，并在 `showAttackConfirmation` / `clearEnemyInfo` 同步——目标没变时不重复 `showAttackConfirmation` / `clearEnemyInfo`（不每帧重建卡片 / 重绑 `onclick`），目标消失或走出感知范围时自动清一次，空场景不再反复 warn / 清 DOM。`tests/map/map.test.js` +2（目标没变不重复写 DOM / 怪离开后自动清且只清一次）、`tests/map/qmap.test.js` +1（每 6 帧调用一次、战斗中不跑）。另将「技能释放音效与技能名语音」设计稿写入 `docs/systems/audio-system.md`（v2.2，仅文档）。
- ⚔️ **战斗表现五连修（玩家 report：飞行 BOSS 太高 / 击倒血条不扣空 / 玩家·宠物条扣除不明显 / 敌人有时不面向玩家 / 是否需要实时状态）**。① **飞行高度**：`battle2d.js::_b2dApplyLayout` 原按 `0.4 × h`（`h = 0.34H × sizeMul`）抬高，BOSS 1.45× 后达 0.197H 快飞到屏幕顶；改为按基准身高 `0.34H × 0.4` 抬高（普通飞行怪仍 0.4 自身身高 0.8 单位，BOSS 封顶 0.136H），不随体型放大，阴影 / 飘字 / 血条随 `unitY` 自动对齐。② **扣血与飘字同步**：`combatlogic.js::_useSkillImpl` 伤害技能原来在 hit 回调显示飘字 / 扣蓝、却把 `enemy.hp` 写回拖到 end 回调（+440ms）；现在 hit 回调命中即写 `enemy.hp`，扣血 / 扣蓝 / 飘字 / `updateHealthBars` 同一回调，`enemyDefeated()` 后再补刷一次。③ **击倒先扣空**：`updateHealthBars` 不再在 `enemyDefeated` 当帧隐藏血条——先 `scaling.x = 0`，白条残影停留 / 追赶期间保持可见，`_b2dTick` 在白条追完后隐藏；多敌人 `removeEnemyModel` 先把目标血条扣到 0 再播倒下淡出（不改奖励 / 关窗时序）。④ **实际上限**：`updateHealthBars` 的玩家 `maxHp / maxEnergy` 改用 `getActualStats()`（防御式回退旧字段）——原用基础上限，装备 / 境界 / VIP 加成后血量高于基础上限时比例恒被钳成 1（存档「亮亮」1378/900、657/500）；`src/ui/UIManager.js::updateEnergyDisplay` 同步取实际 `maxEnergy`。宠物条数值经核对正确（`getPetStats` = `buildBattlePet`），扣除不明显属「宠物仅受技能伤害 / 宠物攻击不耗灵力 / 条宽 90px」的数值与演出设计，未改战斗公式。⑤ **朝向**：`_b2dAddEnemy` 无立绘剪影兜底只设 `facing = 1` 没清 `artUrl`，`L` 类原图（雪原狼等）纹理 404 时被 `ART_FACING` 镜像成背对玩家；兜底时 `a.artUrl = null`。测试：`battle2d.test.js` +5（飞行 BOSS 上限 / 玩家条实际 maxHp / 单目标击杀扣空演出 / 多敌 removeEnemyModel 扣空 / 剪影加载失败朝向）、`combatlogic.test.js` +2（hit 回调写 hp 同步刷新 / 技能击杀后补刷）、`UIManager.test.js` +1（实际 maxEnergy + 异常回退）；反向验证：还原旧代码时新增用例 7 红。第⑤点设计结论：头顶条 + 悬停 tooltip + 顶栏已覆盖实时状态查看，无需新增常驻面板；遗留 tooltip 快照 / 多敌人悬停目标数据待办已记入 `TODO.md`。全量 48 文件 / 917 用例；lint 干净。
- 🐛 **自动战斗完全失效修复：拆出 `AutoBattlePolicy` + `AutoBattleController`，删除 `combatlogic.js` 的 prototype 覆盖**。原因：`game.js` 的 `class` 自动战斗方法被后加载的 `combatlogic.js` 同名 `prototype.*` 覆盖，而旧版读写已废弃的 `settings.autoBattle`（从不改 `autoBattleSettings.enabled`）、`startAutoBattle` 在非战斗时直接 return（弹窗又是在战斗外点的）、计时器字段 (`battle.autoBattleLoop`) 与 `game.js` (`timers.autoBattleTimer`) 不互通、不看灵力 / 目标颜色。现在：`src/combat/AutoBattlePolicy.js` 纯决策（enabled / inBattle / energy>=10 / 敌人颜色 ∈ targetColors，Boss `purple` 沿用默认不自动打），`src/combat/AutoBattleController.js` 只管定时器 + 每拍调 Policy → `game.attackEnemy()`；`game.js` 三个方法成为唯一门面（`stopAutoBattle` 同时置 `enabled=false`——它唯一的调用方是 `toggleAutoBattle` 的关闭分支，语义就是「关」），`initAfterLogin` 读档后恢复 dock 状态并在开启时启动调度器（战斗外开启 → 进战斗下一拍生效）；`updateAutoBattleTargetColors` 对已移除的旧复选框判空。**Escape 不是停自动战斗的入口**：战斗中 Escape 由 `game.js` 的 keydown 接管 = 关闭战斗弹窗（退出战斗），自动战斗开关是跨战斗的、退出一场不关（下一场自动打，这才是挂机的本意）；`qmap.js::handleKeyPress` 里 `case 'Escape': if (inBattle) stopAutoBattle()` 是死代码（前面的战斗分支先 `return`，永远到不了），顺手删掉。`index.html` 在 `game.js` 前加载两个新脚本，eslint 全局登记；`loadRealGame` 透传 `setInterval/clearInterval`。新增 `tests/combat/AutoBattlePolicy.test.js`（10）+ `AutoBattleController.test.js`（10，含 combatlogic 不再覆盖的源码契约）、`qmap.test.js` +1（战斗中只认技能键 + 死分支契约）。反向验证旧 `combatlogic.js` → 5 红、旧 `qmap.js` → 1 红。Playwright 实机 10/10：dock「自动」→ 弹窗开启 → `enabled=true` + 调度器运行 + dock「自动中」→ `encounterEnemy` 进战斗 → **4.2s 内自动出手 4 次** → 关闭后 2.5s 0 次 → Escape 退出战斗开关保留 → 刷新后 enabled / 调度器 / dock 全恢复 → 零页面报错。
- 🖼️ **资源路径修复：神秘旅者立绘 404 / 化神境立绘拼出不存在的图 / `potion-default.jpg` 404 / 美术脚本指向已归并的文档**。① `story-data.js` 角色表 + 「苍玄子的弟子」剧情页的 `神秘旅者` 立绘写成不存在的 `character_11_mysterious_traveler.jpg`，实际文件是 `character_03`——改指 03。② `game.js` 人物立绘拼 `male-character-${realm + 1}.png`，化神境（第 6 境）会拼出不存在的第 6 张（旧 png 只有 1..5，Q 版重做后也只剩 webp）：抽 `getCharacterArtUrl()` 统一走 `qart.js::heroUrl`（和地图 / 战斗同一份资源表，5 档按境界映射），`updateCharacterBodyImage` / `updateCharacterBodyImageModal` 两处去重。③ `createItemElement` 的消耗品没配图时拼不存在的 `Images/potion-default.jpg`（404）→ 退回纸片圆底 + FA `fa-flask` 图标。④ `scripts/art/gen_enemy_art.py` 读 `docs/ai-art-prompts.md`（已在 a826a7d 归并进 `docs/art.md`，文件不存在 → 脚本直接崩）、`qart.js` / `build_assets.py` 的注释也指旧路径 → 全部改指 `art.md`；`build_assets.py` 的 `PREFIXES` 加 `equip-` / `potion-`，新增 `--dungeons`（转 `process_maps.py dungeon-{id}` 单张修水印 → WebP，不加 `-cut`），`docs/art.md` 同步：怪物 89/89、灵宠 15/15 已完成，新增 2.5 副本怪（13 张待生成 + 1 张复用，`风魔` 是死数据建议删）、2.6 装备槽图标（8 张，替换黑底 jpg）、2.7 药水图标（6 张，可选）、2.8 秘境场景图（4 张 16:9，副本卡片封面 + 战斗背景用；**代码接入待做**——`battle2d.js::_b2dLoadBg` / `game.js::createDungeonCard` 目前还没读 `dungeon-*.webp`）的提示词与接入说明；小霜立绘待补的提示词也记进去。
- 🎯 **攻击按钮「亮 = 目标锁定、按 = 打它」+ 敌人朝向表逐张复核（玩家 report：「为什么点击怪物直接显示攻击而不是走近敌人，到了敌人附近才显示攻击」「有些怪物不会跟着玩家移动方向」）**。① **按钮**：v2.19 点完怪按钮立刻亮（走路那 3 秒要有「点中了」的反馈，而且和「接近就在感知范围内亮」是同一套规则），但亮着的按钮按下去 `encounterEnemy` **不管多远都开打**——60 单位外点一下再按攻击，怪在屏幕另一头也进战斗。两个改法里选了 (a+)：**亮 = 这是你的目标，按 = 打它，不够近就先走过去、到了自动进战斗**（不做「到了才亮」——会和「接近就亮」成两套规则）。`map.js::_focusEnemyOnMap` 把 `onclick` 从 `encounterEnemy(enemy)` 改绑 `_attackTarget(enemy)`：离怪 ≤ 感知范围 × 0.6（≈ 15.7 x 单位，和 `_approachEnemy` 的「已近不走」同一个阈值——按「走到怪旁边」和按「打它」停下的位置一致，不会「明明刚走到还让我再走」）→ 直接 `encounterEnemy`；否则 `_approachEnemy(enemy, onArrive)`（新增可选 `onArrive`，到达重判后调）走过去，到了 `onArrive` 直接进战斗，**不用再按一次**。`_attackWalking` 标志：走路中再按不重复发起（`movePlayerTo` 会取消上一次重走，玩家会「闪」一下）；**任何别的移动都经 `movePlayerTo` 开头复位它**（点空白 `deselectEnemy` / 小地图点击 / 任务寻路），到达时据此决定还打不打——中途改主意不会被打断后莫名其妙进战斗。距离**只在按钮 onclick 里判**：`encounterEnemy` 还有副本 / 任务 Boss / 自动战斗等调用方，不能动；没坐标的虚拟怪也不判。走近亮的按钮（`showEnemyInfo` 绑的）走同一条路：感知范围 26 内但 > 15.7 也要走那几步。② **朝向**：玩家反馈「有些怪物不会跟着玩家移动方向」——`qfacing.js::ART_FACING` 之前 37 张敌人登记 `F`（正面 = 永不镜像），用 Playwright 把 37 张拼成带标签的大图逐张看：真正左右对称的只有 8 张，其余 29 张是侧面或 3/4 侧面（两只眼睛都看得见就被当成了正面），登记 F 后 `qmap.js` 的 `faceLeft = p.x < info.position.x` 对它们永远无效。改成 L / R（L 71 张、R 10 张、F 8 张）；`qartQbar.test.js` 钉死 F 名单——以后新增怪登记 F 必须改测试，强迫人工确认对称。`map.test.js` +6（60 单位外按 → 走 + 到了打 / ≤ 15 直接打 / 走路中再按忽略 / 中途点空白到了不打 / 走近亮的按钮也走同一条路 / 虚拟怪不判距离）、`hudOverlayContract.test.js` +1、`qartQbar.test.js` +1。反向验证旧 `map.js` → 6 红、旧 `qfacing.js` → 1 红。Playwright 实机 40/40：点怪 → 停在离怪 **4.0 单位**处（等走到停，不再靠固定 sleep）；点远怪走到一半按攻击 → `_attackWalking = true` → **2400ms 后自动进战斗**（没再按按钮）；站在怪旁 10 单位按攻击 → 直接进战斗没走路；进战斗后 `_attackWalking = false`、`_enemyTarget` 清空、卡收起。朝向实机：玩家挪到冰原熊 / 雪原狼的左侧 / 右侧各拍一张，怪都转向玩家。**教训**：① 「按 = 打」这种动作语义不能只看按钮亮不亮，要看按下去时玩家和目标的真实距离；② AI 出图的朝向登记别信「看起来像正面」，用拼图放大看——单张缩略图里 3/4 侧面和正面几乎分不出来。46 文件 / 887 用例；lint 干净。
- 🎯 **点怪 = 走到它旁边 + 攻击按钮打它（玩家 report：「点击敌人应该走到敌人附近，然后攻击按钮就可以攻击」）**。v2.17 把「点怪」改成只钉卡不动，攻击按钮仍打感知范围内**最近**的一只——玩家点了 A 走过去按攻击却打了 B，而且还得自己再点一下地图走过去。现在 `map.js::selectEnemy(info)`（有坐标的怪）：设 `_enemyTarget` → 立刻 `showAttackConfirmation(info)`（关注环 + 攻击按钮直接绑它）→ 新增 `_approachEnemy`：从玩家这一侧走到离怪 `APPROACH_DISTANCE = 4`（x 单位；感知范围 ≈ 26、脚底障碍半径 2.2，4 站得下也在范围内）处，已经在感知范围 60% 内就不走，到达后重判一次。`checkSceneMonsterCollision` 开头先校验 `_enemyTarget`——还在 `sceneMonsters` 里 / 飞行高度够得着 / 在感知范围内，任一条不满足就清掉；有效时它就是关注目标，**最近怪不参与竞争**（路过一堆怪目标不丢）。`deselectEnemy`（点空白）/ `clearEnemyInfo`（离开范围 / 进战斗）清它，前者清完立刻重判 → 回落到最近怪。`qmap.js` 的 `pointerdown` 命中怪仍不走 `handleMouseClick`——走路由逻辑层的 `selectEnemy` 自己做，输入层只管分发。`map.test.js` +9（目标优先于更近的怪 / 不在场景里回退 / 飞太高回退 / 走出范围清掉 / 走路目标点 0 < d < 感知范围 + onArrival / 已近不走 / 无坐标只钉卡 / 无地图壳不抛 / 点空白取消 + 重判 / clearEnemyInfo 清）、`hudOverlayContract.test.js` +1。反向验证旧 `map.js` → 6 红。Playwright 实机 37/37：玩家挪到 60 单位外（按钮禁用、关注清空）→ 扫一只远怪悬停 → 点它：卡显示 + 钉住 + `_enemyTarget` = 它 + 按钮亮 → 玩家 −139 → −57 走到离怪 **4.0 单位**处（路上经过 6 只怪）→ 到了 `_enemyTarget` 不变、按钮仍亮、卡仍贴头顶 → 点空白 `_enemyTarget` 清空。**教训**：常量别挂 prototype（`this.APPROACH_DISTANCE` 在 mock game 上是 `undefined` → 坐标 NaN），放模块级。46 文件 / 879 用例；lint 干净。
- 🧘 **突破流程修复：按钮永远 disabled + 最高境界吞突破石 + 经验条错位（用户提交）**。`UIManager` 迁移到细粒度更新时漏了突破按钮——`updateUI` 从不调 `game.updateBreakthroughState`，按钮停在 HTML 初始的 `disabled`（满级 + 突破石够也点不了）。接线：`battle:victory` / `battle:defeat`（精英掉突破石、副本结算）/ `player:levelup` / `player:breakthrough` 四个事件都排 `'breakthrough'`，`updateUI` 末尾也调一次。`game.js::attemptBreakthrough`：① 最高境界判断挪到扣石头**之前**（旧版先扣后判，满境界再点一次白吞石头）；② 突破后 `exp = 0` + `maxExp = getExpRequiredForLevel(1)`（旧版 `maxExp` 还是上一级封顶的旧值，经验条显示错）；③ 等级不够 / 石头不够 / 满境界三种拒绝改 `showNotification`（带具体数字），成功后 `showAlertModal`（阻断式——面板变化只是两个数字，日志又默认收起，没弹窗玩家以为没生效）；④ 角色面板开着时立即 `updateCharacterModal`；⑤ 打开角色面板时重算按钮状态（关闭期间可能已升级 / 拿到石头）。`tests/ui/UIManager.test.js` +1、新增 `tests/regression/attemptBreakthrough.test.js`。
- 🗨️ **敌人详情卡贴到怪头顶 + 内容砍到两行（玩家 report 三连：「弹窗出现在怪物头顶比较好」「内容简化、图标和文字提示不要」「名字等级地图上本来就有」）**。v2.17 把这张卡改成「悬停 / 点选才显示」，但它还是 v2.2 时代的 300px 左下角信息面板：头像圈 + 名字 + 徽章 + 等级 / HP + 攻防速运 + 五档百分比掉率 + 操作提示——鼠标指着怪，眼睛却要跑到 500px 外的角落读一张卡；而且卡贴着左下角，玩家站左边时正好被盖住。现在定位从「角落信息面板」改成 **tooltip**：贴在怪的**头顶**（名字牌上方），只回答地图上看不出来的两件事。**内容**：强弱判定胶囊 `_enemyThreat`（普通怪按敌我战力比：`< 0.7` 速杀绿 / `< 1.3` 势均黄 / 否则危险红；精英固定「慎重」黄 + 金内描边——它有隐藏倍率，战力数字低估它；BOSS 固定「BOSS」紫）+ 战力小字（给想算的人）+ 掉落行（只列蓝及以上品质名 `.q-tag.q-rarity-*`，无百分比；纯白掉的怪整行 `hidden`）。删：头像圈 FA 图标（鼠标正指着怪本体）、名字 + 等级（名字牌「冰原熊 Lv.1」已有）、HP 数字（头顶血条已有）、攻防速运（非线性公式下拿到也做不了决策）、精英 / BOSS 徽章（名字牌颜色 + 脚底光环 + 体型三重标识已有）、操作提示文案（hover 自解释）、分隔线、`hover-elite` / `hover-boss` 描边色。**定位**：`qmap.js` 帧循环每帧把锚点记在 entry 上（`cardAX / cardAY` = 名字牌顶部中点再往上 6px，`mapLayer` 本地坐标；`nameTag.height` 字体加载后才准，所以每帧重算）；新增 `game._qmapEnemyCardAnchor(info)` 换到屏幕坐标（和 `_qmapPickEnemy` 互逆：layer → canvas 像素 → client，canvas 被 CSS 缩放也正确）；`map.js::_positionEnemyCard()` 把卡**底边**贴锚点上方 6px、水平居中，左右出界钳进视口留 8px，尖角 `--q-tip-x` 跟锚点但不出卡（`14px ~ w-14px`），怪太靠上（`top < 8`）→ 翻到锚点下方加 `.below`（尖角朝上）；`_enemyCardShown` 为 true 时帧循环每帧调它（摄像机平滑滚动 / 怪呼吸浮动 / 名字牌缩放都跟得上），隐藏时零开销；`_applyEnemyCardVisibility` 显示时立刻定位一次（不等下一帧——否则先在旧位置闪一帧）。壳 `.q-tip-card`：`fixed` + `pointer-events: none`（**必须**：卡盖着名字牌，若能接鼠标，移到卡上就触发 canvas `pointerleave` → 「离开怪」把卡自己关了）+ 纸白 / 墨描边 2px / 12px 圆角 / 3px 硬阴影，`::before` 旋转方块做尖角。新增 CSS `.q-tip-card` `.q-threat*` `.q-tip-drops`。`map.test.js` 关注目标组重写（12 用例：`_enemyThreat` 分档边界 0.7 / 1.3 / 战力 0 不除零、掉落过滤白装、卡上不写任何旧 id、`_positionEnemyCard` 居中 / 钳位 / 尖角钳位 / 翻转 / 隐藏不动 / 无锚点不动）、`qmap.test.js` +1（锚点 = 名字牌顶部上 6px，假 `PIXI.Text` 补 `height`）、`hudOverlayContract.test.js` 卡壳 / 内容 / CSS / 定位契约重写（16 用例）。反向验证旧源 → 17 红跨三个文件。Playwright 实机 30/30：接近不弹；真实 `mouse.move` 到怪 → 卡显示、**底边距锚点 6px / 水平居中 ±0.3px**、`pointer-events: none`、无图标 / 无旧元素 / 全文 < 60 字；内容格式 `势均 | q-threat-even | 战力 51 | ["蓝色","紫色","金色","彩虹"]`；玩家挪 30 单位摄像机滚动后卡从 x=256 跟到 x=75 仍贴合；移开隐藏 / 按钮仍亮；点怪钉住玩家不动；远处精英可悬停；进战斗收卡；零页面报错。46 文件 / 870 用例；lint 干净。
- 🐛 **HUD：战斗日志默认隐藏；敌人详情卡「接近不弹、悬停 / 点选才显示」（玩家 report 两连）**。①「主页面右下角的战斗日志窗口还是没有消失」——它从来不会消失：`#battle-log-window` 是常驻窗口，只有展开 / 收起两态，收起时也占一块（标题栏 + 最后一行）。现在默认**完全 `hidden`**，入口是 dock 上方的 `#battle-log-fab`（`.hud-icon-btn` 📜），面板壳 `.q-card.q-card-pop`，点入口 / 标题栏 / 关闭按钮切换，点面板外部收起（`document` 级 `pointerdown` → `closeBattleLogIfOutside`），展开态记 `localStorage.battleLogOpen`、`bindEvents` 时 `restoreBattleLogWindow` 恢复；「最小化显示最后一条」那一块（`#battle-log-minimized` / `#last-log-message`）整块删除——关键事件的出口是 Toast，日志面板只是回看。`toggleBattleLogWindow` 从「两层 hidden 互切 + `innerHTML` 换 +/− 图标」变成单次 `classList.toggle`，不写 `innerHTML`。②「左下角的属性窗口接近敌人的时候还是会出现……不是鼠标移上去悬窗、离开自动消失吗？」——L2 ② 把常驻敌人面板改成「关注目标 → 显示卡」，触发是点击移动后的距离判定（`checkSceneMonsterCollision`），不是悬停；卡 300px 宽带掉率列表，一靠近就挡住左下一大块，而且判定只在点击移动时跑、站着不动怪走开也不收。现在把**选中**和**显示**拆开：接近（`showAttackConfirmation` → `showEnemyInfo`）只亮地图关注环 + 攻击按钮并**预填**卡内容；卡由 `map.js::hoverEnemy`（`qmap.js` canvas `pointermove` → 新增 `_qmapPickEnemy`：client 坐标换到 `mapLayer` 本地坐标，和每帧记在 entry 上的命中盒比对，不走 PIXI 交互系统）/ `selectEnemy`（`pointerdown` 命中怪：钉住 + **不移动玩家**，触屏没有 hover 这是唯一入口）驱动，`unhoverEnemy` / `deselectEnemy`（点空白）收起；两个正交状态 `_enemyHover` / `_enemyPin`，卡上的怪 = 悬停 > 点选，玩家移动导致关注目标换了不会把鼠标下那只的卡换掉；`encounterEnemy` 开头 `clearEnemyInfo()`，进战斗卡收起。可以悬停**非关注目标**（地图远处的怪）。顺带 Q 版化这张卡（它是 L2 做的，不在 L3 面板清单里，漏了）：壳 `bg-paper border-2 border-ink rounded-q shadow-q` → `.q-card.q-card-pop`，徽章 `bg-yellow-500 text-black` / JS 拼的两套颜色 class → `.q-tag.q-tag-yellow / q-tag-purple`，裸 `text-accent` / `text-danger` / `text-gold-dark` → `text-primary-ink` / `text-rose-400` / `text-gold-ink`，⚔ emoji → FA `fa-fist-raised`，提示文案改成「鼠标移到怪身上 / 点一下怪查看」。日志行 `text-light/80` → `text-ink-soft`；删掉 `checkSceneMonsterCollision` 里每次点击都打的一行 `console.log`。Playwright 实机 27/27：默认日志 hidden + FAB 可见 + 卡 hidden；点 FAB 开 / 点面板内部不关 / 点外部关、刷新后展开态保持、关闭按钮；传送到怪旁 → 关注目标对 + 攻击按钮亮 + **卡 hidden** + 内容预填；真实 `mouse.move` 到怪 → 卡显示 / 不改关注 / 移开隐藏 / 按钮仍亮；点怪钉住且玩家坐标不变 / 移开不消失 / 点空白取消；远处精英也能悬停；进战斗卡收起；零页面报错。新增 `tests/regression/hudOverlayContract.test.js`（15 用例；反向验证旧源码 → 82 红跨三个文件）；`map.test.js` 关注目标组重写（hover / select 状态机 7 用例）、`qmap.test.js` +2（命中盒 + 三个 pointer 事件）。顺带修了契约测试切 CSS 的方式：页面注释里也有 `<style` 字样，裸 `lastIndexOf('<style')` 会切到注释上丢掉词汇表前半段（`storyOverlayContract` 侥幸通过）→ 按「行首 `<style>`」定位。46 文件 / 864 用例；lint 干净；smoke PASS。
- 📖 **UI Q 版化 L3 ⑬：剧情覆盖层 galgame 纸贴——全站最后一处旧壳清零**。`#story-overlay` 是整页 `bg-paper` 不透明（3D→2D 迁移时场景图 / 视频层已删，只剩一张纸），立绘被 `rounded-2xl shadow-2xl` 框成「照片」+ 金色光晕；文本框还是 `bg-dark-card/95 backdrop-blur-sm border-gold/30`（色阶翻转后深底变纸色，但半透明 + 金 30% 描边 + 模糊都是深色主题遗留）；章节标题 `text-gold opacity-80` 浮在纸上（~1.4:1，之前按「浮在场景图上」豁免——理由已不成立）；选项按钮 `story-engine.js` 用 `innerHTML` 拼样式串 `bg-white/5 hover:bg-gold/15 border-gold/30`。重排为 galgame 纸贴：**场景底** `.q-story-stage`（纸黄四层渐变 + 云斑 + `::after` 22vh 地面带，`z-index: -1` 落在流内子元素之下、`pointer-events: none` 不吃翻页；纯 CSS 无图片）；**立绘** `.q-story-portrait` 无框、`max-h-[64vh]`、`mask-image` 底部渐隐融入地面，去光晕；**章节横匾** `.q-story-title` 纸白胶囊 + 金褐描边 + 3px 硬阴影；**说话人名牌** `.q-story-speaker` 纸黄 + `::before` FA `message`（JS 仍只写 `textContent`）；**文本框** `#story-box.q-story-box` 纸白 + 墨描边 + 4px 硬阴影，`flex-col` 顶对齐（不再 `justify-center`——短句在 36vh 框里居中留一大块空），顺序固定 名牌 → 正文 → 选项 → 页码（`mt-auto` 钉底）；**选项** `.q-story-choice` 纸白按钮（hover 纸黄抬起 / 按下），`renderChoices` 改 `createElement + textContent`（旧版把剧情文案当 HTML 拼，顺手堵了注入面），`stopPropagation` 不变；**继续提示** `.q-story-hint` FA 角标上下浮动（替代 `animate-pulse`）。卡片规则 `.fixed.inset-0 > div:first-child` 加 `:not(#story-chapter-title)`，`#story-overlay` 只豁免 border / shadow / radius（旧 `background: transparent !important` 会抹掉场景底）。Playwright：p0 旁白 + 立绘（64vh、无圆角、mask 生效）、点画面 / 点文本框翻页 1→2、选项页 3 个 `.q-story-choice` computed 色全对 + hover 纸黄 + 提示隐藏、点选项 → `_pageMap` 跳转 + 记录选择 + flag、关闭 hidden；零页面报错。新增 `tests/regression/storyOverlayContract.test.js`（9 用例；反向验证旧 story-engine.js → 2 红 / 旧 index.html → 6 红）；`equipmentPromptsContract` 取消章节标题豁免。44 文件 / 836 用例；lint 干净；smoke PASS。
- 🎨 **UI Q 版化 L3 ⑫：品质色单一来源——白装改冷灰白系；掉率标签走 `.q-tag.q-rarity-*`**。白装品质色此前有三套不一致的定义：`equipment.js getEquipmentColor('white')` = `text-ink-soft #7A6560` / `border-line/40`（墨 40% 描边，在纸底上几乎看不出）；CSS `.quality-white #9C8C85`（暖灰，纸底 3:1）；L3 ⑧⑨ 定的 `.q-rarity-white / .q-pet-q0` = `#5F6B7A / #EEF1F4`。白装在暖纸底上和「墨字」没区别，五档并列时缺一档。统一为**冷灰白系**：字 `#5F6B7A`（纸底 5.3:1、冷白底 4.9:1）/ 描边 `#C9BAB2` / 底 `#EEF1F4`——靠「冷」和蓝 / 紫 / 金 / 彩的「彩」区分。`getEquipmentColor('white')` 三档改返回 `quality-white` / `border-quality-white` / `#C9BAB2`，`.quality-white` 色值同步；全站（背包格 / tooltip / 精炼 / 详情 / 装备槽 / 替换弹窗）都经这一个入口，改一处全生效。顺带：`map.js::_enemyDropRates` 给敌人悬停卡掉率标签每个品质各写一套内联 `bg-paper-3 text-ink / bg-spirit/20 text-spirit-dark / from-danger/30 …`（白 = 普通墨字胶囊）→ JS 只返回 `{ rarity, name, percent }`，外观走新增 `.q-tag.q-rarity-{name}`（字 `--qc` / 底 `--qb` / 描边 `--qc`；彩虹用 `padding-box + border-box` 双背景做渐变描边，保留胶囊圆角）。Playwright：背包五档描边色实测 `#C9BAB2 / #275DD8 / #8A32D7 / #BC8108`、白装 tooltip 名 `rgb(95,107,122)`、掉率五档标签 computed 色全对；零页面报错。新增 `tests/regression/rarityColorContract.test.js`（5 用例，含 WCAG 对比度计算；反向验证旧 equipment.js → 4 红 / 旧 map.js → 2 红 / 旧 index.html → 3 红）；`equipment.test.js` +3、`map.test.js` 契约同步。43 文件 / 827 用例；lint 干净；smoke PASS。
- 🗡️ **UI Q 版化 L3 ⑪：装备替换 / 潜力装备确认弹窗重排 + 抽出 `equipmentPrompts.js`；全站裸 `text-gold` 做文字色清零**。扫「裸 `text-gold`」（DEFAULT 亮金 `#F6B73C` 在纸底 ~1.7:1）时发现的最后两处文字色都在 `game.js::showEquipReplacePrompt / showEquipUpgradePrompt`——两个 ~90% 重复的方法各自拼深色壳（`bg-dark-card border-gold/40` + `text-gold` 标题 + 硬编码 `text-red-400 / text-green-400` 语义色 + 「⚔ 战力」emoji + 渐变按钮 `text-black`）。抽到 `equipmentPrompts.js`（130 行，UMD 同 UIManager）：`openReplace / openUpgrade` 共用 `_open(cfg)`，壳 `.q-card-pop` + `.q-inset` 对比卡 + `.q-tag-ink / -green` 标签 + `.q-btn(-gold)`，`data-action` 委托；装备名品质色仍来自 `equipmentSystem.getEquipmentColorClass`（数据）。`game.js` 8106 → 7966 行。**行为对齐两处**：点遮罩旧版没反应 → 放入背包；确认换装旧版不调 `updateUI`（HUD 战力不刷新）→ 立即刷新。顺带：属性明细 tooltip 壳 `bg-dark/95 backdrop-blur` → `.q-tip.q-tip-fixed`，数值行裸 `text-accent / text-spirit / text-gold` → `-ink` 档；剧情说话人 `text-gold/80` → `text-gold-ink`（章节标题浮在场景图上，保留亮金）。新增 CSS `.q-tip-fixed` `.q-msg-warn`。Playwright：替换确认 → 身上 = 新、旧进背包、HUD 战力 68 → 308；空槽占位卡 + 按钮「装备」；遮罩 → 放入背包；潜力弹窗 → 替换 OK；tooltip 纸白 + 0 裸 DEFAULT；低对比 0；零页面报错。新增 `tests/regression/equipmentPromptsContract.test.js`（8 用例；反向验证旧 game.js → 3 红 / 旧 index.html → 4 红 / 删面板文件 → 崩）。42 文件 / 819 用例；lint 干净；smoke PASS。
- ✅ **UI Q 版化 L3 ⑩：Q 版确认框 `showConfirmModal`，浏览器原生 `confirm()` 全站清零**。灵兽喂食 / 放生、丢弃装备、退出副本四处用的是浏览器原生 `confirm()`——系统灰色对话框，和 Q 版纸贴风格完全脱节，且 `\n` 文案、危险操作无视觉区分。新增 `game.showConfirmModal(title, message, { danger, confirmText, cancelText }) → Promise<boolean>`：复用 `#alert-modal` 壳 + 一个默认隐藏的「取消」按钮 `#cancel-alert-modal`；`danger` = 红色 `.q-btn-danger` 确认 + `q-alert-warning` 圆盘，否则青色 `.q-btn-primary` + `q-alert-info`；消息区 `whitespace-pre-line`；确定 → `true`，取消 / 点遮罩 → `false`，连点两次 → 上一个先按 `false` 结算（Promise 不悬挂）。调用方：`game.js` 丢弃装备 `if (!(await this.showConfirmModal('丢弃装备', …, { danger: true, confirmText: '丢弃' })))`；`dungeon.exitDungeonManually()` 改返回 Promise（取消 → `false` 且不消耗次数）；`petSystem._handleFeed / _handleRelease` 经 `_confirm()` helper（无宿主 UI 时 `Promise.resolve(true)` 放行，单测不卡）。顺带：`showAlertModal / showSelectionModal` 每次调用都重写 `.onclick` → `bindEvents` 里 `bindEvent` 一次（含遮罩点击）。Playwright 真实流程：放生 → 取消（灵兽还在）/ 遮罩（同）/ 确认（少 1 + 弹「成功」通知 + 按钮样式复位）；两次叠加 `['p1:false','p2:true']`；普通提示不露出取消按钮、关闭后无残留 `_confirmResolve`；丢弃装备取消 → 装备还在；进副本 → 退出取消（次数不变、仍在副本）/ 确认（退出、战斗关闭）。`commonModalsContract.test.js` +4 用例（反向验证旧 game.js → 3 红 / 旧 petSystem → 1 红）；`characterPanelContract` 白名单加 `cancel-alert-modal`。41 文件 / 811 用例；lint 干净；smoke PASS。
- 🐛 **修复（重要）：图鉴地图名漏 id**。`collectionSystem.getEnemyCategories()` 读 `this.game.metadata.mapNames`——但 `game-metadata.js` 里 `mapNames` 嵌在 `questTemplateConfig` 内（`mainQuest.js` 用的是 `config.mapNames`），顶层字段不存在 → 图鉴 UI 显示 `xianxia-mountain (0/30)` 而不是「仙侠山峰」。单测没抓到是因为 `TestHelper` 的 mock 把 `mapNames` 放在顶层（和真实结构不一致）。修：优先读 `questTemplateConfig.mapNames`（兼容顶层）；mock 改成同结构。TDD：先写 3 个用例（真实结构 / 两处都没有回落 mapId / 顶层兼容）→ 1 红 → 修 → 绿。
- 🐛 **修复（次要）：图鉴奖励文案与实际发放不一致**。UI 徽章 / `title` 硬编码「经验+2500，灵木+100」，`checkAndGrantEnemyRewards` 实际发「经验+2500，灵草+50，灵石+100」（v2.0 资源统一时改了逻辑没改 UI）。修：`CollectionSystem.ENEMY_REWARD` 常量作单一来源 + `describeEnemyReward()` 给 UI 和战斗日志共用；`collectionPanel` 不再硬编码资源名。
- 📖 **UI Q 版化 L3 ⑨：图鉴面板重排 + 抽出 `collectionPanel.js`**。壳 `bg-dark-card backdrop-blur` + `border-indigo-500/30` + `text-indigo-400` 标题 → 纸贴 + `.q-close`；整壳滚动溢出 186px → 只内容区滚动，`overflow: 0`。**说明面板**是常量 HTML 却由 JS 每次 render 重写（`from-indigo-900/30` 渐变 + `-300` 浅字）→ 搬到 HTML 静态 `<details class="q-collapse">` 默认折叠（52px；展开 170px），JS 不再写 `#collection-help`。**主 tab** 每次 render 整条重写 `className`（`bg-blue-600 text-white`）→ `.q-tab` + `classList.toggle('active')`。**子 tab** inline `onclick="game.renderCollection('enemy', N)"` + `bg-indigo-600 / bg-orange-600 text-white`、品质子 tab `bg-blue-600 … text-ink` 实底 → `.q-tab` + `data-realm` / `data-rarity`，`#collection-subtabs` 上一次 click 委托；品质选中态 `.q-tab.active.q-rarity-{name}`（CSS 变量）。**格子** `bg-green-900/30 text-green-400` / `text-ink-faint` → `.q-cg-cell`（纸黄淡墨 + 灰图标）/ `.q-cg-on`（淡绿 + 绿字）；敌人种类 emoji 👤/⭐/👑 → FA `fa-user / fa-star / fa-crown`；灵兽品质格内联 `style="color"` → `.q-pet-q{N}`。**奖励徽章**三处各写一份 → `_rewardBadge()` 一处（`.q-tag-green` 已领 / `-yellow` 可领 / `-ink` 未达成）。进度条 → `.q-progress` + `--w` + `.q-rarity-fill`。**渲染逻辑抽出 `collectionPanel.js`（235 行，UMD 同 UIManager）**：`renderCollection / renderEnemyCollection / renderEquipmentCollection / renderPetCollection` ~400 行从 `game.js` 移出（8453 → 8055 行），地图 / 副本两个重复分支合并为 `_enemyGroup`。新增 CSS：`.q-cg-*` `.q-rarity-*` `.q-collapse*`。Playwright：解锁 28 个敌人 → 地图名「仙侠山峰」、0 inline onclick、0 浅字、3 个主 tab 切换、境界 / 副本 / 品质子 tab 委托全通、说明折叠 52 → 170px；低对比 25 → 0；overflow 186 → 0；零页面报错。新增 `tests/regression/collectionPanelContract.test.js`（13 用例；反向验证旧 HTML → 4 红 / 旧 game.js → 3 红 / 删面板文件 → 崩）；`CollectionSystem.test.js` +5 用例。41 文件 / 807 用例；lint 干净；smoke PASS。
- 🐾 **UI Q 版化 L3 ⑧：灵兽面板重排**。壳 `bg-dark-card backdrop-blur` + `border-green-500/30` + `text-green-400` 标题 → 纸贴 + `.q-close`。**每张卡 inline `onclick="game.petSystem.showPetPreview(game.persistentState.player.pets.owned.find(p=>p.instanceId==='…'))"` + 出战 / 喂食 / 放生三个按钮各自 inline `onclick`** → `data-pet-id` + `data-action`，`#pet-management-content` 上一次 click 事件委托（按钮分发 active / rest / feed / release；点卡片其它区域 = 预览）。出战卡 `bg-green-900/40 border-green-500/50` + `text-green-400` 名字 → `.q-pet-card-active`（淡绿底 + 绿描边 + 绿底阴影）+ `.q-tag-green`「出战中」；预览选中 `ring-2 ring-green-400/60` → `.q-pet-card-selected`（`classList.toggle`）。品质徽章内联 `background:${color}22; color:${color}`（凡品 `#9ca3af` 灰在纸底上 2.5:1）→ `.q-pet-q{0..3}` 淡底 + 同色描边 + 深字；三色 700 实底按钮 → `.q-btn-sm`（出战 `-primary`、放生 `-danger`）；经验条内联 width + `bg-blue-500` → `.q-progress` + `--w`。预览舞台：旧版深青绿渐变（为深色 UI 设计）→ `.q-pet-preview` 淡青绿渐变 + 墨描边 + `.q-pet-preview-label` 白底胶囊——顺带修了标签相对 `#pet-management-content` 定位的旧 bug（JS 生成的容器没有 `relative`）。Playwright：造 2 只灵兽（出战仙品 + 凡品）→ 点「出战」切换 → 点卡片预览 → 点「休息」全通；0 inline onclick / 0 内联颜色 style / 0 渐变类名；低对比 1 → 0；overflow 0；零页面报错。新增 `tests/regression/petPanelContract.test.js`（9 用例）。40 文件 / 789 用例；lint 干净；smoke PASS。
- 🧰 **UI Q 版化 L3 ⑦：通用弹窗 + 充值 + 仙玉商店重排**。三个全系统共用的弹窗（`#alert-modal` / `#selection-modal` / `#equipment-obtain-modal`）旧壳是 `bg-dark border border-glass`（纸白但无描边 / 阴影）+ `text-light` / `text-accent`（2.0:1）标题 + `text-light/70` 描述 + 选项行 `bg-dark/50 border-glass/50` + 手写 `bg-accent` 按钮——和其它面板的纸贴风格完全脱节。统一：alert `.q-card` + `.q-alert.q-alert-{info|warning|error|success}` 语义圆盘（`showAlertModal` 不再每次重写整条 `fa fa-xxx text-accent text-2xl mr-3` className）；selection `.q-list-row.q-list-row-flex` + `.q-list-num` 序号圆盘；equipment-obtain `.q-card-pop` + `.q-inset` 装备卡。**充值**：壳 `bg-dark-card backdrop-blur` + `text-yellow-400` 标题 → 纸贴；状态条 `bg-yellow-900/20`（纸底上几乎透明）→ `.q-inset`；卡密输入 → `.q-input`（聚焦青环）；兑换按钮黄渐变黑字 → `.q-btn-gold`；**HTML 里的 inline `onclick="game.confirmRecharge()"` / `onkeydown` 改 `bindEvent`**；结果消息每次重写 `text-green-400 / text-red-400` className → `_setRechargeMessage()` 只切 `.q-msg-ok / .q-msg-err`；价目卡 `.q-card` + `.q-tag-purple`。**仙玉商店**：商品复用灵石商店的 `.q-shop-item` 同款（图标按 `type` / 宝箱品质语义色：紫 / 金 / 彩宝箱、突破石蓝、修为丹绿星、重铸橙、合成青、灵兽蛋蛋）；**买不起时 disabled + 「仙玉不足」**（旧版紫渐变 `text-white` 按钮点了才报错）；**inline `onclick="game.buyVIPItem(...)"` 改 `#vip-shop-items` 事件委托**；14 件商品整壳滚动溢出 256px → flex-col 只商品区滚动，`overflow: 0`；`buyVIPItem` 成功后 `renderVIPShopItems()` 刷新余额和按钮态。新增 CSS：`.q-alert*` `.q-list-row-flex` `.q-list-num` `.q-input` `.q-msg-ok/err` `.q-shop-icon-{box,purple,gold,rainbow,breakthrough,exp,reforge,fusion,pet}`。Playwright：alert 四种 type / selection 选项行 / 充值空码 + 假码两种错误消息 / 仙玉商店 14 件商品 0 渐变、真实买两次余额 100 → 20 全 disabled；低对比度 selection 4 → 0、充值 3 → 0、仙玉商店 56 → 0；`overflow` 256 → 0；零页面报错。新增 `tests/regression/commonModalsContract.test.js`（7 用例）+ `tests/regression/rechargePanelContract.test.js`（11 用例）。39 文件 / 780 用例；lint 干净；smoke PASS。
- 🏰 **UI Q 版化 L3 ⑥：副本面板重排（卡片 / 难度 / 通关界面）**。副本面板是全动态的——壳在 HTML，卡片 / 难度按钮 / 通关奖励全由 `game.js` 拼样式字符串：卡片 `from-slate-800 to-slate-900` 深蓝渐变 + `text-ink` 墨字标题（L1 翻转后深底上直接消失，截图里标题是一团黑）；难度按钮 `from-green-600 / from-yellow-600 / from-red-600` + `text-white`；扫荡紫渐变；通关界面 `text-yellow-400` 标题 + 四色 `-400` 奖励行 + 蓝渐变按钮。3 列网格放 4 张卡，第 4 张落单且溢出 130px。JS 还自己维护 `iconMap` / `colorMap` 两份映射——metadata 每个副本已经有 `icon` 字段，而且 `iron_mine` 被映射成 `fa-gem`，和灵石矿撞图标。重排后：卡片 `.q-dungeon-card` 纸贴 + `.q-dungeon-icon-${dungeon.type}` 语义圆盘，**图标直接用 `dungeon.icon`**；难度按钮 `.q-diff-{easy,medium,hard}`「淡底 + 语义深字」（绿 / 金褐 / 红）+ 右次数 + 下解锁要求，**锁定 / 次数用完统一 `.q-diff-locked`**（旧版 `opacity-50 cursor-not-allowed` 和 `disabled` 各写一遍）；扫荡 `.q-sweep`；网格 3 列 → **2 列**（2×2）；关闭按钮从 inline `onclick="document.getElementById(...).classList.add('hidden')"` 改 `bindEvent`；**点「挑战」先 `hideDungeonList()`**（旧版列表不关，留在战斗壳后面）；通关界面 `.q-card-pop` + `text-gold-ink` 标题 + `.q-tag-*` 奖励 + `.q-btn-primary`。`.dungeon-btn` / `.sweep-btn` 委托钩子保留。Playwright：4 张卡 / 4 个语义图标 / 0 渐变；VIP1 + 已通关 → 扫荡按钮出现；真实点挑战 → 列表关闭 + 战斗打开 + 进入副本；通关界面 3 个奖励 tag → 返回重新打开列表；`overflow` 130 → 0；低对比度 44 → 0；零页面报错。新增 `tests/regression/dungeonPanelContract.test.js`（14 用例；旧 HTML → 5 红、旧 JS → 7 红）。37 文件 / 762 用例；lint 干净；smoke PASS。
- 🏪 **UI Q 版化 L3 ⑤：商店面板重排（商品从 metadata 渲染）**。旧商店是 7 张写死在 HTML 里的商品卡——名称 / 描述 / 价格是 `metadata.shop.items` 的**手抄副本，已经漂移**（HTML 写「恢复50%灵力」，metadata 是「恢复满灵力」；「持续30秒」整个漏掉）；图标是 `Images/*-potion.jpg`「黑底 + 发光 + 水印」写实图，48px 圆裁后就是一个黑点；7 个购买按钮各自 `bindEvent('#buy-xxx')`。重排后：**`game.renderShop()` 从 metadata 渲染商品**（单一数据源，以后加商品只改 metadata），图标 `.q-shop-icon` 纸黄圆盘 + FA 按 `effect` 语义映射（heal `fa-heart-pulse` 红 / energy `fa-bolt` 紫 / attack `fa-fire` 橙 / defense `fa-shield-halved` 金 / speed `fa-wind` 青 / luck `fa-clover` 绿 / 装备箱 `fa-box-open` 墨），价格 `.q-shop-price` 金底胶囊；**购买改事件委托**（`#shop-items` 上一次 click，按钮 `data-item-id`），删掉 7 个 `bindEvent`；**买不起时按钮 disabled + 红字「灵石不足」**（旧版只在点了之后 `addBattleLog` 报错），`buyShopItem` 成功后 `renderShop()` 刷新余额和按钮态。外壳 `bg-dark-card backdrop-blur` + `text-light/60` 关闭 → 纸贴 + `.q-close` + 余额条。Playwright：7 件商品 / 7 个 FA 图标 / 0 图片；真实点击两次购买余额 100 → 20、7 个按钮全部转 disabled；零页面报错；低对比度 4 → 0。新增 `tests/regression/shopPanelContract.test.js`（11 用例；旧 HTML → 5 红、旧 JS → 7 红）。36 文件 / 748 用例；lint 干净；smoke PASS。
- 📜 **UI Q 版化 L3 ④：任务面板重排（5 tab + 每日任务 + 4 个附属弹窗）**。任务面板是「主线 / 剧情回顾 / 外传 / 人物关系 / 每日任务」五合一（每日任务不是独立面板，dock 的每日按钮只是切 tab）。外壳 `bg-dark-card` + `text-gold` 标题 + `text-light/60` 关闭按钮 → 纸贴 `.q-card` 风格 + 5 个 `.q-tab` 胶囊。**tab 切换统一走 `game.switchQuestTab(id)`**（从 `bindEvents` 局部闭包提升为方法，只 `toggle('active' / 'hidden')`）——旧实现有两套各写各的样式：`game.js` toggle `text-gold border-gold`，`dailyQuest.showDailyQuestPanel` toggle `text-spiritStones border-spiritStones`。**修 bug**：`spiritStones` 是资源名不是颜色 token，这些 class 静默无效（每日 tab 永远不高亮）；而且它只处理 3 个 tab，漏了外传 / 人物关系——从每日切到外传再回来时两个 tab 同时「选中」。内容区四个渲染源（`mainQuest.js` / `dailyQuest.js` / `affinitySystem.js`）里的样式字符串全部换成 `.q-*` 词汇：任务卡 `.q-card`、说明框 `.q-inset`、目标勾选 `.q-check(-done)`、进度条 `.q-progress` + CSS 变量 `--w`（不再内联 `width`）、奖励 `.q-tag-blue/yellow/purple/orange`、列表行 `.q-list-row(-locked)`、按钮 `.q-btn(-gold/-primary/-sm)`；清掉 15 处 `bg-/text-/border-spiritStones` 假 class、`border-white/10` `bg-white/20` 等纸底上不可见的 class、紫粉渐变 `from-purple-600 to-pink-500 text-white` 速通按钮。好感度等级色 `getTier()` 从返回 Tailwind class 改为 `.q-aff-N`。四个附属弹窗一并纸贴：`#daily-reward-popup`（旧 `from-green-900`）、`#instant-complete-modal`（旧 `from-purple-900 to-pink-900`）、`#quest-complete-popup`（旧 `from-amber-900`）、`#breakthrough-notification`（旧 `from-purple-900 to-indigo-900`）——都是深色渐变底 + 墨字（L1 翻转后不可读）；奖励行 JS 也改 `.q-tag-*`。新增 CSS：`.q-progress*` `.q-check*` `.q-list-row*` `.q-card-pop` `.q-aff-*` `.q-tag-orange/ink`。Playwright：5 个 tab 切换 active/visible 一一对应、零页面报错、`overflow: 0`；低对比度 10 → 0。新增 `tests/regression/questPanelContract.test.js`（18 用例；旧 HTML → 7 红、旧 JS → 12 红）。35 文件 / 737 用例；lint 干净；smoke PASS。
- ✨ **UI Q 版化 L3 ③：技能树面板重排 + Font Awesome 图标契约**。技能树是全动态面板（境界 tab / 节点 / 详情全由 `game.js` 拼字符串），而且节点用的是旧素材 `Images/skill-N.jpg`——「黑底 + 金光」的写实 3D 图标（右上角还有水印），放在纸白面板上就是一个黑方块；背景 `skill-tree.jpg` 1.5MB 同样黑底。**设计决定：没有 Q 版技能图素材，节点改纸贴圆盘 + 类型图标**——`.q-skill-disc`（白底 3px 墨描边 + 硬阴影）+ Font Awesome（攻击 `fa-khanda` 红 / 防御 `fa-shield-halved` 金 / 恢复 `fa-heart` 绿 / 特殊 `fa-star` 紫）+ 名字 + 青底等级胶囊；三态：已解锁 / 锁定（纸黄底淡墨锁）/ 可升级（金环 + 浮动 ↑ 角标）；画板淡墨点阵纸面 + 中心金色太极 + 四向虚线连线（百分比定位，和节点位置一致）。33 张技能图 + 背景图全部不再引用。境界 tab 选中态从 JS toggle `border-purple text-purple` ↔ `text-light/50` 改为只切 `.active`（`.q-tab` 复用）。详情面板：属性标签 `bg-red/20 text-red-200` → `.q-tag-*`（淡色底 + 语义深字）；升级按钮旧 JS 每次 `showSkillDetail` 重写 className 为紫渐变 / `bg-dark/50` 两套字符串，且 `textContent = '升级'` 把按钮里的 `<i>` 图标抹掉（第一次点击后图标消失）→ `.q-btn` + `innerHTML` 文案图标一起写；新增类型图标 `#skill-detail-icon`。新增 token `spirit-ink #5B4BC4`；**修正**：`primary-ink` / `accent-ink` 原 `#1B8C87` 我上次算的 4.6:1 是错的，白底只有 4.1 / 纸黄 3.7 → 加深到 `#15736E`（白 5.7 / 纸黄 5.1）。**顺手发现并修**：`fa-sword`（攻击图标 + 角色面板武器槽 + 背包 tab + `game-metadata` 槽位配置）、`fa-backpack`（背包标题）都是 **Pro 图标，本地 `lib/font-awesome` 是 Free 版**——写上去不报错不 404，只是静默空白（截图里攻击圆盘是空的才发现）。新增 `tests/regression/fontAwesomeIcons.test.js` 扫描 `index.html` + 全部源码 JS 的 `fa-*`，对照本地 `all.min.css`；它又抓出 `game-metadata.js` 敌人表里 `fa-bat` / `fa-wolf-pack` / `fa-tree-alt` 三个（没消费方，一并改成 `fa-crow` / `fa-dog` / `fa-tree`）。Playwright：零页面报错、`imgs=[]`（无图片引用）、`overflow: 0`；低对比度 9 → 0（剩下 4 条是点阵背景被探测脚本误标为 gradient）。新增 `tests/regression/skillTreePanelContract.test.js`（10 用例；旧 HTML → 4 红、旧 JS → 4 红）。34 文件 / 719 用例；lint 干净；smoke PASS。
- 🎒 **UI Q 版化 L3 ②：背包面板重排**。背包是用户最常开的面板（普查 12 处低对比度），问题不只是颜色：① **tab 选中态由 JS 直接 toggle 五六个 Tailwind class**（`bg-gradient-to-r from-primary/20 to-accent/10 text-primary border-primary/30` ↔ `text-light/60`，两个主 Tab + 九个类型 Tab 共四处重复）→ JS 只切 `.active`，外观由 `.q-tab / .q-tab.active` 一处定义（纸白页签 / 选中青底墨字）；② 物品格 / 物品 tooltip / 合成槽的样式全是 `game.js` 里拼的字符串（`bg-dark/30 border-dark/50`、`text-[8px]` 品质色名字、`bg-dark/90 border-accent/50` 浮层、拖入高亮 `border-accent`）→ 改为 `.q-item`（品质描边 class 仍由 JS 按品质加，名字 10px 墨色）/ `.q-tip` / `.q-craft-slot(.drag-over)` / `.q-craft-item`，JS 只写内容和 `data-*`；③ 标题栏渐变 + `blur-3xl` 玻璃光斑、分解弹窗 `bg-paper-2 text-white`（纸黄底白字 1.1:1）全部去掉。**删死 UI**：旧 `#item-details`（物品详情 + 使用/分解/丢弃/取消四个按钮）从未被任何 JS 引用、一直 `hidden`——左键点击装备格的真实交互是弹操作菜单 `#context-menu`，底部加了一行操作提示说明。**修 bug**：操作菜单先量 `offsetWidth` 再 `remove('hidden')`，`display:none` 时尺寸为 0 → 边界检查永远通过，靠视口右侧 / 底部时菜单被裁到屏幕外；改为先显示再量（TDD：契约测试先红后绿）。右键菜单改 `.q-card` + `.q-menu-item` 纸贴。Playwright 实测：菜单弹在格子旁（不再 (0,0)）、tab 切换 `active` 转移 + 类型筛选生效、点空白关菜单、tooltip 跟随鼠标；低对比度 12 → 1（只剩 `/` 分隔符允许淡）；零页面报错。新增 `tests/regression/inventoryPanelContract.test.js`（10 用例；旧 HTML → 5 红、旧 JS → 3 红）。32 文件 / 706 用例；lint 干净；smoke PASS。顺手发现（记 TODO）：`selection-modal`（通用选择弹窗）的选项仍是 `bg-dark/50 border-glass/50` 旧字符串；消耗品默认图 `Images/potion-default.jpg` 不存在（404）。
- 🎨 **UI Q 版化 L3 ①：面板内部共享件 + 角色面板重排**。L1 只统一了外壳和调色板，面板内部还是 3D 时代的三列 + 半透明渐变 + 彩色描边。先用 Playwright 对六个面板做了「纸底上文字对比度」普查（WCAG，< 4.5:1 列出）：**全文件共 63 处，共性问题是 `gold`（#F6B73C）直接当字色只有 1.8:1、`accent` / `primary` 2–2.5:1、`text-light/50–60` 2.5:1**。本提交做三件事：① **调色板** `gold / primary / accent / spirit` 改对象形式 `{ DEFAULT, ink }`（Play CDN 实测：`bg-gold` `border-gold/50` `from-gold-dark to-gold` 等旧 class 全部不变），新增 `gold-ink #8A5A0B`（5.5:1）、`primary-ink` / `accent-ink #1B8C87`（4.6:1）——规则：做字色一律 `-ink`，DEFAULT 只做底色 / 图标 / 描边；② **共享件** `.q-card / .q-inset / .q-h3 / .q-close / .q-btn(-gold/-primary) / .q-stat / .q-power / .q-slot`（纸白卡 / 凹陷纸层 / 墨描边硬阴影按钮 / 属性格 / 装备槽），后续面板直接复用；③ **角色面板**三列 → 左右两列（左 280px 立绘相框 + 境界 + 操作 + 资源，右属性 4 列 + 装备栏 8 格一行 + 精炼横向），1280×800 下全部内容一屏可见（旧版装备栏被 `max-h-[90vh]` 截断要滚动）；立绘底部 `from-dark/90` 渐变在 L1 的 `dark = 纸底` 语义下实际是**白雾**，境界金字压在上面几乎看不见 → 境界信息移到相框下方纸条；总战力金底墨字；装备槽带中文标签 + 选中金环（`box-shadow`，因为描边色被 `equipment.updateSingleEquipmentSlot` 内联写入 class 盖不住——旧版 `border-gold` 选中态其实一直是坏的）；空槽描边从硬编码旧蓝改为墨色淡描边。**顺手修**：`game.js::initTooltips`（L1 之前就有的 JS tooltip）和 L1 的 CSS `[data-tooltip]::after` **叠成双重提示**（hover dock 按钮同时出现纸白和深灰两个）→ `initTooltips` 退化为只清历史残留（−70 行），CSS 是唯一出口（动态创建的按钮本来也只有 CSS 那层）。新增 `tests/game/game.test.js`（initTooltips 契约，反向验证旧实现 → 红）和 `tests/regression/characterPanelContract.test.js`（HTML ↔ JS id 契约：JS 查找的 `*-modal` id 必须在面板里且唯一——删掉 `tenacity-modal` 一个 id 立刻红；Q 版词汇契约：无 `from-dark/`、无裸 `text-gold`、`-ink` 调色板存在）。31 文件 / 696 用例；lint 干净；smoke PASS；Playwright 六面板零报错、角色面板 `overflow: 0`、tooltip 单一。已知遗留（后续 L3 面板逐个处理）：其余面板低对比度计数 背包 12 / 技能树 9 / 主线 10 / 商店 4；`bindCustomTooltip` 的属性说明浮层已是纸底（L1 翻转）无需改。
- 🔔 **UI Q 版化 L2 ④：关键事件纸贴（`src/ui/Toast.js`）**。L2 ① 把战斗日志默认收起后，升级 / 掉落 / 突破这些反馈没有出口了 —— 新增独立模块订阅 `eventManager` 上**已有**的 6 个业务事件（`player:levelup` / `player:breakthrough` / `equipment:drop` / `skill:upgrade` / `dungeon:complete` / `recharge:success`，业务代码零改动），顶部居中弹纸贴（`#toast-layer`，纸白胶囊 + 圆形色调图标圈，弹性滑入、停留 2.6s、上飘淡出；最多 3 条同屏；掉落按装备品质描边）。文案把 id 翻译成名字（境界 / 阶段从 `metadata.realmConfig`、副本从 `resourceDungeons`、技能树从 `realmSkills`），取不到就退化不抛。战斗逐击事件（`battle:damage` / `attack` / `skill`）**不在白名单**（会刷屏）；`quest:complete` 也不弹 —— 主线完成已有带奖励明细的专属弹窗，再弹 toast 是重复提示。`UIManager.init` 挂载 / `destroy` 销毁；DOM / 计时器可注入。踩坑：`EventManager` 回调收到的是包装后的 `event`（payload 在 `event.data`）；浏览器 `setTimeout` 裸存成属性再 `this.setTimeout()` 会 `Illegal invocation`（单元测试注入了假时钟没抓到，浏览器实测才发现 → 已补哨兵用例）。顺手发现未处理：`#breakthrough-notification`（「可以突破了，请去角色面板」的引导提示）仍是旧深紫玻璃底 + 墨字，记入 L3。
- 🎨 **UI Q 版化 L2 ②：敌人关注目标（头顶名字牌 + 悬停卡 + dock 攻击按钮）**。删除常驻的左下「敌人信息面板」`#enemy-info-panel` 和它里面的 `#confirm-attack-btn`；`qmap.js` 给地图上每只怪画**头顶名字牌**「名字 Lv.N」（`PIXI.Text`，资源圆体 15px + 墨色描边；BOSS 金 / 精英浅黄 / 普通白；原注释「不画名字牌，靠近看左下面板」的理由随面板一起失效）。玩家感知范围内最近的一只成为**关注目标**（`map.js::checkSceneMonsterCollision` 判定）：名字牌放大 1.18× 不透明、其余 0.78 透明；脚下金色双环（墨色垫底、半径脉动、透视压扁）。左下**悬停卡** `#enemy-hover-card`（默认 `hidden`）显示关注目标：头像圈按敌我战力比着色（弱绿 / 相当黄 / 强红；精英黄、BOSS 紫）+ 精英 / BOSS 徽章 + 属性 + 战力 + 掉率胶囊 + 「点右下角攻击按钮进入战斗」提示。**dock 攻击按钮 `#dock-attack-btn` 直接绑 `onclick → encounterEnemy`**（删除 `game.js::bindDockAttackButton` 的 MutationObserver + `Object.defineProperty` 镜像 hack），感知范围内即亮（`.attack-ready-off` 禁用态：半透明 + 去饱和 + `not-allowed`；`aria-disabled` 同步）；`clearEnemyInfo` 解绑并禁用。`battle2d.js` / `dungeon.js` / `restoreMapScene` 三处面板显隐删除；`checkSceneMonsterCollision` 里冗余的「碰撞内再 `remove('hidden')`」分支和死变量 `enemyInCollision` 删除（按钮在感知范围就亮，语义与旧 `showEnemyInfo` 一致）。掉率算法抽成 `_enemyDropRates()`（纯函数，逻辑不变）。顺手修正：旧 `showEnemyInfo` 对 `#enemy-elite-badge` / `#enemy-info-panel` 未判空（DOM 一删就抛）。
- 🎨 **UI Q 版化 L2 ①：主界面重排为手游式布局**。顶栏两行（资源 + 11 个彩色按钮）→ **44px 单行状态条**：头像▾ / 名字 / 境界徽章 / VIP ｜ 血条 + 灵力条 ｜ 资源胶囊 ｜ 战力；人物详情 / 退出登录 / 注销账号收进**头像下拉菜单**（`#avatar-menu`）。11 个功能入口 → **72px 底部 Q 版 dock**（`#hud-dock`，统一纸白贴纸 + 2px 墨描边 + 3px 硬阴影，图标语义色，主线 / 每日红点角标）+「自动」开关按钮（开启时绿底 ⏸）+ 圆形攻击按钮（镜像 `#confirm-attack-btn`）。地图 `#game-area-container` 改为 `fixed; top: var(--hud-top); bottom: var(--hud-dock)` 铺满中间（旧硬编码 `top: 80px` 删除，nav 高度只在两个 CSS 变量里；PixiJS `resizeTo` 自动跟随）。战斗日志**默认收起**只显示最后一条，点标题栏 / +− 展开。右上 HUD 按钮改 `.hud-icon-btn`（纸白 + 墨描边）。所有旧 id 保留，事件绑定零改动。
- ⚔️ **战斗弹窗全屏简化**：去掉白色卡片外壳 + 标题栏 + 底部技能条，PixiJS 画布铺满整个视口（地图底图即背景，压暗层 0.42 → 0.18）；左上角不再显示地图名和关闭按钮；**技能栏（攻击 + 4 技能）浮在右下角**；新增**逃跑按钮**（`#flee-btn`，消耗 10 灵力 `EndlessCultivationGame.FLEE_ENERGY_COST`，灵力不足 / 副本中禁用；普通战斗敌人留在地图上）。左下角不再显示宠物血条（`.battle-hidden`）。浮动 UI 移出 `#battle-scene-container`（`closeBattleModal` 会清空它的子节点）。
- 🧪 `scripts/smoke-browser.mjs` 回合判据从 `innerText` 改为按 `<p>` 子元素取 `textContent`：日志面板默认收起后 `hidden` 元素的 `innerText` 为空串，导致 smoke 误判「敌人未行动」。
- 🎨 **UI Q 版化 L1：Token 层（「暖纸卷轴」v2.0）**。地图 / 战斗场景已是 Q 版，UI 从深色玻璃拟态改为与立绘同语言的暖纸风。`index.html` + `login.html` 的 `tailwind.config` 重写为单一来源色板：纸底 `paper/2/3`、墨色 `ink/soft/faint`、`line`、主色青 `primary/secondary/accent`、`gold/gold-dark`、`spirit`、`life`、`danger`；旧名 `dark`→纸底、`dark-card`→纯白、`light`→墨色（209+24+85 处旧 class 自动翻转）。新增 `rounded-q/q-lg`、`shadow-q-sm/q/q-lg/q-hover`（贴纸硬阴影）。**Tailwind 调色板 200/300/400 档重定向为同色相 700/650/600 深度**（Play CDN `extend.colors` 为深合并，已验证单档覆盖不影响 500+），一次性解决约 180 处 `text-*-400` 浅字在暖纸上不可读的问题；`gray` 整族换暖棕灰。
- 🔤 **本地中文圆体**：资源圆体 Resource Han Rounded CN（SIL OFL）子集 woff2（Regular 400 / Bold 700，各 ≈ 0.7MB）放 `lib/fonts/`，`@font-face` + `preload`，`font-display: swap`；字体栈 `'Resource Han Rounded CN','PingFang SC','Microsoft YaHei',…`。子集 = 源码全部字符 + 标点/符号 + GB2312 一级字兜底，生成方法见 `development.md`「字体」。
- 🧹 **源码级文字可读性迁移**（脚本一次性，按 class 属性 / 字符串字面量内的底色语义判断）：`text-white` 134 处 → `text-ink/soft/faint`（饱和底上的 34 处保留白字；`bg-accent`/`success`/`gold`/`from-yellow-*` 浅底改墨字）；`hover:text-white` 21 → `hover:text-ink`；`bg-black/70~80` 弹窗遮罩 21 → `bg-ink/40`，HUD 浮层 `bg-black/30~60` 51 → `bg-paper/80~95`，战斗弹窗实底 / 剧情覆盖层 → `bg-paper`；`bg-gray-700` / `hover:bg-gray-600` 次级按钮与轨道 → `paper-3` / `ink/10`，`from-gray-600 to-gray-500` 取消类按钮 → `paper-2` + 墨描边，`text-gray-*` → 墨色层级；`bg-white/5~20` → `paper-2/3`，`border-white/*` → `line/20`。tooltip 改纸白 + 墨描边 + 硬阴影；`.quality-*` 独立类与 `getEquipmentColor` 的 hex 同步为暖纸可读版；`UIManager` 敌人卡片深底 → 类型淡 tint（`*-100`）；nav 旧硬编码 `via-[#1a1a2e]` 渐变 → 纸底。
- `login.html` 从独立旧蓝色主题同步为同一套 Q 版 token（青色登录按钮墨字、紫色注册按钮白字、硬阴影卡片、暖纸渐变底）。
- 🧪 **修复 `scripts/smoke-browser.mjs` 过时句柄**（`6326412` 把 `this.battle3D` 改名为 `this.battleScene` 时漏改）：9 处 `game.battle3D` → `game.battleScene`，否则 `waitForFunction` 永远超时、smoke 一直 FAIL。修复后 12 回合 / 护盾吸收 + 破碎分支全覆盖 PASS，且确认字体走本站无外网请求。

### 文档
- 📚 `docs/ui/design.md` v2.0：配色方案与设计语言（色板表 / 色阶翻转 / 形状语言 / 字体 / 迁移规则表），旧配色留作对照；`development.md` 新增「字体：圆体子集如何生成 / 更新」与 `lib/fonts/`。

### 文档（2026-12 早期）
- 📚 **文档归并（40 → 20 份）**：删除 `docs/refactor/` 全部 13 份过程性报告、`docs/guides/next-steps.md`（Babylon 规划）、`docs/architectures/`、`docs/designs/resource-system-redesign.md`、`systems/skill-table.md`（手抄的 imageId 表）、`wuzhe-equipment-list.md`（240 件装备名枚举）、`assets/audio/USAGE_GUIDE.md`（与 audio-system.md 重复）；`dungeon-system.md` + `dungeon-system-v2.md` + `dungeon-difficulty.md` → [`systems/dungeon.md`](docs/systems/dungeon.md)（按代码现状重写，含第 4 个副本「悟道秘境」）；`EVENT_MANAGER_USAGE.md` + `EVENT_MANAGER_DESIGN.md` + `EVENT_DRIVEN_UPDATES.md` + `UI_UPDATE_REFACTOR_PROGRESS.md` → [`guides/event-system.md`](docs/guides/event-system.md)（含真实事件表与死监听清单）；`character-system.md` + `ai-art-prompts.md` → [`art.md`](docs/art.md)；`vip-system.md` 重写为现行一次性卡密机制；新增 [`guides/combat-architecture.md`](docs/guides/combat-architecture.md)（替代 10 份互相矛盾的迁移报告）；`map-system.md` 新增「2D 卷轴呈现层」一节并删掉三段「原设计（已废弃）」；`security.md` 411 → ~130 行（删方案对比与已修复问题）；`main-story.md` 按现状重写（110 个场景、7 种任务模板、存档结构）；`balance.md` 删掉 1000 行已落地的分析报告；`TESTING.md` 按真实目录重写；`README.md` / `index.md` / `TODO.md` / `development.md` / `contributing.md` / `ui/design.md` 同步。修正 9 处死链。
- 新增 `docs/开发流程.md`（从「最后防线」项目适配：六步法、SOLID 检查、≤250/300 行体量、文档同步硬要求、禁忌清单、严重/重要/次要分级）。

### 修复
- 🧭 **`CombatEngine.js` 删掉永远走不到的 `ProgressionCurve` 分支（次要）** —— 文件顶部的 IIFE 在加载时取 `window.Progression`，但 `index.html` 里 `src/core/Progression.js`（L1958）排在 `CombatEngine.js`（L1955）之后 → 浏览器里它永远是 `null`、`rollCritDamage` / `rollBreakthroughDrop` 永远走内联回退分支；vitest（node）下却走 `require` 分支拿真 `Progression`——同一函数两套路径，测试跑的不是浏览器跑的那条。删掉 IIFE + 两处三元，只保留内联实现（即浏览器实际执行的代码，行为字节级不变）；`CombatEngine.js` 不再依赖任何脚本的加载顺序，`index.html` 不动。守卫：`tests/combat/CombatEngine.test.js` 源码级断言（不得出现 `ProgressionCurve` / `require(`）；`tests/core/Progression.test.js` 新增逐点对照（4 个境界 × 4 组配置，`rand=0` 取下限 / `rand→1` 取上限，内联结果 = `Progression.breakthroughAmountRange`），反向验证：去掉境界加成 → 2 红。
- 🧪 **`battle2d.test.js` 按同名规则拆成三个文件（26 → 28 个文件，651 → 653 用例）** —— 原文件把 `battle2d.js` / `battle2d-fx.js` / `battle2d-ui.js` 三个源码的用例放一起（1183 行）。拆成 `tests/combat/battle2d.test.js`（场景生命周期 / 动画时序 / 血条 / 多敌人 / 氛围层 / 3D 残留契约）、`battle2d-fx.test.js`（特效 / 抖屏 / 闪光）、`battle2d-ui.test.js`（飘字 / tooltip / 技能按钮 / `PetPreview2D`）；两条放错块的用例归位（「防御护盾」被测是 `battle2d.js::createDefenseEffect`、「灵宠血条颜色」被测是 `battle2d.js` 的血条 → 都回 `battle2d.test.js`）。49 条用例一条不少。共享 fixture（记录式假 PIXI / 沙箱 / `mkGame` / `seedArt` / `setupScene`）抽到 `tests/utils/loadBattle2d.js`，`loadRealGame.js` 里指向旧位置的注释同步。
  - **拆的时候暴露一个真实依赖**：`battle2d.js::createBattleScene` 会调 `battle2d-ui.js` 的 `_b2dBuildSkillButtons` / `showBattleTooltip` / `hideBattleTooltip`，而 fx / ui 又用 `battle2d.js` 建的 `window.B2D`——三个文件互相依赖、没有一个是自足的（原测试一直三件一起加载，所以没发现）。沙箱 fixture 照 `index.html` 三件一起加载，这一点写进 `loadBattle2d.js` 头部和 `docs/TESTING.md`。
  - 反向验证：清空 `createAttackEffect` 函数体 → `battle2d-fx.test.js` 1 红；禁用 `battle:energy` 的 emit → `battle2d-ui.test.js` 1 红；还原 → 全绿。
- 🧮 **装备属性公式 4 份手抄 → 1 个入口（严重）** —— 掉落生成（`equipment.js::generateEquipment`）、刷新（`previewRefreshStats`）、仙玉商店重铸（`jadeShop.js::reforgeEquipment`）、合成（`game.js`）各写一份属性公式，刷新 / 重铸那份把百分比属性也按 `base × level × multiplier` 算：真实数据 gold 武器 lv10 暴击率生成 0.112（11.2%），刷新一次变 **1.60（160%）**、critDamage 22 → **320**；旧合成路径暴击率直接写 **10（1000%）**。现在只有 `EquipmentSystem.calculateStatsFromTemplate(template, statNames, level, rarity, varianceFn?)`：整数 `max(1, floor(base × level × multiplier × variance))`、百分比（`EquipmentSystem.PERCENTAGE_STATS`）`round3(base × pctMultiplier × pctFactor[realm] × variance)` 不乘 level；四条路径全部经由它。合成专属的两条历史规则（「鞋类攻防 ×1.5」「智力类下限 = 等级」，掉落 / 刷新 / 重铸都不知道）删除——合成产物 = 同模板 / 等级 / 品质的掉落物。`tests/equipment/equipment.test.js` 锁定「四条路径同模板同等级同品质 → 同一组属性」。
- 🃏 **有偏洗牌 ×4（重要）** —— `arr.sort(() => Math.random() - 0.5)` 不是均匀洗牌（6 个元素时首元素落第 0 位的概率 28.6%、第二个只有 10.9%，期望各 16.7%）：装备属性挑选（挑哪 `statCount` 条）`equipment.js` ×2、仙玉商店重铸、每日任务抽取（`questsPerDay = 3`，排在前面的模板出现频率偏高）。统一 `CombatEngine.shuffle(arr)`（静态，均匀 Fisher–Yates，走 `rand()`）；`EquipmentSystem.shuffle` 委托给它。`tests/equipment/equipment.test.js` 用种子化 PRNG 跑 6000 次锁定「每个属性入选率偏差 < 2%」。
- 💎 **仙玉商店买装备箱不再吞仙玉（重要）** —— `jadeShop.js::buyItem('equipment_box')` 先扣仙玉再生成装备；生成失败（模板表空 / 境界数据坏）时 `return` 失败、仙玉已扣。新增只读守卫 `checkEquipmentBoxReady()`（有 equipmentSystem、模板非空、`realm.currentRealm` 是数字），`buyItem` 在扣款前调用；与重铸同一规则：校验失败不得吞已付资源。`tests/shop/jadeShop.test.js`。
- 🧾 **ConfigValidator 新增装备表规则（重要）** —— 规则 9：模板 `type` 唯一且非空、`baseStats` 非空且值有限、`nameSuffixes` 必须是二维数组且维度 = 境界数、每个内层数组非空、`equipmentPrefixesByRealm[i]` 非空、品质 `name` 唯一 / `statCount` 正整数 / `multiplier` 与 `pctMultiplier` 为正、`dropRates.*.*` 引用的品质必须存在、`equipmentSlotConfig` 的槽位必须有模板。此前模板后缀维度配错只在玩家点刷新时 `undefined[0]`。`tests/core/ConfigValidator.test.js` 两条用例证明「校验器拒绝 ⇔ 真实 `EquipmentSystem` 运行时抛错」。
- 🗑️ **`game.js` 删 106 行死代码** —— `craftEquipment`（无任何调用者）+ 只被它调用的 `checkCraftSuccess`（第二份、数值不同的合成成功率表：白 100 / 紫 60 / 金 30 vs 活路径 `performCraft` 的 90 / 70 / 60）+ 重复定义的 `getNextRarity`。`performCraft` 的成功率表 / 合成石 +20% / 成功失败产物现在由 `tests/game.test.js` 用 `rand()` 边界值锁住（白 90 / 蓝 80 / 紫 70 / 金 60）。
- 🎲 **装备 / 任务 / 商店随机源统一到 `CombatEngine.rand()`（次要）** —— `equipment.js` 11 处、`jadeShop.js`（装备箱品质）、`game.js`（合成掷骰、随机装备箱）、`dailyQuest.js` 的 `Math.random()` 全部改为 `CombatEngine.rand()`；装备生成现在可种子化回放（`CombatEngine.rng = seeded` → 同 seed 同产物）。`tests/equipment/equipment.test.js` / `tests/shop/jadeShop.test.js` / `tests/game.test.js` 锁定 `Math.random` 调用 0 次。遗留：`dailyQuest.js` 的 `visit_map` 目标取地图名、`map.js` / `dungeon.js` 怪物属性生成（TODO）。
- 💾 **存档 `saves/萌萌.json` 14 条坏属性修正** —— 全部是 rainbow lv1 装备上的旧刷新公式产物（暴击率 1.6 这类）；按 `base × pctMultiplier × pctFactor` 重算，直接改文件（用户决策：不加迁移代码），备份 `萌萌.json.bak-20261216`。其它存档（亮亮 / 贝贝 / smoketest_p0）扫描干净。
- 🧪 **测试文件按「同名规则」重整 + 7 个假阳性事件测试删除** —— 新规则（`docs/开发流程.md` §3.3 / §9）：测试文件名 = 被测源码文件名，一个源码文件只对应一个测试文件，回归用例修好后并入同名文件，`tests/regression/` 只留跨文件契约，测试文件不受行数限制。42 → 26 个文件、670 → 651 用例（删的是「源码坏了照样绿」的用例）：
  - 并入同名文件：`jadeShopReforge` → `tests/shop/jadeShop.test.js`（+18 条 `buyItem`）；`dungeonEnemy` + `equipmentCollection` → `CollectionSystem.test.js`；`dungeonCompletion`（副本 describe）+ `dungeonVipAttempts` + `dungeonQmapScene` → `tests/dungeon/dungeon.test.js`；`dungeonDifficultyLock` → 新建 `tests/game.test.js`；`statCaps` → `game.test.js`；`breakthroughDrop` + `MultiEnemyCombatEngine` → `CombatEngine.test.js`（两条空断言改为精确边界，多敌人用例固定 rng 不再抖动）；`scrollLayout` → `tests/map/map.test.js`；`example` → `tests/utils/MockFactory.test.js`；`unequip` + `equipmentLogic` + `craftedEquipment` + `equipmentSystem` → `tests/equipment/equipment.test.js`。
  - **7 个假阳性**（`addBattleLog` / `attackEnemy` / `battleEnd` / `useSkill` / `showDamage` / `showDodge` / `showEnergyChange`）：只 `import` 了 EventManager，被测方法手抄在 mock 里再断言 mock 发了事件；`showDodge` 测的 `battle:dodge` 事件源码里根本不存在，`battleEnd` 把 `battle:victory` 的 `enemy`（对象）写成名字，`useSkill` 漏了灵力门槛 / 减耗 / `soundUrl`。删除；真实事件契约落到 `tests/game.test.js`（`addBattleLog` 6 条）和 `tests/combat/combatlogic.test.js`（`useSkill` 5 条、`enemyDefeated` / `playerDefeated` 4 条，payload 按真实源码）。`showDamage` / `showEnergyChange` 真实版已在 `battle2d.test.js`。
  - 每个新写的真实用例都做了反向验证（删日志截断 / `enemy` 改回名字 / 去掉掉率封顶 / `Math.random` 放回 → 必红）。
- 💎 **重铸不再吞石头** —— `jadeShop.js::reforgeEquipment` 先扣重铸石再查模板，模板缺失时 `return` 失败不退石头。改为所有校验通过后再扣。顺手把属性洗牌从有偏的 `sort(() => Math.random() - 0.5)` 换成 Fisher–Yates。回归用例 `tests/regression/jadeShopReforge.test.js`。
- 🏔️ **VIP 11 / 12 副本次数补齐** —— `dungeon.js::getMaxAttempts` 的表只列到 VIP 10，圣者 / 仙尊走 `|| 3` 回退到每天 3 次（比 VIP 7 的 20 次还少）。补 25 / 30 次，并改为「超出表范围取最高档」。回归用例 `tests/regression/dungeonVipAttempts.test.js`。
- 🧹 **删掉 4 处死监听** —— `map:visit`（`mainQuest` / `dailyQuest` / `story-beat-engine`）和 `resource:collect`（`mainQuest`）全项目从未 `emit`；进度一直由 `game.js` 直接调用驱动。`mainQuest.js::selectCollectResource` 改名 `selectDungeonTemplate`，并删掉不可达的 `collect_*` 分支。
- ⚔️ **废弃战斗代码退出链路** —— 删除 260 行的 `attackEnemy_Deprecated` 和 prototype 版 `calculateEnemyAttack` / `getSkillElementType_Deprecated`（净删 ~350 行）。`attackEnemy` 在上下文构建失败时不再静默回退旧路径，改为快速失败。回归用例 `tests/regression/attackEnemyNoFallback.test.js`。同时修正文档里的一个误报：`CombatContextBuilder.build` 并非「无调用方」，单体 / 多体路径共用。
- 📐 **`sizes.js` 清理 3D 常量**（142 → 37 行）—— 删掉零引用的模型部件尺寸（`QUAD_*` / `SERPENT_*` / `BIRD_BODY_*` / `AQUA_*` / `HUMANOID_*` / `PLANT_*` / `GOLEM_*` / `GHOST_*`）、血条高度（`HEALTH_BAR_Y_*` / `getHealthBarY`）和 `ENEMY_SCALE_*`。`SKY_SIZE: 250` 及其魔法系数派生（`GROUND_Y = −S/10`、`PLAYER_BOUNDARY = round(S × 0.47)`）改为直接声明 `MAP_HALF_WIDTH: 117`——此前运行时算出 118，而 `SPAWN_X` 和全部测试都按 117；`PLAYER_BOUNDARY` 保留为同值别名。`map.js` 的 5 处字面量 `117` 改引用 `SIZES.MAP_HALF_WIDTH`，`battle2d.js::_b2dLoadBg` 的 `117 * 2` 改为优先读 `eInfo.zone`。`tests/map/scrollLayout.test.js` 不再手抄常量，直接加载真实 `sizes.js`。
- 🖼️ **删除死资源** —— `Images/portrait/` 的 10 张旧 3D 战斗立绘（零引用）及其处理脚本 `scripts/art/process_portraits.py`、`.gitignore` 对应规则。
- 🧭 **场景壳拆分：`this.battle3D` → `this.mapScene` + `this.battleScene`** —— 3D 迁移时为「逻辑层零改动」让地图壳（qmap）和战斗壳（battle2d）共用一个属性，调用方靠私有标志 `_qmap` / `_b2d` 区分：`qmap.js::isQmap()`、`dungeon.js` 的 `!_qmap`、`battle2d.js` 各 `play*` 的 `!b3d._qmap`、`map.js::_recordMapZone` 的 `player._qmap`，`dungeonQmapScene.test.js` 专门锁这个耦合（进副本偶次崩溃的根因）。现在两种壳是两个属性、互斥存在：`qmap.js` 只写 `mapScene`，`battle2d*.js` 只写 `battleScene`；`map.js`（地图逻辑）只读 `mapScene`，`combatlogic.js` / `game.js` / `petSystem.js` 只读 `battleScene`；销毁统一走 `map.js::_disposeSceneShells()`（`closeBattleModal` / `restoreMapScene` / `createBattleScene` 三处共用）。`dungeon.js` 的判断变成 `this.game.battleScene?.isSceneReady`，不再需要标志。源码 265 处 + 测试 85 处替换。契约测试 `tests/regression/sceneShellSplit.test.js`（6 条源码级约束）。
- 🔁 **表现层不再改逻辑层：删 `_b2dWrapUseSkill`** —— `battle2d.js` 曾在第一次建战斗场景时 `Object.defineProperty(proto, 'useSkill', …)` 运行时替换逻辑层方法，只为在技能返回时刷一次血条。现在 `combatlogic.useSkill` 是薄包装（`_useSkillImpl` + `updateHealthBars()`），渲染层不再碰 prototype；`battle2d*.js` 各 `play*` 的 `!b3d._qmap` 死守卫一并删除。回归用例 `tests/regression/useSkillHealthBarRefresh.test.js`。
- 🗺️ **跨段刷新回到逻辑层** —— `qmap.js` 帧循环曾直接调 `refreshZoneIfEmpty` + `addBattleLog`（表现层驱动玩法）。现在 `map.js::onPlayerZoneChanged(playerX)` 决定刷不刷、打什么日志并返回该段怪物；帧循环只传玩家 x、为还没有渲染体的怪建立绘。三等分边界 `-B/3` 收敛到 `map.js::zoneOfX`（`_recordMapZone` / `battle2d._b2dLoadBg` 共用）。
- 🖼️ **表现层共享部分抽出：`qart.js` / `qfacing.js` / `qbar.js`** —— 地图（qmap）和战斗（battle2d）各自维护一份 `HERO_TIERS` / 性别分档 / `enemyUrl` / `Vec3` / `texCache` / `makeBarShell`，资源表靠 7 个 `window.__qmap*` 全局共享，`qmap.js` 还在加载时捕获 `battle2d` 被覆盖的血条方法（`BATTLE_IMPL`）再按 `isQmap(this)` 分派回去。现在：`qart.js`（`MAP_ART` / `ENEMY_ART` / `HERO_ART` / `HERO_TIERS` + `heroUrl` / `enemyUrl` / `petUrl`，252 行）、`qfacing.js`（`ART_FACING` 朝向表 + `artScaleX` + 单一 `loadTex` + `Vec3`，78 行）、`qbar.js`（血条壳 `makeShell`，战斗条带残影 / 地图条 `ghost:false`，78 行），全部 ≤300 行红线。`qmap.js` 1090 → 800 行；`window.__*` 归零（`__B2D` → 正式接口 `window.B2D`，零读取的 `__qmapHeroUrl` / `__qmapApp` 删除）；qmap 不再覆盖 `createHealthBar(s)` / `updateHealthBars`，地图敌人血条走 `_qmapUpdateEnemyBars()`；`isQmap` 改名 `hasMapScene`（纯异步时序守卫）。`scripts/art/gen_enemy_art.py` 目标改 `qart.js`（幂等验证通过）。契约：`qartQbar.test.js`（12 条行为）+ `sceneShellSplit.test.js`（+6 条源码约束）。
- 🎲 **战斗判定随机源可注入：`CombatEngine.rand()`** —— `CombatEngine.js` 17 处 + `combatlogic.js` 4 处直接 `Math.random()`（命中 / 暴击 / 敌人行为 / 掉落 / 自动战斗），战斗结果不可复现，平衡验证只能跑统计。现在全部走 `CombatEngine.rand()`：静态 `CombatEngine.rng`（默认 `Math.random`），测试 / 回放替换成种子化 PRNG（如 mulberry32），`CombatEngine.resetRng()` 复位。**没用 context 字段**——`rollCritDamage` / `rollBreakthroughDrop` / `rollInt` 不接收 context，`combatlogic.js` 的掉落 / 自动战斗循环也在 context 之外，静态入口一处覆盖、调用方零改动。5 个测试文件 40 处 stub 从 `vi.spyOn(Math, 'random')` / `Math.random = …` 改为正式接口 `vi.spyOn(CombatEngine, 'rng')` / `CombatEngine.rng = …`。遗留：`map.js` / `dungeon.js` 刷怪属性生成仍直接 `Math.random()`（不是战斗判定，TODO 另记）。
- 🧯 **`useSkill` 删「引擎不可用 → 降级旧逻辑」fallback** —— 引擎缺失时 `useSkill` 曾绕过 `CombatEngine` 直接改 `persistentState`（扣蓝 / 设防御 / 回血 / 闪避），是平衡验证的盲区。现在引擎缺失 / 上下文构建失败 / 结果不可识别三种情况都**快速失败**（`console.error` + 战斗日志「战斗引擎未就绪，请刷新页面」+ 状态不动），与 `attackEnemy` 一致。契约 `tests/regression/combatRng.test.js`（11 条：rng 注入 4 + 源码 2 + useSkill 快速失败 5）。
- 🏷️ **3D 时代命名清理** —— `initMap3DScene` → `initMapScene`、`animateMap3D` → `animateMapScene`、`#battle-modal-3d-container` → `#battle-scene-container`（源码 / 测试 / 文档 76 处；CHANGELOG 历史条目不改写）；`game.js` / `dungeon.js` / `map.js` / `combatlogic.js` 14 处过时的"3D 场景 / 3D 战斗"注释改为实际内容；`battle2d.js` 删 `removeShieldEffect` / `removeAllDefenseEffects` 两个零调用别名（唯一调用方 `updateHealthBars` 改直调 `removeDefenseEffect`）；删 7 条战斗热路径的 `console.log('📊 [纯函数式] …')`（每次攻击 / 技能 / 反击都打）；`vitest.config.js` 重复的 `exclude` 键。核实后**不改**：`createHealthBars` 是 battle2d 多敌人血条的真实方法（TODO 原描述有误）；`mainQuest` / `dailyQuest` / `collectionSystem` 的 `eventManager` 空守卫已存在；`handleKeyPress` 快捷键表只有 `qmap.js` 一份。契约 `sceneShellSplit.test.js` +3 条（命名不回流 / 别名不回流 / 热路径无 debug log）。**发现但未处理**：2D 版防御姿态和护盾是同一个椭圆（3D 时代是两个效果），`shieldEffect.test.js` 测的是 mock 不是源码——记入 TODO。
- 🚨 **`SEAM_OVERLAP` 切文件时丢失（地图场景建不起来，严重）** —— 步 6 把资源表从 `qmap.js` 切到 `qart.js` 时，夹在注释和 `MAP_ART` 之间的 `const SEAM_OVERLAP = 240` 被切丢；`qmap.js` 9 处引用全部悬空。浏览器里 `initMapScene → buildScene → makeMapper` 直接 `ReferenceError`，**游戏不可玩**；`npm test` 626 全绿——`qmap.js` 当时没有任何沙箱测试。补回定义 + 新增 `tests/map/qmap.test.js`（8 条：真实 `initMapScene → buildScene` 在假 PIXI / DOM 里跑通、壳句柄形状、坐标映射 / 速度换算、三段拼接 + 雾带、`scene.remove`、`animateMapScene` 每帧回调逻辑层、兜底资源、源码契约）。
- 🧹 **`no-undef` 静态检查进门禁（`npm run lint`，`npm test` 前置）** —— 两个严重 bug（`SEAM_OVERLAP` / 下面的 `BATTLE_SCENES`）`node --check` 都抓不到。新增 `eslint.config.js`（只开 `no-undef`，页面脚本按 `index.html` 加载顺序登记项目全局白名单），`eslint@9` 进 devDependencies。首轮扫出：`dungeon.js` 引用 3D 时代 `models.js` 的 `BATTLE_SCENES`（文件已删；`dungeonQmapScene.test.js` 沙箱自己塞了桩所以绿）——`sceneType` 算完就扔，整段死代码删除，测试桩一并去掉；`game.js::getEnemyActualStats` 的 `applyStatCaps` 写在 `return {...}` 之后——**不可达，敌人命中 / 闪避 / 暴击 / 韧性 / 暴伤从未封顶**（玩家侧一直有）——改为封顶，`statCaps.test.js` 从镜像实现改为测真实类（+4 条，含玩家侧对照）。
- 🧪 **假阳性测试清理（全量审计 42 个文件）** —— 「测镜像不测源码」不止 `statCaps` 一处：`equipmentUnequip` / `equipmentStatsUpdate` / `enemyHealthBar` / `shieldEffect` 四个「回归测试」不加载任何源码，在 `MockFactory` 自带的 `takeDamage` / `updateHealthBars` / `removeDefenseEffect` 上演示一遍"正确逻辑"再断言自己（`shieldEffect` 断言的还和 `battle2d.js` 真实行为相反）；`dungeonCompletion` 12 条 mock 掉了真正的修复点 `closeBattleModal`；`example.test.js` 测 mock 的算术。处理：四个删除——真实行为分别落到新建的 `tests/equipment/unequip.test.js`（真实 `EquipmentSystem`，7 条）、`UIManager.test.js` +3（真实 `updatePlayerStats`：缓存失效顺序 / 写入的 maxHp 与战力来源 / 战力变化提示）、`battle2d.test.js` +1（敌人被击败：单目标按 `enemyDefeated` 隐藏血条，多目标容器整体淡出）、已有的防御 / 护盾用例；`dungeonCompletion.test.js` 重写为真实 `dungeon.js` + 真实 `combatlogic.closeBattleModal`（10 条，三个 bug 的修复点全覆盖）；`MockFactory` 改为纯数据工厂，删掉全部内置方法（`example.test.js` 增加「mock 不含任何方法」的守卫）。**每个替换都做了反向验证**：把原 bug 放回去（`equipment[slot]` 写错位置 / 删缓存失效 / 删战力写入 / 删 `enemyDefeated` 隐藏 / `inBattle` 不复位 / 地图不显示）对应测试必红。`loadRealGame` 沙箱默认带"什么元素都没有"的 DOM 和透传的 `setTimeout`。

### 新增
- 🗺️ **重新登录落在上次所在段的开头，不再每次从村口重走** —— 玩家反馈"人物每次登录都从头开始"。怪物分布不进存档（登录 = 整图重新刷怪），所以"上次退出的坐标"没有意义（旁边可能就是刚刷出来的怪），改为记**段**：存档新增 `persistentState.mapZone`（0 左 / 1 中 / 2 右），`saveGameState()` 时在地图场景里按玩家 x 算段写进去（战斗中 / 没场景不动旧值）；登录建场景 / 切图统一走 `getSpawnX(boundary, mapZone)`：左段 = 村口，中 / 右段 = 段左边界 + 7。切图（`travelToMap`）重置为 0；新存档从 0 开始；`SaveMigration.ensureMapState` 校验非法值（删字段 = 回村口），老存档没这个字段照旧村口。配套：**每段左侧 17 单位改为入口带（不放怪）**——之前只有左段村口有缓冲带，登录 / 跨段进中 / 右段会直接站进怪堆里；三段统一后登录点离最近的怪 ≥ 10 单位（实测 13+）。取 17 是为了让右段最挤的情况（5 BOSS + 3 普通）槽位仍 ≥ 6.3 单位 ≥ MIN_SPACING。
- ⚔️ **战斗场景改为 2D Q 版（PixiJS v8），Babylon.js 与全部 3D 资源移除** —— 与 2D 卷轴地图同一套画风：`battle2d.js`（场景生命周期 / 演员 / rAF 动画时序 / 多敌人 / 血条 / 护盾）+ `battle2d-fx.js`（攻击 / 暴击 / 技能 / 治疗 / 闪避 / 击杀 / 破盾特效 + 震屏 / 闪光，全部程序化 `PIXI.Graphics`）+ `battle2d-ui.js`（HTML 伤害 / 灵力 / 闪避文字 + tooltip + 技能按钮 + `PetPreview2D`）。`this.battle3D` 句柄形状不变（`player / enemy / battleEnemies[] / pet / engine.dispose() / isSceneReady …`），`combatlogic.js / game.js / dungeon.js` 零改动（仅 `BABYLON.Color3` → `{r,g,b}`）。
  - 角色立绘直接复用地图的 Q 版资源：玩家 `Images/qstyle/{gender}-{tier}-cut.webp`、怪物 `enemy-*-cut.webp`（`window.__qmapEnemyArt`）、灵宠新增 `pet-{typeId}-{1..3}-cut.webp`（按 `evolveLevels` 取进化阶段，缺图用品质色光团兜底）；没有立绘的敌人（副本专属怪）画"妖兽剪影"兜底。
  - 身高按画布高度定（普通 0.34H，BOSS 1.45×，精英 1.2×，灵宠 0.62×），与立绘像素无关；飞行怪（`enemyTypes[].flying`，99 种全部配好）抬高 0.4 身高、阴影留在地面。立绘朝向由 `ART_FACING` 表决定是否镜像（敌人永远面朝玩家）。
  - 背景 = 怪物所在地图那一段的底图（按 `position.x` 三分），弹窗标题 = 地图名；多敌人扇形站位、目标高亮（脚底金圈 + 非目标压暗）、击败后倒下 600ms 再销毁。
  - 动画用 `requestAnimationFrame + Date.now()` 推进，回调时序与原 3D 版完全一致（命中 ≥45% 进度、结束 100%；灵宠命中 ≥35%）。
  - **氛围层**（玩家反馈"画面单调"）：① 地面渐变带（地平线上方起 8 段由透明到深色，与背景图衔接不切硬边，角色像踩在地上而不是贴图上）；② 按地图类型飘的环境粒子（山峰=飘雪、森林/平原=落叶、沙漠/峡谷=风沙、火山=上升火星、湖泊/洞穴=萤火、仙境/海滩=微尘，帧率无关、出界回绕）；③ 血条残影：掉血时淡黄白条先停 450ms 再用 900ms 追到新值（格斗游戏的标准做法），回血不出现、连击不被打断、主条隐藏时跟着隐藏。全部程序化 `PIXI.Graphics`，无新图片。
  - 删除：`battle3d.js / models.js / enemy-models.js / model-preview.js`、`lib/babylon*.js`、draco 解码器、`Images/chinese_fantasy_03_-_revisited.zip`、`assets/textures/flare.png`、`Models/`；`server.js` 静态目录去掉 `models`；`STATIC` 黑名单、`fetch-vendor-assets.mjs`、`smoke-browser.mjs`、`e2e-api.mjs` 同步改为 PixiJS。
- 🎫 **卡密管理增强** —— `recharge-codes.mjs`：`gen --jade 60,360,6480 --count 3` 按档位批量生成；`list` 按档位分组展示用量；`revoke <卡密> --used` **撤销已用卡**（恢复为可用，并打印该玩家存档里需要手动回滚的数值——脚本不改存档）。`RechargeCodes` 新增 `restoreUsed()` / `list()`；**卡密文件 JSON 损坏时拒绝一切写操作**（之前一次 `gen` 就会把损坏的文件覆盖掉，所有未用的卡丢失）。
- 🎫 **充值改为一次性卡密（全局唯一）** —— 之前是 7 个公开固定码 + "每用户每档位一次"：一个账号 648 档充过一次就永远不能再充 648，VIP 靠累计充值，6480 用完就卡在 8 级（9 级要 10000）上不去。新规则：每张卡密只能被兑换一次（不分用户），面额由卡密自己决定，同档位买几张就能充几次。
  - 服务端 `src/server/RechargeCodes.js`：`config/vipcode.json` 新格式 `{ packages: 价目表, codes: { 卡密: { jade, label, usedBy, usedAt } } }`；兑换记录写回文件（原子写）；每次兑换重读文件，用管理脚本发新卡不用重启服务；全程同步，同一张卡的并发请求天然串行。旧格式（数组）启动时自动迁移：7 个旧码变成 7 张一次性卡，并按存档里的 `vip.redeemedCodes` 把老玩家已经用过的码标为已用（只迁移一次）。卡密文件改按 `DATA_ROOT` 定位，自动化测试不再碰真实卡密。
  - 管理脚本 `scripts/recharge-codes.mjs`（仅命令行）：`gen --jade 6480 --label 648元档 --count 10` 生成（CSPRNG，去掉 0/O/1/I/L 易混字符，格式 `ABCD-EFGH`）、`list [--unused]` 看用量、`revoke <卡密>` 作废未用的卡。服务端日志启动时打印卡密总数 / 可用 / 已用。
  - 充值弹窗改为一个卡密输入框 + 兑换按钮（回车可提交，请求中禁用按钮防重复点），套餐卡片变成纯价目表；失败区分"卡密无效 / 该卡密已被使用"，成功显示档位名。
  - `src/server/` 加入静态目录黑名单（服务端模块不对外暴露）。
- 🗺️ **探险地图改为 2D Q 版卷轴（PixiJS v8）** —— 玩家反馈 3D 地图太丑，地图呈现层整体重做：`qmap.js` 用 PixiJS 8 在 `#map-canvas` 上绘制 2.5D 横版卷轴（3 段 2048×1152 手绘风场景，相邻段 240px 交叉淡入 + 三层雾带遮接缝），人物/怪物为 2.5 头身 Q 版抠图立绘。游戏逻辑层（境界/战斗数值/背包/存档/API）零改动。`map.js` 从 2865 行减到 ~1400 行，删除全部 Babylon 地图渲染代码（天空穹顶、远山、雪花、树叶、灵气粒子、边界障碍、树/建筑等）。Pixi Application 为页面级单例，重建地图只重建 `mapLayer`；`this.battle3D` 由 qmap 提供同名壳（`player.position`/`enemies`/`obstacles`/常量），兼容原有逻辑层调用。
  - 角色 5 档立绘随境界热切换（练气→真仙），按账号性别加载 `male-*` / `female-*`。
  - 行走/奔跑/飞行速度、碰撞/索敌距离全部由立绘高度与 `pxPerUnit` 推导，不再手填常数。
  - **10 张地图全部接入**（`MAP_ART` 覆盖山峰/森林/湖泊/沙漠/洞穴/仙境/火山/海滩/平原/峡谷，共 30 段），每张图独立配置可行走带、角色高度、接缝雾色；碗状构图/边缘明暗跳变大的洞穴/火山/峡谷/平原加浓雾（`seam.fog` 1.3–1.5×）。接缝截图逐张验证通过。
  - **小地图改为卷轴长条**（`#minimap-canvas`，点击可走过去）—— 左→右 = 世界 x 轴弱→强，3 段主题色取自该地图地面色；怪物点按类型/战力着色（红=危险 / 黄=略强 / 绿=可打 / 橙=精英 / 金+白边=BOSS 并带呼吸光圈），白点蓝边 = 玩家，浅色框 = 当前视野（qmap 每 6 帧刷新，弹窗隐藏时跳过绘制）。任务 BOSS 高亮改为白色脉冲圈。删除旧的 7×7 DOM 格子、骷髅图标和 `#map-background` 底图。
  - 立绘资源：`Images/portrait/` 10 张 900px 立绘转为 webp（24.8MB → 718KB，保留 alpha），原图移到 `Images/portrait/raw/`（gitignore）；战斗场景（Babylon）同步改为加载 `.webp`，5 档境界拆分与地图一致，并修复女号误用男立绘的 bug（性别取自 `_user.gender`）。
- 🐺 **怪物按种族分区（`mapEnemyZones`）** —— 10 张地图全部配好左/中/右三段生态（山峰：左 雪原狼/冰原熊，中 山精/山魈/山妖/岩怪/石精，右 神雕/麒麟/冰霜巨人……），段边界 = 地图 x 三等分（−117…−39 / −39…39 / 39…117），和 3 段背景图严格对齐，**BOSS 只从右段里出**。配置受 ConfigValidator 引用完整性校验（3 段、非空、必须属于该地图）+ 测试守护（10 张配齐、并集 = mapping）。
- 🗺️ **分段布点：一张图 24 只（8 / 8 / 8），不再 43 只挤一屏** —— 原来 7 列营地"均匀展开 + 抖动"布点，怪挤成一团且会站到同一点。改为按段布点：段内按槽位排布（BOSS 占 1.2 槽）、**相邻两只怪（不分排）x 间距 ≥ 6.2 单位（= 一个立绘宽）**、偶数上排 / 奇数下排、两排 z 差 ≈ 一个立绘高（0.37/0.63）。卷轴地图 z 方向屏幕压缩大（x 24px/单位，z 1.9px/单位），间距按立绘宽硬约束后前后排不再叠成一团（测试覆盖 10 张图 × 6 个境界）。每只怪带 `zone` 字段。
- 🚪 **出生点移到左段入口（x=−108）** —— 10 张地图的第 1 段画的全是"入口/村口"（山峰：石桥+灯笼，森林：小桥，洞穴：洞口+篝火……），但玩家一直出生在中段正中（x=0）：等于跳过左段的"新手区"直接站在中段怪群中间，村口反而没人，美术叙事（从入口往右推进、越往右越强）完全没体现。改为从左段最左出生，出生点右侧 12 单位内不放怪（起步缓冲带），中段不再留空铺满整段。出生点收敛到 `getSpawnX()` 单一来源（切图 / 首次启动 / qmap 建场景都从这里取），顺手删掉 qmap `buildScene` 里每次建场景都把玩家拉回 (0,0) 的 Babylon 遗留。
- 🧹 **老存档迁移补全** —— ① `collection.enemies` 里的 `null` / 重复项（真实存档里发现过）会让图鉴进度按 length 计数虚高 → `SaveMigration.sanitizeCollection` 在 `CollectionSystem.init()` 清理；② 早期版本写进存档顶层的 `battle` / `enemy` / `mapEnemyMapping`（现已重构到 transientState / metadata，无任何代码再读）随每次保存原样搬回、永远清不掉 → `pruneTransientKeys` 在 `loadGame` 删除；③ `getZoneBounds` 在 `battle3D` 存在但没带 `PLAYER_BOUNDARY` 时不回退 `SIZES` 会算出 NaN → 收敛到 `_mapBoundary()` 逐级回退。
- 🗺️ **切图重建卷轴场景** —— `travelToMap` 原来只换地图名和怪物数据，卷轴背景/立绘还是旧地图的（Babylon 时代地形通用所以没重建的必要）。新增 `onMapChanged`：玩家回新地图出生点、停止移动、重建场景。
- 🔄 **分段刷新（走出雾带再回来就刷，不再要求打空整图）** —— 原来 43 只全部打完才整图刷新。现在 `refreshZoneIfEmpty(zone)`：某段打空后，站在该段里不会凭空刷怪；玩家跨段进入该段时（刚跨过边界，新段大半在屏幕外）重新刷出这一段，其它段的怪一只不动（uid 单调递增不撞）。`restoreMapScene` 退出战斗不再整图刷新。
- ✨ **怪物"活起来"（程序动画，不生成新图）** —— 呼吸（`scale.y` ±3%，普通 2.6Hz / 精英 1.9 / BOSS 1.4，相位按 uid 黄金角错开）+ 待机摇摆（±0.02 弧度）+ 三层软阴影随呼吸缩放 + 出场动画（刷新出来的怪 / 任务 BOSS 从 0.85× 半透明"起身"0.35s）+ BOSS 周身 14 颗按地图主题的飘浮粒子（`MAP_ART.fx`：雪花/火星/水泡/晶尘/仙光/花瓣/风沙）。
- 🐍 **art 脚本缺依赖时给出友好提示** —— 所有 `scripts/art/*.py` 在缺 Pillow/numpy 时输出 `pip install -r scripts/art/requirements.txt`，不再甩一长串 traceback。
- 👑 **精英 / BOSS 视觉区分（程序生成，无需额外立绘）** —— 精英：0.8× 体型 + 脚底金色脉动光环 + 暖色 tint；BOSS：1.15× 体型 + 脚底紫金双层反向旋转法阵（含刻度/符文点）+ `ColorMatrixFilter` 提饱和对比。地图上**不画名字牌**（靠近时左下角敌人信息面板显示名字/等级/战力/精英徽章，地图上再画一遍只会互相重叠），头顶只保留血条。
- 🎨 **AI 美术提示词库 `docs/ai-art-prompts.md`** —— 腾讯元宝可直贴的完整提示词：10 张地图 × 3 段、男女各 5 档角色、~80 只怪物，附画风规格、分段公式、种族分区表、精英/BOSS 区分方式。配套处理脚本 `scripts/art/`（绿幕抠图 `chroma_green.py`、地图水印镜像 `process_maps.py`、压缩 `shrink_png.py`/`to_webp.py`、一键 `build_assets.py`）。
- 🛡️ **ConfigValidator 启动配置自检**（src/core/ConfigValidator.js）—— 启动期校验 metadata 引用完整性，report-only 不阻断。首跑即挖出花仙子 name 碰撞等潜伏问题。
- 🧪 **属性封顶 STAT_CAPS** —— 暴击≤0.75/闪避≤0.50/命中≤0.95/暴抗≤0.60/暴伤≤150，防叠加破平衡。
- 🆔 **enemyTypes 加 id 字段**（95 条）并带到运行时实例，为内容扩展铺路。
- 🐉 **怪物不再跨地图共用** —— 原来 3 只怪（岩怪/石精/土妖）在多张地图复用同一立绘，与"每张地图的怪都不一样"的设计相悖。拆成地图独有：洞穴新增钟乳怪/萤石精/泥浆怪，峡谷新增裂石兽；同时把 5 只同图雷同的怪换成新设计（暗影蝙蝠→影魔仔、地下蠕虫→钻地怪、凤凰→彩羽凰、湖龙王→碧湖龙王、峡谷之风→风灵），现在 89 只怪无一重复。主线任务/剧情引用同步改名；老存档的图鉴 key 与剧情 key 由 `SaveMigration.migrateEnemyNames` 自动迁移（幂等、含"火凤凰"不被"凤凰"误伤的子串保护）。`ENEMY_ART` 表改为由 `scripts/art/gen_enemy_art.py` 从 metadata + 提示词库生成。
- 📜 **balance-review 文档**（docs/systems/balance-review-2026-07.md）—— 含演算证据与分级处置。
- 🧭 **Progression 数值曲线模块**（src/core/Progression.js）—— 经验曲线、突破石需求缩放、暴伤封顶集中为纯函数，可单测、易调平衡。
- 🔁 **SaveMigration 存档迁移模块**（src/core/SaveMigration.js）—— 背包结构统一逻辑独立成纯函数。

### 安全加固（止血）
- 🔴 **静态目录白名单** —— 不再整目录托管；仅放行 `*.html`、页面脚本、assets/Images/lib/models/src，`server.js`、`config/`、`users/`、`saves/`、`data/` 全部 404。
- 🔴 **路径穿越** —— 用户名白名单正则 + `resolveUserFile()` 目录前缀双重校验；所有路径只用 token 中的 username 推导。规则抽到 `src/core/AuthPolicy.js` 作为唯一真相源。
- 🔴 **Token 安全** —— `Math.random` → `crypto.randomBytes(32)`，7 天过期；旧格式 token 启动即丢弃；移除日志中的 token。
- 🔴 **暴力破解 / 用户名枚举** —— 登录/注册/注销 10 次/分钟限流，充值独立限流；“用户不存在”和“密码错误”统一文案；bcrypt cost 12。
- 🔴 **存档原子写** —— save/load/recharge/tokens 全部 temp + rename，崩溃不再写坏存档。
- 🔴 **注册 TOCTOU** —— `flag: 'wx'` 原子创建，避免并发同名覆盖密码。
- 🔴 **delete-account 越权** —— 绑定 token 对应用户，忽略请求体 username，并清除该用户全部 token。
- 🔴 **幽灵存档** —— verifyToken 检查用户文件存在；已注销账号的残留 token 返回 401 并自动清除。
- 🔴 **2 字中文老账号无法登录（回归修复）** —— 加固时用户名下限误收紧到 3 位，把「亮亮」「萌萌」「贝贝」等早期 2 字账号挡在门外（统一 401 文案，表现为“密码错误”）。下限恢复为 2，并新增 `AuthPolicy` 测试守护。
- **Windows 保留设备名** —— `CON`/`NUL`/`COM1` 等作为用户名会生成无法读写的文件，注册时直接拒绝。
- **管理员密码重置工具** —— `scripts/reset-password.js`（仅命令行，无 HTTP 接口），bcrypt cost 12、原子写入、清除该用户 token。
- **JSON 错误响应** —— 畸形/超限请求统一 JSON，不再返回带堆栈的 HTML 错误页；请求体上限 2MB（存档已 60KB+）。

### 修复
- 🐞 **"刷新敌人"后怪"打不死"（以为出 bug 了）** —— 按钮只调 `generateMiniMap()`：`sceneMonsters` 换成了新 24 只，但 qmap 的渲染体（按旧 `info` 建的）一个没动。画面还是旧怪、碰撞 / 遭遇按新坐标算；打到一只怪时 `scene.remove(model)` 拿新 `info` 去查渲染体 → 查不到 → **怎么打那只怪都还在**，同一位置还会出现"数据里有、画面上没画"的隐形怪。改为 `refreshSceneEnemies()`：重新布点 + **重建卷轴场景**（旧渲染体随旧场景销毁），玩家留在原地不回出生点。
- 🐞 **战斗中顶栏 HUD 蓝条永远不动** —— `UIManager` 监听 `battle:energy` 刷新顶栏蓝条，但整个代码库**从没人发过这个事件**（只有测试 mock 发），战斗中顶栏只能靠别的事件顺带刷，而那些事件触发的更新不含蓝条。从 3D 时代就是这个 bug。现在 `showEnergyChange`（所有扣蓝 / 回蓝路径都经过）发 `battle:energy`，放在场景守卫之前（顶栏不依赖战斗场景）。
- 🐞 **灵宠血条是绿色的，和玩家 / 怪物不一致** —— 看起来像另一个阵营。改为和玩家 / 敌人同一红色。
- 🐞 **飘字（伤害 / 灵力 / 闪避）压在人物身上看不清** —— 锚点在躯干（0.55 身高）再往上 40px，灵力飘字更是从脚下往上飘。改为统一锚在**头顶（血条之上）**，跟壳的实时位置走（冲出去攻击时飘字跟着）；灵力飘字再抬高 24px 和伤害数字错开。
- 🐞 **用技能蓝条不动 / 防御技能点了半天没反应** —— ① `useSkill` 里防御 / 治疗 / 闪避类技能扣完蓝只发飘字不刷条，要等敌人回合结束才刷；② `playDefenseAnimation` 是"动画播完 600ms 才执行回调"，防御姿态 + 护盾要等动画结束才生效，而且场景没就绪时直接 `return` 把回调丢了（防御效果全丢）。改为回调**同步先执行**（点下去的同一帧进入防御、护盾显示、蓝条扣），后撤半步的姿态演出随后播；`battle2d.js` 在第一次建战斗场景时给 `useSkill` 挂一层包装，返回时立刻 `updateHealthBars()`（`combatlogic.js` 零改动）。
- 🐞 **战斗底图加载失败（断网 / 图片缺失）整场战斗卡死** —— `new PIXI.Sprite(null)` 抛 `reading 'texture'`，`Promise.all` 整个 reject，角色永远不出场。两张底图都没到时用按地图配色的纯色底代替，战斗照常进行。
- 🐞 **灵宠面板：点"出战"后预览消失 + 关闭面板时 PixiJS 报 `Cannot read properties of null (reading 'clear')`** —— `renderPetManagementPanel` 每次重建 `innerHTML`，`<canvas id="pet-preview-canvas">` 被换成新节点，但 `PetPreview2D` 只在 `_preview` 不存在时初始化 → PixiJS app 仍绑在已脱离 DOM 的旧 canvas 上（预览空白）。关闭时 `app.destroy(true, {children:true})` 而 ticker 回调还在队列里，下一帧 PixiJS 对已销毁的指令收集渲染对象 → 崩。`PetPreview2D` 新增 `attach(canvasId)`：canvas 变了就先摘 ticker 回调再 `app.destroy(false, {children:true})`（保留 canvas 节点），重新 init 并把上一次的灵宠配置显示回来；异步竞态用代数计数（`_gen`）守卫；面板每次重建后调 `attach`，预览背景由纯黑改为与地图 / 战斗同色系的深青绿渐变。
- 🐞 **战斗画面敌我不面对面** —— AI 生成的立绘朝向不统一（约一半朝左、一半朝右），代码默认全部朝右再给敌人镜像，于是一半的怪背对玩家。`qmap.js` 新增 `ART_FACING` 表（114 张立绘的朝向 `L/R/F`，逐张放大目检）+ `artScaleX(url, dir)`，地图与战斗共用：敌人永远面朝玩家、玩家 / 灵宠面朝敌人，正面立绘不镜像；表外的图按朝右处理（旧行为）。测试断言表与 `Images/qstyle/` 下的立绘文件一一对应，新增立绘漏登记会直接红。
- 🐞 **血条比伤害慢一拍** —— `combatlogic.js` 的命中回调（攻击 / 技能 / 敌人攻击 / 灵宠）扣了 hp，但血条只在敌方回合结束时刷新。呈现层 `_b2dFireHit` 包装每个命中回调，命中后立刻 `updateHealthBars()`（幂等，逻辑层回合结束的刷新保留）。
- 🐞 **普通怪头顶一条空蓝条 / 灵宠站画面中间 / 角色太大** —— 普通怪按逻辑层约定 `maxEnergy: 0`，灵力条现在只在 `maxEnergy > 0` 时显示（BOSS / 精英仍有）；站位改为玩家 0.22W、灵宠 0.30W 斜前方（略低、不挡身体）、敌人 0.74W；身高 0.42H → 0.34H，BOSS 1.55× → 1.45×，灵宠 0.62×。
- 🔴 **一次性卡密迁移漏标：老玩家手里的 7 个旧固定码又能再用一次** —— 真实 `config/vipcode.json` 曾被一个没有回填逻辑的实例迁移成了新格式，之后新代码看到"已是新格式"就跳过回填，亮亮存档里记录过的 `VIP6 … VIP648` 全部处于未用状态。改为用文件里的显式标记 `legacyBackfill` 控制回填：没有标记就按存档 `vip.redeemedCodes` 回填一次（只动还没被兑换的卡，不覆盖真实兑换记录）然后打标记；迁移旧格式时同样打标记。对真实数据的副本验证：正好补标 7 张 → 亮亮，19 张已用新卡不动，第二次启动不再变更。启动日志打印回填数量。**需要重启服务端才会生效。**
- 🟡 **任务 BOSS 召唤在地图上重复注册（`forceSpawnQuestBoss`）** —— Babylon 时代的残留：先调 `createEnemyGroup`（qmap 版已经把敌人条目 push 进 `battle3D.enemies` 并按立绘半径注册障碍），然后自己又 push 一条 `enemies`、用固定 0.6 半径再注册一个障碍、另造一个挂不上的孤儿血条。多出的障碍直到下次重建场景才清掉。改为只调 `createEnemyGroup`；新增 `tests/map/scrollLayout.test.js`「任务 BOSS 强制召唤」3 例，已反向验证（退回重复注册 → 红）。
- 🟡 **`game-metadata.js` 的 3D 地图字段无人读取** —— `mapBackgrounds` 只用 `type`/`name`，`imageUrl`（指向已删除的 `Images/map-background-*.jpg`）和 `skyColor/groundColor/fogColor/fogNear/fogFar/features` 是 Babylon 时代读的，卷轴地图的素材由 `qmap.js MAP_ART` 按地图 `type` 索引。字段与 27 张旧底图一并删除（`map-background-*` 含 6 面旧天空盒、`ground_texture_grass.jpg`），ConfigValidator 真实元数据零错误。
- 🔴 **进副本偶次崩溃（`this._scene.getUniqueId is not a function`）** —— `dungeon.js` 用 `battle3D.isSceneReady` 判断"Babylon 战斗场景已建好、可复用"，但 qmap 的 2D 地图壳也带 `isSceneReady=true`。第一次进副本（地图壳还没 ready）走 `createBattleScene` 没事，之后每次都拿地图壳去建 Babylon 网格而崩——表现为"偶次"。判断加 `!battle3D._qmap`，地图壳一律走 `createBattleScene`（它会先卸掉 qmap 再建战斗场景）。
- 🔴 **地图上"碰到敌人"位置不准：站在怪正前方/正后方碰不到，只有 z 几乎相等才准** —— 卷轴地图 x 24px/单位、z 1.85px/单位，z 方向在屏幕上被压缩 13×，而碰撞 / 感知用欧氏距离：玩家站在下排怪正前方（屏幕上贴着），z 差 80 单位 → 远超阈值 → 不触发。新增 `map.js _dist()`：qmap 时把 x、z 各自换算成屏幕像素再算距离（除回 x 单位尺度，阈值不用改），`checkSceneMonsterCollision` / `checkCollision` / A* `isWalkable` 统一走它；qmap `buildScene` 在壳上挂 `pxPerUnitX / pxPerUnitZ`。障碍推挤用"脚底椭圆"（z 分量 ×2.2）：立绘是竖长的，玩家可以走到怪身后（画在怪后面），只有踩到脚底才算碰上；不放大则两排怪的障碍在 z 方向连成一堵墙绕不过去。
- 🔴 **A\* 寻路永远只返回 2 个点（Babylon 时代就有的 bug）** —— `openSet` 节点的 `parent` 只存了坐标 `{gx, gz}` 而不是节点引用，回溯第二跳就是 `undefined`，路径 = 倒数第二格 + 终点 = 没有绕路；玩家直线撞障碍靠滑行兜底，表现为"点怪后面的点却卡在怪前面 / 滑到奇怪位置"。改为存节点引用。
- 🟡 **玩家能穿过怪的身体** —— qmap 注册的障碍半径是 3D 时代的固定 0.6 单位（15px），立绘宽 ~115px。改为按立绘半宽（角色高 × baseScale × 0.35）。
- 🔴 **老账号切换登录后地图崩溃（`Cannot read properties of undefined (reading 'name')`）** —— 贝贝等早期账号的存档里没有 `currentBackgroundIndex`，而补默认值的代码排在 `generateMiniMap()` / `initMap3DScene()` 之后；Babylon 时代地形通用不依赖地图类型所以没炸，换成卷轴后 `createEnemy` 全部返回 null（24 条"当前地图类型未定义"）、`initMap3DScene` 在 `bg.name` 处抛异常，页面卡死。新增 `SaveMigration.ensureMapState`（纯函数、幂等）：缺失 / 越界 / 非整数 → 回退 0，在 `loadGame` 加载 metadata 后、以及 `initAfterLogin` 生成怪物之前各调一次；`qmap.js` 日志行加空值保护。
- 🔴 **地图上 20/43 只怪不显示、打一只同格怪消失** —— `qmap.js` 的 `state.enemies` 以 `cellIndex` 为 key，但卷轴布局里同一营地多只怪会落到同一格，第 2 只起被 `has(cellIndex)` 挡掉不渲染；`scene.remove` 也会把同格的另一只一起移除。改为以 `info` 对象引用为 key。
- 🎬 **退出战斗后镜头先回出生点再滑回来** —— `restoreMapScene` 用 `setTimeout(100ms)` 恢复玩家位置，而 qmap 建场景时已经把摄像机定位到出生点，于是玩家每次退出战斗都看到一段"镜头滑动"。改为同步写入（`initMap3DScene` 同步创建 player 壳），摄像机首次定位就在玩家位置。
- 🔴 **打完一只怪，同格的其它怪一起消失** —— `restoreMapScene` 按 `cellIndex` 过滤被击败的怪，但同营地多只怪会落到同一格。给每只怪分配唯一 `uid`，按 uid 过滤；无 uid 的老数据退回 cellIndex。
- 🩸 **普通怪血条盖住名字牌** —— 血条固定在 `-eh - 36`，普通怪体型小、名字牌顶部正好被盖住。改为挂在名字牌上方 6px。
- ~~🔴 **充值码可重复兑换** —— 改为 用户×档位 一次性（vip.redeemedCodes）。~~（已被上方"一次性卡密"取代：每张卡密全局只能用一次，同档位可以买多张）
- 🔴 **/api/save 零校验** —— vip 服务端权威、jade 以 totalRecharged 为天花板、过滤 NaN/负数；关闭首次存档注入漏洞。
- 🔴 **processSkillEffect multiplier 运算符优先级 bug** —— 缺省 multiplier 时恒打 1 伤害。
- 🔴 **save/load URL 写死 localhost:3002** —— 改相对路径，修复部署即坏（login.html 同步修复）。
- 🔴 **allStatsBonus buff 死路径** —— 此前 `processBuffsAtTurnStart` 从未被调用，buff 加了不生效。现于每次玩家行动开始结算衰减并应用加成，`tempSkillCostReduce` 也真正参与灵力消耗。
- 🔴 **VIP 加成烘焙进装备缓存** —— 拆到 getActualStats 统一应用，消除脏数据 + 裸体玩家加成为 0。
- 🔴 **突破石 r2+ F2P 死胡同** —— 掉落配置化 + 精英 20% + 每境界 +1 数量；需求表按境界缩放（0.1→0.005 递减，高境界不至于 7000+ 精英击杀）；修正 `maxChance` 缺省吞掉落；多敌人/副本路径补发突破石。
- 🔴 **背包结构两套形状** —— 旧存档同时存在 `inventory: []` 与 `inventory: {items,...}`，导致“脱下装备/图鉴奖励”丢物品、合成石读不到。现加载时统一迁移为 `player.inventory`（数组）+ `player.consumables` + `player.waypoints`。
- 🔴 **经验曲线指数爆炸** —— `maxExp *= 1.5` 使 24 级需求达 250 万（真实存档已出现 2,514,505）。改为 `100 × level^1.35`，并支持一次结算连升多级；旧存档 maxExp 自动迁移。
- 🔴 **暴击伤害无上限** —— 装备可无限堆叠暴伤。STAT_CAPS 与 `rollCritDamage` 双重封顶 150（倍率 ≤ 3.0）。
- 🔴 **每日刷新可改本地时钟** —— 每日任务 / 资源副本次数改用服务器时间（load/save 响应带 serverTime，客户端记录偏移）。
- 🔴 **防御被击时 ReferenceError（回归，已二次修复）** —— 第 1 轮给 `defenseConsumed` 补 `let` 声明时放进了 `else` 块内、却在块外读取，导致**敌人每次命中/闪避玩家都抛异常**，后续事件派发与 `playerDefeated()` 死亡判定被整体跳过（玩家打不死、战斗卡住）。现声明提到回调顶部；新增 `tests/regression/enemyHitCallback.test.js` 直接加载真实 `game.js`/`battle3d.js` 驱动碰撞回调（此前测试只覆盖 mock 的 attackEnemy，无法发现真实实现错误）。
- 🔴 **主攻击路径护盾不生效** —— `attackEnemy` 单敌人路径的敌方反击没有护盾吸收逻辑（旧路径/多敌人/Boss 技能都有），开护盾后被直接扣血。现对齐 `combatlogic.js`：先防御减免、再护盾吸收，全额吸收不播受击，破碎播特效，伤害数字显示护盾后的实际值。
- 🟠 **副本难度按钮从不显示锁定** —— `createDifficultyButtons` 用不存在的 `player.level` 做 `level_req` 比较（等级实际由 `realm.*` 表达），`undefined < N` 恒 false。与 `dungeon.js` 对齐改用 `calculateTotalLevel()`；新增 `tests/regression/dungeonDifficultyLock.test.js`。
- 🟡 **被击中时战斗日志重复两行** —— `attackEnemy` 敌方命中回调里 game.js 自己写了「X对你造成了N点伤害！」，随后又把引擎 `generateEnemyAttackLogs` 生成的同一句（数值还是防御减免前的）叠加进去；此前只在防御分支用 `defenseConsumed` 跳过，等于只修了一半。现在闪避/防御/暴击/普攻四个分支各记一条准确日志（闪避原来只有飘字没有日志），不再叠加引擎日志；`defenseConsumed` 变量随之删除。
- 🟡 **自动战斗按钮图标是裂图** —— `updateAutoBattleButton` 关闭态把图标换成了一段 AI IDE 的文生图 API URL（`trae-api-cn.mchost.guru/...text_to_image?prompt=...`），玩家浏览器无法访问，且每次渲染都向外站发请求。恢复为 `index.html` 原始的 `fa-bolt` 图标。
- 🔴 **页面依赖 3 个外网 CDN + 26 处硬编码外站纹理** —— 见下方「变更 · 资源本地化」。
- 🚶 **2D 地图到达目标点来回振荡** —— `movePlayerTo` 每帧步长 `moveSpeed * dt` 不封顶，2D 速度提高后会在路径点附近反复越过、永不到达。改为 `Math.min(moveSpeed * dt, remaining)`。
- 👤 **女账号加载男性角色立绘** —— `models.js` 读 `player.gender === 'female'`，但注册接口存的是 `'女'`，永远不匹配。qmap 按 `this._user.gender`（`'女'`/`'female'`）判定，后续 Babylon 战斗场景迁走时再清理 `models.js` 这处。
- 🐺 **`getEnemyZonePool` 越界 zone 未钳位** —— 配置了 `mapEnemyZones` 的地图传入越界 zone 时会绕过钳位直接走兜底分支。改为先钳位再查配置。
- 🐺 **出生列固定抖动可能把怪推出出生点净空区** —— 第 3 列的怪 `x ≥ HOME_CLEAR_X(15)` 的约束被 ±4% 格宽的抖动打破，钳位到下界。
- 🔴 **logout 调用不存在的 saveToServer** —— 改 `saveGameState()`，并加 `_loggingOut` 守卫防 401 递归；`keepalive` 仅用于 beforeunload（64KB 上限）。
- 🔴 **loadFromServer 把 404 当有效存档** —— 非 2xx 显式返回 `success:false`。
- 🔴 **人物面板经验条恒为 0** —— UIManager 更新的是不存在的 `exp/max-exp/exp-bar`，改为真实存在的 `exp-modal/max-exp-modal/exp-bar-modal`；删除其余死 id 写入。
- 🔴 **EventManager 浏览器下引用 process.env** —— 加 `typeof` 守卫。
- **花仙子 enemyTypes name 碰撞** —— 强版改名百花仙子。
- **战斗测试 RNG 抖动** —— 确定性 Math.random + restoreMocks，10/10 稳定。

### 变更
- 🌐 **资源本地化，页面零外网依赖** —— `index.html`/`login.html` 此前从 `cdn.tailwindcss.com`、`cdnjs.cloudflare.com`（font-awesome）、`cdn.babylonjs.com` 加载（Babylon 那行注释写着"测试 PhotoDome"，是临时改动一直没收回去），弱网时 `load` 事件可延迟 15s+ 导致白屏。现全部改为本地：
  - `lib/babylon.cdn.js`：**CDN 当前实际提供的 Babylon 9.39.0 原样下载**（与页面一直在用的字节级一致）。注意本地原有的 `lib/babylon.js` 是 **8.55.1**，与 CDN 差一个大版本，直接切过去等于给所有玩家降级，故没有使用它。
  - `lib/tailwindcss-play.js`：Tailwind Play CDN 运行时（页面用 `tailwind.config` + `<style type="text/tailwindcss">`，预编译成静态 CSS 会改变行为，所以只能本地化运行时本身）。已确认其中不含运行时回连外网的逻辑。
  - `lib/font-awesome/`：`all.min.css` + 全部 webfonts（页面只用 solid，其余一并下载避免 404）。
  - `assets/textures/flare.png`：`battle3d.js`（23 处）和 `map.js`（3 处）所有粒子特效贴图此前硬编码 `assets.babylonjs.com` / `babylonjs-playground.com`——技能/暴击/闪避/护盾破碎/地图雪与灵气，断网时全部没贴图。统一改成本地路径。
  - 新增 `npm run fetch-vendor`（`scripts/fetch-vendor-assets.mjs`）用于以后重新同步，带 sha256 校验输出。
  - 冒烟测试新增硬断言：**任何非本站请求即失败**（`context.route` 拦截），这一断言正是抓出 `flare.png` 外链和文生图 URL 的手段。有头截图验证：Tailwind 样式生效、Font Awesome 197/203 图标渲染（其余为条件隐藏）、Babylon 9.39.0、场景内 4 张 flare 纹理 `isReady()`。
- 📦 **依赖清理：`npm audit` 11 → 0** —— 删除从未被引用的 `node-fetch`；`express` 4.18 → **5.3.0**（4.x 最新版仍带有 critical 的 `proxy-addr`，留在 4.x 无法修复）；`cors` → 2.8.6；`vitest` → 5.1.2。迁移审计：无通配符路由、`req.query` 只读、`res.status` 均为整数、正则路由仍支持。发现并处理一处 Express 5 行为差异：**无 JSON Content-Type 时 `req.body` 为 `undefined`**（v4 为 `{}`），解构会抛 TypeError → 500；`server.js` 加一行兜底为 `{}`，保证是 400 而不是 500。
- 🧹 **删除 ~296 行死代码** —— game.js 中被 combatlogic.js 覆盖的 enemyDefeated/playerDefeated/processBuffs/processBuffDecay 包装器及空 stub、调试残留（I10）。
- 🧹 **删除 3D 地图时代的死代码（探险地图已是 2D 卷轴，Babylon 只留给战斗场景）** —— 全部先做零引用核对（代码 + 测试 + 其他文件）再删，删除后 vitest 502 / API 61 / 冒烟全绿、浏览器实测 0 报错：
  - `map.js`：`generateScrollEnemies`、`initMap`、`movePlayerToEnemy` 及 4 个空分组标题；`forceSpawnQuestBoss` 去掉 Babylon 建模块（见「修复」）。
  - `game.js`：`hideEnemyHealthBars`、`saveUILayout`、`switchToBattleUILayout`。
  - `enemy-models.js`：`cleanupBattleScene`、`createEnemyGroup`（Babylon 版；地图走 qmap 的 `_qmapSpawnEnemy`，战斗场景不调它）。
  - `models.js`：`updateHealthBars` 里的 `isExplorationScene` 分支。
  - `sizes.js`：226 → 142 行。删掉地形/树木/岩石/草/灵石/灵草/建筑/石碑/边界障碍的全部尺寸常量、键盘与点击速度、`AQUA_SHELL_RADIUS`、`PLAYER_HEIGHT_OFFSET`、`FLY_VERTICAL_SPEED`，以及只由它们派生的 `BOUNDARY_RADIUS/TREE_*`。保留 `SKY_SIZE → GROUND_Y / PLAYER_BOUNDARY`（地图坐标基准）、`HEALTH_BAR_Y_*`（战斗血条）、敌人身体尺寸。
  - `qmap.js`：壳上只写不读的 `SKY_SIZE / MAX_FLY_HEIGHT / FLY_VERTICAL_SPEED` 字段。
  - `.gitignore`：已删除的原型页（`qmap-preview.*`、`male-01-cut.webp`、`map-wide.webp`）的过期忽略项。
- **VIP 加成显示一致性** —— getStatsBreakdown 的 final 字段对齐实际生效路径。
- 修复 analyze_balance.js 正则（被 id 字段打断）。
- 更新 remote URL 至改名后的 Endless-Xianxia-Game。

### 测试
- `tests/map/scrollLayout.test.js` +7、`tests/core/SaveMigration.test.js` +2（登录落点 + 刷新敌人）：`getSpawnX(zone)` 三段落点 / 非法 zone 回村口 / 非标准边界等比缩放、每段入口带（第一只怪离登录点 ≥ 10 且左段仍 8 只）、`_recordMapZone`（按 x 算段 / 越界钳位 / 战斗场景·无场景·无 player 不改 / 老存档补字段）、`travelToMap` 重置 `mapZone`、`saveGameState` 在序列化之前记段、`initNewGame` 从 0 开始、`ensureMapState` 对 `mapZone` 的校验（非法删字段 / 老存档不补 / 幂等）、`refreshSceneEnemies` 重建场景且玩家留原地 + 无场景不报错、"刷新敌人"按钮契约（必须调 `refreshSceneEnemies`、不得只调 `generateMiniMap`）。反向验证 8 处：`getSpawnX` 不认 zone → 2 红；中 / 右段不留入口带 → 红；`_recordMapZone` 不看 `_qmap` → 红；`saveGameState` 不记段 → 红；`travelToMap` 不重置 → 红；`SaveMigration` 不校验 → 红；刷新不重建场景 → 红；按钮改回只刷数据 → 红。浏览器实测（隔离实例 + Playwright，4 次登录）：新号村口 → 右段保存重登 x=46.4 → 中段保存重登 x=-32.3 → 切图回村口，每步离最近的怪 13+ 单位；点"刷新敌人"后 24 数据 = 24 渲染体、0 孤儿、玩家留在原地；零报错。
- `tests/combat/battle2d.test.js` 47 例（+15）：灵宠血条颜色与玩家 / 敌人一致、灵力变化发 `battle:energy`（场景没就绪也发）、技能即时反馈（`useSkill` 返回时蓝条已刷、防御姿态 + 护盾同步生效、姿态动画随后播并回原位、场景未就绪回调不丢、重复建场景不重复包装）、飘字锚点在头顶（三种飘字都在血条之上、离躯干远、冲出去时跟着走）、底图加载失败兜底（纯色底 + 角色照常 + `_b2dFitBg` 不崩）、命中即刷血条、空蓝条隐藏（`maxEnergy` 0 / 未定义 / BOSS 100）、站位与体型、立绘朝向（敌人朝左 / 玩家男 3 档镜像 / 女号正面不镜像 / 灵宠 / 剪影兜底 / 表外按朝右）、`ART_FACING` 表覆盖全部 `ENEMY_ART` 且与磁盘文件一一对应 + `artScaleX` 规则、`PetPreview2D.attach` 换 canvas（旧 app 先摘 ticker 再 destroy 且不移除 canvas）、地面层 / 环境粒子（按地图、每帧动）、血条残影时间线（停留 → 追赶 → 隐藏、同帧连刷不打断、主条隐藏跟随、回血不出现、dispose 销毁）。全部反向验证（13 处）：去掉命中即刷 → 红；attach 不关旧 app → 红；去掉空蓝条隐藏 → 红；地面放错层 → 红；粒子不看地图 → 红；残影"不变也隐藏" → 红；残影节点可见性不看主条 → 红；防御回调改回动画后调 → 红；不包装 `useSkill` → 红；飘字锚回躯干 → 红；底图失败不兜底 → 红；不发 `battle:energy` → 红；灵宠血条改回绿 → 红。浏览器实测（隔离实例 + Playwright）：出战 / 休息 / 关闭 / 重开零报错，三种朝向的怪 + BOSS + 灵宠面对面的 `scale.x` 逐一核对，命中那一帧 `bar.ratio === hp/maxHp`，防御按钮点下 `energy 100 → 82 / barRatio 0.82 / defenseActive / shield` 同步生效，受击飘字在头顶线之上，技能后顶栏 HUD 蓝条 `100% → 88%`（文字 `88/100`），灵宠血条 `ff5252` 与玩家 / 敌人相同，火山 / 森林 / 海滩粒子截图。
- 测试用例 354 → 502（新增 AuthPolicy、Progression、SaveMigration、暴伤封顶、突破石境界区间与经济守卫、UIManager exp-modal、属性封顶 critDamage、敌方命中回调真实流程（命中/致死/防御/闪避/暴击/护盾×3/日志去重×3）、副本难度锁、`mapEnemyZones` 引用完整性（3 段/非空/属于该地图/引用存在）+ 真实元数据零错误、卷轴营地布局（`getEnemyZonePool` 配置优先/兜底三等分/过滤不存在的怪/越界钳位；`generateMiniMap` 确定性/种族分区/BOSS 只在右段/出生列净空/边界内/数量守恒）、一次性卡密（生成/兑换/旧格式迁移/并发/撤销）、副本场景壳判断、碰撞按屏幕距离与脚底椭圆、任务 BOSS 召唤不重复注册等）。
- `tests/map/scrollLayout.test.js`：用 `vm` 沙箱加载无 export 的浏览器全局脚本 `map.js`（最小 DOM + 2D context stub 记录绘制调用），直接执行真实的 `generateMiniMap`/`createEnemy`/`getEnemyZonePool`/`renderMiniMap`/`onMiniMapClick`/`highlightMiniMapBoss`/`findPath`/`checkCollision`/`forceSpawnQuestBoss`（53 例）。小地图部分覆盖：背景条/视野框/怪物点/玩家点都画了、BOSS 金 + 精英橙固定色、弹窗隐藏时不绘制但标记脏、点击长条按比例反算 x/z 并钳位到边界、战斗中点击不移动、任务 BOSS 高亮；碰撞部分：屏幕像素距离、脚底椭圆推挤、A\* 真绕路且路径点不落在障碍里；任务 BOSS 召唤：`enemies`/`obstacles` 各只 +1、不另造 Babylon 血条、无 kill_boss 目标 / 已完成 / 已在场景里三种分支。已反向验证：去掉 zone 钳位 → 红；出生列抖动越界 → 红；去掉点击 x 钳位 → 红；隐藏时仍绘制 → 红；BOSS 改红色 → 红；退回重复注册 → 红。
- ✅ **浏览器端冒烟测试 `npm run test:smoke`**（`scripts/smoke-browser.mjs`，Playwright + 本机 Chrome 无头）—— 真实走 注册 → UI 登录 → 剧情dismiss → 3D 战斗场景 → 12 回合点击攻击 → 登出，**任何 `pageerror`/`console.error` 即失败，任何非本站请求即失败**。专门覆盖敌方命中回调三条路径（伤害数字 / 护盾吸收 / 护盾破碎）和日志去重。服务端用 `DATA_ROOT` 指到临时目录，不碰仓库里的真实 users/saves/tokens。已反向验证：注入 `defenseConsumed` 作用域 bug → 红；禁用护盾分支 → 红。连续多次运行稳定通过。
- ✅ **API 端到端测试 `npm run test:api`**（`scripts/e2e-api.mjs`，49 项断言，隔离实例）—— 覆盖 Express 升级最容易出问题的点：静态文件白名单与 MIME（含 woff2/png）、路径穿越、CORS、畸形 JSON → 400、超大 body → 413、无 JSON 头的 POST → 400 而非 500、认证全流程、存档往返与服务端权威 VIP、注销、限流（独立 3/min 实例）。已反向验证：去掉 `req.body` 兜底 → 无 JSON 头的 POST 返回 500。
- `tests/utils/loadRealGame.js`：用 `vm` 加载真实 `game.js`/`battle2d.js`（可控 rAF + 时钟）的共享工具，供 vitest 回归用例直接执行真实实现。（原文写 `battle3d.js`，该文件已在本轮删除，2026-12-16 校正）

### 文档
- `docs/ai-art-prompts.md`（新增）：AI 美术提示词库——地图 ×10 × 3 段、角色男女各 5 档、怪物 ~80 只，附画风规格、分段公式、种族分区表、精英/BOSS 区分方式、处理脚本用法。
- `docs/systems/security.md` 增补「2026-12 安全加固（已落地）」章节，更新已知问题状态与剩余风险。
- `docs/api/rest-api.md` 更新 Base URL、不透明 token、限流与 `serverTime` 说明。
- `docs/systems/balance.md` 新增 v2.5 调整记录（经验曲线表、突破石经济表、暴伤封顶）。

## [历史 Unreleased] - 2026-07

### 新增
- 🎯 **EventManager 事件系统** - 统一的事件管理架构
  - 优先级队列支持（高/中/低）
  - 同步/异步事件派发
  - 一次性监听器（once）
  - 错误隔离机制
  - 53个单元测试
  - 架构设计文档 + 使用示例文档
- 🎵 **AudioManager 事件驱动音频系统** ⭐ 新增 - 自动响应游戏事件播放音效
  - 监听战斗事件（attack/skill/victory/defeat）
  - 智能技能音效选择（根据类型和元素）
  - 自定义音效映射支持
  - 19个单元测试
- 🎵 **悟道秘境音乐** - dungeon_mystical.wav 音效文件
  - 空灵悠远的仙境音效
  - 五声音阶旋律（C-D-E-G-A）
  - 风铃声、仙鹤叫声、悠扬笛声
  - 云雾缭绕的背景音效
  - 30秒循环，2.6 MB

### 测试
- ✅ **165个单元测试** - 战斗系统完整测试覆盖
  - EventManager: 53个测试
  - AudioManager: 19个测试 ⭐ 新增
  - addBattleLog: 7个测试
  - showDamage: 7个测试
  - showEnergyChange: 7个测试
  - showDodge: 9个测试
  - attackEnemy: 8个测试
  - useSkill: 8个测试
  - battleEnd: 13个测试
  - **equipmentSystem: 14个测试** ⭐ 新增（装备系统事件化测试）
  - dungeonCompletion: 14个测试 ⭐ 新增（副本结束bug回归测试）
  - 回归测试: 13个测试
  - 示例测试: 5个测试

### 重构
- 🔄 **战斗系统事件化** - 8个核心战斗函数重构完成
  - `addBattleLog()` → `battle:log` 事件
  - `showDamage()` → `battle:damage` 事件
  - `showEnergyChange()` → `battle:energy` 事件
  - `showDodge()` → `battle:dodge` 事件
  - `attackEnemy()` → `battle:attack` 事件
  - `useSkill()` → `battle:skill` 事件（增强：添加skillTreeType和skillElement）
  - `enemyDefeated()` → `battle:victory` 事件
  - `playerDefeated()` → `battle:defeat` 事件
- 🔄 **装备系统事件化** ⭐ 新增 - 2个装备函数重构完成
  - `equipItem()` → `equipment:equip` 事件
  - `checkAndEquipBetterGearWithPrompt()` → `equipment:check` 事件
- 🔄 **音频系统解耦** ⭐ 新增 - 删除硬编码音效播放
  - 删除 combatlogic.js 中 30+ 行音频代码
  - AudioManager 自动响应事件播放音效
  - 技能音效智能选择（支持skillTreeType和skillElement）

### 文档
- 📚 **重构文档完善** - 详细记录重构过程和经验
  - `REFACTOR_PROGRESS.md` - 进度追踪和统计
  - `EVENT_MANAGER_DESIGN.md` - 架构设计
  - `EVENT_MANAGER_USAGE.md` - 使用示例
  - `TESTING.md` - 测试指南
  - `BATTLE_SYSTEM_REFACTOR.md` - 战斗系统重构计划
  - `REFACTOR_BENEFITS.md` - 重构好处详解 ⭐ 新增

### 技术改进
- 安装 Vitest 测试框架
- 创建测试工具函数（MockFactory）
- 建立可复用的重构模式（平均15分钟/函数）
- 零破坏性修改，完全向后兼容
- 效率提升54%（22分钟 → 10分钟）

## [1.21] - 2026-03-22

### 修复
- 🔐 **修复登录死循环问题** - 清理token后导致的 login ↔ index 循环跳转
  - 问题原因：login.html 只检查 localStorage 有无 token，不验证有效性
  - 解决方案：跳转前先调用 `/api/verify-token` 验证 token
  - 新增 `server.js` - `/api/verify-token` 接口
  - 修改 `login.html` - 验证 token 有效性后再跳转

### 新增
- 🔐 **单点登录系统** - 每个用户只能有一个有效token
  - 登录时自动删除该用户的所有旧token
  - 防止token无限累积（从29个 → 1个）
  - 提升安全性，避免多设备同时登录

### 优化
- 🧹 **Token清理** - 清理tokens.json冗余数据
  - 删除萌萌的28个旧token，只保留最新1个
  - 防止tokens.json无限增长

### 文档更新
- 📚 **文档同步完成** - 确保所有文档与v2.0代码一致
  - 更新6个核心文档（资源系统、图鉴、任务、地图、UI设计）
  - 所有文档添加"最后更新"时间戳
  - CHANGELOG记录完整修改历史

### 技术改进
- 修改 `server.js` - 登录时删除旧token（单点登录）+ 新增token验证接口
- 修改 `login.html` - 跳转前验证token有效性
- 修改 `data/tokens.json` - 清理冗余token数据

## [1.20] - 2026-03-22

### 新增
- 📝 **资源系统统一完成** - v2.0 资源系统重构
  - 删除冗余资源字段：`gold` → `spiritStones`，`wood` 已删除
  - 统一货币系统：所有奖励使用 `spiritStones`（灵石）
  - 图鉴奖励更新：`wood+100` → `herbs+50, spiritStones+100`

### 优化
- 🧹 **删除重复代码** - 移除 `autoPlay` 相关代码（60+ 行）
  - 删除 `toggleAutoPlay()`、`startAutoPlay()`、`stopAutoPlay()` 方法
  - 删除 `timers.autoPlayTimer` 和 `autoCollectTimer`
  - 保留 `autoBattleSettings` 作为唯一自动战斗控制
- 💾 **存档数据清理** - 删除冗余字段，合并资源数据
  - 删除 `resources.gold`、`resources.wood` 字段
  - 删除 `settings.autoPlay`、`settings.autoBattle` 字段
  - 合并 `gold` 到 `spiritStones`
  - 更新三个玩家存档（萌萌、贝贝、亮亮）

### 文档更新
- 📚 **同步所有文档** - 确保文档与代码一致
  - 更新 `resource-system-redesign.md`（资源统一说明）
  - 更新 `collection-system.md`（图鉴奖励）
  - 更新 `main-story.md`（任务模板字段名）
  - 更新 `map-system.md`、`design.md`（UI资源显示）
  - 所有文档添加"最后更新"时间戳

### 技术改进
- 修改 `game-metadata.js` - 全局替换 `gold` → `spiritStones`
- 修改 `dailyQuest.js` - 奖励字段重命名
- 修改 `mainQuest.js` - 奖励字段重命名
- 修改 `collectionSystem.js` - 图鉴奖励改为有用的资源
- 修改 `game.js` - 删除无用资源初始化，删除 `autoPlay` 相关方法

## [1.19] - 2026-03-21

### 新增
- 🎨 **角色立绘系统** - 剧情对话显示角色立绘（145条对话）
  - 10个主要角色：旁白、村长、神秘旅者、师尊、师兄、弟子、长老、故友、天道之音、系统
  - 左侧显示布局：最大高度40vh，最大宽度280px
  - 金色发光边框效果 + 底部渐变透明
  - AI生成立绘：仙侠古风 + 唯美写实风格
  - 总大小：8.7 MB (assets/characters/)
- 🎵 **Web Audio 音效系统** - 程序合成音效，无需外部文件
  - 17个完整音效（战斗9个 + 音乐1个 + 结果7个）
  - 总大小：2.3 MB (assets/audio/)
  - 6层音轨战斗音乐：16秒循环，C-Am-F-G和声
  - 依据 TODO.md 音效生成建议优化时长和参数
  - 打击感提升50%，响应速度提升35%

### 优化
- 🎭 **角色立绘布局** - 从顶部居中改为左侧底部对齐
  - Flexbox 布局：立绘（固定宽度）+ 文本框（自适应）
  - 特效：fadeIn动画、金色光晕、底部渐变透明
- 🎵 **战斗音乐升级** - 从8秒3层升级到16秒6层
  - 主旋律（32小节）+ 高八度泛音 + 低音线（方波）
  + 和弦垫底（C-Am-F-G）+ 多层打击乐 + 弦乐长音
  - 动态变化：高潮段落强度提升30%
- ⚡ **音效时长优化** - 参考 TODO.md 建议缩短核心音效
  - 攻击：0.3s → 0.2s (-33%)
  - 命中：0.2s → 0.15s (-25%)
  - 暴击：0.6s → 0.4s (-33%)
  - 闪避：0.3s → 0.25s (-17%)
  - 护盾破碎：0.5s → 0.2s (-60%)

### 技术改进
- 新增 `audio-synthesizer.js` - Web Audio API 合成器（680行）
  - Float32Array → WAV (PCM 16-bit) 转换
  - 振荡器（正弦波/方波）+ 噪声发生器 + ADSR包络
- 修改 `index.html` - 集成17个本地音效元素
  - 替换外部URL为本地WAV文件
  - 战斗音乐音量0.4（其他1.0）
- 修改 `mainQuest.js` - 角色立绘显示逻辑
  - 改用 `style.display` 替代 `classList` 控制显示
  - 添加 fadeIn 动画触发
- 修改 `game-metadata.js` - 145条对话添加 `speakerImage` 字段

### 文档更新
- 新增 `docs/systems/audio-system.md` - 音效系统完整文档
- 新增 `docs/systems/character-system.md` - 角色立绘系统文档
- 合并5份音效报告到正式文档
- 删除8份临时报告文件

---

## [1.18] - 2026-03-20

### 新增
- 💥 **技能暴击系统** - 所有技能现在可以暴击，使用玩家的暴击率和暴击伤害
  - 技能暴击时显示暴击百分比（如：💥暴击！(+50%)）
  - 调整所有境界技能倍率以保持平衡（武者1.2-1.5x，化神2.5-3.2x）
- 🎁 **非战斗装备获取提示** - 商店购买、合成装备、装备箱开箱时显示对比弹窗
  - 新装备战力更高：显示"获得更好的装备"提示
  - 新装备潜力更高：显示"发现潜力更高的装备"提示
  - 玩家可选择替换装备或放入背包
- 🎒 **背包系统优化** - 背包容量限制和分组显示
  - 背包容量上限：400格（每种装备类型50格 × 8类型）
  - 容量显示：X/400（满时显示红色警告）
  - 装备分组显示：按类型（武器、防具、头盔、靴子、灵宝、法器、护符）分行展示
  - 分页导航：每页显示4种装备类型，支持翻页浏览
  - 新增 `isInventoryFull()`、`addToInventory()`、`getInventoryCapacity()`、`updateInventoryCapacity()` 函数
  - 新增 `updateInventoryPagination()`、`inventoryPrevPage()`、`inventoryNextPage()` 分页函数

### Bug修复
- 🐛 **修复敌人命中判定公式错误** - 敌人反击几乎永远闪避（99.57%闪避率 → 42.75%）
  - 修复 `combatlogic.js:419` 命中判定公式（少乘100）
  - 统一使用 `(enemyAccuracy - finalDodge) * 100` 公式
  - 战斗体验从"基本无敌"恢复为"有来有往"
- 🐛 **修复战斗Tooltip显示不一致** - 战斗场景使用错误公式
  - 删除错误的 `calculateHitChance()` 和 `calculateDodgeChance()` 函数
  - 统一使用 `getActualStats()` 获取实际属性
  - 新增战斗场景暴击率显示
- 🐛 **修复护盾特效固定3秒消失** - 护盾特效应该跟随护盾值
  - 移除固定的3秒定时器
  - 在 `updateHealthBars()` 中动态管理护盾特效
  - 护盾值 > 0 时显示特效，护盾值 = 0 时移除特效
- 🐛 **修复自动装备排序错误** - 按品质和等级排序，而非战力
  - 改为按战力排序，确保选择战力最高的装备
- 🐛 **修复一键合成彩色装备** - 彩色装备（最高品质）不应该参与合成
  - `getCraftableEquipmentIndices()` 跳过彩色装备
  - `performCraft()` 阻止手动合成彩色装备
  - 提示信息明确说明彩色装备无法合成

### 重构
- ♻️ **提取 `clearBattleStates()` 统一函数** - 消除代码重复
  - 统一清理12项战斗临时状态（护盾、免疫、buff等）
  - 战斗胜利/失败/退出时都调用此函数
  - 避免状态残留和不一致
- ♻️ **提取 `calculateEnemyAttack()` 统一函数** - 消除代码重复
  - 统一敌人攻击计算逻辑（44行重复代码）
  - `attackEnemy()` 和 `triggerEnemyCounterattack()` 共用
  - 避免类似bug再次出现

### 平衡调整
- ⚖️ **技能暴击系统v2.4** - 技能可以暴击，但降低倍率保持平衡
  - 武者境：1.3-1.9x → 1.2-1.5x（↓8-21%）
  - 炼气境：2.0-3.0x → 1.4-1.9x（↓30-37%）
  - 筑基境：3.2-4.5x → 1.7-2.2x（↓47-51%）
  - 金丹境：4.8-6.5x → 2.0-2.5x（↓58-62%）
  - 元婴境：6.8-9.0x → 2.3-2.8x（↓66-69%）
  - 化神境：9.5-13.0x → 2.5-3.2x（↓74-75%）

### 文档更新
- 更新 `docs/systems/balance.md` - 新增技能暴击系统v2.4章节
- 删除 `docs/bugs/命中判定Bug修复报告.md` - 已合并到CHANGELOG
- 删除 `docs/bugs/战斗Tooltip和技能暴击问题.md` - 已合并到CHANGELOG
- 删除 `docs/refactor/战斗系统代码重复分析.md` - 已合并到CHANGELOG

---

## [1.17] - 2026-03-15

### 新增
- 🗡️ **灵宝装备** - 修炼辅助型装备槽位，偏向幸运、生命、灵力恢复、速度
- 🔮 **法器装备** - 战斗强化型装备槽位，偏向攻击、防御、生命、暴击率
- 📿 **护符系统** - 原"饰品"槽位改为"护符"，后缀修仙化（灵符、玉佩、护心镜等）
- 🏷️ **装备前缀分级** - 前缀按境界×品质分级（6境界×5品质=30种组合）
  - 武者白色：凡铁剑 → 化神彩色：造化剑
  - 避免低境界出现"鸿蒙"、"太虚"等违和高阶前缀

### 系统改进
- ⚙️ **装备配置中心** - 新增 `equipmentSlotConfig` 统一注册表
  - 将来新增装备只需：① 加一条配置 ② 加一个模板，所有代码自动适配
  - 重构 equipment.js、game.js、mainQuest.js 中40+处硬编码为配置驱动
- 🗺️ **装备栏UI升级** - 从3列×2行（6格）改为4列×2行（8格）布局
- 🖼️ **装备图片预加载优化** - 从配置自动遍历，新增装备无需手动维护
- 🎨 **装备名称修仙化**
  - 靴子：删除"钢靴、水靴、火靴"，改为"飞履、凌空履、踏云靴"等
  - 下裳：删除"皮裤、钢裤、水裤"，改为"仙裳、云裳、灵裙"等
  - 护符：删除"徽章、脚链、手链"，改为"灵符、玉佩、护心镜"等
  - 白色品质统一使用朴素材质前缀（凡铁、青铜、精铁等）
  - 所有前缀避免与资源名（灵木、玄铁、灵石）冲突
- 🔧 **装备图片格式** - 统一从 .png 改为 .jpg

### 新增
- 🦅 **空中敌人系统** - BIRD（雕、鹰、鹤、凤凰、蝙蝠）和 GHOST（幽灵、暗影）类敌人生成在空中
  - 飞行高度随机分布在地面 8-25 单位之间
  - 飞行敌人带有悬浮上下浮动动画
  - 地面玩家不会与空中敌人发生碰撞
  - 飞行中的玩家到达相近高度才能与空中敌人互动

### 系统改进
- 🛡️ **碰撞系统重构** - 玩家点击移动不再能穿过敌人
  - `movePlayerTo()` 从 Babylon.js Animation 改为 requestAnimationFrame 逐帧移动
  - 每帧进行碰撞检测，支持沿障碍物边缘滑动
  - 键盘输入时自动取消正在进行的点击移动
- 🗺️ **小地图扩展** - 从 5x5（25格）扩展到 7x7（49格）
  - 敌人数量从 ~19 增加到 ~43
  - 填充率从 80% 提高到 90%
  - 分布半径调整为 15-160 单位
- 🏃 **小地图点击跑动** - 点击小地图敌人时玩家以跑步速度靠近
- 🎯 **战斗场景优化** - 战斗场景相机拉远，容纳高个子敌人
- 🛑 **战斗敌人静态** - 战斗场景敌人不再旋转和浮动，固定面向玩家
- 🖱️ **战斗悬停提示修复** - 修复战斗场景鼠标悬停敌人不显示属性的问题
- 💚 **血条高度修复** - 血条按敌人类别（人形/兽类/鸟类等）设置不同高度，不再与模型重叠

### 技术改进
- 重写 `movePlayerTo()` - 使用 requestAnimationFrame 替代 Babylon.js Animation，新增 `forceSpeed` 参数
- 新增 `moveAnimationId` 属性 - 用于取消进行中的点击移动
- 修改 `registerObstacle()` - 新增 `isFlying` 和 `height` 参数
- 修改 `checkCollision()` - 支持飞行敌人垂直距离检测
- 修改 `createEnemy()` - 为飞行敌人生成 Y 坐标和 `isFlying` 标记，新增 `baseName` 字段
- 修改 `createEnemyGroup()` (enemy-models.js) - 飞行敌人使用 GROUND_Y + height 定位
- 修改 `animateMap3D()` - 飞行敌人添加悬浮动画
- 修改 `animateBattle3D()` (battle3d.js) - 移除敌人旋转和浮动，改为静态朝向
- 修改 `createHealthBars()` (models.js) - 按敌人类别设置血条高度
- 修改 `createPreGeneratedEnemies()` (map.js) - 按敌人类别设置血条高度
- 修复战斗场景悬停检测 - 使用父级节点链匹配代替名称精确匹配
- 新增 sizes.js 常量: `BIRD_MIN_HEIGHT`, `BIRD_MAX_HEIGHT`, `FLY_COLLISION_THRESHOLD`, `HEALTH_BAR_Y_*`（8种类别）
- 新增 `SIZES.getHealthBarY(category)` 辅助函数

### 文档更新
- 更新 CHANGELOG.md - 记录碰撞系统、飞行敌人、密度扩展、战斗场景优化
- 更新 BALANCE_DESIGN.md - 添加飞行敌人、碰撞系统、血条高度说明
- 更新 MAP_SYSTEM_DESIGN.md - 更新小地图配置
- 更新 README.md - 更新地图系统功能描述

---

## [1.15] - 2026-03-08

### 新增
- 🗺️ **相邻地图移动限制** - 玩家现在只能移动到当前地图的相邻地图
- ✨ **传送点系统框架** - 首次访问地图自动解锁传送点，支持快速旅行
- 🎁 **首次探索奖励** - 首次到达新地图获得100经验和50灵石奖励
- 📊 **地图邻接表系统** - O(1)时间复杂度的地图相邻查询
- 👾 **平原和峡谷敌人配置** - 新增平原(8种敌人)和峡谷(7种敌人)的完整敌人配置

### 系统改进
- 📈 **境界需求调整** - 根据客户需求，调整为线性递进的境界要求
- 🎨 **地图移动UI** - 在世界地图中清晰显示连接路线
- 💬 **错误提示优化** - 移动失败时显示当前可到达的地图列表
- ⚖️ **境界相关敌人分布** - 根据地图境界动态调整Boss/Elite/Normal比例
  - 武者期: 8% Boss, 25% Elite (新手友好)
  - 化神期: 18% Boss, 50% Elite (高难度挑战)
  - 难度随境界平滑递增

### 技术改进
- 新增 `getConnections()` 方法 - 定义地图线性连接
- 新增 `buildAdjacencyMap()` 方法 - 构建邻接表数据结构
- 新增 `isAdjacentMap()` 方法 - O(1)相邻地图检查
- 修改 `travelToMap()` - 新增 `options` 参数支持传送绕过
- 新增 `onMapVisit()` 方法 - 处理首次访问奖励和传送点解锁
- 新增 `teleportToWaypoint()` 方法 - 传送点快速旅行
- 玩家数据结构扩展 - 新增 `inventory.waypoints` 数组
- 修改 `createEnemyDistribution()` - 根据地图境界调整敌人分布比例
- 扩展 `mapEnemyMapping` 配置 - 新增平原和峡谷的敌人列表

### Bug修复
- 🐛 **修复平原和峡谷无法生成敌人** - 添加缺失的敌人配置到 `game-metadata.js`
- 🐛 **修复敌人分布比例固定** - 实现境界相关的动态分布

### 文档更新
- 更新 TODO.md - 记录境界需求变更历史和原因
- 新增设计变更日志部分 - 记录客户需求变更
- 新增 MAP_SYSTEM_DESIGN.md - 完整的地图系统设计文档
- 更新 DOCUMENTATION.md - 添加地图系统文档索引

### API 变更
- `travelToMap(targetMapType, options)` - 新增第二个参数
  - `options.bypassAdjacentCheck` - 是否绕过相邻检查（默认false）
  - `options.teleportType` - 传送类型（'waypoint'/'item'/'admin'/null)

### 向后兼容
- ✅ 老玩家数据自动迁移，无需手动操作
- ✅ 起始地图传送点自动解锁
- ✅ 现有游戏功能不受影响

### 测试
- ✅ 相邻地图移动限制正常工作
- ✅ 传送系统绕过检查成功
- ✅ 首次访问奖励正确发放
- ✅ 老存档数据迁移正常
- ✅ 平原和峡谷能正常生成敌人
- ✅ 境界相关敌人分布正确

## [1.14] - 2024-03-07

### 新增
- ⭐ **平衡性设计文档** (BALANCE_DESIGN.md) - 详细的属性成长和战斗计算文档
- 敌人属性随机浮动机制 (±15%)，提高游戏趣味性

### 优化
- ⚖️ **重大平衡性调整** - 敌人属性成长从倍数增长改为线性增长
  - 旧公式: `hp = baseHp × level × eliteBonus` (指数增长)
  - 新公式: `hp = (baseHp + (level-1) × baseHp × 0.5) × randomFactor × eliteBonus` (线性增长)
- 降低精英怪加成: 1.5倍 → 1.25倍
- 提升击杀后HP恢复: 20% → 35% 最大HP
- 玩家现在可以连续战斗2-3个敌人而不需要频繁回复

### 文档更新
- 新增 BALANCE_DESIGN.md - 包含完整的平衡性分析和调整指南
- 更新 DOCUMENTATION.md - 添加平衡性文档索引

### 影响
- 修复了2级玩家打2级敌人损失超过50% HP的问题
- 敌人成长曲线与玩家保持一致
- 精英怪仍然具有挑战性但不会过于强力
- 整体游戏难度更加合理流畅

## [1.13] - 2024-03-07

### 新增
- 技能图标检查工具 (skill-image-check.html)
- 技能系统完善

### 优化
- 技能系统性能优化
- UI响应速度提升

### 修复
- 修复技能释放时的动画延迟
- 修复部分界面显示问题

## [1.12] - 2024-03-06

### 新增
- 装备强化系统
- 精炼等级显示

### 优化
- 3D场景渲染性能
- 减少内存占用

### 修复
- 修复装备属性计算错误
- 修复存档加载问题

## [1.11] - 2024-03-05

### 新增
- 技能树系统
- 24个技能树 (6境界 × 4系)
- 96个技能等级
- 技能特效与音效

### 优化
- 战斗平衡性调整
- 技能伤害计算优化

### 修复
- 修复技能冷却时间错误
- 修复技能解锁条件判断

## [1.10] - 2024-03-04

### 新增
- 用户注册与登录系统
- Token认证机制
- 密码加密存储 (bcrypt)
- 云端存档功能
- 管理员权限系统

### 优化
- 服务器性能优化
- 数据存储结构优化

### 修复
- 修复用户数据丢失问题
- 修复跨域请求问题

## [1.09] - 2024-03-03

### 新增
- 初始版本发布
- 基础战斗系统
- 回合制战斗机制
- 3D场景搭建 (Babylon.js)
- 玩家角色模型
- 敌人模型与AI
- 基础UI界面
- 资源系统 (木材、铁矿、水晶)
- 自动资源采集
- 装备系统基础
- 商店系统

### 技术栈
- 前端: HTML5, CSS3, JavaScript, Babylon.js, Tailwind CSS
- 后端: Node.js, Express.js
- 数据存储: JSON文件系统

## [未发布]

### 计划功能
- [ ] 多人在线对战
- [ ] 公会系统
- [ ] 副本系统
- [ ] 成就系统
- [ ] 排行榜
- [ ] 更多技能和装备
- [ ] 移动端适配
- [ ] 音效系统完善
- [ ] 国际化支持

---

## 版本说明

- **主版本号**: 重大架构改变或不兼容的API修改
- **次版本号**: 向下兼容的功能性新增
- **修订号**: 向下兼容的问题修正

## 标签说明

- `新增` - 新功能
- `优化` - 现有功能的改进
- `修复` - Bug修复
- `移除` - 移除的功能
- `弃用` - 即将移除的功能
- `安全` - 安全相关的修复

---

**维护者**: 无尽战斗开发团队
