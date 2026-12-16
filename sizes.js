// 尺寸常量模块 (sizes.js)
// 战斗场景（battle2d.js，2D）的敌人/血条尺寸，以及地图坐标基准（SKY_SIZE → GROUND_Y / PLAYER_BOUNDARY）。
// 探险地图已是 2D 卷轴（qmap.js），战斗场景也已是 2D 立绘（battle2d.js）；3D 地形/树木/建筑/边界障碍的尺寸常量已删除。
// 基准：玩家高度约2单位 ≈ 1.7米，1单位 ≈ 0.85米

const SIZES = {
    // ========== 敌人基准尺寸（普通级 = 1倍）==========
    // 精英 = 基准 × 1.25，Boss = 基准 × 1.5
    // ========== 四足兽类（狼、熊、豹、狮、牛、鹿）==========
    QUAD_BODY_WIDTH: 0.8,      // 身体宽度（左右）
    QUAD_BODY_HEIGHT: 0.7,     // 身体高度（上下）
    QUAD_BODY_LENGTH: 1.6,     // 身体长度（前后）
    QUAD_HEAD_SIZE: 0.5,       // 头部大小
    QUAD_LEG_HEIGHT: 0.5,      // 腿高
    QUAD_LEG_RADIUS: 0.1,      // 腿粗
    QUAD_TAIL_LENGTH: 0.8,     // 尾巴长度
    QUAD_EYE_SIZE: 0.08,       // 眼睛大小

    // ========== 蛇虫类（蛇、蜥蜴、虫、蠕虫、蚯蚓）==========
    SERPENT_BODY_RADIUS: 0.2,  // 身体粗细
    SERPENT_LENGTH: 2.5,       // 身体长度
    SERPENT_HEAD_SIZE: 0.35,   // 头部大小
    SERPENT_EYE_SIZE: 0.06,    // 眼睛大小

    // ========== 飞行类（雕、鹰、鹤、凤凰、蝙蝠）==========
    BIRD_BODY_WIDTH: 0.4,
    BIRD_BODY_HEIGHT: 0.35,
    BIRD_BODY_LENGTH: 0.8,
    BIRD_HEAD_SIZE: 0.3,
    BIRD_WING_WIDTH: 2.0,      // 翅膀展幅
    BIRD_WING_HEIGHT: 0.05,    // 翅膀厚度
    BIRD_BEAK_SIZE: 0.15,      // 喙
    BIRD_EYE_SIZE: 0.06,

    // ========== 飞行敌人高度 ==========
    BIRD_MIN_HEIGHT: 8,       // 最低飞行高度（相对地面）
    BIRD_MAX_HEIGHT: 25,      // 最高飞行高度（相对地面）
    FLY_COLLISION_THRESHOLD: 28, // 飞行碰撞垂直检测阈值

    // ========== 水生类（鱼、蟹、虾、龟、蛟、鲛人）==========
    AQUA_BODY_WIDTH: 0.6,
    AQUA_BODY_HEIGHT: 0.5,
    AQUA_BODY_LENGTH: 1.4,
    AQUA_HEAD_SIZE: 0.4,
    AQUA_FIN_WIDTH: 0.8,       // 鳍/爪展幅
    AQUA_EYE_SIZE: 0.06,

    // ========== 人形类（人、仙、将、天女、游侠）==========
    HUMANOID_BODY_WIDTH: 0.5,
    HUMANOID_BODY_HEIGHT: 1.2,
    HUMANOID_HEAD_SIZE: 0.35,
    HUMANOID_ARM_LENGTH: 0.8,
    HUMANOID_ARM_RADIUS: 0.08,
    HUMANOID_LEG_HEIGHT: 0.7,
    HUMANOID_LEG_RADIUS: 0.1,
    HUMANOID_EYE_SIZE: 0.06,

    // ========== 植物/树类（树精、花妖、藤蔓、仙人掌）==========
    PLANT_TRUNK_RADIUS: 0.3,
    PLANT_TRUNK_HEIGHT: 1.5,
    PLANT_CROWN_SIZE: 1.0,     // 树冠/花冠大小
    PLANT_EYE_SIZE: 0.1,

    // ========== 岩石/巨人类（石怪、岩怪、巨人）==========
    GOLEM_BODY_WIDTH: 1.0,
    GOLEM_BODY_HEIGHT: 1.5,
    GOLEM_HEAD_SIZE: 0.6,
    GOLEM_ARM_LENGTH: 1.0,
    GOLEM_ARM_RADIUS: 0.2,
    GOLEM_LEG_HEIGHT: 0.6,
    GOLEM_LEG_RADIUS: 0.25,
    GOLEM_EYE_SIZE: 0.12,

    // ========== 幽灵/元素类（幽灵、暗影、火灵、风）==========
    GHOST_BODY_SIZE: 0.8,      // 球体大小
    GHOST_TAIL_LENGTH: 1.0,    // 下飘尾迹
    GHOST_EYE_SIZE: 0.1,

    // ========== 敌人等级缩放 ==========
    ENEMY_SCALE_NORMAL: 1,
    ENEMY_SCALE_ELITE: 1.25,
    ENEMY_SCALE_BOSS: 1.5,

    // ========== 敌人血条高度（按类别，相对于敌人模型原点）==========
    // 高度 = 模型最高点 + 0.3 间距，避免与模型重叠
    HEALTH_BAR_Y_HUMANOID: 2.6,   // 人形：头顶(2.25) + 0.35
    HEALTH_BAR_Y_QUAD: 1.5,       // 四足兽：头顶(1.2) + 0.3
    HEALTH_BAR_Y_BIRD: 2.0,       // 飞行类：头顶(1.6) + 0.4
    HEALTH_BAR_Y_SERPENT: 0.8,    // 蛇虫类：头顶(0.35) + 0.45
    HEALTH_BAR_Y_AQUA: 1.0,       // 水生类：头顶(0.6) + 0.4
    HEALTH_BAR_Y_PLANT: 3.2,      // 植物类：树冠(2.5) + 0.7
    HEALTH_BAR_Y_GOLEM: 3.1,      // 岩石巨人：头顶(2.7) + 0.4
    HEALTH_BAR_Y_GHOST: 1.9,      // 幽灵类：头顶(1.5) + 0.4

    // ========== 玩家尺寸参考 ==========
    // 玩家总高度约2单位
    PLAYER_HEIGHT: 2,

    // ========== 地图坐标基准 ==========
    SKY_SIZE: 250,                // 唯一基准值；GROUND_Y / PLAYER_BOUNDARY 在文件末尾从此派生

    // ========== 移动速度（qmap 键盘用；点击速度由立绘高度与 pxPerUnit 推导） ==========
    FLY_SPEED: 0.5,               // 键盘飞行速度（5倍）
    DOUBLE_CLICK_THRESHOLD: 300,  // 双击检测阈值（毫秒）

    // ========== 碰撞检测 ==========
    COLLISION_THRESHOLD: 1.0,     // 敌人碰撞触发距离
    DETECTION_RANGE: 5.0,         // 敌人信息显示范围

    // ========== 背包系统 ==========
    MAX_INVENTORY_SIZE: 400,      // 背包最大容量（格）- 每种装备类型50格 × 8类型
    INVENTORY_PAGE_SIZE: 50,      // 每页显示物品数量
};

// ========== 从 SKY_SIZE 派生 ==========
// SKY_SIZE 是 3D 时代的天空盒尺寸，现在是地图坐标的唯一基准：GROUND_Y（地面 y）和 PLAYER_BOUNDARY（可行走半宽，
// qmap 用它换算像素/单位）都从它派生。改 SKY_SIZE 等比缩放整张地图。
(function() {
    const S = SIZES.SKY_SIZE;
    SIZES.GROUND_Y = -S / 10;
    SIZES.PLAYER_BOUNDARY = Math.round(S * 0.47);
})();

// 获取敌人血条Y高度（按类别）
SIZES.getHealthBarY = function(category) {
    const map = {
        'HUMANOID': SIZES.HEALTH_BAR_Y_HUMANOID,
        'QUAD': SIZES.HEALTH_BAR_Y_QUAD,
        'BIRD': SIZES.HEALTH_BAR_Y_BIRD,
        'SERPENT': SIZES.HEALTH_BAR_Y_SERPENT,
        'AQUA': SIZES.HEALTH_BAR_Y_AQUA,
        'PLANT': SIZES.HEALTH_BAR_Y_PLANT,
        'GOLEM': SIZES.HEALTH_BAR_Y_GOLEM,
        'GHOST': SIZES.HEALTH_BAR_Y_GHOST,
    };
    return map[category] || SIZES.HEALTH_BAR_Y_HUMANOID; // 默认人形高度
};

// 如果在Node.js环境中，导出模块
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SIZES;
}
