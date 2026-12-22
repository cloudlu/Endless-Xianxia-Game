// S6a 大招念白生成（Node 侧编排）—— 调 edge-tts（微软 Edge 神经音色）按性别 × 系生成预录 mp3
//
// 用法：node scripts/audio/gen-skill-voice.mjs            （需要 pip install edge-tts；只在生成时联网一次）
// 输出：assets/audio/voice/skills/{m|f}/skill-<imageId>.mp3（只有 voice=true 的 6 个大招 × 男女）
//
// 这些 mp3 是**占位**：真人录音同名替换即生效（SkillVoicePlayer.clipUrlFor 只认路径）。
// 台词 = SKILL_FX[imageId].voiceLine（带 TTS 韵律标点）；参数按系（RATE / PITCH）。
// 三轮试音结论（battle-presentation.md §十四）：edge-tts 念得出「像」，念不出「喊」——气势靠喝声层（GruntBank）的真人录音。
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'assets', 'audio', 'voice', 'skills');
const SKILL_FX_SRC = path.join(ROOT, 'src', 'combat', 'SkillFx.js');

/** 音色：每个性别两个（刚 / 柔），按系切。女声 Xiaoyi 偏「娇」，只给恢复 */
export const VOICES = {
    m: { attack: 'zh-CN-YunjianNeural', special: 'zh-CN-YunjianNeural', defense: 'zh-CN-YunxiNeural', recovery: 'zh-CN-YunxiNeural' },
    f: { attack: 'zh-CN-XiaoxiaoNeural', special: 'zh-CN-XiaoxiaoNeural', defense: 'zh-CN-XiaoxiaoNeural', recovery: 'zh-CN-XiaoyiNeural' },
};
/** 参数：攻击短促上扬（试音 B2 方向：pitch 上扬 = 用力），防御沉稳下压，恢复慢拖尾，特殊念白略快 */
export const PROSODY = {
    attack:  { rate: '+25%', pitch: '+8Hz' },
    defense: { rate: '+0%',  pitch: '-4Hz' },
    recovery: { rate: '-10%', pitch: '-2Hz' },
    special: { rate: '+10%', pitch: '+3Hz' },
};

/** 读 SKILL_FX 表（经典脚本，vm 沙箱取 window.SkillFx） */
export function loadSkillFx() {
    const win = {};
    vm.runInNewContext(readFileSync(SKILL_FX_SRC, 'utf8'), { window: win, Math, Object, Array, JSON, console });
    return win.SkillFx.SKILL_FX;
}

/** 要生成的条目：voice=true 的技能 × 男女 */
export function voiceItems(meta, SKILL_FX = loadSkillFx()) {
    const items = [];
    for (const t of meta.realmSkills) {
        const fx = SKILL_FX[t.baseImageId];
        if (!fx || fx.voice !== true || !fx.voiceKey) continue;
        for (const g of ['m', 'f']) {
            items.push({
                gender: g, type: t.type, id: t.baseImageId,
                text: fx.voiceLine,
                voice: VOICES[g][t.type], ...PROSODY[t.type],
                out: path.join(OUT_DIR, g, `${fx.voiceKey}.mp3`),
            });
        }
    }
    return items.sort((a, b) => a.id - b.id || a.gender.localeCompare(b.gender));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const meta = (await import(pathToFileURL(path.join(ROOT, 'game-metadata.js')).href)).default;
    const items = voiceItems(meta);
    // 清掉 S5 的 24 条 SAPI wav（已被男女 mp3 替代）
    for (const f of readdirSync(OUT_DIR).filter(f => f.endsWith('.wav'))) rmSync(path.join(OUT_DIR, f));
    for (const g of ['m', 'f']) mkdirSync(path.join(OUT_DIR, g), { recursive: true });
    const manifest = path.join(process.env.LOCALAPPDATA || ROOT, 'Temp', 'opencode', 's6a-voice-manifest.tmp.json');
    mkdirSync(path.dirname(manifest), { recursive: true });
    writeFileSync(manifest, JSON.stringify(items), 'utf8');
    try {
        const py = spawnSync(process.env.PYTHON || 'python', ['-c', [
            'import asyncio, json, sys, os, time',
            'import edge_tts',
            'items = json.load(open(sys.argv[1], encoding="utf-8"))',
            'async def one(it):',
            '    for attempt in range(5):',
            '        try:',
            '            audio = bytearray()',
            '            async for chunk in edge_tts.Communicate(it["text"], it["voice"], rate=it["rate"], pitch=it["pitch"]).stream():',
            '                if chunk["type"] == "audio": audio += chunk["data"]',
            '            if len(audio) < 1000: raise RuntimeError("empty audio")',
            '            open(it["out"], "wb").write(audio)',
            '            return audio',
            '        except Exception as e:',
            '            if attempt == 4: raise',
            '            await asyncio.sleep(1.5 * (attempt + 1))',
            'async def main():',
            '    for it in items:',
            '        audio = await one(it)',
            '        print(os.path.basename(os.path.dirname(it["out"])) + "/" + os.path.basename(it["out"]), it["voice"], len(audio))',
            '        await asyncio.sleep(0.4)',
            'asyncio.run(main())',
        ].join('\n'), manifest], { encoding: 'utf8' });
        process.stdout.write((py.stdout || '').replace(/[^\x00-\x7f\n]/g, '?'));
        if (py.status !== 0) { process.stderr.write(py.stderr || ''); process.exit(py.status || 1); }
    } finally {
        rmSync(manifest, { force: true });
    }
    // 自检：mp3 文件头（ID3 或 MPEG 帧同步 0xFFEx / 0xFFFx）+ 非空
    const isMp3 = (b) => b.length > 2000 && (b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0));
    for (const it of items) {
        if (!isMp3(readFileSync(it.out))) throw new Error('bad mp3: ' + it.out);
        console.log(`${path.relative(ROOT, it.out)}  ${it.text}  ${statSync(it.out).size} B`);
    }
    console.log(`${items.length} mp3 -> ${path.relative(ROOT, OUT_DIR)}`);
}
