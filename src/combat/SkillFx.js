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
 *  - combatlogic.js::useSkill：查表 → battle:skill payload 带 imageId / soundId / motion / voice / voiceLine / voiceUrl
 *  - realmSkillSystem.js：getCurrentSkill / getEquippedSkills 的 soundId 字段（替代原 mixkit 外链 soundUrl）
 *  - battle2d.js（S3）：playSkillAnimationByMotion(motion, fx, …) 按 motion 分发技能动画；非伤害技能 playCastAnimation(motion, fx, …)
 *  - battle2d.js（S4b）：MOTION_FX[motion] 默认层 + fx.fxKey 专属层 → qart.js::FX_ART 光效贴图（spawnFx）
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
     *  - voice    是否朗读技能名（S2 语音通道；普攻 false）
     *  - voiceUrl 预录语音 wav（S5）= assets/audio/voice/skills/skill-<imageId>.wav（scripts/audio/gen-skill-voice.* 录制）；
     *             voiceMode 'clip' / 'both' 时播 clip，'tts' 时忽略，'both' 没 clip（普攻）回落 TTS；不填 = 走 TTS
     *  - fxKey    光效贴图键（S4b：专属层，值不带 fx- 前缀 = qart.js::FX_ART 的 fx-<key>；null = 只放 motion 默认层）
     *             挂点见 battle2d.js::B2D.FX_ANCHORS（torso / head / feet）；专属层不 tint（C 层画的是专属主体）
     *  - voiceLine（可选，表里没填）朗读 / 横幅文本；缺省回退 baseDisplayName。写台词版（「万剑归宗——起！」）时在这里加
     *
     * 音效矩阵见 battle-presentation.md §三.3 / §十三；运动模式见 §一.1。
     */
    static SKILL_FX = {
        // 普攻（不朗读、不放专属层、走共享挥剑音）
        0:  { motion: 'melee',       element: null,      soundId: 'attack-sound',         voice: false, fxKey: null },

        // ---- 攻击系（imageId 1 / 5 / 9 / 13 / 17 / 21）----
        1:  { motion: 'projectile',  element: 'fire',    soundId: 'skill-sfx-1',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-1.wav',  fxKey: null },      // 重击 · 剑气
        5:  { motion: 'projectile',  element: 'ice',     soundId: 'skill-sfx-5',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-5.wav',  fxKey: null },      // 气刃斩 · 青蓝刀气
        9:  { motion: 'projectile',  element: 'wind',    soundId: 'skill-sfx-9',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-9.wav',  fxKey: null },      // 玄剑诀 · 飞剑
        13: { motion: 'rush-multi',  element: 'fire',    soundId: 'skill-sfx-13', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-13.wav', fxKey: 'thunder' }, // 紫焰掌 · 显式 fire（金色曾被判雷）；专属层 fx-thunder 第 1 斩叠一次
        17: { motion: 'rush-multi',  element: 'thunder', soundId: 'skill-sfx-17', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-17.wav', fxKey: null },      // 寂灭一击 · 雷电长剑
        21: { motion: 'sword-rain',  element: 'thunder', soundId: 'skill-sfx-21', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-21.wav', fxKey: 'pillar' },  // 鸿蒙紫气 · 万剑归宗；专属层 fx-pillar 每个落点一根

        // ---- 防御系（2 / 6 / 10 / 14 / 18 / 22）：玩家不出手，脚下法阵 + 护罩 ----
        2:  { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-2',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-2.wav',  fxKey: null },      // 铁布衫
        6:  { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-6',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-6.wav',  fxKey: null },      // 真气护盾
        10: { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-10', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-10.wav', fxKey: null },      // 灵甲术
        14: { motion: 'cast-aura',   element: 'light',   soundId: 'skill-sfx-14', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-14.wav', fxKey: null },      // 金光护体
        18: { motion: 'cast-aura',   element: 'wood',    soundId: 'skill-sfx-18', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-18.wav', fxKey: null },      // 五行神护
        22: { motion: 'cast-aura',   element: 'dark',    soundId: 'skill-sfx-22', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-22.wav', fxKey: null },      // 混沌神盾

        // ---- 恢复系（3 / 7 / 11 / 15 / 19 / 23）：玩家不出手，头顶贴图 + 光点洒落 ----
        3:  { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-3',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-3.wav',  fxKey: null },      // 耐力恢复
        7:  { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-7',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-7.wav',  fxKey: null },      // 回春术
        11: { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-11', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-11.wav', fxKey: 'lotus' },   // 春风化雨；专属层 fx-lotus 头顶
        15: { motion: 'cast-heal',   element: 'light',   soundId: 'skill-sfx-15', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-15.wav', fxKey: null },      // 涅槃之光
        19: { motion: 'cast-heal',   element: 'fire',    soundId: 'skill-sfx-19', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-19.wav', fxKey: 'lotus' },   // 彩羽凰涅槃；专属层 fx-lotus 头顶
        23: { motion: 'cast-heal',   element: 'light',   soundId: 'skill-sfx-23', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-23.wav', fxKey: null },      // 天道神佑

        // ---- 特殊系（4 / 8 / 12 / 16 / 20 / 24）：玩家不出手，脚下符咒 + 环绕光带 ----
        4:  { motion: 'cast-self',   element: 'wind',    soundId: 'skill-sfx-4',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-4.wav',  fxKey: null },      // 武者直觉
        8:  { motion: 'cast-self',   element: 'wind',    soundId: 'skill-sfx-8',  voice: true, voiceUrl: 'assets/audio/voice/skills/skill-8.wav',  fxKey: 'wing' },    // 追风步；专属层 fx-wing 背后
        12: { motion: 'cast-self',   element: 'light',   soundId: 'skill-sfx-12', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-12.wav', fxKey: 'clone' },   // 分身术；专属层 fx-clone 身侧
        16: { motion: 'cast-self',   element: 'fire',    soundId: 'skill-sfx-16', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-16.wav', fxKey: 'fire-pillar' }, // 丹火焚天；专属层 fx-fire-pillar 脚下
        20: { motion: 'cast-self',   element: 'thunder', soundId: 'skill-sfx-20', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-20.wav', fxKey: 'thunder' }, // 神识感应；专属层 fx-thunder 躯干
        24: { motion: 'cast-self',   element: 'dark',    soundId: 'skill-sfx-24', voice: true, voiceUrl: 'assets/audio/voice/skills/skill-24.wav', fxKey: 'taiji' },   // 万象归一；专属层 fx-taiji 脚下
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
