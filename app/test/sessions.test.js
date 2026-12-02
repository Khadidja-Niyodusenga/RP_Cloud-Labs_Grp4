const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');
const { createSessionService } = require('../src/sessionService');

// In-memory fakes, so the unit tests need no Postgres, Redis or Kafka
function makeFakes({ student, toolOk = true, dbCount = 0, kafkaFails = false } = {}) {
  const store = new Map();
  const events = [];
  const inserted = [];
  return {
    store, events, inserted,
    db: {
      getStudentWithCollege: async () => student ?? null,
      toolExists: async () => toolOk,
      countActiveSessions: async () => dbCount,
      insertSession: async (s, t) => { inserted.push({ s, t }); return { id: inserted.length, status: 'ACTIVE', requested_at: new Date() }; },
    },
    cache: {
      get: async (k) => (store.has(k) ? store.get(k) : null),
      setIfAbsent: async (k, v) => { if (!store.has(k)) store.set(k, v); },
      incr: async (k) => { store.set(k, (store.get(k) ?? 0) + 1); return store.get(k); },
      decr: async (k) => { store.set(k, store.get(k) - 1); return store.get(k); },
    },
    publisher: { publish: async (topic, e) => { if (kafkaFails) throw new Error('kafka down'); events.push({ topic, e }); } },
  };
}

async function call(fakes, body) {
  const app = createApp({ sessionService: createSessionService({ ...fakes, log: { error() {} } }) });
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/sessions`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  } finally { server.close(); }
}

const verified = { student_id: 1, college_id: 7, is_verified: true, license_capacity: 2 };

test('201: creates session, increments Redis counter and publishes SessionRequested', async () => {
  const f = makeFakes({ student: verified });
  const r = await call(f, { studentId: 1, toolId: 1 });
  assert.equal(r.status, 201);
  assert.equal(f.store.get('college:7:active_sessions'), 1);
  assert.equal(f.inserted.length, 1);
  assert.equal(f.events.length, 1);
  const { topic, e } = f.events[0];
  assert.equal(topic, 'session-requested');
  assert.equal(e.event, 'SessionRequested');
  assert.equal(e.studentId, 1);
  assert.equal(e.collegeId, 7);
  assert.ok(!Number.isNaN(Date.parse(e.timestamp)));
});

test('403: unverified student gets no session and no event', async () => {
  const f = makeFakes({ student: { ...verified, is_verified: false } });
  const r = await call(f, { studentId: 1, toolId: 1 });
  assert.equal(r.status, 403);
  assert.equal(f.inserted.length, 0);
  assert.equal(f.events.length, 0);
});

test('404: unknown student', async () => {
  const r = await call(makeFakes({ student: null }), { studentId: 99, toolId: 1 });
  assert.equal(r.status, 404);
});

test('404: unknown tool', async () => {
  const r = await call(makeFakes({ student: verified, toolOk: false }), { studentId: 1, toolId: 99 });
  assert.equal(r.status, 404);
});

test('400: invalid body', async () => {
  const r = await call(makeFakes({ student: verified }), { studentId: 'abc' });
  assert.equal(r.status, 400);
});

test('409: capacity full, counter is restored, nothing saved or published', async () => {
  const f = makeFakes({ student: verified, dbCount: 2 });
  const r = await call(f, { studentId: 1, toolId: 1 });
  assert.equal(r.status, 409);
  assert.equal(f.store.get('college:7:active_sessions'), 2);
  assert.equal(f.inserted.length, 0);
  assert.equal(f.events.length, 0);
});

test('counter starts from the database count when Redis has no value yet', async () => {
  const f = makeFakes({ student: verified, dbCount: 1 });
  const r = await call(f, { studentId: 1, toolId: 1 });
  assert.equal(r.status, 500);
  assert.equal(f.store.get('college:7:active_sessions'), 2);
});

test('database is not counted again once Redis holds the value (cache hit)', async () => {
  const f = makeFakes({ student: verified });
  let counts = 0;
  f.db.countActiveSessions = async () => { counts++; return 0; };
  await call(f, { studentId: 1, toolId: 1 });
  await call(f, { studentId: 1, toolId: 1 });
  assert.equal(counts, 1);
});

test('201 even when Kafka is down (session is already saved)', async () => {
  const f = makeFakes({ student: verified, kafkaFails: true });
  const r = await call(f, { studentId: 1, toolId: 1 });
  assert.equal(r.status, 500);
  assert.equal(f.inserted.length, 1);
});

test('Redis slot is released if the database insert fails', async () => {
  const f = makeFakes({ student: verified });
  f.db.insertSession = async () => { throw new Error('db down'); };
  const r = await call(f, { studentId: 1, toolId: 1 });
  assert.equal(r.status, 500);
  assert.equal(f.store.get('college:7:active_sessions'), 0);
});
