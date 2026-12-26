// ============================================================
// THE COMPANY CALENDAR (v1.94.0)
//
// Requested directly (21 Dec 2026):
//   "if a meeting is scheduled in the system beforehand an event is
//    created automatically with the details and an email is sent to the
//    members expected to attend. This should also work the way around if
//    a scheduled event is a meeting.
//    The company's date of incooperation makes an automatically yearly
//    event. - repeating events don't have to be redundantly shown in the
//    list. We can also adopt a calendar style view as a default option
//    with the list view all selectable"
// Confirmed: the event is made at once; the email goes with the notice
// (the legal notice, sent by issueNotice to everyone on the register);
// the anniversary — every member is told on the day.
//
//   syncMeetingEvent(meetingId)   the calendar entry of a meeting, made or
//                                 brought up to date (source MEETING)
//   ensureMeetingEvents()         every meeting has its entry (also the
//                                 ones made before v1.94.0)
//   ensureAnniversaryEvent()      the yearly anniversary, from the
//                                 incorporation date (source ANNIVERSARY)
//   occurrences(event, from, to)  the dates a repeating event falls on
//   nextOccurrence(event, after)  the next one
//   notifyAnniversary()           every member, on the day (scheduler)
//
// Times: the company works in Kampala time (UTC+3, no summer time).
// ============================================================

const { query, withTransaction } = require('../config/database');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('./referenceService');
const { getOrCreateCategory, getOrCreateChildCategory } = require('./categoryService');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const logger = require('../config/logger');

const TZ = 'Africa/Kampala';
const OFFSET_MS = 3 * 3600 * 1000; // Kampala is UTC+3 all year

let readySeen = false;
const ready = async (db = { query }) => {
    if (readySeen) return true;
    const r = await db.query(`
        SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'events' AND column_name = 'source') AS ok`);
    readySeen = !!r.rows[0].ok;
    return readySeen;
};

// v1.101.0 — the company's own types of meeting
let typesSeen = false;
const typesReady = async (db) => { if (!typesSeen) typesSeen = !!(await db.query(`SELECT to_regclass('public.meeting_types') IS NOT NULL AS ok`)).rows[0].ok; return typesSeen; };

const MEETING_LABEL = { AGM: 'Annual General Meeting', EGM: 'Extraordinary General Meeting', BOARD: 'Board meeting' };
const dateStr = (d) => {
    if (!d) return null;
    if (d instanceof Date) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return String(d).slice(0, 10);
};
const prettyDate = (d) => {
    const s = dateStr(d);
    if (!s) return '';
    const [y, m, day] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const eventTypeId = async (db, name, abbr) => {
    const r = await db.query(`SELECT id FROM event_types WHERE (name = $1 OR abbreviation = $2) ORDER BY (name = $1) DESC, id LIMIT 1`, [name, abbr]);
    if (r.rows.length) return r.rows[0].id;
    const ins = await db.query(`INSERT INTO event_types (name, abbreviation, description) VALUES ($1,$2,$3) RETURNING id`,
        [name, abbr, `${name} (added by the system, v1.94.0)`]);
    return ins.rows[0].id;
};

const calendarCategory = async (client, child, abbr, description, userId) => {
    const parentId = await getOrCreateCategory(client, {
        module: 'EVENT', name: 'Company Calendar', abbreviation: 'CAL',
        description: 'Entries the system keeps in the calendar: company meetings and anniversaries (v1.94.0).', createdBy: userId,
    });
    return getOrCreateChildCategory(client, { parentId, module: 'EVENT', name: child, abbreviation: abbr, description, createdBy: userId });
};

// Someone to stand as the maker of a system entry (events.created_by is required)
const systemUserId = async (db) => {
    const r = await db.query(`
        SELECT u.id FROM users u
        JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
        JOIN roles r ON r.id = ur.role_id AND r.name = 'Admin'
        ORDER BY u.id LIMIT 1`);
    if (r.rows.length) return r.rows[0].id;
    const any = await db.query('SELECT MIN(id) AS id FROM users');
    return any.rows[0].id;
};

// ------------------------------------------------------------
// A MEETING'S CALENDAR ENTRY
// ------------------------------------------------------------
const meetingDescription = (m) => {
    const lines = [];
    const own = m.meeting_type === 'INTERNAL'; // v1.101.0
    lines.push(`${own ? m.type_name : MEETING_LABEL[m.meeting_type] || 'Meeting'} — meeting reference ${m.reference_code || ''}.`.replace(' .', '.'));
    if (own) { if (m.invited_at) lines.push(`Invitation sent on ${prettyDate(m.invited_at)}.`); }
    else if (m.status === 'DRAFT') lines.push('The notice has not been issued yet; everyone on the register is emailed when it is.');
    else if (m.notice_issued_at) lines.push(`Notice issued on ${prettyDate(m.notice_issued_at)}.`);
    if (m.status === 'CANCELLED' && m.cancelled_reason) lines.push(`Cancelled: ${m.cancelled_reason}`);
    const agenda = Array.isArray(m.agenda) ? m.agenda : [];
    if (agenda.length && !own) lines.push(`Agenda: ${agenda.map((a, i) => `${i + 1}. ${a.title}`).join('; ')}.`);
    lines.push(own ? 'Open the meeting for its papers, its minutes and what was decided.' : 'Open the meeting under Meetings and resolutions for the notice, the register and proxies.');
    return lines.join('\n');
};

const EVENT_STATUS_OF_MEETING = {
    DRAFT: 'APPROVED', NOTICE_ISSUED: 'APPROVED', IN_PROGRESS: 'APPROVED', CLOSED: 'COMPLETED', CANCELLED: 'CANCELLED',
};

const syncMeetingEvent = async (client, meetingId, userId = null) => {
    if (!(await ready(client))) return null;
    const mr = await client.query(`
        SELECT m.*, rr.reference_code, ${await typesReady(client) ? '(SELECT t.name FROM meeting_types t WHERE t.id = m.meeting_type_id)' : 'NULL'} AS type_name,
               ((m.meeting_date + m.start_time) AT TIME ZONE '${TZ}') AS starts_at,
               CASE WHEN m.end_time IS NOT NULL THEN ((m.meeting_date + m.end_time) AT TIME ZONE '${TZ}') END AS ends_at
        FROM   company_meetings m JOIN references_registry rr ON rr.id = m.reference_id
        WHERE  m.id = $1`, [meetingId]);
    const m = mr.rows[0];
    if (!m) return null;
    const status = EVENT_STATUS_OF_MEETING[m.status] || 'APPROVED';
    const isOnline = m.mode !== 'PHYSICAL';
    const location = m.mode === 'VIRTUAL' ? 'Online' : (m.venue || null);
    const existing = (await client.query(`SELECT id, status FROM events WHERE meeting_id = $1 FOR UPDATE`, [m.id])).rows[0];
    if (existing) {
        await client.query(`
            UPDATE events SET title = $2, description = $3, location = $4, event_date = $5, end_date = $6, status = $7,
                   is_online = $8, meeting_link = $9, meeting_provider = CASE WHEN $9::text IS NULL THEN NULL ELSE 'MANUAL' END,
                   source = 'MEETING'
            WHERE id = $1`,
        [existing.id, m.title, meetingDescription(m), location, m.starts_at, m.ends_at, status, isOnline, m.virtual_link || null]);
        return existing.id;
    }
    const by = userId || m.created_by || await systemUserId(client);
    const typeId = await eventTypeId(client, 'Meeting', 'MTG');
    const catId = await calendarCategory(client, 'Company Meetings', 'CMTG', 'AGMs, EGMs and board meetings — each follows its meeting.', by);
    const { referenceId, referenceCode } = await generateReference(client, MODULE_CODES.EVENT, 'MTG', 'EVENT', by);
    const ins = await client.query(`
        INSERT INTO events (reference_id, event_type_id, category_id, title, description, location, event_date, end_date,
            recurrence, status, is_online, meeting_link, meeting_provider, notify_all_users, created_by, approved_at, source, meeting_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'NONE',$9,$10,$11,CASE WHEN $11::text IS NULL THEN NULL ELSE 'MANUAL' END,FALSE,$12,NOW(),'MEETING',$13)
        RETURNING id`,
    [referenceId, typeId, catId, m.title, meetingDescription(m), location, m.starts_at, m.ends_at, status, isOnline,
        m.virtual_link || null, by, m.id]);
    await linkReferenceToRecord(client, referenceId, ins.rows[0].id);
    await logAction(by, ACTIONS.MEETING_EVENT_SYNCED, MODULES.EVENTS, {
        recordType: 'events', recordId: ins.rows[0].id, newValues: { meeting_id: m.id, reference: referenceCode },
        description: `Calendar entry ${referenceCode} made for ${m.title} (${m.reference_code})`, client,
    });
    return ins.rows[0].id;
};

// After a meeting changed — never fails the meeting's own action.
const syncMeetingEventSafe = async (meetingId, userId = null) => {
    try {
        return await withTransaction(client => syncMeetingEvent(client, meetingId, userId));
    } catch (err) {
        logger.warn(`Calendar entry of meeting ${meetingId} not updated: ${err.message}`);
        return null;
    }
};

// Every meeting has its calendar entry (the ones made before v1.94.0 too)
const ensureMeetingEvents = async () => {
    if (!(await ready())) return 0;
    const missing = await query(`
        SELECT m.id FROM company_meetings m
        WHERE NOT EXISTS (SELECT 1 FROM events e WHERE e.meeting_id = m.id)
        ORDER BY m.id LIMIT 200`).catch(() => ({ rows: [] }));
    let n = 0;
    for (const r of missing.rows) { if (await syncMeetingEventSafe(r.id)) n++; }
    return n;
};

// ------------------------------------------------------------
// THE COMPANY'S ANNIVERSARY (yearly, from the incorporation date)
// ------------------------------------------------------------
const ensureAnniversaryEvent = async (userId = null) => {
    if (!(await ready())) return null;
    try {
        return await withTransaction(async (client) => {
            const cs = (await client.query(`
                SELECT company_name, registration_number, incorporation_date FROM company_settings ORDER BY id LIMIT 1`)).rows[0];
            const existing = (await client.query(`SELECT * FROM events WHERE source = 'ANNIVERSARY' FOR UPDATE`)).rows[0];
            if (!cs || !cs.incorporation_date) {
                if (existing && existing.status !== 'CANCELLED') {
                    await client.query(`UPDATE events SET status = 'CANCELLED' WHERE id = $1`, [existing.id]);
                }
                return null;
            }
            const inc = dateStr(cs.incorporation_date);
            const name = cs.company_name || 'The company';
            const title = `Anniversary of ${name}`;
            const description = `${name} was incorporated on ${prettyDate(inc)}${cs.registration_number ? ` (Registration No. ${cs.registration_number})` : ''}. `
                + 'Every member is told on the day. This entry follows the date of incorporation under Tax › Registration.';
            const startsAt = `${inc}T09:00:00+03:00`;
            if (existing) {
                await client.query(`
                    UPDATE events SET title = $2, description = $3, event_date = $4, end_date = NULL, recurrence = 'ANNUALLY', status = 'APPROVED'
                    WHERE id = $1`, [existing.id, title, description, startsAt]);
                return existing.id;
            }
            const by = userId || await systemUserId(client);
            const typeId = await eventTypeId(client, 'Company Anniversary', 'ANN');
            const catId = await calendarCategory(client, 'Anniversaries', 'ANNV', 'The company\'s anniversary, every year.', by);
            const { referenceId, referenceCode } = await generateReference(client, MODULE_CODES.EVENT, 'ANN', 'EVENT', by);
            const ins = await client.query(`
                INSERT INTO events (reference_id, event_type_id, category_id, title, description, location, event_date,
                    recurrence, status, is_online, notify_all_users, created_by, approved_at, source)
                VALUES ($1,$2,$3,$4,$5,NULL,$6,'ANNUALLY','APPROVED',FALSE,TRUE,$7,NOW(),'ANNIVERSARY') RETURNING id`,
            [referenceId, typeId, catId, title, description, startsAt, by]);
            await linkReferenceToRecord(client, referenceId, ins.rows[0].id);
            await logAction(by, ACTIONS.EVENT_CREATED, MODULES.EVENTS, {
                recordType: 'events', recordId: ins.rows[0].id, newValues: { reference: referenceCode, incorporation_date: inc },
                description: `Yearly anniversary entry ${referenceCode} made from the incorporation date (${inc})`, client,
            });
            return ins.rows[0].id;
        });
    } catch (err) {
        logger.warn(`Anniversary entry not made: ${err.message}`);
        return null;
    }
};

// ------------------------------------------------------------
// REPEATING EVENTS
// ------------------------------------------------------------
// The Kampala wall-clock parts of a moment
const localParts = (d) => {
    const t = new Date(new Date(d).getTime() + OFFSET_MS);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth(), day: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() };
};
// A Kampala wall-clock time back to a moment; a day past the month's
// end falls on its last day (29 February → 28 February).
const fromLocal = (y, m, day, h, mi, s) => {
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(day, last), h, mi, s) - OFFSET_MS);
};

const nth = (event, k) => {
    const p = localParts(event.event_date);
    switch (event.recurrence) {
    case 'DAILY': return new Date(new Date(event.event_date).getTime() + k * 86400000);
    case 'WEEKLY': return new Date(new Date(event.event_date).getTime() + k * 7 * 86400000);
    case 'MONTHLY': { const mm = p.m + k; return fromLocal(p.y + Math.floor(mm / 12), ((mm % 12) + 12) % 12, p.day, p.h, p.mi, p.s); }
    case 'ANNUALLY': return fromLocal(p.y + k, p.m, p.day, p.h, p.mi, p.s);
    default: return k === 0 ? new Date(event.event_date) : null;
    }
};
const isRepeating = (event) => ['DAILY', 'WEEKLY', 'MONTHLY', 'ANNUALLY'].includes(event.recurrence);
const durationMs = (event) => (event.end_date ? new Date(event.end_date).getTime() - new Date(event.event_date).getTime() : 0);

// Every date between from and to (inclusive) — at most `max`
const occurrences = (event, from, to, max = 400) => {
    const out = [];
    const f = new Date(from).getTime();
    const t = new Date(to).getTime();
    const dur = durationMs(event);
    if (!isRepeating(event)) {
        const s = new Date(event.event_date).getTime();
        const e = s + dur;
        if (e >= f && s <= t) out.push({ start: new Date(s), end: event.end_date ? new Date(e) : null, index: 0 });
        return out;
    }
    // jump close to `from` instead of walking from the first date
    const s0 = new Date(event.event_date).getTime();
    let k = 0;
    if (f > s0) {
        const per = { DAILY: 86400000, WEEKLY: 7 * 86400000, MONTHLY: 28 * 86400000, ANNUALLY: 365 * 86400000 }[event.recurrence];
        k = Math.max(0, Math.floor((f - s0) / per) - 2);
    }
    for (let guard = 0; guard < 5000 && out.length < max; guard++, k++) {
        const s = nth(event, k);
        if (!s) break;
        const st = s.getTime();
        if (st > t) break;
        if (st + dur >= f) out.push({ start: s, end: event.end_date ? new Date(st + dur) : null, index: k });
    }
    return out;
};

const nextOccurrence = (event, after = new Date()) => {
    if (!isRepeating(event)) return new Date(event.event_date);
    const list = occurrences(event, after, new Date(new Date(after).getTime() + 370 * 86400000), 1);
    return list.length ? list[0].start : null;
};

// ------------------------------------------------------------
// THE ANNIVERSARY: every member is told on the day
// ------------------------------------------------------------
const notifyAnniversary = async (today = null) => {
    if (!(await ready())) return 0;
    const { notifyMany } = require('./notificationService');
    const { wrapEmail } = require('./emailTemplates');
    const ev = (await query(`SELECT * FROM events WHERE source = 'ANNIVERSARY' AND status = 'APPROVED'`)).rows[0];
    if (!ev) return 0;
    const nowLocal = localParts(today ? new Date(`${today}T12:00:00+03:00`) : new Date());
    const todayStr = `${nowLocal.y}-${String(nowLocal.m + 1).padStart(2, '0')}-${String(nowLocal.day).padStart(2, '0')}`;
    const p = localParts(ev.event_date);
    const thisYear = fromLocal(nowLocal.y, p.m, p.day, 12, 0, 0);
    const occ = localParts(thisYear);
    const occStr = `${occ.y}-${String(occ.m + 1).padStart(2, '0')}-${String(occ.day).padStart(2, '0')}`;
    if (occStr !== todayStr) return 0;
    const years = nowLocal.y - p.y;
    if (years < 1) return 0;
    if (ev.last_occurrence_notified && dateStr(ev.last_occurrence_notified) >= todayStr) return 0;
    // claim the day first, so a second run never sends twice
    const claimed = await query(`
        UPDATE events SET last_occurrence_notified = $2
        WHERE id = $1 AND (last_occurrence_notified IS NULL OR last_occurrence_notified < $2) RETURNING id`, [ev.id, todayStr]);
    if (!claimed.rows.length) return 0;
    const cs = (await query(`SELECT company_name FROM company_settings ORDER BY id LIMIT 1`)).rows[0] || {};
    const name = cs.company_name || 'The company';
    const members = (await query(`
        SELECT DISTINCT u.id, u.email, u.first_name
        FROM   users u
        JOIN   user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
        JOIN   roles r ON r.id = ur.role_id
        WHERE  u.is_active = TRUE AND r.name <> 'Auditor'`)).rows;
    const ord = (n) => { const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
    const html = await wrapEmail(`
        <p>Today is the <strong>${ord(years)} anniversary</strong> of ${name}, incorporated on ${prettyDate(`${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`)}.</p>
        <p>Thank you for being part of it.</p>`, { preheader: `${name} is ${years} year${years === 1 ? '' : 's'} old today` });
    await notifyMany(members, 'EVENT_ANNIVERSARY', () => ({
        title: `${name}: ${ord(years)} anniversary today`,
        body: `${name} was incorporated ${years} year${years === 1 ? '' : 's'} ago today.`,
        link: '/events', module: 'EVENTS', recordType: 'events', recordId: ev.id,
        email: { subject: `${name} — ${ord(years)} anniversary`, html },
    }));
    return members.length;
};

module.exports = {
    TZ, ready, syncMeetingEvent, syncMeetingEventSafe, ensureMeetingEvents, ensureAnniversaryEvent,
    occurrences, nextOccurrence, isRepeating, notifyAnniversary, localParts,
};
