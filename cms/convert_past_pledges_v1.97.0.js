// ============================================================
// ONE-TIME — pledges of past months shown the new way (v1.97.0)
//
// Pending-pack item 13, decided 23 Dec 2026: "convert the past month's
// pledges into accepted / reserved views".
// v1.93.0 split pledges into "accepted" (up to the equal share — owed
// by the deadline) and "reserved" (the rest, for round 2), but only for
// the months still in round 1 then. This shows the earlier months the
// same way:
//   • a round-1 pledge above that month's equal share becomes
//       accepted = the equal share
//       reserve  = the rest, marked "called" (it was asked for under the
//                  rule of the time, so it was owed)
//   • a pledge at or below the equal share is unchanged.
// An unpaid reserve from an old pledge STAYS OWED and its fines stand
// (confirmed 23 Dec 2026). The reserve stays inside the same pledge, so
// NOTHING paid, owed, fined or booked changes: only reserved_amount,
// reserve_status, reserve_called_amount and the new reserve_in_pledge
// flag are set. Pledges that were rejected or pardoned, pledges the
// system made, and months already under the v1.93.0 rules are left as
// they are. Safe to run again: a converted pledge is not touched twice.
//
// The run checks, before saving, that every month's and every member's
// pledged and paid totals, the fines, the payments and the books are
// exactly the same as before; if any check fails nothing is saved.
//
//     node update_live_database.js --url "…" --script convert_past_pledges_v1.97.0.js --dry-run
//     node update_live_database.js --url "…" --script convert_past_pledges_v1.97.0.js
// (without --url it uses the database in cms/.env)
// ============================================================

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const { Pool } = require('pg');

const dryRun = process.argv.includes('--dry-run');
const pool = new Pool({
    host: process.env.DB_HOST, port: parseInt(process.env.DB_PORT, 10) || 5432,
    database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

const n = (v) => (v === null || v === undefined ? 0 : parseFloat(v));
const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const money = (v) => r2(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = (s, w) => String(s).padEnd(w).slice(0, w);

// The rate on a date, the same way the system finds it everywhere else.
const { getExchangeRateOn } = require('./src/services/sharePricingService');
const rateOn = async (c, fromId, toId, date) => {
    try { return await getExchangeRateOn(c, fromId, toId, date); } catch (_) { return null; }
};

// Everything that must not change.
const snapshot = async (c) => {
    const rows = async (sql) => JSON.stringify((await c.query(sql)).rows);
    return {
        'Pledged and paid, each month': await rows(`
            SELECT monthly_call_id, SUM(pledged_amount)::text AS pledged, SUM(amount_settled)::text AS paid, COUNT(*) AS n
            FROM capital_goal_pledges GROUP BY monthly_call_id ORDER BY 1`),
        'Pledged and paid, each member': await rows(`
            SELECT user_id, currency_id, SUM(pledged_amount)::text AS pledged, SUM(amount_settled)::text AS paid
            FROM capital_goal_pledges GROUP BY 1, 2 ORDER BY 1, 2`),
        'Status of every pledge': await rows(`SELECT id, status, offered_amount::text AS o FROM capital_goal_pledges ORDER BY id`),
        'Payments on pledges': await rows(`
            SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0)::text AS s, COALESCE(SUM(converted_amount_goal_currency), 0)::text AS g
            FROM capital_goal_pledge_payments`),
        'Fines': await rows(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0)::text AS s FROM fines`),
        'Entries in the books': await rows(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0)::text AS s FROM transactions`),
    };
};

(async () => {
    const c = await pool.connect();
    let ok = false;
    try {
        const who = (await c.query('SELECT current_database() AS db')).rows[0].db;
        console.log(`\nDatabase: ${who} — ${dryRun ? 'DRY RUN, nothing will be saved' : 'SAVING'}\n`);
        const col = async (t, x) => (await c.query(
            `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, [t, x])).rows.length > 0;
        if (!(await col('capital_goal_pledges', 'reserve_in_pledge'))) {
            console.log('❌ This database is not at 1.97.0 yet. Run the updater first:  node update_live_database.js … --apply');
            process.exitCode = 1;
            return;
        }
        await c.query('BEGIN');
        const before = await snapshot(c);

        const rows = (await c.query(`
            SELECT p.id, p.user_id, p.currency_id, p.pledged_amount, p.amount_settled, p.status, p.baseline_amount_snapshot,
                   COALESCE(p.submitted_at::date, mc.iteration1_deadline)::text AS asof,
                   mc.id AS call_id, mc.period, mc.status AS call_status, g.title AS goal, g.currency_id AS goal_currency_id,
                   cur.code AS code, u.first_name || ' ' || u.last_name AS member, rr.reference_code,
                   (SELECT COUNT(*) FROM capital_goal_pledge_payments pp WHERE pp.pledge_id = p.id AND pp.fine_id IS NOT NULL) AS fines
            FROM   capital_goal_pledges p
            JOIN   capital_goal_monthly_calls mc ON mc.id = p.monthly_call_id
            JOIN   capital_goals g ON g.id = mc.capital_goal_id
            JOIN   currencies cur ON cur.id = p.currency_id
            JOIN   users u ON u.id = p.user_id
            LEFT JOIN references_registry rr ON rr.id = p.reference_id
            WHERE  p.iteration = 1
            AND    p.status NOT IN ('REJECTED', 'PARDONED')
            AND    COALESCE(p.is_system_generated, FALSE) = FALSE
            AND    mc.status <> 'ITERATION_1'
            AND    COALESCE(mc.round2_from_reserves, FALSE) = FALSE
            AND    COALESCE(p.reserved_amount, 0) = 0 AND p.reserve_status IS NULL
            AND    p.reserve_in_pledge = FALSE
            ORDER  BY g.title, mc.period, u.first_name, p.id`)).rows;

        console.log(`Round-1 pledges of past months looked at: ${rows.length}\n`);
        let converted = 0, unchanged = 0, noRate = 0, stillOwedTotal = 0;
        const lines = [];
        for (const p of rows) {
            const rate = await rateOn(c, p.goal_currency_id, p.currency_id, p.asof);
            if (rate === null) { noRate++; lines.push(`   ${pad(p.period, 8)} ${pad(p.member, 22)} ${p.code} ${money(p.pledged_amount)} — no exchange rate on ${p.asof}: left as it is`); continue; }
            const share = r2(n(p.baseline_amount_snapshot) * rate);
            const pledged = n(p.pledged_amount);
            if (!(pledged > share + 0.005)) { unchanged++; continue; }
            const reserve = Math.round((pledged - share) * 10000) / 10000;
            const owed = Math.max(0, pledged - n(p.amount_settled));
            stillOwedTotal += owed;
            await c.query(`
                UPDATE capital_goal_pledges
                SET    reserved_amount = $2, reserve_status = 'CALLED', reserve_called_amount = $2, reserve_in_pledge = TRUE
                WHERE  id = $1`, [p.id, reserve]);
            converted++;
            lines.push(`   ${pad(p.period, 8)} ${pad(p.member, 22)} ${p.code} ${pad(money(pledged), 12)} → accepted ${pad(money(share), 11)} + reserve called ${pad(money(reserve), 11)}` +
                ` · paid ${money(p.amount_settled)}${owed > 0.005 ? ` · ${money(owed)} still owed (stays owed)` : ' · paid in full'}` +
                `${n(p.fines) ? ` · ${p.fines} fine(s) stand` : ''}  [${p.reference_code || `pledge ${p.id}`}, ${p.goal}]`);
        }
        console.log('1) Pledges shown the new way:');
        console.log(lines.length ? lines.join('\n') : '   (none — no past pledge was above its month\'s equal share)');
        console.log(`\n   Converted: ${converted} · at or below the equal share (unchanged): ${unchanged}` +
            `${noRate ? ` · no rate, left as they are: ${noRate}` : ''}`);
        if (stillOwedTotal > 0.005) console.log(`   Still owed on converted pledges (unchanged by this): ${money(stillOwedTotal)} in the pledges' own currencies`);

        const after = await snapshot(c);
        console.log('\n2) Checks — nothing paid, owed, fined or booked changed:');
        let allGood = true;
        for (const k of Object.keys(before)) {
            const same = before[k] === after[k];
            if (!same) allGood = false;
            console.log(`   ${same ? '✅' : '❌'} ${k}`);
        }
        if (!allGood) {
            await c.query('ROLLBACK');
            console.log('\n❌ A check failed, so nothing was saved. Send me these lines (not the URL).');
            process.exitCode = 1;
            return;
        }
        if (dryRun) {
            await c.query('ROLLBACK');
            console.log('\nDRY RUN — rolled back, nothing was saved. If the list looks right, run the same line without --dry-run.');
        } else {
            await c.query('COMMIT');
            console.log(`\n✅ Saved — ${converted} pledge(s) now show accepted / reserve called.`);
        }
        ok = true;
    } catch (err) {
        try { await c.query('ROLLBACK'); } catch (_) { /* nothing to undo */ }
        console.error(`\n❌ Stopped: ${err.message}\nNothing was saved.`);
        process.exitCode = 1;
    } finally {
        c.release();
        await pool.end();
        if (!ok && !process.exitCode) process.exitCode = 1;
    }
})();
