/**
 * 技能树四个玩家报告 bug 的回归测试（2026-12-27）
 *
 * ① 技能树首次可升级时点击升级无效（要刷新才有效）
 *    根因 A：generateSkillNodes 不清空 #skill-nodes-layer，升级路径直接调它（不走
 *            showRealmSkillTree 的 innerHTML 重建）→ 每点一次升级追加 4 个重叠节点。
 *    根因 B：upgradeSkillTree 5 处静默 return false（只有 console.warn）——渲染时
 *            canUpgradeSkill 判 true、点击时当下重校验失败（灵力被战斗消耗 / 阶段变化），
 *            UI 零反馈 =「点了没反应」。修法：失败原因返回 + showNotification。
 * ② 技能升级后按钮仍显示「升级」
 *    根因：升级成功只重渲染节点和详情，头部 #skill-tree-energy（灵力）只在
 *    updateSkillTreeModal（打开面板时）刷新 → 玩家看到灵力没扣 =「没生效」。
 *    修法：新增 _refreshSkillTreeHeader，升级回调里调用。
 * ③ 修炼室建筑没有「可升级」提示
 *    根因：qmap.js::_qmapSyncSectLayer 的建筑感叹号循环只处理 mainQuest / dailyQuest
 *    两个 action，没有 skills 分支。修法：game.hasUpgradableSkill() + qmap 分支。
 * ④ 战斗中右键换技能无效
 *    根因：showSkillSelectionMenu 的菜单挂 document.body 且只有 z-50，被
 *    #battle-modal（z-index: 100 全屏 fixed）压住 → 菜单弹了但看不见。
 *    修法：menu.style.zIndex = '9999'（与背包右键菜单 game.js 同款先例）。
 *
 * 测试策略：源码契约（修法点）+ loadRealGame 真实方法行为（generateSkillNodes
 * 清空 / hasUpgradableSkill 判定）。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRealGame, createGameInstance } from '../utils/loadRealGame.js';
import RealmSkillSystem from '../../realmSkillSystem.js';
import gameMetadata from '../../game-metadata.js';

const ROOT = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const norm = (s) => s.replace(/\r\n/g, '\n');
const GAME_SRC = norm(read('game.js'));
const RSS_SRC = norm(read('realmSkillSystem.js'));
const QMAP_SRC = norm(read('qmap.js'));
const B2DUI_SRC = norm(read('battle2d-ui.js'));

/** 真 metadata + 常规玩家状态的游戏实例（不走构造函数，按需补字段） */
function mkGame(env, playerPatch = {}) {
    const g = createGameInstance(env.Game);
    g.metadata = gameMetadata;
    g.persistentState = {
        currentBackgroundIndex: 0,
        player: {
            energy: 500,
            maxEnergy: 500,
            realm: { currentRealm: 1, currentStage: 4, currentLevel: 1 },
            skills: { levels: {}, equipped: { attack: null, defense: null, recovery: null, special: null } },
            ...playerPatch
        },
        resources: { spiritStones: 0, breakthroughStones: 0 }
    };
    g.transientState = { battle: { inBattle: false, battleLog: [] }, sceneMonsters: [], enemy: null };
    return g;
}

describe('bug① 节点层重渲染前必须清空（升级一次叠加 4 个节点）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('generateSkillNodes：二次渲染后 #skill-nodes-layer 里仍只有 4 个节点（不清空 = 旧节点带旧监听残留）', () => {
        const g = mkGame(env);
        // 采集生成出来的节点（nullDom 的 createElement 是普通对象，appendChild 进 children）
        const captured = { nodes: null };
        g.showSkillDetail = () => {}; // 节点 click 监听里会调，桩掉
        const mkNodeEl = () => ({
            className: '', style: {}, dataset: {}, children: [],
            classList: { add() {}, remove() {} },
            appendChild(c) { this.children.push(c); return c; },
            addEventListener() {}, innerHTML: ''
        });
        env.sandbox.document.createElement = mkNodeEl;
        env.sandbox.document.getElementById = (id) => {
            if (id !== 'skill-nodes-layer') return null;
            if (captured.nodes) return captured.nodes;
            const layer = {
                children: [],
                appendChild(c) { this.children.push(c); return c; },
                classList: { add() {}, remove() {} },
                style: {},
                // innerHTML 赋值 = 清空 children（真实 DOM 语义：innerHTML='' 移除全部子节点）
                set innerHTML(v) { if (v === '') this.children.length = 0; }
            };
            captured.nodes = layer;
            return layer;
        };

        g.generateSkillNodes(1); // 炼气境（realmIndex 1）4 棵树
        expect(captured.nodes.children).toHaveLength(4);
        // 模拟升级路径里的直接重调（game.js 升级回调就是这么调的，不经过 showRealmSkillTree）
        g.generateSkillNodes(1);
        expect(captured.nodes.children).toHaveLength(4); // 红：现在不清空 → 8
    });

    it('源码契约：generateSkillNodes 开头清空节点层（innerHTML = ""）', () => {
        const i = GAME_SRC.indexOf('generateSkillNodes(realmIndex) {');
        expect(i).toBeGreaterThan(0);
        const body = GAME_SRC.slice(i, GAME_SRC.indexOf('showSkillDetail(skillTree, realmIndex, nodeElement) {'));
        expect(body).toMatch(/innerHTML\s*=\s*['"`]['"`]/);
    });
});

describe('bug① 升级失败必须给玩家反馈（静默 return false =「点了没反应」）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('upgradeSkillTree：返回值带失败原因（{ ok, reason }），不再裸 return false', () => {
        const g = mkGame(env);
        g.realmSkillSystem = new RealmSkillSystem(g);

        // 灵力不足：heavyStrike lv2 需要 14，只给 5
        g.persistentState.player.energy = 5;
        const r = g.realmSkillSystem.upgradeSkillTree('powerStrike');
        expect(r).toEqual({ ok: false, reason: expect.stringContaining('灵力') });
    });

    it('upgradeSkill（game.js）：失败时调 showNotification 弹原因（warning）', () => {
        const g = mkGame(env);
        g.realmSkillSystem = new RealmSkillSystem(g);
        const notes = [];
        g.showNotification = (msg, type) => notes.push({ msg, type });
        g.addBattleLog = () => {};

        g.persistentState.player.energy = 5; // 不够 lv2 的 14
        const ok = g.upgradeSkill('powerStrike');
        expect(ok).toBe(false);
        expect(notes).toHaveLength(1);
        expect(notes[0].type).toBe('warning');
        expect(notes[0].msg).toContain('灵力');
    });

    it('upgradeSkill：成功路径不变（true + 扣灵力 + 升级 + 自动装备）', () => {
        const g = mkGame(env);
        g.realmSkillSystem = new RealmSkillSystem(g);
        g.persistentState.player.skills.levels.powerStrike = 1;
        g.persistentState.player.energy = 100;

        expect(g.upgradeSkill('powerStrike')).toBe(true);
        expect(g.persistentState.player.skills.levels.powerStrike).toBe(2);
        expect(g.persistentState.player.energy).toBe(86); // 100 - 14
        // 空槽位自动装备
        expect(g.persistentState.player.skills.equipped.attack).toBe('powerStrike');
    });
});

describe('bug② 升级成功后头部灵力必须刷新（#skill-tree-energy 只在 open 时刷）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：存在 _refreshSkillTreeHeader（写 #skill-tree-energy）且升级回调里被调用', () => {
        expect(GAME_SRC).toMatch(/_refreshSkillTreeHeader\(\)\s*\{/);
        // 升级点击回调（showSkillDetail 里 addEventListener 的那个）要调它
        const cbStart = GAME_SRC.indexOf("newUpgradeBtn.addEventListener('click'");
        expect(cbStart).toBeGreaterThan(0);
        const cb = GAME_SRC.slice(cbStart, cbStart + 400);
        expect(cb).toMatch(/_refreshSkillTreeHeader\(\)/);
    });

    it('行为：_refreshSkillTreeHeader 把当下灵力写进 #skill-tree-energy / 境界写进 #skill-tree-realm', () => {
        const g = mkGame(env);
        const written = {};
        env.sandbox.document.getElementById = (id) => {
            if (id !== 'skill-tree-energy' && id !== 'skill-tree-realm') return null;
            return written[id] || (written[id] = { textContent: '' });
        };

        g.persistentState.player.energy = 87.3;
        g._refreshSkillTreeHeader();
        expect(written['skill-tree-energy'].textContent).toBe('87/500');
        expect(written['skill-tree-realm'].textContent).toBe('炼气境');
    });
});

describe('bug③ 修炼室建筑「可升级」感叹号', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('game.hasUpgradableSkill：有已学习且可升级的技能 → true；全满/不可升 → false；没学过 → false', () => {
        const g = mkGame(env);
        g.realmSkillSystem = new RealmSkillSystem(g);

        // powerStrike lv2 需要 stage 4（当前 stage 4 → 可升）；energy 500 足够
        g.persistentState.player.skills.levels.powerStrike = 1;
        expect(g.hasUpgradableSkill()).toBe(true);

        // 没学过任何技能
        delete g.persistentState.player.skills.levels.powerStrike;
        expect(g.hasUpgradableSkill()).toBe(false);

        // 学了但下一级 stage 不够：toughBody lv2 需要 stage 4？改用低 stage 判定
        g.persistentState.player.realm.currentStage = 1;
        g.persistentState.player.skills.levels.powerStrike = 1;
        g.persistentState.player.energy = 500;
        // lv2 stageRequired 4 > stage 1 → 不可升
        expect(g.hasUpgradableSkill()).toBe(false);
    });

    it('源码契约：qmap.js 建筑感叹号循环里有 skills 分支（调 hasUpgradableSkill）', () => {
        expect(QMAP_SRC).toMatch(/f\.action === 'skills'/);
        expect(QMAP_SRC).toMatch(/hasUpgradableSkill/);
    });
});

describe('bug④ 战斗右键菜单被 #battle-modal（z-index:100）压住', () => {
    it('源码契约：技能选择菜单显式抬 z-index（9999，与背包右键菜单同款）', () => {
        expect(B2DUI_SRC).toMatch(/menu\.style\.zIndex\s*=\s*['"]9999['"]/);
    });

    it('源码契约：#battle-modal z-index:100 > 菜单原 z-50（锁住 bug 场景本身，防止未来被无意改动）', () => {
        const html = norm(read('index.html'));
        expect(html).toMatch(/id="battle-modal"[^>]*z-index:\s*100/);
    });
});

describe('bug① 根因 C：突破成功后技能树面板不重渲染（修炼室里点突破 → 阶段达标但角标/按钮不亮）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：attemptBreakthrough 成功后调 updateSkillTreeModal（面板开着就重渲染节点/角标/头部）', () => {
        const i = GAME_SRC.indexOf('attemptBreakthrough() {');
        expect(i).toBeGreaterThan(0);
        const body = GAME_SRC.slice(i, GAME_SRC.indexOf('updateBreakthroughState() {'));
        expect(body).toMatch(/updateSkillTreeModal\(\)/);
    });

    it('行为：attemptBreakthrough 成功 → 面板开着（#skill-tree-realm 在 DOM）时 updateSkillTreeModal 被调用', () => {
        const g = mkGame(env);
        const calls = [];
        g.updateSkillTreeModal = () => calls.push('refresh');
        g.updateCharacterModal = () => {};
        g.showAlertModal = () => {};
        g.addBattleLog = () => {};
        g.showNotification = () => {};
        g.updateCharacterBodyImage = () => {};
        g.refreshMapDiscovery = () => [];
        g.getLevelDisplay = () => ({ total: 12, inStage: 1, cap: 10 });
        g.mainQuestSystem = { initMainQuest: () => {}, initLevelQuests: () => {} };

        // 面板开着：头部元素在 DOM（stub getElementById 对它返回元素，其余走 nullDom）
        const panelOpen = env.sandbox.document.getElementById;
        env.sandbox.document.getElementById = (id) => (id === 'skill-tree-realm' ? { textContent: '' } : panelOpen(id));

        // 满足突破条件：炼气 4 阶 Lv15（= levelCap 15）、突破石足够
        g.persistentState.player.realm = { currentRealm: 1, currentStage: 4, currentLevel: 15 };
        g.persistentState.resources.breakthroughStones = 100;
        g.persistentState.player.exp = 0;
        g.persistentState.player.maxExp = 100;
        g.calculateTotalLevel = () => 12;
        g.getExpRequiredForLevel = () => 100;
        g.getRequiredBreakthroughStones = () => 10;

        expect(g.attemptBreakthrough()).toBe(true);
        expect(calls).toContain('refresh');
    });

    it('行为：面板没开（#skill-tree-realm 不在 DOM）→ 不调 updateSkillTreeModal（nullDom 环境不抛）', () => {
        const g = mkGame(env);
        const calls = [];
        g.updateSkillTreeModal = () => calls.push('refresh');
        g.updateCharacterModal = () => {};
        g.showAlertModal = () => {};
        g.addBattleLog = () => {};
        g.updateCharacterBodyImage = () => {};
        g.refreshMapDiscovery = () => [];
        g.getLevelDisplay = () => ({ total: 12, inStage: 1, cap: 10 });
        g.mainQuestSystem = { initMainQuest: () => {}, initLevelQuests: () => {} };

        // nullDom：#skill-tree-realm 不存在 → 守卫跳过，不抛 TypeError
        // （条件同上一个测试：炼气 4 阶 Lv15 = levelCap、突破石足够）
        g.persistentState.player.realm = { currentRealm: 1, currentStage: 4, currentLevel: 15 };
        g.persistentState.resources.breakthroughStones = 100;
        g.persistentState.player.exp = 0;
        g.persistentState.player.maxExp = 100;
        g.calculateTotalLevel = () => 12;
        g.getExpRequiredForLevel = () => 100;
        g.getRequiredBreakthroughStones = () => 10;

        expect(g.attemptBreakthrough()).toBe(true);
        expect(calls).toHaveLength(0);
    });
});

describe('面板卫生：#close-skill-tree-modal 重复绑定 + #skill-points 死元素', () => {
    it('源码契约：#close-skill-tree-modal 只绑一次（HEAD 重复绑两次，关一次面板走两遍 close）', () => {
        const n = (GAME_SRC.match(/bindEvent\('#close-skill-tree-modal'/g) || []).length;
        expect(n).toBe(1);
    });

    it('源码契约：#skill-points 死元素已从 index.html 删除（统一技能体系没有技能点概念，永远显示 0 误导玩家）', () => {
        const html = norm(read('index.html'));
        expect(html).not.toContain('skill-points');
    });
});
