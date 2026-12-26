// ============================================================
// CAPITAL GOAL CHANGES (v1.98.0) — propose, correct, cancel; a Director
// approves
//
// Decided 26 Dec 2026:
//   • A new goal is only a PROPOSAL. It has no months and nobody can
//     pledge until one Director approves it (never the person who entered
//     it). A Director can also refuse it, with a reason; it can then be
//     corrected and proposed again.
//   • Changes to an adopted goal, and its cancellation, are asked for and
//     approved the same way. Until then the goal runs on unchanged.
//   • While NOTHING has been collected, everything can be corrected and
//     the months are made again.
//   • Once money has been collected, only the title, description, target,
//     end date and pledge day can change, and only the open first-round
//     months and the future months move. (v1.98.1 — late fines on this goal
//     can be switched on or off at any time, for payments from then on.) Closed months, months in round 2
//     and past payments keep their figures.
//   • Cancelling a goal that collected nothing disconnects it completely;
//     the record is kept. A goal that collected money keeps all its data.
//     Either way it no longer counts as the primary goal of its year and
//     its open months stop.
//
// Every request is tried out first and undone again (like a reversal), so
// a problem shows when it is asked for, not when it is approved, and the
// Director sees exactly what will change.
// ============================================================

const { createError } = require('../utils/errors');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const { monthsBetweenInclusive, periodAtOffset, dateInPeriod, normalizeDateInput } = require('../utils/dateUtils');

const r4 = (v) => Math.round((Number(v) + Number.EPSILON) * 10000) / 10000;
const num = (v) => (v === null || v === undefined ? 0 : parseFloat(v));
const day = (v) => (v ? normalizeDateInput(v).slice(0, 10) : null);
const today = () => new Date().toISOString().slice(0, 10);

const EDITABLE = ['title', 'description', 'target_amount', 'currency_id', 'start_date', 'end_date', 'goal_type', 'fiscal_year', 'call_deadline_day', 'effective_from', 'fines_enabled'];
const LABELS = {
    title: 'Title', description: 'Description', target_amount: 'Target amount', currency_id: 'Currency', start_date: 'Start date',
    end_date: 'End date', goal_type: 'Type', fiscal_year: 'Year', call_deadline_day: 'Pledge day of the month', effective_from: 'Adopted from',
    fines_enabled: 'Late fines', // v1.98.1
};

const valuesOf = (g) => ({
    title: g.title, description: g.description || null, target_amount: num(g.target_amount), currency_id: g.currency_id,
    start_date: day(g.start_date), end_date: day(g.end_date), goal_type: g.goal_type,
    fiscal_year: g.fiscal_year, call_deadline_day: g.call_deadline_day, effective_from: day(g.effective_from),
    fines_enabled: g.fines_enabled !== false,
});

const lockGoal = async (client, id) => {
    const r = await client.query(`
        SELECT g.*, rr.reference_code FROM capital_goals g JOIN references_registry rr ON rr.id = g.reference_id
        WHERE g.id = $1 FOR UPDATE OF g`, [id]);
    if (!r.rows.length) throw createError.notFound('Capital goal not found');
    return r.rows[0];
};

// Has the goal collected money? Contributions that belong to it, or
// payments on its pledges.
const collectedOf = async (client, goalId) => {
    const r = await client.query(`
        SELECT (SELECT COUNT(*) FROM shareholder_contributions WHERE capital_goal_id = $1 AND status = 'APPROVED')::int AS contributions,
               (SELECT COUNT(*) FROM capital_goal_pledge_payments pp JOIN capital_goal_pledges p ON p.id = pp.pledge_id
                JOIN capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id WHERE mc.capital_goal_id = $1)::int AS payments`, [goalId]);
    return { ...r.rows[0], any: r.rows[0].contributions + r.rows[0].payments > 0 };
};

const assertPrimaryFree = async (client, { goalType, year, exceptId = null }) => {
    if (goalType !== 'PRIMARY') return;
    const r = await client.query(`
        SELECT title, status FROM capital_goals
        WHERE  fiscal_year = $1 AND goal_type = 'PRIMARY' AND status NOT IN ('CANCELLED', 'REJECTED') AND id IS DISTINCT FROM $2`, [year, exceptId]);
    if (r.rows.length) {
        throw createError.badRequest(
            `${year} already has a primary goal ("${r.rows[0].title}"${r.rows[0].status === 'PROPOSED' ? ', waiting for a Director' : ''}) — only one is allowed per year. ` +
            'Correct or cancel that one first; a cancelled goal does not count.');
    }
};

const checkDates = (v) => {
    if (v.end_date < v.start_date) throw createError.badRequest('End date cannot be before start date');
    if (v.effective_from) {
        if (v.effective_from.slice(8, 10) !== '01') throw createError.badRequest('"Adopted from" must be the 1st day of a month');
        if (v.effective_from < v.start_date || v.effective_from > v.end_date) throw createError.badRequest('"Adopted from" must fall within the goal\'s start and end dates');
    }
    if (!(v.target_amount > 0)) throw createError.badRequest('The target must be greater than zero');
};

const loadMonths = async (client, goalId) => (await client.query(`
    SELECT mc.*, mc.iteration1_deadline::text AS deadline,
           (SELECT COUNT(*) FROM capital_goal_pledges p WHERE p.monthly_call_id = mc.id)::int AS all_pledges,
           (SELECT COUNT(*) FROM capital_goal_pledges p WHERE p.monthly_call_id = mc.id AND p.status <> 'REJECTED')::int AS pledges
    FROM   capital_goal_monthly_calls mc WHERE mc.capital_goal_id = $1 ORDER BY mc.period FOR UPDATE`, [goalId])).rows;

// Equal amounts; the last month takes the rounding, so the months always
// add up to exactly the total.
const spread = (total, n) => {
    const each = r4(total / n);
    return Array.from({ length: n }, (_, i) => (i === n - 1 ? r4(total - each * (n - 1)) : each));
};

const periodsBetween = (start, end) => Array.from({ length: monthsBetweenInclusive(start, end) }, (_, i) => periodAtOffset(start, i));

// ------------------------------------------------------------
// APPLY AN EDIT to an adopted goal
// ------------------------------------------------------------
const applyEdit = async (client, goal, payload) => {
    const before = valuesOf(goal);
    const after = { ...before };
    for (const k of EDITABLE) if (Object.prototype.hasOwnProperty.call(payload, k)) after[k] = payload[k];
    const touched = EDITABLE.filter((k) => String(before[k] ?? '') !== String(after[k] ?? ''));
    if (!touched.length) throw createError.badRequest('Nothing was changed.');
    checkDates(after);
    const money = await collectedOf(client, goal.id);
    const isCallBased = goal.goal_type !== null;
    const months = await loadMonths(client, goal.id);
    const schedule = touched.some((k) => !['title', 'description', 'goal_type', 'fiscal_year', 'fines_enabled'].includes(k));
    if (touched.includes('goal_type') && !after.goal_type) throw createError.badRequest('Choose primary or secondary.');
    if (goal.investment_id && after.goal_type === 'PRIMARY') throw createError.badRequest('This goal is tied to an investment — untie it before making it the primary goal.');
    if (touched.includes('goal_type') || touched.includes('fiscal_year')) {
        await assertPrimaryFree(client, { goalType: after.goal_type, year: after.fiscal_year, exceptId: goal.id });
    }

    if (money.any) {
        const fixed = touched.filter((k) => ['currency_id', 'start_date', 'goal_type', 'fiscal_year', 'effective_from'].includes(k));
        if (fixed.length) {
            throw createError.badRequest(
                `This goal has already collected money, so ${fixed.map((k) => LABELS[k].toLowerCase()).join(', ')} can no longer change. ` +
                'The title, description, target, end date, pledge day and late fines still can. If the goal itself was a mistake, cancel it and make a new one.');
        }
    } else if (touched.includes('currency_id') && months.some((m) => m.pledges > 0)) {
        throw createError.badRequest('Members have already pledged, so the currency can no longer change. Cancel this goal as a mistake and make a new one.');
    }

    await client.query(`
        UPDATE capital_goals SET title = $2, description = $3, target_amount = $4, currency_id = $5, start_date = $6, end_date = $7,
               goal_type = $8, fiscal_year = $9, call_deadline_day = $10, effective_from = $11, fines_enabled = $12, updated_at = NOW()
        WHERE  id = $1`, [goal.id, after.title, after.description, after.target_amount, after.currency_id, after.start_date, after.end_date,
        after.goal_type, after.fiscal_year, after.call_deadline_day, after.effective_from, after.fines_enabled]);

    if (isCallBased && months.length && schedule) {
        // Months that keep their figures
        const frozen = money.any ? months.filter((m) => m.status !== 'ITERATION_1') : [];
        const keep = new Set(frozen.map((m) => m.period));
        const wanted = periodsBetween(after.start_date, after.end_date);
        const lost = months.filter((m) => !wanted.includes(m.period));
        const blockedFrozen = lost.filter((m) => keep.has(m.period));
        if (blockedFrozen.length) throw createError.badRequest(`The goal cannot end before ${blockedFrozen[blockedFrozen.length - 1].period}: that month is already closed or in round 2.`);
        const blocked = lost.filter((m) => m.all_pledges > 0);
        if (blocked.length) throw createError.badRequest(`Members have pledged for ${blocked.map((m) => m.period).join(', ')}, so ${blocked.length === 1 ? 'that month' : 'those months'} cannot be taken out of the goal.`);
        if (lost.length) await client.query('DELETE FROM capital_goal_monthly_calls WHERE id = ANY($1::int[])', [lost.map((m) => m.id)]);

        const open = wanted.filter((p) => !keep.has(p));
        const left = r4(after.target_amount - frozen.reduce((s, m) => s + num(m.monthly_target), 0));
        if (open.length && left <= 0) {
            throw createError.badRequest(`The months already closed were set at ${r4(after.target_amount - left)} together, so the target must be more than that.`);
        }
        if (!open.length && Math.abs(left) > 0.01) throw createError.badRequest('Every month of this goal is already closed. Choose a later end date to change the target.');
        const amounts = open.length ? spread(left, open.length) : [];
        const effective = (after.effective_from || after.start_date).slice(0, 7);
        const moneySafe = money.any; // with money, history stays history
        for (let i = 0; i < open.length; i++) {
            const period = open[i];
            const m = months.find((x) => x.period === period);
            const historical = period < effective;
            const wantedDeadline = dateInPeriod(period, after.call_deadline_day);
            if (!m) {
                await client.query(`
                    INSERT INTO capital_goal_monthly_calls (capital_goal_id, period, monthly_target, iteration1_deadline, status)
                    VALUES ($1, $2, $3, $4, $5)`, [goal.id, period, amounts[i], wantedDeadline, historical ? 'CLOSED' : 'ITERATION_1']);
                continue;
            }
            // A month that is open now never closes because its day moved
            const deadline = m.status === 'ITERATION_1' && day(wantedDeadline) < today() && m.deadline >= today() ? m.deadline : wantedDeadline;
            const status = moneySafe ? m.status : historical ? 'CLOSED'
                : m.status === 'CLOSED' && m.all_pledges === 0 && period >= today().slice(0, 7) ? 'ITERATION_1' : m.status;
            await client.query('UPDATE capital_goal_monthly_calls SET monthly_target = $2, iteration1_deadline = $3, status = $4 WHERE id = $1',
                [m.id, amounts[i], deadline, status]);
        }
    }

    const now = await loadMonths(client, goal.id);
    const oldBy = new Map(months.map((m) => [m.period, num(m.monthly_target)]));
    const newBy = new Map(now.map((m) => [m.period, num(m.monthly_target)]));
    const all = [...new Set([...oldBy.keys(), ...newBy.keys()])].sort();
    return {
        kind: 'EDIT',
        has_money: money.any,
        changes: touched.map((k) => ({ field: k, label: LABELS[k], before: before[k], after: after[k] })),
        months: all.map((p) => ({ period: p, before: oldBy.has(p) ? oldBy.get(p) : null, after: newBy.has(p) ? newBy.get(p) : null }))
            .filter((m) => m.before === null || m.after === null || Math.abs(m.before - m.after) > 0.0001),
    };
};

// ------------------------------------------------------------
// APPLY A CANCELLATION
// ------------------------------------------------------------
const applyCancel = async (client, goal, { reason, mistake, userId }) => {
    const waiting = await client.query(`
        SELECT COUNT(*)::int AS n FROM capital_goal_payment_claims c JOIN capital_goal_pledges p ON p.id = c.pledge_id
        JOIN capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id WHERE mc.capital_goal_id = $1 AND c.status = 'WAITING'`, [goal.id]);
    if (waiting.rows[0].n) throw createError.badRequest(`${waiting.rows[0].n} member payment(s) ("I have paid") are waiting for the Treasurer. Confirm or decline them first, so no money is missed.`);
    const money = await collectedOf(client, goal.id);

    // Pledges: what is unpaid is no longer owed; what was paid stays.
    const why = `Goal cancelled: ${reason}`.slice(0, 500);
    const dropped = (await client.query(`
        UPDATE capital_goal_pledges p
        SET    status = 'PARDONED', pardoned_at = NOW(), pardoned_by = $2, pardon_reason = $3,
               pardoned_amount = GREATEST(p.pledged_amount - p.amount_settled, 0), pardon_waived_penalties = FALSE
        FROM   capital_goal_monthly_calls mc
        WHERE  mc.id = p.monthly_call_id AND mc.capital_goal_id = $1 AND p.status IN ('PENDING', 'PARTIAL')
        AND    COALESCE(p.is_system_generated, FALSE) = FALSE
        RETURNING p.id, p.user_id`, [goal.id, userId, why])).rows;
    const reserves = (await client.query(`
        UPDATE capital_goal_pledges p SET reserve_status = 'RELEASED'
        FROM   capital_goal_monthly_calls mc
        WHERE  mc.id = p.monthly_call_id AND mc.capital_goal_id = $1 AND p.reserve_status = 'HELD' RETURNING p.id, p.user_id`, [goal.id])).rows;
    await client.query(`
        UPDATE capital_goal_reserve_requests q SET status = 'RELEASED'
        FROM   capital_goal_monthly_calls mc WHERE mc.id = q.monthly_call_id AND mc.capital_goal_id = $1 AND q.status = 'WAITING'`, [goal.id]);
    const stopped = await client.query(`UPDATE capital_goal_monthly_calls SET status = 'CLOSED' WHERE capital_goal_id = $1 AND status <> 'CLOSED' RETURNING id`, [goal.id]);

    await client.query(`
        UPDATE capital_goals SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = NOW(), cancel_reason = $3,
               entered_by_mistake = $4, cancelled_with_money = $5, investment_id = CASE WHEN $5 THEN investment_id ELSE NULL END, updated_at = NOW()
        WHERE  id = $1`, [goal.id, userId, reason, !!mistake, money.any]);
    return {
        kind: 'CANCEL', has_money: money.any, mistake: !!mistake,
        contributions_kept: money.contributions, pledges_dropped: dropped.length, reserves_released: reserves.length, months_stopped: stopped.rowCount,
        members: [...new Set([...dropped, ...reserves].map((x) => x.user_id))],
        frees_year: goal.goal_type === 'PRIMARY' ? goal.fiscal_year : null,
    };
};

// ------------------------------------------------------------
// ADOPT A PROPOSAL — the months are made now
// ------------------------------------------------------------
const applyAdopt = async (client, goal, payload, { requester, approverId, rehearsal = false }) => {
    const callService = require('./capitalGoalCallService');
    const { attachInvestment } = require('./capitalGoalInsightsService');
    await assertPrimaryFree(client, { goalType: goal.goal_type, year: goal.fiscal_year, exceptId: goal.id });
    await client.query(`UPDATE capital_goals SET status = 'ACTIVE', adopted_by = $2, adopted_at = NOW(), updated_at = NOW() WHERE id = $1`, [goal.id, approverId]);
    const made = await callService.generateMonthlyCallsForGoal(client, {
        capitalGoalId: goal.id, startDate: day(goal.start_date), endDate: day(goal.end_date),
        targetAmount: goal.target_amount, callDeadlineDay: goal.call_deadline_day, effectiveFrom: day(goal.effective_from),
    });
    // the last month takes the rounding, so the months add up to the target
    const amounts = spread(num(goal.target_amount), made.monthlyCalls.length);
    const last = made.monthlyCalls[made.monthlyCalls.length - 1];
    if (last && Math.abs(num(last.monthly_target) - amounts[amounts.length - 1]) > 0.00001) {
        await client.query('UPDATE capital_goal_monthly_calls SET monthly_target = $2 WHERE id = $1', [last.id, amounts[amounts.length - 1]]);
    }
    let investment = null;
    if (payload.investment_id || payload.new_investment) {
        investment = await attachInvestment(client, {
            goal, investmentId: payload.investment_id, newInvestment: payload.new_investment, user: requester,
        });
    }
    // The nightly run closes months whose day has passed; do it at once,
    // but never while only trying out (it tells members).
    if (!rehearsal) await callService.catchUpMonthlyCalls(client, goal.id);
    return { kind: 'ADOPT', total_months: made.totalMonths, monthly_target: made.monthlyTarget, investment };
};

// Try something out and undo it, returning what it would do.
const rehearse = async (client, fn) => {
    await client.query('SAVEPOINT goal_rehearsal');
    try { return await fn(); } finally { await client.query('ROLLBACK TO SAVEPOINT goal_rehearsal'); }
};

const audit = (client, userId, action, goal, description, extra = {}) => logAction(userId, action, MODULES.FINANCE, {
    recordType: 'capital_goals', recordId: goal.id, description, client, ...extra,
});

module.exports = {
    EDITABLE, LABELS, valuesOf, lockGoal, collectedOf, assertPrimaryFree, checkDates,
    applyEdit, applyCancel, applyAdopt, rehearse, audit, day, ACTIONS,
};
