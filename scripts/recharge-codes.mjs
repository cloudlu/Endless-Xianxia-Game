#!/usr/bin/env node
/**
 * 充值卡密管理工具（仅本地命令行使用，不暴露任何 HTTP 接口）
 *
 * 用法：
 *   node scripts/recharge-codes.mjs gen   --jade 6480 --label 648元档 --count 10   生成 10 张 648 元档卡密
 *   node scripts/recharge-codes.mjs gen   --jade 60,360,6480 --count 3             按档位批量：每个档位各生成 3 张
 *   node scripts/recharge-codes.mjs list                                                   查看用量（按档位分组：已用 / 可用）
 *   node scripts/recharge-codes.mjs list --unused                                          只列未用的卡密（发给玩家用）
 *   node scripts/recharge-codes.mjs list --jade 6480                                       只看某个档位
 *   node scripts/recharge-codes.mjs revoke ABCD-EFGH                                       作废一张未用的卡
 *   node scripts/recharge-codes.mjs revoke ABCD-EFGH --used                                撤销一张已用的卡（恢复为可用）
 *
 * 说明：
 *   - 卡密一次性、全局唯一：每张只能被兑换一次（不分用户），兑换记录 usedBy / usedAt 写回文件
 *   - 文件：config/vipcode.json（可用 DATA_ROOT 环境变量改位置，与 server.js 一致）
 *   - 生成后不用重启服务：server 每次兑换都重读文件
 *   - 环境变量 DATA_ROOT 缺省为仓库根目录
 *   - 撤销已用卡（revoke --used）只恢复卡密，**不改玩家存档**：兑换时已经到账的仙玉 / VIP 累计 /
 *     redeemedCodes 由管理员按脚本打印的数值手动处理（saves/<用户名>.json）
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'url';
import RechargeCodes from '../src/server/RechargeCodes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_ROOT = process.env.DATA_ROOT ? path.resolve(process.env.DATA_ROOT) : ROOT;
const FILE = path.join(DATA_ROOT, 'config', 'vipcode.json');
const SAVE_DIR = path.join(DATA_ROOT, 'saves');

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
  node scripts/recharge-codes.mjs gen   --jade <仙玉，多个档位用逗号分隔> [--label <档位名>] --count <每个档位的张数>
  node scripts/recharge-codes.mjs list  [--unused] [--jade <仙玉>]
  node scripts/recharge-codes.mjs revoke <卡密> [--used]

示例：
  gen --jade 60,360,6480 --count 3     三个档位各生成 3 张
  revoke ABCD-EFGH --used              撤销已用卡（恢复为可用，存档需手动处理）`);
    process.exit(1);
}

// 解析 --jade：单个数字或逗号分隔的多个；全部必须是正数
function parseJadeList(v) {
    if (v === undefined || v === true) return null;
    const list = String(v).split(',').map(s => s.trim()).filter(Boolean).map(Number);
    if (!list.length || list.some(n => !Number.isFinite(n) || n <= 0)) return null;
    return [...new Set(list)];
}

// 按档位分组展示
function printGrouped(cards) {
    const groups = new Map();
    for (const c of cards) {
        if (!groups.has(c.jade)) groups.set(c.jade, { label: c.label, cards: [] });
        groups.get(c.jade).cards.push(c);
    }
    console.log(`共 ${cards.length} 张，${groups.size} 个档位`);
    for (const [jade, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
        const used = g.cards.filter(c => c.usedBy).length;
        console.log(`\n[${pad(g.label, 10)} ${pad(jade, 6)} 仙玉]  可用 ${g.cards.length - used}，已用 ${used}`);
        if (args.unused) {
            g.cards.filter(c => !c.usedBy).forEach(c => console.log(`  ${pad(c.code, 12)}`));
        } else {
            g.cards.filter(c => !c.usedBy).forEach(c => console.log(`  ${pad(c.code, 12)} 可用`));
            g.cards.filter(c => c.usedBy).sort((a, b) => String(a.usedAt).localeCompare(String(b.usedAt)))
                .forEach(c => console.log(`  ${pad(c.code, 12)} 已用 → ${c.usedBy}  ${String(c.usedAt || '').slice(0, 19).replace('T', ' ')}`));
        }
    }
}

try {
    if (cmd === 'gen') {
        const jades = parseJadeList(args.jade);
        if (!jades) { console.error('缺少或非法的 --jade（仙玉数，正整数；多个档位用逗号分隔，如 60,360,6480）'); usage(); }
        const count = Number(args.count);
        if (!Number.isInteger(count) || count <= 0) { console.error('缺少 --count（每个档位的张数，正整数）'); usage(); }

        let total = 0;
        for (const jade of jades) {
            // 多档位批量时 --label 只对第一个档位有意义，其余按 "<jade>仙玉" 命名（与 generate 的缺省一致）
            const label = jades.length === 1 ? args.label : undefined;
            const codes = rc.generate({ count, jade, label });
            total += codes.length;
            console.log(`已生成 ${count} 张「${label || jade + '仙玉'}」卡密（${jade} 仙玉/张）`);
            codes.forEach(c => console.log('  ' + c));
            console.log('');
        }
        const st = rc.stats();
        console.log(`共生成 ${total} 张 → ${FILE}`);
        console.log(`当前共 ${st.total} 张：可用 ${st.available}，已用 ${st.used}`);
    } else if (cmd === 'list') {
        const cards = rc.list().filter(c => !args.jade || c.jade === Number(args.jade));
        console.log(`卡密文件：${FILE}`);
        if (args.unused) {
            const unused = cards.filter(c => !c.usedBy);
            console.log(`未用 ${unused.length} 张`);
            console.log('');
            unused.sort((a, b) => a.jade - b.jade).forEach(c => console.log(`  ${pad(c.code, 12)} ${pad(c.jade, 6)} ${c.label}`));
        } else {
            console.log('');
            printGrouped(cards);
        }
        console.log('\n[价目表]');
        rc.listPackages().forEach(p => console.log(`  ${pad(p.jade, 6)} ${p.label}`));
    } else if (cmd === 'revoke') {
        const code = args._[1];
        if (!code) { console.error('缺少卡密'); usage(); }
        if (args.used) {
            // 撤销已用卡：恢复卡密 + 打印存档里需要手动回滚的数值（脚本不改存档）
            const r = rc.restoreUsed(code);
            if (!r.ok) {
                console.error(r.reason === 'unused'
                    ? `${code.toUpperCase()} 还未被使用，不需要撤销（作废未用的卡请去掉 --used）`
                    : `${code.toUpperCase()} 不存在`);
                process.exit(1);
            }
            console.log(`已撤销 ${code.toUpperCase()}：恢复为可用（原兑换人 ${r.usedBy}，${String(r.usedAt).slice(0, 19).replace('T', ' ')}）`);
            console.log('');
            console.log('⚠ 玩家存档未自动回滚。如需收回，请手动修改以下存档：');
            const saveFile = path.join(SAVE_DIR, `${r.usedBy}.json`);
            console.log(`  文件：${saveFile}${fs.existsSync(saveFile) ? '' : '  （未找到）'}`);
            console.log(`  resources.jade         -= ${r.jade}`);
            console.log(`  vip.totalRecharged     -= ${r.jade}   → VIP 等级按 server.js 的 VIP_LEVELS 重算`);
            console.log(`  vip.redeemedCodes      移除 "${code.toUpperCase()}"`);
            console.log('');
            console.log('  （玩家在线时改存档会被下一次自动保存覆盖，请先让玩家下线或停服）');
            process.exit(0);
        }
        const ok = rc.revoke(code);
        console.log(ok ? `已作废 ${code.toUpperCase()}` : `未作废 ${String(code).toUpperCase()}：不存在，或已被使用（已用的卡如需撤销请加 --used）`);
        process.exit(ok ? 0 : 1);
    } else {
        usage();
    }
} catch (e) {
    console.error('错误：', e.message);
    process.exit(1);
}
