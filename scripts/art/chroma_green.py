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


def chroma_key(src, dst, tol=60, soft=50):
    img = Image.open(src).convert("RGB")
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

    # ---- 3. 元宝水印（右下角）：半透明灰叠在绿幕上 → 暗绿 (R<45, B<45, G>50) ----
    # 主体颜色 R/B 通常更高，不会误伤；只在右下角 15% 区域处理
    H, W = alpha.shape
    y0, x0 = int(H * 0.85), int(W * 0.85)
    reg = np.asarray(img).astype(float)[y0:, x0:, :]
    dark_green = (reg[..., 0] < 45) & (reg[..., 2] < 45) & (reg[..., 1] > 50)
    alpha[y0:, x0:][dark_green] = 0

    # ---- 4. 杂点清理：去掉 alpha 很低的孤立噪点 ----
    alpha[alpha < 0.04] = 0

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
