// ============================================================
// A SYSTEM MADE FROM A BACKUP (v1.102.0)
// Normal systems have no row in system_copy, and nothing here applies.
//   TEST  a copy to look at: it sends no email, does no nightly work and
//         makes no backups, for good.
//   REAL  the same, until the emails to set a new password are sent.
// ============================================================
const { pool } = require('../config/database');

let kept = null; let at = 0;
const forget = () => { kept = null; at = 0; };
const get = async () => {
    if (Date.now() - at < 30000) return kept;
    try {
        const r = await pool.query(`SELECT purpose, backup_no, file_name, backup_made, restored_at, opened_at FROM system_copy WHERE id = 1`);
        kept = r.rows[0] || null;
    } catch (_) { kept = null; } // the table comes with v1.102.0
    at = Date.now();
    return kept;
};
const quiet = async () => { const c = await get(); return !!c && (c.purpose === 'TEST' || !c.opened_at); };
module.exports = { get, quiet, forget };
