// battle2d-fx.js — 2D 战斗特效（刀光 / 暴击 / 技能爆发 / 治疗 / 闪避 / 击杀 / 护盾破裂）+ 抖屏 / 闪光
//
// 全部用 PIXI.Graphics 程序化绘制，不依赖任何贴图；推进到 battleScene._b2dState.effects，由 battle2d.js 的 tick 按进度驱动。
// 接口签名与原 battle3d.js 完全一致（combatlogic.js / game.js 零改动）：
//   position 参数是逻辑层给的 {x, y, z}（y 是 3D 躯干高度 1.0），这里忽略 y，按角色实际躯干位置算。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined' || !window.B2D) return;
    const P = EndlessCultivationGame.prototype;
    const B2D = window.B2D;

    // '#ffcc00' / '#ffffff' / {r,g,b} / 'gold' / 'red' → 0xRRGGBB
    function toHex(c, dflt) {
        if (c === undefined || c === null) return dflt;
        if (typeof c === 'number') return c;
        if (typeof c === 'string') {
            const s = c.trim();
            if (/^#?[0-9a-f]{6}$/i.test(s)) return parseInt(s.replace('#', ''), 16);
            if (/^#?[0-9a-f]{3}$/i.test(s)) { const h = s.replace('#', ''); return parseInt(h[0] + h[0] + h[1] + h[1] + h[2] + h[2], 16); }
            const named = { gold: 0xffd54f, red: 0xff5252, white: 0xffffff, green: 0x66bb6a, blue: 0x42a5f5, yellow: 0xffeb3b, purple: 0xab47bc, orange: 0xff9800 };
            return named[s.toLowerCase()] !== undefined ? named[s.toLowerCase()] : dflt;
        }
        if (typeof c === 'object') {
            return (((Math.round((c.r || 0) * 255) << 16) | (Math.round((c.g || 0) * 255) << 8) | Math.round((c.b || 0) * 255)) >>> 0) || dflt;
        }
        return dflt;
    }
    B2D.toHex = toHex;

    const ELEMENT_COLORS = {
        fire: 0xff5722, ice: 0x4fc3f7, lightning: 0xee82ff, wind: 0x81c784, earth: 0xbcaaa4,
        water: 0x29b6f6, dark: 0x7e57c2, light: 0xfff59d, wood: 0x66bb6a, metal: 0xcfd8dc,
        thunder: 0xee82ff,   // SkillFx 表的雷电技能写的是 thunder（寂灭一击 / 鸿蒙紫气 / 神识感应）；和 lightning 同色。
                             // P2 修（2026-12-23）：原金黄 0xffee58 → 紫雷 0xee82ff（鸿蒙紫气名字是「紫气」，金黄违和）；
                             // 与 SkillFx.ELEMENT_HEX 同一套，battle2d-fx.test.js / SkillFx.test.js 锁两表不漂移
    };
    // 元素 → '#rrggbb'（battle2d-ui.js 的技能名横幅描边用；battle2d-ui 在本文件之后加载）
    B2D.elementColorHex = function (element, fallback = '#3b2f2f') {
        const c = ELEMENT_COLORS[element];
        return c ? '#' + c.toString(16).padStart(6, '0') : fallback;
    };
    // 元素 → {r,g,b} 0~1（B2D.rgbToInt 的输入格式；battle2d.js 的 S4b 光效贴图默认层 tint 用）；未知 → null
    B2D.elementRgb = function (element) {
        const c = ELEMENT_COLORS[element];
        return c ? { r: ((c >> 16) & 255) / 255, g: ((c >> 8) & 255) / 255, b: (c & 255) / 255 } : null;
    };

    // 目标位置：优先按 target（shell）取躯干；否则按 position.x 找最近角色
    function anchor(game, target, position) {
        return B2D.resolvePos(game, target, position);
    }

    // 往场景里放一个特效：g 已加到 fxLayer；update(progress) 每帧调用；结束自动 destroy
    function push(game, g, dur, update, extra) {
        const st = B2D.state(game);
        if (!st || !g) return null;
        st.fxLayer.addChild(g);
        const e = Object.assign({ g, t0: Date.now(), dur, update }, extra || {});
        st.effects.push(e);
        return e;
    }

    // ==================== 普攻 / 暴击 ====================

    // 冲击波：圆环从中心扩散 + 几条放射线
    P.createAttackEffect = function (position, color = '#ffffff') {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const pos = anchor(this, null, position);
        if (!pos) return;
        const col = toHex(color, 0xffffff);
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y);
        const lines = 6, rot = Math.random() * Math.PI;
        push(this, g, 320, (p) => {
            g.clear();
            const r = 10 + p * 70;
            g.circle(0, 0, r).stroke({ width: Math.max(1, 6 * (1 - p)), color: col, alpha: 1 - p });
            g.circle(0, 0, r * 0.6).stroke({ width: Math.max(1, 3 * (1 - p)), color: 0xffffff, alpha: (1 - p) * 0.8 });
            for (let i = 0; i < lines; i++) {
                const a = rot + i * Math.PI * 2 / lines;
                const r0 = r * 0.7, r1 = r + 26 * (1 - p);
                g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0).lineTo(Math.cos(a) * r1, Math.sin(a) * r1)
                 .stroke({ width: 2, color: col, alpha: (1 - p) * 0.9 });
            }
        });
    };

    // 暴击：更大的金色冲击 + 十字星芒 + 文字"暴击"由 showDamage 负责
    P.createCriticalHitEffect = function (position, color = 'gold') {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const pos = anchor(this, null, position);
        if (!pos) return;
        const col = toHex(color, 0xffd54f);
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y);
        const rot = Math.random() * Math.PI;
        push(this, g, 450, (p) => {
            g.clear();
            const r = 20 + p * 120;
            g.circle(0, 0, r).stroke({ width: Math.max(1, 10 * (1 - p)), color: col, alpha: 1 - p });
            g.circle(0, 0, r * 0.55).stroke({ width: Math.max(1, 5 * (1 - p)), color: 0xffffff, alpha: (1 - p) * 0.9 });
            // 4 道星芒
            for (let i = 0; i < 4; i++) {
                const a = rot + i * Math.PI / 2;
                const L = r * 1.4;
                g.moveTo(0, 0).lineTo(Math.cos(a) * L, Math.sin(a) * L).stroke({ width: Math.max(1, 7 * (1 - p)), color: 0xffffff, alpha: 1 - p });
            }
        });
    };

    // ==================== 技能 ====================

    // 蓄力：角色周围聚拢的光点 + 扩散环（负向扩散 = 吸入）
    P.createSkillChargeEffect = function (position, skillColor, duration = 500) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const pos = anchor(this, null, position);
        if (!pos) return;
        const col = toHex(skillColor, 0x42a5f5);
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y);
        const dots = Array.from({ length: 10 }, (_, i) => ({ a: i * Math.PI * 2 / 10 + Math.random() * 0.3, r: 90 + Math.random() * 40 }));
        push(this, g, duration, (p) => {
            g.clear();
            // 吸入的光点
            for (const d of dots) {
                const r = d.r * (1 - p);
                const a = d.a + p * 1.2;
                g.circle(Math.cos(a) * r, Math.sin(a) * r, 4 * (1 - p) + 2).fill({ color: col, alpha: 0.9 * (1 - p * 0.5) });
            }
            // 扩散环
            g.circle(0, 0, 10 + p * 50).stroke({ width: 3, color: col, alpha: (1 - p) * 0.8 });
        });
    };

    // 元素爆发：按元素颜色的大爆炸（环 + 粒子 + 光柱）
    P.createSkillBurstEffect = function (position, elementType) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const pos = anchor(this, null, position);
        if (!pos) return;
        const col = ELEMENT_COLORS[elementType] || 0x42a5f5;
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y);
        const parts = Array.from({ length: 14 }, () => ({ a: Math.random() * Math.PI * 2, v: 120 + Math.random() * 160, s: 3 + Math.random() * 5 }));
        const rot = Math.random() * Math.PI;
        push(this, g, 600, (p) => {
            g.clear();
            const ease = 1 - Math.pow(1 - p, 3);
            g.circle(0, 0, 20 + ease * 150).stroke({ width: Math.max(1, 12 * (1 - p)), color: col, alpha: 1 - p });
            g.circle(0, 0, 10 + ease * 90).fill({ color: col, alpha: (1 - p) * 0.35 });
            // 粒子飞散
            for (const q of parts) {
                const r = q.v * ease;
                g.circle(Math.cos(q.a) * r, Math.sin(q.a) * r, q.s * (1 - p)).fill({ color: p < 0.4 ? 0xffffff : col, alpha: 1 - p });
            }
            // 光柱（竖向）
            if (p < 0.6) {
                const w = 18 * (1 - p / 0.6);
                g.rect(-w / 2, -260, w, 260).fill({ color: 0xffffff, alpha: (1 - p / 0.6) * 0.55 });
                g.rect(-w * 1.6 / 2, -260, w * 1.6, 260).fill({ color: col, alpha: (1 - p / 0.6) * 0.3 });
            }
            // 三道斜切
            for (let i = 0; i < 3; i++) {
                const a = rot + i * Math.PI * 2 / 3;
                g.moveTo(Math.cos(a) * 20, Math.sin(a) * 20).lineTo(Math.cos(a) * 180 * ease, Math.sin(a) * 180 * ease)
                 .stroke({ width: 3, color: 0xffffff, alpha: (1 - p) * 0.7 });
            }
        });
    };

    // ==================== 生存类 ====================

    // 治疗：玩家脚下升起的绿色光点 + 上升的十字
    P.createHealEffect = function () {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d || !b3d.player) return;
        const pos = anchor(this, b3d.player);
        if (!pos) return;
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y + 40);
        const parts = Array.from({ length: 12 }, () => ({ x: (Math.random() - 0.5) * 120, h: 160 + Math.random() * 80, s: 4 + Math.random() * 4, d: Math.random() * 0.3 }));
        push(this, g, 900, (p) => {
            g.clear();
            g.ellipse(0, 60, 70 * (1 - p * 0.5), 18 * (1 - p * 0.5)).stroke({ width: 3, color: 0x66bb6a, alpha: 1 - p });
            for (const q of parts) {
                const pp = Math.max(0, Math.min(1, (p - q.d) / (1 - q.d)));
                if (pp <= 0) continue;
                const y = 60 - pp * q.h;
                const a = 1 - pp;
                // 小十字
                g.rect(q.x - q.s, y - 1.5, q.s * 2, 3).fill({ color: 0x81c784, alpha: a });
                g.rect(q.x - 1.5, y - q.s, 3, q.s * 2).fill({ color: 0xa5d6a7, alpha: a });
            }
        });
    };

    // 闪避：残影 + "嗖"的风线
    P.createDodgeEffect = function (position) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const pos = anchor(this, null, position);
        if (!pos) return;
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y);
        const lines = Array.from({ length: 5 }, (_, i) => ({ y: -50 + i * 25 + (Math.random() - 0.5) * 10, L: 80 + Math.random() * 60, d: Math.random() * 0.25 }));
        push(this, g, 400, (p) => {
            g.clear();
            for (const l of lines) {
                const pp = Math.max(0, Math.min(1, (p - l.d) / (1 - l.d)));
                const x = -60 - pp * l.L;
                g.moveTo(x, l.y).lineTo(x - l.L * 0.6, l.y).stroke({ width: 2, color: 0xffffff, alpha: (1 - pp) * 0.8 });
            }
            g.circle(0, 0, 40 + p * 30).stroke({ width: 2, color: 0xb3e5fc, alpha: (1 - p) * 0.6 });
        });
    };

    // 护盾破裂：蓝色碎片四散
    P.createShieldBreakEffect = function (position) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const pos = anchor(this, null, position);
        if (!pos) return;
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y);
        const parts = Array.from({ length: 10 }, () => ({ a: Math.random() * Math.PI * 2, v: 80 + Math.random() * 120, s: 6 + Math.random() * 8, rot: Math.random() * Math.PI }));
        push(this, g, 500, (p) => {
            g.clear();
            for (const q of parts) {
                const r = q.v * p;
                const x = Math.cos(q.a) * r, y = Math.sin(q.a) * r + p * p * 60;   // 带一点下坠
                g.moveTo(x, y).lineTo(x + Math.cos(q.rot) * q.s, y + Math.sin(q.rot) * q.s)
                 .lineTo(x + Math.cos(q.rot + 2) * q.s, y + Math.sin(q.rot + 2) * q.s).closePath()
                 .fill({ color: 0x90caf9, alpha: 1 - p });
            }
        });
    };

    // 击杀：敌人位置的灵魂升天 + 灰化粒子
    P.createKillEffect = function (position) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;
        const pos = anchor(this, null, position);
        if (!pos) return;
        const g = new PIXI.Graphics();
        g.position.set(pos.x, pos.y);
        const parts = Array.from({ length: 16 }, () => ({ x: (Math.random() - 0.5) * 100, v: 60 + Math.random() * 120, s: 3 + Math.random() * 5, d: Math.random() * 0.3 }));
        push(this, g, 900, (p) => {
            g.clear();
            g.circle(0, 0, 30 + p * 110).stroke({ width: Math.max(1, 6 * (1 - p)), color: 0xffffff, alpha: 1 - p });
            for (const q of parts) {
                const pp = Math.max(0, Math.min(1, (p - q.d) / (1 - q.d)));
                g.circle(q.x, -pp * q.v - pp * pp * 40, q.s * (1 - pp)).fill({ color: p < 0.5 ? 0xffe0b2 : 0xbdbdbd, alpha: 1 - pp });
            }
        });
    };

    // ==================== 屏幕效果 ====================

    P.cameraShake = function (intensity = 0.08, duration = 250) {
        // 震荡开关（用户要求可在设置里关）：settings.cameraShake 缺省 = 开；老档零迁移。
        // hitFx 打玩家的镜头语言也走这里，统一拦在入口。
        if (this.persistentState?.settings?.cameraShake === false) return;
        const st = B2D.state(this);
        if (!st || !st.root) return;
        // 原 3D 的 intensity 是相机弧度；这里按画布高度换算成像素幅度（0.08 ≈ 14px）
        const amp = Math.max(4, intensity * (st.G ? st.G.H : 600) * 0.3);
        st.shake = { t0: B2D.now(this.battleScene), dur: duration, amp };
    };

    // v3.9 语义修正（用户「所有技能都会先黑屏一次，就是屏幕颜色不一样」）：lightFlash 从「盖色矩形」改「加色发光」——
    // 旧版 alpha 0.5 深色矩形直接蒙在画面上，深色元素（dark/earth/metal）= 黑屏一下；3D 原版这函数是调光照强度（照亮），
    // 2D 直译成了蒙暗，方向反了。改 blendMode 'add'（加色 ONLY）：元素色提亮画面而不是蒙住画面，深色元素不再变黑屏；
    // 白闪（color null）语义不变。生命期契约不动（st.flash 加层 → tick 淡出 → 时长后移除，battle2d-fx.test.js L50）
    P.lightFlash = function (intensity = 3.0, duration = 200, color = null) {
        const st = B2D.state(this);
        if (!st || !st.flashLayer) return;
        if (st.flash) { st.flash.g.destroy(); st.flash = null; }
        const col = toHex(color, 0xffffff);
        const g = new PIXI.Graphics();
        const W = st.G ? st.G.W : 800, H = st.G ? st.G.H : 600;
        g.rect(-400, -400, W + 800, H + 800).fill({ color: col, alpha: 1 });
        g.blendMode = 'add';
        g.alpha = Math.min(0.5, intensity / 8);        // add 混合下 0.5 已是很强的提亮；旧 0.85 盖色语义不再适用
        st.flashLayer.addChild(g);
        st.flash = { t0: B2D.now(this.battleScene), dur: duration, g, a0: g.alpha };
    };
})();
