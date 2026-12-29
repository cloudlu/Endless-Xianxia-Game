// map-minimap.js — 探险场景·卷轴小地图长条（#minimap-canvas 2D 绘制）（2026-12-29 自 map.js 单体拆出，TODO L116；行为零变化）
// 分工：renderMiniMap（主题色背景条 / 视野框 / 地标菱形 / 怪物点 / 迷雾 / 玩家点 / 任务 BOSS 脉冲圈）、
//       onMiniMapClick（点长条走过去）、highlightMiniMapBoss。由 qmap 帧循环每 ~6 帧调一次。
// 依赖：map.js 先加载；原生 canvas 2d，无渲染库；DOM 访问带 null 守卫（弹窗隐藏只记脏标记）。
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
