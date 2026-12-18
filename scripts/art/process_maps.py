# 地图三段处理：修补右下角元宝水印 → 转 WebP
# 用法：python process_maps.py <主题> [<主题> ...]
#   例如 python process_maps.py snow forest
#   输入 Images/qstyle/map-<主题>-{1,2,3}.{png|jpg}，输出同名 .webp
# 秘境单张场景（2.8）：python process_maps.py dungeon-<秘境id>
#   输入 Images/qstyle/dungeon-<秘境id>.{png|jpg}，输出同名 .webp
import os
import sys
try:
    from PIL import Image, ImageFilter
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")

SRC = "Images/qstyle"


def find_segment(theme, i):
    for ext in (".png", ".jpg", ".jpeg"):
        p = os.path.join(SRC, f"map-{theme}-{i}{ext}")
        if os.path.exists(p):
            return p
    return None


def patch_watermark(im):
    """元宝水印在右下角约 (0.905w..0.998w, 0.90h..0.998h)，用左侧同高度的地面切片镜像覆盖"""
    w, h = im.size
    x0, y0, x1, y1 = int(w * 0.905), int(h * 0.90), int(w * 0.998), int(h * 0.998)
    pw = x1 - x0
    patch = im.crop((x0 - pw - 6, y0, x0 - 6, y1)).transpose(Image.FLIP_LEFT_RIGHT)
    patch = patch.filter(ImageFilter.GaussianBlur(1.0))
    im.paste(patch, (x0, y0))
    return im


def process(theme):
    sizes = set()
    for i in (1, 2, 3):
        src = find_segment(theme, i)
        if not src:
            print(f"!! 缺少 map-{theme}-{i}")
            continue
        im = Image.open(src).convert("RGB")
        sizes.add(im.size)
        im = patch_watermark(im)
        out = os.path.splitext(src)[0] + ".webp"
        im.save(out, "WEBP", quality=88, method=6)
        print(f"{os.path.basename(src)} {im.size} -> {os.path.basename(out)} {os.path.getsize(out) // 1024} KB")
    if len(sizes) > 1:
        print(f"!! {theme} 三段尺寸不一致: {sizes}，需要统一到 2048x1152")
    return sizes


def find_single(name):
    for ext in (".png", ".jpg", ".jpeg"):
        p = os.path.join(SRC, f"{name}{ext}")
        if os.path.exists(p):
            return p
    return None


def process_dungeon(name):
    """秘境场景：单张 16:9，不需要三段 / -cut；修补右下角水印后转 WebP"""
    src = find_single(name)
    if not src:
        print(f"!! 缺少 {name}.png|jpg")
        return
    im = Image.open(src).convert("RGB")
    im = patch_watermark(im)
    out = os.path.splitext(src)[0] + ".webp"
    im.save(out, "WEBP", quality=88, method=6)
    print(f"{os.path.basename(src)} {im.size} -> {os.path.basename(out)} {os.path.getsize(out) // 1024} KB")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    for t in sys.argv[1:]:
        if t.startswith("dungeon-"):
            process_dungeon(t)
        else:
            process(t)
