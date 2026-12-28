# 绿幕抠图（颜色键 + 解混合去绿）
# 适用于：Q 版角色/怪物，纯绿背景 #00FF00，JPG 或 PNG 均可。
#
# 难点：半透明特效（光环、飘带、白云）叠在绿幕上后，像素呈"淡绿"，单纯颜色键会把它们
# 判成不透明的绿色 → 绿边。这里用"绿幕解混合"：含绿量 = G - max(R, B)，据此反推
# 前景色和 alpha，使半透明特效还原成半透明的本来颜色。
import sys

try:
    from PIL import Image
    import numpy as np
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")


def check_green_screen(img, src):
    """入口校验：四角 + 四边中点这 8 个采样点里，至少 6 个要是绿（G 比 max(R,B) 高 ≥ tol）。
    不是绿幕的图（纯白底 / 灰白棋盘格伪装透明）在这里拦下，不然会产出一张全不透明的 -cut。
    2026-12-19 踩坑：提示词写「透明背景」，元宝出了棋盘格，9 张建筑标全废。"""
    w, h = img.size
    pts = [(2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3), (w // 2, 2), (w // 2, h - 3), (2, h // 2), (w - 3, h // 2)]
    green = 0
    for x, y in pts:
        r, g, b = img.getpixel((x, y))
        if g - max(r, b) >= 60:
            green += 1
    if green < 6:
        sys.exit(f"[chroma_green] 不是绿幕图，拒绝处理: {src}（8 个边缘采样点只有 {green} 个是绿；"
                 f"提示词要写「纯绿色背景 #00FF00」，不要写「透明背景」）")


def chroma_key(src, dst, tol=60, soft=50):
    img = Image.open(src).convert("RGB")
    check_green_screen(img, src)
    a = np.asarray(img).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = np.maximum(r, b)

    # ---- 1. 解混合：假设像素 = α·F + (1-α)·绿幕 ----
    # 含绿量：G 比 R、B 都高多少（纯绿幕 = 255，实心非绿体 ≈ ≤0）
    green_excess = g - mx                                  # 0~255
    # alpha：含绿量越高越透明。tol 以下视为完全不透明（实心身体），
    # tol+soft 以上视为完全透明（纯绿幕），中间线性过渡（半透明特效）
    alpha = np.clip(1 - (green_excess - tol) / soft, 0, 1)

    # ---- 2. 去溢色（despill）：把 G 压到不超过 max(R, B) ----
    # 对实心像素：去掉 JPG 噪声带来的轻微绿边
    # 对半透明像素：前景色按 F = (pixel - (1-α)·绿) / α 还原后再 despill，这里直接用
    # "G ≤ max(R,B)" 的近似（Q 版平涂的颜色几乎不含"纯绿"，压掉不会伤色）
    g2 = np.minimum(g, mx)
    a = np.stack([r, g2, b], axis=2)

    # ---- 3. 元宝水印（右下角）：两种形态 ----
    #   ① 暗绿 (R<45, B<45, G>50)：半透明灰叠在绿幕上的旧形态
    #   ② 淡绿白 (2026-12-28 male-1-cast 实测 RGB≈167,243,167)：水印叠绿幕呈「淡绿」，
    #      G-max(R,B)=76 过不了强绿清除（243 < 167×1.6），despill 后残留灰白字
    #      → 特征：R、B 同时高（纯绿幕 R/B≈0），右下区正常前景不会 R>100 且 B>100 且 G>180
    # 主体颜色 R/B 通常更高，不会误伤；只在右下角 15% 区域处理
    H, W = alpha.shape
    y0, x0 = int(H * 0.85), int(W * 0.85)
    reg = np.asarray(img).astype(float)[y0:, x0:, :]
    dark_green = (reg[..., 0] < 45) & (reg[..., 2] < 45) & (reg[..., 1] > 50)
    alpha[y0:, x0:][dark_green] = 0
    light_wm = (reg[..., 0] > 100) & (reg[..., 2] > 100) & (reg[..., 1] > 180)
    alpha[y0:, x0:][light_wm] = 0

    # ---- 4. 杂点清理：去掉 alpha 很低的孤立噪点 ----
    alpha[alpha < 0.04] = 0

    # ---- 4b. 残绿清扫（2026-12-27 灯魂验收加）：解混合后仍"强绿"的像素 = 绿幕从半透明
    #      特效（魂火/雾丝）尖端渗进来的角残（alpha≤0.05 的 (0,255,0)/(63,127,63) 点）。
    #      despill 只压 G 不删像素，这类点会以近乎全透明的绿点留进 -cut.png。
    #      判据用 despill 前的原始 g（despill 后 g2≤max(r,b)，恒不可能超 1.6×），与验收脚本同口径：
    #      G>120 且 G>1.6×max(R,B) → 直接清零（真前景 Q 版平涂不含纯绿）。
    strong_green = (g > 120) & (g > mx * 1.6)
    alpha[strong_green] = 0

    rgba = np.dstack([np.clip(a, 0, 255), alpha * 255]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA")
    bbox = out.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    out = out.crop(bbox)
    out.save(dst)
    return out


if __name__ == "__main__":
    src, dst = sys.argv[1], sys.argv[2]
    out = chroma_key(src, dst)
    print(f"{src} -> {dst}  size={out.size}")
