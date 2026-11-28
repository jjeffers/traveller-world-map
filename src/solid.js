import { kmPerHex, fmtKm, drawScaleBar, worldRadiusKm } from './scale.js';
import { FACES, faceOf, barycentric, normalize } from './geodesic.js';
import { paletteFor, displayFrequency, buildIcosaDisplay, forceLandUnderSites } from './render.js';

const EDGE = 1.0514622;

function facePoint(f, w) {
  const [a, b, c] = FACES[f].v;
  return [
    w[0] * a[0] + w[1] * b[0] + w[2] * c[0],
    w[0] * a[1] + w[1] * b[1] + w[2] * c[1],
    w[0] * a[2] + w[1] * b[2] + w[2] * c[2],
  ];
}

function onSolid(p) {
  const f = faceOf(p);
  return { face: f, q: facePoint(f, barycentric(f, p)), p };
}

function netBarycentric(net, x, y) {
  const [[ax, ay], [bx, by], [cx, cy]] = net;
  const v0x = bx - ax, v0y = by - ay, v1x = cx - ax, v1y = cy - ay, v2x = x - ax, v2y = y - ay;
  const den = v0x * v1y - v1x * v0y;
  const wb = (v2x * v1y - v1x * v2y) / den;
  const wc = (v0x * v2y - v2x * v0y) / den;
  return [1 - wb - wc, wb, wc];
}

export function buildSolidModel(world, scale, style = 'hex') {
  const nd = displayFrequency(world, scale);
  const { dg, info } = buildIcosaDisplay(world, nd);
  forceLandUnderSites(world, info, (p) => dg.nearest(p));
  const pal = paletteFor(world.profile);
  const usedBiomes = new Set();
  const usedSymbols = new Set();
  const step = 1 / nd;
  const r = step / Math.sqrt(3);
  const faces = FACES.map((f, fi) => {
    const hexes = [];
    const ids = dg.faceIds[fi];
    for (let i = 0; i <= nd; i++) {
      for (let j = 0; j <= nd - i; j++) {
        const id = ids[dg.latticeIndex(i, j)];
        const wa = (nd - i - j) / nd, wb = i / nd, wc = j / nd;
        const x = wa * f.net[0][0] + wb * f.net[1][0] + wc * f.net[2][0];
        const y = wa * f.net[0][1] + wb * f.net[1][1] + wc * f.net[2][1];
        const pts = [];
        for (let k = 0; k < 6; k++) {
          const a = (Math.PI / 180) * (60 * k - 90);
          pts.push(facePoint(fi, netBarycentric(f.net, x + r * Math.cos(a), y + r * Math.sin(a))));
        }
        usedBiomes.add(info[id].biome);
        hexes.push({ id, pts, fill: pal[info[id].biome] });
      }
    }
    return { v: f.v, normal: f.normal, hexes };
  });

  const { grid, cells, marks } = world;
  const rivers = [];
  for (let c = 0; c < grid.count; c++) {
    if (!cells.river[c] || cells.downhill[c] < 0) continue;
    const a = onSolid(grid.pos(c)), b = onSolid(grid.pos(cells.downhill[c]));
    const ratio = cells.flow[c] / world.riverThreshold;
    rivers.push({ a, b, w: ratio > 8 ? 2 : ratio > 3 ? 1 : 0 });
  }
  if (rivers.length) usedSymbols.add('river');

  const symbols = [];
  const taken = new Map();
  const addAtCell = (id, kind, extra = {}) => {
    const n = taken.get(id) || 0;
    taken.set(id, n + 1);
    symbols.push({ ...onSolid(dg.pos(id)), kind, extra, offset: n === 0 ? 0 : (n % 2 ? 1 : -1) * 0.55 });
    usedSymbols.add(kind);
  };
  for (let id = 0; id < dg.count && style !== 'natural'; id++) {
    if (info[id].biome === 'mountain') { symbols.push({ ...onSolid(dg.pos(id)), kind: 'mountain', offset: 0 }); usedSymbols.add('mountain'); }
    else if (info[id].rough) { symbols.push({ ...onSolid(dg.pos(id)), kind: 'rough', offset: 0 }); usedSymbols.add('rough'); }
  }
  const at = (c) => dg.nearest(grid.pos(c));
  for (const c of marks.volcano) if (!cells.water[c]) addAtCell(at(c), 'volcano');
  for (const c of marks.crater) addAtCell(at(c), 'crater');
  for (const s of world.settlements) {
    if (s.capital && world.uwp.population >= 1) { symbols.push({ ...onSolid(dg.pos(at(s.cell))), kind: 'capital', offset: 0 }); usedSymbols.add('capital'); }
    addAtCell(at(s.cell), s.domed ? 'dome' : s.kind);
  }
  for (const e of world.extras) addAtCell(at(e.cell), e.kind, e);
  const rift = Array.from(marks.rift).map((c) => onSolid(grid.pos(c)));
  if (rift.length) usedSymbols.add('rift');
  const labels = world.features.filter((f) => f.cell != null).map((f) => ({ ...onSolid(grid.pos(f.cell)), text: f.label }));

  return {
    nd, dg, info, pal, faces, rivers, symbols, rift, labels,
    radiusKm: worldRadiusKm(world.uwp),
    scaleNote: `1 hex ≈ ${fmtKm(kmPerHex(world.uwp, nd, 'icosa'))} · bar true at disc centre${world.uwp.size === 0 ? ' · nominal planetoid' : ''}`,
    hexScreenRadius: EDGE / nd / Math.sqrt(3),
    usedBiomes: Array.from(usedBiomes),
    usedSymbols: Array.from(usedSymbols),
    palette: pal,
    fineStep: EDGE / grid.n,
  };
}

function mul(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    o[3 * r + c] = a[3 * r] * b[c] + a[3 * r + 1] * b[3 + c] + a[3 * r + 2] * b[6 + c];
  }
  return o;
}
const rotX = (t) => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
const rotY = (t) => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)];
const rotZ = (t) => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1];

function orthonormalize(m) {
  const x = normalize([m[0], m[1], m[2]]);
  let y = [m[3], m[4], m[5]];
  const d = x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  y = normalize([y[0] - d * x[0], y[1] - d * x[1], y[2] - d * x[2]]);
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return [...x, ...y, ...z];
}

const LIGHT = normalize([-0.45, 0.55, 0.7]);

export function createSolidView(container, model, opts = {}) {
  const globe = opts.shape === 'globe';
  let globeBuf = null;
  const canvas = document.createElement('canvas');
  canvas.className = 'solid-canvas';
  container.appendChild(canvas);
  const hint = document.createElement('div');
  hint.className = 'solid-hint';
  hint.textContent = 'Drag to rotate · double-click to start/stop spin';
  container.appendChild(hint);
  let ctx = canvas.getContext('2d');
  let M = mul(rotX(0.35), [0, 1, 0, 0, 0, 1, 1, 0, 0]);
  let spinning = true;
  let dragging = null;
  let raf = 0;
  let last = 0;
  let W = 0, Hh = 0, S = 0, CX = 0, CY = 0;
  let destroyed = false;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    W = container.clientWidth - 20;
    Hh = Math.max(320, Math.min(W * 0.7, window.innerHeight * 0.78));
    canvas.style.width = `${W}px`;
    canvas.style.height = `${Hh}px`;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(Hh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    S = Math.min(W, Hh) * 0.46;
    CX = W / 2;
    CY = Hh / 2;
    draw();
  }

  const view = (p) => [
    M[0] * p[0] + M[1] * p[1] + M[2] * p[2],
    M[3] * p[0] + M[4] * p[1] + M[5] * p[2],
    M[6] * p[0] + M[7] * p[1] + M[8] * p[2],
  ];
  const screen = (v) => [CX + v[0] * S, CY - v[1] * S];

  function draw() {
    ctx.clearRect(0, 0, W, Hh);
    const front = new Array(20);
    const hexR = model.hexScreenRadius * S;
    const lineW = Math.max(0.3, Math.min(0.8, hexR * 0.06));
    for (let fi = 0; fi < 20; fi++) {
      const n = view(model.faces[fi].normal);
      front[fi] = n[2] > 0.001 ? n : null;
    }
    if (globe) {
      const rat = Math.abs(ctx.getTransform().a) || 1;
      const D = Math.max(64, Math.min(1100, Math.round(2 * S * rat)));
      ctx.drawImage(globeImage(D), CX - S, CY - S, 2 * S, 2 * S);
      ctx.beginPath();
      ctx.arc(CX, CY, S, 0, Math.PI * 2);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#1d1d1d';
      ctx.stroke();
    }
    for (let fi = 0; fi < 20 && !globe; fi++) {
      const n = front[fi];
      if (!n) continue;
      const face = model.faces[fi];
      const tri = face.v.map((p) => screen(view(p)));
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tri[0][0], tri[0][1]);
      ctx.lineTo(tri[1][0], tri[1][1]);
      ctx.lineTo(tri[2][0], tri[2][1]);
      ctx.closePath();
      ctx.clip();
      ctx.lineWidth = lineW;
      ctx.strokeStyle = opts.netCanvas ? 'rgba(0,0,0,0.16)' : 'rgba(0,0,0,0.25)';
      if (opts.netCanvas) {
        const k = opts.netPxPerUnit;
        const [[Ax, Ay], [Bx, By], [Cx, Cy]] = FACES[fi].net.map(([x, y]) => [x * k, y * k]);
        const e1x = Bx - Ax, e1y = By - Ay, e2x = Cx - Ax, e2y = Cy - Ay;
        const f1x = tri[1][0] - tri[0][0], f1y = tri[1][1] - tri[0][1], f2x = tri[2][0] - tri[0][0], f2y = tri[2][1] - tri[0][1];
        const det = e1x * e2y - e2x * e1y;
        const l11 = (f1x * e2y - f2x * e1y) / det, l12 = (f2x * e1x - f1x * e2x) / det;
        const l21 = (f1y * e2y - f2y * e1y) / det, l22 = (f2y * e1x - f1y * e2x) / det;
        ctx.save();
        ctx.transform(l11, l21, l12, l22, tri[0][0] - (l11 * Ax + l12 * Ay), tri[0][1] - (l21 * Ax + l22 * Ay));
        ctx.drawImage(opts.netCanvas, 0, 0);
        ctx.restore();
      }
      for (const h of face.hexes) {
        if (opts.netCanvas && hexR <= 3) break;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const [x, y] = screen(view(h.pts[k]));
          if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.closePath();
        if (!opts.netCanvas) {
          ctx.fillStyle = h.fill;
          ctx.fill();
        }
        if (hexR > 3) ctx.stroke();
      }
      const lambert = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      const dark = 0.42 * (1 - lambert);
      ctx.beginPath();
      ctx.moveTo(tri[0][0], tri[0][1]);
      ctx.lineTo(tri[1][0], tri[1][1]);
      ctx.lineTo(tri[2][0], tri[2][1]);
      ctx.closePath();
      ctx.fillStyle = `rgba(0,0,0,${dark.toFixed(3)})`;
      ctx.fill();
      if (lambert > 0.85) {
        ctx.fillStyle = `rgba(255,255,255,${((lambert - 0.85) * 0.5).toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(tri[0][0], tri[0][1]);
      ctx.lineTo(tri[1][0], tri[1][1]);
      ctx.lineTo(tri[2][0], tri[2][1]);
      ctx.closePath();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#1d1d1d';
      ctx.stroke();
    }

    const vis = globe ? (o) => view(o.p)[2] > 0.03 : (o) => !!front[o.face];
    const place = globe ? (o) => screen(view(o.p)) : (o) => screen(view(o.q));
    const fs = model.fineStep * S;
    const widths = [fs * 0.35, fs * 0.6, fs * 0.9];
    ctx.strokeStyle = model.pal.shallows;
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      ctx.lineWidth = Math.max(0.6, widths[k]);
      ctx.beginPath();
      for (const r of model.rivers) {
        if (r.w !== k || !vis(r.a) || !vis(r.b)) continue;
        const a = place(r.a), b = place(r.b);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(43,32,26,0.75)';
    for (const d of model.rift) {
      if (!vis(d)) continue;
      const [x, y] = place(d);
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.8, fs * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of model.symbols) {
      if (!vis(s)) continue;
      const [x, y] = place(s);
      drawSymbol(ctx, s.kind, x + s.offset * hexR, y, Math.max(3, hexR), s.extra || {});
    }
    ctx.font = `italic ${Math.max(10, Math.min(15, hexR * 1.1))}px Georgia, serif`;
    ctx.textAlign = 'center';
    for (const l of model.labels) {
      if (!vis(l)) continue;
      const [x, y] = place(l);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.strokeText(l.text, x, y - hexR * 1.1);
      ctx.fillStyle = '#111';
      ctx.fillText(l.text, x, y - hexR * 1.1);
    }
    const pad = Math.max(8, Math.min(W, Hh) * 0.03);
    drawScaleBar(ctx, pad, Hh - pad - 20, S / model.radiusKm, Math.min(W * 0.3, S * 0.8), model.scaleNote);
  }

  function globeImage(D) {
    if (!globeBuf || globeBuf.D !== D) {
      const c = document.createElement('canvas');
      c.width = D;
      c.height = D;
      const cx = c.getContext('2d');
      globeBuf = { D, c, cx, img: cx.createImageData(D, D) };
    }
    const data = globeBuf.img.data;
    const tex = opts.globeTex;
    const tw = tex.width, th = tex.height, td = tex.data;
    const m = M;
    const twoPi = 2 * Math.PI;
    for (let py = 0; py < D; py++) {
      const y = 1 - ((py + 0.5) / D) * 2;
      for (let px = 0; px < D; px++) {
        const x = ((px + 0.5) / D) * 2 - 1;
        const r2 = x * x + y * y;
        const i = 4 * (py * D + px);
        if (r2 > 1) { data[i + 3] = 0; continue; }
        const z = Math.sqrt(1 - r2);
        const wx = m[0] * x + m[3] * y + m[6] * z;
        const wy = m[1] * x + m[4] * y + m[7] * z;
        const wz = m[2] * x + m[5] * y + m[8] * z;
        const lat = Math.asin(wz > 1 ? 1 : wz < -1 ? -1 : wz);
        const lon = Math.atan2(wy, wx);
        let tx = (((lon + Math.PI) / twoPi) * tw) | 0;
        if (tx >= tw) tx = tw - 1;
        let ty = (((Math.PI / 2 - lat) / Math.PI) * th) | 0;
        if (ty >= th) ty = th - 1;
        const ti = 4 * (ty * tw + tx);
        const lam = x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2];
        const sh = 0.5 + 0.6 * (lam > 0 ? lam : 0);
        data[i] = td[ti] * sh;
        data[i + 1] = td[ti + 1] * sh;
        data[i + 2] = td[ti + 2] * sh;
        const edge = (1 - Math.sqrt(r2)) * D * 0.5;
        data[i + 3] = edge >= 1 ? 255 : edge * 255;
      }
    }
    globeBuf.cx.putImageData(globeBuf.img, 0, 0);
    return globeBuf.c;
  }

  function tick(t) {
    if (destroyed) return;
    if (spinning && !dragging) {
      const dt = last ? Math.min(50, t - last) : 16;
      M = orthonormalize(mul(M, rotZ(dt * 0.00025)));
      draw();
    }
    last = t;
    raf = requestAnimationFrame(tick);
  }

  function hitTest(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left - CX) / S;
    const y = (CY - (clientY - rect.top)) / S;
    if (globe) {
      const r2 = x * x + y * y;
      if (r2 > 1) return null;
      const z = Math.sqrt(1 - r2);
      const p = normalize([M[0] * x + M[3] * y + M[6] * z, M[1] * x + M[4] * y + M[7] * z, M[2] * x + M[5] * y + M[8] * z]);
      return model.info[model.dg.nearest(p)];
    }
    for (let fi = 0; fi < 20; fi++) {
      const n = view(model.faces[fi].normal);
      if (n[2] <= 0.001) continue;
      const [a, b, c] = model.faces[fi].v.map(view);
      const v0x = b[0] - a[0], v0y = b[1] - a[1], v1x = c[0] - a[0], v1y = c[1] - a[1], v2x = x - a[0], v2y = y - a[1];
      const den = v0x * v1y - v1x * v0y;
      const wb = (v2x * v1y - v1x * v2y) / den;
      const wc = (v0x * v2y - v2x * v0y) / den;
      const wa = 1 - wb - wc;
      if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue;
      const p = normalize(facePoint(fi, [wa, wb, wc]));
      return model.info[model.dg.nearest(p)];
    }
    return null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    dragging = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
    dragging = { x: e.clientX, y: e.clientY };
    const k = 0.008;
    M = orthonormalize(mul(rotX(dy * k), mul(rotY(dx * k), M)));
    draw();
  });
  const endDrag = () => { dragging = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', () => { spinning = !spinning; });
  const onResize = () => resize();
  window.addEventListener('resize', onResize);

  resize();
  raf = requestAnimationFrame(tick);

  async function renderFrames({ size = 480, frames = 72, onProgress } = {}) {
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const octx = off.getContext('2d', { willReadFrequently: true });
    const saved = { ctx, W, Hh, S, CX, CY, M };
    const out = [];
    try {
      for (let i = 0; i < frames; i++) {
        ctx = octx; W = size; Hh = size; S = size * 0.46; CX = size / 2; CY = size / 2;
        M = mul(saved.M, rotZ((2 * Math.PI * i) / frames));
        octx.setTransform(1, 0, 0, 1, 0, 0);
        draw();
        octx.globalCompositeOperation = 'destination-over';
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, size, size);
        octx.globalCompositeOperation = 'source-over';
        out.push(octx.getImageData(0, 0, size, size));
        ({ ctx, W, Hh, S, CX, CY, M } = saved);
        if (onProgress) onProgress((i + 1) / frames);
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      ({ ctx, W, Hh, S, CX, CY, M } = saved);
    }
    return out;
  }

  return {
    canvas,
    hitTest,
    renderFrames,
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    },
  };
}

function drawSymbol(ctx, kind, x, y, s, extra) {
  ctx.lineJoin = 'round';
  const circle = (r, fill, stroke, lw) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
  };
  switch (kind) {
    case 'mountain':
      ctx.beginPath();
      ctx.moveTo(x - 0.55 * s, y + 0.3 * s);
      ctx.lineTo(x - 0.15 * s, y - 0.35 * s);
      ctx.lineTo(x + 0.1 * s, y + 0.05 * s);
      ctx.lineTo(x + 0.3 * s, y - 0.2 * s);
      ctx.lineTo(x + 0.6 * s, y + 0.3 * s);
      ctx.lineWidth = Math.max(0.8, s * 0.1);
      ctx.strokeStyle = '#3b2c20';
      ctx.stroke();
      break;
    case 'rough':
      ctx.beginPath();
      ctx.moveTo(x - 0.4 * s, y + 0.2 * s);
      ctx.lineTo(x - 0.15 * s, y - 0.15 * s);
      ctx.lineTo(x + 0.1 * s, y + 0.2 * s);
      ctx.lineWidth = Math.max(0.6, s * 0.07);
      ctx.strokeStyle = 'rgba(59,44,32,0.7)';
      ctx.stroke();
      break;
    case 'volcano':
      ctx.beginPath();
      ctx.moveTo(x - 0.55 * s, y + 0.4 * s);
      ctx.lineTo(x - 0.15 * s, y - 0.3 * s);
      ctx.lineTo(x + 0.15 * s, y - 0.3 * s);
      ctx.lineTo(x + 0.55 * s, y + 0.4 * s);
      ctx.closePath();
      ctx.fillStyle = '#5a3b2a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y - 0.42 * s, 0.14 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#e0492b';
      ctx.fill();
      break;
    case 'crater': circle(0.45 * s, null, 'rgba(43,38,34,0.8)', Math.max(0.7, s * 0.09)); break;
    case 'outpost': circle(0.22 * s, '#fff', '#111', Math.max(0.7, s * 0.08)); break;
    case 'town': circle(0.24 * s, '#111'); break;
    case 'city': circle(0.36 * s, '#b3202a', '#111', Math.max(0.6, s * 0.06)); break;
    case 'megacity':
      ctx.fillStyle = '#b3202a';
      ctx.fillRect(x - 0.42 * s, y - 0.42 * s, 0.84 * s, 0.84 * s);
      ctx.lineWidth = Math.max(0.6, s * 0.06);
      ctx.strokeStyle = '#111';
      ctx.strokeRect(x - 0.42 * s, y - 0.42 * s, 0.84 * s, 0.84 * s);
      break;
    case 'dome':
      ctx.beginPath();
      ctx.arc(x, y + 0.2 * s, 0.4 * s, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = '#cfe6f2';
      ctx.fill();
      ctx.lineWidth = Math.max(0.7, s * 0.08);
      ctx.strokeStyle = '#111';
      ctx.stroke();
      break;
    case 'capital': circle(0.58 * s, null, '#111', Math.max(0.7, s * 0.08)); break;
    case 'starport':
      if (extra.highport) {
        ctx.beginPath();
        ctx.ellipse(x, y, 0.8 * s, 0.32 * s, 0, 0, Math.PI * 2);
        ctx.setLineDash([s * 0.15, s * 0.1]);
        ctx.lineWidth = Math.max(0.6, s * 0.06);
        ctx.strokeStyle = '#111';
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - 0.4 * s, y - 0.4 * s, 0.8 * s, 0.8 * s);
      ctx.lineWidth = Math.max(0.7, s * 0.08);
      ctx.strokeStyle = '#111';
      ctx.strokeRect(x - 0.4 * s, y - 0.4 * s, 0.8 * s, 0.8 * s);
      ctx.fillStyle = '#111';
      ctx.font = `700 ${0.62 * s}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(extra.grade || '', x, y + 0.22 * s);
      break;
    case 'naval':
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = (Math.PI / 5) * k - Math.PI / 2;
        const rr = k % 2 ? 0.2 * s : 0.48 * s;
        if (k) ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); else ctx.moveTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
      }
      ctx.closePath();
      ctx.fillStyle = '#f2c230';
      ctx.fill();
      ctx.lineWidth = Math.max(0.5, s * 0.05);
      ctx.strokeStyle = '#111';
      ctx.stroke();
      break;
    case 'scout':
      ctx.beginPath();
      ctx.moveTo(x, y - 0.45 * s);
      ctx.lineTo(x + 0.42 * s, y + 0.35 * s);
      ctx.lineTo(x - 0.42 * s, y + 0.35 * s);
      ctx.closePath();
      ctx.fillStyle = '#3aa0d8';
      ctx.fill();
      ctx.lineWidth = Math.max(0.5, s * 0.05);
      ctx.strokeStyle = '#111';
      ctx.stroke();
      break;
    default: break;
  }
}

