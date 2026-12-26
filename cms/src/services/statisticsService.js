// ============================================================
// STATISTICS (v1.99.0) — /statistics
//
// Requested 23 Dec 2026: "statistically validate the company throughout
// all items' quantifiable features". Screens approved 26 Dec 2026.
// Decided:
//   • Company figures and one's own for everyone; member by member for
//     the Directors, the Treasury and the Secretary (and the Admin).
//   • No score and no ranking of people.
//   • Months and financial years; UGX and EUR side by side.
//   • No yearly growth rate before there are 12 months of valuations.
//   • Low collection raises no warning; it is only noted on the goal.
//
// ONE PLACE PER FIGURE. Each figure is worked out once, here, from the
// same functions that fill the other pages: the balance sheet and income
// statement (glService), the value of a share (shareCapitalService), the
// goal's progress (capitalGoalsController), what is held in investments
// (investmentsController). Nothing is kept and shown later: an answer is
// remembered only while no record behind it has changed (`stamp`), so a
// figure here never differs from the page it comes from.
//
// Money: { ugx, eur }. EUR is the presentation currency at the rate of
// the day the figure is for.
// ============================================================

const { query } = require('../config/database');
const { createError } = require('../utils/errors');
const glService = require('./glService');
const fxService = require('./fxService');
const shareCapital = require('./shareCapitalService');
const calls = require('./capitalGoalCallService');
const budget = require('./budgetService');

const db = { query };
const OFFICERS = ['Director', 'Treasurer', 'Assistant Treasurer', 'Secretary', 'Assistant Secretary', 'Admin'];
const isOfficer = (user) => (user?.roles || []).some((r) => OFFICERS.includes(r));
const num = (v) => (v === null || v === undefined || v === '' ? 0 : parseFloat(v));
const r2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const pct = (a, b, dp = 1) => (b > 0 ? Math.round((a / b) * 100 * 10 ** dp) / 10 ** dp : null);
const today = () => fxService.todayStr();
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);
const monthEnd = (p) => { const [y, m] = p.split('-').map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
const nextMonth = (p, n = 1) => { const [y, m] = p.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const monthsFromTo = (a, b) => { const out = []; for (let p = a; p <= b && out.length < 600; p = nextMonth(p)) out.push(p); return out; };

let seen = false;
const ready = async () => { if (!seen) seen = (await query(`SELECT to_regclass('public.statistics_rules') IS NOT NULL AS ok`)).rows[0].ok; return seen; };

// ------------------------------------------------------------
// REMEMBERED ONLY WHILE NOTHING CHANGED
// Every change to a row gives it a new xmin, so this short text changes
// whenever any record behind the figures does.
// ------------------------------------------------------------
const BEHIND = ['transactions', 'transfers', 'accounts', 'primary_account_floor_limits', 'side_fund_config', 'deposit_balances', 'currency_exchange_rates', 'fx_revaluation_runs', 'fx_fixed_rate_periods',
    'share_allotments', 'member_capital_credit_entries', 'shareholder_contributions', 'investments', 'investment_funding', 'investment_transactions', 'investment_returns', 'bond_coupons', 'mmf_accounts', 'mmf_transactions',
    'projects', 'project_spending', 'tax_at_source', 'tax_years', 'tax_payments', 'tax_rates', 'wht_withholdings', 'wht_remittances', 'grants', 'grant_tranches', 'grant_conditions', 'loans_given', 'loans_received', 'savings_balances', 'meeting_resolutions', 'legal_deadlines', 'service_fee_advances', 'service_fee_advance_recoveries', 'dividends', 'dividend_distributions',
    'capital_goals', 'capital_goal_monthly_calls', 'capital_goal_pledges', 'capital_goal_pledge_payments', 'capital_goal_payment_applications', 'capital_goal_payment_claims', 'capital_goal_reserve_requests', 'capital_call_fine_settings',
    'fines', 'requisitions', 'user_roles', 'company_meetings', 'meeting_attendance', 'budgets', 'budget_versions', 'budget_lines', 'statistics_benchmarks', 'gl_inflow_type_mapping', 'gl_accounts', 'categories', 'company_settings', 'share_capital_settings'];
let stampSql = null;
const stamp = async () => {
    if (!stampSql) {
        const have = (await query(`SELECT relname FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace AND relname = ANY($1::text[]) ORDER BY 1`, [BEHIND])).rows.map((r) => r.relname);
        stampSql = `SELECT md5(string_agg(s, '|')) AS s FROM (${have.map((t) => `SELECT '${t}' || COUNT(*) || ':' || COALESCE(SUM(hashtext(t.xmin::text || t.ctid::text)::bigint), 0) AS s FROM ${t} t`).join(' UNION ALL ')}) x`;
    }
    return `${today()}|${(await query(stampSql)).rows[0].s}`;
};
let memory = { stamp: null, map: new Map() };
const remember = async (key, work, known = null) => {
    const s = known || await stamp();
    if (memory.stamp !== s) memory = { stamp: s, map: new Map() };
    const here = memory;
    if (!here.map.has(key)) {
        const p = work();
        here.map.set(key, p);
        p.catch(() => here.map.delete(key));
    }
    return here.map.get(key);
};

// ------------------------------------------------------------
// THE STRETCH OF TIME: month | fy (a financial year) | all
// ------------------------------------------------------------
const readRange = async ({ range = 'fy', year = null } = {}) => {
    const t = today();
    const current = await budget.currentEndYear();
    const first = (await query(`SELECT MIN(d)::text AS d FROM (SELECT MIN(value_date) AS d FROM transactions UNION ALL SELECT MIN(contribution_date) FROM shareholder_contributions WHERE status = 'APPROVED') x`)).rows[0].d || t;
    let from; let to; let label; let endYear = null;
    if (range === 'month') { from = `${t.slice(0, 7)}-01`; to = t; label = new Date(`${from}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
    else if (range === 'all') { from = `${first.slice(0, 7)}-01`; to = t; label = 'Since the start'; }
    else {
        endYear = Math.min(Number(year) || current, current);
        const y = await budget.yearOf(endYear);
        from = y.start; to = y.end < t ? y.end : t; label = `FY ${y.label}`;
    }
    const start = from < `${first.slice(0, 7)}-01` ? `${first.slice(0, 7)}-01` : from;
    return { range: ['month', 'all'].includes(range) ? range : 'fy', year: endYear, from, start: start > to ? from : start, to, label, months: monthsFromTo((start > to ? from : start).slice(0, 7), to.slice(0, 7)), first };
};
const years = async () => {
    const t = await readRange({ range: 'all' });
    const now = await budget.currentEndYear();
    const out = [];
    for (let e = now; e > now - 30; e--) { const y = await budget.yearOf(e); if (y.end < t.first) break; out.push({ end_year: e, label: y.label }); }
    return out;
};

// ------------------------------------------------------------
// MONEY IN UGX AND EUR
// ------------------------------------------------------------
const fxContext = () => remember('fx', async () => {
    const c = await glService.getFunctionalContext();
    const P = c.settings.presentationCurrency && c.settings.presentationCurrency.id !== c.functionalCurrency.id ? c.settings.presentationCurrency : null;
    return {
        ...c, F: c.functionalCurrency, P,
        pair: (ugx, date = today()) => {
            if (ugx === null || ugx === undefined) return null;
            const rate = P ? c.rateOn(c.functionalCurrency.id, P.id, date) : null;
            return { ugx: r2(ugx), eur: rate === null ? null : r2(ugx * rate) };
        },
        toF: (amount, currencyId, date = today()) => { const rate = currencyId === c.functionalCurrency.id ? 1 : c.rateOn(currencyId, c.functionalCurrency.id, date); return rate === null ? null : num(amount) * rate; },
        convert: (amount, from, to, date = today()) => { const rate = from === to ? 1 : c.rateOn(from, to, date); return rate === null ? null : num(amount) * rate; },
        rate: P ? c.rateOn(P.id, c.functionalCurrency.id, today()) : null,
    };
});

// ------------------------------------------------------------
// THE VALUE OF A SHARE, AND WHAT MAKES IT
// ------------------------------------------------------------
const valueAt = (date) => remember(`value:${date}`, async () => {
    const bs = await glService.computeBalanceSheet({ asOfDate: date, basis: glService.BASIS.FUNCTIONAL });
    const b = bs.byCurrency[0];
    if (!b) return null;
    const nav = await shareCapital.computeNav(date);
    const f = await fxContext();
    const total = (rows, codes) => r2(rows.filter((r) => codes.includes(r.code)).reduce((s, r) => s + r.balance, 0));
    const cash = total(b.assets, ['1000', '1050']);
    const invested = total(b.assets, ['1300', '1400']);
    return {
        date, company: f.pair(nav.equityForShares, date), share: nav.navPerShare === null ? null : f.pair(nav.navPerShare, date), shares: nav.sharesInIssue,
        parts: [
            { label: 'Invested (money market funds and investments, as in the books)', ugx: invested },
            { label: 'Cash in all accounts', ugx: cash },
            { label: 'Other things the company owns or is owed', ugx: r2(b.totalAssets - cash - invested) },
            { label: 'What the company owes (members\' savings, deposits, side fund, loans, bills)', ugx: r2(-b.totalLiabilities) },
            { label: 'Members\' money still waiting for shares', ugx: r2(-nav.capitalPendingAllotment) },
        ].filter((p) => Math.abs(p.ugx) >= 0.005),
        equity: b, nav,
        rate_eur: f.P ? f.rateOn(f.P.id, f.F.id, date) : null,
    };
});
const valueSeries = async (R) => {
    const before = fxService.dayBefore(R.start);
    const dates = [before, ...R.months.slice(0, -1).map(monthEnd), R.to];
    const out = [];
    for (const d of dates) out.push(await valueAt(d));
    return out.filter(Boolean).map((v) => ({ date: v.date, share: v.share, company: v.company, shares: v.shares }));
};

// Why the company's value changed between two days: the difference of
// every income, cost and equity account of the ledger between them. Taken
// from both days (not from the Income Statement of the stretch), because
// the exchange differences of months not revalued yet are booked on the
// last day only: here each day carries its own.
const ledgerAt = (date) => remember(`ledger:${date}`, async () => {
    const tb = (await glService.computeTrialBalance({ asOfDate: date, basis: glService.BASIS.FUNCTIONAL })).byCurrency[0];
    const { accounts } = await glService.getChartOfAccounts();
    const taxCodes = new Set(accounts.filter((a) => a.statement_section === 'INCOME_TAX').map((a) => a.code));
    const out = { members: 0, income: 0, costs: 0, fx: 0, tax: 0, other: 0 };
    for (const r of tb ? tb.rows : []) {
        if (r.accountType === 'REVENUE') out[budget.FX_CODES.includes(r.code) ? 'fx' : 'income'] += r.balance;
        else if (r.accountType === 'EXPENSE') out[budget.FX_CODES.includes(r.code) ? 'fx' : taxCodes.has(r.code) ? 'tax' : 'costs'] -= r.balance;
        else if (r.accountType === 'EQUITY' && r.code !== '3020') out[['3000', '3010'].includes(r.code) ? 'members' : 'other'] += r.balance;
    }
    return out;
});
const valueChange = (R) => remember(`change:${R.start}:${R.to}`, async () => {
    const f = await fxContext();
    const first = fxService.dayBefore(R.start);
    const [before, after, a, b] = [await valueAt(first), await valueAt(R.to), await ledgerAt(first), await ledgerAt(R.to)];
    const steps = [['members', 'New shares paid by members'], ['income', 'Income'], ['costs', 'Running costs'], ['fx', 'Exchange differences'], ['tax', 'Income tax'], ['other', 'Dividends and other changes in equity']]
        .map(([key, label]) => ({ key, label, ugx: r2(b[key] - a[key]) }));
    return { from: before?.company || f.pair(0), to: after?.company || f.pair(0), change: r2((after?.company.ugx || 0) - (before?.company.ugx || 0)), steps: steps.filter((s) => Math.abs(s.ugx) >= 0.005) };
});

// ------------------------------------------------------------
// RUNNING COSTS (everything under Expenses in the Income Statement,
// without exchange differences)
// ------------------------------------------------------------
const costs = (R) => remember(`costs:${R.start}:${R.to}`, async () => {
    const f = await fxContext();
    const a = await budget.actuals(R.start, R.to);
    const by = Object.fromEntries(R.months.map((m) => [m, 0]));
    for (const row of a.rows.values()) if (row.nature === 'EXPENSE') for (const [m, x] of Object.entries(row.months)) by[m] = (by[m] || 0) + x;
    const months = R.months.map((m) => ({ month: m, ugx: r2(by[m]) }));
    return { months, total: f.pair(months.reduce((s, m) => s + m.ugx, 0), R.to) };
});
// A normal month: the middle one of the last six full months with costs.
const normalMonth = () => remember('normalMonth', async () => {
    const t = await readRange({ range: 'all' });
    const c = await costs(t);
    const full = c.months.filter((m) => m.month < today().slice(0, 7)).slice(-6).map((m) => m.ugx);
    const withCosts = full.filter((x) => x > 0.004);
    return { ugx: withCosts.length ? r2(median(withCosts)) : null, months: withCosts.length };
});

// ------------------------------------------------------------
// CASH ABOVE THE FLOOR — "available" as on the Accounts page, less what
// is approved and not yet paid and the security deposits of members
// ------------------------------------------------------------
const cash = () => remember('cash', async () => {
    const f = await fxContext();
    const acc = (await query(`
        SELECT a.id, a.name, a.account_type, a.currency_id, c.code AS currency_code, a.current_balance, COALESCE(s.current_balance, 0) AS side_fund,
               COALESCE((SELECT fl.floor_amount FROM primary_account_floor_limits fl WHERE fl.account_id = a.id AND fl.effective_to IS NULL ORDER BY fl.id DESC LIMIT 1), 0) AS floor
        FROM accounts a JOIN currencies c ON c.id = a.currency_id LEFT JOIN side_fund_config s ON s.parent_account_id = a.id AND s.is_active
        WHERE a.is_active AND a.account_type <> 'SAVINGS' ORDER BY (a.account_type = 'PRIMARY') DESC, a.id`)).rows;
    const accounts = acc.map((a) => {
        const available = r2(num(a.current_balance) - num(a.side_fund) - num(a.floor));
        return { id: a.id, name: a.name, type: a.account_type, currency_code: a.currency_code, balance: r2(a.current_balance), side_fund: r2(a.side_fund), floor: r2(a.floor), available, available_ugx: r2(f.toF(available, a.currency_id)) };
    });
    const approved = (await query(`SELECT currency_id, SUM(COALESCE(amount_approved, amount_requested)) AS t, COUNT(*)::int AS n FROM requisitions WHERE status = 'APPROVED' AND requisition_type = 'EXPENSE' GROUP BY 1`)).rows;
    const promised = r2(approved.reduce((s, a) => s + (f.toF(a.t, a.currency_id || f.F.id) || 0), 0));
    const dep = (await query(`SELECT COALESCE(SUM(balance), 0) AS t, (SELECT currency_id FROM accounts WHERE account_type = 'PRIMARY' ORDER BY id LIMIT 1) AS primary_id, (SELECT to_jsonb(d)->>'currency_id' FROM deposit_config d LIMIT 1) AS currency_id FROM deposit_balances`)).rows[0];
    const deposits = r2(f.toF(dep.t, Number(dep.currency_id) || dep.primary_id || f.F.id));
    const free = r2(accounts.reduce((s, a) => s + a.available_ugx, 0) - promised - deposits);
    const n = await normalMonth();
    return { accounts, promised, promised_count: approved.reduce((s, a) => s + a.n, 0), deposits, free: f.pair(free), normal_month: f.pair(n.ugx), months_of_costs: n.ugx && free > 0 ? Math.floor(free / n.ugx) : null };
});

// ------------------------------------------------------------
// CAPITAL GOALS: CALLED, COLLECTED, AND EACH MEMBER'S MONTHS
// ------------------------------------------------------------
const goalsInUse = () => remember('goals', async () => (await query(`
    SELECT g.*, g.start_date::text AS start_date, g.end_date::text AS end_date, g.effective_from::text AS effective_from, c.code AS currency_code, r.reference_code
    FROM capital_goals g JOIN currencies c ON c.id = g.currency_id JOIN references_registry r ON r.id = g.reference_id
    WHERE g.status IN ('ACTIVE', 'COMPLETED') OR (g.status = 'CANCELLED' AND g.cancelled_with_money)
    ORDER BY (g.status = 'ACTIVE') DESC, (g.goal_type = 'PRIMARY') DESC, g.start_date, g.id`)).rows);

// Money members gave to a goal, by member and month, in the goal's
// currency: the same three parts the goal's own page adds up.
const givenByMember = (goal) => remember(`given:${goal.id}`, async () => {
    const out = []; // { user_id, month, amount }
    const isCall = goal.goal_type !== null && goal.goal_type !== undefined;
    const own = (await calls.goalContributions(db, goal)) || [];
    if (!isCall) { for (const c of own) if (c.converted !== null) out.push({ user_id: c.user_id, month: c.period, amount: c.converted }); return out; }
    const historical = (m) => !!goal.effective_from && calls.isHistoricalPeriod(m, goal);
    for (const c of own) {
        const amount = historical(c.period) ? c.converted : c.unpledgedConverted;
        if (amount) out.push({ user_id: c.user_id, month: c.period, amount });
    }
    const apps = (await query(`
        SELECT p.user_id, mc.period AS month, SUM(a.amount) AS amount FROM capital_goal_payment_applications a
        JOIN capital_goal_monthly_calls mc ON mc.id = a.monthly_call_id JOIN capital_goal_pledge_payments pp ON pp.id = a.payment_id JOIN capital_goal_pledges p ON p.id = pp.pledge_id
        WHERE mc.capital_goal_id = $1 GROUP BY 1, 2`, [goal.id])).rows;
    for (const a of apps) if (!historical(a.month)) out.push({ user_id: a.user_id, month: a.month, amount: num(a.amount) });
    return out;
});
const progress = (goal) => remember(`progress:${goal.id}`, () => require('../controllers/capitalGoalsController').computeGoalProgress(goal, { withMonths: true }));

// Every pledge of the goals with the day it was paid, counted against its own deadline.
const pledgeRows = () => remember('pledges', async () => {
    const f = await fxContext();
    const E = f.P || f.F;
    const grace = Number((await calls.getFineSettings(db)).grace_days) || 0;
    const ids = (await goalsInUse()).map((g) => g.id);
    const rows = (await query(`
        SELECT p.id, p.user_id, p.iteration, p.status, p.currency_id, p.pledged_amount, p.amount_settled, mc.period AS month, mc.capital_goal_id AS goal_id,
               (CASE WHEN p.iteration = 2 THEN mc.iteration2_deadline ELSE mc.iteration1_deadline END)::text AS deadline,
               (SELECT MAX(COALESCE(sc.contribution_date, t.value_date, pp.approved_at::date))::text FROM capital_goal_pledge_payments pp
                  LEFT JOIN shareholder_contributions sc ON sc.id = pp.shareholder_contribution_id LEFT JOIN transactions t ON t.id = pp.transaction_id
                  WHERE pp.pledge_id = p.id AND COALESCE(pp.is_allocation, FALSE) = FALSE) AS paid_on
        FROM capital_goal_pledges p JOIN capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
        WHERE mc.capital_goal_id = ANY($1::int[]) AND p.status <> 'REJECTED' AND COALESCE(p.is_system_generated, FALSE) = FALSE`, [ids])).rows;
    const t = today();
    return { grace, rows: rows.map((p) => {
        const owed = ['FULFILLED', 'PARDONED'].includes(p.status) ? 0 : Math.max(0, num(p.pledged_amount) - num(p.amount_settled));
        const days = p.paid_on && p.deadline ? daysBetween(p.deadline, p.paid_on) : null;
        let state;
        if (p.status === 'PARDONED') state = 'PARDONED';
        else if (owed > 0.004) state = p.deadline && p.deadline < t ? 'UNPAID' : 'OPEN';
        else if (days === null) state = 'ON_TIME'; // paid from money given earlier
        else state = days <= 0 ? 'ON_TIME' : days <= grace ? 'GRACE' : 'LATE';
        return { ...p, owed, owed_eur: r2(f.convert(owed, p.currency_id, E.id, p.deadline && p.deadline < t ? p.deadline : t) || 0), days, state };
    }) };
});
const WORST = ['PARDONED', 'ON_TIME', 'GRACE', 'OPEN', 'LATE', 'UNPAID'];

const members = () => remember('members', async () => (await query(`
    SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.first_name,
           EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND r.name = 'Shareholder' WHERE ur.user_id = u.id AND ur.revoked_at IS NULL) AND u.is_active AS is_shareholder,
           COALESCE((SELECT SUM(shares) FROM share_allotments s WHERE s.user_id = u.id AND s.status = 'ACTIVE'), 0)::int AS shares
    FROM users u ORDER BY u.first_name, u.last_name, u.id`)).rows);

const pledging = (R) => remember(`pledging:${R.start}:${R.to}`, async () => {
    const f = await fxContext();
    const E = f.P || f.F;
    const inRange = new Set(R.months);
    const goals = await goalsInUse();
    const month = Object.fromEntries(R.months.map((m) => [m, { month: m, called: 0, collected: 0 }]));
    const given = new Map(); // user → { month → amount }
    for (const g of goals) {
        const rate = (m) => { const d = monthEnd(m) < today() ? monthEnd(m) : today(); return f.convert(1, g.currency_id, E.id, d) ?? 0; };
        const stop = g.cancelled_at ? new Date(g.cancelled_at).toISOString().slice(0, 7) : null;
        for (const m of (await progress(g)).months) {
            if (!inRange.has(m.month)) continue;
            // a goal cancelled later was called until then; one entered by mistake never was
            if (!g.entered_by_mistake && (!stop || m.month <= stop)) month[m.month].called += m.expected_monthly * rate(m.month);
            month[m.month].collected += m.actual_monthly * rate(m.month);
        }
        for (const x of await givenByMember(g)) {
            if (!inRange.has(x.month)) continue;
            if (!given.has(x.user_id)) given.set(x.user_id, {});
            const u = given.get(x.user_id); u[x.month] = (u[x.month] || 0) + x.amount * rate(x.month);
        }
    }
    const months = R.months.map((m) => ({ month: m, called: r2(month[m].called), collected: r2(month[m].collected) }));
    const { rows, grace } = await pledgeRows();
    const mine = rows.filter((p) => inRange.has(p.month));
    // one mark for each member and month: the least good of that month's pledges
    const marks = new Map();
    for (const p of mine) {
        const k = `${p.user_id}|${p.month}`;
        const old = marks.get(k);
        if (!old) marks.set(k, { user_id: p.user_id, month: p.month, state: p.state, days: p.days, paid_on: p.paid_on });
        else { if (WORST.indexOf(p.state) > WORST.indexOf(old.state)) old.state = p.state; if (p.days !== null && (old.days === null || p.days > old.days)) { old.days = p.days; old.paid_on = p.paid_on; } }
    }
    const all = [...marks.values()];
    const count = (s, list = all) => list.filter((x) => x.state === s).length;
    const t = today();
    const age = [{ key: '1-30', label: '1 to 30 days' }, { key: '31-60', label: '31 to 60 days' }, { key: '61-90', label: '61 to 90 days' }, { key: '90+', label: 'More than 90 days' }].map((b) => ({ ...b, count: 0, amount: 0 }));
    for (const p of rows) { // what is overdue now, whatever the month
        if (p.state !== 'UNPAID') continue;
        const d = daysBetween(p.deadline, t); const b = age[d <= 30 ? 0 : d <= 60 ? 1 : d <= 90 ? 2 : 3];
        b.count += 1; b.amount = r2(b.amount + p.owed_eur);
    }
    const asked = (await query(`
        SELECT q.user_id, q.status, q.kind, q.currency_id, q.asked_amount, q.confirmed_amount, mc.period AS month FROM capital_goal_reserve_requests q
        JOIN capital_goal_monthly_calls mc ON mc.id = q.monthly_call_id WHERE mc.period = ANY($1::text[]) AND q.kind = 'RESERVE' AND q.status NOT IN ('RELEASED')`, [R.months])).rows
        .map((q) => ({ ...q, asked: f.convert(q.asked_amount, q.currency_id, E.id) || 0, confirmed: f.convert(q.confirmed_amount, q.currency_id, E.id) || 0 }));
    const fines = (await query(`SELECT user_id, status, amount, currency_id, created_at::date::text AS d FROM fines WHERE created_at::date BETWEEN $1 AND $2`, [R.start, R.to])).rows
        .map((x) => ({ ...x, eur: f.convert(x.amount, x.currency_id, E.id, x.d) || 0 }));
    const claims = (await query(`SELECT EXTRACT(EPOCH FROM decided_at - created_at) / 86400 AS days FROM capital_goal_payment_claims WHERE status = 'CONFIRMED' AND decided_at IS NOT NULL AND created_at::date BETWEEN $1 AND $2`, [R.start, R.to])).rows.map((c) => num(c.days));
    const before = new Set((await query(`SELECT user_id FROM share_allotments WHERE allotment_date < $1 AND (status = 'ACTIVE' OR reversed_at >= $1) GROUP BY 1`, [R.start])).rows.map((r) => r.user_id));
    const people = await members();
    const stayed = [...before].filter((id) => (people.find((p) => p.id === id)?.shares || 0) > 0).length;
    const paidMarks = all.filter((x) => ['ON_TIME', 'GRACE', 'LATE'].includes(x.state));
    const days = all.filter((x) => x.days !== null && ['ON_TIME', 'GRACE', 'LATE'].includes(x.state)).map((x) => x.days);
    const roll = {
        currency_code: E.code, grace_days: grace,
        called: r2(months.reduce((s, m) => s + m.called, 0)), collected: r2(months.reduce((s, m) => s + m.collected, 0)), months,
        paid: { on_time: count('ON_TIME'), grace: count('GRACE'), late: count('LATE'), unpaid: count('UNPAID'), open: count('OPEN'), pardoned: count('PARDONED'), total: paidMarks.length },
        days: { middle: median(days), list: days.sort((a, b) => a - b) }, overdue: age,
        answers: { asked: asked.length, asked_amount: r2(asked.reduce((s, q) => s + q.asked, 0)), confirmed_amount: r2(asked.reduce((s, q) => s + q.confirmed, 0)), confirmed: asked.filter((q) => q.status === 'CONFIRMED').length, changed: asked.filter((q) => q.status === 'CHANGED').length, declined: asked.filter((q) => q.status === 'DECLINED').length, no_answer: asked.filter((q) => q.status === 'NO_ANSWER').length, waiting: asked.filter((q) => q.status === 'WAITING').length },
        fines: { charged: r2(fines.reduce((s, x) => s + x.eur, 0)), count: fines.length, pardoned: r2(fines.filter((x) => x.status === 'WAIVED').reduce((s, x) => s + x.eur, 0)), pardoned_count: fines.filter((x) => x.status === 'WAIVED').length },
        claims: { count: claims.length, middle_days: claims.length ? Math.round(median(claims) * 10) / 10 : null },
        stayed: { at_start: before.size, still: stayed },
    };
    // member by member (only the pages for officers and one's own page read this)
    const active = new Set([...given.keys(), ...all.map((x) => x.user_id), ...people.filter((p) => p.is_shareholder).map((p) => p.id)]);
    roll.members = people.filter((p) => active.has(p.id)).map((p) => {
        const ms = all.filter((x) => x.user_id === p.id);
        const g = given.get(p.id) || {};
        const q = asked.filter((x) => x.user_id === p.id && x.status !== 'WAITING');
        const fs = fines.filter((x) => x.user_id === p.id);
        const counted = ms.filter((x) => ['ON_TIME', 'GRACE', 'LATE', 'UNPAID'].includes(x.state));
        return {
            user_id: p.id, name: p.name, is_shareholder: p.is_shareholder,
            months: R.months.map((m) => ({ month: m, state: ms.find((x) => x.month === m)?.state || (g[m] ? 'WITHOUT_PLEDGE' : 'NOTHING'), paid: r2(g[m]) })),
            on_time: count('ON_TIME', ms), counted: counted.length, paid: r2(Object.values(g).reduce((s, x) => s + x, 0)),
            reserves: { given: q.filter((x) => ['CONFIRMED', 'CHANGED'].includes(x.status) && x.confirmed > 0).length, asked: q.length, amount: r2(q.reduce((s, x) => s + x.confirmed, 0)) },
            fines: r2(fs.reduce((s, x) => s + x.eur, 0)), fines_count: fs.length, pardoned: r2(fs.filter((x) => x.status === 'WAIVED').reduce((s, x) => s + x.eur, 0)),
            middle_days: median(ms.filter((x) => x.days !== null && x.state !== 'UNPAID').map((x) => x.days)),
        };
    });
    const holders = roll.members.filter((m) => m.is_shareholder);
    roll.equal_share = holders.length ? r2(roll.called / holders.length) : null;
    const behind = new Set(rows.filter((p) => p.state === 'UNPAID').map((p) => p.user_id));
    roll.up_to_date = { members: holders.length, ok: holders.filter((m) => !behind.has(m.user_id)).length };
    return roll;
});

// ------------------------------------------------------------
// OTHER FIGURES OF THE MAIN PAGE
// ------------------------------------------------------------
const holdings = () => remember('holdings', async () => {
    const h = await require('../controllers/investmentsController').heldInBooks();
    const v = await valueAt(today());
    const company = v ? v.company.ugx : 0;
    return { total: r2(h.now.inv + h.now.mmf), company, items: h.items.map((i) => ({ ...i, share_pct: pct(i.value, company) })) };
});
const transfers = (R) => remember(`transfers:${R.start}:${R.to}`, async () => {
    const f = await fxContext();
    const rows = (await query(`
        SELECT t.id, t.value_date::text AS date, t.amount_sent, t.currency_sent_id, t.amount_received, t.currency_received_id, t.exchange_rate, t.reference_rate, t.rate_gap_pct, t.created_by, r.reference_code
        FROM transfers t JOIN references_registry r ON r.id = t.reference_id
        WHERE t.value_date BETWEEN $1 AND $2 AND t.currency_sent_id <> t.currency_received_id AND t.status IN ('POSTED', 'APPROVED') ORDER BY t.value_date, t.id`, [R.start, R.to])).rows;
    const list = rows.map((t) => {
        // the official rate on file for that day; what the received money was worth against it
        const official = t.reference_rate !== null ? num(t.reference_rate) : null;
        const should = official === null ? null : num(t.amount_sent) * official;
        const less = should === null ? null : should - num(t.amount_received);
        return { id: t.id, reference_code: t.reference_code, date: t.date, rate: num(t.exchange_rate), official, gap_pct: should ? r2((-less / should) * 100) : null, less_ugx: less === null ? null : r2(f.toF(less, t.currency_received_id, t.date)), sent: num(t.amount_sent), sent_code: f.currencyCodeById.get(t.currency_sent_id), received_code: f.currencyCodeById.get(t.currency_received_id), created_by: t.created_by };
    });
    return { list, compared: list.filter((t) => t.less_ugx !== null).length, lost: f.pair(r2(list.reduce((s, t) => s + (t.less_ugx || 0), 0)), R.to) };
});
const nextMoney = () => remember('nextMoney', async () => {
    const t = today();
    const rows = (await query(`
        SELECT * FROM (
            SELECT b.due_date::text AS date, b.net_amount + CASE WHEN b.coupon_number = (SELECT MAX(coupon_number) FROM bond_coupons x WHERE x.investment_id = b.investment_id) THEN COALESCE(i.face_value, 0) ELSE 0 END AS amount, i.id, i.name, i.currency_id, 'Bond interest' AS what
            FROM bond_coupons b JOIN investments i ON i.id = b.investment_id WHERE b.status = 'PENDING' AND i.status = 'ACTIVE'
            UNION ALL SELECT i.expected_end_date::text, i.face_value, i.id, i.name, i.currency_id, 'Treasury bill' FROM investments i WHERE i.investment_type = 'TREASURY_BILL' AND i.status = 'ACTIVE' AND i.expected_end_date IS NOT NULL
        ) z WHERE date >= $1 ORDER BY date, id LIMIT 1`, [t])).rows[0];
    if (!rows) return null;
    const f = await fxContext();
    return { ...rows, amount: num(rows.amount), currency_code: f.currencyCodeById.get(rows.currency_id) };
});
const nextDeadline = () => remember('nextDeadline', async () => {
    // v1.100.0 — the same list as the Legal deadlines page
    const items = (await require('./legalDeadlinesService').all()).filter((i) => !i.done).map((i) => ({ date: i.date, title: i.title, link: '/statistics/deadlines' }));
    const t = today();
    items.sort((a, b) => (a.date < b.date ? -1 : 1));
    const late = items.filter((i) => i.date < t); const next = items.find((i) => i.date >= t) || null;
    return { next: next && { ...next, days: daysBetween(t, next.date), same_day: items.filter((i) => i.date === next.date).length }, overdue: late.length, oldest: late[0] || null };
});
const benchmarks = () => remember('benchmarks', async () => {
    if (!(await ready())) return {};
    const rows = (await query(`SELECT DISTINCT ON (kind) kind, annual_pct::float8, tax_pct::float8, as_at::text AS as_at, source FROM statistics_benchmarks ORDER BY kind, as_at DESC`)).rows;
    return Object.fromEntries(rows.map((r) => [r.kind, r]));
});
const growth = (R) => remember(`growth:${R.start}:${R.to}`, async () => {
    const s = (await valueSeries(R)).filter((x) => x.share);
    if (s.length < 2) return null;
    const a = s[0]; const b = s[s.length - 1];
    const days = daysBetween(a.date, b.date);
    const bm = await benchmarks();
    const over = (k) => (bm[k] ? r2(bm[k].annual_pct * (1 - bm[k].tax_pct / 100) * (days / 365)) : null);
    return { from: a.date, to: b.date, days, months: s.length - 1, share_ugx: r2((b.share.ugx / a.share.ugx - 1) * 100), share_eur: a.share.eur && b.share.eur ? r2((b.share.eur / a.share.eur - 1) * 100) : null, start: a.share, yearly: s.length > 12 ? r2(((b.share.ugx / a.share.ugx) ** (365 / days) - 1) * 100) : null, tbill: over('TBILL'), prices: over('PRICES'), sources: bm };
});

const main = async (R) => {
    const f = await fxContext();
    const now = await valueAt(R.to);
    const [series, grow, money, pl, cost, change, tr, next, deadline, hold, goals] = await Promise.all([valueSeries(R), growth(R), cash(), pledging(R), costs(R), valueChange(R), transfers(R), nextMoney(), nextDeadline(), holdings(), goalsInUse()]);
    const values = series.map((s) => s.company?.ugx).filter((x) => x > 0);
    const average = values.length ? values.reduce((s, x) => s + x, 0) / values.length : null;
    const goal = goals.find((g) => g.status === 'ACTIVE') || null;
    let goalTile = null;
    if (goal) { const ins = await goalFigures(goal.id); goalTile = { id: goal.id, title: goal.title, pct: ins.pct, finish: ins.pace.finish, behind: ins.behind, currency_code: ins.currency_code }; }
    let budgetTile = null;
    if (await budget.ready()) { // the year chosen, or this financial year for a month or for all
        const b = await budget.getBudget(R.year);
        if (b.in_force) {
            const e = b.expense.to_date;
            const top = b.rows.filter((r) => r.nature === 'EXPENSE' && r.to_date.difference > 0).sort((x, y) => y.to_date.difference - x.to_date.difference)[0];
            budgetTile = { planned: e.planned, actual: e.actual, over_pct: e.planned > 0 ? r2((e.actual / e.planned - 1) * 100) : null, most: top ? top.name.split(/ [›>/] /).pop() : null };
        }
    }
    const last = pl.months[pl.months.length - 1] || null;
    return {
        range: R, as_at: R.to, rate_eur: now?.rate_eur || f.rate,
        share: now?.share || null, company: now?.company || null, shares: now?.shares || 0, series, growth: grow, change,
        cash: { free: money.free, months: money.months_of_costs }, collected: last && { month: last.month, called: last.called, collected: last.collected }, collected_months: pl.months, collected_total: { called: pl.called, collected: pl.collected }, currency_code: pl.currency_code,
        up_to_date: pl.up_to_date, overdue: { count: pl.overdue.reduce((s, b) => s + b.count, 0), amount: r2(pl.overdue.reduce((s, b) => s + b.amount, 0)) },
        goal: goalTile, costs: { total: cost.total, of_value_pct: average ? pct(cost.total.ugx, average) : null }, budget: budgetTile,
        next_money: next, holding: hold.items[0] || null, lost: { ...tr.lost, count: tr.compared }, deadline,
    };
};

// ------------------------------------------------------------
// ONE CAPITAL GOAL
// ------------------------------------------------------------
const goalFigures = (goalId) => remember(`goal:${goalId}`, async () => {
    const g = (await goalsInUse()).find((x) => x.id === Number(goalId));
    if (!g) throw createError.notFound('This goal has no statistics.');
    const p = await progress(g);
    const target = num(g.target_amount); const collected = r2(p.total_collected);
    const now = today().slice(0, 7);
    const ended = g.status !== 'ACTIVE';
    const months = p.months.map((m) => ({ month: m.month, planned: r2(m.expected_monthly), collected: r2(m.actual_monthly), status: m.call_status || null, id: m.monthly_call_id || null }));
    const past = months.filter((m) => m.month < now);
    const plannedByNow = r2(p.expected_to_date ?? months.filter((m) => m.month <= now).reduce((s, m) => s + m.planned, 0));
    // how each month ended
    const second = new Set((await query(`SELECT DISTINCT mc.period FROM capital_goal_monthly_calls mc JOIN capital_goal_payment_applications a ON a.monthly_call_id = mc.id JOIN capital_goal_pledge_payments pp ON pp.id = a.payment_id JOIN capital_goal_pledges x ON x.id = pp.pledge_id WHERE mc.capital_goal_id = $1 AND x.iteration = 2`, [g.id])).rows.map((r) => r.period));
    const how = { round1: 0, round2: 0, short: 0, open: 0 };
    for (const m of months.filter((x) => x.month <= now)) {
        const met = m.collected >= m.planned - 0.01;
        if (met) how[second.has(m.month) ? 'round2' : 'round1'] += 1; else if (m.month === now && !ended) how.open += 1; else how.short += 1;
    }
    const recent = past.slice(-6).map((m) => m.collected);
    const normal = recent.length ? r2(median(recent)) : null;
    const lowest = past.filter((m) => m.collected > 0).sort((a, b) => a.collected - b.collected)[0] || null;
    const left = r2(Math.max(0, target - collected));
    const finish = (perMonth) => (left <= 0 ? 'REACHED' : perMonth > 0 ? nextMonth(now, Math.min(1200, Math.ceil(left / perMonth))) : null);
    const people = (await members()).filter((m) => m.is_shareholder).length;
    const thisMonth = months.find((m) => m.month === now);
    // Low collection raises no warning; it is only noted here (26 Dec 2026)
    const last = past[past.length - 1] || null;
    return {
        id: g.id, title: g.title, reference_code: g.reference_code, status: g.status, currency_code: g.currency_code, start: g.start_date, end: g.end_date,
        target, collected, left, pct: pct(collected, target) || 0, planned_by_now: plannedByNow, behind: r2(plannedByNow - collected), months, how,
        missing_now: thisMonth ? r2(Math.max(0, thisMonth.planned - thisMonth.collected)) : null,
        pace: { normal, finish: finish(normal), lowest: lowest && { month: lowest.month, amount: lowest.collected, finish: finish(lowest.collected) } },
        members: people, now, last_month: last && { ...last, pct: pct(last.collected, last.planned) },
    };
});
const goalsPage = async (id) => {
    const list = (await goalsInUse()).filter((g) => g.status !== 'CANCELLED').map((g) => ({ id: g.id, title: g.title, status: g.status }));
    const chosen = id || list[0]?.id;
    return { goals: list, goal: chosen ? await goalFigures(chosen) : null };
};

// ------------------------------------------------------------
// MY OWN FIGURES
// ------------------------------------------------------------
const mine = async (R, userId) => {
    const f = await fxContext();
    const E = f.P || f.F;
    const v = await valueAt(today());
    const pl = await pledging(R);
    const me = (await members()).find((m) => m.id === userId);
    const row = pl.members.find((m) => m.user_id === userId) || null;
    const paid = (await query(`SELECT amount, currency_id, contribution_date::text AS d FROM shareholder_contributions WHERE user_id = $1 AND status = 'APPROVED'`, [userId])).rows
        .reduce((s, c) => s + (f.convert(c.amount, c.currency_id, E.id, c.d) || 0), 0);
    const back = (await query(`SELECT SUM(COALESCE((to_jsonb(dd)->>'net_amount')::numeric, dd.amount)) AS t, d.currency_id, dd.paid_at::date::text AS d FROM dividend_distributions dd JOIN dividends d ON d.id = dd.dividend_id WHERE dd.user_id = $1 AND dd.status = 'PAID' GROUP BY d.currency_id, dd.paid_at::date`, [userId])).rows
        .reduce((s, x) => s + (f.convert(x.t, x.currency_id, E.id, x.d) || 0), 0);
    const meet = (await query(`SELECT a.status FROM meeting_attendance a JOIN company_meetings m ON m.id = a.meeting_id WHERE a.user_id = $1 AND m.status NOT IN ('CANCELLED', 'DRAFT') AND m.meeting_type IN ('AGM', 'EGM', 'BOARD') AND m.closed_at IS NOT NULL AND m.meeting_date BETWEEN $2 AND $3`, [userId, R.start, R.to])).rows;
    const worth = v?.share && me ? { ugx: r2(v.share.ugx * me.shares), eur: v.share.eur === null ? null : r2(f.pair(v.share.ugx * me.shares, today()).eur) } : null;
    const inE = worth ? (E.id === f.F.id ? worth.ugx : worth.eur) : null;
    return {
        range: R, currency_code: E.code, name: me?.name, shares: me?.shares || 0, share_pct: v?.shares ? pct(me?.shares || 0, v.shares) : null, worth, paid_in: r2(paid), received: r2(back),
        per_one: paid > 0 && inE !== null ? { value: r2(inE / paid), received: r2(back / paid) } : null,
        row, equal_share: pl.equal_share, equal_months: pl.months.map((m) => ({ month: m.month, share: pl.up_to_date.members ? r2(m.called / pl.up_to_date.members) : 0 })), company: { on_time: pl.paid.on_time, total: pl.paid.total + pl.paid.unpaid },
        meetings: { asked: meet.length, attended: meet.filter((x) => /^PRESENT/.test(x.status)).length, proxy: meet.filter((x) => /PROXY/.test(x.status)).length },
    };
};

module.exports = {
    OFFICERS, isOfficer, ready, stamp, remember, readRange, years, fxContext, valueAt, valueSeries, valueChange, growth, costs, normalMonth, cash, pledging, pledgeRows, goalsInUse, givenByMember, progress,
    holdings, transfers, nextMoney, nextDeadline, benchmarks, main, goalFigures, goalsPage, mine, members, monthEnd, median, r2, today, daysBetween,
};
