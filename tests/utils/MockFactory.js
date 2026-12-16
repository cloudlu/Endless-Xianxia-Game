/**
 * Mock 工厂 - 创建测试用的**纯数据**对象
 *
 * 2026-12-16 之前这里给 player / enemy 内置了 takeDamage / updateHealthBars / removeDefenseEffect 等方法——
 * 于是 tests/regression 里出现了四个「回归测试」直接在 mock 上演示"正确逻辑"再断言自己
 * （equipmentUnequip / equipmentStatsUpdate / enemyHealthBar / shieldEffect），源码坏了照样绿。
 * 其中 shieldEffect 断言的 removeDefenseEffect 保留护盾，和 battle2d.js 的真实行为（一并移除）正好相反。
 *
 * 现在只造数据。要测行为就加载真实源码：根目录脚本用 tests/utils/loadRealGame.js（vm 沙箱），
 * src/ 下的 ES module 直接 import；真实 enemy 没有 takeDamage / healthBar 这些东西，别在 mock 里编。
 */

/**
 * 创建测试玩家（数据形状参考 game.js persistentState.player）
 */
export function createTestPlayer(overrides = {}) {
  return {
    name: '测试玩家',
    level: 10,
    hp: 1000,
    maxHp: 1000,
    mp: 500,
    maxMp: 500,
    attack: 100,
    defense: 50,
    speed: 100,
    critRate: 0.1,
    critDamage: 1.5,
    shieldValue: 0,
    defenseActive: false,
    ...overrides
  };
}

/**
 * 创建测试敌人（数据形状参考 game-metadata.js enemyTypes 的实例 + 运行时 hp / maxHp）
 */
export function createTestEnemy(overrides = {}) {
  return {
    name: '测试敌人',
    type: 'monster',
    level: 10,
    hp: 500,
    maxHp: 500,
    attack: 80,
    defense: 30,
    speed: 80,
    ...overrides
  };
}

/**
 * 创建测试技能
 */
export function createTestSkill(overrides = {}) {
  return {
    id: 'test_skill',
    name: '测试技能',
    type: 'attack',
    multiplier: 1.5,
    cost: 50,
    cooldown: 0,
    element: 'neutral',
    ...overrides
  };
}

/**
 * 创建测试装备
 */
export function createTestEquipment(overrides = {}) {
  return {
    id: 'test_equipment',
    name: '测试装备',
    type: 'weapon',
    quality: 'rare',
    level: 10,
    set: null,
    stats: {
      attack: 50,
      defense: 20
    },
    ...overrides
  };
}

/**
 * 创建测试副本
 */
export function createTestDungeon(overrides = {}) {
  return {
    id: 'test_dungeon',
    name: '测试副本',
    difficulty: 'easy',
    enemies: [
      createTestEnemy({ name: '敌人1' }),
      createTestEnemy({ name: '敌人2' })
    ],
    rewards: {
      exp: 1000,
      gold: 500
    },
    ...overrides
  };
}

/**
 * 等待指定毫秒数（用于测试异步操作）
 */
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 断言辅助函数 - 检查数值是否在范围内
 */
export function assertInRange(value, min, max, message = '') {
  if (value < min || value > max) {
    throw new Error(
      `${message} 期望值在 ${min} 到 ${max} 之间，但得到 ${value}`
    );
  }
}

/**
 * 断言辅助函数 - 检查对象是否有指定属性
 */
export function assertHasProperties(obj, properties) {
  for (const prop of properties) {
    if (!(prop in obj)) {
      throw new Error(`对象缺少属性: ${prop}`);
    }
  }
}
