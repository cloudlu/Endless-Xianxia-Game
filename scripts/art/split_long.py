# 长卷地图切段：一张 AI 长卷全景 → 游戏用三段 webp（2026-12-28 起的标准出图方式）
#
# 长卷是一张连续生成的超宽全景（约 5:1，如 4736×880 / 4592×912），从同一张图上切出来的段
# 接缝像素天然连续——不需要 seam_fix.py 的去暗角 / 亮度对齐 / alpha 交叉淡化，
# 模糊竖带、亮柱、内容断层从根上消失。运行时 qmap.js 照常按重叠 240 叠三段，零代码改动。
#
# 流程：等比缩放到段高 1152 → 修补右下角元宝水印（切图前修，避免水印跨切点）→
#       按重叠 SEAM_OVERLAP=240 切三段（左对齐，右侧余量丢弃）→ 直接存 webp。
#
# 用法：python split_long.py <主题> [<主题> ...]
#   输入 Images/qstyle/map-<主题>.png|jpg（不带段号的整张长卷），输出 map-<主题>-{1,2,3}.webp
#   覆盖旧段图前请自行备份（旧的三段版 webp 是 seam_fix 处理过的，没有备份无法回滚）。
import os
import sys
try:
    from PIL import Image
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from process_maps import patch_watermark, find_single  # 复用水印修补 / 输入探测

SRC = "Images/qstyle"
SEG_W, SEG_H = 2048, 1152   # 游戏段尺寸（qmap.js 按 segH 缩放显示）
OVER = 240                  # 相邻段重叠像素（qmap.js SEAM_OVERLAP）
TOTAL_W = SEG_W * 3 - OVER * 2   # 5664：三段拼接后的世界总宽


def split_long(theme):
    """单主题：长卷 → 三段 webp。段宽不足时等比拉伸补足（失真 <3% 肉眼无感）。"""
    src = find_single(f"map-{theme}")
    if not src:
        print(f"!! 缺 {theme} 的长卷原图（map-{theme}.png|jpg，不带段号）")
        return
    im = Image.open(src).convert("RGB")
    orig = im.size
    # 1. 等比缩放到段高 1152
    w = round(im.width * SEG_H / im.height)
    im = im.resize((w, SEG_H), Image.LANCZOS)
    note = ""
    if w < TOTAL_W:
        # 宽度不够切三段：横向拉伸到 5664（长宽比失真通常 <3%，水彩风无感）
        ratio = TOTAL_W / w
        im = im.resize((TOTAL_W, SEG_H), Image.LANCZOS)
        note = f"  宽度不足，横向拉伸 x{ratio:.3f}"
    elif w > TOTAL_W:
        note = f"  右侧余量 {w - TOTAL_W}px 丢弃（BOSS 建筑保持在切图区内）"
    # 2. 水印在切图前统一修（全图只有右下一个，且不能让它跨在切点上）
    im = patch_watermark(im)
    # 3. 按重叠 240 切三段，直接出 webp（不做接缝处理——像素天然连续）
    for k, cut in enumerate((0, SEG_W - OVER, (SEG_W - OVER) * 2), 1):
        seg = im.crop((cut, 0, cut + SEG_W, SEG_H))
        dst = os.path.join(SRC, f"map-{theme}-{k}.webp")
        seg.save(dst, "WEBP", quality=88, method=6)
        print(f"[{theme}] seg{k} {os.path.basename(dst)} {os.path.getsize(dst) // 1024} KB")
    print(f"   {theme}: 原图 {orig[0]}x{orig[1]} -> 段高 {SEG_H}{note}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    for t in sys.argv[1:]:
        split_long(t)
