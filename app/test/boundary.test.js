// Boundary value analysis and decision-table tests for POST /sessions.
// A college licence allows between 5 and 100 concurrent sessions.
const test = require('node:test');
const assert = require('node:assert');
const { makeFakes, call, student } = require('./helpers');

// BVA: licence capacity at its limits (5 and 100), with the number of sessions already active
// just below, at, and above the limit.   [capacity, activeNow, expectedStatus, label]
const boundaryCases = [
  [5, 0, 201, 'capacity 5, 0 active: first session accepted'],
  [5, 4, 201, 'capacity 5, 4 active: 5th (last) session accepted'],
  [5, 5, 409, 'capacity 5, 5 active: 6th session rejected'],
  [6, 5, 201, 'capacity 6, 5 active: 6th (last) session accepted'],
  [6, 6, 409, 'capacity 6, 6 active: 7th session rejected'],
  [99, 98, 201, 'capacity 99, 98 active: 99th (last) session accepted'],
  [99, 99, 409, 'capacity 99, 99 active: 100th session rejected'],
  [100, 99, 201, 'capacity 100, 99 active: 100th (last) session accepted'],
  [100, 100, 409, 'capacity 100, 100 active: 101st session rejected'],
  [100, 101, 409, 'capacity 100, 101 active (over limit): rejected'],
];

for (const [capacity, active, expected, label] of boundaryCases) {
  test(`BVA: ${label}`, async () => {
    const f = makeFakes({ student: student({ license_capacity: capacity }), dbCount: active });
    const r = await call(f, { studentId: 1, toolId: 1 });
    assert.equal(r.status, expected);
    assert.equal(f.inserted.length, expected === 201 ? 1 : 0);
  });
}

// Decision table: "account validated?" x "college has capacity?"
//   validated  capacity   expected
//   Yes        Yes        201 session created
//   Yes        No         409 no capacity
//   No         Yes        403 account not validated
//   No         No         403 account not validated (account is checked first)
const decisionTable = [
  [true, true, 201], [true, false, 409], [false, true, 403], [false, false, 403],
];

for (const [validated, hasCapacity, expected] of decisionTable) {
  test(`Decision table: validated=${validated}, capacity=${hasCapacity} -> ${expected}`, async () => {
    const f = makeFakes({
      student: student({ is_verified: validated, license_capacity: 5 }),
      dbCount: hasCapacity ? 2 : 5,
    });
    const r = await call(f, { studentId: 1, toolId: 1 });
    assert.equal(r.status, expected);
    assert.equal(f.inserted.length, expected === 201 ? 1 : 0);
  });
}
