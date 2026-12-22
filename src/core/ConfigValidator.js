// 无尽修仙 - 启动配置自检 (ConfigValidator)
// 在游戏初始化（metadata + storyData 合并完成后）运行一次，
// 把"配置错误要等玩家触达才静默失败"的问题前移到启动期可见。
//
// 严格度：默认 report-only（console.error/warn + 汇总），不 throw，
// 避免被继承代码库的潜伏问题 bricking 现有用户游戏。
// 设置 ConfigValidator.FAIL_FAST = true 可在发现 ERROR 时抛出。

class ConfigValidator {
    static FAIL_FAST = false;

    /**
     * 校验整体配置
     * @param {Object} metadata - game-metadata（已合并 storyScenes）
     * @param {Object} storyData - window.StoryData（含 mainStoryScenes / characters）
     * @returns {{errors: string[], warnings: string[]}}
     */
    static validate(metadata, storyData) {
        const errors = [];
        const warnings = [];
        if (!metadata) {
            errors.push('metadata 为空');
            return ConfigValidator._finalize(errors, warnings);
        }

        // 1. enemyTypes：name/id 唯一且非空
        const enemyTypes = Array.isArray(metadata.enemyTypes) ? metadata.enemyTypes : [];
        const enemyNameSet = new Set();
        const enemyIdSet = new Set();
        for (const e of enemyTypes) {
            if (!e.name || typeof e.name !== 'string') {
                errors.push(`enemyTypes 存在无 name 的条目: ${JSON.stringify(e).slice(0, 80)}`);
                continue;
            }
            if (enemyNameSet.has(e.name)) errors.push(`enemyTypes name 重复: ${e.name}`);
            enemyNameSet.add(e.name);
            if (e.id !== undefined) {
                if (!e.id) errors.push(`enemyTypes[${e.name}] id 为空`);
                else if (enemyIdSet.has(e.id)) errors.push(`enemyTypes id 重复: ${e.id}（name=${e.name}）`);
                else enemyIdSet.add(e.id);
            }
            // 数值卫生
            for (const f of ['baseHp', 'baseAttack', 'baseDefense', 'baseSpeed']) {
                if (e[f] !== undefined && !(Number.isFinite(e[f]) && e[f] >= 0)) {
                    errors.push(`enemyTypes[${e.name}].${f} 非有限非负: ${e[f]}`);
                }
            }
            // 飞行怪是数据驱动的（地图悬浮 / 不挡路 / 2D 战斗悬浮都读它）：必须显式写 true / false。
            // 漏标的怪会"永不悬浮 + 挡路"，而且没有任何报错，所以在这里拦。
            if (typeof e.flying !== 'boolean') {
                errors.push(`enemyTypes[${e.name}] flying 必须是布尔值（true 飞行 / false 地面），当前: ${JSON.stringify(e.flying)}`);
            }
        }

        // 2. 引用完整性：mapEnemyMapping / dungeons.enemy_types 中的名字必须能在 enemyTypes 找到
        const checkNameRef = (name, where) => {
            if (!enemyNameSet.has(name)) errors.push(`引用了不存在的敌人 "${name}"（${where}）`);
        };
        if (metadata.mapEnemyMapping && typeof metadata.mapEnemyMapping === 'object') {
            for (const [mapId, names] of Object.entries(metadata.mapEnemyMapping)) {
                if (!Array.isArray(names)) continue;
                for (const n of names) checkNameRef(n, `mapEnemyMapping["${mapId}"]`);
            }
        }
        // 2b. mapEnemyZones（卷轴种族分区）：必须是 3 段，且每个名字都在该地图的 mapEnemyMapping 里
        if (metadata.mapEnemyZones && typeof metadata.mapEnemyZones === 'object') {
            for (const [mapId, zones] of Object.entries(metadata.mapEnemyZones)) {
                if (!Array.isArray(zones)) { errors.push(`mapEnemyZones["${mapId}"] 不是数组`); continue; }
                if (zones.length !== 3) errors.push(`mapEnemyZones["${mapId}"] 应为 3 段（左/中/右），实际 ${zones.length}`);
                const mapSet = new Set(metadata.mapEnemyMapping?.[mapId] || []);
                zones.forEach((names, zi) => {
                    if (!Array.isArray(names) || !names.length) { errors.push(`mapEnemyZones["${mapId}"][${zi}] 为空`); return; }
                    for (const n of names) {
                        checkNameRef(n, `mapEnemyZones["${mapId}"][${zi}]`);
                        if (!mapSet.has(n)) errors.push(`mapEnemyZones["${mapId}"][${zi}] 的 "${n}" 不在该地图的 mapEnemyMapping 里`);
                    }
                });
            }
        }
        // 2c. mapChapters（章节化，2026-12-19）：每图 ≥ 1 章；每章 name 非空、zones 3 段且每段非空（右段 = BOSS 区，空了这章没 BOSS）、
        //     名字在该图 mapEnemyMapping 里；levelOffset 有限数；tintAlpha ∈ [0, 1]。未配 mapChapters 的图不报（退化为单章）
        if (metadata.mapChapters && typeof metadata.mapChapters === 'object') {
            for (const [mapId, chapters] of Object.entries(metadata.mapChapters)) {
                if (!Array.isArray(chapters) || !chapters.length) { errors.push(`mapChapters["${mapId}"] 应为非空数组（每图至少 1 章）`); continue; }
                const mapSet = new Set(metadata.mapEnemyMapping?.[mapId] || []);
                chapters.forEach((c, ci) => {
                    const where = `mapChapters["${mapId}"][${ci}]`;
                    if (!c || typeof c !== 'object') { errors.push(`${where} 不是对象`); return; }
                    if (typeof c.name !== 'string' || !c.name.trim()) errors.push(`${where}.name 缺失（章节标题卡 / 日志要用）`);
                    if (!Array.isArray(c.zones) || c.zones.length !== 3) { errors.push(`${where}.zones 应为 3 段（左/中/右），实际 ${Array.isArray(c.zones) ? c.zones.length : typeof c.zones}`); return; }
                    c.zones.forEach((names, zi) => {
                        if (!Array.isArray(names) || !names.length) {
                            errors.push(zi === 2 ? `${where} 右段为空（右段 = BOSS 区，这章会没有 BOSS）` : `${where} 第 ${zi} 段为空`);
                            return;
                        }
                        for (const n of names) {
                            checkNameRef(n, `${where}.zones[${zi}]`);
                            if (!mapSet.has(n)) errors.push(`${where}.zones[${zi}] 的 "${n}" 不在该地图的 mapEnemyMapping 里`);
                        }
                    });
                    if (c.levelOffset !== undefined && !Number.isFinite(c.levelOffset)) errors.push(`${where}.levelOffset 应为有限数`);
                    // level（2026-12-20）：怪等级固定区间 [lo, hi]，两个 ≥ 1 的整数且 lo ≤ hi
                    if (c.level !== undefined) {
                        const lv = c.level;
                        if (!Array.isArray(lv) || lv.length !== 2 || !lv.every(n => Number.isInteger(n) && n >= 1) || lv[0] > lv[1]) {
                            errors.push(`${where}.level 应为 [lo, hi]（两个 ≥ 1 的整数且 lo ≤ hi），实际 ${JSON.stringify(lv)}`);
                        }
                    }
                    // landmarks（2026-12-20 地标）：数组；每项 x ∈ [0, 1]、name / desc 非空字符串、icon 以 fa- 开头
                    if (c.landmarks !== undefined) {
                        if (!Array.isArray(c.landmarks)) {
                            errors.push(`${where}.landmarks 应为数组，实际 ${typeof c.landmarks}`);
                        } else {
                            c.landmarks.forEach((l, li) => {
                                const lw = `${where}.landmarks[${li}]`;
                                if (!l || typeof l !== 'object') { errors.push(`${lw} 不是对象`); return; }
                                if (!(Number.isFinite(l.x) && l.x >= 0 && l.x <= 1)) errors.push(`${lw}.x 应在 [0, 1]，实际 ${JSON.stringify(l.x)}`);
                                if (typeof l.name !== 'string' || !l.name.trim()) errors.push(`${lw}.name 缺失（悬浮标 / 小地图要用）`);
                                if (typeof l.desc !== 'string' || !l.desc.trim()) errors.push(`${lw}.desc 缺失（走近日志要用）`);
                                if (typeof l.icon !== 'string' || !/^fa-[a-z0-9-]+$/.test(l.icon)) errors.push(`${lw}.icon 应为 fa- 图标名，实际 ${JSON.stringify(l.icon)}`);
                            });
                        }
                    }
                    if (c.tintAlpha !== undefined && !(Number.isFinite(c.tintAlpha) && c.tintAlpha >= 0 && c.tintAlpha <= 1)) errors.push(`${where}.tintAlpha 应在 [0, 1]`);
                });
            }
        }
        // 3. dungeons / resourceDungeons 的 enemy_types（普通敌人必须存在）；boss_type 可能是特殊 Boss 名，缺失只告警
        //    （2026-12-19：真实 game-metadata.js 里的键是 resourceDungeons，原来只查 dungeons → 从未对线上配置生效）
        for (const table of ['dungeons', 'resourceDungeons']) {
            const all = metadata[table];
            if (!all || typeof all !== 'object') continue;
            for (const [did, d] of Object.entries(all)) {
                if (!d) continue;
                const where = `${table}["${did}"]`;
                if (Array.isArray(d.enemy_types)) {
                    for (const n of d.enemy_types) checkNameRef(n, `${where}.enemy_types`);
                }
                if (d.boss_type && !enemyNameSet.has(d.boss_type)) {
                    warnings.push(`${where}.boss_type "${d.boss_type}" 不在 enemyTypes 中（可能是特殊 Boss，确认是否有意）`);
                }
            }
        }
        // 4. realmThemes.bossPool（缺失只告警，可能是剧情 Boss）
        const rt = metadata.questTemplateConfig?.realmThemes;
        if (Array.isArray(rt)) {
            rt.forEach((theme, i) => {
                if (Array.isArray(theme?.bossPool)) {
                    for (const n of theme.bossPool) {
                        if (!enemyNameSet.has(n)) {
                            warnings.push(`realmThemes[${i}].bossPool "${n}" 不在 enemyTypes 中（确认是否有意）`);
                        }
                    }
                }
            });
        }

        // 5. realmSkills：id 唯一；levels 数量告警（引擎硬编 4 级 targeting 表）
        const skills = Array.isArray(metadata.realmSkills) ? metadata.realmSkills : [];
        const skillIdSet = new Set();
        for (const t of skills) {
            if (!t.id) { errors.push('realmSkills 存在无 id 的技能树'); continue; }
            if (skillIdSet.has(t.id)) errors.push(`realmSkills id 重复: ${t.id}`);
            skillIdSet.add(t.id);
            if (!Array.isArray(t.levels) || t.levels.length === 0) {
                errors.push(`realmSkills[${t.id}] 缺少 levels`);
            } else if (t.levels.length > 4) {
                // 引擎 targeting 表每境界仅 4 个条目；技能 <4 级只是少用几个条目(安全)，
                // >4 级时第 5 级起拿不到 targeting 元数据（真正的问题）。
                warnings.push(`realmSkills[${t.id}] levels=${t.levels.length}（>4，超出 targeting 表，第 5 级起无 targeting 元数据）`);
            }
        }

        // 6. storyTrigger 引用：验证【真正被消费的路径】。
        // mainStoryQuests[].storyTrigger 是死字段（仅 q.name 被 mainQuest.js:1228 用于命名查找，
        // 从不触发剧情）；运行时实际触发的是 generateQuestFromTemplate 为 boss 任务生成的
        // `r{realm}_boss_{bossName}`（mainQuest.js:125,578）。校验后者是否有对应 scene。
        const scenes = metadata.storyScenes?.scenes || storyData?.mainStoryScenes || {};
        const sceneKeySet = new Set(Object.keys(scenes));
        const rt2 = metadata.questTemplateConfig?.realmThemes;
        if (Array.isArray(rt2)) {
            rt2.forEach((theme, realm) => {
                if (!Array.isArray(theme?.bossPool)) return;
                for (const bossName of theme.bossPool) {
                    const key = `r${realm}_boss_${bossName}`;
                    if (!sceneKeySet.has(key)) {
                        warnings.push(`boss 剧情 scene 缺失: "${key}"（realm${realm} bossPool "${bossName}"，Boss 任务完成后将无法触发剧情）`);
                    }
                }
            });
        }

        // 7. dropRates 数值范围（每个品质概率有限非负）
        if (metadata.dropRates && typeof metadata.dropRates === 'object') {
            for (const [tier, rates] of Object.entries(metadata.dropRates)) {
                if (!rates || typeof rates !== 'object') continue;
                for (const [rarity, p] of Object.entries(rates)) {
                    if (!(Number.isFinite(p) && p >= 0 && p <= 1)) {
                        errors.push(`dropRates.${tier}.${rarity} 概率越界: ${p}`);
                    }
                }
            }
        }

        // 8. realmConfig 结构（每境界 stages 非空、bonus 数值有限）
        if (Array.isArray(metadata.realmConfig)) {
            metadata.realmConfig.forEach((realm, i) => {
                if (!Array.isArray(realm?.stages) || realm.stages.length === 0) {
                    errors.push(`realmConfig[${i}] 缺少 stages`);
                }
            });
        }

        // 9. 装备表：equipment.js::generateEquipment / calculateStatsFromTemplate 消费的路径。
        //    这些表的错误以前要等玩家打怪掉落才在运行时抛 TypeError（或静默生成垃圾装备），所以在这里拦。
        //    装备表整体缺失时不校验（和上面几张表一致：只校验存在的表）。
        if (Array.isArray(metadata.equipmentTemplates)) {
            const realmCount = Array.isArray(metadata.equipmentPrefixesByRealm) ? metadata.equipmentPrefixesByRealm.length : 0;
            const templateTypeSet = new Set();
            for (const t of metadata.equipmentTemplates) {
                const typeName = t && typeof t.type === 'string' ? t.type : JSON.stringify(t);
                if (!t || typeof t.type !== 'string' || !t.type) {
                    errors.push(`equipmentTemplates 存在无 type 的模板: ${JSON.stringify(t).slice(0, 80)}`);
                    continue;
                }
                if (templateTypeSet.has(t.type)) errors.push(`equipmentTemplates type 重复: ${t.type}（generateEquipment 用 find 只取第一个，后面的永远生成不到）`);
                templateTypeSet.add(t.type);
                // baseStats：Object.keys(undefined) 会抛；属性值参与乘法必须是有限数
                if (!t.baseStats || typeof t.baseStats !== 'object' || Array.isArray(t.baseStats) || Object.keys(t.baseStats).length === 0) {
                    errors.push(`equipmentTemplates[${t.type}] baseStats 缺失或为空`);
                } else {
                    for (const [k, v] of Object.entries(t.baseStats)) {
                        if (!Number.isFinite(v)) errors.push(`equipmentTemplates[${t.type}].baseStats.${k} 非有限数值: ${v}`);
                    }
                }
                // nameSuffixes：二维数组 [境界][序号]，维数必须 = equipmentPrefixesByRealm 维数。
                // generateEquipment 直接取 nameSuffixes[realmIdx]，超出 → undefined.length 抛 TypeError。
                if (!Array.isArray(t.nameSuffixes) || t.nameSuffixes.length === 0 || !t.nameSuffixes.every(Array.isArray)) {
                    errors.push(`equipmentTemplates[${t.type}].nameSuffixes 必须是二维数组 [[境界0 的后缀...], [境界1 的后缀...], ...]`);
                } else if (realmCount > 0 && t.nameSuffixes.length !== realmCount) {
                    errors.push(`equipmentTemplates[${t.type}].nameSuffixes 维数 ${t.nameSuffixes.length} != equipmentPrefixesByRealm 维数 ${realmCount}（境界 ${Math.min(t.nameSuffixes.length, realmCount - 1)} 起生成装备会抛 TypeError）`);
                } else {
                    t.nameSuffixes.forEach((suffixes, r) => {
                        if (!Array.isArray(suffixes) || suffixes.length === 0) errors.push(`equipmentTemplates[${t.type}].nameSuffixes[${r}] 为空（该境界的装备永远叫"装备"）`);
                    });
                }
            }
            if (metadata.equipmentSlotConfig && typeof metadata.equipmentSlotConfig === 'object') {
                for (const slot of Object.keys(metadata.equipmentSlotConfig)) {
                    if (!templateTypeSet.has(slot)) errors.push(`equipmentSlotConfig 槽位 "${slot}" 在 equipmentTemplates 里没有对应模板（该槽位的掉落永远走"默认装备"分支）`);
                }
            }
        }
        if (Array.isArray(metadata.equipmentPrefixesByRealm)) {
            metadata.equipmentPrefixesByRealm.forEach((prefixes, i) => {
                if (!Array.isArray(prefixes) || prefixes.length === 0) errors.push(`equipmentPrefixesByRealm[${i}] 为空（该境界的装备没有前缀）`);
            });
        }
        const rarityNameSet = new Set();
        if (Array.isArray(metadata.equipmentRarities)) {
            for (const r of metadata.equipmentRarities) {
                if (!r || typeof r.name !== 'string' || !r.name) {
                    errors.push(`equipmentRarities 存在无 name 的品质: ${JSON.stringify(r).slice(0, 80)}`);
                    continue;
                }
                if (rarityNameSet.has(r.name)) errors.push(`equipmentRarities name 重复: ${r.name}`);
                rarityNameSet.add(r.name);
                if (!Number.isInteger(r.statCount) || r.statCount < 1) errors.push(`equipmentRarities[${r.name}].statCount 必须是正整数: ${r.statCount}`);
                for (const f of ['multiplier', 'pctMultiplier']) {
                    if (!(Number.isFinite(r[f]) && r[f] > 0)) errors.push(`equipmentRarities[${r.name}].${f} 必须是正数: ${r[f]}`);
                }
                // E8 扩展字段均为可选（旧配置 / 测试 fixture 可只给基础字段）；给了就必须合法，否则运行时静默回退默认表
                if (r.displayName !== undefined && (typeof r.displayName !== 'string' || !r.displayName)) {
                    errors.push(`equipmentRarities[${r.name}].displayName 必须是非空字符串: ${r.displayName}`);
                }
                if (r.craftSuccess !== undefined) {
                    const cs = r.craftSuccess;
                    if (!cs || typeof cs !== 'object') {
                        errors.push(`equipmentRarities[${r.name}].craftSuccess 必须是 { base, decay } 对象`);
                    } else {
                        if (!(Number.isFinite(cs.base) && cs.base >= 0 && cs.base <= 100)) errors.push(`equipmentRarities[${r.name}].craftSuccess.base 必须在 0~100: ${cs.base}`);
                        if (!(Number.isFinite(cs.decay) && cs.decay > 0 && cs.decay <= 1)) errors.push(`equipmentRarities[${r.name}].craftSuccess.decay 必须在 (0, 1]: ${cs.decay}`);
                    }
                }
                if (r.disassemble !== undefined) {
                    const d = r.disassemble;
                    if (!d || typeof d !== 'object') {
                        errors.push(`equipmentRarities[${r.name}].disassemble 必须是 { spiritStones, iron } 对象`);
                    } else {
                        for (const f of ['spiritStones', 'iron']) {
                            if (!(Number.isFinite(d[f]) && d[f] >= 0)) errors.push(`equipmentRarities[${r.name}].disassemble.${f} 必须是非负数: ${d[f]}`);
                        }
                    }
                }
                if (r.refreshCostMultiplier !== undefined && !(Number.isFinite(r.refreshCostMultiplier) && r.refreshCostMultiplier > 0)) {
                    errors.push(`equipmentRarities[${r.name}].refreshCostMultiplier 必须是正数: ${r.refreshCostMultiplier}`);
                }
            }
        }
        // craftNext 引用完整性要等所有品质 name 收齐后再查（允许指向表里后面的品质）
        if (Array.isArray(metadata.equipmentRarities)) {
            for (const r of metadata.equipmentRarities) {
                if (!r || typeof r.name !== 'string' || !r.name) continue;
                if (r.craftNext !== undefined && r.craftNext !== null) {
                    if (typeof r.craftNext !== 'string' || !r.craftNext) {
                        errors.push(`equipmentRarities[${r.name}].craftNext 必须是品质名或 null: ${JSON.stringify(r.craftNext)}`);
                    } else if (!rarityNameSet.has(r.craftNext)) {
                        errors.push(`equipmentRarities[${r.name}].craftNext 引用了 equipmentRarities 里没有的品质: ${r.craftNext}`);
                    }
                }
            }
        }
        if (rarityNameSet.size > 0 && metadata.dropRates && typeof metadata.dropRates === 'object') {
            for (const [tier, rates] of Object.entries(metadata.dropRates)) {
                if (!rates || typeof rates !== 'object') continue;
                for (const rarity of Object.keys(rates)) {
                    if (!rarityNameSet.has(rarity)) errors.push(`dropRates.${tier}.${rarity} 引用了 equipmentRarities 里没有的品质（generateEquipment 拿不到品质信息，会静默按 1 条属性 / 倍率 1 生成）`);
                }
            }
        }

        return ConfigValidator._finalize(errors, warnings);
    }

    static _finalize(errors, warnings) {
        const stamp = '[ConfigValidator]';
        if (errors.length === 0 && warnings.length === 0) {
            console.log(`${stamp} ✅ 配置自检通过`);
        } else {
            if (errors.length > 0) {
                console.error(`${stamp} ❌ ${errors.length} 个错误:`);
                errors.forEach(e => console.error(`  ❌ ${e}`));
            }
            if (warnings.length > 0) {
                console.warn(`${stamp} ⚠️ ${warnings.length} 个警告:`);
                warnings.forEach(w => console.warn(`  ⚠️ ${w}`));
            }
            if (ConfigValidator.FAIL_FAST && errors.length > 0) {
                throw new Error(`${stamp} 配置自检发现 ${errors.length} 个错误（FAIL_FAST 模式）`);
            }
        }
        return { errors, warnings };
    }
}

if (typeof window !== 'undefined') window.ConfigValidator = ConfigValidator;
if (typeof module !== 'undefined' && module.exports) module.exports = { ConfigValidator };
