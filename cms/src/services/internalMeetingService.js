// ============================================================
// THE COMPANY'S OWN MEETINGS (v1.101.0)
//
// Members' meetings, management meetings, finance and treasury reviews,
// project meetings and any type the company adds. They record decisions
// and action points — never URSB resolutions; the AGM, EGM and board
// meeting stay in meetingsController.js with the form for URSB.
//
// The rules kept here, in one place:
//   WHO       the Admin, Secretary, Assistant Secretary and Directors run
//             every type; the roles named on a type ("who else may call
//             one", e.g. the Treasurer for a finance review) run that type.
//             The person writing the minutes may write them.
//   READING   those invited, Directors, Secretary; every member only when
//             the type says so.
//   LAST ONE  the last held meeting of the same type before this one's
//             day (project meetings: of the same project). Always worked
//             out from the days, never stored — a meeting recorded in
//             between corrects both sides by itself.
//   MINUTES   kept once, on the meeting. Sent for signing they become a
//             document with a copy of everything; the chairperson and the
//             secretary of the meeting sign it. Signed minutes never change.
//   ATTENDANCE "coming / not coming" is only an answer; the attendance in
//             the minutes is final.
// ============================================================

const { query } = require('../config/database');
const { createError } = require('../utils/errors');
const { generateReference, linkReferenceToRecord } = require('./referenceService');
const { getOrCreateCategory, getOrCreateChildCategory } = require('./categoryService');
const { ensurePersonSignatureSlots, getSignatureStatus } = require('./signatureService');
const gov = require('./governanceService');
const dates = require('./meetingDatesService');

const OFFICER_ROLES = ['Admin', 'Director', 'Treasurer', 'Assistant Treasurer', 'Secretary', 'Assistant Secretary', 'Coordinator', 'Administrative Officer'];
const CALLER_ROLES = ['Treasurer', 'Assistant Treasurer', 'Coordinator', 'Administrative Officer'];
const STATUTORY_LABEL = { AGM: 'Annual general meeting', EGM: 'Extraordinary general meeting', BOARD: 'Board meeting' };
const PRESENT = ['PRESENT', 'PRESENT_VIRTUAL'];

let seen = false;
const ready = async (db = { query }) => {
    if (seen) return true;
    seen = !!(await db.query(`SELECT to_regclass('public.meeting_document_choices') IS NOT NULL AS ok`)).rows[0].ok;
    return seen;
};
const isReady = () => seen; // known after the first ready(); the documents routes ask first
const assertReady = async (db) => { if (!(await ready(db))) throw createError.conflict('This part needs the v1.101.0 database update. Ask the Admin to run it.'); };

const roles = (user) => user.roles || [];
const canRunType = (user, type) => gov.canManage(user) || (type && (type.caller_roles || []).some(r => roles(user).includes(r)));

const loadType = async (db, id) => {
    const r = await db.query('SELECT * FROM meeting_types WHERE id = $1', [Number(id) || 0]);
    if (!r.rows.length) throw createError.badRequest('This type of meeting was not found.');
    return r.rows[0];
};

const normMeeting = (m) => ({ ...m, meeting_date: gov.dateStr(m.meeting_date) });

const loadInternal = async (db, id, { lock = false } = {}) => {
    const r = await db.query(`
        SELECT m.*, rr.reference_code, t.name AS type_name, t.code AS type_code, t.read_by, t.caller_roles, t.belongs_to,
               t.must_attend, t.must_attend_no, t.notice_days,
               COALESCE(p.name, i.name) AS belongs_name
        FROM   company_meetings m
        JOIN   references_registry rr ON rr.id = m.reference_id
        JOIN   meeting_types t ON t.id = m.meeting_type_id
        LEFT JOIN projects p ON p.id = m.project_id
        LEFT JOIN investments i ON i.id = m.investment_id
        WHERE  m.id = $1 ${lock ? 'FOR UPDATE OF m' : ''}`, [Number(id) || 0]);
    if (!r.rows.length) throw createError.notFound('Meeting not found.');
    return normMeeting(r.rows[0]);
};
const typeOf = (m) => ({ caller_roles: m.caller_roles });

const isInvited = async (db, userId, meetingId) =>
    (await db.query('SELECT 1 FROM meeting_attendance WHERE meeting_id = $1 AND user_id = $2', [meetingId, userId])).rows.length > 0;

const canRead = async (db, user, m) => canRunType(user, typeOf(m))
    || [m.chairperson_user_id, m.secretary_user_id].includes(user.id)
    || (m.read_by === 'MEMBERS' && roles(user).includes('Shareholder'))
    || isInvited(db, user.id, m.id);
const assertRead = async (db, user, m) => {
    if (!(await canRead(db, user, m))) throw createError.forbidden('Only the people invited, the Directors and the Secretary can open this meeting.');
};
const assertRun = (user, m) => {
    if (!canRunType(user, typeOf(m))) throw createError.forbidden('Only the Admin, the Secretary, the Assistant Secretary, a Director, or a role named on this type of meeting can do this.');
};
const canWriteMinutes = (user, m) => canRunType(user, typeOf(m)) || m.secretary_user_id === user.id;

// The same rule for lists, as SQL. m = company_meetings; adds to params.
const readableSql = (user, params, m = 'm') => {
    if (gov.canManage(user)) return 'TRUE';
    params.push(user.id); const me = `$${params.length}`;
    params.push(roles(user)); const rs = `$${params.length}::text[]`;
    return `(EXISTS (SELECT 1 FROM meeting_attendance ra WHERE ra.meeting_id = ${m}.id AND ra.user_id = ${me})
        OR ${me} IN (${m}.chairperson_user_id, ${m}.secretary_user_id)
        OR EXISTS (SELECT 1 FROM meeting_types rt WHERE rt.id = ${m}.meeting_type_id
                   AND (rt.caller_roles && ${rs} OR (rt.read_by = 'MEMBERS' AND 'Shareholder' = ANY(${rs})))))`;
};

// Documents of these meetings (and papers uploaded to a board meeting) in
// the Documents list: only for the people who may read the meeting.
const documentVisibleSql = (user, params) => {
    if (gov.canManage(user)) return 'TRUE';
    const own = readableSql(user, params, 'vm');
    const me = `$${params.length - 1}`;
    return `(d.related_record_type IS DISTINCT FROM 'company_meetings' OR NOT EXISTS (
        SELECT 1 FROM company_meetings vm WHERE vm.id = d.related_record_id AND (
            (vm.meeting_type = 'INTERNAL' AND NOT ${own})
            OR (vm.meeting_type = 'BOARD' AND d.source = 'UPLOADED'
                AND NOT EXISTS (SELECT 1 FROM meeting_attendance ba WHERE ba.meeting_id = vm.id AND ba.user_id = ${me})))))`;
};
const assertDocumentReadable = async (user, documentId) => {
    if (gov.canManage(user) || !(await ready())) return;
    const params = [documentId];
    const sql = documentVisibleSql(user, params);
    const r = await query(`SELECT 1 FROM documents d WHERE d.id = $1 AND ${sql}`, params);
    if (!r.rows.length) throw createError.forbidden('This document belongs to a meeting. Only the people invited, the Directors and the Secretary can open it.');
};

// ------------------------------------------------------------
// THE MEETING BEFORE, AND THE ONE AFTER
// ------------------------------------------------------------
const MINUTES_STATE = `COALESCE((
    SELECT CASE WHEN d.status IN ('FINAL', 'ARCHIVED') THEN 'SIGNED'
                WHEN EXISTS (SELECT 1 FROM document_signatures s WHERE s.target_type = 'DOCUMENT' AND s.target_id = d.id) THEN 'SIGNING'
                ELSE 'DRAFT' END
    FROM documents d WHERE d.related_record_type = 'company_meetings' AND d.related_record_id = m.id
      AND d.document_type = 'MEETING_MINUTES' AND d.status NOT IN ('SUPERSEDED', 'DELETED')
    ORDER BY (d.status IN ('FINAL', 'ARCHIVED')) DESC, d.id DESC LIMIT 1),
    CASE WHEN m.minutes <> '{}'::jsonb THEN 'DRAFT' ELSE 'NONE' END)`;

// held = closed, or one of the company's own whose day has passed
const HELD = `(m.status = 'CLOSED' OR (m.meeting_type = 'INTERNAL' AND m.status <> 'CANCELLED' AND m.meeting_date < (NOW() AT TIME ZONE 'Africa/Kampala')::date))`;

// key: { meeting_type, meeting_type_id, project_id, investment_id, meeting_date, start_time, id? }
const neighbour = async (db, key, side) => {
    const before = side === 'BEFORE';
    const r = await db.query(`
        SELECT m.id, m.title, m.meeting_date, m.start_time, m.status, m.created_at, ${MINUTES_STATE} AS minutes_state,
               (SELECT d.id FROM documents d WHERE d.related_record_type = 'company_meetings' AND d.related_record_id = m.id
                  AND d.document_type = 'MEETING_MINUTES' AND d.status NOT IN ('SUPERSEDED', 'DELETED')
                ORDER BY (d.status IN ('FINAL', 'ARCHIVED')) DESC, d.id DESC LIMIT 1) AS minutes_document_id
        FROM   company_meetings m
        WHERE  m.meeting_type = $1 AND m.meeting_type_id IS NOT DISTINCT FROM $2::int
          AND  m.project_id IS NOT DISTINCT FROM $3::int AND m.investment_id IS NOT DISTINCT FROM $4::int
          AND  m.id <> $5 AND m.status <> 'CANCELLED'
          AND  (m.meeting_date, m.start_time, m.id) ${before ? '<' : '>'} ($6::date, $7::time, $8::int)
          ${before ? `AND ${HELD}` : ''}
        ORDER  BY m.meeting_date ${before ? 'DESC' : ''}, m.start_time ${before ? 'DESC' : ''}, m.id ${before ? 'DESC' : ''} LIMIT 1`,
    [key.meeting_type, key.meeting_type_id || null, key.project_id || null, key.investment_id || null, key.id || 0,
        gov.dateStr(key.meeting_date), key.start_time || '00:00', key.id || 2147483647]);
    return r.rows[0] ? normMeeting(r.rows[0]) : null;
};

const normAction = (a) => ({ ...a, due_date: gov.dateStr(a.due_date), done_on: gov.dateStr(a.done_on), meeting_date: a.meeting_date ? gov.dateStr(a.meeting_date) : undefined, late: a.status === 'OPEN' && !!a.due_date && gov.dateStr(a.due_date) < gov.todayStr() });

// Action points of every earlier meeting of the same kind still open
const openActionsBefore = async (db, m) => (await db.query(`
    SELECT a.*, m.meeting_date, m.title AS meeting_title
    FROM   meeting_actions a JOIN company_meetings m ON m.id = a.meeting_id
    WHERE  a.status = 'OPEN' AND m.meeting_type = 'INTERNAL' AND m.meeting_type_id = $1
      AND  m.project_id IS NOT DISTINCT FROM $2::int AND m.investment_id IS NOT DISTINCT FROM $3::int AND m.id <> $4
      AND  (m.meeting_date, m.start_time) <= ($5::date, $6::time)
    ORDER  BY a.due_date NULLS LAST, a.id`,
[m.meeting_type_id, m.project_id, m.investment_id, m.id, m.meeting_date, m.start_time])).rows.map(normAction);

// ------------------------------------------------------------
// WHO IS INVITED
// ------------------------------------------------------------
const peopleWithRoles = async (db, names) => (await db.query(`
    SELECT u.id AS user_id, u.first_name || ' ' || u.last_name AS name, MIN(ro.name) AS role
    FROM   users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
    JOIN   roles ro ON ro.id = ur.role_id AND ro.name = ANY($1::text[])
    WHERE  u.is_active = TRUE GROUP BY u.id ORDER BY u.first_name, u.last_name`, [names])).rows;
const peopleById = async (db, ids) => (await db.query(`
    SELECT u.id AS user_id, u.first_name || ' ' || u.last_name AS name FROM users u
    WHERE u.is_active = TRUE AND u.id = ANY($1::int[]) ORDER BY u.first_name, u.last_name`, [ids.filter(Boolean)])).rows;

const invitedFor = async (db, type, { project_id = null, investment_id = null, extra = [] } = {}) => {
    let list = [];
    if (type.invite === 'MEMBERS') list = (await gov.loadMembers(db)).map(p => ({ user_id: p.user_id, name: p.name, role: 'Member' })).sort((a, b) => a.name.localeCompare(b.name));
    else if (type.invite === 'OFFICERS') list = await peopleWithRoles(db, OFFICER_ROLES);
    else if (type.invite === 'DIRECTORS') list = await peopleWithRoles(db, ['Director']);
    else if (type.invite === 'TREASURY_DIRECTORS') list = await peopleWithRoles(db, ['Treasurer', 'Assistant Treasurer', 'Director']);
    else if (type.invite === 'PROJECT') {
        const r = await db.query(`
            SELECT responsible_user_id AS a, created_by AS b FROM projects WHERE id = $1
            UNION SELECT responsible_user_id, created_by FROM investments WHERE id = $2`, [project_id, investment_id]);
        list = await peopleById(db, r.rows.flatMap(x => [x.a, x.b]));
    }
    const more = await peopleById(db, [...(type.invite_user_ids || []), ...extra]);
    const have = new Set(list.map(p => p.user_id));
    for (const p of more) if (!have.has(p.user_id)) { have.add(p.user_id); list.push(p); }
    return list;
};

const addPeople = async (client, meeting, people) => {
    let order = 0;
    for (const p of people) {
        order += 1;
        await client.query(`
            INSERT INTO meeting_attendance (meeting_id, user_id, name, capacity, designation, sort_order)
            SELECT $1, $2::int, $3, 'MEMBER', $4, $5
            WHERE NOT EXISTS (SELECT 1 FROM meeting_attendance WHERE meeting_id = $1 AND user_id = $2::int)`,
        [meeting.id, p.user_id, p.name, p.role || null, order]);
    }
};

// ------------------------------------------------------------
// MAKING ONE
// f: clean fields; returns the row. Runs inside the caller's transaction.
// ------------------------------------------------------------
const insertMeeting = async (client, user, type, f, { series = null, index = null, linkEventId = null, ip = null } = {}) => {
    const { logAction, ACTIONS, MODULES } = require('./auditService');
    const names = new Map((await peopleById(client, [f.chairperson_user_id, f.secretary_user_id])).map(p => [p.user_id, p.name]));
    for (const id of [f.chairperson_user_id, f.secretary_user_id]) if (id && !names.has(id)) throw createError.badRequest('The person chosen to lead or to write the minutes is not an active user.');
    const { referenceId, referenceCode } = await generateReference(client, 'MTG', type.code, 'COMPANY_MEETING', user.id, f.meeting_date.slice(0, 7).replace('-', ''));
    const past = f.meeting_date < gov.todayStr();
    const m = (await client.query(`
        INSERT INTO company_meetings (reference_id, meeting_type, meeting_type_id, title, meeting_date, start_time, end_time, venue, mode, virtual_link,
            chairperson_user_id, chairperson_name, secretary_user_id, secretary_name, agenda, agenda_note, project_id, investment_id,
            series_id, series_index, recorded_after_event, created_by)
        VALUES ($1,'INTERNAL',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
    [referenceId, type.id, f.title || type.name, f.meeting_date, f.start_time, f.end_time || null, f.venue || null, f.mode || 'PHYSICAL', f.virtual_link || null,
        f.chairperson_user_id || null, names.get(f.chairperson_user_id) || null, f.secretary_user_id || null, names.get(f.secretary_user_id) || null,
        JSON.stringify((f.agenda && f.agenda.length ? f.agenda : type.agenda || []).map((a, i) => ({ no: i + 1, title: a.title, description: a.description || null, business: 'ROUTINE' }))),
        f.agenda_note || null, f.project_id || null, f.investment_id || null, series ? series.id : null, index, past, user.id])).rows[0];
    await linkReferenceToRecord(client, referenceId, m.id);
    await addPeople(client, m, f.people || await invitedFor(client, type, { ...f, extra: [...(f.invite_user_ids || []), f.chairperson_user_id, f.secretary_user_id] }));
    if (linkEventId) {
        const linked = await client.query(`
            UPDATE events SET source = 'MEETING', meeting_id = $2, status = 'APPROVED', approved_at = COALESCE(approved_at, NOW())
            WHERE id = $1 AND source = 'MANUAL' AND meeting_id IS NULL RETURNING id`, [linkEventId, m.id]);
        if (!linked.rows.length) throw createError.conflict('That event is already kept by the system.');
        await client.query(`UPDATE approval_workflows SET status = 'CANCELLED', completed_at = NOW() WHERE record_type = 'events' AND record_id = $1 AND status = 'PENDING'`, [linkEventId]);
    }
    await require('./calendarService').syncMeetingEvent(client, m.id, user.id);
    await logAction(user.id, ACTIONS.MEETING_CREATED, MODULES.GOVERNANCE, {
        ipAddress: ip, recordType: 'company_meetings', recordId: m.id,
        newValues: { reference: referenceCode, type: type.name, date: f.meeting_date, series_id: series ? series.id : null },
        description: `${past ? 'Recorded' : 'Planned'} ${m.title} (${referenceCode}) for ${f.meeting_date}`, client,
    });
    return normMeeting({ ...m, reference_code: referenceCode });
};

// ------------------------------------------------------------
// REGULAR MEETINGS: the next ones are made ahead
// Half a year ahead, at least two, never more than 30 waiting.
// ------------------------------------------------------------
const AHEAD_DAYS = 183;
const plannedDates = (series, fromIndex) => {
    const out = [];
    const today = gov.todayStr();
    const horizon = gov.addDays(today, AHEAD_DAYS);
    const ends = gov.dateStr(series.ends_on);
    for (let k = fromIndex, guard = 0; guard < 800; k++, guard++) {
        const d = dates.dateAt(series, gov.dateStr(series.anchor_date), k - series.anchor_index);
        if (ends && d > ends) break;
        const future = out.filter(x => x.date >= today).length;
        if (future >= 30 || (d > horizon && future >= 2)) break;
        out.push({ index: k, date: d });
    }
    return out;
};

const extendSeries = async (client, user, series, { ip = null } = {}) => {
    const cur = (await client.query(`
        SELECT MAX(series_index) AS last, COUNT(*) FILTER (WHERE meeting_date >= $2::date AND status <> 'CANCELLED')::int AS waiting
        FROM company_meetings WHERE series_id = $1`, [series.id, gov.todayStr()])).rows[0];
    const from = cur.last === null ? series.anchor_index : cur.last + 1;
    const today = gov.todayStr();
    const horizon = gov.addDays(today, AHEAD_DAYS);
    const made = [];
    let waiting = cur.waiting;
    const t = series.template || {};
    const type = series.meeting_type_id ? await loadType(client, series.meeting_type_id) : null;
    for (const x of plannedDates(series, from)) {
        if (waiting >= 30 || (x.date > horizon && waiting >= 2)) break;
        // upkeep never makes one in the past, only the first call may
        if (x.date < today && cur.last !== null) continue;
        if (series.meeting_type === 'INTERNAL') {
            made.push(await insertMeeting(client, user, type, { ...t, title: series.title || null, meeting_date: x.date }, { series, index: x.index, ip }));
        } else {
            made.push(await require('../controllers/meetingsController').createMeetingInTransaction(client, user,
                { ...t, title: series.title || undefined, meeting_type: 'BOARD', meeting_date: x.date }, { ip, series, index: x.index }));
        }
        if (x.date >= today) waiting += 1;
    }
    return made;
};

// ------------------------------------------------------------
// DOCUMENTS OF A MEETING
// ------------------------------------------------------------
const categoryFor = async (client, m, typeName, userId) => {
    if (m.meeting_type !== 'INTERNAL') {
        const parentId = await getOrCreateCategory(client, { module: 'DOCUMENT', name: 'Statutory Records', abbreviation: 'STAT', description: 'Notices, registers of attendance, minutes and resolutions of company meetings (v1.79.0).', createdBy: userId });
        const c = m.meeting_type === 'BOARD' ? ['Board Meetings', 'BMTG', 'Board meeting notices, registers and minutes.'] : ['General Meetings', 'GMTG', 'AGM / EGM notices, proxy forms, registers and minutes.'];
        return getOrCreateChildCategory(client, { parentId, module: 'DOCUMENT', name: c[0], abbreviation: c[1], description: c[2], createdBy: userId });
    }
    const parentId = await getOrCreateCategory(client, { module: 'DOCUMENT', name: 'Meetings', abbreviation: 'MTG', description: 'Agendas, minutes and papers of the company\'s own meetings (v1.101.0).', createdBy: userId });
    return getOrCreateChildCategory(client, { parentId, module: 'DOCUMENT', name: typeName, abbreviation: m.type_code || 'OWN', description: `Agendas, minutes and papers: ${typeName}.`, createdBy: userId });
};

const companyBlock = async (db) => {
    const c = (await db.query('SELECT to_jsonb(cs) AS row FROM company_settings cs ORDER BY id LIMIT 1')).rows[0]?.row || {};
    return ['company_name', 'registration_number', 'tin', 'registered_office', 'postal_address', 'company_email', 'company_phone'].reduce((o, k) => ({ ...o, [k]: c[k] || null }), {});
};

const loadParts = async (db, m) => ({
    attendance: (await db.query(`
        SELECT id, user_id, name, capacity, designation, status, answer, answered_at FROM meeting_attendance
        WHERE meeting_id = $1 ORDER BY (capacity = 'IN_ATTENDANCE'), sort_order, name`, [m.id])).rows,
    decisions: (await db.query('SELECT id, no, decision, how FROM meeting_decisions WHERE meeting_id = $1 ORDER BY no, id', [m.id])).rows,
    actions: (await db.query('SELECT * FROM meeting_actions WHERE meeting_id = $1 ORDER BY no, id', [m.id])).rows.map(normAction),
});

const pickMeeting = (m) => ['id', 'title', 'meeting_date', 'start_time', 'end_time', 'venue', 'mode', 'virtual_link', 'chairperson_user_id', 'chairperson_name',
    'secretary_user_id', 'secretary_name', 'agenda', 'agenda_note', 'minutes', 'reference_code', 'type_name', 'belongs_name', 'meeting_type'].reduce((o, k) => ({ ...o, [k]: m[k] ?? null }), {});

// What the paper shows. kind: AGENDA | MINUTES
const snapshot = async (db, user, m, kind) => {
    const parts = await loadParts(db, m);
    const prev = await neighbour(db, m, 'BEFORE');
    const data = {
        doc_kind: kind === 'AGENDA' ? 'INTERNAL_AGENDA' : 'INTERNAL_MINUTES',
        meeting: pickMeeting(m),
        attendance: parts.attendance.map(({ answer, answered_at, ...a }) => a),
        previous: prev ? { id: prev.id, title: prev.title, meeting_date: prev.meeting_date, minutes_state: prev.minutes_state } : null,
        company: await companyBlock(db),
        generated_date: new Date().toISOString(),
        prepared_by: user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : null,
    };
    if (kind === 'AGENDA') data.carried = (await openActionsBefore(db, m)).map(a => ({ action: a.action, person_name: a.person_name, due_date: a.due_date, meeting_date: a.meeting_date }));
    else {
        data.decisions = parts.decisions.map(d => ({ no: d.no, decision: d.decision, how: d.how }));
        data.actions = parts.actions.map(a => ({ no: a.no, action: a.action, person_name: a.person_name, due_date: a.due_date }));
        data.chairperson_user_id = m.chairperson_user_id;
        data.chairperson_name = m.chairperson_name;
        data.secretary_user_id = m.secretary_user_id;
        data.secretary_name = m.secretary_name;
        data.document_date = m.meeting_date;
    }
    return data;
};

const nice = (s) => new Date(`${gov.dateStr(s)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const insertDocument = async (client, user, m, { type, code, title, data, parentId = null, version = 1, status = 'DRAFT' }) => {
    const tpl = await client.query('SELECT id FROM document_templates WHERE template_type = $1 AND is_active = TRUE ORDER BY id LIMIT 1', [type]);
    const categoryId = await categoryFor(client, m, m.type_name, user.id);
    const { referenceId, referenceCode } = await generateReference(client, 'DOC', code, 'DOCUMENT', user.id);
    const r = await client.query(`
        INSERT INTO documents (reference_id, category_id, title, document_type, source, template_id, template_data, version, parent_document_id,
            related_record_type, related_record_id, status, created_by)
        VALUES ($1,$2,$3,$4,'SYSTEM_GENERATED',$5,$6,$7,$8,'company_meetings',$9,$10,$11) RETURNING id`,
    [referenceId, categoryId, title.slice(0, 255), type, tpl.rows[0] ? tpl.rows[0].id : null, JSON.stringify(data), version, parentId, m.id, status, user.id]);
    await linkReferenceToRecord(client, referenceId, r.rows[0].id);
    return { id: r.rows[0].id, reference_code: referenceCode };
};

const liveDocument = async (db, meetingId, type, own = true) => (await db.query(`
    SELECT d.id, d.status, d.version, d.created_at, d.fully_signed_at, d.template_data->'previous'->>'id' AS previous_id, rr.reference_code
    FROM documents d JOIN references_registry rr ON rr.id = d.reference_id
    WHERE d.related_record_type = 'company_meetings' AND d.related_record_id = $1 AND d.document_type = $2 AND d.status NOT IN ('SUPERSEDED', 'DELETED')
      ${own ? `AND d.template_data->>'doc_kind' LIKE 'INTERNAL%'` : ''}
    ORDER BY (d.status IN ('FINAL', 'ARCHIVED')) DESC, d.id DESC LIMIT 1`, [meetingId, type])).rows[0] || null;

// The agenda in Documents says the same as the meeting: made the first
// time it is needed, brought up to date with every change after that.
const syncAgenda = async (client, user, m, { create = false } = {}) => {
    const doc = await liveDocument(client, m.id, 'MEETING_AGENDA');
    if (!doc && !create) return null;
    const data = await snapshot(client, user, m, 'AGENDA');
    const title = `Agenda, ${m.title}, ${nice(m.meeting_date)}`;
    if (doc && doc.status === 'DRAFT') {
        await client.query('UPDATE documents SET template_data = $2, title = $3 WHERE id = $1', [doc.id, JSON.stringify(data), title.slice(0, 255)]);
        return doc;
    }
    if (doc) await client.query(`UPDATE documents SET status = 'SUPERSEDED' WHERE id = $1`, [doc.id]);
    return insertDocument(client, user, m, { type: 'MEETING_AGENDA', code: 'AGND', title, data, parentId: doc ? doc.id : null, version: doc ? doc.version + 1 : 1 });
};

// Minutes to be signed by the chairperson and the secretary, always those two.
const sendMinutesForSigning = async (client, user, m) => {
    if (!m.chairperson_user_id || !m.secretary_user_id) throw createError.badRequest('Choose who led the meeting and who wrote the minutes first. These two sign the minutes.');
    const { attendance } = await loadParts(client, m);
    for (const [id, what] of [[m.chairperson_user_id, 'who led the meeting'], [m.secretary_user_id, 'who wrote the minutes']]) {
        const a = attendance.find(x => x.user_id === id);
        if (!a || !PRESENT.includes(a.status)) throw createError.badRequest(`The person ${what} is not marked as present. Correct "Who was there", or choose the person who did it on the day.`);
    }
    const old = (await client.query(`
        SELECT id, version FROM documents WHERE related_record_type = 'company_meetings' AND related_record_id = $1 AND document_type = 'MEETING_MINUTES'
        AND template_data->>'doc_kind' = 'INTERNAL_MINUTES' ORDER BY id DESC LIMIT 1`, [m.id])).rows[0];
    const doc = await insertDocument(client, user, m, {
        type: 'MEETING_MINUTES', code: 'MINS', title: `Minutes, ${m.title}, ${nice(m.meeting_date)}`, data: await snapshot(client, user, m, 'MINUTES'),
        parentId: old ? old.id : null, version: old ? old.version + 1 : 1,
    });
    await ensurePersonSignatureSlots(client, 'DOCUMENT', doc.id, [
        { userId: m.chairperson_user_id, positionTitle: 'Chairman' }, { userId: m.secretary_user_id, positionTitle: 'Secretary' }]);
    // the agenda is now history: it no longer changes
    await client.query(`UPDATE documents SET status = 'FINAL', approved_by = $2, approved_at = NOW()
        WHERE related_record_type = 'company_meetings' AND related_record_id = $1 AND document_type = 'MEETING_AGENDA' AND status = 'DRAFT' AND template_data->>'doc_kind' = 'INTERNAL_AGENDA'`, [m.id, user.id]);
    return doc;
};

const meetingDocuments = async (db, meetingId) => (await db.query(`
    SELECT d.id, d.title, d.document_type, d.source, d.status, d.created_at, d.file_name, d.mime_type, d.created_by, rr.reference_code,
           d.template_data->>'doc_kind' AS doc_kind,
           (SELECT COUNT(*)::int FROM document_signatures s WHERE s.target_type = 'DOCUMENT' AND s.target_id = d.id) AS signatures_needed,
           (SELECT COUNT(*)::int FROM document_signatures s WHERE s.target_type = 'DOCUMENT' AND s.target_id = d.id AND s.status = 'SIGNED') AS signatures_given
    FROM documents d LEFT JOIN references_registry rr ON rr.id = d.reference_id
    WHERE d.related_record_type = 'company_meetings' AND d.related_record_id = $1 AND d.status NOT IN ('SUPERSEDED', 'DELETED')
    ORDER BY (d.document_type = 'MEETING_AGENDA') DESC, (d.document_type = 'MEETING_MINUTES') DESC, d.created_at`, [meetingId])).rows;

// "A meeting of 14 November 2026 was recorded after these minutes were signed."
const lateNeighbourNote = async (db, m, prev) => {
    if (!prev) return null;
    const doc = await liveDocument(db, m.id, 'MEETING_MINUTES', false);
    if (!doc || !doc.fully_signed_at || new Date(prev.created_at) <= new Date(doc.fully_signed_at)) return null;
    return `A meeting of ${nice(prev.meeting_date)} was recorded after these minutes were signed. The signed minutes stay as they are.`;
};

const previousBlock = async (db, user, m) => {
    const prev = await neighbour(db, m, 'BEFORE');
    if (!prev) return null;
    const { created_at, ...p } = prev;
    return { ...p, recorded_late_note: await lateNeighbourNote(db, m, prev) };
};

const seriesBlock = async (db, m) => {
    if (!m.series_id) return null;
    const s = (await db.query('SELECT * FROM meeting_series WHERE id = $1', [m.series_id])).rows[0];
    const next = (await db.query(`
        SELECT id, meeting_date FROM company_meetings WHERE series_id = $1 AND series_index > $2 AND status <> 'CANCELLED' ORDER BY meeting_date LIMIT 4`, [s.id, m.series_index])).rows;
    return { id: s.id, status: s.status, unit: s.unit, every: s.every, pattern: s.pattern, ends_on: gov.dateStr(s.ends_on), text: dates.inWords(s, gov.dateStr(s.anchor_date)), next: next.map(x => ({ id: x.id, date: gov.dateStr(x.meeting_date) })) };
};

const fewerThanNeeded = (m, attendance) => {
    if (m.must_attend === 'NONE' || m.status !== 'CLOSED') return null;
    const asked = attendance.filter(a => a.capacity !== 'IN_ATTENDANCE');
    const here = asked.filter(a => PRESENT.includes(a.status)).length;
    const need = m.must_attend === 'NUMBER' ? m.must_attend_no : Math.ceil(asked.length / 2);
    return here < need ? `${here} of the people invited attended; this type of meeting asks for at least ${need}.` : null;
};

const buildView = async (db, user, m) => {
    const parts = await loadParts(db, m);
    const documents = await meetingDocuments(db, m.id);
    const minutesDoc = documents.find(d => d.document_type === 'MEETING_MINUTES' && ['FINAL', 'ARCHIVED'].includes(d.status)) || documents.find(d => d.document_type === 'MEETING_MINUTES' && d.doc_kind === 'INTERNAL_MINUTES') || null;
    const state = (await db.query(`SELECT ${MINUTES_STATE} AS s FROM company_meetings m WHERE m.id = $1`, [m.id])).rows[0].s;
    const run = canRunType(user, typeOf(m));
    const today = gov.todayStr();
    const next = await neighbour(db, m, 'AFTER');
    const event = (await db.query('SELECT id FROM events WHERE meeting_id = $1', [m.id])).rows[0];
    const mine = parts.attendance.find(a => a.user_id === user.id) || null;
    return {
        kind: 'INTERNAL', meeting: m, ...parts, documents,
        minutes_state: state, minutes_document_id: minutesDoc ? minutesDoc.id : null,
        minutes_signatures: minutesDoc ? (await getSignatureStatus('DOCUMENT', minutesDoc.id)).map(s => ({ name: s.required_user_name || s.role_name, position: s.role_name === 'Chairman' ? 'Chairperson' : s.role_name, status: s.status, signed_at: s.signed_at })) : [],
        previous: await previousBlock(db, user, m),
        next: next ? { id: next.id, title: next.title, meeting_date: next.meeting_date } : null,
        open_before: await openActionsBefore(db, m),
        series: await seriesBlock(db, m),
        event_id: event ? event.id : null,
        attendance_note: fewerThanNeeded(m, parts.attendance),
        my_answer: mine ? { id: mine.id, answer: mine.answer } : null,
        can: {
            run,
            write_minutes: canWriteMinutes(user, m) && m.meeting_date <= today && !['SIGNING', 'SIGNED'].includes(state) && m.status !== 'CANCELLED',
            take_back: canWriteMinutes(user, m) && state === 'SIGNING',
            change: run && m.status === 'DRAFT', change_agenda: (run || m.secretary_user_id === user.id) && !['SIGNING', 'SIGNED'].includes(state) && m.status !== 'CANCELLED',
            answer: !!mine && m.status === 'DRAFT' && m.meeting_date >= today,
        },
    };
};

module.exports = {
    OFFICER_ROLES, CALLER_ROLES, STATUTORY_LABEL, PRESENT, MINUTES_STATE, HELD,
    ready, isReady, assertReady, canRunType, canWriteMinutes, loadType, loadInternal, canRead, assertRead, assertRun, readableSql, documentVisibleSql, assertDocumentReadable,
    neighbour, openActionsBefore, normAction, invitedFor, addPeople, peopleById, insertMeeting, plannedDates, extendSeries, categoryFor, insertDocument,
    snapshot, syncAgenda, sendMinutesForSigning, liveDocument, meetingDocuments, previousBlock, seriesBlock, buildView, nice,
};
