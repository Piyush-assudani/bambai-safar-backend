/**
 * Bambai Safar game constants mirrored directly from frontend/src (read-only).
 * Keep in sync if frontend vehicles, offences, destinations, or save keys change.
 */

export const GAME_META = {
  name: 'Bambai Safar',
  appId: 'com.bambaisafar.assudani',
  version: '12.0.0',
  saveVersion: 9,
  saveRev: 12,
  startingMoney: 500,
  autoDeductBuffer: 50,
};

/** Playable vehicles from frontend/src/cars.js + repair multiplier from frontend/src/damage.js */
export const CARS = [
  {
    id: 'taxi',
    model: 'fiat',
    name: 'Kaali Peeli',
    tag: 'Bambai ki asli rani',
    top: 122,
    kw: 62,
    mass: 950,
    push: 4.5,
    tyre: 0.94,
    paint: ['#0d0e10', '#eeb01c'],
    colors: null,
    repairFix: 400,
    weak: 1,
  },
  {
    id: 'amby',
    model: 'amby',
    name: 'Raja Sahab',
    tag: 'Papa ke daftar wali gaadi',
    top: 114,
    kw: 66,
    mass: 1180,
    push: 3.2,
    tyre: 0.86,
    paint: ['#e9e4d6'],
    colors: ['#e9e4d6', '#15181a', '#7d1f1a', '#23424e', '#5b6a4a'],
    repairFix: 550,
    weak: 0.85,
  },
  {
    id: 'maruti',
    model: 'maruti',
    name: 'Chhoti',
    tag: 'Ghar ki pehli car',
    top: 145,
    kw: 52,
    mass: 740,
    push: 5.7,
    tyre: 0.98,
    paint: ['#a3231d'],
    colors: ['#a3231d', '#ece8de', '#2b5d86', '#2f6b4c', '#1c1e20'],
    repairFix: 450,
    weak: 1.2,
  },
  {
    id: 'van',
    model: 'van',
    name: 'Dibba',
    tag: 'Shaq mat karo, picnic par ja rahe hain',
    top: 104,
    kw: 46,
    mass: 860,
    push: 4.4,
    tyre: 0.93,
    paint: ['#f1efe8'],
    colors: ['#f1efe8', '#2f5f86', '#8d2a22', '#8b9296', '#c9a227'],
    repairFix: 450,
    weak: 1.15,
  },
  {
    id: 'jeep',
    model: 'jeep',
    name: 'Sarpanch',
    tag: 'Gaon se sheher tak',
    top: 106,
    kw: 60,
    mass: 1180,
    push: 5.0,
    tyre: 0.92,
    paint: null,
    colors: null,
    repairFix: 500,
    weak: 0.75,
  },
  {
    id: 'auto',
    model: 'auto',
    name: 'Rickshaw',
    tag: 'Teen pahiye, poora sheher',
    top: 62,
    kw: 11,
    mass: 420,
    push: 3.1,
    tyre: 0.86,
    paint: null,
    colors: null,
    repairFix: 300,
    weak: 1.55,
  },
  {
    id: 'truck',
    model: 'tata',
    name: 'Horn OK Please',
    tag: 'Highway ka baadshah',
    top: 80,
    kw: 120,
    mass: 7800,
    push: 1.9,
    tyre: 0.78,
    paint: null,
    colors: null,
    repairFix: 900,
    weak: 0.36,
  },
  {
    id: 'bus',
    model: 'bus',
    name: 'Laal Dabba',
    tag: 'Upar wali seat meri',
    top: 72,
    kw: 130,
    mass: 9200,
    push: 1.55,
    tyre: 0.72,
    paint: null,
    colors: null,
    repairFix: 900,
    weak: 0.36,
  },
];

export const CARS_BY_ID = Object.fromEntries(CARS.map((c) => [c.id, c]));

/** Traffic laws & challan table from frontend/src/police.js */
export const LAW = {
  red: {
    code: 'red',
    label: 'Laal signal toda',
    fine: 300,
    severity: 1,
    lines: [
      'Oye! Laal matlab ruko, sajawat ke liye nahi lagaya!',
      'Signal laal tha, Diwali ki light nahi thi!',
      'Itni jaldi? Signal bhi soch raha hai kaun gaya!',
      'Bhai saab, laal batti ko bhi thodi izzat do!',
    ],
  },
  wrong: {
    code: 'wrong',
    label: 'Galat side gaadi chalayi',
    fine: 300,
    severity: 1,
    lines: [
      'Ulti ganga mat bahao, apni side pakdo!',
      'Saamne wale bhi ghar jaana chahte hain, left mein aao!',
      'Yeh side unki hai, tumhari udhar hai. Left, left!',
    ],
  },
  speed: {
    code: 'speed',
    label: 'Tez raftaar',
    fine: 400,
    severity: 1,
    lines: [
      'Arre dheere! Vada pav thanda nahi ho raha!',
      'Gaadi hai ki rocket? Hawa mein mat udao!',
      'Itni tez toh meri salary bhi khatam nahi hoti!',
      'Dheere chalo, sheher kahin bhaag nahi raha!',
    ],
  },
  hit: {
    code: 'hit',
    label: 'Doosri gaadi ko thoka',
    fine: 400,
    severity: 1,
    lines: [
      'Arre arre! Gaadi hai, bumper car ka mela nahi!',
      'Thok diya na? Pehle sorry bolo, phir brake dhoondo!',
      'Aankhein road par, dhyaan samundar par nahi!',
    ],
  },
  kerb: {
    code: 'kerb',
    label: 'Footpath par gaadi',
    fine: 300,
    severity: 1,
    lines: [
      'Footpath par log chalte hain, log! Neeche utro!',
      'Woh footpath hai bhai, VIP lane nahi!',
      'Paidal walon ki bhi suno, sadak par aa jao!',
    ],
  },
  horn: {
    code: 'horn',
    label: 'Bina wajah horn',
    fine: 100,
    severity: 1,
    lines: [
      'Horn chhodo beta, shehnai baad mein bajana!',
      'Bas bas, sun liya! Poore mohalle ne sun liya!',
      'Horn se signal hara nahi hota, maine try kiya hai!',
    ],
  },
  junk: {
    code: 'junk',
    label: 'Khatara haalat mein gaadi',
    fine: 200,
    severity: 1,
    lines: [
      'Yeh gaadi hai ya kabaad ki dukaan? Mistri ko dikhao!',
      'Bonnet se dhuaan aur tum gaana sun rahe ho? Garage jao!',
    ],
  },
  cop: {
    code: 'cop',
    label: 'Police ki gaadi ko thoka',
    fine: 500,
    severity: 2,
    lines: ['Meri jeep! Kal hi dhulwayi thi!'],
  },
  flee: {
    code: 'flee',
    label: 'Rokne par bhi nahi ruke',
    fine: 300,
    severity: 2,
    lines: ['Arre, main chai peene nahi bula raha tha, ruko!'],
  },
};

export const POLICE_LECTURES = [
  'Agli baar dhyaan rakhna. Chalo, jaao.',
  'Shakal se shareef lagte ho, gaadi bhi shareef chalao.',
  'Ek minute, pen ki ink phir khatam…',
  'Kaagaz, license, aur thodi si sharam dikhao.',
];

/** Taxi passenger destinations (JAGAH) from frontend/src/sawaari.js */
export const DESTINATIONS = [
  { name: 'Marine Drive', x: 0, z: 760 },
  { name: 'Gateway of India', x: 0, z: 930 },
  { name: 'Chowpatty', x: 0, z: 600 },
  { name: 'Haji Ali', x: 0, z: 380 },
  { name: 'Siddhivinayak', x: 270, z: 400 },
  { name: 'Dhobi Ghat', x: 270, z: 675 },
  { name: 'CSMT', x: 810, z: 760 },
  { name: 'Chandni Chowk', x: 630, z: 1160 },
  { name: 'Cricket Stadium', x: 90, z: 585 },
  { name: 'Rajabai Tower', x: 180, z: 945 },
  { name: 'Dalal Street', x: 450, z: 315 },
  { name: 'Dadar', x: 360, z: 560 },
  { name: 'Lalbaug', x: 400, z: 810 },
  { name: 'Colaba', x: 270, z: 1080 },
  { name: 'Worli', x: 180, z: 200 },
];

export const DESTINATIONS_BY_NAME = Object.fromEntries(DESTINATIONS.map((d) => [d.name, d]));

/** Taxi passengers (LOG) from frontend/src/sawaari.js */
export const PASSENGERS = [
  {
    id: 'sudha_aunty',
    body: 2,
    name: 'Sudha aunty',
    hello: 'Beta, {p} chaloge?',
    goodbye: 'Khush raho beta. Yeh lo.',
  },
  {
    id: 'joshi_ji',
    body: 4,
    name: 'Joshi ji',
    hello: '{p} chalo bhai.',
    goodbye: 'Badhiya gaadi chalate ho.',
  },
  {
    id: 'raju',
    body: 1,
    name: 'Raju',
    hello: 'Boss, {p}! Jaldi!',
    goodbye: 'Time par pahuncha diya. Thank you boss!',
  },
  {
    id: 'meena',
    body: 5,
    name: 'Meena',
    hello: 'Bhaiya, {p} jaana hai.',
    goodbye: 'Thank you bhaiya!',
  },
  {
    id: 'kaka',
    body: 3,
    name: 'Kaka',
    hello: '{p} le chal beta.',
    goodbye: 'Jeete raho beta.',
  },
  {
    id: 'bansi_bhai',
    body: 0,
    name: 'Bansi bhai',
    hello: 'Seth, {p} chaloge?',
    goodbye: 'Mast! Phir milenge.',
  },
];

/** Unique areas/landmarks from frontend/src/world.js PLACES */
export const PLACES = [
  { name: 'Haji Ali', bounds: [-140, 290, -22, 370] },
  { name: 'Dilli Gate', bounds: [632, 992, 718, 1078] },
  { name: 'Chandni Chowk', bounds: [632, 1078, 808, 1260] },
  { name: 'Khotachi Gali', bounds: [98, 728, 262, 802] },
  { name: 'Basti ki Gali', bounds: [458, 638, 532, 712] },
  { name: 'Stesan Phatak', bounds: [906, 470, 960, 610] },
  { name: 'Balotra mod', bounds: [-200, 445, -150, 545] },
  { name: 'Bandra-Worli Sea Link', bounds: [-260, 150, -78, 850] },
  { name: 'Girgaon Chowpatty', bounds: [-80, 462, 40, 655] },
  { name: 'Samundar Mahal', bounds: [9, 908, 86, 990] },
  { name: 'Gateway of India', bounds: [-66, 900, 9, 1000] },
  { name: 'Cricket Stadium', bounds: [86, 536, 184, 634] },
  { name: 'Rajabai Tower', bounds: [86, 896, 184, 994] },
  { name: 'CSMT', bounds: [805, 710, 914, 820] },
  { name: 'Siddhivinayak', bounds: [266, 356, 364, 454] },
  { name: 'Dalal Street', bounds: [446, 266, 544, 364] },
  { name: 'Dhobi Ghat', bounds: [266, 626, 364, 724] },
  { name: 'Marine Drive', bounds: [-22, -14, 50, 1454] },
  { name: 'Juhu Airport', bounds: [80, -275, 700, -14] },
  { name: 'Mumbai Port', bounds: [100, 1454, 622, 1700] },
  { name: 'Worli', bounds: [50, -14, 350, 460] },
  { name: 'Dadar', bounds: [180, 460, 540, 700] },
  { name: 'Girgaon', bounds: [50, 460, 180, 900] },
  { name: 'Lalbaug', bounds: [180, 700, 625, 900] },
  { name: 'Colaba', bounds: [50, 900, 450, 1180] },
  { name: 'Bandra', bounds: [350, -14, 914, 460] },
  { name: 'Kurla', bounds: [540, 460, 914, 900] },
  { name: 'Byculla', bounds: [450, 900, 914, 1180] },
  { name: 'Mazgaon', bounds: [450, 1180, 914, 1454] },
  { name: 'Cuffe Parade', bounds: [50, 1180, 450, 1454] },
];

export const PLACE_NAMES = new Set(PLACES.map((p) => p.name));

/** Quick trips from frontend/src/world.js TRIPS */
export const QUICK_TRIPS = [
  { name: 'Gateway of India', x: 1, z: 965, yaw: -Math.PI / 2 },
  { name: 'Samundar Mahal', x: -28, z: 1000, yaw: 2.2 },
  { name: 'CSMT', x: 803, z: 765, yaw: Math.PI / 2 },
  { name: 'Haji Ali', x: -20, z: 330, yaw: -Math.PI / 2 },
  { name: 'Siddhivinayak', x: 318, z: 357, yaw: 0 },
  { name: 'Rajabai Tower', x: 95, z: 906, yaw: 0.4 },
  { name: 'Cricket Stadium', x: 95, z: 546, yaw: 0.2 },
  { name: 'Dalal Street', x: 455, z: 262, yaw: 0.4 },
  { name: 'Dhobi Ghat', x: 275, z: 640, yaw: 0.8 },
  { name: 'Sea Link', x: -60, z: 182, yaw: -Math.PI / 2 },
  { name: 'Chowpatty', x: -24, z: 480, yaw: -0.7 },
  { name: 'Dilli Gate', x: 677, z: 994, yaw: 0 },
  { name: 'Chandni Chowk', x: 675, z: 1084, yaw: 0 },
  { name: 'Khotachi Gali', x: 94, z: 765, yaw: Math.PI / 2 },
  { name: 'Lamba Flyover', x: 541.8, z: 470, yaw: 0 },
  { name: 'Marine Drive', x: -5.8, z: 720, yaw: Math.PI },
];

/** Default localStorage['bambai-safar'] shape from frontend/src/main.js */
export const DEFAULT_SAVE = {
  v: 9,
  rev: 12,
  car: 'taxi',
  colors: {},
  time: 'evening',
  wx: 'saaf',
  steer: 'btn',
  size: 'chhote',
  snd: '1',
  radio: true,
  q: 'auto',
  fps: 'auto',
  mv: '1',
  sv: '1',
  feel: '1',
  seedha: '1',
  dent: '1',
  hil: '1',
  hud: 'kam',
  baat: '0',
  bheed: '1',
  gaadiyan: '1',
  dogs: true,
  police: '1',
  tier: 'mid',
  seen: false,
  film: false,
  yaad: false,
  asked: false,
  drives: 0,
  shots: [],
  at: null,
  tasks: { done: {}, act: null, trips: 0, tip: 0 },
};

export const SAVE_ENUMS = {
  time: ['morning', 'day', 'evening', 'night'],
  wx: ['saaf', 'badal', 'kohra', 'baarish'],
  steer: ['btn', 'wheel', 'touch', 'tilt'],
  q: ['auto', 'mini', 'low', 'mid', 'cine', 'high'],
  tier: ['mini', 'low', 'mid', 'cine', 'high'],
  fps: ['auto', '30', '60'],
  size: ['chhote', 'bade'],
  hud: ['kam', 'poora'],
  snd: ['0', '1'],
  seedha: ['0', '1'],
  dent: ['0', '1'],
  hil: ['0', '1'],
  baat: ['0', '1'],
  police: ['0', '1'],
};

/** Quotes & reminders from frontend/src/words.js */
export const QUOTES = [
  'Chai wale ko kitni cheeni, yaad hai. Apna naam nahi.',
  'Jahan parking mili, wahan kaam nahi tha.',
  'Barish shuru hui aur sabko chhata ghar par yaad aaya.',
  'Vada pav ke saath mirchi do. Hamesha do.',
  'Koi raasta poochho, chaar log bataate hain. Paanch raaste.',
  'Local ki khidki wali seat, aadhe din ki khushi.',
  'Nimbu mirchi naya hai, gaadi purani.',
  'Samundar ke saamne baitho to phone apne aap jeb mein jaata hai.',
  'Speed breaker par sabki gardan ek saath hilti hai.',
  'Sabse achhi neend, pichhli seat par, ghar se do gali pehle.',
];

export const REMINDERS = [
  { title: 'Shaam ho gayi', body: 'Marine Drive par hawa chal rahi hai. Ek chakkar?' },
  { title: 'Chai ho gayi?', body: 'Kaali Peeli bahar khadi hai.' },
  { title: 'Gaadi garam ho rahi hai', body: 'Matlab dhoop mein khadi hai. Thoda ghuma lao.' },
  { title: 'Purana gaana baj raha hai', body: 'Mukhda nikal gaya, antara baaki hai.' },
  { title: 'Koi haath hila raha hai', body: 'Meter down karo, sawaari khadi hai.' },
  { title: 'Raat ki sadak khaali hai', body: 'Aur tapri abhi khuli hai.' },
  { title: 'Kaam nahi, bas chakkar', body: 'Haji Ali tak jaake wapas. Bas.' },
];

export const TRUCK_POEMS = [
  'Dekh magar pyaar se, dheere chal, udhaar pe hoon kal se.',
  'Tyre ghise, rang ude, muskaan abhi nayi hai.',
  'Jagah milne par side dunga. Dil milne par chai.',
  'Horn dheere baja pagli, dabbe mein dahi jam raha hai.',
  'Aage nikal ja bhai, signal par wahin milenge.',
  'Maa ka haath, handbrake ka saath.',
];

/** Exact fare formula from frontend/src/sawaari.js:315 */
export function computeSawaariFare(startX, startZ, destX, destZ) {
  const manhattan = Math.abs(destX - startX) + Math.abs(destZ - startZ);
  return Math.max(30, Math.round((30 + manhattan * 0.16) / 5) * 5);
}

/** Exact garage repair cost formula from frontend/src/damage.js:420 */
export function computeRepairCost(carId, damageLevel) {
  const car = CARS_BY_ID[carId] || CARS_BY_ID.taxi;
  const lv = Math.max(0, Math.min(1, Number(damageLevel) || 0));
  if (lv < 0.015) return 0;
  return Math.max(20, Math.round((lv * car.repairFix) / 10) * 10);
}
