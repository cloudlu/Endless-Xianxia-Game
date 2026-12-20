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

describe('CrashLog · 生命周期记录（writeLifecycle）——运维 report「服务端几次自动停止、没有 crash 日志」', () => {
    // 背景：2026-12-20 服务端几次「自动停止」且 crash.log 为空——不是崩溃，是实机脚本按名字强杀了正式服务
    // （TerminateProcess 什么都收不到）。崩溃日志只记「崩了」，分不出「没启动过」「被外部杀」「正常退出」。
    // 契约：启动 / SIGINT / SIGTERM 各写一行到 crash.log，这样至少能看到「最后一次启动是什么时候」。
    it('writeLifecycle 写单行（时间 + 类型 + extra + pid），不写堆栈、不带空行块；和 write 共用同一个文件', () => {
        const logDir = path.join(tmpDir(), 'logs');
        const log = createCrashLog({ logDir, now: () => new Date('2026-12-20T12:00:00.000Z'), pid: 4321, nodeVersion: 'v22.0.0' });
        const r = log.writeLifecycle('started', { port: 3002 });
        expect(r.ok).toBe(true);
        const text = fs.readFileSync(log.file, 'utf8');
        expect(text).toBe('[2026-12-20T12:00:00.000Z] [started] {"port":3002} pid=4321 node=v22.0.0\n');
        log.write('UncaughtException', new Error('x'));
        log.writeLifecycle('SIGTERM', null);
        const all = fs.readFileSync(log.file, 'utf8');
        expect(all.match(/\[(started|UncaughtException|SIGTERM)\]/g)).toHaveLength(3);
        expect(all.trimEnd().endsWith('node=v22.0.0')).toBe(true);   // 最后一行是单行的 SIGTERM，后面没有多余空行
    });

    it('extra 为空 / null 时不输出 JSON 段；写失败同样返回 ok:false 不抛', () => {
        const log = createCrashLog({ logDir: path.join(tmpDir(), 'logs'), now: () => new Date('2026-12-20T12:00:00.000Z'), pid: 1, nodeVersion: 'v1' });
        expect(log.writeLifecycle('SIGINT').entry).toBe('[2026-12-20T12:00:00.000Z] [SIGINT] pid=1 node=v1\n');
        const blocker = path.join(tmpDir(), 'f');
        fs.writeFileSync(blocker, 'x');
        expect(createCrashLog({ logDir: path.join(blocker, 'logs') }).writeLifecycle('started').ok).toBe(false);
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

    it('生命周期：listen 回调里写 started（端口 / DATA_ROOT）；SIGINT / SIGTERM 写一行后正常退出（exit 0，不是 crash）', () => {
        expect(SRC).toMatch(/httpServer = app\.listen\(PORT[\s\S]*?recordLifecycle\('started', \{ port: PORT/);
        expect(SRC).toMatch(/for \(const sig of \['SIGINT', 'SIGTERM'\]\)[\s\S]*?recordLifecycle\(sig, null\)[\s\S]*?process\.exit\(0\)/);
        expect(SRC).toMatch(/function recordLifecycle\(kind, extra\)[\s\S]*?crashLog\.writeLifecycle\(kind, extra\)/);
    });
});
