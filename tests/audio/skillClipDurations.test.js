/**
 * skillClipDurations 单位门（tests = 被测源文件名）
 *
 * 2026-12-30 玩家报告「技能只播放了一半声音」：生成脚本曾把表生成为**秒**
 * （0.9 / 1.6 / 3.3），而消费方（SkillVoicePlayer._armTimeout 超时兜底、
 * targetMs 动画窗口）全是**毫秒**——0.9 秒被当 0.9ms 用，超时 ≈ 1001ms，
 * 每条念白 1 秒整被掐；变速比 1.6/1100 恒小于 1 → 变速永远不生效。
 * 本测试锁表必须是毫秒量级整数（真人念白实测 0.5~3.5s → 500~3500ms），
 * 单位回退（秒 / 小数）直接红。
 */
import { describe, test, expect } from 'vitest';
import { SKILL_CLIP_MS } from '../../src/audio/skillClipDurations.js';

describe('skillClipDurations - clip 时长表单位门（毫秒）', () => {
    for (const g of ['m', 'f']) {
        test(`SKILL_CLIP_MS.${g}：skill-1..24 全覆盖、整数、毫秒量级（300~10000ms）`, () => {
            for (let id = 1; id <= 24; id++) {
                const key = `skill-${id}`;
                const v = SKILL_CLIP_MS[g][key];
                expect(v, `${g}/${key} 缺失`).toBeTypeOf('number');
                expect(Number.isInteger(v), `${g}/${key}=${v} 不是整数（秒/毫秒混淆特征）`).toBe(true);
                expect(v, `${g}/${key}=${v} 低于 300ms——像是秒单位`).toBeGreaterThan(300);
                expect(v, `${g}/${key}=${v} 超过 10s——不像念白`).toBeLessThan(10000);
            }
        });
    }
});
