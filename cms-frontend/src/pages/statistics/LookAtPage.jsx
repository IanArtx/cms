// ============================================================
// FIGURES TO LOOK AT (v1.99.0)
// Mark as checked: Directors and the Treasury (never on something they
// recorded themselves). A large holding: a Director or the Treasurer
// confirms that it is right, and it becomes information only. Limits:
// the Admin or the Treasurer, with a reason.
// ============================================================
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExclamationCircleIcon, InformationCircleIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { statisticsAPI } from '../../api/endpoints';
import { useAuth } from '../../contexts/AuthContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import ErrorMessage from '../../components/common/ErrorMessage';
import { getErrorMessage } from '../../utils/helpers';
import { Rows, StatCard, StatFrame, dayText, useStat } from '../../components/statistics/kit';

const LEVEL = { CRITICAL: ['Critical', 'red', 'delta-down'], WARNING: ['Warning', 'warn', 'delta-warn'], INFO: ['Information', 'blue', 'delta-blue'] };
const num = (n) => Number(n).toLocaleString('en-GB', { maximumFractionDigits: 2 });

const LimitRow = ({ r, canChange, onSaved }) => {
    const [open, setOpen] = useState(false);
    const [f, setF] = useState({});
    const [error, setError] = useState(null);
    const start = () => { setF({ limit_value: r.limit_value ?? '', min_amount: r.min_amount ?? '', is_on: r.is_on, reason: '' }); setError(null); setOpen(true); };
    const save = async (e) => {
        e.preventDefault(); setError(null);
        try { const x = await statisticsAPI.changeLimit(r.rule_key, { ...(r.unit ? { limit_value: Number(f.limit_value) } : {}), ...(r.has_min ? { min_amount: Number(f.min_amount) } : {}), is_on: f.is_on, reason: f.reason }); setOpen(false); onSaved(x.data.message); } catch (err) { setError(getErrorMessage(err)); }
    };
    const id = `limit-${r.rule_key}`;
    return (
        <div className="stat-row !items-start flex-wrap">
            <span className="flex-1 min-w-[200px]"><b>{r.title}</b><span className="block text-[13px]" style={{ color: 'var(--cms-text-secondary)' }}>{r.is_on ? r.words : 'Switched off.'}</span>{r.updated_at && <span className="block text-xs mt-0.5" style={{ color: 'var(--cms-text-muted)' }}>Changed on {dayText(r.updated_at)} by {r.updated_by_name}: {r.update_reason}</span>}</span>
            {canChange && r.unit && !open && <button type="button" className="btn-secondary !min-h-[40px] text-[13px] flex items-center gap-1.5" onClick={start}><PencilSquareIcon className="w-4 h-4" />Change</button>}
            {open && (
                <form onSubmit={save} className="w-full rounded-2xl p-3 grid sm:grid-cols-2 gap-3" style={{ background: 'var(--cms-surface-2)' }}>
                    {error && <div className="sm:col-span-2"><ErrorMessage message={error} /></div>}
                    <div><label className="label" htmlFor={`${id}-v`}>Limit ({r.unit})</label><input id={`${id}-v`} className="input" type="number" step="any" min="0" required value={f.limit_value} onChange={(e) => setF({ ...f, limit_value: e.target.value })} /></div>
                    {r.has_min && <div><label className="label" htmlFor={`${id}-m`}>And at least (UGX)</label><input id={`${id}-m`} className="input" type="number" step="any" min="0" required value={f.min_amount} onChange={(e) => setF({ ...f, min_amount: e.target.value })} /></div>}
                    <div className="sm:col-span-2"><label className="label" htmlFor={`${id}-r`}>Reason</label><input id={`${id}-r`} className="input" required minLength={5} maxLength={1000} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
                    <label className="sm:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.is_on} onChange={(e) => setF({ ...f, is_on: e.target.checked })} />This check is on</label>
                    <div className="sm:col-span-2 flex gap-2 justify-end"><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="btn-primary">Save the limit</button></div>
                </form>
            )}
        </div>
    );
};

const LookAtPage = () => {
    const { hasRole } = useAuth();
    const confirm = useConfirm();
    const s = useStat(() => statisticsAPI.flags(), []);
    const [tab, setTab] = useState('open');
    const [busy, setBusy] = useState(null);
    const [msg, setMsg] = useState(null);
    const [error, setError] = useState(null);
    const d = s.data;
    const run = async (key, fn) => { setBusy(key); setError(null); setMsg(null); try { const r = await fn(); setMsg(r.data.message); s.reload(); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(null); } };
    const check = async (f) => { const note = await confirm({ title: 'Mark as checked', message: `${f.title}. ${f.body}`, requireInput: true, inputLabel: 'What did you find? (at least 5 characters)', confirmLabel: 'Mark as checked' }); if (note) run(f.id, () => statisticsAPI.check(f.id, note)); };
    const right = async (f) => { const why = await confirm({ title: 'This holding is right', message: `${f.title}. ${f.body} It becomes information only. It warns again if it grows by more than 10 points.`, requireInput: true, inputLabel: 'Reason (at least 5 characters)', confirmLabel: 'Confirm it is right' }); if (why) run(f.id, () => statisticsAPI.confirmHolding(f.id, why)); };
    const list = d ? (tab === 'open' ? d.open : d.done) : [];
    return (
        <StatFrame title="Figures to look at" who={d?.last_run ? `Last checked on ${dayText(d.last_run)} at ${new Date(d.last_run).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Checked every night at 02:00'} state={s}
            right={hasRole(['Admin', 'Director', 'Treasurer', 'Assistant Treasurer']) && <button type="button" className="btn-secondary !min-h-[44px]" disabled={busy === 'run'} onClick={() => run('run', () => statisticsAPI.run())}>{busy === 'run' ? 'Checking…' : 'Check now'}</button>}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
                    {msg && <p className="m-0 text-sm text-green-700 bg-green-50 rounded-xl px-3 py-2" role="status">{msg}</p>}
                    <div className="seg max-w-md" role="group">{[['open', `To check (${d.open.length})`], ['done', `Checked (${d.done.length})`]].map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
                    {!list.length && <div className="card text-sm" style={{ color: 'var(--cms-text-secondary)' }}>{tab === 'open' ? 'Nothing unusual was found.' : 'Nothing was checked in the last 180 days.'}</div>}
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        {list.map((f) => {
                            const [word, chip, badge] = LEVEL[f.level];
                            return (
                                <section key={f.id} className="card flex gap-3">
                                    <span className={`ichip ichip-${chip}`}>{f.level === 'INFO' ? <InformationCircleIcon className="w-5 h-5" /> : <ExclamationCircleIcon className="w-5 h-5" />}</span>
                                    <div className="flex-1 min-w-0">
                                        <span className={`delta ${badge}`}>{word}</span>
                                        <h2 className="mt-1.5 mb-0 text-[15px] font-extrabold leading-snug" style={{ color: 'var(--cms-text-primary)' }}>{f.title}</h2>
                                        <p className="mt-1 mb-0 text-[13.5px] leading-relaxed" style={{ color: 'var(--cms-text-secondary)' }}>{f.body}</p>
                                        <p className="mt-1 mb-0 text-xs" style={{ color: 'var(--cms-text-muted)' }}>Since {dayText(f.first_seen)}. {f.audience === 'OFFICERS' ? 'Only officers see this.' : 'Everyone sees this.'}{f.closed_at ? ` Back to normal on ${dayText(f.closed_at)}.` : ''}</p>
                                        {f.confirmed_at && <p className="mt-1.5 mb-0 text-[13px]" style={{ color: 'var(--cms-text-primary)' }}>Confirmed as right by {f.confirmed_by_name} on {dayText(f.confirmed_at)}: {f.confirmed_reason}</p>}
                                        {f.checked_at && <p className="mt-1.5 mb-0 text-[13px]" style={{ color: 'var(--cms-text-primary)' }}>Checked by {f.checked_by_name} on {dayText(f.checked_at)}: {f.check_note}</p>}
                                        {f.about_me && !f.checked_at && !f.closed_at && !f.confirmed_at && <p className="mt-1.5 mb-0 text-[13px]" style={{ color: 'var(--cms-text-secondary)' }}>This is about you, or about something you recorded or are responsible for, so someone else checks it.</p>}
                                        <div className="flex gap-2 mt-3 flex-wrap">
                                            {f.link && <Link to={f.link} className="btn-secondary !min-h-[44px] text-[13px]">Open the records</Link>}
                                            {f.can_confirm && <button type="button" className="btn-primary !min-h-[44px] text-[13px]" disabled={busy === f.id} onClick={() => right(f)}>This is right</button>}
                                            {f.can_check && !f.can_confirm && <button type="button" className="btn-primary !min-h-[44px] text-[13px]" disabled={busy === f.id} onClick={() => check(f)}>Mark as checked</button>}
                                        </div>
                                    </div>
                                </section>
                            );
                        })}
                    </div>
                    <StatCard title="How the three levels work" note="One problem gives one entry here. It updates itself every night and closes when the figure is back to normal. A month that collected little raises nothing; it is only noted on the goal.">
                        <Rows rows={[['Critical', 'at once', 'alert and email'], ['Warning', 'each Monday', 'one summary for the officers'], ['Information', 'once a month', 'in the monthly report']]} />
                    </StatCard>
                    <StatCard title="The limits" note={d.can_change_limits ? 'A change needs a reason, and the figures are checked again at once.' : 'The Admin or the Treasurer can change them.'}>
                        {d.rules.map((r) => <LimitRow key={r.rule_key} r={{ ...r, limit_value: r.limit_value === null ? null : Number(num(r.limit_value).replace(/,/g, '')) }} canChange={d.can_change_limits} onSaved={(m) => { setMsg(m); s.reload(); }} />)}
                    </StatCard>
                </div>
            )}
        </StatFrame>
    );
};
export default LookAtPage;
