#!/usr/bin/env node
/**
 * 管理员密码重置工具（仅本地命令行使用，不暴露任何 HTTP 接口）
 *
 * 用法：
 *   node scripts/reset-password.js <用户名> [新密码]
 *
 * 说明：
 *   - 省略新密码时自动生成 12 位随机密码并打印
 *   - 密码规则与注册一致（6–128 位）；bcrypt cost 与注册一致（12）
 *   - 只修改 users/<用户名>.json 的 password 字段，存档文件不动
 *   - 重置后清除该用户全部 token（强制重新登录），其他用户不受影响
 *   - 原子写入（temp + rename），不会写坏用户文件
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { fileURLToPath } from 'url';
import AuthPolicy from '../src/core/AuthPolicy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const USERS_DIR = path.join(ROOT, 'users');
const TOKENS_FILE = path.join(ROOT, 'data', 'tokens.json');

// 规则与 server.js 共用同一份（src/core/AuthPolicy.js），避免两边正则漂移
const { isValidUsername, isValidPassword } = AuthPolicy;
const BCRYPT_COST = 12;

/** 与 server.js 的 resolveUserFile 语义一致：路径只由校验过的用户名推导 */
function resolveUserFile(dir, username) {
    if (!isValidUsername(username)) return null;
    const filePath = path.join(dir, `${username}.json`);
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(path.resolve(dir) + path.sep)) return null;
    return filePath;
}

function writeJsonAtomic(filePath, data) {
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
}

function generatePassword(len = 12) {
    // 去掉易混淆字符 0O1lI
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
    // 保证至少包含大小写和数字各一，避免前端若有复杂度校验时卡住
    const hasUpper = /[A-Z]/.test(out);
    const hasLower = /[a-z]/.test(out);
    const hasDigit = /[0-9]/.test(out);
    if (!(hasUpper && hasLower && hasDigit)) return generatePassword(len);
    return out;
}

function revokeUserTokens(username) {
    if (!fs.existsSync(TOKENS_FILE)) return 0;
    let tokens;
    try {
        tokens = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
        tokens = {};
    }
    if (!tokens || typeof tokens !== 'object') tokens = {};
    let removed = 0;
    for (const [token, data] of Object.entries(tokens)) {
        if (data && data.username === username) {
            delete tokens[token];
            removed++;
        }
    }
    if (removed > 0) {
        fs.mkdirSync(path.dirname(TOKENS_FILE), { recursive: true });
        writeJsonAtomic(TOKENS_FILE, tokens);
    }
    return removed;
}

function main() {
    const [username, providedPassword] = process.argv.slice(2);

    if (!username) {
        console.error('用法: node scripts/reset-password.js <用户名> [新密码]');
        process.exit(1);
    }
    if (!isValidUsername(username)) {
        console.error(`用户名格式不合法（需 2–20 位中文/字母/数字/下划线）: ${username}`);
        process.exit(1);
    }

    const userFile = resolveUserFile(USERS_DIR, username);
    if (!userFile || !fs.existsSync(userFile)) {
        console.error(`用户不存在: ${username}`);
        process.exit(1);
    }

    let userData;
    try {
        userData = JSON.parse(fs.readFileSync(userFile, 'utf8').replace(/^\uFEFF/, ''));
    } catch (e) {
        console.error(`用户文件解析失败（未做任何修改）: ${e.message}`);
        process.exit(1);
    }

    let newPassword = providedPassword;
    let generated = false;
    if (!newPassword) {
        newPassword = generatePassword();
        generated = true;
    } else if (!isValidPassword(newPassword)) {
        console.error('新密码长度需为 6–128 位');
        process.exit(1);
    }

    // 先计算哈希再写文件：哈希失败不会碰用户文件
    const hash = bcrypt.hashSync(newPassword, BCRYPT_COST);

    userData.password = hash;
    writeJsonAtomic(userFile, userData);

    const revoked = revokeUserTokens(username);

    console.log(`已重置用户「${username}」的密码`);
    if (generated) console.log(`新密码: ${newPassword}`);
    console.log(`已清除该用户 ${revoked} 个旧 token（需重新登录）`);
    if (generated) console.log('请登录后在游戏内尽快修改密码，并删除本条消息记录。');
}

main();
