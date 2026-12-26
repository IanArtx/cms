// ============================================================
// MY STANDING (v1.96.0) — /standing
// "to see one's standings in the company including their relevant
// portfolio information and arrears or credit and transactions"
// (22 Dec 2026). Everything is the member's own, read through
// hooks/useMyStanding. The full portfolio page (/portfolio) and the
// share-capital statement stay as they were, one tap away.
// ============================================================

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeftIcon, ExclamationCircleIcon, ArrowDownIcon, Squares2X2Icon, XMarkIcon } from '@heroicons/react/24/outline';
import useMyStanding from '../../hooks/useMyStanding';
import { fmtMoney, fmtShort, shortDate, daysUntil, SectionHead } from '../../components/home/homeKit';
import PageHeader from '../../components/common/PageHeader'; // v1.100.1

const FILTERS = [['all', 'All'], ['paid', 'Payments'], ['shares', 'Shares'], ['fines', 'Fines']];

const StandingPage = () => {
    const navigate = useNavigate();
    const me = useMyStanding({ ledgerLimit: 60 });
    const [f, setF] = useState('all');

    const oweEntries = Object.entries(me.owe || {}).filter(([, n]) => n > 0.004);
    const sameCode = me.valueCode && oweEntries.every(([c]) => c === me.valueCode) && (!me.credit || me.creditCode === me.valueCode);
    const owedSame = oweEntries.reduce((s, [, n]) => s + n, 0);
    const net = sameCode ? me.value + Number(me.credit || 0) - owedSame : null;
    const savings = (me.savings || []).filter((s) => Number(s.principal_balance) > 0);

    const rows = useMemo(() => {
        const out = [];
        (me.ledger || []).forEach((l, i) => out.push({ k: 'paid', key: `p${i}`, date: l.paymentDate, title: l.description, sub: `${shortDate(l.paymentDate)} · ${l.referenceCode}`, amt: `+${fmtMoney(l.currencyCode, l.amount)}`, tone: 'in' }));
        (me.allotments || []).forEach((a) => out.push({ k: 'shares', key: `a${a.id}`, date: a.allotment_date, title: `${a.shares} shares allotted`, sub: `${shortDate(a.allotment_date)} · at ${fmtMoney(a.currency_code, a.issue_price)}${a.reversed_at ? ' · reversed' : ''}`, amt: `+${a.shares} shares`, tone: a.reversed_at ? 'void' : 'in' }));
        (me.fines || []).forEach((x) => out.push({
            k: 'fines', key: `f${x.id}`, date: x.created_at, title: `Fine — ${x.description || x.reason}`,
            sub: `${shortDate(x.created_at)} · ${x.status === 'WAIVED' ? `pardoned${x.waived_by_name ? ` by ${x.waived_by_name}` : ''}` : x.status.toLowerCase().replace(/_/g, ' ')}`,
            amt: fmtMoney(x.currency_code, x.amount), tone: x.status === 'WAIVED' ? 'void' : x.status === 'PAID' ? 'out' : 'owe',
        }));
        return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    }, [me.ledger, me.allotments, me.fines]);
    const shown = rows.filter((r) => f === 'all' || r.k === f);
    const tone = (t) => ({ in: 'var(--cms-positive)', out: 'var(--cms-text-primary)', owe: 'var(--cms-warn)', void: 'var(--cms-text-muted)' }[t]);
    if (me.loading) return <div className="max-w-[900px] mx-auto"><div className="hero opacity-60 h-40" aria-busy="true" /></div>;

    return (
        <div className="slidein">
            <div className="hidden md:block">
                <PageHeader title="My standing" subtitle="What you hold, what you owe and what you paid" actions={<Link to="/portfolio" className="btn-secondary"><Squares2X2Icon className="w-4 h-4" />Full portfolio</Link>} />
            </div>
            <div className="flex items-center gap-2 mb-3 md:hidden">
                <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="btn-secondary !w-11 !min-h-[44px] !p-0"><ChevronLeftIcon className="w-5 h-5" /></button>
                <h1 className="m-0 text-xl font-extrabold flex-1" style={{ color: 'var(--cms-text-primary)' }}>My standing</h1>
                <Link to="/portfolio" className="btn-secondary !min-h-[40px] text-[13px]"><Squares2X2Icon className="w-4 h-4" />Full portfolio</Link>
            </div>

            <div className="hero enter">
                <div className="hero-soft text-[13px] font-semibold">{net !== null ? 'Net position with the company' : 'My shares are worth'}</div>
                <div className="num text-[34px] md:text-[34px] font-extrabold mt-1 leading-tight">{fmtMoney(me.valueCode, net !== null ? net : me.value, { decimals: 2 })}</div>
                <div className="hero-soft text-xs">
                    Shares {fmtMoney(me.valueCode, me.value)}
                    {me.credit > 0 && ` + credit ${fmtMoney(me.creditCode, me.credit)}`}
                    {oweEntries.map(([c, n]) => ` − owed ${fmtMoney(c, n)}`).join('')}
                </div>
                {net !== null && net > 0 && (
                    <div className="flex gap-1 h-2.5 mt-3.5">
                        <div className="rounded-full" style={{ flex: Math.max(me.value, 1), background: '#60a5fa' }} />
                        {me.credit > 0 && <div className="rounded-full" style={{ flex: Math.max(me.credit, net * 0.03), background: '#2dd4bf' }} />}
                        {owedSame > 0 && <div className="rounded-full" style={{ flex: Math.max(owedSame, net * 0.03), background: '#fbbf24' }} />}
                    </div>
                )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-4 mt-3 md:mt-4">
                <div className="tile tile-blue enter enter-1"><span className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>Shares held</span><span className="num text-[22px] font-extrabold">{me.shares.toLocaleString('en-GB')}</span><span className="delta delta-blue">{me.percentage.toLocaleString('en-GB', { maximumFractionDigits: 2 })}% of the company</span></div>
                <div className="tile enter enter-1"><span className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>Paid in, all time</span><span className="num text-[22px] font-extrabold">{(me.contributions || []).length ? me.contributions.map((c) => fmtShort(c.currency_code, c.amount)).join(' + ') : '—'}</span><span className="text-xs" style={{ color: 'var(--cms-text-muted)' }}>contributions</span></div>
                <div className="tile tile-teal enter enter-2"><span className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>Credit towards shares</span><span className="num text-[22px] font-extrabold">{fmtMoney(me.creditCode, me.credit)}</span><span className="delta delta-up">becomes shares</span></div>
                <Link to="/savings" className="tile enter enter-2 press"><span className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>Savings</span><span className="num text-[22px] font-extrabold">{savings.length ? fmtShort(savings[0].currency_code, savings[0].principal_balance) : '—'}</span><span className="text-xs" style={{ color: 'var(--cms-text-muted)' }}>{savings.length > 1 ? savings.slice(1).map((s) => fmtShort(s.currency_code, s.principal_balance)).join(' + ') : 'open savings'}</span></Link>
            </div>

            <SectionHead title="What I owe" />
            {me.oweItems.length === 0 && me.openFines.length === 0 && (
                <div className="tile tile-ok !flex-row items-center !gap-3"><span className="ichip ichip-ok">✓</span><span className="font-bold text-sm">You owe nothing. Thank you.</span></div>
            )}
            <div className="flex flex-col gap-2.5">
                {me.oweItems.map((o) => {
                    const left = daysUntil(o.pay_by || o.deadline);
                    return (
                        <div key={o.pledge_id} className={`tile ${o.overdue ? 'tile-red' : 'tile-warn'} enter !flex-row items-center !gap-3`}>
                            <span className={`ichip ${o.overdue ? 'ichip-red' : 'ichip-warn'}`}><ExclamationCircleIcon className="w-[18px] h-[18px]" /></span>
                            <span className="flex-1 min-w-0">
                                <span className="block font-extrabold text-sm">{o.period} call — {o.goal_title}</span>
                                <span className="block text-xs" style={{ color: o.overdue ? 'var(--cms-negative)' : 'var(--cms-on-warn)' }}>
                                    {fmtMoney(o.currency_code, o.owed)} left · {o.overdue ? 'past the deadline' : `${left} day${left === 1 ? '' : 's'} left`}{o.higher_fine_from ? ` · higher fine from ${shortDate(o.higher_fine_from)}` : ''}
                                </span>
                            </span>
                            <Link to={`/capital-goals/pledge/${o.monthly_call_id}`} className="btn-primary !min-h-[44px]">Pay</Link>
                        </div>
                    );
                })}
                {me.openFines.map((x) => (
                    <div key={x.id} className="tile tile-warn !flex-row items-center !gap-3">
                        <span className="ichip ichip-warn">!</span>
                        <span className="flex-1 min-w-0"><span className="block font-extrabold text-sm">Fine — {x.description || x.reason}</span><span className="block text-xs" style={{ color: 'var(--cms-on-warn)' }}>{fmtMoney(x.currency_code, x.amount)} · {x.reference_code}</span></span>
                        <Link to="/fines" className="btn-secondary !min-h-[44px]">Open</Link>
                    </div>
                ))}
            </div>

            <SectionHead title="Transactions" right={<span className="text-xs" style={{ color: 'var(--cms-text-muted)' }}>{shown.length} shown</span>} />
            <div className="flex gap-2 overflow-x-auto scrollbar-hidden mb-3" role="tablist">
                {FILTERS.map(([k, l]) => (
                    <button key={k} type="button" role="tab" aria-selected={f === k} onClick={() => setF(k)} className={`pill ${f === k ? 'pill-on' : ''}`}>{l}</button>
                ))}
            </div>
            <div className="list-card">
                {shown.length === 0 && <div className="list-row text-sm" style={{ color: 'var(--cms-text-muted)' }}>{me.loading ? 'Loading…' : 'Nothing here yet.'}</div>}
                {shown.map((r) => (
                    <div key={r.key} className="list-row">
                        <span className={`ichip ${r.tone === 'in' ? 'ichip-ok' : r.tone === 'owe' ? 'ichip-warn' : r.tone === 'void' ? 'ichip-blue' : 'ichip-blue'}`}>
                            {r.tone === 'void' ? <XMarkIcon className="w-4 h-4" /> : <ArrowDownIcon className="w-4 h-4" />}
                        </span>
                        <span className="flex-1 min-w-0"><span className="block text-sm font-semibold truncate">{r.title}</span><span className="block text-xs truncate" style={{ color: 'var(--cms-text-secondary)' }}>{r.sub}</span></span>
                        <span className="num text-sm font-extrabold whitespace-nowrap" style={{ color: tone(r.tone), textDecoration: r.tone === 'void' ? 'line-through' : 'none' }}>{r.amt}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default StandingPage;
