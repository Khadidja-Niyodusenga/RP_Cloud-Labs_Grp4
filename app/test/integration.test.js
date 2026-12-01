// Runs only when DATABASE_URL and REDIS_URL are set (real Postgres + Redis, fake Kafka publisher).
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');
const { createSessionService } = require('../src/sessionService');
const { createDb } = require('../src/db');
const { createCache } = require('../src/cache');

const enabled = process.env.DATABASE_URL && process.env.REDIS_URL;

test('real Postgres + Redis: 2 succeed, 3rd is rejected, unverified refused', { skip: !enabled }, async () => {
  const db = createDb(process.env.DATABASE_URL);
  const cache = createCache(process.env.REDIS_URL);
  const events = [];
  const app = createApp({ sessionService: createSessionService({ db, cache, publisher: { publish: async (t, e) => events.push(e) } }) });
  const server = app.listen(0);
  const post = async (b) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    return r.status;
  };
  try {
    assert.equal(await post({ studentId: 1, toolId: 1 }), 201);
    assert.equal(await post({ studentId: 1, toolId: 2 }), 201);
    assert.equal(await post({ studentId: 1, toolId: 1 }), 409);   // capacity of the demo college is 2
    assert.equal(await post({ studentId: 2, toolId: 1 }), 403);   // unverified student
    assert.equal(events.length, 2);
  } finally { server.close(); await db.close(); await cache.close(); }
});
