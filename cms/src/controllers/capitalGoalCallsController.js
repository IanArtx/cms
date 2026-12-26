// ============================================================
// CAPITAL GOAL CALLS CONTROLLER (v1.43.0) — "call on shares"
// Everything about pledging into, and settling, a specific monthly
// call — see capitalGoalCallService.js for all the actual math/rules
// (baseline capping, carry-forward, fines, share issuance). This file
// is thin: validate the request shape, call the service, respond.
// ============================================================

const { query, withTransaction } = require('../config/database');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess, sendCreated } = require('../utils/response');
const capitalGoalCallService = require('../services/capitalGoalCallService');
const { assertNotOwnRecord } = require('../services/approvalGuard'); // v1.72.0

// Shared write-guard (v1.51.0) — every pledge/payment-writing action
// below rejects with a clear error while Capital Goal Tracking is
// switched off; reads (my-calls, status grid, stats, etc.) are left
// alone since existing data must stay fully visible during a pause.
const assertTrackingEnabled = async () => {
    if (!(await capitalGoalCallService.isCapitalGoalTrackingEnabled({ query }))) {
        throw createError.badRequest(
            'Capital Goal Tracking is currently turned off for this company. An Admin can re-enable it in Settings.'
        );
    }
};

// ============================================================
// SUBMIT A PLEDGE
// POST /api/capital-goals/monthly-calls/:monthlyCallId/pledges
// Any authenticated Shareholder. iteration defaults to 1 — a member
// only ever explicitly asks for iteration 2 once they're eligible and
// it's actually open (the service enforces both).
// ============================================================
const submitPledge = asyncHandler(async (req, res) => {
    const { monthlyCallId } = req.params;
    const { iteration, currency_id, pledged_amount } = req.body;

    await assertTrackingEnabled();

    await withTransaction(async (client) => {
        const { pledge, referenceCode, baseline, accepted, reserved } = await capitalGoalCallService.submitPledge(client, {
            monthlyCallId: parseInt(monthlyCallId),
            userId: req.user.id,
            iteration: iteration || 1,
            currencyId: currency_id,
            pledgedAmount: pledged_amount,
        });

        // v1.93.0 — accepted at once up to the equal share; the rest reserved
        sendCreated(res, { pledge_id: pledge.id, reference: referenceCode, baseline, accepted, reserved },
            reserved > 0
                ? `Pledge accepted: ${accepted} (the equal share); ${reserved} is reserved for round 2. Reference: ${referenceCode}`
                : `Pledge accepted: ${accepted}. Reference: ${referenceCode}`);
    });
});

// ============================================================
// EDIT MY OWN PLEDGE — only while nothing's been settled against it
// PATCH /api/capital-goals/pledges/:id
// ============================================================
const editPledge = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { pledged_amount, currency_id } = req.body;

    await assertTrackingEnabled();

    await withTransaction(async (client) => {
        const pledge = await capitalGoalCallService.editPledge(client, {
            pledgeId: parseInt(id),
            userId: req.user.id,
            pledgedAmount: pledged_amount,
            currencyId: currency_id,
        });
        sendSuccess(res, pledge, 'Pledge updated');
    });
});

// ============================================================
// REJECT A PLEDGE — Treasurer, only while nothing's settled
// POST /api/capital-goals/pledges/:id/reject
// ============================================================
const rejectPledge = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { review_notes } = req.body;

    await assertTrackingEnabled();

    await withTransaction(async (client) => {
        const pledge = await capitalGoalCallService.rejectPledge(client, {
            pledgeId: parseInt(id),
            reviewedBy: req.user.id,
            reviewNotes: review_notes,
        });
        sendSuccess(res, pledge, 'Pledge rejected');
    });
});

// ============================================================
// APPROVE (= SETTLE) A PLEDGE PAYMENT — Treasurer. This is the money-
// moving action: records the payment, issues shares, and (iteration 1
// only, if late) auto-assigns a fine.
// POST /api/capital-goals/pledges/:id/approve
// ============================================================
const approvePledgePayment = asyncHandler(async (req, res) => {
    // v1.72.0 — four-eyes rule: the creator (or the member it benefits) can't approve it; an Admin can.
    await assertNotOwnRecord(req, null, 'capital_goal_pledges', req.params.id, ['user_id'], 'pledge payment');
    const { id } = req.params;
    const { amount, account_id, paid_date, notes } = req.body;

    await assertTrackingEnabled();

    await withTransaction(async (client) => {
        const result = await capitalGoalCallService.approvePledgePayment(client, {
            pledgeId: parseInt(id),
            amount,
            accountId: account_id,
            approvedByUserId: req.user.id,
            paidDate: paid_date,
            notes,
        });

        sendSuccess(res, result,
            result.isLate && !result.fine
                ? `Payment recorded and shares issued — ${result.daysLate} day(s) late. No late fine applies.` // v1.98.1
                : result.isLate
                ? `Payment recorded — settled ${result.daysLate} day(s) late, a ${result.fine.percentage}% fine (${result.fine.amount}) was assigned.`
                : 'Payment recorded and shares issued.'
        );
    });
});

// ============================================================
// MY PLEDGES — every pledge I've ever submitted, across every goal,
// plus which currently-open monthly calls I haven't pledged into yet.
// GET /api/capital-goals/my-calls
// ============================================================
const getMyPledges = asyncHandler(async (req, res) => {
    const pledges = await query(`
        SELECT p.*, rr.reference_code,
               -- v1.93.0 — "I have paid": the one waiting, and the last decided
               (SELECT row_to_json(c) FROM capital_goal_payment_claims c WHERE c.pledge_id = p.id AND c.status = 'WAITING' LIMIT 1) AS waiting_claim,
               (SELECT row_to_json(c) FROM capital_goal_payment_claims c WHERE c.pledge_id = p.id AND c.status = 'DECLINED'
                 ORDER BY c.decided_at DESC LIMIT 1) AS last_declined_claim,
               (SELECT COALESCE(SUM(f.amount), 0) FROM capital_goal_pledge_payments pp JOIN fines f ON f.id = pp.fine_id
                 WHERE pp.pledge_id = p.id AND f.status = 'OUTSTANDING') AS fines_outstanding,
               mc.period, mc.monthly_target, mc.iteration1_deadline, mc.iteration2_deadline, mc.status AS call_status,
               g.title AS goal_title, g.goal_type, g.fiscal_year, g.fines_enabled, g.round2_fines_enabled,
               cur.code AS currency_code, cur.symbol AS currency_symbol
        FROM   capital_goal_pledges p
        JOIN   references_registry rr        ON rr.id = p.reference_id
        JOIN   capital_goal_monthly_calls mc  ON mc.id = p.monthly_call_id
        JOIN   capital_goals g                ON g.id = mc.capital_goal_id
        JOIN   currencies cur                 ON cur.id = p.currency_id
        WHERE  p.user_id = $1
        ORDER  BY p.submitted_at DESC
    `, [req.user.id]);

    // Monthly calls currently open (either iteration) that this member
    // hasn't pledged into yet for that specific iteration — so the
    // frontend can show "you can still pledge here" prompts.
    const openCalls = await query(`
        SELECT mc.id, mc.period, mc.monthly_target, mc.status, mc.iteration1_deadline, mc.iteration2_deadline,
               g.id AS goal_id, g.title AS goal_title, g.goal_type, g.fiscal_year, g.currency_id,
               g.fines_enabled, g.round2_fines_enabled,
               cur.code AS currency_code
        FROM   capital_goal_monthly_calls mc
        JOIN   capital_goals g   ON g.id = mc.capital_goal_id
        JOIN   currencies cur    ON cur.id = g.currency_id
        WHERE  mc.status IN ('ITERATION_1', 'ITERATION_2')
        AND    g.status = 'ACTIVE'
        ORDER  BY mc.period
    `);

    // v1.98.1 — would a late payment be fined? (company switch, goal, round)
    const fineSettings = await capitalGoalCallService.getFineSettings({ query });
    const finedIfLate = (row, iteration) => {
        const f = capitalGoalCallService.goalFines(fineSettings, row);
        return Number(iteration) === 2 ? f.round2 : f.round1;
    };

    const withEligibility = await Promise.all(openCalls.rows.map(async (call) => {
        const iteration = call.status === 'ITERATION_1' ? 1 : 2;
        const already = await query(`
            SELECT id FROM capital_goal_pledges
            WHERE  monthly_call_id = $1 AND user_id = $2 AND iteration = $3
        `, [call.id, req.user.id, iteration]);

        // computeIteration1Baseline/getIteration2EligibleUserIds only
        // ever call `client.query(sql, params)` — a plain { query }
        // wrapper around the bare exported query() function satisfies
        // that shape outside of any transaction, which is fine here
        // since this is a read-only lookup.
        const readOnlyClient = { query };
        let eligible = true;
        let baseline = null;
        if (iteration === 1) {
            baseline = await capitalGoalCallService.computeIteration1Baseline(readOnlyClient, call);
        }
        if (iteration === 2) {
            const eligibleIds = await capitalGoalCallService.getIteration2EligibleUserIds(readOnlyClient, call.id);
            eligible = eligibleIds.includes(req.user.id);
        }

        return {
            ...call,
            iteration,
            fined_if_late: finedIfLate(call, iteration),
            already_pledged: already.rows.length > 0,
            eligible,
            baseline,
        };
    }));

    sendSuccess(res, { my_pledges: pledges.rows.map((p) => ({ ...p, fined_if_late: finedIfLate(p, p.iteration) })), open_calls: withEligibility });
});

// ============================================================
// GET PLEDGES FOR A MONTHLY CALL — Treasurer, for the approval queue.
// GET /api/capital-goals/monthly-calls/:id/pledges
// ============================================================
const getPledgesForMonthlyCall = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await query(`
        SELECT p.*, rr.reference_code,
               u.first_name || ' ' || u.last_name AS member_name,
               cur.code AS currency_code, cur.symbol AS currency_symbol,
               (SELECT row_to_json(c) FROM capital_goal_payment_claims c WHERE c.pledge_id = p.id AND c.status = 'WAITING' LIMIT 1) AS waiting_claim -- v1.93.0
        FROM   capital_goal_pledges p
        JOIN   references_registry rr ON rr.id = p.reference_id
        JOIN   users u                ON u.id = p.user_id
        JOIN   currencies cur         ON cur.id = p.currency_id
        WHERE  p.monthly_call_id = $1
        ORDER  BY p.iteration, p.submitted_at
    `, [id]);
    sendSuccess(res, result.rows);
});

// ============================================================
// PENDING PLEDGES — company-wide review queue (v1.56.1)
// GET /api/capital-goals/pending-pledges
// Every PENDING or PARTIAL pledge across every monthly call, not
// scoped to one call — feeds the General Dashboard's Pending
// Approvals feed. getPledgesForMonthlyCall above already exists but
// requires knowing which call to look at first; a Treasurer/Director
// opening the dashboard wants "what's waiting on me across the whole
// system" without picking a call first.
// ============================================================
const getPendingPledges = asyncHandler(async (req, res) => {
    const result = await query(`
        SELECT p.id, p.pledged_amount, p.amount_settled, p.status, p.iteration,
               p.submitted_at, rr.reference_code,
               u.first_name || ' ' || u.last_name AS member_name,
               cur.code AS currency_code, cur.symbol AS currency_symbol,
               mc.id AS monthly_call_id, mc.period,
               g.id AS goal_id, g.title AS goal_title, g.goal_type
        FROM   capital_goal_pledges p
        JOIN   references_registry rr        ON rr.id = p.reference_id
        JOIN   users u                        ON u.id = p.user_id
        JOIN   currencies cur                 ON cur.id = p.currency_id
        JOIN   capital_goal_monthly_calls mc  ON mc.id = p.monthly_call_id
        JOIN   capital_goals g                ON g.id = mc.capital_goal_id
        WHERE  p.status IN ('PENDING', 'PARTIAL')
        ORDER  BY p.submitted_at ASC
        LIMIT  50
    `);
    sendSuccess(res, result.rows);
});

// ============================================================
// ANONYMOUS STATUS PAGE — one colored cell per shareholder, no names,
// no amounts. Every active shareholder appears exactly once, even if
// they haven't pledged at all yet (status NOT_RESPONDED).
// GET /api/capital-goals/monthly-calls/:id/status
// ============================================================
const getMonthlyCallStatus = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const callResult = await query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1', [id]);
    if (callResult.rows.length === 0) throw createError.notFound('Monthly call not found');
    const monthlyCall = callResult.rows[0];

    const shareholders = await query(`
        SELECT u.id FROM users u
        JOIN   user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
        JOIN   roles r       ON r.id = ur.role_id AND r.name = 'Shareholder' AND r.is_active = TRUE
        WHERE  u.is_active = TRUE
    `);

    const pledges = await query(`
        SELECT user_id, iteration, status, pledged_amount, amount_settled,
               COALESCE((to_jsonb(capital_goal_pledges)->>'is_system_generated')::boolean, FALSE) AS is_system_generated
        FROM   capital_goal_pledges
        WHERE  monthly_call_id = $1
    `, [id]);
    const pledgeByUser = {};
    for (const p of pledges.rows) {
        // Iteration 2 takes precedence for display if present.
        if (!pledgeByUser[p.user_id] || p.iteration === 2) pledgeByUser[p.user_id] = p;
    }

    const today = new Date().toISOString().slice(0, 10);
    const cells = shareholders.rows.map(({ id: userId }) => {
        const p = pledgeByUser[userId];
        if (!p) return { status: 'NOT_RESPONDED' };
        if (p.status === 'REJECTED') return { status: 'NOT_RESPONDED' };
        // v1.90.0 — a pledge the system made up (before v1.90.0) is money
        // given without a pledge; a pardoned pledge owes nothing more
        if (p.is_system_generated) return { status: 'WITHOUT_PLEDGE' };
        if (p.status === 'PARDONED') return { status: 'PARDONED' };
        if (p.status === 'FULFILLED') {
            return { status: 'PAID' };
        }
        if (p.status === 'PARTIAL') {
            return { status: 'PARTIALLY_PAID' };
        }
        // PENDING — nothing settled yet. Late only matters for iteration 1.
        const isPastDeadline = p.iteration === 1 && monthlyCall.iteration1_deadline < today;
        return { status: isPastDeadline ? 'DEFAULTED' : 'PLEDGED' };
    });

    sendSuccess(res, { period: monthlyCall.period, status: monthlyCall.status, cells });
});

// ============================================================
// GOAL CONTRIBUTION STATS — personal totals + public top-contributor
// callout, against one specific goal (normally the current year's
// primary goal).
// GET /api/capital-goals/:id/stats
// ============================================================
const getGoalContributionStats = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { byUser, topContributor } = await capitalGoalCallService.computeGoalContributionStats({ query }, parseInt(id));

    sendSuccess(res, {
        my_stats: byUser[req.user.id] || { total: 0, percentage: 0, biggest: 0, smallest: 0, numPayments: 0 },
        top_contributor: topContributor,
    });
});

// ============================================================
// LIST MONTHLY CALLS FOR A GOAL — the goal detail page's own
// month-by-month table (deadlines, targets, status).
// GET /api/capital-goals/:id/monthly-calls
// ============================================================
const listMonthlyCallsForGoal = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await query(`
        SELECT mc.*, COALESCE(SUM(app.amount), 0) AS settled
        FROM   capital_goal_monthly_calls mc
        LEFT JOIN capital_goal_payment_applications app ON app.monthly_call_id = mc.id
        WHERE  mc.capital_goal_id = $1
        GROUP  BY mc.id
        ORDER  BY mc.period
    `, [id]);

    // v1.51.0 — a historical (pre-effective-date) month never has
    // anything in capital_goal_payment_applications (see
    // capitalGoalCallService.getPeriodCollected); substitute the same
    // read-only aggregate there so this table doesn't show every
    // historical month as flatly 0 settled.
    const goalResult = await query('SELECT effective_from, start_date, currency_id FROM capital_goals WHERE id = $1', [id]);
    const goal = goalResult.rows[0];
    const rows = goal && goal.effective_from
        ? await Promise.all(result.rows.map(async (row) => {
            if (!capitalGoalCallService.isHistoricalPeriod(row.period, goal)) return row;
            const settled = await capitalGoalCallService.getHistoricalPeriodCollected({ query }, row.period, goal.currency_id);
            return { ...row, settled, is_historical: true };
        }))
        : result.rows;

    sendSuccess(res, rows);
});

// ============================================================
// GET ONE MONTHLY CALL — its own period/target/deadlines/status plus
// its parent goal's title/currency, so a call's own detail page (the
// anonymous status grid + approval queue) can render a header without
// the caller having to already know the goal it belongs to.
// GET /api/capital-goals/monthly-calls/:id
// ============================================================
const getMonthlyCallById = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const result = await query(`
        SELECT mc.*, COALESCE(SUM(app.amount), 0) AS settled,
               g.id AS goal_id, g.title AS goal_title, g.goal_type, g.fiscal_year,
               g.effective_from, g.start_date AS goal_start_date, g.currency_id AS goal_currency_id,
               cur.code AS currency_code, cur.symbol AS currency_symbol
        FROM   capital_goal_monthly_calls mc
        JOIN   capital_goals g ON g.id = mc.capital_goal_id
        JOIN   currencies cur  ON cur.id = g.currency_id
        LEFT JOIN capital_goal_payment_applications app ON app.monthly_call_id = mc.id
        WHERE  mc.id = $1
        GROUP  BY mc.id, g.id, cur.id, cur.code, cur.symbol
    `, [id]);
    if (result.rows.length === 0) throw createError.notFound('Monthly call not found');
    const row = result.rows[0];

    // v1.51.0 — same historical-aggregate substitution as
    // listMonthlyCallsForGoal above, for this single call's own detail
    // view (status grid + approval queue header).
    let isHistorical = false;
    if (row.effective_from) {
        const goal = { effective_from: row.effective_from, start_date: row.goal_start_date };
        isHistorical = capitalGoalCallService.isHistoricalPeriod(row.period, goal);
        if (isHistorical) {
            row.settled = await capitalGoalCallService.getHistoricalPeriodCollected({ query }, row.period, row.goal_currency_id);
        }
    }

    sendSuccess(res, { ...row, is_historical: isHistorical });
});

module.exports = {
    submitPledge,
    editPledge,
    rejectPledge,
    approvePledgePayment,
    getMyPledges,
    getPledgesForMonthlyCall,
    getPendingPledges,
    getMonthlyCallStatus,
    getGoalContributionStats,
    listMonthlyCallsForGoal,
    getMonthlyCallById,
};
