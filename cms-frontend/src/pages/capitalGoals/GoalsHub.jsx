// ============================================================
// GOALS AT A GLANCE (v1.96.0) — the first tab of Capital goals.
// One card per goal: a progress ring, this month's call, my part, and
// one tap to pledge or pay (the conversation, PledgeChatPage) or to
// open the goal. Switch: Active · I owe · All. Same data as before
// (/capital-goals/overview).
// ============================================================

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRightIcon, InformationCircleIcon } from '@heroicons/react/24/outline';
import { fmtMoney, daysUntil, Ring } from '../../components/home/homeKit';
import { periodLabel } from './capitalGoalUi';

const GoalsHub = ({ overview }) => {
    const [seg, setSeg] = useState('active');
    const goals = (overview && overview.goals) || [];
    const owed = (overview && overview.me && overview.me.owed) || [];
    const owesOn = (g) => owed.filter((o) => o.goal_id === g.id);
    const active = goals.filter((g) => !g.period_ended && !g.target_reached);
    const shown = seg === 'mine' ? goals.filter((g) => owesOn(g).length) : seg === 'active' ? active : goals;

    return (
        <div>
            <div className="seg mb-4 max-w-md" role="tablist" aria-label="Which goals">
                {[['active', `Active (${active.length})`], ['mine', `I owe (${goals.filter((g) => owesOn(g).length).length})`], ['all', `All (${goals.length})`]].map(([k, l]) => (
                    <button key={k} type="button" role="tab" aria-selected={seg === k} className={seg === k ? 'on' : ''} onClick={() => setSeg(k)}>{l}</button>
                ))}
            </div>

            {shown.length === 0 && (
                <div className="tile tile-ok !flex-row items-center !gap-3"><span className="ichip ichip-ok">✓</span><span className="text-sm font-bold">{seg === 'mine' ? 'You owe nothing on any goal.' : 'No goals here.'}</span></div>
            )}

            <div className="grid gap-3 md:gap-4 md:grid-cols-2 xl:grid-cols-3">
                {shown.map((g, i) => {
                    const c = g.current_call;
                    const mine = owesOn(g);
                    const color = g.target_reached ? '#16a34a' : g.goal_type === 'PRIMARY' ? '#2563eb' : '#0d9488';
                    const tint = mine.length ? (mine.some((o) => o.overdue) ? 'tile-red' : 'tile-warn') : c && c.can_pledge ? 'tile-blue' : '';
                    const left = c && c.pay_by ? daysUntil(c.pay_by) : null;
                    return (
                        <div key={g.id} className={`tile ${tint} enter`} style={{ animationDelay: `${Math.min(i, 6) * 0.05}s` }}>
                            <Link to={`/capital-goals/${g.id}`} className="flex items-center gap-3.5 press">
                                <Ring pct={g.target_reached ? 100 : g.percent_of_target} size={62} color={color} />
                                <span className="flex-1 min-w-0">
                                    <span className="block text-base font-extrabold truncate" style={{ color: 'var(--cms-text-primary)' }}>{g.title}</span>
                                    <span className="block text-xs" style={{ color: 'var(--cms-text-secondary)' }}>
                                        {g.goal_type === 'PRIMARY' ? 'Primary' : 'Secondary'} · {fmtMoney(g.currency_code, g.total_collected, { decimals: 0 })} of {fmtMoney(g.currency_code, g.target_amount, { decimals: 0 })}
                                    </span>
                                </span>
                                <ChevronRightIcon className="w-5 h-5" style={{ color: 'var(--cms-text-muted)' }} />
                            </Link>
                            <div className="flex flex-wrap items-center gap-2 mt-3">
                                {g.target_reached && <span className="delta delta-up">✓ Reached</span>}
                                {!g.target_reached && c && <span className="delta delta-blue">{periodLabel(c.period)} · {c.iteration === 2 ? 'round 2' : 'round 1'}{left !== null && left >= 0 ? ` · ${left}d left` : ''}</span>}
                                {mine.map((o) => <span key={o.pledge_id} className={`delta ${o.overdue ? 'delta-down' : 'delta-warn'}`}>You owe {fmtMoney(o.currency_code, o.owed)}</span>)}
                                {!mine.length && g.my_paid > 0 && <span className="text-xs" style={{ color: 'var(--cms-text-secondary)' }}>You paid {fmtMoney(g.currency_code, g.my_paid)}</span>}
                            </div>
                            {(mine.length > 0 || (c && c.can_pledge && !c.my_pledge)) && (
                                <div className="flex gap-2 mt-3">
                                    {mine.length > 0
                                        ? <Link to={`/capital-goals/pledge/${mine[0].monthly_call_id}`} className="btn-primary flex-1 !min-h-[44px]">Pay {fmtMoney(mine[0].currency_code, mine[0].owed)}</Link>
                                        : <Link to={`/capital-goals/pledge/${c.id}?amount=${c.baseline || ''}`} className="btn-primary flex-1 !min-h-[44px]">Pledge {c.baseline ? fmtMoney(g.currency_code, c.baseline) : ''}</Link>}
                                    <Link to={`/capital-goals/${g.id}`} className="btn-secondary !min-h-[44px]">Open</Link>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {overview && (
                <div className="card !p-3.5 mt-4 flex gap-3 items-start" style={{ boxShadow: 'var(--cms-e1)' }}>
                    <span className="ichip ichip-blue"><InformationCircleIcon className="w-5 h-5" /></span>
                    <span className="text-[13px]" style={{ color: 'var(--cms-text-secondary)' }}>
                        <strong style={{ color: 'var(--cms-text-primary)' }}>The rules in one line:</strong> pledge your equal share by the deadline; anything above it is held for round 2;
                        {overview.fines.enabled === false || (overview.goals.length > 0 && overview.goals.every((g) => g.fines_on === false))
                            ? ' no late fines are charged.'
                            : ` a late payment is fined ${overview.fines.within_grace_pct}% up to ${overview.grace_days} days late, then ${overview.fines.after_grace_pct}%${overview.goals.some((g) => g.fines_on === false) ? ' (not on goals with fines off)' : ''}.`}
                    </span>
                </div>
            )}
        </div>
    );
};

export default GoalsHub;
