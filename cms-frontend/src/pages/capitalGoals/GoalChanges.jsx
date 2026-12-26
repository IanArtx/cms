// ============================================================
// CAPITAL GOALS — PROPOSED, CORRECTED, CANCELLED (v1.98.0)
// A Director approves; never the person who asked. See
// cms/src/services/capitalGoalChangesService.js for the rules.
//   GoalChangeCard   one request with everything it does, and the decision
//   GoalChanges      on the goal's page: what waits, and the history
//   PendingChanges   on the Capital goals page: everything that waits
//   EditGoalModal    every field of the goal, the reason, and "What will
//                    this change?" before it is sent
//   CancelGoalModal  the reason, "entered by mistake", and what it does
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { capitalGoalsAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { useConfirm } from '../../contexts/ConfirmContext';
import { TODO_CHANGED } from '../../hooks/useTodo';
import { formatDate, formatDateTime, getErrorMessage } from '../../utils/helpers';
import { money, periodLabel } from './capitalGoalUi';

const KIND = { ADOPT: 'New goal', EDIT: 'Change', CANCEL: 'Cancellation' };
const STATE = { PENDING: ['Waiting for a Director', 'badge-purple'], APPROVED: ['Approved', 'badge-green'], REJECTED: ['Refused', 'badge-red'], WITHDRAWN: ['Withdrawn', 'badge-gray'] };

const show = (field, v, code, currencies = []) => {
    if (v === null || v === undefined || v === '') return 'empty';
    if (field === 'target_amount') return money(v, code);
    if (['start_date', 'end_date', 'effective_from'].includes(field)) return formatDate(v);
    if (field === 'fines_enabled') return v ? 'On' : 'Off'; // v1.98.1
    if (field === 'goal_type') return v === 'PRIMARY' ? 'Primary' : 'Secondary';
    if (field === 'currency_id') return (currencies.find((c) => String(c.id) === String(v)) || {}).code || `#${v}`;
    return String(v);
};

export const GoalEffect = ({ effect, code, currencies }) => {
    if (!effect) return null;
    if (effect.kind === 'ADOPT') {
        return <p className="text-sm text-gray-700">{effect.total_months} month{effect.total_months === 1 ? '' : 's'} of {money(effect.monthly_target, code)} will open for pledges.{effect.investment ? ` It raises money for ${effect.investment.name}.` : ''}</p>;
    }
    if (effect.kind === 'CANCEL') {
        return (
            <ul className="text-sm text-gray-700 list-disc pl-5 space-y-1">
                <li>{effect.has_money ? `The goal has collected money: ${effect.contributions_kept} contribution${effect.contributions_kept === 1 ? '' : 's'} and all its records stay with it.` : 'Nothing was collected, so the goal is disconnected completely. The record is kept.'}</li>
                <li>{effect.pledges_dropped ? `${effect.pledges_dropped} unpaid pledge${effect.pledges_dropped === 1 ? ' is' : 's are'} no longer owed.` : 'No unpaid pledges.'}{effect.reserves_released ? ` ${effect.reserves_released} reserve${effect.reserves_released === 1 ? ' is' : 's are'} released.` : ''}</li>
                {effect.months_stopped > 0 && <li>{effect.months_stopped} open month{effect.months_stopped === 1 ? '' : 's'} stop.</li>}
                {effect.frees_year && <li>A new primary goal for {effect.frees_year} can be made.</li>}
            </ul>
        );
    }
    return (
        <div className="space-y-3">
            <dl className="divide-y divide-gray-100 text-sm">
                {effect.changes.map((c) => (
                    <div key={c.field} className="py-1.5 flex justify-between gap-4">
                        <dt className="text-gray-500">{c.label}</dt>
                        <dd className="text-right min-w-0 break-words"><span className="text-gray-500 line-through">{show(c.field, c.before, code, currencies)}</span>{' → '}<strong className="text-gray-900">{show(c.field, c.after, code, currencies)}</strong></dd>
                    </div>
                ))}
            </dl>
            {effect.months.length > 0 && (
                <details className="text-sm"><summary className="cursor-pointer font-semibold text-primary-700 py-1">{effect.months.length} month{effect.months.length === 1 ? '' : 's'} change</summary>
                    <ul className="mt-1 divide-y divide-gray-50">{effect.months.map((m) => (
                        <li key={m.period} className="flex justify-between py-1"><span className="text-gray-500">{periodLabel(m.period)}</span>
                            <span className="tabular-nums">{m.before === null ? 'new' : money(m.before, code)} → <strong>{m.after === null ? 'taken out' : money(m.after, code)}</strong></span></li>))}</ul>
                </details>
            )}
            {effect.has_money && <p className="text-xs text-gray-500">Closed months, months in round 2 and past payments keep their figures.</p>}
        </div>
    );
};

export const GoalChangeCard = ({ change, currencies, onDone, linkToGoal = false }) => {
    const confirm = useConfirm();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const act = async (fn) => {
        setBusy(true); setError(null);
        try { await fn(); window.dispatchEvent(new Event(TODO_CHANGED)); onDone(); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
    };
    const approve = async () => {
        const ok = await confirm({ title: `Approve: ${KIND[change.kind].toLowerCase()}`, message: `"${change.title}". ${change.kind === 'ADOPT' ? 'Members can pledge as soon as you approve.' : 'It takes effect at once.'}`, confirmLabel: 'Approve', danger: change.kind === 'CANCEL' });
        if (ok) act(() => capitalGoalsAPI.approveChange(change.id));
    };
    const refuse = async () => {
        const note = await confirm({ title: 'Refuse', message: 'The person who asked sees your reason.', requireInput: true, inputLabel: 'Reason', confirmLabel: 'Refuse', danger: true });
        if (note) act(() => capitalGoalsAPI.rejectChange(change.id, note));
    };
    const [text, badge] = STATE[change.status];
    const p = change.payload || {};
    return (
        <div className="card">
            <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
                <div>
                    <p className="text-base font-bold text-gray-900">{KIND[change.kind]}{p.mistake ? ', entered by mistake' : ''}{linkToGoal && <>: <Link className="text-primary-700 hover:underline" to={`/capital-goals/${change.capital_goal_id}`}>{change.title}</Link></>}</p>
                    <p className="text-xs text-gray-500">{change.requested_by_name}, {formatDateTime(change.requested_at)}</p>
                </div>
                <span className={badge}>{text}</span>
            </div>
            {change.reason && <p className="text-sm text-gray-700 mb-2">Reason: {change.reason}</p>}
            {change.kind === 'ADOPT' && (
                <dl className="divide-y divide-gray-100 text-sm mb-2">
                    {[['Type', change.goal_type === 'PRIMARY' ? 'Primary' : 'Secondary'], ['Year', change.fiscal_year], ['Target', money(change.target_amount, change.currency_code)],
                        ['Runs', `${formatDate(change.start_date)} to ${formatDate(change.end_date)}`], ['Pledge day of the month', change.call_deadline_day],
                        ['Adopted from', change.effective_from ? formatDate(change.effective_from) : 'the start'], ['Late fines', change.fines_enabled === false ? 'Off' : 'On'], ['Description', change.description || 'empty'],
                        ...(p.new_investment ? [['New investment', p.new_investment.name]] : [])].map(([k, v]) => (
                        <div key={k} className="py-1.5 flex justify-between gap-4"><dt className="text-gray-500">{k}</dt><dd className="text-right font-medium text-gray-900 min-w-0 break-words">{v}</dd></div>
                    ))}
                </dl>
            )}
            <GoalEffect effect={change.effect} code={change.currency_code} currencies={currencies} />
            {change.status !== 'PENDING' && change.decided_by_name && <p className="text-xs text-gray-500 mt-2">{text} by {change.decided_by_name}, {formatDateTime(change.decided_at)}{change.decision_note ? `: ${change.decision_note}` : ''}</p>}
            {error && <div className="mt-3"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            {change.can_decide && (
                <div className="flex gap-2 mt-4">
                    <button type="button" className="btn-primary flex items-center gap-1.5" disabled={busy} onClick={approve}><CheckIcon className="h-4 w-4" /> Approve</button>
                    <button type="button" className="btn-secondary text-red-600 flex items-center gap-1.5" disabled={busy} onClick={refuse}><XMarkIcon className="h-4 w-4" /> Refuse</button>
                </div>
            )}
            {change.can_withdraw && change.kind !== 'ADOPT' && <button type="button" className="btn-secondary mt-4" disabled={busy} onClick={() => act(() => capitalGoalsAPI.withdrawChange(change.id))}>Withdraw my request</button>}
        </div>
    );
};

export const GoalChanges = ({ goal, reloadKey, currencies, onChanged }) => {
    const [rows, setRows] = useState([]);
    const load = useCallback(() => { capitalGoalsAPI.getChanges(goal.id).then((r) => setRows(r.data.data || [])).catch(() => setRows([])); }, [goal.id]);
    useEffect(() => { load(); }, [load, reloadKey]);
    const pending = rows.filter((r) => r.status === 'PENDING');
    const past = rows.filter((r) => r.status !== 'PENDING');
    const done = () => { load(); onChanged(); };
    return (
        <div className="space-y-3 mb-4">
            {pending.map((c) => <GoalChangeCard key={c.id} change={c} currencies={currencies} onDone={done} />)}
            {past.length > 0 && (
                <details><summary className="cursor-pointer text-sm font-semibold text-primary-700 py-1">Past approvals and corrections ({past.length})</summary>
                    <div className="space-y-3 mt-2">{past.map((c) => <GoalChangeCard key={c.id} change={c} currencies={currencies} onDone={done} />)}</div>
                </details>
            )}
        </div>
    );
};

export const PendingChanges = ({ reloadKey, currencies, onChanged }) => {
    const [rows, setRows] = useState([]);
    const load = useCallback(() => { capitalGoalsAPI.getAllChanges('PENDING').then((r) => setRows(r.data.data || [])).catch(() => setRows([])); }, []);
    useEffect(() => { load(); }, [load, reloadKey]);
    if (!rows.length) return null;
    return (
        <section className="mb-6 space-y-3">
            <h2 className="section-title">Waiting for a Director</h2>
            {rows.map((c) => <GoalChangeCard key={c.id} change={c} currencies={currencies} linkToGoal onDone={() => { load(); onChanged(); }} />)}
        </section>
    );
};

const Shell = ({ title, children, onClose }) => (
    <div className="fixed inset-0 z-50 overflow-y-auto">
        <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
        <div className="flex min-h-full items-center justify-center p-4"><div className="relative bg-white rounded-xl shadow-xl max-w-lg w-full p-6"><h2 className="text-lg font-semibold text-gray-900 mb-1">{title}</h2>{children}</div></div>
    </div>
);

export const EditGoalModal = ({ isOpen, onClose, onSuccess, goal, currencies }) => {
    const [form, setForm] = useState(null);
    const [effect, setEffect] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const adopted = goal && goal.status === 'ACTIVE';
    const callBased = goal && goal.goal_type != null;
    useEffect(() => {
        if (!isOpen || !goal) return;
        setForm({
            title: goal.title, description: goal.description || '', target_amount: Number(goal.target_amount), currency_id: goal.currency_id,
            start_date: goal.start_date.slice(0, 10), end_date: goal.end_date.slice(0, 10), goal_type: goal.goal_type || '', fiscal_year: goal.fiscal_year || '',
            call_deadline_day: goal.call_deadline_day || '', effective_from: goal.effective_from ? goal.effective_from.slice(0, 10) : '', reason: '',
            fines_enabled: goal.fines_enabled !== false, // v1.98.1
        });
        setEffect(null); setError(null);
    }, [isOpen, goal]);
    if (!isOpen || !form) return null;
    const collected = Number(goal.total_collected) > 0;
    const fixed = adopted && collected; // what already collected money cannot change any more
    const set = (k) => (e) => { setForm((p) => ({ ...p, [k]: e.target.value })); setEffect(null); };
    const body = () => {
        const b = { title: form.title, description: form.description, target_amount: parseFloat(form.target_amount), end_date: form.end_date };
        if (!fixed) Object.assign(b, { currency_id: form.currency_id, start_date: form.start_date });
        if (callBased) {
            b.call_deadline_day = parseInt(form.call_deadline_day, 10);
            b.fines_enabled = form.fines_enabled;
            if (!fixed) Object.assign(b, { goal_type: form.goal_type, fiscal_year: parseInt(form.fiscal_year, 10), effective_from: form.effective_from || null });
        }
        return b;
    };
    const preview = async () => {
        setBusy(true); setError(null);
        try { setEffect((await capitalGoalsAPI.previewChange(goal.id, { kind: 'EDIT', ...body() })).data.data); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
    };
    const submit = async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        try { await capitalGoalsAPI.update(goal.id, { ...body(), reason: form.reason }); window.dispatchEvent(new Event(TODO_CHANGED)); onSuccess(); onClose(); } catch (err) { setError(getErrorMessage(err)); } finally { setBusy(false); }
    };
    return (
        <Shell title="Correct this goal" onClose={onClose}>
            <p className="text-sm text-gray-500 mb-4">
                {!adopted ? 'Correct any field. It is then proposed again and a Director must approve it.'
                    : fixed ? 'This goal has collected money. The open and future months can change; closed months and past payments keep their figures. A Director must approve.'
                        : 'Nothing has been collected yet, so every field can be corrected. A Director must approve; until then the goal runs on unchanged.'}
            </p>
            {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            <form onSubmit={submit} className="space-y-4">
                <div><label className="label" htmlFor="eg-title">Title *</label><input id="eg-title" className="input" value={form.title} onChange={set('title')} required /></div>
                <div><label className="label" htmlFor="eg-desc">Description</label><textarea id="eg-desc" className="input" rows={2} value={form.description} onChange={set('description')} /></div>
                {callBased && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div><label className="label" htmlFor="eg-type">Type *</label><select id="eg-type" className="input" value={form.goal_type} onChange={set('goal_type')} disabled={fixed}><option value="PRIMARY">Primary</option><option value="SECONDARY">Secondary</option></select></div>
                        <div><label className="label" htmlFor="eg-year">Year *</label><input id="eg-year" type="number" className="input" min="2000" max="2200" value={form.fiscal_year} onChange={set('fiscal_year')} disabled={fixed} required /></div>
                    </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div><label className="label" htmlFor="eg-target">Target amount *</label><input id="eg-target" type="number" className="input" min="0.01" step="0.01" value={form.target_amount} onChange={set('target_amount')} required /></div>
                    <div><label className="label" htmlFor="eg-cur">Currency *</label><select id="eg-cur" className="input" value={form.currency_id} onChange={set('currency_id')} disabled={fixed}>{currencies.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></div>
                    <div><label className="label" htmlFor="eg-start">Start date *</label><input id="eg-start" type="date" className="input" value={form.start_date} onChange={set('start_date')} disabled={fixed} required /></div>
                    <div><label className="label" htmlFor="eg-end">End date *</label><input id="eg-end" type="date" className="input" min={form.start_date} value={form.end_date} onChange={set('end_date')} required /></div>
                </div>
                {callBased && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div><label className="label" htmlFor="eg-day">Pledge day of the month *</label><input id="eg-day" type="number" className="input" min="1" max="28" value={form.call_deadline_day} onChange={set('call_deadline_day')} required /></div>
                        <div><label className="label" htmlFor="eg-eff">Adopted from (1st of a month)</label><input id="eg-eff" type="date" className="input" value={form.effective_from} onChange={set('effective_from')} disabled={fixed} /></div>
                    </div>
                )}
                {callBased && (
                    <label className="flex items-start gap-3 text-sm text-gray-900 min-h-[44px]">
                        <input type="checkbox" className="mt-1" checked={form.fines_enabled} onChange={(e) => { const on = e.target.checked; setForm((p) => ({ ...p, fines_enabled: on })); setEffect(null); }} />
                        <span>Late fines apply to this goal
                            <span className="block text-xs text-gray-500">{goal.company_fines_enabled === false ? 'Late fines are switched off for every goal in Settings, so none apply until they are switched on there.' : 'A change counts for payments recorded after it is approved. Fines already given stay.'}</span>
                        </span>
                    </label>
                )}
                <div><label className="label" htmlFor="eg-reason">Reason for the correction{adopted ? ' *' : ''}</label><textarea id="eg-reason" className="input" rows={2} value={form.reason} onChange={set('reason')} required={!!adopted} minLength={adopted ? 5 : undefined} placeholder="e.g. the target was typed with one zero too many" /></div>
                {adopted && (effect
                    ? <div className="rounded-lg bg-gray-50 p-3"><p className="text-sm font-semibold text-gray-900 mb-1">What this changes</p><GoalEffect effect={effect} code={goal.currency_code} currencies={currencies} /></div>
                    : <button type="button" className="text-sm font-semibold text-primary-700 underline" disabled={busy} onClick={preview}>What will this change?</button>)}
                <div className="flex justify-end gap-3 pt-2">
                    <button type="button" onClick={onClose} className="btn-secondary">Close</button>
                    <button type="submit" disabled={busy} className="btn-primary">{busy ? 'Sending…' : adopted ? 'Ask a Director' : 'Propose again'}</button>
                </div>
            </form>
        </Shell>
    );
};

export const CancelGoalModal = ({ isOpen, onClose, onSuccess, goal }) => {
    const [reason, setReason] = useState('');
    const [mistake, setMistake] = useState(false);
    const [effect, setEffect] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const adopted = goal && goal.status === 'ACTIVE';
    const goalId = goal && goal.id;
    useEffect(() => {
        if (!isOpen) return;
        setReason(''); setMistake(false); setEffect(null); setError(null);
        if (adopted) capitalGoalsAPI.previewChange(goalId, { kind: 'CANCEL' }).then((r) => setEffect(r.data.data)).catch((e) => setError(getErrorMessage(e)));
    }, [isOpen, adopted, goalId]);
    if (!isOpen) return null;
    const submit = async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        try { await capitalGoalsAPI.cancel(goal.id, { reason, mistake }); window.dispatchEvent(new Event(TODO_CHANGED)); onSuccess(); onClose(); } catch (err) { setError(getErrorMessage(err)); } finally { setBusy(false); }
    };
    return (
        <Shell title={adopted ? 'Cancel this goal' : 'Withdraw this proposal'} onClose={onClose}>
            <p className="text-sm text-gray-500 mb-4">{adopted ? 'A Director must approve. Until then the goal runs on.' : 'It was never adopted, so it is withdrawn at once. The record is kept.'}</p>
            {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            {effect && <div className="rounded-lg bg-gray-50 p-3 mb-4"><p className="text-sm font-semibold text-gray-900 mb-1">What this does</p><GoalEffect effect={effect} code={goal.currency_code} /></div>}
            <form onSubmit={submit} className="space-y-4">
                <label className="flex items-start gap-3 text-sm text-gray-900 min-h-[44px]"><input type="checkbox" className="mt-1" checked={mistake} onChange={(e) => setMistake(e.target.checked)} /><span>This goal was entered by mistake</span></label>
                <div><label className="label" htmlFor="cg-reason">Reason *</label><textarea id="cg-reason" className="input" rows={3} minLength={5} value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
                <div className="flex justify-end gap-3"><button type="button" onClick={onClose} className="btn-secondary">Close</button><button type="submit" disabled={busy} className="btn-danger">{busy ? 'Sending…' : adopted ? 'Ask to cancel' : 'Withdraw proposal'}</button></div>
            </form>
        </Shell>
    );
};
