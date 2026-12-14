/**
 * 回归：副本战斗不能把 2D 卷轴地图壳（qmap）当成 Babylon 战斗场景复用
 *
 * Bug：dungeon.js startNextBattle 用 battle3D.isSceneReady 判断"战斗场景已建好"，复用 replaceEnemyInBattle。
 * qmap 的地图壳也有 isSceneReady=true，于是进副本时直接拿地图壳去建 Babylon 网格：
 *   Uncaught TypeError: this._scene.getUniqueId is not a function
 * 第一次进副本没事（壳还没 ready），之后每次都崩 —— 所以表现为"偶次"。
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import vm from 'node:vm';

function loadDungeon() {
    const src = fs.readFileSync(new URL('../../dungeon.js', import.meta.url), 'utf8');
    const ctx = { console, Math, JSON, Date, Array, Object, setTimeout, Audio: class { play() {} }, document: { getElementById: () => ({ classList: { add() {}, remove() {} } }) }, BATTLE_SCENES: { LAVA_HELL: 'lava', LAKE_SIDE: 'lake', IMMORTAL_PEAK: 'peak' } };
    vm.createContext(ctx);
    // dungeon.js 是纯浏览器脚本（class 声明不挂到全局），追加一行导出
    vm.runInContext(src + '\nthis.DungeonSystem = DungeonSystem;', ctx, { filename: 'dungeon.js' });
    return ctx.DungeonSystem;
}

describe('副本 · 战斗场景选择（qmap 共存）', () => {
    const DungeonSystem = loadDungeon();
    const makeGame = (battle3D) => ({
        battle3D,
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

    it('battle3D 是 qmap 地图壳（_qmap + isSceneReady）时：必须 createBattleScene，不能 replaceEnemyInBattle', () => {
        const game = makeGame({ _qmap: true, isSceneReady: true, scene: { pick() {}, remove() {} }, engine: {} });
        makeDungeon(game).startNextBattle();
        expect(game.createBattleScene).toHaveBeenCalledTimes(1);
        expect(game.replaceEnemyInBattle).not.toHaveBeenCalled();
    });

    it('battle3D 是 Babylon 战斗场景（无 _qmap，isSceneReady）：复用 replaceEnemyInBattle', () => {
        const game = makeGame({ isSceneReady: true, scene: {}, engine: {} });
        makeDungeon(game).startNextBattle();
        expect(game.replaceEnemyInBattle).toHaveBeenCalledTimes(1);
        expect(game.createBattleScene).not.toHaveBeenCalled();
    });

    it('没有 battle3D / 未 ready：createBattleScene', () => {
        for (const b3d of [undefined, null, { isSceneReady: false }]) {
            const game = makeGame(b3d);
            makeDungeon(game).startNextBattle();
            expect(game.createBattleScene).toHaveBeenCalledTimes(1);
            expect(game.replaceEnemyInBattle).not.toHaveBeenCalled();
        }
    });
});
