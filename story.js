/*
 * story.js: the "What this data reveals" text for each year (component B).
 *
 * The map shows one snapshot per year: March of each year, 2003 to 2026
 * (March is the only quarter that exists for all 24 years, including 2026).
 *
 * Two layers you can edit:
 *   1. EVENTS: the red zones on the time slider, with a note shown for every
 *      year inside the zone.
 *   2. NOTES: hand-written notes for any single year, keyed by year and
 *      program. This is where the group writes the guided story. Anything
 *      written here is shown first.
 * Everything else in the window is computed from the data in buildStory(),
 * so every year has text even without a note.
 */

window.STORY = (function () {
  const EVENTS = [
    {
      id: "recession",
      label: "2008–09 recession",
      start: 2009,
      end: 2010,
      note: {
        OW: "The 2008–09 recession pushed Ontario Works caseloads up across the province: between March 2008 and March 2010 they rose 28% Ontario-wide. The fastest growth was in Barrie (+54%), Guelph (+52%) and Kitchener-Cambridge-Waterloo (+44%). Ottawa grew least (+8%).",
        ODSP: "ODSP kept growing at its usual steady pace through the recession. Because ODSP supports people with disabilities over the long term, it responds far less to the business cycle than Ontario Works does."
      }
    },
    {
      id: "covid",
      label: "COVID-19 & federal benefits",
      start: 2020,
      end: 2021,
      note: {
        OW: "In spring 2020 the federal government introduced the Canada Emergency Response Benefit (CERB), later followed by the Canada Recovery Benefit. Many people who would otherwise have turned to Ontario Works received federal benefits instead. OW caseloads fell 20% Ontario-wide between March 2020 and March 2021, and by about a quarter in Guelph, Barrie, Greater Sudbury and Kingston.",
        ODSP: "ODSP caseloads levelled off during the pandemic and dipped slightly (about 3% from March 2020 to March 2022), a far smaller change than for Ontario Works."
      }
    }
  ];

  // Hand-written notes, e.g.  2021: { OW: "...", ODSP: "..." }
  const NOTES = {
    2003: {
      OW: "2003 is the first year with data for each CMA, so it is the baseline for every 'since 2003' comparison in this map.",
      ODSP: "2003 is the first year with data for each CMA, so it is the baseline for every 'since 2003' comparison in this map."
    },
    2025: {
      OW: "Ontario Works caseloads have climbed steeply since the pandemic low in 2021: up 47% Ontario-wide by March 2025, and 64% in Toronto."
    }
  };

  const fmt = n => n == null ? "n/a" : Math.round(n).toLocaleString("en-CA");
  const pct = (n, d = 0) => (n > 0 ? "+" : "") + n.toFixed(d) + "%";
  const eventFor = y => EVENTS.find(e => y >= e.start && y <= e.end) || null;

  /*
   * ctx = { year, i (quarter index), prog, progName, measure, area, api,
   *         other: { year, i } | null  (the other year when comparing) }
   * Returns [{cls, html}] paragraphs.
   */
  function buildStory(ctx) {
    const { year, i, prog, progName, measure, api, other } = ctx;
    const out = [];
    const note = NOTES[year] && NOTES[year][prog];
    if (note) out.push({ cls: "", html: note });

    const ev = eventFor(year);
    if (ev) out.push({ cls: "event", html: `<b>${ev.label}.</b> ${ev.note[prog]}` });

    // Comparison with the other year (when the comparison slider is on)
    if (other && other.year !== year) {
      const j = other.i;
      const [ea, eb] = other.year < year ? [j, i] : [i, j];
      const [ya, yb] = other.year < year ? [other.year, year] : [year, other.year];
      const ch = api.codes.map(c => ({ c, p: (api.cases(c, eb) / api.cases(c, ea) - 1) * 100 })).sort((a, b) => b.p - a.p);
      const up = ch[0], down = ch[ch.length - 1];
      let s = `<b>Compared with ${other.year}:</b> ${fmt(api.cases("ON", i))} ${progName} cases in ${year} vs ${fmt(api.cases("ON", j))} in ${other.year}. ` +
        `From ${ya} to ${yb} the Ontario total changed ${pct((api.cases("ON", eb) / api.cases("ON", ea) - 1) * 100)}; ` +
        `the highest growth was in ${api.name(up.c)} (${pct(up.p)}) and the lowest in ${api.name(down.c)} (${pct(down.p)}).`;
      const topA = api.codes.slice().sort((a, b) => api.rate(b, ea) - api.rate(a, ea))[0];
      const topB = api.codes.slice().sort((a, b) => api.rate(b, eb) - api.rate(a, eb))[0];
      s += topA === topB
        ? ` ${api.name(topA)} has the highest rate in both years.`
        : ` The highest rate moved from ${api.name(topA)} in ${ya} to ${api.name(topB)} in ${yb}.`;
      out.push({ cls: "compare", html: s });
    }

    // Ontario-wide headline
    const on = api.cases("ON", i);
    const yr = i >= 4 ? api.cases("ON", i - 4) : null;
    let s = `Across Ontario there were <b>${fmt(on)}</b> ${progName} cases in March ${year}`;
    if (yr) s += `, ${on >= yr ? "up" : "down"} ${Math.abs((on / yr - 1) * 100).toFixed(1)}% from a year earlier`;
    if (year > 2003) s += ` and ${pct((on / api.cases("ON", 0) - 1) * 100)} since 2003`;
    out.push({ cls: "", html: s + "." });

    // Biggest year-over-year mover among the 15 CMAs
    if (i >= 4) {
      const m = api.codes.map(c => ({ c, p: (api.cases(c, i) / api.cases(c, i - 4) - 1) * 100 }))
        .sort((a, b) => Math.abs(b.p) - Math.abs(a.p))[0];
      out.push({ cls: "", html: `The biggest change from ${year - 1} was in <b>${api.name(m.c)}</b> (${pct(m.p, 1)}).` });
    }

    // Count vs rate insight (component F)
    const byCount = api.codes.slice().sort((a, b) => api.cases(b, i) - api.cases(a, i));
    const byRate = api.codes.slice().sort((a, b) => api.rate(b, i) - api.rate(a, i));
    const top = byRate[0], tor = "535";
    const torShare = api.cases(tor, i) / api.codes.reduce((t, c) => t + api.cases(c, i), 0) * 100;
    if (measure === "count") {
      out.push({
        cls: "nudge",
        html: `Toronto holds ${torShare.toFixed(0)}% of the cases in the 15 CMAs, so it dominates the count map. ` +
          `Relative to population the picture changes: <b>${api.name(top)}</b> has the highest rate ` +
          `(${api.rate(top, i).toFixed(1)} per 1,000 residents${top !== tor ? `, vs ${api.rate(tor, i).toFixed(1)} in Toronto` : ""}) ` +
          `but ranks only #${byCount.indexOf(top) + 1} by count. <button class="linkish" data-action="rate">Switch to rate</button> to see relative need.`
      });
    } else {
      const low = byRate[byRate.length - 1];
      out.push({
        cls: "nudge",
        html: `In the rate view, <b>${api.name(top)}</b> leads with ${api.rate(top, i).toFixed(1)} cases per 1,000 residents, ` +
          `${(api.rate(top, i) / api.rate(low, i)).toFixed(1)}× the rate in ${api.name(low)}. ` +
          `Toronto ranks #${byRate.indexOf(tor) + 1} of 15 by rate but #${byCount.indexOf(tor) + 1} by count. ` +
          `<button class="linkish" data-action="count">Switch to count</button> to see where the workload is.`
      });
    }

    // Who makes up the caseload (selected area)
    const a = ctx.area, c = api.cases(a, i);
    if (c) {
      const sh = f => api.field(a, f, i) / c * 100, sh0 = f => api.field(a, f, 0) / api.cases(a, 0) * 100;
      let w = `In ${api.name(a)}, ${sh("fts").toFixed(0)}% of cases are single people and ${sh("ftsp").toFixed(0)}% are sole-support parents; ` +
        `${sh("age55").toFixed(0)}% are headed by someone aged 55 or older`;
      if (year > 2003) w += ` (2003: ${sh0("fts").toFixed(0)}% single, ${sh0("age55").toFixed(0)}% aged 55+)`;
      out.push({ cls: "", html: w + "." });
    }
    return out;
  }

  return { EVENTS, NOTES, buildStory, eventFor, fmt };
})();
