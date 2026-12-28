import { HttpError, requireString } from './validate.js';

/** What the owner can switch from the admin page without shipping a new app. */
export const DEFAULT_LIVE = {
  maintenance: false,
  maintenanceMessage: 'Game mein thoda kaam chal raha hai. Thodi der mein wapas aao.',
  minAndroidBuild: 0, // versionCode; phones below it must update. 0 = off
  latestAndroidBuild: 0, // what Play gives out today; the minimum may never be above it
  minIosBuild: 0,
  iosUrl: '', // App Store link; without it iPhones are never blocked
  updateMessage: 'Game ka naya version aa gaya hai. Khelne ke liye update karo.',
};

export function readLive(db) {
  const row = db.prepare("SELECT value FROM live_config WHERE key = 'live'").get();
  return { ...DEFAULT_LIVE, ...(row ? JSON.parse(row.value) : {}) };
}

export function writeLive(db, body) {
  const next = readLive(db);
  if ('maintenance' in body) {
    if (typeof body.maintenance !== 'boolean') throw new HttpError(400, 'maintenance must be true or false');
    next.maintenance = body.maintenance;
  }
  for (const k of ['maintenanceMessage', 'updateMessage'])
    if (k in body) next[k] = requireString(body[k], k, { min: 3, max: 200 });
  for (const k of ['minAndroidBuild', 'latestAndroidBuild', 'minIosBuild'])
    if (k in body) {
      if (!Number.isInteger(body[k]) || body[k] < 0 || body[k] > 2_000_000_000) {
        throw new HttpError(400, `${k} must be a whole number, 0 or more`);
      }
      next[k] = body[k];
    }
  if ('iosUrl' in body) {
    if (body.iosUrl !== '' && !/^https:\/\/apps\.apple\.com\/\S+$/.test(body.iosUrl)) {
      throw new HttpError(400, 'iosUrl must start with https://apps.apple.com/');
    }
    next.iosUrl = body.iosUrl;
  }
  if (next.minAndroidBuild > next.latestAndroidBuild) {
    throw new HttpError(400, `Play Store par abhi build ${next.latestAndroidBuild} hai. Usse bada number (${next.minAndroidBuild}) likhoge toh sab log bahar ho jaayenge`);
  }
  if (next.minIosBuild > 0 && !next.iosUrl) throw new HttpError(400, 'iPhone force update ke liye iosUrl chahiye');
  db.prepare(
    "INSERT INTO live_config (key, value) VALUES ('live', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(JSON.stringify(next));
  return next;
}

/** The small answer every phone gets at start */
export function statusFor(live, platform, build) {
  const min = platform === 'android' ? live.minAndroidBuild : platform === 'ios' && live.iosUrl ? live.minIosBuild : 0;
  const required = Number.isInteger(build) && build > 0 && build < min;
  return {
    maintenance: live.maintenance ? { message: live.maintenanceMessage } : null,
    update: required ? { message: live.updateMessage, url: platform === 'ios' ? live.iosUrl : null } : null,
  };
}
