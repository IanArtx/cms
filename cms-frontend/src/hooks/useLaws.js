// ============================================================
// v1.94.0 — the Acts the system cites, as adopted under Office › Laws.
//
//   const { cite, citation, laws } = useLaws();
//   cite('COMPANIES.RETURN_OF_ALLOTMENT')   → "s.59, Companies Act, Cap. 106"
//   citation('COMPANIES')                   → "Companies Act, Cap. 106"
//
// Read once per session (and again after a version is adopted on the
// Laws page, which calls refreshLaws()). Until it arrives, or if it
// cannot be read, the numbers used up to v1.93.0 are shown.
// ============================================================

import { useEffect, useState } from 'react';
import { lawsAPI } from '../api/endpoints';

const FALLBACK = {
    COMPANIES: {
        citation: 'Companies Act, 2012',
        refs: {
            'COMPANIES.RETURN_OF_ALLOTMENT': 's.61', 'COMPANIES.SHARES_AT_DISCOUNT': 's.68',
            'COMPANIES.ALTER_SHARE_CAPITAL_NOTICE': 's.72–73',
        },
    },
    INCOME_TAX: { citation: 'Income Tax Act', refs: {} },
    TAX_PROCEDURES: { citation: 'Tax Procedures Code Act', refs: {} },
};

let cached = null;
let pending = null;
const listeners = new Set();

const load = () => {
    if (!pending) {
        pending = lawsAPI.getCurrent()
            .then(r => { cached = r.data.data || null; listeners.forEach(fn => fn(cached)); return cached; })
            .catch(() => null)
            .finally(() => { pending = null; });
    }
    return pending;
};

export const refreshLaws = () => { cached = null; return load(); };

export const citeFrom = (laws, key) => {
    const act = String(key || '').split('.')[0];
    const v = (laws && laws[act]) || FALLBACK[act];
    if (!v) return '';
    const ref = (v.refs && v.refs[key]) || '';
    return ref ? `${ref}, ${v.citation}` : v.citation;
};

export default function useLaws() {
    const [laws, setLaws] = useState(cached);
    useEffect(() => {
        listeners.add(setLaws);
        if (!cached) load();
        return () => listeners.delete(setLaws);
    }, []);
    return {
        laws: laws || FALLBACK,
        cite: (key) => citeFrom(laws, key),
        citation: (act) => ((laws && laws[act]) || FALLBACK[act] || {}).citation || '',
    };
}
