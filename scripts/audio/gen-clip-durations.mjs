// 生成 SKILL_CLIP_MS（技能念白 clip 实测时长表）——ffprobe 逐条测 assets/audio/voice/skills/{m,f}/*.mp3
// 用法：node scripts/audio/gen-clip-durations.mjs   （入库新素材后重跑一次）
import { spawnSync } from 'node:child_process';
import { readdirSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const pkg = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
let FF = 'ffmpeg';
outer: for (const d of readdirSync(pkg)) {
    if (!d.startsWith('Gyan.FFmpeg')) continue;
    for (const sub of readdirSync(path.join(pkg, d))) {
        const bin = path.join(pkg, d, sub, 'bin');
        try { if (readdirSync(bin).includes('ffmpeg.exe')) { FF = path.join(bin, 'ffmpeg.exe'); break outer; } } catch { /* skip */ }
    }
}
const FP = FF.replace(/ffmpeg(\.exe)?$/, 'ffprobe$1');

const dur = (f) => {
    const q = spawnSync(FP, ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8', timeout: 15000 });
    const v = parseFloat(q.stdout.trim());
    // ⚠️ 必须毫秒（整数）：消费方 SkillVoicePlayer._armTimeout(clipMs / rate + 1000) 和
    // targetMs 动画窗口都是 ms。2026-12-30 曾生成成秒（0.9）→ 超时算出 1001ms →
    // 每条念白 1 秒整被掐（玩家报告「技能只播放了一半声音」）；变速比也恒 <1 不生效。
    // 单位门测试 tests/audio/skillClipDurations.test.js 锁 300~10000ms。
    return Number.isNaN(v) ? null : Math.round(v * 1000);
};

const table = { m: {}, f: {} };
let missing = { m: [], f: [] };
for (const g of ['m', 'f']) {
    const dir = path.join(ROOT, 'assets', 'audio', 'voice', 'skills', g);
    for (const f of readdirSync(dir).filter(x => x.endsWith('.mp3'))) {
        const key = f.replace('.mp3', '');
        const d = dur(path.join(dir, f));
        if (d === null) missing[g].push(key); else table[g][key] = d;
    }
}

// 生成 ESM（CRLF 对齐仓库现状）——带再生说明
const lines = [
    '/**',
    ' * SKILL_CLIP_MS — 技能念白 clip 实测时长（**毫秒**，整数）。',
    ' * 2026-12-30 语音贴动画：AudioManager 用它把素材时长传给 SkillVoicePlayer，',
    ' * clip 比技能动画窗口长 → 播放端 playbackRate 变速不变调压进去（素材本身不截断）。',
    ' * ⚠️ 本文件由 scripts/audio/gen-clip-durations.mjs 生成——素材重录 / 入库后重跑一次再生成。',
    ' */',
    `export const SKILL_CLIP_MS = ${JSON.stringify(table, null, 4).replace(/\n/g, '\r\n')};`,
    '',
];
const OUT = path.join(ROOT, 'src', 'audio', 'skillClipDurations.js');
const old = (() => { try { return readFileSync(OUT, 'utf8'); } catch { return ''; } })();
writeFileSync(OUT, lines.join('\r\n'), 'utf8');
console.log(`SKILL_CLIP_MS: m=${Object.keys(table.m).length} f=${Object.keys(table.f).length} 条 → src/audio/skillClipDurations.js`);
if (missing.m.length || missing.f.length) console.log('ffprobe 失败:', JSON.stringify(missing));
