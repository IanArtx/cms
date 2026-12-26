// MY FIGURES (v1.99.0): only one's own
import { statisticsAPI } from '../../api/endpoints';
import { Hero, Mark, MarkLegend, MonthBars, NameBars, StatCard, StatFrame, Tile, money, monthShort, pctText, plural, ugx, useRange, useStat } from '../../components/statistics/kit';

const MyFiguresPage = () => {
    const r = useRange();
    const s = useStat(() => statisticsAPI.mine(r.params), [r.search]);
    const d = s.data; const m = d?.row; const c = d?.currency_code;
    const share = d?.equal_months || [];
    const steady = share.filter((x) => x.share > 0).map((x) => x.share);
    const line = steady.length && steady.every((x) => Math.abs(x - steady[0]) < 0.01) ? steady[0] : null;
    return (
        <StatFrame title="My figures" who="Only me" ranges state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    <Hero label="My shares are worth" value={d.worth ? (d.worth.eur !== null ? money('EUR', d.worth.eur) : ugx(d.worth)) : 'No shares yet'} side={d.worth && d.worth.eur !== null ? ugx(d.worth, { short: true }) : null} note={d.shares ? `${plural(d.shares, 'share')}, ${pctText(d.share_pct)} of the company. I have paid in ${money(c, d.paid_in)} in all.` : `I have paid in ${money(c, d.paid_in)}.`} />
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        {m && (
                            <StatCard title="My payments" figure="payments" note={`${m.counted ? `${m.on_time} of ${m.counted} on time.` : 'No pledge was due.'}${d.company.total ? ` All members: ${d.company.on_time} of ${d.company.total}.` : ''}`}>
                                <div className="flex gap-1.5 overflow-x-auto">{m.months.map((x) => <div key={x.month} className="flex-1 min-w-[38px] text-center"><Mark state={x.state} month={x.month} /><span className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>{monthShort(x.month)}</span></div>)}</div>
                                <MarkLegend used={new Set(m.months.map((x) => x.state))} />
                            </StatCard>
                        )}
                        {m && <StatCard title="What I paid each month" unit={c} note={line ? `The dashed line is my equal share, ${money(c, line)}.` : null}><MonthBars label="What I paid each month" line={line} items={m.months.map((x) => ({ month: x.month, value: x.paid, text: money(c, x.paid), short: Math.round(x.paid).toLocaleString('en-GB') }))} /></StatCard>}
                        {d.per_one && <StatCard title={`For every ${money(c, 1)} I paid in`} figure="mine" note={`Together ${money(c, d.per_one.value + d.per_one.received)}.`}><NameBars nameWidth={128} max={Math.max(1, d.per_one.value, d.per_one.received)} items={[{ name: 'Worth today', value: d.per_one.value, text: money(c, d.per_one.value) }, { name: 'Dividends received', value: d.per_one.received, text: money(c, d.per_one.received), tone: 'teal' }]} /></StatCard>}
                    </div>
                    {m && (
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-4">
                            <Tile tone="teal" label="Reserves I kept" value={m.reserves.asked ? `${m.reserves.given} of ${m.reserves.asked}` : 'Not asked'} sub={m.reserves.asked ? `${money(c, m.reserves.amount)} confirmed` : null} />
                            <Tile to="/fines" tone={m.fines ? 'warn' : ''} label="My fines" value={money(c, m.fines)} sub={m.fines_count ? `${plural(m.fines_count, 'fine')}${m.pardoned ? `, ${money(c, m.pardoned)} pardoned` : ''}` : 'none'} />
                            <Tile label="Usually I pay" value={m.middle_days === null ? '–' : m.middle_days === 0 ? 'on the day' : `${plural(Math.abs(m.middle_days), 'day')} ${m.middle_days < 0 ? 'early' : 'late'}`} sub="the middle of my payments" />
                            <Tile to="/meetings" tone="blue" label="Meetings attended" value={d.meetings.asked ? `${d.meetings.attended} of ${d.meetings.asked}` : 'None held'} sub={d.meetings.asked ? (d.meetings.proxy ? `${d.meetings.proxy} by proxy` : 'none by proxy') : null} />
                        </div>
                    )}
                    <p className="text-[13px] leading-relaxed" style={{ color: 'var(--cms-text-muted)' }}>Other members never see this page. Officers can see the payment figures, as before.</p>
                </div>
            )}
        </StatFrame>
    );
};
export default MyFiguresPage;
