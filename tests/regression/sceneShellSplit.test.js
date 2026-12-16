/**
 * 场景壳契约：this.mapScene（地图壳）/ this.battleScene（战斗壳）是两个属性，互斥存在
 *
 * 2026-12 之前两者共用 this.battle3D，调用方靠私有标志 _qmap / _b2d 区分；
 * qmap 的 isQmap()、dungeon 的 !_qmap、battle2d 的 play* 守卫都是为这个耦合打的补丁。
 * 拆分后：
 *   - qmap.js 只写 this.mapScene；battle2d*.js 只写 this.battleScene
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

describe('场景壳拆分 · 源码契约', () => {
    it('没有任何页面脚本再读写 battle3D（注释除外）', () => {
        for (const f of ['map.js', 'qmap.js', 'combatlogic.js', 'game.js', 'battle2d.js', 'battle2d-fx.js', 'battle2d-ui.js', 'petSystem.js', 'dungeon.js', 'sizes.js']) {
            expect(code(f), f).not.toMatch(/\bbattle3D\b/);
        }
    });

    it('qmap.js 只写 mapScene，battle2d.js 只建 battleScene（它可以把地图壳置 null，但不能建地图壳）', () => {
        expect(code('qmap.js')).not.toMatch(/\bbattleScene\b/);
        expect(code('battle2d.js')).not.toMatch(/\bthis\.mapScene\s*=\s*\{/);
        // 壳的赋值点各一处
        expect(code('qmap.js')).toMatch(/this\.mapScene\s*=\s*\{/);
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
