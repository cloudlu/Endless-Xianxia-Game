// 原始素材重命名：art-sources/voice/{男声|女声}/第一部分/录音 (N).m4a → 技能名.m4a（与录音单第一部分顺序一致）
// 用法：node scripts/audio/rename-raw-voice.mjs           dry-run 预览
//       node scripts/audio/rename-raw-voice.mjs --go      实际重命名
import { readdirSync, renameSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const GO = process.argv.includes('--go');
const SRC = path.join(ROOT, 'art-sources', 'voice');

// 录音单第一部分顺序 = PRINT_ORDER（攻击 6 → 防御 6 → 恢复 6 → 特殊 6）
const NAMES = [
    '重击', '气刃斩', '玄剑诀', '紫焰掌', '寂灭一击', '鸿蒙紫气',
    '铁布衫', '真气护盾', '灵甲术', '金光护体', '五行神护', '混沌神盾',
    '耐力恢复', '回春术', '春风化雨', '涅槃之光', '彩羽凰涅槃', '天道神佑',
    '武者直觉', '追风步', '分身术', '丹火焚天', '神识感应', '万象归一',
];
const seqOf = (stem) => {
    const m = stem.match(/^录音(?: ?\((\d+)\))?$/);
    return m ? (m[1] ? parseInt(m[1]) : 1) : null;
};

let n = 0, skip = 0;
const walk = (dir) => {
    for (const f of readdirSync(dir)) {
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) { walk(p); continue; }
        if (!f.toLowerCase().endsWith('.m4a')) continue;
        const stem = f.replace(/\.m4a$/i, '');
        const seq = seqOf(stem);
        if (seq === null || seq < 1 || seq > 24) { skip++; continue; }
        const name = NAMES[seq - 1];
        const target = path.join(dir, `${name}.m4a`);
        if (target === p) { skip++; continue; }
        if (existsSync(target)) { console.log(`冲突（目标已存在，跳过）: ${path.relative(SRC, p)} → ${name}.m4a`); skip++; continue; }
        console.log(`${path.relative(SRC, p)}  →  ${name}.m4a`);
        if (GO) renameSync(p, target);
        n++;
    }
};
walk(SRC);
console.log(`\n${GO ? '已重命名' : '预览'} ${n} 个，跳过 ${skip} 个${GO ? '' : '（--go 实际执行）'}`);
