// ============================================================
// useTodo (v1.96.0) — everything waiting for this person, in one list.
//
// "Smart before AI": fixed rules decide what goes on the list and in
// which order, so a later AI helper can take over the same steps.
//   1. what only I can do (sign, confirm attendance, confirm money
//      received, pay what I owe, give my e-signature consent), and
//   2. what my role must approve (the same lists the old dashboard's
//      "Pending approvals" read, each only if I hold the permission).
// Each item: { key, group: 'today'|'week'|'role', tint, title, sub,
//   action, to, date }.
// Nothing here changes data: every action opens the page that does it,
// so every rule there (second approver, closed months, consent…) holds.
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
    documentsAPI, meetingsAPI, requisitionsAPI, capitalGoalsAPI, capitalGoalCallsAPI, esignConsentAPI,
    usersAPI, investmentsAPI, grantsAPI, loansAPI, serviceFeesAPI, moneyApprovalsAPI, lawsAPI, budgetAPI, backupsAPI,
} from '../api/endpoints';

export const TODO_CHANGED = 'cms:todo-changed';
const money = (code, n) => `${code || ''} ${Number(n || 0).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`.trim();
const dayOf = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); // v1.101.0
const days = (d) => (d ? Math.ceil((new Date(`${String(d).slice(0, 10)}T23:59:59`) - new Date()) / 86400000) : null);

export default function useTodo({ enabled = true } = {}) {
    const { user, hasPermission, hasRole } = useAuth();
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        if (!user) return;
        const jobs = [];
        const add = (promise, map) => jobs.push(promise.then((r) => map(r.data.data)).catch(() => []));

        // ---- mine ----
        add(documentsAPI.getPendingSignatures(), (rows) => (rows || []).map((r) => ({
            key: `doc-${r.target_type}-${r.target_id}`, group: 'today', tint: 'violet',
            title: `Sign: ${r.title}`, sub: r.subtitle || 'Waiting for your signature', action: 'Sign', to: '/documents?tab=pending-signatures',
        })));
        add(meetingsAPI.getMyActions(), (d) => [
            ...((d && d.sign_resolutions) || []).map((r) => ({
                key: `res-${r.id}`, group: 'today', tint: 'violet',
                title: `Sign resolution ${r.resolution_number || ''}`.trim(), sub: r.title, action: 'Sign', to: '/meetings', date: r.created_at,
            })),
            ...((d && d.confirm_attendance) || []).map((m) => ({
                key: `att-${m.id}`, group: 'today', tint: 'teal',
                title: `Confirm attendance — ${m.title}`, sub: `${m.meeting_date || ''}${m.start_time ? `, ${String(m.start_time).slice(0, 5)}` : ''}`,
                action: 'Confirm', to: `/meetings/${m.id}`, date: m.meeting_date,
            })),
            ...((d && d.filings_due) || []).map((r) => ({
                key: `file-${r.id}`, group: 'role', tint: r.overdue ? 'red' : 'warn',
                title: `File resolution ${r.resolution_number} with URSB`, sub: `${r.title}${r.filing_due_date ? ` · due ${String(r.filing_due_date).slice(0, 10)}` : ''}`,
                action: 'Open', to: '/meetings', date: r.filing_due_date,
            })),
            // v1.101.0 — the company's own meetings
            ...((d && d.my_points) || []).map((a) => {
                const left = days(a.due_date);
                return {
                    key: `point-${a.id}`, group: a.late || (left !== null && left <= 3) ? 'today' : 'week', tint: a.late ? 'red' : left !== null && left <= 3 ? 'warn' : 'blue',
                    title: a.action, sub: `${a.late ? `It was due on ${dayOf(a.due_date)}` : a.due_date ? `Due on ${dayOf(a.due_date)}` : 'No day set'} · ${a.meeting_title}`,
                    action: a.late || left === null || left <= 3 ? 'Mark as done' : 'Open', to: `/meetings/${a.meeting_id}?tab=points`, date: a.due_date || '9998',
                };
            }),
            ...((d && d.answer_meetings) || []).map((m) => ({
                key: `coming-${m.id}`, group: 'week', tint: 'teal', title: `Are you coming? ${m.title}`, sub: `${dayOf(m.meeting_date)}, ${String(m.start_time).slice(0, 5)}`, action: 'Answer', to: `/meetings/${m.id}`, date: m.meeting_date,
            })),
            ...((d && d.minutes_to_write) || []).map((m) => ({
                key: `minutes-${m.id}`, group: 'week', tint: 'warn', title: `Write the minutes: ${m.title}`, sub: `Held on ${dayOf(m.meeting_date)}`, action: 'Write', to: `/meetings/${m.id}/minutes`, date: m.meeting_date,
            })),
        ]);
        add(requisitionsAPI.getMine(), (rows) => (rows || []).filter((q) => q.status === 'RELEASED').map((q) => ({
            key: `req-${q.id}`, group: 'week', tint: 'blue',
            title: `Confirm you received ${money(q.currency_code, q.amount)}`, sub: `Requisition ${q.reference_code || ''}`.trim(),
            action: 'I received it', to: '/requisitions?tab=mine', date: q.released_at || q.updated_at,
        })));
        add(capitalGoalsAPI.getOverview(), (d) => {
            const out = [];
            ((d && d.me && d.me.owed) || []).forEach((o) => {
                const left = days(o.pay_by || o.deadline);
                out.push({
                    key: `owe-${o.pledge_id}`, group: o.overdue || (left !== null && left <= 7) ? 'today' : 'week', tint: o.overdue ? 'red' : 'warn',
                    title: `Pay ${money(o.currency_code, o.owed)} — ${o.goal_title}`,
                    sub: o.overdue ? `The ${o.period} call is past its deadline` : `The ${o.period} call · ${left} day${left === 1 ? '' : 's'} left`,
                    action: 'Pay', to: `/capital-goals/pledge/${o.monthly_call_id}`, date: o.pay_by || o.deadline,
                });
            });
            ((d && d.goals) || []).forEach((g) => {
                const c = g.current_call;
                if (c && c.can_pledge && !c.my_pledge) {
                    out.push({
                        key: `pledge-${c.id}`, group: 'week', tint: 'blue',
                        title: `Pledge for ${g.title}`, sub: `${c.period} call${c.baseline ? ` · your equal share ${money(g.currency_code, c.baseline)}` : ''}`,
                        action: 'Pledge', to: `/capital-goals/pledge/${c.id}`, date: c.pay_by,
                    });
                }
            });
            if (d && d.approvals && d.approvals.count) {
                out.push({ key: 'cg-approvals', group: 'role', tint: 'blue', title: `${d.approvals.count} pledge item(s) to review`, sub: 'Capital goals', action: 'Review', to: '/capital-goals?tab=approvals' });
            }
            return out;
        });
        // v1.97.0 — round 2: confirm, change or drop the reserve asked of me
        add(capitalGoalCallsAPI.getMyReserveRequests(), (d) => ((d && d.requests) || []).filter((q) => q.status === 'WAITING' && q.can_answer !== false).map((q) => ({
            key: `r2-${q.id}`, group: 'today', tint: 'violet',
            title: q.kind === 'ADD_MORE'
                ? `${q.period} is still short — can you add more?`
                : `Round 2: can you still give ${money(q.currency_code, q.asked_amount)}?`,
            sub: `${q.goal_title} · answer by ${q.answer_by}${q.kind === 'ADD_MORE' ? ' · optional' : ' · no answer = dropped'}`,
            action: 'Answer', to: `/capital-goals/reserve/${q.id}`, date: q.answer_by,
        })));
        add(esignConsentAPI.getMine(), (d) => (d && ['NONE', 'EXPIRED', 'WITHDRAWN', 'EXPIRING'].includes(d.state) ? [{
            key: 'esign', group: d.state === 'EXPIRING' ? 'week' : 'today', tint: d.state === 'EXPIRING' ? 'warn' : 'red',
            title: d.state === 'EXPIRING' ? 'Renew your consent to electronic signatures' : 'Give your consent to electronic signatures',
            sub: d.state === 'EXPIRING' ? `It runs out on ${d.valid_until}` : 'Needed before you sign anything',
            action: d.state === 'EXPIRING' ? 'Renew' : 'Give consent', to: '/profile?tab=signature',
        }] : []));

        // ---- my role ----
        if (hasPermission('CAPITAL_GOAL_MANAGE')) {
            add(capitalGoalCallsAPI.getClaims('WAITING'), (rows) => (rows || []).map((c) => ({
                key: `claim-${c.id}`, group: 'role', tint: 'ok',
                title: `${c.member_name || 'A member'} says they paid ${money(c.currency_code, c.amount)}`, sub: 'Confirm or decline "I have paid"',
                action: 'Check', to: c.monthly_call_id ? `/capital-goals/monthly-calls/${c.monthly_call_id}` : '/capital-goals?tab=approvals', date: c.created_at,
            })));
        }
        add(moneyApprovalsAPI.getAll({ status: 'PENDING' }), (rows) => (rows || []).map((m) => ({
            key: `held-${m.id}`, group: 'role', tint: 'blue',
            title: `Approve: ${m.description || m.kind || 'money entry'}`, sub: m.amount ? money(m.currency_code, m.amount) : 'Held for a second approver',
            action: 'Review', to: '/money-approvals', date: m.created_at,
        })));
        if (hasRole('Director')) {
            // v1.99.0 — a budget waiting for a Director
            add(budgetAPI.waiting(), (rows) => (rows || []).map((b) => ({
                key: `budget-${b.id}`, group: 'role', tint: 'blue', title: `Approve the budget ${b.label}`, sub: `Prepared by ${b.prepared_by_name}`, action: 'Review', to: `/budget?year=${b.end_year}`, date: b.submitted_at,
            })));
            // v1.98.0 — capital goals and documents waiting for a Director
            add(capitalGoalsAPI.getAllChanges('PENDING'), (rows) => (rows || []).filter((c) => c.can_decide).map((c) => ({
                key: `goal-change-${c.id}`, group: 'role', tint: 'blue',
                title: `${{ ADOPT: 'Approve new goal', EDIT: 'Approve goal change', CANCEL: 'Approve goal cancellation' }[c.kind]}: ${c.title}`,
                sub: `Asked by ${c.requested_by_name}`, action: 'Review', to: `/capital-goals/${c.capital_goal_id}`, date: c.requested_at,
            })));
            add(documentsAPI.getUnused('PENDING'), (rows) => (rows || []).filter((d) => d.can_decide).map((d) => ({
                key: `unused-${d.id}`, group: 'role', tint: 'blue', title: `Not in use any more? ${d.title}`, sub: `${d.reference_code} · asked by ${d.unused_by_name}`, action: 'Review', to: '/documents?tab=unused', date: d.unused_at,
            })));
            add(lawsAPI.getAll(), (d) => ((d && d.acts) || []).flatMap((a) => (a.versions || [])
                .filter((v) => v.status === 'PENDING_APPROVAL' && v.prepared_by !== user.id)
                .map((v) => ({
                    key: `law-${v.id}`, group: 'role', tint: 'blue',
                    title: `Approve: ${v.citation || a.short_title}`, sub: 'Laws · a new version waits for a Director', action: 'Review', to: '/laws',
                }))));
        }
        // v1.102.0 — backups: approve a place, prove the password, what went wrong
        if (hasRole(['Admin', 'Director'])) {
            add(backupsAPI.waiting(), (rows) => (rows || []).map(({ mine, ...r }) => ({ ...r, group: mine ? 'week' : r.tint === 'red' ? 'today' : 'role' })));
        }
        if (hasPermission('ROLE_ASSIGN')) {
            add(usersAPI.getRoleRequests({ status: 'PENDING' }), (rows) => (rows || []).map((r) => ({
                key: `role-${r.id}`, group: 'role', tint: 'blue', title: `${r.user.first_name} ${r.user.last_name} asks for ${r.role.name}`, sub: 'Role request', action: 'Review', to: '/users', date: r.created_at,
            })));
        }
        if (hasPermission('INVESTMENT_APPROVE')) {
            add(investmentsAPI.getAll({ status: 'PENDING' }), (rows) => (rows || []).map((r) => ({ key: `inv-${r.id}`, group: 'role', tint: 'blue', title: `Approve investment: ${r.name}`, sub: 'Investments', action: 'Review', to: '/investments', date: r.created_at })));
        }
        if (hasPermission('GRANT_APPROVE')) {
            add(grantsAPI.getAll({ status: 'PENDING' }), (rows) => (rows || []).map((r) => ({ key: `grant-${r.id}`, group: 'role', tint: 'blue', title: `Approve grant: ${r.title}`, sub: 'Grants', action: 'Review', to: '/grants', date: r.created_at })));
        }
        if (hasPermission('LOAN_APPROVE')) {
            add(loansAPI.getAllReceived({ status: 'PENDING' }), (rows) => (rows || []).map((r) => ({ key: `loanr-${r.id}`, group: 'role', tint: 'blue', title: `Approve loan from ${r.lender_name}`, sub: 'Loans', action: 'Review', to: '/loans', date: r.created_at })));
            add(loansAPI.getAllGiven({ status: 'PENDING' }), (rows) => (rows || []).map((r) => ({ key: `loang-${r.id}`, group: 'role', tint: 'blue', title: `Approve loan to ${r.borrower_name}`, sub: 'Loans', action: 'Review', to: '/loans', date: r.created_at })));
        }
        if (hasPermission('SERVICE_FEE_MANAGE')) {
            add(serviceFeesAPI.listPaymentRequests({ status: 'PENDING' }), (rows) => (rows || []).map((r) => ({ key: `sfpr-${r.id}`, group: 'role', tint: 'blue', title: `${r.user_name} asks to be paid`, sub: 'Service fees', action: 'Review', to: '/service-fees', date: r.created_at })));
            add(serviceFeesAPI.listAdvances({ status: 'PENDING' }), (rows) => (rows || []).map((r) => ({ key: `sfadv-${r.id}`, group: 'role', tint: 'blue', title: `${r.user_name} asks for an advance of ${money(r.currency_code, r.amount)}`, sub: 'Service fees', action: 'Review', to: '/service-fees', date: r.created_at })));
        }

        const all = (await Promise.all(jobs)).flat();
        const seen = new Set();
        const rank = { red: 0, violet: 1, teal: 2, warn: 3, ok: 4, blue: 5 };
        const sorted = all.filter((i) => (seen.has(i.key) ? false : seen.add(i.key))).sort((a, b) =>
            (rank[a.tint] ?? 9) - (rank[b.tint] ?? 9) || String(a.date || '9999').localeCompare(String(b.date || '9999')));
        setItems(sorted);
        setLoading(false);
    }, [user, hasPermission, hasRole]);

    useEffect(() => {
        if (!enabled) return undefined;
        load();
        const again = () => load();
        window.addEventListener(TODO_CHANGED, again);
        window.addEventListener('cms:esign-consent-changed', again);
        const t = setInterval(load, 120000);
        return () => { window.removeEventListener(TODO_CHANGED, again); window.removeEventListener('cms:esign-consent-changed', again); clearInterval(t); };
    }, [enabled, load]);

    return { items, loading, reload: load, count: items.length };
}
