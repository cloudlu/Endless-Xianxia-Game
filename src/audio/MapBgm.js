/**
 * MapBgm — 大地图章节 BGM + 战斗 BGM 选曲播放器（2026-12-22）
 *
 * 素材：assets/audio/map/ 30 首（10 图 × 3 章）+ assets/audio/battle/ 10 首（6 随机池 + 4 副本），
 * 全部 Soundimage.org 免费商用曲（需署名 "Music by Eric Matyas (soundimage.org)"），
 * 源网址与场景分配见两个目录里的 README.md。
 *
 * 播放载体是 index.html 里的 <audio id="map-bgm-<mapType>-ch<1..3>"> / <audio id="battle-<n>">，
 * preload="none" → 点播才拉流。所有曲子 loop="true" 无缝循环。
 *
 * 音量：统一走 settings.audio.bgmVolume（和旧 battle-music 同一条缩放路径，audio.js::playSound 特判）。
 * 这里不自己读设置——play() 时按 bgmVolume 设一次 volume，setVolume() 由设置面板联动调。
 *
 * 单例状态机：同一时刻只有一首曲子在播。play(id) 幂等（同 id 继续播）；切曲 = 旧的 pause+归零、新的 play()。
 * stop() 全停。打战斗 / 进副本时地图曲让位：battle2d 开战调 playBattle()，它会先停地图曲。
 * 经典脚本挂 window.MapBgm（与 SkillFx / EnemyScaling 同位），不依赖 PIXI / DOM 结构。
 */
class MapBgm {
    /** 战斗随机池（battle-1..6 → assets/audio/battle/battle_*.ogg，见 battle/README.md） */
    static BATTLE_POOL = ['battle-1', 'battle-2', 'battle-3', 'battle-4', 'battle-5', 'battle-6'];

    /** id 是否是 BGM（audio.js 的 bgmVolume 缩放 / loop 特判用；旧 battle-music 也算） */
    static isBgmId(id) {
        if (typeof id !== 'string') return false;
        if (id === 'battle-music' || id === 'map-bgm-sect') return true;
        if (MapBgm.BATTLE_POOL.includes(id)) return true;
        if (Object.values(MapBgm.DUNGEON_BATTLE).includes(id)) return true;
        return /^map-bgm-[a-z0-9-]+-ch[123]$/.test(id);
    }

    /** 副本 id → 战斗曲：metadata.resourceDungeons 键（battle/README.md 的场景分配） */
    static DUNGEON_BATTLE = {
        herb_garden: 'battle-forest',
        iron_mine: 'battle-lava',
        spirit_stone_mine: 'battle-mine',
        exp_dungeon: 'battle-mystical',
    };

    constructor() {
        this.currentId = null;      // 正在播的 <audio> id；null = 静默
        this.lastBattleId = null;   // 上一场战斗曲：连打两场避免同一首（无池可换时除外）
        this._volume = 0.25;        // 默认 = metadata.player.defaultSettings.audio.bgmVolume
        this._mapEnabled = true;    // 地图章节曲开关（settings.audio.mapBgmEnabled）；false 时 playMap 静默，战斗曲不受影响
    }

    /** 地图曲开关联动（设置面板）：false = 停掉正在播的地图曲（宗门 / 章节曲）；true = 不主动播，下次 playMap 按设置恢复 */
    setMapEnabled(enabled) {
        this._mapEnabled = enabled !== false;
        if (!this._mapEnabled && this.currentId && MapBgm.isMapBgmId(this.currentId)) this.stop();
    }

    /** 地图章节曲 / 宗门曲 id（battle-* / battle-music 不算——战斗曲不走地图开关） */
    static isMapBgmId(id) {
        return typeof id === 'string' && (id === 'map-bgm-sect' || /^map-bgm-[a-z0-9-]+-ch[123]$/.test(id));
    }

    /**
     * 按地图 + 章节取曲 id；宗门 / 未配章节的地图 / 越界章 → null（宗门保持静默，和现在一样）。
     * 章节下标来自 persistentState.mapChapter（mapChapter.js::getCurrentChapterIndex 语义），缺省 = 第 1 章。
     */
    static mapId(mapType, chapterIndex) {
        if (!mapType || typeof mapType !== 'string') return null;
        const ch = Number.isInteger(chapterIndex) && chapterIndex >= 0 ? Math.min(chapterIndex, 2) : 0;
        const id = `map-bgm-${mapType}-ch${ch + 1}`;
        return document.getElementById(id) ? id : null;   // 未配章节的地图：元素不存在 → 静默
    }

    _el(id) { return document.getElementById(id); }

    /** bgmVolume；设置缺失/非法回落 0.25（= metadata 默认） */
    _readVolume() {
        const a = this._settings && typeof this._settings === 'object' ? this._settings : null;
        return a && typeof a.bgmVolume === 'number' && a.bgmVolume >= 0 && a.bgmVolume <= 1 ? a.bgmVolume : 0.25;
    }

    /** 设置面板联动：setAudioSetting / syncVoiceSettings 后调，正在播的曲子实时变声；顺带同步地图曲开关 */
    setVolumeSettings(audioSettings) {
        this._settings = audioSettings && typeof audioSettings === 'object' ? audioSettings : null;
        if (this._settings && 'mapBgmEnabled' in this._settings) this.setMapEnabled(this._settings.mapBgmEnabled);
        const v = this._readVolume();
        if (this.currentId) {
            const el = this._el(this.currentId);
            if (el) el.volume = v;
        }
    }

    /** 停掉指定元素（没传 = 停 currentId 之外的所有 BGM 元素——防御性：不允许两首同时响） */
    _pauseEl(el) {
        if (!el) return;
        try { el.pause(); el.currentTime = 0; } catch (e) { /* ignore */ }
    }

    /** 停所有 BGM 元素（40 个 audio 里凡是在播的都停） */
    stopAll() {
        for (const id of this._allIds()) {
            const el = this._el(id);
            if (el && !el.paused) this._pauseEl(el);
        }
        this.currentId = null;
    }

    /** 41 个 BGM 元素 id：性能可以接受（41 次 getElementById 只在 stopAll / 兜底时跑） */
    _allIds() {
        if (this._idCache) return this._idCache;
        const ids = ['map-bgm-sect'];
        for (const mt of MapBgm.MAP_TYPES) for (let c = 1; c <= 3; c++) ids.push(`map-bgm-${mt}-ch${c}`);
        for (const b of MapBgm.BATTLE_POOL) ids.push(b);
        for (const b of Object.values(MapBgm.DUNGEON_BATTLE)) ids.push(b);
        this._idCache = ids;
        return ids;
    }

    /**
     * 播指定曲目（幂等：同一首继续，不重头）。旧曲停掉、音量按 bgmVolume。
     * 元素不存在 → 静默并停掉可能还在响的旧曲。
     * 自动播放策略：页面加载时（无用户手势）play() 会被 NotAllowedError 拦 → 记住想播的曲，
     * unlockOnGesture() 在首次 pointerdown/keydown/touchstart 补播。
     */
    play(id) {
        const el = id ? this._el(id) : null;
        if (!el) { this.stopAll(); this.currentId = null; return; }
        if (this.currentId === id && !el.paused) { this._pendingId = null; return; }   // 幂等
        for (const other of this._allIds()) {
            if (other === id) continue;
            const o = this._el(other);
            if (o && !o.paused) this._pauseEl(o);
        }
        this.currentId = id;
        this._pendingId = null;   // 切了新曲：旧的待补播作废（新曲若也被拦会重新记自己）
        el.loop = true;
        el.volume = this._readVolume();
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(err => {
            if (err && err.name === 'AbortError') return;   // 切曲竞态（用户快速切图），静默忽略
            if (err && err.name === 'NotAllowedError') {
                // 浏览器自动播放拦截（刷新进场景时没有用户手势）→ 记住曲子，等首次交互补播
                this._pendingId = id;
                this._bindUnlock();
                return;
            }
            console.log('BGM 播放失败:', err);
        });
    }

    /**
     * 首次用户手势（pointerdown/keydown/touchstart）→ 补播被自动播放策略拦下的曲子，然后解绑。
     * 只绑一次；this._doc 可注入（单测），缺省全局 document。
     */
    _bindUnlock() {
        const doc = typeof document !== 'undefined' ? document : null;
        if (!doc || this._unlockBound) return;
        this._unlockBound = true;
        const unlock = () => {
            for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
                doc.removeEventListener(ev, unlock, true);
            }
            this._unlockBound = false;
            const id = this._pendingId;
            this._pendingId = null;
            // 手势后重试：还在当前曲上就补播；期间场景已切到别的曲（currentId 已变）→ 不补（新曲自己会播）
            if (id && this.currentId === id) {
                const el = this._el(id);
                if (el && el.paused) {
                    el.volume = this._readVolume();
                    const p = el.play();
                    if (p && typeof p.catch === 'function') p.catch(() => {});
                }
            }
        };
        for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
            doc.addEventListener(ev, unlock, { capture: true, once: false });
        }
    }

    /** 停当前曲（不改 lastBattleId；同时清掉待补播的曲——停止就是停止） */
    stop() {
        this._pendingId = null;
        if (!this.currentId) return;
        const el = this._el(this.currentId);
        this._pauseEl(el);
        this.currentId = null;
    }

    /**
     * 大地图章节曲：按 mapType + 当前章播放。宗门 → 专属 map-bgm-sect；
     * 未配置的地图 / 元素缺失 → 静默（停掉旧曲）。
     * 幂等：同图同章重复调不重头。
     */
    playMap(game) {
        // 设置真源同步（2026-12-23 bug：刷新后 mapBgm 是新实例，构造器默认开 → 勾选框没勾却还在响）。
        // 从 game.persistentState.settings.audio 拿开关 + 音量；playMap 是刷新/切图/切章的共同入口，一处覆盖全部。
        const audio = game && game.persistentState && game.persistentState.settings && game.persistentState.settings.audio;
        if (audio && typeof audio === 'object') {
            if (audio.mapBgmEnabled !== undefined) this.setMapEnabled(audio.mapBgmEnabled);
            if (typeof audio.bgmVolume === 'number' && audio.bgmVolume >= 0 && audio.bgmVolume <= 1) this._settings = audio;
        }
        // 地图音乐开关（设置面板）：关 → 静默（停掉正在响的地图曲）；战斗曲走 playBattle，不受此开关管
        if (this._mapEnabled === false) { this.stop(); this.lastBattleId = null; return; }
        const mapType = game && game._chapterMapId ? game._chapterMapId() : null;
        if (typeof game?.isSectMap === 'function' ? game.isSectMap() : mapType === 'sect' || !mapType) {
            // 宗门（或逻辑层没挂 isSectMap 时的 null/sect 回退）：播宗门曲
            this.play('map-bgm-sect');
            this.lastBattleId = null;
            return;
        }
        const id = MapBgm.mapId(mapType, game && game.getCurrentChapterIndex ? game.getCurrentChapterIndex() : 0);
        if (!id) { this.stop(); return; }
        this.play(id);
        this.lastBattleId = null;
    }

    /**
     * 战斗曲：副本战斗播专属曲，其余从随机池挑（连场避开上一首）。
     * battle2d.js::createBattleScene 开战时调（替代固定 battle-music）。
     */
    playBattle(dungeonId) {
        const d = dungeonId && MapBgm.DUNGEON_BATTLE[dungeonId];
        const id = d || this._pickBattle();
        this.play(id);
    }

    /** 随机池挑一首，避开上一场（池只剩一首时允许重复） */
    _pickBattle() {
        const pool = MapBgm.BATTLE_POOL.filter(x => document.getElementById(x));
        if (!pool.length) return null;
        const cand = pool.length > 1 ? pool.filter(x => x !== this.lastBattleId) : pool;
        const id = cand[Math.floor(Math.random() * cand.length)];
        this.lastBattleId = id;
        return id;
    }
}

// 10 张野外地图（metadata.mapChapters 的键；_allIds 用来做全停兜底）
MapBgm.MAP_TYPES = [
    'xianxia-mountain', 'xianxia-beach', 'xianxia-plains', 'xianxia-canyon', 'xianxia-desert',
    'xianxia-lake', 'xianxia-forest', 'xianxia-cave', 'xianxia-volcano', 'xianxia-heaven',
];

if (typeof module !== 'undefined' && module.exports) {
    module.exports = MapBgm;
} else {
    window.MapBgm = MapBgm;
}
