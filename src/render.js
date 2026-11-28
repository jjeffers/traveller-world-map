import { kmPerHex, fmtKm, scaleBarSvg, worldRadiusKm, ICOSA_EDGE_ARC } from './scale.js';
import { buildGeodesic, FACES, NET_WIDTH, NET_HEIGHT, projectToNet, latLon, fromLatLon, normalize, cross, dot, faceOf } from './geodesic.js';

const ICOSA_EDGE_ANGLE = Math.atan(2);

const BASE_COLORS = {
  ocean: '#2f5f8f',
  shallows: '#4f86b5',
  seaice: '#dce7ee',
  ice: '#f2f6f8',
  tundra: '#a9b39a',
  plains: '#c7c08a',
  grassland: '#9cbf6a',
  forest: '#4f8a4a',
  jungle: '#2f6b3a',
  swamp: '#6b7d4e',
  desert: '#e0c58c',
  saltflat: '#ece6d6',
  dustsea: '#b9a88e',
  barren: '#9c8f80',
  mountain: '#8a7560',
  farmland: '#d3cf7a',
  wasteland: '#7c6d6a',
  urban: '#9a8f99',
};

export const BIOME_LABELS = {
  ocean: 'Ocean', shallows: 'Shallows / lake', seaice: 'Frozen sea', ice: 'Ice / glacier', tundra: 'Tundra',
  plains: 'Plains / scrub', grassland: 'Grassland', forest: 'Forest', jungle: 'Jungle', swamp: 'Swamp / marsh',
  desert: 'Desert', saltflat: 'Salt flat', dustsea: 'Dust sea', barren: 'Barren rock', mountain: 'Mountains',
  farmland: 'Farmland', wasteland: 'Industrial waste', urban: 'Urban sprawl',
};

export const WATER = new Set(['ocean', 'shallows', 'seaice']);

function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function hsl(h, s, l) {
  return `hsl(${((h % 360) + 360) % 360.0} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
}

function shift(hex, dh = 0, ds = 0, dl = 0) {
  const [h, s, l] = hexToHsl(hex);
  return hsl(h + dh, Math.max(0, Math.min(1, s + ds)), Math.max(0, Math.min(1, l + dl)));
}

export function paletteFor(profile) {
  const pal = { ...BASE_COLORS };
  const a = profile.uwp.atmosphere;
  if (profile.vacuum) {
    pal.barren = '#8f8b86';
    pal.mountain = '#6f6b66';
    pal.dustsea = '#a7a29a';
  }
  if (profile.tainted) {
    for (const k of ['forest', 'jungle', 'grassland', 'swamp', 'farmland']) pal[k] = shift(BASE_COLORS[k], 55, 0, 0);
  }
  if (profile.exotic || a === 15) {
    for (const k of ['barren', 'mountain', 'swamp', 'plains']) pal[k] = shift(BASE_COLORS[k], 200, 0.15, 0);
    pal.ocean = '#4a3f7a';
    pal.shallows = '#6a5c9e';
  }
  if (profile.hostile) {
    pal.barren = '#a08a52';
    pal.mountain = '#7a5c3a';
    pal.swamp = '#8a8a3a';
    pal.ocean = '#7d8b2e';
    pal.shallows = '#a3ad46';
  }
  if (profile.fluidOceans && !profile.hostile && !profile.exotic) {
    pal.ocean = '#5c4b35';
    pal.shallows = '#7c6a50';
  }
  if (profile.climate === 'roasting') {
    pal.barren = shift(pal.barren.startsWith('#') ? pal.barren : BASE_COLORS.barren, -15, 0.15, 0.02);
  }
  return pal;
}

function tangentBasis(p) {
  const ref = Math.abs(p[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = normalize(cross(p, ref));
  const v = cross(p, u);
  return [u, v];
}

function offsetPoint(p, u, v, ang, r) {
  const c = Math.cos(ang) * r, s = Math.sin(ang) * r;
  return normalize([p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]);
}

function classify(world, p, spacing) {
  const { grid, cells } = world;
  const [u, v] = tangentBasis(p);
  const votes = {};
  const samples = [grid.nearest(p)];
  for (let k = 0; k < 6; k++) samples.push(grid.nearest(offsetPoint(p, u, v, (k * Math.PI) / 3, spacing * 0.38)));
  for (const c of samples) votes[cells.biome[c]] = (votes[cells.biome[c]] || 0) + 1;
  let waterVotes = 0;
  for (const k of Object.keys(votes)) if (WATER.has(k)) waterVotes += votes[k];
  const centerBiome = cells.biome[samples[0]];
  let biome;
  if (waterVotes >= 4 || (waterVotes >= 3 && WATER.has(centerBiome))) {
    biome = (votes.seaice || 0) * 2 >= waterVotes ? 'seaice' : (votes.ocean || 0) >= (votes.shallows || 0) ? 'ocean' : 'shallows';
  } else if ((votes.urban || 0) >= 2) {
    biome = 'urban';
  } else if ((votes.mountain || 0) >= 3) {
    biome = 'mountain';
  } else {
    let best = null, bv = -1;
    for (const [k, n] of Object.entries(votes)) {
      if (WATER.has(k)) continue;
      const score = n + (k === centerBiome ? 0.5 : 0);
      if (score > bv) { bv = score; best = k; }
    }
    biome = best;
  }
  return { biome, center: samples[0], rough: (votes.mountain || 0) >= 2 && biome !== 'mountain' };
}

export function displayFrequency(world, scale) {
  const size = Math.max(1, world.uwp.size);
  if (scale === 'detail') return Math.max(6, size * 3);
  return Math.max(2, size);
}

export function buildIcosaDisplay(world, nd) {
  const dg = buildGeodesic(nd);
  const spacing = ICOSA_EDGE_ANGLE / nd;
  const info = [];
  for (let i = 0; i < dg.count; i++) info.push(classify(world, dg.pos(i), spacing));
  return { dg, info, spacing };
}

function buildFlatDisplay(world, nd) {
  const cols = 5 * nd;
  const rows = Math.max(3, Math.round(cols / Math.sqrt(3)));
  const spacing = (2 * Math.PI) / cols;
  const cellsOut = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lon = ((c + 0.5 + (r % 2 ? 0.5 : 0)) / cols) * 2 * Math.PI - Math.PI;
      const lat = Math.PI / 2 - ((r + 0.5) / rows) * Math.PI;
      const p = fromLatLon(lat, lon);
      const sp = spacing * Math.max(0.35, Math.cos(lat));
      cellsOut.push({ r, c, lat, lon, p, ...classify(world, p, sp) });
    }
  }
  function nearest(p) {
    const [lat, lon] = latLon(p);
    const r0 = Math.round(((Math.PI / 2 - lat) / Math.PI) * rows - 0.5);
    let best = 0, bd = -2;
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      if (r < 0 || r >= rows) continue;
      const c0 = Math.round(((lon + Math.PI) / (2 * Math.PI)) * cols - 0.5 - (r % 2 ? 0.5 : 0));
      for (let c = c0 - 1; c <= c0 + 1; c++) {
        const cc = ((c % cols) + cols) % cols;
        const idx = r * cols + cc;
        const d = dot(p, cellsOut[idx].p);
        if (d > bd) { bd = d; best = idx; }
      }
    }
    return best;
  }
  return { cols, rows, cells: cellsOut, nearest, spacing };
}

export function forceLandUnderSites(world, info, nearest) {
  const { grid, cells } = world;
  const sites = world.settlements.map((s) => s.cell).concat(world.extras.map((e) => e.cell));
  for (const c of world.marks.volcano) if (!cells.water[c]) sites.push(c);
  for (const c of sites) {
    if (cells.water[c]) continue;
    const id = nearest(grid.pos(c));
    if (WATER.has(info[id].biome)) info[id].biome = cells.biome[c] === 'urban' ? 'plains' : cells.biome[c];
  }
}

function hexPoints(x, y, r) {
  let s = '';
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - 90);
    s += `${(x + r * Math.cos(a)).toFixed(2)},${(y + r * Math.sin(a)).toFixed(2)} `;
  }
  return s.trim();
}

function f2(n) { return n.toFixed(2); }

function symbol(kind, x, y, r, extra = {}) {
  const s = r;
  switch (kind) {
    case 'mountain':
      return `<path class="sym-mtn" d="M${f2(x - 0.55 * s)} ${f2(y + 0.3 * s)} L${f2(x - 0.15 * s)} ${f2(y - 0.35 * s)} L${f2(x + 0.1 * s)} ${f2(y + 0.05 * s)} L${f2(x + 0.3 * s)} ${f2(y - 0.2 * s)} L${f2(x + 0.6 * s)} ${f2(y + 0.3 * s)}"/>`;
    case 'rough':
      return `<path class="sym-rough" d="M${f2(x - 0.4 * s)} ${f2(y + 0.2 * s)} L${f2(x - 0.15 * s)} ${f2(y - 0.15 * s)} L${f2(x + 0.1 * s)} ${f2(y + 0.2 * s)}"/>`;
    case 'volcano':
      return `<g class="sym-volcano"><path d="M${f2(x - 0.55 * s)} ${f2(y + 0.4 * s)} L${f2(x - 0.15 * s)} ${f2(y - 0.3 * s)} L${f2(x + 0.15 * s)} ${f2(y - 0.3 * s)} L${f2(x + 0.55 * s)} ${f2(y + 0.4 * s)} Z"/><circle cx="${f2(x)}" cy="${f2(y - 0.42 * s)}" r="${f2(0.14 * s)}"/></g>`;
    case 'crater':
      return `<circle class="sym-crater" cx="${f2(x)}" cy="${f2(y)}" r="${f2(0.45 * s)}"/>`;
    case 'outpost':
      return `<circle class="sym-outpost" cx="${f2(x)}" cy="${f2(y)}" r="${f2(0.22 * s)}"/>`;
    case 'town':
      return `<circle class="sym-town" cx="${f2(x)}" cy="${f2(y)}" r="${f2(0.24 * s)}"/>`;
    case 'city':
      return `<circle class="sym-city" cx="${f2(x)}" cy="${f2(y)}" r="${f2(0.36 * s)}"/>`;
    case 'megacity':
      return `<rect class="sym-city" x="${f2(x - 0.42 * s)}" y="${f2(y - 0.42 * s)}" width="${f2(0.84 * s)}" height="${f2(0.84 * s)}"/>`;
    case 'dome':
      return `<path class="sym-dome" d="M${f2(x - 0.4 * s)} ${f2(y + 0.2 * s)} A${f2(0.4 * s)} ${f2(0.4 * s)} 0 0 1 ${f2(x + 0.4 * s)} ${f2(y + 0.2 * s)} Z"/>`;
    case 'capital':
      return `<circle class="sym-capital" cx="${f2(x)}" cy="${f2(y)}" r="${f2(0.58 * s)}"/>`;
    case 'starport': {
      const t = `<rect class="sym-port" x="${f2(x - 0.4 * s)}" y="${f2(y - 0.4 * s)}" width="${f2(0.8 * s)}" height="${f2(0.8 * s)}"/><text class="sym-port-t" x="${f2(x)}" y="${f2(y + 0.22 * s)}" font-size="${f2(0.62 * s)}">${extra.grade}</text>`;
      const ring = extra.highport ? `<ellipse class="sym-highport" cx="${f2(x)}" cy="${f2(y)}" rx="${f2(0.8 * s)}" ry="${f2(0.32 * s)}"/>` : '';
      return `<g>${ring}${t}</g>`;
    }
    case 'naval': {
      let d = '';
      for (let k = 0; k < 10; k++) {
        const a = (Math.PI / 5) * k - Math.PI / 2;
        const rr = k % 2 ? 0.2 * s : 0.48 * s;
        d += `${k ? 'L' : 'M'}${f2(x + rr * Math.cos(a))} ${f2(y + rr * Math.sin(a))} `;
      }
      return `<path class="sym-naval" d="${d}Z"/>`;
    }
    case 'scout':
      return `<path class="sym-scout" d="M${f2(x)} ${f2(y - 0.45 * s)} L${f2(x + 0.42 * s)} ${f2(y + 0.35 * s)} L${f2(x - 0.42 * s)} ${f2(y + 0.35 * s)} Z"/>`;
    default:
      return '';
  }
}

function riverSegments(world, project, breakDist) {
  const { cells, grid, riverThreshold } = world;
  const buckets = [[], [], []];
  for (let c = 0; c < grid.count; c++) {
    if (!cells.river[c]) continue;
    const d = cells.downhill[c];
    if (d < 0) continue;
    const a = project(grid.pos(c));
    const b = project(grid.pos(d));
    if (!a || !b) continue;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > breakDist) continue;
    const ratio = cells.flow[c] / riverThreshold;
    const k = ratio > 8 ? 2 : ratio > 3 ? 1 : 0;
    buckets[k].push(`M${f2(a[0])} ${f2(a[1])}L${f2(b[0])} ${f2(b[1])}`);
  }
  return buckets;
}

export function renderMap(world, opts = {}) {
  const projection = opts.projection || 'icosa';
  const scale = opts.scale || 'traveller';
  const nd = displayFrequency(world, scale);
  const pal = paletteFor(world.profile);
  const S = 200;
  const parts = [];
  const symbols = [];
  const labels = [];
  const hover = [];
  const usedBiomes = new Set();
  const usedSymbols = new Set();
  let width, height, project, nearestDisplay, displayPos, hexR, breakDist;
  const natural = opts.style === 'natural' && opts.background;
  const fillFor = (b) => (natural ? 'transparent' : pal[b]);
  const reliefGlyphs = !natural;

  if (projection === 'icosa') {
    const { dg, info } = buildIcosaDisplay(world, nd);
    forceLandUnderSites(world, info, (p) => dg.nearest(p));
    width = NET_WIDTH * S;
    height = NET_HEIGHT * S;
    const d = S / nd;
    hexR = d / Math.sqrt(3);
    parts.push('<defs>');
    FACES.forEach((f, i) => {
      const pts = f.net.map(([x, y]) => `${f2(x * S)},${f2(y * S)}`).join(' ');
      parts.push(`<clipPath id="face${i}"><polygon points="${pts}"/></clipPath>`);
    });
    parts.push('</defs>');
    if (natural) parts.push(`<image href="${opts.background.href}" x="0" y="0" width="${f2((opts.background.width / opts.background.pxPerUnit) * S)}" height="${f2((opts.background.height / opts.background.pxPerUnit) * S)}" preserveAspectRatio="none"/>`);
    FACES.forEach((f, fi) => {
      parts.push(`<g clip-path="url(#face${fi})">`);
      const ids = dg.faceIds[fi];
      for (let i = 0; i <= nd; i++) {
        for (let j = 0; j <= nd - i; j++) {
          const id = ids[dg.latticeIndex(i, j)];
          const wa = (nd - i - j) / nd, wb = i / nd, wc = j / nd;
          const x = (wa * f.net[0][0] + wb * f.net[1][0] + wc * f.net[2][0]) * S;
          const y = (wa * f.net[0][1] + wb * f.net[1][1] + wc * f.net[2][1]) * S;
          const b = info[id].biome;
          usedBiomes.add(b);
          parts.push(`<polygon class="hex" data-c="${id}" points="${hexPoints(x, y, hexR)}" fill="${fillFor(b)}"/>`);
        }
      }
      parts.push('</g>');
    });
    project = (p) => {
      const { xy } = projectToNet(p);
      return [xy[0] * S, xy[1] * S];
    };
    nearestDisplay = (p) => dg.nearest(p);
    displayPos = (id) => project(dg.pos(id));
    for (let id = 0; id < dg.count; id++) {
      hover[id] = info[id];
      if (!reliefGlyphs) continue;
      if (info[id].biome === 'mountain') { symbols.push(symbol('mountain', ...displayPos(id), hexR)); usedSymbols.add('mountain'); }
      else if (info[id].rough) { symbols.push(symbol('rough', ...displayPos(id), hexR)); usedSymbols.add('rough'); }
    }
    breakDist = (S / world.grid.n) * 3;
    const tri = FACES.map((f) => `<polygon class="face" points="${f.net.map(([x, y]) => `${f2(x * S)},${f2(y * S)}`).join(' ')}"/>`);
    parts.push('<g class="rivers-slot"></g>');
    parts.push(...tri);
  } else {
    const flat = buildFlatDisplay(world, nd);
    forceLandUnderSites(world, flat.cells, (p) => flat.nearest(p));
    const w = S * 5.5 / flat.cols;
    hexR = w / Math.sqrt(3);
    const rowH = w * Math.sqrt(3) / 2;
    width = flat.cols * w + w / 2;
    height = flat.rows * rowH + hexR / 2;
    const pos = (cell) => [(cell.c + 0.5 + (cell.r % 2 ? 0.5 : 0)) * w, cell.r * rowH + hexR];
    if (natural) parts.push(`<image href="${opts.background.href}" x="${f2(w / 4)}" y="${f2(hexR - rowH / 2)}" width="${f2(flat.cols * w)}" height="${f2(flat.rows * rowH)}" preserveAspectRatio="none"/>`);
    flat.cells.forEach((cell, id) => {
      const [x, y] = pos(cell);
      usedBiomes.add(cell.biome);
      parts.push(`<polygon class="hex" data-c="${id}" points="${hexPoints(x, y, hexR)}" fill="${fillFor(cell.biome)}"/>`);
      hover[id] = cell;
    });
    project = (p) => {
      const [lat, lon] = latLon(p);
      const x = ((lon + Math.PI) / (2 * Math.PI)) * flat.cols * w + w / 2 * 0.5;
      const y = ((Math.PI / 2 - lat) / Math.PI) * flat.rows * rowH + (hexR - rowH / 2);
      return [x, y];
    };
    nearestDisplay = (p) => flat.nearest(p);
    displayPos = (id) => pos(flat.cells[id]);
    if (reliefGlyphs) flat.cells.forEach((cell, id) => {
      if (cell.biome === 'mountain') { symbols.push(symbol('mountain', ...displayPos(id), hexR)); usedSymbols.add('mountain'); }
      else if (cell.rough) { symbols.push(symbol('rough', ...displayPos(id), hexR)); usedSymbols.add('rough'); }
    });
    breakDist = width / 3;
    parts.push('<g class="rivers-slot"></g>');
    parts.push(`<rect class="face" x="0" y="0" width="${f2(width)}" height="${f2(height)}"/>`);
  }

  const { grid, marks } = world;
  const rivers = riverSegments(world, project, breakDist);
  const riverSvg = rivers.map((segs, k) => (segs.length ? `<path class="river r${k}" d="${segs.join('')}"/>` : '')).join('');
  if (rivers.some((r) => r.length)) usedSymbols.add('river');
  const riftDots = [];
  for (const c of marks.rift) {
    const [x, y] = project(grid.pos(c));
    riftDots.push(`<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(S / grid.n * 0.45)}"/>`);
  }
  if (riftDots.length) usedSymbols.add('rift');

  const taken = new Map();
  const place = (cell, kind, extra) => {
    const id = nearestDisplay(grid.pos(cell));
    const [x, y] = displayPos(id);
    const n = taken.get(id) || 0;
    taken.set(id, n + 1);
    const ox = n === 0 ? 0 : (n % 2 ? 1 : -1) * hexR * 0.55;
    symbols.push(symbol(kind, x + ox, y, hexR, extra));
    usedSymbols.add(kind);
    return [x, y, id];
  };
  for (const c of marks.volcano) if (!world.cells.water[c]) place(c, 'volcano');
  const craterCells = Array.from(marks.crater);
  for (const c of craterCells) place(c, 'crater');
  for (const s of world.settlements) {
    if (s.capital && world.uwp.population >= 1) {
      const id = nearestDisplay(grid.pos(s.cell));
      const [x, y] = displayPos(id);
      symbols.push(symbol('capital', x, y, hexR));
      usedSymbols.add('capital');
    }
    place(s.cell, s.domed ? 'dome' : s.kind);
  }
  for (const e of world.extras) place(e.cell, e.kind, e);

  for (const f of world.features) {
    if (f.cell === undefined || f.cell === null) continue;
    const [x, y] = project(grid.pos(f.cell));
    labels.push(`<text class="feature-label" x="${f2(x)}" y="${f2(y - hexR * 1.1)}">${f.label}</text>`);
  }

  const unit = width / 900;
  const stripH = 44 * unit;
  const R = worldRadiusKm(world.uwp);
  const pxPerKm = projection === 'flat' ? width / (2 * Math.PI * R) : S / (R * ICOSA_EDGE_ARC);
  const hexKm = fmtKm(kmPerHex(world.uwp, nd, projection));
  const scaleNote = `1 hex ≈ ${hexKm}${projection === 'flat' ? ' at the equator' : ', true along face edges'}${world.uwp.size === 0 ? ' (nominal 400 km planetoid)' : ''}`;
  const scaleBar = scaleBarSvg(8 * unit, height + 14 * unit, pxPerKm, width * 0.25, scaleNote, unit);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f2(-8)} ${f2(-8)} ${f2(width + 16)} ${f2(height + 16 + stripH)}" class="world-map ${projection}">
<style>
.hex{stroke:rgba(0,0,0,${natural ? '.16' : '.28'});stroke-width:${f2(Math.max(0.25, hexR * 0.06))}}
.face{fill:none;stroke:#1d1d1d;stroke-width:1.4;stroke-linejoin:round}
.river{fill:none;stroke:${pal.shallows};stroke-linecap:round}
.river.r0{stroke-width:${f2(S / grid.n * 0.35)}}.river.r1{stroke-width:${f2(S / grid.n * 0.6)}}.river.r2{stroke-width:${f2(S / grid.n * 0.9)}}
.rift circle{fill:#2b201a;opacity:.75}
.sym-mtn{fill:none;stroke:#3b2c20;stroke-width:${f2(hexR * 0.1)};stroke-linejoin:round}
.sym-rough{fill:none;stroke:#3b2c20;stroke-width:${f2(hexR * 0.07)};opacity:.7}
.sym-volcano path{fill:#5a3b2a}.sym-volcano circle{fill:#e0492b}
.sym-crater{fill:none;stroke:#2b2622;stroke-width:${f2(hexR * 0.09)};opacity:.8}
.sym-outpost{fill:#fff;stroke:#111;stroke-width:${f2(hexR * 0.08)}}
.sym-town{fill:#111}.sym-city{fill:#b3202a;stroke:#111;stroke-width:${f2(hexR * 0.06)}}
.sym-dome{fill:#cfe6f2;stroke:#111;stroke-width:${f2(hexR * 0.08)}}
.sym-capital{fill:none;stroke:#111;stroke-width:${f2(hexR * 0.08)}}
.sym-port{fill:#fff;stroke:#111;stroke-width:${f2(hexR * 0.08)}}
.sym-port-t{font-family:sans-serif;font-weight:700;text-anchor:middle;fill:#111}
.sym-highport{fill:none;stroke:#111;stroke-width:${f2(hexR * 0.06)};stroke-dasharray:${f2(hexR * 0.15)} ${f2(hexR * 0.1)}}
.sym-naval{fill:#f2c230;stroke:#111;stroke-width:${f2(hexR * 0.05)}}
.sym-scout{fill:#3aa0d8;stroke:#111;stroke-width:${f2(hexR * 0.05)}}
.feature-label{font-family:Georgia,serif;font-style:italic;font-size:${f2(Math.max(7, Math.min(14, hexR * 1.1)))}px;text-anchor:middle;fill:#111;paint-order:stroke;stroke:rgba(255,255,255,.8);stroke-width:2.5px}
</style>
${parts.join('\n').replace('<g class="rivers-slot"></g>', `<g class="rivers">${riverSvg}</g><g class="rift">${riftDots.join('')}</g>`)}
<g class="symbols">${symbols.join('')}</g>
<g class="labels">${labels.join('')}</g>
${scaleBar}
</svg>`;

  return { svg, hover, usedBiomes: Array.from(usedBiomes), usedSymbols: Array.from(usedSymbols), palette: pal, displayFrequency: nd };
}

export function legendSymbol(kind, size = 22) {
  const r = size / 2.2;
  const c = size / 2;
  const inner = kind === 'river'
    ? `<path d="M2 ${c + 4} C ${c - 4} ${c - 6}, ${c + 4} ${c + 6}, ${size - 2} ${c - 4}" fill="none" stroke="#4f86b5" stroke-width="2.4" stroke-linecap="round"/>`
    : kind === 'rift'
      ? [0, 1, 2, 3, 4].map((k) => `<circle cx="${3 + k * 4}" cy="${c + (k % 2 ? 2 : -2)}" r="1.6" fill="#2b201a"/>`).join('')
      : symbol(kind, c, c, r, { grade: 'A', highport: true });
  return inner;
}
