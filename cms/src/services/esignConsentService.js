// ============================================================
// CONSENT TO ELECTRONIC SIGNATURES, RENEWED (v1.95.0)
//
// Requested directly (7 Dec 2026, pending-pack item 11):
//   "regularly the system requests the users registers consent of the
//    use of the electronic signatures which forms are kept in the
//    records and accessible in there respective categorisation. the
//    regularity can be yearly or semi-annually … with a revise wording
//    of the template."
// Confirmed 21 Dec 2026: yearly (the Admin may choose six months);
// nobody signs without a valid consent — the form opens first and the
// signing carries on once it is signed; the Admin, Secretary /
// Assistant Secretary and Directors see everyone's forms.
//
//   statusOf(db, userId)        VALID / EXPIRING / EXPIRED / WITHDRAWN / NONE
//   assertConsent(db, userId)   refuses (403, ESIGN_CONSENT_REQUIRED) when not VALID
//   hasValidConsent(db, userId) the same, as true / false (signatures the
//                               system prints by itself: receipts, forms)
//   giveConsent(...)            signs the form: snapshot of the signature,
//                               the wording as signed, filed under
//                               Compliance › Consents › E-signature › <year>
//   withdraw(...)               the person withdraws it
//   runReminders()              30 and 7 days before, on expiry, and once
//                               to people who never consented (scheduler)
//
// Days are Kampala days (UTC+3).
// ============================================================

const { query, withTransaction } = require('../config/database');
const { AppError, createError } = require('../utils/errors');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('./referenceService');
const { getOrCreateCategory, getOrCreateChildCategory } = require('./categoryService');
const { copyObject, generateKey, toKey } = require('./storageService');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const logger = require('../config/logger');

const VIEWER_ROLES = ['Admin', 'Secretary', 'Assistant Secretary', 'Director'];
const SETTINGS_ROLES = ['Admin', 'Secretary', 'Assistant Secretary'];
const EXPIRING_DAYS = 30;

let readySeen = false;
const ready = async (db = { query }) => {
    if (readySeen) return true;
    const r = await db.query(`SELECT to_regclass('public.esign_consents') IS NOT NULL AS ok`);
    readySeen = !!r.rows[0].ok;
    return readySeen;
};

// Today in Kampala, "YYYY-MM-DD"
const kampalaToday = (now = new Date()) => {
    const t = new Date(now.getTime() + 3 * 3600 * 1000);
    return t.toISOString().slice(0, 10);
};
const dateStr = (d) => {
    if (!d) return null;
    if (d instanceof Date) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return String(d).slice(0, 10);
};
// "YYYY-MM-DD" + n months − 1 day (a consent from 21 Dec 2026 for 12
// months lasts until 20 Dec 2027)
const addMonthsMinusDay = (ymd, months) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const lastOfTarget = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
    const t = new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastOfTarget)));
    t.setUTCDate(t.getUTCDate() - 1);
    return t.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((Date.UTC(...b.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))))
    - Date.UTC(...a.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))))) / 86400000);
const prettyDate = (ymd) => {
    if (!ymd) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const hasRole = (user, roles) => (user.roles || []).some(r => roles.includes(r));

const getSettings = async (db = { query }) => {
    const r = await db.query('SELECT * FROM esign_consent_settings WHERE id = 1');
    return r.rows[0] || null;
};

// ------------------------------------------------------------
// STATUS
// ------------------------------------------------------------
const latestConsent = async (db, userId) => (await db.query(`
    SELECT c.*, c.valid_from::text AS valid_from, c.valid_until::text AS valid_until, rr.reference_code AS document_reference
    FROM   esign_consents c
    LEFT JOIN documents d ON d.id = c.document_id
    LEFT JOIN references_registry rr ON rr.id = d.reference_id
    WHERE  c.user_id = $1
    ORDER  BY c.signed_at DESC, c.id DESC LIMIT 1`, [userId])).rows[0] || null;

const statusOf = async (db, userId, today = kampalaToday()) => {
    if (!(await ready(db))) return { state: 'NOT_SET_UP' };
    const c = await latestConsent(db, userId);
    if (!c) return { state: 'NONE', consent: null };
    if (c.status === 'WITHDRAWN') return { state: 'WITHDRAWN', consent: c };
    if (c.status === 'EXPIRED' || c.valid_until < today) {
        // ended before its date when everyone was asked to consent again
        return { state: 'EXPIRED', consent: c, valid_until: c.valid_until, ended_early: c.valid_until >= today };
    }
    const daysLeft = daysBetween(today, c.valid_until);
    return { state: daysLeft <= EXPIRING_DAYS ? 'EXPIRING' : 'VALID', consent: c, valid_until: c.valid_until, days_left: daysLeft };
};

const hasValidConsent = async (db, userId) => {
    const s = await statusOf(db, userId);
    return s.state === 'NOT_SET_UP' || s.state === 'VALID' || s.state === 'EXPIRING';
};

// Refuses the signing; the screen opens the consent form on this code
// and repeats the signing once it is signed.
const assertConsent = async (db, userId) => {
    const s = await statusOf(db, userId);
    if (s.state === 'NOT_SET_UP' || s.state === 'VALID' || s.state === 'EXPIRING') return s;
    const why = {
        NONE: 'You have not yet given your consent to electronic signatures.',
        EXPIRED: `Your consent to electronic signatures ran out on ${prettyDate(s.valid_until)}.`,
        WITHDRAWN: 'You withdrew your consent to electronic signatures.',
    }[s.state];
    const err = new AppError(`${why} Read and sign the consent form (My Profile › Signature) — then sign again.`, 403,
        { state: s.state, valid_until: s.valid_until || null });
    err.error = 'ESIGN_CONSENT_REQUIRED';
    throw err;
};

// ------------------------------------------------------------
// THE WORDING, FILLED IN
// ------------------------------------------------------------
const positionOf = async (db, userId) => {
    const { positionSql } = require('./signatoryService');
    const r = await db.query(`SELECT ${positionSql('$1::int')} AS position`, [userId]);
    return r.rows[0] && r.rows[0].position;
};

// "the Company Secretary", "a Director", "a Shareholder" …
const positionPhrase = (position) => {
    if (!position) return 'a member';
    const the = { Secretary: 'the Company Secretary', 'Assistant Secretary': 'the Assistant Secretary', Treasurer: 'the Treasurer',
        'Assistant Treasurer': 'the Assistant Treasurer', Admin: 'an Administrator', Chairman: 'the Chairman', Chairperson: 'the Chairperson' };
    if (the[position]) return the[position];
    return `${/^[AEIOU]/i.test(position) ? 'an' : 'a'} ${position}`;
};

const fillWording = async (db, settings, user, signedDate, validUntil) => {
    const cs = (await db.query('SELECT company_name FROM company_settings ORDER BY id LIMIT 1')).rows[0] || {};
    let esignCite = '';
    let dataCite = '';
    try {
        const legal = require('./legalService');
        const law = await legal.current(db);
        const e = law.ELECTRONIC_SIGNATURES ? legal.citeText(law, 'ELECTRONIC_SIGNATURES.SIGNATURE_REQUIREMENT') : '';
        const p = law.DATA_PROTECTION ? legal.citeText(law, 'DATA_PROTECTION.CONSENT') : '';
        esignCite = e ? `, as provided by ${e.replace(/^(s\.[^,]+), /, '$1 of the ')}` : '';
        dataCite = p ? `, in accordance with the ${law.DATA_PROTECTION.citation}` : '';
    } catch (_) { /* Laws not set up — no citation */ }
    const position = await positionOf(db, user.id);
    const period = `${settings.period_months} months`;
    const map = {
        signer_name: `${user.first_name} ${user.last_name}`.trim(),
        signer_position: positionPhrase(position),
        company: cs.company_name || 'the company',
        signed_date: prettyDate(signedDate),
        valid_until: prettyDate(validUntil),
        period: settings.period_months === 12 ? 'one year' : 'six months',
        period_months: period,
        esign_cite: esignCite,
        data_cite: dataCite,
    };
    return settings.wording.replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
};

// What the form will say for this person now (shown before signing)
const preview = async (user) => {
    const settings = await getSettings();
    const today = kampalaToday();
    const until = addMonthsMinusDay(today, settings.period_months);
    return {
        text: await fillWording({ query }, settings, user, today, until),
        valid_from: today, valid_until: until, period_months: settings.period_months, wording_version: settings.wording_version,
    };
};

// ------------------------------------------------------------
// SIGN THE FORM
// ------------------------------------------------------------
const consentCategory = async (client, year, userId) => {
    const compliance = await getOrCreateCategory(client, {
        module: 'DOCUMENT', name: 'Compliance', abbreviation: 'COMPL',
        description: 'Consents and other compliance records (v1.95.0).', createdBy: userId,
    });
    const consents = await getOrCreateChildCategory(client, {
        parentId: compliance, module: 'DOCUMENT', name: 'Consents', abbreviation: 'CONS',
        description: 'Consents given by members and officers.', createdBy: userId,
    });
    const esign = await getOrCreateChildCategory(client, {
        parentId: consents, module: 'DOCUMENT', name: 'E-signature', abbreviation: 'ESIG',
        description: 'Consents to the use of electronic signatures, renewed every year (or six months).', createdBy: userId,
    });
    return getOrCreateChildCategory(client, {
        parentId: esign, module: 'DOCUMENT', name: String(year), abbreviation: `ES${String(year).slice(-2)}`,
        description: `Consents to electronic signatures given in ${year}.`, createdBy: userId,
    });
};

const giveConsent = async ({ user, confirm, ip = null, userAgent = null }) => {
    if (confirm !== true && confirm !== 'true') throw createError.badRequest('Tick the box to confirm that you read the form and consent.');
    const result = await withTransaction(async (client) => {
        const u = (await client.query(`SELECT id, first_name, last_name, signature_path FROM users WHERE id = $1`, [user.id])).rows[0];
        if (!u) throw createError.notFound('User not found');
        if (!u.signature_path) throw createError.badRequest('Draw your signature first (My Profile › Signature) — it signs the consent form.');
        await client.query('SELECT pg_advisory_xact_lock(951, $1)', [u.id]);
        const settings = await getSettings(client);
        const today = kampalaToday();
        const until = addMonthsMinusDay(today, settings.period_months);
        const text = await fillWording(client, settings, u, today, until);
        // the signature as it is now
        const key = generateKey('signature-snapshots', `esign-consent-${u.id}-${Date.now()}.png`);
        let snapshot = u.signature_path;
        try { await copyObject(toKey(u.signature_path), key); snapshot = `/uploads/${key}`; } catch (_) { /* keep the saved path */ }
        const previous = (await client.query(`SELECT id FROM esign_consents WHERE user_id = $1 AND status = 'ACTIVE' FOR UPDATE`, [u.id])).rows[0];
        if (previous) await client.query(`UPDATE esign_consents SET status = 'RENEWED' WHERE id = $1`, [previous.id]);
        const ins = await client.query(`
            INSERT INTO esign_consents (user_id, status, wording_version, wording_as_signed, valid_from, valid_until, period_months,
                signature_snapshot_path, ip_address, user_agent)
            VALUES ($1,'ACTIVE',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, signed_at`,
        [u.id, settings.wording_version, text, today, until, settings.period_months, snapshot, ip, userAgent]);
        const consentId = ins.rows[0].id;
        if (previous) await client.query('UPDATE esign_consents SET renewed_by_consent_id = $2 WHERE id = $1', [previous.id, consentId]);

        // the form, filed in Documents
        const year = Number(today.slice(0, 4));
        const categoryId = await consentCategory(client, year, u.id);
        const { referenceId, referenceCode } = await generateReference(client, MODULE_CODES.DOCUMENT, 'ESC', 'DOCUMENT', u.id);
        const position = await positionOf(client, u.id);
        const cs = (await client.query('SELECT company_name, registration_number FROM company_settings ORDER BY id LIMIT 1')).rows[0] || {};
        const templateData = {
            doc_kind: 'ESIGN_CONSENT',
            consent_id: consentId,
            form_reference: referenceCode,
            signer: { user_id: u.id, name: `${u.first_name} ${u.last_name}`.trim(), position: position || 'Member' },
            text,
            wording_version: settings.wording_version,
            signed_at: ins.rows[0].signed_at,
            valid_from: today,
            valid_until: until,
            period_months: settings.period_months,
            signature_url: snapshot,
            renews: previous ? previous.id : null,
            company: { company_name: cs.company_name || null, registration_number: cs.registration_number || null },
            generated_date: new Date().toISOString(),
        };
        const d = await client.query(`
            INSERT INTO documents (reference_id, category_id, title, document_type, source, template_data, version,
                related_record_type, related_record_id, status, created_by, approved_by, approved_at, fully_signed, fully_signed_at,
                owner_user_id)
            VALUES ($1,$2,$3,'ESIGN_CONSENT','SYSTEM_GENERATED',$4,1,'esign_consents',$5,'FINAL',$6,$6,NOW(),TRUE,NOW(),$6)
            RETURNING id`,
        [referenceId, categoryId, `Consent to electronic signatures — ${templateData.signer.name} — ${year}`,
            JSON.stringify(templateData), consentId, u.id]);
        await linkReferenceToRecord(client, referenceId, d.rows[0].id);
        await client.query('UPDATE esign_consents SET document_id = $2 WHERE id = $1', [consentId, d.rows[0].id]);
        await logAction(u.id, ACTIONS.ESIGN_CONSENT_GIVEN, MODULES.USERS, {
            ipAddress: ip, recordType: 'esign_consents', recordId: consentId,
            newValues: { valid_from: today, valid_until: until, wording_version: settings.wording_version, form: referenceCode },
            description: `Consented to electronic signatures until ${until} (form ${referenceCode})${previous ? ' — renewed' : ''}`, client,
        });
        return { consent_id: consentId, document_id: d.rows[0].id, reference: referenceCode, valid_from: today, valid_until: until, renewed: !!previous };
    });
    return result;
};

// ------------------------------------------------------------
// WITHDRAW
// ------------------------------------------------------------
const withdraw = async ({ user, reason, ip = null }) => {
    const r = String(reason || '').trim();
    if (r.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    return withTransaction(async (client) => {
        const c = (await client.query(`SELECT * FROM esign_consents WHERE user_id = $1 AND status = 'ACTIVE' FOR UPDATE`, [user.id])).rows[0];
        if (!c) throw createError.conflict('You have no consent in force to withdraw.');
        await client.query(`UPDATE esign_consents SET status = 'WITHDRAWN', withdrawn_at = NOW(), withdrawal_reason = $2 WHERE id = $1`, [c.id, r]);
        await logAction(user.id, ACTIONS.ESIGN_CONSENT_WITHDRAWN, MODULES.USERS, {
            ipAddress: ip, recordType: 'esign_consents', recordId: c.id, newValues: { reason: r },
            description: `Withdrew consent to electronic signatures: ${r}`, client,
        });
        return { consent_id: c.id };
    });
};

// ------------------------------------------------------------
// THE REGISTER — everyone with a role, and where they stand
// ------------------------------------------------------------
const register = async () => {
    const today = kampalaToday();
    const rows = (await query(`
        SELECT u.id AS user_id, u.first_name || ' ' || u.last_name AS name, u.email,
               (u.signature_path IS NOT NULL) AS has_signature,
               string_agg(DISTINCT r.name, ', ') AS roles,
               c.id AS consent_id, c.status, c.signed_at, c.valid_from::text AS valid_from, c.valid_until::text AS valid_until,
               c.withdrawn_at, c.withdrawal_reason, c.document_id, rr.reference_code AS document_reference,
               (SELECT COUNT(*)::int FROM esign_consents x WHERE x.user_id = u.id) AS consents_given
        FROM   users u
        JOIN   user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
        JOIN   roles r ON r.id = ur.role_id
        LEFT JOIN LATERAL (SELECT * FROM esign_consents c WHERE c.user_id = u.id ORDER BY c.signed_at DESC, c.id DESC LIMIT 1) c ON TRUE
        LEFT JOIN documents d ON d.id = c.document_id
        LEFT JOIN references_registry rr ON rr.id = d.reference_id
        WHERE  u.is_active = TRUE
        GROUP  BY u.id, c.id, c.status, c.signed_at, c.valid_from, c.valid_until, c.withdrawn_at, c.withdrawal_reason, c.document_id, rr.reference_code
        HAVING bool_and(r.name <> 'Auditor')
        ORDER  BY u.first_name, u.last_name`)).rows;
    return rows.map(x => {
        let state = 'NONE';
        if (x.consent_id) {
            if (x.status === 'WITHDRAWN') state = 'WITHDRAWN';
            else if (x.status === 'EXPIRED' || x.valid_until < today) state = 'EXPIRED';
            else state = daysBetween(today, x.valid_until) <= EXPIRING_DAYS ? 'EXPIRING' : 'VALID';
        }
        return { ...x, state, ended_early: state === 'EXPIRED' && x.valid_until >= today, days_left: x.valid_until ? daysBetween(today, x.valid_until) : null };
    });
};

// Every consent of one person (theirs, or for the register's viewers)
const history = async (userId) => (await query(`
    SELECT c.id, c.status, c.signed_at, c.valid_from::text AS valid_from, c.valid_until::text AS valid_until, c.period_months,
           c.wording_version, c.withdrawn_at, c.withdrawal_reason, c.document_id, rr.reference_code AS document_reference
    FROM   esign_consents c
    LEFT JOIN documents d ON d.id = c.document_id
    LEFT JOIN references_registry rr ON rr.id = d.reference_id
    WHERE  c.user_id = $1 ORDER BY c.signed_at DESC, c.id DESC`, [userId])).rows;

// The filed form (its template_data) — the person's own, or for the viewers
const formData = async (consentId, viewer) => {
    const r = (await query(`
        SELECT c.user_id, d.template_data, d.id AS document_id, rr.reference_code, rr.public_id
        FROM esign_consents c JOIN documents d ON d.id = c.document_id JOIN references_registry rr ON rr.id = d.reference_id
        WHERE c.id = $1`, [Number(consentId) || 0])).rows[0];
    if (!r) throw createError.notFound('Consent form not found.');
    if (r.user_id !== viewer.id && !hasRole(viewer, VIEWER_ROLES)) throw createError.forbidden('You may see only your own consent forms.');
    return { ...r.template_data, document_id: r.document_id, reference_code: r.reference_code, public_id: r.public_id };
};

// ------------------------------------------------------------
// SETTINGS (period, wording)
// ------------------------------------------------------------
const updateSettings = async ({ user, periodMonths, wording, renewNow, reason, ip = null }) => {
    if (!hasRole(user, SETTINGS_ROLES)) throw createError.forbidden('Only the Admin, the Secretary or the Assistant Secretary can change the consent settings.');
    const r = String(reason || '').trim();
    if (r.length < 5) throw createError.badRequest('Give the reason for the change (at least 5 characters).');
    return withTransaction(async (client) => {
        const s = (await client.query('SELECT * FROM esign_consent_settings WHERE id = 1 FOR UPDATE')).rows[0];
        const sets = [];
        const params = [];
        const add = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
        const changes = {};
        if (periodMonths !== undefined && Number(periodMonths) !== s.period_months) {
            if (![6, 12].includes(Number(periodMonths))) throw createError.badRequest('A consent lasts 12 or 6 months.');
            add('period_months', Number(periodMonths)); changes.period_months = Number(periodMonths);
        }
        if (wording !== undefined && String(wording).trim() !== s.wording) {
            const w = String(wording).trim();
            if (w.length < 100) throw createError.badRequest('The wording looks too short (at least 100 characters).');
            if (w.length > 20000) throw createError.badRequest('The wording is too long (at most 20,000 characters).');
            add('wording', w); add('wording_version', s.wording_version + 1); changes.wording_version = s.wording_version + 1;
            changes.newWording = w;
        }
        if (!sets.length && !renewNow) throw createError.badRequest('Nothing to change.');
        if (sets.length) {
            add('updated_by', user.id);
            await client.query(`UPDATE esign_consent_settings SET ${sets.join(', ')}, updated_at = NOW() WHERE id = 1`, params);
        }
        // every wording kept as its own version (22 Dec 2026)
        if (changes.newWording) {
            await client.query(`
                INSERT INTO esign_consent_wordings (version, wording, period_months, reason, created_by)
                VALUES ($1, $2, $3, $4, $5) ON CONFLICT (version) DO NOTHING`,
            [changes.wording_version, changes.newWording, changes.period_months || s.period_months, r, user.id]);
            delete changes.newWording;
        }
        let ended = 0;
        if (renewNow) {
            // everyone is asked again: consents in force end now (their
            // dates stay as signed; the status says they ended early)
            const e = await client.query(`
                UPDATE esign_consents SET status = 'EXPIRED', expiry_notified_at = NOW()
                WHERE status = 'ACTIVE' RETURNING id`);
            ended = e.rows.length;
            changes.everyone_asked_again = ended;
        }
        await logAction(user.id, ACTIONS.ESIGN_CONSENT_SETTINGS_CHANGED, MODULES.SYSTEM, {
            ipAddress: ip, recordType: 'esign_consent_settings', recordId: 1,
            oldValues: { period_months: s.period_months, wording_version: s.wording_version },
            newValues: { ...changes, reason: r },
            description: `Consent to electronic signatures: settings changed (${Object.keys(changes).join(', ')}): ${r}`, client,
        });
        return { ...changes, ended };
    });
};

// ------------------------------------------------------------
// REMINDERS (scheduler, every morning)
// ------------------------------------------------------------
const runReminders = async () => {
    if (!(await ready())) return { reminded: 0, expired: 0, asked: 0 };
    const { notify } = require('./notificationService');
    const { wrapEmail } = require('./emailTemplates');
    const settings = await getSettings();
    const today = kampalaToday();
    let reminded = 0;
    let expired = 0;
    let asked = 0;
    const active = (await query(`
        SELECT c.id, c.user_id, c.valid_until::text AS valid_until, c.reminded_days, u.email, u.first_name
        FROM esign_consents c JOIN users u ON u.id = c.user_id
        WHERE c.status = 'ACTIVE' AND u.is_active = TRUE`)).rows;
    for (const c of active) {
        const left = daysBetween(today, c.valid_until);
        if (left < 0) {
            await query(`UPDATE esign_consents SET status = 'EXPIRED', expiry_notified_at = NOW() WHERE id = $1 AND status = 'ACTIVE'`, [c.id]);
            await notify({
                userId: c.user_id, type: 'ESIGN_CONSENT_EXPIRED',
                title: 'Your consent to electronic signatures has run out',
                body: `It ran out on ${prettyDate(c.valid_until)}. You will be asked to renew it the next time you sign — or renew it now under My Profile › Signature.`,
                link: '/profile?tab=signature', module: 'USERS', recordType: 'esign_consents', recordId: c.id,
                email: {
                    to: c.email, subject: 'Your consent to electronic signatures has run out',
                    html: await wrapEmail(`<p>Hello ${c.first_name},</p><p>Your consent to sign the company's documents electronically ran out on <strong>${prettyDate(c.valid_until)}</strong>.</p><p>Renew it under <strong>My Profile › Signature</strong> (it takes a minute). Until then the system asks for it before you sign anything.</p>`),
                },
            }).catch(err => logger.warn(`Consent expiry notice failed: ${err.message}`));
            expired++;
            continue;
        }
        const due = (settings.reminder_days || [30, 7]).filter(d => left <= d && !(c.reminded_days || []).includes(d));
        if (!due.length) continue;
        const mark = Math.min(...due);
        await query(`UPDATE esign_consents SET reminded_days = reminded_days || $2::int[] WHERE id = $1`, [c.id, due]);
        await notify({
            userId: c.user_id, type: 'ESIGN_CONSENT_EXPIRING',
            title: `Renew your consent to electronic signatures (${left} day${left === 1 ? '' : 's'} left)`,
            body: `It runs out on ${prettyDate(c.valid_until)}. Renew it under My Profile › Signature.`,
            link: '/profile?tab=signature', module: 'USERS', recordType: 'esign_consents', recordId: c.id,
            email: {
                to: c.email, subject: `Renew your consent to electronic signatures — ${mark <= 7 ? 'a week' : 'a month'} left`,
                html: await wrapEmail(`<p>Hello ${c.first_name},</p><p>Your consent to sign the company's documents electronically runs out on <strong>${prettyDate(c.valid_until)}</strong> (${left} day${left === 1 ? '' : 's'}).</p><p>Renew it under <strong>My Profile › Signature</strong>; the new one lasts ${settings.period_months === 12 ? 'a year' : 'six months'} from the day you sign it.</p>`),
            },
        }).catch(err => logger.warn(`Consent reminder failed: ${err.message}`));
        reminded++;
    }
    // people with a role who never consented — told once
    const never = (await query(`
        SELECT DISTINCT u.id, u.email, u.first_name
        FROM users u
        JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
        JOIN roles r ON r.id = ur.role_id AND r.name <> 'Auditor'
        WHERE u.is_active = TRUE
          AND NOT EXISTS (SELECT 1 FROM esign_consents c WHERE c.user_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.type = 'ESIGN_CONSENT_REQUESTED')`)).rows;
    for (const u of never) {
        await notify({
            userId: u.id, type: 'ESIGN_CONSENT_REQUESTED',
            title: 'Please give your consent to electronic signatures',
            body: 'Signing documents in the system now needs a consent, renewed every year. Read and sign it under My Profile › Signature — or when you next sign something.',
            link: '/profile?tab=signature', module: 'USERS',
        }).catch(err => logger.warn(`Consent request failed: ${err.message}`));
        asked++;
    }
    return { reminded, expired, asked };
};

// The wordings kept, newest first (text only when one version is asked for)
const wordings = async (version = null) => {
    if (version !== null) {
        const r = (await query(`
            SELECT w.*, u.first_name || ' ' || u.last_name AS created_by_name
            FROM esign_consent_wordings w LEFT JOIN users u ON u.id = w.created_by WHERE w.version = $1`, [Number(version) || 0])).rows[0];
        if (!r) throw createError.notFound('That version of the wording is not kept.');
        return r;
    }
    return (await query(`
        SELECT w.version, w.period_months, w.reason, w.created_at, u.first_name || ' ' || u.last_name AS created_by_name,
               length(w.wording) AS length,
               (SELECT COUNT(*)::int FROM esign_consents c WHERE c.wording_version = w.version) AS signed_with_it,
               (w.version = (SELECT wording_version FROM esign_consent_settings WHERE id = 1)) AS in_use
        FROM esign_consent_wordings w LEFT JOIN users u ON u.id = w.created_by
        ORDER BY w.version DESC`)).rows;
};

module.exports = {
    wordings,
    VIEWER_ROLES, SETTINGS_ROLES, EXPIRING_DAYS,
    ready, kampalaToday, addMonthsMinusDay, getSettings, statusOf, hasValidConsent, assertConsent,
    preview, giveConsent, withdraw, register, history, formData, updateSettings, runReminders,
};
