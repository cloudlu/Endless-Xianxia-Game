/**
 * dungeon.js —— 真实 DungeonSystem（vm 加载 dungeon.js）+ 收尾时经由的真实 combatlogic.js / game.js
 *
 * 命名规则：测试文件与被测源码同名（docs/开发流程.md §9）。
 * 2026-12-16 之前分散在 tests/dungeon/dungeonCompletion.test.js + regression/dungeonVipAttempts / dungeonQmapScene，现合并。
 * dungeonCompletion 里「closeBattleModal 自身的顺序」那块测的是 combatlogic.js，已移到 tests/combat/combatlogic.test.js。
 *
 * 加载方式：dungeon.js 顶层只有 class 声明，用 loadRealGame 的沙箱（已含 game.js / combatlogic.js / map.js + 空 DOM）
 * 追加一行 `this.DungeonSystem = DungeonSystem` 取类。只在边界打桩：audioSystem / DOM / 奖励发放。
 *
 * 这里锁住的 bug（每组都做了反向验证：把 bug 放回去必红）：
 *   1. VIP 副本次数表只列到 VIP 10：VIP 11/12 走 `limits[vip] || 3` 回退到 3 次/天。改为「超出表取最高档」。
 *   2. 副本战斗把 2D 卷轴地图壳（qmap）当战斗场景复用：qmap 壳 isSceneReady=true → 直接拿它建网格 →
 *      `this._scene.getUniqueId is not a function`，表现为"偶次进副本崩"。契约：mapScene 有、battleScene 没有 → createBattleScene。
 *   3. 副本结束三个 bug（2026-03）：战斗音乐不停 / inBattle 不复位 / 探索地图不恢复。修复在 closeBattleModal，
 *      这里锁的是「completeDungeon / exitDungeon 必须经由 game.closeBattleModal() 收尾」。
 *   4. 副本精英 / BOSS 没立绘 + 属性落默认值（2026-12-20 玩家 report）：generateDungeonEnemy 按全名查 enemyTypes，
 *      调用方传的是「精英xxx」→ 查不到 → id 退化为名字 → ENEMY_ART 无 → 几何占位。改为剥前缀再查。
 *
 * 分块：getMaxAttempts ｜ startNextBattle 场景选择 ｜ 收尾路径 ｜ 精英整池随机 ｜ 副本怪立绘 / 属性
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
    sandbox.Audio = class { constructor(src) { this.src = src; } play() { return Promise.resolve(); } pause() {} };   // dungeon.js 构造函数里 new Audio(...)
    vm.runInContext(DUNGEON_SRC + '\nthis.DungeonSystem = DungeonSystem;', sandbox, { filename: 'dungeon.js' });
    return { Game, DungeonSystem: vm.runInContext('DungeonSystem', sandbox), sandbox };
}

/** 记录式 DOM：只有 classList.add / remove / firstChild / removeChild，记录每次操作。挂到 vm sandbox（源码在 sandbox 里跑，不走宿主 globalThis） */
function fakeDom(sandbox, ids) {
    const els = Object.fromEntries(ids.map(id => {
        const el = { id, hidden: false, ops: [], children: [], firstChild: null, textContent: '',
            classList: { add: (...c) => { el.ops.push(['add', ...c]); if (c.includes('hidden')) el.hidden = true; }, remove: (...c) => { el.ops.push(['remove', ...c]); if (c.includes('hidden')) el.hidden = false; } },
            removeChild(c) { el.ops.push(['removeChild', c]); el.children = el.children.filter(x => x !== c); el.firstChild = el.children[0] || null; return c; } };
        return [id, el];
    }));
    sandbox.document = { getElementById: vi.fn((id) => els[id] || null) };
    return els;
}

/** 真实 game 原型 + 最小状态；边界打桩（audioSystem / restoreMapScene / DOM 走 sandbox） */
function mkGame(Game, { inBattle = true } = {}) {
    const g = createGameInstance(Game);
    g.transientState = { battle: { inBattle, isPlayerTurn: true, turnCount: 3 }, enemy: { name: 'BOSS', hp: 0, maxHp: 100 }, enemies: [{ hp: 0 }], pets: [] };
    g.persistentState = { player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100 } };
    g.audioSystem = { stopBattleMusic: vi.fn() };
    g.restoreMapScene = vi.fn();
    g.hideBattleTooltip = vi.fn();
    g.clearBattleStates = vi.fn(() => { g.transientState.pets = []; g.transientState.enemies = []; });
    g._disposeSceneShells = vi.fn(() => { g.battleScene = null; });
    g.battleScene = { engine: { dispose: vi.fn() }, _b2d: true };
    g.showNotification = vi.fn();
    g.showDungeonList = vi.fn();
    g.showDungeonComplete = vi.fn();
    return g;
}

/** 真实 DungeonSystem，副本流程里的奖励 / 次数 / 音乐打桩（不是本块的被测对象） */
function mkDungeon(DungeonSystem, game) {
    const d = new DungeonSystem(game);
    Object.assign(d, {
        currentDungeon: 'spirit_stone_mine', currentDifficulty: 'normal', currentEnemyIndex: 4,
        enemyQueue: [{}, {}, {}, {}, { name: '尾怪' }], playerStateBackup: { hp: 100 },
    });
    for (const m of ['consumeAttempt', 'calculateReward', 'giveReward', 'checkFirstClearBonus', 'markDungeonCleared', 'restorePlayerState']) d[m] = vi.fn();
    d.calculateReward = vi.fn(() => ({ spiritStones: 10 }));
    d.stopAllDungeonMusic = vi.fn();
    return d;
}

// ==================== 副本精英从整个 enemy_types 随机（2026-12-19 图鉴 key 可达 · 建议.md §3.2）====================
// 原来 精英 固定 = enemy_types[0]：每个副本 enemy_types[1..] 的「xxx_elite」图鉴格永远点不亮（4 个副本共 9 条）。
// 改成随机后每个敌种都能当精英；同时副本体验变好（每次精英不一样）。
describe('副本 · 精英从 enemy_types 整池随机（图鉴精英 key 可达）', () => {
    const TYPES = ['矿石怪', '石巨人', '矿工幽灵'];
    const mkDungeonForGen = (Game, DungeonSystem) => {
        const g = createGameInstance(Game);
        g.calculateTotalLevel = () => 20;
        g.metadata = { enemyTypes: [], resourceDungeons: { spirit_stone_mine: { name: '灵石矿洞', enemy_types: TYPES, boss_type: '精英石巨人' } } };
        const d = new DungeonSystem(g);
        d.getDungeonConfig = () => ({ enemy_types: TYPES, boss_type: '精英石巨人' });
        d.getDifficultyConfig = () => ({ enemies: 3 });
        return d;
    };

    // generateEnemyQueue 返回完整敌人对象（isElite / baseName）；精英的 baseName = 去「精英」前缀
    const eliteBaseNames = (queue) => queue.filter(e => e.isElite).map(e => e.baseName);

    it('generateEnemyQueue：中等 / 困难的精英 baseName 可能是 enemy_types 里的任意一个（不再是固定的 [0]）', () => {
        const { Game, DungeonSystem } = loadDungeon();
        const d = mkDungeonForGen(Game, DungeonSystem);
        const seen = new Set();
        for (let i = 0; i < 40; i++) {
            const q = d.generateEnemyQueue('spirit_stone_mine', 'medium');
            const elites = eliteBaseNames(q);
            expect(elites).toHaveLength(1);
            seen.add(elites[0]);
        }
        expect([...seen].sort()).toEqual([...TYPES].sort());   // 40 次至少每个都出现过一次（3 选 1，概率 (1-(2/3)^40)^3 ≈ 1）
    });

    it('generateWaveEnemies：最后一波的精英也从整池随机（返回完整敌人对象）', () => {
        const { Game, DungeonSystem } = loadDungeon();
        const d = mkDungeonForGen(Game, DungeonSystem);
        const seen = new Set();
        for (let i = 0; i < 40; i++) {
            const q = d.generateWaveEnemies('spirit_stone_mine', 'hard', true);
            const elites = eliteBaseNames(q);
            expect(elites).toHaveLength(1);
            seen.add(elites[0]);
        }
        expect([...seen].sort()).toEqual([...TYPES].sort());
    });

    it('精英的 name 带前缀、baseName 是去前缀的名字（图鉴 key = baseName + "_elite"）', () => {
        const { Game, DungeonSystem } = loadDungeon();
        const d = mkDungeonForGen(Game, DungeonSystem);
        const q = d.generateEnemyQueue('spirit_stone_mine', 'hard');
        for (const e of q) {
            if (e.isElite) {
                expect(e.name.startsWith('精英')).toBe(true);
                expect(TYPES).toContain(e.baseName);
                expect(e.baseName).not.toMatch(/^精英/);
            }
        }
    });

    it('简单难度没有精英（不变）', () => {
        const { Game, DungeonSystem } = loadDungeon();
        const d = mkDungeonForGen(Game, DungeonSystem);
        expect(eliteBaseNames(d.generateEnemyQueue('spirit_stone_mine', 'easy'))).toHaveLength(0);
    });
});

// ==================== 精英排位（2026-12-24 玩家 report「第 4 只怪是精英、第 5 只是普通怪」）====================
// 旧规则 medium/hard 一律精英放倒数第二：hard 有 BOSS 压尾（…精英 BOSS）难度递增合理；
// medium 没有 BOSS，末位落了只普通怪收尾——打完精英再补一只弱怪，难度倒挂（虎头蛇尾）。
// 新规则：medium（无 BOSS）精英移末位压轴；hard 保持精英倒数第二 + BOSS 末位。悟道秘境波次制（generateWaveEnemies）同改。
describe('副本 · 精英排位：medium 精英末位压轴（无 BOSS 收尾普通怪），hard 不变（玩家 report 难度倒挂）', () => {
    const TYPES = ['矿石怪', '石巨人', '矿工幽灵'];
    // getDifficultyConfig 按 difficulty 返回真实配置的数量（game-metadata.js：medium 5 / hard 7）
    const mkForQueue = (Game, DungeonSystem) => {
        const g = createGameInstance(Game);
        g.calculateTotalLevel = () => 20;
        g.metadata = { enemyTypes: [], resourceDungeons: { spirit_stone_mine: { name: '灵石矿洞', enemy_types: TYPES, boss_type: '精英石巨人' } } };
        const d = new DungeonSystem(g);
        d.getDungeonConfig = () => ({ enemy_types: TYPES, boss_type: '精英石巨人' });
        d.getDifficultyConfig = (id, diff) => ({ enemies: diff === 'easy' ? 3 : diff === 'medium' ? 5 : 7 });
        return d;
    };

    it('generateEnemyQueue medium 5 只：末位是精英、前 4 只全普通——不再普通怪收尾', () => {
        const { Game, DungeonSystem } = loadDungeon();
        const d = mkForQueue(Game, DungeonSystem);
        for (let i = 0; i < 10; i++) {
            const q = d.generateEnemyQueue('spirit_stone_mine', 'medium');
            expect(q).toHaveLength(5);
            expect(q[4].isElite, 'medium 末位应是精英压轴').toBe(true);
            expect(q.filter(e => e.isElite)).toHaveLength(1);
            expect(q.slice(0, 4).every(e => !e.isElite && !e.isBoss)).toBe(true);
        }
    });

    it('generateEnemyQueue hard 7 只：精英倒数第二、末位 BOSS（排布不变）', () => {
        const { Game, DungeonSystem } = loadDungeon();
        const d = mkForQueue(Game, DungeonSystem);
        const q = d.generateEnemyQueue('spirit_stone_mine', 'hard');
        expect(q).toHaveLength(7);
        expect(q[6].isBoss).toBe(true);
        expect(q[5].isElite).toBe(true);
        expect(q.filter(e => e.isElite)).toHaveLength(1);
        expect(q.slice(0, 5).every(e => !e.isElite && !e.isBoss)).toBe(true);
    });

    it('generateWaveEnemies medium 最后一波：末位精英（波次制同改；easy / hard 波次排布不变）', () => {
        const { Game, DungeonSystem } = loadDungeon();
        const d = mkForQueue(Game, DungeonSystem);
        // 波次每波数量硬编码（easy 2 / medium 3 / hard 4），不走 getDifficultyConfig
        const w = d.generateWaveEnemies('spirit_stone_mine', 'medium', true);
        expect(w).toHaveLength(3);
        expect(w[2].isElite, 'medium 最后一波末位应是精英').toBe(true);
        expect(w.filter(e => e.isElite)).toHaveLength(1);
        // hard：精英倒数第二、末位 BOSS
        const h = d.generateWaveEnemies('spirit_stone_mine', 'hard', true);
        expect(h).toHaveLength(4);
        expect(h[3].isBoss).toBe(true);
        expect(h[2].isElite).toBe(true);
        // easy / 非最后一波：无精英
        const elites = (q) => q.filter(e => e.isElite);
        expect(elites(d.generateWaveEnemies('spirit_stone_mine', 'easy', true))).toHaveLength(0);
        expect(elites(d.generateWaveEnemies('spirit_stone_mine', 'medium', false))).toHaveLength(0);
    });
});

// ==================== 副本怪物立绘 / 属性（2026-12-20 玩家 report「有部分怪物没有图片」· 含副本）====================
// generateDungeonEnemy 按 enemy.name 精确查 enemyTypes，但调用方传进来的是「精英xxx」（L316 / L998 拼）——
// enemyTypes 里没有叫「精英xxx」的行 → selectedEnemyType 为空 → console.warn + 默认属性（HP 50 / 攻 10 / 防 5，
// 比同波普通怪还弱）+ id 退化为名字 → ENEMY_ART['精英矿石怪'] 查不到 → 立绘是几何占位。
// 这里用真实 metadata + 真实 ENEMY_ART（和玩家看到的一致），遍历 4 本 × 3 难度 × 两种生成入口。
describe('副本 · 每只怪都能查到 enemyTypes 行 → 有立绘、属性不落默认值（玩家 report：副本怪没图）', () => {
    const loadReal = () => {
        const { Game, DungeonSystem, sandbox } = loadDungeon();
        const g = createGameInstance(Game);
        g.metadata = gameMetadata;
        g.calculateTotalLevel = () => 20;
        const d = new DungeonSystem(g);
        return { g, d, sandbox, enemyUrl: sandbox.QArt.enemyUrl, ENEMY_ART: sandbox.QArt.ENEMY_ART };
    };
    // 真实 boss_type 「精英石巨人」是 enemyTypes 里的合法名字（id = elite_stone_giant，有图）；别被前缀误导
    const REAL = gameMetadata.resourceDungeons;

    it('前置：真实 4 本的 enemy_types / boss_type 都是 enemyTypes 里的名字，且 id 都在 ENEMY_ART（配置自洽）', () => {
        const { ENEMY_ART } = loadReal();
        for (const [id, cfg] of Object.entries(REAL)) {
            for (const n of [...cfg.enemy_types, cfg.boss_type]) {
                const row = gameMetadata.enemyTypes.find(e => e.name === n);
                expect(row, `${id} 引用了不存在的怪「${n}」`).toBeTruthy();
                expect(ENEMY_ART[row.id], `「${n}」(${row.id}) 没登记 ENEMY_ART`).toBeTruthy();
            }
        }
    });

    it('generateDungeonEnemy：精英「精英xxx」能查到 enemyTypes 行——id = enemyTypes.id（有立绘）、属性走 EnemyScaling(kind=elite) × 难度', () => {
        const { d, enemyUrl, sandbox } = loadReal();
        const row = gameMetadata.enemyTypes.find(e => e.name === '矿石怪');
        const e = d.generateDungeonEnemy({ type: 'elite', name: '精英矿石怪', level: 20, scale: 2.0 }, 'medium', REAL['spirit_stone_mine'].enemy_types);
        expect(e.id).toBe(row.id);
        expect(e.baseName).toBe('矿石怪');
        expect(enemyUrl(e), `ENEMY_ART 没登记 ${e.id}`).toBeTruthy();
        // 2026-12-20 平衡重构：属性 = 同级标准玩家 × 精英系数 × 种族档，与 baseAttack 无关（同一算式用真实 EnemyScaling 复算）
        const E = sandbox.window.EnemyScaling;
        const pool = REAL['spirit_stone_mine'].enemy_types.map(n => gameMetadata.enemyTypes.find(e => e.name === n));
        const s = E.scaleEnemy(row, 20, 'elite', pool, gameMetadata.realmConfig);
        expect(e.attack).toBe(s.attack);   // medium ×1.0
        expect(e.hp).toBe(s.hp);
        expect(e.defense).toBe(s.defense);
        // 旧默认值是攻 10；现在精英攻是同级标准玩家的 0.9 倍（矿石怪种族档见 tier）
        const P = E.standardPlayerStats(20, gameMetadata.realmConfig);
        expect(e.attack).toBeGreaterThan(P.attack * 0.7);
    });

    it('generateDungeonEnemy：BOSS「精英石巨人」（boss_type 本身就带「精英」二字）也能查到——不再落默认属性', () => {
        const { d, enemyUrl, sandbox } = loadReal();
        const row = gameMetadata.enemyTypes.find(e => e.name === '精英石巨人');
        const e = d.generateDungeonEnemy({ type: 'boss', name: '精英石巨人', level: 22, scale: 3.0 }, 'hard', REAL['spirit_stone_mine'].enemy_types);
        expect(e.id).toBe(row.id);
        expect(enemyUrl(e)).toBeTruthy();
        // 2026-12-28：loadRealGame 沙箱补加载 CombatEngine 后（对齐浏览器脚本顺序），normalizeByPowerDefault
        // 真实执行（window.CombatEngine 在 → 归一化生效，浏览器一直如此）——期望值用同一条链复算：
        // scaleEnemy → hard ×1.5 → normalizeByPowerDefault（getPlayerPowerProfile mock 后走裸装同级玩家 → 不变）。
        const E = sandbox.window.EnemyScaling;
        const pool = REAL['spirit_stone_mine'].enemy_types.map(n => gameMetadata.enemyTypes.find(e => e.name === n));
        const s = E.scaleEnemy(row, 22, 'boss', pool, gameMetadata.realmConfig);
        const norm = E.normalizeByPowerDefault(
            { ...s, hp: Math.floor(s.hp * 1.5), attack: Math.floor(s.attack * 1.5), defense: s.defense },
            22,
            typeof d.game.getPlayerPowerProfile === 'function' ? d.game.getPlayerPowerProfile() : null,
            gameMetadata.realmConfig
        );
        expect(e.attack).toBe(norm.attack);   // hard ×1.5 → 归一化
        expect(e.hp).toBe(norm.hp);
        // 旧 typeMod（BOSS ×5）已删：BOSS 攻 ≈ 玩家攻 × 0.75 × 1.5，不是 ×5 的 6 倍攻
        const P = E.standardPlayerStats(22, gameMetadata.realmConfig);
        expect(e.attack).toBeLessThan(P.attack * 2);
    });

    it('歧义：精英抽到「石巨人」→「精英石巨人」和 boss_type「精英石巨人」同名，但必须是两行不同的怪（精英 = stone_giant，BOSS = elite_stone_giant）', () => {
        const { d } = loadReal();
        const stoneGiant = gameMetadata.enemyTypes.find(e => e.name === '石巨人');
        const eliteStoneGiant = gameMetadata.enemyTypes.find(e => e.name === '精英石巨人');
        expect(stoneGiant.id).not.toBe(eliteStoneGiant.id);   // 前置：确实是两行
        const elite = d.generateDungeonEnemy({ type: 'elite', name: '精英石巨人', level: 20, scale: 2.0 }, 'medium');
        expect(elite.id).toBe(stoneGiant.id);
        expect(elite.baseName).toBe('石巨人');
        expect(elite.name).toBe('精英石巨人');                   // 拼一次，不双前缀
        const boss = d.generateDungeonEnemy({ type: 'boss', name: '精英石巨人', level: 22, scale: 3.0 }, 'hard');
        expect(boss.id).toBe(eliteStoneGiant.id);
        expect(boss.baseName).toBe('精英石巨人');
        expect(boss.name).toBe('BOSS精英石巨人');
    });

    it('战斗字段：副本怪必须带 accuracy/dodgeRate/criticalRate（2026-12-29 玩家 report「悟道秘境敌人打不到玩家」）——波次链 { ...context, enemy } 直接用原始对象，缺 accuracy → NaN → 永远 miss', () => {
        const { d, sandbox } = loadReal();
        // 4 本 × 3 难度 × 单挑队列 + 波次队列：每只怪都要有数值型战斗字段
        const dungeons = gameMetadata.resourceDungeons;
        let count = 0;
        for (const [id, cfg] of Object.entries(dungeons)) {
            for (const diff of ['easy', 'medium', 'hard']) {
                for (const e of d.generateEnemyQueue(id, diff)) {
                    expect(typeof e.accuracy, `${id}/${diff} 单挑怪 ${e.name}.accuracy`).toBe('number');
                    expect(e.accuracy, `${e.name}.accuracy 应在 5~100`).toBeGreaterThanOrEqual(5);
                    expect(e.accuracy).toBeLessThanOrEqual(100);
                    expect(typeof e.dodgeRate, `${e.name}.dodgeRate`).toBe('number');
                    expect(typeof e.criticalRate, `${e.name}.criticalRate`).toBe('number');
                    count++;
                }
                for (const e of d.generateWaveEnemies(id, diff, true)) {
                    expect(typeof e.accuracy, `${id}/${diff} 波次怪 ${e.name}.accuracy`).toBe('number');
                    expect(typeof e.dodgeRate, `${e.name}.dodgeRate`).toBe('number');
                    count++;
                }
            }
        }
        expect(count, '覆盖怪数应 > 50').toBeGreaterThan(50);

        // 端到端：原始对象（波次链的 singleContext.enemy 形状）直接喂真实引擎，不再恒 miss
        const CE = sandbox.window.CombatEngine;
        const wave = d.generateWaveEnemies('exp_dungeon', 'easy', false);
        const ctx = { player: { accuracy: 0.9, dodgeRate: 0.03, defense: 20, hp: 100, maxHp: 100, dodgeActive: false, tenacity: 0 }, enemy: wave[0], config: {} };
        let hits = 0;
        for (let i = 0; i < 100; i++) {
            if (CE.calculateEnemyAttack(ctx).data.isHit) hits++;
        }
        expect(hits, '100 次敌人攻击应能命中（修复前 0/200）').toBeGreaterThan(50);
    });

    it('真实 4 本 × 3 难度：generateEnemyQueue + generateWaveEnemies 产出的每只怪都有立绘（enemyUrl 非 null）、id 在 ENEMY_ART', () => {
        const { d, enemyUrl } = loadReal();
        for (const id of Object.keys(REAL)) {
            for (const diff of ['easy', 'medium', 'hard']) {
                const queues = [d.generateEnemyQueue(id, diff), d.generateWaveEnemies(id, diff, true), d.generateWaveEnemies(id, diff, false)];
                for (const q of queues) {
                    expect(q.length).toBeGreaterThan(0);
                    for (const e of q) {
                        expect(enemyUrl(e), `${id}/${diff}: 「${e.name}」id=${e.id} 没有立绘`).toBeTruthy();
                        // 「BOSS精英石巨人」是合法的（boss_type 本名就叫精英石巨人，地图侧同名同规则）；只有重复前缀才是 bug
                        expect(e.name, `${id}/${diff}: 名字被拼了双前缀`).not.toMatch(/^(精英精英|BOSSBOSS)/);
                    }
                }
            }
        }
    });

    it('真的查不到（名字不在 enemyTypes）时才 console.warn + id 退化为名字——契约保留；但属性按同级标准玩家算（2026-12-20 前落默认 HP 50 / 攻 10，进副本就是白给）', () => {
        const { d, sandbox } = loadReal();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const e = d.generateDungeonEnemy({ type: 'normal', name: '不存在的怪', level: 20, scale: 1 }, 'medium');
        expect(warn).toHaveBeenCalledTimes(1);
        expect(e.id).toBe('不存在的怪');
        const E = sandbox.window.EnemyScaling;
        const P = E.standardPlayerStats(20, gameMetadata.realmConfig);
        expect(e.attack).toBe(Math.floor(P.attack * 1.3));     // normal 系数 atk 1.3 × mid 档
        expect(e.hp).toBe(Math.floor(P.maxHp * 0.25));
        warn.mockRestore();
    });
});

// ==================== 来源：regression/dungeonVipAttempts.test.js ====================
describe('DungeonSystem.getMaxAttempts', () => {
    const { DungeonSystem } = loadDungeon();
    const getMax = (vip) => DungeonSystem.prototype.getMaxAttempts.call({}, vip);

    it('VIP 0–12 每一级都有明确配置，且随等级单调不减', () => {
        const table = [];
        for (let v = 0; v <= 12; v++) table.push(getMax(v));
        expect(table.every(n => Number.isInteger(n) && n > 0)).toBe(true);
        for (let v = 1; v <= 12; v++) {
            expect(table[v], `VIP ${v} 不应少于 VIP ${v - 1}`).toBeGreaterThanOrEqual(table[v - 1]);
        }
    });

    it('VIP 11 / 12 不再回退到 3 次（修复前为 3）', () => {
        expect(getMax(11)).toBeGreaterThanOrEqual(20);
        expect(getMax(12)).toBeGreaterThanOrEqual(20);
    });

    it('超出表的等级取最高档，而不是最低档', () => {
        expect(getMax(13)).toBe(getMax(12));
        expect(getMax(99)).toBe(getMax(12));
    });
});

// ==================== 副本旧 wav 死资产清理（2026-12-28） ====================
// MapBgm（2026-12-22 合并）接管副本战斗曲后，dungeon_*.wav 4 首只剩「MapBgm 未加载」的兜底——
// 但浏览器里 MapBgm 永远加载（index.html 有脚本标签），兜底场景在真实玩家路径上 0%，
// 4 个 Audio 对象白构造 + 4 首 wav（各 2.5MB）白下载。2026-12-28 删除整链：
// initDungeonMusic / dungeonMusic 字段 / 旧行为分支 / 4 wav / generate-dungeon-music.js。
// 契约：playDungeonMusic(dungeonId) = 纯停歌方法（dungeonId 参数保留，调用点不动），
// **任何情况下不播本地 wav**——副本曲只归 MapBgm（未加载 = 静默，宁缺不叠音）。
describe('DungeonSystem.playDungeonMusic：副本曲只归 MapBgm，本地 wav 死资产已删', () => {
    const { Game, DungeonSystem, sandbox } = loadDungeon();
    sandbox.window = sandbox;
    const rec = () => ({ play: vi.fn(() => Promise.resolve()), pause: vi.fn(), currentTime: 5, loop: true, volume: 0.5 });
    const mkD = () => {
        const d = new DungeonSystem(createGameInstance(Game));
        d.dungeonMusic = { spirit_stone_mine: rec(), herb_garden: rec(), iron_mine: rec(), exp_dungeon: rec() };
        return d;
    };

    it('任何情况下不播本地 wav：MapBgm 在 → 停全部 + 不播；MapBgm 不在 → 也不播（宁缺不叠音）', () => {
        sandbox.MapBgm = class {};
        const d = mkD();
        d.playDungeonMusic('herb_garden');
        for (const [id, m] of Object.entries(d.dungeonMusic)) {
            expect(m.play, id + ' 不播').not.toHaveBeenCalled();
            expect(m.pause, id + ' 要停').toHaveBeenCalledTimes(1);
            expect(m.currentTime, id + ' 归零').toBe(0);
        }
        delete sandbox.MapBgm;

        // MapBgm 不在（vm 单测 / 老缓存）：同样不播——旧 wav 已删，播了就是 404
        const d2 = mkD();
        d2.playDungeonMusic('herb_garden');
        for (const m of Object.values(d2.dungeonMusic)) {
            expect(m.play, '无 MapBgm 也不播').not.toHaveBeenCalled();
            expect(m.pause, '停全部照旧').toHaveBeenCalledTimes(1);
        }
    });

    it('构造后不再创建 Audio 对象、不引用 assets/audio/dungeon_*.wav（死资产源码契约）', () => {
        const src = require('node:fs').readFileSync('dungeon.js', 'utf8');
        expect(src).not.toMatch(/new Audio\(['"]assets\/audio\/dungeon_/);
        expect(src).not.toContain('initDungeonMusic');
    });
});

// ==================== 来源：regression/dungeonQmapScene.test.js ====================
describe('副本 · 战斗场景选择（mapScene / battleScene 分离）', () => {
    const { DungeonSystem, sandbox } = loadDungeon();
    // startNextBattle 开头就操作 DOM（隐藏地图容器 / 显示战斗弹窗 / 显示退出按钮）：记录式 DOM，顺便锁住这三个副作用
    const DOM = fakeDom(sandbox, ['game-area-container', 'battle-modal', 'exit-dungeon-btn']);
    const makeGame = ({ mapScene, battleScene }) => ({
        mapScene, battleScene,
        metadata: { resourceDungeons: { spirit_stone_mine: { name: '矿洞' } } },
        transientState: { battle: {} },
        showNotification: vi.fn(),
        addBattleLog: vi.fn(),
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

    it('进入战斗的 DOM 副作用：敌人置入 transientState、隐藏地图容器、显示战斗弹窗、显示退出按钮', () => {
        const game = makeGame({ mapScene: null, battleScene: { isSceneReady: true, scene: {}, engine: {}, _b2d: true } });
        makeDungeon(game).startNextBattle();
        expect(game.transientState.enemy).toEqual({ name: 'A' });
        expect(DOM['game-area-container'].hidden).toBe(true);
        expect(DOM['battle-modal'].hidden).toBe(false);
        expect(DOM['exit-dungeon-btn'].hidden).toBe(false);
    });

    it('dungeon.js 不再读 battle3D（拆分后两个属性就是两种壳）', () => {
        expect(/\bbattle3D\b/.test(DUNGEON_SRC.replace(/\/\/.*$/gm, ''))).toBe(false);
        expect(DUNGEON_SRC).toMatch(/this\.game\.battleScene/);
    });
});

// ==================== 来源：dungeonCompletion.test.js（第 2 个 describe）====================
describe('DungeonSystem 收尾路径必须经由 closeBattleModal（真实 dungeon.js）', () => {
    let env, g, d, sandbox;
    beforeEach(() => { env = loadDungeon(); g = mkGame(env.Game); d = mkDungeon(env.DungeonSystem, g); sandbox = env.sandbox; });

    it('completeDungeon：停副本音乐 → 奖励 → 标记 → 事件 → 清 enemy → closeBattleModal → 隐藏退出按钮 → 通关界面；不恢复玩家状态（2026-12-29 起次数在进本时预扣，通关出口不再扣）', () => {
        const els = fakeDom(sandbox, ['exit-dungeon-btn']);
        const emits = [];
        sandbox.window = { eventManager: { emit: (...a) => emits.push(a) } };
        const order = [];
        g.closeBattleModal = vi.fn(() => order.push('close'));
        d.giveReward = vi.fn(() => order.push('reward'));
        d.completeDungeon();
        expect(d.stopAllDungeonMusic).toHaveBeenCalledTimes(1);
        expect(d.consumeAttempt, '次数已在进本预扣，通关出口不再扣').not.toHaveBeenCalled();
        expect(order).toEqual(['reward', 'close']);
        expect(emits[0][0]).toBe('dungeon:complete');
        expect(emits[0][1]).toMatchObject({ dungeonId: 'spirit_stone_mine', difficulty: 'normal', reward: { spiritStones: 10 } });
        expect(g.transientState.enemy).toBeNull();
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(els['exit-dungeon-btn'].hidden).toBe(true);
        expect(g.showDungeonComplete).toHaveBeenCalledWith({ spiritStones: 10 });
        expect(d.restorePlayerState).not.toHaveBeenCalled();
        expect(d.currentDungeon).toBeNull();
        expect(d.enemyQueue).toEqual([]);
    });

    it('exitDungeon(restoreState=true)：恢复玩家状态 → closeBattleModal → 清 enemy → 隐藏退出按钮 → 重置 → 提示 → 副本列表', () => {
        const els = fakeDom(sandbox, ['exit-dungeon-btn']);
        g.closeBattleModal = vi.fn();
        d.exitDungeon('主动退出', true);
        expect(d.restorePlayerState).toHaveBeenCalledTimes(1);
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(g.transientState.enemy).toBeNull();
        expect(els['exit-dungeon-btn'].hidden).toBe(true);
        expect(d.currentDungeon).toBeNull();
        expect(g.showNotification).toHaveBeenCalledWith('副本挑战失败：主动退出', 'warning');
        expect(g.showDungeonList).toHaveBeenCalledTimes(1);
    });

    it('exitDungeon(restoreState=false)：不恢复玩家状态', () => {
        fakeDom(sandbox, []);
        g.closeBattleModal = vi.fn();
        d.exitDungeon('战斗失败', false);
        expect(d.restorePlayerState).not.toHaveBeenCalled();
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
    });

    it('onBattleVictory：最后一个敌人 → completeDungeon；不是最后一个 → 1.5s 后 startNextBattle', async () => {
        vi.useFakeTimers();
        try {
            fakeDom(sandbox, []);
            g.closeBattleModal = vi.fn();
            const emits = [];
            sandbox.window = { eventManager: { emit: (...a) => emits.push(a) } };
            d.startNextBattle = vi.fn();
            d.currentEnemyIndex = 1;                                   // 第 2 个 / 共 5 个
            d.onBattleVictory();
            expect(emits[0][0]).toBe('battle:victory');
            expect(d.currentEnemyIndex).toBe(2);
            expect(g.closeBattleModal).not.toHaveBeenCalled();
            expect(d.startNextBattle).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1500);
            expect(d.startNextBattle).toHaveBeenCalledTimes(1);
            d.currentEnemyIndex = 4;                                   // 最后一个
            d.onBattleVictory();
            expect(d.currentEnemyIndex).toBe(5);
            expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
            expect(g.showDungeonComplete).toHaveBeenCalledTimes(1);
        } finally { vi.useRealTimers(); }
    });

    it('onBattleDefeat：停音乐 → exitDungeon(不恢复状态)；次数在进本预扣、失败出口不再扣（2026-12-29 防刷新白嫖）', () => {
        fakeDom(sandbox, []);
        g.closeBattleModal = vi.fn();
        d.onBattleDefeat();
        expect(d.consumeAttempt, '次数已在进本预扣').not.toHaveBeenCalled();
        expect(d.stopAllDungeonMusic).toHaveBeenCalledTimes(1);
        expect(d.restorePlayerState).not.toHaveBeenCalled();
        expect(g.closeBattleModal).toHaveBeenCalledTimes(1);
        expect(g.showNotification).toHaveBeenCalledWith('副本挑战失败：战斗失败', 'warning');
    });

    it('completeWaveDungeon（悟道秘境波次通关）：标记 cleared + 首通奖励 + dungeon:complete 事件——漏了标记则扫荡按钮永远不出现（2026-12-24 玩家 report）', () => {
        const els = fakeDom(sandbox, ['exit-dungeon-btn', 'dungeon-progress']);
        const emits = [];
        sandbox.window = { eventManager: { emit: (...a) => emits.push(a) } };
        g.checkLevelUp = vi.fn();
        g.closeBattleModal = vi.fn();
        d.currentDungeon = 'exp_dungeon';
        d.currentDifficulty = 'easy';
        d.currentWave = 2; d.totalWaves = 2;
        d.accumulatedRewards = { exp: 16000, spiritStones: 0, iron: 0, herbs: 0, breakthroughStones: 0 };
        d.completeWaveDungeon();
        expect(d.consumeAttempt, '次数已在进本预扣，通关出口不再扣').not.toHaveBeenCalled();
        expect(d.checkFirstClearBonus).toHaveBeenCalledWith('exp_dungeon', 'easy');
        expect(d.markDungeonCleared).toHaveBeenCalledWith('exp_dungeon', 'easy');
        expect(emits[0][0]).toBe('dungeon:complete');
        expect(emits[0][1]).toMatchObject({ dungeonId: 'exp_dungeon', difficulty: 'easy' });
        expect(g.showDungeonList).toHaveBeenCalledTimes(1);
        expect(els['exit-dungeon-btn'].hidden).toBe(true);
        expect(els['dungeon-progress'].hidden).toBe(true);
    });

    it('giveReward：首通 bonus 的 skillPoints 不再被丢掉（悟道秘境首通 +技能点 1/2/3）', () => {
        g.persistentState.player.exp = 0;
        g.persistentState.player.skillPoints = 0;
        g.persistentState.resources = { spiritStones: 0 };          // giveReward 直接读
        const restore = d.giveReward; d.giveReward = Object.getPrototypeOf(d).giveReward; // 还原真实实现（mkDungeon 打桩了它）
        g.saveGameState = vi.fn(); g.updateUI = vi.fn(); g.checkLevelUp = vi.fn();
        d.giveReward({ exp: 4000, skillPoints: 1 });
        d.giveReward = restore;
        expect(g.persistentState.player.skillPoints).toBe(1);
        expect(g.persistentState.player.exp).toBe(4000);
    });

    it('战斗中不升级（2026-12-29 玩家「秘境战斗过程中不应该升级」）：enemyDefeated 在副本内每杀一只怪不再当场 checkLevelUp——exp 累加但升级检查只发生在收尾（giveReward / completeWaveDungeon）', () => {
        // 链路：副本单挑链（spirit_stone_mine 类）每杀一只怪走 enemyDefeated → 原版 L763 无条件 checkLevelUp
        // → 战斗中弹升级音效 / 动画 / 属性变化。改法：enemyDefeated 读 game.dungeon 现场判定，副本内跳过。
        const els = fakeDom(sandbox, ['exit-dungeon-btn']);
        g.checkLevelUp = vi.fn();
        g.persistentState.player.exp = 0; g.persistentState.player.maxExp = 999999;
        // 组一个「副本内多敌杀完最后一只」的现场：副本在挂 + multi 模式
        d.currentDungeon = 'exp_dungeon';
        d.currentDifficulty = 'easy';
        g.transientState.battle.battleMode = 'multi';
        g.transientState.enemies = [{ name: 'a', hp: 0 }];
        g.transientState.enemy = null;
        g.dungeon = d;
        g.combatEngine = { calculateEnemyDefeat: vi.fn(() => ({ data: { expGained: 5000, spiritStonesGained: 0, ironGained: 0, herbsGained: 0 } })), rand: () => 0.5 };
        g.combatContextBuilder = { build: vi.fn(() => ({})) };
        g.metadata = {};
        g.persistentState.resources = { herbs: 0, iron: 0, spiritStones: 0, breakthroughStones: 0 };
        g.equipmentSystem = { generateEquipmentDrop: vi.fn(() => null) };
        g.removeEnemyModel = vi.fn();
        g.autoSelectNextTarget = vi.fn();
        g.showDamage = vi.fn();
        g.petSystem = null;
        // 多敌链会走 processAllEnemiesDefeated → dungeon.onWaveBattleVictory（波次奖励累加 + 下一波启动）——补齐所需现场
        d.accumulatedRewards = { exp: 0, spiritStones: 0, iron: 0, herbs: 0, breakthroughStones: 0 };
        d.currentWave = 1; d.totalWaves = 3;
        d.playDungeonMusic = vi.fn();
        d.generateWaveEnemies = vi.fn(() => [{ name: 'x', hp: 1 }]);
        d.showDungeonProgress = vi.fn();
        d.startWave = vi.fn();
        g.createMultiEnemyBattleScene = vi.fn();
        g.getActualStats = vi.fn(() => ({ maxHp: 100, maxEnergy: 100 }));
        g.transientState.battle.inBattle = true;
        g.enemyDefeated();
        expect(g.checkLevelUp, '副本波次战斗中每杀怪不应触发升级检查').not.toHaveBeenCalled();
        // exp 照常累加（奖励不丢，只是升级检查延后）
        expect(g.persistentState.player.exp).toBeGreaterThan(0);
    });

    it('单挑副本同理（spirit_stone_mine）：每杀一只当场升级改为收尾结算——enemyDefeated 副本现场跳过 checkLevelUp，通关 giveReward 时统一结算', () => {
        fakeDom(sandbox, ['exit-dungeon-btn']);
        g.checkLevelUp = vi.fn();
        g.persistentState.player.exp = 0; g.persistentState.player.maxExp = 999999;
        d.currentDungeon = 'spirit_stone_mine';
        d.currentDifficulty = 'normal';
        // 单挑现场：battleMode=single、enemies=[]、enemy 是当前怪
        g.transientState.battle.battleMode = 'single';
        g.transientState.enemies = [];
        g.transientState.enemy = { name: '石巨人', hp: 0, level: 20, expMultiplier: 1, resourceMultiplier: 1, maxHp: 100, maxEnergy: 50 };
        g.dungeon = d;
        g.combatEngine = { calculateEnemyDefeat: vi.fn(() => ({ data: { expGained: 3000, spiritStonesGained: 0, ironGained: 0, herbsGained: 0 } })), rand: () => 0.5 };
        g.combatContextBuilder = { build: vi.fn(() => ({})) };
        g.metadata = {};
        g.persistentState.resources = { herbs: 0, iron: 0, spiritStones: 0, breakthroughStones: 0 };
        g.equipmentSystem = { generateEquipmentDrop: vi.fn(() => null) };
        g.showEnemyDefeatedAnimation = vi.fn();
        g.showDamage = vi.fn();
        g.getActualStats = vi.fn(() => ({ maxHp: 100, maxEnergy: 100 }));
        g.petSystem = null;
        g.enemyDefeated();
        expect(g.checkLevelUp, '单挑副本内每杀怪也不应当场升级').not.toHaveBeenCalled();
        expect(g.persistentState.player.exp).toBeGreaterThan(0);
    });
});

// ==================== 2026-12-19 玩家 report：秘境「退出后宗门刷怪 + 人跑到左边」「弹窗第 N 个敌人出戏」 ====================
describe('副本进度与返回点（玩家：秘境弹窗出戏 / 退出后宗门刷怪、人站在左边）', () => {
    let env, sandbox;
    beforeEach(() => { env = loadDungeon(); sandbox = env.sandbox; });
    const DOM_IDS = ['game-area-container', 'battle-modal', 'exit-dungeon-btn', 'dungeon-progress'];
    const mkGame = (over = {}) => ({
        mapScene: { isSceneReady: true, scene: { pick() {}, remove() {} }, engine: {}, PLAYER_BOUNDARY: 117, player: { position: { x: 36, z: 0, clone() { return { x: 36, z: 0 }; } } } },
        battleScene: null,
        metadata: { resourceDungeons: { spirit_stone_mine: { name: '灵石矿洞' }, exp_dungeon: { name: '悟道秘境', enemy_types: ['妖狼'] } } },
        persistentState: { player: { hp: 100, maxHp: 100, energy: 50, maxEnergy: 100, resourceDungeons: {} }, vip: { level: 0 } },
        transientState: { battle: {}, sceneMonsters: [] },
        showNotification: vi.fn(), replaceEnemyInBattle: vi.fn(), createBattleScene: vi.fn(),
        createMultiEnemyBattleScene: vi.fn(), addBattleLog: vi.fn(), calculateTotalLevel: () => 1,
        saveMapState: vi.fn(),
        ...over
    });
    const mkDungeon = (game, dungeonId = 'spirit_stone_mine') => {
        const d = new env.DungeonSystem(game);
        d.currentDungeon = dungeonId; d.currentDifficulty = 'normal';
        d.enemyQueue = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
        for (const m of ['consumeAttempt', 'calculateReward', 'giveReward', 'checkFirstClearBonus', 'markDungeonCleared', 'restorePlayerState', 'stopAllDungeonMusic']) d[m] = vi.fn();
        d.calculateReward = vi.fn(() => ({}));
        return d;
    };

    it('enterDungeon / enterWaveDungeon：进副本前先 saveMapState（记下进副本前的地图 + 玩家位置 + 场景怪），退出时 restoreMapScene 才能回到秘境门口而不是山峰 / 村口', () => {
        for (const enter of ['enterDungeon', 'enterWaveDungeon']) {
            const { DungeonSystem } = loadDungeon();
            const game = mkGame();
            const d = new DungeonSystem(game);
            d.checkLevelRequirement = () => true;
            d.hasRemainingAttempts = () => true;
            d.consumeAttempt = vi.fn();            // 2026-12-29 进本预扣：enter 现在会扣次数，打桩隔离
            d.backupPlayerState = () => ({ hp: 100 });
            d.generateEnemyQueue = () => [{ name: 'A' }];
            d.startNextBattle = vi.fn(); d.startWave = vi.fn();
            d[enter]('spirit_stone_mine', 'normal');
            expect(game.saveMapState, enter).toHaveBeenCalledTimes(1);
        }
    });

    it('startNextBattle：进度贴 #dungeon-progress 显示「副本名 · 第 N / M 个」；不再弹「第 N/M 个敌人」模态框，改写战斗日志', () => {
        const DOM = fakeDom(sandbox, DOM_IDS);
        const game = mkGame();
        const d = mkDungeon(game);
        d.currentEnemyIndex = 1;                                       // 第 2 / 共 3 个
        d.startNextBattle();
        expect(game.showNotification).not.toHaveBeenCalled();
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('第 2/3 个'));
        const el = DOM['dungeon-progress'];
        expect(el.hidden).toBe(false);
        expect(el.textContent).toBe('灵石矿洞 · 第 2 / 3 个');
    });

    it('startWave：进度贴显示「悟道秘境 · 第 N / M 轮」；不再弹「第 N/M 波」模态框', () => {
        const DOM = fakeDom(sandbox, DOM_IDS);
        const game = mkGame();
        const d = mkDungeon(game, 'exp_dungeon');
        d.currentWave = 2; d.totalWaves = 3;
        d.generateWaveEnemies = () => [{ name: '妖狼', hp: 1, maxHp: 1 }];
        d.startWave('exp_dungeon', 'normal');
        expect(game.showNotification).not.toHaveBeenCalled();
        expect(game.addBattleLog).toHaveBeenCalledWith(expect.stringContaining('第 2/3 轮'));
        expect(DOM['dungeon-progress'].hidden).toBe(false);
        expect(DOM['dungeon-progress'].textContent).toBe('悟道秘境 · 第 2 / 3 轮');
    });

    it('exitDungeon / completeDungeon / exitDungeonSuccess：进度贴和退出按钮一起收起', () => {
        const DOM = fakeDom(sandbox, DOM_IDS);
        const game = mkGame();
        game.closeBattleModal = vi.fn(); game.showDungeonList = vi.fn(); game.showDungeonComplete = vi.fn();
        const d = mkDungeon(game);
        d.currentEnemyIndex = 1;
        DOM['dungeon-progress'].hidden = false;
        d.exitDungeon('主动退出', true);
        expect(DOM['dungeon-progress'].hidden).toBe(true);
        DOM['dungeon-progress'].hidden = false;
        d.currentEnemyIndex = 3;
        d.completeDungeon();
        expect(DOM['dungeon-progress'].hidden).toBe(true);
        DOM['dungeon-progress'].hidden = false;
        d.exitDungeonSuccess();
        expect(DOM['dungeon-progress'].hidden).toBe(true);
    });

    // 2026-12-24 玩家 report「秘境战斗里宠物不出战」：悟道秘境（startWave）会 activatePetForBattle，
    // 资源副本单挑（startNextBattle）却从不激活——冷启动登录清了 transientState.pets → 整场无宠物；
    // 野外打完一场再进副本 → 继承残血/死亡宠物（decidePetAction 对 hp ≤ 0 返回 null，永远不出手）。
    it('startNextBattle：战斗前激活出战宠物（冷启动整场无宠物 / 残血宠物不重置）', () => {
        for (const sceneReady of [true, false]) {
            const DOM = fakeDom(sandbox, DOM_IDS);
            const game = mkGame();
            game.battleScene = sceneReady ? { isSceneReady: true } : null;
            const petInstance = { instanceId: 'p1', typeId: 'spirit_fox', level: 10, quality: 2, exp: 0, maxExp: 100, name: '灵狐' };
            game.persistentState.player.pets = { owned: [petInstance], activePetId: 'p1' };
            game.petSystem = { activatePetForBattle: vi.fn() };
            const d = mkDungeon(game);
            d.startNextBattle();
            expect(game.petSystem.activatePetForBattle, `sceneReady=${sceneReady}`).toHaveBeenCalledTimes(1);
        }
    });

    it('startWave：战斗前同样激活出战宠物（波次每波都重新激活——宠物死亡波间复活）', () => {
        const DOM = fakeDom(sandbox, DOM_IDS);
        const game = mkGame();
        game.petSystem = { activatePetForBattle: vi.fn() };
        const d = mkDungeon(game, 'exp_dungeon');
        d.currentWave = 2; d.totalWaves = 3;
        d.generateWaveEnemies = () => [{ name: '妖狼', hp: 1, maxHp: 1 }];
        d.startWave('exp_dungeon', 'normal');
        expect(game.petSystem.activatePetForBattle).toHaveBeenCalledTimes(1);
    });

    it('index.html：#dungeon-progress 在 #battle-modal 里、顶部居中、默认 hidden；没有它进度贴方法静默', () => {
        const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
        const m = html.match(/<div id="dungeon-progress"[^>]*>/);
        expect(m).not.toBeNull();
        expect(m[0]).toContain('hidden');
        expect(m[0]).toContain('left-1/2');
        const battle = html.indexOf('id="battle-modal"');
        const prog = html.indexOf('id="dungeon-progress"');
        expect(prog).toBeGreaterThan(battle);
        expect(prog).toBeLessThan(html.indexOf('id="skill-tree-modal"'));
        // 没有这个元素（老页面 / 单测空 DOM）时 startNextBattle 不抛
        const game = mkGame();
        fakeDom(sandbox, ['game-area-container', 'battle-modal', 'exit-dungeon-btn']);
        const d = mkDungeon(game);
        expect(() => d.startNextBattle()).not.toThrow();
    });
});

// =====================================================================
// 副本次数防白嫖（2026-12-29 玩家 report「副本战斗过程中刷新退出没有扣次数」）
//
// 原设计：进本不扣，胜利 / 失败 / 主动退出三个出口扣。副本进行中刷新页面 =
// 第四条出口，直接绕过全部扣减——次数永远不扣，可无限白嫖。
// 修复：改为**进本预扣**（enterDungeon / enterWaveDungeon 检查次数后立即
// consumeAttempt，内部 saveGameState 落盘）→ 刷新恢复后次数已扣；三个出口
// 不再重复扣（胜利/失败/退出都只补 UI 与状态清理，不再动次数）。
// =====================================================================
describe('副本次数：进本预扣（刷新退出也扣次数——2026-12-29 玩家 report）', () => {
    let env, g, d, sandbox;
    beforeEach(() => { env = loadDungeon(); g = mkGame(env.Game); d = mkDungeon(env.DungeonSystem, g); sandbox = env.sandbox; });

    it('红→绿：enterDungeon 检查通过后立即 consumeAttempt（预扣 + saveGameState 落盘防刷新）', () => {
        d.consumeAttempt = vi.fn();
        g.saveGameState = vi.fn();
        g.saveMapState = vi.fn();
        d.checkLevelRequirement = () => true;
        d.hasRemainingAttempts = () => true;
        d.generateEnemyQueue = () => [{ name: 'A' }];
        d.startNextBattle = vi.fn();
        d.enterDungeon('spirit_stone_mine', 'normal');
        expect(d.consumeAttempt).toHaveBeenCalledWith('spirit_stone_mine', 'normal');   // 进本即扣（真实 consumeAttempt 内部 saveGameState 落盘）
        expect(d.currentDungeon).toBe('spirit_stone_mine');                              // 流程照常进入
        expect(d.startNextBattle).toHaveBeenCalledTimes(1);
    });

    it('红→绿：enterWaveDungeon 同样进本预扣（悟道秘境）', () => {
        d.consumeAttempt = vi.fn();
        g.saveGameState = vi.fn();
        g.saveMapState = vi.fn();
        d.checkLevelRequirement = () => true;
        d.hasRemainingAttempts = () => true;
        d.startWave = vi.fn();
        d.enterWaveDungeon('exp_dungeon', 'easy');
        expect(d.consumeAttempt).toHaveBeenCalledWith('exp_dungeon', 'easy');   // 进本即扣（真实 consumeAttempt 内部 saveGameState 落盘）
        expect(d.currentDungeon).toBe('exp_dungeon');
        expect(d.startWave).toHaveBeenCalledTimes(1);
    });

    it('老行为保持：次数不足时 enterDungeon 不进入也不扣（提示后直接 return）', () => {
        d.consumeAttempt = vi.fn();
        d.checkLevelRequirement = () => true;
        d.hasRemainingAttempts = () => false;
        d.enterDungeon('spirit_stone_mine', 'normal');
        expect(d.consumeAttempt).not.toHaveBeenCalled();
        expect(g.showNotification).toHaveBeenCalledWith('今日挑战次数已用完', 'error');
    });

    it('老行为保持：扫荡 sweepDungeon 批量扣次数不变（attempts.count 直接设为已用满）', () => {
        g.persistentState.vip = { level: 3 };
        g.persistentState.player.resourceDungeons = {
            spirit_stone_mine: {
                attempts: { normal: { count: 2, lastReset: d.getServerDayString() } },
                cleared: { normal: true },
            },
        };
        g.saveGameState = vi.fn();
        d.getMaxAttempts = () => 5;
        d.canSweep = () => true;
        d.calculateReward = vi.fn(() => ({}));
        d.giveReward = vi.fn();
        d.initPlayerDungeonData = vi.fn();
        d.sweepDungeon('spirit_stone_mine', 'normal');
        expect(g.persistentState.player.resourceDungeons.spirit_stone_mine.attempts.normal.count).toBe(5);
    });

    it('老行为保持：失败/胜利出口不再重复扣次数——扣减已前移到进本（预扣制）', () => {
        fakeDom(sandbox, ['exit-dungeon-btn']);
        g.closeBattleModal = vi.fn();
        d.onBattleDefeat();
        d.completeDungeon();
        expect(d.consumeAttempt, '失败/胜利出口不再扣（预扣制）').not.toHaveBeenCalled();
    });

    it('exitDungeonManually 确认退出也不重复扣（预扣制）', async () => {
        fakeDom(sandbox, ['exit-dungeon-btn']);
        g.closeBattleModal = vi.fn();
        g.showConfirmModal = vi.fn(() => Promise.resolve(true));
        await d.exitDungeonManually();
        expect(d.consumeAttempt, '主动退出出口不再扣（预扣制）').not.toHaveBeenCalled();
    });
});
