// ============================================================
// LAWS — the Acts the system cites, in versions (v1.94.0)
// Prefix: /api/laws
//
//   GET  /laws                         every Act: its provisions, its versions and their sections
//   GET  /laws/current                 the version of each Act in use (for citations on screen)
//   POST /laws/versions                prepare a new version (a copy of the one in use, or of any earlier one)
//   PATCH /laws/versions/:id           change a version still being prepared
//   POST /laws/versions/:id/submit     send it to the Directors
//   POST /laws/versions/:id/withdraw   take it back (with a reason)
//   POST /laws/versions/:id/approve    a Director adopts it (not the person who prepared it)
//   POST /laws/versions/:id/reject     a Director sends it back (with a reason)
//   POST /laws/provisions              add a provision of your own to an Act
//
// Who: the Secretary, the Assistant Secretary or an Admin prepares;
// a Director approves. Every step is in the audit log; the earlier
// version, with its section numbers, is never changed or removed.
// ============================================================

const { query, withTransaction } = require('../config/database');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess, sendCreated } = require('../utils/response');
const { logAction, ACTIONS, MODULES } = require('../services/auditService');
const { notifyMany } = require('../services/notificationService');
const { assertActionAllowed } = require('../services/personalAccessService');
const legal = require('../services/legalService');
const logger = require('../config/logger');

const trimOrNull = (v) => {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return s ? s : null;
};
const dateStr = (d) => {
    if (!d) return null;
    if (d instanceof Date) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return String(d).slice(0, 10);
};
const fullName = (u) => `${u.first_name || ''} ${u.last_name || ''}`.trim();

const assertReady = async () => {
    if (!(await legal.tablesReady({ query }))) {
        throw createError.conflict('Laws are not set up yet — run the v1.94.0 database update first.');
    }
};

const loadVersion = async (db, id, { lock = false } = {}) => {
    const r = await db.query(`
        SELECT v.*, a.code AS act_code, a.short_title
        FROM   legal_act_versions v JOIN legal_acts a ON a.id = v.act_id
        WHERE  v.id = $1 ${lock ? 'FOR UPDATE OF v' : ''}`, [Number(id) || 0]);
    if (!r.rows.length) throw createError.notFound('That version of the Act was not found.');
    return r.rows[0];
};

// People to tell: Directors (to approve) or those who prepare
const peopleWithRoles = async (db, roles, exceptId = null) => (await db.query(`
    SELECT DISTINCT u.id, u.email, u.first_name
    FROM   users u
    JOIN   user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
    JOIN   roles r ON r.id = ur.role_id
    WHERE  u.is_active = TRUE AND r.name = ANY($1::text[]) AND ($2::int IS NULL OR u.id <> $2)`, [roles, exceptId])).rows;

// ============================================================
// GET /laws
// ============================================================
const listLaws = asyncHandler(async (req, res) => {
    await assertReady();
    const acts = (await query(`SELECT * FROM legal_acts ORDER BY sort_order, id`)).rows;
    const provisions = (await query(`
        SELECT p.*, u.first_name || ' ' || u.last_name AS created_by_name
        FROM legal_provisions p LEFT JOIN users u ON u.id = p.created_by
        ORDER BY p.act_id, p.sort_order, p.id`)).rows;
    const versions = (await query(`
        SELECT v.*, v.in_force_from::text AS in_force_from,
               pu.first_name || ' ' || pu.last_name AS prepared_by_name,
               su.first_name || ' ' || su.last_name AS submitted_by_name,
               du.first_name || ' ' || du.last_name AS decided_by_name,
               bv.citation AS based_on_citation
        FROM   legal_act_versions v
        LEFT JOIN users pu ON pu.id = v.prepared_by
        LEFT JOIN users su ON su.id = v.submitted_by
        LEFT JOIN users du ON du.id = v.decided_by
        LEFT JOIN legal_act_versions bv ON bv.id = v.based_on_version_id
        ORDER  BY v.act_id,
                  CASE v.status WHEN 'PENDING_APPROVAL' THEN 0 WHEN 'DRAFT' THEN 1 WHEN 'ADOPTED' THEN 2 WHEN 'SUPERSEDED' THEN 3 ELSE 4 END,
                  v.in_force_from DESC, v.id DESC`)).rows;
    const sections = (await query(`SELECT version_id, provision_id, reference, note FROM legal_version_sections`)).rows;
    const out = acts.map(a => {
        const provs = provisions.filter(p => p.act_id === a.id);
        const vers = versions.filter(v => v.act_id === a.id).map(v => {
            const secs = {};
            for (const s of sections.filter(x => x.version_id === v.id)) secs[s.provision_id] = { reference: s.reference, note: s.note };
            return {
                ...v,
                sections: provs.map(p => ({
                    provision_id: p.id, key: p.key, title: p.title,
                    reference: (secs[p.id] && secs[p.id].reference) || '', note: (secs[p.id] && secs[p.id].note) || null,
                })),
                missing: provs.filter(p => p.built_in && !(secs[p.id] && secs[p.id].reference)).map(p => p.title),
                can_approve: v.status === 'PENDING_APPROVAL' && legal.canApprove(req.user)
                    && v.prepared_by !== req.user.id && v.submitted_by !== req.user.id,
            };
        });
        return {
            ...a,
            provisions: provs,
            versions: vers,
            adopted: vers.find(v => v.status === 'ADOPTED') || null,
            pending: vers.find(v => v.status === 'PENDING_APPROVAL') || null,
        };
    });
    sendSuccess(res, {
        acts: out,
        can_prepare: legal.canPrepare(req.user),
        can_approve: legal.canApprove(req.user),
    });
});

// ============================================================
// GET /laws/current — { COMPANIES: { citation, heading, refs, … }, … }
// ============================================================
const currentLaws = asyncHandler(async (req, res) => {
    sendSuccess(res, await legal.current({ query }));
});

// ============================================================
// POST /laws/versions — body { act_code, based_on_version_id?, citation?, heading?, in_force_from?, source?, notes? }
// A copy of the version in use (or of the one named), to be changed.
// ============================================================
const createVersion = asyncHandler(async (req, res) => {
    await assertReady();
    legal.requirePreparer(req.user);
    const act = (await query(`SELECT * FROM legal_acts WHERE code = $1`, [String(req.body.act_code || '')])).rows[0];
    if (!act) throw createError.badRequest('Choose the Act (act_code).');
    const created = await withTransaction(async (client) => {
        const open = await client.query(`
            SELECT citation, status FROM legal_act_versions
            WHERE act_id = $1 AND status IN ('DRAFT', 'PENDING_APPROVAL')`, [act.id]);
        if (open.rows.length) {
            const o = open.rows[0];
            throw createError.conflict(`"${o.citation}" is already ${o.status === 'DRAFT' ? 'being prepared' : 'waiting for a Director'} — finish, or withdraw, that one first.`);
        }
        let base;
        if (req.body.based_on_version_id) {
            base = (await client.query(`SELECT * FROM legal_act_versions WHERE id = $1 AND act_id = $2`, [Number(req.body.based_on_version_id) || 0, act.id])).rows[0];
            if (!base) throw createError.badRequest('The version to start from is not a version of this Act.');
        } else {
            base = (await client.query(`SELECT * FROM legal_act_versions WHERE act_id = $1 AND status = 'ADOPTED'`, [act.id])).rows[0];
        }
        const citation = trimOrNull(req.body.citation) || (base ? `${base.citation} (new version)` : act.short_title);
        const heading = trimOrNull(req.body.heading) || `THE ${citation.toUpperCase()}`;
        const inForce = trimOrNull(req.body.in_force_from) || dateStr(new Date());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(inForce)) throw createError.badRequest('"In force from" must be a date (YYYY-MM-DD).');
        if (citation.length > 200 || heading.length > 200) throw createError.badRequest('The citation and the heading may have at most 200 characters.');
        const ins = await client.query(`
            INSERT INTO legal_act_versions (act_id, citation, heading, in_force_from, source, notes, status, based_on_version_id, prepared_by)
            VALUES ($1,$2,$3,$4,$5,$6,'DRAFT',$7,$8) RETURNING *`,
        [act.id, citation, heading, inForce, trimOrNull(req.body.source), trimOrNull(req.body.notes), base ? base.id : null, req.user.id]);
        const v = ins.rows[0];
        if (base) {
            await client.query(`
                INSERT INTO legal_version_sections (version_id, provision_id, reference, note)
                SELECT $1, provision_id, reference, note FROM legal_version_sections WHERE version_id = $2`, [v.id, base.id]);
        }
        await logAction(req.user.id, ACTIONS.LAW_VERSION_PREPARED, MODULES.GOVERNANCE, {
            ipAddress: req.ip, recordType: 'legal_act_versions', recordId: v.id,
            newValues: { act: act.code, citation, based_on: base ? base.citation : null },
            description: `Started a new version of the ${act.short_title}: ${citation}${base ? ` (from ${base.citation})` : ''}`, client,
        });
        return v;
    });
    sendCreated(res, created, `New version "${created.citation}" started — change its citation and section numbers, then send it to the Directors.`);
});

// ============================================================
// PATCH /laws/versions/:id — body { citation?, heading?, in_force_from?, source?, notes?, sections?: { [provision_id|key]: reference } }
// ============================================================
const updateVersion = asyncHandler(async (req, res) => {
    await assertReady();
    legal.requirePreparer(req.user);
    const saved = await withTransaction(async (client) => {
        const v = await loadVersion(client, req.params.id, { lock: true });
        if (v.status !== 'DRAFT') throw createError.conflict('Only a version still being prepared can be changed — withdraw it first if it was sent to the Directors.');
        const sets = [];
        const params = [];
        const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
        if (req.body.citation !== undefined) {
            const c = trimOrNull(req.body.citation);
            if (!c || c.length > 200) throw createError.badRequest('Write how the Act is cited (at most 200 characters), e.g. "Companies Act, Cap. 106".');
            add('citation', c);
        }
        if (req.body.heading !== undefined) {
            const h = trimOrNull(req.body.heading);
            if (!h || h.length > 200) throw createError.badRequest('Write the heading printed on documents (at most 200 characters), e.g. "THE COMPANIES ACT, CAP. 106".');
            add('heading', h);
        }
        if (req.body.in_force_from !== undefined) {
            const d = trimOrNull(req.body.in_force_from);
            if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw createError.badRequest('"In force from" must be a date (YYYY-MM-DD).');
            add('in_force_from', d);
        }
        if (req.body.source !== undefined) add('source', trimOrNull(req.body.source));
        if (req.body.notes !== undefined) add('notes', trimOrNull(req.body.notes));
        let changedSections = 0;
        if (req.body.sections !== undefined) {
            const s = req.body.sections;
            if (!s || typeof s !== 'object' || Array.isArray(s)) throw createError.badRequest('sections must be an object { provision: "s.144" }.');
            const provs = (await client.query(`SELECT id, key FROM legal_provisions WHERE act_id = $1`, [v.act_id])).rows;
            for (const [k, val] of Object.entries(s)) {
                const p = provs.find(x => String(x.id) === String(k) || x.key === k);
                if (!p) throw createError.badRequest(`"${k}" is not a provision of this Act.`);
                const ref = String(val === null || val === undefined ? '' : val).trim();
                if (ref.length > 80) throw createError.badRequest('A section reference may have at most 80 characters.');
                await client.query(`
                    INSERT INTO legal_version_sections (version_id, provision_id, reference) VALUES ($1,$2,$3)
                    ON CONFLICT (version_id, provision_id) DO UPDATE SET reference = EXCLUDED.reference`, [v.id, p.id, ref]);
                changedSections++;
            }
        }
        if (sets.length) {
            params.push(v.id);
            await client.query(`UPDATE legal_act_versions SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
        } else if (!changedSections) {
            throw createError.badRequest('Nothing to change.');
        } else {
            await client.query('UPDATE legal_act_versions SET updated_at = NOW() WHERE id = $1', [v.id]);
        }
        await logAction(req.user.id, ACTIONS.LAW_VERSION_PREPARED, MODULES.GOVERNANCE, {
            ipAddress: req.ip, recordType: 'legal_act_versions', recordId: v.id,
            newValues: { ...req.body },
            description: `Changed the version being prepared: ${v.citation}`, client,
        });
        return loadVersion(client, v.id);
    });
    sendSuccess(res, saved, 'Saved');
});

// ============================================================
// POST /laws/versions/:id/submit
// ============================================================
const submitVersion = asyncHandler(async (req, res) => {
    await assertReady();
    legal.requirePreparer(req.user);
    let v;
    await withTransaction(async (client) => {
        v = await loadVersion(client, req.params.id, { lock: true });
        if (v.status !== 'DRAFT') throw createError.conflict('Only a version being prepared can be sent to the Directors.');
        const empty = (await client.query(`
            SELECT p.title FROM legal_provisions p
            LEFT JOIN legal_version_sections s ON s.provision_id = p.id AND s.version_id = $1
            WHERE p.act_id = $2 AND p.built_in AND COALESCE(s.reference, '') = ''`, [v.id, v.act_id])).rows;
        if (empty.length && !req.body.allow_missing) {
            const err = createError.badRequest(`These provisions have no section number yet: ${empty.map(e => e.title).join('; ')}. Fill them in (or send it anyway if the Act has no such section).`);
            err.details = { missing: empty.map(e => e.title) };
            throw err;
        }
        await client.query(`
            UPDATE legal_act_versions SET status = 'PENDING_APPROVAL', submitted_by = $2, submitted_at = NOW(), updated_at = NOW()
            WHERE id = $1`, [v.id, req.user.id]);
        await logAction(req.user.id, ACTIONS.LAW_VERSION_SUBMITTED, MODULES.GOVERNANCE, {
            ipAddress: req.ip, recordType: 'legal_act_versions', recordId: v.id, newValues: { citation: v.citation },
            description: `Sent "${v.citation}" to the Directors for approval`, client,
        });
    });
    const directors = await peopleWithRoles({ query }, legal.APPROVER_ROLES, req.user.id);
    notifyMany(directors, 'LAW_VERSION_PENDING', () => ({
        title: `To approve: ${v.citation}`,
        body: `${fullName(req.user)} prepared "${v.citation}" (the ${v.short_title} with its section numbers). Once approved, everything new cites it.`,
        link: '/laws', module: 'GOVERNANCE', recordType: 'legal_act_versions', recordId: v.id,
    })).catch(err => logger.warn(`Law version notifications failed: ${err.message}`));
    sendSuccess(res, await loadVersion({ query }, v.id), `Sent to the Directors — ${directors.length} told.`);
});

// ============================================================
// POST /laws/versions/:id/withdraw — body { reason }
// ============================================================
const withdrawVersion = asyncHandler(async (req, res) => {
    await assertReady();
    legal.requirePreparer(req.user);
    const reason = trimOrNull(req.body.reason);
    if (!reason || reason.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    const v = await withTransaction(async (client) => {
        const row = await loadVersion(client, req.params.id, { lock: true });
        if (!['DRAFT', 'PENDING_APPROVAL'].includes(row.status)) throw createError.conflict('Only a version being prepared or waiting for approval can be withdrawn.');
        await client.query(`
            UPDATE legal_act_versions SET status = 'WITHDRAWN', decision_reason = $2, updated_at = NOW() WHERE id = $1`, [row.id, reason]);
        await logAction(req.user.id, ACTIONS.LAW_VERSION_WITHDRAWN, MODULES.GOVERNANCE, {
            ipAddress: req.ip, recordType: 'legal_act_versions', recordId: row.id, newValues: { reason },
            description: `Withdrew "${row.citation}": ${reason}`, client,
        });
        return row;
    });
    sendSuccess(res, await loadVersion({ query }, v.id), 'Withdrawn');
});

// ============================================================
// POST /laws/versions/:id/approve — body { reason? }  (a Director)
// ============================================================
const approveVersion = asyncHandler(async (req, res) => {
    await assertReady();
    legal.requireApprover(req.user);
    await assertActionAllowed(req.user.id, 'ADOPT_LAWS');
    let v;
    let old = null;
    await withTransaction(async (client) => {
        v = await loadVersion(client, req.params.id, { lock: true });
        if (v.status !== 'PENDING_APPROVAL') throw createError.conflict('Only a version waiting for approval can be approved.');
        if (v.prepared_by === req.user.id || v.submitted_by === req.user.id) {
            throw createError.forbidden('You prepared this version — another Director approves it.');
        }
        old = (await client.query(`
            SELECT * FROM legal_act_versions WHERE act_id = $1 AND status = 'ADOPTED' FOR UPDATE`, [v.act_id])).rows[0] || null;
        if (old) {
            await client.query(`
                UPDATE legal_act_versions SET status = 'SUPERSEDED', superseded_at = NOW(), superseded_by_version_id = $2, updated_at = NOW()
                WHERE id = $1`, [old.id, v.id]);
        }
        await client.query(`
            UPDATE legal_act_versions SET status = 'ADOPTED', decided_by = $2, decided_at = NOW(), adopted_at = NOW(),
                   decision_reason = $3, updated_at = NOW()
            WHERE id = $1`, [v.id, req.user.id, trimOrNull(req.body.reason)]);
        await logAction(req.user.id, ACTIONS.LAW_VERSION_ADOPTED, MODULES.GOVERNANCE, {
            ipAddress: req.ip, recordType: 'legal_act_versions', recordId: v.id,
            oldValues: old ? { citation: old.citation, version_id: old.id } : null,
            newValues: { citation: v.citation, reason: trimOrNull(req.body.reason) },
            description: `Adopted "${v.citation}"${old ? ` in place of "${old.citation}" (kept as superseded)` : ''}`, client,
        });
    });
    legal.clearCache();
    const tell = await peopleWithRoles({ query }, [...legal.PREPARER_ROLES, ...legal.APPROVER_ROLES], req.user.id);
    notifyMany(tell, 'LAW_VERSION_ADOPTED', () => ({
        title: `Adopted: ${v.citation}`,
        body: `${fullName(req.user)} approved "${v.citation}". New documents and pages now cite it${old ? `; "${old.citation}" is kept as superseded` : ''}. Documents already made keep the Act they were made under — re-issue any that must cite the new one.`,
        link: '/laws', module: 'GOVERNANCE', recordType: 'legal_act_versions', recordId: v.id,
    })).catch(err => logger.warn(`Law version notifications failed: ${err.message}`));
    sendSuccess(res, await loadVersion({ query }, v.id), `"${v.citation}" is now in use.`);
});

// ============================================================
// POST /laws/versions/:id/reject — body { reason }  (a Director)
// ============================================================
const rejectVersion = asyncHandler(async (req, res) => {
    await assertReady();
    legal.requireApprover(req.user);
    const reason = trimOrNull(req.body.reason);
    if (!reason || reason.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    let v;
    await withTransaction(async (client) => {
        v = await loadVersion(client, req.params.id, { lock: true });
        if (v.status !== 'PENDING_APPROVAL') throw createError.conflict('Only a version waiting for approval can be rejected.');
        if (v.prepared_by === req.user.id || v.submitted_by === req.user.id) throw createError.forbidden('You prepared this version — another Director decides on it.');
        await client.query(`
            UPDATE legal_act_versions SET status = 'REJECTED', decided_by = $2, decided_at = NOW(), decision_reason = $3, updated_at = NOW()
            WHERE id = $1`, [v.id, req.user.id, reason]);
        await logAction(req.user.id, ACTIONS.LAW_VERSION_REJECTED, MODULES.GOVERNANCE, {
            ipAddress: req.ip, recordType: 'legal_act_versions', recordId: v.id, newValues: { reason },
            description: `Rejected "${v.citation}": ${reason}`, client,
        });
    });
    const tell = await peopleWithRoles({ query }, legal.PREPARER_ROLES, req.user.id);
    notifyMany(tell, 'LAW_VERSION_REJECTED', () => ({
        title: `Not approved: ${v.citation}`,
        body: `${fullName(req.user)} did not approve "${v.citation}": ${reason}. Start a new version from it to correct it.`,
        link: '/laws', module: 'GOVERNANCE', recordType: 'legal_act_versions', recordId: v.id,
    })).catch(err => logger.warn(`Law version notifications failed: ${err.message}`));
    sendSuccess(res, await loadVersion({ query }, v.id), 'Rejected');
});

// ============================================================
// POST /laws/provisions — body { act_code, title, used_for? }
// A provision of your own (e.g. the annual return), to keep its
// section numbers with each version. The system cites only its own.
// ============================================================
const addProvision = asyncHandler(async (req, res) => {
    await assertReady();
    legal.requirePreparer(req.user);
    const act = (await query(`SELECT * FROM legal_acts WHERE code = $1`, [String(req.body.act_code || '')])).rows[0];
    if (!act) throw createError.badRequest('Choose the Act (act_code).');
    const title = trimOrNull(req.body.title);
    if (!title || title.length > 200) throw createError.badRequest('Write what the provision is about (at most 200 characters).');
    const p = await withTransaction(async (client) => {
        const n = (await client.query(`SELECT COUNT(*)::int AS n FROM legal_provisions WHERE act_id = $1 AND NOT built_in`, [act.id])).rows[0].n + 1;
        const ins = await client.query(`
            INSERT INTO legal_provisions (act_id, key, title, used_for, built_in, sort_order, created_by)
            VALUES ($1,$2,$3,$4,FALSE,1000 + $5,$6) RETURNING *`,
        [act.id, `${act.code}.OWN_${n}_${Date.now().toString(36).toUpperCase()}`, title, trimOrNull(req.body.used_for), n, req.user.id]);
        await logAction(req.user.id, ACTIONS.LAW_VERSION_PREPARED, MODULES.GOVERNANCE, {
            ipAddress: req.ip, recordType: 'legal_provisions', recordId: ins.rows[0].id, newValues: { act: act.code, title },
            description: `Added the provision "${title}" to the ${act.short_title}`, client,
        });
        return ins.rows[0];
    });
    sendCreated(res, p, `"${title}" added — give it its section number in each version.`);
});

module.exports = {
    listLaws, currentLaws, createVersion, updateVersion, submitVersion, withdrawVersion, approveVersion, rejectVersion, addProvision,
};
