# 音效系统

**版本**: v2.3
**最后更新**: 2026-12-20

---

## 概述

无尽修仙游戏采用 **Web Audio API 程序合成** 音效系统，无需外部音频文件，所有音效实时生成。

---

## 音效清单（20个）

### 战斗音效（3个）

| ID | 文件名 | 时长 | 描述 | 生成方法 |
|----|--------|------|------|----------|
| `attack-sound` | attack_sword.wav | 0.2s | 挥剑攻击 | 扫频正弦波（200-1000Hz）+ 噪声 |
| `hit-impact-sound` | hit_impact.wav | 0.15s | 命中反馈 | 短促噪声 + 低频冲击（80Hz） |
| `critical-explosion-sound` | critical_explosion.wav | 0.4s | 暴击爆炸 | 宽频噪声 + 低频扫频 + 高频嘶鸣 |

### 技能音效（7个）

| ID | 文件名 | 时长 | 描述 | 生成方法 |
|----|--------|------|------|----------|
| `skill-0-sound` | skill_cast.wav | 0.5s | 技能释放（通用） | 上升扫频（300-1200Hz）+ 二次谐波 |
| `skill-1-sound` | element_burst.wav | 0.8s | 元素爆发（火） | 多层噪声 + 频率调制 |
| `skill-2-sound` | skill_ice.wav | 0.5s | 冰系技能 | 高频清脆 + 噪声 |
| `skill-3-sound` | skill_thunder.wav | 0.5s | 雷系技能 | 随机噼啪 + 嗡鸣 |
| `skill-defense-sound` | skill_defense.wav | 0.6s | 防御技能 | 低频嗡鸣（150Hz）+ 金属共鸣（650Hz） |
| `skill-heal-sound` | skill_heal.wav | 0.8s | 恢复技能 | C大调和弦（C-E-G，523-659-784Hz） |
| `skill-special-sound` | skill_special.wav | 0.5s | 特殊技能（风） | 宽频扫频（1000-3000Hz）+ 风声 |

### 战斗反馈音效（3个）

| ID | 文件名 | 时长 | 描述 | 生成方法 |
|----|--------|------|------|----------|
| `dodge-sound` | dodge_whoosh.wav | 0.25s | 闪避成功 | 高频扫频（800-2000Hz）+ 噪声 |
| `shield-break-sound` | shield_break.wav | 0.2s | 护盾破碎 | 高频噪声 + 金属调频（1000-3000Hz） |
| `enemy-death-sound` | enemy_death.wav | 0.8s | 敌人死亡 | 下降音调（300-80Hz）+ 低八度 |

### 战斗结果音效（2个）

| ID | 文件名 | 时长 | 描述 | 生成方法 |
|----|--------|------|------|----------|
| `victory-sound` | victory.wav | 1.5s | 胜利 | 上升音阶（C-E-G-C）+ 和弦 |
| `defeat-sound` | defeat.wav | 1.5s | 战败 | 下降音阶 + 不协和音程 |

### 背景音乐（2个）

| ID | 文件名 | 时长 | 描述 | 特点 |
|----|--------|------|------|------|
| `battle-music` | battle_music.wav | 16s | 战斗音乐（循环） | 6层音轨，32小节，C-Am-F-G和声 |
| `battle-end-sound` | battle_end.wav | 1.0s | 战斗结束 | 凯旋音效（G-C-E-G-C） |

### 系统音效（3个）

| ID | 文件名 | 时长 | 描述 | 生成方法 |
|----|--------|------|------|----------|
| `levelup-sound` | levelup.wav | 1.2s | 角色升级 | 凯旋上升和弦（C-E-G系列） |
| `craft-success-sound` | craft_success.wav | 0.6s | 合成成功 | 清脆叮咚双音（C6-E6） |
| `craft-fail-sound` | craft_fail.wav | 0.4s | 合成失败 | 低沉嗡鸣（150Hz） |

---

## 战斗音乐详解

### 16秒循环结构

**A段（0-8秒）**:
- 主旋律上升（G→E）
- 和弦：C → Am
- 氛围铺垫

**B段（8-16秒）**:
- 主旋律下降（E→G）
- 和弦：F → G
- 回归平稳

**C段（16-24秒）- 高潮**:
- 主旋律高点（G→G高八度）
- 强度提升30%
- 张力最大

**D段（24-32秒）**:
- 主旋律回归（E→F）
- 和弦解决
- 平稳过渡到循环

### 6层音轨

1. **主旋律**: 32小节仙侠风格（G A C D E D C A...）
2. **高八度泛音**: 增加亮度
3. **低音线**: 方波八度跳跃（更有力）
4. **和弦垫底**: C-Am-F-G 经典和声
5. **多层打击乐**: Kick + Snare + Hi-hat
6. **弦乐长音**: 渐入渐出氛围音

---

## 技术实现

### 合成原理

所有音效使用 **Web Audio API** 程序合成：

```
振荡器（Oscillator）
  ├── 正弦波（Sine）
  ├── 方波（Square）
  └── 锯齿波（Sawtooth）
      ↓
噪声发生器
  └── 白噪声（White Noise）
      ↓
包络控制（ADSR）
  ├── Attack（起音）
  ├── Decay（衰减）
  ├── Sustain（持续）
  └── Release（释放）
      ↓
输出（AudioContext.destination）
```

### 代码示例

```javascript
// 挥剑攻击音效
function generateSwordSwing(duration = 0.2) {
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate;
        const freq = 200 + 800 * (t / duration);  // 扫频
        const envelope = Math.exp(-t * 20);       // 包络
        const noise = (Math.random() * 2 - 1) * 0.3;
        const oscillator = Math.sin(2 * Math.PI * freq * t);
        data[i] = (oscillator + noise) * envelope * 0.5;
    }
}
```

### WAV转换

```javascript
// Float32Array → WAV（PCM 16-bit）
function float32ArrayToWav(audioData) {
    // 写入 WAV 头
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataLength, true);
    writeString(view, 8, 'WAVE');
    // ... 完整实现见 audio-synthesizer.js
}
```

---

## 使用指南

### HTML配置

```html
<!-- 战斗音效 -->
<audio id="attack-sound" preload="auto" volume="1" loop="false">
    <source src="assets/audio/attack_sword.wav" type="audio/wav">
</audio>

<!-- 背景音乐 -->
<audio id="battle-music" preload="auto" volume="0.4" loop="true">
    <source src="assets/audio/battle_music.wav" type="audio/wav">
</audio>
```

### JavaScript调用

```javascript
// 播放音效
this.audioSystem.playSound('attack-sound', 1, 200);

// 播放战斗音乐（循环）
this.audioSystem.playSound('battle-music', 0.4);

// 停止音乐
this.audioSystem.stopBattleMusic();
```

---

## 音量配置

`audio.js::AudioSystem.playSound / playSkillSound` 按 `persistentState.settings.audio` 缩放（2026-12-20 S2 落地；设置弹窗：头像菜单 → 设置）：

| 音效类型 | 来源 | 默认 | 说明 |
|---------|------|------|------|
| 战斗音乐 `battle-music` | `settings.audio.bgmVolume` | 0.25 | 技能语音播放期间压到 30%（`SkillVoicePlayer`），结束恢复 |
| 其它音效 / 技能音效 | `volume × sfxVolume / 0.8`（`playSkillSound` 直接 = `sfxVolume`） | `sfxVolume` 0.8 | 0.8 是默认基准 → 不调设置时和以前完全一样（系数 1） |
| 大地图章节 BGM / 战斗 BGM（MapBgm） | `settings.audio.bgmVolume` | 0.25 | 2026-12-22 起全部 BGM（`battle-music` / `battle-1..6` / 副本 4 键 / `map-bgm-*-ch1..3`）都走同一缩放路径（`audio.js::playSound` 特判 `MapBgm.isBgmId(id)`），loop 与否也按 id 判定 |
| 技能名语音 | `settings.audio.voiceVolume` / `voiceRate` | 1.0 / 1.05 | `voiceMode: 'off' \| 'tts' \| 'clip' \| 'both'`，默认 `'tts'` |

没有 `settings.audio`（老存档且服务端 `/api/metadata` 还是旧表时）→ 一律按老行为（BGM `playSound` 默认 0.25、SFX 原音量）。老存档正常情况下由 `game.js::_ensureAudioSettings()` 在 `loadGame` 里按 `metadata.player.defaultSettings.audio` 逐键补默认。

---

## 大地图章节 BGM + 战斗 BGM（MapBgm，2026-12-22 落地）

> **素材**：`assets/audio/map/` 30 首（10 张野外图 × 3 章）+ `assets/audio/battle/` 10 首（通用随机池 `battle-1..6` + 副本专属 4 首），全部 [Soundimage.org](https://soundimage.org/) 免费商用曲（Eric Matyas），**署名要求见 README.md「音乐」一节与两个目录的 README**。约 137MB、`preload="none"`（不进对应场景不拉流）。
> **实现**：`src/audio/MapBgm.js`（经典脚本挂 `window.MapBgm`，`window.mapBgm` = 实例；`tests/audio/MapBgm.test.js` 锁契约）。

### id 约定与 `<audio>` 元素

- 章节曲：`map-bgm-<mapType>-ch<1..3>`（`mapType` = `metadata.mapChapters` 的 10 个键；宗门无 BGM、未配章节的图静默）。
- 战斗：`battle-1..6`（野外随机池，连场避开上一首）、`battle-forest / battle-lava / battle-mine / battle-mystical`（副本专属，`MapBgm.DUNGEON_BATTLE` 映射）。`index.html` 里 40 个 `<audio preload="none" loop="true">`。

### 接线（谁在什么时候调什么）

| 时机 | 调用 | 行为 |
|---|---|---|
| 登录落在野外 / 切图 / 退战斗回地图（`restoreMapScene`） | `game.js` ×2 + `map.js::restoreMapScene` → `mapBgm.playMap(this)` | 按当前图 + 章节播章节曲；宗门 / 未配图 → stop 静默；幂等（同图同章不重头） |
| 切章（`mapChapter.js::switchChapter`） | `mapBgm.playMap(this)` | 不同章 id 不同 → 平滑换曲 |
| 开战（`battle2d.js::createBattleScene`） | `mapBgm.playBattle(dungeonId \|\| null)` | 副本 → 专属曲；野外 → 随机池挑一首（避开上一首）；先停地图曲 |
| 退战斗 | `audio.js::stopBattleMusic` | 停 `battle-music` + 战斗池 + 副本 4 键；`window.mapBgm.stopAll()` 兜底 |
| 音量设置变更（`game.js::_ensureAudioSettings` 附近） | `mapBgm.setVolumeSettings(audio)` | 正在播的元素实时改 volume；非法回落 0.25 |

### 与旧副本音乐（dungeon.js）的关系

- `dungeon.js::playDungeonMusic` 旧 wav（`dungeon_forest / lava / mine / mystical.wav`，和新 ogg 是**同一批旋律**）在 MapBgm 已加载时**只停不播**（守卫 `if (window.MapBgm) return`）——否则两首一起响。
- MapBgm 未加载（老缓存）→ 旧行为原样：`dungeon.js` 照播旧 wav、`createBattleScene` 照播 `battle-music`。

### 已知遗留

- `dungeon_*.wav` 4 首（约几 MB）在 MapBgm 已加载时是死资产（仅作老缓存兜底）。删除需连带 `dungeon.js::initDungeonMusic` 与 dungeon.test.js 的 Audio 桩，本轮不动。

---
## 技能释放音效与技能名语音（设计，2026-12-19；2026-12-20 已落地）

> 状态：**S1 音效修复 + S2 语音 TTS 已落地**（`c204553` + 2026-12-20 提交）；**S5 每技能音效已落地**（2026-12-21，见 battle-presentation.md §十三）；**S6a 男女声 + 台词 + 喝声层接口已就位**（2026-12-21，§十四：`voiceKey` 按性别拼 clip 路径、念名 2026-12-23 起 24 技能全开（普攻除外，见 battle-presentation.md §十六）、`GruntBank` 喝声层（已收敛为只普攻播；**2026-12-30 真人素材入库**：attack 男女各 3 条已登记清单，defense / recovery / special 仍静默））。回答「技能释放能不能播放技能释放的声音，比如读技能名称，或者特定技能声音，怎么设计」。
> 现有 `battle:skill` 链路已能播通用技能音效；本方案在其上补**技能名语音通道**与**每技能专属音效配置**。
> **2026-12-20 更新**：本节已并入 [战斗表现设计](./battle-presentation.md)（§三 音效修复 / §四 语音通道 / §六 分步落地 S1~S5 / §九 S2 实施记录），那边补了现状审计的数字（`recovery` 键缺失、6 个 wav 零引用、mixkit 死配置）、TTS 现实约束和实机抓到的 2 个 bug。**以 battle-presentation.md 为准**，本节保留作原始设计记录。
> 与原设计的差异（实施时修正）：① `SkillVoicePlayer` 是 ESM（`src/audio/`，`AudioManager.js` import），不是挂 `window` 的经典脚本；② 配置放 `src/combat/SkillFx.js::SKILL_FX[imageId]`（不在 `realmSkills` 上加字段——`realmSkills` 的线性未验证，不动它）；③ payload 多了 `voice`（`SKILL_FX.voice === true`）和 `manual`（`useSkill(type, { manual })` 缺省 true，程序调用传 false 不朗读）两个字段；④ 横幅监听在 `initAfterLogin` 显式绑（见 battle-presentation.md §五）。

### 现状（已具备）

- `combatlogic.js::useSkill`（`_useSkillImpl`）在扣灵力、`_beginCombatTurn()` 之后、伤害计算之前发出 `battle:skill` 事件，payload：
  `{ skillType, skillId, skillName, energyCost, soundUrl, skillTreeType, skillElement, timestamp }`。
  `skillName` 取技能 `baseDisplayName`；`soundUrl` 取等级配置里的 `soundUrl`（没有则 `null`）。
- `AudioManager` 监听 `battle:skill`：
  1. payload 有 `soundUrl` → `audio.js::playSkillSound(soundUrl)`；
  2. 否则按 `skillTreeType`（defense / heal / special / attack）和 `skillElement`（fire / ice / thunder / 默认）
     回退到 `skill-defense-sound` / `skill-heal-sound` / `skill-special-sound` / `skill-1|2|3|0-sound`。
- 目前**没有**朗读技能名（无 `speechSynthesis` 实现），也**没有**按 `skillId` 的每技能专属音效表。
- 现有契约由 `tests/audio/AudioManager.test.js` 与 `tests/combat/combatlogic.test.js` 锁定，增量改动不得破坏。

### 1. 两条独立通道

| 通道 | 内容 | 行为 |
|---|---|---|
| **SFX 技能释放音效** | 技能释放声、元素爆裂、治疗/护盾声 | 短、即时，可与命中 / 暴击音效叠加 |
| **Voice 技能语音** | 朗读技能名（TTS）或预录台词 | 独占通道，同一时间只播一条；播放时压低 BGM（如 30%），结束 / 出错 / 超时恢复 |

语音不进 `playSound` 的 `<audio>` 元素池，避免自动战斗连续放技能时语音互相打断或重置 BGM。

### 2. 数据配置：`game-metadata.js` 的 `realmSkills` 是唯一来源

解析优先级固定为：**等级配置 > 技能树配置 > 类型 / 元素默认音效 > 静默回退**。

| 字段 | 位置 | 说明 |
|---|---|---|
| `soundUrl` | 等级（现有） | 预录技能释放 SFX URL，优先级最高 |
| `voiceLine` | 技能树 / 等级 | 朗读文本；缺省用 `baseDisplayName` |
| `voiceKey` / `voiceUrl` | 技能树 / 等级 | 预录语音；约定路径 `assets/audio/voice/skills/{voiceKey}.mp3` |

示例：

```js
{
  id: 'purple_flame_palm',
  baseDisplayName: '紫焰掌',
  type: 'attack',
  voiceLine: '紫焰掌',
  voiceKey: 'purple_flame_palm',
  levels: [
    {
      name: '紫焰掌 Lv1',
      energyCost: 20,
      soundUrl: 'assets/audio/skills/purple_flame_palm.mp3'
    }
  ]
}
```

`battle:skill` payload 只需**增量**补 `voiceLine`、`voiceUrl`（或 `voiceKey`），现有字段与顺序语义保持不变。

### 3. 设置项（持久化在 `persistentState.settings.audio`）

```js
audio: {
  bgmVolume: 0.25,
  sfxVolume: 0.8,
  voiceVolume: 1.0,
  voiceMode: 'tts',   // 'off' | 'tts' | 'clip' | 'both'；默认建议 'tts'，补齐预录素材后可改 'both'
  voiceRate: 1.05
}
```

- 老存档缺字段时由默认值合并补全（`SaveMigration` 或读档合并）。
- 语义：`off` 完全不朗读；`clip` 只在有预录语音时播；`tts` 无预录时用 TTS；`both` 优先预录、缺失回退 TTS。
- 设置弹窗增加：音效音量、语音开关与音量、语速。

### 4. 模块划分

```
combatlogic.useSkill()
  └─ emit('battle:skill', {...})
       └─ AudioManager.resolveSkillAudio(payload)
            ├─ SFX   → audioSystem.playSkillSound / playSound（现有逻辑保持）
            └─ Voice → SkillVoicePlayer（新增 src/audio/SkillVoicePlayer.js）
```

`AudioManager` 只做事件解析与分发；语音播放抽到 `src/audio/SkillVoicePlayer.js`
（`window.SkillVoicePlayer` + `module.exports` 双导出，登记 `eslint.config.js` 白名单）：

- `speak(text, { volume, rate })`：`speechSynthesis.speak(new SpeechSynthesisUtterance(text))`，`lang='zh-CN'`；
  播新语音前 `cancel()` 上一条
- `playClip(url)`：播放预录语音，失败按 `voiceMode` 回退 TTS
- `stop()` / `isPlaying()`
- `onstart` 时通知 `AudioManager` 压低 BGM，`onend` / `onerror` 恢复；另加**超时兜底**，防止语音卡住导致 BGM 一直小声
- 单通道策略：新语音直接覆盖旧语音（不排队），自动战斗不会积压

`audio.js::AudioSystem` 继续只负责实际音频元素播放（`playSound` / `playSkillSound`），保持可被 mock 测试的结构。

### 5. 触发时机与约束

- 保持 `battle:skill` 现有发射时机（`_beginCombatTurn()` 之后、伤害计算之前）；
- 语音可延迟约 100–150ms，让技能释放 SFX 先出声，再与伤害 / 命中动画叠加；
- 多敌人模式 `useSkillMultiEnemy` 必须统一走同一个事件出口，不单独写播放逻辑；
- 浏览器（Chrome / Safari）要求用户手势后才能播放：首次点击 / 开始游戏时做一次解锁；
- 普通攻击不朗读（避免每次出手都读）；自动战斗限制最小间隔（如 1.5s）或默认仅手动释放朗读；
- 没有 `speechSynthesis` 时静默降级：只播 SFX，不报错。

### 6. 测试计划

- `tests/audio/AudioManager.test.js`：`battle:skill` 带语音字段时调用语音通道；`voiceMode='off'` 不调用；
  有 `soundUrl` 时优走自定义；无 `soundUrl` 时类型 / 元素回退保持现状。
- 新增 `tests/audio/SkillVoicePlayer.test.js`：mock `speechSynthesis` 验证文本、`lang='zh-CN'`、取消上一条、
  BGM 压低与恢复、异常 / 超时恢复、无 API 降级。
- `tests/combat/combatlogic.test.js`：`battle:skill` payload 增量字段 `voiceLine` / `voiceUrl` 契约。

### 落地顺序

1. 先做 **TTS 朗读技能名 + 设置开关**（改动小、马上能听到）；
2. 再补 `SkillVoicePlayer` 单通道、压低 BGM、超时兜底；
3. 最后给核心技能补预录语音与 `voiceUrl` 映射，TTS 只作缺省回退。

---

## 文件信息

- **总文件数**: 20个 WAV 文件
- **总大小**: 2.5 MB
- **音质**: 44.1kHz, 16-bit, 单声道
- **格式**: WAV（PCM）
- **位置**: `assets/audio/`

---

## 参考资料

- **TODO.md** - 音效生成原理（第274-550行）
- **audio-synthesizer.js** - Web Audio API 合成器实现
- **assets/audio/README.md** - 音效文件清单
- 生成脚本 `generate-audio-files.js`（项目根目录）；本文的参数表即脚本配置的说明

---

## 更新历史

### v2.5 (2026-12-21)
- ✅ S6a（详见 `battle-presentation.md` §十四）：`SKILL_FX[].voiceUrl` → `voiceKey`（表现层 `SkillVoicePlayer.clipUrlFor` 按玩家性别拼 `skills/{m|f}/<key>.mp3`，逻辑层不知道性别）+ 24 句 `voiceLine`；念名 2026-12-23 起 24 技能全开（普攻除外）；2026-12-30 起语音贴技能动画节奏（clip 变速不变调 + 手动跳节流，见 battle-presentation.md §十四）；2026-12-31 战斗喊话（BarkBank，enter/win/lose/leave 四池 + 怪物池，13 条真人 wav 登记、缺口 TTS）与宠物语音（PetVoiceBank，5 只全 TTS）接线完成（§二十）；新模块 `src/audio/GruntBank.js`（喝声层清单 + 随机选，`AudioManager.playGrunt` 每次普攻播（2026-12-23 收敛），素材缺则静默；**2026-12-30 attack 男女各 3 条真人录音已入库并登记**（`scripts/audio/import-voice.mjs` 一键入库））；S5 的 SAPI wav 换 edge-tts mp3 占位

### v2.4 (2026-12-21)
- ✅ S5 落地（详见 `battle-presentation.md` §十三）：`assets/audio/voice/skills/skill-<id>.wav` ×24（SAPI 预录，`SKILL_FX[].voiceUrl`）+ `assets/audio/skills/skill-<id>.wav` ×24（程序合成每技能音效，`SKILL_FX[].soundId = skill-sfx-<id>` → `index.html` `<audio>` + `AudioManager.knownSkillSounds`）；本节「原始设计」里的 `voiceKey` / `soundUrl` / mp3 约定未采用，实际字段与路径以 battle-presentation.md 为准

### v2.3 (2026-12-20)
- ✅ 技能名语音落地：`src/audio/SkillVoicePlayer.js`（TTS / clip 双源、单通道、1.5s 节流、BGM 压低 30% + 恢复到 `getBgmVolume()`、超时兜底）+ `AudioManager` 语音通道（120ms 延迟、`voice && manual` 门）+ `settings.audio`（`voiceMode / voiceVolume / voiceRate / bgmVolume / sfxVolume`，老存档 `_ensureAudioSettings` 补默认）+ 设置弹窗（头像菜单 → 设置）
- ✅ `AudioSystem.playSound / playSkillSound` 音量按 `settings.audio` 缩放（§音量配置 重写）
- 📝 「音量配置」原表（BGM 0.4 / 其它 1.0）描述的是 `AudioSynthesizer` 死代码的参数，不是运行时行为；已改为实际来源

### v2.2 (2026-12-19)
- 📝 新增「技能释放音效与技能名语音」设计稿：SFX / Voice 双通道、`realmSkills` 音频字段、`voiceMode` 设置、`SkillVoicePlayer` 职责与测试计划（仅文档，未改代码）

### v2.1 (2026-03-21)
- ✅ 新增3个技能类型专属音效：防御、恢复、特殊
- ✅ 技能音效智能分类：按技能类型和元素选择
- ✅ 战斗背景音乐音量优化：0.4 → 0.2
- ✅ 总计20个完整音效

### v2.0 (2026-03-21)
- ✅ 战斗音乐升级：8秒 → 16秒，3层 → 6层
- ✅ 所有音效按 TODO.md 建议优化时长
- ✅ 新增7个缺失音效（命中、暴击、闪避、护盾、死亡等）
- ✅ 总计17个完整音效

### v1.0 (2026-03-20)
- 初始音效系统实现

---

**维护者**: 开发团队
**相关系统**: [战斗系统](./balance.md) | [技能系统](./skill-system.md)