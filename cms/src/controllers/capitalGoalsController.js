// ============================================================
// CAPITAL GOALS CONTROLLER (v1.29.0, Section 4.33)
//
// A Treasurer/Director sets a target amount of shareholder capital to
// raise over a date range (e.g. EUR 100,000 from Jan 2026 to Dec
// 2026). A goal never posts a transaction and never touches any
// account balance — it's purely a target measured against actual
// capital contributions (shareholder_contributions, status APPROVED),
// which is deliberately NOT the same thing as an account's
// current_balance: a goal tracks gross capital raised, not a balance
// that also nets in withdrawals/expenses/loans/whatever else moves
// through that account for reasons that have nothing to do with
// fundraising progress.
//
// Nothing about the month-by-month breakdown is stored anywhere —
// computeGoalProgress() derives it fresh every time from target_amount,
// start_date, end_date and a live SUM of contributions, so editing a
// goal's numbers or dates automatically recalculates everything
// downstream with no backfill ever required.
// ============================================================

const { query, withTransaction } = require('../config/database');
const { asyncHandler, createError } = require('../utils/errors');
const { sendSuccess, sendCreated, sendPaginated, getPagination } = require('../utils/response');
const { logAction, ACTIONS, MODULES } = require('../services/auditService');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('../services/referenceService');
const { notify } = require('../services/notificationService');
const changes = require('../services/capitalGoalChangesService'); // v1.98.0 — proposed, corrected, cancelled; a Director approves
const {
    generateMonthlyCallsForGoal, catchUpMonthlyCalls, getFineSettings,
    isHistoricalPeriod, getHistoricalPeriodCollected,
    goalContributions, // v1.90.0
    isCapitalGoalTrackingEnabled, getCapitalGoalSettings,
} = require('../services/capitalGoalCallService');

// ============================================================
// EFFECTIVE-DATE VALIDATION (v1.51.0) — shared by createGoal and
// activateCallSchedule. Must be the 1st of a month (matches the
// database's own CHECK constraint — validated here too so a bad value
// fails with a clear message instead of a raw constraint error) and,
// when supplied, fall within [start_date, end_date] — an effective
// date outside the goal's own range wouldn't correspond to any
// generated monthly call at all.
// ============================================================
const validateEffectiveFrom = (effectiveFrom, startDate, endDate) => {
    if (!effectiveFrom) return null;
    const d = new Date(effectiveFrom);
    if (isNaN(d.getTime())) {
        throw createError.badRequest('effective_from is not a valid date');
    }
    if (d.getUTCDate() !== 1) {
        throw createError.badRequest('effective_from must be the 1st day of a month');
    }
    if (new Date(effectiveFrom) < new Date(startDate) || new Date(effectiveFrom) > new Date(endDate)) {
        throw createError.badRequest('effective_from must fall within the goal\'s start and end dates');
    }
    return effectiveFrom;
};

// Guard used by every write-endpoint below — capital goal tracking is
// not compulsory (per the feature request) and an Admin can pause the
// entire feature; existing data stays untouched and reads keep
// working, but nothing new can be written while paused.
const assertTrackingEnabled = async () => {
    if (!(await isCapitalGoalTrackingEnabled({ query }))) {
        throw createError.badRequest(
            'Capital Goal Tracking is currently turned off for this company. An Admin can re-enable it in Settings.'
        );
    }
};

// ============================================================
// INTERNAL HELPER — compute the expected-vs-actual breakdown for one
// goal. `withMonths` controls whether the full month-by-month series
// (needed for the detail page's chart) is included, or just the
// summary totals (all that the list view needs — cheaper when
// listing many goals at once).
// ============================================================
const computeGoalProgress = async (goal, { withMonths = true } = {}) => {
    const target = parseFloat(goal.target_amount);
    const start = new Date(goal.start_date);
    const end = new Date(goal.end_date);
    const today = new Date();
    const isCallBased = goal.goal_type !== null && goal.goal_type !== undefined;

    // v1.43.0 — a call-based goal's actual collected amount must come
    // from capital_goal_payment_applications (always in the goal's own
    // currency, already correctly converted at time of approval) —
    // NOT raw shareholder_contributions filtered by currency_id, which
    // would silently miss any call paid in a different currency than
    // the goal itself (a call-based goal's pledges are explicitly
    // allowed to be in whatever currency the shareholder chooses).
    // Each month's own target is also the ALREADY-FIXED
    // capital_goal_monthly_calls.monthly_target, not a freshly
    // recomputed target/totalMonths split (they're mathematically the
    // same value, but reading the stored one keeps this in lockstep
    // with whatever the monthly call rows actually say).
    const monthly = isCallBased
        ? await query(`
            SELECT mc.id AS monthly_call_id, mc.period AS period_label, mc.monthly_target,
                   mc.status AS call_status, mc.iteration1_deadline, mc.iteration2_deadline,
                   COALESCE(SUM(app.amount), 0) AS actual_amount
            FROM   capital_goal_monthly_calls mc
            LEFT JOIN capital_goal_payment_applications app ON app.monthly_call_id = mc.id
            WHERE  mc.capital_goal_id = $1
            GROUP  BY mc.id, mc.period, mc.monthly_target, mc.status, mc.iteration1_deadline, mc.iteration2_deadline
            ORDER  BY mc.period
        `, [goal.id])
        : await query(`
            WITH months AS (
                SELECT generate_series(
                    date_trunc('month', $2::date),
                    date_trunc('month', $3::date),
                    interval '1 month'
                )::date AS month_start
            ),
            actual AS (
                SELECT date_trunc('month', contribution_date)::date AS month_start,
                       SUM(amount) AS actual_amount
                FROM   shareholder_contributions
                WHERE  status = 'APPROVED'
                AND    currency_id = $1
                AND    contribution_date BETWEEN $2 AND $3
                GROUP  BY 1
            )
            SELECT m.month_start, COALESCE(a.actual_amount, 0) AS actual_amount
            FROM   months m
            LEFT JOIN actual a ON a.month_start = m.month_start
            ORDER  BY m.month_start
        `, [goal.currency_id, goal.start_date, goal.end_date]);

    // v1.51.0 — a historical (pre-effective-date) monthly call was
    // generated already CLOSED with nothing ever written to
    // capital_goal_payment_applications (see capitalGoalCallService's
    // own getPeriodCollected) — so its raw actual_amount above is
    // always 0. Substitute the same read-only aggregate of real
    // shareholder_contributions that getPeriodCollected itself would
    // return, so the goal's own progress view isn't misleadingly blank
    // for every month before the goal formally started calling.
    if (isCallBased && goal.effective_from) {
        for (const row of monthly.rows) {
            if (isHistoricalPeriod(row.period_label, goal)) {
                row.actual_amount = await getHistoricalPeriodCollected({ query }, row.period_label, goal.currency_id, goal.id);
            }
        }
    }
    // v1.90.0 — each contribution belongs to ONE goal. A live month also
    // counts the goal's contributions made without a pledge; a goal
    // without monthly calls counts only its own contributions (in any
    // currency, converted) instead of every contribution in its currency.
    const own = await goalContributions({ query }, goal);
    if (own) {
        if (isCallBased) {
            for (const row of monthly.rows) {
                if (goal.effective_from && isHistoricalPeriod(row.period_label, goal)) continue;
                const extra = own.filter(c => c.period === row.period_label && c.unpledgedConverted !== null)
                    .reduce((s, c) => s + c.unpledgedConverted, 0);
                row.actual_amount = parseFloat(row.actual_amount) + extra;
            }
        } else {
            for (const row of monthly.rows) {
                const ym = row.month_start.toISOString().slice(0, 7);
                row.actual_amount = own.filter(c => c.period === ym && c.converted !== null).reduce((s, c) => s + c.converted, 0);
            }
        }
    }

    const totalMonths = monthly.rows.length;
    const expectedMonthly = totalMonths > 0 ? target / totalMonths : target;

    let expectedCumulative = 0;
    let actualCumulative = 0;
    const months = monthly.rows.map((row) => {
        const thisMonthExpected = isCallBased ? parseFloat(row.monthly_target) : expectedMonthly;
        expectedCumulative += thisMonthExpected;
        actualCumulative += parseFloat(row.actual_amount);
        return {
            month: isCallBased ? row.period_label : row.month_start.toISOString().slice(0, 7), // 'YYYY-MM'
            expected_monthly: Math.round(thisMonthExpected * 100) / 100,
            actual_monthly: parseFloat(row.actual_amount),
            expected_cumulative: Math.round(expectedCumulative * 100) / 100,
            actual_cumulative: Math.round(actualCumulative * 100) / 100,
            // Only present for a call-based goal — lets the frontend
            // highlight whichever period is currently open for pledging
            // without a second round-trip to /capital-goals/my-calls.
            ...(isCallBased ? {
                monthly_call_id: row.monthly_call_id,
                call_status: row.call_status,
                iteration1_deadline: row.iteration1_deadline,
                iteration2_deadline: row.iteration2_deadline,
                // v1.51.0 — lets the frontend show this month read-only
                // (no pledge UI) with its aggregate figure, rather than
                // implying pledging is possible on a period that will
                // never receive one.
                is_historical: goal.effective_from ? isHistoricalPeriod(row.period_label, goal) : false,
            } : {}),
        };
    });

    const totalCollected = months.length > 0
        ? months[months.length - 1].actual_cumulative
        : 0;

    // "On track" is judged continuously by elapsed TIME, not whole
    // months — a goal shouldn't look "behind" on day 2 of a 12-month
    // range just because the current month's bucket isn't full yet.
    // Clamped to [start_date, end_date] so a goal not yet started
    // reads as on-track-at-zero, and a goal past its end date is
    // judged against the full target.
    const clampedToday = today < start ? start : (today > end ? end : today);
    const totalDays = Math.max(1, (end - start) / 86400000);
    const elapsedDays = Math.max(0, (clampedToday - start) / 86400000);
    const elapsedFraction = Math.min(1, elapsedDays / totalDays);
    const expectedToDate = Math.round(target * elapsedFraction * 100) / 100;

    const targetReached = totalCollected >= target;
    const periodEnded = today > end;
    // Named progress_status (not "status") deliberately — the goal
    // row already has its own lifecycle `status` column (ACTIVE/
    // COMPLETED/CANCELLED); spreading both into one object under the
    // same key would silently clobber whichever was merged in last.
    let progressStatus;
    if (targetReached) {
        progressStatus = 'TARGET_REACHED';
    } else if (totalCollected >= expectedToDate) {
        progressStatus = 'ON_TRACK';
    } else {
        progressStatus = 'BEHIND';
    }

    return {
        total_months: totalMonths,
        expected_monthly: Math.round(expectedMonthly * 100) / 100,
        total_collected: totalCollected,
        percent_of_target: target > 0 ? Math.round((totalCollected / target) * 1000) / 10 : 0,
        expected_to_date: expectedToDate,
        target_reached: targetReached,
        period_ended: periodEnded,
        progress_status: progressStatus,
        ...(withMonths ? { months } : {}),
    };
};

// ============================================================
// PROPOSE A CAPITAL GOAL (v1.98.0 — before, it was active at once)
// POST /api/capital-goals
//
// The goal is saved as PROPOSED, with no months and no pledges. One
// Director approves it (never the person who entered it) and only then
// are the months made — see services/capitalGoalChangesService.js.
// Every goal is either the year's single PRIMARY goal or a SECONDARY
// goal; one primary goal per year, cancelled and refused goals not
// counted (also enforced by the database).
// ============================================================
const requesterOf = (req) => ({ id: req.user.id, permissions: (req.user.permissions || []).filter((x) => x === 'INVESTMENT_CREATE') });

const directorsExcept = async (client, userId) => (await client.query(`
    SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
    JOIN roles r ON r.id = ur.role_id AND r.name = 'Director' WHERE u.is_active = TRUE AND u.id <> $1`, [userId])).rows.map((r) => r.id);

const KIND_WORDS = { ADOPT: 'new capital goal', EDIT: 'change to a capital goal', CANCEL: 'cancellation of a capital goal' };

// Save a request and tell the Directors (after the transaction).
const saveChange = async (client, { goal, kind, payload, before, effect, reason, userId }) => {
    const r = await client.query(`
        INSERT INTO capital_goal_changes (capital_goal_id, kind, payload, before_values, effect, reason, requested_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [goal.id, kind, JSON.stringify(payload || {}), before ? JSON.stringify(before) : null, effect ? JSON.stringify(effect) : null, reason || null, userId]);
    return { id: r.rows[0].id, directors: await directorsExcept(client, userId) };
};
const tellDirectors = (saved, { kind, title, userName, goalId }) => {
    for (const id of saved.directors) {
        notify({
            userId: id, type: 'CAPITAL_GOAL_CHANGE_REQUESTED', title: `Waiting for you: ${KIND_WORDS[kind]}`,
            body: `"${title}" — asked by ${userName}. Open it to see every detail, then approve or refuse.`,
            link: `/capital-goals/${goalId}`, module: 'FINANCE', recordType: 'capital_goals', recordId: goalId,
        });
    }
};
const nameOf = (req) => `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim() || 'a member';
const noDirector = (saved) => (saved.directors.length ? '' : ' There is no other active Director yet, so nobody can approve it — ask the Admin to give someone the Director role.');

const assertNoPending = async (client, goalId) => {
    const r = await client.query(`SELECT kind FROM capital_goal_changes WHERE capital_goal_id = $1 AND status = 'PENDING'`, [goalId]);
    if (r.rows.length) throw createError.badRequest(`A ${KIND_WORDS[r.rows[0].kind]} is already waiting for a Director on this goal. Withdraw it first, or wait for the decision.`);
};

const cleanValues = (body, base = {}) => {
    const v = { ...base };
    if (body.title !== undefined) v.title = String(body.title).trim();
    if (body.description !== undefined) v.description = String(body.description || '').trim() || null;
    if (body.target_amount !== undefined) v.target_amount = parseFloat(body.target_amount);
    if (body.currency_id !== undefined) v.currency_id = parseInt(body.currency_id, 10);
    for (const k of ['start_date', 'end_date']) if (body[k] !== undefined) v[k] = String(body[k]).slice(0, 10);
    if (body.effective_from !== undefined) v.effective_from = body.effective_from ? String(body.effective_from).slice(0, 10) : null;
    if (body.goal_type !== undefined) v.goal_type = body.goal_type;
    for (const k of ['fiscal_year', 'call_deadline_day']) if (body[k] !== undefined) v[k] = parseInt(body[k], 10);
    if (body.fines_enabled !== undefined) v.fines_enabled = body.fines_enabled === true || body.fines_enabled === 'true'; // v1.98.1
    return v;
};
const assertCurrency = async (client, id) => {
    const c = await client.query('SELECT id FROM currencies WHERE id = $1 AND is_active = TRUE', [id]);
    if (!c.rows.length) throw createError.notFound('Currency not found');
};

const createGoal = asyncHandler(async (req, res) => {
    const { investment_id, new_investment } = req.body; // v1.78.0 — a secondary goal can be tied to an investment
    await assertTrackingEnabled();
    const v = cleanValues(req.body, { description: null, effective_from: null, fines_enabled: true });
    if ((investment_id || new_investment) && v.goal_type !== 'SECONDARY') {
        throw createError.badRequest('Only a secondary goal can be tied to an investment.');
    }
    changes.checkDates(v);

    const out = await withTransaction(async (client) => {
        await assertCurrency(client, v.currency_id);
        await changes.assertPrimaryFree(client, { goalType: v.goal_type, year: v.fiscal_year });
        const { referenceId, referenceCode } = await generateReference(client, MODULE_CODES.CAPITAL_GOAL, 'GOAL', 'CAPITAL_GOAL', req.user.id);
        const r = await client.query(`
            INSERT INTO capital_goals (reference_id, title, description, target_amount, currency_id, start_date, end_date, status, created_by,
                                       goal_type, fiscal_year, call_deadline_day, effective_from, fines_enabled)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'PROPOSED', $8, $9, $10, $11, $12, $13) RETURNING id`,
        [referenceId, v.title, v.description, v.target_amount, v.currency_id, v.start_date, v.end_date, req.user.id,
            v.goal_type, v.fiscal_year, v.call_deadline_day, v.effective_from, v.fines_enabled]);
        const goalId = r.rows[0].id;
        await linkReferenceToRecord(client, referenceId, goalId);
        const goal = await changes.lockGoal(client, goalId);
        const payload = { investment_id: investment_id || null, new_investment: new_investment || null, requester: requesterOf(req) };
        const effect = await changes.rehearse(client, () => changes.applyAdopt(client, goal, payload, { requester: payload.requester, approverId: req.user.id, rehearsal: true }));
        const saved = await saveChange(client, { goal, kind: 'ADOPT', payload, effect, userId: req.user.id });
        await logAction(req.user.id, ACTIONS.CAPITAL_GOAL_CREATED, MODULES.FINANCE, {
            ipAddress: req.ip, recordType: 'capital_goals', recordId: goalId, newValues: { referenceCode, ...v },
            description: `Capital goal proposed: ${referenceCode} — ${v.title} (${v.target_amount}, ${v.goal_type} for ${v.fiscal_year}, ${effect.total_months} month(s) of ${effect.monthly_target}) — waiting for a Director`,
            client,
        });
        return { goalId, referenceCode, effect, saved };
    });
    tellDirectors(out.saved, { kind: 'ADOPT', title: v.title, userName: nameOf(req), goalId: out.goalId });
    sendCreated(res, { goal_id: out.goalId, reference: out.referenceCode, status: 'PROPOSED', change_id: out.saved.id, total_months: out.effect.total_months, monthly_target: out.effect.monthly_target },
        `Capital goal proposed (${out.referenceCode}). A Director must approve it before anyone can pledge.${noDirector(out.saved)}`);
});

// ============================================================
// CORRECT A CAPITAL GOAL (v1.98.0)
// PATCH /api/capital-goals/:id
//   PROPOSED / REJECTED — corrected directly, and proposed (again)
//   ACTIVE              — asks for the change; a Director approves it
// ============================================================
const updateGoal = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim();
    await assertTrackingEnabled();

    const out = await withTransaction(async (client) => {
        const goal = await changes.lockGoal(client, id);
        const before = changes.valuesOf(goal);
        const v = cleanValues(req.body, before);
        if (v.currency_id !== before.currency_id) await assertCurrency(client, v.currency_id);

        if (['PROPOSED', 'REJECTED'].includes(goal.status)) {
            changes.checkDates(v);
            await changes.assertPrimaryFree(client, { goalType: v.goal_type, year: v.fiscal_year, exceptId: id });
            const last = (await client.query(`SELECT payload FROM capital_goal_changes WHERE capital_goal_id = $1 AND kind = 'ADOPT' ORDER BY id DESC LIMIT 1`, [id])).rows[0];
            const payload = { ...((last && last.payload) || {}), requester: requesterOf(req) };
            if (v.goal_type !== 'SECONDARY') { payload.investment_id = null; payload.new_investment = null; }
            await client.query(`UPDATE capital_goal_changes SET status = 'WITHDRAWN', decided_by = $2, decided_at = NOW(), decision_note = 'Corrected and proposed again' WHERE capital_goal_id = $1 AND status = 'PENDING'`, [id, req.user.id]);
            await client.query(`
                UPDATE capital_goals SET title = $2, description = $3, target_amount = $4, currency_id = $5, start_date = $6, end_date = $7,
                       goal_type = $8, fiscal_year = $9, call_deadline_day = $10, effective_from = $11, fines_enabled = $12, status = 'PROPOSED', updated_at = NOW() WHERE id = $1`,
            [id, v.title, v.description, v.target_amount, v.currency_id, v.start_date, v.end_date, v.goal_type, v.fiscal_year, v.call_deadline_day, v.effective_from, v.fines_enabled]);
            const fresh = await changes.lockGoal(client, id);
            const effect = await changes.rehearse(client, () => changes.applyAdopt(client, fresh, payload, { requester: payload.requester, approverId: req.user.id, rehearsal: true }));
            const saved = await saveChange(client, { goal: fresh, kind: 'ADOPT', payload, before, effect, reason, userId: req.user.id });
            await changes.audit(client, req.user.id, ACTIONS.CAPITAL_GOAL_UPDATED, goal, `Proposed capital goal corrected: ${goal.reference_code} — ${v.title}`, { ipAddress: req.ip, oldValues: before, newValues: v });
            return { saved, kind: 'ADOPT', title: v.title, message: 'Corrected and proposed again. A Director must approve it.' };
        }
        if (goal.status !== 'ACTIVE') throw createError.badRequest(`Only a proposed or active goal can be changed. This one is ${goal.status.toLowerCase()}.`);
        if (reason.length < 5) throw createError.badRequest('Give the reason for the change (at least 5 characters).');
        await assertNoPending(client, id);
        const payload = {};
        for (const k of changes.EDITABLE) if (String(before[k] ?? '') !== String(v[k] ?? '')) payload[k] = v[k];
        const effect = await changes.rehearse(client, () => changes.applyEdit(client, goal, payload));
        const saved = await saveChange(client, { goal, kind: 'EDIT', payload, before, effect, reason, userId: req.user.id });
        await changes.audit(client, req.user.id, ACTIONS.CAPITAL_GOAL_UPDATED, goal, `Change asked for on capital goal ${goal.reference_code}: ${effect.changes.map((c) => c.label).join(', ')} — ${reason}`, { ipAddress: req.ip, oldValues: before, newValues: payload });
        return { saved, kind: 'EDIT', title: goal.title, effect, message: 'Change sent to the Directors. The goal runs on unchanged until one of them approves it.' };
    });
    tellDirectors(out.saved, { kind: out.kind, title: out.title, userName: nameOf(req), goalId: id });
    sendSuccess(res, { change_id: out.saved.id, effect: out.effect || null }, out.message + noDirector(out.saved));
});

// ============================================================
// TRY A CHANGE OUT (v1.98.0) — what would it do? Nothing is saved.
// POST /api/capital-goals/:id/preview-change   { kind: EDIT|CANCEL, … }
// ============================================================
const previewChange = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const effect = await withTransaction(async (client) => {
        const goal = await changes.lockGoal(client, id);
        if (goal.status !== 'ACTIVE') return null;
        if (req.body.kind === 'CANCEL') {
            return changes.rehearse(client, () => changes.applyCancel(client, goal, { reason: 'preview', mistake: false, userId: req.user.id }));
        }
        const before = changes.valuesOf(goal);
        const v = cleanValues(req.body, before);
        const payload = {};
        for (const k of changes.EDITABLE) if (String(before[k] ?? '') !== String(v[k] ?? '')) payload[k] = v[k];
        return changes.rehearse(client, () => changes.applyEdit(client, goal, payload));
    });
    sendSuccess(res, effect);
});

// ============================================================
// CANCEL A CAPITAL GOAL (v1.98.0 — asked for; a Director approves)
// POST /api/capital-goals/:id/cancel   { reason, mistake }
// A goal that is only proposed is withdrawn at once.
// ============================================================
const cancelGoal = asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim();
    const mistake = req.body.mistake === true || req.body.mistake === 'true';
    if (reason.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    await assertTrackingEnabled();

    const out = await withTransaction(async (client) => {
        const goal = await changes.lockGoal(client, id);
        if (['PROPOSED', 'REJECTED'].includes(goal.status)) {
            await client.query(`UPDATE capital_goal_changes SET status = 'WITHDRAWN', decided_by = $2, decided_at = NOW(), decision_note = $3 WHERE capital_goal_id = $1 AND status = 'PENDING'`, [id, req.user.id, reason]);
            await client.query(`UPDATE capital_goals SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = NOW(), cancel_reason = $3, entered_by_mistake = $4, cancelled_with_money = FALSE, updated_at = NOW() WHERE id = $1`, [id, req.user.id, reason, mistake]);
            await changes.audit(client, req.user.id, ACTIONS.CAPITAL_GOAL_CANCELLED, goal, `Proposed capital goal withdrawn: ${goal.reference_code} — ${goal.title}${mistake ? ' (entered by mistake)' : ''} — ${reason}`, { ipAddress: req.ip });
            return { message: 'Proposal withdrawn. The record is kept.' };
        }
        if (goal.status !== 'ACTIVE') throw createError.badRequest('Only an active goal can be cancelled.');
        await assertNoPending(client, id);
        const effect = await changes.rehearse(client, () => changes.applyCancel(client, goal, { reason, mistake, userId: req.user.id }));
        const saved = await saveChange(client, { goal, kind: 'CANCEL', payload: { mistake }, before: changes.valuesOf(goal), effect, reason, userId: req.user.id });
        await changes.audit(client, req.user.id, ACTIONS.CAPITAL_GOAL_CANCELLED, goal, `Cancellation asked for: ${goal.reference_code} — ${goal.title}${mistake ? ' (entered by mistake)' : ''} — ${reason}`, { ipAddress: req.ip });
        return { saved, title: goal.title, effect, message: 'Cancellation sent to the Directors. The goal runs on until one of them approves it.' };
    });
    if (out.saved) tellDirectors(out.saved, { kind: 'CANCEL', title: out.title, userName: nameOf(req), goalId: id });
    sendSuccess(res, { change_id: out.saved ? out.saved.id : null, effect: out.effect || null }, out.message + (out.saved ? noDirector(out.saved) : ''));
});

// ============================================================
// THE REQUESTS (v1.98.0)
// GET  /api/capital-goals/changes?status=PENDING
// GET  /api/capital-goals/:id/changes
// POST /api/capital-goals/changes/:id/approve | reject | withdraw
// ============================================================
const CHANGE_SELECT = `
    SELECT c.id, c.capital_goal_id, c.kind, c.payload - 'requester' AS payload, c.before_values, c.effect, c.reason, c.status, c.requested_by, c.requested_at,
           c.decided_at, c.decision_note, g.title, g.goal_type, g.fiscal_year, g.target_amount, rr.reference_code, cur.code AS currency_code,
           g.description, g.start_date::text AS start_date, g.end_date::text AS end_date, g.call_deadline_day, g.effective_from::text AS effective_from, g.fines_enabled,
           q.first_name || ' ' || q.last_name AS requested_by_name, d.first_name || ' ' || d.last_name AS decided_by_name
    FROM   capital_goal_changes c
    JOIN   capital_goals g ON g.id = c.capital_goal_id
    JOIN   references_registry rr ON rr.id = g.reference_id
    JOIN   currencies cur ON cur.id = g.currency_id
    JOIN   users q ON q.id = c.requested_by
    LEFT JOIN users d ON d.id = c.decided_by`;
const isDirector = (req) => (req.user.roles || []).includes('Director');

const listChanges = asyncHandler(async (req, res) => {
    const goalId = req.params.id ? parseInt(req.params.id, 10) : null;
    const status = String(req.query.status || '').toUpperCase() || null;
    const r = await query(`${CHANGE_SELECT} WHERE ($1::int IS NULL OR c.capital_goal_id = $1) AND ($2::text IS NULL OR c.status = $2)
                           ORDER BY (c.status = 'PENDING') DESC, c.id DESC LIMIT 200`, [goalId, status]);
    sendSuccess(res, r.rows.map((c) => ({
        ...c, can_decide: c.status === 'PENDING' && isDirector(req) && c.requested_by !== req.user.id,
        can_withdraw: c.status === 'PENDING' && c.requested_by === req.user.id,
    })));
});

const loadPending = async (client, id) => {
    const c = (await client.query('SELECT * FROM capital_goal_changes WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!c) throw createError.notFound('This request was not found');
    if (c.status !== 'PENDING') throw createError.badRequest('This request has already been decided.');
    return c;
};
const assertMayDecide = async (req, change) => {
    if (!isDirector(req)) throw createError.forbidden('A Director decides this.');
    if (change.requested_by === req.user.id) throw createError.forbidden('You asked for this yourself, so another Director must decide it.');
    await require('../services/personalAccessService').assertMayApprove(req.user.id, 'APPROVE_CAPITAL_GOALS', { label: 'capital goal' });
};

const approveChange = asyncHandler(async (req, res) => {
    const out = await withTransaction(async (client) => {
        const change = await loadPending(client, parseInt(req.params.id, 10));
        await assertMayDecide(req, change);
        const goal = await changes.lockGoal(client, change.capital_goal_id);
        const p = change.payload || {};
        let effect;
        if (change.kind === 'ADOPT') {
            if (goal.status !== 'PROPOSED') throw createError.badRequest('This goal is no longer waiting to be adopted.');
            effect = await changes.applyAdopt(client, goal, p, { requester: p.requester || { id: change.requested_by, permissions: [] }, approverId: req.user.id });
        } else {
            if (goal.status !== 'ACTIVE') throw createError.badRequest('This goal is no longer active.');
            effect = change.kind === 'EDIT'
                ? await changes.applyEdit(client, goal, p)
                : await changes.applyCancel(client, goal, { reason: change.reason, mistake: p.mistake, userId: req.user.id });
        }
        await client.query(`UPDATE capital_goal_changes SET status = 'APPROVED', decided_by = $2, decided_at = NOW(), decision_note = $3, effect = $4 WHERE id = $1`,
            [change.id, req.user.id, String(req.body.note || '').trim() || null, JSON.stringify(effect)]);
        await changes.audit(client, req.user.id, change.kind === 'CANCEL' ? ACTIONS.CAPITAL_GOAL_CANCELLED : ACTIONS.CAPITAL_GOAL_UPDATED, goal,
            `Approved by a Director: ${KIND_WORDS[change.kind]} ${goal.reference_code} — ${goal.title}${change.reason ? ` — ${change.reason}` : ''}`, { ipAddress: req.ip, newValues: effect });
        const members = change.kind === 'EDIT' && !effect.months.length && !(effect.changes || []).some((c) => c.field === 'fines_enabled') ? [] : (await client.query(`
            SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
            JOIN roles r ON r.id = ur.role_id AND r.name = 'Shareholder' WHERE u.is_active = TRUE`)).rows.map((x) => x.id);
        return { change, goal, effect, members };
    });
    const { change, goal, effect } = out;
    const words = {
        ADOPT: ['A new capital goal is open', `"${goal.title}" was approved: ${effect.total_months} month(s). You can pledge now.`],
        EDIT: ['A capital goal changed', `"${goal.title}": ${(effect.changes || []).map((c) => c.label.toLowerCase()).join(', ')}. Closed months keep their figures.`],
        CANCEL: ['A capital goal was cancelled', `"${goal.title}" was cancelled. Unpaid pledges on it are no longer owed.${effect.has_money ? ' What was paid stays recorded.' : ''}`],
    }[change.kind];
    const to = new Set([...out.members, change.requested_by]);
    to.delete(req.user.id);
    for (const userId of to) {
        notify({ userId, type: 'CAPITAL_GOAL_CHANGED', title: words[0], body: words[1], link: `/capital-goals/${goal.id}`, module: 'FINANCE', recordType: 'capital_goals', recordId: goal.id });
    }
    sendSuccess(res, { effect }, { ADOPT: 'Goal approved. Members can pledge now.', EDIT: 'Change approved and applied.', CANCEL: 'Cancellation approved. The record is kept.' }[change.kind]);
});

const rejectChange = asyncHandler(async (req, res) => {
    const note = String(req.body.note || '').trim();
    if (note.length < 5) throw createError.badRequest('Say why (at least 5 characters), so it can be corrected.');
    const out = await withTransaction(async (client) => {
        const change = await loadPending(client, parseInt(req.params.id, 10));
        await assertMayDecide(req, change);
        const goal = await changes.lockGoal(client, change.capital_goal_id);
        await client.query(`UPDATE capital_goal_changes SET status = 'REJECTED', decided_by = $2, decided_at = NOW(), decision_note = $3 WHERE id = $1`, [change.id, req.user.id, note]);
        if (change.kind === 'ADOPT') await client.query(`UPDATE capital_goals SET status = 'REJECTED', updated_at = NOW() WHERE id = $1`, [goal.id]);
        await changes.audit(client, req.user.id, ACTIONS.CAPITAL_GOAL_UPDATED, goal, `Refused by a Director: ${KIND_WORDS[change.kind]} ${goal.reference_code} — ${goal.title} — ${note}`, { ipAddress: req.ip });
        return { change, goal };
    });
    notify({
        userId: out.change.requested_by, type: 'CAPITAL_GOAL_CHANGE_REFUSED', title: `Refused: ${KIND_WORDS[out.change.kind]}`,
        body: `"${out.goal.title}": ${note}${out.change.kind === 'ADOPT' ? ' You can correct it and propose it again.' : ' The goal runs on unchanged.'}`,
        link: `/capital-goals/${out.goal.id}`, module: 'FINANCE', recordType: 'capital_goals', recordId: out.goal.id,
    });
    sendSuccess(res, null, 'Refused. The person who asked was told why.');
});

const withdrawChange = asyncHandler(async (req, res) => {
    await withTransaction(async (client) => {
        const change = await loadPending(client, parseInt(req.params.id, 10));
        if (change.requested_by !== req.user.id && !(req.user.roles || []).includes('Admin')) throw createError.forbidden('Only the person who asked can withdraw it.');
        if (change.kind === 'ADOPT') throw createError.badRequest('To take back a proposed goal, use "Withdraw proposal" on the goal.');
        await client.query(`UPDATE capital_goal_changes SET status = 'WITHDRAWN', decided_by = $2, decided_at = NOW() WHERE id = $1`, [change.id, req.user.id]);
    });
    sendSuccess(res, null, 'Request withdrawn. The goal is unchanged.');
});

// ============================================================
// MARK CAPITAL GOAL AS COMPLETED
// POST /api/capital-goals/:id/complete
// Manual, same reasoning as Events (Section 4.15) — no automatic
// "the end date has passed" job, since a Treasurer may want to close
// a goal early (target reached ahead of schedule) or keep it open
// past its end date while late contributions are still being chased.
// ============================================================
const completeGoal = asyncHandler(async (req, res) => {
    const { id } = req.params;

    await assertTrackingEnabled();

    const result = await query(`
        UPDATE capital_goals
        SET    status = 'COMPLETED', updated_at = NOW()
        WHERE  id = $1 AND status = 'ACTIVE'
        AND    NOT EXISTS (SELECT 1 FROM capital_goal_changes c WHERE c.capital_goal_id = $1 AND c.status = 'PENDING')
        RETURNING id, title
    `, [id]);

    if (result.rows.length === 0) {
        throw createError.badRequest('Only an active goal with no change waiting for a Director can be marked completed');
    }

    await logAction(req.user.id, ACTIONS.CAPITAL_GOAL_UPDATED, MODULES.FINANCE, {
        ipAddress:   req.ip,
        recordType:  'capital_goals',
        recordId:    parseInt(id),
        description: `Capital goal marked completed: ID ${id} — ${result.rows[0].title}`,
    });

    sendSuccess(res, null, 'Capital goal marked as completed');
});

// ============================================================
// GET ALL CAPITAL GOALS (list view — summary progress only)
// GET /api/capital-goals?status=ACTIVE
// ============================================================
const getAllGoals = asyncHandler(async (req, res) => {
    const { status } = req.query;
    const { page, limit, offset } = getPagination(req.query);

    const conditions = [];
    const params = [];
    let p = 0;

    if (status) {
        p++; conditions.push(`g.status = $${p}`);
        params.push(status.toUpperCase());
    }

    const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    const countResult = await query(`SELECT COUNT(*) AS total FROM capital_goals g ${where}`, params);
    const total = parseInt(countResult.rows[0].total);

    params.push(limit, offset);
    const result = await query(`
        SELECT
            g.id, g.title, g.description, g.target_amount, g.start_date, g.end_date,
            g.status, g.created_at, g.goal_type, g.currency_id, g.effective_from,
            r.reference_code, r.public_id,
            c.code AS currency_code, c.symbol AS currency_symbol,
            u.first_name || ' ' || u.last_name AS created_by_name,
            -- v1.78.0 — the investment a secondary goal raises money for.
            -- Read through to_jsonb so the list still works on a database
            -- where migration_v1.78.0.sql has not been run yet.
            inv.id AS investment_id, inv.name AS investment_name, inv.status AS investment_status
        FROM  capital_goals g
        JOIN  references_registry r ON r.id = g.reference_id
        JOIN  currencies c          ON c.id = g.currency_id
        JOIN  users u                ON u.id = g.created_by
        LEFT JOIN investments inv   ON inv.id = (to_jsonb(g) ->> 'investment_id')::int
        ${where}
        ORDER BY g.status = 'ACTIVE' DESC, g.end_date ASC
        LIMIT $${p + 1} OFFSET $${p + 2}
    `, params);

    const rowsWithProgress = await Promise.all(result.rows.map(async (row) => {
        const progress = await computeGoalProgress(row, { withMonths: false });
        return { ...row, ...progress };
    }));

    sendPaginated(res, rowsWithProgress, total, page, limit);
});

// ============================================================
// GET SINGLE CAPITAL GOAL WITH FULL MONTH-BY-MONTH PROGRESS
// GET /api/capital-goals/:id
// ============================================================
const getGoalById = asyncHandler(async (req, res) => {
    const { id } = req.params;

    const result = await query(`
        SELECT
            g.*,
            r.reference_code, r.public_id,
            c.code AS currency_code, c.symbol AS currency_symbol,
            u.first_name || ' ' || u.last_name AS created_by_name
        FROM  capital_goals g
        JOIN  references_registry r ON r.id = g.reference_id
        JOIN  currencies c          ON c.id = g.currency_id
        JOIN  users u                ON u.id = g.created_by
        WHERE g.id = $1
    `, [id]);

    if (result.rows.length === 0) {
        throw createError.notFound('Capital goal not found');
    }

    const goal = result.rows[0];
    goal.company_fines_enabled = (await getFineSettings({ query })).fines_enabled; // v1.98.1
    const progress = await computeGoalProgress(goal, { withMonths: true });

    // v1.78.0 — the investment this goal raises money for, if any
    let investment = null;
    if (goal.investment_id) {
        const inv = await query(`
            SELECT i.id, i.name, i.status, i.planned_budget, i.actual_expenditure, i.funding_account_id,
                   a.name AS funding_account_name, c.code AS currency_code, rr.reference_code
            FROM investments i JOIN accounts a ON a.id = i.funding_account_id
            JOIN currencies c ON c.id = i.currency_id JOIN references_registry rr ON rr.id = i.reference_id
            WHERE i.id = $1`, [goal.investment_id]);
        investment = inv.rows[0] || null;
    }

    sendSuccess(res, { ...goal, ...progress, investment });
});

// ============================================================
// ACTIVATE CALL SCHEDULE (v1.48.0)
// POST /api/capital-goals/:id/activate-call-schedule
//
// Requested directly: "the capital calling system isn't active yet
// as planned. There is no way for any shareholder to make a pledge
// for the monthly targets." Root cause — a capital goal created
// before v1.43.0 (or any goal whose monthly schedule never got
// generated for some other reason) has goal_type/fiscal_year/
// call_deadline_day all NULL and zero capital_goal_monthly_calls
// rows, by this system's own explicit design (see schema.sql's
// comment on capital_goals.goal_type) — a legacy goal is funded by
// ordinary shareholder_contributions and was never meant to grow a
// pledge schedule on its own. There is no automatic migration path
// for this (an existing goal's numbers/history shouldn't silently
// change shape) — this endpoint is the explicit, one-time, opt-in
// "turn this goal into a call-based one, starting now" action.
//
// Covers two cases:
//   1. A legacy goal (goal_type IS NULL) — goal_type/fiscal_year/
//      call_deadline_day are supplied in the request body and saved
//      onto the goal for the first time.
//   2. A goal that's already call-based but somehow has zero monthly
//      call rows (defensive — e.g. a partial failure during
//      creation) — regenerates from the goal's own already-set
//      fields, no body fields required.
// Either way: generateMonthlyCallsForGoal splits the goal's own
// target_amount/start_date/end_date into the full monthly schedule,
// then catchUpMonthlyCalls immediately runs the same deadline-sweep
// jobs/scheduler.js's daily cron does — so whichever period is
// genuinely current opens right away instead of waiting for the next
// 00:30 tick, with no backdated fines (fines only ever apply at the
// moment a payment actually settles late, never as a blanket penalty
// for an unmet closed period with nothing pledged against it).
// ============================================================
const activateCallSchedule = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { goal_type, fiscal_year, call_deadline_day, effective_from } = req.body;

    await assertTrackingEnabled();

    await withTransaction(async (client) => {
        const existing = await client.query(
            'SELECT * FROM capital_goals WHERE id = $1 FOR UPDATE', [id]
        );
        if (existing.rows.length === 0) throw createError.notFound('Capital goal not found');
        const goal = existing.rows[0];

        if (goal.status !== 'ACTIVE') {
            throw createError.badRequest(`Only an active goal can have its call schedule activated. Current status: ${goal.status}`);
        }

        const alreadyHasCalls = await client.query(
            'SELECT 1 FROM capital_goal_monthly_calls WHERE capital_goal_id = $1 LIMIT 1', [id]
        );
        if (alreadyHasCalls.rows.length > 0) {
            throw createError.badRequest('This goal already has a monthly call schedule — activation only runs once.');
        }

        let effectiveGoalType = goal.goal_type;
        let effectiveFiscalYear = goal.fiscal_year;
        let effectiveDeadlineDay = goal.call_deadline_day;

        if (!goal.goal_type) {
            // Legacy goal — turning it into a call-based one for the
            // first time, so all three fields must be supplied now.
            if (!['PRIMARY', 'SECONDARY'].includes(goal_type)) {
                throw createError.badRequest('goal_type must be PRIMARY or SECONDARY to activate a call schedule on a legacy goal.');
            }
            if (!fiscal_year || !Number.isInteger(parseInt(fiscal_year))) {
                throw createError.badRequest('A valid fiscal_year is required to activate a call schedule on a legacy goal.');
            }
            if (!call_deadline_day || call_deadline_day < 1 || call_deadline_day > 28) {
                throw createError.badRequest('call_deadline_day must be between 1 and 28.');
            }

            effectiveGoalType = goal_type;
            effectiveFiscalYear = parseInt(fiscal_year);
            effectiveDeadlineDay = parseInt(call_deadline_day);

            if (effectiveGoalType === 'PRIMARY') {
                const existingPrimary = await client.query(
                    "SELECT id, title FROM capital_goals WHERE fiscal_year = $1 AND goal_type = 'PRIMARY' AND status NOT IN ('CANCELLED', 'REJECTED') AND id != $2",
                    [effectiveFiscalYear, id]
                );
                if (existingPrimary.rows.length > 0) {
                    throw createError.badRequest(
                        `${effectiveFiscalYear} already has a primary goal ("${existingPrimary.rows[0].title}") — only one is allowed per year.`
                    );
                }
            }

            await client.query(`
                UPDATE capital_goals
                SET    goal_type = $1, fiscal_year = $2, call_deadline_day = $3, updated_at = NOW()
                WHERE  id = $4
            `, [effectiveGoalType, effectiveFiscalYear, effectiveDeadlineDay, id]);
        }
        // Else: already call-based with zero rows (defensive case) —
        // reuse whatever goal_type/fiscal_year/call_deadline_day it
        // already has; nothing to update.

        const validatedEffectiveFrom = validateEffectiveFrom(effective_from, goal.start_date, goal.end_date);
        if (validatedEffectiveFrom) {
            await client.query('UPDATE capital_goals SET effective_from = $1 WHERE id = $2', [validatedEffectiveFrom, id]);
        }

        const { totalMonths, monthlyTarget } = await generateMonthlyCallsForGoal(client, {
            capitalGoalId: id, startDate: goal.start_date, endDate: goal.end_date,
            targetAmount: goal.target_amount, callDeadlineDay: effectiveDeadlineDay,
            effectiveFrom: validatedEffectiveFrom,
        });

        const { iteration1Processed, iteration2Processed } = await catchUpMonthlyCalls(client, id);

        const currentlyOpen = await client.query(`
            SELECT period, status FROM capital_goal_monthly_calls
            WHERE  capital_goal_id = $1 AND status IN ('ITERATION_1', 'ITERATION_2')
            ORDER  BY period
        `, [id]);

        await logAction(req.user.id, ACTIONS.CAPITAL_GOAL_UPDATED, MODULES.FINANCE, {
            ipAddress:   req.ip,
            recordType:  'capital_goals',
            recordId:    parseInt(id),
            newValues:   { goal_type: effectiveGoalType, fiscal_year: effectiveFiscalYear, call_deadline_day: effectiveDeadlineDay, totalMonths, monthlyTarget },
            description: `Call schedule activated for capital goal ID ${id} — ${totalMonths} monthly call(s) of ${monthlyTarget} each generated, ${iteration1Processed + iteration2Processed} already-past-due period(s) caught up, ${currentlyOpen.rows.length} now open`,
            client,
        });

        sendSuccess(res, {
            total_months: totalMonths,
            monthly_target: monthlyTarget,
            caught_up: iteration1Processed + iteration2Processed,
            open_periods: currentlyOpen.rows,
        }, currentlyOpen.rows.length > 0
            ? `Call schedule activated — ${currentlyOpen.rows.map(r => r.period).join(', ')} now open for pledges.`
            : 'Call schedule activated, but every period is already past its deadline window — nothing is open right now.');
    });
});

// ============================================================
// GET / UPDATE CAPITAL CALL FINE SETTINGS (v1.48.0)
// GET  /api/capital-goals/fine-settings — CAPITAL_GOAL_VIEW (any
//      Shareholder can see the rate that would apply to them if they
//      settle a capital call late — the same "transparency by
//      default" treatment already given to signature/stamp
//      requirements elsewhere in Settings).
// PATCH /api/capital-goals/fine-settings — CAPITAL_GOAL_MANAGE only.
// These replace the four previously hardcoded constants in
// capitalGoalCallService.js (ITERATION1_GRACE_DAYS,
// ITERATION2_WINDOW_DAYS, FINE_PERCENTAGE_WITHIN_GRACE,
// FINE_PERCENTAGE_AFTER_GRACE) with a single admin-editable row —
// see capital_call_fine_settings in schema.sql/migration_v1.48.0.sql.
// ============================================================
const getFineSettingsHandler = asyncHandler(async (req, res) => {
    // getFineSettings expects a client-shaped object (client.query(text, params))
    // so it can also be called from inside a withTransaction block in
    // capitalGoalCallService.js — outside a transaction, the plain
    // module-level `query` function is wrapped to look the same.
    const settings = await getFineSettings({ query });
    sendSuccess(res, settings);
});

const updateFineSettings = asyncHandler(async (req, res) => {
    const {
        grace_days, fine_percentage_within_grace,
        fine_percentage_after_grace, iteration2_window_days,
        reserve_confirm_days, add_more_days, // v1.97.0
    } = req.body;
    // v1.98.1 — switch late fines on or off for every capital goal
    const finesEnabled = req.body.fines_enabled === undefined ? undefined : (req.body.fines_enabled === true || req.body.fines_enabled === 'true');
    const finesReason = String(req.body.reason || '').trim();
    if (finesEnabled !== undefined && finesReason.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    for (const [label, value] of [['reserve_confirm_days', reserve_confirm_days], ['add_more_days', add_more_days]]) {
        if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > 60)) {
            throw createError.badRequest(`${label} must be a whole number of days from 1 to 60`);
        }
    }

    if (grace_days !== undefined && (!Number.isInteger(grace_days) || grace_days < 0)) {
        throw createError.badRequest('grace_days must be a non-negative whole number of days');
    }
    if (iteration2_window_days !== undefined && (!Number.isInteger(iteration2_window_days) || iteration2_window_days < 1)) {
        throw createError.badRequest('iteration2_window_days must be a whole number of days, at least 1');
    }
    for (const [label, value] of [
        ['fine_percentage_within_grace', fine_percentage_within_grace],
        ['fine_percentage_after_grace', fine_percentage_after_grace],
    ]) {
        if (value !== undefined && (isNaN(parseFloat(value)) || parseFloat(value) < 0 || parseFloat(value) > 100)) {
            throw createError.badRequest(`${label} must be a percentage between 0 and 100`);
        }
    }

    const result = await query(`
        UPDATE capital_call_fine_settings
        SET    grace_days                   = COALESCE($1, grace_days),
               fine_percentage_within_grace = COALESCE($2, fine_percentage_within_grace),
               fine_percentage_after_grace   = COALESCE($3, fine_percentage_after_grace),
               iteration2_window_days       = COALESCE($4, iteration2_window_days),
               updated_by                   = $5,
               updated_at                   = NOW()
        WHERE  id = 1
        RETURNING *
    `, [
        grace_days ?? null,
        fine_percentage_within_grace ?? null,
        fine_percentage_after_grace ?? null,
        iteration2_window_days ?? null,
        req.user.id,
    ]);
    // v1.97.0 — days to answer the round-2 questions
    if ((reserve_confirm_days !== undefined || add_more_days !== undefined) && result.rows.length) {
        const r2 = await query(`
            UPDATE capital_call_fine_settings
            SET    reserve_confirm_days = COALESCE($1, reserve_confirm_days), add_more_days = COALESCE($2, add_more_days)
            WHERE  id = 1 RETURNING *`, [reserve_confirm_days ?? null, add_more_days ?? null]);
        result.rows[0] = r2.rows[0];
    }
    let finesChanged = false;
    if (finesEnabled !== undefined && result.rows.length && (result.rows[0].fines_enabled !== false) !== finesEnabled) {
        result.rows[0] = (await query('UPDATE capital_call_fine_settings SET fines_enabled = $1 WHERE id = 1 RETURNING *', [finesEnabled])).rows[0];
        finesChanged = true;
    }

    if (result.rows.length === 0) {
        throw createError.notFound('Capital call fine settings not found');
    }

    await logAction(req.user.id, ACTIONS.SYSTEM_CONFIG_CHANGED, MODULES.FINANCE, {
        ipAddress:   req.ip,
        recordType:  'capital_call_fine_settings',
        recordId:    1,
        newValues:   result.rows[0],
        description: `Capital call fine settings updated: ${result.rows[0].fine_percentage_within_grace}% within ${result.rows[0].grace_days} day(s) grace, ${result.rows[0].fine_percentage_after_grace}% after; iteration 2 window ${result.rows[0].iteration2_window_days} day(s)` +
            (result.rows[0].reserve_confirm_days ? `; ${result.rows[0].reserve_confirm_days} day(s) to answer the round-2 reserve question, ${result.rows[0].add_more_days} to add more` : '') +
            (finesChanged ? `; late fines on every capital goal switched ${finesEnabled ? 'ON' : 'OFF'}: ${finesReason}` : ''),
    });
    if (finesChanged) {
        const members = await query(`
            SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
            JOIN roles r ON r.id = ur.role_id AND r.name = 'Shareholder' WHERE u.is_active = TRUE AND u.id <> $1`, [req.user.id]);
        for (const m of members.rows) {
            notify({
                userId: m.id, type: 'CAPITAL_GOAL_CHANGED', link: '/capital-goals', module: 'FINANCE',
                title: `Late fines on capital goals are ${finesEnabled ? 'on again' : 'switched off'}`,
                body: finesEnabled
                    ? 'A payment recorded from now on after its deadline is fined again, except on goals that have their own fines off.'
                    : 'A late payment recorded from now on is not fined. Fines already given stay as they are.',
            });
        }
    }

    sendSuccess(res, result.rows[0], 'Capital call fine settings updated');
});

// ============================================================
// GET / UPDATE CAPITAL GOAL TRACKING TOGGLE (v1.51.0)
// GET  /api/capital-goals/settings/tracking — CAPITAL_GOAL_VIEW (any
//      Shareholder can see whether the feature is currently on, same
//      transparency-by-default treatment as the fine settings above).
// PATCH /api/capital-goals/settings/tracking — CAPITAL_GOAL_MANAGE
//      only. Turning tracking off is a "full pause": the UI hides
//      itself, the daily cron sweep skips entirely, and every write
//      endpoint above rejects with a clear error — existing goals,
//      calls, pledges, and payments are left completely untouched and
//      reappear exactly as they were the moment it's switched back on.
// ============================================================
const getCapitalGoalTrackingSettingsHandler = asyncHandler(async (req, res) => {
    const settings = await getCapitalGoalSettings({ query });
    sendSuccess(res, settings);
});

const updateCapitalGoalTrackingSettings = asyncHandler(async (req, res) => {
    const { tracking_enabled } = req.body;
    if (typeof tracking_enabled !== 'boolean') {
        throw createError.badRequest('tracking_enabled must be true or false');
    }

    const result = await query(`
        INSERT INTO capital_goal_settings (id, tracking_enabled, updated_by, updated_at)
        VALUES (1, $1, $2, NOW())
        ON CONFLICT (id) DO UPDATE
        SET tracking_enabled = $1, updated_by = $2, updated_at = NOW()
        RETURNING *
    `, [tracking_enabled, req.user.id]);

    await logAction(req.user.id, ACTIONS.SYSTEM_CONFIG_CHANGED, MODULES.FINANCE, {
        ipAddress:   req.ip,
        recordType:  'capital_goal_settings',
        recordId:    1,
        newValues:   result.rows[0],
        description: `Capital Goal Tracking turned ${tracking_enabled ? 'ON' : 'OFF'}`,
    });

    sendSuccess(res, result.rows[0], `Capital Goal Tracking turned ${tracking_enabled ? 'on' : 'off'}`);
});

module.exports = {
    previewChange, listChanges, approveChange, rejectChange, withdrawChange, // v1.98.0
    computeGoalProgress, // v1.78.0 — shared with capitalGoalInsightsService
    createGoal,
    updateGoal,
    cancelGoal,
    completeGoal,
    getAllGoals,
    getGoalById,
    activateCallSchedule,
    getFineSettingsHandler,
    updateFineSettings,
    getCapitalGoalTrackingSettingsHandler,
    updateCapitalGoalTrackingSettings,
};
