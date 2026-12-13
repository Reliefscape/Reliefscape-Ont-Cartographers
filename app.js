/* Ontario Caseload Map: app logic. Components A–G follow the STA313 mock design. */
(function () {
  "use strict";
  const { data: D, shapes: SHAPES, basemap: BASE } = window.APP_DATA;
  const S = window.STORY;
  const Q = D.quarters;                         // quarterly data: "2003-03" ... "2026-03"
  // The map steps by year. Each year's value is the average of every quarter
  // reported that year (March, June, September, December). 2026 has March only.
  const YEARS = [...new Set(Q.map(q => +q.slice(0, 4)))];
  const QOF = YEARS.map(y => Q.map((q, k) => q.startsWith(y + "-") ? k : -1).filter(k => k >= 0));
  const QLAB = { "03": "Mar", "06": "Jun", "09": "Sep", "12": "Dec" };
  const avgYear = arr => QOF.map(ks => ks.reduce((t, k) => t + arr[k], 0) / ks.length);
  const QD = { programs: D.programs, population: D.population };   // raw quarterly data, kept for tooltips
  D.programs = Object.fromEntries(Object.entries(QD.programs).map(([p, areas]) =>
    [p, Object.fromEntries(Object.entries(areas).map(([c, f]) =>
      [c, Object.fromEntries(Object.entries(f).map(([k, a]) => [k, avgYear(a)]))]))]));
  D.population = Object.fromEntries(Object.entries(QD.population).map(([c, a]) => [c, avgYear(a)]));
  const YQ = Object.fromEntries(YEARS.map((y, k) => [y, k]));   // year -> index into the yearly arrays
  const nQ = y => QOF[YQ[y]].length;
  const yearTag = y => nQ(y) === 4 ? "Average of 4 quarters" : `${QOF[YQ[y]].map(k => QLAB[Q[k].slice(5)]).join(", ")} only`;
  const NY = YEARS.length;
  // Short names for the flat map's labels; hovering an area or its label shows the full name and details
  const ABBR = { "505": "OTT", "521": "KGN", "529": "PTBO", "532": "OSH", "535": "TOR", "537": "HAM", "539": "STC-N",
    "541": "KCW", "543": "BRA", "550": "GUE", "555": "LDN", "559": "WIN", "568": "BAR", "580": "SUD", "595": "TBAY", ROO: "Rest of ON" };                      // 24
  const CODES = D.cmas.map(c => c.code);
  const NAMES = Object.fromEntries(D.cmas.map(c => [c.code, c.name]));
  NAMES.ROO = "Rest of Ontario";
  NAMES.ON = "Ontario (all)";
  const PROG_NAME = { OW: "Ontario Works", ODSP: "ODSP" };
  const PLACEHOLDER = D.meta.shapes_source === "placeholder_circles";
  const APPROX_POP = D.meta.population_source === "approximate";

  // ---------- colour scales (component G) ----------
  const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];   // one-hue sequential
  // Net change: two ramps and no neutral. Increases run light -> dark green,
  // decreases light -> dark red. Darker = bigger change.
  const NET_UP = ["#c7f0cf", "#7fd98f", "#34b35a", "#167a3a", "#06381a"];
  const NET_DOWN = ["#fbd0c9", "#f2897a", "#d93a2b", "#9a1218", "#45060a"];
  const DIV = [...NET_DOWN].reverse().concat(NET_UP);   // legend order: big decrease ... big increase
  const signed = (v, f) => (v > 0 ? "+" : v < 0 ? "−" : "") + f(Math.abs(v));
  const BINS = {
    count: { breaks: [2500, 5000, 10000, 15000, 25000, 50000], fmt: v => v.toLocaleString("en-CA") },
    rate: { breaks: [10, 15, 20, 25, 30, 35], fmt: v => String(v) },
    // net change between the two compared years (later minus earlier). Breaks are the size
    // of the change, roughly logarithmic so small changes still get their own shade.
    changeCount: { breaks: [100, 500, 2000, 10000], fmt: v => signed(v, a => a.toLocaleString("en-CA")) },
    changeRate: { breaks: [0.25, 1, 3, 8], fmt: v => signed(v, String) }
  };
  const GREY = "#8e9399";
  const ACCENT = "#f47230";
  const binOf = (v, k) => { const b = BINS[k].breaks; let n = 0; while (n < b.length && v >= b[n]) n++; return n; };
  const hexRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

  // ---------- state ----------
  const st = {
    view: "3d", prog: "OW", measure: "count",
    t: 0,                 // main year slider: 0 = intro, 1..24 = 2003..2026
    cmpOn: false, cmpT: 0,   // year B slider; both sliders start at the intro
    mapShows: "A",        // while comparing: "side" (two maps) or "change" (one net-change map)
    cmpView: "side",      // the comparison view chosen with the Net change button, kept between comparisons
    area: "ON", hover: null, page: { A: 1, B: 1 }, playing: null
  };
  const isIntro = () => st.t === 0;
  const yearOf = t => YEARS[Math.max(1, t) - 1];
  const yA = () => yearOf(st.t), yB = () => yearOf(st.cmpT);
  const iA = () => YQ[yA()], iB = () => YQ[yB()];

  // ---------- data access ----------
  const P = () => D.programs[st.prog];
  const api = {
    codes: CODES,
    name: c => NAMES[c],
    cases: (c, i) => P()[c].cases[i],
    field: (c, f, i) => P()[c][f][i],
    rate: (c, i) => P()[c].cases[i] / D.population[c][i] * 1000
  };
  const value = (c, i, m = st.measure) => m === "count" ? api.cases(c, i) : api.rate(c, i);
  const fmtVal = (v, m = st.measure) => v == null ? "n/a" : m === "count" ? Math.round(v).toLocaleString("en-CA") : v.toFixed(1);
  const pctTxt = v => (v > 0 ? "+" : "") + v.toFixed(0) + "%";

  // What the map is drawing right now
  const changeMode = () => st.cmpOn && st.mapShows === "change" && yA() !== yB();
  const span = () => yA() <= yB() ? [iA(), iB(), yA(), yB()] : [iB(), iA(), yB(), yA()];   // earlier -> later
  const mapI = () => st.cmpOn && st.mapShows === "B" ? iB() : iA();
  function mapVal(c) {
    if (changeMode()) { const [e, l] = span(); return value(c, l) - value(c, e); }   // net change, later − earlier
    return value(c, mapI());
  }
  const scaleKey = () => changeMode() ? (st.measure === "count" ? "changeCount" : "changeRate") : st.measure;
  const netBin = v => binOf(Math.abs(v), scaleKey());              // 0 (smallest) .. 4 (largest)
  const netColor = v => (v >= 0 ? NET_UP : NET_DOWN)[netBin(v)];     // exactly 0 shows as the lightest green
  const colorOf = (v) => v == null ? GREY : changeMode() ? netColor(v) : RAMP[binOf(v, scaleKey())];
  // Red and green are taken by the net-change ramps, so the highlight turns yellow there
  const HL = () => changeMode() ? "#ffd84d" : ACCENT;
  const fmtNet = v => v === 0 ? "±0" : signed(v, a => fmtVal(a));
  const fmtMap = v => changeMode() ? fmtNet(v) : fmtVal(v);

  // ---------- DOM ----------
  const $ = s => document.querySelector(s);
  const tip = $("#tooltip");
  function showTip(html, x, y) {
    tip.innerHTML = html; tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    tip.style.left = left + "px"; tip.style.top = top + "px";
  }
  const hideTip = () => { tip.hidden = true; };
  function tipHtml(c) {
    const line = (y, i) => `<b>${y}</b>: ${Math.round(api.cases(c, i)).toLocaleString("en-CA")} cases · ${api.rate(c, i).toFixed(1)} per 1,000`;
    const qline = y => `<div class="muted">${y} by quarter: ${QOF[YQ[y]].map(k => `${QLAB[Q[k].slice(5)]} ${Math.round(QD.programs[st.prog][c].cases[k]).toLocaleString("en-CA")}`).join(" · ")}</div>`;
    let h = `<b>${NAMES[c]}</b> · ${PROG_NAME[st.prog]}<br>${line(yA(), iA())}${isIntro() ? "" : qline(yA())}`;
    if (st.cmpOn) {
      const [e, l, ye, yl] = span();
      const net = value(c, l) - value(c, e), pc = (value(c, l) / value(c, e) - 1) * 100;
      const unit = st.measure === "count" ? "cases" : "per 1,000";
      h += `${line(yB(), iB())}${qline(yB())}<b class="${net > 0 ? "net-up" : net < 0 ? "net-down" : ""}">Net ${net > 0 ? "increase" : net < 0 ? "decrease" : "change"} ${ye}→${yl}: ${fmtNet(net)} ${unit}</b> <span class="muted">(${pctTxt(pc)})</span>`;
    }
    if (c === "ROO") h += `<div class="muted">Everything outside the 15 CMAs (Ontario total minus the CMAs). Shown grey, without a prism.</div>`;
    return h;
  }

  // ======================================================================
  // Component C. Maps are drawn by "side": "A" is the main year, "B" the
  // comparison year. Normally one map is shown; in side-by-side compare
  // mode two maps sit next to each other with pan, zoom and hover synced.
  // ======================================================================
  const sideBySide = () => st.cmpOn && st.mapShows === "side";
  // value drawn on a given map side
  function sideVal(c, side) {
    if (side === "B") return value(c, iB());
    if (sideBySide()) return value(c, iA());
    return mapVal(c);
  }
  const pick = info => info.object ? (info.layer.id === "roo" ? "ROO" : info.object.properties.code) : null;

  // ---------- 3D: deck.gl prisms extruded from the real CMA outlines ----------
  const VIEWS3D = {
    south: { longitude: -79.3, latitude: 45.3, zoom: 5.23, pitch: 48, bearing: -12 },
    cmp: { longitude: -80.9, latitude: 44.5, zoom: 4.65, pitch: 48, bearing: -12 },
    ghz: { longitude: -79.75, latitude: 42.65, zoom: 7.35, pitch: 55, bearing: -18 },
    all: { longitude: -83.5, latitude: 44.2, zoom: 4.6, pitch: 45, bearing: -8 }
  };
  const decks = {};                             // { A: Deck, B: Deck }
  const MAXPITCH = 85;                          // the net-change map tilts low to show sunken prisms
  let viewState3d = { ...VIEWS3D.south, maxPitch: MAXPITCH };
  let lastChg = false, pitchBeforeChg = null;
  let globeUsed = false;                        // once the tilt globe is used, net change stops auto-tilting
  const elevScale = () => changeMode() ? (st.measure === "count" ? 190000 / 25000 : 190000 / 12)
    : st.measure === "count" ? 190000 / 130000 : 190000 / 45;
  // In net-change mode increases rise above the ground and decreases sink below it.
  // The ground layers then stop writing depth, so the sunken prisms stay visible through them.
  const groundParams = () => changeMode() ? { depthWriteEnabled: false } : {};
  const groundA = () => changeMode() ? 150 : 255;   // see-through ground, so sunken prisms show beneath it
  // Sunken prisms are built as closed solids: the outline is lowered to the bottom
  // (z = depth) and extruded back up to the ground, so they have a floor, walls and a lid.
  const sinkCache = {};
  function sunk(f, z) {
    const k = f.properties.code + ":" + Math.round(z);
    if (sinkCache[k]) return sinkCache[k];
    const low = r => r.map(([x, y]) => [x, y, z]);
    const g = f.geometry;
    const coords = g.type === "Polygon" ? g.coordinates.map(low) : g.coordinates.map(p => p.map(low));
    return (sinkCache[k] = { type: "Feature", properties: { ...f.properties, depth: -z }, geometry: { type: g.type, coordinates: coords } });
  }

  function layers3d(side) {
    const hov = st.hover, sel = st.area, key = [side, st.prog, st.measure, st.t, st.cmpOn, st.cmpT, st.mapShows];
    const chg = side === "A" && changeMode(), gp = groundParams();
    const rooHi = hov === "ROO" || sel === "ROO";
    const val = c => sideVal(c, side);
    const fill = c => (c === hov || c === sel) ? [...hexRgb(HL()), 245] : [...hexRgb(colorOf(val(c))), 235];
    const sunkData = chg ? SHAPES.features.filter(f => val(f.properties.code) < 0).map(f => sunk(f, val(f.properties.code) * elevScale())) : [];
    return [
      new deck.GeoJsonLayer({
        id: "cmas-sunk", data: sunkData, visible: chg, pickable: true, extruded: true, wireframe: true, stroked: true,
        opacity: 0.7, parameters: { depthMask: false },
        getElevation: f => f.properties.depth,
        getFillColor: f => fill(f.properties.code),
        getLineColor: [125, 151, 179, 200],
        material: { ambient: 0.55, diffuse: 0.6, shininess: 24, specularColor: [60, 64, 70] },
        updateTriggers: { getFillColor: [...key, hov, sel] }
      }),
      new deck.GeoJsonLayer({
        id: "neighbours", data: BASE.neighbours, stroked: true, filled: true,
        getFillColor: [78, 82, 87, groundA()], getLineColor: [112, 117, 123], lineWidthMinPixels: 0.6, parameters: gp,
        updateTriggers: { getFillColor: key }
      }),
      new deck.GeoJsonLayer({ id: "lakes", data: BASE.lakes, filled: true, stroked: false, getFillColor: [52, 66, 82, groundA()], parameters: gp, updateTriggers: { getFillColor: key } }),
      new deck.GeoJsonLayer({
        id: "roo", data: BASE.ontario, stroked: true, filled: true, pickable: true,
        getFillColor: [...hexRgb(rooHi ? "#b6babf" : GREY), groundA()],
        getLineColor: rooHi ? hexRgb(ACCENT) : [45, 48, 52],
        lineWidthMinPixels: rooHi ? 2.5 : 1, parameters: gp,
        updateTriggers: { getFillColor: [hov, sel, ...key], getLineColor: [hov, sel] }
      }),
      new deck.GeoJsonLayer({
        id: "cmas", data: SHAPES, pickable: true, extruded: true, opacity: 0.7, parameters: { depthMask: false }, wireframe: true, stroked: true,
        getElevation: f => (chg ? Math.max(0, val(f.properties.code)) : Math.abs(val(f.properties.code))) * elevScale(),
        getFillColor: f => {
          const c = f.properties.code;
          if (c === hov || c === sel) return [...hexRgb(HL()), 245];
          return [...hexRgb(colorOf(val(c))), 230];
        },
        getLineColor: [125, 151, 179, 200],
        material: { ambient: 0.55, diffuse: 0.6, shininess: 24, specularColor: [60, 64, 70] },
        transitions: { getElevation: { duration: 450 } },
        updateTriggers: { getElevation: key, getFillColor: [...key, hov, sel] }
      }),
      new deck.GeoJsonLayer({
        id: "ground-outline", data: SHAPES, visible: chg, filled: false, stroked: true,
        getLineColor: [235, 238, 241, 200], lineWidthMinPixels: 1.2
      })
    ];
  }
  function make3d(side) {
    const el = $(side === "A" ? "#map3d" : "#map3dB");
    decks[side] = new deck.Deck({
      parent: el,
      views: new deck.MapView({ repeat: false }),
      viewState: viewState3d,
      onViewStateChange: ({ viewState }) => { set3dView(viewState); },
      controller: { dragRotate: true, touchRotate: true },
      layers: layers3d(side),
      getCursor: ({ isHovering }) => isHovering ? "pointer" : "grab",
      onHover: info => {
        const c = pick(info), r = el.getBoundingClientRect();
        if (c) showTip(tipHtml(c), info.x + r.left, info.y + r.top); else hideTip();
        setHover(c, "map");
      },
      onClick: info => selectArea(pick(info) || "ON", "map")
    });
  }
  // The map fills the screen; the header, windows and sliders float over it.
  // overlayPad() says how much of each map is covered, so the map centres
  // itself in the part you can actually see.
  function overlayPad(side) {
    const hd = $(".topbar").getBoundingClientRect().bottom;
    const dk = $("#dock").getBoundingClientRect().right;
    const tl = window.innerHeight - $("#timeline").getBoundingClientRect().top;
    // left padding = whatever part of this map sits under the windows
    const el = $(side === "B" ? (st.view === "flat" ? "#mapflatB" : "#map3dB") : (st.view === "flat" ? "#mapflat" : "#map3d"));
    const left = el ? el.getBoundingClientRect().left : 0;
    return { left: Math.round(Math.max(0, dk - left) + 10), right: 10, top: Math.round(hd + 8), bottom: Math.round(tl + 8) };
  }
  function set3dView(vs) {                      // one view state shared by both 3D maps
    const { padding, ...rest } = vs;
    viewState3d = { ...rest, maxPitch: MAXPITCH };
    Object.entries(decks).forEach(([k, d]) => d.setProps({ viewState: { ...rest, padding: overlayPad(k) } }));
    drawGlobe();
  }

  // ---------- Tilt globe: drag it to tilt (up/down) and turn (left/right) the 3D map ----------
  // Only the viewing angle changes; the map's position and zoom stay put. Double-click resets
  // the angle. Tilt goes almost to a side view. Both linked maps follow it.
  const GLOBE_R = 27;                           // same size and place as before (68px box)
  function initGlobe() {
    const el = $("#globe");
    const svg = d3.select(el).select("svg");
    svg.selectAll("*").remove();
    const grad = svg.append("defs").append("radialGradient").attr("id", "globeShade").attr("cx", "38%").attr("cy", "32%").attr("r", "75%");
    grad.append("stop").attr("offset", "0%").attr("stop-color", "#5a6470");
    grad.append("stop").attr("offset", "100%").attr("stop-color", "#111418");
    const g = svg.append("g");
    g.append("circle").attr("r", GLOBE_R).attr("fill", "url(#globeShade)").attr("stroke", "rgba(255,255,255,.35)");
    g.append("path").attr("class", "g-grat");
    g.append("path").attr("class", "g-ground");
    g.append("circle").attr("class", "g-north").attr("r", 3.6);
    g.append("text").attr("class", "g-n").attr("text-anchor", "middle").attr("dy", "0.35em").text("N");
    let drag = null, lastDown = 0;
    const reset = () => set3dView({ ...viewState3d, pitch: VIEWS3D.south.pitch, bearing: VIEWS3D.south.bearing, transitionDuration: 600, transitionInterpolator: new deck.FlyToInterpolator() });
    el.addEventListener("pointerdown", e => {
      const now = Date.now();
      if (now - lastDown < 350) { lastDown = 0; drag = null; reset(); return; }   // double-click resets the angle
      lastDown = now;
      drag = { x: e.clientX, y: e.clientY, p: viewState3d.pitch, b: viewState3d.bearing }; el.setPointerCapture(e.pointerId); el.classList.add("on");
    });
    el.addEventListener("pointermove", e => {
      if (!drag) return;
      globeUsed = true;
      const pitch = Math.max(0, Math.min(MAXPITCH, drag.p + (e.clientY - drag.y) * 0.7));
      const bearing = drag.b - (e.clientX - drag.x) * 0.9;
      set3dView({ ...viewState3d, pitch, bearing, transitionDuration: 0 });
    });
    const end = () => { drag = null; el.classList.remove("on"); };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
    drawGlobe();
  }
  function drawGlobe() {
    const el = $("#globe");
    if (!el || !el.querySelector(".g-grat")) return;
    const { pitch = 0, bearing = 0 } = viewState3d;
    // Looking down at the north pole = map seen from straight above; tilting moves the view toward the equator
    const proj = d3.geoOrthographic().scale(GLOBE_R).translate([0, 0]).clipAngle(90).rotate([bearing, -90 + pitch]);
    const path = d3.geoPath(proj);
    const g = d3.select(el).select("g");
    g.select(".g-grat").attr("d", path(d3.geoGraticule().step([30, 30])()));
    g.select(".g-ground").attr("d", path({ type: "LineString", coordinates: d3.range(0, 361, 5).map(x => [x, 0]) }));
    const n = proj([180, 0]) || [0, -GLOBE_R];
    g.select(".g-north").attr("cx", n[0]).attr("cy", n[1]);
    g.select(".g-n").attr("x", n[0]).attr("y", n[1]);
    el.title = `Tilt ${Math.round(pitch)}° · turn ${Math.round(((bearing % 360) + 360) % 360)}°\nDrag up/down to tilt, left/right to turn. Double-click to reset.`;
  }
  function init3d() { make3d("A"); }
  function fly3d(k) {
    set3dView({ ...VIEWS3D[k], transitionDuration: 900, transitionInterpolator: new deck.FlyToInterpolator() });
  }
  function render3d() {
    if (sideBySide() && !decks.B) make3d("B");
    // Entering the net-change map tilts the camera low so prisms below the ground are visible;
    // leaving it restores the previous tilt. Once the tilt globe is used, this stops.
    const chg = changeMode();
    if (chg !== lastChg && st.view === "3d" && !globeUsed) {
      if (chg) { pitchBeforeChg = viewState3d.pitch; set3dView({ ...viewState3d, pitch: 74, transitionDuration: 700, transitionInterpolator: new deck.FlyToInterpolator() }); }
      else if (pitchBeforeChg != null) set3dView({ ...viewState3d, pitch: pitchBeforeChg, transitionDuration: 700, transitionInterpolator: new deck.FlyToInterpolator() });
    }
    lastChg = chg;
    Object.entries(decks).forEach(([side, d]) => d.setProps({ layers: layers3d(side) }));
  }

  // ---------- Flat: D3 choropleth with names and values on the map ----------
  // d3 uses spherical winding (clockwise outer rings); GeoJSON from R/sf and mapshaper
  // (RFC 7946) is counter-clockwise, so reverse any ring that would cover the globe.
  function rewindForD3(fc) {
    const out = JSON.parse(JSON.stringify(fc));
    const feats = out.type === "FeatureCollection" ? out.features : [out];
    feats.forEach(f => {
      const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [];
      polys.forEach(poly => poly.forEach((ring, k) => {
        const area = d3.geoArea({ type: "Polygon", coordinates: [ring] });
        if ((k === 0 && area > 2 * Math.PI) || (k > 0 && area < 2 * Math.PI)) ring.reverse();
      }));
    });
    return out;
  }
  const SHAPES_D3 = rewindForD3(SHAPES);
  const ONT_D3 = rewindForD3(BASE.ontario);
  const FLAT_BOUNDS = {
    all: [[-95.2, 41.6], [-74.3, 56.9]],
    south: [[-83.3, 41.6], [-74.3, 46.9]],
    ghz: [[-81.2, 42.75], [-78.2, 44.6]]
  };
  const flats = {};                             // { A: flat map, B: flat map }
  let flatZoomKey = "south", syncing = false;

  function makeFlat(side) {
    const svgEl = $(side === "A" ? "#mapflat" : "#mapflatB");
    const svg = d3.select(svgEl);
    const F = { side, svg, k: 1, t: d3.zoomIdentity };
    const { width, height } = svgEl.getBoundingClientRect();
    F.proj = d3.geoConicConformal().parallels([44.5, 49]).rotate([84, 0]).fitExtent([[20, 20], [width - 20, height - 20]], ONT_D3);
    const path = d3.geoPath(F.proj);
    svg.selectAll("*").remove();
    const g = F.g = svg.append("g");
    g.append("g").selectAll("path").data(BASE.neighbours.features).join("path")
      .attr("d", path).attr("fill", "#4e5257").attr("stroke", "#70757b").attr("stroke-width", 0.6).attr("vector-effect", "non-scaling-stroke");
    g.append("g").selectAll("path").data(BASE.lakes.features).join("path")
      .attr("d", path).attr("fill", "#344252").attr("stroke", "none").style("pointer-events", "none");
    g.append("path").datum(ONT_D3).attr("class", "roo").attr("d", path)
      .attr("fill", GREY).attr("stroke", "#2d3034").attr("stroke-width", 1).attr("vector-effect", "non-scaling-stroke")
      .style("cursor", "pointer")
      .on("mousemove", e => { showTip(tipHtml("ROO"), e.clientX, e.clientY); setHover("ROO", "map"); })
      .on("mouseleave", () => { hideTip(); setHover(null, "map"); })
      .on("click", e => { e.stopPropagation(); selectArea("ROO", "map"); });
    g.append("g").attr("class", "cmas").selectAll("path").data(SHAPES_D3.features).join("path")
      .attr("d", path).attr("stroke", "#7d97b3").attr("stroke-width", 0.8).attr("vector-effect", "non-scaling-stroke")
      .style("cursor", "pointer")
      .on("mousemove", (e, f) => { showTip(tipHtml(f.properties.code), e.clientX, e.clientY); setHover(f.properties.code, "map"); })
      .on("mouseleave", () => { hideTip(); setHover(null, "map"); })
      .on("click", (e, f) => { e.stopPropagation(); selectArea(f.properties.code, "map"); });
    g.append("g").attr("class", "leaders");
    g.append("g").attr("class", "labels");
    F.zoom = d3.zoom().scaleExtent([0.3, 60]).on("zoom", e => {
      F.t = e.transform; F.k = e.transform.k;
      g.attr("transform", e.transform);
      placeLabels(F);
      if (!syncing && e.sourceEvent) {          // user panned/zoomed this map: mirror it on the other
        syncing = true;
        Object.values(flats).forEach(o => { if (o !== F) o.svg.call(o.zoom.transform, e.transform); });
        syncing = false;
      }
    });
    svg.call(F.zoom).on("dblclick.zoom", null);
    svg.on("click", () => selectArea("ON", "map"));
    flats[side] = F;
    renderFlatOne(F);
    zoomFlatOne(F, flatZoomKey, 0);
  }

  // Free screen area for the map (outside the floating panels and controls)
  function freeBox(F) {
    const { width, height } = F.svg.node().getBoundingClientRect();
    const p = overlayPad(F.side);
    const lab = sideBySide() ? 70 : 10;   // room for the long labels at the edges
    return [p.left + lab, p.top + 30, width - p.right - lab, height - p.bottom - 10];
  }
  function zoomFlatOne(F, k, dur) {
    const [L, T, R, B] = freeBox(F);
    const [[x0, y0], [x1, y1]] = FLAT_BOUNDS[k].map(p => F.proj(p));
    const bx0 = Math.min(x0, x1), bx1 = Math.max(x0, x1), by0 = Math.min(y0, y1), by1 = Math.max(y0, y1);
    const s = Math.min((R - L) / (bx1 - bx0), (B - T) / (by1 - by0));
    const tr = d3.zoomIdentity.translate((L + R) / 2 - s * (bx0 + bx1) / 2, (T + B) / 2 - s * (by0 + by1) / 2).scale(s);
    (dur ? F.svg.transition().duration(dur) : F.svg).call(F.zoom.transform, tr);
  }
  function zoomFlat(k, dur = 750) { flatZoomKey = k; Object.values(flats).forEach(F => zoomFlatOne(F, k, dur)); }
  function initFlat() {
    Object.keys(flats).forEach(k => delete flats[k]);
    makeFlat("A");
    if (sideBySide()) makeFlat("B");
  }

  function renderFlatOne(F) {
    const hov = st.hover, sel = st.area, hi = c => c === hov || c === sel;
    F.g.select(".cmas").selectAll("path")
      .attr("fill", f => hi(f.properties.code) ? HL() : colorOf(sideVal(f.properties.code, F.side)))
      .attr("stroke", f => hi(f.properties.code) ? "#7a2e07" : "#7d97b3")
      .attr("stroke-width", f => hi(f.properties.code) ? 2.2 : 0.8);
    F.g.select(".roo")
      .attr("fill", hi("ROO") ? "#b6babf" : GREY)
      .attr("stroke", hi("ROO") ? ACCENT : "#2d3034")
      .attr("stroke-width", hi("ROO") ? 2.5 : 1);
    placeLabels(F);
  }
  function renderFlat() {
    if (!flats.A) return;
    if (sideBySide() !== !!flats.B) { if (st.view === "flat") initFlat(); else Object.keys(flats).forEach(k => delete flats[k]); return; }
    Object.values(flats).forEach(renderFlatOne);
  }

  // Labels are drawn at screen size (divided by zoom) and nudged apart greedily,
  // with leader lines, so the dense Golden Horseshoe stays readable.
  function placeLabels(F) {
    const k = F.k, T = F.t;
    const items = SHAPES.features.map(f => ({ code: f.properties.code, ll: f.properties.centroid }))
      .concat([{ code: "ROO", ll: [-86.2, 50.2] }]);
    items.forEach(d => {
      const p = F.proj(d.ll); d.x = p[0]; d.y = p[1];
      d.sx = T.applyX(d.x); d.sy = T.applyY(d.y);
      d.v = sideVal(d.code, F.side);
    });
    items.sort((a, b) => (a.code === "ROO") - (b.code === "ROO") || Math.abs(value(b.code, iA())) - Math.abs(value(a.code, iA())));
    const placed = [];
    const W = d => Math.max(NAMES[d.code].length * 6.4, 44) + 6, H = 28;
    const overlaps = r => placed.some(o => !(r.x1 < o.x0 || r.x0 > o.x1 || r.y1 < o.y0 || r.y0 > o.y1));
    const cands = [[0, 0], [0, -34], [0, 34], [70, 0], [-70, 0], [60, -34], [-60, -34], [60, 34], [-60, 34], [0, -64], [0, 64], [110, -20], [-110, -20], [110, 30], [-110, 30], [0, -96], [0, 96]];
    items.forEach(d => {
      const w = W(d);
      for (const [dx, dy] of cands) {
        const cx = d.sx + dx, cy = d.sy + dy;
        const r = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - H / 2, y1: cy + H / 2 };
        if (!overlaps(r)) { placed.push(r); d.lx = cx; d.ly = cy; d.moved = dx !== 0 || dy !== 0; return; }
      }
      d.lx = d.sx; d.ly = d.sy; d.moved = false;
    });
    const inv = t => [(t[0] - T.x) / k, (t[1] - T.y) / k];
    const lab = F.g.select(".labels").selectAll("g.flat-label").data(items, d => d.code)
      .join(enter => { const g = enter.append("g").attr("class", "flat-label"); g.append("text").attr("class", "nm"); g.append("text").attr("class", "nv"); return g; })
      .on("mousemove", (e, d) => { showTip(tipHtml(d.code), e.clientX, e.clientY); setHover(d.code, "map"); })
      .on("mouseleave", () => { hideTip(); setHover(null, "map"); });
    const chg = F.side === "A" && changeMode();
    lab.each(function (d) {
      const [x, y] = inv([d.lx, d.ly]);
      const dark = !d.moved && d.code !== "ROO" && (chg ? netBin(d.v) >= 2 : binOf(d.v, scaleKey()) >= 4);
      const g = d3.select(this).classed("dark", dark).attr("transform", `translate(${x},${y}) scale(${1 / k})`);
      g.select(".nm").attr("text-anchor", "middle").attr("y", -2).attr("font-size", 11.5).attr("stroke-width", 3)
        .text(ABBR[d.code] || d.code);
      g.select(".nv").attr("text-anchor", "middle").attr("y", 11).attr("font-size", 11).attr("stroke-width", 3)
        .text((chg ? fmtNet(d.v) : fmtVal(d.v)) + (d.code === "ROO" && !chg ? (st.measure === "count" ? " cases" : " per 1,000") : ""));
    });
    F.g.select(".leaders").selectAll("line").data(items.filter(d => d.moved), d => d.code)
      .join("line").attr("class", "leader")
      .attr("x1", d => d.x).attr("y1", d => d.y)
      .attr("x2", d => inv([d.lx, d.ly])[0]).attr("y2", d => inv([d.lx, d.ly + (d.ly > d.sy ? -14 : 14)])[1]);
  }

  // ======================================================================
  // Linked highlighting (map <-> lists in both windows)
  // ======================================================================
  function setHover(c, from) {
    if (st.hover === c) return;
    st.hover = c;
    render3d(); renderFlat();
    document.querySelectorAll(".list .li[data-code], .dv-row[data-code]").forEach(el => el.classList.toggle("hl", el.dataset.code === c));
    if (c && from === "map") document.querySelectorAll(`.list .li[data-code="${c}"]`).forEach(r => r.scrollIntoView({ block: "nearest" }));
  }
  function selectArea(c, from) {
    st.area = c || "ON";
    render3d(); renderFlat(); renderPanels();
    if (from === "map") document.querySelectorAll(`.list .li[data-code="${st.area}"]`).forEach(r => r.scrollIntoView({ block: "nearest" }));
  }

  // ======================================================================
  // Component B: story windows. Window A follows the main year slider,
  // window B follows the comparison year slider.
  // ======================================================================
  const lastMode = { A: "", B: "" };
  function renderPanels() {
    $("#panelB").hidden = true;   // the A vs B summary now lives inside window A
    renderWindow("A");
  }
  function renderWindow(w) {
    const win = $(w === "A" ? "#panelA" : "#panelB");
    const body = win.querySelector(".panel-body");
    const intro = w === "A" && isIntro();
    const mode = intro ? "intro" : "p" + st.page[w];
    const keep = mode === lastMode[w] ? body.scrollTop : 0;
    lastMode[w] = mode;
    requestAnimationFrame(() => { body.scrollTop = keep; });
    const pager = win.querySelector(".pager");
    if (intro) {
      body.innerHTML = introHtml();
      pager.hidden = true;
      body.querySelector(".cta").onclick = () => setT(NY);
      return;
    }
    pager.hidden = false;
    win.querySelector(".pg-label").textContent = `${st.page[w]} of 2`;
    win.querySelector(".pg-prev").disabled = st.page[w] === 1;
    win.querySelector(".pg-next").disabled = st.page[w] === 2;
    win.querySelector(".pg-prev").onclick = () => { st.page[w] = 1; renderWindow(w); };
    win.querySelector(".pg-next").onclick = () => { st.page[w] = 2; renderWindow(w); };
    const me = w === "A" ? { year: yA(), i: iA() } : { year: yB(), i: iB() };
    const other = st.cmpOn && !isIntro() ? (w === "A" ? { year: yB(), i: iB() } : { year: yA(), i: iA() }) : null;
    body.innerHTML = st.page[w] === 1 ? page1Html(w, me, other) : page2Html(w, me, other);
    if (st.page[w] === 1) {
      drawCharts(w, me, other);
      seeThrough(body);
      if (other) bindCmp(body);
      const sel = body.querySelector("select");
      sel.onchange = () => selectArea(sel.value, "panel");
      body.querySelectorAll("[data-action]").forEach(b => b.onclick = () => setMeasure(b.dataset.action));
    } else {
      body.querySelectorAll(".li[data-code]").forEach(el => {
        el.onmouseenter = () => setHover(el.dataset.code, "list");
        el.onmouseleave = () => setHover(null, "list");
        el.onclick = () => selectArea(el.dataset.code === st.area ? "ON" : el.dataset.code, "list");
      });
    }
  }

  function introHtml() {
    return `<div class="intro">
      <h2>Where are Ontario's social assistance caseloads, and how have they changed?</h2>
      <p>Reliefscape reshapes Ontario into a landscape of need. Each region rises with its <b>Ontario Works (OW)</b> and <b>Ontario Disability Support Program (ODSP)</b> caseloads, so the places under the most pressure stand out at a glance. Move through the years, compare any two, and see where support matters most.</p>
      <p>This interactive map shows every year from 2003 to 2026 for Ontario's 15 census metropolitan areas. Each year is the average of its four quarterly counts (March, June, September and December); 2026 has March only so far.</p>
      <h3>How to use it</h3>
      <ol>
        <li><b>One year:</b> drag slider A onto a year (leave B on Intro) for one map and this window's charts and insights for that year. Press <b>Play</b> to watch the map change year by year. Red zones mark major events; click an event name to jump to it.</li>
        <li><b>Compare two years:</b> press <b>Compare</b> (B starts at 2003) or drag slider B onto a year. <b>Side by side</b> shows the two-map comparison while <b>Net change</b> shows one map of the later year minus the earlier year. Press <b>Compare</b> again or drag B back to Intro to leave the comparison, or A back to Intro to return here.</li>
        <li><b>Pick a program</b> with the OW / ODSP switch above the map.</li>
        <li><b>Count or rate:</b> the switch at the top right changes between total cases and cases per 1,000 residents.</li>
        <li><b>Hover</b> over a prism or area for its numbers; <b>click</b> one to see who makes up its caseload.</li>
        <li><b>Explore the window:</b> each chart has a <b>This year | Trend</b> switch. <i>This year</i> shows the breakdown for the selected year, and <i>Trend</i> shows how it has changed since 2003. Page 2 of the window lists every area, and hovering a row highlights it on the map.</li>
        <li>Switch between the <b>3D Map</b> and the <b>Flat Map</b> in the header; drag to pan, scroll to zoom, and right-drag to tilt the 3D map.</li>
      </ol>
      <button class="cta">Start at the latest year →</button>
    </div>`;
  }

  function page1Html(w, me, other) {
    const i = me.i, a = st.area;
    const cases = api.cases(a, i), rate = api.rate(a, i);
    const yr = i >= 1 ? api.cases(a, i - 1) : null;
    const opts = ["ON", ...CODES.slice().sort((x, y) => NAMES[x].localeCompare(NAMES[y])), "ROO"]
      .map(c => `<option value="${c}" ${c === a ? "selected" : ""}>${NAMES[c]}</option>`).join("");
    const story = S.buildStory({ year: me.year, i, prog: st.prog, progName: PROG_NAME[st.prog], measure: st.measure, area: a, api, other });
    const since = (cases / api.cases(a, 0) - 1) * 100;
    const ref = other ? other.year : 2003;
    return `<div class="panel">
      ${other ? `<div class="sec-title">Year A vs year B · overview</div><span class="date-chip">${me.year}</span><span class="vs">vs</span><span class="date-chip b">${other.year}</span>`
        : `<div class="sec-title">Year overview</div><span class="date-chip">${me.year}</span>`}<span class="prog-chip">${PROG_NAME[st.prog]}</span>
      <div class="area-row">Showing <select aria-label="Area">${opts}</select></div>
      ${other ? "" : `<div class="headline"><span class="big">${Math.round(cases).toLocaleString("en-CA")}</span>${totSeg(w)}<span class="unit">cases · ${rate.toFixed(1)} per 1,000 residents</span></div>
      <div class="qnote">${yearTag(me.year)}${nQ(me.year) < 4 ? " (the rest of the year isn't published yet)" : ""}</div>
      <div class="delta">${yr ? `<b>${cases >= yr ? "▲" : "▼"} ${Math.abs((cases / yr - 1) * 100).toFixed(1)}%</b> vs ${me.year - 1} · ` : ""}<b>${pctTxt(since)}</b> since 2003${other && other.year !== me.year ? ` · <b>${pctTxt((cases / api.cases(a, other.i) - 1) * 100)}</b> vs ${other.year}` : ""}</div>`}
      ${views.tot === "trend" && !other ? totBox("A") : ""}
      ${other ? cmpHtml() : ""}
      ${other ? `<div class="sec-title" style="margin-top:14px">Who makes up the caseload · A vs B</div>` : ""}
      <div class="charts${other ? " cmp" : ""}">
        ${other ? `<div class="yr-key"><span><i class="a"></i>A · ${me.year}</span><span><i class="b"></i>B · ${other.year}</span></div>` : ""}
        ${chartBox(w, "sex", "Sex of case head", "cSex")}
        ${chartBox(w, "age", "Age of case head", "cAge")}
        ${chartBox(w, "fam", "Family type", "cFam")}
        ${chartBox(w, "size", "Family size (people)", "cSize")}
      </div>
      ${other ? "" : `<div class="key" style="margin:2px 0 0">Dashed marks on the bars: ${ref} share</div>`}
      <div class="reveals"><h3>What this data reveals</h3>${story.map(p => `<p class="${p.cls}">${p.html}</p>`).join("")}</div>
    </div>`;
  }

  function page2Html(w, me, other) {
    const i = me.i;
    const rows = CODES.map(c => ({ c, v: value(c, i) })).sort((a, b) => b.v - a.v);
    const max = Math.max(...rows.map(r => r.v));
    // always later year vs earlier year, whichever slider holds which
    const chg = c => {
      if (!other || other.year === me.year) return "";
      const [e, l, ye, yl] = me.year > other.year ? [other.i, i, other.year, me.year] : [i, other.i, me.year, other.year];
      return `<span class="chg">${pctTxt((value(c, l) / value(c, e) - 1) * 100)} ${ye}→${yl}</span>`;
    };
    const scaleColor = v => RAMP[binOf(v, st.measure)];
    const li = r => `<div class="li ${r.c === st.area ? "sel" : ""} ${r.c === st.hover ? "hl" : ""}" data-code="${r.c}">
        <span>${NAMES[r.c]}${chg(r.c)}</span><span class="v">${fmtVal(r.v)}</span>
        <span class="bar" style="width:${Math.max(2, r.v / max * 100)}%;background:${scaleColor(r.v)}"></span></div>`;
    const roo = value("ROO", i), on = value("ON", i);
    return `<div class="list-title">${me.year} caseloads by area <span class="win-tag">${w === "A" ? (st.cmpOn ? "Main year" : "Selected year") : "Comparison year"}</span></div>
      <div class="list-sub">${PROG_NAME[st.prog]} · ${yearTag(me.year).toLowerCase()} · ${st.measure === "count" ? "total cases" : "cases per 1,000 residents"} · hover a row to find it on the map, click to select</div>
      <div class="list">
        ${rows.map(li).join("")}
        <div class="li roo ${st.area === "ROO" ? "sel" : ""} ${st.hover === "ROO" ? "hl" : ""}" data-code="ROO"><span>Rest of Ontario (outside the CMAs)${chg("ROO")}</span><span class="v">${fmtVal(roo)}</span>
          <span class="bar" style="width:${Math.max(2, roo / max * 100)}%;background:${GREY}"></span></div>
        <div class="li total"><span>Ontario total${chg("ON")}</span><span class="v">${fmtVal(on)}</span><span class="bar"></span></div>
      </div>`;
  }

  // ---------- small charts ----------
  function drawCharts(w, me, other) {
    const i = me.i, a = st.area;
    const ref = other ? other.i : 0, refY = other ? other.year : 2003;
    const SEX = [["Female", "female"], ["Male", "male"]];
    const SEXCOL = ["#f9b8d4", "#c4c8cc"];
    const AGE = [["Under 25", "age24"], ["25–54", "age2554"], ["55+", "age55"]];
    const famShare = f => api.field(a, f, i) / api.cases(a, i);
    const FAM = [["Single", "fts"], ["Sole parent", "ftsp"], ["Couple", "ftc"]].sort((x, y) => famShare(y[1]) - famShare(x[1]));
    const SIZE = [["1 person", "fs1"], ["2 people", "fs2"], ["3 or more", "fs3"]];
    document.querySelectorAll(`#${w}-cSex`).forEach(el => el.closest(".panel").querySelectorAll(".mini-seg").forEach(sg =>
      sg.querySelectorAll("button").forEach(b => b.onclick = () => setChartView(sg.dataset.k, b.dataset.sv))));
    if (views.tot === "trend") totTrend(w, me, other);
    if (views.sex === "trend") sexTrend(w, me, other);
    else if (other) gpie2(`${w}-cSex`, SEX, SEXCOL, a, i, other.i, me.year, other.year);
    else gpie(`${w}-cSex`, SEX, SEXCOL, a, i, ref, refY);
    [["age", "cAge", AGE], ["fam", "cFam", FAM], ["size", "cSize", SIZE]].forEach(([k, id, cats]) => {
      if (views[k] === "trend") shareTrend(`${w}-${id}`, TREND[k], me, other);
      else if (other) hbars2(`${w}-${id}`, cats, a, i, other.i, me.year, other.year);
      else hbars(`${w}-${id}`, cats, a, i, ref, refY);
    });
  }

  // Each chart has a "This year | Trend" switch; the choice is shared by both windows
  const views = { tot: "year", sex: "year", age: "year", fam: "year", size: "year" };
  const setChartView = (k, v) => { views[k] = v; refreshAll(); };
  const TCOL = ["#1fab9c", "#d9822b", "#9d7fe8"];   // validated (dark surface) for 3-line trends
  const TREND = {
    age: [["Under 25", "age24"], ["25–54", "age2554"], ["55+", "age55"]],
    fam: [["Single", "fts"], ["Sole parent", "ftsp"], ["Couple", "ftc"]],
    size: [["1 person", "fs1"], ["2 people", "fs2"], ["3 or more", "fs3"]],
  };
  const totBox = w => `<div class="chart tot-box"><h5>${PROG_NAME[st.prog]} ${st.measure === "count" ? "cases" : "cases per 1,000 residents"}, 2003–2026</h5><svg id="${w}-cTot"></svg><div class="key"><span><i class="ev"></i>Recession and COVID-19</span></div></div>`;
  function totSeg(w) {
    return `<span class="mini-seg tot-seg" data-k="tot" title="Total caseload over time"><button data-sv="year" aria-pressed="${views.tot === "year"}">This year</button><button data-sv="trend" aria-pressed="${views.tot === "trend"}">Trend</button></span>`;
  }
  // Total caseload (or rate) of the selected area over time; event zones shaded, year(s) marked
  function totTrend(w, me, other) {
    const el = document.getElementById(`${w}-cTot`); if (!el) return;
    const a = st.area, W = el.clientWidth, h = 120; el.style.height = h + "px";
    const m = { l: 34, r: 8, t: 8, b: 16 }, g = d3.select(el);
    const ser = YEARS.map(y => value(a, YQ[y]));
    const x = d3.scaleLinear([YEARS[0], YEARS[NY - 1]], [m.l, W - m.r]);
    const y = d3.scaleLinear([0, d3.max(ser) * 1.1], [h - m.b, m.t]).nice();
    S.EVENTS.forEach(e => g.append("rect").attr("class", "keep").attr("x", x(e.start - 0.5)).attr("width", x(e.end + 0.5) - x(e.start - 0.5))
      .attr("y", m.t).attr("height", h - m.b - m.t).attr("fill", "rgba(229,72,72,.16)"));
    g.append("g").attr("class", "grid").selectAll("line").data(y.ticks(3)).join("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
    g.append("g").selectAll("text").data(y.ticks(3)).join("text").attr("x", m.l - 4).attr("y", d => y(d) + 3).attr("text-anchor", "end").text(st.measure === "count" ? d3.format("~s") : d3.format("~g"));
    [2003, 2010, 2020].forEach(yy => g.append("text").attr("x", x(yy)).attr("y", h - 3).attr("text-anchor", "middle").text(yy));
    g.append("path").attr("d", d3.line().x((_, k) => x(YEARS[k])).y(v => y(v))(ser)).attr("fill", "none").attr("stroke", "#e4e7ea").attr("stroke-width", 2);
    const mark = (yr, col) => {
      const k = YEARS.indexOf(yr);
      g.append("line").attr("x1", x(yr)).attr("x2", x(yr)).attr("y1", m.t).attr("y2", h - m.b).attr("stroke", col).attr("stroke-dasharray", "2,2");
      g.append("circle").attr("cx", x(yr)).attr("cy", y(ser[k])).attr("r", 4).attr("fill", col).attr("stroke", "#121417").attr("stroke-width", 2);
    };
    if (other && other.year !== me.year) mark(other.year, "var(--cmp-light)");
    mark(me.year, other ? "#519ced" : "#f2f2f2");
    const hl = g.append("line").attr("y1", m.t).attr("y2", h - m.b).attr("stroke", "#aaa").attr("opacity", 0);
    g.append("rect").attr("x", m.l).attr("y", 0).attr("width", W - m.l - m.r).attr("height", h).attr("fill", "transparent")
      .on("mousemove", e => {
        const yy = Math.round(x.invert(d3.pointer(e)[0])), k = YEARS.indexOf(Math.max(YEARS[0], Math.min(YEARS[NY - 1], yy)));
        hl.attr("x1", x(YEARS[k])).attr("x2", x(YEARS[k])).attr("opacity", 1);
        const ev = S.eventFor(YEARS[k]);
        showTip(`<b>${YEARS[k]}</b> · ${NAMES[a]}<br>${Math.round(api.cases(a, YQ[YEARS[k]])).toLocaleString("en-CA")} cases · ${api.rate(a, YQ[YEARS[k]]).toFixed(1)} per 1,000${ev ? `<br><i>${ev.label}</i>` : ""}`, e.clientX, e.clientY);
      })
      .on("mouseleave", () => { hl.attr("opacity", 0); hideTip(); });
  }
  function chartBox(w, k, title, id) {
    const tog = `<span class="mini-seg" data-k="${k}"><button data-sv="year" aria-pressed="${views[k] === "year"}">This year</button><button data-sv="trend" aria-pressed="${views[k] === "trend"}">Trend</button></span>`;
    let key = "";
    if (views[k] === "trend") key = k === "sex"
      ? `<div class="key"><span><i style="background:var(--series-f)"></i>Female</span><span><i style="background:var(--series-m)"></i>Male</span></div>`
      : `<div class="key">${TREND[k].map(([lab], j) => `<span><i style="background:${TCOL[j]}"></i>${lab}</span>`).join("")}</div>`;
    return `<div class="chart"><h5 class="sex-h">${title}${tog}</h5>${key}<svg id="${w}-${id}"></svg></div>`;
  }
  // Share of cases over time for one breakdown (age, family type or size), year(s) marked
  function shareTrend(id, cats, me, other) {
    const a = st.area, el = document.getElementById(id); const W = el.clientWidth, h = 108; el.style.height = h + "px";
    const m = { l: 30, r: 6, t: 6, b: 16 }, g = d3.select(el);
    const ser = cats.map(([, f]) => YEARS.map(y => api.field(a, f, YQ[y]) / api.cases(a, YQ[y])));
    const x = d3.scaleLinear([YEARS[0], YEARS[NY - 1]], [m.l, W - m.r]);
    const y = d3.scaleLinear([0, d3.max(ser.flat()) * 1.08], [h - m.b, m.t]).nice();
    g.append("g").attr("class", "grid").selectAll("line").data(y.ticks(3)).join("line").attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
    g.append("g").selectAll("text").data(y.ticks(3)).join("text").attr("x", m.l - 4).attr("y", d => y(d) + 3).attr("text-anchor", "end").text(d3.format(".0%"));
    [2003, 2010, 2020].forEach(yy => g.append("text").attr("x", x(yy)).attr("y", h - 3).attr("text-anchor", "middle").text(yy));
    const line = d3.line().x((_, k) => x(YEARS[k])).y(v => y(v));
    ser.forEach((sr, j) => g.append("path").attr("d", line(sr)).attr("fill", "none").attr("stroke", TCOL[j]).attr("stroke-width", 2));
    if (other && other.year !== me.year)
      g.append("line").attr("x1", x(other.year)).attr("x2", x(other.year)).attr("y1", m.t).attr("y2", h - m.b).attr("stroke", "var(--cmp-light)").attr("stroke-dasharray", "2,2");
    g.append("line").attr("x1", x(me.year)).attr("x2", x(me.year)).attr("y1", m.t).attr("y2", h - m.b).attr("stroke", other ? "#519ced" : "#f2f2f2").attr("stroke-width", other ? 1.5 : 1).attr("stroke-dasharray", "2,2");
    const k0 = YEARS.indexOf(me.year);
    ser.forEach((sr, j) => g.append("circle").attr("cx", x(me.year)).attr("cy", y(sr[k0])).attr("r", 4).attr("fill", TCOL[j]).attr("stroke", "#121417").attr("stroke-width", 2));
    const hl = g.append("line").attr("y1", m.t).attr("y2", h - m.b).attr("stroke", "#aaa").attr("opacity", 0);
    g.append("rect").attr("x", m.l).attr("y", 0).attr("width", W - m.l - m.r).attr("height", h).attr("fill", "transparent")
      .on("mousemove", e => {
        const yy = Math.round(x.invert(d3.pointer(e)[0])), k = YEARS.indexOf(Math.max(YEARS[0], Math.min(YEARS[NY - 1], yy)));
        hl.attr("x1", x(YEARS[k])).attr("x2", x(YEARS[k])).attr("opacity", 1);
        showTip(`<b>${YEARS[k]}</b> · ${NAMES[a]}<br>` + cats.map(([lab], j) => `${lab}: ${Math.round(ser[j][k] * 100)}%`).join("<br>"), e.clientX, e.clientY);
      })
      .on("mouseleave", () => { hl.attr("opacity", 0); hideTip(); });
  }
  // Original chart: female and male case heads over time, with the year(s) marked
  function sexTrend(w, me, other) {
    const i = me.i, a = st.area;
      const el = document.getElementById(`${w}-cSex`); const W = el.clientWidth, h = 108;
      const m = { l: 30, r: 6, t: 6, b: 16 };
      const g = d3.select(el);
      const male = YEARS.map(y => P()[a].male[YQ[y]]), female = YEARS.map(y => P()[a].female[YQ[y]]);
      const x = d3.scaleLinear([YEARS[0], YEARS[NY - 1]], [m.l, W - m.r]);
      const y = d3.scaleLinear([0, d3.max([...male, ...female]) * 1.08], [h - m.b, m.t]).nice();
      g.append("g").attr("class", "grid").selectAll("line").data(y.ticks(3)).join("line")
        .attr("x1", m.l).attr("x2", W - m.r).attr("y1", y).attr("y2", y);
      g.append("g").selectAll("text").data(y.ticks(3)).join("text").attr("x", m.l - 4).attr("y", d => y(d) + 3)
        .attr("text-anchor", "end").text(d3.format("~s"));
      [2003, 2010, 2020].forEach(yy => g.append("text").attr("x", x(yy)).attr("y", h - 3).attr("text-anchor", "middle").text(yy));
      const line = s => d3.line().x((_, k) => x(YEARS[k])).y(v => y(v))(s);
      g.append("path").attr("d", line(female)).attr("fill", "none").attr("stroke", "var(--series-f)").attr("stroke-width", 2);
      g.append("path").attr("d", line(male)).attr("fill", "none").attr("stroke", "var(--series-m)").attr("stroke-width", 2);
      if (other && other.year !== me.year)
        g.append("line").attr("x1", x(other.year)).attr("x2", x(other.year)).attr("y1", m.t).attr("y2", h - m.b).attr("stroke", "var(--cmp-light)").attr("stroke-dasharray", "2,2");
      g.append("line").attr("x1", x(me.year)).attr("x2", x(me.year)).attr("y1", m.t).attr("y2", h - m.b).attr("stroke", other ? "#519ced" : "#f2f2f2").attr("stroke-width", other ? 1.5 : 1).attr("stroke-dasharray", "2,2");
      const k0 = YEARS.indexOf(me.year);
      [[female, "var(--series-f)"], [male, "var(--series-m)"]].forEach(([s, col]) =>
        g.append("circle").attr("cx", x(me.year)).attr("cy", y(s[k0])).attr("r", 4).attr("fill", col).attr("stroke", "#121417").attr("stroke-width", 2));
      const hl = g.append("line").attr("y1", m.t).attr("y2", h - m.b).attr("stroke", "#aaa").attr("opacity", 0);
      g.append("rect").attr("x", m.l).attr("y", 0).attr("width", W - m.l - m.r).attr("height", h).attr("fill", "transparent")
        .on("mousemove", e => {
          const yy = Math.round(x.invert(d3.pointer(e)[0])), k = YEARS.indexOf(Math.max(YEARS[0], Math.min(YEARS[NY - 1], yy)));
          hl.attr("x1", x(YEARS[k])).attr("x2", x(YEARS[k])).attr("opacity", 1);
          showTip(`<b>${YEARS[k]}</b> · ${NAMES[a]}<br>Female: ${Math.round(female[k]).toLocaleString("en-CA")}<br>Male: ${Math.round(male[k]).toLocaleString("en-CA")}`, e.clientX, e.clientY);
        })
        .on("mouseleave", () => { hl.attr("opacity", 0); hideTip(); });
  }

  // Sex of case head as a pie (shares of female + male case heads)
  function gpie(id, cats, cols, a, i, ref, refY) {
    const el = document.getElementById(id); const w = el.clientWidth, h = 92; el.style.height = h + "px";
    const g = d3.select(el);
    const sum = j => cats.reduce((t, [, f]) => t + api.field(a, f, j), 0);
    const total = sum(i), total0 = sum(ref);
    const vals = cats.map(([lab, f], k) => ({ lab, k, v: api.field(a, f, i), s: api.field(a, f, i) / total, s0: api.field(a, f, ref) / total0 }));
    const r = 40, cx = r + 4, cy = h / 2;
    const arcs = d3.pie().sort(null).value(d => d.v)(vals);
    const tip = (e, d) => showTip(`<b>${d.lab}</b> · ${NAMES[a]}<br>${Math.round(d.v).toLocaleString("en-CA")} case heads (${(d.s * 100).toFixed(1)}%)<br><span class="muted">${refY}: ${(d.s0 * 100).toFixed(1)}%</span>`, e.clientX, e.clientY);
    g.append("g").attr("transform", `translate(${cx},${cy})`).selectAll("path").data(arcs).join("path")
      .attr("d", d3.arc().innerRadius(0).outerRadius(r)).attr("fill", d => cols[d.data.k]).attr("stroke", "#121417").attr("stroke-width", 2)
      .on("mousemove", (e, d) => tip(e, d.data)).on("mouseleave", hideTip);
    const key = g.append("g").attr("transform", `translate(${cx + r + 14},${cy - 18})`);
    vals.forEach((d, k) => {
      const row = key.append("g").attr("transform", `translate(0,${k * 28})`).on("mousemove", e => tip(e, d)).on("mouseleave", hideTip);
      row.append("rect").attr("width", 9).attr("height", 9).attr("y", -1).attr("rx", 2).attr("fill", cols[k]);
      row.append("text").attr("x", 13).attr("y", 7).text(d.lab);
      row.append("text").attr("class", "val").attr("x", 13).attr("y", 19).text(`${Math.round(d.s * 100)}%`);
    });
  }
  function gpie2(id, cats, cols, a, iA_, iB_, yA_, yB_) {
    const el = document.getElementById(id); const w = el.clientWidth, h = 92; el.style.height = h + "px";
    const g = d3.select(el);
    const share = (f, j) => api.field(a, f, j) / cats.reduce((t, [, ff]) => t + api.field(a, ff, j), 0);
    const vals = cats.map(([lab, f], k) => ({ lab, k, a: share(f, iA_), b: share(f, iB_) }));
    const r = 30, cy = r + 4;
    const tip = (e, d) => showTip(`<b>${d.lab}</b> · ${NAMES[a]}<br>${yA_} (A): ${(d.a * 100).toFixed(1)}%<br>${yB_} (B): ${(d.b * 100).toFixed(1)}%`, e.clientX, e.clientY);
    [["a", yA_, "A"], ["b", yB_, "B"]].forEach(([key, yr, tag], n) => {
      const cx = r + 4 + n * (2 * r + 16);
      g.append("g").attr("transform", `translate(${cx},${cy})`).selectAll("path").data(d3.pie().sort(null).value(d => d[key])(vals)).join("path")
        .attr("d", d3.arc().innerRadius(0).outerRadius(r)).attr("fill", d => cols[d.data.k]).attr("stroke", key === "a" ? "#519ced" : "#a898f2").attr("stroke-width", 1.5)
        .on("mousemove", (e, d) => tip(e, d.data)).on("mouseleave", hideTip);
      g.append("text").attr("x", cx).attr("y", cy + r + 14).attr("text-anchor", "middle").attr("class", `pie-yr ${key}`).text(`${tag} · ${yr}`);
    });
    const kx = 2 * (2 * r + 16) + 4;
    const key = g.append("g").attr("transform", `translate(${kx},${cy - 14})`);
    key.append("text").attr("x", 13).attr("y", -6).attr("class", "kh").text("A / B");
    vals.forEach((d, k) => {
      const row = key.append("g").attr("transform", `translate(0,${k * 22 + 6})`).on("mousemove", e => tip(e, d)).on("mouseleave", hideTip);
      row.append("rect").attr("width", 9).attr("height", 9).attr("y", -6).attr("rx", 2).attr("fill", cols[k]);
      const t = row.append("text").attr("x", 13).attr("y", 2).text(`${d.lab}  `);
      t.append("tspan").attr("class", "val").text(`${Math.round(d.a * 100)}%`);
      t.append("tspan").text(" / ");
      t.append("tspan").attr("class", "val bval").text(`${Math.round(d.b * 100)}%`);
    });
  }

  // Horizontal bars: one row per category, label on the left, share at the bar's end.
  // A dashed tick marks the reference year's share.
  function hbars(id, cats, a, i, ref, refY) {
    const el = document.getElementById(id); const w = el.clientWidth;
    const rowH = 22, h = cats.length * rowH + 4; el.style.height = h + "px";
    const g = d3.select(el), lw = 74, pw = 34;
    const total = api.cases(a, i);
    const vals = cats.map(([lab, f]) => ({ lab, n: api.field(a, f, i), v: api.field(a, f, i) / total, v0: api.field(a, f, ref) / api.cases(a, ref) }));
    const x = d3.scaleLinear([0, Math.max(...vals.flatMap(d => [d.v, d.v0])) * 1.02], [lw, w - pw]);
    vals.forEach((d, k) => {
      const y0 = 2 + k * rowH, bh = 14, yy = y0 + (rowH - bh) / 2 - 1;
      g.append("text").attr("x", lw - 6).attr("y", yy + bh - 3).attr("text-anchor", "end").text(d.lab);
      g.append("rect").attr("x", lw).attr("y", yy).attr("width", Math.max(1, x(d.v) - lw)).attr("height", bh).attr("rx", 3).attr("fill", "var(--bar-fill)");
      g.append("line").attr("x1", x(d.v0)).attr("x2", x(d.v0)).attr("y1", yy - 2).attr("y2", yy + bh + 2).attr("stroke", "#f2f2f2").attr("stroke-width", 1.5).attr("stroke-dasharray", "3,2");
      g.append("text").attr("class", "val").attr("x", Math.max(x(d.v), x(d.v0)) + 5).attr("y", yy + bh - 3).text(Math.round(d.v * 100) + "%");
      g.append("rect").attr("fill", "transparent").attr("x", 0).attr("width", w).attr("y", y0).attr("height", rowH)
        .on("mousemove", e => showTip(`<b>${d.lab}</b> · ${NAMES[a]}<br>${Math.round(d.n).toLocaleString("en-CA")} cases (${(d.v * 100).toFixed(1)}%)<br><span class="muted">${refY}: ${(d.v0 * 100).toFixed(1)}% (dashed mark)</span>`, e.clientX, e.clientY))
        .on("mouseleave", hideTip);
    });
  }
  function hbars2(id, cats, a, iA_, iB_, yA_, yB_) {
    const el = document.getElementById(id); const w = el.clientWidth;
    const rowH = 30, h = cats.length * rowH + 2; el.style.height = h + "px";
    const g = d3.select(el), lw = 74, pw = 34;
    const share = (f, j) => api.field(a, f, j) / api.cases(a, j);
    const vals = cats.map(([lab, f]) => ({ lab, a: share(f, iA_), b: share(f, iB_), na: api.field(a, f, iA_), nb: api.field(a, f, iB_) }));
    const x = d3.scaleLinear([0, Math.max(...vals.flatMap(d => [d.a, d.b])) * 1.02], [lw, w - pw]);
    vals.forEach((d, k) => {
      const y0 = 2 + k * rowH, bh = 11;
      g.append("text").attr("x", lw - 6).attr("y", y0 + bh + 4).attr("text-anchor", "end").text(d.lab);
      [["a", "var(--bar-fill)", 0], ["b", "var(--cmp-light)", bh + 2]].forEach(([key, col, dy]) => {
        g.append("rect").attr("x", lw).attr("y", y0 + dy).attr("width", Math.max(1, x(d[key]) - lw)).attr("height", bh).attr("rx", 2).attr("fill", col);
        g.append("text").attr("class", "val" + (key === "b" ? " bval" : "")).attr("x", x(d[key]) + 5).attr("y", y0 + dy + bh - 2).text(Math.round(d[key] * 100) + "%");
      });
      g.append("rect").attr("fill", "transparent").attr("x", 0).attr("width", w).attr("y", y0).attr("height", rowH)
        .on("mousemove", e => showTip(`<b>${d.lab}</b> · ${NAMES[a]}<br>${yA_} (A): ${Math.round(d.na).toLocaleString("en-CA")} cases (${(d.a * 100).toFixed(1)}%)<br>${yB_} (B): ${Math.round(d.nb).toLocaleString("en-CA")} cases (${(d.b * 100).toFixed(1)}%)`, e.clientX, e.clientY))
        .on("mouseleave", hideTip);
    });
  }

  // Age of case head as a pie: three ordered age groups, light to dark blue,
  // with a 2px gap between slices and a small key that names each slice.
  const PIE_COL = ["#a3cdfa", "#519ced", "#1c5cb0"];
  const PIE_COL_B = ["#d9d1fb", "#a898f2", "#5b46c9"];   // year B pie: purple, light to dark
  function pie(id, cats, a, i, ref, refY) {
    const el = document.getElementById(id); const w = el.clientWidth, h = 108;
    const g = d3.select(el);
    const total = api.cases(a, i);
    const vals = cats.map(([lab, f], k) => ({ lab, k, v: api.field(a, f, i), v0: api.field(a, f, ref) / api.cases(a, ref) }));
    const r = Math.max(26, Math.min(44, (w - 66) / 2)), cx = r + 4, cy = h / 2;
    const arcs = d3.pie().sort(null).value(d => d.v)(vals);
    const arc = d3.arc().innerRadius(0).outerRadius(r);
    const pg = g.append("g").attr("transform", `translate(${cx},${cy})`);
    const tip = (e, d) => showTip(`<b>${d.lab}</b> · ${NAMES[a]}<br>${Math.round(d.v).toLocaleString("en-CA")} cases (${(d.v / total * 100).toFixed(1)}%)<br><span class="muted">${refY}: ${(d.v0 * 100).toFixed(1)}%</span>`, e.clientX, e.clientY);
    pg.selectAll("path").data(arcs).join("path").attr("d", arc).attr("fill", d => PIE_COL[d.data.k])
      .attr("stroke", "#121417").attr("stroke-width", 2).style("cursor", "default")
      .on("mousemove", (e, d) => tip(e, d.data)).on("mouseleave", hideTip);
    const kx = cx + r + 8, kw = w - kx;
    const key = g.append("g").attr("transform", `translate(${kx},${cy - 30})`);
    vals.forEach((d, k) => {
      const row = key.append("g").attr("transform", `translate(0,${k * 24})`).on("mousemove", e => tip(e, d)).on("mouseleave", hideTip);
      row.append("rect").attr("width", kw).attr("height", 20).attr("y", -6).attr("fill", "transparent");
      row.append("rect").attr("width", 9).attr("height", 9).attr("y", -1).attr("rx", 2).attr("fill", PIE_COL[k]);
      row.append("text").attr("x", 13).attr("y", 7).text(d.lab);
      row.append("text").attr("class", "val").attr("x", 13).attr("y", 18).text(`${Math.round(d.v / total * 100)}%`);
    });
  }

  // ======================================================================
  // Second window while comparing: A vs B summary, like a scorecard
  // ======================================================================
  let cmpAll = false;
  function cmpHtml() {
    const qn = y => nQ(y) < 4 ? yearTag(y) : "Average of 4 quarters";
    const sub = i => cnt ? `cases · ${api.rate(st.area, i).toFixed(1)} per 1,000 residents`
      : `per 1,000 residents · ${Math.round(api.cases(st.area, i)).toLocaleString("en-CA")} cases`;
    const a = st.area, cnt = st.measure === "count";
    const fv = v => cnt ? Math.round(v).toLocaleString("en-CA") : v.toFixed(1);
    const sv = v => (v > 0 ? "+" : v < 0 ? "−" : "±") + fv(Math.abs(v));
    const vA = value(a, iA()), vB = value(a, iB());
    // Change always runs forward in time: the later year minus the earlier one, whichever slider holds it
    const [ie, il, ye, yl] = span(), vE = value(a, ie), vL = value(a, il), d = vL - vE;
    const unit = cnt ? "cases" : "per 1,000 residents";
    const rows = CODES.map(c => ({ c, d: value(c, il) - value(c, ie) })).sort((p, q) => Math.abs(q.d) - Math.abs(p.d));
    const shown = cmpAll ? rows : rows.slice(0, 5);
    const maxAbs = Math.max(...rows.map(r => Math.abs(r.d))) || 1;
    const bar = r => {
      const wd = Math.abs(r.d) / maxAbs * 50;
      return `<span class="dv-bar" style="left:${r.d < 0 ? 50 - wd : 50}%;width:${Math.max(wd, 0.6)}%;background:${r.d < 0 ? "rgba(239,79,79,.4)" : "rgba(63,192,107,.4)"};box-shadow:inset 0 0 0 1.5px ${r.d < 0 ? "#ef4f4f" : "#3fc06b"}"></span>`;
    };
    return `<div class="cmp-block">
      <div class="cmp-sub">${NAMES[a]} · ${cnt ? "total cases" : "cases per 1,000 residents"}${totSeg("A")}</div>
      <div class="qnote">${qn(yA())}${yB() !== yA() && qn(yB()) !== qn(yA()) ? ` (${yA()}) · ${qn(yB())} (${yB()})` : ""}</div>
      <div class="tiles">
        <div class="tile"><div class="tl">A · ${yA()}</div><div class="tv">${fv(vA)}</div><div class="tn">${sub(iA())}</div></div>
        <div class="tile b"><div class="tl">B · ${yB()}</div><div class="tv">${fv(vB)}</div><div class="tn">${sub(iB())}</div></div>
      </div>
      <div class="tile wide"><div class="tl">${yl} minus ${ye}</div>
        <div class="tv big ${d > 0 ? "up" : d < 0 ? "down" : ""}">${sv(d)}</div>
        <div class="tn">${vE ? pctTxt((vL / vE - 1) * 100) + ` relative to ${ye}` : ""} · ${unit}</div></div>
      ${views.tot === "trend" ? `<div style="margin-top:10px">${totBox("A")}</div>` : ""}
      <div class="sec-title" style="margin-top:14px">Largest regional changes</div>
      <div class="dv-head"><span>Decrease</span><span>Increase</span></div>
      <div class="dv-list">${shown.map(r => `<div class="dv-row ${r.c === st.area ? "sel" : ""} ${r.c === st.hover ? "hl" : ""}" data-code="${r.c}">
          <div class="dv-top"><span>${NAMES[r.c]}</span><b>${sv(r.d)}</b></div>
          <div class="dv-track"><span class="dv-mid"></span>${bar(r)}</div></div>`).join("")}</div>
      <div class="dv-foot">By absolute change, ${ye} to ${yl}. <button class="linkish" id="dvMore">${cmpAll ? "Show top 5" : "Show all 15"}</button></div>
    </div>`;
  }
  function bindCmp(body) {
    $("#dvMore").onclick = () => { cmpAll = !cmpAll; renderWindow("A"); };
    body.querySelectorAll(".dv-row").forEach(el => {
      el.onmouseenter = () => setHover(el.dataset.code, "list");
      el.onmouseleave = () => setHover(null, "list");
      el.onclick = () => selectArea(el.dataset.code === st.area ? "ON" : el.dataset.code, "list");
    });
  }

  // Coloured chart fills (pie slices, bars) are see-through with a solid
  // outline in their own colour. Text, numbers, axes and lines stay solid.
  function seeThrough(root) {
    root.querySelectorAll(".chart svg path, .chart svg rect").forEach(el => {
      if (el.getAttribute("fill") === "transparent" || el.classList.contains("keep")) return;
      const f = getComputedStyle(el).fill;
      if (!f || f === "none" || f === "rgba(0, 0, 0, 0)") return;
      el.style.fillOpacity = ".4"; el.style.stroke = f; el.style.strokeWidth = "1.5"; el.style.strokeOpacity = "1";
    });
  }

  function bars(id, cats, a, i, ref, refY) {
    const el = document.getElementById(id); const w = el.clientWidth, h = 108;
    const m = { l: 4, r: 4, t: 14, b: 16 };
    const g = d3.select(el);
    const total = api.cases(a, i);
    const vals = cats.map(([lab, f]) => ({ lab, v: api.field(a, f, i), v0: api.field(a, f, ref) / api.cases(a, ref) }));
    const x = d3.scaleBand(vals.map(d => d.lab), [m.l, w - m.r]).padding(0.28);
    const y = d3.scaleLinear([0, 1], [h - m.b, m.t]);
    g.append("line").attr("x1", m.l).attr("x2", w - m.r).attr("y1", h - m.b).attr("y2", h - m.b).attr("stroke", "#575d63");
    g.selectAll("path.b").data(vals).join("path").attr("class", "b").attr("fill", "var(--bar-fill)")
      .attr("d", d => {
        const x0 = x(d.lab), bw = x.bandwidth(), y0 = h - m.b, y1 = y(d.v / total), rr = Math.min(4, y0 - y1);
        return `M${x0},${y0}V${y1 + rr}Q${x0},${y1} ${x0 + rr},${y1}H${x0 + bw - rr}Q${x0 + bw},${y1} ${x0 + bw},${y1 + rr}V${y0}Z`;
      });
    g.selectAll("line.t").data(vals).join("line").attr("class", "t")
      .attr("x1", d => x(d.lab) - 3).attr("x2", d => x(d.lab) + x.bandwidth() + 3)
      .attr("y1", d => y(d.v0)).attr("y2", d => y(d.v0)).attr("stroke", "#f2f2f2").attr("stroke-width", 1.5).attr("stroke-dasharray", "3,2");
    g.selectAll("text.val").data(vals).join("text").attr("class", "val").attr("text-anchor", "middle")
      .attr("x", d => x(d.lab) + x.bandwidth() / 2).attr("y", d => Math.min(y(d.v / total), y(d.v0)) - 3)
      .text(d => Math.round(d.v / total * 100) + "%");
    g.selectAll("text.lab").data(vals).join("text").attr("text-anchor", "middle")
      .attr("x", d => x(d.lab) + x.bandwidth() / 2).attr("y", h - 4).text(d => d.lab);
    g.selectAll("rect.hit").data(vals).join("rect").attr("fill", "transparent")
      .attr("x", d => x(d.lab) - 4).attr("width", x.bandwidth() + 8).attr("y", 0).attr("height", h)
      .on("mousemove", (e, d) => showTip(`<b>${d.lab}</b> · ${NAMES[a]}<br>${Math.round(d.v).toLocaleString("en-CA")} cases (${(d.v / total * 100).toFixed(1)}%)<br><span class="muted">${refY}: ${(d.v0 * 100).toFixed(1)}% (dashed line)</span>`, e.clientX, e.clientY))
      .on("mouseleave", hideTip);
  }

  // ======================================================================
  // Component G: legend
  // ======================================================================
  function renderLegend() {
    const key = scaleKey(), f = BINS[key].fmt, ramp = changeMode() ? DIV : RAMP;
    // net change: ticks at −biggest ... −smallest, 0, +smallest ... +biggest
    const b = changeMode() ? [...BINS[key].breaks].reverse().map(v => -v).concat([0], BINS[key].breaks) : BINS[key].breaks;
    const labels = ramp.map((_, k) => k === 0 ? `< ${f(b[0])}` : k === ramp.length - 1 ? `${f(b[k - 1])} or more` : `${f(b[k - 1])}–${f(b[k])}`);
    const [, , ye, yl] = span();
    const title = changeMode()
      ? `Net change in ${st.measure === "count" ? "total cases" : "cases per 1,000"}, ${ye}→${yl}`
      : st.measure === "count" ? "Total cases" : "Cases per 1,000 residents";
    const yr = sideBySide() ? `${yA()} and ${yB()}` : st.cmpOn && st.mapShows === "B" ? yB() : (isIntro() ? null : yA());
    const n = ramp.length, w = changeMode() ? 32 : 36;   // swatch + 2px gap
    const tf = v => key === "count" ? (v >= 1000 ? v / 1000 + "k" : String(v))
      : key === "changeCount" ? (v === 0 ? "0" : signed(v, a => a >= 1000 ? a / 1000 + "k" : String(a))) : v === 0 ? "0" : f(v);
    const partial = changeMode() && (yA() === 2026 || yB() === 2026);
    $("#legend").innerHTML = `<h4>${title}${yr && !changeMode() && !sideBySide() ? " · " + yr : ""}</h4>
      <div class="bar${changeMode() ? " net" : ""}">${ramp.map(c => `<span style="background:${c}"></span>`).join("")}</div>
      <div class="ticks-l" style="width:${n * w}px">${b.map((v, k) => `<span style="left:${(k + 1) * w - 1}px">${tf(v)}</span>`).join("")}</div>
      ${changeMode() ? `<div class="extra net-key"><span><i style="background:${NET_DOWN[2]}"></i>Net decrease${st.view === "3d" ? " · sinks" : ""}</span><span><i style="background:${NET_UP[2]}"></i>Net increase${st.view === "3d" ? " · rises" : ""}</span></div>` : ""}
      ${partial ? `<div class="partial">2026 is March only: this compares one quarter with a full-year average</div>` : ""}
      <div class="extra"><span><i style="background:${GREY}"></i>Rest of Ontario</span><span><i style="background:${HL()}"></i>Highlighted</span></div>`;
    $("#legend").title = `${PROG_NAME[st.prog]} · ${st.view === "3d" ? "prism height and colour" : "colour"}${sideBySide() ? " · same scale on both maps" : ""}`;
  }

  // ======================================================================
  // Component D: year slider + comparison year slider
  // ======================================================================
  const INTRO_W = 6;                            // % of the track used by the grey intro zone
  const posPct = t => t === 0 ? INTRO_W / 2 : INTRO_W + (t - 0.5) / NY * (100 - INTRO_W);
  const edgePct = t => INTRO_W + (t - 1) / NY * (100 - INTRO_W);
  function tFromX(track, clientX, allowIntro) {
    const r = track.getBoundingClientRect();
    const pc = (clientX - r.left) / r.width * 100;
    if (pc < INTRO_W) return allowIntro ? 0 : 1;
    return Math.max(1, Math.min(NY, Math.floor((pc - INTRO_W) / (100 - INTRO_W) * NY) + 1));
  }
  function drawEvents(track) {
    const ev = track.querySelector(".events");
    ev.style.cssText = "position:absolute;inset:0;z-index:4;pointer-events:none";
    S.EVENTS.forEach(e => {
      const a = YEARS.indexOf(e.start) + 1, b = YEARS.indexOf(e.end) + 1;
      const z = document.createElement("div");
      z.className = "event-zone"; z.title = `${e.label} (${e.start}–${e.end})`;
      z.style.left = edgePct(a) + "%"; z.style.width = (edgePct(b + 1) - edgePct(a)) + "%";
      ev.appendChild(z);
    });
  }
  function bindSlider(hit, track, onT, allowIntro) {
    let dragging = false;
    hit.addEventListener("pointerdown", e => { dragging = true; hit.setPointerCapture(e.pointerId); onT(tFromX(track, e.clientX, allowIntro)); });
    hit.addEventListener("pointermove", e => { if (dragging) onT(tFromX(track, e.clientX, allowIntro)); });
    hit.addEventListener("pointerup", () => { dragging = false; });
  }
  function initTimeline() {
    const track = $("#track"), trackB = $("#trackB");
    const iz = $("#introZone"), izB = $("#introZoneB");
    izB.style.width = INTRO_W + "%"; izB.innerHTML = "<span>Intro</span>";
    iz.style.width = INTRO_W + "%"; iz.innerHTML = "<span>Intro</span>";
    drawEvents(track); drawEvents(trackB);
    const ticks = $("#ticks");
    YEARS.forEach((y, k) => { if (y % 2 === 1) ticks.insertAdjacentHTML("beforeend", `<span style="left:${posPct(k + 1)}%">${y}</span>`); });
    YEARS.forEach((y, k) => { if (y % 2 === 1) $("#ticksB").insertAdjacentHTML("beforeend", `<span style="left:${posPct(k + 1)}%">${y}</span>`); });
    S.EVENTS.forEach(e => {
      const a = YEARS.indexOf(e.start) + 1, b = YEARS.indexOf(e.end) + 1;
      ticks.insertAdjacentHTML("beforeend", `<span class="ev" data-t="${a}" title="Jump to ${e.start}" style="left:${(edgePct(a) + edgePct(b + 1)) / 2}%">${e.label}</span>`);
    });
    ticks.querySelectorAll(".ev").forEach(el => el.onclick = () => setT(+el.dataset.t));
    bindSlider($("#slider"), track, t => { if (t !== st.t) setT(t); }, true);
    bindSlider($("#sliderB"), trackB, t => { if (t !== st.cmpT) setCmpT(t); }, true);
    $("#play").onclick = togglePlay;
    // Compare opens the two-year comparison (B starts at 2003 if it was on the intro);
    // pressed again, it returns to one map by sending B back to the intro.
    $("#cmpToggle").onclick = () => {
      if (st.playing) togglePlay();
      if (st.cmpOn) { st.cmpT = 0; return syncCompare(); }
      if (st.cmpT === 0) st.cmpT = 1;
      if (st.t === 0) st.t = st.cmpT === NY ? NY - 7 : NY;
      syncCompare();
    };
    document.addEventListener("keydown", e => {
      if (st.view === "about" || e.target.tagName === "SELECT") return;
      const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!k) return;
      e.preventDefault();
      if (e.target.id === "sliderB") setCmpT(Math.max(0, Math.min(NY, st.cmpT + k)));
      else setT(Math.max(0, Math.min(NY, st.t + k)));
    });
  }
  function renderTimeline() {
    const s = $("#slider");
    s.setAttribute("aria-valuenow", st.t);
    s.setAttribute("aria-valuetext", isIntro() ? "Introduction" : String(yA()));
    $("#badge").style.left = posPct(st.t) + "%";
    $("#badge").textContent = "";
    $("#badge").classList.toggle("intro", isIntro());
    $("#labA").innerHTML = isIntro() ? "<b>A</b> · Intro" : `<b>A</b> · ${yA()}`;
    $("#labB").innerHTML = st.cmpT ? `<b>B</b> · ${yB()}` : "<b>B</b> · Intro";
    $("#badgeB").classList.toggle("intro", !st.cmpT);
    const sb = $("#sliderB");
    sb.setAttribute("aria-valuenow", yB()); sb.setAttribute("aria-valuetext", String(yB()));
    $("#badgeB").style.left = posPct(st.cmpT) + "%";
    $("#badgeB").textContent = "";
    $("#cmpToggle").setAttribute("aria-pressed", st.cmpOn);
  }
  function togglePlay() {
    if (st.playing) { clearInterval(st.playing); st.playing = null; $("#play").innerHTML = "&#9654; Play"; return; }
    // Play shows one map stepping through the years: B goes back to the intro
    st.t = st.t >= NY || st.t === 0 ? 1 : st.t;
    st.cmpT = 0; syncCompare();
    $("#play").innerHTML = "&#10074;&#10074; Pause";
    st.playing = setInterval(() => { if (st.t >= NY) togglePlay(); else setT(st.t + 1); }, 900);
  }
  function renderMapShows() {
    const box = $("#mapShows");
    // Toggle between the two comparison maps: side by side, or one net-change map
    box.hidden = !st.cmpOn;
    if (!st.cmpOn) return;
    const [, , ye, yl] = span();
    const same = yA() === yB();
    const opts = [["side", "Side by side"], ["change", same ? "Net change" : `Net change ${ye}→${yl}`]];
    box.innerHTML = `<span class="ms-lab">Compare as</span><div class="ms-seg" role="group" aria-label="Comparison map">${opts.map(([k, l]) =>
      `<button data-ms="${k}" aria-pressed="${st.mapShows === k}"${k === "change" && same ? ' disabled title="Pick two different years"' : ""}>${l}</button>`).join("")}</div>`;
    box.querySelectorAll("[data-ms]").forEach(b => b.onclick = () => {
      st.cmpView = st.mapShows = b.dataset.ms;
      if (st.view === "flat") initFlat();
      refreshAll();
    });
  }

  // ======================================================================
  // Global setters
  // ======================================================================
  // Side-by-side mode: two maps between the windows, each with a year header
  let lastSide = null;
  function applyLayout() {
    const side = sideBySide();
    document.body.classList.toggle("side", side);
    $("#map3dB").hidden = !(side && st.view === "3d");
    $("#mapflatB").toggleAttribute("hidden", !(side && st.view === "flat"));
    $("#sideHeads").hidden = !side || st.view === "about";
    if (side) {
      $("#headA").innerHTML = `<span class="chip">Window A · <b>${yA()}</b></span>`;
      $("#headB").innerHTML = `<span class="chip">Window B · <b>${yB()}</b></span>`;
    }
    if (side !== lastSide) {
      const was = lastSide;
      lastSide = side;
      if (!side && decks.B) { decks.B.finalize(); delete decks.B; }
      if (was !== null) {                       // keep the user's framing, shifted between the solo and comparison defaults
        const f = side ? VIEWS3D.south : VIEWS3D.cmp, t = side ? VIEWS3D.cmp : VIEWS3D.south;
        set3dView({ ...viewState3d, longitude: viewState3d.longitude + t.longitude - f.longitude,
          latitude: viewState3d.latitude + t.latitude - f.latitude, zoom: viewState3d.zoom + t.zoom - f.zoom });
      }
      if (flats.A) requestAnimationFrame(initFlat);
    }
  }
  function refreshAll() {
    applyLayout();
    set3dView(viewState3d);
    renderTitle(); renderTimeline(); renderMapShows(); renderLegend(); render3d(); renderFlat(); renderPanels();
  }
  // Both sliders are always there and start on the intro. A on a year with
  // B on the intro gives one map for that year; B on a year as well opens the
  // A vs B comparison. A back on the intro returns to the introduction.
  function syncCompare() {
    const on = st.t > 0 && st.cmpT > 0;
    if (on !== st.cmpOn) setCompare(on); else refreshAll();
  }
  function setT(t) { st.t = t; if (t === 0) st.cmpT = 0; syncCompare(); }
  function setCmpT(t) { st.cmpT = t; if (t > 0 && st.t === 0) st.t = t === NY ? NY - 7 : NY; syncCompare(); }
  function setCompare(on) {
    st.cmpOn = on;
    document.body.classList.toggle("comparing", on);
    if (on && st.cmpT === st.t) st.cmpT = st.t > 7 ? st.t - 7 : NY;
    st.mapShows = on ? st.cmpView : "A";
    if (st.view === "flat") initFlat();   // the map area changed size
    refreshAll();
  }
  function setProg(p) {
    st.prog = p;
    $("#progSwitch").setAttribute("aria-checked", p === "ODSP");
    document.querySelectorAll("[data-prog]").forEach(b => b.classList.toggle("on", b.dataset.prog === p));
    if (isIntro()) st.t = NY;                     // choosing a map starts exploring
    refreshAll();
  }
  function setMeasure(m) {
    st.measure = m;
    $("#measureSwitch").setAttribute("aria-checked", m === "rate");
    document.querySelectorAll("[data-measure]").forEach(b => b.classList.toggle("on", b.dataset.measure === m));
    refreshAll();
  }
  function renderTitle() {
    // The title names both programs and marks the one on the map
    const on = p => isIntro() || st.prog === p ? "on" : "off";
    $("#title").innerHTML = `Reliefscape: <span class="tp ${on("OW")}">OW</span> &amp; <span class="tp ${on("ODSP")}">ODSP</span> Caseloads`;
    document.title = `Reliefscape: ${isIntro() ? "OW & ODSP" : PROG_NAME[st.prog]} Caseloads`;
  }
  function setView(v) {
    st.view = v;
    document.querySelectorAll(".view-btn").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === v));
    $("#about").hidden = v !== "about";
    $("#map3d").hidden = v !== "3d";
    $("#globe").hidden = v !== "3d";
    $("#mapflat").toggleAttribute("hidden", v !== "flat");
    applyLayout();
    if (v === "flat") initFlat();
    hideTip(); renderLegend();
    if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v);
  }

  // ======================================================================
  // Boot
  // ======================================================================
  function boot() {
    document.querySelectorAll(".view-btn").forEach(b => b.onclick = () => setView(b.dataset.view));
    $("#progSwitch").onclick = () => setProg(st.prog === "OW" ? "ODSP" : "OW");
    document.querySelectorAll("[data-prog]").forEach(b => b.onclick = () => setProg(b.dataset.prog));
    $("#measureSwitch").onclick = () => setMeasure(st.measure === "count" ? "rate" : "count");
    document.querySelectorAll("[data-measure]").forEach(b => b.onclick = () => setMeasure(b.dataset.measure));
    document.querySelectorAll("[data-zoom]").forEach(b => b.onclick = () => st.view === "3d" ? fly3d(b.dataset.zoom) : zoomFlat(b.dataset.zoom));

    if (PLACEHOLDER || APPROX_POP) {
      const parts = [];
      if (PLACEHOLDER) parts.push("CMAs are drawn as circles sized by land area, not their real boundaries");
      if (APPROX_POP) parts.push("rates use approximate populations");
      const msg = `<b>Preview data:</b> caseloads and CMA boundaries are real, but ${parts.join(" and ")}. Run <code>tools/build_data.py --map-dir</code> with the outputs of 02_build_map_data.Rmd to use the Statistics Canada population estimates.`;
      const shortMsg = `<b>Preview data:</b> ${PLACEHOLDER ? "CMA shapes and " : ""}populations for the rate view are approximate. <u>Details</u>`;
      $("#dataNoteText").innerHTML = shortMsg; $("#dataNote").hidden = false;
      $("#dataNoteText").onclick = () => { $("#dataNoteText").innerHTML = msg; };
      $("#dataNoteClose").onclick = e => { e.stopPropagation(); $("#dataNote").hidden = true; };
      $("#aboutDataStatus").innerHTML = msg; $("#aboutDataStatus").hidden = false;
    }

    document.querySelectorAll("[data-prog]").forEach(b => b.classList.toggle("on", b.dataset.prog === st.prog));
    document.querySelectorAll("[data-measure]").forEach(b => b.classList.toggle("on", b.dataset.measure === st.measure));
    initTimeline();
    init3d(); initGlobe();
    const v = (location.hash || "").slice(1);
    setView(["3d", "flat", "about"].includes(v) ? v : "3d");
    setT(0);
    addEventListener("resize", () => { if (flats.A) initFlat(); set3dView(viewState3d); });
  }
  boot();
})();
