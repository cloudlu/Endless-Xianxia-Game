// 服务器端代码 - 用于自动保存和加载游戏状态
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import cors from 'cors';
import compression from 'compression';
import { fileURLToPath } from 'url';
import bcrypt from 'bcrypt';
import AuthPolicy from './src/core/AuthPolicy.js';
import RechargeCodes from './src/server/RechargeCodes.js';
import { createCrashLog } from './src/server/CrashLog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 3002;

// Token 有效期（毫秒）。旧格式 token（无 expiresAt）视为已过期，需重新登录。
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// 启用CORS
app.use(cors({
    origin: 'http://localhost:3002',
    credentials: true
}));
// 存档体积随背包增长（当前已 60KB+），默认 100KB 会在自动保存时静默 413
app.use(express.json({ limit: '2mb' }));
// gzip 压缩（2026-12-29 刷新性能二梯队）：60 个 script 共 2.8MB JS，gzip 后 ~700KB；
// compression 默认阈值 1KB、只压可压缩类型（JS/CSS/JSON/文本），图片已压缩格式自动跳过
app.use(compression());
// Express 5：请求没有 JSON Content-Type 时 req.body 为 undefined（v4 是 {}），后续 `const { x } = req.body` 会抛 TypeError → 500。
// 浏览器客户端目前都带正确的头；这里兜底保证任何情况下都是 400 而不是 500。
app.use((req, _res, next) => { if (req.body === undefined) req.body = {}; next(); });

// 保存游戏状态的目录（不通过 HTTP 暴露，见下方 express.static 配置）
// DATA_ROOT 可把 users/ saves/ data/ 指到仓库之外的目录（如自动化测试、容器卷），缺省为仓库根目录。
const DATA_ROOT = process.env.DATA_ROOT ? path.resolve(process.env.DATA_ROOT) : __dirname;
const SAVE_DIR = path.join(DATA_ROOT, 'saves');
const USERS_DIR = path.join(DATA_ROOT, 'users');

// 崩溃日志（本地 npm run dev 排查用）：未捕获异常 / 未处理 Promise / 端口监听失败都追加到 logs/crash.log。
// 同步写入，process.exit(1) 前保证落盘；写日志失败只在终端报错，绝不再抛。
const crashLog = createCrashLog({ logDir: path.join(DATA_ROOT, 'logs') });
function recordCrash(kind, err, extra) {
    const result = crashLog.write(kind, err, extra);
    console.error(result.entry.trimEnd());
    if (!result.ok) console.error(`[CrashLog] 写入 ${crashLog.file} 失败:`, result.error);
}
// 兜底：未处理的 Promise 只记录（保持原行为，不让一个坏请求拖垮服务）
process.on('unhandledRejection', (err) => {
    recordCrash('UnhandledRejection', err);
});
// 未捕获同步异常：记录后退出（状态已不可信，留给本地手动重启）
process.on('uncaughtException', (err) => {
    recordCrash('UncaughtException', err);
    process.exit(1);
});
// 生命周期：启动 / 收到 SIGINT（Ctrl+C）/ SIGTERM 各写一行到同一个日志。
// 崩溃日志只记「崩了」，分不出「没启动过」「被强杀」「正常退出」——2026-12-20 运维 report
// 「服务端几次自动停止、没有 crash 日志」就是被 TerminateProcess 强杀（Windows 上什么都收不到）。
// 有了 started 行至少能看出最后一次启动是什么时候。Windows 上 SIGTERM 只在 process.kill 触发，不开 /unclean 退出收不到。
function recordLifecycle(kind, extra) {
    const result = crashLog.writeLifecycle(kind, extra);
    if (!result.ok) console.error(`[CrashLog] 写入 ${crashLog.file} 失败:`, result.error);
}
for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
        recordLifecycle(sig, null);
        process.exit(0);
    });
}

// 确保保存目录存在
if (!fs.existsSync(SAVE_DIR)) {
    fs.mkdirSync(SAVE_DIR, { recursive: true });
}

if (!fs.existsSync(USERS_DIR)) {
    fs.mkdirSync(USERS_DIR, { recursive: true });
}

// Token存储文件路径
const DATA_DIR = path.join(DATA_ROOT, 'data');
const TOKENS_FILE = path.join(DATA_DIR, 'tokens.json');
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 简单的用户存储（token -> userInfo）
const users = new Map();

// 从文件加载tokens（过期或旧格式的 token 直接丢弃）
function loadTokens() {
    if (fs.existsSync(TOKENS_FILE)) {
        try {
            const tokensData = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf8'));
            const now = Date.now();
            let dropped = 0;
            for (const [token, user] of Object.entries(tokensData)) {
                if (!isValidTokenEntry(user, now)) {
                    dropped++;
                    continue;
                }
                users.set(token, user);
            }
            console.log(`[Token] 已加载 ${users.size} 个有效token${dropped ? `，丢弃 ${dropped} 个过期/旧格式 token` : ''}`);
        } catch (e) {
            console.error('[Token] 加载token失败:', e);
        }
    }
}

function isValidTokenEntry(user, now = Date.now()) {
    return !!user
        && typeof user.username === 'string'
        && typeof user.expiresAt === 'number'
        && user.expiresAt > now;
}

// 保存tokens到文件（临时文件 + rename，避免写一半崩溃导致所有 token 丢失）
function saveTokens() {
    try {
        const tokensData = {};
        for (const [token, user] of users.entries()) {
            tokensData[token] = user;
        }
        writeJsonAtomic(TOKENS_FILE, tokensData);
    } catch (e) {
        console.error('[Token] 保存token失败:', e);
    }
}

// 原子写 JSON：先写同目录临时文件，再 rename 覆盖。
// writeFileSync 直写最终路径时若进程崩溃/断电，会留下截断的文件且无备份。
function writeJsonAtomic(filePath, data) {
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data));
    fs.renameSync(tmpPath, filePath);
}

// 服务器启动时加载tokens
loadTokens();

// 生成随机token（必须使用 CSPRNG；Math.random 可被预测）
function generateToken() {
    return crypto.randomBytes(32).toString('base64url');
}

// 生成初始游戏状态（新用户）- 创建最小化存档
function createInitialGameState(username, gender) {
    // 只创建最小框架，前端会自动调用初始化
    return {
        user: {
            loggedIn: true,
            username: username,
            userId: username,
            gender: gender,
            role: 'player'
        },
        player: {
            // 标记：需要初始化（前端检测到此标记会执行 initializeNewPlayer）
            isNewPlayer: true
        }
        // 其他所有字段由前端从 game-metadata.js 初始化
        // 这样可以保证前后端数据结构一致，避免重复逻辑
    };
}

// 用户名规则统一在 src/core/AuthPolicy.js（与 scripts/reset-password.js、测试共用，避免两边正则漂移）。
// 下限为 2：早期注册的 2 字中文老账号（如「亮亮」）需要继续能够登录；
//           字符集不含 "." 和 "/"，缩短下限不增加路径穿越风险。
const { isValidUsername, isValidPassword } = AuthPolicy;

// 由用户名推导出目录内的文件路径，并校验最终路径仍位于该目录下（双重保险）。
// 不直接 path.join(dir, `${username}.json`)，避免用户输入中的分隔符逃逸目录。
function resolveUserFile(dir, username) {
    const filePath = path.resolve(dir, `${username}.json`);
    if (path.dirname(filePath) !== path.resolve(dir)) {
        throw new Error('Invalid username');
    }
    return filePath;
}

// 简单的内存限流：按 IP 滑动窗口。保护 bcrypt 端点（登录/注册/注销）和充值码猜测。
// 不引入新依赖；多进程部署时需换为 Redis 等共享存储。
function rateLimit({ windowMs, max, message }) {
    const hits = new Map(); // ip -> [timestamps]
    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket.remoteAddress || 'unknown';
        const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
        if (arr.length >= max) {
            return res.status(429).json({ error: message });
        }
        arr.push(now);
        hits.set(key, arr);
        // 防止 Map 无限增长：定期清理空窗口
        if (hits.size > 10000) {
            for (const [k, v] of hits.entries()) {
                if (v.every(t => now - t >= windowMs)) hits.delete(k);
            }
        }
        next();
    };
}
const authLimiter = rateLimit({
    windowMs: 60_000,
    max: Number(process.env.OC_RATELIMIT_AUTH_PER_MIN) || 10,
    message: 'Too many requests, please try again later'
});
const rechargeLimiter = rateLimit({
    windowMs: 60_000,
    max: Number(process.env.OC_RATELIMIT_RECHARGE_PER_MIN) || 10,
    message: '请求过于频繁，请稍后再试'
});

// 登录API
app.post('/api/login', authLimiter, async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.status(400).json({ error: 'Missing username or password' });
        }
        if (!isValidUsername(username) || !isValidPassword(password)) {
            // 与「密码错误」返回同样的状态码和文案，避免用户名枚举
            return res.status(401).json({ error: 'Invalid username or password' });
        }

        // 检查用户是否存在
        const userFilePath = resolveUserFile(USERS_DIR, username);
        if (!fs.existsSync(userFilePath)) {
            return res.status(401).json({ error: 'Invalid username or password' });
        }

        const userData = JSON.parse(fs.readFileSync(userFilePath, 'utf8'));

        // 验证密码
        const passwordMatch = await bcrypt.compare(password, userData.password);
        if (!passwordMatch) {
            return res.status(401).json({ error: 'Invalid username or password' });
        }

        // 单点登录：删除该用户的所有旧token
        console.log(`[登录] 清理 ${username} 的旧token...`);
        let cleanedCount = 0;
        for (const [oldToken, tokenData] of users.entries()) {
            if (tokenData.username === username) {
                users.delete(oldToken);
                cleanedCount++;
            }
        }
        if (cleanedCount > 0) {
            console.log(`[登录] 已清理 ${cleanedCount} 个旧token`);
        }

        // 生成新token并登记
        const token = issueToken(username, userData.gender, userData.role || 'player');

        res.json({
            success: true,
            token: token,
            user: {
                username: username,
                userId: username,
                gender: userData.gender,
                role: userData.role || 'player'
            }
        });
    } catch (error) {
        console.error('Error logging in:', error);
        res.status(500).json({ error: 'Failed to login' });
    }
});

// 登记一个新 token（带过期时间）并持久化
function issueToken(username, gender, role) {
    const token = generateToken();
    users.set(token, {
        username: username,
        userId: username,
        gender: gender,
        role: role,
        expiresAt: Date.now() + TOKEN_TTL_MS
    });
    saveTokens(); // 持久化token
    return token;
}

// 注册API
app.post('/api/register', authLimiter, async (req, res) => {
    try {
        const { username, password, gender } = req.body;

        if (!username || !password || !gender) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        if (!isValidUsername(username)) {
            return res.status(400).json({ error: '用户名需为 2-20 位中文、字母、数字或下划线' });
        }
        if (!isValidPassword(password)) {
            return res.status(400).json({ error: '密码长度需为 6-128 位' });
        }
        // 性别：前端登录页提交 '男'/'女'（game.js 也按中文判断），老玩家存档里也是中文。
        // 同时兼容 'male'/'female'（API 调用方/测试脚本），统一归一化为中文存储。
        const normalizedGender = gender === 'male' ? '男' : (gender === 'female' ? '女' : gender);
        if (normalizedGender !== '男' && normalizedGender !== '女') {
            return res.status(400).json({ error: 'Invalid gender' });
        }

        const newUserFilePath = resolveUserFile(USERS_DIR, username);
        // 检查用户是否已存在
        if (fs.existsSync(newUserFilePath)) {
            return res.status(400).json({ error: 'User already exists' });
        }

        // 生成密码哈希
        const saltRounds = 12;
        const hashedPassword = await bcrypt.hash(password, saltRounds);

        // 创建新用户
        const userData = {
            password: hashedPassword,
            gender: normalizedGender,
            role: 'player'
        };

        // flag: 'wx' — 若并发注册同名用户，第二个写入会失败而不是静默覆盖对方的密码
        try {
            fs.writeFileSync(newUserFilePath, JSON.stringify(userData, null, 2), { flag: 'wx' });
        } catch (e) {
            if (e.code === 'EEXIST') {
                return res.status(400).json({ error: 'User already exists' });
            }
            throw e;
        }

        // 创建初始游戏存档
        const saveFilePath = resolveUserFile(SAVE_DIR, username);
        const initialGameState = createInitialGameState(username, normalizedGender);
        fs.writeFileSync(saveFilePath, JSON.stringify(initialGameState, null, 2));
        console.log(`Created initial save file for user: ${username}`);

        // 生成token
        const token = issueToken(username, normalizedGender, 'player');

        res.json({
            success: true,
            token: token,
            user: {
                username: username,
                userId: username,
                gender: normalizedGender,
                role: 'player'
            }
        });
    } catch (error) {
        console.error('Error registering:', error);
        res.status(500).json({ error: 'Failed to register' });
    }
});

// 验证token
function verifyToken(req, res, next) {
    const authHeader = req.headers.authorization;
    const token = authHeader?.split(' ')[1];

    // 注意：不要把 token（哪怕前缀）或 Authorization 头写进日志——日志泄露等于凭据泄露
    if (!token) {
        return res.status(401).json({ error: 'No token provided' });
    }

    const user = users.get(token);
    if (!user) {
        return res.status(401).json({ error: 'Invalid token' });
    }
    if (!isValidTokenEntry(user)) {
        users.delete(token);
        saveTokens();
        return res.status(401).json({ error: 'Invalid token' });
    }
    // 账号已注销但 token 仍在（例如旧版本遗留）：视为无效，避免 /api/save 重新创建幽灵存档
    if (!fs.existsSync(resolveUserFile(USERS_DIR, user.username))) {
        users.delete(token);
        saveTokens();
        return res.status(401).json({ error: 'Invalid token' });
    }

    req.user = user;
    next();
}

// Token 验证接口（用于前端验证 token 是否有效）
app.get('/api/verify-token', verifyToken, (req, res) => {
    res.json({
        success: true,
        user: {
            username: req.user.username,
            userId: req.user.userId,
            gender: req.user.gender,
            role: req.user.role
        }
    });
});

// 保存游戏状态
app.post('/api/save', verifyToken, (req, res) => {
    try {
        const { gameState } = req.body;
        const username = req.user.username;

        if (!gameState || typeof gameState !== 'object') {
            return res.status(400).json({ error: 'Missing gameState' });
        }

        // 验证必需字段
        if (!gameState.player || typeof gameState.player !== 'object') {
            return res.status(400).json({ error: 'Missing player data' });
        }

        // 路径只由已校验过格式的 username 推导，绝不使用请求体中的任何 id
        const saveFilePath = resolveUserFile(SAVE_DIR, username);
        const merged = sanitizeAndMergeSave(gameState, saveFilePath);
        writeJsonAtomic(saveFilePath, merged);

        res.json({ success: true, message: 'Game state saved successfully', serverTime: Date.now() });
    } catch (error) {
        console.error('Error saving game:', error);
        res.status(500).json({ error: 'Failed to save game state' });
    }
});

/**
 * 安全校验与权威字段合并：
 *  - vip 对象（含 totalRecharged / level / redeemedCodes）完全以服务端存档为准，
 *    客户端不可伪造（仅 /api/recharge 可变更）。
 *  - resources.jade 以服务端记录的 totalRecharged 为天花板（花销只能减少，不能凭空增加）。
 *  - 数值字段过滤 NaN / Infinity；资源类禁止负数。
 * 非经济字段（等级/经验/装备等）仍接受客户端值——完整服务端权威需更大重构，不在本次范围。
 */
function sanitizeAndMergeSave(clientState, saveFilePath) {
    const result = structuredClone(clientState);

    // 数值卫生：递归清理资源对象的 NaN/Infinity/负数
    const sanitizeNumberMap = (obj) => {
        if (!obj || typeof obj !== 'object') return;
        for (const k of Object.keys(obj)) {
            const v = obj[k];
            if (typeof v === 'number' && !Number.isFinite(v)) {
                obj[k] = 0;
            } else if (typeof v === 'number' && v < 0 && /jade|spiritStones|herbs|iron|breakthroughStones|exp|energy|hp/i.test(k)) {
                obj[k] = 0;
            }
        }
    };
    if (result.resources) sanitizeNumberMap(result.resources);
    if (result.player) sanitizeNumberMap(result.player);

    // 合并服务端权威字段
    let prev = null;
    if (fs.existsSync(saveFilePath)) {
        try { prev = JSON.parse(fs.readFileSync(saveFilePath, 'utf8')); } catch (_) { prev = null; }
    }

    if (prev && prev.vip) {
        // 老玩家：vip 全量以服务端为准
        result.vip = prev.vip;

        // jade 天花板 = 历史充值总额（jade 只能由充值产出，花销只能减少）
        const ceiling = Number(prev.vip.totalRecharged) || 0;
        if (!result.resources) result.resources = {};
        const clientJade = Number(result.resources.jade);
        if (!Number.isFinite(clientJade)) {
            result.resources.jade = ceiling;
        } else if (clientJade > ceiling) {
            console.warn(`[save] 用户 ${prev.user?.userId} jade 超出天花板: ${clientJade} > ${ceiling}，已截断`);
            result.resources.jade = ceiling;
        } else if (clientJade < 0) {
            result.resources.jade = 0;
        }
    } else {
        // 全新玩家：丢弃客户端 vip（防止首次存档注入 totalRecharged 抬高天花板）。
        // 只有 /api/recharge 可以产生 jade 与提升 totalRecharged。
        result.vip = { level: 0, totalRecharged: 0, redeemedCodes: [] };
        if (!result.resources) result.resources = {};
        const clientJade = Number(result.resources.jade);
        result.resources.jade = Number.isFinite(clientJade) && clientJade < 0 ? 0 : 0;
    }

    return result;
}

// 加载游戏状态
app.get('/api/load', verifyToken, (req, res) => {
    try {
        const username = req.user.username;

        // 生成保存文件路径（只由 token 中的 username 推导）
        const saveFilePath = resolveUserFile(SAVE_DIR, username);

        // 检查文件是否存在
        if (!fs.existsSync(saveFilePath)) {
            return res.status(404).json({ error: 'Save file not found' });
        }

        // 读取游戏状态
        const gameState = JSON.parse(fs.readFileSync(saveFilePath, 'utf8'));

        // 初始化技能数据（如果不存在）
        if (gameState.player && !gameState.player.skills) {
            gameState.player.skills = {
                levels: {},
                equipped: {
                    attack: null,
                    defense: null,
                    recovery: null,
                    special: null
                }
            };
            writeJsonAtomic(saveFilePath, gameState);
        }

        // serverTime 用于客户端每日刷新对齐服务器时间，防止改本地时钟刷任务/副本次数
        res.json({ success: true, gameState, serverTime: Date.now() });
    } catch (error) {
        console.error('Error loading game:', error);
        res.status(500).json({ error: 'Failed to load game state' });
    }
});

// 登出API
app.post('/api/logout', verifyToken, (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (token) {
            users.delete(token);
            saveTokens(); // 持久化token删除
        }
        res.json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
        console.error('Error logging out:', error);
        res.status(500).json({ error: 'Failed to logout' });
    }
});

// 注销用户API
app.post('/api/delete-account', verifyToken, authLimiter, async (req, res) => {
    try {
        const { password } = req.body;
        // 只允许注销当前 token 对应的账号，请求体中的 username 不再可信
        const username = req.user.username;
        const token = req.headers.authorization?.split(' ')[1];
        
        if (!password || typeof password !== 'string') {
            return res.status(400).json({ error: 'Missing password' });
        }
        
        const userFilePath = resolveUserFile(USERS_DIR, username);
        
        const userData = JSON.parse(fs.readFileSync(userFilePath, 'utf8'));
        
        // 验证密码
        const passwordMatch = await bcrypt.compare(password, userData.password);
        if (!passwordMatch) {
            return res.status(401).json({ error: 'Invalid password' });
        }
        
        // 删除用户文件
        fs.unlinkSync(userFilePath);
        
        // 删除游戏存档文件
        const saveFilePath = resolveUserFile(SAVE_DIR, username);
        if (fs.existsSync(saveFilePath)) {
            fs.unlinkSync(saveFilePath);
        }
        
        // 删除该用户的全部 token（其他设备上的会话也必须失效）
        for (const [t, tokenData] of users.entries()) {
            if (t === token || tokenData.username === username) {
                users.delete(t);
            }
        }
        saveTokens();

        res.json({ success: true, message: 'Account deleted successfully' });
    } catch (error) {
        console.error('Error deleting account:', error);
        res.status(500).json({ error: 'Failed to delete account' });
    }
});

// 导入游戏元数据
// 2026-12-28 热重载：不再启动时 import 固化——ESM import 的对象在进程整个生命周期不变，
// 改了 game-metadata.js 不重启服务，/api/metadata 就永远下发旧表（本次事故：12-22 启动的服务
// 一直下发没有 worldMapPages / 东海 15 图的旧 metadata，玩家「世界地图只有主岛页签」）。
// 每次请求按文件 mtime 判断：变了 → import(?t=时间戳) 绕过 ESM 缓存拿新表。磁盘读失败的旧表兜底。
// （path / fileURLToPath 复用文件顶部的既有导入）
const METADATA_PATH = path.join(__dirname, 'game-metadata.js');
let _mdCache = { mtime: -1, data: null };
async function loadGameMetadata() {
    try {
        const mtime = fs.statSync(METADATA_PATH).mtimeMs;
        if (!_mdCache.data || mtime !== _mdCache.mtime) {
            const mod = await import(`./game-metadata.js?t=${mtime}`);
            _mdCache = { mtime, data: mod.default };
            console.log('[metadata] game-metadata.js 变更，已热重载 (mtime', mtime, ')');
        }
    } catch (error) {
        // 读盘 / 解析失败：留用旧表（服务不因一次坏配置下线）
        console.error('[metadata] 热重载失败，沿用上一次的表:', error?.message || error);
    }
    return _mdCache.data;
}

// 游戏元数据API - 需要登录验证
app.get('/api/metadata', verifyToken, async (req, res) => {
    try {
        // 元数据随代码更新：禁止浏览器启发式缓存，避免刷新后仍拿旧图路径
        res.set('Cache-Control', 'no-store');
        res.json({ success: true, metadata: await loadGameMetadata() });
    } catch (error) {
        console.error('Error getting metadata:', error);
        res.status(500).json({ error: 'Failed to get game metadata' });
    }
});

// 充值卡密（一次性、全局唯一）。按 DATA_ROOT 定位：真实部署 DATA_ROOT = 仓库根 → config/vipcode.json；
// 自动化测试 DATA_ROOT 指到临时目录 → 测试自己放卡密文件，不会碰真实卡密、也不会把 usedBy 写进真实文件。
const RECHARGE_CODES_PATH = path.join(DATA_ROOT, 'config', 'vipcode.json');
// 迁移旧格式（7 个公开固定码 + "每用户一次"）时，把老玩家在存档里记录过的码标为已用，
// 否则他们手里的旧码能再用一次。只扫一次；文件已是新格式则 RechargeCodes 忽略这个参数。
function collectLegacyRedemptions() {
    const map = {};
    try {
        for (const f of fs.readdirSync(SAVE_DIR)) {
            if (!f.endsWith('.json')) continue;
            try {
                const s = JSON.parse(fs.readFileSync(path.join(SAVE_DIR, f), 'utf8'));
                const codes = s?.vip?.redeemedCodes;
                const name = s?.user?.username || f.slice(0, -5);
                if (Array.isArray(codes) && codes.length) map[name] = codes;
            } catch (_) { /* 单个存档坏了不影响其它 */ }
        }
    } catch (_) { /* saves/ 还不存在 */ }
    return map;
}
const rechargeCodes = new RechargeCodes(RECHARGE_CODES_PATH, { legacyRedemptions: collectLegacyRedemptions() });
{
    const st = rechargeCodes.stats();
    console.log(`[充值] 卡密 ${st.total} 张（可用 ${st.available}，已用 ${st.used}）${fs.existsSync(RECHARGE_CODES_PATH) ? '' : '  ⚠ 未找到 ' + RECHARGE_CODES_PATH}`);
    if (st.legacyBackfilled > 0) console.log(`[充值] 旧固定码回填：${st.legacyBackfilled} 张按存档记录标为已用（只做一次）`);
}

// 充值套餐列表接口（价目表，不含卡密）
app.get('/api/recharge/packages', verifyToken, (req, res) => {
    try {
        res.json({ success: true, packages: rechargeCodes.listPackages() });
    } catch (error) {
        res.status(500).json({ success: false, message: '获取套餐失败' });
    }
});

// 充值验证接口（卡密一次性、全局唯一；全程同步，同一张卡的并发请求天然串行）
app.post('/api/recharge', verifyToken, rechargeLimiter, (req, res) => {
    try {
        const { code } = req.body;
        if (!code || typeof code !== 'string') {
            return res.status(400).json({ success: false, message: '请输入充值卡密' });
        }

        // 读取用户存档（路径只由 token 中的 username 推导）
        const username = req.user.username;
        const saveFilePath = resolveUserFile(SAVE_DIR, username);
        if (!fs.existsSync(saveFilePath)) {
            return res.status(404).json({ success: false, message: '存档不存在' });
        }

        const gameState = JSON.parse(fs.readFileSync(saveFilePath, 'utf8'));
        if (!gameState.resources) gameState.resources = {};
        if (gameState.resources.jade === undefined) gameState.resources.jade = 0;
        if (!gameState.vip) gameState.vip = { level: 0, totalRecharged: 0 };
        if (typeof gameState.vip.totalRecharged !== 'number') gameState.vip.totalRecharged = 0;

        const r = rechargeCodes.redeem(code, username);
        if (!r.ok) {
            return res.json({ success: false, message: r.reason === 'used' ? '该卡密已被使用' : '卡密无效' });
        }

        // 增加仙玉
        gameState.resources.jade += r.jade;
        gameState.vip.totalRecharged += r.jade;
        // 历史字段：客户端老代码会读；保留兑换记录（按时间），不再用于判断
        if (!Array.isArray(gameState.vip.redeemedCodes)) gameState.vip.redeemedCodes = [];
        gameState.vip.redeemedCodes.push(code.trim().toUpperCase());

        // 重新计算VIP等级
        let newLevel = 0;
        const VIP_LEVELS = [
            { level: 0,  requiredJade: 0,     label: '普通修士' },
            { level: 1,  requiredJade: 60,    label: '入门弟子' },
            { level: 2,  requiredJade: 360,   label: '外门弟子' },
            { level: 3,  requiredJade: 680,   label: '内门弟子' },
            { level: 4,  requiredJade: 1280,  label: '精英弟子' },
            { level: 5,  requiredJade: 2000,  label: '核心弟子' },
            { level: 6,  requiredJade: 3280,  label: '长老候选' },
            { level: 7,  requiredJade: 5000,  label: '执事长老' },
            { level: 8,  requiredJade: 6480,  label: '副掌门' },
            { level: 9,  requiredJade: 10000, label: '掌门' },
            { level: 10, requiredJade: 15000, label: '太上长老' },
            { level: 11, requiredJade: 20000, label: '圣者' },
            { level: 12, requiredJade: 30000, label: '仙尊' }
        ];
        for (const v of VIP_LEVELS) {
            if (gameState.vip.totalRecharged >= v.requiredJade) {
                newLevel = v.level;
            } else {
                break;
            }
        }
        const oldLevel = gameState.vip.level;
        gameState.vip.level = newLevel;

        // 保存存档
        writeJsonAtomic(saveFilePath, gameState);

        // 构建响应
        const response = {
            success: true,
            jade: r.jade,
            totalJade: gameState.resources.jade,
            message: `${r.label} 充值成功！获得${r.jade}仙玉`,
            label: r.label,
            vipLevel: newLevel,
            vipLeveledUp: newLevel > oldLevel
        };

        if (response.vipLeveledUp) {
            response.vipInfo = VIP_LEVELS[newLevel];
        }

        res.json(response);
    } catch (error) {
        console.error('充值处理失败:', error);
        res.status(500).json({ success: false, message: '充值处理失败' });
    }
});

// 静态文件服务 — 白名单模式
// 此前是 express.static(__dirname)：把整个仓库根目录暴露出去，导致
//   GET /config/vipcode.json  → 泄露全部充值码
//   GET /data/tokens.json    → 泄露所有在线用户 token（可直接接管账号）
//   GET /users/<name>.json   → 泄露 bcrypt 密码哈希
//   GET /saves/<name>.json   → 泄露任意玩家存档
// 页面实际只需要：根目录的 *.html / *.js、src/（纯前端模块）、以及 assets / Images / lib 三个目录。
// 其余路径（config、data、users、saves、docs、tests、.git、.idea、.claude…）一律 404。
// src/server/ 是服务端模块（RechargeCodes 等），虽然不含密钥，也不该对外暴露。
app.use('/src/server', (req, res) => { res.status(404).json({ error: 'Not found' }); });
// 缓存分级（2026-12-29 刷新性能：60 个同步 script + max-age=0 协商缓存 → 刷新整页 60+ RTT 串行）：
//   lib/     三方库基本不变（pixi 694KB / FA / 字体）→ 一年 immutable（文件名不带 hash，升级时手动改路径或清缓存）
//   src/     前端模块低频改动 → 1 天
//   Images/  图片按内容更新（qstyle 改图换路径）→ 7 天；HTML/根目录 JS 保持协商（304）随时生效
const STATIC_CACHE = {
    '/lib': 'public, max-age=31536000, immutable',
    '/src': 'public, max-age=86400',
    '/Images': 'public, max-age=604800',
};
const STATIC_DIRS = ['assets', 'Images', 'lib', 'src'].forEach(dir => {
    app.use(`/${dir}`, express.static(path.join(__dirname, dir), {
        index: false,
        setHeaders(res) {
            if (STATIC_CACHE['/' + dir]) res.setHeader('Cache-Control', STATIC_CACHE['/' + dir]);
        },
    }));
});
// 根目录只放行 .html / .js，但排除非页面脚本（服务端 / 工具 / 配置文件）
const ROOT_JS_DENYLIST = new Set([
    'server.js',              // 后端源码
    'game-metadata.js',       // 通过 /api/metadata 按需下发，不直接暴露
    'analyze_balance.js',
    'generate-dungeon-music.js',
    'vitest.config.js'
]);
app.get(/^\/([^/]+\.(?:html|js))$/, (req, res, next) => {
    const safeName = path.basename(req.path);
    if (ROOT_JS_DENYLIST.has(safeName)) return next();
    const filePath = path.join(__dirname, safeName);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next();
    res.sendFile(filePath);
});
// 根路径 → index.html
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});
// 其余一切未匹配的路径 → 显式 404，不做目录列举、不回退到 index.html
app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
});

// 统一 JSON 错误响应。Express 默认对畸形 JSON / 超限 body 返回 HTML 错误页并带堆栈。
app.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Malformed JSON body' });
    }
    if (err?.type === 'entity.too.large') {
        return res.status(413).json({ error: 'Request body too large' });
    }
    console.error('[Express]', err);
    res.status(500).json({ error: 'Internal server error' });
});

// 启动服务器；端口被占等 listen 错误会触发 error 事件，记录后退出（否则是裸 EADDRINUSE 栈）
const httpServer = app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`[CrashLog] 崩溃日志: ${crashLog.file}`);
    recordLifecycle('started', { port: PORT, dataRoot: DATA_ROOT });
});
httpServer.on('error', (err) => {
    recordCrash('ListenError', err, { port: PORT, code: err?.code });
    process.exit(1);
});
