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
     *  - voice    是否念技能名（S2 语音通道）。**2026-12-23 全念模式（§十六）起 24 个技能全 true**（用户：「每个技能都读名字」），普攻 0 false；
     *  - voiceKey 预录念白键（S6a）→ 表现层 SkillVoicePlayer.clipUrlFor(voiceKey, 玩家性别) 拼
     *             assets/audio/voice/skills/{m|f}/<voiceKey>.mp3；null = 走 TTS。逻辑层不知道性别（不读 _user），只发 key
     *  - voiceLine 念白文本 = TTS 韵律文本（！重读 / ……拖尾 / 。平收）= 横幅文字（battle2d-ui 显示时去标点）。
     *             男女同文异演（横幅单一来源）。缺省回退 baseDisplayName
     *  - fxKey    光效贴图键（S4b：专属层，值不带 fx- 前缀 = qart.js::FX_ART 的 fx-<key>；null = 只放 motion 默认层）
     *  - idiom    技能「身份」字段（S8.4d 雷同治理，2026-12-28；**全技能系**——测试反馈攻击/防御/恢复/特殊同样雷同）：
     *             projectile 1 重击 heavy（直线重锤）/ 5 气刃斩 blade（波动刃）/ 9 玄剑诀 quick（迅捷）；rush-multi 13 blaze / 17 bolt；
     *             sword-rain 21 storm；cast-aura 2 dome / 6 bubble / 10 plates / 14 flash / 18 wheel / 22 vortex（护罩形状语言）；
     *             cast-heal 3 stream / 7 sprout / 11 rain / 15 pillar / 19 phoenix / 23 haloRing（头顶光核与洒落语言）；
     *             cast-self 4 eye / 8 gale / 12 mirror / 16 eruption / 20 pulse / 24 condense（符咒与光带语言）。
     *             表现层按它分化演出（形状/方向/节奏/附加件），**缺省（表外 fx）走旧行为**——既有契约零破坏
     *             挂点见 battle2d.js::B2D.FX_ANCHORS（torso / head / feet）；专属层不 tint（C 层画的是专属主体）
     *  - elementColorOf(fx)  元素 → {r,g,b} 0~1（P0 修，2026-12-23）：逻辑层（combatlogic.js::useSkill）的蓄力 / 闪光 / 爆点着色单一来源。
     *             之前逻辑层读 skill.effectColor——数值表（realmSkills[].levels[]）里根本没有这个字段，24 个技能恒落 fallback 蓝、
     *             getSkillElementType 恒 'wind'（爆点恒绿）。色值与 battle2d-fx.js::ELEMENT_COLORS 同一套（那边是 int，这边换算成 {r,g,b}）；
     *             测试（battle2d-fx.test.js / SkillFx.test.js）保证两表不漂移。改这里的色 = 改表现层的色，两处要一起改。
     *  - projectileShape  投射物本体形状（P1 修，2026-12-23）：'sword' = 剑形剑气（B2D.swordShape，直线飞行 + 微幅摆动，不旋转）；
     *             缺省 / null = 技能图标贴图（旧行为：图标在空中转 2 圈，重击「扔卡牌」观感的来源）。1 重击 / 5 气刃斩 / 9 玄剑诀 用剑形——
     *             三者的 voiceLine 都是「剑气 / 刀气 / 飞剑」，图标是方形卡牌，转起来读不出剑气。
     *
     * 喝声层（S6a 引入；**2026-12-23 收敛为只在普攻播**——技能念名了，不再叠发力声）：src/audio/GruntBank.js 按 type（attack / defense / recovery / special）
     * 随机播 assets/audio/voice/grunt/{m|f}/{type}-{n}.wav（真人录音，素材可缺，没登记就静默）。
     *
     * 音效矩阵见 battle-presentation.md §三.3 / §十三；语音与喝声见 §十四；运动模式见 §一.1。
     */
    static SKILL_FX = {
        // 普攻（不念名、不放专属层、走共享挥剑音；喝声层仍按 attack 播——见 GruntBank）
        0:  { motion: 'melee',       element: null,      soundId: 'attack-sound', voice: false, voiceKey: null,    voiceLine: null,     fxKey: null },

        // ---- 攻击系（imageId 1 / 5 / 9 / 13 / 17 / 21）：全念模式起 6 个全 voice=true ----
        // voiceKey → 表现层 SkillVoicePlayer.clipUrlFor(voiceKey, gender) 拼 assets/audio/voice/skills/{m|f}/<key>.mp3（S6a）
        // voiceLine → TTS 韵律文本 + 横幅（横幅显示时去标点）；男女同文异演（横幅单一来源）
        1:  { motion: 'projectile',  projectileShape: 'sword', element: 'fire',    soundId: 'skill-sfx-1',  voice: true , voiceKey: 'skill-1',  voiceLine: '重击！',       fxKey: null, idiom: 'heavy' },      // 重击 · 剑气（P1：剑形剑气，不再是图标旋转）
        5:  { motion: 'projectile',  projectileShape: 'sword', element: 'ice',     soundId: 'skill-sfx-5',  voice: true , voiceKey: 'skill-5',  voiceLine: '气刃斩！',     fxKey: null, idiom: 'blade' },      // 气刃斩 · 青蓝刀气（P1：剑形）
        9:  { motion: 'projectile',  projectileShape: 'sword', element: 'wind',    soundId: 'skill-sfx-9',  voice: true , voiceKey: 'skill-9',  voiceLine: '玄剑诀！',     fxKey: null, idiom: 'quick' },      // 玄剑诀 · 飞剑（P1：剑形）
        13: { motion: 'rush-multi',  element: 'fire',    soundId: 'skill-sfx-13', voice: true,  voiceKey: 'skill-13', voiceLine: '紫焰掌！',     fxKey: 'thunder', idiom: 'blaze' }, // 紫焰掌 · 大招念名；显式 fire（金色曾被判雷）；专属层 fx-thunder 第 1 斩叠一次
        17: { motion: 'rush-multi',  element: 'thunder', soundId: 'skill-sfx-17', voice: true,  voiceKey: 'skill-17', voiceLine: '寂灭一击！',   fxKey: null, idiom: 'bolt' },      // 寂灭一击 · 大招念名 · 雷电长剑
        21: { motion: 'sword-rain',  element: 'thunder', soundId: 'skill-sfx-21', voice: true,  voiceKey: 'skill-21', voiceLine: '鸿蒙紫气！',   fxKey: 'pillar', idiom: 'storm' },  // 鸿蒙紫气 · 大招念名 · 万剑归宗；专属层 fx-pillar 每个落点一根

        // ---- 防御系（2 / 6 / 10 / 14 / 18 / 22）：玩家不出手，脚下法阵 + 护罩 ----
        2:  { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-2',  voice: true , voiceKey: 'skill-2',  voiceLine: '铁布衫。',     fxKey: null, idiom: 'dome' },      // 铁布衫
        6:  { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-6',  voice: true , voiceKey: 'skill-6',  voiceLine: '真气护盾。',   fxKey: null, idiom: 'bubble' },      // 真气护盾
        10: { motion: 'cast-aura',   element: 'metal',   soundId: 'skill-sfx-10', voice: true , voiceKey: 'skill-10', voiceLine: '灵甲术。',     fxKey: null, idiom: 'plates' },      // 灵甲术
        14: { motion: 'cast-aura',   element: 'light',   soundId: 'skill-sfx-14', voice: true , voiceKey: 'skill-14', voiceLine: '金光护体！',   fxKey: null, idiom: 'flash' },      // 金光护体
        18: { motion: 'cast-aura',   element: 'wood',    soundId: 'skill-sfx-18', voice: true , voiceKey: 'skill-18', voiceLine: '五行神护！',   fxKey: null, idiom: 'wheel' },      // 五行神护
        22: { motion: 'cast-aura',   element: 'dark',    soundId: 'skill-sfx-22', voice: true,  voiceKey: 'skill-22', voiceLine: '混沌神盾！',   fxKey: null, idiom: 'vortex' },      // 混沌神盾 · 大招念名（防御系唯一）

        // ---- 恢复系（3 / 7 / 11 / 15 / 19 / 23）：玩家不出手，头顶贴图 + 光点洒落 ----
        3:  { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-3',  voice: true , voiceKey: 'skill-3',  voiceLine: '耐力恢复……',   fxKey: null, idiom: 'stream' },      // 耐力恢复
        7:  { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-7',  voice: true , voiceKey: 'skill-7',  voiceLine: '回春术……',     fxKey: null, idiom: 'sprout' },      // 回春术
        11: { motion: 'cast-heal',   element: 'wood',    soundId: 'skill-sfx-11', voice: true , voiceKey: 'skill-11', voiceLine: '春风化雨。',   fxKey: 'lotus', idiom: 'rain' },   // 春风化雨；专属层 fx-lotus 头顶
        15: { motion: 'cast-heal',   element: 'light',   soundId: 'skill-sfx-15', voice: true , voiceKey: 'skill-15', voiceLine: '涅槃之光！',   fxKey: null, idiom: 'pillar' },      // 涅槃之光
        19: { motion: 'cast-heal',   element: 'fire',    soundId: 'skill-sfx-19', voice: true,  voiceKey: 'skill-19', voiceLine: '彩羽凰涅槃！', fxKey: 'lotus', idiom: 'phoenix' },   // 彩羽凰涅槃 · 大招念名；专属层 fx-lotus 头顶
        23: { motion: 'cast-heal',   element: 'light',   soundId: 'skill-sfx-23', voice: true , voiceKey: 'skill-23', voiceLine: '天道神佑！',   fxKey: null, idiom: 'haloRing' },      // 天道神佑

        // ---- 特殊系（4 / 8 / 12 / 16 / 20 / 24）：玩家不出手，脚下符咒 + 环绕光带 ----
        4:  { motion: 'cast-self',   element: 'wind',    soundId: 'skill-sfx-4',  voice: true , voiceKey: 'skill-4',  voiceLine: '武者直觉。',   fxKey: null, idiom: 'eye' },      // 武者直觉
        8:  { motion: 'cast-self',   element: 'wind',    soundId: 'skill-sfx-8',  voice: true , voiceKey: 'skill-8',  voiceLine: '追风步！',     fxKey: 'wing', idiom: 'gale' },    // 追风步；专属层 fx-wing 背后
        12: { motion: 'cast-self',   element: 'light',   soundId: 'skill-sfx-12', voice: true , voiceKey: 'skill-12', voiceLine: '分身术！',     fxKey: 'clone', idiom: 'mirror' },   // 分身术；专属层 fx-clone 身侧
        16: { motion: 'cast-self',   element: 'fire',    soundId: 'skill-sfx-16', voice: true,  voiceKey: 'skill-16', voiceLine: '丹火焚天！',   fxKey: 'fire-pillar', idiom: 'eruption' }, // 丹火焚天 · 大招念名；专属层 fx-fire-pillar 脚下
        20: { motion: 'cast-self',   element: 'thunder', soundId: 'skill-sfx-20', voice: true , voiceKey: 'skill-20', voiceLine: '神识感应。',   fxKey: 'thunder', idiom: 'pulse' }, // 神识感应；专属层 fx-thunder 躯干
        24: { motion: 'cast-self',   element: 'dark',    soundId: 'skill-sfx-24', voice: true,  voiceKey: 'skill-24', voiceLine: '万象归一！',   fxKey: 'taiji', idiom: 'condense' },   // 万象归一 · 大招念名；专属层 fx-taiji 脚下
    };

    /**
     * 元素色表（P0 修，2026-12-23）：与 battle2d-fx.js::ELEMENT_COLORS 同一套色值。
     * hex 是唯一手写源（0xRRGGBB，和那边逐个相等），ELEMENT_RGB 从它派生（{r,g,b} 0~1，精确 round-trip 不漂移）——
     * 逻辑层（combatlogic.js::useSkill）用它给蓄力 / 闪光 / 命中爆点着色；测试保证两表一致
     * （tests/combat/battle2d-fx.test.js「ELEMENT_COLORS 覆盖 SKILL_FX 用到的全部元素」）。改色两处要一起改。
     */
    static ELEMENT_HEX = {
        fire: 0xff5722, ice: 0x4fc3f7, wind: 0x81c784, earth: 0xbcaaa4, water: 0x29b6f6,
        dark: 0x7e57c2, light: 0xfff59d, wood: 0x66bb6a, metal: 0xcfd8dc,
        thunder: 0xee82ff, lightning: 0xee82ff,   // P2 修：紫雷（鸿蒙紫气名字是「紫气」，金黄违和）——lightning 是旧别名，同色
    };
    static ELEMENT_RGB = Object.fromEntries(Object.entries(SkillFx.ELEMENT_HEX).map(([k, v]) =>
        [k, { r: ((v >> 16) & 255) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255 }]));

    /**
     * fx（SKILL_FX 行）→ 元素色 {r,g,b} 0~1；没有元素 / 未知元素 → fallback（缺省蓝）。
     * 纯数据、不碰 PIXI / DOM，逻辑层（combatlogic.js）直接调。
     */
    static elementColorOf(fx, fallback = { r: 0, g: 0.5, b: 1 }) {
        const c = fx && typeof fx.element === 'string' ? SkillFx.ELEMENT_RGB[fx.element] : null;
        return c || fallback;
    }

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
