#!/usr/bin/env node
/**
 * 把 index.html / login.html 依赖的外部 CDN 资源下载到本地 lib/，供离线/弱网使用。
 *
 * 为什么不直接用 lib/babylon.js：那是 8.55.1，而页面实际一直加载的是 CDN 上的 9.x；
 * 直接切换会等于给玩家降级 Babylon 大版本。这里下载的是 CDN 当前提供的同一份文件（字节级一致）。
 *
 * 用法：node scripts/fetch-vendor-assets.mjs
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha = b => createHash('sha256').update(b).digest('hex');

async function get(url) {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (vendor sync script)' } });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return Buffer.from(await r.arrayBuffer());
}

async function save(url, rel, { checkVersion } = {}) {
    const buf = await get(url);
    const dest = path.join(ROOT, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    let status = 'downloaded';
    if (existsSync(dest)) status = sha(readFileSync(dest)) === sha(buf) ? 'unchanged' : 'updated';
    writeFileSync(dest, buf);
    if (checkVersion) {
        const m = buf.toString('utf8').match(checkVersion);
        if (m) console.log(`   version: ${m[1]}`);
    }
    console.log(`${status.padEnd(10)} ${rel}  ${(buf.length / 1024).toFixed(0)} KB  sha256 ${sha(buf).slice(0, 12)}`);
    return buf;
}

console.log('Babylon.js (CDN 当前版本，与页面现在加载的完全一致)');
await save('https://cdn.babylonjs.com/babylon.js', 'lib/babylon.cdn.js', { checkVersion: /"(\d+\.\d+\.\d+)"/ });

console.log('Tailwind Play CDN 运行时（页面用 tailwind.config + <style type="text/tailwindcss">，无法预编译成静态 CSS）');
await save('https://cdn.tailwindcss.com', 'lib/tailwindcss-play.js');

console.log('Font Awesome 6.4.0');
await save('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css', 'lib/font-awesome/css/all.min.css');
// all.min.css 引用 ../webfonts/，页面只用 solid，但为避免浏览器对其它 @font-face 发起 404 请求，全部下载
for (const f of ['fa-solid-900.woff2', 'fa-solid-900.ttf', 'fa-regular-400.woff2', 'fa-regular-400.ttf', 'fa-brands-400.woff2', 'fa-brands-400.ttf', 'fa-v4compatibility.woff2', 'fa-v4compatibility.ttf']) {
    await save(`https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/${f}`, `lib/font-awesome/webfonts/${f}`);
}

console.log('Babylon 官方演示纹理 flare.png（battle3d.js / map.js 的 26 处粒子特效贴图，此前直接引用外站）');
await save('https://assets.babylonjs.com/textures/flare.png', 'assets/textures/flare.png');

console.log('done');
