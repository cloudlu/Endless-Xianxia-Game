/**
 * 场景壳契约：this.mapScene（地图壳）/ this.battleScene（战斗壳）是两个属性，互斥存在
 *
 * 2026-12 之前两者共用 this.battle3D，调用方靠私有标志 _qmap / _b2d 区分；
 * qmap 的 isQmap()、dungeon 的 !_qmap、battle2d 的 play* 守卫都是为这个耦合打的补丁。
 * 拆分后：
 *   - qmap-core/input/sect/actors（原 qmap.js）只写 this.mapScene；battle2d*.js 只写 this.battleScene
 *   - map.js（逻辑层）只读 this.mapScene；combatlogic.js / game.js / petSystem.js 只读 this.battleScene
 *   - dungeon.js 用 this.game.battleScene 判断"战斗场景可复用"，不再需要标志
 *   - 销毁统一走 map.js::_disposeSceneShells
 *
 * 本文件锁住源码级的约束（文本扫描），防止回归到单属性 + 标志。
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
/** 去掉行注释，只扫代码 */
const code = (f) => read(f).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
// 2026-12-29 qmap 拆分（TODO L107）：旧 qmap.js 单体 → core/input/sect/actors 四文件。
// 断言遍历"qmap 系"时用这组；单符号断言按职责归属（initMapScene/animateMapScene/state 在 core，
// 输入绑定/拾取在 input，宗门层在 sect，敌人/帧循环在 actors）
const QMAP_FILES = ['qmap-core.js', 'qmap-input.js', 'qmap-sect.js', 'qmap-actors.js'];
const allQmap = () => QMAP_FILES.map(code).join('\n');

describe('场景壳拆分 · 源码契约', () => {
    it('没有任何页面脚本再读写 battle3D（注释除外）', () => {
        for (const f of ['map.js', ...QMAP_FILES, 'combatlogic.js', 'game.js', 'battle2d.js', 'battle2d-fx.js', 'battle2d-ui.js', 'petSystem.js', 'dungeon.js', 'sizes.js']) {
            expect(code(f), f).not.toMatch(/\bbattle3D\b/);
        }
    });

    it('qmap 系只写 mapScene，battle2d.js 只建 battleScene（它可以把地图壳置 null，但不能建地图壳）', () => {
        expect(allQmap()).not.toMatch(/\bbattleScene\b/);
        expect(code('battle2d.js')).not.toMatch(/\bthis\.mapScene\s*=\s*\{/);
        // 壳的赋值点各一处（core 建地图壳）
        expect(code('qmap-core.js')).toMatch(/this\.mapScene\s*=\s*\{/);
        expect(code('battle2d.js')).toMatch(/this\.battleScene\s*=\s*\{/);
    });

    it('战斗逻辑层只读 battleScene，不读 mapScene', () => {
        for (const f of ['combatlogic.js', 'game.js', 'battle2d-fx.js', 'battle2d-ui.js', 'petSystem.js']) {
            expect(code(f), f).not.toMatch(/\bmapScene\b/);
        }
    });

    it('dungeon.js 不再用 _qmap 排除地图壳', () => {
        expect(code('dungeon.js')).not.toMatch(/_qmap/);
        expect(code('dungeon.js')).toMatch(/this\.game\.battleScene\s*&&\s*this\.game\.battleScene\.isSceneReady/);
    });

    it('map.js / dungeon.js 不再读 _qmap / _b2d 私有标志（qmap / battle2d 内部自用除外）', () => {
        for (const f of ['map.js', 'dungeon.js', 'game.js', 'combatlogic.js']) {
            expect(code(f), f).not.toMatch(/\._(qmap|b2d)\b/);
        }
    });

    it('销毁入口唯一：closeBattleModal / restoreMapScene 都走 _disposeSceneShells', () => {
        expect(code('map.js')).toMatch(/prototype\._disposeSceneShells\s*=/);
        expect(code('combatlogic.js')).toMatch(/this\._disposeSceneShells\(\)/);
        expect(code('map.js')).toMatch(/restoreMapScene[\s\S]*?this\._disposeSceneShells\(\)/);
    });
});

describe('表现层共享资源 · 源码契约（qart.js / qfacing.js / qbar.js）', () => {
    const pageScripts = ['qmap-core.js', 'qmap-input.js', 'qmap-sect.js', 'qmap-actors.js', 'battle2d.js', 'battle2d-fx.js', 'battle2d-ui.js', 'map.js', 'combatlogic.js', 'game.js', 'dungeon.js', 'petSystem.js'];

    it('页面脚本不再写任何 window.__* 全局（调试钩子不算接口）', () => {
        for (const f of pageScripts) {
            expect(code(f), f).not.toMatch(/window\.__\w+/);
        }
    });

    it('资源表 / URL 计算只在 qart.js，朝向 / 纹理缓存 / Vec3 只在 qfacing.js，各一份', () => {
        const q = code('qart.js');
        for (const name of ['const MAP_ART', 'const ENEMY_ART', 'const HERO_TIERS', 'function heroUrl', 'function enemyUrl', 'function petUrl']) {
            expect(q).toContain(name);
        }
        const qf = code('qfacing.js');
        for (const name of ['const ART_FACING', 'function artScaleX', 'function loadTex', 'function Vec3']) {
            expect(qf).toContain(name);
        }
        // 渲染层不得再自己定义任何一份；qart.js 不得再定义朝向 / 缓存 / Vec3；qfacing.js 不得再定义资源表 / URL 函数
        const all = ['const MAP_ART', 'const ENEMY_ART', 'const ART_FACING', 'const HERO_TIERS', 'function artScaleX', 'function loadTex', 'function Vec3', 'const texCache'];
        for (const f of QMAP_FILES.concat(['battle2d.js', 'battle2d-fx.js', 'battle2d-ui.js'])) {
            for (const name of all) expect(code(f), `${f} 不得再定义 ${name}`).not.toContain(name);
        }
        for (const name of ['const ART_FACING', 'function artScaleX', 'function loadTex', 'function Vec3', 'const texCache']) {
            expect(q, `qart.js 不得再定义 ${name}`).not.toContain(name);
        }
        for (const name of ['const MAP_ART', 'const ENEMY_ART', 'const HERO_TIERS']) {
            expect(qf, `qfacing.js 不得再定义 ${name}`).not.toContain(name);
        }
    });

    it('血条壳只在 qbar.js 定义；qmap（无残影）和 battle2d（有残影）都用它', () => {
        expect(code('qbar.js')).toContain('function makeShell');
        expect(code('qmap-actors.js')).toMatch(/QBar\.makeShell\([^\n]*ghost:\s*false/);
        expect(code('battle2d.js')).toMatch(/QBar\.makeShell\(/);
        for (const f of [...QMAP_FILES, 'battle2d.js']) {
            expect(code(f), f).not.toMatch(/function makeBarShell/);
        }
    });

    it('qmap 系不再覆盖战斗血条方法、不再按脚本顺序捕获 battle2d 实现', () => {
        const q = allQmap();
        expect(q).not.toMatch(/BATTLE_IMPL/);
        expect(q).not.toMatch(/P\.createHealthBars?\s*=/);
        expect(q).not.toMatch(/P\.updateHealthBars\s*=/);
        expect(code('qmap-actors.js')).toMatch(/P\._qmapUpdateEnemyBars\s*=/);
        expect(q).not.toMatch(/\bisQmap\b/);
    });

    it('battle2d 三件套之间通过 window.B2D（正式接口）共享，不再用 __B2D', () => {
        expect(code('battle2d.js')).toMatch(/window\.B2D\s*=/);
        expect(code('battle2d-fx.js')).toMatch(/window\.B2D/);
        expect(code('battle2d-ui.js')).toMatch(/window\.B2D/);
    });

    it('index.html：qart.js / qfacing.js / qbar.js 在 map.js 和 battle2d.js 之前加载', () => {
        const html = read('index.html');
        const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"[^>]*>[\s\S]*?<\/script>/g)].map(m => m[1]).filter(s => !s.startsWith('lib/') && !s.startsWith('src/'));
        const i = (f) => scripts.indexOf(f);
        expect(i('qart.js')).toBeGreaterThanOrEqual(0);
        expect(i('qfacing.js')).toBeGreaterThanOrEqual(0);
        expect(i('qbar.js')).toBeGreaterThanOrEqual(0);
        expect(i('qart.js')).toBeLessThan(i('qfacing.js'));
        expect(i('qfacing.js')).toBeLessThan(i('qbar.js'));
        expect(i('qbar.js')).toBeLessThan(i('map.js'));
        expect(i('qbar.js')).toBeLessThan(i('battle2d.js'));
        expect(i('qbar.js')).toBeLessThan(i('qmap-core.js'));
    });
});

describe('3D 时代命名清理 · 源码契约', () => {
    // 改名后 qmap-core.js 定义的 initMapScene / animateMapScene 是地图壳的唯一入口；CSS id 不再带 "3D"
    const sources = ['map.js', 'qmap-core.js', 'qmap-input.js', 'qmap-sect.js', 'qmap-actors.js', 'game.js', 'battle2d.js', 'battle2d-ui.js', 'combatlogic.js', 'dungeon.js', 'index.html', 'src/core/SaveMigration.js'];

    it('initMap3DScene / animateMap3D / battle-modal-3d-container 不再出现（只剩 CHANGELOG 历史记录）', () => {
        for (const f of sources) {
            const c = code(f);
            expect(c, f).not.toMatch(/initMap3DScene/);
            expect(c, f).not.toMatch(/animateMap3D/);
            expect(c, f).not.toMatch(/battle-modal-3d-container/);
        }
        expect(code('qmap-core.js')).toMatch(/P\.initMapScene\s*=/);
        expect(code('qmap-actors.js')).toMatch(/P\.animateMapScene\s*=/);
        expect(code('index.html')).toMatch(/id="battle-scene-container"/);
        // 消费方和 id 一致
        for (const f of ['battle2d.js', 'battle2d-ui.js', 'combatlogic.js']) {
            expect(code(f), f).toMatch(/getElementById\('battle-scene-container'\)/);
        }
    });

    it('battle2d 不再有 removeShieldEffect / removeAllDefenseEffects 别名（防御姿态和护盾是同一个椭圆，一个 removeDefenseEffect 够了）', () => {
        const b = code('battle2d.js');
        expect(b).not.toMatch(/removeShieldEffect/);
        expect(b).not.toMatch(/removeAllDefenseEffects/);
        expect(b).toMatch(/P\.removeDefenseEffect\s*=/);
    });

    it('战斗热路径不再打 console.log（game.js attackEnemy / 敌人回合、combatlogic 技能 / 反击）', () => {
        for (const f of ['game.js', 'combatlogic.js']) {
            expect(code(f), f).not.toMatch(/console\.log\('(📊|✅) \[纯函数式\]/);
            expect(code(f), f).not.toMatch(/console\.log\(`\[纯函数式\]/);
        }
    });
});
