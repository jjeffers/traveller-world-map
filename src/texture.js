import { makeRng } from './rng.js';
import { makeNoise } from './noise.js';
import { FACES, NET_WIDTH, NET_HEIGHT, fromLatLon, normalize, cross } from './geodesic.js';
import { paletteFor } from './render.js';

export function parseColor(c) {
  if (c.startsWith('#')) {
    return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  }
  const m = c.match(/hsl\(([-\d.]+)\s+([\d.]+)%\s+([\d.]+)%\)/);
  if (!m) return [128, 128, 128];
  const h = (+m[1] % 360) / 360, s = +m[2] / 100, l = +m[3] / 100;
  if (s === 0) return [l * 255, l * 255, l * 255].map(Math.round);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)].map((v) => Math.round(v * 255));
}

function rgbTable(pal) {
  const t = {};
  for (const [k, v] of Object.entries(pal)) t[k] = parseColor(v);
  return t;
}

export function makeNaturalSampler(world) {
  const { grid, cells, elev, seaLevel, profile } = world;
  const rgb = rgbTable(paletteFor(profile));
  const N = grid.count;
  const xyz = grid.xyz;
  const land = new Uint8Array(N);
  const lr = new Float32Array(N), lg = new Float32Array(N), lb = new Float32Array(N);
  const shade = new Float32Array(N);
  let minElev = Infinity;
  for (let c = 0; c < N; c++) {
    if (elev[c] < minElev) minElev = elev[c];
    land[c] = !cells.water[c] && !cells.lake[c] ? 1 : 0;
    const col = rgb[cells.biome[c]] || rgb.barren;
    lr[c] = col[0]; lg[c] = col[1]; lb[c] = col[2];
  }
  const spacing = Math.atan(2) / grid.n;
  for (let c = 0; c < N; c++) {
    const p = [xyz[3 * c], xyz[3 * c + 1], xyz[3 * c + 2]];
    const east = normalize(Math.abs(p[2]) > 0.999 ? [1, 0, 0] : cross([0, 0, 1], p));
    const north = cross(p, east);
    const L = [north[0] - east[0], north[1] - east[1], north[2] - east[2]];
    let gx = 0;
    for (const nb of grid.neighbors[c]) {
      const dx = xyz[3 * nb] - p[0], dy = xyz[3 * nb + 1] - p[1], dz = xyz[3 * nb + 2] - p[2];
      const along = (dx * L[0] + dy * L[1] + dz * L[2]) / (spacing * Math.SQRT2);
      gx += (elev[nb] - elev[c]) * along;
    }
    gx /= grid.neighbors[c].length / 2;
    shade[c] = Math.max(0.7, Math.min(1.22, 1 + gx * 4));
  }
  const ocean = rgb.ocean, shallows = rgb.shallows, seaice = rgb.seaice;
  const temp = cells.temp;
  const frozenSeas = profile.vacuum && !profile.fluidOceans;
  const iceTemp = profile.fluidOceans ? -Infinity : -10;
  const hasSea = Number.isFinite(seaLevel);
  const depthScale = hasSea ? Math.max(1e-6, (seaLevel - minElev) * 0.3) : 1;
  const noise = makeNoise(makeRng(`${world.uwp.code}|${world.seed}|texture`));
  const warpAmp = spacing * 0.85;
  const fWarp = 1 / spacing / 6;
  const fDetail = 1 / spacing / 2.5;
  const detailAmp = 0.035;

  return function sample(p, out) {
    const q = normalize([
      p[0] + warpAmp * noise.fbm(p[0] * fWarp + 3.1, p[1] * fWarp, p[2] * fWarp, 2),
      p[1] + warpAmp * noise.fbm(p[0] * fWarp, p[1] * fWarp + 7.7, p[2] * fWarp, 2),
      p[2] + warpAmp * noise.fbm(p[0] * fWarp, p[1] * fWarp, p[2] * fWarp + 1.3, 2),
    ]);
    const c0 = grid.nearest(q);
    let we = 0, se = 0, ss = 0, st = 0, wl = 0, sr = 0, sg = 0, sb = 0;
    const acc = (c) => {
      const d = 1.000001 - (q[0] * xyz[3 * c] + q[1] * xyz[3 * c + 1] + q[2] * xyz[3 * c + 2]);
      const w = 1 / d;
      we += w; se += w * elev[c]; ss += w * shade[c]; st += w * temp[c];
      if (land[c]) {
        const w2 = w * w;
        wl += w2; sr += w2 * lr[c]; sg += w2 * lg[c]; sb += w2 * lb[c];
      }
    };
    acc(c0);
    for (const nb of grid.neighbors[c0]) acc(nb);
    const e = se / we + detailAmp * noise.fbm(q[0] * fDetail, q[1] * fDetail, q[2] * fDetail, 2);
    const water = (hasSea && e < seaLevel) || cells.lake[c0];
    if (water) {
      if (frozenSeas || st / we + 3 * noise.simplex(q[0] * fWarp * 2, q[1] * fWarp * 2, q[2] * fWarp * 2) < iceTemp) { out[0] = seaice[0]; out[1] = seaice[1]; out[2] = seaice[2]; return; }
      const t = cells.lake[c0] && !(hasSea && e < seaLevel) ? 0 : Math.min(1, Math.max(0, (seaLevel - e) / depthScale)) ** 0.6;
      out[0] = shallows[0] + (ocean[0] - shallows[0]) * t;
      out[1] = shallows[1] + (ocean[1] - shallows[1]) * t;
      out[2] = shallows[2] + (ocean[2] - shallows[2]) * t;
      return;
    }
    const s = ss / we;
    if (wl > 0) {
      out[0] = (sr / wl) * s; out[1] = (sg / wl) * s; out[2] = (sb / wl) * s;
    } else {
      const sand = rgb.desert;
      out[0] = sand[0] * s; out[1] = sand[1] * s; out[2] = sand[2] * s;
    }
  };
}

export function makeHexSampler(world, dg, info) {
  const rgb = rgbTable(paletteFor(world.profile));
  const fills = info.map((i) => rgb[i.biome]);
  const dx = dg.xyz;
  const edge = (Math.atan(2) / dg.n) * 0.045;
  return function sample(p, out) {
    const id = dg.nearest(p);
    const own = p[0] * dx[3 * id] + p[1] * dx[3 * id + 1] + p[2] * dx[3 * id + 2];
    let other = -2;
    for (const nb of dg.neighbors[id]) {
      const d = p[0] * dx[3 * nb] + p[1] * dx[3 * nb + 1] + p[2] * dx[3 * nb + 2];
      if (d > other) other = d;
    }
    const col = fills[id];
    const k = Math.acos(Math.min(1, other)) - Math.acos(Math.min(1, own)) < edge ? 0.72 : 1;
    out[0] = col[0] * k; out[1] = col[1] * k; out[2] = col[2] * k;
  };
}

export function rasterEquirect(sample, width) {
  const height = Math.round(width / 2);
  const data = new Uint8ClampedArray(width * height * 4);
  const out = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    const lat = Math.PI / 2 - ((y + 0.5) / height) * Math.PI;
    for (let x = 0; x < width; x++) {
      const lon = ((x + 0.5) / width) * 2 * Math.PI - Math.PI;
      sample(fromLatLon(lat, lon), out);
      const i = 4 * (y * width + x);
      data[i] = out[0]; data[i + 1] = out[1]; data[i + 2] = out[2]; data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

export function rasterNet(sample, pxPerUnit) {
  const width = Math.ceil(NET_WIDTH * pxPerUnit);
  const height = Math.ceil(NET_HEIGHT * pxPerUnit);
  const data = new Uint8ClampedArray(width * height * 4);
  const out = [0, 0, 0];
  const faces = FACES.map((f) => {
    const [[ax, ay], [bx, by], [cx, cy]] = f.net.map(([x, y]) => [x * pxPerUnit, y * pxPerUnit]);
    const v0x = bx - ax, v0y = by - ay, v1x = cx - ax, v1y = cy - ay;
    return {
      f, ax, ay, v0x, v0y, v1x, v1y,
      den: v0x * v1y - v1x * v0y,
      minX: Math.min(ax, bx, cx) - 1, maxX: Math.max(ax, bx, cx) + 1,
      minY: Math.min(ay, by, cy) - 1, maxY: Math.max(ay, by, cy) + 1,
    };
  });
  const pad = 1.5 / pxPerUnit;
  for (const t of faces) {
    const [a, b, c] = t.f.v;
    for (let y = Math.max(0, Math.floor(t.minY)); y < Math.min(height, Math.ceil(t.maxY)); y++) {
      for (let x = Math.max(0, Math.floor(t.minX)); x < Math.min(width, Math.ceil(t.maxX)); x++) {
        const v2x = x + 0.5 - t.ax, v2y = y + 0.5 - t.ay;
        const wb = (v2x * t.v1y - t.v1x * v2y) / t.den;
        const wc = (t.v0x * v2y - v2x * t.v0y) / t.den;
        const wa = 1 - wb - wc;
        if (wa < -pad || wb < -pad || wc < -pad) continue;
        const i = 4 * (y * width + x);
        if (data[i + 3] && (wa < 0 || wb < 0 || wc < 0)) continue;
        sample(normalize([
          wa * a[0] + wb * b[0] + wc * c[0],
          wa * a[1] + wb * b[1] + wc * c[1],
          wa * a[2] + wb * b[2] + wc * c[2],
        ]), out);
        data[i] = out[0]; data[i + 1] = out[1]; data[i + 2] = out[2]; data[i + 3] = 255;
      }
    }
  }
  return { width, height, data, pxPerUnit };
}
