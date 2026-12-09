// ============================================================
// REFERENCE LOOKUP (v1.92.0)
//
// Requested 9 Dec 2026: "adopt some codes and generated QR codes that can
// be rendered on the sides that are searchable in the system like most
// German documents and letters".
//
// Every printed document now carries its reference code and its short
// Document ID (references_registry.public_id) down the left margin, and
// a QR code that opens <app>/find/<code>. This service turns such a code
// back into the record it belongs to: it finds the reference (by its
// public ID or its reference code, any letter case), then the table that
// uses that reference, and returns where in the system it is shown.
//
// It only says WHAT the code belongs to and WHERE it is opened — the page
// it points to still checks the person's own permissions, as always.
// ============================================================

const { query } = require('../config/database');

// table → what it is, and the page that shows it
// (`id` = the row's id; `ref` = the reference code, for list pages that
// can filter by it)
const TARGETS = [
    { table: 'documents',            kind: 'Document',            link: (r) => `/documents?doc=${r.id}`, label: 'title' },
    { table: 'company_meetings',     kind: 'Meeting',             link: (r) => `/meetings/${r.id}`, label: 'title' },
    { table: 'meeting_resolutions',  kind: 'Resolution',          link: (r) => `/meetings/resolutions/${r.id}`, label: 'title' },
    { table: 'transactions',         kind: 'Transaction',         link: (r, ref) => `/transactions?search=${encodeURIComponent(ref)}`, label: 'description' },
    { table: 'investments',          kind: 'Investment',          link: (r) => `/investments/${r.id}`, label: 'name' },
    { table: 'projects',             kind: 'Project',             link: (r) => `/projects/${r.id}`, label: 'name' },
    { table: 'mmf_accounts',         kind: 'Money market fund',   link: (r) => `/mmf/${r.id}` },
    { table: 'loans_received',       kind: 'Loan received',       link: (r) => `/loans/received/${r.id}` },
    { table: 'loans_given',          kind: 'Loan given',          link: (r) => `/loans/given/${r.id}` },
    { table: 'capital_goals',        kind: 'Capital goal',        link: (r) => `/capital-goals/${r.id}`, label: 'title' },
    { table: 'requisitions',         kind: 'Requisition',         link: () => '/requisitions' },
    { table: 'transfers',            kind: 'Transfer',            link: () => '/transfers' },
    { table: 'grants',               kind: 'Grant',               link: () => '/grants' },
    { table: 'grant_tranches',       kind: 'Grant tranche',       link: () => '/grants' },
    { table: 'events',               kind: 'Event',               link: () => '/events', label: 'title' },
    { table: 'fines',                kind: 'Fine',                link: () => '/fines' },
    { table: 'dividends',            kind: 'Dividend',            link: () => '/dividends' },
    { table: 'share_allotments',     kind: 'Share allotment',     link: () => '/share-capital' },
    { table: 'share_certificates',   kind: 'Share certificate',   link: () => '/share-capital' },
    { table: 'share_capital_change_requests', kind: 'Share capital change', link: () => '/share-capital' },
    { table: 'shareholder_contributions', kind: 'Contribution',   link: () => '/share-capital' },
    { table: 'capital_goal_pledges', kind: 'Pledge',              link: () => '/capital-goals' },
    { table: 'payment_acknowledgements', kind: 'Payment acknowledgement', link: () => '/payment-acknowledgements' },
    { table: 'tax_payments',         kind: 'Tax payment',         link: () => '/tax' },
    { table: 'tax_at_source',        kind: 'Tax withheld at source', link: () => '/tax' },
    { table: 'wht_withholdings',     kind: 'Withholding tax',     link: () => '/tax' },
    { table: 'wht_remittances',      kind: 'Withholding tax paid to URA', link: () => '/tax' },
    { table: 'member_savings',       kind: 'Savings',             link: () => '/savings' },
    { table: 'savings_handouts',     kind: 'Savings payout',      link: () => '/savings' },
    { table: 'side_fund_expenses',   kind: 'Side fund expense',   link: () => '/side-fund' },
];

// What may be typed or scanned: a Document ID (10 letters/digits) or a
// reference code (letters, digits and hyphens). Anything else is not a code.
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9-]{3,99}$/;
const looksLikeCode = (s) => CODE_RE.test(String(s || '').trim());

const resolve = async (rawCode) => {
    const code = String(rawCode || '').trim();
    if (!looksLikeCode(code)) return null;
    const ref = await query(
        `SELECT id, reference_code, public_id, record_type, created_at
           FROM references_registry
          WHERE UPPER(public_id) = UPPER($1) OR UPPER(reference_code) = UPPER($1)
          LIMIT 1`,
        [code],
    );
    if (!ref.rows.length) return null;
    const r = ref.rows[0];
    for (const t of TARGETS) {
        let row;
        try {
            const res = await query(
                `SELECT id${t.label ? `, ${t.label} AS label` : ''} FROM ${t.table} WHERE reference_id = $1 LIMIT 1`,
                [r.id],
            );
            row = res.rows[0];
        } catch (_) {
            continue; // a table this company's database does not have (yet)
        }
        if (row) {
            return {
                reference_code: r.reference_code,
                public_id: r.public_id,
                kind: t.kind,
                table: t.table,
                record_id: row.id,
                label: row.label || null,
                link: t.link(row, r.reference_code),
            };
        }
    }
    // A reference that no record uses (any more): still say what it was.
    return {
        reference_code: r.reference_code,
        public_id: r.public_id,
        kind: String(r.record_type || 'Record').replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase()),
        table: null,
        record_id: null,
        label: null,
        link: `/transactions?search=${encodeURIComponent(r.reference_code)}`,
    };
};

module.exports = { resolve, looksLikeCode, TARGETS };
