/**
 * PetVoiceBank - 宠物攻击语音层（battle-presentation.md §十七）
 *
 * 宠物每回合都出手，素材必须短（≤0.5s）；合成音走 TTS 念拟声/短句，真人录音到位后同名取代。
 * 宠物不分性别（单独池）。
 *
 * 路径约定：assets/audio/voice/pets/<petId>.wav（拟声版先行的单文件约定；
 * 一句话版将来如启用混搭，扩 <petId>-line.wav，manifest 结构已预留）
 *
 * 纯数据 + 纯函数，不碰 DOM / PIXI；播放由 AudioManager（battle:pet-attack 事件）编排。
 */

export const PET_VOICE_DIR = 'assets/audio/voice/pets';

/**
 * 宠物语音清单：每只宠物有几条真人 wav 在库（2026-12-31 全 0——素材未录）。
 * 录好后文件入库 + 数字改 1 即取代合成音。
 */
export const PET_VOICE_MANIFEST = {
    spirit_fox: 0,
    mystic_turtle: 0,
    fire_crow: 0,
    ice_butterfly: 0,
    thunder_eagle: 0,
};

/**
 * 每只宠物的语音文案：拟声版（短促）+ 一句话版（拟声太怪时 TTS 优先用短句——
 * 合成音念「嗷」这类纯拟声效果很差，所以 TTS 用一句话版；真人拟声版到位后取代）。
 * */
export const PET_VOICE_TEXTS = {
    spirit_fox: { call: '咻呀！', line: '看爪！' },
    mystic_turtle: { call: '咚！', line: '压扁你！' },
    fire_crow: { call: '嘎——！', long: false, line: '烧个精光！' },
    ice_butterfly: { call: '嗡——', line: '冻住哦。' },
    thunder_eagle: { call: '唳！', line: '俯冲！' },
};

/**
 * 查一只宠物的语音（clip 优先，缺 → TTS 文案）。
 * @param {string} petId typeId（spirit_fox / mystic_turtle / fire_crow / ice_butterfly / thunder_eagle）
 * @param {object} [opts]
 * @param {Function} [opts.rng] 随机源可注入（测试）
 * @param {object|null} [opts.manifest] 清单 override（AudioManager 测试注入口；缺省用模块清单）
 * @returns {{ url: string|null, text: string, voice: 'clip' | 'tts' }|null} 未知宠物 → null
 */
export function pickPetVoice(petId, { rng = Math.random, manifest = null } = {}) {
    void rng;   // 真人版单文件约定，暂无多候选；预留 rng 位置
    const count = (manifest && Number.isInteger(manifest[petId])) ? manifest[petId] : PET_VOICE_MANIFEST[petId];
    if (!Number.isInteger(count) || count <= 0) {
        const texts = PET_VOICE_TEXTS[petId];
        if (!texts) return null;
        // TTS：拟声（咻呀！/咚！）合成效果差 → 用一句话版（看爪！/压扁你！）
        return { url: null, text: texts.line, voice: 'tts' };
    }
    // 真人版在库：单文件约定 pets/<petId>.wav（拟声版）；将来 -line 版混搭在此扩
    return { url: `${PET_VOICE_DIR}/${petId}.wav`, text: PET_VOICE_TEXTS[petId]?.call || null, voice: 'clip' };
}
