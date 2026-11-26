import assert from 'node:assert/strict';
import { parseUwp, tradeCodes } from '../src/uwp.js';
import { generateWorld, summary } from '../src/generate.js';
import { renderMap } from '../src/render.js';
import { makeNaturalSampler, rasterEquirect, rasterNet } from '../src/texture.js';

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log(`ok  ${name}`); }
  catch (e) { console.error(`FAIL ${name}\n  ${e.message}`); process.exitCode = 1; }
};

test('parses a standard UWP', () => {
  const u = parseUwp('A788899-C');
  assert.deepEqual([u.starport, u.size, u.atmosphere, u.hydrographics, u.population, u.government, u.law, u.tech], ['A', 7, 8, 8, 8, 9, 9, 12]);
});

test('parses lower case, no hyphen, and a name prefix', () => {
  assert.equal(parseUwp('Regina b788899c').code, 'B788899-C');
});

test('rejects nonsense', () => {
  assert.throws(() => parseUwp('hello'));
  assert.throws(() => parseUwp('AG88899-C'));
});

test('trade codes', () => {
  assert.deepEqual(tradeCodes(parseUwp('A788899-C')), ['Ri']);
  assert.ok(tradeCodes(parseUwp('A000977-D')).includes('As'));
  assert.ok(tradeCodes(parseUwp('C9C6A75-9')).includes('Fl'));
  assert.ok(tradeCodes(parseUwp('B9DA523-8')).includes('Wa'));
});

test('same UWP and seed give the same map', () => {
  const a = renderMap(generateWorld('B9D5523-8', 's1'), { projection: 'icosa' }).svg;
  const b = renderMap(generateWorld('B9D5523-8', 's1'), { projection: 'icosa' }).svg;
  assert.equal(a, b);
});

test('different seeds give different maps', () => {
  const a = renderMap(generateWorld('B9D5523-8', 's1')).svg;
  const b = renderMap(generateWorld('B9D5523-8', 's2')).svg;
  assert.notEqual(a, b);
});

test('water fraction follows hydrographics', () => {
  for (let h = 1; h <= 9; h++) {
    const w = generateWorld(`B7${'8'}${h.toString(16).toUpperCase()}523-8`, 'hydro');
    const f = summary(w).waterFraction;
    assert.ok(Math.abs(f - h / 10) < 0.07, `hydro ${h} gave ${f.toFixed(2)}`);
  }
});

test('hydro 0 has no open water, hydro A is mostly water', () => {
  assert.equal(summary(generateWorld('C560000-0', 'x')).waterFraction, 0);
  assert.ok(summary(generateWorld('C66A000-0', 'x')).waterFraction > 0.9);
});

test('population drives settlement count', () => {
  assert.equal(generateWorld('X560000-0', 'p').settlements.length, 0);
  const few = generateWorld('C566300-5', 'p').settlements.length;
  const many = generateWorld('C566900-5', 'p').settlements.length;
  assert.ok(many > few, `${many} vs ${few}`);
});

test('vacuum worlds have no rivers or vegetation', () => {
  const w = generateWorld('B200453-A', 'v');
  assert.equal(Array.from(w.cells.river).reduce((s, x) => s + x, 0), 0);
  const counts = summary(w).counts;
  for (const b of ['forest', 'jungle', 'grassland', 'swamp']) assert.ok(!counts[b], b);
});

test('starport X has no starport symbol, A has one', () => {
  assert.ok(!generateWorld('X560000-0', 'p').extras.some((e) => e.kind === 'starport'));
  assert.ok(generateWorld('A560000-0', 'p').extras.some((e) => e.kind === 'starport'));
});

test('flat projection renders', () => {
  const out = renderMap(generateWorld('A788899-C', 'f'), { projection: 'flat', scale: 'detail' });
  assert.ok(out.svg.startsWith('<svg'));
  assert.ok(out.hover.length > 100);
});

test('natural terrain rasters are fully painted', () => {
  for (const u of ['B9D5523-8', 'B200453-A', 'C9C6A75-9']) {
    const smp = makeNaturalSampler(generateWorld(u, 't'));
    const eq = rasterEquirect(smp, 120);
    for (let i = 0; i < eq.data.length; i += 4) assert.equal(eq.data[i + 3], 255);
    const net = rasterNet(smp, 30);
    let painted = 0;
    for (let i = 3; i < net.data.length; i += 4) if (net.data[i]) painted++;
    const frac = painted / (net.width * net.height);
    assert.ok(frac > 0.5 && frac < 0.75, `${u} net coverage ${frac.toFixed(2)}`);
  }
});

console.log(`\n${passed} passed`);
