// ============================================================
// GLOBAL SEARCH CONTROLLER
// Powers the topbar search — one query fanned out across a few
// key modules, respecting the same view permissions those
// modules already enforce on their own list pages. Each category
// is skipped entirely (not just filtered) if the requester lacks
// the permission to view that module at all.
// ============================================================

const { query } = require('../config/database');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess } = require('../utils/response');
const referenceLookup = require('../services/referenceLookupService'); // v1.92.0

// v1.92.0 — what a code may show about its record to this person: the
// kind of record and where it is opened, always; its title only when the
// person may see that kind of record anyway.
const LABEL_PERMISSION = { documents: 'DOCUMENT_VIEW', transactions: 'FINANCE_VIEW_ALL', investments: 'INVESTMENT_VIEW' };
const forViewer = (hit, perms) => {
    if (!hit) return null;
    const need = LABEL_PERMISSION[hit.table];
    return { ...hit, label: need && !perms.includes(need) ? null : hit.label };
};

// ============================================================
// GLOBAL SEARCH
// GET /api/search?q=...
// Returns { members, transactions, documents, investments, events }
// — each an array (possibly empty), capped at 5 results per
// category so the dropdown stays compact.
// ============================================================
const globalSearch = asyncHandler(async (req, res) => {
    const q = (req.query.q || '').trim();
    if (q.length < 2) {
        throw createError.badRequest('Search term must be at least 2 characters');
    }
    const like = `%${q}%`;
    const perms = req.user.permissions || [];
    const has = (p) => perms.includes(p);

    const results = { references: [], members: [], transactions: [], documents: [], investments: [], events: [] };

    // v1.92.0 — a reference code or Document ID typed (or scanned) exactly:
    // the record it belongs to, first.
    if (referenceLookup.looksLikeCode(q)) {
        const hit = forViewer(await referenceLookup.resolve(q), perms);
        if (hit) {
            results.references.push({
                type: 'reference', id: `${hit.table || 'ref'}-${hit.record_id || hit.reference_code}`,
                label: `${hit.kind} ${hit.reference_code}`,
                subtitle: [hit.label, hit.public_id ? `Document ID ${hit.public_id}` : null].filter(Boolean).join(' · '),
                link: hit.link,
            });
        }
    }

    // Members — basic directory info, open to any authenticated user
    const membersResult = await query(`
        SELECT id, first_name, last_name, email
        FROM   users
        WHERE  is_active = TRUE
        -- v1.87.0 — only people who hold a role
        AND    EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.is_active = TRUE WHERE ur.user_id = users.id AND ur.revoked_at IS NULL)
        AND    (first_name ILIKE $1 OR last_name ILIKE $1 OR email ILIKE $1
                OR (first_name || ' ' || last_name) ILIKE $1)
        ORDER  BY first_name
        LIMIT  5
    `, [like]);
    results.members = membersResult.rows.map(u => ({
        type:     'member',
        id:       u.id,
        label:    `${u.first_name} ${u.last_name}`,
        subtitle: u.email,
        link:     `/users`,
    }));

    // Transactions — by reference code or description
    if (has('FINANCE_VIEW_ALL')) {
        const txResult = await query(`
            SELECT t.id, r.reference_code, t.description, t.amount, t.transaction_date
            FROM   transactions t
            JOIN   references_registry r ON r.id = t.reference_id
            WHERE  r.reference_code ILIKE $1 OR r.public_id ILIKE $1 OR t.description ILIKE $1
            ORDER  BY t.transaction_date DESC
            LIMIT  5
        `, [like]);
        results.transactions = txResult.rows.map(t => ({
            type:     'transaction',
            id:       t.id,
            label:    t.reference_code,
            subtitle: t.description,
            link:     `/transactions`,
        }));
    }

    // Documents — by title, reference code, or public ID
    if (has('DOCUMENT_VIEW')) {
        // v1.101.0 — documents of a meeting only for people who may read it
        const own = require('../services/internalMeetingService');
        const docParams = [like];
        const meetingRule = (await own.ready()) ? own.documentVisibleSql(req.user, docParams) : 'TRUE';
        const docResult = await query(`
            SELECT d.id, d.title, d.document_type
            FROM   documents d
            JOIN   references_registry r ON r.id = d.reference_id
            WHERE  (d.title ILIKE $1 OR r.reference_code ILIKE $1 OR r.public_id ILIKE $1)
            AND    d.status != 'SUPERSEDED'
            AND    d.owner_user_id IS NULL   -- v1.67.0: personal documents (share receipts) never appear in search
            AND    ${meetingRule}
            ORDER  BY d.created_at DESC
            LIMIT  5
        `, docParams);
        results.documents = docResult.rows.map(d => ({
            type:     'document',
            id:       d.id,
            label:    d.title,
            subtitle: d.document_type?.replace(/_/g, ' '),
            link:     `/documents`,
        }));
    }

    // Investments — by name
    if (has('INVESTMENT_VIEW')) {
        const invResult = await query(`
            SELECT i.id, i.name, r.reference_code
            FROM   investments i
            JOIN   references_registry r ON r.id = i.reference_id
            WHERE  i.name ILIKE $1 OR r.reference_code ILIKE $1 OR r.public_id ILIKE $1
            ORDER  BY i.created_at DESC
            LIMIT  5
        `, [like]);
        results.investments = invResult.rows.map(i => ({
            type:     'investment',
            id:       i.id,
            label:    i.name,
            subtitle: i.reference_code,
            link:     `/investments/${i.id}`,
        }));
    }

    // Events — by title
    const evResult = await query(`
        SELECT id, title, event_date
        FROM   events
        WHERE  title ILIKE $1
        ORDER  BY event_date DESC
        LIMIT  5
    `, [like]);
    results.events = evResult.rows.map(e => ({
        type:     'event',
        id:       e.id,
        label:    e.title,
        subtitle: e.event_date,
        link:     `/events`,
    }));

    sendSuccess(res, results);
});

// ============================================================
// RESOLVE ONE CODE (v1.92.0)
// GET /api/search/resolve?code=...
// The QR code on a printed document opens <app>/find/<code>; that page
// asks here what the code belongs to and then opens it.
// ============================================================
const resolveCode = asyncHandler(async (req, res) => {
    const code = String(req.query.code || '').trim();
    if (!referenceLookup.looksLikeCode(code)) throw createError.badRequest('That is not a reference code or Document ID.');
    const hit = forViewer(await referenceLookup.resolve(code), req.user.permissions || []);
    if (!hit) throw createError.notFound(`No record in this company has the code ${code}.`);
    sendSuccess(res, hit);
});

module.exports = { globalSearch, resolveCode };
