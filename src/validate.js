import { CARS_BY_ID, SAVE_ENUMS } from './gameData.js';

export class HttpError extends Error {
  constructor(status, message, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export function requireString(value, field, { min = 1, max = 100 } = {}) {
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new HttpError(400, `${field} must be ${min}-${max} characters`);
  }
  return trimmed;
}

export function requireUsername(value) {
  const name = requireString(value, 'username', { min: 3, max: 24 });
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) {
    throw new HttpError(400, 'username can only use letters, numbers, _, ., and -');
  }
  return name.toLowerCase();
}

export function requireFiniteNumber(value, field, { min = -1e6, max = 1e6 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new HttpError(400, `${field} must be a number between ${min} and ${max}`);
  }
  return n;
}

export function isValidHexColor(color) {
  return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
}

/** Validates and normalizes car color map { [carId]: '#rrggbb' } */
export function sanitizeColors(input, base = {}) {
  const out = { ...base };
  if (!isPlainObject(input)) return out;
  for (const [carId, color] of Object.entries(input)) {
    const car = CARS_BY_ID[carId];
    if (!car) continue;
    if (isValidHexColor(color)) {
      if (!car.colors || car.colors.map((c) => c.toLowerCase()).includes(color.toLowerCase())) {
        out[carId] = color.toLowerCase();
      }
    }
  }
  return out;
}

/** Validates [x, z, yaw, y] position tuple matching frontend/src/main.js:1426 */
export function sanitizePosition(at) {
  if (at === null) return null;
  if (!Array.isArray(at) || at.length < 3 || at.length > 4) {
    throw new HttpError(400, 'at must be [x, z, yaw] or [x, z, yaw, y]');
  }
  const nums = at.map((v, i) => {
    const n = Number(v);
    if (!Number.isFinite(n) || Math.abs(n) > 5000) {
      throw new HttpError(400, `at[${i}] must be a valid coordinate`);
    }
    return Math.round(n * 100) / 100;
  });
  return nums.length === 3 ? [...nums, 0] : nums;
}

/** Allowed settings keys from frontend/src/main.js save schema */
export function sanitizeSettings(input, current = {}) {
  if (!isPlainObject(input)) return current;
  const out = { ...current };

  for (const [k, allowed] of Object.entries(SAVE_ENUMS)) {
    if (k in input) {
      const val = String(input[k]);
      if (!allowed.includes(val)) {
        throw new HttpError(400, `Invalid value for ${k}. Allowed: ${allowed.join(', ')}`);
      }
      out[k] = val;
    }
  }

  const boolKeys = ['radio', 'dogs', 'seen', 'film', 'yaad', 'asked'];
  for (const k of boolKeys) {
    if (k in input) out[k] = Boolean(input[k]);
  }

  // Numeric string sliders (volume, steering feel, crowd & traffic density)
  const sliderKeys = ['mv', 'sv', 'feel', 'bheed', 'gaadiyan'];
  for (const k of sliderKeys) {
    if (k in input) {
      const n = Number(input[k]);
      if (!Number.isFinite(n) || n < 0 || n > 2) {
        throw new HttpError(400, `${k} must be between 0 and 2`);
      }
      out[k] = String(Math.round(n * 100) / 100);
    }
  }

  if ('shots' in input && Array.isArray(input.shots)) {
    out.shots = input.shots
      .filter((s) => typeof s === 'string' && s.length <= 40)
      .slice(-14);
  }

  if ('falls' in input) {
    out.falls = Math.max(0, Math.min(100, Math.floor(Number(input.falls) || 0)));
  }
  if ('low' in input) {
    out.low = Math.max(0, Math.min(100, Math.floor(Number(input.low) || 0)));
  }

  out.v = 9;
  out.rev = 12;
  return out;
}

export function sanitizeTasks(input, current = { done: {}, act: null, trips: 0, tip: 0 }) {
  if (!isPlainObject(input)) return current;
  const done = {};
  if (isPlainObject(input.done)) {
    for (const [k, v] of Object.entries(input.done).slice(0, 40)) {
      if (typeof k === 'string' && k.length <= 40) {
        done[k] = Math.max(0, Math.min(1_000_000, Math.floor(Number(v) || 0)));
      }
    }
  }
  return {
    done: Object.keys(done).length ? done : current.done || {},
    act: typeof input.act === 'string' && input.act.length <= 40 ? input.act : null,
    trips: current.trips || 0, // authoritative server-side counter
    tip: input.tip ? 1 : current.tip ? 1 : 0,
  };
}
