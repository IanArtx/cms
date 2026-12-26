// ============================================================
// THE COMPANY'S OWN MEETINGS (v1.101.0) — /api/meetings/...
// Types of meeting, regular meetings, agenda and minutes kept on the
// meeting, decisions, action points, papers, and earlier documents.
// The rules are in services/internalMeetingService.js.
// ============================================================

const { query, withTransaction } = require('../config/database');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess, sendCreated } = require('../utils/response');
const { logAction, ACTIONS, MODULES } = require('../services/auditService');
const { generateReference, linkReferenceToRecord } = require('../services/referenceService');
const { uploadBuffer, generateKey, sendFileDownload, toKey } = require('../services/storageService');
const { notifyMany, notify } = require('../services/notificationService');
const { getSignatureStatus, notifyPendingSignatories } = require('../services/signatureService');
const { getAppliedStamps } = require('../services/stampService');
const { wrapEmail } = require('../services/emailTemplates');
const logger = require('../config/logger');
const gov = require('../services/governanceService');
const calendar = require('../services/calendarService');
const dates = require('../services/meetingDatesService');
const im = require('../services/internalMeetingService');

const text = (v, max = 5000) => { const s = v === undefined || v === null ? '' : String(v).trim(); return s ? s.slice(0, max) : null; };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(s || ''));
const intOrNull = (v) => { const n = Number(v); return v !== null && v !== '' && v !== undefined && Number.isInteger(n) && n > 0 ? n : null; };
const requireManager = (user) => { if (!gov.canManage(user)) throw createError.forbidden('Only the Admin, the Secretary, the Assistant Secretary or a Director can do this.'); };
const safeRule = (r) => { try { return dates.cleanRule(r); } catch (e) { throw createError.badRequest(e.message); } };
const db = { query };
const audit = (req, action, m, description, newValues = {}, client = undefined) => logAction(req.user.id, action, MODULES.GOVERNANCE, {
    ipAddress: req.ip, recordType: 'company_meetings', recordId: m.id, newValues, description, ...(client ? { client } : {}),
});

const cleanAgenda = (list) => {
    if (!Array.isArray(list)) throw createError.badRequest('The agenda must be a list of points.');
    if (list.length > 60) throw createError.badRequest('At most 60 points.');
    return list.filter(a => text(a && a.title)).map((a, i) => ({ no: i + 1, title: text(a.title, 300), description: text(a.description, 2000), business: 'ROUTINE' }));
};

// Fields of a meeting. partial: only what was sent.
const cleanFields = (b, { partial = false } = {}) => {
    const f = {};
    const has = (k) => b[k] !== undefined;
    if (!partial || has('meeting_date')) { if (!isDate(b.meeting_date)) throw createError.badRequest('Choose the day of the meeting.'); f.meeting_date = b.meeting_date; }
    if (!partial || has('start_time')) { if (!isTime(b.start_time)) throw createError.badRequest('Give the time the meeting starts.'); f.start_time = b.start_time; }
    if (has('end_time')) { if (b.end_time && !isTime(b.end_time)) throw createError.badRequest('The end must be a time.'); f.end_time = b.end_time || null; }
    if (f.start_time && f.end_time && f.end_time.slice(0, 5) <= f.start_time.slice(0, 5)) throw createError.badRequest('The meeting must end after it starts.');
    if (has('title')) f.title = text(b.title, 255);
    if (has('mode')) { if (!['PHYSICAL', 'VIRTUAL', 'HYBRID'].includes(b.mode)) throw createError.badRequest('Choose where the meeting is held.'); f.mode = b.mode; }
    if (has('venue')) f.venue = text(b.venue, 500);
    if (has('virtual_link')) { f.virtual_link = text(b.virtual_link, 500); if (f.virtual_link && !/^https?:\/\//i.test(f.virtual_link)) throw createError.badRequest('The online link must start with https://'); }
    for (const k of ['chairperson_user_id', 'secretary_user_id']) if (has(k)) f[k] = intOrNull(b[k]);
    if (has('agenda')) f.agenda = cleanAgenda(b.agenda);
    if (has('agenda_note')) f.agenda_note = text(b.agenda_note, 3000);
    if (has('invite_user_ids')) f.invite_user_ids = (Array.isArray(b.invite_user_ids) ? b.invite_user_ids : []).map(intOrNull).filter(Boolean);
    return f;
};

const cleanBelongs = async (type, b) => {
    const project_id = intOrNull(b.project_id);
    const investment_id = project_id ? null : intOrNull(b.investment_id);
    if (type.belongs_to !== 'PROJECT') return { project_id: null, investment_id: null };
    if (!project_id && !investment_id) throw createError.badRequest('Choose the project or the investment this meeting is about.');
    const r = await query(project_id ? 'SELECT id FROM projects WHERE id = $1' : 'SELECT id FROM investments WHERE id = $1', [project_id || investment_id]);
    if (!r.rows.length) throw createError.badRequest('That project or investment was not found.');
    return { project_id, investment_id };
};

// ============================================================
// TYPES
// ============================================================
const listTypes = asyncHandler(async (req, res) => {
    await im.assertReady(db);
    const s = await gov.getSettings(db);
    const r = await query(`
        SELECT t.*, (SELECT COUNT(*)::int FROM company_meetings m WHERE m.meeting_type_id = t.id) AS used
        FROM meeting_types t ORDER BY t.sort_order, t.name`);
    const all = gov.canManage(req.user);
    sendSuccess(res, {
        types: r.rows.filter(t => all || t.is_active).map(t => ({ ...t, can_call: t.is_active && im.canRunType(req.user, t), usual: t.usual_rule ? dates.periodWords(t.usual_rule) : null })),
        statutory: [
            { type: 'AGM', name: im.STATUTORY_LABEL.AGM, who: 'Every member with shares', notice_days: s.agm_notice_days },
            { type: 'EGM', name: im.STATUTORY_LABEL.EGM, who: 'Every member with shares', notice_days: s.general_meeting_notice_days, notice_days_special: s.special_resolution_notice_days },
            { type: 'BOARD', name: im.STATUTORY_LABEL.BOARD, who: 'Every Director', notice_days: s.board_meeting_notice_days },
        ],
        can_manage: all, can_call_any: all || r.rows.some(t => t.is_active && im.canRunType(req.user, t)), caller_roles: im.CALLER_ROLES,
    });
});

const cleanType = (b, cur = {}) => {
    const v = (k, d) => (b[k] === undefined ? (cur[k] === undefined ? d : cur[k]) : b[k]);
    const name = text(v('name'), 80);
    if (!name || name.length < 3) throw createError.badRequest('Give the type a name.');
    if (/^(agm|egm|board meeting|annual general meeting|extraordinary general meeting|meeting of the board.*)$/i.test(name)) throw createError.badRequest('That name belongs to a meeting fixed by law. Choose another name.');
    const invite = v('invite', 'CHOSEN');
    if (!['MEMBERS', 'OFFICERS', 'DIRECTORS', 'TREASURY_DIRECTORS', 'PROJECT', 'CHOSEN'].includes(invite)) throw createError.badRequest('Choose who is invited.');
    const ids = (v('invite_user_ids', []) || []).map(intOrNull).filter(Boolean);
    const notice = Number(v('notice_days', 7));
    if (!Number.isInteger(notice) || notice < 0 || notice > 90) throw createError.badRequest('Notice must be 0 to 90 days.');
    const must = v('must_attend', 'NONE');
    if (!['NONE', 'NUMBER', 'HALF'].includes(must)) throw createError.badRequest('Choose who must attend.');
    const mustNo = must === 'NUMBER' ? intOrNull(v('must_attend_no')) : null;
    if (must === 'NUMBER' && !mustNo) throw createError.badRequest('Say how many people must attend.');
    const read = v('read_by', 'INVITED');
    if (!['INVITED', 'MEMBERS'].includes(read)) throw createError.badRequest('Choose who may read the minutes.');
    return {
        name, invite, invite_user_ids: ids, notice_days: notice, must_attend: must, must_attend_no: mustNo, read_by: read,
        belongs_to: invite === 'PROJECT' ? 'PROJECT' : 'NONE',
        agenda: cleanAgenda(v('agenda', [])).map(({ title, description }) => (description ? { title, description } : { title })),
        usual_rule: v('usual_rule', null) ? safeRule(v('usual_rule')) : null,
        caller_roles: (v('caller_roles', []) || []).filter(r => im.CALLER_ROLES.includes(r)),
    };
};
const TYPE_COLS = ['name', 'invite', 'invite_user_ids', 'notice_days', 'must_attend', 'must_attend_no', 'read_by', 'belongs_to', 'agenda', 'usual_rule', 'caller_roles'];
const typeValues = (t) => TYPE_COLS.map(k => (['agenda', 'usual_rule'].includes(k) ? (t[k] ? JSON.stringify(t[k]) : null) : t[k]));
const nameTaken = (e) => { if (e.code === '23505') throw createError.conflict('There is already a type with that name.'); throw e; };

const createType = asyncHandler(async (req, res) => {
    requireManager(req.user); await im.assertReady(db);
    const t = cleanType(req.body);
    const base = (t.name.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OWN').slice(0, 3).padEnd(3, 'X');
    const taken = new Set([...(await query('SELECT code FROM meeting_types')).rows.map(r => r.code), 'AGM', 'EGM', 'BOARD']);
    let code = base; for (let i = 2; taken.has(code); i++) code = `${base}${i}`;
    const r = await query(`INSERT INTO meeting_types (${TYPE_COLS.join(', ')}, code, created_by, updated_by) VALUES (${TYPE_COLS.map((_, i) => `$${i + 1}`).join(',')}, $${TYPE_COLS.length + 1}, $${TYPE_COLS.length + 2}, $${TYPE_COLS.length + 2}) RETURNING *`,
        [...typeValues(t), code, req.user.id]).catch(nameTaken);
    await logAction(req.user.id, ACTIONS.MEETING_TYPE_SAVED, MODULES.GOVERNANCE, { ipAddress: req.ip, recordType: 'meeting_types', recordId: r.rows[0].id, newValues: t, description: `Added the type of meeting "${t.name}"` });
    sendCreated(res, r.rows[0], 'The type is ready to use.');
});

const updateType = asyncHandler(async (req, res) => {
    requireManager(req.user); await im.assertReady(db);
    const cur = await im.loadType(db, req.params.tid);
    const t = cleanType(req.body, cur);
    // meetings already made keep their link; whether they belong to a project cannot flip under them
    if (t.belongs_to !== cur.belongs_to && (await query('SELECT 1 FROM company_meetings WHERE meeting_type_id = $1 LIMIT 1', [cur.id])).rows.length) {
        throw createError.conflict('This type already has meetings, so it cannot change between "the people of one project" and other people. Add a new type instead.');
    }
    const active = req.body.is_active === undefined ? cur.is_active : !!req.body.is_active;
    const r = await query(`UPDATE meeting_types SET ${TYPE_COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, is_active = $${TYPE_COLS.length + 2}, updated_by = $${TYPE_COLS.length + 3}, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [cur.id, ...typeValues(t), active, req.user.id]).catch(nameTaken);
    await logAction(req.user.id, ACTIONS.MEETING_TYPE_SAVED, MODULES.GOVERNANCE, { ipAddress: req.ip, recordType: 'meeting_types', recordId: cur.id, oldValues: cur, newValues: { ...t, is_active: active }, description: `Changed the type of meeting "${t.name}"${active === cur.is_active ? '' : active ? ' (in use again)' : ' (no longer used)'}` });
    sendSuccess(res, r.rows[0], active === cur.is_active ? 'Saved. Meetings already planned keep their own agenda and people.' : active ? 'The type is in use again.' : 'The type is no longer offered. Its meetings stay.');
});

// ============================================================
// BEFORE SAVING: the next days, who is invited, the meeting before
// POST /preview { type_id | meeting_type, meeting_date, repeat, project_id … }
// ============================================================
const keyOf = async (b) => {
    if (b.meeting_type && b.meeting_type !== 'INTERNAL') return { meeting_type: b.meeting_type, type: null };
    const type = await im.loadType(db, b.meeting_type_id);
    return { meeting_type: 'INTERNAL', meeting_type_id: type.id, type, project_id: type.belongs_to === 'PROJECT' ? intOrNull(b.project_id) : null, investment_id: type.belongs_to === 'PROJECT' && !intOrNull(b.project_id) ? intOrNull(b.investment_id) : null };
};
const preview = asyncHandler(async (req, res) => {
    await im.assertReady(db);
    const k = await keyOf(req.body);
    if (!(k.type ? im.canRunType(req.user, k.type) : gov.canManage(req.user))) throw createError.forbidden('You cannot call this type of meeting.');
    const out = { people: k.type ? await im.invitedFor(db, k.type, k) : [], agenda: k.type ? k.type.agenda : null };
    if (isDate(req.body.meeting_date)) {
        const at = { ...k, meeting_date: req.body.meeting_date, start_time: isTime(req.body.start_time) ? req.body.start_time : '00:00' };
        const b = await im.neighbour(db, at, 'BEFORE'); const a = await im.neighbour(db, at, 'AFTER');
        out.before = b ? { id: b.id, title: b.title, date: b.meeting_date, minutes_state: b.minutes_state } : null;
        out.after = a ? { id: a.id, title: a.title, date: a.meeting_date, minutes_state: a.minutes_state } : null;
        const rule = req.body.repeat ? safeRule(req.body.repeat) : null;
        if (rule) {
            out.dates = Array.from({ length: 4 }, (_, i) => dates.dateAt(rule, req.body.meeting_date, i));
            out.words = dates.inWords(rule, req.body.meeting_date);
            const n = dates.nthOf(req.body.meeting_date);
            out.last_workday = dates.isLastWorkday(req.body.meeting_date);
            out.nth = n;
        }
        // who usually leads and writes: the last meeting of this kind
        if (b) {
            const last = (await query('SELECT chairperson_user_id, secretary_user_id, venue, mode, virtual_link, start_time FROM company_meetings WHERE id = $1', [b.id])).rows[0];
            out.like_last = { ...last, start_time: String(last.start_time).slice(0, 5) };
        }
    }
    sendSuccess(res, out);
});

// ============================================================
// INVITATIONS
// ============================================================
const invitationHtml = async (m, words, lead) => wrapEmail(`
    <p>${esc(lead)} <strong>${esc(m.title)}</strong>${m.belongs_name ? ` (${esc(m.belongs_name)})` : ''}, <strong>${esc(im.nice(m.meeting_date))}, ${esc(String(m.start_time).slice(0, 5))}</strong>${m.mode === 'VIRTUAL' ? ', online' : m.venue ? `, ${esc(m.venue)}` : ''}.</p>
    ${words ? `<p>${esc(words)}</p>` : ''}
    ${m.virtual_link ? `<p>Online link: <a href="${esc(m.virtual_link)}">${esc(m.virtual_link)}</a></p>` : ''}
    ${(m.agenda || []).length ? `<p><strong>Agenda</strong></p><ol>${m.agenda.map(a => `<li>${esc(a.title)}</li>`).join('')}</ol>` : ''}
    <p>Open the meeting in the system to see the papers and to say whether you are coming.</p>`, { preheader: `${m.title}, ${im.nice(m.meeting_date)}` });

const tellInvited = async (m, type, titleOf, bodyOf, { lead, words = null } = {}) => {
    const rec = (await query(`SELECT DISTINCT u.id, u.email, u.first_name FROM meeting_attendance a JOIN users u ON u.id = a.user_id WHERE a.meeting_id = $1 AND u.is_active = TRUE`, [m.id])).rows;
    if (!rec.length) return 0;
    const html = await invitationHtml(m, words, lead);
    await notifyMany(rec, type, () => ({ title: titleOf, body: bodyOf, link: `/meetings/${m.id}`, module: 'GOVERNANCE', recordType: 'company_meetings', recordId: m.id, email: { subject: titleOf, html } }));
    return rec.length;
};
const whenWords = (m) => `${im.nice(m.meeting_date)} at ${String(m.start_time).slice(0, 5)}${m.mode === 'VIRTUAL' ? ', online' : m.venue ? `, ${m.venue}` : ''}`;

// Marks the invitation as sent first (so it can never go twice), then tells people.
const sendInvitation = async (meetingId, user) => {
    const m = await withTransaction(async (client) => {
        const cur = await im.loadInternal(client, meetingId, { lock: true });
        if (cur.status !== 'DRAFT' || cur.invited_at || cur.meeting_date < gov.todayStr()) return null;
        await client.query('UPDATE company_meetings SET invited_at = NOW(), updated_at = NOW() WHERE id = $1', [cur.id]);
        await im.syncAgenda(client, user, cur, { create: true });
        return cur;
    });
    if (!m) return null;
    tellInvited(m, 'MEETING_INVITATION', `${m.title}, ${im.nice(m.meeting_date)}`, `You are invited: ${whenWords(m)}. Say whether you are coming.`, { lead: 'You are invited to the' })
        .catch(err => logger.warn(`Invitation of meeting ${meetingId} not sent: ${err.message}`));
    return m;
};
const inviteNow = asyncHandler(async (req, res) => {
    const m = await im.loadInternal(db, req.params.id);
    im.assertRun(req.user, m);
    if (m.invited_at) throw createError.conflict('The invitation has already been sent.');
    const sent = await sendInvitation(m.id, req.user);
    if (!sent) throw createError.conflict('An invitation can only be sent for a meeting that is still to come.');
    await audit(req, ACTIONS.MEETING_UPDATED, m, `Sent the invitation to ${m.title} (${m.reference_code})`);
    sendSuccess(res, await im.buildView(db, req.user, await im.loadInternal(db, m.id)), 'The invitation is on its way to everyone invited.');
});

// ============================================================
// PLAN — POST /plan   one meeting or a regular one
// ============================================================
const plan = asyncHandler(async (req, res) => {
    await im.assertReady(db);
    const b = req.body;
    const board = b.meeting_type === 'BOARD';
    const type = board ? null : await im.loadType(db, b.meeting_type_id);
    if (!(board ? gov.canManage(req.user) : im.canRunType(req.user, type))) throw createError.forbidden(type && type.code === 'FIN' ? 'You cannot call this type of meeting.' : 'Only the Admin, the Secretary, the Assistant Secretary, a Director, or a role named on the type can call this meeting.');
    if (type && !type.is_active) throw createError.conflict('This type of meeting is no longer used.');
    const f = cleanFields(b);
    if (type) Object.assign(f, await cleanBelongs(type, b));
    const rule = b.repeat ? safeRule(b.repeat) : null;
    if (rule) {
        if (rule.pattern === 'LAST_WORKDAY' && !dates.isLastWorkday(f.meeting_date)) throw createError.badRequest('The first day must itself be the last working day of its month.');
        if (b.repeat.ends_on && (!isDate(b.repeat.ends_on) || b.repeat.ends_on < f.meeting_date)) throw createError.badRequest('The last day must be after the first meeting.');
        if (f.meeting_date < gov.addDays(gov.todayStr(), -366)) throw createError.badRequest('A regular meeting can start at most a year back. Record older meetings one by one.');
    }
    if (board && !rule) throw createError.badRequest('A single board meeting is convened with its own form.');
    const documentId = intOrNull(b.document_id);
    const made = await withTransaction(async (client) => {
        if (!rule) {
            const m = await im.insertMeeting(client, req.user, type, f, { ip: req.ip, linkEventId: intOrNull(b.event_id) });
            if (documentId) await attachToMeeting(client, req, documentId, m.id);
            return [m];
        }
        const { meeting_date: anchor, title, ...template } = f;
        const s = (await client.query(`
            INSERT INTO meeting_series (meeting_type, meeting_type_id, title, unit, every, pattern, anchor_date, ends_on, template, created_by)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) RETURNING *`,
        [board ? 'BOARD' : 'INTERNAL', type ? type.id : null, title || null, rule.unit, rule.every, rule.pattern, anchor, b.repeat.ends_on || null, JSON.stringify(template), req.user.id])).rows[0];
        return im.extendSeries(client, req.user, s, { ip: req.ip });
    });
    const first = made[0];
    if (board) for (const m of made) await calendar.syncMeetingEventSafe(m.id, req.user.id);
    // invitations whose time has already come go out now, unless told to wait
    if (!board && b.tell !== false) for (const m of made) if (m.meeting_date >= gov.todayStr() && gov.addDays(m.meeting_date, -type.notice_days) <= gov.todayStr()) await sendInvitation(m.id, req.user);
    const placed = board ? null : { before: await im.neighbour(db, first, 'BEFORE'), after: await im.neighbour(db, first, 'AFTER') };
    const past = gov.dateStr(first.meeting_date) < gov.todayStr();
    sendCreated(res, {
        id: first.id, made: made.length, dates: made.map(m => gov.dateStr(m.meeting_date)),
        placed: placed && { before: placed.before && { id: placed.before.id, date: placed.before.meeting_date }, after: placed.after && { id: placed.after.id, date: placed.after.meeting_date } },
    }, rule ? `${made.length} meetings are in the calendar, ${dates.inWords(rule, f.meeting_date)}. More are added as time goes on.`
        : past ? 'The meeting is recorded. Now write its minutes.' : 'The meeting is planned and in the calendar.');
});

// ============================================================
// CHANGE, MOVE, CANCEL
// ============================================================
const update = async (req, res) => {
    const f = cleanFields(req.body, { partial: true });
    let id;
    await withTransaction(async (client) => {
        const m = await im.loadInternal(client, req.params.id, { lock: true });
        id = m.id;
        const state = (await client.query(`SELECT ${im.MINUTES_STATE} AS s FROM company_meetings m WHERE id = $1`, [m.id])).rows[0].s;
        const run = im.canRunType(req.user, m);
        const onlyAgenda = Object.keys(f).every(k => ['agenda', 'agenda_note'].includes(k));
        if (!run && !(onlyAgenda && m.secretary_user_id === req.user.id)) im.assertRun(req.user, m);
        if (m.status === 'CANCELLED') throw createError.conflict('This meeting was cancelled.');
        if (['SIGNING', 'SIGNED'].includes(state)) throw createError.conflict(state === 'SIGNED' ? 'The minutes of this meeting are signed, so it no longer changes.' : 'The minutes are being signed. Take them back first to change something.');
        if ((f.meeting_date && f.meeting_date !== m.meeting_date) || (f.start_time && f.start_time.slice(0, 5) !== String(m.start_time).slice(0, 5))) {
            if (m.status === 'DRAFT' && m.meeting_date >= gov.todayStr()) throw createError.badRequest('Use "Move or cancel" to change the day or the time, so everyone invited is told.');
            if (f.meeting_date && f.meeting_date > gov.todayStr()) throw createError.badRequest('This meeting has been held; its day cannot be in the future.');
        }
        delete f.invite_user_ids;
        const names = new Map((await im.peopleById(client, [f.chairperson_user_id, f.secretary_user_id])).map(p => [p.user_id, p]));
        for (const k of ['chairperson', 'secretary']) {
            const uid = f[`${k}_user_id`];
            if (uid === undefined) continue;
            if (uid && !names.has(uid)) throw createError.badRequest('That person is not an active user.');
            f[`${k}_name`] = uid ? names.get(uid).name : null;
        }
        if (f.title === null) delete f.title;
        const keys = Object.keys(f);
        if (!keys.length) throw createError.badRequest('Nothing to change.');
        await client.query(`UPDATE company_meetings SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`, [m.id, ...keys.map(k => (k === 'agenda' ? JSON.stringify(f[k]) : f[k]))]);
        await im.addPeople(client, m, [...names.values()]);
        await im.syncAgenda(client, req.user, await im.loadInternal(client, m.id), { create: f.agenda !== undefined });
        await calendar.syncMeetingEvent(client, m.id, req.user.id);
        await audit(req, ACTIONS.MEETING_UPDATED, m, `Changed ${m.title} (${m.reference_code}): ${keys.filter(k => !/_name$/.test(k)).join(', ').replace(/_/g, ' ')}`, f, client);
    });
    sendSuccess(res, await im.buildView(db, req.user, await im.loadInternal(db, id)), 'Saved. The meeting and its agenda in Documents say the same.');
};

// Of a series: this one alone, or this one and all that follow
const loadForSeries = async (client, id) => {
    const m = (await client.query(`
        SELECT m.*, rr.reference_code, t.caller_roles, t.name AS type_name FROM company_meetings m JOIN references_registry rr ON rr.id = m.reference_id
        LEFT JOIN meeting_types t ON t.id = m.meeting_type_id WHERE m.id = $1 FOR UPDATE OF m`, [Number(id)])).rows[0];
    if (!m) throw createError.notFound('Meeting not found.');
    return { ...m, meeting_date: gov.dateStr(m.meeting_date) };
};
const notYetHeld = (m) => m.status === 'DRAFT' && m.meeting_date >= gov.todayStr();

const move = asyncHandler(async (req, res) => {
    await im.assertReady(db);
    const f = cleanFields(req.body, { partial: true });
    if (!f.meeting_date && !f.start_time) throw createError.badRequest('Choose the new day or time.');
    const follow = req.body.scope === 'FOLLOWING';
    const moved = await withTransaction(async (client) => {
        const m = await loadForSeries(client, req.params.id);
        if (m.meeting_type === 'INTERNAL') im.assertRun(req.user, m); else requireManager(req.user);
        if (m.meeting_type !== 'INTERNAL' && !(m.meeting_type === 'BOARD' && m.series_id)) throw createError.badRequest('An AGM, EGM or single board meeting is changed with "Edit".');
        if (!notYetHeld(m)) throw createError.conflict(m.meeting_type === 'INTERNAL' ? 'Only a meeting still to come can be moved.' : 'The notice of this meeting has gone out. Change it with "Edit", so a new notice is sent.');
        const day = f.meeting_date || m.meeting_date;
        if (day < gov.todayStr()) throw createError.badRequest('The new day is in the past. Record a past meeting with "New meeting".');
        const list = [m];
        const newDay = { [m.id]: day };
        if (follow) {
            if (!m.series_id) throw createError.badRequest('This meeting is not a regular one.');
            const s = (await client.query('SELECT * FROM meeting_series WHERE id = $1 FOR UPDATE', [m.series_id])).rows[0];
            // a "second Saturday" moved to a Tuesday means every "second Tuesday" from now on
            const pattern = s.pattern === 'LAST_WORKDAY' && !dates.isLastWorkday(day) ? 'SAME' : s.pattern;
            const rule = { unit: s.unit, every: s.every, pattern };
            const rest = (await client.query(`SELECT * FROM company_meetings WHERE series_id = $1 AND series_index > $2 AND status = 'DRAFT' ORDER BY series_index FOR UPDATE`, [s.id, m.series_index])).rows;
            for (const x of rest) { list.push({ ...x, meeting_date: gov.dateStr(x.meeting_date) }); newDay[x.id] = dates.dateAt(rule, day, x.series_index - m.series_index); }
            const t = { ...(s.template || {}) };
            for (const k of ['start_time', 'end_time', 'venue', 'mode', 'virtual_link']) if (f[k] !== undefined) t[k] = f[k];
            await client.query('UPDATE meeting_series SET anchor_date = $2, anchor_index = $3, pattern = $4, template = $5::jsonb WHERE id = $1', [s.id, day, m.series_index, pattern, JSON.stringify(t)]);
        }
        for (const x of list) {
            const set = { meeting_date: newDay[x.id] };
            for (const k of ['start_time', 'end_time', 'venue', 'mode', 'virtual_link']) if (f[k] !== undefined) set[k] = f[k];
            const start = String(set.start_time || x.start_time).slice(0, 5); const end = set.end_time === undefined ? x.end_time : set.end_time;
            if (end && String(end).slice(0, 5) <= start) set.end_time = null;
            const keys = Object.keys(set);
            await client.query(`UPDATE company_meetings SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`, [x.id, ...keys.map(k => set[k])]);
            // an answer was for the old day
            await client.query('UPDATE meeting_attendance SET answer = NULL, answered_at = NULL WHERE meeting_id = $1', [x.id]);
            if (x.meeting_type === 'INTERNAL') await im.syncAgenda(client, req.user, await im.loadInternal(client, x.id));
            await calendar.syncMeetingEvent(client, x.id, req.user.id);
        }
        await audit(req, ACTIONS.MEETING_UPDATED, m, `Moved ${m.title} (${m.reference_code}) from ${m.meeting_date} to ${day}${follow ? ` and the ${list.length - 1} that follow` : ''}`, { ...f, scope: follow ? 'FOLLOWING' : 'ONE' }, client);
        return { list, was: m };
    });
    const told = moved.list.filter(x => x.meeting_type === 'INTERNAL' && x.invited_at);
    (async () => {
        for (const x of told) {
            const now = await im.loadInternal(db, x.id);
            await tellInvited(now, 'MEETING_CHANGED', `Moved: ${now.title}, now ${im.nice(now.meeting_date)}`, `It was ${im.nice(x.meeting_date)}. Now: ${whenWords(now)}. Say again whether you are coming.`, { lead: 'New day or time for the', words: `It was planned for ${im.nice(x.meeting_date)}.` });
        }
    })().catch(err => logger.warn(`Moved meeting: people not told: ${err.message}`));
    sendSuccess(res, { moved: moved.list.length }, `${moved.list.length === 1 ? 'Moved' : `${moved.list.length} meetings moved`}. ${told.length ? 'Everyone invited is told and asked again.' : 'The calendar follows.'}`);
});

const cancel = asyncHandler(async (req, res) => {
    await im.assertReady(db);
    const reason = text(req.body.reason, 500);
    if (!reason) throw createError.badRequest('Give the reason.');
    const follow = req.body.scope === 'FOLLOWING';
    const list = await withTransaction(async (client) => {
        const m = await loadForSeries(client, req.params.id);
        if (m.meeting_type === 'INTERNAL') im.assertRun(req.user, m); else requireManager(req.user);
        if (m.meeting_type !== 'INTERNAL' && !(m.meeting_type === 'BOARD' && m.series_id)) throw createError.badRequest('An AGM, EGM or single board meeting is cancelled on its own page.');
        if (m.status !== 'DRAFT') throw createError.conflict('Only a meeting that has not been held can be cancelled.');
        if (m.meeting_type === 'INTERNAL' && (await client.query(`SELECT ${im.MINUTES_STATE} AS s FROM company_meetings m WHERE id = $1`, [m.id])).rows[0].s !== 'NONE') throw createError.conflict('This meeting already has minutes, so it cannot be cancelled.');
        const out = [m];
        if (follow) {
            if (!m.series_id) throw createError.badRequest('This meeting is not a regular one.');
            out.push(...(await client.query(`SELECT * FROM company_meetings WHERE series_id = $1 AND series_index > $2 AND status = 'DRAFT' FOR UPDATE`, [m.series_id, m.series_index])).rows);
            await client.query(`UPDATE meeting_series SET status = 'ENDED', ended_reason = $2 WHERE id = $1`, [m.series_id, reason]);
        }
        for (const x of out) {
            await client.query(`UPDATE company_meetings SET status = 'CANCELLED', cancelled_reason = $2, updated_at = NOW() WHERE id = $1`, [x.id, reason]);
            await calendar.syncMeetingEvent(client, x.id, req.user.id);
        }
        await audit(req, ACTIONS.MEETING_CANCELLED, m, `Cancelled ${m.title} (${m.reference_code}) of ${m.meeting_date}${follow ? ` and the ${out.length - 1} that follow` : ''}: ${reason}`, { reason, scope: follow ? 'FOLLOWING' : 'ONE' }, client);
        return out;
    });
    (async () => {
        for (const x of list.filter(y => y.invited_at)) {
            const m = await im.loadInternal(db, x.id);
            await tellInvited(m, 'MEETING_CANCELLED', `Cancelled: ${m.title}, ${im.nice(m.meeting_date)}`, `The meeting of ${im.nice(m.meeting_date)} will not be held. Reason: ${reason}`, { lead: 'This meeting is cancelled: the', words: `Reason: ${reason}` });
        }
    })().catch(err => logger.warn(`Cancelled meeting: people not told: ${err.message}`));
    sendSuccess(res, { cancelled: list.length }, list.length === 1 ? 'The meeting is cancelled.' : `${list.length} meetings are cancelled and no more are made.`);
});

// ============================================================
// PEOPLE: invite one more, take one off, "coming / not coming"
// ============================================================
const addPerson = asyncHandler(async (req, res) => {
    const id = await withTransaction(async (client) => {
        const m = await im.loadInternal(client, req.params.id, { lock: true });
        if (!im.canWriteMinutes(req.user, m)) im.assertRun(req.user, m);
        await assertMinutesOpen(client, m);
        const uid = intOrNull(req.body.user_id);
        if (uid) {
            const p = (await im.peopleById(client, [uid]))[0];
            if (!p) throw createError.badRequest('That person is not an active user.');
            await im.addPeople(client, m, [p]);
        } else {
            const name = text(req.body.name, 200);
            if (!name) throw createError.badRequest('Choose a person or type the guest\'s name.');
            await client.query(`INSERT INTO meeting_attendance (meeting_id, name, capacity, designation, sort_order) VALUES ($1,$2,'IN_ATTENDANCE',$3,900)`, [m.id, name, text(req.body.designation, 120) || 'Guest']);
        }
        await im.syncAgenda(client, req.user, m);
        await audit(req, ACTIONS.MEETING_UPDATED, m, `Added a person to ${m.title} (${m.reference_code})`, { user_id: uid, name: text(req.body.name, 200) }, client);
        return m.id;
    });
    sendSuccess(res, await im.buildView(db, req.user, await im.loadInternal(db, id)), 'Added.');
});
const removePerson = asyncHandler(async (req, res) => {
    const id = await withTransaction(async (client) => {
        const m = await im.loadInternal(client, req.params.id, { lock: true });
        if (!im.canWriteMinutes(req.user, m)) im.assertRun(req.user, m);
        await assertMinutesOpen(client, m);
        const a = (await client.query('SELECT * FROM meeting_attendance WHERE id = $1 AND meeting_id = $2', [Number(req.params.pid) || 0, m.id])).rows[0];
        if (!a) throw createError.notFound('That person is not on the list.');
        if (a.user_id && [m.chairperson_user_id, m.secretary_user_id].includes(a.user_id)) throw createError.conflict('This person leads the meeting or writes the minutes. Choose somebody else for that first.');
        await client.query('DELETE FROM meeting_attendance WHERE id = $1', [a.id]);
        await im.syncAgenda(client, req.user, m);
        await audit(req, ACTIONS.MEETING_UPDATED, m, `Took ${a.name} off ${m.title} (${m.reference_code})`, { name: a.name }, client);
        return m.id;
    });
    sendSuccess(res, await im.buildView(db, req.user, await im.loadInternal(db, id)), 'Taken off the list.');
});
const answer = asyncHandler(async (req, res) => {
    const a = req.body.answer;
    if (!['COMING', 'NOT_COMING'].includes(a)) throw createError.badRequest('Answer "Coming" or "Not coming".');
    const m = await im.loadInternal(db, req.params.id);
    if (m.status !== 'DRAFT' || m.meeting_date < gov.todayStr()) throw createError.conflict('This meeting is over; the attendance in the minutes counts.');
    const r = await query('UPDATE meeting_attendance SET answer = $3, answered_at = NOW() WHERE meeting_id = $1 AND user_id = $2 RETURNING id', [m.id, req.user.id, a]);
    if (!r.rows.length) throw createError.forbidden('You are not invited to this meeting.');
    sendSuccess(res, await im.buildView(db, req.user, m), a === 'COMING' ? 'Noted: you are coming.' : 'Noted: you are not coming.');
});

// ============================================================
// MINUTES — PUT /:id/record   { …, send }
// ============================================================
const assertMinutesOpen = async (client, m) => {
    if (m.status === 'CANCELLED') throw createError.conflict('This meeting was cancelled.');
    const s = (await client.query(`SELECT ${im.MINUTES_STATE} AS s FROM company_meetings m WHERE id = $1`, [m.id])).rows[0].s;
    if (s === 'SIGNED') throw createError.conflict('These minutes are signed. Signed minutes never change; record a correction in the next meeting.');
    if (s === 'SIGNING') throw createError.conflict('These minutes are being signed. Take them back first to change something.');
};
const STATUSES = ['PENDING', 'PRESENT', 'PRESENT_VIRTUAL', 'APOLOGY', 'ABSENT'];

const saveRecord = asyncHandler(async (req, res) => {
    const b = req.body;
    const send = b.send === true;
    const out = await withTransaction(async (client) => {
        let m = await im.loadInternal(client, req.params.id, { lock: true });
        if (!im.canWriteMinutes(req.user, m)) throw createError.forbidden('Only the person writing the minutes and the people who run this type of meeting can write them.');
        await assertMinutesOpen(client, m);
        if (m.meeting_date > gov.todayStr()) throw createError.conflict('The minutes can be written from the day of the meeting.');

        // who led and who wrote (they sign)
        const who = {};
        for (const k of ['chairperson_user_id', 'secretary_user_id']) if (b[k] !== undefined) who[k] = intOrNull(b[k]);
        const people = await im.peopleById(client, Object.values(who));
        for (const [k, id] of Object.entries(who)) {
            const p = people.find(x => x.user_id === id);
            if (id && !p) throw createError.badRequest('That person is not an active user.');
            await client.query(`UPDATE company_meetings SET ${k} = $2, ${k.replace('_user_id', '_name')} = $3 WHERE id = $1`, [m.id, id, p ? p.name : null]);
        }
        await im.addPeople(client, m, people);

        // who was there: this is final, whatever was answered before
        for (const a of Array.isArray(b.attendance) ? b.attendance : []) {
            if (!STATUSES.includes(a.status)) throw createError.badRequest('Attendance is: in person, online, apology or absent.');
            await client.query(`UPDATE meeting_attendance SET status = $3, marked_at = NOW(), marked_by = $4 WHERE id = $1 AND meeting_id = $2`, [Number(a.id) || 0, m.id, a.status, req.user.id]);
        }
        // the points
        const items = (Array.isArray(b.items) ? b.items : (m.minutes && m.minutes.items) || (m.agenda || []).map(x => ({ title: x.title })))
            .filter(x => text(x.title) || text(x.discussion)).slice(0, 60).map((x, i) => ({ no: i + 1, title: text(x.title, 300) || `Point ${i + 1}`, discussion: text(x.discussion, 20000) }));
        const cur = m.minutes || {};
        const minutes = { items, aob: b.aob === undefined ? cur.aob || null : text(b.aob, 10000), closing_time: b.closing_time === undefined ? cur.closing_time || null : (isTime(b.closing_time) ? b.closing_time.slice(0, 5) : null) };
        // decisions: written again as listed
        if (Array.isArray(b.decisions)) {
            await client.query('DELETE FROM meeting_decisions WHERE meeting_id = $1', [m.id]);
            let no = 0;
            for (const d of b.decisions.slice(0, 60)) { const t = text(d.decision, 3000); if (!t) continue; no += 1; await client.query('INSERT INTO meeting_decisions (meeting_id, no, decision, how, created_by) VALUES ($1,$2,$3,$4,$5)', [m.id, no, t, text(d.how, 200), req.user.id]); }
        }
        // action points keep their identity (one may already be done)
        if (Array.isArray(b.actions)) {
            const existing = (await client.query('SELECT * FROM meeting_actions WHERE meeting_id = $1', [m.id])).rows;
            const keep = new Set();
            let no = 0;
            for (const a of b.actions.slice(0, 60)) {
                const t = text(a.action, 3000); if (!t) continue;
                no += 1;
                const uid = intOrNull(a.user_id);
                const p = uid ? (await im.peopleById(client, [uid]))[0] : null;
                const ex = existing.find(x => x.id === Number(a.id));
                const name = p ? p.name : uid && ex && ex.user_id === uid ? ex.person_name : text(a.person_name, 200);
                if (!name) throw createError.badRequest(`Choose who does action point ${no}.`);
                if (a.due_date && !isDate(a.due_date)) throw createError.badRequest(`The day of action point ${no} is not a day.`);
                if (ex) {
                    keep.add(ex.id);
                    const dueMoved = gov.dateStr(ex.due_date) !== (a.due_date || null);
                    await client.query(`UPDATE meeting_actions SET no = $2, action = $3, user_id = $4, person_name = $5, due_date = $6${dueMoved ? ', reminded_at = NULL, late_told_at = NULL' : ''} WHERE id = $1`, [ex.id, no, t, uid, name, a.due_date || null]);
                } else {
                    keep.add((await client.query('INSERT INTO meeting_actions (meeting_id, no, action, user_id, person_name, due_date, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [m.id, no, t, uid, name, a.due_date || null, req.user.id])).rows[0].id);
                }
            }
            for (const x of existing) if (!keep.has(x.id)) {
                if (x.status !== 'OPEN') throw createError.conflict(`"${x.action.slice(0, 60)}" is already ${x.status === 'DONE' ? 'done' : 'dropped'}, so it stays in the minutes.`);
                await client.query('DELETE FROM meeting_actions WHERE id = $1', [x.id]);
            }
        }
        await client.query(`
            UPDATE company_meetings SET minutes = $2::jsonb, status = 'CLOSED', opened_at = COALESCE(opened_at, NOW()), closed_at = COALESCE(closed_at, NOW()), closed_by = COALESCE(closed_by, $3), updated_at = NOW()
            WHERE id = $1`, [m.id, JSON.stringify(minutes), req.user.id]);
        if (send) await client.query(`UPDATE meeting_attendance SET status = 'ABSENT', marked_at = NOW(), marked_by = $2 WHERE meeting_id = $1 AND status = 'PENDING' AND capacity <> 'IN_ATTENDANCE'`, [m.id, req.user.id]);
        await calendar.syncMeetingEvent(client, m.id, req.user.id);
        m = await im.loadInternal(client, m.id);
        const doc = send ? await im.sendMinutesForSigning(client, req.user, m) : null;
        await audit(req, ACTIONS.MEETING_MINUTES_SAVED, m, `${send ? 'Sent for signing' : 'Saved'} the minutes of ${m.title} (${m.reference_code})`, { document_id: doc ? doc.id : null }, client);
        return { m, doc };
    });
    if (out.doc) {
        const title = `Minutes, ${out.m.title}, ${im.nice(out.m.meeting_date)}`;
        notifyPendingSignatories('DOCUMENT', out.doc.id, 'DOCUMENT_SIGNATURE_REQUESTED', {
            title: `Signature needed: ${title}`, link: `/meetings/${out.m.id}`, recordType: 'documents', emailSubject: `Your signature is needed: ${title}`,
            buildEmailHtml: (r) => `<p>Dear ${esc(r.first_name)},</p><p>The <strong>${esc(title)}</strong> are ready. Please sign in, read them and sign.</p>`,
        }).catch(err => logger.warn(`Minutes ${out.doc.id}: signatories not told: ${err.message}`));
        tellActions(out.m).catch(err => logger.warn(`Action points of meeting ${out.m.id}: people not told: ${err.message}`));
    }
    sendSuccess(res, await im.buildView(db, req.user, await im.loadInternal(db, out.m.id)), out.doc ? 'Sent for signing. The chairperson and the secretary of the meeting sign; then nothing changes any more.' : 'Kept. You can go on writing later.');
});

// Each person is told once which action points are theirs
const tellActions = async (m) => {
    const rows = (await query(`UPDATE meeting_actions SET told_at = NOW() WHERE meeting_id = $1 AND told_at IS NULL AND status = 'OPEN' AND user_id IS NOT NULL RETURNING *`, [m.id])).rows;
    const by = new Map();
    for (const a of rows) by.set(a.user_id, [...(by.get(a.user_id) || []), a]);
    for (const [userId, list] of by) {
        const lines = list.map(a => `${a.action}${a.due_date ? ` (by ${im.nice(a.due_date)})` : ''}`);
        await notify({
            userId, type: 'MEETING_ACTION_GIVEN', title: list.length === 1 ? `Yours to do: ${list[0].action.slice(0, 120)}` : `${list.length} action points are yours`,
            body: `From ${m.title}, ${im.nice(m.meeting_date)}: ${lines.join('; ')}`, link: `/meetings/${m.id}`, module: 'GOVERNANCE', recordType: 'company_meetings', recordId: m.id,
            email: { subject: `Action points from ${m.title}, ${im.nice(m.meeting_date)}`, html: await wrapEmail(`<p>In ${esc(m.title)} of ${esc(im.nice(m.meeting_date))} these were given to you:</p><ul>${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul><p>Mark them as done in the system under To do.</p>`) },
        });
    }
};

const takeBack = asyncHandler(async (req, res) => {
    const reason = text(req.body.reason, 500);
    if (!reason) throw createError.badRequest('Say why the minutes are taken back.');
    const id = await withTransaction(async (client) => {
        const m = await im.loadInternal(client, req.params.id, { lock: true });
        if (!im.canWriteMinutes(req.user, m)) throw createError.forbidden('Only the person writing the minutes and the people who run this type of meeting can take them back.');
        const doc = await im.liveDocument(client, m.id, 'MEETING_MINUTES');
        if (!doc || doc.status !== 'DRAFT') throw createError.conflict(doc ? 'These minutes are signed. Signed minutes never change.' : 'There are no minutes out for signing.');
        await client.query(`UPDATE documents SET status = 'SUPERSEDED' WHERE id = $1`, [doc.id]);
        await audit(req, ACTIONS.MEETING_MINUTES_SAVED, m, `Took back the minutes of ${m.title} (${m.reference_code}) before both had signed: ${reason}`, { document_id: doc.id, reason }, client);
        return m.id;
    });
    sendSuccess(res, await im.buildView(db, req.user, await im.loadInternal(db, id)), 'Taken back. Correct them and send them again; both sign the new version.');
});

// The papers as they would print, nothing saved
const paper = asyncHandler(async (req, res) => {
    const m = await im.loadInternal(db, req.params.id);
    await im.assertRead(db, req.user, m);
    sendSuccess(res, { template_data: await im.snapshot(db, req.user, m, req.params.kind === 'minutes' ? 'MINUTES' : 'AGENDA') });
});

// ============================================================
// ACTION POINTS — GET /actions, PATCH /actions/:aid
// ============================================================
const listActions = asyncHandler(async (req, res) => {
    await im.assertReady(db);
    const params = [];
    const where = [`m.status <> 'CANCELLED'`, `(${im.readableSql(req.user, params)}${gov.canManage(req.user) ? '' : ` OR a.user_id = $1`})`];
    if (req.query.status === 'open') where.push(`a.status = 'OPEN'`);
    if (req.query.mine === '1') { params.push(req.user.id); where.push(`a.user_id = $${params.length}`); }
    const r = await query(`
        SELECT a.*, m.title AS meeting_title, m.meeting_date, t.caller_roles, m.secretary_user_id, COALESCE(p.name, i.name) AS belongs_name, u.first_name || ' ' || u.last_name AS done_by_name
        FROM meeting_actions a JOIN company_meetings m ON m.id = a.meeting_id JOIN meeting_types t ON t.id = m.meeting_type_id
        LEFT JOIN projects p ON p.id = m.project_id LEFT JOIN investments i ON i.id = m.investment_id LEFT JOIN users u ON u.id = a.done_by
        WHERE ${where.join(' AND ')}
        ORDER BY (a.status <> 'OPEN'), CASE WHEN a.status = 'OPEN' THEN a.due_date END NULLS LAST, a.done_at DESC NULLS LAST, a.id LIMIT 500`, params);
    sendSuccess(res, r.rows.map(a => { const { caller_roles, secretary_user_id, ...x } = im.normAction(a); return { ...x, can_change: a.user_id === req.user.id || im.canWriteMinutes(req.user, { caller_roles, secretary_user_id }) }; }));
});
const setAction = asyncHandler(async (req, res) => {
    const status = req.body.status;
    if (!['OPEN', 'DONE', 'DROPPED'].includes(status)) throw createError.badRequest('An action point is open, done or dropped.');
    const note = text(req.body.note, 1000);
    const day = req.body.done_on && isDate(req.body.done_on) ? req.body.done_on : gov.todayStr();
    if (day > gov.todayStr()) throw createError.badRequest('The day it was done cannot be in the future.');
    const a = await withTransaction(async (client) => {
        const cur = (await client.query('SELECT * FROM meeting_actions WHERE id = $1 FOR UPDATE', [Number(req.params.aid) || 0])).rows[0];
        if (!cur) throw createError.notFound('Action point not found.');
        const m = await im.loadInternal(client, cur.meeting_id);
        const run = im.canWriteMinutes(req.user, m);
        if (!run && cur.user_id !== req.user.id) throw createError.forbidden('Only the person it was given to, or those who run the meeting, can change it.');
        if (status === 'DROPPED' && !run) throw createError.forbidden('Only those who run the meeting can drop an action point.');
        if (status === 'DROPPED' && !note) throw createError.badRequest('Say why it is dropped.');
        await client.query(`UPDATE meeting_actions SET status = $2, done_on = $3, done_note = $4, done_by = $5, done_at = ${status === 'OPEN' ? 'NULL' : 'NOW()'} WHERE id = $1`,
            [cur.id, status, status === 'OPEN' ? null : day, status === 'OPEN' ? null : note, status === 'OPEN' ? null : req.user.id]);
        await audit(req, ACTIONS.MEETING_ACTION_CHANGED, m, `Action point "${cur.action.slice(0, 100)}" of ${m.title} (${m.reference_code}): ${status.toLowerCase()}${note ? `, ${note}` : ''}`, { action_id: cur.id, status, note }, client);
        return cur;
    });
    sendSuccess(res, { id: a.id, status }, status === 'DONE' ? 'Marked as done.' : status === 'OPEN' ? 'Open again.' : 'Dropped.');
});

// ============================================================
// PAPERS of any meeting (also AGM, EGM and board)
// ============================================================
const loadAnyMeeting = async (req) => {
    const r = await query('SELECT id, meeting_type FROM company_meetings WHERE id = $1', [Number(req.params.id) || 0]);
    if (!r.rows.length) throw createError.notFound('Meeting not found.');
    if (r.rows[0].meeting_type === 'INTERNAL') { const m = await im.loadInternal(db, r.rows[0].id); await im.assertRead(db, req.user, m); return { m, write: im.canWriteMinutes(req.user, m) }; }
    const mc = require('./meetingsController');
    const m = await mc.loadMeeting(db, r.rows[0].id);
    await mc.assertCanView(db, req.user, m);
    return { m, write: gov.canManage(req.user) };
};
const addPaper = asyncHandler(async (req, res) => {
    await im.assertReady(db);
    const { m, write } = await loadAnyMeeting(req);
    if (!write) throw createError.forbidden('Only the people who run this meeting can add papers.');
    if (!req.file) throw createError.badRequest('Choose a file.');
    const title = text(req.body.title, 255) || req.file.originalname;
    const key = generateKey('documents', req.file.originalname);
    await uploadBuffer(req.file.buffer, key, req.file.mimetype);
    await withTransaction(async (client) => {
        const cat = await im.categoryFor(client, m, m.type_name, req.user.id);
        const { referenceId, referenceCode } = await generateReference(client, 'DOC', 'PAPER', 'DOCUMENT', req.user.id);
        const d = (await client.query(`
            INSERT INTO documents (reference_id, category_id, title, document_type, source, file_path, file_name, file_size_bytes, mime_type, version, related_record_type, related_record_id, status, created_by)
            VALUES ($1,$2,$3,'OTHER','UPLOADED',$4,$5,$6,$7,1,'company_meetings',$8,'DRAFT',$9) RETURNING id`,
        [referenceId, cat, title, key, req.file.originalname, req.file.size, req.file.mimetype, m.id, req.user.id])).rows[0];
        await linkReferenceToRecord(client, referenceId, d.id);
        await logAction(req.user.id, ACTIONS.DOCUMENT_UPLOADED, MODULES.DOCUMENTS, { ipAddress: req.ip, recordType: 'documents', recordId: d.id, newValues: { referenceCode, title, meeting_id: m.id }, description: `Paper for ${m.title} (${m.reference_code}): ${referenceCode}, ${title}`, client });
    });
    sendCreated(res, await im.meetingDocuments(db, m.id), 'The paper is on the meeting and in Documents.');
});
const removePaper = asyncHandler(async (req, res) => {
    const { m, write } = await loadAnyMeeting(req);
    if (!write) throw createError.forbidden('Only the people who run this meeting can take papers off.');
    const r = await query(`UPDATE documents SET related_record_type = NULL, related_record_id = NULL, status = 'DELETED' WHERE id = $1 AND related_record_type = 'company_meetings' AND related_record_id = $2 AND source = 'UPLOADED' AND document_type = 'OTHER' AND status = 'DRAFT' RETURNING id, title`, [Number(req.params.docId) || 0, m.id]);
    if (!r.rows.length) throw createError.conflict('Only an uploaded paper that was not approved can be taken off.');
    await logAction(req.user.id, ACTIONS.DOCUMENT_UPDATED, MODULES.DOCUMENTS, { ipAddress: req.ip, recordType: 'documents', recordId: r.rows[0].id, newValues: { taken_off_meeting: m.id }, description: `Took the paper "${r.rows[0].title}" off ${m.title} (${m.reference_code})` });
    sendSuccess(res, await im.meetingDocuments(db, m.id), 'Taken off.');
});
// One document of a meeting, for everyone who may read the meeting
const openDocument = asyncHandler(async (req, res) => {
    const { m } = await loadAnyMeeting(req);
    const d = (await query(`SELECT d.*, rr.reference_code, rr.public_id FROM documents d JOIN references_registry rr ON rr.id = d.reference_id WHERE d.id = $1 AND d.related_record_type = 'company_meetings' AND d.related_record_id = $2 AND d.status NOT IN ('SUPERSEDED', 'DELETED')`, [Number(req.params.docId) || 0, m.id])).rows[0];
    if (!d) throw createError.notFound('Document not found.');
    if (d.source === 'UPLOADED') return sendFileDownload(res, toKey(d.file_path), d.file_name || `paper-${d.id}`);
    sendSuccess(res, { id: d.id, reference_code: d.reference_code, public_id: d.public_id, title: d.title, document_type: d.document_type, status: d.status, template_data: { ...d.template_data, signatures: await getSignatureStatus('DOCUMENT', d.id), stamps: await getAppliedStamps('DOCUMENT', d.id).catch(() => []) } });
});

// ============================================================
// EARLIER AGENDAS AND MINUTES (made before meetings had documents)
// ============================================================
const words = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !['meeting', 'minutes', 'agenda'].includes(w)));
const earlierDocuments = asyncHandler(async (req, res) => {
    requireManager(req.user); await im.assertReady(db);
    const docs = (await query(`
        SELECT d.id, d.title, d.document_type, d.status, d.source, d.created_at, d.template_data->>'meeting_title' AS meeting_title, d.template_data->>'meeting_date' AS meeting_date,
               d.template_data->>'meeting_time' AS meeting_time, d.template_data->>'venue' AS venue, rr.reference_code
        FROM documents d JOIN references_registry rr ON rr.id = d.reference_id
        WHERE d.document_type IN ('MEETING_AGENDA', 'MEETING_MINUTES') AND d.related_record_type IS NULL AND d.status NOT IN ('SUPERSEDED', 'DELETED') AND d.owner_user_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM meeting_document_choices c WHERE c.document_id = d.id)
        ORDER BY d.created_at DESC LIMIT 200`)).rows;
    const meetings = (await query(`
        SELECT m.id, m.title, m.meeting_type, m.meeting_date, m.start_time, t.name AS type_name FROM company_meetings m LEFT JOIN meeting_types t ON t.id = m.meeting_type_id
        WHERE m.status <> 'CANCELLED' ORDER BY m.meeting_date DESC LIMIT 1000`)).rows.map(m => ({ ...m, meeting_date: gov.dateStr(m.meeting_date) }));
    sendSuccess(res, {
        documents: docs.map(d => {
            const day = isDate(d.meeting_date) ? d.meeting_date : null;
            const w = words(`${d.meeting_title || ''} ${d.title}`);
            // the same day is needed; among several that day the closest title
            const same = day ? meetings.filter(m => m.meeting_date === day).map(m => ({ m, n: [...words(`${m.title} ${m.type_name || ''} ${m.meeting_type}`)].filter(x => w.has(x)).length })).sort((a, b) => b.n - a.n) : [];
            return { ...d, meeting_date: day, suggestion: same.length ? { id: same[0].m.id, title: same[0].m.title, meeting_date: same[0].m.meeting_date } : null };
        }),
        meetings: meetings.map(({ id, title, meeting_date }) => ({ id, title, meeting_date })),
    });
});

const attachToMeeting = async (client, req, documentId, meetingId) => {
    const d = (await client.query(`SELECT * FROM documents WHERE id = $1 AND document_type IN ('MEETING_AGENDA', 'MEETING_MINUTES') AND status NOT IN ('SUPERSEDED', 'DELETED') FOR UPDATE`, [documentId])).rows[0];
    if (!d) throw createError.notFound('That agenda or those minutes were not found.');
    if (d.related_record_type) throw createError.conflict('This document already belongs to something.');
    const m = (await client.query(`SELECT * FROM company_meetings WHERE id = $1 AND status <> 'CANCELLED' FOR UPDATE`, [meetingId])).rows[0];
    if (!m) throw createError.badRequest('Choose a meeting that was not cancelled.');
    const t = d.template_data || {};
    if (d.document_type === 'MEETING_MINUTES' && gov.dateStr(m.meeting_date) > gov.todayStr()) throw createError.badRequest('Minutes cannot belong to a meeting still to come.');
    await client.query(`UPDATE documents SET related_record_type = 'company_meetings', related_record_id = $2 WHERE id = $1`, [d.id, m.id]);
    if (m.meeting_type === 'INTERNAL') {
        // the meeting takes over what the paper says, where it has nothing of its own
        if (d.document_type === 'MEETING_MINUTES') {
            if (JSON.stringify(m.minutes) === '{}') {
                const items = (t.minute_items || []).filter(x => text(x.title) || text(x.content)).map((x, i) => ({ no: i + 1, title: text(x.title, 300) || `Point ${i + 1}`, discussion: text(x.content, 20000) }));
                await client.query('UPDATE company_meetings SET minutes = $2::jsonb WHERE id = $1', [m.id, JSON.stringify({ items, aob: text(t.closure_notes), closing_time: isTime(t.close_time) ? t.close_time.slice(0, 5) : null })]);
                const present = (t.present || []).map(p => intOrNull(p.user_id)).filter(Boolean);
                if (present.length) {
                    await im.addPeople(client, m, await im.peopleById(client, present));
                    await client.query(`UPDATE meeting_attendance SET status = 'PRESENT', marked_at = NOW(), marked_by = $3 WHERE meeting_id = $1 AND user_id = ANY($2::int[]) AND status = 'PENDING'`, [m.id, present, req.user.id]);
                }
            }
            await client.query(`UPDATE company_meetings SET status = 'CLOSED', opened_at = COALESCE(opened_at, NOW()), closed_at = COALESCE(closed_at, NOW()), closed_by = COALESCE(closed_by, $2), updated_at = NOW() WHERE id = $1`, [m.id, req.user.id]);
        }
        for (const [k, key] of [['chairperson', 'chairperson_user_id'], ['secretary', 'secretary_user_id']]) {
            const uid = intOrNull(t[key]);
            if (!m[key] && uid) { const p = (await im.peopleById(client, [uid]))[0]; if (p) await client.query(`UPDATE company_meetings SET ${key} = $2, ${k}_name = $3 WHERE id = $1`, [m.id, uid, p.name]); }
        }
        await calendar.syncMeetingEvent(client, m.id, req.user.id);
    }
    await logAction(req.user.id, ACTIONS.DOCUMENT_UPDATED, MODULES.DOCUMENTS, { ipAddress: req.ip, recordType: 'documents', recordId: d.id, newValues: { meeting_id: m.id }, description: `"${d.title}" belongs to ${m.title} of ${gov.dateStr(m.meeting_date)}`, client });
    return m;
};
const decideEarlier = asyncHandler(async (req, res) => {
    requireManager(req.user); await im.assertReady(db);
    const docId = Number(req.params.docId) || 0;
    if (req.body.leave === true) {
        const r = await query(`INSERT INTO meeting_document_choices (document_id, decided_by) SELECT id, $2 FROM documents WHERE id = $1 ON CONFLICT (document_id) DO NOTHING RETURNING document_id`, [docId, req.user.id]);
        if (!r.rows.length) throw createError.conflict('Already decided.');
        return sendSuccess(res, null, 'Left as it is. It stays in Documents.');
    }
    const id = intOrNull(req.body.meeting_id);
    if (!id) throw createError.badRequest('Choose the meeting.');
    const m = await withTransaction((client) => attachToMeeting(client, req, docId, id));
    sendSuccess(res, { meeting_id: m.id }, `It now belongs to ${m.title}, ${im.nice(m.meeting_date)}.`);
});

// ============================================================
// NIGHTLY (08:10, with the calendar): regular meetings are made ahead,
// invitations go out in time, action points are reminded 3 days before.
// ============================================================
const upkeep = async () => {
    if (!(await im.ready())) return { ready: false };
    const out = { made: 0, invited: 0, reminded: 0, late: 0 };
    const today = gov.todayStr();
    for (const s of (await query(`SELECT * FROM meeting_series WHERE status = 'ACTIVE' ORDER BY id`)).rows) {
        try {
            const u = (await query('SELECT id, first_name, last_name FROM users WHERE id = $1', [s.created_by])).rows[0];
            const made = await withTransaction(async (client) => {
                const live = (await client.query(`SELECT * FROM meeting_series WHERE id = $1 AND status = 'ACTIVE' FOR UPDATE`, [s.id])).rows[0];
                return live ? im.extendSeries(client, { ...u, roles: ['Admin'], permissions: [] }, live) : [];
            });
            out.made += made.length;
            if (s.meeting_type === 'BOARD') for (const m of made) await calendar.syncMeetingEventSafe(m.id, s.created_by);
        } catch (err) { logger.warn(`Regular meeting ${s.id}: the next ones were not made: ${err.message}`); }
    }
    const due = await query(`
        SELECT m.id, m.created_by FROM company_meetings m JOIN meeting_types t ON t.id = m.meeting_type_id
        WHERE m.status = 'DRAFT' AND m.invited_at IS NULL AND m.meeting_date >= $1::date AND m.meeting_date - t.notice_days <= $1::date ORDER BY m.meeting_date`, [today]);
    for (const m of due.rows) {
        try { if (await sendInvitation(m.id, { id: m.created_by })) out.invited += 1; } catch (err) { logger.warn(`Invitation of meeting ${m.id} not sent: ${err.message}`); }
    }
    const tell = async (sql, col, type, title, body) => {
        let n = 0;
        for (const a of (await query(sql, [today])).rows) {
            const claimed = await query(`UPDATE meeting_actions SET ${col} = NOW() WHERE id = $1 AND ${col} IS NULL RETURNING id`, [a.id]);
            if (!claimed.rows.length) continue;
            await notify({ userId: a.user_id, type, title: `${title}: ${a.action.slice(0, 120)}`, body: body(a), link: `/meetings/${a.meeting_id}`, module: 'GOVERNANCE', recordType: 'company_meetings', recordId: a.meeting_id,
                email: { subject: `${title}: ${a.action.slice(0, 100)}`, html: await wrapEmail(`<p>${esc(body(a))}</p><p><strong>${esc(a.action)}</strong></p><p>Mark it as done in the system under To do.</p>`) } }).catch(() => {});
            n += 1;
        }
        return n;
    };
    const base = `SELECT a.*, m.title AS meeting_title, m.meeting_date FROM meeting_actions a JOIN company_meetings m ON m.id = a.meeting_id WHERE a.status = 'OPEN' AND a.user_id IS NOT NULL AND m.status <> 'CANCELLED'`;
    out.late = await tell(`${base} AND a.due_date < $1::date AND a.late_told_at IS NULL`, 'late_told_at', 'MEETING_ACTION_LATE', 'Past its day', (a) => `It was due on ${im.nice(a.due_date)}, from ${a.meeting_title} of ${im.nice(a.meeting_date)}.`);
    out.reminded = await tell(`${base} AND a.due_date BETWEEN $1::date AND $1::date + 3 AND a.reminded_at IS NULL`, 'reminded_at', 'MEETING_ACTION_DUE', 'Due soon', (a) => `Due on ${im.nice(a.due_date)}, from ${a.meeting_title} of ${im.nice(a.meeting_date)}.`);
    return out;
};

// What waits for one person (for "To do")
const waitingFor = async (user) => {
    if (!(await im.ready())) return { answer_meetings: [], my_points: [], minutes_to_write: [] };
    const isSec = (user.roles || []).includes('Secretary');
    const [a, p, w] = await Promise.all([
        query(`SELECT m.id, m.title, m.meeting_date, m.start_time FROM meeting_attendance x JOIN company_meetings m ON m.id = x.meeting_id
               WHERE x.user_id = $1 AND x.answer IS NULL AND m.meeting_type = 'INTERNAL' AND m.status = 'DRAFT' AND m.invited_at IS NOT NULL AND m.meeting_date >= $2::date ORDER BY m.meeting_date`, [user.id, gov.todayStr()]),
        query(`SELECT a.*, m.title AS meeting_title, m.meeting_date FROM meeting_actions a JOIN company_meetings m ON m.id = a.meeting_id WHERE a.user_id = $1 AND a.status = 'OPEN' AND m.status <> 'CANCELLED' ORDER BY a.due_date NULLS LAST`, [user.id]),
        query(`SELECT m.id, m.title, m.meeting_date FROM company_meetings m WHERE m.meeting_type = 'INTERNAL' AND m.status <> 'CANCELLED' AND m.meeting_date < $2::date
               AND (m.secretary_user_id = $1 OR (m.secretary_user_id IS NULL AND $3::boolean)) AND ${im.MINUTES_STATE} IN ('NONE', 'DRAFT') ORDER BY m.meeting_date`, [user.id, gov.todayStr(), isSec]),
    ]);
    const n = (r) => ({ ...r, meeting_date: gov.dateStr(r.meeting_date) });
    return { answer_meetings: a.rows.map(n), my_points: p.rows.map(im.normAction), minutes_to_write: w.rows.map(n) };
};

const getView = async (req, res) => {
    const m = await im.loadInternal(db, req.params.id);
    await im.assertRead(db, req.user, m);
    sendSuccess(res, await im.buildView(db, req.user, m));
};

module.exports = {
    listTypes, createType, updateType, preview, plan, update, move, cancel, inviteNow, addPerson, removePerson, answer,
    saveRecord, takeBack, paper, listActions, setAction, addPaper, removePaper, openDocument, earlierDocuments, decideEarlier,
    upkeep, waitingFor, getView,
};
