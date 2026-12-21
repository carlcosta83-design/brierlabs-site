"""Relief du bandeau de l'État macro du Canada, étape 1 sur 2.

Construit une grille d'altitude et un masque terre/lacs du Canada, en
projection conique conforme de Lambert (celle de Statistique Canada).
Étape 2 : render.py (fait canada-relief.webp).

Données (dans $RELIEF_DATA, par défaut ./relief-data) :
  tiles/5_x_y.png  AWS Terrain Tiles (encodage terrarium), zoom 5, x 3 à 11, y 1 à 11 :
      for y in $(seq 1 11); do for x in $(seq 3 11); do
        curl -s -o tiles/5_${x}_${y}.png https://elevation-tiles-prod.s3.amazonaws.com/terrarium/5/$x/$y.png
      done; done
  ne_10m_admin_0_countries.geojson, ne_10m_lakes.geojson  (Natural Earth, domaine public)
      https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/<nom>.geojson
Sorties (dans $RELIEF_OUT, par défaut ./relief-out) :
  dem.npy, mask.npy (terre sans grands lacs), land.npy (terre), geom.json, proj.json

    python3 build_dem.py 2200
"""
import json, math, os, sys
import numpy as np
import cv2
from PIL import Image

DATA = os.environ.get("RELIEF_DATA", "relief-data")
OUT = os.environ.get("RELIEF_OUT", "relief-out")
os.makedirs(OUT, exist_ok=True)
Z, X0, X1, Y0, Y1 = 5, 3, 11, 1, 11
W = int(sys.argv[1]) if len(sys.argv) > 1 else 2200

# ---- elevation mosaic (web mercator) ----
tw = (X1 - X0 + 1) * 256
th = (Y1 - Y0 + 1) * 256
elev = np.zeros((th, tw), np.float32)
for x in range(X0, X1 + 1):
    for y in range(Y0, Y1 + 1):
        a = np.asarray(Image.open(f"{DATA}/tiles/{Z}_{x}_{y}.png").convert("RGB")).astype(np.float32)
        e = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        elev[(y - Y0) * 256:(y - Y0 + 1) * 256, (x - X0) * 256:(x - X0 + 1) * 256] = e
N = 256 * 2 ** Z

def merc_px(lon, lat):
    lat = np.clip(lat, -85.05, 85.05)
    px = (lon + 180) / 360 * N - X0 * 256
    r = np.radians(lat)
    py = (1 - np.log(np.tan(r) + 1 / np.cos(r)) / math.pi) / 2 * N - Y0 * 256
    return px, py

# ---- Statistics Canada Lambert conformal conic (spherical) ----
p1, p2, p0, l0 = map(math.radians, (49.0, 77.0, 63.390675, -91.866667))
n = math.log(math.cos(p1) / math.cos(p2)) / math.log(math.tan(math.pi / 4 + p2 / 2) / math.tan(math.pi / 4 + p1 / 2))
F = math.cos(p1) * math.tan(math.pi / 4 + p1 / 2) ** n / n
rho0 = F / math.tan(math.pi / 4 + p0 / 2) ** n

def fwd(lon, lat):
    lon = np.radians(lon); lat = np.radians(lat)
    rho = F / np.tan(np.pi / 4 + lat / 2) ** n
    t = n * (lon - l0)
    return rho * np.sin(t), rho0 - rho * np.cos(t)

def inv(x, y):
    rho = np.sqrt(x ** 2 + (rho0 - y) ** 2)
    t = np.arctan2(x, rho0 - y)
    lat = 2 * np.arctan((F / rho) ** (1 / n)) - np.pi / 2
    lon = l0 + t / n
    return np.degrees(lon), np.degrees(lat)

# ---- Canada polygons ----
def polys_of(feature):
    g = feature["geometry"]
    return g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]

countries = json.load(open(f"{DATA}/ne_10m_admin_0_countries.geojson"))
can = [f for f in countries["features"] if f["properties"].get("ADM0_A3") == "CAN"][0]
polys = polys_of(can)

allx, ally = [], []
proj_polys = []
for poly in polys:
    rings = []
    for ring in poly:
        a = np.array(ring)
        x, y = fwd(a[:, 0], a[:, 1])
        rings.append((x, y))
        allx.append(x); ally.append(y)
    proj_polys.append(rings)
allx = np.concatenate(allx); ally = np.concatenate(ally)
xmin, xmax, ymin, ymax = allx.min(), allx.max(), ally.min(), ally.max()
pad = 0.012 * (xmax - xmin)
xmin -= pad; xmax += pad; ymin -= pad; ymax += pad
scale = (xmax - xmin) / W
H = int(round((ymax - ymin) / scale))
print("grid", W, H)

def to_px(x, y):
    return (x - xmin) / scale, (ymax - y) / scale

# ---- resample DEM ----
cols, rows = np.meshgrid(np.arange(W) + 0.5, np.arange(H) + 0.5)
gx = xmin + cols * scale
gy = ymax - rows * scale
lon, lat = inv(gx, gy)
mx, my = merc_px(lon, lat)
dem = cv2.remap(elev, mx.astype(np.float32), my.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

# ---- mask (antialiased) ----
SH = 4  # sub-pixel bits
def ring_pts(x, y):
    px, py = to_px(x, y)
    return np.round(np.stack([px, py], 1) * (1 << SH)).astype(np.int32)

mask = np.zeros((H, W), np.uint8)
geom = {"W": W, "H": H, "land": [], "lakes": []}
for rings in proj_polys:
    outer = ring_pts(*rings[0])
    cv2.fillPoly(mask, [outer], 255, lineType=cv2.LINE_AA, shift=SH)
    for hole in rings[1:]:
        cv2.fillPoly(mask, [ring_pts(*hole)], 0, lineType=cv2.LINE_AA, shift=SH)
    for r in rings:
        px, py = to_px(*r)
        geom["land"].append(np.round(np.stack([px, py], 1), 2).tolist())

# big lakes inside Canada
land_only = mask.copy()
lakes = json.load(open(f"{DATA}/ne_10m_lakes.geojson"))
kept = 0
for f in lakes["features"]:
    for poly in polys_of(f):
        a = np.array(poly[0])
        if not (-142 < a[:, 0].mean() < -52 and 41.5 < a[:, 1].mean() < 84):
            continue
        x, y = fwd(a[:, 0], a[:, 1])
        px, py = to_px(x, y)
        area = 0.5 * abs(np.dot(px, np.roll(py, 1)) - np.dot(py, np.roll(px, 1)))
        if area < 150:  # square pixels; drops small lakes
            continue
        cv2.fillPoly(mask, [ring_pts(x, y)], 0, lineType=cv2.LINE_AA, shift=SH)
        geom["lakes"].append(np.round(np.stack([px, py], 1), 2).tolist())
        kept += 1
print("lakes kept", kept)

np.save(f"{OUT}/dem.npy", dem.astype(np.float32))
np.save(f"{OUT}/mask.npy", (mask / 255).astype(np.float32))
np.save(f"{OUT}/land.npy", (land_only / 255).astype(np.float32))
json.dump({"xmin":xmin,"ymax":ymax,"scale":scale}, open(f"{OUT}/proj.json","w"))
json.dump(geom, open(f"{OUT}/geom.json", "w"))
print("dem range over land", float(dem[mask > 128].min()), float(dem[mask > 128].max()))
