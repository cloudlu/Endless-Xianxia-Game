/**
 * 人物形象自由切换（2026-12-29 用户定案「人物形象应该可以自由切换自己已经解锁的形象」，
 * UI 交互 = 人物面板立绘左右按钮循环，入口只在人物面板/战斗外）。
 *
 * 背景：形象 = 性别 × 境界档（qart.js HERO_ART 男女各 5 档），heroTier(realm) 按境界自动推算，
 * 到新境界自动换新形象、不能回头。本 feature 给玩家「穿旧形象」的自由。
 *
 * 定案口径：
 *  - 数据：persistentState.player.appearance.tier —— null = 自动跟随境界（默认，老存档迁移补默认）；
 *    0..4 = 固定穿某一档（已解锁范围内）
 *  - 决策：只改 QArt.heroUrl 一处（地图/战斗/面板/头像全跟着变），越权/非法回退自动
 *  - UI：人物面板立绘左右按钮循环（含「自动」位），大图实时预览所见即所得
 *  - 入口：仅人物面板（战斗弹窗全屏 z-100 天然挡住入口，无锁代码）
 *  - 不变：不跨性别；固定档解锁新档不自动顶掉
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import gameMetadata from '../../game-metadata.js';

const norm = (s) => s.replace(/\r\n/g, '\n');
const read = (f) => norm(readFileSync(f, 'utf8'));
const QART_SRC = read('qart.js');
const GAME_UI_SRC = read('game-ui-modal.js');
const GAME_FLOW_SRC = read('game-combat-flow.js');
const HTML_SRC = read('index.html');

function mkGame(env, { realm = 0, appearance } = {}) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = {
        currentBackgroundIndex: 0,
        player: {
            energy: 500, maxEnergy: 500,
            realm: { currentRealm: realm, currentStage: 1, currentLevel: 1 },
            skills: { levels: {}, equipped: { attack: null, defense: null, recovery: null, special: null } },
            appearance: appearance === undefined ? null : appearance,
        },
        resources: { spiritStones: 0, breakthroughStones: 0 },
    };
    g.transientState = { battle: { inBattle: false, battleLog: [] }, sceneMonsters: [], enemy: null };
    return g;
}

describe('人物形象自由切换：qart 决策层（appearance.tier 覆盖）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：qart.js 有 heroTierOverride 读取 + effectiveHeroTier 校验（越权/非法回退自动）+ heroTierUrl（预览用）', () => {
        expect(QART_SRC).toMatch(/heroTierOverride/);
        expect(QART_SRC).toMatch(/function effectiveHeroTier/);
        expect(QART_SRC).toMatch(/function heroTierUrl/);
    });

    it('行为：appearance.tier=null → 自动跟随境界（realm 3 → 档2）', () => {
        const g = mkGame(env, { realm: 3, appearance: null });
        expect(env.sandbox.QArt.effectiveHeroTier(g)).toBe(1);          // realm 3 ≥ HERO_TIERS[1]=4? 否 → 档 index 1? 3<4 → index 1
    });

    it('行为：appearance.tier=0 固定档1，境界涨到化神也不变', () => {
        const g = mkGame(env, { realm: 9, appearance: { tier: 0 } });
        expect(env.sandbox.QArt.effectiveHeroTier(g)).toBe(0);
        expect(env.sandbox.QArt.heroUrl(g)).toContain('male-1-cut');
    });

    it('行为：越权（tier 高于解锁档）→ 回退自动；非法值 → 回退自动', () => {
        const g1 = mkGame(env, { realm: 1, appearance: { tier: 4 } });   // realm 1 只解锁档1
        expect(env.sandbox.QArt.effectiveHeroTier(g1)).toBe(0);          // 回退自动=档1
        const g2 = mkGame(env, { realm: 3, appearance: { tier: 9 } });   // 非法
        expect(env.sandbox.QArt.effectiveHeroTier(g2)).toBe(1);
        const g3 = mkGame(env, { realm: 3, appearance: { tier: 'x' } });
        expect(env.sandbox.QArt.effectiveHeroTier(g3)).toBe(1);
    });

    it('行为：female 玩家固定档3 → female-3-cut.webp', () => {
        const g = mkGame(env, { realm: 6, appearance: { tier: 2 } });
        g._user = { loggedIn: true, gender: '女' };
        expect(env.sandbox.QArt.heroUrl(g)).toContain('female-3-cut');
    });

    it('行为：heroTierUrl 按指定档出 URL（不走校验——存档手改越权档时 renderAppearanceSwitcher 兜底出图用）', () => {
        const g = mkGame(env, { realm: 0, appearance: { tier: null } });
        expect(env.sandbox.QArt.heroTierUrl(g, 4)).toContain('male-5-cut');
        expect(env.sandbox.QArt.heroTierUrl(g, 0)).toContain('male-1-cut');
    });
});

describe('人物形象自由切换：存档迁移 + 面板方法', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：SaveMigration / game.js 初始化补 appearance 默认值', () => {
        expect(read('src/core/SaveMigration.js')).toMatch(/appearance/);
        expect(read('game.js')).toMatch(/appearance/);
    });

    it('行为：setAppearanceTier 写档 + 越权拒绝', () => {
        const g = mkGame(env, { realm: 6, appearance: null });
        g.setAppearanceTier(2);
        expect(g.persistentState.player.appearance.tier).toBe(2);
        g.setAppearanceTier(4);                                // realm 6 解锁到档3（index 2）→ 拒绝
        expect(g.persistentState.player.appearance.tier).toBe(2);
    });
});

describe('人物形象自由切换：人物面板左右按钮 UI', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：index.html 立绘两侧有 ‹ › 按钮（#appearance-prev/#appearance-next）+ 状态行（#appearance-status）', () => {
        expect(HTML_SRC).toMatch(/id="appearance-prev"/);
        expect(HTML_SRC).toMatch(/id="appearance-next"/);
        expect(HTML_SRC).toMatch(/id="appearance-status"/);
    });

    it('源码契约：game-ui-modal.js 有循环导航 + 渲染 + 穿上；无自动/固定模式、无预览机制（三次定案收敛）', () => {
        expect(GAME_UI_SRC).toMatch(/_appearanceCycle/);
        expect(GAME_UI_SRC).toMatch(/P\.renderAppearanceSwitcher = function/);
        expect(GAME_UI_SRC).toMatch(/P\.setAppearanceTier = function/);
        expect(GAME_UI_SRC).not.toMatch(/_appearancePreviewTier/);
        expect(GAME_UI_SRC).not.toMatch(/_appearanceCycleLength/);
        expect(GAME_UI_SRC).not.toMatch(/_appearanceCyclePos/);
        expect(GAME_UI_SRC).not.toMatch(/clearAppearanceTier/);
        expect(GAME_UI_SRC).not.toMatch(/自动跟随/);
        expect(GAME_UI_SRC).not.toMatch(/已固定/);
        expect(GAME_UI_SRC).not.toMatch(/grayscale/);
    });

    it('行为：prev/next 只在已解锁档里环绕（起点=生效档），未解锁档与「自动位」都不存在', () => {
        const g = mkGame(env, { realm: 3, appearance: { tier: null } });   // 解锁档 index 0..1（realm 3 < HERO_TIERS[1]=4）
        g.updateCharacterBodyImageModal = () => {};              // UI 刷新桩
        g.renderAppearanceSwitcher = () => {};
        g._skillConfigToast = () => {};
        g.updateCharacterBodyImage = () => {};
        // 生效档 = 档2 index 1（存档 null → 境界推导：realm 3 ≥ 阈值2 → 档2）；循环列表 = [档1, 档2]
        g._appearanceCycleNext();                                // 档2 → 档1
        expect(g.persistentState.player.appearance.tier).toBe(0);
        g._appearanceCycleNext();                                // 档1 → 档2
        expect(g.persistentState.player.appearance.tier).toBe(1);
        g._appearanceCycleNext();                                // 档2 → 环绕回档1（不能到未解锁的档3）
        expect(g.persistentState.player.appearance.tier).toBe(0);
        g._appearanceCyclePrev();                                // 档1 → 档2
        expect(g.persistentState.player.appearance.tier).toBe(1);
        g._appearanceCyclePrev();                                // 档2 → 环绕回档1（没有「自动位」可停）
        expect(g.persistentState.player.appearance.tier).toBe(0);
        // 存档层 null 语义：从未手动选过 → 境界提升自动跟随新形象；手动选过 → 固定（不被顶掉）
        const g2 = mkGame(env, { realm: 3, appearance: { tier: null } });
        g2._appearanceCycleNext();
        expect(g2.persistentState.player.appearance.tier).toBe(0);   // 第一次手动选择 → 写档
    });
});
