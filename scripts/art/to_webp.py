import sys

try:
    from PIL import Image
except ImportError as e:
    sys.exit(f"[scripts/art] Missing dependency: {e.name}.  Install with:  pip install -r scripts/art/requirements.txt")
import os
for p in sys.argv[1:]:
    im = Image.open(p).convert("RGBA")
    out = os.path.splitext(p)[0] + ".webp"
    im.save(out, "WEBP", quality=90, method=6)
    print(f"{os.path.basename(p)}: png={os.path.getsize(p)//1024} KB  webp={os.path.getsize(out)//1024} KB")
