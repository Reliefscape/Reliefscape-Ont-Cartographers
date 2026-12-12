#!/usr/bin/env python3
"""
Build the data files the website reads (data/caseloads.json and data/cma_shapes.json).

Standard library only, so it runs anywhere Python 3.8+ is installed.

Inputs, in order of preference:

  --clean-dir   Outputs of 01_clean_caseloads.Rmd
                (caseloads_cma_clean.csv, caseloads_provincial_clean.csv)
  --raw-dir     Or the raw caseload CSVs themselves. Files are identified by
                their columns, exactly like 01_clean_caseloads.Rmd does, so
                file names don't matter and duplicate copies are ignored.

  --map-dir     Optional. Outputs of 02_build_map_data.Rmd. When present:
                  caseload_long.csv          -> real StatCan population (17-10-0148-01)
                  caseload_map_ow.geojson    -> StatCan CMA boundaries from your own knit
                Without it, the site uses the APPROXIMATE population table below
                (and says so on screen). CMA boundaries then come from
                data/cma_boundaries_statcan2021.geojson (StatCan 2021 cartographic
                boundary file, shipped with the site); circles are only a last resort.

Example:
  python3 tools/build_data.py --raw-dir data/raw
  python3 tools/build_data.py --clean-dir ../rmd/data/clean --map-dir ../rmd/output
"""
import argparse, csv, glob, hashlib, json, math, os, sys

FIELDS = ["cases", "fts", "ftsp", "ftc", "fs1", "fs2", "fs3",
          "age24", "age2554", "age55", "male", "female"]
MOA = {"OW": ["moa04", "moa512", "moa1318", "moa19"], "ODSP": ["moa035", "moa3659", "moa60"]}

# CMA reference points and 2021 land area (km2), used only for placeholder shapes.
# Centres are nudged slightly so neighbouring placeholder circles don't overlap.
CMA_REF = {
    "505": ("Ottawa-Gatineau (Ontario part)", -75.72, 45.30, 3300),
    "521": ("Kingston", -76.50, 44.30, 1934),
    "529": ("Peterborough", -78.35, 44.33, 1507),
    "532": ("Oshawa", -78.85, 44.00, 903),
    "535": ("Toronto", -79.50, 43.72, 5906),
    "537": ("Hamilton", -79.90, 43.22, 1372),
    "539": ("St. Catharines-Niagara", -79.25, 43.05, 1397),
    "541": ("Kitchener-Cambridge-Waterloo", -80.50, 43.45, 1092),
    "543": ("Brantford", -80.35, 43.10, 1073),
    "550": ("Guelph", -80.18, 43.62, 594),
    "555": ("London", -81.30, 42.97, 2666),
    "559": ("Windsor", -82.85, 42.20, 1803),
    "568": ("Barrie", -79.68, 44.40, 897),
    "580": ("Greater Sudbury", -81.00, 46.55, 3382),
    "595": ("Thunder Bay", -89.35, 48.45, 2558),
}

# APPROXIMATE populations (thousands) at 2001/2006/2011/2016/2021/2025, linearly
# interpolated by year. These are rounded census counts and estimates typed in
# by hand because Statistics Canada could not be downloaded when this was built.
# Replace them by passing --map-dir with the outputs of 02_build_map_data.Rmd.
POP_YEARS = [2001, 2006, 2011, 2016, 2021, 2025]
POP_APPROX = {
    "505": [800, 847, 922, 992, 1069, 1160],
    "521": [147, 152, 160, 161, 173, 182],
    "529": [111, 117, 119, 122, 129, 135],
    "532": [305, 331, 356, 380, 415, 445],
    "535": [4730, 5113, 5583, 5928, 6202, 6800],
    "537": [670, 693, 721, 748, 785, 830],
    "539": [386, 390, 392, 406, 434, 460],
    "541": [425, 451, 477, 524, 576, 640],
    "543": [117, 125, 136, 134, 144, 152],
    "550": [117, 127, 141, 152, 166, 178],
    "555": [440, 458, 475, 494, 544, 600],
    "559": [365, 375, 380, 398, 423, 450],
    "568": [150, 177, 187, 197, 213, 230],
    "580": [156, 158, 161, 165, 171, 176],
    "595": [123, 123, 122, 122, 123, 125],
    "ON":  [11900, 12660, 13260, 13880, 14830, 16100],
}


def num(x):
    if x is None or x == "" or x == "NA":
        return None
    return float(x)


def read_csv(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def classify(cols):
    if "beneficiaries" in cols:
        return "historical", "OW + ODSP"
    level = "cma" if "cma_code" in cols else "provincial"
    if "moa04" in cols:
        return level, "OW"
    if "moa035" in cols:
        return level, "ODSP"
    return None, None


def load_raw(raw_dir):
    files = sorted(p for p in glob.glob(os.path.join(raw_dir, "*")) if os.path.isfile(p))
    seen, found = set(), {}
    for p in files:
        h = hashlib.md5(open(p, "rb").read()).hexdigest()
        if h in seen:
            continue
        seen.add(h)
        try:
            with open(p, newline="", encoding="utf-8-sig") as f:
                cols = next(csv.reader(f))
        except Exception:
            continue
        ds, prog = classify(cols)
        if ds:
            if (ds, prog) in found:
                sys.exit(f"More than one distinct file for {ds} {prog}")
            found[(ds, prog)] = p
    need = [("cma", "OW"), ("cma", "ODSP"), ("provincial", "OW"), ("provincial", "ODSP")]
    missing = [k for k in need if k not in found]
    if missing:
        sys.exit(f"Missing raw datasets: {missing}")
    cma, prov = [], []
    for prog in ("OW", "ODSP"):
        for r in read_csv(found[("cma", prog)]):
            name = r["cma"].split("-", 1)[1].strip() if " - " in r["cma"] else r["cma"]
            r.update(program=prog, cma_code=r["cma_code"].strip(), cma_name=name.replace("--", "-"))
            cma.append(r)
        for r in read_csv(found[("provincial", prog)]):
            r.update(program=prog)
            prov.append(r)
    hist = read_csv(found[("historical", "OW + ODSP")]) if ("historical", "OW + ODSP") in found else []
    return cma, prov, hist


def load_clean(clean_dir):
    cma = read_csv(os.path.join(clean_dir, "caseloads_cma_clean.csv"))
    prov = read_csv(os.path.join(clean_dir, "caseloads_provincial_clean.csv"))
    hp = os.path.join(clean_dir, "caseloads_monthly_historical_clean.csv")
    return cma, prov, (read_csv(hp) if os.path.exists(hp) else [])


def qkey(r):
    return "%d-%02d" % (int(float(r["year"])), int(float(r["month"])))


def interp_pop(series, year):
    if year <= POP_YEARS[0]:
        return series[0]
    for i in range(1, len(POP_YEARS)):
        if year <= POP_YEARS[i]:
            y0, y1 = POP_YEARS[i - 1], POP_YEARS[i]
            return series[i - 1] + (series[i] - series[i - 1]) * (year - y0) / (y1 - y0)
    return series[-1]


def circle(lon, lat, area_km2, n=48, shrink=0.95):
    r_km = math.sqrt(area_km2 / math.pi) * shrink
    dlat = r_km / 111.0
    dlon = r_km / (111.0 * math.cos(math.radians(lat)))
    ring = [[round(lon + dlon * math.cos(2 * math.pi * i / n), 4),
             round(lat + dlat * math.sin(2 * math.pi * i / n), 4)] for i in range(n)]
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def ring_centroid(geom):
    # area-weighted centroid of the largest polygon (good enough for labels)
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    best, best_a = None, -1
    for poly in polys:
        ring = poly[0]
        a = cx = cy = 0.0
        for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
            c = x0 * y1 - x1 * y0
            a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
        if abs(a) > best_a and a != 0:
            best_a, best = abs(a), [cx / (3 * a), cy / (3 * a)]
    return best


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw-dir")
    ap.add_argument("--clean-dir")
    ap.add_argument("--map-dir")
    ap.add_argument("--out-dir", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data"))
    a = ap.parse_args()
    if a.clean_dir:
        cma, prov, hist = load_clean(a.clean_dir)
    elif a.raw_dir:
        cma, prov, hist = load_raw(a.raw_dir)
    else:
        ap.error("give --clean-dir or --raw-dir")

    quarters = sorted({qkey(r) for r in cma})
    qi = {q: i for i, q in enumerate(quarters)}
    nq = len(quarters)
    codes = sorted({r["cma_code"].strip() for r in cma})
    names = {}
    for r in cma:
        names[r["cma_code"].strip()] = r["cma_name"].replace("--", "-")
    if len(codes) != 15:
        print(f"warning: expected 15 CMAs, found {len(codes)}", file=sys.stderr)

    def empty():
        return [None] * nq

    programs = {}
    for prog in ("OW", "ODSP"):
        flds = FIELDS + MOA[prog]
        areas = {c: {f: empty() for f in flds} for c in codes + ["ON", "ROO"]}
        for r in cma:
            if r["program"] != prog:
                continue
            c, i = r["cma_code"].strip(), qi[qkey(r)]
            for f in flds:
                areas[c][f][i] = num(r.get(f))
        for r in prov:
            if r["program"] != prog or qkey(r) not in qi:
                continue
            i = qi[qkey(r)]
            for f in flds:
                areas["ON"][f][i] = num(r.get(f))
        # Rest of Ontario = Ontario total minus the 15 CMAs (component C)
        for f in flds:
            for i in range(nq):
                on = areas["ON"][f][i]
                parts = [areas[c][f][i] for c in codes]
                areas["ROO"][f][i] = None if on is None or None in parts else max(0.0, on - sum(parts))
        for c in areas:
            for f in flds:
                areas[c][f] = [None if v is None else round(v) for v in areas[c][f]]
        programs[prog] = areas

    # ---- population -------------------------------------------------------
    pop = {c: empty() for c in codes + ["ON", "ROO"]}
    pop_source = "approximate"
    long_path = os.path.join(a.map_dir, "caseload_long.csv") if a.map_dir else None
    if long_path and os.path.exists(long_path):
        for r in read_csv(long_path):
            c = r["cma_code"].strip()
            if c in pop and r["quarter"] in qi and r.get("population"):
                pop[c][qi[r["quarter"]]] = float(r["population"])
        pop_source = "statcan_17100148"
    else:
        for c in codes:
            series = POP_APPROX.get(c)
            if not series:
                sys.exit(f"No approximate population for CMA {c}; pass --map-dir")
            for i, q in enumerate(quarters):
                y = int(q[:4]) + (int(q[5:]) - 7) / 12.0
                pop[c][i] = interp_pop(series, y) * 1000
    for i, q in enumerate(quarters):
        y = int(q[:4]) + (int(q[5:]) - 7) / 12.0
        pop["ON"][i] = interp_pop(POP_APPROX["ON"], y) * 1000
        if None not in [pop[c][i] for c in codes]:
            pop["ROO"][i] = pop["ON"][i] - sum(pop[c][i] for c in codes)
    for c in pop:
        pop[c] = [None if v is None else round(v) for v in pop[c]]

    # ---- shapes -----------------------------------------------------------
    shapes_source = "placeholder_circles"
    features = []
    gj_path = os.path.join(a.map_dir, "caseload_map_ow.geojson") if a.map_dir else None
    bundled = os.path.join(a.out_dir, "cma_boundaries_statcan2021.geojson")
    if not (gj_path and os.path.exists(gj_path)) and os.path.exists(bundled):
        gj_path = bundled          # StatCan 2021 CMA boundaries shipped with the site
    if gj_path and os.path.exists(gj_path):
        gj = json.load(open(gj_path))
        for f in gj["features"]:
            c = str(f["properties"]["cma_code"]).strip()
            features.append({"type": "Feature", "properties": {"code": c, "name": names.get(c, c),
                             "centroid": ring_centroid(f["geometry"])}, "geometry": f["geometry"]})
        shapes_source = "statcan_lcma000b21a"
    else:
        for c in codes:
            nm, lon, lat, area = CMA_REF[c]
            features.append({"type": "Feature", "properties": {"code": c, "name": names.get(c, nm),
                             "centroid": [lon, lat], "area_km2": area},
                             "geometry": circle(lon, lat, area)})

    hist_out = []
    for r in hist:
        if r.get("cases"):
            hist_out.append(["%d-%02d" % (int(float(r["year"])), int(float(r["month"]))), round(float(r["cases"]))])

    out = {
        "quarters": quarters,
        "cmas": [{"code": c, "name": names[c]} for c in codes],
        "population": pop,
        "programs": programs,
        "historical": hist_out,
        "meta": {"population_source": pop_source, "shapes_source": shapes_source,
                 "built_from": "clean" if a.clean_dir else "raw"},
    }
    os.makedirs(a.out_dir, exist_ok=True)
    with open(os.path.join(a.out_dir, "caseloads.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))
    with open(os.path.join(a.out_dir, "cma_shapes.json"), "w") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f, separators=(",", ":"))
    # One script file the page loads with a <script> tag, so the site also
    # works when index.html is opened straight from disk (no web server needed).
    bm_path = os.path.join(a.out_dir, "basemap.json")
    basemap = json.load(open(bm_path)) if os.path.exists(bm_path) else None
    bundle = {"data": out, "shapes": {"type": "FeatureCollection", "features": features}, "basemap": basemap}
    with open(os.path.join(a.out_dir, "app_data.js"), "w") as f:
        f.write("window.APP_DATA = ")
        json.dump(bundle, f, separators=(",", ":"))
        f.write(";\n")
    print(f"{len(codes)} CMAs, {nq} quarters ({quarters[0]} to {quarters[-1]}); "
          f"population: {pop_source}; shapes: {shapes_source}")


if __name__ == "__main__":
    main()
