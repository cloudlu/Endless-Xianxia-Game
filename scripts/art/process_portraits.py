# 战斗立绘 Images/portrait/*.png → webp（保留 alpha），原图移到 Images/portrait/raw/
# 用法：python scripts/art/process_portraits.py
import glob
import os
import shutil
import sys

try:
    from PIL import Image
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")

SRC = "Images/portrait"
RAW = os.path.join(SRC, "raw")

os.makedirs(RAW, exist_ok=True)
total_in = total_out = 0
for p in sorted(glob.glob(os.path.join(SRC, "*.png"))):
    im = Image.open(p)
    has_alpha = im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info)
    im = im.convert("RGBA" if has_alpha else "RGB")
    # 立绘在场景里约 90px 高（默认相机），面板不用这套；1800px 远超需要，缩到 900px 高仍清晰
    if im.height > 900:
        im = im.resize((round(im.width * 900 / im.height), 900), Image.LANCZOS)
    out = os.path.splitext(p)[0] + ".webp"
    im.save(out, "WEBP", quality=85, method=6)
    sz_in, sz_out = os.path.getsize(p), os.path.getsize(out)
    total_in += sz_in
    total_out += sz_out
    print(f"{os.path.basename(p):14s} {im.width}x{im.height} alpha={has_alpha}  {sz_in // 1024:5d} KB -> {sz_out // 1024:4d} KB")
    shutil.move(p, os.path.join(RAW, os.path.basename(p)))

print(f"合计 {total_in // 1024} KB -> {total_out // 1024} KB；原图已移到 {RAW}/")
