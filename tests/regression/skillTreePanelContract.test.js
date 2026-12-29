/**
 * 技能树面板（#skill-tree-modal）HTML ↔ JS 契约
 *
 * 背景（L3 Q 版重排）：技能树是全动态面板——境界 tab、四个技能节点、详情面板的按钮 / 标签
 * 全部由 game.js 用字符串拼 Tailwind 类。旧素材 Images/skill-N.jpg 是「黑底 + 金光」写实 3D 图标
 * （右上角还有水印），放在纸白面板上就是一个黑方块；背景 Images/skill-tree.jpg 1.5MB 同样黑底。
 * 重排后：
 *   - 节点不再用图片：.q-skill-node 纸贴圆 + Font Awesome 类型图标（攻击 / 防御 / 恢复 / 特殊）
 *   - 境界 tab 选中态只切 .active（旧 JS toggle border-purple / text-purple / text-light/50）
 *   - 升级按钮 .q-btn（旧 JS 每次 showSkillDetail 重写 className 为紫渐变 / bg-dark/50 两套）
 *   - 属性标签 .q-tag（旧 bg-red/20 text-red-200 等在纸底上是浅字）
 * 这里锁住：id 契约、tab 只切 active、JS 不拼样式、无图片素材引用、无 3D 残留。
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
import { loadGameSrc } from '../utils/loadGameSrc.js';

const GAME = loadGameSrc();   // 2026-12-29 game 拆分：5 文件拼接

const PANEL_START = HTML.indexOf('<div id="skill-tree-modal"');
const PANEL_END = HTML.indexOf('<div id="main-quest-modal"');
const PANEL = HTML.slice(PANEL_START, PANEL_END);

/** game.js 源码（规范成 LF 便于按行切片） */
const GAME_LF = GAME.replace(/\r\n/g, '\n');
/** game.js 里某个方法的源码切片：class 形态 `    name(` 与补丁挂载形态 `    P.name = ` 都支持 */
function method(sig) {
    let i = GAME_LF.indexOf('    ' + sig);
    if (i < 0) {
        const name = sig.replace(/\(.*/, '');
        i = GAME_LF.indexOf(`    P.${name} = `);
    }
    if (i < 0) return '';
    const end = GAME_LF.indexOf('\n    }\n', i);
    if (end < 0) return '';
    return GAME_LF.slice(i, end + 7);
}
const SKILL_JS = ['openSkillTreeModal()', 'closeSkillTreeModal()', 'updateSkillTreeModal()', 'generateRealmTabs()', 'showRealmSkillTree(', 'generateSkillNodes(', 'showSkillDetail(', 'canUpgradeSkill(', 'upgradeSkill('].map(method).join('\n');

describe('技能树面板 · HTML ↔ JS id 契约', () => {
    test('面板边界存在', () => {
        expect(PANEL_START).toBeGreaterThan(0);
        expect(PANEL_END).toBeGreaterThan(PANEL_START);
    });

    test('game.js 查找的 id 都在面板里且唯一', () => {
        const ids = [...SKILL_JS.matchAll(/getElementById\('([\w-]+)'\)/g)].map(m => m[1])
            .filter(id => !['skill-nodes-layer'].includes(id));     // 动态创建
        expect(ids.length).toBeGreaterThanOrEqual(10);
        const missing = ids.filter(id => !PANEL.includes(`id="${id}"`));
        expect(missing, 'HTML 已删但 JS 仍需要').toEqual([]);
        for (const id of ids) expect((PANEL.match(new RegExp(`id="${id}"`, 'g')) || []).length, id).toBe(1);
        // showSkillTreeModal 用 querySelector 的那个关闭按钮 id 也保留
        expect(PANEL).toContain('id="close-skill-tree-modal"');
    });
});

describe('技能树面板 · 境界 tab 只切 .active', () => {
    test('generateRealmTabs：tab 用 .q-tab，点击只 toggle active，不再写 border-purple / text-light', () => {
        const body = method('generateRealmTabs()');
        expect(body).toMatch(/tab\.className = `q-tab\$\{realmIndex === currentRealm \? ' active' : ''\}`/);
        const touched = [...body.matchAll(/classList\.(?:add|remove|toggle)\(([^)]*)\)/g)].flatMap(m => m[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')));
        expect(touched.filter(c => c !== 'active'), 'classList 只允许 active').toEqual([]);
        expect(body).not.toMatch(/text-light|border-purple|text-purple/);
    });
});

describe('技能树面板 · 节点不用图片素材，样式走 CSS 类', () => {
    test('generateSkillNodes：节点 .q-skill-node(-locked/-upgradeable) + 类型图标；不引用 Images/skill-*.jpg', () => {
        const body = method('generateSkillNodes(');
        expect(body).toMatch(/node\.className = `q-skill-node/);
        expect(body).toMatch(/q-skill-node-locked/);
        expect(body).toMatch(/q-skill-node-upgradeable/);
        expect(body).toMatch(/fa-khanda|fa-shield-halved|fa-heart|fa-star/);   // 类型图标（fa-sword 是 Pro 图标，本地 FA 没有）
        expect(body).not.toMatch(/Images\/skill-/);
        expect(body).not.toMatch(/animate-pulse|ring-offset|bg-purple\/|border-purple|text-light\//);
        // 等级标签 / 升级角标用类而不是内联 style + 渐变
        expect(body).toMatch(/q-skill-lv/);
        expect(body).toMatch(/q-skill-up/);
        expect(body).not.toMatch(/radial-gradient/);
    });

    test('showRealmSkillTree：容器不再铺 Images/skill-tree.jpg 黑底背景图', () => {
        const body = method('showRealmSkillTree(');
        expect(body).toContain('id="skill-nodes-layer"');
        expect(body).not.toMatch(/src="Images\/skill-tree|skill-tree\.jpg'/);
        expect(body).not.toMatch(/bg-gradient-radial|from-purple\//);
        // 四个节点之间有连线（CSS 画）
        expect(body).toMatch(/q-skill-links|q-skill-hub/);
    });

    test('CSS 定义了 .q-skill-node 系列', () => {
        for (const sel of ['\\.q-skill-node\\s*\\{', '\\.q-skill-node\\.q-skill-node-locked', '\\.q-skill-node\\.q-skill-node-upgradeable', '\\.q-skill-lv', '\\.q-skill-up\\s*\\{', '\\.q-skill-hub', '\\.q-skill-links']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel));
        }
        // 旧的 3D 光晕滤镜类删掉
        expect(HTML).not.toMatch(/\.skill-node-active\s*\{/);
    });
});

describe('技能树面板 · 详情面板', () => {
    test('showSkillDetail：升级按钮 .q-btn 系列（不再每次重写紫渐变 / bg-dark 字符串，不丢图标）；属性标签 .q-tag', () => {
        const body = method('showSkillDetail(');
        expect(body).toMatch(/upgradeBtn\.className = 'q-btn q-btn-primary w-full'/);
        expect(body).toMatch(/upgradeBtn\.className = 'q-btn w-full'/);
        expect(body).not.toMatch(/bg-gradient-to-r|bg-dark\/50|text-light\/40/);
        // 文案 + 图标一起写（旧实现 textContent = '升级' 把 <i> 图标抹掉了）
        expect(body).toMatch(/upgradeBtn\.innerHTML = /);
        expect(body).not.toMatch(/upgradeBtn\.textContent = /);
        // 属性标签
        expect(body).toMatch(/q-tag q-tag-attack|q-tag q-tag-(red|danger)/);
        expect(body).not.toMatch(/text-red-200|text-blue-200|text-green-200|text-yellow-200|text-purple-200/);
        // 升级消耗 / 原因
        expect(body).not.toMatch(/text-red\/60/);
    });

    test('CSS 定义了 .q-tag 系列', () => {
        for (const sel of ['\\.q-tag\\s*\\{', '\\.q-tag-red', '\\.q-tag-blue', '\\.q-tag-green', '\\.q-tag-yellow', '\\.q-tag-purple']) {
            expect(HTML, sel).toMatch(new RegExp('\\n\\s*' + sel));
        }
    });
});

describe('技能树面板 · Q 版词汇契约', () => {
    test('外壳：.q-close；无玻璃光斑 / 裸 text-gold·accent·spirit 做文字色 / 半透明墨字 / 紫渐变', () => {
        expect(PANEL).toMatch(/id="close-skill-tree-modal" class="q-close"/);
        expect(PANEL).not.toMatch(/blur-3xl/);
        expect(PANEL).not.toMatch(/animate-pulse/);
        // 裸 text-gold / accent / spirit 只允许在 <i> 图标上（DEFAULT 做图标色 OK；做文字色要 -ink）
        const bareColor = /(?<![\w-])text-(gold|accent|spirit)(?![\w-])/;
        const offenders = [...PANEL.matchAll(/<(\w+)([^>]*)>/g)]
            .filter(m => bareColor.test(m[2]) && m[1] !== 'i')
            .map(m => m[0].slice(0, 80));
        expect(offenders, '文字节点用了裸 gold/accent/spirit').toEqual([]);
        expect(PANEL).not.toMatch(/\btext-light\/[0-6]\d\b/);
        expect(PANEL).not.toMatch(/\b(from|to)-(spirit|purple)\//);
        expect(PANEL).not.toMatch(/\bbg-dark\/\d\d\b/);
    });

    test('详情面板默认态 / 内容态的 id 不变（#skill-points 死元素 2026-12-27 删除：统一技能体系无技能点概念）', () => {
        for (const id of ['skill-detail-panel', 'skill-detail-placeholder', 'skill-detail-content', 'skill-detail-name', 'skill-detail-type', 'skill-detail-level', 'skill-detail-desc', 'skill-detail-stats', 'skill-upgrade-cost', 'upgrade-cost-value', 'skill-upgrade-btn', 'skill-tree-realm', 'skill-tree-energy', 'skill-realm-tabs', 'skill-tree-container']) {
            expect(PANEL, id).toContain(`id="${id}"`);
        }
        expect(PANEL).not.toContain('skill-points');
    });
});
