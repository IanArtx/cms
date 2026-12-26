// ============================================================
// CONSENT TO ELECTRONIC SIGNATURES (v1.95.0)
//
// Nobody signs anything in the system without a valid consent, renewed
// every year (or every six months, if the Admin chose that).
//
//   ESignConsentModal   the form: the wording filled in with the
//                       person's name, position and dates, their
//                       signature (drawn here if they have none yet),
//                       a tick box and "Sign the consent".
//   ESignConsentGate    mounted once in AppLayout. When the server
//                       refuses a signing for want of consent
//                       (ESIGN_CONSENT_REQUIRED), api/axios.js asks it to
//                       open the form; once signed, the signing the
//                       person started is sent again by itself.
//   ESignConsentBanner  a line at the top of the screen when the consent
//                       is missing, runs out within 30 days, ran out or
//                       was withdrawn.
//   ESignConsentPanel   My Profile › My signature: where the person
//                       stands, renew, earlier forms, withdraw.
//   viewConsentForm     opens a filed form in the document viewer.
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheckIcon, XMarkIcon, ExclamationTriangleIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import { esignConsentAPI, usersAPI } from '../../api/endpoints';
import { formatDate, getErrorMessage, getUploadUrl } from '../../utils/helpers';
import { previewDocument } from '../../utils/exportUtils';
import { esignConsentTemplate } from '../../utils/governanceTemplates';
import SignaturePad from '../common/SignaturePad';
import ErrorMessage from '../common/ErrorMessage';
import { useAuth } from '../../contexts/AuthContext';

export const CONSENT_EVENT = 'cms:esign-consent-required';
export const CONSENT_CHANGED = 'cms:esign-consent-changed';

const STATE_TEXT = {
    VALID: { label: 'In force', cls: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' },
    EXPIRING: { label: 'Runs out soon', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
    EXPIRED: { label: 'Ran out', cls: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' },
    WITHDRAWN: { label: 'Withdrawn', cls: 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200' },
    NONE: { label: 'Not given', cls: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' },
};
export const ConsentStateBadge = ({ state }) => {
    const s = STATE_TEXT[state] || { label: state, cls: 'bg-gray-100 text-gray-700' };
    return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${s.cls}`}>{s.label}</span>;
};

const announce = () => { try { window.dispatchEvent(new CustomEvent(CONSENT_CHANGED)); } catch (_) {} };

export const viewConsentForm = async (consentId) => {
    const r = await esignConsentAPI.getForm(consentId);
    const data = r.data.data;
    previewDocument(esignConsentTemplate(data), `Consent to electronic signatures — ${data.signer?.name || ''}`);
};

// ------------------------------------------------------------
// THE FORM
// ------------------------------------------------------------
export const ESignConsentModal = ({ isOpen, reason, onClose, onSigned }) => {
    const { refreshUser } = useAuth();
    const [info, setInfo] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [ticked, setTicked] = useState(false);
    const [saving, setSaving] = useState(false);
    const [drawn, setDrawn] = useState(null);
    const [padKey, setPadKey] = useState(0);
    const [savingSig, setSavingSig] = useState(false);

    const load = useCallback(async () => {
        setLoading(true); setError(null);
        try {
            const r = await esignConsentAPI.getMine();
            setInfo(r.data.data);
        } catch (e) { setError(getErrorMessage(e)); }
        finally { setLoading(false); }
    }, []);

    useEffect(() => {
        if (isOpen) { setTicked(false); setDrawn(null); load(); }
    }, [isOpen, load]);

    // the phone's Back button closes the form
    useEffect(() => {
        if (!isOpen) return undefined;
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const signaturePath = info?.signature_path || null;
    const hasSignature = info ? info.has_signature : false;

    const saveSignature = async () => {
        if (!drawn) return;
        setSavingSig(true); setError(null);
        try {
            await usersAPI.updateSignature(drawn);
            setDrawn(null); setPadKey(k => k + 1);
            if (refreshUser) await refreshUser();
            await load();
        } catch (e) { setError(getErrorMessage(e)); }
        finally { setSavingSig(false); }
    };

    const sign = async () => {
        setSaving(true); setError(null);
        try {
            const r = await esignConsentAPI.give();
            announce();
            onSigned && onSigned(r.data.data);
        } catch (e) { setError(getErrorMessage(e)); }
        finally { setSaving(false); }
    };

    const paragraphs = String(info?.form?.text || '').split(/\n+/).map(l => l.trim()).filter(Boolean);
    const title = paragraphs.length ? paragraphs.shift() : '';

    return (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="esign-consent-title">
            <div className="bg-white dark:bg-gray-900 w-full sm:max-w-2xl max-h-[95vh] sm:max-h-[90vh] rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col">
                <div className="flex items-start gap-3 p-4 border-b border-gray-200 dark:border-gray-700">
                    <ShieldCheckIcon className="h-7 w-7 text-primary-600 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                        <h2 id="esign-consent-title" className="text-base font-semibold text-gray-900 dark:text-gray-100">Consent to electronic signatures</h2>
                        <p className="text-xs text-gray-500 mt-0.5">
                            {reason || 'Signing in the system needs your consent, renewed every '
                                + (info?.period_months === 6 ? 'six months' : 'year') + '.'}
                        </p>
                    </div>
                    <button onClick={onClose} aria-label="Close" className="p-2 -m-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800">
                        <XMarkIcon className="h-5 w-5" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {error && <ErrorMessage message={error} />}
                    {loading && <p className="text-sm text-gray-500">Loading the form…</p>}
                    {info && (
                        <>
                            <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 p-4 font-serif text-[13.5px] leading-relaxed text-gray-900 dark:text-gray-100">
                                <p className="text-center font-bold tracking-wide underline underline-offset-4 mb-3">{title}</p>
                                {paragraphs.map((p, i) => {
                                    const m = p.match(/^(\d+)\.\s+([^.]+\.)\s*(.*)$/);
                                    return m
                                        ? <p key={i} className="mb-2.5 text-justify"><strong>{m[1]}. {m[2]}</strong> {m[3]}</p>
                                        : <p key={i} className="mb-2.5 text-justify">{p}</p>;
                                })}
                            </div>

                            <div>
                                <p className="text-sm font-medium text-gray-800 dark:text-gray-200 mb-1">Your signature</p>
                                {hasSignature ? (
                                    <div className="flex items-center gap-3">
                                        {signaturePath
                                            ? <img src={getUploadUrl(signaturePath)} alt="Your signature" className="h-14 max-w-[220px] border border-gray-200 rounded-lg bg-white p-1.5" />
                                            : <span className="text-sm text-gray-600">Your saved signature</span>}
                                        <span className="text-xs text-gray-500">This is the signature the form is signed with. A copy is kept with the form.</span>
                                    </div>
                                ) : (
                                    <div>
                                        <p className="text-xs text-gray-500 mb-2">You have not drawn a signature yet. Draw it here and save it — the consent form is signed with it.</p>
                                        <SignaturePad key={padKey} onChange={setDrawn} />
                                        {drawn && (
                                            <div className="mt-2 flex gap-2">
                                                <button type="button" className="btn-secondary text-sm" disabled={savingSig} onClick={() => { setDrawn(null); setPadKey(k => k + 1); }}>Clear</button>
                                                <button type="button" className="btn-primary text-sm" disabled={savingSig} onClick={saveSignature}>{savingSig ? 'Saving…' : 'Save this signature'}</button>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-700 cursor-pointer select-none">
                                <input type="checkbox" className="mt-1 h-5 w-5" checked={ticked} onChange={e => setTicked(e.target.checked)} />
                                <span className="text-sm text-gray-800 dark:text-gray-200">
                                    I have read this form and I consent to signing the company's documents electronically,
                                    from <strong>{formatDate(info.form.valid_from)}</strong> to <strong>{formatDate(info.form.valid_until)}</strong>.
                                </span>
                            </label>
                        </>
                    )}
                </div>

                <div className="p-4 border-t border-gray-200 dark:border-gray-700 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                    <button type="button" className="btn-secondary w-full sm:w-auto py-3 sm:py-2" onClick={onClose}>Not now</button>
                    <button type="button" className="btn-primary w-full sm:w-auto py-3 sm:py-2"
                        disabled={!info || !ticked || !hasSignature || saving} onClick={sign}>
                        {saving ? 'Signing…' : 'Sign the consent'}
                    </button>
                </div>
            </div>
        </div>
    );
};

// ------------------------------------------------------------
// THE GATE — opens the form when a signing is refused for want of it
// ------------------------------------------------------------
export const ESignConsentGate = () => {
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState(null);
    const waiting = useRef([]);

    useEffect(() => {
        window.__cmsEsignGate = true;
        const onNeed = (e) => {
            waiting.current.push(e.detail.resolve);
            setReason(e.detail.message ? `${String(e.detail.message).split(' Read and sign')[0]} Sign the form below and your signing carries on.` : null);
            setOpen(true);
        };
        window.addEventListener(CONSENT_EVENT, onNeed);
        return () => { window.__cmsEsignGate = false; window.removeEventListener(CONSENT_EVENT, onNeed); };
    }, []);

    const finish = (ok) => {
        const list = waiting.current; waiting.current = [];
        list.forEach(r => r(ok));
        setOpen(false);
    };

    return <ESignConsentModal isOpen={open} reason={reason} onClose={() => finish(false)} onSigned={() => finish(true)} />;
};

// ------------------------------------------------------------
// BANNER — missing / running out / ran out / withdrawn
// ------------------------------------------------------------
export const ESignConsentBanner = () => {
    const [st, setSt] = useState(null);
    const [hidden, setHidden] = useState(() => {
        try { return sessionStorage.getItem('esignBannerHidden') === '1'; } catch (_) { return false; }
    });
    const [open, setOpen] = useState(false);

    const load = useCallback(async () => {
        try {
            const r = await esignConsentAPI.getMine();
            setSt(r.data.data);
        } catch (_) { setSt(null); } // not set up, or an Auditor — nothing to show
    }, []);

    useEffect(() => {
        load();
        const onChange = () => load();
        window.addEventListener(CONSENT_CHANGED, onChange);
        return () => window.removeEventListener(CONSENT_CHANGED, onChange);
    }, [load]);

    if (!st || hidden || st.state === 'VALID') return null;
    const text = {
        NONE: 'You have not yet given your consent to electronic signatures. You will be asked for it before you sign anything.',
        EXPIRING: `Your consent to electronic signatures runs out on ${formatDate(st.valid_until)} (${st.days_left} day${st.days_left === 1 ? '' : 's'}). Renew it now so your signing is not held up.`,
        EXPIRED: st.ended_early
            ? 'Everyone has been asked to renew their consent to electronic signatures (the form or its terms changed). Renew it before you sign anything.'
            : `Your consent to electronic signatures ran out on ${formatDate(st.valid_until)}. Renew it before you sign anything.`,
        WITHDRAWN: 'You withdrew your consent to electronic signatures. You will be asked for a new one before you sign anything.',
    }[st.state];
    if (!text) return null;
    const urgent = st.state !== 'EXPIRING';

    return (
        <>
            <div className={`mx-4 md:mx-6 mt-3 rounded-xl border p-3 flex flex-wrap items-center gap-3 text-sm ${urgent
                ? 'bg-red-50 border-red-200 text-red-900 dark:bg-red-900/20 dark:border-red-800 dark:text-red-100'
                : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-100'}`}>
                <ExclamationTriangleIcon className="h-5 w-5 flex-shrink-0" />
                <span className="flex-1 min-w-[12rem]">{text}</span>
                <button type="button" className="btn-primary text-sm py-2" onClick={() => setOpen(true)}>
                    {st.state === 'NONE' ? 'Give my consent' : 'Renew my consent'}
                </button>
                <button type="button" aria-label="Hide for now" className="p-2 -m-1 rounded hover:bg-black/5"
                    onClick={() => { setHidden(true); try { sessionStorage.setItem('esignBannerHidden', '1'); } catch (_) {} }}>
                    <XMarkIcon className="h-5 w-5" />
                </button>
            </div>
            <ESignConsentModal isOpen={open} onClose={() => setOpen(false)} onSigned={() => { setOpen(false); load(); }} />
        </>
    );
};

// ------------------------------------------------------------
// MY PROFILE › MY SIGNATURE
// ------------------------------------------------------------
export const ESignConsentPanel = () => {
    const [st, setSt] = useState(null);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [open, setOpen] = useState(false);
    const [withdrawing, setWithdrawing] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try {
            const r = await esignConsentAPI.getMine();
            setSt(r.data.data); setError(null);
        } catch (e) {
            if (e?.response?.status === 409) setSt(null); else setError(getErrorMessage(e));
        }
    }, []);
    useEffect(() => {
        load();
        const onChange = () => load();
        window.addEventListener(CONSENT_CHANGED, onChange);
        return () => window.removeEventListener(CONSENT_CHANGED, onChange);
    }, [load]);

    const doWithdraw = async () => {
        setBusy(true); setError(null);
        try {
            const r = await esignConsentAPI.withdraw(reason);
            setNotice(r.data.message); setWithdrawing(false); setReason('');
            announce(); load();
        } catch (e) { setError(getErrorMessage(e)); }
        finally { setBusy(false); }
    };

    const view = async (id) => {
        try { await viewConsentForm(id); } catch (e) { setError(getErrorMessage(e)); }
    };

    if (!st && !error) return null;

    return (
        <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-700">
            <h3 className="section-title mb-1 flex items-center gap-2"><ShieldCheckIcon className="h-5 w-5" /> Consent to electronic signatures</h3>
            <p className="text-sm text-gray-500 mb-3">
                Before your signature is used on anything — documents, resolutions, minutes, certificates, receipts and forms —
                you consent to signing electronically. The consent lasts {st?.period_months === 6 ? 'six months' : 'a year'} and is then renewed.
                Each signed form is kept under Documents › Compliance › Consents › E-signature.
            </p>
            {error && <ErrorMessage message={error} />}
            {notice && <div className="bg-green-50 border border-green-200 rounded-lg p-3 mb-3 text-sm text-green-800">{notice}</div>}
            {st && (
                <>
                    <div className="flex flex-wrap items-center gap-3 mb-3">
                        <ConsentStateBadge state={st.state} />
                        <span className="text-sm text-gray-700 dark:text-gray-300">
                            {st.state === 'VALID' || st.state === 'EXPIRING'
                                ? <>In force until <strong>{formatDate(st.valid_until)}</strong> ({st.days_left} day{st.days_left === 1 ? '' : 's'} left).</>
                                : st.state === 'EXPIRED' ? (st.ended_early ? 'Ended early — everyone was asked to consent again.' : <>Ran out on <strong>{formatDate(st.valid_until)}</strong>.</>)
                                    : st.state === 'WITHDRAWN' ? <>Withdrawn on {formatDate(st.current?.withdrawn_at)}.</>
                                        : 'Not given yet.'}
                        </span>
                    </div>
                    <div className="flex flex-wrap gap-2 mb-4">
                        <button type="button" className="btn-primary text-sm" onClick={() => setOpen(true)}>
                            {st.state === 'NONE' ? 'Read and sign the consent' : st.state === 'VALID' ? 'Renew now' : 'Renew my consent'}
                        </button>
                        {(st.state === 'VALID' || st.state === 'EXPIRING') && (
                            <button type="button" className="btn-secondary text-sm" onClick={() => setWithdrawing(w => !w)}>Withdraw my consent</button>
                        )}
                        {st.can_view_register && <Link to="/esign-consents" className="btn-secondary text-sm">Register of consents</Link>}
                    </div>
                    {withdrawing && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 p-3 mb-4 space-y-2">
                            <p className="text-sm text-amber-900 dark:text-amber-100">
                                After you withdraw it, you cannot sign anything in the system until you consent again.
                                Documents you already signed stay signed.
                            </p>
                            <textarea className="input w-full" rows={2} placeholder="Reason (at least 5 characters)" value={reason} onChange={e => setReason(e.target.value)} />
                            <div className="flex gap-2">
                                <button type="button" className="btn-secondary text-sm" onClick={() => setWithdrawing(false)}>Cancel</button>
                                <button type="button" className="btn-danger text-sm" disabled={busy || reason.trim().length < 5} onClick={doWithdraw}>{busy ? 'Withdrawing…' : 'Withdraw'}</button>
                            </div>
                        </div>
                    )}
                    {st.history?.length > 0 && (
                        <div>
                            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">My consent forms</p>
                            <ul className="divide-y divide-gray-100 dark:divide-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl">
                                {st.history.map(h => (
                                    <li key={h.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                                        <DocumentTextIcon className="h-5 w-5 text-gray-400" />
                                        <span className="flex-1 min-w-[10rem]">
                                            Signed {formatDate(h.signed_at)} · {formatDate(h.valid_from)} – {formatDate(h.valid_until)}
                                            <span className="text-gray-400"> · {h.document_reference}</span>
                                            {h.status === 'WITHDRAWN' && <span className="text-gray-500"> · withdrawn: {h.withdrawal_reason}</span>}
                                            {h.status === 'RENEWED' && <span className="text-gray-500"> · renewed</span>}
                                            {h.status === 'EXPIRED' && <span className="text-gray-500"> · ended</span>}
                                        </span>
                                        {h.document_id && <button type="button" className="text-primary-600 font-medium py-1" onClick={() => view(h.id)}>View</button>}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </>
            )}
            <ESignConsentModal isOpen={open} onClose={() => setOpen(false)}
                onSigned={(d) => { setOpen(false); setNotice(`Thank you — your consent is recorded until ${formatDate(d.valid_until)} (form ${d.reference}).`); load(); }} />
        </div>
    );
};
