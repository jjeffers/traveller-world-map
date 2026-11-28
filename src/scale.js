export const ICOSA_EDGE_ARC = Math.acos(1 / Math.sqrt(5));
const PLANETOID_DIAMETER_KM = 400;

export function worldRadiusKm(uwp) {
  return (uwp.size > 0 ? uwp.size * 1600 : PLANETOID_DIAMETER_KM) / 2;
}

export function kmPerHex(uwp, nd, projection) {
  const R = worldRadiusKm(uwp);
  return projection === 'flat' ? (2 * Math.PI * R) / (5 * nd) : (R * ICOSA_EDGE_ARC) / nd;
}

export function niceKm(maxKm) {
  const p = 10 ** Math.floor(Math.log10(maxKm));
  for (const m of [5, 2, 1]) if (m * p <= maxKm) return m * p;
  return p;
}

export function fmtKm(km) {
  return `${Math.round(km).toLocaleString('en-US')} km`;
}

function layout(pxPerKm, maxPx) {
  const km = niceKm(maxPx / pxPerKm);
  const segs = String(km)[0] === '2' ? 4 : 5;
  return { km, len: km * pxPerKm, segs };
}

export function scaleBarSvg(x, y, pxPerKm, maxPx, note, unit = 1) {
  const { km, len, segs } = layout(pxPerKm, maxPx);
  const h = 6 * unit;
  const fs = 11 * unit;
  const rects = [];
  for (let i = 0; i < segs; i++) {
    rects.push(`<rect x="${(x + (i * len) / segs).toFixed(1)}" y="${y.toFixed(1)}" width="${(len / segs).toFixed(1)}" height="${h.toFixed(1)}" fill="${i % 2 ? '#fff' : '#111'}"/>`);
  }
  return `<g class="scale-bar" font-family="ui-sans-serif,system-ui,sans-serif" font-size="${fs.toFixed(1)}" fill="#111">
<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${len.toFixed(1)}" height="${h.toFixed(1)}" fill="none" stroke="#111" stroke-width="${unit.toFixed(2)}"/>${rects.join('')}
<text x="${x.toFixed(1)}" y="${(y + h + fs * 1.1).toFixed(1)}" text-anchor="start">0</text>
<text x="${(x + len).toFixed(1)}" y="${(y + h + fs * 1.1).toFixed(1)}" text-anchor="middle">${fmtKm(km)}</text>
<text x="${(x + len + fs * 2.8).toFixed(1)}" y="${(y + h).toFixed(1)}" fill="#555">${note}</text>
</g>`;
}

export function drawScaleBar(ctx, x, y, pxPerKm, maxPx, note) {
  const { km, len, segs } = layout(pxPerKm, maxPx);
  ctx.save();
  ctx.lineWidth = 1;
  for (let i = 0; i < segs; i++) {
    ctx.fillStyle = i % 2 ? '#fff' : '#111';
    ctx.fillRect(x + (i * len) / segs, y, len / segs, 6);
  }
  ctx.strokeStyle = '#111';
  ctx.strokeRect(x, y, len, 6);
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  const label = (t, tx, ty, align) => {
    ctx.textAlign = align;
    ctx.strokeText(t, tx, ty);
    ctx.fillStyle = '#111';
    ctx.fillText(t, tx, ty);
  };
  label('0', x, y + 19, 'left');
  label(fmtKm(km), x + len, y + 19, 'center');
  label(note, x, y - 6, 'left');
  ctx.restore();
}
