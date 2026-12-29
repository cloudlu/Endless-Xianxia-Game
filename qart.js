// qart.js — Q 版美术资源表（地图 / 角色 / 怪物 / 灵宠）+ 立绘 URL 计算
// 地图渲染（qmap.js）和战斗渲染（battle2d*.js）共用的唯一真相源。不依赖 EndlessCultivationGame，
// 不碰 PIXI（纯数据 + 纯函数）。立绘朝向 / 纹理缓存 / Vec3 在 qfacing.js，血条壳在 qbar.js。
//
// 历史说明：2026-12 的 3D→2D 迁移把这些表写在 qmap.js 里，再通过 window.__qmapMapArt 等全局
// 暴露给 battle2d.js；HERO_TIERS / 性别分档 / enemyUrl 在两个文件各维护一份。现在收在这里。
//
// 维护：
//   ENEMY_ART 由 scripts/art/gen_enemy_art.py 从 game-metadata.js 生成，勿手改（新增 / 改名怪物后运行脚本）。
//   MAP_ART 的 10 张地图与 docs/art.md 的段落切分规范一致；未登记的地图用 MAP_ART_FALLBACK 兜底。
(function () {
    'use strict';

    // 未登记的地图复用它（qmap.js 并 console.warn）
    const MAP_ART_FALLBACK = 'xianxia-mountain';

    // 每档大境界的上界（不含）：realm < 2 → 组1，< 4 → 组2 …（16 个大境界 → 5 个形象，男女各 5 张）
    const HERO_TIERS = [2, 4, 6, 8];
    // 性别存在 game._user.gender（'男'/'女'），境界存在 persistentState.player.realm.currentRealm
    function heroGender(game) {
        const g = game && game._user && game._user.gender;
        return (g === '女' || g === 'female') ? 'female' : 'male';
    }
    function heroTier(realm) {
        let tier = 0;
        while (tier < HERO_TIERS.length && realm >= HERO_TIERS[tier]) tier++;
        return tier;
    }
    // 形象自由切换（2026-12-29 用户定案）：persistentState.player.appearance.tier
    // null/缺字段 = 自动跟随境界；0..4 = 固定穿某一档（不得高于当前解锁档）。
    // 越权/非法 → 回退自动。只改 heroUrl 一处，地图/战斗/面板/头像全跟着变。
    function heroTierOverride(game) {
        const app = game && game.persistentState && game.persistentState.player && game.persistentState.player.appearance;
        const t = app && app.tier;
        if (t === null || t === undefined) return null;
        if (!Number.isInteger(t) || t < 0 || t >= HERO_TIERS.length + 1) return null;
        return t;
    }
    // 生效档 index（0 起）：固定档合法（≤当前解锁档）则用之，否则自动档。校验单点，heroUrl / UI 共用
    function effectiveHeroTier(game) {
        const realm = (game && game.persistentState.player && game.persistentState.player.realm && game.persistentState.player.realm.currentRealm) || 0;
        const unlocked = heroTier(realm);                  // 已解锁的最高档 index
        const want = heroTierOverride(game);
        return (want !== null && want <= unlocked) ? want : unlocked;
    }
    function heroUrl(game, pose) {
        return heroTierUrl(game, effectiveHeroTier(game), pose);
    }
    // 指定档的立绘 URL（不走 override/校验——形象切换器「未解锁档灰度预览」用：UI 自己保证 tier 只用于预览）
    function heroTierUrl(game, tier, pose) {
        const suffix = HERO_POSES.includes(pose) ? `-${pose}` : '';
        return `Images/qstyle/${heroGender(game)}-${tier + 1}${suffix}-cut.webp`;
    }
    // 进化阶段号（1 起）：level 达到的最大 evolveLevels 下标 + 1。与 petSystem.getEvolutionStage 同规则（evolveLevels = [1,10,30]）
    function stageOf(level, evolveLevels) {
        const l = (level || 1), ev = Array.isArray(evolveLevels) && evolveLevels.length ? evolveLevels : [1, 10, 30];
        let s = 1;
        for (let i = 0; i < ev.length; i++) if (l >= ev[i]) s = i + 1;
        return s;
    }
    function petUrl(petInfo) {
        return petInfo && petInfo.typeId ? `Images/qstyle/pet-${petInfo.typeId}-${stageOf(petInfo.level)}-cut.webp` : null;
    }

    // ==================== 地图 ====================
    // 按 mapBackgrounds[i].type 索引；未配置的地图走 MAP_ART_FALLBACK 的资源 + console.warn（qmap.js 负责）
    // 每张地图：segments 三段 2048×1152；walk 可行走带（相对段高）；heroH 角色高度（相对段高）；
    // minimap 小地图长条的三段主题色（取该段地面平均色压暗到 78%，保证白点/红点有对比）
    // 接缝：段图边缘暗角 / 段间色差由 scripts/art/seam_fix.py 在资产侧处理（2026-12-20），运行时只做交叉淡化，不再有 seam 配置
    // fx BOSS 周身飘浮粒子的主题（kind 决定运动方式：snow 飘落 / ember 升腾 / bubble 上升 / spark 闪烁 / leaf 飘落打转 / sand 横飞）
    const MAP_ART = {
        // 宗门（可行走枢纽，无怪）：青云宗——左段「青云宗」石碑 + 桃花 + 悬空仙岛（出生点在掌门前，x=−4），
        // 中段主殿广场 + 贴地法阵纹（DOM 传送阵标压在上面），右段石牌坊 + 下山石阶 + 云海。无 fx（宗门是安静的）
        'sect': {
            segments: ['Images/qstyle/map-sect-1.webp', 'Images/qstyle/map-sect-2.webp', 'Images/qstyle/map-sect-3.webp'],
            walk: { yMin: 0.72, yMax: 0.96 },   // 三段地面都从 y≈0.61 开始，和山峰同带（DOM 悬浮标脚踩中线 0.77 = 石板路）
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#A2AB99', '#9FB19E', '#A1AA97']   // 行走带实测均色（process 后 seam-check.py 采样）
        },
        'xianxia-mountain': {
            // 寒雪山脉：出生点（石桥）→ 中段（石板路+瀑布）→ BOSS 区（山门）
            segments: ['Images/qstyle/map-snow-1.webp', 'Images/qstyle/map-snow-2.webp', 'Images/qstyle/map-snow-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },   // 上界对齐雪地边缘，远处怪不飘在山腰
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#b4b5b1', '#acafac', '#b6b7b3'],
            fx: { kind: 'snow',   colors: [0xffffff, 0xe3f2fd], size: [2.5, 4.5] }   // 雪花
        },
        'xianxia-forest': {
            // 森林：出生点（小桥+灯笼）→ 中段（石碑+大树）→ BOSS 区（树根拱门）
            segments: ['Images/qstyle/map-forest-1.webp', 'Images/qstyle/map-forest-2.webp', 'Images/qstyle/map-forest-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#5c8845', '#48683d', '#4e7740'],
            fx: { kind: 'leaf',   colors: [0xa5d6a7, 0xfff59d, 0xffcc80], size: [3, 5] }   // 萤光/花瓣
        },
        'xianxia-lake': {
            // 湖泊：出生点（石桥+小船）→ 中段（九曲桥+水榭）→ BOSS 区（湖心拱门）。晚霞色调
            segments: ['Images/qstyle/map-lake-1.webp', 'Images/qstyle/map-lake-2.webp', 'Images/qstyle/map-lake-3.webp'],
            walk: { yMin: 0.80, yMax: 0.97 },   // 长卷新图：实地只有画面最底部的岸边草带（九曲桥/湖心亭都在水上），带压到草带防踩水
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#638256', '#458361', '#4a8061'],
            fx: { kind: 'bubble', colors: [0xb3e5fc, 0xe1f5fe], size: [2, 4] }   // 水泡
        },
        'xianxia-desert': {
            // 沙漠：出生点（水井+棕榈）→ 中段（石柱+狮身像）→ BOSS 区（神殿）
            segments: ['Images/qstyle/map-desert-1.webp', 'Images/qstyle/map-desert-2.webp', 'Images/qstyle/map-desert-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#bc9346', '#b88e44', '#bc974c'],
            fx: { kind: 'sand',   colors: [0xffe082, 0xffd54f], size: [2, 3.5] }   // 沙尘
        },
        'xianxia-cave': {
            // 洞穴：出生点（洞口+篝火）→ 中段（水晶+水潭）→ BOSS 区（魔像祭坛）。碗状构图
            segments: ['Images/qstyle/map-cave-1.webp', 'Images/qstyle/map-cave-2.webp', 'Images/qstyle/map-cave-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#263a4e', '#2b3e4c', '#233845'],
            fx: { kind: 'spark',  colors: [0xce93d8, 0xb39ddb, 0x80deea], size: [2, 4] }   // 晶尘
        },
        'xianxia-heaven': {
            // 仙境：出生点（云桥+仙树）→ 中段（莲花台+仙殿）→ BOSS 区（天门）。地面云海几乎纯白
            segments: ['Images/qstyle/map-heaven-1.webp', 'Images/qstyle/map-heaven-2.webp', 'Images/qstyle/map-heaven-3.webp'],
            walk: { yMin: 0.70, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#bbbcb8', '#bebcb5', '#babbb7'],
            fx: { kind: 'spark',  colors: [0xfff59d, 0xffffff, 0xffe082], size: [2.5, 4.5] }   // 仙光
        },
        'xianxia-volcano': {
            // 火山：出生点（熔岩窟+石像）→ 中段（熔岩河+水晶）→ BOSS 区（魔像熔殿）。第 1 段岩浆台面到 y≈0.62，可行走带下移
            segments: ['Images/qstyle/map-volcano-1.webp', 'Images/qstyle/map-volcano-2.webp', 'Images/qstyle/map-volcano-3.webp'],
            walk: { yMin: 0.63, yMax: 0.97 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#453737', '#444441', '#463832'],
            fx: { kind: 'ember',  colors: [0xff7043, 0xffab40, 0xffe082], size: [2.5, 4.5] }   // 火星
        },
        'xianxia-beach': {
            // 海滩：出生点（小船+棕榈）→ 中段（码头+灯笼）→ BOSS 区（珊瑚拱门）
            segments: ['Images/qstyle/map-beach-1.webp', 'Images/qstyle/map-beach-2.webp', 'Images/qstyle/map-beach-3.webp'],
            walk: { yMin: 0.76, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#c3b89c', '#c1b699', '#c0b492'],
            fx: { kind: 'bubble', colors: [0xb3e5fc, 0xffffff, 0x80deea], size: [2, 4] }   // 水泡/浪花
        },
        'xianxia-plains': {
            // 平原：出生点（帐篷+花车）→ 中段（图腾柱）→ BOSS 区（兽骨图腾）
            segments: ['Images/qstyle/map-plains-1.webp', 'Images/qstyle/map-plains-2.webp', 'Images/qstyle/map-plains-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#698524', '#758638', '#65782a'],
            fx: { kind: 'leaf',   colors: [0xfff59d, 0xffcc80, 0xc5e1a5], size: [3, 5] }   // 花瓣/草屑
        },
        'xianxia-canyon': {
            // 峡谷：出生点（吊桥）→ 中段（蘑菇石+石门）→ BOSS 区（巨鹰神殿）。碗状构图
            segments: ['Images/qstyle/map-canyon-1.webp', 'Images/qstyle/map-canyon-2.webp', 'Images/qstyle/map-canyon-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#6a311f', '#793723', '#753524'],
            fx: { kind: 'sand',   colors: [0xffcc80, 0xffab91, 0xe6ee9c], size: [2.5, 4] }   // 沙尘/红叶屑
        },

        /* ==================== 第四批：新世界 15 图（2026-12-27 接入） ====================
         * 主题文件名 = map-{主题}-1/2/3.webp（全部在库）；minimap 色 = 段图行走带（y 0.58~0.96）
         * 实测均色压暗 78%（与主岛同法）；fx 缺省（dust），后续按图补充。
         */
        'donghai-haiwu': {
            // 外滩渔村 → 雾中林带 → 雾隐龙巢（青灰雾基调）
            segments: ['Images/qstyle/map-haiwu-1.webp', 'Images/qstyle/map-haiwu-2.webp', 'Images/qstyle/map-haiwu-3.webp'],
            walk: { yMin: 0.74, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#76938a', '#789790', '#7a938f']
        },
        'donghai-shanhu': {
            // 珊瑚花园 → 珠贝崖 → 脊顶龙柱（暖橙基调）
            segments: ['Images/qstyle/map-shanhu-1.webp', 'Images/qstyle/map-shanhu-2.webp', 'Images/qstyle/map-shanhu-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#b1a38d', '#bba895', '#bbac9a']
        },
        'donghai-chenxing': {
            // 沟口沉星滩 → 幽光深带 → 沉星古船（幽蓝基调）
            segments: ['Images/qstyle/map-chenxing-1.webp', 'Images/qstyle/map-chenxing-2.webp', 'Images/qstyle/map-chenxing-3.webp'],
            walk: { yMin: 0.72, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#203347', '#1f3041', '#21303e']
        },
        'donghai-luogong': {
            // 宫门螺道 → 明珠殿廊 → 螺宫王座（银白基调）
            segments: ['Images/qstyle/map-luogong-1.webp', 'Images/qstyle/map-luogong-2.webp', 'Images/qstyle/map-luogong-3.webp'],
            walk: { yMin: 0.72, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#b4b19d', '#b4b0a1', '#b5b4a4']
        },
        'donghai-guixu': {
            // 白骨珊瑚滩 → 沉船墓地 → 海眼之心（墨绿基调）
            segments: ['Images/qstyle/map-guixu-1.webp', 'Images/qstyle/map-guixu-2.webp', 'Images/qstyle/map-guixu-3.webp'],
            walk: { yMin: 0.72, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#4b554d', '#4c544f', '#4f5b53']
        },
        'donghai-mingbo': {
            // 墟市残骸 → 龙骨长廊 → 龙墟深渊（墨蓝基调）
            segments: ['Images/qstyle/map-mingbo-1.webp', 'Images/qstyle/map-mingbo-2.webp', 'Images/qstyle/map-mingbo-3.webp'],
            walk: { yMin: 0.70, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#645c63', '#60555c', '#61585c']
        },
        'jiuyou-wangchuan': {
            // 忘川溪径 → 落花潭 → 川源古井（黛青基调）
            segments: ['Images/qstyle/map-wangchuan-1.webp', 'Images/qstyle/map-wangchuan-2.webp', 'Images/qstyle/map-wangchuan-3.webp'],
            walk: { yMin: 0.76, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#8aa281', '#86a58a', '#89a083']
        },
        'jiuyou-mingze': {
            // 泽缘栈道 → 冥林深处 → 祭坛遗址（紫灰基调）
            segments: ['Images/qstyle/map-mingze-1.webp', 'Images/qstyle/map-mingze-2.webp', 'Images/qstyle/map-mingze-3.webp'],
            walk: { yMin: 0.72, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#373b3d', '#363d3e', '#43484b']
        },
        'jiuyou-youying': {
            // 萤火滩 → 萤竹林 → 谷底萤渊（萤绿基调）
            segments: ['Images/qstyle/map-youying-1.webp', 'Images/qstyle/map-youying-2.webp', 'Images/qstyle/map-youying-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#8e9f7d', '#849d74', '#819772']
        },
        'jiuyou-fengdu': {
            // 鬼门关道 → 黄泉街市 → 天子殿墟（暗金基调）
            segments: ['Images/qstyle/map-fengdu-1.webp', 'Images/qstyle/map-fengdu-2.webp', 'Images/qstyle/map-fengdu-3.webp'],
            walk: { yMin: 0.68, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#5a5860', '#56555f', '#4f505c']
        },
        'jiuyou-lunhui': {
            // 渡台码头 → 经幡海径 → 轮回镜湖（静蓝基调）
            segments: ['Images/qstyle/map-lunhui-1.webp', 'Images/qstyle/map-lunhui-2.webp', 'Images/qstyle/map-lunhui-3.webp'],
            walk: { yMin: 0.72, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#9db2b2', '#9db5b9', '#9cb7b9']
        },
        'jiuyou-jiuyou': {
            // 冥河滩 → 冥骨回廊 → 九幽王庭（紫金基调）
            segments: ['Images/qstyle/map-jiuyou-1.webp', 'Images/qstyle/map-jiuyou-2.webp', 'Images/qstyle/map-jiuyou-3.webp'],
            walk: { yMin: 0.76, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#857474', '#897676', '#8f7a71']
        },
        'starry-huangquan': {
            // 落魂坡 → 望乡崖 → 天门古渡（金青基调）
            segments: ['Images/qstyle/map-huangquan-1.webp', 'Images/qstyle/map-huangquan-2.webp', 'Images/qstyle/map-huangquan-3.webp'],
            walk: { yMin: 0.74, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#8d9381', '#8f9180', '#929384']
        },
        'starry-tianshu': {
            // 星砧广场 → 浑天回廊 → 天枢殿顶（银蓝基调）
            segments: ['Images/qstyle/map-tianshu-1.webp', 'Images/qstyle/map-tianshu-2.webp', 'Images/qstyle/map-tianshu-3.webp'],
            walk: { yMin: 0.70, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#93a09e', '#91a1a0', '#889c9d']
        },
        'starry-yinhe': {
            // 星槎码头 → 银涛栈桥 → 龙伯钓台（银白基调）
            segments: ['Images/qstyle/map-yinhe-1.webp', 'Images/qstyle/map-yinhe-2.webp', 'Images/qstyle/map-yinhe-3.webp'],
            walk: { yMin: 0.74, yMax: 0.96 },
            heroH: { far: 0.13, near: 0.24 },
            minimap: ['#b1b6ad', '#afb3aa', '#acb3ac']
        }
    };

    const HERO_ART = {
        male: [1, 2, 3, 4, 5].map(i => `Images/qstyle/male-${i}-cut.webp`),
        female: [1, 2, 3, 4, 5].map(i => `Images/qstyle/female-${i}-cut.webp`)
    };
    // S8-B 姿势立绘（40 张 = 10 角色 × 4 姿势）：heroUrl(game, pose) 按 HERO_POSES 校验姿势名
    const HERO_POSES = ['run', 'attack', 'cast', 'hit'];
    // 按 enemyTypes[].id 索引；缺失则显示几何占位。文件名 = docs/art.md 里的 enemy-{拼音}（由 scripts/art/gen_enemy_art.py 生成，勿手改）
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
        wind_demon: 'Images/qstyle/enemy-fengmo-cut.webp',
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
        yuanshi_tianzun: 'Images/qstyle/enemy-yuanshitianzun-cut.webp',
        haiwuyao: 'Images/qstyle/enemy-haiwuyao-cut.webp',
        luoyanyao: 'Images/qstyle/enemy-luoyanyao-cut.webp',
        wuyinlongjun: 'Images/qstyle/enemy-wuyinlongjun-cut.webp',
        shanhujing: 'Images/qstyle/enemy-shanhujing-cut.webp',
        bibojiao: 'Images/qstyle/enemy-bibojiao-cut.webp',
        xingjingyouzai: 'Images/qstyle/enemy-xingjingyouzai-cut.webp',
        yuanlinjiao: 'Images/qstyle/enemy-yuanlinjiao-cut.webp',
        youyingshuimu: 'Images/qstyle/enemy-youyingshuimu-cut.webp',
        mingbojiaowei: 'Images/qstyle/enemy-mingbojiaowei-cut.webp',
        luogongshouwei: 'Images/qstyle/enemy-luogongshouwei-cut.webp',
        luogonglaolong: 'Images/qstyle/enemy-luogonglaolong-cut.webp',
        guixushihunshou: 'Images/qstyle/enemy-guixushihunshou-cut.webp',
        guixuzhizhu: 'Images/qstyle/enemy-guixuzhizhu-cut.webp',
        mingbolongyi: 'Images/qstyle/enemy-mingbolongyi-cut.webp',
        mingbolaolong: 'Images/qstyle/enemy-mingbolaolong-cut.webp',
        wangchuannihun: 'Images/qstyle/enemy-wangchuannihun-cut.webp',
        mingzewumei: 'Images/qstyle/enemy-mingzewumei-cut.webp',
        youmingdenghun: 'Images/qstyle/enemy-youmingdenghun-cut.webp',
        jingzhonghanmei: 'Images/qstyle/enemy-jingzhonghanmei-cut.webp',
        mingzewuhou: 'Images/qstyle/enemy-mingzewuhou-cut.webp',
        youyingguihuo: 'Images/qstyle/enemy-youyingguihuo-cut.webp',
        wanyingzhimu: 'Images/qstyle/enemy-wanyingzhimu-cut.webp',
        fengduguizu: 'Images/qstyle/enemy-fengduguizu-cut.webp',
        fengdupanguan: 'Images/qstyle/enemy-fengdupanguan-cut.webp',
        zhiqiantongzi: 'Images/qstyle/enemy-zhiqiantongzi-cut.webp',
        fengdugujiang: 'Images/qstyle/enemy-fengdugujiang-cut.webp',
        fengdugudi: 'Images/qstyle/enemy-fengdugudi-cut.webp',
        lunhuishouwangzhe: 'Images/qstyle/enemy-lunhuishouwangzhe-cut.webp',
        minghemojiao: 'Images/qstyle/enemy-minghemojiao-cut.webp',
        jiuyouzhizhu: 'Images/qstyle/enemy-jiuyouzhizhu-cut.webp',
        bianhuayao: 'Images/qstyle/enemy-bianhuayao-cut.webp',
        huangquanshiyong: 'Images/qstyle/enemy-huangquanshiyong-cut.webp',
        huangquanyinluren: 'Images/qstyle/enemy-huangquanyinluren-cut.webp',
        mamianxunshi: 'Images/qstyle/enemy-mamianxunshi-cut.webp',
        wangxiangtaizhu: 'Images/qstyle/enemy-wangxiangtaizhu-cut.webp',
        xingguankuilei: 'Images/qstyle/enemy-xingguankuilei-cut.webp',
        tianlangzai: 'Images/qstyle/enemy-tianlangzai-cut.webp',
        xingshayao: 'Images/qstyle/enemy-xingshayao-cut.webp',
        liangtianchiling: 'Images/qstyle/enemy-liangtianchiling-cut.webp',
        huntianyiyao: 'Images/qstyle/enemy-huntianyiyao-cut.webp',
        tianshuxingjun: 'Images/qstyle/enemy-tianshuxingjun-cut.webp',
        xingchajingling: 'Images/qstyle/enemy-xingchajingling-cut.webp',
        yinhebuduya: 'Images/qstyle/enemy-yinhebuduya-cut.webp',
        xingjinduwei: 'Images/qstyle/enemy-xingjinduwei-cut.webp',
        xingaozai: 'Images/qstyle/enemy-xingaozai-cut.webp',
        yintaofuren: 'Images/qstyle/enemy-yintaofuren-cut.webp',
        yinhelongbo: 'Images/qstyle/enemy-yinhelongbo-cut.webp',
        ore_monster: 'Images/qstyle/enemy-kuangshiguai-cut.webp',
        miner_ghost: 'Images/qstyle/enemy-kuanggongyouling-cut.webp',
        flower_fairy: 'Images/qstyle/enemy-huaxianzi-cut.webp',
        iron_armor_beast: 'Images/qstyle/enemy-tiejiashou-cut.webp',
        ore_demon: 'Images/qstyle/enemy-kuangshimo-cut.webp',
        lava_monster: 'Images/qstyle/enemy-rongyanguai-cut.webp',
        xinmo: 'Images/qstyle/enemy-xinmo-cut.webp',
        huanying: 'Images/qstyle/enemy-huanying-cut.webp',
        daozhang: 'Images/qstyle/enemy-daozhang-cut.webp',
        miwangzhiling: 'Images/qstyle/enemy-miwangzhiling-cut.webp',
        elite_stone_giant: 'Images/qstyle/enemy-shijuren-cut.webp',
        millennial_tree_demon: 'Images/qstyle/enemy-qiannianshuyao-cut.webp',
        lava_giant: 'Images/qstyle/enemy-rongyanjuren-cut.webp',
        xinmohuashen: 'Images/qstyle/enemy-xinmohuashen-cut.webp'
    };

    // 怪物立绘：按 enemyTypes[].id 查（读 QArt.ENEMY_ART，替换表立即生效）；info 可能是 enemyTypes 行 / 战斗壳 metadata / 带 metadata.info 的对象
    function enemyUrl(info) {
        const id = info && (info.id || (info.baseName && info.id) || (info.metadata && info.metadata.info && info.metadata.info.id));
        const t = QArt.ENEMY_ART;
        return (id && t && t[id]) || null;
    }

    // 战斗技能栏图标（A1）：Q 版绿幕抠图 skill-{imageId}-cut.webp ×25（2026-12-19）。
    // imageId = realmSkills[].baseImageId（1..24，按树 type：攻 1/5/9/13/17/21、防 2/6/10/14/18/22、恢复 3/7/11/15/19/23、特殊 4/8/12/16/20/24），0 = 普攻。
    // （P2 修 2026-12-23：下面逐条注释按 game-metadata.js 的树 type 重标——旧注释按 id 排列猜类型，大面积标错。）
    // 没登记的回退旧 Images/skill-N.jpg（黑底水印，全部登记后可删）
    const SKILL_ART = {
        0: 'Images/qstyle/skill-0-cut.webp',      // 普攻（白色圆牌 + 横剑）
        1: 'Images/qstyle/skill-1-cut.webp',      // 攻击 · 重击（青铜飞剑剑气）
        2: 'Images/qstyle/skill-2-cut.webp',      // 防御 · 铁布衫
        3: 'Images/qstyle/skill-3-cut.webp',      // 恢复 · 耐力恢复（葫芦清泉）
        4: 'Images/qstyle/skill-4-cut.webp',      // 特殊 · 武者直觉
        5: 'Images/qstyle/skill-5-cut.webp',      // 攻击 · 气刃斩（燃烧大刀）
        6: 'Images/qstyle/skill-6-cut.webp',      // 防御 · 真气护盾
        7: 'Images/qstyle/skill-7-cut.webp',      // 恢复 · 回春术（灵泉）
        8: 'Images/qstyle/skill-8-cut.webp',      // 特殊 · 追风步
        9: 'Images/qstyle/skill-9-cut.webp',      // 攻击 · 玄剑诀（三柄飞剑）
        10: 'Images/qstyle/skill-10-cut.webp',    // 防御 · 灵甲术
        11: 'Images/qstyle/skill-11-cut.webp',    // 恢复 · 春风化雨（金丹）
        12: 'Images/qstyle/skill-12-cut.webp',    // 特殊 · 分身术（镜面光壁）
        13: 'Images/qstyle/skill-13-cut.webp',    // 攻击 · 紫焰掌（破甲长枪）
        14: 'Images/qstyle/skill-14-cut.webp',    // 防御 · 金光护体
        15: 'Images/qstyle/skill-15-cut.webp',    // 恢复 · 涅槃之光（清心莲）
        16: 'Images/qstyle/skill-16-cut.webp',    // 特殊 · 丹火焚天（八卦阵盘）
        17: 'Images/qstyle/skill-17-cut.webp',    // 攻击 · 寂灭一击（雷剑）
        18: 'Images/qstyle/skill-18-cut.webp',    // 防御 · 五行神护
        19: 'Images/qstyle/skill-19-cut.webp',    // 恢复 · 彩羽凰涅槃（九转金丹）
        20: 'Images/qstyle/skill-20-cut.webp',    // 特殊 · 神识感应（龙鳞甲）
        21: 'Images/qstyle/skill-21-cut.webp',    // 攻击 · 鸿蒙紫气（万剑归宗）
        22: 'Images/qstyle/skill-22-cut.webp',    // 防御 · 混沌神盾
        23: 'Images/qstyle/skill-23-cut.webp',    // 恢复 · 天道神佑（不坏金身）
        24: 'Images/qstyle/skill-24-cut.webp'     // 特殊 · 万象归一（太极图）
    };
    function skillUrl(imageId) {
        return (imageId != null && SKILL_ART[imageId]) || `Images/skill-${imageId == null ? 1 : imageId}.jpg`;
    }

    // HUD 资源胶囊（B10）：key = index.html 里 `.hud-pill[data-art]` 的值；没登记的 FA 原样顶着
    const HUD_ART = {
        'res-spirit-stone': 'Images/qstyle/res-spirit-stone-cut.webp',
        'res-herb': 'Images/qstyle/res-herb-cut.webp',
        'res-iron': 'Images/qstyle/res-iron-cut.webp',
        'res-breakthrough': 'Images/qstyle/res-breakthrough-cut.webp',
        'res-jade': 'Images/qstyle/res-jade-cut.webp',
        'res-power': 'Images/qstyle/res-power-cut.webp',
    };
    function hudUrl(key) {
        return (key && HUD_ART[key]) || null;
    }

    // 货币 / 资源通用小图（2026-12-29）：弹窗价签 / 余额条 / 奖励行里的仙玉 / 灵石 / 玄铁图标。
    // 单一来源复用 HUD_ART（res-{key}-cut.webp 同一套磁盘文件，B10 已出图）；key 不带 res- 前缀。
    // 语义对齐 HUD 兜底 FA：仙玉 fa-gem / 灵石 fa-coins / 玄铁 fa-cubes——别再把灵石写成 fa-gem（仙玉）。
    // 没挂 QArt（Node / 单测）或 key 没登记 → 直接返回 FA 字形，调用方零分支。
    function resIconImg(key, faIcon) {
        const url = (key && HUD_ART['res-' + key]) || null;
        if (!url) return `<i class="fa ${faIcon}"></i>`;
        return `<img class="q-res-img" src="${url}" alt="" data-fa="<i class='fa ${faIcon}'></i>" onerror="this.outerHTML=this.dataset.fa">`;
    }

    // 顶部随身按钮图（B9，沿用 DOCK_ART 命名）：key = index.html 里 `.hud-top-btn` 的 id。出一张登记一行；没登记 → FA 原样顶着（_applyDockArt 不注入 img）。
    // 'dock-attack-btn' 是 2026-12-20 前底部 dock 攻击按钮的旧图 404 后 img 自删（图未生成时的降级路径），FA 顶着。
    const DOCK_ART = {
        'open-inventory-btn':    'Images/qstyle/dock-inventory-cut.webp',
        'skill-config-btn':      'Images/qstyle/dock-skill-tree-cut.webp',      // 2026-12-29 改名：技能装备配置入口（复用原技能树图：功法书）
        'pet-manage-btn':        'Images/qstyle/dock-pet-manage-cut.webp',
        'auto-battle-btn':       'Images/qstyle/dock-auto-battle-cut.webp',
        'breakthrough-hud-btn':  'Images/qstyle/dock-breakthrough-cut.webp',    // 2026-12-29 出图接入（绿幕抠图走 scripts/art/build_assets.py dock-breakthrough）
        // 'dock-attack-btn':    'Images/qstyle/dock-attack-cut.webp',          // 2026-12-20 起攻击按钮改 FA 双剑（敌人身旁），旧图停用
    };
    function dockUrl(btnId) {
        return (btnId && DOCK_ART[btnId]) || null;
    }

    // 技能 / 命中特效贴图（docs/art.md §4.9）：key = SkillFx.SKILL_FX[].fxKey / battle2d.js 命中特效链路写死的 key。
    // 第一批 7 张（slash / burst / pillar / ring / aura / array / sparkle）场景就绪时预热前 4 张命中用的；第二批 6 张按需加载。
    const FX_ART = {
        'fx-slash':       'Images/qstyle/fx-slash-cut.webp',
        'fx-burst':       'Images/qstyle/fx-burst-cut.webp',
        'fx-pillar':      'Images/qstyle/fx-pillar-cut.webp',
        'fx-ring':        'Images/qstyle/fx-ring-cut.webp',
        'fx-aura':        'Images/qstyle/fx-aura-cut.webp',
        'fx-array':       'Images/qstyle/fx-array-cut.webp',
        'fx-sparkle':     'Images/qstyle/fx-sparkle-cut.webp',
        'fx-clone':       'Images/qstyle/fx-clone-cut.webp',
        'fx-fire-pillar': 'Images/qstyle/fx-fire-pillar-cut.webp',
        'fx-lotus':       'Images/qstyle/fx-lotus-cut.webp',
        'fx-taiji':       'Images/qstyle/fx-taiji-cut.webp',
        'fx-thunder':     'Images/qstyle/fx-thunder-cut.webp',
        'fx-wing':        'Images/qstyle/fx-wing-cut.webp'
    };
    function fxUrl(key) {
        return (key && FX_ART[key]) || null;
    }

    const QArt = {
        MAP_ART, MAP_ART_FALLBACK, HERO_ART, HERO_TIERS, HERO_POSES, ENEMY_ART, SKILL_ART, HUD_ART, DOCK_ART, FX_ART,
        heroGender, heroTier, heroTierOverride, effectiveHeroTier, heroUrl, heroTierUrl, enemyUrl, skillUrl, hudUrl, dockUrl, fxUrl, stageOf, petUrl, resIconImg
    };
    window.QArt = QArt;
})();
