// ============================================================
// BACKUPS: THE TABLES (v1.102.0)
// Writes every table of the database to one file per table and reads it
// back. A file holds one line with the table and its columns, then one
// line per record with every value as PostgreSQL writes it, so amounts,
// dates and texts come back exactly as they were.
//
// LEFT OUT ON PURPOSE
//   • whole tables: the backup password, its Excel lists, and the note
//     that a system was made from a backup;
//   • single values: passwords, sign-in codes, links that work as a key,
//     and the permissions for Google Calendar and the backup places.
// ============================================================
const crypto = require('crypto');

const WITHOUT = new Set(['backup_passwords', 'backup_password_sheets', 'backup_password_proofs', 'system_copy']);
const NO_PASSWORD = '-'; // no password on earth gives this, so nobody can sign in before setting a new one
const BLANK = {
    users: { password_hash: NO_PASSWORD, two_factor_secret: null, two_factor_enabled: 'false', email_verification_token: null, password_reset_token: null, password_reset_expires: null },
    google_calendar_settings: { refresh_token: null, is_connected: 'false' },
    backup_places: { connection: null },
    usage_keys: { salt: '-' },
};
// Codes that only prove a link: replaced by a value of their own, because each must be different
const SCRAMBLE = { account_invitations: ['token_hash'], email_change_requests: ['confirm_token_hash', 'cancel_token_hash'] };

const quote = (n) => `"${String(n).replace(/"/g, '""')}"`;

// [{ name, columns: [{ name, type, generated }], key: [columns] }]
const describe = async (q) => {
    const cols = (await q(`
        SELECT c.relname AS t, a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attgenerated <> '' AS generated
        FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY c.relname, a.attnum`)).rows;
    const keys = (await q(`
        SELECT c.conrelid::regclass::text AS t, array_agg(a.attname::text ORDER BY k.n) AS cols
        FROM pg_constraint c CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(att, n)
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.att
        WHERE c.contype = 'p' AND c.connamespace = 'public'::regnamespace GROUP BY c.conrelid`)).rows;
    const byKey = new Map(keys.map((k) => [k.t.replace(/"/g, ''), k.cols]));
    const out = new Map();
    for (const c of cols) {
        if (!out.has(c.t)) out.set(c.t, { name: c.t, columns: [], key: byKey.get(c.t) || null });
        out.get(c.t).columns.push({ name: c.name, type: c.type, generated: c.generated });
    }
    return [...out.values()];
};
// The same code = the same tables and columns, in whatever order they were added
const structureCode = (tables) => crypto.createHash('sha256').update(tables.map((t) => `${t.name}(${t.columns.map((c) => `${c.name} ${c.type}${c.generated ? ' g' : ''}`).sort().join(',')})`).sort().join('\n')).digest('hex');

const settle = (q) => q(`SET LOCAL TIME ZONE 'UTC'; SET LOCAL datestyle = 'ISO, YMD'; SET LOCAL intervalstyle = 'postgres'; SET LOCAL extra_float_digits = 3; SET LOCAL bytea_output = 'hex'`);

// Hands every line of one table to `write`; returns { rows, sha256 }
const writeTable = async (q, table, write, columns = null) => {
    const cols = columns || table.columns.filter((c) => !c.generated).map((c) => c.name).sort();
    const hash = crypto.createHash('sha256');
    const put = async (line) => { hash.update(line); await write(line); };
    await put(`${JSON.stringify({ table: table.name, columns: cols })}\n`);
    const blank = BLANK[table.name] || {}; const mix = SCRAMBLE[table.name] || [];
    const value = (c) => {
        if (c in blank) return blank[c] === null ? 'NULL::text' : `'${blank[c]}'::text`;
        if (mix.includes(c)) return `CASE WHEN ${quote(c)} IS NULL THEN NULL ELSE encode(sha256(('left out ${c} ' || id::text)::bytea), 'hex') END`;
        return `${quote(c)}::text`;
    };
    const order = table.key ? table.key.map(quote).join(', ') : cols.map((c) => `${quote(c)}::text`).join(', ');
    await q(`DECLARE backup_rows NO SCROLL CURSOR FOR SELECT ${cols.map((c, i) => `${value(c)} AS c${i}`).join(', ')} FROM ${quote(table.name)} ORDER BY ${order}`);
    let rows = 0;
    try {
        for (;;) {
            const r = await q('FETCH 1000 FROM backup_rows');
            for (const x of r.rows) await put(`${JSON.stringify(cols.map((_, i) => x[`c${i}`]))}\n`);
            rows += r.rows.length;
            if (r.rows.length < 1000) break;
        }
    } finally { await q('CLOSE backup_rows').catch(() => {}); }
    return { rows, sha256: hash.digest('hex') };
};

const sequences = async (q) => (await q(`SELECT sequencename AS name, last_value::text AS at FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1`)).rows;

// ---- putting back -------------------------------------------------------
// While loading, the links between tables are only checked at the end, and
// the rules that react to a new record are switched off.
const openUp = async (q, tables) => {
    const links = (await q(`SELECT conrelid::regclass::text AS t, conname, condeferrable AS d, condeferred AS i FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace`)).rows;
    for (const l of links) await q(`ALTER TABLE ${l.t} ALTER CONSTRAINT ${quote(l.conname)} DEFERRABLE INITIALLY DEFERRED`);
    for (const t of tables) await q(`ALTER TABLE ${quote(t.name)} DISABLE TRIGGER USER`);
    await q(`TRUNCATE ${tables.map((t) => quote(t.name)).join(', ')} RESTART IDENTITY`);
    return async () => {
        await q('SET CONSTRAINTS ALL IMMEDIATE'); // every link is checked here
        for (const t of tables) await q(`ALTER TABLE ${quote(t.name)} ENABLE TRIGGER USER`);
        for (const l of links) await q(`ALTER TABLE ${l.t} ALTER CONSTRAINT ${quote(l.conname)} ${l.d ? 'DEFERRABLE' : 'NOT DEFERRABLE'}${l.i ? ' INITIALLY DEFERRED' : ' INITIALLY IMMEDIATE'}`);
    };
};
const loader = (q, table, columns) => {
    const types = new Map(table.columns.map((c) => [c.name, c.type]));
    const sql = `INSERT INTO ${quote(table.name)} (${columns.map(quote).join(', ')}) SELECT ${columns.map((c, i) => `x.c${i}::${types.get(c)}`).join(', ')} FROM unnest(${columns.map((_, i) => `$${i + 1}::text[]`).join(', ')}) AS x(${columns.map((_, i) => `c${i}`).join(', ')})`;
    let lot = [];
    const flush = async () => { if (!lot.length) return; const rows = lot; lot = []; await q(sql, columns.map((_, i) => rows.map((r) => r[i]))); };
    return { add: async (row) => { lot.push(row); if (lot.length >= 500) await flush(); }, flush };
};
const setSequence = (q, s) => q('SELECT setval($1::regclass, COALESCE($2::bigint, 1), $2::bigint IS NOT NULL)', [`public.${quote(s.name)}`, s.at]);

module.exports = { WITHOUT, describe, structureCode, settle, writeTable, sequences, openUp, loader, setSequence, quote };
