const Z = 1 / Math.sqrt(5);
const R = 2 / Math.sqrt(5);

function ringVertex(lonDeg, z) {
  const t = (lonDeg * Math.PI) / 180;
  return [R * Math.cos(t), R * Math.sin(t), z];
}

export const NORTH = [0, 0, 1];
export const SOUTH = [0, 0, -1];
const UPPER = [0, 1, 2, 3, 4].map((k) => ringVertex(k * 72, Z));
const LOWER = [0, 1, 2, 3, 4].map((k) => ringVertex(36 + k * 72, -Z));

const H = Math.sqrt(3) / 2;

export const FACES = (() => {
  const faces = [];
  for (let k = 0; k < 5; k++) {
    const k1 = (k + 1) % 5;
    faces.push({ v: [NORTH, UPPER[k], UPPER[k1]], net: [[k + 0.5, 0], [k, H], [k + 1, H]] });
    faces.push({ v: [UPPER[k], LOWER[k], UPPER[k1]], net: [[k, H], [k + 0.5, 2 * H], [k + 1, H]] });
    faces.push({ v: [UPPER[k1], LOWER[k], LOWER[k1]], net: [[k + 1, H], [k + 0.5, 2 * H], [k + 1.5, 2 * H]] });
    faces.push({ v: [LOWER[k], SOUTH, LOWER[k1]], net: [[k + 0.5, 2 * H], [k + 1, 3 * H], [k + 1.5, 2 * H]] });
  }
  for (const f of faces) {
    const [a, b, c] = f.v;
    const cx = a[0] + b[0] + c[0], cy = a[1] + b[1] + c[1], cz = a[2] + b[2] + c[2];
    const l = Math.hypot(cx, cy, cz);
    f.center = [cx / l, cy / l, cz / l];
    const e1 = sub(b, a), e2 = sub(c, a);
    f.normal = normalize(cross(e1, e2));
    if (dot(f.normal, f.center) < 0) f.normal = f.normal.map((x) => -x);
    f.planeD = dot(f.normal, a);
    f.e1 = e1;
    f.e2 = e2;
    f.d11 = dot(e1, e1);
    f.d12 = dot(e1, e2);
    f.d22 = dot(e2, e2);
    f.den = f.d11 * f.d22 - f.d12 * f.d12;
  }
  return faces;
})();

export const NET_WIDTH = 5.5;
export const NET_HEIGHT = 3 * H;

export function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
export function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
export function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function latLon(p) {
  return [Math.asin(Math.max(-1, Math.min(1, p[2]))), Math.atan2(p[1], p[0])];
}

export function fromLatLon(lat, lon) {
  const c = Math.cos(lat);
  return [c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)];
}

export function faceOf(p) {
  let best = 0, bd = -Infinity;
  for (let f = 0; f < 20; f++) {
    const d = dot(p, FACES[f].center);
    if (d > bd) { bd = d; best = f; }
  }
  return best;
}

export function barycentric(faceIndex, p) {
  const f = FACES[faceIndex];
  const t = f.planeD / dot(f.normal, p);
  const q = [p[0] * t, p[1] * t, p[2] * t];
  const v = sub(q, f.v[0]);
  const d1 = dot(v, f.e1), d2 = dot(v, f.e2);
  const wb = (f.d22 * d1 - f.d12 * d2) / f.den;
  const wc = (f.d11 * d2 - f.d12 * d1) / f.den;
  return [1 - wb - wc, wb, wc];
}

export function netPoint(faceIndex, w) {
  const n = FACES[faceIndex].net;
  return [
    w[0] * n[0][0] + w[1] * n[1][0] + w[2] * n[2][0],
    w[0] * n[0][1] + w[1] * n[1][1] + w[2] * n[2][1],
  ];
}

export function projectToNet(p) {
  const f = faceOf(p);
  return { face: f, xy: netPoint(f, barycentric(f, p)) };
}

function latticePoint(f, n, i, j) {
  const [a, b, c] = FACES[f].v;
  const wa = (n - i - j) / n, wb = i / n, wc = j / n;
  return normalize([
    wa * a[0] + wb * b[0] + wc * c[0],
    wa * a[1] + wb * b[1] + wc * c[1],
    wa * a[2] + wb * b[2] + wc * c[2],
  ]);
}

const NEIGHBOR_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];

export function buildGeodesic(n) {
  const keyToId = new Map();
  const pos = [];
  const faceIds = [];
  const key = (p) => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)},${Math.round(p[2] * 1e6)}`;
  for (let f = 0; f < 20; f++) {
    const ids = [];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const p = latticePoint(f, n, i, j);
        const k = key(p);
        let id = keyToId.get(k);
        if (id === undefined) {
          id = pos.length;
          keyToId.set(k, id);
          pos.push(p);
        }
        ids.push(id);
      }
    }
    faceIds.push(ids);
  }
  const idx = (i, j) => (i * (2 * n + 3 - i)) / 2 + j;
  const neighborSets = pos.map(() => new Set());
  for (let f = 0; f < 20; f++) {
    const ids = faceIds[f];
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const id = ids[idx(i, j)];
        for (const [di, dj] of NEIGHBOR_STEPS) {
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a + b > n) continue;
          neighborSets[id].add(ids[idx(a, b)]);
        }
      }
    }
  }
  const count = pos.length;
  const xyz = new Float64Array(count * 3);
  pos.forEach((p, i) => { xyz[3 * i] = p[0]; xyz[3 * i + 1] = p[1]; xyz[3 * i + 2] = p[2]; });
  const neighbors = neighborSets.map((s) => Array.from(s));

  function nearest(p) {
    const f = faceOf(p);
    const w = barycentric(f, p);
    const i = Math.max(0, Math.min(n, Math.round(w[1] * n)));
    const j = Math.max(0, Math.min(n - i, Math.round(w[2] * n)));
    let cur = faceIds[f][idx(i, j)];
    let best = p[0] * xyz[3 * cur] + p[1] * xyz[3 * cur + 1] + p[2] * xyz[3 * cur + 2];
    for (;;) {
      let moved = false;
      for (const nb of neighbors[cur]) {
        const d = p[0] * xyz[3 * nb] + p[1] * xyz[3 * nb + 1] + p[2] * xyz[3 * nb + 2];
        if (d > best) { best = d; cur = nb; moved = true; }
      }
      if (!moved) return cur;
    }
  }

  return {
    n,
    count,
    xyz,
    neighbors,
    faceIds,
    latticeIndex: idx,
    pos: (i) => [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]],
    nearest,
  };
}
