// ============================================================
// useMyStanding (v1.96.0) — a member's own position with the company,
// read from the endpoints that already serve "my" data (nothing new on
// the server, so the figures are the same ones the rest of the system
// shows):
//   profile      /users/me            shares, %, value, contributions
//   statement    /share-capital/me    credit towards shares, allotments
//   capital      /capital-goals/overview  what I owe, the open calls
//   fines        /fines/me
//   savings      /savings/me
//   ledger       /users/me/payment-ledger  money I paid in
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { usersAPI, shareCapitalAPI, capitalGoalsAPI, finesAPI, savingsAPI } from '../api/endpoints';

const val = (p) => p.then((r) => r.data.data).catch(() => null);

export default function useMyStanding({ ledgerLimit = 5 } = {}) {
    const [data, setData] = useState({ loading: true });

    const load = useCallback(async () => {
        const [profile, statement, capital, fines, savings, ledger] = await Promise.all([
            val(usersAPI.getMyProfile()),
            val(shareCapitalAPI.getMyStatement()),
            val(capitalGoalsAPI.getOverview()),
            val(finesAPI.getMine()),
            val(savingsAPI.getMySavings()),
            val(usersAPI.getMyPaymentLedger(ledgerLimit)),
        ]);
        const sh = (profile && profile.shareholding) || null;
        const shares = sh ? Number(sh.shares_held || 0) : Number((statement && statement.sharesHeld) || 0);
        // what I owe, per currency: open pledges + fines not settled
        const owe = {};
        Object.entries((capital && capital.me && capital.me.owed_by_currency) || {}).forEach(([c, n]) => { owe[c] = (owe[c] || 0) + Number(n); });
        const openFines = (fines || []).filter((f) => ['OUTSTANDING', 'PARTIALLY_PAID', 'PENDING'].includes(f.status));
        openFines.forEach((f) => { owe[f.currency_code] = (owe[f.currency_code] || 0) + Number(f.amount || 0) - Number(f.amount_paid || 0); });
        const creditCode = (statement && (statement.creditEntries || []).slice(-1)[0] || {}).currency_code || (sh && sh.currency_code) || null;
        setData({
            loading: false,
            profile,
            isShareholder: shares > 0,
            shares,
            percentage: sh ? Number(sh.percentage || 0) : Number((statement && statement.percentage) || 0),
            value: sh ? Number(sh.share_value || 0) : 0,
            valueCode: sh ? sh.currency_code : null,
            valueOther: (sh && sh.share_value_conversions) || [],
            pricePerShare: sh && shares ? Number(sh.share_value || 0) / shares : null,
            credit: statement ? Number(statement.creditBalance || 0) : 0,
            creditCode,
            allotments: (statement && statement.allotments) || [],
            owe,
            oweItems: (capital && capital.me && capital.me.owed) || [],
            openFines,
            fines: fines || [],
            savings: savings || [],
            ledger: ledger || [],
            capital,
            contributions: (profile && profile.total_contributions) || [],
        });
    }, [ledgerLimit]);

    useEffect(() => { load(); }, [load]);
    return { ...data, reload: load };
}
