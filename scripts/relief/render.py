"""Relief du bandeau de l'État macro du Canada, étape 2 sur 2.

Lit les sorties de build_dem.py et fait relief.png : le Canada en relief
éclairé du nord-ouest, en dalle épaisse, vu en perspective (fond transparent).
La version du site :
    python3 render.py 2600 1500 47 -5 relief
puis conversion en WebP (qualité 86) : canada-relief.webp, et 1300 px de large
pour canada-relief-1300.webp. (« contours » et « ridges » sont les pistes
écartées, gardées pour mémoire.)
"""
import os
import json, math, sys
import numpy as np
import cv2
import cairocffi as cairo
from scipy.ndimage import gaussian_filter
from skimage.measure import find_contours

OUT = os.environ.get("RELIEF_OUT", "relief-out")
OW, OH = int(sys.argv[1]) if len(sys.argv) > 1 else 2600, int(sys.argv[2]) if len(sys.argv) > 2 else 1500
TILT = math.radians(float(sys.argv[3]) if len(sys.argv) > 3 else 47)   # plane tilt away from viewer
ROT = math.radians(float(sys.argv[4]) if len(sys.argv) > 4 else -5)    # in-plane rotation
WHICH = sys.argv[5] if len(sys.argv) > 5 else "both"

dem = np.load(f"{OUT}/dem.npy")
mask = np.load(f"{OUT}/mask.npy")   # land minus big lakes
land = np.load(f"{OUT}/land.npy")   # land including lakes
geom = json.load(open(f"{OUT}/geom.json"))
proj = json.load(open(f"{OUT}/proj.json"))
H, W = dem.shape
R = 6371000.0
px_m = proj["scale"] * R

# ---------------- perspective ----------------
cx, cy = W / 2, H / 2
FOCAL = 2.4 * W

def persp(u, v):
    x, y = u - cx, v - cy
    x1 = x * math.cos(ROT) - y * math.sin(ROT)
    y1 = x * math.sin(ROT) + y * math.cos(ROT)
    z = -y1 * math.sin(TILT)
    y2 = y1 * math.cos(TILT)
    s = FOCAL / (FOCAL + z)
    return x1 * s, y2 * s

# fit the land's bounding box into the output, leaving room below for the wall and shadow
ys, xs = np.where(land > 0.5)
box = [(xs.min(), ys.min()), (xs.max(), ys.min()), (xs.max(), ys.max()), (xs.min(), ys.max())]
pts = np.array([persp(u, v) for u, v in box] + [persp(u, v) for u, v in [(0, 0), (W, 0), (W, H), (0, H)]][:0])
# use the actual land outline extent (rotated box corners can overshoot)
sample = np.array([persp(u, v) for u, v in zip(xs[::97], ys[::97])])
minx, miny = sample.min(0); maxx, maxy = sample.max(0)
MARGIN_X, MARGIN_TOP, MARGIN_BOT = 0.03 * OW, 0.03 * OH, 0.09 * OH
k = min((OW - 2 * MARGIN_X) / (maxx - minx), (OH - MARGIN_TOP - MARGIN_BOT) / (maxy - miny))
ox = (OW - k * (maxx - minx)) / 2 - k * minx
oy = MARGIN_TOP - k * miny

def to_screen(u, v):
    X, Y = persp(u, v)
    return X * k + ox, Y * k + oy

src = np.float32([[0, 0], [W, 0], [W, H], [0, H]])
dst = np.float32([to_screen(*p) for p in src])
Hm = cv2.getPerspectiveTransform(src, dst)

def warp(img, interp=cv2.INTER_LINEAR):
    return cv2.warpPerspective(img, Hm, (OW, OH), flags=interp, borderMode=cv2.BORDER_CONSTANT, borderValue=0)

def depth_of(u, v):
    x, y = u - cx, v - cy
    y1 = x * math.sin(ROT) + y * math.cos(ROT)
    return -y1 * math.sin(TILT)

def hexrgb(h):
    h = h.lstrip("#"); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32)

# ---------------- B: relief ----------------
def relief():
    d = gaussian_filter(np.maximum(dem, 0), 0.8)
    gy, gx = np.gradient(d, px_m)
    EX = 16.0
    nx, ny, nz = -EX * gx, EX * gy, np.ones_like(d)   # ny: north = -row
    nrm = np.sqrt(nx ** 2 + ny ** 2 + nz ** 2)
    nx, ny, nz = nx / nrm, ny / nrm, nz / nrm
    def light(az, alt):
        az, alt = math.radians(az), math.radians(alt)
        L = (math.cos(alt) * math.sin(az), math.cos(alt) * math.cos(az), math.sin(alt))
        return np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1), math.sin(alt)
    s1, f1 = light(315, 42); s2, f2 = light(280, 55); s3, f3 = light(350, 60)
    shade = 0.6 * s1 + 0.2 * s2 + 0.2 * s3
    flat = 0.6 * f1 + 0.2 * f2 + 0.2 * f3
    rel = shade / flat
    stops = [(0.25, "#3b4f86"), (0.7, "#a9b8da"), (1.0, "#e4eaf6"), (1.18, "#ffffff")]
    xs_ = np.array([s for s, _ in stops]); cols = np.stack([hexrgb(c) for _, c in stops])
    r = np.clip(rel, xs_[0], xs_[-1])
    rgb = np.stack([np.interp(r, xs_, cols[:, i]) for i in range(3)], -1)
    # gentle height tint: high ground a touch brighter, low coastal plains a touch cooler
    hgt = np.clip(d / 2500, 0, 1)[..., None]
    rgb = rgb * (0.94 + 0.08 * hgt)
    lake = np.clip(land - mask, 0, 1)[..., None]
    rgb = rgb * (1 - lake) + hexrgb("#8fa2cc") * lake
    rgb = np.clip(rgb, 0, 255).astype(np.uint8)

    top = warp(rgb)
    a_top = warp((land * 255).astype(np.uint8)).astype(np.float32) / 255

    T = int(0.012 * OH)  # wall thickness in px
    canvas = np.zeros((OH, OW, 4), np.float32)
    # soft contact shadow
    sh = np.roll(a_top, T + int(0.012 * OH), axis=0)
    sh = cv2.GaussianBlur(sh, (0, 0), 0.016 * OH)
    canvas[..., 3] = np.maximum(canvas[..., 3], sh * 0.55)
    canvas[..., :3] = hexrgb("#000716")
    # wall, painted far to near
    wall_top, wall_bot = hexrgb("#4a5f95"), hexrgb("#14275a")
    for i in range(T, 0, -1):
        a = np.roll(a_top, i, axis=0)
        c = wall_bot + (wall_top - wall_bot) * (1 - i / T) ** 1.5
        canvas[..., :3] = canvas[..., :3] * (1 - a[..., None]) + c * a[..., None]
        canvas[..., 3] = np.maximum(canvas[..., 3], a)
    # top face
    canvas[..., :3] = canvas[..., :3] * (1 - a_top[..., None]) + top.astype(np.float32) * a_top[..., None]
    canvas[..., 3] = np.maximum(canvas[..., 3], a_top)
    out = np.clip(canvas, 0, 255)
    out[..., 3] = np.clip(canvas[..., 3] * 255, 0, 255)
    bgra = out[..., [2, 1, 0, 3]].astype(np.uint8)
    cv2.imwrite(f"{OUT}/relief.png", bgra)
    print("relief done")

# ---------------- A: contours ----------------
def contours():
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, OW, OH)
    ctx = cairo.Context(surf)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND); ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    zs = [depth_of(u, v) for u, v in box]
    zmin, zmax = min(zs), max(zs)

    def fade(z):  # far lines fainter
        t = (z - zmin) / (zmax - zmin + 1e-9)
        return 1 - 0.5 * t

    LIFT = float(sys.argv[6]) if len(sys.argv) > 6 else 0.0   # DEM px per 1000 m
    def scr3(u, v, h):
        x, y = u - cx, v - cy
        x1 = x * math.cos(ROT) - y * math.sin(ROT)
        y1 = x * math.sin(ROT) + y * math.cos(ROT)
        yp = y1 * math.cos(TILT) - h * math.sin(TILT)
        zp = -y1 * math.sin(TILT) - h * math.cos(TILT)
        s_ = FOCAL / (FOCAL + zp)
        return x1 * s_ * k + ox, yp * s_ * k + oy
    HCUR = [0.0]
    def path(points):
        first = True
        for u, v in points:
            X, Y = scr3(u, v, HCUR[0])
            if first: ctx.move_to(X, Y); first = False
            else: ctx.line_to(X, Y)

    # graticule on the plane: parallels and meridians, faint
    # (reuse the inverse projection from build_dem via proj.json)
    p1, p2, p0, l0 = map(math.radians, (49.0, 77.0, 63.390675, -91.866667))
    n = math.log(math.cos(p1) / math.cos(p2)) / math.log(math.tan(math.pi / 4 + p2 / 2) / math.tan(math.pi / 4 + p1 / 2))
    F = math.cos(p1) * math.tan(math.pi / 4 + p1 / 2) ** n / n
    rho0 = F / math.tan(math.pi / 4 + p0 / 2) ** n
    def ll2px(lon, lat):
        rho = F / math.tan(math.pi / 4 + math.radians(lat) / 2) ** n
        t = n * (math.radians(lon) - l0)
        x, y = rho * math.sin(t), rho0 - rho * math.cos(t)
        return (x - proj["xmin"]) / proj["scale"], (proj["ymax"] - y) / proj["scale"]
    ctx.set_source_rgba(0.62, 0.71, 0.9, 0.22); ctx.set_line_width(1.4)
    ctx.set_dash([3, 8])
    for lat in (40, 50, 60, 70, 80):
        path([ll2px(lon, lat) for lon in np.linspace(-150, -45, 120)]); ctx.stroke()
    for lon in range(-150, -40, 10):
        path([ll2px(lon, lat) for lat in np.linspace(40, 84, 60)]); ctx.stroke()
    ctx.set_dash([])

    # faint land fill so the shape reads as a plate
    for ring in geom["land"]:
        if len(ring) < 3: continue
        path(ring); ctx.close_path()
    ctx.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    ctx.set_source_rgba(0.55, 0.66, 0.9, 0.06); ctx.fill()

    d = gaussian_filter(np.maximum(dem, 0), 3.0)
    m = land > 0.5
    levels = list(range(150, 4001, 150))
    count = 0
    for lev in levels:
        idx = lev % 600 == 0
        HCUR[0] = lev / 1000 * LIFT
        for c in find_contours(d, lev, mask=m):
            if len(c) < 14: continue
            pts = c[:, ::-1]  # (col,row)
            # light simplification
            pts = cv2.approxPolyDP(pts.astype(np.float32).reshape(-1, 1, 2), 0.6, False).reshape(-1, 2)
            if len(pts) < 3: continue
            z = np.mean([depth_of(u, v) for u, v in pts[:: max(1, len(pts) // 8)]])
            a = (0.9 if idx else 0.5) * fade(z)
            ctx.set_source_rgba(0.68, 0.77, 0.94, a)
            ctx.set_line_width(1.9 if idx else 1.1)
            path(pts); ctx.stroke(); count += 1
    # lakes and coast
    HCUR[0] = 0.0
    for ring in geom["lakes"]:
        a = np.array(ring); u, v = a[:, 0].mean(), a[:, 1].mean()
        if not (0 <= int(v) < H and 0 <= int(u) < W and land[int(v), int(u)] > 0.5): continue
        path(ring); ctx.close_path()
    ctx.set_source_rgba(0.75, 0.82, 0.96, 0.55); ctx.set_line_width(1.2); ctx.stroke()
    for ring in geom["land"]:
        if len(ring) < 3: continue
        path(ring); ctx.close_path()
    ctx.set_source_rgba(0.89, 0.92, 0.98, 0.95); ctx.set_line_width(1.8); ctx.stroke()
    surf.write_to_png(f"{OUT}/contours.png")
    print("contours done", count)

def ridges():
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, OW, OH)
    ctx = cairo.Context(surf)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND); ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    STEP = int(sys.argv[6]) if len(sys.argv) > 6 else 14
    EXH = float(sys.argv[7]) if len(sys.argv) > 7 else 11.0   # DEM px per 1000 m
    d = gaussian_filter(np.maximum(dem, 0), 1.4)
    navy = (3 / 255, 29 / 255, 88 / 255)
    def scr(u, v, h):
        x, y = u - cx, v - cy
        x1 = x * math.cos(ROT) - y * math.sin(ROT)
        y1 = x * math.sin(ROT) + y * math.cos(ROT)
        yp = y1 * math.cos(TILT) - h * math.sin(TILT)
        zp = -y1 * math.sin(TILT) - h * math.cos(TILT)
        s_ = FOCAL / (FOCAL + zp)
        return x1 * s_ * k + ox, yp * s_ * k + oy
    rows = list(range(int(ys.min()), int(ys.max()) + 1, STEP))
    nrows = len(rows)
    for ri, v in enumerate(rows):
        on = land[v] > 0.5
        if not on.any(): continue
        h = d[v] / 1000 * EXH
        # split into land runs
        idx = np.where(on)[0]
        breaks = np.where(np.diff(idx) > 1)[0]
        starts = np.r_[idx[0], idx[breaks + 1]]; ends = np.r_[idx[breaks], idx[-1]]
        t = ri / max(1, nrows - 1)          # 0 far .. 1 near
        alpha = 0.45 + 0.5 * t
        for a0, a1 in zip(starts, ends):
            if a1 - a0 < 3: continue
            us = np.arange(a0, a1 + 1, 2)
            top = [scr(u, v, h[u]) for u in us]
            base = [scr(u, v, 0) for u in us[::-1]]
            ctx.move_to(*top[0])
            for p in top[1:]: ctx.line_to(*p)
            for p in base: ctx.line_to(*p)
            ctx.close_path()
            ctx.set_source_rgb(*navy); ctx.fill()
            ctx.move_to(*top[0])
            for p in top[1:]: ctx.line_to(*p)
            ctx.set_source_rgba(0.82, 0.87, 0.97, alpha); ctx.set_line_width(1.5)
            ctx.stroke()
    surf.write_to_png(f"{OUT}/ridges.png")
    print("ridges done", nrows)

if WHICH in ("both", "relief"): relief()
if WHICH == "ridges": ridges()
if WHICH in ("both", "contours"): contours()
