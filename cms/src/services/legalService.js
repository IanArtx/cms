// ============================================================
// THE LAWS THE SYSTEM CITES (v1.94.0)
//
// Requested directly (21 Dec 2026), after URSB asked for the Companies
// Act to be cited as Cap. 106:
//   "lets make a version of the system that can switch to a current act
//    or a later, including the sectioning where i just have to revise a
//    new development and adopt it in the system without loosing how the
//    later was structured … throughout the system not just in these
//    documents."
//
// Every place that cites a law asks for a provision by a key that never
// changes (COMPANIES.SPECIAL_RESOLUTION, INCOME_TAX.WHT_INTEREST …).
// The answer comes from the version of that Act now ADOPTED: its
// citation ("Companies Act, Cap. 106") and the provision's section
// ("s.144"). A new version (a revised edition, an amendment) is prepared
// as a copy of the one in use, changed, and adopted when a Director
// approves it; the earlier version is kept, with its numbers, as
// SUPERSEDED. Documents already made keep the law they were made under
// (their snapshot); they can be re-issued under the version now adopted.
// ============================================================

const { createError } = require('../utils/errors');

// The Meetings settings' own names for the Companies Act provisions they
// cite (governance_settings.legal_references keys).
const GOVERNANCE_KEYS = {
    agm: 'COMPANIES.AGM',
    notice: 'COMPANIES.NOTICE',
    quorum: 'COMPANIES.QUORUM',
    proxy: 'COMPANIES.PROXY',
    special_resolution: 'COMPANIES.SPECIAL_RESOLUTION',
    filing: 'COMPANIES.RESOLUTION_FILING',
    minutes: 'COMPANIES.MINUTES',
};

// What is cited when the tables are not there yet (before the v1.94.0
// database update): the numbers the system used up to v1.93.0.
const FALLBACK = {
    COMPANIES: {
        version_id: null, citation: 'Companies Act, 2012', heading: 'THE COMPANIES ACT, 2012', in_force_from: '2013-07-01',
        refs: {
            'COMPANIES.AGM': 's.138', 'COMPANIES.NOTICE': 's.140', 'COMPANIES.QUORUM': 's.141', 'COMPANIES.PROXY': 's.143',
            'COMPANIES.SPECIAL_RESOLUTION': 's.148', 'COMPANIES.RESOLUTION_FILING': 's.150', 'COMPANIES.MINUTES': 's.152',
            'COMPANIES.RETURN_OF_ALLOTMENT': 's.61', 'COMPANIES.SHARES_AT_DISCOUNT': 's.68', 'COMPANIES.ALTER_SHARE_CAPITAL_NOTICE': 's.72–73',
        },
    },
    INCOME_TAX: { version_id: null, citation: 'Income Tax Act', heading: 'THE INCOME TAX ACT', in_force_from: '1997-07-01', refs: {} },
    TAX_PROCEDURES: { version_id: null, citation: 'Tax Procedures Code Act', heading: 'THE TAX PROCEDURES CODE ACT', in_force_from: '2016-07-01', refs: {} },
};

const dateStr = (d) => {
    if (!d) return null;
    if (d instanceof Date) {
        const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0'); const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }
    return String(d).slice(0, 10);
};

let readySeen = false; // once the tables exist they stay
const tablesReady = async (db) => {
    if (readySeen) return true;
    const r = await db.query(`SELECT to_regclass('public.legal_act_versions') IS NOT NULL AS ok`);
    readySeen = !!r.rows[0].ok;
    return readySeen;
};

// One version, with its sections, as { version_id, citation, heading, in_force_from, status, refs }
const versionRow = (v, sections) => ({
    version_id: v.id,
    act_code: v.act_code,
    citation: v.citation,
    heading: v.heading,
    in_force_from: dateStr(v.in_force_from),
    status: v.status,
    refs: Object.fromEntries(sections.filter(s => s.version_id === v.id && s.reference).map(s => [s.key, s.reference])),
});

let cache = null;
let cacheAt = 0;
const CACHE_MS = 30 * 1000;
const clearCache = () => { cache = null; cacheAt = 0; };

// Every version that has been in use (ADOPTED or SUPERSEDED), by Act.
const loadUsed = async (db) => {
    if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
    if (!(await tablesReady(db))) return null;
    const v = await db.query(`
        SELECT v.*, a.code AS act_code
        FROM   legal_act_versions v JOIN legal_acts a ON a.id = v.act_id
        WHERE  v.status IN ('ADOPTED', 'SUPERSEDED')
        ORDER  BY a.code, v.in_force_from, v.id`);
    const ids = v.rows.map(r => r.id);
    const s = ids.length ? await db.query(`
        SELECT s.version_id, s.reference, p.key
        FROM   legal_version_sections s JOIN legal_provisions p ON p.id = s.provision_id
        WHERE  s.version_id = ANY($1::int[])`, [ids]) : { rows: [] };
    const byAct = {};
    for (const row of v.rows) {
        (byAct[row.act_code] = byAct[row.act_code] || []).push(versionRow(row, s.rows));
    }
    cache = byAct;
    cacheAt = Date.now();
    return cache;
};

// The version of each Act now adopted: { COMPANIES: {...}, INCOME_TAX: {...}, … }
const current = async (db) => {
    const used = await loadUsed(db);
    const out = { ...FALLBACK };
    if (!used) return out;
    for (const [code, list] of Object.entries(used)) {
        const adopted = list.find(x => x.status === 'ADOPTED');
        if (adopted) out[code] = adopted;
    }
    return out;
};

// The version of an Act in force on a date (the latest one in use whose
// in_force_from is on or before it); the adopted one if none is.
const versionAt = async (db, actCode, date) => {
    const used = await loadUsed(db);
    const cur = (await current(db))[actCode] || FALLBACK[actCode];
    if (!used || !used[actCode] || !date) return cur;
    const d = dateStr(date);
    const candidates = used[actCode].filter(x => x.in_force_from && x.in_force_from <= d);
    if (!candidates.length) return cur;
    // the adopted one wins over a superseded one with the same date
    candidates.sort((a, b) => (a.in_force_from === b.in_force_from
        ? (a.status === 'ADOPTED' ? 1 : -1) : a.in_force_from.localeCompare(b.in_force_from)));
    return candidates[candidates.length - 1];
};

const actOfKey = (key) => String(key || '').split('.')[0];

// "s.144" (empty when the version has no number for it)
const refOf = (law, key) => {
    const v = law[actOfKey(key)];
    return (v && v.refs && v.refs[key]) || '';
};

// "s.144, Companies Act, Cap. 106" — or just "Companies Act, Cap. 106"
const citeText = (law, key) => {
    const v = law[actOfKey(key)];
    if (!v) return '';
    const ref = refOf(law, key);
    return ref ? `${ref}, ${v.citation}` : v.citation;
};

// "(s.144, Companies Act, Cap. 106)" — handy inside a sentence
const citeParen = (law, key) => {
    const t = citeText(law, key);
    return t ? ` (${t})` : '';
};

const cite = async (db, key) => citeText(await current(db), key);

// The Meetings settings, with the Companies Act taken from its adopted
// version (governance documents snapshot this, so a saved document keeps
// the Act it was made under).
const overlayGovernance = (settings, law) => {
    const c = law.COMPANIES || FALLBACK.COMPANIES;
    const refs = {};
    for (const [k, key] of Object.entries(GOVERNANCE_KEYS)) refs[k] = c.refs[key] || '';
    return {
        ...settings,
        act_name: c.citation,
        act_heading: c.heading,
        legal_references: refs,
        law: { act: 'COMPANIES', version_id: c.version_id, citation: c.citation, heading: c.heading, in_force_from: c.in_force_from },
    };
};

// ------------------------------------------------------------
// Who may do what
// ------------------------------------------------------------
const PREPARER_ROLES = ['Admin', 'Secretary', 'Assistant Secretary'];
const APPROVER_ROLES = ['Director'];
const hasRole = (user, roles) => (user.roles || []).some(r => roles.includes(r));
const canPrepare = (user) => hasRole(user, PREPARER_ROLES);
const canApprove = (user) => hasRole(user, APPROVER_ROLES);
const requirePreparer = (user) => {
    if (!canPrepare(user)) throw createError.forbidden('Only the Secretary, the Assistant Secretary or an Admin can prepare a version of an Act.');
};
const requireApprover = (user) => {
    if (!canApprove(user)) throw createError.forbidden('Only a Director can approve or reject a version of an Act.');
};

module.exports = {
    GOVERNANCE_KEYS, FALLBACK,
    tablesReady, loadUsed, current, versionAt, refOf, citeText, citeParen, cite, overlayGovernance, clearCache,
    canPrepare, canApprove, requirePreparer, requireApprover, PREPARER_ROLES, APPROVER_ROLES,
};
