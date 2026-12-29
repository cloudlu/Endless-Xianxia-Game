# Q 版美术资源一键处理：发现 art-sources/qstyle 里的原图 → 抠图 → 缩放 → WebP 输出到 Images/qstyle
#
# 用法（在项目根目录）：
#   python scripts/art/build_assets.py            # 处理全部原图（角色/怪物/灵宠/装备/药水）
#   python scripts/art/build_assets.py male-5     # 只处理指定的（可不带扩展名）
#   python scripts/art/build_assets.py --maps snow forest   # 处理地图三段
#   python scripts/art/build_assets.py --dungeons            # 处理秘境场景 4 张
#   python scripts/art/build_assets.py --dungeons iron_mine  # 只处理指定秘境
#
# 依赖：Pillow、numpy   （pip install -r scripts/art/requirements.txt）
# 原图命名：male-{1..5} / female-{1..5} / enemy-{拼音} / pet-{typeId}-{1..3} / equip-{槽位} / potion-{药水} / fx-{光效键}，jpg 或 png 均可
# 输出：Images/qstyle/ 同名 -cut.png（中间产物）和 -cut.webp（游戏加载）
# 不带参数 = 增量模式：只处理"原图比 -cut.webp 新"的，旧图不重复跑
# 抠图脚本：角色/怪物/图标走 chroma_green.py；fx-* 光效走 chroma_fx.py（alpha-only，见该脚本头注释）
import glob
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# 原图源目录（2026-12-29 起）：绿幕/原图统一放 art-sources/qstyle/（git 不入库）。
# 教训：此前原图放 Images/qstyle 被 .gitignore「原图不入库」误读为可物理删除，740 张已丢（docs/art.md §0）。
# 成品（-cut.webp / .webp）仍输出到 Images/qstyle（游戏加载路径不变）。
SRC = "art-sources/qstyle"
OUT = "Images/qstyle"
# 绿幕原图前缀：这些开头的 jpg/png 走 chroma_green → -cut.webp。加新前缀时 docs/art.md §2.9 命名表同步
PREFIXES = ("male-", "female-", "enemy-", "pet-", "equip-", "potion-", "sect-", "shop-", "dock-", "res-", "skill-")
# 光效贴图前缀：大面积半透明光晕，走 chroma_fx（alpha-only：实心保留原色、半透明转白，颜色交给运行时 tint）。
# 不能走 chroma_green——它的 tol=60 会把淡光晕删掉、despill 会把半透明光晕压成土黄（2026-12-20 实测 13 张 fx-*）。
# portal- = 地图间传送阵贴地法阵（docs/art.md §4.10，2026-12-22）：同样是发光法阵 / 半透明光晕，走同一套 chroma_fx。
FX_PREFIXES = ("fx-", "portal-")
# 不透明图标前缀（自带底牌 / 填满圆钮）：不走绿幕，直接缩放 + 转 webp，输出同名 .webp（无 -cut）
# 目前为空：skill- 原以为是不透明底牌，实际 2026-12-19 出图是绿幕，已回到 PREFIXES
OPAQUE_PREFIXES = ()
DUNGEONS = ("spirit_stone_mine", "herb_garden", "iron_mine", "exp_dungeon")


def discover(names=None):
    """返回 {不带扩展名的名字: (路径, 抠图脚本)}，排除已处理的 -cut 文件。
    抠图脚本：绿幕角色/图标 → "chroma_green.py"；光效 → "chroma_fx.py"；不透明图标 → None（直接缩放转 webp）。
    names 可带可不带前缀（'enemy-xuelang' 和 'xuelang' 都行）。
    不指定 names 时只挑"原图比输出 webp 新"的（增量：没改过的旧图不重复处理）。"""
    found = {}
    for p in glob.glob(os.path.join(SRC, "*")):
        base = os.path.splitext(os.path.basename(p))[0]
        ext = os.path.splitext(p)[1].lower()
        if ext not in (".png", ".jpg", ".jpeg") or base.endswith("-cut"):
            continue
        opaque = base.startswith(OPAQUE_PREFIXES)
        keyer = None
        if base.startswith(FX_PREFIXES):
            keyer = "chroma_fx.py"
        elif base.startswith(PREFIXES):
            keyer = "chroma_green.py"
        elif not opaque:
            continue
        # 早期两位数编号的旧原图（male-01 / female-01）已被 male-1 / female-1 替代，不处理
        if base.startswith(("male-0", "female-0")):
            continue
        if names:
            if base not in names and not any(base.endswith("-" + n) or base == n for n in names):
                continue
        else:
            # 增量：已有输出 webp 且不比原图旧 → 跳过（不透明图标输出 OUT 同名 .webp，绿幕图输出 OUT -cut.webp）
            out = os.path.join(OUT, f"{base}{'' if opaque else '-cut'}.webp")
            if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(p):
                continue
        found[base] = (p, keyer)
    return found


def run(script, *args):
    cmd = [sys.executable, os.path.join(HERE, script), *args]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        print(f"!! {script} 失败:\n{r.stderr}")
    return r.returncode == 0


def main(argv):
    if "--maps" in argv:
        themes = argv[argv.index("--maps") + 1:]
        return run("process_maps.py", *themes)
    if "--dungeons" in argv:
        idx = argv.index("--dungeons")
        ids = [a for a in argv[idx + 1:] if not a.startswith("--")] or list(DUNGEONS)
        return run("process_maps.py", *[f"dungeon-{i}" for i in ids])
    names = [a for a in argv if not a.startswith("--")]
    files = discover(names)
    if not files:
        print(f"没有找到待处理的原图（{SRC} 下 {PREFIXES + FX_PREFIXES + OPAQUE_PREFIXES} 开头的 jpg/png）")
        return 1
    cuts, flats = [], []
    for base, (src, keyer) in sorted(files.items()):
        if keyer is None:
            # 不透明图标（自带底牌，裁满圆钮）：不走绿幕；复制成 png 再缩放 + 转 webp，输出 OUT 同名 .webp
            dst = os.path.join(OUT, f"{base}.png")
            shutil.copyfile(src, dst)
            flats.append(dst)
        else:
            dst = os.path.join(OUT, f"{base}-cut.png")
            if run(keyer, src, dst):
                cuts.append(dst)
    if cuts:
        run("shrink_png.py", *cuts)
        run("to_webp.py", *cuts)
    if flats:
        run("shrink_png.py", *flats)
        run("to_webp.py", *flats)
    n_fx = sum(1 for b, (s, k) in files.items() if k == "chroma_fx.py")
    print(f"完成 {len(cuts) - n_fx} 张绿幕 + {n_fx} 张光效 + {len(flats)} 张不透明")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
