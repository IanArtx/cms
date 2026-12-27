// ============================================================
// WHY DOES A CHECK DIFFER? (v1.102.1)
//   GET /api/statistics/checks/:key/cause    (officers)
//
// The nightly checks say THAT two figures differ; this says WHERE. It
// looks at the records as they are now and changes nothing:
//   { key, state, kept, worked_out, gap, words, lines: [{ text, sub, amount, currency, to }], next }
// ============================================================
const { query } = require('../config/database');
const { createError } = require('../utils/errors');

const c2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const find = (ref) => (ref ? `/find/${encodeURIComponent(ref)}` : null);
const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

const CAUSES = {
    async BALANCE() {
        const gl = require('./glService');
        const rows = await gl.findUnbalancedEntries();
        const meta = (await gl.computeBalanceSheet({})).meta;
        return {
            words: rows.length ? 'These entries do not have the same amount on both sides. The first is the largest.' : meta.unconvertedCount ? 'Every entry has the same amount on both sides, but some have no exchange rate for their day and are left out.' : 'Every entry has the same amount on both sides.',
            lines: [...rows.slice(0, 25).map((r) => ({ text: r.text || 'Adjusting entry', sub: [day(r.date), r.reference].filter(Boolean).join(' · '), amount: r.gap, currency: 'UGX', to: find(r.reference) })),
                ...meta.unconverted.slice(0, 10).map((u) => ({ text: 'No exchange rate for this entry', sub: [day(u.date), u.referenceCode || u.reference || u.currencyCode].filter(Boolean).join(' · '), to: find(u.referenceCode || u.reference) }))],
            next: rows.length ? 'Open the entry. If it was recorded wrongly, reverse it and record it again.' : meta.unconvertedCount ? 'Enter the missing rate under Exchange rates, then check again.' : 'Press "Check again now".',
        };
    },
    async CASH() {
        const rows = (await query(`
            SELECT a.account_name AS name, c.code, a.current_balance AS kept,
                   COALESCE((SELECT SUM(CASE WHEN t.transaction_type IN ('CREDIT', 'REVERSAL_CREDIT') THEN t.amount ELSE -t.amount END) FROM transactions t WHERE t.account_id = a.id AND t.status = 'POSTED'), 0) AS adds
            FROM   accounts a JOIN currencies c ON c.id = a.currency_id ORDER BY a.id`)).rows.filter((r) => Math.abs(r.kept - r.adds) >= 0.005);
        return {
            words: rows.length ? 'The balance of these accounts is not the sum of their entries.' : 'Every account equals its own entries. The difference comes from an exchange rate, or an entry on a day that has no rate.',
            lines: rows.map((r) => ({ text: r.name, sub: `balance ${Number(r.kept).toLocaleString('en-GB', { maximumFractionDigits: 2 })}, entries ${Number(r.adds).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`, amount: c2(r.kept - r.adds), currency: r.code, to: '/accounts' })),
            next: rows.length ? 'Compare the account with the bank statement to see which of the two is right, and tell the Admin.' : 'Look at the rates under Exchange rates, then check again.',
        };
    },
    async INCOME_STATEMENT() {
        const gl = require('./glService');
        const b = await require('./budgetService').getBudget();
        const lines = [];
        for (let i = 0; i < b.year.months_counted; i++) {
            const m = b.year.months[i]; const [y, mo] = m.split('-').map(Number);
            const is = (await gl.computeIncomeStatement({ fromDate: `${m}-01`, toDate: `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}` })).byCurrency[0];
            const here = c2(b.income.actual[i] - b.expense.actual[i] + b.fx[i] - b.tax[i]); const there = is ? is.netIncome : 0;
            if (c2(here - there) !== 0) lines.push({ text: new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), sub: `budget page ${here.toLocaleString('en-GB')}, Income Statement ${there.toLocaleString('en-GB')}`, amount: c2(here - there), currency: b.currency_code, to: '/reports/general-ledger' });
        }
        return { words: lines.length ? 'The two pages differ in these months.' : 'Month by month the two pages are the same.', lines, next: lines.length ? 'Open the Income Statement for that month and compare it with the budget page.' : 'Press "Check again now".' };
    },
    async SAVINGS_LEDGER() {
        const { ledgers } = await require('./memberLedgerService').savingsLedger(null, { from: null, to: null });
        const lines = ledgers.flatMap((l) => [
            ...l.unknown.map((u) => ({ text: 'A deposit without a member', sub: `${day(u.date)} · ${u.reference}`, amount: u.amount, currency: l.currency_code, to: '/savings?tab=ledger&who=all' })),
            ...l.differ.map((d) => ({ text: d.name, sub: `ledger ${d.ledger.toLocaleString('en-GB')}, balance ${d.kept.toLocaleString('en-GB')}${d.reversed_kept ? '. A reversed deposit was never taken off the balance' : ''}`, amount: d.gap, currency: l.currency_code, to: '/savings?tab=ledger&who=all' })),
        ]);
        return { words: lines.length ? 'Here the savings of a member are not the sum of the member\'s movements.' : 'Every member\'s savings equal the member\'s movements.', lines, next: lines.length ? 'Open Savings, Ledger, Every member. What can be settled there has a button.' : 'Press "Check again now".' };
    },
    async SIDE_FUND_LEDGER() {
        const l = await require('./memberLedgerService').sideFundAll({ from: null, to: null });
        const gap = c2(l.balance_kept - l.balance_now);
        return { words: gap ? 'The balance of the side fund is not the sum of its movements.' : 'The side fund equals its movements.', lines: gap ? [{ text: 'Side fund', sub: `ledger ${l.balance_now.toLocaleString('en-GB')}, balance ${l.balance_kept.toLocaleString('en-GB')}`, amount: gap, currency: l.currency_code, to: '/side-fund' }] : [], next: gap ? 'Compare the side fund\'s ledger with its account, movement by movement, and tell the Admin.' : 'Press "Check again now".' };
    },
};
// Where to look for the others
const LOOK = {
    SHARES: ['The members\' shares together are not the shares in issue.', 'Compare the register of members with the share certificates.', '/share-capital'],
    SHARE_CAPITAL: ['Shares were given out without the same amount in the books, or the other way round.', 'Compare the share register with the account Share capital in the general ledger.', '/share-capital'],
    CREDIT: ['The members\' credit is not the money that waits for shares in the books.', 'Compare each member\'s credit with the account Money waiting for shares.', '/share-capital'],
    INVESTMENTS: ['The records check lists each investment with both figures.', 'Open the records check.', '/reports/record-checks'],
    FUNDS: ['The records check lists each fund with both figures.', 'Open the records check.', '/reports/record-checks'],
    PROJECTS: ['The records check lists each project with both figures.', 'Open the records check.', '/reports/record-checks'],
    COLLECTED: ['A payment counts for a member but not for a goal, or the other way round.', 'Open Member by member and compare the months with the goal.', '/statistics/member-by-member'],
    VALUE_CHANGE: ['Part of the change in value is neither new shares, income, costs nor dividends.', 'Look for an entry made straight to equity in the general ledger.', '/reports/general-ledger'],
    HOLDINGS: ['One investment is valued differently in the list and in the total.', 'Open the records check.', '/reports/record-checks'],
    CASH_FLOW: ['Cash moved in a way that the two pages group differently, or a rate is missing.', 'Compare the Cash Flow Statement with Statistics, Money.', '/reports/general-ledger'],
};

const cause = async (key) => {
    const flags = require('./statisticsFlagsService');
    const c = (await flags.runChecks()).find((x) => x.key === key); // as it is now, not as it was last night
    if (!c) throw createError.notFound('This check was not found');
    const base = { key, label: c.label, state: c.state, kept: c.kept, worked_out: c.worked_out, gap: c2(c.kept - c.worked_out) };
    if (c.state !== 'DIFFERS') return { ...base, words: c.state === 'ROUNDING' ? 'Only rounding: amounts with parts of a cent were rounded at different moments. No money is missing and there is nothing to do.' : 'The two figures agree now.', lines: [], next: null };
    if (CAUSES[key]) return { ...base, ...(await CAUSES[key]()) };
    const [words, next, to] = LOOK[key] || ['', '', null];
    return { ...base, words, next, lines: c.detail ? [{ text: c.detail, to }] : to ? [{ text: 'Open the page', to }] : [] };
};

module.exports = { cause };
