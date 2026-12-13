/**
 * AuthPolicy - 账号规则的唯一真相源（纯函数，无副作用）
 *
 * server.js 与 scripts/reset-password.js 都从这里取规则，避免两处正则漂移。
 * 曾经出现过 server.js 收紧到 3 位、把早期 2 字中文老账号（亮亮/萌萌/贝贝）挡在门外的回归。
 */

const AuthPolicy = {
    /**
     * 用户名：2–20 个字符，允许中文、字母、数字、下划线。
     * 字符集显式排除 "."、"/"、"\" 与 Windows 保留字符，配合调用方的目录前缀校验防止 ../ 穿越。
     * 下限 2 而非 3：兼容早期注册的 2 字中文账号。
     */
    USERNAME_MIN: 2,
    USERNAME_MAX: 20,
    USERNAME_RE: /^[\p{Script=Han}A-Za-z0-9_]{2,20}$/u,

    /**
     * Windows 保留设备名：`CON.json`、`NUL.json` 等在 Windows 上无法作为普通文件读写，
     * 会导致注册“成功”但随后登录/存档全部失败。不区分大小写。
     */
    WINDOWS_RESERVED: /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i,

    /** 密码长度（与注册接口一致） */
    PASSWORD_MIN: 6,
    PASSWORD_MAX: 128,

    isValidUsername(username) {
        if (typeof username !== 'string') return false;
        if (!AuthPolicy.USERNAME_RE.test(username)) return false;
        if (AuthPolicy.WINDOWS_RESERVED.test(username)) return false;
        return true;
    },

    isValidPassword(password) {
        return typeof password === 'string'
            && password.length >= AuthPolicy.PASSWORD_MIN
            && password.length <= AuthPolicy.PASSWORD_MAX;
    },

    /**
     * 把用户名解析为目录下的文件路径；任何不合法输入都返回 null，绝不拼出目录外的路径。
     * @param {string} dir
     * @param {string} username
     * @returns {string|null}
     */
    resolveUserFile(dir, username) {
        if (!AuthPolicy.isValidUsername(username)) return null;
        const base = dir.replace(/[\\/]+$/, '');
        return `${base}/${username}.json`;
    },
};

if (typeof window !== 'undefined') window.AuthPolicy = AuthPolicy;

export default AuthPolicy;
