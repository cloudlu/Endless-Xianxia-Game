/**
 * 资源副本系统
 *
 * 功能：
 * - 3种副本：灵石矿脉、灵草园、玄铁矿
 * - 3个难度：简单(3敌人)、普通(5敌人)、困难(7敌人)
 * - VIP特权：更多次数 + 扫荡功能
 * - 境界加成：高境界获得更多资源
 * - 连续战斗：复用 2D 战斗场景（battle2d），一关接一关不重建
 */

class DungeonSystem {
    constructor(game) {
        this.game = game;

        // 当前副本状态
        this.currentDungeon = null;
        this.currentDifficulty = null;
        this.currentEnemyIndex = 0;
        this.enemyQueue = [];
        this.playerStateBackup = null;

        // 背景音乐
        this.dungeonMusic = {
            spirit_stone_mine: null,
            herb_garden: null,
            iron_mine: null,
            exp_dungeon: null
        };

        this.initDungeonMusic();
    }

    /**
     * 初始化副本背景音乐
     */
    initDungeonMusic() {
        // 灵石矿脉 - 神秘矿洞音效
        this.dungeonMusic.spirit_stone_mine = new Audio('assets/audio/dungeon_mine.wav');
        this.dungeonMusic.spirit_stone_mine.loop = true;
        this.dungeonMusic.spirit_stone_mine.volume = 0.5;

        // 灵草园 - 自然森林音效
        this.dungeonMusic.herb_garden = new Audio('assets/audio/dungeon_forest.wav');
        this.dungeonMusic.herb_garden.loop = true;
        this.dungeonMusic.herb_garden.volume = 0.5;

        // 玄铁矿 - 熔岩地狱音效
        this.dungeonMusic.iron_mine = new Audio('assets/audio/dungeon_lava.wav');
        this.dungeonMusic.iron_mine.loop = true;
        this.dungeonMusic.iron_mine.volume = 0.5;

        // 悟道秘境 - 仙境音效
        this.dungeonMusic.exp_dungeon = new Audio('assets/audio/dungeon_mystical.wav');
        this.dungeonMusic.exp_dungeon.loop = true;
        this.dungeonMusic.exp_dungeon.volume = 0.5;
    }

    /**
     * 播放副本背景音乐
     */
    playDungeonMusic(dungeonId) {
        // 停止所有其他音乐
        this.stopAllDungeonMusic();

        // MapBgm（2026-12-22 合并）：MapBgm 已加载 → 副本战斗曲归 MapBgm（battle-forest / lava / mine / mystical，
        // 由 createBattleScene 的开战接线播，音量走 settings.audio.bgmVolume）。这里只停旧 dungeon_*.wav、不播——
        // 否则旧 wav 和新 ogg（同一批旋律）两首一起响。MapBgm 未加载（老缓存 / vm 单测）→ 走下面的旧行为。
        if (typeof window !== 'undefined' && window.MapBgm) return;

        // 播放当前副本音乐
        const music = this.dungeonMusic[dungeonId];
        if (music) {
            music.currentTime = 0;
            music.play().catch(err => console.log('副本音乐播放失败:', err));
        }
    }

    /**
     * 停止所有副本音乐
     */
    stopAllDungeonMusic() {
        Object.values(this.dungeonMusic).forEach(music => {
            if (music) {
                music.pause();
                music.currentTime = 0;
            }
        });
    }

    /**
     * 获取副本配置
     */
    getDungeonConfig(dungeonId) {
        return this.game.metadata.resourceDungeons[dungeonId];
    }

    /**
     * 获取难度配置
     */
    getDifficultyConfig(dungeonId, difficulty) {
        const dungeon = this.getDungeonConfig(dungeonId);

        if (!dungeon) {
            console.error('[getDifficultyConfig] 副本配置未找到:', dungeonId);
            return null;
        }

        if (!dungeon.difficulties || !dungeon.difficulties[difficulty]) {
            console.error('[getDifficultyConfig] 难度配置未找到:', difficulty, '可用难度:', Object.keys(dungeon.difficulties || {}));
            return null;
        }

        return dungeon.difficulties[difficulty];
    }

    /**
     * 检查玩家等级要求
     */
    checkLevelRequirement(dungeonId, difficulty) {
        const config = this.getDifficultyConfig(dungeonId, difficulty);
        const playerLevel = this.game.calculateTotalLevel();

        if (playerLevel < config.level_req) {
            this.game.showNotification(`需要等级 ${config.level_req} 才能挑战`, 'error');
            return false;
        }

        // 第三批：难度等级上限（metadata 配 levelCapTotal）——easy/medium 是武者期调的档，
        // 高境界里 hard 恒压它们，放着不动 = 白送额外产出 + 界面噪声。缺省 = 不封顶（零迁移）。
        const cap = config.levelCapTotal;
        if (typeof cap === 'number' && playerLevel > cap) {
            this.game.showNotification(`总等级 ${playerLevel} 已超过该难度上限 ${cap}，请挑战更高难度`, 'error');
            return false;
        }

        return true;
    }

    /**
     * 获取VIP允许的挑战次数（按 VIP 等级阶梯递增；超出表的等级取最高档，避免回退到最低档）
     */
    getMaxAttempts(vipLevel) {
        const limits = {
            0: 3,
            1: 5, 2: 5,
            3: 8, 4: 8,
            5: 12, 6: 12,
            7: 20, 8: 20, 9: 20, 10: 20,
            11: 25, 12: 30
        };
        const level = Math.max(0, Number(vipLevel) || 0);
        const maxKey = Math.max(...Object.keys(limits).map(Number));
        return limits[Math.min(level, maxKey)];
    }

    /**
     * 检查剩余挑战次数
     */
    hasRemainingAttempts(dungeonId, difficulty) {
        const vipLevel = this.game.persistentState.vip?.level || 0;
        const maxAttempts = this.getMaxAttempts(vipLevel);
        const currentAttempts = this.getCurrentAttempts(dungeonId, difficulty);

        return currentAttempts < maxAttempts;
    }

    /**
     * 服务器对齐的日期标签（防止改本地时钟重置副本次数）。
     * 兼容旧存档：旧值由 Date#toDateString() 生成，格式一致。
     */
    getServerDayString() {
        if (this.game && typeof this.game.getServerDayString === 'function') {
            return this.game.getServerDayString();
        }
        return new Date().toDateString();
    }

    /**
     * 获取今日已用次数
     */
    getCurrentAttempts(dungeonId, difficulty) {
        const playerData = this.game.persistentState.player.resourceDungeons;
        if (!playerData[dungeonId]) {
            return 0;
        }

        const attempts = playerData[dungeonId].attempts[difficulty];
        const today = this.getServerDayString();

        // 检查是否需要重置（跨天）
        if (attempts.lastReset !== today) {
            attempts.count = 0;
            attempts.lastReset = today;
        }

        return attempts.count;
    }

    /**
     * 消耗挑战次数
     */
    consumeAttempt(dungeonId, difficulty) {
        const playerData = this.game.persistentState.player.resourceDungeons;
        if (!playerData[dungeonId]) {
            this.initPlayerDungeonData(dungeonId);
        }

        const attempts = playerData[dungeonId].attempts[difficulty];
        const today = this.getServerDayString();

        // 检查是否需要重置（跨天）
        if (attempts.lastReset !== today) {
            attempts.count = 0;
            attempts.lastReset = today;
        }

        attempts.count++;
        this.game.saveGameState();
    }

    /**
     * 检查是否可以扫荡
     */
    canSweep(dungeonId, difficulty) {
        const vipLevel = this.game.persistentState.vip?.level || 0;

        // VIP1+ 才能扫荡
        if (vipLevel < 1) {
            return false;
        }

        // 必须通关过一次
        const playerData = this.game.persistentState.player.resourceDungeons;
        if (!playerData[dungeonId] || !playerData[dungeonId].cleared[difficulty]) {
            return false;
        }

        // 检查次数
        if (!this.hasRemainingAttempts(dungeonId, difficulty)) {
            return false;
        }

        return true;
    }

    /**
     * 获取境界加成系数
     * 2026-12-26（第三批 · 设计稿 §10.7 境界序列动态化）：原写死 6 境界表 {0:1.0 … 5:10.0}，
     * 第 7+ 境界走 `|| 1.0` 兜底 → 奖励塌回武者档（真 bug，同 equipment.js REFINE_CAPS）。
     * 现在：表内查表；表外按「每境界 ×2」外推（延续 5→10 的加速趋势），新增境界零改动。
     */
    getRealmBonus() {
        const realm = this.game.persistentState.player.realm.currentRealm;
        const bonuses = {
            0: 1.0,   // 武者
            1: 1.5,   // 炼气
            2: 2.0,   // 筑基
            3: 3.0,   // 金丹
            4: 5.0,   // 元婴
            5: 10.0   // 化神
        };
        if (bonuses[realm] !== undefined) return bonuses[realm];
        let b = bonuses[5];                    // 表外：从末表值起每境界 ×2
        for (let i = 6; i <= realm; i++) b *= 2;
        return b;
    }

    /**
     * 获取VIP加成系数
     */
    getVIPBonus() {
        const vipLevel = this.game.persistentState.vip?.level || 0;

        if (vipLevel >= 7) return 0.3;  // +30%
        if (vipLevel >= 4) return 0.2;  // +20%
        if (vipLevel >= 1) return 0.1;  // +10%

        return 0;
    }

    /**
     * 计算最终奖励
     */
    calculateReward(dungeonId, difficulty) {
        const config = this.getDifficultyConfig(dungeonId, difficulty);

        if (!config || !config.reward) {
            console.error('副本奖励配置未找到:', dungeonId, difficulty);
            return {};
        }

        const baseReward = config.reward;

        const realmBonus = this.getRealmBonus();
        const vipBonus = this.getVIPBonus();
        // 第三批 D 缩放：产出跟着玩家总等级走（T370 ≈ ×8.4，T0 ×1 与旧行为一致），乘在 realmBonus 之后（VIP 同享）
        const levelScale = 1 + this.game.calculateTotalLevel() / 50;

        const finalReward = {};
        Object.keys(baseReward).forEach(key => {
            finalReward[key] = Math.floor(
                baseReward[key] * realmBonus * (1 + vipBonus) * levelScale
            );
        });

        return finalReward;
    }

    /**
     * 生成敌人队列
     */
    generateEnemyQueue(dungeonId, difficulty) {
        const dungeon = this.getDungeonConfig(dungeonId);
        const config = this.getDifficultyConfig(dungeonId, difficulty);
        const playerLevel = this.game.calculateTotalLevel(); // ✅ 使用 calculateTotalLevel() 而不是 player.level

        const enemies = [];

        for (let i = 0; i < config.enemies; i++) {
            let enemyType;

            // 最后一个是Boss（困难模式）
            if (difficulty === 'hard' && i === config.enemies - 1) {
                enemyType = {
                    type: 'boss',
                    name: dungeon.boss_type,
                    level: playerLevel + 2,
                    scale: 3.0
                };
            }
            // 精英位（2026-12-24 玩家 report「普通 5 只：第 4 精英、第 5 普通怪收尾」难度倒挂）：
            //   medium 无 BOSS → 精英末位压轴；hard 保持精英倒数第二、BOSS 末位（难度递增不变）。
            //   精英从 enemy_types 整池随机（2026-12-19：原来固定 enemy_types[0]，
            //   其余敌种的「xxx_elite」图鉴格永远点不亮，见建议.md §3.2；随机后每次精英也不一样）
            else if ((difficulty === 'medium' && i === config.enemies - 1) || (difficulty === 'hard' && i === config.enemies - 2)) {
                enemyType = {
                    type: 'elite',
                    name: '精英' + dungeon.enemy_types[Math.floor(Math.random() * dungeon.enemy_types.length)],
                    level: difficulty === 'hard' ? playerLevel + 2 : playerLevel,
                    scale: 2.0
                };
            }
            // 其他是普通怪
            else {
                const randomType = dungeon.enemy_types[Math.floor(Math.random() * dungeon.enemy_types.length)];
                const levelMod = difficulty === 'easy' ? -2 : difficulty === 'hard' ? 2 : 0;

                enemyType = {
                    type: 'normal',
                    name: randomType,
                    level: playerLevel + levelMod,
                    scale: 1.0
                };
            }

            // 生成敌人数据
            const enemy = this.generateDungeonEnemy(enemyType, difficulty, dungeon.enemy_types);
            enemies.push(enemy);
        }

        return enemies;
    }

    /**
     * 生成副本敌人 - 完整复用探险场景的敌人属性计算逻辑
     */
    generateDungeonEnemy(enemyType, difficulty, poolNames) {
        // 从 enemyTypes 中查找敌人基础属性。注意调用方传进来的 name 规则（generateEnemyQueue / generateWaveEnemies）：
        //   elite  → 「精英」+ enemy_types 里的名字（前缀是调用方拼的，enemyTypes 里没有带前缀的行）
        //   boss   → boss_type 原名（可能本身就叫「精英石巨人」——那是 enemyTypes 里独立的一行 elite_stone_giant，不能剥！）
        //   normal → enemy_types 原名
        // 2026-12-20 之前直接拿全名精确匹配 → 精英永远查不到 → 默认属性（HP 50 / 攻 10）+ id 退化为名字 →
        // ENEMY_ART 无 → 立绘是几何占位（玩家 report「副本有怪物没有图片」），且最终 name 被拼成「精英精英xxx」。
        // 按 type 剥前缀再查，不做「先原名后剥」的试探——「精英石巨人」既是精英石巨人的本名、也是「精英 + 石巨人」的拼法，试探会串行。
        const findEnemyRow = (name) => this.game.metadata.enemyTypes.find(enemy => enemy.name === name);
        const rawName = String(enemyType.name || '');
        const baseName = enemyType.type === 'elite' ? rawName.replace(/^精英/, '')
            : enemyType.type === 'boss' ? rawName.replace(/^BOSS/, '')
            : rawName;
        const selectedEnemyType = findEnemyRow(baseName);

        if (!selectedEnemyType) {
            console.warn(`副本敌人 ${rawName} 未在enemyTypes中定义，使用默认属性`);
        }

        // 计算敌人等级（与探险场景一致）
        const enemyLevel = Math.max(1, enemyType.level || 1);

        // 类型加成（与探险场景一致）—— 只剩掉落 / 显示用；属性走 EnemyScaling 的 kind 系数
        let bonus = 0;
        if (enemyType.type === 'boss') {
            bonus = 1.0;
        } else if (enemyType.type === 'elite') {
            bonus = 0.5;
        }

        // 副本难度倍率：三维同乘（简单 0.8 / 普通 1 / 困难 1.5）。玩家先手 + 击杀回血下，困难 ≈ 多损 1/3 血。
        const difficultyMod = {
            'easy': 0.8,
            'medium': 1.0,
            'hard': 1.5
        }[difficulty] ?? 1.0;

        // 属性（2026-12-20 平衡重构 §3.2）：与探险场景同一标尺 EnemyScaling.scaleEnemy(kind)。
        // 旧的 typeMod（精英 ×2.5 / BOSS ×5）已删：kind 系数里已经含精英 / BOSS 的差异，再乘 5 会出 6 倍攻的 BOSS。
        // 查不到 enemyTypes 行时给一个 mid 档的空壳（属性按同级标准玩家算，只是没立绘）。种族档按本副本的 enemy_types 池分位（第 3 参）。
        const row = selectedEnemyType || { name: rawName, baseSpeed: 8 };
        const dungeonPool = (poolNames || []).map(n => this.game.metadata.enemyTypes.find(e => e.name === n)).filter(Boolean);
        const scaled = window.EnemyScaling.scaleEnemy(row, enemyLevel, enemyType.type, dungeonPool, this.game.metadata.realmConfig);
        const finalHp = Math.max(1, Math.floor(scaled.hp * difficultyMod));
        const finalAttack = Math.max(1, Math.floor(scaled.attack * difficultyMod));
        const finalDefense = Math.max(1, Math.floor(scaled.defense * difficultyMod));
        const finalSpeed = scaled.speed;
        const finalLuck = scaled.luck;

        // 输出优势归一化（2026-12-23 平衡 §8.2①）：与探险场景同一标尺。难度倍率先乘、归一化后盖 hp/atk——
        // 归一化看的是「玩家 vs 原始同 kind 怪」的输出比（参照 def 用未缩放值），难度差异保留在 hp/atk 上。
        const normalized = window.EnemyScaling.normalizeByPowerDefault(
            { ...scaled, hp: finalHp, attack: finalAttack, defense: finalDefense },
            enemyLevel,
            typeof this.game.getPlayerPowerProfile === 'function' ? this.game.getPlayerPowerProfile() : null,
            this.game.metadata.realmConfig
        );
        const boostedHp = normalized.hp;
        const boostedAttack = normalized.attack;
        const boostedDefense = normalized.defense;

        // 构造完整的敌人数据（与探险场景一致）
        const enemyData = {
            level: enemyLevel,
            hp: boostedHp,
            maxHp: boostedHp,
            attack: boostedAttack,
            defense: boostedDefense,
            speed: finalSpeed,
            luck: finalLuck,
            energy: enemyType.type === 'boss' ? 100 : 0,
            maxEnergy: enemyType.type === 'boss' ? 100 : 0,
            isElite: enemyType.type === 'elite',
            isBoss: enemyType.type === 'boss',
            bonus: bonus,
            name: enemyType.type === 'boss' ? `BOSS${baseName}` :
                  (enemyType.type === 'elite' ? `精英${baseName}` : baseName),
            icon: enemyType.type === 'boss' ? 'fa-star' :
                  (enemyType.type === 'elite' ? 'fa-diamond' : (selectedEnemyType?.icon || 'fa-skull')),
            image: selectedEnemyType?.image,
            expMultiplier: (selectedEnemyType?.expMultiplier || 1) * (enemyType.type === 'boss' ? 2.0 : (enemyType.type === 'elite' ? 1.5 : 1)),
            resourceMultiplier: (selectedEnemyType?.resourceMultiplier || 1) * (enemyType.type === 'boss' ? 2.0 : (enemyType.type === 'elite' ? 1.5 : 1)),
            position: { x: 0, z: 0, y: 0 },
            isFlying: false,
            id: selectedEnemyType?.id || enemyType.name,
            baseName: baseName
        };

        return enemyData;
    }

    /**
     * 获取敌人基础属性
     */
    getEnemyBaseStats(enemyName) {
        // 基于玩家等级的基础属性
        const playerLevel = this.game.calculateTotalLevel();
        const baseHp = 100 + playerLevel * 50;
        const baseAttack = 10 + playerLevel * 8;
        const baseDefense = 5 + playerLevel * 6;
        const baseSpeed = 10 + Math.random() * 5;

        return {
            hp: baseHp,
            attack: baseAttack,
            defense: baseDefense,
            speed: baseSpeed
        };
    }

    /**
     * 备份玩家状态
     */
    backupPlayerState() {
        const player = this.game.persistentState.player;
        return {
            hp: player.hp,
            maxHp: player.maxHp,
            mp: player.mp,
            maxMp: player.maxMp,
            buffs: JSON.parse(JSON.stringify(player.buffs || []))
        };
    }

    /**
     * 恢复玩家状态
     */
    restorePlayerState() {
        if (!this.playerStateBackup) return;

        const player = this.game.persistentState.player;
        player.hp = this.playerStateBackup.hp;
        player.maxHp = this.playerStateBackup.maxHp;
        player.mp = this.playerStateBackup.mp;
        player.maxMp = this.playerStateBackup.maxMp;
        player.buffs = JSON.parse(JSON.stringify(this.playerStateBackup.buffs));

        this.playerStateBackup = null;
    }

    /**
     * 进入副本
     */
    enterDungeon(dungeonId, difficulty) {
        // 检查等级
        if (!this.checkLevelRequirement(dungeonId, difficulty)) {
            return;
        }

        // 检查次数
        if (!this.hasRemainingAttempts(dungeonId, difficulty)) {
            this.game.showNotification('今日挑战次数已用完', 'error');
            return;
        }

        // 记返回点：进副本前的地图 + 玩家位置 + 场景怪。退出 / 通关走 closeBattleModal → restoreMapScene，
        // 恢复的就是这里存的（站在秘境门口）；不存的话恢复的是上次野外遇怪的旧 mapState（山峰的怪刷进宗门、
        // 人站到别处）或者干脆走 generateMiniMap 回村口（2026-12-19 玩家 report）
        if (typeof this.game.saveMapState === 'function') this.game.saveMapState();

        // 备份玩家状态
        this.playerStateBackup = this.backupPlayerState();

        // 生成敌人队列
        this.enemyQueue = this.generateEnemyQueue(dungeonId, difficulty);
        this.currentEnemyIndex = 0;
        this.currentDungeon = dungeonId;
        this.currentDifficulty = difficulty;

        // 播放副本背景音乐
        this.playDungeonMusic(dungeonId);

        // 开始战斗第1个敌人（复用battle3d场景）
        this.startNextBattle();
    }

    /**
     * 开始下一场战斗
     */
    startNextBattle() {
        if (this.currentEnemyIndex >= this.enemyQueue.length) {
            console.error('敌人索引越界');
            return;
        }

        const enemy = this.enemyQueue[this.currentEnemyIndex];
        const dungeon = this.getDungeonConfig(this.currentDungeon);

        // 设置游戏状态中的敌人（复用现有战斗系统）
        this.game.transientState.enemy = enemy;

        // 激活出战宠物（2026-12-24 玩家 report「秘境战斗里宠物不出战」：资源副本单挑此前从不激活——
        // 冷启动登录清了 transientState.pets → 整场无宠物；野外打完一场再进 → 继承残血/死亡宠物。
        // activatePetForBattle 用 buildBattlePet 重建满血宠物并调 createPetModel，每场重新激活 = 每场满血复活）
        if (this.game.petSystem) {
            this.game.petSystem.activatePetForBattle();
        }

        // 显示战斗界面（2D Q 版场景挂在 battleScene；背景由 battle2d._b2dLoadBg 按敌人所在地图段取，
        // 3D 时代按副本类型选 BATTLE_SCENES 的那段已随 models.js 删除）
        document.getElementById('game-area-container').classList.add('hidden');
        document.getElementById('battle-modal').classList.remove('hidden');

        // 显示退出副本按钮
        const exitBtn = document.getElementById('exit-dungeon-btn');
        if (exitBtn) {
            exitBtn.classList.remove('hidden');
        }

        // 调用战斗场景系统创建场景
        // "已有可复用的战斗场景" = 战斗壳 this.game.battleScene 已建好（battle2d.js）。
        // 拆分 battle3D 之后不再需要用 _qmap 排除地图壳：地图壳在 this.game.mapScene，和这里是两个属性。
        // 地图壳没有可复用的东西：createBattleScene 会先卸掉它再建战斗场景。
        if (this.game.battleScene && this.game.battleScene.isSceneReady) {
            // 场景已存在，只替换敌人（复用场景，100ms）
            this.game.replaceEnemyInBattle(enemy);
        } else {
            // 首次创建场景（2000ms）
            this.game.createBattleScene(enemy);
        }

        // 进度写在顶部进度贴（常驻）+ 战斗日志；不再弹「第 N/M 个敌人」模态框——打着打着要点确定，出戏（2026-12-19 玩家 report）
        this.showDungeonProgress();
        this.game.addBattleLog(`第 ${this.currentEnemyIndex + 1}/${this.enemyQueue.length} 个敌人`);
    }

    /**
     * 顶部进度贴 #dungeon-progress（副本里常驻）：「副本名 · 第 N / M 个」或「副本名 · 第 N / M 轮」。
     * 元素不在（老页面 / 单测空 DOM）时静默。
     */
    showDungeonProgress() {
        const el = document.getElementById('dungeon-progress');
        if (!el) return;
        const cfg = this.getDungeonConfig(this.currentDungeon);
        const name = cfg && cfg.name ? cfg.name : '副本';
        const text = this.totalWaves > 0
            ? `${name} · 第 ${this.currentWave} / ${this.totalWaves} 轮`
            : `${name} · 第 ${this.currentEnemyIndex + 1} / ${this.enemyQueue.length} 个`;
        // 文字写进 <span>（保留前面的 FA 图标）；没有 span（简化的假 DOM）时退回写整个元素
        const span = el.querySelector ? el.querySelector('#dungeon-progress-text') : null;
        if (span) span.textContent = text; else el.textContent = text;
        el.classList.remove('hidden');
    }

    /** 收起进度贴（退出 / 通关时和退出按钮一起） */
    hideDungeonProgress() {
        const el = document.getElementById('dungeon-progress');
        if (el) el.classList.add('hidden');
    }

    /**
     * 战斗胜利 - 进入下一个敌人或通关
     */
    onBattleVictory() {
        // ✅ 发出战斗胜利事件（用于图鉴系统记录敌人）
        const enemy = this.enemyQueue[this.currentEnemyIndex];
        if (enemy && typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('battle:victory', {
                enemy: enemy,
                isBoss: enemy.isBoss || false,
                isElite: enemy.isElite || false,
                dungeonId: this.currentDungeon,
                difficulty: this.currentDifficulty,
                timestamp: Date.now()
            });
        }

        this.currentEnemyIndex++;

        // 检查是否通关
        if (this.currentEnemyIndex >= this.enemyQueue.length) {
            // 通关副本
            this.completeDungeon();
        } else {
            // 进入下一个敌人（延迟1.5秒，让玩家看到胜利动画）
            setTimeout(() => {
                this.startNextBattle();
            }, 1500);
        }
    }

    /**
     * 战斗失败 - 强制退出
     */
    onBattleDefeat() {
        // 消耗次数
        this.consumeAttempt(this.currentDungeon, this.currentDifficulty);

        // 停止音乐
        this.stopAllDungeonMusic();

        // 清理并退出
        this.exitDungeon('战斗失败', false);
    }

    /**
     * 玩家主动退出
     */
    exitDungeonManually() {
        // Q 版确认框（替代原生 confirm）：确认后才消耗次数并退出
        const ask = this.game?.showConfirmModal
            ? this.game.showConfirmModal('退出副本', '确定要退出副本吗？退出将消耗1次挑战次数且无法获得奖励。', { danger: true, confirmText: '退出' })
            : Promise.resolve(true);   // 无宿主 UI（单测 / 无 game）时直接退出
        return ask.then((ok) => {
            if (!ok) return false;
            // 消耗次数
            this.consumeAttempt(this.currentDungeon, this.currentDifficulty);

            // 停止音乐
            this.stopAllDungeonMusic();

            // 清理并退出
            this.exitDungeon('主动退出', true);
            return true;
        });
    }

    /**
     * 退出副本（内部清理逻辑）
     */
    exitDungeon(reason, restoreState) {
        // 恢复玩家状态（仅在失败/退出时恢复）
        if (restoreState) {
            this.restorePlayerState();
        }

        // ✅ 关闭战斗模态框（会清理战斗场景、清理战斗状态、停止战斗音乐）
        this.game.closeBattleModal();

        // ✅ 清理副本敌人数据
        this.game.transientState.enemy = null;

        // 隐藏退出副本按钮
        const exitBtn = document.getElementById('exit-dungeon-btn');
        if (exitBtn) {
            exitBtn.classList.add('hidden');
        }
        this.hideDungeonProgress();

        // 重置副本状态
        this.currentDungeon = null;
        this.currentDifficulty = null;
        this.enemyQueue = [];
        this.currentEnemyIndex = 0;

        // 显示提示
        this.game.showNotification(`副本挑战失败：${reason}`, 'warning');

        // 返回副本列表
        this.game.showDungeonList();
    }

    /**
     * 通关副本
     */
    completeDungeon() {
        // 停止音乐
        this.stopAllDungeonMusic();

        // 消耗次数
        this.consumeAttempt(this.currentDungeon, this.currentDifficulty);

        // 计算奖励（含境界加成）
        const reward = this.calculateReward(this.currentDungeon, this.currentDifficulty);

        // 发放奖励
        this.giveReward(reward);

        // 检查首次通关奖励
        this.checkFirstClearBonus(this.currentDungeon, this.currentDifficulty);

        // 标记为已通关
        this.markDungeonCleared(this.currentDungeon, this.currentDifficulty);

        // ✅ 发出副本完成事件（供主线任务和每日任务监听）
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('dungeon:complete', {
                dungeonId: this.currentDungeon,
                difficulty: this.currentDifficulty,
                reward: reward,
                timestamp: Date.now()
            });
        }

        // ✅ 清理副本敌人数据
        this.game.transientState.enemy = null;

        // 清理
        this.playerStateBackup = null; // 通关不恢复状态
        this.currentDungeon = null;
        this.currentDifficulty = null;
        this.enemyQueue = [];

        // ✅ 关闭战斗模态框（会清理战斗状态、停止战斗音乐）
        this.game.closeBattleModal();

        // 隐藏退出副本按钮
        const exitBtn = document.getElementById('exit-dungeon-btn');
        if (exitBtn) {
            exitBtn.classList.add('hidden');
        }
        this.hideDungeonProgress();

        // 显示通关界面
        this.game.showDungeonComplete(reward);
    }

    /**
     * 一键扫荡副本（VIP1+）- 扫荡所有剩余次数
     */
    sweepDungeon(dungeonId, difficulty) {
        // 检查是否可以扫荡
        if (!this.canSweep(dungeonId, difficulty)) {
            const vipLevel = this.game.persistentState.vip?.level || 0;
            if (vipLevel < 1) {
                this.game.showNotification('VIP1以上才能扫荡', 'error');
            } else {
                this.game.showNotification('需要先通关一次才能扫荡', 'error');
            }
            return;
        }

        // 计算剩余次数
        const vipLevel = this.game.persistentState.vip?.level || 0;
        const maxAttempts = this.getMaxAttempts(vipLevel);
        const currentAttempts = this.getCurrentAttempts(dungeonId, difficulty);
        const remainingAttempts = maxAttempts - currentAttempts;

        if (remainingAttempts <= 0) {
            this.game.showNotification('今日挑战次数已用完', 'error');
            return;
        }

        // 计算单次奖励
        const singleReward = this.calculateReward(dungeonId, difficulty);

        // 累计总奖励
        const totalReward = {
            spirit_stones: (singleReward.spirit_stones || 0) * remainingAttempts,
            herbs: (singleReward.herbs || 0) * remainingAttempts,
            iron: (singleReward.iron || 0) * remainingAttempts,
            exp: (singleReward.exp || 0) * remainingAttempts
        };

        // 批量消耗次数
        const playerData = this.game.persistentState.player.resourceDungeons;
        if (!playerData[dungeonId]) {
            this.initPlayerDungeonData(dungeonId);
        }
        const attempts = playerData[dungeonId].attempts[difficulty];
        attempts.count = maxAttempts; // 直接设为最大次数
        this.game.saveGameState();

        // 发放奖励
        this.giveReward(totalReward);

        // ✅ 发出副本完成事件（供主线任务和每日任务监听）
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('dungeon:complete', {
                dungeonId: dungeonId,
                difficulty: difficulty,
                sweepCount: remainingAttempts,
                reward: totalReward,
                timestamp: Date.now()
            });
        }

        // 显示扫荡结果
        this.game.showNotification(`一键扫荡成功！消耗${remainingAttempts}次`, 'success');
        this.game.showDungeonComplete(totalReward);
    }

    /**
     * 发放奖励
     */
    giveReward(reward) {
        const resources = this.game.persistentState.resources;

        if (reward.spirit_stones) {
            resources.spiritStones = (resources.spiritStones || 0) + reward.spirit_stones;
        }

        if (reward.herbs) {
            resources.herbs = (resources.herbs || 0) + reward.herbs;
        }

        if (reward.iron) {
            resources.iron = (resources.iron || 0) + reward.iron;
        }

        if (reward.exp) {
            this.game.persistentState.player.exp += reward.exp;
        }

        // 首通 bonus 的技能点（悟道秘境）：与 mainQuest.js 同口径
        if (reward.skillPoints) {
            this.game.persistentState.player.skillPoints = (this.game.persistentState.player.skillPoints || 0) + reward.skillPoints;
        }

        this.game.saveGameState();
        this.game.updateUI();
        this.game.checkLevelUp();
    }

    /**
     * 检查首次通关奖励
     */
    checkFirstClearBonus(dungeonId, difficulty) {
        const playerData = this.game.persistentState.player.resourceDungeons;
        if (!playerData[dungeonId]) {
            this.initPlayerDungeonData(dungeonId);
        }

        // 检查是否首次通关
        if (!playerData[dungeonId].cleared[difficulty]) {
            const config = this.getDifficultyConfig(dungeonId, difficulty);
            const bonus = config.first_clear_bonus;

            if (bonus) {
                this.giveReward(bonus);
                this.game.showNotification('首次通关奖励！', 'success');
            }
        }
    }

    /**
     * 标记副本为已通关
     */
    markDungeonCleared(dungeonId, difficulty) {
        const playerData = this.game.persistentState.player.resourceDungeons;
        if (!playerData[dungeonId]) {
            this.initPlayerDungeonData(dungeonId);
        }

        playerData[dungeonId].cleared[difficulty] = true;
        this.game.saveGameState();
    }

    /**
     * 初始化玩家副本数据
     */
    initPlayerDungeonData(dungeonId) {
        if (!this.game.persistentState.player.resourceDungeons) {
            this.game.persistentState.player.resourceDungeons = {};
        }

        const today = this.getServerDayString();

        this.game.persistentState.player.resourceDungeons[dungeonId] = {
            cleared: { easy: false, medium: false, hard: false },
            attempts: {
                easy: { count: 0, lastReset: today },
                medium: { count: 0, lastReset: today },
                hard: { count: 0, lastReset: today }
            }
        };
    }

    /**
     * 初始化所有副本数据
     */
    initAllDungeonData() {
        const dungeons = this.game.metadata.resourceDungeons;
        if (!dungeons) return;

        Object.keys(dungeons).forEach(dungeonId => {
            if (!this.game.persistentState.player.resourceDungeons[dungeonId]) {
                this.initPlayerDungeonData(dungeonId);
            }
        });
    }

    // ==================== 多敌人波次战斗系统 ====================

    /**
     * 进入多敌人波次副本（悟道秘境等）
     * 资源副本：简单2波、普通3波、困难3波
     */
    enterWaveDungeon(dungeonId, difficulty) {
        if (!this.checkLevelRequirement(dungeonId, difficulty)) {
            return;
        }
        if (!this.hasRemainingAttempts(dungeonId, difficulty)) {
            this.game.showNotification('今日挑战次数已用完', 'error');
            return;
        }

        // 记返回点（同 enterDungeon）
        if (typeof this.game.saveMapState === 'function') this.game.saveMapState();

        this.playerStateBackup = this.backupPlayerState();
        this.currentDungeon = dungeonId;
        this.currentDifficulty = difficulty;

        // 波次配置
        this.currentWave = 1;
        this.totalWaves = difficulty === 'easy' ? 2 : 3;

        // 累计奖励
        this.accumulatedRewards = { exp: 0, spiritStones: 0, iron: 0, herbs: 0, breakthroughStones: 0 };

        // 生成第一波
        this.startWave(dungeonId, difficulty);
    }

    /**
     * 开始一波战斗
     */
    startWave(dungeonId, difficulty) {
        const isLastWave = this.currentWave === this.totalWaves;
        const waveEnemies = this.generateWaveEnemies(dungeonId, difficulty, isLastWave);

        // 设置多敌人状态
        this.game.transientState.enemies = waveEnemies;
        this.game.transientState.battle.battleMode = 'multi';
        this.game.transientState.battle.selectedTargetIndex = 0;
        this.game.transientState.battle.inBattle = true;
        this.game.transientState.enemy = waveEnemies[0];

        // 激活宠物（如果有）
        if (this.game.petSystem) {
            this.game.petSystem.activatePetForBattle();
        }

        // 第一波播放音乐
        if (this.currentWave === 1) {
            this.playDungeonMusic(dungeonId);
        }

        // 创建多敌人战斗场景
        this.game.createMultiEnemyBattleScene(waveEnemies);

        // 显示退出副本按钮
        document.getElementById('battle-modal').classList.remove('hidden');
        const exitBtn = document.getElementById('exit-dungeon-btn');
        if (exitBtn) exitBtn.classList.remove('hidden');

        // 显示多敌人UI面板
        if (this.game.uiManager) {
            this.game.uiManager.updateMultiEnemyPanel();
        }

        // 进度写在顶部进度贴（常驻）+ 战斗日志；不再弹模态框（同 startNextBattle）
        this.showDungeonProgress();
        this.game.addBattleLog(`第 ${this.currentWave}/${this.totalWaves} 轮 — ${waveEnemies.length} 个敌人！`);
    }

    /**
     * 生成波次敌人（2-4个同时出现）
     * @param {string} dungeonId
     * @param {string} difficulty
     * @param {boolean} isLastWave - 是否最后一波（最后一波出Boss/精英）
     */
    generateWaveEnemies(dungeonId, difficulty, isLastWave) {
        const count = difficulty === 'easy' ? 2 : difficulty === 'medium' ? 3 : 4;
        const playerLevel = this.game.calculateTotalLevel();
        const dungeon = this.getDungeonConfig(dungeonId);

        const enemies = [];

        for (let i = 0; i < count; i++) {
            let enemyType;

            // 最后一波的最后一个是Boss（困难模式）
            if (isLastWave && difficulty === 'hard' && i === count - 1) {
                enemyType = {
                    type: 'boss',
                    name: dungeon.boss_type,
                    level: playerLevel + 2,
                    scale: 3.0
                };
            }
            // 精英位（与 generateEnemyQueue 同规则，2026-12-24）：medium 无 BOSS → 精英末位压轴；
            // hard 保持精英倒数第二、BOSS 末位。从 enemy_types 整池随机（同 generateEnemyQueue）
            else if ((isLastWave && difficulty === 'medium' && i === count - 1) || (isLastWave && difficulty === 'hard' && i === count - 2)) {
                enemyType = {
                    type: 'elite',
                    name: '精英' + dungeon.enemy_types[Math.floor(Math.random() * dungeon.enemy_types.length)],
                    level: difficulty === 'hard' ? playerLevel + 2 : playerLevel,
                    scale: 2.0
                };
            }
            // 普通怪
            else {
                const randomType = dungeon.enemy_types[Math.floor(Math.random() * dungeon.enemy_types.length)];
                const levelMod = difficulty === 'easy' ? -2 : difficulty === 'hard' ? 2 : 0;
                enemyType = {
                    type: 'normal',
                    name: randomType,
                    level: playerLevel + levelMod,
                    scale: 1.0
                };
            }

            const enemy = this.generateDungeonEnemy(enemyType, difficulty, dungeon.enemy_types);

            // 为Boss/精英分配技能
            if (enemy.isBoss && this.game.metadata.bossSkills) {
                const pool = [...this.game.metadata.bossSkills];
                enemy.skills = this.shuffleArray(pool).slice(0, 2);
                enemy.energy = 100;
                enemy.maxEnergy = 100;
            } else if (enemy.isElite && this.game.metadata.eliteSkills) {
                const pool = [...this.game.metadata.eliteSkills];
                enemy.skills = [this.shuffleArray(pool)[0]];
                enemy.energy = 50;
                enemy.maxEnergy = 50;
            }

            enemies.push(enemy);
        }

        return enemies;
    }

    /**
     * Fisher-Yates洗牌
     */
    shuffleArray(arr) {
        const a = [...arr];
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    /**
     * 波次战斗胜利处理
     */
    onWaveBattleVictory() {
        // 图鉴记录本波所有击败的敌人
        if (typeof eventManager !== 'undefined' && eventManager) {
            for (const enemy of this.game.transientState.enemies) {
                if (enemy.hp <= 0) {
                    eventManager.emit('battle:victory', {
                        enemy: enemy,
                        isBoss: enemy.isBoss || false,
                        isElite: enemy.isElite || false,
                        dungeonId: this.currentDungeon,
                        timestamp: Date.now()
                    });
                }
            }
        }

        // 收集本波奖励
        const waveRewards = { exp: 0, spiritStones: 0, iron: 0, herbs: 0, breakthroughStones: 0 };
        for (let i = 0; i < this.game.transientState.enemies.length; i++) {
            const context = { ...this.game.combatContextBuilder.build(this.game), enemy: this.game.transientState.enemies[i] };
            const result = this.game.combatEngine.calculateEnemyDefeat(context);
            if (result.data) {
                waveRewards.exp += result.data.expGained || 0;
                waveRewards.spiritStones += result.data.spiritStonesGained || 0;
                waveRewards.iron += result.data.ironGained || 0;
                waveRewards.herbs += result.data.herbsGained || 0;
                waveRewards.breakthroughStones += result.data.breakthroughStonesGained || 0;
            }
        }

        // 累计奖励
        this.accumulatedRewards.exp += waveRewards.exp;
        this.accumulatedRewards.spiritStones += waveRewards.spiritStones;
        this.accumulatedRewards.iron += waveRewards.iron;
        this.accumulatedRewards.herbs += waveRewards.herbs;
        this.accumulatedRewards.breakthroughStones += waveRewards.breakthroughStones;

        // 应用本波奖励
        if (this.game.persistentState.player.exp !== undefined) {
            this.game.persistentState.player.exp += waveRewards.exp;
        }
        // 宠物获得经验（玩家经验的50%）
        if (this.game.petSystem && waveRewards.exp > 0) {
            this.game.petSystem.grantExpToActivePet(Math.floor(waveRewards.exp * 0.5));
        }
        if (this.game.persistentState.resources) {
            this.game.persistentState.resources.spiritStones = (this.game.persistentState.resources.spiritStones || 0) + waveRewards.spiritStones;
            this.game.persistentState.resources.iron = (this.game.persistentState.resources.iron || 0) + waveRewards.iron;
            this.game.persistentState.resources.herbs = (this.game.persistentState.resources.herbs || 0) + waveRewards.herbs;
            if (waveRewards.breakthroughStones > 0) {
                this.game.persistentState.resources.breakthroughStones = (this.game.persistentState.resources.breakthroughStones || 0) + waveRewards.breakthroughStones;
                this.game.addBattleLog(`获得了${waveRewards.breakthroughStones}个突破石！`);
            }
        }

        // 波间恢复玩家HP（20%）
        const playerStats = this.game.getActualStats();
        const healAmount = Math.floor(playerStats.maxHp * 0.2);
        this.game.persistentState.player.hp = Math.min(playerStats.maxHp, this.game.persistentState.player.hp + healAmount);

        // 检查是否还有下一波
        if (this.currentWave < this.totalWaves) {
            this.currentWave++;
            this.game.addBattleLog(`第 ${this.currentWave - 1} 波清除！准备第 ${this.currentWave} 波...`);

            // 清理当前战斗场景（短暂延迟后开始下一波）
            setTimeout(() => {
                this.game.transientState.enemies = [];
                this.game.transientState.battle.inBattle = false;
                this.startWave(this.currentDungeon, this.currentDifficulty);
            }, 1000);
            return;
        }

        // 所有波次完成 — 通关
        this.completeWaveDungeon();
    }

    /**
     * 多波次副本通关（悟道秘境）：与 completeDungeon 对齐——首通奖励 + cleared 标记 + 事件。
     * 2026-12-24 玩家 report：波次通关漏掉 markDungeonCleared → cleared 永远 false →
     * 副本面板「扫荡」按钮（canSweep 要求通关过一次）永远不出现，首通技能点也发不出。
     */
    completeWaveDungeon() {
        // 停止音乐
        this.stopAllDungeonMusic();

        // 消耗次数
        this.consumeAttempt(this.currentDungeon, this.currentDifficulty);

        // 检查首次通关奖励 + 标记为已通关（扫荡按钮的解锁条件）
        this.checkFirstClearBonus(this.currentDungeon, this.currentDifficulty);
        this.markDungeonCleared(this.currentDungeon, this.currentDifficulty);

        // ✅ 发出副本完成事件（供主线任务和每日任务监听）
        if (typeof window !== 'undefined' && window.eventManager) {
            window.eventManager.emit('dungeon:complete', {
                dungeonId: this.currentDungeon,
                difficulty: this.currentDifficulty,
                reward: this.accumulatedRewards,
                timestamp: Date.now()
            });
        }

        // 检查升级
        if (typeof this.game.checkLevelUp === 'function') {
            this.game.checkLevelUp();
        }

        const r = this.accumulatedRewards;
        const stonesText = r.breakthroughStones > 0 ? ` 突破石:${r.breakthroughStones}` : '';
        this.game.showNotification(
            `副本通关！共 ${this.totalWaves} 轮 — 经验:${r.exp} 灵石:${r.spiritStones}${stonesText}`,
            'success'
        );

        // 清理战斗状态
        this.game.transientState.enemies = [];
        this.game.transientState.battle.battleMode = 'single';
        this.game.transientState.battle.inBattle = false;

        // 退出副本
        this.exitDungeonSuccess();
    }

    /**
     * 通关退出副本（显示成功消息）
     */
    exitDungeonSuccess() {
        // 恢复玩家状态不回滚（已获得奖励）
        this.game.closeBattleModal();

        this.game.transientState.enemy = null;

        const exitBtn = document.getElementById('exit-dungeon-btn');
        if (exitBtn) exitBtn.classList.add('hidden');
        this.hideDungeonProgress();

        this.currentDungeon = null;
        this.currentDifficulty = null;
        this.currentWave = 0;
        this.totalWaves = 0;
        this.accumulatedRewards = null;

        this.game.showDungeonList();
    }
}
