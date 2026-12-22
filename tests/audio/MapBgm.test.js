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
    const document = { getElementById: (id) => els[id] || null };
    const window = {};
    const ctx = { document, window, console, module: undefined };
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return { MapBgm: ctx.window.MapBgm, els, mkEl, document };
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

    it('playMap：按图+当前章播；宗门/未配图 → stop（静默）', async () => {
        await mb.playMap(gameStub('xianxia-beach', 2));
        expect(mb.currentId).toBe('map-bgm-xianxia-beach-ch3');
        mb.playMap(gameStub('sect', 0));
        expect(mb.currentId).toBeNull();
        expect(d.els['map-bgm-xianxia-beach-ch3'].paused).toBe(true);
        mb.playMap(gameStub('xianxia-unknown', 0));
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

describe('MapBgm.isBgmId', () => {
    it('BGM id → true；SFX id → false', () => {
        const { MapBgm } = load();
        for (const id of ['battle-music', 'battle-1', 'battle-6', 'battle-forest', 'battle-mystical',
            'map-bgm-xianxia-mountain-ch1', 'map-bgm-xianxia-heaven-ch3']) {
            expect(MapBgm.isBgmId(id)).toBe(true);
        }
        for (const id of ['attack-sound', 'skill-sfx-13', 'victory-sound', null, undefined, 42]) {
            expect(MapBgm.isBgmId(id)).toBe(false);
        }
    });
});

function MapBgm_poolHas(id) {
    return ['battle-1', 'battle-2', 'battle-3', 'battle-4', 'battle-5', 'battle-6'].includes(id);
}
