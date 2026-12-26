// ============================================================
// SYSTEM USE (v1.100.0) — /statistics/use
//
// Approved 26 Dec 2026: totals only, never who looked at what; a number
// below 3 people is hidden; details are not kept.
//   • A person is a code made from their number and a key that is new
//     every month. The same person gives the same code within one month,
//     so people can be counted. When the month is over the key and the
//     codes are deleted, and only the totals stay.
//   • What is kept: the month, the part of the system, how many people.
//     Never: a time, a page, how long, or a name.
//   • Alerts that led to action and what still waits come from the
//     records themselves (a pledge, a signature), not from watching.
// ============================================================
const crypto = require('crypto');
const { query } = require('../config/database');
const { createError } = require('../utils/errors');

const PARTS = { home: 'Home', goals: 'Capital goals', standing: 'My standing', documents: 'Documents', meetings: 'Meetings', requests: 'Money requests', money: 'Accounts and transactions', investments: 'Investments', statistics: 'Statistics', reports: 'Reports', tax: 'Tax' };
const TASKS = { pledge: 'Pledge', paid: '"I have paid"', request: 'Money request', sign: 'Signature' };
const TIMES = [15, 30, 60, 120, 180, 240, 300, 600, 900, 1800, 3600]; // seconds
const HIDE = 3;
let have = false;
const ready = async () => { if (!have) have = (await query(`SELECT to_regclass('public.usage_tasks') IS NOT NULL AS ok`)).rows[0].ok; return have; };
const month = (d = new Date()) => new Date(d.getTime() + 3 * 3600000).toISOString().slice(0, 7); // Kampala
const back = (n) => { const [y, m] = month().split('-').map(Number); const t = y * 12 + m - 1 - n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

const keyOf = async (m) => {
    await query('INSERT INTO usage_keys (month, salt) VALUES ($1, $2) ON CONFLICT (month) DO NOTHING', [m, crypto.randomBytes(32).toString('hex')]);
    return (await query('SELECT salt FROM usage_keys WHERE month = $1', [m])).rows[0].salt;
};
const code = (salt, userId) => crypto.createHmac('sha256', salt).update(String(userId)).digest('hex').slice(0, 32);

const seen = async (userId, part) => {
    if (!PARTS[part] || !(await ready())) return;
    const m = month(); const c = code(await keyOf(m), userId);
    await query('INSERT INTO usage_seen (month, part, person) VALUES ($1, $2, $4), ($1, $3, $4) ON CONFLICT DO NOTHING', [m, part, 'signed_in', c]);
};
const task = async (name, step, seconds) => {
    if (!TASKS[name] || !(await ready())) return;
    if (step === 'start') { await query(`INSERT INTO usage_tasks (month, task, started) VALUES ($1, $2, 1) ON CONFLICT (month, task) DO UPDATE SET started = usage_tasks.started + 1`, [month(), name]); return; }
    const i = TIMES.findIndex((t) => (Number(seconds) || 0) <= t);
    const times = Array.from({ length: TIMES.length + 1 }, (_, n) => (n === (i < 0 ? TIMES.length : i) ? 1 : 0));
    await query(`INSERT INTO usage_tasks (month, task, started, finished, times) VALUES ($1, $2, 1, 1, $3)
        ON CONFLICT (month, task) DO UPDATE SET finished = usage_tasks.finished + 1, started = GREATEST(usage_tasks.started, usage_tasks.finished + 1),
            times = (SELECT array_agg(COALESCE(a, 0) + COALESCE(b, 0) ORDER BY n) FROM unnest(usage_tasks.times, EXCLUDED.times) WITH ORDINALITY AS u(a, b, n))`, [month(), name, times]);
};
// Who signed in this month: the sign-in log (kept for security anyway) and
// the people already signed in who opened something.
const signedIn = async (m) => {
    const logins = (await query(`SELECT DISTINCT user_id FROM audit_log WHERE action = 'USER_LOGIN' AND status = 'SUCCESS' AND to_char(created_at AT TIME ZONE 'Africa/Kampala', 'YYYY-MM') = $1 AND user_id IS NOT NULL`, [m])).rows.map((r) => r.user_id);
    const k = (await query('SELECT salt FROM usage_keys WHERE month = $1', [m])).rows[0];
    if (!k) return logins.length;
    const codes = new Set((await query(`SELECT person FROM usage_seen WHERE month = $1 AND part = 'signed_in'`, [m])).rows.map((r) => r.person));
    for (const u of logins) codes.add(code(k.salt, u));
    return codes.size;
};
const closeMonths = async () => {
    if (!(await ready())) return;
    for (const { month: m } of (await query('SELECT month FROM usage_keys WHERE month < $1 ORDER BY month', [month()])).rows) {
        const n = await signedIn(m);
        await query(`INSERT INTO usage_months (month, part, people) SELECT month, part, COUNT(*)::int FROM usage_seen WHERE month = $1 AND part <> 'signed_in' GROUP BY 1, 2 ON CONFLICT (month, part) DO UPDATE SET people = EXCLUDED.people`, [m]);
        await query(`INSERT INTO usage_months (month, part, people) VALUES ($1, 'signed_in', $2) ON CONFLICT (month, part) DO UPDATE SET people = EXCLUDED.people`, [m, n]);
        await query('DELETE FROM usage_seen WHERE month = $1', [m]);
        await query('DELETE FROM usage_keys WHERE month = $1', [m]);
    }
};

const pctOf = (n, all) => (all ? Math.round((n / all) * 100) : null);
const page = async () => {
    if (!(await ready())) throw createError.badRequest('Run the database updater (v1.100.0) first.');
    const members = (await query(`SELECT COUNT(DISTINCT u.id)::int AS n FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id AND r.name <> 'Auditor' WHERE u.is_active`)).rows[0].n;
    const hide = (n) => (n > 0 && n < HIDE ? null : n);
    const months = [];
    for (let i = 5; i >= 0; i--) {
        const m = back(i);
        const kept = (await query(`SELECT people FROM usage_months WHERE month = $1 AND part = 'signed_in'`, [m])).rows[0];
        months.push({ month: m, people: hide(kept ? kept.people : await signedIn(m)) });
    }
    const now = month();
    const used = (await query(`SELECT part, COUNT(*)::int AS n FROM usage_seen WHERE month = $1 AND part <> 'signed_in' GROUP BY 1`, [now])).rows;
    const parts = Object.entries(PARTS).map(([key, label]) => ({ key, label, people: hide(used.find((u) => u.part === key)?.n || 0) }));
    const t = (await query(`SELECT task, SUM(started)::int AS started, SUM(finished)::int AS finished, array_agg(times) FILTER (WHERE cardinality(times) > 0) AS all_times FROM usage_tasks WHERE month >= $1 GROUP BY 1`, [back(5)]).catch(async () => ({ rows: [] }))).rows;
    const tasks = Object.entries(TASKS).map(([key, label]) => {
        const r = t.find((x) => x.task === key);
        if (!r) return { key, label, started: 0, finished: 0, seconds: null };
        const sum = Array.from({ length: TIMES.length + 1 }, (_, i) => (r.all_times || []).reduce((s, a) => s + (a[i] || 0), 0));
        const n = sum.reduce((a, b) => a + b, 0); let at = 0; let seconds = null;
        for (let i = 0; i < sum.length && n; i++) { at += sum[i]; if (at >= n / 2) { seconds = TIMES[i] || 3600; break; } }
        return { key, label, started: r.started, finished: r.finished, seconds };
    });
    // Alerts: was the task they point to done within 7 days? Read from the records.
    const from = `${back(5)}-01`;
    const alerts = (await query(`
        SELECT 'sign' AS key, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE signed_at <= created_at + INTERVAL '7 days')::int AS done FROM document_signatures WHERE created_at >= $1::date AND (signed_at IS NOT NULL OR created_at < NOW() - INTERVAL '7 days')
        UNION ALL SELECT 'round2', COUNT(*)::int, COUNT(*) FILTER (WHERE status IN ('CONFIRMED', 'CHANGED', 'DECLINED'))::int FROM capital_goal_reserve_requests WHERE kind = 'RESERVE' AND created_at >= $1::date AND status NOT IN ('WAITING', 'RELEASED')
        UNION ALL SELECT 'meeting', COUNT(*)::int, COUNT(*) FILTER (WHERE a.status IN ('PRESENT', 'PRESENT_VIRTUAL', 'BY_PROXY'))::int FROM meeting_attendance a JOIN company_meetings m ON m.id = a.meeting_id WHERE m.status = 'CLOSED' AND m.meeting_date >= $1::date AND m.notice_issued_at IS NOT NULL AND a.capacity <> 'IN_ATTENDANCE'
        UNION ALL SELECT 'receipt', COUNT(*)::int, COUNT(*) FILTER (WHERE acknowledged_at <= released_at + INTERVAL '7 days')::int FROM requisitions WHERE released_at >= $1::date AND legacy_one_step IS NOT TRUE AND status IN ('RELEASED', 'ACKNOWLEDGED') AND (acknowledged_at IS NOT NULL OR released_at < NOW() - INTERVAL '7 days')`, [from])).rows;
    const names = { sign: 'Sign a document', round2: 'Round 2 question', meeting: 'Meeting notice', receipt: 'Confirm money received' };
    const waiting = (await query(`
        SELECT 'Documents to sign' AS label, COUNT(*)::int AS n, MIN(s.created_at) AS oldest FROM document_signatures s WHERE s.status = 'PENDING' AND (s.target_type NOT ILIKE 'doc%' OR EXISTS (SELECT 1 FROM documents d WHERE d.id = s.target_id AND d.status IN ('DRAFT', 'FINAL')))
        UNION ALL SELECT 'Receipts to confirm', COUNT(*)::int, MIN(released_at) FROM requisitions WHERE status = 'RELEASED' AND legacy_one_step IS NOT TRUE
        UNION ALL SELECT '"I have paid" to check', COUNT(*)::int, MIN(created_at) FROM capital_goal_payment_claims WHERE status = 'WAITING'
        UNION ALL SELECT 'Money requests to decide', COUNT(*)::int, MIN(created_at) FROM requisitions WHERE status = 'PENDING'
        UNION ALL SELECT 'Round 2 questions to answer', COUNT(*)::int, MIN(created_at) FROM capital_goal_reserve_requests WHERE status = 'WAITING'`)).rows
        .map((w) => ({ ...w, days: w.oldest ? Math.floor((Date.now() - new Date(w.oldest)) / 86400000) : null }));
    return { members, months, now, parts, hide_below: HIDE, tasks, alerts: alerts.filter((a) => a.n > 0).map((a) => ({ key: a.key, label: names[a.key], n: a.n, done: a.done, pct: pctOf(a.done, a.n) })), waiting };
};
module.exports = { PARTS, TASKS, seen, task, closeMonths, page, ready };
