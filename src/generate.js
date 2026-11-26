import { makeRng } from './rng.js';
import { makeNoise } from './noise.js';
import { buildGeodesic, normalize, cross, dot, latLon } from './geodesic.js';
import { parseUwp, worldProfile } from './uwp.js';

export const FINE_FREQUENCY = 72;

let cachedGrid = null;
function fineGrid() {
  if (!cachedGrid) cachedGrid = buildGeodesic(FINE_FREQUENCY);
  return cachedGrid;
}

function clamp(x, lo = 0, hi = 1) { return x < lo ? lo : x > hi ? hi : x; }

function angularDistance(a, b) {
  return Math.acos(clamp(dot(a, b), -1, 1));
}

function multiSourceBfs(grid, sources, maxDist = Infinity) {
  const dist = new Int32Array(grid.count).fill(-1);
  const origin = new Int32Array(grid.count).fill(-1);
  const queue = new Int32Array(grid.count);
  let head = 0, tail = 0;
  for (const s of sources) {
    if (dist[s] !== -1) continue;
    dist[s] = 0;
    origin[s] = s;
    queue[tail++] = s;
  }
  while (head < tail) {
    const c = queue[head++];
    if (dist[c] >= maxDist) continue;
    for (const nb of grid.neighbors[c]) {
      if (dist[nb] !== -1) continue;
      dist[nb] = dist[c] + 1;
      origin[nb] = origin[c];
      queue[tail++] = nb;
    }
  }
  return { dist, origin };
}

function buildPlates(grid, profile, rng, noise) {
  const u = profile.uwp;
  const size = Math.max(1, u.size);
  const count = 7 + size + rng.int(0, 3);
  const continentalShare = clamp(0.62 - u.hydrographics * 0.045 + rng.range(-0.08, 0.08), 0.18, 0.85);
  const plates = [];
  for (let i = 0; i < count; i++) {
    const continental = rng.next() < continentalShare;
    plates.push({
      seed: rng.unitVector(),
      continental,
      base: continental ? rng.range(0.25, 0.5) : rng.range(-0.55, -0.3),
      axis: rng.unitVector(),
      omega: rng.range(-1, 1),
    });
  }
  if (!plates.some((p) => p.continental) && u.hydrographics < 10) {
    plates[0].continental = true;
    plates[0].base = 0.35;
  }
  const plateOf = new Int16Array(grid.count);
  for (let c = 0; c < grid.count; c++) {
    const p = grid.pos(c);
    const w = 0.55;
    const q = normalize([
      p[0] + w * noise.fbm(p[0] * 1.6 + 11, p[1] * 1.6, p[2] * 1.6, 4),
      p[1] + w * noise.fbm(p[0] * 1.6, p[1] * 1.6 + 23, p[2] * 1.6, 4),
      p[2] + w * noise.fbm(p[0] * 1.6, p[1] * 1.6, p[2] * 1.6 + 37, 4),
    ]);
    let best = 0, bd = -Infinity;
    for (let k = 0; k < plates.length; k++) {
      const d = dot(q, plates[k].seed);
      if (d > bd) { bd = d; best = k; }
    }
    plateOf[c] = best;
  }
  return { plates, plateOf };
}

function plateVelocity(plate, p) {
  const v = cross(plate.axis, p);
  return [v[0] * plate.omega, v[1] * plate.omega, v[2] * plate.omega];
}

function boundaryElevation(grid, plates, plateOf) {
  const stress = new Float64Array(grid.count);
  const kind = new Int8Array(grid.count);
  const sources = [];
  for (let c = 0; c < grid.count; c++) {
    const pc = plates[plateOf[c]];
    const p = grid.pos(c);
    let best = 0, bestKind = 0, isBoundary = false;
    for (const nb of grid.neighbors[c]) {
      if (plateOf[nb] === plateOf[c]) continue;
      isBoundary = true;
      const po = plates[plateOf[nb]];
      const q = grid.pos(nb);
      const n = normalize([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
      const va = plateVelocity(pc, p), vb = plateVelocity(po, q);
      const s = dot([va[0] - vb[0], va[1] - vb[1], va[2] - vb[2]], n);
      if (Math.abs(s) > Math.abs(best)) {
        best = s;
        if (s > 0) {
          if (pc.continental && po.continental) bestKind = 1;
          else if (pc.continental && !po.continental) bestKind = 2;
          else if (!pc.continental && po.continental) bestKind = 3;
          else bestKind = 4;
        } else {
          bestKind = pc.continental ? 5 : 6;
        }
      }
    }
    if (isBoundary) {
      stress[c] = best;
      kind[c] = bestKind;
      sources.push(c);
    }
  }
  const { dist, origin } = multiSourceBfs(grid, sources, 10);
  const out = new Float64Array(grid.count);
  const fall = (d, w) => (d > w ? 0 : (1 - d / w) ** 2);
  for (let c = 0; c < grid.count; c++) {
    if (dist[c] < 0) continue;
    const o = origin[c];
    const s = Math.min(1.2, Math.abs(stress[o]));
    const d = dist[c];
    switch (kind[o]) {
      case 1: out[c] = 0.75 * s * fall(d, 7); break;
      case 2: out[c] = 0.6 * s * fall(d, 5); break;
      case 3: out[c] = -0.35 * s * fall(d, 2) + 0.12 * s * fall(Math.abs(d - 4), 2); break;
      case 4: out[c] = 0.45 * s * fall(d, 2.5); break;
      case 5: out[c] = -0.3 * s * fall(d, 2.5); break;
      case 6: out[c] = 0.18 * s * fall(d, 3); break;
      default: break;
    }
  }
  return { boundary: out, kind, stress, boundaryDist: dist };
}

function smoothField(grid, field, passes) {
  let cur = field;
  for (let pass = 0; pass < passes; pass++) {
    const next = new Float64Array(grid.count);
    for (let c = 0; c < grid.count; c++) {
      let s = cur[c] * 2, w = 2;
      for (const nb of grid.neighbors[c]) { s += cur[nb]; w++; }
      next[c] = s / w;
    }
    cur = next;
  }
  return cur;
}

function quantile(values, q) {
  const sorted = Float64Array.from(values).sort();
  const i = clamp(Math.floor(q * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[i];
}

function randomPointWhere(grid, rng, pred, tries = 400) {
  for (let t = 0; t < tries; t++) {
    const c = rng.int(0, grid.count - 1);
    if (pred(c)) return c;
  }
  return rng.int(0, grid.count - 1);
}

function applyRadial(grid, center, radius, fn) {
  const cp = grid.pos(center);
  const cosR = Math.cos(radius);
  for (let c = 0; c < grid.count; c++) {
    const d = cp[0] * grid.xyz[3 * c] + cp[1] * grid.xyz[3 * c + 1] + cp[2] * grid.xyz[3 * c + 2];
    if (d < cosR) continue;
    fn(c, Math.acos(clamp(d, -1, 1)) / radius);
  }
}

const FEATURE_TABLE = [
  { id: 'volcano', label: 'Mega-volcano', weight: (p) => 2 + (p.uwp.size <= 5 ? 2 : 0) + (p.hostile ? 1 : 0) },
  { id: 'rift', label: 'Great Rift', weight: (p) => 2 + (p.uwp.hydrographics <= 3 ? 1 : 0) },
  { id: 'basin', label: 'Impact Basin', weight: (p) => 1 + (p.vacuum ? 3 : 0) + (p.uwp.atmosphere <= 3 ? 1 : 0) },
  { id: 'islands', label: 'Island Chain', weight: (p) => (p.uwp.hydrographics >= 5 ? 2 : 0) + (p.uwp.hydrographics >= 9 ? 3 : 0) },
  { id: 'inlandsea', label: 'Inland Sea', weight: (p) => (p.uwp.hydrographics >= 1 && p.uwp.hydrographics <= 6 ? 2 : 0) + (p.uwp.hydrographics === 0 ? 2 : 0) },
  { id: 'plateau', label: 'High Plateau', weight: (p) => (p.uwp.hydrographics <= 8 ? 2 : 0) + (p.habitableBand === 'high' ? 3 : 0) },
  { id: 'glacier', label: 'Glacier Sheet', weight: (p) => (p.vacuum || p.uwp.hydrographics === 0 ? 0 : (p.climate === 'cold' ? 2 : 0) + (p.climate === 'frozen' ? 1 : 0) + (p.uwp.hydrographics >= 3 ? 1 : 0)) },
  { id: 'chasm', label: 'Abyssal Chasm', weight: (p) => (p.uwp.hydrographics >= 6 ? 1 : 0) },
];

function addFeatures(grid, profile, rng, elev, prelimSea, marks) {
  const n = rng.int(1, 3) + (profile.uwp.size >= 8 ? 1 : 0) - (profile.uwp.size <= 2 ? 1 : 0);
  const features = [];
  const used = new Set();
  const span = (deg) => (deg * Math.PI) / 180;
  for (let k = 0; k < Math.max(1, n); k++) {
    const entry = rng.weighted(FEATURE_TABLE.filter((f) => !used.has(f.id)).map((f) => ({ ...f, weight: f.weight(profile) })));
    if (!entry) break;
    used.add(entry.id);
    const isLand = (c) => elev[c] > prelimSea + 0.05;
    const isSea = (c) => elev[c] < prelimSea - 0.1;
    let center;
    switch (entry.id) {
      case 'volcano': {
        center = randomPointWhere(grid, rng, isLand);
        const r = span(rng.range(7, 11) * (profile.uwp.size <= 4 ? 1.4 : 1));
        applyRadial(grid, center, r, (c, t) => {
          elev[c] += 0.9 * (1 - t) ** 2.2 - (t < 0.12 ? 0.15 * (1 - t / 0.12) : 0);
        });
        marks.volcano.add(center);
        break;
      }
      case 'rift': {
        center = randomPointWhere(grid, rng, isLand);
        const cp = grid.pos(center);
        const axis = normalize(cross(cp, rng.unitVector()));
        const len = span(rng.range(35, 70));
        const width = span(rng.range(1.6, 2.6));
        for (let c = 0; c < grid.count; c++) {
          const p = grid.pos(c);
          const off = Math.abs(Math.asin(clamp(dot(p, axis), -1, 1)));
          if (off > width) continue;
          const along = angularDistance(normalize([p[0] - axis[0] * dot(p, axis), p[1] - axis[1] * dot(p, axis), p[2] - axis[2] * dot(p, axis)]), cp);
          if (along > len / 2) continue;
          const taper = 1 - (along / (len / 2)) ** 3;
          elev[c] -= 0.55 * taper * (1 - off / width);
          if (off < width * 0.5) marks.rift.add(c);
        }
        break;
      }
      case 'basin': {
        center = rng.int(0, grid.count - 1);
        const r = span(rng.range(18, 30));
        applyRadial(grid, center, r, (c, t) => {
          elev[c] += t < 0.85 ? -0.45 * (1 - (t / 0.85) ** 2) : 0.35 * (1 - Math.abs(t - 0.92) / 0.08);
        });
        marks.crater.add(center);
        break;
      }
      case 'islands': {
        center = randomPointWhere(grid, rng, isSea);
        const cp = grid.pos(center);
        const axis = normalize(cross(cp, rng.unitVector()));
        const steps = rng.int(6, 11);
        const stepAngle = span(rng.range(3.5, 5));
        for (let s = 0; s < steps; s++) {
          const a = (s - steps / 2) * stepAngle;
          const t = normalize(cross(axis, cp));
          const p = normalize([
            cp[0] * Math.cos(a) + t[0] * Math.sin(a),
            cp[1] * Math.cos(a) + t[1] * Math.sin(a),
            cp[2] * Math.cos(a) + t[2] * Math.sin(a),
          ]);
          const c0 = grid.nearest(p);
          const h = (prelimSea - elev[c0]) + rng.range(0.08, 0.3) * (1 - s / steps * 0.6);
          applyRadial(grid, c0, span(rng.range(1.8, 3)), (c, tt) => {
            elev[c] = Math.max(elev[c], elev[c] + h * (1 - tt) ** 1.5);
          });
          if (s === 0) marks.volcano.add(c0);
        }
        break;
      }
      case 'inlandsea': {
        center = randomPointWhere(grid, rng, (c) => elev[c] > prelimSea + 0.15);
        const r = span(rng.range(10, 16));
        applyRadial(grid, center, r, (c, t) => {
          elev[c] = elev[c] * t + (prelimSea - 0.12) * (1 - t) * (t < 0.7 ? 1 : (1 - t) / 0.3 + 0.0001);
        });
        break;
      }
      case 'plateau': {
        center = randomPointWhere(grid, rng, isLand);
        const r = span(rng.range(12, 20));
        const level = prelimSea + rng.range(0.45, 0.6);
        applyRadial(grid, center, r, (c, t) => {
          const blend = t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25;
          elev[c] = Math.max(elev[c], elev[c] * (1 - blend) + level * blend);
        });
        break;
      }
      case 'glacier': {
        center = randomPointWhere(grid, rng, isLand);
        const r = span(rng.range(12, 18));
        applyRadial(grid, center, r, (c) => marks.glacier.add(c));
        break;
      }
      case 'chasm': {
        center = randomPointWhere(grid, rng, isSea);
        const r = span(rng.range(6, 9));
        applyRadial(grid, center, r, (c, t) => { elev[c] -= 0.6 * (1 - t) ** 2; });
        break;
      }
      default: break;
    }
    features.push({ id: entry.id, label: entry.label, cell: center });
  }
  return features;
}

function addCraters(grid, profile, rng, elev, marks) {
  if (!profile.craters) return;
  const count = Math.round(profile.craters * 70);
  for (let k = 0; k < count; k++) {
    const center = rng.int(0, grid.count - 1);
    const big = rng.next() < 0.15;
    const r = ((big ? rng.range(5, 9) : rng.range(1.4, 3.2)) * Math.PI) / 180;
    const depth = big ? 0.25 : 0.12;
    applyRadial(grid, center, r, (c, t) => {
      elev[c] += t < 0.8 ? -depth * (1 - (t / 0.8) ** 2) : depth * 0.8 * (1 - Math.abs(t - 0.9) / 0.1);
    });
    if (big || rng.next() < 0.35) marks.crater.add(center);
  }
}

function priorityFill(grid, elev, water) {
  const N = grid.count;
  const filled = new Float64Array(N).fill(Infinity);
  const heapIdx = [];
  const heapVal = [];
  const push = (i, v) => {
    heapIdx.push(i); heapVal.push(v);
    let k = heapIdx.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapVal[p] <= heapVal[k]) break;
      [heapIdx[p], heapIdx[k]] = [heapIdx[k], heapIdx[p]];
      [heapVal[p], heapVal[k]] = [heapVal[k], heapVal[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heapIdx[0];
    const li = heapIdx.pop(), lv = heapVal.pop();
    if (heapIdx.length) {
      heapIdx[0] = li; heapVal[0] = lv;
      let k = 0;
      for (;;) {
        const a = 2 * k + 1, b = a + 1;
        let m = k;
        if (a < heapIdx.length && heapVal[a] < heapVal[m]) m = a;
        if (b < heapIdx.length && heapVal[b] < heapVal[m]) m = b;
        if (m === k) break;
        [heapIdx[m], heapIdx[k]] = [heapIdx[k], heapIdx[m]];
        [heapVal[m], heapVal[k]] = [heapVal[k], heapVal[m]];
        k = m;
      }
    }
    return top;
  };
  let seeded = false;
  for (let c = 0; c < N; c++) {
    if (water[c]) { filled[c] = elev[c]; push(c, elev[c]); seeded = true; }
  }
  if (!seeded) {
    let low = 0;
    for (let c = 1; c < N; c++) if (elev[c] < elev[low]) low = c;
    filled[low] = elev[low];
    push(low, elev[low]);
  }
  const eps = 1e-5;
  while (heapIdx.length) {
    const c = pop();
    for (const nb of grid.neighbors[c]) {
      if (filled[nb] !== Infinity) continue;
      filled[nb] = Math.max(elev[nb], filled[c] + eps);
      push(nb, filled[nb]);
    }
  }
  return filled;
}

function settlementCount(pop) {
  return [0, 1, 1, 2, 3, 4, 6, 8, 11, 14, 18, 22, 26, 30, 34, 38][Math.min(pop, 15)];
}

function placeSettlements(grid, profile, rng, cells, opts) {
  const u = profile.uwp;
  const settlements = [];
  const count = settlementCount(u.population);
  const landHeights = [];
  for (let c = 0; c < grid.count; c++) if (!cells.water[c]) landHeights.push(cells.height[c]);
  const lowCut = landHeights.length ? quantile(landHeights, 0.3) : 0;
  const highCut = landHeights.length ? quantile(landHeights, 0.6) : 0;

  const score = new Float64Array(grid.count);
  let anyLand = false;
  for (let c = 0; c < grid.count; c++) {
    if (cells.water[c]) { score[c] = -1; continue; }
    anyLand = true;
    const t = cells.temp[c];
    let s = profile.domes ? 0.6 : 1 - Math.min(1, Math.abs(t - 18) / 35);
    s += 0.6 * (1 - cells.height[c]);
    if (cells.coast[c]) s += 0.45;
    if (cells.river[c]) s += 0.4;
    if (cells.biome[c] === 'ice') s -= 0.6;
    if (cells.biome[c] === 'mountain') s -= 0.5;
    if (profile.habitableBand === 'high' && cells.height[c] < highCut) s -= 3;
    if (profile.habitableBand === 'low' && cells.height[c] > lowCut) s -= 3;
    s += rng.range(0, 0.35);
    score[c] = s;
  }
  if (!anyLand) {
    for (let c = 0; c < grid.count; c++) score[c] = rng.range(0, 1) + (cells.temp[c] > -10 && cells.temp[c] < 45 ? 1 : 0);
  }
  const order = Array.from({ length: grid.count }, (_, i) => i).sort((a, b) => score[b] - score[a]);
  const minSep = Math.max(0.12, 0.9 / Math.sqrt(Math.max(1, count)));
  const chosen = [];
  for (const c of order) {
    if (chosen.length >= count) break;
    const p = grid.pos(c);
    if (chosen.some((o) => angularDistance(grid.pos(o), p) < minSep)) continue;
    chosen.push(c);
  }
  const pop = u.population;
  chosen.forEach((c, i) => {
    let kind = 'town';
    if (pop <= 3) kind = 'outpost';
    else if (i === 0 && pop >= 9) kind = 'megacity';
    else if (i === 1 && pop >= 10) kind = 'megacity';
    else if (i < (pop >= 9 ? 5 : pop >= 7 ? 3 : pop >= 6 ? 1 : 0)) kind = 'city';
    const domed = profile.domes && u.tech >= 5;
    settlements.push({ cell: c, kind, domed, capital: i === 0, underwater: !!cells.water[c] });
  });

  const extras = [];
  let portCell = chosen[0];
  if (u.starport !== 'X') {
    if (portCell === undefined) portCell = order[0];
    extras.push({ cell: portCell, kind: 'starport', grade: u.starport, highport: u.starport === 'A' || u.starport === 'B' });
  }
  const near = (c, lo, hi) => {
    const p = grid.pos(c);
    for (let t = 0; t < 300; t++) {
      const o = order[rng.int(0, Math.min(order.length - 1, 4000))];
      const d = angularDistance(grid.pos(o), p);
      if (d > lo && d < hi && !cells.water[o]) return o;
    }
    return order[rng.int(0, 200)];
  };
  if (opts.naval) extras.push({ cell: near(portCell ?? order[0], 0.06, 0.2), kind: 'naval' });
  if (opts.scout) extras.push({ cell: near(portCell ?? order[0], 0.4, 1.6), kind: 'scout' });
  return { settlements, extras };
}

export function generateWorld(uwpInput, seed, opts = {}) {
  const uwp = typeof uwpInput === 'string' ? parseUwp(uwpInput) : uwpInput;
  const rng = makeRng(`${uwp.code}|${seed}`);
  const profile = worldProfile(uwp, rng.fork('profile'), opts);
  const grid = fineGrid();
  const noise = makeNoise(rng.fork('noise'));
  const N = grid.count;
  const size = Math.max(1, uwp.size);

  const { plates, plateOf } = buildPlates(grid, profile, rng.fork('plates'), noise);
  const { boundary, kind } = boundaryElevation(grid, plates, plateOf);
  const base = smoothField(grid, Float64Array.from(plateOf, (p) => plates[p].base), 4);
  const relief = 1 + (8 - size) * 0.05;
  const elev = new Float64Array(N);
  for (let c = 0; c < N; c++) {
    const p = grid.pos(c);
    const wx = noise.fbm(p[0] * 2 + 5, p[1] * 2, p[2] * 2, 3) * 0.4;
    const wy = noise.fbm(p[0] * 2, p[1] * 2 + 9, p[2] * 2, 3) * 0.4;
    const wz = noise.fbm(p[0] * 2, p[1] * 2, p[2] * 2 + 13, 3) * 0.4;
    const q = [p[0] + wx, p[1] + wy, p[2] + wz];
    const detail = noise.fbm(q[0] * 2.4, q[1] * 2.4, q[2] * 2.4, 6) * 0.5;
    const ridges = noise.ridged(q[0] * 3, q[1] * 3, q[2] * 3, 4) * Math.max(0, boundary[c]) * 0.6;
    elev[c] = (base[c] + boundary[c] + ridges) * relief + detail;
  }

  if (profile.oddity === 'ring-continent') {
    const axis = rng.unitVector();
    for (let c = 0; c < N; c++) {
      const band = Math.abs(dot(grid.pos(c), axis));
      elev[c] += band < 0.25 ? 0.5 * (1 - band / 0.25) : -0.25;
    }
  }

  const marks = { volcano: new Set(), crater: new Set(), rift: new Set(), glacier: new Set() };
  const hydro = uwp.hydrographics;
  const seaFrac = hydro === 0 ? 0 : hydro === 10 ? rng.range(0.95, 0.985) : clamp(hydro / 10 + rng.range(-0.04, 0.04), 0.03, 0.97);
  const prelimSea = hydro === 0 ? quantile(elev, 0.2) : quantile(elev, seaFrac);
  const features = addFeatures(grid, profile, rng.fork('features'), elev, prelimSea, marks);
  addCraters(grid, profile, rng.fork('craters'), elev, marks);

  for (let c = 0; c < N; c++) {
    if (kind[c] >= 1 && kind[c] <= 4 && boundary[c] > 0.35 && rng.next() < 0.02) marks.volcano.add(c);
  }

  const seaLevel = hydro === 0 ? -Infinity : quantile(elev, seaFrac);
  let maxLand = -Infinity, minAll = Infinity;
  for (let c = 0; c < N; c++) { if (elev[c] > maxLand) maxLand = elev[c]; if (elev[c] < minAll) minAll = elev[c]; }
  const refSea = hydro === 0 ? quantile(elev, 0.12) : seaLevel;
  const water = new Uint8Array(N);
  const height = new Float64Array(N);
  for (let c = 0; c < N; c++) {
    water[c] = elev[c] < seaLevel ? 1 : 0;
    height[c] = water[c] ? -(seaLevel - elev[c]) / Math.max(1e-6, seaLevel - minAll) : clamp((elev[c] - refSea) / Math.max(1e-6, maxLand - refSea), 0, 1);
  }

  const coast = new Uint8Array(N);
  const waterCells = [];
  for (let c = 0; c < N; c++) {
    if (water[c]) waterCells.push(c);
    else if (grid.neighbors[c].some((nb) => water[nb])) coast[c] = 1;
  }

  const lat = new Float64Array(N);
  const temp = new Float64Array(N);
  const sun = profile.oddity === 'tidal-lock' ? rng.unitVector() : null;
  const tilt = rng.range(0.7, 1.3);
  for (let c = 0; c < N; c++) {
    const p = grid.pos(c);
    lat[c] = latLon(p)[0];
    const s = Math.abs(Math.sin(lat[c]));
    let t = sun
      ? profile.baseTempC + 55 * dot(p, sun) - 10
      : profile.baseTempC + 9 - 44 * tilt * s ** 1.4;
    if (!water[c]) t -= 32 * height[c];
    t += noise.simplex(p[0] * 3 + 40, p[1] * 3, p[2] * 3) * 4;
    temp[c] = t;
  }

  const { dist: seaDist } = waterCells.length ? multiSourceBfs(grid, waterCells) : { dist: new Int32Array(N).fill(60) };
  const moist = new Float64Array(N);
  const hydroScale = 0.35 + 0.065 * hydro;
  const spread = 4 + hydro * 1.1;
  for (let c = 0; c < N; c++) {
    const p = grid.pos(c);
    const d = seaDist[c] < 0 ? 60 : seaDist[c];
    const fromSea = Math.exp(-d / spread);
    const band = Math.cos(6 * lat[c]);
    let m = (0.6 * fromSea + 0.4 * (0.5 + 0.5 * band)) * hydroScale * 1.35;
    m += noise.fbm(p[0] * 2.5 + 70, p[1] * 2.5, p[2] * 2.5, 3) * 0.25;
    if (profile.codes.includes('Po')) m *= 0.7;
    moist[c] = clamp(m);
  }

  const flow = new Float64Array(N);
  const downhill = new Int32Array(N).fill(-1);
  const river = new Uint8Array(N);
  const lake = new Uint8Array(N);
  let riverThreshold = Infinity;
  if (profile.rivers) {
    const filled = priorityFill(grid, elev, water);
    const land = [];
    for (let c = 0; c < N; c++) if (!water[c]) land.push(c);
    land.sort((a, b) => filled[b] - filled[a]);
    for (const c of land) {
      flow[c] += 0.3 + moist[c] * (temp[c] > -15 ? 1.2 : 0.1);
      let low = -1, le = filled[c];
      for (const nb of grid.neighbors[c]) if (filled[nb] < le) { le = filled[nb]; low = nb; }
      downhill[c] = low;
      if (low >= 0) flow[low] += flow[c];
    }
    riverThreshold = Math.max(14, land.length * 0.0022) * (1.3 - hydro * 0.05);
    for (const c of land) {
      if (flow[c] >= riverThreshold && temp[c] > -10) river[c] = 1;
      if (filled[c] - elev[c] > 0.04 && flow[c] >= riverThreshold * 0.5 && temp[c] > -15) lake[c] = 1;
    }
  }

  const biome = new Array(N);
  for (let c = 0; c < N; c++) {
    const t = temp[c], m = moist[c], h = height[c];
    if (water[c]) {
      if (profile.vacuum || t < -10) biome[c] = profile.fluidOceans ? 'ocean' : 'seaice';
      else biome[c] = h > -0.08 ? 'shallows' : 'ocean';
      continue;
    }
    if (lake[c]) { biome[c] = profile.vacuum ? 'seaice' : 'shallows'; continue; }
    if (hydro === 0 && elev[c] < refSea + 0.02 && !profile.vacuum) { biome[c] = profile.rivers ? 'saltflat' : 'dustsea'; continue; }
    if (h > 0.58 + (profile.vacuum ? 0.05 : 0)) { biome[c] = 'mountain'; continue; }
    if (profile.vacuum) {
      biome[c] = hydro > 0 && (t < -25 || marks.glacier.has(c)) ? 'ice' : 'barren';
      continue;
    }
    if (profile.hostile || profile.exotic) {
      biome[c] = h < 0.12 && m > 0.5 ? 'swamp' : 'barren';
      if (profile.hostile && !profile.fluidOceans && t < -20) biome[c] = 'ice';
      continue;
    }
    if (t < -14 || (marks.glacier.has(c) && t < 12)) { biome[c] = hydro > 0 && (m > 0.3 || marks.glacier.has(c)) ? 'ice' : 'barren'; continue; }
    if (t > 60) { biome[c] = 'barren'; continue; }
    if (t < 0) { biome[c] = 'tundra'; continue; }
    let b;
    if (t < 8) b = m < 0.25 ? 'desert' : m < 0.5 ? 'plains' : 'forest';
    else if (t < 22) b = m < 0.2 ? 'desert' : m < 0.38 ? 'plains' : m < 0.55 ? 'grassland' : 'forest';
    else b = m < 0.25 ? 'desert' : m < 0.45 ? 'grassland' : m < 0.65 ? 'forest' : 'jungle';
    if (h < 0.05 && m > 0.62 && t > 5) b = 'swamp';
    if (!profile.vegetation) {
      if (b === 'forest' || b === 'jungle' || b === 'grassland') b = 'plains';
      if (b === 'swamp') b = 'plains';
    }
    biome[c] = b;
  }

  const cells = { water, height, coast, temp, moist, river, biome };
  const { settlements, extras } = placeSettlements(grid, profile, rng.fork('settle'), cells, opts);

  const urbanRadius = { outpost: 0, town: 0.03, city: 0.05, megacity: 0.1 };
  for (const s of settlements) {
    const r = urbanRadius[s.kind] * (uwp.population >= 10 ? 1.5 : 1);
    const sp = grid.pos(s.cell);
    for (let c = 0; c < N; c++) {
      if (water[c]) continue;
      const d = angularDistance(sp, grid.pos(c));
      if (profile.codes.includes('Ag') && d < 0.14 && ['plains', 'grassland', 'forest'].includes(biome[c])) biome[c] = 'farmland';
      if (profile.codes.includes('In') && d < 0.12 && d > r && rng.next() < 0.5 && s.kind !== 'outpost') biome[c] = 'wasteland';
      if (r > 0 && d <= r && !s.domed) biome[c] = 'urban';
    }
  }

  return {
    uwp,
    seed,
    profile,
    grid,
    seaLevel,
    elev,
    cells: { ...cells, lat, flow, downhill, lake },
    riverThreshold,
    marks,
    features,
    settlements,
    extras,
    plates: plates.length,
  };
}

export function summary(world) {
  const { cells, grid } = world;
  const counts = {};
  for (let c = 0; c < grid.count; c++) counts[cells.biome[c]] = (counts[cells.biome[c]] || 0) + 1;
  let waterN = 0;
  for (let c = 0; c < grid.count; c++) waterN += cells.water[c];
  return { waterFraction: waterN / grid.count, counts };
}
