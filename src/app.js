import { generateWorld } from './generate.js';
import { renderMap, BIOME_LABELS, legendSymbol } from './render.js';
import { parseUwp, describe } from './uwp.js';
import { buildSolidModel, createSolidView } from './solid.js';
import { encodeGif } from './gif.js';
import { buildEcology, ecologyMarkdown, coverageText, terrainLabel } from './fauna.js';
import { makeNaturalSampler, makeHexSampler, rasterEquirect, rasterNet } from './texture.js';

const $ = (id) => document.getElementById(id);
const form = $('controls');
const mapEl = $('map');
const tooltip = $('tooltip');

const SYMBOL_LABELS = {
  mountain: 'Mountains', rough: 'Rough / hills', volcano: 'Volcano', crater: 'Crater', rift: 'Rift / canyon',
  river: 'River', outpost: 'Outpost', town: 'Town', city: 'City', megacity: 'Megacity', dome: 'Domed settlement',
  capital: 'Capital', starport: 'Starport (class)', naval: 'Naval base', scout: 'Scout base',
};

let current = null;
let solidView = null;

function randomSeed() {
  const words = ['amber', 'basalt', 'cinder', 'drift', 'ember', 'flint', 'gale', 'halo', 'iris', 'jade', 'kestrel', 'lumen', 'mica', 'nadir', 'onyx', 'pyre', 'quill', 'rime', 'sable', 'tarn', 'umbra', 'vale', 'wisp', 'zenith'];
  const w = words[Math.floor(Math.random() * words.length)];
  return `${w}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

function readForm() {
  return {
    name: $('name').value.trim(),
    uwp: $('uwp').value.trim(),
    seed: $('seed').value.trim() || randomSeed(),
    naval: $('naval').checked,
    scout: $('scout').checked,
    climate: $('climate').value,
    projection: form.querySelector('input[name=projection]:checked').value,
    scale: form.querySelector('input[name=scale]:checked').value,
    style: form.querySelector('input[name=style]:checked').value,
    shape: form.querySelector('input[name=shape]:checked').value,
  };
}

function writeForm(s) {
  if (s.name !== undefined) $('name').value = s.name;
  if (s.uwp) $('uwp').value = s.uwp;
  if (s.seed) $('seed').value = s.seed;
  $('naval').checked = !!s.naval;
  $('scout').checked = !!s.scout;
  if (s.climate) $('climate').value = s.climate;
  if (s.projection) form.querySelector(`input[name=projection][value=${s.projection}]`).checked = true;
  if (s.scale) form.querySelector(`input[name=scale][value=${s.scale}]`).checked = true;
  if (s.style) form.querySelector(`input[name=style][value=${s.style}]`).checked = true;
  if (s.shape) form.querySelector(`input[name=shape][value=${s.shape}]`).checked = true;
  syncShapeControl();
}

function syncShapeControl() {
  $('shape-field').hidden = form.querySelector('input[name=projection]:checked').value !== 'solid';
}

function stateFromUrl() {
  const q = new URLSearchParams(location.search);
  if (!q.has('uwp')) return null;
  return {
    name: q.get('name') || '',
    uwp: q.get('uwp'),
    seed: q.get('seed') || '',
    naval: q.get('bases')?.includes('N'),
    scout: q.get('bases')?.includes('S'),
    climate: q.get('climate') || 'auto',
    projection: q.get('proj') || 'icosa',
    scale: q.get('scale') || 'traveller',
    style: q.get('style') || 'hex',
    shape: q.get('shape') || 'icosahedron',
  };
}

function urlFor(s) {
  const q = new URLSearchParams();
  if (s.name) q.set('name', s.name);
  q.set('uwp', s.uwp);
  q.set('seed', s.seed);
  const bases = (s.naval ? 'N' : '') + (s.scout ? 'S' : '');
  if (bases) q.set('bases', bases);
  if (s.climate !== 'auto') q.set('climate', s.climate);
  if (s.projection !== 'icosa') q.set('proj', s.projection);
  if (s.scale !== 'traveller') q.set('scale', s.scale);
  if (s.style && s.style !== 'hex') q.set('style', s.style);
  if (s.projection === 'solid' && s.shape && s.shape !== 'icosahedron') q.set('shape', s.shape);
  return `${location.pathname}?${q}`;
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function renderDetails(world, state) {
  const rows = describe(world.uwp).map(([k, d, v]) => `<tr><td class="k">${k}</td><td class="d">${d}</td><td>${escapeHtml(v)}</td></tr>`).join('');
  const codes = world.profile.codes.map((c) => `<span>${c}</span>`).join('') || '<em>none</em>';
  const feats = world.features.map((f) => `<li>${f.label}</li>`).join('');
  const notes = [];
  notes.push(`Climate: ${world.profile.climate}${state.climate === 'auto' ? ' (rolled)' : ''}`);
  if (world.uwp.size === 0) notes.push('Asteroid belt: map shows one representative planetoid');
  if (world.profile.tainted) notes.push('Tainted atmosphere: off-colour native vegetation');
  if (world.profile.fluidOceans) notes.push('Oceans are not water');
  if (world.profile.habitableBand === 'high') notes.push('Dense lowland air: settlements cling to highlands');
  if (world.profile.habitableBand === 'low') notes.push('Thin upland air: settlements crowd the deep basins');
  if (world.profile.domes) notes.push(world.uwp.tech >= 5 ? 'Settlements are domed' : 'Hostile air, too low-tech for domes');
  if (world.profile.oddity) notes.push(`Unusual: ${world.profile.oddity.replace('-', ' ')}`);
  notes.push(`${world.plates} tectonic plates`);
  $('details').innerHTML = `
    <table>${rows}</table>
    <h3>Trade codes</h3><div class="codes">${codes}</div>
    <h3>Notable features</h3><ul>${feats}</ul>
    <h3>Notes</h3><ul>${notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`;
}

function renderLegend(out) {
  const order = Object.keys(BIOME_LABELS);
  const biomes = order.filter((b) => out.usedBiomes.includes(b))
    .map((b) => `<span class="item"><span class="swatch" style="background:${out.palette[b]}"></span>${BIOME_LABELS[b]}</span>`);
  const symOrder = Object.keys(SYMBOL_LABELS);
  const syms = symOrder.filter((s) => out.usedSymbols.includes(s))
    .map((s) => `<span class="item"><svg viewBox="0 0 22 22">${legendSymbol(s)}</svg>${SYMBOL_LABELS[s]}</span>`);
  $('legend').innerHTML = biomes.concat(syms).join('');
}

function dmText(v) {
  return v > 0 ? `+${v}` : v < 0 ? `${v}` : '—';
}

function renderEcology(eco, state, uwp) {
  const title = `${escapeHtml(state.name || 'Unnamed world')} (${uwp.code})`;
  const notes = eco.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('');
  if (eco.life === 'none') {
    $('ecology').innerHTML = `<h2>Animal encounters</h2><ul class="eco-notes">${notes}</ul>`;
    return;
  }
  const tables = eco.tables.map((t) => {
    const rows = t.rows.map((r) => (r.kind === 'event'
      ? `<tr class="event"><td>${r.die}</td><td colspan="7">Event</td></tr>`
      : `<tr class="cat-${r.category[0].toLowerCase()}"><td>${r.die}</td><td>${escapeHtml(r.name)}</td><td>${r.weight.toLocaleString()} kg</td><td>${r.hits[0]}/${r.hits[1]}</td><td>${r.armor}</td><td>${r.wounds} ${r.weapons}</td><td class="codes">${r.codes}</td><td>${r.edible ? `${r.meat.toLocaleString()} kg` : '—'}</td></tr>`)).join('');
    return `<article class="eco-table" data-terrain="${t.key}">
      <header><h3>${t.label} <span>${escapeHtml(t.equiv)}</span></h3><span class="eco-meta">${t.dice}D · type ${dmText(t.typeDm)} · size ${dmText(t.sizeDm)}</span></header>
      <p class="eco-cover">${escapeHtml(coverageText(t))}</p>
      <table><thead><tr><th>Die</th><th>Animal</th><th>Weight</th><th>Hits</th><th>Armor</th><th>Wounds &amp; weapons</th><th>Behaviour</th><th>Meat</th></tr></thead><tbody>${rows}</tbody></table>
    </article>`;
  }).join('');
  $('ecology').innerHTML = `
    <h2>Animal encounters <span class="eco-world">${title}</span></h2>
    <ul class="eco-notes">${notes}
      <li>Check twice a day (travelling and halted): an encounter occurs on 5–6 on 1D.</li>
      <li>World DMs: special attributes ${dmText(eco.dms.attributes)}, animal size ${dmText(eco.dms.size)}.</li></ul>
    <div class="eco-grid">${tables}</div>
    <p class="eco-source">${escapeHtml(eco.source)}. Herbivores list flee before attack (F A S); 0 means a special case (surprise, numbers, if possible).</p>`;
}

function draw(state) {
  $('error').textContent = '';
  let uwp;
  try {
    uwp = parseUwp(state.uwp);
  } catch (e) {
    $('error').textContent = e.message;
    return;
  }
  mapEl.classList.add('busy');
  setTimeout(() => {
    const t0 = performance.now();
    const cache = worldCache(uwp, state);
    const world = cache.world;
    const natural = state.style === 'natural';
    if (solidView) { solidView.destroy(); solidView = null; }
    let out;
    if (state.projection === 'solid') {
      const model = buildSolidModel(world, state.scale, state.style);
      mapEl.innerHTML = '';
      const viewOpts = { shape: state.shape };
      if (state.shape === 'globe') {
        viewOpts.globeTex = natural ? naturalEquirect(cache) : hexEquirect(cache, model, state.scale);
      } else if (natural) {
        const net = naturalNet(cache);
        viewOpts.netCanvas = net.canvas;
        viewOpts.netPxPerUnit = net.raster.pxPerUnit;
      }
      solidView = createSolidView(mapEl, model, viewOpts);
      out = { svg: null, hover: null, usedBiomes: model.usedBiomes, usedSymbols: model.usedSymbols, palette: model.palette };
    } else {
      out = renderMap(world, { projection: state.projection, scale: state.scale, style: state.style, background: natural ? background(cache, state.projection) : null });
      mapEl.innerHTML = out.svg;
    }
    mapEl.classList.remove('busy');
    current = { world, out, state, ecology: cache.ecology };
    $('map-title').textContent = state.name || 'Unnamed world';
    $('map-meta').textContent = `${uwp.code}  ${world.profile.codes.join(' ')}  ·  seed ${state.seed}  ·  ${Math.round(performance.now() - t0)} ms`;
    renderDetails(world, state);
    renderLegend(out);
    renderEcology(cache.ecology, state, uwp);
    $('export-gif').disabled = !solidView;
    $('export-gif').title = solidView ? 'Rotating GIF of the 3D solid' : 'Switch to Solid (3D) to export a GIF';
    history.replaceState(null, '', urlFor(state));
  }, 10);
}

let cacheEntry = null;

function worldCache(uwp, state) {
  const key = [uwp.code, state.seed, state.climate, state.naval, state.scout].join('|');
  if (!cacheEntry || cacheEntry.key !== key) {
    const world = generateWorld(uwp, state.seed, { climate: state.climate, naval: state.naval, scout: state.scout });
    cacheEntry = { key, world, hexEq: {}, ecology: buildEcology(world) };
  }
  return cacheEntry;
}

function rasterCanvas(r) {
  const c = document.createElement('canvas');
  c.width = r.width;
  c.height = r.height;
  c.getContext('2d').putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
  return c;
}

function naturalSampler(cache) {
  if (!cache.sampler) cache.sampler = makeNaturalSampler(cache.world);
  return cache.sampler;
}

function naturalEquirect(cache) {
  if (!cache.eq) cache.eq = rasterEquirect(naturalSampler(cache), 1600);
  return cache.eq;
}

function naturalNet(cache) {
  if (!cache.net) {
    const raster = rasterNet(naturalSampler(cache), 360);
    cache.net = { raster, canvas: rasterCanvas(raster) };
  }
  return cache.net;
}

function hexEquirect(cache, model, scale) {
  if (!cache.hexEq[scale]) cache.hexEq[scale] = rasterEquirect(makeHexSampler(cache.world, model.dg, model.info), 1600);
  return cache.hexEq[scale];
}

function background(cache, projection) {
  if (projection === 'icosa') {
    const net = naturalNet(cache);
    if (!net.url) net.url = net.canvas.toDataURL('image/png');
    return { href: net.url, width: net.raster.width, height: net.raster.height, pxPerUnit: net.raster.pxPerUnit };
  }
  if (!cache.eqUrl) cache.eqUrl = rasterCanvas(naturalEquirect(cache)).toDataURL('image/png');
  return { href: cache.eqUrl };
}

function hoverText(world, info) {
  const c = info.center;
  const cells = world.cells;
  const lat = (cells.lat[c] * 180) / Math.PI;
  const parts = [`<strong>${BIOME_LABELS[info.biome] || info.biome}</strong>`];
  if (cells.water[c]) parts.push(`Depth: ${Math.round(-cells.height[c] * 100)}%`);
  else parts.push(`Elevation: ${Math.round(cells.height[c] * 100)}%`);
  parts.push(`Mean temp: ${Math.round(cells.temp[c])} °C`);
  parts.push(`Latitude: ${Math.abs(Math.round(lat))}° ${lat >= 0 ? 'N' : 'S'}`);
  const eco = current?.ecology;
  if (eco && eco.life !== 'none') parts.push(`Encounters: ${terrainLabel(eco.terrain[c])}`);
  return parts.join('<br>');
}

mapEl.addEventListener('mousemove', (ev) => {
  if (!current || ev.buttons) { tooltip.hidden = true; return; }
  let info = null;
  if (solidView) {
    info = solidView.hitTest(ev.clientX, ev.clientY);
  } else {
    const el = ev.target.closest('.hex');
    if (el) info = current.out.hover[+el.dataset.c];
  }
  if (!info) { tooltip.hidden = true; return; }
  tooltip.innerHTML = hoverText(current.world, info);
  tooltip.hidden = false;
  const pad = 14;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  const r = tooltip.getBoundingClientRect();
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
});
mapEl.addEventListener('mouseleave', () => { tooltip.hidden = true; });

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const s = readForm();
  writeForm(s);
  draw(s);
});

form.addEventListener('change', (ev) => {
  if (ev.target.name === 'projection') syncShapeControl();
  if (ev.target.name === 'projection' || ev.target.name === 'scale' || ev.target.name === 'style' || ev.target.name === 'shape' || ['naval', 'scout', 'climate'].includes(ev.target.id)) {
    draw(readForm());
  }
});

$('dice').addEventListener('click', () => {
  $('seed').value = randomSeed();
  draw(readForm());
});

function fileBase() {
  const s = current?.state;
  return (s?.name || s?.uwp || 'world').replace(/[^\w-]+/g, '_');
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('export-svg').addEventListener('click', () => {
  if (!current) return;
  const natural = current.state.style === 'natural';
  const svg = current.out.svg || renderMap(current.world, {
    projection: 'icosa',
    scale: current.state.scale,
    style: current.state.style,
    background: natural ? background(cacheEntry, 'icosa') : null,
  }).svg;
  download(new Blob([svg], { type: 'image/svg+xml' }), `${fileBase()}.svg`);
});

$('export-png').addEventListener('click', () => {
  if (!current) return;
  if (solidView) {
    solidView.canvas.toBlob((b) => download(b, `${fileBase()}.png`), 'image/png');
    return;
  }
  const svgEl = mapEl.querySelector('svg');
  const vb = svgEl.viewBox.baseVal;
  const scale = 2400 / vb.width;
  const img = new Image();
  const url = URL.createObjectURL(new Blob([current.out.svg], { type: 'image/svg+xml' }));
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vb.width * scale);
    canvas.height = Math.round(vb.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob((b) => download(b, `${fileBase()}.png`), 'image/png');
  };
  img.src = url;
});

$('export-gif').addEventListener('click', async () => {
  if (!solidView) return;
  const btn = $('export-gif');
  const view = solidView;
  btn.disabled = true;
  try {
    const frames = await view.renderFrames({
      size: 480,
      frames: 60,
      onProgress: (p) => { btn.textContent = `Frames ${Math.round(p * 100)}%`; },
    });
    const bytes = await encodeGif(frames, 480, 480, {
      delayCs: 10,
      onProgress: (p) => { btn.textContent = `Encoding ${Math.round(p * 100)}%`; },
    });
    download(new Blob([bytes], { type: 'image/gif' }), `${fileBase()}.gif`);
  } catch (e) {
    $('error').textContent = `GIF export failed: ${e.message}`;
  } finally {
    btn.textContent = 'GIF';
    btn.disabled = !solidView;
  }
});

$('export-eco').addEventListener('click', () => {
  if (!current) return;
  const s = current.state;
  const md = ecologyMarkdown(current.ecology, `${s.name || 'Unnamed world'} (${current.world.uwp.code}), seed ${s.seed}`);
  download(new Blob([md], { type: 'text/markdown' }), `${fileBase()}-encounters.md`);
});

$('share').addEventListener('click', async () => {
  if (!current) return;
  const link = location.origin + urlFor(current.state);
  try {
    await navigator.clipboard.writeText(link);
    $('share').textContent = 'Copied';
  } catch {
    $('share').textContent = 'Copy failed';
  }
  setTimeout(() => { $('share').textContent = 'Copy link'; }, 1500);
});

const initial = stateFromUrl() || { uwp: 'A788899-C', seed: randomSeed(), climate: 'auto', projection: 'icosa', scale: 'traveller', style: 'hex', shape: 'icosahedron' };
writeForm(initial);
draw(readForm());
