// ============================================================
// STATISTICS, LEGAL DEADLINES (v1.100.0): everyone reads; the Admin, the
// Secretary, the Treasury and the Directors keep the ones entered here.
// ============================================================
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PlusIcon } from '@heroicons/react/24/outline';
import { statisticsAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { useConfirm } from '../../contexts/ConfirmContext';
import { getErrorMessage } from '../../utils/helpers';
import { Hero, Rows, StatCard, StatFrame, dayText, monthShort, plural, useRange, useStat } from '../../components/statistics/kit';

const soft = { color: 'var(--cms-text-secondary)' };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const dayMonth = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const EMPTY = { title: '', authority: '', due_date: '', repeats_months: '', note: '' };

const Form = ({ start, id = null, onDone, onCancel }) => {
    const [f, setF] = useState({ ...EMPTY, ...start, due_date: start?.due_date || '', repeats_months: start?.repeats_months || '', note: start?.note || '' });
    const [error, setError] = useState(null); const [busy, setBusy] = useState(false);
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    const save = async (e) => { e.preventDefault(); setBusy(true); setError(null); try { const x = id ? await statisticsAPI.changeDeadline(id, f) : await statisticsAPI.addDeadline(f); onDone(x.data.message); } catch (x) { setError(getErrorMessage(x)); setBusy(false); } };
    return (
        <form onSubmit={save} className="rounded-2xl p-3 grid sm:grid-cols-2 gap-3 my-2" style={{ background: 'var(--cms-surface-2)' }}>
            {error && <div className="sm:col-span-2"><ErrorMessage message={error} /></div>}
            <div className="sm:col-span-2"><label className="label" htmlFor="dl-title">What must be filed or renewed</label><input id="dl-title" className="input" required minLength={3} maxLength={160} value={f.title} onChange={set('title')} /></div>
            <div><label className="label" htmlFor="dl-who">Who asks for it</label><input id="dl-who" className="input" required minLength={2} maxLength={80} placeholder="URSB" value={f.authority} onChange={set('authority')} /></div>
            <div><label className="label" htmlFor="dl-day">Due on</label><input id="dl-day" className="input" type="date" required value={f.due_date} onChange={set('due_date')} /></div>
            <div><label className="label" htmlFor="dl-rep">Repeats</label><select id="dl-rep" className="input" value={f.repeats_months} onChange={set('repeats_months')}><option value="">Once</option><option value="1">Every month</option><option value="3">Every 3 months</option><option value="6">Every 6 months</option><option value="12">Every year</option><option value="24">Every 2 years</option></select></div>
            <div><label className="label" htmlFor="dl-note">Note</label><input id="dl-note" className="input" maxLength={500} value={f.note} onChange={set('note')} /></div>
            <div className="sm:col-span-2 flex gap-2 justify-end"><button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button><button type="submit" className="btn-primary" disabled={busy}>{id ? 'Save the change' : 'Add the deadline'}</button></div>
        </form>
    );
};
const Item = ({ i, canChange, onDone }) => {
    const [mode, setMode] = useState(null); // 'done' | 'edit'
    const [f, setF] = useState({ done_on: today(), done_reference: '' });
    const [error, setError] = useState(null);
    const confirm = useConfirm();
    const late = i.days < 0;
    const done = async (e) => { e.preventDefault(); setError(null); try { const x = await statisticsAPI.deadlineDone(i.own, f); onDone(x.data.message); } catch (x) { setError(getErrorMessage(x)); } };
    const remove = async () => { const why = await confirm({ title: 'Take this off the list?', message: `${i.title}, due ${dayText(i.date)}. It stays in the activity log.`, requireInput: true, inputLabel: 'Why? (at least 5 characters)', confirmLabel: 'Take it off' }); if (!why) return; try { const x = await statisticsAPI.removeDeadline(i.own, why); onDone(x.data.message); } catch (x) { setError(getErrorMessage(x)); } };
    const [d, m] = [Number(i.date.slice(8, 10)), monthShort(i.date.slice(0, 7))];
    return (
        <div className="py-3" style={{ borderTop: '1px solid var(--cms-border)' }}>
            <div className="flex gap-3 items-start">
                <span className="w-12 flex-shrink-0 rounded-xl text-center py-1.5 leading-tight" style={{ background: 'var(--cms-surface-3)', color: 'var(--cms-text-primary)' }}><b className="block text-lg leading-none">{d}</b><span className="text-xs">{m}</span></span>
                <div className="flex-1 min-w-0 text-sm" style={{ color: 'var(--cms-text-primary)' }}>
                    <b className="block leading-snug">{i.title}</b>
                    <span className="block text-[13px]" style={soft}>{i.authority}.{i.detail ? ` ${i.detail}` : ''}{i.repeats_months ? ` Repeats every ${i.repeats_months === 12 ? 'year' : i.repeats_months === 1 ? 'month' : `${i.repeats_months} months`}.` : ''}</span>
                    <span className="flex flex-wrap items-center gap-2 mt-1.5"><span className={`delta ${late ? 'delta-down' : i.days <= 14 ? 'delta-warn' : 'delta-blue'}`}>{late ? `${plural(-i.days, 'day')} past` : i.days === 0 ? 'Today' : `In ${plural(i.days, 'day')}`}</span>
                        {i.link && <Link to={i.link} className="text-[13px] underline" style={soft}>Open</Link>}
                        {i.own && canChange && !mode && <><button type="button" className="btn-secondary !min-h-[36px] !py-1 text-[13px]" onClick={() => setMode('done')}>It is done</button><button type="button" className="text-[13px] underline min-h-[36px]" style={soft} onClick={() => setMode('edit')}>Change</button><button type="button" className="text-[13px] underline min-h-[36px]" style={soft} onClick={remove}>Take off</button></>}
                    </span>
                </div>
            </div>
            {error && <ErrorMessage message={error} />}
            {mode === 'done' && <form onSubmit={done} className="rounded-2xl p-3 grid sm:grid-cols-2 gap-3 mt-2" style={{ background: 'var(--cms-surface-2)' }}><div><label className="label" htmlFor={`dn-${i.own}`}>Done on</label><input id={`dn-${i.own}`} className="input" type="date" required max={today()} value={f.done_on} onChange={(e) => setF({ ...f, done_on: e.target.value })} /></div><div><label className="label" htmlFor={`dr-${i.own}`}>Their reference (if any)</label><input id={`dr-${i.own}`} className="input" maxLength={120} value={f.done_reference} onChange={(e) => setF({ ...f, done_reference: e.target.value })} /></div><div className="sm:col-span-2 flex gap-2 justify-end"><button type="button" className="btn-secondary" onClick={() => setMode(null)}>Cancel</button><button type="submit" className="btn-primary">Mark as done</button></div></form>}
            {mode === 'edit' && <Form id={i.own} start={{ title: i.title, authority: i.authority, due_date: i.date, repeats_months: i.repeats_months, note: i.detail }} onCancel={() => setMode(null)} onDone={(x) => { setMode(null); onDone(x); }} />}
        </div>
    );
};
const MARK = { ON_TIME: ['✓', 'on time', 'var(--cms-ok-soft)', 'var(--cms-on-ok)'], LATE: ['L', 'late', 'var(--cms-warn-soft)', 'var(--cms-on-warn)'], MISSING: ['!', 'not marked as done', 'var(--cms-danger-soft)', 'var(--cms-negative)'], NONE: ['–', 'nothing was due', 'var(--cms-surface-3)', 'var(--cms-text-muted)'] };

const DeadlinesPage = () => {
    const r = useRange();
    const s = useStat(() => statisticsAPI.deadlines(r.params), [r.search]);
    const [adding, setAdding] = useState(null); const [msg, setMsg] = useState(null);
    const d = s.data;
    const after = (m) => { setMsg(m); setAdding(null); s.reload(); };
    const late = d?.filed.late.slice(0, 3).map((x) => `${x.title} was ${plural(x.late_days, 'day')} late`);
    return (
        <StatFrame title="Legal deadlines" who="Uganda. Everyone" ranges state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    {msg && <p role="status" className="m-0 text-sm rounded-2xl p-3" style={{ background: 'var(--cms-ok-soft)', color: 'var(--cms-on-ok)' }}>{msg}</p>}
                    <Hero label="Next deadline" value={d.next ? dayMonth(d.next.date) : 'None'} side={d.next && (d.next.days === 0 ? 'today' : `in ${plural(d.next.days, 'day')}`)} note={d.next && (d.next.same_day > 1 ? `${d.next.title} (${d.next.authority}) and ${d.next.same_day - 1} more on the same day.` : `${d.next.title} (${d.next.authority}).`)} />
                    {d.overdue.length > 0 && <StatCard title={`${plural(d.overdue.length, 'deadline')} passed and not marked as done`} unit="If it was done, record it where it belongs">{d.overdue.map((i) => <Item key={i.key} i={i} canChange={d.can_change} onDone={after} />)}</StatCard>}
                    <StatCard title="Coming up" unit="The next 12 months, and what was entered here">
                        {d.open.map((i) => <Item key={i.key} i={i} canChange={d.can_change} onDone={after} />)}
                        {!d.open.length && <p className="m-0 text-sm" style={soft}>Nothing is due.</p>}
                        {d.can_change && !adding && <button type="button" className="btn-secondary mt-2 inline-flex items-center gap-1.5" onClick={() => setAdding({})}><PlusIcon className="w-4 h-4" />Add a deadline</button>}
                        {adding && <Form start={adding} onCancel={() => setAdding(null)} onDone={after} />}
                    </StatCard>
                    {d.suggestions.length > 0 && !adding && <StatCard title="Not on the list yet" note="Add them with the right day, so the system can remind you 30 and 7 days before.">{d.suggestions.map((x) => <div key={x.title} className="stat-row"><span className="flex-1 min-w-0">{x.title}<span className="block text-xs" style={soft}>{x.authority}. {x.note}</span></span><button type="button" className="btn-secondary !min-h-[40px]" onClick={() => setAdding(x)}>Add</button></div>)}</StatCard>}
                    <StatCard title="Filed on time" figure="filed" note={d.filed.total ? `${d.filed.on_time} of ${d.filed.total} were on time.${late.length ? ` ${late.join('. ')}.` : ''}${d.filed.missing ? ` ${d.filed.missing} not marked as done.` : ''}` : 'Nothing fell due in this time.'}>
                        <div className="flex flex-wrap gap-1.5">{d.filed.months.map((m) => { const [t, w, bg, fg] = MARK[m.state]; return <span key={m.month} className="flex-1 min-w-[44px] max-w-[70px] text-center text-xs" style={soft}><span className="block rounded-xl py-2 font-extrabold text-sm" style={{ background: bg, color: fg }} aria-label={w} title={w}>{t}</span>{monthShort(m.month)}</span>; })}</div>
                    </StatCard>
                    {d.done.length > 0 && <StatCard title="Done lately"><Rows rows={d.done.map((x) => [`${x.title}, due ${dayText(x.date)}`, dayText(x.done_on, false), [x.authority, x.done_reference].filter(Boolean).join(', ')])} /></StatCard>}
                    <StatCard title="How long to keep records" unit="Suggested. The system deletes none of them by itself"><Rows rows={[['Tax records', '7 years', 'the law asks for at least 5'], ['Books of account', '10 years', 'period to be confirmed'], ['Registers, minutes, resolutions', 'for good']]} /></StatCard>
                    <p className="m-0 text-xs" style={soft}>A Ugandan lawyer and an accountant should confirm these days and periods. Whether an annual general meeting is required every year depends on your articles.</p>
                </div>
            )}
        </StatFrame>
    );
};
export default DeadlinesPage;
