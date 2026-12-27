// ============================================================
// BACKUPS (v1.102.0) — System › Backups
//
// Decided with Ian on 26 Dec 2026:
//   • a complete, locked file, made every month on the 1st at 02:00
//     (Kampala) unless changed, or at once with "Back up now";
//   • sent to Google Drive, OneDrive, Dropbox, pCloud or email. The Admin
//     connects a place, a Director approves it (never the person who asked);
//   • every company has at least one place: until then the Admin and the
//     Directors are reminded, and the last place cannot be taken off;
//   • the last 12 are kept in each place;
//   • an Admin and a Director keep the password and type it every 2 months;
//   • an Excel list with the password of every backup is archived again
//     each time a backup is made. Only the keepers open it.
//   • seen by the Admin and the Directors only.
// ============================================================
const fs = require('fs');
const path = require('path');
const { query, withTransaction, pool } = require('../../config/database');
const { createError } = require('../../utils/errors');
const logger = require('../../config/logger');
const { logAction, ACTIONS } = require('../auditService');
const { notifyMany } = require('../notificationService');
const { wrapEmail } = require('../emailTemplates');
const { comparePassword } = require('../authService');
const copy = require('../systemCopyService');
const L = require('./locks');
const W = require('./when');
const P = require('./places');

const LINK = '/backups';
const TRY_AGAIN = [1, 2, 4]; // hours: tried again 1, 3 and 7 hours after the first time
const LOCK_KEY = 1102001;
const roles = (u) => u.roles || [];
const isAdmin = (u) => roles(u).includes('Admin');
const isDirector = (u) => roles(u).includes('Director');
const onlyAdmin = (u) => { if (!isAdmin(u)) throw createError.forbidden('Only the Admin can do this.'); };
const log = (user, action, words, id = null) => logAction(user ? user.id : null, action, 'SYSTEM', { recordType: 'backups', recordId: id, description: words }).catch(() => {});
let have = false;
const ready = async () => { if (!have) have = (await query(`SELECT to_regclass('public.system_copy') IS NOT NULL AS ok`)).rows[0].ok; return have; };
const need = async () => { if (!(await ready())) throw createError.badRequest('Run the database updater (v1.102.0) first.'); };
const settings = async (q = query) => (await q('SELECT *, at_time::text AS at_time FROM backup_settings WHERE id = 1')).rows[0];
const when = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kampala', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const codeOf = async (s) => {
    if (s.code) return s.code;
    const name = (await query('SELECT company_name FROM company_settings WHERE id = 1')).rows[0]?.company_name || 'Company';
    const w = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter((x) => x && !/^(ltd|limited|co|company|the|and|of|smc|plc)$/i.test(x));
    return (w.length > 1 ? w.slice(0, 3).map((x) => x[0]).join('') : (w[0] || 'CO').slice(0, 2)).toUpperCase();
};
// The Admins and the Directors
const officers = async (only = ['Admin', 'Director']) => (await query(`
    SELECT DISTINCT u.id, u.email, u.first_name FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id
    WHERE u.is_active AND r.name = ANY($1)`, [only])).rows;
const tell = async (people, title, body, link = LINK, type = 'BACKUP_PROBLEM') => {
    const base = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    const html = await wrapEmail(`<h2 style="margin-top:0;">${esc(title)}</h2><p>${esc(body)}</p><p><a href="${base}${link}">Open the backups</a></p>`, { preheader: title });
    await notifyMany(people, type, () => ({ title, body, link, module: 'SYSTEM', email: { subject: title, html } }));
};

// ---- the password --------------------------------------------------------
const currentPassword = async () => {
    const p = (await query('SELECT no, secret, made_at, made_by FROM backup_passwords ORDER BY no DESC LIMIT 1')).rows[0];
    return p ? { ...p, text: L.open(p.secret) } : null;
};
const tooMany = async (user) => {
    const n = Number((await query(`SELECT COUNT(*) AS n FROM backup_password_proofs WHERE user_id = $1 AND NOT ok AND tried_at > NOW() - INTERVAL '1 hour'`, [user.id])).rows[0].n);
    if (n >= 5) throw createError.badRequest('Five wrong tries in one hour. Please wait an hour.');
};
const setPassword = async ({ password, where_kept: where }, user) => {
    await need(); onlyAdmin(user);
    const text = String(password || '');
    if (text.length < 16) throw createError.badRequest('The backup password needs at least 16 characters. Four or five unusual words are easy to remember.');
    if (/^\s|\s$/.test(text)) throw createError.badRequest('The password must not begin or end with a space.');
    if (!/^[\x20-\x7e]+$/.test(text)) throw createError.badRequest('Use plain letters, numbers and signs only. Other letters do not open the file on every computer.');
    const me = (await query('SELECT password_hash FROM users WHERE id = $1', [user.id])).rows[0];
    if (await comparePassword(text, me.password_hash)) throw createError.badRequest('This is your own sign-in password. The backup password must be another one.');
    const now = await currentPassword();
    if (now && now.text && L.same(now.text, text)) throw createError.badRequest('This is already the password.');
    const no = await withTransaction(async (c) => {
        const n = Number((await c.query('SELECT GREATEST(COALESCE((SELECT MAX(no) FROM backup_passwords), 0), COALESCE((SELECT MAX(password_no) FROM backups), 0)) + 1 AS n')).rows[0].n);
        await c.query('UPDATE backup_passwords SET replaced_at = NOW() WHERE replaced_at IS NULL');
        await c.query('INSERT INTO backup_passwords (no, secret, made_by) VALUES ($1, $2, $3)', [n, L.lock(text), user.id]);
        await c.query(`INSERT INTO backup_keepers (user_id, where_kept, added_by, proved_no, proved_at) VALUES ($1, $2, $1, $3, NOW())
            ON CONFLICT (user_id) DO UPDATE SET where_kept = COALESCE(EXCLUDED.where_kept, backup_keepers.where_kept), proved_no = EXCLUDED.proved_no, proved_at = NOW(), reminded_at = NULL`, [user.id, String(where || '').trim() || null, n]);
        return n;
    });
    await archiveSheet(null);
    log(user, ACTIONS.BACKUP_PASSWORD_SET, `Backup password number ${no} set`);
    const others = (await query(`SELECT u.id, u.email, u.first_name FROM backup_keepers k JOIN users u ON u.id = k.user_id WHERE k.user_id <> $1`, [user.id])).rows;
    if (others.length) await tell(others, 'The backup password has changed', `Ask ${user.first_name} for password number ${no} in person, then type it under Backups to show that you have it. Keep the earlier one too: the older backups still need it.`, `${LINK}/password`, 'BACKUP_PASSWORD');
    return no;
};
const prove = async ({ password }, user) => {
    await need();
    const k = (await query('SELECT * FROM backup_keepers WHERE user_id = $1', [user.id])).rows[0];
    if (!k) throw createError.forbidden('Only those who keep the password can prove it.');
    await tooMany(user);
    const p = await currentPassword();
    if (!p || !p.text) throw createError.badRequest('No password is set. The Admin sets one first.');
    const ok = L.same(p.text, String(password || ''));
    await query('INSERT INTO backup_password_proofs (user_id, password_no, ok) VALUES ($1, $2, $3)', [user.id, p.no, ok]);
    if (!ok) { log(user, ACTIONS.BACKUP_PASSWORD_WRONG, `Typed a wrong backup password (number ${p.no})`); throw createError.badRequest(`This is not password number ${p.no}. Look at where you keep it and try again.`); }
    await query('UPDATE backup_keepers SET proved_no = $2, proved_at = NOW(), reminded_at = NULL WHERE user_id = $1', [user.id, p.no]);
    log(user, ACTIONS.BACKUP_PASSWORD_PROVED, `Proved to know backup password number ${p.no}`);
};
const setKeeper = async ({ user_id: id, where_kept: where }, user) => {
    await need();
    if (Number(id) !== user.id) onlyAdmin(user);
    const who = (await query(`SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.email, u.first_name FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id WHERE u.id = $1 AND u.is_active AND r.name IN ('Admin', 'Director') LIMIT 1`, [id])).rows[0];
    if (!who) throw createError.badRequest('The password is kept by an Admin or a Director.');
    const old = (await query('SELECT 1 FROM backup_keepers WHERE user_id = $1', [id])).rows[0];
    if (!old) onlyAdmin(user);
    await query(`INSERT INTO backup_keepers (user_id, where_kept, added_by) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET where_kept = EXCLUDED.where_kept`, [id, String(where || '').trim().slice(0, 200) || null, user.id]);
    if (!old) {
        log(user, ACTIONS.BACKUP_KEEPER_CHANGED, `${who.name} keeps the backup password`);
        if (who.id !== user.id) await tell([who], 'You keep the backup password', `${user.first_name} chose you to keep the password of the backups. Ask for it in person, write it down in a safe place outside the system, then type it once under Backups.`, `${LINK}/password`, 'BACKUP_PASSWORD');
    }
};
const dropKeeper = async (id, user) => {
    await need(); onlyAdmin(user);
    const k = (await query(`SELECT k.user_id, u.first_name || ' ' || u.last_name AS name FROM backup_keepers k JOIN users u ON u.id = k.user_id WHERE k.user_id = $1`, [id])).rows[0];
    if (!k) throw createError.notFound('This person does not keep the password.');
    if (Number((await query('SELECT COUNT(*) AS n FROM backup_keepers')).rows[0].n) <= 1) throw createError.badRequest('Choose another person first. Somebody must keep the password.');
    await query('DELETE FROM backup_keepers WHERE user_id = $1', [id]);
    log(user, ACTIONS.BACKUP_KEEPER_CHANGED, `${k.name} no longer keeps the backup password`);
    return `${k.name} no longer keeps it. Change the password too, because ${k.name} still knows it.`;
};

// ---- the Excel list of the passwords --------------------------------------
const sheet = async () => {
    const ExcelJS = require('exceljs');
    const company = (await query('SELECT company_name FROM company_settings WHERE id = 1')).rows[0]?.company_name || '';
    const pw = (await query('SELECT p.*, u.first_name || \' \' || u.last_name AS by FROM backup_passwords p LEFT JOIN users u ON u.id = p.made_by ORDER BY p.no')).rows.map((p) => ({ ...p, text: L.open(p.secret) }));
    const text = new Map(pw.map((p) => [p.no, p.text || '(cannot be read any more)']));
    const list = (await query(`SELECT b.no, b.file_name, b.started_at, b.from_date::text AS f, b.to_date::text AS t, b.password_no, b.sha256, b.status,
        (SELECT string_agg(p.kind, ',' ORDER BY p.id) FROM backup_deliveries d JOIN backup_places p ON p.id = d.place_id WHERE d.backup_id = b.id AND d.status = 'ARRIVED') AS kinds
        FROM backups b WHERE b.file_name IS NOT NULL ORDER BY b.no DESC`)).rows;
    const wb = new ExcelJS.Workbook(); wb.creator = company; wb.created = new Date();
    const head = (row) => { row.font = { bold: true, color: { argb: 'FFFFFFFF' } }; row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } }; }); };
    const ws = wb.addWorksheet('Backups', { views: [{ state: 'frozen', ySplit: 5 }] });
    ws.columns = [{ width: 9 }, { width: 54 }, { width: 22 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 40 }, { width: 32 }, { width: 68 }];
    ws.addRow([`${company}: passwords of the backups`]).font = { bold: true, size: 14 };
    ws.addRow([`Archived on ${when(new Date())}, Kampala time`]);
    ws.addRow(['Keep this list outside the system, and never in the same place as the backups: whoever has both can read everything.']).font = { bold: true, color: { argb: 'FFB45309' } };
    ws.addRow([]);
    head(ws.addRow(['Number', 'File', 'Made on', 'From', 'To', 'Password no.', 'Password', 'Arrived in', 'Check code (SHA-256)']));
    for (const b of list) ws.addRow([b.no, b.file_name, when(b.started_at), b.f, b.t, b.password_no, text.get(b.password_no) || '', (b.kinds || '').split(',').filter(Boolean).map((k) => P.of(k).label).join(', '), b.sha256]);
    if (!list.length) ws.addRow(['', 'No backup was made yet.']);
    const w2 = wb.addWorksheet('Passwords'); w2.columns = [{ width: 13 }, { width: 40 }, { width: 24 }, { width: 24 }, { width: 28 }];
    head(w2.addRow(['Password no.', 'Password', 'Used from', 'Used until', 'Set by']));
    for (const p of [...pw].reverse()) w2.addRow([p.no, text.get(p.no), when(p.made_at), p.replaced_at ? when(p.replaced_at) : 'in use', p.by || '']);
    for (const s of [ws, w2]) s.getColumn(s === ws ? 7 : 2).font = { name: 'Consolas' };
    return Buffer.from(await wb.xlsx.writeBuffer());
};
const archiveSheet = async (backupId) => {
    const p = await currentPassword(); if (!p) return;
    await query('INSERT INTO backup_password_sheets (backup_id, password_no, file) VALUES ($1, $2, $3)', [backupId, p.no, L.lockBytes(await sheet())]);
};
const openSheet = async (id, ownPassword, user) => {
    await need();
    const k = (await query('SELECT 1 FROM backup_keepers WHERE user_id = $1', [user.id])).rows[0];
    if (!k || !(isAdmin(user) || isDirector(user))) throw createError.forbidden('Only those who keep the backup password can open this list.');
    await tooMany(user);
    const me = (await query('SELECT password_hash FROM users WHERE id = $1', [user.id])).rows[0];
    if (!(await comparePassword(String(ownPassword || ''), me.password_hash))) {
        await query('INSERT INTO backup_password_proofs (user_id, ok) VALUES ($1, FALSE)', [user.id]);
        log(user, ACTIONS.BACKUP_PASSWORD_WRONG, 'Wrong sign-in password for the list of backup passwords');
        throw createError.badRequest('Your sign-in password is not right.');
    }
    const s = (await query(`SELECT s.*, b.no FROM backup_password_sheets s LEFT JOIN backups b ON b.id = s.backup_id ${id ? 'WHERE s.id = $1' : ''} ORDER BY s.id DESC LIMIT 1`, id ? [id] : [])).rows[0];
    if (!s) throw createError.notFound('There is no list yet. The first one is made with the password.');
    let file; try { file = L.openBytes(s.file); } catch (_) { throw createError.badRequest('This list can no longer be opened, because the secret of the server was changed. Set a new backup password.'); }
    await query('UPDATE backup_keepers SET sheet_no = GREATEST(COALESCE(sheet_no, 0), $2), sheet_at = NOW() WHERE user_id = $1', [user.id, s.password_no]);
    log(user, ACTIONS.BACKUP_SHEET_OPENED, `Downloaded the list of backup passwords${s.no ? ` made with backup ${s.no}` : ''}`);
    const others = (await query('SELECT u.id, u.email, u.first_name FROM backup_keepers k JOIN users u ON u.id = k.user_id WHERE k.user_id <> $1', [user.id])).rows;
    if (others.length) tell(others, 'The list of backup passwords was downloaded', `${user.first_name} ${user.last_name} downloaded it on ${when(new Date())}.`, `${LINK}/password`, 'BACKUP_PASSWORD').catch(() => {});
    return { file, name: `Backup passwords ${W.kampala(s.made_at)}.xlsx` };
};

// ---- the places -----------------------------------------------------------
const LIVE = `('NEW', 'WAITING', 'APPROVED', 'BROKEN')`;
const placeRow = async (id) => { const p = (await query(`SELECT * FROM backup_places WHERE id = $1 AND status IN ${LIVE}`, [id])).rows[0]; if (!p) throw createError.notFound('This place is not in use.'); return p; };
const connectionOf = (p) => { const t = p.connection ? L.open(p.connection) : null; if (!t) throw new P.PlaceError(`${P.of(p.kind).label} must be connected again.`, true); return JSON.parse(t); };
const keepConnection = (id, c) => (c.changed ? query('UPDATE backup_places SET connection = $2 WHERE id = $1', [id, L.lock(JSON.stringify({ ...c, changed: undefined }))]).then(() => { c.changed = false; }) : null);
const startConnect = async (kind, user) => {
    await need(); onlyAdmin(user);
    const k = P.of(kind); const pre = P.prepared(kind);
    if (!k.address) throw createError.badRequest('An email address needs no connection.');
    if (!pre.ready) throw createError.badRequest(`${k.label} is not prepared yet: ${pre.missing.join(' and ')} ${pre.missing.length > 1 ? 'are' : 'is'} missing in the settings of the server.`);
    const state = require('jsonwebtoken').sign({ userId: user.id, kind: String(kind).toUpperCase(), purpose: 'backup_place' }, process.env.JWT_SECRET, { expiresIn: '10m' });
    return { url: k.address(P.keysOf(kind), state) };
};
// The provider sends the browser back here
const finishConnect = async (kind, q) => {
    await need();
    const k = P.of(kind); let s;
    try { s = require('jsonwebtoken').verify(String(q.state || ''), process.env.JWT_SECRET); } catch (_) { throw createError.badRequest('The time to connect has run out. Please start again.'); }
    if (s.purpose !== 'backup_place' || s.kind !== String(kind).toUpperCase()) throw createError.badRequest('This answer does not belong to a request of yours.');
    if (q.error || !q.code) throw createError.badRequest(`${k.label} was not connected: ${String(q.error_description || q.error || 'no permission was given').slice(0, 160)}`);
    const admin = (await query(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1 AND ur.revoked_at IS NULL AND r.name = 'Admin'`, [s.userId])).rows[0];
    if (!admin) throw createError.forbidden('Only the Admin can do this.');
    const c = await k.exchange(P.keysOf(kind), q); const account = await k.who(c.pass, c); delete c.changed;
    const locked = L.lock(JSON.stringify(c));
    const old = (await query(`SELECT * FROM backup_places WHERE kind = $1 AND status IN ${LIVE}`, [s.kind])).rows[0];
    let id;
    if (old && old.account === account) { // the same account again: the approval still holds
        id = old.id; await query(`UPDATE backup_places SET connection = $2, last_error = NULL, status = CASE WHEN status = 'BROKEN' AND decided_at IS NOT NULL THEN 'APPROVED' WHEN status = 'BROKEN' THEN 'NEW' ELSE status END WHERE id = $1`, [id, locked]);
    } else {
        if (old) await query(`UPDATE backup_places SET status = 'REMOVED', connection = NULL, removed_by = $2, removed_at = NOW(), reason = 'Another account was connected' WHERE id = $1`, [old.id, s.userId]);
        id = (await query(`INSERT INTO backup_places (kind, account, connection, folder, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [s.kind, account, locked, old?.folder || null, s.userId])).rows[0].id;
    }
    log({ id: s.userId }, ACTIONS.BACKUP_PLACE_CHANGED, `${k.label} connected (${account})`, id);
    return id;
};
// A small test file is sent, read back and removed; then a Director is asked
const askForPlace = async ({ kind, folder, addresses }, user) => {
    await need(); onlyAdmin(user);
    const K = String(kind || '').toUpperCase(); const k = P.of(K); let p;
    if (K === 'EMAIL') {
        const list = [...new Set(String(addresses || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
        if (!list.length || list.length > 5) throw createError.badRequest('Enter one to five email addresses.');
        const wrong = list.find((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)); if (wrong) throw createError.badRequest(`${wrong} is not an email address.`);
        const old = (await query(`SELECT * FROM backup_places WHERE kind = 'EMAIL' AND status IN ${LIVE}`)).rows[0];
        if (old && old.status === 'APPROVED' && old.account === list.join(', ')) throw createError.badRequest('These addresses are already approved.');
        const { sendEmail } = require('../../config/email');
        const r = await sendEmail({ to: list.join(', '), subject: 'Test: backups will come to this address', html: await wrapEmail('<p>This address was chosen for the backups of the company. Nothing is sent before a Director approves it.</p>') });
        if (!r.success) throw createError.badRequest(`The test email could not be sent: ${r.error}`);
        if (old) await query(`UPDATE backup_places SET status = 'REMOVED', removed_by = $2, removed_at = NOW(), reason = 'Other addresses were asked for' WHERE id = $1`, [old.id, user.id]);
        p = (await query(`INSERT INTO backup_places (kind, account, status, tested_at, asked_by, asked_at, created_by) VALUES ('EMAIL', $1, 'WAITING', NOW(), $2, NOW(), $2) RETURNING *`, [list.join(', '), user.id])).rows[0];
    } else {
        p = (await query(`SELECT * FROM backup_places WHERE kind = $1 AND status IN ${LIVE}`, [K])).rows[0];
        if (!p) throw createError.badRequest(`Sign in at ${k.label} first.`);
        if (p.status === 'APPROVED' || p.status === 'WAITING') throw createError.badRequest(p.status === 'WAITING' ? 'A Director was already asked.' : 'This place is already approved.');
        const name = String(folder || '').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
        if (name.length < 3) throw createError.badRequest('Give the folder a name.');
        try {
            const c = connectionOf(p); const t = await k.pass(P.keysOf(K), c); await keepConnection(p.id, c);
            const ref = await k.folder(t, c, name, p.folder === name ? p.folder_ref : null);
            const dir = path.join(require('./composeBackup').HOME, 'try'); fs.mkdirSync(dir, { recursive: true });
            const f = path.join(dir, `test-${p.id}.txt`); const words = `Test of the backups, ${new Date().toISOString()}. This file is removed again.`; fs.writeFileSync(f, words);
            const id = await k.send(t, c, ref, f, 'Test of the backups.txt', Buffer.byteLength(words));
            const back = await P.readBack(K, c, id); const own = await require('./composeBackup').fileSha(f); fs.rmSync(f, { force: true });
            await k.remove(t, c, id);
            if (back.sha256 !== own) throw new P.PlaceError(`${k.label} gave back another file than the one sent.`);
            await query(`UPDATE backup_places SET folder = $2, folder_ref = $3, tested_at = NOW(), status = 'WAITING', asked_by = $4, asked_at = NOW(), decided_by = NULL, decided_at = NULL, reason = NULL, last_error = NULL WHERE id = $1`, [p.id, name, ref, user.id]);
        } catch (e) {
            if (!(e instanceof P.PlaceError)) throw e;
            await query(`UPDATE backup_places SET last_error = $2, status = CASE WHEN $3::boolean THEN 'BROKEN' ELSE status END WHERE id = $1`, [p.id, e.message, e.broken]);
            throw createError.badRequest(`The test did not work. ${e.message}`);
        }
    }
    log(user, ACTIONS.BACKUP_PLACE_CHANGED, `Asked a Director to approve ${k.label} (${p.account})`, p.id);
    const dirs = (await officers(['Director'])).filter((d) => d.id !== user.id);
    await tell(dirs, `Backups to ${k.label}: please approve`, `${user.first_name} ${user.last_name} asks to send the backups to ${k.label} (${p.account}). Nothing leaves the system before a Director approves.`, `${LINK}/approve/${p.id}`, 'BACKUP_APPROVAL');
    return dirs.length ? 'The test worked. A Director is asked to approve.' : 'The test worked. No other Director is active, so nobody can approve it yet.';
};
const decidePlace = async (id, { approve, reason }, user) => {
    await need();
    if (!isDirector(user)) throw createError.forbidden('A Director approves where the backups go.');
    const p = await placeRow(id);
    if (p.status !== 'WAITING') throw createError.badRequest('Nothing is waiting here.');
    await require('../personalAccessService').assertActionAllowed(user.id, 'APPROVE_BACKUP_PLACES');
    if (p.asked_by === user.id) throw createError.forbidden('You asked for this place, so another Director must approve it.');
    const why = String(reason || '').trim();
    if (!approve && why.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    await query(`UPDATE backup_places SET status = $2::varchar, decided_by = $3, decided_at = NOW(), reason = $4, connection = CASE WHEN $2::varchar = 'DECLINED' THEN NULL ELSE connection END WHERE id = $1`, [id, approve ? 'APPROVED' : 'DECLINED', user.id, why || null]);
    const k = P.of(p.kind);
    log(user, ACTIONS.BACKUP_PLACE_DECIDED, `${approve ? 'Approved' : 'Declined'} ${k.label} (${p.account}) for the backups${why ? `: ${why}` : ''}`, p.id);
    if (approve) await query('UPDATE backup_settings SET no_place_told_at = NULL WHERE id = 1');
    const asked = (await query('SELECT id, email, first_name FROM users WHERE id = $1', [p.asked_by])).rows;
    await tell(asked, `${k.label} was ${approve ? 'approved' : 'declined'}`, approve ? `${user.first_name} ${user.last_name} approved it. The next backup goes there too.` : `${user.first_name} ${user.last_name} declined it: ${why}`, LINK, 'BACKUP_APPROVAL');
};
const removePlace = async (id, { reason }, user) => {
    await need(); onlyAdmin(user);
    const p = await placeRow(id); const why = String(reason || '').trim();
    if (why.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    if (p.status === 'APPROVED' && Number((await query(`SELECT COUNT(*) AS n FROM backup_places WHERE status = 'APPROVED'`)).rows[0].n) <= 1) throw createError.badRequest('This is the only place. The company needs at least one, so connect another one first.');
    await query(`UPDATE backup_places SET status = 'REMOVED', connection = NULL, removed_by = $2, removed_at = NOW(), reason = $3 WHERE id = $1`, [id, user.id, why]);
    await query(`UPDATE backup_deliveries SET status = 'FAILED', next_try_at = NULL, error = 'The place was taken off' WHERE place_id = $1 AND status = 'WAITING'`, [id]);
    const k = P.of(p.kind); log(user, ACTIONS.BACKUP_PLACE_CHANGED, `${k.label} (${p.account}) taken off: ${why}`, id);
    tell((await officers()).filter((o) => o.id !== user.id), `Backups no longer go to ${k.label}`, `${user.first_name} ${user.last_name} took it off: ${why}. The copies already there stay.`, LINK, 'BACKUP_APPROVAL').catch(() => {});
};

// ---- how often ------------------------------------------------------------
const saveSettings = async (b, user) => {
    await need(); onlyAdmin(user);
    const every = String(b.every || ''); const day = Number(b.on_day); const time = String(b.at_time || '').slice(0, 5);
    if (!['DAY', 'WEEK', 'MONTH', 'QUARTER'].includes(every)) throw createError.badRequest('Choose how often.');
    if (!Number.isInteger(day) || day < 0 || day > (every === 'WEEK' ? 6 : 28)) throw createError.badRequest('Choose the day.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw createError.badRequest('Enter the hour, for example 02:00.');
    const keep = b.keep_last === null || b.keep_last === '' ? null : Number(b.keep_last);
    if (keep !== null && (!Number.isInteger(keep) || keep < 2 || keep > 366)) throw createError.badRequest('Keep at least 2, or all of them.');
    const months = Number(b.prove_months || 2); if (!Number.isInteger(months) || months < 1 || months > 12) throw createError.badRequest('The password is asked every 1 to 12 months.');
    const code = String(b.code || '').trim().toUpperCase(); if (code && !/^[A-Z0-9]{1,8}$/.test(code)) throw createError.badRequest('The company code has 1 to 8 letters or numbers.');
    const next = W.nextAfter({ every, on_day: day, at_time: time });
    await query(`UPDATE backup_settings SET every = $1, on_day = $2, at_time = $3, keep_last = $4, prove_months = $5, code = $6, next_at = $7, updated_by = $8, updated_at = NOW() WHERE id = 1`, [every, day, time, keep, months, code || null, next, user.id]);
    log(user, ACTIONS.BACKUP_SETTINGS_CHANGED, `Backups: ${every}, day ${day}, ${time}, ${keep ? `the last ${keep} kept` : 'all kept'}`);
};

// ---- making one -----------------------------------------------------------
let running = null;
const holdLock = async () => { // one backup at a time, also when the server runs twice
    const c = await pool.connect();
    const ok = (await c.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])).rows[0].ok;
    if (!ok) { c.release(); return null; }
    return async () => { await c.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {}); c.release(); };
};
const start = async ({ user = null, why = null, places = null } = {}) => {
    await need();
    if (user) onlyAdmin(user);
    if (await copy.quiet()) throw createError.badRequest('This system is a copy made from a backup. It makes no backups.');
    const p = await currentPassword();
    if (!p) throw createError.badRequest('Set the backup password first.');
    if (!p.text) throw createError.badRequest('The backup password can no longer be read, because the secret of the server was changed. Set it again.');
    let to = (await query(`SELECT * FROM backup_places WHERE status = 'APPROVED' ORDER BY id`)).rows;
    if (Array.isArray(places) && places.length) to = to.filter((x) => places.map(Number).includes(x.id));
    if (!to.length) throw createError.badRequest('No approved place is chosen. A backup needs at least one.');
    const free = await holdLock(); if (!free) throw createError.badRequest('A backup is being made at this moment.');
    let b;
    try {
        b = (await query(`WITH n AS (UPDATE backup_settings SET last_no = GREATEST(last_no, COALESCE((SELECT MAX(no) FROM backups), 0)) + 1 WHERE id = 1 RETURNING last_no)
            INSERT INTO backups (no, made_by, why, password_no) SELECT last_no, $1, $2, $3 FROM n RETURNING *`, [user?.id || null, why ? String(why).trim().slice(0, 300) || null : null, p.no])).rows[0];
        if (user) log(user, ACTIONS.BACKUP_MADE, `Started backup ${b.no}${b.why ? `: ${b.why}` : ''}`, b.id);
    } catch (e) { await free(); throw e; }
    running = work(b, p, to).catch((e) => logger.error(`Backup ${b.no} failed`, { error: e.message, stack: e.stack })).finally(async () => { running = null; await free(); });
    return { id: b.id, no: b.no };
};
const work = async (b, p, to) => {
    const step = (n) => pool.query('UPDATE backups SET step = $2 WHERE id = $1', [b.id, n]); // not `query`: making it reads on a read-only connection
    let r;
    try {
        const s = await settings();
        const company = (await query('SELECT company_name FROM company_settings WHERE id = 1')).rows[0]?.company_name || 'Company';
        r = await require('./composeBackup').make({ no: b.no, code: await codeOf(s), company, password: p.text, passwordNo: p.no, onStep: step, onlyRecords: to.some((x) => x.kind === 'EMAIL') });
    } catch (e) {
        await query(`UPDATE backups SET status = 'FAILED', error = $2, finished_at = NOW() WHERE id = $1`, [b.id, String(e.message).slice(0, 500)]);
        await problem(b.id); throw e;
    }
    await query(`UPDATE backups SET file_name = $2, from_date = $3, to_date = $4, size_bytes = $5, records_bytes = $6, sha256 = $7, records_sha256 = $8, system_version = $9, totals = $10, parts = $11, warnings = $12, step = 4 WHERE id = $1`,
        [b.id, r.fileName, r.from, r.to, r.bytes, r.records?.bytes || null, r.sha256, r.records?.sha256 || null, r.version, JSON.stringify(r.totals), JSON.stringify(r.parts), JSON.stringify(r.warnings)]);
    for (const x of to) await query(`INSERT INTO backup_deliveries (backup_id, place_id, whole) VALUES ($1, $2, $3)`, [b.id, x.id, x.kind !== 'EMAIL' || r.bytes <= P.EMAIL_LIMIT]);
    const list = (await query('SELECT id FROM backup_deliveries WHERE backup_id = $1 ORDER BY id', [b.id])).rows;
    for (const d of list) await deliver(d.id);
    await finish(b.id);
    await archiveSheet(b.id); // after the sending, so the list says where each one arrived
};

// ---- sending --------------------------------------------------------------
const workFile = (b, whole) => path.join(require('./composeBackup').HOME, String(b.no), whole ? b.file_name : b.file_name.replace(/\.zip$/, ' records only.zip'));
const deliver = async (id) => {
    const d = (await query(`SELECT d.*, p.kind, p.account, p.folder, p.folder_ref, p.connection, p.status AS place_status FROM backup_deliveries d JOIN backup_places p ON p.id = d.place_id WHERE d.id = $1`, [id])).rows[0];
    if (!d || d.status !== 'WAITING') return;
    const b = (await query('SELECT * FROM backups WHERE id = $1', [d.backup_id])).rows[0];
    const k = P.of(d.kind); const tries = d.tries + 1; const file = workFile(b, d.whole); const sum = d.whole ? b.sha256 : b.records_sha256;
    await query('UPDATE backup_deliveries SET tries = $2, tried_at = tried_at || NOW(), next_try_at = NULL WHERE id = $1', [id, tries]);
    try {
        if (d.place_status !== 'APPROVED') throw new P.PlaceError(`${k.label} is not connected.`, true);
        if (!fs.existsSync(file)) await fetchAgain(b, d.whole, file, sum);
        const size = fs.statSync(file).size; let ref = null;
        if (d.kind === 'EMAIL') {
            if (size > P.EMAIL_LIMIT) throw new P.PlaceError('Even the records alone are too big for an email.', true);
            const { sendEmail } = require('../../config/email');
            const r = await sendEmail({ to: d.account, subject: `Backup ${b.no}, ${b.from_date ? `records to ${W.kampala(b.started_at)}` : ''}`, attachments: [{ filename: path.basename(file), path: file }],
                html: await wrapEmail(`<h2 style="margin-top:0;">Backup ${b.no}</h2><p>${d.whole ? 'The whole backup is attached.' : 'The records are attached, without the documents, because the whole backup is too big for an email.'} It is locked with backup password number ${b.password_no}.</p><p>Keep this email. Windows cannot open the file by itself; use the free program 7-Zip.</p>`) });
            if (!r.success) throw new P.PlaceError(`The email could not be sent: ${r.error}`);
            await query(`UPDATE backup_deliveries SET status = 'ARRIVED', arrived_at = NOW(), error = NULL WHERE id = $1`, [id]);
        } else {
            const c = connectionOf(d); const t = await k.pass(P.keysOf(d.kind), c); await keepConnection(d.place_id, c);
            const folder = await k.folder(t, c, d.folder, d.folder_ref);
            if (folder !== d.folder_ref) await query('UPDATE backup_places SET folder_ref = $2 WHERE id = $1', [d.place_id, folder]);
            ref = await k.send(t, c, folder, file, path.basename(file), size);
            if ((await query(`SELECT status FROM backups WHERE id = $1`, [b.id])).rows[0].status === 'RUNNING') await query('UPDATE backups SET step = 5 WHERE id = $1', [b.id]);
            const back = await P.readBack(d.kind, c, ref);
            if (back.sha256 !== sum) { await k.remove(await k.pass(P.keysOf(d.kind), c), c, ref).catch(() => {}); throw new P.PlaceError(`The copy in ${k.label} was damaged on the way and was removed.`); }
            await query(`UPDATE backup_deliveries SET status = 'ARRIVED', arrived_at = NOW(), checked_at = NOW(), remote_ref = $2, error = NULL WHERE id = $1`, [id, ref]);
            await query('UPDATE backup_places SET last_error = NULL WHERE id = $1', [d.place_id]);
            await cleanUp(d.place_id).catch((e) => logger.warn(`Backups: older ones in ${k.label} could not be removed: ${e.message}`));
        }
    } catch (e) {
        const broken = e instanceof P.PlaceError && e.broken; const again = !broken && tries <= TRY_AGAIN.length;
        if (!(e instanceof P.PlaceError)) logger.error(`Backup ${b.no} to ${k.label}`, { error: e.message, stack: e.stack });
        await query(`UPDATE backup_deliveries SET status = $2::varchar, error = $3, next_try_at = CASE WHEN $2::varchar = 'WAITING' THEN NOW() + ($4 || ' hours')::interval END WHERE id = $1`, [id, again ? 'WAITING' : 'FAILED', String(e.message).slice(0, 400), String(TRY_AGAIN[tries - 1] || 0)]);
        await query(`UPDATE backup_places SET last_error = $2, status = CASE WHEN $3::boolean AND status = 'APPROVED' AND kind <> 'EMAIL' THEN 'BROKEN' ELSE status END WHERE id = $1`, [d.place_id, String(e.message).slice(0, 400), broken]);
    }
};
// The working file is gone (the server was restarted): take it from a place it reached
const fetchAgain = async (b, whole, file, sum) => {
    const from = (await query(`SELECT d.remote_ref, p.* FROM backup_deliveries d JOIN backup_places p ON p.id = d.place_id WHERE d.backup_id = $1 AND d.whole = $2 AND d.status = 'ARRIVED' AND d.remote_ref IS NOT NULL AND p.status = 'APPROVED'`, [b.id, whole])).rows;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const p of from) { try { const r = await P.readBack(p.kind, connectionOf(p), p.remote_ref, file); if (r.sha256 === sum) return; } catch (_) { /* the next place */ } }
    fs.rmSync(file, { force: true });
    throw new P.PlaceError('The file is no longer on the server and is in no other place. Please make a new backup.', false);
};
const finish = async (id) => {
    const d = (await query(`SELECT COUNT(*) FILTER (WHERE status IN ('ARRIVED', 'REMOVED'))::int AS ok, COUNT(*) FILTER (WHERE status = 'WAITING')::int AS wait, COUNT(*)::int AS n FROM backup_deliveries WHERE backup_id = $1`, [id])).rows[0];
    const status = d.ok === d.n ? 'COMPLETE' : d.ok || d.wait ? 'PARTLY' : 'FAILED';
    const b = (await query(`UPDATE backups SET status = $2::varchar, finished_at = COALESCE(finished_at, NOW()), told_at = CASE WHEN $2::varchar = 'COMPLETE' THEN NULL ELSE told_at END WHERE id = $1 RETURNING *`, [id, status])).rows[0];
    if (!d.wait) { if (status === 'COMPLETE') fs.rmSync(path.join(require('./composeBackup').HOME, String(b.no)), { recursive: true, force: true }); else await problem(id); }
    if (status === 'COMPLETE' && b.made_by) await notifyMany((await query('SELECT id, email FROM users WHERE id = $1', [b.made_by])).rows, 'BACKUP_DONE', () => ({ title: `Backup ${b.no} is complete`, body: 'It arrived in every place and each copy was read back.', link: `${LINK}/${b.id}`, module: 'SYSTEM' }));
};
const problem = async (id) => {
    const b = (await query('SELECT * FROM backups WHERE id = $1', [id])).rows[0]; if (b.told_at) return;
    await query('UPDATE backups SET told_at = NOW() WHERE id = $1', [id]);
    const bad = (await query(`SELECT p.kind, d.error FROM backup_deliveries d JOIN backup_places p ON p.id = d.place_id WHERE d.backup_id = $1 AND d.status = 'FAILED'`, [id])).rows;
    const words = b.status === 'FAILED' && !bad.length ? `It could not be made: ${b.error}` : `It did not reach ${bad.map((x) => `${P.of(x.kind).label} (${String(x.error).replace(/\.$/, "")})`).join('; ')}.`;
    await tell(await officers(), b.status === 'FAILED' ? `Backup ${b.no} failed` : `Backup ${b.no} is missing in ${bad.length === 1 ? 'one place' : `${bad.length} places`}`, `${words} The records in the system are not affected.`, `${LINK}/${b.id}`);
};
const cleanUp = async (placeId) => {
    const { keep_last: keep } = await settings(); if (!keep) return;
    const old = (await query(`SELECT d.id, d.remote_ref, p.* , d.id AS did, b.no FROM backup_deliveries d JOIN backups b ON b.id = d.backup_id JOIN backup_places p ON p.id = d.place_id WHERE d.place_id = $1 AND d.status = 'ARRIVED' AND p.kind <> 'EMAIL' ORDER BY b.no DESC OFFSET $2`, [placeId, keep])).rows;
    for (const o of old) {
        const c = connectionOf(o); const k = P.of(o.kind); await k.remove(await k.pass(P.keysOf(o.kind), c), c, o.remote_ref); await keepConnection(placeId, c);
        await query(`UPDATE backup_deliveries SET status = 'REMOVED', removed_at = NOW() WHERE id = $1`, [o.did]);
    }
};
const sendAgain = async (id, user) => {
    await need(); onlyAdmin(user);
    if (running) throw createError.badRequest('A backup is being made at this moment.');
    const b = (await query('SELECT * FROM backups WHERE id = $1', [id])).rows[0]; if (!b) throw createError.notFound('Backup not found.');
    if (!b.sha256) throw createError.badRequest('This backup was never finished. Please make a new one.');
    const d = (await query(`UPDATE backup_deliveries d SET status = 'WAITING', tries = 0, next_try_at = NOW() FROM backup_places p WHERE p.id = d.place_id AND d.backup_id = $1 AND (d.status = 'FAILED' OR d.status = 'WAITING') AND p.status = 'APPROVED' RETURNING d.id`, [id])).rows;
    if (!d.length) throw createError.badRequest('Nothing can be sent again: the place is not connected or was taken off.');
    const free = await holdLock(); if (!free) throw createError.badRequest('A backup is being sent at this moment.');
    await query('UPDATE backups SET told_at = NULL WHERE id = $1', [id]);
    log(user, ACTIONS.BACKUP_MADE, `Sent backup ${b.no} again`, b.id);
    running = (async () => { for (const x of d) await deliver(x.id); await finish(id); })().catch((e) => logger.error('Backup sent again', { error: e.message })).finally(async () => { running = null; await free(); });
};
const download = async (id, user) => {
    await need();
    const b = (await query('SELECT * FROM backups WHERE id = $1', [id])).rows[0]; if (!b) throw createError.notFound('Backup not found.');
    const from = (await query(`SELECT d.remote_ref, p.* FROM backup_deliveries d JOIN backup_places p ON p.id = d.place_id WHERE d.backup_id = $1 AND d.status = 'ARRIVED' AND d.remote_ref IS NOT NULL AND p.status = 'APPROVED'`, [id])).rows;
    if (!from.length) throw createError.badRequest('No connected place holds this backup. Look in the mailbox it was sent to.');
    let r = null; let last = null;
    for (const p of from) { try { const k = P.of(p.kind); const c = connectionOf(p); const t = await k.pass(P.keysOf(p.kind), c); await keepConnection(p.id, c); r = await k.read(t, c, p.remote_ref); break; } catch (e) { last = e; } }
    if (!r) throw createError.badRequest(last.message);
    log(user, ACTIONS.BACKUP_DOWNLOADED, `Downloaded backup ${b.no}`, b.id);
    tell((await officers()).filter((o) => o.id !== user.id), `Backup ${b.no} was downloaded`, `${user.first_name} ${user.last_name} downloaded it on ${when(new Date())}. It can be opened only with the backup password.`, `${LINK}/${b.id}`, 'BACKUP_APPROVAL').catch(() => {});
    return { body: r.body, name: b.file_name, bytes: b.size_bytes };
};

// ---- what the pages show ----------------------------------------------------
const SHOWN = `b.id, b.no, b.file_name, b.from_date::text AS from_date, b.to_date::text AS to_date, b.status, b.step, b.size_bytes::float8 AS size_bytes, b.password_no, b.why, b.error, b.started_at, b.finished_at, m.first_name || ' ' || m.last_name AS made_by_name,
    COALESCE((SELECT json_agg(json_build_object('id', d.id, 'kind', p.kind, 'whole', d.whole, 'status', d.status, 'tried_at', d.tried_at, 'next_try_at', d.next_try_at, 'arrived_at', d.arrived_at, 'checked', d.checked_at IS NOT NULL, 'error', d.error, 'here', d.remote_ref IS NOT NULL AND p.status = 'APPROVED') ORDER BY d.id) FROM backup_deliveries d JOIN backup_places p ON p.id = d.place_id WHERE d.backup_id = b.id), '[]') AS places`;
const named = (b) => ({ ...b, places: b.places.map((p) => ({ ...p, label: P.of(p.kind).label })) });
const provenDue = (k, s, no) => !no ? false : k.proved_no !== no || !k.proved_at || W.addMonths(k.proved_at, s.prove_months) <= new Date();
const placesView = async () => {
    const rows = (await query(`SELECT p.id, p.kind, p.account, p.folder, p.status, p.tested_at, p.asked_at, p.asked_by, p.decided_at, p.reason, p.last_error, a.first_name || ' ' || a.last_name AS asked_by_name, x.first_name || ' ' || x.last_name AS decided_by_name FROM backup_places p LEFT JOIN users a ON a.id = p.asked_by LEFT JOIN users x ON x.id = p.decided_by WHERE p.status <> 'REMOVED' ORDER BY p.id DESC`)).rows;
    return P.ORDER.map((kind) => { const k = P.of(kind); const p = rows.find((r) => r.kind === kind && r.status !== 'DECLINED') || rows.find((r) => r.kind === kind) || null; return { kind, label: k.label, sees: k.sees, whole_account: !!k.wholeAccount, prepared: P.prepared(kind), place: p }; });
};
const view = async (user) => {
    await need();
    const s = await settings(); const p = await currentPassword();
    if (!s.next_at) { s.next_at = W.nextAfter(s); await query('UPDATE backup_settings SET next_at = $1 WHERE id = 1', [s.next_at]); }
    const keepers = (await query(`SELECT k.*, u.first_name || ' ' || u.last_name AS name, ARRAY(SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND ur.revoked_at IS NULL AND r.name IN ('Admin', 'Director') ORDER BY 1) AS roles FROM backup_keepers k JOIN users u ON u.id = k.user_id ORDER BY k.added_at`)).rows;
    const mine = keepers.find((k) => k.user_id === user.id);
    const places = await placesView(); const approved = places.filter((x) => x.place?.status === 'APPROVED');
    const list = (await query(`SELECT ${SHOWN} FROM backups b LEFT JOIN users m ON m.id = b.made_by ORDER BY b.no DESC LIMIT 60`)).rows.map(named);
    const test = (await query(`SELECT happened_on::text AS happened_on, note FROM system_backup_notes WHERE kind = 'RESTORED' ORDER BY happened_on DESC, id DESC LIMIT 1`)).rows[0] || null;
    return {
        admin: isAdmin(user), director: isDirector(user), me: user.id, code: await codeOf(s),
        settings: { every: s.every, on_day: s.on_day, at_time: s.at_time.slice(0, 5), keep_last: s.keep_last, prove_months: s.prove_months, code: s.code, next_at: s.next_at, next: W.nextOnes(s) },
        password: p ? { no: p.no, made_at: p.made_at, readable: !!p.text } : null,
        keepers: keepers.map((k) => ({ user_id: k.user_id, name: k.name, roles: k.roles, where_kept: k.where_kept, has_it: !!p && k.proved_no === p.no, proved_at: k.proved_at, due: provenDue(k, s, p?.no), sheet_at: k.sheet_at, sheet_old: !!p && (k.sheet_no || 0) < p.no })),
        need_director: !keepers.some((k) => k.roles.includes('Director')), i_keep: !!mine,
        can_keep: isAdmin(user) ? (await query(`SELECT DISTINCT u.id, u.first_name || ' ' || u.last_name AS name, string_agg(r.name, ', ' ORDER BY r.name) AS roles FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id WHERE u.is_active AND r.name IN ('Admin', 'Director') AND NOT EXISTS (SELECT 1 FROM backup_keepers k WHERE k.user_id = u.id) GROUP BY u.id ORDER BY 2`)).rows : [],
        sheets: mine ? (await query(`SELECT s.id, s.made_at, s.password_no, b.no FROM backup_password_sheets s LEFT JOIN backups b ON b.id = s.backup_id ORDER BY s.id DESC LIMIT 24`)).rows : [],
        places, approved: approved.length, running: list.find((b) => b.status === 'RUNNING') || null, last: list.find((b) => b.status !== 'RUNNING') || null, last_complete: list.find((b) => b.status === 'COMPLETE') || null, backups: list,
        test, test_due: !test || (Date.now() - new Date(`${test.happened_on}T12:00:00Z`)) / 86400000 > 365,
    };
};
const one = async (id) => {
    await need();
    const b = (await query(`SELECT ${SHOWN}, b.totals, b.parts, b.warnings, b.sha256, b.system_version FROM backups b LEFT JOIN users m ON m.id = b.made_by WHERE b.id = $1`, [id])).rows[0];
    if (!b) throw createError.notFound('Backup not found.');
    const { show } = require('./figures');
    return { ...named(b), figures: (b.totals || []).map((f) => ({ label: f.label, shown: show(f) })), totals: undefined };
};
const oneplace = async (id) => {
    await need();
    const p = (await query(`SELECT p.id, p.kind, p.account, p.folder, p.status, p.tested_at, p.asked_at, p.asked_by, p.decided_at, p.reason, a.first_name || ' ' || a.last_name AS asked_by_name, x.first_name || ' ' || x.last_name AS decided_by_name FROM backup_places p LEFT JOIN users a ON a.id = p.asked_by LEFT JOIN users x ON x.id = p.decided_by WHERE p.id = $1`, [id])).rows[0];
    if (!p) throw createError.notFound('This place is not known.');
    const s = await settings(); const n = (await query(`SELECT COUNT(*)::int AS n FROM users u WHERE u.is_active AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.revoked_at IS NULL)`)).rows[0].n;
    return { ...p, label: P.of(p.kind).label, sees: P.of(p.kind).sees, members: n, every: s.every, keep_last: s.keep_last };
};
// For To do: what waits for this person
const waiting = async (user) => {
    if (!(await ready()) || await copy.quiet() || !(isAdmin(user) || isDirector(user))) return [];
    const out = []; const s = await settings(); const p = await currentPassword();
    if (isDirector(user)) for (const x of (await query(`SELECT p.id, p.kind, p.asked_at, u.first_name || ' ' || u.last_name AS by FROM backup_places p LEFT JOIN users u ON u.id = p.asked_by WHERE p.status = 'WAITING' AND p.asked_by <> $1`, [user.id])).rows) out.push({ key: `place-${x.id}`, tint: 'blue', title: `Approve: backups to ${P.of(x.kind).label}`, sub: `Asked by ${x.by}`, action: 'Review', to: `${LINK}/approve/${x.id}`, date: x.asked_at });
    const k = (await query('SELECT * FROM backup_keepers WHERE user_id = $1', [user.id])).rows[0];
    if (k && p?.text && provenDue(k, s, p.no)) out.push({ key: 'backup-prove', mine: true, tint: 'warn', title: k.proved_no === p.no ? 'Prove that you still know the backup password' : `Type backup password number ${p.no} once`, sub: k.proved_no === p.no ? `Asked every ${s.prove_months} months` : 'It shows that you have it', action: 'Type it', to: `${LINK}/password` });
    if (k && p && (k.sheet_no || 0) < p.no) out.push({ key: 'backup-sheet', mine: true, tint: 'warn', title: 'Download the list of backup passwords', sub: 'Keep it outside the system, not beside the backups', action: 'Open', to: `${LINK}/password` });
    if (isAdmin(user)) {
        const n = Number((await query(`SELECT COUNT(*) AS n FROM backup_places WHERE status = 'APPROVED'`)).rows[0].n);
        const w = Number((await query(`SELECT COUNT(*) AS n FROM backup_places WHERE status = 'WAITING'`)).rows[0].n);
        if (!p || !p.text) out.push({ key: 'backup-password', tint: 'red', title: 'Set the backup password', sub: 'No backup can be made without it', action: 'Set it', to: `${LINK}/password` });
        if (!n && !w) out.push({ key: 'backup-place', tint: 'red', title: 'Connect a place for the backups', sub: 'The company needs at least one', action: 'Connect', to: `${LINK}/places` });
        for (const x of (await query(`SELECT kind FROM backup_places WHERE status = 'BROKEN'`)).rows) out.push({ key: `broken-${x.kind}`, tint: 'red', title: `Connect ${P.of(x.kind).label} again`, sub: 'It no longer accepts the backups', action: 'Connect', to: `${LINK}/connect/${x.kind.toLowerCase()}` });
        const last = (await query(`SELECT b.id, b.no, b.status FROM backups b WHERE b.status <> 'RUNNING' ORDER BY b.no DESC LIMIT 1`)).rows[0];
        if (last && last.status !== 'COMPLETE') out.push({ key: `backup-${last.id}`, tint: last.status === 'FAILED' ? 'red' : 'warn', title: last.status === 'FAILED' ? `Backup ${last.no} failed` : `Backup ${last.no} is missing in a place`, sub: 'See what happened and what to do', action: 'Open', to: `${LINK}/${last.id}` });
    }
    return out;
};
// For the monthly report and System health
const summary = async () => {
    if (!(await ready())) return null;
    const last = (await query(`SELECT no, started_at, status FROM backups WHERE status = 'COMPLETE' ORDER BY no DESC LIMIT 1`)).rows[0] || null;
    const n = Number((await query(`SELECT COUNT(*) AS n FROM backup_places WHERE status = 'APPROVED'`)).rows[0].n);
    const s = await settings();
    return { last, places: n, next_at: s.next_at, words: last ? `The last complete backup is number ${last.no} of ${when(last.started_at)}, in ${n} place${n === 1 ? '' : 's'}.` : 'No backup of the company is complete yet.' };
};

// ---- every five minutes -----------------------------------------------------
let first = true;
const tick = async () => {
    if (!(await ready()) || running || await copy.quiet()) return;
    if (first) { // a backup cut off by a restart of the server
        const free = await holdLock();
        if (free) { try { for (const b of (await query(`UPDATE backups SET status = 'FAILED', error = 'The server was restarted while the backup was made', finished_at = NOW() WHERE status = 'RUNNING' AND sha256 IS NULL RETURNING id`)).rows) await problem(b.id); for (const b of (await query(`SELECT id FROM backups WHERE status = 'RUNNING'`)).rows) { await query(`UPDATE backup_deliveries SET next_try_at = NOW() WHERE backup_id = $1 AND status = 'WAITING'`, [b.id]); await finish(b.id); } } finally { await free(); } first = false; }
    }
    const s = await settings(); const now = new Date();
    if (!s.next_at) await query('UPDATE backup_settings SET next_at = $1 WHERE id = 1', [W.nextAfter(s)]);
    const places = Number((await query(`SELECT COUNT(*) AS n FROM backup_places WHERE status = 'APPROVED'`)).rows[0].n);
    if (!places && (!s.no_place_told_at || now - new Date(s.no_place_told_at) > 7 * 86400000)) {
        await query('UPDATE backup_settings SET no_place_told_at = NOW() WHERE id = 1');
        await tell(await officers(), 'The company has no place for its backups', 'At least one is needed: Google Drive, OneDrive, Dropbox, pCloud or an email address. The Admin connects it and a Director approves it.', `${LINK}/places`);
    }
    if (s.next_at && new Date(s.next_at) <= now) {
        // only one server takes it, also when two run for a moment
        const mine = (await query('UPDATE backup_settings SET next_at = $1 WHERE id = 1 AND next_at <= NOW() RETURNING 1 AS ok', [W.nextAfter(s, now)])).rows[0]; if (!mine) return;
        try { await start({}); return; } catch (e) { if (places) await tell(await officers(), 'The planned backup was not made', e.message); logger.warn(`Planned backup: ${e.message}`); }
    }
    const due = (await query(`SELECT id, backup_id FROM backup_deliveries WHERE status = 'WAITING' AND next_try_at <= NOW() ORDER BY id`)).rows;
    if (due.length && !running) {
        const free = await holdLock(); if (!free) return;
        running = (async () => { for (const d of due) await deliver(d.id); for (const b of new Set(due.map((d) => d.backup_id))) await finish(b); })().catch((e) => logger.error('Backups: trying again', { error: e.message })).finally(async () => { running = null; await free(); });
        return;
    }
    const p = await currentPassword();
    if (p?.text) for (const k of (await query(`SELECT k.*, u.email, u.first_name, u.id FROM backup_keepers k JOIN users u ON u.id = k.user_id WHERE u.is_active AND (k.reminded_at IS NULL OR k.reminded_at < NOW() - INTERVAL '14 days') AND k.added_at < NOW() - INTERVAL '1 day'`)).rows) if (provenDue(k, s, p.no)) {
        await query('UPDATE backup_keepers SET reminded_at = NOW() WHERE user_id = $1', [k.user_id]);
        await tell([k], 'Do you still know the backup password?', `Please type it once under Backups. If it is lost, no backup can be opened by anyone. It is asked every ${s.prove_months} months.`, `${LINK}/password`, 'BACKUP_PASSWORD');
    }
};
const busy = () => running;

module.exports = { ready, view, one, oneplace, waiting, summary, setPassword, prove, setKeeper, dropKeeper, openSheet, startConnect, finishConnect, askForPlace, decidePlace, removePlace, saveSettings, start, sendAgain, download, tick, busy };
