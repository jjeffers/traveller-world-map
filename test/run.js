import assert from 'node:assert/strict';
import { parseUwp, tradeCodes } from '../src/uwp.js';
import { generateWorld, summary } from '../src/generate.js';
import { renderMap } from '../src/render.js';
import { buildEcology } from '../src/fauna.js';
import { TERRAINS } from '../src/fauna-tables.js';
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

test('encounter tables are deterministic and cover the map terrain', () => {
  const a = buildEcology(generateWorld('A788899-C', 'eco'));
  const b = buildEcology(generateWorld('A788899-C', 'eco'));
  assert.deepEqual(a.tables, b.tables);
  const keys = a.tables.map((t) => t.key);
  for (const k of ['surface', 'depths', 'bottom', 'clear']) assert.ok(keys.includes(k), `missing ${k}`);
  for (const t of a.tables) {
    assert.ok(t.key in TERRAINS);
    assert.equal(t.rows.length, t.dice === 2 ? 11 : 6);
    for (const r of t.rows) {
      if (r.kind === 'event') continue;
      assert.ok(r.qty >= 1 && r.weight >= 1 && r.wounds >= 1, JSON.stringify(r));
      assert.match(r.codes, /^[AF]\d+ [AF]\d+ S\d$/);
      assert.ok(!r.name.includes('undefined'));
    }
  }
});

test('airless worlds have no animal life; dry worlds have no sea columns', () => {
  assert.equal(buildEcology(generateWorld('B200453-9', 'eco')).tables.length, 0);
  const dry = buildEcology(generateWorld('E8A0300-5', 'eco'));
  assert.ok(dry.tables.length > 0);
  assert.ok(!dry.tables.some((t) => TERRAINS[t.key].attr === 'sea'));
});

test('trace atmosphere gives sparse one-die columns without flyers or swimmers', () => {
  const eco = buildEcology(generateWorld('X110000-0', 'eco'));
  assert.equal(eco.life, 'sparse');
  for (const t of eco.tables) {
    assert.equal(t.dice, 1);
    for (const r of t.rows) assert.ok(r.attribute !== 'Flying' && r.attribute !== 'Swimming');
  }
});

console.log(`\n${passed} passed`);
