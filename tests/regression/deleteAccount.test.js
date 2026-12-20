/**
 * 注销账号 · 客户端密码校验契约
 *
 * 背景：confirmDeleteAccount 曾拿输入密码去比 this.persistentState.player.password，
 * 但这个字段从来不存在（密码只以 bcrypt 哈希存在服务端 users/*.json），
 * 于是任何密码都显示「密码错误」，能登录却注销不了。
 * 规则：密码只由服务端 /api/delete-account 用 bcrypt 校验；客户端只做非空检查并原样提交。
 */
import { describe, it, expect, vi } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

function mkEl(id) {
    const classes = new Set();
    return {
        id,
        value: '',
        textContent: '',
        style: {},
        classList: {
            add(...c) { c.forEach(x => classes.add(x)); },
            remove(...c) { c.forEach(x => classes.delete(x)); },
            contains(c) { return classes.has(c); }
        },
        focus() {},
        addEventListener() {}
    };
}

function setup({ password = 'beibei-pass-123', response = { ok: true, body: { success: true } } } = {}) {
    const env = loadRealGame();
    const g = createGameInstance(env.Game);
    // 真实存档里没有 player.password 字段
    g.persistentState = { player: {} };
    g._user = { username: 'beibei' };

    const els = {
        'delete-account-password': mkEl('delete-account-password'),
        'delete-password-error': mkEl('delete-password-error'),
        'delete-account-modal': mkEl('delete-account-modal'),
    };
    els['delete-account-password'].value = password;
    els['delete-password-error'].classList.add('hidden');
    env.sandbox.document = { getElementById: (id) => els[id] || null };

    const store = new Map([['cultivationToken', 'tok'], ['cultivationUser', '{"username":"beibei"}']]);
    env.sandbox.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        removeItem: (k) => store.delete(k),
        setItem: (k, v) => store.set(k, v)
    };
    const session = new Map([['redirectCount', '1']]);
    env.sandbox.sessionStorage = {
        getItem: (k) => (session.has(k) ? session.get(k) : null),
        removeItem: (k) => session.delete(k)
    };
    const fetchMock = vi.fn(async () => ({ ok: response.ok, status: response.ok ? 200 : 401, json: async () => response.body }));
    env.sandbox.fetch = fetchMock;
    let scheduled = null;
    env.sandbox.setTimeout = (fn, ms) => { scheduled = { fn, ms }; return 1; };
    env.sandbox.window.location = { href: 'http://localhost:3002/index.html' };
    return { env, g, els, store, session, fetchMock, getScheduled: () => scheduled };
}

describe('注销账号 · confirmDeleteAccount', () => {
    it('输入非空密码时不比对本地不存在的 player.password，直接把密码交给 deleteAccount', () => {
        const { g, els } = setup({ password: 'same-as-login' });
        const calls = [];
        g.deleteAccount = (pwd) => { calls.push(pwd); };
        g.confirmDeleteAccount();
        expect(calls).toEqual(['same-as-login']);
        expect(els['delete-password-error'].classList.contains('hidden')).toBe(true);
        expect(els['delete-account-modal'].classList.contains('hidden')).toBe(true);
    });

    it('空密码只显示错误，不提交', () => {
        const { g, els } = setup({ password: '' });
        const spy = vi.fn();
        g.deleteAccount = spy;
        g.confirmDeleteAccount();
        expect(spy).not.toHaveBeenCalled();
        expect(els['delete-password-error'].classList.contains('hidden')).toBe(false);
    });

    it('源码里不再引用 persistentState.player.password', async () => {
        const { readFileSync } = await import('node:fs');
        const src = readFileSync(new URL('../../game.js', import.meta.url), 'utf8');
        expect(src).not.toMatch(/persistentState\.player\.password/);
    });
});

describe('注销账号 · _submitDeleteAccount（服务端校验）', () => {
    it('成功：提交密码到 /api/delete-account，清本地 token，延迟跳登录页', async () => {
        const { g, store, session, fetchMock, getScheduled } = setup();
        const log = vi.fn();
        g.addBattleLog = log;
        const ok = await g._submitDeleteAccount('same-as-login');
        expect(ok).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('/api/delete-account');
        expect(init.headers.Authorization).toBe('Bearer tok');
        expect(JSON.parse(init.body)).toEqual({ password: 'same-as-login' });
        expect(store.has('cultivationToken')).toBe(false);
        expect(store.has('cultivationUser')).toBe(false);
        expect(session.has('redirectCount')).toBe(false);
        expect(log).toHaveBeenCalledWith('账号注销成功！');
        expect(getScheduled().ms).toBe(2000);
    });

    it('服务端返回 Invalid password：提示密码错误并保留登录态', async () => {
        const { g, store, fetchMock } = setup({ response: { ok: false, body: { error: 'Invalid password' } } });
        const alert = vi.fn();
        g.showAlertModal = alert;
        g.addBattleLog = vi.fn();
        const ok = await g._submitDeleteAccount('wrong');
        expect(ok).toBe(false);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(alert).toHaveBeenCalledWith('注销失败', '密码错误', 'warning');
        expect(store.has('cultivationToken')).toBe(true);
    });
});
