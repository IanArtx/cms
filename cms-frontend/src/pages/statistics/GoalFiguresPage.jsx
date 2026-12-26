// CAPITAL GOALS IN FIGURES (v1.99.0): everyone. Low months are noted here
// and raise no warning anywhere (26 Dec 2026).
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { statisticsAPI } from '../../api/endpoints';
import { Hero, MonthBars, Rows, SplitBar, StatCard, StatFrame, dayText, money, monthLong, pctText, useStat } from '../../components/statistics/kit';

const later = (from, n) => { const [y, m] = from.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const when = (f) => (f === 'REACHED' ? 'reached' : f ? monthLong(f) : 'not at this pace');

const GoalFiguresPage = () => {
    const [params, setParams] = useSearchParams();
    const id = params.get('id');
    const s = useStat(() => statisticsAPI.goals(id), [id]);
    const [each, setEach] = useState('');
    const d = s.data; const g = d?.goal; const c = g?.currency_code;
    const perMember = Number(each) || (g && g.members ? Math.ceil((g.months[0]?.planned || 0) / g.members / 50) * 50 + 50 : 0);
    const month = g ? perMember * g.members : 0;
    const finish = g && (g.left <= 0 ? 'REACHED' : month > 0 ? later(g.now, Math.min(1200, Math.ceil(g.left / month))) : null);
    const past = g ? g.months.filter((m) => m.month <= g.now) : [];
    const lastLow = g?.last_month && g.last_month.collected < g.last_month.planned - 0.01;
    const full = g ? Math.max(g.target, g.planned_by_now, g.collected) : 1;
    return (
        <StatFrame title="Capital goals" who="Everyone" state={s}>
            {d && d.goals.length > 1 && <div className="flex gap-2 mb-3 flex-wrap">{d.goals.map((x) => <button key={x.id} type="button" className={`pill ${x.id === g?.id ? 'pill-on' : ''}`} onClick={() => setParams({ id: String(x.id) }, { replace: true })}>{x.title}</button>)}</div>}
            {d && !g && <div className="card text-sm">There is no capital goal yet.</div>}
            {g && (
                <div className="space-y-3 md:space-y-4">
                    <Hero label={g.title} value={money(c, g.collected)} side={`of ${money(c, g.target)}, ${pctText(g.pct)}`} note={<>{g.left > 0 ? `${money(c, g.left)} to go. ${g.status === 'ACTIVE' && g.pace.finish ? `At the pace of a normal month it is reached in about ${monthLong(g.pace.finish)}. ` : ''}` : 'The target is reached. '}<Link to={`/capital-goals/${g.id}`} className="underline text-white">Open the goal</Link></>} />
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        <StatCard title="Where we are and where we should be" figure="goal" note={g.behind > 0.5 ? `${money(c, g.behind)} behind the plan. The upright line is the plan.` : g.behind < -0.5 ? `${money(c, -g.behind)} ahead of the plan. The upright line is the plan.` : 'As planned.'}>
                            <div className="relative h-4 rounded" style={{ background: 'var(--c-track)' }}><div className="h-4 rounded" style={{ width: `${(g.collected / full) * 100}%`, background: 'var(--c-main)' }} /><div className="absolute -top-1 h-6 w-[3px] rounded" style={{ left: `calc(${(g.planned_by_now / full) * 100}% - 2px)`, background: 'var(--c-mark)' }} /></div>
                            <div className="flex justify-between mt-2 text-xs" style={{ color: 'var(--cms-text-secondary)' }}><span>Collected {money(c, g.collected)}</span><span>Planned by now {money(c, g.planned_by_now)}</span></div>
                        </StatCard>
                        <StatCard title="How the months ended" figure="goal" note={[g.missing_now > 0.01 && g.status === 'ACTIVE' && `${money(c, g.missing_now)} is still missing for ${monthLong(g.now, false)}.`, lastLow && `Noted: ${monthLong(g.last_month.month, false)} collected ${pctText(g.last_month.pct)} of what was planned.`].filter(Boolean).join(' ') || null}>
                            <SplitBar parts={[{ label: 'Met in round 1:', value: g.how.round1, tone: 'ok' }, { label: 'Met in round 2:', value: g.how.round2, tone: 'sky' }, { label: 'Short:', value: g.how.short, tone: 'low' }, { label: 'Still open:', value: g.how.open, color: 'var(--cms-border-strong)' }]} />
                        </StatCard>
                        <StatCard title="Each month since the start" unit={past.length > 8 ? `Thousands of ${c}` : c} figure="goal" note={`The grey bar is what was planned.${g.pace.normal ? ` A normal month is ${money(c, g.pace.normal)}, the middle one of the last six.` : ''}`}>
                            <MonthBars small={past.length > 8} label="Collected each month" goalName="planned" items={past.map((m) => ({ month: m.month, value: m.collected, goal: m.planned, text: money(c, m.collected), goalText: money(c, m.planned), short: past.length > 8 ? (m.collected / 1000).toFixed(1) : Math.round(m.collected).toLocaleString('en-GB'), low: m.month < g.now && m.collected < m.planned * 0.9 }))} />
                        </StatCard>
                        {g.status === 'ACTIVE' && g.left > 0 && (
                            <StatCard title="What if?" figure="goal" note={`These dates are estimates, not promises. They change as payments come in.${g.end ? ` The goal is planned to end on ${dayText(g.end)}.` : ''}`}>
                                <Rows rows={[g.pace.normal > 0 && ['At the pace of a normal month', when(g.pace.finish), `${money(c, g.pace.normal)} a month`], g.pace.lowest && [`If every month is like ${monthLong(g.pace.lowest.month, false)}`, when(g.pace.lowest.finish), `${money(c, g.pace.lowest.amount)} a month`]]} />
                                <div className="stat-row" style={{ borderTop: '1px solid var(--cms-border)' }} data-no-review>
                                    <label className="flex-1 flex items-center gap-2 flex-wrap">If all {g.members} members pay <input type="number" min="0" step="50" inputMode="decimal" className="input !w-24 !py-1.5" value={each} placeholder={perMember} onChange={(e) => setEach(e.target.value)} aria-label={`${c} by each member a month`} /> {c} a month<span className="block w-full text-xs" style={{ color: 'var(--cms-text-muted)' }}>{money(c, month)} a month</span></label>
                                    <span className="stat-num font-extrabold text-right">{when(finish)}</span>
                                </div>
                            </StatCard>
                        )}
                    </div>
                </div>
            )}
        </StatFrame>
    );
};
export default GoalFiguresPage;
