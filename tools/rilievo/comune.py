"""Funzioni condivise dagli strumenti del rilievo (edifici, coordinate, maschere).

Coordinate del gioco: metri, x verso est, z verso sud, origine lat0/lon0 di data/moglia.json.
Ogni edificio ha un id stabile "x_z" (baricentro della sagoma OSM arrotondato al decimetro):
l'indice nell'array invece cambia a ogni `npm run data`.
"""
import json
import math
import os

RADICE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MAPPA = os.path.join(RADICE, "data", "moglia.json")
ALTEZZE = os.path.join(RADICE, "data", "rilievo", "altezze.json")
FACCIATE = os.path.join(RADICE, "data", "rilievo", "facciate.json")
CACHE = os.path.join(RADICE, ".cache", "rilievo")

# Edifici modellati a mano nel codice (landmarks.js, fotorilievi.js, orto.js, chiesa.js):
# il rilievo automatico non li tocca. Nome del POI o dell'edificio, oppure punto [x, z].
A_MANO_NOMI = ["Panificio Ada", "Alice", "Intesa Sanpaolo", "Ortofrutta Bergamini",
               "Municipio", "Chiesa di San Giovanni Battista"]
# (58.9, 174.9) è il campanile (27 m nel DBGT): il gioco ne disegna già uno in chiesa.js
A_MANO_PUNTI = [(157, 183), (166, 154), (58.9, 174.9)]


def leggi(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def scrivi(path, dati):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dati, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    os.replace(tmp, path)


def punti(p):
    return list(zip(p[0::2], p[1::2]))


def area_baricentro(p):
    """Area e baricentro geometrico (non la media dei vertici)."""
    pt = punti(p)
    x0, z0 = pt[0]
    a = cx = cz = 0.0
    for (x1, z1), (x2, z2) in zip(pt, pt[1:] + pt[:1]):
        x1, z1, x2, z2 = x1 - x0, z1 - z0, x2 - x0, z2 - z0
        k = x1 * z2 - x2 * z1
        a += k
        cx += (x1 + x2) * k
        cz += (z1 + z2) * k
    if abs(a) < 1e-9:
        return 0.0, sum(q[0] for q in pt) / len(pt), sum(q[1] for q in pt) / len(pt)
    return abs(a) / 2, x0 + cx / (3 * a), z0 + cz / (3 * a)


def riquadro(p):
    return min(p[0::2]), min(p[1::2]), max(p[0::2]), max(p[1::2])


def dentro(x, z, p):
    ok = False
    pt = punti(p)
    for (xi, zi), (xj, zj) in zip(pt, pt[1:] + pt[:1]):
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            ok = not ok
    return ok


def dist_segmento(x, z, x0, z0, x1, z1):
    dx, dz = x1 - x0, z1 - z0
    l2 = dx * dx + dz * dz or 1.0
    t = max(0.0, min(1.0, ((x - x0) * dx + (z - z0) * dz) / l2))
    return math.hypot(x - x0 - t * dx, z - z0 - t * dz)


def dist_bordo(x, z, p):
    pt = punti(p)
    return min(dist_segmento(x, z, *a, *b) for a, b in zip(pt, pt[1:] + pt[:1]))


class Mappa:
    def __init__(self, path=MAPPA):
        self.d = leggi(path)
        self.lat0, self.lon0 = self.d["lat0"], self.d["lon0"]
        self.kx = math.cos(math.radians(self.lat0)) * 111320.0
        self.kz = 110574.0
        self.edifici = []
        for i, b in enumerate(self.d["buildings"]):
            a, x, z = area_baricentro(b["p"])
            self.edifici.append({"i": i, "id": f"{x:.1f}_{z:.1f}", "x": x, "z": z, "area": a,
                                 "p": b["p"], "h": b["h"], "k": b["k"], "n": b.get("n"),
                                 "box": riquadro(b["p"])})
        self.per_id = {e["id"]: e for e in self.edifici}
        self.a_mano = self._a_mano()

    def _a_mano(self):
        out = set()
        for nome in A_MANO_NOMI:
            pts = [(q["x"], q["z"]) for q in self.d["pois"] if q.get("n") == nome]
            out |= {e["id"] for e in self.edifici if (e["n"] or "").startswith(nome)}
            for x, z in pts:
                self._vicino(x, z, out)
        for x, z in A_MANO_PUNTI:
            self._vicino(x, z, out)
        return out

    def _vicino(self, x, z, out):
        e, d = self.piu_vicino(x, z)
        if d <= 14:
            out.add(e["id"])

    def piu_vicino(self, x, z):
        best, bd = None, 1e9
        for e in self.edifici:
            x0, z0, x1, z1 = e["box"]
            if max(x0 - x, x - x1, z0 - z, z - z1) >= bd:
                continue
            d = dist_bordo(x, z, e["p"])
            if d < bd:
                best, bd = e, d
        return best, bd

    def gioco(self, lon, lat):
        return (lon - self.lon0) * self.kx, -(lat - self.lat0) * self.kz

    def lonlat(self, x, z):
        return self.lon0 + x / self.kx, self.lat0 - z / self.kz

    def trova(self, chi):
        """Edificio da id, oppure da "x,z" (quello che contiene il punto o il più vicino)."""
        if chi in self.per_id:
            return self.per_id[chi]
        try:
            x, z = (float(v) for v in chi.replace("_", ",").split(","))
        except ValueError:
            raise SystemExit(f"edificio non trovato: {chi}")
        for e in self.edifici:
            x0, z0, x1, z1 = e["box"]
            if x0 <= x <= x1 and z0 <= z <= z1 and dentro(x, z, e["p"]):
                return e
        e, d = self.piu_vicino(x, z)
        if d > 5:
            raise SystemExit(f"nessun edificio entro 5 m da {chi}")
        return e

    def vie(self, nome):
        """Tratti della via; accetta il nome abbreviato ("Via Garibaldi") se indica una via sola."""
        esatti = [r for r in self.d["roads"] if (r.get("n") or "").lower() == nome.lower()]
        if esatti:
            return esatti
        par = nome.lower().split()
        trovati = [r for r in self.d["roads"] if r.get("n") and set(par) <= set(r["n"].lower().split())]
        return trovati if len({r["n"] for r in trovati}) == 1 else []

    def lungo_via(self, nome, dist=25.0):
        """Edifici il cui muro sta entro `dist` metri dalla via, in ordine di distanza."""
        tratti = self.vie(nome)
        if not tratti:
            simili = sorted({r["n"] for r in self.d["roads"] if r.get("n") and nome.lower().split()[-1] in r["n"].lower()})
            raise SystemExit(f'via "{nome}" non trovata. Simili: {", ".join(simili) or "nessuna"}')
        out = []
        for e in self.edifici:
            pt = punti(e["p"])
            best = 1e9
            for r in tratti:
                rp = punti(r["p"])
                for a, b in zip(rp, rp[1:]):
                    if min(e["box"][2], max(a[0], b[0])) + dist < max(e["box"][0], min(a[0], b[0])):
                        continue
                    if min(e["box"][3], max(a[1], b[1])) + dist < max(e["box"][1], min(a[1], b[1])):
                        continue
                    best = min(best, min(dist_segmento(x, z, *a, *b) for x, z in pt),
                               min(dist_bordo(x, z, e["p"]) for x, z in (a, b)))
            if best <= dist:
                out.append((best, e))
        return [e for _, e in sorted(out, key=lambda t: t[0])]


def utm32_lonlat(E, N):
    """UTM 32N (EPSG:7791, 32632, 25832) -> lon, lat. Serie di Krüger, errore sotto il millimetro."""
    a, f = 6378137.0, 1 / 298.257223563
    n = f / (2 - f)
    A = a / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64)
    b = [n / 2 - 2 * n ** 2 / 3 + 37 * n ** 3 / 96, n ** 2 / 48 + n ** 3 / 15, 17 * n ** 3 / 480]
    d = [2 * n - 2 * n ** 2 / 3 - 2 * n ** 3, 7 * n ** 2 / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15]
    xi, eta = N / (0.9996 * A), (E - 500000.0) / (0.9996 * A)
    xi1 = xi - sum(b[j] * math.sin(2 * (j + 1) * xi) * math.cosh(2 * (j + 1) * eta) for j in range(3))
    eta1 = eta - sum(b[j] * math.cos(2 * (j + 1) * xi) * math.sinh(2 * (j + 1) * eta) for j in range(3))
    chi = math.asin(math.sin(xi1) / math.cosh(eta1))
    lat = chi + sum(d[j] * math.sin(2 * (j + 1) * chi) for j in range(3))
    lon = math.radians(9.0) + math.atan2(math.sinh(eta1), math.cos(xi1))
    return math.degrees(lon), math.degrees(lat)
