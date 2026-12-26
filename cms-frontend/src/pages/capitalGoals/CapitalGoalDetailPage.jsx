// ============================================================
// CAPITAL GOAL DETAIL PAGE
// One fundraising goal: target vs actual stats, the expected-vs-
// actual dual-line chart (cumulative, month by month), and Edit/
// Cancel/Mark Completed actions. v1.29.0, Section 4.33.
//
// v1.78.0 — tabs (kept in the address, ?tab=…):
//   Summary     the figures that matter: progress, this month, pace and
//               forecast, participation, pledge statistics, my part,
//               top contributors and the chart
//   Months      month by month: expected vs collected, and each call
//   Pledgers    every member BY NAME with what they pledged and paid
//               (requested: "make the names of the pledgers shown")
//   Investment  secondary goals: the investment the goal raises money
//               for, and the guided Move → Invest steps
//   Activity    what happened, newest first
// v1.90.0:
//   Contributions  the goal's own contributions — each contribution
//               belongs to one goal; what paid a pledge and what came
//               in without one; move / add (Treasurer, Assist. Treasurer)
//   Pledgers    now also shows "Without a pledge" and pardoned amounts
// ============================================================

import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { fmtMoney, Ring } from '../../components/home/homeKit'; // v1.96.0
import { capitalGoalsAPI, capitalGoalCallsAPI, accountsAPI } from '../../api/endpoints';
import { formatDate, formatDateTime, getErrorMessage } from '../../utils/helpers';
import PageHeader from '../../components/common/PageHeader';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import ErrorMessage from '../../components/common/ErrorMessage';
import StatusBadge from '../../components/common/StatusBadge';
import { useAuth } from '../../contexts/AuthContext';
import { useConfirm } from '../../contexts/ConfirmContext';
import { compactNumber, useChartTheme } from '../../hooks/useChartTheme';
import GroupBy, { useGrouping } from '../../components/charts/GroupBy'; // v1.88.0
import { groupSeries, MONTHLY_ONLY } from '../../utils/timeGrouping'; // v1.88.0
import { useTabParam } from '../../hooks/useTabParam';
import {
    GoalCard, PledgeModal, pledgeTargetFor, money, pct, periodLabel, StatTile, ProgressBar, MemberStatus,
} from './capitalGoalUi';
import GoalInvestmentPanel from './GoalInvestmentPanel';
import { CancelGoalModal, EditGoalModal, GoalChanges } from './GoalChanges'; // v1.98.0
import LifecycleReportCard from '../../components/documents/LifecycleReportCard'; // v1.98.2
import {
    PencilIcon, XMarkIcon, FlagIcon, TrophyIcon, BoltIcon, HandRaisedIcon, UsersIcon, ChartBarIcon,
    ClockIcon, BanknotesIcon, ArrowsRightLeftIcon, BriefcaseIcon, ExclamationTriangleIcon, CheckCircleIcon,
} from '@heroicons/react/24/outline';
import {
    LineChart, Line, XAxis, YAxis, CartesianGrid,
    Tooltip, ResponsiveContainer, Legend, BarChart, Bar,
} from 'recharts';

// ============================================================
// ACTIVATE CALL SCHEDULE MODAL (v1.48.0)
// Requested directly: "the capital calling system isn't active yet
// as planned... I would like that the capital system starts
// functioning immediately." A goal created before this feature
// existed (goal_type NULL — see schema.sql's comment on
// capital_goals.goal_type) was deliberately never retrofitted
// automatically, since its numbers/history shouldn't silently change
// shape. This is the explicit, one-time, opt-in action: turn this
// goal into a call-based one (or regenerate a call-based goal's
// missing schedule, if that's somehow all this is) starting now.
// ============================================================
const ActivateCallScheduleModal = ({ isOpen, onClose, onSuccess, goal }) => {
    const isLegacy = goal && goal.goal_type == null;
    const [form, setForm] = useState({ goal_type: 'PRIMARY', fiscal_year: '', call_deadline_day: '20', effective_from: '' });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [result, setResult] = useState(null);

    useEffect(() => {
        if (isOpen && goal) {
            setForm({
                goal_type: 'PRIMARY',
                fiscal_year: String(new Date(goal.start_date).getUTCFullYear()),
                call_deadline_day: '20',
                effective_from: '',
            });
            setResult(null);
            setError(null);
        }
    }, [isOpen, goal]);

    if (!isOpen || !goal) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            const res = await capitalGoalsAPI.activateCallSchedule(goal.id, {
                ...(isLegacy ? {
                    goal_type: form.goal_type,
                    fiscal_year: parseInt(form.fiscal_year),
                    call_deadline_day: parseInt(form.call_deadline_day),
                } : {}),
                effective_from: form.effective_from || undefined,
            });
            setResult(res.data);
            onSuccess();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white rounded-xl shadow-xl max-w-lg w-full p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">Activate Capital Calls</h2>
                    <p className="text-sm text-gray-400 mb-4">
                        {isLegacy
                            ? 'This goal was created before the capital call (pledge) system existed, so it never got a monthly schedule. This turns it into a call-based goal starting now — its target, currency and date range stay exactly as they are.'
                            : "This goal is call-based but has no monthly calls yet — this generates its schedule now."}
                    </p>
                    {error && (
                        <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>
                    )}
                    {result ? (
                        <div className="space-y-4">
                            <div className="rounded-lg bg-green-50 border border-green-100 p-3 text-sm text-green-800">
                                {result.message}
                            </div>
                            <div className="flex justify-end">
                                <button type="button" onClick={onClose} className="btn-primary">Done</button>
                            </div>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="space-y-4">
                            {isLegacy && (
                                <>
                                    <div>
                                        <label className="label">Goal Type *</label>
                                        <select className="input" value={form.goal_type}
                                            onChange={e => setForm(p => ({ ...p, goal_type: e.target.value }))} required>
                                            <option value="PRIMARY">Primary (the year's general capital goal)</option>
                                            <option value="SECONDARY">Secondary (an extra goal alongside the primary)</option>
                                        </select>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="label">Fiscal Year *</label>
                                            <input type="number" className="input" value={form.fiscal_year}
                                                onChange={e => setForm(p => ({ ...p, fiscal_year: e.target.value }))} required />
                                        </div>
                                        <div>
                                            <label className="label">Call Deadline Day *</label>
                                            <input type="number" className="input" min="1" max="28" value={form.call_deadline_day}
                                                onChange={e => setForm(p => ({ ...p, call_deadline_day: e.target.value }))} required />
                                            <p className="text-xs text-gray-400 mt-1">Day of each month iteration 1 closes on (1–28).</p>
                                        </div>
                                    </div>
                                </>
                            )}
                            <div>
                                <label className="label">Effective Date of Adoption</label>
                                <input type="date" className="input" value={form.effective_from}
                                    min={goal.start_date.slice(0, 10)}
                                    max={goal.end_date.slice(0, 10)}
                                    onChange={e => setForm(p => ({ ...p, effective_from: e.target.value }))} />
                                <p className="text-xs text-gray-400 mt-1">
                                    Optional — leave blank to make every month live. If pledging should only start
                                    partway through (adopting mid-year), set this to the 1st of that month. Earlier
                                    months are shown read-only using contributions already recorded — no pledging,
                                    no fines.
                                </p>
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
                                <button type="submit" disabled={loading} className="btn-primary">
                                    {loading ? 'Activating...' : 'Activate Now'}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};


// ============================================================
// SUMMARY TAB
// ============================================================
const Metric = ({ label, value, tone }) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
        <span className="text-xs text-gray-500">{label}</span>
        <span className={`text-sm font-semibold text-right ${
            tone === 'good' ? 'text-green-600' : tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-gray-900'
        }`}>{value}</span>
    </div>
);

const SummaryPanel = ({ goal, insights, glance, stats, onPledge, onTab }) => {
    const theme = useChartTheme();
    // v1.88.0 — a goal is set month by month, so it groups by months or years
    const [group, setGroup] = useGrouping('goal-cumulative', 'month', MONTHLY_ONLY);
    const cumulative = groupSeries(goal.months || [], { granularity: group, date: 'month', fields: { expected_cumulative: 'last', actual_cumulative: 'last' } });
    const { hasRole } = useAuth();
    const code = goal.currency_code;
    const ins = insights;
    const isCallBased = goal.goal_type != null;

    return (
        <div className="space-y-6">
            {/* Headline figures */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatTile label="Target" value={money(goal.target_amount, code)} icon={FlagIcon}
                    sub={`${formatDate(goal.start_date)} – ${formatDate(goal.end_date)}`} />
                <StatTile label="Collected so far" value={money(goal.total_collected, code)} icon={BanknotesIcon}
                    sub={`${pct(goal.percent_of_target)} of the target`} tone={goal.percent_of_target >= 100 ? 'good' : 'default'} />
                <StatTile label="Expected by now" value={money(goal.expected_to_date, code)} icon={ClockIcon}
                    sub={ins ? `${ins.gap_to_expected >= 0 ? 'ahead by' : 'behind by'} ${money(Math.abs(ins.gap_to_expected), code)}` : null}
                    tone={goal.status === 'ACTIVE' ? (goal.progress_status === 'BEHIND' ? 'bad' : 'good') : 'default'} />
                <StatTile label="Still to raise" value={money(ins ? ins.pace.remaining : Math.max(0, goal.target_amount - goal.total_collected), code)}
                    icon={ChartBarIcon}
                    sub={ins && ins.pace.remaining > 0 ? `${money(ins.pace.needed_per_month, code)} a month needed` : 'target reached'}
                    tone={ins && ins.pace.remaining <= 0 ? 'good' : 'default'} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* This month + me */}
                {glance ? (
                    <GoalCard goal={glance} onPledge={onPledge} isShareholder={hasRole('Shareholder')} />
                ) : (
                    <div className="card text-sm text-gray-400">
                        {goal.status === 'ACTIVE' ? 'Loading this month…' : `This goal is ${goal.status.toLowerCase()}.`}
                    </div>
                )}

                {/* Pace & forecast */}
                {ins && (
                    <div className="card">
                        <h3 className="section-title mb-2">Pace &amp; forecast</h3>
                        <div className={`rounded-lg px-3 py-2 mb-2 text-sm flex items-start gap-2 ${
                            ins.pace.on_pace ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'}`}>
                            {ins.pace.on_pace ? <CheckCircleIcon className="h-5 w-5 flex-shrink-0" /> : <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0" />}
                            <span>
                                {ins.pace.projected_finish === 'REACHED'
                                    ? 'The target has been reached.'
                                    : ins.pace.on_pace
                                        ? `At the current pace the target is reached by ${periodLabel(ins.pace.projected_finish)}.`
                                        : ins.pace.projected_finish
                                            ? `At the current pace the target would only be reached in ${periodLabel(ins.pace.projected_finish)} — after the goal ends (${periodLabel(ins.pace.last_month)}).`
                                            : 'Nothing collected yet, so no forecast is possible.'}
                            </span>
                        </div>
                        <div className="divide-y divide-gray-50">
                            <Metric label="Average collected per month so far" value={money(ins.pace.per_month, code)} />
                            <Metric label="Needed per remaining month" value={money(ins.pace.needed_per_month, code)}
                                tone={ins.pace.needed_per_month > ins.pace.per_month * 1.0001 ? 'warn' : 'good'} />
                            <Metric label="Expected total at the end, at this pace" value={money(ins.pace.projected_total_at_end, code)} />
                            <Metric label="Months" value={`${ins.months.elapsed} of ${ins.months.total} begun · ${ins.months.remaining} to come`} />
                            <Metric label="Months that met their target" value={`${ins.months.met_target} of ${ins.months.elapsed}`} />
                            <Metric label="Best month" value={ins.months.best ? `${periodLabel(ins.months.best.month)} — ${money(ins.months.best.amount, code)}` : '—'} />
                        </div>
                    </div>
                )}
            </div>

            {ins && isCallBased && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="card">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <h3 className="section-title">Participation</h3>
                            <button type="button" onClick={() => onTab('pledgers')} className="text-xs text-primary-700 hover:underline">See every member</button>
                        </div>
                        <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-bold text-gray-900">{pct(ins.participation.participation_pct)}</span>
                            <span className="text-xs text-gray-500">of shareholders have pledged</span>
                        </div>
                        <ProgressBar percent={ins.participation.participation_pct} tone="info" className="h-2 mt-2 mb-2" />
                        <div className="divide-y divide-gray-50">
                            <Metric label="Shareholders" value={ins.participation.members} />
                            <Metric label="Have pledged" value={ins.participation.pledgers} />
                            <Metric label="Have paid something" value={ins.participation.contributors} />
                            <Metric label="Not pledged yet" value={ins.participation.members_without_pledge}
                                tone={ins.participation.members_without_pledge ? 'warn' : 'good'} />
                            <Metric label="Overdue on a pledge" value={ins.participation.members_overdue}
                                tone={ins.participation.members_overdue ? 'bad' : 'good'} />
                        </div>
                    </div>
                    <div className="card">
                        <h3 className="section-title mb-2">Pledges &amp; payments</h3>
                        <div className="divide-y divide-gray-50">
                            <Metric label="Pledges made" value={`${ins.pledges.count}${ins.pledges.rejected ? ` (+${ins.pledges.rejected} rejected)` : ''}`} />
                            <Metric label="Total pledged" value={money(ins.pledges.total_pledged, code)} />
                            <Metric label="Total paid against pledges" value={money(ins.pledges.total_paid, code)} />
                            <Metric label="Pledges kept (paid ÷ pledged)" value={pct(ins.pledges.fulfilment_pct)}
                                tone={ins.pledges.fulfilment_pct !== null && ins.pledges.fulfilment_pct < 80 ? 'warn' : 'default'} />
                            <Metric label="Still owed on pledges" value={money(ins.pledges.outstanding, code)} />
                            <Metric label="…of which past the deadline" value={money(ins.pledges.overdue, code)} tone={ins.pledges.overdue > 0 ? 'bad' : 'default'} />
                            <Metric label="Average pledge" value={money(ins.pledges.average_pledge, code)} />
                            <Metric label="Payments on time" value={ins.pledges.payments ? `${pct(ins.pledges.on_time_pct)} (${ins.pledges.payments - ins.pledges.late_payments} of ${ins.pledges.payments})` : '—'} />
                            <Metric label="Late fines" value={ins.pledges.fines_count ? `${ins.pledges.fines_count} · ${money(ins.pledges.fines, code)}` : 'None'} />
                        </div>
                    </div>
                </div>
            )}

            {isCallBased && (stats || (ins && ins.top_contributors.length > 0)) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {stats && (
                        <div className="card">
                            <h3 className="section-title mb-3">My contribution to this goal</h3>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <p className="text-xs text-gray-400">Total so far</p>
                                    <p className="text-lg font-bold text-gray-900">{money(stats.my_stats.total, code)}</p>
                                    <p className="text-xs text-gray-400">{stats.my_stats.percentage}% of the goal</p>
                                </div>
                                <div>
                                    <p className="text-xs text-gray-400">Payments made</p>
                                    <p className="text-lg font-bold text-gray-900">{stats.my_stats.numPayments}</p>
                                </div>
                                <div>
                                    <p className="text-xs text-gray-400">Biggest single payment</p>
                                    <p className="text-sm font-medium text-green-700">{money(stats.my_stats.biggest, code)}</p>
                                </div>
                                <div>
                                    <p className="text-xs text-gray-400">Smallest single payment</p>
                                    <p className="text-sm font-medium text-gray-700">{money(stats.my_stats.smallest, code)}</p>
                                </div>
                            </div>
                        </div>
                    )}
                    {ins && (
                        <div className="card">
                            <div className="flex items-center gap-2 mb-3">
                                <TrophyIcon className="h-5 w-5 text-amber-500" />
                                <h3 className="section-title">Top contributors</h3>
                            </div>
                            {ins.top_contributors.length === 0 ? (
                                <p className="text-sm text-gray-400">No settled contributions yet.</p>
                            ) : (
                                <div className="space-y-2.5">
                                    {ins.top_contributors.map((c, i) => (
                                        <div key={c.user_id}>
                                            <div className="flex justify-between gap-2 text-sm">
                                                <span className="text-gray-800 truncate"><span className="text-gray-400 mr-1.5">{i + 1}.</span>{c.name}</span>
                                                <span className="font-semibold text-gray-900 whitespace-nowrap">{money(c.contributed, code)}</span>
                                            </div>
                                            <ProgressBar percent={c.share_of_collected_pct} tone="info" className="h-1.5 mt-1" />
                                            <p className="text-[11px] text-gray-400">{pct(c.share_of_collected_pct)} of everything collected</p>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Dual-line chart — expected vs actual, cumulative */}
            <div className="card">
                <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
                    <h3 className="section-title">Expected vs Actual — Cumulative</h3>
                    <GroupBy value={group} onChange={setGroup} options={MONTHLY_ONLY} />
                </div>
                {goal.months && goal.months.length > 0 ? (
                    <ResponsiveContainer width="100%" height={280}>
                        <LineChart data={cumulative}>
                            <CartesianGrid {...theme.gridProps} />
                            <XAxis dataKey="label" tick={{ fontSize: 11, ...theme.axisTick }} tickLine={false} minTickGap={16} />
                            <YAxis tick={{ fontSize: 11, ...theme.axisTick }} tickLine={false} axisLine={false}
                                tickFormatter={compactNumber} />
                            <Tooltip
                                {...theme.tooltipProps}
                                labelFormatter={(l, p) => p?.[0]?.payload?.title || l}
                                formatter={(v, name) => [money(v, code), name]}
                            />
                            <Legend {...theme.legendProps} />
                            <Line type="monotone" dataKey="expected_cumulative" name="Expected"
                                stroke={theme.neutral} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 2, fill: theme.neutral }} />
                            <Line type="monotone" dataKey="actual_cumulative" name="Actual"
                                stroke={theme.primary} strokeWidth={2} dot={{ r: 3, fill: theme.primary }} />
                        </LineChart>
                    </ResponsiveContainer>
                ) : (
                    <div className="flex items-center justify-center h-48 text-gray-300 text-sm">
                        No months in range
                    </div>
                )}
            </div>
        </div>
    );
};

// ============================================================
// MONTHS TAB
// ============================================================
const MonthsPanel = ({ goal, monthlyCalls }) => {
    const theme = useChartTheme();
    const [group, setGroup] = useGrouping('goal-monthly', 'month', MONTHLY_ONLY); // v1.88.0
    const perPeriod = groupSeries(goal.months || [], { granularity: group, date: 'month', fields: { expected_monthly: 'sum', actual_monthly: 'sum' } });
    const code = goal.currency_code;
    const isCallBased = goal.goal_type != null;
    return (
        <div className="space-y-6">
            <div className="card">
                <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
                    <h3 className="section-title">{group === 'year' ? 'Each year' : 'Each month'} — expected vs collected</h3>
                    <GroupBy value={group} onChange={setGroup} options={MONTHLY_ONLY} />
                </div>
                {(goal.months || []).length > 0 && (
                    <ResponsiveContainer width="100%" height={240}>
                        <BarChart data={perPeriod}>
                            <CartesianGrid {...theme.gridProps} />
                            <XAxis dataKey="label" tick={{ fontSize: 11, ...theme.axisTick }} tickLine={false} minTickGap={16} />
                            <YAxis tick={{ fontSize: 11, ...theme.axisTick }} tickLine={false} axisLine={false} tickFormatter={compactNumber} />
                            <Tooltip {...theme.tooltipProps} labelFormatter={(l, p) => p?.[0]?.payload?.title || l} formatter={(v, name) => [money(v, code), name]} />
                            <Legend {...theme.legendProps} />
                            <Bar dataKey="expected_monthly" name="Expected" fill={theme.neutral} radius={[3, 3, 0, 0]} />
                            <Bar dataKey="actual_monthly" name="Collected" fill={theme.primary} radius={[3, 3, 0, 0]} />
                        </BarChart>
                    </ResponsiveContainer>
                )}
                <div className="cms-table-scroll overflow-x-auto mt-4">
                    <table className="min-w-full text-sm">
                        <thead>
                            <tr className="text-left text-xs text-gray-400 border-b border-gray-100">
                                <th className="py-2 pr-4">Month</th>
                                <th className="py-2 pr-4">Expected</th>
                                <th className="py-2 pr-4">Actual</th>
                                <th className="py-2 pr-4">Expected Cumulative</th>
                                <th className="py-2">Actual Cumulative</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {(goal.months || []).map(m => (
                                <tr key={m.month} className={m.is_historical ? 'bg-gray-50' : undefined}>
                                    <td className="py-2 pr-4 text-gray-700 whitespace-nowrap">
                                        {m.month}
                                        {m.is_historical && (
                                            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-500 font-medium align-middle"
                                                title="Before this goal's effective date of adoption — read-only, no pledging or fines">
                                                Historical
                                            </span>
                                        )}
                                    </td>
                                    <td className="py-2 pr-4 text-gray-500 whitespace-nowrap">{money(m.expected_monthly, code)}</td>
                                    <td className={`py-2 pr-4 font-medium whitespace-nowrap ${
                                        m.actual_monthly >= m.expected_monthly ? 'text-green-600' : 'text-gray-700'
                                    }`}>{money(m.actual_monthly, code)}</td>
                                    <td className="py-2 pr-4 text-gray-500 whitespace-nowrap">{money(m.expected_cumulative, code)}</td>
                                    <td className="py-2 text-gray-900 font-medium whitespace-nowrap">{money(m.actual_cumulative, code)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* v1.43.0 — the actual capital calls shareholders pledge
                against, one per month. Each links to its own page: who
                pledged and paid (by name, v1.78.0), plus a pledge form or
                approval queue depending on who's looking. */}
            {isCallBased && (
                <div className="card">
                    <h3 className="section-title mb-4">Monthly Capital Calls</h3>
                    <div className="cms-table-scroll overflow-x-auto">
                        <table className="min-w-full text-sm">
                            <thead>
                                <tr className="text-left text-xs text-gray-400 border-b border-gray-100">
                                    <th className="py-2 pr-4">Period</th>
                                    <th className="py-2 pr-4">Target</th>
                                    <th className="py-2 pr-4">Settled</th>
                                    <th className="py-2 pr-4">Iteration 1 Deadline</th>
                                    <th className="py-2 pr-4">Iteration 2 Deadline</th>
                                    <th className="py-2 pr-4">Status</th>
                                    <th className="py-2"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {monthlyCalls.map(mc => (
                                    <tr key={mc.id} className={mc.is_historical ? 'bg-gray-50' : undefined}>
                                        <td className="py-2 pr-4 text-gray-900 font-medium whitespace-nowrap">
                                            {mc.period}
                                            {mc.is_historical && (
                                                <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-500 font-medium align-middle"
                                                    title="Before this goal's effective date of adoption — read-only aggregate, no pledging or fines">
                                                    Historical
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-2 pr-4 text-gray-700 whitespace-nowrap">{money(mc.monthly_target, code)}</td>
                                        <td className={`py-2 pr-4 font-medium whitespace-nowrap ${
                                            parseFloat(mc.settled) >= parseFloat(mc.monthly_target) ? 'text-green-600' : 'text-gray-700'
                                        }`}>{money(mc.settled, code)}</td>
                                        <td className="py-2 pr-4 text-gray-500 whitespace-nowrap">{formatDate(mc.iteration1_deadline)}</td>
                                        <td className="py-2 pr-4 text-gray-500 whitespace-nowrap">
                                            {mc.iteration2_deadline ? formatDate(mc.iteration2_deadline) : '—'}
                                        </td>
                                        <td className="py-2 pr-4"><StatusBadge status={mc.status} /></td>
                                        <td className="py-2">
                                            {mc.is_historical ? (
                                                <span className="text-xs text-gray-300">—</span>
                                            ) : (
                                                <Link to={`/capital-goals/monthly-calls/${mc.id}`}
                                                    className="text-xs text-primary-700 hover:text-primary-800 font-medium px-2 py-1 rounded border border-primary-200 hover:bg-primary-50 transition-colors whitespace-nowrap">
                                                    Who paid
                                                </Link>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                                {monthlyCalls.length === 0 && (
                                    <tr><td colSpan={7} className="py-6 text-center text-sm text-gray-400">No monthly calls yet</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};

// ============================================================
// PLEDGERS TAB — every member by name
// ============================================================
const PledgersPanel = ({ goalId }) => {
    const { user } = useAuth();
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState('');
    const [search, setSearch] = useState('');
    useEffect(() => {
        capitalGoalsAPI.getPledgers(goalId).then(r => setData(r.data.data)).catch(err => setError(getErrorMessage(err)));
    }, [goalId]);
    if (error) return <ErrorMessage message={error} />;
    if (!data) return <div className="card text-sm text-gray-400">Loading...</div>;

    const code = data.goal.currency_code;
    const counts = {};
    for (const m of data.members) counts[m.status] = (counts[m.status] || 0) + 1;
    const q = search.trim().toLowerCase();
    const rows = data.members.filter(m => (!filter || m.status === filter) && (!q || m.name.toLowerCase().includes(q)));
    const anyHistorical = data.members.some(m => m.historical > 0);
    const anyPardoned = data.members.some(m => m.pardoned > 0);

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatTile label="Shareholders" value={data.totals.members} icon={UsersIcon}
                    sub={`${data.totals.pledgers} pledged · ${data.totals.contributors} paid`} />
                <StatTile label="Contributed" value={money(data.totals.contributed, code)} icon={BanknotesIcon}
                    sub={data.totals.without_pledge > 0 ? `incl. ${money(data.totals.without_pledge)} without a pledge` : undefined} />
                <StatTile label="Still owed" value={money(data.totals.outstanding, code)} icon={ClockIcon} />
                <StatTile label="Past the deadline" value={money(data.totals.overdue, code)} icon={ExclamationTriangleIcon}
                    tone={data.totals.overdue > 0 ? 'bad' : 'good'} />
            </div>

            <div className="card">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <div className="flex gap-2 flex-wrap">
                        {[['', 'Everyone'], ['UP_TO_DATE', 'Up to date'], ['OWES', 'Owes'], ['OVERDUE', 'Overdue'], ['WITHOUT_PLEDGE', 'Without a pledge'], ['NO_PLEDGE', 'No pledge yet']].map(([k, label]) => (
                            <button key={k} type="button" onClick={() => setFilter(k)}
                                className={`chip-filter ${filter === k ? 'chip-filter-active' : ''}`}>
                                {label}{k ? ` (${counts[k] || 0})` : ` (${data.members.length})`}
                            </button>
                        ))}
                    </div>
                    <input type="search" className="input w-full sm:w-56" placeholder="Search a name..."
                        value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <div className="cms-table-scroll overflow-x-auto">
                    <table className="min-w-full text-sm">
                        <thead>
                            <tr className="text-left text-xs text-gray-400 border-b border-gray-100">
                                <th className="py-2 pr-3">#</th>
                                <th className="py-2 pr-4">Member</th>
                                <th className="py-2 pr-4 text-right">Contributed</th>
                                <th className="py-2 pr-4 text-right">Share</th>
                                <th className="py-2 pr-4 text-right">Pledged</th>
                                <th className="py-2 pr-4 text-right">Paid</th>
                                <th className="py-2 pr-4 text-right">Without a pledge</th>
                                <th className="py-2 pr-4 text-right">Still owed</th>
                                <th className="py-2 pr-4 text-right">Months</th>
                                <th className="py-2 pr-4 text-right">On time</th>
                                <th className="py-2 pr-4 text-right">Fines</th>
                                <th className="py-2">Standing</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {rows.map(m => (
                                <tr key={m.user_id} className={user && m.user_id === user.id ? 'bg-primary-50' : undefined}>
                                    <td className="py-2 pr-3 text-gray-400">{m.rank || '—'}</td>
                                    <td className="py-2 pr-4 text-gray-900 font-medium whitespace-nowrap">
                                        {m.rank === 1 && <TrophyIcon className="h-4 w-4 text-amber-500 inline mr-1 -mt-0.5" />}
                                        {m.name}{user && m.user_id === user.id ? ' (me)' : ''}
                                        {!m.is_shareholder && <span className="ml-1 text-[10px] text-gray-400">(no longer a shareholder)</span>}
                                    </td>
                                    <td className="py-2 pr-4 text-right font-semibold whitespace-nowrap">
                                        {money(m.contributed)}
                                        {m.historical > 0 && <span className="block text-[10px] text-gray-400 font-normal">incl. {money(m.historical)} historical</span>}
                                    </td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap text-gray-600">{pct(m.share_of_collected_pct)}</td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap">{money(m.pledged)}</td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap">
                                        {money(m.paid)}
                                        {m.fulfilment_pct !== null && <span className="block text-[10px] text-gray-400">{pct(m.fulfilment_pct)} of pledged</span>}
                                    </td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap">{m.without_pledge > 0 ? money(m.without_pledge) : '—'}</td>
                                    <td className={`py-2 pr-4 text-right whitespace-nowrap ${m.overdue > 0 ? 'text-red-600 font-medium' : ''}`}>
                                        {money(m.outstanding)}
                                        {m.pardoned > 0 && <span className="block text-[10px] text-gray-400 font-normal">{money(m.pardoned)} pardoned</span>}
                                    </td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap text-gray-600" title="months pledged / paid in full">
                                        {m.months_pledged} / {m.months_paid_in_full}
                                    </td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap text-gray-600">{m.on_time_pct === null ? '—' : pct(m.on_time_pct)}</td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap text-gray-600">{m.fines_count ? `${m.fines_count} · ${money(m.fines)}` : '—'}</td>
                                    <td className="py-2"><MemberStatus status={m.status} /></td>
                                </tr>
                            ))}
                            {rows.length === 0 && (
                                <tr><td colSpan={12} className="py-6 text-center text-sm text-gray-400">No one matches</td></tr>
                            )}
                        </tbody>
                        <tfoot>
                            <tr className="border-t border-gray-200 text-sm font-semibold">
                                <td className="py-2 pr-3" />
                                <td className="py-2 pr-4">Total ({code})</td>
                                <td className="py-2 pr-4 text-right whitespace-nowrap">{money(data.totals.contributed)}</td>
                                <td className="py-2 pr-4 text-right">100%</td>
                                <td className="py-2 pr-4 text-right whitespace-nowrap">{money(data.members.reduce((s, m) => s + m.pledged, 0))}</td>
                                <td className="py-2 pr-4 text-right whitespace-nowrap">{money(data.members.reduce((s, m) => s + m.paid, 0))}</td>
                                <td className="py-2 pr-4 text-right whitespace-nowrap">{money(data.totals.without_pledge)}</td>
                                <td className="py-2 pr-4 text-right whitespace-nowrap">{money(data.totals.outstanding)}</td>
                                <td colSpan={4} />
                            </tr>
                        </tfoot>
                    </table>
                </div>
                <p className="text-[11px] text-gray-400 mt-3">
                    Amounts are in {code} (payments made in another currency are converted at the rate used when the
                    Treasurer approved them). “Months” = months pledged / months paid in full. “On time” = payments made by
                    the month's deadline.{anyHistorical ? ' “Historical” = contributions made in the goal\'s months before it was adopted.' : ''}
                    {' '}“Without a pledge” = money given towards this goal that was not paying a pledge (no pledge, or paid before the pledge was made).
                    “Contributed” = paid on pledges + without a pledge{anyHistorical ? ' + historical' : ''}.{anyPardoned ? ' “Pardoned” = unpaid pledges forgiven by the Treasurer or a Director; they are no longer owed.' : ''}
                </p>
            </div>
        </div>
    );
};

// ============================================================
// CONTRIBUTIONS TAB (v1.90.0)
// "each contribution belongs to one goal" — the goal's own
// contributions, how much of each paid a pledge and how much came in
// without one. The Treasurer / Assistant Treasurer can move a
// contribution to another goal (or to none, with a reason) and add
// contributions that belong to no goal yet. Money that paid a pledge
// stays with that pledge's goal.
// ============================================================
// ============================================================
// v1.93.0 — PUT EARLIER MONEY ON PLEDGES: "allocate previously contributed
// monies that appear outside a pledge as one's pledges". Money of a
// contribution that is "without a pledge" goes to the member's pledge of
// one or more months (a pledge is made for a month that has none). Nothing
// new is recorded in the books, and no late fine is created.
// ============================================================
const AllocateModal = ({ contribution, goal, onClose, onDone }) => {
    const [data, setData] = useState(null);
    const [amounts, setAmounts] = useState({});
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => {
        capitalGoalCallsAPI.getAllocationOptions(contribution.id, { goal_id: goal.id })
            .then(r => setData(r.data.data)).catch(err => setError(getErrorMessage(err)));
    }, [contribution.id, goal.id]);
    const total = Object.values(amounts).reduce((s, v) => s + (parseFloat(v) || 0), 0);
    const submit = async () => {
        setBusy(true); setError(null);
        try {
            const items = Object.entries(amounts).filter(([, v]) => parseFloat(v) > 0).map(([id, v]) => ({ monthly_call_id: Number(id), amount: parseFloat(v) }));
            const r = await capitalGoalCallsAPI.allocateContribution(contribution.id, { items, reason: reason.trim() });
            onDone(r.data.message);
        } catch (err) { setError(getErrorMessage(err)); } finally { setBusy(false); }
    };
    const owedOn = (m) => {
        const open = (m.pledges || []).find(p => !p.is_system_generated && ['PENDING', 'PARTIAL'].includes(p.status));
        if (open) return { text: `${open.reference_code}${open.iteration === 2 ? ' (round 2)' : ''} · owes ${money(parseFloat(open.pledged_amount) - parseFloat(open.amount_settled))}`, max: parseFloat(open.pledged_amount) - parseFloat(open.amount_settled), ok: open.currency_id === data.contribution.currency_id };
        const r1 = (m.pledges || []).find(p => p.iteration === 1 && !p.is_system_generated);
        if (r1) return { text: `${r1.reference_code} · ${String(r1.status).toLowerCase()} — nothing more can go on it`, max: 0, ok: false };
        return { text: 'no pledge — one is made for this month', max: null, ok: true };
    };
    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white dark:bg-gray-900 rounded-xl shadow-xl max-w-2xl w-full p-6">
                    <h2 className="text-lg font-semibold mb-1">Put earlier money on pledges</h2>
                    {!data ? (error ? <ErrorMessage message={error} /> : <p className="text-sm text-gray-400">Loading...</p>) : (
                        <>
                            <p className="text-sm text-gray-500 mb-3">
                                {data.contribution.member_name} · {data.contribution.reference_code} of {formatDate(data.contribution.date)} ·{' '}
                                <strong>{money(data.available, data.contribution.currency_code)}</strong> is outside a pledge. Choose the month(s) it was for.
                                Nothing new is recorded in the books and no late fine is created; the member is told.
                            </p>
                            {error && <div className="mb-3"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
                            <div className="cms-table-scroll overflow-x-auto max-h-80">
                                <table className="min-w-full text-sm">
                                    <thead><tr className="text-left text-xs text-gray-400 border-b border-gray-100">
                                        <th className="py-2 pr-4">Month</th><th className="py-2 pr-4">{data.contribution.member_name}'s pledge</th><th className="py-2 text-right">Amount to put on it</th>
                                    </tr></thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {data.months.map(m => {
                                            const o = owedOn(m);
                                            return (
                                                <tr key={m.id}>
                                                    <td className="py-2 pr-4 whitespace-nowrap">{m.period}</td>
                                                    <td className="py-2 pr-4 text-xs text-gray-500">{o.text}{!o.ok && o.max !== 0 ? ' (another currency)' : ''}</td>
                                                    <td className="py-2 text-right">
                                                        <input type="number" min="0" step="0.01" className="input text-sm w-32 text-right" aria-label={`Amount for ${m.period}`}
                                                            disabled={!o.ok || o.max === 0} max={o.max != null ? o.max.toFixed(2) : undefined}
                                                            value={amounts[m.id] || ''} onChange={e => setAmounts(a => ({ ...a, [m.id]: e.target.value }))} />
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                        {data.months.length === 0 && <tr><td colSpan={3} className="py-4 text-center text-gray-400">This goal has no live months.</td></tr>}
                                    </tbody>
                                </table>
                            </div>
                            <p className={`text-xs mt-2 ${total > data.available + 0.0001 ? 'text-red-600' : 'text-gray-500'}`}>
                                Putting {money(total)} of {money(data.available)} on pledges{total < data.available - 0.0001 && total > 0 ? ` — ${money(data.available - total)} stays without a pledge` : ''}.
                            </p>
                            <div className="mt-3">
                                <label className="label" htmlFor="alloc-reason">Reason *</label>
                                <input id="alloc-reason" className="input" value={reason} onChange={e => setReason(e.target.value)}
                                    placeholder="e.g. paid on 10 Nov for the November and December pledges" />
                            </div>
                            <div className="flex justify-end gap-3 pt-4">
                                <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
                                <button type="button" className="btn-primary" disabled={busy || total <= 0 || total > data.available + 0.0001 || reason.trim().length < 5} onClick={submit}>
                                    {busy ? 'Saving...' : 'Put on pledges'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

const ContributionsPanel = ({ goal, onChanged }) => {
    const { hasRole } = useAuth();
    const canMove = hasRole(['Treasurer', 'Assistant Treasurer']);
    const canAllocate = hasRole(['Treasurer', 'Assistant Treasurer', 'Admin']); // v1.93.0
    const [allocating, setAllocating] = useState(null);
    const [rows, setRows] = useState(null);
    const [unassigned, setUnassigned] = useState([]);
    const [goals, setGoals] = useState([]);
    const [moving, setMoving] = useState(null); // { id, to, reason }
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => {
        capitalGoalsAPI.getGoalContributions(goal.id).then(r => setRows(r.data.data)).catch(err => setError(getErrorMessage(err)));
        if (canMove) {
            capitalGoalsAPI.getUnassignedContributions()
                .then(r => setUnassigned((r.data.data || []).filter(c => (c.goals || []).some(g => g.id === goal.id))))
                .catch(() => setUnassigned([]));
            capitalGoalsAPI.getAll({ status: 'ACTIVE' }).then(r => setGoals((r.data.data || []).filter(g => g.status !== 'CANCELLED'))).catch(() => setGoals([]));
        }
    }, [goal.id, canMove]);
    useEffect(() => { load(); }, [load]);

    const save = async (contributionId, data) => {
        setBusy(true); setError(null); setNotice(null);
        try {
            const r = await capitalGoalsAPI.setContributionGoal(contributionId, data);
            setNotice(r.data.message); setMoving(null); load(); if (onChanged) onChanged();
        } catch (err) { setError(getErrorMessage(err)); } finally { setBusy(false); }
    };

    if (!rows) return error ? <ErrorMessage message={error} /> : <div className="card text-sm text-gray-400">Loading...</div>;
    const dateOf = (d) => (d ? String(d).slice(0, 10) : '');
    const totals = rows.reduce((t, c) => ({ amount: t.amount + c.amount, pledged: t.pledged + c.through_pledges, without: t.without + c.without_pledge }), { amount: 0, pledged: 0, without: 0 });
    const sameCurrency = rows.every(c => c.currency_code === goal.currency_code);

    return (
        <div className="space-y-4">
            {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
            {notice && <div className="bg-green-50 border border-green-200 text-green-700 text-sm rounded-lg p-3">{notice}</div>}
            <div className="card">
                <h3 className="section-title mb-1">Contributions of this goal</h3>
                <p className="text-xs text-gray-500 mb-3">
                    Every contribution counts towards one goal only. The part that paid a member's pledge is under “Paid a pledge”;
                    the rest is under “Without a pledge” — it still counts towards the goal, but not as a pledge. A pledge only takes
                    money paid on or after the day it was made — money that was meant for a pledge can be put on it with “Put on pledges…”.
                </p>
                <div className="cms-table-scroll overflow-x-auto">
                    <table className="min-w-full text-sm">
                        <thead>
                            <tr className="text-left text-xs text-gray-400 border-b border-gray-100">
                                <th className="py-2 pr-4">Date</th>
                                <th className="py-2 pr-4">Member</th>
                                <th className="py-2 pr-4 text-right">Amount</th>
                                <th className="py-2 pr-4 text-right">Paid a pledge</th>
                                <th className="py-2 pr-4 text-right">Without a pledge</th>
                                <th className="py-2 pr-4">Reference</th>
                                {canMove && <th className="py-2" />}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {rows.map(c => (
                                <tr key={c.id}>
                                    <td className="py-2 pr-4 whitespace-nowrap">{formatDate(c.contribution_date)}</td>
                                    <td className="py-2 pr-4 whitespace-nowrap">{c.member_name}
                                        {c.goal_assigned_by_name && <span className="block text-[10px] text-gray-400">goal set by {c.goal_assigned_by_name}</span>}</td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap">{money(c.amount, c.currency_code)}</td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap">{c.through_pledges ? money(c.through_pledges) : '—'}</td>
                                    <td className="py-2 pr-4 text-right whitespace-nowrap">{c.without_pledge ? money(c.without_pledge) : '—'}
                                        {canAllocate && goal.goal_type && c.without_pledge > 0 && (
                                            <button type="button" className="block ml-auto text-xs text-primary-700 hover:underline" onClick={() => setAllocating(c)}>Put on pledges…</button>
                                        )}
                                    </td>
                                    <td className="py-2 pr-4 font-mono text-xs">{c.reference_code}</td>
                                    {canMove && (
                                        <td className="py-2 text-right">
                                            {c.through_pledges > 0
                                                ? <span className="text-[10px] text-gray-400">stays (paid a pledge)</span>
                                                : moving && moving.id === c.id ? (
                                                    <div className="flex flex-col gap-1 items-end min-w-[14rem]">
                                                        <select className="input text-xs" value={moving.to} onChange={e => setMoving(m => ({ ...m, to: e.target.value }))}>
                                                            <option value="none">No goal</option>
                                                            {goals.filter(g => g.id !== goal.id && dateOf(g.start_date) <= c.contribution_date && dateOf(g.end_date) >= c.contribution_date)
                                                                .map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
                                                        </select>
                                                        {moving.to === 'none' && <input className="input text-xs" placeholder="Reason (required)" value={moving.reason} onChange={e => setMoving(m => ({ ...m, reason: e.target.value }))} />}
                                                        <div className="flex gap-1">
                                                            <button className="btn-secondary text-xs" onClick={() => setMoving(null)}>Cancel</button>
                                                            <button className="btn-primary text-xs" disabled={busy || (moving.to === 'none' && moving.reason.trim().length < 5)}
                                                                onClick={() => save(c.id, moving.to === 'none' ? { capital_goal_id: null, reason: moving.reason.trim() } : { capital_goal_id: Number(moving.to) })}>Move</button>
                                                        </div>
                                                    </div>
                                                ) : <button className="text-xs text-primary-700 hover:underline" onClick={() => setMoving({ id: c.id, to: 'none', reason: '' })}>Move…</button>}
                                        </td>
                                    )}
                                </tr>
                            ))}
                            {rows.length === 0 && <tr><td colSpan={canMove ? 7 : 6} className="py-6 text-center text-sm text-gray-400">No contributions belong to this goal yet</td></tr>}
                        </tbody>
                        {rows.length > 0 && sameCurrency && (
                            <tfoot>
                                <tr className="border-t border-gray-200 text-sm font-semibold">
                                    <td className="py-2 pr-4" colSpan={2}>Total ({goal.currency_code})</td>
                                    <td className="py-2 pr-4 text-right">{money(totals.amount)}</td>
                                    <td className="py-2 pr-4 text-right">{money(totals.pledged)}</td>
                                    <td className="py-2 pr-4 text-right">{money(totals.without)}</td>
                                    <td colSpan={canMove ? 2 : 1} />
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </div>

            {allocating && (
                <AllocateModal contribution={allocating} goal={goal} onClose={() => setAllocating(null)}
                    onDone={(msg) => { setAllocating(null); setNotice(msg); load(); if (onChanged) onChanged(); }} />
            )}
            {canMove && unassigned.length > 0 && (
                <div className="card">
                    <h3 className="section-title mb-1">Contributions in no goal ({unassigned.length})</h3>
                    <p className="text-xs text-gray-500 mb-3">Approved contributions dated within this goal that belong to no goal. Add the ones that are for this goal.</p>
                    <ul className="divide-y divide-gray-50 text-sm">
                        {unassigned.map(c => (
                            <li key={c.id} className="py-2 flex flex-wrap items-center gap-3">
                                <span className="whitespace-nowrap">{formatDate(c.contribution_date)}</span>
                                <span className="flex-1 min-w-[8rem]">{c.member_name}</span>
                                <span className="whitespace-nowrap">{money(c.amount, c.currency_code)}</span>
                                <span className="font-mono text-xs text-gray-400">{c.reference_code}</span>
                                <button className="btn-secondary text-xs" disabled={busy} onClick={() => save(c.id, { capital_goal_id: goal.id })}>Add to this goal</button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
};

// ============================================================
// ACTIVITY TAB
// ============================================================
const ACTIVITY_ICON = {
    PLEDGE: { icon: HandRaisedIcon, cls: 'bg-blue-50 text-blue-600' },
    PLEDGE_REJECTED: { icon: XMarkIcon, cls: 'bg-red-50 text-red-600' },
    PAYMENT: { icon: BanknotesIcon, cls: 'bg-green-50 text-green-600' },
    PAYMENT_LATE: { icon: ClockIcon, cls: 'bg-amber-50 text-amber-600' },
    TRANSFER: { icon: ArrowsRightLeftIcon, cls: 'bg-violet-50 text-violet-600' },
    INVESTED: { icon: BriefcaseIcon, cls: 'bg-teal-50 text-teal-600' },
    INVESTED_REVERSED: { icon: BriefcaseIcon, cls: 'bg-gray-100 text-gray-500' },
};

const ActivityPanel = ({ goalId }) => {
    const [events, setEvents] = useState(null);
    const [error, setError] = useState(null);
    const [type, setType] = useState('');
    useEffect(() => {
        capitalGoalsAPI.getActivity(goalId, { limit: 200 }).then(r => setEvents(r.data.data || [])).catch(err => setError(getErrorMessage(err)));
    }, [goalId]);
    if (error) return <ErrorMessage message={error} />;
    if (!events) return <div className="card text-sm text-gray-400">Loading...</div>;
    const groups = { '': 'Everything', PLEDGE: 'Pledges', PAYMENT: 'Payments', MONEY: 'Moved & invested' };
    const shown = events.filter(e => !type
        || (type === 'PLEDGE' && e.type.startsWith('PLEDGE'))
        || (type === 'PAYMENT' && e.type.startsWith('PAYMENT'))
        || (type === 'MONEY' && (e.type === 'TRANSFER' || e.type.startsWith('INVESTED'))));
    return (
        <div className="card">
            <div className="flex gap-2 flex-wrap mb-3">
                {Object.entries(groups).map(([k, label]) => (
                    <button key={k} type="button" onClick={() => setType(k)}
                        className={`chip-filter ${type === k ? 'chip-filter-active' : ''}`}>{label}</button>
                ))}
            </div>
            {shown.length === 0 ? (
                <p className="text-sm text-gray-400 py-6 text-center">Nothing yet.</p>
            ) : (
                <ol className="space-y-3">
                    {shown.map((e, i) => {
                        const meta = ACTIVITY_ICON[e.type] || ACTIVITY_ICON.PLEDGE;
                        const Icon = meta.icon;
                        return (
                            <li key={`${e.type}-${e.reference_code || ''}-${i}`} className="flex items-start gap-3">
                                <span className={`p-1.5 rounded-full flex-shrink-0 ${meta.cls}`}><Icon className="h-4 w-4" /></span>
                                <div className="min-w-0">
                                    <p className="text-sm text-gray-800">{e.text}</p>
                                    <p className="text-[11px] text-gray-400">
                                        {formatDateTime(e.at)}
                                        {e.reference_code && <> · <span className="font-mono">{e.reference_code}</span></>}
                                        {e.monthly_call_id && <> · <Link to={`/capital-goals/monthly-calls/${e.monthly_call_id}`} className="text-primary-700 hover:underline">{periodLabel(e.period)}</Link></>}
                                    </p>
                                </div>
                            </li>
                        );
                    })}
                </ol>
            )}
        </div>
    );
};

// ============================================================
// v1.97.0 — ROUND-2 FINES on this goal: off by default; when on, a
// confirmed round-2 amount paid after the round-2 deadline is fined with
// the round-1 grace days and rates. Everyone sees the setting; the
// Treasurer / Assistant Treasurer / Admin change it, with a reason.
// ============================================================
const Round2FinesCard = ({ goal, canManage, onChanged }) => {
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState(null);
    const on = !!goal.round2_fines_enabled;
    const save = async () => {
        setBusy(true); setErr(null);
        try {
            await capitalGoalCallsAPI.setRound2Fines(goal.id, { enabled: !on, reason: reason.trim() });
            setOpen(false); setReason(''); onChanged();
        } catch (e) { setErr(getErrorMessage(e)); } finally { setBusy(false); }
    };
    return (
        <div className="card !p-4 mb-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                    <p className="text-sm font-semibold text-gray-900">Round 2: late fines {on ? 'on' : 'off'}</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                        {on ? 'A round-2 amount a member confirmed and paid after the round-2 deadline is fined with the same grace days and rates as round 1.'
                            : 'A round-2 amount a member confirmed is owed, but no late fine is charged on it.'}
                    </p>
                </div>
                {canManage && !open && <button type="button" className="btn-secondary !py-1.5 text-sm" onClick={() => setOpen(true)}>{on ? 'Turn off' : 'Turn on'}</button>}
            </div>
            {open && (
                <div className="mt-3 flex gap-2 flex-wrap items-end">
                    <div className="flex-1 min-w-[14rem]">
                        <label className="label" htmlFor="r2f-reason">Reason</label>
                        <input id="r2f-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. agreed at the AGM" />
                    </div>
                    <button type="button" className="btn-primary" disabled={busy || reason.trim().length < 3} onClick={save}>{busy ? 'Saving…' : on ? 'Turn round-2 fines off' : 'Turn round-2 fines on'}</button>
                    <button type="button" className="btn-secondary" onClick={() => { setOpen(false); setErr(null); }}>Cancel</button>
                </div>
            )}
            {err && <p className="text-sm text-red-600 mt-2">{err}</p>}
        </div>
    );
};

// ============================================================
// v1.98.1 — LATE FINES on this goal: the company switch (Settings) first,
// then the goal's own, changed like any other change (a Director approves).
// ============================================================
const LateFinesCard = ({ goal, canManage, onChange }) => {
    const company = goal.company_fines_enabled !== false;
    const own = goal.fines_enabled !== false;
    return (
        <div className="card !p-4 mb-4 flex items-start justify-between gap-3 flex-wrap">
            <div className="flex-1 min-w-[14rem]">
                <p className="text-sm font-semibold text-gray-900">Late fines {company && own ? 'on' : 'off'}</p>
                <p className="text-xs text-gray-500 mt-0.5">
                    {!company ? 'Late fines are switched off for every capital goal in Settings. A payment after the deadline is only marked as late.'
                        : own ? 'A round-1 payment recorded after the deadline is fined by the rules.'
                            : 'This goal charges no late fines, in round 1 or round 2. A payment after the deadline is only marked as late.'}
                </p>
            </div>
            {canManage && company && <button type="button" className="btn-secondary !py-1.5 text-sm" onClick={onChange}>Change</button>}
        </div>
    );
};

// ============================================================
// MAIN DETAIL PAGE
// ============================================================
const CapitalGoalDetailPage = () => {
    const { id } = useParams();
    const { hasPermission } = useAuth();
    const confirm = useConfirm();
    const canManage = hasPermission('CAPITAL_GOAL_MANAGE');
    const [tab, setTab] = useTabParam('summary');

    const [goal, setGoal] = useState(null);
    const [currencies, setCurrencies] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [showEdit, setShowEdit] = useState(false);
    const [showActivate, setShowActivate] = useState(false);
    const [showCancelConfirm, setShowCancelConfirm] = useState(false);
    const [actionLoading, setActionLoading] = useState(false);
    const [monthlyCalls, setMonthlyCalls] = useState([]);
    const [stats, setStats] = useState(null);
    const [insights, setInsights] = useState(null);
    const [glance, setGlance] = useState(null);       // this goal as the overview sees it (this month, my pledge)
    const [pledgeTarget, setPledgeTarget] = useState(null);
    const [reloadKey, setReloadKey] = useState(0);

    const loadGoal = useCallback(async () => {
        try {
            const res = await capitalGoalsAPI.getById(id);
            setGoal(res.data.data);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [id]);

    const loadExtras = useCallback(() => {
        capitalGoalsAPI.getInsights(id).then(r => setInsights(r.data.data)).catch(() => {});
        capitalGoalsAPI.getOverview()
            .then(r => setGlance((r.data.data.goals || []).find(g => String(g.id) === String(id)) || null))
            .catch(() => {});
    }, [id]);

    useEffect(() => {
        setLoading(true);
        loadGoal();
        loadExtras();
        accountsAPI.getCurrencies().then(r => setCurrencies(r.data.data)).catch(() => {});
    }, [loadGoal, loadExtras]);

    // v1.43.0 — monthly calls + personal contribution stats only exist
    // for call-based goals (goal_type set). Loaded once the goal itself
    // has come back so we know which kind it is.
    const isCallBased = goal && goal.goal_type != null;
    const [callsChecked, setCallsChecked] = useState(false);
    const refreshCalls = useCallback(() => {
        capitalGoalCallsAPI.listMonthlyCallsForGoal(id)
            .then(r => setMonthlyCalls(r.data.data || []))
            .catch(() => {})
            .finally(() => setCallsChecked(true));
        capitalGoalCallsAPI.getGoalContributionStats(id).then(r => setStats(r.data.data)).catch(() => {});
    }, [id]);
    useEffect(() => {
        if (!isCallBased) return;
        refreshCalls();
    }, [isCallBased, refreshCalls]);

    const refreshAll = () => {
        loadGoal();
        loadExtras();
        if (isCallBased) refreshCalls();
        setReloadKey(k => k + 1);
    };

    // Show the "Activate Capital Calls" CTA once we actually know
    // there's nothing to pledge into yet — either a legacy goal that
    // never had a schedule at all, or (defensively) a call-based goal
    // whose schedule somehow never got generated.
    const needsActivation = goal && goal.status === 'ACTIVE' &&
        (!isCallBased || (isCallBased && callsChecked && monthlyCalls.length === 0));

    const handleComplete = async () => {
        const ok = await confirm({
            title: 'Complete Capital Goal',
            message: 'Mark this capital goal as completed?',
            confirmLabel: 'Mark Completed',
        });
        if (!ok) return;
        setActionLoading(true);
        try {
            await capitalGoalsAPI.complete(id);
            loadGoal();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setActionLoading(false);
        }
    };

    if (loading) return <LoadingSpinner fullPage text="Loading capital goal..." />;
    if (error && !goal) return <ErrorMessage message={error} />;
    if (!goal) return null;

    const isSecondary = goal.goal_type === 'SECONDARY';
    const tabs = [
        { key: 'summary', label: 'Summary' },
        { key: 'months', label: 'Months' },
        { key: 'contributions', label: 'Contributions' }, // v1.90.0
        ...(isCallBased ? [{ key: 'pledgers', label: 'Pledgers', count: insights ? insights.participation.pledgers : null }] : []),
        ...(isSecondary ? [{ key: 'investment', label: 'Investment' }] : []),
        { key: 'activity', label: 'Activity' },
    ];
    const activeTab = tabs.some(t => t.key === tab) ? tab : 'summary';

    return (
        <div>
            <PageHeader
                title={goal.title}
                subtitle={`${goal.goal_type === 'PRIMARY' ? 'Primary goal' : goal.goal_type === 'SECONDARY' ? 'Secondary goal' : 'Goal'} • ${formatDate(goal.start_date)} – ${formatDate(goal.end_date)} • ${goal.reference_code}`}
                showBack
                backTo="/capital-goals?tab=goals"
                actions={
                    <div className="flex items-center gap-2 flex-wrap">
                        <StatusBadge status={goal.status} />
                        {goal.status === 'ACTIVE' && <StatusBadge status={goal.progress_status} />}
                        {glance && glance.current_call && glance.current_call.can_pledge && (
                            <Link to={`/capital-goals/pledge/${glance.current_call.id}`} className="btn-primary flex items-center gap-2">
                                <HandRaisedIcon className="h-4 w-4" /> Pledge
                            </Link>
                        )}
                    </div>
                }
            />

            {error && (
                <div className="mb-4">
                    <ErrorMessage message={error} onDismiss={() => setError(null)} />
                </div>
            )}

            {/* v1.96.0 — the goal at a glance: progress, this month, one tap */}
            {glance && (
                <div className="grid gap-3 md:grid-cols-2 mb-4">
                    <div className="hero flex items-center gap-4">
                        <Ring pct={glance.target_reached ? 100 : glance.percent_of_target} size={84} color="#2dd4bf" track="var(--hero-track)" />
                        <div className="min-w-0">
                            <div className="cap" style={{ color: 'var(--hero-mint)' }}>{glance.goal_type === 'PRIMARY' ? 'Primary goal' : 'Secondary goal'}</div>
                            <div className="num text-[28px] font-extrabold leading-tight">{fmtMoney(glance.currency_code, glance.total_collected, { decimals: 0 })}</div>
                            <div className="hero-soft text-[13px]">of {fmtMoney(glance.currency_code, glance.target_amount, { decimals: 0 })}{glance.my_paid > 0 ? ` · you paid ${fmtMoney(glance.currency_code, glance.my_paid)}` : ''}</div>
                            {glance.progress_status && <span className="delta mt-1.5" style={{ background: 'var(--hero-mint-soft)', color: 'var(--hero-mint)' }}>{String(glance.progress_status).replace(/_/g, ' ').toLowerCase()}</span>}
                        </div>
                    </div>
                    {glance.current_call && (() => {
                        const c = glance.current_call;
                        return (
                            <div className="card card-call !p-4 md:!p-5">
                                <div className="flex justify-between items-center gap-2"><span className="text-base font-extrabold">{periodLabel(c.period)} call</span><span className="delta delta-blue">{c.iteration === 2 ? 'Round 2' : 'Round 1'}</span></div>
                                <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                                    <div className="rounded-2xl p-2.5" style={{ background: 'var(--cms-surface-2)' }}><div className="num font-extrabold">{fmtMoney(glance.currency_code, c.monthly_target, { decimals: 0 })}</div><div className="text-[11px]" style={{ color: 'var(--cms-text-muted)' }}>needed</div></div>
                                    <div className="rounded-2xl p-2.5" style={{ background: 'var(--cms-ok-soft)' }}><div className="num font-extrabold" style={{ color: 'var(--cms-positive)' }}>{fmtMoney(glance.currency_code, c.settled, { decimals: 0 })}</div><div className="text-[11px]" style={{ color: 'var(--cms-text-muted)' }}>paid</div></div>
                                    <div className="rounded-2xl p-2.5" style={{ background: 'var(--cms-surface-2)' }}><div className="num font-extrabold">{c.paid_in_full}/{c.members}</div><div className="text-[11px]" style={{ color: 'var(--cms-text-muted)' }}>members paid</div></div>
                                </div>
                                {c.can_pledge && !c.my_pledge && <Link to={`/capital-goals/pledge/${c.id}?amount=${c.baseline || ''}`} className="btn-primary w-full mt-3">Pledge {c.baseline ? fmtMoney(glance.currency_code, c.baseline) : ''}</Link>}
                                {c.my_pledge && Number(c.my_pledge.pledged_amount) > Number(c.my_pledge.amount_settled) && <Link to={`/capital-goals/pledge/${c.id}`} className="btn-primary w-full mt-3">Pay {fmtMoney(c.my_pledge.currency_code, Number(c.my_pledge.pledged_amount) - Number(c.my_pledge.amount_settled))}</Link>}
                            </div>
                        );
                    })()}
                </div>
            )}

            {goal.description && (
                <p className="text-sm text-gray-500 mb-4">{goal.description}</p>
            )}
            {goal.investment && (
                <button type="button" onClick={() => setTab('investment')}
                    className="mb-4 inline-flex items-center gap-2 text-sm text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg px-3 py-1.5">
                    <BriefcaseIcon className="h-4 w-4 flex-shrink-0" />
                    <span className="text-left">
                        Raising money for <strong>{goal.investment.name}</strong> ({(goal.investment.status || '').toLowerCase()})
                    </span>
                </button>
            )}

            {/* v1.98.0 — proposed, refused or cancelled: say so plainly */}
            {['PROPOSED', 'REJECTED', 'CANCELLED'].includes(goal.status) && (
                <div className={`rounded-lg p-4 mb-4 text-sm ${goal.status === 'PROPOSED' ? 'bg-violet-50 text-violet-900' : goal.status === 'REJECTED' ? 'bg-red-50 text-red-800' : 'bg-gray-100 text-gray-800'}`}>
                    <p className="font-semibold">
                        {goal.status === 'PROPOSED' ? 'Waiting for a Director. Nobody can pledge yet.'
                            : goal.status === 'REJECTED' ? 'A Director refused this goal. It can be corrected and proposed again.'
                                : goal.entered_by_mistake ? 'Entered by mistake and cancelled. Kept as a record only.' : 'Cancelled. Kept as a record only.'}
                    </p>
                    {goal.status === 'CANCELLED' && (
                        <p className="mt-1">
                            {goal.cancel_reason ? `Reason: ${goal.cancel_reason}. ` : ''}
                            {goal.cancelled_with_money ? 'What it had collected stays recorded with it.' : goal.cancelled_with_money === false ? 'It had collected nothing.' : ''}
                            {goal.goal_type === 'PRIMARY' ? ` It does not count as the primary goal of ${goal.fiscal_year}.` : ''}
                        </p>
                    )}
                </div>
            )}
            <GoalChanges goal={goal} reloadKey={reloadKey} currencies={currencies} onChanged={refreshAll} />
            {canManage && ['PROPOSED', 'REJECTED'].includes(goal.status) && (
                <div className="flex flex-wrap gap-3 mb-4">
                    <button onClick={() => setShowEdit(true)} className="btn-secondary flex items-center gap-2"><PencilIcon className="h-4 w-4" /> Correct it</button>
                    <button onClick={() => setShowCancelConfirm(true)} className="btn-secondary flex items-center gap-2 text-red-600"><XMarkIcon className="h-4 w-4" /> Withdraw proposal</button>
                </div>
            )}

            {/* Actions */}
            {canManage && goal.status === 'ACTIVE' && (
                <div className="flex flex-wrap gap-3 mb-4">
                    <button onClick={() => setShowEdit(true)} className="btn-secondary flex items-center gap-2">
                        <PencilIcon className="h-4 w-4" />
                        Correct or change
                    </button>
                    {needsActivation && (
                        <button onClick={() => setShowActivate(true)} className="btn-primary flex items-center gap-2">
                            <BoltIcon className="h-4 w-4" />
                            Activate Capital Calls
                        </button>
                    )}
                    <button onClick={handleComplete} disabled={actionLoading}
                        className="btn-secondary flex items-center gap-2">
                        <FlagIcon className="h-4 w-4" />
                        Mark Completed
                    </button>
                    <button onClick={() => setShowCancelConfirm(true)} disabled={actionLoading}
                        className="btn-secondary flex items-center gap-2 text-red-600">
                        <XMarkIcon className="h-4 w-4" />
                        Cancel Goal
                    </button>
                </div>
            )}

            {goal.fines_enabled !== undefined && goal.goal_type && goal.status === 'ACTIVE' && (
                <LateFinesCard goal={goal} canManage={canManage} onChange={() => setShowEdit(true)} />
            )}
            {goal.round2_fines_enabled !== undefined && goal.status === 'ACTIVE' && goal.fines_enabled !== false && goal.company_fines_enabled !== false && (
                <Round2FinesCard goal={goal} canManage={canManage} onChanged={loadGoal} />
            )}

            {/* v1.48.0 — no shareholder can pledge into this goal at all
                until its monthly call schedule exists. */}
            {needsActivation && (
                <div className="rounded-lg bg-amber-50 border border-amber-100 p-4 mb-4 flex items-start gap-3">
                    <BoltIcon className="h-5 w-5 text-amber-500 flex-shrink-0 mt-0.5" />
                    <div>
                        <p className="text-sm font-medium text-amber-800">
                            Capital calls aren't active for this goal yet
                        </p>
                        <p className="text-xs text-amber-700 mt-0.5">
                            {isCallBased
                                ? "This goal's monthly schedule hasn't been generated yet — no one can pledge into it until it is."
                                : "This goal was created before the pledge system existed, so shareholders have no monthly call to pledge into. An Admin/Treasurer can activate it above."}
                            {!canManage && ' Ask an Admin or Treasurer to activate it.'}
                        </p>
                    </div>
                </div>
            )}

            <div className="tab-bar" role="tablist">
                {tabs.map(t => (
                    <button key={t.key} role="tab" aria-selected={activeTab === t.key}
                        onClick={() => setTab(t.key)}
                        className={`tab ${activeTab === t.key ? 'tab-active' : ''}`}>
                        {t.label}
                        {t.count != null && <span className="ml-2 text-xs opacity-70">({t.count})</span>}
                    </button>
                ))}
            </div>

            {activeTab === 'summary' && (
                <SummaryPanel goal={goal} insights={insights} glance={glance} stats={isCallBased ? stats : null}
                    onTab={setTab} onPledge={(g) => setPledgeTarget(pledgeTargetFor(g))} />
            )}
            {activeTab === 'summary' && (
                <div className="mt-6"><LifecycleReportCard kind="capital-goal" id={goal.id} ended={['COMPLETED', 'CANCELLED'].includes(goal.status)} reloadKey={`${goal.status}${reloadKey}`} /></div>
            )}
            {activeTab === 'months' && <MonthsPanel goal={goal} monthlyCalls={monthlyCalls} />}
            {activeTab === 'pledgers' && <PledgersPanel key={reloadKey} goalId={goal.id} />}
            {activeTab === 'contributions' && <ContributionsPanel key={reloadKey} goal={goal} onChanged={refreshAll} />}
            {activeTab === 'investment' && <GoalInvestmentPanel goal={goal} onChanged={refreshAll} />}
            {activeTab === 'activity' && <ActivityPanel key={reloadKey} goalId={goal.id} />}

            <EditGoalModal
                isOpen={showEdit}
                onClose={() => setShowEdit(false)}
                onSuccess={refreshAll}
                goal={goal}
                currencies={currencies}
            />

            <ActivateCallScheduleModal
                isOpen={showActivate}
                onClose={() => setShowActivate(false)}
                onSuccess={refreshAll}
                goal={goal}
            />

            <PledgeModal
                isOpen={!!pledgeTarget}
                onClose={() => setPledgeTarget(null)}
                onSuccess={refreshAll}
                target={pledgeTarget}
                currencies={currencies}
            />

            <CancelGoalModal isOpen={showCancelConfirm} onClose={() => setShowCancelConfirm(false)} onSuccess={refreshAll} goal={goal} />
        </div>
    );
};

export default CapitalGoalDetailPage;
