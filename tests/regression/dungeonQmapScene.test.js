/**
 * 回归：副本战斗不能把 2D 卷轴地图壳（qmap）当成战斗场景复用
 *
 * 历史 Bug：dungeon.js startNextBattle 用 battle3D.isSceneReady 判断"战斗场景已建好"，复用 replaceEnemyInBattle。
 * qmap 的地图壳也有 isSceneReady=true，于是进副本时直接拿地图壳去建网格：
 *   Uncaught TypeError: this._scene.getUniqueId is not a function
 * 第一次进副本没事（壳还没 ready），之后每次都崩 —— 所以表现为"偶次"。
 *
 * 2026-12：battle3D 拆成 this.mapScene（地图壳）/ this.battleScene（战斗壳）两个属性，
 * dungeon.js 不再需要用 _qmap 标志排除地图壳 —— 契约不变：只要 mapScene 存在而 battleScene 没有，就必须 createBattleScene。
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

function loadDungeon() {
    const src = fs.readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');
    // 不给 BATTLE_SCENES：3D 时代的场景枚举已随 models.js 删除，dungeon.js 若再引用会在这里 ReferenceError
    const ctx = { console, Math, JSON, Date, Array, Object, setTimeout, Audio: class { play() {} }, document: { getElementById: () => ({ classList: { add() {}, remove() {} } }) } };
    vm.createContext(ctx);
    // dungeon.js 是纯浏览器脚本（class 声明不挂到全局），追加一行导出
    vm.runInContext(src + '\nthis.DungeonSystem = DungeonSystem;', ctx, { filename: 'dungeon.js' });
    return ctx.DungeonSystem;
}

describe('副本 · 战斗场景选择（mapScene / battleScene 分离）', () => {
    const DungeonSystem = loadDungeon();
    const makeGame = ({ mapScene, battleScene }) => ({
        mapScene, battleScene,
        metadata: { resourceDungeons: { spirit_stone_mine: { name: '矿洞' } } },
        transientState: { battle: {} },
        showNotification: vi.fn(),
        replaceEnemyInBattle: vi.fn(),
        createBattleScene: vi.fn(),
    });
    const makeDungeon = (game) => {
        const d = new DungeonSystem(game);
        d.enemyQueue = [{ name: 'A' }, { name: 'B' }];
        d.currentEnemyIndex = 0;
        d.currentDungeon = 'spirit_stone_mine';
        d.currentDifficulty = 'normal';
        return d;
    };

    it('只有地图壳 mapScene（isSceneReady=true）、没有战斗壳：必须 createBattleScene，不能 replaceEnemyInBattle', () => {
        const game = makeGame({ mapScene: { isSceneReady: true, scene: { pick() {}, remove() {} }, engine: {}, PLAYER_BOUNDARY: 117 }, battleScene: null });
        makeDungeon(game).startNextBattle();
        expect(game.createBattleScene).toHaveBeenCalledTimes(1);
        expect(game.replaceEnemyInBattle).not.toHaveBeenCalled();
    });

    it('战斗壳 battleScene 已 ready：复用 replaceEnemyInBattle', () => {
        const game = makeGame({ mapScene: null, battleScene: { isSceneReady: true, scene: {}, engine: {}, _b2d: true } });
        makeDungeon(game).startNextBattle();
        expect(game.replaceEnemyInBattle).toHaveBeenCalledTimes(1);
        expect(game.createBattleScene).not.toHaveBeenCalled();
    });

    it('两个壳都没有 / 战斗壳未 ready：createBattleScene', () => {
        for (const battleScene of [undefined, null, { isSceneReady: false }]) {
            const game = makeGame({ mapScene: null, battleScene });
            makeDungeon(game).startNextBattle();
            expect(game.createBattleScene).toHaveBeenCalledTimes(1);
            expect(game.replaceEnemyInBattle).not.toHaveBeenCalled();
        }
    });

    it('dungeon.js 不再读 battle3D（拆分后两个属性就是两种壳）', () => {
        const src = fs.readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');
        expect(/\bbattle3D\b/.test(src.replace(/\/\/.*$/gm, ''))).toBe(false);
        expect(src).toMatch(/this\.game\.battleScene/);
    });
});
