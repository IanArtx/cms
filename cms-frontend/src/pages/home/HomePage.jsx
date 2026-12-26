// ============================================================
// HOME (v1.96.0) — the approved redesign of 22 Dec 2026.
//
//   • "My stake" (the dark hero card) only for people who hold shares
//     — Directors who are shareholders too; others open on what is
//     waiting for them (decided 22 Dec 2026).
//   • Tiles by meaning: I owe (amber), my credit (teal), savings (blue).
//   • This month's call with a one-tap Pledge (the pledge rules are the
//     server's, unchanged).
//   • Waiting for you (hooks/useTodo), my money in and out.
//   • Company today — Directors and the Treasury (FINANCE_VIEW_ALL), with
//     the full company dashboard one tap away (/company).
// Phones: one column. Wider screens: the same cards in a grid.
// ============================================================

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ExclamationCircleIcon, PlusIcon, WalletIcon, ArrowDownIcon, ArrowRightIcon, MoonIcon, SunIcon, BuildingLibraryIcon,
} from '@heroicons/react/24/outline';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { accountsAPI } from '../../api/endpoints';
import useMyStanding from '../../hooks/useMyStanding';
import useTodo from '../../hooks/useTodo';
import PageHeader from '../../components/common/PageHeader'; // v1.100.1
import QuickAddSheet from '../../components/layout/QuickAddSheet';
import {
    fmtMoney, fmtShort, daysUntil, shortDate, Ring, SectionHead, TINT_CHIP, TINT_DELTA,
} from '../../components/home/homeKit';

const greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

const HomePage = () => {
    const { user, hasFinancialAccess, hasRole } = useAuth();
    const { isDark, toggle } = useTheme();
    const me = useMyStanding({ ledgerLimit: 4 });
    const todo = useTodo();
    const [accounts, setAccounts] = useState(null);
    const [quick, setQuick] = useState(false);
    const seesCompany = hasFinancialAccess('FINANCE_VIEW_ALL') || hasRole('Director');

    useEffect(() => {
        if (!seesCompany) return;
        accountsAPI.getSummary().then((r) => setAccounts(r.data.data || [])).catch(() => setAccounts([]));
    }, [seesCompany]);

    const goals = (me.capital && me.capital.goals) || [];
    // the call to show: the first open one I can still pledge into, else the primary goal's
    const callGoal = goals.find((g) => g.current_call && g.current_call.can_pledge)
        || goals.find((g) => g.goal_type === 'PRIMARY' && g.current_call) || null;
    const call = callGoal && callGoal.current_call;
    const oweEntries = Object.entries(me.owe || {}).filter(([, n]) => n > 0.004);
    const savings = (me.savings || []).filter((s) => Number(s.principal_balance) > 0);
    const name = (me.profile && me.profile.first_name) || (user && user.first_name) || '';
    const initials = `${(user && user.first_name || '?')[0]}${(user && user.last_name || '')[0] || ''}`;

    return (
        <div>
            {/* Computers: the header band of every page. Phones: the greeting. */}
            <div className="hidden md:block">
                <PageHeader title={`${greeting()}, ${name}`} subtitle="Your position, what is waiting for you and the company today"
                    actions={<button type="button" onClick={() => setQuick(true)} className="btn-primary"><PlusIcon className="w-4 h-4" />Quick add</button>} />
            </div>
            <div className="flex items-center gap-3 mb-4 md:hidden">
                <Link to="/menu" className="ava w-11 h-11" aria-label="Menu and profile">{initials}</Link>
                <div className="flex-1 min-w-0">
                    <div className="text-[13px]" style={{ color: 'var(--cms-text-secondary)' }}>{greeting()},</div>
                    <h1 className="m-0 text-xl font-extrabold" style={{ color: 'var(--cms-text-primary)' }}>{name}</h1>
                </div>
                <button type="button" onClick={toggle} className="btn-secondary !w-11 !min-h-[44px] !p-0" aria-label={isDark ? 'Switch to light' : 'Switch to dark'}>
                    {isDark ? <SunIcon className="w-5 h-5" /> : <MoonIcon className="w-5 h-5" />}
                </button>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
                {/* My stake — shareholders only */}
                {me.isShareholder && (
                    <Link to="/standing" className="hero enter press block md:col-span-2">
                        <div className="flex justify-between items-center gap-2 flex-wrap">
                            <span className="hero-soft text-[13px] font-semibold">My stake in the company</span>
                            <span className="delta" style={{ background: 'var(--hero-mint-soft)', color: 'var(--hero-mint)' }}>{me.percentage.toLocaleString('en-GB', { maximumFractionDigits: 2 })}% of the shares</span>
                        </div>
                        <div className="num text-[36px] md:text-[34px] font-extrabold mt-1.5 leading-tight">{fmtMoney(me.valueCode, me.value, { decimals: 0 })}</div>
                        <div className="hero-soft text-[13px]">
                            {me.shares.toLocaleString('en-GB')} shares{me.pricePerShare ? ` · ${fmtMoney(me.valueCode, me.pricePerShare)} a share` : ''}
                            {me.valueOther.length > 0 && ` · ≈ ${me.valueOther.map((o) => fmtShort(o.currency_code, o.amount)).join(' · ')}`}
                        </div>
                        <div className="flex items-center gap-1.5 mt-4 text-[13px] font-semibold" style={{ color: 'var(--hero-link)' }}>My standing and statement <ArrowRightIcon className="w-4 h-4" /></div>
                    </Link>
                )}

                {/* This month's call */}
                {call && (
                    <div className={`card card-call enter enter-1 !p-4 md:!p-5 ${me.isShareholder ? '' : 'md:col-span-2'}`}>
                        <div className="flex justify-between items-center gap-2">
                            <span className="cap" style={{ color: 'var(--cms-primary-text)' }}>{call.period} call · {callGoal.title}</span>
                            {call.pay_by && <span className="delta delta-blue">{Math.max(0, daysUntil(call.pay_by))} days left</span>}
                        </div>
                        <div className="flex items-center gap-3.5 mt-3">
                            <Ring pct={call.percent} size={64} />
                            <div className="text-[15px] leading-snug" style={{ color: 'var(--cms-text-primary)' }}>
                                {call.my_pledge
                                    ? <>You pledged <strong>{fmtMoney(call.my_pledge.currency_code, call.my_pledge.pledged_amount)}</strong>; paid {fmtMoney(call.my_pledge.currency_code, call.my_pledge.amount_settled)}.</>
                                    : call.can_pledge
                                        ? <>Your equal share is <strong>{fmtMoney(callGoal.currency_code, call.baseline)}</strong>. You haven't pledged yet.</>
                                        : <>This month is {Math.round(call.percent)}% met.</>}
                                <div className="text-xs mt-0.5" style={{ color: 'var(--cms-text-secondary)' }}>
                                    {fmtMoney(callGoal.currency_code, call.settled)} of {fmtMoney(callGoal.currency_code, call.monthly_target)} · {call.paid_in_full} of {call.members} members paid
                                </div>
                            </div>
                        </div>
                        {call.can_pledge && !call.my_pledge && (
                            <div className="flex gap-2 mt-3.5">
                                <Link to={`/capital-goals/pledge/${call.id}?amount=${call.baseline || ''}`} className="btn-primary flex-1 !min-h-[48px] !text-[15px]">Pledge {fmtMoney(callGoal.currency_code, call.baseline)}</Link>
                                <Link to={`/capital-goals/pledge/${call.id}`} className="btn-secondary !min-h-[48px]">Other</Link>
                            </div>
                        )}
                        {!(call.can_pledge && !call.my_pledge) && (
                            <Link to="/capital-goals" className="btn-secondary w-full mt-3.5">Open capital goals</Link>
                        )}
                    </div>
                )}
            </div>

            {/* Tiles by meaning */}
            {(me.isShareholder || oweEntries.length > 0 || savings.length > 0) && (
                <div className="grid grid-cols-3 gap-2.5 md:gap-4 mt-3.5 md:mt-4">
                    <Link to="/standing" className={`tile ${oweEntries.length ? 'tile-warn' : ''} enter enter-1 press`}>
                        <span className="ichip ichip-warn"><ExclamationCircleIcon className="w-[18px] h-[18px]" /></span>
                        <span className="text-xs mt-2" style={{ color: 'var(--cms-text-secondary)' }}>I owe</span>
                        <span className="num text-[19px] md:text-2xl font-extrabold">{oweEntries.length ? oweEntries.map(([c, n]) => fmtShort(c, n)).join(' + ') : 'Nothing'}</span>
                        {oweEntries.length > 0
                            ? <span className="delta delta-warn mt-1">{me.oweItems.length + me.openFines.length} open</span>
                            : <span className="delta delta-up mt-1">✓ up to date</span>}
                    </Link>
                    <Link to="/standing" className="tile tile-teal enter enter-2 press">
                        <span className="ichip ichip-teal"><PlusIcon className="w-[18px] h-[18px]" /></span>
                        <span className="text-xs mt-2" style={{ color: 'var(--cms-text-secondary)' }}>My credit</span>
                        <span className="num text-[19px] md:text-2xl font-extrabold">{fmtShort(me.creditCode, me.credit)}</span>
                        <span className="delta delta-up mt-1">towards shares</span>
                    </Link>
                    <Link to="/savings" className="tile tile-blue enter enter-3 press">
                        <span className="ichip ichip-blue"><WalletIcon className="w-[18px] h-[18px]" /></span>
                        <span className="text-xs mt-2" style={{ color: 'var(--cms-text-secondary)' }}>Savings</span>
                        <span className="num text-[19px] md:text-2xl font-extrabold">{savings.length ? fmtShort(savings[0].currency_code, savings[0].principal_balance) : '—'}</span>
                        <span className="delta delta-blue mt-1">{savings.length > 1 ? `+ ${savings.slice(1).map((s) => fmtShort(s.currency_code, s.principal_balance)).join(' + ')}` : 'my savings'}</span>
                    </Link>
                </div>
            )}

            <div className="md:grid md:grid-cols-3 md:gap-4">
                {/* Waiting for you */}
                <section className="md:col-span-1">
                    <SectionHead title="Waiting for you" to="/todo" linkLabel={todo.count ? `All ${todo.count}` : ''} />
                    <div className="list-card enter enter-2">
                        {todo.loading && <div className="list-row text-sm" style={{ color: 'var(--cms-text-muted)' }}>Loading…</div>}
                        {!todo.loading && todo.items.length === 0 && (
                            <div className="list-row"><span className="ichip ichip-ok">✓</span><span className="text-sm font-semibold">Nothing is waiting for you.</span></div>
                        )}
                        {todo.items.slice(0, 3).map((t) => (
                            <Link key={t.key} to={t.to} className="list-row press">
                                <span className={`ichip ${TINT_CHIP[t.tint] || 'ichip-blue'}`}>•</span>
                                <span className="flex-1 min-w-0"><span className="block text-sm font-bold truncate">{t.title}</span><span className="block text-xs truncate" style={{ color: 'var(--cms-text-secondary)' }}>{t.sub}</span></span>
                                <span className={`delta ${TINT_DELTA[t.tint] || 'delta-blue'}`}>{t.action}</span>
                            </Link>
                        ))}
                    </div>
                </section>

                {/* My money in and out */}
                <section className="md:col-span-1">
                    <SectionHead title="My money in and out" to="/standing" linkLabel="Statement" />
                    <div className="list-card enter enter-3">
                        {(me.ledger || []).length === 0 && !me.loading && <div className="list-row text-sm" style={{ color: 'var(--cms-text-muted)' }}>No payments yet.</div>}
                        {(me.ledger || []).slice(0, 3).map((l, i) => (
                            <div key={`${l.referenceCode}-${i}`} className="list-row">
                                <span className="ichip ichip-ok"><ArrowDownIcon className="w-4 h-4" /></span>
                                <span className="flex-1 min-w-0"><span className="block text-sm font-semibold truncate">{l.description}</span><span className="block text-xs truncate" style={{ color: 'var(--cms-text-secondary)' }}>{shortDate(l.paymentDate)} · {l.referenceCode}</span></span>
                                <span className="num text-sm font-extrabold" style={{ color: 'var(--cms-positive)' }}>+{fmtMoney(l.currencyCode, l.amount)}</span>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Company today — Directors and the Treasury */}
                {seesCompany && (
                    <section className="md:col-span-1">
                        <SectionHead title="Company today" to="/company" linkLabel="Full dashboard" />
                        <div className="card enter enter-4 !p-4">
                            <div className="grid grid-cols-2 gap-2.5">
                                {(accounts || []).slice(0, 4).map((a) => (
                                    <Link key={a.id || a.name} to="/accounts" className="rounded-2xl p-3 press" style={{ background: 'var(--cms-surface-2)', border: '1px solid var(--cms-border)' }}>
                                        <div className="text-[11px] truncate" style={{ color: 'var(--cms-text-muted)' }}>{a.name}</div>
                                        <div className="num font-extrabold text-[17px]" style={{ color: 'var(--cms-text-primary)' }}>{fmtShort(a.currency_code, a.current_balance)}</div>
                                    </Link>
                                ))}
                                {accounts && accounts.length === 0 && <div className="text-sm col-span-2" style={{ color: 'var(--cms-text-muted)' }}>No account figures for your role.</div>}
                            </div>
                            <Link to="/company" className="btn-secondary w-full mt-3"><BuildingLibraryIcon className="w-4 h-4" />Open the company dashboard</Link>
                        </div>
                    </section>
                )}
            </div>

            <QuickAddSheet open={quick} onClose={() => setQuick(false)} />
        </div>
    );
};

export default HomePage;
