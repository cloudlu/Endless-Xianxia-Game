import { describe, it, expect } from 'vitest';
import AuthPolicy from '../../src/core/AuthPolicy.js';

/**
 * 回归背景：第 1 轮安全加固把用户名下限收紧到 3 位，
 * 导致早期注册的 2 字中文老账号（亮亮 / 萌萌 / 贝贝）无法登录。
 * 本测试同时守护两件事：老账号必须能登录，路径穿越必须仍被拒绝。
 */
describe('AuthPolicy - 用户名规则', () => {
    it('2 字中文老账号必须通过（回归：亮亮/萌萌/贝贝登录失败）', () => {
        expect(AuthPolicy.isValidUsername('亮亮')).toBe(true);
        expect(AuthPolicy.isValidUsername('萌萌')).toBe(true);
        expect(AuthPolicy.isValidUsername('贝贝')).toBe(true);
    });

    it('常规用户名通过', () => {
        expect(AuthPolicy.isValidUsername('smoketest_p0')).toBe(true);
        expect(AuthPolicy.isValidUsername('abc')).toBe(true);
        expect(AuthPolicy.isValidUsername('Player_01')).toBe(true);
        expect(AuthPolicy.isValidUsername('a'.repeat(20))).toBe(true);
        expect(AuthPolicy.isValidUsername('修仙者123')).toBe(true);
    });

    it('过短 / 过长 / 空被拒绝', () => {
        expect(AuthPolicy.isValidUsername('亮')).toBe(false);
        expect(AuthPolicy.isValidUsername('a')).toBe(false);
        expect(AuthPolicy.isValidUsername('')).toBe(false);
        expect(AuthPolicy.isValidUsername('a'.repeat(21))).toBe(false);
        expect(AuthPolicy.isValidUsername(null)).toBe(false);
        expect(AuthPolicy.isValidUsername(undefined)).toBe(false);
        expect(AuthPolicy.isValidUsername(123)).toBe(false);
    });

    it('路径穿越与危险字符被拒绝（放宽下限不得削弱安全性）', () => {
        for (const bad of ['../x', '..', '.', 'a/b', 'a\\b', 'a.b', 'a b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', 'CON', 'a\u0000b', 'a\nb', 'ab\u202E']) {
            expect(AuthPolicy.isValidUsername(bad), `should reject ${JSON.stringify(bad)}`).toBe(false);
        }
    });

    it('只允许 Han / 字母 / 数字 / 下划线，其他 Unicode 类别被拒绝', () => {
        expect(AuthPolicy.isValidUsername('abé')).toBe(false);      // 拉丁扩展
        expect(AuthPolicy.isValidUsername('あいう')).toBe(false);    // 平假名
        expect(AuthPolicy.isValidUsername('ab한')).toBe(false);      // 谚文
        expect(AuthPolicy.isValidUsername('ab-')).toBe(false);       // 连字符
    });

    it('resolveUserFile：合法用户名映射到目录内，非法返回 null', () => {
        expect(AuthPolicy.resolveUserFile('users', '亮亮')).toBe('users/亮亮.json');
        expect(AuthPolicy.resolveUserFile('users/', '亮亮')).toBe('users/亮亮.json');
        expect(AuthPolicy.resolveUserFile('users', '../server')).toBeNull();
        expect(AuthPolicy.resolveUserFile('users', '..')).toBeNull();
        expect(AuthPolicy.resolveUserFile('users', '')).toBeNull();
    });
});

describe('AuthPolicy - 密码规则', () => {
    it('6–128 位通过，之外被拒绝', () => {
        expect(AuthPolicy.isValidPassword('123456')).toBe(true);
        expect(AuthPolicy.isValidPassword('a'.repeat(128))).toBe(true);
        expect(AuthPolicy.isValidPassword('12345')).toBe(false);
        expect(AuthPolicy.isValidPassword('a'.repeat(129))).toBe(false);
        expect(AuthPolicy.isValidPassword('')).toBe(false);
        expect(AuthPolicy.isValidPassword(null)).toBe(false);
    });
});
