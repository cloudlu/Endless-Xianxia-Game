# 从 game-metadata.js 的 mapEnemyMapping 生成 qmap.js 的 ENEMY_ART 表（enemyTypes[].id → 立绘文件名）
#
# 用法（项目根目录）：python scripts/art/gen_enemy_art.py
# 新增/改名怪物后运行。文件名取自 docs/ai-art-prompts.md 表格第二列（enemy-{拼音}），文档里没有的怪会列出来并跳过。
import re

meta = open('game-metadata.js', encoding='utf-8').read()

# 只取 mapEnemyMapping 块（后面紧跟 mapEnemyZones），避免把传送点映射（也是 "xianxia-xxx": [...]）算进来
mm = meta[meta.index('mapEnemyMapping'):]
mm = mm[:mm.index('mapEnemyZones')]
names = []
for m in re.finditer(r'"xianxia-[a-z]+": \[([^\]]+)\]', mm):
    names += re.findall(r'"([^"]+)"', m.group(1))
names = list(dict.fromkeys(names))

id_of = dict(re.findall(r'name: "([^"]+)",\s*\r?\n\s*id: "([a-z_]+)"', meta))

doc = open('docs/ai-art-prompts.md', encoding='utf-8').read()
doc_map = {m.group(1): m.group(2) for m in re.finditer(r'\| (\S+) \| `enemy-([a-z]+)` \|', doc)}

rows, missing = [], []
for n in names:
    py = doc_map.get(n)
    if not py or n not in id_of:
        missing.append(n)
        continue
    rows.append(f"        {id_of[n]}: 'Images/qstyle/enemy-{py}-cut.webp'")
print(f'怪物 {len(names)} 只，登记 {len(rows)} 只，文档缺失 {len(missing)} 只', missing or '')

HEADER = '    // 按 enemyTypes[].id 索引；缺失则显示几何占位。文件名 = docs/ai-art-prompts.md 里的 enemy-{拼音}（由 scripts/art/gen_enemy_art.py 生成，勿手改）'
table = HEADER + '\n    const ENEMY_ART = {\n' + ',\n'.join(rows) + '\n    };'

q = open('qmap.js', encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in q else '\n'
table = table.replace('\n', nl)
# 删掉旧的说明注释（可能有多行）+ 旧表
start = q.index('    // 按 enemyTypes[].id 索引')
tbl = q.index('    const ENEMY_ART = {', start)
end = q.index('    };', tbl) + len('    };')
q = q[:start] + table + q[end:]
open('qmap.js', 'w', encoding='utf-8', newline='').write(q)
print('qmap.js ENEMY_ART 已更新')
