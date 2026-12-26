// ============================================================
// PLEDGE PAYMENTS, "I HAVE PAID", EARLIER MONEY, FINE PARDONS (v1.93.0)
//
// Requested directly (18 Dec 2026):
//   "The treasurer the records the accepted pledges as paid when paid.
//    In addition to this, when doing a contributions entry, the treasurer
//    can pick one's pledge as the record … on the pledger's side, they
//    can already confirm that they paid a pledge and the treasurer
//    confirms to perform the same action.
//    I would also llike that fines can be pardoned in general but that
//    record kept and even on pledges when one pays late.
//    I would also like that i can allocate previously contributed monies
//    that appear outside a pledge as one's pledges".
//
//   POST /capital-goals/pledges/:id/claims            the member: "I have paid"
//   POST /capital-goals/payment-claims/:id/withdraw   the member takes it back
//   GET  /capital-goals/payment-claims                waiting "I have paid" (Treasurer)
//   POST /capital-goals/payment-claims/:id/confirm    Treasurer: record it as paid
//   POST /capital-goals/payment-claims/:id/decline    Treasurer: decline, with a reason
//   GET  /capital-goals/contributions/:id/allocation  what can be allocated, and where
//   POST /capital-goals/contributions/:id/allocate    allocate earlier money to pledges
//   POST /fines/:id/pardon                            pardon any fine (record kept)
//
// Confirming a claim records the payment exactly like "Record payment"
// on the pledge (approvePledgePayment): a contribution, shares, lateness
// and fine by the date confirmed. Allocating earlier money records
// nothing new in the books — the contribution already exists; only how
// it counts in the goal changes, and no late fine is created.
// ============================================================

const { query, withTransaction } = require('../config/database');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess, sendCreated } = require('../utils/response');
const { logAction, ACTIONS, MODULES } = require('../services/auditService');
const { notify } = require('../services/notificationService');
const { assertActionAllowed } = require('../services/personalAccessService');
const { assertNotOwnRecord } = require('../services/approvalGuard');
const callService = require('../services/capitalGoalCallService');
const { normalizeDateInput } = require('../utils/dateUtils');

const num = (v) => (v === null || v === undefined || v === '' ? 0 : parseFloat(v));
const round = (n, dp = 2) => Math.round((Number(n) + Number.EPSILON) * 10 ** dp) / 10 ** dp;
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const hasRole = (user, roles) => (user.roles || []).some(r => roles.includes(r));
const today = () => new Date().toISOString().slice(0, 10);
const METHODS = ['BANK_TRANSFER', 'MOBILE_MONEY', 'CASH', 'CHEQUE', 'OTHER'];

const pledgeRow = async (runner, id, lock = false) => {
    const r = await runner.query(`
        SELECT p.*, mc.period, mc.capital_goal_id, mc.iteration1_deadline, mc.iteration2_deadline, mc.status AS call_status,
               g.title AS goal_title, cur.code AS currency_code, rr.reference_code,
               u.first_name || ' ' || u.last_name AS member_name
        FROM   capital_goal_pledges p
        JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
        JOIN   capital_goals g ON g.id = mc.capital_goal_id
        JOIN   currencies cur ON cur.id = p.currency_id
        JOIN   references_registry rr ON rr.id = p.reference_id
        JOIN   users u ON u.id = p.user_id
        WHERE  p.id = $1 ${lock ? 'FOR UPDATE OF p' : ''}`, [id]);
    return r.rows[0] || null;
};

const treasurers = async () => (await query(`
    SELECT DISTINCT u.id FROM users u
    JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
    JOIN roles r ON r.id = ur.role_id AND r.name IN ('Treasurer', 'Assistant Treasurer') AND r.is_active = TRUE
    WHERE u.is_active = TRUE`)).rows.map(r => r.id);

// ============================================================
// "I HAVE PAID" — the member
// ============================================================
const submitClaim = asyncHandler(async (req, res) => {
    const pledgeId = parseInt(req.params.id, 10);
    const amount = round(num(req.body.amount), 4);
    const paidDate = normalizeDateInput(req.body.paid_date);
    const method = String(req.body.method || '').toUpperCase();
    const reference = String(req.body.payment_reference || '').trim().slice(0, 120) || null;
    const note = String(req.body.note || '').trim() || null;
    if (!(amount > 0)) throw createError.badRequest('Give the amount you paid.');
    if (!paidDate) throw createError.badRequest('Give the date you paid.');
    if (paidDate > today()) throw createError.badRequest('The date paid cannot be in the future.');
    if (!METHODS.includes(method)) throw createError.badRequest('Choose how you paid.');

    const out = await withTransaction(async (client) => {
        const p = await pledgeRow(client, pledgeId, true);
        if (!p) throw createError.notFound('Pledge not found');
        if (p.user_id !== req.user.id) throw createError.forbidden('You can only say you paid your own pledge.');
        if (!['PENDING', 'PARTIAL'].includes(p.status)) throw createError.badRequest(`This pledge is ${p.status.toLowerCase()} — nothing is owed on it.`);
        const owed = round(num(p.pledged_amount) - num(p.amount_settled), 4);
        if (amount > owed + 0.0001) throw createError.badRequest(`Only ${p.currency_code} ${fmt(owed)} is still owed on this pledge.`);
        const waiting = await client.query(`SELECT id FROM capital_goal_payment_claims WHERE pledge_id = $1 AND status = 'WAITING'`, [pledgeId]);
        if (waiting.rows.length) throw createError.badRequest('You already said you paid this pledge — wait for the Treasurer to confirm it, or withdraw it first.');
        const ins = await client.query(`
            INSERT INTO capital_goal_payment_claims (pledge_id, user_id, amount, paid_date, method, payment_reference, note)
            VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [pledgeId, req.user.id, amount, paidDate, method, reference, note]);
        await logAction(req.user.id, ACTIONS.PLEDGE_PAYMENT_CLAIMED, MODULES.FINANCE, {
            ipAddress: req.ip, recordType: 'capital_goal_payment_claims', recordId: ins.rows[0].id,
            newValues: { pledgeId, amount, paidDate, method, reference },
            description: `${p.member_name} says pledge ${p.reference_code} (${p.goal_title}, ${p.period}) was paid: ${p.currency_code} ${fmt(amount)} on ${paidDate} by ${method.replace('_', ' ').toLowerCase()}${reference ? ` (${reference})` : ''}`,
            client,
        });
        return { id: ins.rows[0].id, p };
    });
    for (const uid of await treasurers()) {
        if (uid === req.user.id) continue;
        notify({
            userId: uid, type: 'PLEDGE_PAYMENT_CLAIMED',
            title: `${out.p.member_name} says a pledge was paid`,
            body: `${out.p.currency_code} ${fmt(amount)} on ${paidDate} for pledge ${out.p.reference_code} (${out.p.goal_title}, ${out.p.period}). Check the account and confirm it.`,
            link: `/capital-goals/monthly-calls/${out.p.monthly_call_id}#approvals`, module: 'FINANCE',
            recordType: 'capital_goal_payment_claims', recordId: out.id,
        });
    }
    sendCreated(res, { claim_id: out.id }, 'Thank you — the Treasurer will confirm the payment once it is seen in the account.');
});

const withdrawClaim = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const r = await query(`UPDATE capital_goal_payment_claims SET status = 'WITHDRAWN', decided_at = NOW(), decided_by = $2
                           WHERE id = $1 AND user_id = $2 AND status = 'WAITING' RETURNING id`, [id, req.user.id]);
    if (!r.rows.length) throw createError.badRequest('Only your own claim that is still waiting can be withdrawn.');
    sendSuccess(res, { id }, 'Withdrawn.');
});

const listClaims = asyncHandler(async (req, res) => {
    const status = String(req.query.status || 'WAITING').toUpperCase();
    const r = await query(`
        SELECT c.*, rr.reference_code AS pledge_reference, p.pledged_amount, p.amount_settled, p.iteration, p.currency_id,
               cur.code AS currency_code, mc.id AS monthly_call_id, mc.period, mc.iteration1_deadline, g.title AS goal_title,
               u.first_name || ' ' || u.last_name AS member_name,
               d.first_name || ' ' || d.last_name AS decided_by_name
        FROM   capital_goal_payment_claims c
        JOIN   capital_goal_pledges p ON p.id = c.pledge_id
        JOIN   references_registry rr ON rr.id = p.reference_id
        JOIN   currencies cur ON cur.id = p.currency_id
        JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
        JOIN   capital_goals g ON g.id = mc.capital_goal_id
        JOIN   users u ON u.id = c.user_id
        LEFT JOIN users d ON d.id = c.decided_by
        WHERE  ($1 = 'ALL' OR c.status = $1)
        ORDER  BY c.created_at ${status === 'WAITING' ? 'ASC' : 'DESC'}
        LIMIT  200`, [status]);
    sendSuccess(res, r.rows);
});

const confirmClaim = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const accountId = parseInt(req.body.account_id, 10);
    if (!accountId) throw createError.badRequest('Choose the account the money came into.');
    const claim = (await query('SELECT * FROM capital_goal_payment_claims WHERE id = $1', [id])).rows[0];
    if (!claim) throw createError.notFound('Claim not found');
    if (claim.status !== 'WAITING') throw createError.badRequest(`This claim is already ${claim.status.toLowerCase()}.`);
    // the four-eyes rule of pledge payments: not the member's own
    await assertNotOwnRecord(req, null, 'capital_goal_pledges', claim.pledge_id, ['user_id'], 'pledge payment');
    const amount = req.body.amount ? round(num(req.body.amount), 4) : num(claim.amount);
    const paidDate = normalizeDateInput(req.body.paid_date) || normalizeDateInput(claim.paid_date);

    const result = await withTransaction(async (client) => {
        const locked = (await client.query('SELECT * FROM capital_goal_payment_claims WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (locked.status !== 'WAITING') throw createError.badRequest(`This claim is already ${locked.status.toLowerCase()}.`);
        const r = await callService.approvePledgePayment(client, {
            pledgeId: claim.pledge_id, amount, accountId, approvedByUserId: req.user.id, paidDate,
            notes: `Confirmed from the member's "I have paid" (${claim.method.replace('_', ' ').toLowerCase()}${claim.payment_reference ? `, ${claim.payment_reference}` : ''})`,
        });
        await client.query(`UPDATE capital_goal_payment_claims SET status = 'CONFIRMED', decided_by = $2, decided_at = NOW(), payment_id = $3
                            WHERE id = $1`, [id, req.user.id, r.paymentId]);
        await logAction(req.user.id, ACTIONS.PLEDGE_PAYMENT_CLAIM_CONFIRMED, MODULES.FINANCE, {
            ipAddress: req.ip, recordType: 'capital_goal_payment_claims', recordId: id,
            description: `"I have paid" ${id} confirmed: ${fmt(amount)} recorded on ${paidDate}${r.isLate ? ` (${r.daysLate} day(s) late, fine ${r.fine ? fmt(r.fine.amount) : '—'})` : ''}`,
            client,
        });
        return r;
    });
    sendSuccess(res, result, result.isLate && !result.fine
        ? `Payment recorded — ${result.daysLate} day(s) late. No late fine applies.` // v1.98.1
        : result.isLate
        ? `Payment recorded — ${result.daysLate} day(s) late, a ${result.fine.percentage}% fine (${fmt(result.fine.amount)}) was assigned. It can be pardoned under Fines.`
        : 'Payment recorded and shares issued.');
});

const declineClaim = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim();
    if (reason.length < 5) throw createError.badRequest('Say why (at least 5 characters) — the member is told.');
    const r = await query(`UPDATE capital_goal_payment_claims SET status = 'DECLINED', decided_by = $2, decided_at = NOW(), decline_reason = $3
                           WHERE id = $1 AND status = 'WAITING' RETURNING *`, [id, req.user.id, reason]);
    if (!r.rows.length) throw createError.badRequest('Only a claim that is still waiting can be declined.');
    const c = r.rows[0];
    const p = await pledgeRow({ query }, c.pledge_id);
    await logAction(req.user.id, ACTIONS.PLEDGE_PAYMENT_CLAIM_DECLINED, MODULES.FINANCE, {
        ipAddress: req.ip, recordType: 'capital_goal_payment_claims', recordId: id,
        description: `"I have paid" for pledge ${p.reference_code} (${fmt(num(c.amount))} on ${normalizeDateInput(c.paid_date)}) declined: ${reason}`,
    });
    notify({
        userId: c.user_id, type: 'PLEDGE_PAYMENT_CLAIM_DECLINED',
        title: 'Your payment could not be confirmed',
        body: `${p.currency_code} ${fmt(num(c.amount))} you said you paid on ${normalizeDateInput(c.paid_date)} for pledge ${p.reference_code} was not confirmed: ${reason}`,
        link: '/capital-goals?tab=mine', module: 'FINANCE', recordType: 'capital_goal_payment_claims', recordId: id,
    });
    sendSuccess(res, { id }, 'Declined — the member was told why.');
});

// ============================================================
// A MEMBER'S PLEDGES STILL OWED — for Record Contribution's "This pays a
// pledge" (Treasurer).
// GET /capital-goals/members/:userId/open-pledges
// ============================================================
const memberOpenPledges = asyncHandler(async (req, res) => {
    const userId = parseInt(req.params.userId, 10);
    const r = await query(`
        SELECT p.id, p.iteration, p.status, p.pledged_amount, p.amount_settled, p.currency_id, cur.code AS currency_code,
               rr.reference_code, mc.id AS monthly_call_id, mc.period, mc.iteration1_deadline::text AS iteration1_deadline,
               mc.iteration2_deadline::text AS iteration2_deadline, g.id AS goal_id, g.title AS goal_title,
               (p.pledged_amount - p.amount_settled) AS owed,
               (SELECT row_to_json(c) FROM capital_goal_payment_claims c WHERE c.pledge_id = p.id AND c.status = 'WAITING' LIMIT 1) AS waiting_claim
        FROM   capital_goal_pledges p
        JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
        JOIN   capital_goals g ON g.id = mc.capital_goal_id
        JOIN   currencies cur ON cur.id = p.currency_id
        JOIN   references_registry rr ON rr.id = p.reference_id
        WHERE  p.user_id = $1 AND p.status IN ('PENDING', 'PARTIAL') AND p.pledged_amount > p.amount_settled
        AND    COALESCE(p.is_system_generated, FALSE) = FALSE AND g.status NOT IN ('CANCELLED', 'PROPOSED', 'REJECTED')
        ORDER  BY mc.period, p.iteration`, [userId]);
    sendSuccess(res, r.rows);
});

// ============================================================
// EARLIER MONEY → PLEDGES
// ============================================================
// What of a contribution can still be allocated: the part paid through
// no pledge at all, plus the part that was put on a pledge the system
// made up before v1.90.0 ("without a pledge" too).
const allocatable = async (runner, contributionId) => {
    const c = (await runner.query(`
        SELECT sc.*, sc.contribution_date::text AS cdate, cur.code AS currency_code, rr.reference_code,
               u.first_name || ' ' || u.last_name AS member_name,
               (SELECT t.id FROM transactions t WHERE t.contribution_id = sc.id ORDER BY t.id LIMIT 1) AS transaction_id
        FROM   shareholder_contributions sc
        JOIN   currencies cur ON cur.id = sc.currency_id
        JOIN   references_registry rr ON rr.id = sc.reference_id
        JOIN   users u ON u.id = sc.user_id
        WHERE  sc.id = $1`, [contributionId])).rows[0];
    if (!c) return null;
    const pays = (await runner.query(`
        SELECT pp.id, pp.amount, pp.pledge_id, COALESCE(p.is_system_generated, FALSE) AS is_system
        FROM   capital_goal_pledge_payments pp JOIN capital_goal_pledges p ON p.id = pp.pledge_id
        WHERE  pp.shareholder_contribution_id = $1 ORDER BY pp.id`, [contributionId])).rows;
    const onPledges = pays.reduce((s, p) => s + num(p.amount), 0);
    const onSystem = pays.filter(p => p.is_system).reduce((s, p) => s + num(p.amount), 0);
    const unpledged = Math.max(0, num(c.amount) - onPledges);
    return { c, pays, unpledged: round(unpledged, 4), onSystem: round(onSystem, 4), available: round(unpledged + onSystem, 4) };
};

const allocationOptions = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const a = await allocatable({ query }, id);
    if (!a) throw createError.notFound('Contribution not found');
    if (a.c.status !== 'APPROVED') throw createError.badRequest('Only an approved contribution can be allocated.');
    const goalId = a.c.capital_goal_id || (req.query.goal_id ? parseInt(req.query.goal_id, 10) : null);
    let months = [];
    let goal = null;
    if (goalId) {
        goal = (await query(`SELECT id, title, currency_id, effective_from, start_date, goal_type FROM capital_goals WHERE id = $1`, [goalId])).rows[0] || null;
    }
    if (goal && goal.goal_type) {
        const eff = callService.effectivePeriodOf(goal);
        months = (await query(`
            SELECT mc.id, mc.period, mc.status, mc.monthly_target, mc.iteration1_deadline::text AS iteration1_deadline,
                   COALESCE((SELECT json_agg(json_build_object(
                        'id', p.id, 'iteration', p.iteration, 'status', p.status, 'reference_code', rr.reference_code,
                        'pledged_amount', p.pledged_amount, 'amount_settled', p.amount_settled, 'currency_id', p.currency_id,
                        'is_system_generated', COALESCE(p.is_system_generated, FALSE)) ORDER BY p.iteration)
                     FROM capital_goal_pledges p JOIN references_registry rr ON rr.id = p.reference_id
                     WHERE p.monthly_call_id = mc.id AND p.user_id = $2), '[]') AS pledges
            FROM   capital_goal_monthly_calls mc
            WHERE  mc.capital_goal_id = $1 AND mc.period >= $3
            ORDER  BY mc.period`, [goal.id, a.c.user_id, eff])).rows;
    }
    sendSuccess(res, {
        contribution: {
            id: a.c.id, reference_code: a.c.reference_code, member_name: a.c.member_name, user_id: a.c.user_id,
            amount: num(a.c.amount), currency_id: a.c.currency_id, currency_code: a.c.currency_code, date: a.c.cdate,
            capital_goal_id: a.c.capital_goal_id,
        },
        available: a.available, without_pledge: a.unpledged, on_system_pledges: a.onSystem,
        goal, months,
    });
});

// Takes `amount` off the payments the system put on made-up pledges for
// this contribution (newest first), so the money can go to a real pledge.
const takeFromSystemPledges = async (client, a, amount, userId) => {
    let need = amount;
    for (const pay of [...a.pays].filter(p => p.is_system).reverse()) {
        if (need <= 0.0001) break;
        const row = (await client.query('SELECT * FROM capital_goal_pledge_payments WHERE id = $1 FOR UPDATE', [pay.id])).rows[0];
        if (!row) continue;
        const take = Math.min(need, num(row.amount));
        const left = round(num(row.amount) - take, 4);
        const factor = num(row.amount) > 0 ? left / num(row.amount) : 0;
        if (left <= 0.0001) {
            await client.query('DELETE FROM capital_goal_payment_applications WHERE payment_id = $1', [row.id]);
            await client.query('DELETE FROM capital_goal_pledge_payments WHERE id = $1', [row.id]);
        } else {
            await client.query('UPDATE capital_goal_payment_applications SET amount = amount * $2 WHERE payment_id = $1', [row.id, factor]);
            await client.query('UPDATE capital_goal_pledge_payments SET amount = $2, converted_amount_goal_currency = converted_amount_goal_currency * $3 WHERE id = $1',
                [row.id, left, factor]);
        }
        await client.query(`
            UPDATE capital_goal_pledges
            SET    amount_settled = GREATEST(amount_settled - $2, 0), pledged_amount = GREATEST(pledged_amount - $2, 0),
                   offered_amount = GREATEST(COALESCE(offered_amount, pledged_amount) - $2, 0),
                   review_notes = COALESCE(review_notes || ' ', '') || $3
            WHERE  id = $1`, [row.pledge_id, take, `${fmt(take)} moved to a pledge by user ${userId} (v1.93.0 allocation).`]);
        need = round(need - take, 4);
    }
};

const allocate = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim();
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (reason.length < 5) throw createError.badRequest('Give the reason (at least 5 characters), e.g. "paid in March for the March pledge".');
    if (!items.length) throw createError.badRequest('Choose at least one month and an amount.');
    if (!hasRole(req.user, ['Treasurer', 'Assistant Treasurer', 'Admin'])) {
        throw createError.forbidden('Earlier money is allocated to pledges by the Treasurer, the Assistant Treasurer or an Admin.');
    }

    const done = await withTransaction(async (client) => {
        await client.query('SELECT id FROM shareholder_contributions WHERE id = $1 FOR UPDATE', [id]);
        const a = await allocatable(client, id);
        if (!a) throw createError.notFound('Contribution not found');
        if (a.c.status !== 'APPROVED') throw createError.badRequest('Only an approved contribution can be allocated.');
        const total = round(items.reduce((s, it) => s + num(it.amount), 0), 4);
        if (!(total > 0)) throw createError.badRequest('The amounts must be more than zero.');
        if (total > a.available + 0.0001) {
            throw createError.badRequest(`Only ${a.c.currency_code} ${fmt(a.available)} of ${a.c.reference_code} is outside a pledge — the amounts add up to ${fmt(total)}.`);
        }
        if (!a.c.transaction_id) throw createError.badRequest('The ledger entry of this contribution was not found.');

        // first from the money outside any pledge, then from made-up pledges
        const fromSystem = round(Math.max(0, total - a.unpledged), 4);
        if (fromSystem > 0) await takeFromSystemPledges(client, a, fromSystem, req.user.id);

        const results = [];
        for (const it of items) {
            const amount = round(num(it.amount), 4);
            if (!(amount > 0)) continue;
            const call = (await client.query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1 FOR UPDATE', [parseInt(it.monthly_call_id, 10)])).rows[0];
            if (!call) throw createError.badRequest('A month chosen does not exist.');
            const goal = (await client.query('SELECT * FROM capital_goals WHERE id = $1', [call.capital_goal_id])).rows[0];
            if (a.c.capital_goal_id && a.c.capital_goal_id !== goal.id) {
                throw createError.badRequest(`${a.c.reference_code} belongs to another goal — move it to "${goal.title}" first (goal › Contributions › Move…).`);
            }
            if (callService.isHistoricalPeriod(call.period, goal)) {
                throw createError.badRequest(`${call.period} is before the goal was adopted — its money is already counted from the contributions.`);
            }
            // the member's open pledge that month (round 1 first), else a new one
            let pledge = (await client.query(`
                SELECT * FROM capital_goal_pledges
                WHERE  monthly_call_id = $1 AND user_id = $2 AND status IN ('PENDING', 'PARTIAL')
                AND    COALESCE(is_system_generated, FALSE) = FALSE
                ORDER  BY iteration LIMIT 1 FOR UPDATE`, [call.id, a.c.user_id])).rows[0];
            let created = false;
            if (pledge) {
                if (pledge.currency_id !== a.c.currency_id) {
                    throw createError.badRequest(`The ${call.period} pledge is in another currency than ${a.c.reference_code} (${a.c.currency_code}).`);
                }
                const owed = round(num(pledge.pledged_amount) - num(pledge.amount_settled), 4);
                if (amount > owed + 0.0001) {
                    throw createError.badRequest(`Only ${a.c.currency_code} ${fmt(owed)} is still owed on the ${call.period} pledge — allocate at most that, or another month.`);
                }
            } else {
                const r1 = await client.query(`SELECT id, status FROM capital_goal_pledges WHERE monthly_call_id = $1 AND user_id = $2 AND iteration = 1`, [call.id, a.c.user_id]);
                if (r1.rows.length) {
                    throw createError.badRequest(`${a.c.member_name}'s ${call.period} pledge is ${r1.rows[0].status.toLowerCase()} — nothing more can be put on it.`);
                }
                const baseline = await callService.computeIteration1Baseline(client, call);
                const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('../services/referenceService');
                const { referenceId } = await generateReference(client, MODULE_CODES.CAPITAL_GOAL, 'CALL', 'capital_goal_pledges', req.user.id);
                pledge = (await client.query(`
                    INSERT INTO capital_goal_pledges (reference_id, monthly_call_id, user_id, iteration, currency_id, pledged_amount,
                        baseline_amount_snapshot, status, offered_amount, accepted_at, accepted_by, allocated_from_earlier, submitted_at)
                    VALUES ($1, $2, $3, 1, $4, $5, $6, 'PENDING', $5, NOW(), $7, TRUE, $8::date)
                    RETURNING *`, [referenceId, call.id, a.c.user_id, a.c.currency_id, amount, baseline, req.user.id, a.c.cdate])).rows[0];
                await linkReferenceToRecord(client, referenceId, pledge.id);
                created = true;
            }
            const s = await callService.settleApprovedContributionIntoPledge(client, {
                pledge, monthlyCall: call, capitalGoal: goal, amount,
                transactionId: a.c.transaction_id, contributionId: a.c.id, accountId: a.c.account_id,
                effectiveDate: a.c.cdate, approvedByUserId: req.user.id,
                notes: `Earlier money from ${a.c.reference_code}: ${reason}`, skipBaselineCap: true,
                isAllocation: true, allocationReason: reason,
            });
            results.push({ period: call.period, amount, pledgeId: pledge.id, created, paymentId: s.paymentId });
            if (!a.c.capital_goal_id && (await callService.goalColumnReady(client))) {
                await client.query('UPDATE shareholder_contributions SET capital_goal_id = $1, goal_assigned_by = $2, goal_assigned_at = NOW() WHERE id = $3',
                    [goal.id, req.user.id, a.c.id]);
                a.c.capital_goal_id = goal.id;
            }
        }
        const text = `${a.c.currency_code} ${fmt(total)} of ${a.c.reference_code} (${a.c.member_name}, ${a.c.cdate}) allocated to ` +
            results.map(r => `${r.period} ${fmt(r.amount)}${r.created ? ' (new pledge)' : ''}`).join(', ');
        await logAction(req.user.id, ACTIONS.CONTRIBUTION_ALLOCATED_TO_PLEDGES, MODULES.FINANCE, {
            ipAddress: req.ip, recordType: 'shareholder_contributions', recordId: a.c.id,
            newValues: { items: results, reason }, description: `${text} — ${reason}`, client,
        });
        return { text, results, member: a.c.user_id };
    });
    notify({
        userId: done.member, type: 'CONTRIBUTION_ALLOCATED_TO_PLEDGES',
        title: 'Earlier money was put on your pledges',
        body: `${done.text}. No new payment was recorded and no fine applies.`,
        link: '/capital-goals?tab=mine', module: 'FINANCE',
    });
    sendSuccess(res, done.results, `Allocated: ${done.text}.`);
});

// ============================================================
// PARDON ANY FINE — Treasurer, Assistant Treasurer, Admin or Director;
// never one's own; with a reason. The fine stays on record (WAIVED, who,
// when, why). A fine already paid, or being settled from savings, is not
// pardoned (that would need money back).
// ============================================================
const PARDON_ROLES = ['Treasurer', 'Assistant Treasurer', 'Admin', 'Director'];
const pardonFine = asyncHandler(async (req, res) => {
    if (!hasRole(req.user, PARDON_ROLES)) throw createError.forbidden('A fine is pardoned by a Treasurer, an Assistant Treasurer, an Admin or a Director.');
    await assertActionAllowed(req.user.id, 'PARDON_FINES');
    const id = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim();
    if (reason.length < 5) throw createError.badRequest('Give the reason for the pardon (at least 5 characters).');
    const out = await withTransaction(async (client) => {
        const r = await client.query(`
            SELECT f.*, cur.code AS currency_code, rr.reference_code, u.first_name || ' ' || u.last_name AS member_name
            FROM   fines f JOIN currencies cur ON cur.id = f.currency_id
            JOIN   references_registry rr ON rr.id = f.reference_id JOIN users u ON u.id = f.user_id
            WHERE  f.id = $1 FOR UPDATE OF f`, [id]);
        const f = r.rows[0];
        if (!f) throw createError.notFound('Fine not found');
        if (f.user_id === req.user.id) throw createError.forbidden('You cannot pardon your own fine — another Treasurer, Assistant Treasurer, Admin or Director must.');
        if (f.status !== 'OUTSTANDING') throw createError.badRequest(`This fine is already ${f.status === 'WAIVED' ? 'pardoned' : f.status.toLowerCase()}.`);
        const inSettlement = await client.query(`
            SELECT 1 FROM savings_fine_settlement_items i JOIN savings_fine_settlements s ON s.id = i.settlement_id
            WHERE  i.fine_id = $1 AND s.status IN ('PENDING_CONFIRMATION', 'PENDING_APPROVAL') LIMIT 1`, [id]);
        if (inSettlement.rows.length) throw createError.badRequest('This fine is being settled from savings — finish or reject that settlement first.');
        await client.query(`UPDATE fines SET status = 'WAIVED', waived_at = NOW(), waived_by = $2, waive_reason = $3 WHERE id = $1`, [id, req.user.id, reason]);
        const late = await client.query(`
            SELECT rr.reference_code, mc.period FROM capital_goal_pledge_payments pp
            JOIN capital_goal_pledges p ON p.id = pp.pledge_id JOIN references_registry rr ON rr.id = p.reference_id
            JOIN capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id WHERE pp.fine_id = $1 LIMIT 1`, [id]);
        const about = late.rows.length ? ` (late payment of pledge ${late.rows[0].reference_code}, ${late.rows[0].period})` : '';
        await logAction(req.user.id, ACTIONS.FINE_WAIVED, MODULES.FINANCE, {
            ipAddress: req.ip, recordType: 'fines', recordId: id,
            oldValues: { status: 'OUTSTANDING' }, newValues: { status: 'WAIVED', reason },
            description: `Fine ${f.reference_code} of ${f.member_name}${about} — ${f.currency_code} ${fmt(num(f.amount))} pardoned: ${reason}`,
            client,
        });
        return { f, about };
    });
    notify({
        userId: out.f.user_id, type: 'FINE_PARDONED',
        title: 'A fine was pardoned',
        body: `Fine ${out.f.reference_code}${out.about} — ${out.f.currency_code} ${fmt(num(out.f.amount))} — was pardoned and no longer has to be paid. Reason: ${reason}`,
        link: '/fines', module: 'FINANCE', recordType: 'fines', recordId: id,
    });
    sendSuccess(res, { id }, `Fine ${out.f.reference_code} pardoned. It stays on record as pardoned, with your reason.`);
});

// ============================================================
// v1.97.0 — ROUND 2: each reserve is asked; the member confirms,
// changes or drops it. Goal information is visible to every member.
// ============================================================
const myReserveRequests = asyncHandler(async (req, res) => {
    const rows = await callService.getMyReserveRequests({ query }, req.user.id);
    sendSuccess(res, { requests: rows });
});
const reserveRequest = asyncHandler(async (req, res) => {
    const out = await callService.getReserveRequest({ query }, parseInt(req.params.id, 10));
    out.mine = out.user_id === req.user.id;
    sendSuccess(res, out);
});
const answerReserve = asyncHandler(async (req, res) => {
    const out = await withTransaction(async (client) => callService.answerReserveRequest(client, {
        requestId: parseInt(req.params.id, 10), userId: req.user.id,
        answer: String(req.body.answer || '').toUpperCase(), amount: req.body.amount, note: req.body.note,
    }));
    sendSuccess(res, out, out.message || 'Answer saved');
});
const callReserveRequests = asyncHandler(async (req, res) => {
    sendSuccess(res, await callService.getCallReserveRequests({ query }, parseInt(req.params.id, 10)));
});
const setRound2Fines = asyncHandler(async (req, res) => {
    const out = await withTransaction(async (client) => callService.setRound2Fines(client, {
        goalId: parseInt(req.params.id, 10), enabled: !!req.body.enabled, reason: req.body.reason, userId: req.user.id,
    }));
    sendSuccess(res, out, `Round-2 fines turned ${out.round2_fines_enabled ? 'on' : 'off'}`);
});

module.exports = {
    submitClaim, withdrawClaim, listClaims, confirmClaim, declineClaim, memberOpenPledges,
    allocationOptions, allocate, pardonFine, METHODS,
    myReserveRequests, reserveRequest, answerReserve, callReserveRequests, setRound2Fines, // v1.97.0
};
