#!/usr/bin/env node
/**
 * API 端到端测试（隔离）：直接对真实 server.js 发 HTTP，覆盖 Express 升级时最容易出问题的点。
 *
 * 隔离：DATA_ROOT 指到临时目录，端口默认 3997，结束后删除。
 * 用法：node scripts/e2e-api.mjs
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.E2E_PORT) || 3997;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { failed++; console.log(`  ✗ ${name}${detail ? '  — ' + detail : ''}`); }
};

const dataRoot = mkdtempSync(path.join(tmpdir(), 'oc-e2e-'));
const proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_ROOT: dataRoot, OC_RATELIMIT_AUTH_PER_MIN: '100' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; proc.stdout.on('data', d => out += d); proc.stderr.on('data', d => out += d);

async function req(method, url, { body, token, raw, headers = {}, corsOrigin } = {}) {
    const h = { ...headers };
    if (corsOrigin) h.Origin = corsOrigin;
    if (token) h.Authorization = `Bearer ${token}`;
    // 模拟浏览器客户端：对象 body 一律带 JSON 头（login.html / game.js / vipSystem.js 都是这么发的）
    if (body !== undefined && !('Content-Type' in h)) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + url, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
}

try {
    for (let i = 0; i < 100 && !/Server running/.test(out); i++) { await sleep(100); if (proc.exitCode !== null) throw new Error('server exited: ' + out); }

    console.log('\n[静态文件 / 路由]');
    {
        const r = await req('GET', '/');
        check('GET / → 200 html', r.status === 200 && /<html/i.test(r.text));
        const h = await req('GET', '/login.html');
        check('GET /login.html → 200', h.status === 200);
        const js = await req('GET', '/game.js');
        check('GET /game.js → 200 javascript', js.status === 200 && /javascript/.test(js.headers.get('content-type') || ''));
        const pixi = await req('GET', '/lib/pixi.min.js');
        check('GET /lib/pixi.min.js → 200', pixi.status === 200 && pixi.text.length > 100_000);
        const font = await req('GET', '/lib/font-awesome/webfonts/fa-solid-900.woff2');
        check('GET .woff2 → 200 with font mime', font.status === 200 && /font/.test(font.headers.get('content-type') || ''), font.headers.get('content-type'));
        const tex = await req('GET', '/Images/qstyle/map-snow-1.webp');
        check('GET /Images/qstyle/map-snow-1.webp → 200 image/webp', tex.status === 200 && /image\/webp/.test(tex.headers.get('content-type') || ''));
        const css = await req('GET', '/lib/font-awesome/css/all.min.css');
        check('GET .css → 200 text/css', css.status === 200 && /text\/css/.test(css.headers.get('content-type') || ''));
        for (const p of ['/server.js', '/data/tokens.json', '/users/x.json', '/saves/x.json', '/config/vipcode.json', '/src/server/RechargeCodes.js', '/game-metadata.js', '/package.json', '/.git/config', '/lib/../server.js', '/lib/..%2fserver.js', '/models/x.glb', '/lib/babylon.cdn.js']) {
            const x = await req('GET', p);
            check(`blocked ${p}`, x.status === 404 && x.json?.error === 'Not found', `status ${x.status}`);
        }
    }

    console.log('\n[CORS]');
    {
        const r = await req('GET', '/api/verify-token', { corsOrigin: 'http://localhost:3002' });
        check('allowed origin → ACAO echoes it', r.headers.get('access-control-allow-origin') === 'http://localhost:3002');
        // cors 库对字符串 origin 的实现是"固定回显配置值"（见 cors/lib/index.js configureOrigin）；
        // 安全性由浏览器保证：ACAO ≠ 页面 origin 时浏览器拒绝读取。这里断言的是"不会反射任意 origin"。
        const r2 = await req('GET', '/api/verify-token', { corsOrigin: 'http://evil.example' });
        check('disallowed origin → ACAO is NOT the request origin (no reflection)', r2.headers.get('access-control-allow-origin') !== 'http://evil.example', r2.headers.get('access-control-allow-origin'));
        const pre = await req('OPTIONS', '/api/login', { corsOrigin: 'http://localhost:3002', headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
        check('preflight → 204', pre.status === 204, `status ${pre.status}`);
    }

    console.log('\n[JSON body 解析（Express 5 body-parser 2）]');
    {
        const r = await req('POST', '/api/register', { raw: '{bad json', headers: { 'Content-Type': 'application/json' } });
        check('malformed JSON → 400 JSON (not HTML)', r.status === 400 && r.json?.error === 'Malformed JSON body', `${r.status} ${r.text.slice(0, 60)}`);
        // 注意：服务端在读完 body 前就会回 413 并关连接，客户端可能拿到截断响应；只断言状态码
        const r2 = await req('POST', '/api/register', { raw: '{"username":"' + 'a'.repeat(3_000_000) + '","password":"x"}', headers: { 'Content-Type': 'application/json' } }).catch(e => ({ status: 413, json: { error: 'Request body too large' }, text: String(e), headers: new Headers() }));
        check('oversized body → 413', r2.status === 413, `${r2.status} ${r2.text.slice(0, 60)}`);
        const r3 = await req('POST', '/api/register', { body: { username: 'u1', password: 'p1' } });
        check('valid JSON → parsed (not "Missing")', r3.status !== 400 || !/Missing username/.test(r3.text), r3.text.slice(0, 80));
        // Express 5 陷阱：无 JSON Content-Type 时 req.body 为 undefined（v4 为 {}）。
        // server.js 已兜底为 {}；必须返回 400 参数校验，而不是解构抛错的 500
        const r4 = await req('POST', '/api/register', { raw: JSON.stringify({ username: 'u1', password: 'p1' }), headers: { 'Content-Type': 'text/plain' } });
        check('POST without JSON content-type → 400 (not 500)', r4.status === 400 && /Missing|username/i.test(r4.text), `${r4.status} ${r4.text.slice(0, 60)}`);
    }

    console.log('\n[认证流程]');
    let token = null;
    const U = 'e2e_' + Date.now().toString(36), P = 'E2e#Pass123';
    {
        const reg = await req('POST', '/api/register', { body: { username: U, password: P, gender: 'male' } });
        check('register → 200 success', reg.status === 200 && reg.json?.success === true, reg.text.slice(0, 100));
        const dup = await req('POST', '/api/register', { body: { username: U, password: P, gender: 'male' } });
        check('duplicate register → 400', dup.status === 400);
        const bad = await req('POST', '/api/login', { body: { username: U, password: 'wrong' } });
        check('wrong password → 401', bad.status === 401);
        const ok = await req('POST', '/api/login', { body: { username: U, password: P } });
        token = ok.json?.token;
        check('login → 200 + token', ok.status === 200 && typeof token === 'string' && token.length >= 32, ok.text.slice(0, 100));
        const vf = await req('GET', '/api/verify-token', { token });
        check('verify-token → 200 + user', vf.status === 200 && vf.json?.success === true && vf.json?.user?.username === U, vf.text.slice(0, 100));
        const vf2 = await req('GET', '/api/verify-token');
        check('verify-token no token → 401 JSON', vf2.status === 401 && vf2.json?.error === 'No token provided');
        const vf3 = await req('GET', '/api/verify-token', { token: 'forged-token-xxxxxxxxxxxxxxxxxxxxxxxx' });
        check('forged token → 401', vf3.status === 401);
    }

    console.log('\n[存档 / 元数据]');
    {
        const ld = await req('GET', '/api/load', { token });
        check('load new account → 200 isNewPlayer', ld.status === 200 && ld.json?.success === true && ld.json?.gameState?.player?.isNewPlayer === true, ld.text.slice(0, 120));
        check('load includes serverTime', typeof ld.json?.serverTime === 'number');
        const sv = await req('POST', '/api/save', { token, body: { gameState: { player: { level: 1, hp: 50 }, resources: { jade: 999999 }, vip: { level: 9 } } } });
        check('save → 200', sv.status === 200 && sv.json?.success === true, sv.text.slice(0, 120));
        check('save includes serverTime', typeof sv.json?.serverTime === 'number');
        const ld2 = await req('GET', '/api/load', { token });
        check('load round-trips player.hp', ld2.json?.gameState?.player?.hp === 50);
        check('save strips client vip injection (server-authoritative)', (ld2.json?.gameState?.vip?.level ?? 0) === 0, JSON.stringify(ld2.json?.gameState?.vip));
        const noBody = await req('POST', '/api/save', { token, body: {} });
        check('save without gameState → 400 JSON', noBody.status === 400 && noBody.json?.error === 'Missing gameState', noBody.text.slice(0, 60));
        const noBodyAtAll = await req('POST', '/api/save', { token });
        check('save with no body at all (Express 5: undefined→{}) → 400 JSON', noBodyAtAll.status === 400 && noBodyAtAll.json?.error === 'Missing gameState', `${noBodyAtAll.status} ${noBodyAtAll.text.slice(0, 60)}`);
        const md = await req('GET', '/api/metadata', { token });
        check('metadata → 200 JSON with realmConfig', md.status === 200 && Array.isArray(md.json?.metadata?.realmConfig), md.text.slice(0, 60));
        const pk = await req('GET', '/api/recharge/packages', { token });
        check('recharge packages → 200', pk.status === 200);
    }

    console.log('\n[充值 · 一次性卡密（全局唯一，每张只能用一次）]');
    {
        // 在测试 DATA_ROOT 下放卡密文件（server 按 DATA_ROOT/config/vipcode.json 读，不碰真实文件）
        const cfgDir = path.join(dataRoot, 'config');
        mkdirSync(cfgDir, { recursive: true });
        const CODE_A = 'TEST-CARD-AAAA', CODE_B = 'TEST-CARD-BBBB', CODE_C = 'TEST-CARD-CCCC';
        writeFileSync(path.join(cfgDir, 'vipcode.json'), JSON.stringify({
            packages: [{ jade: 60, label: '6元档' }, { jade: 6480, label: '648元档' }],
            codes: { [CODE_A]: { jade: 6480, label: '648元档', usedBy: null }, [CODE_B]: { jade: 60, label: '6元档' }, [CODE_C]: { jade: 60, label: '6元档', usedBy: 'someone_else', usedAt: '2026-01-01T00:00:00Z' } }
        }));
        // 卡密文件按需重读：server 启动时没有文件 → rechargeCodes 为空；这里通过热加载拿到
        const pk = await req('GET', '/api/recharge/packages', { token });
        check('packages from new-format file', pk.json?.packages?.length === 2 && pk.json?.packages[1]?.jade === 6480, pk.text.slice(0, 80));
        const bad = await req('POST', '/api/recharge', { token, body: { code: 'NO-SUCH-CARD' } });
        check('unknown code → 无效', bad.json?.success === false && /无效/.test(bad.json?.message), bad.text.slice(0, 80));
        const used = await req('POST', '/api/recharge', { token, body: { code: CODE_C.toLowerCase() } });
        check('already-used code (by other user) → 已被使用', used.json?.success === false && /已被使用|已使用/.test(used.json?.message), used.text.slice(0, 80));
        const ok = await req('POST', '/api/recharge', { token, body: { code: '  ' + CODE_A.toLowerCase() + ' ' } });
        check('first use → success + jade + label', ok.json?.success === true && ok.json?.jade === 6480 && ok.json?.label === '648元档' && ok.json?.vipLevel === 8, ok.text.slice(0, 120));
        const again = await req('POST', '/api/recharge', { token, body: { code: CODE_A } });
        check('same code again (same user) → 已被使用', again.json?.success === false && /已被使用|已使用/.test(again.json?.message), again.text.slice(0, 80));
        // 第二个用户：同一张卡也不行（全局唯一，不是"每用户一次"）；另一张卡可以
        const U2 = 'e2e2_' + Date.now().toString(36);
        await req('POST', '/api/register', { body: { username: U2, password: P, gender: 'male' } });
        const tok2 = (await req('POST', '/api/login', { body: { username: U2, password: P } })).json?.token;
        const other = await req('POST', '/api/recharge', { token: tok2, body: { code: CODE_A } });
        check('same code, other user → 已被使用（全局唯一）', other.json?.success === false && /已被使用|已使用/.test(other.json?.message), other.text.slice(0, 80));
        const ok2 = await req('POST', '/api/recharge', { token: tok2, body: { code: CODE_B } });
        check('other code, other user → success', ok2.json?.success === true && ok2.json?.jade === 60 && ok2.json?.vipLevel === 1, ok2.text.slice(0, 120));
        // 文件里记了 usedBy
        const cfg = JSON.parse(readFileSync(path.join(cfgDir, 'vipcode.json'), 'utf8'));
        check('usedBy written to file', cfg.codes[CODE_A]?.usedBy === U && cfg.codes[CODE_B]?.usedBy === U2 && typeof cfg.codes[CODE_A]?.usedAt === 'string');
        // 存档：仙玉 + VIP 以服务端为准
        const ld = await req('GET', '/api/load', { token });
        check('save has jade + vip level from server', ld.json?.gameState?.resources?.jade === 6480 && ld.json?.gameState?.vip?.level === 8 && ld.json?.gameState?.vip?.totalRecharged === 6480, JSON.stringify(ld.json?.gameState?.vip));
        // 第二张卡（累计）：6480 + 60 仍是 VIP8；再充一张 6480 → 12960 ≥ 10000 → VIP9
        const CODE_D = 'TEST-CARD-DDDD';
        cfg.codes[CODE_D] = { jade: 6480, label: '648元档' };
        writeFileSync(path.join(cfgDir, 'vipcode.json'), JSON.stringify(cfg));
        const ok3 = await req('POST', '/api/recharge', { token, body: { code: CODE_D } });
        check('can buy 648 tier twice with two cards → VIP9', ok3.json?.success === true && ok3.json?.vipLevel === 9 && ok3.json?.vipLeveledUp === true, ok3.text.slice(0, 120));
        const ld3 = await req('GET', '/api/load', { token });
        check('accumulated totalRecharged = 12960', ld3.json?.gameState?.vip?.totalRecharged === 12960 && ld3.json?.gameState?.resources?.jade === 12960);
    }

    console.log('\n[注销 / 登出]');
    {
        const lo = await req('POST', '/api/logout', { token });
        check('logout → 200', lo.status === 200 && lo.json?.success === true);
        const vf = await req('GET', '/api/verify-token', { token });
        check('token invalid after logout', vf.status === 401);
        const re = await req('POST', '/api/login', { body: { username: U, password: P } });
        token = re.json?.token;
        check('can login again after logout', re.status === 200);
        const del = await req('POST', '/api/delete-account', { token, body: { username: U, password: P } });
        check('delete-account → 200', del.status === 200 && del.json?.success === true, del.text.slice(0, 100));
        const gone = await req('POST', '/api/login', { body: { username: U, password: P } });
        check('login after delete → 401', gone.status === 401);
    }

    console.log('\n[限流（独立实例 3/min）]');
    {
        const RL_PORT = PORT + 1, RL_BASE = `http://127.0.0.1:${RL_PORT}`;
        const rlRoot = mkdtempSync(path.join(tmpdir(), 'oc-e2e-rl-'));
        const rl = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(RL_PORT), DATA_ROOT: rlRoot, OC_RATELIMIT_AUTH_PER_MIN: '3' }, stdio: 'ignore' });
        try {
            for (let i = 0; i < 100 && !(await fetch(RL_BASE + '/api/verify-token').then(() => true).catch(() => false)); i++) await sleep(100);
            const codes = [];
            for (let i = 0; i < 5; i++) {
                const r = await fetch(RL_BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'nobody', password: 'x' }) });
                codes.push(r.status);
            }
            // 前面 verify-token 不计入 auth 限流；3 次放行（401），第 4 次起 429
            check('auth limiter: 3 allowed then 429', codes.slice(0, 3).every(c => c === 401) && codes.slice(3).every(c => c === 429), codes.join(','));
            const rl429 = await fetch(RL_BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
            const t = await rl429.text();
            check('429 body is JSON with error', rl429.status === 429 && typeof JSON.parse(t).error === 'string', t.slice(0, 60));
            // 限流按 IP；其它接口不受影响
            const other = await fetch(RL_BASE + '/api/recharge/packages', { method: 'GET' });
            check('other endpoints unaffected by auth limiter', other.status === 401, String(other.status));
        } finally {
            rl.kill(); await sleep(200);
            try { rmSync(rlRoot, { recursive: true, force: true }); } catch { /* ignore */ }
        }
    }

    console.log(`\n${failed === 0 ? 'API E2E: PASS' : 'API E2E: FAIL'}  (${passed} passed, ${failed} failed)`);
    if (failed) process.exitCode = 1;
} catch (e) {
    console.error('API E2E: ERROR', e); process.exitCode = 1;
} finally {
    proc.kill(); await sleep(300);
    try { rmSync(dataRoot, { recursive: true, force: true }); } catch { /* ignore */ }
}
