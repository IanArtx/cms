// ============================================================
// BACKUPS: THE FIGURES OF THAT DAY (v1.102.0)
// The same figures are worked out when a backup is made and again when it
// is put back, from the records. If one differs, nothing is kept.
// ============================================================
const { query } = require('../../config/database');
const gl = require('../glService');

const fixed = (n, d) => Number(n || 0).toFixed(d);
const figures = async () => {
    const out = [];
    const add = (key, label, value, currency = null) => out.push({ key, label, value: String(value), currency });
    const places = (code) => (['UGX', 'RWF', 'BIF'].includes(code) ? 0 : 2);
    const acc = (await query(`
        SELECT a.id, a.name, c.code, a.current_balance
        FROM accounts a JOIN currencies c ON c.id = a.currency_id ORDER BY a.id`)).rows;
    for (const a of acc) add(`account-${a.id}`, a.name, fixed(a.current_balance, places(a.code)), a.code);
    for (const s of (await query('SELECT c.code, SUM(b.principal_balance + b.accrued_interest) AS n FROM savings_balances b JOIN currencies c ON c.id = b.currency_id GROUP BY c.code ORDER BY c.code')).rows) add(`savings-${s.code}`, `Savings of all members, ${s.code}`, fixed(s.n, places(s.code)), s.code);
    const one = async (sql) => (await query(sql)).rows[0] || {};
    const side = await one('SELECT s.current_balance AS n, c.code FROM side_fund_config s LEFT JOIN currencies c ON c.id = s.currency_id WHERE s.id = 1');
    if (side.n !== undefined && side.n !== null) add('side-fund', 'Side fund', fixed(side.n, places(side.code || 'UGX')), side.code || 'UGX');
    for (const s of (await query(`SELECT c.code, SUM(s.amount) AS n FROM shareholder_contributions s JOIN currencies c ON c.id = s.currency_id WHERE s.status NOT IN ('REVERSED', 'REJECTED', 'CANCELLED') GROUP BY c.code ORDER BY c.code`)).rows) add(`paid-in-${s.code}`, `Paid in by members, ${s.code}`, fixed(s.n, places(s.code)), s.code);
    add('shares', 'Shares in total', Number((await one(`SELECT COALESCE(SUM(shares), 0) AS n FROM share_allotments WHERE status = 'ACTIVE'`)).n));
    const tb = await gl.computeTrialBalance({ basis: gl.BASIS.FUNCTIONAL });
    const b = tb.byCurrency[0];
    if (b) {
        let debit = 0; let credit = 0;
        for (const r of b.rows) { const d = r.balance >= 0 === ['ASSET', 'EXPENSE'].includes(r.accountType); if (d) debit += Math.abs(r.balance); else credit += Math.abs(r.balance); }
        const code = tb.meta?.functionalCurrency?.code || 'UGX';
        add('books-debit', 'Books, debit side', fixed(debit, 0), code); add('books-credit', 'Books, credit side', fixed(credit, 0), code);
    }
    add('members', 'Members', Number((await one(`SELECT COUNT(*) AS n FROM users u WHERE u.is_active AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.revoked_at IS NULL)`)).n));
    add('transactions', 'Transactions', Number((await one('SELECT COUNT(*) AS n FROM transactions')).n));
    add('documents', 'Documents', Number((await one('SELECT COUNT(*) AS n FROM documents')).n));
    return out;
};
const show = (f) => `${f.currency ? `${f.currency} ` : ''}${Number(f.value).toLocaleString('en-GB', { minimumFractionDigits: (f.value.split('.')[1] || '').length, maximumFractionDigits: 2 })}`;
module.exports = { figures, show };
