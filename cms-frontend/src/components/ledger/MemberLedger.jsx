// ============================================================
// SIDE FUND / SAVINGS LEDGER (v1.98.0)
//
// One component for both: every movement with its date, reference, money
// in, money out and the balance after it. Everyone sees their own; the
// Treasurer, Assistant Treasurer, Directors and Admin can switch to the
// whole fund or to one member. Reversals are lines of their own, and the
// reversed payment is marked, so nothing disappears.
//
//   <MemberLedger api={sideFundAPI} fund="side" />
//   <MemberLedger api={savingsAPI} fund="savings" />
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownTrayIcon, PrinterIcon, CheckCircleIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../contexts/AuthContext';
import ErrorMessage from '../common/ErrorMessage';
import { formatDate, formatNumber, getErrorMessage } from '../../utils/helpers';
import { docKit, downloadBlob, printDocument } from '../../utils/exportUtils';

const KIND = {
    PAYMENT: ['Payment', 'badge-green'], DEPOSIT: ['Deposit', 'badge-green'], TOP_UP: ['Top-up', 'badge-green'], DIVIDEND: ['Dividend', 'badge-green'],
    SIDE_FUND: ['From side fund', 'badge-green'], DEPOSIT_REFUND: ['Deposit refund', 'badge-green'], REVERSAL: ['Reversal', 'badge-red'], SPENDING: ['Spending', 'badge-yellow'],
    HANDOUT: ['Paid out', 'badge-yellow'], TO_CAPITAL: ['To shares', 'badge-blue'], EXCHANGE: ['Exchange', 'badge-blue'], FINES: ['Fines', 'badge-yellow'],
    LEFT: ['Left the fund', 'badge-gray'], OPENING: ['Earlier', 'badge-gray'],
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const csvCell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s).replace(/"/g, '""')}"`; };

const Figure = ({ label, value, sub, tone }) => (
    <div className="card !p-4">
        <p className="text-xs text-gray-500">{label}</p>
        <p className={`text-xl font-bold tabular-nums mt-0.5 ${tone === 'good' ? 'text-green-700' : tone === 'bad' ? 'text-red-600' : 'text-gray-900'}`}>{value}</p>
        {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
    </div>
);

const printLedger = ({ title, who, period, l, showMember }) => {
    const { fmt } = docKit;
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(title)}</title><style>${docKit.getBaseStyles()}</style></head><body><div class="page">
        ${docKit.letterhead(title, who, new Date())}
        <div class="doc-title">${esc(title)}</div><div class="doc-subtitle">${esc(who)} — ${esc(period)}</div>
        <div class="section"><table><thead><tr><th>Date</th><th>Reference</th>${showMember ? '<th>Member</th>' : ''}<th>What</th><th class="text-right">In</th><th class="text-right">Out</th><th class="text-right">Balance</th></tr></thead><tbody>
        <tr><td></td><td></td>${showMember ? '<td></td>' : ''}<td>Balance before</td><td></td><td></td><td class="text-right">${fmt.amount(l.opening)}</td></tr>
        ${l.rows.map((r) => `<tr><td>${fmt.date(r.date)}</td><td class="font-mono">${esc(r.reference || '—')}</td>${showMember ? `<td>${esc(r.member || '—')}</td>` : ''}<td>${esc(r.text)}${r.reversed ? ' (reversed)' : ''}</td>
            <td class="text-right">${r.in ? fmt.amount(r.in) : ''}</td><td class="text-right">${r.out ? fmt.amount(r.out) : ''}</td><td class="text-right">${fmt.amount(r.balance)}</td></tr>`).join('')}
        <tr class="total-row"><td colspan="${showMember ? 4 : 3}">TOTAL (${esc(l.currency_code || '')})</td><td class="text-right">${fmt.amount(l.total_in)}</td><td class="text-right">${fmt.amount(l.total_out)}</td><td class="text-right">${fmt.amount(l.closing)}</td></tr>
        </tbody></table></div>${docKit.footer()}</div></body></html>`;
    printDocument(html, title);
};

// v1.102.1 — what does not add up, name by name, and the two things that
// can be settled here by the Treasurer or the Admin.
const ToSettle = ({ l, api, people, onDone }) => {
    const { hasRole } = useAuth();
    const may = hasRole('Admin') || hasRole('Treasurer');
    const [pick, setPick] = useState({});
    const [sure, setSure] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const act = async (go) => { setBusy(true); setError(null); try { await go(); onDone(); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); } };
    const cur = l.currency_code;
    if (!l.differ?.length && !l.unknown?.length) return null;
    return (
        <div className="card !p-4 space-y-3">
            <h3 className="section-title">What does not add up</h3>
            {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
            {l.unknown.map((u) => (
                <div key={u.tx} className="border-t border-gray-100 pt-3">
                    <p className="text-sm font-semibold text-gray-900">{formatNumber(u.amount)} {cur} on {formatDate(u.date)}: whose savings are these?</p>
                    <p className="text-xs text-gray-500 break-words">{u.text} · <span className="font-mono">{u.reference}</span></p>
                    {may ? (
                        <div className="flex flex-wrap gap-2 mt-2">
                            <select className="input !w-auto !py-1.5 text-sm" aria-label="Member" value={pick[u.tx] || ''} onChange={(e) => setPick({ ...pick, [u.tx]: Number(e.target.value) })}><option value="">Choose the member…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                            <button type="button" className="btn-primary !py-1.5 text-sm" disabled={busy || !pick[u.tx]} onClick={() => act(() => api.tieDeposit(u.tx, pick[u.tx]))}>Put under this member</button>
                        </div>
                    ) : <p className="text-xs text-gray-500 mt-1">The Treasurer or the Admin says whose it is.</p>}
                </div>
            ))}
            {l.differ.map((d) => (
                <div key={d.user_id} className="border-t border-gray-100 pt-3">
                    <p className="text-sm font-semibold text-gray-900">{d.name}: the movements come to {formatNumber(d.ledger)}, the balance is {formatNumber(d.kept)}</p>
                    <p className="text-xs text-gray-500">{d.reversed_kept ? 'A deposit was reversed at the bank account, but it was never taken off this balance.' : l.unknown.length ? 'A deposit above may belong here.' : `${formatNumber(Math.abs(d.gap))} ${cur} ${d.gap > 0 ? 'more on the balance than in the movements' : 'less on the balance than in the movements'}. No record explains it, so the Admin has to look at it.`}</p>
                    {d.reversed_kept && may && <button type="button" className="btn-secondary !py-1.5 text-sm mt-2" disabled={busy} onClick={() => (sure === d.reversed_kept ? act(() => api.settleDeposit(d.reversed_kept)) : setSure(d.reversed_kept))}>{sure === d.reversed_kept ? 'Yes, lower this balance' : 'Take it off the balance'}</button>}
                </div>
            ))}
        </div>
    );
};

const OneLedger = ({ l, fund, data, who, period }) => {
    const showMember = data.scope === 'ALL';
    const partly = l.agrees && (l.differ?.length || l.unknown?.length); // the total is right, one member's part is not
    const cur = l.currency_code || '';
    const title = `${fund === 'side' ? 'Side Fund' : 'Savings'} Ledger${fund === 'side' ? '' : ` ${cur}`}`;
    const rows = [...l.rows].reverse(); // newest first on the screen
    const csv = () => {
        const head = ['Date', 'Reference', ...(showMember ? ['Member'] : []), 'Type', 'What', `In ${cur}`, `Out ${cur}`, `Balance ${cur}`, 'Reversed'];
        const lines = [head, ['', '', ...(showMember ? [''] : []), '', 'Balance before', '', '', l.opening, ''],
            ...l.rows.map((r) => [r.date, r.reference || '', ...(showMember ? [r.member || ''] : []), (KIND[r.kind] || [r.kind])[0], r.text, r.in || '', r.out || '', r.balance, r.reversed ? 'yes' : ''])];
        downloadBlob(new Blob(['\ufeff', lines.map((x) => x.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${title} - ${who}.csv`.replace(/[^\p{L}\p{N} ._-]/gu, ''));
    };
    return (
        <section className="space-y-4">
            {data.ledgers && <h3 className="section-title">{cur} savings</h3>}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Figure label="Balance now" value={`${formatNumber(l.balance_now)} ${cur}`} />
                <Figure label="Money in" value={formatNumber(l.total_in)} sub="in this period" tone="good" />
                <Figure label="Money out" value={formatNumber(l.total_out)} sub="in this period, with reversals" />
                {l.standing ? <Figure label="Credit for later months" value={formatNumber(l.standing.credit)} sub={l.standing.unpaid > 0 ? `${formatNumber(l.standing.unpaid)} still unpaid` : 'no month unpaid'} tone={l.standing.unpaid > 0 ? 'bad' : undefined} />
                    : l.interest_waiting !== undefined ? <Figure label="Interest earned" value={formatNumber(l.interest_waiting)} sub={`not paid out yet · ${formatNumber(l.interest_paid)} paid`} />
                        : <Figure label="Balance before" value={formatNumber(l.opening)} sub="this period" />}
            </div>
            <p className={`flex items-start gap-2 text-sm rounded-lg px-3 py-2 ${partly ? 'bg-yellow-50 text-yellow-800' : l.agrees ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}>
                {l.agrees && !partly ? <CheckCircleIcon className="h-5 w-5 flex-shrink-0" /> : <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0" />}
                <span>{partly ? 'The whole ledger adds up, but not yet for every member. See below.' : l.agrees ? 'The ledger adds up to the balance the system keeps.' : `The ledger adds up to ${formatNumber(l.balance_now)}, but the system keeps ${formatNumber(l.balance_kept)}. ${l.differ?.length || l.unknown?.length ? 'Where it comes from is listed below.' : 'Please tell the Admin.'}`}</span>
            </p>

            <div className="card !p-0 overflow-hidden">
                <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-3 border-b border-gray-100">
                    <p className="text-sm font-semibold text-gray-900">{l.rows.length} movement{l.rows.length === 1 ? '' : 's'}</p>
                    <div className="flex gap-2">
                        <button type="button" className="btn-secondary !py-1.5 text-xs flex items-center gap-1.5" onClick={() => printLedger({ title, who, period, l, showMember })}><PrinterIcon className="h-4 w-4" /> Print or PDF</button>
                        <button type="button" className="btn-secondary !py-1.5 text-xs flex items-center gap-1.5" onClick={csv}><ArrowDownTrayIcon className="h-4 w-4" /> Excel (CSV)</button>
                    </div>
                </div>
                {rows.length === 0 && <p className="text-sm text-gray-500 px-4 py-8 text-center">No movements in this period.</p>}
                {/* phone: one block per movement */}
                <ul className="md:hidden divide-y divide-gray-100">
                    {rows.map((r, i) => (
                        <li key={i} className="px-4 py-3">
                            <div className="flex justify-between gap-3">
                                <div className="min-w-0">
                                    <p className={`text-sm font-semibold text-gray-900 ${r.reversed ? 'line-through text-gray-500' : ''}`}>{r.member || r.text}</p>
                                    <p className="text-xs text-gray-500">{formatDate(r.date)}{r.member ? ` · ${r.text}` : ''}</p>
                                    {r.reference && <p className="font-mono text-[11px] text-gray-500 break-all">{r.reference}</p>}
                                    {r.reversed && <span className="badge-gray mt-1 inline-block">Reversed</span>}
                                </div>
                                <div className="text-right flex-shrink-0">
                                    <p className={`text-sm font-bold tabular-nums ${r.in ? 'text-green-700' : 'text-red-600'}`}>{r.in ? `+${formatNumber(r.in)}` : `−${formatNumber(r.out)}`}</p>
                                    <p className="text-xs text-gray-500 tabular-nums">{formatNumber(r.balance)}</p>
                                </div>
                            </div>
                        </li>
                    ))}
                </ul>
                <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead><tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                            <th scope="col" className="px-4 py-2 font-medium">Date</th><th scope="col" className="px-4 py-2 font-medium">Reference</th>{showMember && <th scope="col" className="px-4 py-2 font-medium">Member</th>}
                            <th scope="col" className="px-4 py-2 font-medium">What</th><th scope="col" className="px-4 py-2 font-medium text-right">In</th><th scope="col" className="px-4 py-2 font-medium text-right">Out</th><th scope="col" className="px-4 py-2 font-medium text-right">Balance</th></tr></thead>
                        <tbody className="divide-y divide-gray-50">
                            {rows.map((r, i) => (
                                <tr key={i} className="align-top">
                                    <td className="px-4 py-2.5 whitespace-nowrap text-gray-700">{formatDate(r.date)}</td>
                                    <td className="px-4 py-2.5 font-mono text-xs">{r.tx && r.reference && showMember ? <Link className="text-primary-700 hover:underline" to={`/find/${encodeURIComponent(r.reference)}`}>{r.reference}</Link> : (r.reference || '—')}</td>
                                    {showMember && <td className="px-4 py-2.5 text-gray-900">{r.member || '—'}</td>}
                                    <td className="px-4 py-2.5"><span className={`${(KIND[r.kind] || [])[1] || 'badge-gray'} mr-2`}>{(KIND[r.kind] || [r.kind])[0]}</span><span className={r.reversed ? 'line-through text-gray-500' : 'text-gray-700'}>{r.text}</span>{r.reversed && <span className="text-xs text-gray-500"> · reversed</span>}</td>
                                    <td className="px-4 py-2.5 text-right tabular-nums text-green-700">{r.in ? formatNumber(r.in) : ''}</td>
                                    <td className="px-4 py-2.5 text-right tabular-nums text-red-600">{r.out ? formatNumber(r.out) : ''}</td>
                                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-gray-900">{formatNumber(r.balance)}</td>
                                </tr>
                            ))}
                            {l.opening !== 0 && <tr><td className="px-4 py-2.5 text-gray-500" colSpan={showMember ? 6 : 5}>Balance before this period</td><td className="px-4 py-2.5 text-right tabular-nums text-gray-500">{formatNumber(l.opening)}</td></tr>}
                        </tbody>
                    </table>
                </div>
            </div>

            {l.interest && l.interest.length > 0 && (
                <details className="card !p-4"><summary className="cursor-pointer text-sm font-semibold text-gray-900">Interest earned, month by month</summary>
                    <ul className="mt-2 divide-y divide-gray-50 text-sm">{l.interest.map((m) => <li key={m.month} className="flex justify-between py-1.5"><span className="text-gray-500">{m.month}</span><span className="tabular-nums">{formatNumber(m.amount)}</span></li>)}</ul>
                </details>
            )}
        </section>
    );
};

const MembersTable = ({ members, fund, onPick }) => {
    if (!members || !members.length) return null;
    return (
        <div className="card">
            <h3 className="section-title mb-2">Member by member</h3>
            <ul className="divide-y divide-gray-100">
                {members.map((m) => (
                    <li key={m.user_id}>
                        <button type="button" onClick={() => onPick(m.user_id)} className="w-full flex items-center justify-between gap-3 py-2.5 text-left hover:bg-gray-50 rounded px-1 min-h-[44px]">
                            <span className="text-sm font-medium text-primary-700">{m.name}</span>
                            <span className="text-right text-sm tabular-nums">
                                <strong>{formatNumber(fund === 'side' ? m.total : m.balance)}</strong>
                                <span className="block text-xs text-gray-500">{fund === 'side' ? `${m.credit > 0 ? `credit ${formatNumber(m.credit)} · ` : ''}${m.unpaid > 0 ? `${formatNumber(m.unpaid)} unpaid` : 'nothing unpaid'}` : `${formatNumber(m.interest)} interest`}</span>
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
};

const MemberLedger = ({ api, fund }) => {
    const { hasRole } = useAuth();
    const officer = ['Treasurer', 'Assistant Treasurer', 'Director', 'Admin'].some((r) => hasRole(r));
    const [who, setWho] = useState(() => (officer && new URLSearchParams(window.location.search).get('who') === 'all' ? 'all' : 'me')); // 'me' | 'all' | user id
    const [range, setRange] = useState({ from: '', to: '' });
    const [data, setData] = useState(null);
    const [people, setPeople] = useState([]);
    const [error, setError] = useState(null);

    const load = useCallback(async () => {
        setError(null);
        const params = { from: range.from || undefined, to: range.to || undefined };
        try {
            const r = who === 'me' ? await api.getMyLedger(params) : who === 'all' ? await api.getLedger(params) : await api.getMemberLedger(who, params);
            const d = r.data.data;
            setData(d);
            if (d.scope === 'ALL') {
                const m = new Map();
                (d.members || (d.ledgers || []).flatMap((l) => l.members || [])).forEach((x) => m.set(x.user_id, x.name));
                setPeople([...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
            }
        } catch (e) { setError(getErrorMessage(e)); setData(null); }
    }, [api, who, range]);
    useEffect(() => { load(); }, [load]);

    const ledgers = useMemo(() => (data ? (data.ledgers || [data]) : []), [data]);
    const whoText = !data ? '' : data.scope === 'ALL' ? 'Every member' : data.member_name;
    const period = range.from || range.to ? `${range.from ? `from ${formatDate(range.from)}` : ''} ${range.to ? `to ${formatDate(range.to)}` : ''}`.trim() : 'all movements';

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-end gap-3">
                {officer && (
                    <div>
                        <span className="label">Whose</span>
                        <div className="flex gap-2 flex-wrap">
                            {[['me', 'Mine'], ['all', 'Every member']].map(([k, t]) => (
                                <button key={k} type="button" aria-pressed={who === k} onClick={() => setWho(k)} className={`chip-filter ${who === k ? 'chip-filter-active' : ''}`}>{t}</button>
                            ))}
                            {people.length > 0 && (
                                <select className="input !w-auto !py-1.5 text-sm" aria-label="One member" value={typeof who === 'number' ? who : ''} onChange={(e) => setWho(e.target.value ? Number(e.target.value) : 'all')}>
                                    <option value="">One member…</option>
                                    {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                </select>
                            )}
                        </div>
                    </div>
                )}
                <div className="flex gap-2">
                    <div><label className="label" htmlFor={`led-from-${fund}`}>From</label><input id={`led-from-${fund}`} type="date" className="input !py-1.5 text-sm" value={range.from} max={range.to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></div>
                    <div><label className="label" htmlFor={`led-to-${fund}`}>To</label><input id={`led-to-${fund}`} type="date" className="input !py-1.5 text-sm" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></div>
                </div>
                {(range.from || range.to) && <button type="button" className="text-sm text-primary-700 underline pb-2" onClick={() => setRange({ from: '', to: '' })}>Show all</button>}
            </div>
            {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
            {!data && !error && <p className="text-sm text-gray-500">Loading…</p>}
            {data && <h2 className="text-base font-bold text-gray-900">{whoText}</h2>}
            {data && ledgers.length === 0 && <p className="card text-sm text-gray-500 text-center py-8">No savings yet.</p>}
            {data && ledgers.map((l) => (
                <div key={l.currency_code || 'one'} className="space-y-5">
                    <OneLedger l={l} fund={fund} data={data} who={whoText} period={period} />
                    {fund === 'savings' && <ToSettle l={l} api={api} people={people} onDone={load} />}
                    {data.scope === 'ALL' && <MembersTable members={l.members || data.members} fund={fund} onPick={setWho} />}
                </div>
            ))}
            {data && data.fixed_term && data.fixed_term.length > 0 && (
                <div className="card">
                    <h3 className="section-title mb-1">Fixed-term savings</h3>
                    <p className="text-xs text-gray-500 mb-2">Kept apart: paid back in full on their own date, so they are not in the balance above.</p>
                    <ul className="divide-y divide-gray-100 text-sm">{data.fixed_term.map((f) => (
                        <li key={f.id} className="flex justify-between gap-3 py-2"><span>{data.scope === 'ALL' ? `${f.member} · ` : ''}{formatDate(f.date)} to {formatDate(f.maturity)}<span className="block font-mono text-[11px] text-gray-500">{f.reference_code}</span></span>
                            <span className="text-right tabular-nums">{formatNumber(f.principal_amount)} {f.currency_code}<span className="block text-xs text-gray-500">{f.status.toLowerCase()}</span></span></li>))}</ul>
                </div>
            )}
        </div>
    );
};

export default MemberLedger;
