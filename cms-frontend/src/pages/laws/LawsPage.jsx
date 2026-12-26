// ============================================================
// LAWS (v1.94.0) — Office › Laws
//
// Requested directly (21 Dec 2026), after URSB asked for the Companies
// Act to be cited as Cap. 106:
//   "lets make a version of the system that can switch to a current act
//    or a later, including the sectioning where i just have to revise a
//    new development and adopt it in the system without loosing how the
//    later was structured … throughout the system".
//
// Each Act the system cites (Companies Act, Income Tax Act, Tax
// Procedures Code Act) with:
//   • the version in use — its citation, heading, and the section number
//     of every provision the system cites;
//   • a version being prepared (Secretary / Assistant Secretary / Admin):
//     a copy of the one in use (or of an earlier one), changed here and
//     sent to the Directors;
//   • a version waiting for a Director, who approves (it is then used for
//     everything new) or rejects it with a reason;
//   • every earlier version, side by side, with its numbers — never lost.
// ============================================================

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { lawsAPI } from '../../api/endpoints';
import { formatDate, getErrorMessage } from '../../utils/helpers';
import PageHeader from '../../components/common/PageHeader';
import ErrorMessage from '../../components/common/ErrorMessage';
import { useConfirm } from '../../contexts/ConfirmContext';
import { refreshLaws } from '../../hooks/useLaws';
import { ScaleIcon, PlusIcon, CheckIcon, XMarkIcon, PaperAirplaneIcon, DocumentDuplicateIcon } from '@heroicons/react/24/outline';

const STATUS = {
    ADOPTED: { label: 'In use', cls: 'badge-green' },
    PENDING_APPROVAL: { label: 'Waiting for a Director', cls: 'badge-yellow' },
    DRAFT: { label: 'Being prepared', cls: 'badge-blue' },
    SUPERSEDED: { label: 'Earlier version', cls: 'badge-gray' },
    REJECTED: { label: 'Not approved', cls: 'badge-red' },
    WITHDRAWN: { label: 'Withdrawn', cls: 'badge-gray' },
};
const Badge = ({ status }) => {
    const s = STATUS[status] || { label: status, cls: 'badge-gray' };
    return <span className={s.cls}>{s.label}</span>;
};

// ------------------------------------------------------------
// The version being prepared — its citation, heading, dates and numbers
// ------------------------------------------------------------
const DraftEditor = ({ act, version, onChanged, setError, setMessage }) => {
    const confirm = useConfirm();
    const [form, setForm] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        setForm({
            citation: version.citation || '', heading: version.heading || '', in_force_from: (version.in_force_from || '').slice(0, 10),
            source: version.source || '', notes: version.notes || '',
            sections: Object.fromEntries(version.sections.map(s => [s.provision_id, s.reference || ''])),
        });
    }, [version]);
    if (!form) return null;
    const base = act.versions.find(v => v.id === version.based_on_version_id);
    const baseRef = (pid) => (base ? (base.sections.find(s => s.provision_id === pid) || {}).reference || '' : '');

    const save = async (quiet = false) => {
        setBusy(true); setError(null);
        try {
            await lawsAPI.updateVersion(version.id, form);
            if (!quiet) setMessage('Saved.');
            await onChanged();
            return true;
        } catch (err) { setError(getErrorMessage(err)); return false; } finally { setBusy(false); }
    };
    const submit = async () => {
        if (!(await save(true))) return;
        setBusy(true); setError(null);
        try {
            const r = await lawsAPI.submit(version.id);
            setMessage(r.data.message); await onChanged();
        } catch (err) {
            const missing = err?.response?.data?.details?.missing;
            if (missing && missing.length) {
                const ok = await confirm({
                    title: 'Some provisions have no section number',
                    message: `${missing.join('; ')} — send it anyway? Nothing is printed for a provision without a number.`,
                    confirmLabel: 'Send anyway',
                });
                if (ok) {
                    try { const r = await lawsAPI.submit(version.id, { allow_missing: true }); setMessage(r.data.message); await onChanged(); } catch (e2) { setError(getErrorMessage(e2)); }
                }
            } else setError(getErrorMessage(err));
        } finally { setBusy(false); }
    };
    const withdraw = async () => {
        const reason = await confirm({ title: 'Withdraw this version', message: 'Why is it withdrawn? (It is kept in the list.)', requireInput: true, confirmLabel: 'Withdraw', danger: true });
        if (!reason) return;
        try { await lawsAPI.withdraw(version.id, { reason }); setMessage('Withdrawn.'); await onChanged(); } catch (err) { setError(getErrorMessage(err)); }
    };

    return (
        <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 mt-4" data-tour="law-draft">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h4 className="font-semibold text-gray-900">Being prepared: {version.citation}</h4>
                <span className="text-xs text-gray-500">Started by {version.prepared_by_name || 'the system'}{base ? ` from "${base.citation}"` : ''}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                    <label className="label">How it is cited</label>
                    <input className="input" value={form.citation} placeholder="e.g. Companies Act, Cap. 106"
                        onChange={e => setForm(f => ({ ...f, citation: e.target.value }))} />
                </div>
                <div>
                    <label className="label">Heading printed on documents</label>
                    <input className="input" value={form.heading} placeholder="e.g. THE COMPANIES ACT, CAP. 106"
                        onChange={e => setForm(f => ({ ...f, heading: e.target.value }))} />
                </div>
                <div>
                    <label className="label">In force from</label>
                    <input type="date" className="input" value={form.in_force_from}
                        onChange={e => setForm(f => ({ ...f, in_force_from: e.target.value }))} />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                    <label className="label">Source (gazette, revised edition, link)</label>
                    <input className="input" value={form.source} onChange={e => setForm(f => ({ ...f, source: e.target.value }))} />
                </div>
            </div>
            <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-sm">
                    <thead>
                        <tr className="text-left text-xs text-gray-500">
                            <th className="py-1 pr-3">Provision the system cites</th>
                            {base && <th className="py-1 pr-3">In "{base.citation}"</th>}
                            <th className="py-1">In this version</th>
                        </tr>
                    </thead>
                    <tbody>
                        {version.sections.map(s => {
                            const changed = base && (form.sections[s.provision_id] || '') !== baseRef(s.provision_id);
                            return (
                                <tr key={s.provision_id} className="border-t border-gray-100">
                                    <td className="py-1.5 pr-3 text-gray-800">{s.title}</td>
                                    {base && <td className="py-1.5 pr-3 font-mono text-xs text-gray-500">{baseRef(s.provision_id) || '—'}</td>}
                                    <td className="py-1.5">
                                        <input className={`input font-mono text-xs py-1 ${changed ? 'border-amber-400 bg-amber-50' : ''}`} style={{ maxWidth: 220 }}
                                            value={form.sections[s.provision_id] || ''} placeholder="e.g. s.144"
                                            onChange={e => setForm(f => ({ ...f, sections: { ...f.sections, [s.provision_id]: e.target.value } }))} />
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <div className="mt-3">
                <label className="label">Notes (optional)</label>
                <textarea className="input" rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="flex flex-wrap justify-end gap-2 mt-3">
                <button className="btn-secondary text-sm" disabled={busy} onClick={withdraw}>Withdraw</button>
                <button className="btn-secondary text-sm" disabled={busy} onClick={() => save(false)}>Save</button>
                <button data-review-submit className="btn-primary text-sm flex items-center gap-1" disabled={busy} onClick={submit}>
                    <PaperAirplaneIcon className="h-4 w-4" /> Send to the Directors
                </button>
            </div>
        </div>
    );
};

// ------------------------------------------------------------
// One Act
// ------------------------------------------------------------
const ActCard = ({ act, canPrepare, canApprove, onChanged, setError, setMessage }) => {
    const confirm = useConfirm();
    const [showOld, setShowOld] = useState(false);
    const [addingProvision, setAddingProvision] = useState(false);
    const [prov, setProv] = useState({ title: '', used_for: '' });
    const adopted = act.adopted;
    const pending = act.pending;
    const draft = act.versions.find(v => v.status === 'DRAFT');
    // columns of the comparison: in use, waiting, earlier ones
    const columns = useMemo(() => {
        const cols = [];
        if (pending) cols.push(pending);
        if (adopted) cols.push(adopted);
        for (const v of act.versions) if (v.status === 'SUPERSEDED') cols.push(v);
        if (showOld) for (const v of act.versions) if (['REJECTED', 'WITHDRAWN'].includes(v.status)) cols.push(v);
        return cols;
    }, [act, pending, adopted, showOld]);
    const hidden = act.versions.filter(v => ['REJECTED', 'WITHDRAWN'].includes(v.status)).length;

    const start = async (basedOn) => {
        setError(null);
        try {
            const r = await lawsAPI.createVersion({ act_code: act.code, based_on_version_id: basedOn ? basedOn.id : undefined });
            setMessage(r.data.message); await onChanged();
        } catch (err) { setError(getErrorMessage(err)); }
    };
    const approve = async (v) => {
        const ok = await confirm({
            title: `Adopt "${v.citation}"`,
            message: `From now on new documents and pages cite "${v.citation}" with its section numbers${adopted ? `; "${adopted.citation}" is kept as an earlier version` : ''}. Documents already made keep the Act they were made under.`,
            confirmLabel: 'Approve and adopt',
        });
        if (!ok) return;
        try {
            const r = await lawsAPI.approve(v.id);
            setMessage(r.data.message); refreshLaws(); await onChanged();
        } catch (err) { setError(getErrorMessage(err)); }
    };
    const reject = async (v) => {
        const reason = await confirm({ title: `Do not approve "${v.citation}"`, message: 'Why? The person who prepared it is told.', requireInput: true, confirmLabel: 'Reject', danger: true });
        if (!reason) return;
        try { await lawsAPI.reject(v.id, { reason }); setMessage('Rejected — the preparers were told.'); await onChanged(); } catch (err) { setError(getErrorMessage(err)); }
    };
    const addProvision = async () => {
        try {
            const r = await lawsAPI.addProvision({ act_code: act.code, ...prov });
            setMessage(r.data.message); setProv({ title: '', used_for: '' }); setAddingProvision(false); await onChanged();
        } catch (err) { setError(getErrorMessage(err)); }
    };

    return (
        <div className="card" data-tour={`law-${act.code}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2"><ScaleIcon className="h-5 w-5 text-primary-700" />{act.short_title}</h3>
                    <p className="text-xs text-gray-500">{act.description}</p>
                </div>
                {canPrepare && !draft && !pending && (
                    <button className="btn-secondary text-sm flex items-center gap-1" onClick={() => start(null)}>
                        <PlusIcon className="h-4 w-4" /> Prepare a new version
                    </button>
                )}
            </div>

            {adopted ? (
                <div className="mt-3 rounded-lg bg-green-50 border border-green-200 p-3 text-sm">
                    <p><strong>In use: {adopted.citation}</strong> <span className="text-gray-500">— heading “{adopted.heading}”</span></p>
                    <p className="text-xs text-gray-600 mt-0.5">
                        In force from {formatDate(adopted.in_force_from)} · adopted {adopted.adopted_at ? formatDate(adopted.adopted_at) : ''}
                        {adopted.decided_by_name ? ` by ${adopted.decided_by_name}` : ' (set up by the update)'}
                        {adopted.decision_reason ? ` — ${adopted.decision_reason}` : ''}
                    </p>
                    {adopted.source && <p className="text-xs text-gray-500 mt-0.5">Source: {adopted.source}</p>}
                </div>
            ) : <p className="text-sm text-amber-700 mt-3">No version is in use yet.</p>}

            {pending && (
                <div className="mt-3 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm" data-tour="law-pending">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <p><strong>Waiting for a Director: {pending.citation}</strong> <span className="text-gray-500">— heading “{pending.heading}”, in force from {formatDate(pending.in_force_from)}</span></p>
                            <p className="text-xs text-gray-600 mt-0.5">
                                Sent by {pending.submitted_by_name || pending.prepared_by_name || 'the system (v1.94.0 update)'}
                                {pending.submitted_at ? ` on ${formatDate(pending.submitted_at)}` : ''}.
                                {pending.missing && pending.missing.length > 0 && ` No number yet for: ${pending.missing.join('; ')}.`}
                            </p>
                            {pending.notes && <p className="text-xs text-gray-600 mt-0.5">{pending.notes}</p>}
                            {pending.source && <p className="text-xs text-gray-500 mt-0.5">Source: {pending.source}</p>}
                        </div>
                        <div className="flex gap-2">
                            {pending.can_approve && (
                                <>
                                    <button className="btn-secondary text-sm flex items-center gap-1" onClick={() => reject(pending)}><XMarkIcon className="h-4 w-4" />Reject…</button>
                                    <button className="btn-primary text-sm flex items-center gap-1" onClick={() => approve(pending)}><CheckIcon className="h-4 w-4" />Approve and adopt…</button>
                                </>
                            )}
                            {!pending.can_approve && canApprove && <span className="text-xs text-gray-500">You prepared it — another Director approves it.</span>}
                            {canPrepare && (
                                <button className="btn-secondary text-sm" onClick={async () => {
                                    const reason = await confirm({ title: 'Withdraw this version', message: 'Why is it withdrawn? It can then be prepared again.', requireInput: true, confirmLabel: 'Withdraw', danger: true });
                                    if (!reason) return;
                                    try { await lawsAPI.withdraw(pending.id, { reason }); setMessage('Withdrawn.'); await onChanged(); } catch (err) { setError(getErrorMessage(err)); }
                                }}>Withdraw…</button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {draft && canPrepare && <DraftEditor act={act} version={draft} onChanged={onChanged} setError={setError} setMessage={setMessage} />}
            {draft && !canPrepare && <p className="text-sm text-blue-700 mt-3">“{draft.citation}” is being prepared by {draft.prepared_by_name}.</p>}

            <div className="mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h4 className="text-sm font-semibold text-gray-700">Section numbers, version by version</h4>
                    {hidden > 0 && (
                        <button className="text-xs text-primary-700 underline" onClick={() => setShowOld(x => !x)}>
                            {showOld ? 'Hide' : 'Show'} {hidden} withdrawn / not approved
                        </button>
                    )}
                </div>
                <div className="overflow-x-auto" data-tour="law-compare">
                    <table className="min-w-full text-sm border border-gray-100 rounded-lg">
                        <thead className="bg-gray-50">
                            <tr>
                                <th className="text-left px-3 py-2 text-xs text-gray-500">Provision</th>
                                {columns.map(v => (
                                    <th key={v.id} className="text-left px-3 py-2 align-top">
                                        <div className="text-xs font-semibold text-gray-800">{v.citation}</div>
                                        <div className="mt-0.5"><Badge status={v.status} /></div>
                                        {v.status === 'SUPERSEDED' && canPrepare && !draft && !pending && (
                                            <button className="mt-1 text-[11px] text-primary-700 underline flex items-center gap-0.5" onClick={() => start(v)}>
                                                <DocumentDuplicateIcon className="h-3 w-3" />Start from this one
                                            </button>
                                        )}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {act.provisions.map(p => (
                                <tr key={p.id} className="border-t border-gray-100">
                                    <td className="px-3 py-1.5">
                                        <div className="text-gray-800">{p.title}{!p.built_in && <span className="ml-1 text-[10px] text-gray-400">(added)</span>}</div>
                                        {p.used_for && <div className="text-[11px] text-gray-400">{p.used_for}</div>}
                                    </td>
                                    {columns.map(v => {
                                        const ref = (v.sections.find(s => s.provision_id === p.id) || {}).reference || '';
                                        const cur = adopted ? (adopted.sections.find(s => s.provision_id === p.id) || {}).reference || '' : '';
                                        const differs = v !== adopted && adopted && ref !== cur;
                                        return (
                                            <td key={v.id} className={`px-3 py-1.5 font-mono text-xs ${differs ? 'text-amber-800' : 'text-gray-700'}`}>
                                                {ref || <span className="text-gray-300">—</span>}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {canPrepare && (
                    <div className="mt-2">
                        {!addingProvision ? (
                            <button className="text-xs text-primary-700 underline" onClick={() => setAddingProvision(true)}>Add a provision to keep its number…</button>
                        ) : (
                            <div className="flex flex-wrap items-end gap-2 mt-1">
                                <div className="flex-1 min-w-[200px]">
                                    <label className="label">Provision</label>
                                    <input className="input" value={prov.title} placeholder="e.g. Annual return" onChange={e => setProv(x => ({ ...x, title: e.target.value }))} />
                                </div>
                                <div className="flex-1 min-w-[200px]">
                                    <label className="label">Why you keep it (optional)</label>
                                    <input className="input" value={prov.used_for} onChange={e => setProv(x => ({ ...x, used_for: e.target.value }))} />
                                </div>
                                <button className="btn-secondary text-sm" onClick={() => setAddingProvision(false)}>Cancel</button>
                                <button data-review-submit className="btn-primary text-sm" disabled={!prov.title.trim()} onClick={addProvision}>Add</button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

const LawsPage = () => {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    const [message, setMessage] = useState(null);
    const load = useCallback(async () => {
        try { const r = await lawsAPI.getAll(); setData(r.data.data); } catch (err) { setError(getErrorMessage(err)); }
    }, []);
    useEffect(() => { load(); }, [load]);

    return (
        <div>
            <PageHeader title="Laws" subtitle="The Acts the system cites — each version with its section numbers" />
            {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            {message && (
                <div className="mb-4 rounded-lg bg-green-50 border border-green-200 px-4 py-2 text-sm text-green-800 flex justify-between gap-3">
                    <span>{message}</span><button className="text-green-700" onClick={() => setMessage(null)}>×</button>
                </div>
            )}
            <div className="card mb-6 text-sm text-gray-600 space-y-1" data-tour="law-how">
                <p>
                    Meeting documents, the annual financial statements, share capital and tax rates cite the version of each Act <strong>in use</strong>.
                    When the law changes (an amendment, a revised edition), the Secretary, the Assistant Secretary or an Admin
                    <strong> prepares a new version</strong> — a copy of the one in use, with its citation, heading and section numbers changed —
                    and sends it to the Directors. Once a Director (not the person who prepared it) <strong>approves</strong> it, everything new cites it.
                </p>
                <p>
                    Earlier versions are kept with their numbers. Documents already made keep the Act they were made under; a statutory document
                    that must cite the new one is re-issued from <Link to="/documents" className="text-primary-700 underline">Documents</Link> (the
                    <span className="text-amber-700"> Cites the …</span> note and the scales button).
                </p>
            </div>
            {!data ? <p className="text-sm text-gray-400">Loading…</p> : (
                <div className="space-y-6">
                    {data.acts.map(a => (
                        <Fragment key={a.id}>
                            <ActCard act={a} canPrepare={data.can_prepare} canApprove={data.can_approve}
                                onChanged={load} setError={setError} setMessage={setMessage} />
                        </Fragment>
                    ))}
                </div>
            )}
        </div>
    );
};

export default LawsPage;
