/**
 * AudioManager - 事件驱动的音频管理系统
 *
 * 功能：
 * - 监听战斗事件，自动播放对应音效
 * - 解耦音频播放逻辑和游戏逻辑
 * - 支持音效配置和扩展
 */

// AudioManager 核心类
class AudioManager {
    constructor(game) {
        this.game = game;
        this.eventManager = null;
        this.listeners = [];

        // 音效配置映射
        this.soundConfig = {
            // 战斗事件 → 音效ID映射
            'battle:attack': {
                soundId: 'attack-sound',
                volume: 1,
                timeout: 200
            },
            'battle:victory': {
                soundId: 'victory-sound',
                volume: 1,
                timeout: 1000
            },
            'battle:defeat': {
                soundId: 'defeat-sound',
                volume: 1,
                timeout: 1000
            }
        };

        // 技能类型 → 音效ID映射（payload 没带 soundId 时的 fallback，同时是 soundId 的白名单）
        // 2026-12-20：键是 realmSkills[].type，恢复系是 'recovery' 不是 'heal'——之前写错导致 skill-heal-sound 播放次数为 0
        this.skillSoundMap = {
            'attack': 'attack-sound',
            'defense': 'skill-defense-sound',
            'recovery': 'skill-heal-sound',      // realmSkills[].type 的真实值（2026-12-20 修：之前只有下面的 'heal' 别名，真实技能匹配不到）
            'heal': 'skill-heal-sound',          // 别名，保留给旧调用方 / 测试
            'special': 'skill-special-sound',
            '1': 'skill-1-sound',
            '2': 'skill-2-sound',
            '3': 'skill-3-sound',
            '0': 'skill-0-sound'
        };
        this.knownSkillSounds = new Set(Object.values(this.skillSoundMap));

        // battle:damage 去重：多敌人 AOE 同一回合多次飘字只响一次命中音（窗口内按 timestamp 去重）
        this.lastHitSoundAt = -Infinity;
        this.HIT_SOUND_WINDOW_MS = 80;
        // 战斗结束：battle-end-sound 先出这么久，再叠 victory / defeat
        this.END_SOUND_LEAD_MS = 150;
        this.endSoundTimers = new Set();
    }

    /**
     * 初始化 - 注册所有事件监听器
     */
    init(eventManager) {
        if (!eventManager) {
            console.warn('AudioManager: eventManager未提供');
            return;
        }

        this.eventManager = eventManager;

        // 注册战斗音效监听器
        this.registerBattleSounds();

        console.log('AudioManager 初始化完成');
    }

    /**
     * 注册战斗音效监听器
     */
    registerBattleSounds() {
        // 攻击音效
        this.addListener('battle:attack', (event) => {
            this.playSound('attack-sound', 1, 200);
        });

        // 技能音效
        // 优先级：payload.soundId（combatlogic 按 SkillFx 表查出的每技能专属音效，须在白名单内）
        //        > soundUrl（预录 clip）> type / element fallback
        this.addListener('battle:skill', (event) => {
            const { soundUrl, soundId, skillTreeType, skillElement } = event.data;

            if (soundId && this.knownSkillSounds.has(soundId)) {
                this.playSound(soundId, 0.8, 300);
                return;
            }
            if (soundId) {
                console.warn(`AudioManager: payload.soundId "${soundId}" 不在已知列表，回落 type/element`);
            }

            // 如果有自定义音效URL，使用playSkillSound
            if (soundUrl) {
                this.playSkillSound(soundUrl);
                return;
            }

            // 根据技能类型和元素选择音效
            if (skillTreeType === 'defense') {
                this.playSound('skill-defense-sound', 0.7, 300);
            } else if (skillTreeType === 'recovery' || skillTreeType === 'heal') {
                this.playSound('skill-heal-sound', 0.6, 300);
            } else if (skillTreeType === 'special') {
                this.playSound('skill-special-sound', 0.6, 300);
            } else {
                // 攻击系：根据元素类型选择音效
                if (skillElement === 'fire') {
                    this.playSound('skill-1-sound', 0.8, 300);
                } else if (skillElement === 'ice') {
                    this.playSound('skill-2-sound', 0.7, 300);
                } else if (skillElement === 'thunder') {
                    this.playSound('skill-3-sound', 0.7, 300);
                } else {
                    // 默认攻击音效
                    this.playSound('skill-0-sound', 0.7, 300);
                }
            }
        });

        // 胜利 / 失败：battle-end-sound 先出头（150ms），再叠胜利 / 失败音（battle-presentation.md §三.2(c)，原本零引用的 wav）
        const playEndThen = (soundId) => {
            this.playSound('battle-end-sound', 0.8, 600);
            const t = setTimeout(() => {
                this.endSoundTimers.delete(t);
                this.playSound(soundId, 1, 1000);
            }, this.END_SOUND_LEAD_MS);
            this.endSoundTimers.add(t);
        };
        this.addListener('battle:victory', (event) => playEndThen('victory-sound'));

        // 失败音效
        this.addListener('battle:defeat', (event) => playEndThen('defeat-sound'));

        // 命中音效（battle-presentation.md §三.2(b)）：showDamage 每次飘字都发 battle:damage
        //   crit → critical-explosion-sound；red / white（受伤 / 免伤白字）→ hit-impact-sound；green（治疗）/ 其它不响
        //   多敌人 AOE 同一回合多次飘字 → HIT_SOUND_WINDOW_MS 内只响一次
        this.addListener('battle:damage', (event) => {
            const { type, timestamp } = event.data || {};
            if (type !== 'crit' && type !== 'red' && type !== 'white') return;
            const now = typeof timestamp === 'number' ? timestamp : Date.now();
            if (now - this.lastHitSoundAt < this.HIT_SOUND_WINDOW_MS) return;
            this.lastHitSoundAt = now;
            if (type === 'crit') {
                this.playSound('critical-explosion-sound', 0.6, 400);
            } else {
                this.playSound('hit-impact-sound', 0.5, 300);
            }
        });

        // 闪避成功（敌方攻击被玩家闪避，battle2d / game.js 的 createDodgeEffect 调用点发）
        // 注意：battle:dodge 是 CombatEngine.calculateDodgeSkill 的「闪避姿态激活」事件（技能音已由 battle:skill 播），不在这里接
        this.addListener('battle:dodge-success', () => {
            this.playSound('dodge-sound', 0.5, 300);
        });

        // 护盾破碎
        this.addListener('battle:shield-break', () => {
            this.playSound('shield-break-sound', 0.6, 400);
        });

        // 击杀
        this.addListener('battle:kill', () => {
            this.playSound('enemy-death-sound', 0.6, 400);
        });
    }

    /**
     * 添加事件监听器（记录以便清理）
     */
    addListener(eventName, callback) {
        if (!this.eventManager) {
            console.warn(`AudioManager: 无法添加监听器 ${eventName}，eventManager未初始化`);
            return;
        }

        this.eventManager.on(eventName, callback);
        this.listeners.push({ eventName, callback });
    }

    /**
     * 播放声音（委托给AudioSystem）
     */
    playSound(id, volume = 0.25, timeout = null) {
        if (!this.game.audioSystem) {
            console.warn('AudioManager: audioSystem未初始化');
            return;
        }

        this.game.audioSystem.playSound(id, volume, timeout);
    }

    /**
     * 播放技能音效（委托给AudioSystem）
     */
    playSkillSound(soundUrl) {
        if (!this.game.audioSystem) {
            console.warn('AudioManager: audioSystem未初始化');
            return;
        }

        this.game.audioSystem.playSkillSound(soundUrl);
    }

    /**
     * 停止战斗音乐
     */
    stopBattleMusic() {
        if (!this.game.audioSystem) {
            console.warn('AudioManager: audioSystem未初始化');
            return;
        }

        this.game.audioSystem.stopBattleMusic();
    }

    /**
     * 添加自定义音效映射
     */
    addSoundMapping(eventName, soundConfig) {
        this.soundConfig[eventName] = soundConfig;

        // 注册监听器
        this.addListener(eventName, (event) => {
            const config = this.soundConfig[eventName];
            if (config) {
                this.playSound(config.soundId, config.volume, config.timeout);
            }
        });
    }

    /**
     * 清理所有监听器
     */
    destroy() {
        if (!this.eventManager) {
            return;
        }

        // 移除所有注册的监听器
        this.listeners.forEach(({ eventName, callback }) => {
            this.eventManager.off(eventName, callback);
        });

        // 取消还没到点的 victory / defeat 延迟音（destroy 后不再出声）
        this.endSoundTimers.forEach(t => clearTimeout(t));
        this.endSoundTimers.clear();

        this.listeners = [];
        console.log('AudioManager 已清理');
    }
}

// ✅ 多环境适配导出
// ES6导出（用于测试环境和现代打包工具）
export { AudioManager };

// 同时挂载到全局对象（用于浏览器环境的传统脚本）
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AudioManager;
} else if (typeof window !== 'undefined') {
    window.AudioManager = AudioManager;
}