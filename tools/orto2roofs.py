"""Campiona dall'ortofoto reale il colore del tetto di ogni edificio di Moglia.

Fonte: Ortofoto 2024 della Regione Lombardia (WMS pubblico).
Licenza del dato: AGEA 2024, CC BY 4.0. Attribuzione obbligatoria:
  "Ortofoto AGEA 2024 - Regione Lombardia (CC BY 4.0)".

Uso:
  python3 tools/orto2roofs.py

Legge data/moglia.json, per ogni edificio prende i pixel dell'ortofoto
dentro la sagoma OSM, ne calcola il colore mediano e scrive data/roofs.json.
Il gioco usa quel colore su una texture di coppi pulita: la foto intera
incollata sul tetto low-poly sembrava una macchia.
I riquadri scaricati restano in .cache/orto/ e non vengono riscaricati.
"""
import colorsys
import json
import math
import os
import statistics
import sys
import time
import urllib.parse
import urllib.request

from PIL import Image, ImageDraw

SRC = "data/moglia.json"
DST = "data/roofs.json"
CACHE = ".cache/orto"

WMS = ("https://www.cartografia.servizirl.it/arcgis5/services/BaseMap/"
       "Ortofoto2024/ImageServer/WMSServer")

MPP = 0.20          # metri per pixel richiesti
TILE_M = 500.0      # lato del riquadro in metri
OVERLAP_M = 20.0    # margine sovrapposto tra riquadri


def lonlat(x, z, lat0, lon0, kx, kz):
    return lon0 + x / kx, lat0 - z / kz


def fetch_wms(x0, z0, x1, z1, d):
    """Scarica il riquadro [x0..x1, z0..z1] in metri. Ritorna Image (nord in alto)."""
    lat0, lon0 = d["lat0"], d["lon0"]
    kx = math.cos(math.radians(lat0)) * 111320.0
    kz = 110574.0
    lon0_, lat_n = lonlat(x0, z0, lat0, lon0, kx, kz)
    lon1_, lat_s = lonlat(x1, z1, lat0, lon0, kx, kz)
    w = max(1, int(round((x1 - x0) / MPP)))
    h = max(1, int(round((z1 - z0) / MPP)))
    q = urllib.parse.urlencode({
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap",
        "LAYERS": "0", "CRS": "CRS:84",
        "BBOX": f"{lon0_},{lat_s},{lon1_},{lat_n}",
        "WIDTH": w, "HEIGHT": h, "FORMAT": "image/jpeg",
    })
    req = urllib.request.Request(WMS + "?" + q, headers={"User-Agent": "moglia-city-dev"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return Image.open(r).convert("RGB")


def tile_image(tx, tz, d, cache):
    """Scarica (o legge dalla cache) il riquadro con sovrapposizione."""
    name = f"{int(tx)}_{int(tz)}.jpg"
    path = os.path.join(cache, name)
    if os.path.exists(path):
        try:
            return Image.open(path).convert("RGB")
        except Exception:
            os.remove(path)
    img = fetch_wms(tx - OVERLAP_M, tz - OVERLAP_M,
                     tx + TILE_M + OVERLAP_M, tz + TILE_M + OVERLAP_M, d)
    os.makedirs(cache, exist_ok=True)
    img.save(path, quality=92)
    return img


def poly_bbox(p):
    xs = p[0::2]
    zs = p[1::2]
    return min(xs), min(zs), max(xs), max(zs)


def median_color(img, poly, ox, oz):
    """Colore mediano dei pixel dentro la sagoma. Esclude ombre e vegetazione."""
    pts = [((x - ox) / MPP, (z - oz) / MPP) for x, z in zip(poly[0::2], poly[1::2])]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    x0 = max(0, int(math.floor(min(xs))) - 1)
    y0 = max(0, int(math.floor(min(ys))) - 1)
    x1 = min(img.width, int(math.ceil(max(xs))) + 2)
    y1 = min(img.height, int(math.ceil(max(ys))) + 2)
    if x1 - x0 < 2 or y1 - y0 < 2:
        return None
    crop = img.crop((x0, y0, x1, y1))
    mask = Image.new("L", crop.size, 0)
    ImageDraw.Draw(mask).polygon([(x - x0, y - y0) for x, y in pts], fill=255)

    px = crop.load()
    mk = mask.load()
    rs, gs, bs = [], [], []
    step = 2 if max(crop.width, crop.height) > 80 else 1
    for yy in range(0, crop.height, step):
        for xx in range(0, crop.width, step):
            if not mk[xx, yy]:
                continue
            r, g, b = px[xx, yy]
            s = r + g + b
            if s < 105:          # ombra o tetto nero
                continue
            if s > 738:          # riflesso / sovraesposto
                continue
            if g > r + 12 and g > b + 12:  # prato/alberi dentro la sagoma
                continue
            rs.append(r); gs.append(g); bs.append(b)
    if not rs:
        return None
    return (int(statistics.median(rs)), int(statistics.median(gs)), int(statistics.median(bs)))


def readable(rgb):
    """Rende il colore leggibile nel gioco: le foto sono slavate, i tetti no."""
    r, g, b = rgb
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    s = min(max(s * 1.7 + 0.12, 0.16), 0.55)
    v = min(max(v * 0.92, 0.42), 0.66)
    r, g, b = colorsys.hsv_to_rgb(h, s, v)
    return "#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255))


def main():
    if not os.path.exists(SRC):
        sys.exit(f"manca {SRC}: lancia prima npm run data")
    d = json.load(open(SRC))
    buildings = d["buildings"]
    ex0, ez0, ex1, ez1 = d["ext"]
    cache = os.path.join(CACHE, f"{d['lat0']:.6f}_{d['lon0']:.6f}")

    tx0 = math.floor((ex0 - 60) / TILE_M) * TILE_M
    tz0 = math.floor((ez0 - 60) / TILE_M) * TILE_M
    tx1 = math.ceil((ex1 + 60) / TILE_M) * TILE_M
    tz1 = math.ceil((ez1 + 60) / TILE_M) * TILE_M
    tiles = [(tx, tz) for tz in range(int(tz0), int(tz1), int(TILE_M))
             for tx in range(int(tx0), int(tx1), int(TILE_M))]
    print(f"edifici: {len(buildings)}  riquadri: {len(tiles)}")

    colors = [None] * len(buildings)
    pending = {}
    for bi, bd in enumerate(buildings):
        minx, minz, maxx, maxz = poly_bbox(bd["p"])
        tx = math.floor(((minx + maxx) / 2 - tx0) / TILE_M)
        tz = math.floor(((minz + maxz) / 2 - tz0) / TILE_M)
        key = (int(tx0 + tx * TILE_M), int(tz0 + tz * TILE_M))
        pending.setdefault(key, []).append(bi)

    for (tx, tz), items in sorted(pending.items()):
        img = tile_image(tx, tz, d, cache)
        ox, oz = tx - OVERLAP_M, tz - OVERLAP_M
        for bi in items:
            bd = buildings[bi]
            rgb = median_color(img, bd["p"], ox, oz)
            if rgb:
                colors[bi] = readable(rgb)
        print(f"  riquadro {tx},{tz}: {len(items)} edifici")

    # fallback per gli edifici senza pixel validi
    for bi, bd in enumerate(buildings):
        if colors[bi] is None:
            colors[bi] = "#b7b3aa" if bd["k"] == "i" else "#a96448"

    out = {
        "colors": colors,
        "credit": "Ortofoto AGEA 2024 - Regione Lombardia (CC BY 4.0)",
    }
    tmp = DST + ".tmp"
    with open(tmp, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    os.replace(tmp, DST)

    missing = sum(1 for c in colors if c is None)
    print(f"colori: {len(colors)} edifici, json {os.path.getsize(DST) / 1024:.0f} KB, "
          f"fallback {missing}")


if __name__ == "__main__":
    main()
