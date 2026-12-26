// STATISTICS, OFFICE AND GOVERNANCE (v1.100.0): officers
import { Link } from 'react-router-dom';
import { statisticsAPI } from '../../api/endpoints';
import { NameBars, Rows, StatCard, StatFrame, dayText, plural, useRange, useStat } from '../../components/statistics/kit';

const of = (a, b) => `${a} of ${b}`;
const Empty = ({ children }) => <p className="m-0 text-sm" style={{ color: 'var(--cms-text-secondary)' }}>{children}</p>;
const OfficePage = () => {
    const r = useRange();
    const s = useStat(() => statisticsAPI.office(r.params), [r.search]);
    const d = s.data;
    const q = d?.requests; const g = d?.registers; const p = d?.documents; const c = d?.controls; const v = d?.resolutions;
    const words = q && [q.declined && `${q.declined} declined`, q.waiting && `${q.waiting} waiting for a decision`, q.to_pay && `${q.to_pay} for the money`, q.to_confirm && `${q.to_confirm} for a receipt`].filter(Boolean).join(', ');
    const steps = q && [['To approve', q.days.approve], ['To release', q.days.release], ['To confirm', q.days.confirm]].filter(([, x]) => x !== null);
    const proxies = (d?.meetings || []).reduce((n, m) => n + m.proxy, 0);
    const missing = g && [g.members - g.members_ok && plural(g.members - g.members_ok, 'member'), g.officers - g.officers_ok && plural(g.officers - g.officers_ok, 'director or secretary', 'directors or secretary'), g.owners - g.owners_ok && plural(g.owners - g.owners_ok, 'large owner')].filter(Boolean);
    return (
        <StatFrame title="Office and governance" who="Directors, Treasury, Secretary, Admin" ranges state={s}>
            {d && (
                <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                    <StatCard title="Money requests, step by step" figure="requests" note={q.asked ? (words ? `${words[0].toUpperCase()}${words.slice(1)}.` : 'All of them are finished.') : null}>{q.asked ? <NameBars nameWidth={124} max={q.asked} items={[['Asked', q.asked], ['Approved', q.approved], ['Money released', q.released], ['Receipt confirmed', q.confirmed]].map(([name, value]) => ({ name, value, text: value }))} /> : <Empty>No money request in this time.</Empty>}</StatCard>
                    <StatCard title="How long each step takes" figure="request-days" note={steps.length ? `Middle number of working days. A request is flagged after ${plural(q.limit, 'day')} without a decision.` : null}>{steps.length ? <NameBars nameWidth={90} max={Math.max(q.limit, ...steps.map(([, x]) => x))} items={steps.map(([name, value]) => ({ name, value, text: plural(value, 'day') }))} /> : <Empty>No step was finished in this time.</Empty>}</StatCard>
                    <StatCard className="md:col-span-2" title="Meetings" figure="meetings-held" note={d.meetings.length ? `${proxies ? `Present includes ${proxies} by proxy. ` : ''}Notice shows the days given; red is fewer than required.` : null}>
                        {d.meetings.length ? <div className="overflow-x-auto" tabIndex={0}><table className="stat-table"><thead><tr><th className="text-left">Meeting</th><th className="text-right">Notice</th><th className="text-right">Quorum</th><th className="text-right">Present</th></tr></thead><tbody>{d.meetings.map((m) => <tr key={m.id}><th><Link className="underline" to={`/meetings/${m.id}`}>{m.meeting_type === 'BOARD' ? 'Board' : m.meeting_type}, {dayText(m.date, r.range === 'all')}</Link></th><td className="text-right" style={m.notice_ok === false ? { color: 'var(--c-bad)', fontWeight: 800 } : undefined}>{m.notice_days_given === null ? '–' : plural(m.notice_days_given, 'day')}</td><td className="text-right">{m.quorum === null ? '–' : m.quorum ? '✓' : 'no'}</td><td className="text-right">{of(m.present, m.asked)}</td></tr>)}</tbody></table></div> : <Empty>No meeting was closed in this time.</Empty>}
                    </StatCard>
                    <StatCard title="What we decided" figure="decisions"><Rows rows={[['Resolutions passed', v.decided ? of(v.carried, v.decided) : 'none'], ['Filed with URSB', v.to_file ? of(v.filed, v.to_file) : 'none needed', v.overdue ? `${v.overdue} past the day` : null, v.overdue ? 'low' : null]]} /></StatCard>
                    <StatCard title="Registers complete" unit="As they stand today" figure="registers" note={missing.length || g.allotments_ok < g.allotments ? `${missing.length ? `Details or a TIN are missing for ${missing.join(' and ')}. ` : ''}${g.allotments_ok < g.allotments ? `${plural(g.allotments - g.allotments_ok, 'allotment')} still to file${g.allotments_overdue ? `, ${g.allotments_overdue} past the day` : ''}.` : ''}` : 'Everything is complete.'}>
                        <NameBars nameWidth={140} max={100} items={[['Members', g.members_ok, g.members], ['Directors, secretary', g.officers_ok, g.officers], ['Owners of 10% or more', g.owners_ok, g.owners], ['Allotments filed', g.allotments_ok, g.allotments]].map(([name, a, b]) => ({ name, value: b ? (a / b) * 100 : 100, text: b ? of(a, b) : '–', tone: a < b ? 'sky' : 'main' }))} />
                    </StatCard>
                    <StatCard title="Documents and signatures" figure="papers"><Rows rows={[['Filed in this time', p.filed], ['Signed within', p.signed_days === null ? '–' : plural(p.signed_days, 'day'), p.signed ? `middle of ${plural(p.signed, 'signature')}` : null], ['Waiting for a signature', p.waiting, p.oldest_days !== null ? `the oldest for ${plural(p.oldest_days, 'day')}` : null, p.oldest_days > 7 ? 'low' : null], ['Final documentations signed', p.finals ? of(p.finals_signed, p.finals) : 'none yet', 'by a Director'], ['E-signature consents valid', of(p.consents, p.people), null, p.consents < p.people ? 'low' : null]]} /></StatCard>
                    <StatCard title="Controls" figure="controls"><Rows rows={[['Approved by their own requester', c.own, c.blocked ? `${plural(c.blocked, 'attempt was', 'attempts were')} blocked` : 'no attempt', c.own ? 'bad' : null], ['Closed months opened again', c.reopened, 'by an Admin, with a reason'], ['Entries reversed', of(c.reversed, c.entries)], ['Expenses without a receipt', c.bare, 'older than 14 days', c.bare ? 'low' : null], ['Days to close a month', c.close_days ?? '–', c.closed ? `middle of ${plural(c.closed, 'month')}` : 'no month was closed']]} /></StatCard>
                </div>
            )}
        </StatFrame>
    );
};
export default OfficePage;
