#!/usr/bin/env node
/**
 * 充值卡密管理工具（仅本地命令行使用，不暴露任何 HTTP 接口）
 *
 * 用法：
 *   node scripts/recharge-codes.mjs gen   --jade 6480 --label 648元档 --count 10   生成 10 张 648 元档卡密
 *   node scripts/recharge-codes.mjs list                                                   查看用量（已用 / 可用 / 作废）
 *   node scripts/recharge-codes.mjs list --unused                                          只列未用的卡密（发给玩家用）
 *   node scripts/recharge-codes.mjs list --jade 6480                                       只看某个档位
 *   node scripts/recharge-codes.mjs revoke  ABCD-EFGH                                      作废一张未用的卡
 *
 * 说明：
 *   - 卡密一次性、全局唯一：每张只能被兑换一次（不分用户），兑换记录 usedBy / usedAt 写回文件
 *   - 文件：config/vipcode.json（可用 DATA_ROOT 环境变量改位置，与 server.js 一致）
 *   - 生成后不用重启服务：server 每次兑换都重读文件
 *   - 环境变量 DATA_ROOT 缺省为仓库根目录
 */
import path from 'node:path';
import { fileURLToPath } from 'url';
import RechargeCodes from '../src/server/RechargeCodes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_ROOT = process.env.DATA_ROOT ? path.resolve(process.env.DATA_ROOT) : ROOT;
const FILE = path.join(DATA_ROOT, 'config', 'vipcode.json');

// 解析 --key value / --flag
function parseArgs(argv) {
    const out = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            const k = a.slice(2);
            const next = argv[i + 1];
            if (next !== undefined && !next.startsWith('--')) { out[k] = next; i++; } else out[k] = true;
        } else out._.push(a);
    }
    return out;
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];
const rc = new RechargeCodes(FILE);
const pad = (s, n) => String(s).padEnd(n);

function usage() {
    console.log(`用法：
  node scripts/recharge-codes.mjs gen   --jade <仙玉> [--label <档位名>] --count <张数>
  node scripts/recharge-codes.mjs list  [--unused] [--jade <仙玉>]
  node scripts/recharge-codes.mjs revoke <卡密>`);
    process.exit(1);
}

try {
    if (cmd === 'gen') {
        const jade = Number(args.jade), count = Number(args.count);
        if (!Number.isFinite(jade) || jade <= 0) { console.error('缺少 --jade（仙玉数，正整数）'); usage(); }
        if (!Number.isInteger(count) || count <= 0) { console.error('缺少 --count（张数，正整数）'); usage(); }
        const codes = rc.generate({ count, jade, label: args.label });
        const st = rc.stats();
        console.log(`已生成 ${count} 张「${args.label || jade + '仙玉'}」卡密（${jade} 仙玉/张）→ ${FILE}`);
        console.log('');
        codes.forEach(c => console.log('  ' + c));
        console.log('');
        console.log(`当前共 ${st.total} 张：可用 ${st.available}，已用 ${st.used}`);
    } else if (cmd === 'list') {
        // 直接读文件拿完整卡片（RechargeCodes 对外只给统计和价目表）
        const data = JSON.parse((await import('node:fs')).readFileSync(FILE, 'utf8'));
        const cards = Object.entries(data.codes || {}).filter(([, c]) => !args.jade || c.jade === Number(args.jade));
        const unused = cards.filter(([, c]) => !c.usedBy);
        const used = cards.filter(([, c]) => c.usedBy);
        console.log(`卡密文件：${FILE}`);
        console.log(`共 ${cards.length} 张：可用 ${unused.length}，已用 ${used.length}`);
        if (args.unused) {
            console.log('');
            unused.forEach(([code, c]) => console.log(`  ${pad(code, 12)} ${pad(c.jade, 6)} ${c.label}`));
        } else {
            if (unused.length) {
                console.log('\n[可用]');
                unused.forEach(([code, c]) => console.log(`  ${pad(code, 12)} ${pad(c.jade, 6)} ${c.label}`));
            }
            if (used.length) {
                console.log('\n[已用]');
                used.sort((a, b) => String(a[1].usedAt).localeCompare(String(b[1].usedAt))).forEach(([code, c]) => console.log(`  ${pad(code, 12)} ${pad(c.jade, 6)} ${c.label}  → ${c.usedBy}  ${String(c.usedAt || '').slice(0, 19).replace('T', ' ')}`));
            }
        }
        console.log('\n[价目表]');
        rc.listPackages().forEach(p => console.log(`  ${pad(p.jade, 6)} ${p.label}`));
    } else if (cmd === 'revoke') {
        const code = args._[1];
        if (!code) { console.error('缺少卡密'); usage(); }
        const ok = rc.revoke(code);
        console.log(ok ? `已作废 ${code.toUpperCase()}` : `未作废 ${String(code).toUpperCase()}：不存在，或已被使用（已收的卡不能作废，如需退款请手动改存档）`);
        process.exit(ok ? 0 : 1);
    } else {
        usage();
    }
} catch (e) {
    console.error('错误：', e.message);
    process.exit(1);
}
