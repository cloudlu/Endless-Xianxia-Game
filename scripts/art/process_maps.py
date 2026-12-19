# 地图三段处理：修补右下角元宝水印 → 转 WebP
# 用法：python process_maps.py <主题> [<主题> ...]
#   例如 python process_maps.py snow forest
#   输入 Images/qstyle/map-<主题>-{1,2,3}.{png|jpg}，输出同名 .webp
# 秘境单张场景（2.8）：python process_maps.py dungeon-<秘境id>
#   输入 Images/qstyle/dungeon-<秘境id>.{png|jpg}，输出同名 .webp
# 其他单张整图（世界地图）：python process_maps.py --single world-map
#   输入 Images/qstyle/world-map.{png|jpg}，输出同名 .webp
import os
import sys
try:
    from PIL import Image, ImageFilter
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")

SRC = "Images/qstyle"
# 野外 / 宗门三段统一输出尺寸（16:9）。元宝常出 2720x1536 或 2048x1152，游戏里都是拉伸铺满，
# 统一到 2048x1152 省下载量；不同尺寸的三段必须在同一比例下缩放，否则接缝会错位。
TARGET_SIZE = (2048, 1152)


def find_segment(theme, i):
    for ext in (".png", ".jpg", ".jpeg"):
        p = os.path.join(SRC, f"map-{theme}-{i}{ext}")
        if os.path.exists(p):
            return p
    return None


def patch_watermark(im, soft=False):
    """元宝水印在右下角约 (0.905w..0.998w, 0.90h..0.998h)。
    默认：用左侧同高度的地面切片镜像覆盖（适合地面 / 天空，秘境图）。
    soft=True：云层等大面积柔和底纹——镜像的云走向对不上会露出矩形边，改为「左侧切片镜像 → 大半径模糊 → 上 / 左两边线性羽化贴回」（世界地图）。"""
    w, h = im.size
    x0, y0, x1, y1 = int(w * 0.905), int(h * 0.90), int(w * 0.998), int(h * 0.998)
    pw, ph = x1 - x0, y1 - y0
    patch = im.crop((x0 - pw - 6, y0, x0 - 6, y1)).transpose(Image.FLIP_LEFT_RIGHT)
    if not soft:
        patch = patch.filter(ImageFilter.GaussianBlur(1.0))
        im.paste(patch, (x0, y0))
        return im
    # 柔和底纹：补丁模糊成色块；蒙版全 255，只有上边 / 左边渐变到 0（右 / 下是图边不用过渡）
    patch = patch.filter(ImageFilter.GaussianBlur(pw * 0.18))
    feather = max(8, int(pw * 0.15))
    mask = Image.new("L", (pw, ph), 255)
    px = mask.load()
    for yy in range(ph):
        fy = min(1.0, yy / feather)
        for xx in range(pw):
            fx = min(1.0, xx / feather)
            px[xx, yy] = int(255 * min(fx, fy))
    im.paste(patch, (x0, y0), mask)
    return im


def process(theme):
    """三段：检查比例一致 → 等比缩放到 TARGET_SIZE → 修补右下角水印 → WebP"""
    ratios = set()
    sizes = set()
    for i in (1, 2, 3):
        src = find_segment(theme, i)
        if not src:
            print(f"!! 缺少 map-{theme}-{i}")
            continue
        im = Image.open(src).convert("RGB")
        orig = im.size
        sizes.add(orig)
        ratios.add(round(im.width / im.height, 3))
        if orig != TARGET_SIZE:
            im = im.resize(TARGET_SIZE, Image.LANCZOS)
        im = patch_watermark(im)
        out = os.path.splitext(src)[0] + ".webp"
        im.save(out, "WEBP", quality=88, method=6)
        print(f"{os.path.basename(src)} {orig} -> {os.path.basename(out)} {im.size} {os.path.getsize(out) // 1024} KB")
    if len(ratios) > 1:
        print(f"!! {theme} 三段比例不一致: {ratios}，接缝会错位，先裁成同一比例")
    elif sizes and sizes != {TARGET_SIZE}:
        print(f"   {theme}: 原始尺寸 {sorted(sizes)} 已等比缩放到 {TARGET_SIZE}")
    return sizes


def find_single(name):
    for ext in (".png", ".jpg", ".jpeg"):
        p = os.path.join(SRC, f"{name}{ext}")
        if os.path.exists(p):
            return p
    return None


def process_dungeon(name):
    """秘境场景：单张 16:9，不需要三段 / -cut；修补右下角水印后转 WebP（= process_single，保留旧名）"""
    process_single(name)


def process_single(name):
    """单张整图（秘境 / 世界地图）：不需要三段 / -cut；修补右下角水印后转 WebP。不做尺寸缩放（世界地图面板按容器宽等比显示）"""
    src = find_single(name)
    if not src:
        print(f"!! 缺少 {name}.png|jpg")
        return
    im = Image.open(src).convert("RGB")
    im = patch_watermark(im, soft=True)
    out = os.path.splitext(src)[0] + ".webp"
    im.save(out, "WEBP", quality=88, method=6)
    print(f"{os.path.basename(src)} {im.size} -> {os.path.basename(out)} {os.path.getsize(out) // 1024} KB")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    # --single <name>：单张整图（world-map 等）；不带时按三段地图 / 秘境处理
    if sys.argv[1] == "--single":
        for n in sys.argv[2:]:
            process_single(n)
        sys.exit(0)
    for t in sys.argv[1:]:
        if t.startswith("dungeon-"):
            process_dungeon(t)
        else:
            process(t)
