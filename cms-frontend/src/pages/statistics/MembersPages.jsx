// ============================================================
// MEMBERS AND PLEDGING (everyone) and MEMBER BY MEMBER (officers only)
// v1.99.0. Names appear only on the second page. No score, no ranking.
// ============================================================
import { Link } from 'react-router-dom';
import { statisticsAPI } from '../../api/endpoints';
import { useAuth } from '../../contexts/AuthContext';
import { Hero, Mark, MarkLegend, MonthBars, NameBars, OFFICERS, Rows, SplitBar, StatCard, StatFrame, Tile, dayText, money, monthLong, monthShort, pctText, plural, useRange, useStat } from '../../components/statistics/kit';

const barsOf = (d) => d.months.map((m) => ({ month: m.month, value: m.collected, goal: m.called, text: money(d.currency_code, m.collected), goalText: money(d.currency_code, m.called), short: d.months.length > 8 ? (m.collected / 1000).toFixed(1) : Math.round(m.collected).toLocaleString('en-GB'), low: m.called > 0 && m.collected < m.called * 0.9 && m.month < d.range.to.slice(0, 7) }));
const Arrived = ({ d }) => (
    <StatCard title="When payments arrived" figure="payments" note={[`${plural(d.paid.total, 'month')} paid by all members together.`, d.paid.unpaid && `${plural(d.paid.unpaid, 'pledge')} past the deadline and unpaid.`, d.paid.pardoned && `${d.paid.pardoned} pardoned.`].filter(Boolean).join(' ')}>
        <SplitBar parts={[{ label: 'On time', value: d.paid.on_time, tone: 'ok' }, { label: 'In the grace days', value: d.paid.grace, tone: 'sky' }, { label: 'Late', value: d.paid.late, tone: 'low' }]} />
    </StatCard>
);
const Answers = ({ d }) => d.answers.asked > 0 && (
    <StatCard title="Answers in round 2" unit={plural(d.answers.asked, 'question')} figure="answers" note={`${money(d.currency_code, d.answers.asked_amount)} was asked from reserves and ${money(d.currency_code, d.answers.confirmed_amount)} was confirmed.`}>
        <SplitBar parts={[{ label: 'Confirmed', value: d.answers.confirmed, tone: 'main' }, { label: 'Changed', value: d.answers.changed, tone: 'sky' }, { label: "Couldn't give it", value: d.answers.declined, tone: 'low' }, { label: 'No answer', value: d.answers.no_answer, tone: 'violet' }, ...(d.answers.waiting ? [{ label: 'Still waiting', value: d.answers.waiting, tone: 'teal' }] : [])]} />
    </StatCard>
);

export const MembersPage = () => {
    const { hasRole } = useAuth();
    const r = useRange();
    const s = useStat(() => statisticsAPI.members(r.params), [r.search]);
    const d = s.data;
    const days = d?.days.list || [];
    const some = (f) => days.filter(f).length;
    const G = d?.grace_days || 0;
    const low = d && d.months.filter((m) => m.month < d.range.to.slice(0, 7) && m.called > 0).sort((a, b) => a.collected / a.called - b.collected / b.called)[0];
    return (
        <StatFrame title="Members and pledging" who="Everyone" ranges state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    <Hero label="Collected of what was called" value={money(d.currency_code, d.collected)} side={`of ${money(d.currency_code, d.called)}${d.called ? `, ${pctText((d.collected / d.called) * 100)}` : ''}`} note={`${d.up_to_date.ok} of ${d.up_to_date.members} members have nothing overdue.`} />
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        <StatCard title="Collected each month" unit={d.currency_code} figure="collected" note={`The grey bar is what was called.${low && low.collected < low.called ? ` ${monthLong(low.month, false)} was lowest, with ${pctText((low.collected / low.called) * 100)}.` : ''}`}><MonthBars label="Collected each month" goalName="called" items={barsOf(d)} /></StatCard>
                        <Arrived d={d} />
                        <StatCard title="How early or late, in days" figure="days" note={d.days.middle === null ? 'No payments yet.' : d.days.middle === 0 ? 'The middle payment came on the due date.' : `The middle payment came ${plural(Math.abs(d.days.middle), 'day')} ${d.days.middle < 0 ? 'before' : 'after'} the due date.`}>
                            <NameBars nameWidth={128} items={[{ name: 'More than 3 days early', value: some((x) => x < -3), tone: 'ok' }, { name: '0 to 3 days early', value: some((x) => x >= -3 && x <= 0), tone: 'ok' }, ...(G > 0 ? [{ name: `1 to ${G} days late`, value: some((x) => x > 0 && x <= G), tone: 'sky' }] : []), { name: `More than ${G} days late`, value: some((x) => x > G), tone: 'low' }].map((x) => ({ ...x, text: x.value }))} />
                        </StatCard>
                        <StatCard title="Money overdue, by age" unit="As it stands today" figure="overdue"><Rows rows={d.overdue.map((b) => [b.label, money(d.currency_code, b.amount), b.count ? plural(b.count, 'pledge') : null, b.amount ? 'bad' : null])} /></StatCard>
                        <Answers d={d} />
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-4">
                        <Tile figure="fines" tone={d.fines.count ? 'warn' : ''} label="Fines charged" value={money(d.currency_code, d.fines.charged)} sub={plural(d.fines.count, 'fine')} />
                        <Tile figure="fines" tone={d.fines.pardoned_count ? 'teal' : ''} label="Pardoned" value={money(d.currency_code, d.fines.pardoned)} sub={d.fines.pardoned_count ? `${plural(d.fines.pardoned_count, 'fine')}, with reasons` : 'none'} />
                        <Tile label={'"I have paid" confirmed in'} value={d.claims.middle_days === null ? '–' : plural(d.claims.middle_days, 'day')} sub={d.claims.count ? `middle of ${plural(d.claims.count, 'claim')}` : 'no claims yet'} />
                        <Tile label="Members who stayed" value={`${d.stayed.still} of ${d.stayed.at_start}`} sub={`held shares before ${dayText(d.range.start)}`} />
                    </div>
                    {hasRole(OFFICERS) && <Link to={`/statistics/member-by-member${r.search}`} className="btn-secondary w-full md:hidden">Member by member (officers)</Link>}
                </div>
            )}
        </StatFrame>
    );
};

export const MemberByMemberPage = () => {
    const r = useRange();
    const s = useStat(() => statisticsAPI.memberByMember(r.params), [r.search]);
    const d = s.data;
    const c = d?.currency_code;
    const used = new Set((d?.members || []).flatMap((m) => m.months.map((x) => x.state)));
    const sum = (f) => d.members.reduce((x, m) => x + f(m), 0);
    return (
        <StatFrame title="Member by member" who="Officers only" ranges state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    <StatCard title="Who paid when" figure="member-by-member">
                        <div className="overflow-x-auto -mx-1 px-1" tabIndex={0}>
                            <table className="w-full border-separate" style={{ borderSpacing: 5 }}>
                                <thead><tr><th className="text-left text-xs font-semibold sticky left-0" style={{ color: 'var(--cms-text-muted)', background: 'var(--cms-surface)' }}>Member</th>{d.months.map((m) => <th key={m.month} className="text-xs font-semibold" style={{ color: 'var(--cms-text-muted)' }}>{monthShort(m.month)}</th>)}</tr></thead>
                                <tbody>{d.members.map((m) => <tr key={m.user_id}><th className="text-left text-[13px] font-bold pr-1 sticky left-0" style={{ color: 'var(--cms-text-primary)', background: 'var(--cms-surface)' }}>{m.name}</th>{m.months.map((x) => <td key={x.month} className="p-0"><Mark state={x.state} name={m.name} month={x.month} /></td>)}</tr>)}</tbody>
                            </table>
                        </div>
                        <MarkLegend used={used} />
                    </StatCard>
                    <StatCard title="The figures behind it" note="Members are listed A to Z. There is no score and no ranking. Reserves shows how many round-2 questions were answered with an amount.">
                        <div className="overflow-x-auto" tabIndex={0}>
                            <table className="stat-table">
                                <thead><tr><th className="text-left">Member</th><th className="text-right">On time</th><th className="text-right">Paid</th><th className="text-right">Reserves</th><th className="text-right">Fines</th><th className="text-right">Pardoned</th></tr></thead>
                                <tbody>{d.members.map((m) => <tr key={m.user_id}><th>{m.name}</th><td className="text-right">{m.counted ? `${m.on_time} of ${m.counted}` : '–'}</td><td className="text-right">{money(c, m.paid)}</td><td className="text-right">{m.reserves.asked ? `${m.reserves.given} of ${m.reserves.asked}` : '–'}</td><td className="text-right">{money(c, m.fines)}</td><td className="text-right">{money(c, m.pardoned)}</td></tr>)}</tbody>
                                <tfoot><tr><th className="text-left">All</th><td className="text-right">{sum((m) => m.on_time)} of {sum((m) => m.counted)}</td><td className="text-right">{money(c, d.collected)}</td><td className="text-right">{sum((m) => m.reserves.given)} of {sum((m) => m.reserves.asked)}</td><td className="text-right">{money(c, d.fines.charged)}</td><td className="text-right">{money(c, d.fines.pardoned)}</td></tr></tfoot>
                            </table>
                        </div>
                    </StatCard>
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        <StatCard title="Paid by each member" note={d.equal_share ? `The upright line is the equal share, ${money(c, d.equal_share)}.` : null}><NameBars nameWidth={104} items={d.members.map((m) => ({ name: m.name, value: m.paid, mark: m.is_shareholder ? d.equal_share : 0, text: money(c, m.paid) }))} /></StatCard>
                        <div className="space-y-3 md:space-y-4"><Arrived d={d} /><Answers d={d} /></div>
                    </div>
                    <p className="text-[13px] leading-relaxed" style={{ color: 'var(--cms-text-muted)' }}>Only the Directors, the Treasury, the Secretary and the Admin can open this page. Every other member sees the company figures and their own.</p>
                </div>
            )}
        </StatFrame>
    );
};
