/**
 * 副本难度按钮锁定 回归测试（真实 createDifficultyButtons + 真实 calculateTotalLevel）
 *
 * 背景：game.js createDifficultyButtons 曾用 `player.level` 做等级门槛，但游戏里根本不存在这个字段
 * （等级由 realm.{currentRealm,currentStage,currentLevel} 表达），`undefined < level_req` 恒为 false，
 * 导致 UI 上所有难度都不显示锁定、也没有 "Lv.X解锁" 提示。dungeon.js 的实际校验用的是 calculateTotalLevel()，
 * 所以玩家点进去会被拦下——但 UI 是误导的。
 */

import { describe, test, expect, vi } from 'vitest';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';

// game-metadata.js 是浏览器/Node 双端 ESM
const metadata = (await import('../../game-metadata.js')).default;

/** 解析 HTML 里的难度按钮：返回 { easy: {disabled, lockedText}, ... } */
function parseButtons(html) {
    const out = {};
    const re = /<button[^>]*data-difficulty="(easy|medium|hard)"[^>]*>([\s\S]*?)<\/button>/g;
    let m;
    while ((m = re.exec(html))) {
        const diff = m[1];
        const tag = html.slice(html.lastIndexOf('<button', m.index), m.index + m[0].length);
        out[diff] = {
            disabled: /\bdisabled\b/.test(tag),
            showsLockHint: html.slice(m.index, m.index + m[0].length).includes('解锁'),
        };
    }
    return out;
}

function makeGame(realm) {
    const { Game } = loadRealGame();
    const game = createGameInstance(Game);
    game.metadata = metadata;
    game.persistentState = { player: { realm }, vip: { level: 0 } };
    game.dungeon = {
        getCurrentAttempts: () => 0,
        getMaxAttempts: () => 3,
    };
    game.hasClearedDungeon = () => false;
    return game;
}

describe('副本难度按钮等级锁（真实 createDifficultyButtons）', () => {
    test('代码里不再引用不存在的 player.level', () => {
        const { Game } = loadRealGame();
        expect(Game.prototype.createDifficultyButtons.toString()).not.toMatch(/player\??\.level\b/);
        expect(Game.prototype.createDifficultyButtons.toString()).toContain('calculateTotalLevel()');
    });

    test('新号（总等级 1）：简单可挑战，普通/困难锁定并显示 "Lv.X解锁"', () => {
        const game = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 1 });
        expect(game.calculateTotalLevel()).toBe(1);

        const html = game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine);
        const btn = parseButtons(html);

        expect(btn.easy.disabled).toBe(false);
        expect(btn.easy.showsLockHint).toBe(false);
        expect(btn.medium.disabled).toBe(true);
        expect(btn.medium.showsLockHint).toBe(true);
        expect(btn.hard.disabled).toBe(true);
        expect(btn.hard.showsLockHint).toBe(true);
        expect(html).toContain('Lv.10解锁');
        expect(html).toContain('Lv.20解锁');
    });

    test('总等级 25：全部难度解锁', () => {
        // realm 0 / stage 2 / level 5 → 10 + 5 = 15；再加 stage 2 满级 → 用 stage 3 / level 5 → 10+10+5 = 25
        const game = makeGame({ currentRealm: 0, currentStage: 3, currentLevel: 5 });
        expect(game.calculateTotalLevel()).toBe(25);

        const html = game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine);
        const btn = parseButtons(html);

        for (const d of ['easy', 'medium', 'hard']) {
            expect(btn[d].disabled, d).toBe(false);
            expect(btn[d].showsLockHint, d).toBe(false);
        }
    });

    test('恰好达到门槛（总等级 10）时普通难度解锁（边界为 >=）', () => {
        const game = makeGame({ currentRealm: 0, currentStage: 1, currentLevel: 10 });
        expect(game.calculateTotalLevel()).toBe(10);

        const btn = parseButtons(game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine));
        expect(btn.medium.disabled).toBe(false);
        expect(btn.hard.disabled).toBe(true);
    });

    test('次数用尽时即使等级达标也禁用（但不显示解锁提示）', () => {
        const game = makeGame({ currentRealm: 0, currentStage: 3, currentLevel: 5 });
        game.dungeon.getCurrentAttempts = () => 3; // == maxAttempts
        const btn = parseButtons(game.createDifficultyButtons('spirit_stone_mine', metadata.resourceDungeons.spirit_stone_mine));
        expect(btn.hard.disabled).toBe(true);
        expect(btn.hard.showsLockHint).toBe(false);
    });
});
