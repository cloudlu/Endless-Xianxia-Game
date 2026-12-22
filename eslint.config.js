// ESLint 配置 —— 核心只做一件事：no-undef（未定义引用）。
//
// 为什么：2026-12 的 2D 迁移收口里出了两个「严重」级 bug，都是文件级常量 / 枚举被删掉后仍有引用：
//   · qmap.js 的 `const SEAM_OVERLAP = 240` 切文件时切丢 → 浏览器里建地图场景 ReferenceError，游戏不可玩；
//     npm test 626 全绿（qmap.js 当时没有沙箱测试）
//   · dungeon.js 引用 3D 时代 models.js 的 `BATTLE_SCENES`，models.js 已删；测试沙箱自己塞了桩所以绿
// node --check 只查语法不查引用。页面脚本是传统 <script src> 顺序加载、没有 import/export，
// 所以这里把 index.html 里按顺序建立的项目全局列成白名单，其余按浏览器内建处理。
//
// 只开 no-undef：项目是「上帝类」+ 原型挂载风格，unused-vars / no-undef-init 之类会淹没有用信号。
// 以后要加规则，先跑一遍看噪音量，再决定是修代码还是按文件关掉。
//
// 三类文件：
//   1. 页面脚本（根目录 + index.html 里的）        → script 模式 + 浏览器全局 + 项目全局白名单
//   2. src/ 下 Node 侧模块（server.js 用）           → script 模式（module.exports 双导出）或 module 模式（import/export）
//   3. 测试 / 脚本 / 配置                           → module 模式 + Node 全局

const BROWSER = {
    window: 'readonly', document: 'readonly', navigator: 'readonly', location: 'readonly', history: 'readonly', console: 'readonly',
    requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
    requestIdleCallback: 'readonly', performance: 'readonly', crypto: 'readonly', fetch: 'readonly', localStorage: 'readonly', sessionStorage: 'readonly',
    alert: 'readonly', confirm: 'readonly', prompt: 'readonly', getComputedStyle: 'readonly', matchMedia: 'readonly', structuredClone: 'readonly', queueMicrotask: 'readonly',
    Image: 'readonly', Audio: 'readonly', AudioContext: 'readonly', webkitAudioContext: 'readonly', ResizeObserver: 'readonly', IntersectionObserver: 'readonly',
    MutationObserver: 'readonly', HTMLCanvasElement: 'readonly', HTMLElement: 'readonly', Event: 'readonly', CustomEvent: 'readonly', KeyboardEvent: 'readonly',
    MouseEvent: 'readonly', Path2D: 'readonly', ImageData: 'readonly', Blob: 'readonly', FormData: 'readonly', URL: 'readonly', URLSearchParams: 'readonly',
    AbortController: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly',
    // 第三方（lib/ 下的 UMD）
    PIXI: 'readonly',
};

/** 项目全局：index.html 按顺序加载建立。新增顶层 class / window.X 时在这里登记，否则 no-undef 会报。 */
const PROJECT = {
    EndlessCultivationGame: 'readonly', SIZES: 'readonly', GameMetadata: 'readonly', eventManager: 'readonly', audioManager: 'readonly', uiManager: 'readonly',
    Progression: 'readonly', SaveMigration: 'readonly', ConfigValidator: 'readonly', UIManager: 'readonly', AudioManager: 'readonly', EventManager: 'readonly',
    CombatEngine: 'readonly', CombatContextBuilder: 'readonly', AutoBattlePolicy: 'readonly', AutoBattleController: 'readonly', DungeonSystem: 'readonly', MainQuestSystem: 'readonly', DailyQuestSystem: 'readonly',
    CollectionSystem: 'readonly', PetSystem: 'readonly', EquipmentSystem: 'readonly', PetPreview2D: 'readonly', CollectionPanel: 'readonly', EquipmentPrompts: 'readonly',
    StoryEngine: 'readonly', StoryBeatEngine: 'readonly', AffinitySystem: 'readonly', RealmSkillSystem: 'readonly', VipSystem: 'readonly', JadeShop: 'readonly',
    StoryData: 'readonly', storyScenes: 'readonly', game: 'readonly',
    QArt: 'readonly', QFacing: 'readonly', QBar: 'readonly', B2D: 'readonly',
    EnemyScaling: 'readonly', SkillFx: 'readonly',      // src/combat/ 经典脚本（index.html <script src>），挂 window
    MapBgm: 'readonly',                                  // src/audio/MapBgm.js 经典脚本（index.html <script src>），挂 window；window.mapBgm = 实例
    // 模块守卫（if (typeof module !== 'undefined' && module.exports)）
    module: 'readonly', require: 'readonly',
};

const NODE = {
    process: 'readonly', Buffer: 'readonly', console: 'readonly', global: 'readonly', globalThis: 'readonly', __dirname: 'readonly', __filename: 'readonly',
    setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', setImmediate: 'readonly', clearImmediate: 'readonly',
    queueMicrotask: 'readonly', structuredClone: 'readonly', fetch: 'readonly', URL: 'readonly', URLSearchParams: 'readonly', AbortController: 'readonly',
    TextEncoder: 'readonly', TextDecoder: 'readonly', performance: 'readonly', crypto: 'readonly', navigator: 'readonly', module: 'readonly', require: 'readonly',
    Blob: 'readonly', FormData: 'readonly', Headers: 'readonly', Request: 'readonly', Response: 'readonly', ReadableStream: 'readonly',
    MessageChannel: 'readonly', MessagePort: 'readonly', BroadcastChannel: 'readonly',
};

export default [
    // ---- 1. 页面脚本（根目录 + index.html 里的；lib/ 是第三方，不扫）----
    {
        ignores: ['lib/**', 'node_modules/**', 'dist/**', 'coverage/**'],
    },
    {
        files: ['*.js'],
        ignores: ['*.config.js', 'server.js', 'analyze_balance.js', 'event-manager-browser.js', 'game-metadata.js', 'generate-dungeon-music.js'],
        languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...BROWSER, ...PROJECT } },
        rules: { 'no-undef': 'error' },
    },
    // ---- 2. src/ 下 Node 侧模块 ----
    {
        files: ['src/**/*.js', 'server.js'],
        languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...BROWSER, ...PROJECT, ...NODE } },
        rules: { 'no-undef': 'error' },
    },
    // ---- 3. 测试 / 脚本 / 配置（ESM + Node；smoke-browser 的 page.evaluate 回调在浏览器里跑，所以也要浏览器全局）----
    {
        files: ['tests/**/*.js', 'scripts/**/*.{js,mjs}', '*.config.js', 'analyze_balance.js', 'event-manager-browser.js', 'game-metadata.js', 'generate-dungeon-music.js'],
        languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...BROWSER, ...NODE, vi: 'readonly', describe: 'readonly', it: 'readonly', expect: 'readonly', beforeEach: 'readonly', afterEach: 'readonly', beforeAll: 'readonly', afterAll: 'readonly' } },
        rules: { 'no-undef': 'error' },
    },
];
