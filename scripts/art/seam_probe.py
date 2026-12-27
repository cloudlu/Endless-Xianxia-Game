# 量分段图边缘的列平均亮度：找接缝暗带的来源（自动探测段数，扩图链 4~5 段同样适用）
#   python scripts/art/seam_probe.py <主题>
import os, sys
from PIL import Image
SRC = "Images/qstyle"
N = 240   # 与 qmap.js SEAM_OVERLAP 一致

def col_lum(im, x, y0=0, y1=None):
    px = im.load(); y1 = y1 or im.height
    s = 0
    for y in range(y0, y1, 4):
        r, g, b = px[x, y][:3]; s += 0.299 * r + 0.587 * g + 0.114 * b
    return s / ((y1 - y0) // 4)

def probe(theme):
    ims = []
    for i in range(1, 13):
        for ext in (".webp", ".png", ".jpg"):
            p = os.path.join(SRC, f"map-{theme}-{i}{ext}")
            if os.path.exists(p): ims.append(Image.open(p).convert("RGB")); break
    for k, im in enumerate(ims):
        w = im.width
        cols = [col_lum(im, x) for x in range(0, w, 40)]
        edge_l = col_lum(im, 8); mid = col_lum(im, w // 2); edge_r = col_lum(im, w - 8)
        # 边缘 N px 内的列亮度：每 40px 一档
        print(f"[{theme} seg{k+1}] left-edge {edge_l:6.1f} | mid {mid:6.1f} | right-edge {edge_r:6.1f}   (l/mid {edge_l/mid:.2f}  r/mid {edge_r/mid:.2f})")
        if k < len(ims) - 1:
            nxt = ims[k + 1]
            # 交叉淡化后叠加区中点亮度 ≈ 0.5 * (seg k 右缘 + seg k+1 左缘)
            a = col_lum(im, w - N // 2); b = col_lum(nxt, N // 2)
            print(f"    seam {k+1}-{k+2}: seg{k+1}@-120 = {a:6.1f}, seg{k+2}@+120 = {b:6.1f}  -> blend mid ≈ {(a+b)/2:6.1f}   vs outer L {col_lum(im, w - N - 80):6.1f} / R {col_lum(nxt, N + 80):6.1f}")

if __name__ == "__main__":
    for t in sys.argv[1:]: probe(t)
