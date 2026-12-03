const test = require('node:test');
const assert = require('node:assert');
const { makeFakes, call, student } = require('./helpers');

const verified = student();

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
  assert.equal(r.status, 201);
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
  assert.equal(r.status, 201);
  assert.equal(f.inserted.length, 1);
});

test('Redis slot is released if the database insert fails', async () => {
  const f = makeFakes({ student: verified });
  f.db.insertSession = async () => { throw new Error('db down'); };
  const r = await call(f, { studentId: 1, toolId: 1 });
  assert.equal(r.status, 500);
  assert.equal(f.store.get('college:7:active_sessions'), 0);
});
