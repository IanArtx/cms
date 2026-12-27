// ============================================================
// FIGURES TO LOOK AT, AND THE NIGHTLY CHECKS (v1.99.0)
//
// Decided 24 and 26 Dec 2026:
//   • Three levels. CRITICAL: told at once. WARNING: one summary for the
//     officers each Monday. INFO: in the monthly report only.
//   • One problem gives one flag. It updates itself every night and
//     closes when the problem is gone.
//   • One investment above 40% of the company's value raises a warning.
//     A Director or the Treasurer may confirm, with a reason, that it is
//     right; it is then information only. Never the person who recorded
//     that investment or is responsible for it. If it later grows by
//     more than 10 points above what was confirmed, it warns again.
//   • The limits can be changed by the Admin or the Treasurer, with a
//     reason.
//   • Low collection raises nothing; it is only noted on the goal.
//   • What concerns one member is shown to the officers only.
// ============================================================

const { query, withTransaction } = require('../config/database');
const { createError } = require('../utils/errors');
const { logAction, ACTIONS, MODULES } = require('./auditService');
const { notifyMany } = require('./notificationService');
const logger = require('../config/logger');
const stats = require('./statisticsService');
const budget = require('./budgetService');

const { r2, today, daysBetween, median } = stats;
const GROWN = 10; // points above the confirmed share before it warns again
const money = (n) => Math.round(Number(n)).toLocaleString('en-GB');
const day = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthName = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// What each limit means, in words (the page and the change log use it).
const RULES = {
    HOLDING_SHARE: { title: 'One investment is a large part of the company', unit: '% of the company value', words: (r) => `One investment above ${r.limit_value}% of the company's value.`, min: 5, max: 100 },
    TRANSFER_RATE: { title: 'A transfer rate below Bank of Uganda', unit: '% below the official rate', words: (r) => `A transfer at a rate more than ${r.limit_value}% below the Bank of Uganda rate of that day.`, min: 0.1, max: 50 },
    COST_OVER_BUDGET: { title: 'A cost far above its budget', unit: 'times the budget', words: (r) => `A cost at ${r.limit_value} times its budget to date, and at least UGX ${money(r.min_amount)} above it.`, min: 1, max: 20, hasMin: true },
    LATE_IN_A_ROW: { title: 'A member late several months in a row', unit: 'months in a row', words: (r) => `A member who paid late, or not at all, ${r.limit_value} months in a row.`, min: 2, max: 24, whole: true },
    REQUEST_WAITING: { title: 'A request waiting too long', unit: 'days', words: (r) => `A money request waiting for a decision for more than ${r.limit_value} days.`, min: 1, max: 90, whole: true },
    HIGH_COST_MONTH: { title: 'An unusually high month of running costs', unit: 'times a normal month', words: (r) => `A month of running costs at ${r.limit_value} times a normal month, and at least UGX ${money(r.min_amount)} above it. Quiet until there are six months.`, min: 1, max: 20, hasMin: true },
    OWN_APPROVAL: { title: 'Someone tried to approve their own request', words: () => 'The system blocks it every time. The Directors are told.' },
    BOOKS_DISAGREE: { title: 'Two figures that must be the same are not', words: () => 'One of the nightly checks found a difference.' },
    BACKUP_UNTESTED: { title: 'No backup was tested for a long time', unit: 'days', words: (r) => `No test of putting a backup back is noted for more than ${r.limit_value} days.`, min: 30, max: 730, whole: true }, // v1.100.0
    OLD_COMPARISON: { title: 'The comparison figures are old', unit: 'days', words: (r) => `The treasury bill or price growth figure is older than ${r.limit_value} days.`, min: 30, max: 730, whole: true },
};
const rules = async () => (await query(`
    SELECT s.*, s.limit_value::float8 AS limit_value, s.min_amount::float8 AS min_amount, u.first_name || ' ' || u.last_name AS updated_by_name FROM statistics_rules s LEFT JOIN users u ON u.id = s.updated_by`)).rows
    .filter((r) => RULES[r.rule_key]).map((r) => ({ ...r, title: RULES[r.rule_key].title, unit: RULES[r.rule_key].unit || null, has_min: !!RULES[r.rule_key].hasMin, words: RULES[r.rule_key].words(r) }))
    .sort((a, b) => Object.keys(RULES).indexOf(a.rule_key) - Object.keys(RULES).indexOf(b.rule_key));

// ------------------------------------------------------------
// DO THE FIGURES AGREE? (15 checks, each two figures from two places)
// v1.102.1 — three answers instead of two:
//   AGREES    the same to the cent
//   ROUNDING  apart by a few cents only; nothing to do, no alarm
//   DIFFERS   a real difference; checkCauseService says where it is
// Compared in whole cents, because 0.01 is not exact in a computer.
// ------------------------------------------------------------
const ROUNDING = 0.05;
const stateOf = (c) => (!c.ok ? 'DIFFERS' : Math.round((Number(c.kept) - Number(c.worked_out)) * 100) === 0 ? 'AGREES' : 'ROUNDING');
const runChecks = async () => {
    const t = today();
    const glService = require('./glService');
    const share = require('./shareCapitalService');
    const R = await stats.readRange({});
    const [v, o, rec, pl, change, held, b] = await Promise.all([
        stats.valueAt(t), share.getOverview(), require('./recordChecksService').getRecordChecks(), stats.pledging(R), stats.valueChange(R), stats.holdings(), budget.getBudget(),
    ]);
    const out = [];
    const add = (key, label, kept, worked, detail = null, tolerance = ROUNDING) => {
        const c = { key, label, kept: r2(kept), worked_out: r2(worked), ok: Math.abs(Math.round(Number(kept) * 100) - Math.round(Number(worked) * 100)) <= Math.round(tolerance * 100), detail };
        out.push({ ...c, state: stateOf(c) });
    };
    if (!v) return out; // nothing recorded yet
    const e = v.equity;
    add('BALANCE', 'The balance sheet: what is owned equals what is owed plus equity', e.totalAssets, r2(e.totalLiabilities + e.totalEquity));
    if (e.cashReconciliation.actualCash !== null) add('CASH', 'Cash in the books equals the balances of the accounts', e.cashReconciliation.ledgerCash, e.cashReconciliation.actualCash, null, 1);
    add('SHARES', 'The members\' shares together equal the shares in issue', o.members.reduce((s, m) => s + m.shares, 0), v.shares);
    if (o.reconciliation && o.currencyCode === v.nav.currencyCode) { // shares kept in the currency of the books
        add('SHARE_CAPITAL', 'Share capital in the books equals the share register', o.reconciliation.ledger3000, o.reconciliation.allotments3000);
        add('CREDIT', 'Members\' money waiting for shares equals their credit', o.reconciliation.ledger3020, o.reconciliation.memberCredit);
    }
    const bad = (rows) => rows.filter((r) => !r.ok);
    const list = (rows) => (rows.length ? rows.slice(0, 5).map((r) => r.name).join(', ') : null);
    add('INVESTMENTS', 'Every investment equals its entries', bad(rec.investments).length, 0, list(bad(rec.investments)));
    add('FUNDS', 'Every money market fund equals its entries', bad(rec.funds).length, 0, list(bad(rec.funds)));
    add('PROJECTS', 'Every project equals its entries', bad(rec.projects).length, 0, list(bad(rec.projects)));
    add('COLLECTED', 'What the members paid equals what the goals collected', pl.members.reduce((s, m) => s + m.paid, 0), pl.collected, null, 0.05 * Math.max(1, pl.members.length));
    add('VALUE_CHANGE', 'New shares, income, costs and dividends together explain the change in value', change.change, r2(change.steps.reduce((s, x) => s + x.ugx, 0)), null, 0.05);
    add('HOLDINGS', 'The investments listed one by one equal the total held', held.items.reduce((s, i) => s + i.value, 0), held.total, null, 0.05 * Math.max(1, held.items.length));
    // v1.100.0 — what is left for exchange rates equals the exchange effect of the Cash Flow Statement
    const flow = await require('./statisticsPagesService').cashFlow(R);
    add('CASH_FLOW', 'Where the cash went agrees with the Cash Flow Statement', flow.fx, flow.statement_fx, null, 1);
    const is = (await glService.computeIncomeStatement({ fromDate: b.year.start, toDate: t < b.year.end ? t : b.year.end, basis: glService.BASIS.FUNCTIONAL })).byCurrency[0];
    add('INCOME_STATEMENT', 'The budget page ends on the profit of the Income Statement', b.result.profit, is ? is.netIncome : 0);
    // v1.102.1 — the two ledgers against the balances the system keeps
    const ledger = require('./memberLedgerService'); const whole = { from: null, to: null };
    const sv = (await ledger.savingsLedger(null, whole)).ledgers;
    add('SAVINGS_LEDGER', 'Every member\'s savings equal the member\'s movements', sv.reduce((s, l) => s + l.differ.length + l.unknown.length, 0), 0, null, 0);
    const sf = await ledger.sideFundAll(whole);
    add('SIDE_FUND_LEDGER', 'The side fund equals its movements', sf.balance_kept, sf.balance_now);
    await query('DELETE FROM statistics_checks WHERE run_on = $1 AND check_key <> ALL($2::text[])', [t, out.map((c) => c.key)]);
    for (const c of out) await query(`
        INSERT INTO statistics_checks (check_key, run_on, label, ok, kept, worked_out, detail) VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (check_key, run_on) DO UPDATE SET label = EXCLUDED.label, ok = EXCLUDED.ok, kept = EXCLUDED.kept, worked_out = EXCLUDED.worked_out, detail = EXCLUDED.detail, ran_at = NOW()`,
    [c.key, t, c.label, c.ok, c.kept, c.worked_out, c.detail]);
    return out;
};
const lastChecks = async () => {
    const rows = (await query(`SELECT check_key, label, ok, kept::float8 AS kept, worked_out::float8 AS worked_out, detail, ran_at FROM statistics_checks WHERE run_on = (SELECT MAX(run_on) FROM statistics_checks) ORDER BY ran_at, check_key`)).rows.map((c) => ({ ...c, state: stateOf(c) }));
    return { ran_at: rows.length ? rows[rows.length - 1].ran_at : null, total: rows.length, ok: rows.filter((r) => r.ok).length, rows };
};

// ------------------------------------------------------------
// LOOKING FOR UNUSUAL FIGURES
//   each: { rule, subject, level?, audience?, title, body, link, figure, about }
// ------------------------------------------------------------
const look = async (checks) => {
    const found = [];
    const R = await stats.readRange({});
    const all = Object.fromEntries((await rules()).map((r) => [r.rule_key, r]));
    const on = (k) => all[k] && all[k].is_on;
    const lim = (k) => Number(all[k].limit_value);

    if (on('HOLDING_SHARE')) {
        const h = await stats.holdings();
        const who = Object.fromEntries((await query(`SELECT 'INVESTMENT:' || id AS k, ARRAY_REMOVE(ARRAY[created_by, responsible_user_id], NULL) AS u FROM investments UNION ALL SELECT 'MMF:' || id, ARRAY[created_by] FROM mmf_accounts`)).rows.map((r) => [r.k, r.u]));
        for (const i of h.items) if (i.share_pct !== null && i.share_pct > lim('HOLDING_SHARE')) {
            found.push({ rule: 'HOLDING_SHARE', subject: `${i.kind}:${i.id}`, figure: i.share_pct, about: who[`${i.kind}:${i.id}`] || [], link: i.kind === 'MMF' ? `/mmf/${i.id}` : `/investments/${i.id}`,
                title: `${i.name} is ${i.share_pct}% of the company`, body: `UGX ${money(i.value)} of UGX ${money(h.company)}. Limit: ${lim('HOLDING_SHARE')}%.` });
        }
    }
    if (on('TRANSFER_RATE')) {
        const tr = await stats.transfers(R);
        for (const t of tr.list) if (t.gap_pct !== null && -t.gap_pct > lim('TRANSFER_RATE')) {
            found.push({ rule: 'TRANSFER_RATE', subject: `T:${t.id}`, figure: -t.gap_pct, about: [t.created_by], link: '/transfers', title: `A transfer rate ${Math.abs(t.gap_pct).toFixed(1)}% below Bank of Uganda`,
                body: `${day(t.date)}: ${t.sent_code} ${t.sent.toLocaleString('en-GB')} at ${t.rate.toLocaleString('en-GB')}; the official rate was ${t.official.toLocaleString('en-GB')}. That is UGX ${money(t.less_ugx)} less. Limit: ${lim('TRANSFER_RATE')}%.` });
        }
    }
    if (on('COST_OVER_BUDGET')) {
        const b = await budget.getBudget();
        if (b.in_force) for (const r of b.rows) {
            if (r.nature !== 'EXPENSE' || r.to_date.difference < Number(all.COST_OVER_BUDGET.min_amount)) continue;
            const planned = r.to_date.planned;
            if (r.to_date.actual < planned * lim('COST_OVER_BUDGET')) continue;
            const name = r.name.split(/ [›>/] /).pop();
            found.push({ rule: 'COST_OVER_BUDGET', subject: `${b.year.end_year}:${r.key}`, figure: planned > 0 ? r2(r.to_date.actual / planned) : null, link: `/budget?year=${b.year.end_year}`,
                title: planned > 0 ? `${name} is at ${(r.to_date.actual / planned).toFixed(1)} times its budget` : `${name} has no budget`,
                body: planned > 0 ? `UGX ${money(r.to_date.actual)} spent, ${money(planned)} planned to date. Limit: ${lim('COST_OVER_BUDGET')} times.` : `UGX ${money(r.to_date.actual)} was spent since ${day(b.year.start)}, and nothing was planned to date.` });
        }
    }
    if (on('LATE_IN_A_ROW')) {
        const back = await stats.readRange({ range: 'all' });
        const pl = await stats.pledging(back);
        for (const m of pl.members) {
            let run = 0; let first = null; let last = null;
            for (const x of [...m.months].reverse()) {
                if (x.state === 'OPEN' || (x.state === 'NOTHING' && !run) || x.state === 'WITHOUT_PLEDGE') { if (run) break; continue; }
                if (!['LATE', 'UNPAID'].includes(x.state)) break;
                run += 1; first = x.month; last = last || x.month;
            }
            if (run >= lim('LATE_IN_A_ROW')) found.push({ rule: 'LATE_IN_A_ROW', subject: `U:${m.user_id}`, audience: 'OFFICERS', figure: run, about: [m.user_id], link: '/statistics/member-by-member',
                title: `A member paid late ${run} months in a row`, body: `${m.name}: ${monthName(first)} to ${monthName(last)}. Limit: ${lim('LATE_IN_A_ROW')} months.` });
        }
    }
    if (on('REQUEST_WAITING')) {
        const rows = (await query(`SELECT q.id, q.title, q.requested_by, q.created_at::date::text AS d, r.reference_code FROM requisitions q JOIN references_registry r ON r.id = q.reference_id WHERE q.status = 'PENDING' AND q.created_at < NOW() - ($1 || ' days')::interval ORDER BY q.id`, [lim('REQUEST_WAITING')])).rows;
        for (const q of rows) { const n = daysBetween(q.d, today()); found.push({ rule: 'REQUEST_WAITING', subject: `Q:${q.id}`, audience: 'OFFICERS', figure: n, about: [], link: '/requisitions', title: `A request has waited ${n} days`, body: `${q.reference_code}: ${q.title}. Sent on ${day(q.d)}. Limit: ${lim('REQUEST_WAITING')} days.` }); }
    }
    if (on('HIGH_COST_MONTH')) {
        const c = await stats.costs(await stats.readRange({ range: 'all' }));
        const now = today().slice(0, 7);
        const past = c.months.filter((m) => m.month < now && m.ugx > 0.004);
        const m = c.months.find((x) => x.month === now && x.ugx > 0) ? c.months.find((x) => x.month === now) : null;
        for (const x of [m, past[past.length - 1]].filter(Boolean)) {
            const before = past.filter((p) => p.month < x.month).slice(-12).map((p) => p.ugx);
            if (before.length < 6) continue;
            const normal = median(before);
            if (x.ugx >= normal * lim('HIGH_COST_MONTH') && x.ugx - normal >= Number(all.HIGH_COST_MONTH.min_amount)) found.push({ rule: 'HIGH_COST_MONTH', subject: `M:${x.month}`, figure: r2(x.ugx / normal), link: '/statistics/figure/costs', title: 'An unusually high month of running costs', body: `UGX ${money(x.ugx)} in ${monthName(x.month)}; a normal month is ${money(normal)}.` });
        }
    }
    if (on('OWN_APPROVAL')) found.push(...(await ownApprovals()));
    if (on('BOOKS_DISAGREE')) for (const c of checks || []) if (!c.ok) {
        const counted = ['INVESTMENTS', 'FUNDS', 'PROJECTS', 'SAVINGS_LEDGER'].includes(c.key);
        found.push({ rule: 'BOOKS_DISAGREE', subject: c.key, level: counted ? 'WARNING' : 'CRITICAL', audience: 'OFFICERS', figure: r2(c.kept - c.worked_out), link: c.key === 'SAVINGS_LEDGER' ? '/savings?tab=ledger&who=all' : counted ? '/reports/record-checks' : '/statistics/figure/checks', title: 'Two figures that must be the same are not',
            body: counted ? `${c.label}: ${c.kept} differ${c.detail ? ` (${c.detail})` : ''}.` : `${c.label}: ${c.kept.toLocaleString('en-GB')} and ${c.worked_out.toLocaleString('en-GB')}.` });
    }
    if (on('BACKUP_UNTESTED')) {
        const last = (await query(`SELECT MAX(happened_on)::text AS d FROM system_backup_notes WHERE kind = 'RESTORED'`)).rows[0].d;
        const n = last ? daysBetween(last, today()) : null;
        if (n === null || n > lim('BACKUP_UNTESTED')) found.push({ rule: 'BACKUP_UNTESTED', subject: 'BACKUP', audience: 'OFFICERS', figure: n, link: '/backups/put-back', title: 'No backup was tested for a long time', body: n === null ? 'No test of putting a backup back is noted yet. The Admin notes it under Backups.' : `The last test was on ${day(last)}, ${n} days ago. Limit: ${lim('BACKUP_UNTESTED')} days.` });
    }
    if (on('OLD_COMPARISON')) for (const k of Object.values(await stats.benchmarks())) {
        const n = daysBetween(k.as_at, today());
        if (n > lim('OLD_COMPARISON')) found.push({ rule: 'OLD_COMPARISON', subject: k.kind, audience: 'OFFICERS', figure: n, link: '/statistics/figure/growth', title: `The ${k.kind === 'TBILL' ? 'treasury bill' : 'price growth'} figure is old`, body: `It is from ${day(k.as_at)}. Enter the latest one under "How this figure is worked out".` });
    }
    return found.map((x) => ({ level: all[x.rule].level, audience: 'EVERYONE', about: [], ...x }));
};
// One flag per person and day, from the log of blocked attempts of the last 30 days
const ownApprovals = async () => (await query(`
    SELECT a.user_id, a.created_at::date::text AS d, COUNT(*)::int AS n, MIN(a.description) AS what, u.first_name || ' ' || u.last_name AS name FROM audit_log a JOIN users u ON u.id = a.user_id
    WHERE a.action = 'OWN_APPROVAL_BLOCKED' AND a.created_at > NOW() - INTERVAL '30 days' GROUP BY 1, 2, 5`)).rows
    .map((a) => ({ rule: 'OWN_APPROVAL', subject: `U:${a.user_id}:${a.d}`, level: 'CRITICAL', audience: 'OFFICERS', figure: a.n, about: [a.user_id], link: null, title: 'Someone tried to approve their own request',
        body: `${a.name}, ${day(a.d)}${a.n > 1 ? `, ${a.n} times` : ''}. ${a.what}. It still needs a second person.` }));

// ------------------------------------------------------------
// KEEPING THEM
// ------------------------------------------------------------
const people = async (roles) => (await query(`
    SELECT DISTINCT u.id, u.first_name, u.email FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id AND r.name = ANY($1::text[]) WHERE u.is_active ORDER BY u.id`, [roles])).rows;
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const keep = async (found, rulesDone) => withTransaction(async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('statistics_flags'))`);
    const open = (await client.query('SELECT *, figure::float8 AS figure, confirmed_figure::float8 AS confirmed_figure FROM statistics_flags WHERE closed_at IS NULL')).rows;
    const by = new Map(open.map((f) => [`${f.rule_key}|${f.subject_key}`, f]));
    const fresh = [];
    for (const x of found) {
        const k = `${x.rule}|${x.subject}`;
        const old = by.get(k); by.delete(k);
        // the same thing raised and checked before and still standing in the past stays closed work
        if (!old) {
            const r = await client.query(`INSERT INTO statistics_flags (rule_key, subject_key, level, audience, title, body, link, figure, about_users) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
                [x.rule, x.subject, x.level, x.audience, x.title, x.body, x.link, x.figure, x.about.filter(Boolean)]);
            fresh.push(r.rows[0]);
            continue;
        }
        let level = x.level; let again = false;
        if (old.confirmed_at) { if (x.figure > old.confirmed_figure + GROWN) again = true; else level = 'INFO'; }
        await client.query(`UPDATE statistics_flags SET level = $2, title = $3, body = $4, link = $5, figure = $6, about_users = $7, audience = $8, last_seen = NOW()
            ${again ? ', confirmed_by = NULL, confirmed_at = NULL, confirmed_reason = NULL, confirmed_figure = NULL, checked_by = NULL, checked_at = NULL, check_note = NULL, summary_at = NULL' : ''} WHERE id = $1`,
        [old.id, level, x.title, x.body, x.link, x.figure, x.about.filter(Boolean), x.audience]);
    }
    for (const f of by.values()) if (!rulesDone || rulesDone.includes(f.rule_key)) await client.query('UPDATE statistics_flags SET closed_at = NOW() WHERE id = $1', [f.id]);
    return fresh;
});
const tellNow = async () => {
    const rows = (await query(`UPDATE statistics_flags SET told_at = NOW() WHERE level = 'CRITICAL' AND told_at IS NULL AND closed_at IS NULL RETURNING *`)).rows;
    for (const f of rows) {
        const to = await people(f.rule_key === 'OWN_APPROVAL' ? ['Director'] : ['Director', 'Treasurer']);
        await notifyMany(to.filter((p) => !(f.rule_key === 'OWN_APPROVAL' && f.about_users.includes(p.id))), 'STATISTICS_CRITICAL', () => ({ title: f.title, body: f.body, link: '/statistics/look-at', module: 'REPORTS', recordType: 'statistics_flags', recordId: f.id, email: { subject: f.title, html: `<p>${esc(f.body)}</p><p>Open Statistics › Figures to look at.</p>` } }));
    }
};

let running = null;
const run = () => {
    if (!running) running = (async () => {
        if (!(await stats.ready())) return { ready: false };
        const checks = await runChecks();
        const found = await look(checks);
        await keep(found);
        await keepMonths();
        tellNow().catch((e) => logger.error('Statistics: could not tell', { error: e.message }));
        return { ready: true, checks: checks.length, wrong: checks.filter((c) => !c.ok).length, flags: found.length };
    })().finally(() => { running = null; });
    return running;
};
const ownApprovalSeen = async () => { // straight after a blocked attempt
    if (!(await stats.ready())) return;
    const r = (await query(`SELECT is_on FROM statistics_rules WHERE rule_key = 'OWN_APPROVAL'`)).rows[0];
    if (!r || !r.is_on) return;
    await keep(await ownApprovals(), ['OWN_APPROVAL']);
    await tellNow();
};
// The value of a share at each past month end, as worked out that night.
const keepMonths = async () => {
    const R = await stats.readRange({ range: 'all' });
    for (const s of await stats.valueSeries(R)) {
        if (s.date >= today() || s.date !== stats.monthEnd(s.date.slice(0, 7)) || !s.share) continue;
        await query(`INSERT INTO statistics_months (figure_key, month_end, formula, value_ugx, value_eur, parts) VALUES ('share', $1, 1, $2, $3, $4)
            ON CONFLICT (figure_key, month_end, formula) DO UPDATE SET value_ugx = EXCLUDED.value_ugx, value_eur = EXCLUDED.value_eur, parts = EXCLUDED.parts, worked_out_at = NOW()
            WHERE statistics_months.value_ugx IS DISTINCT FROM EXCLUDED.value_ugx OR statistics_months.value_eur IS DISTINCT FROM EXCLUDED.value_eur`, [s.date, s.share.ugx, s.share.eur, JSON.stringify({ company: s.company, shares: s.shares })]);
    }
};
// Mondays: one summary of the open warnings nobody has checked.
const weeklySummary = async () => {
    if (!(await stats.ready())) return 0;
    const rows = (await query(`UPDATE statistics_flags SET summary_at = NOW() WHERE level IN ('WARNING', 'CRITICAL') AND closed_at IS NULL AND checked_at IS NULL RETURNING *`)).rows;
    if (!rows.length) return 0;
    const title = rows.length === 1 ? 'One figure to look at this week' : `${rows.length} figures to look at this week`;
    await notifyMany(await people(['Director', 'Treasurer', 'Assistant Treasurer', 'Secretary']), 'STATISTICS_WEEKLY', () => ({ title, body: rows.slice(0, 5).map((f) => f.title).join('. '), link: '/statistics/look-at', module: 'REPORTS',
        email: { subject: title, html: `<ul>${rows.slice(0, 20).map((f) => `<li><strong>${esc(f.title)}</strong><br>${esc(f.body)}</li>`).join('')}</ul><p>Open Statistics › Figures to look at to check them.</p>` } }));
    return rows.length;
};
// For the monthly report, which goes to every member: nothing about one member.
const forReport = async (from, to) => ((await stats.ready()) ? (await query(`
    SELECT level, title, body FROM statistics_flags WHERE audience = 'EVERYONE' AND level IN ('INFO', 'WARNING') AND first_seen::date <= $2 AND (closed_at IS NULL OR closed_at::date >= $1) ORDER BY (level = 'WARNING') DESC, first_seen LIMIT 20`, [from, to])).rows : []);

// ------------------------------------------------------------
// READING, CHECKING, CONFIRMING, CHANGING A LIMIT
// ------------------------------------------------------------
const holds = (user, roles) => (user.roles || []).some((r) => roles.includes(r));
// a large holding is confirmed, not just checked: that way there is always a reason and the right person
const mayCheck = (user, f) => f.rule_key !== 'HOLDING_SHARE' && holds(user, ['Director', 'Treasurer', 'Assistant Treasurer', 'Admin', ...(f.audience === 'OFFICERS' ? ['Secretary'] : [])]) && !f.about_users.includes(user.id);
const mayConfirm = (user, f) => f.rule_key === 'HOLDING_SHARE' && !f.confirmed_at && holds(user, ['Director', 'Treasurer']) && !f.about_users.includes(user.id);
const list = async (user) => {
    const officer = stats.isOfficer(user);
    const rows = (await query(`
        SELECT f.*, f.figure::float8 AS figure, c.first_name || ' ' || c.last_name AS checked_by_name, k.first_name || ' ' || k.last_name AS confirmed_by_name
        FROM statistics_flags f LEFT JOIN users c ON c.id = f.checked_by LEFT JOIN users k ON k.id = f.confirmed_by
        WHERE (f.closed_at IS NULL OR f.closed_at > NOW() - INTERVAL '180 days') AND ($1 OR f.audience = 'EVERYONE')
        ORDER BY CASE f.level WHEN 'CRITICAL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END, f.first_seen DESC, f.id DESC`, [officer])).rows
        .map((f) => ({ id: f.id, rule_key: f.rule_key, level: f.level, audience: f.audience, title: f.title, body: f.body, link: f.link, figure: f.figure, first_seen: f.first_seen, closed_at: f.closed_at, checked_at: f.checked_at, checked_by_name: f.checked_by_name, check_note: f.check_note,
            confirmed_at: f.confirmed_at, confirmed_by_name: f.confirmed_by_name, confirmed_reason: f.confirmed_reason, can_check: !f.closed_at && !f.checked_at && mayCheck(user, f), can_confirm: !f.closed_at && mayConfirm(user, f), about_me: f.about_users.includes(user.id) }));
    return {
        open: rows.filter((f) => !f.closed_at && !f.checked_at && !f.confirmed_at), done: rows.filter((f) => f.closed_at || f.checked_at || f.confirmed_at),
        rules: await rules(), can_change_limits: holds(user, ['Admin', 'Treasurer']), last_run: (await lastChecks()).ran_at,
    };
};
const counts = async (user) => {
    const l = await list(user);
    const n = (k) => l.open.filter((f) => f.level === k).length;
    return { total: l.open.length, critical: n('CRITICAL'), warning: n('WARNING'), info: n('INFO') };
};
const take = async (client, id, user) => {
    const f = (await client.query('SELECT *, figure::float8 AS figure FROM statistics_flags WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!f || (f.audience === 'OFFICERS' && !stats.isOfficer(user))) throw createError.notFound('This was not found');
    if (f.closed_at) throw createError.badRequest('This is closed: the figure is back to normal.');
    return f;
};
const check = (id, note, user) => withTransaction(async (client) => {
    const f = await take(client, id, user);
    if (f.checked_at) throw createError.badRequest('This is checked already.');
    if (f.about_users.includes(user.id)) throw createError.forbidden('This is about something you recorded or did yourself, so someone else must check it.');
    if (f.rule_key === 'HOLDING_SHARE') throw createError.badRequest('A Director or the Treasurer confirms that a large holding is right.');
    if (!mayCheck(user, f)) throw createError.forbidden('A Director or the Treasury checks this.');
    const why = String(note || '').trim();
    if (why.length < 5) throw createError.badRequest('Say what you found (at least 5 characters).');
    await client.query('UPDATE statistics_flags SET checked_by = $2, checked_at = NOW(), check_note = $3 WHERE id = $1', [id, user.id, why]);
    await logAction(user.id, ACTIONS.STATISTICS_FLAG_CHECKED, MODULES.REPORTS, { recordType: 'statistics_flags', recordId: id, description: `Checked: ${f.title}. ${why}`, client });
});
const confirmHolding = (id, reason, user) => withTransaction(async (client) => {
    const f = await take(client, id, user);
    if (f.rule_key !== 'HOLDING_SHARE') throw createError.badRequest('Only a large holding is confirmed.');
    if (!holds(user, ['Director', 'Treasurer'])) throw createError.forbidden('A Director or the Treasurer confirms this.');
    if (f.about_users.includes(user.id)) throw createError.forbidden('You recorded this investment or are responsible for it, so another Director or the Treasurer must confirm it.');
    if (f.confirmed_at) throw createError.badRequest('This is confirmed already.');
    const why = String(reason || '').trim();
    if (why.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    await client.query(`UPDATE statistics_flags SET level = 'INFO', confirmed_by = $2, confirmed_at = NOW(), confirmed_reason = $3, confirmed_figure = figure WHERE id = $1`, [id, user.id, why]);
    await logAction(user.id, ACTIONS.HOLDING_CONFIRMED, MODULES.REPORTS, { recordType: 'statistics_flags', recordId: id, newValues: { share_pct: f.figure }, description: `Confirmed as right: ${f.title}. ${why}`, client });
});
const changeRule = async (key, { limit_value: v, min_amount: m, is_on: on, reason }, user) => {
    const d = RULES[key];
    if (!d) throw createError.notFound('This limit was not found');
    if (!holds(user, ['Admin', 'Treasurer'])) throw createError.forbidden('The Admin or the Treasurer changes the limits.');
    const why = String(reason || '').trim();
    if (why.length < 5) throw createError.badRequest('Give the reason (at least 5 characters).');
    const old = (await query('SELECT *, limit_value::float8 AS limit_value, min_amount::float8 AS min_amount FROM statistics_rules WHERE rule_key = $1', [key])).rows[0];
    const next = { limit_value: old.limit_value, min_amount: old.min_amount, is_on: on === undefined ? old.is_on : !!on };
    if (d.unit && v !== undefined) {
        const n = Number(v);
        if (!Number.isFinite(n) || n < d.min || n > d.max || (d.whole && !Number.isInteger(n))) throw createError.badRequest(`Enter ${d.whole ? 'a whole number' : 'a number'} from ${d.min} to ${d.max}.`);
        next.limit_value = n;
    }
    if (d.hasMin && m !== undefined) { const n = Number(m); if (!Number.isFinite(n) || n < 0) throw createError.badRequest('Enter an amount of zero or more.'); next.min_amount = n; }
    if (!next.is_on && ['OWN_APPROVAL', 'BOOKS_DISAGREE'].includes(key)) throw createError.badRequest('This one always stays on.');
    if (next.limit_value === old.limit_value && next.min_amount === old.min_amount && next.is_on === old.is_on) throw createError.badRequest('Nothing was changed.');
    await query('UPDATE statistics_rules SET limit_value = $2, min_amount = $3, is_on = $4, updated_by = $5, updated_at = NOW(), update_reason = $6 WHERE rule_key = $1', [key, next.limit_value, next.min_amount, next.is_on, user.id, why]);
    const { limit_value, min_amount, is_on } = old;
    await logAction(user.id, ACTIONS.STATISTICS_LIMIT_CHANGED, MODULES.REPORTS, { recordType: 'statistics_rules', oldValues: { limit_value, min_amount, is_on }, newValues: next, description: `Limit changed (${d.title}): ${next.is_on ? d.words(next) : 'switched off.'} Reason: ${why}` });
    await run().catch((e) => logger.error('Statistics run failed', { error: e.message }));
};
const setComparison = async ({ kind, annual_pct: p, tax_pct: tax, as_at: at, source }, user) => {
    if (!holds(user, ['Admin', 'Treasurer'])) throw createError.forbidden('The Admin or the Treasurer enters this.');
    if (!['TBILL', 'PRICES'].includes(kind)) throw createError.badRequest('Unknown figure');
    const src = String(source || '').trim();
    if (src.length < 5) throw createError.badRequest('Say where the figure comes from (at least 5 characters).');
    if (String(at) > today()) throw createError.badRequest('The date cannot be in the future.');
    await query(`INSERT INTO statistics_benchmarks (kind, annual_pct, tax_pct, as_at, source, set_by) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (kind, as_at) DO UPDATE SET annual_pct = EXCLUDED.annual_pct, tax_pct = EXCLUDED.tax_pct, source = EXCLUDED.source, set_by = EXCLUDED.set_by, created_at = NOW()`, [kind, p, kind === 'TBILL' ? (tax ?? 20) : 0, at, src, user.id]);
    await logAction(user.id, ACTIONS.STATISTICS_COMPARISON_SET, MODULES.REPORTS, { recordType: 'statistics_benchmarks', description: `${kind === 'TBILL' ? 'Treasury bill' : 'Price growth'}: ${p}% a year as at ${at} (${src})` });
    await run().catch(() => {});
};

module.exports = { run, runChecks, lastChecks, ownApprovalSeen, weeklySummary, forReport, list, counts, check, confirmHolding, changeRule, setComparison, rules };
