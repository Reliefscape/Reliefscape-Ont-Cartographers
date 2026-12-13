# Reliefscape: OW & ODSP Caseloads

An interactive website for the STA313 mock design: Ontario Works and ODSP caseloads
for Ontario's 15 CMAs, yearly from 2003 to 2026 (each year is the average of its four
quarterly counts; 2026 has March only so far). Pure HTML/JS (deck.gl for the 3D map,
D3 for the flat map and charts). No server or build step is needed.

## Run it

Open `index.html` in a browser (Chrome, Edge, Firefox or Safari). That's it.
To host it, upload the whole folder to any static host (GitHub Pages, Netlify, the
U of T web space). Everything it needs is in this folder; nothing loads from the internet.

## Where each mock-design component lives

| Component | What it does | Code |
|---|---|---|
| A. Header | 3D Map / Flat Map / About buttons; title "Reliefscape: OW & ODSP Caseloads", with the program on the map lit up and the other greyed out; header, windows and sliders float translucently over a full-screen map | `index.html` header, `setView`, `renderTitle` in `app.js` |
| B. Story window (one window; while comparing it compares year A and year B in every chart, and adds an A vs B section with both totals, the change and the largest regional changes) | Page 1: date and caseload, with a **This year \| Trend** switch beside the caseload number (in Compare, on the A vs B header) that adds a light grey line of the area's caseload or rate from 2003 to 2026, with the recession and COVID-19 shaded and the year(s) marked. Then 4 charts: sex of case head as a pie, and age, family type and family size as horizontal bars. Each chart has a **This year \| Trend** switch: *This year* shows the breakdown for the selected year, *Trend* shows it from 2003 to 2026 with the selected year(s) marked (female/male counts for sex, shares of cases for the others). Then "What this data reveals". Page 2: "(year) caseloads by area", a ranked list of the 15 CMAs + Rest of Ontario; hovering a row highlights the area on the map, clicking the map highlights the row | `renderPanel`, `page1Html`, `page2Html`, `drawCharts`, `totTrend`, `chartBox`, `gpie`/`gpie2`, `hbars`/`hbars2`, `sexTrend`, `shareTrend` in `app.js`; text in `story.js` |
| C. Map | 3D prisms extruded from the real CMA outlines (deck.gl, slightly translucent) and a flat choropleth (D3) labelled with short names (OTT, TOR, HAM, …) that show the full name and numbers on hover. Hover = tooltip, click = select. Rest of Ontario is one grey interactive area with no prism | `init3d`, `layers3d`, `initFlat`, `placeLabels` |
| D. Year slider (A) | 2003–2026, grey intro zone at the start, red zones for the 2008–09 recession and COVID-19 (click an event name to jump to it), Play button | `initTimeline`; events in `story.js` |
| D2. Comparison (slider B, Compare button) | Purple slider B under slider A; both start on the intro. Press **Compare** (B moves to 2003 if it is on the intro) or drag B onto a year to compare; press Compare again or drag B back to the intro to leave. While comparing, a **Side by side / Net change** switch appears. *Side by side* shows two linked maps (same colour scale; pan, zoom, tilt and hover linked, in 3D and flat). *Net change* shows one map of the later year minus the earlier year, whichever slider holds it: increases rise in green, decreases sink in red | `setCompare`, `renderMapShows`, `applyLayout`, `make3d`, `makeFlat` |
| E. OW / ODSP toggle | Above the map, centred | `setProg` |
| F. Total cases / rate toggle | Toolbar, top right: "Total cases" or "Rate per 1,000 residents" | `setMeasure` |
| G. Legend | Compact horizontal key at the bottom right of the map; bins change with the measure | `renderLegend`, `BINS` |

## Data

`data/app_data.js` holds everything the site reads (caseloads, population, CMA shapes, basemap).
It is built by `tools/build_data.py` (Python 3, standard library only).

- **Caseloads:** the five raw Ontario OW and ODSP caseload CSVs. Rest of Ontario = Ontario
  total minus the 15 CMAs.
- **Population (rate per 1,000 residents):** Statistics Canada July 1 estimates, table
  17-10-0148-01 for the CMAs (2021 boundaries; Ottawa-Gatineau uses its Ontario part) and
  17-10-0005-01 for Ontario. Rest of Ontario = Ontario minus the 15 CMAs. 2025 is the latest
  estimate and is carried forward to 2026.
- **CMA outlines:** the Statistics Canada 2021 census CMA boundary file (lcma000b21a), Ontario
  parts only, simplified with mapshaper (`data/cma_boundaries_statcan2021.geojson`).

To rebuild after new data, knit `01_clean_caseloads.Rmd` and `02_build_map_data.Rmd`, then run:

```
python3 tools/build_data.py --clean-dir ../rmd/data/clean --map-dir ../rmd/output
```

The script also writes a `data/caseloads.json` copy, which the site does not use and can be deleted.

`data/basemap.json` (Ontario outline, neighbours, Great Lakes) is Natural Earth 1:50m
(public domain).

## Libraries (bundled in `lib/`)

- deck.gl 9.4.2 (MIT), D3 7.9.2 (ISC)

**Tilt globe (3D map):** drag the small globe at the bottom left of the map to tilt (up/down, up to 85°) and turn (left/right) the view; double-click it to reset the tilt and turn. Both comparison maps follow it. See `initGlobe` / `drawGlobe` in `app.js`.

**Font:** Montserrat (300/400/500/600), bundled in `fonts/` under the SIL Open Font License (`fonts/OFL-Montserrat.txt`), so it works offline and on GitHub Pages.
