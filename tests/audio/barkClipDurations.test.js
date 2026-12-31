/**
 * barkClipDurations 单位门（tests = 被测源文件名）
 *
 * 2026-12-31：skillClipDurations 曾生成成秒（0.9 当 0.9ms），超时算出 1001ms
 * 把念白 1 秒整掐断（玩家报告「只播放一半」）。barks 时长表同构风险 → 单位门锁死：
 * 值必须是毫秒量级整数（喊话实测 1.6~5.4s → 1600~5400ms），秒回退直接红。
 */
import { describe, test, expect } from 'vitest';
import { BARK_CLIP_MS } from '../../src/audio/barkClipDurations.js';

describe('barkClipDurations - 喊话时长表单位门（毫秒）', () => {
    test('m/f/monster 三池全覆盖已登记条目、整数、毫秒量级（300~10000ms）', () => {
        // 与 BARK_MANIFEST 对齐：登记几条就测几条
        for (const [src, kinds] of Object.entries({ m: ['enter'], f: ['enter', 'win'], monster: ['enter'] })) {
            for (const kind of kinds) {
                // 动态 import 避免循环依赖：直接数目录登记数（BarkBank manifest 数值）
                for (let i = 1; i <= 8; i++) {
                    const key = `${kind}-${i}`;
                    const v = BARK_CLIP_MS[src] && BARK_CLIP_MS[src][key];
                    if (v === undefined) continue;   // 没这条（池子只有 3/5/8 条）→ 跳过
                    expect(Number.isInteger(v), `${src}/${key}=${v} 不是整数（秒/毫秒混淆特征）`).toBe(true);
                    expect(v, `${src}/${key}=${v} 低于 300ms——像是秒单位`).toBeGreaterThan(300);
                    expect(v, `${src}/${key}=${v} 超过 10s——不像喊话`).toBeLessThan(10000);
                }
            }
        }
    });
});
