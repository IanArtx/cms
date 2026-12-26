// ============================================================
// ONE-TIME — side fund months and credit put right (v1.98.0)
//
// Requested 26 Dec 2026: "a member got credit for paying more in the
// side fund but the money was reversed though the credit amount stayed
// and the past months of the side fund were deducted instead."
//
// For every member now in the side fund this looks for two faults left
// behind by reversals made before v1.98.0:
//   1. CREDIT WHILE A MONTH IS UNPAID — what the member has in the fund
//      (months paid + credit) is right, but in the wrong place. It is
//      spread again over the months, oldest first; only what is left
//      stays as credit.
//   2. A REVERSED PAYMENT STILL COUNTED — a payment from before payments
//      were tracked (v1.41.0) was reversed in the books, but the
//      member's months or credit were never lowered. It is taken out,
//      only when the system is certain which member it was for. The
//      others are listed for you to look at and are NOT changed.
//
// The books, the accounts and the side fund's own balance are not
// touched. Before saving, the run checks that they are exactly the same;
// if any check fails nothing is saved. Safe to run again: it then finds
// nothing.
//
//     node update_live_database.js --url "…" --script repair_side_fund_credit_v1.98.0.js --dry-run
//     node update_live_database.js --url "…" --script repair_side_fund_credit_v1.98.0.js
// (without --url it uses the database in cms/.env)
// ============================================================

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const { Pool } = require('pg');
const { rebalanceMember, payersOf } = require('./src/services/sideFundService');

const dryRun = process.argv.includes('--dry-run');
const pool = new Pool({
    host: process.env.DB_HOST, port: parseInt(process.env.DB_PORT, 10) || 5432,
    database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});
const n = (v) => (v === null || v === undefined ? 0 : parseFloat(v));
const money = (v) => n(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const one = async (c, sql) => n((await c.query(sql)).rows[0].v);
const inRecords = (c) => one(c, `
    SELECT (SELECT COALESCE(SUM(amount_paid), 0) FROM side_fund_dues)
         + (SELECT COALESCE(SUM(credit_balance), 0) FROM side_fund_member_credit)
         + (SELECT COALESCE(SUM(credit_applied), 0) FROM side_fund_membership_events WHERE event_type = 'REMOVED') AS v`);
const inBooks = (c) => one(c, `
    SELECT COALESCE(SUM(amount), 0) AS v FROM transactions
    WHERE inflow_type = 'SIDE_FUND_CONTRIBUTION_IN' AND is_reversed = FALSE AND is_reversal = FALSE`);
const snapshot = async (c) => ({
    'Entries in the books': JSON.stringify((await c.query('SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0)::text AS s FROM transactions')).rows),
    'Account balances': JSON.stringify((await c.query('SELECT id, current_balance::text AS b FROM accounts ORDER BY id')).rows),
    'Side fund balance': JSON.stringify((await c.query('SELECT current_balance::text AS b FROM side_fund_config')).rows),
});

(async () => {
    const c = await pool.connect();
    let ok = false;
    try {
        const who = (await c.query('SELECT current_database() AS db')).rows[0].db;
        console.log(`\nDatabase: ${who} — ${dryRun ? 'DRY RUN, nothing will be saved' : 'SAVING'}\n`);
        if (!(await c.query(`SELECT to_regclass('public.capital_goal_changes') IS NOT NULL AS ok`)).rows[0].ok) {
            console.log('❌ This database is not at 1.98.0 yet. Run the updater first:  node update_live_database.js … --apply');
            process.exitCode = 1;
            return;
        }
        const names = new Map((await c.query(`SELECT id, first_name || ' ' || last_name AS name FROM users`)).rows.map((u) => [u.id, u.name]));
        await c.query('BEGIN');
        const before = await snapshot(c);
        const recordsBefore = await inRecords(c);
        const books = await inBooks(c);
        console.log(`Paid in by members, in the books (not reversed): ${money(books)}`);
        console.log(`The same in the members' months and credit:      ${money(recordsBefore)}`);
        console.log(Math.abs(recordsBefore - books) < 0.01 ? '✅ They agree.\n' : `⚠️  Difference: ${money(recordsBefore - books)}\n`);

        // ---- 2. reversed payments never taken out ----
        let removed = 0;
        const unsure = [];
        const old = (await c.query(`
            SELECT t.id, t.amount, t.value_date::text AS d, rr.reference_code
            FROM   transactions t JOIN references_registry rr ON rr.id = t.reference_id
            WHERE  t.inflow_type = 'SIDE_FUND_CONTRIBUTION_IN' AND t.is_reversed = TRUE AND t.is_reversal = FALSE
            AND    NOT EXISTS (SELECT 1 FROM side_fund_payment_applications a WHERE a.transaction_id = t.id)
            ORDER  BY t.value_date, t.id`)).rows;
        let excess = recordsBefore - books;
        for (const t of old) {
            const amount = n(t.amount);
            if (excess < amount - 0.01) continue; // already put right by hand
            const p = await payersOf(c, { transactionId: t.id, amount, referenceCode: t.reference_code });
            const member = p && p.payers[0].userId;
            const isIn = member && (await c.query('SELECT 1 FROM side_fund_members WHERE user_id = $1 AND is_in', [member])).rows.length;
            if (!p || !isIn) { unsure.push(t); continue; }
            await c.query('SAVEPOINT one');
            try {
                const r = await rebalanceMember(c, member, { remove: amount, reason: `Put right (v1.98.0): payment ${t.reference_code} had been reversed but was still counted` });
                await c.query(`
                    INSERT INTO side_fund_payment_applications (transaction_id, user_id, due_id, application_type, amount, is_reversed, reversed_at)
                    VALUES ($1, $2, NULL, 'CREDIT_BANKED', $3, TRUE, NOW())`, [t.id, member, amount]);
                print(names.get(member), `reversed payment ${t.reference_code} of ${money(amount)} taken out`, r);
                removed++; excess -= amount;
            } catch (e) {
                await c.query('ROLLBACK TO SAVEPOINT one');
                unsure.push(t);
            }
        }

        // ---- 1. credit while a month is unpaid ----
        let moved = 0;
        const members = (await c.query('SELECT user_id FROM side_fund_members WHERE is_in = TRUE ORDER BY user_id')).rows;
        for (const m of members) {
            const bad = (await c.query(`
                SELECT 1 FROM side_fund_member_credit k WHERE k.user_id = $1 AND k.credit_balance > 0
                AND EXISTS (SELECT 1 FROM side_fund_dues d JOIN side_fund_members s ON s.user_id = d.user_id
                            WHERE d.user_id = $1 AND d.period >= s.start_period AND d.amount_paid < d.amount_due)
                UNION
                SELECT 1 FROM side_fund_dues d JOIN side_fund_members s ON s.user_id = d.user_id
                WHERE d.user_id = $1 AND d.period >= s.start_period AND d.amount_paid < d.amount_due
                AND EXISTS (SELECT 1 FROM side_fund_dues l WHERE l.user_id = $1 AND l.period > d.period AND l.amount_paid > 0)`, [m.user_id])).rows.length;
            if (!bad) continue;
            const r = await rebalanceMember(c, m.user_id, { reason: 'Put right (v1.98.0): credit used for the oldest unpaid months' });
            if (r.changed.length || r.creditBefore !== r.creditAfter) { print(names.get(m.user_id), 'months and credit put in order', r); moved++; }
        }

        if (!removed && !moved) console.log('Nothing to put right.');
        if (unsure.length) {
            console.log('\n⚠️  Reversed payments the system cannot place with certainty — NOT changed, please look at them:');
            for (const t of unsure) console.log(`   ${t.reference_code}  ${t.d}  ${money(t.amount)}`);
        }

        const after = await snapshot(c);
        console.log('\nChecks:');
        let good = true;
        for (const k of Object.keys(before)) {
            const same = before[k] === after[k];
            good = good && same;
            console.log(`   ${same ? '✅' : '❌'} ${k}: ${same ? 'unchanged' : 'CHANGED'}`);
        }
        const recordsAfter = await inRecords(c);
        const agree = Math.abs(recordsAfter - books) < 0.01;
        console.log(`   ${agree ? '✅' : '⚠️ '} Members' months and credit ${money(recordsAfter)} against ${money(books)} in the books${agree ? '' : ' — see the payments listed above, or money recorded another way'}`);
        if (!good) { console.log('\n❌ A check failed — nothing saved.'); process.exitCode = 1; return; }
        ok = !dryRun;
        console.log(dryRun ? '\nDry run finished — nothing was saved. Run it again without --dry-run to save.' : '\n✅ Saved.');
    } catch (e) {
        console.error('\n❌ Stopped, nothing saved:', e.message);
        process.exitCode = 1;
    } finally {
        await c.query(ok ? 'COMMIT' : 'ROLLBACK').catch(() => {});
        c.release();
        await pool.end();
        // the shared service opens its own connection pool
        try { await require('./src/config/database').pool.end(); } catch (_) { /* not open */ }
    }
})();

function print(name, what, r) {
    console.log(`• ${name} — ${what}`);
    for (const m of r.changed) console.log(`     ${m.period}: paid ${money(m.before)} → ${money(m.after)} of ${money(m.due)}`);
    console.log(`     credit: ${money(r.creditBefore)} → ${money(r.creditAfter)}`);
}
