/**
 * GruntBank — 喝声层（battle-presentation.md §十四，S6a）
 *
 * 真实动作游戏的战斗语音是两种素材混用：
 *   - 喝声层（本模块）：「哈！」「嘿！」「呃啊！」等**无语义**的发力声，每次释放随机播一条——气势来自这里
 *   - 台词层（SkillVoicePlayer）：技能名念白，只有大招念
 *
 * TTS 念不出「喊」（三轮试音结论：文本 / 参数 / 后期处理都补不了），所以喝声必须是真人录音。
 * 素材由开发者录制后放到 assets/audio/voice/grunt/{m|f}/{type}-{n}.wav，并在这里登记数量；
 * **没登记 / 文件不存在 → 静默**，游戏照常可玩（接口先行，素材后补）。
 *
 * 路径约定：assets/audio/voice/grunt/<gender>/<type>-<n>.wav
 *   gender = 'm' | 'f'（来自 game._user.gender '男' / '女'，和立绘同源）
 *   type   = attack | defense | recovery | special（= realmSkills[].type）
 *   n      = 1..GRUNT_MANIFEST[gender][type]
 *
 * 纯数据 + 纯函数，不碰 DOM / PIXI；播放由 AudioManager.playGrunt 动态建 <audio>（不压 BGM，不进 index.html）。
 */

export const GRUNT_TYPES = ['attack', 'defense', 'recovery', 'special'];

/**
 * 素材清单：每个性别 / 系有几条录音。改这里 = 改素材数量（SkillFx.test.js 会校验与目录一致）。
 * 录好后：把文件放进目录 + 把对应数字改成实际条数。
 */
export const GRUNT_MANIFEST = {
    m: { attack: 0, defense: 0, recovery: 0, special: 0 },
    f: { attack: 0, defense: 0, recovery: 0, special: 0 },
};

export const GRUNT_DIR = 'assets/audio/voice/grunt';

/** '男' → 'm'，'女' → 'f'，其它（老存档 / 缺省）→ 'm'（和 SkillVoicePlayer.clipUrlFor 同一规则） */
export function genderKey(gender) {
    return gender === '女' ? 'f' : 'm';
}

/**
 * 第 n 条喝声的 URL。
 * @returns {string|null}  n 不在 1..manifest 范围 / type 不认识 → null
 */
export function urlFor(type, n, gender) {
    if (!GRUNT_TYPES.includes(type)) return null;
    const g = genderKey(gender);
    const count = GRUNT_MANIFEST[g][type];
    if (!Number.isInteger(n) || n < 1 || n > count) return null;
    return `${GRUNT_DIR}/${g}/${type}-${n}.wav`;
}

/**
 * 随机挑一条（rng 可注入，测试用）。
 * @returns {string|null}  该性别 / 系没有登记素材 → null（调用方静默）
 */
export function pickUrl(type, gender, rng = Math.random) {
    const g = genderKey(gender);
    const count = GRUNT_MANIFEST[g][type] || 0;
    if (count <= 0) return null;
    const n = 1 + Math.floor(Math.min(0.999999, Math.max(0, rng())) * count);
    return urlFor(type, n, gender);
}

/**
 * 该性别 / 系有几条可用（设置面板 / 调试用）。
 */
export function countFor(type, gender) {
    return GRUNT_MANIFEST[genderKey(gender)][type] || 0;
}
