// 语音素材入库（m4a → 游戏资产）——素材在 art-sources/voice/{男声|女声|怪物}/ 下，本脚本转格式 + 按约定路径归位
//
// 用法：
//   node scripts/audio/import-voice.mjs            dry-run：只打印「源 → 目标」映射，不改文件
//   node scripts/audio/import-voice.mjs --go       实际转换写入
//
// 目录 / 文件名约定（2026-12-30 实际素材形态）：
//   男声|女声/第一部分/录音.m4a, 录音 (2)..(24).m4a  → 按打印单顺序 = 第 N 句技能 → skills/{m|f}/skill-<id>.mp3
//     （打印顺序 = 攻击 1/5/9/13/17/21 · 防御 2/6/10/14/18/22 · 恢复 3/7/11/15/19/23 · 特殊 4/8/12/16/20/24）
//   男声|女声/第一部分/男<技能名>.m4a               → 按名字精确匹配（旧批次；与编号重复时跳过，编号为准）
//   男声|女声/第二部分/{哈|喝|嘿}.m4a               → grunt/{m|f}/attack-<1|2|3>.wav
//   男声|女声/第三部分/{A|C|D|E}<n>.m4a（可带男女前缀）→ barks/{m|f}/{enter|win|lose|leave}-<n>.wav
//   怪物/B<n>.m4a                                   → barks/monster/enter-<n>.wav（全怪物共用池，不分性别）
//   <宠物名>[拟声|一句].m4a                          → pets/<petId>[-calls|-line].wav
//
// 转换规格：44.1kHz / mono；skills → mp3 128k，其余 → wav pcm_s16le；
// 首尾静音裁到 ≤50ms（-45dB 门限）+ 响度归一（loudnorm TP=-1dBFS）。
import { spawnSync } from 'node:child_process';
import { readdirSync, mkdirSync, unlinkSync, renameSync, copyFileSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_DIR = path.join(ROOT, 'art-sources', 'voice');
const OUT = path.join(ROOT, 'assets', 'audio', 'voice');
const GO = process.argv.includes('--go');

// ---- ffmpeg 定位（PATH 没刷新时按 winget 落点兜底）----
function findFfmpeg() {
    const cands = ['ffmpeg',
        path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'),
    ];
    const pkg = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
    try {
        for (const d of readdirSync(pkg)) {
            if (!d.startsWith('Gyan.FFmpeg')) continue;
            for (const sub of readdirSync(path.join(pkg, d))) {
                const deep = path.join(pkg, d, sub);
                try { for (const s2 of readdirSync(deep)) if (s2 === 'bin') cands.push(path.join(deep, s2, 'ffmpeg.exe')); } catch { /* 文件不是目录 */ }
            }
        }
    } catch { /* Packages 目录不存在 */ }
    for (const c of cands) {
        const r = spawnSync(c, ['-version'], { encoding: 'utf8', timeout: 15000, shell: c === 'ffmpeg' });
        if (r.status === 0) return c;
    }
    return null;
}

// ---- 打印单顺序 → skill imageId（录音 (N) = 第 N 句）----
const PRINT_ORDER = [1, 5, 9, 13, 17, 21, 2, 6, 10, 14, 18, 22, 3, 7, 11, 15, 19, 23, 4, 8, 12, 16, 20, 24];
// ---- 技能名 → imageId 的兜底（旧批次带名字的文件）----
const SKILL_NAMES = {
    '重击': 1, '气刃斩': 5, '玄剑诀': 9, '紫焰掌': 13, '寂灭一击': 17, '鸿蒙紫气': 21,
    '铁布衫': 2, '真气护盾': 6, '灵甲术': 10, '金光护体': 14, '五行神护': 18, '混沌神盾': 22,
    '耐力恢复': 3, '回春术': 7, '春风化雨': 11, '涅槃之光': 15, '彩羽凰涅槃': 19, '天道神佑': 23,
    '武者直觉': 4, '追风步': 8, '分身术': 12, '丹火焚天': 16, '神识感应': 20, '万象归一': 24,
};
const PETS = { '灵狐': 'spirit_fox', '玄龟': 'mystic_turtle', '火鸦': 'fire_crow', '冰晶蝶': 'ice_butterfly', '雷鹰': 'thunder_eagle' };
const BARK_GROUP = { A: 'enter', C: 'win', D: 'lose', E: 'leave' };
const GRUNTS = { '哈': 1, '喝': 2, '嘿': 3 };

// ---- 解析一个文件 → { dest, kind, label } 或 { skip: 原因 } 或 null ----
function parseFile(relPath, fileName) {
    const stem = fileName.replace(/\.m4a$/i, '');
    const parts = relPath.split(path.sep);           // [男声, 第一部分, 录音 (2).m4a] 之类
    const top = parts[0] || '';
    const isMaleDir = top.includes('男'), isFemaleDir = top.includes('女'), isMonsterDir = top.includes('怪物');

    // 怪物池：怪物/B<n>.m4a
    if (isMonsterDir) {
        const m = stem.match(/^B(\d)$/);
        return m ? { dest: `barks/monster/enter-${m[1]}.wav`, kind: 'wav', label: `怪物入场 B${m[1]}` } : { skip: '怪物目录下不认识的名字' };
    }

    // 性别：目录名推断，文件名前缀可覆盖
    let g = isMaleDir ? 'm' : isFemaleDir ? 'f' : null;
    let rest = stem;
    if (rest.startsWith('男')) { g = 'm'; rest = rest.slice(1); }
    else if (rest.startsWith('女')) { g = 'f'; rest = rest.slice(1); }
    if (!g) {
        // 无性别目录 + 无前缀 → 只可能是宠物
        const m = rest.match(/^(灵狐|玄龟|火鸦|冰晶蝶|雷鹰)(拟声|一句)?$/);
        if (m) {
            const suffix = m[2] === '拟声' ? '-calls' : m[2] === '一句' ? '-line' : '';
            return { dest: `pets/${PETS[m[1]]}${suffix}.wav`, kind: 'wav', label: `宠物 ${m[1]}${m[2] || ''}` };
        }
        return { skip: '推断不出性别（目录名要含 男声/女声）' };
    }
    const gs = g === 'm' ? '男' : '女';

    // 喝声：哈 / 喝 / 嘿
    if (GRUNTS[rest]) return { dest: `grunt/${g}/attack-${GRUNTS[rest]}.wav`, kind: 'wav', label: `${gs}普攻喝声${GRUNTS[rest]}` };
    // 喊话：A1 / C2 / D3 / E1（怪物 B 走上面 isMonsterDir 分支；性别目录下的 B 视为误放）
    const bark = rest.match(/^([ACDE])(\d)$/);
    if (bark) return { dest: `barks/${g}/${BARK_GROUP[bark[1]]}-${bark[2]}.wav`, kind: 'wav', label: `${gs}喊话 ${bark[1]}${bark[2]}` };
    // 第一部分编号：录音 / 录音 (N) → 打印顺序第 N 句
    const seq = rest.match(/^录音(?: ?\((\d+)\))?$/);
    if (seq) {
        const n = seq[1] ? parseInt(seq[1]) : 1;
        if (n < 1 || n > 24) return { skip: `编号 ${n} 超出 1~24` };
        const id = PRINT_ORDER[n - 1];
        return { dest: `skills/${g}/skill-${id}.mp3`, kind: 'mp3', label: `${gs}第${n}句 → 技能${id}` };
    }
    // 旧批次带技能名的文件（与编号重复 → 由调用方决定跳过）
    if (SKILL_NAMES[rest]) return { dest: `skills/${g}/skill-${SKILL_NAMES[rest]}.mp3`, kind: 'mp3', label: `${gs}技能名匹配 ${rest}`, named: true };
    return { skip: '名字不认识' };
}

// ---- ffmpeg 滤镜：首尾静音裁剪（留 50ms）+ 响度归一 ----
const AF = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,loudnorm=I=-16:TP=-1:LRA=11';

async function main() {
    const ffmpeg = findFfmpeg();
    if (!ffmpeg) { console.log('FAIL: 找不到 ffmpeg'); process.exit(1); }
    const ffprobe = ffmpeg.replace(/ffmpeg(\.exe)?$/, 'ffprobe$1');
    const dur = (f) => {
        const q = spawnSync(ffprobe, ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8', timeout: 15000 });
        const v = q.status === 0 ? parseFloat(q.stdout.trim()) : NaN;
        return Number.isNaN(v) ? null : v;
    };

    // 递归收集 m4a
    const files = [];
    const walk = (dir) => {
        for (const f of readdirSync(dir)) {
            const p = path.join(dir, f);
            if (statSync(p).isDirectory()) walk(p);
            else if (f.toLowerCase().endsWith('.m4a') && !f.startsWith('~')) files.push(path.relative(SRC_DIR, p));
        }
    };
    walk(SRC_DIR);
    if (!files.length) { console.log('art-sources/voice/ 下没有 m4a'); process.exit(0); }

    const plan = [], skips = [], dupNamed = new Map();   // dest → named 源（编号优先，带名的旧档让位）
    for (const rel of files) {
        const fileName = path.basename(rel);
        const m = parseFile(rel, fileName);
        if (!m) { skips.push(`${rel}（解析失败）`); continue; }
        if (m.skip) { skips.push(`${rel}（${m.skip}）`); continue; }
        const entry = { src: path.join(SRC_DIR, rel), dest: path.join(OUT, m.dest), kind: m.kind, rel, label: m.label };
        if (m.named) { dupNamed.set(m.dest, entry); continue; }   // 先收着，编号没覆盖才用
        plan.push(entry);
    }
    for (const [dest, e] of dupNamed) {
        const abs = path.join(OUT, dest);
        if (plan.some(p => p.dest === abs)) skips.push(`${e.rel}（与编号批次同目标，跳过——编号为准）`);
        else plan.push(e);
    }
    // 目标冲突检查（同 dest 多源且都不是 named 场景理论不存在，防御一下）
    const seen = new Map();
    for (const p of plan) {
        if (seen.has(p.dest)) { console.log(`FAIL: 目标冲突 ${p.dest}\n  ${seen.get(p.dest)}\n  ${p.rel}`); process.exit(1); }
        seen.set(p.dest, p.rel);
    }

    console.log(`== ${GO ? '入库' : 'dry-run'}：${plan.length} 个文件（ffmpeg: ${ffmpeg}） ==`);
    for (const p of plan) {
        const d = dur(p.src);
        const warn = d !== null && d > 2.6 ? `  ⚠️ ${d.toFixed(1)}s 超长` : d !== null ? `  ${d.toFixed(1)}s` : '';
        console.log(`  ${p.rel}  →  ${path.relative(ROOT, p.dest)}  [${p.label}]${warn}`);
    }
    if (skips.length) { console.log(`\n跳过 ${skips.length}：`); for (const s of skips) console.log('  ' + s); }
    if (!GO) { console.log('\n（dry-run，--go 实际转换）'); process.exit(0); }

    let ok = 0, fail = 0;
    for (const p of plan) {
        mkdirSync(path.dirname(p.dest), { recursive: true });
        const tmp = p.dest + '.tmp.wav';
        const args = ['-y', '-i', p.src, '-af', AF, '-ac', '1', '-ar', '44100'];
        if (p.kind === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', '128k', p.dest);
        else args.push('-c:a', 'pcm_s16le', tmp);
        const r = spawnSync(ffmpeg, args, { encoding: 'utf8', timeout: 60000 });
        if (r.status !== 0) {
            console.log(`FAIL ${p.rel}: ${(r.stderr || '').split('\n').filter(l => l.toLowerCase().includes('error')).join(' | ').slice(0, 160) || 'exit ' + r.status}`);
            fail++;
            continue;
        }
        if (p.kind === 'wav') {
            try { unlinkSync(p.dest); } catch { /* 目标不存在 */ }
            try { renameSync(tmp, p.dest); } catch { copyFileSync(tmp, p.dest); unlinkSync(tmp); }
        }
        const d = dur(p.dest);
        console.log(`OK ${p.rel} → ${path.relative(ROOT, p.dest)}${d !== null ? '  ' + d.toFixed(1) + 's' : ''}`);
        ok++;
    }
    console.log(`\n入库 ${ok}/${plan.length}${fail ? `（失败 ${fail}）` : ''}`);
}
main();
