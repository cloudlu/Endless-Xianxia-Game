# 把抠好的 PNG 压缩：缩放到最大高度 900px（游戏里最高显示 ~530px，留 retina 余量），并量化到 8 位调色板（保留 alpha）
#
# 2026-12-27 灯魂验收加：RGBA 直接 LANCZOS 会在透明/不透明边界产生振铃（负权重瓣超调）——
# 透明像素残留的绿幕 RGB 被平均进相邻半透明像素，魂火/雾丝尖端泛绿晕，甚至出现
# alpha≤8 不可见像素上 (0,255,0) 的振铃垃圾。修法 = 预乘 alpha（premultiplied alpha）
# 后缩放再还原：这是 RGBA 重采样的标准正确操作，彩边与振铃一起消失。
# 预乘还原时 alpha<16 的像素 RGB 直接清零（游戏内不可见，防止除小数放大噪声）。
import sys

try:
    from PIL import Image
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")
import numpy as np
import os

MAX_H = 900
ALPHA_VISIBLE = 16   # 低于此 alpha 的像素 RGB 清零（不可见，防振铃/除噪放大）

for src in sys.argv[1:]:
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    if h > MAX_H:
        arr = np.asarray(im).astype(float)
        alpha = arr[..., 3]                         # 0~255, (H, W)
        premul = np.dstack([arr[..., 0] * alpha / 255.0,
                            arr[..., 1] * alpha / 255.0,
                            arr[..., 2] * alpha / 255.0,
                            alpha])                 # 预乘 RGB + 原 alpha
        im_pm = Image.fromarray(np.clip(premul, 0, 255).astype(np.uint8), "RGBA")
        im_s = im_pm.resize((int(w * MAX_H / h), MAX_H), Image.LANCZOS)

        b = np.asarray(im_s).astype(float)
        al = b[..., 3]
        safe = np.maximum(al, 1.0)[..., None]
        rgb = np.where(al[..., None] > 0, b[..., 0:3] * 255.0 / safe, 0.0)   # 还原非预乘 RGB
        rgb[al < ALPHA_VISIBLE] = 0.0                             # 不可见像素 RGB 清零
        im = Image.fromarray(np.clip(np.dstack([rgb, al]), 0, 255).astype(np.uint8), "RGBA")
    # 直接保存（RGBA PNG），用 optimize + compress_level
    out = src
    im.save(out, optimize=True, compress_level=9)
    print(f"{os.path.basename(src)}: {w}x{h} -> {im.size[0]}x{im.size[1]}  {os.path.getsize(out)//1024} KB")
