// qbar.js — Q 版血条壳（PixiJS Graphics），地图敌人血条和战斗血条共用一个实现
//
// 兼容逻辑层的旧约定（models.js 时代）：battleScene.*HealthBar.scaling.x = 0.5、isVisible = false。
// 两种渲染都只拿到这个壳，不直接碰 Graphics：
//   地图（qmap.js）：挂在怪物容器头顶，只 setRatio(r)，不要残影（opts.ghost === false）
//   战斗（battle2d.js）：逻辑层直接写 scaling.x；掉血时白条先停在旧值、再慢慢缩到新值（格斗游戏的标准做法）
//
// 残影（ghost）挂在壳的 node 里、画在主条之下；需要每帧 stepGhost(now, dt)（battle2d 的 tick 负责）。
// 回血时白条直接同步不出现。
(function () {
    'use strict';
    if (typeof PIXI === 'undefined') return;

    // 掉血后白条停留（毫秒）/ 之后从旧值缩到新值所用的时间（毫秒）
    const GHOST_HOLD = 450;
    const GHOST_DRAIN = 900;

    // 背景 / 边框色：地图（浅色雪地 / 沙地）和战斗（压暗底图）各一套，保证白条 / 红条都有对比
    const FRAME = { map: 0x3e2723, battle: 0x26150f };

    function makeShell(color, width, opts) {
        opts = opts || {};
        const ghostOn = opts.ghost !== false;
        const g = new PIXI.Graphics();
        const ghostG = ghostOn ? new PIXI.Graphics() : null;
        const frame = FRAME[opts.frame] || FRAME.battle;
        const shell = {
            node: g, color, width: width || 90, _ratio: 1,
            scaling: { x: 1, y: 1, z: 1 },
            position: { x: 0, y: 0, z: 0 },
            parent: null,
            get isVisible() { return g.visible; },
            set isVisible(v) { g.visible = !!v; shell.draw(); },
            get ratio() { return this._ratio; },
            setRatio(r) {
                r = Math.max(0, Math.min(1, r));
                const was = this._ratio;
                this._ratio = r;
                if (ghostG) {
                    if (r < was) {                       // 掉血：白条停在旧值（若已有白条在追，保留更早的旧值）
                        if (!shell.ghost.visible) shell.ghost.ratio = was;
                        shell.ghost.hold = GHOST_HOLD; shell.ghost.visible = true;
                    } else if (r > was) {                 // 回血：白条直接同步并隐藏
                        shell.ghost.ratio = r; shell.ghost.visible = false;
                    }                                     // 不变：不动白条（它可能正在追）
                }
                this.draw();
            },
            ghost: ghostG ? { node: ghostG, ratio: 1, hold: 0, visible: false } : null,
            draw() {
                const w = this.width;
                g.clear();
                g.rect(-w / 2 - 2, -2, w + 4, 14).fill(frame);
                if (this._ratio > 0) g.rect(-w / 2, 0, w * this._ratio, 10).fill(this.color);
                if (ghostG) {
                    const show = g.visible && shell.ghost.visible;         // 主条隐藏时白条也不显示
                    ghostG.visible = !!show;
                    ghostG.clear();
                    if (show && shell.ghost.ratio > this._ratio) {
                        ghostG.rect(-w / 2 + w * this._ratio, 0, w * (shell.ghost.ratio - this._ratio), 10).fill({ color: 0xfff3c4, alpha: 0.85 });
                    }
                }
            },
            stepGhost(now, dt) {
                const gh = shell.ghost;
                if (!ghostG || !gh || !gh.visible) return;
                if (gh.hold > 0) { gh.hold -= dt; return; }      // 停留期：白条不动
                // 从旧值缩到当前值：按比例速度缩（满条 → 空条用 GHOST_DRAIN 毫秒），帧率无关
                const step = Math.min(50, dt) / GHOST_DRAIN;
                if (gh.ratio > shell._ratio + 0.004) { gh.ratio = Math.max(shell._ratio, gh.ratio - step); shell.draw(); }
                else { gh.ratio = shell._ratio; gh.visible = false; shell.draw(); }
            },
            dispose() { g.destroy(); if (ghostG) ghostG.destroy(); }
        };
        // 逻辑层直接写 bar.scaling.x = 0.5（models.js 旧约定）→ setter 把它映射成填充比例
        shell.scaling = {
            _x: 1,
            get x() { return this._x; },
            set x(v) { this._x = v; shell.setRatio(typeof v === 'number' ? v : 1); },
            y: 1, z: 1
        };
        shell.draw();
        return shell;
    }

    window.QBar = { makeShell, GHOST_HOLD, GHOST_DRAIN };
})();
