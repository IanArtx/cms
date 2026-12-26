// ============================================================
// DOCUMENTS NOT IN USE (v1.98.0)
// A mistake, a duplicate or a replaced document is marked with a reason
// and kept here, apart from the documents in use. A signed or approved
// one waits for a Director first. Nothing is deleted; it can be put back.
//   MarkUnusedModal   why it is not in use (and what replaces it)
//   UnusedDocuments   the "Not in use" tab
//   stampUnused       "NOT IN USE" across every page of a generated one
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { EyeIcon, ArrowUturnLeftIcon, CheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { documentsAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { useConfirm } from '../../contexts/ConfirmContext';
import { TODO_CHANGED } from '../../hooks/useTodo';
import { formatDate, getErrorMessage } from '../../utils/helpers';
export { stampUnused } from '../../utils/stampUnused'; // v1.98.2 — shared with the documentation card

const KIND = { MISTAKE: 'Mistake', DUPLICATE: 'Duplicate', REPLACED: 'Replaced' };

export const MarkUnusedModal = ({ doc, onClose, onDone }) => {
    const [form, setForm] = useState({ kind: 'MISTAKE', reason: '', replaced_by: '' });
    const [search, setSearch] = useState('');
    const [found, setFound] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => { setForm({ kind: 'MISTAKE', reason: '', replaced_by: '' }); setSearch(''); setError(null); }, [doc]);
    useEffect(() => {
        if (!doc || form.kind !== 'REPLACED') return undefined;
        const t = setTimeout(() => {
            documentsAPI.getAll({ search: search || undefined, document_type: search ? undefined : doc.document_type, limit: 30 })
                .then((r) => setFound((r.data.data || []).filter((d) => d.id !== doc.id && !d.unused_status))).catch(() => setFound([]));
        }, 250);
        return () => clearTimeout(t);
    }, [doc, form.kind, search]);
    if (!doc) return null;
    const submit = async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        try {
            const r = await documentsAPI.markUnused(doc.id, { kind: form.kind, reason: form.reason, replaced_by: form.kind === 'REPLACED' ? form.replaced_by : undefined });
            window.dispatchEvent(new Event(TODO_CHANGED));
            onDone(r.data.message); onClose();
        } catch (err) { setError(getErrorMessage(err)); } finally { setBusy(false); }
    };
    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full p-6">
                    <h2 className="text-lg font-semibold text-gray-900">Mark as not in use</h2>
                    <p className="text-sm text-gray-500 mt-1 mb-4">"{doc.title}" moves to Not in use and leaves the other lists. Nothing is deleted, and it can be put back. If it was signed or approved, a Director must agree first.</p>
                    {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
                    <form onSubmit={submit} className="space-y-4">
                        <div><label className="label" htmlFor="un-kind">Why *</label>
                            <select id="un-kind" className="input" value={form.kind} onChange={(e) => setForm((p) => ({ ...p, kind: e.target.value }))}>
                                <option value="MISTAKE">It is a mistake</option><option value="DUPLICATE">It is a duplicate</option><option value="REPLACED">Another document replaces it</option>
                            </select></div>
                        {form.kind === 'REPLACED' && (
                            <>
                                <div><label className="label" htmlFor="un-find">Find the replacement</label><input id="un-find" type="search" className="input" placeholder="Title or reference" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
                                <div><label className="label" htmlFor="un-by">Replaced by *</label>
                                    <select id="un-by" className="input" required value={form.replaced_by} onChange={(e) => setForm((p) => ({ ...p, replaced_by: e.target.value }))}>
                                        <option value="">Choose a document…</option>{found.map((d) => <option key={d.id} value={d.id}>{d.title} ({d.reference_code})</option>)}
                                    </select></div>
                            </>
                        )}
                        <div><label className="label" htmlFor="un-reason">Reason *</label><textarea id="un-reason" className="input" rows={3} minLength={5} required value={form.reason} onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))} placeholder="e.g. generated with the wrong date" /></div>
                        <div className="flex justify-end gap-3"><button type="button" className="btn-secondary" onClick={onClose}>Close</button><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Mark as not in use'}</button></div>
                    </form>
                </div>
            </div>
        </div>
    );
};

const Row = ({ d, onOpen, onRestore, onDecide }) => (
    <li className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">{d.title}</p>
            <p className="font-mono text-xs text-gray-500 break-all">{d.reference_code}</p>
            <p className="text-sm text-gray-700 mt-1"><span className="badge-gray mr-2">{KIND[d.unused_kind]}</span>{d.unused_reason}</p>
            {d.replaced_by_title && <p className="text-sm text-gray-700 mt-1">Use instead: <strong>{d.replaced_by_title}</strong> <span className="font-mono text-xs">{d.replaced_by_reference}</span></p>}
            <p className="text-xs text-gray-500 mt-1">Marked by {d.unused_by_name}, {formatDate(d.unused_at)}{d.decided_by_name ? ` · agreed by ${d.decided_by_name}` : ''}</p>
        </div>
        <div className="flex gap-2 flex-shrink-0 flex-wrap">
            <button type="button" className="btn-secondary !py-1.5 text-xs flex items-center gap-1.5" onClick={() => onOpen(d)}><EyeIcon className="h-4 w-4" /> Open</button>
            {d.can_decide && <><button type="button" className="btn-primary !py-1.5 text-xs flex items-center gap-1.5" onClick={() => onDecide(d, true)}><CheckIcon className="h-4 w-4" /> Agree</button>
                <button type="button" className="btn-secondary !py-1.5 text-xs text-red-600 flex items-center gap-1.5" onClick={() => onDecide(d, false)}><XMarkIcon className="h-4 w-4" /> Keep in use</button></>}
            {d.unused_status === 'CONFIRMED' && d.can_restore && <button type="button" className="btn-secondary !py-1.5 text-xs flex items-center gap-1.5" onClick={() => onRestore(d)}><ArrowUturnLeftIcon className="h-4 w-4" /> Use again</button>}
        </div>
    </li>
);

export const UnusedDocuments = ({ onOpen, onChanged }) => {
    const confirm = useConfirm();
    const [rows, setRows] = useState(null);
    const [pending, setPending] = useState([]);
    const [error, setError] = useState(null);
    const load = useCallback(async () => {
        try {
            const [a, b] = await Promise.all([documentsAPI.getUnused('CONFIRMED'), documentsAPI.getUnused('PENDING')]);
            setRows(a.data.data || []); setPending(b.data.data || []);
        } catch (e) { setError(getErrorMessage(e)); setRows([]); }
    }, []);
    useEffect(() => { load(); }, [load]);
    const run = async (fn) => { try { await fn(); window.dispatchEvent(new Event(TODO_CHANGED)); await load(); onChanged(); } catch (e) { setError(getErrorMessage(e)); } };
    const restore = async (d) => {
        const reason = await confirm({ title: 'Use this document again', message: `"${d.title}" goes back among the documents in use.`, requireInput: true, inputLabel: 'Reason', confirmLabel: 'Use again' });
        if (reason) run(() => documentsAPI.restoreUnused(d.id, reason));
    };
    const decide = async (d, agree) => {
        const answer = agree
            ? await confirm({ title: 'Agree: not in use', message: `"${d.title}" was signed or approved. It leaves the documents in use and is marked "Not in use".`, confirmLabel: 'Agree' })
            : await confirm({ title: 'Keep it in use', message: 'The person who asked sees your reason.', requireInput: true, inputLabel: 'Reason', confirmLabel: 'Keep in use' });
        if (answer) run(() => documentsAPI.decideUnused(d.id, agree, agree ? undefined : answer));
    };
    if (!rows) return <p className="text-sm text-gray-500">Loading…</p>;
    return (
        <div className="space-y-4">
            {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
            {pending.length > 0 && <div className="card"><h2 className="section-title">Waiting for a Director</h2><p className="text-sm text-gray-500">These were signed or approved. They stay in use until a Director agrees.</p>
                <ul className="divide-y divide-gray-100">{pending.map((d) => <Row key={d.id} d={d} onOpen={onOpen} onRestore={restore} onDecide={decide} />)}</ul></div>}
            <div className="card">
                <h2 className="section-title">Not in use</h2>
                {rows.length === 0 ? <p className="text-sm text-gray-500 py-6 text-center">No documents have been marked as not in use.</p>
                    : <ul className="divide-y divide-gray-100">{rows.map((d) => <Row key={d.id} d={d} onOpen={onOpen} onRestore={restore} onDecide={decide} />)}</ul>}
            </div>
        </div>
    );
};
