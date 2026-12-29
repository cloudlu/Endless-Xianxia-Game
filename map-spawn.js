// map-spawn.js — 探险场景·刷怪布点（2026-12-29 自 map.js 单体拆出，TODO L116；行为零变化）
// 分工：分段布点（generateMiniMap / refreshZoneIfEmpty / _placeZoneMonsters / createEnemyDistribution / createEnemy）、
//       出生点与分段几何（SPAWN_X / getSpawnX / getZoneBounds / zoneOfX / MAP_END_X）、跨段刷新
//       （onPlayerZoneChanged / _recordMapZone）、种族池（getEnemyZonePool）。
// 依赖：map.js 先加载（本文件只往 EndlessCultivationGame.prototype 挂方法）；跨文件只走原型方法（this.xxx），
//       模块常量不跨文件使用。段级布局契约见 map.js 头注释与 tests/map/mapSplit.test.js。
// 生成小地图 + 场景怪物（2D 卷轴布局）
// 布局原则（确定性，每次刷新一致，玩家能记住"哪里有什么怪"）：
//   - 卷轴沿 x 轴从左到右推进，弱→强；地图 x 三等分成左 / 中 / 右三段，和 3 段背景图严格对齐
//   - 种族分区：每段只出该区域的种族（metadata.mapEnemyZones），体现"按种族聚居"的生态；BOSS 只在右段（守护兽）
//   - 出生点在左段最左（SPAWN_X）：左段右侧 SPAWN_CLEAR_X 内不放怪；中段 / 右段铺满；BOSS 站右段地标（山门）前
//   - 段内按槽位等距，偶数上排 / 奇数下排（z 差 ≈ 一个立绘高），x 小幅固定抖动；相邻怪 x 间距 ≥ 立绘宽，不会前后叠成一团
//   - 小地图（renderMiniMap）是按 x 轴绘制的卷轴长条，格子（cellIndex）只用于给怪一个稳定的"营地行/列"编号
EndlessCultivationGame.prototype.generateMiniMap = function() {
    const boundary = this.mapScene ? this.mapScene.PLAYER_BOUNDARY : SIZES.PLAYER_BOUNDARY;

    this.transientState.sceneMonsters = [];
    // 章节化：按当前章的池 / 配比布点（mapChapter.js 挂了方法才走；没挂 = 原三段池行为）
    if (typeof this.generateChapterMonsters === 'function') {
        this.generateChapterMonsters();
        this.updateMapBackground();
        return;
    }
    const distribution = this.createEnemyDistribution();
    // 兼容旧形状（数组）：按旧逻辑三等分到三段
    const zones = Array.isArray(distribution)
        ? (() => { const size = Math.ceil(distribution.length / 3); return [0, 1, 2].map(z => distribution.slice(z * size, (z + 1) * size)); })()
        : distribution.zones;

    for (let z = 0; z < 3; z++) this._placeZoneMonsters(z, zones[z] || [], boundary, this.transientState.sceneMonsters);

    this.renderMiniMap();
    this.updateMapBackground();
};

// 分段刷新：玩家离开某段后再回来时调用。该段已空 → 只重生成这一段（其它段不动），返回 true；
// 该段还有怪 → 什么都不做，返回 false。站在原地不会凭空刷怪：刷新发生在玩家跨段（雾带遮着看不见）的时候。
// 只有段级刷新，没有全图刷新：玩家不需要把整张图打空。
EndlessCultivationGame.prototype.refreshZoneIfEmpty = function(zone) {
    const z = Math.max(0, Math.min(2, zone | 0));
    const list = this.transientState.sceneMonsters;
    if (!list) return false;
    if (list.some(m => m.zone === z)) return false;

    const distribution = (typeof this.createChapterDistribution === 'function') ? this.createChapterDistribution() : this.createEnemyDistribution();
    const types = Array.isArray(distribution)
        ? (() => { const size = Math.ceil(distribution.length / 3); return distribution.slice(z * size, (z + 1) * size); })()
        : (distribution.zones && distribution.zones[z]) || [];
    if (!types.length) return false;

    const boundary = this.mapScene ? this.mapScene.PLAYER_BOUNDARY : SIZES.PLAYER_BOUNDARY;
    // 章节化：刷出来的怪必须是当前章的池（mapChapter.js 挂了 getChapterZonePool 才走；单章图 = 原行为）
    const chaptered = typeof this.getChapterZonePool === 'function' && typeof this.getCurrentChapterIndex === 'function';
    const poolOf = chaptered ? zn => this.getChapterZonePool(zn) : undefined;
    this._placeZoneMonsters(z, types, boundary, list, poolOf);
    for (const m of list) if (m.chapter === undefined) m.chapter = chaptered ? this.getCurrentChapterIndex() : 0;
    this.renderMiniMap();
    return true;
};

// 段边界（x 三等分）：和 3 段背景图严格对齐（每段图 2048 宽、重叠 240 → 总宽 5664，每段正好 1/3）
//   左段 [−B, −B/3)  中段 [−B/3, B/3)  右段 [B/3, B]
EndlessCultivationGame.prototype.getZoneBounds = function(zone, boundary) {
    const B = this._mapBoundary(boundary);
    const z = Math.max(0, Math.min(2, zone | 0));
    return z === 0 ? [-B, -B / 3] : z === 1 ? [-B / 3, B / 3] : [B / 3, B];
};

// ==================== 出生点 / 段入口 ====================

// 玩家在每张地图的出生点（x 单位）。放在左段（第 1 段）：10 张地图的第 1 段画的都是"入口/村口"
// （山峰：石桥+灯笼，森林：小桥，洞穴：洞口+篝火……），从入口出发往右推进、越往右越强，和美术叙事一致。
// 以前出生在中段正中（x=0），等于跳过了左段的"新手区"直接站在中段怪群中间，村口反而没人。
// 取值：离左边界 9 单位（= SIZES.MAP_HALF_WIDTH − 108 ≈ 236px，立绘站得下、镜头贴左边缘时人物在画面左侧 1/3，是横版卷轴的标准起手构图）。
const SPAWN_X = -108;
// 出生点右侧的缓冲带宽度：这之内不放怪，新手有起步空间，第一只怪在 ≈ 2 个立绘宽之外
const SPAWN_CLEAR_X = 12;
// 每段左侧的入口带宽度：这之内不放怪。重新登录 / 跨段进来时玩家站在段开头（段左边界 + ZONE_ENTRY_X），
// 入口带保证他不会一进场就贴在怪身上（登录时整张图的怪是重新刷的，上次清出来的路已经不存在了）。
// 取 17：右段最多 5 BOSS + 3 普通 = 9 个槽位，可用宽 78 − 17 − 3.9 ≈ 57 → 槽位 ≥ 6.3 单位，仍 ≥ MIN_SPACING。
const ZONE_ENTRY_CLEAR_X = 17;
// 中段 / 右段的"段开头"离段左边界的距离（左段用村口 SPAWN_X = 边界 + 9）
const ZONE_ENTRY_X = 7;

// 当前地图的边界（±x / ±z，单位）。优先地图壳 mapScene.PLAYER_BOUNDARY（qmap 提供），回退 SIZES；
// 注意要逐级回退：地图壳存在但没有 PLAYER_BOUNDARY 时也要退到 SIZES，否则算出 NaN。
EndlessCultivationGame.prototype._mapBoundary = function(boundary) {
    const B = boundary ?? (this.mapScene && this.mapScene.PLAYER_BOUNDARY) ?? SIZES.MAP_HALF_WIDTH;
    return (typeof B === 'number' && B > 0) ? B : SIZES.MAP_HALF_WIDTH;
};

// 当前地图的出生点 x（单位）。所有"回到出生点"的地方都从这里取，不要在别处硬编码坐标。
// 可选 boundary：地图边界不是标准值时等比缩放（SPAWN_X / ZONE_ENTRY_X / SPAWN_CLEAR_X 都按 SIZES.MAP_HALF_WIDTH 定）。
// 可选 zone（persistentState.mapZone，0/1/2）：重新登录 / 刷新后落在"上次所在段的开头"——
//   左段 = 村口；中 / 右段 = 段左边界 + ZONE_ENTRY_X（按边界等比缩放）。不传 / 非法 → 村口。
// 可选 atEnd（persistentState.mapAtEnd，2026-12-20 地图间传送阵）：true = 落在最后一章右边界尽头内侧
//   （从下一张图的村口传送阵回来 = 从哪来回哪去）；travelToMap 设 / 清这个字段，其它路径一律村口。
// 2026-12-22（用户澄清需求①）：「传送门进入的时候在传送门的地方，退出刷新后回到当前层」——
//   传送门进入 = travelToMap 写 mapZone = 0（村口 = 传送门所在）或 mapAtEnd（尽头），落点天然就是传送门；
//   刷新恢复 = 章节走 persistentState.mapChapter（存档）、段走 mapZone 记忆，都保留。本函数不再有 portal 专用分支。
EndlessCultivationGame.prototype.getSpawnX = function(boundary, zone, atEnd) {
    const B = this._mapBoundary(boundary);
    const k = B / SIZES.MAP_HALF_WIDTH;
    // 宗门：出生在掌门（x=0，metadata.sect.features）左边几步——一睁眼就看见掌门和两排建筑，不用从村口走过来。
    // 取 -4：离掌门 4（走近高亮只亮掌门）、离修炼室（-18）14 > nearRange 8，不会两个同时亮
    if (typeof this.isSectMap === 'function' && this.isSectMap()) return -4 * k;
    if (atEnd === true) return B - MAP_END_X * k;
    if (zone === undefined || zone === null || !Number.isInteger(zone) || zone < 0 || zone > 2) return SPAWN_X * k;
    if (zone === 0) return SPAWN_X * k;
    return this.getZoneBounds(zone, B)[0] + ZONE_ENTRY_X * k;
};
// 尽头落点离右边界的距离（逻辑单位）：在 CHAPTER_EXIT_MARGIN（4）之外，不会被 checkChapterEdge 立刻触发；也在尽头传送阵（EXIT_SIGN_X 6）旁
const MAP_END_X = 9;

// x 坐标 → 段号（0 左 / 1 中 / 2 右）。三等分边界唯一实现：_recordMapZone / onPlayerZoneChanged / qmap 帧循环 / battle2d 选底图都用它。
EndlessCultivationGame.prototype.zoneOfX = function(x, boundary) {
    const B = this._mapBoundary(boundary);
    return x < -B / 3 ? 0 : x < B / 3 ? 1 : 2;
};

// 玩家跨段（左 / 中 / 右）时调用：目标段若已打空就重新刷怪，返回该段的怪物 info 列表（渲染层按需为还没有渲染体的怪建立绘）；
// 没跨段 / 没刷新返回 null。
// 段边界和 3 段背景图对齐（x 三等分）；刚跨过边界时新段大半在屏幕外，刷出来的怪玩家走近才看到（雾带 + 出场动画兜底）
// 站在原地不会凭空刷怪：只有跨段那一下才检查。
// 跨段检测本身由渲染层的帧循环驱动（它知道玩家每帧的坐标），但"刷不刷、刷哪些、打什么日志"在这里——
// 以前这段逻辑写在 qmap.js 的 animateMapScene 里（表现层驱动玩法），2026-12 收回逻辑层。
EndlessCultivationGame.prototype.onPlayerZoneChanged = function(playerX) {
    if (typeof playerX !== 'number' || !isFinite(playerX)) return null;
    const z = this.zoneOfX(playerX);
    if (this._lastMapZone === undefined) { this._lastMapZone = z; return null; }   // 刚建场景：只记录，不刷
    if (z === this._lastMapZone) return null;
    this._lastMapZone = z;
    if (typeof this.refreshZoneIfEmpty !== 'function' || !this.refreshZoneIfEmpty(z)) return null;
    this.addBattleLog('雾气散去，远处又传来了妖兽的气息……');
    const list = this.transientState && this.transientState.sceneMonsters;
    return (list || []).filter(m => m.zone === z);
};

// 把玩家当前所在的段写进 persistentState.mapZone（0 左 / 1 中 / 2 右），重新登录时从这里回到该段开头。
// 只在地图场景里写（this.mapScene 非空）：战斗壳的 player.position 是画布局部像素，不是地图坐标；
// 没场景 / 没 player 时不动旧值（保留上一次在地图上的位置）。
// mapAtEnd（2026-12-20 地图间传送阵）：true = 玩家此刻就站在最后一章右边界尽头附近（重新登录回尽头，不是右段开头）；
// 离开尽头带 → 清掉。只在多章图的最后一章才有意义
EndlessCultivationGame.prototype._recordMapZone = function() {
    const b3d = this.mapScene;
    const p = b3d && b3d.player;
    if (!p || !p.position || typeof p.position.x !== 'number' || !isFinite(p.position.x)) return;
    this.persistentState.mapZone = this.zoneOfX(p.position.x, b3d.PLAYER_BOUNDARY);
    const nearEnd = this.persistentState.mapZone === 2
        && typeof this.getCurrentChapterIndex === 'function'
        && typeof this.getMapChapterCount === 'function'
        && this.getMapChapterCount() > 1
        && this.getCurrentChapterIndex() === this.getMapChapterCount() - 1
        && p.position.x >= this._mapBoundary(b3d.PLAYER_BOUNDARY) - MAP_END_X * 2;
    if (nearEnd) this.persistentState.mapAtEnd = true;
    else if (this.persistentState.mapAtEnd !== undefined) delete this.persistentState.mapAtEnd;
};

// 在第 z 段（0 左 / 1 中 / 2 右）按类型列表布点，追加到 out。
// 段内按"槽位"布点：把可用宽度均分给各槽位，每只站在自己槽位的中心附近（±20%，但不越过 MIN_SPACING），
// BOSS 占 1.2 个槽位（立绘 1.15×）；偶数上排、奇数下排，两排 z 差 ≈ 一个立绘高（屏幕上前后错开，不前后叠成一团）。
// 每段左侧 ZONE_ENTRY_CLEAR_X 是入口带，不放怪：左段是村口出生点（+ SPAWN_CLEAR_X），中 / 右段是重新登录 / 跨段进来的落点。
// 可选 poolOf(zone)：返回该段种族池的回调（章节化 mapChapter.js 注入每章自己的池）；不传 → createEnemy 走 getEnemyZonePool
EndlessCultivationGame.prototype._placeZoneMonsters = function(z, list, boundary, out, poolOf) {
    if (!list || !list.length) return;
    const rank = { normal: 0, elite: 1, boss: 2 };
    const COLS = 7, ROWS = 7;
    const cellW = boundary * 2 / COLS;
    // 固定种子随机（布局稳定；种子里带段号，各段的抖动互不相同）
    let seed = 20241214 + z * 7919;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

    const MIN_SPACING = 6.2;   // 相邻两只怪（不分排）的最小水平间距（单位）= 一个普通怪立绘宽；抖动后仍要 ≥ 这个值

    // 段的可用 x 区间 [ax0, ax1]：两端各留 5%；左段从出生点缓冲带之后才开始（出生点 + SPAWN_CLEAR_X），
    // 中 / 右段从入口带之后才开始（段左边界 + ZONE_ENTRY_CLEAR_X，重新登录落在那里）
    const [zx0, zx1] = this.getZoneBounds(z, boundary);
    const pad = (zx1 - zx0) * 0.05;
    const k = boundary / SIZES.MAP_HALF_WIDTH;
    const spawnClearEnd = this.getSpawnX(boundary) + SPAWN_CLEAR_X * k;
    const ax0 = z === 0 ? Math.max(zx0 + pad, spawnClearEnd) : Math.max(zx0 + pad, zx0 + ZONE_ENTRY_CLEAR_X * k);
    // 右段（zone 2）右端是地图间传送阵（qchapter.js::PORTAL_DIAMETER = 10，中心离边界 EXIT_SIGN_X = 6、半径 5
    // → 法阵占 [B−11, B−1]，B=117 时 [106,116]）：法阵画在贴地层上，怪立绘右缘不能压进这条带。
    // PORTAL_CLEAR_X = 11 是法阵左缘离边界的距离；改 qchapter.js 的直径 / 位置要同步这里。
    const PORTAL_CLEAR_X = 11;
    const portalLeft = boundary - PORTAL_CLEAR_X * k;
    const ax1 = z === 2 ? Math.max(ax0, Math.min(zx1 - pad, portalLeft)) : zx1 - pad;
    const usable = ax1 - ax0;

    const sorted = [...list].sort((a, b) => rank[a] - rank[b]);   // normal → elite → boss（BOSS 在段的最右）
    // BOSS 立绘 1.15×，槽位也按 1.2 个算（留余量）；右段 BOSS 多（化神 5 只），按 2 个算会把普通怪的槽位压到 < 立绘宽
    const BOSS_SLOTS = 1.2;
    const slots = sorted.map(t => (t === 'boss' ? BOSS_SLOTS : 1));
    const totalSlots = slots.reduce((a, b) => a + b, 0);
    let seq = 0;
    const rowOf = sorted.map(t => (t === 'boss' ? -1 : (seq++ % 2)));
    let xs;

    if (z === 2) {
        // 右段专用两组布点：法阵占 [B−11, B−1] 后，剩余宽度不能再按 8 只等槽位（槽宽会被压到 < MIN_SPACING）。
        //   普通怪 / 精英：从 ax0 起按 MIN_SPACING（6.2 = 一个立绘宽）往右排，右段非 BOSS 间距稳定 ≥ 6.2；
        //   BOSS：右侧区间 [bossStart, bossEnd] 均分，bossEnd = 法阵左缘 − BOSS_HALF（立绘右缘不越过 106），
        //         bossStart = 最后一只普通怪右缘 + BOSS_HALF；单只 BOSS 直接贴法阵左侧站（单测覆盖 1~5 只）。
        // 非标准小 boundary（测试桩）装不下两组 → 落回下面等槽位兜底（仍限制在 portalLeft 内）。
        const NORMAL_HALF = 2.0;    // 普通怪立绘半宽上限（0.7 × 身高 × 宽高比，右段两排 z 处身高 ≈ 9.5）
        const BOSS_HALF = 3.9;      // BOSS 立绘半宽上限（1.15× 体型，BOSS z 处身高 ≈ 11）
        const nNormal = sorted.filter(t => t !== 'boss').length;
        const nBoss = sorted.length - nNormal;
        const normalGap = MIN_SPACING + 0.05;   // 6.25：留一点浮点余量，相邻差严格 ≥ 6.2
        const normalEnd = ax0 + Math.max(0, nNormal - 1) * normalGap;
        const normalXs = Array.from({ length: nNormal }, (_, i) => ax0 + i * normalGap);
        const bossEnd = Math.max(ax0, portalLeft - BOSS_HALF);
        const bossStart = normalEnd + (nNormal ? NORMAL_HALF + BOSS_HALF : 0);
        if (nBoss === 0 || nNormal === 0 || bossStart <= bossEnd) {
            const bossXs = nBoss === 1
                ? [bossEnd]
                : Array.from({ length: nBoss }, (_, j) => bossStart + (bossEnd - bossStart) * j / (nBoss - 1));
            let ni = 0, bi = 0;
            xs = sorted.map(t => (t === 'boss' ? bossXs[bi++] : normalXs[ni++]));
        }
    }
    if (!xs) {
        // 等槽位布点（左 / 中段 + 右段小边界兜底）：槽位宽 = 可用宽 / 槽位数，永远不撑爆段（越界比拥挤更糟）
        const slotW = usable / totalSlots;
        // 抖动幅度：槽位越窄抖动越小，保证抖动后相邻怪（异排，x 差 = slotW）仍 ≥ MIN_SPACING
        const jitterAmp = Math.min(slotW * 0.2, Math.max(0, (slotW - MIN_SPACING) / 2));
        // 每只怪的槽位起点（累计）→ x：槽位坐标 × 槽位宽 + 区间左端
        let acc = 0;
        const slotStart = sorted.map((t) => { const a = acc; acc += (t === 'boss' ? BOSS_SLOTS : 1); return a; });
        const slotToX = s => ax0 + s * slotW;
        // 两排（上远 / 下近）：x 按槽位等距，不做人字形半格偏移——卷轴地图 z 方向的屏幕压缩很大
        // （x 1 单位 ≈ 24px，z 1 单位 ≈ 1.9px），相邻排的怪 x 若只差半格（≈60px < 立绘宽 150px）会前后叠成一团。
        // 排间区分靠 z：两排中心差 0.26×234 ≈ 61 单位 ≈ 114px（≈ 一个立绘高），后排只被前排挡住脚。
        // 同排相邻 x 差 2×slotW；异排相邻 x 差 slotW ≥ 立绘宽（slotW 由段内怪数决定，不足则减少该段怪数）。
        xs = sorted.map((t, k) => {
            const width = slots[k];
            const center = slotToX(slotStart[k] + width / 2);
            const x = center + (rnd() - 0.5) * 2 * jitterAmp;
            // 钳位到可用区间内（抖动可能越出边界；左段不能进出生点缓冲带）
            return Math.max(ax0, Math.min(ax1, x));
        });
    }

    sorted.forEach((type, k) => {
        const enemyX = xs[k];
        let enemyZ;
        if (type === 'boss') {
            enemyZ = -boundary + (boundary * 2) * (0.55 + 0.12 * (k % 2));   // BOSS 居中偏下（站在地标前）
        } else {
            // 上排 / 下排：两排的屏幕上下差 ≈ 一个立绘高（z 差 0.26×234≈61 单位 ≈ 114px），
            // 这样相邻排的怪 x 很近也不会前后叠成一团（x 方向 1 单位 ≈ 24px，z 方向只有 ≈ 1.9px）
            const rowT = (rowOf[k] === 0) ? 0.37 : 0.63;
            enemyZ = -boundary + (boundary * 2) * rowT + (rnd() - 0.5) * (boundary * 2) * 0.1;
        }
        // 稳定的营地编号：列按 x 反算，行按 z 映射（上远下近）
        const col = Math.max(0, Math.min(COLS - 1, Math.floor((enemyX + boundary) / cellW)));
        const row = Math.max(0, Math.min(ROWS - 1, Math.floor((enemyZ + boundary) / (boundary * 2) * ROWS)));
        const cellIndex = row * COLS + col;
        const enemyInfo = this.createEnemy([type], 0, enemyX, enemyZ, cellIndex, z, poolOf ? poolOf(z) : undefined);
        if (!enemyInfo) return;
        enemyInfo.cellIndex = cellIndex;
        enemyInfo.zone = z;   // 所在段（0 左 / 1 中 / 2 右）：分段刷新以它为单位
        enemyInfo.uid = this._nextEnemyUid = (this._nextEnemyUid || 0) + 1;   // 唯一编号（cellIndex 会重复，不能用来定位单只怪）
        out.push(enemyInfo);
    });
};

// 卷轴地图某一段（zone 0/1/2）的种族池。
// 优先用 metadata.mapEnemyZones[mapType]；未配置的地图把 mapEnemyMapping 按顺序三等分（前 1/3 左段、中 1/3 中段、后 1/3 右段）。
// 返回的池一定是 mapEnemyMapping 的子集，保证 enemyTypes 里能找到。
EndlessCultivationGame.prototype.getEnemyZonePool = function(mapType, zone) {
    const all = (this.metadata.mapEnemyMapping && this.metadata.mapEnemyMapping[mapType]) || [];
    const z = Math.max(0, Math.min(2, zone | 0));   // 越界钳位到 0..2（先钳位，配置和兜底两条路径都受益）
    const zones = this.metadata.mapEnemyZones && this.metadata.mapEnemyZones[mapType];
    if (zones && zones[z] && zones[z].length) {
        // 只保留 enemyTypes 里确实存在的名字（防止元数据拼写不一致导致 createEnemy 找不到）
        const pool = zones[z].filter(n => this.metadata.enemyTypes.some(e => e.name === n));
        if (pool.length) return pool;
    }
    if (!all.length) return all;
    const size = Math.ceil(all.length / 3);
    return all.slice(z * size, (z + 1) * size);
};

// 每段的怪物数量（左 / 中 / 右段）。三段相同：段宽固定，怪数决定槽位宽（slotW = 可用宽 / 怪数），
// slotW 必须 ≥ 普通怪立绘宽（≈6.2 单位）异排相邻的怪才不会前后叠；中段还有出生点留空带，所以三段都不能再多。
const ZONE_ENEMY_COUNT = [8, 8, 8];

// 根据境界生成敌人分布（根据地图境界调整难度）
// 返回按段分好的分布：{ normal: ['normal', ...], elite: [...], boss: [...], zones: [[type,...]×3] }
EndlessCultivationGame.prototype.createEnemyDistribution = function() {
    // 宗门：不刷怪（可行走枢纽）。返回全空分布，generateMiniMap / refreshZoneIfEmpty 自然什么都不放
    if (typeof this.isSectMap === 'function' && this.isSectMap()) {
        return { boss: 0, elite: 0, zones: [[], [], []] };
    }

    // 获取当前地图的境界需求
    const mapType = this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex]?.type;
    const realmReq = this.metadata.mapRealmRequirements[mapType];
    const realmLevel = realmReq ? realmReq.realm : 0; // 0-5

    // 根据境界调整分布（高境界更多精英和Boss）
    // 武者(0): 8% Boss, 25% Elite, 67% Normal
    // 炼气(1): 10% Boss, 30% Elite, 60% Normal
    // 筑基(2): 12% Boss, 35% Elite, 53% Normal
    // 金丹(3): 14% Boss, 40% Elite, 46% Normal
    // 元婴(4): 16% Boss, 45% Elite, 39% Normal
    // 化神(5): 18% Boss, 50% Elite, 32% Normal
    const bossRatio = 0.08 + realmLevel * 0.02;  // 8% + 2%*境界
    const eliteRatio = 0.25 + realmLevel * 0.05; // 25% + 5%*境界

    const total = ZONE_ENEMY_COUNT[0] + ZONE_ENEMY_COUNT[1] + ZONE_ENEMY_COUNT[2];
    let bossCount = Math.ceil(total * bossRatio);
    let eliteCount = Math.ceil(total * eliteRatio);

    // 右段先放 BOSS（最多 right 只），剩下的 BOSS 挤到右段
    const zones = [[], [], []];
    const right = ZONE_ENEMY_COUNT[2];
    bossCount = Math.min(bossCount, right);
    for (let i = 0; i < right; i++) zones[2].push(i < bossCount ? 'boss' : 'normal');
    // 中段、左段：精英按段宽比例分（三段等宽 → 各分一半，余数给中段）
    eliteCount = Math.min(eliteCount, ZONE_ENEMY_COUNT[0] + ZONE_ENEMY_COUNT[1]);
    const midElite = Math.round(eliteCount * ZONE_ENEMY_COUNT[1] / (ZONE_ENEMY_COUNT[0] + ZONE_ENEMY_COUNT[1]));
    for (let i = 0; i < ZONE_ENEMY_COUNT[1]; i++) zones[1].push(i < midElite ? 'elite' : 'normal');
    for (let i = 0; i < ZONE_ENEMY_COUNT[0]; i++) zones[0].push(i < (eliteCount - midElite) ? 'elite' : 'normal');

    return {
        boss: bossCount,
        elite: eliteCount,
        zones
    };
};

// 创建敌人实体并返回信息对象。
// zone = 0/1/2 → 只从该段种族池选；可选 pool 直接指定种族池（章节化：mapChapter.js::getChapterZonePool），优先于 zone。
// 怪等级：mapChapter.js::rollEnemyLevel（2026-12-20 起章节配 level: [lo, hi] 固定区间，按左 / 中 / 右段分等级带；没配 → 玩家总等级 ± 1 + levelOffset）。
// 没挂 mapChapter.js 的环境退化为原式：玩家总等级 ± 1（封顶 +3）
EndlessCultivationGame.prototype.createEnemy = function(enemyDistribution, enemyIndex, x, z, i, zone, pool) {
    const enemyType = enemyDistribution[enemyIndex];
    // 段号 / 类型喂给等级带（mapChapter.js::rollEnemyLevel）：怪等级按左 / 中 / 右递进，精英 / BOSS 再往上抬
    const enemyLevel = typeof this.rollEnemyLevel === 'function'
        ? this.rollEnemyLevel({ zone, kind: enemyType === 'boss' ? 'boss' : enemyType === 'elite' ? 'elite' : 'normal' })
        : (() => { const p = this.calculateTotalLevel(this.persistentState.player); return Math.max(1, Math.min(p + 3, p + Math.floor(CombatEngine.rand() * 3) - 1)); })();

    let isElite = false;
    let isBoss = false;
    let bonus = 0;

    if (enemyType === 'boss') {
        isBoss = true;
        bonus = 1.0;
    } else if (enemyType === 'elite') {
        isElite = true;
        bonus = 0.5;
    }

    // 获取当前地图类型
    const currentBackground = this.metadata.mapBackgrounds && this.persistentState.currentBackgroundIndex !== undefined ?
        this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex] : null;
    const mapType = currentBackground ? currentBackground.type : null;

    if (!mapType) {
        console.error('createEnemy: 当前地图类型未定义', {
            currentBackgroundIndex: this.persistentState.currentBackgroundIndex,
            mapBackgroundsLength: this.metadata.mapBackgrounds?.length
        });
        return null;
    }

    // 获取当前地图的敌人列表
    if (!this.metadata.mapEnemyMapping || !this.metadata.mapEnemyMapping[mapType]) {
        console.error('createEnemy: mapEnemyMapping 中未找到当前地图类型', {
            mapType: mapType,
            availableMapTypes: this.metadata.mapEnemyMapping ? Object.keys(this.metadata.mapEnemyMapping) : []
        });
        return null;
    }
    // 卷轴分区：zone = 0/1/2（左/中/右段），只从该区域的种族池里选；不传则从全地图列表选
    let mapEnemies = this.metadata.mapEnemyMapping[mapType];
    if (Array.isArray(pool) && pool.length) {
        mapEnemies = pool;
    } else if (zone !== undefined && zone !== null) {
        mapEnemies = this.getEnemyZonePool(mapType, zone);
    }

    // 检查敌人类型配置
    if (!this.metadata.enemyTypes || this.metadata.enemyTypes.length === 0) {
        console.error('createEnemy: enemyTypes 未配置或为空');
        return null;
    }

    // 随机选择敌人
    const randomEnemyName = mapEnemies[Math.floor(CombatEngine.rand() * mapEnemies.length)];
    const selectedEnemyType = this.metadata.enemyTypes.find(enemy => enemy.name === randomEnemyName);

    if (!selectedEnemyType) {
        console.error('createEnemy: 在 enemyTypes 中找不到选中的敌人', {
            randomEnemyName: randomEnemyName,
            availableEnemyTypes: this.metadata.enemyTypes.map(e => e.name)
        });
        return null;
    }

    // 属性（2026-12-20 平衡重构 §3.2）：怪 = 同级标准玩家 × 系数[kind] × 种族档，走 EnemyScaling（唯一真相源）。
    // 旧的「base × (1 + g·(L−1))」百分比直线已删：104 个种族各一条线，同 Lv 最强/最弱攻差 7 倍、血差 40 倍，
    // 海妖 Lv80 防 271 > T80 玩家攻 243 → 减法公式下免疫（玩家 report「120 级打不过 80 级怪」）。
    // baseHp / baseAttack / baseDefense 仍留在 enemyTypes 里，只作图鉴展示。
    // 种族档按【本地图种族池】分位（不是全 enemyTypes：baseAttack 本质是地图进度编码，全局分位会让前期图全 weak、后期图全 strong）。
    const kind = isBoss ? 'boss' : (isElite ? 'elite' : 'normal');
    const mapPool = (this.metadata.mapEnemyMapping[mapType] || [])
        .map(n => this.metadata.enemyTypes.find(e => e.name === n)).filter(Boolean);
    const scaled = window.EnemyScaling.scaleEnemy(
        selectedEnemyType, enemyLevel, kind, mapPool, this.metadata.realmConfig
    );
    // 输出优势归一化（2026-12-23 平衡 §8.2①）：按玩家相对标准玩家的普攻期望输出抬怪——
    // 裸装玩家 D≈1 战斗不变；装备 / VIP / 宠物的优势怪吸收 60%，留 40% 当领先感。越级怪同样自适应（软上限已删）。
    // 沙箱 / 提前调用缺 CombatEngine 或玩家画像 → 原样返回（怪不变，归一化是增强不是依赖）。
    const normalized = window.EnemyScaling.normalizeByPowerDefault(scaled, enemyLevel,
        typeof this.getPlayerPowerProfile === 'function' ? this.getPlayerPowerProfile() : null,
        this.metadata.realmConfig
    );
    const finalHp = normalized.hp;
    const finalAttack = normalized.attack;
    const finalDefense = normalized.defense;
    const finalSpeed = normalized.speed;
    const finalLuck = normalized.luck;

    // 飞行怪：数据驱动（enemyTypes[].flying）。飞行怪有悬浮高度、不挡路（玩家飞起来才能撞到）、2D 战斗里悬浮。
    const isFlyingEnemy = selectedEnemyType.flying === true;
    const flyHeight = isFlyingEnemy ?
        SIZES.BIRD_MIN_HEIGHT + CombatEngine.rand() * (SIZES.BIRD_MAX_HEIGHT - SIZES.BIRD_MIN_HEIGHT) : 0;

    // 压制感知档位（2026-12-23 §11）：按「怪级标准面板 ÷ 玩家级标准面板」分档（equal/warning/danger/skull），
    // 供名字牌换色（qmap.makeNameTag）、怪卡压制行（_fillEnemyCard）、确认弹窗（_attackTarget）、自动战斗过滤共用。
    // 标准面板取不到时 tier() 内部按等级比退化。玩家升级后不重算旧怪——档位是生成时的快照，进战斗确认弹窗时按实时等级重判。
    const threatTier = (window.EnemyThreatTiers && typeof this.calculateTotalLevel === 'function')
        ? window.EnemyThreatTiers.tier(enemyLevel, this.calculateTotalLevel(),
            T => window.EnemyScaling.standardPlayerStats(T, this.metadata.realmConfig)?.attack)
        : null;

    return {
        level: enemyLevel,
        hp: finalHp,
        maxHp: finalHp,
        attack: finalAttack,
        defense: finalDefense,
        speed: finalSpeed,
        luck: finalLuck,
        energy: isBoss ? 100 : 0,
        maxEnergy: isBoss ? 100 : 0,
        isElite: isElite,
        isBoss: isBoss,
        bonus: bonus,
        name: isBoss ? `BOSS${selectedEnemyType.name}` : (isElite ? `精英${selectedEnemyType.name}` : selectedEnemyType.name),
        icon: isBoss ? 'fa-star' : (isElite ? 'fa-diamond' : selectedEnemyType.icon),
        image: selectedEnemyType.image,
        expMultiplier: selectedEnemyType.expMultiplier * (isBoss ? 2.0 : (isElite ? 1.5 : 1)),
        resourceMultiplier: selectedEnemyType.resourceMultiplier * (isBoss ? 2.0 : (isElite ? 1.5 : 1)),
        position: { x, z, y: flyHeight },
        isFlying: isFlyingEnemy,
        baseName: selectedEnemyType.name,
        id: selectedEnemyType.id || selectedEnemyType.name,
        cellIndex: i,
        zone: zone,  // 所在段 0/1/2（等级带 / 调试用；generateChapterMonsters 再补 chapter）
        _threatTier: threatTier ? threatTier.key : null,
        _threatMultiplier: threatTier ? threatTier.multiplier : null,
        _threatLevelGap: threatTier ? threatTier.levelGap : 0
    };
};
