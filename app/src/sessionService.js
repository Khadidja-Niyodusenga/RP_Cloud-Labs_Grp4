// Business logic for POST /sessions. Dependencies are injected so it can be unit-tested.
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const activeKey = (collegeId) => `college:${collegeId}:active_sessions`;

/**
 * deps: { db, cache, publisher }
 *   db.getStudentWithCollege(studentId) -> { student_id, college_id, is_verified, license_capacity } | null
 *   db.toolExists(toolId)               -> boolean
 *   db.countActiveSessions(collegeId)   -> number
 *   db.insertSession(studentId, toolId) -> { id, status, requested_at }
 *   cache.get / cache.setIfAbsent / cache.incr / cache.decr
 *   publisher.publish(topic, event)
 */
function createSessionService({ db, cache, publisher, topic = 'session-requested', log = console }) {
  async function requestSession({ studentId, toolId }) {
    if (!Number.isInteger(studentId) || !Number.isInteger(toolId)) {
      throw new HttpError(400, 'studentId and toolId must be integers');
    }

    // 1. Account validation: student exists and is verified
    const student = await db.getStudentWithCollege(studentId);
    if (!student) throw new HttpError(404, 'Student not found');
    if (!student.is_verified) throw new HttpError(403, 'Student account is not validated');
    if (!(await db.toolExists(toolId))) throw new HttpError(404, 'Tool not found');

    const collegeId = student.college_id;
    const key = activeKey(collegeId);

    // 2. Capacity check using the Redis counter.
    //    Redis is much faster than running COUNT(*) on tool_sessions for every request, so the
    //    database is queried only once (when the key is missing) and then served from memory.
    //    INCR is atomic, so two simultaneous requests can never both take the last licence.
    if ((await cache.get(key)) === null) {
      await cache.setIfAbsent(key, await db.countActiveSessions(collegeId));
    }
    const inUse = await cache.incr(key);
    if (inUse > student.license_capacity) {
      await cache.decr(key); // give the reserved slot back
      throw new HttpError(409, 'No licence capacity left for this college');
    }

    // 3. Save the session; release the reserved slot if the insert fails
    let session;
    try {
      session = await db.insertSession(studentId, toolId);
    } catch (err) {
      await cache.decr(key);
      throw err;
    }

    // 4. Publish SessionRequested. The session already exists, so a Kafka failure is logged, not returned as an error.
    const event = {
      event: 'SessionRequested',
      sessionId: session.id,
      studentId,
      collegeId,
      toolId,
      timestamp: new Date().toISOString(),
    };
    try {
      await publisher.publish(topic, event);
    } catch (err) {
      log.error('Failed to publish SessionRequested', err.message);
    }

    return {
      sessionId: session.id,
      status: session.status,
      collegeId,
      licencesInUse: inUse,
      licenceCapacity: student.license_capacity,
    };
  }

  return { requestSession };
}

module.exports = { createSessionService, HttpError, activeKey };
