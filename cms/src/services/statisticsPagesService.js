// ============================================================
// STATISTICS, THE OTHER PAGES (v1.100.0)
//   moneyPage       where the cash went, floor, budget, costs, transfer rates
//   investmentsPage value, growth, when money comes back, spread, income, tax
//   officePage      money requests, meetings, decisions, registers, controls
// Every figure comes from statisticsService or straight from the records;
// a figure shown on two pages is asked for once, in one place.
// ============================================================
const { query } = require('../config/database');
const glService = require('./glService');
const fxService = require('./fxService');
const budget = require('./budgetService');
const stats = require('./statisticsService');

const { r2, today, daysBetween, median, remember } = stats;
const num = (v) => (v === null || v === undefined ? 0 : parseFloat(v));
const sum = (xs, f = (x) => x) => r2(xs.reduce((s, x) => s + f(x), 0));

// ------------------------------------------------------------
// WHERE THE CASH WENT: every entry on the cash accounts, by what stands
// against it in the general ledger. What is left between the two cash
// balances is the change in exchange rates, and must equal the exchange
// effect of the Cash Flow Statement (a nightly check).
// ------------------------------------------------------------
const GROUPS = [
    ['members', 'Members paid in for shares', ['3000', '3010', '3020']],
    ['earned', 'Investment income and interest', ['4000', '4100']],
    ['fines', 'Fines paid', ['4400']],
    ['kept', 'Savings, deposits and side fund', ['2100', '2200', '2400', '4300', '5200']],
    ['other', 'Grants and other income', ['2300', '4200', '4500']],
    ['loans', 'Loans', ['1100', '2000', '5100']],
    ['costs', 'Running costs', null],
    ['tax', 'Tax', ['1500', '1510', '2500', '2510', '5700', '5710', '5720']],
    ['dividends', 'Dividends', ['3100']],
    ['invested', 'Put into investments', ['1300', '1400']],
];
const cashFlow = (R) => remember(`cashflow:${R.start}:${R.to}`, async () => {
    const f = await stats.fxContext();
    const { accounts } = await glService.getChartOfAccounts();
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const [{ lines }, opening, closing, cf] = await Promise.all([
        glService.getLedgerLines({ basis: glService.BASIS.FUNCTIONAL, fromDate: R.start, toDate: R.to }),
        glService.computeCashPositionThrough({ date: fxService.dayBefore(R.start), basis: glService.BASIS.FUNCTIONAL }),
        glService.computeCashPositionThrough({ date: R.to, basis: glService.BASIS.FUNCTIONAL }),
        glService.computeCashFlowStatement({ fromDate: R.start, toDate: R.to, basis: glService.BASIS.FUNCTIONAL }),
    ]);
    const pairs = new Map();
    for (const l of lines) if (l.sourceType === 'TRANSACTION') { if (!pairs.has(l.sourceId)) pairs.set(l.sourceId, {}); pairs.get(l.sourceId)[l.lineRole] = l; }
    const at = Object.fromEntries(GROUPS.map(([k]) => [k, 0]));
    for (const p of pairs.values()) {
        if (!p.A || !p.B) continue;
        const code = byId.get(p.B.glAccountId)?.code;
        if (['1000', '1050'].includes(code)) continue; // between the company's own accounts
        const g = GROUPS.find(([, , codes]) => codes && codes.includes(code)) || GROUPS.find(([k]) => k === 'costs');
        at[g[0]] += p.A.debit - p.A.credit;
    }
    const steps = GROUPS.map(([key, label]) => ({ key, label, ugx: r2(at[key]) }));
    const moved = sum(steps, (s) => s.ugx);
    const fx = r2(closing.cash - opening.cash - moved);
    const b = cf.byCurrency[0];
    const out = [...steps, { key: 'fx', label: 'Exchange rates', ugx: fx }].filter((s) => Math.abs(s.ugx) >= 0.005);
    return { from: f.pair(opening.cash, fxService.dayBefore(R.start)), to: f.pair(closing.cash, R.to), steps: out, fx, statement_fx: b ? r2(b.fxEffectOnCash + b.internalTransfersNet) : 0 };
});

const moneyPage = async (R) => {
    const f = await stats.fxContext();
    const [flow, cash, cost, normal, tr, hold] = await Promise.all([cashFlow(R), stats.cash(), stats.costs(R), stats.normalMonth(), stats.transfers(R), stats.holdings()]);
    const limit = Number((await query(`SELECT limit_value FROM statistics_rules WHERE rule_key = 'TRANSFER_RATE'`)).rows[0]?.limit_value || 2);
    const times = Number((await query(`SELECT limit_value FROM statistics_rules WHERE rule_key = 'COST_OVER_BUDGET'`)).rows[0]?.limit_value || 1.5);
    const b = await budget.getBudget(R.year);
    const rows = b.in_force ? b.rows.filter((r) => r.nature === 'EXPENSE' && (r.to_date.planned || r.to_date.actual)).map((r) => ({ name: r.name.split(/ [›>/] /).pop(), planned: r2(r.to_date.planned), actual: r2(r.to_date.actual) })).sort((x, y) => Math.max(y.planned, y.actual) - Math.max(x.planned, x.actual)) : [];
    // cash (without members' savings) and what is held, by the currency it is in
    const cur = {};
    for (const a of cash.accounts) cur[a.currency_code] = (cur[a.currency_code] || 0) + (f.toF(a.balance, [...f.currencyCodeById].find(([, c]) => c === a.currency_code)[0]) || 0);
    const which = Object.fromEntries((await query(`SELECT 'INVESTMENT:' || id AS k, currency_id FROM investments UNION ALL SELECT 'MMF:' || id, currency_id FROM mmf_accounts`)).rows.map((r) => [r.k, f.currencyCodeById.get(r.currency_id)]));
    for (const i of hold.items) { const c = which[`${i.kind}:${i.id}`] || f.F.code; cur[c] = (cur[c] || 0) + i.value; }
    const total = Object.values(cur).reduce((s, x) => s + x, 0);
    return {
        range: R, accounts: cash.accounts.map((a) => ({ ...a, side: f.pair(f.toF(a.balance, [...f.currencyCodeById].find(([, c]) => c === a.currency_code)[0])) })), flow,
        room: { free: cash.free, months: cash.months_of_costs, promised: cash.promised, deposits: cash.deposits },
        budget: b.in_force ? { label: b.year.label, rows, planned: r2(b.expense.to_date.planned), actual: r2(b.expense.to_date.actual), times } : null,
        costs: { months: cost.months, total: cost.total, normal: normal.ugx }, transfers: { list: tr.list, compared: tr.compared, lost: tr.lost, limit },
        currencies: Object.entries(cur).filter(([, x]) => x > 0.5).sort((x, y) => y[1] - x[1]).map(([code, x]) => ({ code, ugx: r2(x), pct: Math.round((x / total) * 1000) / 10 })),
    };
};

// ------------------------------------------------------------
// INVESTMENTS
// ------------------------------------------------------------
const KIND = { BOND: 'Bonds', TREASURY_BILL: 'Treasury bills', MMF: 'Money market funds', BANK: 'Bank interest', STANDARD: 'Other investments' };
const kindOf = (t) => (KIND[t] ? t : 'STANDARD');
const income = (R) => remember(`income:${R.start}:${R.to}`, async () => {
    const { accounts } = await glService.getChartOfAccounts();
    const code = new Map(accounts.map((a) => [a.id, a.code]));
    const type = new Map((await query('SELECT id, investment_type FROM investments')).rows.map((r) => [r.id, r.investment_type]));
    const { lines } = await glService.getLedgerLines({ basis: glService.BASIS.FUNCTIONAL, fromDate: R.start, toDate: R.to });
    const by = {}; const get = (k) => (by[k] = by[k] || { kind: k, label: KIND[k], gross: 0, tax: 0 });
    for (const l of lines) {
        const c = code.get(l.glAccountId); const amt = (l.credit || 0) - (l.debit || 0);
        const k = l.investmentId ? kindOf(type.get(l.investmentId)) : String(l.sourceType).startsWith('MMF') ? 'MMF' : c === '4000' ? 'BANK' : 'STANDARD';
        if (c === '4100' || c === '4000') get(k).gross += amt; else if (c === '5700') get(k).tax -= amt;
    }
    const rows = Object.values(by).map((r) => ({ ...r, gross: r2(r.gross), tax: r2(r.tax), net: r2(r.gross - r.tax) })).filter((r) => Math.abs(r.gross) >= 0.005 || Math.abs(r.tax) >= 0.005).sort((x, y) => y.net - x.net);
    return { rows, gross: sum(rows, (r) => r.gross), tax: sum(rows, (r) => r.tax), net: sum(rows, (r) => r.net) };
});
const SOURCES = { BOND_COUPON: 'Bonds', TREASURY_BILL: 'Treasury bills', MMF: 'Money market funds', BANK_INTEREST: 'Bank interest', DIVIDEND_RECEIVED: 'Dividends received' };
const taxWithheld = async (R) => {
    const rows = (await query(`
        SELECT s.source_type, COALESCE(s.tax_functional, 0)::float8 AS withheld, (s.certificate_received_at IS NOT NULL OR s.certificate_document_id IS NOT NULL OR COALESCE(s.certificate_number, '') <> '') AS proof,
               (CASE WHEN b.id IS NOT NULL AND s.tax_amount > 0 THEN b.tax_amount / s.tax_amount * s.tax_functional ELSE COALESCE(s.gross_functional, 0) * COALESCE(s.rate, 0) / 100 END)::float8 AS expected
        FROM tax_at_source s LEFT JOIN bond_coupons b ON b.id = s.bond_coupon_id WHERE s.status = 'ACTIVE' AND s.deduction_date BETWEEN $1 AND $2`, [R.start, R.to])).rows;
    const by = {};
    for (const r of rows) { const l = SOURCES[r.source_type] || 'Other income'; const x = by[l] = by[l] || { label: l, expected: 0, withheld: 0, n: 0, proof: 0 }; x.expected += r.expected; x.withheld += r.withheld; x.n += 1; if (r.proof) x.proof += 1; }
    const list = Object.values(by).map((x) => ({ ...x, expected: r2(x.expected), withheld: r2(x.withheld) }));
    return { rows: list, expected: sum(list, (x) => x.expected), withheld: sum(list, (x) => x.withheld), n: rows.length, proof: rows.filter((r) => r.proof).length };
};
const BUCKETS = [['Any day', null], ['0–3 mo', 91], ['3–6 mo', 182], ['6–12 mo', 365], ['1–3 yr', 1096], ['3–10 yr', 3653], ['Later', Infinity]];
const comesBack = async () => {
    const f = await stats.fxContext(); const t = today(); const h = await stats.holdings();
    const inv = new Map((await query(`SELECT i.id, i.investment_type, i.currency_id, i.face_value, i.expected_end_date::text AS d FROM investments i`)).rows.map((r) => [r.id, r]));
    const items = []; let undated = 0; const names = [];
    for (const i of h.items) {
        if (i.kind === 'MMF') { items.push({ name: i.name, days: null, ugx: i.value }); continue; }
        const x = inv.get(i.id);
        if (!x || !x.d) { undated = r2(undated + i.value); names.push(i.name); continue; }
        const back = ['BOND', 'TREASURY_BILL'].includes(x.investment_type) && num(x.face_value) > 0 ? f.toF(x.face_value, x.currency_id) : i.value;
        items.push({ name: i.name, days: Math.max(0, daysBetween(t, x.d)), date: x.d, ugx: back });
    }
    for (const c of (await query(`SELECT b.net_amount, b.due_date::text AS d, i.currency_id, i.name FROM bond_coupons b JOIN investments i ON i.id = b.investment_id WHERE b.status = 'PENDING' AND i.status = 'ACTIVE'`)).rows) items.push({ name: `${c.name}, interest`, days: Math.max(0, daysBetween(t, c.d)), date: c.d, ugx: f.toF(c.net_amount, c.currency_id) });
    const where = (d) => (d === null ? 0 : BUCKETS.findIndex(([, max], i) => i > 0 && d <= max));
    const buckets = BUCKETS.map(([label], n) => ({ label, ugx: sum(items.filter((i) => where(i.days) === n), (i) => i.ugx) }));
    return { buckets: buckets.filter((b, i) => i < 6 || b.ugx > 0), undated, undated_names: names };
};
const investmentsPage = async (R) => {
    const [now, change, grow, series, hold, cash, inc, tax, back, next] = await Promise.all([stats.valueAt(R.to), stats.valueChange(R), stats.growth(R), stats.valueSeries(R), stats.holdings(), cashFlow(R), income(R), taxWithheld(R), comesBack(), stats.nextMoney()]);
    const s = series.filter((x) => x.share);
    const bm = grow ? grow.sources : {};
    const line = (k, d) => (bm[k] ? r2(bm[k].annual_pct * (1 - bm[k].tax_pct / 100) * (d / 365)) : null);
    const lines = s.map((x) => { const d = daysBetween(s[0].date, x.date); return { date: x.date, share: r2((x.share.ugx / s[0].share.ugx - 1) * 100), tbill: line('TBILL', d), prices: line('PRICES', d) }; });
    const limit = Number((await query(`SELECT limit_value FROM statistics_rules WHERE rule_key = 'HOLDING_SHARE'`)).rows[0]?.limit_value || 40);
    const value = now ? now.company.ugx : 0;
    const debt = hold.items.filter((i) => ['BOND', 'TREASURY_BILL'].includes(i.type));
    const cashUgx = (await stats.valueAt(today()))?.parts.find((p) => /^Cash/.test(p.label))?.ugx || 0;
    return {
        range: R, company: now?.company || null, share: now?.share || null, shares: now?.shares || 0, change, growth: grow, lines, held: hold.total, limit,
        spread: [...hold.items.map((i) => ({ name: i.name, pct: i.share_pct, ugx: i.value, link: i.kind === 'MMF' ? `/mmf/${i.id}` : `/investments/${i.id}` })), { name: 'Cash', pct: hold.company > 0 ? Math.round((cashUgx / hold.company) * 1000) / 10 : null, ugx: cashUgx, cash: true }],
        debt: { count: debt.length, of: hold.items.length, pct: hold.company > 0 ? Math.round((sum(debt, (i) => i.value) / hold.company) * 1000) / 10 : null },
        back, next, income: inc, tax, put_in: r2(-(cash.steps.find((x) => x.key === 'invested')?.ugx || 0)),
    };
};

// ------------------------------------------------------------
// OFFICE AND GOVERNANCE
// ------------------------------------------------------------
// Days between two moments with Saturdays and Sundays left out (Kampala time).
const workingDays = (a, b) => {
    let t = new Date(a).getTime() + 3 * 3600000; const end = new Date(b).getTime() + 3 * 3600000; let ms = 0;
    while (t < end) { const next = Math.min(end, (Math.floor(t / 86400000) + 1) * 86400000); const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) ms += next - t; t = next; }
    return ms / 86400000;
};
const mid = (xs) => (xs.length ? Math.round(median(xs) * 10) / 10 : null);
const officePage = async (R) => {
    const p = [R.start, R.to];
    const q = async (sql, args = p) => (await query(sql, args)).rows;
    const reqs = await q(`SELECT status, created_at, reviewed_at, released_at, acknowledged_at, COALESCE(legacy_one_step, FALSE) AS one_step FROM requisitions WHERE requisition_type = 'EXPENSE' AND status <> 'CANCELLED' AND (created_at AT TIME ZONE 'Africa/Kampala')::date BETWEEN $1 AND $2`);
    const n = (...s) => reqs.filter((x) => s.includes(x.status)).length;
    const steps = reqs.filter((x) => !x.one_step);
    const wait = Number((await q(`SELECT limit_value FROM statistics_rules WHERE rule_key = 'REQUEST_WAITING'`, []))[0]?.limit_value || 7);
    const meetings = (await q(`
        SELECT m.id, m.title, m.meeting_type, m.meeting_date::text AS date, m.status, m.notice_days_given, m.notice_days_required, m.short_notice_consent, m.quorum_required, m.quorum_at_opening,
               COUNT(a.id) FILTER (WHERE a.capacity <> 'IN_ATTENDANCE')::int AS asked, COUNT(a.id) FILTER (WHERE a.capacity <> 'IN_ATTENDANCE' AND a.status IN ('PRESENT', 'PRESENT_VIRTUAL', 'BY_PROXY'))::int AS present, COUNT(a.id) FILTER (WHERE a.capacity <> 'IN_ATTENDANCE' AND a.status = 'BY_PROXY')::int AS proxy
        FROM company_meetings m LEFT JOIN meeting_attendance a ON a.meeting_id = m.id WHERE m.status = 'CLOSED' AND m.meeting_type IN ('AGM', 'EGM', 'BOARD') AND m.meeting_date BETWEEN $1 AND $2 GROUP BY m.id ORDER BY m.meeting_date, m.id`))
        .map((m) => ({ ...m, quorum: m.quorum_required === null ? null : (m.quorum_at_opening ?? m.present) >= m.quorum_required, notice_ok: m.notice_days_given === null || m.notice_days_required === null ? null : m.short_notice_consent || m.notice_days_given >= m.notice_days_required }));
    const res = (await q(`SELECT COUNT(*) FILTER (WHERE result = 'CARRIED')::int AS carried, COUNT(*) FILTER (WHERE result IN ('CARRIED', 'LOST'))::int AS decided, COUNT(*) FILTER (WHERE filing_required AND result = 'CARRIED')::int AS to_file, COUNT(*) FILTER (WHERE filing_required AND result = 'CARRIED' AND filed_on IS NOT NULL)::int AS filed,
            COUNT(*) FILTER (WHERE filing_required AND result = 'CARRIED' AND filed_on IS NULL AND filing_due_date < CURRENT_DATE)::int AS overdue FROM meeting_resolutions WHERE COALESCE(passed_on, created_at::date) BETWEEN $1 AND $2`))[0];
    // registers are as they stand today, whatever time is shown
    const reg = (await q(`
        WITH p AS (SELECT u.id, (COALESCE(u.phone, '') <> '' AND COALESCE(u.address, '') <> '' AND COALESCE(u.id_number, '') <> '') AS full_details, COALESCE(u.tin, '') <> '' AS has_tin,
                          COALESCE((SELECT SUM(shares) FROM share_allotments s WHERE s.user_id = u.id AND s.status = 'ACTIVE'), 0) AS shares, ARRAY(SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND ur.revoked_at IS NULL) AS roles
                   FROM users u WHERE u.is_active), t AS (SELECT SUM(shares) AS all_shares FROM p)
        SELECT COUNT(*) FILTER (WHERE shares > 0)::int AS members, COUNT(*) FILTER (WHERE shares > 0 AND full_details)::int AS members_ok,
               COUNT(*) FILTER (WHERE roles && ARRAY['Director', 'Secretary']::varchar[])::int AS officers, COUNT(*) FILTER (WHERE roles && ARRAY['Director', 'Secretary']::varchar[] AND full_details AND has_tin)::int AS officers_ok,
               COUNT(*) FILTER (WHERE shares > 0 AND shares >= t.all_shares * 0.1)::int AS owners, COUNT(*) FILTER (WHERE shares > 0 AND shares >= t.all_shares * 0.1 AND has_tin AND full_details)::int AS owners_ok FROM p, t`, []))[0];
    const allot = (await q(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE return_filed_at IS NOT NULL)::int AS filed, COUNT(*) FILTER (WHERE return_filed_at IS NULL AND return_due_date < CURRENT_DATE)::int AS overdue FROM share_allotments WHERE status = 'ACTIVE' AND return_due_date IS NOT NULL`, []))[0];
    const signed = (await q(`SELECT created_at, signed_at FROM document_signatures WHERE status = 'SIGNED' AND signed_at IS NOT NULL AND (signed_at AT TIME ZONE 'Africa/Kampala')::date BETWEEN $1 AND $2`)).map((x) => (new Date(x.signed_at) - new Date(x.created_at)) / 86400000);
    const waiting = (await q(`SELECT COUNT(*)::int AS n, MIN(s.created_at) AS oldest FROM document_signatures s WHERE s.status = 'PENDING' AND (s.target_type NOT ILIKE 'doc%' OR EXISTS (SELECT 1 FROM documents d WHERE d.id = s.target_id AND d.status IN ('DRAFT', 'FINAL')))`, []))[0];
    const people = (await q(`SELECT COUNT(DISTINCT u.id)::int AS n, COUNT(DISTINCT u.id) FILTER (WHERE EXISTS (SELECT 1 FROM esign_consents c WHERE c.user_id = u.id AND c.status = 'ACTIVE' AND CURRENT_DATE BETWEEN c.valid_from AND c.valid_until))::int AS ok FROM users u JOIN user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL JOIN roles r ON r.id = ur.role_id AND r.name <> 'Auditor' WHERE u.is_active`, []))[0];
    const filed = (await q(`SELECT COUNT(*)::int AS n FROM documents WHERE status IN ('DRAFT', 'FINAL') AND unused_status IS NULL AND created_at::date BETWEEN $1 AND $2`))[0].n;
    const finals = (await q(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM document_signatures s WHERE s.target_id = l.document_id AND s.target_type ILIKE 'doc%' AND s.status = 'SIGNED'))::int AS signed FROM lifecycle_reports l WHERE l.stage = 'FINAL' AND l.superseded_at IS NULL`, []))[0];
    // controls
    const own = (await q(`SELECT
        (SELECT COUNT(*) FROM requisitions WHERE reviewed_by = requested_by AND status IN ('APPROVED', 'RELEASED', 'ACKNOWLEDGED') AND reviewed_at::date BETWEEN $1 AND $2)::int + (SELECT COUNT(*) FROM budget_versions WHERE decided_by = prepared_by AND decided_at::date BETWEEN $1 AND $2)::int
          + (SELECT COUNT(*) FROM reversal_requests WHERE decided_by = requested_by AND status = 'APPROVED' AND decided_at::date BETWEEN $1 AND $2)::int AS n,
        (SELECT COUNT(*) FROM audit_log WHERE action = 'OWN_APPROVAL_BLOCKED' AND created_at::date BETWEEN $1 AND $2)::int AS blocked`))[0];
    const reopened = (await q(`SELECT COUNT(*)::int AS n FROM accounting_period_events WHERE action ILIKE '%REOPEN%' AND at::date BETWEEN $1 AND $2`))[0].n;
    const tx = (await q(`SELECT COUNT(*) FILTER (WHERE NOT is_reversal)::int AS n, COUNT(*) FILTER (WHERE is_reversed)::int AS reversed FROM transactions WHERE status IN ('POSTED', 'REVERSED') AND value_date BETWEEN $1 AND $2`))[0];
    const bare = (await q(`
        SELECT COUNT(*)::int AS n FROM transactions t WHERE t.status = 'POSTED' AND t.transaction_type = 'DEBIT' AND t.inflow_type = 'EXPENSE' AND NOT t.is_reversal AND NOT COALESCE(t.is_reversed, FALSE) AND t.value_date BETWEEN $1 AND $2 AND t.value_date < CURRENT_DATE - 14
          AND NOT EXISTS (SELECT 1 FROM transaction_document_links l WHERE l.transaction_id = t.id AND l.removed_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM requisitions q JOIN requisition_document_links l ON l.requisition_id = q.id AND l.removed_at IS NULL WHERE q.transaction_id = t.id)
          AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.related_record_type ILIKE 'transaction%' AND d.related_record_id = t.id AND d.status <> 'DELETED')`))[0].n;
    const closed = (await q(`SELECT period_month::text AS m, closed_at FROM accounting_periods WHERE status <> 'OPEN' AND closed_at IS NOT NULL AND period_month BETWEEN $1 AND $2`)).map((x) => Math.max(0, daysBetween(stats.monthEnd(x.m.slice(0, 7)), new Date(new Date(x.closed_at).getTime() + 3 * 3600000).toISOString().slice(0, 10))));
    return {
        range: R,
        requests: { asked: reqs.length, approved: n('APPROVED', 'RELEASED', 'ACKNOWLEDGED', 'REVERSED'), released: n('RELEASED', 'ACKNOWLEDGED', 'REVERSED'), confirmed: n('ACKNOWLEDGED'), declined: n('REJECTED'), waiting: n('PENDING'), to_pay: n('APPROVED'), to_confirm: n('RELEASED'), limit: wait,
            days: { approve: mid(steps.filter((x) => x.reviewed_at).map((x) => workingDays(x.created_at, x.reviewed_at))), release: mid(steps.filter((x) => x.released_at && x.reviewed_at).map((x) => workingDays(x.reviewed_at, x.released_at))), confirm: mid(steps.filter((x) => x.acknowledged_at && x.released_at).map((x) => workingDays(x.released_at, x.acknowledged_at))) } },
        meetings, resolutions: res, registers: { ...reg, allotments: allot.n, allotments_ok: allot.filed, allotments_overdue: allot.overdue },
        documents: { filed, signed: signed.length, signed_days: mid(signed), waiting: waiting.n, oldest_days: waiting.oldest ? Math.floor((Date.now() - new Date(waiting.oldest)) / 86400000) : null, consents: people.ok, people: people.n, finals: finals.n, finals_signed: finals.signed },
        controls: { own: own.n, blocked: own.blocked, reopened, reversed: tx.reversed, entries: tx.n, bare, close_days: mid(closed), closed: closed.length },
    };
};
module.exports = { cashFlow, income, moneyPage, investmentsPage, officePage, workingDays };
