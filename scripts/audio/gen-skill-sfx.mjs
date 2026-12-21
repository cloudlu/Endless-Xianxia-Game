// S5 每技能专属音效生成器（纯 Node，零依赖）—— 24 条程序合成 wav，一条技能一个音色
//
// 用法：node scripts/audio/gen-skill-sfx.mjs
// 输出：assets/audio/skills/skill-<imageId>.wav（24 条，22.05kHz / 16-bit / mono，约 25~45 KB）
//
// 设计：音色 = 元素（SkillFx.element：基频 / 波形 / 扫频 / 噪声 / 泛音）+ 运动模式（SkillFx.motion 包络结构）+
//       技能 id 的移调（(id × 7) % 12 半音，24 个技能彼此不同）。和 S1 的 7 个共享音效（type fallback）并存：
//       SKILL_FX[].soundId = 'skill-sfx-<id>' → index.html 里同名 <audio id> → 这里的 wav。
// 确定性：噪声用 mulberry32(id) 种子 → 重跑得到逐字节相同的文件（可复现 / 可 diff）。
// 生成物随仓库提交；运行时不需要本脚本。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'assets', 'audio', 'skills');
const SR = 22050;
const TAU = Math.PI * 2;

export const ELEMENT_SFX = {
    fire:    { f: 174.6, wave: 'saw',    sweep: 2.0,  dup: 1.5,   noise: 0.30, bright: 0.55 },   // 低沉上扫 + 噼啪
    ice:     { f: 987.8, wave: 'sine',   sweep: 1.15, dup: 1.335, noise: 0.22, bright: 0.95 },   // 高频清亮
    wind:    { f: 392.0, wave: 'tri',    sweep: 1.6,  dup: 2.0,   noise: 0.55, bright: 0.5 },    // 气声
    thunder: { f: 110.0, wave: 'square', sweep: 0.55, dup: 2.5,   noise: 0.85, bright: 0.7 },    // 低频 + 爆裂
    metal:   { f: 523.3, wave: 'tri',    sweep: 1.0,  dup: 2.76,  noise: 0.12, bright: 0.85 },   // 金属泛音
    light:   { f: 659.3, wave: 'sine',   sweep: 1.5,  dup: 1.5,   noise: 0.10, bright: 1.0 },    // 明亮琶音
    wood:    { f: 329.6, wave: 'tri',    sweep: 1.25, dup: 1.5,   noise: 0.15, bright: 0.55 },   // 温润
    dark:    { f: 82.4,  wave: 'saw',    sweep: 0.5,  dup: 1.5,   noise: 0.45, bright: 0.35 },   // 低鸣
};

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function oscSample(type, phase) {
    const p = phase - Math.floor(phase);          // 0..1
    if (type === 'sine') return Math.sin(TAU * p);
    if (type === 'tri') return 4 * Math.abs(p - 0.5) - 1;
    if (type === 'saw') return 2 * p - 1;
    return p < 0.5 ? 1 : -1;                      // square
}

// 振荡器：指数扫频 + 颤音 + 包络（attack 占 attack 秒，之后按 (1-u)^decayPow 衰减）
function addOsc(buf, { start, dur, f0, f1 = f0, type = 'sine', gain = 0.5, attack = 0.005, decayPow = 2, vibrato = 0, vibRate = 6 }) {
    const i0 = Math.floor(start * SR), n = Math.floor(dur * SR);
    let phase = 0;
    for (let i = 0; i < n; i++) {
        const idx = i0 + i;
        if (idx < 0) continue;
        if (idx >= buf.length) break;
        const t = i / SR, u = i / n;
        const f = f0 * Math.pow(f1 / f0, u) * (1 + vibrato * Math.sin(TAU * vibRate * t));
        phase += f / SR;
        let env;
        if (t < attack) env = t / attack;
        else { const v = (t - attack) / Math.max(1e-6, dur - attack); env = Math.pow(Math.max(0, 1 - v), decayPow); }
        buf[idx] += oscSample(type, phase) * gain * env;
    }
}

// 噪声：一阶低通（lp 0..1，越小越闷）+ 包络
function addNoise(buf, rng, { start, dur, gain = 0.4, lp = 0.5, attack = 0.004, decayPow = 2.5 }) {
    const i0 = Math.floor(start * SR), n = Math.floor(dur * SR);
    let y = 0;
    for (let i = 0; i < n; i++) {
        const idx = i0 + i;
        if (idx < 0) { rng(); continue; }
        if (idx >= buf.length) break;
        const x = rng() * 2 - 1;
        y += lp * (x - y);
        const t = i / SR;
        const env = t < attack ? t / attack : Math.pow(Math.max(0, 1 - (t - attack) / Math.max(1e-6, dur - attack)), decayPow);
        buf[idx] += y * gain * env;
    }
}

// 技能专属音型：按 motion 分支。det = 按 id 的移调系数。
function compose(id, motion, E, rng) {
    const f = E.f, dur = motion === 'sword-rain' ? 1.0 : motion === 'rush-multi' ? 0.62 : motion === 'projectile' ? 0.66 : motion === 'cast-aura' ? 0.88 : motion === 'cast-heal' ? 0.84 : 0.78;
    const buf = new Float64Array(Math.floor(dur * SR));
    if (motion === 'projectile') {
        // 蓄力（上扫）→ 射出（更亮更快）→ 余音
        addOsc(buf, { start: 0, dur: 0.27, f0: f * 0.5, f1: f * 1.1, type: E.wave, gain: 0.34, attack: 0.02, decayPow: 1.4 });
        addNoise(buf, rng, { start: 0, dur: 0.27, gain: E.noise * 0.3, lp: 0.25 });
        addOsc(buf, { start: 0.24, dur: 0.36, f0: f * 1.25 * E.sweep, f1: f * 2.4 * E.sweep, type: E.wave, gain: 0.62, attack: 0.004, decayPow: 2.2 });
        addOsc(buf, { start: 0.24, dur: 0.3, f0: f * 2 * E.dup, f1: f * 3 * E.dup, type: 'sine', gain: 0.22 * E.bright, decayPow: 2.6 });
        addNoise(buf, rng, { start: 0.24, dur: 0.3, gain: E.noise * 0.8, lp: 0.6 });
    } else if (motion === 'rush-multi') {
        // 三连斩：三个 120ms 间隔的锐利瞬态 + 低频冲击
        for (let k = 0; k < 3; k++) {
            const t = k * 0.14;
            addOsc(buf, { start: t, dur: 0.13, f0: f * 2.6 * E.sweep, f1: f * 0.9, type: 'saw', gain: 0.55 + k * 0.06, attack: 0.002, decayPow: 3 });
            addOsc(buf, { start: t, dur: 0.16, f0: f * 0.55, f1: f * 0.4, type: 'sine', gain: 0.5, attack: 0.002, decayPow: 2.2 });
            addNoise(buf, rng, { start: t, dur: 0.09, gain: E.noise * 0.85, lp: 0.75, decayPow: 3.2 });
        }
        addNoise(buf, rng, { start: 0.3, dur: 0.3, gain: E.noise * 0.35, lp: 0.4 });
    } else if (motion === 'sword-rain') {
        // 落剑：6 个错开的短促下劈音 → 落点爆裂 + 长尾
        let t = 0.02;
        for (let k = 0; k < 6; k++) {
            const p = f * (2.2 + (k % 3) * 0.35) * E.sweep;
            addOsc(buf, { start: t, dur: 0.1, f0: p, f1: p * 0.55, type: E.wave, gain: 0.34, attack: 0.002, decayPow: 3 });
            addNoise(buf, rng, { start: t, dur: 0.06, gain: E.noise * 0.45, lp: 0.8, decayPow: 3 });
            t += 0.055;
        }
        addOsc(buf, { start: 0.36, dur: 0.58, f0: f * 0.6, f1: f * 0.32, type: E.wave, gain: 0.72, attack: 0.004, decayPow: 1.7 });
        addNoise(buf, rng, { start: 0.36, dur: 0.45, gain: E.noise * 0.9, lp: 0.5, decayPow: 2 });
        addOsc(buf, { start: 0.36, dur: 0.5, f0: f * 4 * E.dup, f1: f * 2.4 * E.dup, type: 'sine', gain: 0.16 * E.bright, decayPow: 2.4 });
    } else if (motion === 'cast-aura') {
        // 护罩：三个音叠成和弦 + 慢起慢落 + 微颤
        addOsc(buf, { start: 0, dur: 0.82, f0: f, f1: f * E.sweep, type: E.wave, gain: 0.36, attack: 0.3, decayPow: 1.2, vibrato: 0.006, vibRate: 5 });
        addOsc(buf, { start: 0.02, dur: 0.78, f0: f * 1.5, f1: f * 1.5 * E.sweep, type: 'tri', gain: 0.24, attack: 0.26, decayPow: 1.3 });
        addOsc(buf, { start: 0.04, dur: 0.74, f0: f * 2 * E.dup, f1: f * 2 * E.dup * E.sweep, type: 'sine', gain: 0.2 * E.bright, attack: 0.32, decayPow: 1.4 });
        addNoise(buf, rng, { start: 0.05, dur: 0.65, gain: E.noise * 0.35, lp: 0.3, attack: 0.2, decayPow: 1.4 });
    } else if (motion === 'cast-heal') {
        // 治疗：上行三音琶音 + 高频闪光
        const steps = [1, Math.pow(2, 4 / 12), Math.pow(2, 7 / 12)];
        for (let k = 0; k < 3; k++) {
            addOsc(buf, { start: k * 0.16, dur: 0.48, f0: f * steps[k], f1: f * steps[k] * 1.02, type: k === 2 ? E.wave : 'sine', gain: 0.4, attack: 0.012, decayPow: 2.4, vibrato: 0.004, vibRate: 6 });
            addOsc(buf, { start: k * 0.16, dur: 0.36, f0: f * steps[k] * E.dup, f1: f * steps[k] * E.dup, type: 'sine', gain: 0.12 * E.bright, attack: 0.01, decayPow: 2.6 });
        }
        addNoise(buf, rng, { start: 0.3, dur: 0.42, gain: E.noise * 0.22, lp: 0.9, attack: 0.05, decayPow: 2 });
    } else {
        // cast-self：两音上跳（根音 → 五度）+ 符文余韵
        addOsc(buf, { start: 0, dur: 0.3, f0: f, f1: f * 1.03, type: E.wave, gain: 0.44, attack: 0.006, decayPow: 2.2, vibrato: 0.01, vibRate: 7 });
        addOsc(buf, { start: 0.13, dur: 0.34, f0: f * 1.5, f1: f * 1.5 * E.sweep, type: E.wave, gain: 0.42, attack: 0.006, decayPow: 2.2, vibrato: 0.01, vibRate: 7 });
        addOsc(buf, { start: 0.26, dur: 0.44, f0: f * 3 * E.dup, f1: f * 2.2 * E.dup, type: 'sine', gain: 0.18 * E.bright, attack: 0.01, decayPow: 2.6 });
        addNoise(buf, rng, { start: 0.04, dur: 0.6, gain: E.noise * 0.28, lp: 0.22, attack: 0.05, decayPow: 1.8 });
    }
    return buf;
}

function finish(buf, rng) {
    let peak = 0;
    for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
    const g = peak > 0 ? 0.86 / peak : 1;
    const fadeIn = Math.floor(0.003 * SR), fadeOut = Math.floor(0.03 * SR);
    const out = new Int16Array(buf.length);
    for (let i = 0; i < buf.length; i++) {
        let v = Math.tanh(buf[i] * g * 1.15);
        if (i < fadeIn) v *= i / fadeIn;
        const r = buf.length - 1 - i;
        if (r < fadeOut) v *= r / fadeOut;
        out[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
    }
    return out;
}

export function encodeWav(pcm) {
    const b = Buffer.alloc(44 + pcm.length * 2);
    b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVE', 8, 'ascii');
    b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36, 'ascii'); b.writeUInt32LE(pcm.length * 2, 40);
    for (let i = 0; i < pcm.length; i++) b.writeInt16LE(pcm[i], 44 + i * 2);
    return b;
}

export function writeWav(file, pcm) {
    writeFileSync(file, encodeWav(pcm));
}

// 24 条：按 SkillFx 表的 element / motion，各自 id 移调
export function buildSkillSfx(meta, skillFxTable) {
    const items = [];
    for (const t of meta.realmSkills) {
        const id = t.baseImageId, fx = skillFxTable[id];
        const E = ELEMENT_SFX[fx.element] || ELEMENT_SFX.dark;
        const det = Math.pow(2, ((id * 7) % 12) / 12) * (0.86 + (id % 4) * 0.08);
        const rng = mulberry32(1000 + id * 7919);
        const pcm = finish(compose(id, fx.motion, { ...E, f: E.f * det }, rng), rng);
        items.push({ id, element: fx.element, motion: fx.motion, wav: Math.round((pcm.length / SR) * 1000) / 1000, pcm });
    }
    return items;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const meta = (await import(pathToFileURL(path.join(ROOT, 'game-metadata.js')).href)).default;
    // SkillFx.js 是经典脚本（window.SkillFx）：在 vm 里加载读表
    const vm = await import('node:vm');
    const ctx = { window: {}, Math, console, Object, Array, JSON };
    vm.createContext(ctx);
    vm.runInContext(readFileSync(path.join(ROOT, 'src', 'combat', 'SkillFx.js'), 'utf8'), ctx);
    const items = buildSkillSfx(meta, ctx.window.SkillFx.SKILL_FX);
    mkdirSync(OUT_DIR, { recursive: true });
    for (const it of items) {
        const file = path.join(OUT_DIR, `skill-${it.id}.wav`);
        writeWav(file, it.pcm);
        console.log(`skill-${it.id}.wav  ${it.element}/${it.motion}  ${it.wav}s  ${44 + it.pcm.length * 2} B`);
    }
    console.log('generated ' + items.length + ' skill sfx');
}
