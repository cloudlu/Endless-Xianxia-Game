// 尺寸常量模块 (sizes.js)
// 地图坐标基准、移动速度、碰撞检测、背包容量，以及 battle2d（2D 立绘战斗）的血条尺寸。
// 探险地图是 2D 卷轴（qmap.js），战斗场景是 2D 立绘（battle2d.js）；3D 时代的模型部件 / 血条高度常量已删除。
// 基准：玩家高度约 2 单位 ≈ 1.7 米，1 单位 ≈ 0.85 米

const SIZES = {
    // ========== 地图坐标基准 ==========
    // 可行走半宽（单位）：x ∈ [−117, 117]，三等分成左 / 中 / 右三段（每段 78 单位），和 3 段背景图对齐。
    // 这是地图坐标的唯一基准：map.js 的 SPAWN_X / getZoneBounds / getSpawnX、qmap.js 的像素↔单位换算、
    // 小地图都从这里取。改这个值等比缩放整张地图（出生点、怪物布局、像素换算会一起变）。
    MAP_HALF_WIDTH: 117,

    // 地面 y（单位）。地图坐标里 y 轴是"高度"：地面在 GROUND_Y，玩家脚在地面、头顶在 GROUND_Y + PLAYER_HEIGHT。
    GROUND_Y: -25,

    // ========== 玩家尺寸 ==========
    PLAYER_HEIGHT: 2,

    // ========== 飞行敌人高度（相对地面，单位）==========
    BIRD_MIN_HEIGHT: 8,
    BIRD_MAX_HEIGHT: 25,
    FLY_COLLISION_THRESHOLD: 28,  // 飞行碰撞垂直检测阈值

    // ========== 移动速度（qmap 键盘用；点击速度由立绘高度与 pxPerUnit 推导）==========
    FLY_SPEED: 0.5,               // 键盘飞行速度（5倍）
    DOUBLE_CLICK_THRESHOLD: 300,  // 双击检测阈值（毫秒）

    // ========== 碰撞检测 ==========
    COLLISION_THRESHOLD: 1.0,     // 敌人碰撞触发距离
    DETECTION_RANGE: 5.0,         // 敌人信息显示范围

    // ========== 背包系统 ==========
    MAX_INVENTORY_SIZE: 400,      // 背包最大容量（格）- 每种装备类型50格 × 8类型
    INVENTORY_PAGE_SIZE: 50,      // 每页显示物品数量
};

// 兼容别名：PLAYER_BOUNDARY 是 3D 时代「玩家可行走边界」的名字，语义和 MAP_HALF_WIDTH 相同。
// map.js / qmap.js / dungeon.js 读 SIZES.PLAYER_BOUNDARY 或 battle3D.PLAYER_BOUNDARY；保留别名避免一次改 30 处调用点。
SIZES.PLAYER_BOUNDARY = SIZES.MAP_HALF_WIDTH;

// 如果在Node.js环境中，导出模块
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SIZES;
}
