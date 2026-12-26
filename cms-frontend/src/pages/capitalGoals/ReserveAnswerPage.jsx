// ============================================================
// ROUND 2 — "CAN YOU STILL GIVE YOUR RESERVE?" (v1.97.0)
// /capital-goals/reserve/:requestId
// Ian, 23 Dec 2026: "the money in one's reserves should offer one a
// prompt to confirm whether they still can make the reserve amount. They
// can also adjust the amount up or down and then after they confirm that
// amount they lock in is owed and also subject to fines if set. If a
// member selects that they can no longer contribute the reserve amount,
// it is dropped but a clear record of it is kept".
// The same conversation style as pledging:
//   1. what is short and what is asked of me, by when;
//   2. Confirm · Change the amount (up to what the month still needs) ·
//      I can't — the server checks every limit again;
//   3. once confirmed: what is owed, by when, whether a late fine applies,
//      and "I have paid" in the same chat.
// The optional "can you add more?" question uses the same page.
// Anyone may open a question (goal information is visible to everyone);
// only the member asked can answer it.
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeftIcon, CheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { capitalGoalCallsAPI } from '../../api/endpoints';
import { getErrorMessage } from '../../utils/helpers';
import { fmtMoney, shortDate, daysUntil } from '../../components/home/homeKit';
import PageHeader from '../../components/common/PageHeader'; // v1.100.1
import { TODO_CHANGED } from '../../hooks/useTodo';
import { PAY_METHODS, periodLabel } from './capitalGoalUi';

const n2 = (v) => Math.round(Number(v || 0) * 100) / 100;
const Bot = ({ children, delay = 0 }) => <div className="bubble enter" style={{ animationDelay: `${delay}s` }}>{children}</div>;
const Me = ({ children }) => <div className="bubble bubble-me enter font-bold text-[15px]">{children}</div>;

const STATUS_TEXT = {
    CONFIRMED: 'Confirmed', CHANGED: 'Changed and confirmed', DECLINED: 'Could not give it — dropped',
    NO_ANSWER: 'No answer — dropped', RELEASED: 'Not needed any more', WAITING: 'Waiting for an answer',
};

const ReserveAnswerPage = () => {
    const { requestId } = useParams();
    const navigate = useNavigate();
    const endRef = useRef(null);
    const [q, setQ] = useState(null);
    const [error, setError] = useState(null);
    const [mode, setMode] = useState(null);          // null | 'change' | 'decline'
    const [typed, setTyped] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [reply, setReply] = useState(null);        // server reply after answering
    const [paying, setPaying] = useState(false);
    const [claim, setClaim] = useState({ amount: '', paid_date: new Date().toISOString().slice(0, 10), method: 'MOBILE_MONEY', payment_reference: '' });
    const [claimed, setClaimed] = useState(false);

    const load = useCallback(async () => {
        try {
            const r = await capitalGoalCallsAPI.getReserveRequest(requestId);
            setQ(r.data.data);
        } catch (e) { setError(getErrorMessage(e)); }
    }, [requestId]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => { if (endRef.current && endRef.current.scrollIntoView) endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [mode, reply, paying, claimed]);

    const code = q ? q.currency_code : '';
    const addMore = q && q.kind === 'ADD_MORE';
    const owedNow = q && q.round2_owed != null ? n2(q.round2_owed - (q.round2_paid || 0)) : 0;
    useEffect(() => { if (owedNow > 0) setClaim((c) => ({ ...c, amount: String(owedNow) })); }, [owedNow]);

    const answer = async (kind, amount) => {
        setBusy(true); setError(null);
        try {
            const r = await capitalGoalCallsAPI.answerReserveRequest(requestId, {
                answer: kind, amount: amount !== undefined ? amount : undefined, note: note.trim() || undefined,
            });
            setReply({ ...r.data.data, message: r.data.message, kind, amount });
            setMode(null);
            window.dispatchEvent(new CustomEvent(TODO_CHANGED));
            load();
        } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
    };
    const sendChange = () => {
        const v = n2(String(typed).replace(/[^0-9.]/g, ''));
        if (!(v > 0)) { setError('Type an amount above 0, or choose "I can\'t".'); return; }
        answer('change', v);
    };
    const sendClaim = async () => {
        setBusy(true); setError(null);
        try {
            await capitalGoalCallsAPI.claimPaid(q.round2_pledge_id, {
                amount: Number(claim.amount), paid_date: claim.paid_date, method: claim.method,
                payment_reference: claim.payment_reference.trim() || undefined,
            });
            setClaimed(true); setPaying(false);
            window.dispatchEvent(new CustomEvent(TODO_CHANGED));
        } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
    };

    const left = q ? daysUntil(q.answer_by) : null;
    const locked = q && ['CONFIRMED', 'CHANGED'].includes(q.status);
    const fineLine = q && (q.round2_fines_enabled
        ? `A late payment is fined as in round 1 (${q.fine_rule ? `${q.fine_rule.within}% within ${q.fine_rule.grace_days} days, then ${q.fine_rule.after}%` : 'by the rules'}).`
        : 'No late fine applies to this amount.');

    return (
        <div>
        <div className="hidden md:block"><PageHeader title={q ? q.goal_title : 'Round 2'} subtitle={<>{q ? `${periodLabel(q.period)} · round 2${q.pay_by ? ` · pay by ${shortDate(q.pay_by)}` : ''}` : ''}</>} showBack /></div>
        <div className="-mx-4 -mt-4 min-h-[calc(100dvh-140px)] md:mx-0 md:mt-0 md:min-h-0 md:max-w-[720px] md:card md:!p-2 flex flex-col">
            <div className="hero md:!hidden !rounded-t-none !p-3 flex items-center gap-2.5" style={{ borderTop: 0 }}>
                <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center" style={{ color: '#fff', background: 'rgba(255,255,255,.1)' }}><ChevronLeftIcon className="w-6 h-6" /></button>
                <span className="ava w-[42px] h-[42px] text-sm" style={{ background: 'linear-gradient(135deg,#7c3aed,#5b21b6)' }}>R2</span>
                <span className="flex-1 min-w-0">
                    <span className="block font-extrabold text-base truncate">{q ? q.goal_title : 'Round 2'}</span>
                    <span className="hero-soft text-xs">{q ? `${periodLabel(q.period)} · round 2${q.pay_by ? ` · pay by ${shortDate(q.pay_by)}` : ''}` : ''}</span>
                </span>
            </div>

            <div className="flex-1 flex flex-col gap-2.5 px-3.5 py-4">
                {!q && !error && <Bot>Opening the question…</Bot>}

                {q && !q.mine && (
                    <Bot>
                        This question went to <strong>{q.member_name}</strong>: {addMore ? 'whether they can add more' : `their reserve of ${fmtMoney(code, q.reserved_amount)} (${fmtMoney(code, q.asked_amount)} asked)`}.
                        {' '}Status: <strong>{STATUS_TEXT[q.status] || q.status}</strong>{q.confirmed_amount != null ? ` — ${fmtMoney(code, q.confirmed_amount)}` : ''}.
                    </Bot>
                )}

                {q && q.mine && !addMore && (
                    <Bot>
                        {periodLabel(q.period)} fell short after round 1. In round 1 you reserved <strong>{fmtMoney(code, q.reserved_amount)}</strong> above your equal share.
                        {' '}Of it, <strong>{fmtMoney(code, q.asked_amount)}</strong> is asked of you now
                        {Number(q.asked_amount) < Number(q.reserved_amount) - 0.005 ? ' (what is short is shared among the members with a reserve, in proportion to their reserves)' : ''}.
                        {q.can_answer && <div className="text-xs mt-1.5" style={{ color: 'var(--cms-text-secondary)' }}>
                            Nothing is owed until you confirm. Answer by <strong>{shortDate(q.answer_by)}</strong>{left !== null && left >= 0 ? ` (${left} day${left === 1 ? '' : 's'} left)` : ''} — with no answer the reserve is dropped.
                        </div>}
                    </Bot>
                )}
                {q && q.mine && addMore && (
                    <Bot>
                        Thank you for confirming your reserve. Some members could not give theirs, so {periodLabel(q.period)} is still short.
                        {' '}If you can, add any amount up to <strong>{fmtMoney(code, q.max_amount != null ? q.max_amount : q.asked_amount)}</strong>.
                        {q.can_answer && <div className="text-xs mt-1.5" style={{ color: 'var(--cms-text-secondary)' }}>This is optional — nothing more is owed unless you confirm. Answer by <strong>{shortDate(q.answer_by)}</strong>.</div>}
                    </Bot>
                )}

                {/* the choices */}
                {q && q.mine && q.can_answer && !reply && mode === null && (
                    <div className="flex flex-col gap-2 enter" style={{ animationDelay: '.08s' }}>
                        {!addMore && (
                            <button type="button" disabled={busy} onClick={() => answer('confirm')} className="btn-primary !min-h-[48px] justify-center">
                                <CheckIcon className="w-5 h-5" /> Yes, I confirm {fmtMoney(code, Math.min(q.asked_amount, q.max_amount != null ? q.max_amount : q.asked_amount))}
                            </button>
                        )}
                        <button type="button" disabled={busy} onClick={() => { setMode('change'); setTyped(''); }} className="btn-secondary !min-h-[48px] justify-center">
                            {addMore ? 'Yes — I can add…' : 'Change the amount'}
                        </button>
                        <button type="button" disabled={busy} onClick={() => setMode('decline')} className="btn-secondary !min-h-[48px] justify-center" style={{ color: 'var(--cms-negative)' }}>
                            <XMarkIcon className="w-5 h-5" /> {addMore ? 'No, I can\'t add more' : 'I can\'t contribute this'}
                        </button>
                        {q.max_amount != null && !addMore && Number(q.max_amount) < Number(q.asked_amount) - 0.005 && (
                            <p className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>Others have already confirmed part of what was short — the month now needs only {fmtMoney(code, q.max_amount)} more.</p>
                        )}
                    </div>
                )}

                {q && q.mine && q.can_answer && !reply && mode === 'change' && (
                    <div className="card !p-3.5 enter !rounded-[6px_22px_22px_22px]">
                        <div className="font-extrabold mb-1" style={{ color: 'var(--cms-text-primary)' }}>{addMore ? 'How much more can you add?' : 'How much can you give?'}</div>
                        <p className="text-xs mb-2" style={{ color: 'var(--cms-text-secondary)' }}>
                            Any amount above 0{q.max_amount != null ? <>, up to <strong>{fmtMoney(code, q.max_amount)}</strong> (what the month still needs)</> : ''}.
                        </p>
                        <label htmlFor="r2-amt" className="sr-only">Amount</label>
                        <input id="r2-amt" inputMode="decimal" autoFocus className="input !min-h-[48px]" value={typed} onChange={(e) => setTyped(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') sendChange(); }} placeholder={`e.g. ${n2(q.asked_amount)}`} />
                        <div className="flex gap-2 mt-3">
                            <button type="button" disabled={busy} onClick={sendChange} className="btn-primary flex-1 !min-h-[48px]">{busy ? 'Saving…' : 'Confirm this amount'}</button>
                            <button type="button" onClick={() => setMode(null)} className="btn-secondary !min-h-[48px]">Back</button>
                        </div>
                    </div>
                )}

                {q && q.mine && q.can_answer && !reply && mode === 'decline' && (
                    <div className="card !p-3.5 enter !rounded-[6px_22px_22px_22px]">
                        <div className="font-extrabold mb-1" style={{ color: 'var(--cms-text-primary)' }}>{addMore ? 'No more from you this month' : 'Drop your reserve?'}</div>
                        <p className="text-xs mb-2" style={{ color: 'var(--cms-text-secondary)' }}>
                            {addMore ? 'Nothing more is asked of you.' : 'Nothing will be owed on it. Your answer is kept in the goal\'s records (everyone can see the goal\'s figures).'}
                        </p>
                        <label className="label" htmlFor="r2-note">A word why (optional)</label>
                        <input id="r2-note" className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. school fees this month" />
                        <div className="flex gap-2 mt-3">
                            <button type="button" disabled={busy} onClick={() => answer('decline')} className="btn-danger flex-1 !min-h-[48px]">{busy ? 'Saving…' : addMore ? 'No, thank you' : 'Drop my reserve'}</button>
                            <button type="button" onClick={() => setMode(null)} className="btn-secondary !min-h-[48px]">Back</button>
                        </div>
                    </div>
                )}

                {/* what I answered */}
                {reply && (reply.kind === 'confirm' || reply.kind === 'change') && reply.confirmed != null && <Me>I confirm {fmtMoney(code, reply.confirmed)}</Me>}
                {reply && reply.kind === 'decline' && <Me>{addMore ? 'I can\'t add more' : 'I can\'t contribute this'}</Me>}
                {reply && <Bot>{reply.message && reply.message !== 'Answer saved' ? reply.message : 'Saved.'}</Bot>}

                {/* answered already (opened later) */}
                {q && q.mine && !q.can_answer && !reply && (
                    <Bot>
                        Your answer: <strong>{STATUS_TEXT[q.status] || q.status}</strong>{q.confirmed_amount != null ? ` — ${fmtMoney(code, q.confirmed_amount)}` : ''}
                        {q.answered_at ? ` (${shortDate(q.answered_at)})` : ''}.
                        {q.status === 'WAITING' && ' The time to answer has passed.'}
                    </Bot>
                )}

                {/* locked in: owed, then "I have paid" */}
                {q && q.mine && locked && (
                    <div className="card !p-3.5 enter !rounded-[6px_22px_22px_22px] max-w-[360px]" style={{ background: 'linear-gradient(160deg, var(--cms-ok-soft) 0%, var(--cms-surface) 70%)' }}>
                        <div className="flex gap-2.5 items-center"><span className="ichip ichip-ok"><CheckIcon className="w-5 h-5" /></span>
                            <span><span className="block font-extrabold" style={{ color: 'var(--cms-on-ok)' }}>Owed in round 2</span><span className="num text-xs" style={{ color: 'var(--cms-text-secondary)' }}>{q.round2_reference}</span></span></div>
                        <div className="list-row !p-0 !min-h-[38px] mt-1"><span className="flex-1 text-sm">Owed in all (round 2)</span><strong className="num">{fmtMoney(code, q.round2_owed)}</strong></div>
                        <div className="list-row !p-0 !min-h-[38px]"><span className="flex-1 text-sm">Paid so far</span><strong className="num">{fmtMoney(code, q.round2_paid || 0)}</strong></div>
                        <div className="list-row !p-0 !min-h-[38px]"><span className="flex-1 text-sm">Pay by</span><strong>{shortDate(q.pay_by)}</strong></div>
                        <p className="text-xs mt-1.5 mb-0" style={{ color: 'var(--cms-text-secondary)' }}>{fineLine}</p>
                    </div>
                )}
                {q && q.mine && locked && owedNow > 0 && !paying && !claimed && (
                    <>
                        <Bot delay={0.06}>When you have paid, tell the Treasurer here — they confirm it once the money is in the account.</Bot>
                        <div className="flex gap-2 enter">
                            <button type="button" onClick={() => setPaying(true)} className="btn-primary !bg-green-700 !min-h-[46px]">I have paid</button>
                            <Link to="/" className="btn-secondary !min-h-[46px]">Later</Link>
                        </div>
                    </>
                )}
                {paying && (
                    <div className="card !p-3.5 enter !rounded-[6px_22px_22px_22px]">
                        <div className="font-extrabold mb-2" style={{ color: 'var(--cms-text-primary)' }}>I have paid</div>
                        <div className="grid grid-cols-2 gap-2.5">
                            <div><label className="label" htmlFor="r2-c-amt">Amount ({code})</label><input id="r2-c-amt" type="number" min="0.01" step="0.01" max={owedNow} className="input" value={claim.amount} onChange={(e) => setClaim({ ...claim, amount: e.target.value })} /></div>
                            <div><label className="label" htmlFor="r2-c-date">Date paid</label><input id="r2-c-date" type="date" className="input" max={new Date().toISOString().slice(0, 10)} value={claim.paid_date} onChange={(e) => setClaim({ ...claim, paid_date: e.target.value })} /></div>
                            <div><label className="label" htmlFor="r2-c-how">How</label><select id="r2-c-how" className="input" value={claim.method} onChange={(e) => setClaim({ ...claim, method: e.target.value })}>{PAY_METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                            <div><label className="label" htmlFor="r2-c-ref">Transaction no.</label><input id="r2-c-ref" className="input" maxLength={120} value={claim.payment_reference} onChange={(e) => setClaim({ ...claim, payment_reference: e.target.value })} placeholder="e.g. MTN ID" /></div>
                        </div>
                        <div className="flex gap-2 mt-3">
                            <button type="button" disabled={busy || !(Number(claim.amount) > 0)} onClick={sendClaim} className="btn-primary !bg-green-700 flex-1 !min-h-[48px]">{busy ? 'Sending…' : 'Tell the Treasurer'}</button>
                            <button type="button" onClick={() => setPaying(false)} className="btn-secondary !min-h-[48px]">Cancel</button>
                        </div>
                    </div>
                )}
                {claimed && (
                    <>
                        <Me>I paid {fmtMoney(code, claim.amount)}</Me>
                        <Bot>Thank you — the Treasurer has been told. You will get an alert when it is confirmed.</Bot>
                    </>
                )}

                {q && (
                    <Link to={`/capital-goals/monthly-calls/${q.monthly_call_id || ''}`} className="text-xs self-start" style={{ color: 'var(--cms-primary)' }}>
                        See everyone's round-2 answers for {periodLabel(q.period)}
                    </Link>
                )}
                {error && <div className="bubble enter" style={{ borderColor: 'var(--cms-negative)', color: 'var(--cms-negative)' }}>{error}</div>}
                <div ref={endRef} />
            </div>
        </div>
        </div>
    );
};

export default ReserveAnswerPage;
