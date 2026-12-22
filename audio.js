// audio.js - 音频处理模块

class AudioSystem {
    constructor(game) {
        this.game = game;
        this.soundTimers = {};
    }

    /**
     * settings.audio（S2 设置面板）：老存档没有 → null，调用方按旧行为
     */
    getAudioSettings() {
        const a = this.game?.persistentState?.settings?.audio;
        return a && typeof a === 'object' ? a : null;
    }

    /**
     * 播放声音
     * 音量按 settings.audio 缩放：BGM（battle-music + MapBgm 的 40 首）用 bgmVolume；其它 SFX = volume × sfxVolume / 0.8（0.8 是默认基准 → 不调设置时和以前完全一样）
     */
    playSound(id, volume = 0.25, timeout = null) {
        try {
            const soundElement = document.getElementById(id);
            if (!soundElement) {
                console.log('未找到声音元素:', id);
                return;
            }
            const audio = this.getAudioSettings();
            const bgmIds = typeof MapBgm !== 'undefined' ? MapBgm : null;   // MapBgm.js 是独立 <script>，可能未加载（单测 vm / 老缓存）
            if (audio) {
                if (id === 'battle-music' || (bgmIds && typeof bgmIds.isBgmId === 'function' && bgmIds.isBgmId(id))) {
                    if (typeof audio.bgmVolume === 'number') volume = audio.bgmVolume;
                } else if (typeof audio.sfxVolume === 'number') {
                    volume = volume * (audio.sfxVolume / 0.8);
                }
            }
            soundElement.volume = Math.max(0, Math.min(1, volume));
            soundElement.pause();
            soundElement.currentTime = 0;
            soundElement.play().catch(error => {
                if (error.name !== 'AbortError') {
                    console.log('播放声音失败:', error);
                }
            });

            if (id === 'battle-music' || (bgmIds && typeof bgmIds.isBgmId === 'function' && bgmIds.isBgmId(id))) {
                soundElement.loop = true;
            } else {
                soundElement.loop = false;
                if (timeout !== null && timeout !== undefined) {
                    if (this.soundTimers[id]) {
                        clearTimeout(this.soundTimers[id]);
                    }
                    this.soundTimers[id] = setTimeout(() => {
                        try {
                            soundElement.pause();
                            soundElement.currentTime = 0;
                        } catch (e) {}
                        delete this.soundTimers[id];
                    }, timeout);
                }
            }
        } catch (error) {
            console.log('播放声音失败:', error);
        }
    }

    /**
     * 停止战斗音乐（含 MapBgm 的战斗随机池 / 副本曲——退出战斗回地图时由 map.js 切回章节曲）。
     * MapBgm.js 未加载（单测 vm / 老缓存）时只停 battle-music，行为同旧版、不炸。
     */
    stopBattleMusic() {
        const ids = ['battle-music'];
        if (typeof MapBgm !== 'undefined' && MapBgm && MapBgm.BATTLE_POOL) {
            ids.push(...MapBgm.BATTLE_POOL, ...Object.values(MapBgm.DUNGEON_BATTLE));
        }
        for (const id of ids) {
            const el = document.getElementById(id);
            if (el) {
                try {
                    el.pause();
                    el.currentTime = 0;
                } catch (e) {
                    console.log('停止战斗音乐时出错:', e);
                }
            }
        }
        // MapBgm 实例若在（页面里挂 window.mapBgm），全停兜底
        if (typeof window !== 'undefined' && window.mapBgm && typeof window.mapBgm.stopAll === 'function') {
            window.mapBgm.stopAll();
        }
    }

    /**
     * 播放技能特定音效
     */
    playSkillSound(soundUrl) {
        try {
            const audioId = `skill-sound-${soundUrl.hashCode ? soundUrl.hashCode() : soundUrl.replace(/[^a-zA-Z0-9]/g, '')}`;

            let audioElement = document.getElementById(audioId);

            if (!audioElement) {
                audioElement = document.createElement('audio');
                audioElement.id = audioId;
                audioElement.preload = 'auto';
                const audio = this.getAudioSettings();
                audioElement.volume = audio && typeof audio.sfxVolume === 'number' ? Math.max(0, Math.min(1, audio.sfxVolume)) : 1;
                audioElement.loop = false;

                const source = document.createElement('source');
                source.src = soundUrl;
                source.type = 'audio/mpeg';
                audioElement.appendChild(source);

                document.body.appendChild(audioElement);
            }

            audioElement.pause();
            audioElement.currentTime = 0;
            audioElement.play().catch(error => {
                if (error.name !== 'AbortError') {
                    console.log('播放技能音效失败:', error);
                }
            });
        } catch (error) {
            console.log('播放技能音效失败:', error);
        }
    }
}

// 导出
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AudioSystem;
} else {
    window.AudioSystem = AudioSystem;
}
