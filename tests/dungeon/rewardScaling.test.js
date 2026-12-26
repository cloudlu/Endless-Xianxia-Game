/**
 * 第三批 TDD：副本奖励总等级缩放 ×(1 + 总等级/50) + 难度等级约束
 *
 * 背景（设计稿 §一 第三批 / §6）：炼气真空期——D 副本产出 = 固定表值 × realmBonus（写死 6 境界），
 * 境界内后期每分钟产出不变，而升级成本随经验曲线指数 1.40 递增 → 真空期缺产出增长感。
 * 方案：calculateReward 乘 levelScale = 1 + totalLevel/50（T370 ≈ ×8.4）；
 *       同时补难度等级上限（metadata 配 levelCapTotal）：easy/medium 是武者期调的档，
 *       高境界里 hard 恒压它们（难度间 10 倍差 > 缩放），但放着不动就是白送额外产出 + 界面噪声
 *       → easy 锁 T≤50、medium 锁 T≤200、hard 不锁（上限字段缺省 = 不封顶，零迁移）。
 *
 * 手法：vm 加载真实 dungeon.js（同 tests/dungeon/dungeon.test.js 的 loadDungeon 模式），
 *       只在边界打桩（Audio / calculateTotalLevel / realm）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import gameMetadata from '../../game-metadata.js';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const DUNGEON_SRC = readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');

function loadDungeon() {
    const { Game, sandbox } = loadRealGame({ files: ['map.js', 'combatlogic.js'] });
    sandbox.window = sandbox;
    sandbox.Audio = class { constructor(src) { this.src = src; } play() { return Promise.resolve(); } pause() {} };
    vm.runInContext(DUNGEON_SRC + '\nthis.DungeonSystem = DungeonSystem;', sandbox, { filename: 'dungeon.js' });
    return { Game, DungeonSystem: vm.runInContext('DungeonSystem', sandbox), sandbox };
}

/** 真实 game 基座 + 最小状态；calculateTotalLevel / realm 打桩为可控值 */
function mkGame(Game, { realm = 1, stage = 2, totalLevel = 370 } = {}) {
    const g = createGameInstance(Game);
    g.metadata = gameMetadata;
    g.persistentState = {
        player: { realm: { currentRealm: realm, currentStage: stage } },
        vip: { level: 0 },
    };
    g.calculateTotalLevel = vi.fn(() => totalLevel);
    return g;
}

describe('副本奖励总等级缩放 ×(1 + 总等级/50)（第三批 D 缩放）', () => {
    let env, g, d;
    beforeEach(() => {
        env = loadDungeon();
        g = mkGame(env.Game, { realm: 1, stage: 2, totalLevel: 370 });
        d = new env.DungeonSystem(g);
    });

    it('calculateReward：T370 → 缩放 ×8.4（1 + 370/50），hard 灵石 10000×1.5×8.4=126000', () => {
        const r = d.calculateReward('spirit_stone_mine', 'hard');
        expect(r.spirit_stones).toBe(126000);
        expect(r.exp).toBe(189000);
    });

    it('T=0 兜底 → 缩放 ×1，与旧行为一致（15000×1.5=22500）', () => {
        g.calculateTotalLevel = vi.fn(() => 0);
        const r = d.calculateReward('spirit_stone_mine', 'hard');
        expect(r.spirit_stones).toBe(15000);
        expect(r.exp).toBe(22500);
    });

    it('缩放是乘在 realmBonus 之后（ realmBonus 与 VIP 都生效）', () => {
        g.persistentState.vip.level = 4;   // VIP4 → +20%
        const r = d.calculateReward('spirit_stone_mine', 'hard');
        // 10000 × 1.5 × 1.2 × 8.4 = 151200
        expect(r.spirit_stones).toBe(151200);
    });

    it('getRealmBonus：化神(5)=10.0；境界 6 外推=20.0（延续 5→10 的 ×2 加速趋势，不再 || 1.0 塌回武者档，§10.7 收编）', () => {
        g.persistentState.player.realm.currentRealm = 5;
        expect(d.getRealmBonus()).toBe(10.0);
        g.persistentState.player.realm.currentRealm = 6;
        expect(d.getRealmBonus()).toBe(20.0);
    });

    it('难度等级约束：easy 锁 T≤50 / medium 锁 T≤200 / hard 不锁——超限拒绝并提示', () => {
        g.showNotification = vi.fn();
        g.calculateTotalLevel = vi.fn(() => 370);
        expect(d.checkLevelRequirement('spirit_stone_mine', 'easy')).toBe(false);
        expect(d.checkLevelRequirement('spirit_stone_mine', 'medium')).toBe(false);
        expect(d.checkLevelRequirement('spirit_stone_mine', 'hard')).toBe(true);
        g.calculateTotalLevel = vi.fn(() => 50);
        expect(d.checkLevelRequirement('spirit_stone_mine', 'easy')).toBe(true);
        g.calculateTotalLevel = vi.fn(() => 200);
        expect(d.checkLevelRequirement('spirit_stone_mine', 'medium')).toBe(true);
        expect(g.showNotification).toHaveBeenCalledWith(expect.stringContaining('难度上限'), 'error');
    });

    it('enterDungeon 走难度约束：超限难度拒绝且不生成队列不消耗次数（真实入口守卫）', () => {
        g.calculateTotalLevel = vi.fn(() => 370);
        g.showNotification = vi.fn();
        d.consumeAttempt = vi.fn();
        g.saveMapState = vi.fn();
        g.backupPlayerState = vi.fn();
        g.startNextBattle = vi.fn();
        d.startNextBattle = vi.fn();
        d.playDungeonMusic = vi.fn();
        d.enterDungeon('spirit_stone_mine', 'easy');
        expect(d.enemyQueue).toEqual([]);
        expect(d.currentDungeon).toBeNull();
        expect(d.consumeAttempt).not.toHaveBeenCalled();
        expect(g.showNotification).toHaveBeenCalledWith(expect.stringContaining('难度上限'), 'error');
    });
});
