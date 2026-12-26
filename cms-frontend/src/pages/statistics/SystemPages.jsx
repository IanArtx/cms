// ============================================================
// STATISTICS, SYSTEM USE AND SYSTEM HEALTH (v1.100.0): officers.
// Use: totals only, never who looked at what. Health: numbers only; the
// Admin notes the backups.
// ============================================================
import { useState } from 'react';
import { statisticsAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { getErrorMessage } from '../../utils/helpers';
import { Hero, MonthBars, NameBars, Rows, StatCard, StatFrame, Tile, dayText, monthLong, pctText, plural, useStat } from '../../components/statistics/kit';

const soft = { color: 'var(--cms-text-secondary)' };
const length = (x) => (x === null ? '–' : x < 60 ? `${x} s` : `${Math.round(x / 60)} min`);

export const UsePage = () => {
    const s = useStat(() => statisticsAPI.use(), []);
    const d = s.data;
    const hidden = d?.parts.filter((p) => p.people === null).map((p) => p.label) || [];
    const given = d?.tasks.map((t) => ({ ...t, up: t.started - t.finished })).sort((a, b) => b.up - a.up)[0];
    return (
        <StatFrame title="System use" who="Last 6 months. Officers, totals only" state={s}>
            {d && (
                <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                    <StatCard title="Members who signed in" figure="signed-in" note={`Of ${plural(d.members, 'person', 'people')} with access.${d.months.some((m) => m.people === null) ? ` Months with fewer than ${d.hide_below} are hidden.` : ''}`}><MonthBars label="Members who signed in" goalName="people" items={d.months.map((m) => ({ month: m.month, value: m.people || 0, goal: d.members, text: m.people === null ? 'hidden' : String(m.people), short: m.people === null ? '·' : m.people }))} /></StatCard>
                    <StatCard title="Which parts are used" unit={monthLong(d.now)} figure="parts" note={hidden.length ? `${hidden.join(', ')}: opened by fewer than ${d.hide_below} people, so the number is hidden.` : null}>{d.parts.some((p) => p.people > 0) ? <NameBars nameWidth={124} max={d.members} items={d.parts.filter((p) => p.people > 0).sort((a, b) => b.people - a.people).map((p) => ({ name: p.label, value: p.people, text: `${p.people} of ${d.members}`, tone: 'violet' }))} /> : <p className="m-0 text-sm" style={soft}>Counting starts with this version.</p>}</StatCard>
                    <StatCard title="Tasks finished once started" figure="tasks" note={given && given.up > 2 ? `${given.label}: started and not sent ${given.up} times. The form may be too long.` : null}>
                        <div className="overflow-x-auto" tabIndex={0}><table className="stat-table"><thead><tr><th className="text-left">Task</th><th className="text-right">Started</th><th className="text-right">Finished</th><th className="text-right">Time</th></tr></thead><tbody>{d.tasks.map((t) => <tr key={t.key}><th>{t.label}</th><td className="text-right">{t.started}</td><td className="text-right">{t.finished}</td><td className="text-right">{length(t.seconds)}</td></tr>)}</tbody></table></div>
                    </StatCard>
                    <StatCard title="Alerts that led to action" figure="alerts" note="Whether an email was opened is never measured.">{d.alerts.length ? <NameBars nameWidth={130} max={100} items={d.alerts.map((a) => ({ name: a.label, value: a.pct, text: pctText(a.pct), tone: 'violet' }))} /> : <p className="m-0 text-sm" style={soft}>Nothing to compare yet.</p>}</StatCard>
                    <StatCard title="Still waiting in To do lists"><Rows rows={d.waiting.map((w) => [w.label, w.n, w.n ? (w.days ? `the oldest for ${plural(w.days, 'day')}` : 'since today') : null, w.days > 7 ? 'low' : null])} /></StatCard>
                    <StatCard title="What is never recorded" note="People are counted with a code that changes every month. When the month is over the codes are deleted, and only the totals stay."><ul className="m-0 pl-5 list-disc text-sm space-y-1.5" style={soft}><li>who looked at which page, or for how long</li><li>when someone was last online</li><li>typing, mouse movements or screen recordings</li><li>location or opened emails</li></ul></StatCard>
                </div>
            )}
        </StatFrame>
    );
};

const Backup = ({ onDone }) => {
    const [f, setF] = useState(null); const [error, setError] = useState(null);
    const save = async (e) => { e.preventDefault(); setError(null); try { await statisticsAPI.noteBackup(f); setF(null); onDone(); } catch (x) { setError(getErrorMessage(x)); } };
    if (!f) return <button type="button" className="btn-secondary mt-2" onClick={() => setF({ kind: 'SEEN', happened_on: '', note: '' })}>Note a backup or a test</button>;
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    return (
        <form onSubmit={save} className="mt-3 rounded-2xl p-3 grid sm:grid-cols-2 gap-3" style={{ background: 'var(--cms-surface-2)' }}>
            {error && <div className="sm:col-span-2"><ErrorMessage message={error} /></div>}
            <div><label className="label" htmlFor="bk-kind">What</label><select id="bk-kind" className="input" value={f.kind} onChange={set('kind')}><option value="SEEN">I saw the newest backup on Render</option><option value="RESTORED">I restored one as a test</option></select></div>
            <div><label className="label" htmlFor="bk-day">{f.kind === 'SEEN' ? 'Day of that backup' : 'Day of the test'}</label><input id="bk-day" className="input" type="date" required value={f.happened_on} onChange={set('happened_on')} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="bk-note">What you saw</label><input id="bk-note" className="input" required minLength={5} maxLength={500} value={f.note} onChange={set('note')} /></div>
            <div className="sm:col-span-2 flex gap-2 justify-end"><button type="button" className="btn-secondary" onClick={() => setF(null)}>Cancel</button><button type="submit" className="btn-primary">Save</button></div>
        </form>
    );
};
export const HealthPage = () => {
    const s = useStat(() => statisticsAPI.health(), []);
    const d = s.data;
    const ago = (x) => { const n = Math.floor((Date.now() - new Date(`${x}T12:00:00Z`)) / 86400000); return n <= 0 ? 'today' : `${plural(n, 'day')} ago`; };
    const mb = (b) => Math.round(b / 1e6);
    const c = d?.checks; const up = d?.up;
    const down = up && (up.down_minutes ? (up.down_minutes >= 60 ? `${Math.floor(up.down_minutes / 60)} h ${up.down_minutes % 60} min down` : `${up.down_minutes} min down`) : 'never down');
    const mails = d ? d.emails.sent + d.emails.failed : 0;
    return (
        <StatFrame title="System health" who="Last 30 days. Officers" state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    <Hero label="Do the figures agree?" value={c.total ? `${c.ok} of ${c.total}` : 'Tonight'} side={c.ran_at && `checks passed, ${dayText(c.ran_at)}`} note={c.total ? (c.ok === c.total ? 'Every night the same figure is read from two places. All of them agree.' : 'A check that differs is listed under Figures to look at until it is solved.') : 'The checks run every night at 02:00.'} />
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-4">
                        <Tile figure="uptime" tone="teal" label="Working time" value={up?.pct === null || !up ? 'Counting' : pctText(up.pct)} sub={up ? `${down}${up.pct === null ? '' : `, since ${dayText(up.since, false)}`}` : 'starts now'} />
                        <Tile figure="uptime" tone="blue" label="Slowest usual answer" value={d.slow ? (d.slow.ms < 1000 ? `${d.slow.ms} ms` : `${d.slow.ms / 1000} s`) : '–'} sub={d.slow ? '95 of 100 are this fast or faster' : 'no numbers yet'} />
                        <Tile label="Errors" value={d.requests ? `${((d.errors / d.requests) * 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} in 1,000` : '–'} sub={`${d.requests.toLocaleString('en-GB')} requests`} tone={d.requests && d.errors / d.requests > 0.01 ? 'warn' : ''} />
                        <Tile label="Emails sent" value={mails ? `${d.emails.sent} of ${mails}` : '–'} sub={d.emails.failed ? `${d.emails.failed} refused by the mail server` : 'none was refused'} tone={d.emails.failed ? 'warn' : ''} />
                    </div>
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        <StatCard title="What is compared every night" figure="checks">{c.rows.map((x) => <div key={x.check_key} className="stat-row"><span className="flex-1">{x.label}</span><span className={`delta ${x.ok ? 'delta-up' : 'delta-down'}`}>{x.ok ? 'agrees' : 'differs'}</span></div>)}{!c.total && <p className="m-0 text-sm" style={soft}>They run tonight for the first time.</p>}</StatCard>
                        <div className="space-y-3 md:space-y-4">
                            <StatCard title="Backups" figure="backups" note="Render makes the backups. This system cannot see them, so the Admin notes them here."><Rows rows={[['Newest backup seen', d.backups.seen ? dayText(d.backups.seen.happened_on) : 'not noted', d.backups.seen ? `${d.backups.seen.note} (${d.backups.seen.by_name})` : null, d.backups.seen ? null : 'low'], ['Last test of restoring one', d.backups.restored ? dayText(d.backups.restored.happened_on) : 'not noted', d.backups.restored ? `${ago(d.backups.restored.happened_on)}; due every ${d.backups.every} days` : `due every ${d.backups.every} days`, d.backups.restored ? null : 'low']]} />{d.admin && <Backup onDone={s.reload} />}</StatCard>
                            <StatCard title="Security" figure="security"><Rows rows={[['Wrong passwords', d.security.failed, d.security.failed ? `most in one day: ${d.security.failed_day}` : null], ['Sign-ins turned away', d.security.blocked, 'after 10 tries in 15 minutes', d.security.blocked ? 'low' : null], ['Sign-ins from a new place', d.security.new_places], ['Roles given or taken', d.security.roles]]} /></StatCard>
                            <StatCard title="Storage" unit="MB" figure="storage" note={d.sizes.length ? `Database ${mb(d.sizes[d.sizes.length - 1].database_bytes)} MB, documents ${mb(d.sizes[d.sizes.length - 1].document_bytes)} MB.` : 'The first size is noted tonight.'}>{d.sizes.length > 0 && <MonthBars label="Storage" items={d.sizes.map((x) => ({ month: x.month, value: mb(x.database_bytes + x.document_bytes), text: `${mb(x.database_bytes + x.document_bytes)} MB`, short: mb(x.database_bytes + x.document_bytes) }))} />}</StatCard>
                        </div>
                    </div>
                    <p className="m-0 text-xs" style={soft}>{d.counted_from ? `Requests and emails are counted since ${dayText(d.counted_from)}` : 'Requests and emails are counted from now on'}. Numbers only, no names and no addresses.</p>
                </div>
            )}
        </StatFrame>
    );
};
