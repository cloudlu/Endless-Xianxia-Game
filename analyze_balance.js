/**
 * 地图难度分析（2026-12-20 平衡重构后重写；2026-12-23 加入输出优势归一化口径）
 *
 * 之前：用正则从 game-metadata.js 抠配置 + 手抄的怪物百分比公式 + 「realm×30+stage×10+level」的玩家估算——三处都和真实不一致。
 * 现在：直接 import metadata，怪物走真实的 src/combat/EnemyScaling.js（map.js / dungeon.js 同一个标尺），
 *       玩家走 EnemyScaling.standardPlayerStats（与 game.js 升级流程逐点交叉验证过）。
 *
 * 口径（--player T 时叠加归一化）：怪先 scaleEnemy，再 EnemyScaling.normalizeByPower（2026-12-23 平衡 §8.2①，
 *       与 map.js::createEnemy 同一公式：D = 玩家普攻期望输出 / 标准玩家，f = clamp(1+0.6(D−1), 0.25, 4.5)）。
 *       玩家画像 --profile {bare|f2p|whale|liangliang|mengmeng}：bare = 裸装（默认，D≈1 归一化不变），
 *       f2p / whale 按典型装备档估算；liangliang / mengmeng 是两个真实存档面板。
 * 输出：每张地图 × 章节 × 分区 × 种族 → 玩家打普通 / 精英 / BOSS 的刀数 / 损血；越界（契约外）的格子标 !!
 * 用法：node analyze_balance.js                        按每章等级区间中点（裸装契约检查）
 *       node analyze_balance.js --player T             指定玩家总等级，看TA在各地的表现
 *       node analyze_balance.js --player 86 --profile liangliang   真实存档画像
 *       node analyze_balance.js --json                 机器可读
 *
 * 契约（docs/systems/balance-redesign-2026-12.md §3.2/§8.3，EnemyScaling.test.js 守卫；**按 mid 种族**）：
 *   裸装：普通 3~5 刀 / 损 ≤ 30%；精英 6~11 刀 / 损 ≤ 40%；BOSS ≥ 13 刀 / 损 ≤ 65%
 *   VIP（真实档）：普通 2~3 / 精英 4~6 / BOSS 8~10 刀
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
const effCrit = r => (r <= 0.5 ? r : 0.5 + (r - 0.5) * 0.5);   // 与 CombatEngine.effectiveCriticalRate 同式（2026-12-23 §8.2②）

// 玩家画像（2026-12-23 §8.3）：bare = 裸装基准；f2p / whale 按典型档（攻 ×标准玩家倍率，防/血近似标准）；
// liangliang / mengmeng = 真实存档面板（saves/亮亮.json、saves/萌萌.json 的 getActualStats 口径）。
// skillMult 只用于输出侧展示（归一化 D 不含技能——技能是操作收益，世界不补偿）。
const PROFILES = {
    bare:      null,
    f2p:       { ratio: { atk: 1.8, def: 1.2, hp: 1.2, crit: 0.25, critDmg: 10, pet: 0.55 }, skillMult: 1.3 },
    whale:     { ratio: { atk: 3.0, def: 1.6, hp: 1.5, crit: 0.57, critDmg: 34, pet: 0.9 }, skillMult: 1.3 },
    liangliang: { fixed: { T: 86, atk: 469, def: 345, hp: 2555, crit: 0.5705, critDmg: 34, petAtk: 211, petCrit: 0.92 }, skillMult: 1.3 },
    mengmeng:  { fixed: { T: 146, atk: 581, def: 455, hp: 3687, crit: 0.723, critDmg: 0, petAtk: 226, petCrit: 0.5 }, skillMult: 1.4 },
};
const profKey = argv.includes('--profile') ? argv[argv.indexOf('--profile') + 1] : 'bare';
if (!(profKey in PROFILES)) {
    console.error(`未知画像 ${profKey}，可选：${Object.keys(PROFILES).join(' / ')}`);
    process.exit(1);
}
const profDef = PROFILES[profKey];   // bare → null（不归一化、旧契约）
const argProfile = profKey;
/**
 * 玩家完整面板（duel 侧）：bare → 标准玩家原样；ratio/fixed → 画像覆盖攻防血。
 * 与 powerProfile（归一化侧）同源，保证「归一化吸收的优势」和「打怪的输出」是同一套面板。
 */
const playerPanel = (T, P) => {
    if (!profDef) return { ...P, crit: 0.05, critDmg: 0, pet: null, skillAvg: 1 };
    const r = profDef.ratio, f = profDef.fixed;
    return {
        attack: f ? f.atk : Math.round(P.attack * r.atk),
        defense: f ? f.def : Math.round(P.defense * r.def),
        maxHp: f ? f.hp : Math.round(P.maxHp * r.hp),
        crit: f ? f.crit : r.crit,
        critDmg: f ? f.critDmg : r.critDmg,
        pet: { atk: f ? f.petAtk : Math.round(P.attack * r.pet), c: f ? f.petCrit : r.crit },
        skillAvg: 1 + (profDef.skillMult - 1) / 3,   // 冷却 2 → 3 回合放 1 次
    };
};
/** 玩家输出画像（normalizeByPower 输入，与 playerPanel 同源；§9 起需 level=玩家总等级） */
const powerProfile = (T, P) => {
    if (!profDef) return null;   // bare：不归一化（D≈1，等价）
    const p = playerPanel(T, P);
    return { attack: p.attack, defense: p.defense, level: T, critRate: p.crit, critDamage: p.critDmg,
        petAttack: p.pet.atk, petCritRate: p.pet.c, petCritMult: 1.5 };
};
const duel = (P, e) => {
    // 画像档期望值口径（2026-12-23 §8.2）：普攻 × 暴击期望（含技能冷却均值）+ 宠物每回合（打半防）× 暴击期望
    // ——与 EnemyScaling.test.js 的 VIP 守卫同一公式。
    // bare 保持旧公式逐位一致（2026-12-20 契约数字按无暴击期望标定，历史报告可对照）；bare 的 5% 暴击 ≈ +2.5% 均值，忽略不改变结论。
    if (!profDef) {
        const pd0 = damage(P.attack, e.defense), ed0 = damage(e.attack, P.defense);
        const turns0 = Math.ceil(e.hp / pd0);
        return { turns: turns0, loss: Math.min(1, ed0 * (turns0 - 1) / P.maxHp) };
    }
    const cf = 1 - effCrit(P.crit) + effCrit(P.crit) * (1.5 + P.critDmg / 100);
    const pd = damage(P.attack * P.skillAvg, e.defense) * cf
        + (P.pet ? damage(P.pet.atk, e.defense * 0.5) * (1 - effCrit(P.pet.c) + effCrit(P.pet.c) * 1.5) : 0);
    const ed = damage(e.attack, P.defense);
    const turns = Math.ceil(e.hp / pd);
    return { turns, loss: Math.min(1, ed * (turns - 1) / P.maxHp) };
};
// 契约按画像切换：裸装用旧契约；VIP 画像用 §8.3 目标带（刀数下移，损血上限放宽到 BOSS 65% 不变）
const VIP_CONTRACT = { normal: { t: [2, 3], l: 0.30 }, elite: { t: [4, 6], l: 0.40 }, boss: { t: [8, 11], l: 0.65 } };
const CONTRACT = profDef ? VIP_CONTRACT : { normal: { t: [3, 5], l: 0.30 }, elite: { t: [6, 11], l: 0.40 }, boss: { t: [13, 99], l: 0.65 } };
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
                        // 2026-12-23 §8.2①：怪先 scaleEnemy 再按玩家输出优势归一化（与 map.js::createEnemy 同一公式）；
                        // bare 画像 powerProfile 返回 null → normalizeByPower 原样返回（裸装 D≈1，等价于旧行为）
                        const e0 = E.scaleEnemy(row, T, kind, mapPool, meta.realmConfig);
                        const e = E.normalizeByPower(e0, T, powerProfile(T, P), {
                            damage, effectiveCriticalRate: effCrit
                        }, meta.realmConfig);
                        r[kind] = { hp: e.hp, attack: e.attack, defense: e.defense, ...duel(playerPanel(T, P), e) };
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
    const ct = (c, k) => `${c[k].t[0]}~${c[k].t[1]}刀 损≤${Math.round(c[k].l * 100)}%`;
    console.log(`画像  ${argProfile}${argPlayer ? `（T${argPlayer}）` : ''}   契约  普通 ${ct(CONTRACT, 'normal')} | 精英 ${ct(CONTRACT, 'elite')} | BOSS ${ct(CONTRACT, 'boss')}   （!! = 越界）\n`);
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
