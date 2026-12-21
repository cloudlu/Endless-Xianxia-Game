// S5 预录语音生成（Node 侧编排）—— 从 game-metadata.js 读 24 个技能名，写 manifest，调 gen-skill-voice.ps1（Windows SAPI zh-CN 音色）
//
// 用法：node scripts/audio/gen-skill-voice.mjs
// 输出：assets/audio/voice/skills/skill-<imageId>.wav（24 条，22.05kHz / 16-bit / mono）
// 只在素材缺失 / 改台词时重跑；生成的 wav 随仓库提交（运行时不依赖 SAPI）。
//
// 文案：技能名 + 「！」（朗读文本 = SKILL_FX[imageId].voiceUrl 对应的预录内容；voiceLine 不填 → 回退 baseDisplayName）。
import { readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'assets', 'audio', 'voice', 'skills');

export function voiceItems(meta) {
    return meta.realmSkills
        .map(t => ({ id: t.baseImageId, text: t.baseDisplayName + '！', out: path.join(OUT_DIR, `skill-${t.baseImageId}.wav`) }))
        .sort((a, b) => a.id - b.id);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const meta = (await import(pathToFileURL(path.join(ROOT, 'game-metadata.js')).href)).default;
    const items = voiceItems(meta);
    mkdirSync(OUT_DIR, { recursive: true });
    const manifest = path.join(OUT_DIR, '_voice-manifest.tmp.json');
    writeFileSync(manifest, JSON.stringify(items), 'utf8');
    try {
        const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', 'audio', 'gen-skill-voice.ps1'), '-Manifest', manifest], { encoding: 'utf8' });
        process.stdout.write(r.stdout || '');
        if (r.status !== 0) { process.stderr.write(r.stderr || ''); process.exit(r.status || 1); }
    } finally {
        rmSync(manifest, { force: true });
    }
    for (const it of items) {
        const size = statSync(it.out).size;
        console.log(`${path.basename(it.out)}  ${it.text}  ${size} B`);
    }
    // 自检：24 个 wav 都是 RIFF/WAVE
    for (const it of items) {
        const b = readFileSync(it.out);
        if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('bad wav: ' + it.out);
    }
}
