# 把抠好的 PNG 压缩：缩放到最大高度 900px（游戏里最高显示 ~530px，留 retina 余量），并量化到 8 位调色板（保留 alpha）
import sys

try:
    from PIL import Image
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")
import os

for src in sys.argv[1:]:
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    max_h = 900
    if h > max_h:
        im = im.resize((int(w * max_h / h), max_h), Image.LANCZOS)
    # 直接保存（RGBA PNG），用 optimize + compress_level
    out = src
    im.save(out, optimize=True, compress_level=9)
    print(f"{os.path.basename(src)}: {w}x{h} -> {im.size[0]}x{im.size[1]}  {os.path.getsize(out)//1024} KB")
