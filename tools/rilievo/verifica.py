"""Stato e controlli del rilievo.

  python3 tools/rilievo/verifica.py stato                   copertura e incongruenze (codice 1 se ci sono errori)
  python3 tools/rilievo/verifica.py zona "Via Garibaldi"    edifici lungo una via, con quello che manca
  python3 tools/rilievo/verifica.py scheda ID               tutto quello che si sa di un edificio
"""
import json
import re
import sys

import comune as C


def carica():
    m = C.Mappa()
    return m, (C.leggi(C.ALTEZZE) or {}).get("edifici", {}), (C.leggi(C.FACCIATE) or {}).get("edifici", {})


def stato():
    m, alt, fac = carica()
    err, avv = [], []
    for nome, d in (("altezze", alt), ("facciate", fac)):
        for i, r in d.items():
            if i not in m.per_id:
                err.append(f"{nome} {i}: nessun edificio con questo id (mappa rigenerata? sagoma cambiata?)")
                continue
            if i in m.a_mano:
                err.append(f"{nome} {i}: edificio modellato a mano, il rilievo non deve toccarlo")
            if r.get("stato") not in ("ok", "da_verificare"):
                err.append(f"{nome} {i}: stato mancante")
            if "h" in r and r.get("stato") == "ok" and not 2 <= r["h"] <= 30:
                err.append(f"{nome} {i}: altezza {r['h']} m")
            for c in ("col", "tc"):
                if c in r and not re.fullmatch(r"#[0-9a-f]{6}", r[c]):
                    err.append(f"{nome} {i}: colore {r[c]}")
    for i, r in fac.items():
        if not r.get("foto"):
            err.append(f"facciate {i}: colore senza foto di provenienza")
        h = r.get("h") or alt.get(i, {}).get("h")
        if r.get("piani") and h and not 2.4 <= h / r["piani"] <= 4.8:
            avv.append(f"{i}: {r['piani']} piani in {h} m ({h / r['piani']:.1f} m a piano)")
        if r.get("h") and alt.get(i, {}).get("h") and abs(r["h"] - alt[i]["h"]) > 1.5:
            avv.append(f"{i}: gronda {r['h']} m dalla foto, {alt[i]['h']} m nel DBGT 2010")
    n = len(m.edifici)
    print(f"edifici in mappa: {n}  (a mano: {len(m.a_mano)})")
    for nome, d in (("altezze", alt), ("facciate", fac)):
        ok = sum(r.get("stato") == "ok" for r in d.values())
        print(f"{nome}: {ok} ok ({100 * ok / n:.0f}%), {len(d) - ok} da verificare")
    for t, v in (("ERRORI", err), ("DA GUARDARE", avv)):
        if v:
            print(f"\n{t} ({len(v)})")
            print("\n".join("  " + s for s in v[:60]))
    return bool(err)


def zona(nome):
    m, alt, fac = carica()
    print("id | m² | gronda | corpi | colore | tetto | note")
    for e in m.lungo_via(nome):
        a, f = alt.get(e["id"], {}), fac.get(e["id"], {})
        h = f.get("h") or a.get("h")
        note = [t for t in (e["n"], "A MANO" if e["id"] in m.a_mano else None,
                            "altezza da verificare" if a.get("stato") == "da_verificare" else None,
                            "facciata da verificare" if f.get("stato") == "da_verificare" else None) if t]
        print(f'{e["id"]} | {e["area"]:.0f} | {h or "manca"} | {len(a.get("parti", [])) or 1} | '
              f'{f.get("col", "manca")} | {f.get("tetto", "?")} | {", ".join(note)}')


def scheda(chi):
    m, alt, fac = carica()
    e = m.trova(chi)
    lon, lat = m.lonlat(e["x"], e["z"])
    print(json.dumps({"id": e["id"], "nome": e["n"], "tipo": e["k"], "m2": round(e["area"]), "a_mano": e["id"] in m.a_mano,
                      "h_stimata_gioco": e["h"], "altezze": alt.get(e["id"]), "facciate": fac.get(e["id"]),
                      "osm": f"https://www.openstreetmap.org/#map=20/{lat:.6f}/{lon:.6f}"}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    arg = sys.argv[1:]
    if arg == ["stato"]:
        sys.exit(stato())
    elif len(arg) == 2 and arg[0] == "zona":
        zona(arg[1])
    elif len(arg) == 2 and arg[0] == "scheda":
        scheda(arg[1])
    else:
        sys.exit(__doc__)
