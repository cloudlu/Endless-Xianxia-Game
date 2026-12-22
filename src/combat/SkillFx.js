/**
 * SkillFx - 技能表现配置表（每技能的运动模式 / 元素 / 音效 / 语音）
 *
 * docs/systems/battle-presentation.md §一.2 / §三.3（2026-12-20）/ §十三（S5 预录语音 + 每技能音效，2026-12-21）。
 *
 * 为什么要有这张表：之前技能没有自己的「身份」——表现全靠 type（4 种）+ effectColor 反推的元素（4 种）猜，
 * 24 个技能只有 4×4 种表现；音效 fallback 还写错了一个键（recovery 匹配不到 heal → 6 个恢复技能没有一个播治疗音）。
 * 这张表按 imageId（= realmSkills[].baseImageId = qart.js::SKILL_ART 的键）给每棵树**显式**的表现配置，
 * 与数值配置（realmSkills[].levels[]）分离：调平衡不碰表现，换表现不碰数值。
 *
 * 消费方：
 *  - combatlogic.js::useSkill：查表 → battle:skill payload 带 imageId / soundId / motion / voice / voiceLine / voiceKey
 *  - realmSkillSystem.js：getCurrentSkill / getEquippedSkills 的 soundId 字段（替代原 mixkit 外链 soundUrl）
 *  - battle2d.js（S3）：playSkillAnimationByMotion(motion, fx, …) 按 motion 分发技能动画；非伤害技能 playCastAnimation(motion, fx, …)
 *  - battle2d.js（S4b）：MOTION_FX[motion] 默认层 + fx.fxKey 专属层 → qart.js::FX_ART 光效贴图（spawnFx）
 *  - src/audio/AudioManager.js（S6a）：scheduleSkillVoice 用 voiceKey + 玩家性别 → SkillVoicePlayer.clipUrlFor；喝声层按 type → GruntBank
 *
 * 纯数据 + 纯函数、不碰 PIXI / DOM、经典脚本挂 window（index.html 用 <script src>，与 EnemyScaling.js 同位）。
 */
class SkillFx {
    static MOTIONS = ['melee', 'projectile', 'rush-multi', 'sword-rain', 'cast-aura', 'cast-heal', 'cast-self'];

    /**
     * key = imageId。字段：
     *  - motion   运动模式（MOTIONS 之一）
     *  - element  显式元素（爆点着色 / createSkillBurstEffect / S5 每技能音效的音色），不再从 effectColor 反推
     *  - soundId  释放音效 = index.html 里 <audio id>（本地 wav，零外网依赖）。S5 起每技能专属 'skill-sfx-<imageId>'
     *             （assets/audio/skills/skill-<imageId>.wav，scripts/audio/gen-skill-sfx.mjs 合成）；
     *             旧的 7 个共享 id（skill-heal-sound 等）保留作 AudioManager 的 type / element fallback
     *  - voice    是否念技能名（S2 语音通道）。S6a 起**只有 7 个大招 true**（13 / 16 / 17 / 19 / 21 / 22 / 24：每系最高阶 + 攻击系多 2 个高阶），其余 false = 只喝声；普攻 false
     *  - voiceKey 预录念白键（S6a）→ 表现层 SkillVoicePlayer.clipUrlFor(voiceKey, 玩家性别) 拼
     *             assets/audio/voice/skills/{m|f}/<voiceKey>.mp3；null = 走 TTS。逻辑层不知道性别（不读 _user），只发 key
     *  - voiceLine 念白文本 = TTS 韵律文本（！重读 / ……拖尾 / 。平收）= 横幅文字（battle2d-ui 显示时去标点）。
     *             男女同文异演（横幅单一来源）。缺省回退 baseDisplayName
     *  - fxKey    光效贴图键（S4b：专属层，值不带 fx- 前缀 = qart.js::FX_ART 的 fx-<key>；null = 只放 motion 默认层）
     *             挂点见 battle2d.js::B2D.FX_ANCHORS（torso / head / feet）；专属层不 tint（C 层画的是专属主体）
     *
     * 喝声层（S6a，每次释放都播、与 voice 无关）：src/audio/GruntBank.js 按 type（attack / defense / recovery / special）
     * 随机播 assets/audio/voice/grunt/{m|f}/{type}-{n}.wav（真人录音，素材可缺，没登记就静默）。
     *
     * 音效矩阵见 battle-presentation.md §三.3 / §十三；语音与喝声见 §十四；运动模式见 §一.1。
     */
    static SKILL_FX = {
        // 普攻（不念名、不放专属层、走共享挥剑音；喝声层仍按 attack 播——见 GruntBank）
        0:  { motion: 'melee',       element: null,      soundId: 'attack-sound', voice: false, voiceKey: null,    voiceLine: null,     fxKey: null },

        // ---- 攻击系（imageId 1 / 5 / 9 / 13 / 17 / 21）：voice=true 只有 13 / 17 / 21（大招念名），其余只喝声 ----
        // voiceKey → 表现层 SkillVoicePlayer.clipUrlFor(voiceKey, gender) 拼 assets/audio/voice/skills/{m|f}/<key>.mp3（S6a）
        // voiceLine → TTS 韵律文本 + 横幅（横幅显示时去标点）；男女同文异演（横幅单一来源）
        1:  { motion: 'projectile',  element: 'fire',    soundId: 'skill-sfx-1',  voice: false, voiceKey: 'skill-1',  voiceLine: '重击！',       fxKey: null },      // 重击 · 剑气
        5:  { motion: 'projectile',  element: 'ice',     soundId: 'skill-sfx-5',  voice: false, voiceKey: 'skill-5',  voiceLine: '气刃斩！',     fxKey: null },      // 气刃斩 · 青蓝刀气
        9:  { motion: 'projectile',  element: 'wind',    soundId: 'skill-sfx-9',  voice: false, voiceKey: 'skill-9',  voiceLine: '玄剑诀！',     fxKey: null },      // 玄剑诀 · 飞剑
        13: { motion: 'rush-multi',  element: 'fire',    soundId: 'skill-sfx-13', voice: true,  voiceKey: 'skill-13', voiceLine: '紫焰掌！',     fxKey: 'thunder' }, // 紫焰掌 · 大招念名；显式 fire（金色曾被判雷）；专属层 fx-thunder 第 1 斩叠一次
        17: { motion: 'rush-multi',  element: 'thunder', soundId: 'skill-sfx-17', voice: true,  voiceKey: 'skill-17', voiceLine: '寂灭一击！',   fxKey: null },      // 寂灭一击 · 大招念名 · 雷电长剑
        21: { motion: 'sword-rain',  element: 'thunder', soundId: 'skill-sfx-21', voice: true,  voiceKey: 'skill-21', voiceLine: '鸿蒙紫气！',   fxKey: 'pillar' },  // 鸿蒙紫气 · 大招念名 · 万剑归宗；专属层 fx-pillar 每个落点一根

        // ---- 防御系（2 / 6 / 10 / 14 / 18 / 22）：玩家不出手，脚下法阵 + 护罩 ----
        2:  { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-2',  voice: false, voiceKey: 'skill-2',  voiceLine: '铁布衫。',     fxKey: null },      // 铁布衫
        6:  { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-6',  voice: false, voiceKey: 'skill-6',  voiceLine: '真气护盾。',   fxKey: null },      // 真气护盾
        10: { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-10', voice: false, voiceKey: 'skill-10', voiceLine: '灵甲术。',     fxKey: null },      // 灵甲术
        14: { motion: 'cast-aura',   element: 'light',   soundId: 'skill-sfx-14', voice: false, voiceKey: 'skill-14', voiceLine: '金光护体！',   fxKey: null },      // 金光护体
        18: { motion: 'cast-aura',   element: 'wood',    soundId: 'skill-sfx-18', voice: false, voiceKey: 'skill-18', voiceLine: '五行神护！',   fxKey: null },      // 五行神护
        22: { motion: 'cast-aura',   element: 'dark',    soundId: 'skill-sfx-22', voice: true,  voiceKey: 'skill-22', voiceLine: '混沌神盾！',   fxKey: null },      // 混沌神盾 · 大招念名（防御系唯一）

        // ---- 恢复系（3 / 7 / 11 / 15 / 19 / 23）：玩家不出手，头顶贴图 + 光点洒落 ----
        3:  { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-3',  voice: false, voiceKey: 'skill-3',  voiceLine: '耐力恢复……',   fxKey: null },      // 耐力恢复
        7:  { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-7',  voice: false, voiceKey: 'skill-7',  voiceLine: '回春术……',     fxKey: null },      // 回春术
        11: { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-11', voice: false, voiceKey: 'skill-11', voiceLine: '春风化雨。',   fxKey: 'lotus' },   // 春风化雨；专属层 fx-lotus 头顶
        15: { motion: 'cast-heal',   element: 'light',   soundId: 'skill-sfx-15', voice: false, voiceKey: 'skill-15', voiceLine: '涅槃之光！',   fxKey: null },      // 涅槃之光
        19: { motion: 'cast-heal',   element: 'fire',    soundId: 'skill-sfx-19', voice: true,  voiceKey: 'skill-19', voiceLine: '彩羽凰涅槃！', fxKey: 'lotus' },   // 彩羽凰涅槃 · 大招念名；专属层 fx-lotus 头顶
        23: { motion: 'cast-heal',   element: 'light',   soundId: 'skill-sfx-23', voice: false, voiceKey: 'skill-23', voiceLine: '天道神佑！',   fxKey: null },      // 天道神佑

        // ---- 特殊系（4 / 8 / 12 / 16 / 20 / 24）：玩家不出手，脚下符咒 + 环绕光带 ----
        4:  { motion: 'cast-self',   element: 'wind',    soundId: 'skill-sfx-4',  voice: false, voiceKey: 'skill-4',  voiceLine: '武者直觉。',   fxKey: null },      // 武者直觉
        8:  { motion: 'cast-self',   element: 'wind',    soundId: 'skill-sfx-8',  voice: false, voiceKey: 'skill-8',  voiceLine: '追风步！',     fxKey: 'wing' },    // 追风步；专属层 fx-wing 背后
        12: { motion: 'cast-self',   element: 'light',   soundId: 'skill-sfx-12', voice: false, voiceKey: 'skill-12', voiceLine: '分身术！',     fxKey: 'clone' },   // 分身术；专属层 fx-clone 身侧
        16: { motion: 'cast-self',   element: 'fire',    soundId: 'skill-sfx-16', voice: true,  voiceKey: 'skill-16', voiceLine: '丹火焚天！',   fxKey: 'fire-pillar' }, // 丹火焚天 · 大招念名；专属层 fx-fire-pillar 脚下
        20: { motion: 'cast-self',   element: 'thunder', soundId: 'skill-sfx-20', voice: false, voiceKey: 'skill-20', voiceLine: '神识感应。',   fxKey: 'thunder' }, // 神识感应；专属层 fx-thunder 躯干
        24: { motion: 'cast-self',   element: 'dark',    soundId: 'skill-sfx-24', voice: true,  voiceKey: 'skill-24', voiceLine: '万象归一！',   fxKey: 'taiji' },   // 万象归一 · 大招念名；专属层 fx-taiji 脚下
    };

    /**
     * 按 imageId 取表现配置；未知 / undefined / null → 普攻项（永不返回 undefined）。
     * @param {number|string} imageId
     */
    static getSkillFx(imageId) {
        const id = Number(imageId);
        return SkillFx.SKILL_FX[id] || SkillFx.SKILL_FX[0];
    }
}

// 经典脚本：挂到 window，逻辑层（combatlogic.js / realmSkillSystem.js）直接读 window.SkillFx
window.SkillFx = SkillFx;
