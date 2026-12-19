#!/usr/bin/env node
// 图片引用审计：源码里引用的图片 ↔ 磁盘上的图片 三方对照
//
// 用法（项目根目录）：node scripts/art/audit-images.mjs
//   --unused   只列「磁盘上有、源码没引用」的
//   --missing  只列「源码引用了、磁盘上没有」的
//   --dynamic  只列动态拼接（含 ${}，需人工核对）
//
// 输出三段：
//   1. 引用了但磁盘上不存在（静态字符串引用，带 file:line）→ 必须为 0
//   2. 动态拼接（`Images/qstyle/${...}.webp` 这类）→ 列出来人工核对
//   3. 磁盘上有但源码没直接引用 → 清理候选（中间产物 / 旧图），删前确认不在动态拼接覆盖范围内
// 注意：Images/qstyle/ 下的批量前缀（enemy-/pet-/male-/female-/map-/dungeon-/equip-/potion-）走动态拼接，不算「未引用」。
// 结果是候选清单不是判决——「未引用」里可能仍有被动态拼到的，删之前对照第 2 段。
//
// 「图待出」豁免：引用所在行尾带 `// 图待出` 注释的，不算 missing，单列在「待出」段（出图后把注释删掉就归位）。
// 用途：建筑 / 图标已登记路径、图还在画——<img> 404 会回退 FA，不想让审计因此常红。
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP_DIR = new Set(['node_modules', '.git', 'tests', 'scripts', 'docs', 'data', '.vscode', 'dist', 'build']);
const CODE_EXT = new Set(['.js', '.mjs', '.html', '.css', '.json']);
const DYNAMIC_PREFIX = /qstyle\/(enemy|pet|male|female|map|dungeon|equip|potion)-/;
const PENDING_MARK = /\/\/\s*图待出/;
const args = new Set(process.argv.slice(2));
const want = (k) => !args.size || args.has('--all') || args.has(k);

const codeFiles = [];
(function walk(d) {
    for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(path.join(d, e.name)); continue; }
        if (CODE_EXT.has(path.extname(e.name))) codeFiles.push(path.join(d, e.name));
    }
})(ROOT);

const images = new Set();
(function walkImg(d) {
    for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walkImg(p); continue; }
        if (/\.(webp|png|jpg|jpeg|gif|svg)$/i.test(e.name)) images.add(path.relative(ROOT, p).replace(/\\/g, '/'));
    }
})(ROOT);

const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
// 静态引用："Images/.../x.webp" 或 'assets/.../x.jpg'
const STATIC_REF = /["'`]((?:Images|assets)\/[^"'`\s${}]+?\.(?:webp|png|jpg|jpeg|gif|svg))["'`]/g;
// 动态引用：路径里带 ${}
const DYN_REF = /["'`]((?:Images|assets)\/[^"'`]*\$\{[^"'`]*)["'`]/g;
const refs = new Map();     // image -> [file:line]
const pending = new Map();  // image -> [file:line]（行尾带「图待出」，不算 missing）
const dynamic = [];         // file:line  pattern
for (const f of codeFiles) {
    readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
        // 整行注释（qart.js 资源表里「出一张登记一张」的注释行带引号路径）不算引用
        if (/^\s*\/\//.test(line)) return;
        const isPending = PENDING_MARK.test(line);
        let m; STATIC_REF.lastIndex = 0;
        while ((m = STATIC_REF.exec(line))) {
            const bag = isPending ? pending : refs;
            if (!bag.has(m[1])) bag.set(m[1], []);
            bag.get(m[1]).push(`${rel(f)}:${i + 1}`);
        }
        DYN_REF.lastIndex = 0;
        while ((m = DYN_REF.exec(line))) dynamic.push(`${rel(f)}:${i + 1}  ${m[1]}`);
    });
}

const missing = [...refs.keys()].filter(p => !images.has(p)).sort();
const stillPending = [...pending.keys()].filter(p => !images.has(p)).sort();
const unused = [...images].filter(p => !refs.has(p) && !DYNAMIC_PREFIX.test(p)).sort();

const out = [];
if (want('--missing')) {
    out.push(`=== 引用了但磁盘上不存在 (${missing.length}) ===`);
    for (const p of missing) out.push(`  ${p}   <- ${refs.get(p).slice(0, 3).join(', ')}`);
    out.push(`=== 图待出（行尾「// 图待出」，不计入 missing）(${stillPending.length}) ===`);
    for (const p of stillPending) out.push(`  ${p}   <- ${pending.get(p).slice(0, 3).join(', ')}`);
    out.push('');
}
if (want('--dynamic')) {
    out.push(`=== 动态拼接（需人工核对）(${dynamic.length}) ===`);
    for (const d of dynamic) out.push('  ' + d);
    out.push('');
}
if (want('--unused')) {
    out.push(`=== 磁盘上有、源码没直接引用（清理候选，删前对照动态拼接）(${unused.length}) ===`);
    for (const p of unused) out.push('  ' + p);
}
console.log(out.join('\n'));
if (missing.length) process.exitCode = 1;
