/**
 * BarkBank 单元测试（battle-presentation.md §十六）
 *
 * 锁三件事：
 * 1. manifest ↔ 目录真实文件一致（真人 wav 入库了几条就登记几条，多登/少登都红）
 * 2. pickBark 分流：clip（在库）→ url；缺口 → tts（文案）；怪物 win/lose/leave 没词 → null
 * 3. monster 池不分性别；玩家线按性别；未知 kind → null / 0
 */
import { describe, test, expect } from 'vitest';
import { readdirSync, existsSync } from 'node:fs';
import { BARK_MANIFEST, BARK_TEXTS, BARK_KINDS, BARK_DIR, pickBark, urlFor, countFor, genderKey } from '../../src/audio/BarkBank.js';

const VOICE_ROOT = 'assets/audio/voice/barks';

describe('BarkBank - 战斗喊话层', () => {
    test('S1 manifest ↔ 目录一致：登记的每条 wav 必须真实存在；目录里每条 wav 必须被登记', () => {
        for (const src of ['m', 'f', 'monster']) {
            for (const kind of BARK_KINDS) {
                const n = (BARK_MANIFEST[src] && BARK_MANIFEST[src][kind]) || 0;
                for (let i = 1; i <= n; i++) {
                    const f = `${VOICE_ROOT}/${src}/${kind}-${i}.wav`;
                    expect(existsSync(f), `登记了但文件不存在: ${f}`).toBe(true);
                }
                // 目录里的文件数 = 登记数（目录没有 → 0 = 0 通过）
                const dir = `${VOICE_ROOT}/${src}`;
                if (existsSync(dir)) {
                    const files = readdirSync(dir).filter(x => x.startsWith(`${kind}-`) && x.endsWith('.wav'));
                    expect(files.length, `${src}/${kind}: 目录 ${files.length} ≠ 登记 ${n}`).toBe(n);
                }
            }
        }
    });

    test('S2 pickBark clip 命中：f/enter → barks/f/enter-N.wav + 对应文案', () => {
        const r1 = pickBark('enter', { src: 'player', gender: '女', rng: () => 0 });
        expect(r1.voice).toBe('clip');
        expect(r1.url).toBe(`${BARK_DIR}/f/enter-1.wav`);
        expect(r1.text).toBe(BARK_TEXTS.enter.f[0]);
        const r2 = pickBark('enter', { src: 'player', gender: '女', rng: () => 0.999999 });
        expect(r2.url).toBe(`${BARK_DIR}/f/enter-5.wav`);
    });

    test('S3 pickBark tts 回落：m/win 未录 → url null + 文案 + voice tts', () => {
        const r = pickBark('win', { src: 'player', gender: '男', rng: () => 0.5 });
        expect(r.voice).toBe('tts');
        expect(r.url).toBeNull();
        expect(BARK_TEXTS.win.m).toContain(r.text);
    });

    test('S4 pickBark 怪物：enter 有池（clip），win/lose/leave 文案空 → null 静默', () => {
        const r = pickBark('enter', { src: 'monster', rng: () => 0.25 });
        expect(r.voice).toBe('clip');
        expect(r.url).toBe(`${BARK_DIR}/monster/enter-2.wav`);
        expect(r.text).toBe('嘿嘿……送上门的血食。');
        expect(pickBark('win', { src: 'monster' })).toBeNull();
        expect(pickBark('lose', { src: 'monster' })).toBeNull();
        expect(pickBark('leave', { src: 'monster' })).toBeNull();
    });

    test('S5 未知 kind / 越界 n → null；countFor 只统计真人 wav', () => {
        expect(pickBark('nope')).toBeNull();
        expect(urlFor('enter', 99, { gender: '男' })).toBeNull();
        expect(urlFor('enter', 0, { gender: '男' })).toBeNull();
        expect(countFor('enter', { gender: '男' })).toBe(5);
        expect(countFor('win', { gender: '男' })).toBe(0);
        expect(countFor('enter', { gender: '女' })).toBe(5);
        expect(countFor('win', { gender: '女' })).toBe(3);
    });

    test('S6 genderKey 与 GruntBank 同规则：男→m、女→f、缺省→m', () => {
        expect(genderKey('男')).toBe('m');
        expect(genderKey('女')).toBe('f');
        expect(genderKey(undefined)).toBe('m');
    });
});
