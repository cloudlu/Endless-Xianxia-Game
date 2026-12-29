/**
 * petSystem.js 灵兽园玩法（2026-12-29）—— 灵石喂养 / 灵兽蛋孵化 / 图鉴收集加成
 *
 * 背景：灵兽园原来只是重复打开 dock 的灵兽管理面板；本轮给它宗门专属功能：
 *   1. feedPetWithStones   花灵石买灵兽经验（+FEED_EXP_PER/次，价 = 2.5 × 等级²），不限出战
 *   2. hatchEgg            灵石孵化灵兽蛋（metadata.sectPetEggs 价表 + PET_EGGS[].minQuality 保底）
 *   3. getPetCodexBonus    图鉴每收集齐一个种类全品质 → 全体灵兽攻 / 血 +3%（getPetStats 接线）
 *
 * 全部走真实 PetSystem / CollectionSystem（真实 metadata.petTypes），随机源走 CombatEngine 可注入 PRNG。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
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

describe('灵兽园 · 孵化 hatchEgg（真实 PetSystem + 真实价表）', () => {
    it('价表完整性：PET_EGGS 5 种都在 metadata.sectPetEggs 里有价、petTypeId 都在 metadata.petTypes 里', () => {
        expect(PetSystem.PET_EGGS).toHaveLength(5);
        const typeIds = gameMetadata.petTypes.map(t => t.id);
        for (const egg of PetSystem.PET_EGGS) {
            expect(gameMetadata.sectPetEggs[egg.id], egg.id).toBeGreaterThan(0);
            expect(typeIds, egg.petTypeId).toContain(egg.petTypeId);
        }
    });

    it('正常孵化：扣灵石、灵兽入 owned、记录进图鉴、存档', () => {
        CombatEngine.rng = () => 0.999999;                            // _rollQuality → 神品（roll 最末档）
        const g = makeGame({ stones: 1000 });
        const price = g.metadata.sectPetEggs.egg_fox;
        const r = g.petSystem.hatchEgg('egg_fox');
        expect(r.success).toBe(true);
        expect(g.persistentState.resources.spiritStones).toBe(1000 - price);
        expect(g.persistentState.player.pets.owned).toHaveLength(1);
        expect(g.persistentState.player.pets.owned[0].typeId).toBe('spirit_fox');
        expect(g.persistentState.player.pets.owned[0].quality).toBe(3);
        expect(g.persistentState.collection.pets).toContain('spirit_fox_3');
        expect(g.saved).toBe(1);
    });

    it('minQuality 保底：rng 摇到凡品（< 保底）→ 抬到保底品质', () => {
        // 造一颗仙品保底蛋验证抬升逻辑（minQuality=2 = JadeShop 仙玉蛋同款语义）
        const g = makeGame({ stones: 1000 });
        CombatEngine.rng = () => 0.0;                                 // roll → 凡品(0)
        g.petSystem.hatchEgg('egg_fox');
        // egg_fox minQuality=0 → 凡品照常
        expect(g.persistentState.player.pets.owned[0].quality).toBe(0);
        // minQuality=2 的蛋：摇 0 → 抬 2
        g.petSystem.persistentState = g.persistentState;
        const egg = { id: 'egg_test', petTypeId: 'spirit_fox', minQuality: 2 };
        PetSystem.PET_EGGS.push(egg);
        g.metadata.sectPetEggs.egg_test = 100;
        CombatEngine.rng = () => 0.0;
        const r = g.petSystem.hatchEgg('egg_test');
        expect(r.success).toBe(true);
        expect(r.pet.quality).toBe(2);
        PetSystem.PET_EGGS.pop();                                     // 还原静态表
        delete g.metadata.sectPetEggs.egg_test;
    });

    it('灵石不足 → 失败不扣；未知蛋 / 未配价 → 失败', () => {
        const g = makeGame({ stones: 0 });
        expect(g.petSystem.hatchEgg('egg_fox').success).toBe(false);
        const g2 = makeGame({ stones: 1000 });
        expect(g2.petSystem.hatchEgg('no_such_egg').success).toBe(false);
        delete g2.metadata.sectPetEggs.egg_fox;
        expect(g2.petSystem.hatchEgg('egg_fox').success).toBe(false); // 价表漂移防御
    });

    it('孵化失败（配置漂移 petTypeId 不存在）→ 退灵石', () => {
        const g = makeGame({ stones: 500 });
        PetSystem.PET_EGGS.push({ id: 'egg_bad', petTypeId: 'ghost_pet', minQuality: 0 });
        g.metadata.sectPetEggs.egg_bad = 100;
        const r = g.petSystem.hatchEgg('egg_bad');
        expect(r.success).toBe(false);
        expect(g.persistentState.resources.spiritStones).toBe(500);   // 全额退还
        PetSystem.PET_EGGS.pop();
        delete g.metadata.sectPetEggs.egg_bad;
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
