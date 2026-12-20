# 光效绿幕抠图（alpha-only）：适用于 fx-* 技能光效贴图——大面积半透明光晕、淡青白罩体、拖影。
#
# 为什么不直接用 chroma_green.py（角色 / 怪物那套「解混合」）：
#   角色立绘的半透明只占边缘一点（光环 / 飘带），实心平涂是主体，despill 把 G 压到 max(R,B) 不会伤色。
#   光效正好反过来：主体就是半透明。实测（2026-12-20，13 张 fx-*）：
#     ① despill 直接压叠加后的 G，橙色光晕 (255,140,0) @70% → (178,174,0) 橄榄绿；fx-burst 抠图里半透明像素 100% 偏黄绿
#     ② tol=60 把真实 alpha ≤ 0.3 的像素整个删掉 → fx-aura 罩面被掏空只剩描边、fx-ring 外圈冲击波消失
#   而且从 RGB 根本分不清「淡青白 50%」和「淡绿 70%」——同一个观测像素 (150,230,150) 两种都可能，
#   先反推前景再 despill 的"正确解混合"也救不回来（验证过，淡青白会被反推成淡绿）。
#
# 所以光效走 alpha-only：
#   alpha = 1 − 含绿量 / 本图绿幕基线（纯绿幕 → 0，实心非绿 → 1，中间线性，不做 tol 截断）
#   颜色  = 实心像素（含绿量 ≤ 0）原样保留；半透明像素按 α² 往「亮度白」过渡，最终色由运行时 Sprite.tint 上
#           （§4.9 原设计：治疗 / 木系的绿色靠 tint，贴图出金白）
#   这样 fx-aura / fx-wing / fx-clone 这类「淡青白 + 黑描边」的图才能完整还原，火柱 / 太极 / 剑气的颜色也不会丢。
#
# 用法同 chroma_green.py：python scripts/art/chroma_fx.py <src> <dst>
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from chroma_green import check_green_screen  # noqa: E402  同一套入口校验（8 个边缘采样点 ≥ 6 绿）

try:
    from PIL import Image
    import numpy as np
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")


def chroma_fx(src, dst):
    img = Image.open(src).convert("RGB")
    check_green_screen(img, src)
    a = np.asarray(img).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = np.maximum(r, b)

    # ---- 1. alpha：含绿量相对「本图绿幕基线」线性归一化 ----
    # 元宝的绿幕不是纯 #00FF00，每张含绿量在 225~245 之间浮动（还有压缩噪声）。
    # 用四角采样求基线：含绿量 ≥ 基线 = 纯绿幕 → alpha 0；含绿量 ≤ 0（实心非绿）→ alpha 1。
    # 不要设 floor 抬高 alpha：含绿量 60~120 的像素（如 (141,232,35)）真实透明度只有 ~0.5，
    # 用 floor=35% 基线会把它算成 0.92 不透明 → 一圈黄绿光晕，乘 tint 后发绿。
    green_excess = g - mx
    H, W = green_excess.shape
    k = max(8, min(H, W) // 40)
    corners = np.concatenate([
        green_excess[:k, :k].ravel(), green_excess[:k, -k:].ravel(),
        green_excess[-k:, :k].ravel(), green_excess[-k:, -k:].ravel(),
    ])
    baseline = float(np.percentile(corners, 50))
    if baseline < 150:
        sys.exit(f"[chroma_fx] 绿幕基线太低（含绿量中位数 {baseline:.0f}），不是绿幕图: {src}")
    alpha = np.clip(1 - green_excess / baseline, 0, 1)
    # 元宝出图最外圈 1~2px 有一圈暗绿描边（如 (59,227,43)，含绿量 ≈ 170 < 基线 230），
    # 不处理会被算成 ~60% 不透明的"画框"。chroma_green 的 tol=60 顺手吃掉了它，这里显式清零。
    edge = 3
    alpha[:edge, :] = 0; alpha[-edge:, :] = 0; alpha[:, :edge] = 0; alpha[:, -edge:] = 0

    # ---- 2. 颜色：实心像素保留原色，半透明像素一律变成「亮度白」 ----
    # 实心像素（含绿量 ≤ 0）原色完全可信 → 原样保留（火柱的橙红、太极的黑白、剑气的金）。
    # 含绿量 > 0 的像素颜色已被绿幕污染（(141,232,35) 分不清是「橙 50%」还是「黄绿 90%」），
    # 而且运行时 tint 是乘法：任何非白底色 × 青 tint 都会偏色（橙 × 青 = 绿）。
    # 所以只留亮度（白），颜色完全交给 Sprite.tint。ge 0~30 做过渡防白边。
    lum = np.clip(mx / 255.0, 0, 1)
    trust = np.clip(1 - green_excess / 30.0, 0, 1)[..., None]
    white = np.stack([lum] * 3, axis=2)
    color = white * (1 - trust) + (a / 255.0) * trust
    # 绿通道单独压一道：原色里的 G 不许超过 max(R,B)（光效本体不该有纯绿，也防绿幕残色）
    g_c = np.minimum(color[..., 1], np.maximum(color[..., 0], color[..., 2]))
    color = np.stack([color[..., 0], g_c, color[..., 2]], axis=2)
    color = np.clip(color * 255, 0, 255)

    # ---- 3. 元宝水印（右下角）：暗绿 (R<45, B<45, G>50)，和 chroma_green 同一规则 ----
    H, W = alpha.shape
    y0, x0 = int(H * 0.85), int(W * 0.85)
    reg = a[y0:, x0:, :]
    dark_green = (reg[..., 0] < 45) & (reg[..., 2] < 45) & (reg[..., 1] > 50)
    alpha[y0:, x0:][dark_green] = 0

    # ---- 4. 杂点清理 ----
    alpha[alpha < 0.02] = 0

    rgba = np.dstack([color, alpha * 255]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA")
    bbox = out.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    out = out.crop(bbox)
    out.save(dst)
    return out


if __name__ == "__main__":
    src, dst = sys.argv[1], sys.argv[2]
    out = chroma_fx(src, dst)
    print(f"{src} -> {dst}  size={out.size}")
