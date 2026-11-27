import { makeRng } from './rng.js';
import {
  TERRAINS, COLUMN_2D, COLUMN_1D, CATEGORY_NAMES, ANIMAL_TYPES, ATTRIBUTES, ATTRIBUTE_NAMES, REROLL, SIZES, WEAPONS, ARMOR,
  WEAPON_DICE, SIZE_WORLD_DM, ATTRIBUTE_WORLD_DM, WEAPON_DM, ARMOR_DM, CHARACTERISTICS, SOURCE,
} from './fauna-tables.js';

export const OPEN_OCEAN = ['surface', 'depths', 'bottom'];
const TERRAIN_ORDER = Object.keys(TERRAINS);
const TWO_DICE_SHARE = 0.15;
const MIN_COVERAGE = 0.002;
const SEA_TERRAINS = new Set(['surface', 'shallows', 'depths', 'bottom', 'seacave', 'sargasso']);

function slopes(world) {
  const { grid, elev, cells } = world;
  const out = new Float32Array(grid.count);
  for (let c = 0; c < grid.count; c++) {
    if (cells.water[c]) continue;
    let m = 0;
    for (const nb of grid.neighbors[c]) m = Math.max(m, Math.abs(elev[nb] - elev[c]));
    out[c] = m;
  }
  return out;
}

function percentile(values, q) {
  if (!values.length) return Infinity;
  const s = Float32Array.from(values).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

export function encounterTerrain(world) {
  const { grid, cells, elev, seaLevel, marks } = world;
  const N = grid.count;
  const slope = slopes(world);
  const landSlopes = [];
  for (let c = 0; c < N; c++) if (!cells.water[c] && !cells.lake[c]) landSlopes.push(slope[c]);
  const brokenAt = percentile(landSlopes, 0.88);
  const roughAt = percentile(landSlopes, 0.7);
  let minElev = Infinity;
  for (let c = 0; c < N; c++) if (elev[c] < minElev) minElev = elev[c];
  const depthSpan = Number.isFinite(seaLevel) ? Math.max(1e-6, seaLevel - minElev) : 1;
  const terrain = new Array(N);
  for (let c = 0; c < N; c++) {
    const b = cells.biome[c];
    if (cells.lake[c]) { terrain[c] = 'shallows'; continue; }
    if (cells.water[c]) {
      if (b === 'seaice') terrain[c] = 'depths';
      else if (b === 'shallows' || (seaLevel - elev[c]) / depthSpan < 0.12) terrain[c] = 'shallows';
      else terrain[c] = 'ocean';
      continue;
    }
    if (marks.rift.has(c)) { terrain[c] = 'chasm'; continue; }
    if (marks.crater.has(c)) { terrain[c] = 'crater'; continue; }
    if (cells.river[c]) { terrain[c] = 'river'; continue; }
    if (cells.coast[c] && b !== 'mountain' && b !== 'ice' && b !== 'urban') { terrain[c] = 'beach'; continue; }
    switch (b) {
      case 'mountain': terrain[c] = 'mountain'; continue;
      case 'forest': terrain[c] = 'forest'; continue;
      case 'jungle': terrain[c] = 'jungle'; continue;
      case 'swamp': terrain[c] = cells.temp[c] > 12 ? 'swamp' : 'marsh'; continue;
      case 'desert': case 'saltflat': case 'dustsea': terrain[c] = 'desert'; continue;
      case 'grassland': case 'farmland': terrain[c] = 'prairie'; continue;
      case 'urban': case 'wasteland': case 'ice': terrain[c] = 'clear'; continue;
      default: break;
    }
    if (slope[c] >= brokenAt) terrain[c] = cells.moist[c] < 0.4 ? 'broken' : 'rough';
    else if (slope[c] >= roughAt) terrain[c] = 'rough';
    else terrain[c] = 'clear';
  }
  return terrain;
}

export function terrainLabel(key) {
  if (key === 'ocean') return 'Open ocean (Surface, Depths, Bottom)';
  return TERRAINS[key]?.label || key;
}

function census(world, terrain, rng) {
  const { uwp, cells, grid } = world;
  const count = {};
  for (const t of terrain) count[t] = (count[t] || 0) + 1;
  const N = grid.count;
  const cover = {};
  for (const [k, n] of Object.entries(count)) {
    if (k === 'ocean') for (const o of OPEN_OCEAN) cover[o] = (cover[o] || 0) + n / N;
    else cover[k] = (cover[k] || 0) + n / N;
  }
  const extras = [];
  const relief = (cover.mountain || 0) + (cover.rough || 0) + (cover.broken || 0) + (cover.chasm || 0);
  if (relief > 0.02) extras.push(['cave', 'Caverns under the high ground']);
  let cliffs = 0;
  for (let c = 0; c < N; c++) if (cells.coast[c] && (cells.biome[c] === 'mountain' || terrain[c] === 'rough' || terrain[c] === 'broken')) cliffs++;
  if (cliffs > N * 0.002) extras.push(['seacave', 'Sea caves along the rocky coasts']);
  let warmOpen = 0;
  for (let c = 0; c < N; c++) if (terrain[c] === 'ocean' && cells.temp[c] > 18) warmOpen++;
  if (uwp.hydrographics >= 6 && warmOpen > N * 0.1 && rng.d6(2) >= 8) extras.push(['sargasso', 'Drifting weed mats in the warm ocean gyres']);
  const ruinRoll = rng.d6(2) + (uwp.population >= 7 ? 2 : 0) + (uwp.population === 0 ? 1 : 0);
  if (ruinRoll >= 10) extras.push(['ruins', uwp.population === 0 ? 'Ruins of an earlier settlement' : 'Abandoned districts and old city ruins']);
  for (const k of Object.keys(cover)) if (cover[k] < MIN_COVERAGE && k !== 'chasm' && k !== 'crater') delete cover[k];
  for (const [k] of extras) cover[k] = 0;
  let sea = 0;
  for (let c = 0; c < N; c++) if (cells.water[c] || cells.lake[c]) sea++;
  return { cover, extras: Object.fromEntries(extras), seaFraction: sea / N };
}

function rollDice(rng, n) {
  return n > 0 ? rng.d6(n) : 0;
}

function parseHits(spec, rng) {
  const [a, b] = spec.split('/').map((s) => (s === '0' ? 0 : rollDice(rng, parseInt(s, 10))));
  return [a, b];
}

function weaponDice(weapons) {
  let dice = 0;
  for (const part of weapons.replace(/^as /, '').split(' and ')) dice += WEAPON_DICE[part.replace(/[+-]\d+$/, '').trim()] || 0;
  return dice;
}

function rollWounds(rng, dice, mod) {
  let v = rollDice(rng, dice);
  if (mod.startsWith('-')) v -= rollDice(rng, parseInt(mod.slice(1), 10));
  else if (mod.startsWith('+')) v += rollDice(rng, parseInt(mod.slice(1), 10));
  else if (mod.startsWith('x')) v *= parseInt(mod.slice(1), 10);
  return Math.max(1, v);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rollOnTable(rng, table, dm) {
  let r = table[clamp(rng.d6(2) + dm, 1, 20)];
  if (r !== REROLL) return r;
  for (let i = 0; i < 20; i++) {
    r = table[clamp(rng.d6(2) + dm + 6, 1, 20)];
    if (r !== REROLL) return r;
  }
  return table[20];
}

function characteristic(rng, spec) {
  return typeof spec === 'string' ? 0 : rng.d6() + spec;
}

function makeAnimal(rng, category, terrainKey, world, life) {
  const t = TERRAINS[terrainKey];
  const { size, atmosphere } = world.uwp;
  const [type, qtyDice] = ANIMAL_TYPES[category][clamp(rng.d6(2) + t.type, 0, 13)];
  let attr = ATTRIBUTES[t.attr][clamp(rng.d6(2) + ATTRIBUTE_WORLD_DM(size, atmosphere), 2, 12)];
  if (attr && attr[0] === 'F' && (terrainKey === 'depths' || terrainKey === 'bottom' || terrainKey === 'seacave')) attr = ['S', 0];
  if (attr && life.thinAir && attr[0] !== 'A') attr = null;
  const flyer = attr?.[0] === 'F';
  const sizeDm = (flyer ? 0 : t.size) + (attr ? attr[1] : 0) + SIZE_WORLD_DM(size);
  const [weight, hitSpec, woundMod] = rollOnTable(rng, SIZES, sizeDm);
  const weapons = WEAPONS[clamp(rng.d6(2) + WEAPON_DM[category], 1, 20)];
  const armor = flyer || attr?.[0] === 'T' ? 'none' : rollOnTable(rng, ARMOR, ARMOR_DM[category]);
  const ch = CHARACTERISTICS[type];
  const attack = characteristic(rng, ch.attack);
  const flee = characteristic(rng, ch.flee);
  const speed = Math.max(ch.speed[1], rng.d6() + ch.speed[0]);
  const codes = category === 'H' ? `F${flee} A${attack} S${speed}` : `A${attack} F${flee} S${speed}`;
  const edible = life.edibleDm === null || weapons === 'stinger' ? false : rng.d6(2) + life.edibleDm >= 5;
  const meat = edible ? Math.max(1, Math.round((weight * rng.d6() * 5) / 100)) : 0;
  const qty = qtyDice ? rng.d6(qtyDice) : 1;
  const adj = attr ? `${ATTRIBUTE_NAMES[attr[0]]} ` : '';
  return {
    kind: 'animal',
    category: CATEGORY_NAMES[category],
    qty,
    attribute: attr ? ATTRIBUTE_NAMES[attr[0]] : null,
    type,
    name: `${qty} ${adj}${qty > 1 ? `${type}s` : type}`,
    weight,
    hits: parseHits(hitSpec, rng),
    armor,
    wounds: rollWounds(rng, weaponDice(weapons), woundMod),
    weapons,
    codes,
    special: [ch.attack, ch.flee].filter((s) => typeof s === 'string'),
    edible,
    meat,
  };
}

function lifeProfile(world) {
  const { uwp, profile } = world;
  const a = uwp.atmosphere;
  const notes = [];
  if (a === 0) {
    return { level: 'none', notes: ['Airless world: no animal life of any consequence (Book 3, Common Sense).'] };
  }
  const life = { level: 'normal', thinAir: a === 1, edibleDm: a >= 2 && a <= 9 ? (profile.tainted ? -3 : 0) : null, notes };
  if (a === 1) {
    life.level = 'sparse';
    notes.push('Trace atmosphere: life is scarce, every terrain uses a one-die column, and flyers and swimmers are almost non-existent.');
  }
  if (a >= 10) notes.push('Exotic, corrosive or insidious atmosphere: alien biochemistry, nothing is edible.');
  else if (life.edibleDm === null) notes.push('Atmosphere outside 2–9: animals are inedible.');
  else notes.push(`Edible on 5+ (2D${profile.tainted ? ', DM -3 for tainted air' : ''}), unless armed with a stinger; 5–30% of body weight is meat.`);
  if (!profile.vegetation) notes.push('Little or no plant cover: herbivores are filter feeders and grazers on mats and lichens.');
  if (uwp.hydrographics === 0) notes.push('No surface liquid: no sea columns.');
  return life;
}

export function buildEcology(world) {
  const life = lifeProfile(world);
  const terrain = encounterTerrain(world);
  const rng = makeRng(`${world.uwp.code}|${world.seed}|fauna`);
  const { cover, extras, seaFraction } = census(world, terrain, rng.fork('census'));
  const { size, atmosphere } = world.uwp;
  const dms = {
    attributes: ATTRIBUTE_WORLD_DM(size, atmosphere),
    size: SIZE_WORLD_DM(size),
  };
  const result = { source: SOURCE, life: life.level, notes: life.notes, dms, terrain, tables: [] };
  if (life.level === 'none') return result;
  const keys = TERRAIN_ORDER.filter((k) => k in cover);
  for (const key of keys) {
    const coverage = cover[key];
    const domain = SEA_TERRAINS.has(key) ? seaFraction : 1 - seaFraction;
    const share = domain > 0 ? coverage / domain : 0;
    const twoDice = life.level === 'normal' && share >= TWO_DICE_SHARE;
    const column = twoDice ? COLUMN_2D : COLUMN_1D;
    const trng = rng.fork(key);
    const rows = Object.entries(column).map(([die, cat]) => {
      if (cat === 'E') return { die: +die, kind: 'event', name: 'Event', category: 'Event' };
      return { die: +die, ...makeAnimal(trng, cat, key, world, life) };
    });
    result.tables.push({
      key,
      label: TERRAINS[key].label,
      equiv: TERRAINS[key].equiv,
      coverage,
      share,
      domain: SEA_TERRAINS.has(key) ? 'sea' : 'land',
      extra: extras[key] || null,
      dice: twoDice ? 2 : 1,
      typeDm: TERRAINS[key].type,
      sizeDm: TERRAINS[key].size,
      rows,
    });
  }
  return result;
}

function fmtDm(v) {
  return v > 0 ? `+${v}` : v < 0 ? `${v}` : '—';
}

export function coverageText(t) {
  if (t.extra) return t.extra;
  const pct = (v) => (v < 0.01 ? '<1' : Math.round(v * 100));
  return `${pct(t.coverage)}% of surface, ${pct(t.share)}% of ${t.domain}`;
}

export function ecologyMarkdown(eco, title) {
  const lines = [`# Animal encounters: ${title}`, '', `Source: ${eco.source}.`, ''];
  for (const n of eco.notes) lines.push(`- ${n}`);
  if (eco.life === 'none') return lines.join('\n');
  lines.push('- Check twice a day (travelling and halted): an encounter occurs on 5–6 on 1D.');
  lines.push(`- World DMs: attributes ${fmtDm(eco.dms.attributes)}, size ${fmtDm(eco.dms.size)}.`, '');
  for (const t of eco.tables) {
    const share = t.extra ? t.extra : coverageText(t);
    lines.push(`## ${t.label.toUpperCase()} terrain (${t.equiv}), ${t.dice}D column`, '', `${share}. Type DM ${fmtDm(t.typeDm)}, size DM ${fmtDm(t.sizeDm)}.`, '');
    lines.push('| Die | Animal | Weight | Hits | Armor | Wounds & weapons | Behaviour | Meat |', '|---|---|---|---|---|---|---|---|');
    for (const r of t.rows) {
      if (r.kind === 'event') { lines.push(`| ${r.die} | Event |  |  |  |  |  |  |`); continue; }
      lines.push(`| ${r.die} | ${r.name} | ${r.weight} kg | ${r.hits[0]}/${r.hits[1]} | ${r.armor} | ${r.wounds} ${r.weapons} | ${r.codes} | ${r.edible ? `${r.meat} kg` : '—'} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
