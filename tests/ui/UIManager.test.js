/**
 * UIManager 单元测试
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import UIManager from '../../src/ui/UIManager.js';

describe('UIManager', () => {
    let uiManager;
    let mockGame;
    let mockEventManager;

    beforeEach(() => {
        // 创建 mock game 对象
        mockGame = {
            updateUI: vi.fn(),
            updateHealthBars: vi.fn(),
            updateEnergyBars: vi.fn()
        };

        // 创建 mock eventManager 对象
        mockEventManager = {
            on: vi.fn(),
            off: vi.fn(),
            emit: vi.fn()
        };

        // 创建 UIManager 实例
        uiManager = new UIManager(mockGame);
    });

    afterEach(() => {
        uiManager.destroy();
    });

    describe('初始化', () => {
        test('应该正确初始化并注册事件监听器', () => {
            uiManager.init(mockEventManager);

            expect(uiManager.eventManager).toBe(mockEventManager);
            expect(mockEventManager.on).toHaveBeenCalled();
        });

        test('当eventManager未提供时应该发出警告', () => {
            const consoleSpy = vi.spyOn(console, 'warn');
            uiManager.init(null);

            expect(consoleSpy).toHaveBeenCalledWith('UIManager: eventManager未提供');
        });
    });

    describe('事件监听', () => {
        test('应该监听 battle:damage 事件', () => {
            uiManager.init(mockEventManager);

            // 查找 battle:damage 事件的监听器
            const damageCall = mockEventManager.on.mock.calls.find(
                call => call[0] === 'battle:damage'
            );

            expect(damageCall).toBeDefined();
            expect(typeof damageCall[1]).toBe('function');
        });

        test('应该监听 battle:energy 事件', () => {
            uiManager.init(mockEventManager);

            const energyCall = mockEventManager.on.mock.calls.find(
                call => call[0] === 'battle:energy'
            );

            expect(energyCall).toBeDefined();
        });

        test('应该监听 battle:attack 事件', () => {
            uiManager.init(mockEventManager);

            const attackCall = mockEventManager.on.mock.calls.find(
                call => call[0] === 'battle:attack'
            );

            expect(attackCall).toBeDefined();
        });

        test('应该监听 equipment:equip 事件', () => {
            uiManager.init(mockEventManager);

            const equipCall = mockEventManager.on.mock.calls.find(
                call => call[0] === 'equipment:equip'
            );

            expect(equipCall).toBeDefined();
        });

        test('应该监听 equipment:changed（穿 / 脱唯一变更事件）并刷 playerStats + healthBars（装备 hp 变了血条上限要跟）', () => {
            uiManager.init(mockEventManager);

            const call = mockEventManager.on.mock.calls.find(
                call => call[0] === 'equipment:changed'
            );

            expect(call).toBeDefined();
            // 触发回调 → scheduleUpdate 应登记这两种
            uiManager.pendingUpdates.clear();
            call[1]({ slot: 'weapon', item: { id: 'x' }, previous: null });
            expect(uiManager.pendingUpdates.has('playerStats')).toBe(true);
            expect(uiManager.pendingUpdates.has('healthBars')).toBe(true);
        });
    });

    describe('UI更新调度', () => {
        test('scheduleUpdate 应该添加待更新类型', () => {
            uiManager.init(mockEventManager);
            uiManager.scheduleUpdate('healthBars');

            expect(uiManager.pendingUpdates.has('healthBars')).toBe(true);
        });

        test('scheduleUpdate 应该使用节流机制', () => {
            vi.useFakeTimers();
            uiManager.init(mockEventManager);

            // 快速调用多次
            uiManager.scheduleUpdate('healthBars');
            uiManager.scheduleUpdate('healthBars');
            uiManager.scheduleUpdate('healthBars');

            // 只应该创建一个定时器
            expect(uiManager.updateTimer).not.toBeNull();

            vi.useRealTimers();
        });

        test('flushUpdates 应该调用对应的更新方法', () => {
            uiManager.init(mockEventManager);
            uiManager.pendingUpdates.add('healthBars');
            uiManager.pendingUpdates.add('energy');
            uiManager.pendingUpdates.add('resource');

            // Mock document 以避免错误
            vi.stubGlobal('document', {
                getElementById: vi.fn(() => null)
            });

            uiManager.flushUpdates();

            expect(mockGame.updateHealthBars).toHaveBeenCalled();
            // 注意：不再调用 game.updateUI，而是使用细粒度更新

            vi.unstubAllGlobals();
        });

        test('flushUpdates 应该清空待更新列表', () => {
            uiManager.init(mockEventManager);
            uiManager.pendingUpdates.add('healthBars');

            uiManager.flushUpdates();

            expect(uiManager.pendingUpdates.size).toBe(0);
        });
    });

    describe('UI更新方法', () => {
        test('updateHealthBars 应该调用 game.updateHealthBars', () => {
            uiManager.updateHealthBars();

            expect(mockGame.updateHealthBars).toHaveBeenCalled();
        });

        test('updateEnergyDisplay 应该更新灵力显示', () => {
            mockGame.persistentState = {
                player: {
                    energy: 75,
                    maxEnergy: 100
                }
            };

            const mockBarElement = { style: { width: '' } };
            const mockDisplayElement = { textContent: '' };

            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    if (id === 'energy-bar') return mockBarElement;
                    if (id === 'energy-display') return mockDisplayElement;
                    if (id === 'energy') return { textContent: '' };
                    if (id === 'max-energy') return { textContent: '' };
                    return null;
                })
            });

            uiManager.updateEnergyDisplay();

            expect(mockBarElement.style.width).toBe('75%');
            expect(mockDisplayElement.textContent).toBe('75/100');

            vi.unstubAllGlobals();
        });

        test('updateEnergyDisplay 按 getActualStats 的实际最大灵力算比例（含装备加成，能量高于基础上限时不再恒满）', () => {
            mockGame.persistentState = { player: { energy: 75, maxEnergy: 100 } };
            mockGame.getActualStats = () => ({ maxHp: 1000, maxEnergy: 200 });
            const mockBarElement = { style: { width: '' } };
            const mockDisplayElement = { textContent: '' };
            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    if (id === 'energy-bar') return mockBarElement;
                    if (id === 'energy-display') return mockDisplayElement;
                    return null;
                })
            });
            uiManager.updateEnergyDisplay();
            expect(mockBarElement.style.width).toBe('37.5%');
            expect(mockDisplayElement.textContent).toBe('75/200');
            // getActualStats 缺 maxEnergy / 抛错 → 回退基础上限
            mockGame.getActualStats = () => { throw new Error('not ready'); };
            uiManager.updateEnergyDisplay();
            expect(mockBarElement.style.width).toBe('75%');
            vi.unstubAllGlobals();
        });

        test('updateExpAndLevel 应该更新人物面板的 exp-modal 系列元素', () => {
            mockGame.persistentState = {
                player: { exp: 250, maxExp: 500 }
            };

            const mockElements = {};
            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    mockElements[id] = { textContent: '', style: { width: '' } };
                    return mockElements[id];
                })
            });

            uiManager.updateExpAndLevel();

            expect(mockElements['exp-modal'].textContent).toBe(250);
            expect(mockElements['max-exp-modal'].textContent).toBe(500);
            expect(mockElements['exp-bar-modal'].style.width).toBe('50%');

            vi.unstubAllGlobals();
        });

        test('updateResourceDisplay 应该更新资源显示', () => {
            mockGame.persistentState = {
                resources: {
                    spiritStones: 100,
                    herbs: 50,
                    iron: 30,
                    breakthroughStones: 5,
                    jade: 10
                }
            };

            const mockElements = {};
            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    mockElements[id] = { textContent: '' };
                    return mockElements[id];
                })
            });

            uiManager.updateResourceDisplay();

            expect(mockElements['spirit-stones'].textContent).toBe(100);
            expect(mockElements['herbs'].textContent).toBe(50);
            expect(mockElements['iron'].textContent).toBe(30);
            expect(mockElements['breakthrough-stones'].textContent).toBe(5);
            expect(mockElements['jade'].textContent).toBe(10);

            vi.unstubAllGlobals();
        });

        test('forceUpdateAll 应该更新所有UI', () => {
            // Mock document
            vi.stubGlobal('document', {
                getElementById: vi.fn(() => null)
            });

            // forceUpdateAll should not throw error
            expect(() => uiManager.forceUpdateAll()).not.toThrow();

            vi.unstubAllGlobals();
        });

        test('突破按钮：升级 / 战斗胜负 / 突破后都要重算 game.updateBreakthroughState（否则按钮停在 HTML 初始的 disabled）', () => {
            mockGame.updateBreakthroughState = vi.fn();
            vi.stubGlobal('document', { getElementById: vi.fn(() => null) });
            uiManager.init(mockEventManager);

            // 逐个事件触发：每个都要把 'breakthrough' 排进待更新集合，flush 后调到 game.updateBreakthroughState
            for (const name of ['player:levelup', 'player:breakthrough', 'battle:victory', 'battle:defeat']) {
                mockGame.updateBreakthroughState.mockClear();
                uiManager.pendingUpdates.clear();
                const call = mockEventManager.on.mock.calls.find(c => c[0] === name);
                expect(call, name).toBeDefined();
                call[1]({ data: {} });
                expect(uiManager.pendingUpdates.has('breakthrough'), name).toBe(true);

                uiManager.flushUpdates();
                expect(mockGame.updateBreakthroughState, name).toHaveBeenCalledTimes(1);
            }

            vi.unstubAllGlobals();
        });

        test('细粒度更新方法应该优雅地处理缺失数据', () => {
            // Mock document 以避免 ReferenceError
            vi.stubGlobal('document', {
                getElementById: vi.fn(() => null)
            });

            // 不设置 mockGame.persistentState
            expect(() => uiManager.updateEnergyDisplay()).not.toThrow();
            expect(() => uiManager.updateResourceDisplay()).not.toThrow();
            expect(() => uiManager.updatePlayerStats()).not.toThrow();
            expect(() => uiManager.updateExpAndLevel()).not.toThrow();
            expect(() => uiManager.updateRealmInfo()).not.toThrow();
            expect(() => uiManager.updateVIPInfo()).not.toThrow();

            vi.unstubAllGlobals();
        });

        test('updateProgressBar 应该更新DOM元素', () => {
            // Mock DOM元素
            const mockBarElement = { style: { width: '' } };
            const mockDisplayElement = { textContent: '' };

            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    if (id === 'hp-bar') return mockBarElement;
                    if (id === 'hp-display') return mockDisplayElement;
                    return null;
                })
            });

            uiManager.updateProgressBar('hp', 50, 100);

            expect(mockBarElement.style.width).toBe('50%');
            expect(mockDisplayElement.textContent).toBe('50/100');

            vi.unstubAllGlobals();
        });

        test('updateProgressBar 应该支持自定义后缀', () => {
            const mockBarElement = { style: { width: '' } };
            const mockDisplayElement = { textContent: '' };

            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    if (id === 'energy-bar-modal') return mockBarElement;
                    if (id === 'energy-display-modal') return mockDisplayElement;
                    return null;
                })
            });

            uiManager.updateProgressBar('energy', 75, 100, {
                bar: '-bar-modal',
                display: '-display-modal'
            });

            expect(mockBarElement.style.width).toBe('75%');
            expect(mockDisplayElement.textContent).toBe('75/100');

            vi.unstubAllGlobals();
        });

        test('updateProgressBar 应该处理max为0的情况', () => {
            const mockBarElement = { style: { width: '' } };
            const mockDisplayElement = { textContent: '' };

            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    if (id === 'hp-bar') return mockBarElement;
                    if (id === 'hp-display') return mockDisplayElement;
                    return null;
                })
            });

            uiManager.updateProgressBar('hp', 0, 0);

            expect(mockBarElement.style.width).toBe('0%');

            vi.unstubAllGlobals();
        });

        test('updateProgressBar 应该限制百分比不超过100%', () => {
            const mockBarElement = { style: { width: '' } };
            const mockDisplayElement = { textContent: '' };

            vi.stubGlobal('document', {
                getElementById: vi.fn((id) => {
                    if (id === 'hp-bar') return mockBarElement;
                    if (id === 'hp-display') return mockDisplayElement;
                    return null;
                })
            });

            uiManager.updateProgressBar('hp', 150, 100);

            expect(mockBarElement.style.width).toBe('100%');

            vi.unstubAllGlobals();
        });
    });

    // 2026-03 bug「脱下装备后属性没变、战力显示 0」的回归。
    // 旧回归 tests/regression/equipmentStatsUpdate.test.js 不加载 UIManager，只断言 mock 的返回值——源码坏了也绿。
    // 这里测真实 UIManager.updatePlayerStats 的全部副作用：缓存失效 → 重算 → 写 DOM → 战力变化提示。
    describe('updatePlayerStats 脱装备后属性 / 战力刷新（真实源码）', () => {
        /** 记录式 DOM：id → { textContent, style }，不存在的 id 返回 null */
        function fakeDom(ids) {
            const els = Object.fromEntries(ids.map(id => [id, { textContent: '', style: { width: '' } }]));
            const get = vi.fn((id) => els[id] || null);
            vi.stubGlobal('document', { getElementById: get });
            return { els, get };
        }

        test('先失效装备缓存再重算：写入的 maxHp 来自 getActualStats()，战力来自 calculatePlayerCombatPower()', () => {
            const { els } = fakeDom(['hp-display', 'hp-bar', 'hp-display', 'hp-bar-modal', 'hp-display-modal', 'combat-power', 'combat-power-modal']);
            const order = [];
            mockGame.persistentState = { player: { hp: 300 } };
            mockGame.invalidateEquipmentEffectsCache = vi.fn(() => order.push('invalidate'));
            mockGame.getActualStats = vi.fn(() => { order.push('recalc'); return { maxHp: 1200 }; });
            mockGame.calculatePlayerCombatPower = vi.fn(() => 12345);

            uiManager.updatePlayerStats();

            expect(order).toEqual(['invalidate', 'recalc']);
            expect(els['hp-display'].textContent).toBe('300/1200');
            expect(els['hp-bar'].style.width).toBe('25%');
            expect(els['hp-display-modal'].textContent).toBe('300/1200');
            expect(els['combat-power'].textContent).toBe('12,345');
            expect(els['combat-power-modal'].textContent).toBe('12,345');
        });

        test('第二次刷新战力变化 → showCombatPowerChange(delta, old, new)；首次不提示', () => {
            fakeDom(['hp-display', 'combat-power']);
            mockGame.persistentState = { player: { hp: 1 } };
            mockGame.invalidateEquipmentEffectsCache = vi.fn();
            mockGame.getActualStats = vi.fn(() => ({ maxHp: 100 }));
            mockGame.calculatePlayerCombatPower = vi.fn().mockReturnValueOnce(1000).mockReturnValueOnce(850).mockReturnValueOnce(850);
            mockGame.showCombatPowerChange = vi.fn();

            uiManager.updatePlayerStats();                      // 首次：记录基线，不提示
            expect(mockGame.showCombatPowerChange).not.toHaveBeenCalled();
            uiManager.updatePlayerStats();                      // 脱装备：1000 → 850
            expect(mockGame.showCombatPowerChange).toHaveBeenCalledWith(-150, 1000, 850);
            uiManager.updatePlayerStats();                      // 没变：不提示
            expect(mockGame.showCombatPowerChange).toHaveBeenCalledTimes(1);
            expect(uiManager.lastCombatPower).toBe(850);
        });

        test('game 没有 getActualStats / calculatePlayerCombatPower 时安全返回', () => {
            fakeDom([]);
            mockGame.persistentState = { player: { hp: 1 } };
            mockGame.getActualStats = vi.fn(() => ({ maxHp: 1 }));
            expect(() => uiManager.updatePlayerStats()).not.toThrow();      // 没有 calculatePlayerCombatPower
            mockGame.getActualStats = undefined;
            expect(() => uiManager.updatePlayerStats()).not.toThrow();      // 没有 getActualStats
            mockGame.getActualStats = vi.fn(() => ({ maxHp: 1 }));
            mockGame.persistentState = undefined;
            expect(() => uiManager.updatePlayerStats()).not.toThrow();      // 没有 persistentState
        });
    });

    describe('清理', () => {
        test('destroy 应该移除所有事件监听器', () => {
            uiManager.init(mockEventManager);
            const listenerCount = uiManager.listeners.length;

            uiManager.destroy();

            // 应该调用 off 方法 listenerCount 次
            expect(mockEventManager.off).toHaveBeenCalledTimes(listenerCount);
            expect(uiManager.listeners.length).toBe(0);
        });

        test('destroy 应该清理定时器', () => {
            vi.useFakeTimers();
            uiManager.init(mockEventManager);
            uiManager.scheduleUpdate('healthBars');

            uiManager.destroy();

            expect(uiManager.updateTimer).toBeNull();
            vi.useRealTimers();
        });

        test('destroy 应该清空待更新列表', () => {
            uiManager.init(mockEventManager);
            uiManager.pendingUpdates.add('healthBars');

            uiManager.destroy();

            expect(uiManager.pendingUpdates.size).toBe(0);
        });
    });
});
