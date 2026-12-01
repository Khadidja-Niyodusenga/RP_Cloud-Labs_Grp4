# Tool-Session Service: API reference

## POST /sessions

Request access to a hosted tool (e.g. Cloud IDE, ArchiCAD).

**Request body (JSON)**

| Field | Type | Description |
|---|---|---|
| studentId | integer | ID of the student in the `students` table |
| toolId | integer | ID of the tool in the `tools` table |

**Responses**

| Code | Meaning |
|---|---|
| 201 | Session created. Body: `sessionId`, `status`, `collegeId`, `licencesInUse`, `licenceCapacity` |
| 400 | `studentId` or `toolId` is missing or not an integer |
| 403 | Student account is not validated (`is_verified = false`) |
| 404 | Student or tool does not exist |
| 409 | The college has no licence capacity left |
| 500 | Unexpected error (database or Redis down) |

**Example**
```
curl -X POST localhost:3000/sessions -H 'content-type: application/json' -d '{"studentId":1,"toolId":1}'
```
```
201  {"sessionId":1,"status":"ACTIVE","collegeId":1,"licencesInUse":1,"licenceCapacity":2}
```

## How a request is processed
1. Validate the body (400).
2. Load the student and their college from PostgreSQL. Not found gives 404, not validated gives 403. Check that the tool exists (404).
3. Capacity check with Redis (see below). No capacity left gives 409.
4. Insert the session in `tool_sessions` with status `ACTIVE`.
5. Publish a `SessionRequested` event to Kafka.

## Redis usage
- Key: `college:{collegeId}:active_sessions` holds the number of `REQUESTED`/`ACTIVE` sessions of that college.
- If the key is missing, it is calculated once from the database (`COUNT`) and stored.
- Each request runs `INCR`. If the result is above `colleges.license_capacity`, we run `DECR` and return 409.
- **Why:** reading a number from Redis is far cheaper than running `COUNT(*)` on `tool_sessions` for every request, so database load stays low when many students request sessions. `INCR` is atomic, so two simultaneous requests can never take the last licence.
- If the database insert fails, the counter is decremented again.
- Not built yet: decrementing when a session ends (`ENDED`).

## Kafka usage
- Topic: `session-requested`, message key = `collegeId` (events of one college stay in order).
- Published only after the session row is saved.
- Message value (JSON):
```
{"event":"SessionRequested","sessionId":1,"studentId":1,"collegeId":1,"toolId":1,"timestamp":"2026-11-30T09:00:00.000Z"}
```
- If Kafka is unavailable the error is logged and the request still returns 201, because the session already exists. A future improvement is the outbox pattern.

## Run and test
```
docker compose -f docker-compose.pilot.yml up --build    # db, Flyway, Redis, Kafka, app
cd app && npm install && npm test                         # unit tests (no services needed)
```
Demo data (migration V3): college `RP-Kigali` with 2 licences, student 1 (validated), student 2 (not validated), tools 1 and 2.
