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
import { loadGameSrc, normLF } from '../utils/loadGameSrc.js';
import RealmSkillSystem from '../../realmSkillSystem.js';
import gameMetadata from '../../game-metadata.js';

const ROOT = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const norm = (s) => s.replace(/\r\n/g, '\n');
const GAME_SRC = loadGameSrc(normLF);   // 2026-12-29 game 拆分：5 文件拼接
const RSS_SRC = norm(read('realmSkillSystem.js'));
const QMAP_SRC = norm(read('qmap-sect.js'));   // 2026-12-29 拆分：宗门建筑角标循环归 sect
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
        const i = GAME_SRC.indexOf('P.generateSkillNodes = function (realmIndex)');
        expect(i).toBeGreaterThan(0);
        const body = GAME_SRC.slice(i, GAME_SRC.indexOf('P.showSkillDetail = function (skillTree, realmIndex, nodeElement)'));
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
        // 2026-12-29 game 拆分：_refreshSkillTreeHeader 在 game-ui-modal.js（挂载形态）
        expect(GAME_SRC).toMatch(/P\._refreshSkillTreeHeader = function \(/);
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

    it('源码契约：qmap-sect.js 建筑感叹号循环里有 skills 分支（调 hasUpgradableSkill）', () => {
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
        const i = GAME_SRC.indexOf('P.attemptBreakthrough = function (');
        expect(i).toBeGreaterThan(0);
        const body = GAME_SRC.slice(i, GAME_SRC.indexOf('P.updateBreakthroughState = function ('));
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

describe('bug⑤ 关过一次技能树后右侧详情面板永远消失（2026-12-29 玩家 report「技能提示可以升级，却看不到升级，要刷新界面才可以升级」）', () => {
    // 根因：closeSkillTreeModal 给整个 #skill-detail-panel 加 hidden，而 openSkillTreeModal /
    // showSkillDetail 都不会摘掉它 → 重开面板后右栏 display:none（宽 320px 的栏整个没了），
    // 点节点角标亮「可升级」但右侧没有按钮可点。刷新页面 = DOM 重置 = 面板回来，正是
    // 「要刷新才可以升级」。突破只是让玩家恰好需要关掉重开面板，才暴露这个 v1.16 老 bug。

    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：closeSkillTreeModal 不再动 #skill-detail-panel 的显隐（面板永远可见，只有内部 placeholder/content 切换）', () => {
        const i = GAME_SRC.indexOf('P.closeSkillTreeModal = function (');
        expect(i).toBeGreaterThan(0);
        const body = GAME_SRC.slice(i, GAME_SRC.indexOf('P.openCharacterModal = function ('));
        expect(body).not.toMatch(/getElementById\('skill-detail-panel'\)/);
        // 关闭时把面板内部复位到默认提示态（替代原来「隐藏整个面板」的错误实现）
        expect(body).toMatch(/skill-detail-placeholder/);
        expect(body).toMatch(/skill-detail-content/);
    });

    it('源码契约：openSkillTreeModal 打开时确保详情面板可见（remove hidden，自愈历史脏状态）', () => {
        const i = GAME_SRC.indexOf('P.openSkillTreeModal = function (');
        expect(i).toBeGreaterThan(0);
        const body = GAME_SRC.slice(i, GAME_SRC.indexOf('P.closeSkillTreeModal = function ('));
        expect(body).toMatch(/getElementById\('skill-detail-panel'\)/);
        expect(body).toMatch(/classList\.remove\('hidden'\)/);
    });

    it('源码契约：#close-skill-detail 死绑定已删除（按钮在 HTML 里不存在，bindEvent 静默跳过 = 死代码）', () => {
        expect(GAME_SRC).not.toContain('close-skill-detail');
    });

    it('行为：面板带历史 hidden（上次 close 遗留）→ open 自愈可见；close 复位内部态而不是藏面板', () => {
        const g = mkGame(env);
        const els = {};
        const mkEl = () => ({ classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, contains(c) { return this._s.has(c); } } });
        for (const id of ['skill-tree-modal', 'skill-detail-panel', 'skill-detail-placeholder', 'skill-detail-content']) els[id] = mkEl();
        env.sandbox.document.getElementById = (id) => els[id] || null;
        g.updateSkillTreeModal = () => {};   // 桩掉：聚焦 open/close 对面板 classList 的操作
        g.updateBreakthroughState = () => {};

        els['skill-detail-panel'].classList.add('hidden');   // 模拟旧版 close 留下的脏状态
        els['skill-detail-content'].classList.add('hidden');
        els['skill-detail-placeholder'].classList.remove('hidden');

        g.openSkillTreeModal();
        expect(els['skill-detail-panel'].classList.contains('hidden')).toBe(false);   // ★ 自愈：重开面板右栏在

        g.closeSkillTreeModal();
        expect(els['skill-detail-panel'].classList.contains('hidden')).toBe(false);   // ★ 不再藏整个面板
        expect(els['skill-detail-content'].classList.contains('hidden')).toBe(true);  // 内部复位到提示态
        expect(els['skill-detail-placeholder'].classList.contains('hidden')).toBe(false);

        g.openSkillTreeModal();
        expect(els['skill-detail-panel'].classList.contains('hidden')).toBe(false);   // 再开仍在
    });
});

describe('突破入口迁顶部 HUD（2026-12-29 用户定案：突破与技能修炼分离）', () => {
    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：updateBreakthroughState 驱动顶部 #breakthrough-hud-btn（disabled + hud-top-btn-ready 高亮 + tooltip 三态）', () => {
        const i = GAME_SRC.indexOf('P.updateBreakthroughState = function (');
        expect(i).toBeGreaterThan(0);
        // 方法体切片：锚到下一个方法定义（showBreakthroughReadyNotification 定义在本方法之前，不能直接 indexOf）
        const end = GAME_SRC.indexOf('\n    /**\n     * 顶部 HUD 突破按钮', i);
        const body = GAME_SRC.slice(i, end > i ? end : GAME_SRC.length);
        expect(body).toContain("getElementById('breakthrough-hud-btn')");
        expect(body).toMatch(/classList\.toggle\('hud-top-btn-ready', canBreakthrough\)/);
        expect(body).toMatch(/getBreakthroughHint\(\)/);                       // 等级不足态 tooltip
        expect(body).toMatch(/突破石不足/);                                     // 石头不足态 tooltip
        expect(body).toMatch(/已满足突破条件/);                                 // 就绪态 tooltip
        expect(body).not.toContain('breakthrough-btn-skilltree');              // 旧面板头部按钮引用清干净
    });

    it('源码契约：独立确认弹窗三件套存在（open / close / update）+ 确认按钮绑定 attemptBreakthrough，成功才关弹窗', () => {
        // 2026-12-29 game 拆分：三件套在 game-combat-flow.js（挂载形态 P.xxx = function）
        for (const fn of ['openBreakthroughConfirmModal', 'closeBreakthroughConfirmModal', 'updateBreakthroughConfirmModal']) {
            expect(GAME_SRC, fn).toContain(`P.${fn} = function (`);
        }
        const bind = GAME_SRC.match(/bindEvent\('#breakthrough-confirm-btn',[\s\S]*?\}\);/);
        expect(bind, '确认按钮没绑定').not.toBeNull();
        expect(bind[0]).toContain('attemptBreakthrough()');
        expect(bind[0]).toMatch(/closeBreakthroughConfirmModal\(\)/);
    });

    it('源码契约：#breakthrough-btn-skilltree 绑定已删（按钮随面板头部移除，死绑定不留）', () => {
        expect(GAME_SRC).not.toContain("bindEvent('#breakthrough-btn-skilltree'");
    });

    it('源码契约：index.html 有顶部突破按钮 + 独立确认弹窗壳（from/to/requirements/confirm-btn 四 id）', () => {
        const html = norm(read('index.html'));
        expect(html).toMatch(/id="breakthrough-hud-btn"/);
        expect(html).toMatch(/id="breakthrough-confirm-modal"/);
        for (const id of ['breakthrough-confirm-from', 'breakthrough-confirm-to', 'breakthrough-confirm-requirements', 'breakthrough-confirm-btn']) {
            expect(html, id).toContain(`id="${id}"`);
        }
    });

    it('行为：条件不足 → HUD 按钮 disabled + 无高亮 + tooltip 提示缺什么；条件齐 → 亮（hud-top-btn-ready）', () => {
        const g = mkGame(env);
        const els = {};
        const mkEl = () => ({ classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, toggle(c, force) { force ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } }, disabled: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
        for (const id of ['breakthrough-hud-btn', 'breakthrough-requirement-modal']) els[id] = mkEl();
        env.sandbox.document.getElementById = (id) => els[id] || null;
        g.metadata = gameMetadata;
        g.persistentState.player.realm = { currentRealm: 1, currentStage: 4, currentLevel: 1 };
        g.persistentState.resources.breakthroughStones = 0;

        // 等级不够
        let st = g.updateBreakthroughState();
        expect(st.canBreakthrough).toBe(false);
        expect(els['breakthrough-hud-btn'].disabled).toBe(true);
        expect(els['breakthrough-hud-btn'].classList.contains('hud-top-btn-ready')).toBe(false);
        expect(els['breakthrough-hud-btn'].attrs['data-tooltip']).toMatch(/才能突破/);

        // 等级够、石头不够
        g.persistentState.player.realm.currentLevel = 15;      // 炼气4阶 levelCap 15
        st = g.updateBreakthroughState();
        expect(st.hasEnoughLevel).toBe(true);
        expect(els['breakthrough-hud-btn'].attrs['data-tooltip']).toMatch(/突破石不足/);

        // 全齐 → 亮
        g.persistentState.resources.breakthroughStones = 100;
        st = g.updateBreakthroughState();
        expect(st.canBreakthrough).toBe(true);
        expect(els['breakthrough-hud-btn'].disabled).toBe(false);
        expect(els['breakthrough-hud-btn'].classList.contains('hud-top-btn-ready')).toBe(true);
        expect(els['breakthrough-hud-btn'].attrs['data-tooltip']).toMatch(/已满足突破条件/);
    });

    it('行为：确认弹窗打开 → 内容填充 + 按钮按条件亮灰；突破成功 → 弹窗内容同步到新境界，close 正常关窗', () => {
        const g = mkGame(env);
        const els = {};
        const mkEl = () => ({ classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, toggle(c, force) { force ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } }, disabled: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, textContent: '', innerHTML: '' });
        for (const id of ['breakthrough-confirm-modal', 'breakthrough-confirm-from', 'breakthrough-confirm-to', 'breakthrough-confirm-requirements', 'breakthrough-confirm-btn', 'breakthrough-hud-btn', 'breakthrough-requirement-modal']) els[id] = mkEl();
        env.sandbox.document.getElementById = (id) => els[id] || null;
        g.metadata = gameMetadata;
        g.persistentState.player.realm = { currentRealm: 1, currentStage: 4, currentLevel: 15 };
        g.persistentState.resources.breakthroughStones = 100;
        g.persistentState.player.exp = 0;
        g.persistentState.player.maxExp = 100;
        g.calculateTotalLevel = () => 30;
        g.getExpRequiredForLevel = () => 100;
        g.showAlertModal = () => {};
        g.addBattleLog = () => {};
        g.showNotification = () => {};
        g.updateCharacterModal = () => {};
        g.updateSkillTreeModal = () => {};
        g.playBreakthroughFx = () => {};
        g.updateCharacterBodyImage = () => {};
        g.refreshMapDiscovery = () => [];
        g.getLevelDisplay = () => ({ total: 30, inStage: 1, cap: 20 });
        g.mainQuestSystem = { initMainQuest: () => {}, initLevelQuests: () => {} };

        g.openBreakthroughConfirmModal();
        expect(els['breakthrough-confirm-modal'].classList.contains('hidden')).toBe(false);
        expect(els['breakthrough-confirm-from'].textContent).toContain('炼气');
        expect(els['breakthrough-confirm-to'].textContent).toContain('炼气');   // 同境界内突破：4阶(中期) → 5阶(中期)
        expect(els['breakthrough-confirm-btn'].disabled).toBe(false);          // 条件齐 → 按钮亮
        expect(els['breakthrough-confirm-requirements'].innerHTML).toMatch(/fa-check/);

        // 开窗期间突破成功（炼气10阶满 → 跨大境界）→ attemptBreakthrough 内 updateBreakthroughState
        // → 弹窗内容同步到新境界（from 变筑基）
        g.persistentState.player.realm.currentStage = 10;
        g.persistentState.player.realm.currentLevel = 25;                      // 炼气10阶 levelCap 25
        g.persistentState.player.realm.currentRealm = 1;
        g.updateBreakthroughConfirmModal();
        expect(els['breakthrough-confirm-from'].textContent).toContain('炼气');
        expect(els['breakthrough-confirm-to'].textContent).toContain('筑基');
        expect(g.attemptBreakthrough()).toBe(true);
        expect(g.persistentState.player.realm.currentRealm).toBe(2);           // 跨到筑基
        expect(els['breakthrough-confirm-from'].textContent).toContain('筑基');  // ★ 弹窗同步

        g.closeBreakthroughConfirmModal();
        expect(els['breakthrough-confirm-modal'].classList.contains('hidden')).toBe(true);
    });
});

describe('战斗内锁定技能配置（2026-12-29 用户定案：换装走战前，冷却漏勺一并堵上）', () => {
    it('源码契约：battle2d-ui 技能按钮不再绑 contextmenu / 不再调 showSkillSelectionMenu（战斗内只使用不换装）', () => {
        // 取 updateBattleSkillButtons 所在的按钮构建方法切片（含 click 绑定那段）
        const i = B2DUI_SRC.indexOf('左键点击 - 使用技能');
        expect(i).toBeGreaterThan(0);
        const body = B2DUI_SRC.slice(i, i + 400);
        expect(body).not.toMatch(/contextmenu/);
        expect(body).not.toMatch(/showSkillSelectionMenu/);
    });

    it('源码契约：qmap 修炼室建筑 skills action 保留（野外顶部「技能」只管装备配置，升级仍在宗门）', () => {
        expect(QMAP_SRC).toMatch(/f\.action === 'skills'/);
    });
});

describe('独立技能装备配置面板（2026-12-29 用户 report「点击主页面的技能按钮还是旧的界面，没有看到配置界面」）', () => {
    // 根因：#skill-config-btn 只改名没换行为，仍绑 openSkillTreeModal() → 点「技能」
    // 打开的是修炼室面板，「配置界面」不存在。定案：顶部「技能」= 独立配置面板
    // （四槽位 × 已学功法卡，点卡即装备）；修炼升级仍在宗门修炼室（技能树面板）。

    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：#skill-config-btn 绑 openSkillConfigModal（不再直开修炼室面板）', () => {
        const bind = GAME_SRC.match(/bindEvent\('#skill-config-btn',[\s\S]*?\}\);/);
        expect(bind, '#skill-config-btn 没绑定').not.toBeNull();
        expect(bind[0]).toContain('openSkillConfigModal()');
        expect(bind[0]).not.toContain('openSkillTreeModal()');
    });

    it('源码契约：index.html 有独立配置面板壳（modal/close/slots/energy/realm 五 id）；「去修炼」按钮已删（2026-12-29 用户定案：野外不修炼，修炼入口只在宗门地图建筑）', () => {
        const html = norm(read('index.html'));
        expect(html).toMatch(/id="skill-config-modal"/);
        for (const id of ['close-skill-config-modal', 'skill-config-slots', 'skill-config-energy', 'skill-config-realm']) {
            expect(html, id).toContain(`id="${id}"`);
        }
        expect(html).not.toContain('skill-config-goto-tree');   // 去修炼入口不回来
        expect(GAME_SRC).not.toContain("bindEvent('#skill-config-goto-tree'");
    });

    it('源码契约：三件套方法存在 + 装备写 skills.equipped[type]（换装=覆盖）+ 战斗中锁入口', () => {
        // 2026-12-29 game 拆分：三件套在 game-ui-modal.js（挂载形态）
        for (const fn of ['openSkillConfigModal', 'closeSkillConfigModal', 'renderSkillConfigModal', 'equipSkillToSlot']) {
            expect(GAME_SRC, fn).toContain(`P.${fn} = function (`);
        }
        const i = GAME_SRC.indexOf('P.equipSkillToSlot = function (type, skillTreeId)');
        const body = GAME_SRC.slice(i, i + 900);
        expect(body).toMatch(/skills\.equipped\[type\] = skillTreeId/);
        const openBody = GAME_SRC.slice(GAME_SRC.indexOf('P.openSkillConfigModal = function ('), GAME_SRC.indexOf('P.openSkillConfigModal = function (') + 500);
        expect(openBody).toMatch(/inBattle/);   // 战斗中锁入口
    });

    it('行为：renderSkillConfigModal 四槽齐全、已学功法成卡、当前装备标出战；equipSkillToSlot 换装写状态并刷新战斗栏', () => {
        const g = mkGame(env);
        const els = {};
        const mkEl = () => ({ classList: { _s: new Set(), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, toggle(c, force) { force ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } }, disabled: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, textContent: '', innerHTML: '', children: [], appendChild(c) { this.children.push(c); } });
        for (const id of ['skill-config-modal', 'skill-config-slots', 'skill-config-energy', 'skill-config-realm']) els[id] = mkEl();
        // renderSkillConfigModal 里 createElement 出的槽位/卡片对象也要支持 setAttribute / addEventListener
        env.sandbox.document.createElement = () => ({ className: '', style: {}, dataset: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {}, classList: { add() {}, remove() {} }, children: [], appendChild(c) { this.children.push(c); return c; }, innerHTML: '' });
        env.sandbox.document.getElementById = (id) => els[id] || null;
        g.metadata = gameMetadata;
        // 学两门攻击功法 + 一门恢复；装备槽 attack=A
        const realmSkills = gameMetadata.realmSkills;
        g.persistentState.player.skills.levels = {};
        const atk = realmSkills.filter(t => t.type === 'attack').slice(0, 2);
        const rec = realmSkills.find(t => t.type === 'recovery');
        for (const t of [...atk, rec]) g.persistentState.player.skills.levels[t.id] = 1;
        g.persistentState.player.skills.equipped = { attack: atk[0].id, defense: null, recovery: null, special: null };
        g.persistentState.player.energy = 50;
        g.persistentState.player.maxEnergy = 100;
        let battleRefreshed = 0;
        g.updateBattleSkillButtons = () => { battleRefreshed++; };
        g.showNotification = () => {};

        g.renderSkillConfigModal();
        const dump = [];
        const walk = (el) => { dump.push(el.innerHTML || ''); (el.children || []).forEach(walk); };
        walk({ children: els['skill-config-slots'].children, innerHTML: '' });
        const html = dump.join('\n');
        for (const name of ['攻击槽位', '防御槽位', '恢复槽位', '特殊槽位']) expect(html, name).toContain(name);
        expect(html).toContain('✓ 出战中');
        expect(html).toContain('还没有已学的防御功法');     // 空态指路修炼室

        // 换装：attack 槽 A → B
        g.equipSkillToSlot('attack', atk[1].id);
        expect(g.persistentState.player.skills.equipped.attack).toBe(atk[1].id);
        expect(battleRefreshed).toBe(1);                    // 战斗栏即时刷新
        expect(els['skill-config-slots'].children.length).toBeGreaterThan(0);   // 面板重渲染
    });

    it('行为：战斗中 openSkillConfigModal 被锁（提示 + 不开面板）；未学功法不能装备', () => {
        const g = mkGame(env);
        const els = {};
        const mkEl = () => ({ classList: { _s: new Set(['hidden']), add(...c) { c.forEach(x => this._s.add(x)); }, remove(...c) { c.forEach(x => this._s.delete(x)); }, contains(c) { return this._s.has(c); } }, textContent: '', innerHTML: '', children: [], appendChild() {} });
        for (const id of ['skill-config-modal', 'skill-config-slots']) els[id] = mkEl();
        env.sandbox.document.getElementById = (id) => els[id] || null;
        g.metadata = gameMetadata;
        const notes = [];
        g._skillConfigToast = (title, sub) => notes.push(`${title}:${sub}`);

        g.transientState.battle = { inBattle: true };
        g.openSkillConfigModal();
        expect(els['skill-config-modal'].classList.contains('hidden')).toBe(true);   // 没开（hidden 仍在）
        expect(notes.join()).toMatch(/战斗中/);

        g.transientState.battle = { inBattle: false };
        env.sandbox.document.getElementById = (id) => els[id] || null;
        g.persistentState.player.skills.levels = {};
        g.persistentState.player.skills.equipped = { attack: null, defense: null, recovery: null, special: null };
        const someTree = gameMetadata.realmSkills.find(t => t.type === 'attack');
        const notes2 = [];
        g._skillConfigToast = (title) => notes2.push(title);
        g.equipSkillToSlot('attack', someTree.id);
        expect(g.persistentState.player.skills.equipped.attack).toBeNull();          // 未学 → 拒绝
        expect(notes2.join()).toMatch(/还没学会/);
    });
});

describe('战斗选药菜单重排（2026-12-29 用户 report「药水多了后点击弹出一个长长的列表，很难选择」+「药水按钮改成背包图片」）', () => {
    // 根因：菜单每瓶一行不合并——10 瓶同种药水 = 10 行滚动列表。修：同名合并 ×N 徽章 +
    // 图标卡片网格（2 列，6 种药水 = 3 行）；按钮图标换背包 Q 版图（FA 烧瓶降级兜底）。

    let env;
    beforeEach(() => { env = loadRealGame(); });

    it('源码契约：usePotionInBattle 按名字合并（byName Map）+ _potionIconUrl 图标映射 + _showBattlePotionMenu 网格类名', () => {
        const i = GAME_SRC.indexOf('P.usePotionInBattle = function (');
        expect(i).toBeGreaterThan(0);
        const body = GAME_SRC.slice(i, GAME_SRC.indexOf('P._potionIconUrl = function (potion)'));
        expect(body).toMatch(/byName/);                       // 同名合并
        expect(body).toMatch(/count\+\+|count \+= 1/);        // 计数
        expect(GAME_SRC).toMatch(/P\._potionIconUrl = function \(potion\)/);
        expect(GAME_SRC).toMatch(/potion-\$\{key\}-cut\.webp/);   // Q 版药水图
        const menuStart = GAME_SRC.indexOf('P._showBattlePotionMenu = function (items)');
        const menuBody = GAME_SRC.slice(menuStart, GAME_SRC.indexOf('P._consumePotionInBattle = function (potion)'));   // 方法体到下一个方法为止
        expect(menuBody).toMatch(/grid grid-cols-2/);          // 网格
        expect(menuBody).toMatch(/×\$\{it\.count\}/);          // 数量徽章
    });

    it('源码契约：菜单标题实时显示各类用量（2026-12-29 用户「先做没有提醒用了多少」）：heal/energy 已用 N/3 + 本回合已用标记', () => {
        const menuBody = GAME_SRC.slice(GAME_SRC.indexOf('P._showBattlePotionMenu = function (items)'), GAME_SRC.indexOf('P._showBattlePotionMenu = function (items)') + 3200);
        // 战斗内（inBattle）才显示用量行；标题带「本场已用」
        expect(menuBody).toMatch(/本场已用/);
        expect(menuBody).toMatch(/potionsUsed/);
        // 卡片副行显示该类剩余场限（「本场还能喝 N」）
        expect(menuBody).toMatch(/left\d*/);
    });

    it('源码契约：药水按钮换背包图（q-potion-btn-img + dock-inventory-cut.webp），FA 烧瓶 onerror 降级兜底；「去修炼」入口已删', () => {
        expect(B2DUI_SRC).toMatch(/q-potion-btn-img/);
        expect(B2DUI_SRC).toContain('Images/qstyle/dock-inventory-cut.webp');
        expect(B2DUI_SRC).toMatch(/potionImg\.onerror/);       // 404 → FA 回来
    });

    it('行为：同名 3 瓶合并成 1 项 ×3；_consumePotionInBattle 消耗后背包少一瓶', () => {
        const g = mkGame(env);
        const mkPotion = (name, effect) => ({ name, description: '测试药水', type: 'consumable', effect, value: 0.5 });
        g.persistentState.player.inventory = [mkPotion('生命药水', 'heal'), mkPotion('生命药水', 'heal'), mkPotion('生命药水', 'heal'), mkPotion('灵力药水', 'energy')];
        g.transientState.battle = { inBattle: false, battleLog: [], potionsUsed: { heal: 0, energy: 0 } };
        g.useConsumable = () => {};

        // 合并口径（usePotion 与 usePotionInBattle 同一份逻辑，直接验证 usePotion 传给菜单的 items）
        const captured = [];
        g._showNonBattlePotionMenu = (items) => captured.push(...items);
        g.usePotion();
        expect(captured).toHaveLength(2);                      // 4 瓶 → 2 种
        const heal = captured.find(it => it.name === '生命药水');
        expect(heal.count).toBe(3);

        // 消耗：从背包移除一瓶
        const before = g.persistentState.player.inventory.length;
        g._consumePotionInBattle(captured[0].potion);
        expect(g.persistentState.player.inventory.length).toBe(before - 1);
    });

    it('行为：战斗中 heal 用满 3 瓶 → 第 4 次菜单里该项置灰；非战斗消耗不受场限', () => {
        const g = mkGame(env);
        const mkPotion = (name, effect) => ({ name, description: '', type: 'consumable', effect, value: 0.5 });
        g.persistentState.player.inventory = [mkPotion('生命药水', 'heal')];
        g.transientState.battle = { inBattle: true, battleLog: [], potionsUsed: { heal: 3, energy: 0, healThisTurn: true } };
        g.useConsumable = () => {};
        g.addBattleLog = () => {};

        // 战斗内：已用满 → 消耗被拒
        const before = g.persistentState.player.inventory.length;
        g._consumePotionInBattle(g.persistentState.player.inventory[0]);
        expect(g.persistentState.player.inventory.length).toBe(before);   // 没消耗

        // 非战斗：不受场限
        g.transientState.battle.inBattle = false;
        g.transientState.battle.potionsUsed = { heal: 3, energy: 0, healThisTurn: true };
        g._consumePotionInBattle(g.persistentState.player.inventory[0]);
        expect(g.persistentState.player.inventory.length).toBe(before - 1);   // 消耗成功
    });
});

describe('buff 药水回合制改造（2026-12-29 用户定案「使用了一次就应该等失效之后才可以玩家使用，应该改为回合制生效，重复使用提示无法叠加使用；幸运药水也要改描述」）', () => {
    // 旧机制三宗罪：①「30 秒」是现实时间不是回合数（回合制游戏里手快=亏）；②重复喝只是刷新
    // 30 秒（无提示，玩家不知道没叠加）；③幸运药水战斗中喝了没任何作用（luck 只影响战后掉落，
    // 30 秒内打不完 = 白喝，陷阱道具）。
    // 新机制：attack/defense/speed = 单一增益槽 + 持续 5 回合（_beginCombatTurn 递减，到 0 回收）；
    // luck = 整场掉落增幅（战斗结束结算掉落时生效，占增益槽到战斗结束）；buff 期间重复使用 →
    // 提示「无法叠加」不消耗；战斗外禁用（伤害只有回合内成立）。

    let env;
    beforeEach(() => { env = loadRealGame({ files: ['combatlogic.js'] }); });

    it('红①：源码契约——useConsumable 的 buff 分支不再有 setTimeout/30秒，改走 _applyPotionBuff', () => {
        const start = GAME_SRC.indexOf('P.useConsumable = function (item)');
        const end = GAME_SRC.indexOf('P._applyPotionBuff = function (potion)');
        expect(end, '_applyPotionBuff 方法应存在').toBeGreaterThan(start);
        const body = GAME_SRC.slice(start, end);
        expect(body).not.toMatch(/setTimeout/);            // 现实秒计时器退场
        expect(body).not.toMatch(/30000/);                 // 30 秒常量退场
        expect(body).toMatch(/_applyPotionBuff/);           // 统一入口
        expect(GAME_SRC).toMatch(/POTION_BUFF_TURNS = 5/);  // 回合时长常量
    });

    it('红②：行为——attack buff 持续 5 回合，每玩家回合 -1，第 6 回合开始时失效；期间属性已提升', () => {
        const g = mkGame(env);
        const potion = { name: '攻击药水', description: '', type: 'consumable', effect: 'attack', value: 0.2 };
        const p = g.persistentState.player;
        g.transientState.battle = { inBattle: true, battleLog: [], potionsUsed: null };
        g.persistentState.player.inventory = [];
        p.attack = 100;
        g.addBattleLog = () => {};
        g.updateUI = () => {};
        g._skillConfigToast = () => {};

        g._consumePotionInBattle(potion);
        expect(p.attack).toBe(120);                        // 立即生效
        expect(p.tempAttack).toBe(20);                     // 增益增量记账
        expect(p.buffPotion.turns).toBe(5);                // 5 回合

        // 回合推进 ×4：还在持续
        for (let t = 4; t > 0; t--) {
            g._beginCombatTurn({});                        // 默认 tickSkillCooldown=true 路径
            expect(p.buffPotion.turns).toBe(t);
            expect(p.attack).toBe(120);
        }
        // 第 5 次回合推进：到期 → 立即回收（槽位清空、属性回归）
        g._beginCombatTurn({});
        expect(p.buffPotion).toBeUndefined();              // 槽位清空
        expect(p.attack).toBe(100);                        // 属性回到基础
        expect(p.tempAttack).toBeNull();
        // 再推进也不复活
        g._beginCombatTurn({});
        expect(p.buffPotion).toBeUndefined();
        expect(p.attack).toBe(100);
    });

    it('红③：行为——增益期间重复使用同类/异类 buff 药 → 提示「无法叠加」不消耗', () => {
        const g = mkGame(env);
        const p = g.persistentState.player;
        const atk = { name: '攻击药水', description: '', type: 'consumable', effect: 'attack', value: 0.2 };
        const def = { name: '防御药水', description: '', type: 'consumable', effect: 'defense', value: 0.2 };
        g.transientState.battle = { inBattle: true, battleLog: [], potionsUsed: null };
        g.persistentState.player.inventory = [];
        p.attack = 100; p.defense = 50;
        g.addBattleLog = () => {};
        g.updateUI = () => {};
        const notes = [];
        g._skillConfigToast = (t, s) => notes.push(`${t}|${s}`);

        g._consumePotionInBattle(atk);   // 第一瓶：inventory 为空也照样上 buff（buff 分支不依赖背包计数）
        const inv = g.persistentState.player.inventory;
        inv.push(atk);
        const n0 = inv.length;
        g._consumePotionInBattle(atk);                     // 同类重复
        expect(inv.length).toBe(n0);                       // 不消耗
        expect(notes.join()).toMatch(/无法叠加/);
        expect(p.attack).toBe(120);                        // 数值没被「刷新」也没被重算

        g._consumePotionInBattle(def);                     // 异类也拒（单一增益槽）
        expect(inv.length).toBe(n0);                       // 不消耗
        expect(p.defense).toBe(50);                        // 防御没被加成
        expect(notes.join()).toMatch(/无法叠加/);
    });

    it('红④：行为——luck 药战斗内使用走增益槽（+20% 生效），商店描述改「战后掉落」口径', () => {
        const g = mkGame(env);
        const p = g.persistentState.player;
        const luck = { name: '幸运药水', description: '临时提升20%幸运，持续30秒', type: 'consumable', effect: 'luck', value: 0.2 };
        g.transientState.battle = { inBattle: true, battleLog: [], potionsUsed: null };
        g.persistentState.player.inventory = [];
        p.luck = 30;
        g.addBattleLog = () => {};
        g.updateUI = () => {};
        g._skillConfigToast = () => {};

        g._consumePotionInBattle(luck);                    // 走增益槽
        expect(p.tempLuck).toBe(6);                        // 增益增量记账
        expect(p.luck).toBe(36);                           // +20%
        // 商店描述改口径：不再承诺「战斗中提升幸运 30 秒」，改整场掉落增幅
        const meta = JSON.stringify(gameMetadata);
        expect(meta).toMatch(/战利品/);
        expect(meta).not.toMatch(/临时提升20%幸运/);
    });

    it('红⑤：行为——buff 药战斗外不可用（提示指回战斗），不写增益槽', () => {
        const g = mkGame(env);
        const p = g.persistentState.player;
        const atk = { name: '攻击药水', description: '', type: 'consumable', effect: 'attack', value: 0.2 };
        g.transientState.battle = { inBattle: false, battleLog: [], potionsUsed: null };
        g.persistentState.player.inventory = [atk];
        p.attack = 100;
        g.addBattleLog = () => {};
        g.updateUI = () => {};
        const notes = [];
        g._skillConfigToast = (t, s) => notes.push(`${t}|${s}`);

        g.persistentState.player.inventory = [atk];
        g._consumePotionInBattle(atk);
        expect(g.persistentState.player.inventory.length).toBe(1);   // 不消耗
        expect(p.attack).toBe(100);                                  // 无加成
        expect(p.tempAttack).toBeUndefined();
        expect(notes.join()).toMatch(/战斗/);
    });
});
