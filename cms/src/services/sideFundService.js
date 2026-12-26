// ============================================================
// SIDE FUND SERVICE (v1.26.0)
// Shared "apply a payment to a member's side fund obligations" logic
// — always oldest-unpaid-period-first (PENDING, PARTIAL, and
// DEFAULTED all count), then any remainder banked as a running
// credit for future months (side_fund_member_credit /
// side_fund_credit_ledger).
//
// Every entry point that can put money into an individual member's
// side fund standing goes through this same function, so cascading/
// crediting behaviour is identical everywhere regardless of how the
// money physically got here:
//   - sideFundController.recordDuePayment (Treasurer records a single
//     member's payment against a specific due row)
//   - sideFundController.bulkPayDues (mark-all-as-paid batch entry)
//   - transactionsController.recordContribution (a contribution that
//     includes a side fund portion sliced out of the total)
//   - requisitionsController.approveRequisition (the SIDE_FUND_
//     CONTRIBUTION requisition type)
//
// Callers are responsible for posting the actual ledger transaction
// (a CREDIT into the side fund's parent account) and incrementing
// side_fund_config.current_balance by the same amount — this
// function only ever touches side_fund_dues / side_fund_member_credit
// / side_fund_credit_ledger, and must always be called from inside an
// existing DB transaction (it takes `client`, never opens its own).
// ============================================================

const { query, withTransaction } = require('../config/database');
const { createError } = require('../utils/errors');
const { logAction, ACTIONS, MODULES } = require('./auditService');

const applySideFundPayment = async (client, {
    userId, amount, transactionId, referenceCode, paidDate, recordedBy,
}) => {
    let remaining = parseFloat(amount);
    const settled = []; // { due_id, period, amount_applied, new_status }
    if (remaining <= 0) return { settled, creditBanked: 0 };

    const outstanding = await client.query(`
        SELECT id, period, amount_due, amount_paid
        FROM   side_fund_dues
        WHERE  user_id = $1 AND status IN ('PENDING', 'PARTIAL', 'DEFAULTED')
        ORDER  BY period ASC
        FOR UPDATE
    `, [userId]);

    for (const due of outstanding.rows) {
        if (remaining <= 0) break;
        const dueOutstanding = parseFloat(due.amount_due) - parseFloat(due.amount_paid);
        if (dueOutstanding <= 0) continue;
        const applied = Math.min(remaining, dueOutstanding);
        const newPaid = parseFloat(due.amount_paid) + applied;
        const newStatus = newPaid >= parseFloat(due.amount_due) ? 'PAID' : 'PARTIAL';
        await client.query(`
            UPDATE side_fund_dues
            SET    amount_paid      = $1,
                   status           = $2,
                   transaction_id   = $3,
                   paid_date        = $4,
                   recorded_by      = $5,
                   paid_from_credit = FALSE,
                   updated_at       = NOW()
            WHERE  id = $6
        `, [newPaid, newStatus, transactionId, paidDate, recordedBy, due.id]);
        settled.push({ due_id: due.id, period: due.period, amount_applied: applied, new_status: newStatus });
        remaining = parseFloat((remaining - applied).toFixed(4));

        // v1.41.0 — persist exactly what this ONE transaction applied to
        // this ONE due, as its own append-only row. `side_fund_dues.
        // transaction_id` above is last-write-wins (a due paid off across
        // several separate payments only remembers the most recent one),
        // so it can't by itself answer "what did transaction X actually
        // do?" for a reversal. This table can, and it also naturally
        // handles bulkPayDues (one transaction, many members/dues) since
        // reversal just queries every row for that transaction_id,
        // regardless of how many members it touched.
        await client.query(`
            INSERT INTO side_fund_payment_applications (
                transaction_id, user_id, due_id, application_type, amount
            ) VALUES ($1, $2, $3, 'DUE_PAYMENT', $4)
        `, [transactionId, userId, due.id, applied]);
    }

    // Anything left over (every existing outstanding due is now
    // clear) gets banked as credit for future months — automatically
    // drawn down by the monthly due-generation job as each new due
    // is created (jobs/scheduler.js).
    let creditBanked = 0;
    if (remaining > 0) {
        creditBanked = remaining;
        await client.query(`
            INSERT INTO side_fund_member_credit (user_id, credit_balance, updated_at)
            VALUES ($1, $2, NOW())
            ON CONFLICT (user_id) DO UPDATE
            SET credit_balance = side_fund_member_credit.credit_balance + $2, updated_at = NOW()
        `, [userId, creditBanked]);
        await client.query(`
            INSERT INTO side_fund_credit_ledger (user_id, delta, reason, related_due_id)
            VALUES ($1, $2, $3, $4)
        `, [userId, creditBanked,
            `Overpayment banked beyond all outstanding dues (reference ${referenceCode})`,
            settled.length > 0 ? settled[settled.length - 1].due_id : null]);
        await logAction(recordedBy, ACTIONS.SIDE_FUND_CREDIT_BANKED, MODULES.FINANCE, {
            recordType:  'side_fund_member_credit',
            recordId:    userId,
            newValues:   { credit_banked: creditBanked, referenceCode },
            description: `${creditBanked} banked as side fund credit for future months (reference ${referenceCode})`,
            client,
        });

        // v1.41.0 — same append-only record for the banked-credit portion
        // (due_id NULL — this amount didn't go to any specific due).
        await client.query(`
            INSERT INTO side_fund_payment_applications (
                transaction_id, user_id, due_id, application_type, amount
            ) VALUES ($1, $2, NULL, 'CREDIT_BANKED', $3)
        `, [transactionId, userId, creditBanked]);
    }

    return { settled, creditBanked };
};

// ============================================================
// GENERATE DUES FOR A PERIOD (v1.28.3; membership-checklist-scoped
// since v1.32.0)
// Creates one PENDING side_fund_dues row per member currently checked
// "in" on the side fund membership checklist (side_fund_members,
// Section 4.10) for the given period ('YYYY-MM') — but only for
// members whose own start_period has already arrived by then
// (sm.start_period <= period), so a member added partway through
// never gets a due for a month before they joined. Uses that member's
// per-member override amount if one is set (side_fund_member_overrides),
// otherwise the fund's company-wide monthly_amount. Immediately draws
// down any banked overpayment credit (side_fund_member_credit)
// against each brand-new row, same as a normal payment would.
//
// Before v1.32.0 this sourced membership from shareholding_registry —
// EVERY active shareholder automatically owed a due, with no way to
// opt out. That blanket rule is gone; a member only owes dues while
// side_fund_members.is_in = TRUE.
//
// Shared by three callers so all behave identically:
//   - jobs/scheduler.js's scheduleSideFundDueGeneration — runs
//     automatically at 00:15 on the 1st of every month
//   - sideFundController.generateDues — a manual "Generate Dues Now"
//     trigger (SIDE_FUND_MANAGE) for when that automatic run hasn't
//     happened yet for the current period
//   - backfillDuesFromPeriod (below) — calls this once per month when
//     a member is added with a start_period in the past
//
// Idempotent: ON CONFLICT (user_id, period) DO NOTHING means running
// this twice for the same period only fills in members who don't
// already have a row — it never touches or duplicates an existing
// due, so it's always safe to re-run.
// ============================================================
const generateDuesForPeriod = async (period) => {
    const configResult = await query('SELECT * FROM side_fund_config WHERE id = 1');
    const config = configResult.rows[0];
    if (!config || !config.is_active) {
        return { created: 0, creditApplied: 0, total: 0, skipped: true, reason: 'The side fund is not currently active' };
    }

    const members = await query(`
        SELECT sm.user_id, smo.monthly_amount AS override_amount
        FROM   side_fund_members sm
        JOIN   users u ON u.id = sm.user_id
        LEFT JOIN side_fund_member_overrides smo ON smo.user_id = sm.user_id
        WHERE  sm.is_in = TRUE
        AND    sm.start_period <= $1
        AND    u.is_active = TRUE
    `, [period]);

    // due_date is always the last day of this period's own month — the
    // fund is a flat monthly amount, so "overdue" is simply "past that
    // date and still unpaid". Computed here in JS, once per period,
    // rather than derived from $2 inside the SQL below: reusing the
    // same placeholder both as a plain column value AND inside a
    // computed expression (`($2 || '-01')::date`) made Postgres unable
    // to deduce a single consistent type for it ("inconsistent types
    // deduced for parameter $2") — a latent bug that simply had never
    // been exercised until backfillDuesFromPeriod (v1.32.0) started
    // calling this for real, repeatedly, in one request.
    const [dueY, dueM] = period.split('-').map(Number);
    const dueDate = new Date(Date.UTC(dueY, dueM, 0)).toISOString().split('T')[0];

    let created = 0;
    let creditApplied = 0;
    for (const s of members.rows) {
        const dueAmount = s.override_amount != null ? s.override_amount : config.monthly_amount;
        const result = await query(`
            INSERT INTO side_fund_dues (user_id, period, amount_due, status, due_date)
            VALUES ($1, $2, $3, 'PENDING', $4)
            ON CONFLICT (user_id, period) DO NOTHING
            RETURNING id
        `, [s.user_id, period, dueAmount, dueDate]);
        if (result.rows.length === 0) continue;
        created++;

        // v1.98.0 — credit goes to the oldest unpaid month first, not
        // simply to the month just made (see rebalanceMember below).
        const creditResult = await query(
            'SELECT credit_balance FROM side_fund_member_credit WHERE user_id = $1',
            [s.user_id]
        );
        if (parseFloat(creditResult.rows[0]?.credit_balance || 0) > 0) {
            await withTransaction((client) => rebalanceMember(client, s.user_id, { reason: `Credit used when the ${period} due was made` }));
            creditApplied++;
        }
    }

    return { created, creditApplied, total: members.rows.length, skipped: false };
};

// ============================================================
// PERIOD ARITHMETIC HELPER — 'YYYY-MM' string in, 'YYYY-MM' string
// (n months later) out. No date library needed for whole-month steps.
// ============================================================
const addMonthsToPeriod = (period, n) => {
    const [y, m] = period.split('-').map(Number);
    const total = (y * 12 + (m - 1)) + n;
    const newY = Math.floor(total / 12);
    const newM = (total % 12) + 1;
    return `${newY}-${String(newM).padStart(2, '0')}`;
};

const currentPeriod = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

// ============================================================
// BACKFILL DUES FROM A PAST PERIOD (v1.32.0)
// Called when a member is added to the side fund checklist with a
// start_period in the past (e.g. joining today, backdated to
// '2025-01') — loops generateDuesForPeriod month-by-month from
// fromPeriod through the current period inclusive, so their overdue
// balance immediately reflects every month they were meant to be
// contributing, not just whichever month the next cron run happens to
// land on. Safe to call for a fromPeriod that's the current month or
// even in the future (the loop simply won't execute, or will run
// once) — and safe to re-run, since generateDuesForPeriod itself is
// idempotent per period.
//
// Deliberately generates dues for EVERY currently-checked-in member
// for each historical period touched, not just the one member being
// backfilled — harmless (ON CONFLICT DO NOTHING skips anyone who
// already has that period's due) and correctly self-heals any other
// gaps left by, e.g., a missed cron run, at the same time.
// ============================================================
const backfillDuesFromPeriod = async (fromPeriod) => {
    const toPeriod = currentPeriod();
    const results = [];
    let period = fromPeriod;
    // Bounded loop guard — over a century of months is never a
    // legitimate backfill request, just a safety net against a bad
    // input looping forever.
    let guard = 0;
    while (period <= toPeriod && guard < 1200) {
        results.push({ period, ...(await generateDuesForPeriod(period)) });
        period = addMonthsToPeriod(period, 1);
        guard++;
    }
    return results;
};

// ============================================================
// REWORK A MEMBER'S MONTHS AND CREDIT (v1.98.0)
//
// Requested 26 Dec 2026: "side fund credit is not respecting reversal
// rules since we had an incident where a member got credit for paying
// more in the side fund but the money was reversed though the credit
// amount stayed and the past months of the side fund were deducted
// instead."
//
// What happened: the same payment was entered twice. The first entry
// paid the months, the second was kept as credit. Reversing the FIRST
// one re-opened the months while the credit of the second one stayed.
//
// The rule from now on: what a member has in the fund (months paid +
// credit) is one amount. After a reversal that amount goes down by
// exactly what was reversed, and what is left is spread again over the
// months, OLDEST FIRST; only what is left after every month is credit.
// So credit can never exist while an earlier month is unpaid, whichever
// of the payments was reversed and whether or not the credit had already
// been used for a later month.
//
//   remove   amount taken out (the reversed payment); 0 = only put the
//            existing amount in the right order
//
// Only the member's current membership is touched: months settled by an
// earlier exit payout stay as they are.
// ============================================================
const r4 = (v) => Math.round((Number(v) + Number.EPSILON) * 10000) / 10000;

const rebalanceMember = async (client, userId, { remove = 0, reason = 'Months and credit put in order', recordedBy = null } = {}) => {
    const member = (await client.query('SELECT * FROM side_fund_members WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];
    if (!member || !member.is_in) {
        if (r4(remove) > 0) {
            throw createError.badRequest(
                'Cannot reverse — this member has left the side fund and their share was already worked out and paid. ' +
                'Correct it with a new entry instead.');
        }
        return { userId, changed: [], creditBefore: 0, creditAfter: 0, standing: 0 };
    }
    const dues = (await client.query(`
        SELECT id, period, amount_due, amount_paid, status, transaction_id, paid_date::text AS paid_date, paid_from_credit
        FROM   side_fund_dues WHERE user_id = $1 AND period >= $2
        ORDER  BY period FOR UPDATE`, [userId, member.start_period])).rows;
    const creditRow = (await client.query('SELECT credit_balance FROM side_fund_member_credit WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];
    const creditBefore = r4(creditRow ? creditRow.credit_balance : 0);
    const paidBefore = r4(dues.reduce((s, d) => s + parseFloat(d.amount_paid), 0));
    const standing = r4(paidBefore + creditBefore - parseFloat(remove || 0));
    if (standing < -0.0001) {
        throw createError.badRequest(
            `Cannot reverse — this member has ${r4(paidBefore + creditBefore)} in the side fund, less than the ${r4(remove)} being reversed.`);
    }

    // Which payment covers which month — the payments that still stand,
    // oldest first; money from before payments were tracked comes first.
    const payments = (await client.query(`
        SELECT a.transaction_id, SUM(a.amount) AS amount, t.value_date::text AS value_date
        FROM   side_fund_payment_applications a JOIN transactions t ON t.id = a.transaction_id
        WHERE  a.user_id = $1 AND a.is_reversed = FALSE AND t.is_reversed = FALSE
        GROUP  BY a.transaction_id, t.value_date
        ORDER  BY t.value_date, a.transaction_id`, [userId])).rows
        .map((p) => ({ tx: p.transaction_id, date: p.value_date, left: r4(p.amount) }));
    let known = r4(payments.reduce((s, p) => s + p.left, 0));
    while (known > standing + 0.0001 && payments.length) { // payments of an earlier membership
        const over = r4(known - standing);
        const cut = Math.min(over, payments[0].left);
        payments[0].left = r4(payments[0].left - cut);
        known = r4(known - cut);
        if (payments[0].left <= 0) payments.shift();
    }
    const sources = r4(standing - known) > 0 ? [{ tx: null, date: null, left: r4(standing - known) }, ...payments] : payments;

    const thisPeriod = currentPeriod();
    const changed = [];
    for (const due of dues) {
        const owed = r4(due.amount_due);
        let paid = 0;
        let last = null;
        while (paid < owed && sources.length) {
            const src = sources[0];
            const take = Math.min(src.left, r4(owed - paid));
            paid = r4(paid + take);
            src.left = r4(src.left - take);
            last = src;
            if (src.left <= 0) sources.shift();
        }
        const status = paid >= owed ? 'PAID'
            : due.period < thisPeriod ? 'DEFAULTED'
                : paid > 0 ? 'PARTIAL' : 'PENDING';
        const txId = paid > 0 ? (last && last.tx ? last.tx : due.transaction_id) : null;
        const paidDate = paid > 0 ? ((last && last.date) || due.paid_date) : null;
        const fromCredit = paid > 0 && !!(last && last.date) && last.date.slice(0, 7) < due.period;
        const moved = Math.abs(paid - parseFloat(due.amount_paid)) > 0.0001;
        if (moved || (status !== due.status && !(status === 'DEFAULTED' && ['PENDING', 'PARTIAL'].includes(due.status))) || txId !== due.transaction_id) {
            await client.query(`
                UPDATE side_fund_dues
                SET    amount_paid = $1, status = $2, transaction_id = $3, paid_date = $4, paid_from_credit = $5, updated_at = NOW()
                WHERE  id = $6`, [paid, status, txId, paidDate, fromCredit, due.id]);
        }
        if (moved) changed.push({ period: due.period, before: r4(due.amount_paid), after: paid, due: owed, status });
    }
    const creditAfter = r4(sources.reduce((s, x) => s + x.left, 0));
    if (Math.abs(creditAfter - creditBefore) > 0.0001) {
        await client.query(`
            INSERT INTO side_fund_member_credit (user_id, credit_balance, updated_at) VALUES ($1, $2, NOW())
            ON CONFLICT (user_id) DO UPDATE SET credit_balance = $2, updated_at = NOW()`, [userId, creditAfter]);
        await client.query('INSERT INTO side_fund_credit_ledger (user_id, delta, reason) VALUES ($1, $2, $3)',
            [userId, r4(creditAfter - creditBefore), reason]);
    }
    if (recordedBy && (changed.length || creditAfter !== creditBefore)) {
        await logAction(recordedBy, ACTIONS.SIDE_FUND_CREDIT_APPLIED, MODULES.FINANCE, {
            recordType: 'side_fund_members', recordId: userId,
            oldValues: { credit: creditBefore, months: changed.map((c) => ({ period: c.period, paid: c.before })) },
            newValues: { credit: creditAfter, months: changed.map((c) => ({ period: c.period, paid: c.after })) },
            description: `Side fund months and credit of member #${userId} reworked: ${reason}`,
            client,
        });
    }
    return { userId, changed, creditBefore, creditAfter, standing };
};

// Who made a side fund payment, and how much of it was theirs. Payments
// from before v1.41.0 kept no record; the member is then found from the
// month or the credit entry that names the payment. Returns null when it
// cannot be known for certain (several members, or no trace).
const payersOf = async (client, { transactionId, amount, referenceCode }) => {
    const known = await client.query(`
        SELECT user_id, SUM(amount) AS amount, MAX(is_reversed::int) AS reversed
        FROM   side_fund_payment_applications WHERE transaction_id = $1 GROUP BY user_id`, [transactionId]);
    if (known.rows.length) return { tracked: true, payers: known.rows.map((r) => ({ userId: r.user_id, amount: r4(r.amount) })), reversed: known.rows.some((r) => r.reversed) };
    const traces = await client.query(`
        SELECT DISTINCT user_id FROM (
            SELECT user_id FROM side_fund_dues WHERE transaction_id = $1
            UNION ALL
            SELECT user_id FROM side_fund_credit_ledger WHERE $2::text IS NOT NULL AND position($2::text in reason) > 0
        ) x`, [transactionId, referenceCode || null]);
    if (traces.rows.length !== 1) return null;
    return { tracked: false, payers: [{ userId: traces.rows[0].user_id, amount: r4(amount) }], reversed: false };
};

// Take a reversed payment out of the side fund records of everyone it was
// for. Called by transactionsController when a payment is reversed.
const reversePayment = async (client, { transactionId, amount, referenceCode, reversalReference, userId }) => {
    const who = await payersOf(client, { transactionId, amount, referenceCode });
    if (!who) {
        throw createError.badRequest(
            'Cannot reverse — this side fund payment is from before payments were tracked, and the system cannot tell for certain ' +
            'which member it was for. Reversing it would leave that member\'s months and credit wrong. Please ask the administrator.');
    }
    if (!who.tracked) {
        for (const p of who.payers) {
            await client.query(`
                INSERT INTO side_fund_payment_applications (transaction_id, user_id, due_id, application_type, amount)
                VALUES ($1, $2, NULL, 'CREDIT_BANKED', $3)`, [transactionId, p.userId, p.amount]);
        }
    }
    await client.query(`
        UPDATE side_fund_payment_applications SET is_reversed = TRUE, reversed_at = NOW(), reversed_by = $1
        WHERE  transaction_id = $2 AND is_reversed = FALSE`, [userId, transactionId]);
    const results = [];
    for (const p of who.payers) {
        results.push({
            ...(await rebalanceMember(client, p.userId, { remove: p.amount, reason: `Payment ${referenceCode || `#${transactionId}`} was reversed (${reversalReference})`, recordedBy: userId })),
            amount: p.amount,
        });
    }
    return results;
};

module.exports = { applySideFundPayment, generateDuesForPeriod, backfillDuesFromPeriod, rebalanceMember, payersOf, reversePayment };
