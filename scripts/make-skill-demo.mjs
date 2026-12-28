/**
 * make-skill-demo.mjs - 生成「技能表现测试」demo 页（skill-test.html）
 *
 * 用法：node scripts/make-skill-demo.mjs
 * 产出（仓库根目录，server.js 白名单只伺服根目录 *.html / *.js）：
 *   skill-test.html          —— index.html 全量派生 + 三层 demo 注入
 *   skill-test.metadata.js   —— game-metadata.js 的经典脚本快照（ES module 不能 <script src>，且在伺服黑名单）
 *
 * 为什么从 index.html 派生：战斗表现层依赖 50+ 个脚本和几十个 DOM id，
 * 手写精简壳必然缺件（攻击按钮 / tooltip / 战斗日志…）。派生 = 与主游戏同构，零缺件。
 * index.html 变更后重跑本脚本即可同步。
 *
 * demo 层（全部只在 demo 页生效，游戏代码零改动）：
 *   ① 免登录 stub：掐掉「2 秒后跳 login.html」定时器、拦截 /api/*（metadata 用快照，存档不落服务器）
 *   ② 控制器：initializeNewPlayer + 24 棵技能树全学满 + 零冷却零耗蓝 + 木桩（不死 / 不还手）
 *      + 底部换招条（点谁装谁）+ 顶栏（性别 / 形象档 1~5 / 重进战斗）
 */
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(path.join(root, 'index.html'), 'utf8');

// game-metadata.js 是 ES module（export default）——动态 import 拿真表
const mdPath = path.join(root, 'game-metadata.js').replace(/\\/g, '/');
const md = (await import('file:///' + mdPath)).default;

// ---------- ① metadata 快照（经典脚本，挂 window.__DEMO_METADATA） ----------
writeFileSync(
    path.join(root, 'skill-test.metadata.js'),
    '/* 由 scripts/make-skill-demo.mjs 生成，勿手改；重跑生成脚本同步最新表 */\n'
    + 'window.__DEMO_METADATA = ' + JSON.stringify(md) + ';\n'
);

// ---------- ② 免登录 stub（解析期执行，抢在 game 构造之前） ----------
const stub = `
/* ===== demo stub（scripts/make-skill-demo.mjs 生成）：免登录 + 假 API，仅本测试页生效 ===== */
(function () {
    'use strict';
    // 掐掉「未登录 → 2 秒后跳 login.html」的三个定时器（loadUserFromSession / catch 分支）
    const _st = window.setTimeout.bind(window);
    window.setTimeout = function (fn, ms) {
        if (ms === 2000 && String(fn).indexOf('login.html') !== -1) return 0;
        return _st.apply(null, arguments);
    };
    // /api/* 全部本地短路：metadata 用快照，其余返回空成功——存档 / 充值 / 登录零依赖、零落盘
    const _fetch = window.fetch ? window.fetch.bind(window) : null;
    window.fetch = function (input, init) {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.indexOf('/api/') !== -1) {
            if (url.indexOf('/api/metadata') !== -1) {
                return Promise.resolve(new Response(JSON.stringify(
                    { success: true, metadata: window.__DEMO_METADATA }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
            }
            return Promise.resolve(new Response(JSON.stringify({ success: false }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }
        return _fetch ? _fetch(input, init) : Promise.reject(new Error('no fetch'));
    };
    // demo 页不留真实 token：绝不读写玩家存档
    try { localStorage.removeItem('cultivationToken'); localStorage.removeItem('cultivationUser'); } catch (e) { }
})();
`;

// ---------- ③ 控制器（load 后执行：game 已构造） ----------
const controller = `
/* ===== demo 控制器（scripts/make-skill-demo.mjs 生成）：满级木桩 + 全技能换招条 ===== */
(function () {
    'use strict';
    function boot() {
        const game = window.game;
        if (!game || !window.__DEMO_METADATA) { setTimeout(boot, 100); return; }
        const md = window.__DEMO_METADATA;
        const $ = (id) => document.getElementById(id);

        // ---- 双保险：登录 / 存档 / metadata 全部本地短路 ----
        game._user = { loggedIn: true, username: '技能Demo', userId: 'demo', gender: '男', role: 'player' };
        game.loadFromServer = async () => null;
        game.saveToServer = async () => ({ success: true });
        game.loadUserFromSession = async () => {};
        game.fetchGameMetadata = async () => {};
        game.metadata = md;   // 直接引用（demo 页私有，改动刷新即还原）

        // ---- 新号初始化（走真实链路：initialStats / 技能默认装备 / 装备效果）----
        // player.skills 结构在真实链路里由服务器 /api/load 补（server.js L507：存档缺 skills → 补 levels/equipped）；
        // demo 的 loadFromServer 短路成 null，这里等效补齐，否则 initializeNewPlayer 第 4 步读 skills.levels 直接炸
        game.persistentState.player.skills = { levels: {}, equipped: { attack: null, defense: null, recovery: null, special: null } };
        game.initializeNewPlayer();

        // ---- 满级木桩面板：境界档 5（male-5/female-5）+ 属性拉满 ----
        const P = game.persistentState.player;
        P.realm = { currentRealm: 8, currentStage: 1 };        // heroTier=4 → 形象第 5 档
        P.level = 80; P.exp = 0;
        P.maxHp = 999999; P.hp = 999999; P.maxEnergy = 99999; P.energy = 99999;
        P.attack = 900; P.defense = 500; P.speed = 300; P.luck = 0.6;
        // 24 棵技能树全部学满级 + demo 专属：零冷却、零耗蓝（改内存表，刷新即还原）
        for (const t of md.realmSkills) {
            P.skills.levels[t.id] = t.levels.length;
            for (const lv of t.levels) { lv.cooldown = 0; lv.energyCost = 0; }
        }
        P.skills.equipped = { attack: 'powerStrike', defense: 'ironSkin', recovery: 'enduranceRecovery', special: 'warriorSense' };
        // 面板数值定死（真实 getActualStats 会叠装备 / buff，demo 不需要）
        game.getActualStats = function () {
            return { attack: 900, defense: 500, speed: 300, luck: 0.6, maxHp: 999999, maxEnergy: 99999,
                     accuracy: 0.99, dodgeRate: 0, criticalRate: 0.2, critDamage: 0.6, tenacity: 0 };
        };

        // ---- 木桩：不死（击杀拦截 + 回满血）、不还手（反击链全掐）----
        game.enemyDefeated = function () {
            const e = this.transientState.enemy;
            if (e) e.hp = e.maxHp;
            this.addBattleLog('【demo】击杀已拦截——木桩回满血，继续测');
        };
        game.triggerEnemyCounterattack = function () {};
        game.processAllEnemyCounterAttacks = function () {};
        game.executeSingleEnemyAttack = function () {};
        game.playEnemyAttackAnimation = function () {};

        // ---- 战斗日志镜像到右侧面板（游戏原日志写进隐藏窗）----
        const logEl = document.createElement('div');
        logEl.id = 'demo-log';
        document.body.appendChild(logEl);
        const origLog = game.addBattleLog.bind(game);
        game.addBattleLog = function (s) {
            origLog(s);
            const d = document.createElement('div');
            d.textContent = String(s).replace(/<[^>]*>/g, '');
            logEl.appendChild(d);
            while (logEl.children.length > 50) logEl.removeChild(logEl.firstChild);
            logEl.scrollTop = logEl.scrollHeight;
        };

        // ---- 顶栏 ----
        const bar = document.createElement('div');
        bar.id = 'demo-bar';
        bar.innerHTML =
            '<b>技能表现 Demo</b>'
            + '<button id="dm-reenter">重进战斗</button>'
            + '<button id="dm-gender">换性别</button>'
            + '<label>形象档 <select id="dm-tier">'
            + '<option value="0">1</option><option value="1">2</option><option value="2">3</option>'
            + '<option value="3">4</option><option value="4" selected>5</option></select></label>'
            + '<button id="dm-full">回蓝回血</button>'
            + '<span class="tip">木桩不死不还手 · 点底部技能名换招 · 右键技能按钮也可换槽</span>';
        document.body.appendChild(bar);

        // ---- 换招条（底部：全部 24 棵树，点谁装谁——按树的 type 装进对应槽位）----
        const picker = document.createElement('div');
        picker.id = 'demo-picker';
        document.body.appendChild(picker);
        const TYPE_NAMES = { attack: '攻', defense: '防', recovery: '疗', special: '特' };
        function refreshPicker() {
            picker.innerHTML = '';
            const eq = P.skills.equipped;
            for (const t of md.realmSkills) {
                const b = document.createElement('button');
                b.textContent = (t.baseDisplayName || t.id) + '·' + (TYPE_NAMES[t.type] || t.type);
                b.title = t.baseDisplayName + '（' + t.type + ' 槽）';
                if (eq[t.type] === t.id) b.className = 'on';
                b.onclick = () => {
                    eq[t.type] = t.id;
                    game.transientState.battle.skillCooldowns = {};
                    game._b2dBuildSkillButtons();
                    refreshPicker();
                    game.addBattleLog('已装备【' + (t.baseDisplayName || t.id) + '】→ ' + t.type + ' 槽');
                };
                picker.appendChild(b);
            }
        }

        // ---- 进战斗（木桩：snow_wolf 立绘，9e9 血，打不动底）----
        function mkDummy() {
            return { name: '木桩·雪原狼', baseName: '木桩', id: 'snow_wolf', type: 'snow_wolf',
                     hp: 9000000000, maxHp: 9000000000, energy: 0, maxEnergy: 100,
                     attack: 1, defense: 0, speed: 1, accuracy: 0, dodgeRate: 0, criticalRate: 0, critDamage: 0,
                     level: 1, isBoss: false, isElite: false, isFlying: false,
                     expMultiplier: 0, resourceMultiplier: 0, position: { x: 0, z: 0, y: 0 } };
        }
        function enterBattle() {
            const e = mkDummy();
            game.transientState.enemy = e;
            game.transientState.battle = { inBattle: false, battleLog: [], battleMode: 'single', selectedTargetIndex: 0, skillCooldowns: {} };
            game.mapScene = null;
            game.createBattleScene(e);   // 场景就绪后自动 _b2dBuildSkillButtons
            refreshPicker();
        }

        // ---- 顶栏事件 ----
        $('dm-reenter').onclick = enterBattle;
        $('dm-full').onclick = () => { P.hp = P.maxHp; P.energy = P.maxEnergy; game.addBattleLog('血/蓝已回满'); };
        $('dm-gender').onclick = () => {
            game._user.gender = game._user.gender === '女' ? '男' : '女';
            game.addBattleLog('性别已切：' + game._user.gender + '（重建战斗场景）');
            enterBattle();
        };
        $('dm-tier').onchange = (ev) => {
            P.realm.currentRealm = [0, 2, 4, 6, 8][Number(ev.target.value)];
            game.addBattleLog('形象档已切：第 ' + (Number(ev.target.value) + 1) + ' 档');
            enterBattle();
        };

        // ---- 启动 ----
        enterBattle();
        game.addBattleLog('【demo】就绪：24 技全解锁满级，零冷却零耗蓝，木桩不还手');
    }
    boot();
})();
`;

// ---------- ④ demo 样式 ----------
const style = `
/* ===== demo UI（scripts/make-skill-demo.mjs 生成）===== */
#demo-bar { position:fixed; top:0; left:0; right:0; z-index:500; display:flex; gap:10px; align-items:center;
  padding:8px 14px; background:rgba(18,14,12,.94); border-bottom:1px solid #5b4a3a; color:#e8e2d5;
  font:13px/1.4 "Microsoft YaHei",sans-serif; flex-wrap:wrap; }
#demo-bar b { color:#f6b73c; }
#demo-bar button, #demo-picker button { font:inherit; background:#2e7d68; border:none; color:#fff;
  padding:5px 12px; border-radius:6px; cursor:pointer; }
#demo-bar button:hover { filter:brightness(1.15); }
#demo-bar label { display:flex; align-items:center; gap:4px; color:#9a917f; }
#demo-bar select { font:inherit; background:#262626; color:#e8e2d5; border:1px solid #444; border-radius:6px; padding:3px 6px; }
#demo-bar .tip { color:#9a917f; font-size:12px; }
#demo-picker { position:fixed; bottom:104px; left:50%; transform:translateX(-50%); z-index:500;
  display:flex; gap:6px; flex-wrap:wrap; justify-content:center; max-width:96vw;
  padding:6px 8px; background:rgba(18,14,12,.88); border:1px solid #5b4a3a; border-radius:10px; }
#demo-picker button { background:#262626; color:#cfc6b8; border:1px solid #4a3a38; font-size:12px; padding:4px 9px; }
#demo-picker button:hover { border-color:#f6b73c; color:#f6b73c; }
#demo-picker button.on { background:#2e7d68; border-color:#2e7d68; color:#fff; }
#demo-log { position:fixed; right:10px; bottom:160px; width:300px; max-height:32vh; overflow-y:auto; z-index:500;
  font:12px/1.55 "Microsoft YaHei",sans-serif; color:#d8d0c0; background:rgba(0,0,0,.5);
  border:1px solid #444; border-radius:8px; padding:8px 10px; pointer-events:auto; }
`;

// ---------- ⑤ 组装 ----------
let out = html;
out = out.replace(/<title>[^<]*<\/title>/, '<title>技能表现测试（demo）</title>');
// 样式 + metadata 快照 + stub：紧跟 <body> 注入（解析期执行，抢在游戏脚本之前）
out = out.replace(/(<body[^>]*>)/i, '$1\n<style>' + style + '</style>\n<script src="skill-test.metadata.js"></script>\n<script>' + stub + '</script>');
// 控制器：</body> 前
out = out.replace(/<\/body>/i, '<script>' + controller + '</script>\n</body>');
// 头部注记
out = out.replace(/<!DOCTYPE html>/i, '<!DOCTYPE html>\n<!-- 本文件由 scripts/make-skill-demo.mjs 生成（源自 index.html），勿手改；重跑生成脚本同步 -->');

writeFileSync(path.join(root, 'skill-test.html'), out);
console.log('OK: skill-test.html (' + Math.round(out.length / 1024) + ' KB)');
console.log('OK: skill-test.metadata.js (' + Math.round(JSON.stringify(md).length / 1024) + ' KB)');
