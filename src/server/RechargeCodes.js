/**
 * RechargeCodes - 充值卡密（一次性、全局唯一）
 *
 * 规则：每张卡密只能被兑换一次，不分用户。兑换记录（usedBy / usedAt）写回卡密文件。
 * 以前的规则是"每用户每档位一次" + 7 个公开固定码：老玩家永远不能复购同一档位
 * （VIP 靠累计充值，648 用完就卡在 8 级上不去），而码是公开的也谈不上"卡密"。
 *
 * 文件格式（config/vipcode.json，按 DATA_ROOT 定位，测试环境不碰真实文件）：
 *   {
 *     packages: [{ jade, label }],                      // 价目表（客户端展示用，不含卡密）
 *     codes: { "ABCD-EFGH": { jade, label, usedBy, usedAt } }
 *   }
 * 旧格式（数组 [{ code, jade, label }]）启动时自动迁移：每个旧码变成一张一次性卡。
 *
 * 并发：server.js 单线程 + redeem() 全同步（read → write 中间没有 await），同一张卡的两个请求天然串行。
 * 热加载：按文件 mtime 重读，用管理脚本生成新卡后不用重启服务。
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// 卡密字符集：去掉 0/O、1/I/L 等易混字符；每段 4 位、2 段
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_SEGMENTS = 2, CODE_SEG_LEN = 4;
const CODE_RE = new RegExp(`^[A-Z0-9]{${CODE_SEG_LEN}}(?:-[A-Z0-9]{${CODE_SEG_LEN}}){${CODE_SEGMENTS - 1}}$`);

function normalizeCode(code) {
    if (typeof code !== 'string') return '';
    return code.trim().toUpperCase().replace(/\s+/g, '');
}

function emptyCard(jade, label) {
    return { jade, label, usedBy: null, usedAt: null };
}

class RechargeCodes {
    /**
     * @param {string} file          卡密文件路径
     * @param {object} [opts]
     * @param {Record<string, string[]>} [opts.legacyRedemptions]
     *        { 用户名: [存档里记录过的旧码] }，把老玩家已经用过的码标为已用。server 启动时扫一遍 saves/ 构造。
     *        文件里没有 legacyBackfill 标记时才回填（迁移旧格式、或修复曾被无回填逻辑的实例迁移过的文件），回填后打标记。
     */
    constructor(file, opts = {}) {
        this.file = file;
        this.opts = opts;
        this._data = { packages: [], codes: {} };
        this._reload();
    }

    _readRaw() {
        if (!fs.existsSync(this.file)) return null;
        try {
            return JSON.parse(fs.readFileSync(this.file, 'utf8'));
        } catch (e) {
            console.error('[充值] 卡密文件解析失败:', this.file, e.message);
            // 记下来：之后的写操作一律拒绝，否则一次 generate / redeem 就会把损坏的文件覆盖掉，所有未用的卡丢失
            this._parseError = '卡密文件解析失败（' + this.file + '）：' + e.message + '。已拒绝写入，请先修复文件';
            return null;
        }
    }

    // 文件损坏时拒绝写入（_readRaw 记下的错误）；读操作不受影响
    _assertWritable() {
        if (this._parseError) throw new Error(this._parseError);
    }

    _write() {
        this._assertWritable();
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(this._data, null, 2));
        fs.renameSync(tmp, this.file);
    }

    // 按需重读（文件被管理脚本改过后能立刻看到）。文件只有几 KB、兑换接口有限流，每次直接读最可靠
    //（按 mtime 缓存在同一毫秒内写入会漏判）。
    _reload() {
        this._parseError = null;
        const raw = this._readRaw();
        if (raw === null) { this._data = { packages: [], codes: {} }; return; }
        if (Array.isArray(raw)) {
            this._data = this._migrateLegacy(raw);
            this._write();
            return;
        }
        this._data = {
            packages: Array.isArray(raw.packages) ? raw.packages.filter(p => p && Number.isFinite(p.jade) && p.label) : [],
            // 手写 / 早期版本的卡可能缺 usedBy / usedAt → 补成 null（stats / redeem 都按 usedBy 判断是否已用）
            codes: Object.fromEntries(Object.entries(
                (raw.codes && typeof raw.codes === 'object' && !Array.isArray(raw.codes)) ? raw.codes : {}
            ).map(([k, c]) => [k, { ...emptyCard(c?.jade, c?.label), ...c, usedBy: c?.usedBy || null, usedAt: c?.usedAt || null }])),
            legacyBackfill: raw.legacyBackfill === true,
        };
        // 新格式但还没回填过（真实事故：文件曾被一个没有回填逻辑的实例迁移成新格式，老玩家的旧码就能再用一次）
        if (!this._data.legacyBackfill) {
            this._backfillLegacy();
            this._data.legacyBackfill = true;
            this._write();
        }
    }

    // 旧格式（公开固定码）→ 新格式。老玩家在存档里记录过的码要标为已用，否则他们手里的旧码能再用一次。
    _migrateLegacy(list) {
        const packages = [];
        const codes = {};
        for (const r of list) {
            if (!r || typeof r.code !== 'string' || !Number.isFinite(r.jade)) continue;
            const key = normalizeCode(r.code);
            if (!key) continue;
            codes[key] = emptyCard(r.jade, r.label || `${r.jade}仙玉`);
            if (!packages.some(p => p.jade === r.jade)) packages.push({ jade: r.jade, label: r.label || `${r.jade}仙玉` });
        }
        this._data = { packages, codes };
        this._backfillLegacy();
        return { ...this._data, legacyBackfill: true };
    }

    // 把存档里 vip.redeemedCodes 记录过的旧码标为已用。只动还没被兑换的卡（已有的兑换记录是真实收钱，不能改）。
    // 一个码只能属于一个人；多个存档都记录了（早期"每用户一次"允许）→ 第一个算，其余作废。
    _backfillLegacy() {
        const redemptions = this.opts.legacyRedemptions;
        if (!redemptions || typeof redemptions !== 'object') return 0;
        const taken = new Set(Object.entries(this._data.codes).filter(([, c]) => c.usedBy).map(([k]) => k));
        let n = 0;
        for (const [user, list] of Object.entries(redemptions)) {
            if (!Array.isArray(list)) continue;
            for (const c of list) {
                const key = normalizeCode(c);
                const card = this._data.codes[key];
                if (!card || taken.has(key)) continue;
                this._data.codes[key] = { ...card, usedBy: user, usedAt: new Date().toISOString() };
                taken.add(key);
                n++;
            }
        }
        this._backfilled = (this._backfilled || 0) + n;   // 启动日志用（stats 每次 _reload 会重建 _data，所以挂在实例上）
        return n;
    }

    listPackages() {
        this._reload();
        return this._data.packages.map(p => ({ jade: p.jade, label: p.label }));
    }

    stats() {
        this._reload();
        const all = Object.values(this._data.codes);
        const used = all.filter(c => c.usedBy).length;
        return { total: all.length, used, available: all.length - used, legacyBackfilled: this._backfilled || 0 };
    }

    /**
     * 兑换。返回 { ok: true, jade, label } 或 { ok: false, reason: 'invalid' | 'used' }。
     */
    redeem(code, username) {
        this._reload(); this._assertWritable();
        const key = normalizeCode(code);
        if (!key || !this._data.codes[key]) return { ok: false, reason: 'invalid' };
        const card = this._data.codes[key];
        if (card.usedBy) return { ok: false, reason: 'used' };
        if (!Number.isFinite(card.jade) || card.jade <= 0) return { ok: false, reason: 'invalid' };
        this._data.codes[key] = { ...card, usedBy: username, usedAt: new Date().toISOString() };
        this._write();
        return { ok: true, jade: card.jade, label: card.label };
    }

    /**
     * 生成 count 张新卡并写回文件。
     * @returns {string[]} 新卡密
     */
    generate({ count, jade, label }) {
        this._reload(); this._assertWritable();
        if (!Number.isInteger(count) || count <= 0 || count > 10000) throw new Error('count 必须是 1–10000');
        if (!Number.isFinite(jade) || jade <= 0) throw new Error('jade 必须是正数');
        const lbl = label || `${jade}仙玉`;
        if (!this._data.packages.some(p => p.jade === jade)) this._data.packages.push({ jade, label: lbl });
        const out = [];
        // 无偏的 CSPRNG 整数：拒绝采样（直接 % 会有取模偏差）
        const rand = n => {
            const limit = Math.floor(0x100000000 / n) * n;
            for (;;) { const v = parseInt(crypto.randomBytes(4).toString('hex'), 16); if (v < limit) return v % n; }
        };
        while (out.length < count) {
            const segs = [];
            for (let s = 0; s < CODE_SEGMENTS; s++) {
                let seg = '';
                for (let i = 0; i < CODE_SEG_LEN; i++) seg += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
                segs.push(seg);
            }
            const code = segs.join('-');
            if (this._data.codes[code] || out.includes(code)) continue;
            this._data.codes[code] = emptyCard(jade, lbl);
            out.push(code);
        }
        this._write();
        return out;
    }

    /**
     * 作废一张未用的卡（已用的不能作废：钱已经收了；已用的要撤请用 restoreUsed）。
     */
    revoke(code) {
        this._reload(); this._assertWritable();
        const key = normalizeCode(code);
        const card = this._data.codes[key];
        if (!card || card.usedBy) return false;
        delete this._data.codes[key];
        this._write();
        return true;
    }

    /**
     * 管理员：撤销一张已用的卡 —— 清掉 usedBy / usedAt，卡恢复为可用，返回原兑换记录。
     * 只动卡密文件；玩家存档里已经到账的仙玉 / VIP 累计 / redeemedCodes **不在这里回滚**
     *（模块不碰 saves/，由管理脚本提示管理员手动处理，避免自动改存档出错）。
     * @returns {{ ok: true, jade: number, label: string, usedBy: string, usedAt: string } | { ok: false, reason: 'invalid' | 'unused' }}
     */
    restoreUsed(code) {
        this._reload(); this._assertWritable();
        const key = normalizeCode(code);
        const card = this._data.codes[key];
        if (!card) return { ok: false, reason: 'invalid' };
        if (!card.usedBy) return { ok: false, reason: 'unused' };
        const record = { ok: true, jade: card.jade, label: card.label, usedBy: card.usedBy, usedAt: card.usedAt };
        this._data.codes[key] = emptyCard(card.jade, card.label);
        this._write();
        return record;
    }

    /**
     * 全部卡片列表（管理脚本用）。每次重读文件，和 stats / redeem 看到的是同一份。
     * @returns {{ code: string, jade: number, label: string, usedBy: string|null, usedAt: string|null }[]}
     */
    list() {
        this._reload();
        return Object.entries(this._data.codes).map(([code, c]) => ({ code, jade: c.jade, label: c.label, usedBy: c.usedBy || null, usedAt: c.usedAt || null }));
    }
}

export default RechargeCodes;
