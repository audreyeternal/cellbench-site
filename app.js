/* CellBench site: renders the leaderboard, the per-task matrix, the dataset
   gallery and the BBBC021 feature-space explorer from window.SITE_DATA (data/site_data.js,
   written by features/make_site_bundle.py). The explorer's larger pack
   (data/bench_data.js) is loaded as the viewer comes into view. Vanilla JS, no dependencies. */
(function () {
'use strict';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const root = document.documentElement;
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const fmtN = v => v.toLocaleString('en-US');
const css = v => getComputedStyle(root).getPropertyValue(v).trim();
const isDark = () => { const t = root.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };

const DS_LABEL = {jump:'JUMP-Lite', bbbc021:'BBBC021', bbbc022:'BBBC022', rxrx1:'RxRx1', rxrx3core:'RxRx3-core'};
const TASK_LABEL = {
  'moa':'MoA (same compound excluded)', 'moa-cross-batch':'MoA, cross-batch',
  'cross-plate':'Replicates, cross-plate', 'cross-batch':'Replicates, cross-batch',
  'cross-dose':'Same compound, cross-dose', 'target':'Target', 'target-cross-batch':'Target, cross-batch',
  'activity':'Activity (vs controls)', 'within-plate':'Replicates, within-plate',
  'cross-source':'Replicates, cross-source', 'cross-cell':'Replicates, cross-cell-type'
};
const TASK_SHORT = {
  'within-plate':'Within-plate', 'cross-plate':'Cross-plate', 'cross-batch':'Cross-batch', 'cross-source':'Cross-source',
  'cross-cell':'Cross-cell', 'activity':'Activity', 'cross-dose':'Cross-dose', 'moa':'MoA',
  'moa-cross-batch':'MoA x-batch', 'target':'Target', 'target-cross-batch':'Target x-batch'
};
const FAMILY = [
  ['Reproducibility', ['within-plate', 'cross-plate', 'cross-batch', 'cross-source', 'cross-cell']],
  ['Activity and dose', ['activity', 'cross-dose']],
  ['Biological consistency', ['moa', 'moa-cross-batch', 'target', 'target-cross-batch']]
];
const TASK_ORDER = FAMILY.flatMap(f => f[1]);
const MOD = {compound:'compounds', crispr:'CRISPR knockouts', orf:'ORF overexpressions', sirna:'siRNAs'};
const DS_TEXT = {
  bbbc021: 'Find compounds with the same mechanism of action in MCF7 cells.',
  bbbc022: 'Compare compound targets in five-channel Cell Painting images.',
  jump: 'Check whether profiles reproduce across six laboratories.',
  rxrx1: 'Track siRNA knockdowns across four cell types and 51 batches.',
  rxrx3core: 'Compare compounds and CRISPR knockouts in HUVEC cells.'
};
// The four hero images are exports from the same CellViewer site, at gain 1 and P1/P99.8.
const SAMPLE = 'bbbc021__Week1__Week1_22381__B05';
$('.layers').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const layer = button.dataset.layer;
  $$('.layers button').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  $('#hero-img').src = 'img/hero-' + layer + '.jpg';
  $('#hero-img').alt = 'MCF7 cells treated with latrunculin B, ' + (layer === 'merge' ? 'merged channels' : layer);
});

/* ---------------- theme ---------------- */
(function theme() {
  const btn = $('#theme-toggle'); if (!btn) return;
  const stored = () => { try { return localStorage.getItem('cellbench-theme'); } catch (e) { return null; } };
  function apply(mode) {
    if (mode === 'dark' || mode === 'light') root.setAttribute('data-theme', mode); else root.removeAttribute('data-theme');
    btn.setAttribute('aria-label', isDark() ? 'Switch to the light theme' : 'Switch to the dark theme');
    btn.setAttribute('aria-pressed', String(isDark()));
  }
  apply(stored());
  btn.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    try { localStorage.setItem('cellbench-theme', next); } catch (e) {}
    apply(next);
  });
})();

/* ---------------- tabs ---------------- */
$$('[role="tablist"]').forEach(list => {
  const items = $$('[role="tab"]', list);
  function select(tab) {
    items.forEach(t => {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls')); if (panel) panel.hidden = !on;
    });
  }
  list.addEventListener('click', e => { const t = e.target.closest('[role="tab"]'); if (t) select(t); });
  list.addEventListener('keydown', e => {
    const i = items.indexOf(document.activeElement), step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (i < 0 || !step) return;
    e.preventDefault();
    const next = items[(i + step + items.length) % items.length]; next.focus(); select(next);
  });
});

/* ---------------- shared tooltip for [data-tip] ---------------- */
const gtip = $('#gtip');
document.addEventListener('pointermove', e => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if (!el) { gtip.hidden = true; return; }
  gtip.innerHTML = el.dataset.tip; gtip.hidden = false;
  const w = gtip.offsetWidth, h = gtip.offsetHeight;
  gtip.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - w - 8)) + 'px';
  gtip.style.top = Math.max(8, Math.min(e.clientY + 16, innerHeight - h - 8)) + 'px';
});
document.addEventListener('pointerleave', () => { gtip.hidden = true; });

/* ---------------- coverage and datasets ---------------- */
let G = null;
const CORR_LABEL = {raw: 'Raw', 'ctrl-mad': 'CTRL MAD', 'ctrl-mad-zca': 'CTRL MAD + ZCA'};
const B = {ds: 'bbbc021', corr: 'ctrl-mad-zca', metric: 0, resolution: 'benchmark', sort: 'rank', dir: 1, open: new Set(), curveAll: false};
const RESOLUTIONS = [
  ['benchmark', 'Benchmark', 'best scale'],
  ['cell', 'Single cell', 'native crop'],
  ['small', 'Small tile', '224 / 256 px'],
  ['large', 'Larger tile', '448 / 512 px'],
  ['full', 'Full FoV', 'whole image'],
];
const CURVE_SCALES = [['cell', 'Cell'], ['small', 'Small'], ['large', 'Larger'], ['full', 'Full']];
const SCALE_ORDER = ['full', 'large', 'small', 'cell'];
const SCALE_LABEL = Object.fromEntries(RESOLUTIONS.map(([id, label]) => [id, label]));
const bestScaleDataset = d => {
  const res = d.resolution;
  if (!res || !res.complete) return {...d, bestScaleFallback: true};
  const corr = B.corr, m = B.metric, tasks = res.tasks;
  const scores = {[corr]: Object.fromEntries(tasks.map(t => [t.id, {}]))};
  const geometry = {}, recipes = {}, pickedScale = {};
  for (const e of G.encoders) {
    let bestS = null, bestAvg = -Infinity;
    for (const s of SCALE_ORDER) {
      const sc = res.scales[s]?.scores?.[corr];
      if (!sc) continue;
      let sum = 0, count = 0;
      for (const t of tasks) {
        const v = sc[t.id]?.[e.id];
        if (v) { sum += v[m]; count++; }
      }
      if (count && sum / count > bestAvg + 1e-12) { bestAvg = sum / count; bestS = s; }
    }
    if (!bestS) continue;
    const src = res.scales[bestS];
    pickedScale[e.id] = bestS;
    geometry[e.id] = src.geometry?.[e.id] || '';
    recipes[e.id] = src.recipes?.[e.id] || '';
    for (const t of tasks) {
      const v = src.scores[corr][t.id]?.[e.id];
      if (v) scores[corr][t.id][e.id] = v;
    }
  }
  return {...d, scores, geometry, recipes, pickedScale, tasks, resolution: res, bestScale: true};
};
const resolvedDataset = d => {
  if (B.resolution === 'benchmark') return bestScaleDataset(d);
  const scale = d.resolution?.scales[B.resolution];
  return scale ? {...d, ...scale, tasks: d.resolution.tasks} : null;
};
const resolutionCoverage = () => {
  const complete = G.datasets.filter(d => d.resolution?.complete).length;
  const partial = G.datasets.filter(d => d.resolution && !d.resolution.complete).length;
  return `${complete}/${G.datasets.length} datasets have completed the resolution sweep.` + (partial ? ` ${partial} ${partial === 1 ? 'dataset has' : 'datasets have'} partial results.` : '');
};
const dsTasks = d => d.tasks.slice().sort((a, b) => TASK_ORDER.indexOf(a.id) - TASK_ORDER.indexOf(b.id));

function datasets() {
  const sum = k => G.datasets.reduce((s, d) => s + d.counts[k], 0);
  const taskCount = new Set(G.datasets.flatMap(d => d.tasks.map(t => t.id))).size;
  const stat = ([label, count, exact]) => `<div><dt>${label}</dt><dd${exact ? ` title="${exact}"` : ''}>${count}</dd></div>`;
  $('#stats').innerHTML = '<dl class="scale">' + [
    ['Cells', Math.round(G.segmented_cells / 1e6) + 'M', fmtN(G.segmented_cells)], ['Fields of view', fmtN(sum('sites'))],
    ['Wells', fmtN(sum('wells'))], ['Perturbation conditions', fmtN(G.datasets.reduce((s, d) => s + d.conditions, 0))]
  ].map(stat).join('') + '</dl><dl class="setup">' + [
    ['public datasets', G.datasets.length], ['feature extractors', G.encoders.length], ['retrieval tasks', taskCount]
  ].map(stat).join('') + '</dl>';
  $('#ds-gallery').innerHTML = G.datasets.map(d => {
    const name = esc(DS_LABEL[d.id]);
    return `<article class="item">
      <div class="thumb-link" title="${esc(d.example.name)}"><img class="thumb" src="img/ds-${esc(d.id)}.webp" width="${d.example.size[0]}" height="${d.example.size[1]}" loading="lazy" alt="${name} field of view, ${esc(d.example.name)}"></div>
      <h3>${name}</h3>
      <small>${fmtN(d.counts.wells)} wells · ${d.channels.length} channels</small>
      <p>${esc(DS_TEXT[d.id])}</p>
      <div class="src"><a href="#results" data-results="${esc(d.id)}">Results ↑</a>
      <a class="soon" role="link" aria-disabled="true" title="Coming soon">CellViewer ↗</a></div></article>`;
  }).join('');
  $('#ds-gallery').addEventListener('click', event => {
    const link = event.target.closest('[data-results]');
    if (!link) return;
    $('#tab-board').click();
    $(`[data-set="ds"] [data-v="${link.dataset.results}"]`).click();
  });
  $('#ds-table').innerHTML = '<thead><tr><th>Dataset</th><th>Cells</th><th>Perturbations</th><th>Channels</th><th>Plates · batches</th>' +
    '<th class="numcol">Wells</th><th class="numcol">FoVs</th><th>MoA labels</th><th class="numcol">Tasks</th></tr></thead><tbody>' +
    G.datasets.map(d => {
      const c = d.counts;
      return `<tr><th>${esc(DS_LABEL[d.id])}</th>
        <td>${esc(d.cells.join(' · '))}</td>
        <td>${d.treatments.map(m => fmtN(m[1]) + ' ' + (MOD[m[0]] || esc(m[0]))).join('<br>')}</td>
        <td>${d.channels.length}<small>${d.channels.map(x => esc(x[0])).join(' · ')}</small></td>
        <td>${fmtN(c.plates)} · ${fmtN(c.batches)}${c.sources > 1 && d.cells.length === 1 ? `<small>${c.sources} labs</small>` : ''}</td>
        <td class="numcol">${fmtN(c.wells)}</td>
        <td class="numcol">${fmtN(c.sites)}<small>${+d.fovs_per_well} per well</small></td>
        <td>${d.moa_wells ? `${fmtN(d.moa_wells)} wells<small>${d.moa_classes} classes</small>` : 'none'}</td>
        <td class="numcol">${d.tasks.length}</td></tr>`;
    }).join('') + '</tbody>';
}
/* ---------------- leaderboard ---------------- */
function cellTip(e, d, t, v) {
  const ch = B.metric ? t.chance_r1 : t.chance_ap, x = ch > 0 ? v[B.metric] / ch : 0;
  const scaleLine = d.bestScale
    ? `<br>Best scale · ${esc(SCALE_LABEL[d.pickedScale[e.id]] || '')}`
    : B.resolution !== 'benchmark' ? `<br>${esc(SCALE_LABEL[B.resolution] || '')}` : '';
  return `<b>${esc(e.label)}</b><br>${esc(DS_LABEL[d.id])} · ${esc(TASK_LABEL[t.id] || t.id)}${scaleLine}<br>mAP ${v[0].toFixed(4)} · Top-1 ${v[1].toFixed(4)}<br>chance ${ch.toPrecision(2)}` +
    (ch > 0 ? ` (× ${x.toFixed(x < 10 ? 1 : 0)})` : '') + `<br>${fmtN(t.n)} queries<br><span>${esc(d.recipes[e.id] || '')}</span>`;
}
const fmtChance = (c, dec) => c < 0.001 ? c.toExponential(0) : c.toFixed(dec);
const fmtTick = (v, span) => span < 0.015 ? v.toFixed(4) : span < 0.2 ? v.toFixed(3) : v.toFixed(2);

function scaleMeanSeries(res, eid, corr, m) {
  const tasks = res.tasks;
  return CURVE_SCALES.map(([s, short]) => {
    const sc = res.scales[s]?.scores?.[corr];
    if (!sc) return {s, short, val: null, both: null, geo: ''};
    let s0 = 0, s1 = 0, n = 0;
    for (const t of tasks) {
      const v = sc[t.id]?.[eid];
      if (v) { s0 += v[0]; s1 += v[1]; n++; }
    }
    const both = n ? [s0 / n, s1 / n] : null;
    return {s, short, val: both ? both[m] : null, both, geo: res.scales[s]?.geometry?.[eid] || ''};
  });
}

function rowSparkline(d, e) {
  const pts = scaleMeanSeries(d.resolution, e.id, B.corr, B.metric);
  const valid = pts.filter(p => p.val != null);
  if (valid.length < 2) return '<span class="trend-na" title="Single full-FoV reference only">–</span>';
  const vals = valid.map(p => p.val);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = Math.max(hi - lo, 1e-4);
  const xOf = i => (6 + i * 18.67).toFixed(1);
  const yOf = v => (4 + (1 - (v - lo) / span) * 14).toFixed(1);
  const poly = pts.map((p, i) => p.val != null ? `${xOf(i)},${yOf(p.val)}` : null).filter(Boolean).join(' ');
  const pick = d.pickedScale[e.id];
  const dots = pts.map((p, i) => p.val == null ? '' : p.s === pick
    ? `<circle cx="${xOf(i)}" cy="${yOf(p.val)}" r="2.7" fill="currentColor"/>`
    : `<circle cx="${xOf(i)}" cy="${yOf(p.val)}" r="1.6" fill="var(--bg)" stroke="currentColor" stroke-width="1.3"/>`).join('');
  const open = B.open.has(e.id);
  const metricName = B.metric ? 'Top-1' : 'mAP';
  const tip = `<b>${esc(e.label)}</b> · Mean ${metricName} across scales<br>` +
    pts.map(p => `${p.short}: ${p.val != null ? p.val.toFixed(4) : '–'}${p.s === pick ? ' ★' : ''}`).join('<br>') +
    `<br><span>Click to ${open ? 'hide' : 'expand'} per-task curves</span>`;
  return `<button type="button" class="trend-btn${open ? ' open' : ''}" data-curve="${esc(e.id)}" aria-expanded="${open}" aria-label="${open ? 'Hide' : 'Show'} resolution curves for ${esc(e.label)}" data-tip="${esc(tip)}">` +
    `<svg class="spark" viewBox="0 0 68 22" width="68" height="22" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" points="${poly}"/>${dots}</svg>` +
    `<span class="chev" aria-hidden="true">${open ? '▾' : '▸'}</span></button>`;
}

function miniCurveCard(title, sub, pts, others, cpVal, encoderLabel, metricName, isMean) {
  const valid = pts.filter(p => p.val != null);
  if (!valid.length) return '';
  const allVals = valid.map(p => p.val);
  if (B.curveAll) {
    for (const o of others) for (const p of o.pts) if (p.val != null) allVals.push(p.val);
    if (cpVal != null) allVals.push(cpVal);
  }
  const minV = Math.min(...allVals), maxV = Math.max(...allVals);
  const rawSpan = maxV - minV;
  const pad = Math.max(rawSpan * 0.16, 0.002);
  let lo = Math.max(0, minV - pad), hi = Math.min(1, maxV + pad);
  if (hi - lo < 0.002) { const mid = (lo + hi) / 2; lo = Math.max(0, mid - 0.001); hi = Math.min(1, mid + 0.001); }
  const span = hi - lo;
  const xOf = i => 48 + i * 52;
  const yOf = v => 12 + (1 - (v - lo) / span) * 62;
  const peak = Math.max(...valid.map(p => p.val));
  const peakPt = valid.find(p => p.val >= peak - 1e-12);
  const poly = pts.map((p, i) => p.val != null ? `${xOf(i)},${yOf(p.val).toFixed(1)}` : null).filter(Boolean).join(' ');
  const bgLines = B.curveAll ? others.map(o => {
    const op = o.pts.map((p, i) => p.val != null ? `${xOf(i)},${yOf(p.val).toFixed(1)}` : null).filter(Boolean).join(' ');
    return op ? `<polyline fill="none" stroke="var(--text-3)" stroke-opacity="0.28" stroke-width="1.15" stroke-linejoin="round" points="${op}"/>` : '';
  }).join('') : '';
  const cpLine = B.curveAll && cpVal != null
    ? `<line x1="44" x2="208" y1="${yOf(cpVal).toFixed(1)}" y2="${yOf(cpVal).toFixed(1)}" stroke="var(--text-3)" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="2.5 2.5"/>` : '';
  const dots = pts.map((p, i) => {
    if (p.val == null) return '';
    const cx = xOf(i), cy = yOf(p.val).toFixed(1), isPeak = p.val >= peak - 1e-9;
    const tip = `<b>${esc(encoderLabel)}</b><br>${esc(title)} · ${esc(SCALE_LABEL[p.s])}` +
      (p.geo ? `<br><span>${esc(p.geo)}</span>` : '') +
      `<br>mAP ${p.both[0].toFixed(4)} · Top-1 ${p.both[1].toFixed(4)}`;
    return (isPeak
      ? `<circle cx="${cx}" cy="${cy}" r="3.6" fill="var(--text)"/>`
      : `<circle cx="${cx}" cy="${cy}" r="2.6" fill="var(--bg)" stroke="var(--text)" stroke-width="1.6"/>`) +
      `<circle cx="${cx}" cy="${cy}" r="11" fill="transparent" class="curve-hit" data-tip="${esc(tip)}"/>`;
  }).join('');
  const xLabels = CURVE_SCALES.map(([, short], i) => `<text x="${xOf(i)}" y="92" text-anchor="middle">${short}</text>`).join('');
  return `<div class="curve-card${isMean ? ' mean' : ''}">` +
    `<div class="curve-card-head"><span class="curve-title" title="${esc(title)}">${esc(sub || title)}</span>` +
    `<span class="curve-peak">${esc(peakPt.short)} · ${peak.toFixed(4)}</span></div>` +
    `<svg class="curve-svg" viewBox="0 0 220 98" role="img" aria-label="${esc(encoderLabel)} ${esc(title)} ${metricName} across resolutions">` +
    `<line x1="44" x2="208" y1="12" y2="12" class="grid"/><line x1="44" x2="208" y1="43" y2="43" class="grid"/><line x1="44" x2="208" y1="74" y2="74" class="grid"/>` +
    `<text x="39" y="15" text-anchor="end">${fmtTick(hi, span)}</text><text x="39" y="77" text-anchor="end">${fmtTick(lo, span)}</text>` +
    `${cpLine}${bgLines}<polyline fill="none" stroke="var(--text)" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" points="${poly}"/>${dots}${xLabels}</svg></div>`;
}

function curveDrawer(d, e, rows, colSpan) {
  const res = d.resolution, corr = B.corr, m = B.metric, metricName = m ? 'Top-1' : 'mAP';
  const tasks = dsTasks(d);
  const peerEncs = rows.map(r => r.e).filter(o => o.id !== e.id && o.id !== 'cellprofiler');
  const meanPts = scaleMeanSeries(res, e.id, corr, m);
  const meanPeers = peerEncs.map(o => ({id: o.id, pts: scaleMeanSeries(res, o.id, corr, m)}));
  const cpMean = scaleMeanSeries(res, 'cellprofiler', corr, m).find(p => p.val != null)?.val ?? null;
  const geoChain = CURVE_SCALES.map(([s]) => res.scales[s]?.geometry?.[e.id]).filter(Boolean).join(' → ');
  const cards = [miniCurveCard(`Mean (${tasks.length} tasks)`, `Mean (${tasks.length} tasks)`, meanPts, meanPeers, cpMean, e.label, metricName, true)];
  for (const t of tasks) {
    const taskPts = CURVE_SCALES.map(([s, short]) => {
      const both = res.scales[s]?.scores?.[corr]?.[t.id]?.[e.id] || null;
      return {s, short, val: both ? both[m] : null, both, geo: res.scales[s]?.geometry?.[e.id] || ''};
    });
    const taskPeers = peerEncs.map(o => ({
      id: o.id,
      pts: CURVE_SCALES.map(([s, short]) => {
        const both = res.scales[s]?.scores?.[corr]?.[t.id]?.[o.id] || null;
        return {s, short, val: both ? both[m] : null, both};
      })
    }));
    const cpTask = res.scales.full?.scores?.[corr]?.[t.id]?.cellprofiler?.[m] ?? null;
    cards.push(miniCurveCard(TASK_LABEL[t.id] || t.id, TASK_SHORT[t.id] || t.id, taskPts, taskPeers, cpTask, e.label, metricName, false));
  }
  return `<tr class="curve-row"><td class="curve-cell" colspan="${colSpan}"><div class="curve-panel">` +
    `<div class="curve-head"><div><strong>${esc(e.label)}</strong> · Resolution trend (${metricName}, ${esc(CORR_LABEL[corr] || corr)})` +
    `<small>${esc(geoChain)}${B.curveAll ? ' · Faint lines: other neural models; dashed: CellProfiler' : ''}</small></div>` +
    `<div class="curve-actions"><span class="seg" role="group" aria-label="Curve comparison">` +
    `<button type="button" data-curve-mode="0" aria-pressed="${!B.curveAll}">Model only</button>` +
    `<button type="button" data-curve-mode="1" aria-pressed="${B.curveAll}">vs. all models</button></span>` +
    `<button type="button" class="curve-close" data-curve="${esc(e.id)}" aria-label="Close resolution curves for ${esc(e.label)}">×</button></div></div>` +
    `<div class="curve-grid">${cards.join('')}</div></div></td></tr>`;
}

function board() {
  const table = $('#lb-table'), original = G.datasets.find(x => x.id === B.ds), d = resolvedDataset(original), m = B.metric;
  if (!d) {
    table.innerHTML = '';
    $('#lb-finding').textContent = `Resolution evaluation in progress for ${DS_LABEL[original.id]}.`;
    $('#inspect').hidden = true;
    $('#lb-note').textContent = resolutionCoverage() + ' Select Benchmark to view the original results.';
    return;
  }
  const sc = d.scores[B.corr], partial = B.resolution !== 'benchmark' && !d.resolution.complete;
  const fams = FAMILY.map(f => [f[0], dsTasks(d).filter(t => f[1].includes(t.id))]).filter(f => f[1].length);
  const cols = fams.flatMap(f => f[1].map((t, k) => ({t, g1: k === 0})));
  const chance = t => m ? t.chance_r1 : t.chance_ap;
  const rows = G.encoders.filter(e => partial ? d.geometry?.[e.id] : cols.some(c => sc[c.t.id] && sc[c.t.id][e.id]))
    .map(e => ({e, v: cols.map(c => (sc[c.t.id] && sc[c.t.id][e.id]) || null)}));
  const best = cols.map((c, k) => Math.max(...rows.map(r => r.v[k] ? r.v[k][m] : -Infinity)));
  const canInspect = B.resolution === 'benchmark' && d.id === 'bbbc021' && B.corr !== 'ctrl-mad';
  // Mean rank: rank within each task (1 = best, ties share the better rank), averaged over this dataset's tasks.
  rows.forEach(r => {
    let s = 0, n = 0;
    r.v.forEach((v, k) => { if (!v) return; s += 1 + rows.filter(q => q.v[k] && q.v[k][m] > v[m]).length; n++; });
    r.rank = !partial && n ? s / n : Infinity;
  });
  rows.slice().sort((a, b) => a.rank - b.rank).forEach((r, i) => { r.pos = i + 1; });

  if (B.sort.startsWith('t:') && !cols.some(c => 't:' + c.t.id === B.sort)) { B.sort = 'rank'; B.dir = 1; }
  const key = r => B.sort === 'rank' ? r.rank : B.sort === 'name' ? r.e.label
    : (k => r.v[k] ? r.v[k][m] : -Infinity)(cols.findIndex(c => 't:' + c.t.id === B.sort));
  rows.sort((a, b) => { const x = key(a), y = key(b); return B.dir * (typeof x === 'string' ? x.localeCompare(y) : x - y) || a.pos - b.pos; });

  const th = (k, label, cls, extra) => {
    const on = B.sort === k;
    return `<th tabindex="0" data-key="${k}" class="${cls || ''}" aria-sort="${on ? (B.dir > 0 ? 'ascending' : 'descending') : 'none'}"${extra || ''}>` +
      `${label} <span class="arrow">${on ? (B.dir > 0 ? '↑' : '↓') : '↓'}</span>`;
  };
  const showTrend = Boolean(d.bestScale);
  const colSpan = cols.length + 3 + (showTrend ? 1 : 0);
  let h = '<thead><tr><th rowspan="2">#</th>' + th('name', 'Extractor', 'left', ' rowspan="2"') + '</th>' +
    fams.map(f => `<th class="fam g1" colspan="${f[1].length}">${f[0]}</th>`).join('') +
    th('rank', 'Mean rank', 'g1', ' rowspan="2"') + '</th>' +
    (showTrend ? '<th class="g1 trend-col" rowspan="2">Trend<small>4 scales</small></th>' : '') + '</tr><tr>' +
    cols.map(c => th('t:' + c.t.id, esc(TASK_SHORT[c.t.id] || c.t.id), c.g1 ? 'g1' : '') + `<small>${fmtN(c.t.n)}</small></th>`).join('') + '</tr></thead><tbody>';
  for (const r of rows) {
    h += `<tr><td><span class="rank">${partial ? '–' : r.pos}</span></td><td class="left name">${esc(r.e.label)}${r.e.kind === 'ours' ? '<span class="chip">ours</span>' : ''}<small>${esc(r.e.kind === 'ours' ? 'continued from DINOv3-B/16' : r.e.kind)}</small>${d.geometry?.[r.e.id] ? `<small class="geometry-label">${esc(d.geometry[r.e.id])}</small>` : ''}</td>`;
    cols.forEach((c, k) => {
      const v = r.v[k], g = c.g1 ? ' g1' : '';
      const score = v?.[m].toFixed(4);
      const value = canInspect && c.t.id === 'moa'
        ? `<a href="#preview" data-extractor="${esc(r.e.id)}" aria-label="Inspect ${esc(r.e.label)} matches, score ${score}">${score}</a>`
        : score;
      h += v ? `<td class="v${g}${v[m] >= best[k] - 1e-9 ? ' best' : ''}" data-tip="${esc(cellTip(r.e, d, c.t, v))}">${value}</td>` : `<td class="v${g}">–</td>`;
    });
    h += `<td class="g1">${isFinite(r.rank) ? r.rank.toFixed(1) : '–'}</td>`;
    if (showTrend) h += `<td class="g1 trend-cell">${rowSparkline(d, r.e)}</td>`;
    h += '</tr>';
    if (showTrend && B.open.has(r.e.id) && r.e.id !== 'cellprofiler') h += curveDrawer(d, r.e, rows, colSpan);
  }
  h += '</tbody><tfoot><tr><td></td><td class="left">Chance</td>' +
    cols.map((c, k) => `<td class="${c.g1 ? 'g1' : ''}">${fmtChance(chance(c.t), 4)}</td>`).join('') + '<td class="g1"></td>' +
    (showTrend ? '<td class="g1"></td>' : '') + '</tr></tfoot>';
  table.innerHTML = h;

  // Compare task winners within the chosen cohort and correction. Preserve ties at source precision.
  const highlights = [['moa', 'on mechanism of action'], ['cross-cell', 'across cell types'], ['cross-plate', 'across plates']];
  const leaders = highlights.filter(([id]) => sc[id] && Object.keys(sc[id]).length).map(([id, label]) => {
    const k = cols.findIndex(c => c.t.id === id);
    const winners = rows.filter(r => r.v[k]?.[m] === best[k]).map(r => r.e);
    return {id, label, winners, score: best[k].toFixed(4)};
  });
  const status = partial ? `<span><strong>Partial results</strong> · ${fmtN(d.available)}/${fmtN(d.expected)} model-task scores verified at this scale.</span>` : '';
  $('#lb-finding').innerHTML = status + (partial ? '' : leaders.map(l =>
    `<span><strong>${l.winners.map(e => esc(e.label)).join(' / ')}</strong> ${l.winners.length === 1 ? 'leads' : 'tie'} ${l.label} (${l.score} ${m ? 'Top-1' : 'mAP'}).</span>`
  ).join(''));
  const inspect = $('#inspect');
  inspect.hidden = !canInspect || leaders[0]?.id !== 'moa';
  if (!inspect.hidden) {
    inspect.textContent = 'Inspect MoA matches ↓';
    inspect.onclick = () => openSample(leaders[0].winners[0].id, B.corr);
  }
  const notes = [partial ? 'Highlighted scores are the best available for each task. Mean rank will appear when the full dataset evaluation is complete. Numbers under task names count queries.' : 'Highlighted scores lead each task. Mean rank averages task ranks (lower is better). Numbers under task names count queries.'];
  if (canInspect) notes.push('Select an MoA score to inspect matches.');
  if (d.bestScale) {
    notes.push(`Benchmark shows each model's best single resolution scale on this dataset (by mean ${m ? 'Top-1' : 'mAP'} across tasks); click any Trend sparkline to expand per-task curves.`,
      `The matched resolution cohort contains ${fmtN(d.resolution.fovs)} FoVs and ${fmtN(d.resolution.wells)} wells.`, resolutionCoverage());
  } else if (d.bestScaleFallback) {
    notes.push(`Resolution sweep is in progress for ${DS_LABEL[d.id]}; showing the original benchmark results until all scales complete.`);
    if ((d.recipes.dinov2 || '').includes('full')) notes.push('Images in this dataset are 512×512, smaller than the 518×518 DINOv2 tile, so DINOv2 takes the whole FoV here.');
  } else {
    notes.push(`The matched resolution cohort contains ${fmtN(d.resolution.fovs)} FoVs and ${fmtN(d.resolution.wells)} wells. All scales share these FoVs and wells.`, resolutionCoverage());
  }
  $('#lb-note').textContent = notes.join(' ');
}
(function boardSort() {
  const table = $('#lb-table');
  function toggle(k) {
    if (B.sort === k) B.dir = -B.dir; else { B.sort = k; B.dir = k.startsWith('t:') ? -1 : 1; }
    board();
    const again = $(`th[data-key="${k}"]`, table); if (again && document.activeElement === document.body) again.focus({preventScroll: true});
  }
  table.addEventListener('click', e => {
    const curveBtn = e.target.closest('[data-curve]');
    if (curveBtn) {
      const id = curveBtn.dataset.curve;
      if (B.open.has(id)) B.open.delete(id); else B.open.add(id);
      gtip.hidden = true;
      board();
      return;
    }
    const modeBtn = e.target.closest('[data-curve-mode]');
    if (modeBtn) {
      B.curveAll = modeBtn.dataset.curveMode === '1';
      board();
      return;
    }
    const th = e.target.closest('th[data-key]');
    if (th) toggle(th.dataset.key);
    const link = e.target.closest('[data-extractor]');
    if (link) {
      gtip.hidden = true;
      openSample(link.dataset.extractor, B.corr);
    }
  });
  table.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const th = e.target.closest('th[data-key]'); if (th) { e.preventDefault(); toggle(th.dataset.key); }
  });
})();

/* ---------------- per-task matrix ---------------- */
function heat() {
  const m = B.metric, encs = G.encoders;
  let h = '<thead><tr><th class="left">Task</th>' + encs.map(e => `<th class="v">${esc(e.label).replace(' · ', '<br>')}</th>`).join('') + '<th class="v">Chance</th></tr></thead><tbody>';
  for (const original of G.datasets) {
    const d = resolvedDataset(original);
    const wells = d?.bestScale ? d.resolution.wells : B.resolution === 'benchmark' ? original.counts.wells : original.resolution?.wells;
    const partial = d && B.resolution !== 'benchmark' && !d.resolution.complete;
    h += `<tr class="group"><td colspan="${encs.length + 2}">${esc(DS_LABEL[original.id])}<small>${esc(original.cells.join(' · '))}${wells != null ? ` · ${fmtN(wells)} wells` : ''}${d?.bestScaleFallback ? ' · Original benchmark (resolution sweep in progress)' : ''}${partial ? ` · Partial ${fmtN(d.available)}/${fmtN(d.expected)} scores` : ''}</small></td></tr>`;
    if (!d) {
      h += `<tr><td class="left pending-resolution" colspan="${encs.length + 2}">Resolution evaluation in progress.</td></tr>`;
      continue;
    }
    const sc = d.scores[B.corr];
    for (const t of dsTasks(d)) {
      const ch = m ? t.chance_r1 : t.chance_ap, row = sc[t.id] || {};
      const mx = Math.max(...encs.map(e => row[e.id] ? row[e.id][m] : -Infinity)), dec = 4;
      h += `<tr><td class="left lab">${esc(TASK_LABEL[t.id] || t.id)}<small>${fmtN(t.n)}</small></td>`;
      for (const e of encs) {
        const v = row[e.id];
        if (!v) { h += '<td class="v">–</td>'; continue; }
        // single hue: text colour at alpha 0.03 .. 0.40, from this row's chance level to its best extractor
        const a = 0.03 + 0.37 * (mx > ch ? Math.max(0, Math.min(1, (v[m] - ch) / (mx - ch))) : 0);
        h += `<td class="v${v[m] >= mx - 1e-9 ? ' best' : ''}" style="background:rgba(var(--heat),${a.toFixed(3)})" data-tip="${esc(cellTip(e, d, t, v))}">${v[m].toFixed(dec)}</td>`;
      }
      h += `<td class="v ch">${fmtChance(ch, dec)}</td></tr>`;
    }
  }
  $('#heat-table').innerHTML = h + '</tbody>';
  $('#heat-note').textContent = 'Each row compares extractors on the same task and dataset. Shading runs from chance to the best score in that row. Chance varies across tasks. Hover over a score to see both metrics.' +
    (B.resolution === 'benchmark'
      ? ` For datasets with a completed resolution sweep, Benchmark shows each extractor's best single resolution scale (by mean ${m ? 'Top-1' : 'mAP'} across tasks); unfinished datasets fall back to the original benchmark.`
      : ' ' + resolutionCoverage() + ' Scores at all resolution scales use the same cell-bearing FoVs and wells per dataset.');
}

/* ---------------- shared controls: dataset, correction, metric ---------------- */
function controls() {
  $$('[data-set="ds"]').forEach(g => { g.innerHTML = G.datasets.map(d => `<button type="button" data-v="${esc(d.id)}">${esc(DS_LABEL[d.id])}</button>`).join(''); });
  $$('[data-set="resolution"]').forEach(g => {
    g.innerHTML = RESOLUTIONS.map(([id, label, sub]) => `<button type="button" data-v="${id}">${label}${sub ? `<small>${sub}</small>` : ''}</button>`).join('');
  });
  const sync = () => $$('[data-set] button').forEach(b => b.setAttribute('aria-pressed', String(String(B[b.parentNode.dataset.set]) === b.dataset.v)));
  $$('[data-set]').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = g.dataset.set; B[k] = k === 'metric' ? +b.dataset.v : b.dataset.v;
    sync(); board(); heat();
  }));
  sync();
}

/* ================= feature space: BBBC021 UMAP + static FoV preview ================= */
const TXT = {hintFree: 'Hover to preview a well. Click to pin it or select a class below.', hintPin: 'Select another point to inspect it. Click empty space or press Esc to unpin.',
  pinned: 'Pinned', live: 'Following', all: 'All compounds', dmso: 'DMSO control', other: 'Outside the MoA panel',
  nomoa: 'not in the official MoA panel', negctrl: 'negative control',
  noimg: 'This well is outside the MoA panel, so its image is not bundled with the site.',
  loaderr: 'The image did not load.',
  noreps: 'No other replicate wells', noquery: 'Only wells in the official MoA panel are MoA queries.',
  retnote: '✓ marks the same mechanism of action. The ranking excludes the query compound.'};
// Six hues that pass the all-pairs colour-vision checks on each surface; twelve MoA classes = hue x shape (circle, diamond).
const HUES = {light: ['#3244c5', '#d9818f', '#23690d', '#30c0f8', '#99007a', '#85c814'], dark: ['#1f5dc2', '#e37a55', '#686800', '#2bb1aa', '#ae1173', '#c171f6']};
const MOAS = ['Microtubule stabilizers', 'Microtubule destabilizers', 'Aurora kinase inhibitors', 'Eg5 inhibitors', 'DNA damage', 'DNA replication',
  'Protein synthesis', 'Protein degradation', 'Epithelial', 'Cholesterol-lowering', 'Actin disruptors', 'Kinase inhibitors'];
const BLUES = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
const moaColor = m => HUES[isDark() ? 'dark' : 'light'][MOAS.indexOf(m) % 6];
const moaShape = m => MOAS.indexOf(m) < 6 ? 0 : 1;
// ordinal (weeks) and sequential (dose) ramps: the end nearest the surface still clears it
const rampAt = f => { const d = isDark(); const lo = d ? 10 : 3, hi = d ? 0 : 12; return BLUES[Math.round(lo + (hi - lo) * Math.max(0, Math.min(1, f)))]; };

const S = {enc: 'dinov2', corr: 'ctrl-mad-zca', color: 'moa', showAll: false, cpd: '', focus: null, hover: -1, pin: -1, cur: -1, ch: [true, true, true], gain: 1};
let D = null, N = 0, Q = {}, byPert = new Map(), byCpd = new Map(), weekOf = [], doseRange = [0, 1];
let pos = null, from = null, to = null, anim = 0;

/* image sheets: each holds six wells as grayscale DNA | Actin | Tubulin strips */
const TW = 288, TH = 230, PER = 6;
const sheets = new Map();
function sheet(i) {
  if (sheets.has(i)) { const p = sheets.get(i); sheets.delete(i); sheets.set(i, p); return p; }
  const p = new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => { sheets.delete(i); rej(new Error('sheet')); };
    im.src = 'img/s' + String(i).padStart(3, '0') + '.webp';
  });
  sheets.set(i, p);
  if (sheets.size > 28) sheets.delete(sheets.keys().next().value);
  return p;
}
// Multiply each grayscale channel by its display colour, then add. Avoid pixel
// readback so browsers can also display the bundled sheets from file URLs.
const layer = document.createElement('canvas');
layer.width = TW; layer.height = TH;
const tint = layer.getContext('2d');
const painted = new Map();
async function paint(canvas, img) {
  painted.set(canvas, img);
  const bitmap = await sheet(Math.floor(img / PER));
  if (painted.get(canvas) !== img || !canvas.isConnected) return;
  const x = canvas.getContext('2d');
  x.globalCompositeOperation = 'source-over';
  x.fillStyle = '#000'; x.fillRect(0, 0, TW, TH);
  x.globalCompositeOperation = 'lighter';
  const colors = ['#0000ff', '#ff0000', '#ff9900'];
  S.ch.forEach((on, c) => {
    if (!on) return;
    tint.globalCompositeOperation = 'source-over';
    tint.drawImage(bitmap, c * TW, (img % PER) * TH, TW, TH, 0, 0, TW, TH);
    tint.globalCompositeOperation = 'multiply';
    tint.fillStyle = colors[c]; tint.fillRect(0, 0, TW, TH);
    for (let gain = S.gain; gain > 0; gain -= 1) {
      x.globalAlpha = Math.min(1, gain);
      x.drawImage(layer, 0, 0);
    }
    x.globalAlpha = 1;
  });
}
function repaintAll() {
  for (const [c, img] of painted) {
    if (c.isConnected) paint(c, img).catch(() => {});
    else painted.delete(c);
  }
}

/* UMAP canvas */
const cv = $('#umap'), cx = cv.getContext('2d'), wrap = $('#plotwrap'), tip = $('#tip');
let CW = 0, CH = 0;
const PAD = 22;
const px = i => PAD + pos[2 * i] / 1000 * (CW - 2 * PAD), py = i => PAD + pos[2 * i + 1] / 1000 * (CH - 2 * PAD);
function resize() {
  const r = wrap.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (!r.width) return;
  CW = r.width; CH = r.height; cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr); cx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
}
const visible = i => S.showAll || D.wells[i].img >= 0;
const klass = w => w.moa ? w.moa : w.ctrl ? '~dmso' : '~other';
function lit(i) {
  const w = D.wells[i];
  if (S.cpd && w.cpd !== S.cpd) return false;
  if (S.focus !== null) return (S.color === 'week' ? 'W' + weekOf[i] : klass(w)) === S.focus;
  return true;
}
function style(i) {                                                   // -> [colour, radius, shape]
  const w = D.wells[i], grey = css('--text-3');
  if (S.color === 'week') return [rampAt((weekOf[i] - 1) / 9), w.img >= 0 ? 3.2 : 2.4, 0];
  if (S.color === 'dose') { if (w.ctrl) return [grey, 2.2, 0];
    return [rampAt((Math.log10(w.dose) - doseRange[0]) / (doseRange[1] - doseRange[0])), w.img >= 0 ? 3.4 : 2.4, 0]; }
  if (w.moa) return [moaColor(w.moa), 3.6, moaShape(w.moa)];
  return [grey, w.ctrl ? 2.3 : 1.7, 0];
}
function mark(x, y, r, shape) {
  cx.beginPath();
  if (shape) { const d = r * 1.3; cx.moveTo(x, y - d); cx.lineTo(x + d, y); cx.lineTo(x, y + d); cx.lineTo(x - d, y); cx.closePath(); }
  else cx.arc(x, y, r, 0, 6.2832);
}
let drawQueued = false;
function draw() { if (!D || !pos || !CW || drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; render(); }); }
function label(t, x, y, fill, halo) { cx.lineJoin = 'round'; cx.lineWidth = 3.5; cx.strokeStyle = halo; cx.strokeText(t, x, y); cx.fillStyle = fill; cx.fillText(t, x, y); }
const fmtDose = d => (+d.toPrecision(3)) + ' µM';
function render() {
  const surface = css('--bg'), ink = css('--text'), ink2 = css('--text-2');
  cx.clearRect(0, 0, CW, CH);
  const order = [[], [], []];                                         // context, controls, labelled
  for (let i = 0; i < N; i++) if (visible(i)) { const w = D.wells[i]; order[w.moa ? 2 : w.ctrl ? 1 : 0].push(i); }
  const anyDim = S.cpd || S.focus !== null;
  for (const pass of [false, true]) for (const grp of order) for (const i of grp) {
    const on = lit(i); if (on !== pass && anyDim) continue; if (!anyDim && pass) continue;
    const [c, r, sh] = style(i);
    cx.globalAlpha = on ? (D.wells[i].moa || S.color !== 'moa' ? 0.92 : 0.6) : 0.1;
    mark(px(i), py(i), r, sh); cx.fillStyle = c; cx.fill();
    if (on && r > 3) { cx.lineWidth = 0.8; cx.strokeStyle = surface; cx.stroke(); }
  }
  cx.globalAlpha = 1;
  // selection: dose trajectory, replicate rings, current well
  const s = S.cur;
  if (s >= 0 && visible(s)) {
    const w = D.wells[s];
    if (!w.ctrl) {
      const doses = new Map();
      for (const j of byCpd.get(w.cpd)) if (visible(j)) { const a = doses.get(D.wells[j].dose) || [0, 0, 0]; a[0] += px(j); a[1] += py(j); a[2]++; doses.set(D.wells[j].dose, a); }
      const pts = [...doses].sort((a, b) => a[0] - b[0]).map(([d, a]) => [d, a[0] / a[2], a[1] / a[2]]);
      if (pts.length > 1) {
        cx.beginPath(); pts.forEach((p, k) => k ? cx.lineTo(p[1], p[2]) : cx.moveTo(p[1], p[2]));
        cx.strokeStyle = ink; cx.lineWidth = 1.25; cx.setLineDash([4, 3]); cx.stroke(); cx.setLineDash([]);
        cx.font = '500 10.5px ' + css('--sans'); cx.textAlign = 'left'; cx.textBaseline = 'middle';
        for (const p of pts) { cx.beginPath(); cx.arc(p[1], p[2], 2.2, 0, 6.2832); cx.fillStyle = ink; cx.fill(); }
        const a = pts[0], z = pts[pts.length - 1];
        if (Math.hypot(a[1] - z[1], a[2] - z[2]) > 40) label(fmtDose(a[0]), a[1] + 7, a[2] - 9, ink2, surface);
        if (CW > 420) label(fmtDose(z[0]), z[1] + 7, z[2] - 9, ink2, surface);
      }
      for (const j of byPert.get(w.cpd + '|' + w.dose)) if (j !== s && visible(j)) { cx.beginPath(); cx.arc(px(j), py(j), 6.5, 0, 6.2832); cx.strokeStyle = ink; cx.lineWidth = 1.4; cx.stroke(); }
    }
    const [c, r, sh] = style(s);
    mark(px(s), py(s), r + 1.6, sh); cx.fillStyle = c; cx.fill(); cx.strokeStyle = surface; cx.lineWidth = 1.5; cx.stroke();
    cx.beginPath(); cx.arc(px(s), py(s), 10, 0, 6.2832); cx.strokeStyle = ink; cx.lineWidth = 2; cx.stroke();
  }
  // direct labels at class medians (MoA mode), nudged apart
  if (S.color === 'moa' && !S.cpd && (CW > 420 || S.focus !== null)) {
    cx.font = '600 11.5px ' + css('--sans'); cx.textAlign = 'center'; cx.textBaseline = 'middle';
    const placed = [];
    const meds = MOAS.map(m => { const xs = [], ys = []; for (let i = 0; i < N; i++) if (D.wells[i].moa === m) { xs.push(px(i)); ys.push(py(i)); }
      xs.sort((a, b) => a - b); ys.sort((a, b) => a - b); return [m, xs[xs.length >> 1], ys[ys.length >> 1]]; }).filter(p => p[1] !== undefined).sort((a, b) => a[2] - b[2]);
    for (const [m, x0, y0] of meds) {
      if (S.focus !== null && S.focus !== m) continue;
      const wd = cx.measureText(m).width + 8; let x = Math.max(wd / 2 + 2, Math.min(CW - wd / 2 - 2, x0)), y = Math.max(10, y0 - 13);
      for (let k = 0; k < 8 && placed.some(p => Math.abs(p[0] - x) < (p[2] + wd) / 2 && Math.abs(p[1] - y) < 15); k++) y += 15;
      placed.push([x, y, wd]); label(m, x, y, ink, surface);
    }
  }
}
function setLayout(animate) {
  ++anim;
  to = Float32Array.from(D.umap[S.enc + '|' + S.corr]);
  if (!pos || !animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { pos = Float32Array.from(to); draw(); return; }
  from = Float32Array.from(pos); const t0 = performance.now(), id = anim;
  (function step(now) {
    if (id !== anim) return;
    let f = Math.min(1, (now - t0) / 520); f = f < .5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
    for (let i = 0; i < pos.length; i++) pos[i] = from[i] + (to[i] - from[i]) * f;
    render(); if (f < 1) requestAnimationFrame(step);
  })(t0);
}
function pick(mx, my) {
  let best = -1, bd = 15 * 15;
  for (let i = 0; i < N; i++) if (visible(i)) { const dx = px(i) - mx, dy = py(i) - my; let d = dx * dx + dy * dy; if (!lit(i)) d += 60; if (D.wells[i].img < 0) d += 12;
    if (d < bd) { bd = d; best = i; } }
  return best;
}
let followT = 0;
cv.addEventListener('pointermove', e => {
  if (!D) return; const r = cv.getBoundingClientRect(), i = pick(e.clientX - r.left, e.clientY - r.top);
  if (i !== S.hover) { S.hover = i;
    if (i >= 0) { const w = D.wells[i];
      tip.innerHTML = esc(w.cpd) + (w.ctrl ? '' : ' · ' + fmtDose(w.dose)) + '<small>' + esc(w.moa || (w.ctrl ? TXT.negctrl : TXT.nomoa)) + ' · ' + esc(w.plate) + ' ' + esc(w.pos) + '</small>';
      if (S.pin < 0) { clearTimeout(followT); followT = setTimeout(() => show(i), 45); } }
    cv.style.cursor = i >= 0 ? 'pointer' : 'crosshair';
  }
  tip.hidden = i < 0;
  if (i >= 0) {
    tip.style.left = Math.min(e.clientX - r.left, CW - tip.offsetWidth - 16) + 'px';
    tip.style.top = Math.min(e.clientY - r.top, CH - tip.offsetHeight - 16) + 'px';
  }
});
cv.addEventListener('pointerleave', () => { S.hover = -1; tip.hidden = true; });
cv.addEventListener('click', e => {
  if (!D) return; const r = cv.getBoundingClientRect(), i = pick(e.clientX - r.left, e.clientY - r.top);
  S.pin = (i < 0 || i === S.pin) ? -1 : i; if (i >= 0) show(i); else { pinUI(); draw(); }
});
document.addEventListener('keydown', e => { if (D && e.key === 'Escape' && S.pin >= 0) { S.pin = -1; pinUI(); draw(); } });

/* static viewer beside the map */
let seq = 0, dwell = 0;
function pinUI() {
  const b = $('#v-pin'); b.textContent = S.pin >= 0 ? TXT.pinned : TXT.live; b.classList.toggle('on', S.pin >= 0);
  $('#hint').textContent = S.pin >= 0 ? TXT.hintPin : TXT.hintFree;
}
function tile(i, hit) {
  const w = D.wells[i], b = document.createElement('button'); b.type = 'button'; b.className = 'tile';
  b.title = w.cpd + (w.ctrl ? '' : ' ' + fmtDose(w.dose)) + ' · ' + (w.moa || 'DMSO') + ' · ' + w.plate + ' ' + w.pos;
  const c = document.createElement('canvas'); c.width = TW; c.height = TH; b.appendChild(c);
  const s = document.createElement('span'); s.textContent = hit === undefined ? w.plate.replace(/^Week/, 'W') + ' ' + w.pos : w.cpd + (w.ctrl ? '' : ' ' + (+w.dose.toPrecision(2))); b.appendChild(s);
  if (hit !== undefined) { const m = document.createElement('em'); m.className = hit ? 'ok' : 'no'; m.textContent = hit ? '✓' : '✗'; m.setAttribute('aria-label', hit ? 'same MoA' : 'different MoA'); b.appendChild(m); }
  b.addEventListener('click', () => { S.pin = i; show(i); });
  if (w.img >= 0) paint(c, w.img).catch(() => {});
  return b;
}
function show(i) {
  clearTimeout(followT);
  S.cur = i; const w = D.wells[i], id = ++seq;
  pinUI(); draw();
  $('#v-link').textContent = w.ctrl ? 'Open control in CellViewer ↗' : 'Compare with a control in CellViewer ↗';
  $('#v-title').textContent = w.ctrl ? 'DMSO' : w.cpd + ' · ' + fmtDose(w.dose);
  $('#v-meta').innerHTML =
    `<dt>MoA</dt><dd>${esc(w.moa || (w.ctrl ? TXT.negctrl : TXT.nomoa))}</dd>` +
    `<dt>Plate / well</dt><dd>${esc(w.plate)} / ${esc(w.pos)}</dd>` +
    `<dt>Batch</dt><dd>${esc(w.week)} · MCF7</dd>`;
  const msg = $('#v-msg'); $('#v-tag').textContent = w.img >= 0 ? 'FoV 1 of 4' : '';
  if (w.img < 0) { msg.textContent = TXT.noimg; msg.hidden = false; painted.delete($('#v-canvas')); }
  else { msg.hidden = true; paint($('#v-canvas'), w.img).catch(() => { if (id === seq) { msg.textContent = TXT.loaderr; msg.hidden = false; } }); }
  // strips load after a short dwell so a sweep across the map does not fetch every sheet it crosses
  clearTimeout(dwell);
  const fill = () => {
    if (id !== seq) return;
    for (const canvas of painted.keys()) if (!canvas.isConnected) painted.delete(canvas);
    const reps = (byPert.get(w.cpd + '|' + w.dose) || []).filter(j => j !== i && D.wells[j].img >= 0);
    const R = $('#v-reps'); R.textContent = '';
    $('#v-repn').textContent = w.img < 0 ? '' : reps.length ? reps.length + ' wells' : TXT.noreps;
    reps.slice(0, 10).forEach(j => R.appendChild(tile(j)));
    const q = Q[S.enc + '|' + S.corr].get(i), X = $('#v-ret'); X.textContent = '';
    if (q) { $('#v-ap').textContent = `AP ${q[0].toFixed(3)} · ${q[1]} positives / ${q[2]} candidates`; q[3].forEach(j => X.appendChild(tile(j, D.wells[j].moa === w.moa))); $('#v-retnote').textContent = TXT.retnote; }
    else { $('#v-ap').textContent = ''; $('#v-retnote').textContent = TXT.noquery; }
  };
  if (S.pin === i) fill(); else dwell = setTimeout(fill, 220);
}

/* legend and controls */
function swatch(c, shape) {
  return shape ? `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0.5L11.5 6L6 11.5L0.5 6z" fill="${c}"/></svg>`
               : `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="${c}"/></svg>`;
}
function legend() {
  const L = $('#legend'); L.textContent = '';
  const vis = []; for (let i = 0; i < N; i++) if (visible(i) && (!S.cpd || D.wells[i].cpd === S.cpd)) vis.push(i);
  const add = (key, html, n) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', String(S.focus === key));
    b.innerHTML = html + `<span class="n">${n}</span>`; b.addEventListener('click', () => { S.focus = S.focus === key ? null : key; legend(); draw(); }); L.appendChild(b); };
  if (S.color === 'moa') {
    const n = {}; vis.forEach(i => { const k = klass(D.wells[i]); n[k] = (n[k] || 0) + 1; });
    MOAS.forEach(m => { if (n[m]) add(m, swatch(moaColor(m), moaShape(m)) + esc(m), n[m]); });
    if (n['~dmso']) add('~dmso', swatch(css('--text-3'), 0) + TXT.dmso, n['~dmso']);
    if (n['~other']) add('~other', swatch(css('--text-3'), 0) + TXT.other, n['~other']);
  } else if (S.color === 'week') {
    for (let k = 1; k <= 10; k++) { const n = vis.filter(i => weekOf[i] === k).length; if (n) add('W' + k, swatch(rampAt((k - 1) / 9), 0) + 'Week ' + k, n); }
  } else {
    const stops = Array.from({length: 7}, (_, k) => rampAt(k / 6)).join(',');
    L.innerHTML = `<div class="ramp"><span>${fmtDose(Math.pow(10, doseRange[0]))}</span><i style="background:linear-gradient(to right,${stops})"></i><span>${fmtDose(Math.pow(10, doseRange[1]))}</span><span>· log · ${swatch(css('--text-3'), 0)} DMSO</span></div>`;
  }
}
function fillCompounds() {
  const sel = $('#cpd'), n = new Map();
  for (let i = 0; i < N; i++) if (visible(i) && !D.wells[i].ctrl) n.set(D.wells[i].cpd, (n.get(D.wells[i].cpd) || 0) + 1);
  if (S.cpd && !n.has(S.cpd)) S.cpd = '';
  sel.innerHTML = `<option value="">${TXT.all}</option>` + [...n].sort((a, b) => a[0].localeCompare(b[0], 'en', {sensitivity: 'base'})).map(([c, k]) => `<option value="${esc(c)}">${esc(c)} (${k})</option>`).join('');
  sel.value = S.cpd;
}
function segSync() {
  $$('#corr button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.corr)));
  $$('#color button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === S.color)));
  $('#enc').value = S.enc;
}

function startExplorer(bench) {
  D = bench; N = D.wells.length;
  D.wells.forEach((w, i) => {
    weekOf[i] = +w.week.replace(/\D/g, '');
    const k = w.cpd + '|' + w.dose; (byPert.get(k) || byPert.set(k, []).get(k)).push(i);
    (byCpd.get(w.cpd) || byCpd.set(w.cpd, []).get(w.cpd)).push(i);
  });
  const ld = D.wells.filter(w => !w.ctrl && w.dose > 0).map(w => Math.log10(w.dose)); doseRange = [Math.min(...ld), Math.max(...ld)];
  for (const k in D.moa_queries) Q[k] = new Map(D.moa_queries[k].map(r => [r[0], [r[1], r[2], r[3], r.slice(4)]]));
  if (!D.umap[S.enc + '|' + S.corr]) S.enc = D.encoders[0].id;
  $('#enc').innerHTML = D.encoders.map(e => `<option value="${esc(e.id)}">${esc(e.label)} · ${esc(e.readout)}</option>`).join('');
  $('#enc').addEventListener('change', e => { S.enc = e.target.value; segSync(); setLayout(true); if (S.cur >= 0) show(S.cur); });
  $$('#corr button').forEach(b => b.addEventListener('click', () => { S.corr = b.dataset.v; segSync(); setLayout(true); if (S.cur >= 0) show(S.cur); }));
  $$('#color button').forEach(b => b.addEventListener('click', () => { S.color = b.dataset.v; S.focus = null; segSync(); legend(); draw(); }));
  $('#cpd').addEventListener('change', e => { S.cpd = e.target.value; S.focus = null; legend(); draw(); });
  $('#showall').addEventListener('change', e => { S.showAll = e.target.checked; fillCompounds(); legend(); draw(); });
  $$('#chan button').forEach(b => b.addEventListener('click', () => { const c = +b.dataset.c; S.ch[c] = !S.ch[c]; b.setAttribute('aria-pressed', String(S.ch[c])); repaintAll(); }));
  $('#gain').addEventListener('input', e => { S.gain = +e.target.value; repaintAll(); });
  resize();
  new ResizeObserver(resize).observe(wrap);
  new MutationObserver(() => { legend(); draw(); }).observe(root, {attributes: true, attributeFilter: ['data-theme']});
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { legend(); draw(); });
  openSample(S.enc, S.corr);
}

function openSample(enc, corr) {
  S.enc = enc;
  S.corr = corr;
  if (!D) { loadBench(); return; }
  S.cpd = ''; S.focus = null;
  segSync(); fillCompounds(); legend(); setLayout(false);
  S.pin = D.wells.findIndex(w => w.k === SAMPLE);
  if (S.pin >= 0) show(S.pin);
}
let benchState = 0;
function loadBench() {
  if (benchState) return; benchState = 1;
  const fail = () => { benchState = 0; $('#hint').textContent = 'The feature map did not load (data/bench_data.js is missing; run features/make_site_bundle.py).'; };
  if (window.BENCH_DATA) { startExplorer(window.BENCH_DATA); return; }
  const s = document.createElement('script'); s.src = 'data/bench_data.js';
  s.onload = () => { window.BENCH_DATA ? startExplorer(window.BENCH_DATA) : fail(); }; s.onerror = fail;
  document.head.appendChild(s);
}
/* ---------------- boot ---------------- */
function start(data) {
  G = data.guide;
  if (!G.datasets.some(d => d.id === B.ds)) B.ds = G.datasets[0].id;
  controls(); datasets(); board(); heat();
  function inspectHero(event) {
    const layer = $('.layers [aria-pressed=true]').dataset.layer;
    S.ch = ['DNA', 'Actin', 'Tubulin'].map(c => layer === 'merge' || layer === c);
    $$('#chan button').forEach((btn, i) => btn.setAttribute('aria-pressed', String(S.ch[i])));
    openSample(event.currentTarget.dataset.model || S.enc, S.corr);
  }
  $$('[data-sample]').forEach(link => link.addEventListener('click', inspectHero));
  $('#reset-well').addEventListener('click', () => openSample(S.enc, S.corr));
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      loadBench();
    }, {rootMargin: '350px'});
    observer.observe($('#try'));
  } else loadBench();
}
if (window.SITE_DATA) start(window.SITE_DATA);
else $('#lb-note').textContent = 'data/site_data.js is missing; run features/make_site_bundle.py to generate it.';
})();
