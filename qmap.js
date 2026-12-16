// qmap.js — 2D Q 版地图渲染层（PixiJS）
// 替换原 Babylon 地图渲染方法；逻辑层零改动。
//
// 设计要点：
//   1. 保持 this.mapScene 的字段形状：player.position.{x,y,z}（带 clone/add/copyFrom）、engine.dispose 等
//   2. 坐标系沿用 3D 语义：x 横向、z 纵深、y 高度；渲染层把 (x, z) 映射到卷轴像素
//   3. Pixi Application 是页面级单例；initMap3DScene 只重建 mapLayer
//   4. 10 张地图的 Q 版资源在 MAP_ART 登记；未登记的地图用 MAP_ART_FALLBACK 兜底 + console.warn
//   5. 战斗场景由 battle2d*.js（同样是 PixiJS）负责；两边的资源表（MAP_ART / ENEMY_ART）通过
//      window.__qmapMapArt / window.__qmapEnemyArt 共享，不在两处维护
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined') return;

    const P = EndlessCultivationGame.prototype;

    // 血条方法被 2D 战斗场景（battle2d.js）共用：地图场景走 qmap 版本，战斗场景委托回 battle2d 实现。
    // 脚本顺序：battle2d*.js 在 qmap.js 之前加载，这里直接捕获它们的实现。
    const BATTLE_IMPL = {};
    ['createHealthBar', 'createHealthBars', 'updateHealthBars'].forEach(name => {
        BATTLE_IMPL[name] = P[name];
    });

    // 供 battle2d.js 复用的资源表（同一份真相源，不在两处维护）
    window.__qmapMapArt = null;    // 文件末尾赋值
    window.__qmapEnemyArt = null;

    // ==================== 资源表 ====================

    // 按 mapBackgrounds[i].type 索引；未配置的地图走第一张（雪景）的资源 + console.warn
    const SEAM_OVERLAP = 240;   // 相邻段重叠像素（交叉淡化 + 雾带遮盖）
    // 每张地图：segments 三段 2048×1152；walk 可行走带（相对段高）；heroH 角色高度（相对段高）；
    // seam.color 接缝雾带颜色（取该地图远景主色）；seam.fog 雾量倍率（碗状构图/边缘明暗跳变大的地图调高）；
    // minimap 小地图长条的三段主题色（取该段地面平均色压暗到 78%，保证白点/红点有对比）
    // fx BOSS 周身飘浮粒子的主题（kind 决定运动方式：snow 飘落 / ember 升腾 / bubble 上升 / spark 闪烁 / leaf 飘落打转 / sand 横飞）
    const MAP_ART = {
        'xianxia-mountain': {
            // 寒雪山脉：出生点（石桥）→ 中段（石板路+瀑布）→ BOSS 区（山门）
            segments: ['Images/qstyle/map-snow-1.webp', 'Images/qstyle/map-snow-2.webp', 'Images/qstyle/map-snow-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },   // 上界对齐雪地边缘，远处怪不飘在山腰
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xffffff },          // 雪雾
            minimap: ['#b4b5b1', '#acafac', '#b6b7b3'],
            fx: { kind: 'snow',   colors: [0xffffff, 0xe3f2fd], size: [2.5, 4.5] }   // 雪花
        },
        'xianxia-forest': {
            // 森林：出生点（小桥+灯笼）→ 中段（石碑+大树）→ BOSS 区（树根拱门）
            segments: ['Images/qstyle/map-forest-1.webp', 'Images/qstyle/map-forest-2.webp', 'Images/qstyle/map-forest-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xd8f0e8 },          // 林间青白雾
            minimap: ['#5c8845', '#48683d', '#4e7740'],
            fx: { kind: 'leaf',   colors: [0xa5d6a7, 0xfff59d, 0xffcc80], size: [3, 5] }   // 萤光/花瓣
        },
        'xianxia-lake': {
            // 湖泊：出生点（石桥+小船）→ 中段（九曲桥+水榭）→ BOSS 区（湖心拱门）。晚霞色调
            segments: ['Images/qstyle/map-lake-1.webp', 'Images/qstyle/map-lake-2.webp', 'Images/qstyle/map-lake-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xfde8e0 },          // 水面粉霞雾
            minimap: ['#638256', '#458361', '#4a8061'],
            fx: { kind: 'bubble', colors: [0xb3e5fc, 0xe1f5fe], size: [2, 4] }   // 水泡
        },
        'xianxia-desert': {
            // 沙漠：出生点（水井+棕榈）→ 中段（石柱+狮身像）→ BOSS 区（神殿）
            segments: ['Images/qstyle/map-desert-1.webp', 'Images/qstyle/map-desert-2.webp', 'Images/qstyle/map-desert-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xf2d9a8 },          // 沙尘
            minimap: ['#bc9346', '#b88e44', '#bc974c'],
            fx: { kind: 'sand',   colors: [0xffe082, 0xffd54f], size: [2, 3.5] }   // 沙尘
        },
        'xianxia-cave': {
            // 洞穴：出生点（洞口+篝火）→ 中段（水晶+水潭）→ BOSS 区（魔像祭坛）。碗状构图，接缝两侧岩壁弧线要靠浓雾遮
            segments: ['Images/qstyle/map-cave-1.webp', 'Images/qstyle/map-cave-2.webp', 'Images/qstyle/map-cave-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0x6a5a9e, fog: 1.5 }, // 暗紫洞雾，加浓
            minimap: ['#263a4e', '#2b3e4c', '#233845'],
            fx: { kind: 'spark',  colors: [0xce93d8, 0xb39ddb, 0x80deea], size: [2, 4] }   // 晶尘
        },
        'xianxia-heaven': {
            // 仙境：出生点（云桥+仙树）→ 中段（莲花台+仙殿）→ BOSS 区（天门）。地面云海几乎纯白
            segments: ['Images/qstyle/map-heaven-1.webp', 'Images/qstyle/map-heaven-2.webp', 'Images/qstyle/map-heaven-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xfff4dc },          // 金白云霞
            minimap: ['#bbbcb8', '#bebcb5', '#babbb7'],
            fx: { kind: 'spark',  colors: [0xfff59d, 0xffffff, 0xffe082], size: [2.5, 4.5] }   // 仙光
        },
        'xianxia-volcano': {
            // 火山：出生点（熔岩窟+石像）→ 中段（熔岩河+水晶）→ BOSS 区（魔像熔殿）。第 1 段岩浆台面到 y≈0.62，可行走带下移
            segments: ['Images/qstyle/map-volcano-1.webp', 'Images/qstyle/map-volcano-2.webp', 'Images/qstyle/map-volcano-3.webp'],
            walk: { yMin: 0.63, yMax: 0.97 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0x9a6a5a, fog: 1.5 }, // 暗红褐烟尘，加浓（浅粉在深橙红画面里太突兀）
            minimap: ['#453737', '#444441', '#463832'],
            fx: { kind: 'ember',  colors: [0xff7043, 0xffab40, 0xffe082], size: [2.5, 4.5] }   // 火星
        },
        'xianxia-beach': {
            // 海滩：出生点（小船+棕榈）→ 中段（码头+灯笼）→ BOSS 区（珊瑚拱门）
            segments: ['Images/qstyle/map-beach-1.webp', 'Images/qstyle/map-beach-2.webp', 'Images/qstyle/map-beach-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xeaf6ff },          // 海面蓝白雾
            minimap: ['#c3b89c', '#c1b699', '#c0b492'],
            fx: { kind: 'bubble', colors: [0xb3e5fc, 0xffffff, 0x80deea], size: [2, 4] }   // 水泡/浪花
        },
        'xianxia-plains': {
            // 平原：出生点（帐篷+花车）→ 中段（图腾柱）→ BOSS 区（兽骨图腾）。段边缘明暗跳变大（亮雾↔深树），雾加浓
            segments: ['Images/qstyle/map-plains-1.webp', 'Images/qstyle/map-plains-2.webp', 'Images/qstyle/map-plains-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xe4f4dc, fog: 1.3 }, // 绿白晨雾
            minimap: ['#698524', '#758638', '#65782a'],
            fx: { kind: 'leaf',   colors: [0xfff59d, 0xffcc80, 0xc5e1a5], size: [3, 5] }   // 花瓣/草屑
        },
        'xianxia-canyon': {
            // 峡谷：出生点（吊桥）→ 中段（蘑菇石+石门）→ BOSS 区（巨鹰神殿）。碗状构图，雾加浓
            segments: ['Images/qstyle/map-canyon-1.webp', 'Images/qstyle/map-canyon-2.webp', 'Images/qstyle/map-canyon-3.webp'],
            walk: { yMin: 0.58, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            seam: { color: 0xe8c4a8, fog: 1.5 }, // 红褐沙雾，加浓
            minimap: ['#6a311f', '#793723', '#753524'],
            fx: { kind: 'sand',   colors: [0xffcc80, 0xffab91, 0xe6ee9c], size: [2.5, 4] }   // 沙尘/红叶屑
        }
    };
    const MAP_ART_FALLBACK = 'xianxia-mountain';   // 未登记的地图复用它（并 console.warn）

    // 角色立绘：男女各 5 组，按大境界分档（16 个大境界 → 5 个形象）
    //   1: 练气/筑基 (0-1)  2: 金丹/元婴 (2-3)  3: 化神/炼虚 (4-5)  4: 合体/大乘 (6-7)  5: 渡劫及以上 (8+)
    const HERO_ART = {
        male: [1, 2, 3, 4, 5].map(i => `Images/qstyle/male-${i}-cut.webp`),
        female: [1, 2, 3, 4, 5].map(i => `Images/qstyle/female-${i}-cut.webp`)
    };
    const HERO_TIERS = [2, 4, 6, 8];   // 每档的上界（不含）：realm < 2 → 组1，< 4 → 组2 ...
    // 性别存在 this._user.gender（'男'/'女'），境界存在 persistentState.player.realm.currentRealm
    function heroGender(game) {
        const g = game && game._user && game._user.gender;
        return (g === '女' || g === 'female') ? 'female' : 'male';
    }
    function heroArtFor(game) {
        const realm = (game && game.persistentState.player && game.persistentState.player.realm && game.persistentState.player.realm.currentRealm) || 0;
        let tier = 0;
        while (tier < HERO_TIERS.length && realm >= HERO_TIERS[tier]) tier++;
        return HERO_ART[heroGender(game)][tier];
    }
    // 按 enemyTypes[].id 索引；缺失则显示几何占位。文件名 = docs/ai-art-prompts.md 里的 enemy-{拼音}（由 scripts/art/gen_enemy_art.py 生成，勿手改）
    const ENEMY_ART = {
        snow_wolf: 'Images/qstyle/enemy-xuelang-cut.webp',
        ice_bear: 'Images/qstyle/enemy-bingxiong-cut.webp',
        mountain_demon: 'Images/qstyle/enemy-shanyao-cut.webp',
        rock_monster: 'Images/qstyle/enemy-yanguai-cut.webp',
        divine_eagle: 'Images/qstyle/enemy-shendiao-cut.webp',
        stone_spirit: 'Images/qstyle/enemy-shijing-cut.webp',
        mountain_goblin: 'Images/qstyle/enemy-shanxiao-cut.webp',
        mountain_spirit: 'Images/qstyle/enemy-shanjing-cut.webp',
        frost_giant: 'Images/qstyle/enemy-juren-cut.webp',
        qilin: 'Images/qstyle/enemy-qilin-cut.webp',
        fish_spirit: 'Images/qstyle/enemy-yujing-cut.webp',
        crab_soldier: 'Images/qstyle/enemy-xiejiang-cut.webp',
        shrimp_soldier: 'Images/qstyle/enemy-xiabing-cut.webp',
        merfolk: 'Images/qstyle/enemy-jiaoren-cut.webp',
        shell_spirit: 'Images/qstyle/enemy-beikejing-cut.webp',
        seahorse_spirit: 'Images/qstyle/enemy-haimajing-cut.webp',
        sea_demon: 'Images/qstyle/enemy-haiyao-cut.webp',
        sea_monster: 'Images/qstyle/enemy-haiguai-cut.webp',
        dragon_king: 'Images/qstyle/enemy-longwang-cut.webp',
        plains_wolf: 'Images/qstyle/enemy-caoyuanlang-cut.webp',
        wild_ox_spirit: 'Images/qstyle/enemy-yeniujing-cut.webp',
        eagle_demon: 'Images/qstyle/enemy-yingyao-cut.webp',
        plains_behemoth: 'Images/qstyle/enemy-caoyuanjushou-cut.webp',
        plains_lion: 'Images/qstyle/enemy-caoyuanshi-cut.webp',
        ranger: 'Images/qstyle/enemy-youxia-cut.webp',
        wind_wolf: 'Images/qstyle/enemy-fenglang-cut.webp',
        spotted_leopard: 'Images/qstyle/enemy-huabao-cut.webp',
        plains_king: 'Images/qstyle/enemy-caoyuanzhiwang-cut.webp',
        canyon_eagle: 'Images/qstyle/enemy-xiagujuying-cut.webp',
        stone_giant: 'Images/qstyle/enemy-shijuren-cut.webp',
        wind_spirit: 'Images/qstyle/enemy-fengling-cut.webp',
        crack_stone_beast: 'Images/qstyle/enemy-lieshishou-cut.webp',
        canyon_lizard: 'Images/qstyle/enemy-xiaguluxi-cut.webp',
        eagle_king: 'Images/qstyle/enemy-yingwang-cut.webp',
        vulture: 'Images/qstyle/enemy-tujiu-cut.webp',
        rock_snake: 'Images/qstyle/enemy-yanshe-cut.webp',
        canyon_lord: 'Images/qstyle/enemy-xiagulingzhu-cut.webp',
        sand_demon: 'Images/qstyle/enemy-shayao-cut.webp',
        scorpion_spirit: 'Images/qstyle/enemy-xiejing-cut.webp',
        snake_monster: 'Images/qstyle/enemy-sheguai-cut.webp',
        desert_lizard: 'Images/qstyle/enemy-shamoluxi-cut.webp',
        sand_worm: 'Images/qstyle/enemy-shachong-cut.webp',
        sandstorm_demon: 'Images/qstyle/enemy-shabaomo-cut.webp',
        earth_demon: 'Images/qstyle/enemy-tuyao-cut.webp',
        cactus_spirit: 'Images/qstyle/enemy-xianrenzhangjing-cut.webp',
        desert_king: 'Images/qstyle/enemy-shamozhiwang-cut.webp',
        water_monster: 'Images/qstyle/enemy-shuiguai-cut.webp',
        jiao_snake: 'Images/qstyle/enemy-jiaoshe-cut.webp',
        turtle_demon: 'Images/qstyle/enemy-guiyao-cut.webp',
        carp_spirit: 'Images/qstyle/enemy-liyujing-cut.webp',
        water_fairy: 'Images/qstyle/enemy-shuixian-cut.webp',
        freshwater_merfolk: 'Images/qstyle/enemy-danshuijiaoren-cut.webp',
        lake_demon: 'Images/qstyle/enemy-huyao-cut.webp',
        lake_monster: 'Images/qstyle/enemy-huguai-cut.webp',
        jade_lake_king: 'Images/qstyle/enemy-bihulongwang-cut.webp',
        tree_spirit: 'Images/qstyle/enemy-shujing-cut.webp',
        flower_demon: 'Images/qstyle/enemy-huayao-cut.webp',
        fox_fairy: 'Images/qstyle/enemy-huxian-cut.webp',
        deer_spirit: 'Images/qstyle/enemy-luling-cut.webp',
        wood_monster: 'Images/qstyle/enemy-muguai-cut.webp',
        vine_monster: 'Images/qstyle/enemy-tengmanguai-cut.webp',
        forest_spider: 'Images/qstyle/enemy-senlinzhizhu-cut.webp',
        hundred_flower_fairy: 'Images/qstyle/enemy-baihuaxianzi-cut.webp',
        fox_demon_king: 'Images/qstyle/enemy-yaohuwang-cut.webp',
        forest_guardian: 'Images/qstyle/enemy-senlinshouhu-cut.webp',
        fire_spirit: 'Images/qstyle/enemy-huoling-cut.webp',
        lava_slime: 'Images/qstyle/enemy-rongyanshilaimu-cut.webp',
        flame_spirit: 'Images/qstyle/enemy-huoyanjing-cut.webp',
        lava_behemoth: 'Images/qstyle/enemy-rongyanjushou-cut.webp',
        fire_phoenix: 'Images/qstyle/enemy-huofenghuang-cut.webp',
        plume_phoenix: 'Images/qstyle/enemy-caiyuhuang-cut.webp',
        volcano_lord: 'Images/qstyle/enemy-huoshanlingzhu-cut.webp',
        cave_bat: 'Images/qstyle/enemy-dongxuebianfu-cut.webp',
        spider_spirit: 'Images/qstyle/enemy-zhizhujing-cut.webp',
        earthworm_monster: 'Images/qstyle/enemy-qiuyinguai-cut.webp',
        cave_ghost: 'Images/qstyle/enemy-dongxueyouling-cut.webp',
        mud_monster: 'Images/qstyle/enemy-nijiangguai-cut.webp',
        stalactite_monster: 'Images/qstyle/enemy-zhongruguai-cut.webp',
        fluorite_spirit: 'Images/qstyle/enemy-yingshijing-cut.webp',
        shadow_imp: 'Images/qstyle/enemy-yingmozai-cut.webp',
        burrower: 'Images/qstyle/enemy-zuandiguai-cut.webp',
        heavenly_maiden: 'Images/qstyle/enemy-tiannv-cut.webp',
        crane: 'Images/qstyle/enemy-xianhe-cut.webp',
        cloud_beast: 'Images/qstyle/enemy-yunshou-cut.webp',
        thunder_beast: 'Images/qstyle/enemy-leishou-cut.webp',
        wind_god: 'Images/qstyle/enemy-fengshen-cut.webp',
        heavenly_general: 'Images/qstyle/enemy-tianjiang-cut.webp',
        immortal: 'Images/qstyle/enemy-xianren-cut.webp',
        yuanshi_tianzun: 'Images/qstyle/enemy-yuanshitianzun-cut.webp'
    };

    // 立绘原图朝向（L = 脸朝左，R = 脸朝右，F = 正面 / 对称 / 看不出明显朝向）。
    // AI 生成的立绘朝向不统一，渲染时按"想让它朝哪边"查这张表决定要不要镜像：见 artScaleX()。
    // 缺省（表里没有）按 'R' 处理 —— 与加表之前的行为一致。
    const ART_FACING = {
        // 敌人（89 张）
        'enemy-baihuaxianzi-cut.webp': 'F', 'enemy-beikejing-cut.webp': 'F', 'enemy-bihulongwang-cut.webp': 'L', 'enemy-bingxiong-cut.webp': 'L',
        'enemy-caiyuhuang-cut.webp': 'F', 'enemy-caoyuanjushou-cut.webp': 'L', 'enemy-caoyuanlang-cut.webp': 'L', 'enemy-caoyuanshi-cut.webp': 'L',
        'enemy-caoyuanzhiwang-cut.webp': 'L', 'enemy-danshuijiaoren-cut.webp': 'L', 'enemy-dongxuebianfu-cut.webp': 'F', 'enemy-dongxueyouling-cut.webp': 'F',
        'enemy-fenglang-cut.webp': 'L', 'enemy-fengling-cut.webp': 'R', 'enemy-fengshen-cut.webp': 'F', 'enemy-guiyao-cut.webp': 'L',
        'enemy-haiguai-cut.webp': 'L', 'enemy-haimajing-cut.webp': 'L', 'enemy-haiyao-cut.webp': 'L', 'enemy-huabao-cut.webp': 'L',
        'enemy-huayao-cut.webp': 'F', 'enemy-huguai-cut.webp': 'L', 'enemy-huofenghuang-cut.webp': 'R', 'enemy-huoling-cut.webp': 'F',
        'enemy-huoshanlingzhu-cut.webp': 'L', 'enemy-huoyanjing-cut.webp': 'L', 'enemy-huxian-cut.webp': 'F', 'enemy-huyao-cut.webp': 'F',
        'enemy-jiaoren-cut.webp': 'L', 'enemy-jiaoshe-cut.webp': 'L', 'enemy-juren-cut.webp': 'F', 'enemy-leishou-cut.webp': 'L',
        'enemy-lieshishou-cut.webp': 'L', 'enemy-liyujing-cut.webp': 'L', 'enemy-longwang-cut.webp': 'F', 'enemy-luling-cut.webp': 'L',
        'enemy-muguai-cut.webp': 'L', 'enemy-nijiangguai-cut.webp': 'L', 'enemy-qilin-cut.webp': 'L', 'enemy-qiuyinguai-cut.webp': 'F',
        'enemy-rongyanjushou-cut.webp': 'L', 'enemy-rongyanshilaimu-cut.webp': 'F', 'enemy-senlinshouhu-cut.webp': 'L', 'enemy-senlinzhizhu-cut.webp': 'F',
        'enemy-shabaomo-cut.webp': 'F', 'enemy-shachong-cut.webp': 'L', 'enemy-shamoluxi-cut.webp': 'L', 'enemy-shamozhiwang-cut.webp': 'F',
        'enemy-shanjing-cut.webp': 'F', 'enemy-shanxiao-cut.webp': 'R', 'enemy-shanyao-cut.webp': 'L', 'enemy-shayao-cut.webp': 'F',
        'enemy-sheguai-cut.webp': 'L', 'enemy-shendiao-cut.webp': 'R', 'enemy-shijing-cut.webp': 'F', 'enemy-shijuren-cut.webp': 'F',
        'enemy-shuiguai-cut.webp': 'F', 'enemy-shuixian-cut.webp': 'L', 'enemy-shujing-cut.webp': 'F', 'enemy-tengmanguai-cut.webp': 'L',
        'enemy-tianjiang-cut.webp': 'F', 'enemy-tiannv-cut.webp': 'F', 'enemy-tujiu-cut.webp': 'L', 'enemy-tuyao-cut.webp': 'F',
        'enemy-xiabing-cut.webp': 'F', 'enemy-xiagujuying-cut.webp': 'L', 'enemy-xiagulingzhu-cut.webp': 'L', 'enemy-xiaguluxi-cut.webp': 'L',
        'enemy-xianhe-cut.webp': 'L', 'enemy-xianren-cut.webp': 'F', 'enemy-xianrenzhangjing-cut.webp': 'L', 'enemy-xiejiang-cut.webp': 'F',
        'enemy-xiejing-cut.webp': 'L', 'enemy-xuelang-cut.webp': 'L', 'enemy-yanguai-cut.webp': 'F', 'enemy-yanshe-cut.webp': 'L',
        'enemy-yaohuwang-cut.webp': 'L', 'enemy-yeniujing-cut.webp': 'F', 'enemy-yingmozai-cut.webp': 'F', 'enemy-yingshijing-cut.webp': 'F',
        'enemy-yingwang-cut.webp': 'L', 'enemy-yingyao-cut.webp': 'L', 'enemy-youxia-cut.webp': 'R', 'enemy-yuanshitianzun-cut.webp': 'F',
        'enemy-yujing-cut.webp': 'L', 'enemy-yunshou-cut.webp': 'F', 'enemy-zhizhujing-cut.webp': 'F', 'enemy-zhongruguai-cut.webp': 'F',
        'enemy-zuandiguai-cut.webp': 'L',
        // 灵宠（15 张，3 进化形态 × 5）
        'pet-fire_crow-1-cut.webp': 'R', 'pet-fire_crow-2-cut.webp': 'L', 'pet-fire_crow-3-cut.webp': 'L',
        'pet-ice_butterfly-1-cut.webp': 'F', 'pet-ice_butterfly-2-cut.webp': 'R', 'pet-ice_butterfly-3-cut.webp': 'R',
        'pet-mystic_turtle-1-cut.webp': 'R', 'pet-mystic_turtle-2-cut.webp': 'R', 'pet-mystic_turtle-3-cut.webp': 'L',
        'pet-spirit_fox-1-cut.webp': 'L', 'pet-spirit_fox-2-cut.webp': 'L', 'pet-spirit_fox-3-cut.webp': 'F',
        'pet-thunder_eagle-1-cut.webp': 'R', 'pet-thunder_eagle-2-cut.webp': 'L', 'pet-thunder_eagle-3-cut.webp': 'L',
        // 玩家（10 张，男 5 档 + 女 5 档；女号基本正面）
        'male-1-cut.webp': 'R', 'male-2-cut.webp': 'R', 'male-3-cut.webp': 'L', 'male-4-cut.webp': 'L', 'male-5-cut.webp': 'L',
        'female-1-cut.webp': 'F', 'female-2-cut.webp': 'F', 'female-3-cut.webp': 'F', 'female-4-cut.webp': 'F', 'female-5-cut.webp': 'F'
    };

    // 想让立绘"脸朝 dir"（+1 右 / -1 左）时，scale.x 的符号：原图朝向与目标一致 → +1，相反 → -1（镜像），正面 → 不镜像
    function artFacing(url) { return (ART_FACING && ART_FACING[url.replace(/^.*\//, '')]) || 'R'; }
    function artScaleX(url, dir) {
        const f = artFacing(url);
        return (f === 'F' || dir === undefined) ? 1 : (f === 'R' ? dir : -dir);
    }

    // ==================== PixiJS 单例 ====================

    let pixiApp = null;
    let pixiReady = null;
    let mapLayer = null;
    const texCache = {};

    function ensurePixi() {
        if (pixiReady) return pixiReady;
        pixiReady = new Promise((resolve, reject) => {
            const canvas = document.getElementById('map-canvas');
            if (!canvas) { reject(new Error('#map-canvas 不存在')); return; }
            pixiApp = new PIXI.Application();
            window.__qmapApp = pixiApp;   // 调试/测试钩子
            pixiApp.init({ canvas, resizeTo: canvas.parentElement || window, background: '#0b1a14', antialias: true })
                .then(() => resolve(pixiApp)).catch(reject);
        });
        return pixiReady;
    }

    function loadTex(url) {
        if (!texCache[url]) texCache[url] = PIXI.Assets.load(url).catch(() => null);
        return texCache[url];
    }

    // ==================== 接缝处理 ====================

    // 段的 alpha 蒙版纹理：左/右边缘 SEAM_OVERLAP 宽度内线性淡化。
    // 必须用带 alpha 通道的 Sprite 当 mask（Graphics 作 mask 走 stencil，alpha 会被忽略 → 没有渐变）
    const fadeMaskCache = {};
    function getFadeMaskTexture(w, h, fadeIn, fadeOut) {
        const key = `${w}x${h}:${fadeIn ? 1 : 0}${fadeOut ? 1 : 0}`;
        if (fadeMaskCache[key]) return fadeMaskCache[key];
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        const grad = (x0, x1, a0, a1) => {
            const g = ctx.createLinearGradient(x0, 0, x1, 0);
            g.addColorStop(0, `rgba(0,0,0,${a0})`);   // 用 destination-out 擦除：黑色 α=1 处完全擦掉
            g.addColorStop(1, `rgba(0,0,0,${a1})`);
            ctx.fillStyle = g;
        };
        ctx.globalCompositeOperation = 'destination-out';
        if (fadeIn) { grad(0, SEAM_OVERLAP, 1, 0); ctx.fillRect(0, 0, SEAM_OVERLAP, h); }
        if (fadeOut) { grad(w - SEAM_OVERLAP, w, 0, 1); ctx.fillRect(w - SEAM_OVERLAP, 0, SEAM_OVERLAP, h); }
        ctx.globalCompositeOperation = 'source-over';
        const tex = PIXI.Texture.from(cv);
        fadeMaskCache[key] = tex;
        return tex;
    }

    // 雾纹理：程序生成（椭圆径向渐变 × 多层噪声），边缘全透明，中间有流动感
    let fogTexCache = null;
    function getFogTexture() {
        if (fogTexCache) return fogTexCache;
        const W = 512, H = 256;
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const ctx = cv.getContext('2d');
        // 多层椭圆雾团：随机位置/大小，中心白、边缘透明；叠加后形成不均匀的雾
        let seed = 7;
        const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
        for (let i = 0; i < 36; i++) {
            const cx = W * (0.2 + rnd() * 0.6), cy = H * (0.2 + rnd() * 0.6);
            const rx = W * (0.12 + rnd() * 0.18), ry = H * (0.18 + rnd() * 0.3);
            const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
            grad.addColorStop(0, `rgba(255,255,255,${0.3 + rnd() * 0.2})`);
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.save(); ctx.translate(cx, cy); ctx.scale(1, ry / Math.max(rx, ry)); ctx.translate(-cx, -cy);
            ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H); ctx.restore();
        }
        // 整体左右边缘再压一次渐变，保证接缝雾带两端完全透明
        const edge = ctx.createLinearGradient(0, 0, W, 0);
        edge.addColorStop(0, 'rgba(0,0,0,1)'); edge.addColorStop(0.2, 'rgba(0,0,0,0)');
        edge.addColorStop(0.8, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = edge; ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
        fogTexCache = PIXI.Texture.from(cv);
        return fogTexCache;
    }

    // ==================== 坐标映射 ====================

    function makeMapper(boundary, segW, segH, segCount, art) {
        // 段间重叠 SEAM_OVERLAP，所以总宽比 segW*segCount 少 (segCount-1)*SEAM_OVERLAP
        const totalW = segW * segCount - SEAM_OVERLAP * (segCount - 1);
        const pxPerUnit = totalW / (boundary * 2);
        const walkMin = segH * art.walk.yMin, walkMax = segH * art.walk.yMax;
        return {
            totalW, segW, segH, pxPerUnit, walkMin, walkMax,
            toPx(x, z) {
                return { x: (x + boundary) * pxPerUnit, y: walkMin + (z + boundary) / (boundary * 2) * (walkMax - walkMin) };
            },
            heroHeight(z) {
                const t = (z + boundary) / (boundary * 2);
                return segH * (art.heroH.far + (art.heroH.near - art.heroH.far) * t);
            }
        };
    }

    // ==================== 兼容壳 ====================

    // 兼容 BABYLON.Vector3：逻辑层用 clone / add / copyFrom / 直接读写 x/y/z
    function Vec3(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; }
    Vec3.prototype.clone = function () { return new Vec3(this.x, this.y, this.z); };
    Vec3.prototype.add = function (v) { return new Vec3(this.x + v.x, this.y + v.y, this.z + v.z); };
    Vec3.prototype.copyFrom = function (v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; };
    Vec3.prototype.set = function (x, y, z) { this.x = x; this.y = y; this.z = z; return this; };
    Vec3.Distance = function (a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); };

    // 血条壳：兼容 mapScene.*HealthBar 的 scaling.x / position / isVisible
    function makeBarShell(color, width) {
        const g = new PIXI.Graphics();
        const shell = {
            node: g, color, width: width || 90, _ratio: 1,
            scaling: { x: 1, y: 1, z: 1 },
            position: { x: 0, y: 0, z: 0 },
            parent: null,
            get isVisible() { return g.visible; },
            set isVisible(v) { g.visible = !!v; },
            get ratio() { return this._ratio; },
            setRatio(r) { this._ratio = Math.max(0, Math.min(1, r)); this.draw(); },
            draw() {
                const w = this.width;
                g.clear();
                g.rect(-w / 2 - 2, -2, w + 4, 14).fill(0x3e2723);
                if (this._ratio > 0) g.rect(-w / 2, 0, w * this._ratio, 10).fill(this.color);
            },
            dispose() { g.destroy(); }
        };
        shell.draw();
        return shell;
    }

    // 精英光环：脚底一圈金色光晕（正圆，由 scale.y 压扁成透视椭圆；animateMap3D 里做 alpha 脉动）
    function makeEliteAura() {
        const g = new PIXI.Graphics();
        g.circle(0, 0, 100).fill({ color: 0xffb300, alpha: 0.26 });
        g.circle(0, 0, 100).fill({ color: 0xffe082, alpha: 0.16 });
        g.circle(0, 0, 78).stroke({ width: 7, color: 0x5d4037, alpha: 0.85 });   // 深色垫底
        g.circle(0, 0, 78).stroke({ width: 4, color: 0xffe082, alpha: 1 });
        g.circle(0, 0, 60).stroke({ width: 2, color: 0xffb300, alpha: 0.9 });
        g._kind = 'aura';
        g._baseScaleY = 0.3;
        return g;
    }

    // BOSS 法阵：双层旋转环 + 符文刻度 + 外圈紫金光晕（animateMap3D 里旋转 + 脉动）
    // 画成正圆、由 root.scale.y 压扁成透视椭圆——这样环的 rotation 旋转不会变形
    // 雪地/沙地等浅色背景上金色对比弱，所以每条亮线下面垫一层深色描边
    function makeBossRing() {
        const root = new PIXI.Container();
        root._kind = 'ring';
        root._baseScaleY = 0.3;
        // 光晕（不旋转）
        const glow = new PIXI.Graphics();
        glow.circle(0, 0, 135).fill({ color: 0x4a148c, alpha: 0.28 });
        glow.circle(0, 0, 108).fill({ color: 0xffd54f, alpha: 0.18 });
        root.addChild(glow);
        // 外环（慢速正转）+ 12 道刻度
        const outer = new PIXI.Graphics();
        outer.circle(0, 0, 110).stroke({ width: 9, color: 0x4a148c, alpha: 0.9 });   // 深色垫底
        outer.circle(0, 0, 110).stroke({ width: 5, color: 0xffd54f, alpha: 1 });
        for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2;
            outer.moveTo(Math.cos(a) * 110, Math.sin(a) * 110)
                 .lineTo(Math.cos(a) * 126, Math.sin(a) * 126);
        }
        outer.stroke({ width: 6, color: 0x4a148c, alpha: 0.9 });
        for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2;
            outer.moveTo(Math.cos(a) * 110, Math.sin(a) * 110)
                 .lineTo(Math.cos(a) * 124, Math.sin(a) * 124);
        }
        outer.stroke({ width: 3, color: 0xffd54f, alpha: 1 });
        root.addChild(outer);
        // 内环（快速反转）+ 6 个符文点
        const inner = new PIXI.Graphics();
        inner.circle(0, 0, 84).stroke({ width: 7, color: 0x4a148c, alpha: 0.9 });
        inner.circle(0, 0, 84).stroke({ width: 3, color: 0xe1bee7, alpha: 1 });
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * Math.PI * 2;
            inner.circle(Math.cos(a) * 84, Math.sin(a) * 84, 7).fill({ color: 0x4a148c });
            inner.circle(Math.cos(a) * 84, Math.sin(a) * 84, 4.5).fill({ color: 0xffab91 });
        }
        root.addChild(inner);
        root._outer = outer;
        root._inner = inner;
        return root;
    }

    // BOSS 周身粒子：按地图主题（fx.kind/colors/size）。每颗粒子有独立相位，用 Graphics 画小圆（Q 版平涂，不用贴图）
    // 粒子在 body 里，跟随立绘呼吸/摇摆；updateBossParticles 每帧按 kind 的运动方式更新位置
    function makeBossParticles(fx) {
        const root = new PIXI.Container();
        const n = 14;
        const parts = [];
        for (let i = 0; i < n; i++) {
            const g = new PIXI.Graphics();
            const size = fx.size[0] + Math.random() * (fx.size[1] - fx.size[0]);
            g.circle(0, 0, size).fill(fx.colors[i % fx.colors.length]);
            g.alpha = 0;
            root.addChild(g);
            parts.push({ g, size, seed: Math.random() * 100, speed: 0.6 + Math.random() * 0.6, r: 0.3 + Math.random() * 0.7 });
        }
        root._parts = parts;
        return root;
    }

    function updateBossParticles(root, fx, time, dt, esw, eh) {
        // 粒子活动区域：立绘周围，宽 esw×1.4、高 eh×1.1
        const w = esw * 1.4, h = eh * 1.1;
        for (const p of root._parts) {
            const t = (time * p.speed + p.seed) % 3;   // 3 秒一个生命周期
            const life = t / 3;
            let x, y;
            switch (fx.kind) {
                case 'snow':   // 从头顶飘落，左右摇摆
                    x = (p.r - 0.5) * w + Math.sin(t * 2 + p.seed) * 12;
                    y = -h * (0.9 - life * 0.8);
                    break;
                case 'ember':  // 从脚底升腾，越升越飘
                    x = (p.r - 0.5) * w * (0.6 + life * 0.6) + Math.sin(t * 3 + p.seed) * 10;
                    y = -h * (0.1 + life * 0.9);
                    break;
                case 'bubble': // 从脚底上升，直线略摆
                    x = (p.r - 0.5) * w + Math.sin(t * 1.5 + p.seed) * 6;
                    y = -h * (0.1 + life * 0.85);
                    break;
                case 'leaf':   // 从上方飘落并打转
                    x = (p.r - 0.5) * w + Math.sin(t * 1.2 + p.seed) * 20;
                    y = -h * (0.9 - life * 0.75);
                    break;
                case 'sand':   // 横向飘过（风沙）
                    x = (life - 0.5) * w * 1.2;
                    y = -h * (0.15 + p.r * 0.7) + Math.sin(t * 2 + p.seed) * 6;
                    break;
                default:       // spark：原地闪烁
                    x = (p.r - 0.5) * w;
                    y = -h * (0.2 + ((p.seed * 7) % 1) * 0.7);
            }
            p.g.position.set(x, y);
            // 淡入淡出
            p.g.alpha = Math.sin(life * Math.PI) * 0.85;
            if (fx.kind === 'spark') p.g.alpha *= 0.6 + 0.4 * Math.sin(time * 6 + p.seed);
        }
    }

    // 玩家壳：mapScene.player。position/rotation 是独立 Vec3，渲染层每帧读
    function makePlayerShell(spawnX) {
        // 初始位置 = 出生点（左段入口）：initMap3DScene 建场景时按这个位置定位摄像机，
        // 首次启动玩家就站在村口，而不是地图中段的怪群中间
        return {
            _qmap: true,
            name: 'player',
            position: new Vec3(spawnX || 0, SIZES.GROUND_Y + SIZES.PLAYER_HEIGHT, 0),
            rotation: new Vec3(0, 0, 0),
            scaling: { x: 1, y: 1, z: 1 },
            metadata: {},
            dispose() {},
            isEnabled() { return true; }
        };
    }

    // 敌人壳：mapScene.enemies[].model
    function makeEnemyShell(info) {
        return {
            _qmap: true,
            name: 'enemy',
            position: new Vec3(info.position.x, SIZES.GROUND_Y, info.position.z),
            rotation: new Vec3(0, 0, 0),
            scaling: { x: 1, y: 1, z: 1 },
            uniqueId: (Math.random() * 1e9) | 0,
            metadata: { info },
            dispose() {}   // 实际销毁由 qmap 管理
        };
    }

    // 引擎壳：兼容 engine.dispose() / engine.resize()
    function makeEngineShell() {
        return {
            get isDisposed() { return !mapLayer; },
            resize() { if (pixiApp && pixiApp.renderer && pixiApp.resizeTo) pixiApp.resize(); },
            dispose() {
                if (mapLayer) { mapLayer.destroy({ children: true }); mapLayer = null; }
                state.enemies.clear();
                state.hero = null;
            }
        };
    }

    // ==================== 运行时状态 ====================

    const state = {
        mapper: null, art: null,
        hero: null, heroSprite: null, heroShadow: null, heroFacing: 1,
        heroUrl: null,          // 当前角色立绘 URL；境界/性别变化时热切换
        walkPhase: 0,           // 行走起伏相位（按 dt 累加，不依赖绝对时间）
        enemies: new Map(),   // cellIndex → entry
        cam: 0,
        fogLayer: null,
        tickerFn: null
    };

    // 地图壳是否仍是当前壳。拆分 battle3D 后，this.mapScene 只在地图场景里非 null（进战斗时被销毁），
    // 所以「地图壳还在」=== this.mapScene 非空。用于异步回调（预加载 / ticker）里判断「期间有没有切场景」。
    const isQmap = (game) => !!(game && game.mapScene);

    // ==================== 场景入口 ====================

    P.initMap3DScene = function () {
        const bg = this.metadata && this.metadata.mapBackgrounds
            ? this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex] : null;
        let art = bg && MAP_ART[bg.type];
        if (!art) {
            // 该地图还没有 Q 版资源：用兜底地图的资源，保证可玩
            art = MAP_ART[MAP_ART_FALLBACK];
            console.warn('[qmap] 地图缺少 Q 版资源，暂用', art.segments[0], '兜底:', bg && bg.type);
        }

        // 防御：bg 为空（存档缺 currentBackgroundIndex / 索引越界）时不要在这里崩，
        // 兜底资源已经选好，下面只缺一个地图名用于日志
        console.log('[qmap] 初始化 2D Q版地图场景:', (bg && bg.name) || '(未知地图，使用兜底资源)');
        this.movementMode = 'walk';
        this.isFlying = false;
        this.flyHeight = 0;
        this.lastClickTime = 0;
        this.isMoving = false;

        const canvas = document.getElementById('map-canvas');
        const container = canvas && canvas.parentElement;
        if (!canvas || !container) { console.error('[qmap] #map-canvas 不存在'); return; }

        // 构造 mapScene 句柄（逻辑层依赖的形状）
        this.mapScene = {
            _qmap: true,
            engine: makeEngineShell(),
            camera: { alpha: 0, setTarget() {} },
            canvas, container,
            player: null, enemy: null, enemies: [],
            playerHealthBar: null, playerEnergyBar: null, enemyHealthBar: null, enemyEnergyBar: null,
            particleSystems: [], obstacles: [],
            GROUND_Y: SIZES.GROUND_Y,
            PLAYER_HEIGHT: SIZES.PLAYER_HEIGHT,
            PLAYER_BOUNDARY: SIZES.PLAYER_BOUNDARY,
            // 速度占位值；buildScene 会按地图 pxPerUnit 和角色高度换算成正确的单位/秒
            WALK_SPEED: 4, RUN_SPEED: 8,
            FLY_SPEED: SIZES.FLY_SPEED,
            WALK_CLICK_SPEED: 17, RUN_CLICK_SPEED: 40,
            FLY_CLICK_SPEED: 40,
            DOUBLE_CLICK_THRESHOLD: SIZES.DOUBLE_CLICK_THRESHOLD,
            playerStartX: -2.5, enemyStartX: 2.5,
            isSceneReady: false
        };
        const self = this;
        this.mapScene.scene = {
            _qmap: true, pointerX: 0, pointerY: 0,
            pick: (px, py) => this._qmapPick(px, py),
            // 逻辑层 encounterEnemy 用 scene.remove(enemy.model) 移除被打的怪
            remove: (model) => {
                if (!model || !model._qmap) return;
                const info = model.metadata && model.metadata.info;
                // 以 info 对象为 key（cellIndex 会重复：同列多只怪可能落到同一格）
                const entry = info ? state.enemies.get(info) : null;
                if (entry) {
                    entry.container.destroy({ children: true });
                    state.enemies.delete(info);
                }
                const idx = self.mapScene.enemies.findIndex(x => x.model === model);
                if (idx >= 0) self.mapScene.enemies.splice(idx, 1);
            },
            onPointerObservable: { add() {} }
        };
        // 退出战斗时 restoreMapScene 会同步写回玩家原来的位置；首次启动 / 切图没有旧位置，player 壳落在
        // 出生点（左段村口）或"上次所在段的开头"（persistentState.mapZone，由 getSpawnX 统一算）
        this.mapScene.player = makePlayerShell(typeof this.getSpawnX === 'function' ? this.getSpawnX(this.mapScene.PLAYER_BOUNDARY, this.persistentState && this.persistentState.mapZone) : 0);

        // 预加载 → 建场景（restoreMapScene 在 initMap3DScene 后 100ms 恢复位置，所以 player 壳必须同步存在）
        const heroUrl = heroArtFor(this);
        const enemyIds = (this.transientState.sceneMonsters || []).map(m => m.id);
        // 同性别 5 组立绘全部预加载，境界突破时热切换无延迟
        const heroList = HERO_ART[heroGender(this)];
        const urls = [...art.segments, ...heroList, ...enemyIds.map(id => ENEMY_ART[id]).filter(Boolean)];

        // 如果之前有旧的 ticker，先移除
        if (state.tickerFn && pixiApp) pixiApp.ticker.remove(state.tickerFn);
        state.tickerFn = null;

        Promise.all([ensurePixi(), ...urls.map(loadTex)]).then(([app, ...texes]) => {
            if (!isQmap(this)) return;   // 期间已切到别的场景
            const segTexes = texes.slice(0, art.segments.length);   // urls 顺序：segments, heroList, enemies
            if (segTexes.some(t => !t)) { console.error('[qmap] 地图背景加载失败:', art.segments); return; }
            buildScene.call(this, art, segTexes, heroUrl);
            this.mapScene.isSceneReady = true;
        });
    };

    // ==================== 坐标拾取 ====================

    P._qmapPick = function (clientX, clientY) {
        const s = state;
        if (!s.mapper || !mapLayer) return { hit: false };
        const rect = pixiApp.canvas.getBoundingClientRect();
        const lx = (clientX - rect.left) / rect.width * pixiApp.screen.width;
        const ly = (clientY - rect.top) / rect.height * pixiApp.screen.height;
        const local = mapLayer.toLocal(new PIXI.Point(lx, ly));
        const t = (local.y - s.mapper.walkMin) / (s.mapper.walkMax - s.mapper.walkMin);
        if (t < 0 || t > 1) return { hit: false };
        const B = SIZES.PLAYER_BOUNDARY;
        return { hit: true, pickedPoint: new Vec3(local.x / s.mapper.pxPerUnit - B, SIZES.GROUND_Y, t * B * 2 - B) };
    };

    // ==================== 建场景 ====================

    function buildScene(art, segTexes, heroUrl) {
        const segW = segTexes[0].width, segH = segTexes[0].height;
        state.art = art;
        state.mapper = makeMapper(SIZES.PLAYER_BOUNDARY, segW, segH, segTexes.length, art);
        state.cam = 0;
        this.mapScene.minimapTheme = art.minimap;                 // 小地图长条三段主题色（map.js renderMiniMap 读）
        this.mapScene.minimapCamera = { x: 0, viewW: 0, totalW: state.mapper.totalW };
        // 按 mapper 的 pxPerUnit 把"像素速度"换算成"单位速度"（逻辑层用单位/秒）
        const heroNear = segH * art.heroH.near;                  // 近处角色高度 px
        this.mapScene.WALK_CLICK_SPEED = heroNear * 2.5 / state.mapper.pxPerUnit;   // 步行 ≈ 2.5 身高/秒
        this.mapScene.RUN_CLICK_SPEED = this.mapScene.WALK_CLICK_SPEED * 2.4;
        this.mapScene.FLY_CLICK_SPEED = this.mapScene.RUN_CLICK_SPEED;
        this.mapScene.WALK_SPEED = this.mapScene.WALK_CLICK_SPEED * 0.25;           // 键盘单步 ≈ 1/4 秒
        this.mapScene.RUN_SPEED = this.mapScene.WALK_CLICK_SPEED * 0.5;
        // 交互距离同样按角色高度换算（SIZES 里的值是按 3D 角色高 2 单位定的，2D 角色高 ~10 单位）
        const heroUnits = heroNear / state.mapper.pxPerUnit;
        this.mapScene.COLLISION_THRESHOLD = heroUnits * 0.8;      // 碰到 = 0.8 身高
        this.mapScene.DETECTION_RANGE = heroUnits * 2.5;          // 显示敌人信息 = 2.5 身高
        this.mapScene.FLY_COLLISION_THRESHOLD = heroUnits * 1.5;
        // 距离尺度：逻辑层 _dist 用这两个值把 x / z 换算成屏幕像素再算距离（z 方向被压缩 14×，欧氏距离会误判碰撞）
        this.mapScene.pxPerUnitX = state.mapper.pxPerUnit;
        this.mapScene.pxPerUnitZ = (state.mapper.walkMax - state.mapper.walkMin) / (SIZES.PLAYER_BOUNDARY * 2);

        if (mapLayer) mapLayer.destroy({ children: true });
        mapLayer = new PIXI.Container();
        pixiApp.stage.addChild(mapLayer);

        // 背景：N 段拼接，相邻段重叠 SEAM_OVERLAP 像素做交叉淡化，接缝处再叠一层雾带遮盖
        // （AI 分段生成的图各自是独立构图，硬拼会有明显的"山-缝-山"；雾是仙侠场景里天然的过渡元素）
        const bg = new PIXI.Container();
        const step = segW - SEAM_OVERLAP;
        segTexes.forEach((t, i) => {
            const sp = new PIXI.Sprite(t);
            sp.position.set(i * step, 0);
            const fadeIn = i > 0, fadeOut = i < segTexes.length - 1;
            if (fadeIn || fadeOut) {
                const mask = new PIXI.Sprite(getFadeMaskTexture(segW, segH, fadeIn, fadeOut));
                sp.addChild(mask);
                sp.mask = mask;
            }
            bg.addChild(sp);
        });
        mapLayer.addChild(bg);

        // 雾带：程序生成的噪声纹理，盖在每条接缝上（背景之上、角色之下）
        // 三层：天空薄雾（盖住天色差）+ 远山浓雾（盖住山体轮廓错位）+ 地面雾（盖住地面纹理变化）
        // 各层位置/大小错开，避免看起来像一条竖带
        const fogTex = getFogTexture();
        const fogLayer = new PIXI.Container();
        const fogMul = (art.seam && art.seam.fog) || 1;   // 碗状构图/边缘明暗跳变大的地图加大雾量
        const FOG_LAYERS = [
            { y: 0.00, h: 0.40, w: 4.0, a: 0.55, dx: 0    },   // 天空
            { y: 0.22, h: 0.45, w: 3.4, a: 0.95, dx: -40  },   // 远山
            { y: 0.55, h: 0.45, w: 4.2, a: 0.80, dx: 60   }    // 地面
        ];
        for (let i = 1; i < segTexes.length; i++) {
            const seamX = i * step + SEAM_OVERLAP / 2;   // 重叠区中心
            for (const L of FOG_LAYERS) {
                const fog = new PIXI.Sprite(fogTex);
                fog.anchor.set(0.5, 0.5);
                fog.position.set(seamX + L.dx, segH * (L.y + L.h / 2));
                fog.width = SEAM_OVERLAP * L.w * fogMul;
                fog.height = segH * L.h;
                fog.alpha = Math.min(1, L.a * fogMul);
                fog.tint = art.seam.color;
                fogLayer.addChild(fog);
            }
        }
        mapLayer.addChild(fogLayer);
        state.fogLayer = fogLayer;

        // 角色：阴影 + 立绘（锚点脚底中心）。纹理已由 initMap3DScene 预加载
        const hero = new PIXI.Container();
        const shadow = new PIXI.Graphics();
        const heroTex = PIXI.Assets.get(heroUrl) || PIXI.Texture.EMPTY;
        const sprite = new PIXI.Sprite(heroTex);
        hero.addChildAt(shadow, 0);
        hero.addChild(sprite);
        sprite.anchor.set(0.5, 1);
        mapLayer.addChild(hero);
        state.hero = hero; state.heroSprite = sprite; state.heroShadow = shadow;
        state.heroFacing = 1;
        state.heroUrl = heroUrl;
        // 测试钩子：当前角色立绘 URL
        window.__qmapHeroUrl = heroUrl;

        // 只规范 y（地面 + 身高）；x/z 保留 player 壳上的位置——首次启动 / 切图是出生点（makePlayerShell），
        // 退出战斗则由 restoreMapScene 在建场景后 copyFrom 回战斗前的位置。这里若重置 x/z 等于每次建场景都把玩家拉回地图中段。
        this.mapScene.player.position.y = SIZES.GROUND_Y + SIZES.PLAYER_HEIGHT;

        // 输入绑定（只绑一次）
        this._qmapBindInput();

        // 敌人
        this.createPreGeneratedEnemies();

        // 摄像机：立即定位到角色（不做平滑，避免开场滑动）
        const m = state.mapper;
        const p = this.mapScene.player.position;
        const px = m.toPx(p.x, p.z);
        const sw = pixiApp.screen.width;
        const camScale = Math.max(pixiApp.screen.height / m.segH, 0.5);
        state.cam = Math.max(0, Math.min(m.totalW - sw / camScale, px.x - sw / camScale * 0.42));
        delete state.playerZone;   // 下帧按当前位置重新记录（跨段刷新的基准）

        // 渲染循环
        const self = this;
        if (state.tickerFn) pixiApp.ticker.remove(state.tickerFn);
        state.tickerFn = (ticker) => {
            if (!isQmap(self)) { pixiApp.ticker.remove(state.tickerFn); state.tickerFn = null; return; }
            self.animateMap3D(ticker);
        };
        pixiApp.ticker.add(state.tickerFn);

        console.log('[qmap] 2D 地图场景就绪');
    }

    // ==================== 输入 ====================

    P._qmapBindInput = function () {
        const canvas = pixiApp.canvas;
        if (canvas._qmapBound) return;
        canvas._qmapBound = true;
        canvas.addEventListener('pointerdown', (e) => {
            const game = window.game;
            if (!isQmap(game) || game.transientState.battle.inBattle) return;
            game.mapScene.scene.pointerX = e.clientX;
            game.mapScene.scene.pointerY = e.clientY;
            game.handleMouseClick();
            setTimeout(() => game.checkSceneMonsterCollision(), 0);
        });
    };

    // ==================== 每帧更新 ====================

    P.animateMap3D = function (ticker) {
        const s = state;
        if (!isQmap(this) || !s.hero || !s.heroSprite.texture || !s.heroSprite.texture.width) return;
        const dt = ticker ? Math.min(ticker.deltaMS / 1000, 0.05) : 0.016;
        const time = ticker ? ticker.lastTime / 1000 : performance.now() / 1000;
        const m = s.mapper, b3d = this.mapScene;

        // ---- 角色 ----
        const p = b3d.player.position;
        const px = m.toPx(p.x, p.z);
        s.hero.position.set(px.x, px.y);
        // 境界突破 / 换形象：热切换立绘（纹理已在缓存里才切，避免闪烁）
        const wantUrl = heroArtFor(this);
        if (wantUrl !== s.heroUrl) {
            const t = PIXI.Assets.get(wantUrl);
            if (t) { s.heroSprite.texture = t; s.heroUrl = wantUrl; window.__qmapHeroUrl = wantUrl; }
            else loadTex(wantUrl);
        }
        const hh = m.heroHeight(p.z);
        const scale = hh / s.heroSprite.texture.height;
        s.heroSprite.scale.set(scale * s.heroFacing * artScaleX(s.heroUrl, 1), scale);
        // 行走起伏：平滑正弦（不要 abs(sin)——尖底波形每步在 0 处折角，看起来像"顿"）
        // 步频按移动速度换算：步幅 ≈ 0.35 身高，步频 = 速度(身高/秒) / 步幅 → 跑步步频自然更快
        if (this.isMoving) {
            const unitsPerSec = this.isFlying ? b3d.FLY_CLICK_SPEED : this.movementMode === 'run' ? b3d.RUN_CLICK_SPEED : b3d.WALK_CLICK_SPEED;
            const heroUnits = hh / m.pxPerUnit;                      // 角色高度（单位）
            s.walkPhase += dt * (unitsPerSec / (heroUnits * 0.35)) * Math.PI;   // 一个完整周期 = 2 步
        }
        const bob = this.isMoving
            ? Math.sin(s.walkPhase) * hh * 0.025                 // 上下起伏 ±2.5%
            : Math.sin(time * 2.2) * hh * 0.008;                  // 待机呼吸 ±0.8%
        s.heroSprite.y = -bob;
        // 轻微左右倾斜增加"走路"感（仅移动时）
        s.heroSprite.rotation = this.isMoving ? Math.sin(s.walkPhase * 0.5) * 0.03 : 0;
        const sw = s.heroSprite.texture.width * scale * 0.8;
        // 阴影随起伏略微缩放（跳起时影子小一点）
        const shadowK = 1 - bob / hh * 2;
        s.heroShadow.clear().ellipse(0, 0, sw / 2 * shadowK, sw * 0.14 * shadowK).fill({ color: 0x062a10, alpha: 0.35 });

        // 朝向：rotation.y = atan2(dx, dz)；|sin| 大才会左右翻转
        const ry = b3d.player.rotation.y || 0;
        if (Math.abs(Math.sin(ry)) > 0.25) s.heroFacing = Math.sin(ry) > 0 ? 1 : -1;

        // ---- 敌人 ----
        const art = s.art;
        for (const [, e] of s.enemies) {
            const info = e.info;
            if (!info || !info.position) continue;
            const ep = m.toPx(info.position.x, info.position.z);
            e.container.position.set(ep.x, ep.y);
            const eh = m.heroHeight(info.position.z) * e.baseScale;

            // 出场：0.35s 内从 0.85× 半透明"起身"到 1×（刷新出来的怪 / 任务 BOSS 不再凭空出现）
            if (e.spawnT < 1) {
                e.spawnT = Math.min(1, e.spawnT + dt / 0.35);
            }
            const spawnK = e.spawnT < 1 ? 1 - Math.pow(1 - e.spawnT, 3) : 1;   // easeOutCubic
            const spawnScale = 0.85 + 0.15 * spawnK;
            e.body.alpha = 0.35 + 0.65 * spawnK;

            if (e.sprite && e.sprite.texture) {
                const es = eh / e.sprite.texture.height;
                const faceLeft = p.x < info.position.x;
                // 立绘原图朝向不统一：查表决定要不要镜像（朝左的原图面向左边玩家时不再被"镜像反"）
                const artDir = artScaleX(e.artUrl || 'enemy--', faceLeft ? -1 : 1);
                // 呼吸：scale.y 在 1.00 ↔ 1.03 之间缓慢正弦（每只怪相位错开，不会再像"贴纸"）
                // BOSS / 精英呼吸更慢更稳重；普通怪快一点
                const breathRate = info.isBoss ? 1.4 : info.isElite ? 1.9 : 2.6;
                const breathAmp = info.isBoss ? 0.02 : info.isElite ? 0.025 : 0.03;
                const breathe = 1 + Math.sin(time * breathRate + e.phase) * breathAmp;
                // 待机摇摆：rotation ±0.02 弧度，和呼吸反相（吸进去时微仰、呼出来时微俯）
                const sway = Math.sin(time * breathRate * 0.5 + e.phase) * (info.isBoss ? 0.012 : 0.02);
                e.sprite.scale.set(es * spawnScale * artDir, es * spawnScale * breathe);
                e.sprite.rotation = sway * artDir;
                const esw = e.sprite.texture.width * es * 0.7;
                // 脚底软阴影：三层同心椭圆渐变（比单层实心椭圆更像"踩在地上"），随呼吸略缩放
                const shK = 1 - (breathe - 1) * 3;
                e.shadow.clear();
                e.shadow.ellipse(0, 0, esw * 0.6 * shK, esw * 0.19 * shK).fill({ color: 0x062a10, alpha: 0.12 });
                e.shadow.ellipse(0, 0, esw * 0.45 * shK, esw * 0.14 * shK).fill({ color: 0x062a10, alpha: 0.2 });
                e.shadow.ellipse(0, 0, esw * 0.28 * shK, esw * 0.09 * shK).fill({ color: 0x062a10, alpha: 0.3 });
                // 精英光环 / BOSS 法阵：直径 ≈ 立绘宽度 × 1.6（脚踩中心，环延伸到身体两侧外），压扁成透视椭圆
                // BOSS 法阵双环反向旋转 + alpha 脉动；精英光环只脉动
                if (e.aura) {
                    const k = Math.max(esw * 0.8, eh * 0.5) / 100;
                    e.aura.scale.set(k, k * e.aura._baseScaleY);
                    if (e.aura._kind === 'ring') {
                        e.aura._outer.rotation += dt * 0.6;
                        e.aura._inner.rotation -= dt * 1.1;
                        e.aura.alpha = (0.85 + Math.sin(time * 2.4) * 0.15) * spawnK;
                    } else {
                        e.aura.alpha = (0.8 + Math.sin(time * 3) * 0.2) * spawnK;
                    }
                }
                // BOSS 周身粒子：按地图主题（火星/雪花/水泡/晶尘…），从脚底附近升起、绕身体飘
                if (info.isBoss && art && art.fx) {
                    if (!e.fx) { e.fx = makeBossParticles(art.fx); e.body.addChild(e.fx); }
                    updateBossParticles(e.fx, art.fx, time, dt, esw, eh);
                }
            }
            // 整体轻微上下浮动（飞行怪悬空更高）
            e.body.y = Math.sin(time * 2 + e.phase) * eh * 0.012 - (info.isFlying ? (info.position.y || 0) * 0.3 : 0);
            // 血条贴在立绘头顶上方 8px（不画名字牌，靠近时看左下角敌人信息面板）
            e.hpBar.node.y = -eh - 8;
            e.container.zIndex = e.container.y;
        }

        // ---- 分段刷新：玩家跨段进入某段时，该段若已打空就重新刷出来 ----
        // 段边界和 3 段背景图对齐（x 三等分）；刚跨过边界时新段大半在屏幕外，刷出来的怪玩家走近才看到（雾带 + 出场动画兜底）
        // 站在原地不会凭空刷怪：只有跨段那一下才检查
        {
            const B = b3d.PLAYER_BOUNDARY;
            const zone = p.x < -B / 3 ? 0 : p.x < B / 3 ? 1 : 2;
            if (s.playerZone === undefined) s.playerZone = zone;
            else if (zone !== s.playerZone) {
                s.playerZone = zone;
                if (typeof this.refreshZoneIfEmpty === 'function' && this.refreshZoneIfEmpty(zone)) {
                    // 只生成这一段里还没有渲染体的怪（不重建整个场景）
                    for (const info of (this.transientState.sceneMonsters || [])) {
                        if (info.zone === zone && !state.enemies.has(info)) this._qmapSpawnEnemy(info);
                    }
                    this.addBattleLog && this.addBattleLog('雾气散去，远处又传来了妖兽的气息……');
                }
            }
        }

        // ---- 摄像机 ----
        const sw2 = pixiApp.screen.width, sh2 = pixiApp.screen.height;
        const camScale = Math.max(sh2 / m.segH, 0.5);
        mapLayer.scale.set(camScale);
        let cx = px.x - sw2 / camScale * 0.42;
        cx = Math.max(0, Math.min(m.totalW - sw2 / camScale, cx));
        s.cam += (cx - s.cam) * (1 - Math.exp(-dt * 6));
        mapLayer.position.set(-s.cam * camScale, 0);
        s.hero.zIndex = s.hero.y;
        // 小地图长条：视野框 + 玩家点每 6 帧刷新一次（弹窗隐藏时 renderMiniMap 自己会跳过）
        if (this.mapScene) this.mapScene.minimapCamera = { x: s.cam, viewW: sw2 / camScale, totalW: m.totalW };
        if ((s.mmTick = (s.mmTick || 0) + 1) % 6 === 0) this.renderMiniMap();

        // ---- 血条 ----
        this.updateHealthBars();
    };

    // ==================== 敌人 ====================

    P.createPreGeneratedEnemies = function () {
        const b3d = this.mapScene;
        b3d.enemies = [];
        b3d.obstacles = [];
        for (const [, e] of state.enemies) e.container.destroy({ children: true });
        state.enemies.clear();

        const list = this.transientState.sceneMonsters || [];
        for (const info of list) this._qmapSpawnEnemy(info, true);   // 建场景：直接就位，不演出场动画
    };

    P._qmapSpawnEnemy = function (info, instant) {
        const b3d = this.mapScene;
        if (!b3d || !mapLayer || !state.mapper) return;
        if (state.enemies.has(info)) return;   // 以 info 对象为 key，同格多只怪互不覆盖

        const container = new PIXI.Container();
        const shadow = new PIXI.Graphics();
        const body = new PIXI.Container();
        container.addChild(shadow, body);
        // 不画名字牌：靠近时左下角「敌人信息」面板会显示名字/等级/战力/精英徽章，地图上再画一遍
        // 只会互相重叠。精英/BOSS 的辨识靠脚底光环 + 体型 + 立绘色调（见下方 aura）。
        const isBoss = !!info.isBoss, isElite = !!info.isElite;

        const bar = makeBarShell(0xff5252, isBoss ? 120 : isElite ? 100 : 80);
        container.addChild(bar.node);

        // 精英 / BOSS 的辨识度（不只靠放大）：
        //   精英：脚底金色光环（脉动）+ 立绘轻微暖色 tint
        //   BOSS：脚底紫金法阵（双层旋转环 + 外圈光晕）+ 立绘对比度/饱和度提升
        let aura = null;
        if (info.isBoss) aura = makeBossRing();
        else if (info.isElite) aura = makeEliteAura();
        if (aura) { aura.y = 2; container.addChildAt(aura, 1); }   // 在阴影之上、立绘之下

        mapLayer.addChild(container);

        const baseScale = info.isBoss ? 1.15 : info.isElite ? 0.8 : 0.6;
        const entry = {
            container, shadow, body, hpBar: bar, sprite: null, info, baseScale, aura,
            artUrl: ENEMY_ART[info.id] || null,                       // 立绘 URL：渲染循环按它查朝向表决定是否镜像
            phase: ((info.uid || 0) * 2.399963) % (Math.PI * 2),   // 呼吸相位按 uid 错开（黄金角），同屏怪不会同步起伏
            spawnT: instant ? 1 : 0,                                 // 出场进度 0→1：建场景时直接就位；跨段刷新出来的怪"起身"（不是凭空出现）
            fx: null                                                   // BOSS 周身粒子
        };
        state.enemies.set(info, entry);

        const shell = makeEnemyShell(info);
        b3d.enemies.push({ model: shell, info, active: true, healthBar: bar });

        // 立绘：预加载过就同步可用；没有（切图后 sceneMonsters 换了新怪、或图刚到）则按需加载，加载完替换占位
        const url = ENEMY_ART[info.id];
        const tex = url ? PIXI.Assets.get(url) : null;
        if (tex) {
            applyEnemySprite(entry, tex);
        } else {
            // 几何占位：Q 版圆球 + 眼睛，按精英/BOSS 换色
            const g = new PIXI.Graphics();
            const col = info.isBoss ? 0xab47bc : info.isElite ? 0xffb300 : 0x8d6e63;
            g.ellipse(0, -70, 62, 66).fill(col).stroke({ width: 7, color: 0x3e2723 });
            g.circle(-22, -80, 10).fill(0xffffff).stroke({ width: 4, color: 0x3e2723 });
            g.circle(22, -80, 10).fill(0xffffff).stroke({ width: 4, color: 0x3e2723 });
            g.circle(-20, -78, 4).fill(0x1b1b1b);
            g.circle(24, -78, 4).fill(0x1b1b1b);
            const ph = new PIXI.Container(); ph.addChild(g);
            ph._placeholder = true;
            body.addChild(ph);
            entry.sprite = ph;
            // 占位图高度 ~190px，给一个虚拟纹理尺寸供 animateMap3D 计算
            ph.texture = { width: 124, height: 190 };
            if (url) {
                loadTex(url).then(t => {
                    if (!t || !state.enemies.get(info) || entry.sprite !== ph || ph.destroyed) return;   // 期间被移除/已手动换图
                    applyEnemySprite(entry, t);
                });
            }
        }

        // 障碍推挤半径 = 立绘半宽（x 单位）：角色高 heroUnits = COLLISION_THRESHOLD / 0.8；立绘高 = heroUnits × baseScale，Q 版宽高比 ≈ 0.7
        // 以前固定 0.6（3D 时代的小数值），玩家能直接穿过怪的身体
        const obstacleR = (b3d.COLLISION_THRESHOLD / 0.8) * baseScale * 0.35;
        this.registerObstacle(info.position.x, info.position.z, obstacleR, 'enemy', !!info.isFlying, info.position.y || 0);
    };

    // 给敌人贴立绘（替换占位）：BOSS 提饱和对比、精英暖色 tint
    function applyEnemySprite(entry, tex) {
        const sp = new PIXI.Sprite(tex);
        sp.anchor.set(0.5, 1);
        const info = entry.info;
        if (info.isBoss) {
            // BOSS：提升饱和度和对比度，在同种怪里一眼认出（ColorMatrixFilter 第二个参数是 multiply）
            const f = new PIXI.ColorMatrixFilter();
            f.saturate(0.35);
            f.brightness(0.08, true);
            f.contrast(0.15);
            sp.filters = [f];
        } else if (info.isElite) {
            sp.tint = 0xfff1dc;   // 精英：轻微暖色
        }
        if (entry.sprite && entry.sprite._placeholder) entry.sprite.destroy({ children: true });
        entry.body.addChild(sp);
        entry.sprite = sp;
        if (entry.fx) entry.body.addChild(entry.fx);   // 粒子保持在立绘之上（飘在身体前面）
    }

    // 旧接口名：map.js forceSpawnQuestBoss 调用。只在地图上用（战斗场景不调它），
    // Babylon 版 createEnemyGroup 已随 3D 地图删除。
    P.createEnemyGroup = function (info) {
        this._qmapSpawnEnemy(info);
        const e = state.enemies.get(info);
        return e ? this.mapScene.enemies.find(x => x.info === info)?.model : null;
    };

    // ==================== 血条 ====================
    // 以下三个方法在战斗场景里被 battle2d*.js / combatlogic.js 调用，必须委托回 battle2d 实现

    P.createHealthBar = function (color) {
        if (!isQmap(this)) return BATTLE_IMPL.createHealthBar ? BATTLE_IMPL.createHealthBar.apply(this, arguments) : null;
        return makeBarShell(color || 0xff0000, 90);
    };

    P.createHealthBars = function () {
        if (!isQmap(this)) return BATTLE_IMPL.createHealthBars && BATTLE_IMPL.createHealthBars.apply(this, arguments);
        // 地图上玩家不显示血条；敌人血条已挂在各自容器上
    };

    P.updateHealthBars = function () {
        if (!isQmap(this)) return BATTLE_IMPL.updateHealthBars && BATTLE_IMPL.updateHealthBars.apply(this, arguments);
        for (const [, e] of state.enemies) {
            if (!e.info) continue;
            const r = e.info.maxHp > 0 ? e.info.hp / e.info.maxHp : 0;
            if (e.hpBar.ratio !== r) e.hpBar.setRatio(r);
        }
    };

    // ==================== 点击 / 键盘 ====================

    P.handleMouseClick = function () {
        const b3d = this.mapScene;
        if (!b3d.player) return;
        if (this.transientState.battle.inBattle) return;

        const now = Date.now();
        const isDoubleClick = (now - this.lastClickTime) < b3d.DOUBLE_CLICK_THRESHOLD;
        this.lastClickTime = now;
        if (!this.isFlying) this.movementMode = isDoubleClick ? 'run' : 'walk';

        const pick = b3d.scene.pick(b3d.scene.pointerX, b3d.scene.pointerY);
        if (pick.hit && pick.pickedPoint) {
            this.movePlayerTo(new Vec3(pick.pickedPoint.x, b3d.GROUND_Y, pick.pickedPoint.z));
        }
    };

    P.handleKeyPress = function (e) {
        // 战斗中的技能快捷键（与 map.js 一致）
        if (this.transientState.battle.inBattle) {
            const c = document.getElementById('attack-skills');
            if (c) {
                const buttons = c.querySelectorAll('button');
                const keyMap = { 'h': 0, 'j': 1, 'k': 2, 'l': 3, ';': 4 };
                const k = e.key.toLowerCase();
                if (keyMap.hasOwnProperty(k) && buttons[keyMap[k]]) { buttons[keyMap[k]].click(); e.preventDefault(); return; }
            }
            return;
        }
        const b3d = this.mapScene;
        if (!b3d || !b3d.player) return;

        if (this.moveAnimationId) { cancelAnimationFrame(this.moveAnimationId); this.moveAnimationId = null; this.isMoving = false; }

        const speed = this.isFlying ? b3d.FLY_SPEED : this.movementMode === 'run' ? b3d.RUN_SPEED : b3d.WALK_SPEED;
        const B = b3d.PLAYER_BOUNDARY;
        let dx = 0, dz = 0;
        switch (e.key) {
            case 'w': case 'W': case 'ArrowUp': dz -= speed; break;
            case 's': case 'S': case 'ArrowDown': dz += speed; break;
            case 'a': case 'A': case 'ArrowLeft': dx -= speed; break;
            case 'd': case 'D': case 'ArrowRight': dx += speed; break;
            case 'q': case 'Q': if (this.isFlying) { this.flyKeys.q = true; e.preventDefault(); } break;
            case 'e': case 'E': if (this.isFlying) { this.flyKeys.e = true; e.preventDefault(); } break;
            case ' ': this.toggleFlight(); e.preventDefault(); break;
            case 'Escape': if (this.transientState.battle.inBattle) { this.stopAutoBattle(); this.stopAutoPlay(); } break;
            case 'r': case 'R': this.refreshEnemies(); e.preventDefault(); break;
        }
        if (!dx && !dz) return;
        e.preventDefault();
        this.isMoving = true;
        if (this.moveTimer) clearTimeout(this.moveTimer);
        this.moveTimer = setTimeout(() => { this.isMoving = false; }, 300);

        const pos = b3d.player.position;
        const nx = Math.max(-B, Math.min(B, pos.x + dx));
        const nz = Math.max(-B, Math.min(B, pos.z + dz));
        const valid = this.getValidPosition(nx, nz);
        if (valid) {
            pos.x = valid.x; pos.z = valid.z;
            b3d.player.rotation.y = Math.atan2(dx, dz);
        }
    };

    P.toggleFlight = function () {
        if (this.transientState.battle.inBattle) return;
        if (!this.mapScene || !this.mapScene.player) return;
        this.isFlying = !this.isFlying;
        this.flyHeight = 0;
        this.movementMode = this.isFlying ? 'fly' : 'walk';
        this.flyKeys = { q: false, e: false };
    };

    // 资源表共享给 battle2d*.js（背景取所在地图那一段底图；怪物立绘按 id 查；立绘朝向表 + 镜像计算）
    window.__qmapMapArt = MAP_ART;
    window.__qmapEnemyArt = ENEMY_ART;
    window.__qmapArtFacing = ART_FACING;
    window.__qmapArtScaleX = artScaleX;

})();
