/**
 * MockFactory.js —— 测试工具自测：只验证 MockFactory 造出来的数据形状和覆盖语义
 * 命名规则：测试文件与被测文件同名（docs/开发流程.md §9）。原文件名 example.test.js（模板示例），2026-12-16 改名。
 *
 * 这里不测任何游戏逻辑（以前测的是 mock 自带的 takeDamage / updateHealthBars，2026-12-16 已删——
 * mock 不应该内置被测逻辑，见 MockFactory.js 顶部说明）。游戏逻辑的真实测试在各子目录。
 */

import { describe, test, expect } from 'vitest';
import {
  createTestPlayer,
  createTestEnemy,
  createTestSkill,
  createTestEquipment,
  createTestDungeon
} from './MockFactory.js';

describe('MockFactory', () => {
  test('Vitest 应该正常运行', () => {
    expect(1 + 1).toBe(2);
  });

  test('createTestPlayer：默认值 + 覆盖', () => {
    const player = createTestPlayer();
    expect(player.name).toBe('测试玩家');
    expect(player.hp).toBe(1000);
    const custom = createTestPlayer({ name: '自定义玩家', level: 20 });
    expect(custom.name).toBe('自定义玩家');
    expect(custom.level).toBe(20);
    expect(custom.maxHp).toBe(1000);            // 未覆盖的保留默认
  });

  test('createTestEnemy：是纯数据，没有任何方法（防止再把逻辑编进 mock）', () => {
    const enemy = createTestEnemy({ hp: 100 });
    expect(enemy.hp).toBe(100);
    expect(enemy.maxHp).toBe(500);
    const methods = Object.values(enemy).filter(v => typeof v === 'function');
    expect(methods).toEqual([]);
  });

  test('createTestPlayer：同样是纯数据', () => {
    const player = createTestPlayer();
    expect(Object.values(player).filter(v => typeof v === 'function')).toEqual([]);
  });

  test('createTestSkill / createTestEquipment', () => {
    expect(createTestSkill().multiplier).toBe(1.5);
    expect(createTestSkill({ multiplier: 2.0 }).multiplier).toBe(2.0);
    expect(createTestEquipment().stats.attack).toBe(50);
  });

  test('createTestDungeon：两个敌人 + 奖励', () => {
    const d = createTestDungeon();
    expect(d.enemies).toHaveLength(2);
    expect(d.rewards.exp).toBe(1000);
  });

  test('每次调用返回新对象（不共享引用）', () => {
    const a = createTestEnemy(), b = createTestEnemy();
    a.hp = 1;
    expect(b.hp).toBe(500);
  });
});
