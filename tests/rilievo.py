"""Test degli strumenti del rilievo con dati sintetici di cui si conosce il risultato.

Costruisce un GeoPackage finto in UTM 32N partendo dalle sagome vere della mappa, con altezze note,
e controlla che tornino. Uso: npm run test:rilievo
"""
import argparse
import contextlib
import io
import json
import math
import os
import sqlite3
import struct
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
RAD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RAD, "tools", "rilievo"))
import altezze as A  # noqa: E402
import comune as C  # noqa: E402
import facciate as F  # noqa: E402
from PIL import Image  # noqa: E402


def ok(cond, msg):
    if not cond:
        sys.exit("✗ " + msg)
    print("✓ " + msg)


def lonlat_utm32(lon, lat):
    """Formula diretta indipendente (Snyder), per non provare l'inversa con se stessa."""
    a, f = 6378137.0, 1 / 298.257223563
    e2 = f * (2 - f)
    ep = e2 / (1 - e2)
    p, l = math.radians(lat), math.radians(lon - 9)
    N = a / math.sqrt(1 - e2 * math.sin(p) ** 2)
    T, Q, B = math.tan(p) ** 2, ep * math.cos(p) ** 2, l * math.cos(p)
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * p)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * p) - 35 * e2 ** 3 / 3072 * math.sin(6 * p))
    E = 0.9996 * N * (B + (1 - T + Q) * B ** 3 / 6 + (5 - 18 * T + T * T + 72 * Q - 58 * ep) * B ** 5 / 120) + 500000
    Nn = 0.9996 * (M + N * math.tan(p) * (B * B / 2 + (5 - T + 9 * Q + 4 * Q * Q) * B ** 4 / 24
                                           + (61 - 58 * T + T * T + 600 * Q - 330 * ep) * B ** 6 / 720))
    return E, Nn


m = C.Mappa()
E, N = lonlat_utm32(10.9115, 44.9335)
lon, lat = C.utm32_lonlat(E, N)
ok(abs(lon - 10.9115) < 1e-7 and abs(lat - 44.9335) < 1e-7, f"UTM 32N ({E:.1f}, {N:.1f}) -> lon/lat entro 1 cm")
ok(len(m.per_id) == len(m.edifici), f"id univoci per {len(m.edifici)} edifici")


def gpkg(p, dz=1):  # MultiPolygonZ, come i dati ufficiali
    pt = [lonlat_utm32(*m.lonlat(x + SP[0], z + SP[1])) for x, z in C.punti(p)]
    pt.append(pt[0])
    w = struct.pack("<BII", 1, 1006, 1) + struct.pack("<BII", 1, 1003, 1) + struct.pack("<I", len(pt))
    return b"GP\x00\x01" + struct.pack("<i", 7791) + w + b"".join(struct.pack("<3d", *q, 20.0) for q in pt)


SP = (1.2, -0.8)  # disallineamento finto tra DBGT e OSM: va scoperto e corretto
liberi = [e for e in m.edifici if e["id"] not in m.a_mano and e["k"] != "x"]
vere, righe = {}, []
rettangoli = [e for e in liberi if len(e["p"]) == 8 and e["area"] > 150]
doppio, cambiato, tolto = rettangoli[0], rettangoli[1], rettangoli[2]
for k, e in enumerate(liberi):
    if e is tolto:
        continue
    h = 3.0 + (k * 7 % 90) / 10
    a, b, c, d = C.punti(e["p"])[:4]
    if e is doppio:      # due corpi: metà a 4 m, metà a 9 m
        m1, m2 = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), ((c[0] + d[0]) / 2, (c[1] + d[1]) / 2)
        righe += [(gpkg([*a, *m1, *m2, *d]), 4.0), (gpkg([*m1, *b, *c, *m2]), 9.0)]
        continue
    if e is cambiato:    # nel 2010 c'era solo un terzo dell'edificio
        q1, q2 = [(a[i] * 2 + b[i]) / 3 for i in (0, 1)], [(d[i] * 2 + c[i]) / 3 for i in (0, 1)]
        righe.append((gpkg([*a, *q1, *q2, *d]), 6.0))
        continue
    righe.append((gpkg(e["p"]), h))
    vere[e["id"]] = h

with tempfile.TemporaryDirectory() as tmp:
    g = os.path.join(tmp, "prova.gpkg")
    db = sqlite3.connect(g)
    db.execute("CREATE TABLE gpkg_geometry_columns (table_name, column_name, geometry_type_name, srs_id)")
    db.execute("INSERT INTO gpkg_geometry_columns VALUES ('un_vol','geom','MULTIPOLYGONZ',7791)")
    db.execute("CREATE TABLE un_vol (fid INTEGER PRIMARY KEY, geom BLOB, UN_VOL_AV REAL, UN_VOL_POR TEXT)")
    db.executemany("INSERT INTO un_vol (geom, UN_VOL_AV, UN_VOL_POR) VALUES (?, ?, '01')", righe)
    db.commit()
    db.close()
    dati = os.path.join(tmp, "rilievo")
    C.ALTEZZE, C.FACCIATE = os.path.join(dati, "altezze.json"), os.path.join(dati, "facciate.json")
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        A.calcola(argparse.Namespace(gpkg=g, tabella=None, escludi_por="", prova=False))
    print("   " + buf.getvalue().strip().replace("\n", "\n   "))
    ed = C.leggi(C.ALTEZZE)["edifici"]
    giuste = sum(ed.get(i, {}).get("stato") == "ok" and abs(ed[i]["h"] - h) <= 0.06 for i, h in vere.items())
    ok(giuste >= 0.97 * len(vere), f"altezze ritrovate: {giuste} su {len(vere)}")
    sbagliate = [i for i, h in vere.items() if ed.get(i, {}).get("stato") == "ok" and abs(ed[i]["h"] - h) > 1.0]
    ok(len(sbagliate) <= 0.01 * len(vere), f"altezze sbagliate di oltre 1 m date per buone: {len(sbagliate)}")
    ok(sorted(p["h"] for p in ed[doppio["id"]].get("parti", [])) == [4.0, 9.0], "edificio a due quote diviso in due corpi")
    ok(ed[cambiato["id"]]["stato"] == "da_verificare", "edificio cambiato dal 2010 segnalato e non applicato")
    ok(tolto["id"] not in ed, "edificio assente nel DBGT lasciato senza dato")
    ok(not set(ed) & m.a_mano, f"edifici modellati a mano intatti ({len(m.a_mano)})")

    # foto finta: muro ocra visto con luce calda, cornice bianca di riferimento
    vero, luce = (0xD9, 0xA0, 0x5B), (1.0, 0.82, 0.62)
    camera = lambda c: tuple(F.srgb(F.lin(v) * k * 0.8) for v, k in zip(c, luce))
    bianco = tuple(F.srgb(0.80) for _ in range(3))
    img = Image.new("RGB", (1200, 900), camera(vero))
    img.paste(camera(bianco), (0, 0, 1200, 90))
    C.CACHE = tmp
    foto = os.path.join(tmp, "foto.jpg")
    img.save(foto, quality=95)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        F.misura(argparse.Namespace(foto=foto, muro=[[.2, .3, .6, .7]], bianco=[.1, .02, .9, .08]))
    trovato = next(r.split()[-1] for r in buf.getvalue().splitlines() if r.startswith("colore:"))
    diff = max(abs(int(trovato[i:i + 2], 16) - v) for i, v in zip((1, 3, 5), vero))
    ok(diff <= 4, f"colore corretto dalla dominante calda: {trovato} contro #d9a05b vero")

    # foto scattata 12 m davanti a un muro isolato, guardandolo
    for e in rettangoli:
        a, b = C.punti(e["p"])[:2]
        L = math.dist(a, b)
        nx, nz = (b[1] - a[1]) / L, -(b[0] - a[0]) / L
        mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        if C.dentro(mx + nx, mz + nz, e["p"]):
            nx, nz = -nx, -nz
        px, pz = mx + nx * 12, mz + nz * 12
        if L > 10 and m.piu_vicino(px, pz)[0] is e and m.piu_vicino(px, pz)[1] > 11:
            break
    lon, lat = m.lonlat(px, pz)
    dms = lambda v: (float(int(v)), float(int(v * 60 % 60)), v * 3600 % 60)
    ex = Image.Exif()
    ex[0x8825] = {1: "N", 2: dms(lat), 3: "E", 4: dms(lon), 16: "T", 17: math.degrees(math.atan2(-nx, nz)) % 360}
    ex[0x8769] = {0xA405: 26}
    img.save(foto, exif=ex)
    r = F.leggi_exif(foto)
    x, z = m.gioco(r["lon"], r["lat"])
    v = F.inquadrati(m, x, z, r["dir"], r["fov"])
    ok(math.hypot(x - px, z - pz) < 0.1 and v[0][0] is e and v[0][1] < 0.5 < v[0][2], "foto con GPS e bussola abbinata all'edificio giusto")

    with contextlib.redirect_stdout(io.StringIO()):
        argv = sys.argv
        F.scrivi(argparse.Namespace(id=e["id"], foto=[foto], col="#d9a05b", tc=None, piani=2, h=None, tetto="falde",
                                    nota=None, licenza=None, da_verificare=False))
    # la build deve agganciare gli stessi edifici
    js = ("import fs from 'node:fs';import {applicaRilievo} from './tools/rilievo/applica.mjs';"
          "const D=JSON.parse(fs.readFileSync('data/moglia.json'));const n=D.buildings.length;"
          "const c=applicaRilievo(D,process.argv[1]);console.log(JSON.stringify({c,n,m:D.buildings.length,b:D.buildings[+process.argv[2]]}))")
    out = json.loads(subprocess.run(["node", "--input-type=module", "-e", js, dati, str(e["i"])], cwd=RAD, check=True,
                                    capture_output=True, text=True).stdout)
    att = sum(r["stato"] == "ok" for r in ed.values())
    ok(out["c"]["orfani"] == 0 and out["c"]["altezze"] == att, f"la build applica tutte le {att} altezze valide")
    ok(out["b"].get("col") == "#d9a05b" and out["b"].get("roof") == "gable", "colore e tetto a falde applicati all'edificio")
    ok(out["m"] > out["n"], "i corpi aggiunti finiscono in coda, gli indici non cambiano")
print("tutto a posto")
