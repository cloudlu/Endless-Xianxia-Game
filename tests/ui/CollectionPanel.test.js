/**
 * collectionPanel.js —— 真实 CollectionPanel（vm 加载 UMD）：敌人格子组的标签 / 立绘 / 计数
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。
 * 2026-12-19 之前 collectionPanel.js 没有同名测试（行为散在 regression/artSlots.test.js B7），这里补上。
 *
 * 这里锁住的 bug：
 *   1. 2026-12-19 图鉴 key 改成「按实际可生成集合」后，每个怪的格子数不一样（左段怪只有 普通+精英，右段怪只有 普通+BOSS），
 *      但精英格 / BOSS 格的标签把后缀剥掉后和普通格**同名同图**——玩家分不清哪格是精英、哪格是 BOSS，
 *      「雪原狼 / 雪原狼 / 冰原熊 / 冰原熊」看着像重复条目。标签改为「精英xxx」/「BOSSxxx」（立绘仍按剥后缀的 id 查）。
 *
 * 分块：敌人格子标签 ｜ 立绘回退 ｜ 组头计数
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import metadata from '../../game-metadata.js';

const PANEL_SRC = readFileSync(new URL('../../collectionPanel.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function loadPanel() {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    vm.runInContext(PANEL_SRC, ctx);
    const Cls = ctx.window.CollectionPanel;
    expect(Cls, 'window.CollectionPanel').toBeTypeOf('function');
    return { Cls, win: ctx.window };
}

/** 从 html 里切出每个格子的 { off, title, icon, label } */
const cellsOf = (html) => [...html.matchAll(/<div class="q-cg-cell([^"]*)"[^>]*title="([^"]*)">[\s\S]*?<div class="q-cg-icon">([\s\S]*?)<\/div><span>([^<]*)<\/span>/g)]
    .map(m => ({ off: m[1].includes('q-cg-cell-off'), title: m[2], icon: m[3], label: m[4] }));

function mkGame(keys, unlocked = []) {
    return {
        metadata,
        collectionSystem: { constructor: { describeEnemyReward: () => '奖励' } },
        persistentState: { collection: { enemies: unlocked, rewardedCategories: [] } }
    };
}

describe('CollectionPanel · 敌人格子', () => {
    const wolf = metadata.mapEnemyMapping['xianxia-mountain'][0];          // 雪原狼（左段 → 普通 + 精英）
    const eagle = metadata.mapEnemyZones['xianxia-mountain'][2].find(n => n !== wolf);   // 右段另一只（→ 普通 + BOSS）
    const KEYS = [wolf, wolf + '_elite', eagle, 'BOSS' + eagle];

    it('精英格标签带「精英」前缀、BOSS 格标签带「BOSS」前缀，普通格是原名（以前三格同名）', () => {
        const { Cls } = loadPanel();
        const html = new Cls(mkGame(KEYS))._enemyGroup({ mapId: 'xianxia-mountain', name: '山峰', enemyKeys: KEYS }, mkGame(KEYS).persistentState.collection);
        const cells = cellsOf(html);
        expect(cells.map(c => c.label)).toEqual([wolf, '精英' + wolf, eagle, 'BOSS' + eagle]);
        expect(cells.map(c => c.title.replace(/（未解锁）$/, ''))).toEqual([wolf, '精英' + wolf, eagle, 'BOSS' + eagle]);
    });

    it('精英 / BOSS 格的立绘仍按剥前后缀后的 id 查（和普通格同一张图，靛 CSS 剪影区分）', () => {
        const { Cls, win } = loadPanel();
        const asked = [];
        win.QArt = { enemyUrl: (info) => { asked.push(info.id); return `Images/qstyle/enemy-${info.id}-cut.webp`; } };
        const g = mkGame(KEYS);
        const html = new Cls(g)._enemyGroup({ mapId: 'xianxia-mountain', name: '山峰', enemyKeys: KEYS }, g.persistentState.collection);
        const wolfId = metadata.enemyTypes.find(e => e.name === wolf).id;
        const eagleId = metadata.enemyTypes.find(e => e.name === eagle).id;
        expect(asked).toEqual([wolfId, wolfId, eagleId, eagleId]);
        expect((html.match(/<img /g) || []).length).toBe(4);
    });

    it('没有立绘时精英回退 fa-star、BOSS 回退 fa-crown、普通回退 fa-user（图标能区分三种格）', () => {
        const { Cls, win } = loadPanel();
        win.QArt = { enemyUrl: () => null };
        const g = mkGame(KEYS);
        const cells = cellsOf(new Cls(g)._enemyGroup({ mapId: 'xianxia-mountain', name: '山峰', enemyKeys: KEYS }, g.persistentState.collection));
        expect(cells.map(c => c.icon)).toEqual(['<i class="fa fa-user"></i>', '<i class="fa fa-star"></i>', '<i class="fa fa-user"></i>', '<i class="fa fa-crown"></i>']);
    });

    it('未解锁格：title 带「（未解锁）」+ q-cg-cell-off；已解锁格：q-cg-on 且 title 不带', () => {
        const { Cls } = loadPanel();
        const g = mkGame(KEYS, [wolf + '_elite']);
        const cells = cellsOf(new Cls(g)._enemyGroup({ mapId: 'xianxia-mountain', name: '山峰', enemyKeys: KEYS }, g.persistentState.collection));
        expect(cells.map(c => c.off)).toEqual([true, false, true, true]);
        expect(cells[1].title).toBe('精英' + wolf);
        expect(cells[0].title).toBe(wolf + '（未解锁）');
    });

    it('组头计数 = 已解锁数 / 该分类可达格数（不是旧版 mapping 数 × 3）', () => {
        const { Cls } = loadPanel();
        const g = mkGame(KEYS, [wolf, 'BOSS' + eagle]);
        const html = new Cls(g)._enemyGroup({ mapId: 'xianxia-mountain', name: '山峰', enemyKeys: KEYS }, g.persistentState.collection);
        expect(html).toContain('2/4');
        expect(html).not.toContain('q-cg-group-done');
    });

    it('全解锁的组带 q-cg-group-done（面板据此显示「已达成」）', () => {
        const { Cls } = loadPanel();
        const g = mkGame(KEYS, KEYS);
        const html = new Cls(g)._enemyGroup({ mapId: 'xianxia-mountain', name: '山峰', enemyKeys: KEYS }, g.persistentState.collection);
        expect(html).toMatch(/q-cg-group-done/);
    });

    it('源码：文件 ≤300 行、UMD 导出', () => {
        expect(PANEL_SRC.split('\n').length).toBeLessThanOrEqual(300);
        expect(PANEL_SRC).toContain('window.CollectionPanel = CollectionPanel');
        expect(PANEL_SRC).toContain('module.exports = CollectionPanel');
    });
});
