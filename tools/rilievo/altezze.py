"""Altezze e corpi di fabbrica dal Database Geo-Topografico (DBGT) della Regione Lombardia.

  python3 tools/rilievo/altezze.py scarica                  pacchetto del comune di Moglia (ISTAT 20035)
  python3 tools/rilievo/altezze.py esplora                  tabelle, campi e valori: da leggere PRIMA di calcolare
  python3 tools/rilievo/altezze.py calcola [--prova]        scrive data/rilievo/altezze.json

Il dato: classe "Unità volumetrica" (UN_VOL), attributo UN_VOL_AV = altezza alla gronda in metri.
Licenza CC BY 4.0, attribuzione "Regione Lombardia - DBGT".
ATTENZIONE: per Moglia il rilievo è del 2010, prima del terremoto del maggio 2012. Dove la sagoma
non corrisponde a quella OSM l'altezza NON viene applicata ("da_verificare"), ma il controllo vale poco:
le sagome OSM di Moglia coincidono con il DBGT, quindi sono anch'esse del 2010 salvo correzioni successive.
"""
import argparse
import collections
import glob
import os
import sqlite3
import statistics
import struct
import sys
import urllib.request
import zipfile

from PIL import Image, ImageChops, ImageDraw

import comune as C

URL = "https://www.geoportale.regione.lombardia.it/rlregis_download/service/package?dbId=514&cod=20035"
CREDITO = "Regione Lombardia - Database Geo-Topografico (CC BY 4.0), rilievo 2010"
CART = os.path.join(C.CACHE, "dbgt")
PXM = 2              # pixel per metro nelle maschere
IOU_MIN = 0.55       # sotto: sagoma cambiata dal 2010, altezza non applicata
SALTO = 1.5          # metri di dislivello che separano due corpi di fabbrica
PARTE_MIN = 10.0     # m² minimi di un corpo


def trova_gpkg(path):
    if path:
        return path
    for z in glob.glob(os.path.join(CART, "**", "*.zip"), recursive=True):
        with zipfile.ZipFile(z) as f:
            for n in f.namelist():
                if n.lower().endswith((".gpkg", ".zip")):
                    dst = os.path.join(CART, os.path.basename(n))   # solo il nome: niente percorsi dallo zip
                    if not os.path.exists(dst):
                        with f.open(n) as s, open(dst, "wb") as o:
                            o.write(s.read())
    g = glob.glob(os.path.join(CART, "**", "*.gpkg"), recursive=True)
    g.sort(key=lambda p: (os.path.basename(p).lower() != "dbgt.gpkg", p))
    if not g:
        sys.exit(f"nessun .gpkg in {CART}: lancia `altezze.py scarica` oppure copia lì lo zip scaricato dal Geoportale")
    return g[0]


def scarica(_):
    os.makedirs(CART, exist_ok=True)
    dst = os.path.join(CART, "moglia_dbgt.zip")
    if not os.path.exists(dst):
        req = urllib.request.Request(URL, headers={"User-Agent": "mogliagta-rilievo"})
        with urllib.request.urlopen(req, timeout=300) as r, open(dst + ".tmp", "wb") as o:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                o.write(b)
        if not zipfile.is_zipfile(dst + ".tmp"):
            sys.exit(f"il Geoportale non ha risposto con uno zip: guarda {dst}.tmp")
        os.replace(dst + ".tmp", dst)
    print("pacchetto:", dst, f"{os.path.getsize(dst) / 1e6:.1f} MB")
    print("geopackage:", trova_gpkg(None))


def q(nome):
    return '"' + nome.replace('"', '""') + '"'


def apri(path):
    return sqlite3.connect(f"file:{os.path.abspath(path)}?mode=ro", uri=True)


def campi(db, t):
    return [r[1] for r in db.execute(f"PRAGMA table_info({q(t)})")]


def tabella_volumi(db, tab=None):
    """Tabella con il campo UN_VOL_AV (il nome cambia tra versioni del DBGT)."""
    geom = {t: (g, s) for t, g, s in db.execute("SELECT table_name, column_name, srs_id FROM gpkg_geometry_columns")}
    for t in ([tab] if tab else geom):
        if t not in geom:
            sys.exit(f"tabella {t} non trovata")
        for c in campi(db, t):
            if c.lower() == "un_vol_av":
                return t, geom[t][0], geom[t][1], c
    sys.exit("nessuna tabella con UN_VOL_AV: guarda `altezze.py esplora` e passa --tabella")


def campo(db, t, nome):
    return next((c for c in campi(db, t) if c.lower() == nome), None)


def esplora(a):
    path = trova_gpkg(a.gpkg)
    db = apri(path)
    print("file:", path)
    for t, g, s in db.execute("SELECT table_name, geometry_type_name, srs_id FROM gpkg_geometry_columns").fetchall():
        n = db.execute(f"SELECT count(*) FROM {q(t)}").fetchone()[0]
        if n and (a.tutto or any(k in t.lower() for k in ("vol", "edf", "edif", "ele_c", "copert"))):
            print(f"\n{t}  [{g}, EPSG:{s}]  {n} righe")
            for c in campi(db, t):
                es = [r[0] for r in db.execute(f"SELECT DISTINCT {q(c)} FROM {q(t)} WHERE {q(c)} IS NOT NULL LIMIT 6")]
                print("   ", c, "=", ", ".join("<geom>" if isinstance(v, bytes) else str(v)[:40] for v in es))
    t, _, srs, av = tabella_volumi(db, a.tabella)
    v = sorted(float(r[0]) for r in db.execute(f"SELECT {q(av)} FROM {q(t)} WHERE {q(av)} IS NOT NULL"))
    if v:
        print(f"\naltezze in {t}.{av} (EPSG:{srs}): {len(v)} valori, min {v[0]}, mediana {statistics.median(v)}, "
              f"max {v[-1]}, nulli o negativi {sum(x <= 0 for x in v)}")
    por = campo(db, t, "un_vol_por")
    if por:
        print("UN_VOL_POR:", dict(db.execute(f"SELECT {q(por)}, count(*) FROM {q(t)} GROUP BY 1").fetchall()))


def leggi_wkb(b):
    """Poligoni [[anello, ...], ...] da una geometria GeoPackage (2D, Z, M, ZM, anche curve lineari)."""
    if b[:2] != b"GP":
        raise ValueError("geometria non GeoPackage")
    pos = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(b[3] >> 1) & 7]
    out = []

    def geom(pos):
        e = "<" if b[pos] else ">"
        t = struct.unpack_from(e + "I", b, pos + 1)[0]
        pos += 5
        dim = 2 + bool(t & 0x80000000) + bool(t & 0x40000000)
        t &= 0x0FFFFFFF
        dim += {0: 0, 1: 1, 2: 1, 3: 2}[t // 1000]
        t %= 1000
        n = struct.unpack_from(e + "I", b, pos)[0]
        pos += 4
        if t == 3:
            anelli = []
            for _ in range(n):
                m = struct.unpack_from(e + "I", b, pos)[0]
                v = struct.unpack_from(e + f"{m * dim}d", b, pos + 4)
                pos += 4 + m * dim * 8
                anelli.append([(v[i], v[i + 1]) for i in range(0, len(v), dim)])
            if anelli:
                out.append(anelli)
        elif t in (6, 7, 12, 15, 16):
            for _ in range(n):
                pos = geom(pos)
        else:
            raise ValueError(f"tipo WKB {t} non gestito")
        return pos

    geom(pos)
    return out


def carica_volumi(db, m, a):
    t, g, srs, av = tabella_volumi(db, a.tabella)
    if srs in (7791, 32632, 25832, 6707):
        conv = C.utm32_lonlat
        if srs == 6707:
            conv = lambda n, e: C.utm32_lonlat(e, n)
    elif srs in (4326, 6706, 4258):
        conv = lambda x, y: (x, y)
    else:
        sys.exit(f"sistema di riferimento EPSG:{srs} non gestito: aggiungilo in carica_volumi")
    por = campo(db, t, "un_vol_por")
    esclusi = {x.strip() for x in a.escludi_por.split(",") if x.strip()}
    vol, scarti = [], collections.Counter()
    for geo, h, pr in db.execute(f"SELECT {q(g)}, {q(av)}, {q(por) if por else 'NULL'} FROM {q(t)}"):
        if geo is None or h is None or float(h) <= 0:
            scarti["senza geometria o altezza"] += 1
            continue
        if str(pr) in esclusi:
            scarti["UN_VOL_POR escluso"] += 1
            continue
        try:
            polig = leggi_wkb(geo)
        except (ValueError, struct.error, KeyError) as ex:
            scarti[str(ex)] += 1
            continue
        for an in polig:
            r = [[v for pt in ring[:-1] for v in m.gioco(*conv(*pt))] for ring in an]
            if len(r[0]) < 6:
                continue
            area, x, z = C.area_baricentro(r[0])
            vol.append({"p": r[0], "buchi": r[1:], "h": float(h), "area": area, "x": x, "z": z, "box": C.riquadro(r[0])})
    if scarti:
        print("volumi scartati:", dict(scarti))
    if not vol:
        sys.exit("nessun volume utilizzabile")
    return vol


class Griglia:
    def __init__(self, voci, passo=50.0):
        self.s, self.g = passo, collections.defaultdict(list)
        for i, v in enumerate(voci):
            for c in self._celle(v["box"]):
                self.g[c].append(i)

    def _celle(self, b):
        for i in range(int(b[0] // self.s), int(b[2] // self.s) + 1):
            for j in range(int(b[1] // self.s), int(b[3] // self.s) + 1):
                yield i, j

    def cerca(self, b):
        return sorted({i for c in self._celle(b) for i in self.g.get(c, ())})


def maschera(box, p, buchi=(), sposta=(0.0, 0.0)):
    w, h = int((box[2] - box[0]) * PXM) + 2, int((box[3] - box[1]) * PXM) + 2
    img = Image.new("1", (w, h), 0)
    d = ImageDraw.Draw(img)
    for k, ring in enumerate([p, *buchi]):
        d.polygon([((x + sposta[0] - box[0]) * PXM, (z + sposta[1] - box[1]) * PXM) for x, z in C.punti(ring)],
                  fill=0 if k else 1)
    return img


def conta(img):
    return img.convert("L").histogram()[255] / PXM ** 2


def scarto_sistematico(m, vol, gr):
    """Spostamento medio tra le sagome DBGT e quelle OSM (edifici isolati e quasi uguali)."""
    dx, dz = [], []
    for e in m.edifici:
        if e["area"] < 40:
            continue
        vic = [vol[i] for i in gr.cerca(e["box"]) if abs(vol[i]["area"] - e["area"]) < 0.08 * e["area"]
               and abs(vol[i]["x"] - e["x"]) < 5 and abs(vol[i]["z"] - e["z"]) < 5]
        if len(vic) == 1:
            dx.append(e["x"] - vic[0]["x"])
            dz.append(e["z"] - vic[0]["z"])
    if len(dx) < 15:
        return (0.0, 0.0), len(dx)
    return (statistics.median(dx), statistics.median(dz)), len(dx)


def rileva(e, vol, gr, sp):
    """Confronta un edificio OSM con i volumi DBGT che gli stanno sopra."""
    mrg = 6.0
    box = (e["box"][0] - mrg, e["box"][1] - mrg, e["box"][2] + mrg, e["box"][3] + mrg)
    me = maschera(box, e["p"])
    tutti, sopra = Image.new("1", me.size, 0), []
    for i in gr.cerca(box):
        v = vol[i]
        mv = maschera(box, v["p"], v["buchi"], sp)
        com = conta(ImageChops.logical_and(me, mv))
        # il volume appartiene all'edificio se gli sta sopra per più di metà
        if com < 2 or com < 0.5 * v["area"] and com < 0.5 * e["area"]:
            continue
        sopra.append((com, v))
        tutti = ImageChops.logical_or(tutti, mv)
    if not sopra:
        return None
    com = conta(ImageChops.logical_and(me, tutti))
    iou = com / (conta(ImageChops.logical_or(me, tutti)) or 1)
    # altezza rappresentativa: la fascia (entro SALTO) che copre più superficie
    best = max(sopra, key=lambda s: sum(c for c, v in sopra if abs(v["h"] - s[1]["h"]) < SALTO / 2))
    fascia = [(c, v["h"]) for c, v in sopra if abs(v["h"] - best[1]["h"]) < SALTO / 2]
    h = sum(c * x for c, x in fascia) / sum(c for c, _ in fascia)
    r = {"h": round(h, 1), "iou": round(iou, 2), "x": round(e["x"], 1), "z": round(e["z"], 1), "area": round(e["area"])}
    # solo i volumi che stanno quasi tutti dentro la sagoma: gli altri sono del vicino e finirebbero due volte in mappa
    corpi = sorted((v for c, v in sopra if v["area"] >= PARTE_MIN and c >= 0.8 * v["area"]), key=lambda v: -v["area"])
    alt = [v["h"] for v in corpi]
    # le sagome dei corpi non hanno cortili: se la somma non torna si resta all'altezza unica
    copre = sum(v["area"] for v in corpi) / e["area"]
    if len(alt) > 1 and max(alt) - min(alt) >= SALTO and iou >= 0.75 and 0.85 <= copre <= 1.1:
        # corpi a quote diverse: ognuno con la propria sagoma
        r["parti"] = [{"p": [round(c + sp[k % 2], 1) for k, c in enumerate(v["p"])], "h": round(v["h"], 1)}
                      for v in corpi]
    if iou < IOU_MIN:
        r["stato"], r["nota"] = "da_verificare", "sagoma diversa da quella del 2010"
        r.pop("parti", None)
    elif not 2.0 <= h <= 30.0:
        r["stato"], r["nota"] = "da_verificare", "altezza fuori scala"
        r.pop("parti", None)
    else:
        r["stato"] = "ok"
    return r


def calcola(a):
    m = C.Mappa()
    db = apri(trova_gpkg(a.gpkg))
    vol = carica_volumi(db, m, a)
    gr = Griglia(vol)
    sp, n = scarto_sistematico(m, vol, gr)
    print(f"volumi: {len(vol)}  scarto medio DBGT->OSM: {sp[0]:+.2f} m est, {sp[1]:+.2f} m sud (su {n} edifici)")
    if abs(sp[0]) + abs(sp[1]) > 6:
        sys.exit("scarto troppo grande: coordinate o sistema di riferimento sbagliati, non scrivo nulla")
    ed, conti = {}, collections.Counter()
    for e in m.edifici:
        if e["id"] in m.a_mano:
            conti["modellati a mano (saltati)"] += 1
            continue
        if e["k"] == "x":
            conti["crollati in OSM (saltati)"] += 1
            continue
        r = rileva(e, vol, gr, sp)
        if r is None:
            conti["senza dato"] += 1
            continue
        conti[r["stato"]] += 1
        conti["  di cui a più corpi"] += "parti" in r
        ed[e["id"]] = r
    for k, v in conti.items():
        print(f"  {k}: {v}")
    if conti["ok"] < 0.3 * len(m.edifici):
        print("ATTENZIONE: meno del 30% degli edifici ha un'altezza valida. Controlla tabella e coordinate.")
    if a.prova:
        return print("prova: nessun file scritto")
    C.scrivi(C.ALTEZZE, {"credito": CREDITO, "edifici": ed})
    print("scritto", os.path.relpath(C.ALTEZZE, C.RADICE))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("scarica").set_defaults(f=scarica)
    for nome, fn in (("esplora", esplora), ("calcola", calcola)):
        s = sub.add_parser(nome)
        s.set_defaults(f=fn)
        s.add_argument("--gpkg", help="file .gpkg (predefinito: quello scaricato)")
        s.add_argument("--tabella", help="tabella dei volumi, se non viene trovata da sola")
    sub.choices["esplora"].add_argument("--tutto", action="store_true", help="tutte le tabelle, non solo gli edifici")
    sub.choices["calcola"].add_argument("--prova", action="store_true", help="solo statistiche")
    sub.choices["calcola"].add_argument("--escludi-por", default="", help="valori di UN_VOL_POR da ignorare, separati da virgola")
    a = ap.parse_args()
    a.f(a)
