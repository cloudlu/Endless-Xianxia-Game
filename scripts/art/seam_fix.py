# N 段接缝预处理：去暗角 + 段间亮度对齐 + alpha 交叉淡化（在 process_maps.py 缩放 / 水印之后）
#
# 根因（2026-12-20 seam_probe.py 量过）：
#   ① AI 出图自带 vignette——每段左右边缘亮度只有中间的 39%~97%（火山 0.39、峡谷 0.55），两段暗边叠在一起 = 一条暗带
#   ② PixiJS 8 的 sprite.mask 走 stencil（只看 alpha>0，不做渐变），qmap.js 原来的「Sprite 当 mask 做交叉淡化」从来没生效过，
#      两段是硬拼的——所以当年加了 3 层雾带盖接缝，雾柱比暗带更扎眼（玩家：「拼接地图的迷雾很奇怪」）
#
# 做法（只在边缘 N px 内动，段中间不碰）：
#   1. 去暗角：边缘 N px 内按列算亮度，乘增益把列亮度提到「第 1 段中间 1/3 的平均亮度」；
#      增益曲线 = 1 + (g_edge − 1) × smoothstep，列亮度用大核平滑（不然一条云 → 一条亮带）
#   2. 段间对齐：每段整张乘增益对到第 1 段中间亮度（链式向后，第 1 段不动）
#   3. alpha 交叉淡化：接缝侧边缘 N px 内 alpha 线性渐变（seg1 右 1→0、seg2 左 0→1 / 右 1→0、seg3 左 0→1），
#      输出带 alpha 的 WebP。运行时 qmap.js 直接叠两段（不用 mask）：重叠区 α = (1−t) + t = 1，无黑缝
#   地图最左（村口）/ 最右（尽头）的天然暗角保留，像「路到头了」
#
# 用法：python scripts/art/seam_fix.py <主题> [<主题> ...]        读 Images/qstyle/map-<主题>-{1..N}.webp（自动探测段数），原地覆盖
#       python scripts/art/seam_fix.py --src <备份目录> <主题>     从备份读（已处理过的 webp 不能再跑一次，增益会叠乘）
#       python scripts/art/seam_fix.py --dry <主题>                只打印增益不写
#       python scripts/art/seam_fix.py --no-alpha <主题>           不加 alpha 渐变（只去暗角）
#       python scripts/art/seam_fix.py --seam 240 <主题>           覆盖重叠像素（默认 240 = qmap.js SEAM_OVERLAP）
#
# 扩图链（AI 参考图续画）出的 4~5 段地图同样适用：只要段号 1..N 连续就自动识别；
# 段号跳号（如 1,2,4）会报错退出——那通常是漏了图或段没重命名，先补齐再跑。
import os
import sys
from PIL import Image

SRC = "Images/qstyle"
SMOOTH = 120     # 列亮度平滑核（px）
MAX_GAIN = 2.2   # 单列增益上限（火山边缘 0.39 → 需要 2.5，封 2.2 防噪点）


def col_lum(im):
    """每列平均亮度（0~255），再大核居中平滑"""
    w = im.width
    lum = list(im.convert("L").resize((w, 1), Image.BOX).getdata())
    k = SMOOTH
    return [sum(lum[max(0, i - k // 2):min(w, i + k // 2)]) / len(lum[max(0, i - k // 2):min(w, i + k // 2)]) for i in range(w)]


def smoothstep(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def devignette(im, side, target, N):
    """side='left'/'right'：边缘 N px 内列亮度 → target。返回增益列数组（len=w，非边缘区 = 1）"""
    w = im.width
    lum = col_lum(im)
    gains = [1.0] * w
    rng = range(N) if side == "left" else range(w - N, w)
    for i in rng:
        d = i if side == "left" else w - 1 - i
        t = 1 - d / N                     # 0 段内 → 1 边缘
        want = 1 + (target / max(1, lum[i]) - 1) * smoothstep(t)
        gains[i] = max(0.5, min(MAX_GAIN, want))
    return gains


def apply_gains(im, gains_l, gains_r, global_gain=1.0):
    """按列乘增益（RGB 乘同一增益；逐列 paste 比逐像素快）"""
    w, h = im.size
    if abs(global_gain - 1) > 0.004:
        im = im.point(lambda v: min(255, int(v * global_gain)))
    for x in range(w):
        g = gains_l[x] * gains_r[x]
        if abs(g - 1) < 0.004:
            continue
        col = im.crop((x, 0, x + 1, h)).point(lambda v: min(255, int(v * g)))
        im.paste(col, (x, 0))
    return im


def alpha_gradient(im, k, count, N):
    """接缝侧边缘 N px 内 alpha 线性渐变：首段右 1→0、中间段左 0→1 右 1→0、末段左 0→1。im 须是 RGBA。
    先做一行 w 宽的渐变再拉伸到整高（避免逐像素循环）"""
    w, h = im.size
    ramp = [int(255 * i / (N - 1)) for i in range(N)]          # 0 → 1
    fade_out = ramp[::-1]                                        # 1 → 0
    if k == 0:
        row = [255] * (w - N) + fade_out
    elif k == count - 1:
        row = ramp + [255] * (w - N)
    else:
        row = ramp + [255] * (w - 2 * N) + fade_out
    im.putalpha(Image.frombytes("L", (w, 1), bytes(bytearray(row))).resize((w, h), Image.BILINEAR))
    return im


def find_segments(theme, src, max_seg=12):
    """探测主题的全部段图（map-<主题>-1..N.webp），返回路径列表。
    先收集所有存在的段号再查空洞：1,2,4 → 报缺 3（break-at-first-missing 会把 4 静默截掉）"""
    present = [i for i in range(1, max_seg + 1)
               if os.path.exists(os.path.join(src, f"map-{theme}-{i}.webp"))]
    if not present:
        return []
    missing = [i for i in range(present[0], present[-1] + 1) if i not in present]
    if missing:
        sys.exit(f"!! {theme} 段号跳号（缺 {missing}）——扩图链漏了图或没改名，补齐成连续的段号再跑")
    return [os.path.join(src, f"map-{theme}-{i}.webp") for i in present]


def fix(theme, dry=False, src=SRC, alpha=True, seam=240):
    N = seam                                    # 重叠像素宽（qmap.js SEAM_OVERLAP）
    paths = find_segments(theme, src)
    if not paths:
        print(f"!! 缺 {theme} 的任何段图")
        return
    count = len(paths)
    if count > 1:
        print(f"[{theme}] 探测到 {count} 段")
    ims = [Image.open(p).convert("RGB") for p in paths]
    w = ims[0].width
    # 2. 段间对齐：目标 = 第 1 段中间亮度（扩图链出的段接缝处亮度本就近乎连续，直接对齐足够；
    #    元宝分开出的 3 段才有亮度漂移，由每段增益一步对齐）
    mid_lum = [sum(col_lum(im)[w // 3: 2 * w // 3]) / (w // 3) for im in ims]
    target_mid = mid_lum[0]
    globals_ = [1.0] + [max(0.6, min(1.6, target_mid / m)) for m in mid_lum[1:]]
    for k, im in enumerate(ims):
        # 1. 去暗角：只修接缝那一侧——首段右、中间段两边、末段左
        gl = devignette(im, "left", target_mid, N) if k > 0 else [1.0] * w
        gr = devignette(im, "right", target_mid, N) if k < count - 1 else [1.0] * w
        if dry:
            le = gl[0] if k > 0 else 1.0; re = gr[w - 1] if k < count - 1 else 1.0
            print(f"[{theme} seg{k+1}] mid {mid_lum[k]:6.1f} -> {target_mid:6.1f} (x{globals_[k]:.2f})  "
                  f"seam-side edge gain L {le:.2f} R {re:.2f}")
            continue
        out = apply_gains(im, gl, gr, globals_[k])
        if alpha:
            out = alpha_gradient(out.convert("RGBA"), k, count, N)
        dst = os.path.join(SRC, f"map-{theme}-{k+1}.webp")
        out.save(dst, "WEBP", quality=88, method=6)
        print(f"[{theme} seg{k+1}] {os.path.basename(dst)} {os.path.getsize(dst) // 1024} KB  mode={out.mode}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    args = sys.argv[1:]
    dry = "--dry" in args
    alpha = "--no-alpha" not in args
    src = SRC
    seam = 240
    if "--src" in args:
        i = args.index("--src"); src = args[i + 1]; del args[i:i + 2]
    if "--seam" in args:
        i = args.index("--seam"); seam = int(args[i + 1]); del args[i:i + 2]
    for t in [a for a in args if not a.startswith("--")]:
        fix(t, dry, src, alpha, seam)
