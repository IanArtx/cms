// ============================================================
// SIDE FUND AND SAVINGS LEDGERS (v1.98.0)
//
// Requested 26 Dec 2026: "The side fund and savings sections miss
// dedicated transaction ledgers to show an individuals contributions
// towards then and a collective one for the permitted persons."
//
// Everyone sees their own ledger. The collective ones (every member) are
// for the Treasurer, Assistant Treasurer, Directors and Admin.
//
// Nothing is stored: each ledger is read from the records that moved the
// money, in the order it moved, with a running balance. The last balance
// is compared with the balance the system keeps, and the page says so if
// the two ever differ — it never hides a difference.
// ============================================================

const { query } = require('../config/database');
const { createError } = require('../utils/errors');
const trace = require('./savingsTraceService'); // v1.102.1 — deposits from before v1.41.0

const r4 = (v) => Math.round((Number(v) + Number.EPSILON) * 10000) / 10000;
const num = (v) => (v === null || v === undefined ? 0 : parseFloat(v));

// Sort, run the balance, cut to the period asked for. Rows before `from`
// become the opening balance, so a period always starts at the right figure.
const finish = (rows, { from = null, to = null, kept }) => {
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.tx || 0) - (b.tx || 0) || a.seq - b.seq));
    let balance = 0;
    let opening = 0;
    const shown = [];
    for (const r of rows) {
        balance = r4(balance + num(r.in) - num(r.out));
        if (from && r.date < from) { opening = balance; continue; }
        if (to && r.date > to) continue;
        shown.push({ ...r, balance });
    }
    const sum = (k) => r4(shown.reduce((s, r) => s + num(r[k]), 0));
    return {
        opening, rows: shown, total_in: sum('in'), total_out: sum('out'),
        closing: shown.length ? shown[shown.length - 1].balance : opening,
        balance_now: balance, balance_kept: r4(kept), agrees: Math.abs(balance - num(kept)) < 0.005,
    };
};

const checkPeriod = (q) => {
    const ok = (d) => !d || /^\d{4}-\d{2}-\d{2}$/.test(d);
    if (!ok(q.from) || !ok(q.to)) throw createError.badRequest('Dates must be YYYY-MM-DD');
    return { from: q.from || null, to: q.to || null };
};

const personName = async (userId) => {
    const u = await query(`SELECT first_name || ' ' || last_name AS name FROM users WHERE id = $1`, [userId]);
    if (!u.rows.length) throw createError.notFound('Member not found');
    return u.rows[0].name;
};

// ------------------------------------------------------------
// SIDE FUND — one member
// ------------------------------------------------------------
const sideFundCurrency = async () => (await query(`
    SELECT c.code, f.current_balance, f.is_active FROM side_fund_config f LEFT JOIN currencies c ON c.id = f.currency_id WHERE f.id = 1`)).rows[0] || {};

const sideFundMember = async (userId, period) => {
    const name = await personName(userId);
    const cfg = await sideFundCurrency();
    const rows = [];

    const paid = (await query(`
        SELECT a.transaction_id AS tx, SUM(a.amount) AS amount, BOOL_OR(a.is_reversed) AS reversed,
               t.value_date::text AS date, rr.reference_code, t.description,
               rv.id AS rev_tx, rv.value_date::text AS rev_date, rvr.reference_code AS rev_ref,
               MAX(a.reversed_at)::date::text AS reversed_on
        FROM   side_fund_payment_applications a
        JOIN   transactions t ON t.id = a.transaction_id
        JOIN   references_registry rr ON rr.id = t.reference_id
        LEFT JOIN transactions rv ON rv.reversal_of = t.id
        LEFT JOIN references_registry rvr ON rvr.id = rv.reference_id
        WHERE  a.user_id = $1
        GROUP  BY a.transaction_id, t.value_date, rr.reference_code, t.description, rv.id, rv.value_date, rvr.reference_code`, [userId])).rows;
    let tracked = 0;
    for (const p of paid) {
        rows.push({ date: p.date, tx: p.tx, seq: 0, kind: 'PAYMENT', reference: p.reference_code, text: 'Payment to the side fund', in: num(p.amount), out: 0, reversed: p.reversed });
        tracked += num(p.amount);
        if (p.reversed) {
            rows.push({ date: p.rev_date || p.reversed_on, tx: p.rev_tx || p.tx, seq: 1, kind: 'REVERSAL', reference: p.rev_ref, text: `Reversal of ${p.reference_code}`, in: 0, out: num(p.amount) });
            tracked -= num(p.amount);
        }
    }

    const exits = (await query(`
        SELECT id, performed_at::date::text AS date, dues_paid, credit_applied, expense_share, payout_amount
        FROM   side_fund_membership_events WHERE user_id = $1 AND event_type = 'REMOVED' ORDER BY id`, [userId])).rows;
    let left = 0;
    for (const e of exits) {
        const whole = r4(num(e.dues_paid) + num(e.credit_applied));
        left += whole;
        rows.push({
            date: e.date, tx: null, seq: 9, kind: 'LEFT', reference: null, in: 0, out: whole,
            text: `Left the side fund: ${num(e.payout_amount).toLocaleString('en-US')} paid out to savings, ${r4(whole - num(e.payout_amount)).toLocaleString('en-US')} share of the fund's spending`,
        });
    }

    const standing = (await query(`
        SELECT (SELECT COALESCE(SUM(d.amount_paid), 0) FROM side_fund_dues d LEFT JOIN side_fund_members m ON m.user_id = d.user_id
                WHERE d.user_id = $1 AND COALESCE(m.is_in, FALSE) AND d.period >= m.start_period) AS months,
               (SELECT COALESCE(SUM(credit_balance), 0) FROM side_fund_member_credit WHERE user_id = $1) AS credit`, [userId])).rows[0];
    const kept = r4(num(standing.months) + num(standing.credit));

    // Money from before payments were kept one by one (v1.41.0): one line
    // per old payment the months still name, the rest as one line.
    // v1.102.1 — first every earlier payment whose own text names this
    // member, with its full amount and day, also one reversed since.
    let older = r4(kept + left - tracked);
    const named = (await query(`
        SELECT t.id AS tx, t.value_date::text AS date, rr.reference_code, t.amount, t.is_reversed, rv.id AS rev_tx, rv.value_date::text AS rev_date, rvr.reference_code AS rev_ref
        FROM   transactions t JOIN references_registry rr ON rr.id = t.reference_id
        LEFT JOIN transactions rv ON rv.reversal_of = t.id LEFT JOIN references_registry rvr ON rvr.id = rv.reference_id
        CROSS JOIN (SELECT lower(first_name || ' ' || last_name) AS n FROM users WHERE id = $1) me
        WHERE  t.inflow_type = 'SIDE_FUND_CONTRIBUTION_IN' AND t.is_reversal = FALSE AND t.status = 'POSTED'
        AND    NOT EXISTS (SELECT 1 FROM side_fund_payment_applications a WHERE a.transaction_id = t.id)
        AND    (lower(t.description) = 'side fund portion of contribution — ' || me.n OR starts_with(lower(t.description), 'side fund contribution — ' || me.n || ' ('))
        AND    (SELECT COUNT(*) FROM users u WHERE lower(u.first_name || ' ' || u.last_name) = me.n) = 1
        ORDER  BY t.value_date, t.id`, [userId])).rows;
    for (const o of named) {
        const amount = num(o.amount);
        if (!o.is_reversed && amount > older + 0.004) continue; // more than is still open: left to the lines below
        rows.push({ date: o.date, tx: o.tx, seq: 0, kind: 'PAYMENT', reference: o.reference_code, text: 'Payment to the side fund', in: amount, out: 0, reversed: o.is_reversed });
        if (o.is_reversed) rows.push({ date: o.rev_date || o.date, tx: o.rev_tx || o.tx, seq: 1, kind: 'REVERSAL', reference: o.rev_ref, text: `Reversal of ${o.reference_code}`, in: 0, out: amount });
        else older = r4(older - amount);
    }
    const shownAlready = named.map((o) => o.tx);
    if (Math.abs(older) > 0.004) {
        const old = (await query(`
            SELECT t.id AS tx, t.value_date::text AS date, rr.reference_code, SUM(d.amount_paid) AS amount, string_agg(d.period, ', ' ORDER BY d.period) AS periods
            FROM   side_fund_dues d JOIN transactions t ON t.id = d.transaction_id JOIN references_registry rr ON rr.id = t.reference_id
            WHERE  d.user_id = $1 AND t.is_reversed = FALSE AND t.id <> ALL($2::int[]) AND NOT EXISTS (SELECT 1 FROM side_fund_payment_applications a WHERE a.transaction_id = t.id)
            GROUP  BY t.id, t.value_date, rr.reference_code ORDER BY t.value_date, t.id`, [userId, rows.filter((r) => shownAlready.includes(r.tx)).map((r) => r.tx)])).rows;
        for (const o of old) {
            const take = Math.min(num(o.amount), Math.max(0, older));
            if (take <= 0.004) continue;
            rows.push({ date: o.date, tx: o.tx, seq: 0, kind: 'PAYMENT', reference: o.reference_code, text: `Payment for ${o.periods}`, in: r4(take), out: 0 });
            older = r4(older - take);
        }
        if (Math.abs(older) > 0.004) {
            const first = rows.map((r) => r.date).sort()[0] || (await query(`SELECT COALESCE(MIN(due_date), CURRENT_DATE)::text AS d FROM side_fund_dues WHERE user_id = $1`, [userId])).rows[0].d;
            rows.push({
                date: first, tx: 0, seq: -1, kind: 'OPENING', reference: null, in: Math.max(0, older), out: Math.max(0, -older),
                text: older > 0 ? 'Paid earlier, before each payment was kept on its own' : 'Taken out earlier, before each payment was kept on its own',
            });
        }
    }

    const months = (await query(`
        SELECT d.period, d.amount_due, d.amount_paid, d.status FROM side_fund_dues d JOIN side_fund_members m ON m.user_id = d.user_id
        WHERE  d.user_id = $1 AND m.is_in AND d.period >= m.start_period ORDER BY d.period DESC`, [userId])).rows;
    return {
        scope: 'MEMBER', user_id: userId, member_name: name, currency_code: cfg.code || null,
        ...finish(rows, { ...period, kept }),
        standing: { months_paid: r4(standing.months), credit: r4(standing.credit), unpaid: r4(months.reduce((s, m) => s + Math.max(0, num(m.amount_due) - num(m.amount_paid)), 0)) },
        months: months.map((m) => ({ period: m.period, due: num(m.amount_due), paid: num(m.amount_paid), status: m.status })),
    };
};

// ------------------------------------------------------------
// SIDE FUND — everyone (every movement of the fund)
// ------------------------------------------------------------
const sideFundAll = async (period) => {
    const cfg = await sideFundCurrency();
    const r = await query(`
        WITH own AS (
            SELECT t.id FROM transactions t
            WHERE  t.inflow_type IN ('SIDE_FUND_CONTRIBUTION_IN', 'SIDE_FUND_DIRECT_IN', 'SIDE_FUND_PAYOUT_OUT') AND t.is_reversal = FALSE
            UNION SELECT transaction_id FROM side_fund_expenses
        )
        SELECT t.id AS tx, t.value_date::text AS date, rr.reference_code, t.description, t.amount, t.transaction_type, t.inflow_type,
               t.is_reversed, t.is_reversal, orr.reference_code AS original_ref,
               (SELECT string_agg(x.name || CASE WHEN x.n > 1 THEN ' ' || trim(to_char(x.amount, 'FM999G999G999G990D00')) ELSE '' END, ', ' ORDER BY x.name)
                FROM (SELECT u.first_name || ' ' || u.last_name AS name, SUM(a.amount) AS amount, COUNT(*) OVER () AS n
                      FROM side_fund_payment_applications a JOIN users u ON u.id = a.user_id
                      WHERE a.transaction_id = COALESCE(t.reversal_of, t.id) GROUP BY u.first_name, u.last_name) x) AS members
        FROM   transactions t
        JOIN   references_registry rr ON rr.id = t.reference_id
        LEFT JOIN transactions o ON o.id = t.reversal_of
        LEFT JOIN references_registry orr ON orr.id = o.reference_id
        WHERE  t.id IN (SELECT id FROM own) OR t.reversal_of IN (SELECT id FROM own)`);
    const rows = r.rows.map((t) => {
        const isIn = ['CREDIT', 'REVERSAL_CREDIT'].includes(t.transaction_type);
        const kind = t.is_reversal ? 'REVERSAL' : t.inflow_type === 'SIDE_FUND_CONTRIBUTION_IN' ? 'PAYMENT'
            : t.inflow_type === 'SIDE_FUND_DIRECT_IN' ? 'TOP_UP' : t.inflow_type === 'SIDE_FUND_PAYOUT_OUT' ? 'LEFT' : 'SPENDING';
        return {
            date: t.date, tx: t.tx, seq: 0, kind, reference: t.reference_code, member: t.members || null, reversed: t.is_reversed,
            text: t.is_reversal ? `Reversal of ${t.original_ref}` : t.description, in: isIn ? num(t.amount) : 0, out: isIn ? 0 : num(t.amount),
        };
    });
    const members = (await query(`
        SELECT m.user_id, u.first_name || ' ' || u.last_name AS name,
               COALESCE((SELECT SUM(d.amount_paid) FROM side_fund_dues d WHERE d.user_id = m.user_id AND d.period >= m.start_period), 0) AS months_paid,
               COALESCE((SELECT SUM(GREATEST(d.amount_due - d.amount_paid, 0)) FROM side_fund_dues d WHERE d.user_id = m.user_id AND d.period >= m.start_period), 0) AS unpaid,
               COALESCE((SELECT credit_balance FROM side_fund_member_credit k WHERE k.user_id = m.user_id), 0) AS credit
        FROM   side_fund_members m JOIN users u ON u.id = m.user_id WHERE m.is_in ORDER BY name`)).rows;
    return {
        scope: 'ALL', currency_code: cfg.code || null, ...finish(rows, { ...period, kept: num(cfg.current_balance) }),
        members: members.map((m) => ({ ...m, months_paid: num(m.months_paid), unpaid: num(m.unpaid), credit: num(m.credit), total: r4(num(m.months_paid) + num(m.credit)) })),
    };
};

// ------------------------------------------------------------
// SAVINGS — one member, or everyone; one ledger per currency
// ------------------------------------------------------------
// Every record that ever changed a member's savings (principal).
const SAVINGS_MOVES = `
    SELECT s.user_id, s.currency_id, s.principal_amount AS amount, 1 AS sign, 'DEPOSIT' AS kind, 'Savings deposit' AS text, s.transaction_id AS tx, s.deposit_date AS d, (s.status = 'REVERSED') AS reversed, s.reversed_at::date AS rev_on
    FROM   member_savings s WHERE s.entry_type = 'FLEXIBLE' AND s.status IN ('ACTIVE', 'WITHDRAWN', 'REVERSED')
    UNION ALL
    SELECT dd.user_id, t.currency_id, dd.credited_amount, 1, 'DIVIDEND', 'Dividend' || COALESCE(' — ' || dv.period_label, ''), dd.transaction_id, dd.paid_at::date, FALSE, NULL
    FROM   dividend_distributions dd JOIN dividends dv ON dv.id = dd.dividend_id JOIN transactions t ON t.id = dd.transaction_id
    WHERE  dd.status = 'PAID' AND dd.credited_amount > 0
    UNION ALL
    SELECT p.recipient_id, p.currency_id, p.amount, 1, CASE p.source_type WHEN 'SIDE_FUND_PAYOUT' THEN 'SIDE_FUND' ELSE 'DEPOSIT_REFUND' END,
           CASE p.source_type WHEN 'SIDE_FUND_PAYOUT' THEN 'Share of the side fund on leaving it' ELSE 'Refund of a deposit' END, p.transaction_id, p.created_at::date, FALSE, NULL
    FROM   payment_acknowledgements p WHERE p.source_type IN ('SIDE_FUND_PAYOUT', 'DEPOSIT_REFUND')
    UNION ALL
    SELECT h.user_id, h.currency_id, h.principal_amount, -1, 'HANDOUT', 'Paid out to the member' || CASE WHEN h.interest_amount > 0 THEN ' (with ' || trim(to_char(h.interest_amount, 'FM999G999G999G990D00')) || ' interest on top)' ELSE '' END,
           h.transaction_id, h.confirmed_at::date, (h.status = 'REVERSED'), h.reversed_at::date
    FROM   savings_handouts h WHERE h.status IN ('CONFIRMED', 'REVERSED') AND h.transaction_id IS NOT NULL
    UNION ALL
    SELECT c.user_id, c.currency_id, c.amount, -1, 'TO_CAPITAL', 'Turned into share capital', c.savings_transaction_id, c.confirmed_at::date, FALSE, NULL
    FROM   savings_capital_conversions c WHERE c.status = 'CONFIRMED'
    UNION ALL
    SELECT x.user_id, x.from_currency_id, x.from_amount, -1, 'EXCHANGE', 'Exchanged into ' || tc.code || ' at ' || trim(trailing '.' FROM trim(trailing '0' FROM x.exchange_rate::text)), x.from_transaction_id, x.confirmed_at::date, FALSE, NULL
    FROM   savings_currency_conversions x JOIN currencies tc ON tc.id = x.to_currency_id WHERE x.status = 'CONFIRMED'
    UNION ALL
    SELECT x.user_id, x.to_currency_id, x.to_amount, 1, 'EXCHANGE', 'Exchanged from ' || fc.code || ' at ' || trim(trailing '.' FROM trim(trailing '0' FROM x.exchange_rate::text)), x.to_transaction_id, x.confirmed_at::date, FALSE, NULL
    FROM   savings_currency_conversions x JOIN currencies fc ON fc.id = x.from_currency_id WHERE x.status = 'CONFIRMED'
    UNION ALL
    SELECT f.user_id, f.currency_id, f.total_amount, -1, 'FINES', 'Fines paid from savings', f.savings_transaction_id, f.settlement_date, FALSE, NULL
    FROM   savings_fine_settlements f WHERE f.status = 'SETTLED'`;

const savingsLedger = async (userId, period) => {
    const name = userId ? await personName(userId) : null;
    const moves = (await query(`
        SELECT m.*, m.d::text AS d, m.rev_on::text AS rev_on, t.value_date::text AS value_date, rr.reference_code, rv.id AS rev_tx, rv.value_date::text AS rev_date, rvr.reference_code AS rev_ref,
               u.first_name || ' ' || u.last_name AS member, c.code AS currency_code
        FROM   (${SAVINGS_MOVES}) m
        JOIN   users u ON u.id = m.user_id JOIN currencies c ON c.id = m.currency_id
        LEFT JOIN transactions t ON t.id = m.tx LEFT JOIN references_registry rr ON rr.id = t.reference_id
        LEFT JOIN transactions rv ON rv.reversal_of = t.id AND m.reversed LEFT JOIN references_registry rvr ON rvr.id = rv.reference_id
        WHERE  $1::int IS NULL OR m.user_id = $1`, [userId])).rows;
    // v1.102.1 — the savings portions of contributions from before v1.41.0
    const loose = await trace.looseDeposits();
    const whose = new Map((await query(`SELECT id, first_name || ' ' || last_name AS name FROM users WHERE id = ANY($1::int[])`, [loose.map((d) => d.user_id).filter(Boolean)])).rows.map((u) => [u.id, u.name]));
    for (const d of loose) if (!userId || d.user_id === userId) moves.push({
        user_id: d.user_id, currency_code: d.currency_code, amount: d.amount, sign: 1, kind: 'DEPOSIT', text: 'Savings portion of a contribution', tx: d.tx, d: d.value_date, value_date: d.value_date,
        reference_code: d.reference_code, reversed: d.is_reversed, rev_tx: d.rev_tx, rev_date: d.rev_date, rev_on: d.rev_date, rev_ref: d.rev_ref, member: whose.get(d.user_id) || null,
    });
    const balances = (await query(`
        SELECT b.user_id, b.currency_id, c.code AS currency_code, b.principal_balance, b.accrued_interest, b.total_interest_paid,
               u.first_name || ' ' || u.last_name AS name
        FROM   savings_balances b JOIN currencies c ON c.id = b.currency_id JOIN users u ON u.id = b.user_id
        WHERE  $1::int IS NULL OR b.user_id = $1 ORDER BY name`, [userId])).rows;
    const interest = (await query(`
        SELECT c.code AS currency_code, to_char(a.accrual_date, 'YYYY-MM') AS month, SUM(a.interest_accrued) AS amount
        FROM   savings_interest_accrual a JOIN currencies c ON c.id = a.currency_id
        WHERE  ($1::int IS NULL OR a.user_id = $1) AND ($2::date IS NULL OR a.accrual_date >= $2::date) AND ($3::date IS NULL OR a.accrual_date <= $3::date)
        GROUP  BY 1, 2 HAVING SUM(a.interest_accrued) <> 0 ORDER BY 2 DESC`, [userId, period.from, period.to])).rows;
    const fixed = (await query(`
        SELECT s.id, s.deposit_date::text AS date, s.maturity_date::text AS maturity, s.principal_amount, s.amount_at_maturity, s.status, c.code AS currency_code,
               rr.reference_code, u.first_name || ' ' || u.last_name AS member
        FROM   member_savings s JOIN currencies c ON c.id = s.currency_id JOIN users u ON u.id = s.user_id JOIN references_registry rr ON rr.id = s.reference_id
        WHERE  s.entry_type = 'FIXED_TERM' AND s.status NOT IN ('PENDING_APPROVAL', 'REJECTED', 'CANCELLED') AND ($1::int IS NULL OR s.user_id = $1)
        ORDER  BY s.deposit_date DESC`, [userId])).rows;

    const codes = [...new Set([...moves.map((m) => m.currency_code), ...balances.map((b) => b.currency_code)])].sort();
    const ledgers = codes.map((code) => {
        const rows = [];
        for (const m of moves.filter((x) => x.currency_code === code)) {
            const amount = num(m.amount);
            rows.push({
                user_id: m.user_id, date: m.value_date || m.d, tx: m.tx, seq: 0, kind: m.kind, reference: m.reference_code, member: m.member, text: m.text,
                in: m.sign > 0 ? amount : 0, out: m.sign > 0 ? 0 : amount, reversed: m.reversed,
            });
            if (m.reversed) {
                rows.push({
                    user_id: m.user_id, date: m.rev_date || m.rev_on, tx: m.rev_tx || m.tx, seq: 1, kind: 'REVERSAL', reference: m.rev_ref, member: m.member,
                    text: `Reversal of ${m.reference_code}`, in: m.sign > 0 ? 0 : amount, out: m.sign > 0 ? amount : 0,
                });
            }
        }
        const own = balances.filter((b) => b.currency_code === code);
        const kept = own.reduce((s, b) => s + num(b.principal_balance), 0);
        // v1.102.1 — which member does not add up, and what was never put under a member
        const adds = new Map();
        for (const r of rows) adds.set(r.user_id, r4((adds.get(r.user_id) || 0) + num(r.in) - num(r.out)));
        const differ = own.map((b) => ({ user_id: b.user_id, name: b.name, ledger: adds.get(b.user_id) || 0, kept: num(b.principal_balance), gap: r4(num(b.principal_balance) - (adds.get(b.user_id) || 0)) })).filter((x) => Math.abs(x.gap) >= 0.01);
        // a deposit reversed before v1.102.1 that was never taken off the balance
        for (const x of differ) x.reversed_kept = loose.find((d) => d.user_id === x.user_id && d.is_reversed && d.currency_code === code && x.gap > d.amount - 0.005)?.tx || null;
        const unknown = userId ? [] : loose.filter((d) => !d.user_id && !d.is_reversed && d.currency_code === code).map((d) => ({ tx: d.tx, date: d.value_date, reference: d.reference_code, amount: d.amount, text: d.description }));
        return {
            currency_code: code, ...finish(rows, { ...period, kept }), differ, unknown,
            interest_waiting: r4(own.reduce((s, b) => s + num(b.accrued_interest), 0)),
            interest_paid: r4(own.reduce((s, b) => s + num(b.total_interest_paid), 0)),
            interest: interest.filter((i) => i.currency_code === code).map((i) => ({ month: i.month, amount: r4(i.amount) })),
            ...(userId ? {} : { members: own.map((b) => ({ user_id: b.user_id, name: b.name, balance: num(b.principal_balance), interest: num(b.accrued_interest) })) }),
        };
    });
    return { scope: userId ? 'MEMBER' : 'ALL', user_id: userId, member_name: name, ledgers, fixed_term: fixed.map((f) => ({ ...f, principal_amount: num(f.principal_amount), amount_at_maturity: num(f.amount_at_maturity) })) };
};

module.exports = { sideFundMember, sideFundAll, savingsLedger, checkPeriod };
