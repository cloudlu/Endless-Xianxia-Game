// 探险场景模块 (map.js)
// 探险地图的逻辑层：怪物分布（卷轴营地布局）、寻路/移动、碰撞检测、场景状态保存与恢复。
// 2D Q 版渲染（PixiJS）在 qmap.js 里，它覆盖了本模块的 initMapScene / animateMapScene / handleXxx 等呈现方法。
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

// ==================== 探险地图场景初始化（initMapScene 由 qmap.js 覆盖） ====================

// ==================== 小地图系统 ====================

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

// 卷轴小地图长条（#minimap-canvas）：x 轴 = 世界 x 轴（左→右 = 弱→强），z 轴用点的上下偏移表示远近。
// 元素：3 段主题色背景条 · 当前视野框 · 地标菱形（到访绿 / 未到访金）· 怪物点（红=普通 / 橙=精英 / 金=BOSS / 灰=已击败）· 迷雾（未走过的右侧，雾里怪 / 地标不画）· 玩家白点 · 任务 BOSS 脉冲圈
// 点击长条 → 走到对应 x（z 取点击处的上下位置），保留"点小地图走过去"的交互
// 由 qmap.animateMapScene 每 ~6 帧调用（玩家移动时视野框/白点要跟着动）；弹窗隐藏时直接跳过
const MINIMAP_W = 640, MINIMAP_H = 128;
// 未接 qmap 时的默认主题色（qmap 壳会覆盖 mapScene.minimapTheme = [左, 中, 右]）
const MINIMAP_DEFAULT_THEME = ['#2e7d32', '#43a047', '#1b5e20'];
// '#rrggbb' → 'r,g,b' 并乘 k 压暗（迷雾色 = 主题色暗版）；解析不了退回中性暗灰（保证拼进 rgba() 一定合法）
function darkenHex(hex, k) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    const n = m ? parseInt(m[1], 16) : 0x3e2723;
    return `${Math.round((n >> 16 & 255) * k)},${Math.round((n >> 8 & 255) * k)},${Math.round((n & 255) * k)}`;
}

EndlessCultivationGame.prototype.renderMiniMap = function(force) {
    const cv = document.getElementById('minimap-canvas');
    if (!cv) return;
    const popup = document.getElementById('mini-map-popup');
    const visible = popup && !popup.classList.contains('hidden');
    // 弹窗隐藏时不重绘（每帧调用会白费），但记住"脏"状态，下次打开时强制画一次
    if (!visible) { this._minimapDirty = true; return; }
    if (this._minimapDirty || force) this._minimapDirty = false;

    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);

    const b3d = this.mapScene || {};
    const B = b3d.PLAYER_BOUNDARY || SIZES.PLAYER_BOUNDARY;
    const toX = wx => (wx + B) / (B * 2) * W;

    // ---- 背景：3 段主题色，段间渐变（段长按 3/2/2 列对应的背景图长度近似）----
    const theme = (Array.isArray(b3d.minimapTheme) && b3d.minimapTheme.length === 3) ? b3d.minimapTheme : MINIMAP_DEFAULT_THEME;
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0.00, theme[0]);
    grad.addColorStop(0.38, theme[0]);
    grad.addColorStop(0.46, theme[1]);
    grad.addColorStop(0.66, theme[1]);
    grad.addColorStop(0.74, theme[2]);
    grad.addColorStop(1.00, theme[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, H / 2 - 14, W, 28);
    // ---- 背景条上下描一层暗边，立体感 ----
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, H / 2 - 14, W, 3);
    ctx.fillRect(0, H / 2 + 11, W, 3);

    // ---- 迷雾（2026-12-20，mapChapter.js::getExploredRatio）：未走过的右侧盖半透明雾，边缘羽化；雾里的怪 / 地标不画 ----
    const explored = typeof this.getExploredRatio === 'function' ? this.getExploredRatio() : 1;
    const fogX = Math.max(0, Math.min(W, explored * W));

    // ---- 视野框：当前屏幕能看到的 x 范围（qmap 提供 camX / viewW，单位像素；没有就画出生点附近）----
    const cam = b3d.minimapCamera;
    if (cam && cam.totalW > 0) {
        const vx = cam.x / cam.totalW * W, vw = Math.min(W, cam.viewW / cam.totalW * W);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(vx, 0, vw, H);
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 2;
        ctx.strokeRect(vx + 1, 1, Math.max(0, vw - 2), H - 2);
    }

    // ---- 地标点（2026-12-20）：小菱形站在雾边上方；到访绿、未到访金 ----
    if (typeof this.getChapterLandmarks === 'function') {
        for (const lm of this.getChapterLandmarks()) {
            const x = toX(lm.wx);
            if (x > fogX + 2) continue;   // 雾里不画
            ctx.save();
            ctx.translate(x, H / 2);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = lm.visited ? '#7CB342' : '#FFD54F';
            ctx.strokeStyle = '#3D2B2B'; ctx.lineWidth = 1.5;
            ctx.fillRect(-4, -4, 8, 8); ctx.strokeRect(-4, -4, 8, 8);
            ctx.restore();
        }
    }

    // ---- 怪物点 ----
    const zToY = wz => H / 2 - 2 + (wz / B) * (H / 2 - 14);   // z 远(+B)在上、近(-B)在下；范围 ±(H/2-14)
    const now = performance.now();
    const hl = this._minimapHighlightName;
    for (const m of (this.transientState.sceneMonsters || [])) {
        if (!m.position) continue;
        const x = toX(m.position.x), y = zToY(m.position.z);
        if (x > fogX + 2) continue;   // 雾里的怪不画（迷雾的意义）
        if (m.isBoss) {
            // BOSS：金点 + 白边 + 常驻呼吸光圈
            const pulse = 1 + Math.sin(now / 300 + x) * 0.15;
            ctx.beginPath(); ctx.arc(x, y, 11 * pulse, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,179,0,0.28)'; ctx.fill();
            ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2);
            ctx.fillStyle = '#ffb300'; ctx.fill();
            ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
        } else if (m.isElite) {
            ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2);
            ctx.fillStyle = '#ff8a65'; ctx.fill();
            ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.stroke();
        } else {
            // 普通怪按战力着色：绿(可打) / 黄(略强) / 红(危险)
            const ep = this.calculateEnemyCombatPower(m), pp = this.calculatePlayerCombatPower();
            ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = ep > pp * 1.5 ? '#ff5252' : ep > pp ? '#ffee58' : '#66bb6a';
            ctx.fill();
        }
        // 任务 BOSS 高亮：白色脉冲圈
        if (hl && m.isBoss && String(m.name || '').includes(hl)) {
            const r = 12 + (now / 120 % 10);
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.lineWidth = 3; ctx.strokeStyle = `rgba(255,255,255,${1 - (r - 12) / 10})`; ctx.stroke();
        }
    }

    // ---- 雾：右侧未探索区盖半透明雾（在怪点之上、玩家点之下：玩家永远站在雾边上，看得见自己）----
    // 雾色 = 该图主题色压暗（统一暗褐在雪地 / 海滩这类冷色图上发脏）；羽化按长条宽 12%（固定 18px 在 640 宽上像硬切）；
    // 越往右越浓（0.62 → 0.86）像「越深越暗」，不画雾边亮线（玩家：「像拼接的」）
    if (fogX < W) {
        const fogRgb = darkenHex(theme[2], 0.55);
        const fade = Math.round(W * 0.12);
        const g = ctx.createLinearGradient(fogX - fade, 0, fogX, 0);
        g.addColorStop(0, `rgba(${fogRgb},0)`);
        g.addColorStop(1, `rgba(${fogRgb},0.62)`);
        ctx.fillStyle = g;
        ctx.fillRect(Math.max(0, fogX - fade), 0, Math.min(fade, fogX), H);
        const g2 = ctx.createLinearGradient(fogX, 0, W, 0);
        g2.addColorStop(0, `rgba(${fogRgb},0.62)`);
        g2.addColorStop(1, `rgba(${fogRgb},0.86)`);
        ctx.fillStyle = g2;
        ctx.fillRect(fogX, 0, W - fogX, H);
    }

    // ---- 玩家：白点 + 蓝边 + 外圈 ----
    const pp = (this.mapScene && this.mapScene.player && this.mapScene.player.position) || { x: 0, z: 0 };
    const hx = toX(pp.x), hy = zToY(pp.z);
    ctx.beginPath(); ctx.arc(hx, hy, 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(41,182,246,0.35)'; ctx.fill();
    ctx.beginPath(); ctx.arc(hx, hy, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#29b6f6'; ctx.stroke();
};

// 小地图长条点击 → 走到对应位置（x 由点击处反算；z 由点击处上下偏移反算）
EndlessCultivationGame.prototype.onMiniMapClick = function(e) {
    if (this.transientState.battle && this.transientState.battle.inBattle) return;
    const cv = document.getElementById('minimap-canvas');
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    const B = (this.mapScene && this.mapScene.PLAYER_BOUNDARY) || SIZES.PLAYER_BOUNDARY;
    const fx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const fy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));   // 0=上(远) 1=下(近)
    const x = fx * B * 2 - B;
    // 点击处对应 renderMiniMap 的 zToY：y = H/2-2 + (z/B)*(H/2-14)
    const z = Math.max(-1, Math.min(1, (fy * 128 - 64 + 2) / (64 - 14))) * B;
    if (this.movePlayerTo) this.movePlayerTo({ x, y: SIZES.GROUND_Y, z }, 'walk');
    setTimeout(() => this.checkSceneMonsterCollision && this.checkSceneMonsterCollision(), 0);
};

// 在小地图上高亮指定 Boss（renderMiniMap 里画脉冲圈；名字匹配 info.name 含 "BOSSxx"）
EndlessCultivationGame.prototype.highlightMiniMapBoss = function(bossName) {
    this._minimapHighlightName = bossName || null;
    this.renderMiniMap(true);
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

// 保存地图场景状态
EndlessCultivationGame.prototype.saveMapState = function() {
    this.mapState = {
        playerPosition: this.mapScene ? this.mapScene.player.position.clone() : null,
        enemies: this.mapScene ? this.mapScene.enemies.filter(e => e.active) : [],
        sceneMonsters: JSON.parse(JSON.stringify(this.transientState.sceneMonsters)),
        needsRefresh: false
    };
};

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

// ==================== 探险控制 ====================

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

// ==================== 寻路 / 碰撞 ====================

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

