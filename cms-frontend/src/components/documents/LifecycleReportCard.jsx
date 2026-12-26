// ============================================================
// DOCUMENTATION CARD (v1.98.2) on the page of a project, capital goal,
// investment or money market fund:
//   Open the documentation   everything about it as it stands now
//   Keep a copy              the same, filed in Documents with today's date
//   Final documentation      filed by the system when it ends; a new one
//                            can be filed when figures changed afterwards
//   Sign                     one Director signs the final one (v1.98.3)
//   <LifecycleReportCard kind="project" id={7} reloadKey={…} />
// ============================================================
import { useCallback, useEffect, useState } from 'react';
import { DocumentTextIcon, FolderPlusIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { documentsAPI, lifecycleReportsAPI } from '../../api/endpoints';
import ErrorMessage from '../common/ErrorMessage';
import { useConfirm } from '../../contexts/ConfirmContext';
import { docKit, previewDocument } from '../../utils/exportUtils';
import { lifecycleReportTemplate } from '../../utils/lifecycleReport';
import { formatDateTime, getErrorMessage } from '../../utils/helpers';
import { stampUnused } from '../../utils/stampUnused';

// A filed one, printed from its own snapshot (also from Documents › Pending My Signature)
export const openFiledReport = async (kind, id, reportId) => {
    const d = (await lifecycleReportsAPI.filed(kind, id, reportId)).data.data;
    const html = docKit.withDocIdentity({ reference: d.reference_code, publicId: d.public_id }, () => lifecycleReportTemplate({ ...d.template_data, signatures: d.signatures, stamps: d.stamps }));
    previewDocument(d.unused_status === 'CONFIRMED' ? stampUnused(html) : html, d.title);
};

const LifecycleReportCard = ({ kind, id, ended = false, reloadKey = 0 }) => {
    const confirm = useConfirm();
    const [info, setInfo] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [msg, setMsg] = useState(null);
    const load = useCallback(() => { lifecycleReportsAPI.list(kind, id).then((r) => setInfo(r.data.data)).catch(() => setInfo(null)); }, [kind, id]);
    // the final one is filed just after the change that ended it
    useEffect(() => { load(); const t = ended ? setTimeout(load, 2500) : null; return () => clearTimeout(t); }, [load, ended, reloadKey]);

    const run = async (fn) => {
        setBusy(true); setError(null); setMsg(null);
        try { await fn(); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
    };
    const openNow = () => run(async () => {
        const d = (await lifecycleReportsAPI.current(kind, id)).data.data;
        previewDocument(lifecycleReportTemplate(d), `${d.kind_label} documentation — ${d.name}`);
    });
    const openFiled = (f) => run(() => openFiledReport(kind, id, f.id));
    const final = info && info.filed.find((f) => f.stage === 'FINAL' && !f.superseded_at);
    const keep = async () => {
        const note = await confirm(final
            ? { title: 'File a new final documentation', message: 'Figures changed after the end. The new one takes the place of the present one, which is kept under Documents › Not in use.', requireInput: true, inputLabel: 'Reason (at least 5 characters)', confirmLabel: 'File it' }
            : { title: 'Keep a copy in Documents', message: 'The documentation is filed as it stands now and never changes afterwards.', confirmLabel: 'Keep a copy' });
        if (!note) return;
        run(async () => { const r = await lifecycleReportsAPI.file(kind, id, { note: final ? note : undefined }); setMsg(r.data.message); load(); });
    };
    const waiting = final && final.signature_status === 'PENDING';
    const sign = async () => {
        const ok = await confirm({ title: 'Sign the final documentation', message: `You sign ${final.reference_code} as a Director. Have you opened and read it? A signature cannot be taken back.`, confirmLabel: 'Sign as Director' });
        if (ok) run(async () => { await documentsAPI.sign(final.document_id); setMsg(`Signed (${final.reference_code}).`); load(); });
    };
    const canKeep = info && info.ready && info.can_file && (!ended || info.changed_since_final);
    return (
        <div className="card">
            <h3 className="section-title mb-1">Documentation</h3>
            <p className="text-sm text-gray-500 mb-3">Everything recorded about it, ready to print or save as PDF at any time. When it ends, the final documentation is filed by itself and a Director signs it.</p>
            {error && <div className="mb-3"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            {msg && <p className="mb-3 text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2">{msg}</p>}
            {final && info.changed_since_final && <p className="mb-3 text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Figures have changed since the final documentation was filed.{waiting ? ' It cannot be signed: a new final one has to be filed first.' : ''}</p>}
            {waiting && !info.changed_since_final && <p className="mb-3 text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">The final documentation waits for a Director's signature.</p>}
            <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary flex items-center gap-1.5" disabled={busy} onClick={openNow}><DocumentTextIcon className="h-4 w-4" /> {busy ? 'Preparing…' : 'Open the documentation'}</button>
                {canKeep && <button type="button" className="btn-secondary flex items-center gap-1.5" disabled={busy} onClick={keep}><FolderPlusIcon className="h-4 w-4" /> {final ? 'File a new final one' : 'Keep a copy'}</button>}
                {waiting && !info.changed_since_final && info.can_sign && <button type="button" className="btn-primary flex items-center gap-1.5" disabled={busy} onClick={sign}><PencilSquareIcon className="h-4 w-4" /> Sign as Director</button>}
            </div>
            {info && info.filed.length > 0 && (
                <ul className="mt-4 divide-y divide-gray-100">
                    {info.filed.map((f) => (
                        <li key={f.id} className="py-2 flex items-start justify-between gap-3">
                            <span className="min-w-0 text-sm">
                                <span className={f.stage === 'FINAL' && !f.superseded_at ? 'badge-green' : 'badge-gray'}>{f.stage === 'FINAL' ? (f.superseded_at ? 'Earlier final' : 'Final') : 'Copy'}</span>
                                <span className="ml-2 text-gray-900">{f.reference_code}</span>
                                <span className="block text-xs text-gray-500">{formatDateTime(f.prepared_at)}{f.stage === 'COPY' && f.prepared_by_name ? `, ${f.prepared_by_name}` : ''}{f.superseded_reason ? `. ${f.superseded_reason}` : f.note ? `. ${f.note}` : ''}</span>
                                {f.stage === 'FINAL' && f.signature_status && <span className="block text-xs text-gray-500">{f.signature_status === 'SIGNED' ? `Signed by ${f.signed_by_name}, Director, ${formatDateTime(f.signed_at)}` : 'Not signed'}</span>}
                            </span>
                            <button type="button" className="text-sm font-semibold text-primary-700 min-h-[36px]" disabled={busy} onClick={() => openFiled(f)}>Open</button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

export default LifecycleReportCard;
