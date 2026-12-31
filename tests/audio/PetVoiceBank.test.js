/**
 * PetVoiceBank 单元测试（battle-presentation.md §十七）
 *
 * 锁：未知宠物 → null；缺口 → TTS 一句话版文案；在库 → clip url；
 * manifest ↔ 目录一致（登记 0 时目录也必须没有对应文件）
 */
import { describe, test, expect } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { PET_VOICE_MANIFEST, PET_VOICE_TEXTS, PET_VOICE_DIR, pickPetVoice } from '../../src/audio/PetVoiceBank.js';

describe('PetVoiceBank - 宠物攻击语音层', () => {
    test('S1 未知宠物 → null（不抛异常）', () => {
        expect(pickPetVoice('dragon')).toBeNull();
        expect(pickPetVoice(undefined)).toBeNull();
    });

    test('S2 素材缺口 → TTS 一句话版（拟声合成效果差，不用拟声做 TTS 文本）', () => {
        for (const petId of Object.keys(PET_VOICE_MANIFEST)) {
            const r = pickPetVoice(petId);
            expect(r, `${petId} 应有 TTS 回落`).not.toBeNull();
            expect(r.voice).toBe('tts');
            expect(r.url).toBeNull();
            expect(r.text).toBe(PET_VOICE_TEXTS[petId].line);
            expect(r.text).not.toBe(PET_VOICE_TEXTS[petId].call);   // 不用拟声做 TTS
        }
    });

    test('S3 真人版在库 → clip url（单文件约定 pets/<petId>.wav）', () => {
        // 临时登记 1 条（不改磁盘 manifest——直接改内存对象再还原）
        const orig = { ...PET_VOICE_MANIFEST };
        PET_VOICE_MANIFEST.spirit_fox = 1;
        try {
            const r = pickPetVoice('spirit_fox');
            expect(r.voice).toBe('clip');
            expect(r.url).toBe(`${PET_VOICE_DIR}/spirit_fox.wav`);
            expect(r.text).toBe('咻呀！');
        } finally {
            Object.assign(PET_VOICE_MANIFEST, orig);
        }
    });

    test('S4 manifest ↔ 目录一致：登记 n>0 时对应 wav 必须存在；登记 0 时目录必须没有该文件', () => {
        for (const [petId, n] of Object.entries(PET_VOICE_MANIFEST)) {
            const f = `${PET_VOICE_DIR}/${petId}.wav`;
            if (n > 0) {
                expect(existsSync(f), `登记了但文件不存在: ${f}`).toBe(true);
            } else if (existsSync(PET_VOICE_DIR)) {
                const others = readdirSync(PET_VOICE_DIR).filter(x => x !== `${petId}.wav`);
                expect(existsSync(f), `登记 0 但文件在库: ${f}`).toBe(false);
                expect(others.length).toBeGreaterThanOrEqual(0);   // 目录遍历不抛即通过
            }
        }
    });
});
