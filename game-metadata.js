// 游戏元数据 - 共享的游戏数据

const gameMetadata = {
    // 装备品质定义（简化为5个品质：白、蓝、紫、金、彩）
    // multiplier: 整数属性乘数，pctMultiplier: 百分比属性乘数
    equipmentRarities: [
        // E8：品质查表唯一来源。旧 equipment.js（成功率 / 刷新系数 / 分解返还）与 game.js（中文名）里的重复表都改读这里。
        // craftSuccess: 合成成功率 = floor(base × decay^(境界档−1))；craftNext: 下一品质（null = 已是最高品质）
        // disassemble: 分解基础返还；refreshCostMultiplier: 刷新属性品质系数
        { name: "white", displayName: "白色", multiplier: 1.0, pctMultiplier: 1.0, statCount: 1, craftSuccess: { base: 100, decay: 0.88 }, craftNext: "blue", disassemble: { spiritStones: 5, iron: 15 }, refreshCostMultiplier: 1.0 },
        { name: "blue", displayName: "蓝色", multiplier: 1.5, pctMultiplier: 1.2, statCount: 2, craftSuccess: { base: 100, decay: 0.88 }, craftNext: "purple", disassemble: { spiritStones: 12, iron: 30 }, refreshCostMultiplier: 1.5 },
        { name: "purple", displayName: "紫色", multiplier: 2.2, pctMultiplier: 1.4, statCount: 3, craftSuccess: { base: 90, decay: 0.88 }, craftNext: "gold", disassemble: { spiritStones: 20, iron: 50 }, refreshCostMultiplier: 2.0 },
        { name: "gold", displayName: "黄金", multiplier: 3.2, pctMultiplier: 1.6, statCount: 4, craftSuccess: { base: 40, decay: 0.75 }, craftNext: "rainbow", disassemble: { spiritStones: 30, iron: 75 }, refreshCostMultiplier: 2.8 },
        { name: "rainbow", displayName: "彩色", multiplier: 4.5, pctMultiplier: 2.0, statCount: 5, craftSuccess: { base: 70, decay: 0.88 }, craftNext: null, disassemble: { spiritStones: 50, iron: 110 }, refreshCostMultiplier: 4.0 }
    ],
    
    // 装备模板
    equipmentTemplates: [
        {
            type: "weapon",
            baseStats: { attack: 5, speed: 2, luck: 2, criticalRate: 0.05, critDamage: 10 },
            // 剑、刀、枪、棍、斧、杖（6后缀 × 6境界）
            nameSuffixes: [
                ['铁剑','钢刀','木枪','木棍','石斧','木杖'],         // 武者境
                ['长剑','长刀','长枪','齐眉棍','战斧','法杖'],       // 炼气境
                ['重剑','大刀','重枪','哨棒','巨斧','灵杖'],         // 筑基境
                ['宝剑','宝刀','银枪','降魔棍','金斧','仙杖'],       // 金丹境
                ['神剑','神刀','神枪','神棍','神斧','神杖'],         // 元婴境
                ['天剑','天刀','天枪','天棍','天斧','天杖']          // 化神境
            ]
        },
        {
            type: "armor",
            baseStats: { defense: 3, hp: 8, speed: 1, dodgeRate: 0.05 },
            // 袍、衣、铠、甲、衫、褂（6后缀 × 6境界）
            nameSuffixes: [
                ['布袍','布衣','皮铠','铁甲','布衫','布褂'],         // 武者境
                ['长袍','法衣','铜铠','银甲','道衫','道褂'],         // 炼气境
                ['战袍','战衣','精铁铠','金甲','武衫','战褂'],       // 筑基境
                ['宝袍','宝衣','宝铠','宝甲','仙衫','宝褂'],         // 金丹境
                ['神袍','神衣','神铠','神甲','神衫','神褂'],         // 元婴境
                ['天袍','天衣','天铠','天甲','天衫','天褂']          // 化神境
            ]
        },
        {
            type: "helmet",
            baseStats: { defense: 2, hp: 10, luck: 2, accuracy: 0.1 },
            // 冠、帽、盔、巾、环、带（6后缀 × 6境界）
            nameSuffixes: [
                ['布冠','布帽','皮盔','头巾','铁环','布带'],         // 武者境
                ['道冠','道帽','铁盔','方巾','银环','丝带'],         // 炼气境
                ['玉冠','玉帽','精铁盔','武巾','金环','锦带'],       // 筑基境
                ['宝冠','宝帽','宝盔','仙巾','宝环','宝带'],         // 金丹境
                ['神冠','神帽','神盔','神巾','神环','神带'],         // 元婴境
                ['天冠','天帽','天盔','天巾','天环','天带']          // 化神境
            ]
        },
        {
            type: "boots",
            baseStats: { defense: 1, luck: 1, speed: 3, moveSpeed: 0.1 },
            // 靴、鞋、履、步、行、踏（6后缀 × 6境界）
            nameSuffixes: [
                ['布靴','布鞋','草履','木步','铁行','布踏'],         // 武者境
                ['道靴','道鞋','布履','云步','银行','云踏'],         // 炼气境
                ['战靴','战鞋','皮履','风步','金行','风踏'],         // 筑基境
                ['宝靴','宝鞋','宝履','飞步','宝行','宝踏'],         // 金丹境
                ['神靴','神鞋','神履','神步','神行','神踏'],         // 元婴境
                ['天靴','天鞋','天履','天步','天行','天踏']          // 化神境
            ]
        },
        {
            type: "pants",
            baseStats: { defense: 2, hp: 8, speed: 2, tenacity: 0.05 },
            // 裙、裳、裤、绔、袴、服（6后缀 × 6境界）
            nameSuffixes: [
                ['布裙','布裳','麻裤','布绔','粗袴','短服'],         // 武者境
                ['道裙','道裳','丝裤','丝绔','锦袴','道服'],         // 炼气境
                ['战裙','战裳','革裤','革绔','锦袴','战服'],         // 筑基境
                ['宝裙','宝裳','宝裤','宝绔','仙袴','仙服'],         // 金丹境
                ['神裙','神裳','神裤','神绔','神袴','神服'],         // 元婴境
                ['天裙','天裳','天裤','天绔','天袴','天服']          // 化神境
            ]
        },
        {
            type: "amulet",
            baseStats: { luck: 3, maxEnergy: 15, speed: 2, energyRegen: 0.05 },  // 改为加灵力上限
            // 符、佩、牌、坠、珠、玉（6后缀 × 6境界）
            nameSuffixes: [
                ['木符','木佩','铁牌','石坠','木珠','原玉'],         // 武者境
                ['灵符','玉佩','铜牌','银坠','灵珠','灵玉'],         // 炼气境
                ['宝符','宝佩','银牌','金坠','宝珠','宝玉'],         // 筑基境
                ['仙符','仙佩','金牌','宝坠','仙珠','仙玉'],         // 金丹境
                ['神符','神佩','神牌','神坠','神珠','神玉'],         // 元婴境
                ['天符','天佩','天牌','天坠','天珠','天玉']          // 化神境
            ]
        },
        {
            type: "spiritTreasure",
            baseStats: { luck: 3, maxEnergy: 20, energyRegen: 0.08, speed: 2 },  // 改为加灵力上限
            // 珠、鼎、鉴、钟、莲、塔（6后缀 × 6境界）
            nameSuffixes: [
                ['木珠','木鼎','铜鉴','铁钟','铜莲','木塔'],         // 武者境
                ['灵珠','灵鼎','灵鉴','道钟','灵莲','石塔'],         // 炼气境
                ['宝珠','宝鼎','宝鉴','金钟','宝莲','宝塔'],         // 筑基境
                ['仙珠','仙鼎','仙鉴','仙钟','仙莲','仙塔'],         // 金丹境
                ['神珠','神鼎','神鉴','神钟','神莲','神塔'],         // 元婴境
                ['天珠','天鼎','天鉴','天钟','天莲','天塔']          // 化神境
            ]
        },
        {
            type: "magicArtifact",
            baseStats: { attack: 4, defense: 2, hp: 8, criticalRate: 0.08 },
            // 杖、扇、铃、印、幡、鼎（6后缀 × 6境界）
            nameSuffixes: [
                ['木杖','木扇','铜铃','木印','布幡','铜鼎'],         // 武者境
                ['法杖','灵扇','银铃','法印','灵幡','法鼎'],         // 炼气境
                ['灵杖','宝扇','金铃','宝印','宝幡','宝鼎'],         // 筑基境
                ['仙杖','仙扇','仙铃','仙印','仙幡','仙鼎'],         // 金丹境
                ['神杖','神扇','神铃','神印','神幡','神鼎'],         // 元婴境
                ['天杖','天扇','天铃','天印','天幡','天鼎']          // 化神境
            ]
        }
    ],

    // 装备槽位统一配置（新增装备只需在此添加一条）
    // image：单图兜底。分境界变体图 imagesByRealm 在文件末尾从此字段派生（equip-{type}-cut.webp → equip-{type}-{境界序号}-cut.webp），
    // 不在这里逐槽位手写 48 条路径。
    equipmentSlotConfig: {
        weapon:         { name: '武器', icon: 'fa-khanda',       image: 'Images/qstyle/equip-weapon-cut.webp',          fallbackIcon: 'fa-khanda',       order: 1 },
        helmet:         { name: '头盔', icon: 'fa-hat-wizard',   image: 'Images/qstyle/equip-helmet-cut.webp',          fallbackIcon: 'fa-hat-wizard',   order: 2 },
        armor:          { name: '护甲', icon: 'fa-shield',       image: 'Images/qstyle/equip-armor-cut.webp',           fallbackIcon: 'fa-shield',       order: 3 },
        spiritTreasure: { name: '灵宝', icon: 'fa-gem',          image: 'Images/qstyle/equip-spirit-treasure-cut.webp', fallbackIcon: 'fa-gem',          order: 4 },
        pants:          { name: '下裳', icon: 'fa-user',         image: 'Images/qstyle/equip-pants-cut.webp',           fallbackIcon: 'fa-user',         order: 5 },
        boots:          { name: '靴子', icon: 'fa-shoe-prints',  image: 'Images/qstyle/equip-boots-cut.webp',           fallbackIcon: 'fa-shoe-prints',  order: 6 },
        magicArtifact:  { name: '法器', icon: 'fa-wand-sparkles',image: 'Images/qstyle/equip-magic-artifact-cut.webp',  fallbackIcon: 'fa-wand-sparkles',order: 7 },
        amulet:         { name: '护符', icon: 'fa-scroll',       image: 'Images/qstyle/equip-amulet-cut.webp',          fallbackIcon: 'fa-scroll',       order: 8 }
    },

    // 装备前缀按境界×品质分级 [realm][rarityIndex]
    // rarityIndex: 0=白, 1=蓝, 2=紫, 3=金, 4=彩
    // 注意：白色品质统一使用朴素材质（铁/铜类），避免与资源名（灵木、玄铁、灵石）冲突
    equipmentPrefixesByRealm: [
        // 武者境 (realm 0)
        ["凡铁", "精钢", "百炼", "青铜", "白银"],
        // 炼气境 (realm 1)
        ["青铜", "寒铁", "青玉", "紫玉", "水晶"],
        // 筑基境 (realm 2)
        ["精铁", "龙泉", "紫金", "玄冰", "天蚕"],
        // 金丹境 (realm 3)
        ["寒铁", "紫霄", "太乙", "天罡", "玄冥"],
        // 元婴境 (realm 4)
        ["仙铜", "九天", "混元", "太虚", "两仪"],
        // 化神境 (realm 5)
        ["苍铁", "鸿蒙", "混沌", "须弥", "造化"]
    ],

    // 突破石掉落配置（F2P 闭环关键）：普通怪不掉、精英低概率（F2P 主通道）、Boss 按境界递增
    // 调整这些数值即可独立调节突破石经济，互不牵连（北极星 3：平衡易调整）
    breakthroughDropRates: {
        normal: 0,        // 普通怪不掉落
        elite: 0.20,      // 精英怪 20% 概率（免费玩家突破石主来源）
        boss: {
            baseChance: 0.05,           // 基础 5%
            perRealmBonus: 0.05,        // 每提升一个境界 +5%
            maxChance: 0.5,             // 封顶 50%
            realm0OnlyAtStage10: true   // 武者境仅 stage10 Boss 掉落（保留原设计）
        },
        amount: { min: 1, max: 3 },     // 命中后掉落数量区间
        amountPerRealm: 1               // 每提升一个境界，区间上下限各 +1（高境界需求更高）
    },

    // 突破石需求缩放：realmConfig 中的原始数值按境界乘以对应系数。
    // 旧表是为“每只精英都掉 1-3 个”的经济设计的，与低掉率组合后完全不可达。
    // 系数按境界递减：每次突破等级重置为 1，高境界需要重新升 50~65 级，
    // 若需求同步线性增长，化神境需要 7000+ 次精英击杀，节奏会彻底卡死。
    // 目标：每个境界全程 ≈ 150~400 次精英击杀（按精英 20% 掉率、数量 1~3+境界 估算）。
    breakthroughStoneRequirementScale: {
        base: 0.1,                      // 武者/炼气
        perRealm: [0.1, 0.1, 0.06, 0.02, 0.01, 0.005]
    },

    // 装备掉落概率配置（5个品质：白、蓝、紫、金、彩）
    dropRates: {
        // 普通怪物掉率
        normal: {
            white: 0.50,
            blue: 0.30,
            purple: 0.148,
            gold: 0.05,
            rainbow: 0.002   // 0.2%（原1%）
        },
        // 精英怪物掉率
        elite: {
            white: 0.30,
            blue: 0.35,
            purple: 0.20,
            gold: 0.145,
            rainbow: 0.005   // 0.5%（原3%）
        },
        // BOSS掉率
        boss: {
            white: 0.10,
            blue: 0.30,
            purple: 0.30,
            gold: 0.285,
            rainbow: 0.015   // 1.5%（原8%）
        }
    },
    
    // 敌人类型
    enemyTypes: [
        {
            name: "雪原狼",
            id: "snow_wolf",
            baseHp: 28,
            baseAttack: 7,
            baseDefense: 2,
            baseSpeed: 12,
            baseAccuracy: 95,
            baseDodge: 15,
            expMultiplier: 1,
            resourceMultiplier: 1,
            icon: "fa-skull",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20snow%20wolf%2C%20cute%20style%2C%20winter%20theme%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "冰原熊",
            id: "ice_bear",
            baseHp: 48,
            baseAttack: 11,
            baseDefense: 4,
            baseSpeed: 8,
            baseAccuracy: 90,
            baseDodge: 5,
            expMultiplier: 1.5,
            resourceMultiplier: 1.2,
            icon: "fa-paw",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20ice%20bear%2C%20cute%20style%2C%20winter%20theme%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "冰霜巨人",
            id: "frost_giant",
            baseHp: 48,
            baseAttack: 13,
            baseDefense: 5,
            baseSpeed: 6,
            baseAccuracy: 85,
            baseDodge: 3,
            expMultiplier: 2,
            resourceMultiplier: 1.5,
            icon: "fa-user",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20frost%20giant%2C%20cute%20style%2C%20winter%20theme%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "妖狐王",
            id: "fox_demon_king",
            baseHp: 130,
            baseAttack: 48,
            baseDefense: 14,
            baseSpeed: 16,
            baseAccuracy: 96,
            baseDodge: 28,
            expMultiplier: 2.3,
            resourceMultiplier: 1.55,
            icon: "fa-cat",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20fox%20king%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // 海滩地图敌人 (Realm 1)
        {
            name: "蟹将",
            id: "crab_soldier",
            baseHp: 50,
            baseAttack: 9,
            baseDefense: 5,
            baseSpeed: 6,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 1.6,
            resourceMultiplier: 1.25,
            icon: "fa-grip-lines",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20crab%20general%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "虾兵",
            id: "shrimp_soldier",
            baseHp: 42,
            baseAttack: 8,
            baseDefense: 4,
            baseSpeed: 8,
            baseAccuracy: 90,
            baseDodge: 10,
            expMultiplier: 1.5,
            resourceMultiplier: 1.2,
            icon: "fa-shrimp",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20shrimp%20soldier%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "贝壳精",
            id: "shell_spirit",
            baseHp: 52,
            baseAttack: 9,
            baseDefense: 5,
            baseSpeed: 5,
            baseAccuracy: 85,
            baseDodge: 6,
            expMultiplier: 1.5,
            resourceMultiplier: 1.2,
            icon: "fa-circle",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20shell%20spirit%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "海马精",
            id: "seahorse_spirit",
            baseHp: 65,
            baseAttack: 14,
            baseDefense: 6,
            baseSpeed: 9,
            baseAccuracy: 92,
            baseDodge: 14,
            expMultiplier: 2.0,
            resourceMultiplier: 1.4,
            icon: "fa-horse",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20seahorse%20spirit%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // 平原地图敌人 (Realm 2)
        {
            name: "草原狮",
            id: "plains_lion",
            baseHp: 80,
            baseAttack: 18,
            baseDefense: 8,
            baseSpeed: 10,
            baseAccuracy: 92,
            baseDodge: 12,
            expMultiplier: 2.0,
            resourceMultiplier: 1.4,
            icon: "fa-cat",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20grassland%20lion%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "花豹",
            id: "spotted_leopard",
            baseHp: 90,
            baseAttack: 19,
            baseDefense: 7,
            baseSpeed: 14,
            baseAccuracy: 94,
            baseDodge: 18,
            expMultiplier: 2.2,
            resourceMultiplier: 1.5,
            icon: "fa-paw",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20leopard%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "草原之王",
            id: "plains_king",
            baseHp: 140,
            baseAttack: 36,
            baseDefense: 12,
            baseSpeed: 11,
            baseAccuracy: 95,
            baseDodge: 15,
            expMultiplier: 3.5,
            resourceMultiplier: 2.5,
            icon: "fa-crown",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20king%20of%20grassland%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // 峡谷地图敌人 (Realm 3)
        {
            name: "风灵",
            id: "wind_spirit",
            baseHp: 130,
            baseAttack: 25,
            baseDefense: 6,
            baseSpeed: 18,
            baseAccuracy: 93,
            baseDodge: 20,
            expMultiplier: 2.4,
            resourceMultiplier: 1.6,
            icon: "fa-wind",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20canyon%20wind%20spirit%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "秃鹫",
            id: "vulture",
            baseHp: 130,
            baseAttack: 22,
            baseDefense: 7,
            baseSpeed: 13,
            baseAccuracy: 90,
            baseDodge: 14,
            expMultiplier: 2.3,
            resourceMultiplier: 1.55,
            icon: "fa-dove",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20vulture%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "岩蛇",
            id: "rock_snake",
            baseHp: 140,
            baseAttack: 24,
            baseDefense: 9,
            baseSpeed: 9,
            baseAccuracy: 88,
            baseDodge: 10,
            expMultiplier: 2.5,
            resourceMultiplier: 1.7,
            icon: "fa-strikethrough",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20rock%20snake%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "峡谷领主",
            id: "canyon_lord",
            baseHp: 64,
            baseAttack: 39,
            baseDefense: 14,
            baseSpeed: 12,
            baseAccuracy: 95,
            baseDodge: 16,
            expMultiplier: 4.0,
            resourceMultiplier: 3.0,
            icon: "fa-chess-king",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20canyon%20lord%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // 沙漠地图敌人 (Realm 3)
        {
            name: "沙暴魔",
            id: "sandstorm_demon",
            baseHp: 200,
            baseAttack: 34,
            baseDefense: 12,
            baseSpeed: 16,
            baseAccuracy: 88,
            baseDodge: 18,
            expMultiplier: 3.2,
            resourceMultiplier: 2.2,
            icon: "fa-tornado",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20sandstorm%20demon%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "仙人掌精",
            id: "cactus_spirit",
            baseHp: 200,
            baseAttack: 28,
            baseDefense: 12,
            baseSpeed: 7,
            baseAccuracy: 85,
            baseDodge: 8,
            expMultiplier: 2.8,
            resourceMultiplier: 1.9,
            icon: "fa-tree",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20cactus%20spirit%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "沙漠之王",
            id: "desert_king",
            baseHp: 65,
            baseAttack: 42,
            baseDefense: 14,
            baseSpeed: 13,
            baseAccuracy: 94,
            baseDodge: 17,
            expMultiplier: 4.2,
            resourceMultiplier: 3.2,
            icon: "fa-crown",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20king%20of%20desert%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // 湖泊地图敌人 (Realm 4)
        {
            name: "鲤鱼精",
            id: "carp_spirit",
            baseHp: 150,
            baseAttack: 24,
            baseDefense: 8,
            baseSpeed: 10,
            baseAccuracy: 90,
            baseDodge: 12,
            expMultiplier: 2.6,
            resourceMultiplier: 1.8,
            icon: "fa-fish",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20carp%20spirit%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "淡水鲛人",
            id: "freshwater_merfolk",
            baseHp: 112,
            baseAttack: 35,
            baseDefense: 13,
            baseSpeed: 11,
            baseAccuracy: 92,
            baseDodge: 16,
            expMultiplier: 3.8,
            resourceMultiplier: 2.6,
            icon: "fa-swimmer",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20mermaid%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "湖妖",
            id: "lake_demon",
            baseHp: 128,
            baseAttack: 38,
            baseDefense: 16,
            baseSpeed: 12,
            baseAccuracy: 93,
            baseDodge: 18,
            expMultiplier: 4.2,
            resourceMultiplier: 2.9,
            icon: "fa-water",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20lake%20demon%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "湖怪",
            id: "lake_monster",
            baseHp: 100,
            baseAttack: 54,
            baseDefense: 23,
            baseSpeed: 10,
            baseAccuracy: 90,
            baseDodge: 12,
            expMultiplier: 5.5,
            resourceMultiplier: 4.0,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20lake%20monster%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "碧湖龙王",
            id: "jade_lake_king",
            baseHp: 116,
            baseAttack: 61,
            baseDefense: 26,
            baseSpeed: 13,
            baseAccuracy: 96,
            baseDodge: 20,
            expMultiplier: 6.5,
            resourceMultiplier: 5.0,
            icon: "fa-crown",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20lake%20dragon%20king%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // 洞穴地图敌人 (Realm 5)
        {
            name: "影魔仔",
            id: "shadow_imp",
            baseHp: 370,
            baseAttack: 54,
            baseDefense: 17,
            baseSpeed: 18,
            baseAccuracy: 94,
            baseDodge: 24,
            expMultiplier: 4.5,
            resourceMultiplier: 3.2,
            icon: "fa-moon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20shadow%20bat%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "钻地怪",
            id: "burrower",
            baseHp: 490,
            baseAttack: 67,
            baseDefense: 27,
            baseSpeed: 8,
            baseAccuracy: 86,
            baseDodge: 10,
            expMultiplier: 5.8,
            resourceMultiplier: 4.2,
            icon: "fa-worm",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20underground%20worm%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // 仙境地图敌人 (Realm 5)
        {
            name: "云兽",
            id: "cloud_beast",
            baseHp: 430,
            baseAttack: 63,
            baseDefense: 24,
            baseSpeed: 16,
            baseAccuracy: 95,
            baseDodge: 22,
            expMultiplier: 5.2,
            resourceMultiplier: 3.8,
            icon: "fa-cloud",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20cloud%20beast%2C%20chinese%20mythology%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "山精",
            id: "mountain_spirit",
            baseHp: 48,
            baseAttack: 12,
            baseDefense: 5,
            baseSpeed: 7,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 1.8,
            resourceMultiplier: 1.3,
            icon: "fa-tree",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20mountain%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "水怪",
            id: "water_monster",
            baseHp: 150,
            baseAttack: 24,
            baseDefense: 8,
            baseSpeed: 10,
            baseAccuracy: 90,
            baseDodge: 12,
            expMultiplier: 1.7,
            resourceMultiplier: 1.28,
            icon: "fa-tint",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20water%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "火灵",
            id: "fire_spirit",
            baseHp: 200,
            baseAttack: 28,
            baseDefense: 6,
            baseSpeed: 11,
            baseAccuracy: 90,
            baseDodge: 18,
            expMultiplier: 1.4,
            resourceMultiplier: 1.15,
            icon: "fa-fire",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20fire%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "土妖",
            id: "earth_demon",
            baseHp: 170,
            baseAttack: 54,
            baseDefense: 25,
            baseSpeed: 7,
            baseAccuracy: 86,
            baseDodge: 6,
            expMultiplier: 2.3,
            resourceMultiplier: 1.65,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20earth%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "风魔",
            id: "wind_demon",
            baseHp: 360,
            baseAttack: 48,
            baseDefense: 10,
            baseSpeed: 16,
            baseAccuracy: 93,
            baseDodge: 22,
            expMultiplier: 1.7,
            resourceMultiplier: 1.3,
            icon: "fa-wind",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20wind%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "雷兽",
            id: "thunder_beast",
            baseHp: 116,
            baseAttack: 53,
            baseDefense: 13,
            baseSpeed: 13,
            baseAccuracy: 92,
            baseDodge: 15,
            expMultiplier: 2.0,
            resourceMultiplier: 1.4,
            icon: "fa-bolt",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20thunder%20beast%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "山妖",
            id: "mountain_demon",
            baseHp: 32,
            baseAttack: 8,
            baseDefense: 3,
            baseSpeed: 8,
            baseAccuracy: 89,
            baseDodge: 10,
            expMultiplier: 1.7,
            resourceMultiplier: 1.3,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20mountain%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "岩怪",
            id: "rock_monster",
            baseHp: 45,
            baseAttack: 18,
            baseDefense: 7,
            baseSpeed: 4,
            baseAccuracy: 85,
            baseDodge: 3,
            expMultiplier: 1.9,
            resourceMultiplier: 1.4,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20rock%20golem%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "神雕",
            id: "divine_eagle",
            baseHp: 36,
            baseAttack: 9,
            baseDefense: 3,
            baseSpeed: 18,
            baseAccuracy: 94,
            baseDodge: 25,
            expMultiplier: 1.6,
            resourceMultiplier: 1.2,
            icon: "fa-dove",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20celestial%20eagle%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "石精",
            id: "stone_spirit",
            baseHp: 40,
            baseAttack: 15,
            baseDefense: 6,
            baseSpeed: 5,
            baseAccuracy: 87,
            baseDodge: 5,
            expMultiplier: 1.8,
            resourceMultiplier: 1.35,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20stone%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "山魈",
            id: "mountain_goblin",
            baseHp: 40,
            baseAttack: 10,
            baseDefense: 4,
            baseSpeed: 10,
            baseAccuracy: 90,
            baseDodge: 12,
            expMultiplier: 1.75,
            resourceMultiplier: 1.3,
            icon: "fa-user",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20mountain%20spirit%20monkey%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "树精",
            id: "tree_spirit",
            baseHp: 280,
            baseAttack: 28,
            baseDefense: 12,
            baseSpeed: 6,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 1.8,
            resourceMultiplier: 1.3,
            icon: "fa-tree",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20tree%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "花妖",
            id: "flower_demon",
            baseHp: 200,
            baseAttack: 30,
            baseDefense: 8,
            baseSpeed: 12,
            baseAccuracy: 91,
            baseDodge: 18,
            expMultiplier: 1.5,
            resourceMultiplier: 1.15,
            icon: "fa-leaf",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20flower%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "狐仙",
            id: "fox_fairy",
            baseHp: 250,
            baseAttack: 32,
            baseDefense: 9,
            baseSpeed: 15,
            baseAccuracy: 95,
            baseDodge: 22,
            expMultiplier: 1.6,
            resourceMultiplier: 1.2,
            icon: "fa-cat",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20fox%20fairy%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "鹿灵",
            id: "deer_spirit",
            baseHp: 160,
            baseAttack: 34,
            baseDefense: 10,
            baseSpeed: 14,
            baseAccuracy: 92,
            baseDodge: 20,
            expMultiplier: 1.6,
            resourceMultiplier: 1.2,
            icon: "fa-paw",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20deer%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "木怪",
            id: "wood_monster",
            baseHp: 110,
            baseAttack: 38,
            baseDefense: 14,
            baseSpeed: 7,
            baseAccuracy: 87,
            baseDodge: 7,
            expMultiplier: 1.7,
            resourceMultiplier: 1.25,
            icon: "fa-tree",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20wood%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "藤蔓怪",
            id: "vine_monster",
            baseHp: 180,
            baseAttack: 26,
            baseDefense: 12,
            baseSpeed: 8,
            baseAccuracy: 88,
            baseDodge: 10,
            expMultiplier: 1.6,
            resourceMultiplier: 1.2,
            icon: "fa-leaf",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20vine%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "森林蜘蛛",
            id: "forest_spider",
            baseHp: 160,
            baseAttack: 32,
            baseDefense: 8,
            baseSpeed: 12,
            baseAccuracy: 92,
            baseDodge: 18,
            expMultiplier: 1.5,
            resourceMultiplier: 1.15,
            icon: "fa-spider",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20forest%20spider%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "百花仙子",
            id: "hundred_flower_fairy",
            baseHp: 130,
            baseAttack: 28,
            baseDefense: 6,
            baseSpeed: 14,
            baseAccuracy: 94,
            baseDodge: 22,
            expMultiplier: 1.45,
            resourceMultiplier: 1.1,
            icon: "fa-seedling",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20flower%20fairy%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "森林守护者",
            id: "forest_guardian",
            baseHp: 104,
            baseAttack: 34,
            baseDefense: 19,
            baseSpeed: 9,
            baseAccuracy: 90,
            baseDodge: 12,
            expMultiplier: 2.0,
            resourceMultiplier: 1.5,
            icon: "fa-tree",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20forest%20guardian%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "蛟蛇",
            id: "jiao_snake",
            baseHp: 180,
            baseAttack: 28,
            baseDefense: 12,
            baseSpeed: 13,
            baseAccuracy: 91,
            baseDodge: 16,
            expMultiplier: 1.95,
            resourceMultiplier: 1.38,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20flood%20dragon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "龟妖",
            id: "turtle_demon",
            baseHp: 220,
            baseAttack: 20,
            baseDefense: 18,
            baseSpeed: 5,
            baseAccuracy: 87,
            baseDodge: 3,
            expMultiplier: 2.0,
            resourceMultiplier: 1.4,
            icon: "fa-tint",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20turtle%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "鱼精",
            id: "fish_spirit",
            baseHp: 75,
            baseAttack: 16,
            baseDefense: 6,
            baseSpeed: 14,
            baseAccuracy: 91,
            baseDodge: 20,
            expMultiplier: 1.5,
            resourceMultiplier: 1.2,
            icon: "fa-tint",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20fish%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "水仙",
            id: "water_fairy",
            baseHp: 96,
            baseAttack: 44,
            baseDefense: 14,
            baseSpeed: 14,
            baseAccuracy: 94,
            baseDodge: 18,
            expMultiplier: 1.7,
            resourceMultiplier: 1.25,
            icon: "fa-tint",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20water%20fairy%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "沙妖",
            id: "sand_demon",
            baseHp: 180,
            baseAttack: 32,
            baseDefense: 15,
            baseSpeed: 10,
            baseAccuracy: 89,
            baseDodge: 10,
            expMultiplier: 1.65,
            resourceMultiplier: 1.28,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20sand%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "蝎精",
            id: "scorpion_spirit",
            baseHp: 190,
            baseAttack: 32,
            baseDefense: 14,
            baseSpeed: 11,
            baseAccuracy: 92,
            baseDodge: 12,
            expMultiplier: 1.75,
            resourceMultiplier: 1.3,
            icon: "fa-bug",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20scorpion%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "蛇怪",
            id: "snake_monster",
            baseHp: 60,
            baseAttack: 16,
            baseDefense: 3,
            baseSpeed: 12,
            baseAccuracy: 91,
            baseDodge: 15,
            expMultiplier: 1.55,
            resourceMultiplier: 1.2,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20snake%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "沙漠巨蜥",
            id: "desert_lizard",
            baseHp: 210,
            baseAttack: 30,
            baseDefense: 16,
            baseSpeed: 8,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 1.85,
            resourceMultiplier: 1.35,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20desert%20lizard%20giant%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "沙虫",
            id: "sand_worm",
            baseHp: 80,
            baseAttack: 13,
            baseDefense: 5,
            baseSpeed: 7,
            baseAccuracy: 87,
            baseDodge: 7,
            expMultiplier: 1.7,
            resourceMultiplier: 1.3,
            icon: "fa-bug",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20sand%20worm%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "洞穴蝙蝠",
            id: "cave_bat",
            baseHp: 76,
            baseAttack: 42,
            baseDefense: 8,
            baseSpeed: 19,
            baseAccuracy: 94,
            baseDodge: 25,
            expMultiplier: 1.2,
            resourceMultiplier: 1.05,
            icon: "fa-crow",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20cave%20bat%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "蜘蛛精",
            id: "spider_spirit",
            baseHp: 90,
            baseAttack: 45,
            baseDefense: 10,
            baseSpeed: 10,
            baseAccuracy: 91,
            baseDodge: 15,
            expMultiplier: 1.5,
            resourceMultiplier: 1.15,
            icon: "fa-bug",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20spider%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "蚯蚓怪",
            id: "earthworm_monster",
            baseHp: 120,
            baseAttack: 38,
            baseDefense: 14,
            baseSpeed: 6,
            baseAccuracy: 86,
            baseDodge: 6,
            expMultiplier: 1.6,
            resourceMultiplier: 1.2,
            icon: "fa-bug",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20earthworm%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "洞穴幽灵",
            id: "cave_ghost",
            baseHp: 80,
            baseAttack: 48,
            baseDefense: 8,
            baseSpeed: 14,
            baseAccuracy: 93,
            baseDodge: 20,
            expMultiplier: 1.5,
            resourceMultiplier: 1.15,
            icon: "fa-ghost",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20cave%20ghost%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "钟乳怪",
            id: "stalactite_monster",
            baseHp: 95,
            baseAttack: 44,
            baseDefense: 12,
            baseSpeed: 5,
            baseAccuracy: 86,
            baseDodge: 4,
            expMultiplier: 1.8,
            resourceMultiplier: 1.35,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20stalactite%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "萤石精",
            id: "fluorite_spirit",
            baseHp: 85,
            baseAttack: 46,
            baseDefense: 9,
            baseSpeed: 7,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 1.8,
            resourceMultiplier: 1.35,
            icon: "fa-gem",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20fluorite%20crystal%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "泥浆怪",
            id: "mud_monster",
            baseHp: 130,
            baseAttack: 40,
            baseDefense: 13,
            baseSpeed: 6,
            baseAccuracy: 85,
            baseDodge: 5,
            expMultiplier: 1.9,
            resourceMultiplier: 1.4,
            icon: "fa-tint",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20mud%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "熔岩巨兽",
            id: "lava_behemoth",
            baseHp: 420,
            baseAttack: 38,
            baseDefense: 18,
            baseSpeed: 6,
            baseAccuracy: 85,
            baseDodge: 5,
            expMultiplier: 1.85,
            resourceMultiplier: 1.4,
            icon: "fa-fire",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20lava%20beast%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "彩羽凰",
            id: "plume_phoenix",
            baseHp: 124,
            baseAttack: 52,
            baseDefense: 12,
            baseSpeed: 17,
            baseAccuracy: 95,
            baseDodge: 22,
            expMultiplier: 2.0,
            resourceMultiplier: 1.45,
            icon: "fa-fire",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20phoenix%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "火凤凰",
            id: "fire_phoenix",
            baseHp: 110,
            baseAttack: 54,
            baseDefense: 13,
            baseSpeed: 18,
            baseAccuracy: 96,
            baseDodge: 25,
            expMultiplier: 2.0,
            resourceMultiplier: 1.45,
            icon: "fa-fire",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20fire%20phoenix%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "熔岩史莱姆",
            id: "lava_slime",
            baseHp: 180,
            baseAttack: 24,
            baseDefense: 10,
            baseSpeed: 6,
            baseAccuracy: 88,
            baseDodge: 5,
            expMultiplier: 1.35,
            resourceMultiplier: 1.15,
            icon: "fa-circle",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20lava%20slime%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "火焰精",
            id: "flame_spirit",
            baseHp: 320,
            baseAttack: 38,
            baseDefense: 10,
            baseSpeed: 12,
            baseAccuracy: 90,
            baseDodge: 15,
            expMultiplier: 1.6,
            resourceMultiplier: 1.25,
            icon: "fa-fire-alt",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20fire%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "火山领主",
            id: "volcano_lord",
            baseHp: 144,
            baseAttack: 56,
            baseDefense: 22,
            baseSpeed: 8,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 2.5,
            resourceMultiplier: 1.75,
            icon: "fa-volcano",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20volcano%20lord%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "仙鹤",
            id: "crane",
            baseHp: 280,
            baseAttack: 38,
            baseDefense: 8,
            baseSpeed: 18,
            baseAccuracy: 94,
            baseDodge: 26,
            expMultiplier: 1.65,
            resourceMultiplier: 1.25,
            icon: "fa-dove",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20celestial%20crane%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "麒麟",
            id: "qilin",
            baseHp: 40,
            baseAttack: 16,
            baseDefense: 6,
            baseSpeed: 12,
            baseAccuracy: 92,
            baseDodge: 15,
            expMultiplier: 2.1,
            resourceMultiplier: 1.55,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20qilin%20mythical%20beast%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "龙王",
            id: "dragon_king",
            baseHp: 170,
            baseAttack: 35,
            baseDefense: 15,
            baseSpeed: 10,
            baseAccuracy: 93,
            baseDodge: 12,
            expMultiplier: 2.3,
            resourceMultiplier: 1.65,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20dragon%20king%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "风神",
            id: "wind_god",
            baseHp: 420,
            baseAttack: 60,
            baseDefense: 14,
            baseSpeed: 18,
            baseAccuracy: 96,
            baseDodge: 28,
            expMultiplier: 2.0,
            resourceMultiplier: 1.45,
            icon: "fa-wind",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20wind%20god%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "天将",
            id: "heavenly_general",
            baseHp: 480,
            baseAttack: 64,
            baseDefense: 20,
            baseSpeed: 14,
            baseAccuracy: 94,
            baseDodge: 16,
            expMultiplier: 2.1,
            resourceMultiplier: 1.5,
            icon: "fa-user-shield",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20celestial%20general%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "仙人",
            id: "immortal",
            baseHp: 450,
            baseAttack: 62,
            baseDefense: 14,
            baseSpeed: 16,
            baseAccuracy: 95,
            baseDodge: 24,
            expMultiplier: 1.95,
            resourceMultiplier: 1.42,
            icon: "fa-user-tie",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20immortal%20sage%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "天女",
            id: "heavenly_maiden",
            baseHp: 240,
            baseAttack: 34,
            baseDefense: 6,
            baseSpeed: 16,
            baseAccuracy: 95,
            baseDodge: 28,
            expMultiplier: 1.75,
            resourceMultiplier: 1.3,
            icon: "fa-feather-alt",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20celestial%20maiden%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "元始天尊",
            id: "yuanshi_tianzun",
            baseHp: 176,
            baseAttack: 66,
            baseDefense: 28,
            baseSpeed: 12,
            baseAccuracy: 97,
            baseDodge: 18,
            expMultiplier: 2.8,
            resourceMultiplier: 1.95,
            icon: "fa-crown",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20primordial%20celestial%20lord%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        // ========== 副本专用敌人 ==========
        {
            name: "矿石怪",
            id: "ore_monster",
            baseHp: 55,
            baseAttack: 12,
            baseDefense: 8,
            baseSpeed: 6,
            baseAccuracy: 85,
            baseDodge: 5,
            expMultiplier: 1.5,
            resourceMultiplier: 1.2,
            icon: "fa-gem",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20ore%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "矿工幽灵",
            id: "miner_ghost",
            baseHp: 45,
            baseAttack: 15,
            baseDefense: 5,
            baseSpeed: 12,
            baseAccuracy: 90,
            baseDodge: 20,
            expMultiplier: 1.6,
            resourceMultiplier: 1.25,
            icon: "fa-ghost",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20miner%20ghost%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "精英石巨人",
            id: "elite_stone_giant",
            baseHp: 120,
            baseAttack: 28,
            baseDefense: 15,
            baseSpeed: 5,
            baseAccuracy: 80,
            baseDodge: 3,
            expMultiplier: 2.5,
            resourceMultiplier: 1.8,
            icon: "fa-monument",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20elite%20stone%20golem%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "花仙子",
            id: "flower_fairy",
            baseHp: 42,
            baseAttack: 11,
            baseDefense: 4,
            baseSpeed: 10,
            baseAccuracy: 88,
            baseDodge: 18,
            expMultiplier: 1.5,
            resourceMultiplier: 1.2,
            icon: "fa-spa",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20flower%20fairy%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "千年树妖",
            id: "millennial_tree_demon",
            baseHp: 130,
            baseAttack: 30,
            baseDefense: 12,
            baseSpeed: 6,
            baseAccuracy: 85,
            baseDodge: 8,
            expMultiplier: 2.5,
            resourceMultiplier: 1.8,
            icon: "fa-tree",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20millennium%20tree%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "铁甲兽",
            id: "iron_armor_beast",
            baseHp: 65,
            baseAttack: 14,
            baseDefense: 10,
            baseSpeed: 7,
            baseAccuracy: 85,
            baseDodge: 6,
            expMultiplier: 1.6,
            resourceMultiplier: 1.3,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20iron%20armored%20beast%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "矿石魔",
            id: "ore_demon",
            baseHp: 58,
            baseAttack: 16,
            baseDefense: 9,
            baseSpeed: 5,
            baseAccuracy: 82,
            baseDodge: 4,
            expMultiplier: 1.5,
            resourceMultiplier: 1.25,
            icon: "fa-cube",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20ore%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "熔岩怪",
            id: "lava_monster",
            baseHp: 70,
            baseAttack: 18,
            baseDefense: 11,
            baseSpeed: 4,
            baseAccuracy: 80,
            baseDodge: 3,
            expMultiplier: 1.7,
            resourceMultiplier: 1.35,
            icon: "fa-fire",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20lava%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "熔岩巨人",
            id: "lava_giant",
            baseHp: 140,
            baseAttack: 32,
            baseDefense: 16,
            baseSpeed: 5,
            baseAccuracy: 78,
            baseDodge: 4,
            expMultiplier: 2.8,
            resourceMultiplier: 2.0,
            icon: "fa-fire-alt",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20lava%20giant%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        // ========== 以下是原有的敌人 ==========
        {
            name: "海妖",
            id: "sea_demon",
            baseHp: 120,
            baseAttack: 25,
            baseDefense: 11,
            baseSpeed: 11,
            baseAccuracy: 90,
            baseDodge: 15,
            expMultiplier: 1.7,
            resourceMultiplier: 1.3,
            icon: "fa-tint",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20sea%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "海怪",
            id: "sea_monster",
            baseHp: 150,
            baseAttack: 30,
            baseDefense: 13,
            baseSpeed: 7,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 1.95,
            resourceMultiplier: 1.4,
            icon: "fa-tint",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20sea%20monster%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "鲛人",
            id: "merfolk",
            baseHp: 100,
            baseAttack: 20,
            baseDefense: 9,
            baseSpeed: 13,
            baseAccuracy: 92,
            baseDodge: 18,
            expMultiplier: 1.65,
            resourceMultiplier: 1.25,
            icon: "fa-user",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20mermaid%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "草原狼",
            id: "plains_wolf",
            baseHp: 55,
            baseAttack: 16,
            baseDefense: 4,
            baseSpeed: 14,
            baseAccuracy: 92,
            baseDodge: 18,
            expMultiplier: 1.5,
            resourceMultiplier: 1.2,
            icon: "fa-dog",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20grassland%20wolf%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "野牛精",
            id: "wild_ox_spirit",
            baseHp: 75,
            baseAttack: 14,
            baseDefense: 6,
            baseSpeed: 8,
            baseAccuracy: 88,
            baseDodge: 7,
            expMultiplier: 1.6,
            resourceMultiplier: 1.25,
            icon: "fa-cow",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20wild%20bull%20spirit%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "鹰妖",
            id: "eagle_demon",
            baseHp: 50,
            baseAttack: 16,
            baseDefense: 3,
            baseSpeed: 16,
            baseAccuracy: 94,
            baseDodge: 22,
            expMultiplier: 1.55,
            resourceMultiplier: 1.2,
            icon: "fa-dove",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20eagle%20demon%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "草原巨兽",
            id: "plains_behemoth",
            baseHp: 110,
            baseAttack: 23,
            baseDefense: 10,
            baseSpeed: 6,
            baseAccuracy: 86,
            baseDodge: 5,
            expMultiplier: 1.85,
            resourceMultiplier: 1.35,
            icon: "fa-paw",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20grassland%20giant%20beast%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "风狼",
            id: "wind_wolf",
            baseHp: 60,
            baseAttack: 17,
            baseDefense: 4,
            baseSpeed: 15,
            baseAccuracy: 93,
            baseDodge: 20,
            expMultiplier: 1.65,
            resourceMultiplier: 1.25,
            icon: "fa-dog",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20wind%20wolf%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "游侠",
            id: "ranger",
            baseHp: 65,
            baseAttack: 18,
            baseDefense: 5,
            baseSpeed: 12,
            baseAccuracy: 95,
            baseDodge: 15,
            expMultiplier: 1.7,
            resourceMultiplier: 1.3,
            icon: "fa-user",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20wandering%20swordsman%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "峡谷巨鹰",
            id: "canyon_eagle",
            baseHp: 90,
            baseAttack: 20,
            baseDefense: 6,
            baseSpeed: 17,
            baseAccuracy: 94,
            baseDodge: 20,
            expMultiplier: 1.9,
            resourceMultiplier: 1.4,
            icon: "fa-dove",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20canyon%20giant%20eagle%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "石巨人",
            id: "stone_giant",
            baseHp: 130,
            baseAttack: 19,
            baseDefense: 12,
            baseSpeed: 5,
            baseAccuracy: 85,
            baseDodge: 3,
            expMultiplier: 2.0,
            resourceMultiplier: 1.45,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20stone%20golem%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "峡谷蜥蜴",
            id: "canyon_lizard",
            baseHp: 85,
            baseAttack: 17,
            baseDefense: 8,
            baseSpeed: 11,
            baseAccuracy: 89,
            baseDodge: 10,
            expMultiplier: 1.75,
            resourceMultiplier: 1.3,
            icon: "fa-dragon",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20canyon%20lizard%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "裂石兽",
            id: "crack_stone_beast",
            baseHp: 105,
            baseAttack: 50,
            baseDefense: 14,
            baseSpeed: 6,
            baseAccuracy: 87,
            baseDodge: 5,
            expMultiplier: 1.9,
            resourceMultiplier: 1.4,
            icon: "fa-mountain",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20cracked%20stone%20beast%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: false
        },
        {
            name: "鹰王",
            id: "eagle_king",
            baseHp: 100,
            baseAttack: 22,
            baseDefense: 7,
            baseSpeed: 19,
            baseAccuracy: 95,
            baseDodge: 23,
            expMultiplier: 2.05,
            resourceMultiplier: 1.5,
            icon: "fa-dove",
            image: "https://neeko-copilot.bytedance.net/api/text2image?prompt=cartoon%20eagle%20king%2C%20chinese%20xianxia%20style%2C%20cute%20style%2C%20simple%20background&size=512x512",
            flying: true
        },
        {
            name: "心魔",
            id: "xinmo",
            baseHp: 110,
            baseAttack: 26,
            baseDefense: 9,
            baseSpeed: 13,
            baseAccuracy: 92,
            baseDodge: 14,
            expMultiplier: 2.2,
            resourceMultiplier: 1.6,
            icon: "fa-eye",
            image: "Images/qstyle/enemy-xinmo-cut.webp",
            flying: false
        },
        {
            name: "幻影",
            id: "huanying",
            baseHp: 95,
            baseAttack: 24,
            baseDefense: 7,
            baseSpeed: 18,
            baseAccuracy: 95,
            baseDodge: 22,
            expMultiplier: 2.15,
            resourceMultiplier: 1.55,
            icon: "fa-ghost",
            image: "Images/qstyle/enemy-huanying-cut.webp",
            flying: true
        },
        {
            name: "道障",
            id: "daozhang",
            baseHp: 150,
            baseAttack: 27,
            baseDefense: 15,
            baseSpeed: 6,
            baseAccuracy: 86,
            baseDodge: 4,
            expMultiplier: 2.4,
            resourceMultiplier: 1.8,
            icon: "fa-book",
            image: "Images/qstyle/enemy-daozhang-cut.webp",
            flying: false
        },
        {
            name: "迷惘之灵",
            id: "miwangzhiling",
            baseHp: 85,
            baseAttack: 20,
            baseDefense: 6,
            baseSpeed: 14,
            baseAccuracy: 90,
            baseDodge: 18,
            expMultiplier: 2.05,
            resourceMultiplier: 1.5,
            icon: "fa-question-circle",
            image: "Images/qstyle/enemy-miwangzhiling-cut.webp",
            flying: true
        },
        {
            name: "心魔化身",
            id: "xinmohuashen",
            baseHp: 180,
            baseAttack: 38,
            baseDefense: 18,
            baseSpeed: 9,
            baseAccuracy: 88,
            baseDodge: 8,
            expMultiplier: 3.0,
            resourceMultiplier: 2.2,
            icon: "fa-fire",
            image: "Images/qstyle/enemy-xinmohuashen-cut.webp",
            flying: false
        }
    ],
    
    // 地图与敌人的映射关系
    mapEnemyMapping: {
        "xianxia-mountain": ["雪原狼", "冰原熊", "山妖", "岩怪", "神雕", "石精", "山魈", "山精", "冰霜巨人", "麒麟"],
        "xianxia-beach": ["鱼精", "蟹将", "虾兵", "鲛人", "贝壳精", "海马精", "海妖", "海怪", "龙王"],
        "xianxia-plains": ["草原狼", "野牛精", "鹰妖", "草原巨兽", "草原狮", "游侠", "风狼", "花豹", "草原之王"],
        "xianxia-canyon": ["峡谷巨鹰", "石巨人", "风灵", "裂石兽", "峡谷蜥蜴", "鹰王", "秃鹫", "岩蛇", "峡谷领主", "风魔"],
        "xianxia-desert": ["沙妖", "蝎精", "蛇怪", "沙漠巨蜥", "沙虫", "沙暴魔", "土妖", "仙人掌精", "沙漠之王"],
        "xianxia-lake": ["水怪", "蛟蛇", "龟妖", "鲤鱼精", "水仙", "淡水鲛人", "湖妖", "湖怪", "碧湖龙王"],
        "xianxia-forest": ["树精", "花妖", "狐仙", "鹿灵", "木怪", "藤蔓怪", "森林蜘蛛", "百花仙子", "妖狐王", "森林守护者"],
        "xianxia-volcano": ["火灵", "熔岩史莱姆", "火焰精", "熔岩巨兽", "火凤凰", "彩羽凰", "火山领主"],
        "xianxia-cave": ["洞穴蝙蝠", "蜘蛛精", "蚯蚓怪", "洞穴幽灵", "泥浆怪", "钟乳怪", "萤石精", "影魔仔", "钻地怪"],
        "xianxia-heaven": ["天女", "仙鹤", "云兽", "雷兽", "风神", "天将", "仙人", "元始天尊"]
    },
    // 卷轴地图的种族分区（2026-12-20 重排）：第 1 章 = mapChapters[map][0]。每图 3 章各用一组不同的怪，
    // 互不重复；组内每种怪都在左/中（可当精英）+ 右（可当 BOSS），所以图鉴的普通 / 精英 / BOSS 三形态都可达。
    // 左段 = 出生点侧最弱，右段 = BOSS 区；段内名字都是该图 mapEnemyMapping 的子集。
    mapEnemyZones: {
        "xianxia-mountain": [
            ["雪原狼","山精"],   // 左段
            ["山精","山魈"],   // 中段
            ["雪原狼","山精","山魈"]   // 右段·BOSS
        ],
        "xianxia-forest": [
            ["树精","花妖"],   // 左段
            ["花妖","鹿灵"],   // 中段
            ["树精","花妖","鹿灵"]   // 右段·BOSS
        ],
        "xianxia-lake": [
            ["水仙","鲤鱼精"],   // 左段
            ["鲤鱼精","湖怪"],   // 中段
            ["水仙","鲤鱼精","湖怪"]   // 右段·BOSS
        ],
        "xianxia-desert": [
            ["沙虫","蛇怪"],   // 左段
            ["蛇怪","仙人掌精"],   // 中段
            ["沙虫","蛇怪","仙人掌精"]   // 右段·BOSS
        ],
        "xianxia-cave": [
            ["洞穴蝙蝠","蜘蛛精"],   // 左段
            ["蜘蛛精","蚯蚓怪"],   // 中段
            ["洞穴蝙蝠","蜘蛛精","蚯蚓怪"]   // 右段·BOSS
        ],
        "xianxia-heaven": [
            ["仙鹤","天女"],   // 左段
            ["天女","云兽"],   // 中段
            ["仙鹤","天女","云兽"]   // 右段·BOSS
        ],
        "xianxia-volcano": [
            ["火灵","熔岩史莱姆"],   // 左段
            ["熔岩史莱姆","火焰精"],   // 中段
            ["火灵","熔岩史莱姆","火焰精"]   // 右段·BOSS
        ],
        "xianxia-beach": [
            ["鱼精","虾兵"],   // 左段
            ["虾兵","蟹将"],   // 中段
            ["鱼精","虾兵","蟹将"]   // 右段·BOSS
        ],
        "xianxia-plains": [
            ["草原狼","野牛精"],   // 左段
            ["野牛精","风狼"],   // 中段
            ["草原狼","野牛精","风狼"]   // 右段·BOSS
        ],
        "xianxia-canyon": [
            ["峡谷蜥蜴","秃鹫"],   // 左段
            ["秃鹫","岩蛇"],   // 中段
            ["峡谷蜥蜴","秃鹫","岩蛇"]   // 右段·BOSS（BOSS 级怪如峡谷领主 / 风魔不入此表——它们只活在 mapChapters 章池里）
        ]
    },

    // ==================== 地图章节（2026-12-19「一个地图一下就走完了」）====================
    // 每张野外图 = N 章，每章一套自己的三段种族池（和 mapEnemyZones 同形状）。玩家走到本章右边界出口 → 深入下一章
    // （淡出 → 章节标题卡 → 回到左边界出生点），左边界可退回上一章。一张 2.8 屏的图因此有 3 章 ≈ 8.4 屏的推进感，
    // 且「清完一段」不再是无限循环——每章都有终点和首通奖励。
    // 规则：每章 普通 = 三段池并集 / 精英 = 左+中段 / BOSS = 右段。所以**每章右段池必须非空**（ConfigValidator 校验），
    // 后续章节把该图的怪重新组合，让每种怪都有机会在某一章当 BOSS / 精英（图鉴 BOSS 格可达）。
    //   name         章节名（标题卡 / 日志 / 小地图）
    //   zones        [左段, 中段, 右段]，每个名字必须在该图 mapEnemyMapping 里
    //   level        本章怪等级固定区间 [lo, hi]（2026-12-20：怪等级不再跟玩家走，回旧图能碾压；再过「软上限 = 玩家总等级 + 5」防误入高图被秒）。
    //                10 张图 30 章按门槛表推导：每图第 1 章下限 = 该图门槛的总等级，上一张图第 3 章上限 + 1；最后一章封顶 2009（化神大圆满 65 级前）
    //   levelOffset  （旧字段，被 level 取代）没配 level 的章：怪等级 = 玩家总等级 ± 1 + levelOffset；不填 = 0
    //   tint/tintAlpha  本章全屏色调叠层（qmap.js 画，纯表现；不填 = 不叠）
    //   landmarks    [{ x: 0~1 相对位置, name, icon: "fa-*", desc }]（2026-12-20）章节内地标：给「走过去」一个目标。走近第一次 → 日志 desc
    //                （mapChapter.js::checkLandmarkProximity）；表现 qchapter.js 悬浮标 + map.js::renderMiniMap 点。每章 2 个，x 递增、避开出生点 ±10%
    // 第 1 章 = mapEnemyZones 原样（老存档进图落在第 1 章，行为不变）。未配 mapChapters 的地图退化为单章。
    mapChapters: {
        "xianxia-mountain": [
            {
                "name": "雪原入口",
                "zones": [
                    [
                        "雪原狼",
                        "山精"
                    ],
                    [
                        "山精",
                        "山魈"
                    ],
                    [
                        "雪原狼",
                        "山精",
                        "山魈"
                    ]
                ],
                "level": [
                    1,
                    15
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "猎户木屋",
                        "icon": "fa-house-chimney",
                        "desc": "屋檐挂着风干的兽肉，主人不知去向。"
                    },
                    {
                        "x": 0.68,
                        "name": "结冰溪流",
                        "icon": "fa-water",
                        "desc": "溪面冻得结实，冰下有鱼影游动。"
                    }
                ]
            },
            {
                "name": "雪松林道",
                "zones": [
                    [
                        "山精",
                        "山魈"
                    ],
                    [
                        "山魈",
                        "冰原熊"
                    ],
                    [
                        "山精",
                        "山魈",
                        "冰原熊"
                    ]
                ],
                "level": [
                    16,
                    30
                ],
                "tintAlpha": 0,
                "reqStage": {
                    "realm": 0,
                    "stage": 2
                },
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "猎户木屋",
                        "icon": "fa-house-chimney",
                        "desc": "屋檐挂着风干的兽肉，主人不知去向。"
                    },
                    {
                        "x": 0.68,
                        "name": "结冰溪流",
                        "icon": "fa-water",
                        "desc": "溪面冻得结实，冰下有鱼影游动。"
                    }
                ]
            },
            {
                "name": "冰封瀑布",
                "zones": [
                    [
                        "冰原熊",
                        "山妖"
                    ],
                    [
                        "岩怪",
                        "石精"
                    ],
                    [
                        "冰原熊",
                        "山妖",
                        "岩怪",
                        "石精"
                    ]
                ],
                "level": [
                    31,
                    45
                ],
                "tint": 10475775,
                "tintAlpha": 0.16,
                "reqStage": {
                    "realm": 0,
                    "stage": 4
                },
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "断桥",
                        "icon": "fa-archway",
                        "desc": "桥断了，下面是冰河。"
                    },
                    {
                        "x": 0.66,
                        "name": "冻住的路标",
                        "icon": "fa-sign-hanging",
                        "desc": "路标被冰封住，只认得出「山门」二字。"
                    }
                ]
            },
            {
                "name": "雪岭猎场",
                "zones": [
                    [
                        "冰原熊",
                        "山妖"
                    ],
                    [
                        "岩怪",
                        "石精"
                    ],
                    [
                        "冰原熊",
                        "山妖",
                        "岩怪",
                        "石精"
                    ]
                ],
                "level": [
                    46,
                    60
                ],
                "tint": 10475775,
                "tintAlpha": 0.16,
                "reqStage": {
                    "realm": 0,
                    "stage": 5
                },
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "断桥",
                        "icon": "fa-archway",
                        "desc": "桥断了，下面是冰河。"
                    },
                    {
                        "x": 0.66,
                        "name": "冻住的路标",
                        "icon": "fa-sign-hanging",
                        "desc": "路标被冰封住，只认得出「山门」二字。"
                    }
                ]
            },
            {
                "name": "寒极山门",
                "zones": [
                    [
                        "神雕",
                        "冰霜巨人"
                    ],
                    [
                        "冰霜巨人",
                        "麒麟"
                    ],
                    [
                        "神雕",
                        "冰霜巨人",
                        "麒麟"
                    ]
                ],
                "level": [
                    61,
                    75
                ],
                "tint": 6963104,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 0,
                    "stage": 6
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "石灯笼",
                        "icon": "fa-fire-flame-simple",
                        "desc": "灯笼里的火是冷的，摸一下手指发麻。"
                    },
                    {
                        "x": 0.72,
                        "name": "寒极山门",
                        "icon": "fa-torii-gate",
                        "desc": "山门上刻着「寒极」二字，门后风雪更急。"
                    }
                ]
            },
            {
                "name": "冰晶天池",
                "zones": [
                    [
                        "神雕",
                        "冰霜巨人"
                    ],
                    [
                        "冰霜巨人",
                        "麒麟"
                    ],
                    [
                        "神雕",
                        "麒麟",
                        "冰霜巨人"
                    ]
                ],
                "level": [
                    76,
                    90
                ],
                "tint": 6963104,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 0,
                    "stage": 7
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "石灯笼",
                        "icon": "fa-fire-flame-simple",
                        "desc": "灯笼里的火是冷的，摸一下手指发麻。"
                    },
                    {
                        "x": 0.72,
                        "name": "寒极山门",
                        "icon": "fa-torii-gate",
                        "desc": "山门上刻着「寒极」二字，门后风雪更急。"
                    }
                ]
            }
        ],
        "xianxia-beach": [
            {
                "name": "渔村小船",
                "zones": [
                    [
                        "鱼精",
                        "虾兵"
                    ],
                    [
                        "虾兵",
                        "蟹将"
                    ],
                    [
                        "鱼精",
                        "虾兵",
                        "蟹将"
                    ]
                ],
                "level": [
                    91,
                    110
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "晒网架",
                        "icon": "fa-fish",
                        "desc": "渔网破了个大洞，像是被什么东西咬的。"
                    },
                    {
                        "x": 0.64,
                        "name": "搁浅的小船",
                        "icon": "fa-ship",
                        "desc": "船底有爪痕，一直延伸到海里。"
                    }
                ]
            },
            {
                "name": "码头礁石",
                "zones": [
                    [
                        "贝壳精",
                        "海马精"
                    ],
                    [
                        "海马精",
                        "鲛人"
                    ],
                    [
                        "贝壳精",
                        "海马精",
                        "鲛人"
                    ]
                ],
                "level": [
                    111,
                    130
                ],
                "tint": 16767400,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 0,
                    "stage": 7
                },
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "旧码头",
                        "icon": "fa-anchor",
                        "desc": "木桩上系着断掉的缰绳，潮水一涨就淹。"
                    },
                    {
                        "x": 0.7,
                        "name": "礁石群",
                        "icon": "fa-water",
                        "desc": "礁石间有不少闪闪发光的鳞片。"
                    }
                ]
            },
            {
                "name": "沉船遗骸",
                "zones": [
                    [
                        "鱼精",
                        "虾兵"
                    ],
                    [
                        "虾兵",
                        "蟹将"
                    ],
                    [
                        "鱼精",
                        "虾兵",
                        "蟹将"
                    ]
                ],
                "level": [
                    131,
                    150
                ],
                "tintAlpha": 0,
                "reqStage": {
                    "realm": 0,
                    "stage": 8
                },
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "晒网架",
                        "icon": "fa-fish",
                        "desc": "渔网破了个大洞，像是被什么东西咬的。"
                    },
                    {
                        "x": 0.64,
                        "name": "搁浅的小船",
                        "icon": "fa-ship",
                        "desc": "船底有爪痕，一直延伸到海里。"
                    }
                ]
            },
            {
                "name": "珊瑚龙宫",
                "zones": [
                    [
                        "海妖",
                        "海怪"
                    ],
                    [
                        "海怪",
                        "龙王"
                    ],
                    [
                        "海妖",
                        "海怪",
                        "龙王"
                    ]
                ],
                "level": [
                    151,
                    190
                ],
                "tint": 4157360,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 0,
                    "stage": 9
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "珊瑚门",
                        "icon": "fa-diamond",
                        "desc": "红珊瑚长成拱门的形状，穿过时耳边有歌声。"
                    },
                    {
                        "x": 0.74,
                        "name": "龙宫殿柱",
                        "icon": "fa-dungeon",
                        "desc": "一根盘着龙的殿柱半埋在沙里。"
                    }
                ]
            },
            {
                "name": "海魔寨",
                "zones": [
                    [
                        "海妖",
                        "海怪"
                    ],
                    [
                        "海怪",
                        "龙王"
                    ],
                    [
                        "海妖",
                        "海怪",
                        "龙王"
                    ]
                ],
                "level": [
                    191,
                    210
                ],
                "tint": 4157360,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 0,
                    "stage": 10
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "珊瑚门",
                        "icon": "fa-diamond",
                        "desc": "红珊瑚长成拱门的形状，穿过时耳边有歌声。"
                    },
                    {
                        "x": 0.74,
                        "name": "龙宫殿柱",
                        "icon": "fa-dungeon",
                        "desc": "一根盘着龙的殿柱半埋在沙里。"
                    }
                ]
            }
        ],
        "xianxia-plains": [
            {
                "name": "部落帐篷",
                "zones": [
                    [
                        "草原狼",
                        "野牛精"
                    ],
                    [
                        "野牛精",
                        "风狼"
                    ],
                    [
                        "草原狼",
                        "野牛精",
                        "风狼"
                    ]
                ],
                "level": [
                    211,
                    240
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "部落帐篷",
                        "icon": "fa-tent",
                        "desc": "帐篷里灶火还温着，人却一个不见。"
                    },
                    {
                        "x": 0.66,
                        "name": "勒勒车",
                        "icon": "fa-cart-flatbed",
                        "desc": "车轮陷进草皮里，车上堆着风干的奶酪。"
                    }
                ]
            },
            {
                "name": "南下官道",
                "zones": [
                    [
                        "草原狼",
                        "野牛精"
                    ],
                    [
                        "野牛精",
                        "风狼"
                    ],
                    [
                        "草原狼",
                        "野牛精",
                        "风狼"
                    ]
                ],
                "level": [
                    241,
                    264
                ],
                "tintAlpha": 0,
                "reqStage": {
                    "realm": 1,
                    "stage": 4
                },
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "部落帐篷",
                        "icon": "fa-tent",
                        "desc": "帐篷里灶火还温着，人却一个不见。"
                    },
                    {
                        "x": 0.66,
                        "name": "勒勒车",
                        "icon": "fa-cart-flatbed",
                        "desc": "车轮陷进草皮里，车上堆着风干的奶酪。"
                    }
                ]
            },
            {
                "name": "图腾柱林",
                "zones": [
                    [
                        "鹰妖",
                        "游侠"
                    ],
                    [
                        "游侠",
                        "花豹"
                    ],
                    [
                        "鹰妖",
                        "游侠",
                        "花豹"
                    ]
                ],
                "level": [
                    265,
                    295
                ],
                "tint": 16771504,
                "tintAlpha": 0.12,
                "reqStage": {
                    "realm": 1,
                    "stage": 5
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "图腾柱",
                        "icon": "fa-monument",
                        "desc": "柱上刻着狼、鹰、牛，眼睛都被人抠掉了。"
                    },
                    {
                        "x": 0.72,
                        "name": "风向旗",
                        "icon": "fa-flag",
                        "desc": "旗子朝着风走的方向，猎人说跟着旗走不会迷路。"
                    }
                ]
            },
            {
                "name": "望乡坡",
                "zones": [
                    [
                        "鹰妖",
                        "游侠"
                    ],
                    [
                        "游侠",
                        "花豹"
                    ],
                    [
                        "鹰妖",
                        "游侠",
                        "花豹"
                    ]
                ],
                "level": [
                    296,
                    317
                ],
                "tint": 16771504,
                "tintAlpha": 0.12,
                "reqStage": {
                    "realm": 1,
                    "stage": 7
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "图腾柱",
                        "icon": "fa-monument",
                        "desc": "柱上刻着狼、鹰、牛，眼睛都被人抠掉了。"
                    },
                    {
                        "x": 0.72,
                        "name": "风向旗",
                        "icon": "fa-flag",
                        "desc": "旗子朝着风走的方向，猎人说跟着旗走不会迷路。"
                    }
                ]
            },
            {
                "name": "兽骨王庭",
                "zones": [
                    [
                        "草原狮",
                        "草原巨兽"
                    ],
                    [
                        "草原巨兽",
                        "草原之王"
                    ],
                    [
                        "草原狮",
                        "草原巨兽",
                        "草原之王"
                    ]
                ],
                "level": [
                    318,
                    347
                ],
                "tint": 12608298,
                "tintAlpha": 0.22,
                "reqStage": {
                    "realm": 1,
                    "stage": 8
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "巨兽肋骨",
                        "icon": "fa-bone",
                        "desc": "一对肋骨比人还高，草从骨缝里长出来。"
                    },
                    {
                        "x": 0.74,
                        "name": "王庭石座",
                        "icon": "fa-chair",
                        "desc": "石座上铺着兽皮，坐上去能听到远处的兽吼。"
                    }
                ]
            },
            {
                "name": "风语原",
                "zones": [
                    [
                        "草原狮",
                        "草原巨兽"
                    ],
                    [
                        "草原巨兽",
                        "草原之王"
                    ],
                    [
                        "草原狮",
                        "草原之王",
                        "草原巨兽"
                    ]
                ],
                "level": [
                    348,
                    370
                ],
                "tint": 12608298,
                "tintAlpha": 0.22,
                "reqStage": {
                    "realm": 1,
                    "stage": 10
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "巨兽肋骨",
                        "icon": "fa-bone",
                        "desc": "一对肋骨比人还高，草从骨缝里长出来。"
                    },
                    {
                        "x": 0.74,
                        "name": "王庭石座",
                        "icon": "fa-chair",
                        "desc": "石座上铺着兽皮，坐上去能听到远处的兽吼。"
                    }
                ]
            }
        ],
        "xianxia-canyon": [
            {
                "name": "谷口风口",
                "zones": [
                    [
                        "峡谷蜥蜴",
                        "秃鹫"
                    ],
                    [
                        "秃鹫",
                        "岩蛇"
                    ],
                    [
                        "峡谷蜥蜴",
                        "秃鹫",
                        "岩蛇"
                    ]
                ],
                "level": [
                    371,
                    399
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "风蚀岩人",
                        "icon": "fa-person",
                        "desc": "风把石头吹成了人形，远看像在招手。"
                    },
                    {
                        "x": 0.68,
                        "name": "悬空栈道",
                        "icon": "fa-route",
                        "desc": "栈道只剩几根木桩，底下是看不见底的谷。"
                    }
                ]
            },
            {
                "name": "石柱迷阵",
                "zones": [
                    [
                        "风灵",
                        "石巨人"
                    ],
                    [
                        "石巨人",
                        "裂石兽"
                    ],
                    [
                        "风灵",
                        "石巨人",
                        "裂石兽"
                    ]
                ],
                "level": [
                    400,
                    427
                ],
                "tint": 14271904,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 2,
                    "stage": 2
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "刻字的石柱",
                        "icon": "fa-scroll",
                        "desc": "每根石柱都刻着字，拼起来是一句「别抬头」。"
                    },
                    {
                        "x": 0.72,
                        "name": "秃鹫巢",
                        "icon": "fa-feather",
                        "desc": "巢里散落着鹰羽，和几块啃干净的骨头。"
                    }
                ]
            },
            {
                "name": "鹰群台地",
                "zones": [
                    [
                        "风灵",
                        "石巨人"
                    ],
                    [
                        "石巨人",
                        "裂石兽"
                    ],
                    [
                        "风灵",
                        "石巨人",
                        "裂石兽"
                    ]
                ],
                "level": [
                    428,
                    434
                ],
                "tint": 14271904,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 2,
                    "stage": 3
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "刻字的石柱",
                        "icon": "fa-scroll",
                        "desc": "每根石柱都刻着字，拼起来是一句「别抬头」。"
                    },
                    {
                        "x": 0.72,
                        "name": "秃鹫巢",
                        "icon": "fa-feather",
                        "desc": "巢里散落着鹰羽，和几块啃干净的骨头。"
                    }
                ]
            },
            {
                "name": "崖顶鹰巢",
                "zones": [
                    [
                        "峡谷巨鹰",
                        "鹰王"
                    ],
                    [
                        "鹰王",
                        "峡谷领主"
                    ],
                    [
                        "峡谷巨鹰",
                        "鹰王",
                        "峡谷领主"
                    ]
                ],
                "level": [
                    435,
                    444
                ],
                "tint": 9067050,
                "tintAlpha": 0.22,
                "reqStage": {
                    "realm": 2,
                    "stage": 4
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "鹰王栖木",
                        "icon": "fa-crow",
                        "desc": "一根被爪子磨得发亮的枯木。"
                    },
                    {
                        "x": 0.74,
                        "name": "崖顶裂谷",
                        "icon": "fa-mountain-sun",
                        "desc": "裂谷对面就是峡谷出口，风从那里灌进来。"
                    }
                ]
            },
            {
                "name": "风魔洞窟",
                "zones": [
                    [
                        "峡谷巨鹰",
                        "鹰王"
                    ],
                    [
                        "鹰王",
                        "峡谷领主",
                        "风魔"
                    ],
                    [
                        "峡谷巨鹰",
                        "峡谷领主",
                        "鹰王",
                        "风魔"
                    ]
                ],
                "level": [
                    445,
                    455
                ],
                "tint": 9067050,
                "tintAlpha": 0.22,
                "reqStage": {
                    "realm": 2,
                    "stage": 5
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "鹰王栖木",
                        "icon": "fa-crow",
                        "desc": "一根被爪子磨得发亮的枯木。"
                    },
                    {
                        "x": 0.74,
                        "name": "崖顶裂谷",
                        "icon": "fa-mountain-sun",
                        "desc": "裂谷对面就是峡谷出口，风从那里灌进来。"
                    }
                ]
            }
        ],
        "xianxia-desert": [
            {
                "name": "水井绿洲",
                "zones": [
                    [
                        "沙虫",
                        "蛇怪"
                    ],
                    [
                        "蛇怪",
                        "仙人掌精"
                    ],
                    [
                        "沙虫",
                        "蛇怪",
                        "仙人掌精"
                    ]
                ],
                "level": [
                    456,
                    480
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "枯水井",
                        "icon": "fa-bucket",
                        "desc": "井绳垂到底也打不上水，井壁刻满了名字。"
                    },
                    {
                        "x": 0.66,
                        "name": "仙人掌花",
                        "icon": "fa-seedling",
                        "desc": "沙里唯一开花的仙人掌，花瓣能入药。"
                    }
                ]
            },
            {
                "name": "蜃楼商道",
                "zones": [
                    [
                        "沙虫",
                        "蛇怪",
                        "沙妖"
                    ],
                    [
                        "蛇怪",
                        "仙人掌精"
                    ],
                    [
                        "沙虫",
                        "蛇怪",
                        "仙人掌精",
                        "沙妖"
                    ]
                ],
                "level": [
                    481,
                    514
                ],
                "tintAlpha": 0,
                "reqStage": {
                    "realm": 2,
                    "stage": 6
                },
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "枯水井",
                        "icon": "fa-bucket",
                        "desc": "井绳垂到底也打不上水，井壁刻满了名字。"
                    },
                    {
                        "x": 0.66,
                        "name": "仙人掌花",
                        "icon": "fa-seedling",
                        "desc": "沙里唯一开花的仙人掌，花瓣能入药。"
                    }
                ]
            },
            {
                "name": "石柱神道",
                "zones": [
                    [
                        "蝎精",
                        "沙漠巨蜥"
                    ],
                    [
                        "沙漠巨蜥",
                        "土妖"
                    ],
                    [
                        "蝎精",
                        "沙漠巨蜥",
                        "土妖"
                    ]
                ],
                "level": [
                    515,
                    540
                ],
                "tint": 16763274,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 2,
                    "stage": 7
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "半埋石柱",
                        "icon": "fa-monument",
                        "desc": "石柱大半埋在沙里，顶上的太阳图腾还看得清。"
                    },
                    {
                        "x": 0.72,
                        "name": "风蚀拱门",
                        "icon": "fa-archway",
                        "desc": "拱门下风声像诵经，穿过去就听不到了。"
                    }
                ]
            },
            {
                "name": "星石荒原",
                "zones": [
                    [
                        "沙妖",
                        "沙暴魔"
                    ],
                    [
                        "沙暴魔",
                        "沙漠之王"
                    ],
                    [
                        "沙妖",
                        "沙暴魔",
                        "沙漠之王"
                    ]
                ],
                "level": [
                    541,
                    572
                ],
                "tint": 10510378,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 2,
                    "stage": 9
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "蝎纹石阶",
                        "icon": "fa-stairs",
                        "desc": "每一级台阶都刻着蝎子，越往上蝎子越大。"
                    },
                    {
                        "x": 0.74,
                        "name": "沙王宝座",
                        "icon": "fa-crown",
                        "desc": "宝座是沙子堆的，却怎么吹也吹不散。"
                    }
                ]
            },
            {
                "name": "沙王神殿",
                "zones": [
                    [
                        "沙妖",
                        "沙暴魔"
                    ],
                    [
                        "沙暴魔",
                        "沙漠之王"
                    ],
                    [
                        "沙妖",
                        "沙暴魔",
                        "沙漠之王"
                    ]
                ],
                "level": [
                    573,
                    630
                ],
                "tint": 10510378,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 2,
                    "stage": 10
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "蝎纹石阶",
                        "icon": "fa-stairs",
                        "desc": "每一级台阶都刻着蝎子，越往上蝎子越大。"
                    },
                    {
                        "x": 0.74,
                        "name": "沙王宝座",
                        "icon": "fa-crown",
                        "desc": "宝座是沙子堆的，却怎么吹也吹不散。"
                    }
                ]
            }
        ],
        "xianxia-lake": [
            {
                "name": "石桥柳岸",
                "zones": [
                    [
                        "水仙",
                        "鲤鱼精"
                    ],
                    [
                        "鲤鱼精",
                        "湖怪"
                    ],
                    [
                        "水仙",
                        "鲤鱼精",
                        "湖怪"
                    ]
                ],
                "level": [
                    631,
                    672
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "石桥",
                        "icon": "fa-archway",
                        "desc": "桥栏上系满红绳，风一吹像一排小旗。"
                    },
                    {
                        "x": 0.66,
                        "name": "老柳树",
                        "icon": "fa-tree",
                        "desc": "柳条垂进水里，树洞塞满了鱼骨。"
                    }
                ]
            },
            {
                "name": "镜心湖湾",
                "zones": [
                    [
                        "龟妖",
                        "水怪"
                    ],
                    [
                        "水怪",
                        "湖妖"
                    ],
                    [
                        "龟妖",
                        "水怪",
                        "湖妖"
                    ]
                ],
                "level": [
                    673,
                    693
                ],
                "tint": 11065599,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 3,
                    "stage": 2
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "水上回廊",
                        "icon": "fa-route",
                        "desc": "回廊九曲，每一曲的柱子都刻着不同的水兽。"
                    },
                    {
                        "x": 0.72,
                        "name": "沉船",
                        "icon": "fa-ship",
                        "desc": "半截船身露出水面，桅杆上停着一只不肯走的鹭。"
                    }
                ]
            },
            {
                "name": "九曲回廊",
                "zones": [
                    [
                        "龟妖",
                        "水怪"
                    ],
                    [
                        "水怪",
                        "湖妖"
                    ],
                    [
                        "龟妖",
                        "水怪",
                        "湖妖"
                    ]
                ],
                "level": [
                    694,
                    714
                ],
                "tint": 11065599,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 3,
                    "stage": 3
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "水上回廊",
                        "icon": "fa-route",
                        "desc": "回廊九曲，每一曲的柱子都刻着不同的水兽。"
                    },
                    {
                        "x": 0.72,
                        "name": "沉船",
                        "icon": "fa-ship",
                        "desc": "半截船身露出水面，桅杆上停着一只不肯走的鹭。"
                    }
                ]
            },
            {
                "name": "湖心龙宫",
                "zones": [
                    [
                        "蛟蛇",
                        "淡水鲛人"
                    ],
                    [
                        "淡水鲛人",
                        "碧湖龙王"
                    ],
                    [
                        "蛟蛇",
                        "淡水鲛人",
                        "碧湖龙王"
                    ]
                ],
                "level": [
                    715,
                    755
                ],
                "tint": 2776992,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 3,
                    "stage": 4
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "龙门石阶",
                        "icon": "fa-stairs",
                        "desc": "台阶一直伸进湖底，鱼游到这儿会掉头。"
                    },
                    {
                        "x": 0.74,
                        "name": "碧湖龙柱",
                        "icon": "fa-dungeon",
                        "desc": "一根青玉柱子立在湖心，水面绕着它转。"
                    }
                ]
            }
        ],
        "xianxia-forest": [
            {
                "name": "小桥花香",
                "zones": [
                    [
                        "树精",
                        "花妖"
                    ],
                    [
                        "花妖",
                        "鹿灵"
                    ],
                    [
                        "树精",
                        "花妖",
                        "鹿灵"
                    ]
                ],
                "level": [
                    756,
                    834
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "花间小桥",
                        "icon": "fa-archway",
                        "desc": "桥缝里长满了花，踩上去软软的。"
                    },
                    {
                        "x": 0.66,
                        "name": "鹿群蹄印",
                        "icon": "fa-paw",
                        "desc": "泥地上一串蹄印通向林子深处，蹄印里落满花瓣。"
                    }
                ]
            },
            {
                "name": "萤光林径",
                "zones": [
                    [
                        "狐仙",
                        "木怪"
                    ],
                    [
                        "藤蔓怪",
                        "森林蜘蛛"
                    ],
                    [
                        "狐仙",
                        "木怪",
                        "藤蔓怪",
                        "森林蜘蛛"
                    ]
                ],
                "level": [
                    835,
                    867
                ],
                "tint": 10477736,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 3,
                    "stage": 7
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "千年古树",
                        "icon": "fa-tree",
                        "desc": "树干粗得十个人抱不拢，树皮上有爪痕。"
                    },
                    {
                        "x": 0.72,
                        "name": "蛛网洞口",
                        "icon": "fa-spider",
                        "desc": "洞口被蛛网封了大半，网里有几件旧兵器。"
                    }
                ]
            },
            {
                "name": "古树密林",
                "zones": [
                    [
                        "狐仙",
                        "木怪"
                    ],
                    [
                        "藤蔓怪",
                        "森林蜘蛛"
                    ],
                    [
                        "狐仙",
                        "木怪",
                        "藤蔓怪",
                        "森林蜘蛛"
                    ]
                ],
                "level": [
                    868,
                    912
                ],
                "tint": 10477736,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 3,
                    "stage": 8
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "千年古树",
                        "icon": "fa-tree",
                        "desc": "树干粗得十个人抱不拢，树皮上有爪痕。"
                    },
                    {
                        "x": 0.72,
                        "name": "蛛网洞口",
                        "icon": "fa-spider",
                        "desc": "洞口被蛛网封了大半，网里有几件旧兵器。"
                    }
                ]
            },
            {
                "name": "树根深渊",
                "zones": [
                    [
                        "百花仙子",
                        "妖狐王"
                    ],
                    [
                        "妖狐王",
                        "森林守护者"
                    ],
                    [
                        "百花仙子",
                        "妖狐王",
                        "森林守护者"
                    ]
                ],
                "level": [
                    913,
                    990
                ],
                "tint": 2779706,
                "tintAlpha": 0.24,
                "reqStage": {
                    "realm": 3,
                    "stage": 9
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "树根拱门",
                        "icon": "fa-dungeon",
                        "desc": "两条树根绞成拱门，门后光线暗得像夜里。"
                    },
                    {
                        "x": 0.74,
                        "name": "狐仙祠堂",
                        "icon": "fa-fire-flame-simple",
                        "desc": "小祠堂里香灰还热，供着一尊没脸的狐像。"
                    }
                ]
            }
        ],
        "xianxia-cave": [
            {
                "name": "洞口篝火",
                "zones": [
                    [
                        "洞穴蝙蝠",
                        "蜘蛛精"
                    ],
                    [
                        "蜘蛛精",
                        "蚯蚓怪"
                    ],
                    [
                        "洞穴蝙蝠",
                        "蜘蛛精",
                        "蚯蚓怪"
                    ]
                ],
                "level": [
                    991,
                    1045
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "熄灭的篝火",
                        "icon": "fa-fire-flame-simple",
                        "desc": "灰里还埋着半块没烤熟的芋头。"
                    },
                    {
                        "x": 0.68,
                        "name": "萤石矿脉",
                        "icon": "fa-gem",
                        "desc": "矿脉在黑暗里发着淡蓝的光，走近更亮。"
                    }
                ]
            },
            {
                "name": "水晶地脉",
                "zones": [
                    [
                        "洞穴幽灵",
                        "泥浆怪"
                    ],
                    [
                        "钟乳怪",
                        "萤石精"
                    ],
                    [
                        "洞穴幽灵",
                        "泥浆怪",
                        "钟乳怪",
                        "萤石精"
                    ]
                ],
                "level": [
                    1046,
                    1100
                ],
                "tint": 9071312,
                "tintAlpha": 0.16,
                "reqStage": {
                    "realm": 4,
                    "stage": 2
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "水晶丛",
                        "icon": "fa-diamond",
                        "desc": "水晶丛长得比人高，轻轻一碰就发出嗡嗡声。"
                    },
                    {
                        "x": 0.72,
                        "name": "地脉裂口",
                        "icon": "fa-water",
                        "desc": "裂口里往外冒热气，底下有水流的声音。"
                    }
                ]
            },
            {
                "name": "幽脉矿道",
                "zones": [
                    [
                        "洞穴幽灵",
                        "泥浆怪"
                    ],
                    [
                        "钟乳怪",
                        "萤石精"
                    ],
                    [
                        "洞穴幽灵",
                        "泥浆怪",
                        "钟乳怪",
                        "萤石精"
                    ]
                ],
                "level": [
                    1101,
                    1123
                ],
                "tint": 9071312,
                "tintAlpha": 0.16,
                "reqStage": {
                    "realm": 4,
                    "stage": 3
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "水晶丛",
                        "icon": "fa-diamond",
                        "desc": "水晶丛长得比人高，轻轻一碰就发出嗡嗡声。"
                    },
                    {
                        "x": 0.72,
                        "name": "地脉裂口",
                        "icon": "fa-water",
                        "desc": "裂口里往外冒热气，底下有水流的声音。"
                    }
                ]
            },
            {
                "name": "影魔祭坛",
                "zones": [
                    [
                        "影魔仔"
                    ],
                    [
                        "钻地怪"
                    ],
                    [
                        "影魔仔",
                        "钻地怪"
                    ]
                ],
                "level": [
                    1124,
                    1155
                ],
                "tint": 3807834,
                "tintAlpha": 0.28,
                "reqStage": {
                    "realm": 4,
                    "stage": 4
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "影魔石像",
                        "icon": "fa-chess-knight",
                        "desc": "石像的脸被磨平了，影子却还在动。"
                    },
                    {
                        "x": 0.74,
                        "name": "祭坛",
                        "icon": "fa-circle-notch",
                        "desc": "祭坛上刻着一圈名字，最后一个还没刻完。"
                    }
                ]
            }
        ],
        "xianxia-volcano": [
            {
                "name": "熔岩窟口",
                "zones": [
                    [
                        "火灵",
                        "熔岩史莱姆"
                    ],
                    [
                        "熔岩史莱姆",
                        "火焰精"
                    ],
                    [
                        "火灵",
                        "熔岩史莱姆",
                        "火焰精"
                    ]
                ],
                "level": [
                    1156,
                    1254
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.22,
                        "name": "黑曜石柱",
                        "icon": "fa-monument",
                        "desc": "石柱被熔岩磨得发亮，摸上去是温的。"
                    },
                    {
                        "x": 0.68,
                        "name": "凤凰巢",
                        "icon": "fa-fire-flame-curved",
                        "desc": "巢里只剩一根凤凰羽，落地不熄。"
                    }
                ]
            },
            {
                "name": "熔岩河",
                "zones": [
                    [
                        "熔岩巨兽"
                    ],
                    [
                        "彩羽凰"
                    ],
                    [
                        "熔岩巨兽",
                        "彩羽凰"
                    ]
                ],
                "level": [
                    1255,
                    1302
                ],
                "tint": 16751210,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 4,
                    "stage": 7
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "石索桥",
                        "icon": "fa-route",
                        "desc": "桥板被烤得发白，过桥得踮着脚。"
                    },
                    {
                        "x": 0.72,
                        "name": "熔岩瀑布",
                        "icon": "fa-fire-flame-simple",
                        "desc": "熔岩从崖顶淌下来，对岸的石头都被烤化了。"
                    }
                ]
            },
            {
                "name": "灰烬原野",
                "zones": [
                    [
                        "熔岩巨兽"
                    ],
                    [
                        "彩羽凰"
                    ],
                    [
                        "彩羽凰",
                        "熔岩巨兽"
                    ]
                ],
                "level": [
                    1303,
                    1352
                ],
                "tint": 16751210,
                "tintAlpha": 0.14,
                "reqStage": {
                    "realm": 4,
                    "stage": 8
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "石索桥",
                        "icon": "fa-route",
                        "desc": "桥板被烤得发白，过桥得踮着脚。"
                    },
                    {
                        "x": 0.72,
                        "name": "熔岩瀑布",
                        "icon": "fa-fire-flame-simple",
                        "desc": "熔岩从崖顶淌下来，对岸的石头都被烤化了。"
                    }
                ]
            },
            {
                "name": "魔像熔殿",
                "zones": [
                    [
                        "火凤凰"
                    ],
                    [
                        "火山领主"
                    ],
                    [
                        "火凤凰",
                        "火山领主"
                    ]
                ],
                "level": [
                    1353,
                    1450
                ],
                "tint": 9050650,
                "tintAlpha": 0.26,
                "reqStage": {
                    "realm": 4,
                    "stage": 9
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "魔像残躯",
                        "icon": "fa-chess-rook",
                        "desc": "半截魔像倒在殿前，胸口还有一个烧红的洞。"
                    },
                    {
                        "x": 0.74,
                        "name": "熔殿大门",
                        "icon": "fa-door-open",
                        "desc": "门框上刻着「入者无出」，门却是开着的。"
                    }
                ]
            }
        ],
        "xianxia-heaven": [
            {
                "name": "云桥仙树",
                "zones": [
                    [
                        "仙鹤",
                        "天女"
                    ],
                    [
                        "天女",
                        "云兽"
                    ],
                    [
                        "仙鹤",
                        "天女",
                        "云兽"
                    ]
                ],
                "level": [
                    1451,
                    1550
                ],
                "tintAlpha": 0,
                "reqStage": null,
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "云桥",
                        "icon": "fa-route",
                        "desc": "桥是云做的，踩上去像踩在棉花上。"
                    },
                    {
                        "x": 0.66,
                        "name": "仙桃树",
                        "icon": "fa-seedling",
                        "desc": "树上只结了一个桃子，怎么够也够不着。"
                    }
                ]
            },
            {
                "name": "云海栈桥",
                "zones": [
                    [
                        "仙鹤",
                        "天女"
                    ],
                    [
                        "天女",
                        "云兽"
                    ],
                    [
                        "仙鹤",
                        "天女",
                        "云兽"
                    ]
                ],
                "level": [
                    1551,
                    1637
                ],
                "tintAlpha": 0,
                "reqStage": {
                    "realm": 5,
                    "stage": 3
                },
                "landmarks": [
                    {
                        "x": 0.2,
                        "name": "云桥",
                        "icon": "fa-route",
                        "desc": "桥是云做的，踩上去像踩在棉花上。"
                    },
                    {
                        "x": 0.66,
                        "name": "仙桃树",
                        "icon": "fa-seedling",
                        "desc": "树上只结了一个桃子，怎么够也够不着。"
                    }
                ]
            },
            {
                "name": "仙殿回廊",
                "zones": [
                    [
                        "雷兽",
                        "风神"
                    ],
                    [
                        "风神",
                        "天将"
                    ],
                    [
                        "雷兽",
                        "风神",
                        "天将"
                    ]
                ],
                "level": [
                    1638,
                    1729
                ],
                "tint": 16773296,
                "tintAlpha": 0.12,
                "reqStage": {
                    "realm": 5,
                    "stage": 4
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "仙殿廊柱",
                        "icon": "fa-monument",
                        "desc": "廊柱上盘着金龙，龙眼跟着人转。"
                    },
                    {
                        "x": 0.72,
                        "name": "风神旗",
                        "icon": "fa-flag",
                        "desc": "旗面无风自动，旗角指着天门的方向。"
                    }
                ]
            },
            {
                "name": "星槎古道",
                "zones": [
                    [
                        "雷兽",
                        "风神"
                    ],
                    [
                        "风神",
                        "天将"
                    ],
                    [
                        "雷兽",
                        "风神",
                        "天将"
                    ]
                ],
                "level": [
                    1730,
                    1823
                ],
                "tint": 16773296,
                "tintAlpha": 0.12,
                "reqStage": {
                    "realm": 5,
                    "stage": 6
                },
                "landmarks": [
                    {
                        "x": 0.24,
                        "name": "仙殿廊柱",
                        "icon": "fa-monument",
                        "desc": "廊柱上盘着金龙，龙眼跟着人转。"
                    },
                    {
                        "x": 0.72,
                        "name": "风神旗",
                        "icon": "fa-flag",
                        "desc": "旗面无风自动，旗角指着天门的方向。"
                    }
                ]
            },
            {
                "name": "天门绝顶",
                "zones": [
                    [
                        "仙人"
                    ],
                    [
                        "元始天尊"
                    ],
                    [
                        "仙人",
                        "元始天尊"
                    ]
                ],
                "level": [
                    1824,
                    1917
                ],
                "tint": 13934615,
                "tintAlpha": 0.18,
                "reqStage": {
                    "realm": 5,
                    "stage": 7
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "天门",
                        "icon": "fa-torii-gate",
                        "desc": "门后雷云翻滚，每一道闪电都像在写字。"
                    },
                    {
                        "x": 0.74,
                        "name": "天尊法座",
                        "icon": "fa-crown",
                        "desc": "法座空着，座前的香炉却是满的。"
                    }
                ]
            },
            {
                "name": "天门天尊",
                "zones": [
                    [
                        "仙人"
                    ],
                    [
                        "元始天尊"
                    ],
                    [
                        "仙人",
                        "元始天尊"
                    ]
                ],
                "level": [
                    1918,
                    2009
                ],
                "tint": 13934615,
                "tintAlpha": 0.18,
                "reqStage": {
                    "realm": 5,
                    "stage": 9
                },
                "landmarks": [
                    {
                        "x": 0.26,
                        "name": "天门",
                        "icon": "fa-torii-gate",
                        "desc": "门后雷云翻滚，每一道闪电都像在写字。"
                    },
                    {
                        "x": 0.74,
                        "name": "天尊法座",
                        "icon": "fa-crown",
                        "desc": "法座空着，座前的香炉却是满的。"
                    }
                ]
            }
        ]
    },

    // 地图门槛（realm + stage）：2026-12-20 从「大境界」细化到「阶段」。
    // 2026-12-20 晚 · 地图重排（策划建议「从宗门一路杀到仙境」）：旧表的图序和底图地理对不上（第 3 站森林在最右、
    // 第 9 站飞到浮空仙境、第 10 站又回到火山），且每图怪等级跨度从 30 到 899 不等。现在：
    //   顺序 = 底图地理：宗门 → 山峰 → 海滩 → 平原 → 峡谷 → 沙漠 → 湖泊 → 森林 → 洞穴 → 火山 → 仙境（浮空岛 = 终点）
    //   每境界 2 张图（化神只有仙境 = 终局），门槛在境界初期 / 中后期对半切；章节 level 区间见 mapChapters
    //   击杀节奏：海滩 163 杀 / 0.5h、平原 2,127 / 4h、湖泊 9,227 / 2.6h … 仙境 28,193 → 43,654（满级）
    // 怪物配比（map.js / mapChapter.js：BOSS 8%+2%/境、精英 25%+5%/境）跟 realm 走——门槛前移的图配比也随之下降，和玩家进度匹配。
    // name 仍是境界名（图鉴分类 / 拒绝提示用）；阶段名从 realmConfig[realm].stages[stage-1].name 取，不在这里重复。
    mapRealmRequirements: {
        "xianxia-mountain":  { realm: 0, stage: 1, name: "武者" },   // 起始地图
        "xianxia-beach":     { realm: 0, stage: 7, name: "武者" },   // 武者后期
        "xianxia-plains":    { realm: 1, stage: 1, name: "炼气" },
        "xianxia-canyon":    { realm: 2, stage: 1, name: "筑基" },
        "xianxia-desert":    { realm: 2, stage: 5, name: "筑基" },   // 筑基中期（levelCap 30/35 切：T466）
        "xianxia-lake":      { realm: 3, stage: 1, name: "金丹" },
        "xianxia-forest":    { realm: 3, stage: 5, name: "金丹" },   // 金丹中期（T756）
        "xianxia-cave":      { realm: 4, stage: 1, name: "元婴" },
        "xianxia-volcano":   { realm: 4, stage: 5, name: "元婴" },   // 元婴中期（T1126）
        "xianxia-heaven":    { realm: 5, stage: 1, name: "化神" }    // 终局
    },

    // 地图连接关系（2026-12-20 重排：按底图地理）。
    // 相邻 = 地图上挨着：山峰(左上雪峰) ↔ 海滩(中上湾) ↔ 平原(中部农田) ↔ 峡谷(中右红岩) ↔ 沙漠(火山脚旱地)；
    // 湖泊在中下，挨着平原 / 峡谷 / 沙漠；森林在右下松林，挨着湖泊 / 沙漠 / 洞穴；洞穴(右侧黑洞) 挨着火山 / 仙境；
    // 火山(右上) 挨着仙境(浮空岛)。山峰不再邻森林（隔着一整块大陆）。
    mapConnections: {
        "xianxia-mountain": ["xianxia-beach"],
        "xianxia-beach": ["xianxia-mountain", "xianxia-plains"],
        "xianxia-plains": ["xianxia-beach", "xianxia-canyon", "xianxia-lake"],
        "xianxia-canyon": ["xianxia-plains", "xianxia-desert", "xianxia-lake"],
        "xianxia-desert": ["xianxia-canyon", "xianxia-lake", "xianxia-forest", "xianxia-cave"],
        "xianxia-lake": ["xianxia-plains", "xianxia-canyon", "xianxia-desert", "xianxia-forest"],
        "xianxia-forest": ["xianxia-lake", "xianxia-desert", "xianxia-cave"],
        "xianxia-cave": ["xianxia-desert", "xianxia-forest", "xianxia-volcano", "xianxia-heaven"],
        "xianxia-volcano": ["xianxia-cave", "xianxia-heaven"],
        "xianxia-heaven": ["xianxia-cave", "xianxia-volcano"]
    },

    // ========== 世界地图地标（2026-12-20 迷雾版） ==========
    // 底图 Images/qstyle/world-map.webp（2048×1152）上的真实地物位置（百分比，节点中心）。
    // 旧版节点坐标是随手排的（平原在 22,28 跟底图中部的农田对不上），迷雾要按位置挖洞，坐标必须贴图。
    // icon：Font Awesome 图标名（不传 fa 前缀）；radius：迷雾挖洞半径（百分比宽，按地物大小）；z：标签上下（避免和相邻标签重叠）。
    worldMapLandmarks: {
        "sect":             { x: 20, y: 60, name: "宗门", icon: "home",           radius: 13, label: "down" },
        "xianxia-mountain": { x: 23, y: 20, name: "山峰", icon: "mountain",       radius: 13, label: "up" },
        "xianxia-beach":    { x: 38, y: 32, name: "海滩", icon: "umbrella-beach", radius: 12, label: "down" },
        "xianxia-plains":   { x: 46, y: 55, name: "平原", icon: "wind",           radius: 10, label: "up" },
        "xianxia-canyon":   { x: 58, y: 42, name: "峡谷", icon: "layer-group",    radius: 11, label: "up" },
        "xianxia-desert":   { x: 67, y: 51, name: "沙漠", icon: "sun",            radius: 10, label: "down" },
        "xianxia-lake":     { x: 57, y: 73, name: "湖泊", icon: "water",          radius: 12, label: "down" },
        "xianxia-forest":   { x: 73, y: 63, name: "森林", icon: "tree",           radius: 12, label: "down" },
        "xianxia-volcano":  { x: 73, y: 25, name: "火山", icon: "fire",           radius: 12, label: "up" },
        "xianxia-cave":     { x: 85, y: 42, name: "洞穴", icon: "dungeon",        radius: 10, label: "down" },
        "xianxia-heaven":   { x: 92, y: 12, name: "仙境", icon: "cloud",          radius: 11, label: "down" }
    },
    // 迷雾规则：一张图「被发现」= 玩家到过它 / 境界达到门槛 / 到过它的任一相邻图（听说了那里）。
    // 发现后永不回迷雾。未发现的图在地图上只是迷雾里的暗轮廓，不显示名字。
    // 新号默认发现：宗门 + 山峰（出生地）；它们各自的相邻图由规则自动推出。
    worldMapFog: {
        discoveredByDefault: ["sect", "xianxia-mountain"],
        // 「到过相邻图就听说」是否开启（关掉 = 只靠到访 / 境界发现）
        discoverFromNeighbors: true
    },

    // （2026-12-20 删掉了 mapRewardMultipliers：从未有代码读它。经验按「怪等级 = 玩家总等级 × 20」给，若再按图乘 1.2~4× 会破坏刚修好的曲线；
    //   掉率想分地图再单独设计。见 TODO「地图章节化」区）

    // 宗门场景里的交互物（可行走枢纽，mapBackgrounds[0]）。渲染：qmap.js 建 DOM 悬浮标 #sect-feature-layer
    // （复用 .q-* 纸片圆标 + FA 图标）；交互：game.js::_interactSectFeature 按 kind 分发。
    //   panel   → 点对应 dock 按钮（和玩家点 dock 完全同一条路径，不重复绑定逻辑）
    //   teleport→ 打开世界地图面板，节点 onclick 带 fromSect（不限相邻 + 0 灵力）
    //   npc     → storyEngine 播放剧情（掌门 = 主线剧情入口），没有可播的剧情时一句对话
    // x 是逻辑单位（-117..117，MAP_HALF_WIDTH），三段背景图：左段 -117..-39 / 中段 -39..39 / 右段 39..117。
    // 掌门在正中（x=0，玩家出生点前面）；间距 18 ≈ 285px（camScale 后），建筑图标高 ≈ 角色 1.1 倍（≈ 210px，
    // qmap.js::_qmapSyncSectLayer 按角色屏幕高算 --sect-node-h）——间距 > 建筑宽，相邻不叠；走近只高亮一个（nearR < 间距一半）
    // 2026-12-19 玩家 report「宗门图片太小、和人物 size 不匹配」：之前建筑 CSS 写死 56px（FA 图标尺寸）只有角色 1/3 高，
    // 放大到 210px 后原间距 12（190px）会叠，整体拉开到 18；x 以掌门为中心左右对称各 5 个
    // image：建筑图（绿幕抠图 sect-{id}-cut.webp）；qmap.js::_qmapBuildSectLayer 有 image 用 <img>，icon 只做 404 / 老存档兜底
    // action：点击建筑开什么（game.js::_sectOpen 按名字调系统方法）。2026-12-19 起「办事」功能只在宗门：
    //   商店 / 主线 / 每日 / 副本 / 图鉴 / 仙玉（含充值卡密）的 dock 按钮已删，建筑是唯一入口；技能 / 灵兽 野外 dock 也留
    //   宗门大殿 = 宗门建设入口（功能未做，点了提示「建设中」）；放最右是为了 11 个建筑以掌门为中心左右对称
    sect: {
        type: 'sect',
        nearRange: 8,     // 走近高亮半径（逻辑单位）≈ 127px：≥ 建筑半宽 100 + 玩家半身 27（头被盖到就算走近），< 间距 18 的一半
        features: [
            { id: 'jade-pavilion', kind: 'panel',    action: 'jade',        x: -90, label: '仙玉阁',  icon: 'fa-gem',           image: 'Images/qstyle/sect-jade-pavilion-cut.webp' },
            { id: 'shop',           kind: 'panel',    action: 'shop',        x: -72, label: '坊市',    icon: 'fa-store',         image: 'Images/qstyle/sect-shop-cut.webp' },
            { id: 'daily-board',    kind: 'panel',    action: 'dailyQuest',  x: -54, label: '日常',    icon: 'fa-calendar-check', image: 'Images/qstyle/sect-daily-board-cut.webp' },
            { id: 'task-board',     kind: 'panel',    action: 'mainQuest',   x: -36, label: '任务榜',  icon: 'fa-book-open',     image: 'Images/qstyle/sect-task-board-cut.webp' },
            { id: 'forge',          kind: 'panel',    action: 'skills',      x: -18, label: '修炼室',  icon: 'fa-star',          image: 'Images/qstyle/sect-forge-cut.webp' },
            { id: 'master',         kind: 'npc',      npc: 'sect-master',    x:   0, label: '掌门',    icon: 'fa-user-tie',      image: 'Images/qstyle/sect-master-cut.webp' },
            { id: 'dungeon-gate',   kind: 'panel',    action: 'dungeon',     x:  18, label: '秘境',    icon: 'fa-dungeon',       image: 'Images/qstyle/sect-dungeon-gate-cut.webp' },
            { id: 'pets',           kind: 'panel',    action: 'pets',        x:  36, label: '灵兽园',  icon: 'fa-paw',           image: 'Images/qstyle/sect-pets-cut.webp' },
            { id: 'codex',          kind: 'panel',    action: 'collection',  x:  54, label: '图鉴阁',  icon: 'fa-book',          image: 'Images/qstyle/sect-codex-cut.webp' },
            { id: 'sect-hall',      kind: 'panel',    action: 'sectHall',    x:  72, label: '宗门大殿', icon: 'fa-torii-gate',   image: 'Images/qstyle/sect-sect-hall-cut.webp' }
        ]
    },
    
    // 技能树系统（新的升级系统）
    realmSkills: [
        // 武者境 (Realm 0) - 4个技能树
        {
            id: 'powerStrike',
            name: '强力打击系',
            realmRequired: 0,
            type: 'attack',
            // 统一资源配置
            baseDisplayName: '重击',
            baseImageId: 1,
            baseEffectColor: { r: 1, g: 0.3, b: 0 },
            levels: [
                {
                    name: 'heavyStrike_lv1',
                    description: '凝聚力量，造成1.2倍伤害',
                    stageRequired: 1,
                    energyCost: 12,
                    damageMultiplier: 1.2,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合（灵力%回复下耗蓝形同虚设，不能每回合无脑连发）
                    targeting: { side: 'enemy', count: 'single', selection: 'manual' }
                },
                {
                    name: 'heavyStrike_lv2',
                    description: '全力一击，造成1.3倍伤害',
                    stageRequired: 4,
                    energyCost: 14,
                    damageMultiplier: 1.3,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'single', selection: 'manual' }
                },
                {
                    name: 'heavyStrike_lv3',
                    description: '爆发力量，造成1.4倍伤害',
                    stageRequired: 7,
                    energyCost: 16,
                    damageMultiplier: 1.4,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.3 }
                },
                {
                    name: 'heavyStrike_lv4',
                    description: '武者境巅峰，造成1.5倍伤害，+5%暴击率',
                    stageRequired: 10,
                    energyCost: 20,
                    damageMultiplier: 1.5,
                    criticalBonus: 0.05,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.5 }
                }
            ]
        },
        {
            id: 'ironSkin',
            name: '铁布衫系',
            realmRequired: 0,
            type: 'defense',
            // 统一资源配置
            baseDisplayName: '铁布衫',
            baseImageId: 2,
            baseEffectColor: { r: 1, g: 0.8, b: 0 },
            levels: [
                {
                    name: 'ironSkin_lv1',
                    description: '防御姿态，减伤35%',
                    stageRequired: 7,
                    energyCost: 18,
                    defenseBonus: 0.35,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'ironSkin_lv2',
                    description: '强化防御，减伤45%',
                    stageRequired: 10,
                    energyCost: 25,
                    defenseBonus: 0.45,
                    targeting: { side: 'self', count: 'single' }
                }
            ]
        },
        {
            id: 'enduranceRecovery',
            name: '耐力恢复系',
            realmRequired: 0,
            type: 'recovery',
            baseDisplayName: '耐力恢复',
            baseImageId: 3,
            baseEffectColor: { r: 0.2, g: 1, b: 0.2 },
            levels: [
                {
                    name: 'enduranceRecovery_lv1',
                    description: '恢复12%最大HP',
                    stageRequired: 4,
                    energyCost: 18,
                    healPercentage: 0.12,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'enduranceRecovery_lv2',
                    description: '恢复15%最大HP',
                    stageRequired: 7,
                    energyCost: 22,
                    healPercentage: 0.15,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'enduranceRecovery_lv3',
                    description: '恢复18%最大HP，持续恢复3回合',
                    stageRequired: 10,
                    energyCost: 26,
                    healPercentage: 0.18,
                    hot: { healPercent: 0.03, turns: 3 },
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'warriorSense',
            name: '武者直觉系',
            realmRequired: 0,
            type: 'special',
            baseDisplayName: '武者直觉',
            baseImageId: 4,
            baseEffectColor: { r: 0.5, g: 0.8, b: 1 },
            levels: [
                {
                    name: 'warriorSense_lv1',
                    description: '25%闪避率，持续1回合',
                    stageRequired: 7,
                    energyCost: 10,
                    dodgeBonus: 0.25,
                    duration: 1,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'warriorSense_lv2',
                    description: '30%闪避率 + 5%暴击率，持续1回合',
                    stageRequired: 10,
                    energyCost: 15,
                    dodgeBonus: 0.3,
                    criticalBonus: 0.05,
                    duration: 1,
                    targeting: { side: 'self', count: 'single' }
                }
            ]
        },
        // 炼气境 (Realm 1) - 4个技能树
        {
            id: 'qiBlade',
            name: '气刃术系',
            realmRequired: 1,
            type: 'attack',
            baseDisplayName: '气刃斩',
            baseImageId: 5,
            baseEffectColor: { r: 0, g: 0.6, b: 1 },
            levels: [
                {
                    name: 'qiBlade_lv1',
                    description: '凝聚气刃，造成1.4倍伤害',
                    stageRequired: 1,
                    energyCost: 15,
                    damageMultiplier: 1.4,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    targeting: { side: 'enemy', count: 'single', selection: 'manual' }
                },
                {
                    name: 'qiBlade_lv2',
                    description: '强化气刃，造成1.5倍伤害，+5%暴击率',
                    stageRequired: 4,
                    energyCost: 18,
                    damageMultiplier: 1.5,
                    criticalBonus: 0.05,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.3 }
                },
                {
                    name: 'qiBlade_lv3',
                    description: '气刃爆发，造成1.7倍伤害，额外造成5%敌人最大生命伤害',
                    stageRequired: 7,
                    energyCost: 22,
                    damageMultiplier: 1.7,
                    extraDamagePercent: 0.05,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.5 }
                },
                {
                    name: 'qiBlade_lv4',
                    description: '炼气境巅峰，造成1.9倍伤害，额外造成10%敌人最大生命伤害',
                    stageRequired: 10,
                    energyCost: 28,
                    damageMultiplier: 1.9,
                    extraDamagePercent: 0.1,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.7 }
                }
            ]
        },
        {
            id: 'qiShield',
            name: '真气盾系',
            realmRequired: 1,
            type: 'defense',
            baseDisplayName: '真气护盾',
            baseImageId: 6,
            baseEffectColor: { r: 1, g: 1, b: 0 },
            levels: [
                {
                    name: 'qiShield_lv1',
                    description: '减伤30%，护盾吸收80点伤害',
                    stageRequired: 1,
                    energyCost: 20,
                    defenseBonus: 0.3,
                    shield: 80,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'qiShield_lv2',
                    description: '减伤35%，护盾吸收120点伤害',
                    stageRequired: 4,
                    energyCost: 24,
                    defenseBonus: 0.35,
                    shield: 120,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'qiShield_lv3',
                    description: '减伤40%，护盾吸收160点伤害',
                    stageRequired: 7,
                    energyCost: 28,
                    defenseBonus: 0.4,
                    shield: 160,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'qiShield_lv4',
                    description: '减伤50%，护盾吸收200点伤害，免疫控制',
                    stageRequired: 10,
                    energyCost: 35,
                    defenseBonus: 0.5,
                    shield: 200,
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'qiHealing',
            name: '真气治疗系',
            realmRequired: 1,
            type: 'recovery',
            baseDisplayName: '回春术',
            baseImageId: 7,
            baseEffectColor: { r: 0.5, g: 0.5, b: 1 },
            levels: [
                {
                    name: 'qiHealing_lv1',
                    description: '灵气回春，恢复18点灵力',
                    stageRequired: 4,
                    energyCost: 5,
                    energyRecover: 18,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'qiHealing_lv2',
                    description: '恢复18%HP + 15点灵力',
                    stageRequired: 7,
                    energyCost: 15,
                    healPercentage: 0.18,
                    energyRecover: 15,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'qiHealing_lv3',
                    description: '恢复22%HP + 20点灵力，清除负面状态',
                    stageRequired: 10,
                    energyCost: 20,
                    healPercentage: 0.22,
                    energyRecover: 20,
                    purify: true,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'qiSense',
            name: '真气感知系',
            realmRequired: 1,
            type: 'special',
            baseDisplayName: '追风步',
            baseImageId: 8,
            baseEffectColor: { r: 0.7, g: 0.9, b: 1 },
            levels: [
                {
                    name: 'qiSense_lv1',
                    description: '20%闪避 + 恢复12灵力',
                    stageRequired: 4,
                    energyCost: 10,
                    dodgeBonus: 0.2,
                    energyRecover: 12,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'qiSense_lv2',
                    description: '20%防御 + 15%闪避 + 恢复15灵力',
                    stageRequired: 7,
                    energyCost: 15,
                    defenseBonus: 0.2,
                    dodgeBonus: 0.15,
                    energyRecover: 15,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'qiSense_lv3',
                    description: '身法入微，25%闪避 + 恢复20灵力，下2次攻击伤害+50%',
                    stageRequired: 10,
                    energyCost: 30,
                    dodgeBonus: 0.25,
                    energyRecover: 20,
                    damageBuff: { bonus: 0.5, turns: 2 },
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        // 筑基境 (Realm 2) - 4个技能树
        {
            id: 'foundationSlash',
            name: '筑基斩系',
            realmRequired: 2,
            type: 'attack',
            baseDisplayName: '玄剑诀',
            baseImageId: 9,
            baseEffectColor: { r: 0.5, g: 0.8, b: 1 },
            levels: [
                {
                    name: 'foundationSlash_lv1',
                    description: '剑气斩击，造成1.7倍伤害',
                    stageRequired: 1,
                    energyCost: 20,
                    damageMultiplier: 1.7,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.3 }
                },
                {
                    name: 'foundationSlash_lv2',
                    description: '强化剑气，造成1.8倍伤害，无视15%防御',
                    stageRequired: 4,
                    energyCost: 25,
                    damageMultiplier: 1.8,
                    armorPenetration: 0.15,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.5 }
                },
                {
                    name: 'foundationSlash_lv3',
                    description: '剑气爆发，造成2.0倍伤害，无视25%防御',
                    stageRequired: 7,
                    energyCost: 32,
                    damageMultiplier: 2.0,
                    armorPenetration: 0.25,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.7 }
                },
                {
                    name: 'foundationSlash_lv4',
                    description: '筑基境巅峰，造成2.2倍伤害，无视30%防御，+10%暴击率',
                    stageRequired: 10,
                    energyCost: 40,
                    damageMultiplier: 2.2,
                    armorPenetration: 0.3,
                    criticalBonus: 0.1,
                    cooldown: 2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                }
            ]
        },
        {
            id: 'foundationArmor',
            name: '筑基甲系',
            realmRequired: 2,
            type: 'defense',
            baseDisplayName: '灵甲术',
            baseImageId: 10,
            baseEffectColor: { r: 0.5, g: 0.8, b: 0.9 },
            levels: [
                {
                    name: 'foundationArmor_lv1',
                    description: '灵甲护体，减伤40%，反弹5%伤害',
                    stageRequired: 1,
                    energyCost: 22,
                    defenseBonus: 0.4,
                    reflectDamage: 0.05,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'foundationArmor_lv2',
                    description: '灵甲强化，减伤45%，反弹8%伤害',
                    stageRequired: 4,
                    energyCost: 28,
                    defenseBonus: 0.45,
                    reflectDamage: 0.08,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'foundationArmor_lv3',
                    description: '灵甲反震，减伤50%，反弹12%伤害',
                    stageRequired: 7,
                    energyCost: 35,
                    defenseBonus: 0.5,
                    reflectDamage: 0.12,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'foundationArmor_lv4',
                    description: '灵甲圆满，减伤60%，反弹15%伤害',
                    stageRequired: 10,
                    energyCost: 45,
                    defenseBonus: 0.6,
                    reflectDamage: 0.15,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'foundationHeal',
            name: '筑基恢复系',
            realmRequired: 2,
            type: 'recovery',
            baseDisplayName: '春风化雨',
            baseImageId: 11,
            baseEffectColor: { r: 0.3, g: 1, b: 0.3 },
            levels: [
                {
                    name: 'foundationHeal_lv1',
                    description: '恢复28%最大HP',
                    stageRequired: 1,
                    energyCost: 25,
                    healPercentage: 0.28,
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'foundationHeal_lv2',
                    description: '恢复32%最大HP，持续恢复5回合',
                    stageRequired: 4,
                    energyCost: 30,
                    healPercentage: 0.32,
                    hot: { healPercent: 0.04, turns: 5 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'foundationHeal_lv3',
                    description: '恢复38%最大HP，持续恢复5回合，清除负面状态',
                    stageRequired: 7,
                    energyCost: 36,
                    healPercentage: 0.38,
                    hot: { healPercent: 0.05, turns: 5 },
                    purify: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'foundationHeal_lv4',
                    description: '恢复45%最大HP，持续恢复8回合，清除负面状态，+10%防御',
                    stageRequired: 10,
                    energyCost: 42,
                    healPercentage: 0.45,
                    hot: { healPercent: 0.06, turns: 8 },
                    purify: true,
                    defenseBonus: 0.1,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'foundationArt',
            name: '筑基术系',
            realmRequired: 2,
            type: 'special',
            baseDisplayName: '分身术',
            baseImageId: 12,
            baseEffectColor: { r: 0.8, g: 0.8, b: 1 },
            levels: [
                {
                    name: 'foundationArt_lv1',
                    description: '化身千万，下次攻击伤害+30%',
                    stageRequired: 1,
                    energyCost: 25,
                    damageBuff: { bonus: 0.3, turns: 1 },
                    targeting: { side: 'self', count: 'single' }
                },
                {
                    name: 'foundationArt_lv2',
                    description: '25%防御 + 20%闪避 + 下次攻击伤害+40%',
                    stageRequired: 4,
                    energyCost: 32,
                    defenseBonus: 0.25,
                    dodgeBonus: 0.2,
                    damageBuff: { bonus: 0.4, turns: 1 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'foundationArt_lv3',
                    description: '30%防御 + 25%闪避 + 下2次攻击伤害+50%',
                    stageRequired: 7,
                    energyCost: 40,
                    defenseBonus: 0.3,
                    dodgeBonus: 0.25,
                    damageBuff: { bonus: 0.5, turns: 2 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'foundationArt_lv4',
                    description: '35%防御 + 30%闪避 + 下3次攻击伤害+60%，免疫控制',
                    stageRequired: 10,
                    energyCost: 48,
                    defenseBonus: 0.35,
                    dodgeBonus: 0.3,
                    damageBuff: { bonus: 0.6, turns: 3 },
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        // 金丹境 (Realm 3) - 4个技能树
        {
            id: 'spiritStonesenCore',
            name: '金丹掌系',
            realmRequired: 3,
            type: 'attack',
            baseDisplayName: '紫焰掌',
            baseImageId: 13,
            baseEffectColor: { r: 1, g: 0.8, b: 0 },
            levels: [
                {
                    name: 'spiritStonesenCore_lv1',
                    description: '金丹之力，造成2.0倍伤害',
                    stageRequired: 1,
                    energyCost: 25,
                    damageMultiplier: 2.0,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.5 }
                },
                {
                    name: 'spiritStonesenCore_lv2',
                    description: '强化金丹掌，造成2.2倍伤害，眩晕敌人1回合',
                    stageRequired: 4,
                    energyCost: 32,
                    damageMultiplier: 2.2,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    stun: 1,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.7 }
                },
                {
                    name: 'spiritStonesenCore_lv3',
                    description: '金丹爆发，造成2.3倍伤害，眩晕1回合，无视20%防御',
                    stageRequired: 7,
                    energyCost: 40,
                    damageMultiplier: 2.3,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    stun: 1,
                    armorPenetration: 0.2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                },
                {
                    name: 'spiritStonesenCore_lv4',
                    description: '金丹境巅峰，造成2.5倍伤害，眩晕2回合，无视30%防御',
                    stageRequired: 10,
                    energyCost: 52,
                    damageMultiplier: 2.5,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    stun: 2,
                    armorPenetration: 0.3,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                }
            ]
        },
        {
            id: 'spiritStonesenArmor',
            name: '金丹甲系',
            realmRequired: 3,
            type: 'defense',
            baseDisplayName: '金光护体',
            baseImageId: 14,
            baseEffectColor: { r: 1, g: 0.9, b: 0.3 },
            levels: [
                {
                    name: 'spiritStonesenArmor_lv1',
                    description: '减伤50%，护盾吸收300点伤害',
                    stageRequired: 1,
                    energyCost: 28,
                    defenseBonus: 0.5,
                    shield: 300,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenArmor_lv2',
                    description: '减伤55%，护盾吸收400点伤害，反弹10%伤害',
                    stageRequired: 4,
                    energyCost: 35,
                    defenseBonus: 0.55,
                    shield: 400,
                    reflectDamage: 0.1,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenArmor_lv3',
                    description: '减伤60%，护盾吸收500点伤害，反弹15%伤害',
                    stageRequired: 7,
                    energyCost: 45,
                    defenseBonus: 0.6,
                    shield: 500,
                    reflectDamage: 0.15,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenArmor_lv4',
                    description: '减伤70%，护盾吸收600点伤害，反弹20%伤害，免疫控制',
                    stageRequired: 10,
                    energyCost: 55,
                    defenseBonus: 0.7,
                    shield: 600,
                    reflectDamage: 0.2,
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'spiritStonesenHeal',
            name: '金丹治疗系',
            realmRequired: 3,
            type: 'recovery',
            baseDisplayName: '涅槃之光',
            baseImageId: 15,
            baseEffectColor: { r: 0.6, g: 1, b: 0.6 },
            levels: [
                {
                    name: 'spiritStonesenHeal_lv1',
                    description: '恢复42%最大HP',
                    stageRequired: 1,
                    energyCost: 30,
                    healPercentage: 0.42,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenHeal_lv2',
                    description: '恢复48%最大HP，恢复30点灵力',
                    stageRequired: 4,
                    energyCost: 36,
                    healPercentage: 0.48,
                    energyRecover: 30,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenHeal_lv3',
                    description: '恢复55%最大HP，恢复40点灵力，清除负面状态',
                    stageRequired: 7,
                    energyCost: 42,
                    healPercentage: 0.55,
                    energyRecover: 40,
                    purify: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenHeal_lv4',
                    description: '恢复65%最大HP，恢复50点灵力，清除负面状态，+15%防御持续3回合',
                    stageRequired: 10,
                    energyCost: 50,
                    healPercentage: 0.65,
                    energyRecover: 50,
                    purify: true,
                    defenseBonus: 0.15,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'spiritStonesenCorePower',
            name: '金丹之力系',
            realmRequired: 3,
            type: 'special',
            baseDisplayName: '丹火焚天',
            baseImageId: 16,
            baseEffectColor: { r: 1, g: 0.9, b: 0.5 },
            levels: [
                {
                    name: 'spiritStonesenCorePower_lv1',
                    description: '下2次攻击伤害+60%',
                    stageRequired: 1,
                    energyCost: 35,
                    damageBuff: { bonus: 0.6, turns: 2 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenCorePower_lv2',
                    description: '30%防御 + 30%闪避 + 下2次攻击伤害+70%',
                    stageRequired: 4,
                    energyCost: 42,
                    defenseBonus: 0.3,
                    dodgeBonus: 0.3,
                    damageBuff: { bonus: 0.7, turns: 2 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenCorePower_lv3',
                    description: '35%防御 + 35%闪避 + 下3次攻击伤害+80%，恢复30点灵力',
                    stageRequired: 7,
                    energyCost: 50,
                    defenseBonus: 0.35,
                    dodgeBonus: 0.35,
                    damageBuff: { bonus: 0.8, turns: 3 },
                    energyRecover: 30,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'spiritStonesenCorePower_lv4',
                    description: '40%防御 + 40%闪避 + 下4次攻击伤害+100%，恢复40点灵力，免疫控制',
                    stageRequired: 10,
                    energyCost: 60,
                    defenseBonus: 0.4,
                    dodgeBonus: 0.4,
                    damageBuff: { bonus: 1.0, turns: 4 },
                    energyRecover: 40,
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        // 元婴境 (Realm 4) - 4个技能树
        {
            id: 'infantStrike',
            name: '元婴击系',
            realmRequired: 4,
            type: 'attack',
            baseDisplayName: '寂灭一击',
            baseImageId: 17,
            baseEffectColor: { r: 0.8, g: 0.2, b: 1 },
            levels: [
                {
                    name: 'infantStrike_lv1',
                    description: '元婴之力，造成2.3倍伤害',
                    stageRequired: 1,
                    energyCost: 35,
                    damageMultiplier: 2.3,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'splash', splashRatio: 0.7 }
                },
                {
                    name: 'infantStrike_lv2',
                    description: '元婴攻击，造成2.5倍伤害，额外造成10%敌人最大生命伤害',
                    stageRequired: 4,
                    energyCost: 42,
                    damageMultiplier: 2.5,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    extraDamagePercent: 0.1,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                },
                {
                    name: 'infantStrike_lv3',
                    description: '元婴寂灭一击，造成2.6倍伤害，对生命低于25%敌人额外2倍伤害',
                    stageRequired: 7,
                    energyCost: 50,
                    damageMultiplier: 2.6,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    executeMultiplier: 2.0,
                    executeThreshold: 0.25,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                },
                {
                    name: 'infantStrike_lv4',
                    description: '元婴境巅峰，造成2.8倍伤害，斩杀生命低于35%敌人',
                    stageRequired: 10,
                    energyCost: 65,
                    damageMultiplier: 2.8,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    executeThreshold: 0.35,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                }
            ]
        },
        {
            id: 'infantGuard',
            name: '元婴护系',
            realmRequired: 4,
            type: 'defense',
            baseDisplayName: '五行神护',
            baseImageId: 18,
            baseEffectColor: { r: 0.9, g: 0.5, b: 1 },
            levels: [
                {
                    name: 'infantGuard_lv1',
                    description: '减伤60%，护盾吸收700点伤害，反弹20%伤害',
                    stageRequired: 1,
                    energyCost: 35,
                    defenseBonus: 0.6,
                    shield: 700,
                    reflectDamage: 0.2,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantGuard_lv2',
                    description: '减伤65%，护盾吸收800点伤害，反弹25%伤害，免疫控制',
                    stageRequired: 4,
                    energyCost: 42,
                    defenseBonus: 0.65,
                    shield: 800,
                    reflectDamage: 0.25,
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantGuard_lv3',
                    description: '减伤70%，护盾吸收900点伤害，反弹30%伤害，免疫控制，恢复10%HP',
                    stageRequired: 7,
                    energyCost: 50,
                    defenseBonus: 0.7,
                    shield: 900,
                    reflectDamage: 0.3,
                    immuneCC: true,
                    healPercentage: 0.1,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantGuard_lv4',
                    description: '减伤80%，护盾吸收1000点伤害，反弹35%伤害，免疫控制，恢复15%HP',
                    stageRequired: 10,
                    energyCost: 60,
                    defenseBonus: 0.8,
                    shield: 1000,
                    reflectDamage: 0.35,
                    immuneCC: true,
                    healPercentage: 0.15,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'infantRecovery',
            name: '元婴回复系',
            realmRequired: 4,
            type: 'recovery',
            baseDisplayName: '彩羽凰涅槃',
            baseImageId: 19,
            baseEffectColor: { r: 0.8, g: 1, b: 0.8 },
            levels: [
                {
                    name: 'infantRecovery_lv1',
                    description: '恢复60%最大HP，恢复40点灵力',
                    stageRequired: 1,
                    energyCost: 38,
                    healPercentage: 0.6,
                    energyRecover: 40,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantRecovery_lv2',
                    description: '恢复68%最大HP，恢复50点灵力，清除负面状态',
                    stageRequired: 4,
                    energyCost: 45,
                    healPercentage: 0.68,
                    energyRecover: 50,
                    purify: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantRecovery_lv3',
                    description: '恢复78%最大HP，恢复60点灵力，清除负面状态，持续恢复10回合',
                    stageRequired: 7,
                    energyCost: 52,
                    healPercentage: 0.78,
                    energyRecover: 60,
                    purify: true,
                    hot: { healPercent: 0.08, turns: 10 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantRecovery_lv4',
                    description: '恢复90%最大HP，恢复80点灵力，清除负面状态，持续恢复10回合，+20%防御',
                    stageRequired: 10,
                    energyCost: 60,
                    healPercentage: 0.9,
                    energyRecover: 80,
                    purify: true,
                    hot: { healPercent: 0.1, turns: 10 },
                    defenseBonus: 0.2,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'infantVision',
            name: '元婴之眼系',
            realmRequired: 4,
            type: 'special',
            baseDisplayName: '神识感应',
            baseImageId: 20,
            baseEffectColor: { r: 0.9, g: 0.8, b: 1 },
            levels: [
                {
                    name: 'infantVision_lv1',
                    description: '40%闪避 + 15%暴击率 + 下3次攻击伤害+80%',
                    stageRequired: 1,
                    energyCost: 45,
                    dodgeBonus: 0.4,
                    criticalBonus: 0.15,
                    damageBuff: { bonus: 0.8, turns: 3 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantVision_lv2',
                    description: '45%闪避 + 20%暴击率 + 下3次攻击伤害+90%，恢复40点灵力',
                    stageRequired: 4,
                    energyCost: 52,
                    dodgeBonus: 0.45,
                    criticalBonus: 0.2,
                    damageBuff: { bonus: 0.9, turns: 3 },
                    energyRecover: 40,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantVision_lv3',
                    description: '50%闪避 + 25%暴击率 + 下4次攻击伤害+100%，恢复50点灵力，免疫控制',
                    stageRequired: 7,
                    energyCost: 60,
                    dodgeBonus: 0.5,
                    criticalBonus: 0.25,
                    damageBuff: { bonus: 1.0, turns: 4 },
                    energyRecover: 50,
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'infantVision_lv4',
                    description: '55%闪避 + 30%暴击率 + 下5次攻击伤害+120%，恢复60点灵力，免疫控制',
                    stageRequired: 10,
                    energyCost: 70,
                    dodgeBonus: 0.55,
                    criticalBonus: 0.3,
                    damageBuff: { bonus: 1.2, turns: 5 },
                    energyRecover: 60,
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        // 化神境 (Realm 5) - 4个技能树
        {
            id: 'deityFist',
            name: '化神拳系',
            realmRequired: 5,
            type: 'attack',
            baseDisplayName: '鸿蒙紫气',
            baseImageId: 21,
            baseEffectColor: { r: 1, g: 0.5, b: 0.5 },
            levels: [
                {
                    name: 'deityFist_lv1',
                    description: '化神之力，造成2.5倍伤害',
                    stageRequired: 1,
                    energyCost: 45,
                    damageMultiplier: 2.5,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                },
                {
                    name: 'deityFist_lv2',
                    description: '紫气东来，造成2.7倍伤害，无视40%防御',
                    stageRequired: 4,
                    energyCost: 55,
                    damageMultiplier: 2.7,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    armorPenetration: 0.4,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                },
                {
                    name: 'deityFist_lv3',
                    description: '鸿蒙紫气，造成3.0倍伤害，对生命低于20%敌人额外3倍伤害',
                    stageRequired: 7,
                    energyCost: 65,
                    damageMultiplier: 3.0,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    executeMultiplier: 3.0,
                    executeThreshold: 0.2,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                },
                {
                    name: 'deityFist_lv4',
                    description: '化神境巅峰，造成3.2倍伤害，必定暴击，无视50%防御',
                    stageRequired: 10,
                    energyCost: 80,
                    damageMultiplier: 3.2,
                    cooldown: 2,   // 2026-12-23 平衡 §8.2③：强攻技能冷却 2 回合
                    guaranteedCrit: true,
                    armorPenetration: 0.5,
                    targeting: { side: 'enemy', count: 'all' },
                    aoe: { mode: 'full' }
                }
            ]
        },
        {
            id: 'deityShield',
            name: '神盾系',
            realmRequired: 5,
            type: 'defense',
            baseDisplayName: '混沌神盾',
            baseImageId: 22,
            baseEffectColor: { r: 1, g: 0.9, b: 0.7 },
            levels: [
                {
                    name: 'deityShield_lv1',
                    description: '减伤70%，护盾吸收1200点伤害，完全免疫下次攻击',
                    stageRequired: 1,
                    energyCost: 45,
                    defenseBonus: 0.7,
                    shield: 1200,
                    immuneNextAttack: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityShield_lv2',
                    description: '减伤75%，护盾吸收1400点伤害，完全免疫下次攻击，反弹25%伤害',
                    stageRequired: 4,
                    energyCost: 55,
                    defenseBonus: 0.75,
                    shield: 1400,
                    immuneNextAttack: true,
                    reflectDamage: 0.25,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityShield_lv3',
                    description: '减伤80%，护盾吸收1600点伤害，完全免疫下次攻击，反弹30%伤害，恢复15%HP',
                    stageRequired: 7,
                    energyCost: 65,
                    defenseBonus: 0.8,
                    shield: 1600,
                    immuneNextAttack: true,
                    reflectDamage: 0.3,
                    healPercentage: 0.15,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityShield_lv4',
                    description: '减伤90%，护盾吸收2000点伤害，完全免疫下次攻击，反弹40%伤害，恢复20%HP，免疫控制',
                    stageRequired: 10,
                    energyCost: 75,
                    defenseBonus: 0.9,
                    shield: 2000,
                    immuneNextAttack: true,
                    reflectDamage: 0.4,
                    healPercentage: 0.2,
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'deityBlessing',
            name: '神佑系',
            realmRequired: 5,
            type: 'recovery',
            baseDisplayName: '天道神佑',
            baseImageId: 23,
            baseEffectColor: { r: 0.95, g: 1, b: 0.95 },
            levels: [
                {
                    name: 'deityBlessing_lv1',
                    description: '恢复85%最大HP，恢复60点灵力，清除负面状态',
                    stageRequired: 1,
                    energyCost: 48,
                    healPercentage: 0.85,
                    energyRecover: 60,
                    purify: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityBlessing_lv2',
                    description: '恢复95%最大HP，恢复80点灵力，清除负面状态，持续恢复12回合',
                    stageRequired: 4,
                    energyCost: 55,
                    healPercentage: 0.95,
                    energyRecover: 80,
                    purify: true,
                    hot: { healPercent: 0.1, turns: 12 },
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityBlessing_lv3',
                    description: '恢复110%最大HP，恢复100点灵力，清除负面状态，持续恢复12回合，+25%防御',
                    stageRequired: 7,
                    energyCost: 62,
                    healPercentage: 1.1,
                    energyRecover: 100,
                    purify: true,
                    hot: { healPercent: 0.12, turns: 12 },
                    defenseBonus: 0.25,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityBlessing_lv4',
                    description: '恢复130%最大HP（可超量治疗），恢复120点灵力，清除负面状态，持续恢复15回合，+30%全属性',
                    stageRequired: 10,
                    energyCost: 70,
                    healPercentage: 1.3,
                    energyRecover: 120,
                    purify: true,
                    hot: { healPercent: 0.15, turns: 15 },
                    allStatsBonus: 0.3,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        },
        {
            id: 'deityForm',
            name: '化神形态系',
            realmRequired: 5,
            type: 'special',
            baseDisplayName: '万象归一',
            baseImageId: 24,
            baseEffectColor: { r: 1, g: 0.9, b: 0.9 },
            levels: [
                {
                    name: 'deityForm_lv1',
                    description: '50%全属性 + 下4次攻击伤害+100%，免疫控制',
                    stageRequired: 1,
                    energyCost: 60,
                    allStatsBonus: 0.5,
                    damageBuff: { bonus: 1.0, turns: 4 },
                    immuneCC: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityForm_lv2',
                    description: '60%全属性 + 下5次攻击伤害+120%，免疫控制，恢复60点灵力',
                    stageRequired: 4,
                    energyCost: 70,
                    allStatsBonus: 0.6,
                    damageBuff: { bonus: 1.2, turns: 5 },
                    immuneCC: true,
                    energyRecover: 60,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityForm_lv3',
                    description: '70%全属性 + 下6次攻击伤害+150%，免疫控制，恢复80点灵力，必定暴击',
                    stageRequired: 7,
                    energyCost: 80,
                    allStatsBonus: 0.7,
                    damageBuff: { bonus: 1.5, turns: 6 },
                    immuneCC: true,
                    energyRecover: 80,
                    guaranteedCrit: true,
                    targeting: { side: 'ally', count: 'all' }
                },
                {
                    name: 'deityForm_lv4',
                    description: '80%全属性 + 下8次攻击伤害+200%，免疫控制，恢复100点灵力，必定暴击，无视60%防御',
                    stageRequired: 10,
                    energyCost: 90,
                    allStatsBonus: 0.8,
                    damageBuff: { bonus: 2.0, turns: 8 },
                    immuneCC: true,
                    energyRecover: 100,
                    guaranteedCrit: true,
                    armorPenetration: 0.6,
                    targeting: { side: 'ally', count: 'all' }
                }
            ]
        }
    ],

    // Boss 技能池（生成时随机选2个）
    bossSkills: [
        {
            id: 'bossSmash', name: '狂暴打击',
            targeting: { side: 'enemy', count: 'single', selection: 'auto' },
            damageMultiplier: 1.8, energyCost: 40,
            description: '对单个目标造成1.8倍伤害'
        },
        {
            id: 'bossAOE', name: '范围碾压',
            targeting: { side: 'enemy', count: 'all' },
            aoe: { mode: 'full' },
            damageMultiplier: 1.2, energyCost: 60,
            description: '对所有敌方目标造成1.2倍伤害'
        },
        {
            id: 'bossBreath', name: '龙息',
            targeting: { side: 'enemy', count: 'all' },
            aoe: { mode: 'splash', splashRatio: 0.6 },
            damageMultiplier: 1.5, energyCost: 50,
            description: '对主目标造成1.5倍伤害，其他目标60%'
        },
        {
            id: 'bossBuff', name: '战吼',
            targeting: { side: 'self', count: 'single' },
            defenseBonus: 0.3, attackBonus: 0.2, energyCost: 30,
            description: '提升自身30%防御和20%攻击'
        },
        {
            id: 'bossHeal', name: '再生',
            targeting: { side: 'self', count: 'single' },
            healPercentage: 0.15, energyCost: 40,
            description: '恢复15%最大生命值'
        }
    ],

    // 精英技能池（生成时随机选1个）
    eliteSkills: [
        {
            id: 'eliteStrike', name: '精准打击',
            targeting: { side: 'enemy', count: 'single', selection: 'auto' },
            damageMultiplier: 1.5, energyCost: 30,
            description: '对单个目标造成1.5倍伤害'
        },
        {
            id: 'eliteAOE', name: '横扫',
            targeting: { side: 'enemy', count: 'all' },
            aoe: { mode: 'splash', splashRatio: 0.4 },
            damageMultiplier: 1.2, energyCost: 40,
            description: '对主目标造成1.2倍伤害，其他目标48%'
        },
        {
            id: 'eliteBuff', name: '硬化',
            targeting: { side: 'self', count: 'single' },
            defenseBonus: 0.2, energyCost: 20,
            description: '提升自身20%防御'
        }
    ],

    // 宠物类型定义
    petTypes: [
        {
            id: 'spirit_fox',
            name: '灵狐',
            type: '兽',
            description: '灵巧的灵兽，速度和暴击较高',
            baseStats: { hp: 120, attack: 18, defense: 8, speed: 15, critRate: 10 },
            growthPerLevel: { hp: 12, attack: 2, defense: 1, speed: 1, critRate: 0.3 },
            critDamage: 1.5,
            evolutionStages: ['幼狐', '灵狐', '天狐'],
            evolveLevels: [1, 10, 30],
            color: { r: 0.9, g: 0.7, b: 0.2 }
        },
        {
            id: 'mystic_turtle',
            name: '玄龟',
            type: '兽',
            description: '坚毅的灵兽，防御和生命较高',
            baseStats: { hp: 200, attack: 12, defense: 20, speed: 5, critRate: 5 },
            growthPerLevel: { hp: 20, attack: 1, defense: 2, speed: 0.5, critRate: 0.2 },
            critDamage: 1.5,
            evolutionStages: ['幼龟', '玄龟', '灵龟'],
            evolveLevels: [1, 10, 30],
            color: { r: 0.2, g: 0.4, b: 0.7 }
        },
        {
            id: 'fire_crow',
            name: '火鸦',
            type: '鸟',
            description: '猛烈的灵兽，攻击力极高',
            baseStats: { hp: 100, attack: 25, defense: 6, speed: 12, critRate: 8 },
            growthPerLevel: { hp: 10, attack: 3, defense: 0.5, speed: 1, critRate: 0.3 },
            critDamage: 1.6,
            evolutionStages: ['火雏', '火鸦', '炎凰'],
            evolveLevels: [1, 10, 30],
            color: { r: 0.9, g: 0.3, b: 0.1 }
        },
        {
            id: 'ice_butterfly',
            name: '冰晶蝶',
            type: '虫',
            description: '优雅的灵兽，高暴击高速度',
            baseStats: { hp: 80, attack: 15, defense: 5, speed: 20, critRate: 15 },
            growthPerLevel: { hp: 8, attack: 1.5, defense: 0.5, speed: 2, critRate: 0.5 },
            critDamage: 1.8,
            evolutionStages: ['冰蛹', '冰蝶', '冰晶蝶'],
            evolveLevels: [1, 10, 30],
            color: { r: 0.6, g: 0.82, b: 0.95 }
        },
        {
            id: 'thunder_eagle',
            name: '雷鹰',
            type: '鸟',
            description: '威猛的灵兽，攻击和速度兼备',
            baseStats: { hp: 110, attack: 22, defense: 7, speed: 18, critRate: 7 },
            growthPerLevel: { hp: 11, attack: 2.5, defense: 0.8, speed: 1.5, critRate: 0.3 },
            critDamage: 1.6,
            evolutionStages: ['雏鹰', '雷鹰', '天鹰'],
            evolveLevels: [1, 10, 30],
            color: { r: 0.7, g: 0.7, b: 0.2 }
        }
    ],

    // 商店系统
    shop: {
        items: [
            {
                id: "health_potion",
                name: "生命药水",
                description: "恢复50%最大生命值",
                price: 50,
                type: "consumable",
                effect: "heal",
                value: 0.5
            },
            {
                id: "energy_potion",
                name: "灵力药水",
                description: "恢复满灵力",
                price: 30,
                type: "consumable",
                effect: "energy",
                value: 1
            },
            {
                id: "attack_potion",
                name: "攻击药水",
                description: "临时提升20%攻击力，持续30秒",
                price: 40,
                type: "consumable",
                effect: "attack",
                value: 0.2
            },
            {
                id: "defense_potion",
                name: "防御药水",
                description: "临时提升20%防御力，持续30秒",
                price: 40,
                type: "consumable",
                effect: "defense",
                value: 0.2
            },
            {
                id: "speed_potion",
                name: "速度药水",
                description: "临时提升20%速度，持续30秒",
                price: 40,
                type: "consumable",
                effect: "speed",
                value: 0.2
            },
            {
                id: "luck_potion",
                name: "幸运药水",
                description: "临时提升20%幸运，持续30秒",
                price: 40,
                type: "consumable",
                effect: "luck",
                value: 0.2
            },
            {
                id: "white_equipment_box",
                name: "白色装备箱",
                description: "随机获得一件对应境界的白色装备",
                price: 100,
                type: "random_equipment",
                rarity: "white",
                image: "Images/qstyle/shop-box-white-cut.webp"
            }
        ]
    },
    
    // 玩家元数据
    player: {
        // 初始属性
        initialStats: {
            exp: 0,
            maxExp: 40,   // = Progression.expRequiredForLevel(1)；initializeNewPlayer 末尾 _migratePlayerProgress 再按曲线归一，这里只是初始值
            attack: 10,
            defense: 5,
            hp: 100,
            maxHp: 100,
            luck: 2,
            energy: 100,
            maxEnergy: 100,
            speed: 10,
            accuracy: 100,
            dodge: 5,
            critDamage: 0,  // 暴击伤害值（初始为0，只能通过装备获得）
            breakthroughStones: 0,
            realm: {
                currentRealm: 0,
                currentStage: 1,
                currentLevel: 1
            }
        },
        // 回复速度（每秒）
        regenRates: {
            hp: 0.5, // 每秒恢复0.5点生命值
            energy: 2 // 每秒恢复2点灵力
        },
        // 默认游戏设置
        defaultSettings: {
            autoPlay: false,
            autoBattle: false,
            afkTime: 0,
            // §11.1C 越级攻击确认（2026-12-23 四轮）：danger/skull 档手动攻击先弹窗确认；
            // 老玩家可在设置面板关掉（感知层怪卡/名字牌已带档位信息，弹窗只保护新手）。老档缺该键 → 按 true（map.js 判 !== false）
            suppressionConfirm: true,
            autoBattleSettings: {
                enabled: false,
                targetColors: ['green', 'yellow', 'red']
            },
            // S2 技能语音（battle-presentation.md §四.2）：voiceMode 'off' | 'tts' | 'clip' | 'both'（both = 有预录 clip 用 clip、没有回落 TTS）
            audio: {
                bgmVolume: 0.25,
                mapBgmEnabled: true,
                sfxVolume: 0.8,
                voiceVolume: 1.0,
                voiceMode: 'tts',
                voiceRate: 1.05
            }
        },
        // 默认战斗状态
        defaultBattleState: {
            inBattle: false,
            battleLog: []
        }
    },
    
    // 资源元数据
    resources: {
        types: [
            {
                name: "jade",
                displayName: "仙玉",
                initialAmount: 0,
                // ❌ 已移除 baseRate（v2.0资源系统重构）
                description: "珍贵货币，通过充值获得"
            }
        ]
    },
    
    // 境界系统配置
    // pctFactor: 百分比属性境界系数（影响装备百分比属性）
    realmConfig: [
        {
            name: "武者",
            short: "武",   // 境界单字（装备角标 / 紧凑 UI 用）
            pctFactor: 1.0,
            stages: [
                { stage: 1, name: "初期", levelCap: 10, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 2, name: "初期", levelCap: 10, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 3, name: "初期", levelCap: 10, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 4, name: "中期", levelCap: 20, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 5, name: "中期", levelCap: 20, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 6, name: "中期", levelCap: 20, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 7, name: "后期", levelCap: 30, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 8, name: "后期", levelCap: 30, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 9, name: "后期", levelCap: 30, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 0 },
                { stage: 10, name: "巅峰", levelCap: 30, bonus: { attack: 0, defense: 0, hp: 0, luck: 0 }, breakthroughStones: 1 }
            ]
        },
        {
            name: "炼气",
            short: "炼",
            pctFactor: 1.1,
            stages: [
                { stage: 1, name: "前期", levelCap: 10, bonus: { attack: 1, defense: 1, hp: 10, luck: 0.1 }, breakthroughStones: 5 },
                { stage: 2, name: "前期", levelCap: 10, bonus: { attack: 2, defense: 2, hp: 20, luck: 0.2 }, breakthroughStones: 10 },
                { stage: 3, name: "前期", levelCap: 10, bonus: { attack: 3, defense: 3, hp: 30, luck: 0.3 }, breakthroughStones: 15 },
                { stage: 4, name: "中期", levelCap: 15, bonus: { attack: 5, defense: 5, hp: 50, luck: 0.5 }, breakthroughStones: 25 },
                { stage: 5, name: "中期", levelCap: 15, bonus: { attack: 7, defense: 7, hp: 70, luck: 0.7 }, breakthroughStones: 35 },
                { stage: 6, name: "中期", levelCap: 15, bonus: { attack: 9, defense: 9, hp: 90, luck: 0.9 }, breakthroughStones: 45 },
                { stage: 7, name: "后期", levelCap: 20, bonus: { attack: 12, defense: 12, hp: 120, luck: 1.2 }, breakthroughStones: 60 },
                { stage: 8, name: "后期", levelCap: 20, bonus: { attack: 15, defense: 15, hp: 150, luck: 1.5 }, breakthroughStones: 75 },
                { stage: 9, name: "后期", levelCap: 20, bonus: { attack: 18, defense: 18, hp: 180, luck: 1.8 }, breakthroughStones: 90 },
                { stage: 10, name: "大圆满", levelCap: 25, bonus: { attack: 25, defense: 25, hp: 250, luck: 2.5 }, breakthroughStones: 125 }
            ]
        },
        {
            name: "筑基",
            short: "筑",
            pctFactor: 1.2,
            stages: [
                { stage: 1, name: "前期", levelCap: 20, bonus: { attack: 30, defense: 30, hp: 300, luck: 3 }, breakthroughStones: 150 },
                { stage: 2, name: "前期", levelCap: 20, bonus: { attack: 35, defense: 35, hp: 350, luck: 3.5 }, breakthroughStones: 175 },
                { stage: 3, name: "前期", levelCap: 20, bonus: { attack: 40, defense: 40, hp: 400, luck: 4 }, breakthroughStones: 200 },
                { stage: 4, name: "中期", levelCap: 25, bonus: { attack: 50, defense: 50, hp: 500, luck: 5 }, breakthroughStones: 250 },
                { stage: 5, name: "中期", levelCap: 25, bonus: { attack: 60, defense: 60, hp: 600, luck: 6 }, breakthroughStones: 300 },
                { stage: 6, name: "中期", levelCap: 25, bonus: { attack: 70, defense: 70, hp: 700, luck: 7 }, breakthroughStones: 350 },
                { stage: 7, name: "后期", levelCap: 30, bonus: { attack: 85, defense: 85, hp: 850, luck: 8.5 }, breakthroughStones: 425 },
                { stage: 8, name: "后期", levelCap: 30, bonus: { attack: 100, defense: 100, hp: 1000, luck: 10 }, breakthroughStones: 500 },
                { stage: 9, name: "后期", levelCap: 30, bonus: { attack: 115, defense: 115, hp: 1150, luck: 11.5 }, breakthroughStones: 575 },
                { stage: 10, name: "大圆满", levelCap: 35, bonus: { attack: 150, defense: 150, hp: 1500, luck: 15 }, breakthroughStones: 750 }
            ]
        },
        {
            name: "金丹",
            short: "丹",
            pctFactor: 1.25,
            stages: [
                { stage: 1, name: "前期", levelCap: 30, bonus: { attack: 180, defense: 180, hp: 1800, luck: 18 }, breakthroughStones: 900 },
                { stage: 2, name: "前期", levelCap: 30, bonus: { attack: 200, defense: 200, hp: 2000, luck: 20 }, breakthroughStones: 1000 },
                { stage: 3, name: "前期", levelCap: 30, bonus: { attack: 220, defense: 220, hp: 2200, luck: 22 }, breakthroughStones: 1100 },
                { stage: 4, name: "中期", levelCap: 35, bonus: { attack: 250, defense: 250, hp: 2500, luck: 25 }, breakthroughStones: 1250 },
                { stage: 5, name: "中期", levelCap: 35, bonus: { attack: 280, defense: 280, hp: 2800, luck: 28 }, breakthroughStones: 1400 },
                { stage: 6, name: "中期", levelCap: 35, bonus: { attack: 310, defense: 310, hp: 3100, luck: 31 }, breakthroughStones: 1550 },
                { stage: 7, name: "后期", levelCap: 40, bonus: { attack: 350, defense: 350, hp: 3500, luck: 35 }, breakthroughStones: 1750 },
                { stage: 8, name: "后期", levelCap: 40, bonus: { attack: 390, defense: 390, hp: 3900, luck: 39 }, breakthroughStones: 1950 },
                { stage: 9, name: "后期", levelCap: 40, bonus: { attack: 430, defense: 430, hp: 4300, luck: 43 }, breakthroughStones: 2150 },
                { stage: 10, name: "大圆满", levelCap: 45, bonus: { attack: 500, defense: 500, hp: 5000, luck: 50 }, breakthroughStones: 2500 }
            ]
        },
        {
            name: "元婴",
            short: "婴",
            pctFactor: 1.3,
            stages: [
                { stage: 1, name: "前期", levelCap: 40, bonus: { attack: 550, defense: 550, hp: 5500, luck: 55 }, breakthroughStones: 2750 },
                { stage: 2, name: "前期", levelCap: 40, bonus: { attack: 600, defense: 600, hp: 6000, luck: 60 }, breakthroughStones: 3000 },
                { stage: 3, name: "前期", levelCap: 40, bonus: { attack: 650, defense: 650, hp: 6500, luck: 65 }, breakthroughStones: 3250 },
                { stage: 4, name: "中期", levelCap: 45, bonus: { attack: 720, defense: 720, hp: 7200, luck: 72 }, breakthroughStones: 3600 },
                { stage: 5, name: "中期", levelCap: 45, bonus: { attack: 790, defense: 790, hp: 7900, luck: 79 }, breakthroughStones: 3950 },
                { stage: 6, name: "中期", levelCap: 45, bonus: { attack: 860, defense: 860, hp: 8600, luck: 86 }, breakthroughStones: 4300 },
                { stage: 7, name: "后期", levelCap: 50, bonus: { attack: 950, defense: 950, hp: 9500, luck: 95 }, breakthroughStones: 4750 },
                { stage: 8, name: "后期", levelCap: 50, bonus: { attack: 1040, defense: 1040, hp: 10400, luck: 104 }, breakthroughStones: 5200 },
                { stage: 9, name: "后期", levelCap: 50, bonus: { attack: 1130, defense: 1130, hp: 11300, luck: 113 }, breakthroughStones: 5650 },
                { stage: 10, name: "大圆满", levelCap: 55, bonus: { attack: 1250, defense: 1250, hp: 12500, luck: 125 }, breakthroughStones: 6250 }
            ]
        },
        {
            name: "化神",
            short: "神",
            pctFactor: 1.4,
            stages: [
                { stage: 1, name: "前期", levelCap: 50, bonus: { attack: 1350, defense: 1350, hp: 13500, luck: 135 }, breakthroughStones: 6750 },
                { stage: 2, name: "前期", levelCap: 50, bonus: { attack: 1450, defense: 1450, hp: 14500, luck: 145 }, breakthroughStones: 7250 },
                { stage: 3, name: "前期", levelCap: 50, bonus: { attack: 1550, defense: 1550, hp: 15500, luck: 155 }, breakthroughStones: 7750 },
                { stage: 4, name: "中期", levelCap: 55, bonus: { attack: 1700, defense: 1700, hp: 17000, luck: 170 }, breakthroughStones: 8500 },
                { stage: 5, name: "中期", levelCap: 55, bonus: { attack: 1850, defense: 1850, hp: 18500, luck: 185 }, breakthroughStones: 9250 },
                { stage: 6, name: "中期", levelCap: 55, bonus: { attack: 2000, defense: 2000, hp: 20000, luck: 200 }, breakthroughStones: 10000 },
                { stage: 7, name: "后期", levelCap: 60, bonus: { attack: 2200, defense: 2200, hp: 22000, luck: 220 }, breakthroughStones: 11000 },
                { stage: 8, name: "后期", levelCap: 60, bonus: { attack: 2400, defense: 2400, hp: 24000, luck: 240 }, breakthroughStones: 12000 },
                { stage: 9, name: "后期", levelCap: 60, bonus: { attack: 2600, defense: 2600, hp: 26000, luck: 260 }, breakthroughStones: 13000 },
                { stage: 10, name: "大圆满", levelCap: 65, bonus: { attack: 3000, defense: 3000, hp: 30000, luck: 300 }, breakthroughStones: 15000 }
            ]
        }
    ],

    // 地图背景。[0] 是宗门（可行走、无怪的枢纽场景，玩家出生地；见下方 sect 配置）。
    // 宗门不进 mapRealmRequirements / mapEnemyMapping / mapEnemyZones / mapConnections——
    // 它不是野外图：永远解锁、不刷怪、进出 0 灵力、从宗门出发不限相邻（game.js::travelToMap 的 fromSect 分支）。
    mapBackgrounds: [
        {
            "type": "sect",
            "name": "青云宗"
        },
        {
            "type": "xianxia-mountain",
            "name": "仙侠山峰"
        },
        {
            "type": "xianxia-forest",
            "name": "仙侠森林"
        },
        {
            "type": "xianxia-lake",
            "name": "仙侠湖泊"
        },
        {
            "type": "xianxia-desert",
            "name": "仙侠沙漠"
        },
        {
            "type": "xianxia-cave",
            "name": "仙侠洞穴"
        },
        {
            "type": "xianxia-heaven",
            "name": "仙侠仙境"
        },
        {
            "type": "xianxia-volcano",
            "name": "仙侠火山"
        },
        {
            "type": "xianxia-beach",
            "name": "仙侠海滩"
        },
        {
            "type": "xianxia-plains",
            "name": "仙侠平原"
        },
        {
            "type": "xianxia-canyon",
            "name": "仙侠峡谷"
        }
    ],

    // ========== 每日任务系统配置 ==========
    dailyQuestConfig: {
        // 每日任务模板池 (7种，每天随机选3个不重复)
        templates: [
            { id: 'daily_kill_normal', type: 'kill', subType: 'normal', name: '妖兽讨伐', descTemplate: '击败{target}只普通妖兽' },
            { id: 'daily_kill_elite', type: 'kill', subType: 'elite', name: '精英猎杀', descTemplate: '击败{target}只精英妖兽' },
            { id: 'daily_kill_boss', type: 'kill_boss', name: 'Boss 挑战', descTemplate: '击败{target}只Boss' },
            { id: 'daily_dungeon_stone', type: 'dungeon', dungeonId: 'spirit_stone_mine', name: '灵石矿脉', descTemplate: '通关灵石矿脉副本' },
            { id: 'daily_dungeon_herb', type: 'dungeon', dungeonId: 'herb_garden', name: '灵草园', descTemplate: '通关灵草园副本' },
            { id: 'daily_dungeon_iron', type: 'dungeon', dungeonId: 'iron_mine', name: '玄铁矿', descTemplate: '通关玄铁矿副本' },
            { id: 'daily_dungeon_exp', type: 'dungeon', dungeonId: 'exp_dungeon', name: '悟道秘境', descTemplate: '通关悟道秘境副本' },
            { id: 'daily_visit_map', type: 'visit_map', name: '地图探索', descTemplate: '前往指定地图探索' }
        ],
        questsPerDay: 3,
        // 基础数值
        baseValues: { kill: 10, collect: 12, boss: 1, exp: 60, spiritStones: 30, activity: 10 },
        // 连续完成奖励
        streakRewards: [
            { days: 3, bonusPercent: 0.5, extraActivity: 30, title: '小有成就' },
            { days: 5, bonusPercent: 0.8, extraActivity: 60, title: '初窥门径' },
            { days: 7, bonusPercent: 1.0, extraActivity: 100, title: '七日修炼' },
            { days: 14, bonusPercent: 1.5, extraActivity: 200, title: '半月精进' },
            { days: 30, bonusPercent: 2.0, extraActivity: 500, title: '一月大成' }
        ]
    },

    // ========== 主线任务模板系统配置 ==========
    // 使用模板动态生成每个等级的任务，替代静态定义
    questTemplateConfig: {
        // 境界主题配置 - 每个境界的地图、Boss、资源等
        // 2026-12-20 地图重排：maps 按新门槛表（武者 = 山峰+海滩，炼气 = 平原，筑基 = 峡谷+沙漠，金丹 = 湖泊+森林，
        // 元婴 = 洞穴+火山，化神 = 仙境）。bossPool 只放该境界地图自己的 BOSS（mapEnemyMapping 最后一只），终局 Boss 元始天尊只在化神。
        realmThemes: [
            {   // 武者境 (realm 0)
                name: '武者',
                maps: ['xianxia-mountain', 'xianxia-beach'],
                bossPool: ['冰霜巨人', '龙王'],
                primaryResource: 'herbs',
                secondaryResource: 'iron',
                crystalUnlockStage: 5,
                companion: '师尊',
                realmGoal: '突破武者境的极限'
            },
            {   // 炼气境 (realm 1)
                name: '炼气',
                maps: ['xianxia-plains'],
                bossPool: ['草原之王'],
                primaryResource: 'herbs',
                secondaryResource: 'iron',
                crystalUnlockStage: 1,
                companion: '师兄',
                realmGoal: '筑基凝真，踏入修仙正途'
            },
            {   // 筑基境 (realm 2)
                name: '筑基',
                maps: ['xianxia-canyon', 'xianxia-desert'],
                bossPool: ['峡谷领主', '沙漠之王'],
                primaryResource: 'iron',
                secondaryResource: 'herbs',
                crystalUnlockStage: 1,
                companion: '弟子',
                realmGoal: '结成金丹，大道可期'
            },
            {   // 金丹境 (realm 3)
                name: '金丹',
                maps: ['xianxia-lake', 'xianxia-forest'],
                bossPool: ['碧湖龙王', '森林守护者'],
                primaryResource: 'spiritStones',
                secondaryResource: 'iron',
                crystalUnlockStage: 1,
                companion: '长老',
                realmGoal: '元婴出世，神通无量'
            },
            {   // 元婴境 (realm 4)
                name: '元婴',
                maps: ['xianxia-cave', 'xianxia-volcano'],
                bossPool: ['钻地怪', '火山领主'],
                primaryResource: 'spiritStones',
                secondaryResource: 'iron',
                crystalUnlockStage: 1,
                companion: '故友',
                realmGoal: '化神超脱，打破寒冬枷锁'
            },
            {   // 化神境 (realm 5)
                name: '化神',
                maps: ['xianxia-heaven'],
                bossPool: ['元始天尊'],
                primaryResource: 'spiritStones',
                secondaryResource: 'iron',
                crystalUnlockStage: 1,
                companion: '天道之音',
                realmGoal: '飞升成仙，打破世界枷锁'
            }
        ],

        // 阶段乘数 (stage 1-10)
        stageMultiplier: [1.0, 1.3, 1.6, 2.0, 2.4, 2.8, 3.3, 3.8, 4.3, 5.0],

        // 境界乘数
        realmMultiplier: [1.0, 1.5, 2.2, 3.2, 4.5, 6.5],

        // 基础数值
        scalingBase: {
            baseKill: 5,        // 基础击杀数
            baseCollect: 8,     // 基础收集数
            baseExp: 80,        // 基础经验奖励
            baseGold: 40        // 基础灵石奖励
        },

        // 资源名称映射
        resourceNames: {
            herbs: '灵草',
            iron: '玄铁',
            spiritStones: '灵石'
        },

        // 地图名称映射
        mapNames: {
            'xianxia-mountain': '仙侠山峰',
            'xianxia-beach': '仙侠海滩',
            'xianxia-plains': '仙侠平原',
            'xianxia-canyon': '仙侠峡谷',
            'xianxia-desert': '仙侠沙漠',
            'xianxia-lake': '仙侠湖泊',
            'xianxia-forest': '仙侠森林',
            'xianxia-volcano': '仙侠火山',
            'xianxia-cave': '仙侠洞穴',
            'xianxia-heaven': '仙侠仙境'
        },

        // 日志叙事文字模板
        narrativeTemplates: {
            kill_normal: [
                '你在{stageName}的修炼渐入佳境，今日又消灭了一批妖兽。',
                '战斗之余，你抬头望向远方——{realmGoal}。',
                '妖兽纷纷倒下，{companion}对你的成长感到欣慰。',
                '今日的战斗让你对{realmName}境的灵力运用更加纯熟。',
                '这些妖兽虽弱，但每一次战斗都是修炼的一部分。'
            ],
            kill_elite: [
                '精英妖兽的实力不容小觑，但你已今非昔比！',
                '击败精英怪物后，你感到{realmName}的灵力更加精纯了。',
                '{companion}看着你击败精英的身影，默默点了点头。',
                '精英级别的战斗考验着你的应变能力，你应对自如。',
                '又一只精英怪物倒下了，你的实力稳步提升。'
            ],
            collect_herbs: [
                '灵草散发着淡淡的光芒，这些修炼资源对你大有裨益。',
                '收集灵草的过程中，你感悟到了木属性灵力的奥妙。',
                '充足的灵草是炼丹的基础，你的储备越来越丰富了。',
                '{companion}教你辨别灵草的品质，收获颇丰。'
            ],
            collect_iron: [
                '沉甸甸的玄铁是锻造法宝的上好材料。',
                '你将玄铁小心收好，这些资源足够修炼一阵了。',
                '玄铁中蕴含着大地之力，对修炼大有帮助。',
                '{companion}指点你寻找玄铁矿脉，效率提升不少。'
            ],
            collect_stones: [
                '灵石中蕴含着精纯的灵力，{realmName}功法正需要此物。',
                '每一颗灵石都在你手中闪烁着光芒，前路越来越清晰。',
                '高纯度的灵石是修仙者的硬通货，这些收获非常可观。',
                '{companion}看到你收集的灵石，露出赞许的目光。'
            ],
            visit_map: [
                '{mapName}的景色令人叹为观止，也许这里藏着什么机缘...',
                '踏入{mapName}，一股熟悉的灵力波动扑面而来。',
                '在{mapName}中探索，你发现了一些有价值的线索。',
                '{companion}带你来到{mapName}，这里的灵气果然浓郁。'
            ],
            reach_level: [
                '修为精进，你离{nextGoal}又近了一步。',
                '{companion}为你指引了接下来的修炼方向。',
                '灵力在体内缓缓流动，你感到{realmName}的境界正在巩固。',
                '这一级的突破虽然不大，但稳扎稳打才是正道。'
            ]
        }
    },

    // ========== 主线任务系统配置 (旧版静态定义，保留兼容) ==========
    // 6 个境界 × 10 个任务 = 60 个主线任务
    mainStoryQuests: {
        // === 武者境 (realm 0) ===
        // 任务分布：前期(1-4) → 突破中期(5) → 中期(6) → 突破后期(7) → 后期(8-9) → 巅峰(10)
        0: [
            {
                id: 'warrior_awaken',
                name: '觉醒之路',
                description: '妖兽袭击山门，挺身而出保护宗门（去仙侠山峰击退妖兽）',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 5 }
                ],
                rewards: { exp: 80, spiritStones: 40 },
                rewardItems: [{ type: 'equipment', slot: 'weapon', rarity: 'white' }],
                storyTrigger: 'realm0_Q1',
                nextQuest: 1
            },
            {
                id: 'warrior_seek_master',
                name: '拜师学艺',
                description: '通关灵石矿脉副本，获取修炼资源',
                objectives: [
                    { type: 'dungeon', dungeonId: 'spirit_stone_mine', difficulty: 'easy' }
                ],
                rewards: { exp: 100, spiritStones: 60 },
                storyTrigger: 'realm0_Q2',
                nextQuest: 2
            },
            {
                id: 'warrior_train',
                name: '基础修炼',
                description: '完成门派的基础修炼任务，提升修为',
                objectives: [
                    { type: 'reach_level', target: 5 }
                ],
                rewards: { exp: 130, spiritStones: 80 },
                rewardItems: [{ type: 'equipment', slot: 'armor', rarity: 'white' }],
                storyTrigger: 'realm0_Q3',
                nextQuest: 3
            },
            {
                id: 'warrior_first_battle',
                name: '首次实战',
                description: '前往山峰地图，击败15只妖兽积累经验',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 15 }
                ],
                rewards: { exp: 150, spiritStones: 100, skillPoints: 1 },
                storyTrigger: 'realm0_Q4',
                nextQuest: 4
            },
            {
                id: 'warrior_challenge_elite',
                name: '突破中期',
                description: '修炼有成，突破到武者中期',
                objectives: [
                    { type: 'reach_stage', target: 4 }
                ],
                rewards: { exp: 180, spiritStones: 120 },
                storyTrigger: 'realm0_Q5',
                nextQuest: 5
            },
            {
                id: 'warrior_resource',
                name: '资源储备',
                description: '通关灵草园副本，收集修炼资源',
                objectives: [
                    { type: 'dungeon', dungeonId: 'herb_garden', difficulty: 'easy' }
                ],
                rewards: { exp: 210, spiritStones: 150 },
                storyTrigger: 'realm0_Q6',
                nextQuest: 6
            },
            {
                id: 'warrior_advance',
                name: '突破后期',
                description: '修为精进，突破到武者后期',
                objectives: [
                    { type: 'reach_stage', target: 7 }
                ],
                rewards: { exp: 240, spiritStones: 180, skillPoints: 1 },
                storyTrigger: 'realm0_Q7',
                nextQuest: 7
            },
            {
                id: 'warrior_hunt',
                name: '战斗历练',
                description: '在海滩地区战斗历练，击杀30只妖兽',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 30 }
                ],
                rewards: { exp: 260, spiritStones: 200 },
                storyTrigger: 'realm0_Q8',
                nextQuest: 8
            },
            {
                id: 'warrior_elite_hunter',
                name: '精英猎手',
                description: '击杀精英妖兽，证明自己的实力',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 5 }
                ],
                rewards: { exp: 280, spiritStones: 250 },
                storyTrigger: 'realm0_Q9',
                nextQuest: 9
            },
            {
                id: 'warrior_peak',
                name: '武者巅峰',
                description: '挑战山峰地图的BOSS冰霜巨人',
                objectives: [
                    { type: 'kill_boss', targetBoss: '冰霜巨人' }
                ],
                rewards: { exp: 300, spiritStones: 300, skillPoints: 2 },
                storyTrigger: 'realm0_Q10',
                isFinalQuest: true
            }
        ],

        // === 炼气境 (realm 1) ===
        1: [
            {
                id: 'qi_sect_mission',
                name: '门派任务',
                description: '通关玄铁矿副本，收集资源',
                objectives: [
                    { type: 'dungeon', dungeonId: 'iron_mine', difficulty: 'easy' }
                ],
                rewards: { exp: 150, spiritStones: 100 },
                storyTrigger: 'realm1_Q1',
                nextQuest: 1
            },
            {
                id: 'qi_plains_explore',
                name: '平原探索',
                description: '前往平原地图，探索新的区域',
                objectives: [
                    { type: 'visit_map', targetMap: 'xianxia-plains' }
                ],
                rewards: { exp: 180, spiritStones: 120 },
                storyTrigger: 'realm1_Q2',
                nextQuest: 2
            },
            {
                id: 'qi_cultivation',
                name: '修炼提升',
                description: '在平原修炼，提升到5级',
                objectives: [
                    { type: 'reach_level', target: 5 }
                ],
                rewards: { exp: 220, spiritStones: 160 },
                storyTrigger: 'realm1_Q3',
                nextQuest: 3
            },
            {
                id: 'qi_plains_battle',
                name: '平原战斗',
                description: '在平原地图击败15只妖兽',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 15 }
                ],
                rewards: { exp: 260, spiritStones: 200, skillPoints: 1 },
                storyTrigger: 'realm1_Q4',
                nextQuest: 4
            },
            {
                id: 'qi_secret_realm',
                name: '秘境挑战',
                description: '进入炼气境秘境，击败秘境守卫',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 3 }
                ],
                rewards: { exp: 300, spiritStones: 250 },
                storyTrigger: 'realm1_Q5',
                nextQuest: 5
            },
            {
                id: 'qi_crystal',
                name: '灵石猎人',
                description: '通关灵石矿脉副本，修炼炼气功法',
                objectives: [
                    { type: 'dungeon', dungeonId: 'spirit_stone_mine', difficulty: 'medium' }
                ],
                rewards: { exp: 350, spiritStones: 280 },
                storyTrigger: 'realm1_Q6',
                nextQuest: 6
            },
            {
                id: 'qi_compete',
                name: '同门切磋',
                description: '与弟子们切磋，击败精英怪物',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 5 }
                ],
                rewards: { exp: 400, spiritStones: 320, skillPoints: 2 },
                storyTrigger: 'realm1_Q7',
                nextQuest: 7
            },
            {
                id: 'qi_advance',
                name: '深入修炼',
                description: '深入修炼，达到当前阶段的巅峰',
                objectives: [
                    { type: 'reach_level', target: 10 }
                ],
                rewards: { exp: 450, spiritStones: 370 },
                storyTrigger: 'realm1_Q8',
                nextQuest: 8
            },
            {
                id: 'qi_hunt',
                name: '战斗提升',
                description: '在平原地区战斗提升，击杀30只妖兽',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 30 }
                ],
                rewards: { exp: 500, spiritStones: 410 },
                storyTrigger: 'realm1_Q9',
                nextQuest: 9
            },
            {
                id: 'qi_peak',
                name: '炼气巅峰',
                description: '挑战平原地图的BOSS草原之王',
                objectives: [
                    { type: 'kill_boss', targetBoss: '草原之王' }
                ],
                rewards: { exp: 550, spiritStones: 450, skillPoints: 2 },
                storyTrigger: 'realm1_Q10',
                isFinalQuest: true
            }
        ],

        // === 筑基境 (realm 2) ===
        2: [
            {
                id: 'foundation_establish',
                name: '开山立派',
                description: '通关灵草园副本，收集资源',
                objectives: [
                    { type: 'dungeon', dungeonId: 'herb_garden', difficulty: 'medium' }
                ],
                rewards: { exp: 250, spiritStones: 200 },
                storyTrigger: 'realm2_Q1',
                nextQuest: 1
            },
            {
                id: 'foundation_canyon',
                name: '峡谷探索',
                description: '前往峡谷地图，探索新的区域',
                objectives: [
                    { type: 'visit_map', targetMap: 'xianxia-canyon' }
                ],
                rewards: { exp: 300, spiritStones: 240 },
                storyTrigger: 'realm2_Q2',
                nextQuest: 2
            },
            {
                id: 'foundation_cultivate',
                name: '修炼突破',
                description: '在峡谷修炼，提升到5级',
                objectives: [
                    { type: 'reach_level', target: 5 }
                ],
                rewards: { exp: 350, spiritStones: 290 },
                storyTrigger: 'realm2_Q3',
                nextQuest: 3
            },
            {
                id: 'foundation_resource',
                name: '资源争夺',
                description: '通关玄铁矿副本，收集资源',
                objectives: [
                    { type: 'dungeon', dungeonId: 'iron_mine', difficulty: 'medium' }
                ],
                rewards: { exp: 400, spiritStones: 340, skillPoints: 1 },
                storyTrigger: 'realm2_Q4',
                nextQuest: 4
            },
            {
                id: 'foundation_battle',
                name: '峡谷战斗',
                description: '在峡谷地图击败20只妖兽',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 20 }
                ],
                rewards: { exp: 450, spiritStones: 390 },
                storyTrigger: 'realm2_Q5',
                nextQuest: 5
            },
            {
                id: 'foundation_challenge',
                name: '秘境挑战',
                description: '挑战峡谷秘境中的精英怪物',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 3 }
                ],
                rewards: { exp: 500, spiritStones: 430 },
                storyTrigger: 'realm2_Q6',
                nextQuest: 6
            },
            {
                id: 'foundation_elite',
                name: '精英猎手',
                description: '击杀精英妖兽，证明筑基实力',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 8 }
                ],
                rewards: { exp: 560, spiritStones: 480, skillPoints: 2 },
                storyTrigger: 'realm2_Q7',
                nextQuest: 7
            },
            {
                id: 'foundation_advance',
                name: '深入修炼',
                description: '深入修炼，达到当前阶段的巅峰',
                objectives: [
                    { type: 'reach_level', target: 10 }
                ],
                rewards: { exp: 620, spiritStones: 530 },
                storyTrigger: 'realm2_Q8',
                nextQuest: 8
            },
            {
                id: 'foundation_hunt',
                name: '战斗历练',
                description: '在峡谷和沙漠地区战斗历练，击杀40只妖兽',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 40 }
                ],
                rewards: { exp: 700, spiritStones: 610 },
                storyTrigger: 'realm2_Q9',
                nextQuest: 9
            },
            {
                id: 'foundation_peak',
                name: '筑基巅峰',
                description: '挑战沙漠地图的BOSS沙漠之王',
                objectives: [
                    { type: 'kill_boss', targetBoss: '沙漠之王' }
                ],
                rewards: { exp: 800, spiritStones: 700, skillPoints: 3 },
                storyTrigger: 'realm2_Q10',
                isFinalQuest: true
            }
        ],

        // === 金丹境 (realm 3) ===
        3: [
            {
                id: 'spiritStonesen_status',
                name: '门派地位',
                description: '在门派中获得更高地位，击杀妖兽立功',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 20 }
                ],
                rewards: { exp: 400, spiritStones: 300 },
                storyTrigger: 'realm3_Q1',
                nextQuest: 1
            },
            {
                id: 'core_lake',
                name: '湖泊探索',
                description: '前往碧湖，探索新的区域',
                objectives: [
                    { type: 'visit_map', targetMap: 'xianxia-lake' }
                ],
                rewards: { exp: 470, spiritStones: 360 },
                storyTrigger: 'realm3_Q2',
                nextQuest: 2
            },
            {
                id: 'core_forest',
                name: '森林寻宝',
                description: '前往松林深处，寻找狐仙祠堂',
                objectives: [
                    { type: 'visit_map', targetMap: 'xianxia-forest' }
                ],
                rewards: { exp: 540, spiritStones: 410 },
                storyTrigger: 'realm3_Q3',
                nextQuest: 3
            },
            {
                id: 'spiritStonesen_collect',
                name: '收集灵石',
                description: '通关灵石矿脉困难副本，修炼金丹功法',
                objectives: [
                    { type: 'dungeon', dungeonId: 'spirit_stone_mine', difficulty: 'hard' }
                ],
                rewards: { exp: 600, spiritStones: 460, skillPoints: 2 },
                storyTrigger: 'realm3_Q4',
                nextQuest: 4
            },
            {
                id: 'spiritStonesen_evil',
                name: '对抗邪修',
                description: '与邪恶修士战斗，保护正道',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 5 }
                ],
                rewards: { exp: 660, spiritStones: 510 },
                storyTrigger: 'realm3_Q5',
                nextQuest: 5
            },
            {
                id: 'spiritStonesen_battle',
                name: '深入战斗',
                description: '在湖泊和森林地区深入战斗',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 30 }
                ],
                rewards: { exp: 720, spiritStones: 560 },
                storyTrigger: 'realm3_Q6',
                nextQuest: 6
            },
            {
                id: 'spiritStonesen_elite',
                name: '精英挑战',
                description: '挑战强大的精英修士',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 10 }
                ],
                rewards: { exp: 780, spiritStones: 620, skillPoints: 2 },
                storyTrigger: 'realm3_Q7',
                nextQuest: 7
            },
            {
                id: 'spiritStonesen_advance',
                name: '修炼突破',
                description: '深入修炼，达到当前阶段的巅峰',
                objectives: [
                    { type: 'reach_level', target: 10 }
                ],
                rewards: { exp: 850, spiritStones: 700 },
                storyTrigger: 'realm3_Q8',
                nextQuest: 8
            },
            {
                id: 'spiritStonesen_boss',
                name: '秘境守卫',
                description: '击败秘境中的守卫BOSS',
                objectives: [
                    { type: 'kill', subType: 'boss', target: 2 }
                ],
                rewards: { exp: 950, spiritStones: 820 },
                storyTrigger: 'realm3_Q9',
                nextQuest: 9
            },
            {
                id: 'spiritStonesen_peak',
                name: '金丹巅峰',
                description: '挑战森林地图的BOSS森林守护者',
                objectives: [
                    { type: 'kill_boss', targetBoss: '森林守护者' }
                ],
                rewards: { exp: 1050, spiritStones: 950, skillPoints: 3 },
                storyTrigger: 'realm3_Q10',
                isFinalQuest: true
            }
        ],

        // === 元婴境 (realm 4) ===
        4: [
            {
                id: 'nascent_explore',
                name: '探索世界',
                description: '离开门派，探索地图东侧的洞穴',
                objectives: [
                    { type: 'visit_map', targetMap: 'xianxia-cave' }
                ],
                rewards: { exp: 600, spiritStones: 400 },
                storyTrigger: 'realm4_Q1',
                nextQuest: 1
            },
            {
                id: 'nascent_volcano',
                name: '火山探索',
                description: '前往火山地图，探索新的区域',
                objectives: [
                    { type: 'visit_map', targetMap: 'xianxia-volcano' }
                ],
                rewards: { exp: 680, spiritStones: 460 },
                storyTrigger: 'realm4_Q2',
                nextQuest: 2
            },
            {
                id: 'nascent_collect',
                name: '资源储备',
                description: '通关困难副本，为元婴突破做准备',
                objectives: [
                    { type: 'dungeon', dungeonId: 'herb_garden', difficulty: 'hard' }
                ],
                rewards: { exp: 750, spiritStones: 520 },
                storyTrigger: 'realm4_Q3',
                nextQuest: 3
            },
            {
                id: 'nascent_demon',
                name: '对抗大妖',
                description: '与强大的妖兽战斗，击败洞穴深处的钻地怪',
                objectives: [
                    { type: 'kill_boss', targetBoss: '钻地怪' }
                ],
                rewards: { exp: 830, spiritStones: 580, skillPoints: 2 },
                storyTrigger: 'realm4_Q4',
                nextQuest: 4
            },
            {
                id: 'nascent_battle',
                name: '战斗提升',
                description: '在各地图战斗提升实力',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 30 }
                ],
                rewards: { exp: 900, spiritStones: 650 },
                storyTrigger: 'realm4_Q5',
                nextQuest: 5
            },
            {
                id: 'nascent_elite',
                name: '精英猎手',
                description: '击杀大量精英怪物，证明元婴实力',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 12 }
                ],
                rewards: { exp: 970, spiritStones: 720 },
                storyTrigger: 'realm4_Q6',
                nextQuest: 6
            },
            {
                id: 'nascent_trial',
                name: '天道考验',
                description: '面对突破化神的天道考验',
                objectives: [
                    { type: 'kill', subType: 'boss', target: 3 }
                ],
                rewards: { exp: 1050, spiritStones: 800, skillPoints: 3 },
                storyTrigger: 'realm4_Q7',
                nextQuest: 7
            },
            {
                id: 'nascent_advance',
                name: '深入修炼',
                description: '深入修炼，达到当前阶段的巅峰',
                objectives: [
                    { type: 'reach_level', target: 10 }
                ],
                rewards: { exp: 1120, spiritStones: 880 },
                storyTrigger: 'realm4_Q8',
                nextQuest: 8
            },
            {
                id: 'nascent_hunt',
                name: '战斗历练',
                description: '在各地区战斗历练，击杀50只妖兽',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 50 }
                ],
                rewards: { exp: 1200, spiritStones: 1050 },
                storyTrigger: 'realm4_Q9',
                nextQuest: 9
            },
            {
                id: 'nascent_peak',
                name: '元婴巅峰',
                description: '挑战火山地图的BOSS火山领主',
                objectives: [
                    { type: 'kill_boss', targetBoss: '火山领主' }
                ],
                rewards: { exp: 1300, spiritStones: 1200, skillPoints: 3 },
                storyTrigger: 'realm4_Q10',
                isFinalQuest: true
            }
        ],

        // === 化神境 (realm 5) ===
        5: [
            {
                id: 'deity_truth',
                name: '世界真相',
                description: '发现永恒寒冬的真相，登上云端的仙境',
                objectives: [
                    { type: 'visit_map', targetMap: 'xianxia-heaven' }
                ],
                rewards: { exp: 800, spiritStones: 500 },
                storyTrigger: 'realm5_Q1',
                nextQuest: 1
            },
            {
                id: 'deity_collect',
                name: '探索收集',
                description: '通关玄铁矿困难副本，修炼化神功法',
                objectives: [
                    { type: 'dungeon', dungeonId: 'iron_mine', difficulty: 'hard' }
                ],
                rewards: { exp: 880, spiritStones: 570 },
                storyTrigger: 'realm5_Q2',
                nextQuest: 2
            },
            {
                id: 'deity_heaven',
                name: '对抗天道',
                description: '与控制世界的力量对抗，击败仙境的天将',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 3 }
                ],
                rewards: { exp: 960, spiritStones: 650 },
                storyTrigger: 'realm5_Q3',
                nextQuest: 3
            },
            {
                id: 'deity_challenge',
                name: '终极挑战',
                description: '面对最终的敌人，击败精英怪物',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 5 }
                ],
                rewards: { exp: 1050, spiritStones: 740, skillPoints: 2 },
                storyTrigger: 'realm5_Q4',
                nextQuest: 4
            },
            {
                id: 'deity_battle',
                name: '战斗提升',
                description: '在各地图战斗提升实力',
                objectives: [
                    { type: 'kill', subType: 'normal', target: 40 }
                ],
                rewards: { exp: 1120, spiritStones: 820 },
                storyTrigger: 'realm5_Q5',
                nextQuest: 5
            },
            {
                id: 'deity_boss',
                name: '深入战斗',
                description: '击败多个BOSS，积累战斗经验',
                objectives: [
                    { type: 'kill', subType: 'boss', target: 5 }
                ],
                rewards: { exp: 1200, spiritStones: 910 },
                storyTrigger: 'realm5_Q6',
                nextQuest: 6
            },
            {
                id: 'deity_advance',
                name: '修炼巅峰',
                description: '深入修炼，达到当前阶段的巅峰',
                objectives: [
                    { type: 'reach_level', target: 10 }
                ],
                rewards: { exp: 1280, spiritStones: 1010, skillPoints: 3 },
                storyTrigger: 'realm5_Q7',
                nextQuest: 7
            },
            {
                id: 'deity_lock',
                name: '突破枷锁',
                description: '打破世界的束缚，击败仙境的守护神兽',
                objectives: [
                    { type: 'kill', subType: 'boss', target: 3 }
                ],
                rewards: { exp: 1400, spiritStones: 1200 },
                storyTrigger: 'realm5_Q8',
                nextQuest: 8
            },
            {
                id: 'deity_elite',
                name: '精英挑战',
                description: '击败最强的精英怪物，证明化神实力',
                objectives: [
                    { type: 'kill', subType: 'elite', target: 8 }
                ],
                rewards: { exp: 1480, spiritStones: 1350 },
                storyTrigger: 'realm5_Q9',
                nextQuest: 9
            },
            {
                id: 'deity_ascending',
                name: '飞升',
                description: '成功飞升，击败元始天尊，成为真正的仙',
                objectives: [
                    { type: 'kill_boss', targetBoss: '元始天尊' }
                ],
                rewards: { exp: 1550, spiritStones: 1450, skillPoints: 4 },
                storyTrigger: 'realm5_Q10',
                isFinalQuest: true
            }
        ]
    },

    // ========== 资源副本配置 ==========
    resourceDungeons: {
        spirit_stone_mine: {
            id: 'spirit_stone_mine',
            name: '灵石矿脉',
            description: '深入矿脉采集灵石',
            icon: 'fa-gem',
            scene: 'mine',
            type: 'spirit_stones',
            difficulties: {
                easy: {
                    name: '简单',
                    enemies: 3,
                    reward: { spirit_stones: 1000, exp: 2000 },
                    first_clear_bonus: { spirit_stones: 500 },
                    level_req: 1,
                    levelCapTotal: 50
                },
                medium: {
                    name: '普通',
                    enemies: 5,
                    reward: { spirit_stones: 3000, exp: 5000 },
                    first_clear_bonus: { spirit_stones: 1500 },
                    level_req: 10,
                    levelCapTotal: 200
                },
                hard: {
                    name: '困难',
                    enemies: 7,
                    reward: { spirit_stones: 10000, exp: 15000 },
                    first_clear_bonus: { spirit_stones: 5000 },
                    level_req: 20
                }
            },
            enemy_types: ['矿石怪', '石巨人', '矿工幽灵'],
            boss_type: '精英石巨人'
        },
        herb_garden: {
            id: 'herb_garden',
            name: '灵草园',
            description: '采摘珍稀灵草',
            icon: 'fa-leaf',
            scene: 'garden',
            type: 'herbs',
            difficulties: {
                easy: {
                    name: '简单',
                    enemies: 3,
                    reward: { herbs: 30, exp: 2000 },
                    first_clear_bonus: { herbs: 15 },
                    level_req: 1,
                    levelCapTotal: 50
                },
                medium: {
                    name: '普通',
                    enemies: 5,
                    reward: { herbs: 100, exp: 5000 },
                    first_clear_bonus: { herbs: 50 },
                    level_req: 10,
                    levelCapTotal: 200
                },
                hard: {
                    name: '困难',
                    enemies: 7,
                    reward: { herbs: 300, exp: 15000 },
                    first_clear_bonus: { herbs: 150 },
                    level_req: 20
                }
            },
            enemy_types: ['藤蔓怪', '花仙子', '树精'],
            boss_type: '千年树妖'
        },
        iron_mine: {
            id: 'iron_mine',
            name: '玄铁矿',
            description: '开采玄铁矿石',
            icon: 'fa-gem',
            scene: 'iron_mine',
            type: 'iron',
            difficulties: {
                easy: {
                    name: '简单',
                    enemies: 3,
                    reward: { iron: 60, exp: 2000 },
                    first_clear_bonus: { iron: 30 },
                    level_req: 1,
                    levelCapTotal: 50
                },
                medium: {
                    name: '普通',
                    enemies: 5,
                    reward: { iron: 200, exp: 5000 },
                    first_clear_bonus: { iron: 100 },
                    level_req: 10,
                    levelCapTotal: 200
                },
                hard: {
                    name: '困难',
                    enemies: 7,
                    reward: { iron: 600, exp: 15000 },
                    first_clear_bonus: { iron: 300 },
                    level_req: 20
                }
            },
            enemy_types: ['铁甲兽', '矿石魔', '熔岩怪'],
            boss_type: '熔岩巨人'
        },
        // ========== 经验副本 ==========
        exp_dungeon: {
            id: 'exp_dungeon',
            name: '悟道秘境',
            description: '在此秘境中战斗可获得大量修炼经验',
            icon: 'fa-brain',
            scene: 'immortal_peak',
            type: 'exp',
            difficulties: {
                easy: {
                    name: '简单',
                    enemies: 3,
                    reward: { exp: 8000 },
                    first_clear_bonus: { exp: 4000, skillPoints: 1 },
                    level_req: 1,
                    levelCapTotal: 50
                },
                medium: {
                    name: '普通',
                    enemies: 5,
                    reward: { exp: 25000 },
                    first_clear_bonus: { exp: 12500, skillPoints: 2 },
                    level_req: 15,
                    levelCapTotal: 200
                },
                hard: {
                    name: '困难',
                    enemies: 7,
                    reward: { exp: 60000 },
                    first_clear_bonus: { exp: 30000, skillPoints: 3 },
                    level_req: 30
                }
            },
            enemy_types: ['心魔', '幻影', '道障', '迷惘之灵'],
            boss_type: '心魔化身'
        }
    },

    // ========== 主线剧情场景配置 ==========
    // 剧情数据已迁移到 story-data.js，游戏运行时会自动合并到此处
    storyScenes: {
        scenes: {}
    }
};

// 装备分境界变体图（方案 B，2026-12-23）：8 槽位 × 6 境界 = 48 张。
// 用户：「装备图片只有一套，不同境界之间没有任何进阶感」——角色按境界换立绘（male-1..5）、灵宠按阶段换图（pet-{id}-{1..3}），
// 装备却从武者白剑到化神彩剑全用同一张，进阶感断裂。境界维度的进阶感走真实美术、品质维度继续用程序化描边/底光（§2.6 的分工不变）。
// 路径从 equipmentSlotConfig[type].image 派生（equip-{type}-cut.webp → equip-{type}-{境界序号}-cut.webp），
// 境界序号 1 起：武者=1 … 化神=6（和灵宠形态序号同款约定），零手抄零笔误。
// 渐进可用：图可以分批出，没出全时 404 → 调用方 onerror 回退 config.image 单图（equipment.js::getSlotImage 的解析顺序）。
// 出图提示词见 docs/art.md §4.12；出一张跑 python scripts/art/build_assets.py equip-<type>-<n>（build_assets.py 需先把
// equip- 前缀的正则放开两位数字后缀，见 §2.9）。
(function deriveEquipRealmImages() {
    const slots = gameMetadata.equipmentSlotConfig || {};
    for (const type of Object.keys(slots)) {
        const base = slots[type].image || '';
        const m = base.match(/^(.*\/equip-[\w-]+)-cut\.webp$/);
        if (!m) continue;   // 单图不符合约定 → 不派生，getSlotImage 自动只用单图
        const stem = m[1];
        // 武者境（序号 1）复用现有单图 equip-{type}-cut.webp（它本来就是按入门装规格画的）——不派生 -1- 文件，少出 8 张；
        // 炼气~化神（2..6）派生 equip-{type}-{n}-cut.webp，出一张接一张（404 时 getSlotImage 回退单图）
        slots[type].imagesByRealm = [base, `${stem}-2-cut.webp`, `${stem}-3-cut.webp`, `${stem}-4-cut.webp`, `${stem}-5-cut.webp`, `${stem}-6-cut.webp`];
    }
})();

export default gameMetadata;