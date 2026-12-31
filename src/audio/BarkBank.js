/**
 * BarkBank — 战斗喊话层（battle-presentation.md §十六）
 *
 * 时机：enter 入场 / win 胜利 / lose 失败濒死 / leave 撤退逃跑。
 * 玩家线 m|f（按玩家性别选池），怪物线 monster（所有怪物共用一个池，不分性别）。
 *
 * 「先合成音、录音到了自动取代」（2026-12-31 用户拍板）：
 *   - 每条喊话 = { url, text }。url 命中（真人 wav 在库且登记）→ 播文件；
 *     不命中 → text 交 TTS 合成（voiceMode 允许时）——合成音补缺口，不空窗。
 *   - 录音入库（同名 assets/audio/voice/barks/<src>/<kind>-<n>.wav）后把 BARK_MANIFEST
 *     数字改成实际条数即自动取代合成音，文件名约定不变、代码零改动。
 *
 * 路径约定：assets/audio/voice/barks/<src>/<kind>-<n>.wav（src = m | f | monster）
 *
 * 纯数据 + 纯函数，不碰 DOM / PIXI；播放由 AudioManager.scheduleBark 编排（独立通道，
 * 不压 BGM、不进 SkillVoicePlayer 单通道——念白和喊话互不打断）。
 */

export const BARK_KINDS = ['enter', 'win', 'lose', 'leave'];

export const BARK_DIR = 'assets/audio/voice/barks';

/**
 * 素材清单：每个声源 / 时机有几条真人 wav 在库（2026-12-30 第一批实到）。
 * 录好后：文件放进目录 + 数字改成实际条数。0 = 没录（走 TTS 合成）。
 * 现状：男声只录了 A 组入场；女声 A 组入场 + C 组胜利；怪物 B 组入场。
 */
export const BARK_MANIFEST = {
    m: { enter: 5, win: 0, lose: 0, leave: 0 },
    f: { enter: 5, win: 3, lose: 0, leave: 0 },
    monster: { enter: 5, win: 0, lose: 0, leave: 0 },
};

/**
 * 喊话文案（2026-12-23 定稿，录音清单.md §三）——TTS 回落文本 + 录音挑选基准。
 * 文案男女同一套（演法不同）；怪物只有入场喊。
 */
export const BARK_TEXTS = {
    enter: {
        m: ['你个孽畜，看我今日斩你！', '小小妖物，也敢挡我道！', '放肆！吃我一招！', '就凭你，也配与我动手？', '今日，便替天行道！'],
        f: ['你个孽畜，看我今日斩你！', '小小妖物，也敢挡我道！', '放肆！吃我一招！', '就凭你，也配与我动手？', '今日，便替天行道！'],
        monster: ['放马过来吧！', '嘿嘿……送上门的血食。', '就凭你这小子？', '嗷——！', '这具身体，我收下了。'],
    },
    win: {
        m: ['哼，不过如此。', '尘埃落定。', '不堪一击。'],
        f: ['哼，不过如此。', '尘埃落定。', '不堪一击。'],
        monster: [],
    },
    lose: {
        m: ['我……还会回来的……', '道心……不可灭……', '不能……倒在这里……'],
        f: ['我……还会回来的……', '道心……不可灭……', '不能……倒在这里……'],
        monster: [],
    },
    leave: {
        m: ['今日暂且记下，来日再战。', '先退，不恋战。', '此地不宜久留。'],
        f: ['今日暂且记下，来日再战。', '先退，不恋战。', '此地不宜久留。'],
        monster: [],
    },
};

/** '男' → 'm'，'女' → 'f'，其它（老存档 / 缺省）→ 'm'（和 GruntBank.genderKey 同一规则） */
export function genderKey(gender) {
    return gender === '女' ? 'f' : 'm';
}

/** 声源清单键：monster 固定；玩家线按性别 */
function srcKey(src, gender) {
    return src === 'monster' ? 'monster' : genderKey(gender);
}

/**
 * 第 n 条喊话的 URL（只查真人 wav，不含 TTS 逻辑）。
 * @returns {string|null} kind 不认识 / n 超出清单 → null
 */
export function urlFor(kind, n, { src = 'player', gender = '男' } = {}) {
    if (!BARK_KINDS.includes(kind)) return null;
    const key = srcKey(src, gender);
    const count = (BARK_MANIFEST[key] && BARK_MANIFEST[key][kind]) || 0;
    if (!Number.isInteger(n) || n < 1 || n > count) return null;
    return `${BARK_DIR}/${key}/${kind}-${n}.wav`;
}

/**
 * 随机挑一条喊话（rng 可注入，测试用）。
 * @returns {{ url: string|null, text: string, voice: 'clip'|'tts' }|null}
 *   url 命中 → voice:'clip'（播真人文件）；没登记/没文件 → voice:'tts'（text 交合成音）；
 *   文案池也空（如怪物 win/lose/leave 没词）→ null，调用方静默。
 */
export function pickBark(kind, { src = 'player', gender = '男', rng = Math.random } = {}) {
    if (!BARK_KINDS.includes(kind)) return null;
    const key = srcKey(src, gender);
    const count = (BARK_MANIFEST[key] && BARK_MANIFEST[key][kind]) || 0;
    const roll = Math.min(0.999999, Math.max(0, rng()));
    if (count > 0) {
        const n = 1 + Math.floor(roll * count);
        const texts = (BARK_TEXTS[kind] && BARK_TEXTS[kind][key]) || [];
        return { url: `${BARK_DIR}/${key}/${kind}-${n}.wav`, text: texts[n - 1] || null, voice: 'clip' };
    }
    const texts = (BARK_TEXTS[kind] && BARK_TEXTS[kind][key]) || [];
    if (texts.length === 0) return null;
    return { url: null, text: texts[Math.floor(roll * texts.length)], voice: 'tts' };
}

/** 该声源 / 时机有几条可用（设置面板 / 调试用；只统计真人 wav） */
export function countFor(kind, { src = 'player', gender = '男' } = {}) {
    if (!BARK_KINDS.includes(kind)) return 0;
    const key = srcKey(src, gender);
    return (BARK_MANIFEST[key] && BARK_MANIFEST[key][kind]) || 0;
}
