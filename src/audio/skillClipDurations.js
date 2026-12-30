/**
 * SKILL_CLIP_MS — 技能念白 clip 实测时长（秒，0.1s 精度）。
 * 2026-12-30 语音贴动画：AudioManager 用它把素材时长传给 SkillVoicePlayer，
 * clip 比技能动画窗口长 → 播放端 playbackRate 变速不变调压进去（素材本身不截断）。
 * ⚠️ 本文件由 scripts/audio/gen-clip-durations.mjs 生成——素材重录 / 入库后重跑一次再生成。
 */
export const SKILL_CLIP_MS = {
    "m": {
        "skill-1": 0.9,
        "skill-10": 1.5,
        "skill-11": 0.7,
        "skill-12": 1.6,
        "skill-13": 1.9,
        "skill-14": 1,
        "skill-15": 1.9,
        "skill-16": 1.9,
        "skill-17": 1.7,
        "skill-18": 2.3,
        "skill-19": 1.8,
        "skill-2": 1,
        "skill-20": 1.8,
        "skill-21": 1.3,
        "skill-22": 1.3,
        "skill-23": 2.6,
        "skill-24": 1.8,
        "skill-3": 1.2,
        "skill-4": 1.7,
        "skill-5": 1.1,
        "skill-6": 0.8,
        "skill-7": 1,
        "skill-8": 1.6,
        "skill-9": 1.1
    },
    "f": {
        "skill-1": 1.6,
        "skill-10": 0.9,
        "skill-11": 1.8,
        "skill-12": 0.7,
        "skill-13": 0.9,
        "skill-14": 1.9,
        "skill-15": 1.1,
        "skill-16": 1.4,
        "skill-17": 2.3,
        "skill-18": 1.5,
        "skill-19": 2,
        "skill-2": 0.6,
        "skill-20": 1.6,
        "skill-21": 1.8,
        "skill-22": 1.2,
        "skill-23": 1.4,
        "skill-24": 3.3,
        "skill-3": 1.6,
        "skill-4": 1.9,
        "skill-5": 1.4,
        "skill-6": 1.1,
        "skill-7": 1.2,
        "skill-8": 1.4,
        "skill-9": 1.4
    }
};
