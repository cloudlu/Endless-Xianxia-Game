/**
 * 环绕式装备槽（.equip-doll-slots / .q-slot-doll）CSS 契约回归
 *
 * 背景（2026-12-28 玩家报告「人物的装备要移动鼠标到空白格子里面才能看见，有 bug」）：
 * 12-23 环绕式改版时 .q-slot.q-slot-doll 被写成 position: static，
 * 槽内 <img> / 境界角标 / tooltip 伪元素全是 absolute —— 找不到槽位做定位基准，全部锚到外层相框：
 *   ① 8 件装备图标叠在立绘中轴（玩家看到「槽位空白、胸口一个图标」）；
 *   ② 境界角标全叠在相框右上角；
 *   ③ 顶行槽位 tooltip 向上弹出相框，被相框 overflow-hidden 裁掉 → 悬停无提示。
 * 本文件锁住三条 CSS 不变式，防止下次改版再丢：
 *   A. .q-slot.q-slot-doll 必须 relative（槽内 absolute 子元素的定位基准）
 *   B. 立绘相框只在有 absolute 子元素挂相框自身时才能 overflow-hidden——相框现在是
 *      槽内 absolute 的「事实定位基准兜底」，一旦恢复 overflow-hidden + 内部任何 static，
 *      图标/角标/tooltip 会同时回归三个症状；这里锁定相框与 tooltip 的方向规则组合。
 *   C. 顶行（前 2 格）tooltip 必须向下弹（12-23 定稿规则，git 还原事故中丢失过一次）。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

describe('环绕式装备槽 CSS 契约（2026-12-28 玩家报告回归）', () => {
    test('A: .q-slot.q-slot-doll 必须 position:relative——槽内 img/角标/tooltip 伪元素全靠它做定位基准', () => {
        // 特异性：.q-slot 已是 relative，必须锁「双类规则里显式写了 relative」，
        // 防止再次被改成 static / 删掉整条规则（单类会被 .q-slot 同特异性覆盖回 relative，那是安全的）。
        expect(HTML).toMatch(
            /\.q-slot\.q-slot-doll\s*\{[^}]*position:\s*relative/
        );
        expect(HTML).not.toMatch(
            /\.q-slot\.q-slot-doll\s*\{[^}]*position:\s*static/
        );
    });

    test('B: 槽内装备图 .q-slot img 是 absolute 居中——基准一丢就全堆到相框中轴（本次 bug 的「胸口图标」）', () => {
        expect(HTML).toMatch(/\.q-slot img\s*\{[^}]*position:\s*absolute[^}]*\}/);
    });

    test('C: 顶行 doll 槽位（武器/头盔）tooltip 向下弹——向上弹会被相框 overflow-hidden 裁掉（悬停看不见）', () => {
        // nth-child(-n+2) = DOM 前两格（左1武器 + 右1头盔），即相框最上面一行
        expect(HTML).toMatch(
            /\.equip-doll-slots \.q-slot-doll:nth-child\(-n\+2\)\[data-tooltip\]::after\s*\{[^}]*bottom:\s*-40px/
        );
        // 尖角同步翻转
        expect(HTML).toMatch(
            /\.equip-doll-slots \.q-slot-doll:nth-child\(-n\+2\)\[data-tooltip\]::before[^{]*\{[^}]*rotate\(180deg\)/
        );
    });
});
