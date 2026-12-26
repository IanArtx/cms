// ============================================================
// COMPANY RELATIONS — HOLDING STATUS (v1.97.0)
//
// Pending-pack item 14, settled 23 Dec 2026: the URA return (DT-2002,
// Section D Part 1) asks whether an incorporated taxpayer is a holding
// company, a subsidiary, both or neither. The answer is worked out from
// the companies recorded here, on the date asked (the end of the tax
// year), so it can never disagree with them:
//   SUBSIDIARY rows      → companies this company holds shares in
//   HOLDING_COMPANY rows → companies that hold this company
//   none in force → Neither · subsidiaries only → Holding
//   holding companies only → Subsidiary · both → Both
// Both companies hold no other company and are held by none (Ian,
// 23 Dec 2026), so nothing is entered now; the list is also the base
// for group accounting later (pending-pack item 15).
// Who may change it: Admin, Director, Treasurer (as the registration
// details). Every change is audited; an ended relation is kept.
// ============================================================

const { query } = require('../config/database');
const { createError } = require('../utils/errors');
const { logAction, ACTIONS, MODULES } = require('./auditService');

const SETTINGS = ['Admin', 'Director', 'Treasurer'];
const q = (client) => (client ? client.query.bind(client) : query);
const today = () => new Date().toISOString().slice(0, 10);

const ready = async (client) => (await q(client)(
    `SELECT 1 FROM information_schema.tables WHERE table_name = 'company_relations'`)).rows.length > 0;

const assertSettings = async (client, userId) => {
    const r = await client.query(`
        SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id
        WHERE  ur.user_id = $1 AND ur.revoked_at IS NULL AND r.is_active = TRUE`, [userId]);
    if (!r.rows.some(x => SETTINGS.includes(x.name))) {
        throw createError.forbidden('Only an Admin, a Director or the Treasurer can change the holding status.');
    }
};

const STATUS_LABEL = { NEITHER: 'Neither', HOLDING: 'Holding company', SUBSIDIARY: 'Subsidiary', BOTH: 'Both' };

const shape = (r) => ({
    id: r.id, relation: r.relation, name: r.name, tin: r.tin, country: r.country, address: r.address,
    percentage: parseFloat(r.percentage), from_date: r.from_date, to_date: r.to_date, notes: r.notes,
    ended_reason: r.ended_reason, created_by_name: r.created_by_name, created_at: r.created_at,
    updated_by_name: r.updated_by_name, updated_at: r.updated_at,
});

const SELECT = `
    SELECT cr.*, cr.from_date::text AS from_date, cr.to_date::text AS to_date,
           cu.first_name || ' ' || cu.last_name AS created_by_name, uu.first_name || ' ' || uu.last_name AS updated_by_name
    FROM   company_relations cr
    LEFT JOIN users cu ON cu.id = cr.created_by
    LEFT JOIN users uu ON uu.id = cr.updated_by`;

// The holding status on a date, with the companies in force then.
const holdingStatusOn = async (date = today(), client = null) => {
    if (!(await ready(client))) return { status: 'NEITHER', label: STATUS_LABEL.NEITHER, holdingCompanies: [], subsidiaries: [], date, ready: false };
    const rows = (await q(client)(`${SELECT}
        WHERE  cr.from_date <= $1 AND (cr.to_date IS NULL OR cr.to_date >= $1)
        ORDER  BY cr.relation, cr.name`, [date])).rows.map(shape);
    const holdingCompanies = rows.filter(r => r.relation === 'HOLDING_COMPANY');
    const subsidiaries = rows.filter(r => r.relation === 'SUBSIDIARY');
    const status = holdingCompanies.length && subsidiaries.length ? 'BOTH'
        : subsidiaries.length ? 'HOLDING' : holdingCompanies.length ? 'SUBSIDIARY' : 'NEITHER';
    return { status, label: STATUS_LABEL[status], holdingCompanies, subsidiaries, date, ready: true };
};

const list = async (client = null) => {
    if (!(await ready(client))) return { ready: false, relations: [], now: await holdingStatusOn(today(), client) };
    const rows = (await q(client)(`${SELECT} ORDER BY (cr.to_date IS NULL) DESC, cr.relation, cr.name`)).rows.map(shape);
    return { ready: true, relations: rows, now: await holdingStatusOn(today(), client) };
};

const clean = (v, max) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));
const validate = (b) => {
    if (!['HOLDING_COMPANY', 'SUBSIDIARY'].includes(b.relation)) throw createError.badRequest('Choose whether this company holds us or we hold it.');
    if (!clean(b.name, 200)) throw createError.badRequest('Give the company\'s name.');
    const pct = parseFloat(b.percentage);
    if (!(pct > 0 && pct <= 100)) throw createError.badRequest('The share held must be above 0 and at most 100%.');
    const tin = b.tin ? String(b.tin).replace(/\s+/g, '') : null;
    const country = clean(b.country, 80) || 'Uganda';
    if (tin && country.toLowerCase() === 'uganda' && !/^\d{10}$/.test(tin)) throw createError.badRequest('A Uganda TIN is 10 digits.');
    if (!b.from_date) throw createError.badRequest('Give the date the holding started.');
    if (b.to_date && b.to_date < b.from_date) throw createError.badRequest('The end date cannot be before the start date.');
    return { relation: b.relation, name: clean(b.name, 200), tin, country, address: clean(b.address, 1000), percentage: pct,
        from_date: b.from_date, to_date: b.to_date || null, notes: clean(b.notes, 2000) };
};

const add = async (client, body, userId) => {
    if (!(await ready(client))) throw createError.badRequest('Run the database updater (v1.97.0) first.');
    await assertSettings(client, userId);
    const v = validate(body);
    const r = await client.query(`
        INSERT INTO company_relations (relation, name, tin, country, address, percentage, from_date, to_date, notes, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [v.relation, v.name, v.tin, v.country, v.address, v.percentage, v.from_date, v.to_date, v.notes, userId]);
    await logAction(userId, ACTIONS.SYSTEM_CONFIG_CHANGED, MODULES.SYSTEM, {
        recordType: 'company_relations', recordId: r.rows[0].id, newValues: v,
        description: `${v.relation === 'SUBSIDIARY' ? 'Subsidiary' : 'Holding company'} recorded: ${v.name} (${v.percentage}%, from ${v.from_date})`,
        client,
    });
    return list(client);
};

const update = async (client, id, body, userId) => {
    await assertSettings(client, userId);
    const before = (await client.query('SELECT * FROM company_relations WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!before) throw createError.notFound('Not found.');
    if (!clean(body.reason, 500)) throw createError.badRequest('Give the reason for the change.');
    const ds = (d) => (d && d.toISOString ? d.toISOString().slice(0, 10) : d);
    const v = validate({ ...before, from_date: ds(before.from_date), to_date: ds(before.to_date), ...body });
    await client.query(`
        UPDATE company_relations SET relation = $2, name = $3, tin = $4, country = $5, address = $6, percentage = $7,
               from_date = $8, to_date = $9, notes = $10, ended_reason = COALESCE($11, ended_reason), updated_by = $12, updated_at = NOW()
        WHERE  id = $1`,
    [id, v.relation, v.name, v.tin, v.country, v.address, v.percentage, v.from_date, v.to_date, v.notes, v.to_date ? clean(body.reason, 500) : null, userId]);
    await logAction(userId, ACTIONS.SYSTEM_CONFIG_CHANGED, MODULES.SYSTEM, {
        recordType: 'company_relations', recordId: id, oldValues: before, newValues: v,
        description: `Related company changed: ${v.name} — ${clean(body.reason, 500)}`,
        client,
    });
    return list(client);
};

module.exports = { holdingStatusOn, list, add, update, STATUS_LABEL, ready };
