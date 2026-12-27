// ============================================================
// SAVINGS DEPOSITS WITHOUT A RECORD OF THEIR OWN (v1.102.1)
//
// Until v1.41.0 a "savings portion" recorded with a contribution was put
// on the member's balance and into the savings account, but no entry was
// kept of whose it was. The ledger (v1.98.0) reads the entries, so those
// months were missing in it: money went out that had never come in, and
// the balance looked negative although it was right.
//
// The bank entry itself still tells whose money it was:
//   1. its text ends with the member's name ("Savings portion of
//      contribution — Mary Example"); exactly one person has that name;
//   2. or a share contribution was recorded in the very same moment by
//      the same person, for exactly one member.
// If neither is certain the entry is shown without a member, and the
// Treasurer or the Admin says whose it is (tie). Nothing is guessed.
//
// tie() only adds the missing record. The balance was credited on the day
// itself and is not touched, and the member's balance must really be
// missing that amount in the ledger, otherwise it is refused.
// ============================================================
const { query, withTransaction } = require('../config/database');
const { createError } = require('../utils/errors');
const { generateReference, linkReferenceToRecord, MODULE_CODES } = require('./referenceService');
const { logAction, ACTIONS, MODULES } = require('./auditService');

const SQL = `
    WITH people AS (
        SELECT id, lower(regexp_replace(trim(first_name || ' ' || last_name), '\\s+', ' ', 'g')) AS name FROM users
    ), loose AS (
        SELECT t.id AS tx, t.account_id, t.currency_id, t.category_id, t.amount, t.value_date::text AS value_date, t.description, t.created_by, t.transaction_date AS created_at,
               t.is_reversed, rr.reference_code, c.code AS currency_code,
               lower(regexp_replace(trim(split_part(t.description, ' — ', 2)), '\\s+', ' ', 'g')) AS named
        FROM   transactions t JOIN currencies c ON c.id = t.currency_id LEFT JOIN references_registry rr ON rr.id = t.reference_id
        WHERE  t.inflow_type = 'SAVINGS_DEPOSIT_IN' AND t.is_reversal = FALSE AND t.status = 'POSTED'
        AND    NOT EXISTS (SELECT 1 FROM member_savings s WHERE s.transaction_id = t.id)
        AND    NOT EXISTS (SELECT 1 FROM dividend_distributions d WHERE d.transaction_id = t.id)
        AND    NOT EXISTS (SELECT 1 FROM payment_acknowledgements p WHERE p.transaction_id = t.id AND p.source_type IN ('SIDE_FUND_PAYOUT', 'DEPOSIT_REFUND'))
    )
    SELECT l.*, rv.id AS rev_tx, rv.value_date::text AS rev_date, rvr.reference_code AS rev_ref,
           ARRAY(SELECT p.id FROM people p WHERE p.name = l.named) AS by_name,
           ARRAY(SELECT DISTINCT s.user_id FROM shareholder_contributions s WHERE s.created_at = l.created_at AND s.created_by = l.created_by) AS by_moment
    FROM   loose l
    LEFT JOIN transactions rv ON rv.reversal_of = l.tx LEFT JOIN references_registry rvr ON rvr.id = rv.reference_id
    ORDER  BY l.value_date, l.tx`;

// Every such deposit, with user_id when it is certain and null when it is not
const looseDeposits = async (client = null) => (await (client || { query }).query(SQL)).rows.map(({ by_name: n, by_moment: m, named, ...r }) => ({
    ...r, amount: Number(r.amount), user_id: n.length === 1 ? n[0] : n.length === 0 && m.length === 1 ? m[0] : null,
}));

// Adds the missing record. Used by the page, and before a reversal so that
// the member's balance goes down together with the bank account.
const addRecord = async (client, deposit, userId, by) => {
    const { referenceId } = await generateReference(client, (MODULE_CODES.SAVINGS || 'SAV'), 'SAV', 'SAVINGS', by.id);
    const r = await client.query(`
        INSERT INTO member_savings (reference_id, user_id, account_id, currency_id, category_id, principal_amount, deposit_date, entry_type, source,
                                    recorded_by, status, transaction_id, secretary_approved_by, secretary_approved_at, created_by, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'FLEXIBLE', 'TREASURY_DIRECT', $8, 'ACTIVE', $9, $8, $10, $11, $12) RETURNING id`,
    [referenceId, userId, deposit.account_id, deposit.currency_id, deposit.category_id, deposit.amount, deposit.value_date, deposit.created_by, deposit.tx, deposit.created_at, by.id,
        'Record added afterwards (v1.102.1): the deposit itself is from before v1.41.0']);
    await linkReferenceToRecord(client, referenceId, r.rows[0].id);
    return r.rows[0].id;
};

const tie = async (tx, userId, user) => withTransaction(async (client) => {
    await client.query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [tx]);
    const d = (await looseDeposits(client)).find((x) => x.tx === tx);
    if (!d) throw createError.badRequest('This deposit already has its member.');
    if (d.is_reversed) throw createError.badRequest('This deposit was reversed, so it changes nothing in anybody\'s savings.');
    const who = (await client.query(`SELECT id, first_name || ' ' || last_name AS name FROM users WHERE id = $1`, [userId])).rows[0];
    if (!who) throw createError.notFound('Member not found');
    const l = (await require('./memberLedgerService').savingsLedger(userId, { from: null, to: null })).ledgers.find((x) => x.currency_code === d.currency_code);
    const missing = l ? l.balance_kept - l.balance_now : 0;
    if (missing < d.amount - 0.005) throw createError.badRequest(`${who.name}'s savings do not miss this amount (missing: ${d.currency_code} ${Math.max(0, missing).toLocaleString('en-GB', { maximumFractionDigits: 2 })}). It belongs to somebody else.`);
    const id = await addRecord(client, d, who.id, user);
    await logAction(user.id, ACTIONS.SAVINGS_CREATED, MODULES.FINANCE, { recordType: 'member_savings', recordId: id, newValues: { transaction: d.reference_code, member: who.name, amount: d.amount }, description: `Earlier savings deposit ${d.reference_code} put under ${who.name} (${d.currency_code} ${d.amount}). No balance was changed.`, client });
    return who.name;
});

// A deposit reversed before v1.102.1: the bank account went down, the
// member's balance did not. This takes it off the balance too.
const settleReversed = async (tx, user) => withTransaction(async (client) => {
    await client.query('SELECT id FROM transactions WHERE id = $1 FOR UPDATE', [tx]);
    const d = (await looseDeposits(client)).find((x) => x.tx === tx && x.is_reversed && x.user_id);
    if (!d) throw createError.badRequest('This is settled already.');
    const l = (await require('./memberLedgerService').savingsLedger(d.user_id, { from: null, to: null })).ledgers.find((x) => x.currency_code === d.currency_code);
    if (!l || !l.differ.some((x) => x.gap > d.amount - 0.005)) throw createError.badRequest('This member\'s balance does not hold this amount too much.');
    const bal = (await client.query('SELECT principal_balance FROM savings_balances WHERE user_id = $1 AND currency_id = $2 FOR UPDATE', [d.user_id, d.currency_id])).rows[0];
    if (!bal || Number(bal.principal_balance) < d.amount) throw createError.badRequest('The member\'s balance is smaller than this deposit.');
    const id = await addRecord(client, d, d.user_id, user);
    await client.query(`UPDATE member_savings SET status = 'REVERSED', reversed_at = COALESCE($2::date, CURRENT_DATE), reversed_by = $3 WHERE id = $1`, [id, d.rev_date, user.id]);
    await client.query('UPDATE savings_balances SET principal_balance = principal_balance - $1 WHERE user_id = $2 AND currency_id = $3', [d.amount, d.user_id, d.currency_id]);
    await logAction(user.id, ACTIONS.SAVINGS_CREATED, MODULES.FINANCE, { recordType: 'member_savings', recordId: id, newValues: { transaction: d.reference_code, amount: d.amount, balance_before: Number(bal.principal_balance) }, description: `Reversed savings deposit ${d.reference_code} taken off the member's balance (${d.currency_code} ${d.amount})`, client });
});

module.exports = { settleReversed, looseDeposits, addRecord, tie };
