// ============================================================
// BACKUPS: THE RECORDS PEOPLE CAN READ (v1.102.0)
// Excel files, so the records can be read without this system. Every table
// is in one of them; numbers that point to another record are replaced by
// its name or reference. Members have a folder each.
// ============================================================
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { query } = require('../../config/database');
const { WITHOUT, quote } = require('./tables');

const NEVER = /password|secret|token|salt|^connection$|^refresh_/i;
const LONG = new Set(['template_data', 'result', 'snapshot', 'payload']);
const clean = (s, max = 80) => String(s || '').normalize('NFKC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, max).trim() || 'Untitled';
const words = (s) => { const t = s.replace(/_id$/, '').replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

// file -> which tables (first match wins; what matches nothing goes to "Company and settings")
const BOOKS = [
    ['2 Money/Audit log.xlsx', /^audit_log$/],
    ['2 Money/Exchange rates.xlsx', /^(currenc|fx_)/],
    ['2 Money/Tax.xlsx', /^(tax_|wht_|ura_|tin_)/],
    ['2 Money/Budget.xlsx', /^budget/],
    ['2 Money/Dividends.xlsx', /^dividend/],
    ['2 Money/Accounts and transactions.xlsx', /^(accounts$|transactions$|transfers$|transaction_|primary_account|shareholder_contributions|held_money|reversal_|payment_|authority_|accounting_|gl_|record_corrections|fiscal_|fs_)/],
    ['3 Members/Savings.xlsx', /^(savings_|member_savings)/],
    ['3 Members/Side fund.xlsx', /^side_fund/],
    ['3 Members/Deposits and fines.xlsx', /^(deposit_|fines$)/],
    ['3 Members/Shares.xlsx', /^(share_|shareholding|member_capital_credit|member_registered|certificate_)/],
    ['4 Other records/Capital goals.xlsx', /^capital_/],
    ['4 Other records/Investments and projects.xlsx', /^(investment|bond_|mmf_|project)/],
    ['4 Other records/Loans and grants.xlsx', /^(loan|grant)/],
    ['4 Other records/Requisitions.xlsx', /^requisition/],
    ['4 Other records/Meetings and events.xlsx', /^(company_meetings|meeting_|event|resolution_)/],
    ['4 Other records/Service fees.xlsx', /^service_/],
    ['4 Other records/List of documents.xlsx', /^(document|lifecycle_|signature_|staff_document)/],
    ['4 Other records/Laws and legal deadlines.xlsx', /^legal_/],
    ['4 Other records/Statistics and system.xlsx', /^(statistics_|usage_|system_|maintenance_|backup)/],
    ['4 Other records/External audit.xlsx', /^audit_/],
    ['4 Other records/Consents.xlsx', /^(esign_|member_consents|membership_)/],
];
const REST = '6 Company and settings/Company and settings.xlsx';
const fileOf = (t) => (BOOKS.find(([, re]) => re.test(t)) || [REST])[0];

// What to show instead of a number that points to another table
const labelSql = (tables, name, id) => {
    const t = tables.get(name); const has = (c) => t && t.columns.some((x) => x.name === c); const q = quote(name);
    const pick = name === 'categories' ? null : has('reference_code') ? 'z.reference_code' : has('first_name') ? `z.first_name || ' ' || z.last_name` : has('reference_id') ? `(SELECT y.reference_code FROM references_registry y WHERE y.id = z.reference_id)`
        : has('code') ? 'z.code::text' : has('name') ? 'z.name::text' : has('title') ? 'z.title::text' : has('citation') ? 'z.citation::text' : null;
    if (name === 'categories') return `COALESCE((SELECT p.full_path FROM category_paths p WHERE p.category_id = ${id}), ${id}::text)`;
    return pick ? `COALESCE((SELECT ${pick} FROM ${q} z WHERE z.id = ${id}), ${id}::text)` : `${id}::text`;
};
const planOf = (tables, links, table) => table.columns.filter((c) => !NEVER.test(c.name) && !LONG.has(c.name) && c.type !== 'bytea').map((c) => {
    const to = links.get(`${table.name}.${c.name}`); const id = `t.${quote(c.name)}`;
    const base = c.type.replace(/\(.*/, '');
    if (to) return { head: words(c.name), sql: labelSql(tables, to, id), width: 26 };
    if (base === 'date') return { head: words(c.name), sql: `${id}::text`, width: 12 };
    if (base.startsWith('timestamp') && !c.type.endsWith('[]')) return { head: words(c.name), sql: `to_char(${id} AT TIME ZONE 'Africa/Kampala', 'YYYY-MM-DD HH24:MI')`, width: 17 };
    if (base === 'numeric' && !c.type.endsWith('[]')) return { head: words(c.name), sql: `${id}::text`, number: true, format: '#,##0.00##', width: 17 };
    if (/^(integer|bigint|smallint)$/.test(c.type)) return { head: c.name === 'id' ? 'No.' : words(c.name), sql: `${id}::text`, number: true, width: 10 };
    if (base === 'boolean') return { head: words(c.name), sql: `CASE WHEN ${id} THEN 'yes' WHEN NOT ${id} THEN 'no' END`, width: 9 };
    return { head: words(c.name), sql: `left(${id}::text, 4000)`, width: base === 'text' ? 44 : 24 };
});
const HEAD = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
const sheetName = (wb, name) => { const base = clean(words(name), 28).replace(/[[\]]/g, ''); let n = base; let i = 2; while (wb.taken.has(n.toLowerCase())) n = `${base} ${i++}`; wb.taken.add(n.toLowerCase()); return n; };
const addSheet = async (wb, name, plan, from, params = []) => {
    const order = ''; let ws = null; let at = 0;
    for (;;) {
        const r = await query(`SELECT ${plan.map((p, i) => `${p.sql} AS c${i}`).join(', ')} FROM ${from}${order} LIMIT 2000 OFFSET ${at}`, params);
        if (!r.rows.length) break;
        if (!ws) {
            ws = wb.addWorksheet(sheetName(wb, name), { views: [{ state: 'frozen', ySplit: 1 }] });
            ws.columns = plan.map((p) => ({ width: p.width, style: p.format ? { numFmt: p.format } : {} }));
            const h = ws.addRow(plan.map((p) => p.head)); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = HEAD; h.commit();
        }
        for (const x of r.rows) ws.addRow(plan.map((p, i) => { const v = x[`c${i}`]; return v === null ? null : p.number && Number.isSafeInteger(Math.trunc(Number(v))) ? Number(v) : v; })).commit();
        at += r.rows.length;
        if (r.rows.length < 2000) break;
    }
    if (ws) ws.commit();
    return at;
};
const book = async (file, fill) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: file, useStyles: true });
    wb.taken = new Set();
    const sheets = await fill(wb);
    if (!sheets) { const ws = wb.addWorksheet('Nothing recorded'); ws.addRow(['Nothing is recorded here yet.']).commit(); ws.commit(); }
    await wb.commit();
    return sheets;
};

// Tables that say whose record it is, for the folders of the members
const OWNER = ['user_id', 'owner_user_id', 'payee_user_id', 'recipient_id', 'member_borrower_id', 'member_lender_id', 'member_user_id', 'payer_id'];
const NOT_MINE = /^(audit_log|notifications|form_drafts|event_notifications|email_|usage_|report_log|maintenance_|accounting_period|backup|audit_|tin_|user_access|fs_)/;

const make = async ({ dir, described, safely }) => {
    const tables = new Map(described.map((t) => [t.name, t]));
    const links = new Map((await query(`
        SELECT c.conrelid::regclass::text || '.' || a.attname AS k, c.confrelid::regclass::text AS t FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND c.connamespace = 'public'::regnamespace`)).rows.map((r) => [r.k.replace(/"/g, ''), r.t.replace(/"/g, '')]));
    const key = (t) => (t.key ? ` ORDER BY ${t.key.map((k) => `t.${quote(k)}`).join(', ')}` : '');

    // financial statements and books, one file for each financial year
    await safely('Statements and books', async () => {
        const st = require('../financialStatementsService'); const render = require('../fsPackRenderService');
        const { years } = await st.listYears();
        for (const y of years) await safely(`Statements and books ${y.label || y.endYear}`, async () => {
            const pack = await st.buildPack(y.endYear);
            const wb = await render.buildPackWorkbook(pack);
            const f = path.join(dir, '2 Money', `Statements and books ${clean(String(pack.year.label).replace('/', '-'))}.xlsx`);
            fs.mkdirSync(path.dirname(f), { recursive: true }); await wb.xlsx.writeFile(f);
        });
    });
    await safely('Register of members', async () => {
        const reg = require('../memberRegisterService');
        const buf = await reg.toWorkbook(await reg.build(), { generatedBy: 'the backup' });
        const f = path.join(dir, '3 Members', 'Register of members.xlsx');
        fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(buf));
    });
    // every table, in its file
    const files = new Map(BOOKS.map(([f]) => [f, []])); files.set(REST, []);
    for (const t of described) if (!WITHOUT.has(t.name)) files.get(fileOf(t.name)).push(t);
    for (const [file, list] of files) await safely(file, () => book(path.join(dir, file), async (wb) => {
        let n = 0;
        for (const t of list) if (await addSheet(wb, t.name, planOf(tables, links, t), `${quote(t.name)} t${key(t)}`)) n += 1;
        return n;
    }));
    // one folder for each member
    const people = (await query(`SELECT u.id, u.first_name || ' ' || u.last_name AS name FROM users u WHERE EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id) ORDER BY u.id`)).rows;
    const mine = described.filter((t) => !NOT_MINE.test(t.name) && !WITHOUT.has(t.name)).map((t) => [t, OWNER.find((o) => links.get(`${t.name}.${o}`) === 'users')]).filter(([, o]) => o);
    const tx = tables.get('transactions'); const users = tables.get('users');
    for (const p of people) await safely(`Records of ${p.name}`, () => book(path.join(dir, '3 Members', `${clean(p.name)} (${p.id})`, `Records of ${clean(p.name)}.xlsx`), async (wb) => {
        let n = await addSheet(wb, 'details', planOf(tables, links, users), 'users t WHERE t.id = $1', [p.id]);
        n += await addSheet(wb, 'transactions', planOf(tables, links, tx), 'transactions t WHERE t.contributed_by = $1 ORDER BY t.value_date, t.id', [p.id]);
        for (const [t, o] of mine) n += await addSheet(wb, t.name, planOf(tables, links, t), `${quote(t.name)} t WHERE t.${quote(o)} = $1${key(t)}`, [p.id]);
        return n;
    }));
    return { members: people.length };
};
module.exports = { make, clean, fileOf };
