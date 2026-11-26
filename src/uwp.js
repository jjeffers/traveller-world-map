const EHEX = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function ehex(ch) {
  const v = EHEX.indexOf(String(ch).toUpperCase());
  return v < 0 ? null : v;
}

const STARPORTS = {
  A: 'Excellent: refined fuel, shipyard (starships), highport',
  B: 'Good: refined fuel, shipyard (spacecraft), highport',
  C: 'Routine: unrefined fuel, repair facilities',
  D: 'Poor: unrefined fuel, no repairs',
  E: 'Frontier: bare landing area',
  X: 'None',
};

const ATMOSPHERES = [
  'None (vacuum)', 'Trace', 'Very thin, tainted', 'Very thin', 'Thin, tainted', 'Thin',
  'Standard', 'Standard, tainted', 'Dense', 'Dense, tainted', 'Exotic', 'Corrosive',
  'Insidious', 'Dense, high', 'Thin, low', 'Unusual',
];

const GOVERNMENTS = [
  'No government', 'Company/corporation', 'Participating democracy', 'Self-perpetuating oligarchy',
  'Representative democracy', 'Feudal technocracy', 'Captive government', 'Balkanisation',
  'Civil service bureaucracy', 'Impersonal bureaucracy', 'Charismatic dictator',
  'Non-charismatic leader', 'Charismatic oligarchy', 'Religious dictatorship',
  'Religious autocracy', 'Totalitarian oligarchy',
];

export function parseUwp(input) {
  const pattern = /^([ABCDEX])([0-9A-Z])([0-9A-Z])([0-9A-Z])([0-9A-Z])([0-9A-Z])([0-9A-Z])-?([0-9A-Z])$/;
  const tokens = String(input || '').toUpperCase().split(/\s+/).filter(Boolean);
  const m = tokens.map((t) => t.match(pattern)).find(Boolean);
  if (!m) throw new Error('UWP must look like A788899-C');
  const [, starport, ...rest] = m;
  const [size, atmosphere, hydrographics, population, government, law, tech] = rest.map(ehex);
  if ([size, atmosphere, hydrographics, population, government, law, tech].some((v) => v === null)) {
    throw new Error('UWP has an invalid digit');
  }
  if (size > 10) throw new Error('Size must be 0–A');
  if (atmosphere > 15) throw new Error('Atmosphere must be 0–F');
  if (hydrographics > 10) throw new Error('Hydrographics must be 0–A');
  return {
    code: `${starport}${EHEX[size]}${EHEX[atmosphere]}${EHEX[hydrographics]}${EHEX[population]}${EHEX[government]}${EHEX[law]}-${EHEX[tech]}`,
    starport, size, atmosphere, hydrographics, population, government, law, tech,
  };
}

export function tradeCodes(u) {
  const { size: s, atmosphere: a, hydrographics: h, population: p, government: g, law: l } = u;
  const codes = [];
  if (a >= 4 && a <= 9 && h >= 4 && h <= 8 && p >= 5 && p <= 7) codes.push('Ag');
  if (s === 0 && a === 0 && h === 0) codes.push('As');
  if (p === 0 && g === 0 && l === 0) codes.push('Ba');
  if (a >= 2 && h === 0) codes.push('De');
  if (a >= 10 && h >= 1) codes.push('Fl');
  if (p >= 9) codes.push('Hi');
  if (a <= 1 && h >= 1) codes.push('Ic');
  if ([0, 1, 2, 4, 7, 9].includes(a) && p >= 9) codes.push('In');
  if (p >= 1 && p <= 3) codes.push('Lo');
  if (a <= 3 && h <= 3 && p >= 6) codes.push('Na');
  if (p <= 6) codes.push('Ni');
  if (a >= 2 && a <= 5 && h <= 3) codes.push('Po');
  if ((a === 6 || a === 8) && p >= 6 && p <= 8 && g >= 4 && g <= 9) codes.push('Ri');
  if (h === 10) codes.push('Wa');
  if (a === 0) codes.push('Va');
  return codes;
}

export function describe(u) {
  const diameter = u.size === 0 ? 'asteroid belt' : `${(u.size * 1600).toLocaleString()} km`;
  const pop = u.population === 0 ? 'none' : `~10^${u.population}`;
  return [
    ['Starport', u.starport, STARPORTS[u.starport]],
    ['Size', EHEX[u.size], diameter],
    ['Atmosphere', EHEX[u.atmosphere], ATMOSPHERES[u.atmosphere]],
    ['Hydrographics', EHEX[u.hydrographics], `${u.hydrographics * 10}% surface liquid`],
    ['Population', EHEX[u.population], pop],
    ['Government', EHEX[u.government], GOVERNMENTS[u.government] || 'Other'],
    ['Law level', EHEX[u.law], u.law === 0 ? 'No restrictions' : u.law >= 9 ? 'Extreme' : `Level ${u.law}`],
    ['Tech level', EHEX[u.tech], `TL ${u.tech}`],
  ];
}

export const CLIMATES = ['frozen', 'cold', 'temperate', 'hot', 'roasting'];
const CLIMATE_BASE_C = { frozen: -30, cold: 3, temperate: 15, hot: 34, roasting: 80 };

export function worldProfile(u, rng, opts = {}) {
  const a = u.atmosphere;
  const codes = tradeCodes(u);
  let climate = opts.climate && opts.climate !== 'auto' ? opts.climate : null;
  if (!climate) {
    let roll = rng.d6(2);
    if (a <= 1) roll -= 0;
    if (a === 2 || a === 3 || a === 14) roll -= 2;
    if (a === 4 || a === 5) roll -= 1;
    if (a === 8 || a === 9) roll += 1;
    if (a === 10 || a === 13 || a === 15) roll += 2;
    if (a === 11 || a === 12) roll += 6;
    climate = roll <= 3 ? 'frozen' : roll <= 5 ? 'cold' : roll <= 9 ? 'temperate' : roll <= 11 ? 'hot' : 'roasting';
  }
  const vacuum = a <= 1;
  const exotic = a === 10;
  const hostile = a === 11 || a === 12;
  const tainted = [2, 4, 7, 9].includes(a);
  const breathableIsh = (a >= 2 && a <= 9) || a === 13 || a === 14;
  const fluidOceans = a >= 10 && u.hydrographics >= 1 && a !== 13 && a !== 14;
  let oddity = null;
  if (a === 15) oddity = rng.pick(['tidal-lock', 'ring-continent', 'banded']);
  return {
    uwp: u,
    codes,
    climate,
    baseTempC: CLIMATE_BASE_C[climate],
    vacuum,
    exotic,
    hostile,
    tainted,
    fluidOceans,
    vegetation: breathableIsh && a >= 4,
    sparseVegetation: a === 2 || a === 3,
    rivers: breathableIsh && u.hydrographics >= 1 && !vacuum,
    craters: vacuum ? (a === 0 ? 1 : 0.6) : a <= 3 ? 0.15 : 0,
    habitableBand: a === 13 ? 'high' : a === 14 ? 'low' : 'any',
    domes: vacuum || exotic || hostile || a === 15,
    oddity,
  };
}
