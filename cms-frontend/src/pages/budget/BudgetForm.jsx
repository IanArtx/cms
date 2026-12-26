// ============================================================
// PREPARING THE BUDGET (v1.99.0) — the Treasurer
// One line per category, twelve amounts in UGX. Type the year and spread
// it evenly, or open the months and type each one. Saved as a draft; it
// is in force only when one Director approves it.
// ============================================================
import { useEffect, useMemo, useState } from 'react';
import { ChevronDownIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { budgetAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { getErrorMessage } from '../../utils/helpers';
import { money, monthShort } from '../../components/statistics/kit';

const total = (a) => Math.round(a.reduce((s, x) => s + (Number(x) || 0), 0) * 100) / 100;
// the same whole amount in every month; the last month takes what is left over
const spread = (year) => { const each = Math.floor((Number(year) || 0) / 12); return Array.from({ length: 12 }, (_, i) => (i === 11 ? Math.round(((Number(year) || 0) - each * 11) * 100) / 100 : each)); };
let n = 0;
const toLine = (l) => ({ id: ++n, nature: l.nature, pick: l.category_id ? `C${l.category_id}` : l.gl_code ? `G${l.gl_code}` : '', amounts: l.amounts.map((x) => (x ? String(x) : '')), note: l.note || '', open: false });

const BudgetForm = ({ data, onClose, onSaved }) => {
    const from = data.open?.lines?.length ? data.open.lines : data.rows.filter((r) => r.in_budget).map((r) => ({ nature: r.nature, category_id: r.category_id, gl_code: r.gl_code, amounts: r.plan, note: r.note }));
    const [lines, setLines] = useState(() => from.map(toLine));
    const [reason, setReason] = useState(data.open?.reason || '');
    const [help, setHelp] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const change = !!data.in_force;
    useEffect(() => { budgetAPI.help().then((r) => setHelp(r.data.data)).catch((e) => setError(getErrorMessage(e))); }, []);
    const set = (id, patch) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    const add = (nature) => setLines((ls) => [...ls, toLine({ nature, amounts: Array(12).fill(0) })]);
    const options = useMemo(() => {
        const o = { INCOME: [], EXPENSE: [] };
        for (const c of help?.categories || []) for (const k of ['INCOME', 'EXPENSE']) if (!c.nature || c.nature === k) o[k].push([`C${c.category_id}`, c.name]);
        for (const g of help?.ledger || []) o[g.nature].push([`G${g.gl_code}`, `${g.name} (entries without a category)`]);
        return o;
    }, [help]);
    const lastTwelve = () => setLines(help.last_twelve.rows.map((r) => toLine({ ...r, amounts: spread(Math.round(r.total)) })));
    const sums = { INCOME: 0, EXPENSE: 0 }; lines.forEach((l) => { sums[l.nature] += total(l.amounts); });

    const save = async (e) => {
        e.preventDefault();
        const send = e.nativeEvent.submitter?.value === 'send';
        setBusy(true); setError(null);
        try {
            const r = await budgetAPI.save(data.year.end_year, { reason, lines: lines.map((l) => ({ nature: l.nature, category_id: l.pick[0] === 'C' ? Number(l.pick.slice(1)) : null, gl_code: l.pick[0] === 'G' ? l.pick.slice(1) : null, amounts: l.amounts.map((x) => Number(x) || 0), note: l.note || null })) });
            let msg = r.data.message;
            if (send) msg = (await budgetAPI.submit(r.data.data.version_id)).data.message;
            onSaved(msg);
        } catch (x) { setError(getErrorMessage(x)); setBusy(false); }
    };
    const group = (nature, title) => (
        <fieldset className="border-0 p-0 m-0">
            <legend className="text-[15px] font-extrabold mb-2" style={{ color: 'var(--cms-text-primary)' }}>{title}: {money('UGX', sums[nature])} in the year</legend>
            <div className="space-y-2.5">
                {lines.filter((l) => l.nature === nature).map((l) => {
                    const name = options[nature].find(([k]) => k === l.pick)?.[1] || 'No category chosen';
                    return (
                        <div key={l.id} className="rounded-2xl p-3" style={{ background: 'var(--cms-surface-2)', border: '1px solid var(--cms-border)' }}>
                            <div className="grid gap-2.5 md:grid-cols-[minmax(0,1fr)_190px_auto] items-end" data-no-review>
                                <div><label className="label" htmlFor={`bl-${l.id}`}>Category</label><select id={`bl-${l.id}`} className="input" required value={l.pick} onChange={(e) => set(l.id, { pick: e.target.value })}><option value="">Choose a category</option>{options[nature].map(([k, v]) => <option key={k} value={k}>{v}</option>)}{l.pick && !options[nature].some(([k]) => k === l.pick) && <option value={l.pick}>Loading…</option>}</select></div>
                                <div><label className="label" htmlFor={`by-${l.id}`}>Whole year (UGX)</label><input id={`by-${l.id}`} className="input" type="number" min="0" step="any" inputMode="decimal" value={total(l.amounts) || ''} onChange={(e) => set(l.id, { amounts: e.target.value === '' ? Array(12).fill('') : spread(e.target.value).map(String) })} /></div>
                                <div className="flex gap-2"><button type="button" className="btn-secondary !min-h-[44px] text-[13px] flex items-center gap-1" aria-expanded={l.open} onClick={() => set(l.id, { open: !l.open })}>Months <ChevronDownIcon className={`w-4 h-4 transition-transform ${l.open ? 'rotate-180' : ''}`} /></button><button type="button" className="btn-secondary !w-11 !min-h-[44px] !p-0" aria-label="Remove this line" onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}><TrashIcon className="w-4 h-4" /></button></div>
                            </div>
                            <span className="sr-only" data-review-note>{name}: {money('UGX', total(l.amounts))} in the year</span>
                            {l.open && <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2 mt-3" data-no-review>{data.year.months.map((m, i) => <label key={m} className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>{monthShort(m)} {m.slice(0, 4)}<input className="input !py-1.5 mt-0.5" type="number" min="0" step="any" inputMode="decimal" value={l.amounts[i]} onChange={(e) => set(l.id, { amounts: l.amounts.map((x, j) => (j === i ? e.target.value : x)) })} /></label>)}</div>}
                        </div>
                    );
                })}
                <button type="button" className="btn-secondary !min-h-[44px] text-[13px] flex items-center gap-1.5" onClick={() => add(nature)}><PlusIcon className="w-4 h-4" />Add {nature === 'INCOME' ? 'income' : 'a cost'}</button>
            </div>
        </fieldset>
    );
    return (
        <form onSubmit={save} className="card space-y-5">
            <div>
                <h2 className="m-0 text-lg font-extrabold" style={{ color: 'var(--cms-text-primary)' }}>{change ? 'Change' : 'Prepare'} the budget {data.year.label}</h2>
                <p className="mt-1 mb-0 text-[13px] leading-relaxed" style={{ color: 'var(--cms-text-secondary)' }}>Type the amount for the year and it is spread evenly, or open the months. Members' contributions, savings and transfers are not income, so they do not belong here.</p>
            </div>
            {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
            {help && help.last_twelve.rows.length > 0 && <button type="button" className="btn-secondary !min-h-[44px] text-[13px]" onClick={lastTwelve}>{lines.length ? 'Replace all lines with' : 'Start from'} the actual figures of the last 12 months</button>}
            {group('INCOME', 'Income')}
            {group('EXPENSE', 'Costs')}
            <p className="m-0 text-sm font-bold" style={{ color: 'var(--cms-text-primary)' }} data-review-note>Income {money('UGX', sums.INCOME)}, costs {money('UGX', sums.EXPENSE)}: {sums.INCOME - sums.EXPENSE >= 0 ? 'left over' : 'missing'} {money('UGX', Math.abs(sums.INCOME - sums.EXPENSE))}</p>
            {change && <div><label className="label" htmlFor="budget-reason">Why does the budget change?</label><input id="budget-reason" className="input" required minLength={5} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></div>}
            <div className="flex gap-2 justify-end flex-wrap"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" value="draft" className="btn-secondary" disabled={busy || !lines.length}>Save as draft</button><button type="submit" value="send" className="btn-primary" disabled={busy || !lines.length}>{busy ? 'Saving…' : 'Save and send to a Director'}</button></div>
        </form>
    );
};
export default BudgetForm;
