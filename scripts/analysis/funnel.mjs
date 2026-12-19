#!/usr/bin/env node
/**
 * 存档漏斗（只读、离线）：把 saves/*.json 聚合成「境界 × 阶段 × 在线时长桶」分布 + 解锁进度，
 * 代替「跑一个晚上模拟」来看玩家到底卡在哪。
 *
 * 用法：
 *   node scripts/analysis/funnel.mjs                      # 全部存档，按境界 / 阶段分布
 *   node scripts/analysis/funnel.mjs --bucket 30          # 时长桶改为 30 分钟（缺省 60）
 *   node scripts/analysis/funnel.mjs --realm 1            # 只看炼气期玩家（看他们卡在哪个阶段）
 *   node scripts/analysis/funnel.mjs --json               # 机器可读（接 BI / 画图）
 *
 * 输出只有聚合数字，不打印账号名、不打印路径。
 * 统计字段来自 src/core/PlayerStats.js（created / playSeconds / kills），老存档全是 0 = 未知，
 * 脚本会把它们单列成「无统计数据」，不混进时长桶里污染分布。
 *
 * DATA_ROOT 环境变量同 server.js（缺省仓库根）。
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const DATA_ROOT = process.env.DATA_ROOT ? path.resolve(process.env.DATA_ROOT) : ROOT;
const SAVE_DIR = path.join(DATA_ROOT, 'saves');

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            const k = a.slice(2);
            if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) { out[k] = argv[++i]; } else { out[k] = true; }
        }
    }
    return out;
}

const args = parseArgs(process.argv.slice(2));
const BUCKET_MIN = Math.max(1, Number(args.bucket) || 60);
const REALM_FILTER = args.realm !== undefined ? Number(args.realm) : null;

const { default: metadata } = await import(pathToFileURL(path.join(ROOT, 'game-metadata.js')).href);
const realmConfig = metadata.realmConfig || [];
const REALM_NAMES = realmConfig.map(r => r.name);
const MAP_NAMES = (metadata.mapBackgrounds || []).map(m => m.name || m.type || '?');

/** 与 game.calculateTotalLevel 同一公式（之前所有境界 + 本境界之前阶段 + 本阶段内等级） */
function totalLevel(realm, stage, level) {
    let t = level;
    for (let i = 0; i < realm; i++) for (const s of (realmConfig[i]?.stages || [])) t += s.levelCap || 0;
    for (let i = 0; i < stage - 1; i++) t += realmConfig[realm]?.stages?.[i]?.levelCap || 0;
    return t;
}

const STAGE_LABEL = (realm, stage) => `${REALM_NAMES[realm] || '?'}${realmConfig[realm]?.stages?.[stage - 1]?.name || '?'}${stage}阶`;
const MAP_LABEL = (i) => MAP_NAMES[i] || `map#${i}`;

// ---------- 读存档 ----------
const files = fs.readdirSync(SAVE_DIR).filter(f => f.endsWith('.json'));
const rows = [];
const broken = [];
for (const f of files) {
    try {
        const s = JSON.parse(fs.readFileSync(path.join(SAVE_DIR, f), 'utf8'));
        const realm = s?.player?.realm || {};
        const ps = s?.playerStats;
        rows.push({
            realm: realm.currentRealm ?? 0,
            stage: realm.currentStage ?? 1,
            level: realm.currentLevel ?? 1,
            total: totalLevel(realm.currentRealm ?? 0, realm.currentStage ?? 1, realm.currentLevel ?? 1),
            hasStats: !!(ps && ps.created > 0),
            playSeconds: ps?.playSeconds || 0,
            kills: ps?.kills || 0,
            sinceDays: ps?.created ? Math.floor((Date.now() - ps.created) / 86400000) : null,
            currentMap: s?.currentBackgroundIndex ?? 0,
            unlockedMaps: Array.isArray(s?.player?.waypoints) ? s.player.waypoints.length : 0
        });
    } catch {
        broken.push(f);
    }
}

const scoped = REALM_FILTER === null ? rows : rows.filter(r => r.realm === REALM_FILTER);
const withStats = scoped.filter(r => r.hasStats);
const noStats = scoped.length - withStats.length;

// ---------- 聚合 ----------
const count = (list, keyFn) => {
    const m = new Map();
    for (const r of list) { const k = keyFn(r); m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hans-CN'));
};
const bucketOf = (sec) => {
    if (sec < BUCKET_MIN * 60) return `<${BUCKET_MIN}min`;
    const h = Math.floor(sec / (BUCKET_MIN * 60));
    return `${h * BUCKET_MIN}min+`;
};

const byStage = count(scoped, r => STAGE_LABEL(r.realm, r.stage));
const byBucket = count(withStats, r => bucketOf(r.playSeconds));
const byMap = count(scoped, r => MAP_LABEL(r.currentMap));
const killsByStage = new Map();
for (const r of withStats) {
    const k = STAGE_LABEL(r.realm, r.stage);
    const acc = killsByStage.get(k) || { n: 0, kills: 0, sec: 0 };
    acc.n++; acc.kills += r.kills; acc.sec += r.playSeconds;
    killsByStage.set(k, acc);
}

// ---------- 输出 ----------
const bar = (n, max) => '█'.repeat(Math.round((n / Math.max(1, max)) * 30)).padEnd(30, '·');
const out = args.json
    ? JSON.stringify({ total: scoped.length, noStats, byStage: Object.fromEntries(byStage), byPlayBucket: Object.fromEntries(byBucket), byMap: Object.fromEntries(byMap), killsByStage: Object.fromEntries([...killsByStage].map(([k, v]) => [k, { n: v.n, avgKills: Math.round(v.kills / v.n), avgMinutes: Math.round(v.sec / v.n / 60) }])) }, null, 2)
    : [
        `存档漏斗  ${scoped.length} 个号${REALM_FILTER !== null ? `（只看 ${REALM_NAMES[REALM_FILTER] || REALM_FILTER}）` : ''}  时长桶 ${BUCKET_MIN}min  来源 ${path.relative(process.cwd(), SAVE_DIR)}`,
        noStats > 0 ? `⚠ ${noStats} 个存档没有统计字段（老号 / 未登录过新版本），不进时长桶` : '',
        '',
        '── 境界 × 阶段分布 ──',
        ...byStage.map(([k, n]) => `${bar(n, byStage[0]?.[1] || 1)} ${String(n).padStart(3)}  ${k}`),
        '',
        '── 累计在线时长分布（有统计的号）──',
        ...(byBucket.length ? byBucket.map(([k, n]) => `${bar(n, byBucket[0]?.[1] || 1)} ${String(n).padStart(3)}  ${k}`) : ['（暂无）']),
        '',
        '── 各阶段：平均击杀 / 平均在线分钟 ──',
        ...[...killsByStage].map(([k, v]) => `${k.padEnd(10)} 平均 ${Math.round(v.kills / v.n)} 杀   平均在线 ${Math.round(v.sec / v.n / 60)} 分钟   (n=${v.n})`),
        '',
        '── 当前所在地图 ──',
        ...byMap.map(([k, n]) => `${bar(n, byMap[0]?.[1] || 1)} ${String(n).padStart(3)}  ${k}`)
    ].filter(l => l !== '').join('\n');

console.log(out);
if (broken.length) console.error(`\n⚠ ${broken.length} 个文件解析失败`);
process.exit(broken.length ? 2 : 0);
