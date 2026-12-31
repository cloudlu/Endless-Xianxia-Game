// 生成 BARK_CLIP_MS（战斗喊话 clip 实测时长表，毫秒）——ffprobe 逐条测 assets/audio/voice/barks/**/*.wav
// 用法：node scripts/audio/gen-bark-durations.mjs   （入库新素材后重跑一次）
// ⚠️ 单位必须是毫秒整数——skillClipDurations 曾生成成秒（0.9s 当 0.9ms），超时算出 1001ms
//    导致每条念白 1 秒整被掐（2026-12-30 玩家报告「只播放一半」）。单位门测试锁 300~10000ms。
import { spawnSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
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
    return Number.isNaN(v) ? null : Math.round(v * 1000);   // 毫秒整数（教训见文件头）
};

const table = { m: {}, f: {}, monster: {} };
for (const src of ['m', 'f', 'monster']) {
    const dir = path.join(ROOT, 'assets', 'audio', 'voice', 'barks', src);
    let files = [];
    try { files = readdirSync(dir).filter(x => x.endsWith('.wav')); } catch { /* 目录没有 → 空 */ }
    for (const f of files) {
        const d = dur(path.join(dir, f));
        if (d !== null) table[src][f.replace('.wav', '')] = d;
        else console.log(`ffprobe 失败: ${src}/${f}`);
    }
}

// 生成 ESM（CRLF 对齐仓库现状）
const lines = [
    '/**',
    ' * BARK_CLIP_MS — 战斗喊话 clip 实测时长（**毫秒**，整数）。',
    ' * 2026-12-31 喊话贴窗口：scheduleBark 用它把素材时长传进 playbackRate 计算，',
    ' * clip 比喊话窗口（enter 2500ms / 其它 2000ms）长 → 变速不变调压进去（夹 1.4×）。',
    ' * ⚠️ 本文件由 scripts/audio/gen-bark-durations.mjs 生成——素材入库 / 重录后重跑一次再生成。',
    ' * ⚠️ 单位门测试 tests/audio/barkClipDurations.test.js 锁毫秒量级——秒回退直接红。',
    ' */',
    `export const BARK_CLIP_MS = ${JSON.stringify(table, null, 4).replace(/\n/g, '\r\n')};`,
    '',
];
writeFileSync(path.join(ROOT, 'src', 'audio', 'barkClipDurations.js'), lines.join('\r\n'), 'utf8');
console.log(`BARK_CLIP_MS: m=${Object.keys(table.m).length} f=${Object.keys(table.f).length} monster=${Object.keys(table.monster).length} 条 → src/audio/barkClipDurations.js`);
