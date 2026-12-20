/**
 * 地图难度分析（2026-12-20 平衡重构后重写）
 *
 * 之前：用正则从 game-metadata.js 抠配置 + 手抄的怪物百分比公式 + 「realm×30+stage×10+level」的玩家估算——三处都和真实不一致。
 * 现在：直接 import metadata，怪物走真实的 src/combat/EnemyScaling.js（map.js / dungeon.js 同一个标尺），
 *       玩家走 EnemyScaling.standardPlayerStats（与 game.js 升级流程逐点交叉验证过）。
 *
 * 输出：每张地图 × 章节 × 分区 × 种族 → 同级裸装玩家打普通 / 精英 / BOSS 的刀数 / 损血；越界（契约外）的格子标 !!
 * 用法：node analyze_balance.js            按每章等级区间中点
 *       node analyze_balance.js --player T  指定玩家总等级，看TA在各地的表现
 *       node analyze_balance.js --json      机器可读
 *
 * 契约（docs/systems/balance-redesign-2026-12.md §3.2，EnemyScaling.test.js 守卫；**按 mid 种族**）：
 *   普通 3~5 刀 / 损 ≤ 30%；精英 6~11 刀 / 损 ≤ 40%；BOSS ≥ 13 刀 / 损 ≤ 65%
 * weak / strong 是种族档（0.9 / 1.1），相对 mid 整体偏易 / 偏难，!! 标出来是预期内的：
 *   weak  BOSS 13~17 刀（可 <13）；strong 普通 4~5 刀损 26~35%（可 >30%）、strong BOSS 18~26 刀损 ~80%
 * 真正要警惕的是「同档内漂移」：同一档同一 kind 的损血跨度全程应 ≤ 10%（曲线结构问题，不是调参能解决的）。
 */
import fs from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const meta = (await import(pathToFileURL(path.join(ROOT, 'game-metadata.js')).href)).default;
const win = {};
const ctx = { window: win, Math, Number, Object, Array };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/combat/EnemyScaling.js'), 'utf8'), ctx, { filename: 'EnemyScaling.js' });
const E = win.EnemyScaling;

const argv = process.argv.slice(2);
const argPlayer = argv.includes('--player') ? Number(argv[argv.indexOf('--player') + 1]) : null;
const asJson = argv.includes('--json');

// 与 CombatEngine.damage 同式（atk² / (atk + K·def)，K = CombatEngine.DEFENSE_COEFFICIENT）；这里不加载 CombatEngine（它是 class 脚本，可直接 vm，但这里只要一个数）
const K = 2;
const damage = (atk, def) => Math.floor(atk * atk / (atk + K * def));
const duel = (P, e) => {
    const pd = damage(P.attack, e.defense), ed = damage(e.attack, P.defense);
    const turns = Math.ceil(e.hp / pd);
    return { turns, loss: Math.min(1, ed * (turns - 1) / P.maxHp) };
};
const CONTRACT = { normal: { t: [3, 5], l: 0.30 }, elite: { t: [6, 11], l: 0.40 }, boss: { t: [13, 99], l: 0.65 } };
const inContract = (kind, d) => d.turns >= CONTRACT[kind].t[0] && d.turns <= CONTRACT[kind].t[1] && d.loss <= CONTRACT[kind].l;

const tierName = t => t < 1 ? 'weak' : t > 1 ? 'strong' : 'mid';
const fmt = d => `${String(d.turns).padStart(2)}刀/损${String(Math.round(d.loss * 100)).padStart(3)}%`;

const rows = [];
for (const [mapType, chapters] of Object.entries(meta.mapChapters)) {
    const bg = meta.mapBackgrounds.find(b => b.type === mapType);
    // 种族档按【本地图种族池】分位——和 map.js::createEnemy 同一口径（pool = mapEnemyMapping[mapType] 解析成行）
    const mapPool = (meta.mapEnemyMapping[mapType] || []).map(n => meta.enemyTypes.find(e => e.name === n)).filter(Boolean);
    for (const ch of chapters) {
        const [lo, hi] = ch.level;
        // 每章取三个采样：章首 / 章中 / 章尾（玩家在该章里会从 lo 练到 hi）
        const samples = argPlayer ? [argPlayer] : [lo, Math.round((lo + hi) / 2), hi];
        for (const T of samples) {
            const P = E.standardPlayerStats(T, meta.realmConfig);
            for (const pool of ch.zones) {
                for (const name of pool) {
                    const row = meta.enemyTypes.find(e => e.name === name);
                    if (!row) { rows.push({ mapType, map: bg?.name, chapter: ch.name, T, name, missing: true }); continue; }
                    const tier = E.raceTier(row, mapPool);
                    const r = { mapType, map: bg?.name, chapter: ch.name, T, name, tier: tierName(tier), tierMul: tier };
                    for (const kind of ['normal', 'elite', 'boss']) {
                        const e = E.scaleEnemy(row, T, kind, mapPool, meta.realmConfig);
                        r[kind] = { hp: e.hp, attack: e.attack, defense: e.defense, ...duel(P, e) };
                    }
                    rows.push(r);
                }
            }
        }
    }
}

const missing = rows.filter(r => r.missing);
const bad = rows.filter(r => !r.missing && (!inContract('normal', r.normal) || !inContract('elite', r.elite) || !inContract('boss', r.boss)));

if (asJson) {
    console.log(JSON.stringify({ missing: missing.map(r => r.name), outOfContract: bad, rows }, null, 2));
} else {
    const K2 = E.KIND_COEFFICIENTS;
    console.log('=== 地图难度分析（怪 = EnemyScaling 同级标准玩家 × 系数 × 种族档；伤害 atk²/(atk+2·def)）===');
    console.log(`系数  普通 hp ${K2.normal.hp} atk ${K2.normal.atk} def ${K2.normal.def} | 精英 ${K2.elite.hp}/${K2.elite.atk}/${K2.elite.def} | BOSS ${K2.boss.hp}/${K2.boss.atk}/${K2.boss.def}`);
    console.log(`契约  普通 3~5 刀 损≤30% | 精英 6~11 刀 损≤40% | BOSS ≥13 刀 损≤65%   （!! = 越界）${argPlayer ? `   玩家 T${argPlayer}` : '   每章采样 首/中/尾'}\n`);
    let lastMap = null, lastCh = null, lastT = null;
    for (const r of rows) {
        if (r.missing) continue;
        if (r.map !== lastMap) { console.log(`\n■ ${r.map} (${r.mapType})`); lastMap = r.map; lastCh = null; }
        if (r.chapter !== lastCh) { console.log(`  ${r.chapter}`); lastCh = r.chapter; lastT = null; }
        if (r.T !== lastT) { console.log(`    T${r.T}`); lastT = r.T; }
        const mark = k => inContract(k, r[k]) ? '  ' : '!!';
        console.log(`      ${r.name.padEnd(6, '　')} ${r.tier.padEnd(6)} 普通 ${fmt(r.normal)} ${mark('normal')} 精英 ${fmt(r.elite)} ${mark('elite')} BOSS ${fmt(r.boss)} ${mark('boss')}   怪属性(普通) hp ${r.normal.hp} atk ${r.normal.attack} def ${r.normal.defense}`);
    }
    console.log(`\n=== 汇总 ===`);
    console.log(`格子 ${rows.length - missing.length}，契约外 ${bad.length}，未在 enemyTypes 的怪名 ${missing.length}${missing.length ? '：' + [...new Set(missing.map(r => r.name))].join('、') : ''}`);
    if (bad.length) {
        const byReason = {};
        for (const b of bad) {
            for (const k of ['normal', 'elite', 'boss']) {
                const d = b[k], c = CONTRACT[k];
                if (d.turns < c.t[0]) (byReason[`${k} 刀数过少(<${c.t[0]})`] ??= []).push(`${b.map}/${b.chapter}/T${b.T}/${b.name}`);
                if (d.turns > c.t[1]) (byReason[`${k} 刀数过多(>${c.t[1]})`] ??= []).push(`${b.map}/${b.chapter}/T${b.T}/${b.name}`);
                if (d.loss > c.l) (byReason[`${k} 损血过重(>${Math.round(c.l * 100)}%)`] ??= []).push(`${b.map}/${b.chapter}/T${b.T}/${b.name}`);
            }
        }
        for (const [why, list] of Object.entries(byReason)) console.log(`  ${why}: ${list.length} 例，如 ${list.slice(0, 3).join('；')}`);
    }
}
