// 测试工具：game.js 拆分（2026-12-29 TODO L116）后，源码切片断言的对象 = 5 文件拼接。
// 用法：const GAME = loadGameSrc();          // 原始拼接（\n;\n 连接）
//       const GAME = loadGameSrc(norm);      // 传入行尾归一函数（norm = s => s.replace(/\r\n/g, '\n')）
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const GAME_FILES = ['game.js', 'game-world.js', 'game-combat-flow.js', 'game-inventory.js', 'game-ui-modal.js'];

export function loadGameSrc(norm) {
    const raw = GAME_FILES.map(f => readFileSync(join(ROOT, f), 'utf8')).join('\n;\n');
    return norm ? norm(raw) : raw;
}

/** 行尾归一（CRLF → LF）：源码切片测试统一用它 */
export const normLF = (s) => s.replace(/\r\n/g, '\n');
