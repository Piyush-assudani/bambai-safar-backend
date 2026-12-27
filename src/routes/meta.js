import { CARS, GAME_META, LAW, PLACES, QUOTES, REMINDERS, TRUCK_POEMS } from '../gameData.js';

export function registerMetaRoutes(router) {
  // GET /api/health — uptime & DB check
  router.get('/api/health', ({ db }) => {
    db.prepare('SELECT 1 AS ok').get();
    return {
      status: 200,
      data: {
        status: 'ok',
        game: GAME_META.name,
        version: GAME_META.version,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    };
  });

  // GET /api/config — bootstrap config for game client
  router.get('/api/config', () => ({
    status: 200,
    data: {
      game: GAME_META,
      counts: {
        cars: CARS.length,
        laws: Object.keys(LAW).length,
        places: PLACES.length,
      },
      features: {
        cloudSave: true,
        sawaari: true,
        challans: true,
        chhotuGarage: true,
        placeDiscovery: true,
        leaderboards: true,
        guestAccounts: true,
      },
    },
  }));

  // GET /api/quotes — random Bambai Safar line, truck poem & daily reminders
  router.get('/api/quotes', () => ({
    status: 200,
    data: {
      quote: QUOTES[Math.floor(Math.random() * QUOTES.length)],
      truckPoem: TRUCK_POEMS[Math.floor(Math.random() * TRUCK_POEMS.length)],
      reminders: REMINDERS,
    },
  }));
}
