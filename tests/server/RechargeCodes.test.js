/**
 * 充值卡密（一次性、全局唯一）—— RechargeCodes 单元测试
 *
 * 规则：每张卡密只能被兑换一次（不分用户），兑换记录写回卡密文件（usedBy / usedAt）。
 * 以前的规则是"每用户每档位一次"+ 7 个公开固定码，等于老玩家永远不能复购同一档位（VIP 靠累计充值，648 用完就卡 8 级）。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import RechargeCodes from '../../src/server/RechargeCodes.js';

function tmpFile(data) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-test-'));
    const file = path.join(dir, 'vipcode.json');
    if (data !== undefined) fs.writeFileSync(file, JSON.stringify(data));
    return file;
}

describe('RechargeCodes · 加载', () => {
    it('新格式：packages + codes', () => {
        const f = tmpFile({ packages: [{ jade: 60, label: '6元档' }], codes: { A: { jade: 60, label: '6元档' }, B: { jade: 6480, label: '648元档', usedBy: 'u1', usedAt: 't' } } });
        const rc = new RechargeCodes(f);
        expect(rc.listPackages()).toEqual([{ jade: 60, label: '6元档' }]);
        expect(rc.stats()).toEqual({ total: 2, used: 1, available: 1, legacyBackfilled: 0 });
    });

    it('旧格式（数组：7 个公开固定码）自动迁移：每个码变成一张一次性卡，packages 去重', () => {
        const f = tmpFile([{ code: 'VIP60', jade: 60, label: '6元档' }, { code: 'VIP648', jade: 6480, label: '648元档' }]);
        const rc = new RechargeCodes(f);
        expect(rc.listPackages()).toEqual([{ jade: 60, label: '6元档' }, { jade: 6480, label: '648元档' }]);
        expect(rc.stats()).toEqual({ total: 2, used: 0, available: 2, legacyBackfilled: 0 });
        // 迁移结果落盘
        const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
        expect(saved.packages.length).toBe(2);
        expect(saved.codes.VIP60).toEqual({ jade: 60, label: '6元档', usedBy: null, usedAt: null });
        expect(saved.legacyBackfill).toBe(true);   // 迁移 + 回填一步到位，之后启动不再回填
    });

    it('文件不存在：空（不报错）', () => {
        const rc = new RechargeCodes(path.join(os.tmpdir(), 'no-such-dir-xyz', 'vipcode.json'));
        expect(rc.stats()).toEqual({ total: 0, used: 0, available: 0, legacyBackfilled: 0 });
        expect(rc.redeem('ANY', 'u')).toMatchObject({ ok: false, reason: 'invalid' });
    });

    it('文件损坏：空 + 不抛', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-test-'));
        const f = path.join(dir, 'vipcode.json');
        fs.writeFileSync(f, '{not json');
        const rc = new RechargeCodes(f);
        expect(rc.stats().total).toBe(0);
    });

    it('文件损坏时拒绝一切写操作（generate / redeem / revoke / restoreUsed 抛错）—— 不能把损坏的文件覆盖掉、丢掉所有未用的卡', () => {
        const f = tmpFile({ packages: [], codes: {} });
        const broken = '{"packages":[],"codes":{"KEEP-ME1":{"jade":60,"label":"x","usedBy":null,"usedAt":null}';
        fs.writeFileSync(f, broken);
        const rc = new RechargeCodes(f);
        expect(() => rc.generate({ count: 1, jade: 60 })).toThrow(/解析失败/);
        expect(() => rc.redeem('KEEP-ME1', 'u')).toThrow(/解析失败/);
        expect(() => rc.revoke('KEEP-ME1')).toThrow(/解析失败/);
        expect(() => rc.restoreUsed('KEEP-ME1')).toThrow(/解析失败/);
        // 文件原样保留（修复后即可恢复），没有被覆盖
        expect(fs.readFileSync(f, 'utf8')).toBe(broken);
        // 读操作仍然安全
        expect(rc.list()).toEqual([]);
        expect(rc.listPackages()).toEqual([]);
    });
});

describe('RechargeCodes · 兑换', () => {
    let f, rc;
    beforeEach(() => {
        f = tmpFile({ packages: [{ jade: 6480, label: '648元档' }, { jade: 60, label: '6元档' }], codes: { 'AAAA-BBBB': { jade: 6480, label: '648元档' }, 'USED-0001': { jade: 60, label: '6元档', usedBy: 'other', usedAt: 't' }, 'USED-0002': { jade: 60, label: '6元档', usedBy: null, usedAt: null } } });
        rc = new RechargeCodes(f);
    });

    it('大小写 / 首尾空白不敏感', () => {
        const r = rc.redeem('  aaaa-bbbb  ', 'u1');
        expect(r).toEqual({ ok: true, jade: 6480, label: '648元档' });
    });

    it('无效卡密 → invalid', () => {
        expect(rc.redeem('NOPE', 'u1')).toEqual({ ok: false, reason: 'invalid' });
        expect(rc.redeem('', 'u1')).toEqual({ ok: false, reason: 'invalid' });
        expect(rc.redeem(undefined, 'u1')).toEqual({ ok: false, reason: 'invalid' });
    });

    it('已被任何人用过 → used（全局唯一，不是"每用户一次"）', () => {
        expect(rc.redeem('USED-0001', 'u1')).toEqual({ ok: false, reason: 'used' });
        expect(rc.redeem('AAAA-BBBB', 'u1')).toMatchObject({ ok: true });
        expect(rc.redeem('AAAA-BBBB', 'u1')).toEqual({ ok: false, reason: 'used' });   // 同一人再试
        expect(rc.redeem('AAAA-BBBB', 'u2')).toEqual({ ok: false, reason: 'used' });   // 别人再用
    });

    it('兑换记录落盘：usedBy / usedAt', () => {
        rc.redeem('USED-0002', '萌萌');
        const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
        expect(saved.codes['USED-0002'].usedBy).toBe('萌萌');
        expect(typeof saved.codes['USED-0002'].usedAt).toBe('string');
        expect(Number.isNaN(Date.parse(saved.codes['USED-0002'].usedAt))).toBe(false);
        expect(saved.packages).toHaveLength(2);   // 其它字段不动
    });

    it('文件被外部更新后（生成新卡）立刻能看到新卡：每次兑换都重读文件', () => {
        expect(rc.redeem('NEW-CARD-01', 'u1')).toEqual({ ok: false, reason: 'invalid' });
        const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
        saved.codes['NEW-CARD-01'] = { jade: 60, label: '6元档' };
        fs.writeFileSync(f, JSON.stringify(saved));
        expect(rc.redeem('NEW-CARD-01', 'u1')).toMatchObject({ ok: true, jade: 60 });
    });
});

describe('RechargeCodes · 老玩家已用过的固定码回填', () => {
    it('迁移旧格式时，存档里 vip.redeemedCodes 含该码的用户 → 该卡标为已用（否则老玩家手里的旧码能再用一次）', () => {
        const f = tmpFile([{ code: 'VIP648', jade: 6480, label: '648元档' }]);
        const rc = new RechargeCodes(f, { legacyRedemptions: { '萌萌': ['VIP648'], '亮亮': [], '贝贝': undefined } });
        expect(rc.redeem('VIP648', '萌萌')).toEqual({ ok: false, reason: 'used' });
        expect(rc.redeem('VIP648', '亮亮')).toEqual({ ok: false, reason: 'used' });   // 全局唯一：被萌萌用过了
        const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
        expect(saved.codes.VIP648.usedBy).toBe('萌萌');
        expect(rc.stats().legacyBackfilled).toBe(1);   // 启动日志会打印这个数
    });

    it('早期"每用户一次"允许多个存档记录同一个码 → 回填时第一个算，其余作废（仍然全局唯一）', () => {
        const f = tmpFile([{ code: 'VIP60', jade: 60, label: '6元档' }]);
        const rc = new RechargeCodes(f, { legacyRedemptions: { 'a': ['VIP60'], 'b': ['VIP60'] } });
        expect(rc.redeem('VIP60', 'b')).toEqual({ ok: false, reason: 'used' });
        expect(JSON.parse(fs.readFileSync(f, 'utf8')).codes.VIP60.usedBy).toBe('a');
    });

    it('回填只做一次，用文件里的显式标记 legacyBackfill 控制（不是"只要文件是新格式就跳过"）', () => {
        // 真实事故：config/vipcode.json 曾被一个没有回填逻辑的实例迁移成了新格式，
        // 之后新代码看到"新格式"就跳过回填 → 老玩家手里的 7 个旧码又能再用一次。
        const f = tmpFile({ packages: [{ jade: 60, label: '6元档' }], codes: { X: { jade: 60, label: '6元档' } } });
        const rc = new RechargeCodes(f, { legacyRedemptions: { u: ['X'] } });
        expect(rc.redeem('X', 'anyone')).toEqual({ ok: false, reason: 'used' });
        expect(JSON.parse(fs.readFileSync(f, 'utf8')).legacyBackfill).toBe(true);

        // 已标记：之后启动不再回填（新生成的卡与存档里的旧记录无关，不能被误标）
        const rc2 = new RechargeCodes(f, { legacyRedemptions: { someone: ['X'] } });
        expect(JSON.parse(fs.readFileSync(f, 'utf8')).codes.X.usedBy).toBe('u');
    });

    it('回填不覆盖已有的兑换记录；只动存档里记录过的码', () => {
        const f = tmpFile({ packages: [], codes: { A: { jade: 1, label: 'a', usedBy: 'real', usedAt: 't' }, B: { jade: 1, label: 'b' }, C: { jade: 1, label: 'c' } } });
        const rc = new RechargeCodes(f, { legacyRedemptions: { u: ['A', 'B', 'NOT-EXIST'] } });
        const saved = JSON.parse(fs.readFileSync(f, 'utf8')).codes;
        expect(saved.A.usedBy).toBe('real');
        expect(saved.B.usedBy).toBe('u');
        expect(saved.C.usedBy).toBeNull();
    });

    it('迁移旧格式时同时打上标记（迁移 + 回填一步到位，之后不再回填）', () => {
        const f = tmpFile([{ code: 'VIP60', jade: 60, label: '6元档' }]);
        new RechargeCodes(f, { legacyRedemptions: { a: ['VIP60'] } });
        expect(JSON.parse(fs.readFileSync(f, 'utf8')).legacyBackfill).toBe(true);
    });
});

describe('RechargeCodes · 生成新卡', () => {
    it('generate(count)：CSPRNG、无易混字符（0/O/1/I）、不与现有重复、写回文件', () => {
        const f = tmpFile({ packages: [{ jade: 6480, label: '648元档' }], codes: { 'ABCD-EFGH': { jade: 6480, label: '648元档' } } });
        const rc = new RechargeCodes(f);
        const codes = rc.generate({ count: 50, jade: 6480, label: '648元档' });
        expect(codes).toHaveLength(50);
        expect(new Set(codes).size).toBe(50);
        for (const c of codes) {
            expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
            expect(c).not.toBe('ABCD-EFGH');
        }
        const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
        expect(Object.keys(saved.codes)).toHaveLength(51);
        expect(saved.codes[codes[0]]).toEqual({ jade: 6480, label: '648元档', usedBy: null, usedAt: null });
    });

    it('generate：jade 不在 packages 里时自动加进 packages', () => {
        const f = tmpFile({ packages: [{ jade: 60, label: '6元档' }], codes: {} });
        const rc = new RechargeCodes(f);
        rc.generate({ count: 1, jade: 100, label: '测试档' });
        expect(rc.listPackages()).toContainEqual({ jade: 100, label: '测试档' });
    });

    it('revoke：作废未用的卡（已用的不能作废——钱已经收了）', () => {
        const f = tmpFile({ packages: [], codes: { A: { jade: 60, label: '6元档' }, B: { jade: 60, label: '6元档', usedBy: 'u', usedAt: 't' } } });
        const rc = new RechargeCodes(f);
        expect(rc.revoke('a')).toBe(true);
        expect(rc.revoke('B')).toBe(false);
        expect(rc.redeem('A', 'u')).toEqual({ ok: false, reason: 'invalid' });
    });

    // ---------------- 管理员：撤销已用卡（恢复为可用；存档由管理员手动处理，模块不碰 saves/） ----------------

    it('restoreUsed：已用的卡 → 清掉 usedBy / usedAt 恢复为可用，返回原兑换记录；写回文件', () => {
        const f = tmpFile({ packages: [], codes: { 'ABCD-EFGH': { jade: 6480, label: '648元档', usedBy: 'alice', usedAt: '2026-12-01T00:00:00.000Z' } } });
        const rc = new RechargeCodes(f);
        const r = rc.restoreUsed('abcd-efgh');
        expect(r).toEqual({ ok: true, jade: 6480, label: '648元档', usedBy: 'alice', usedAt: '2026-12-01T00:00:00.000Z' });
        const saved = JSON.parse(fs.readFileSync(f, 'utf8'));
        expect(saved.codes['ABCD-EFGH']).toEqual({ jade: 6480, label: '648元档', usedBy: null, usedAt: null });
        // 恢复后可以再被兑换（这才是"撤销"的意义）
        expect(rc.redeem('ABCD-EFGH', 'bob')).toEqual({ ok: true, jade: 6480, label: '648元档' });
    });

    it('restoreUsed：未用的卡 → unused（不需要恢复；作废请用 revoke），不动文件', () => {
        const f = tmpFile({ packages: [], codes: { 'ABCD-EFGH': { jade: 60, label: '6元档', usedBy: null, usedAt: null } } });
        const rc = new RechargeCodes(f);
        expect(rc.restoreUsed('ABCD-EFGH')).toEqual({ ok: false, reason: 'unused' });
        expect(rc.stats()).toMatchObject({ available: 1, used: 0 });
    });

    it('restoreUsed：不存在的卡 → invalid', () => {
        const rc = new RechargeCodes(tmpFile({ packages: [], codes: {} }));
        expect(rc.restoreUsed('XXXX-YYYY')).toEqual({ ok: false, reason: 'invalid' });
    });

    it('list()：返回全部卡片（码 + jade / label / usedBy / usedAt），管理脚本不再直接读文件', () => {
        const f = tmpFile({ packages: [{ jade: 60, label: '6元档' }], codes: {
            'AAAA-AAAA': { jade: 60, label: '6元档', usedBy: null, usedAt: null },
            'BBBB-BBBB': { jade: 60, label: '6元档', usedBy: 'alice', usedAt: '2026-12-01T00:00:00.000Z' },
        } });
        const rc = new RechargeCodes(f);
        expect(rc.list()).toEqual([
            { code: 'AAAA-AAAA', jade: 60, label: '6元档', usedBy: null, usedAt: null },
            { code: 'BBBB-BBBB', jade: 60, label: '6元档', usedBy: 'alice', usedAt: '2026-12-01T00:00:00.000Z' },
        ]);
    });
});
