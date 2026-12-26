// ============================================================
// THE YEARLY BUDGET (v1.99.0)
//
// Requested 26 Dec 2026: "there should be provision to make and add an
// estimated budget which is compared to what is actually the budget as
// the year goes". Decided the same day:
//   • The Treasurer prepares it, one Director approves it, never the
//     person who prepared it. Later changes go the same way, and the
//     first approved budget is kept for comparison.
//   • One amount per income and expense category and month, for the
//     financial year, in UGX with EUR beside it.
//
// THE ACTUAL FIGURES come from the general ledger, the same lines that
// make the Income Statement (Reports › General Ledger), so the budget
// page always ends on the profit the Income Statement shows. Exchange
// differences and income tax cannot be budgeted here; they are shown on
// lines of their own.
//
// A row is a category (or, for entries without one, a ledger account).
// Money spent in a sub-category that has no row of its own counts on the
// nearest category above it that has one.
// ============================================================

const { query, withTransaction } = require('../config/database');
const { createError } = require('../utils/errors');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('./referenceService');
const { notifyMany } = require('./notificationService');
const glService = require('./glService');
const fxService = require('./fxService');

const FX_CODES = ['4600', '4610', '5600', '5610'];
const r2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const sum = (a) => r2(a.reduce((s, x) => s + Number(x || 0), 0));

let seen = false;
const ready = async () => {
    if (!seen) seen = (await query(`SELECT to_regclass('public.budgets') IS NOT NULL AS ok`)).rows[0].ok;
    return seen;
};
const assertReady = async () => { if (!(await ready())) throw createError.badRequest('Run the database updater (v1.99.0) first.'); };

// ---- financial years ------------------------------------------------
const startMonth = async () => Number((await query('SELECT fiscal_year_start_month AS m FROM company_settings WHERE id = 1')).rows[0]?.m) || 7;
const yearOf = async (endYear) => {
    const m = await startMonth();
    const b = require('./financialStatementsService').yearBounds(endYear, m);
    const months = Array.from({ length: 12 }, (_, i) => {
        const t = (m - 1) + i;
        return `${(m === 1 ? endYear : endYear - 1) + Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
    });
    return { ...b, months };
};
const currentEndYear = async () => {
    const m = await startMonth();
    const [y, mo] = fxService.todayStr().split('-').map(Number);
    return m === 1 ? y : (mo >= m ? y + 1 : y);
};

// ---- the actual figures ---------------------------------------------
const catalogue = async () => {
    const cats = (await query(`SELECT c.id, c.parent_id, c.name, c.is_active, c.module, COALESCE(cp.full_path, c.name) AS path FROM categories c LEFT JOIN category_paths cp ON cp.category_id = c.id`)).rows;
    return new Map(cats.map((c) => [c.id, c]));
};
const rowName = (cats, accounts, { category_id: c, gl_code: g }) => (c ? (cats.get(c)?.path || `Category ${c}`) : (accounts.get(g)?.name || g));

// Income and expense of any stretch of time, by row and month.
//   { rows: Map(key → { nature, category_id, gl_code, months }), fx, tax: { month → amount } }
const actuals = async (from, to) => {
    const today = fxService.todayStr();
    const { accounts } = await glService.getChartOfAccounts();
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const out = { rows: new Map(), fx: {}, tax: {}, accounts: new Map(accounts.map((a) => [a.code, a])) };
    if (from > today) return out;
    const { lines, meta } = await glService.getLedgerLines({ fromDate: from, toDate: to < today ? to : today, basis: glService.BASIS.FUNCTIONAL });
    out.meta = meta;
    for (const l of lines) {
        const a = byId.get(l.glAccountId);
        if (!a || !['REVENUE', 'EXPENSE'].includes(a.account_type)) continue;
        const m = String(l.date).slice(0, 7);
        const credit = Number(l.credit || 0) - Number(l.debit || 0);
        if (a.statement_section === 'INCOME_TAX') { out.tax[m] = (out.tax[m] || 0) - credit; continue; }
        if (FX_CODES.includes(a.code)) { out.fx[m] = (out.fx[m] || 0) + credit; continue; }
        const nature = a.account_type === 'REVENUE' ? 'INCOME' : 'EXPENSE';
        const category = l.categoryId || null;
        const key = `${nature}|${category ? `C${category}` : a.code}`;
        if (!out.rows.has(key)) out.rows.set(key, { nature, category_id: category, gl_code: category ? null : a.code, months: {} });
        const r = out.rows.get(key);
        r.months[m] = (r.months[m] || 0) + (nature === 'INCOME' ? credit : -credit);
    }
    return out;
};

// ---- reading --------------------------------------------------------
const VERSION_SQL = `
    SELECT v.*, p.first_name || ' ' || p.last_name AS prepared_by_name, d.first_name || ' ' || d.last_name AS decided_by_name
    FROM   budget_versions v JOIN users p ON p.id = v.prepared_by LEFT JOIN users d ON d.id = v.decided_by
    WHERE  v.budget_id = $1 ORDER BY v.version_no`;
const linesOf = async (versionId) => (versionId ? (await query('SELECT nature, category_id, gl_code, amounts, note FROM budget_lines WHERE version_id = $1 ORDER BY nature DESC, id', [versionId])).rows
    .map((l) => ({ ...l, amounts: l.amounts.map(Number) })) : []);
const keyOf = (l) => `${l.nature}|${l.category_id ? `C${l.category_id}` : l.gl_code}`;

const getBudget = async (endYearInput) => {
    await assertReady();
    const current = await currentEndYear();
    const endYear = endYearInput || current;
    const year = await yearOf(endYear);
    const today = fxService.todayStr();
    const budget = (await query(`SELECT b.*, r.reference_code, r.public_id FROM budgets b JOIN references_registry r ON r.id = b.reference_id WHERE b.end_year = $1`, [endYear])).rows[0] || null;
    const versions = budget ? (await query(VERSION_SQL, [budget.id])).rows : [];
    const inForce = versions.find((v) => v.status === 'APPROVED') || null;
    const approvedOnce = versions.filter((v) => ['APPROVED', 'REPLACED'].includes(v.status));
    const first = approvedOnce[0] || null;
    const open = versions.find((v) => ['DRAFT', 'WAITING', 'REFUSED'].includes(v.status)) || null;
    const [planLines, firstLines, openLines, cats, act] = await Promise.all([
        linesOf(inForce?.id), first && inForce && first.id !== inForce.id ? linesOf(first.id) : null, linesOf(open?.id), catalogue(), actuals(year.start, year.end),
    ]);
    const plan = new Map(planLines.map((l) => [keyOf(l), l]));
    const original = new Map((firstLines || planLines).map((l) => [keyOf(l), l]));

    // actual entries onto the rows
    const rows = new Map();
    const rowFor = (l) => {
        const k = keyOf(l);
        if (!rows.has(k)) rows.set(k, { key: k, nature: l.nature, category_id: l.category_id || null, gl_code: l.gl_code || null, name: rowName(cats, act.accounts, l), plan: null, first: null, note: null, actual: Array(12).fill(0), includes: [] });
        return rows.get(k);
    };
    for (const l of plan.values()) { const r = rowFor(l); r.plan = l.amounts; r.note = l.note; }
    for (const l of original.values()) rowFor(l).first = l.amounts;
    for (const a of act.rows.values()) {
        let target = { nature: a.nature, category_id: a.category_id, gl_code: a.gl_code };
        for (let c = a.category_id; c; c = cats.get(c)?.parent_id) {
            if (plan.has(`${a.nature}|C${c}`)) { target = { nature: a.nature, category_id: c, gl_code: null }; break; }
        }
        const r = rowFor(target);
        if (target.category_id !== a.category_id) r.includes.push(rowName(cats, act.accounts, a));
        year.months.forEach((m, i) => { r.actual[i] += a.months[m] || 0; });
    }
    // up to and including this month (or the whole year once it is over)
    const upto = today < year.start ? 0 : today > year.end ? 12 : year.months.indexOf(today.slice(0, 7)) + 1;
    const list = [...rows.values()].map((r) => {
        const actual = r.actual.map(r2);
        const planned = r.plan || Array(12).fill(0);
        const toDate = { planned: sum(planned.slice(0, upto)), actual: sum(actual) };
        return {
            ...r, actual, plan: r.plan, first: r.first, in_budget: !!r.plan,
            year: { planned: sum(planned), first: r.first ? sum(r.first) : null, actual: sum(actual) },
            to_date: { ...toDate, difference: r2(toDate.actual - toDate.planned), used_pct: toDate.planned > 0 ? r2((toDate.actual / toDate.planned) * 100) : null },
        };
    }).filter((r) => r.in_budget || r.first || r.actual.some((x) => Math.abs(x) >= 0.005))
        .sort((a, b) => (a.nature === b.nature ? (b.year.planned - a.year.planned) || (b.year.actual - a.year.actual) || a.name.localeCompare(b.name) : a.nature === 'INCOME' ? -1 : 1));

    const total = (nature) => {
        const rs = list.filter((r) => r.nature === nature);
        const at = (f) => Array.from({ length: 12 }, (_, i) => sum(rs.map((r) => (r[f] ? r[f][i] : 0))));
        const plan12 = at('plan'); const act12 = at('actual');
        return {
            plan: plan12, actual: act12, first: at('first'),
            year: { planned: sum(plan12), first: sum(at('first')), actual: sum(act12) },
            to_date: { planned: sum(plan12.slice(0, upto)), actual: sum(act12), difference: r2(sum(act12) - sum(plan12.slice(0, upto))) },
        };
    };
    const income = total('INCOME'); const expense = total('EXPENSE');
    const fx = year.months.map((m) => r2(act.fx[m])); const tax = year.months.map((m) => r2(act.tax[m]));
    const ctx = await glService.getFunctionalContext();
    const P = ctx.settings.presentationCurrency;
    const rateDate = today > year.end ? year.end : today;
    const rate = P && P.id !== ctx.functionalCurrency.id ? ctx.rateOn(ctx.functionalCurrency.id, P.id, rateDate) : null;
    return {
        year: { end_year: endYear, label: year.label, start: year.start, end: year.end, months: year.months, months_counted: upto, is_current: endYear === current },
        years: await listYears(current),
        currency_code: ctx.functionalCurrency.code, second_currency_code: P?.code || null, second_rate: rate, rate_date: rateDate,
        budget: budget && { id: budget.id, reference_code: budget.reference_code, public_id: budget.public_id },
        versions: versions.map((v) => ({ id: v.id, version_no: v.version_no, status: v.status, reason: v.reason, prepared_by: v.prepared_by, prepared_by_name: v.prepared_by_name, prepared_at: v.prepared_at, submitted_at: v.submitted_at, decided_by_name: v.decided_by_name, decided_at: v.decided_at, decision_note: v.decision_note })),
        in_force: inForce && inForce.version_no, first_version: first && first.version_no, changed: !!(first && inForce && first.id !== inForce.id),
        open: open && { id: open.id, version_no: open.version_no, status: open.status, reason: open.reason, prepared_by: open.prepared_by, prepared_by_name: open.prepared_by_name, submitted_at: open.submitted_at, decision_note: open.decision_note, lines: openLines.map((l) => ({ ...l, name: rowName(cats, act.accounts, l) })) },
        rows: list, income, expense, fx, tax,
        result: {
            planned_year: r2(income.year.planned - expense.year.planned), planned_to_date: r2(income.to_date.planned - expense.to_date.planned),
            before_fx_and_tax: r2(income.year.actual - expense.year.actual), fx: sum(fx), tax: sum(tax), profit: r2(income.year.actual - expense.year.actual + sum(fx) - sum(tax)),
        },
    };
};
const listYears = async (current) => {
    const made = (await query('SELECT end_year FROM budgets')).rows.map((r) => r.end_year);
    const first = (await query('SELECT MIN(value_date)::text AS d FROM transactions')).rows[0].d;
    const m = await startMonth();
    const { yearBounds } = require('./financialStatementsService');
    const ys = new Set([current + 1, current, ...made]);
    if (first) { const [y, mo] = first.split('-').map(Number); for (let e = m === 1 ? y : (mo >= m ? y + 1 : y); e < current; e++) ys.add(e); }
    return [...ys].sort((a, b) => b - a).map((e) => ({ end_year: e, label: yearBounds(e, m).label, has_budget: made.includes(e) }));
};

// What can have a row, and what the last twelve full months came to.
const formHelp = async () => {
    const cats = await catalogue();
    const { accounts } = await glService.getChartOfAccounts();
    const thisMonth = `${fxService.todayStr().slice(0, 7)}-01`;
    const [y, m] = thisMonth.split('-').map(Number);
    const from = `${y - 1}-${pad(m)}-01`;
    const act = await actuals(from, fxService.dayBefore(thisMonth));
    const rootOf = (c) => { let x = c; for (let i = 0; i < 12 && x && x.parent_id; i++) x = cats.get(x.parent_id); return x; };
    const options = [...cats.values()].filter((c) => c.is_active && c.module === 'FINANCE').map((c) => {
        const root = rootOf(c)?.name || '';
        return { category_id: c.id, name: c.path, nature: /income/i.test(root) ? 'INCOME' : /expense|fee/i.test(root) ? 'EXPENSE' : null };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const ledger = accounts.filter((a) => ['REVENUE', 'EXPENSE'].includes(a.account_type) && a.statement_section !== 'INCOME_TAX' && !FX_CODES.includes(a.code))
        .map((a) => ({ gl_code: a.code, name: a.name, nature: a.account_type === 'REVENUE' ? 'INCOME' : 'EXPENSE' }));
    return {
        categories: options, ledger,
        last_twelve: { from, to: fxService.dayBefore(thisMonth), rows: [...act.rows.values()].map((r) => ({ nature: r.nature, category_id: r.category_id, gl_code: r.gl_code, name: rowName(cats, act.accounts, r), total: sum(Object.values(r.months)) })).filter((r) => r.total > 0.004) },
    };
};

// ---- writing --------------------------------------------------------
const cleanLines = async (lines) => {
    if (!Array.isArray(lines) || !lines.length) throw createError.badRequest('Add at least one line.');
    if (lines.length > 200) throw createError.badRequest('Too many lines (200 at most).');
    const cats = await catalogue();
    const { accounts } = await glService.getChartOfAccounts();
    const okGl = new Map(accounts.filter((a) => ['REVENUE', 'EXPENSE'].includes(a.account_type) && a.statement_section !== 'INCOME_TAX' && !FX_CODES.includes(a.code)).map((a) => [a.code, a.account_type === 'REVENUE' ? 'INCOME' : 'EXPENSE']));
    const keys = new Set();
    return lines.map((l) => {
        const nature = l.nature === 'INCOME' ? 'INCOME' : 'EXPENSE';
        const category = l.category_id ? parseInt(l.category_id, 10) : null;
        const gl = category ? null : String(l.gl_code || '');
        if (category ? !cats.has(category) : okGl.get(gl) !== nature) throw createError.badRequest('Choose a category for every line.');
        const amounts = (l.amounts || []).map((x) => (x === '' || x === null || x === undefined ? 0 : Number(x)));
        if (amounts.length !== 12 || amounts.some((x) => !Number.isFinite(x) || x < 0 || x > 1e15)) throw createError.badRequest('Every line needs twelve amounts of zero or more.');
        const out = { nature, category_id: category, gl_code: gl, amounts: amounts.map(r2), note: l.note ? String(l.note).slice(0, 300) : null };
        const k = keyOf(out);
        if (keys.has(k)) throw createError.badRequest(`"${rowName(cats, new Map(accounts.map((a) => [a.code, a])), out)}" is there twice. Keep one line for it.`);
        keys.add(k);
        return out;
    });
};

const saveDraft = async (endYear, { lines, reason }, user) => {
    await assertReady();
    const current = await currentEndYear();
    if (endYear < current - 1 || endYear > current + 1) throw createError.badRequest('A budget can be made for the last, this or the next financial year.');
    const clean = await cleanLines(lines);
    const year = await yearOf(endYear);
    const why = String(reason || '').trim();
    return withTransaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`budget:${endYear}`]);
        let b = (await client.query('SELECT * FROM budgets WHERE end_year = $1', [endYear])).rows[0];
        if (!b) {
            const { referenceId } = await generateReference(client, MODULE_CODES.BUDGET, 'YEAR', 'BUDGET', user.id);
            const ctx = await glService.getFunctionalContext();
            b = (await client.query(`INSERT INTO budgets (reference_id, end_year, label, start_date, end_date, currency_id, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
                [referenceId, endYear, year.label, year.start, year.end, ctx.functionalCurrency.id, user.id])).rows[0];
            await linkReferenceToRecord(client, referenceId, b.id);
        }
        const vs = (await client.query('SELECT * FROM budget_versions WHERE budget_id = $1 ORDER BY version_no', [b.id])).rows;
        let v = vs.find((x) => ['DRAFT', 'WAITING', 'REFUSED'].includes(x.status));
        if (v && v.status === 'WAITING') throw createError.badRequest('This budget is waiting for a Director. Take it back first to change it.');
        if (vs.some((x) => x.status === 'APPROVED') && why.length < 5) throw createError.badRequest('Say why the budget changes (at least 5 characters).');
        if (v) {
            await client.query(`UPDATE budget_versions SET status = 'DRAFT', reason = $2, prepared_by = $3, prepared_at = NOW(), submitted_at = NULL, decided_by = NULL, decided_at = NULL, decision_note = NULL WHERE id = $1`, [v.id, why || null, user.id]);
            await client.query('DELETE FROM budget_lines WHERE version_id = $1', [v.id]);
        } else {
            v = (await client.query('INSERT INTO budget_versions (budget_id, version_no, reason, prepared_by) VALUES ($1, $2, $3, $4) RETURNING *', [b.id, (vs.length ? vs[vs.length - 1].version_no : 0) + 1, why || null, user.id])).rows[0];
        }
        for (const l of clean) await client.query('INSERT INTO budget_lines (version_id, nature, category_id, gl_code, amounts, note) VALUES ($1, $2, $3, $4, $5, $6)', [v.id, l.nature, l.category_id, l.gl_code, l.amounts, l.note]);
        await logAction(user.id, ACTIONS.BUDGET_SAVED, MODULES.FINANCE, { recordType: 'budgets', recordId: b.id, newValues: { version_no: v.version_no, lines: clean.length }, description: `Budget ${year.label}, version ${v.version_no}: draft saved (${clean.length} lines)`, client });
        return { version_id: v.id, version_no: v.version_no };
    });
};

const people = async (role, notId) => (await query(`
    SELECT DISTINCT u.id, u.first_name, u.email FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id AND r.name = $1
    WHERE u.is_active AND u.id <> $2`, [role, notId || 0])).rows;
const lockVersion = async (client, id, statuses, wrong) => {
    const v = (await client.query('SELECT v.*, b.label, b.end_year FROM budget_versions v JOIN budgets b ON b.id = v.budget_id WHERE v.id = $1 FOR UPDATE OF v', [id])).rows[0];
    if (!v) throw createError.notFound('This budget was not found');
    if (!statuses.includes(v.status)) throw createError.badRequest(wrong);
    return v;
};
const totalsOf = async (client, id) => {
    const t = { INCOME: 0, EXPENSE: 0 };
    for (const l of (await client.query('SELECT nature, amounts FROM budget_lines WHERE version_id = $1', [id])).rows) t[l.nature] = r2(t[l.nature] + sum(l.amounts));
    return t;
};
const say = (t) => `income UGX ${t.INCOME.toLocaleString('en-GB')}, costs UGX ${t.EXPENSE.toLocaleString('en-GB')}`;

const submit = async (id, user) => {
    const directors = await people('Director', user.id);
    if (!directors.length) throw createError.badRequest('There is no Director other than you who could approve it.');
    const { v, t } = await withTransaction(async (client) => {
        const x = await lockVersion(client, id, ['DRAFT', 'REFUSED'], 'This budget has been sent already.');
        const tot = await totalsOf(client, id);
        if (!tot.INCOME && !tot.EXPENSE) throw createError.badRequest('Every amount is zero. Enter the amounts first.');
        await client.query(`UPDATE budget_versions SET status = 'WAITING', prepared_by = $2, submitted_at = NOW(), decided_by = NULL, decided_at = NULL, decision_note = NULL WHERE id = $1`, [id, user.id]);
        await logAction(user.id, ACTIONS.BUDGET_SUBMITTED, MODULES.FINANCE, { recordType: 'budgets', recordId: x.budget_id, description: `Budget ${x.label}, version ${x.version_no}, sent to the Directors (${say(tot)})`, client });
        return { v: x, t: tot };
    });
    notifyMany(directors, 'BUDGET_WAITING', () => ({ title: `Budget ${v.label} waits for a Director`, body: `Version ${v.version_no}: ${say(t)}.${v.reason ? ` Reason: ${v.reason}` : ''}`, link: `/budget?year=${v.end_year}`, module: 'FINANCE', recordType: 'budgets', recordId: v.budget_id,
        email: { subject: `Budget ${v.label} waits for your decision`, html: `<p>The budget for the financial year ${v.label} is ready: ${say(t)}. One Director approves it or sends it back.</p>` } })).catch(() => {});
    return v;
};
const withdraw = async (id, user) => withTransaction(async (client) => {
    const v = await lockVersion(client, id, ['WAITING'], 'This budget is not waiting for a Director.');
    await client.query(`UPDATE budget_versions SET status = 'DRAFT', submitted_at = NULL WHERE id = $1`, [id]);
    await logAction(user.id, ACTIONS.BUDGET_WITHDRAWN, MODULES.FINANCE, { recordType: 'budgets', recordId: v.budget_id, description: `Budget ${v.label}, version ${v.version_no}, taken back to change it`, client });
    return v;
});
const decide = async (id, { approve, note }, user) => {
    await require('./personalAccessService').assertMayApprove(user.id, 'APPROVE_BUDGET', { label: 'budget' });
    const why = String(note || '').trim();
    if (!approve && why.length < 5) throw createError.badRequest('Say what should change (at least 5 characters).');
    const v = await withTransaction(async (client) => {
        const x = await lockVersion(client, id, ['WAITING'], 'This budget is not waiting for a decision.');
        if (x.prepared_by === user.id) throw createError.forbidden('You prepared this budget, so another Director must decide it.');
        if (approve) await client.query(`UPDATE budget_versions SET status = 'REPLACED' WHERE budget_id = $1 AND status = 'APPROVED'`, [x.budget_id]);
        await client.query('UPDATE budget_versions SET status = $2, decided_by = $3, decided_at = NOW(), decision_note = $4 WHERE id = $1', [id, approve ? 'APPROVED' : 'REFUSED', user.id, why || null]);
        await logAction(user.id, approve ? ACTIONS.BUDGET_APPROVED : ACTIONS.BUDGET_REFUSED, MODULES.FINANCE, { recordType: 'budgets', recordId: x.budget_id, description: `Budget ${x.label}, version ${x.version_no}, ${approve ? 'approved' : `sent back: ${why}`}`, client });
        return x;
    });
    notifyMany([{ id: v.prepared_by }], 'BUDGET_DECIDED', () => ({ title: approve ? `Budget ${v.label} is approved` : `Budget ${v.label} was sent back`, body: approve ? `Version ${v.version_no} is now in force.` : why, link: `/budget?year=${v.end_year}`, module: 'FINANCE', recordType: 'budgets', recordId: v.budget_id })).catch(() => {});
    return v;
};
const waiting = async () => ((await ready()) ? (await query(`
    SELECT v.id, v.version_no, v.prepared_by, v.submitted_at, b.label, b.end_year, u.first_name || ' ' || u.last_name AS prepared_by_name
    FROM budget_versions v JOIN budgets b ON b.id = v.budget_id JOIN users u ON u.id = v.prepared_by WHERE v.status = 'WAITING' ORDER BY v.submitted_at`)).rows : []);

module.exports = { ready, getBudget, formHelp, saveDraft, submit, withdraw, decide, waiting, actuals, currentEndYear, yearOf, FX_CODES };
