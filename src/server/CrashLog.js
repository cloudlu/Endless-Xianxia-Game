/**
 * CrashLog - 服务端崩溃日志
 *
 * 把进程级异常 / 监听失败同步追加到 <logDir>/crash.log（server.js 用 DATA_ROOT/logs）。
 * 用 appendFileSync：process.exit(1) 之前一定落盘，不会因为异步写丢最后一段堆栈。
 * 写日志本身失败不抛错（返回 { ok: false, error }），避免记录崩溃时二次崩溃。
 */
import fs from 'fs';
import path from 'path';

export function createCrashLog({
    logDir,
    now = () => new Date(),
    pid = process.pid,
    nodeVersion = process.version
} = {}) {
    const file = path.join(logDir, 'crash.log');

    function format(kind, err, extra) {
        const time = now().toISOString();
        let detail;
        if (err && typeof err === 'object') {
            detail = err.stack || `${err.name || 'Error'}: ${err.message || String(err)}`;
        } else {
            detail = String(err);
        }
        const hasExtra = extra && typeof extra === 'object' && Object.keys(extra).length > 0;
        const extraText = hasExtra ? ` ${JSON.stringify(extra)}` : '';
        return `[${time}] [${kind}]${extraText} pid=${pid} node=${nodeVersion}\n${detail}\n\n`;
    }

    function write(kind, err, extra) {
        const entry = format(kind, err, extra);
        try {
            fs.mkdirSync(logDir, { recursive: true });
            fs.appendFileSync(file, entry, 'utf8');
            return { ok: true, entry };
        } catch (error) {
            return { ok: false, entry, error };
        }
    }

    /**
     * 生命周期行（started / SIGINT / SIGTERM）：单行、无堆栈，和崩溃写同一个文件。
     * 崩溃日志只记「崩了」，分不出「没启动过」「被外部强杀」「正常退出」——2026-12-20 运维 report
     * 「服务端几次自动停止、没有 crash 日志」就是被 TerminateProcess 强杀（什么信号都收不到），
     * 有了 started 行至少能看出最后一次启动是什么时候、之后有没有活着的痕迹。
     */
    function writeLifecycle(kind, extra) {
        const hasExtra = extra && typeof extra === 'object' && Object.keys(extra).length > 0;
        const entry = format(kind, null, hasExtra ? extra : null).replace(/\nnull\n\n$/, '\n');
        try {
            fs.mkdirSync(logDir, { recursive: true });
            fs.appendFileSync(file, entry, 'utf8');
            return { ok: true, entry };
        } catch (error) {
            return { ok: false, entry, error };
        }
    }

    return { file, format, write, writeLifecycle };
}
