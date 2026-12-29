/**
 * 主界面 HUD 两块浮层的行为 / 外观契约：战斗日志窗口 + 敌人详情卡
 *
 * 背景（2026-12-17 玩家 report）：
 *   1) 「右下角战斗日志窗口没有消失」——旧版是常驻窗口，只有展开 / 收起两态，收起时也占一块（标题栏 + 最后一行），
 *      从来不会「消失」。新契约：默认完全隐藏；左下一个 hud-icon-btn 入口（#battle-log-fab，2026-12-19 dock 改右下竖排后从右下挪过来）点开面板，
 *      再点 / 点面板外部关闭；展开态记 localStorage（刷新后保持）。Toast 是关键事件的唯一出口，
 *      日志面板只是回看——所以不再有「最小化显示最后一条」那一块。
 *   2) 「左下角属性窗口接近敌人就出现」——L2 ② 把常驻敌人面板改成「关注目标 → 显示卡」，触发是点击移动后的距离判定，
 *      不是鼠标悬停。新契约：接近只亮地图关注环 + 攻击按钮（map.js::showEnemyInfo 不显示卡）；
 *      鼠标移到怪身上（qmap pointermove → hoverEnemy）/ 点一下怪（pointerdown → selectEnemy）才显示，
 *      移开 / 点空白消失。
 *   2b) 卡的位置和内容（2026-12-18 用户定）：贴在怪头顶（名字牌上方），每帧跟着怪走；只回答地图上看不出来的两件事——
 *      「打不打得过」（强弱判定 + 战力小字）、「掉了什么」（只列蓝及以上品质名）。名字 / 等级 / HP / 攻防速运 /
 *      精英 BOSS 徽章 / 图标 / 操作提示 全部删除：地图名字牌 + 血条 + 脚底光环已经说明，tooltip 不复述。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadGameSrc } from '../utils/loadGameSrc.js';

const norm = s => s.replace(/\r\n/g, '\n');
const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const GAME = loadGameSrc(norm);   // 2026-12-29 game 拆分：5 文件拼接
const MAP = norm(['map.js', 'map-spawn.js', 'map-minimap.js', 'map-nav.js'].map(f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).join('\n;\n'));   // 2026-12-29 拆分：4 文件拼接
// 2026-12-29 qmap 拆分：QMAP 涉及输入拾取（input）与每帧驱动（actors）两文件，拼接断言
const QMAP = norm(['qmap-input.js', 'qmap-actors.js'].map(f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).join('\n'));

const slice = (start, endMarker, from = 0) => {
    const i = HTML.indexOf(start, from);
    expect(i, start).toBeGreaterThan(0);
    const j = HTML.indexOf(endMarker, i);
    expect(j, endMarker).toBeGreaterThan(i);
    return HTML.slice(i, j);
};
const CARD = slice('<div id="enemy-hover-card"', '<!-- ===== 战斗日志');
const LOG = slice('<!-- ===== 战斗日志', '<!-- ===== 底部 dock');   // 底部 dock 已删，注释保留作结束锚点前先到敌人卡后的日志段
// 最后一个 <style> 块 = Q 版词汇表（第一个是 @font-face）。
// 注意按「行首 <style」定位：L419 的注释文字里也有 "<style"，裸 lastIndexOf 会切到注释上（storyOverlayContract 侥幸通过是因为它切出来的片段够长）
const styleStart = HTML.lastIndexOf('\n    <style>');
expect(styleStart).toBeGreaterThan(0);
const CSS = slice('<style', '</style>', styleStart);
const cssRule = (selector) => {
    const m = CSS.match(new RegExp('\\n\\s*' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
    expect(m, selector).not.toBeNull();
    return m[1];
};
const classOf = (html, id) => { const m = html.match(new RegExp('<[a-z]+ id="' + id + '" class="([^"]*)"')); expect(m, id).not.toBeNull(); return m[1]; };

describe('战斗日志 · 壳（index.html）', () => {
    test('窗口默认 hidden（彻底不显示，而不是「收起只剩标题栏」）；没有「最小化显示最后一条」那一块', () => {
        expect(classOf(LOG, 'battle-log-window')).toMatch(/\bhidden\b/);
        expect(LOG).not.toContain('battle-log-minimized');
        expect(LOG).not.toContain('last-log-message');
    });
    test('窗口壳是 .q-card-pop，不再手写 bg-paper / border-ink / shadow-q；贴左下（2026-12-19 dock 改右下竖排后让位）', () => {
        const cls = classOf(LOG, 'battle-log-window');
        expect(cls).toMatch(/\bq-card-pop\b/);
        expect(cls).not.toMatch(/\bbg-paper\b|\bshadow-q\b|\bborder-ink\b/);
        expect(cls).toMatch(/\bleft-3\b/);
        expect(cls).not.toMatch(/\bright-3\b/);
        expect(LOG).toMatch(/bottom:\s*8px/);       // dock 已移除，贴底 8px
        expect(LOG).not.toMatch(/--hud-dock/);
    });
    test('入口是一个 hud-icon-btn（#battle-log-fab），贴左下（右下留给 dock 竖排）；内容区 #battle-log-content 默认展开（窗口本身 hidden，不再两层 hidden）', () => {
        expect(LOG).toMatch(/<button id="battle-log-fab" class="[^"]*\bhud-icon-btn\b[^"]*"/);
        expect(LOG).toMatch(/<i class="fa fa-scroll[^"]*"><\/i>/);
        const fab = slice('<button id="battle-log-fab"', '</button>');
        expect(fab).toMatch(/bottom:\s*8px/);
        const content = classOf(LOG, 'battle-log-content');
        expect(content).not.toMatch(/\bhidden\b/);
        expect(classOf(LOG, 'close-battle-log-btn')).toMatch(/\bhud-icon-btn\b/);
        expect(LOG).not.toContain('toggle-battle-log-btn');
    });
    test('窗口里的图标按钮不带内联 style（样式由 .hud-icon-btn 决定）', () => {
        expect(LOG).not.toMatch(/style="box-shadow:none;border:0;"/);
    });
    test('日志行颜色是 -ink 档（旧 text-light/80 在纸底偏淡）', () => {
        expect(GAME).toMatch(/logEntry\.className = 'text-ink-soft'/);
    });
});

describe('战斗日志 · 行为（game.js）', () => {
    test('toggleBattleLogWindow 是显示 / 隐藏切换（不再展开 / 最小化），不写 innerHTML 换图标', () => {
        // 2026-12-29 game 拆分：toggleBattleLogWindow 在 game-combat-flow.js（挂载形态）
        const i = GAME.indexOf('P.toggleBattleLogWindow = function (forceOpen)');
        expect(i).toBeGreaterThan(0);
        const body = GAME.slice(i, GAME.indexOf('\n    }', i));
        expect(body).toContain("localStorage.setItem('battleLogOpen'");
        expect(body).toContain("classList.toggle('hidden'");
        expect(body).not.toContain('innerHTML');
        expect(body).not.toContain('battle-log-minimized');
    });
    test('初始化按 localStorage 恢复展开态；点面板 / 入口以外的地方关闭', () => {
        expect(GAME).toContain("localStorage.getItem('battleLogOpen')");
        expect(GAME).toMatch(/this\.restoreBattleLogWindow\(\);/);
        expect(GAME).toMatch(/document\.addEventListener\('pointerdown',\s*\(event\)\s*=>\s*\{\s*this\.closeBattleLogIfOutside\(event\)/);
        // 2026-12-29 game 拆分：closeBattleLogIfOutside 在 game-combat-flow.js（挂载形态）
        const i = GAME.indexOf('P.closeBattleLogIfOutside = function (event)');
        expect(i).toBeGreaterThan(0);
        const body = GAME.slice(i, GAME.indexOf('\n    }', i));
        expect(body).toContain("closest('#battle-log-window, #battle-log-fab')");
        expect(body).toContain('this.toggleBattleLogWindow(false)');
    });
    test('绑定：入口 + 窗口标题栏 + 关闭按钮都走 bindEvent（无内联 onclick）', () => {
        expect(GAME).toMatch(/bindEvent\('#battle-log-fab', 'click',/);
        expect(GAME).toMatch(/bindEvent\('#close-battle-log-btn', 'click',/);
        expect(GAME).not.toMatch(/#toggle-battle-log-btn/);
        expect(LOG).not.toMatch(/onclick=/);
    });
});

describe('敌人详情卡 · 壳（index.html）', () => {
    test('默认 hidden；是贴在怪头顶的小 tooltip（.q-tip-card，fixed，pointer-events-none），不再是左下角的 .q-card-pop 面板', () => {
        const cls = classOf(CARD, 'enemy-hover-card');
        expect(cls).toMatch(/\bhidden\b/);
        expect(cls).toMatch(/\bq-tip-card\b/);
        expect(cls).toMatch(/\bfixed\b/);
        expect(cls).not.toMatch(/q-card|left-3|bg-paper|shadow-q/);
        const rule = cssRule('.q-tip-card');
        expect(rule).toContain('pointer-events: none');          // 卡不能截胡鼠标：否则移到卡上就「离开怪」把它自己关了
        expect(rule).toContain('position: fixed');
        expect(CARD).not.toMatch(/style="bottom:|style="left:/); // 位置由 map.js::_positionEnemyCard 写，不写死
    });
    test('卡里只有两块：强弱判定 #enemy-threat + 战力小字 + 掉落行 #enemy-drop-rates；没有名字 / 等级 / HP / 属性 / 徽章 / 图标 / 操作提示', () => {
        expect(CARD).toMatch(/<span id="enemy-threat" class="q-threat q-threat-even">/);
        expect(CARD).toMatch(/<span id="enemy-combat-power" class="[^"]*text-ink-soft/);
        expect(CARD).toMatch(/<div id="enemy-drop-rates" class="q-tip-drops">/);
        for (const id of ['enemy-name', 'enemy-level', 'enemy-hp', 'enemy-max-hp', 'enemy-attack', 'enemy-defense', 'enemy-speed', 'enemy-luck', 'enemy-elite-badge', 'enemy-icon']) {
            expect(CARD, id).not.toContain(`id="${id}"`);
        }
        expect(CARD).not.toMatch(/<i class="fa /);                 // 没有图标
        expect(CARD).not.toMatch(/攻击按钮|点击|移到/);             // 没有操作提示
        expect(CARD).not.toMatch(/hover-elite|hover-boss/);
    });
    test('CSS：尖角 ::before 用 --q-tip-x 定位；.below 翻到下方尖角朝上；强弱五档配色齐全', () => {
        const before = cssRule('.q-tip-card::before');
        expect(before).toContain('var(--q-tip-x)');
        expect(cssRule('.q-tip-card.below::before')).toContain('bottom: -9px');
        for (const k of ['easy', 'even', 'hard', 'elite', 'boss']) {
            const r = cssRule(`.q-threat-${k}`);
            expect(r, k).toMatch(/background:\s*#[0-9A-F]{6};\s*color:\s*#[0-9A-F]{6}/);
        }
        expect(CSS).not.toMatch(/#enemy-hover-card\.hover-(elite|boss)/);
    });
});

describe('敌人详情卡 · 行为（map.js / qmap.js）', () => {
    test('showEnemyInfo 不再直接 remove hidden：显示与否只由 _applyEnemyCardVisibility（悬停 / 点选）决定', () => {
        const i = MAP.indexOf('prototype.showEnemyInfo = function');
        const body = MAP.slice(i, MAP.indexOf('\n};', i));
        expect(body).not.toMatch(/classList\.remove\('hidden'/);
        expect(body).toContain('_applyEnemyCardVisibility()');
        expect(MAP).toContain('prototype.hoverEnemy = function');
        expect(MAP).toContain('prototype.unhoverEnemy = function');
        expect(MAP).toContain('prototype.selectEnemy = function');
        expect(MAP).toContain('prototype.deselectEnemy = function');
    });
    test('_fillEnemyCard 只写 强弱判定 / 战力 / 掉落品质名；掉落过滤掉白装；标签 class 串里没有颜色工具类', () => {
        const i = MAP.indexOf('prototype._fillEnemyCard = function');
        const body = MAP.slice(i, MAP.indexOf('\n};', i));
        expect(body).toContain("_enemyThreat(");
        expect(body).toContain(".filter(r => r.rarity !== 'white')");
        expect(body).toContain("span.textContent = r.name;");
        expect(body).not.toMatch(/percent|enemy-name|enemy-level|enemy-hp|enemy-attack|eliteBadge|enemy-icon/);
        expect(MAP).toMatch(/span\.className = `q-tag q-rarity-\$\{r\.rarity\}`/);
    });
    test('_positionEnemyCard：钳进视口留边距、太靠上翻 .below、尖角 --q-tip-x 不出卡；qmap 每帧调它（卡跟着怪走）', () => {
        expect(MAP).toContain('prototype._positionEnemyCard = function');
        const i = MAP.indexOf('prototype._positionEnemyCard = function');
        const body = MAP.slice(i, MAP.indexOf('\n};', i));
        expect(body).toContain("classList.toggle('below', below)");
        expect(body).toContain("'--q-tip-x'");
        expect(QMAP).toMatch(/this\._enemyCardShown && typeof this\._positionEnemyCard === 'function'\) this\._positionEnemyCard\(\)/);
        expect(QMAP).toMatch(/P\._qmapEnemyCardAnchor = function/);
        expect(QMAP).toContain('e.cardAY = e.container.position.y + e.nameTag.y - e.nameTag.height * tagScale - 6;');
    });
    test('qmap：canvas 绑 pointermove / pointerleave（悬停）+ pointerdown 点怪选中；命中走 _qmapPickEnemy；点怪不走 handleMouseClick（走路由 selectEnemy 自己做）', () => {
        expect(QMAP).toContain("canvas.addEventListener('pointermove'");
        expect(QMAP).toContain("canvas.addEventListener('pointerleave'");
        expect(QMAP).toMatch(/P\._qmapPickEnemy = function/);
        expect(QMAP).toContain('game.hoverEnemy(hit)');
        expect(QMAP).toContain('game.selectEnemy(hit)');
        expect(QMAP).toContain('game.unhoverEnemy()');
        expect(QMAP).toContain('game.deselectEnemy()');
        const i = QMAP.indexOf("canvas.addEventListener('pointerdown'");
        const hitBlock = QMAP.slice(i, QMAP.indexOf('// 点空白', i));
        expect(hitBlock).toMatch(/game\.selectEnemy\(hit\);\s*return;/);     // 命中怪：不走 handleMouseClick
    });
    test('点怪 = 走过去 + 攻击按钮打它（2026-12-18 用户定）：selectEnemy 设 _enemyTarget + showAttackConfirmation + _approachEnemy；checkSceneMonsterCollision 里 _enemyTarget 优先于最近怪；deselectEnemy / clearEnemyInfo 清它', () => {
        const sel = MAP.slice(MAP.indexOf('prototype.selectEnemy = function'), MAP.indexOf('\n};', MAP.indexOf('prototype.selectEnemy = function')));
        expect(sel).toContain('this._enemyTarget = info;');
        expect(sel).toContain('this.showAttackConfirmation(info);');
        // 2026-12-20：走过去期间置 _attackWalking（远处点 BOSS 时目标在感知范围外，checkSceneMonsterCollision 不能按距离清它）
        expect(sel).toMatch(/this\._attackWalking = this\._approachEnemy\(info, \(\) => \{ this\._attackWalking = false; \}\) === true;/);
        expect(sel).toMatch(/if \(!info\.position \|\| !this\.mapScene \|\| !this\.mapScene\.player\) return;/);   // 没坐标只钉卡
        expect(MAP).toContain('prototype._approachEnemy = function');
        const approach = MAP.slice(MAP.indexOf('prototype._approachEnemy = function'), MAP.indexOf('\n};', MAP.indexOf('prototype._approachEnemy = function')));
        expect(approach).toContain('this.movePlayerTo(target, () => {');          // 走到怪旁边
        expect(approach).toContain('this.checkSceneMonsterCollision();');          // 到了重判
        expect(approach).toMatch(/if \(this\._dist\(pp\.x, pp\.z, ep\.x, ep\.z\) < attackRangeFor\(ms\)\) \{ if \(onArrive\) onArrive\(\); return false; \}/);   // 已经在攻击距离内不走
        const col = MAP.slice(MAP.indexOf('prototype.checkSceneMonsterCollision = function'), MAP.indexOf('\n};', MAP.indexOf('prototype.checkSceneMonsterCollision = function')));
        expect(col).toContain('const target = this._enemyTarget;');
        expect(col).toContain('let nearestEnemy = this._enemyTarget;');
        expect(col).toContain('this.transientState.sceneMonsters.includes(target)');   // 不在场景里 → 退回最近怪
        for (const name of ['deselectEnemy', 'clearEnemyInfo']) {
            const body = MAP.slice(MAP.indexOf(`prototype.${name} = function`), MAP.indexOf('\n};', MAP.indexOf(`prototype.${name} = function`)));
            expect(body, name).toContain('this._enemyTarget = null;');
        }
        expect(MAP).not.toMatch(/prototype\.APPROACH_DISTANCE/);   // 常量在模块级，不挂 prototype（mock game 上会是 undefined）
    });
    test('攻击按钮按下去（方案 a+）：够近（≤ 攻击距离 = 感知范围 × 0.42）直接打，不够近先走过去、到了直接进战斗；别的移动 / 点空白复位 _attackWalking；encounterEnemy 本身不判距离', () => {
        const focus = MAP.slice(MAP.indexOf('prototype._focusEnemyOnMap = function'), MAP.indexOf('\n};', MAP.indexOf('prototype._focusEnemyOnMap = function')));
        expect(focus).toContain('attackBtn.onclick = () => this._attackTarget(enemy);');   // 按钮不再直接绑 encounterEnemy
        expect(focus).not.toContain('this.encounterEnemy(enemy)');
        const atk = MAP.slice(MAP.indexOf('prototype._attackTarget = async function'), MAP.indexOf('\n};', MAP.indexOf('prototype._attackTarget = async function')));
        expect(atk).toContain('attackRangeFor(this.mapScene)');                // 阈值和 _approachEnemy / 按钮显隐共用 attackRangeFor
        expect(atk).toContain('this.encounterEnemy(enemy); return;');          // 够近直接打
        expect(atk).toContain('if (this._attackWalking) return;');             // 走路途中再按不重复发起
        expect(atk).toContain('if (!this._attackWalking) return;');            // 到了但中途被打断 → 不打
        expect(atk).toContain('this._attackWalking = walking === true;');
        // §11 感知层（2026-12-23）：danger/skull（>1.5× 属性倍率）先弹压制确认，每怪一次；取消不打
        expect(atk).toContain('EnemyThreatTiers.tier(enemy.level');            // 按实时等级重判（不信任生成时快照）
        expect(atk).toContain("showConfirmModal('等级压制'");
        expect(atk).toContain('_suppressionConfirmed = true');
        expect(atk).toContain('if (!ok) return;');
        const enc = MAP.slice(MAP.indexOf('prototype.encounterEnemy = function'), MAP.indexOf('this.saveMapState()', MAP.indexOf('prototype.encounterEnemy = function')));
        expect(enc).not.toMatch(/_dist|ATTACK_RANGE|DETECTION_RANGE/);        // encounterEnemy 不判距离（副本 / 任务 Boss / 自动战斗也调它）
        const move = MAP.slice(MAP.indexOf('prototype.movePlayerTo = function'), MAP.indexOf('if (this.moveAnimationId)', MAP.indexOf('prototype.movePlayerTo = function')));
        expect(move).toContain('this._attackWalking = false;');               // 任何来源的移动都取消「走过去攻击」
        const desel = MAP.slice(MAP.indexOf('prototype.deselectEnemy = function'), MAP.indexOf('\n};', MAP.indexOf('prototype.deselectEnemy = function')));
        expect(desel).toContain('this._attackWalking = false;');
    });
    test('进战斗时卡收起（encounterEnemy 调 clearEnemyInfo）', () => {
        const i = MAP.indexOf('prototype.encounterEnemy = function');
        const body = MAP.slice(i, MAP.indexOf('this.createBattleScene(', i));
        expect(body).toContain('this.clearEnemyInfo()');
    });
});

describe('S8.2 战斗震荡开关（settings.cameraShake）', () => {
    const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

    test('HTML 契约：设置弹窗有「战斗震荡效果」勾选框（#settings-camera-shake，战斗分区内，缺省 checked）', () => {
        const html = read('index.html');
        const box = html.indexOf('settings-camera-shake');
        expect(box).toBeGreaterThan(-1);
        // 在战斗分区内（越级确认之后）
        const battle = html.indexOf('settings-suppression-confirm');
        expect(box).toBeGreaterThan(battle);
        expect(html).toMatch(/id="settings-camera-shake"[^>]*checked/);
        expect(html).toContain('战斗震荡效果');
    });

    test('game.js 契约：openSettingsModal 读 settings.cameraShake 回填勾选框；bindEvent change 写回 + 存档（照抄 suppressionConfirm 模式）', () => {
        const src = GAME;   // 2026-12-29 拆分：openSettingsModal 在 game-ui-modal.js（5 文件拼接已含）
        expect(src).toContain("getElementById('settings-camera-shake')");
        expect(src).toContain("bindEvent('#settings-camera-shake'");
        expect(src).toMatch(/settings-modal[\s\S]{0,600}settings-camera-shake/);   // openSettingsModal 段
        expect(src).toContain('s.cameraShake = e.target.checked');
    });

    test('battle2d-fx.js 行为：settings.cameraShake === false → cameraShake 直接 return（st.shake 不登记）；缺省 / true 照常抖', async () => {
        const { loadBattle2d, seedArt, mkGame } = await import('../utils/loadBattle2d.js');
        const env = loadBattle2d({ frameMs: 0 });
        seedArt(env);
        const game = mkGame(env.Game);
        game.createBattleScene();
        await env.flushAll();
        const b3d = game.battleScene, st = b3d._b2dState;
        // 缺省（undefined）：抖
        game.cameraShake(0.08, 250);
        expect(st.shake).toBeTruthy();
        st.shake = null;
        // 显式关：不抖
        game.persistentState.settings = { cameraShake: false };
        game.cameraShake(0.08, 250);
        expect(st.shake).toBe(null);
        // 显式开：抖
        game.persistentState.settings.cameraShake = true;
        game.cameraShake(0.08, 250);
        expect(st.shake).toBeTruthy();
    });
});
