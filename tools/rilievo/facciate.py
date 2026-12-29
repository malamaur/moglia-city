"""Colore, piani e tetto delle facciate, misurati sulle foto.

  python3 tools/rilievo/facciate.py foto foto/*.jpg         dove è stata scattata e quali edifici inquadra
  python3 tools/rilievo/facciate.py misura F.jpg --muro 0.3,0.4,0.5,0.6 [--muro ...] [--bianco x0,y0,x1,y1]
  python3 tools/rilievo/facciate.py scrivi ID --col '#d9a05b' --foto F.jpg [--piani 2] [--h 6.8]
                                          [--tetto falde|padiglione|piano] [--tc '#a5573c'] [--da-verificare] [--nota ...]

I riquadri sono frazioni 0-1 della foto già raddrizzata (x da sinistra, y dall'alto).
Ammesse solo foto proprie o con licenza aperta (Wikimedia Commons, Mapillary: --licenza obbligatoria).
Google Street View no: i suoi termini vietano di ricavarne modelli e texture.
"""
import argparse
import math
import os
import re
import sys

from PIL import Image, ImageDraw, ImageOps

import comune as C

DECLINAZIONE = 4.0   # gradi, nord magnetico -> geografico nella Bassa mantovana


def leggi_exif(path):
    img = Image.open(path)
    ex = img.getexif()
    gps, sub = ex.get_ifd(0x8825), ex.get_ifd(0x8769)
    r = {"data": sub.get(0x9003) or ex.get(0x0132)}
    try:
        def gradi(v, rif, neg):
            g = float(v[0]) + float(v[1]) / 60 + float(v[2]) / 3600
            return -g if rif == neg else g
        r["lat"], r["lon"] = gradi(gps[2], gps.get(1), "S"), gradi(gps[4], gps.get(3), "W")
    except (KeyError, TypeError, ZeroDivisionError, IndexError, ValueError):
        pass
    try:
        r["dir"] = (float(gps[17]) + (DECLINAZIONE if gps.get(16) == "M" else 0)) % 360
    except (KeyError, TypeError, ZeroDivisionError, ValueError):
        pass
    w, h = ImageOps.exif_transpose(img).size
    f35 = sub.get(0xA405)
    # campo orizzontale: la focale equivalente è riferita al lato lungo (36 mm)
    r["fov"] = 2 * math.degrees(math.atan(36 * w / max(w, h) / 2 / float(f35))) if f35 else 65.0
    r["fov_stimato"] = not f35
    return r


def inquadrati(m, x, z, dir_, fov, portata=90.0, raggi=121):
    """Edifici visti dal punto, con la fascia di foto occupata (frazioni 0-1). Il primo muro copre gli altri."""
    vicini = [e for e in m.edifici if math.hypot(max(e["box"][0] - x, 0, x - e["box"][2]),
                                                 max(e["box"][1] - z, 0, z - e["box"][3])) < portata]
    visti = {}
    for k in range(raggi):
        u = k / (raggi - 1)
        ang = math.radians(dir_) + math.atan((2 * u - 1) * math.tan(math.radians(fov) / 2))
        dx, dz = math.sin(ang), -math.cos(ang)
        best = (portata, None)
        for e in vicini:
            pt = C.punti(e["p"])
            for (ax, az), (bx, bz) in zip(pt, pt[1:] + pt[:1]):
                ex, ez = bx - ax, bz - az
                det = ex * dz - ez * dx
                if abs(det) < 1e-9:
                    continue
                t = (ex * (az - z) - ez * (ax - x)) / det
                s = (dx * (az - z) - dz * (ax - x)) / det
                if 0.3 < t < best[0] and 0 <= s <= 1:
                    best = (t, e)
        if best[1]:
            visti.setdefault(best[1]["id"], []).append((u, best[0]))
    return [(m.per_id[i], min(v)[0], max(v)[0], min(d for _, d in v)) for i, v in
            sorted(visti.items(), key=lambda t: -len(t[1]))]


def descrivi(m, e):
    nome = f' "{e["n"]}"' if e["n"] else ""
    return f'{e["id"]}{nome}{"  [A MANO: non toccare]" if e["id"] in m.a_mano else ""}'


def foto(a):
    m = C.Mappa()
    for path in a.file:
        r = leggi_exif(path)
        print(f"\n{path}  ({r['data'] or 'senza data'})")
        if "lat" not in r:
            print("  nessun GPS: riconosci l'edificio da insegne, civico o via e trova l'id con `verifica.py zona`")
            continue
        x, z = m.gioco(r["lon"], r["lat"])
        print(f"  posizione {x:.1f},{z:.1f}  https://www.openstreetmap.org/?mlat={r['lat']:.6f}&mlon={r['lon']:.6f}#map=19/{r['lat']:.6f}/{r['lon']:.6f}")
        if "dir" not in r:
            print("  nessuna bussola. Edifici più vicini:")
            for e in sorted(m.edifici, key=lambda e: C.dist_bordo(x, z, e["p"]) if abs(e["x"] - x) + abs(e["z"] - z) < 200 else 1e9)[:6]:
                print(f"    {descrivi(m, e)}  a {C.dist_bordo(x, z, e['p']):.0f} m")
            continue
        print(f"  direzione {r['dir']:.0f}°, campo {r['fov']:.0f}°{' (stimato)' if r['fov_stimato'] else ''}. "
              "GPS ±5 m e bussola ±15°: conferma sempre guardando la foto.")
        for e, u0, u1, d in inquadrati(m, x, z, r["dir"], r["fov"]):
            print(f"    {descrivi(m, e)}  a {d:.0f} m, fascia {u0:.2f}-{u1:.2f}")


def rett(s):
    v = [float(t) for t in s.split(",")]
    if len(v) != 4 or not (0 <= v[0] < v[2] <= 1 and 0 <= v[1] < v[3] <= 1):
        raise argparse.ArgumentTypeError("servono x0,y0,x1,y1 tra 0 e 1, con x0<x1 e y0<y1")
    return v


def hexcol(s):
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", s):
        raise argparse.ArgumentTypeError("colore come #rrggbb")
    return s.lower()


def lin(v):
    v /= 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def srgb(v):
    v = min(max(v, 0.0), 1.0)
    return round(255 * (12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055))


def colore_zona(img, r):
    """Mediana per canale dopo aver tolto il 20% più scuro e più chiaro (fughe, ombre, riflessi)."""
    w, h = img.size
    z = img.crop((int(r[0] * w), int(r[1] * h), max(int(r[2] * w), int(r[0] * w) + 1), max(int(r[3] * h), int(r[1] * h) + 1)))
    z.thumbnail((200, 200))
    px = sorted(z.convert("RGB").getdata(), key=sum)
    k = len(px) // 5
    px = px[k:len(px) - k] or px
    med = tuple(sorted(c)[len(px) // 2] for c in zip(*px))
    return med, (sum(px[-1]) - sum(px[0])) / 3


def misura(a):
    img = ImageOps.exif_transpose(Image.open(a.foto)).convert("RGB")
    zone = [colore_zona(img, r) for r in a.muro]
    med = tuple(sorted(c)[len(zone) // 2] for c in zip(*(z[0] for z in zone)))
    out = [lin(v) for v in med]
    if a.bianco:
        b, _ = colore_zona(img, a.bianco)
        if max(b) >= 252:
            print("ATTENZIONE: il riferimento bianco è bruciato, scegline un altro")
        # il riferimento (intonaco bianco, cornice, riga stradale) diventa neutro con riflettanza 0,80
        out = [v * 0.80 / max(lin(c), 1e-3) for v, c in zip(out, b)]
    ris = "#%02x%02x%02x" % tuple(srgb(v) for v in out)
    for r, (c, sp) in zip(a.muro, zone):
        print(f"  zona {r}: #%02x%02x%02x  dispersione {sp:.0f}" % c + ("  <- disomogenea: dentro c'è altro oltre al muro?" if sp > 45 else ""))
    if max(sum(z[0]) for z in zone) - min(sum(z[0]) for z in zone) > 120:
        print("ATTENZIONE: zone molto diverse tra loro (sole e ombra?)")
    if not a.bianco:
        print("senza riferimento bianco il colore risente della luce: usalo solo se la foto è in ombra uniforme o nuvolo")
    d = ImageDraw.Draw(img)
    w, h = img.size
    for r, c in [(r, "red") for r in a.muro] + ([(a.bianco, "cyan")] if a.bianco else []):
        d.rectangle([r[0] * w, r[1] * h, r[2] * w, r[3] * h], outline=c, width=max(3, w // 300))
    img.thumbnail((1400, 1400))
    os.makedirs(C.CACHE, exist_ok=True)
    prov = os.path.join(C.CACHE, "provino.png")
    tela = Image.new("RGB", (img.width, img.height + 90), ris)   # striscia col colore misurato sotto la foto
    tela.paste(img, (0, 0))
    tela.save(prov)
    print("colore:", ris)
    print("provino da guardare:", os.path.relpath(prov, C.RADICE))


def scrivi(a):
    m = C.Mappa()
    e = m.trova(a.id)
    if e["id"] in m.a_mano:
        sys.exit(f"{e['id']} è modellato a mano nel codice: non si tocca dal rilievo")
    d = C.leggi(C.FACCIATE, {"edifici": {}})
    r = d["edifici"].setdefault(e["id"], {})
    nuovi = {k: v for k, v in (("col", a.col), ("piani", a.piani), ("h", a.h), ("tetto", a.tetto), ("tc", a.tc),
                               ("nota", a.nota), ("licenza", a.licenza)) if v is not None}
    if a.h is not None and not 2 <= a.h <= 30:
        sys.exit("altezza fuori scala (2-30 m alla gronda)")
    r.update(nuovi, x=round(e["x"], 1), z=round(e["z"], 1), area=round(e["area"]),
             stato="da_verificare" if a.da_verificare else "ok")
    r["foto"] = sorted(set(r.get("foto", [])) | {os.path.basename(f) for f in a.foto})
    C.scrivi(C.FACCIATE, d)
    print(e["id"], r)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(required=True)
    s = sub.add_parser("foto"); s.set_defaults(f=foto); s.add_argument("file", nargs="+")
    s = sub.add_parser("misura"); s.set_defaults(f=misura)
    s.add_argument("foto"); s.add_argument("--muro", type=rett, action="append", required=True); s.add_argument("--bianco", type=rett)
    s = sub.add_parser("scrivi"); s.set_defaults(f=scrivi)
    s.add_argument("id"); s.add_argument("--foto", action="append", required=True)
    s.add_argument("--col", type=hexcol); s.add_argument("--tc", type=hexcol); s.add_argument("--piani", type=int)
    s.add_argument("--h", type=float); s.add_argument("--tetto", choices=["falde", "padiglione", "piano"])
    s.add_argument("--nota"); s.add_argument("--licenza"); s.add_argument("--da-verificare", action="store_true")
    # gli id cominciano spesso con "-": argparse li scambierebbe per opzioni
    argv = sys.argv[1:]
    if argv[:1] == ["scrivi"] and len(argv) > 1 and re.match(r"-?\d", argv[1]):
        argv = ["scrivi"] + argv[2:] + ["--", argv[1]]
    a = ap.parse_args(argv)
    a.f(a)
