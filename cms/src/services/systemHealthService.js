// ============================================================
// SYSTEM HEALTH (v1.100.0) — /statistics/health
//
// Counts, never contents: how many requests, how fast, how many errors,
// how many emails, how large. No addresses, no names, no page of a person.
//   • measure   counts every request (health checks left out) in memory
//               and writes the totals of the day once a minute.
//   • heartbeat the server notes the time once a minute. A gap of more
//               than 3 minutes is kept as a time the system was down.
//   • backups   v1.102.0: the system makes its own (System › Backups). The
//               Admin notes the day one was put back as a test.
// ============================================================
const { query, withTransaction } = require('../config/database');
const { createError } = require('../utils/errors');
const logger = require('../config/logger');

const SPEEDS = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, Infinity]; // ms
const fresh = () => ({ requests: 0, errors: 0, speeds: SPEEDS.map(() => 0), emails_sent: 0, emails_failed: 0, signins_blocked: 0 });
let now = fresh();
let have = false;
const ready = async () => { if (!have) have = (await query(`SELECT to_regclass('public.system_backup_notes') IS NOT NULL AS ok`)).rows[0].ok; return have; };
const kampala = (d = new Date()) => new Date(d.getTime() + 3 * 3600000).toISOString().slice(0, 10);
const count = (what) => { if (what in now) now[what] += 1; };

const measure = (req, res, next) => {
    if (req.path === '/health' || req.path === '/api/maintenance/status' || req.method === 'OPTIONS') return next();
    const t = process.hrtime.bigint();
    res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - t) / 1e6;
        now.requests += 1;
        if (res.statusCode >= 500 && res.statusCode !== 503) now.errors += 1; // 503 is maintenance
        now.speeds[SPEEDS.findIndex((s) => ms <= s)] += 1;
    });
    return next();
};
const write = async () => {
    if (!(await ready())) return;
    const x = now; now = fresh();
    if (!(x.requests || x.emails_sent || x.emails_failed || x.signins_blocked)) return;
    try {
        await query(`
            INSERT INTO system_days (day, requests, errors, speeds, emails_sent, emails_failed, signins_blocked) VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (day) DO UPDATE SET requests = system_days.requests + EXCLUDED.requests, errors = system_days.errors + EXCLUDED.errors,
                speeds = (SELECT array_agg(COALESCE(a, 0) + COALESCE(b, 0) ORDER BY n) FROM unnest(system_days.speeds, EXCLUDED.speeds) WITH ORDINALITY AS u(a, b, n)),
                emails_sent = system_days.emails_sent + EXCLUDED.emails_sent, emails_failed = system_days.emails_failed + EXCLUDED.emails_failed, signins_blocked = system_days.signins_blocked + EXCLUDED.signins_blocked`,
        [kampala(), x.requests, x.errors, x.speeds, x.emails_sent, x.emails_failed, x.signins_blocked]);
    } catch (err) { // keep them for the next minute
        for (const k of ['requests', 'errors', 'emails_sent', 'emails_failed', 'signins_blocked']) now[k] += x[k];
        now.speeds = now.speeds.map((n, i) => n + x.speeds[i]);
        throw err;
    }
};
const beat = async () => {
    if (!(await ready())) return;
    await withTransaction(async (client) => {
        const old = (await client.query('SELECT last_at FROM system_heartbeat WHERE id = 1 FOR UPDATE')).rows[0];
        if (!old) { await client.query('INSERT INTO system_heartbeat (id) VALUES (1) ON CONFLICT (id) DO NOTHING'); return; }
        await client.query(`INSERT INTO system_downtime (from_at, to_at) SELECT $1::timestamptz, NOW() WHERE NOW() - $1::timestamptz > INTERVAL '3 minutes'`, [old.last_at]);
        await client.query('UPDATE system_heartbeat SET last_at = NOW() WHERE id = 1');
    });
};
let timer = null;
const start = () => {
    if (timer) return;
    const tick = () => Promise.all([write(), beat()]).catch((err) => logger.warn(`System health: ${err.message}`));
    tick();
    timer = setInterval(tick, 60000);
    timer.unref();
};
const nightly = async () => {
    if (!(await ready())) return;
    const s = (await query(`SELECT pg_database_size(current_database()) AS db, (SELECT COALESCE(SUM(file_size_bytes), 0) FROM documents WHERE file_path IS NOT NULL) AS docs`)).rows[0];
    await query(`INSERT INTO system_sizes (day, database_bytes, document_bytes) VALUES ($1, $2, $3) ON CONFLICT (day) DO UPDATE SET database_bytes = EXCLUDED.database_bytes, document_bytes = EXCLUDED.document_bytes`, [kampala(), s.db, s.docs]);
};

// ------------------------------------------------------------
// THE PAGE. Officers see the summary; security numbers and the backup
// notes can be written by the Admin only.
// ------------------------------------------------------------
const DAYS = 30;
const page = async (user, checks) => {
    if (!(await ready())) throw createError.badRequest('Run the database updater (v1.100.0) first.');
    await write().catch(() => {});
    const admin = (user.roles || []).includes('Admin');
    const since = kampala(new Date(Date.now() - (DAYS - 1) * 86400000));
    const days = (await query('SELECT d.*, d.day::text AS day FROM system_days d WHERE d.day >= $1 ORDER BY d.day', [since])).rows;
    const sum = (k) => days.reduce((s, d) => s + Number(d[k]), 0);
    const speeds = SPEEDS.map((_, i) => days.reduce((s, d) => s + (d.speeds[i] || 0), 0));
    const total = speeds.reduce((s, n) => s + n, 0);
    let slow = null; let at = 0; // 95 of 100 answers came within this time
    for (let i = 0; i < speeds.length && total; i++) { at += speeds[i]; if (at >= total * 0.95) { slow = SPEEDS[i] === Infinity ? { ms: 10000, more: true } : { ms: SPEEDS[i] }; break; } }
    const h = (await query(`SELECT first_at, last_at, GREATEST(first_at, NOW() - INTERVAL '${DAYS} days') AS since FROM system_heartbeat WHERE id = 1`)).rows[0] || null;
    let up = null;
    if (h) {
        const down = (await query(`SELECT from_at, to_at, EXTRACT(EPOCH FROM to_at - GREATEST(from_at, $1::timestamptz)) AS s FROM system_downtime WHERE to_at > $1::timestamptz ORDER BY from_at DESC`, [h.since])).rows;
        const all = (Date.now() - new Date(h.since)) / 1000; const lost = down.reduce((s, d) => s + Number(d.s), 0);
        up = { since: h.since, pct: all > 3600 ? Math.floor(Math.max(0, 1 - lost / all) * 10000) / 100 : null, down_minutes: Math.round(lost / 60), times: down.length, last: down[0] ? { from: down[0].from_at, to: down[0].to_at } : null };
    }
    const note = async (kind) => (await query(`SELECT b.happened_on::text AS happened_on, b.note, u.first_name || ' ' || u.last_name AS by_name FROM system_backup_notes b LEFT JOIN users u ON u.id = b.recorded_by WHERE b.kind = $1 ORDER BY b.happened_on DESC, b.id DESC LIMIT 1`, [kind])).rows[0] || null;
    const every = Number((await query(`SELECT limit_value FROM statistics_rules WHERE rule_key = 'BACKUP_UNTESTED'`)).rows[0]?.limit_value || 90);
    const sizes = (await query(`SELECT DISTINCT ON (to_char(day, 'YYYY-MM')) to_char(day, 'YYYY-MM') AS month, database_bytes::float8 AS database_bytes, document_bytes::float8 AS document_bytes FROM system_sizes ORDER BY to_char(day, 'YYYY-MM') DESC, day DESC LIMIT 6`)).rows.reverse();
    const s = (await query(`
        SELECT COUNT(*) FILTER (WHERE action = 'USER_LOGIN_FAILED')::int AS failed,
               COUNT(*) FILTER (WHERE action IN ('ROLE_ASSIGNED', 'ROLE_REVOKED') OR (action = 'ROLE_REQUEST_REVIEWED' AND status = 'SUCCESS'))::int AS roles,
               (SELECT COALESCE(MAX(n), 0)::int FROM (SELECT COUNT(*) AS n FROM audit_log WHERE action = 'USER_LOGIN_FAILED' AND created_at >= $1::date GROUP BY created_at::date) x) AS failed_day,
               (SELECT COUNT(*)::int FROM (SELECT user_id, ip_address FROM audit_log WHERE action = 'USER_LOGIN' AND ip_address IS NOT NULL GROUP BY 1, 2 HAVING MIN(created_at) >= $1::date) y
                 WHERE EXISTS (SELECT 1 FROM audit_log a WHERE a.user_id = y.user_id AND a.action = 'USER_LOGIN' AND a.created_at < $1::date)) AS new_places
        FROM audit_log WHERE created_at >= $1::date`, [since])).rows[0];
    return {
        days: DAYS, since, counted_from: days[0]?.day || null, admin, checks, up, slow, requests: sum('requests'), errors: sum('errors'), emails: { sent: sum('emails_sent'), failed: sum('emails_failed') },
        backups: { seen: await note('SEEN'), restored: await note('RESTORED'), every, own: await require('./backup/backupService').summary().catch(() => null) }, security: { ...s, blocked: sum('signins_blocked') }, sizes,
    };
};
const noteBackup = async ({ kind, happened_on: on, note }, user) => {
    if (!(user.roles || []).includes('Admin')) throw createError.forbidden('The Admin notes the backups.');
    if (on > kampala()) throw createError.badRequest('The day cannot be in the future.');
    const why = String(note || '').trim();
    if (why.length < 5) throw createError.badRequest('Say what you saw or did (at least 5 characters).');
    const { logAction, ACTIONS, MODULES } = require('./auditService');
    const r = await query('INSERT INTO system_backup_notes (kind, happened_on, note, recorded_by) VALUES ($1, $2, $3, $4) RETURNING id', [kind, on, why, user.id]);
    await logAction(user.id, ACTIONS.BACKUP_NOTED, MODULES.SETTINGS || 'SETTINGS', { recordType: 'system_backup_notes', recordId: r.rows[0].id, description: `${kind === 'SEEN' ? 'Backup seen' : 'Backup restored as a test'} on ${on}: ${why}` });
};
module.exports = { count, measure, start, nightly, page, noteBackup, write, ready };
