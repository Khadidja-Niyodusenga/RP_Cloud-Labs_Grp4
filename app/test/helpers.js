// Shared test helpers: in-memory fakes so unit tests need no Postgres, Redis or Kafka.
const { createApp } = require('../src/app');
const { createSessionService } = require('../src/sessionService');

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

const student = (over = {}) => ({ student_id: 1, college_id: 7, is_verified: true, license_capacity: 2, ...over });

module.exports = { makeFakes, call, student };
