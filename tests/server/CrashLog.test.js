/**
 * CrashLog - 服务端崩溃日志单测
 *
 * server.js 用它在 uncaughtException / unhandledRejection / listen 失败时同步追加 logs/crash.log。
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCrashLog } from '../../src/server/CrashLog.js';

const ROOT = new URL('../../', import.meta.url);
const tmpDirs = [];
function tmpDir() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crashlog-test-'));
    tmpDirs.push(dir);
    return dir;
}
afterEach(() => {
    while (tmpDirs.length) {
        try { fs.rmSync(tmpDirs.pop(), { recursive: true, force: true }); } catch { /* ignore */ }
    }
});

describe('CrashLog · 写入 logs/crash.log', () => {
    it('自动建目录并写入时间 / 类型 / pid / 堆栈 / 附加字段', () => {
        const logDir = path.join(tmpDir(), 'logs');
        const log = createCrashLog({ logDir, now: () => new Date('2026-12-20T12:00:00.000Z'), pid: 4321, nodeVersion: 'v22.0.0' });
        const err = new TypeError('boom');
        const r = log.write('UncaughtException', err, { port: 3002 });
        expect(r.ok).toBe(true);
        expect(fs.existsSync(log.file)).toBe(true);
        const text = fs.readFileSync(log.file, 'utf8');
        expect(text).toContain('[2026-12-20T12:00:00.000Z] [UncaughtException] {"port":3002} pid=4321 node=v22.0.0');
        expect(text).toContain('TypeError: boom');
        expect(text).toContain('CrashLog.test.js');
    });

    it('多次写入是追加而不是覆盖；非 Error 值（字符串 / undefined）也能写', () => {
        const logDir = path.join(tmpDir(), 'logs');
        const log = createCrashLog({ logDir });
        log.write('UnhandledRejection', 'plain rejection');
        log.write('UnhandledRejection', undefined);
        const text = fs.readFileSync(log.file, 'utf8');
        expect(text.match(/\[UnhandledRejection\]/g)).toHaveLength(2);
        expect(text).toContain('plain rejection');
        expect(text).toContain('undefined');
    });

    it('日志目录不可创建时不抛错，返回 ok:false（记录崩溃不能二次崩溃）', () => {
        const dir = tmpDir();
        const blocker = path.join(dir, 'not-a-dir');
        fs.writeFileSync(blocker, 'x');
        const log = createCrashLog({ logDir: path.join(blocker, 'logs') });
        const r = log.write('ListenError', new Error('EADDRINUSE'), { code: 'EADDRINUSE' });
        expect(r.ok).toBe(false);
        expect(r.error).toBeTruthy();
        expect(r.entry).toContain('EADDRINUSE');
    });
});

describe('server.js · 崩溃兜底接线契约', () => {
    const SRC = fs.readFileSync(new URL('server.js', ROOT), 'utf8');

    it('注册 uncaughtException（记录后 exit 1）与 unhandledRejection（只记录），都走 recordCrash', () => {
        expect(SRC).toMatch(/import \{ createCrashLog \} from '\.\/src\/server\/CrashLog\.js'/);
        expect(SRC).toMatch(/createCrashLog\(\{ logDir: path\.join\(DATA_ROOT, 'logs'\) \}\)/);
        expect(SRC).toMatch(/process\.on\('unhandledRejection'[\s\S]*?recordCrash\('UnhandledRejection'/);
        expect(SRC).toMatch(/process\.on\('uncaughtException'[\s\S]*?recordCrash\('UncaughtException'[\s\S]*?process\.exit\(1\)/);
    });

    it('app.listen 的 error 事件（如 EADDRINUSE）会记录 ListenError 并退出', () => {
        expect(SRC).toMatch(/\.on\('error',\s*\(err\)\s*=>\s*\{[\s\S]*?recordCrash\('ListenError', err[^\n]*\n\s*process\.exit\(1\)/);
    });
});
