// 探险场景模块·主文件 (map.js)
// 探险地图的逻辑层：敌人信息卡（悬停 / 点选钉卡 / 攻击按钮）、遭遇进战斗、场景状态保存与恢复、任务 BOSS。
// 刷怪布点在 map-spawn.js、小地图绘制在 map-minimap.js、移动/寻路/碰撞在 map-nav.js
// （2026-12-29 TODO L116 拆分；行为零变化；跨文件只走原型方法，模块常量不跨文件）。
// 2D Q 版渲染（PixiJS）在 qmap-*.js 四文件里，它覆盖了本模块的 initMapScene / animateMapScene / handleXxx 呈现方法。
// ⚠️ 注意：这个文件只负责探险场景，不包含任何战斗相关代码（战斗场景在 battle2d*.js）。
// ==================== 刷新系统 ====================

// 刷新敌人分布和地图
// 旧接口：现在只做数据层刷新。画面要跟着换的话用 refreshSceneEnemies（否则地图上还是旧怪的立绘，
// 而碰撞 / 遭遇按新数据算：打死一只渲染体永远删不掉，玩家会以为"怪没打死"）
EndlessCultivationGame.prototype.refreshEnemies = function() {
    console.log('刷新敌人分布...');

    // 清空场景怪物数据
    this.transientState.sceneMonsters = [];

    // 重新生成小地图
    this.generateMiniMap();

    // 更新UI
    this.updateUI();

    this.addBattleLog('敌人分布已刷新！');
};

// "刷新敌人"按钮：重新布点 + 重建卷轴场景，玩家留在原地。
// 之前只调 generateMiniMap：sceneMonsters 换成了新 24 只，但 qmap 的渲染体（按旧 info 建的）一个没动——
// 画面还是旧怪、碰撞按新坐标算，打到一只怪时 scene.remove(model) 按 info 查不到旧渲染体 → 怎么打都"还在"。
EndlessCultivationGame.prototype.refreshSceneEnemies = function() {
    // 只看地图壳（this.mapScene）；战斗壳在 this.battleScene，与刷新地图怪物无关
    const b3d = this.mapScene;
    const inMapScene = !!(b3d && b3d.player && b3d.player.position);
    const px = inMapScene ? b3d.player.position.x : 0;
    const pz = inMapScene ? b3d.player.position.z : 0;
    // 重建地图壳：停掉旧壳上的移动 rAF（点击移动 / 自动寻怪），不然它会继续驱动新壳
    if (this.moveAnimationId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.moveAnimationId);
    this.moveAnimationId = null;
    this.isMoving = false;
    this._attackWalking = false;
    this._autoAdvanceWalking = false;

    this.generateMiniMap();
    if (typeof this.initMapScene === 'function') this.initMapScene();   // 重建：旧渲染体随旧场景一起销毁

    // 玩家回到刷新前站的位置（initMapScene 会把新壳放在出生点）
    const nb = this.mapScene;
    if (inMapScene && nb && nb.player && nb.player.position) {
        nb.player.position.x = px;
        nb.player.position.z = pz;
    }
    if (typeof this.updateUI === 'function') this.updateUI();
    const currentMap = this.metadata && this.metadata.mapBackgrounds && this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex];
    this.addBattleLog(`刷新了${currentMap ? currentMap.name : '当前地图'}的敌人！`);
};

// ==================== 敌人信息区域 ====================
// L2 ②：常驻的左下「敌人信息面板」已删除。现在：
//   地图上   —— qmap.js 给每只怪画头顶名字牌「名字 Lv.N」+ 血条；感知范围内最近的一只 = 关注目标（名字放大 + 脚底金环）
//   攻击按钮 —— 敌人身旁悬浮的双剑按钮 #enemy-attack-btn（map.js 直接绑 onclick；没有关注目标时隐藏，qmap 每帧喂屏幕锚点）
//   详情卡   —— #enemy-hover-card：贴在怪头顶的小 tooltip，只回答地图上看不出来的两件事——「打不打得过」「掉了什么」。
//               名字 / 等级 / 血量 / 精英 BOSS 标识地图上已经有，卡上不再复述。鼠标移到怪身上（hoverEnemy）/
//               点一下怪（selectEnemy）才显示，移开 / 点空白消失。触屏没有 hover，点选是唯一入口。
// 三个方法的名字 / 调用点不变（checkSceneMonsterCollision / restoreMapScene / 测试都靠它们）。

/** 把掉率表按幸运值调整并归一化，返回 [{ rarity, name, percent }]（percent > 0 的才返回）。
 *  标签外观由 CSS .q-tag.q-rarity-{name} 决定（品质色单一来源；旧版这里每个品质各写一套 bg-x / text-x 内联） */
EndlessCultivationGame.prototype._enemyDropRates = function (enemy) {
    const cfg = this.metadata && this.metadata.dropRates;
    if (!cfg) return [];
    const table = enemy.isBoss ? cfg.boss : enemy.isElite ? cfg.elite : cfg.normal;
    if (!table) return [];
    // 幸运值：每点提高 0.5% 高品质掉率、压低白装
    const luckBonus = (this.persistentState.player.luck || 0) * 0.005;
    const adjusted = {
        white: Math.max(0, table.white - luckBonus * 3),
        blue: Math.max(0, table.blue - luckBonus * 1.5),
        purple: Math.max(0, table.purple + luckBonus),
        gold: Math.max(0, table.gold + luckBonus * 1.5),
        rainbow: Math.max(0, table.rainbow + luckBonus * 2)
    };
    const total = Object.values(adjusted).reduce((sum, r) => sum + r, 0) || 1;
    const NAMES = { white: '白色', blue: '蓝色', purple: '紫色', gold: '金色', rainbow: '彩虹' };
    const out = [];
    for (const [rarity, rate] of Object.entries(adjusted)) {
        const percent = Math.round(rate / total * 100);
        if (percent > 0) out.push({ rarity, percent, name: NAMES[rarity] });
    }
    return out;
};

// 显示敌人信息：填卡 + 关注目标设到地图 + 攻击按钮亮起。
// 卡片本身只在悬停 / 点选时显示（见文件头「敌人信息区域」）；这里先把内容填好，悬停时直接出现、不再闪一下空白。
EndlessCultivationGame.prototype.showEnemyInfo = function (enemyInfo) {
    const enemy = enemyInfo || this.transientState.enemy;
    if (!enemy) { this.clearEnemyInfo(); return; }

    // 卡片内容：鼠标正指着 / 已点选的怪优先（玩家移动时关注目标换了，不能把鼠标下那只怪的卡换掉）
    this._fillEnemyCard(this._enemyCardSubject() || enemy);

    // 关注目标 → 地图高亮 + 攻击按钮
    this._focusEnemyOnMap(enemy);

    this._applyEnemyCardVisibility();
};

// 当前应该显示在卡上的怪：鼠标悬停 > 点选钉住；都没有 → null
EndlessCultivationGame.prototype._enemyCardSubject = function () {
    return this._enemyHover || this._enemyPin || null;
};

// 敌我强弱判定：按战力比三档（BOSS 永远「危险」，精英不看比直接「慎重」——它有隐藏倍率，战力数字低估它）
EndlessCultivationGame.prototype._enemyThreat = function (enemy, enemyPower, playerPower) {
    if (enemy.isBoss) return { key: 'boss', label: 'BOSS', cls: 'q-threat-boss' };
    if (enemy.isElite) return { key: 'elite', label: '慎重', cls: 'q-threat-elite' };
    const ratio = playerPower > 0 ? enemyPower / playerPower : 1;
    if (ratio < 0.7) return { key: 'easy', label: '速杀', cls: 'q-threat-easy' };
    if (ratio < 1.3) return { key: 'even', label: '势均', cls: 'q-threat-even' };
    return { key: 'hard', label: '危险', cls: 'q-threat-hard' };
};

// 把「打不打得过」+「掉了什么」填进 #enemy-hover-card（不显示）。
// 名字 / 等级 / HP / 攻防速运 / 精英徽章 / 图标 都不填——地图名字牌 + 血条 + 光环已经有了（2026-12-17 用户定：tooltip 不复述）。
EndlessCultivationGame.prototype._fillEnemyCard = function (enemy) {
    if (!enemy) return;

    // 强弱判定：文字 + 颜色只切 class，战力数字留小字给想算的人
    const threatEl = document.getElementById('enemy-threat');
    const powerEl = document.getElementById('enemy-combat-power');
    // 压制行（§11 感知层 2026-12-23）：等级差第一次可见——「高于你 N 级 · 修为约 ×M」。
    // danger/skull 档同时把战力档强制抬到「危险」：归一化把越级战做成数值势均，卡面不再反向误导。
    const suppressionEl = document.getElementById('enemy-suppression');
    const enemyPower = this.calculateEnemyCombatPower(enemy);
    const tKey = enemy._threatTier;
    if (threatEl) {
        const t = this._enemyThreat(enemy, enemyPower, this.calculatePlayerCombatPower());
        if ((tKey === 'danger' || tKey === 'skull') && t.key !== 'boss' && t.key !== 'elite') {
            t.key = 'hard'; t.label = '危险'; t.cls = 'q-threat-hard';
        }
        threatEl.textContent = t.label;
        threatEl.className = t.cls;
    }
    if (powerEl) powerEl.textContent = `战力 ${Number(enemyPower).toLocaleString()}`;
    if (suppressionEl) {
        if (tKey && tKey !== 'equal' && Number(enemy._threatLevelGap) > 0) {
            suppressionEl.textContent = `高于你 ${enemy._threatLevelGap} 级 · 修为约 ×${enemy._threatMultiplier}`;
            suppressionEl.className = `q-threat ${tKey === 'warning' ? 'q-threat-even' : 'q-threat-hard'}`;
            suppressionEl.classList.remove('hidden');
        } else {
            suppressionEl.classList.add('hidden');
        }
    }

    // 掉落：只列蓝及以上（白装是保底不是信息）；纯白掉的怪整行不显示。标签只写品质名，不写百分比
    const dropEl = document.getElementById('enemy-drop-rates');
    if (dropEl) {
        dropEl.innerHTML = '';
        const good = this._enemyDropRates(enemy).filter(r => r.rarity !== 'white');
        for (const r of good) {
            const span = document.createElement('span');
            span.className = `q-tag q-rarity-${r.rarity}`;
            span.textContent = r.name;
            dropEl.appendChild(span);
        }
        dropEl.classList.toggle('hidden', good.length === 0);
    }
};

// 详情卡贴到怪头顶（qmap 每帧调，卡显示期间）：锚点 = 名字牌顶部中点再往上 6px；
// 怪太靠上放不下 → 翻到脚底下方；左右出界 → 钳进视口留 8px 边距
EndlessCultivationGame.prototype._positionEnemyCard = function () {
    const card = document.getElementById('enemy-hover-card');
    const subject = this._enemyCardSubject();
    if (!card || !subject || card.classList.contains('hidden')) return;
    const a = typeof this._qmapEnemyCardAnchor === 'function' ? this._qmapEnemyCardAnchor(subject) : null;
    if (!a) return;
    const w = card.offsetWidth, h = card.offsetHeight;
    const M = 8, vw = window.innerWidth, vh = window.innerHeight;
    let top = a.y - h - 6;
    const below = top < M;
    if (below) top = a.y + 6;
    const left = Math.max(M, Math.min(vw - w - M, a.x - w / 2));
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    card.classList.toggle('below', below);
    // 尖角水平位置：跟着锚点，不让它跑到卡外面
    const ax = Math.max(14, Math.min(w - 14, a.x - left));
    card.style.setProperty('--q-tip-x', `${Math.round(ax)}px`);
};

// 攻击距离 = 感知范围 × 0.42（约 1 个角色身高，实测 ≈ 11 x 单位；旧值 0.6 ≈ 1.5 身高，太远、原地开打很出戏）。
// 「按钮出现」和「按下去直接进战斗」共用同一个阈值：看得见按钮 = 已经站到够近，不用再先走一步。
const ATTACK_RANGE_RATIO = 0.42;
function attackRangeFor(ms) {
    return ((ms && ms.DETECTION_RANGE) || SIZES.DETECTION_RANGE) * ATTACK_RANGE_RATIO;
}

// 关注目标 → 地图高亮（名字放大 + 脚底金环）+ 绑 _attackTarget；
// 双剑攻击按钮只在「够近」（≤ 攻击距离）才显示，太远时由 _positionEnemyAttackButton 隐藏（点怪/自动战斗仍会先走过去再打）。
// 按钮是 fixed 定位的悬浮按钮（qmap 每帧喂屏幕锚点），不占 dock / 底部空间；没有关注目标时 clearEnemyInfo 隐藏。
EndlessCultivationGame.prototype._focusEnemyOnMap = function (enemy) {
    if (typeof this._qmapSetFocusEnemy === 'function') this._qmapSetFocusEnemy(enemy);
    this._attackButtonEnemy = enemy;
    const attackBtn = document.getElementById('enemy-attack-btn');
    if (attackBtn) {
        attackBtn.onclick = () => this._attackTarget(enemy);
        this._positionEnemyAttackButton();
    }
};

// 把双剑攻击按钮摆到关注目标身旁（屏幕坐标由 qmap.js::_qmapEnemyAttackAnchor 每帧更新）。
// 只有目标在攻击距离内才显示；屏幕边缘钳进视口，顶部至少让开 44px 状态条。
EndlessCultivationGame.prototype._positionEnemyAttackButton = function () {
    const btn = document.getElementById('enemy-attack-btn');
    const enemy = this._attackButtonEnemy;
    if (!btn || !enemy) return;
    // 地图上的怪按距离决定显隐；虚拟怪（任务 / 副本，没有坐标或没有地图壳）沿用关注即显示
    const ms = this.mapScene;
    if (enemy.position && ms && ms.player && ms.player.position && typeof this._dist === 'function') {
        const pp = ms.player.position, ep = enemy.position;
        if (this._dist(pp.x, pp.z, ep.x, ep.z) > attackRangeFor(ms)) {
            btn.classList.add('hidden');
            btn.setAttribute('aria-disabled', 'true');
            return;
        }
    }
    // 虚拟怪 / 已经够近 → 显示后再按锚点摆位
    btn.classList.remove('hidden');
    btn.setAttribute('aria-disabled', 'false');
    const anchor = typeof this._qmapEnemyAttackAnchor === 'function' ? this._qmapEnemyAttackAnchor(enemy) : null;
    if (!anchor) return;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const margin = 24;
    const left = Math.max(margin, Math.min(vw - margin, anchor.x));
    const top = Math.max(margin + 44, Math.min(vh - margin, anchor.y));
    btn.style.left = `${Math.round(left)}px`;
    btn.style.top = `${Math.round(top)}px`;
};

// 自动寻怪空闲提示：只在原因变化时写一次日志（每个 tick 都会调，不能刷屏）。
// 宗门 / 无章节地图静默；灵力不足提示等待恢复。
EndlessCultivationGame.prototype.onAutoHuntIdle = function (reason) {
    if (this._autoHuntIdleKey === reason) return;
    this._autoHuntIdleKey = reason;
    if (reason === 'no-target') {
        const hasChapterMap = typeof this._chapterMapId === 'function' && this._chapterMapId();
        if (!hasChapterMap) return;
        // 有下一章但 BOSS 没打（章节门槛）：提示去打 BOSS，不是「去下一张图」
        const gateBlocked = typeof this.getChapterGate === 'function' && this.getChapterGate().needBoss && this.getChapterGate().next;
        this.addBattleLog(gateBlocked
            ? '本章 BOSS 还没除，深入下一章的路被封——刷新妖兽、去右段击败一只 BOSS 吧。'
            : '附近已无可自动战斗的妖兽，可刷新敌人或前往下一张地图。');
    } else if (reason === 'insufficient-energy') {
        this.addBattleLog('灵力不足，自动战斗等待灵力恢复……');
    }
};

// 攻击按钮按下去（2026-12-18 用户定，方案 a+）：按钮亮 = 目标已锁定；按 = 打它。
// 离怪 ≤ ATTACK_RANGE → 直接进战斗；否则先走到怪旁边，到了直接进战斗（不用再按一次）。
// 走路期间再按不重复发起（movePlayerTo 会取消上一次重走，玩家会「闪」一下）。
// 只在按钮 onclick 里判距离——encounterEnemy 还有别的调用方（副本 / 任务 Boss / 自动战斗），不能动。
// §11 感知层（2026-12-23）：danger/skull 档（>1.5× 属性倍率）先弹压制确认——每怪一次
//（_suppressionConfirmed 标在怪对象上，确认后走路 / 重选不再弹）；取消则不发起。
// 弹窗是 async：走过去攻击的到达回调在弹窗确认后才挂（确认期间 _attackWalking 保持 false，再按可重入）。
// ATTACK_RANGE = 攻击距离（见 attackRangeFor，感知范围 × 0.42 ≈ 11 x 单位，约 1 个角色身高）：
// 够近才原地开打；更远就走到怪旁边（_approachEnemy 停在 APPROACH_DISTANCE ≈ 4）再进战斗，到了按钮也会亮。
EndlessCultivationGame.prototype._attackTarget = async function (enemy) {
    if (!enemy) return;
    this._autoHuntIdleKey = null;
    if (!enemy.position || !this.mapScene || !this.mapScene.player) { this.encounterEnemy(enemy); return; }   // 虚拟怪 / 没地图壳：不判距离不弹窗（副本 / 任务 BOSS 有自己的难度开关）
    // 压制确认（§11.1C）：档位快照可能是生成时的，按【实时等级】重判
    const tier = (window.EnemyThreatTiers && typeof this.calculateTotalLevel === 'function')
        ? window.EnemyThreatTiers.tier(enemy.level, this.calculateTotalLevel(),
            T => window.EnemyScaling.standardPlayerStats(T, this.metadata?.realmConfig)?.attack)
        : null;
    // 压制确认（§11.1C）：档位快照可能是生成时的，按【实时等级】重判。
    // 2026-12-23 四轮追加：settings.suppressionConfirm = false 时跳过弹窗（用户「可以选择不用弹出来，设置里面可以 pass」
    // ——感知层已经把档位信息写在怪卡和名字牌上，老玩家不需要再拦一道；默认 true，新玩家仍受保护）。
    const confirmEnabled = this.persistentState?.settings?.suppressionConfirm !== false;
    const needConfirm = confirmEnabled && tier && (tier.key === 'danger' || tier.key === 'skull') && !enemy._suppressionConfirmed;
    if (needConfirm) {
        const ok = await this.showConfirmModal('等级压制',
            `对方高出你 ${tier.levelGap} 级（修为约为同级标准的 ${tier.multiplier} 倍，压制中），仍要挑战？`,
            { danger: true, confirmText: '仍要挑战' });
        if (!ok) return;
        enemy._suppressionConfirmed = true;
    }
    const pp = this.mapScene.player.position;
    const range = attackRangeFor(this.mapScene);
    if (this._dist(pp.x, pp.z, enemy.position.x, enemy.position.z) <= range) { this.encounterEnemy(enemy); return; }
    if (this._attackWalking) return;                                        // 已经在走过去了
    // 走路期间 _attackWalking = true：中途点空白 / 别的移动都会经 movePlayerTo 复位它，到达时据此决定还打不打。
    // movePlayerTo 开头也会复位，所以要等 _approachEnemy 返回（true = 真的在走）后再置
    const walking = this._approachEnemy(enemy, () => {
        if (!this._attackWalking) return;                                   // 中途被打断（点空白 / 别的移动 / 进战斗）
        this._attackWalking = false;
        this.encounterEnemy(enemy);
    });
    this._attackWalking = walking === true;
};

// 详情卡显示 / 隐藏：鼠标指着或已点选才显示。qmap.js 在 pointermove / pointerleave / pointerdown 时调下面四个方法。
// 显示时立刻定位一次（不等下一帧——下一帧之前卡可能先在旧位置闪一下）
EndlessCultivationGame.prototype._applyEnemyCardVisibility = function () {
    const card = document.getElementById('enemy-hover-card');
    if (!card) return;
    const show = !!this._enemyCardSubject();
    card.classList.toggle('hidden', !show);
    this._enemyCardShown = show;
    if (show) this._positionEnemyCard();
};

EndlessCultivationGame.prototype.hoverEnemy = function (info) {
    if (!info) { this.unhoverEnemy(); return; }
    if (this._enemyHover === info && this._enemyCardShown) return;   // 同一只、已显示：不重填
    this._enemyHover = info;
    this._fillEnemyCard(info);
    this._applyEnemyCardVisibility();
};

EndlessCultivationGame.prototype.unhoverEnemy = function () {
    this._enemyHover = null;
    // 鼠标移开但有点选的怪 → 卡片换成点选的那只
    if (this._enemyPin) this._fillEnemyCard(this._enemyPin);
    this._applyEnemyCardVisibility();
};

// 点一下怪 = 钉卡 + 走到它旁边 + 成为攻击目标（触屏没有 hover，点选是唯一入口）。
// 2026-12-18 用户定：之前点怪只钉卡不动，攻击按钮仍打感知范围内最近的一只——点了 A 走过去按攻击却打了 B。
// 现在 selectEnemy 把它设为 _enemyTarget + 立刻 showAttackConfirmation（关注环 + 按钮直接绑它）+ 走过去；
// checkSceneMonsterCollision 看到 _enemyTarget 在感知范围内就保持它，不被最近怪顶掉。点空白 deselectEnemy 取消。
// 2026-12-20（玩家 report「最右边的 BOSS 偶尔没出现攻击按钮」）：远处点 BOSS 时 _enemyTarget 距离 ≥ 感知范围，
// checkSceneMonsterCollision 第一拍就把它清掉（L1045 的「走出范围就放弃」），走过去的路上按钮被路过的小怪一路抢走，
// 到了 BOSS 脚边如果有小怪更近就绑小怪。修：走路期间置 _attackWalking（和按钮走过去攻击同一个标记，movePlayerTo
// 开头复位——键盘 / 别的移动一按就取消），checkSceneMonsterCollision 看到它在走就不按距离清。
EndlessCultivationGame.prototype.selectEnemy = function (info) {
    if (!info) { this.deselectEnemy(); return; }
    this._enemyPin = info;
    this._fillEnemyCard(info);
    this._applyEnemyCardVisibility();
    // 没坐标（不在地图上，例如任务 / 副本里的虚拟怪）→ 只钉卡
    if (!info.position || !this.mapScene || !this.mapScene.player) return;
    this._enemyTarget = info;
    this.showAttackConfirmation(info);
    // 已经在攻击距离内就不走（_approachEnemy 返回 false），_attackWalking 保持 false
    this._attackWalking = this._approachEnemy(info, () => { this._attackWalking = false; }) === true;
};

// 走到怪旁边：停在离怪 APPROACH_DISTANCE（x 单位）处——在感知范围内（到了按钮就亮）、又没踩到脚底；
// 方向 = 怪 → 玩家（从玩家这一侧过去，不穿怪）。已经在攻击距离内就不走（这个阈值 = _attackTarget 的「够近」）。
// onArrive：到了之后要做的事（_attackTarget 用它到了直接进战斗）；默认只重判一次关注目标
// 常量：真实 DETECTION_RANGE ≈ 26（x 单位），怪脚底障碍半径 2.2；4 站得下、也在范围内。
const APPROACH_DISTANCE = 4;

EndlessCultivationGame.prototype._approachEnemy = function (info, onArrive) {
    const ms = this.mapScene;
    const pp = ms.player.position, ep = info.position;
    if (this._dist(pp.x, pp.z, ep.x, ep.z) < attackRangeFor(ms)) { if (onArrive) onArrive(); return false; }   // 已经在攻击距离内
    const dx = pp.x - ep.x, dz = pp.z - ep.z;
    const len = Math.hypot(dx, dz) || 1;
    const target = { x: ep.x + dx / len * APPROACH_DISTANCE, y: ms.GROUND_Y, z: ep.z + dz / len * APPROACH_DISTANCE };
    this.movePlayerTo(target, () => {
        // 到了再判定一次：路上可能触发别的（走近时关注目标不会变——_enemyTarget 优先）
        this.checkSceneMonsterCollision();
        if (onArrive) onArrive();
    });
    return true;
};

EndlessCultivationGame.prototype.deselectEnemy = function () {
    this._enemyPin = null;
    this._attackWalking = false;                                            // 正在「走过去攻击」→ 点空白 = 不打了
    // 取消攻击目标 → 关注目标回落到感知范围内最近的一只（按钮重新绑它，或离开范围则禁用）
    if (this._enemyTarget) {
        this._enemyTarget = null;
        if (typeof this.checkSceneMonsterCollision === 'function') this.checkSceneMonsterCollision();
    }
    if (this._enemyHover) this._fillEnemyCard(this._enemyHover);
    this._applyEnemyCardVisibility();
};

// 敌人信息区默认状态配置（统一管理，避免重复代码）
EndlessCultivationGame.prototype.ENEMY_INFO_DEFAULTS = {
    name: '等待敌人...',
    level: '?',
    hp: '?',
    maxHp: '?',
    attack: '?',
    defense: '?',
    speed: '?',
    luck: '?',
    combatPower: '?',
    icon: 'fa fa-question text-base text-ink-soft'
};

// 清空敌人信息并禁用攻击按钮（恢复到默认状态）。关注目标 / 悬停 / 点选 / 攻击目标一起清。
EndlessCultivationGame.prototype.clearEnemyInfo = function () {
    this._enemyHover = null;
    this._enemyPin = null;
    this._enemyTarget = null;
    this._focusEnemyInfo = null;
    this._enemyCardShown = false;
    const card = document.getElementById('enemy-hover-card');
    if (card) card.classList.add('hidden');
    const attackBtn = document.getElementById('enemy-attack-btn');
    if (attackBtn) {
        attackBtn.classList.add('hidden');
        attackBtn.setAttribute('aria-disabled', 'true');
        attackBtn.onclick = null;
    }
    this._attackButtonEnemy = null;
    if (typeof this._qmapSetFocusEnemy === 'function') this._qmapSetFocusEnemy(null);
};

// 显示攻击确认（关注目标）：设置游戏状态中的敌人信息 + 显示悬停卡 + 攻击按钮亮起
EndlessCultivationGame.prototype.showAttackConfirmation = function (enemyInfo) {
    this.transientState.enemy = enemyInfo;
    this._focusEnemyInfo = enemyInfo;
    this.showEnemyInfo(enemyInfo);
};

// 遭遇敌人
EndlessCultivationGame.prototype.encounterEnemy = function(enemyInfo, initScene = true) {
    if (enemyInfo) {
        // 保存当前地图场景状态，包括玩家位置
        this.saveMapState();

        // 进战斗：详情卡（悬停 / 点选）收起、地图关注环取消、攻击按钮禁用——战斗壳自己画敌人血条
        this.clearEnemyInfo();
        
        // 从场景怪物数据中移除该敌人
        if (this.transientState.sceneMonsters) {
            const index = this.transientState.sceneMonsters.findIndex(monster => 
                monster.cellIndex === enemyInfo.cellIndex
            );
            if (index > -1) {
                this.transientState.sceneMonsters.splice(index, 1);
            }
        }
        
        // 从地图场景中移除对应的敌人立绘
        if (this.mapScene && this.mapScene.enemies) {
            for (let i = this.mapScene.enemies.length - 1; i >= 0; i--) {
                const enemy = this.mapScene.enemies[i];
                if (enemy.info.name === enemyInfo.name && 
                    enemy.info.level === enemyInfo.level &&
                    enemy.info.position.x === enemyInfo.position.x &&
                    enemy.info.position.z === enemyInfo.position.z) {
                    // 从场景中移除敌人模型
                    try {
                        if (this.mapScene.scene && enemy.model) {
                            this.mapScene.scene.remove(enemy.model);
                        }
                    } catch (e) {

                    }
                    // 从敌人列表中移除
                    this.mapScene.enemies.splice(i, 1);
                    break;
                }
            }
        }
    }
        
    // 创建完整的战斗场景
    this.createBattleScene(this.transientState.enemy);

    // 激活宠物（如果有）
    if (this.petSystem) {
        this.petSystem.activatePetForBattle();
    }

}

// 保存地图场景状态
EndlessCultivationGame.prototype.saveMapState = function() {
    this.mapState = {
        playerPosition: this.mapScene ? this.mapScene.player.position.clone() : null,
        enemies: this.mapScene ? this.mapScene.enemies.filter(e => e.active) : [],
        sceneMonsters: JSON.parse(JSON.stringify(this.transientState.sceneMonsters)),
        needsRefresh: false
    };
};

// 检查玩家与场景怪物的碰撞（2D映射碰撞）
EndlessCultivationGame.prototype.checkSceneMonsterCollision = function() {
    // 检查 mapScene 和玩家是否存在
    if (!this.mapScene || !this.mapScene.player) {
        console.warn('checkSceneMonsterCollision: mapScene 或 player 不存在');
        return;
    }

    // 检查场景怪物数据是否存在（每 6 帧也会被 qmap 帧循环调到：空场景是正常状态，不能每帧 warn / 重写 DOM）
    if (!this.transientState.sceneMonsters || this.transientState.sceneMonsters.length === 0) {
        if (this._focusEnemyInfo !== null) {
            this._focusEnemyInfo = null;
            this.transientState.battle.inBattle = false;
            this.clearEnemyInfo();
            this.transientState.enemy = null;
        }
        return;
    }

    const playerPos = this.mapScene.player.position;
    // 感知距离：优先用 mapScene 上的值（qmap 2D 卷轴按角色高度换算），否则用 3D 的 SIZES
    const DETECTION_RANGE = this.mapScene.DETECTION_RANGE || SIZES.DETECTION_RANGE;      // 敌人感知范围（关注目标 = 地图高亮 + 攻击按钮）

    // 点选目标（selectEnemy 设的）优先：玩家点了哪只就走过去打哪只，不被路过的最近怪顶掉。
    // 条件：必须在场景里；距离条件只在「没在走向它」时生效——正在走过去（_attackWalking）时目标本来就可能还在感知范围外
    // （远处点 BOSS），这时清掉 = 走过去的路上按钮被路过的小怪抢走、到了 BOSS 脚边绑给更近的小怪（2026-12-20 玩家 report）。
    // 键盘 / 别的移动经 movePlayerTo 复位 _attackWalking，下一拍距离 ≥ 范围照常清——玩家自己走开仍然放弃。
    // 飞行怪不按高度跳过（2026-12-20 删）：2D 卷轴里玩家 position.y 恒 = 地面 + 身高（飞行只是视觉，从不写回 y），
    // 「玩家高度 − 怪高度 > FLY_COLLISION_THRESHOLD」没有任何合法触发场景；y 轴尺度（BIRD 8~25）又没按 heroUnits 缩放，
    // 阈值 heroUnits × 1.5 ≈ 17 → 麒麟刷高（y > 19，65%）就被跳过 → 按钮落到远处的怪 / 周围没怪就消失。
    const target = this._enemyTarget;
    if (target && (!this.transientState.sceneMonsters.includes(target)
        || (!this._attackWalking && this._dist(playerPos.x, playerPos.z, target.position.x, target.position.z) >= DETECTION_RANGE))) {
        this._enemyTarget = null;
    }

    let nearestEnemy = this._enemyTarget;
    let nearestDistance = this._enemyTarget ? 0 : Infinity;   // 点选目标距离记 0：循环里不会被任何怪顶掉

    // 遍历所有场景怪物，找到最近的敌人（飞行怪同样参与，见上）
    // （碰撞距离 COLLISION_THRESHOLD 只用于障碍推挤；攻击按钮在感知范围内就亮，不用走到位）
    for (let i = 0; i < this.transientState.sceneMonsters.length; i++) {
        const monster = this.transientState.sceneMonsters[i];
        const distance = this._dist(playerPos.x, playerPos.z, monster.position.x, monster.position.z);

        // 记录最近的敌人
        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestEnemy = monster;
        }
    }

    // 关注目标没变时不重写 DOM（2026-12-19 玩家 report：站着不动 / 怪走开时关注环 + 攻击按钮也要自动收；
    // qmap.js::animateMapScene 每 6 帧会调一次这里，不能每帧重建卡片 / 重绑 onclick）
    if (nearestDistance < DETECTION_RANGE && nearestEnemy) {
        if (this._focusEnemyInfo !== nearestEnemy || this.transientState.enemy !== nearestEnemy) {
            this._focusEnemyInfo = nearestEnemy;
            this.showAttackConfirmation(nearestEnemy);
        }
    } else if (this._focusEnemyInfo !== null) {
        // 玩家离开了所有敌人的感知范围（或怪走开了），清除敌人信息（关注环 / 攻击按钮 / 可能还钉着的卡）
        this._focusEnemyInfo = null;
        this.transientState.battle.inBattle = false;
        this.clearEnemyInfo();
        this.transientState.enemy = null;
    }
};

// 销毁当前所有场景壳（地图壳 mapScene / 战斗壳 battleScene），各自置 null。
// 场景壳生命周期（2026-12 拆分 battle3D 之后）：
//   this.mapScene    —— qmap.js::initMapScene 建的 2D 卷轴地图壳（PLAYER_BOUNDARY / minimapCamera / enemies / obstacles）
//   this.battleScene —— battle2d.js::createBattleScene 建的 2D 战斗壳（battleEnemies / pet / _b2dState）
//   两者互斥：任一时刻最多一个非 null。进战斗时 createBattleScene 先销毁地图壳；战后 closeBattleModal 销毁战斗壳，
//   再 restoreMapScene 重建地图壳。地图状态靠 this.mapState（playerPosition + sceneMonsters）跨战斗保留，不靠壳本身。
//   particleSystems 两种壳都有，统一在这里清。
EndlessCultivationGame.prototype._disposeSceneShells = function() {
    for (const key of ['battleScene', 'mapScene']) {
        const shell = this[key];
        if (!shell) continue;
        if (shell.particleSystems) {
            shell.particleSystems.forEach(ps => { try { ps.dispose(); } catch (e) { console.log('清理粒子系统失败:', e); } });
            shell.particleSystems = [];
        }
        if (shell.engine) {
            try { shell.engine.dispose(); } catch (e) { console.log(`清理 ${key} 引擎失败:`, e); }
        }
        this[key] = null;
    }
};

// 恢复地图场景（从战斗退出时调用）
EndlessCultivationGame.prototype.restoreMapScene = function() {
    console.log('恢复地图场景...');

    // ✅ 先清理所有战斗临时状态（必须在场景壳 = null 之前）
    if (typeof this.clearBattleStates === 'function') {
        this.clearBattleStates();
    }

    // ✅ 销毁现有场景壳：从战斗退出时是战斗壳（battleScene）；防御上也清一次地图壳（刷新 / 切图时可能残留）。
    //   两个壳互斥：任一时刻最多一个非 null（见 docs/systems/map-system.md「场景壳生命周期」）。
    this._disposeSceneShells();
    this.transientState.battle.inBattle = false;
    this.isMoving = false;
    this._attackWalking = false;
    this._autoAdvanceWalking = false;

    // 恢复场景怪物状态
    if (this.mapState && this.mapState.sceneMonsters) {
        const enemyDefeated = this.transientState.enemy && this.transientState.enemy.hp <= 0;

        if (enemyDefeated) {
            // 用 uid 定位被击败的那一只（cellIndex 会重复：同营地多只怪可能同格，按 cellIndex 过滤会把同格的其它怪一起删掉）
            const defeatedUid = this.transientState.enemy.uid;
            const before = this.mapState.sceneMonsters.length;
            this.mapState.sceneMonsters = this.mapState.sceneMonsters.filter(monster => monster.uid !== defeatedUid);
            if (defeatedUid === undefined || this.mapState.sceneMonsters.length === before) {
                // 老存档/任务 BOSS 没有 uid：退回 cellIndex（保持旧行为）
                const ci = this.transientState.enemy.cellIndex;
                if (ci !== undefined) this.mapState.sceneMonsters = this.mapState.sceneMonsters.filter(monster => monster.cellIndex !== ci);
            }
        }

        this.transientState.sceneMonsters = JSON.parse(JSON.stringify(this.mapState.sceneMonsters));

        // 不在这里刷新（哪怕全图打空）：分段刷新由玩家跨段时触发（refreshZoneIfEmpty），
        // 雾带遮着看不见刷怪过程；站在原地不会凭空出现怪
        this.renderMiniMap();
    } else {
        // 没有地图状态，生成新地图
        this.generateMiniMap();
    }

    // 清空敌人信息
    this.clearEnemyInfo();

    // 重新初始化探险场景
    this.initMapScene();

    // BGM（2026-12-22）：退出战斗回到大地图 → 按当前地图 + 章节切回章节曲（MapBgm；宗门 / 未配图静默）。
    // 幂等：同图同章继续播不重头；战斗曲在 createBattleScene 时已被 playBattle 停掉，这里选不出新元素就 stop。
    if (window.MapBgm) {
        if (!window.mapBgm) window.mapBgm = new MapBgm();
        window.mapBgm.playMap(this);
    }

    // 恢复玩家位置：initMapScene 同步创建 player 壳，这里直接写入；
    // qmap 建场景时会读 player.position 立即定位摄像机，镜头不会先回出生点再滑过来
    if (this.mapState && this.mapState.playerPosition && this.mapScene && this.mapScene.player) {
        this.mapScene.player.position.copyFrom(this.mapState.playerPosition);
    }
};

// 更新地图背景（UI 入口；2D 卷轴背景由 qmap.js 的 initMapScene 按地图类型加载）
EndlessCultivationGame.prototype.updateMapBackground = function() {
    if (this.metadata.mapBackgrounds.length === 0) return;
    const currentBackground = this.metadata.mapBackgrounds[this.persistentState.currentBackgroundIndex];
    if (!currentBackground) return;

    // 更新地图名称显示
    const mapNameElement = document.getElementById('current-map-name');
    if (mapNameElement) {
        mapNameElement.textContent = currentBackground.name;
    }

    // 地图换了，小地图长条的主题色/怪物都变了
    this.renderMiniMap(true);
};

// 切图（travelToMap）后的呈现层处理：卷轴背景、怪物立绘、镜头都是按地图类型加载的，
// 不重建场景的话左上角名字换了、画面还是旧地图。travelToMap 已把 mapZone 重置为 0，玩家回到新地图的出生点（左段入口）。
// 由 game.travelToMap 在 generateMiniMap 之后调用；启动（game.js init）和退出战斗（restoreMapScene）
// 各自直接走 initMapScene，不经过这里。
EndlessCultivationGame.prototype.onMapChanged = function () {
    if (typeof this.initMapScene !== 'function') return;
    this.isMoving = false;
    if (this.mapScene && this.mapScene.player) {
        const ps = this.persistentState;
        this.mapScene.player.position.x = this.getSpawnX(this.mapScene.PLAYER_BOUNDARY, ps && ps.mapZone, ps && ps.mapAtEnd);
        this.mapScene.player.position.z = 0;
    }
    this.initMapScene();
};

// ==================== 强制生成任务Boss ====================

// 强制刷出当前主线任务需要的Boss并高亮显示
EndlessCultivationGame.prototype.forceSpawnQuestBoss = function() {
    // 宗门没有怪：任务 BOSS 也不在这里出（玩家在宗门点"挑战 BOSS"会先被引导去野外图）
    if (typeof this.isSectMap === 'function' && this.isSectMap()) {
        this.addBattleLog('宗门内不可挑战妖兽，请先前往野外地图。');
        return false;
    }
    if (!this.mainQuestSystem) {
        this.addBattleLog('主线任务系统未初始化！');
        return false;
    }

    const questDef = this.mainQuestSystem.getCurrentQuestDef();
    const questState = this.mainQuestSystem.getCurrentQuestState();

    if (!questDef || !questState || questState.completed) {
        this.addBattleLog('没有进行中的主线任务！');
        return false;
    }

    // 查找 kill_boss 类型的目标
    const bossObjective = questState.objectives.find(
        o => o.type === 'kill_boss' && o.targetBoss && (o.current !== true)
    );

    if (!bossObjective) {
        this.addBattleLog('当前任务不是Boss挑战任务！');
        return false;
    }

    const targetBossName = bossObjective.targetBoss;

    // 检查场景中是否已有该Boss
    const existingBoss = this.transientState.sceneMonsters.find(
        m => m.name && m.name.includes(targetBossName) && m.isBoss
    );
    if (existingBoss) {
        this.addBattleLog(`${targetBossName} 已在场景中，尝试高亮显示...`);
        this.highlightMiniMapBoss(targetBossName);
        return true;
    }

    // 从全局enemyTypes中查找该敌人模板
    const selectedEnemyType = this.metadata.enemyTypes.find(e => e.name === targetBossName);
    if (!selectedEnemyType) {
        this.addBattleLog(`未找到Boss模板：${targetBossName}`);
        return false;
    }

    // 任务 BOSS 的等级 = 和本章野生 BOSS 一样（mapChapter.js::rollEnemyLevel，右段顶点）；没挂章节模块 → 玩家 + 2
    const enemyLevel = typeof this.rollEnemyLevel === 'function'
        ? this.rollEnemyLevel({ zone: 2, kind: 'boss' })
        : Math.max(1, this.calculateTotalLevel(this.persistentState.player) + 2);
    const bonus = 1.0; // Boss 倍率（掉落 / 显示用；属性走 EnemyScaling）

    // 主线 BOSS：和地图 BOSS 同一标尺（EnemyScaling，kind = boss），不再单独一条百分比直线；种族档按它所属地图的种族池分位
    const scaled = window.EnemyScaling.scaleEnemy(
        selectedEnemyType, enemyLevel, 'boss',
        window.EnemyScaling.poolFor(selectedEnemyType, this.metadata.mapEnemyMapping, this.metadata.enemyTypes),
        this.metadata.realmConfig
    );
    // 输出优势归一化（2026-12-23 平衡 §8.2①）：与 createEnemy 同一标尺，任务 BOSS 也吃玩家输出优势
    const normalized = window.EnemyScaling.normalizeByPowerDefault(scaled, enemyLevel,
        typeof this.getPlayerPowerProfile === 'function' ? this.getPlayerPowerProfile() : null,
        this.metadata.realmConfig
    );
    const finalHp = normalized.hp;
    const finalAttack = normalized.attack;
    const finalDefense = normalized.defense;
    const finalSpeed = normalized.speed;
    const finalLuck = normalized.luck;

    // 飞行怪：数据驱动（enemyTypes[].flying），BOSS 也不特殊对待（按种族）
    const isFlyingEnemy = selectedEnemyType.flying === true;
    const flyHeight = isFlyingEnemy ?
        SIZES.BIRD_MIN_HEIGHT + CombatEngine.rand() * (SIZES.BIRD_MAX_HEIGHT - SIZES.BIRD_MIN_HEIGHT) : 0;

    // 在玩家前方随机位置生成（距离15-40单位）
    const playerPos = this.mapScene ? this.mapScene.player.position : null;
    const spawnAngle = CombatEngine.rand() * Math.PI * 2;
    const spawnDist = 15 + CombatEngine.rand() * 25;
    let enemyX = playerPos ? playerPos.x + Math.cos(spawnAngle) * spawnDist : Math.cos(spawnAngle) * spawnDist;
    const enemyZ = playerPos ? playerPos.z + Math.sin(spawnAngle) * spawnDist : Math.sin(spawnAngle) * spawnDist;
    // 不落在右边界贴地传送阵上（qchapter.js::PORTAL_DIAMETER = 10：法阵中心离边界 6、占 x [B−11, B−1] = [106,116]）：
    // 玩家站在尽头召唤时随机落点很容易正好压在法阵上 → x 钳到 B − 20（中心 97，BOSS 立绘右缘 ≈ 101 < 106，留 5 单位余量）
    const pb = this._mapBoundary(this.mapScene && this.mapScene.PLAYER_BOUNDARY);
    enemyX = Math.max(-pb + 4, Math.min(pb - 20, enemyX));

    // 找一个空闲的小地图格子
    const usedCells = new Set(this.transientState.sceneMonsters.map(m => m.cellIndex));
    let cellIndex = -1;
    for (let i = 0; i < 49; i++) {
        if (i === 24 || !usedCells.has(i)) { cellIndex = i; break; }
    }
    if (cellIndex === -1) cellIndex = Math.floor(CombatEngine.rand() * 48);

    const enemyInfo = {
        level: enemyLevel,
        hp: finalHp,
        maxHp: finalHp,
        attack: finalAttack,
        defense: finalDefense,
        speed: finalSpeed,
        luck: finalLuck,
        energy: 100,
        maxEnergy: 100,
        isElite: false,
        isBoss: true,
        bonus: bonus,
        name: `BOSS${selectedEnemyType.name}`,
        icon: 'fa-star',
        image: selectedEnemyType.image,
        expMultiplier: selectedEnemyType.expMultiplier * 2.0,
        resourceMultiplier: selectedEnemyType.resourceMultiplier * 2.0,
        position: { x: enemyX, z: enemyZ, y: flyHeight },
        isFlying: isFlyingEnemy,
        baseName: selectedEnemyType.name,
        id: selectedEnemyType.id || selectedEnemyType.name,
        cellIndex: cellIndex,
        questBoss: true, // 标记为任务Boss
        chapter: typeof this.getCurrentChapterIndex === 'function' ? this.getCurrentChapterIndex() : undefined,   // 也算本章 BOSS 击杀（章节门槛）
        zone: 2,
        uid: this._nextEnemyUid = (this._nextEnemyUid || 0) + 1
    };

    // 添加到场景怪物数据
    this.transientState.sceneMonsters.push(enemyInfo);

    // 创建呈现（qmap 的 createEnemyGroup 自己会把条目 push 进 mapScene.enemies、挂血条、按立绘半径注册障碍）
    if (this.mapScene && this.mapScene.scene) {
        this.createEnemyGroup(enemyInfo);
    }

    // 刷新小地图
    this.renderMiniMap();

    // 高亮Boss
    this.highlightMiniMapBoss(targetBossName);

    this.addBattleLog(`已强制召唤任务Boss：BOSS${targetBossName}！`);
    return true;
};
