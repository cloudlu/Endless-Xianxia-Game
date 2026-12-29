/**
 * 突破表现三连（2026-12-27 用户 report）：
 *
 * 1) Toast 文案只写段名「炼气中期」（stages[].name 是「前期/中期/后期/巅峰」段名，一段连用 3 阶）
 *    → 玩家从炼气 4 阶突到 5 阶，Toast 还弹「炼气中期」，看不出变了什么。
 *    修：sub 带小境界「炼气5阶·中期」。
 * 2) 突破没有任何声音：AudioManager 只监听 battle:victory/defeat 等，player:breakthrough 没人听。
 *    修：监听 player:breakthrough → 先 battle-end-sound 再叠 victory-sound（与战斗胜利同构）。
 * 3) 突破没有动画：只有 showAlertModal。修：attemptBreakthrough 成功路径调 playBreakthroughFx
 *    （全屏金紫光环层，CSS keyframes，播完自动移除）；成功弹窗延迟到动画高潮（~1.2s）再弹。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

const TOAST_SRC = readFileSync(new URL('../../src/ui/Toast.js', import.meta.url), 'utf8');
const AUDIO_SRC = readFileSync(new URL('../../src/audio/AudioManager.js', import.meta.url), 'utf8');
import { loadGameSrc } from '../utils/loadGameSrc.js';

const GAME_SRC = loadGameSrc(s => s.replace(/\r\n/g, '\n'));   // 2026-12-29 game 拆分：5 文件拼接

describe('突破表现：小境界文案 + 声音 + 动画', () => {
    it('Toast：突破 sub 带小境界阶数「炼气5阶·中期」而不是裸段名「炼气中期」', () => {
        const GAME = {
            metadata: gameMetadata,
            getLevelDisplay: () => ({ total: 25, inStage: 1, cap: 10 })
        };
        const rule = window_rule(TOAST_SRC, 'player:breakthrough');
        const model = rule.render({ realm: 1, stage: 5 }, GAME);
        expect(model.sub).toBe('炼气5阶·中期');
        // 武者 1 阶
        expect(rule.render({ realm: 0, stage: 1 }, GAME).sub).toBe('武者1阶·初期');
    });

    it('Toast：sideStory:unlocked 规则存在且产出「新外传解锁」模型', () => {
        const rule = window_rule(TOAST_SRC, 'sideStory:unlocked');
        const model = rule.render({ title: '龙宫遗诏' }, null);
        expect(model.title).toBe('新外传解锁');
        expect(model.sub).toContain('龙宫遗诏');
        expect(rule.render({}, null)).toBeNull();
    });

    it('AudioManager：监听 player:breakthrough —— 先 battle-end 再叠 levelup（与战斗胜利同构）', () => {
        expect(AUDIO_SRC).toMatch(/addListener\('player:breakthrough'/);
        const m = AUDIO_SRC.match(/addListener\('player:breakthrough'[\s\S]*?\}\);/);
        expect(m[0]).toMatch(/playSound\('levelup-sound'/);
    });

    it('game.js：attemptBreakthrough 成功路径调 playBreakthroughFx（动画入口）', () => {
        // 2026-12-29 game 拆分：attemptBreakthrough / updateBreakthroughState 在 game-combat-flow.js（挂载形态）
        const start = GAME_SRC.indexOf('P.attemptBreakthrough = function (');
        const body = GAME_SRC.slice(start, GAME_SRC.indexOf('P.updateBreakthroughState = function (', start));
        expect(body).toMatch(/playBreakthroughFx\(/);
    });

    it('game.js：playBreakthroughFx 存在——建临时 DOM 层 + 播完自动移除（用完即删）', () => {
        expect(GAME_SRC).toMatch(/P\.playBreakthroughFx = function \(realmIndex,\s*stageNum\)/);
        const start = GAME_SRC.indexOf('P.playBreakthroughFx = function (realmIndex, stageNum)');
        const body = GAME_SRC.slice(start, GAME_SRC.indexOf('updateBreakthroughState', start));
        expect(body).toContain('breakthrough-fx');       // 层 id / class 标记
        expect(body).toContain('remove()');              // 自动清理
    });

    it('game.js：成功弹窗文案带小境界阶数「炼气5阶」而不是裸段名', () => {
        const start = GAME_SRC.indexOf('P.attemptBreakthrough = function (');
        const body = GAME_SRC.slice(start, GAME_SRC.indexOf('P.updateBreakthroughState = function (', start));
        expect(body).toMatch(/stageName\}\$\{realm\.currentStage\}阶/);
    });
});

// 从 Toast 源码提取 TOAST_RULES[event].render（new Function 注入 module → 走 module.exports 分支，与浏览器/Node 双导出约定兼容）
function window_rule(src, eventName) {
    const module = { exports: {} };
    new Function('module', 'window', src)(module, {});
    const Toast = module.exports;
    return (Toast && Toast.RULES) ? Toast.RULES[eventName] : null;
}
