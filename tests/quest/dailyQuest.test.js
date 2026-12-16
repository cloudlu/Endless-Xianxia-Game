/**
 * 每日任务抽取 —— 真实 dailyQuest.js（ESM 导入）
 *
 * 2026-12-16 发现：generateDailyQuests 用 `sort(() => Math.random() - 0.5)` 从 8 个模板里挑 3 个——有偏洗牌，
 * 排在前面的模板（daily_kill_normal / daily_kill_elite）出现频率偏高，玩家天天看到同样的前几个任务。
 * 修复：CombatEngine.shuffle（Fisher–Yates，走可注入随机源）。dailyQuest.js 之前零测试。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import DailyQuestSystem from '../../dailyQuest.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';

const TEMPLATES = ['daily_kill_normal', 'daily_kill_elite', 'daily_kill_boss', 'daily_dungeon_stone', 'daily_dungeon_herb', 'daily_dungeon_iron', 'daily_dungeon_exp', 'daily_visit_map']
    .map(id => ({ id, type: id.includes('kill') ? 'kill' : id.includes('dungeon') ? 'dungeon' : 'visit', descTemplate: `{target} ${id}` }));

function mkGame({ questsPerDay = 3 } = {}) {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const game = {
        metadata: {
            dailyQuestConfig: { templates: TEMPLATES, questsPerDay, baseValues: { kill: 10, boss: 1, collect: 5, dungeon: 1, visit: 1 } },
            questTemplateConfig: { stageMultiplier: [1, 1.5, 2], realmMultiplier: [1, 1.2, 1.5] },
        },
        persistentState: { player: { realm: { currentRealm: 0, currentStage: 1 } }, dailyQuests: { activityPoints: 0, streak: 0, totalCompleted: 0 } },
        saveGameState: vi.fn(),
        getAvailableMaps: () => [],
    };
    const dq = new DailyQuestSystem(game);
    return { game, dq, warn, log };
}

beforeEach(() => { globalThis.CombatEngine = CombatEngine; CombatEngine.resetRng(); });
afterEach(() => { CombatEngine.resetRng(); vi.restoreAllMocks(); });

function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

describe('generateDailyQuests：模板抽取', () => {
    it('每天取 questsPerDay 个、不重复、都是模板里的', () => {
        const { game, dq } = mkGame();
        CombatEngine.rng = mulberry(3);
        dq.generateDailyQuests();
        const ids = game.persistentState.dailyQuests.quests.map(q => q.id);
        expect(ids).toHaveLength(3);
        expect(new Set(ids).size).toBe(3);
        for (const id of ids) expect(TEMPLATES.some(t => t.id === id.replace(/^dq_/, ''))).toBe(true);
    });

    it('每个模板入选频率均匀（±2%）：8 选 3，期望各 37.5%', () => {
        const { game, dq } = mkGame();
        CombatEngine.rng = mulberry(20261216);
        const N = 6000, count = Object.fromEntries(TEMPLATES.map(t => [t.id, 0]));
        for (let i = 0; i < N; i++) {
            dq.generateDailyQuests();
            for (const q of game.persistentState.dailyQuests.quests) {
                const id = (q.id).replace(/^dq_/, '');
                if (count[id] !== undefined) count[id]++;
            }
        }
        const expected = N * 3 / 8;
        for (const [id, c] of Object.entries(count)) {
            expect(Math.abs(c - expected) / expected, `${id} 入选率 ${(c / N).toFixed(3)}`).toBeLessThan(0.02);
        }
    });

    it('走 CombatEngine.rand()：同种子两天结果一致；Math.random 调用 0 次', () => {
        const { game, dq } = mkGame();
        const spy = vi.spyOn(Math, 'random');
        CombatEngine.rng = mulberry(42);
        dq.generateDailyQuests();
        const a = game.persistentState.dailyQuests.quests.map(q => q.id);
        CombatEngine.rng = mulberry(42);
        dq.generateDailyQuests();
        const b = game.persistentState.dailyQuests.quests.map(q => q.id);
        expect(a).toEqual(b);
        expect(spy).not.toHaveBeenCalled();
    });

    it('源码里不再有 sort(() => Math.random() - 0.5)', () => {
        const src = readFileSync(new URL('../../dailyQuest.js', import.meta.url), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
        expect(src).not.toMatch(/sort\(\s*\(\s*\)\s*=>\s*Math\.random\(\)\s*-\s*0\.5/);
    });
});
