/**
 * src/audio/MapBgm.js —— 大地图章节 BGM + 战斗 BGM 选曲（2026-12-22）
 *
 * 锁的契约：
 *   1. mapId(mapType, chapter) → 'map-bgm-<type>-ch<1..3>'；宗门/非法 → null；越界章钳位；元素不存在 → null（未配章节的图静默）
 *   2. play 幂等：同 id 且在播 → 不重头；切曲 = 旧元素 pause+归零、新元素按 bgmVolume 播
 *   3. playMap：宗门/未配图 → stop（静默）；同图同章重复调不重头
 *   4. playBattle：副本 id → 专属曲（DUNGEON_BATTLE）；其余随机池挑（避开上一首；池只剩一首时允许重复）
 *   5. setVolumeSettings：正在播的元素实时改 volume；非法设置回落 0.25
 *   6. isBgmId：battle-music / battle-1..6 / 副本 4 键 / map-bgm-*-ch1..3 → true；SFX id → false
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../../src/audio/MapBgm.js', import.meta.url), 'utf8');

// MapBgm 全局环境：document.getElementById 可控，其余（window/module 双导出）与源码形状一致
function load() {
    const els = {};
    const mkEl = (id) => ({
        id, volume: 0, loop: false, currentTime: 0, paused: true,
        play: vi.fn(function () { this.paused = false; return Promise.resolve(); }),
        pause: vi.fn(function () { this.paused = true; }),
    });
    const listeners = {};   // document.addEventListener 记录器（手势解锁测试用）
    const document = {
        getElementById: (id) => els[id] || null,
        addEventListener: vi.fn((ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); }),
        removeEventListener: vi.fn((ev, fn) => {
            const arr = listeners[ev]; if (!arr) return;
            const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1);
        }),
    };
    const window = {};
    const ctx = { document, window, console, module: undefined };
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return { MapBgm: ctx.window.MapBgm, els, mkEl, document, listeners };
}

// 给一张图 + 池/副本元素都建好（20 行）
function installAll(els, mkEl) {
    for (const mt of ['xianxia-mountain', 'xianxia-beach']) {
        for (let c = 1; c <= 3; c++) els[`map-bgm-${mt}-ch${c}`] = mkEl(`map-bgm-${mt}-ch${c}`);
    }
    for (let i = 1; i <= 6; i++) els[`battle-${i}`] = mkEl(`battle-${i}`);
    for (const k of ['battle-forest', 'battle-lava', 'battle-mine', 'battle-mystical']) els[k] = mkEl(k);
}

const gameStub = (mapType, chapter) => ({
    _chapterMapId: () => mapType,
    getCurrentChapterIndex: () => chapter,
});

describe('MapBgm.mapId', () => {
    it('地图+章 → map-bgm-<type>-ch<章+1>；元素存在才算数', () => {
        const { MapBgm, els, mkEl } = load();
        for (let c = 1; c <= 3; c++) els[`map-bgm-xianxia-mountain-ch${c}`] = mkEl('x');
        expect(MapBgm.mapId('xianxia-mountain', 1)).toBe('map-bgm-xianxia-mountain-ch2');
        expect(MapBgm.mapId('xianxia-mountain', 5)).toBe('map-bgm-xianxia-mountain-ch3');   // 越界钳到 ch3
        expect(MapBgm.mapId('xianxia-mountain', -1)).toBe('map-bgm-xianxia-mountain-ch1');  // 负数钳到 ch1
        expect(MapBgm.mapId('xianxia-mountain', 0)).toBe('map-bgm-xianxia-mountain-ch1');
    });

    it('宗门/空/非字符串 → null（静默）；未配章节的图（元素不存在）→ null', () => {
        const { MapBgm } = load();
        expect(MapBgm.mapId('sect')).toBeNull();
        expect(MapBgm.mapId(null)).toBeNull();
        expect(MapBgm.mapId('')).toBeNull();
        expect(MapBgm.mapId(123)).toBeNull();
        expect(MapBgm.mapId('xianxia-unknown', 0)).toBeNull();   // 没有 <audio> 元素
    });
});

describe('MapBgm.play / playMap', () => {
    let d, mb;
    beforeEach(() => {
        d = load();
        installAll(d.els, d.mkEl);
        mb = new d.MapBgm();
    });

    it('play：新元素按默认 0.25 播、loop=true；旧元素 pause + currentTime 归零', async () => {
        await mb.play('map-bgm-xianxia-mountain-ch1');
        const a = d.els['map-bgm-xianxia-mountain-ch1'];
        expect(a.play).toHaveBeenCalledTimes(1);
        expect(a.loop).toBe(true);
        expect(a.volume).toBeCloseTo(0.25);
        await mb.play('map-bgm-xianxia-mountain-ch2');
        expect(a.paused).toBe(true);
        expect(a.currentTime).toBe(0);
        expect(d.els['map-bgm-xianxia-mountain-ch2'].play).toHaveBeenCalledTimes(1);
        expect(mb.currentId).toBe('map-bgm-xianxia-mountain-ch2');
    });

    it('play 幂等：同 id 且在播 → 不重头（play 仍只调 1 次）', async () => {
        await mb.play('map-bgm-xianxia-mountain-ch1');
        await mb.play('map-bgm-xianxia-mountain-ch1');
        expect(d.els['map-bgm-xianxia-mountain-ch1'].play).toHaveBeenCalledTimes(1);
    });

    it('playMap：按图+当前章播；未配图 → stop（静默）', async () => {
        await mb.playMap(gameStub('xianxia-beach', 2));
        expect(mb.currentId).toBe('map-bgm-xianxia-beach-ch3');
        mb.playMap(gameStub('xianxia-unknown', 0));
        expect(mb.currentId).toBeNull();
        expect(d.els['map-bgm-xianxia-beach-ch3'].paused).toBe(true);
    });

    it('2026-12-22 宗门：isSectMap()=true → 播 map-bgm-sect（不再静默）', async () => {
        d.els['map-bgm-sect'] = d.mkEl('map-bgm-sect');
        const g = { _chapterMapId: () => null, getCurrentChapterIndex: () => 0, isSectMap: () => true };
        await mb.playMap(g);
        expect(mb.currentId).toBe('map-bgm-sect');
        expect(d.els['map-bgm-sect'].play).toHaveBeenCalledTimes(1);
    });

    it('2026-12-22 宗门回退：没有 isSectMap（老逻辑层）且 mapType=null → 静默不炸', () => {
        const g = { _chapterMapId: () => null, getCurrentChapterIndex: () => 0 };
        expect(() => mb.playMap(g)).not.toThrow();
        expect(mb.currentId).toBeNull();
    });

    it('playMap 幂等：同图同章重复调 → 不重头', async () => {
        const g = gameStub('xianxia-beach', 0);
        await mb.playMap(g);
        await mb.playMap(g);
        expect(d.els['map-bgm-xianxia-beach-ch1'].play).toHaveBeenCalledTimes(1);
    });

    it('play 不存在的元素 → stopAll 静默，不抛错', () => {
        expect(() => mb.play('map-bgm-nope-ch1')).not.toThrow();
        expect(mb.currentId).toBeNull();
    });
});

describe('MapBgm.playBattle', () => {
    let d, mb;
    beforeEach(() => {
        d = load();
        installAll(d.els, d.mkEl);
        mb = new d.MapBgm();
    });

    it('副本战斗 → 专属曲（DUNGEON_BATTLE 映射）', async () => {
        mb.playBattle('herb_garden');
        expect(mb.currentId).toBe('battle-forest');
        mb.playBattle('iron_mine');
        expect(mb.currentId).toBe('battle-lava');
        mb.playBattle('spirit_stone_mine');
        expect(mb.currentId).toBe('battle-mine');
        mb.playBattle('exp_dungeon');
        expect(mb.currentId).toBe('battle-mystical');
    });

    it('野外战斗 → 随机池里挑一首；连打两场不同曲（池 >1 时避开上一首）', async () => {
        mb.playBattle(null);
        const first = mb.currentId;
        expect(MapBgm_poolHas(first)).toBe(true);
        mb.playBattle(null);
        expect(mb.currentId).not.toBe(first);   // 池 6 首，必不重复
        expect(MapBgm_poolHas(mb.currentId)).toBe(true);
    });

    it('副本曲优先且换曲时停掉旧曲（两首不同时响）', async () => {
        mb.playBattle('herb_garden');
        mb.playBattle(null);
        expect(d.els['battle-forest'].paused).toBe(true);
    });
});

describe('MapBgm.setVolumeSettings', () => {
    it('正在播的曲子实时改 volume；非法/缺失设置回落 0.25', async () => {
        const d = load();
        installAll(d.els, d.mkEl);
        const mb = new d.MapBgm();
        await mb.play('map-bgm-xianxia-mountain-ch1');
        mb.setVolumeSettings({ bgmVolume: 0.7 });
        expect(d.els['map-bgm-xianxia-mountain-ch1'].volume).toBeCloseTo(0.7);
        mb.setVolumeSettings({ bgmVolume: 1.5 });      // 越界 → 回落默认
        expect(d.els['map-bgm-xianxia-mountain-ch1'].volume).toBeCloseTo(0.25);
        mb.setVolumeSettings(null);
        expect(d.els['map-bgm-xianxia-mountain-ch1'].volume).toBeCloseTo(0.25);
    });
});

describe('MapBgm 自动播放拦截重试（2026-12-22 刷新进场景无音乐 bug）', () => {
    // load() 的 document 已带手势监听记录器（listeners），直接用
    it('play 被 NotAllowedError 拦 → 记 pendingId + 绑手势；首次 pointerdown 补播并解绑', async () => {
        const L = load();
        const d = L, mb = new L.MapBgm(), listeners = L.listeners, document = L.document;
        installAll(d.els, d.mkEl);
        const el = d.els['map-bgm-xianxia-mountain-ch1'];
        el.play = vi.fn(() => {
            el._calls = (el._calls || 0) + 1;
            if (el._calls === 1) {
                const err = new Error('autoplay blocked'); err.name = 'NotAllowedError';
                el.paused = true;
                return Promise.reject(err);
            }
            el.paused = false;
            return Promise.resolve();
        });
        mb.play('map-bgm-xianxia-mountain-ch1');
        await Promise.resolve();
        expect(mb._pendingId).toBe('map-bgm-xianxia-mountain-ch1');
        expect(document.addEventListener).toHaveBeenCalledWith('pointerdown', expect.any(Function), expect.anything());
        listeners['pointerdown'].forEach(fn => fn());   // 模拟用户点击
        expect(el.play).toHaveBeenCalledTimes(2);
        expect(mb._pendingId).toBeNull();
        expect(document.removeEventListener).toHaveBeenCalledTimes(3);   // 三个手势事件全解绑
    });

    it('手势前切了场景（currentId 已变）→ 不再补播旧曲', async () => {
        const L = load();
        const d = L, mb = new L.MapBgm(), listeners = L.listeners;
        installAll(d.els, d.mkEl);
        const el = d.els['map-bgm-xianxia-mountain-ch1'];
        el.play = vi.fn(() => {
            const err = new Error('blocked'); err.name = 'NotAllowedError';
            el.paused = true;
            return Promise.reject(err);
        });
        mb.play('map-bgm-xianxia-mountain-ch1');
        await Promise.resolve();
        expect(mb._pendingId).toBe('map-bgm-xianxia-mountain-ch1');
        // 期间切到海滩 ch2（playMap 正常路径）
        await mb.playMap(gameStub('xianxia-beach', 1));
        expect(mb._pendingId).toBeNull();
        listeners['pointerdown'].forEach(fn => fn());
        expect(mb.currentId).toBe('map-bgm-xianxia-beach-ch2');   // 没被旧曲覆盖
    });

    it('stop() 清 pendingId（停止就是停止，手势不再补播）', async () => {
        const L = load();
        const d = L, mb = new L.MapBgm();
        installAll(d.els, d.mkEl);
        const el = d.els['map-bgm-xianxia-mountain-ch1'];
        el.play = vi.fn(() => {
            const err = new Error('blocked'); err.name = 'NotAllowedError';
            return Promise.reject(err);
        });
        mb.play('map-bgm-xianxia-mountain-ch1');
        await Promise.resolve();
        expect(mb._pendingId).toBe('map-bgm-xianxia-mountain-ch1');
        mb.stop();
        expect(mb._pendingId).toBeNull();
    });
});

describe('MapBgm.isBgmId', () => {
    it('BGM id → true；SFX id → false', () => {
        const { MapBgm } = load();
        for (const id of ['battle-music', 'battle-1', 'battle-6', 'battle-forest', 'battle-mystical', 'map-bgm-sect',
            'map-bgm-xianxia-mountain-ch1', 'map-bgm-xianxia-heaven-ch3']) {
            expect(MapBgm.isBgmId(id)).toBe(true);
        }
        for (const id of ['attack-sound', 'skill-sfx-13', 'victory-sound', null, undefined, 42]) {
            expect(MapBgm.isBgmId(id)).toBe(false);
        }
    });
});

describe('MapBgm 地图音乐开关（settings.audio.mapBgmEnabled）', () => {
    let d, mb;
    beforeEach(() => {
        d = load();
        installAll(d.els, d.mkEl);
        d.els['map-bgm-sect'] = d.mkEl('map-bgm-sect');
        mb = new d.MapBgm();
    });

    it('默认开：playMap 正常播章节曲', async () => {
        await mb.playMap(gameStub('xianxia-beach', 0));
        expect(mb.currentId).toBe('map-bgm-xianxia-beach-ch1');
    });

    it('2026-12-23 bug：刷新后存档关了开关 → playMap 从 settings.audio 同步，不播（勾选框没勾就该静默）', async () => {
        // 新实例默认 _mapEnabled=true（= 刷新后的 window.mapBgm），但存档里是关
        const g = { ...gameStub('xianxia-beach', 0), persistentState: { settings: { audio: { mapBgmEnabled: false, bgmVolume: 0.25 } } } };
        await mb.playMap(g);
        expect(mb._mapEnabled).toBe(false);
        expect(mb.currentId).toBeNull();
        expect(d.els['map-bgm-xianxia-beach-ch1'].paused).toBe(true);
    });

    it('playMap 同步音量：存档 bgmVolume=0.6 → 本曲按 0.6 播（刷新后不再回落默认 0.25）', async () => {
        const g = { ...gameStub('xianxia-beach', 0), persistentState: { settings: { audio: { mapBgmEnabled: true, bgmVolume: 0.6 } } } };
        await mb.playMap(g);
        expect(d.els['map-bgm-xianxia-beach-ch1'].volume).toBeCloseTo(0.6);
    });

    it('存档没有 settings.audio（极端老存档）→ 不炸，走构造器默认', async () => {
        await mb.playMap({ ...gameStub('xianxia-beach', 0), persistentState: {} });
        expect(mb.currentId).toBe('map-bgm-xianxia-beach-ch1');
    });

    it('setMapEnabled(false)：停掉正在播的地图曲（章节曲和宗门曲都停）', async () => {
        await mb.playMap(gameStub('xianxia-beach', 0));
        mb.setMapEnabled(false);
        expect(mb.currentId).toBeNull();
        expect(d.els['map-bgm-xianxia-beach-ch1'].paused).toBe(true);
        // 宗门曲同样被停
        await mb.playMap(gameStub('xianxia-beach', 0));
        mb._mapEnabled = true;
        await mb.playMap({ _chapterMapId: () => null, getCurrentChapterIndex: () => 0, isSectMap: () => true });
        expect(mb.currentId).toBe('map-bgm-sect');
        mb.setMapEnabled(false);
        expect(mb.currentId).toBeNull();
        expect(d.els['map-bgm-sect'].paused).toBe(true);
    });

    it('关掉后 playMap 静默；重新打开不立即响（等下次 playMap 接线恢复）', async () => {
        mb.setMapEnabled(false);
        await mb.playMap(gameStub('xianxia-beach', 0));
        expect(mb.currentId).toBeNull();
        mb.setMapEnabled(true);
        expect(mb.currentId).toBeNull();   // 开 ≠ 立刻播
        await mb.playMap(gameStub('xianxia-beach', 0));
        expect(mb.currentId).toBe('map-bgm-xianxia-beach-ch1');
    });

    it('开关只管地图曲：战斗曲在播时关掉开关，战斗曲继续', async () => {
        await mb.playBattle('herb_garden');   // battle-forest
        expect(mb.currentId).toBe('battle-forest');
        mb.setMapEnabled(false);
        expect(mb.currentId).toBe('battle-forest');
        expect(d.els['battle-forest'].paused).toBe(false);
    });

    it('setVolumeSettings({ mapBgmEnabled: false }) → 顺带停地图曲（设置面板一条链路）', async () => {
        await mb.playMap(gameStub('xianxia-beach', 0));
        mb.setVolumeSettings({ bgmVolume: 0.5, mapBgmEnabled: false });
        expect(mb._mapEnabled).toBe(false);
        expect(mb.currentId).toBeNull();
        // 再开
        mb.setVolumeSettings({ bgmVolume: 0.5, mapBgmEnabled: true });
        expect(mb._mapEnabled).toBe(true);
    });

    it('isMapBgmId：章节曲/宗门曲 true，战斗曲/SFX/非字符串 false', () => {
        const M = d.MapBgm;
        for (const id of ['map-bgm-sect', 'map-bgm-xianxia-beach-ch2']) expect(M.isMapBgmId(id)).toBe(true);
        for (const id of ['battle-1', 'battle-forest', 'battle-music', 'attack-sound', null, 42]) expect(M.isMapBgmId(id)).toBe(false);
    });
});

function MapBgm_poolHas(id) {
    return ['battle-1', 'battle-2', 'battle-3', 'battle-4', 'battle-5', 'battle-6'].includes(id);
}
