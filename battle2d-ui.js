// battle2d-ui.js — 2D 战斗的文字叠层（伤害数字 / 灵力变化 / 闪避文字）+ 角色 tooltip
//
// 文字仍是 HTML 元素（字体描边 / 发光用 text-shadow 效果最好），挂在 #battle-scene-container（position: relative）上，
// 坐标直接用画布局部像素（角色壳的 position.x / 身高），不再需要 3D → 屏幕投影。
// 接口签名与原 battle3d.js 完全一致（combatlogic.js / game.js 零改动）。
(function () {
    'use strict';
    if (typeof EndlessCultivationGame === 'undefined' || typeof PIXI === 'undefined' || !window.B2D) return;
    const P = EndlessCultivationGame.prototype;
    const B2D = window.B2D;

    function container() { return document.getElementById('battle-scene-container'); }

    // 文字飘动：向上 100px + 渐隐；暴击先放大再缩小（与原实现一致的时长）
    function floatText(game, el, pos, type) {
        const box = container();
        if (!box) return;
        box.appendChild(el);
        el.style.left = `${pos.x}px`;
        el.style.top = `${pos.y}px`;
        const duration = type === 'crit' ? 1500 : type === 'dodge' ? 800 : type === 'energy' ? 1000 : 1000;
        const startTime = Date.now();
        const step = () => {
            const progress = Math.min((Date.now() - startTime) / duration, 1);
            if (type === 'crit') {
                const scale = 1 + Math.sin(progress * Math.PI) * 0.3;
                el.style.transform = `translate(-50%, -${50 + progress * 100}%) scale(${scale})`;
            } else {
                el.style.transform = `translate(-50%, -${50 + progress * 100}%)`;
            }
            el.style.opacity = String(1 - progress);
            if (progress < 1) { if (box.contains(el)) requestAnimationFrame(step); }
            else if (box.contains(el)) box.removeChild(el);
        };
        requestAnimationFrame(step);
    }

    // 文字锚点：目标头顶（血条之上），加一点随机横向 / 纵向偏移避免重叠。
    // 之前锚在躯干（0.55 身高）再往上 40px，飘字压在立绘身上看不清。
    // target 既可能是角色壳（battleScene.enemy 等），也可能是裸坐标 {x,y,z}，resolvePos 两种都认
    function anchorPos(game, target, jitter) {
        const r = B2D.resolvePos(game, target);
        if (!r) return null;
        const a = r.actor;
        const j = jitter === undefined ? 20 : jitter;
        // 头顶 = 脚底（容器实时 y，含跳跃）- 身高 - 血条区（34 + 14）- 间隙
        const top = (a.container ? a.container.y : 0) - (a.height || 100) - 60;
        return { x: r.x + (Math.random() * 2 - 1) * j, y: top - Math.random() * 10 };
    }

    const STYLES = {
        crit: (v) => `font-size:42px;font-weight:bold;color:#ff6600;text-shadow:0 0 10px #ff0000,0 0 20px #ff6600,2px 2px 4px rgba(0,0,0,.8);`,
        red: (v) => `font-size:24px;font-weight:bold;color:#ff4d4d;text-shadow:2px 2px 4px rgba(0,0,0,.8);`,
        green: (v) => `font-size:24px;font-weight:bold;color:#4caf50;text-shadow:2px 2px 4px rgba(0,0,0,.8);`,
        white: (v) => `font-size:24px;font-weight:bold;color:#fff;text-shadow:2px 2px 4px rgba(0,0,0,.8);`
    };

    P.showDamage = function (target, amount, type = 'red') {
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('battle:damage', { target, amount: Math.floor(amount), type, timestamp: Date.now() });
        }
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d || !b3d.scene) return;
        const pos = anchorPos(this, target);
        if (!pos) return;
        const el = document.createElement('div');
        el.className = 'absolute pointer-events-none select-none whitespace-nowrap';
        el.style.cssText = 'position:absolute;z-index:9999;font-family:"Microsoft YaHei","PingFang SC",sans-serif;';
        const v = Math.floor(amount);
        const kind = type === 'crit' ? 'crit' : type === 'green' ? 'green' : type === 'red' ? 'red' : 'white';
        el.style.cssText += STYLES[kind](v);
        el.textContent = kind === 'crit' ? '💥' + v : kind === 'red' ? '-' + v : kind === 'green' ? '+' + v : String(v);
        floatText(this, el, pos, kind === 'crit' ? 'crit' : 'dmg');
    };

    P.showEnergyChange = function (target, amount) {
        // HUD 顶栏蓝条靠 UIManager 监听 battle:energy 刷新——之前没人发这个事件，战斗中顶栏蓝条永远不动。
        // 放在场景守卫之前：顶栏不依赖战斗场景
        if (typeof eventManager !== 'undefined' && eventManager) {
            eventManager.emit('battle:energy', { target, amount: Math.floor(amount), timestamp: Date.now() });
        }
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d || !b3d.scene) return;
        const pos = anchorPos(this, target, 12);
        if (!pos) return;
        const el = document.createElement('div');
        el.className = 'absolute pointer-events-none select-none whitespace-nowrap';
        el.style.cssText = `position:absolute;z-index:9999;font-size:20px;font-weight:bold;font-family:"Microsoft YaHei","PingFang SC",sans-serif;color:${amount < 0 ? '#64b5f6' : '#4fc3f7'};text-shadow:2px 2px 4px rgba(0,0,0,.8);`;
        el.textContent = (amount < 0 ? '' : '+') + Math.floor(amount) + ' 灵力';
        // 和伤害数字一样从头顶飘（之前 +60 从脚下往上飘，压在立绘身上）；再抬高一点和伤害数字错开
        pos.y -= 24;
        floatText(this, el, pos, 'energy');
    };

    P.showDodge = function (target, text) {
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d || !b3d.scene) return;
        const pos = anchorPos(this, target, 0);
        if (!pos) return;
        const el = document.createElement('div');
        el.className = 'absolute pointer-events-none select-none whitespace-nowrap';
        el.style.cssText = 'position:absolute;z-index:9999;font-size:28px;font-weight:bold;font-family:"Microsoft YaHei","PingFang SC",sans-serif;color:#fff;text-shadow:0 0 8px rgba(144,202,249,.9),2px 2px 4px rgba(0,0,0,.8);';
        el.textContent = text || '闪避！';
        floatText(this, el, pos, 'dodge');
    };

    // ==================== 技能名横幅（battle-presentation.md §五，S2） ====================
    // 释放瞬间画布上方中位弹出技能名（baseDisplayName），元素色描边：1.3× 缩到 1.0×（300ms）→ 停 600ms → 上浮 40px 淡出（600ms）。
    // 单例：新横幅出现时旧的立刻移除。由 battle:skill 驱动，只手动释放显示（payload.manual !== false）；
    // S6a 起显示条件 = 有 voiceLine（普攻 voiceLine=null 不显示），和「念不念名」（payload.voice）解耦；文本去韵律标点。

    const CALLOUT_PHASE_IN = 300, CALLOUT_PHASE_HOLD = 600, CALLOUT_PHASE_OUT = 600;

    function calloutAnchor(box) {
        const w = typeof box.clientWidth === 'number' && box.clientWidth > 0 ? box.clientWidth : 960;
        const h = typeof box.clientHeight === 'number' && box.clientHeight > 0 ? box.clientHeight : 540;
        return { x: Math.round(w / 2), y: Math.round(h * 0.15) };
    }

    let _calloutEl = null;

    function renderSkillCallout(name, element) {
        const box = container();
        if (!box || !name) return null;
        if (_calloutEl && _calloutEl.parentNode === box) box.removeChild(_calloutEl);
        _calloutEl = null;

        const el = document.createElement('div');
        el.className = 'q-skill-callout absolute pointer-events-none select-none whitespace-nowrap';
        const color = (B2D.elementColorHex ? B2D.elementColorHex(element) : '#3b2f2f');
        el.style.cssText = `position:absolute;z-index:10000;left:50%;top:15%;transform:translate(-50%,-50%) scale(1.3);` +
            `font-family:"Microsoft YaHei","PingFang SC",sans-serif;font-size:40px;font-weight:bold;color:#fff;` +
            `-webkit-text-stroke:1.5px ${color};text-shadow:0 0 2px ${color},0 0 12px ${color},2px 2px 4px rgba(0,0,0,.85);`;
        el.textContent = name;
        const a = calloutAnchor(box);
        el.style.left = `${a.x}px`;
        el.style.top = `${a.y}px`;
        box.appendChild(el);
        _calloutEl = el;

        const startTime = Date.now();
        const step = () => {
            if (!box.contains(el)) return;                 // 被新横幅顶掉 / 容器销毁
            const t = Date.now() - startTime;
            let scale = 1, dy = 0, opacity = 1;
            if (t < CALLOUT_PHASE_IN) {
                scale = 1.3 - 0.3 * (t / CALLOUT_PHASE_IN);
            } else if (t < CALLOUT_PHASE_IN + CALLOUT_PHASE_HOLD) {
                scale = 1;
            } else if (t < CALLOUT_PHASE_IN + CALLOUT_PHASE_HOLD + CALLOUT_PHASE_OUT) {
                const p = (t - CALLOUT_PHASE_IN - CALLOUT_PHASE_HOLD) / CALLOUT_PHASE_OUT;
                scale = 1; dy = -40 * p; opacity = 1 - p;
            } else {
                if (box.contains(el)) box.removeChild(el);
                if (_calloutEl === el) _calloutEl = null;
                return;
            }
            el.style.transform = `translate(-50%, calc(-50% + ${dy}px)) scale(${scale.toFixed(3)})`;
            el.style.opacity = String(opacity);
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        return el;
    }

    P.showSkillCallout = function (name, element) { return renderSkillCallout(name, element); };

    // 事件驱动：battle:skill（voice=true 且 manual!==false）→ 横幅。
    // 绑定时机：index.html 里 event-manager-browser.js 是 <script type="module">（延迟到所有经典脚本之后执行），
    // 所以本文件加载时 window.eventManager 还不存在——模块级「若存在就绑」只是给沙箱 / 其它加载顺序兜底；
    // 真实入口是 game.js::initAfterLogin 调 _bindSkillCalloutListener(window.eventManager)（2026-12-20 实机：之前从未绑上，横幅不出现）。
    let _calloutBoundTo = null;
    // 显示条件（S6a）：手动释放 + 有技能名（voiceLine）。「念不念名」（payload.voice）和横幅无关——
    // S6a 起只有 6 个大招念名（voice=true），其余 18 个只喝声，但横幅照常显示。
    // voiceLine 带 TTS 韵律标点（！……。），横幅去掉：只留汉字 / 字母 / 数字。
    function calloutText(voiceLine) {
        return String(voiceLine).replace(/[^ \w\u4e00-\u9fff]/g, '');
    }
    function onSkillForCallout(event) {
        const d = (event && event.data) || {};
        if (d.manual === false) return;
        const text = d.voiceLine ? calloutText(d.voiceLine) : '';
        if (text) renderSkillCallout(text, d.skillElement);
    }
    P._bindSkillCalloutListener = function (em) {
        if (!em || typeof em.on !== 'function') return false;
        if (_calloutBoundTo === em) return false;              // 幂等
        if (_calloutBoundTo && typeof _calloutBoundTo.off === 'function') _calloutBoundTo.off('battle:skill', onSkillForCallout);
        em.on('battle:skill', onSkillForCallout);
        _calloutBoundTo = em;
        return true;
    };
    if (typeof eventManager !== 'undefined' && eventManager && typeof eventManager.on === 'function') {
        P._bindSkillCalloutListener(eventManager);
    }

    // ==================== Tooltip（鼠标悬停角色） ====================

    P.showBattleTooltip = function (type) {
        this.hideBattleTooltip();
        const b3d = this.battleScene;
        if (!b3d || !b3d._b2d) return;

        let stats, name, currentHp, maxHp, extra = '';
        if (type === 'player') {
            stats = this.getActualStats();
            name = (this._user && this._user.username) || '玩家';
            currentHp = this.persistentState.player.hp;
            maxHp = stats.maxHp;
            const energy = this.persistentState.player.energy || 0;
            extra = `<div class="border-t border-line/20 pt-2 mt-2"><div class="text-blue-300 font-semibold">🔮 灵力: ${Math.floor(energy)} / ${Math.floor(stats.maxEnergy || 100)}</div></div>`;
        } else if (type === 'pet') {
            const pet = this.transientState.pets && this.transientState.pets[0];
            stats = pet ? {
                attack: pet.attack, defense: pet.defense, speed: pet.speed, luck: 0, accuracy: 1, dodgeRate: 0,
                criticalRate: (pet.criticalRate || 0) / 100, critDamage: ((pet.critDamage || 1.5) - 1) * 100, tenacity: 0
            } : { attack: 0, defense: 0, speed: 0, luck: 0, accuracy: 1, dodgeRate: 0, criticalRate: 0, critDamage: 0, tenacity: 0 };
            name = pet ? `${pet.name} (${pet.qualityName || '凡品'})` : '宠物';
            currentHp = pet ? pet.hp || 0 : 0;
            maxHp = pet ? pet.maxHp || 0 : 0;
            if (pet) extra = `<div class="border-t border-line/20 pt-2 mt-2"><div class="text-blue-300">⚡ 能量: ${Math.floor(pet.energy || 0)} / ${pet.maxEnergy || 100}</div></div>`;
        } else {
            stats = this.getEnemyActualStats();
            const enemy = this.transientState.enemy;
            name = (enemy && enemy.name) || '敌人';
            currentHp = (enemy && enemy.hp) || 0;
            maxHp = (enemy && enemy.maxHp) || stats.maxHp;
        }
        stats = stats || { attack: 0, defense: 0, speed: 0, luck: 0, accuracy: 0, dodgeRate: 0, criticalRate: 0, critDamage: 0, tenacity: 0 };
        const pct = (v) => ((v || 0) * 100).toFixed(1);
        const tooltip = document.createElement('div');
        tooltip.id = 'battle-tooltip';
        tooltip.className = 'fixed z-[9999] bg-dark/95 border-2 border-accent rounded-lg p-4 text-sm text-ink shadow-2xl pointer-events-none';
        tooltip.style.left = '50%';
        tooltip.style.top = '50%';
        tooltip.style.transform = 'translate(-50%, -50%)';
        tooltip.style.minWidth = '280px';
        tooltip.innerHTML = `
            <div class="font-bold text-lg mb-3 text-accent border-b-2 border-accent/50 pb-2">${name}</div>
            <div class="space-y-2">
                <div class="text-red-400 font-semibold">❤️ HP: ${Math.floor(currentHp)} / ${Math.floor(maxHp)}</div>
                <div class="text-blue-400">⚡ 攻击力: ${Math.floor(stats.attack)}</div>
                <div class="text-green-400">🛡️ 防御力: ${Math.floor(stats.defense)}</div>
                <div class="text-yellow-400">💨 速度: ${Math.floor(stats.speed)}</div>
                <div class="text-purple-400">🍀 幸运: ${Math.floor(stats.luck)}</div>
                <div class="border-t border-line/20 pt-2 mt-3">
                    <div>🎯 命中率: ${pct(stats.accuracy)}%</div>
                    <div>🌀 闪避率: ${pct(stats.dodgeRate)}%</div>
                    <div>💥 暴击率: ${pct(stats.criticalRate)}%</div>
                    <div>⚡ 暴击伤害: ${((1.5 + (stats.critDamage || 0) / 100) * 100).toFixed(0)}%</div>
                    <div>💪 韧性: ${pct(stats.tenacity)}%</div>
                </div>
                ${extra}
            </div>`;
        document.body.appendChild(tooltip);
    };

    P.hideBattleTooltip = function () {
        const tooltip = document.getElementById('battle-tooltip');
        if (tooltip) tooltip.remove();
    };

    // ==================== 战斗技能按钮（HTML 层，与渲染方式无关；原 battle3d.js 内联在 createBattleScene 末尾） ====================

    // 四类技能的未装备占位图：imageId = 旧 Images/skill-N.jpg 的编号（= Q 版 skill-{imageId}-cut.webp，qart.js::SKILL_ART 已登记 0..24）
    const SKILL_TYPES = [
        { type: 'attack', imageId: 1, defaultName: '攻击技能' },
        { type: 'defense', imageId: 4, defaultName: '防御技能' },
        { type: 'recovery', imageId: 3, defaultName: '恢复技能' },
        { type: 'special', imageId: 2, defaultName: '特殊技能' }
    ];
    const SKILL_TYPE_NAME = { attack: '攻击', defense: '防御', recovery: '恢复', special: '特殊' };

    // 玩家当前装备且已学习的技能（等级 > 0）；没有返回 null。
    // 注意不检查境界：useSkill() 只看等级，这里若按境界隐藏会变成"按钮灰着但左键能用"
    B2D.equippedSkill = function (game, skillType) {
        const ps = game.persistentState && game.persistentState.player;
        const equippedSkillId = ps && ps.skills && ps.skills.equipped && ps.skills.equipped[skillType];
        if (!equippedSkillId || !game.metadata) return null;
        const skillTree = (game.metadata.realmSkills || []).find(tree => tree.id === equippedSkillId);
        if (!skillTree) return null;
        const skillLevel = (ps.skills.levels && ps.skills.levels[equippedSkillId]) || 0;
        if (skillLevel <= 0) return null;
        return { skill: skillTree.levels[skillLevel - 1], skillTree: skillTree };
    };

    // 技能图标 URL：收口到 QArt.skillUrl（Q 版 skill-{imageId}-cut.webp，表外 id 回退旧 Images/skill-N.jpg）；QArt 没挂（单测沙箱）→ 旧路径。
    // Q 版图是透明菱形底牌（四角透明）：按钮 class="q-skill-btn"（透明底）、<img class="q-skill-btn-img">（object-contain 不裁角，CSS 在 index.html）；
    // 旧 jpg 是满幅黑底方图，contain 留一点透明边也无妨
    const skillImg = (imageId) => {
        const QArt = typeof window !== 'undefined' && window.QArt;
        return (QArt && typeof QArt.skillUrl === 'function') ? QArt.skillUrl(imageId) : `Images/skill-${imageId == null ? 1 : imageId}.jpg`;
    };
    function skillIcon(skill, skillTree, skillType) {
        if (skill && skill.imageId) return skillImg(skill.imageId);
        if (skillTree && skillTree.baseImageId) return skillImg(skillTree.baseImageId);
        const cfg = SKILL_TYPES.find(c => c.type === skillType);
        return skillImg(cfg ? cfg.imageId : 1);
    }

    // ==================== 技能冷却显示（2026-12-28 用户 report「用一次气刃斩之后就不能再用了」） ====================
    // 根因：气刃斩等强攻技能有 cooldown: 2 回合的冷却机制（2026-12-23 平衡 §8.2③），但 UI 完全没有
    // 冷却状态——按钮看起来正常，点了只弹一行战斗日志「调整气息中（还需 N 回合）」，玩家以为技能坏了。
    // 读 transientState.battle.skillCooldowns，给冷却中的技能按钮加灰遮罩 + 剩余回合数角标。
    // 灰度随回合递减（2026-12-28 用户定案）：遮罩不透明度 = 剩余回合 / 总回合——刚放完全灰，
    // 每过一回合变亮一档（2 回合冷却 = 100% → 50% → 恢复），冷却结束完全恢复。
    P.updateSkillCooldownDisplay = function () {
        const container = document.getElementById('attack-skills');
        if (!container) return;
        const cds = this.transientState?.battle?.skillCooldowns || {};
        const buttons = container.querySelectorAll('button[data-skill-type]');
        buttons.forEach(button => {
            const skillType = button.getAttribute('data-skill-type');
            const eq = B2D.equippedSkill(this, skillType);
            if (!eq) return;
            const { skill, skillTree } = eq;
            const cdLeft = cds[skillTree.id] || 0;
            // 总冷却回合数：当前装备等级的 cooldown 配置（没配 = 无冷却，不会出现在 cds 里）
            const cdMax = skill.cooldown || 0;
            // 冷却遮罩元素复用（button 重建时 DOM 里旧遮罩会消失，查一下有没有）
            let cdEl = button.querySelector('.q-skill-cd');
            if (cdLeft > 0) {
                if (!cdEl) {
                    cdEl = document.createElement('div');
                    cdEl.className = 'q-skill-cd';
                    button.appendChild(cdEl);
                }
                cdEl.textContent = cdLeft;
                // 灰度随回合递减：遮罩越不透明 = 剩余越多。cdMax 缺失（异常情况）时全灰兜底
                // toFixed(2)：避免 0.3×0.5 这类浮点尾数（0.7000…1）写进内联样式
                const ratio = cdMax > 0 ? Math.max(0.15, Math.min(1, cdLeft / cdMax)) : 1;
                const ov = +(0.65 * ratio).toFixed(2);
                const bri = +(0.55 + 0.3 * (1 - ratio)).toFixed(2);
                cdEl.style.background = `rgba(10, 14, 30, ${ov})`;
                button.classList.add('q-skill-cd-active');
                // 灰度也随回合递减：grayscale 固定、亮度从 0.55（全灰）升到 0.85（接近恢复）
                button.querySelectorAll('img').forEach(img => {
                    img.style.filter = `grayscale(0.9) brightness(${bri})`;
                });
                // tooltip 也说明冷却，鼠标悬停能看懂
                button.setAttribute('data-tooltip', `${skillTree.baseDisplayName || skill.name}（冷却中：还需 ${cdLeft} 回合）- ${skill.description || ''}，消耗${skill.energyCost}灵力`);
            } else if (cdEl) {
                cdEl.remove();
                button.classList.remove('q-skill-cd-active');
                // 恢复内联样式（灰度/亮度是内联写入的，CSS class 移除不会自动清掉）
                button.querySelectorAll('img').forEach(img => { img.style.filter = ''; });
                // 冷却结束恢复常规 tooltip
                const realmName = (this.metadata.realmConfig && this.metadata.realmConfig[skillTree.realmRequired] && this.metadata.realmConfig[skillTree.realmRequired].name) || '未知境界';
                button.setAttribute('data-tooltip', `${skillTree.baseDisplayName || skill.name}: ${skill.description || ''}，消耗${skill.energyCost}灵力，${realmName} (右键切换)`);
            }
        });
    };
    // 首次同步 CSS（样式直接由 JS 注入一次，测试锁注入行为）
    P._skillCdCssInjected = false;
    P.ensureSkillCdStyle = function () {
        if (this._skillCdCssInjected) return;
        this._skillCdCssInjected = true;
        const style = document.createElement('style');
        style.id = 'q-skill-cd-style';
        style.textContent = `
            .q-skill-btn .q-skill-cd {
                position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
                color: #ffd98e; font-size: 16px; font-weight: 700;
                pointer-events: none; z-index: 2;
                /* 背景不透明度由 JS 按剩余回合比例内联写入（灰度递减，用户定案） */
            }
            .q-skill-btn.q-skill-cd-active img { transition: filter 0.3s; }
            .q-skill-btn.q-skill-cd-active { cursor: not-allowed; }
        `;
        document.head.appendChild(style);
    };

    // 生成普通攻击 + 4 类技能按钮（createBattleScene 就绪后调用）
    P._b2dBuildSkillButtons = function () {
        const attackSkillsContainer = document.getElementById('attack-skills');
        if (!attackSkillsContainer) { console.error('attack-skills container not found'); return; }
        if (!this.persistentState.player || !this.persistentState.player.skills) return;

        this.ensureSkillCdStyle();   // 冷却遮罩 CSS 只注入一次
        // 清空现有按钮
        attackSkillsContainer.innerHTML = '';

        // 创建普通攻击按钮（透明底：Q 版图是透明菱形底牌，露出 bg-primary 会变方底色块；边框 / 阴影在 .q-skill-btn）
        const attackButton = document.createElement('button');
        attackButton.id = 'attack-btn';
        attackButton.className = 'q-skill-btn q-skill-btn-attack relative';
        attackButton.setAttribute('data-tooltip', '对敌人进行普通攻击，不消耗灵力');
        attackButton.innerHTML = `<img src="${skillImg(0)}" alt="普通攻击" class="q-skill-btn-img">`;
        attackButton.addEventListener('click', () => this.attackEnemy());
        attackSkillsContainer.appendChild(attackButton);

        // 为每种类型生成一个技能按钮
        for (const cfg of SKILL_TYPES) {
            const skillType = cfg.type;
            const eq = B2D.equippedSkill(this, skillType);
            const skill = eq && eq.skill, skillTree = eq && eq.skillTree;

            const skillButton = document.createElement('button');
            skillButton.className = 'q-skill-btn q-skill-btn-skill relative';
            skillButton.setAttribute('data-skill-type', skillType);

            if (skill && skillTree) {
                const realmName = (this.metadata.realmConfig && this.metadata.realmConfig[skillTree.realmRequired] && this.metadata.realmConfig[skillTree.realmRequired].name) || '未知境界';
                const skillDisplayName = skillTree.baseDisplayName || skill.displayName || skill.name;
                skillButton.setAttribute('data-tooltip', `${skillDisplayName}: ${skill.description || ''}，消耗${skill.energyCost}灵力，${realmName} (右键切换)`);
                skillButton.innerHTML = `<img src="${skillIcon(skill, skillTree, skillType)}" alt="${skillDisplayName}" class="q-skill-btn-img">`;
            } else {
                skillButton.setAttribute('data-tooltip', `${cfg.defaultName}（未装备）- 点击或右键选择技能`);
                skillButton.innerHTML = `<img src="${skillImg(cfg.imageId)}" alt="${cfg.defaultName}" class="q-skill-btn-img q-skill-btn-img-off">`;
            }

            // 左键点击 - 使用技能
            // （2026-12-29 用户定案：战斗内锁定技能配置——冷却按技能树 id 记录，战斗中换技能
            // 等于新技能带干净冷却上场，冷却系统有漏勺。战前配置走顶部「技能」按钮/修炼室。）
            skillButton.addEventListener('click', (e) => {
                if (skill) this.useSkill(skillType);
            });
            // 右键换技能已移除（同上）：战斗内只使用，不换装

            attackSkillsContainer.appendChild(skillButton);
        }

        // 药剂（2026-12-23 资源墙 §10.1⑤）：战斗内回复手段只剩装备回蓝 + 药剂——弹出纸贴选药，
        // 回血/回蓝药每场各 3 瓶、每回合 1 瓶（usePotionInBattle 里计数拦截），buff 药不受场限（30 秒时长自带限制）。
        // 图标（2026-12-29 用户「药水按钮改成背包图片」）：复用背包 Q 版图（dock-inventory-cut.webp，qart.js::DOCK_ART
        // 同款资源），404 时 onerror 自动回退 FA 烧瓶——与顶部按钮同一降级套路。
        const potionButton = document.createElement('button');
        potionButton.id = 'battle-potion-btn';
        potionButton.className = 'btn-primary bg-paper-2 hover:bg-paper-3 text-ink w-12 h-12 rounded-full flex items-center justify-center shadow-md hover:shadow-lg transition-all relative border-2 border-ink';
        potionButton.setAttribute('data-tooltip', '药剂：使用背包里的药水（回血/回蓝每场限 3 瓶，每回合 1 瓶）');
        potionButton.innerHTML = `<i class="fa fa-flask text-base"></i>`;
        const potionImg = document.createElement('img');
        potionImg.src = 'Images/qstyle/dock-inventory-cut.webp';
        potionImg.alt = '';
        potionImg.className = 'q-potion-btn-img';
        potionImg.onerror = () => potionImg.remove();   // 404 → FA 烧瓶回来
        potionButton.appendChild(potionImg);
        potionButton.addEventListener('click', () => this.usePotionInBattle());
        attackSkillsContainer.appendChild(potionButton);

        // 逃跑：消耗 FLEE_ENERGY_COST 灵力离开战斗（fleeBattle）。副本战斗中禁用（副本只能「退出副本」，走 exit-dungeon-btn）
        const G = typeof EndlessCultivationGame !== 'undefined' ? EndlessCultivationGame : null;
        const fleeCost = (G && G.FLEE_ENERGY_COST) || 10;
        const fleeButton = document.createElement('button');
        fleeButton.id = 'flee-btn';
        fleeButton.className = 'btn-primary bg-paper-2 hover:bg-paper-3 text-ink w-12 h-12 rounded-full flex items-center justify-center shadow-md hover:shadow-lg transition-all relative border-2 border-ink';
        fleeButton.setAttribute('data-tooltip', `逃跑：离开当前战斗，消耗${fleeCost}灵力（副本中不可用）`);
        fleeButton.innerHTML = `<i class="fa fa-running text-base"></i>`;
        fleeButton.addEventListener('click', () => this.fleeBattle());
        const p = this.persistentState.player;
        const inDungeon = !!(this.dungeon && this.dungeon.currentDungeon);
        const noEnergy = !p || (p.energy || 0) < fleeCost;
        if (inDungeon || noEnergy) {
            fleeButton.disabled = true;
            fleeButton.classList.add('opacity-40', 'cursor-not-allowed');
        }
        attackSkillsContainer.appendChild(fleeButton);
    };

    // 技能选择菜单（右键 / 未装备时左键）：列出该类型全部可用技能，点选即装备
    P.showSkillSelectionMenu = function (skillType, event) {
        // 移除已存在的菜单
        const existingMenu = document.getElementById('skill-selection-menu');
        if (existingMenu) existingMenu.remove();

        // 获取该类型的所有可用技能
        const availableSkills = this.realmSkillSystem.getAvailableSkillsByType(skillType);
        if (availableSkills.length === 0) {
            this.addBattleLog(`没有可用的${SKILL_TYPE_NAME[skillType] || skillType}技能！`);
            return;
        }

        // 创建菜单容器
        const menu = document.createElement('div');
        menu.id = 'skill-selection-menu';
        menu.className = 'fixed bg-dark/95 border border-accent/50 rounded-lg shadow-xl p-3 z-50 max-h-96 overflow-y-auto';
        menu.style.visibility = 'hidden';
        menu.style.position = 'fixed';
        // 2026-12-27 bug fix：菜单挂 body，z-50 会被全屏战斗层 #battle-modal（z-index:100）整个压住
        // → 右键后菜单其实弹了但看不见 =「右键换技能无效」。显式抬到 9999（背包右键菜单同款）。
        menu.style.zIndex = '9999';

        // 标题
        const title = document.createElement('div');
        title.className = 'text-sm font-bold text-accent mb-2 border-b border-accent/30 pb-2';
        title.textContent = `选择${SKILL_TYPE_NAME[skillType] || skillType}技能`;
        menu.appendChild(title);

        // 当前装备的技能ID
        const currentEquippedId = this.persistentState.player.skills.equipped?.[skillType];

        // 技能列表
        availableSkills.forEach(skill => {
            const skillItem = document.createElement('div');
            skillItem.className = `cursor-pointer p-2 rounded hover:bg-accent/20 transition-colors mb-1 ${skill.skillTreeId === currentEquippedId ? 'bg-accent/30 border border-accent' : ''}`;

            const skillInfo = document.createElement('div');
            skillInfo.className = 'flex items-center justify-between';
            const leftInfo = document.createElement('div');
            leftInfo.className = 'flex-1';

            // 技能名称和境界
            const nameLine = document.createElement('div');
            nameLine.className = 'text-sm font-medium text-ink';
            const skillDisplayName = skill.displayName || skill.name;
            nameLine.innerHTML = `<span class="text-accent">[${skill.realmName}]</span> ${skillDisplayName} <span class="text-light/60">Lv.${skill.level}</span>`;
            leftInfo.appendChild(nameLine);

            if (skill.description) {
                const descLine = document.createElement('div');
                descLine.className = 'text-xs text-light/70 mt-1';
                descLine.textContent = skill.description;
                leftInfo.appendChild(descLine);
            }

            // 消耗和效果
            const statsLine = document.createElement('div');
            statsLine.className = 'text-xs text-light/60 mt-1';
            statsLine.textContent = `消耗${skill.energyCost}灵力`;
            if (skill.damageMultiplier) statsLine.textContent += ` | ${skill.damageMultiplier}x伤害`;
            if (skill.defenseBonus) statsLine.textContent += ` | 减伤${Math.round(skill.defenseBonus * 100)}%`;
            if (skill.healPercentage) statsLine.textContent += ` | 恢复${Math.round(skill.healPercentage * 100)}%HP`;
            if (skill.dodgeBonus) statsLine.textContent += ` | +${Math.round(skill.dodgeBonus * 100)}%闪避`;
            if (skill.criticalBonus) statsLine.textContent += ` | +${Math.round(skill.criticalBonus * 100)}%暴击`;
            leftInfo.appendChild(statsLine);
            skillInfo.appendChild(leftInfo);

            // 当前装备标识
            if (skill.skillTreeId === currentEquippedId) {
                const equippedBadge = document.createElement('div');
                equippedBadge.className = 'text-xs text-accent ml-2';
                equippedBadge.textContent = '已装备';
                skillInfo.appendChild(equippedBadge);
            }
            skillItem.appendChild(skillInfo);

            // 点击选择技能
            skillItem.addEventListener('click', () => {
                if (!this.persistentState.player.skills.equipped) {
                    this.persistentState.player.skills.equipped = { attack: null, defense: null, recovery: null, special: null };
                }
                this.persistentState.player.skills.equipped[skillType] = skill.skillTreeId;
                this.addBattleLog(`装备了技能: ${skillDisplayName}`);
                menu.remove();
                this.updateBattleSkillButtons();
            });

            menu.appendChild(skillItem);
        });

        // 先将菜单添加到DOM以计算尺寸
        document.body.appendChild(menu);

        // 智能定位：优先向右、向上展开，超出视口则收回
        const menuRect = menu.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const padding = 10;
        let left = event.clientX;
        let top = event.clientY;
        if (left + menuRect.width + padding > viewportWidth) left = viewportWidth - menuRect.width - padding;
        if (left < padding) left = padding;
        const spaceAbove = event.clientY - padding;
        const spaceBelow = viewportHeight - event.clientY - padding;
        if (spaceAbove >= menuRect.height || spaceAbove > spaceBelow) {
            top = event.clientY - menuRect.height;
            if (top < padding) top = padding;
        } else {
            top = event.clientY + padding;
            if (top + menuRect.height + padding > viewportHeight) top = viewportHeight - menuRect.height - padding;
        }
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
        menu.style.visibility = 'visible';

        // 点击其他地方关闭菜单
        setTimeout(() => {
            document.addEventListener('click', function closeMenu(e) {
                if (!menu.contains(e.target)) {
                    menu.remove();
                    document.removeEventListener('click', closeMenu);
                }
            });
        }, 100);
    };

    // 更新战斗技能按钮（切换装备后只刷新 button.innerHTML 时遮罩会被抹掉，每次刷新按钮后同步冷却显示）
    P.updateBattleSkillButtons = function () {
        const attackSkillsContainer = document.getElementById('attack-skills');
        if (!attackSkillsContainer) return;
        const skillButtons = attackSkillsContainer.querySelectorAll('button[data-skill-type]');
        skillButtons.forEach(button => {
            const skillType = button.getAttribute('data-skill-type');
            const eq = B2D.equippedSkill(this, skillType);
            if (eq) {
                const { skill, skillTree } = eq;
                const skillDisplayName = skill.displayName || skill.name;
                button.setAttribute('data-tooltip', `${skillDisplayName}: ${skill.description || ''}，消耗${skill.energyCost}灵力${skill.cooldown ? `，冷却${skill.cooldown}回合` : ''}`);
                button.innerHTML = `<img src="${skillIcon(skill, skillTree, skillType)}" alt="${skillDisplayName}" class="q-skill-btn-img">`;
            } else {
                const cfg = SKILL_TYPES.find(c => c.type === skillType) || SKILL_TYPES[0];
                button.setAttribute('data-tooltip', `${cfg.defaultName}（未装备）- 战前在顶部「技能」中配置`);
                button.innerHTML = `<img src="${skillImg(cfg.imageId)}" alt="${cfg.defaultName}" class="q-skill-btn-img q-skill-btn-img-off">`;
            }
        });
        this.updateSkillCooldownDisplay();
    };

    // ==================== 灵宠面板预览（替换原 Babylon 的 ModelPreview） ====================
    // 接口与原 ModelPreview 一致：init(canvasId) / show(config) / showGeometry(config) / clear() / dispose()
    // 立绘：Images/qstyle/pet-{typeId}-{stage}-cut.webp；没有立绘就用品质色光团兜底。上下浮动 + 品质光圈。

    class PetPreview2D {
        constructor() { this.app = null; this.canvas = null; this.root = null; this._current = null; this._ready = Promise.resolve(); this._lastConfig = null; this._gen = 0; }

        init(canvasId) {
            const canvas = document.getElementById(canvasId);
            if (!canvas) { console.error('[PetPreview2D] 找不到 canvas #' + canvasId); return; }
            this.canvas = canvas;
            const gen = ++this._gen;
            const app = new PIXI.Application();
            this.app = app;
            this._ready = app.init({ canvas, resizeTo: canvas.parentElement, backgroundAlpha: 0, antialias: true }).then(() => {
                if (this._gen !== gen || this.app !== app) { try { app.destroy(false); } catch (_) { /* ignore */ } return; }   // 期间已被 attach 到新 canvas / 已 dispose
                this.root = new PIXI.Container();
                app.stage.addChild(this.root);
                this._t0 = performance.now();
                this._tickFn = () => this._tick();
                app.ticker.add(this._tickFn);
            });
        }

        // 面板每次 renderPetManagementPanel 都会重建 innerHTML → 旧的 <canvas> 脱离 DOM、换成新的。
        // 这里换成新 canvas：canvas 没变 → 什么都不做；变了 → 关掉旧 app（保留旧 canvas 节点不动）在新 canvas 上重建，并把当前灵宠重新画上去。
        attach(canvasId) {
            const canvas = document.getElementById(canvasId);
            if (!canvas || canvas === this.canvas) return;
            this._teardownApp();
            this.init(canvasId);
            if (this._lastConfig) { const cfg = this._lastConfig; this._ready.then(() => this.show(cfg)); }
        }

        _teardownApp() {
            const app = this.app;
            this.app = null;
            this._gen++;
            if (!app) return;
            // 先停 ticker：destroy 之后如果还有一帧在队列里，渲染会撞上已销毁的节点（"Cannot read properties of null (reading 'clear'"）
            try { if (this._tickFn && app.ticker) app.ticker.remove(this._tickFn); } catch (_) { /* ignore */ }
            this._tickFn = null;
            // removeView = false：canvas 节点留在 DOM（面板下次打开还会用同一个 id 的新节点；旧节点随 innerHTML 自然回收）
            try { app.destroy(false, { children: true }); } catch (_) { /* ignore */ }
            this.root = null;
            this._current = null;
        }

        _tick() {
            if (!this.app || !this.root || !this._current) return;
            const t = (performance.now() - this._t0) * 0.001;
            const { sprite, aura, baseY } = this._current;
            sprite.y = baseY + Math.sin(t * 2.2) * 8;          // 上下浮动
            if (aura) { aura.rotation = t * 0.8; aura.alpha = 0.75 + Math.sin(t * 3) * 0.2; }   // 光圈缓慢旋转呼吸
        }

        _clearCurrent() {
            if (this.root) {
                // 先摘下来再销毁（destroy 会把节点从父容器移除，顺序反了会操作已销毁的节点）
                const list = this.root.removeChildren();
                list.forEach(c => { try { c.destroy({ children: true }); } catch (_) { /* ignore */ } });
            }
            this._current = null;
        }

        // 通用：按纹理（可空）+ 品质 + 颜色显示一只灵宠
        _showSprite(tex, quality, color) {
            if (!this.app || !this.root) return;
            this._clearCurrent();
            const W = this.app.renderer.width, H = this.app.renderer.height;
            const ground = H * 0.86;
            const h = Math.min(H * 0.82, 520);
            let sprite;
            if (tex) {
                sprite = new PIXI.Sprite(tex);
                sprite.anchor.set(0.5, 1);
                const k = h / tex.height;
                sprite.scale.set(k, k);
            } else {
                // 光团兜底（和战斗里的一致）
                const col = B2D.toHex(color, 0x4caf50);
                const g = new PIXI.Graphics();
                g.circle(0, -110, 100).fill({ color: col, alpha: 0.9 });
                g.circle(-30, -136, 20).fill(0xffffff).circle(-30, -136, 9).fill(0x222222);
                g.circle(30, -136, 20).fill(0xffffff).circle(30, -136, 9).fill(0x222222);
                g.moveTo(-22, -88).quadraticCurveTo(0, -66, 22, -88).stroke({ width: 6, color: 0x222222 });
                g.circle(0, -110, 108).stroke({ width: 8, color: 0xffffff, alpha: 0.5 });
                sprite = g;
            }
            sprite.x = W / 2; sprite.y = ground;
            // 地面阴影
            const shadow = new PIXI.Graphics();
            shadow.ellipse(W / 2, ground + 6, h * 0.22, h * 0.05).fill({ color: 0x000000, alpha: 0.35 });
            // 品质光圈
            let aura = null;
            if (quality >= 1) {
                const col = quality >= 3 ? 0xffd54f : quality === 2 ? 0x64b5f6 : 0x81c784;
                aura = new PIXI.Graphics();
                aura.ellipse(0, 0, h * 0.26, h * 0.07).stroke({ width: 4, color: col, alpha: 0.9 });
                aura.ellipse(0, 0, h * 0.32, h * 0.09).stroke({ width: 2, color: col, alpha: 0.4 });
                aura.x = W / 2; aura.y = ground + 6;
            }
            this.root.addChild(...[shadow, aura, sprite].filter(Boolean));
            this._current = { sprite, aura, baseY: ground };
        }

        show(config) {
            this._lastConfig = config ? { ...config } : null;
            const gen = this._gen;
            const { typeId, quality = 0, color, evolveLevels, level } = config || {};
            this._ready.then(() => {
                if (!this.app || gen !== this._gen) return;
                // 立绘 URL：优先显式 url，否则按 typeId + 进化阶段拼（阶段 = level 达到的最大 evolveLevels 下标 + 1）
                const url = config.url || (typeId ? `Images/qstyle/pet-${typeId}-${B2D.stageOf(level, evolveLevels)}-cut.webp` : null);
                if (!url) { this._showSprite(null, quality, color); return; }
                B2D.loadTex(url).then(tex => {
                    if (!this.app || gen !== this._gen) return;     // 纹理加载期间换了 canvas / 已 dispose
                    this._showSprite(tex, quality, color);
                });
            });
        }

        showGeometry(config) {
            this._lastConfig = config ? { ...config, _geometry: true } : null;
            const gen = this._gen;
            this._ready.then(() => { if (this.app && gen === this._gen) this._showSprite(null, (config && config.quality) || 0, config && config.color); });
        }

        clear() { this._lastConfig = null; this._clearCurrent(); }

        dispose() {
            this._clearCurrent();
            this._teardownApp();
            this.canvas = null;
            this._lastConfig = null;
        }
    }
    window.PetPreview2D = PetPreview2D;
})();
