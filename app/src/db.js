const { Pool } = require('pg');

function createDb(connectionString) {
  const pool = new Pool({ connectionString });
  return {
    async getStudentWithCollege(studentId) {
      const { rows } = await pool.query(
        `SELECT s.id AS student_id, s.college_id, s.is_verified, c.license_capacity
           FROM students s JOIN colleges c ON c.id = s.college_id
          WHERE s.id = $1`, [studentId]);
      return rows[0] || null;
    },
    async toolExists(toolId) {
      const { rowCount } = await pool.query('SELECT 1 FROM tools WHERE id = $1', [toolId]);
      return rowCount > 0;
    },
    async countActiveSessions(collegeId) {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS n FROM tool_sessions ts
           JOIN students s ON s.id = ts.student_id
          WHERE s.college_id = $1 AND ts.status IN ('REQUESTED','ACTIVE')`, [collegeId]);
      return rows[0].n;
    },
    async insertSession(studentId, toolId) {
      const { rows } = await pool.query(
        `INSERT INTO tool_sessions (student_id, tool_id, status, started_at)
         VALUES ($1, $2, 'ACTIVE', now())
         RETURNING id, status, requested_at`, [studentId, toolId]);
      return rows[0];
    },
    close: () => pool.end(),
  };
}

module.exports = { createDb };
