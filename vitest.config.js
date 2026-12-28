import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 测试文件匹配模式
    include: ['tests/**/*.test.js'],
    // 排除的文件
    exclude: ['node_modules', 'dist'],
    // 全局变量
    globals: true,
    // 每个测试后自动还原 vi.spyOn / mock，避免跨用例泄漏（CombatEngine.rng 等）
    restoreMocks: true,
    // 环境
    environment: 'node',
    // 覆盖率配置（2026-12-28 收口：只统计 src/** 产品代码；浏览器脚本
    // （combatlogic.js / game.js / qmap.js / battle2d.js 等根目录 UMD）走
    // loadRealGame 的 vm 文本加载，V8 coverage 看不见，进不了报告也定不了阈值）
    coverage: {
      reporter: ['text', 'json', 'html'],
      include: ['src/**'],
      exclude: [
        'node_modules/',
        'tests/',
        '**/*.test.js',
        '**/*.spec.js',
        'coverage/',
        'src/**/*-Deprecated.js',
        // —— 以下文件 0% 是 V8 coverage 工具盲区，不是测试缺口（逐一核实过，2026-12-28）——
        // 它们都是「经典脚本挂 window」风格，测试用 vm 沙箱加载真实源码、真实断言
        // （loadRealGame / 各测试文件自带的 vm loader），V8 coverage 看不见 vm 内的执行。
        // 例：AutoBattleController.test.js / SkillFx.test.js / EnemyScaling.test.js / MapBgm.test.js
        // 都存在且全绿，只是工具看不见。若下列文件将来改成 ESM 导出，可移出豁免。
        'src/combat/AutoBattleController.js',
        'src/combat/SkillFx.js',
        'src/combat/EnemyScaling.js',
        'src/combat/CombatContext.js',      // 纯 JSDoc typedef，零运行时代码
        'src/audio/MapBgm.js',
      ],
      // 覆盖率目标：全局底线（防新代码裸奔）+ 战斗系统分档 80（TODO 测试节目标）
      thresholds: {
        statements: 60,
        branches: 50,
        functions: 60,
        lines: 60,
        // 分档：glob → 各自独立阈值（比全局严）
        '**/src/combat/**': { statements: 80, branches: 65, functions: 80, lines: 80 },
      }
    },
    // 并行测试
    threads: true,
    // 超时时间
    testTimeout: 10000,
    // 监听模式
    watch: false
  }
});
