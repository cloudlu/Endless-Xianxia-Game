/**
 * BARK_CLIP_MS — 战斗喊话 clip 实测时长（**毫秒**，整数）。
 * 2026-12-31 喊话贴窗口：scheduleBark 用它把素材时长传进 playbackRate 计算，
 * clip 比喊话窗口（enter 2500ms / 其它 2000ms）长 → 变速不变调压进去（夹 1.4×）。
 * ⚠️ 本文件由 scripts/audio/gen-bark-durations.mjs 生成——素材入库 / 重录后重跑一次再生成。
 * ⚠️ 单位门测试 tests/audio/barkClipDurations.test.js 锁毫秒量级——秒回退直接红。
 */
export const BARK_CLIP_MS = {
    "m": {
        "enter-1": 2742,
        "enter-2": 2424,
        "enter-3": 2157,
        "enter-4": 2827,
        "enter-5": 2077
    },
    "f": {
        "enter-1": 5356,
        "enter-2": 4255,
        "enter-3": 1852,
        "enter-4": 5207,
        "enter-5": 2711,
        "win-1": 2699,
        "win-2": 1853,
        "win-3": 1722
    },
    "monster": {
        "enter-1": 2144,
        "enter-2": 4110,
        "enter-3": 1571,
        "enter-4": 2170,
        "enter-5": 3103
    }
};
