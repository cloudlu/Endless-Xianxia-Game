/**
 * petSystem.js 灵兽园玩法（2026-12-29）—— 灵石喂养 / 品质通道分化 / 图鉴收集加成
 *
 * 背景：灵兽园只管养（喂养 / 喂灵兽 / 放生），买蛋在坊市 metadata.shop.items（type: 'pet_egg'，买即孵化），
 * 仙玉蛋在仙玉阁 jadeShop（type: 'pet'）。两条获取途径的品质通道分化（2026-12-29 用户定案）：
 *   - 灵石通道 QUALITY_WEIGHTS      凡80/灵18/仙1.9/神0.1 —— 高品质合计 2%，神品千分之一
 *   - 仙玉通道 QUALITY_WEIGHTS_JADE 灵70/仙27/神3（灵品保底）—— 充值价值锚点
 *
 * 全部走真实 PetSystem / CollectionSystem（真实 metadata.petTypes），随机源走 CombatEngine 可注入 PRNG。
 */
import { describe, it, expect, afterEach } from 'vitest';
import { PetSystem } from '../../petSystem.js';
import { CollectionSystem } from '../../collectionSystem.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';
import gameMetadata from '../../game-metadata.js';

// petSystem.js 裸引用 CombatEngine.rand()（UMD 无 import）——和 jadeShop.test.js 同款全局注入
globalThis.CombatEngine = CombatEngine;

function makeGame({ stones = 10000, owned = [] } = {}) {
    const game = {
        persistentState: {
            resources: { spiritStones: stones, jade: 0 },
            player: { pets: { owned, activePetId: null } },
            collection: { enemies: [], equipment: [], pets: [], rewardedCategories: [] }
        },
        metadata: gameMetadata,
        addBattleLog() {},
        showNotification() {},
        saveGameState() { this.saved = (this.saved || 0) + 1; }
    };
    game.petSystem = new PetSystem(game);
    game.petSystem.init();
    game.collectionSystem = new CollectionSystem(game);
    return game;
}

afterEach(() => CombatEngine.resetRng());

describe('灵兽园 · 灵石喂养 feedPetWithStones（真实 PetSystem）', () => {
    it('正常路径：扣灵石、加经验（12/次）、只喂指定灵兽、存档一次', () => {
        const g = makeGame({ stones: 1000 });
        const pet = g.petSystem.createPetInstance('spirit_fox', 0);   // 凡品 Lv.1
        g.petSystem.addPet(pet);
        const savedBefore = g.saved;                                  // addPet 已存过一次
        const cost = g.petSystem._petFeedCost(1);                     // 2.5 × 1² = 2
        const r = g.petSystem.feedPetWithStones(pet.instanceId, 1);
        expect(r.success).toBe(true);
        expect(g.persistentState.resources.spiritStones).toBe(1000 - cost);
        expect(r.expGain).toBe(PetSystem.FEED_EXP_PER);
        expect(pet.exp).toBe(PetSystem.FEED_EXP_PER);
        expect(g.saved).toBe(savedBefore + 1);                        // 喂食恰好再存一次
    });

    it('多次喂食：经验线性叠加，费用 = 单价 × 次数', () => {
        const g = makeGame({ stones: 10000 });
        const pet = g.petSystem.createPetInstance('mystic_turtle', 1);
        g.petSystem.addPet(pet);
        const cost10 = g.petSystem._petFeedCost(pet.level) * 10;
        const r = g.petSystem.feedPetWithStones(pet.instanceId, 10);
        expect(r.success).toBe(true);
        expect(r.expGain).toBe(PetSystem.FEED_EXP_PER * 10);
        expect(g.persistentState.resources.spiritStones).toBe(10000 - cost10);
    });

    it('喂到升级：连升记录 levelUps，经验溢出结转（真实经验曲线）', () => {
        const g = makeGame({ stones: 100000 });
        const pet = g.petSystem.createPetInstance('fire_crow', 2);
        g.petSystem.addPet(pet);
        const maxExp1 = pet.maxExp;                                   // _calcMaxExp(1) = 50 + 30 + 2 = 82
        expect(maxExp1).toBe(82);
        const times = Math.ceil(maxExp1 / PetSystem.FEED_EXP_PER);    // 82/12 → 7 次必然升级
        const r = g.petSystem.feedPetWithStones(pet.instanceId, times);
        expect(r.success).toBe(true);
        expect(r.levelUps).toBe(1);
        expect(pet.level).toBe(2);
        expect(pet.exp).toBe(PetSystem.FEED_EXP_PER * times - maxExp1);
        expect(pet.maxExp).toBe(50 + 2 * 30 + 4 * 2);                 // Lv.2 曲线
    });

    it('灵石不足 → 失败、提示带需要 / 当前数量、不扣、喂食环节不存档', () => {
        const g = makeGame({ stones: 1 });
        const pet = g.petSystem.createPetInstance('spirit_fox', 0);
        g.petSystem.addPet(pet);
        const savedBefore = g.saved;                                  // addPet 已存过一次
        const r = g.petSystem.feedPetWithStones(pet.instanceId, 1);
        expect(r.success).toBe(false);
        expect(r.message).toContain('灵石不足');
        expect(g.persistentState.resources.spiritStones).toBe(1);
        expect(g.saved).toBe(savedBefore);                            // 失败不触发存档
    });

    it('满级（Lv.100）→ 拒绝喂食；不存在的灵兽 → 失败', () => {
        const g = makeGame({ stones: 999999 });
        const pet = g.petSystem.createPetInstance('spirit_fox', 0);
        pet.level = 100; pet.maxExp = g.petSystem._calcMaxExp(100);
        g.petSystem.addPet(pet);
        expect(g.petSystem.feedPetWithStones(pet.instanceId, 1).success).toBe(false);
        expect(g.petSystem.feedPetWithStones('no-such-pet', 1).success).toBe(false);
    });

    it('喂食跨进化门槛：名字进化 + 通知（fire_crow 10 级 → 火鸦）', () => {
        const g = makeGame({ stones: 99999999 });
        const pet = g.petSystem.createPetInstance('fire_crow', 2);
        g.petSystem.addPet(pet);
        // 1 → 10 级需要 Σ _calcMaxExp(1..9)
        let total = 0;
        for (let lv = 1; lv < 10; lv++) total += g.petSystem._calcMaxExp(lv);
        const times = Math.ceil(total / PetSystem.FEED_EXP_PER);
        g.petSystem.feedPetWithStones(pet.instanceId, times);
        expect(pet.level).toBe(10);
        expect(pet.name).toBe('火鸦');                                // evolutionStages[1]
    });

    it('喂非出战灵兽也生效（不限出战的指定喂食）：出战 A 不涨经验，B 涨', () => {
        const g = makeGame({ stones: 10000 });
        const a = g.petSystem.createPetInstance('spirit_fox', 0);
        const b = g.petSystem.createPetInstance('mystic_turtle', 0);
        g.petSystem.addPet(a);
        g.petSystem.addPet(b);
        g.petSystem.setActivePet(a.instanceId);
        g.petSystem.feedPetWithStones(b.instanceId, 1);
        expect(b.exp).toBe(PetSystem.FEED_EXP_PER);
        expect(a.exp).toBe(0);
    });
});

describe('品质通道分化（2026-12-29 用户定案：保住仙玉的价值锚点）', () => {
    it('权重表：灵石通道 [80,18,1.9,0.1]（高品质 2%）、仙玉通道 [0,70,27,3]（灵品保底）', () => {
        expect(PetSystem.QUALITY_WEIGHTS).toEqual([80, 18, 1.9, 0.1]);
        expect(PetSystem.QUALITY_WEIGHTS_JADE).toEqual([0, 70, 27, 3]);
    });

    it('灵石通道：rng 注入验证边界——0→凡、0.8→灵、0.981→仙、0.999→神', () => {
        const g = makeGame();
        // roll = rand()×100 依次减权重；[80,18,1.9,0.1] 累计 80 / 98 / 99.9 / 100。
        // roll 恰好落在累计边界（如 0.98×100=98）→ 剩 0 ≤ 0 归上一档（灵品），仙品从 0.981 起
        CombatEngine.rng = () => 0.0;      // roll 0    → 凡品
        expect(g.petSystem._rollQuality('stone')).toBe(0);
        CombatEngine.rng = () => 0.799;    // roll 79.9 → 凡品
        expect(g.petSystem._rollQuality('stone')).toBe(0);
        CombatEngine.rng = () => 0.801;    // roll 80.1 → 灵品
        expect(g.petSystem._rollQuality('stone')).toBe(1);
        CombatEngine.rng = () => 0.981;    // roll 98.1 → 仙品
        expect(g.petSystem._rollQuality('stone')).toBe(2);
        CombatEngine.rng = () => 0.999;    // roll 99.9 → 神品
        expect(g.petSystem._rollQuality('stone')).toBe(3);
    });

    it('仙玉通道：rng 注入验证——0→灵（凡品权重 0，摇不出来）、0.701→仙、0.971→神', () => {
        const g = makeGame();
        CombatEngine.rng = () => 0.0;      // roll 0    → 灵品（保底语义：凡品权重 0）
        expect(g.petSystem._rollQuality('jade')).toBe(1);
        CombatEngine.rng = () => 0.699;    // roll 69.9 → 灵品
        expect(g.petSystem._rollQuality('jade')).toBe(1);
        CombatEngine.rng = () => 0.701;    // roll 70.1 → 仙品
        expect(g.petSystem._rollQuality('jade')).toBe(2);
        CombatEngine.rng = () => 0.971;    // roll 97.1 → 神品
        expect(g.petSystem._rollQuality('jade')).toBe(3);
    });

    it('createPetInstance：channel 透传 _rollQuality；forceQuality 仍优先', () => {
        const g = makeGame();
        CombatEngine.rng = () => 0.0;      // stone 通道 → 凡品
        expect(g.petSystem.createPetInstance('spirit_fox', undefined, 'stone').quality).toBe(0);
        CombatEngine.rng = () => 0.0;      // jade 通道 → 灵品（凡品权重 0）
        expect(g.petSystem.createPetInstance('spirit_fox', undefined, 'jade').quality).toBe(1);
        CombatEngine.rng = () => 0.999;    // forceQuality 优先于通道
        expect(g.petSystem.createPetInstance('spirit_fox', 2, 'jade').quality).toBe(2);
    });

    it('大样本蒙特洛：jade 通道 3000 只 0 凡品、仙品率 ≈ 27%±5、stone 通道神品率 ≤ 1%', () => {
        const g = makeGame();
        let jade0 = 0, jade2 = 0, jade3 = 0, stone3 = 0;
        const N = 3000;
        for (let i = 0; i < N; i++) {
            if (g.petSystem.createPetInstance('spirit_fox', undefined, 'jade').quality === 0) jade0++;
            if (g.petSystem.createPetInstance('spirit_fox', undefined, 'jade').quality === 2) jade2++;
            if (g.petSystem.createPetInstance('spirit_fox', undefined, 'jade').quality === 3) jade3++;
            if (g.petSystem.createPetInstance('spirit_fox', undefined, 'stone').quality === 3) stone3++;
        }
        expect(jade0).toBe(0);                                            // 灵品保底：凡品权重 0
        expect(Math.abs(jade2 / N - 0.27)).toBeLessThan(0.05);            // 仙品 27%
        expect(jade3 / N).toBeGreaterThan(0.01);                          // 神品 ~3%
        expect(stone3 / N).toBeLessThan(0.01);                            // 神品 ~0.1%
    });
});

describe('灵兽园 · 图鉴收集加成 getPetCodexBonus（真实 CollectionSystem）', () => {
    it('没收集 → 0 加成；每集齐一个种类全品质 → +3% 攻 / +3% 血；两组 → 6%', () => {
        const g = makeGame();
        expect(g.collectionSystem.getPetCodexBonus()).toEqual({ groups: 0, atkPct: 0, hpPct: 0 });

        g.persistentState.collection.pets = ['spirit_fox_0', 'spirit_fox_1', 'spirit_fox_2', 'spirit_fox_3'];
        let bonus = g.collectionSystem.getPetCodexBonus();
        expect(bonus.groups).toBe(1);
        expect(bonus.atkPct).toBeCloseTo(0.03);
        expect(bonus.hpPct).toBeCloseTo(0.03);

        g.persistentState.collection.pets.push('mystic_turtle_0', 'mystic_turtle_1', 'mystic_turtle_2', 'mystic_turtle_3');
        bonus = g.collectionSystem.getPetCodexBonus();
        expect(bonus.groups).toBe(2);
        expect(bonus.atkPct).toBeCloseTo(0.06);
    });

    it('缺一个品质不算集齐（4 品质全解锁才 +3%）', () => {
        const g = makeGame();
        g.persistentState.collection.pets = ['spirit_fox_0', 'spirit_fox_1', 'spirit_fox_2'];   // 缺神品
        expect(g.collectionSystem.getPetCodexBonus().groups).toBe(0);
    });

    it('getPetStats 接线：图鉴加成只乘攻 / 血，防御 / 速度 / 暴击不放大', () => {
        const g = makeGame();
        const pet = g.petSystem.createPetInstance('spirit_fox', 0);   // 凡品 Lv.1：base 无成长
        g.petSystem.addPet(pet);
        const bare = g.petSystem.getPetStats(pet);
        g.persistentState.collection.pets = ['spirit_fox_0', 'spirit_fox_1', 'spirit_fox_2', 'spirit_fox_3'];
        const buffed = g.petSystem.getPetStats(pet);
        expect(buffed.attack).toBe(Math.floor(bare.attack * 1.03));
        expect(buffed.hp).toBe(Math.floor(bare.hp * 1.03));
        expect(buffed.defense).toBe(bare.defense);
        expect(buffed.speed).toBe(bare.speed);
        expect(buffed.critRate).toBeCloseTo(bare.critRate, 9);
        expect(buffed.critDamage).toBe(bare.critDamage);
    });

    it('collectionSystem 未挂（旧调用方 / 单测桩）→ getPetStats 原样无副作用', () => {
        const g = makeGame();
        delete g.collectionSystem;
        const pet = g.petSystem.createPetInstance('spirit_fox', 0);
        const stats = g.petSystem.getPetStats(pet);
        expect(stats.attack).toBe(18);                                // 灵狐 baseStats.attack = 18，凡品 ×1.0
        expect(stats.hp).toBe(120);
    });
});
