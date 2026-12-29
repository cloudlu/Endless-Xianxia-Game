// qmap-input.js — 2D Q 版地图渲染层·输入拾取（点击 / 悬停 / 锚点）
// 由 qmap.js（1314 行单体，2026-12-29 TODO L107）拆分而来；行为零变化。
// 分工：本文件 = 画布点击绑定（怪选中 / 传送门 / 空白行走）+ 坐标拾取 + 敌人命中盒拾取 +
//       详情卡 / 攻击按钮的屏幕锚点换算。共享状态读 window.QM（qmap-core.js 建）。
// 依赖：qmap-core.js 必须先加载（QM 命名空间）；本文件不写 QM.state 的结构，只读 / 只改 Enemies 无关字段。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined' || !window.QM) return;

    const P = EndlessCultivationGame.prototype;
    const QM = window.QM;
    const { Vec3 } = window.QFacing;

    // ==================== 坐标拾取 ====================

    P._qmapPick = function (clientX, clientY) {
        const s = QM.state;
        const mapLayer = QM.getLayer();
        const pixiApp = QM.getApp();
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

    // ==================== 输入 ====================

    P._qmapBindInput = function () {
        const pixiApp = QM.getApp();
        const canvas = pixiApp.canvas;
        if (canvas._qmapBound) return;
        canvas._qmapBound = true;
        canvas.addEventListener('pointerdown', (e) => {
            const game = window.game;
            if (!QM.hasMapScene(game) || game.transientState.battle.inBattle) return;
            // 点在怪身上 = 选中：弹详情卡 + 走到它旁边 + 成为攻击目标（触屏没有 hover，点选是唯一入口）。
            // 走路由 map.js::selectEnemy 自己做（逻辑层拥有决策），这里不走 handleMouseClick
            const hit = game._qmapPickEnemy(e.clientX, e.clientY);
            if (hit) {
                game.hoverEnemy(hit);
                game.selectEnemy(hit);
                return;
            }
            // 地图间传送门（qchapter.js PIXI 场景层物件）：点门 = 传送，吃掉点击不行走。优先级：怪 > 门 > 空白行走
            // （2026-12-23 起 useMapPortal 只弹世界地图面板，不再直接传送；门命中 → 面板接管）
            const pw = typeof game._qchapterPickPortal === 'function' ? game._qchapterPickPortal(e.clientX, e.clientY) : null;
            if (pw) {
                if (typeof game.useMapPortal === 'function') game.useMapPortal(pw);
                return;
            }
            // 宗门传送门（qmap.js 场景层门）：点门 = 打开世界地图面板（旧 DOM 传送阵节点已退役），同样吃掉点击不行走
            if (typeof game._qmapSectGatePick === 'function' && game._qmapSectGatePick(e.clientX, e.clientY)) {
                if (typeof game.showMapSelectionPanel === 'function') game.showMapSelectionPanel();
                return;
            }
            // 点空白：取消选中 + 正常移动
            game.deselectEnemy();
            game.mapScene.scene.pointerX = e.clientX;
            game.mapScene.scene.pointerY = e.clientY;
            game.handleMouseClick();
            setTimeout(() => game.checkSceneMonsterCollision(), 0);
        });
        // 鼠标移到怪身上 → 详情卡；移开 / 离开画布 → 收起（卡本身显示逻辑在 map.js::hoverEnemy / unhoverEnemy）
        let hovered = null;
        canvas.addEventListener('pointermove', (e) => {
            const game = window.game;
            // 战斗中不响应（进战斗时 map.js::encounterEnemy 已 clearEnemyInfo 把卡收掉）
            if (!QM.hasMapScene(game) || game.transientState.battle.inBattle) { hovered = null; return; }
            const hit = game._qmapPickEnemy(e.clientX, e.clientY);
            if (hit === hovered) return;
            hovered = hit;
            if (hit) game.hoverEnemy(hit); else game.unhoverEnemy();
        });
        canvas.addEventListener('pointerleave', () => {
            const game = window.game;
            hovered = null;
            if (QM.hasMapScene(game) && !game.transientState.battle.inBattle) game.unhoverEnemy();
        });
    };

    // 屏幕坐标 → 命中的怪（info）或 null。不走 PIXI 交互系统（输入一直是原生 canvas 事件）：
    // 把 clientX/Y 换到 mapLayer 本地坐标（mapLayer.position = -cam × scale，scale = camScale），
    // 和每帧记在 entry 上的命中盒（脚底锚、向上 hitH、宽 hitW）比对。场景没建 / 没怪 → null。
    P._qmapPickEnemy = function (clientX, clientY) {
        const b3d = this.mapScene;
        const mapLayer = QM.getLayer();
        const pixiApp = QM.getApp();
        if (!b3d || !mapLayer || !QM.state.mapper) return null;
        const rect = pixiApp.canvas.getBoundingClientRect ? pixiApp.canvas.getBoundingClientRect() : { left: 0, top: 0 };
        const sx = pixiApp.screen.width / Math.max(1, rect.width || pixiApp.screen.width);
        const sy = pixiApp.screen.height / Math.max(1, rect.height || pixiApp.screen.height);
        const px = ((clientX - rect.left) * sx - mapLayer.position.x) / mapLayer.scale.x;
        const py = ((clientY - rect.top) * sy - mapLayer.position.y) / mapLayer.scale.y;
        // 多只怪重叠时取屏幕上更靠前（y 大）的那只——和视觉遮挡一致
        let best = null;
        for (const [, e] of QM.state.enemies) {
            if (!e.info || !e.info.position || !e.hitW) continue;
            const ex = e.container.position.x, ey = e.container.position.y;
            if (Math.abs(px - ex) > e.hitW / 2) continue;
            if (py > ey + 6 || py < ey - e.hitH) continue;
            if (!best || ey > best.container.position.y) best = e;
        }
        return best ? best.info : null;
    };

    // 怪的详情卡锚点（屏幕坐标）：名字牌顶部中点再往上 6px。不在地图上的 info → null。
    // 和 _qmapPickEnemy 互为逆变换：layer → canvas 像素 → client（canvas 可能被 CSS 缩放）
    P._qmapEnemyCardAnchor = function (info) {
        const e = info && QM.state.enemies.get(info);
        const mapLayer = QM.getLayer();
        const pixiApp = QM.getApp();
        if (!e || !mapLayer || !QM.state.mapper || e.cardAX === undefined) return null;
        const rect = pixiApp.canvas.getBoundingClientRect ? pixiApp.canvas.getBoundingClientRect() : { left: 0, top: 0 };
        // canvas 可能被 CSS 缩放（client 尺寸 ≠ 渲染尺寸）：层 → canvas 像素 → client；没布局时（0）按 1:1
        const kx = (rect.width || pixiApp.screen.width) / pixiApp.screen.width;
        const ky = (rect.height || pixiApp.screen.height) / pixiApp.screen.height;
        return {
            x: rect.left + (e.cardAX * mapLayer.scale.x + mapLayer.position.x) * kx,
            y: rect.top + (e.cardAY * mapLayer.scale.y + mapLayer.position.y) * ky,
        };
    };

    // 敌人身旁的双剑攻击按钮锚点（屏幕坐标）：立绘右侧、胸口高度，随镜头滚动 / 怪呼吸浮动每帧更新。
    // map.js::_positionEnemyAttackButton 用它摆 fixed 悬浮按钮；不在地图上的 info → null。
    P._qmapEnemyAttackAnchor = function (info) {
        const e = info && QM.state.enemies.get(info);
        const mapLayer = QM.getLayer();
        const pixiApp = QM.getApp();
        if (!e || !mapLayer || !QM.state.mapper) return null;
        const rect = pixiApp.canvas.getBoundingClientRect ? pixiApp.canvas.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
        const kx = (rect.width || pixiApp.screen.width) / pixiApp.screen.width;
        const ky = (rect.height || pixiApp.screen.height) / pixiApp.screen.height;
        const scaleX = mapLayer.scale.x, scaleY = mapLayer.scale.y;
        const x = rect.left + (e.container.position.x * scaleX + mapLayer.position.x) * kx;
        const y = rect.top + ((e.container.position.y - (e.hitH || 100) * 0.45) * scaleY + mapLayer.position.y) * ky;
        const halfW = Math.max(30, (e.hitW || 80) * scaleX * kx * 0.62);
        return { x: x + halfW, y };
    };

})();
