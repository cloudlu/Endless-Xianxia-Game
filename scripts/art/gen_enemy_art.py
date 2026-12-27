# 从 game-metadata.js 的 mapEnemyMapping 生成 qart.js 的 ENEMY_ART 表（enemyTypes[].id → 立绘文件名）
#
# 用法（项目根目录）：python scripts/art/gen_enemy_art.py
# 新增/改名怪物后运行。文件名取自 docs/art.md 表格第二列（enemy-{拼音}），文档里没有的怪会列出来并跳过。
# 缺图的怪（art.md 有登记、磁盘无 cut.webp）也会跳过（运行时走几何占位），并列出来提醒补图。
import re, os

meta = open('game-metadata.js', encoding='utf-8').read()

# 取 mapEnemyMapping 块（后面紧跟 mapEnemyZones），主岛 xianxia-* 与新世界 donghai/jiuyou/starry-* 都要
mm = meta[meta.index('mapEnemyMapping'):]
mm = mm[:mm.index('mapEnemyZones')]
names = []
for m in re.finditer(r'"(?:xianxia|donghai|jiuyou|starry)-[a-z]+": \[([^\]]+)\]', mm):
    names += re.findall(r'"([^"]+)"', m.group(1))
# 副本怪（resourceDungeons.enemy_types / boss_type）也登记，和地图怪共用 ENEMY_ART；
# boss_type 里的「精英石巨人」等特殊复用名不在 enemyTypes 里，下面按 id_of 自动跳过
rd = meta[meta.index('resourceDungeons'):]
for m in re.finditer(r'enemy_types:\s*\[([^\]]+)\]', rd):
    names += re.findall(r"'([^']+)'", m.group(1))
for m in re.finditer(r"boss_type:\s*'([^']+)'", rd):
    names.append(m.group(1))
names = list(dict.fromkeys(names))

id_of = dict(re.findall(r'name: "([^"]+)",\s*\r?\n\s*id: "([a-z_]+)"', meta))

doc = open('docs/art.md', encoding='utf-8').read()
doc_map = {m.group(1): m.group(2) for m in re.finditer(r'\| (\S+) \| `enemy-([a-z]+)` \|', doc)}

# 复用已有立绘的特殊 Boss（不出新图）：精英石巨人直接复用石巨人 enemy-shijuren
ALIASES = {'精英石巨人': 'shijuren'}

rows, missing, noimg = [], [], []
for n in names:
    if n not in id_of:
        continue          # 非 enemyTypes 名，不需要独立图
    py = ALIASES.get(n) or doc_map.get(n)
    if not py:
        missing.append(n)
        continue
    img = f'Images/qstyle/enemy-{py}-cut.webp'
    if not os.path.isfile(img):
        noimg.append(n)   # 文档登记了但图没到库 → 跳过（运行时几何占位），不产出坏路径
        continue
    rows.append(f'        {id_of[n]}: {img!r}')
print(f'怪物 {len(names)} 只，登记 {len(rows)} 只，文档缺失 {len(missing)} 只', missing or '')
if noimg:
    print(f'文档已登记但缺图（跳过，等图后重跑）{len(noimg)} 只:', '、'.join(noimg))

HEADER = '    // 按 enemyTypes[].id 索引；缺失则显示几何占位。文件名 = docs/art.md 里的 enemy-{拼音}（由 scripts/art/gen_enemy_art.py 生成，勿手改）'
table = HEADER + '\n    const ENEMY_ART = {\n' + ',\n'.join(rows) + '\n    };'

q = open('qart.js', encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in q else '\n'
table = table.replace('\n', nl)
# 删掉旧的说明注释（可能有多行）+ 旧表
start = q.index('    // 按 enemyTypes[].id 索引')
tbl = q.index('    const ENEMY_ART = {', start)
end = q.index('    };', tbl) + len('    };')
q = q[:start] + table + q[end:]
open('qart.js', 'w', encoding='utf-8', newline='').write(q)
print('qart.js ENEMY_ART 已更新')
