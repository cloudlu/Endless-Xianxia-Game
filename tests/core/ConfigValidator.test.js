import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ConfigValidator } from '../../src/core/ConfigValidator.js';
import realMetadata from '../../game-metadata.js';
import EquipmentSystem from '../../equipment.js';
import { CombatEngine } from '../../src/combat/CombatEngine.js';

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
            '风魔', '矿工幽灵', '花仙子', '幻影', '迷惘之灵'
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
            expect(errors.some(e => e.includes('幽灵怪') && e.includes('mapChapters') === false && e.includes('mapEnemyZones'))).toBe(true);
        });
    });

    describe('mapChapters（章节化：每图 N 章，每章三段池；mapChapter.js::getChapterConfig / createChapterDistribution 消费）', () => {
        it('合法的多章配置通过', () => {
            const m = goodMetadata();
            m.mapChapters = { 'm1': [
                { name: '入口', zones: [['雪原狼'], ['冰原熊'], ['雪原狼', '冰原熊']] },
                { name: '深处', zones: [['冰原熊'], ['雪原狼'], ['冰原熊']], levelOffset: 2, tint: 0x9fd8ff, tintAlpha: 0.2 }
            ] };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors).toHaveLength(0);
        });

        it('某图章节不是数组 / 为空数组报错（空数组 = 该图无章，getMapChapterCount 退化为 1 但配置意图丢失）', () => {
            const m = goodMetadata();
            m.mapChapters = { 'm1': 'x' };
            let { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('mapChapters') && e.includes('m1'))).toBe(true);
            m.mapChapters = { 'm1': [] };
            ({ errors } = ConfigValidator.validate(m, {}));
            expect(errors.some(e => e.includes('mapChapters') && e.includes('m1'))).toBe(true);
        });

        it('某章不是 3 段 / 某段为空 / 右段为空 报错（右段 = BOSS 区，空了这章就没有 BOSS）', () => {
            const m = goodMetadata();
            m.mapChapters = { 'm1': [{ name: 'a', zones: [['雪原狼'], ['冰原熊']] }] };
            let { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('mapChapters') && e.includes('3 段'))).toBe(true);
            m.mapChapters = { 'm1': [{ name: 'a', zones: [['雪原狼'], [], ['冰原熊']] }] };
            ({ errors } = ConfigValidator.validate(m, {}));
            expect(errors.some(e => e.includes('mapChapters') && e.includes('为空'))).toBe(true);
            m.mapChapters = { 'm1': [{ name: 'a', zones: [['雪原狼'], ['冰原熊'], []] }] };
            ({ errors } = ConfigValidator.validate(m, {}));
            expect(errors.some(e => e.includes('mapChapters') && e.includes('右段'))).toBe(true);
        });

        it('章节名缺失 / 段里引用了不在该图 mapEnemyMapping 的怪 / 不存在的敌人 报错', () => {
            const m = goodMetadata();
            m.mapChapters = { 'm1': [{ zones: [['雪原狼'], ['冰原熊'], ['冰原熊']] }] };
            let { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('mapChapters') && e.includes('name'))).toBe(true);
            m.mapChapters = { 'm1': [{ name: 'a', zones: [['幽灵怪'], ['冰原熊'], ['冰原熊']] }] };
            ({ errors } = ConfigValidator.validate(m, {}));
            expect(errors.some(e => e.includes('幽灵怪') && e.includes('mapChapters'))).toBe(true);
            m.enemyTypes.push({ name: '火灵', baseHp: 1 });
            m.mapChapters = { 'm1': [{ name: 'a', zones: [['火灵'], ['冰原熊'], ['冰原熊']] }] };
            ({ errors } = ConfigValidator.validate(m, {}));
            expect(errors.some(e => e.includes('火灵') && e.includes('不在该地图') && e.includes('mapChapters'))).toBe(true);
        });

        it('levelOffset 非有限数 / tintAlpha 不在 [0, 1] 报错', () => {
            const m = goodMetadata();
            m.mapChapters = { 'm1': [{ name: 'a', zones: [['雪原狼'], ['冰原熊'], ['冰原熊']], levelOffset: 'x' }] };
            let { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('mapChapters') && e.includes('levelOffset'))).toBe(true);
            m.mapChapters = { 'm1': [{ name: 'a', zones: [['雪原狼'], ['冰原熊'], ['冰原熊']], tintAlpha: 1.5 }] };
            ({ errors } = ConfigValidator.validate(m, {}));
            expect(errors.some(e => e.includes('mapChapters') && e.includes('tintAlpha'))).toBe(true);
        });

        it('2026-12-20 level（怪等级固定区间）：必须是 [lo, hi] 两个 ≥ 1 的整数且 lo ≤ hi，否则报错；合法的不报', () => {
            const m = goodMetadata();
            const bad = (level) => ({ name: 'a', zones: [['雪原狼'], ['冰原熊'], ['冰原熊']], level });
            for (const lv of [[10, 5], [0, 5], [1], [1, 2, 3], '10-20', [1.5, 20], [5, 'x']]) {
                m.mapChapters = { 'm1': [bad(lv)] };
                const { errors } = ConfigValidator.validate(m, {});
                expect(errors.some(e => e.includes('mapChapters') && e.includes('level')), JSON.stringify(lv)).toBe(true);
            }
            m.mapChapters = { 'm1': [bad([1, 10]), bad([11, 30])] };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('level'))).toBe(false);
        });

        it('2026-12-20 landmarks（地标）：数组；每项 x ∈ [0,1]、name / desc 非空字符串、icon 以 fa- 开头；非法报错；不配不报', () => {
            const m = goodMetadata();
            const mk = (landmarks) => ({ name: 'a', zones: [['雪原狼'], ['冰原熊'], ['冰原熊']], landmarks });
            const bads = [
                'nope', [{ x: 0.5 }], [{ x: 0.5, name: 'a' }], [{ x: 0.5, name: 'a', desc: 'b' }],
                [{ x: 1.5, name: 'a', desc: 'bbbbbb', icon: 'fa-x' }], [{ x: 0.5, name: '', desc: 'bbbbbb', icon: 'fa-x' }],
                [{ x: 0.5, name: 'a', desc: 'bbbbbb', icon: 'star' }], [null]
            ];
            for (const lms of bads) {
                m.mapChapters = { 'm1': [mk(lms)] };
                const { errors } = ConfigValidator.validate(m, {});
                expect(errors.some(e => e.includes('mapChapters') && e.includes('landmarks')), JSON.stringify(lms)).toBe(true);
            }
            m.mapChapters = { 'm1': [mk([{ x: 0.2, name: '断桥', desc: '桥断了。', icon: 'fa-archway' }]), mk(undefined)] };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('landmarks'))).toBe(false);
        });

        it('真实 game-metadata.js：10 张野外图都有 ≥ 3 章，且第 1 章 zones = mapEnemyZones（老玩家进图无感）', () => {
            const maps = Object.keys(realMetadata.mapEnemyMapping);
            expect(Object.keys(realMetadata.mapChapters).sort()).toEqual(maps.sort());
            for (const id of maps) {
                const ch = realMetadata.mapChapters[id];
                expect(ch.length, id).toBeGreaterThanOrEqual(3);
                expect(ch[0].zones, id).toEqual(realMetadata.mapEnemyZones[id]);
            }
            const { errors } = ConfigValidator.validate(realMetadata, {});
            expect(errors).toHaveLength(0);
        });
    });

    it('dungeons.enemy_types 引用不存在报错；boss_type 不存在仅告警', () => {
        const md = goodMetadata();
        md.dungeons.d1.enemy_types = ['不存在的怪'];
        md.dungeons.d1.boss_type = '不存在的Boss';
        const { errors, warnings } = ConfigValidator.validate(md, {});
        expect(errors.some(e => e.includes('dungeons["d1"].enemy_types'))).toBe(true);
        expect(errors.some(e => e.includes('boss_type'))).toBe(false);
        expect(warnings.some(w => w.includes('boss_type'))).toBe(true);
    });

    // 2026-12-19：validator 原来只查 metadata.dungeons，但真实 game-metadata.js 里的键是 resourceDungeons——
    // 这条校验从未对线上配置生效（死契约）。图鉴 key 可达（collectionKeyReachable）依赖 enemy_types 名字真实存在。
    it('resourceDungeons.enemy_types 引用不存在报错（真实 metadata 的键是 resourceDungeons，不是 dungeons）', () => {
        const md = goodMetadata();
        delete md.dungeons;
        md.resourceDungeons = { spirit_stone_mine: { name: '灵石矿脉', enemy_types: ['雪原狼', '不存在的怪'], boss_type: '不存在的Boss' } };
        const { errors, warnings } = ConfigValidator.validate(md, {});
        expect(errors.some(e => e.includes('resourceDungeons["spirit_stone_mine"].enemy_types') && e.includes('不存在的怪'))).toBe(true);
        expect(errors.some(e => e.includes('boss_type'))).toBe(false);
        expect(warnings.some(w => w.includes('resourceDungeons["spirit_stone_mine"].boss_type'))).toBe(true);
    });

    it('dungeons.enemy_types 引用不存在报错；boss_type 不存在仅告警（第二个副本）', () => {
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

    describe('装备表（equipment.js::generateEquipment / calculateStatsFromTemplate 消费的路径）', () => {
        /** 维数与真实配置一致：6 境界；数值缩小 */
        const goodEquipment = () => ({
            equipmentTemplates: [
                { type: 'weapon', baseStats: { attack: 10, criticalRate: 0.01 }, nameSuffixes: Array.from({ length: 6 }, (_, r) => [`剑${r}`, `刀${r}`]) },
                { type: 'armor', baseStats: { defense: 5 }, nameSuffixes: Array.from({ length: 6 }, (_, r) => [`甲${r}`]) }
            ],
            equipmentRarities: [
                { name: 'white', displayName: '凡品', statCount: 1, multiplier: 1, pctMultiplier: 1 },
                { name: 'blue', displayName: '灵品', statCount: 2, multiplier: 1.5, pctMultiplier: 1.5 }
            ],
            equipmentPrefixesByRealm: Array.from({ length: 6 }, () => ['', '青']),
            equipmentSlotConfig: { weapon: { name: '武器' }, armor: { name: '护甲' } },
            dropRates: { normal: { white: 0.5, blue: 0.5 } }
        });
        const withEq = () => { const m = goodMetadata(); Object.assign(m, goodEquipment()); return m; };

        it('合法装备表通过（0 错误 0 警告）', () => {
            const { errors, warnings } = ConfigValidator.validate(withEq(), {});
            expect(errors).toEqual([]);
            expect(warnings).toEqual([]);
        });

        it('装备表整体缺失时不报错（goodMetadata 里没有这些表，validator 只校验存在的表）', () => {
            const { errors } = ConfigValidator.validate(goodMetadata(), {});
            expect(errors).toHaveLength(0);
        });

        it('nameSuffixes 维数 != equipmentPrefixesByRealm 维数报错（超出时 generateEquipment 取 nameSuffixes[realm] 为 undefined → TypeError）', () => {
            const m = withEq();
            m.equipmentTemplates[0].nameSuffixes = [['剑'], ['刀']];      // 2 维 vs 6 维
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('weapon') && e.includes('nameSuffixes') && e.includes('6'))).toBe(true);
        });

        it('nameSuffixes 是一维数组报错（generateEquipment 按 Array.isArray(nameSuffixes[0]) 判二维，一维时 realm>0 取到字符串）', () => {
            const m = withEq();
            m.equipmentTemplates[1].nameSuffixes = ['甲', '衣'];
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('armor') && e.includes('nameSuffixes'))).toBe(true);
        });

        it('某境界 nameSuffixes 为空数组报错（suffixPool.length 为 0 → 永远叫"装备"）', () => {
            const m = withEq();
            m.equipmentTemplates[0].nameSuffixes[3] = [];
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('weapon') && e.includes('nameSuffixes') && e.includes('[3]'))).toBe(true);
        });

        it('baseStats 缺失 / 为空报错（Object.keys(undefined) 抛）', () => {
            for (const bad of [undefined, {}, null]) {
                const m = withEq();
                if (bad === undefined) delete m.equipmentTemplates[0].baseStats; else m.equipmentTemplates[0].baseStats = bad;
                const { errors } = ConfigValidator.validate(m, {});
                expect(errors.some(e => e.includes('weapon') && e.includes('baseStats')), `baseStats=${JSON.stringify(bad)}`).toBe(true);
            }
        });

        it('baseStats 里有非有限数值报错', () => {
            const m = withEq();
            m.equipmentTemplates[0].baseStats.attack = -Infinity;
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('weapon') && e.includes('attack'))).toBe(true);
        });

        it('模板 type 重复报错（generateEquipment 用 find 取第一个，第二个永远生成不到）', () => {
            const m = withEq();
            m.equipmentTemplates.push({ ...m.equipmentTemplates[1] });
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('equipmentTemplates') && e.includes('重复') && e.includes('armor'))).toBe(true);
        });

        it('equipmentPrefixesByRealm 某维为空数组报错（prefix 永远 ""，境界命名失效）', () => {
            const m = withEq();
            m.equipmentPrefixesByRealm[2] = [];
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('equipmentPrefixesByRealm') && e.includes('[2]'))).toBe(true);
        });

        it('equipmentRarities：name 重复 / statCount 非正整数 / multiplier 或 pctMultiplier 非正数 报错', () => {
            const m = withEq();
            m.equipmentRarities.push({ name: 'white', statCount: 1, multiplier: 1, pctMultiplier: 1 });
            m.equipmentRarities[1].statCount = 0;
            const r1 = ConfigValidator.validate(m, {});
            expect(r1.errors.some(e => e.includes('equipmentRarities') && e.includes('重复') && e.includes('white'))).toBe(true);
            expect(r1.errors.some(e => e.includes('blue') && e.includes('statCount'))).toBe(true);

            const m2 = withEq();
            m2.equipmentRarities[1].multiplier = -1;
            m2.equipmentRarities[0].pctMultiplier = 0;
            const r2 = ConfigValidator.validate(m2, {});
            expect(r2.errors.some(e => e.includes('blue') && e.includes('multiplier'))).toBe(true);
            expect(r2.errors.some(e => e.includes('white') && e.includes('pctMultiplier'))).toBe(true);
        });

        it('equipmentRarities 新字段（E8）：craftSuccess / craftNext / disassemble / refreshCostMultiplier / displayName 可选；合法通过，非法报错', () => {
            const m = withEq();
            Object.assign(m.equipmentRarities[0], {
                craftSuccess: { base: 100, decay: 0.88 }, craftNext: 'blue',
                disassemble: { spiritStones: 5, iron: 15 }, refreshCostMultiplier: 1
            });
            Object.assign(m.equipmentRarities[1], {
                craftSuccess: { base: 100, decay: 0.88 }, craftNext: null,
                disassemble: { spiritStones: 12, iron: 30 }, refreshCostMultiplier: 1.5
            });
            expect(ConfigValidator.validate(m, {}).errors).toEqual([]);

            const bad = withEq();
            Object.assign(bad.equipmentRarities[0], {
                craftSuccess: { base: -1, decay: 0 }, craftNext: 'nope',
                disassemble: { spiritStones: -1, iron: 'x' }, refreshCostMultiplier: 0, displayName: ''
            });
            const { errors } = ConfigValidator.validate(bad, {});
            expect(errors.some(e => e.includes('white') && e.includes('craftSuccess.base'))).toBe(true);
            expect(errors.some(e => e.includes('white') && e.includes('craftSuccess.decay'))).toBe(true);
            expect(errors.some(e => e.includes('white') && e.includes('craftNext') && e.includes('nope'))).toBe(true);
            expect(errors.some(e => e.includes('white') && e.includes('disassemble.spiritStones'))).toBe(true);
            expect(errors.some(e => e.includes('white') && e.includes('disassemble.iron'))).toBe(true);
            expect(errors.some(e => e.includes('white') && e.includes('refreshCostMultiplier'))).toBe(true);
            expect(errors.some(e => e.includes('white') && e.includes('displayName'))).toBe(true);

            const badType = withEq();
            badType.equipmentRarities[0].craftSuccess = 'x';
            badType.equipmentRarities[0].disassemble = null;
            const r2 = ConfigValidator.validate(badType, {});
            expect(r2.errors.some(e => e.includes('white') && e.includes('craftSuccess'))).toBe(true);
            expect(r2.errors.some(e => e.includes('white') && e.includes('disassemble'))).toBe(true);
        });

        it('dropRates 引用了 equipmentRarities 里没有的品质报错（generateEquipment 拿不到 rarityInfo → 静默按 statCount 1 / multiplier 1 生成）', () => {
            const m = withEq();
            m.dropRates.normal.purple = 0.1;
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('purple') && e.includes('equipmentRarities'))).toBe(true);
        });

        it('equipmentSlotConfig 的槽位在模板表里不存在报错（该槽位掉落永远走"默认装备"分支）', () => {
            const m = withEq();
            m.equipmentSlotConfig.ring = { name: '戒指' };
            const { errors } = ConfigValidator.validate(m, {});
            expect(errors.some(e => e.includes('ring') && e.includes('equipmentTemplates'))).toBe(true);
        });

        it('真实 game-metadata.js 的装备表全部通过新规则', () => {
            const { errors, warnings } = ConfigValidator.validate(realMetadata, {});
            expect(errors.filter(e => /equipment|nameSuffixes|baseStats/.test(e))).toEqual([]);
            expect(warnings.filter(w => /equipment|nameSuffixes|baseStats/.test(w))).toEqual([]);
        });

        // 下面两条证明「validator 报的 = 运行时真的会坏」，不是凭空想象的规则。
        // 用真实 EquipmentSystem 跑同一份坏数据：运行时抛 / 静默生成垃圾 ⇔ validator 必须报错。
        const REAL_SIZES = (() => { const ctx = { module: { exports: {} } }; vm.runInNewContext(readFileSync(new URL('../../sizes.js', import.meta.url), 'utf8'), ctx); return ctx.module.exports; })();
        const mkRealSystem = (metadata) => {
            globalThis.SIZES = REAL_SIZES; globalThis.CombatEngine = CombatEngine;
            return new EquipmentSystem({ persistentState: { player: { realm: { currentRealm: 0 }, luck: 0, equipment: {}, inventory: [] }, resources: {} }, transientState: { enemy: {} }, metadata, addBattleLog() {}, invalidateEquipmentEffectsCache() {} });
        };

        it('nameSuffixes 维数不足：运行时真的抛 TypeError ⇔ validator 报错', () => {
            const broken = JSON.parse(JSON.stringify(realMetadata));
            const w = broken.equipmentTemplates.find(t => t.type === 'weapon');
            w.nameSuffixes = w.nameSuffixes.slice(0, 2);                          // 砍到 2 维
            const { errors } = ConfigValidator.validate(broken, {});
            expect(errors.some(e => e.includes('weapon') && e.includes('nameSuffixes'))).toBe(true);
            const s = mkRealSystem(broken);
            expect(() => s.generateEquipment('weapon', 2, 'blue')).not.toThrow();   // 境界 1 仍在范围内
            expect(() => s.generateEquipment('weapon', 3, 'blue')).toThrow(TypeError); // 境界 2 超出 → undefined.length
        });

        it('dropRates 引用不存在的品质：运行时静默生成 1 条属性 / 倍率 1 的装备 ⇔ validator 报错', () => {
            const broken = JSON.parse(JSON.stringify(realMetadata));
            broken.dropRates.normal.purple_x = 0.1;
            const { errors } = ConfigValidator.validate(broken, {});
            expect(errors.some(e => e.includes('purple_x') && e.includes('equipmentRarities'))).toBe(true);
            const e = mkRealSystem(broken).generateEquipment('weapon', 1, 'purple_x');
            expect(Object.keys(e.stats)).toHaveLength(1);
            expect(e.rarityMultiplier).toBe(1);
        });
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
