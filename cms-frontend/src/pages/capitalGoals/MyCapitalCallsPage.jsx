// ============================================================
// MY CAPITAL CALLS PAGE (v1.43.0)
// A shareholder's personal "call on shares" dashboard: every open
// monthly call they can still pledge into (across every capital
// goal), and the full history of pledges they've already submitted.
// Submitting a pledge here does NOT move money — it just registers
// interest; it stays PENDING until a Treasurer approves the actual
// payment (Section: Capital Goal Calls).
// v1.93.0 — a round-1 pledge is accepted at once up to the equal share;
// the rest is reserved for round 2 (asked for only if the month falls
// short). "I have paid" tells the Treasurer a payment was made.
// ============================================================

import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { capitalGoalCallsAPI, accountsAPI } from '../../api/endpoints';
import { formatDate, formatNumber, getErrorMessage } from '../../utils/helpers';
import { PledgeModal, ClaimPaidModal, payMethodLabel } from './capitalGoalUi';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import ErrorMessage from '../../components/common/ErrorMessage';
import StatusBadge from '../../components/common/StatusBadge';
import { HandRaisedIcon } from '@heroicons/react/24/outline';

// ============================================================
// MY PLEDGES PANEL
// v1.78.0 — the page body on its own, so the Capital Goals hub can
// show it as its "My pledges" tab. The old address
// /capital-goals/my-calls still works (MyCapitalCallsPage below).
// PledgeModal now lives in capitalGoalUi.jsx (shared with the hub,
// the goal page and the dashboards).
// ============================================================
export const MyPledgesPanel = ({ onChanged = null }) => {
    const [myPledges, setMyPledges] = useState([]);
    const [openCalls, setOpenCalls] = useState([]);
    const [currencies, setCurrencies] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [pledgeTarget, setPledgeTarget] = useState(null);
    const [claiming, setClaiming] = useState(null);   // v1.93.0 — "I have paid"
    const [notice, setNotice] = useState(null);

    const load = useCallback(async () => {
        try {
            setLoading(true);
            const res = await capitalGoalCallsAPI.getMyPledges();
            setMyPledges(res.data.data.my_pledges || []);
            setOpenCalls(res.data.data.open_calls || []);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
        accountsAPI.getCurrencies().then(r => setCurrencies(r.data.data)).catch(() => {});
    }, [load]);

    // Calls I can still act on: not already pledged for this iteration,
    // and (for iteration 2) actually eligible.
    const actionableCalls = openCalls.filter(c => !c.already_pledged && c.eligible);
    const waitingCalls = openCalls.filter(c => !c.already_pledged && !c.eligible);
    // v1.48.0 — previously invisible: a call I've already pledged into
    // fell out of BOTH lists above with no trace, so "nothing open"
    // looked identical whether there was truly nothing anywhere, or
    // I'd simply already acted on everything currently open. Tracked
    // separately so the empty-state message can tell the two apart.
    const alreadyPledgedOpenCalls = openCalls.filter(c => c.already_pledged);

    const pledgeColumns = [
        { header: 'Reference', render: row => (
            <div>
                <span className="font-mono text-xs font-medium text-primary-700">{row.reference_code}</span>
                <span className="block text-[11px] text-gray-400">{formatDate(row.submitted_at)}</span>
            </div>
        ) },
        {
            header: 'Goal / Period',
            render: row => (
                <div>
                    <p className="text-sm font-medium text-gray-900">{row.goal_title}</p>
                    <p className="text-xs text-gray-400">{row.period}{row.iteration === 2 ? ' — Iteration 2' : ''}</p>
                </div>
            ),
        },
        {
            // v1.93.0 — what I pledged, what was accepted (owed), what is reserved for round 2
            header: 'Pledged → accepted',
            render: row => {
                const offered = parseFloat(row.offered_amount ?? row.pledged_amount);
                const reserved = parseFloat(row.reserved_amount || 0);
                return (
                    <div className="text-sm">
                        {row.reserve_in_pledge
                            // v1.97.0 — a month before v1.93: the reserve was asked for under the rule of the time, inside this pledge
                            ? <span className="text-gray-900">{formatNumber(row.pledged_amount)} → <span className="font-medium">{formatNumber(row.pledged_amount - reserved)} {row.currency_code}</span>
                                <span className="block text-[11px] text-gray-500 whitespace-normal max-w-[13rem]">+ {formatNumber(reserved)} reserve called (before v1.93) — {formatNumber(row.pledged_amount)} owed in all</span></span>
                        : row.source_pledge_id
                            ? <span className="text-gray-900">{formatNumber(row.pledged_amount)} {row.currency_code}<span className="block text-[11px] text-gray-400">you confirmed it in round 2</span></span>
                            : row.allocated_from_earlier
                                ? <span className="text-gray-900">{formatNumber(row.pledged_amount)} {row.currency_code}<span className="block text-[11px] text-gray-400">earlier money put on this month</span></span>
                                : <>
                                    {offered !== parseFloat(row.pledged_amount) && <span className="text-gray-400">{formatNumber(offered)} → </span>}
                                    <span className="text-gray-900 font-medium">{formatNumber(row.pledged_amount)} {row.currency_code}</span>
                                    {reserved > 0 && (
                                        <span className="block text-[11px] text-gray-500 whitespace-normal max-w-[13rem]">
                                            {formatNumber(reserved)} reserved for round 2 —{' '}
                                            {row.reserve_status === 'HELD' ? 'only asked for if the month falls short'
                                                : row.reserve_status === 'CALLED' ? `${formatNumber(row.reserve_called_amount)} confirmed in round 2`
                                                    : row.reserve_status === 'DROPPED' ? 'dropped (you could not give it, or did not answer)'
                                                        : 'not needed'}
                                        </span>
                                    )}
                                </>}
                    </div>
                );
            },
        },
        { header: 'Paid', render: row => <span className="text-sm text-green-600">{formatNumber(row.amount_settled)}</span> },
        {
            header: 'Status',
            render: row => (
                <div>
                    {/* v1.93.0 — a pledge accepted and not yet paid shows as Accepted */}
                    <StatusBadge status={row.status} label={row.status === 'PENDING' && row.accepted_at ? 'ACCEPTED' : null} />
                    {row.waiting_claim && (
                        <span className="block text-[11px] text-amber-700 mt-1 whitespace-normal max-w-[12rem]">
                            You said you paid {formatNumber(row.waiting_claim.amount)} on {formatDate(row.waiting_claim.paid_date)} ({payMethodLabel(row.waiting_claim.method)}) — waiting for the Treasurer
                        </span>
                    )}
                    {!row.waiting_claim && row.last_declined_claim && ['PENDING', 'PARTIAL'].includes(row.status) && (
                        <span className="block text-[11px] text-red-600 mt-1 whitespace-normal max-w-[12rem]">Not confirmed: {row.last_declined_claim.decline_reason}</span>
                    )}
                    {parseFloat(row.fines_outstanding || 0) > 0 && (
                        <Link to="/fines" className="block text-[11px] text-red-600 hover:underline mt-1">Late fine {formatNumber(row.fines_outstanding)} — see Fines</Link>
                    )}
                </div>
            ),
        },
        {
            header: 'Actions',
            render: row => (
                <div className="flex items-center gap-2 flex-wrap">
                    {/* v1.93.0 — tell the Treasurer a payment was made */}
                    {['PENDING', 'PARTIAL'].includes(row.status) && !row.waiting_claim && parseFloat(row.pledged_amount) > parseFloat(row.amount_settled) && (
                        <button onClick={() => setClaiming(row)}
                            className="text-xs text-green-700 font-medium px-2 py-1 rounded border border-green-200 hover:bg-green-50 transition-colors">
                            I have paid
                        </button>
                    )}
                    {row.waiting_claim && (
                        <button onClick={async () => {
                            try { await capitalGoalCallsAPI.withdrawClaim(row.waiting_claim.id); setNotice('Withdrawn.'); reload(); } catch (err) { setError(getErrorMessage(err)); }
                        }} className="text-xs text-gray-500 hover:text-gray-700 px-2 py-1 rounded border border-gray-200">
                            Withdraw
                        </button>
                    )}
                    {row.status === 'PENDING' && row.iteration === 1 && row.call_status === 'ITERATION_1' && parseFloat(row.amount_settled) === 0 && !row.allocated_from_earlier && (
                        <button
                            onClick={() => setPledgeTarget({
                                pledgeId: row.id, goal_title: row.goal_title, period: row.period,
                                pledged_amount: row.pledged_amount, offered_amount: row.offered_amount,
                                baseline_amount_snapshot: row.baseline_amount_snapshot, currency_id: row.currency_id,
                            })}
                            className="text-xs text-primary-700 hover:text-primary-800 font-medium px-2 py-1 rounded border border-primary-200 hover:bg-primary-50 transition-colors">
                            Edit
                        </button>
                    )}
                    <Link to={`/capital-goals/monthly-calls/${row.monthly_call_id}`}
                        className="text-xs text-gray-500 hover:text-gray-700">
                        View call
                    </Link>
                </div>
            ),
        },
    ];

    const reload = () => { load(); if (onChanged) onChanged(); };

    return (
        <div>
            {error && (
                <div className="mb-4">
                    <ErrorMessage message={error} onDismiss={() => setError(null)} />
                </div>
            )}
            {notice && <p className="mb-4 text-sm text-green-700" role="status">{notice}</p>}

            {/* Calls I can still pledge into */}
            <div className="card mb-6">
                <h3 className="section-title mb-4">Open Calls You Can Pledge Into</h3>
                {loading ? (
                    <p className="text-sm text-gray-400">Loading...</p>
                ) : actionableCalls.length === 0 ? (
                    <div className="flex items-center gap-3 py-4">
                        <HandRaisedIcon className="h-6 w-6 text-gray-300 flex-shrink-0" />
                        <p className="text-sm text-gray-400">
                            {alreadyPledgedOpenCalls.length > 0
                                ? "You've already pledged into everything that's currently open — check back once a new monthly call opens."
                                : waitingCalls.length > 0
                                    ? "Nothing you're eligible for right now — see below."
                                    : "Nothing open for you to pledge into right now — check back once a new monthly call opens."}
                        </p>
                    </div>
                ) : (
                    <div className="divide-y divide-gray-100">
                        {actionableCalls.map(call => (
                            <div key={`${call.id}-${call.iteration}`} className="flex items-center justify-between py-3 gap-4 flex-wrap">
                                <div className="min-w-0">
                                    <p className="text-sm font-medium text-gray-900">
                                        {call.goal_title}
                                        <span className="text-gray-400 font-normal"> — {call.period}{call.iteration === 2 ? ' (Iteration 2)' : ''}</span>
                                    </p>
                                    <p className="text-xs text-gray-400">
                                        {call.iteration === 1
                                            ? `Equal share: ${formatNumber(call.baseline)} ${call.currency_code} (accepted at once; anything above is reserved for round 2) — due ${formatDate(call.iteration1_deadline)}${call.fined_if_late === false ? ', no late fine applies' : ''}`
                                            : `Remaining balance call — due ${formatDate(call.iteration2_deadline)}${call.fined_if_late ? '' : ', no late fine applies'}`}
                                    </p>
                                </div>
                                <button onClick={() => setPledgeTarget(call)} className="btn-primary text-sm flex-shrink-0">
                                    Make Pledge
                                </button>
                            </div>
                        ))}
                    </div>
                )}
                {!loading && waitingCalls.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-gray-100">
                        <p className="text-xs text-gray-400 mb-2">
                            In round 2 (nobody pledges again — each member who reserved something above the equal share in round 1 is
                            asked to confirm, change or drop it; the question is in your To do list, and what you confirm appears in your pledges below):
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {waitingCalls.map(call => (
                                <span key={`${call.id}-${call.iteration}`} className="text-xs text-gray-400 bg-gray-50 rounded-lg px-2 py-1">
                                    {call.goal_title} — {call.period}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* My pledge history */}
            <DataTable
                columns={pledgeColumns}
                data={myPledges}
                loading={loading}
                emptyMessage="You haven't made any capital call pledges yet"
                searchable
                searchPlaceholder="Search my pledges..."
            />

            <ClaimPaidModal
                isOpen={!!claiming}
                onClose={() => setClaiming(null)}
                onSuccess={() => { setNotice('Thank you — the Treasurer will confirm the payment once it is seen in the account.'); reload(); }}
                pledge={claiming}
            />
            <PledgeModal
                isOpen={!!pledgeTarget}
                onClose={() => setPledgeTarget(null)}
                onSuccess={reload}
                target={pledgeTarget}
                currencies={currencies}
            />
        </div>
    );
};

// ============================================================
// MAIN PAGE — /capital-goals/my-calls (kept for old links and
// notifications; the hub's "My pledges" tab shows the same panel)
// ============================================================
const MyCapitalCallsPage = () => (
    <div>
        <PageHeader
            title="My Capital Calls"
            subtitle="Pledge into open monthly capital calls, and track every pledge you've made"
            showBack
            backTo="/capital-goals"
        />
        <MyPledgesPanel />
    </div>
);

export default MyCapitalCallsPage;
