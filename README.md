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
| B. Story window (one window; while comparing it compares year A and year B in every chart, and a second "A vs B comparison" window shows both totals, the change and the largest regional changes) | Page 1: date, caseload, 4 charts (sex over time, age as a pie, family type, family size), "What this data reveals". Page 2: ranked list of the 15 CMAs + Rest of Ontario; hovering a row highlights the area on the map, clicking the map highlights the row | `renderPanel`, `page1Html`, `page2Html`, `drawCharts` in `app.js`; text in `story.js` |
| C. Map | 3D prisms extruded from the real CMA outlines (deck.gl) and flat choropleth with names and values on the map (D3). Hover = tooltip, click = select. Rest of Ontario is one grey interactive area with no prism | `init3d`, `layers3d`, `initFlat`, `placeLabels` |
| D. Year slider | 2003–2026, grey intro zone at the start, red zones for the 2008–09 recession and COVID-19, play button, arrow keys | `initTimeline`; events in `story.js` |
| D2. Comparison year slider | Purple slider under the year slider. Both sliders are always shown and start on the intro; moving either onto a year opens a second story window beside the first in the left-hand column for the comparison year, with its own charts, list and "What this data reveals" text including a comparison paragraph. By default two maps appear side by side (main year left, comparison year right, same colour scale) with pan, zoom, tilt and hover linked, in both the 3D and flat views. A **Compare as** toggle in the slider bar switches to a single **Net change** map (later year minus earlier year): increases rise as prisms on a yellow → red → near-black ramp, decreases sink below the ground on a light-blue → near-black navy ramp (no neutral grey; darker = bigger change). A **Tilt** globe on the 3D map tilts and turns the view, and **Play** can run *Since 2003* or *Year over year* (2003→2004, 2004→2005, …; 2025→2026 is flagged as a partial year). | `setCompare`, `renderMapShows`, `applyLayout`, `make3d`, `makeFlat` |
| E. OW / ODSP toggle | Above the map, centred | `setProg` |
| F. Total cases / rate toggle | Toolbar, top right: "Total cases" or "Rate per 1,000 residents" | `setMeasure` |
| G. Legend | Compact horizontal key at the bottom right of the map; bins change with the measure | `renderLegend`, `BINS` |

## Writing the story

Edit `story.js`. Add hand-written notes for any quarter in `NOTES`
(e.g. `2021: { OW: "...", ODSP: "..." }`) and edit the event zones in `EVENTS`.
Every quarter also gets automatic insights computed from the data (year-over-year change,
biggest mover, count vs rate ranking, who makes up the caseload).

## Data

`data/app_data.js` is built by `tools/build_data.py` (Python 3, standard library only).

**What's real now:**
- All caseload numbers come from the five raw Ontario caseload CSVs.
  Rest of Ontario = Ontario total minus the 15 CMAs.
- CMA outlines and the Ontario outline are the Statistics Canada 2021 cartographic boundary
  files (`data/cma_boundaries_statcan2021.geojson`, Ontario parts only, simplified with
  mapshaper). statcan.gc.ca itself was unreachable from the build machine, so they were taken
  from a public GitHub mirror of the StatCan file (github.com/fredmartins-cbcrc/CTJSON).
  Your 02 Rmd downloads the same file directly from StatCan.

**What's a placeholder:** populations (for the rate view) are typed-in approximations of
census counts. The site shows a yellow "Preview data" note until they are replaced.

**To switch to the real population (and your own boundary file)**, knit `01_clean_caseloads.Rmd` and
`02_build_map_data.Rmd` (02 downloads the StatCan files), then run:

```
python3 tools/build_data.py --clean-dir ../rmd/data/clean --map-dir ../rmd/output
```

This reads `caseload_long.csv` (population, StatCan 17-10-0148-01) and
`caseload_map_ow.geojson` (2021 CMA boundary file) from the 02 outputs. The note disappears
automatically once both are real.

You can also rebuild straight from the raw CSVs (files are identified by their columns,
like 01 does): `python3 tools/build_data.py --raw-dir data/raw`

`data/basemap.json` (Ontario outline, neighbours, Great Lakes) is Natural Earth 1:50m
(public domain).

## Libraries (bundled in `lib/`)

- deck.gl 9.4.2 (MIT), D3 7.9.2 (ISC)
