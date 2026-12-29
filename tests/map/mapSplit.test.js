/**
 * map 拆分契约（2026-12-29，TODO L116）：map.js 1790 行按职责拆 4 文件，行为零变化。
 *
 * 锁四件事：
 *   1. 加载顺序契约：index.html / loadRealGame 的文件序列里 4 文件齐全、map.js 最先
 *   2. 分工契约：常量与方法归属——出生点 / 布点在 map-spawn，小地图绘制在 map-minimap，
 *      移动 / 寻路 / 碰撞在 map-nav，场景生命周期与敌人信息卡留在 map.js；
 *      常量各只有一份定义（无共享命名空间：跨文件只走原型方法，模块常量不跨文件）
 *   3. 旧单体不再拥有搬走的方法（防两份实现）
 *   4. 真实行为：loadRealGame 载 4 文件跑真实 generateMiniMap → createEnemy → findPath →
 *      checkCollision → getValidPosition 全链路，锁布点几何不变（三段各 8 只、BOSS 只在右段）
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = ['map.js', 'map-spawn.js', 'map-minimap.js', 'map-nav.js'];
const read = (f) => readFileSync(path.join(ROOT, f), 'utf8');

describe('map 拆分（2026-12-29 TODO L116）：map.js → 场景生命周期 + spawn/minimap/nav 三模块，行为零变化', () => {
    it('index.html 加载顺序契约：4 文件齐全、map.js 最先', () => {
        const html = read('index.html');
        const idx = FILES.map(f => html.indexOf(`src="${f}"`));
        expect(idx.every(i => i > 0), '4 个 map 文件都在 index.html').toBe(true);
        expect(idx[0], 'map.js 最先加载').toBe(Math.min(...idx));
    });

    it('loadRealGame 默认清单同步：4 文件在默认序列、map.js 在其余三个之前', () => {
        const src = read('tests/utils/loadRealGame.js');
        const idx = FILES.map(f => src.indexOf(`'${f}'`));
        expect(idx.every(i => i > 0), '4 文件都进 loadRealGame 默认加载清单').toBe(true);
        expect(idx.slice(1).every(i => i > idx[0]), 'map.js 在其余三个之前').toBe(true);
    });

    it('分工契约：常量与方法归属——布点在 map-spawn、小地图在 map-minimap、寻路碰撞在 map-nav，常量各只有一份定义', () => {
        const spawn = read('map-spawn.js');
        const mini = read('map-minimap.js');
        const nav = read('map-nav.js');
        const main = read('map.js');
        // 常量单一归属（跨文件只走原型方法，模块常量不跨文件——侦查确认其它源文件零引用）
        expect((spawn.match(/\bconst SPAWN_X\b/g) || []).length, 'SPAWN_X 只在 spawn 定义一次').toBe(1);
        expect((spawn.match(/\bconst ZONE_ENEMY_COUNT\b/g) || []).length, 'ZONE_ENEMY_COUNT 只在 spawn').toBe(1);
        expect((mini.match(/\bconst MINIMAP_W\b/g) || []).length, 'MINIMAP_W 只在 minimap').toBe(1);
        expect((nav.match(/\bconst OBSTACLE_Z_SCALE\b/g) || []).length, 'OBSTACLE_Z_SCALE 只在 nav').toBe(1);
        // 原型方法归属
        expect(spawn.includes('prototype.createEnemy = function'), 'createEnemy 在 spawn').toBe(true);
        expect(spawn.includes('prototype._placeZoneMonsters = function'), '_placeZoneMonsters 在 spawn').toBe(true);
        expect(spawn.includes('prototype.getSpawnX = function'), 'getSpawnX 在 spawn').toBe(true);
        expect(spawn.includes('prototype.createEnemyDistribution = function'), 'createEnemyDistribution 在 spawn').toBe(true);
        expect(mini.includes('prototype.renderMiniMap = function'), 'renderMiniMap 在 minimap').toBe(true);
        expect(mini.includes('prototype.highlightMiniMapBoss = function'), 'highlightMiniMapBoss 在 minimap').toBe(true);
        expect(nav.includes('prototype.findPath = function'), 'findPath 在 nav').toBe(true);
        expect(nav.includes('prototype.checkCollision = function'), 'checkCollision 在 nav').toBe(true);
        expect(nav.includes('prototype.movePlayerTo = function'), 'movePlayerTo 在 nav').toBe(true);
        // 场景生命周期与敌人信息卡留在 map.js
        for (const name of ['refreshSceneEnemies', 'encounterEnemy', 'saveMapState', 'checkSceneMonsterCollision', '_disposeSceneShells', 'restoreMapScene', 'forceSpawnQuestBoss', 'updateMapBackground', 'onMapChanged', '_fillEnemyCard', '_approachEnemy']) {
            expect(main.includes(`prototype.${name} = function`), `${name} 留在 map.js`).toBe(true);
        }
    });

    it('旧单体不再拥有搬走的方法（防两份实现）', () => {
        const main = read('map.js');
        expect(main).not.toContain('prototype.createEnemy = function');
        expect(main).not.toContain('prototype._placeZoneMonsters = function');
        expect(main).not.toContain('prototype.generateMiniMap = function');
        expect(main).not.toContain('prototype.renderMiniMap = function');
        expect(main).not.toContain('prototype.findPath = function');
        expect(main).not.toContain('prototype.checkCollision = function');
        expect(main).not.toContain('prototype.movePlayerTo = function');
        expect(main).not.toContain('prototype.getSpawnX = function');
        expect(main).not.toContain('prototype.zoneOfX = function');
    });

    it('真实行为：4 文件加载后布点 / 寻路 / 碰撞全链路不抛、几何不变', () => {
        const { Game, sandbox } = loadRealGame({ files: ['combatlogic.js'] });
        const g = createGameInstance(Game);
        const NAMES = ['雪原狼', '冰原熊', '山精', '山魈', '山妖', '岩怪'];
        g.metadata = {
            mapBackgrounds: [{ type: 'm1', name: '测试图' }],
            mapEnemyMapping: { m1: NAMES },
            mapRealmRequirements: { m1: { realm: 0, name: '凡人' } },
            enemyTypes: NAMES.map((name, i) => ({ name, id: 'e' + i, baseHp: 10, baseAttack: 1, baseDefense: 1, baseSpeed: 1, baseLuck: 1, expMultiplier: 1, resourceMultiplier: 1, icon: 'fa-wolf' })),
            dropRates: { normal: { white: 70, blue: 20, purple: 8, gold: 2, rainbow: 0 } },
            realmConfig: null,
        };
        g.persistentState = { currentBackgroundIndex: 0, mapZone: 0, player: { level: 5, luck: 0 } };
        g.transientState = { battle: {}, sceneMonsters: [] };
        g.calculateTotalLevel = () => 5;
        g.calculatePlayerCombatPower = () => 100;
        g.calculateEnemyCombatPower = () => 100;
        expect(() => g.generateMiniMap()).not.toThrow();
        expect(g.transientState.sceneMonsters.length).toBe(24);   // ZONE_ENEMY_COUNT = [8,8,8]
        // 布点几何不变：三段都有怪、段号正确
        const zones = [0, 1, 2].map(z => g.transientState.sceneMonsters.filter(m => m.zone === z).length);
        expect(zones).toEqual([8, 8, 8]);
        // BOSS 只在右段
        expect(g.transientState.sceneMonsters.filter(m => m.isBoss).every(m => m.zone === 2)).toBe(true);
        // 寻路：空场直线可达，路径精确终点
        g.mapScene = { PLAYER_BOUNDARY: 117, obstacles: [], player: { position: { x: 3, z: 3, y: 0 } } };
        const path = g.findPath(-100, 0, 100, 0);
        expect(path.length).toBeGreaterThan(0);
        expect(path[path.length - 1]).toEqual({ x: 100, z: 0 });
        // 碰撞：无障碍不挡路（返回 null）；注册障碍后挡路（返回障碍对象）、getValidPosition 滑行让位（玩家壳 (3,3) 绕开 (0,0) 半径 2）
        expect(g.checkCollision(0, 0)).toBeNull();
        g.registerObstacle(0, 0, 2, 'enemy', false, 0);
        expect(g.checkCollision(0, 0)).not.toBeNull();
        expect(g.getValidPosition(0, 0)).toEqual({ x: 0, z: 3 });
        // 小地图渲染不抛（null DOM：getElementById → null 早退）
        expect(() => g.renderMiniMap(true)).not.toThrow();
    });
});
