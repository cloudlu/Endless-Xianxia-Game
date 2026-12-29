// map-nav.js — 探险场景·移动 / 寻路 / 碰撞（2026-12-29 自 map.js 单体拆出，TODO L116；行为零变化）
// 分工：movePlayerTo（点击行走的 rAF 主循环）、A* 寻路（findPath）、感知距离（_dist：2D 卷轴按
//       pxPerUnit 换算）、障碍碰撞（checkCollision / getValidPosition / registerObstacle，脚底椭圆 zScale）。
// 依赖：map.js 先加载；跨文件只走原型方法（this.findPath / this._dist 等）；模块常量
//       OBSTACLE_Z_SCALE 只在本文件使用。攻击接近距离（APPROACH_DISTANCE / attackRangeFor）留在 map.js。
// 两点间的"感知距离"，返回 x 单位尺度。
// 3D 场景 = 欧氏距离（单位）。
// 2D 卷轴（qmap）：x 24px/单位、z 1.85px/单位，z 方向在屏幕上被压缩 13×——用欧氏距离会误判：
// 玩家站在下排怪的"正前方"（屏幕上贴着），z 差 80 单位 → 欧氏 80 远超阈值 → 碰不到；只有 z 几乎相等时才准。
// qmap 在 mapScene 上挂 pxPerUnitX / pxPerUnitZ，这里把 x、z 各自换算成像素后取 hypot，再除回 pxPerUnitX
// （阈值 COLLISION_THRESHOLD 等都是按 x 单位定的，不用改）。
// zScale：z 分量的放大系数。障碍推挤 / 寻路传 > 1：立绘是竖长的（高 ≈ 1.3× 宽），玩家可以走到怪的身后
// （zIndex 画在怪后面），只有踩到"脚底"附近才算碰上；不放大则两排怪的障碍在 z 方向连成一堵墙，玩家绕不过去。
EndlessCultivationGame.prototype._dist = function(ax, az, bx, bz, zScale) {
    const dx = ax - bx, dz = az - bz;
    const b3d = this.mapScene;
    if (!b3d || !b3d.pxPerUnitX || !b3d.pxPerUnitZ) return Math.sqrt(dx * dx + dz * dz);
    return Math.hypot(dx * b3d.pxPerUnitX, dz * b3d.pxPerUnitZ * (zScale || 1)) / b3d.pxPerUnitX;
};

// 障碍推挤 / 寻路用的距离（脚底椭圆：z 方向只挡脚底附近）
const OBSTACLE_Z_SCALE = 2.2;

// 移动玩家到指定位置（通用移动函数）
EndlessCultivationGame.prototype.movePlayerTo = function(targetPos, onArrival, forceSpeed) {
    if (!this.mapScene || !this.mapScene.player) return;

    // 任何来源的移动都取消「正在走过去攻击 / 自动走向下一章」（_attackTarget / advanceAutoHuntChapter 调完再置回 true）
    this._attackWalking = false;
    this._autoAdvanceWalking = false;

    // 取消之前的点击移动
    if (this.moveAnimationId) {
        cancelAnimationFrame(this.moveAnimationId);
        this.moveAnimationId = null;
    }

    const playerPos = this.mapScene.player.position;
    
    // 限制目标位置在地图范围内
    const boundary = this.mapScene.PLAYER_BOUNDARY;
    targetPos.x = Math.max(-boundary, Math.min(boundary, targetPos.x));
    targetPos.z = Math.max(-boundary, Math.min(boundary, targetPos.z));

    // 计算移动距离（三维欧氏距离，与原 Babylon.Vector3.Distance 一致）
    const distance = Math.hypot(targetPos.x - playerPos.x, targetPos.y - playerPos.y, targetPos.z - playerPos.z);

    // 如果距离太近，直接完成
    if (distance <= 0.3) {
        if (typeof onArrival === 'function') onArrival();
        return;
    }

    // A* 寻路
    const path = this.findPath(playerPos.x, playerPos.z, targetPos.x, targetPos.z);
    let waypointIndex = 0;

    // 确定速度
    const moveSpeed = forceSpeed ||
        (this.isFlying ? this.mapScene.FLY_CLICK_SPEED :
         this.movementMode === 'run' ? this.mapScene.RUN_CLICK_SPEED :
         this.mapScene.WALK_CLICK_SPEED);

    this.isMoving = true;
    const ARRIVAL_THRESHOLD = 0.5;
    let lastTime = performance.now();

    const step = (currentTime) => {
        // 检查是否在战斗中，如果是则停止移动
        if (this.transientState.battle.inBattle) {
            this.isMoving = false;
            this.moveAnimationId = null;
            return;
        }

        if (!this.mapScene || !this.mapScene.player) {
            this.isMoving = false;
            return;
        }

        const dt = Math.min((currentTime - lastTime) / 1000, 0.1);
        lastTime = currentTime;

        const currentPos = this.mapScene.player.position;

        // 找到最近的未到达路径点
        while (waypointIndex < path.length - 1) {
            const wpDist = Math.sqrt(
                Math.pow(path[waypointIndex].x - currentPos.x, 2) +
                Math.pow(path[waypointIndex].z - currentPos.z, 2)
            );
            if (wpDist < ARRIVAL_THRESHOLD) {
                waypointIndex++;
            } else {
                break;
            }
        }

        // 朝当前路径点移动
        const target = path[waypointIndex] || path[path.length - 1];
        const dx = target.x - currentPos.x;
        const dz = target.z - currentPos.z;
        const remaining = Math.sqrt(dx * dx + dz * dz);

        // 到达最终目标
        if (remaining < ARRIVAL_THRESHOLD && waypointIndex >= path.length - 1) {
            this.isMoving = false;
            this.moveAnimationId = null;
            if (typeof onArrival === 'function') onArrival();
            return;
        }

        const dirX = dx / remaining;
        const dirZ = dz / remaining;

        // 更新角色朝向
        this.mapScene.player.rotation.y = Math.atan2(dx, dz);

        // 计算期望位置（每步不超过路径点间距，且不超过剩余距离——否则低帧率时会越过路径点来回振荡，永远到不了）
        // S8.2 easeOut 减速到位：最后 3 单位内位移线性衰减到 35%——到达时滑行渐停，不再「急刹车」
        const stepDist = Math.min(moveSpeed * dt, remaining) * (0.35 + 0.65 * Math.min(1, remaining / 3));
        let desiredX = currentPos.x + dirX * stepDist;
        let desiredZ = currentPos.z + dirZ * stepDist;

        // 边界限制
        desiredX = Math.max(-boundary, Math.min(boundary, desiredX));
        desiredZ = Math.max(-boundary, Math.min(boundary, desiredZ));

        // 直接移动（路径已规划好，无需碰撞检测）
        currentPos.x = desiredX;
        currentPos.z = desiredZ;

        // 更新摄像机
        if (this.mapScene.camera) {
            this.mapScene.camera.setTarget(currentPos);
        }

        this.moveAnimationId = requestAnimationFrame(step);
    };

    this.moveAnimationId = requestAnimationFrame(step);
};

// ========== A* 寻路系统 ==========

// A* 寻路算法
EndlessCultivationGame.prototype.findPath = function(startX, startZ, endX, endZ) {
    if (!this.mapScene || !this.mapScene.obstacles) {
        return [{ x: endX, z: endZ }]; // 无障碍物，直接返回终点
    }

    const GRID_SIZE = 2; // 网格分辨率（每格2单位）
    const BOUNDARY = this.mapScene.PLAYER_BOUNDARY || 235;

    // 坐标转网格索引
    const toGrid = (coord) => Math.floor((coord + BOUNDARY) / GRID_SIZE);
    const toWorld = (index) => index * GRID_SIZE - BOUNDARY + GRID_SIZE / 2;

    // 检查网格点是否可通行
    const isWalkable = (gx, gz) => {
        const wx = toWorld(gx);
        const wz = toWorld(gz);
        // 边界检查
        if (wx < -BOUNDARY || wx > BOUNDARY || wz < -BOUNDARY || wz > BOUNDARY) {
            return false;
        }
        // 障碍物检查（_dist：qmap 时按屏幕像素算，否则欧氏——和 checkCollision 同一尺度，否则寻路觉得"能走"的地方实际会被推挤）
        const playerRadius = 0.5;
        for (const obs of this.mapScene.obstacles) {
            // 跳过飞行敌人（玩家在地面）
            if (obs.isFlying) continue;
            if (this._dist(wx, wz, obs.x, obs.z, OBSTACLE_Z_SCALE) < obs.radius + playerRadius + 0.3) { // 0.3安全边距
                return false;
            }
        }
        return true;
    };

    // 起点、终点网格坐标
    const startGx = toGrid(startX);
    const startGz = toGrid(startZ);
    let endGx = toGrid(endX);
    let endGz = toGrid(endZ);

    // 如果终点不可达，找最近的可达点作为A*终点，但保留原始精确终点
    if (!isWalkable(endGx, endGz)) {
        let nearestGx = null, nearestGz = null;
        for (let r = 1; r <= 5 && nearestGx === null; r++) {
            for (let dx = -r; dx <= r && nearestGx === null; dx++) {
                for (let dz = -r; dz <= r; dz++) {
                    if (Math.abs(dx) === r || Math.abs(dz) === r) {
                        if (isWalkable(endGx + dx, endGz + dz)) {
                            nearestGx = endGx + dx;
                            nearestGz = endGz + dz;
                            break;
                        }
                    }
                }
            }
        }

        if (nearestGx !== null) {
            // 使用最近可达点作为A*目标网格，但endX/endZ不变（原始精确坐标）
            endGx = nearestGx;
            endGz = nearestGz;
        } else {
            return [{ x: endX, z: endZ }];
        }
    }

    // A* 算法
    const openSet = new Map(); // key: "gx,gz", value: { g, h, f, parent }
    const closedSet = new Set();

    const key = (gx, gz) => `${gx},${gz}`;
    const heuristic = (gx, gz) => Math.abs(gx - endGx) + Math.abs(gz - endGz); // 曼哈顿距离

    openSet.set(key(startGx, startGz), { g: 0, h: heuristic(startGx, startGz), f: heuristic(startGx, startGz), parent: null, gx: startGx, gz: startGz });

    // 8方向移动
    const directions = [
        [-1, 0], [1, 0], [0, -1], [0, 1], // 上下左右
        [-1, -1], [-1, 1], [1, -1], [1, 1] // 对角线
    ];

    let iterations = 0;
    const MAX_ITERATIONS = 10000;

    while (openSet.size > 0 && iterations < MAX_ITERATIONS) {
        iterations++;

        // 找 f 值最小的节点
        let current = null;
        let currentKey = null;
        for (const [k, node] of openSet) {
            if (!current || node.f < current.f) {
                current = node;
                currentKey = k;
            }
        }

        if (current.gx === endGx && current.gz === endGz) {
            // 找到路径，回溯构建路径点
            const path = [];
            let trace = current;
            while (trace) {
                path.unshift({ x: toWorld(trace.gx), z: toWorld(trace.gz) });
                trace = trace.parent;
            }
            path[path.length - 1] = { x: endX, z: endZ }; // 精确终点
            return path;
        }

        openSet.delete(currentKey);
        closedSet.add(currentKey);

        // 扩展邻居
        for (const [dx, dz] of directions) {
            const nx = current.gx + dx;
            const nz = current.gz + dz;
            const neighborKey = key(nx, nz);

            if (closedSet.has(neighborKey)) continue;
            if (!isWalkable(nx, nz)) continue;

            // 对角线移动需要检查相邻格子
            if (dx !== 0 && dz !== 0) {
                if (!isWalkable(current.gx + dx, current.gz) || !isWalkable(current.gx, current.gz + dz)) {
                    continue; // 对角线移动被阻挡
                }
            }

            const moveCost = (dx !== 0 && dz !== 0) ? 1.414 : 1; // 对角线距离
            const g = current.g + moveCost;
            const h = heuristic(nx, nz);
            const f = g + h;

            const existing = openSet.get(neighborKey);
            if (!existing || g < existing.g) {
                // parent 存节点引用（不是坐标）：回溯要一路走到起点。以前存 {gx, gz}，trace.parent 第二跳就是 undefined，
                // 路径永远只有 2 个点（倒数第二格 + 终点）= 没有绕路，玩家直线撞障碍靠滑行兜底
                openSet.set(neighborKey, { g, h, f, parent: current, gx: nx, gz: nz });
            }
        }
    }

    console.log(`[findPath] 未找到路径，迭代${iterations}次，返回直线路径`);
    return [{ x: endX, z: endZ }];
};

// ========== 碰撞检测系统 ==========

// 检测新位置是否与障碍物碰撞
EndlessCultivationGame.prototype.checkCollision = function(newX, newZ) {
    if (!this.mapScene || !this.mapScene.obstacles) return false;

    const playerRadius = 0.5;  // 玩家碰撞半径
    const playerY = this.mapScene.player ? this.mapScene.player.position.y : 0;
    const groundY = this.mapScene.GROUND_Y;

    for (const obstacle of this.mapScene.obstacles) {
        // 飞行敌人：玩家在地面时忽略空中碰撞，反之亦然
        if (obstacle.isFlying) {
            const playerHeightAboveGround = playerY - groundY;
            if (Math.abs(playerHeightAboveGround - obstacle.height) > SIZES.FLY_COLLISION_THRESHOLD) {
                continue;
            }
        }

        const dist = this._dist(newX, newZ, obstacle.x, obstacle.z, OBSTACLE_Z_SCALE);
        const minDist = obstacle.radius + playerRadius;

        if (dist < minDist) {
            return obstacle;  // 返回碰撞的障碍物
        }
    }

    return null;  // 没有碰撞
};

// 获取新位置（如果碰撞则返回null）
EndlessCultivationGame.prototype.getValidPosition = function(newX, newZ) {
    const obstacle = this.checkCollision(newX, newZ);
    if (!obstacle) {
        return { x: newX, z: newZ };
    }

    // 有碰撞，尝试只移动X或只移动Z（滑行效果）
    const playerPos = this.mapScene.player ? this.mapScene.player.position : null;
    const currentX = playerPos ? playerPos.x : 0;
    const currentZ = playerPos ? playerPos.z : 0;

    if (!this.checkCollision(newX, currentZ)) {
        return { x: newX, z: currentZ };
    }
    if (!this.checkCollision(currentX, newZ)) {
        return { x: currentX, z: newZ };
    }

    return null;
};

// 注册障碍物
EndlessCultivationGame.prototype.registerObstacle = function(x, z, radius, type, isFlying, height) {
    if (!this.mapScene) return;
    this.mapScene.obstacles.push({ x, z, radius, type: type || 'obstacle', isFlying: !!isFlying, height: height || 0 });
};
