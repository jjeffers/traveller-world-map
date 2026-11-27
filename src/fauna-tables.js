export const SOURCE = 'Classic Traveller Book 3, Worlds and Adventures (1981), pp. 32–34; wound dice from Book 1 (1981) range matrix, p. 47';

export const TERRAINS = {
  clear: { label: 'Clear', equiv: 'Road, Open', type: 3, size: 0, attr: 'other' },
  prairie: { label: 'Prairie', equiv: 'Plain, Steppe', type: 4, size: 0, attr: 'other' },
  rough: { label: 'Rough', equiv: 'Hills, Foothills', type: 0, size: 0, attr: 'other' },
  broken: { label: 'Broken', equiv: 'Badlands', type: -3, size: -3, attr: 'other' },
  mountain: { label: 'Mountain', equiv: 'Alpine', type: 0, size: 0, attr: 'other' },
  forest: { label: 'Forest', equiv: 'Woods', type: -4, size: -4, attr: 'other' },
  jungle: { label: 'Jungle', equiv: 'Rainforest', type: -3, size: -2, attr: 'other' },
  river: { label: 'River', equiv: 'Stream, Creek', type: 1, size: 1, attr: 'river' },
  swamp: { label: 'Swamp', equiv: 'Bog', type: -2, size: 4, attr: 'swamp' },
  marsh: { label: 'Marsh', equiv: 'Wetland', type: 0, size: -1, attr: 'marsh' },
  desert: { label: 'Desert', equiv: 'Dunes', type: 3, size: -3, attr: 'other' },
  beach: { label: 'Beach', equiv: 'Shore, Sea Edge', type: 3, size: 2, attr: 'beach' },
  surface: { label: 'Surface', equiv: 'Ocean, Sea', type: 2, size: 3, attr: 'sea' },
  shallows: { label: 'Shallows', equiv: 'Ocean, Sea', type: 2, size: 2, attr: 'sea' },
  depths: { label: 'Depths', equiv: 'Ocean, Sea', type: 2, size: 4, attr: 'sea' },
  bottom: { label: 'Bottom', equiv: 'Ocean, Sea', type: -4, size: 0, attr: 'sea' },
  seacave: { label: 'Sea Cave', equiv: 'Sea Cavern', type: -2, size: 0, attr: 'sea' },
  sargasso: { label: 'Sargasso', equiv: 'Seaweed', type: -4, size: -2, attr: 'sea' },
  ruins: { label: 'Ruins', equiv: 'Old City', type: -3, size: 0, attr: 'other' },
  cave: { label: 'Cave', equiv: 'Cavern', type: -4, size: 1, attr: 'other' },
  chasm: { label: 'Chasm', equiv: 'Crevass, Abyss', type: -1, size: -3, attr: 'other' },
  crater: { label: 'Crater', equiv: 'Hollow', type: 0, size: -1, attr: 'other' },
};

export const COLUMN_2D = { 2: 'S', 3: 'O', 4: 'S', 5: 'O', 6: 'H', 7: 'H', 8: 'H', 9: 'C', 10: 'E', 11: 'C', 12: 'C' };
export const COLUMN_1D = { 1: 'S', 2: 'H', 3: 'H', 4: 'H', 5: 'O', 6: 'C' };

export const CATEGORY_NAMES = { H: 'Herbivore', O: 'Omnivore', C: 'Carnivore', S: 'Scavenger' };

export const ANIMAL_TYPES = {
  H: [['Filter', 1], ['Filter', 0], ['Filter', 0], ['Intermittent', 0], ['Intermittent', 0], ['Intermittent', 1], ['Intermittent', 0],
    ['Grazer', 0], ['Grazer', 1], ['Grazer', 2], ['Grazer', 3], ['Grazer', 2], ['Grazer', 4], ['Grazer', 5]],
  O: [['Gatherer', 0], ['Gatherer', 0], ['Eater', 0], ['Gatherer', 0], ['Eater', 2], ['Gatherer', 0], ['Hunter', 0],
    ['Hunter', 1], ['Hunter', 0], ['Gatherer', 0], ['Eater', 1], ['Hunter', 1], ['Gatherer', 0], ['Gatherer', 0]],
  C: [['Siren', 0], ['Pouncer', 0], ['Siren', 0], ['Pouncer', 0], ['Killer', 1], ['Trapper', 0], ['Pouncer', 0],
    ['Chaser', 0], ['Chaser', 3], ['Chaser', 0], ['Killer', 0], ['Chaser', 2], ['Siren', 0], ['Chaser', 1]],
  S: [['Carrion-eater', 1], ['Carrion-eater', 2], ['Reducer', 1], ['Hijacker', 1], ['Carrion-eater', 2], ['Intimidator', 1], ['Reducer', 0],
    ['Carrion-eater', 1], ['Reducer', 3], ['Hijacker', 0], ['Intimidator', 2], ['Reducer', 1], ['Hijacker', 0], ['Intimidator', 1]],
};

const _ = null;
export const ATTRIBUTES = {
  beach: { 2: ['S', 1], 3: ['A', 2], 4: ['A', 2], 5: _, 6: _, 7: _, 8: _, 9: _, 10: _, 11: ['F', -6], 12: ['F', -5] },
  marsh: { 2: ['S', -6], 3: ['A', 2], 4: ['A', 1], 5: _, 6: _, 7: _, 8: _, 9: _, 10: _, 11: ['F', -6], 12: ['F', -5] },
  river: { 2: ['S', 1], 3: ['A', 1], 4: _, 5: _, 6: _, 7: _, 8: _, 9: _, 10: _, 11: ['F', -6], 12: ['F', -5] },
  sea: { 2: ['S', 2], 3: ['S', 2], 4: ['S', 2], 5: ['A', 2], 6: ['A', 0], 7: ['S', 1], 8: ['S', -1], 9: ['T', -7], 10: ['T', -6], 11: ['F', -6], 12: ['F', -5] },
  swamp: { 2: ['S', -3], 3: ['A', 1], 4: ['A', 1], 5: _, 6: _, 7: _, 8: _, 9: _, 10: _, 11: ['F', -6], 12: ['F', -5] },
  other: { 2: _, 3: _, 4: _, 5: _, 6: _, 7: _, 8: _, 9: _, 10: ['F', -6], 11: ['F', -5], 12: ['F', -3] },
};

export const ATTRIBUTE_NAMES = { A: 'Amphibian', F: 'Flying', S: 'Swimming', T: 'Triphibian' };

export const REROLL = '(+6)';

export const SIZES = {
  1: [1, '1D/0', '-2D'], 2: [3, '1D/1D', '-2D'], 3: [6, '1D/2D', '-1D'], 4: [12, '2D/2D', ''], 5: [25, '3D/2D', ''],
  6: [50, '4D/2D', ''], 7: [100, '5D/2D', ''], 8: [200, '5D/3D', '+1D'], 9: [400, '6D/3D', '+2D'], 10: [800, '7D/3D', '+3D'],
  11: [1600, '8D/3D', '+4D'], 12: [3200, '8D/4D', '+5D'], 13: REROLL, 14: [6000, '9D/4D', 'x2'], 15: [12000, '10D/5D', 'x2'],
  16: [24000, '12D/6D', 'x3'], 17: [30000, '14D/7D', 'x4'], 18: [36000, '15D/7D', 'x4'], 19: [40000, '16D/8D', 'x5'], 20: [44000, '17D/9D', 'x6'],
};

export const WEAPONS = {
  1: 'hooves and horns', 2: 'horns', 3: 'hooves and teeth', 4: 'hooves', 5: 'horns and teeth', 6: 'thrasher', 7: 'claws and teeth',
  8: 'teeth', 9: 'claws', 10: 'claws', 11: 'thrasher', 12: 'claws and teeth', 13: 'claws+1', 14: 'stinger', 15: 'claws+1 and teeth+1',
  16: 'teeth+1', 17: 'as blade', 18: 'as pike', 19: 'as broadsword', 20: 'as body pistol',
};

export const ARMOR = {
  1: REROLL, 2: 'none', 3: 'none', 4: 'jack', 5: 'none', 6: 'none', 7: 'none', 8: 'none', 9: 'none', 10: 'jack',
  11: 'none', 12: REROLL, 13: 'mesh+1', 14: 'cloth+1', 15: 'mesh', 16: 'cloth', 17: 'battle+4', 18: 'reflec', 19: 'ablat', 20: 'battle',
};

export const WEAPON_DICE = {
  hooves: 2, horns: 2, teeth: 2, claws: 1, thrasher: 2, stinger: 3, blade: 2, pike: 3, broadsword: 4, 'body pistol': 3,
};

export const SIZE_WORLD_DM = (size) => (size >= 8 ? -1 : size <= 4 ? 1 : 0);
export const ATTRIBUTE_WORLD_DM = (size, atmosphere) =>
  (size >= 9 ? -1 : size >= 4 && size <= 5 ? 1 : size <= 3 ? 2 : 0) + (atmosphere >= 8 ? 1 : atmosphere <= 5 ? -1 : 0);
export const WEAPON_DM = { C: 8, O: 4, H: -3, S: 0 };
export const ARMOR_DM = { C: -1, S: 1, H: 2, O: 0 };

export const CHARACTERISTICS = {
  Filter: { attack: 'If possible', flee: 2, speed: [-5, 0] },
  Intermittent: { attack: 3, flee: 3, speed: [-4, 1] },
  Grazer: { attack: 2, flee: 0, speed: [-2, 2] },
  Gatherer: { attack: 3, flee: 2, speed: [-3, 1] },
  Hunter: { attack: 0, flee: 2, speed: [-4, 1] },
  Eater: { attack: 0, flee: 3, speed: [-3, 1] },
  Pouncer: { attack: 'If surprise', flee: 'If surprised', speed: [-4, 1] },
  Chaser: { attack: 'If more', flee: 3, speed: [-2, 2] },
  Trapper: { attack: 'If surprise', flee: 2, speed: [-5, 0] },
  Siren: { attack: 'If surprise', flee: 3, speed: [-4, 0] },
  Killer: { attack: 0, flee: 3, speed: [-3, 1] },
  Hijacker: { attack: 1, flee: 2, speed: [-4, 1] },
  Intimidator: { attack: 2, flee: 1, speed: [-4, 1] },
  'Carrion-eater': { attack: 3, flee: 2, speed: [-3, 1] },
  Reducer: { attack: 3, flee: 2, speed: [-4, 1] },
};
