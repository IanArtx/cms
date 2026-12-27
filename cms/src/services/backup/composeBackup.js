// ============================================================
// BACKUPS: MAKING THE FILE (v1.102.0)
//
// All reading happens in one read-only transaction that sees the database
// as it was at one moment, so every figure and every record in the file
// belongs together, whatever is recorded meanwhile.
//
//   0 Contents list        figures, counts, check code of every file
//   1 Records to put back  every table, as the system reads it
//   2 Money                statements, books, accounts, tax … (Excel)
//   3 Members              one folder for each member (Excel)
//   4 Other records        goals, investments, meetings … (Excel)
//   5 Documents            by category and year
//   6 Company and settings settings (Excel), logo, stamps, photos, signatures
//
// THE LOCK. The folders are packed into one ordinary ZIP, and that ZIP is
// put into a second one, locked with the backup password (AES-256). So not
// even the names of members or documents can be read without the password.
// ============================================================
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Writable } = require('stream');
const zip = require('@zip.js/zip.js');
const { pool, onOneConnection, query } = require('../../config/database');
const T = require('./tables');
const { figures, show } = require('./figures');
const readable = require('./readable');
const papers = require('./papers');

zip.configure({ useWebWorkers: false });
const VERSION = '1.102.1'; // the version of the system that writes the file
const FORMAT = 1;
const HOME = path.join(process.env.BACKUP_WORK_DIR || os.tmpdir(), 'cms-backups');
const PARTS = ['0 Contents list', '1 Records to put back', '2 Money', '3 Members', '4 Other records', '5 Documents', '6 Company and settings'];

const openZip = (file) => {
    const w = new zip.ZipWriter(Writable.toWeb(fs.createWriteStream(file)), { zip64: undefined, useUnicodeFileNames: true });
    return w;
};
const fileSha = (file) => new Promise((ok, no) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });
const walk = (dir, rel = '') => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, path.posix.join(rel, e.name)) : [path.posix.join(rel, e.name)]));

const lockInto = async (inner, innerName, file, password, words) => {
    const w = openZip(file);
    await w.add('READ ME FIRST.txt', new zip.TextReader(words), { level: 6 });
    await w.add(innerName, new zip.BlobReader(await fs.openAsBlob(inner)), { level: 0, password, encryptionStrength: 3 });
    await w.close();
};
const letter = ({ company, no, from, to, whole, passwordNo }) => [
    `${company}`, `Backup number ${no}, with the records from ${from} to ${to}.`, '',
    whole ? 'It holds all records, documents and settings of the company.' : 'It holds the records of the company WITHOUT the documents. The whole backup is in the other places.', '',
    'HOW TO OPEN IT', '1. Install the free program 7-Zip (7-zip.org). Windows cannot open this file by itself.',
    `2. Open this file with 7-Zip and type the backup password number ${passwordNo}.`, '3. The ZIP file inside has no password. Open it as usual.', '',
    'The folders 2, 3 and 4 are Excel files that people can read. The folder "1 Records to put back" is for the system.', '',
    'HOW TO PUT IT BACK', 'Only into a new, empty system: open its page /put-back and follow the steps. The guide is in the folder "docs" of the system (BACKUPS_GUIDE.md).', '',
    'Without the password nobody can open this file.', ''].join('\r\n');

/**
 * no, code, company, password, passwordNo, madeAt; onStep(n) is told the step.
 * Returns { dir, file, fileName, bytes, sha256, records: {…}, totals, parts, warnings, from, to }
 */
const make = async ({ no, code, company, password, passwordNo, onStep = async () => {}, onlyRecords = true }) => {
    const madeAt = new Date();
    const to = new Date(madeAt.getTime() + 3 * 3600000).toISOString().slice(0, 10);
    const dir = path.join(HOME, String(no)); fs.rmSync(dir, { recursive: true, force: true });
    const stage = path.join(dir, 'files'); fs.mkdirSync(stage, { recursive: true });
    const warnings = []; const files = []; const tablesOut = []; const sizes = Object.fromEntries(PARTS.map((p) => [p, { files: 0, bytes: 0 }]));
    const client = await pool.connect();
    let whole; let part; let drawer = null;
    try {
        await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return await onOneConnection(client, async () => {
            await T.settle(query);
            await onStep(1);
            const safely = async (what, fn) => {
                const point = `s${crypto.randomBytes(4).toString('hex')}`;
                await query(`SAVEPOINT ${point}`);
                try { const x = await fn(); await query(`RELEASE SAVEPOINT ${point}`); return x; } catch (e) {
                    await query(`ROLLBACK TO SAVEPOINT ${point}`);
                    require('../../config/logger').error(`Backup ${no}: ${what}`, { error: e.message, stack: e.stack });
                    warnings.push(`${what} could not be written for reading: ${String(e.message).slice(0, 160)}. The records themselves are complete.`); return null;
                }
            };
            const described = await T.describe(query);
            const totals = await figures();
            const from = (await query(`SELECT LEAST((SELECT MIN(value_date) FROM transactions), (SELECT incorporation_date FROM company_settings WHERE id = 1), (SELECT MIN(created_at)::date FROM users))::text AS d`)).rows[0].d || to;
            const base = `${code}-Backup-${String(no).padStart(4, '0')}`;
            const fileName = `${base} ${from} to ${to}.zip`; const recordsName = `${base} ${from} to ${to} records only.zip`;

            // The documents the system made are drawn first, while the server still needs little memory; Chrome is closed before the rest
            const docs = await papers.list(); const drawn = new Map(); let undrawn = 0; let why = null;
            if (docs.some((d) => !d.key && d.template_data)) {
                const at = path.join(dir, 'drawn'); fs.mkdirSync(at, { recursive: true });
                drawer = await papers.drawer();
                for (const d of docs) if (!d.key && d.template_data) {
                    const x = await drawer.draw(d); if (!x.drawn) undrawn += 1;
                    const f = path.join(at, `${d.id}.html`); fs.writeFileSync(f, x.html); drawn.set(d.id, f);
                }
                why = drawer.why(); await drawer.close(); drawer = null;
            }

            // 1 Records to put back
            fs.mkdirSync(path.join(stage, PARTS[1]), { recursive: true });
            for (const t of described) {
                if (T.WITHOUT.has(t.name)) continue;
                const p = `${PARTS[1]}/${t.name}.jsonl`; const out = fs.createWriteStream(path.join(stage, p));
                const r = await T.writeTable(query, t, (line) => (out.write(line) ? null : new Promise((ok) => out.once('drain', ok))));
                await new Promise((ok, bad) => { out.on('error', bad); out.end(ok); });
                tablesOut.push({ table: t.name, rows: r.rows, sha256: r.sha256, path: p });
            }
            // 2–4 and the settings of 6
            await readable.make({ dir: stage, described, safely });

            whole = openZip(path.join(dir, 'whole.zip')); part = onlyRecords ? openZip(path.join(dir, 'part.zip')) : null;
            const note = (p, bytes) => { const s = sizes[p.split('/')[0]]; s.files += 1; s.bytes += bytes; };
            for (const p of walk(stage)) {
                const full = path.join(stage, p); const bytes = fs.statSync(full).size;
                files.push({ path: p, bytes, sha256: await fileSha(full) }); note(p, bytes);
                for (const w of [whole, part]) if (w) await w.add(p, new zip.BlobReader(await fs.openAsBlob(full)), { level: p.endsWith('.xlsx') ? 0 : 6, lastModDate: madeAt });
            }
            // 5 Documents and the files of 6
            await onStep(2);
            const more = [];
            const one = path.join(dir, 'one'); // one file at a time, from the disk
            const put = async (p, file, extra) => {
                const bytes = fs.statSync(file).size; more.push({ path: p, bytes, sha256: await fileSha(file), ...extra }); note(p, bytes);
                await whole.add(p, new zip.BlobReader(await fs.openAsBlob(file)), { level: /\.(html|txt|csv|svg)$/i.test(p) ? 6 : 0, lastModDate: madeAt });
            };
            const storage = require('../storageService');
            for (const d of docs) {
                if (d.key) {
                    if (!(await storage.toFile(d.key, one))) { warnings.push(`The file of ${d.reference_code || `document ${d.id}`} (${d.title}) is not in the file store.`); continue; }
                    await put(d.name, one, { key: d.key, type: d.mime_type || null });
                } else if (drawn.has(d.id)) await put(d.name, drawn.get(d.id), { copy_of: d.reference_code });
            }
            if (undrawn) warnings.push(`${undrawn} document${undrawn === 1 ? '' : 's'} made by the system ${undrawn === 1 ? 'is' : 'are'} kept with all content but without the layout${why ? ` (${why})` : ''}. After a restore the system shows them as usual.`);
            for (const k of await papers.otherKeys(docs)) {
                if (!(await storage.toFile(k, one))) continue;
                await put(`${PARTS[6]}/Files/${k.split('/').map((x) => readable.clean(x, 120)).join('/')}`, one, { key: k });
            }

            // 0 Contents list
            const settings = {
                format: FORMAT, system: 'Company Management System', version: VERSION, commit: process.env.RENDER_GIT_COMMIT || null, company, code, no, made_at: madeAt.toISOString(), from, to, password_no: passwordNo,
                structure: T.structureCode(described), totals, tables: tablesOut, sequences: await T.sequences(query), files, warnings,
            };
            const contentsOf = async (all) => {
                const c = { ...settings, whole: all, files: all ? [...files, ...more] : files };
                const wb = new (require('exceljs').Workbook)(); const ws = wb.addWorksheet('Contents'); ws.columns = [{ width: 48 }, { width: 26 }, { width: 70 }];
                ws.addRow([company]).font = { bold: true, size: 14 }; ws.addRow([`Backup ${no}`, `${from} to ${to}`, `Made on ${madeAt.toLocaleString('en-GB', { timeZone: 'Africa/Kampala', dateStyle: 'long', timeStyle: 'short' })}, Kampala time`]); ws.addRow([]);
                ws.addRow(['Figures on that day']).font = { bold: true }; for (const f of totals) ws.addRow([f.label, show(f)]); ws.addRow([]);
                ws.addRow(['Records in each table', 'Number', 'Check code']).font = { bold: true }; for (const t of tablesOut) ws.addRow([t.table, t.rows, t.sha256]); ws.addRow([]);
                if (warnings.length) { ws.addRow(['Please note']).font = { bold: true }; for (const x of warnings) ws.addRow([x]); ws.addRow([]); }
                const f2 = wb.addWorksheet('Files'); f2.columns = [{ width: 90 }, { width: 14 }, { width: 68 }]; f2.addRow(['File', 'Size in bytes', 'Check code (SHA-256)']).font = { bold: true }; for (const x of c.files) f2.addRow([x.path, x.bytes, x.sha256]);
                return [[`${PARTS[0]}/contents.json`, Buffer.from(JSON.stringify(c))], [`${PARTS[0]}/Contents.xlsx`, Buffer.from(await wb.xlsx.writeBuffer())]];
            };
            for (const [w, all] of [[whole, true], [part, false]]) if (w) {
                for (const [p, buf] of await contentsOf(all)) { if (all) note(p, buf.length); await w.add(p, new zip.Uint8ArrayReader(new Uint8Array(buf)), { level: 6, lastModDate: madeAt }); }
                await w.close();
            }
            await onStep(3);
            const words = { company, no, from, to, passwordNo };
            const file = path.join(dir, fileName);
            await lockInto(path.join(dir, 'whole.zip'), `${base}.zip`, file, password, letter({ ...words, whole: true }));
            let records = null;
            if (part) { const f = path.join(dir, recordsName); await lockInto(path.join(dir, 'part.zip'), `${base} records only.zip`, f, password, letter({ ...words, whole: false })); records = { file: f, fileName: recordsName, bytes: fs.statSync(f).size, sha256: await fileSha(f) }; }
            for (const n of ['files', 'drawn', 'one']) fs.rmSync(path.join(dir, n), { recursive: true, force: true }); for (const n of ['whole.zip', 'part.zip']) fs.rmSync(path.join(dir, n), { force: true });
            return { dir, file, fileName, bytes: fs.statSync(file).size, sha256: await fileSha(file), records, totals, parts: PARTS.map((name) => ({ name, ...sizes[name] })), warnings, from, to, version: VERSION };
        });
    } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; } finally {
        await client.query('ROLLBACK').catch(() => {}); client.release();
        if (drawer) await drawer.close();
    }
};
module.exports = { make, fileSha, HOME, PARTS, FORMAT, VERSION, zip };
