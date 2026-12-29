/**
 * SaveMigration - 旧存档结构迁移（纯函数）
 *
 * 背包历史上出现过两种形状：
 *   A. 数组：[item, item, ...]
 *   B. 对象：{ items: [...], consumables: {...}, waypoints: [...] }
 *
 * 统一为：
 *   player.inventory   = 物品数组
 *   player.consumables = 消耗品计数对象（合成石/重铸石等）
 *   player.waypoints   = 已解锁传送点数组
 *
 * 迁移幂等：可安全在每次加载时执行，不会丢物品。
 *
 * 其它迁移（都是幂等、每次加载执行）：
 *   migrateEnemyNames  怪物改名后的图鉴 / 剧情 key
 *   ensureMapState     当前地图下标（含 2026-12-19 宗门插入后的一次性 +1，靠 mapIndexVersion 标记只做一次）
 *                       + mapZone / 章节化字段兜底
 *   sanitizeCollection / pruneTransientKeys
 *   migrateEquipmentFields 装备补 realm / itemLevel（2026-12-20 平衡重构 §3.3），stats 只升不降
 *   migrateRefineToSlots 精炼绑槽位（2026-12-23）：身上装备的 refineLevel 一次性搬入 player.refineLevels[slot]
 */
class SaveMigration {
    static STARTING_WAYPOINT = 'xianxia-mountain';
    /** 宗门（mapBackgrounds[0]）：玩家的家，永远有传送点 */
    static SECT_WAYPOINT = 'sect';

    /**
     * @param {Object} player - persistentState.player
     * @returns {Object} 同一个 player 对象（就地修改）
     */
    static normalizePlayerInventory(player) {
        if (!player || typeof player !== 'object') return player;

        const raw = player.inventory;
        let items;
        let consumables;
        let waypoints;

        if (Array.isArray(raw)) {
            items = raw;
            consumables = SaveMigration._asObject(player.consumables);
            waypoints = Array.isArray(player.waypoints) ? player.waypoints : [];
        } else if (raw && typeof raw === 'object') {
            items = Array.isArray(raw.items) ? raw.items : [];
            consumables = SaveMigration._asObject(raw.consumables);
            waypoints = Array.isArray(raw.waypoints) ? raw.waypoints : [];
        } else {
            items = [];
            consumables = SaveMigration._asObject(player.consumables);
            waypoints = Array.isArray(player.waypoints) ? player.waypoints : [];
        }

        player.inventory = items;
        player.consumables = consumables;
        player.waypoints = waypoints;

        // 宗门排最前（家的位置），山峰兜底——两者幂等补齐
        if (!waypoints.includes(SaveMigration.SECT_WAYPOINT)) {
            waypoints.unshift(SaveMigration.SECT_WAYPOINT);
        }
        if (!waypoints.includes(SaveMigration.STARTING_WAYPOINT)) {
            waypoints.push(SaveMigration.STARTING_WAYPOINT);
        }

        return player;
    }

    static _asObject(value) {
        return (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};
    }

    /**
     * 精炼绑槽位迁移（2026-12-23）：老存档的精炼等级存在装备上（item.refineLevel），新结构存 player.refineLevels[slot]。
     * 只搬「身上装备」的等级（背包里的旧装备曾经被精炼过也认——但按 v2.1 逻辑精炼只发生在身上装备，背包件必为 0）。
     * 幂等：refineLevels 已存在 → 只把缺失槽位按旧字段补齐；装备上的旧字段保留不清（避免中途回滚存档丢数据）。
     * @param {Object} player persistentState.player（就地修改）
     * @returns {Object} 同一个 player
     */
    /**
     * 人物形象切换字段迁移（2026-12-29 形象自由切换）：老存档没有 player.appearance——
     * 补默认 { tier: null }（自动跟随境界）。已有合法结构不动；tier 存了非法值（存档被手改/
     * 版本回退）也先保留，运行时 effectiveHeroTier 会越权回退自动，这里不做重复校验。
     * @param {Object} player persistentState.player
     * @returns {Object} 同一个 player
     */
    static ensureAppearance(player) {
        if (!player || typeof player !== 'object') return player;
        if (!player.appearance || typeof player.appearance !== 'object') player.appearance = { tier: null };
        return player;
    }

    static migrateRefineToSlots(player) {        if (!player || typeof player !== 'object') return player;
        const eq = SaveMigration._asObject(player.equipment);
        if (!player.refineLevels || typeof player.refineLevels !== 'object') player.refineLevels = {};
        for (const slot of Object.keys(eq)) {
            const item = eq[slot];
            const lv = Math.max(0, Math.floor(Number(item?.refineLevel) || 0));
            if (lv > 0 && Number(player.refineLevels[slot] ?? 0) < lv) {
                player.refineLevels[slot] = lv;
            }
        }
        return player;
    }

    /**
     * 装备字段迁移（2026-12-20 平衡重构 §3.3）：老存档的装备没有 realm / itemLevel，stats 是旧公式 `base × level(1~6) × rarity` 的值。
     *
     * 对每个装备条目（inventory + equipment 槽位）：
     *   - realm 缺失 → level − 1（钳 0~5）
     *   - itemLevel 缺失 → 旧公式等价的 T：找 T 使 growth(T) ≈ level（单调 → 二分），钳到 [1, totalLevel]
     *     （玩家总等级不够时取 totalLevel：不给 T5 的玩家一件 T211 数值的装备）
     *   - stats 按新公式重算：保留已选属性名 / 百分比属性 / refineLevel；攻防血取 max(旧, 新) —— **只升不降**
     *     （旧存档可能被 GM 或旧 bug 给了超大数值，迁移不能削）
     *   - 已有 itemLevel 的条目完全不动 → 幂等
     *
     * 依赖通过 metadata / EnemyScaling 参数传入（本模块是纯函数、不认识 EquipmentSystem）。
     * @param {Object} player        persistentState.player
     * @param {number} totalLevel    玩家当前总等级（钳 itemLevel 上限）
     * @param {Object} metadata      { realmConfig, equipmentRarities, equipmentTemplates }
     * @param {Object} [EnemyScaling]  window.EnemyScaling（没有 → 不重算 stats，只补 realm / itemLevel=1）
     * @returns {Object} 同一个 player（就地修改）
     */
    static migrateEquipmentFields(player, totalLevel, metadata, EnemyScaling) {
        if (!player || typeof player !== 'object') return player;
        const md = metadata || {};
        const realmConfig = Array.isArray(md.realmConfig) ? md.realmConfig : [];
        const cap = Math.max(1, Math.floor(Number(totalLevel)) || 1);
        const ES = EnemyScaling || (typeof window !== 'undefined' ? window.EnemyScaling : undefined);
        const growth = (t, stat) => (ES ? ES.equipmentGrowth(t, stat, realmConfig) : 1);
        const SCALED = ['attack', 'defense', 'hp'];

        const items = [];
        if (Array.isArray(player.inventory)) items.push(...player.inventory);
        const eq = player.equipment;
        if (eq && typeof eq === 'object') for (const slot of Object.keys(eq)) if (eq[slot]) items.push(eq[slot]);

        for (const item of items) {
            if (!item || typeof item !== 'object' || item.type === 'consumable') continue;
            if (Number.isInteger(item.realm) && item.realm >= 0 && item.realm < realmConfig.length) {
                // 已迁移
            } else {
                const lv = Math.floor(Number(item.level));
                item.realm = (Number.isFinite(lv) && lv >= 1) ? Math.min(Math.max(0, lv - 1), Math.max(0, realmConfig.length - 1)) : 0;
            }
            if (Number.isFinite(Number(item.itemLevel)) && Number(item.itemLevel) >= 1) continue;   // 已有 itemLevel：不动（幂等）

            // 旧公式等价 T：growth(T) ≈ level。按攻维度二分（三维的 T 几乎重合，取攻的）
            item.itemLevel = SaveMigration._equivalentItemLevel(item, cap, growth);
            const fresh = SaveMigration._recalcItemStats(item, md, growth);
            if (fresh && item.stats && typeof item.stats === 'object') {
                for (const k of Object.keys(item.stats)) {
                    if (SCALED.includes(k) && Number.isFinite(fresh[k]) && Number.isFinite(item.stats[k])) {
                        item.stats[k] = Math.max(item.stats[k], fresh[k]);
                    }
                }
            }
        }
        return player;
    }

    /**
     * 找 T ∈ [1, cap] 使 growth(T, 'attack') 最接近 item.level（旧公式的缩放因子）。growth 单调递增 → 二分。
     * level 非法 / 无 ES → 1。
     */
    static _equivalentItemLevel(item, cap, growth) {
        const lv = Math.floor(Number(item.level));
        if (!(lv >= 1) || cap <= 1) return Math.min(1, cap);
        let lo = 1, hi = cap;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (growth(mid, 'attack') < lv) lo = mid + 1; else hi = mid;
        }
        // lo 是第一个 growth ≥ level 的 T；比较它和它前一个谁更接近
        if (lo > 1 && Math.abs(growth(lo - 1, 'attack') - lv) < Math.abs(growth(lo, 'attack') - lv)) return lo - 1;
        return lo;
    }

    /**
     * 按 item 已选的属性名重算 stats（新公式）：攻防血 floor(base × mult × growth(itemLevel))；其它整数属性 base × mult；
     * 百分比属性原值不动（它们从来不是 × level 的）。找不到模板 / 品质 → null（不重算）。
     */
    static _recalcItemStats(item, md, growth) {
        const tpl = (md.equipmentTemplates || []).find(t => t.type === item.type);
        if (!tpl || !tpl.baseStats || !item.stats) return null;
        const rar = (md.equipmentRarities || []).find(r => r.name === item.rarity);
        const mult = rar ? rar.multiplier : 1;
        const out = {};
        for (const k of Object.keys(item.stats)) {
            const base = tpl.baseStats[k];
            if (!(base > 0)) continue;
            if (['attack', 'defense', 'hp'].includes(k)) out[k] = Math.max(1, Math.floor(base * mult * growth(item.itemLevel, k)));
            // 其它（百分比 / speed / luck / maxEnergy）保持原值：旧公式对它们已经是 base × mult（T1 口径）或 pct 公式
        }
        return out;
    }

    /**
     * 怪物改名表（旧名 → 新名）。图鉴 key 用名字（baseName / BOSS名 / 名_elite），剧情 key 含 BOSS 名，
     * 改名后老存档里的旧 key 要映射到新 key，否则图鉴格子变未解锁、剧情重播。
     * 只增不改：以后再改名往这里加一行即可。
     */
    static ENEMY_RENAMES = {
        '暗影蝙蝠': '影魔仔',
        '地下蠕虫': '钻地怪',
        '凤凰': '彩羽凰',
        '湖龙王': '碧湖龙王',
        '峡谷之风': '风灵'
    };

    /**
     * 把图鉴 key / 剧情 key 里的旧怪名换成新怪名（幂等）
     * @param {string} key
     * @returns {string}
     */
    static migrateEnemyKey(key) {
        if (typeof key !== 'string') return key;
        for (const [oldName, newName] of Object.entries(SaveMigration.ENEMY_RENAMES)) {
            // 完整匹配（可能是裸名、BOSS前缀、_elite 后缀、剧情 key 的 r4_boss_xxx 前缀）
            if (key === oldName || key === 'BOSS' + oldName || key === oldName + '_elite' || key.endsWith('_boss_' + oldName)) {
                return key.replace(oldName, newName);
            }
        }
        return key;
    }

    /**
     * 迁移存档里的图鉴与剧情进度（就地修改）
     *   collection.enemies       图鉴 key 数组
     *   mainStory.viewedScenes   已看剧情场景 id 数组（含 r4_boss_xxx）
     *   mainStory.currentScene   正在播放的剧情 id
     * @param {Object} persistentState
     * @returns {Object} 同一个 persistentState
     */
    static migrateEnemyNames(persistentState) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;

        const enemies = persistentState.collection && persistentState.collection.enemies;
        if (Array.isArray(enemies)) {
            persistentState.collection.enemies = [...new Set(enemies.map(SaveMigration.migrateEnemyKey))];
        }

        const ms = persistentState.mainStory;
        if (ms && typeof ms === 'object') {
            if (Array.isArray(ms.viewedScenes)) {
                ms.viewedScenes = [...new Set(ms.viewedScenes.map(SaveMigration.migrateEnemyKey))];
            }
            if (typeof ms.currentScene === 'string') ms.currentScene = SaveMigration.migrateEnemyKey(ms.currentScene);
        }

        return persistentState;
    }

    /**
     * 保证存档里有合法的 currentBackgroundIndex（就地修改，幂等）。
     * 老账号的存档可能没有这个字段；地图列表调整后旧索引也可能越界。
     * 卷轴地图（qmap）按这个索引取地图类型来加载背景 / 怪物，缺了会在 initMapScene 崩溃。
     * 顺带校验 mapZone（重新登录落在哪一段：0 左 / 1 中 / 2 右）：非法值直接删字段（= 村口），老存档没有这个字段也不补。
     * 章节化字段（2026-12-19）：mapChapter（{ [mapType]: 章 }）/ clearedChapters（{ [mapType]: [] }）缺 / 非法 → 空对象（见方法体内注释）。
     *
     * 下标方案 v2（2026-12-19 宗门上线）：宗门插到 mapBackgrounds[0]，原来 0 = 山峰的旧档整体 +1。
     * 用 mapIndexVersion 标记保证只做一次：没有标记 = 旧方案 → 合法下标 +1（越界钳到最后一张）→ 打标记 2；
     * 新号 initializeNewPlayer 直接带标记。缺下标的老档不 +1（没有「原意」可言），照旧兜 0 = 宗门。
     * @param {Object} persistentState
     * @param {Array} [mapBackgrounds] metadata.mapBackgrounds；缺省时只校验是非负整数
     * @returns {Object} 同一个 persistentState
     */
    static MAP_INDEX_VERSION = 2;

    static ensureMapState(persistentState, mapBackgrounds) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;

        // 旧下标方案 → v2（只做一次）。只有「旧方案下合法」的下标才 +1（越界的没有「原意」可言，下面照旧回退 0）；
        // +1 后越界（老档停在最后一张图）钳到最后一张，不是回退 0
        if (persistentState.mapIndexVersion !== SaveMigration.MAP_INDEX_VERSION) {
            const old = persistentState.currentBackgroundIndex;
            const oldValid = Number.isInteger(old) && old >= 0 && (!Array.isArray(mapBackgrounds) || mapBackgrounds.length === 0 || old < mapBackgrounds.length);
            if (oldValid) {
                persistentState.currentBackgroundIndex = Array.isArray(mapBackgrounds) && mapBackgrounds.length
                    ? Math.min(old + 1, mapBackgrounds.length - 1) : old + 1;
                console.info('[SaveMigration] currentBackgroundIndex 旧下标方案 → v2：', old, '→', persistentState.currentBackgroundIndex);
            }
            persistentState.mapIndexVersion = SaveMigration.MAP_INDEX_VERSION;
        }

        const idx = persistentState.currentBackgroundIndex;
        const isNonNegInt = Number.isInteger(idx) && idx >= 0;
        const inRange = isNonNegInt && (!Array.isArray(mapBackgrounds) || idx < mapBackgrounds.length);
        if (!inRange) {
            if (idx !== undefined) {
                console.warn('[SaveMigration] currentBackgroundIndex 非法，已回退到 0:', idx);
            }
            persistentState.currentBackgroundIndex = 0;
        }

        const zone = persistentState.mapZone;
        if (zone !== undefined && !(Number.isInteger(zone) && zone >= 0 && zone <= 2)) {
            console.warn('[SaveMigration] mapZone 非法，已删除（登录回村口）:', zone);
            delete persistentState.mapZone;
        }

        // 章节化（2026-12-19，mapChapter.js）：mapChapter = { [mapType]: 当前章 }（每张图各自记住走到第几章）。
        // 非对象 → {}；某图的值不是非负整数 → 删该图（= 第 1 章）。不按 metadata.mapChapters 的长度校验上界
        // （地图章数调整后老存档落在已删的章 → mapChapter.js::getCurrentChapterIndex 自己钳位）
        const rawCh = persistentState.mapChapter;
        if (!rawCh || typeof rawCh !== 'object' || Array.isArray(rawCh)) {
            if (rawCh !== undefined) console.warn('[SaveMigration] mapChapter 非法，已重置:', rawCh);
            persistentState.mapChapter = {};
        } else {
            const out = {};
            for (const [k, v] of Object.entries(rawCh)) if (Number.isInteger(v) && v >= 0) out[k] = v;
            persistentState.mapChapter = out;
        }

        // 章节首通记录 { [mapType]: number[] }：非对象 → {}；每图的值只保留非负整数（去重），不是数组 → []
        const raw = persistentState.clearedChapters;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            if (raw !== undefined) console.warn('[SaveMigration] clearedChapters 非法，已重置:', raw);
            persistentState.clearedChapters = {};
        } else {
            const out = {};
            for (const [k, v] of Object.entries(raw)) {
                out[k] = Array.isArray(v) ? [...new Set(v.filter(n => Number.isInteger(n) && n >= 0))] : [];
            }
            persistentState.clearedChapters = out;
        }

        // 2026-12-20 地标 / 迷雾（mapChapter.js）：
        //   explored = { [mapType]: number[] }  每章已探索比例 0~1（非数字 → 0；越界钳位）
        //   visitedLandmarks = { [mapType]: number[][] }  每章已到访地标下标（非负整数，去重）
        const normRatioArr = (v) => Array.isArray(v) ? v.map(n => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0) : [];
        const rawEx = persistentState.explored;
        if (!rawEx || typeof rawEx !== 'object' || Array.isArray(rawEx)) {
            if (rawEx !== undefined) console.warn('[SaveMigration] explored 非法，已重置:', rawEx);
            persistentState.explored = {};
        } else {
            const out = {};
            for (const [k, v] of Object.entries(rawEx)) out[k] = normRatioArr(v);
            persistentState.explored = out;
        }
        const rawVl = persistentState.visitedLandmarks;
        if (!rawVl || typeof rawVl !== 'object' || Array.isArray(rawVl)) {
            if (rawVl !== undefined) console.warn('[SaveMigration] visitedLandmarks 非法，已重置:', rawVl);
            persistentState.visitedLandmarks = {};
        } else {
            const out = {};
            for (const [k, v] of Object.entries(rawVl)) {
                out[k] = Array.isArray(v) ? v.map(ch => Array.isArray(ch) ? [...new Set(ch.filter(n => Number.isInteger(n) && n >= 0))] : []) : [];
            }
            persistentState.visitedLandmarks = out;
        }

        // 2026-12-20 章节门槛（mapChapter.js::onChapterBossKilled）：bossKilledChapters = { [mapType]: number[] }
        // 每章至少打死 1 只 BOSS 才能深入。老存档没有这个字段 → {}（已首通的章由 isChapterBossKilled 按 clearedChapters 视为达标）
        const rawBk = persistentState.bossKilledChapters;
        if (!rawBk || typeof rawBk !== 'object' || Array.isArray(rawBk)) {
            if (rawBk !== undefined) console.warn('[SaveMigration] bossKilledChapters 非法，已重置:', rawBk);
            persistentState.bossKilledChapters = {};
        } else {
            const out = {};
            for (const [k, v] of Object.entries(rawBk)) {
                out[k] = Array.isArray(v) ? [...new Set(v.filter(n => Number.isInteger(n) && n >= 0))] : [];
            }
            persistentState.bossKilledChapters = out;
        }

        // 2026-12-20 地图间传送阵：mapAtEnd = true 表示「落在最后一章尽头」。只对野外 + 多章图成立；
        // 存档里存着 true 但现在图是宗门 / 单章 / mapZone 不是右段 → 删（登录回村口）
        if (persistentState.mapAtEnd === true) {
            const inSect = persistentState.currentBackgroundIndex === 0;
            if (inSect || persistentState.mapZone !== 2) delete persistentState.mapAtEnd;
        } else if (persistentState.mapAtEnd !== undefined) {
            delete persistentState.mapAtEnd;
        }

        return persistentState;
    }

    /**
     * 清理图鉴里的脏条目（就地修改，幂等）。
     * 老存档的 collection.enemies 里混过 null / undefined / 重复项（早期写入路径的遗留），
     * 这些条目不对应任何格子，但会被 getEnemyProgress 直接按 length 计数 → 进度虚高。
     * 只清理"明显不是合法 key"的条目；图鉴 key 是名字，不在这里按 metadata 过滤（怪物改名走 migrateEnemyNames）。
     * @param {Object} persistentState
     * @returns {Object} 同一个 persistentState
     */
    static sanitizeCollection(persistentState) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;
        const enemies = persistentState.collection && persistentState.collection.enemies;
        if (!Array.isArray(enemies)) return persistentState;

        persistentState.collection.enemies = [...new Set(enemies.filter(k => typeof k === 'string' && k.trim() !== ''))];
        return persistentState;
    }

    /**
     * 早期版本把战斗临时状态写进了存档顶层（battle / enemy / mapEnemyMapping），
     * 后来重构到 transientState / metadata，但老存档里残留的 key 会随每次保存原样搬回去，永远清不掉。
     * 现在没有任何代码读 persistentState 上的这几个 key，直接删除（就地修改，幂等）。
     * 只删顶层：player 里的同名字段不归这里管。
     * @param {Object} persistentState
     * @returns {Object} 同一个 persistentState
     */
    static TRANSIENT_LEFTOVER_KEYS = ['battle', 'enemy', 'mapEnemyMapping'];

    static pruneTransientKeys(persistentState) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;
        for (const k of SaveMigration.TRANSIENT_LEFTOVER_KEYS) {
            if (Object.prototype.hasOwnProperty.call(persistentState, k)) delete persistentState[k];
        }
        return persistentState;
    }

    /**
     * 2026-12-20 地图重排后的主线任务兜底（就地修改，幂等）。
     * 重排把森林 / 湖泊挪到金丹、洞穴挪到元婴、仙境改成化神终局，门槛普涨。老存档里「已激活但没做完」的主线任务
     * 可能是 visit_map → 森林（旧武者后期就能开）或 kill_boss → 钻地怪（旧化神），现在玩家境界不够进不去 → 主线卡死。
     * 处理：这类任务的 questData 进度删掉（任务 id 不变，下次 getCurrentLevelQuests 会按新的可达性规则重新生成目标）。
     * 只动「未完成」的；已完成的不碰（奖励已发）。visited 图（有传送点）永远可进，和 game.getMapUnlockHint 一致。
     * 判定门槛要 metadata（mapRealmRequirements / realmConfig / mapEnemyMapping / questTemplateConfig），没有就跳过。
     * @param {Object} persistentState
     * @param {Object} [metadata]
     * @returns {Object} 同一个 persistentState
     */
    static ensureMapProgress(persistentState, metadata) {
        if (!persistentState || typeof persistentState !== 'object') return persistentState;
        const reqTable = metadata && metadata.mapRealmRequirements;
        const themes = metadata && metadata.questTemplateConfig && metadata.questTemplateConfig.realmThemes;
        const enemies = metadata && metadata.mapEnemyMapping;
        const mq = persistentState.mainQuest;
        if (!reqTable || !themes || !enemies || !mq || typeof mq.questData !== 'object' || !mq.questData) return persistentState;

        const realm = persistentState.player && persistentState.player.realm;
        if (!realm) return persistentState;
        const waypoints = Array.isArray(persistentState.player.waypoints) ? persistentState.player.waypoints : [];
        const canEnter = (mapType) => {
            if (waypoints.includes(mapType)) return true;
            const req = reqTable[mapType];
            if (!req) return true;
            return realm.currentRealm > req.realm || (realm.currentRealm === req.realm && (realm.currentStage ?? 1) >= (req.stage ?? 1));
        };
        const bossMap = (name) => {
            for (const theme of themes) {
                const m = (theme.maps || []).find(mapType => (enemies[mapType] || []).includes(name));
                if (m) return m;
            }
            return null;
        };

        // 当前等级的任务只看当前境界（questData 里可能有上一个境界的残留，那些已经不激活了）
        const theme = themes[mq.currentRealm];
        for (const [id, data] of Object.entries(mq.questData)) {
            if (!data || data.completed) continue;
            if (!/^r(\d+)_/.test(id) || Number(RegExp.$1) !== mq.currentRealm) continue;
            const objs = Array.isArray(data.objectives) ? data.objectives : [];
            const stuck = objs.some(o => {
                if (o.type === 'visit_map') return !canEnter(o.targetMap);
                if (o.type === 'kill_boss') { const m = bossMap(o.targetBoss); return m ? !canEnter(m) : false; }
                return false;
            });
            if (stuck) {
                console.warn(`[SaveMigration] 地图重排：任务 ${id} 的目标现在进不去，重置进度让其重新生成`, JSON.stringify(objs));
                delete mq.questData[id];
            }
        }
        // currentLevelQuestIndex 指向的任务可能就是被删的那个 → 回到 0（按顺序重新激活）
        const remaining = Object.keys(mq.questData).filter(id => id.startsWith(`r${mq.currentRealm}_`));
        if (!remaining.length && Number.isInteger(mq.currentLevelQuestIndex)) mq.currentLevelQuestIndex = 0;
        return persistentState;
    }
}

if (typeof window !== 'undefined') window.SaveMigration = SaveMigration;
if (typeof module !== 'undefined' && module.exports) module.exports = { SaveMigration };
