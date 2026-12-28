/**
 * AutoBattlePolicy —— 自动战斗纯决策（无状态 / 无计时器 / 无 DOM）
 *
 * 契约：
 *   - 敌人颜色：Boss → purple，精英 → yellow，普通按战力比 <0.7 green / <1.3 yellow / 否则 red
 *   - 出手条件：enabled && inBattle && energy >= 10 && enemyColor ∈ targetColors
 *   - Boss（purple）不在三色选项中 → 默认不会被自动攻击（与原 game.js 行为一致）
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { AutoBattlePolicy } from '../../src/combat/AutoBattlePolicy.js';
import { EnemyThreatTiers } from '../../src/combat/EnemyThreatTiers.js';

// §11.1D：Policy 惰性从 window/globalThis 取 EnemyThreatTiers（浏览器由 <script> 注入 window）——
// Vitest 里挂 globalThis 模拟同一语义
beforeAll(() => { globalThis.EnemyThreatTiers = EnemyThreatTiers; });

const defaultSettings = () => ({ enabled: true, targetColors: ['green', 'yellow', 'red'] });
// playerPower = 20*2 + 10*1.5 + 100*0.1 = 65
const playerStats = { attack: 20, defense: 10, maxHp: 100 };
const decide = (overrides = {}) => AutoBattlePolicy.decide({
    inBattle: true,
    enemy: { attack: 5, defense: 0, maxHp: 0, isBoss: false, isElite: false },
    playerStats,
    energy: 50,
    settings: defaultSettings(),
    ...overrides
});

describe('AutoBattlePolicy.computeEnemyColor', () => {
    it('Boss → purple（优先于精英 / 战力比）', () => {
        expect(AutoBattlePolicy.computeEnemyColor({ isBoss: true, isElite: true, attack: 1 }, playerStats)).toBe('purple');
    });

    it('精英 → yellow', () => {
        expect(AutoBattlePolicy.computeEnemyColor({ isElite: true, attack: 999 }, playerStats)).toBe('yellow');
    });

    it('普通敌人按战力比：< 0.7 green / < 1.3 yellow / 否则 red', () => {
        // enemyPower = attack*2
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 22.5 }, playerStats)).toBe('green');  // ratio ≈ 0.692
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 23 }, playerStats)).toBe('yellow');   // ratio ≈ 0.708
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 42 }, playerStats)).toBe('yellow');   // ratio ≈ 1.292
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 43 }, playerStats)).toBe('red');      // ratio ≈ 1.323
    });

    it('玩家战力为 0 / 非法 / 敌人缺失 → 兜底 red', () => {
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 1 }, { attack: 0, defense: 0, maxHp: 0 })).toBe('red');
        expect(AutoBattlePolicy.computeEnemyColor(null, playerStats)).toBe('red');
        expect(AutoBattlePolicy.computeEnemyColor({ attack: 'bad' }, playerStats)).toBe('green');
    });
});

describe('AutoBattlePolicy.decide', () => {
    it('满足全部条件 → shouldAttack=true 且返回命中颜色', () => {
        const r = decide();
        // 2026-12-28 契约更新：decide 成功路径新增 action 字段（'attack'|'skill'，向后兼容扩展，
        // 「智能技能选择 AI」——颜色匹配后技能档位优先、普攻兜底）。toEqual 严格断言跟着收下
        // 这个字段；三旧字段语义不变，见 AutoBattleSkillAI.test.js
        expect(r).toEqual({ shouldAttack: true, enemyColor: 'green', reason: 'target-matched', action: 'attack' });
    });

    it('开关关闭 → disabled，不出手', () => {
        const r = decide({ settings: { enabled: false, targetColors: ['green', 'yellow', 'red'] } });
        expect(r.shouldAttack).toBe(false);
        expect(r.reason).toBe('disabled');
    });

    it('不在战斗中 → not-in-battle（战斗外开启、进入战斗后才生效）', () => {
        const r = decide({ inBattle: false });
        expect(r.shouldAttack).toBe(false);
        expect(r.reason).toBe('not-in-battle');
    });

    it('灵力门槛：10 可出手，9 不出手', () => {
        expect(decide({ energy: 10 }).shouldAttack).toBe(true);
        const r = decide({ energy: 9 });
        expect(r.shouldAttack).toBe(false);
        expect(r.reason).toBe('insufficient-energy');
    });

    it('目标颜色不包含敌人颜色时不出手，并返回实际颜色', () => {
        const r = decide({ settings: { enabled: true, targetColors: ['green'] }, enemy: { attack: 43 } });
        expect(r).toEqual({ shouldAttack: false, enemyColor: 'red', reason: 'color-not-targeted' });
    });

    it('Boss（purple）不在弹窗三色选项中 → 不会被自动攻击', () => {
        const r = decide({ enemy: { isBoss: true } });
        expect(r).toEqual({ shouldAttack: false, enemyColor: 'purple', reason: 'color-not-targeted' });
    });

    it('targetColors 缺失 / 非数组时不抛错，按空列表处理', () => {
        expect(decide({ settings: { enabled: true } }).shouldAttack).toBe(false);
        expect(decide({ settings: { enabled: true, targetColors: null } }).shouldAttack).toBe(false);
    });

    it('勾选 Boss（targetColors 含 purple）→ 自动攻击 Boss', () => {
        const r = decide({
            settings: { enabled: true, targetColors: ['green', 'yellow', 'red', 'purple'] },
            enemy: { isBoss: true }
        });
        expect(r).toEqual({ shouldAttack: true, enemyColor: 'purple', reason: 'target-matched', action: 'attack' });
    });

    // 2026-12-20 玩家 report：开自动战斗后敌人倒地了还继续攻击。
    // 根因：enemyDefeated → closeBattleModal 有 2 秒延迟，这期间 inBattle 还是 true，tick 继续出手
    it('敌人已倒地（等关窗的 2 秒窗口）→ enemy-defeated，不出手；优先级在灵力 / 颜色之前', () => {
        expect(decide({ enemyDefeated: true })).toEqual({ shouldAttack: false, enemyColor: null, reason: 'enemy-defeated' });
        expect(decide({ enemyDefeated: true, energy: 9 }).reason).toBe('enemy-defeated');
        // 开关关闭仍报 disabled（开关优先）
        expect(decide({ enemyDefeated: true, settings: { enabled: false, targetColors: ['green'] } }).reason).toBe('disabled');
        // 没传 / false → 正常决策（老调用方兼容）
        expect(decide({}).shouldAttack).toBe(true);
        expect(decide({ enemyDefeated: false }).shouldAttack).toBe(true);
    });
});

describe('AutoBattlePolicy.decideHunt（地图自动寻怪 / 跨章）', () => {
    const hunt = (overrides = {}) => AutoBattlePolicy.decideHunt({
        monsters: [],
        playerPos: { x: 0, z: 0 },
        playerStats,
        energy: 50,
        settings: defaultSettings(),
        canAdvanceChapter: false,
        ...overrides
    });
    const wolf = (x, z, over = {}) => ({ name: '狼', attack: 5, defense: 0, maxHp: 0, position: { x, z }, ...over });
    const boss = (x, z) => ({ name: '麒麟', isBoss: true, attack: 999, position: { x, z } });

    it('开关关闭 / 灵力不足 / 不在 map 场景 → idle 且不动', () => {
        expect(hunt({ settings: { enabled: false, targetColors: ['green'] }, monsters: [wolf(1, 0)] }))
            .toMatchObject({ action: 'idle', reason: 'disabled', target: null });
        expect(hunt({ energy: 9, monsters: [wolf(1, 0)] }))
            .toMatchObject({ action: 'idle', reason: 'insufficient-energy', target: null });
        expect(hunt({ playerPos: null, monsters: [wolf(1, 0)] }))
            .toMatchObject({ action: 'idle', reason: 'no-map', target: null });
        expect(hunt({ energy: 10, monsters: [wolf(1, 0)] }).action).toBe('hunt');
    });

    it('选颜色在 targetColors 内的最近活怪；跳过已死 / 坐标非法 / 颜色不符的怪', () => {
        const nearRed = wolf(2, 0, { attack: 100 });                 // red，不在默认目标
        const farGreen = wolf(20, 0);
        const midYellowElite = { name: '精英', isElite: true, attack: 1, position: { x: 10, z: 0 } };
        const dead = wolf(1, 0, { hp: 0 });
        const invalid = wolf(NaN, 0);
        const r = hunt({
            monsters: [nearRed, dead, invalid, midYellowElite, farGreen],
            settings: { enabled: true, targetColors: ['green', 'yellow'] }   // red 不在目标里
        });
        expect(r.action).toBe('hunt');
        expect(r.target).toBe(midYellowElite);
        expect(r.enemyColor).toBe('yellow');
        expect(r.reason).toBe('target-found');
    });

    it('Boss（purple）默认不寻；勾选 purple 后会被寻怪选中，即使距离更远', () => {
        const small = wolf(1, 0);
        const king = boss(50, 0);
        expect(hunt({ monsters: [small, king] }).target).toBe(small);
        const r = hunt({
            monsters: [king],
            settings: { enabled: true, targetColors: ['purple'] }
        });
        expect(r.action).toBe('hunt');
        expect(r.target).toBe(king);
        expect(r.enemyColor).toBe('purple');
    });

    it('没有可打目标：还有下一章 → advance；已是最后一章 / 单章 → idle no-target', () => {
        const untargetedBoss = boss(1, 0);   // purple 默认不在三色目标里
        expect(hunt({ monsters: [untargetedBoss], canAdvanceChapter: true }))
            .toEqual({ action: 'advance', reason: 'no-target-advance', target: null, enemyColor: null });
        expect(hunt({ monsters: [untargetedBoss], canAdvanceChapter: false }))
            .toEqual({ action: 'idle', reason: 'no-target', target: null, enemyColor: null });
        expect(hunt({ monsters: [], canAdvanceChapter: true }).action).toBe('advance');
    });

    // ==================== §11.1D 等级压制上限（2026-12-23）====================
    describe('§11.1D 等级上限（maxLevelRatio，属性倍率制）', () => {
        // 线性期标准面板：multiplier = 怪级/玩家级
        const linearAtk = T => Math.round(T * 2.9);
        const cappedHunt = (overrides = {}) => hunt({
            playerLevel: 86,
            stdAtkFn: linearAtk,
            ...overrides
        });

        it('danger/skull（>1.5×）的怪被跳过：选剩下的；全是超标怪 → advance/idle', () => {
            const far = wolf(30, 0);                       // Lv186 = 2.16× → skull，最近但超标
            far.level = 186;
            const ok = wolf(40, 0);                        // Lv96 = 1.12× → equal，更远但可打
            ok.level = 96;
            const r = cappedHunt({ monsters: [far, ok] });
            expect(r.action).toBe('hunt');
            expect(r.target).toBe(ok);                     // 超标的近怪被跳过
            // 只剩超标怪：还有下一章 → advance（不送死，继续推进）
            expect(cappedHunt({ monsters: [far], canAdvanceChapter: true }).action).toBe('advance');
            expect(cappedHunt({ monsters: [far], canAdvanceChapter: false }).action).toBe('idle');
        });

        it('maxLevelRatio 0 = 关闭上限（核心玩家自由）；warning 档（1.2~1.5×）不受影响', () => {
            const danger = wolf(1, 0, { level: 160 });     // 1.86× → danger
            // 关闭：照样选它
            expect(cappedHunt({ monsters: [danger], settings: { enabled: true, targetColors: ['green', 'yellow', 'red'], maxLevelRatio: 0 } }).target).toBe(danger);
            // 开启：warning（Lv100 = 1.16×? 不，1.16 是 equal；用 Lv110 = 1.28× → warning）不被跳过
            const warn = wolf(1, 0, { level: 110 });
            expect(cappedHunt({ monsters: [warn] }).target).toBe(warn);
        });

        it('老档没有 maxLevelRatio（undefined）→ 按 1.5 启用；缺 playerLevel / 模块未挂载 → 不启用（老调用方兼容）', () => {
            const danger = wolf(1, 0, { level: 160 });
            expect(cappedHunt({ monsters: [danger] }).action).toBe('idle');   // undefined → 默认 1.5 生效
            // 没有 playerLevel：过滤不启用，怪照选
            expect(hunt({ monsters: [danger] }).target).toBe(danger);
        });
    });
});
