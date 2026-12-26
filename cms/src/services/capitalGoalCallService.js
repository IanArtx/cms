// ============================================================
// CAPITAL GOAL CALL SERVICE (v1.43.0) — "call on shares"
//
// A PRIMARY or SECONDARY capital_goals row is split, in full, at
// creation time, into one capital_goal_monthly_calls row per calendar
// month it covers. Shareholders pledge against a specific month, not
// the goal directly. See migration_v1.43.0.sql and docs/CMS_BIBLE.md
// (Capital Goal Calls section) for the full design.
//
// THE BASELINE-CAPPING RULE (the trickiest piece — read this before
// touching computeApprovableCap below): "if every shareholder pledges
// at or above the equal-split baseline, each one's actual call is
// capped to the baseline" only has a knowable answer once every
// eligible shareholder has actually submitted — anyone who hasn't
// pledged yet counts as an implicit "below baseline" (since they've
// committed nothing), so the condition can only ever become true once
// the very last straggler submits at-or-above their own baseline.
// Approvals can happen at any time relative to that, so the cap is
// evaluated FRESH at the moment of every single approval: capped if
// (and only if) every active shareholder currently has a non-rejected
// pledge >= their own baseline snapshot; otherwise uncapped. This is
// self-correcting and can never be "undone" retroactively — an early
// generous payer approved before the condition became true keeps
// their full approved amount; if the condition only becomes true
// later, only pledges not yet settled from that point on get capped.
// Any resulting overshoot is explicitly allowed (a goal can be met
// more than 100%).
// ============================================================

const { createError } = require('../utils/errors');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('./referenceService');
const { getExchangeRateOn } = require('./sharePricingService');
const { getOrCreateCategory } = require('./categoryService');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const { notify } = require('./notificationService');
// Same "a service reaches into a controller for its shared core"
// pattern already used by finesService.js and depositService.js for
// postTransaction — creditShareholderContribution is the one place
// share issuance actually happens, and every capital call payment
// must go through the exact same path an ordinary contribution does.
const { creditShareholderContribution } = require('../controllers/transactionsController');

// MODULE_CODES.FINE isn't part of referenceService.js's own base
// object — finesController.js sets it as a require-time side effect
// (`MODULE_CODES.FINE = 'FINE';`), so it's only reliably present if
// that file has already been loaded somewhere else first. Since this
// service can legitimately run without finesController.js ever being
// required (e.g. under test, or if route-loading order ever changes),
// set it here too — same value, same idempotent pattern, just no
// longer an implicit cross-file dependency.
MODULE_CODES.FINE = 'FINE';
const {
    monthsBetweenInclusive, periodAtOffset, dateInPeriod, daysBetween, normalizeDateInput,
    addDaysUTC, toISODate,
} = require('../utils/dateUtils');

// v1.48.0 — these four used to be hardcoded module-level constants
// (ITERATION1_GRACE_DAYS=7, ITERATION2_WINDOW_DAYS=7,
// FINE_PERCENTAGE_WITHIN_GRACE=5, FINE_PERCENTAGE_AFTER_GRACE=10).
// They're now Admin-configurable via Settings > Capital Call Fines
// (capital_call_fine_settings, a single-row table — same convention
// as savings_settings). getFineSettings reads the live row on every
// call rather than caching, exactly like savingsController's own
// getSavingsSettings — this is a rarely-hit path (only on a late
// iteration-1 settlement, or the daily deadline-sweep cron), so
// there's no meaningful cost to always reading fresh, and it means
// an Admin's edit takes effect immediately with no cache to bust.
// The inline fallback object matches the exact prior hardcoded
// values, so a database that predates this table (or where the
// seeded row was somehow deleted) behaves identically to before.
const DEFAULT_FINE_SETTINGS = {
    grace_days: 7,
    fine_percentage_within_grace: 5,
    fine_percentage_after_grace: 10,
    iteration2_window_days: 7,
    reserve_confirm_days: 7, // v1.97.0
    add_more_days: 3,        // v1.97.0
    fines_enabled: true,     // v1.98.1
};

const getFineSettings = async (client) => {
    const result = await client.query('SELECT * FROM capital_call_fine_settings WHERE id = 1');
    if (result.rows.length === 0) return DEFAULT_FINE_SETTINGS;
    const row = result.rows[0];
    return {
        grace_days:                    parseInt(row.grace_days),
        fine_percentage_within_grace:  parseFloat(row.fine_percentage_within_grace),
        fine_percentage_after_grace:   parseFloat(row.fine_percentage_after_grace),
        iteration2_window_days:        parseInt(row.iteration2_window_days),
        // v1.97.0 — round 2 asks each reserve to be confirmed
        reserve_confirm_days:          parseInt(row.reserve_confirm_days, 10) || DEFAULT_FINE_SETTINGS.reserve_confirm_days,
        add_more_days:                 parseInt(row.add_more_days, 10) || DEFAULT_FINE_SETTINGS.add_more_days,
        // v1.98.1 — the company switch: off = no late fine on any goal
        fines_enabled:                 row.fines_enabled !== false,
    };
};

// v1.98.1 — do late fines apply to this goal now? The company switch
// first, then the goal's own. Round 2 also needs the goal's round-2 fines.
const goalFines = (settings, goal) => {
    const round1 = settings.fines_enabled !== false && !!goal && goal.fines_enabled !== false;
    return { round1, round2: round1 && !!goal.round2_fines_enabled };
};
const loadGoalFines = async (client, goalId) => goalFines(
    await getFineSettings(client),
    (await client.query('SELECT * FROM capital_goals WHERE id = $1', [goalId])).rows[0]);

// ============================================================
// CAPITAL GOAL TRACKING ON/OFF (v1.51.0) — company-wide toggle. A
// PRIMARY (or any) capital goal is not compulsory; an Admin can turn
// the entire feature off without losing any existing data. Read live
// (no caching), same reasoning as getFineSettings above.
// ============================================================
const DEFAULT_CAPITAL_GOAL_SETTINGS = { tracking_enabled: true };

const getCapitalGoalSettings = async (client) => {
    const result = await client.query('SELECT * FROM capital_goal_settings WHERE id = 1');
    if (result.rows.length === 0) return DEFAULT_CAPITAL_GOAL_SETTINGS;
    return { tracking_enabled: !!result.rows[0].tracking_enabled };
};

const isCapitalGoalTrackingEnabled = async (client) => {
    const settings = await getCapitalGoalSettings(client);
    return settings.tracking_enabled;
};

// ============================================================
// EFFECTIVE-DATE / HISTORICAL-PERIOD HELPERS (v1.51.0) — a goal
// adopted mid-year (an "effective date of adoption" not aligning with
// its own start_date) still has monthly call rows generated all the
// way back to start_date, exactly as before, but any period BEFORE
// effective_from's own period is "historical": generated already
// CLOSED (no pledging, no iteration, no fines — nothing to catch up),
// its "collected" figure a read-only aggregate of the real
// shareholder_contributions already recorded that month, converted
// into the goal's own currency the same way a live payment tranche
// already is. NULL effective_from means "same as start_date" — every
// period is live, zero behaviour change from before this version.
// ============================================================
const effectivePeriodOf = (goal) => {
    const effectiveFrom = goal.effective_from || goal.start_date;
    return normalizeDateInput(effectiveFrom).slice(0, 7);
};

const isHistoricalPeriod = (period, goal) => period < effectivePeriodOf(goal);

// Sums actual shareholder_contributions dated within one calendar
// period, converted into the goal's own currency at each
// contribution's own date — mirrors how a live pledge payment's
// converted_amount_goal_currency is computed. A currency with no
// configured exchange rate to the goal's currency is skipped rather
// than thrown on — this is a best-effort historical/informational
// figure, not a money-moving action, so one missing rate shouldn't
// break the whole goal's progress display.
const getHistoricalPeriodCollected = async (client, period, goalCurrencyId, goalId = null) => {
    // v1.90.0 — only the goal's own contributions
    if (goalId && (await goalColumnReady(client))) {
        const rows = await goalContributions(client, { id: goalId, currency_id: goalCurrencyId });
        return rows.filter(c => c.period === period && c.converted !== null).reduce((s, c) => s + c.converted, 0);
    }
    const result = await client.query(`
        SELECT amount, currency_id, contribution_date
        FROM   shareholder_contributions
        WHERE  status = 'APPROVED'
        AND    to_char(contribution_date, 'YYYY-MM') = $1
    `, [period]);

    let total = 0;
    for (const row of result.rows) {
        if (row.currency_id === goalCurrencyId) {
            total += parseFloat(row.amount);
            continue;
        }
        try {
            const rate = await getExchangeRateOn(
                client, row.currency_id, goalCurrencyId, normalizeDateInput(row.contribution_date)
            );
            total += parseFloat(row.amount) * rate;
        } catch {
            // No exchange rate on record for this pair/date — skip this
            // row rather than fail the whole aggregate.
        }
    }
    return total;
};

// Per-shareholder breakdown of the same historical aggregate, for
// computeGoalContributionStats to merge alongside live pledge-payment
// totals — "in consideration of the contribution party" per the
// feature's own wording.
const getHistoricalContributionsByUser = async (client, goal) => {
    // v1.78.0 — only the goal's own historical months count: from its
    // start month up to (not including) its effective month, exactly the
    // months computeGoalProgress shows as "Historical". Before, every
    // contribution ever made before the effective month was counted, so a
    // member's "My contribution" and the top contributor could be larger
    // than anything the goal itself shows as collected.
    if (!goal.effective_from) return {};
    const effectivePeriod = effectivePeriodOf(goal);
    const startPeriod = normalizeDateInput(goal.start_date).slice(0, 7);
    if (await goalColumnReady(client)) { // v1.90.0 — only the goal's own contributions
        const own = await goalContributions(client, goal);
        const out = {};
        for (const c of own) {
            if (c.period < startPeriod || c.period >= effectivePeriod || c.converted === null) continue;
            out[c.user_id] = (out[c.user_id] || 0) + c.converted;
        }
        return out;
    }
    const result = await client.query(`
        SELECT user_id, amount, currency_id, contribution_date
        FROM   shareholder_contributions
        WHERE  status = 'APPROVED'
        AND    to_char(contribution_date, 'YYYY-MM') >= $2
        AND    to_char(contribution_date, 'YYYY-MM') < $1
    `, [effectivePeriod, startPeriod]);

    const byUser = {};
    for (const row of result.rows) {
        let converted = parseFloat(row.amount);
        if (row.currency_id !== goal.currency_id) {
            try {
                const rate = await getExchangeRateOn(
                    client, row.currency_id, goal.currency_id, normalizeDateInput(row.contribution_date)
                );
                converted = parseFloat(row.amount) * rate;
            } catch {
                continue; // unconvertible — skip, same reasoning as above
            }
        }
        byUser[row.user_id] = (byUser[row.user_id] || 0) + converted;
    }
    return byUser;
};

// ============================================================
// GENERATE THE FULL MONTHLY SCHEDULE FOR A GOAL — called once, right
// after a capital_goals row (goal_type PRIMARY/SECONDARY) is created.
// Every month gets a fixed, equal share of the target and its own
// iteration-1 deadline (day `callDeadlineDay` of that same month).
// v1.51.0 — any period before `effectiveFrom`'s own period (defaults
// to startDate, i.e. every period live, when omitted) is generated
// already CLOSED — see the module comment above.
// ============================================================
const generateMonthlyCallsForGoal = async (client, {
    capitalGoalId, startDate, endDate, targetAmount, callDeadlineDay, effectiveFrom,
}) => {
    const totalMonths = monthsBetweenInclusive(startDate, endDate);
    const monthlyTarget = parseFloat((parseFloat(targetAmount) / totalMonths).toFixed(4));
    const effectivePeriod = normalizeDateInput(effectiveFrom || startDate).slice(0, 7);

    const created = [];
    for (let i = 0; i < totalMonths; i++) {
        const period = periodAtOffset(startDate, i);
        const iteration1Deadline = dateInPeriod(period, callDeadlineDay);
        const isHistorical = period < effectivePeriod;
        const result = await client.query(`
            INSERT INTO capital_goal_monthly_calls (
                capital_goal_id, period, monthly_target, iteration1_deadline, status
            ) VALUES ($1, $2, $3, $4, $5)
            RETURNING id, period, monthly_target, iteration1_deadline, status
        `, [capitalGoalId, period, monthlyTarget, iteration1Deadline, isHistorical ? 'CLOSED' : 'ITERATION_1']);
        created.push(result.rows[0]);
    }
    return { totalMonths, monthlyTarget, monthlyCalls: created };
};

// ============================================================
// ACTIVE SHAREHOLDER COUNT — same "holds the Shareholder role"
// eligibility rule GET /users/shareholders already uses (v1.27.3),
// not shareholding_registry.shares_held > 0, so a brand-new
// shareholder with zero shares so far is still counted (that's the
// whole point of a capital call).
// ============================================================
const getActiveShareholderCount = async (client) => {
    const result = await client.query(`
        SELECT COUNT(*) AS n
        FROM   users u
        JOIN   user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
        JOIN   roles r       ON r.id = ur.role_id AND r.name = 'Shareholder' AND r.is_active = TRUE
        WHERE  u.is_active = TRUE
    `);
    return parseInt(result.rows[0].n);
};

// ============================================================
// PERIOD SETTLED — how much of a monthly call's own target has been
// paid via the live pledge/payment machinery, based purely on
// capital_goal_payment_applications (never on pledge amounts, which
// may not have been paid at all). Only ever meaningful for a LIVE
// (non-historical) period — a historical one is never written to
// capital_goal_payment_applications at all (see getPeriodCollected).
// ============================================================
const getPeriodSettled = async (client, monthlyCallId) => {
    const result = await client.query(`
        SELECT COALESCE(SUM(amount), 0) AS settled
        FROM   capital_goal_payment_applications
        WHERE  monthly_call_id = $1
    `, [monthlyCallId]);
    // v1.90.0 — plus the goal's contributions that month made without a pledge
    let unpledged = 0;
    if (await goalColumnReady(client)) {
        const mc = await client.query(`SELECT mc.period, g.id, g.currency_id FROM capital_goal_monthly_calls mc
                                       JOIN capital_goals g ON g.id = mc.capital_goal_id WHERE mc.id = $1`, [monthlyCallId]);
        if (mc.rows.length) unpledged = await unpledgedForPeriod(client, { id: mc.rows[0].id, currency_id: mc.rows[0].currency_id }, mc.rows[0].period);
    }
    return parseFloat(result.rows[0].settled) + unpledged;
};

// ============================================================
// PERIOD COLLECTED (v1.51.0) — the one place that decides which data
// source a monthly call's "collected so far" figure comes from: the
// live pledge/payment machinery (capital_goal_payment_applications)
// for a normal period, or the read-only historical aggregate (actual
// shareholder_contributions that month, converted into the goal's own
// currency) for a period before the goal's effective_from. Fetches
// the parent goal itself since a bare monthly-call row doesn't carry
// effective_from/currency_id — a small extra query, but this is never
// a hot per-request path (approval, cron sweep, one goal's own detail
// page), so clarity wins over shaving one query.
// ============================================================
const getPeriodCollected = async (client, monthlyCall) => {
    const goalResult = await client.query(
        'SELECT id, currency_id, effective_from, start_date FROM capital_goals WHERE id = $1',
        [monthlyCall.capital_goal_id]
    );
    const goal = goalResult.rows[0];
    if (goal && isHistoricalPeriod(monthlyCall.period, goal)) {
        return getHistoricalPeriodCollected(client, monthlyCall.period, goal.currency_id, goal.id);
    }
    return getPeriodSettled(client, monthlyCall.id);
};

const getPeriodShortfall = async (client, monthlyCall) => {
    const settled = await getPeriodCollected(client, monthlyCall);
    const target = parseFloat(monthlyCall.monthly_target);
    return { target, settled, shortfall: Math.max(0, target - settled) };
};

// ============================================================
// CARRY-FORWARD BACKLOG — the accumulated, still-uncovered shortfall
// of every EARLIER *live* month of the same goal, however much of it
// has already been chipped away by past iteration-2 payments (those
// are reflected automatically since this sums the SAME live per-
// period settled totals). Rolls forward indefinitely until fully
// covered. v1.51.0 — deliberately EXCLUDES any historical period
// (before the goal's effective_from): "no penalty system applies" to
// a historical month means its own shortfall (if the actual
// contributions that month came up short of its auto-calculated
// target) never becomes something live-period shareholders are asked
// to make up via iteration 2 — it's purely informational.
// ============================================================
const getCarryForwardBacklog = async (client, capitalGoalId, beforePeriod) => {
    const goalResult = await client.query(
        'SELECT effective_from, start_date FROM capital_goals WHERE id = $1', [capitalGoalId]
    );
    const effectivePeriod = effectivePeriodOf(goalResult.rows[0]);

    const result = await client.query(`
        SELECT COALESCE(SUM(GREATEST(mc.monthly_target - COALESCE(app.settled, 0), 0)), 0) AS backlog
        FROM   capital_goal_monthly_calls mc
        LEFT JOIN (
            SELECT monthly_call_id, SUM(amount) AS settled
            FROM   capital_goal_payment_applications
            GROUP  BY monthly_call_id
        ) app ON app.monthly_call_id = mc.id
        WHERE  mc.capital_goal_id = $1 AND mc.period < $2 AND mc.period >= $3
    `, [capitalGoalId, beforePeriod, effectivePeriod]);
    return parseFloat(result.rows[0].backlog);
};

// ============================================================
// BASELINE — iteration 1 is a simple equal split. Iteration 2 splits
// (this month's own remaining shortfall + the full carried-forward
// backlog) across only the shareholders who pledged ABOVE baseline in
// iteration 1 (their surplus willingness).
// ============================================================
const computeIteration1Baseline = async (client, monthlyCall) => {
    const shareholderCount = await getActiveShareholderCount(client);
    return parseFloat(monthlyCall.monthly_target) / Math.max(1, shareholderCount);
};

const getIteration2EligibleUserIds = async (client, monthlyCallId) => {
    const result = await client.query(`
        SELECT user_id FROM capital_goal_pledges
        WHERE  monthly_call_id = $1 AND iteration = 1 AND status != 'REJECTED'
        AND    pledged_amount > baseline_amount_snapshot
    `, [monthlyCallId]);
    return result.rows.map(r => r.user_id);
};

const computeIteration2Context = async (client, monthlyCall) => {
    const { shortfall: ownShortfall } = await getPeriodShortfall(client, monthlyCall);
    const backlog = await getCarryForwardBacklog(client, monthlyCall.capital_goal_id, monthlyCall.period);
    const combinedTarget = ownShortfall + backlog;
    const eligibleUserIds = await getIteration2EligibleUserIds(client, monthlyCall.id);
    const baseline = combinedTarget / Math.max(1, eligibleUserIds.length);
    return { ownShortfall, backlog, combinedTarget, eligibleUserIds, baseline };
};

// ============================================================
// SUBMIT A PLEDGE
// ============================================================
const submitPledge = async (client, {
    monthlyCallId, userId, iteration, currencyId, pledgedAmount,
}) => {
    const callResult = await client.query(
        'SELECT * FROM capital_goal_monthly_calls WHERE id = $1 FOR UPDATE', [monthlyCallId]
    );
    if (callResult.rows.length === 0) {
        throw createError.notFound('Monthly capital call not found');
    }
    const monthlyCall = callResult.rows[0];

    const expectedStatus = iteration === 1 ? 'ITERATION_1' : 'ITERATION_2';
    if (monthlyCall.status !== expectedStatus) {
        throw createError.badRequest(
            iteration === 1
                ? `This month's first-round pledging window is not open (current status: ${monthlyCall.status}).`
                : `This month is not currently in its second iteration (current status: ${monthlyCall.status}).`
        );
    }

    let baseline;
    if (iteration === 1) {
        baseline = await computeIteration1Baseline(client, monthlyCall);
    } else {
        // v1.93.0 — round 2 is made from the members' reserves; nobody
        // pledges again (the reserve is asked for automatically).
        if (monthlyCall.round2_from_reserves) {
            throw createError.badRequest(
                'Round 2 of this month is made from the amounts members reserved in round 1 — there is nothing to pledge. ' +
                'If part of your reserve was asked for, it shows under My pledges.'
            );
        }
        const eligible = await getIteration2EligibleUserIds(client, monthlyCallId);
        if (!eligible.includes(userId)) {
            throw createError.forbidden(
                'Only shareholders who pledged above the baseline in iteration 1 can pledge in iteration 2.'
            );
        }
        const ctx = await computeIteration2Context(client, monthlyCall);
        baseline = ctx.baseline;
    }

    const { referenceId, referenceCode } = await generateReference(
        client, MODULE_CODES.CAPITAL_GOAL, 'CALL', 'capital_goal_pledges', userId
    );

    // v1.93.0 — accepted by the system at once, up to the equal share
    // (converted into the pledge's own currency); the rest is reserved
    // for round 2. The Treasurer can still reject it until something is
    // paid.
    const offered = round4(parseFloat(pledgedAmount));
    const split = iteration === 1
        ? await splitOffer(client, { offered, baselineGoal: baseline, currencyId, goalId: monthlyCall.capital_goal_id })
        : { accepted: offered, reserved: 0, baselineInPledgeCurrency: baseline };

    const result = await client.query(`
        INSERT INTO capital_goal_pledges (
            reference_id, monthly_call_id, user_id, iteration, currency_id,
            pledged_amount, baseline_amount_snapshot, status,
            offered_amount, reserved_amount, reserve_status, accepted_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8, $9, $10, NOW())
        RETURNING *
    `, [referenceId, monthlyCallId, userId, iteration, currencyId, split.accepted, baseline,
        offered, split.reserved, split.reserved > 0 ? 'HELD' : null]);

    const pledge = result.rows[0];
    await linkReferenceToRecord(client, referenceId, pledge.id);

    await logAction(userId, ACTIONS.CAPITAL_GOAL_CALL_PLEDGE_SUBMITTED, MODULES.FINANCE, {
        recordType: 'capital_goal_pledges',
        recordId:   pledge.id,
        newValues:  { monthlyCallId, iteration, offered, accepted: split.accepted, reserved: split.reserved, baseline },
        description: `Capital goal call pledge submitted: ${referenceCode} (offered ${offered}, accepted ${split.accepted}` +
            `${split.reserved > 0 ? `, reserved ${split.reserved} for round 2` : ''}, iteration ${iteration})`,
        client,
    });

    notify({
        userId,
        type:       'CAPITAL_GOAL_CALL_PLEDGE_ACCEPTED',
        title:      `Your pledge for ${monthlyCall.period} was accepted`,
        body:       `${split.accepted} accepted (the equal share is ${round2(split.baselineInPledgeCurrency)})` +
            (split.reserved > 0 ? `; ${split.reserved} is reserved for round 2 and is only asked for if the month falls short.` : '.') +
            ` Please pay the accepted amount by ${normalizeDateInput(monthlyCall.iteration1_deadline)}. Reference: ${referenceCode}.`,
        link:       '/capital-goals?tab=mine',
        module:     'FINANCE',
        recordType: 'capital_goal_pledges',
        recordId:   pledge.id,
    });

    return { pledge, referenceCode, baseline, accepted: split.accepted, reserved: split.reserved };
};

// ============================================================
// v1.93.0 — SPLIT AN OFFER INTO ACCEPTED + RESERVED
// The equal share (baseline) is in the goal's currency; a pledge may be
// in another currency, so the share is converted at today's rate. If no
// rate exists the whole offer is accepted (never silently dropped).
// ============================================================
const round4 = (n) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const splitOffer = async (client, { offered, baselineGoal, currencyId, goalId }) => {
    const g = await client.query('SELECT currency_id FROM capital_goals WHERE id = $1', [goalId]);
    let share = parseFloat(baselineGoal);
    if (g.rows.length && g.rows[0].currency_id !== currencyId) {
        try {
            const rate = await getExchangeRateOn(client, g.rows[0].currency_id, currencyId, new Date().toISOString().slice(0, 10));
            share = share * rate;
        } catch {
            return { accepted: offered, reserved: 0, baselineInPledgeCurrency: share };
        }
    }
    share = round2(share);
    const accepted = round4(Math.min(offered, share));
    return { accepted, reserved: round4(Math.max(0, offered - accepted)), baselineInPledgeCurrency: share };
};

// ============================================================
// EDIT A PLEDGE — only while nothing has been settled against it yet.
// ============================================================
const editPledge = async (client, { pledgeId, userId, pledgedAmount, currencyId }) => {
    const existing = await client.query(
        'SELECT * FROM capital_goal_pledges WHERE id = $1 FOR UPDATE', [pledgeId]
    );
    if (existing.rows.length === 0) throw createError.notFound('Pledge not found');
    const pledge = existing.rows[0];

    if (pledge.user_id !== userId) {
        throw createError.forbidden('You can only edit your own pledge');
    }
    if (parseFloat(pledge.amount_settled) > 0) {
        throw createError.badRequest('This pledge already has a payment settled against it and can no longer be edited');
    }
    if (pledge.status === 'REJECTED') {
        throw createError.badRequest('This pledge was rejected and can no longer be edited');
    }
    if (pledge.status === 'PARDONED') {
        throw createError.badRequest('This pledge was pardoned and can no longer be edited');
    }

    // v1.93.0 — a round-1 pledge is accepted again up to the equal share,
    // the rest reserved (only while round 1 is still open).
    const callRow = await client.query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1', [pledge.monthly_call_id]);
    const call = callRow.rows[0];
    if (pledge.iteration === 1 && call && call.status !== 'ITERATION_1') {
        throw createError.badRequest('Round 1 of this month is over — the pledge can no longer be changed.');
    }
    if (pledge.source_pledge_id) {
        throw createError.badRequest('This round-2 amount was asked for from your reserve and cannot be changed.');
    }
    const newOffered = pledgedAmount === undefined || pledgedAmount === null
        ? parseFloat(pledge.offered_amount ?? pledge.pledged_amount) : round4(parseFloat(pledgedAmount));
    const newCurrency = currencyId || pledge.currency_id;
    const split = pledge.iteration === 1
        ? await splitOffer(client, { offered: newOffered, baselineGoal: pledge.baseline_amount_snapshot, currencyId: newCurrency, goalId: call.capital_goal_id })
        : { accepted: newOffered, reserved: 0 };

    const updated = await client.query(`
        UPDATE capital_goal_pledges
        SET    pledged_amount  = $1,
               currency_id     = $2,
               offered_amount  = $4,
               reserved_amount = $5,
               reserve_status  = $6,
               accepted_at     = NOW(),
               accepted_by     = NULL
        WHERE  id = $3
        RETURNING *
    `, [split.accepted, newCurrency, pledgeId, newOffered, split.reserved, split.reserved > 0 ? 'HELD' : null]);

    await logAction(userId, ACTIONS.CAPITAL_GOAL_CALL_PLEDGE_EDITED, MODULES.FINANCE, {
        recordType: 'capital_goal_pledges',
        recordId:   pledgeId,
        oldValues:  { pledged_amount: pledge.pledged_amount, currency_id: pledge.currency_id },
        newValues:  { pledged_amount: updated.rows[0].pledged_amount, currency_id: updated.rows[0].currency_id },
        description: `Capital goal call pledge edited: ID ${pledgeId}`,
        client,
    });

    return updated.rows[0];
};

// ============================================================
// REJECT A PLEDGE (Treasurer) — declines it outright, no money ever
// moves, no fine, nothing settled. Only while nothing's been settled.
// ============================================================
const rejectPledge = async (client, { pledgeId, reviewedBy, reviewNotes }) => {
    const existing = await client.query(
        'SELECT * FROM capital_goal_pledges WHERE id = $1 FOR UPDATE', [pledgeId]
    );
    if (existing.rows.length === 0) throw createError.notFound('Pledge not found');
    const pledge = existing.rows[0];

    if (parseFloat(pledge.amount_settled) > 0) {
        throw createError.badRequest('This pledge already has a payment settled against it and can no longer be rejected');
    }

    const updated = await client.query(`
        UPDATE capital_goal_pledges
        SET    status = 'REJECTED', reviewed_by = $1, reviewed_at = NOW(), review_notes = $2,
               reserve_status = CASE WHEN reserve_status = 'HELD' THEN 'RELEASED' ELSE reserve_status END
        WHERE  id = $3
        RETURNING *
    `, [reviewedBy, reviewNotes || null, pledgeId]);
    // v1.93.0 — a rejected pledge is dropped: nothing owed, no fine; a
    // waiting "I have paid" on it is declined with the same reason.
    await client.query(`
        UPDATE capital_goal_payment_claims SET status = 'DECLINED', decided_by = $2, decided_at = NOW(),
               decline_reason = 'The pledge was rejected' || COALESCE(': ' || $3, '')
        WHERE  pledge_id = $1 AND status = 'WAITING'`, [pledgeId, reviewedBy, reviewNotes || null]).catch(() => {});

    await logAction(reviewedBy, ACTIONS.CAPITAL_GOAL_CALL_PLEDGE_REJECTED, MODULES.FINANCE, {
        recordType: 'capital_goal_pledges',
        recordId:   pledgeId,
        description: `Capital goal call pledge rejected: ID ${pledgeId}`,
        client,
    });

    notify({
        userId:     pledge.user_id,
        type:       'CAPITAL_GOAL_CALL_PLEDGE_REJECTED',
        title:      'Your capital call pledge was declined',
        body:       reviewNotes || 'Your pledge was declined by the Treasurer.',
        link:       '/capital-goals/my-calls',
        module:     'FINANCE',
        recordType: 'capital_goal_pledges',
        recordId:   pledgeId,
    });

    return updated.rows[0];
};

// ============================================================
// WHETHER AN ITERATION-1 SETTLEMENT SHOULD BE CAPPED TO BASELINE
// RIGHT NOW — see the module-level comment for the full reasoning.
// ============================================================
const shouldCapToBaseline = async (client, monthlyCallId) => {
    const shareholderCount = await getActiveShareholderCount(client);
    const result = await client.query(`
        SELECT COUNT(*) AS n FROM capital_goal_pledges
        WHERE  monthly_call_id = $1 AND iteration = 1 AND status != 'REJECTED'
        AND    pledged_amount >= baseline_amount_snapshot
    `, [monthlyCallId]);
    const atOrAboveBaselineCount = parseInt(result.rows[0].n);
    return shareholderCount > 0 && atOrAboveBaselineCount >= shareholderCount;
};

// ============================================================
// SETTLE AN ALREADY-RECORDED CONTRIBUTION AGAINST A PLEDGE (v1.51.0
// extraction) — every step of "money has landed, now do the capital-
// goal-call bookkeeping": lateness/fine (iteration 1 only), the
// capital_goal_pledge_payments row, period allocation, and the
// pledge's own running total/status. Deliberately does NOT create the
// underlying transaction/shareholder_contribution itself — the caller
// already has (or already created) those, via either a Treasurer's
// manual approval (approvePledgePayment below) or an ordinary
// contribution auto-settling the contributor's own open pledge
// (attributeDirectContributionToPrimaryGoal below). Both callers
// funnel through here so a late tranche is fined identically no
// matter which screen the money came in through.
//
// `skipBaselineCap` — the manual approval flow always enforces the
// baseline cap (a Treasurer approving a large iteration-1 pledge while
// everyone else has already pledged at/above baseline). The direct-
// contribution flow does NOT: that cap exists to keep PLEDGE amounts
// (promises) fair while other members haven't paid yet — it makes no
// sense to throttle how much of money ALREADY IN THE BANK gets
// recognized against the call, and doing so would risk failing an
// otherwise ordinary contribution over an unrelated pledge technicality.
// ============================================================
const settleApprovedContributionIntoPledge = async (client, {
    pledge, monthlyCall, capitalGoal, amount, transactionId, contributionId,
    accountId, effectiveDate, approvedByUserId, notes, skipBaselineCap,
    isAllocation = false, allocationReason = null, // v1.93.0 — earlier money allocated: no fine, no notice of a new payment
}) => {
    const requestedAmount = parseFloat(amount);

    // v1.93.0 — a pledge is accepted up to the equal share when it is
    // made, so the old "cap everyone once everyone has pledged" check is
    // no longer needed: what can be paid is simply what was accepted.
    if (pledge.iteration === 1 && !skipBaselineCap && !pledge.accepted_at) {
        const capped = await shouldCapToBaseline(client, pledge.monthly_call_id);
        if (capped) {
            const cap = parseFloat(pledge.baseline_amount_snapshot);
            const alreadySettled = parseFloat(pledge.amount_settled);
            const approvableMax = Math.max(0, cap - alreadySettled);
            if (requestedAmount > approvableMax + 0.0001) {
                throw createError.badRequest(
                    `Every shareholder pledged at or above the baseline for this month, so each call is capped to ` +
                    `the baseline amount (${cap}). Only ${approvableMax} more of this pledge can be settled in iteration 1.`
                );
            }
        }
    }

    // Lateness — judged against that month's own deadline. Same rule
    // whether the payment arrived via manual approval or an ordinary
    // contribution that happened to settle this pledge automatically.
    // v1.97.0 — a round-2 amount the member confirmed is judged against
    // the round-2 deadline, and fined only when the goal has round-2
    // fines turned on (off by default).
    let isLate = false;
    let daysLate = null;
    let fineDeadline = null;
    // v1.98.1 — fines can be off for the company or for this goal: the
    // payment is still marked late, but nothing is fined.
    const finesOn = isAllocation ? { round1: false, round2: false } : await loadGoalFines(client, capitalGoal.id);
    if (!isAllocation) {
        if (pledge.iteration === 1) fineDeadline = monthlyCall.iteration1_deadline;
        else if (monthlyCall.round2_confirm_by && monthlyCall.iteration2_deadline) {
            fineDeadline = monthlyCall.iteration2_deadline;
        }
    }
    if (fineDeadline) {
        daysLate = daysBetween(fineDeadline, effectiveDate);
        isLate = daysLate > 0;
    }

    const rate = await getExchangeRateOn(client, pledge.currency_id, capitalGoal.currency_id, effectiveDate);
    const convertedAmount = requestedAmount * rate;

    const paymentResult = await client.query(`
        INSERT INTO capital_goal_pledge_payments (
            pledge_id, amount, account_id, transaction_id, shareholder_contribution_id,
            converted_amount_goal_currency, exchange_rate_to_goal_currency,
            is_late, days_late, approved_by, notes${isAllocation ? ', is_allocation, allocation_reason' : ''}
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11${isAllocation ? ', TRUE, $12' : ''})
        RETURNING id
    `, [
        pledge.id, requestedAmount, accountId, transactionId, contributionId,
        convertedAmount, rate, isLate, daysLate, approvedByUserId, notes || null,
        ...(isAllocation ? [allocationReason] : []),
    ]);
    const paymentId = paymentResult.rows[0].id;

    // --- Fine (late tranches only: round 1, or round 2 when turned on) ---
    let fine = null;
    if (isLate && (pledge.iteration === 2 ? finesOn.round2 : finesOn.round1)) {
        const fineSettings = await getFineSettings(client);
        const finePercentage = daysLate <= fineSettings.grace_days
            ? fineSettings.fine_percentage_within_grace
            : fineSettings.fine_percentage_after_grace;
        const fineAmount = parseFloat((requestedAmount * (finePercentage / 100)).toFixed(4));

        const { referenceId: fineRefId, referenceCode: fineRefCode } =
            await generateReference(client, MODULE_CODES.FINE, 'FINE', 'FINE', approvedByUserId);

        const fineResult = await client.query(`
            INSERT INTO fines (
                reference_id, user_id, reason, description, currency_id, amount,
                default_deadline, defaulted_amount, fine_percentage, assigned_by
            ) VALUES ($1, $2, 'CONTRIBUTION_FAILURE', $3, $4, $5, $6, $7, $8, $9)
            RETURNING id
        `, [
            fineRefId, pledge.user_id,
            `Capital goal call for ${monthlyCall.period}${pledge.iteration === 2 ? ' (round 2)' : ''} settled ${daysLate} day(s) late`,
            pledge.currency_id, fineAmount,
            fineDeadline, requestedAmount, finePercentage, approvedByUserId,
        ]);
        const fineId = fineResult.rows[0].id;
        await linkReferenceToRecord(client, fineRefId, fineId);

        await client.query('UPDATE capital_goal_pledge_payments SET fine_id = $1 WHERE id = $2', [fineId, paymentId]);

        await logAction(approvedByUserId, ACTIONS.CAPITAL_GOAL_CALL_FINE_ASSIGNED, MODULES.FINANCE, {
            recordType: 'fines',
            recordId:   fineId,
            description: `Fine auto-assigned for late capital goal call (${monthlyCall.period}): ${fineRefCode} — ${fineAmount} (${finePercentage}%)`,
            client,
        });

        notify({
            userId:     pledge.user_id,
            type:       'FINE_ASSIGNED',
            title:      'A fine was assigned for a late capital call payment',
            body:       `Your capital call for ${monthlyCall.period} was settled ${daysLate} day(s) after the deadline — a ${finePercentage}% fine (${fineAmount}) was assigned. Reference: ${fineRefCode}.`,
            link:       '/fines',
            module:     'FINANCE',
            recordType: 'fines',
            recordId:   fineId,
        });

        fine = { id: fineId, referenceCode: fineRefCode, amount: fineAmount, percentage: finePercentage };
    }

    // --- Period allocation ---
    if (pledge.iteration === 1) {
        await client.query(`
            INSERT INTO capital_goal_payment_applications (payment_id, monthly_call_id, amount)
            VALUES ($1, $2, $3)
        `, [paymentId, monthlyCall.id, convertedAmount]);
    } else {
        await allocateAcrossPeriodsOldestFirst(client, {
            paymentId, capitalGoalId: monthlyCall.capital_goal_id,
            uptoPeriod: monthlyCall.period, thisMonthlyCallId: monthlyCall.id,
            amount: convertedAmount, effectivePeriod: effectivePeriodOf(capitalGoal),
        });
    }

    // --- Update pledge running total/status ---
    const newSettled = parseFloat(pledge.amount_settled) + requestedAmount;
    const newStatus = newSettled >= parseFloat(pledge.pledged_amount) - 0.0001 ? 'FULFILLED' : 'PARTIAL';
    await client.query(
        'UPDATE capital_goal_pledges SET amount_settled = $1, status = $2 WHERE id = $3',
        [newSettled, newStatus, pledge.id]
    );

    await logAction(approvedByUserId, ACTIONS.CAPITAL_GOAL_CALL_PAYMENT_APPROVED, MODULES.FINANCE, {
        recordType: 'capital_goal_pledge_payments',
        recordId:   paymentId,
        description: `Capital goal call payment approved: pledge ${pledge.id}, ${requestedAmount} (${monthlyCall.period}, iteration ${pledge.iteration})${isLate ? ' — LATE' : ''}`,
        client,
    });

    if (!isAllocation) notify({
        userId:     pledge.user_id,
        type:       'CAPITAL_GOAL_CALL_PAYMENT_APPROVED',
        title:      'Your capital call payment was recorded',
        body:       `${requestedAmount} was recorded for your ${monthlyCall.period} capital call, and your shares have been updated.`,
        link:       '/capital-goals/my-calls',
        module:     'FINANCE',
        recordType: 'capital_goal_pledge_payments',
        recordId:   paymentId,
    });

    return { paymentId, convertedAmount, rate, isLate, daysLate, fine, pledgeStatus: newStatus };
};

// ============================================================
// APPROVE (= SETTLE) A PLEDGE PAYMENT — the single Treasurer-facing,
// money-moving action. Currency of the receiving account must match
// the pledge's own currency (same hard-reject rule Fines already
// uses). Issues real shares via the ordinary shareholder_contributions
// core, then runs the shared settlement bookkeeping above.
// ============================================================
const approvePledgePayment = async (client, {
    pledgeId, amount, accountId, approvedByUserId, paidDate, notes,
}) => {
    const pledgeResult = await client.query(
        'SELECT * FROM capital_goal_pledges WHERE id = $1 FOR UPDATE', [pledgeId]
    );
    if (pledgeResult.rows.length === 0) throw createError.notFound('Pledge not found');
    const pledge = pledgeResult.rows[0];

    if (pledge.status === 'REJECTED') {
        throw createError.badRequest('This pledge was rejected and cannot be settled');
    }
    if (pledge.status === 'FULFILLED') {
        throw createError.badRequest('This pledge has already been fully settled');
    }

    const callResult = await client.query(
        'SELECT * FROM capital_goal_monthly_calls WHERE id = $1 FOR UPDATE', [pledge.monthly_call_id]
    );
    const monthlyCall = callResult.rows[0];

    const goalResult = await client.query('SELECT * FROM capital_goals WHERE id = $1', [monthlyCall.capital_goal_id]);
    const capitalGoal = goalResult.rows[0];

    const remainingOnPledge = parseFloat(pledge.pledged_amount) - parseFloat(pledge.amount_settled);
    const requestedAmount = parseFloat(amount);
    if (requestedAmount <= 0) {
        throw createError.badRequest('Amount must be greater than zero');
    }
    if (requestedAmount > remainingOnPledge + 0.0001) {
        throw createError.badRequest(
            `This would exceed what's left on the pledge (${remainingOnPledge} remaining).`
        );
    }

    // Account must exist, be active, and match the pledge's own currency.
    const accountResult = await client.query(
        'SELECT id, currency_id, account_type FROM accounts WHERE id = $1 AND is_active = TRUE',
        [accountId]
    );
    if (accountResult.rows.length === 0) {
        throw createError.notFound('Account not found or inactive');
    }
    const account = accountResult.rows[0];
    if (account.currency_id !== pledge.currency_id) {
        throw createError.badRequest(
            'The receiving account must be in the same currency the pledge was made in.'
        );
    }

    const effectiveDate = normalizeDateInput(paidDate) || new Date().toISOString().slice(0, 10);

    const categoryId = await getOrCreateCategory(client, {
        module: 'FINANCE',
        name: 'Capital Goal Calls',
        abbreviation: 'CGC',
        description: 'Auto-provisioned category for capital goal call (call on shares) pledge settlements',
        createdBy: approvedByUserId,
    });

    const contributionResult = await creditShareholderContribution(client, {
        contributorId:     pledge.user_id,
        amount:             requestedAmount,
        contributionDate:  effectiveDate,
        categoryId,
        notes:              notes || `Capital goal call — ${monthlyCall.period} (iteration ${pledge.iteration})`,
        recordedByUserId:  approvedByUserId,
        accountId,
        // v1.85.1 — the member who pledged and paid, and the approver
        receiptParties: [
            { action: 'Pledged by', userId: pledge.user_id, at: pledge.submitted_at || pledge.created_at },
            { action: 'Approved by', userId: approvedByUserId },
        ],
        // This IS the capital-goal-call settlement itself — must not
        // re-trigger the ordinary-contribution auto-attribution path
        // (see creditShareholderContribution's own comment), or the
        // same money would be attributed twice.
        skipCapitalGoalAutoAttribution: true,
    });

    // v1.90.0 — the contribution belongs to this pledge's goal
    if (contributionResult.contributionId && (await goalColumnReady(client))) {
        await client.query('UPDATE shareholder_contributions SET capital_goal_id = $1 WHERE id = $2', [capitalGoal.id, contributionResult.contributionId]);
    }

    const settleResult = await settleApprovedContributionIntoPledge(client, {
        pledge, monthlyCall, capitalGoal, amount: requestedAmount,
        transactionId: contributionResult.transactionId,
        contributionId: contributionResult.contributionId,
        accountId, effectiveDate, approvedByUserId, notes,
        skipBaselineCap: false,
    });

    return {
        ...settleResult,
        transactionId: contributionResult.transactionId,
        referenceCode: contributionResult.referenceCode,
    };
};

// ============================================================
// ATTRIBUTE A DIRECT (NON-PLEDGE) CONTRIBUTION TO THE PRIMARY GOAL
// (v1.51.0) — "any capital contribution recorded outside the pledges
// also contributes to the capital goals (primary)". Called from
// creditShareholderContribution's own core, right after an ORDINARY
// contribution (Transactions -> Record Contribution, or a
// CONTRIBUTION_ACKNOWLEDGEMENT requisition being approved — anything
// that isn't itself a capital-call settlement) is recorded.
//
// If the contributor already has an open (non-rejected) iteration-1
// pledge for the PRIMARY goal's monthly call covering this
// contribution's own date, in the SAME currency the money actually
// arrived in, the contribution auto-settles it first — same lateness/
// fine rules as a manual Treasurer approval (no loophole for dodging a
// fine by paying the "normal" way instead of approving a pledge). Any
// amount beyond what that pledge needed (or the full amount, if there
// was no open pledge to begin with, or its currency didn't match) is
// recorded against a system-generated iteration-1 pledge sized to
// exactly what's being attributed, so the existing "who has actually
// paid" bookkeeping (capital_goal_pledge_payments / payment
// applications) stays the single source of truth no matter which
// screen the money came in through.
//
// Silently does nothing (returns null) when: tracking is disabled;
// there's no ACTIVE, call-based PRIMARY goal covering this date; or
// the date falls in a historical period (before the goal's own
// effective_from) — those are handled entirely by the read-only
// aggregate in getPeriodCollected, never by this pledge machinery.
// Never throws — a capital-goal bookkeeping hiccup must never fail an
// otherwise ordinary contribution (see creditShareholderContribution).
// ============================================================
const attributeDirectContributionToPrimaryGoal = async (client, {
    contributorId, amount, contributionDate, accountId, accountCurrencyId,
    transactionId, contributionId, approvedByUserId, capitalGoalId = null,
    pledgeId = null, // v1.93.0 — "the treasurer can pick one's pledge" when recording the contribution
}) => {
    if (pledgeId) {
        return settleContributionIntoChosenPledge(client, {
            pledgeId, contributorId, amount, contributionDate, accountId, accountCurrencyId,
            transactionId, contributionId, approvedByUserId,
        });
    }
    // ------------------------------------------------------------
    // v1.90.0 — "if a person contributes outside pledges (did not pledge
    // but contributed), this section should show that instead of
    // recording them as pledged … keeping all of them seperate".
    //   • the contribution belongs to ONE goal: the goal chosen when it
    //     was recorded, else the PRIMARY goal covering its date (or none);
    //   • it settles the member's own pledge for that month only if the
    //     pledge was made on or before the day the money came in (a pledge
    //     only counts payments made after it);
    //   • whatever is not settled into a pledge stays "without a pledge" —
    //     no pledge is made up any more. It still counts towards the goal.
    // ------------------------------------------------------------
    if (!(await isCapitalGoalTrackingEnabled(client))) return null;

    const normalizedDate = normalizeDateInput(contributionDate);
    let capitalGoal = null;
    if (capitalGoalId) {
        const g = await client.query(`SELECT * FROM capital_goals WHERE id = $1 AND status NOT IN ('CANCELLED', 'PROPOSED', 'REJECTED')`, [capitalGoalId]);
        if (!g.rows.length) throw createError.badRequest('The capital goal chosen does not exist or was cancelled.');
        capitalGoal = g.rows[0];
    } else {
        const goalResult = await client.query(`
            SELECT * FROM capital_goals
            WHERE  goal_type = 'PRIMARY' AND status = 'ACTIVE'
            AND    start_date <= $1 AND end_date >= $1
            LIMIT  1
        `, [normalizedDate]);
        capitalGoal = goalResult.rows[0] || null;
    }
    if (!capitalGoal) return null;

    if (contributionId && (await goalColumnReady(client))) {
        await client.query('UPDATE shareholder_contributions SET capital_goal_id = $1 WHERE id = $2', [capitalGoal.id, contributionId]);
    }
    if (!capitalGoal.goal_type) return { capitalGoalId: capitalGoal.id, settlements: [], withoutPledge: parseFloat(amount) };

    const period = normalizedDate.slice(0, 7);
    if (isHistoricalPeriod(period, capitalGoal)) return { capitalGoalId: capitalGoal.id, settlements: [], withoutPledge: parseFloat(amount) };

    const callResult = await client.query(
        'SELECT * FROM capital_goal_monthly_calls WHERE capital_goal_id = $1 AND period = $2 FOR UPDATE',
        [capitalGoal.id, period]
    );
    if (callResult.rows.length === 0) return { capitalGoalId: capitalGoal.id, settlements: [], withoutPledge: parseFloat(amount) };
    const monthlyCall = callResult.rows[0];

    // The member's own iteration-1 pledge for this month, made on or before
    // the day the money came in, in the same currency, not pardoned.
    const existingResult = await client.query(`
        SELECT * FROM capital_goal_pledges
        WHERE  monthly_call_id = $1 AND user_id = $2 AND iteration = 1
        AND    status IN ('PENDING', 'PARTIAL')
        AND    COALESCE(is_system_generated, FALSE) = FALSE
        AND    (submitted_at AT TIME ZONE 'Africa/Kampala')::date <= $3::date
        AND    currency_id = $4
        FOR UPDATE
    `, [monthlyCall.id, contributorId, normalizedDate, accountCurrencyId]).catch(async () => client.query(`
        SELECT * FROM capital_goal_pledges
        WHERE  monthly_call_id = $1 AND user_id = $2 AND iteration = 1 AND status IN ('PENDING', 'PARTIAL')
        AND    (submitted_at AT TIME ZONE 'Africa/Kampala')::date <= $3::date AND currency_id = $4 FOR UPDATE
    `, [monthlyCall.id, contributorId, normalizedDate, accountCurrencyId]));

    const requestedAmount = parseFloat(amount);
    const settlements = [];
    let remaining = requestedAmount;
    const pledge = existingResult.rows[0] || null;
    if (pledge) {
        const remainingOnPledge = Math.max(0, parseFloat(pledge.pledged_amount) - parseFloat(pledge.amount_settled));
        if (remainingOnPledge > 0.0001) {
            const applyToExisting = Math.min(remaining, remainingOnPledge);
            settlements.push(await settleApprovedContributionIntoPledge(client, {
                pledge, monthlyCall, capitalGoal, amount: applyToExisting,
                transactionId, contributionId, accountId,
                effectiveDate: normalizedDate, approvedByUserId, notes: 'Settled from a contribution made after the pledge',
                skipBaselineCap: true,
            }));
            remaining = parseFloat((remaining - applyToExisting).toFixed(4));
        }
    }
    return { capitalGoalId: capitalGoal.id, monthlyCallId: monthlyCall.id, period: monthlyCall.period, settlements, withoutPledge: remaining };
};

// ============================================================
// v1.93.0 — A CONTRIBUTION THAT PAYS A CHOSEN PLEDGE
// Record Contribution › "This pays a pledge". The pledge must be the
// contributor's, still owed and in the currency of the receiving
// account; the contribution belongs to the pledge's goal. Paid up to
// what is still owed on the pledge (the rest stays "without a pledge");
// lateness and fines exactly as for any payment of that pledge.
// checkChosenPledge is called first by the controller, so a wrong
// choice is refused before anything is recorded.
// ============================================================
const checkChosenPledge = async (client, { pledgeId, contributorId, accountCurrencyId }) => {
    const r = await client.query(`
        SELECT p.*, mc.capital_goal_id, mc.period, cur.code AS currency_code, rr.reference_code
        FROM   capital_goal_pledges p
        JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
        JOIN   currencies cur ON cur.id = p.currency_id
        JOIN   references_registry rr ON rr.id = p.reference_id
        WHERE  p.id = $1`, [pledgeId]);
    if (!r.rows.length) throw createError.badRequest('The pledge chosen does not exist.');
    const p = r.rows[0];
    if (p.user_id !== contributorId) throw createError.badRequest(`Pledge ${p.reference_code} belongs to someone else — choose one of the contributor's own pledges.`);
    if (!['PENDING', 'PARTIAL'].includes(p.status)) throw createError.badRequest(`Pledge ${p.reference_code} is ${p.status.toLowerCase()} — nothing is owed on it.`);
    if (accountCurrencyId && p.currency_id !== accountCurrencyId) {
        throw createError.badRequest(`Pledge ${p.reference_code} is in ${p.currency_code}; the money must go into an account in ${p.currency_code}.`);
    }
    return p;
};

const settleContributionIntoChosenPledge = async (client, {
    pledgeId, contributorId, amount, contributionDate, accountId, accountCurrencyId,
    transactionId, contributionId, approvedByUserId,
}) => {
    const p = await checkChosenPledge(client, { pledgeId, contributorId, accountCurrencyId });
    const pledge = (await client.query('SELECT * FROM capital_goal_pledges WHERE id = $1 FOR UPDATE', [pledgeId])).rows[0];
    const monthlyCall = (await client.query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1 FOR UPDATE', [pledge.monthly_call_id])).rows[0];
    const capitalGoal = (await client.query('SELECT * FROM capital_goals WHERE id = $1', [monthlyCall.capital_goal_id])).rows[0];
    if (contributionId && (await goalColumnReady(client))) {
        await client.query('UPDATE shareholder_contributions SET capital_goal_id = $1 WHERE id = $2', [capitalGoal.id, contributionId]);
    }
    const owed = Math.max(0, parseFloat(pledge.pledged_amount) - parseFloat(pledge.amount_settled));
    const apply = Math.min(parseFloat(amount), owed);
    const settlements = [];
    if (apply > 0.0001) {
        settlements.push(await settleApprovedContributionIntoPledge(client, {
            pledge, monthlyCall, capitalGoal, amount: apply, transactionId, contributionId, accountId,
            effectiveDate: normalizeDateInput(contributionDate), approvedByUserId,
            notes: `Paid with the contribution recorded for pledge ${p.reference_code}`, skipBaselineCap: true,
        }));
    }
    return { capitalGoalId: capitalGoal.id, monthlyCallId: monthlyCall.id, period: monthlyCall.period, settlements,
        pledgeId, paidOnPledge: apply, withoutPledge: round4(parseFloat(amount) - apply) };
};

// ============================================================
// v1.90.0 — MONEY OF ONE GOAL
// A contribution belongs to one goal (shareholder_contributions.
// capital_goal_id). Money paid against a pledge is counted through the
// pledge machinery (capital_goal_payment_applications); the rest of each
// contribution of the goal — "without a pledge" — is counted here, in
// the month of the contribution, converted into the goal's currency at
// the contribution's date. Before the v1.90.0 update (no column) the old
// behaviour applies.
// ============================================================
let goalColumnCache = null;
const goalColumnReady = async (client) => {
    if (goalColumnCache !== null) return goalColumnCache;
    const r = await client.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'shareholder_contributions' AND column_name = 'capital_goal_id'`);
    goalColumnCache = r.rows.length > 0;
    return goalColumnCache;
};

const toGoalCurrency = async (client, amount, currencyId, goalCurrencyId, date) => {
    if (currencyId === goalCurrencyId) return amount;
    try {
        const rate = await getExchangeRateOn(client, currencyId, goalCurrencyId, normalizeDateInput(date));
        return amount * rate;
    } catch {
        return null; // no exchange rate on record — left out, as before
    }
};

// Each contribution of the goal with the part NOT paid through a pledge.
//   { id, user_id, period, date, amount, currency_id, converted, unpledged, unpledgedConverted }
const goalContributions = async (client, goal) => {
    if (!(await goalColumnReady(client))) return null;
    const r = await client.query(`
        SELECT sc.id, sc.user_id, sc.amount, sc.currency_id, sc.contribution_date::text AS contribution_date,
               COALESCE((SELECT SUM(pp.amount) FROM capital_goal_pledge_payments pp
                         WHERE pp.shareholder_contribution_id = sc.id), 0) AS pledged_part,
               COALESCE((SELECT SUM(pp.converted_amount_goal_currency) FROM capital_goal_pledge_payments pp
                         JOIN capital_goal_pledges p ON p.id = pp.pledge_id
                         WHERE pp.shareholder_contribution_id = sc.id AND COALESCE(p.is_system_generated, FALSE) = TRUE), 0) AS system_part
        FROM   shareholder_contributions sc
        WHERE  sc.capital_goal_id = $1 AND sc.status = 'APPROVED'
        ORDER  BY sc.contribution_date, sc.id`, [goal.id]);
    const out = [];
    for (const row of r.rows) {
        const amount = parseFloat(row.amount);
        const unpledged = Math.max(0, amount - parseFloat(row.pledged_part));
        const converted = await toGoalCurrency(client, amount, row.currency_id, goal.currency_id, row.contribution_date);
        out.push({
            id: row.id, user_id: row.user_id, date: row.contribution_date, period: row.contribution_date.slice(0, 7),
            amount, currency_id: row.currency_id, converted,
            unpledged, unpledgedConverted: converted === null ? null : (amount > 0 ? converted * (unpledged / amount) : 0),
            // paid through a pledge the system made up before v1.90.0 —
            // shown to the member as "without a pledge" too
            systemPledgedConverted: parseFloat(row.system_part) || 0,
        });
    }
    return out;
};

// Money counted for one month of a call-based goal outside the pledge
// machinery: the "without a pledge" part of its contributions, plus —
// for contributions settled into a pledge the system made up before
// v1.90.0 — nothing extra (those are already in the applications).
const unpledgedForPeriod = async (client, goal, period) => {
    const rows = await goalContributions(client, goal);
    if (!rows) return 0;
    return rows.filter(c => c.period === period && c.unpledgedConverted !== null)
        .reduce((s, c) => s + c.unpledgedConverted, 0);
};

// ============================================================
// OLDEST-PERIOD-FIRST ALLOCATION (iteration 2 only) — mirrors
// sideFundService.applySideFundPayment's cascading pattern. Consumes
// the payment against every still-short period from the very oldest
// through the current one; any remainder beyond every real shortfall
// (including this month's own) is simply added to the current
// month — a deliberate, allowed overshoot.
// ============================================================
const allocateAcrossPeriodsOldestFirst = async (client, {
    paymentId, capitalGoalId, uptoPeriod, thisMonthlyCallId, amount, effectivePeriod,
}) => {
    // Historical (pre-effective-date) periods are excluded — they were
    // generated CLOSED with no real shortfall to speak of (their
    // "collected" figure is a read-only aggregate, never backed by
    // capital_goal_payment_applications), so without this filter every
    // historical month would look infinitely short and silently soak
    // up iteration-2 money that belongs to the live period it was
    // actually paid against.
    const periods = await client.query(`
        SELECT id, period, monthly_target FROM capital_goal_monthly_calls
        WHERE  capital_goal_id = $1 AND period <= $2
        ${effectivePeriod ? 'AND period >= $3' : ''}
        ORDER  BY period ASC
    `, effectivePeriod ? [capitalGoalId, uptoPeriod, effectivePeriod] : [capitalGoalId, uptoPeriod]);

    let remaining = amount;
    let appliedAny = false;
    for (const period of periods.rows) {
        if (remaining <= 0) break;
        const settled = await getPeriodSettled(client, period.id);
        const shortfall = Math.max(0, parseFloat(period.monthly_target) - settled);
        if (shortfall <= 0) continue;

        const applyAmount = Math.min(remaining, shortfall);
        await client.query(`
            INSERT INTO capital_goal_payment_applications (payment_id, monthly_call_id, amount)
            VALUES ($1, $2, $3)
        `, [paymentId, period.id, applyAmount]);
        remaining -= applyAmount;
        appliedAny = true;
    }

    // Overshoot beyond every real shortfall (including the current
    // month's own) — dumped onto the current month itself.
    if (remaining > 0.0001) {
        await client.query(`
            INSERT INTO capital_goal_payment_applications (payment_id, monthly_call_id, amount)
            VALUES ($1, $2, $3)
        `, [paymentId, thisMonthlyCallId, remaining]);
        appliedAny = true;
    }

    if (!appliedAny) {
        // Defensive — should be unreachable given the caller always
        // passes amount > 0, but never leave a payment with zero
        // application rows.
        await client.query(`
            INSERT INTO capital_goal_payment_applications (payment_id, monthly_call_id, amount)
            VALUES ($1, $2, $3)
        `, [paymentId, thisMonthlyCallId, amount]);
    }
};

// ============================================================
// CRON HELPERS — see jobs/scheduler.js for the actual schedules.
// ============================================================

// Called once a monthly call's iteration-1 deadline has passed.
// Closes it outright if the target was fully met by then; otherwise
// opens iteration 2 for exactly ITERATION2_WINDOW_DAYS.
const processIteration1Deadline = async (client, monthlyCall) => {
    const { shortfall } = await getPeriodShortfall(client, monthlyCall);
    if (shortfall <= 0) {
        await client.query("UPDATE capital_goal_monthly_calls SET status = 'CLOSED' WHERE id = $1", [monthlyCall.id]);
        await releaseReserves(client, monthlyCall, 'the month was met in round 1'); // v1.93.0
        return { opened: false, reason: 'target already met' };
    }

    const ctx = await computeIteration2Context(client, monthlyCall);
    const { iteration2_window_days } = await getFineSettings(client);
    const deadline2 = toISODate(addDaysUTC(monthlyCall.iteration1_deadline, iteration2_window_days));

    // v1.93.0 — round 2 is made from the reserves: the shortfall (this
    // month's + any carried forward) is shared among the members who
    // reserved something, in proportion to their reserves, never more
    // than each one reserved. Nobody pledges again.
    // v1.97.0 — each member is now ASKED: they confirm, change (up to
    // what the month still needs) or drop it within the days set (7);
    // only a confirmed amount is owed. The round-2 payment deadline comes
    // after the days to answer.
    if (await reserveRequestsReady(client)) {
        const fs = await getFineSettings(client);
        const today = new Date().toISOString().slice(0, 10);
        const d1 = normalizeDateInput(monthlyCall.iteration1_deadline);
        const start = today > d1 ? today : d1;
        const confirmBy = toISODate(addDaysUTC(start, fs.reserve_confirm_days));
        const payBy = toISODate(addDaysUTC(confirmBy, fs.iteration2_window_days));
        await client.query(`
            UPDATE capital_goal_monthly_calls
            SET    status = 'ITERATION_2', iteration2_deadline = $1, round2_from_reserves = TRUE,
                   round2_need_goal = $3, round2_confirm_by = $4
            WHERE  id = $2
        `, [payBy, monthlyCall.id, round4(ctx.combinedTarget), confirmBy]);
        const asked = await askReserves(client, { ...monthlyCall, round2_confirm_by: confirmBy, iteration2_deadline: payBy }, ctx.combinedTarget);
        await logAction(null, ACTIONS.CAPITAL_GOAL_CALL_ITERATION2_OPENED, MODULES.FINANCE, {
            recordType: 'capital_goal_monthly_calls',
            recordId:   monthlyCall.id,
            description: `Round 2 opened for ${monthlyCall.period}: short ${round2(ctx.combinedTarget)} ` +
                `(own shortfall ${round2(ctx.ownShortfall)} + backlog ${round2(ctx.backlog)}); ` +
                `${asked.length} member(s) asked to confirm ${round2(asked.reduce((s, a) => s + a.askedGoal, 0))} of their reserves by ${confirmBy}; pay by ${payBy}`,
            client,
        });
        return { opened: true, ...ctx, iteration2Deadline: payBy, confirmBy, fromReserves: true, asked };
    }
    if (await reservesReady(client)) {
        await client.query(`
            UPDATE capital_goal_monthly_calls
            SET    status = 'ITERATION_2', iteration2_deadline = $1, round2_from_reserves = TRUE
            WHERE  id = $2
        `, [deadline2, monthlyCall.id]);
        const called = await callReserves(client, monthlyCall, ctx.combinedTarget, deadline2);
        await logAction(null, ACTIONS.CAPITAL_GOAL_CALL_ITERATION2_OPENED, MODULES.FINANCE, {
            recordType: 'capital_goal_monthly_calls',
            recordId:   monthlyCall.id,
            description: `Round 2 opened for ${monthlyCall.period} from the reserves: short ${round2(ctx.combinedTarget)} ` +
                `(own shortfall ${round2(ctx.ownShortfall)} + backlog ${round2(ctx.backlog)}); ` +
                `${called.length} member(s) asked for ${round2(called.reduce((s, c) => s + c.calledGoal, 0))} in all`,
            client,
        });
        return { opened: true, ...ctx, iteration2Deadline: deadline2, fromReserves: true, called };
    }

    await client.query(`
        UPDATE capital_goal_monthly_calls
        SET    status = 'ITERATION_2', iteration2_deadline = $1
        WHERE  id = $2
    `, [deadline2, monthlyCall.id]);

    await logAction(null, ACTIONS.CAPITAL_GOAL_CALL_ITERATION2_OPENED, MODULES.FINANCE, {
        recordType: 'capital_goal_monthly_calls',
        recordId:   monthlyCall.id,
        description: `Iteration 2 opened for ${monthlyCall.period}: combined target ${ctx.combinedTarget} (own shortfall ${ctx.ownShortfall} + backlog ${ctx.backlog}), ${ctx.eligibleUserIds.length} eligible shareholder(s)`,
        client,
    });

    for (const userId of ctx.eligibleUserIds) {
        notify({
            userId,
            type:       'CAPITAL_GOAL_CALL_ITERATION2_OPENED',
            title:      'A second capital call round is open',
            body:       `${monthlyCall.period}'s capital call fell short — as someone who pledged above the baseline, you can offer to cover part or all of the remaining ${ctx.combinedTarget}, no fines apply.`,
            link:       '/capital-goals/my-calls',
            module:     'FINANCE',
            recordType: 'capital_goal_monthly_calls',
            recordId:   monthlyCall.id,
        });
    }

    return { opened: true, ...ctx, iteration2Deadline: deadline2 };
};

// ============================================================
// v1.93.0 — RESERVES (what members pledged above the equal share)
// ============================================================
let reservesColumnCache = null;
const reservesReady = async (client) => {
    if (reservesColumnCache !== null) return reservesColumnCache;
    const r = await client.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'capital_goal_pledges' AND column_name = 'reserved_amount'`);
    reservesColumnCache = r.rows.length > 0;
    return reservesColumnCache;
};

const heldReserves = async (client, monthlyCallId) => (await client.query(`
    SELECT * FROM capital_goal_pledges
    WHERE  monthly_call_id = $1 AND iteration = 1 AND reserve_status = 'HELD'
    AND    status NOT IN ('REJECTED', 'PARDONED') AND reserved_amount > 0
    ORDER  BY submitted_at, id
    FOR UPDATE`, [monthlyCallId])).rows;

const releaseReserves = async (client, monthlyCall, why) => {
    if (!(await reservesReady(client))) return [];
    const rows = await heldReserves(client, monthlyCall.id);
    for (const p of rows) {
        await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'RELEASED' WHERE id = $1`, [p.id]);
        notify({
            userId: p.user_id, type: 'CAPITAL_GOAL_CALL_RESERVE_RELEASED',
            title: `Your reserve for ${monthlyCall.period} is not needed`,
            body: `${round2(parseFloat(p.reserved_amount))} you reserved for round 2 of ${monthlyCall.period} is not needed — ${why}. Nothing more is owed on it.`,
            link: '/capital-goals?tab=mine', module: 'FINANCE', recordType: 'capital_goal_pledges', recordId: p.id,
        });
    }
    return rows;
};

// Asks the reserves for `needGoal` (in the goal's currency), in
// proportion to each reserve, each at most its own reserve. Each amount
// asked for becomes a round-2 pledge (accepted at once, no late fine).
const callReserves = async (client, monthlyCall, needGoal, deadline2) => {
    const rows = await heldReserves(client, monthlyCall.id);
    const goal = (await client.query('SELECT id, currency_id FROM capital_goals WHERE id = $1', [monthlyCall.capital_goal_id])).rows[0];
    const asOf = normalizeDateInput(monthlyCall.iteration1_deadline);
    const reserves = [];
    for (const p of rows) {
        let rate = 1; // pledge currency → goal currency
        if (p.currency_id !== goal.currency_id) {
            try { rate = await getExchangeRateOn(client, p.currency_id, goal.currency_id, asOf); } catch { continue; } // no rate: left out
        }
        reserves.push({ p, rate, goalValue: parseFloat(p.reserved_amount) * rate });
    }
    const totalGoal = reserves.reduce((s, r) => s + r.goalValue, 0);
    const toCall = Math.min(Math.max(0, needGoal), totalGoal);
    const called = [];
    for (const r of reserves) {
        const shareGoal = totalGoal > 0 ? toCall * (r.goalValue / totalGoal) : 0;
        const amount = Math.min(parseFloat(r.p.reserved_amount), round2(shareGoal / r.rate));
        if (amount < 0.01) {
            await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'RELEASED' WHERE id = $1`, [r.p.id]);
            continue;
        }
        const exists = await client.query(
            'SELECT id FROM capital_goal_pledges WHERE monthly_call_id = $1 AND user_id = $2 AND iteration = 2', [monthlyCall.id, r.p.user_id]);
        if (exists.rows.length) continue; // already has a round-2 pledge (made before v1.93.0)
        const { referenceId, referenceCode } = await generateReference(client, MODULE_CODES.CAPITAL_GOAL, 'CALL', 'capital_goal_pledges', r.p.user_id);
        const ins = await client.query(`
            INSERT INTO capital_goal_pledges (
                reference_id, monthly_call_id, user_id, iteration, currency_id, pledged_amount, baseline_amount_snapshot,
                status, offered_amount, accepted_at, source_pledge_id)
            VALUES ($1, $2, $3, 2, $4, $5, $5, 'PENDING', $5, NOW(), $6) RETURNING id`,
        [referenceId, monthlyCall.id, r.p.user_id, r.p.currency_id, amount, r.p.id]);
        await linkReferenceToRecord(client, referenceId, ins.rows[0].id);
        await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'CALLED', reserve_called_amount = $2 WHERE id = $1`, [r.p.id, amount]);
        const cur = (await client.query('SELECT code FROM currencies WHERE id = $1', [r.p.currency_id])).rows[0];
        notify({
            userId: r.p.user_id, type: 'CAPITAL_GOAL_CALL_RESERVE_CALLED',
            title: `Round 2 for ${monthlyCall.period}: ${cur ? cur.code : ''} ${round2(amount)} of your reserve is needed`,
            body: `${monthlyCall.period} fell short after round 1. Of the ${round2(parseFloat(r.p.reserved_amount))} you reserved, ` +
                `${round2(amount)} is now asked for (shared among the members with a reserve, in proportion to their reserves). ` +
                `Please pay it by ${deadline2}; no late fine applies in round 2. Reference: ${referenceCode}.`,
            link: '/capital-goals?tab=mine', module: 'FINANCE', recordType: 'capital_goal_pledges', recordId: ins.rows[0].id,
        });
        called.push({ pledgeId: ins.rows[0].id, sourcePledgeId: r.p.id, userId: r.p.user_id, amount, calledGoal: amount * r.rate, referenceCode });
    }
    return called;
};

// ============================================================
// v1.97.0 — ROUND 2 ASKS EACH RESERVE TO BE CONFIRMED
// When a month falls short, every member with a reserve is asked for
// their share of what is short (in proportion to the reserves, never
// more than their own reserve). They answer within the days set (7):
//   • Confirm      — the amount asked is locked in as owed (a round-2
//                    pledge); fined if late only when the goal has
//                    round-2 fines on.
//   • Change       — any amount down, or up to what the month still
//                    needs; locked in the same way.
//   • I can't      — the reserve is dropped; the answer is kept.
//   • (no answer)  — dropped after the last day, kept as "no answer".
// When everyone has answered and the month is still short, those who
// confirmed are asked once, optionally, whether they can add more.
// Every question and answer stays in capital_goal_reserve_requests for
// the statistics. Nothing here touches the books: a payment is still
// recorded the usual way against the round-2 pledge.
// ============================================================
let reserveRequestsCache = null;
const reserveRequestsReady = async (client) => {
    if (reserveRequestsCache !== null) return reserveRequestsCache;
    const r = await client.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'capital_goal_reserve_requests'`);
    reserveRequestsCache = r.rows.length > 0;
    return reserveRequestsCache;
};
const floor2 = (n) => Math.floor((Number(n) + 1e-9) * 100) / 100;
const todayISO = () => new Date().toISOString().slice(0, 10);
const currencyCode = async (client, id) => ((await client.query('SELECT code FROM currencies WHERE id = $1', [id])).rows[0] || {}).code || '';
const LOCKED = ['CONFIRMED', 'CHANGED'];

// What round 2 still needs, in the goal's currency: what it had to find
// less every amount already confirmed (except `exceptRequestId`).
const round2Remaining = async (client, monthlyCall, exceptRequestId = null) => {
    const need = parseFloat(monthlyCall.round2_need_goal || 0);
    const r = await client.query(`
        SELECT COALESCE(SUM(confirmed_amount * rate_to_goal), 0) AS s
        FROM   capital_goal_reserve_requests
        WHERE  monthly_call_id = $1 AND status = ANY($2) AND ($3::int IS NULL OR id <> $3)`,
    [monthlyCall.id, LOCKED, exceptRequestId]);
    return Math.max(0, round4(need - parseFloat(r.rows[0].s)));
};

const askReserves = async (client, monthlyCall, needGoal) => {
    const rows = await heldReserves(client, monthlyCall.id);
    const goal = (await client.query('SELECT id, title, currency_id FROM capital_goals WHERE id = $1', [monthlyCall.capital_goal_id])).rows[0];
    const asOf = normalizeDateInput(monthlyCall.iteration1_deadline);
    const reserves = [];
    for (const p of rows) {
        let rate = 1; // pledge currency → goal currency
        if (p.currency_id !== goal.currency_id) {
            try { rate = await getExchangeRateOn(client, p.currency_id, goal.currency_id, asOf); } catch { continue; } // no rate: left out
        }
        reserves.push({ p, rate, goalValue: parseFloat(p.reserved_amount) * rate });
    }
    const totalGoal = reserves.reduce((s, r) => s + r.goalValue, 0);
    const toAsk = Math.min(Math.max(0, needGoal), totalGoal);
    const asked = [];
    for (const r of reserves) {
        const shareGoal = totalGoal > 0 ? toAsk * (r.goalValue / totalGoal) : 0;
        const amount = Math.min(parseFloat(r.p.reserved_amount), round2(shareGoal / r.rate));
        if (amount < 0.01) {
            await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'RELEASED' WHERE id = $1`, [r.p.id]);
            continue;
        }
        const exists = await client.query(
            'SELECT id FROM capital_goal_pledges WHERE monthly_call_id = $1 AND user_id = $2 AND iteration = 2', [monthlyCall.id, r.p.user_id]);
        if (exists.rows.length) continue; // already has a round-2 pledge (made before)
        const ins = await client.query(`
            INSERT INTO capital_goal_reserve_requests
                (monthly_call_id, user_id, kind, source_pledge_id, currency_id, reserved_amount, asked_amount, rate_to_goal, answer_by)
            VALUES ($1, $2, 'RESERVE', $3, $4, $5, $6, $7, $8)
            ON CONFLICT (monthly_call_id, user_id, kind) DO NOTHING
            RETURNING id`,
        [monthlyCall.id, r.p.user_id, r.p.id, r.p.currency_id, r.p.reserved_amount, amount, r.rate, monthlyCall.round2_confirm_by]);
        if (!ins.rows.length) continue;
        const cur = await currencyCode(client, r.p.currency_id);
        notify({
            userId: r.p.user_id, type: 'CAPITAL_GOAL_RESERVE_ASKED',
            title: `Round 2 for ${monthlyCall.period}: can you still give ${cur} ${round2(amount)}?`,
            body: `${monthlyCall.period} (${goal.title}) fell short after round 1. Of the ${cur} ${round2(parseFloat(r.p.reserved_amount))} you reserved, ` +
                `${cur} ${round2(amount)} is asked of you. Please confirm it, change it, or say you can't, by ${normalizeDateInput(monthlyCall.round2_confirm_by)}. ` +
                `Nothing is owed until you confirm; with no answer it is dropped.`,
            link: `/capital-goals/reserve/${ins.rows[0].id}`, module: 'FINANCE',
            recordType: 'capital_goal_reserve_requests', recordId: ins.rows[0].id,
        });
        asked.push({ requestId: ins.rows[0].id, userId: r.p.user_id, amount, askedGoal: amount * r.rate });
    }
    return asked;
};

const lockRequestRow = async (client, requestId) => {
    const r = await client.query('SELECT * FROM capital_goal_reserve_requests WHERE id = $1 FOR UPDATE', [requestId]);
    if (!r.rows.length) throw createError.notFound('This round-2 question was not found.');
    return r.rows[0];
};

// Answer a question: answer = CONFIRM | CHANGE | DECLINE.
const answerReserveRequest = async (client, { requestId, userId, answer, amount, note }) => {
    if (!(await reserveRequestsReady(client))) throw createError.badRequest('Run the database updater (v1.97.0) first.');
    const req = await lockRequestRow(client, requestId);
    if (req.user_id !== userId) throw createError.forbidden('Only the member asked can answer this.');
    if (req.status !== 'WAITING') throw createError.badRequest(`This was already answered (${req.status.toLowerCase().replace('_', ' ')}).`);
    const call = (await client.query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1 FOR UPDATE', [req.monthly_call_id])).rows[0];
    if (call.status !== 'ITERATION_2') throw createError.badRequest('Round 2 of this month is closed.');
    if (todayISO() > normalizeDateInput(req.answer_by)) {
        throw createError.badRequest(`The last day to answer was ${normalizeDateInput(req.answer_by)}.`);
    }
    const cur = await currencyCode(client, req.currency_id);
    const goal = (await client.query('SELECT * FROM capital_goals WHERE id = $1', [call.capital_goal_id])).rows[0];
    const cleanNote = note ? String(note).trim().slice(0, 500) : null;

    if (answer === 'DECLINE') {
        await client.query(`UPDATE capital_goal_reserve_requests SET status = 'DECLINED', answered_at = NOW(), note = $2 WHERE id = $1`, [req.id, cleanNote]);
        if (req.kind === 'RESERVE' && req.source_pledge_id) {
            await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'DROPPED' WHERE id = $1`, [req.source_pledge_id]);
        }
        await logAction(userId, ACTIONS.CAPITAL_GOAL_CALL_PLEDGE_SUBMITTED, MODULES.FINANCE, {
            recordType: 'capital_goal_reserve_requests', recordId: req.id,
            description: `Round 2 (${call.period}): ${req.kind === 'RESERVE' ? 'reserve dropped — the member cannot give it' : 'declined to add more'}` +
                ` (${cur} ${round2(parseFloat(req.asked_amount))} asked)${cleanNote ? `: ${cleanNote}` : ''}`,
            client,
        });
        await afterRound2Answer(client, call.id);
        return { status: 'DECLINED', message: req.kind === 'RESERVE' ? 'Your reserve is dropped — nothing is owed on it. Thank you for answering.' : 'Noted — nothing more is asked of you.' };
    }

    if (answer !== 'CONFIRM' && answer !== 'CHANGE') throw createError.badRequest('Answer with confirm, change or decline.');
    const rate = parseFloat(req.rate_to_goal) || 1;
    const remaining = await round2Remaining(client, call, req.id);
    const cap = floor2(remaining / rate);
    if (cap < 0.01) {
        await client.query(`UPDATE capital_goal_reserve_requests SET status = 'RELEASED', answered_at = NOW() WHERE id = $1`, [req.id]);
        if (req.kind === 'RESERVE' && req.source_pledge_id) await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'RELEASED' WHERE id = $1`, [req.source_pledge_id]);
        return { status: 'RELEASED', message: 'Others have already covered what the month needed — nothing is owed on your reserve.' };
    }
    let value;
    let changed;
    if (answer === 'CONFIRM') {
        if (req.kind === 'ADD_MORE') throw createError.badRequest('Type how much more you can add.');
        value = Math.min(round2(parseFloat(req.asked_amount)), cap);
        changed = value < round2(parseFloat(req.asked_amount)) - 0.001;
    } else {
        value = round2(parseFloat(amount));
        if (!(value > 0)) throw createError.badRequest('Type an amount above 0, or choose "I can\'t".');
        if (value > cap + 0.001) {
            throw createError.badRequest(`The month still needs only ${cur} ${cap.toLocaleString('en-US', { minimumFractionDigits: 2 })} — you can confirm up to that.`);
        }
        changed = Math.abs(value - round2(parseFloat(req.asked_amount))) > 0.001 || req.kind === 'ADD_MORE';
    }
    const status = changed && req.kind === 'RESERVE' ? 'CHANGED' : 'CONFIRMED';

    // Lock it in as owed: the round-2 pledge.
    let pledgeId;
    let referenceCode;
    const existing = (await client.query(
        'SELECT * FROM capital_goal_pledges WHERE monthly_call_id = $1 AND user_id = $2 AND iteration = 2 FOR UPDATE', [call.id, userId])).rows[0];
    if (existing) {
        const newPledged = round4(parseFloat(existing.pledged_amount) + value);
        const st = parseFloat(existing.amount_settled) >= newPledged - 0.0001 ? 'FULFILLED' : (parseFloat(existing.amount_settled) > 0 ? 'PARTIAL' : 'PENDING');
        await client.query(`UPDATE capital_goal_pledges SET pledged_amount = $2, offered_amount = COALESCE(offered_amount, 0) + $3, status = $4 WHERE id = $1`,
            [existing.id, newPledged, value, st]);
        pledgeId = existing.id;
        referenceCode = ((await client.query('SELECT reference_code FROM references_registry WHERE id = $1', [existing.reference_id])).rows[0] || {}).reference_code;
    } else {
        const ref = await generateReference(client, MODULE_CODES.CAPITAL_GOAL, 'CALL', 'capital_goal_pledges', userId);
        const ins = await client.query(`
            INSERT INTO capital_goal_pledges (
                reference_id, monthly_call_id, user_id, iteration, currency_id, pledged_amount, baseline_amount_snapshot,
                status, offered_amount, accepted_at, source_pledge_id)
            VALUES ($1, $2, $3, 2, $4, $5, $6, 'PENDING', $5, NOW(), $7) RETURNING id`,
        [ref.referenceId, call.id, userId, req.currency_id, value, round2(parseFloat(req.asked_amount)), req.source_pledge_id]);
        await linkReferenceToRecord(client, ref.referenceId, ins.rows[0].id);
        pledgeId = ins.rows[0].id;
        referenceCode = ref.referenceCode;
    }
    if (req.kind === 'RESERVE' && req.source_pledge_id) {
        await client.query(`
            UPDATE capital_goal_pledges SET reserve_status = 'CALLED', reserve_called_amount = LEAST(reserved_amount, $2) WHERE id = $1`,
        [req.source_pledge_id, value]);
    }
    await client.query(`
        UPDATE capital_goal_reserve_requests SET status = $2, confirmed_amount = $3, answered_at = NOW(), note = $4, round2_pledge_id = $5 WHERE id = $1`,
    [req.id, status, value, cleanNote, pledgeId]);
    await logAction(userId, ACTIONS.CAPITAL_GOAL_CALL_PLEDGE_SUBMITTED, MODULES.FINANCE, {
        recordType: 'capital_goal_reserve_requests', recordId: req.id,
        newValues: { kind: req.kind, asked: parseFloat(req.asked_amount), confirmed: value, status },
        description: `Round 2 (${call.period}): ${req.kind === 'RESERVE' ? 'reserve' : 'more'} ${status === 'CHANGED' ? 'changed and confirmed' : 'confirmed'} — ` +
            `${cur} ${round2(value)} now owed (${referenceCode}), pay by ${normalizeDateInput(call.iteration2_deadline)}`,
        client,
    });
    const fines = goal && goalFines(await getFineSettings(client), goal).round2;
    notify({
        userId, type: 'CAPITAL_GOAL_RESERVE_CONFIRMED',
        title: `${cur} ${round2(value)} confirmed for round 2 of ${call.period}`,
        body: `You confirmed ${cur} ${round2(value)}. It is now owed — please pay it by ${normalizeDateInput(call.iteration2_deadline)}` +
            `${fines ? '; a late payment is fined as in round 1' : '; no late fine applies to this goal in round 2'}. Reference: ${referenceCode}.`,
        link: `/capital-goals/reserve/${req.id}`, module: 'FINANCE', recordType: 'capital_goal_pledges', recordId: pledgeId,
    });
    await afterRound2Answer(client, call.id);
    return { status, confirmed: value, pledgeId, referenceCode, payBy: normalizeDateInput(call.iteration2_deadline), finesOn: !!fines };
};

// After an answer (or an expiry): release the questions no longer
// needed; once every reserve has answered and the month is still
// short, ask those who confirmed — once — whether they can add more.
const afterRound2Answer = async (client, monthlyCallId) => {
    const call = (await client.query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1', [monthlyCallId])).rows[0];
    if (!call || call.status !== 'ITERATION_2' || !call.round2_confirm_by) return;
    const remaining = await round2Remaining(client, call);
    if (remaining < 0.005) {
        const open = (await client.query(`
            UPDATE capital_goal_reserve_requests SET status = 'RELEASED', answered_at = NOW()
            WHERE  monthly_call_id = $1 AND status = 'WAITING' RETURNING *`, [call.id])).rows;
        for (const q of open) {
            if (q.kind === 'RESERVE' && q.source_pledge_id) await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'RELEASED' WHERE id = $1`, [q.source_pledge_id]);
            notify({
                userId: q.user_id, type: 'CAPITAL_GOAL_CALL_RESERVE_RELEASED',
                title: `Round 2 for ${call.period} is covered`,
                body: `The others have confirmed what ${call.period} still needed, so nothing is asked of you any more. Nothing is owed on it.`,
                link: '/capital-goals?tab=mine', module: 'FINANCE', recordType: 'capital_goal_reserve_requests', recordId: q.id,
            });
        }
        return;
    }
    if (call.round2_add_more_sent_at) return;
    const waiting = await client.query(`SELECT 1 FROM capital_goal_reserve_requests WHERE monthly_call_id = $1 AND kind = 'RESERVE' AND status = 'WAITING' LIMIT 1`, [call.id]);
    if (waiting.rows.length) return;
    const confirmers = (await client.query(`
        SELECT * FROM capital_goal_reserve_requests
        WHERE  monthly_call_id = $1 AND kind = 'RESERVE' AND status = ANY($2) ORDER BY id`, [call.id, LOCKED])).rows;
    const payBy = normalizeDateInput(call.iteration2_deadline);
    const fs = await getFineSettings(client);
    let answerBy = toISODate(addDaysUTC(todayISO(), fs.add_more_days));
    if (answerBy > payBy) answerBy = payBy;
    await client.query('UPDATE capital_goal_monthly_calls SET round2_add_more_sent_at = NOW() WHERE id = $1', [call.id]);
    if (!confirmers.length || todayISO() > payBy) return;
    for (const c of confirmers) {
        const rate = parseFloat(c.rate_to_goal) || 1;
        const upTo = floor2(remaining / rate);
        if (upTo < 0.01) continue;
        const ins = await client.query(`
            INSERT INTO capital_goal_reserve_requests (monthly_call_id, user_id, kind, source_pledge_id, currency_id, reserved_amount, asked_amount, rate_to_goal, answer_by)
            VALUES ($1, $2, 'ADD_MORE', $3, $4, 0, $5, $6, $7)
            ON CONFLICT (monthly_call_id, user_id, kind) DO NOTHING RETURNING id`,
        [call.id, c.user_id, c.source_pledge_id, c.currency_id, upTo, rate, answerBy]);
        if (!ins.rows.length) continue;
        const cur = await currencyCode(client, c.currency_id);
        notify({
            userId: c.user_id, type: 'CAPITAL_GOAL_RESERVE_ADD_MORE',
            title: `${call.period} is still ${cur} ${upTo.toLocaleString('en-US')} short — can you add more?`,
            body: `Thank you for confirming your reserve. Some members could not give theirs, so ${call.period} is still short. ` +
                `If you can, add any amount up to ${cur} ${upTo.toLocaleString('en-US')} by ${answerBy}. This is optional — nothing more is owed unless you confirm.`,
            link: `/capital-goals/reserve/${ins.rows[0].id}`, module: 'FINANCE', recordType: 'capital_goal_reserve_requests', recordId: ins.rows[0].id,
        });
    }
};

// Questions past their last day end as "no answer" (a reserve is then
// dropped). `all` ends every waiting one of the month (round 2 closing).
const expireReserveRequests = async (client, { monthlyCallId = null, all = false } = {}) => {
    if (!(await reserveRequestsReady(client))) return 0;
    const rows = (await client.query(`
        UPDATE capital_goal_reserve_requests SET status = 'NO_ANSWER', answered_at = NOW()
        WHERE  status = 'WAITING' AND ($1::int IS NULL OR monthly_call_id = $1) AND ($2::boolean OR answer_by < $3::date)
        RETURNING *`, [monthlyCallId, all, todayISO()])).rows;
    const calls = new Set();
    for (const q of rows) {
        calls.add(q.monthly_call_id);
        if (q.kind === 'RESERVE' && q.source_pledge_id) {
            await client.query(`UPDATE capital_goal_pledges SET reserve_status = 'DROPPED' WHERE id = $1 AND reserve_status = 'HELD'`, [q.source_pledge_id]);
            notify({
                userId: q.user_id, type: 'CAPITAL_GOAL_RESERVE_DROPPED',
                title: 'Your round-2 reserve was dropped (no answer)',
                body: `No answer came by ${normalizeDateInput(q.answer_by)}, so the reserve asked of you is dropped. Nothing is owed on it.`,
                link: '/capital-goals?tab=mine', module: 'FINANCE', recordType: 'capital_goal_reserve_requests', recordId: q.id,
            });
        }
    }
    if (!all) for (const id of calls) await afterRound2Answer(client, id);
    return rows.length;
};

// ---- reading -------------------------------------------------
const REQUEST_SELECT = `
    SELECT q.*, mc.period, mc.status AS call_status, mc.iteration2_deadline::text AS pay_by, mc.round2_confirm_by::text AS confirm_by,
           mc.round2_need_goal, mc.capital_goal_id, g.title AS goal_title, g.round2_fines_enabled, g.fines_enabled,
           gc.code AS goal_currency_code, c.code AS currency_code, q.answer_by::text AS answer_by_text,
           u.first_name || ' ' || u.last_name AS member_name,
           rp.amount_settled AS round2_paid, rp.pledged_amount AS round2_owed, rp.status AS round2_status, rr.reference_code AS round2_reference
    FROM   capital_goal_reserve_requests q
    JOIN   capital_goal_monthly_calls mc ON mc.id = q.monthly_call_id
    JOIN   capital_goals g ON g.id = mc.capital_goal_id
    JOIN   currencies gc ON gc.id = g.currency_id
    JOIN   currencies c ON c.id = q.currency_id
    JOIN   users u ON u.id = q.user_id
    LEFT JOIN capital_goal_pledges rp ON rp.id = q.round2_pledge_id
    LEFT JOIN references_registry rr ON rr.id = rp.reference_id`;

const shapeRequest = async (client, q, withCap) => {
    const out = {
        id: q.id, kind: q.kind, status: q.status, period: q.period, goal_id: q.capital_goal_id, goal_title: q.goal_title,
        monthly_call_id: q.monthly_call_id,
        member_name: q.member_name, user_id: q.user_id, currency_code: q.currency_code, goal_currency_code: q.goal_currency_code,
        reserved_amount: parseFloat(q.reserved_amount), asked_amount: parseFloat(q.asked_amount),
        confirmed_amount: q.confirmed_amount === null ? null : parseFloat(q.confirmed_amount),
        answer_by: q.answer_by_text, answered_at: q.answered_at, note: q.note, created_at: q.created_at,
        confirm_by: q.confirm_by, pay_by: q.pay_by, call_status: q.call_status, round2_fines_enabled: goalFines(await getFineSettings(client), q).round2, // v1.98.1 — really in force
        round2_pledge_id: q.round2_pledge_id, round2_reference: q.round2_reference,
        round2_owed: q.round2_owed === null ? null : parseFloat(q.round2_owed), round2_paid: q.round2_paid === null ? null : parseFloat(q.round2_paid),
        round2_status: q.round2_status,
    };
    if (withCap) {
        const call = (await client.query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1', [q.monthly_call_id])).rows[0];
        const rate = parseFloat(q.rate_to_goal) || 1;
        out.need_goal = parseFloat(call.round2_need_goal || 0);
        out.remaining_goal = await round2Remaining(client, call);
        out.max_amount = floor2((await round2Remaining(client, call, q.id)) / rate);
        out.can_answer = q.status === 'WAITING' && call.status === 'ITERATION_2' && todayISO() <= q.answer_by_text;
        const fs = await getFineSettings(client);
        out.fine_rule = { grace_days: fs.grace_days, within: fs.fine_percentage_within_grace, after: fs.fine_percentage_after_grace };
    }
    return out;
};

const getMyReserveRequests = async (client, userId) => {
    if (!(await reserveRequestsReady(client))) return [];
    const r = await client.query(`${REQUEST_SELECT} WHERE q.user_id = $1 ORDER BY (q.status = 'WAITING') DESC, q.id DESC LIMIT 100`, [userId]);
    const out = [];
    for (const q of r.rows) out.push(await shapeRequest(client, q, q.status === 'WAITING'));
    return out;
};

const getReserveRequest = async (client, requestId) => {
    if (!(await reserveRequestsReady(client))) throw createError.badRequest('Run the database updater (v1.97.0) first.');
    const r = await client.query(`${REQUEST_SELECT} WHERE q.id = $1`, [requestId]);
    if (!r.rows.length) throw createError.notFound('This round-2 question was not found.');
    return shapeRequest(client, r.rows[0], true);
};

// Everyone's questions and answers for one month (goal information is
// visible to every member — Ian, 23 Dec 2026).
const getCallReserveRequests = async (client, monthlyCallId) => {
    if (!(await reserveRequestsReady(client))) return { requests: [], summary: null };
    const call = (await client.query('SELECT * FROM capital_goal_monthly_calls WHERE id = $1', [monthlyCallId])).rows[0];
    if (!call) throw createError.notFound('Monthly capital call not found');
    const r = await client.query(`${REQUEST_SELECT} WHERE q.monthly_call_id = $1 ORDER BY q.kind DESC, q.id`, [monthlyCallId]);
    const requests = [];
    for (const q of r.rows) requests.push(await shapeRequest(client, q, false));
    const sumGoal = (pred, field) => round2(r.rows.filter(pred).reduce((s, q) => s + parseFloat(q[field] || 0) * parseFloat(q.rate_to_goal || 1), 0));
    return {
        requests,
        summary: call.round2_confirm_by ? {
            need_goal: round2(parseFloat(call.round2_need_goal || 0)),
            remaining_goal: round2(await round2Remaining(client, call)),
            asked_goal: sumGoal(q => q.kind === 'RESERVE', 'asked_amount'),
            confirmed_goal: sumGoal(q => LOCKED.includes(q.status), 'confirmed_amount'),
            dropped_goal: sumGoal(q => q.kind === 'RESERVE' && ['DECLINED', 'NO_ANSWER'].includes(q.status), 'asked_amount'),
            waiting: r.rows.filter(q => q.status === 'WAITING').length,
            confirm_by: normalizeDateInput(call.round2_confirm_by), pay_by: normalizeDateInput(call.iteration2_deadline),
            add_more_sent: !!call.round2_add_more_sent_at,
        } : null,
    };
};

// Round-2 fines on one goal (Treasurer, Assistant Treasurer, Admin).
const setRound2Fines = async (client, { goalId, enabled, reason, userId }) => {
    const g = (await client.query('SELECT id, title, round2_fines_enabled FROM capital_goals WHERE id = $1 FOR UPDATE', [goalId])).rows[0];
    if (!g) throw createError.notFound('Capital goal not found');
    if (!reason || String(reason).trim().length < 3) throw createError.badRequest('Give a reason.');
    await client.query('UPDATE capital_goals SET round2_fines_enabled = $2 WHERE id = $1', [goalId, !!enabled]);
    await logAction(userId, ACTIONS.SYSTEM_CONFIG_CHANGED, MODULES.FINANCE, {
        recordType: 'capital_goals', recordId: goalId,
        oldValues: { round2_fines_enabled: g.round2_fines_enabled }, newValues: { round2_fines_enabled: !!enabled },
        description: `Round-2 fines on "${g.title}" turned ${enabled ? 'on' : 'off'}: ${String(reason).trim()}`,
        client,
    });
    return { round2_fines_enabled: !!enabled };
};

// Called once a monthly call's iteration-2 deadline has passed —
// simply closes the round out. No further iterations.
const processIteration2Deadline = async (client, monthlyCallId) => {
    // v1.97.0 — any question still waiting ends as "no answer" first
    if (await reserveRequestsReady(client)) await expireReserveRequests(client, { monthlyCallId, all: true });
    await client.query("UPDATE capital_goal_monthly_calls SET status = 'CLOSED' WHERE id = $1", [monthlyCallId]);
};

// ============================================================
// CATCH-UP SWEEP (v1.48.0) — runs the exact same deadline-processing
// logic as jobs/scheduler.js's daily cron, but scoped to one goal and
// run synchronously, right after that goal's monthly schedule is
// (re)generated. Needed for activateCallSchedule below: a goal whose
// schedule is generated retroactively (e.g. a legacy goal turned into
// a call-based one, or a goal whose calls were somehow never created)
// would otherwise sit with every past month still showing
// ITERATION_1 — technically "open" but with a deadline that's already
// passed — until the next 00:30 cron tick. Running the sweep
// immediately means whichever period is genuinely current opens (or
// is correctly mid-iteration-2) right away, with no wait and no
// unfair backdated fines (a fine is only ever assigned at the moment
// a payment is actually approved late, never as a blanket penalty for
// an unmet/closed period with zero pledges).
// ============================================================
const catchUpMonthlyCalls = async (client, capitalGoalId) => {
    const today = new Date().toISOString().slice(0, 10);
    let iteration1Processed = 0;
    let iteration2Processed = 0;

    // A handful of rounds is enough — each round can only close out
    // calls whose deadline has already passed, and a single goal has
    // at most a few dozen monthly rows, so this converges immediately
    // rather than needing to match the daily cron's per-day cadence.
    for (let round = 0; round < 24; round++) {
        const dueIteration1 = await client.query(`
            SELECT id FROM capital_goal_monthly_calls
            WHERE  capital_goal_id = $1 AND status = 'ITERATION_1' AND iteration1_deadline < $2
        `, [capitalGoalId, today]);
        for (const row of dueIteration1.rows) {
            const callResult = await client.query(
                'SELECT * FROM capital_goal_monthly_calls WHERE id = $1 FOR UPDATE', [row.id]
            );
            if (callResult.rows.length === 0) continue;
            await processIteration1Deadline(client, callResult.rows[0]);
            iteration1Processed++;
        }

        // v1.97.0 — round-2 questions past their last day: no answer
        const openR2 = await client.query(`SELECT id FROM capital_goal_monthly_calls WHERE capital_goal_id = $1 AND status = 'ITERATION_2'`, [capitalGoalId]);
        for (const row of openR2.rows) await expireReserveRequests(client, { monthlyCallId: row.id });

        const dueIteration2 = await client.query(`
            SELECT id FROM capital_goal_monthly_calls
            WHERE  capital_goal_id = $1 AND status = 'ITERATION_2' AND iteration2_deadline < $2
        `, [capitalGoalId, today]);
        for (const row of dueIteration2.rows) {
            await processIteration2Deadline(client, row.id);
            iteration2Processed++;
        }

        if (dueIteration1.rows.length === 0 && dueIteration2.rows.length === 0) break;
    }

    return { iteration1Processed, iteration2Processed };
};

// ============================================================
// PERSONAL STATS + LEADERBOARD (against a specific goal, normally
// the current year's PRIMARY goal) — every figure is in the goal's
// own currency (converted_amount_goal_currency), frozen at the date
// each tranche was actually approved.
// ============================================================
const computeGoalContributionStats = async (client, capitalGoalId) => {
    const result = await client.query(`
        SELECT p.user_id,
               SUM(pp.converted_amount_goal_currency) AS total,
               MAX(pp.converted_amount_goal_currency) AS biggest,
               MIN(pp.converted_amount_goal_currency) AS smallest,
               COUNT(*) AS num_payments
        FROM   capital_goal_pledge_payments pp
        JOIN   capital_goal_pledges p        ON p.id = pp.pledge_id
        JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
        WHERE  mc.capital_goal_id = $1
        GROUP  BY p.user_id
    `, [capitalGoalId]);

    const goalResult = await client.query('SELECT * FROM capital_goals WHERE id = $1', [capitalGoalId]);
    const goal = goalResult.rows[0];
    const target = parseFloat(goal?.target_amount || 0);

    const byUser = {};
    let top = null;
    for (const row of result.rows) {
        const total = parseFloat(row.total);
        byUser[row.user_id] = {
            userId:        row.user_id,
            total,
            percentage:    target > 0 ? Math.round((total / target) * 1000) / 10 : 0,
            biggest:       parseFloat(row.biggest),
            smallest:      parseFloat(row.smallest),
            numPayments:   parseInt(row.num_payments),
        };
    }

    // v1.51.0 — fold in historical (pre-effective-date) contributions
    // per shareholder, so a member's stats reflect what they put in
    // before the goal formally started calling, same as the live
    // pledge-payment total above ("in consideration of the
    // contribution party / shareholder, are counted towards the
    // months in the past").
    if (goal) {
        const historicalByUser = await getHistoricalContributionsByUser(client, goal);
        for (const [userIdStr, historicalTotal] of Object.entries(historicalByUser)) {
            const userId = parseInt(userIdStr, 10);
            const existing = byUser[userId];
            const combinedTotal = (existing?.total || 0) + historicalTotal;
            byUser[userId] = {
                userId,
                total:          combinedTotal,
                percentage:     target > 0 ? Math.round((combinedTotal / target) * 1000) / 10 : 0,
                biggest:        existing?.biggest ?? historicalTotal,
                smallest:       existing?.smallest ?? historicalTotal,
                numPayments:    existing?.numPayments || 0,
                historicalTotal,
            };
        }
    }

    // v1.90.0 — money of this goal paid WITHOUT a pledge (and money that
    // went through a pledge the system made up before v1.90.0), per member.
    const own = await goalContributions(client, goal || { id: capitalGoalId, currency_id: null });
    if (own && goal) {
        const effective = goal.effective_from ? effectivePeriodOf(goal) : null;
        const extra = {};
        const sysByUser = {};
        for (const c of own) {
            if (effective && c.period < effective) continue; // historical months are counted above
            if (c.unpledgedConverted) extra[c.user_id] = (extra[c.user_id] || 0) + c.unpledgedConverted;
            if (c.systemPledgedConverted) sysByUser[c.user_id] = (sysByUser[c.user_id] || 0) + c.systemPledgedConverted;
        }
        for (const uid of new Set([...Object.keys(extra), ...Object.keys(sysByUser)])) {
            const userId = parseInt(uid, 10);
            const e = byUser[userId] || { userId, total: 0, biggest: 0, smallest: 0, numPayments: 0 };
            const add = extra[uid] || 0;
            e.total += add;
            e.percentage = target > 0 ? Math.round((e.total / target) * 1000) / 10 : 0;
            e.withoutPledge = (extra[uid] || 0) + (sysByUser[uid] || 0);
            e.withPledge = Math.max(0, e.total - e.withoutPledge - (e.historicalTotal || 0));
            byUser[userId] = e;
        }
    }

    for (const row of Object.values(byUser)) {
        if (!top || row.total > top.total) {
            top = { userId: row.userId, total: row.total };
        }
    }

    let topContributorName = null;
    if (top) {
        const nameResult = await client.query(
            'SELECT first_name, last_name FROM users WHERE id = $1', [top.userId]
        );
        if (nameResult.rows.length > 0) {
            topContributorName = `${nameResult.rows[0].first_name} ${nameResult.rows[0].last_name}`;
        }
    }

    return { byUser, topContributor: top ? { ...top, name: topContributorName } : null };
};

module.exports = {
    generateMonthlyCallsForGoal,
    getActiveShareholderCount,
    getPeriodSettled,
    getPeriodShortfall,
    getCarryForwardBacklog,
    computeIteration1Baseline,
    getIteration2EligibleUserIds,
    computeIteration2Context,
    submitPledge,
    editPledge,
    rejectPledge,
    shouldCapToBaseline,
    settleApprovedContributionIntoPledge,
    approvePledgePayment,
    attributeDirectContributionToPrimaryGoal,
    processIteration1Deadline,
    processIteration2Deadline,
    catchUpMonthlyCalls,
    computeGoalContributionStats,
    getFineSettings,
    goalFines, // v1.98.1
    getCapitalGoalSettings,
    isCapitalGoalTrackingEnabled,
    effectivePeriodOf,
    isHistoricalPeriod,
    getPeriodCollected,
    getHistoricalPeriodCollected,
    getHistoricalContributionsByUser,
    goalColumnReady, goalContributions, unpledgedForPeriod, // v1.90.0
    splitOffer, releaseReserves, callReserves, reservesReady, checkChosenPledge, settleContributionIntoChosenPledge, // v1.93.0
    reserveRequestsReady, askReserves, answerReserveRequest, afterRound2Answer, expireReserveRequests, // v1.97.0
    getMyReserveRequests, getReserveRequest, getCallReserveRequests, setRound2Fines, round2Remaining,  // v1.97.0
    allocateAcrossPeriodsOldestFirst,
    DEFAULT_FINE_SETTINGS,
    DEFAULT_CAPITAL_GOAL_SETTINGS,
};
