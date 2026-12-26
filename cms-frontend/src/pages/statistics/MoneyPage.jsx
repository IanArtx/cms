// STATISTICS, MONEY AND FX (v1.100.0): everyone
import { Link } from 'react-router-dom';
import { statisticsAPI } from '../../api/endpoints';
import { MonthBars, NameBars, SplitBar, StatCard, StatFrame, Tile, Waterfall, dayText, eur, money, monthShort, pctText, plural, ugx, useRange, useStat } from '../../components/statistics/kit';

const M = (n, sign) => `${sign && n > 0 ? '+' : n < 0 ? '−' : ''}${(Math.abs(n) / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: Math.abs(n) < 1e5 ? 2 : 1 })}`;
const M2 = (n) => (n / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TONES = ['main', 'teal', 'violet', 'low'];

const Floor = ({ a }) => {
    const top = Math.max(a.balance, a.floor, 1) * 1.04;
    return (
        <div className="mb-3">
            <div className="text-[13px] font-semibold mb-1" style={{ color: 'var(--cms-text-primary)' }}>{a.name}</div>
            <div className="relative h-4 rounded" style={{ background: 'var(--c-track)' }}><div className="h-4 rounded" style={{ width: `${Math.max(0, Math.min(100, (a.balance / top) * 100))}%`, background: a.available < 0 ? 'var(--c-bad)' : 'var(--c-main)' }} />{a.floor > 0 && <div className="absolute -top-0.5 h-5 w-0.5" style={{ left: `${(a.floor / top) * 100}%`, background: 'var(--c-mark)' }} />}</div>
            <div className="flex justify-between text-xs mt-1" style={{ color: 'var(--cms-text-secondary)' }}><span>{a.floor > 0 ? `Floor ${money(a.currency_code, a.floor)}` : 'No floor'}</span><span>{a.available >= 0 ? `${money(a.currency_code, a.available)} above it` : `${money(a.currency_code, -a.available)} below it`}</span></div>
        </div>
    );
};
const MoneyPage = () => {
    const r = useRange();
    const s = useStat(() => statisticsAPI.money(r.params), [r.search]);
    const d = s.data;
    const tr = d?.transfers.list.filter((t) => t.gap_pct !== null) || [];
    const over = d?.budget?.rows.filter((x) => x.planned > 0 && x.actual >= x.planned * d.budget.times) || [];
    const worst = [...tr].sort((a, b) => a.gap_pct - b.gap_pct)[0];
    return (
        <StatFrame title="Money and FX" who="Everyone" ranges state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-4">{d.accounts.map((a, i) => <Tile key={a.id} tone={i ? 'teal' : 'blue'} label={a.name} value={money(a.currency_code, a.balance, { short: true })} sub={a.currency_code === 'EUR' ? ugx(a.side, { short: true }) : eur(a.side)} />)}</div>
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        <StatCard title="Where the cash went" unit="UGX million" figure="cashflow" note="All accounts together. EUR is counted at the rate on file for each day.">
                            <Waterfall start={{ label: `Cash on ${dayText(d.range.start, false)}`, value: d.flow.from.ugx }} steps={d.flow.steps.map((x) => ({ label: x.label, value: x.ugx }))} end={{ label: 'Cash now', value: d.flow.to.ugx }} text={M} />
                        </StatCard>
                        <div className="space-y-3 md:space-y-4">
                            <StatCard title="Room above the spending floor" figure="cash" note={d.room.months !== null ? `All accounts together, and after approved requests${d.room.deposits ? ' and members\' deposits' : ''}: ${ugx(d.room.free, { short: true })}, enough for about ${plural(d.room.months, 'month')} of running costs with no new money.` : `All accounts together: ${ugx(d.room.free, { short: true })}.`}>{d.accounts.map((a) => <Floor key={a.id} a={a} />)}</StatCard>
                            <StatCard title="Money by currency" figure="currencies" note="Cash and investments together."><SplitBar parts={d.currencies.map((c, i) => ({ label: c.code, value: c.ugx, text: pctText(c.pct), tone: TONES[i % 4] }))} /></StatCard>
                        </div>
                        <StatCard title="Spending against the budget" unit={d.budget ? `UGX million, FY ${d.budget.label} to date` : null} figure="budget" note={d.budget ? `The upright line is the budget. In all, ${M2(d.budget.actual)} of ${M2(d.budget.planned)}.${over.length ? ` ${over.map((x) => x.name).join(', ')} ${over.length > 1 ? 'are' : 'is'} far above budget.` : ''}` : null}>
                            {d.budget ? <NameBars nameWidth={104} items={d.budget.rows.slice(0, 8).map((x) => ({ name: x.name, value: x.actual, mark: x.planned, text: M2(x.actual), tone: x.planned > 0 ? (x.actual >= x.planned * d.budget.times ? 'low' : 'main') : 'low' }))} /> : <p className="m-0 text-sm" style={{ color: 'var(--cms-text-secondary)' }}>No budget is in force for this year. <Link className="underline" to="/budget">The Treasurer prepares it</Link>.</p>}
                        </StatCard>
                        <StatCard title="Running costs each month" unit="UGX million" figure="costs" note={d.costs.normal ? `The dashed line is a normal month, ${M2(d.costs.normal)}.` : null}><MonthBars label="Running costs each month" line={d.costs.normal} items={d.costs.months.map((x) => ({ month: x.month, value: x.ugx, text: `UGX ${M2(x.ugx)} million`, short: M2(x.ugx) }))} /></StatCard>
                        <StatCard className="md:col-span-2" title="Transfer rates against Bank of Uganda" figure="lost" note={tr.length ? `The upright line is the ${d.transfers.limit}% limit. ${plural(d.transfers.compared, 'transfer')} ${d.transfers.lost.ugx >= 0 ? 'lost' : 'gained'} ${ugx(Math.abs(d.transfers.lost.ugx), { short: true })}${d.transfers.lost.eur ? ` (${money('EUR', Math.abs(d.transfers.lost.eur))})` : ''} against the official rate${worst && -worst.gap_pct > d.transfers.limit ? `; the lowest rate was on ${dayText(worst.date, false)}` : ''}.` : null}>
                            {tr.length ? <NameBars nameWidth={112} max={Math.max(d.transfers.limit * 2, ...tr.map((t) => -t.gap_pct))} items={tr.slice(-12).map((t) => ({ name: `${dayText(t.date, false)} · ${money(t.sent_code, t.sent)}`, value: Math.max(0, -t.gap_pct), mark: d.transfers.limit, tone: -t.gap_pct > d.transfers.limit ? 'low' : 'main', text: `${t.gap_pct < 0 ? '−' : '+'}${pctText(Math.abs(t.gap_pct))}` }))} /> : <p className="m-0 text-sm" style={{ color: 'var(--cms-text-secondary)' }}>No transfer between currencies with an official rate in this time ({d.range.months.length ? monthShort(d.range.months[0]) : ''} on).</p>}
                        </StatCard>
                    </div>
                </div>
            )}
        </StatFrame>
    );
};
export default MoneyPage;
