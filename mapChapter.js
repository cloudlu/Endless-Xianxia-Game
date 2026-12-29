// 章节化模块 (mapChapter.js)
// 一张野外地图 = N 个章节（metadata.mapChapters[mapType]）。每章有自己的一套三段种族池（左 / 中 / 右），
// 所以每一章都有普通（三段池并集）、精英（左 / 中段）、BOSS（右段）——玩家往右走到头不是「图走完了」，
// 而是「进入下一章」。第 1 章永远 = 现有 mapEnemyZones，老存档 / 没配章节的地图行为不变。
//
// 职责边界（逻辑层，不碰 PIXI / DOM）：
//   章节表读取 / 分布生成 / 切章 / 首通奖励   ← 本文件
//   布点 / createEnemy / 分段刷新             ← map.js（这里复用 _placeZoneMonsters + createEnemy）
//   切章表现（色调叠层 / 标题卡 / 淡入淡出）   ← qmap.js（通过 mapScene.chapterFx 钩子，没有就不画）
//   存档字段 mapChapter / clearedChapters 的幂等兜底 ← SaveMigration.ensureMapState
//
// 存档：
//   persistentState.mapChapter        { [mapType]: number }       每张图当前所在章（0 起）；缺图 = 第 1 章
//   persistentState.clearedChapters   { [mapType]: number[] }     各图已首通的章
// 配置（game-metadata.js）：
//   mapChapters: { "xianxia-mountain": [ { name, zones: [[左],[中],[右]], levelOffset?, tint?, tintAlpha? }, ... ] }

// 首通奖励（走到本章右边界出口，每图每章一次）：经验 = 基础 × (1 + 章 × 0.5) × (1 + 境界)，灵石同理
const CHAPTER_CLEAR_EXP = 300;
const CHAPTER_CLEAR_STONES = 60;

// 当前地图 id（mapBackgrounds[currentBackgroundIndex].type）；宗门 / 未配置返回 null
EndlessCultivationGame.prototype._chapterMapId = function () {
    const bg = this.metadata && this.metadata.mapBackgrounds && this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex];
    const id = bg && bg.type;
    if (!id || (typeof this.isSectMap === 'function' && this.isSectMap())) return null;
    return id;
};

// 某地图的章节数。未配 mapChapters → 1（退化为单章 = 现有 mapEnemyZones）
EndlessCultivationGame.prototype.getMapChapterCount = function () {
    const id = this._chapterMapId();
    const list = id && this.metadata.mapChapters && this.metadata.mapChapters[id];
    return Array.isArray(list) && list.length ? list.length : 1;
};

// 第 index 章的配置（越界钳位；未配章节的地图 → 单章，zones 取 mapEnemyZones、名字取地图名）
EndlessCultivationGame.prototype.getChapterConfig = function (index) {
    const id = this._chapterMapId();
    const list = id && this.metadata.mapChapters && this.metadata.mapChapters[id];
    const n = Array.isArray(list) && list.length ? list.length : 1;
    const i = Math.max(0, Math.min(n - 1, Number.isFinite(index) ? Math.floor(index) : 0));
    if (list && list.length) return list[i];
    const bg = this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex];
    // mapEnemyZones 没配（单章图 / 测试骨架 metadata）→ undefined，下游全有 `|| []` 兜底
    const zones = (this.metadata.mapEnemyZones && this.metadata.mapEnemyZones[id]) || [];
    return { name: (bg && bg.name) || '', zones };
};

// 当前所在章下标（0 起）。存档：persistentState.mapChapter[mapType]（每张图各自记住走到第几章；缺 / 非法 → 0）
EndlessCultivationGame.prototype.getCurrentChapterIndex = function () {
    const id = this._chapterMapId();
    const all = (this.persistentState && this.persistentState.mapChapter) || {};
    const c = all[id];
    return Number.isInteger(c) && c >= 0 && c < this.getMapChapterCount() ? c : 0;
};

// 当前章的怪等级区间。2026-12-20 起章节可配 level: [lo, hi]（固定区间：怪等级不再跟玩家走，回旧图能碾压）；
// 没配的章退化到旧行为（玩家总等级 ± 1 + levelOffset）。返回 { lo, hi, fixed }
EndlessCultivationGame.prototype.getEnemyLevelRange = function () {
    const chapter = this._chapterMapId() ? (this.getChapterConfig(this.getCurrentChapterIndex()) || {}) : {};
    const lv = chapter.level;
    if (Array.isArray(lv) && lv.length === 2 && Number.isFinite(lv[0]) && Number.isFinite(lv[1]) && lv[1] >= lv[0]) {
        return { lo: Math.max(1, Math.floor(lv[0])), hi: Math.max(1, Math.floor(lv[1])), fixed: true };
    }
    const playerLevel = this.calculateTotalLevel(this.persistentState.player);
    const offset = Number.isFinite(chapter.levelOffset) ? chapter.levelOffset : 0;
    return { lo: playerLevel + offset - 1, hi: playerLevel + offset + 1, fixed: false };
};

// 某一段（zone 0 左 / 1 中 / 2 右）的等级带：章区间 [lo, hi] 切成三个【重叠】的子区间——
//   左 [lo, lo+0.4·span]、中 [lo+0.3·span, lo+0.7·span]、右 [lo+0.6·span, hi]。
// 山峰第 1 章 1-30 → 左 1-13 / 中 10-21 / 右 18-30：相邻段重叠 3~4 级，往右走是渐变不是「一下跳 10 级」；
// 段内有 9~13 级随机 → 同一层刷出来的怪强弱有别（用户反馈：每次刷出来的等级都一样 / 两层之间差 10 多级）。
// 固定区间才有段带；旧行为（跟玩家 ± 1）不分段。返回 { lo, hi } 或 null
EndlessCultivationGame.prototype.getZoneLevelBand = function (zone) {
    const r = this.getEnemyLevelRange();
    if (!r.fixed) return null;
    const z = Math.max(0, Math.min(2, zone | 0));
    const span = r.hi - r.lo;
    const at = (f) => r.lo + Math.round(span * f);
    if (z === 0) return { lo: r.lo, hi: Math.max(r.lo, at(0.4)) };
    if (z === 1) return { lo: Math.min(r.hi, at(0.3)), hi: Math.max(r.lo, at(0.7)) };
    return { lo: Math.min(r.hi, at(0.6)), hi: r.hi };
};

// 怪等级。opts：{ zone: 0/1/2（等级带，默认按玩家当前所在段）, kind: 'normal' | 'elite' | 'boss' }
//   固定区间：段带内随机整数；精英 +2、BOSS = 本段带上限 + 3（同段里明显更强，和「右段才有 BOSS」叠加 = 右段顶点）。
//   旧「误入高图压到玩家 + 5」软上限已删（2026-12-23 平衡 §8.2④）：等级压制改为战力压制——
//   怪按 EnemyScaling.normalizeByPower 按玩家实际输出优势归一化，打得过怪就吸收优势回契约、打不过怪软下来但不会免疫。
//   压等级反而制造了「越级碾压」：T146 玩家进 171-210 章被压到 151 → 彩装面板打 151 怪 1~2 刀。
//   旧行为：玩家 ± 1（先封顶 玩家 + 3）再 + levelOffset，和 2026-12-19 章节化原式一致；精英 / BOSS 再 +1 / +2。
EndlessCultivationGame.prototype.rollEnemyLevel = function (opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const kind = o.kind === 'boss' ? 'boss' : o.kind === 'elite' ? 'elite' : 'normal';
    const r = this.getEnemyLevelRange();
    if (r.fixed) {
        const band = this.getZoneLevelBand(Number.isInteger(o.zone) ? o.zone : this._lastMapZone) || r;
        let lv = band.lo + Math.floor(CombatEngine.rand() * (band.hi - band.lo + 1));
        if (kind === 'elite') lv += 2;
        else if (kind === 'boss') lv = band.hi + 3;
        return Math.max(1, lv);
    }
    const playerLevel = this.calculateTotalLevel(this.persistentState.player);
    const base = Math.min(playerLevel + 3, playerLevel + Math.floor(CombatEngine.rand() * 3) - 1);
    return Math.max(1, base + (r.hi - playerLevel - 1) + (kind === 'boss' ? 2 : kind === 'elite' ? 1 : 0));
};

// 当前章的某一段（zone 0/1/2）种族池：优先章节配置，退化到 map.js::getEnemyZonePool（含 enemyTypes 过滤）
EndlessCultivationGame.prototype.getChapterZonePool = function (zone) {
    const chapter = this.getChapterConfig(this.getCurrentChapterIndex());
    const pool = chapter && Array.isArray(chapter.zones) && chapter.zones[zone];
    if (pool && pool.length) {
        const types = (this.metadata.enemyTypes || []).map(e => e.name);
        const ok = pool.filter(nm => types.includes(nm));
        if (ok.length) return ok;
    }
    return this.getEnemyZonePool(this._chapterMapId(), zone);
};

// 当前章的怪物分布（按段分类型）：配比沿用 map.js::createEnemyDistribution 的境界公式，但保证每章 ≥ 1 普通 / 1 精英 / 1 BOSS。
// BOSS 只在右段；精英只在左 / 中段。宗门 → 全空（无怪枢纽）。
EndlessCultivationGame.prototype.createChapterDistribution = function () {
    const mapType = this._chapterMapId();
    if (!mapType) return { boss: 0, elite: 0, zones: [[], [], []] };
    const realmReq = this.metadata.mapRealmRequirements && this.metadata.mapRealmRequirements[mapType];
    const realmLevel = realmReq ? realmReq.realm : 0;
    const bossRatio = 0.08 + realmLevel * 0.02;
    const eliteRatio = 0.25 + realmLevel * 0.05;
    const counts = [8, 8, 8];
    const total = 24;
    let bossCount = Math.max(1, Math.ceil(total * bossRatio));
    let eliteCount = Math.max(1, Math.ceil(total * eliteRatio));
    const right = counts[2];
    bossCount = Math.min(bossCount, right - 2);   // 右段至少留 2 个普通位
    const zones = [[], [], []];
    for (let i = 0; i < right; i++) zones[2].push(i < bossCount ? 'boss' : 'normal');
    eliteCount = Math.min(eliteCount, counts[0] + counts[1] - 2);   // 左 / 中段各至少留 1 个普通位
    const midElite = Math.round(eliteCount * counts[1] / (counts[0] + counts[1]));
    for (let i = 0; i < counts[1]; i++) zones[1].push(i < midElite ? 'elite' : 'normal');
    for (let i = 0; i < counts[0]; i++) zones[0].push(i < (eliteCount - midElite) ? 'elite' : 'normal');
    return { boss: bossCount, elite: eliteCount, zones };
};

// 按当前章节重摆全图怪（24 只）。布点复用 map.js::_placeZoneMonsters；种族池通过 poolOf 回调注入
// （_placeZoneMonsters → createEnemy 透传），不运行时改写 getEnemyZonePool。
EndlessCultivationGame.prototype.generateChapterMonsters = function () {
    const dist = this.createChapterDistribution();
    this.transientState.sceneMonsters = [];
    const boundary = this.mapScene ? this.mapScene.PLAYER_BOUNDARY : SIZES.MAP_HALF_WIDTH;
    const list = this.transientState.sceneMonsters;
    const chapter = this.getCurrentChapterIndex();
    for (let z = 0; z < 3; z++) this._placeZoneMonsters(z, dist.zones[z] || [], boundary, list, zn => this.getChapterZonePool(zn));
    for (const m of list) m.chapter = chapter;
    this.renderMiniMap();
};

// ==================== 章节门槛（2026-12-20，用户建议：起码打过 BOSS 一次才能去下一章）====================
// 每章至少击杀 1 只本章 BOSS 才能深入下一章。存档 bossKilledChapters[mapType] = number[]（已击杀过 BOSS 的章下标）。
// 只在右段刷 BOSS → 玩家得走到右段、打死一只 BOSS，「深入」才开。老存档：已首通（clearedChapters）的章视为已达标（之前走过头就算）

// 本章是否已达标（击杀过 BOSS，或老存档里已首通）
EndlessCultivationGame.prototype.isChapterBossKilled = function (index) {
    const id = this._chapterMapId();
    if (!id) return false;
    const ci = Number.isInteger(index) ? index : this.getCurrentChapterIndex();
    const cleared = this.persistentState.clearedChapters;
    if (cleared && Array.isArray(cleared[id]) && cleared[id].includes(ci)) return true;
    const killed = this.persistentState.bossKilledChapters;
    return !!(killed && Array.isArray(killed[id]) && killed[id].includes(ci));
};

// 章节门槛状态（面板 / 出口标 / 传送阵共用）：{ ok, needBoss, next: 下一章配置 | null, last }
// 2026-12-26 加阶段闸字段：下一章配了 reqStage: { realm, stage } 且玩家境界/阶段不够 → needStage = true，
// stageHint 是给人看的差距文案（「还需 筑基2阶（当前 炼气5阶）」）。boss / stage 双闸都过才 ok 深入。
EndlessCultivationGame.prototype.getChapterGate = function () {
    const id = this._chapterMapId();
    const last = this.getMapChapterCount() - 1;
    const idx = this.getCurrentChapterIndex();
    const next = idx < last ? this.getChapterConfig(idx + 1) : null;
    const needBoss = !this.isChapterBossKilled(idx);
    // 阶段闸：realm / stage 任一不足即拦。没配 reqStage → 永不拦（老数据零迁移）
    let needStage = false;
    let stageHint = '';
    let stageReq = null;
    if (next && next.reqStage && typeof next.reqStage === 'object') {
        const req = next.reqStage;
        const realm = this.persistentState?.player?.realm || {};
        const curRealm = realm.currentRealm ?? 0;
        const curStage = realm.currentStage ?? 1;
        if (curRealm < req.realm || (curRealm === req.realm && curStage < req.stage)) {
            needStage = true;
            stageReq = { realm: req.realm, stage: req.stage };
            // 境界名：优先 mapRealmRequirements（图门槛表自带 name，真实 metadata 一直有）；mock 缺了退化成「境界N」
            const reqMap = this.metadata?.mapRealmRequirements || {};
            const namesByRealm = {};
            for (const k of Object.keys(reqMap)) {
                const r = reqMap[k];
                if (r && Number.isInteger(r.realm) && r.name) namesByRealm[r.realm] = r.name;
            }
            const reqName = namesByRealm[req.realm] || `境界${req.realm + 1}`;
            const curName = namesByRealm[curRealm] || `境界${curRealm + 1}`;
            stageHint = curRealm < req.realm
                ? `还需 ${reqName}${req.stage}阶（当前 ${curName}${curStage}阶）`
                : `还需 ${reqName}${req.stage}阶（当前 ${curName}${curStage}阶，差 ${req.stage - curStage} 阶）`;
        }
    }
    return { ok: !needBoss && !needStage, needBoss, needStage, stageHint, stageReq, next, last };
};

// battle:victory 且 isBoss → 记本章达标（game.js 事件绑定处调）。enemy = 场景怪对象，必须带 chapter 标且 = 当前章
// （generateChapterMonsters 打的；任务强制刷的 BOSS / 别章残留的 BOSS 没有 / 不匹配 → 不算）。返回是否是「第一次达标」（要发日志）
EndlessCultivationGame.prototype.onChapterBossKilled = function (enemy) {
    const id = this._chapterMapId();
    if (!id) return false;
    const ci = this.getCurrentChapterIndex();
    if (!enemy || typeof enemy !== 'object' || enemy.chapter !== ci) return false;
    if (this.isChapterBossKilled(ci)) return false;
    const all = this.persistentState.bossKilledChapters;
    if (!all || typeof all !== 'object') this.persistentState.bossKilledChapters = {};
    const list = this.persistentState.bossKilledChapters[id];
    if (!Array.isArray(list)) this.persistentState.bossKilledChapters[id] = [];
    this.persistentState.bossKilledChapters[id].push(ci);
    const next = ci + 1 < this.getMapChapterCount() ? this.getChapterConfig(ci + 1) : null;
    if (next) this.addBattleLog(`本章 BOSS 已除，通往「第 ${ci + 2} 章 · ${next.name}」的路开了！`);
    return true;
};

// 切章（dir = +1 深入 / −1 返回）。成功：mapChapter 变化、怪重摆、玩家落在「进来的那一边」（深入 → 新章左村口；
// 返回 → 上一章右边界内侧，不是村口）、渲染体重建；返回 true。
// 到头 / 宗门 / 战斗中 / 深入但没打 BOSS → false，什么都不动。
EndlessCultivationGame.prototype.switchChapter = function (dir) {
    if (!this._chapterMapId()) return false;
    if (this.transientState.battle && this.transientState.battle.inBattle) return false;
    const cur = this.getCurrentChapterIndex();
    const next = cur + (dir < 0 ? -1 : 1);
    if (next < 0 || next >= this.getMapChapterCount()) {
        this.addBattleLog(next < 0 ? '身后已是入口，无路可退。' : '已到本图最深处，前方再无去路。');
        return false;
    }
    const goingDeeper = next > cur;
    if (goingDeeper && !this.isChapterBossKilled(cur)) {
        this.addBattleLog(`前路被本章 BOSS 封锁——先击败一只 BOSS（右段），才能深入第 ${next + 1} 章。`);
        return false;
    }
    // 阶段闸（2026-12-26）：下一章配了 reqStage 且境界/阶段不够 → 拒绝深入（回退 −1 不受影响，上面已走 next < cur 分支）。
    // 与 Boss 闸分开提示：玩家该知道「怪打完了还进不去」是因为境界，不是没打 Boss。
    if (goingDeeper) {
        const gate = this.getChapterGate();
        if (gate.needStage) {
            this.addBattleLog(`前路被境界屏障封锁——${gate.stageHint}。突破后再来。`);
            return false;
        }
    }
    // 切章会重建地图壳：旧场景的点击移动 / 自动寻路 rAF 必须停掉，否则它会继续用旧目标把新章的角色拖到边界
    if (this.moveAnimationId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.moveAnimationId);
    this.moveAnimationId = null;
    this.isMoving = false;
    this._attackWalking = false;
    this._autoAdvanceWalking = false;
    const mapId = this._chapterMapId();
    if (!this.persistentState.mapChapter || typeof this.persistentState.mapChapter !== 'object') this.persistentState.mapChapter = {};
    this.persistentState.mapChapter[mapId] = next;
    this._lastMapZone = undefined;   // 让 onPlayerZoneChanged 重新记录，不触发刷怪
    // 落点：深入 = 新章村口；返回 = 上一章右边界内侧（从哪来回哪去，玩家退回再深入不用重走整章）
    const B = this.mapScene ? this._mapBoundary(this.mapScene.PLAYER_BOUNDARY) : SIZES.MAP_HALF_WIDTH;
    const k = B / SIZES.MAP_HALF_WIDTH;
    const landingZone = goingDeeper ? 0 : 2;
    const landingX = goingDeeper ? this.getSpawnX(B, 0) : B - CHAPTER_RETURN_X * k;
    // refreshSceneEnemies → generateMiniMap → generateChapterMonsters：按新章节重摆怪并重建渲染体，再把玩家放回刷新前位置
    this.refreshSceneEnemies();
    // 所以落点要在它之后设（它会把玩家放回原位）
    this.mapScene.player.position.x = landingX;
    this.mapScene.player.position.z = 0;
    this.mapScene.player.position.y = 0;
    this.persistentState.mapZone = landingZone;   // 重新登录落在同一侧
    const cfg = this.getChapterConfig(next);
    this.addBattleLog(goingDeeper ? `深入 ${cfg.name}……` : `退回 ${cfg.name}。`);
    this.addBattleLog(`—— 第 ${next + 1} 章 · ${cfg.name} ——`);
    this.mapScene.chapterFx = { index: next, name: cfg.name, dir, config: cfg };
    // BGM（2026-12-22）：切章 → 换新章的曲子（MapBgm.playMap 幂等；不同章 id 不同会平滑切换）
    if (window.MapBgm && window.mapBgm) window.mapBgm.playMap(this);
    return true;
};
// 退回上一章时离右边界的距离（逻辑单位）：比 CHAPTER_EXIT_MARGIN 大，不会被 checkChapterEdge 立刻再触发
const CHAPTER_RETURN_X = 7;

// ==================== 地图间传送门（2026-12-20 用户建议：图和图之间要有传送门）====================
// 位置：第 1 章左边界（村口）= 回宗门 / 去上一张图；最后一章右边界（尽头）= 去下一张图。章节内部不传送。
// 2026-12-23 起点击门**不再直接传送**：统一弹世界地图面板（和宗门光门一致），面板里看全图 / 门槛 / 灵力再选目标；
// 野外不限相邻（任意已解锁地图 10 灵力直达），境界门槛照旧。getMapPortal 只剩「门显示什么」的职责（label / 锁定态）。
// 存档落点：travelToMap 带 entry: 'start' | 'end'，进图后 initMapScene 把玩家放在第 1 章村口 / 最后一章尽头。

// 当前图在推进顺序（mapChapters 按首章 level 下限排序 = 地理一线）里的上一张 / 下一张图 type；没有 → null
EndlessCultivationGame.prototype.getNeighborMaps = function () {
    const id = this._chapterMapId();
    if (!id) return { prev: null, next: null };
    const chs = this.metadata.mapChapters || {};
    const firstLo = (k) => { const c = chs[k]; return Array.isArray(c) && c[0] && Array.isArray(c[0].level) && Number.isFinite(c[0].level[0]) ? c[0].level[0] : null; };
    // 有 level 的按首章下限升序；没配 level 的（测试桩 / 旧配置）排最后并保持原顺序
    const order = Object.keys(chs).map((k, i) => ({ k, i, lo: firstLo(k) }))
        .sort((x, y) => (x.lo == null ? 1 : 0) - (y.lo == null ? 1 : 0) || (x.lo != null && y.lo != null ? x.lo - y.lo : 0) || x.i - y.i)
        .map(e => e.k);
    const i = order.indexOf(id);
    return { prev: i > 0 ? order[i - 1] : null, next: i >= 0 && i + 1 < order.length ? order[i + 1] : null };
};

// 当前位置的传送阵选项（表现层建按钮用）：{ where: 'start' | 'end', kind: 'sect' | 'map' | 'none', target, label, enabled, hint }
//   start：有上一张图 → 去上一张图；没有（第 1 张图）→ 回宗门
//   end：有下一张图 → 去下一张图（境界不够 → enabled:false + hint）；没有（仙境）→ none（尽头是终局）
EndlessCultivationGame.prototype.getMapPortal = function (which) {
    const id = this._chapterMapId();
    if (!id) return null;
    const idx = this.getCurrentChapterIndex();
    const last = this.getMapChapterCount() - 1;
    const nb = this.getNeighborMaps();
    if (which === 'start') {
        if (idx !== 0) return null;
        if (nb.prev) {
            const h = this.getMapUnlockHint(nb.prev);
            return { where: 'start', kind: 'map', target: nb.prev, label: `传送阵 · ${this._mapName(nb.prev)}`, enabled: true, hint: `返回上一张图「${this._mapName(nb.prev)}」` };
        }
        return { where: 'start', kind: 'sect', target: 'sect', label: '传送阵 · 回宗门', enabled: true, hint: '回青云宗' };
    }
    if (idx !== last) return null;
    if (!nb.next) return { where: 'end', kind: 'none', target: null, label: '', enabled: false, hint: '' };
    const h = this.getMapUnlockHint(nb.next);
    return { where: 'end', kind: 'map', target: nb.next, label: h.ok ? `传送阵 · 前往${this._mapName(nb.next)}` : `传送阵 · ${this._mapName(nb.next)}（${h.text}）`, enabled: h.ok, hint: h.ok ? `前往下一张图「${this._mapName(nb.next)}」` : `${h.text}才能进入` };
};

EndlessCultivationGame.prototype._mapName = function (mapType) {
    const bg = (this.metadata.mapBackgrounds || []).find(b => b.type === mapType);
    return bg ? bg.name : mapType;
};

// 用地图间传送门（qmap.js::_qchapterPickPortal 命中后调）。2026-12-23 起**不再直接传送**：
// 统一弹世界地图面板（和宗门右边界光门一致），玩家在面板里看全图 / 门槛 / 灵石再选目标。
// 门的方向记进 transientState.portalEntry：面板点「门指向的那张图」时按门的方向落点——
//   村口门（start）去上一张 = 落那张图尽头（从哪来回哪去，travelToMap entry:'end'）；
//   尽头门（end）去下一张 = 落村口（travelToMap 默认，无需标记）。
// showMapSelectionPanel 生成 HTML 时消费并清掉（onclick 参数在生成时就定格；点别的图 / 关面板重开 = 标记失效回到默认）。
// 返回 false = 没有直接传送（面板接管）。
EndlessCultivationGame.prototype.useMapPortal = function (which) {
    const p = this.getMapPortal(which);
    if (!p || p.kind === 'none') return false;
    if (this.transientState.battle && this.transientState.battle.inBattle) return false;
    if (this.transientState) this.transientState.portalEntry = { which, target: p.target };
    if (typeof this.showMapSelectionPanel === 'function') this.showMapSelectionPanel();
    return false;
};

// ==================== 自动战斗 · 地图寻怪（2026-12-20）====================
// 自动战斗在地图上把本章可打的怪清完后：还有下一章 **且本章 BOSS 已除** → 自动走到右边界切章继续；
// 已是最后一章 / 宗门 / 单章图 / BOSS 没打（门槛：得先打死一只）→ false（由 map.js::onAutoHuntIdle 停住并提示一次）。
EndlessCultivationGame.prototype.canAutoHuntAdvanceChapter = function () {
    if (!this._chapterMapId()) return false;
    if (this.getCurrentChapterIndex() + 1 >= this.getMapChapterCount()) return false;
    return this.isChapterBossKilled();
};

// 走到本章右边界（qmap 帧循环的 checkChapterEdge 会在 x ≥ 边界 − EXIT_MARGIN 时切章）。
// 走路期间返回 true；_autoAdvanceWalking 防止每个 tick 重新发起 / 覆盖手动移动。
EndlessCultivationGame.prototype.advanceAutoHuntChapter = function () {
    if (!this.canAutoHuntAdvanceChapter()) return false;
    if (!this.mapScene || !this.mapScene.player) return false;
    if (this.transientState && this.transientState.battle && this.transientState.battle.inBattle) return false;
    this._autoHuntIdleKey = null;
    if (this._autoAdvanceWalking) return true;
    const boundary = this._mapBoundary();
    const target = { x: boundary, y: this.mapScene.GROUND_Y || 0, z: 0 };
    this.movePlayerTo(target);
    this._autoAdvanceWalking = true;
    return true;
};

// 章节出口的触发带宽度（单位）：玩家 x 越过 ±(边界 − EXIT_MARGIN) 算「走到头」
const CHAPTER_EXIT_MARGIN = 4;
// 切章后的冷却（毫秒）：切章后玩家站在出生点（离边界 9），不会被误触发；冷却只防「到头提示」每帧刷屏
const CHAPTER_EDGE_COOLDOWN_MS = 2500;

// 玩家走到本章边界时调用（qmap 帧循环每帧调；逻辑层决定切不切）。
// 右边界 → 没打 BOSS：提示一次（冷却内不刷屏）；打了 → 记首通 + 深入下一章。
// 左边界（第 1 章的村口不算，x = SPAWN_X 离边界 9 > EXIT_MARGIN）→ 退回上一章。
// 单章图 / 宗门 / 战斗中 / 冷却中 → 什么都不做。返回是否切换了章节
EndlessCultivationGame.prototype.checkChapterEdge = function (playerX) {
    if (typeof playerX !== 'number' || !isFinite(playerX)) return false;
    if (!this._chapterMapId()) return false;
    if (this.getMapChapterCount() < 2) return false;
    if (this.transientState.battle && this.transientState.battle.inBattle) return false;
    const now = Date.now();
    if (this._chapterEdgeAt && now - this._chapterEdgeAt < CHAPTER_EDGE_COOLDOWN_MS) return false;
    const B = this._mapBoundary();
    const atRight = playerX >= B - CHAPTER_EXIT_MARGIN;
    const atLeft = playerX <= -B + CHAPTER_EXIT_MARGIN;
    if (!atRight && !atLeft) return false;
    this._chapterEdgeAt = now;
    if (atRight) {
        if (this.getCurrentChapterIndex() < this.getMapChapterCount() - 1 && !this.isChapterBossKilled()) {
            this.addBattleLog('前路被本章 BOSS 封锁——先击败右段的一只 BOSS，再往深处走。');
            return false;
        }
        const cleared = this.onChapterExitReached();   // 首通奖励（已通则 false）
        return this.switchChapter(1) || cleared;        // 最后一章：不切，但首通那一下算处理了
    }
    return this.switchChapter(-1);
};

// 玩家走到本章右边界出口（qmap 帧循环 / 点击出口标调用）：记首通 + 发奖，然后深入下一章。返回是否切换成功
EndlessCultivationGame.prototype.onChapterExitReached = function () {
    const id = this._chapterMapId();
    if (!id) return false;
    const cur = this.getCurrentChapterIndex();
    const cleared = this.persistentState.clearedChapters || (this.persistentState.clearedChapters = {});
    const list = cleared[id] || (cleared[id] = []);
    if (list.includes(cur)) return false;
    list.push(cur);
    const realm = (this.persistentState.player.realm && this.persistentState.player.realm.currentRealm) || 0;
    const exp = Math.floor(CHAPTER_CLEAR_EXP * (1 + cur * 0.5) * (1 + realm));
    const stones = Math.floor(CHAPTER_CLEAR_STONES * (1 + cur * 0.5) * (1 + realm));
    // 发奖走项目惯例（collectionSystem / dailyQuest / mainQuest 同款）：直接写 player.exp / resources.spiritStones 再 checkLevelUp。
    // 游戏里没有 addExp / addSpiritStones 这样的封装——第一版写了 typeof this.addExp 守卫，单测 mock 了它才绿，实机一分经验都没发
    const player = this.persistentState.player, resources = this.persistentState.resources || (this.persistentState.resources = {});
    player.exp = (player.exp || 0) + exp;
    resources.spiritStones = (resources.spiritStones || 0) + stones;
    if (typeof this.checkLevelUp === 'function') this.checkLevelUp();
    this.addBattleLog(`首通 ${this.getChapterConfig(cur).name}：经验 +${exp}，灵石 +${stones}`);
    return true;
};

// ==================== 地标（2026-12-20，建议.md §5）====================
// 每章可配 landmarks: [{ x: 0~1 相对位置, name, icon, desc }]，给「走过去」一个目标：走近第一次 → 日志 desc + 记到访；
// 表现层 qchapter.js 画悬浮标，map.js::renderMiniMap 画小地图点。存档 visitedLandmarks = { [mapType]: number[][] }（每章已到访的地标下标）
// 走近判定半径（逻辑单位）：卷轴宽 234 / 2.77 屏 ≈ 84/屏，半径 6 ≈ 屏宽 7%
const LANDMARK_REACH = 6;

// 当前章地标（解析后）：rx 相对位置 0~1、wx 绝对世界 x、index、visited。宗门 / 没配 → []
EndlessCultivationGame.prototype.getChapterLandmarks = function () {
    const id = this._chapterMapId();
    if (!id) return [];
    const chapter = this.getChapterConfig(this.getCurrentChapterIndex()) || {};
    const raw = chapter.landmarks;
    if (!Array.isArray(raw)) return [];
    const B = this._mapBoundary();
    const ci = this.getCurrentChapterIndex();
    const all = this.persistentState.visitedLandmarks;
    const visited = new Set(all && Array.isArray(all[id]) && Array.isArray(all[id][ci]) ? all[id][ci] : []);
    const out = [];
    raw.forEach((l, i) => {
        if (!l || typeof l !== 'object' || typeof l.name !== 'string' || !l.name) return;
        const rx = Number.isFinite(l.x) ? Math.max(0, Math.min(1, l.x)) : 0.5;
        out.push({ index: i, rx, wx: -B + rx * 2 * B, name: l.name, icon: typeof l.icon === 'string' && l.icon ? l.icon : 'fa-map-pin', desc: typeof l.desc === 'string' ? l.desc : '', visited: visited.has(i) });
    });
    return out;
};

// 玩家走近地标（qmap 帧循环每帧调）：第一次到 ±LANDMARK_REACH 内 → 记 visitedLandmarks[图][章] + 日志「{name}：desc」，返回地标；否则 null。
// 战斗中 / 非数字 x / 已到访 → null
EndlessCultivationGame.prototype.checkLandmarkProximity = function (playerX) {
    if (typeof playerX !== 'number' || !isFinite(playerX)) return null;
    if (this.transientState.battle && this.transientState.battle.inBattle) return null;
    const id = this._chapterMapId();
    if (!id) return null;
    const hit = this.getChapterLandmarks().find(l => !l.visited && Math.abs(l.wx - playerX) <= LANDMARK_REACH);
    if (!hit) return null;
    const ci = this.getCurrentChapterIndex();
    const all = this.persistentState.visitedLandmarks;
    if (!all || typeof all !== 'object') this.persistentState.visitedLandmarks = {};
    const perMap = this.persistentState.visitedLandmarks[id];
    if (!Array.isArray(perMap)) this.persistentState.visitedLandmarks[id] = [];
    const perCh = this.persistentState.visitedLandmarks[id][ci];
    if (!Array.isArray(perCh)) this.persistentState.visitedLandmarks[id][ci] = [];
    this.persistentState.visitedLandmarks[id][ci].push(hit.index);
    this.addBattleLog(hit.desc ? `${hit.name}：${hit.desc}` : hit.name);
    return hit;
};

// ==================== 迷雾（2026-12-20，建议.md §5）====================
// 小地图未走过的区域遮雾：explored = { [mapType]: number[] }，每章「已探索到的最远 x 比例」0~1，单调递增（往回走不缩）。
// 出生点在最左 → 每章最低 EXPLORED_MIN。宗门 / 单章图不遮雾（= 1）。表现层 map.js::renderMiniMap 读
const EXPLORED_MIN = 0.03;

EndlessCultivationGame.prototype.getExploredRatio = function () {
    const id = this._chapterMapId();
    if (!id) return 1;
    const all = this.persistentState.explored;
    const v = all && Array.isArray(all[id]) ? all[id][this.getCurrentChapterIndex()] : undefined;
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
};

EndlessCultivationGame.prototype.updateExploration = function (playerX) {
    if (typeof playerX !== 'number' || !isFinite(playerX)) return;
    const id = this._chapterMapId();
    if (!id) return;
    const B = this._mapBoundary();
    const r = Math.max(EXPLORED_MIN, Math.min(1, (playerX + B) / (2 * B)));
    const all = this.persistentState.explored;
    if (!all || typeof all !== 'object') this.persistentState.explored = {};
    const arr = this.persistentState.explored[id];
    if (!Array.isArray(arr)) this.persistentState.explored[id] = [];
    const ci = this.getCurrentChapterIndex();
    const perMap = this.persistentState.explored[id];
    perMap[ci] = Math.max(Number.isFinite(perMap[ci]) ? perMap[ci] : 0, r);
};
