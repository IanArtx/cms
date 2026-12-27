// ============================================================
// PUTTING A BACKUP BACK (v1.102.0) — the page /put-back
//
//   • Only into a new, empty system: no transactions, no documents, at most
//     two accounts, and an empty file store. Never over records in use.
//   • Only with the key PUT_BACK_KEY, a setting of the server that the
//     person who sets up the new system chooses. There is no account to
//     sign in with yet, and afterwards the accounts are those of the backup.
//   • Everything happens in one step of the database: open the file, check
//     every part, load every table, read every table again and compare it
//     with the file, work out the figures again and compare them. If one
//     thing differs, nothing is kept.
//   • A file "records only" (from an email) works too: all records, figures
//     and documents the system made itself come back, uploaded files do not.
//   • TEST: a copy to look at. REAL: becomes the company's system once the
//     emails to set a new password are sent.
// ============================================================
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { Readable, Writable } = require('stream');
const { pool, onOneConnection, query } = require('../../config/database');
const { createError } = require('../../utils/errors');
const logger = require('../../config/logger');
const storage = require('../storageService');
const copy = require('../systemCopyService');
const T = require('./tables');
const { figures, show } = require('./figures');
const { HOME, FORMAT, zip } = require('./composeBackup');

const DIR = path.join(HOME, 'put-back');
const UPLOAD = path.join(DIR, 'upload.zip');
const STEPS = ['Open the file', 'Check every part', 'Put the records back', 'Put the documents back', 'Work out the figures again and compare'];
let run = null; // { step, done, error, result }

class Stop extends Error {}
const wrong = { n: 0, from: 0 };
const keySet = () => String(process.env.PUT_BACK_KEY || '').length >= 16;
const checkKey = (given) => {
    if (!keySet()) throw createError.forbidden('PUT_BACK_KEY is not set on this server (at least 16 characters).');
    if (Date.now() - wrong.from > 15 * 60000) { wrong.n = 0; wrong.from = Date.now(); }
    if (wrong.n >= 10) throw createError.forbidden('Too many wrong keys. Please wait 15 minutes.');
    if (!require('./locks').same(process.env.PUT_BACK_KEY, String(given || ''))) { wrong.n += 1; throw createError.forbidden('This is not the key of this server.'); }
};
const inUse = async () => {
    const n = (await query(`SELECT (SELECT COUNT(*) FROM transactions)::int AS t, (SELECT COUNT(*) FROM documents)::int AS d, (SELECT COUNT(*) FROM users)::int AS u, (SELECT COUNT(*) FROM shareholder_contributions)::int AS c, (SELECT COUNT(*) FROM backups)::int AS b`)).rows[0];
    if (n.t || n.c) return 'This system already holds money records.';
    if (n.d) return 'This system already holds documents.';
    if (n.u > 2) return 'This system already has members.';
    if (n.b) return 'This system has already made backups.';
    if ((await storage.listKeys('')).some((k) => !/(^|\/)\.gitkeep$/.test(k))) return 'The file store of this system is not empty. A new system needs a store (bucket or folder) of its own, so that no file of another system can be changed.';
    return null;
};
const status = async () => {
    const c = await copy.get(); const why = c ? null : await inUse();
    return { possible: !c && !why && keySet(), empty: !why && !c, why, key_set: keySet(), copy: c, company: (await query('SELECT company_name FROM company_settings WHERE id = 1')).rows[0]?.company_name || null };
};
// The file comes in parts, so a big one does not fail on a slow line
const takePart = async ({ at, size, body }) => {
    if (run && !run.done && !run.error) throw createError.badRequest('A backup is being put back at this moment.');
    const w = await inUse(); if (w || await copy.get()) throw createError.badRequest(w || 'A backup was already put back here.');
    fs.mkdirSync(DIR, { recursive: true });
    if (at === 0) fs.rmSync(UPLOAD, { force: true });
    const have = fs.existsSync(UPLOAD) ? fs.statSync(UPLOAD).size : 0;
    if (have !== at) return { have };
    if (at + body.length > size || size > 20e9) throw createError.badRequest('The size of the file does not fit.');
    fs.appendFileSync(UPLOAD, body);
    return { have: at + body.length };
};

// ---- reading the file --------------------------------------------------------
class FileReader2 extends zip.Reader { // reads only the parts it needs from the disk
    constructor(file) { super(); this.file = file; }
    async init() { super.init?.(); this.h = await fs.promises.open(this.file, 'r'); this.size = (await this.h.stat()).size; }
    async readUint8Array(at, length) { const n = Math.max(0, Math.min(length, this.size - at)); const b = Buffer.alloc(n); if (n) await this.h.read(b, 0, n, at); return new Uint8Array(b.buffer, b.byteOffset, n); }
    async close() { await this.h?.close(); }
}
const opened = async (file) => { const r = new FileReader2(file); const z = new zip.ZipReader(r); return { list: await z.getEntries(), close: async () => { await z.close().catch(() => {}); await r.close().catch(() => {}); } }; };
const bytesOf = async (entry) => Buffer.from(await entry.getData(new zip.Uint8ArrayWriter()));

const unlock = async (password) => {
    const z = await opened(UPLOAD).catch(() => { throw new Stop('This is not a backup file of the system.'); });
    try {
        const inner = z.list.find((e) => e.encrypted && /\.zip$/i.test(e.filename));
        if (!inner) throw new Stop('This is not a backup file of the system.');
        const out = path.join(DIR, 'inner.zip'); fs.rmSync(out, { force: true });
        try { await inner.getData(Writable.toWeb(fs.createWriteStream(out)), { password, checkSignature: true }); } catch (e) {
            if (/password/i.test(e.message)) throw new Stop('The backup password is not right for this file.');
            throw new Stop('The file is damaged and could not be opened.');
        }
        return out;
    } finally { await z.close(); }
};

const work = async ({ password, purpose }) => {
    const put = []; let inner = null; let z = null; let client = null; let begun = false;
    const step = (n) => { run.step = n; };
    try {
        step(1); inner = await unlock(password); z = await opened(inner);
        const at = new Map(z.list.map((e) => [e.filename, e]));
        const c0 = at.get('0 Contents list/contents.json'); if (!c0) throw new Stop('The contents list is missing in the file.');
        const C = JSON.parse((await bytesOf(c0)).toString('utf8'));
        if (C.format !== FORMAT) throw new Stop(`This file was written by version ${C.version} of the system, in a way this version does not read.`);
        run.backup = { no: C.no, company: C.company, made_at: C.made_at, from: C.from, to: C.to, version: C.version };
        const described = await T.describe(query);
        if (T.structureCode(described) !== C.structure) throw new Stop(`This system does not have the same tables as the backup. Set up version ${C.version} of the system${C.commit ? ` (GitHub commit ${C.commit.slice(0, 7)})` : ''}, put the backup back there, and update it afterwards.`);

        step(2);
        for (const f of C.files) {
            const e = at.get(f.path); if (!e) throw new Stop(`${f.path} is missing in the file.`);
            const h = crypto.createHash('sha256'); let n = 0;
            await e.getData(new WritableStream({ write(b) { h.update(b); n += b.length; } }));
            if (n !== f.bytes || h.digest('hex') !== f.sha256) throw new Stop(`${f.path} is damaged.`);
            run.count = `${(run.checked = (run.checked || 0) + 1)} of ${C.files.length} files`;
        }
        step(3); run.count = null;
        client = await pool.connect(); await client.query('BEGIN'); begun = true;
        const q = (text, params) => client.query(text, params);
        await T.settle(q);
        await q('SELECT pg_advisory_xact_lock(1102002)');
        const w = await inUse(); if (w) throw new Stop(w); // nothing may have been recorded meanwhile
        const byName = new Map(described.map((t) => [t.name, t]));
        const closeUp = await T.openUp(q, described);
        const headers = new Map();
        for (const t of C.tables) {
            const e = at.get(t.path); const file = path.join(DIR, 'table.jsonl');
            await e.getData(Writable.toWeb(fs.createWriteStream(file)));
            const lines = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity }); let load = null; let rows = 0;
            for await (const line of lines) {
                if (!load) { const h = JSON.parse(line); headers.set(t.table, h.columns); load = T.loader(q, byName.get(t.table), h.columns); continue; }
                await load.add(JSON.parse(line)); rows += 1;
            }
            await load.flush(); if (rows !== t.rows) throw new Stop(`${t.table}: ${t.rows} records were expected and ${rows} found.`);
            run.count = `${headers.size} of ${C.tables.length} tables`;
        }
        for (const s of C.sequences) await T.setSequence(q, s);
        await closeUp();
        for (const t of C.tables) { // read every table again: it must give the very same file
            const again = await T.writeTable(q, byName.get(t.table), async () => {}, headers.get(t.table));
            if (again.sha256 !== t.sha256 || again.rows !== t.rows) throw new Stop(`${t.table} does not read the same after it was put back.`);
        }

        step(4); const stored = C.files.filter((f) => f.key); let done = 0;
        for (const f of stored) {
            const b = await bytesOf(at.get(f.path)); put.push(f.key); await storage.uploadBuffer(b, f.key, f.type || undefined);
            const back = await storage.readBuffer(f.key);
            if (!back || crypto.createHash('sha256').update(back).digest('hex') !== f.sha256) throw new Stop(`${f.path} did not arrive whole in the file store.`);
            run.count = `${++done} of ${stored.length} files`;
        }
        step(5); run.count = null;
        const now = await onOneConnection(client, figures); const was = new Map(C.totals.map((f) => [f.key, f]));
        const rows = now.map((f) => { const b = was.get(f.key); was.delete(f.key); return { label: f.label, backup: b ? show(b) : 'not there', here: show(f), same: !!b && b.value === f.value && b.currency === f.currency }; });
        for (const b of was.values()) rows.push({ label: b.label, backup: show(b), here: 'not there', same: false });
        const lost = C.whole === false ? (await q('SELECT COUNT(*)::int AS n FROM documents WHERE file_path IS NOT NULL')).rows[0].n : 0;
        const result = { purpose, whole: C.whole !== false, backup: run.backup, figures: rows, files: stored.length, tables: C.tables.length, records: C.tables.reduce((s, t) => s + t.rows, 0), warnings: [...(C.whole === false ? [`This was a file with the records only. ${lost} uploaded documents, the logo and the pictures of signatures were not in it. Upload them again, or put a whole backup back into another empty system.`] : []), ...(C.warnings || [])], checked_at: new Date().toISOString() };
        if (rows.some((r) => !r.same)) { run.result = { ...result, kept: false }; throw new Stop('One figure differs.'); }

        // what cannot go on as it was
        await q(`UPDATE users SET session_version = COALESCE(session_version, 0) + 1`);
        await q(`UPDATE backups SET status = 'COMPLETE', finished_at = COALESCE(finished_at, started_at), file_name = $2, from_date = $3, to_date = $4, totals = $5 WHERE no = $1`, [C.no, `${C.code}-Backup-${String(C.no).padStart(4, '0')} ${C.from} to ${C.to}.zip`, C.from, C.to, JSON.stringify(C.totals)]);
        await q(`UPDATE backup_deliveries SET status = 'FAILED', next_try_at = NULL, error = 'The system was set up again' WHERE status = 'WAITING'`);
        await q(`UPDATE backup_places SET status = 'BROKEN', last_error = 'Connect it again: the connections are not in a backup' WHERE kind <> 'EMAIL' AND status IN ('NEW', 'WAITING', 'APPROVED')`);
        await q(`UPDATE backup_keepers SET proved_no = NULL, proved_at = NULL, sheet_no = NULL, sheet_at = NULL, reminded_at = NULL`);
        await q(`UPDATE backup_settings SET last_no = GREATEST(last_no, $1), next_at = NULL, no_place_told_at = NULL WHERE id = 1`, [C.no]);
        await q(`INSERT INTO system_copy (id, purpose, backup_no, file_name, backup_made, result) VALUES (1, $1, $2, $3, $4, $5)`, [purpose, C.no, `${C.code}-Backup-${String(C.no).padStart(4, '0')}`, C.made_at, JSON.stringify({ ...result, kept: true })]);
        await q(`INSERT INTO audit_log (user_id, action, module, record_type, description, status) VALUES (NULL, 'BACKUP_PUT_BACK', 'SYSTEM', 'backups', $1, 'SUCCESS')`, [`Backup ${C.no} was put back into this system (${purpose === 'TEST' ? 'the yearly test' : 'real use'}): ${rows.length} figures ${result.whole ? `and ${stored.length} files agree` : 'agree, records only'}`]);
        await q('COMMIT'); begun = false; copy.forget(); require('../maintenanceService').invalidate();
        run.result = { ...result, kept: true }; run.done = true;
    } catch (e) {
        if (begun) await client.query('ROLLBACK').catch(() => {});
        for (const k of put) storage.deleteObject(k);
        if (!(e instanceof Stop)) logger.error('Putting a backup back failed', { error: e.message, stack: e.stack });
        run.error = e instanceof Stop ? e.message : `Something went wrong: ${String(e.message).slice(0, 200)}`;
    } finally {
        if (client) client.release();
        if (z) await z.close();
        for (const f of ['inner.zip', 'table.jsonl', ...(run.done ? ['upload.zip'] : [])]) fs.rmSync(path.join(DIR, f), { force: true });
    }
};
const begin = async ({ password, purpose }) => {
    if (run && !run.done && !run.error) throw createError.badRequest('A backup is being put back at this moment.');
    if (await copy.get()) throw createError.badRequest('A backup was already put back here.');
    const w = await inUse(); if (w) throw createError.badRequest(w);
    if (!fs.existsSync(UPLOAD)) throw createError.badRequest('Choose the backup file first.');
    run = { step: 1, started_at: new Date().toISOString() };
    run.promise = work({ password: String(password || ''), purpose: purpose === 'REAL' ? 'REAL' : 'TEST' });
};
const progress = async () => {
    const r = run ? { step: run.step, count: run.count || null, done: !!run.done, error: run.error || null, result: run.result || null, backup: run.backup || null } : null;
    if (!r) { const c = (await query('SELECT result, purpose, opened_at FROM system_copy WHERE id = 1')).rows[0]; if (c) return { steps: STEPS, run: { step: 5, done: true, error: null, result: c.result }, opened_at: c.opened_at, admins: await admins() }; }
    return { steps: STEPS, run: r, opened_at: (await copy.get())?.opened_at || null, admins: r?.done ? await admins() : [] };
};
const admins = async () => (await query(`SELECT DISTINCT u.id, u.first_name || ' ' || u.last_name AS name, u.email FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id WHERE u.is_active AND r.name = 'Admin' ORDER BY 2`)).rows;
const adminPassword = async ({ user_id: id, password }) => {
    if (!(await copy.get())) throw createError.badRequest('Put a backup back first.');
    if (!(await admins()).some((a) => a.id === Number(id))) throw createError.badRequest('Choose an Admin.');
    const p = String(password || ''); if (p.length < 8 || !/[A-Z]/.test(p) || !/\d/.test(p) || !/[^A-Za-z0-9]/.test(p)) throw createError.badRequest('The password needs at least 8 characters, with a capital letter, a number and a sign such as ! or ?.');
    await query('UPDATE users SET password_hash = $2, session_version = COALESCE(session_version, 0) + 1, password_changed_at = NOW() WHERE id = $1', [id, await require('../authService').hashPassword(p)]);
    await require('../auditService').logAction(Number(id), 'USER_PASSWORD_RESET', 'SYSTEM', { recordType: 'users', recordId: Number(id), description: 'Password set on the page "Put a backup back", with the key of the server' });
};
// REAL: everyone gets an email to set a new password, and the system starts to work
const openForAll = async () => {
    const c = await copy.get();
    if (!c || c.purpose !== 'REAL') throw createError.badRequest('This is a test copy. It sends no email.');
    const { sendEmail } = require('../../config/email'); const { wrapEmail, getBranding } = require('../emailTemplates'); const { generateEmailToken } = require('../authService');
    await query('UPDATE system_copy SET opened_at = COALESCE(opened_at, NOW()) WHERE id = 1'); copy.forget();
    const company = (await getBranding()).company_name; let sent = 0; const failed = [];
    const people = (await query(`SELECT u.id, u.email, u.first_name FROM users u WHERE u.is_active AND u.password_hash = '-' AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.revoked_at IS NULL) ORDER BY u.id`)).rows;
    for (const u of people) {
        const token = generateEmailToken();
        await query(`UPDATE users SET password_reset_token = $2, password_reset_expires = NOW() + INTERVAL '7 days' WHERE id = $1`, [u.id, token]);
        const url = `${String(process.env.FRONTEND_URL || '').replace(/\/$/, '')}/reset-password?token=${token}`;
        const name = String(u.first_name).replace(/[&<>"]/g, '');
        const r = await sendEmail({ to: u.email, subject: `Please set a new password for ${company}`, html: await wrapEmail(`<h2 style="margin-top:0;">The system is back</h2><p>Hello ${name},</p><p>The system of ${company} was set up again from backup ${c.backup_no}. Your records and your role are as they were on ${new Date(c.backup_made).toLocaleDateString('en-GB', { timeZone: 'Africa/Kampala', day: 'numeric', month: 'long', year: 'numeric' })}.</p><p>Passwords are never kept in a backup, so please choose a new one within 7 days. If you used an authenticator app, set it up again under My profile.</p><p><a href="${url}" style="display:inline-block;padding:12px 24px;background:#1d4ed8;color:#fff;text-decoration:none;border-radius:6px;">Set a new password</a></p><p><small>${url}</small></p>`) });
        if (r.success) sent += 1; else failed.push(u.email);
        await new Promise((ok) => setTimeout(ok, 150));
    }
    return { sent, failed, people: people.length };
};
module.exports = { checkKey, status, takePart, begin, progress, adminPassword, openForAll, busy: () => run?.promise };
