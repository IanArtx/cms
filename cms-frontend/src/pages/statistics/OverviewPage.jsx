// ============================================================
// STATISTICS, THE OVERVIEW (v1.99.0) — everyone
// ============================================================
import { Link } from 'react-router-dom';
import { ArrowDownTrayIcon, ArrowTrendingUpIcon, BanknotesIcon, BuildingOffice2Icon, CalendarDaysIcon, ChartPieIcon, CheckIcon, CpuChipIcon, DevicePhoneMobileIcon, ExclamationCircleIcon, FlagIcon, UserIcon, UsersIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../contexts/AuthContext';
import { statisticsAPI } from '../../api/endpoints';
import { Hero, LineChart, MonthBars, OFFICERS, NameBars, StatCard, StatFrame, Tile, Waterfall, dayText, eur, money, monthLong, monthShort, pctText, plural, ugx, useRange, useStat } from '../../components/statistics/kit';
import { printStatistics } from './statisticsPrint';

const M = (n, sign) => `${sign && n > 0 ? '+' : n < 0 ? '−' : ''}${(Math.abs(n) / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: Math.abs(n) < 1e5 ? 2 : 1 })}`;
const Deeper = ({ to, icon: Icon, chip, title, sub }) => <Link to={to} className="tile !flex-row !items-center !gap-2.5 press"><span className={`ichip ichip-${chip}`}><Icon className="w-[18px] h-[18px]" /></span><span className="min-w-0"><b className="block text-sm">{title}</b><span className="block text-xs" style={{ color: 'var(--cms-text-muted)' }}>{sub}</span></span></Link>;

const OverviewPage = () => {
    const r = useRange();
    const { hasRole } = useAuth();
    const officer = hasRole(OFFICERS);
    const s = useStat(() => statisticsAPI.main(r.params), [r.search]);
    const d = s.data;
    const g = d?.growth;
    const points = (d?.series || []).filter((x) => x.share).map((x, i, a) => ({ value: x.share.ugx, text: ugx(x.share), name: i === a.length - 1 ? dayText(x.date, false) : monthShort(x.date.slice(0, 7)) }));
    const more = (p) => (p >= 0 ? 'Up' : 'Down');
    const over = d?.budget?.over_pct;
    return (
        <StatFrame title="Statistics" who="Everyone" ranges back={false} state={s}
            right={d && <button type="button" className="btn-secondary !min-h-[44px] flex items-center gap-1.5" onClick={() => printStatistics(d)}><ArrowDownTrayIcon className="w-4 h-4" />PDF</button>}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    <Hero label="What one share is worth" value={d.share ? ugx(d.share) : 'No shares yet'} side={eur(d.share)}
                        note={<>{g && `${more(g.share_ugx)} ${pctText(Math.abs(g.share_ugx))} since ${dayText(g.from)} (${ugx(g.start)}). `}{d.company && `The whole company: ${ugx(d.company, { short: true })}${eur(d.company) ? ` (${eur(d.company)})` : ''}, ${d.shares.toLocaleString('en-GB')} shares. `}<Link className="underline text-white" to={`/statistics/figure/share${r.search}`}>How it is worked out</Link></>}>
                        <LineChart points={points} label="Value of one share" />
                    </Hero>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-4">
                        <Tile figure="cash" tone="blue" label="Cash above the floor" value={ugx(d.cash.free, { short: true })} sub={d.cash.months !== null ? `${plural(d.cash.months, 'month')} of running costs` : eur(d.cash.free)} />
                        {d.collected && <Tile to={`/statistics/members${r.search}`} tone="teal" label={`Collected in ${monthLong(d.collected.month, false)}`} value={money(d.currency_code, d.collected.collected)} sub={`of ${money(d.currency_code, d.collected.called)} called`} />}
                        <Tile to={`/statistics/members${r.search}`} tone={d.overdue.count ? 'warn' : ''} label="Members up to date" value={`${d.up_to_date.ok} of ${d.up_to_date.members}`} sub={d.overdue.count ? `${plural(d.overdue.count, 'pledge')} overdue, ${money(d.currency_code, d.overdue.amount)}` : 'nothing is overdue'} />
                        {d.goal && <Tile to={`/statistics/goals?id=${d.goal.id}`} label={d.goal.title} value={pctText(d.goal.pct)} sub={d.goal.finish === 'REACHED' ? 'reached' : d.goal.finish ? `finish: about ${monthLong(d.goal.finish)}` : 'of the target'} />}
                    </div>
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4">
                        <StatCard title="Why the value changed" unit="UGX million" figure="change" note={d.change.steps.length ? null : 'Nothing changed in this time.'}>
                            <Waterfall start={{ label: `Value on ${dayText(d.range.start, false)}`, value: d.change.from.ugx }} steps={d.change.steps.map((x) => ({ label: x.label, value: x.ugx }))} end={{ label: 'Value now', value: d.change.to.ugx }} text={M} />
                        </StatCard>
                        <StatCard title="Are we doing better than the safe choice?" figure="growth" note={g ? (g.yearly !== null ? `That is ${pctText(g.yearly)} a year for one share.` : `Growth over the same ${g.days} days, not a yearly rate.`) : 'This appears once shares have a value on two days.'}>
                            {g && <NameBars nameWidth={118} max={Math.max(1, g.share_ugx, g.tbill || 0, g.prices || 0)} items={[{ name: 'One share', value: g.share_ugx, text: pctText(g.share_ugx) }, ...(g.tbill !== null ? [{ name: 'T-bill after tax', value: g.tbill, text: pctText(g.tbill), tone: 'sky' }] : []), ...(g.prices !== null ? [{ name: 'Prices (inflation)', value: g.prices, text: pctText(g.prices), tone: 'low' }] : [])]} />}
                        </StatCard>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 md:gap-4">
                        <Tile figure="costs" label="Running costs" value={ugx(d.costs.total, { short: true })} sub={d.costs.of_value_pct !== null ? `${pctText(d.costs.of_value_pct)} of the average company value` : null} />
                        <Tile to="/budget" tone={over > 0 ? 'warn' : ''} label="Against the budget" value={d.budget ? (over === null ? '–' : `${over > 0 ? '+' : ''}${pctText(over)}`) : 'No budget yet'} sub={d.budget ? (over > 0 && d.budget.most ? `mostly ${d.budget.most}` : 'costs of the financial year to date') : 'the Treasurer prepares it'} />
                        <Tile to={d.next_money ? `/investments/${d.next_money.id}` : '/investments'} tone="blue" label="Next money back" value={d.next_money ? dayText(d.next_money.date, false) : 'None planned'} sub={d.next_money && `${d.next_money.name}, ${money(d.next_money.currency_code, d.next_money.amount, { short: true })}`} />
                        <Tile figure="holding" label="Largest holding" value={d.holding ? pctText(d.holding.share_pct) : 'None'} sub={d.holding ? `${d.holding.name}, of the company value` : 'nothing is invested'} />
                        <Tile figure="lost" tone={d.lost.ugx > 0 ? 'warn' : ''} label={d.lost.ugx >= 0 ? 'Lost on exchange rates' : 'Gained on exchange rates'} value={ugx(Math.abs(d.lost.ugx), { short: true })} sub={plural(d.lost.count, 'transfer')} />
                        <Tile to={`/statistics/deadlines${r.search}`} tone={d.deadline.next && d.deadline.next.days <= 14 ? 'red' : ''} label="Next legal deadline" value={d.deadline.next ? dayText(d.deadline.next.date, false) : 'None'} sub={d.deadline.next && `${d.deadline.next.title}${d.deadline.next.same_day > 1 ? ` and ${d.deadline.next.same_day - 1} more` : ''}, ${plural(d.deadline.next.days, 'day')}${d.deadline.overdue ? `. ${d.deadline.overdue} earlier not marked as done` : ''}`} />
                    </div>
                    {d.collected_months.some((m) => m.called || m.collected) && (
                        <StatCard title="Collected each month" unit={d.currency_code} figure="collected" note={`${money(d.currency_code, d.collected_total.collected)} of ${money(d.currency_code, d.collected_total.called)} called. The grey bar is what was called.`}>
                            <MonthBars label="Collected each month" goalName="called" items={d.collected_months.map((m) => ({ month: m.month, value: m.collected, goal: m.called, text: money(d.currency_code, m.collected), goalText: money(d.currency_code, m.called), short: d.collected_months.length > 8 ? (m.collected / 1000).toFixed(1) : Math.round(m.collected).toLocaleString('en-GB'), low: m.called > 0 && m.collected < m.called * 0.9 && m.month < d.as_at.slice(0, 7) }))} />
                        </StatCard>
                    )}
                    <div className="grid md:grid-cols-2 gap-2.5 md:gap-4">
                        <Link to="/statistics/look-at" className="tile !flex-row !items-center !gap-3 press"><span className={`ichip ${d.flags.critical ? 'ichip-red' : d.flags.total ? 'ichip-warn' : 'ichip-ok'}`}>{d.flags.total ? <ExclamationCircleIcon className="w-5 h-5" /> : <CheckIcon className="w-5 h-5" />}</span><span><b className="block text-[15px]">{d.flags.total ? `${plural(d.flags.total, 'figure')} to look at` : 'No figure to look at'}</b><span className="block text-xs" style={{ color: 'var(--cms-text-muted)' }}>{d.flags.total ? [d.flags.critical && `${d.flags.critical} critical`, d.flags.warning && plural(d.flags.warning, 'warning'), d.flags.info && `${d.flags.info} for information`].filter(Boolean).join(', ') : 'checked every night'}</span></span></Link>
                        <Link to="/statistics/figure/checks" className="tile !flex-row !items-center !gap-3 press"><span className={`ichip ${d.checks.total && d.checks.ok === d.checks.total ? 'ichip-ok' : d.checks.total ? 'ichip-red' : 'ichip-blue'}`}>{d.checks.ok === d.checks.total ? <CheckIcon className="w-5 h-5" /> : <ExclamationCircleIcon className="w-5 h-5" />}</span><span><b className="block text-[15px]">{!d.checks.total ? 'The books are checked tonight' : d.checks.ok === d.checks.total ? 'The books agree everywhere' : `${d.checks.total - d.checks.ok} of the checks found a difference`}</b><span className="block text-xs" style={{ color: 'var(--cms-text-muted)' }}>{d.checks.total ? `${d.checks.ok} of ${d.checks.total} nightly checks passed` : 'every night at 02:00'}</span></span></Link>
                    </div>
                    <h2 className="!mt-6 mb-0 text-base font-extrabold md:hidden" style={{ color: 'var(--cms-text-primary)' }}>Look deeper</h2>
                    <div className="grid grid-cols-2 gap-2.5 md:hidden">
                        <Deeper to={`/statistics/members${r.search}`} icon={UsersIcon} chip="blue" title="Members" sub="payments, arrears" />
                        <Deeper to={`/statistics/mine${r.search}`} icon={UserIcon} chip="violet" title="My figures" sub="only mine" />
                        <Deeper to="/statistics/goals" icon={FlagIcon} chip="teal" title="Capital goals" sub="pace, months" />
                        <Deeper to={`/statistics/money${r.search}`} icon={BanknotesIcon} chip="ok" title="Money and FX" sub="cash, rates" />
                        <Deeper to={`/statistics/investments${r.search}`} icon={ArrowTrendingUpIcon} chip="blue" title="Investments" sub="value, income" />
                        <Deeper to={`/statistics/deadlines${r.search}`} icon={CalendarDaysIcon} chip="warn" title="Legal deadlines" sub="what is due" />
                        <Deeper to="/budget" icon={ChartPieIcon} chip="teal" title="Budget" sub="planned, actual" />
                        {officer && <Deeper to={`/statistics/office${r.search}`} icon={BuildingOffice2Icon} chip="violet" title="Office" sub="requests, meetings" />}
                        {officer && <Deeper to="/statistics/use" icon={DevicePhoneMobileIcon} chip="violet" title="System use" sub="totals only" />}
                        {officer && <Deeper to="/statistics/health" icon={CpuChipIcon} chip="ok" title="System health" sub="working, backups" />}
                    </div>
                </div>
            )}
        </StatFrame>
    );
};
export default OverviewPage;
