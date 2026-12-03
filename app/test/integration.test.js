// Integration tests: the real endpoint against real PostgreSQL (Flyway tables) and real Redis.
// Runs only when DATABASE_URL and REDIS_URL are set (always the case in GitHub Actions).
// Each test creates its own college/student/tool and removes them afterwards.
const test = require('node:test');
const assert = require('node:assert');
const { Pool } = require('pg');
const Redis = require('ioredis');
const { createApp } = require('../src/app');
const { createSessionService } = require('../src/sessionService');
const { createDb } = require('../src/db');
const { createCache } = require('../src/cache');

const enabled = process.env.DATABASE_URL && process.env.REDIS_URL;
const opts = { skip: !enabled };

async function withEnv(capacity, fn) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const redis = new Redis(process.env.REDIS_URL);
  const db = createDb(process.env.DATABASE_URL);
  const cache = createCache(process.env.REDIS_URL);
  const events = [];
  const app = createApp({ sessionService: createSessionService({ db, cache, publisher: { publish: async (t, e) => events.push(e) } }) });
  const server = app.listen(0);
  const code = `T${Date.now() % 1e9}${Math.floor(Math.random() * 1000)}`;   // short: columns are VARCHAR(20)
  let college, verifiedId, unverifiedId, toolId;
  try {
    college = (await pool.query('INSERT INTO colleges (code, name, license_capacity) VALUES ($1,$1,$2) RETURNING id', [code, capacity])).rows[0].id;
    college = Number(college);
    const mkStudent = async (n, verified) => (await pool.query(
      'INSERT INTO students (college_id, reg_number, full_name, email, is_verified) VALUES ($1,$2,$2,$3,$4) RETURNING id',
      [college, `${code}${n}`, `${code}${n}@test.rw`, verified])).rows[0].id;  // bigint comes back as a string
    verifiedId = Number(await mkStudent('v', true));
    unverifiedId = Number(await mkStudent('u', false));
    toolId = Number((await pool.query('INSERT INTO tools (name) VALUES ($1) RETURNING id', [`tool-${code}`])).rows[0].id);
    const post = async (b) => (await fetch(`http://127.0.0.1:${server.address().port}/sessions`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).status;
    await fn({ pool, redis, post, events, college, verifiedId, unverifiedId, toolId });
  } finally {
    server.closeAllConnections();
    server.close();
    if (verifiedId) await pool.query('DELETE FROM tool_sessions WHERE student_id IN ($1,$2)', [verifiedId, unverifiedId]);
    if (college) {
      await pool.query('DELETE FROM students WHERE college_id = $1', [college]);
      await redis.del(`college:${college}:active_sessions`);
    }
    if (toolId) await pool.query('DELETE FROM tools WHERE id = $1', [toolId]);
    if (college) await pool.query('DELETE FROM colleges WHERE id = $1', [college]);
    await Promise.all([pool.end(), redis.quit(), db.close(), cache.close()]);
  }
}

const sessionCount = async (pool, sid) => (await pool.query('SELECT COUNT(*)::int n FROM tool_sessions WHERE student_id=$1', [sid])).rows[0].n;

test('IT-1: valid request creates a row in tool_sessions and a Redis counter', opts, () =>
  withEnv(5, async (c) => {
    assert.equal(await c.post({ studentId: c.verifiedId, toolId: c.toolId }), 201);
    assert.equal(await sessionCount(c.pool, c.verifiedId), 1);
    assert.equal(await c.redis.get(`college:${c.college}:active_sessions`), '1');
    assert.equal(c.events.length, 1);
  }));

test('IT-2: boundary capacity 5 - 5 accepted, 6th rejected with 409', opts, () =>
  withEnv(5, async (c) => {
    for (let i = 0; i < 5; i++) assert.equal(await c.post({ studentId: c.verifiedId, toolId: c.toolId }), 201);
    assert.equal(await c.post({ studentId: c.verifiedId, toolId: c.toolId }), 409);
    assert.equal(await sessionCount(c.pool, c.verifiedId), 5);
  }));

test('IT-3: boundary capacity 100 - 100 accepted, 101st rejected with 409', opts, () =>
  withEnv(100, async (c) => {
    for (let i = 0; i < 100; i++) assert.equal(await c.post({ studentId: c.verifiedId, toolId: c.toolId }), 201);
    assert.equal(await c.post({ studentId: c.verifiedId, toolId: c.toolId }), 409);
    assert.equal(await sessionCount(c.pool, c.verifiedId), 100);
  }));

test('IT-4: unvalidated student gets 403 and nothing is saved', opts, () =>
  withEnv(5, async (c) => {
    assert.equal(await c.post({ studentId: c.unverifiedId, toolId: c.toolId }), 403);
    assert.equal(await sessionCount(c.pool, c.unverifiedId), 0);
    assert.equal(c.events.length, 0);
  }));

test('IT-5: 10 simultaneous requests with capacity 5 - exactly 5 succeed (atomic counter)', opts, () =>
  withEnv(5, async (c) => {
    const results = await Promise.all(Array.from({ length: 10 }, () => c.post({ studentId: c.verifiedId, toolId: c.toolId })));
    assert.equal(results.filter((s) => s === 201).length, 5);
    assert.equal(results.filter((s) => s === 409).length, 5);
    assert.equal(await sessionCount(c.pool, c.verifiedId), 5);
  }));

test('IT-6: unknown student gets 404', opts, () =>
  withEnv(5, async (c) => {
    assert.equal(await c.post({ studentId: 999999999, toolId: c.toolId }), 404);
  }));
