// ============================================================
// A REPORT IN THE SECOND CURRENCY (v1.102.1)
//
// Every figure used to be multiplied by the rate and rounded on its own,
// so the lines shown could end 0.01 away from the total under them. Now
// the total is converted first; the lines are converted and the cents left
// over go to the lines that were cut the most (largest remainder). So on
// every report the lines shown add up to the total shown, and what is
// owned equals what is owed plus equity. The official figures are the
// ones in the currency of the books; nothing of them is changed here.
// ============================================================
const n = (v) => parseFloat(v || 0);
const cents = (v, rate) => Math.round(n(v) * rate * 100);

// values (own currency) → whole cents that add up to `target`
export const spread = (values, rate, target) => {
    const exact = values.map((v) => n(v) * rate * 100);
    const out = exact.map(Math.floor);
    let left = target - out.reduce((s, v) => s + v, 0);
    // a line of zero stays zero
    const order = exact.map((v, i) => [v - Math.floor(v), i]).filter(([, i]) => n(values[i]) !== 0).sort((a, b) => b[0] - a[0]);
    if (!order.length) return out;
    for (let k = 0; left !== 0 && k < 10000; k++) {
        const i = left > 0 ? order[k % order.length][1] : order[order.length - 1 - (k % order.length)][1];
        out[i] += Math.sign(left); left -= Math.sign(left);
    }
    return out;
};
const lines = (rows, key, rate, target) => { const c = spread(rows.map((r) => r[key]), rate, target); return rows.map((r, i) => ({ ...r, [key]: c[i] / 100 })); };
const plain = (o, keys, rate) => Object.fromEntries(keys.filter((k) => o[k] !== null && o[k] !== undefined).map((k) => [k, cents(o[k], rate) / 100]));

export const balanceSheetIn = (cb, rate) => {
    const A = cents(cb.totalAssets, rate); const L = cents(cb.totalLiabilities, rate);
    // equity is what is left; a real difference in the books stays visible
    const E = cb.balanced ? A - L : cents(cb.totalEquity, rate);
    const eq = spread([...cb.equity.map((r) => r.balance), cb.netIncomeToDate], rate, E);
    return {
        ...cb, totalAssets: A / 100, totalLiabilities: L / 100, totalEquity: E / 100, difference: (A - L - E) / 100,
        assets: lines(cb.assets, 'balance', rate, A), liabilities: lines(cb.liabilities, 'balance', rate, L),
        equity: cb.equity.map((r, i) => ({ ...r, balance: eq[i] / 100 })), netIncomeToDate: eq[eq.length - 1] / 100,
        cashReconciliation: { ...cb.cashReconciliation, ...plain(cb.cashReconciliation, ['ledgerCash', 'actualCash'], rate) },
    };
};

export const trialBalanceIn = (cb, rate) => {
    const D = cents(cb.totalDebit, rate); const C = cb.balanced ? D : cents(cb.totalCredit, rate);
    const d = spread(cb.rows.map((r) => r.totalDebit), rate, D); const c = spread(cb.rows.map((r) => r.totalCredit), rate, C);
    return {
        ...cb, totalDebit: D / 100, totalCredit: C / 100,
        rows: cb.rows.map((r, i) => ({ ...r, totalDebit: d[i] / 100, totalCredit: c[i] / 100, balance: (Math.abs(n(r.balance) - (n(r.totalDebit) - n(r.totalCredit))) < 0.005 ? d[i] - c[i] : c[i] - d[i]) / 100 })),
    };
};

export const incomeStatementIn = (cb, rate) => {
    const R = cents(cb.totalRevenue, rate); const X = cents(cb.totalExpenses, rate);
    const tax = (cb.incomeTax || []).map((r) => ({ ...r, amount: cents(r.amount, rate) / 100 }));
    const before = R - X; const fx = cb.fxDetail;
    return {
        ...cb, totalRevenue: R / 100, totalExpenses: X / 100, revenue: lines(cb.revenue, 'amount', rate, R), expenses: lines(cb.expenses, 'amount', rate, X),
        ...(cb.profitBeforeTax !== undefined ? { profitBeforeTax: before / 100, incomeTax: tax } : {}),
        netIncome: (before - tax.reduce((s, r) => s + Math.round(r.amount * 100), 0)) / 100,
        fxDetail: fx && { ...fx, ...plain(fx, ['gains', 'losses'], rate), realised: fx.realised && { ...fx.realised, ...plain(fx.realised, ['gains', 'losses'], rate) }, unrealised: fx.unrealised && { ...fx.unrealised, ...plain(fx.unrealised, ['gains', 'losses'], rate) } },
    };
};

export const cashFlowIn = (cb, rate) => {
    const open = cents(cb.openingCash, rate); const close = cents(cb.closingCash, rate);
    const fx = cents(cb.fxEffectOnCash, rate);
    const N = cb.reconciles ? close - open - fx : cents(cb.netChangeInCash, rate);
    const [o, i, f] = spread([cb.operatingNet, cb.investingNet, cb.financingNet], rate, N);
    return { ...cb, ...plain(cb, ['expectedChange', 'internalTransfersNet'], rate), openingCash: open / 100, closingCash: close / 100, fxEffectOnCash: fx / 100, netChangeInCash: N / 100, operatingNet: o / 100, investingNet: i / 100, financingNet: f / 100 };
};
