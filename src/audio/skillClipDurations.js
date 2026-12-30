/**
 * SKILL_CLIP_MS — 技能念白 clip 实测时长（**毫秒**，整数）。
 * 2026-12-30 语音贴动画：AudioManager 用它把素材时长传给 SkillVoicePlayer，
 * clip 比技能动画窗口长 → 播放端 playbackRate 变速不变调压进去（素材本身不截断）。
 * ⚠️ 本文件由 scripts/audio/gen-clip-durations.mjs 生成——素材重录 / 入库后重跑一次再生成。
 */
export const SKILL_CLIP_MS = {
    "m": {
        "skill-1": 872,
        "skill-10": 1523,
        "skill-11": 726,
        "skill-12": 1632,
        "skill-13": 1892,
        "skill-14": 989,
        "skill-15": 1950,
        "skill-16": 1896,
        "skill-17": 1744,
        "skill-18": 2251,
        "skill-19": 1768,
        "skill-2": 979,
        "skill-20": 1800,
        "skill-21": 1349,
        "skill-22": 1257,
        "skill-23": 2595,
        "skill-24": 1752,
        "skill-3": 1160,
        "skill-4": 1728,
        "skill-5": 1140,
        "skill-6": 846,
        "skill-7": 996,
        "skill-8": 1632,
        "skill-9": 1127
    },
    "f": {
        "skill-1": 1606,
        "skill-10": 868,
        "skill-11": 1795,
        "skill-12": 727,
        "skill-13": 869,
        "skill-14": 1933,
        "skill-15": 1127,
        "skill-16": 1435,
        "skill-17": 2317,
        "skill-18": 1469,
        "skill-19": 1959,
        "skill-2": 629,
        "skill-20": 1562,
        "skill-21": 1756,
        "skill-22": 1248,
        "skill-23": 1426,
        "skill-24": 3302,
        "skill-3": 1567,
        "skill-4": 1936,
        "skill-5": 1389,
        "skill-6": 1077,
        "skill-7": 1183,
        "skill-8": 1382,
        "skill-9": 1414
    }
};
