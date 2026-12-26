// ============================================================
// PLEDGE LIKE A MESSAGE (v1.96.0) — /capital-goals/pledge[/:callId]
// "Making a pledge should be as easy as sending a message on WhatsApp"
// (22 Dec 2026). A short conversation:
//   1. the call: target, my equal share, the deadline;
//   2. tap an amount (the equal share is the first choice) or type one;
//   3. "Here is what that means": accepted now / held for round 2 / fines;
//   4. Send → the same POST /capital-goals/monthly-calls/:id/pledges as
//      before, so every rule is the server's (who may pledge, rounds,
//      equal share, reserves, currency conversion);
//   5. then "I have paid" in the same chat → POST /pledges/:id/claims,
//      which the Treasurer confirms, as before.
// A pledge already made in this call goes straight to step 5.
// ============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeftIcon, PaperAirplaneIcon, CheckIcon } from '@heroicons/react/24/outline';
import { capitalGoalCallsAPI, accountsAPI } from '../../api/endpoints';
import { taskStarted } from '../../utils/usage'; // v1.100.0
import { getErrorMessage } from '../../utils/helpers';
import { fmtMoney, shortDate, daysUntil } from '../../components/home/homeKit';
import PageHeader from '../../components/common/PageHeader'; // v1.100.1
import { TODO_CHANGED } from '../../hooks/useTodo';
import { PAY_METHODS, periodLabel } from './capitalGoalUi';

const n2 = (v) => Math.round(Number(v || 0) * 100) / 100;

const Bot = ({ children, delay = 0 }) => <div className="bubble enter" style={{ animationDelay: `${delay}s` }}>{children}</div>;
const Me = ({ children }) => <div className="bubble bubble-me enter font-bold text-[15px]">{children}</div>;

const PledgeChatPage = () => {
    const { callId } = useParams();
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const endRef = useRef(null);
    const [data, setData] = useState(null);
    const [currencies, setCurrencies] = useState([]);
    const [error, setError] = useState(null);
    const [amount, setAmount] = useState(null);     // chosen pledge amount
    const [typed, setTyped] = useState('');
    const [currencyId, setCurrencyId] = useState(null);
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(null);         // server reply after pledging
    const [paying, setPaying] = useState(false);    // "I have paid" form open
    const [claim, setClaim] = useState({ amount: '', paid_date: new Date().toISOString().slice(0, 10), method: 'MOBILE_MONEY', payment_reference: '', note: '' });
    const [claimed, setClaimed] = useState(false);

    const load = useCallback(async () => {
        try {
            const r = await capitalGoalCallsAPI.getMyPledges();
            setData(r.data.data);
        } catch (e) { setError(getErrorMessage(e)); }
    }, []);
    useEffect(() => {
        load();
        accountsAPI.getCurrencies().then((r) => setCurrencies(r.data.data || [])).catch(() => {});
    }, [load]);

    // Which call, and do I already have a pledge in it?
    const { call, pledge } = useMemo(() => {
        if (!data) return {};
        const open = data.open_calls || [];
        const mine = data.my_pledges || [];
        const owedOf = (p) => n2(Number(p.pledged_amount) - Number(p.amount_settled || 0));
        const id = callId ? Number(callId) : null;
        let c = id ? open.find((x) => x.id === id) : open.find((x) => x.eligible && !x.already_pledged);
        let p = null;
        if (id) p = mine.find((x) => x.monthly_call_id === id && !['REJECTED', 'PARDONED'].includes(x.status) && owedOf(x) > 0) || mine.find((x) => x.monthly_call_id === id) || null;
        if (!c && !p) p = mine.filter((x) => owedOf(x) > 0 && !['REJECTED', 'PARDONED'].includes(x.status))
            .sort((a, b) => String(a.period).localeCompare(String(b.period)))[0] || null;
        if (c && c.already_pledged && !p) p = mine.find((x) => x.monthly_call_id === c.id) || null;
        return { call: c || null, pledge: p };
    }, [data, callId]);

    const code = (call && call.currency_code) || (pledge && pledge.currency_code) || '';
    const share = call && call.baseline != null ? Number(call.baseline) : null;
    const round2 = call && Number(call.iteration) === 2;
    const canPledge = call && call.eligible && !call.already_pledged && !sent;
    const showPay = (pledge && !sent) || sent;
    const owed = sent ? n2(sent.accepted) : pledge ? n2(Number(pledge.pledged_amount) - Number(pledge.amount_settled || 0)) : 0;
    const deadline = call ? (round2 ? call.iteration2_deadline : call.iteration1_deadline) : pledge ? (pledge.iteration === 2 ? pledge.iteration2_deadline : pledge.iteration1_deadline) : null;
    const left = daysUntil(deadline);

    useEffect(() => {
        const want = params.get('amount');
        if (want && canPledge && amount === null && Number(want) > 0) setAmount(Number(want));
    }, [params, canPledge, amount]);
    useEffect(() => { if (currencyId === null && currencies.length && code) { const c = currencies.find((x) => x.code === code); if (c) setCurrencyId(c.id); } }, [currencies, code, currencyId]);
    useEffect(() => { setClaim((c) => ({ ...c, amount: owed > 0 ? String(owed) : c.amount })); }, [owed]);
    useEffect(() => { if (endRef.current && endRef.current.scrollIntoView) endRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [amount, sent, paying, claimed]);

    useEffect(() => { if (canPledge) taskStarted('pledge'); }, [canPledge]);
    useEffect(() => { if (paying) taskStarted('paid'); }, [paying]);

    const chips = share ? [share, n2(share * 1.5), n2(share * 2)] : [];
    const accepted = amount === null ? 0 : (round2 || share === null ? amount : Math.min(amount, share));
    const reserved = amount === null || round2 || share === null ? 0 : Math.max(0, n2(amount - share));
    const chosenCode = (currencies.find((c) => c.id === currencyId) || {}).code || code;

    const send = async () => {
        setSending(true); setError(null);
        try {
            const r = await capitalGoalCallsAPI.submitPledge(call.id, { iteration: call.iteration || 1, currency_id: currencyId, pledged_amount: amount });
            setSent({ ...r.data.data, message: r.data.message });
            window.dispatchEvent(new CustomEvent(TODO_CHANGED));
            load();
        } catch (e) { setError(getErrorMessage(e)); } finally { setSending(false); }
    };
    const sendClaim = async () => {
        setSending(true); setError(null);
        try {
            const id = sent ? sent.pledge_id : pledge.id;
            await capitalGoalCallsAPI.claimPaid(id, {
                amount: Number(claim.amount), paid_date: claim.paid_date, method: claim.method,
                payment_reference: claim.payment_reference.trim() || undefined, note: claim.note.trim() || undefined,
            });
            setClaimed(true); setPaying(false);
            window.dispatchEvent(new CustomEvent(TODO_CHANGED));
        } catch (e) { setError(getErrorMessage(e)); } finally { setSending(false); }
    };
    const applyTyped = () => {
        const v = n2(String(typed).replace(/[^0-9.]/g, ''));
        if (v > 0) { setAmount(v); setTyped(''); }
    };

    const title = (call && call.goal_title) || (pledge && pledge.goal_title) || 'Capital goals';
    const period = (call && call.period) || (pledge && pledge.period);

    return (
        <div>
        <div className="hidden md:block"><PageHeader title={title} subtitle={<>{period ? `${periodLabel(period)} call` : ''}{deadline ? ` · ${round2 ? 'round 2 ' : ''}closes ${shortDate(deadline)}` : ''}</>} showBack /></div>
        <div className="-mx-4 -mt-4 min-h-[calc(100dvh-140px)] md:mx-0 md:mt-0 md:min-h-0 md:max-w-[720px] md:card md:!p-2 flex flex-col">
            <div className="hero md:!hidden !rounded-t-none !p-3 flex items-center gap-2.5" style={{ borderTop: 0 }}>
                <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center" style={{ color: '#fff', background: 'rgba(255,255,255,.1)' }}><ChevronLeftIcon className="w-6 h-6" /></button>
                <span className="ava w-[42px] h-[42px] text-sm" style={{ background: 'linear-gradient(135deg,#0f766e,#115e59)' }}>{title.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
                <span className="flex-1 min-w-0"><span className="block font-extrabold text-base truncate">{title}</span><span className="hero-soft text-xs">{period ? `${periodLabel(period)} call` : ''}{deadline ? ` · ${round2 ? 'round 2 ' : ''}closes ${shortDate(deadline)}` : ''}</span></span>
            </div>

            <div className="flex-1 flex flex-col gap-2.5 px-3.5 py-4">
                {!data && !error && <Bot>Looking at your calls…</Bot>}
                {data && !call && !pledge && (
                    <>
                        <Bot>There is no call open for you right now, and you owe nothing on your pledges.</Bot>
                        <Link to="/capital-goals" className="btn-secondary self-start">Open capital goals</Link>
                    </>
                )}

                {call && (
                    <Bot>
                        The {periodLabel(call.period)} call needs <strong>{fmtMoney(code, call.monthly_target)}</strong>.
                        {share !== null && !round2 && <> Your equal share is <strong>{fmtMoney(code, share)}</strong>{deadline && <>, due by <strong>{shortDate(deadline)}</strong></>}.</>}
                        {round2 && <> This is <strong>round 2</strong> — each member with a reserve is asked to confirm, change or drop it (see your To do list).</>}
                        {!round2 && <div className="text-xs mt-1.5" style={{ color: 'var(--cms-text-secondary)' }}>You can pledge the equal share, less, more or nothing. Anything above the equal share is held for round 2 and only asked for if the month falls short.</div>}
                    </Bot>
                )}

                {canPledge && amount === null && (
                    <>
                        <Bot delay={0.06}>How much would you like to pledge?</Bot>
                        <div className="flex flex-wrap gap-2 enter" style={{ animationDelay: '.12s' }}>
                            {chips.map((c, i) => (
                                <button key={c} type="button" onClick={() => setAmount(c)} className={`pill !min-h-[44px] ${i === 0 ? 'pill-on' : ''}`}>{fmtMoney(code, c)}{i === 0 ? ' · my share' : ''}</button>
                            ))}
                        </div>
                    </>
                )}

                {canPledge && amount !== null && (
                    <>
                        <Me>I pledge {fmtMoney(chosenCode, amount)}</Me>
                        <div className="card !p-3.5 enter !rounded-[6px_22px_22px_22px] max-w-[340px]">
                            <div className="font-extrabold mb-1.5" style={{ color: 'var(--cms-text-primary)' }}>Here is what that means</div>
                            <div className="list-row !p-0 !min-h-[40px]"><span className="ichip ichip-blue !w-7 !h-7 text-xs">1</span><span className="flex-1 text-sm">{round2 ? 'Due by the round 2 deadline' : `Due by ${deadline ? shortDate(deadline) : 'the deadline'}`}</span><strong className="num">{fmtMoney(chosenCode, accepted)}</strong></div>
                            {!round2 && <div className="list-row !p-0 !min-h-[40px]"><span className="ichip ichip-teal !w-7 !h-7 text-xs">2</span><span className="flex-1 text-sm">Held for round 2</span><strong className="num">{reserved > 0 ? fmtMoney(chosenCode, reserved) : '—'}</strong></div>}
                            {!round2 && <div className="list-row !p-0 !min-h-[40px]"><span className="ichip ichip-warn !w-7 !h-7 text-xs">!</span><span className="flex-1 text-sm">If paid late</span><span className="text-[13px]" style={{ color: 'var(--cms-text-secondary)' }}>{call.fined_if_late === false ? 'no fine, only marked late' : 'a fine, by the rules'}</span></div>}
                            {currencies.length > 1 && (
                                <label className="flex items-center gap-2 text-xs mt-1.5" style={{ color: 'var(--cms-text-secondary)' }}>
                                    Currency
                                    <select value={currencyId || ''} onChange={(e) => setCurrencyId(Number(e.target.value))} className="input !min-h-[36px] !py-1 !w-auto">
                                        {currencies.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                                    </select>
                                </label>
                            )}
                            <div className="flex gap-2 mt-3">
                                <button type="button" onClick={send} disabled={sending || !currencyId} className="btn-primary flex-1 !min-h-[48px]">{sending ? 'Sending…' : 'Send pledge'}</button>
                                <button type="button" onClick={() => setAmount(null)} className="btn-secondary !min-h-[48px]">Change</button>
                            </div>
                        </div>
                    </>
                )}

                {sent && amount !== null && <Me>I pledge {fmtMoney(chosenCode, amount)}</Me>}
                {sent && (
                    <div className="card !p-3.5 enter !rounded-[6px_22px_22px_22px] max-w-[340px]" style={{ background: 'linear-gradient(160deg, var(--cms-ok-soft) 0%, var(--cms-surface) 70%)' }}>
                        <div className="flex gap-2.5 items-center"><span className="ichip ichip-ok"><CheckIcon className="w-5 h-5" /></span><span><span className="block font-extrabold" style={{ color: 'var(--cms-on-ok)' }}>Pledged</span><span className="num text-xs" style={{ color: 'var(--cms-text-secondary)' }}>{sent.reference}</span></span></div>
                        <p className="text-sm mt-2 mb-0" style={{ color: 'var(--cms-text-primary)' }}>{sent.message}</p>
                    </div>
                )}

                {showPay && !claimed && owed > 0 && !paying && (
                    <>
                        {!sent && pledge && (
                            <Bot>You pledged <strong>{fmtMoney(pledge.currency_code, pledge.pledged_amount)}</strong> in this call and paid {fmtMoney(pledge.currency_code, pledge.amount_settled)}. <strong>{fmtMoney(pledge.currency_code, owed)}</strong> is still to pay{left !== null ? (left < 0 ? ' — the deadline has passed.' : ` — ${left} day${left === 1 ? '' : 's'} left.`) : '.'}</Bot>
                        )}
                        {pledge && pledge.waiting_claim
                            ? <Bot>You already told the Treasurer you paid {fmtMoney(pledge.currency_code, pledge.waiting_claim.amount)} — it is waiting for confirmation.</Bot>
                            : <Bot delay={0.06}>When you have paid, tell the Treasurer here — they confirm it once the money is in the account.</Bot>}
                        {!(pledge && pledge.waiting_claim) && (
                            <div className="flex gap-2 enter" style={{ animationDelay: '.1s' }}>
                                <button type="button" onClick={() => setPaying(true)} className="btn-primary !bg-green-700 !min-h-[46px]">I have paid</button>
                                <Link to="/" className="btn-secondary !min-h-[46px]">Later</Link>
                            </div>
                        )}
                    </>
                )}

                {paying && (
                    <div className="card !p-3.5 enter !rounded-[6px_22px_22px_22px]">
                        <div className="font-extrabold mb-2" style={{ color: 'var(--cms-text-primary)' }}>I have paid</div>
                        <div className="grid grid-cols-2 gap-2.5">
                            <div><label className="label" htmlFor="c-amt">Amount ({sent ? chosenCode : (pledge && pledge.currency_code)})</label><input id="c-amt" type="number" min="0.01" step="0.01" max={owed} className="input" value={claim.amount} onChange={(e) => setClaim({ ...claim, amount: e.target.value })} /></div>
                            <div><label className="label" htmlFor="c-date">Date paid</label><input id="c-date" type="date" className="input" max={new Date().toISOString().slice(0, 10)} value={claim.paid_date} onChange={(e) => setClaim({ ...claim, paid_date: e.target.value })} /></div>
                            <div><label className="label" htmlFor="c-how">How</label><select id="c-how" className="input" value={claim.method} onChange={(e) => setClaim({ ...claim, method: e.target.value })}>{PAY_METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                            <div><label className="label" htmlFor="c-ref">Transaction no.</label><input id="c-ref" className="input" maxLength={120} value={claim.payment_reference} onChange={(e) => setClaim({ ...claim, payment_reference: e.target.value })} placeholder="e.g. MTN ID" /></div>
                        </div>
                        <div className="flex gap-2 mt-3">
                            <button type="button" disabled={sending || !(Number(claim.amount) > 0)} onClick={sendClaim} className="btn-primary !bg-green-700 flex-1 !min-h-[48px]">{sending ? 'Sending…' : 'Tell the Treasurer'}</button>
                            <button type="button" onClick={() => setPaying(false)} className="btn-secondary !min-h-[48px]">Cancel</button>
                        </div>
                    </div>
                )}

                {claimed && (
                    <>
                        <Me>I paid {fmtMoney(sent ? chosenCode : pledge && pledge.currency_code, claim.amount)}</Me>
                        <Bot>Thank you — the Treasurer has been told. You will get an alert when it is confirmed.</Bot>
                        <Link to="/" className="btn-secondary self-start">Back home</Link>
                    </>
                )}

                {error && <div className="bubble enter" style={{ borderColor: 'var(--cms-negative)', color: 'var(--cms-negative)' }}>{error}</div>}
                <div ref={endRef} />
            </div>

            {canPledge && amount === null && (
                <div className="sticky bottom-0 flex gap-2 items-center px-3 pt-2.5 pb-3 md:pb-3" style={{ background: 'var(--cms-surface)', borderTop: '1px solid var(--cms-border)' }}>
                    <label htmlFor="pledge-typed" className="sr-only">Type an amount</label>
                    <input id="pledge-typed" inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') applyTyped(); }}
                        placeholder={`Type an amount${share ? `, e.g. ${share}` : ''}`} className="input !rounded-full !min-h-[48px] flex-1" />
                    <button type="button" onClick={applyTyped} aria-label="Use this amount" className="btn-primary !w-12 !min-h-[48px] !p-0"><PaperAirplaneIcon className="w-5 h-5" /></button>
                </div>
            )}
        </div>
        </div>
    );
};

export default PledgeChatPage;
