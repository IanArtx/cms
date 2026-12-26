// HOW A FIGURE IS WORKED OUT (v1.99.0): opens from the small i
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { statisticsAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { getErrorMessage } from '../../utils/helpers';
import { Hero, Rows, StatCard, StatFrame, dayText, eur, money, monthLong, ugx, useRange, useStat } from '../../components/statistics/kit';

const cell = (v) => (v && typeof v === 'object' ? (v.date ? dayText(v.date) : monthLong(v.month)) : typeof v === 'number' ? v.toLocaleString('en-GB', { maximumFractionDigits: 2 }) : v ?? '–');

const Comparisons = ({ rows, canSet, onSaved }) => {
    const [f, setF] = useState(null);
    const [error, setError] = useState(null);
    const save = async (e) => { e.preventDefault(); setError(null); try { await statisticsAPI.setComparison(f); setF(null); onSaved(); } catch (x) { setError(getErrorMessage(x)); } };
    const names = { TBILL: 'Treasury bill', PRICES: 'Prices (inflation)' };
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    return (
        <StatCard title="The figures we compare with" note={canSet ? 'Enter the latest one when a new treasury bill auction or price report comes out.' : null}>
            <Rows rows={rows.map((r) => [names[r.kind], `${r.annual_pct}% a year`, `${r.source}${r.kind === 'TBILL' ? `. Tax ${r.tax_pct}%` : ''}`])} />
            {canSet && !f && <button type="button" className="btn-secondary mt-2" onClick={() => setF({ kind: 'TBILL', annual_pct: '', tax_pct: 20, as_at: '', source: '' })}>Enter a newer figure</button>}
            {f && (
                <form onSubmit={save} className="mt-3 rounded-2xl p-3 grid sm:grid-cols-2 gap-3" style={{ background: 'var(--cms-surface-2)' }}>
                    {error && <div className="sm:col-span-2"><ErrorMessage message={error} /></div>}
                    <div><label className="label" htmlFor="cmp-kind">Figure</label><select id="cmp-kind" className="input" value={f.kind} onChange={set('kind')}><option value="TBILL">Treasury bill</option><option value="PRICES">Prices (inflation)</option></select></div>
                    <div><label className="label" htmlFor="cmp-pct">Percent a year</label><input id="cmp-pct" className="input" type="number" step="0.01" required value={f.annual_pct} onChange={set('annual_pct')} /></div>
                    {f.kind === 'TBILL' && <div><label className="label" htmlFor="cmp-tax">Tax on it (%)</label><input id="cmp-tax" className="input" type="number" step="0.1" min="0" max="99" required value={f.tax_pct} onChange={set('tax_pct')} /></div>}
                    <div><label className="label" htmlFor="cmp-date">Date of the figure</label><input id="cmp-date" className="input" type="date" required value={f.as_at} onChange={set('as_at')} /></div>
                    <div className="sm:col-span-2"><label className="label" htmlFor="cmp-src">Where it comes from</label><input id="cmp-src" className="input" required minLength={5} maxLength={300} value={f.source} onChange={set('source')} /></div>
                    <div className="sm:col-span-2 flex gap-2 justify-end"><button type="button" className="btn-secondary" onClick={() => setF(null)}>Cancel</button><button type="submit" className="btn-primary">Save the figure</button></div>
                </form>
            )}
        </StatCard>
    );
};

const FigurePage = () => {
    const { key } = useParams();
    const r = useRange();
    const s = useStat(() => statisticsAPI.figure(key, r.params), [key, r.search]);
    const d = s.data;
    const value = (x) => (x.plain !== undefined ? x.plain : x.own !== undefined ? money(d.currency, x.own) : `${ugx(x)}${x.eur ? ` (${eur(x)})` : ''}`);
    return (
        <StatFrame title={d?.title || 'How this figure is worked out'} who="How it is worked out" ranges={!['cash', 'overdue', 'goal', 'holding', 'checks', 'budget', 'currencies', 'back', 'registers', 'signed-in', 'parts', 'tasks', 'alerts', 'uptime', 'backups', 'security', 'storage'].includes(key)} state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    {d.value && <Hero label={d.title} value={ugx(d.value)} side={eur(d.value)} />}
                    <StatCard title="In plain words"><p className="m-0 text-sm leading-relaxed" style={{ color: 'var(--cms-text-primary)' }}>{d.plain}</p></StatCard>
                    {d.sum?.length > 0 && <StatCard title="The sum" note={d.note}><Rows rows={d.sum.map((x) => [x.label, value(x)])} /></StatCard>}
                    {d.checks && <StatCard title="The checks" unit={d.ran_at ? `Last run on ${dayText(d.ran_at)}` : 'They run tonight for the first time'}>{d.checks.map((c) => <div key={c.check_key} className="stat-row"><span className="flex-1">{c.label}{!c.ok && <span className="block text-xs" style={{ color: 'var(--c-bad)' }}>{c.detail || `${Number(c.kept).toLocaleString('en-GB')} and ${Number(c.worked_out).toLocaleString('en-GB')}`}</span>}</span><span className={`delta ${c.ok ? 'delta-up' : 'delta-down'}`}>{c.ok ? 'agrees' : 'differs'}</span></div>)}</StatCard>}
                    {d.table?.rows.length > 0 && <StatCard title={d.table.columns[0] === 'Month' || d.table.columns[0] === 'At the end of' ? 'Month by month' : 'One by one'} note={d.sum?.length ? null : d.note}><div className="overflow-x-auto" tabIndex={0}><table className="stat-table"><thead><tr>{d.table.columns.map((c, i) => <th key={c} className={i ? 'text-right' : 'text-left'}>{c}</th>)}</tr></thead><tbody>{d.table.rows.map((row, i) => <tr key={i}>{row.map((v, j) => (j ? <td key={j} className="text-right">{cell(v)}</td> : <th key={j}>{cell(v)}</th>))}</tr>)}</tbody></table></div></StatCard>}
                    {d.comparisons && <Comparisons rows={d.comparisons} canSet={d.can_set_comparison} onSaved={s.reload} />}
                    <StatCard title="Good to know"><Rows rows={[['Who can see it', d.who], ['Updated', key === 'checks' ? 'every night' : 'as soon as a record changes'], ['Formula', `version ${d.formula}`]]} /></StatCard>
                    {d.link && <Link to={d.link.to} className="btn-secondary w-full">Open the records: {d.link.label}</Link>}
                </div>
            )}
        </StatFrame>
    );
};
export default FigurePage;
