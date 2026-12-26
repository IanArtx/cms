// ============================================================
// LEGAL DEADLINES (v1.100.0) — /statistics/deadlines
//
// One list of everything the law asks for by a day. Where the system
// knows the day it works it out (tax returns and payments, returns of
// allotment, resolutions to file); the rest the company enters: the
// annual return, data protection, licences. A repeating one makes its
// next date when it is marked as done.
//   Enter, change, mark as done, take off: Admin, Secretary, Assistant
//   Secretary, Treasurer, Assistant Treasurer, Director.
// Reminders 30 and 7 days before, on the day, and once when overdue.
// ============================================================
const { query, withTransaction } = require('../config/database');
const { createError } = require('../utils/errors');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('./referenceService');
const { notifyMany } = require('./notificationService');

const MAY = ['Admin', 'Secretary', 'Assistant Secretary', 'Treasurer', 'Assistant Treasurer', 'Director'];
const may = (user) => (user.roles || []).some((r) => MAY.includes(r));
const need = (user) => { if (!may(user)) throw createError.forbidden('The Secretary, the Treasury, a Director or the Admin keeps the legal deadlines.'); };
const today = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
const between = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const addMonths = (d, n) => { const [y, m, x] = d.split('-').map(Number); const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(x, last))).toISOString().slice(0, 10); };
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
let have = false;
const ready = async () => { if (!have) have = (await query(`SELECT to_regclass('public.legal_deadlines') IS NOT NULL AS ok`)).rows[0].ok; return have; };

// Everything with a legal day, done or not. { key, date, title, authority, detail, done, done_on, link, own }
const all = async () => {
    const out = [];
    try {
        for (const i of await require('./taxService').getCalendar()) {
            // the payment list says when a tax was paid; a return says when it was filed
            let on = null;
            const [kind, ref] = i.key.split(':');
            if (i.done && kind.startsWith('PROV')) on = (await query(`SELECT MAX(paid_date)::text AS d FROM tax_payments WHERE tax_year_id = $1 AND payment_kind = 'PROVISIONAL' AND instalment_no = $2 AND status = 'PAID'`, [ref, kind === 'PROV1' ? 1 : 2])).rows[0].d;
            if (i.done && kind === 'RETURN') on = (await query('SELECT COALESCE(filing_date, filed_at::date)::text AS d FROM tax_years WHERE id = $1', [ref])).rows[0]?.d || null;
            out.push({ key: i.key, date: i.dueDate, title: i.title, authority: 'URA', detail: i.done ? null : ({ 'Status: OPEN': 'Not started yet.', 'Status: PREPARED': 'Prepared, waiting for a Director.', 'Status: APPROVED': 'Approved, ready to file.' }[i.detail] || i.detail), done: !!i.done, done_on: on, link: '/tax' });
        }
        for (const w of (await query(`SELECT id, to_char(period_month, 'YYYY-MM') AS m, due_date::text AS due, paid_date::text AS paid FROM wht_remittances WHERE status = 'PAID'`)).rows) out.push({ key: `WHTPAID:${w.id}`, date: w.due, title: `Withholding tax for ${w.m}`, authority: 'URA', detail: null, done: true, done_on: w.paid, link: '/tax' });
    } catch (_) { /* tax not set up yet */ }
    for (const r of (await query(`SELECT return_due_date::text AS d, return_filed_at::date::text AS f, COUNT(*)::int AS n, MIN(allotment_date)::text AS a FROM share_allotments WHERE status = 'ACTIVE' AND return_due_date IS NOT NULL GROUP BY 1, 2`)).rows) out.push({ key: `ALLOT:${r.d}:${r.f}`, date: r.d, title: r.n === 1 ? 'Return of a share allotment' : `Return of ${r.n} share allotments`, authority: 'URSB', detail: `Shares given on ${day(r.a)}${r.n > 1 ? ' and after' : ''}.`, done: !!r.f, done_on: r.f, link: '/share-capital', count: r.n });
    for (const r of (await query(`SELECT id, resolution_number, title, filing_due_date::text AS d, filed_on::text AS f FROM meeting_resolutions WHERE filing_required AND result = 'CARRIED' AND filing_due_date IS NOT NULL`)).rows) out.push({ key: `RES:${r.id}`, date: r.d, title: `Resolution ${r.resolution_number || ''}`.trim(), authority: 'URSB', detail: r.title, done: !!r.f, done_on: r.f, link: `/meetings/resolutions/${r.id}` });
    if (await ready()) for (const r of (await query(`SELECT l.*, l.due_date::text AS due_date, l.done_on::text AS done_on, x.reference_code FROM legal_deadlines l JOIN references_registry x ON x.id = l.reference_id WHERE l.status <> 'REMOVED'`)).rows) out.push({ key: `OWN:${r.id}`, own: r.id, reference_code: r.reference_code, date: r.due_date, title: r.title, authority: r.authority, detail: r.note, repeats_months: r.repeats_months, done: r.status === 'DONE', done_on: r.done_on, done_reference: r.done_reference, link: null });
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title)));
};

// The usual ones nobody has entered yet, with a first date where it can be worked out.
const suggestions = async (items) => {
    const has = (re) => items.some((i) => i.own && re.test(i.title));
    const out = [];
    const agm = (await query(`SELECT MAX(meeting_date)::text AS d FROM company_meetings WHERE meeting_type = 'AGM' AND status = 'CLOSED'`)).rows[0].d;
    if (!has(/annual return/i)) out.push({ title: 'Annual return', authority: 'URSB', due_date: agm ? addDays(agm, 42) : null, repeats_months: 12, note: agm ? `Within 42 days of the annual general meeting on ${day(agm)}.` : 'Within 42 days of the annual general meeting.' });
    if (!has(/data protection/i)) out.push({ title: 'Data protection registration', authority: 'PDPO', due_date: null, repeats_months: 12, note: 'Renewed every 12 months.' });
    if (!has(/licen[cs]e/i)) out.push({ title: 'Trading licence', authority: 'City or district', due_date: null, repeats_months: 12, note: 'Renewed every year.' });
    return out;
};
const page = async (R, user) => {
    const items = await all(); const t = today();
    // the returns of allotment still to come stand as one line, on the first day
    const together = (list) => { const a = list.filter((i) => i.key.startsWith('ALLOT')); if (a.length < 2) return list; const n = a.reduce((s, i) => s + i.count, 0); return list.filter((i) => !i.key.startsWith('ALLOT') || i === a[0]).map((i) => (i === a[0] ? { ...i, title: `Returns of ${n} share allotments`, detail: `One by one until ${day(a[a.length - 1].date)}.`, count: n } : i)); };
    const each = items.filter((i) => !i.done && (i.own || between(t, i.date) <= 366)).map((i) => ({ ...i, days: between(t, i.date) }));
    const open = [...together(each.filter((i) => i.days < 0)), ...together(each.filter((i) => i.days >= 0))];
    const next = open.find((i) => i.days >= 0) || null;
    // on time or not, counted by the day it was due
    const past = items.filter((i) => i.date >= R.start && i.date <= R.to);
    const state = (i) => (i.done ? (!i.done_on ? 'DONE' : i.done_on <= i.date ? 'ON_TIME' : 'LATE') : 'MISSING');
    const filed = past.map((i) => ({ key: i.key, month: i.date.slice(0, 7), title: i.title, authority: i.authority, date: i.date, done_on: i.done_on, count: i.count || 1, state: state(i), late_days: i.done && i.done_on > i.date ? between(i.date, i.done_on) : i.done ? 0 : between(i.date, t) }));
    const months = R.months.map((m) => { const x = filed.filter((f) => f.month === m && f.date <= t); return { month: m, state: !x.length ? 'NONE' : x.some((f) => f.state === 'MISSING') ? 'MISSING' : x.some((f) => f.state === 'LATE') ? 'LATE' : 'ON_TIME' }; });
    const n = (s) => filed.filter((f) => f.state === s).length;
    return {
        range: R, next: next && { ...next, same_day: open.filter((i) => i.date === next.date).length }, open: open.filter((i) => i.days >= 0), overdue: open.filter((i) => i.days < 0),
        filed: { months, total: filed.length, on_time: n('ON_TIME') + n('DONE'), late: filed.filter((f) => f.state === 'LATE'), missing: n('MISSING') },
        done: items.filter((i) => i.own && i.done).slice(-6).reverse(), can_change: may(user) && await ready(), suggestions: may(user) && await ready() ? await suggestions(items) : [],
    };
};

const clean = (b) => {
    const x = { title: String(b.title || '').trim(), authority: String(b.authority || '').trim(), due_date: String(b.due_date || '').slice(0, 10), repeats_months: b.repeats_months ? Number(b.repeats_months) : null, note: String(b.note || '').trim() || null };
    if (x.title.length < 3 || x.title.length > 160) throw createError.badRequest('Say what must be filed or renewed.');
    if (x.authority.length < 2 || x.authority.length > 80) throw createError.badRequest('Say who asks for it, for example URSB.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.due_date) || Number.isNaN(Date.parse(x.due_date))) throw createError.badRequest('Enter the day it is due.');
    return x;
};
const insert = async (client, x, user, previous = null) => {
    const { referenceId } = await generateReference(client, MODULE_CODES.LEGAL_DEADLINE, x.authority.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase() || 'LAW', 'LEGAL_DEADLINE', user.id);
    const r = (await client.query(`INSERT INTO legal_deadlines (reference_id, title, authority, due_date, repeats_months, note, previous_id, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [referenceId, x.title, x.authority, x.due_date, x.repeats_months, x.note, previous, user.id])).rows[0];
    await linkReferenceToRecord(client, referenceId, r.id);
    return r.id;
};
const log = (client, user, action, id, description, newValues) => logAction(user.id, ACTIONS[action], MODULES.REPORTS, { recordType: 'legal_deadlines', recordId: id, newValues, description, client });
const take = async (client, id) => {
    const r = (await client.query('SELECT *, due_date::text AS due_date FROM legal_deadlines WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!r) throw createError.notFound('This deadline was not found');
    if (r.status !== 'OPEN') throw createError.badRequest(r.status === 'DONE' ? 'This is marked as done already.' : 'This was taken off the list.');
    return r;
};
const add = (body, user) => { need(user); const x = clean(body); return withTransaction(async (c) => { const id = await insert(c, x, user); await log(c, user, 'LEGAL_DEADLINE_ADDED', id, `Legal deadline added: ${x.title} (${x.authority}), due ${day(x.due_date)}`, x); return id; }); };
const change = (id, body, user) => { need(user); const x = clean(body); return withTransaction(async (c) => {
    const old = await take(c, id);
    await c.query('UPDATE legal_deadlines SET title = $2, authority = $3, due_date = $4, repeats_months = $5, note = $6, reminded_days = CASE WHEN due_date = $4::date THEN reminded_days END WHERE id = $1', [id, x.title, x.authority, x.due_date, x.repeats_months, x.note]);
    await log(c, user, 'LEGAL_DEADLINE_CHANGED', id, `Legal deadline changed: ${x.title}, due ${day(x.due_date)} (was ${old.title}, ${day(old.due_date)})`, x);
}); };
const done = (id, { done_on: on, done_reference: ref }, user) => { need(user); if (on > today()) throw createError.badRequest('The day it was done cannot be in the future.'); return withTransaction(async (c) => {
    const r = await take(c, id);
    await c.query(`UPDATE legal_deadlines SET status = 'DONE', done_on = $2, done_reference = $3, done_by = $4, done_at = NOW() WHERE id = $1`, [id, on, String(ref || '').trim() || null, user.id]);
    let next = null;
    if (r.repeats_months) { next = addMonths(r.due_date, r.repeats_months); await insert(c, { ...r, due_date: next }, user, id); }
    await log(c, user, 'LEGAL_DEADLINE_DONE', id, `Legal deadline done on ${day(on)}: ${r.title}, due ${day(r.due_date)}${next ? `. Next: ${day(next)}` : ''}`, { done_on: on, done_reference: ref });
    return next;
}); };
const remove = (id, reason, user) => { need(user); const why = String(reason || '').trim(); if (why.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).'); return withTransaction(async (c) => {
    const r = await take(c, id);
    await c.query(`UPDATE legal_deadlines SET status = 'REMOVED', removed_by = $2, removed_reason = $3 WHERE id = $1`, [id, user.id, why]);
    await log(c, user, 'LEGAL_DEADLINE_REMOVED', id, `Legal deadline taken off: ${r.title}, due ${day(r.due_date)}. ${why}`);
}); };
// The tax and share pages remind by themselves; this is for the ones entered here.
const remind = async () => {
    if (!(await ready())) return 0;
    const rows = (await query(`SELECT id, title, authority, due_date::text AS due_date, reminded_days FROM legal_deadlines WHERE status = 'OPEN' AND due_date <= $1::date + 30`, [today()])).rows;
    let n = 0;
    for (const r of rows) {
        const left = between(today(), r.due_date); const step = left < 0 ? -1 : left === 0 ? 0 : left <= 7 ? 7 : 30;
        if (r.reminded_days !== null && r.reminded_days <= step) continue;
        await query('UPDATE legal_deadlines SET reminded_days = $2 WHERE id = $1', [r.id, step]);
        const to = (await query(`SELECT DISTINCT u.id, u.first_name, u.email FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles x ON x.id = ur.role_id AND x.name IN ('Secretary', 'Assistant Secretary', 'Treasurer', 'Director') WHERE u.is_active`)).rows;
        const title = left < 0 ? `Overdue: ${r.title}` : left === 0 ? `Due today: ${r.title}` : `${r.title}: ${left} day${left === 1 ? '' : 's'} left`;
        const body = `${r.authority}, due on ${day(r.due_date)}. Mark it as done once it is filed.`;
        await notifyMany(to, 'STATISTICS_DEADLINE', () => ({ title, body, link: '/statistics/deadlines', module: 'REPORTS', recordType: 'legal_deadlines', recordId: r.id, email: { subject: title, html: `<p>${body.replace(/</g, '&lt;')}</p><p>Open Statistics › Legal deadlines.</p>` } }));
        n += 1;
    }
    return n;
};
module.exports = { all, page, add, change, done, remove, remind, ready };
