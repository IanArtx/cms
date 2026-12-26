// ============================================================
// LIFECYCLE DOCUMENTATION (v1.98.2)
//
// Requested 26 Dec 2026: "I would like that each project, capital goal
// and investment can produce a detailed documentation of it at any stage
// of its lifetime and a final documentation when it's completed,
// cancelled or terminated."
//
//   build(kind, id)   everything about one record as it stands now:
//                     facts, figures, sections (tables) and checks. The
//                     same shape for all four kinds, so one template
//                     prints them all and a kept copy never depends on
//                     later changes to the code or the data.
//   sync(userId)      files the FINAL documentation of every record that
//                     has ended and has none; if a record was opened
//                     again, its final documentation is put aside. Runs
//                     after every change (server.js) and every night.
//   fileCopy(…)       keeps a copy of the documentation as it is now, or
//                     files a new final one when figures changed after
//                     the end.
//
// A DIRECTOR SIGNS THE FINAL ONE (v1.98.3; decided 26 Dec 2026: "Director
// should sign the final documentation"). Any one Director, always: it is
// not a setting. It cannot be signed once its figures have changed
// (assertMaySign); a new final one is filed first. Copies are not signed.
//
// THE FIGURES ARE NEVER WORKED OUT A SECOND WAY. They come from the same
// functions that fill the record's own page, and the checks from
// recordChecksService (Reports › Records check).
//
// Kinds: PROJECT, CAPITAL_GOAL, INVESTMENT (standard, bond, treasury
// bill) and MMF (money market fund, which is an investment too).
// ============================================================

const crypto = require('crypto');
const { query, withTransaction } = require('../config/database');
const { createError } = require('../utils/errors');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('./referenceService');
const { getOrCreateCategory } = require('./categoryService');
const { notify, notifyMany } = require('./notificationService');
const logger = require('../config/logger');

const KINDS = {
    PROJECT: { label: 'Project', table: 'projects', ended: ['COMPLETED', 'CANCELLED'], view: 'INVESTMENT_VIEW', manage: 'INVESTMENT_MANAGE', path: '/projects' },
    CAPITAL_GOAL: { label: 'Capital goal', table: 'capital_goals', ended: ['COMPLETED', 'CANCELLED'], view: 'CAPITAL_GOAL_VIEW', manage: 'CAPITAL_GOAL_MANAGE', path: '/capital-goals' },
    INVESTMENT: { label: 'Investment', table: 'investments', ended: ['COMPLETED', 'CANCELLED', 'TERMINATED'], view: 'INVESTMENT_VIEW', manage: 'INVESTMENT_MANAGE', path: '/investments' },
    MMF: { label: 'Money market fund', table: 'mmf_accounts', ended: ['CLOSED'], view: 'MMF_VIEW', manage: 'MMF_MANAGE', path: '/mmf' },
};
const DOC_TYPE = 'LIFECYCLE_REPORT';
const CATEGORY = {
    module: 'DOCUMENT', name: 'Lifecycle documentation', abbreviation: 'LIFE',
    description: 'Documentation of projects, capital goals and investments: copies kept along the way and the final one at the end (v1.98.2).',
};

const num = (v) => (v === null || v === undefined || v === '' ? 0 : parseFloat(v));
const r2 = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
const day = (v) => {
    if (!v) return null;
    if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    return String(v).slice(0, 10);
};
const words = (s) => { const t = String(s || '').replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const daysBetween = (a, b) => (a && b ? Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000) : null);
const todayStr = () => day(new Date());

// Run a page's own GET handler and take its answer.
const SYSTEM_USER = { id: 0, roles: [], permissions: [] };
const answerOf = async (handler, params, user = SYSTEM_USER) => {
    let body = null;
    const res = { status() { return this; }, json(b) { body = b; return this; }, setHeader() {}, send() { return this; } };
    await handler.__inner({ params, query: {}, body: {}, user: user || SYSTEM_USER, headers: {} }, res, (e) => { throw e; });
    return body ? body.data : null;
};

const col = (label, type = 'text') => ({ label, type }); // text | date | money | num | pct
const section = (title, columns, rows, extra = {}) => ({ title, columns, rows, ...extra });

// ---- parts every kind has ------------------------------------
const historyOf = async (table, id) => (await query(`
    SELECT l.created_at, l.description, COALESCE(u.first_name || ' ' || u.last_name, 'The system') AS who
    FROM   audit_log l LEFT JOIN users u ON u.id = l.user_id
    WHERE  l.record_type = $1 AND l.record_id = $2 AND l.action <> 'LIFECYCLE_REPORT_FILED' AND COALESCE(l.status, 'SUCCESS') <> 'FAILURE'
    ORDER  BY l.created_at, l.id`, [table, id])).rows;

const documentsOf = async (table, id, txIds) => (await query(`
    SELECT DISTINCT ON (d.id) d.id, d.title, d.document_type, d.status, d.created_at, r.reference_code
    FROM   documents d LEFT JOIN references_registry r ON r.id = d.reference_id
    WHERE  d.document_type <> '${DOC_TYPE}' AND d.status <> 'DELETED' AND d.unused_status IS NULL
    AND    ((d.related_record_type = $1 AND d.related_record_id = $2)
            OR EXISTS (SELECT 1 FROM transaction_document_links l WHERE l.document_id = d.id AND l.removed_at IS NULL AND l.transaction_id = ANY($3::int[])))
    ORDER  BY d.id`, [table, id, txIds])).rows;

const commonSections = async (table, id, txIds) => {
    const docs = await documentsOf(table, id, txIds.filter(Boolean));
    const history = await historyOf(table, id);
    return [
        section('Documents', [col('Reference'), col('Title'), col('Type'), col('Status'), col('Added', 'date')],
            docs.map((d) => [d.reference_code || '', d.title, words(d.document_type), words(d.status), d.created_at]), { empty: 'No documents are connected.' }),
        section('History', [col('When', 'time'), col('Who'), col('What happened')],
            history.map((h) => [h.created_at, h.who, h.description]), { empty: 'No history was recorded.' }),
    ];
};

const check = (label, kept, workedOut, currency) => ({ label, kept: r2(kept), worked_out: r2(workedOut), currency, ok: Math.abs(r2(kept) - r2(workedOut)) < 0.01 });

// The last change of status, for who ended it and when
const endedBy = async (table, id, status) => (await query(`
    SELECT l.created_at, u.first_name || ' ' || u.last_name AS who FROM audit_log l LEFT JOIN users u ON u.id = l.user_id
    WHERE  l.record_type = $1 AND l.record_id = $2
    AND    (l.new_values ->> 'status' = $3 OR l.action ILIKE '%' || $3 || '%' OR l.description ILIKE '%' || $3 || '%')
    ORDER  BY l.id DESC LIMIT 1`, [table, id, status])).rows[0] || {};

// ------------------------------------------------------------
// PROJECT
// ------------------------------------------------------------
const buildProject = async (id, user) => {
    const p = await answerOf(require('../controllers/projectsController').getProject, { id }, user);
    const cur = p.currency_code;
    const ended = KINDS.PROJECT.ended.includes(p.status);
    const end = ended ? (day(p.actual_end_date) || day(p.updated_at)) : null;
    const by = ended ? await endedBy('projects', id, p.status) : {};
    const budget = r2(p.planned_budget);
    const standing = p.entries.filter((e) => !e.is_reversed);
    const byMonth = {};
    for (const e of standing) byMonth[e.value_date.slice(0, 7)] = r2((byMonth[e.value_date.slice(0, 7)] || 0) + num(e.amount));
    let running = 0;
    const done = p.milestones.filter((m) => m.status === 'COMPLETED').length;
    return {
        reference: p.reference_code, public_id: p.public_id, name: p.name, status: p.status, currency: cur, description: p.description,
        ended_on: end, ended_by: by.who || null, end_reason: ended ? p.status_note : null,
        facts: [
            ['Category', p.category_trail || p.category_name], ['Responsible', p.responsible_name], ['Recorded by', p.created_by_name], ['Recorded on', day(p.created_at), 'date'],
            ['Start date', day(p.start_date), 'date'], ['Planned end', day(p.expected_end_date), 'date'], ['Actual end', day(p.actual_end_date), 'date'],
            ['Inside the investment', p.investment_name ? `${p.investment_name} (${p.investment_reference})` : 'On its own'],
            ...(p.status_note && !ended ? [['Note on the status', p.status_note]] : []),
        ],
        figures: [
            { label: 'Budget', value: budget, type: 'money' }, { label: 'Spent', value: r2(p.spent), type: 'money' },
            { label: p.remaining < 0 ? 'Over the budget' : 'Left of the budget', value: Math.abs(p.remaining), type: 'money', tone: p.remaining < 0 ? 'bad' : 'good' },
            { label: 'Budget used', value: budget > 0 ? r2((p.spent / budget) * 100) : 0, type: 'pct' },
            { label: 'Milestones done', value: `${done} of ${p.milestones.length}`, type: 'text' },
            ...(p.expected_end_date && (end || todayStr()) > day(p.expected_end_date)
                ? [{ label: 'Days past the planned end', value: daysBetween(day(p.expected_end_date), end || todayStr()), type: 'num', tone: 'bad' }] : []),
        ],
        sections: [
            section('Milestones', [col('Milestone'), col('Details'), col('Due', 'date'), col('Status'), col('Completed', 'date')],
                p.milestones.map((m) => [m.name, m.description || '', m.due_date, words(m.status), day(m.completed_at)]), { empty: 'No milestones were set.' }),
            section('Money spent', [col('Date', 'date'), col('Reference'), col('What'), col('From'), col('Paid through'), col('Amount', 'money')],
                [...p.entries].reverse().map((e) => [e.value_date, e.transaction_reference, `${e.description || ''}${e.is_reversed ? ' (reversed, not counted)' : ''}`, e.account_name, e.kind === 'EXPENSE' ? 'Expense' : 'The investment', num(e.amount)]),
                { money: true, total: ['Total, without reversed entries', r2(standing.reduce((s, e) => s + num(e.amount), 0))], empty: 'Nothing has been spent.' }),
            section('Spending by month', [col('Month'), col('Spent', 'money'), col('Spent so far', 'money'), col('Of the budget', 'pct')],
                Object.keys(byMonth).sort().map((m) => { running = r2(running + byMonth[m]); return [m, byMonth[m], running, budget > 0 ? r2((running / budget) * 100) : 0]; }), { hideEmpty: true }),
        ],
        checks: [check('Spent: the project\'s kept total against its money entries', p.actual_expenditure, standing.reduce((s, e) => s + num(e.amount), 0), cur)],
        tx: p.entries.map((e) => e.transaction_id), people: [p.created_by, p.responsible_user_id],
    };
};

// ------------------------------------------------------------
// CAPITAL GOAL (goal information is visible to every member)
// ------------------------------------------------------------
const CALL_STATUS = { ITERATION_1: 'Round 1', ITERATION_2: 'Round 2', CLOSED: 'Closed' };
const buildGoal = async (id, user) => {
    const goals = require('../controllers/capitalGoalsController');
    const insights = require('./capitalGoalInsightsService');
    const g = await answerOf(goals.getGoalById, { id }, user);
    const [ins, ppl, changes] = await Promise.all([
        insights.getInsights(id), insights.getPledgers(id), answerOf(goals.listChanges, { id }, user)]);
    const own = [...((await answerOf(require('../controllers/capitalGoalAdjustmentsController').listGoalContributions, { id }, user)) || [])].reverse();
    const cur = g.currency_code;
    const ended = KINDS.CAPITAL_GOAL.ended.includes(g.status);
    const by = ended ? await endedBy('capital_goals', id, g.status) : {};
    const end = !ended ? null : day(g.cancelled_at) || day(by.created_at) || day(g.updated_at);
    const pledges = (await query(`
        SELECT p.*, rr.reference_code, mc.period, c.code AS currency_code, u.first_name || ' ' || u.last_name AS member_name
        FROM   capital_goal_pledges p JOIN capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
        JOIN   references_registry rr ON rr.id = p.reference_id JOIN currencies c ON c.id = p.currency_id JOIN users u ON u.id = p.user_id
        WHERE  mc.capital_goal_id = $1 ORDER BY mc.period, p.iteration, p.id`, [id])).rows;
    const payments = (await query(`
        SELECT pp.amount, pp.is_late, pp.days_late, pp.converted_amount_goal_currency, mc.period, p.iteration, c.code AS currency_code,
               u.first_name || ' ' || u.last_name AS member_name, t.value_date::text AS value_date, tr.reference_code, t.id AS transaction_id,
               f.amount AS fine_amount, f.status AS fine_status, fr.reference_code AS fine_reference
        FROM   capital_goal_pledge_payments pp JOIN capital_goal_pledges p ON p.id = pp.pledge_id
        JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id JOIN currencies c ON c.id = p.currency_id JOIN users u ON u.id = p.user_id
        LEFT JOIN transactions t ON t.id = pp.transaction_id LEFT JOIN references_registry tr ON tr.id = t.reference_id
        LEFT JOIN fines f ON f.id = pp.fine_id LEFT JOIN references_registry fr ON fr.id = f.reference_id
        WHERE  mc.capital_goal_id = $1 ORDER BY t.value_date, pp.id`, [id])).rows;
    const asked = (await query(`
        SELECT q.*, mc.period, c.code AS currency_code, u.first_name || ' ' || u.last_name AS member_name
        FROM   capital_goal_reserve_requests q JOIN capital_goal_monthly_calls mc ON mc.id = q.monthly_call_id
        JOIN   currencies c ON c.id = q.currency_id JOIN users u ON u.id = q.user_id
        WHERE  mc.capital_goal_id = $1 ORDER BY mc.period, q.id`, [id])).rows;
    const funds = g.investment ? await require('./capitalGoalFundsService').computeGoalFunds({ query }, id).catch(() => null) : null;
    const collected = r2(g.total_collected);
    const target = r2(g.target_amount);
    const mp = ppl.members || [];
    return {
        reference: g.reference_code, public_id: g.public_id, name: g.title, status: g.status, currency: cur, description: g.description,
        ended_on: end, ended_by: by.who || null, end_reason: ended ? [g.cancel_reason, g.entered_by_mistake ? 'It was entered by mistake.' : null].filter(Boolean).join(' ') || null : null,
        facts: [
            ['Type', g.goal_type ? `${words(g.goal_type)}, ${g.fiscal_year}` : 'Without monthly calls'], ['Runs from', day(g.start_date), 'date'], ['To', day(g.end_date), 'date'],
            ...(g.effective_from ? [['Adopted from', day(g.effective_from), 'date']] : []),
            ...(g.goal_type ? [['Pledge day of the month', g.call_deadline_day]] : []),
            ['Entered by', g.created_by_name], ['Entered on', day(g.created_at), 'date'], ...(g.adopted_at ? [['Approved on', day(g.adopted_at), 'date']] : []),
            ['Late fines', g.fines_enabled === false || g.company_fines_enabled === false ? 'Off' : `On (round 2: ${g.round2_fines_enabled ? 'on' : 'off'})`],
            ['Raises money for', g.investment ? `${g.investment.name}` : 'The company\'s general capital'],
        ],
        figures: [
            { label: 'Target', value: target, type: 'money' }, { label: 'Collected', value: collected, type: 'money' },
            { label: collected >= target ? 'Above the target' : 'Short of the target', value: Math.abs(r2(target - collected)), type: 'money', tone: collected >= target ? 'good' : ended ? 'bad' : undefined },
            { label: 'Of the target', value: num(g.percent_of_target), type: 'pct' },
            { label: 'Still owed on pledges', value: r2(ins.pledges.outstanding), type: 'money' },
            { label: 'Paid on time', value: ins.pledges.payments ? `${r2(ins.pledges.on_time_pct)}% of ${ins.pledges.payments} payments` : 'No payments', type: 'text' },
            { label: 'Members who gave', value: `${ins.participation.contributors} of ${ins.participation.members}`, type: 'text' },
            { label: 'Late fines', value: r2(ins.pledges.fines), type: 'money' },
        ],
        sections: [
            section('Month by month', [col('Month'), col('Target', 'money'), col('Collected', 'money'), col('Short', 'money'), col('Reached', 'pct'), col('Pay by', 'date'), col('State')],
                g.months.map((m) => [m.month, r2(m.expected_monthly), r2(m.actual_monthly), Math.max(0, r2(m.expected_monthly - m.actual_monthly)),
                    m.expected_monthly > 0 ? r2((m.actual_monthly / m.expected_monthly) * 100) : 0, day(m.iteration1_deadline), m.is_historical ? 'Before it was adopted' : CALL_STATUS[m.call_status] || '']),
                { money: true, total: ['Total', r2(g.months.reduce((s, m) => s + num(m.expected_monthly), 0)), collected], totalAt: [1, 2] }),
            section('Members', [col('Member'), col('Pledged', 'money'), col('Paid on pledges', 'money'), col('Without a pledge', 'money'), col('Given in all', 'money'), col('Still owed', 'money'), col('Late payments', 'num'), col('Fines', 'money')],
                mp.map((m) => [m.name, r2(m.pledged), r2(m.paid), r2(m.without_pledge), r2(m.contributed), r2(m.outstanding), m.late_payments, r2(m.fines)]), { money: true, note: `Amounts in ${cur}.` }),
            section('Pledges', [col('Month'), col('Member'), col('Reference'), col('Round', 'num'), col('Owed', 'money'), col('Reserved', 'money'), col('Paid', 'money'), col('Currency'), col('Status')],
                pledges.map((p) => [p.period, p.member_name, p.reference_code, p.iteration, num(p.pledged_amount), num(p.reserved_amount), num(p.amount_settled), p.currency_code,
                    `${words(p.status)}${p.pardon_reason ? `: ${p.pardon_reason}` : p.review_notes && p.status === 'REJECTED' ? `: ${p.review_notes}` : ''}`]), { money: true, empty: 'Nobody pledged.' }),
            section('Payments on pledges', [col('Paid on', 'date'), col('Member'), col('Reference'), col('For'), col('Amount', 'money'), col('Currency'), col('Days late', 'num'), col('Fine')],
                payments.map((p) => [p.value_date, p.member_name, p.reference_code || '', `${p.period}, round ${p.iteration}`, num(p.amount), p.currency_code, p.is_late ? p.days_late : 0,
                    p.fine_amount ? `${r2(p.fine_amount).toFixed(2)} (${words(p.fine_status).toLowerCase()})` : '']), { money: true, empty: 'No payments were recorded.' }),
            section('Contributions counted towards the goal', [col('Date', 'date'), col('Member'), col('Reference'), col('Amount', 'money'), col('Currency'), col('Without a pledge', 'money')],
                own.map((c) => [day(c.contribution_date), c.member_name, c.reference_code, num(c.amount), c.currency_code, num(c.without_pledge)]), { money: true, empty: 'No contributions were recorded.' }),
            section('Round 2: what members answered', [col('Month'), col('Member'), col('Asked', 'money'), col('Confirmed', 'money'), col('Currency'), col('Answer'), col('Note')],
                asked.map((q) => [q.period, q.member_name, num(q.asked_amount), num(q.confirmed_amount), q.currency_code, words(q.status), q.note || '']), { hideEmpty: true }),
            ...(funds && funds.fundings && funds.fundings.length ? [section('Money put into the investment', [col('Date', 'date'), col('Reference'), col('Amount', 'money')],
                funds.fundings.map((f) => [day(f.value_date || f.date), f.reference_code || '', num(f.amount)]), { money: true })] : []),
            section('Approvals and changes', [col('Asked on', 'time'), col('What'), col('Asked by'), col('Reason'), col('Decision'), col('Decided by')],
                [...(changes || [])].reverse().map((c) => [c.requested_at,
                    { ADOPT: 'New goal', CANCEL: 'Cancellation', EDIT: `Change: ${((c.effect && c.effect.changes) || []).map((x) => x.label).join(', ')}` }[c.kind], c.requested_by_name, c.reason || '',
                    `${words(c.status)}${c.decision_note ? `: ${c.decision_note}` : ''}`, c.decided_by_name || '']), { hideEmpty: true }),
        ],
        checks: [
            check('Collected: the goal\'s total against its months', collected, g.months.reduce((s, m) => s + num(m.actual_monthly), 0), cur),
            check('Months: their targets against the goal\'s target', target, g.months.reduce((s, m) => s + num(m.expected_monthly), 0), cur),
            check('Collected: the goal\'s total against what the members gave', collected, mp.reduce((s, m) => s + num(m.contributed), 0), cur),
        ],
        tx: payments.map((p) => p.transaction_id), people: [g.created_by],
    };
};

// ------------------------------------------------------------
// INVESTMENT (standard, bond, treasury bill)
// ------------------------------------------------------------
const TYPE = { STANDARD: 'Ordinary investment', BOND: 'Bond', TREASURY_BILL: 'Treasury bill' };
const buildInvestment = async (id, user) => {
    const c = require('../controllers/investmentsController');
    const i = await answerOf(c.getInvestmentById, { id }, user);
    const ledger = await answerOf(c.getInvestmentLedger, { id }, user);
    const cur = i.currency_code;
    const ended = KINDS.INVESTMENT.ended.includes(i.status);
    const by = ended ? await endedBy('investments', id, i.status) : {};
    const end = ended ? day(i.actual_end_date) || day(by.created_at) : null;
    const rec = (await require('./recordChecksService').getRecordChecks()).investments.find((x) => Number(x.id) === Number(id));
    const taxes = (await query(`
        SELECT s.*, s.deduction_date::text AS on_date, cc.code AS currency_code FROM tax_at_source s JOIN currencies cc ON cc.id = s.currency_id
        WHERE  s.investment_id = $1 ORDER BY s.deduction_date, s.id`, [id])).rows;
    const goals = (await query(`
        SELECT g.title, r.reference_code, g.status, g.target_amount, cc.code AS currency_code FROM capital_goals g
        JOIN references_registry r ON r.id = g.reference_id JOIN currencies cc ON cc.id = g.currency_id WHERE g.investment_id = $1 ORDER BY g.id`, [id])).rows;
    const spent = r2(i.actual_expenditure);
    const back = r2(i.total_returns);
    // What the price or face value repaid adds to the income (the pages count
    // only the income), and the cash itself: all money in less all money out.
    const principal = r2((i.returns || []).filter((x) => !x.is_reversed).reduce((s, x) => s + num(x.amount), 0) - back);
    const standing = ledger.transactions.filter((x) => !x.is_reversal && !x.is_reversed);
    const net = r2(standing.reduce((s, x) => s + (/CREDIT/.test(x.transaction_type) ? num(x.amount) : -num(x.amount)), 0));
    const t = ledger.totals;
    const secur = i.investment_type !== 'STANDARD';
    const COST = { CAPITAL: 'Buying / expanding', OPERATING: 'Running costs', MAINTENANCE: 'Maintenance' };
    const KIND = { FUNDING: 'Funding', RETURN: 'Return', EXPENSE: 'Expense', INFLOW: 'Money in', TAX: 'Tax', OTHER: 'Other' };
    return {
        reference: i.reference_code, public_id: i.public_id, name: i.name, status: i.status, currency: cur, description: i.description,
        ended_on: end, ended_by: i.termination_approved_by_name && i.status === 'TERMINATED' ? i.termination_approved_by_name : by.who || null,
        end_reason: i.status === 'TERMINATED' ? i.termination_reason : i.status === 'COMPLETED' && secur ? 'It reached maturity.' : null,
        facts: [
            ['Type', TYPE[i.investment_type] || words(i.investment_type)], ['Category', i.category_trail || i.category_name], ['Paid from and returned to', i.funding_account_name],
            ['Responsible', i.responsible_name], ['Recorded by', i.created_by_name], ['Recorded on', day(i.created_at), 'date'], ['Approved by', i.approved_by_name], ['Approved on', day(i.approved_at), 'date'],
            ['Start date', day(i.start_date), 'date'], [secur ? 'Maturity' : 'Planned end', day(i.expected_end_date), 'date'], ['Actual end', day(i.actual_end_date), 'date'],
            ...(secur ? [['Face value', num(i.face_value), 'money'], ['Price paid', i.settlement_value === null ? null : num(i.settlement_value), 'money']] : []),
            ...(i.investment_type === 'BOND' ? [['Coupon rate a year', `${num(i.coupon_rate)}%, paid ${words(i.coupon_frequency).toLowerCase()}`], ['Term', i.bond_term_years ? `${i.bond_term_years} years` : null]] : []),
            ...(secur ? [['Tax withheld', `${num(i.tax_withholding_rate)}%`]] : []),
        ],
        figures: [
            { label: 'Planned budget', value: r2(i.planned_budget), type: 'money' }, { label: 'Spent on it', value: spent, type: 'money' },
            { label: 'Income', value: back, type: 'money' }, ...(principal > 0.004 ? [{ label: 'Price or face value repaid', value: principal, type: 'money' }] : []),
            { label: net >= 0 ? 'Result in cash: gain' : ended ? 'Result in cash: loss' : 'Cash still out', value: Math.abs(net), type: 'money', tone: net >= 0 ? 'good' : ended ? 'bad' : undefined },
            ...(num(i.supplementary_budget) > 0 ? [{ label: 'Spent above the budget', value: r2(i.supplementary_budget), type: 'money', tone: 'bad' }] : []),
        ],
        sections: [
            section('What the money was for', [col('Purpose'), col('Amount', 'money')],
                [['Buying / expanding', t.capital], ['Not classified yet (counted as buying)', t.unclassified], ['Running costs', t.operating], ['Maintenance and repairs', t.maintenance], ['Tax', t.tax], ['Returns received', t.returns], ['Other money in', t.inflows]].filter((x) => x[1] !== 0),
                { money: true, hideEmpty: true, note: 'Reversed entries are left out. Every entry is counted once, so "Result in cash" is all money in less all money out.' }),
            section('Every money entry', [col('Date', 'date'), col('Reference'), col('Kind'), col('What'), col('Purpose'), col('In', 'money'), col('Out', 'money')],
                [...ledger.transactions].reverse().map((x) => [x.value_date, x.reference_code, KIND[x.kind] || words(x.kind), `${x.description || ''}${x.is_reversed ? ' (reversed)' : ''}`, COST[x.cost_type] || '',
                    /CREDIT/.test(x.transaction_type) ? x.amount : null, /DEBIT/.test(x.transaction_type) ? x.amount : null]), { money: true, empty: 'No money has moved.' }),
            section('Coupons', [col('No.', 'num'), col('Due', 'date'), col('Gross', 'money'), col('Tax', 'money'), col('Net', 'money'), col('Status'), col('Paid', 'date')],
                (i.coupons || []).map((b) => [b.coupon_number, day(b.due_date), num(b.actual_gross_amount ?? b.gross_amount), num(b.actual_tax_amount ?? b.tax_amount), num(b.actual_net_amount ?? b.net_amount), words(b.status), day(b.paid_at)]), { money: true, hideEmpty: true }),
            section('Returns', [col('Date', 'date'), col('Reference'), col('Type'), col('Amount', 'money'), col('Recorded by'), col('Notes')],
                (i.returns || []).map((x) => [day(x.return_date), x.return_reference, words(x.return_type), num(x.amount), x.recorded_by_name, `${x.notes || ''}${x.is_reversed ? ' (reversed, not counted)' : ''}`]), { money: true, hideEmpty: true }),
            section('Taxes', [col('Date', 'date'), col('Gross', 'money'), col('Rate', 'pct'), col('Tax', 'money'), col('Currency'), col('Treatment'), col('Certificate'), col('Status')],
                taxes.map((x) => [x.on_date, num(x.gross_amount), num(x.rate), num(x.tax_amount), x.currency_code, words(x.treatment), x.certificate_number || 'not received', words(x.status)]), { money: true, hideEmpty: true }),
            section('Projects inside it', [col('Reference'), col('Project'), col('Budget', 'money'), col('Spent', 'money'), col('Status'), col('Milestones')],
                (i.projects || []).map((p) => [p.project_reference, p.name, num(p.planned_budget), num(p.actual_expenditure), words(p.status), `${p.completed_milestones} of ${p.total_milestones}`]), { money: true, hideEmpty: true }),
            section('Capital goals raising money for it', [col('Reference'), col('Goal'), col('Target', 'money'), col('Currency'), col('Status')],
                goals.map((g) => [g.reference_code, g.title, num(g.target_amount), g.currency_code, words(g.status)]), { hideEmpty: true }),
            ...(i.termination_requested_at ? [section('Termination', [col('Step'), col('Who'), col('When', 'date')], [
                ['Asked for', i.termination_requested_by_name, i.termination_requested_at], ['Records confirmed', i.records_confirmed_by_name || '', i.records_confirmed_at], ['Approved', i.termination_approved_by_name || '', i.termination_approved_at]],
            { note: i.termination_report || `Reason: ${i.termination_reason || 'not stated'}` })] : []),
        ],
        checks: rec ? [check('Spent: the kept total against its entries', rec.stored_spent, rec.expected_spent, cur), check('Income: the kept total against its entries', rec.stored_returns, rec.expected_returns, cur)] : [],
        tx: ledger.transactions.map((x) => x.id), people: [i.created_by, i.responsible_user_id],
    };
};

// ------------------------------------------------------------
// MONEY MARKET FUND
// ------------------------------------------------------------
const buildMmf = async (id, user) => {
    const m = await answerOf(require('../controllers/mmfController').getMmfById, { id }, user);
    const cur = m.currency_code;
    const ended = m.status === 'CLOSED';
    const by = ended ? await endedBy('mmf_accounts', id, 'CLOSED') : {};
    const rec = (await require('./recordChecksService').getRecordChecks()).funds.find((x) => Number(x.id) === Number(id));
    const ENTRY = { TOPUP: 'Money put in', WITHDRAWAL: 'Withdrawn', INTEREST: 'Interest', MANAGEMENT_FEE: 'Management fee' };
    let bal = 0;
    const list = (m.transactions || []).map((x) => {
        const plus = ['TOPUP', 'INTEREST'].includes(x.entry_type);
        if (!x.is_reversed) bal = r2(bal + (plus ? num(x.amount) : -num(x.amount)));
        return [day(x.entry_date), x.reference_code, ENTRY[x.entry_type] || words(x.entry_type), `${x.description || x.interest_period || ''}${x.is_reversed ? ' (reversed, not counted)' : ''}`, plus ? num(x.amount) : null, plus ? null : num(x.amount), bal];
    });
    const net = r2(num(m.total_interest) - num(m.total_management_fees));
    const tx = (await query('SELECT transaction_id FROM mmf_transactions WHERE mmf_account_id = $1 AND transaction_id IS NOT NULL', [id]).catch(() => ({ rows: [] }))).rows;
    return {
        reference: m.reference_code, public_id: m.public_id, name: m.name, status: m.status, currency: cur, description: m.description,
        ended_on: ended ? day(m.closed_date) : null, ended_by: by.who || null, end_reason: ended ? 'Everything was withdrawn and the fund was closed.' : null,
        facts: [['Provider', m.provider], ['Held through', m.parent_account_name], ['Opened', day(m.opened_date), 'date'], ['Closed', day(m.closed_date), 'date'], ['Recorded by', m.created_by_name], ['Recorded on', day(m.created_at), 'date']],
        figures: [
            { label: 'Put in', value: r2(m.total_principal_in), type: 'money' }, { label: 'Withdrawn', value: r2(m.total_withdrawn), type: 'money' },
            { label: 'Interest', value: r2(m.total_interest), type: 'money' }, { label: 'Management fees', value: r2(m.total_management_fees), type: 'money' },
            { label: 'Earned after fees', value: net, type: 'money', tone: net >= 0 ? 'good' : 'bad' }, { label: 'Balance', value: r2(m.current_balance), type: 'money' },
        ],
        sections: [section('Every entry', [col('Date', 'date'), col('Reference'), col('Kind'), col('What'), col('In', 'money'), col('Out', 'money'), col('Balance', 'money')], list, { money: true, empty: 'No entries.' })],
        checks: rec ? [check('Balance: the kept figure against its entries', rec.stored_balance, rec.expected_balance, cur)] : [],
        tx: tx.map((x) => x.transaction_id), people: [m.created_by],
    };
};

const BUILD = { PROJECT: buildProject, CAPITAL_GOAL: buildGoal, INVESTMENT: buildInvestment, MMF: buildMmf };

const fingerprint = (d) => crypto.createHash('sha256').update(JSON.stringify([d.status, d.figures.filter((f) => f.type === 'money').map((f) => f.value), d.sections.filter((s) => s.money).map((s) => s.rows)])).digest('hex');

const build = async (kind, id, user) => {
    const k = KINDS[kind];
    if (!k) throw createError.notFound('Unknown kind of record');
    const d = await BUILD[kind](Number(id), user);
    d.fingerprint = fingerprint(d);
    d.sections = [...d.sections, ...(await commonSections(k.table, Number(id), d.tx))].filter((s) => !(s.hideEmpty && !s.rows.length));
    const people = d.people.filter(Boolean);
    delete d.tx; delete d.people;
    return {
        doc_kind: DOC_TYPE, kind, kind_label: k.label, record_id: Number(id), path: `${k.path}/${id}`,
        ended: k.ended.includes(d.status), status_label: words(d.status), prepared_at: new Date().toISOString(), people, ...d,
    };
};

// ------------------------------------------------------------
// KEEPING IT IN DOCUMENTS
// ------------------------------------------------------------
let tableReady = false;
const ready = async () => {
    if (!tableReady) tableReady = (await query(`SELECT to_regclass('public.lifecycle_reports') IS NOT NULL AS ok`)).rows[0].ok;
    return tableReady;
};

const putAside = async (client, report, { reason, userId, replacedBy = null }) => {
    await client.query('UPDATE lifecycle_reports SET superseded_at = NOW(), superseded_reason = $2 WHERE id = $1', [report.id, reason]);
    await client.query(`
        UPDATE documents SET unused_kind = 'REPLACED', unused_status = 'CONFIRMED', unused_reason = $2, unused_replaced_by = $3, unused_by = $4, unused_at = NOW(),
               unused_from_status = status, status = 'SUPERSEDED'
        WHERE  id = $1 AND unused_status IS NULL`, [report.document_id, reason, replacedBy, userId]);
};

// ------------------------------------------------------------
// THE DIRECTOR'S SIGNATURE (v1.98.3)
// ------------------------------------------------------------
const askForSignature = (client, documentId) => client.query(`
    INSERT INTO document_signatures (target_type, target_id, required_role_id)
    SELECT 'DOCUMENT', $1, id FROM roles WHERE name = 'Director'
    ON CONFLICT (target_type, target_id, required_role_id) WHERE required_role_id IS NOT NULL DO NOTHING`, [documentId]);

const directors = async () => (await query(`
    SELECT DISTINCT u.id, u.first_name, u.email FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
    JOIN roles r ON r.id = ur.role_id AND r.name = 'Director' WHERE u.is_active ORDER BY u.id`)).rows;

const htmlText = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// One message for one documentation, one message for many (the first night).
const tellDirectors = async (items) => {
    if (!items.length) return;
    const one = items.length === 1 ? items[0] : null;
    const title = one ? `Your signature: ${one.title}`.slice(0, 200) : `${items.length} final documentations wait for a Director's signature`;
    const names = items.slice(0, 15).map((i) => i.title);
    await notifyMany(await directors(), 'DOCUMENT_SIGNATURE_REQUESTED', (p) => ({
        title,
        body: one ? `${one.reference_code}: read it and sign it under Documents › Pending My Signature. One Director's signature is enough.` : 'One Director signs each of them, under Documents › Pending My Signature.',
        link: '/documents?tab=pending-signatures',
        module: 'DOCUMENTS', recordType: 'documents', recordId: one ? one.document_id : null,
        email: { subject: title, html: `<p>Dear ${htmlText(p.first_name)},</p><p>One Director signs each final documentation. Waiting now:</p><ul>${names.map((n) => `<li>${htmlText(n)}</li>`).join('')}</ul>${items.length > 15 ? `<p>and ${items.length - 15} more.</p>` : ''}<p>Please sign in to read and sign.</p>` },
    }));
};

// Mondays: everything filed at least two days ago and still not signed.
const remindDirectors = async () => {
    if (!(await ready())) return 0;
    const rows = (await query(`
        SELECT d.id AS document_id, d.title, r.reference_code FROM lifecycle_reports l JOIN documents d ON d.id = l.document_id JOIN references_registry r ON r.id = d.reference_id
        JOIN   document_signatures s ON s.target_type = 'DOCUMENT' AND s.target_id = d.id AND s.status = 'PENDING'
        WHERE  l.stage = 'FINAL' AND l.superseded_at IS NULL AND d.status = 'FINAL' AND l.prepared_at < NOW() - INTERVAL '2 days' ORDER BY l.id`)).rows;
    await tellDirectors(rows);
    return rows.length;
};

// Before a Director signs: still the one in force, and its figures still true.
// Holds the record's lock until the signature is saved.
const assertMaySign = async (client, documentId) => {
    const l = (await client.query('SELECT * FROM lifecycle_reports WHERE document_id = $1', [documentId])).rows[0];
    if (!l || l.stage !== 'FINAL') throw createError.badRequest('Only a final documentation is signed.');
    await lockRecord(client, l.record_kind, l.record_id);
    const live = await liveFinal(client, l.record_kind, l.record_id);
    if (!live || live.id !== l.id) throw createError.badRequest('This final documentation is no longer the one in force, so it cannot be signed.');
    const now = await build(l.record_kind, l.record_id);
    if (now.status !== l.status_then || now.fingerprint !== l.fingerprint) {
        throw createError.badRequest('Figures have changed since this documentation was filed, so it cannot be signed. Whoever manages the record files a new final one on its page first.');
    }
};

const save = async (client, d, { stage, userId, note }) => {
    const categoryId = await getOrCreateCategory(client, { ...CATEGORY, createdBy: userId });
    const { referenceId, referenceCode } = await generateReference(client, MODULE_CODES.DOCUMENT, 'LIFE', 'DOCUMENT', userId);
    const { people, fingerprint: print, ...snapshot } = d;
    const title = `${stage === 'FINAL' ? 'Final documentation' : 'Documentation'} — ${d.kind_label} ${d.reference} — ${d.name}`.slice(0, 250);
    const doc = await client.query(`
        INSERT INTO documents (reference_id, category_id, title, document_type, source, template_data, version, related_record_type, related_record_id,
                               status, created_by, approved_by, approved_at, fully_signed, fully_signed_at)
        VALUES ($1, $2, $3, '${DOC_TYPE}', 'SYSTEM_GENERATED', $4, 1, $5, $6, 'FINAL', $7, ${stage === 'FINAL' ? 'NULL, NULL, FALSE, NULL' : '$7, NOW(), TRUE, NOW()'}) RETURNING id`,
    [referenceId, categoryId, title, JSON.stringify({ ...snapshot, stage, note: note || null, document_reference: referenceCode }), KINDS[d.kind].table, d.record_id, userId]);
    await linkReferenceToRecord(client, referenceId, doc.rows[0].id);
    if (stage === 'FINAL') await askForSignature(client, doc.rows[0].id);
    const r = await client.query(`
        INSERT INTO lifecycle_reports (record_kind, record_id, stage, document_id, status_then, ended_on, fingerprint, note, prepared_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`, [d.kind, d.record_id, stage, doc.rows[0].id, d.status, d.ended_on, print, note || null, userId]);
    await logAction(userId, ACTIONS.LIFECYCLE_REPORT_FILED, MODULES.DOCUMENTS, {
        recordType: KINDS[d.kind].table, recordId: d.record_id, newValues: { document_id: doc.rows[0].id, stage },
        description: `${stage === 'FINAL' ? 'Final documentation' : 'Copy of the documentation'} filed: ${referenceCode} — ${d.kind_label} ${d.reference} — ${d.name}`, client,
    });
    return { id: r.rows[0].id, document_id: doc.rows[0].id, reference_code: referenceCode, title };
};

const lockRecord = (client, kind, id) => client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`lifecycle:${kind}:${id}`]);
const liveFinal = async (client, kind, id) => (await client.query(
    `SELECT * FROM lifecycle_reports WHERE record_kind = $1 AND record_id = $2 AND stage = 'FINAL' AND superseded_at IS NULL`, [kind, id])).rows[0] || null;

const statusOf = async (client, kind, id) => {
    const r = (await client.query(`SELECT status FROM ${KINDS[kind].table} WHERE id = $1`, [id])).rows[0];
    return r ? r.status : null;
};

// Whoever the system files on behalf of when nobody acted (the nightly run)
const fallbackUser = async () => (await query(`
    SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id AND r.name = 'Admin'
    WHERE u.is_active ORDER BY u.id LIMIT 1`)).rows[0]?.id || null;

let running = null;
let again = null;
const doSync = async (userId) => {
    if (!(await ready())) return { filed: 0, put_aside: 0, failed: 0 };
    const out = { filed: 0, put_aside: 0, failed: 0 };
    const actor = userId || (await fallbackUser());
    if (!actor) return out;
    const toSign = [];
    // final ones filed before v1.98.3 have nobody to sign them yet
    const unasked = (await query(`
        SELECT l.document_id, d.title, r.reference_code FROM lifecycle_reports l JOIN documents d ON d.id = l.document_id JOIN references_registry r ON r.id = d.reference_id
        WHERE  l.stage = 'FINAL' AND l.superseded_at IS NULL AND d.status = 'FINAL' AND EXISTS (SELECT 1 FROM roles WHERE name = 'Director')
        AND    NOT EXISTS (SELECT 1 FROM document_signatures s WHERE s.target_type = 'DOCUMENT' AND s.target_id = d.id)`)).rows;
    for (const x of unasked) {
        await withTransaction(async (client) => {
            await askForSignature(client, x.document_id);
            await client.query('UPDATE documents SET fully_signed = FALSE, fully_signed_at = NULL, approved_by = NULL, approved_at = NULL WHERE id = $1', [x.document_id]);
        });
        toSign.push(x);
    }
    for (const [kind, k] of Object.entries(KINDS)) {
        // opened again after its final documentation: that one no longer stands
        const reopened = (await query(`
            SELECT l.id, l.record_id FROM lifecycle_reports l LEFT JOIN ${k.table} x ON x.id = l.record_id
            WHERE  l.record_kind = $1 AND l.stage = 'FINAL' AND l.superseded_at IS NULL AND (x.id IS NULL OR x.status <> ALL($2::text[]) OR x.status <> l.status_then)`, [kind, k.ended])).rows;
        for (const o of reopened) {
            try {
                await withTransaction(async (client) => {
                    await lockRecord(client, kind, o.record_id);
                    const live = await liveFinal(client, kind, o.record_id);
                    const now = await statusOf(client, kind, o.record_id);
                    if (!live || now === live.status_then) return;
                    await putAside(client, live, { reason: `The ${k.label.toLowerCase()} was opened again or its status changed on ${todayStr()}. A new final documentation follows when it ends.`, userId: actor });
                    out.put_aside += 1;
                });
            } catch (e) { out.failed += 1; logger.error('Lifecycle documentation: could not put one aside', { kind, id: o.record_id, error: e.message }); }
        }
        const due = (await query(`
            SELECT x.id FROM ${k.table} x WHERE x.status = ANY($2::text[])
            AND NOT EXISTS (SELECT 1 FROM lifecycle_reports l WHERE l.record_kind = $1 AND l.record_id = x.id AND l.stage = 'FINAL' AND l.superseded_at IS NULL)
            ORDER BY x.id LIMIT 200`, [kind, k.ended])).rows;
        for (const x of due) {
            try {
                const d = await build(kind, x.id);
                const saved = await withTransaction(async (client) => {
                    await lockRecord(client, kind, x.id);
                    if (await liveFinal(client, kind, x.id)) return null;
                    if ((await statusOf(client, kind, x.id)) !== d.status) return null;
                    return save(client, d, { stage: 'FINAL', userId: actor });
                });
                if (!saved) continue;
                out.filed += 1;
                toSign.push(saved);
                if (userId && daysBetween(d.ended_on, todayStr()) <= 7) { // someone just ended it: tell the people it concerns
                    for (const uid of new Set([...d.people, userId])) {
                        notify({
                            userId: uid, type: 'LIFECYCLE_REPORT_FILED', title: `Final documentation ready: ${d.name}`,
                            body: `The ${d.kind_label.toLowerCase()} ${d.reference} is ${d.status_label.toLowerCase()}. Its final documentation (${saved.reference_code}) is on its page and waits for a Director's signature.`,
                            link: d.path, module: 'DOCUMENTS', recordType: 'documents', recordId: saved.document_id,
                        });
                    }
                }
            } catch (e) { out.failed += 1; logger.error('Lifecycle documentation: could not file one', { kind, id: x.id, error: e.message }); }
        }
    }
    await tellDirectors(toSign).catch((e) => logger.error('Lifecycle documentation: Directors not told', { error: e.message }));
    return out;
};
// One run at a time; a change that comes meanwhile gets one more run after it.
const sync = (userId = null) => {
    if (running) {
        if (!again) again = running.then(() => { again = null; return sync(userId); });
        return again;
    }
    running = doSync(userId).catch((e) => { logger.error('Lifecycle documentation failed', { error: e.message }); return { filed: 0, put_aside: 0, failed: 1 }; }).finally(() => { running = null; });
    return running;
};

const list = async (kind, id) => {
    if (!(await ready())) return [];
    return (await query(`
        SELECT l.id, l.stage, l.status_then, l.ended_on::text AS ended_on, l.note, l.prepared_at, l.superseded_at, l.superseded_reason, l.fingerprint, l.document_id,
               r.reference_code, u.first_name || ' ' || u.last_name AS prepared_by_name,
               s.status AS signature_status, s.signed_at, su.first_name || ' ' || su.last_name AS signed_by_name
        FROM   lifecycle_reports l JOIN documents d ON d.id = l.document_id JOIN references_registry r ON r.id = d.reference_id
        LEFT JOIN users u ON u.id = l.prepared_by
        LEFT JOIN LATERAL (SELECT status, signed_at, signed_by FROM document_signatures WHERE target_type = 'DOCUMENT' AND target_id = d.id ORDER BY id LIMIT 1) s ON l.stage = 'FINAL'
        LEFT JOIN users su ON su.id = s.signed_by
        WHERE  l.record_kind = $1 AND l.record_id = $2 ORDER BY l.id DESC`, [kind, id])).rows;
};

const getFiled = async (kind, id, reportId) => {
    const r = (await query(`
        SELECT d.id AS document_id, l.stage, d.template_data, d.title, d.unused_status, r.reference_code, r.public_id FROM lifecycle_reports l JOIN documents d ON d.id = l.document_id
        JOIN references_registry r ON r.id = d.reference_id WHERE l.id = $1 AND l.record_kind = $2 AND l.record_id = $3`, [reportId, kind, id])).rows[0];
    if (!r) throw createError.notFound('This documentation was not found');
    r.signatures = await require('./signatureService').getSignatureStatus('DOCUMENT', r.document_id);
    r.stamps = await require('./stampService').getAppliedStamps('DOCUMENT', r.document_id);
    return r;
};

const fileCopy = async (kind, id, { note, user }) => {
    if (!(await ready())) throw createError.badRequest('Run the database updater (v1.98.2) first.');
    const d = await build(kind, id, user);
    const reason = String(note || '').trim();
    const out = await withTransaction(async (client) => {
        await lockRecord(client, kind, id);
        if (!d.ended) return { ...(await save(client, d, { stage: 'COPY', userId: user.id, note: reason })), stage: 'COPY' };
        const live = await liveFinal(client, kind, id);
        if (live && live.fingerprint === d.fingerprint) throw createError.badRequest('The final documentation is filed already, and no figure has changed since.');
        if (live && reason.length < 5) throw createError.badRequest('Give the reason for a new final documentation (at least 5 characters).');
        if (live) await client.query(`UPDATE lifecycle_reports SET superseded_at = NOW(), superseded_reason = $2 WHERE id = $1`, [live.id, reason]);
        const saved = await save(client, d, { stage: 'FINAL', userId: user.id, note: reason });
        if (live) await putAside(client, live, { reason: `A new final documentation was filed: ${reason}`, userId: user.id, replacedBy: saved.document_id });
        return { ...saved, stage: 'FINAL' };
    });
    if (out.stage === 'FINAL') tellDirectors([out]).catch((e) => logger.error('Lifecycle documentation: Directors not told', { error: e.message }));
    return out;
};

module.exports = { KINDS, build, sync, list, getFiled, fileCopy, ready, assertMaySign, remindDirectors };
