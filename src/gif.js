function key15(r, g, b) {
  return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
}

export function buildPalette(frames, maxColors = 256) {
  const count = new Uint32Array(32768);
  const sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  const stride = Math.max(1, Math.floor(frames.length / 8));
  for (let f = 0; f < frames.length; f += stride) {
    const d = frames[f].data;
    for (let i = 0; i < d.length; i += 4) {
      const k = key15(d[i], d[i + 1], d[i + 2]);
      count[k]++;
      sr[k] += d[i]; sg[k] += d[i + 1]; sb[k] += d[i + 2];
    }
  }
  const keys = [];
  for (let k = 0; k < 32768; k++) if (count[k]) keys.push(k);
  keys.sort((a, b) => count[b] - count[a]);
  const palette = [];
  for (const k of keys.slice(0, maxColors)) {
    palette.push([Math.round(sr[k] / count[k]), Math.round(sg[k] / count[k]), Math.round(sb[k] / count[k])]);
  }
  while (palette.length < maxColors) palette.push([0, 0, 0]);
  return palette;
}

function makeMapper(palette) {
  const cache = new Int16Array(32768).fill(-1);
  return (r, g, b) => {
    const k = key15(r, g, b);
    let idx = cache[k];
    if (idx >= 0) return idx;
    let best = 0, bd = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const dr = p[0] - r, dg = p[1] - g, db = p[2] - b;
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    cache[k] = best;
    return best;
  };
}

class ByteWriter {
  constructor() { this.chunks = []; this.buf = new Uint8Array(1 << 16); this.len = 0; }
  byte(b) {
    if (this.len === this.buf.length) { this.chunks.push(this.buf); this.buf = new Uint8Array(1 << 16); this.len = 0; }
    this.buf[this.len++] = b;
  }
  bytes(arr) { for (const b of arr) this.byte(b); }
  u16(v) { this.byte(v & 255); this.byte((v >> 8) & 255); }
  str(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); }
  result() {
    const total = this.chunks.reduce((s, c) => s + c.length, 0) + this.len;
    const out = new Uint8Array(total);
    let o = 0;
    for (const c of this.chunks) { out.set(c, o); o += c.length; }
    out.set(this.buf.subarray(0, this.len), o);
    return out;
  }
}

function lzw(w, indices, minCodeSize = 8) {
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let next = eoi + 1;
  let dict = new Map();
  let bitBuf = 0, bitCount = 0;
  const block = [];
  const flushBlock = () => {
    if (!block.length) return;
    w.byte(block.length);
    w.bytes(block);
    block.length = 0;
  };
  const emit = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      block.push(bitBuf & 255);
      if (block.length === 255) flushBlock();
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };
  w.byte(minCodeSize);
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i];
    const k = (prefix << 8) | c;
    const found = dict.get(k);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (next < 4096) {
      dict.set(k, next++);
      if (next > (1 << codeSize) && codeSize < 12) codeSize++;
    } else {
      emit(clear);
      dict = new Map();
      codeSize = minCodeSize + 1;
      next = eoi + 1;
    }
    prefix = c;
  }
  emit(prefix);
  emit(eoi);
  if (bitCount > 0) { block.push(bitBuf & 255); if (block.length === 255) flushBlock(); }
  flushBlock();
  w.byte(0);
}

export async function encodeGif(frames, width, height, { delayCs = 6, onProgress } = {}) {
  const palette = buildPalette(frames);
  const map = makeMapper(palette);
  const w = new ByteWriter();
  w.str('GIF89a');
  w.u16(width);
  w.u16(height);
  w.byte(0xf7);
  w.byte(0);
  w.byte(0);
  for (const [r, g, b] of palette) { w.byte(r); w.byte(g); w.byte(b); }
  w.byte(0x21); w.byte(0xff); w.byte(11); w.str('NETSCAPE2.0'); w.byte(3); w.byte(1); w.u16(0); w.byte(0);
  const indices = new Uint8Array(width * height);
  for (let f = 0; f < frames.length; f++) {
    const d = frames[f].data;
    for (let i = 0, p = 0; p < indices.length; i += 4, p++) indices[p] = map(d[i], d[i + 1], d[i + 2]);
    w.byte(0x21); w.byte(0xf9); w.byte(4); w.byte(0); w.u16(delayCs); w.byte(0); w.byte(0);
    w.byte(0x2c); w.u16(0); w.u16(0); w.u16(width); w.u16(height); w.byte(0);
    lzw(w, indices);
    if (onProgress) onProgress((f + 1) / frames.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  w.byte(0x3b);
  return w.result();
}
