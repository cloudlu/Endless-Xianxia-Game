import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigValidator } from '../../src/core/ConfigValidator.js';
import realMetadata from '../../game-metadata.js';

describe('ConfigValidator · 真实 game-metadata.js', () => {
    it('线上配置应 0 错误（含 mapEnemyZones 引用完整性）', () => {
        const { errors } = ConfigValidator.validate(realMetadata, {});
        expect(errors).toEqual([]);
    });

    it('每张配置了 mapEnemyZones 的地图恰好 3 段且段非空', () => {
        for (const [mapId, zones] of Object.entries(realMetadata.mapEnemyZones || {})) {
            expect(zones).toHaveLength(3);
            zones.forEach((z, i) => expect(z.length, `${mapId}[${i}]`).toBeGreaterThan(0));
        }
    });

    it('飞行怪清单与设计一致（数据驱动：enemyTypes.flying，BOSS 按种族判定不特殊对待）', () => {
        const flying = realMetadata.enemyTypes.filter(e => e.flying === true).map(e => e.name).sort();
        // 飞禽 / 凤凰 / 幽灵 / 飘在空中的精灵 / 仙境的全部（天上的一切）/ 旋风（沙暴魔）
        const expected = [
            '神雕', '麒麟', '百花仙子', '水仙',
            '洞穴幽灵', '影魔仔',
            '天女', '仙鹤', '云兽', '雷兽', '风神', '天将', '仙人', '元始天尊',
            '火灵', '火凤凰', '彩羽凰',
            '鹰妖', '峡谷巨鹰', '风灵', '鹰王', '秃鹫',
            '沙暴魔',
            // 不在地图上、只在副本里出现的
            '风魔', '矿工幽灵', '花仙子'
        ].sort();
        expect(flying).toEqual(expected);
        // 其余全部显式 false（ConfigValidator 另有"必须是布尔"的规则）
        expect(realMetadata.enemyTypes.every(e => e.flying === true || e.flying === false)).toBe(true);
    });
});

describe('ConfigValidator', () => {
    let logSpy, errSpy, warnSpy;
    beforeEach(() => {
        ConfigValidator.FAIL_FAST = false;
        logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
        errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    const goodMetadata = () => ({
        enemyTypes: [
            { name: '雪原狼', baseHp: 28, baseAttack: 7, baseDefense: 2, baseSpeed: 12, flying: false },
            { name: '冰原熊', baseHp: 48, baseAttack: 11, baseDefense: 4, baseSpeed: 8, flying: false }
        ],
        mapEnemyMapping: { 'm1': ['雪原狼', '冰原熊'] },
        dungeons: { 'd1': { enemy_types: ['雪原狼'], boss_type: '冰原熊' } },
        questTemplateConfig: { realmThemes: [{ bossPool: ['冰原熊'] }] },
        realmSkills: [{ id: 'powerStrike', levels: [{}, {}, {}, {}] }],
        mainStoryQuests: { 0: [{ id: 'q1', storyTrigger: 'realm0_Q1' }] },
        storyScenes: { scenes: { 'realm0_Q1': {}, 'r0_boss_冰原熊': {} } },
        dropRates: { normal: { white: 0.5, blue: 0.5 } },
        realmConfig: [{ name: '武者', stages: [{ stage: 1 }] }]
    });

    it('合法配置应通过（0 错误 0 警告）', () => {
        const { errors, warnings } = ConfigValidator.validate(goodMetadata(), {});
        expect(errors).toHaveLength(0);
        // boss_type '冰原熊' 在 enemyTypes 中，bossPool 也在，r0_boss_场景已配，应无警告
        expect(warnings).toHaveLength(0);
    });

    it('enemyTypes name 重复报错', () => {
        const m = goodMetadata();
        m.enemyTypes.push({ name: '雪原狼', baseHp: 1 });
        const { errors } = ConfigValidator.validate(m, {});
        expect(errors.some(e => e.includes('重复') && e.includes('雪原狼'))).toBe(true);
    });

    it('mapEnemyMapping 引用不存在的敌人报错', () => {
        const m = goodMetadata();
        m.mapEnemyMapping['m2'] = ['雪原狼', '不存在的怪'];
        const { errors } = ConfigValidator.validate(m, {});
        expect(errors.some(e => e.includes('不存在的怪') && e.includes('mapEnemyMapping'))).toBe(true);
    });

    describe('enemyTypes.flying（飞行怪，数据驱动；取代按名字猜的 getEnemyCategory）', () => {
        it('缺少 flying 字段报错（新加怪必须显式标 true / false，防漏标后永不悬浮、还会挡路）', () => {
            const m = goodMetadata();
            delete m.enemyTypes[0].flying;
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('雪原狼') && e.includes('flying'))).toBe(true);
        });

        it('flying 不是布尔值报错', () => {
            for (const bad of ['true', 1, null, 'yes']) {
                const m = goodMetadata();
                m.enemyTypes[1].flying = bad;
                const { errors } = ConfigValidator.validate(m, {});
                expect(errors.some(e => e.includes('冰原熊') && e.includes('flying')), `flying=${JSON.stringify(bad)}`).toBe(true);
            }
        });
    });

    describe('mapEnemyZones（卷轴种族分区）', () => {
        it('合法的 3 段分区通过', () => {
            const m = goodMetadata();
            m.mapEnemyZones = { 'm1': [['雪原狼'], ['冰原熊'], ['雪原狼', '冰原熊']] };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors).toHaveLength(0);
        });

        it('不是 3 段报错', () => {
            const m = goodMetadata();
            m.mapEnemyZones = { 'm1': [['雪原狼'], ['冰原熊']] };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('mapEnemyZones') && e.includes('3 段'))).toBe(true);
        });

        it('某段引用了不在该地图 mapEnemyMapping 里的怪报错', () => {
            const m = goodMetadata();
            m.enemyTypes.push({ name: '火灵', baseHp: 1 });
            m.mapEnemyMapping['m1'] = ['雪原狼', '冰原熊'];   // 火灵在 enemyTypes 但不在 m1
            m.mapEnemyZones = { 'm1': [['火灵'], ['冰原熊'], ['雪原狼']] };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('火灵') && e.includes('不在该地图'))).toBe(true);
        });

        it('引用不存在的敌人报错', () => {
            const m = goodMetadata();
            m.mapEnemyZones = { 'm1': [['幽灵怪'], ['冰原熊'], ['雪原狼']] };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('幽灵怪') && e.includes('mapEnemyZones'))).toBe(true);
        });
    });

    it('dungeons.enemy_types 引用不存在报错；boss_type 不存在仅告警', () => {
        const m = goodMetadata();
        m.dungeons['d2'] = { enemy_types: ['雪原狼', '幽灵怪'], boss_type: '特殊大魔王' };
        const { errors, warnings } = ConfigValidator.validate(m, {});
        expect(errors.some(e => e.includes('幽灵怪'))).toBe(true);
        expect(warnings.some(w => w.includes('特殊大魔王'))).toBe(true);
    });

    it('boss 剧情 scene 缺失（r{realm}_boss_{name}）应告警', () => {
        const m = goodMetadata();
        // 删掉 boss 场景 → realm0 bossPool '冰原熊' 的剧情将无法触发
        delete m.storyScenes.scenes['r0_boss_冰原熊'];
        const { errors, warnings } = ConfigValidator.validate(m, {});
        expect(errors).toHaveLength(0); // 告警级，不是错误
        expect(warnings.some(w => w.includes('r0_boss_冰原熊') && w.includes('boss 剧情 scene 缺失'))).toBe(true);
    });

    it('mainStoryQuests 的 storyTrigger 是死字段，缺失不报错（回归：避免误报）', () => {
        const m = goodMetadata();
        // 该字段从不被消费，validator 不应再报告它
        m.mainStoryQuests[0].push({ id: 'q2', storyTrigger: 'realm0_dead_field' });
        const { errors } = ConfigValidator.validate(m, {});
        expect(errors.filter(e => e.includes('realm0_dead_field'))).toHaveLength(0);
    });

    it('realmSkills id 重复报错；levels>4 告警（<4 级不告警）', () => {
        const m = goodMetadata();
        m.realmSkills.push({ id: 'powerStrike', levels: [{}, {}] }); // 重复 id
        m.realmSkills.push({ id: 'fiveLevel', levels: [{}, {}, {}, {}, {}] }); // >4 级
        m.realmSkills.push({ id: 'twoLevel', levels: [{}, {}] }); // <4 级，不应告警
        const { errors, warnings } = ConfigValidator.validate(m, {});
        expect(errors.some(e => e.includes('powerStrike') && e.includes('重复'))).toBe(true);
        expect(warnings.some(w => w.includes('fiveLevel'))).toBe(true);
        expect(warnings.some(w => w.includes('twoLevel'))).toBe(false);
    });

    it('dropRates 概率越界报错', () => {
        const m = goodMetadata();
        m.dropRates.normal.white = 1.5;
        const { errors } = ConfigValidator.validate(m, {});
        expect(errors.some(e => e.includes('dropRates') && e.includes('white'))).toBe(true);
    });

    it('FAIL_FAST=true 时有错误则抛出', () => {
        ConfigValidator.FAIL_FAST = true;
        const m = goodMetadata();
        m.mapEnemyMapping['m2'] = ['幽灵怪'];
        expect(() => ConfigValidator.validate(m, {})).toThrow();
    });

    it('metadata 为空直接报错返回', () => {
        const { errors } = ConfigValidator.validate(null, {});
        expect(errors.length).toBeGreaterThan(0);
    });
});
