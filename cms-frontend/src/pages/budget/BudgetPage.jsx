// ============================================================
// BUDGET (v1.99.0) — /budget
// Planned and actual side by side, by category and month, for one
// financial year, in UGX with EUR beside it. Everyone reads it, the
// Treasurer prepares it, one Director (not the preparer) approves it.
// ============================================================
import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { budgetAPI } from '../../api/endpoints';
import PageHeader from '../../components/common/PageHeader';
import ErrorMessage from '../../components/common/ErrorMessage';
import { useConfirm } from '../../contexts/ConfirmContext';
import { formatDate, getErrorMessage } from '../../utils/helpers';
import { MonthBars, Rows, StatCard, Tile, dayText, money, monthShort, pctText, useStat } from '../../components/statistics/kit';
import BudgetForm from './BudgetForm';

const STATUS = { DRAFT: ['Draft', 'badge-gray'], WAITING: ['Waiting for a Director', 'badge-yellow'], APPROVED: ['In force', 'badge-green'], REFUSED: ['Sent back', 'badge-red'], REPLACED: ['Replaced', 'badge-gray'] };
const short = (n) => String(n || '').split(/ [›>/] /).pop();
const U = (n, o) => money('UGX', n, o);

const Line = ({ r, first }) => {
    const p = r.to_date.planned; const a = r.to_date.actual; const cost = r.nature === 'EXPENSE';
    const top = Math.max(1, p, a) * 1.08; const over = cost ? a > p * 1.1 && a - p >= 1 : a < p * 0.9;
    return (
        <div className="py-2.5">
            <div className="flex justify-between gap-3 text-[13.5px]" style={{ color: 'var(--cms-text-primary)' }}><span className="min-w-0">{short(r.name)}{!r.in_budget && <span className="badge-yellow ml-2">not in the budget</span>}</span><span className="stat-num font-extrabold text-right">{U(a)} <span className="font-semibold" style={{ color: 'var(--cms-text-muted)' }}>of {Math.round(p).toLocaleString('en-GB')}</span></span></div>
            <div className="relative h-3 rounded mt-1.5" style={{ background: 'var(--c-track)' }}><div className="h-3 rounded" style={{ width: `${Math.max(0, (a / top) * 100)}%`, background: over ? 'var(--c-low)' : 'var(--c-main)' }} />{p > 0 && <div className="absolute -top-1 h-5 w-[3px] rounded" style={{ left: `calc(${(p / top) * 100}% - 2px)`, background: 'var(--c-mark)' }} />}</div>
            <div className="text-xs mt-1" style={{ color: 'var(--cms-text-muted)' }}>{[p > 0 && `${pctText((a / p) * 100)} of the plan to date`, `${U(r.year.planned)} planned for the year`, first && r.year.first !== null && Math.abs(r.year.first - r.year.planned) >= 1 && `${U(r.year.first)} in the first budget`, r.includes.length > 0 && `with ${r.includes.map(short).join(', ')}`, r.note].filter(Boolean).join('. ')}</div>
        </div>
    );
};

const BudgetPage = () => {
    const [params, setParams] = useSearchParams();
    const year = params.get('year');
    const s = useStat(() => budgetAPI.get(year), [year]);
    const confirm = useConfirm();
    const [form, setForm] = useState(false);
    const [view, setView] = useState('todate');
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);
    const [error, setError] = useState(null);
    const d = s.data;
    const run = async (fn) => { setBusy(true); setError(null); setMsg(null); try { const r = await fn(); setMsg(r.data.message); s.reload(); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); } };
    const decide = async (approve) => {
        const note = await confirm(approve ? { title: `Approve the budget ${d.year.label}`, message: `Income ${U(sum('INCOME'))}, costs ${U(sum('EXPENSE'))}. It is in force at once${d.in_force ? ', and the present one is kept' : ''}.`, confirmLabel: 'Approve' } : { title: 'Send it back', message: 'The Treasurer can change it and send it again.', requireInput: true, inputLabel: 'What should change? (at least 5 characters)', confirmLabel: 'Send back' });
        if (note) run(() => budgetAPI.decide(d.open.id, { approve, note: approve ? undefined : note }));
    };
    const sum = (k) => (d.open?.lines || []).filter((l) => l.nature === k).reduce((x, l) => x + l.amounts.reduce((y, z) => y + z, 0), 0);
    const plan = d?.in_force; const o = d?.open; const up = d?.year.months_counted || 0;
    const eur = (n) => (d?.second_rate ? ` (${money(d.second_currency_code, n * d.second_rate)})` : '');
    const until = d && up > 0 ? dayText(up === 12 ? d.year.end : new Date(Date.UTC(Number(d.year.months[up - 1].slice(0, 4)), Number(d.year.months[up - 1].slice(5)), 0)).toISOString()) : null;
    const side = (nature, title) => {
        const rows = d.rows.filter((r) => r.nature === nature); const t = nature === 'INCOME' ? d.income : d.expense;
        return <StatCard title={title} unit={until && `To date, the plan up to ${until}`} note={plan ? 'The upright line is the plan to date.' : null}>{rows.length ? <div>{rows.map((r) => <div key={r.key} className="[&+&]:border-t" style={{ borderColor: 'var(--cms-border)' }}><Line r={r} first={d.changed} /></div>)}<div className="stat-row font-extrabold" style={{ borderTop: '2px solid var(--cms-border-strong)' }}><span className="flex-1">Together</span><span className="stat-num text-right">{U(t.to_date.actual)}{plan ? ` of ${Math.round(t.to_date.planned).toLocaleString('en-GB')}` : ''}</span></div></div> : <p className="m-0 text-sm" style={{ color: 'var(--cms-text-muted)' }}>Nothing yet.</p>}</StatCard>;
    };
    return (
        <div className="stat">
            <PageHeader title="Budget" subtitle="What was planned for the year, and what it came to so far"
                actions={d?.can_prepare && !form && (!o || o.status !== 'WAITING') ? <button type="button" className="btn-primary" onClick={() => { setForm(true); setMsg(null); }}>{o ? 'Continue the draft' : plan ? 'Change the budget' : 'Prepare the budget'}</button> : null} />
            {s.error && <ErrorMessage message={s.error} />}
            {error && <div className="mb-3"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            {msg && <p className="mb-3 text-sm text-green-700 bg-green-50 rounded-xl px-3 py-2" role="status">{msg}</p>}
            {d && (
                <div className="space-y-4">
                    {!form && <div className="flex gap-2 flex-wrap" role="group" aria-label="Financial year">{d.years.map((y) => <button key={y.end_year} type="button" className={`pill ${y.end_year === d.year.end_year ? 'pill-on' : ''}`} onClick={() => { setForm(false); setParams({ year: String(y.end_year) }, { replace: true }); }}>FY {y.label}</button>)}</div>}
                    {form ? <BudgetForm data={d} onClose={() => setForm(false)} onSaved={(m) => { setForm(false); setMsg(m); s.reload(); }} /> : (
                        <>
                            {o && (
                                <section className="card" style={{ borderColor: 'var(--cms-warn)' }}>
                                    <div className="flex items-center gap-2 flex-wrap"><span className={STATUS[o.status][1]}>{STATUS[o.status][0]}</span><b style={{ color: 'var(--cms-text-primary)' }}>Version {o.version_no}</b>{o.prepared_by_name && <span className="text-[13px]" style={{ color: 'var(--cms-text-secondary)' }}>prepared by {o.prepared_by_name}</span>}</div>
                                    {o.reason && <p className="mt-2 mb-0 text-sm" style={{ color: 'var(--cms-text-primary)' }}>Reason: {o.reason}</p>}
                                    {o.decision_note && <p className="mt-2 mb-0 text-sm" style={{ color: 'var(--cms-text-primary)' }}>Sent back: {o.decision_note}</p>}
                                    {o.lines && (
                                        <div className="overflow-x-auto mt-3" tabIndex={0}><table className="stat-table"><thead><tr><th className="text-left">For the year</th>{plan && <th className="text-right hidden sm:table-cell">In force</th>}<th className="text-right">Proposed</th>{plan && <th className="text-right">Change</th>}</tr></thead><tbody>
                                            {[['INCOME', 'Income'], ['EXPENSE', 'Costs']].map(([k, t]) => { const kept = d.rows.filter((r) => r.nature === k && r.in_budget); const now = (l) => kept.find((r) => (l.category_id ? r.category_id === l.category_id : r.gl_code === l.gl_code && !r.category_id))?.year.planned || 0; const gone = kept.filter((r) => !o.lines.some((l) => l.nature === k && (r.category_id ? l.category_id === r.category_id : l.gl_code === r.gl_code && !l.category_id)));
                                                return <Fragment key={k}><tr><th colSpan={plan ? 4 : 2} style={{ color: 'var(--cms-text-muted)', fontSize: 12 }}>{t}</th></tr>
                                                    {o.lines.filter((l) => l.nature === k).map((l) => { const y = l.amounts.reduce((a, b) => a + b, 0); return <tr key={`${l.category_id}-${l.gl_code}`}><th>{short(l.name)}</th>{plan && <td className="text-right hidden sm:table-cell">{U(now(l))}</td>}<td className="text-right">{U(y)}</td>{plan && <td className="text-right">{Math.abs(y - now(l)) < 1 ? '–' : U(y - now(l), { sign: true })}</td>}</tr>; })}
                                                    {plan && gone.map((r) => <tr key={r.key}><th>{short(r.name)}</th><td className="text-right hidden sm:table-cell">{U(r.year.planned)}</td><td className="text-right">removed</td><td className="text-right">{U(-r.year.planned)}</td></tr>)}
                                                    <tr><th>{t} together</th>{plan && <td className="text-right font-extrabold hidden sm:table-cell">{U((k === 'INCOME' ? d.income : d.expense).year.planned)}</td>}<td className="text-right font-extrabold">{U(sum(k))}<span className="block sm:inline">{eur(sum(k))}</span></td>{plan && <td className="text-right font-extrabold">{U(sum(k) - (k === 'INCOME' ? d.income : d.expense).year.planned, { sign: true })}</td>}</tr></Fragment>; })}
                                        </tbody></table></div>
                                    )}
                                    <div className="flex gap-2 mt-3 flex-wrap">
                                        {d.can_decide && <><button type="button" className="btn-primary" disabled={busy} onClick={() => decide(true)}>Approve</button><button type="button" className="btn-secondary" disabled={busy} onClick={() => decide(false)}>Send back</button></>}
                                        {d.can_prepare && ['DRAFT', 'REFUSED'].includes(o.status) && <button type="button" className="btn-primary" disabled={busy} onClick={() => run(() => budgetAPI.submit(o.id))}>Send to a Director</button>}
                                        {d.can_prepare && o.status === 'WAITING' && <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(() => budgetAPI.withdraw(o.id))}>Take it back</button>}
                                    </div>
                                </section>
                            )}
                            {!plan && !o && <section className="card text-sm" style={{ color: 'var(--cms-text-secondary)' }}>There is no budget for {d.year.label} yet. {d.can_prepare ? 'Prepare one; a Director then approves it.' : 'The Treasurer prepares it and a Director approves it.'} The actual figures are below.</section>}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-4">
                                <Tile label="Income to date" value={U(d.income.to_date.actual, { short: true })} sub={plan ? `of ${U(d.income.to_date.planned, { short: true })} planned` : null} />
                                <Tile tone={plan && d.expense.to_date.difference > 0 ? 'warn' : ''} label="Costs to date" value={U(d.expense.to_date.actual, { short: true })} sub={plan ? `of ${U(d.expense.to_date.planned, { short: true })} planned${d.expense.to_date.planned > 0 ? `, ${pctText((d.expense.to_date.actual / d.expense.to_date.planned) * 100)}` : ''}` : null} />
                                <Tile label="Left over to date" value={U(d.result.before_fx_and_tax, { short: true })} sub={plan ? `${U(d.result.planned_to_date, { short: true })} planned` : 'before exchange differences and tax'} />
                                <Tile label="Planned for the year" value={plan ? U(d.result.planned_year, { short: true }) : '–'} sub={plan ? `income less costs${eur(d.result.planned_year)}` : 'no budget in force'} />
                            </div>
                            <div className="seg max-w-md" role="group">{[['todate', 'To date'], ['months', 'Month by month']].map(([k, l]) => <button key={k} type="button" className={view === k ? 'on' : ''} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
                            {view === 'todate' && <div className="grid lg:grid-cols-2 gap-4 items-start">{side('EXPENSE', 'Costs')}{side('INCOME', 'Income')}</div>}
                            {view === 'months' && (
                                <>
                                    <StatCard title="Costs each month" unit="UGX million" note={plan ? 'The grey bar is the plan.' : null}><MonthBars label="Costs each month" goalName="planned" items={d.year.months.map((m, i) => ({ month: m, value: d.expense.actual[i], goal: d.expense.plan[i], text: U(d.expense.actual[i]), goalText: U(d.expense.plan[i]), short: i < up ? (d.expense.actual[i] / 1e6).toFixed(2) : '', low: plan && d.expense.actual[i] > d.expense.plan[i] * 1.1 }))} /></StatCard>
                                    <section className="card"><div className="overflow-x-auto" tabIndex={0}><table className="stat-table"><thead><tr><th className="text-left sticky left-0" style={{ background: 'var(--cms-surface)' }}>UGX</th>{d.year.months.map((m) => <th key={m} className="text-right">{monthShort(m)}</th>)}<th className="text-right">Year</th></tr></thead><tbody>
                                        {[['INCOME', 'Income', d.income], ['EXPENSE', 'Costs', d.expense]].map(([k, t, x]) => <Fragment key={k}>
                                            {d.rows.filter((r) => r.nature === k).map((r) => <Fragment key={r.key}><tr><th className="sticky left-0" style={{ background: 'var(--cms-surface)' }}>{short(r.name)}</th>{r.actual.map((a, i) => <td key={i} className="text-right">{i < up ? Math.round(a).toLocaleString('en-GB') : ''}</td>)}<td className="text-right font-extrabold">{Math.round(r.year.actual).toLocaleString('en-GB')}</td></tr>{r.plan && <tr style={{ color: 'var(--cms-text-muted)' }}><td className="sticky left-0 text-xs" style={{ background: 'var(--cms-surface)' }}>planned</td>{r.plan.map((a, i) => <td key={i} className="text-right">{Math.round(a).toLocaleString('en-GB')}</td>)}<td className="text-right">{Math.round(r.year.planned).toLocaleString('en-GB')}</td></tr>}</Fragment>)}
                                            <tr><th className="sticky left-0" style={{ background: 'var(--cms-surface-2)' }}>{t} together</th>{x.actual.map((a, i) => <td key={i} className="text-right font-extrabold" style={{ background: 'var(--cms-surface-2)' }}>{i < up ? Math.round(a).toLocaleString('en-GB') : ''}</td>)}<td className="text-right font-extrabold" style={{ background: 'var(--cms-surface-2)' }}>{Math.round(x.year.actual).toLocaleString('en-GB')}</td></tr></Fragment>)}
                                    </tbody></table></div></section>
                                </>
                            )}
                            <div className="grid lg:grid-cols-2 gap-4 items-start">
                                <StatCard title="From here to the profit in the books" unit={`FY ${d.year.label} so far`} note={`This is the profit of the Income Statement. Exchange differences and income tax are not budgeted.${d.second_rate ? ` EUR at the rate on file for ${dayText(d.rate_date)}.` : ''}`}>
                                    <Rows rows={[['Income', U(d.income.year.actual)], ['Costs', U(-d.expense.year.actual)], ['Exchange differences', U(d.result.fx)], ['Income tax', U(-d.result.tax)], ['Profit after tax', `${U(d.result.profit)}${eur(d.result.profit)}`]]} />
                                </StatCard>
                                {d.versions.length > 0 && <StatCard title="Versions" unit={d.budget.reference_code} note={d.changed ? 'The first approved budget is kept. Lines that changed show it.' : null}>{[...d.versions].reverse().map((v) => <div key={v.id} className="stat-row !items-start"><span className="flex-1"><b>Version {v.version_no}</b>{v.version_no === d.first_version && d.changed ? ' (the first budget)' : ''}<span className="block text-xs" style={{ color: 'var(--cms-text-muted)' }}>{[`Prepared by ${v.prepared_by_name}`, v.decided_by_name && `${v.status === 'REFUSED' ? 'sent back' : 'approved'} by ${v.decided_by_name} on ${formatDate(v.decided_at)}`].filter(Boolean).join(', ')}{v.reason ? `. ${v.reason}` : ''}</span></span><span className={STATUS[v.status][1]}>{STATUS[v.status][0]}</span></div>)}</StatCard>}
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};
export default BudgetPage;
