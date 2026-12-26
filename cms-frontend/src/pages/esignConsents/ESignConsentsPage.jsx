// ============================================================
// REGISTER OF CONSENTS TO ELECTRONIC SIGNATURES (v1.95.0)
// /esign-consents — the Admin, the Secretary / Assistant Secretary and
// the Directors (confirmed 21 Dec 2026). Every member with a role and
// where they stand: in force, runs out soon, ran out, withdrawn, not
// given — with their signed forms. The Admin, Secretary and Assistant
// Secretary also set how long a consent lasts (a year or six months)
// and its wording, and can ask everyone to consent again now.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { esignConsentAPI } from '../../api/endpoints';
import { formatDate, getErrorMessage } from '../../utils/helpers';
import PageHeader from '../../components/common/PageHeader';
import ErrorMessage from '../../components/common/ErrorMessage';
import { ConsentStateBadge, viewConsentForm, CONSENT_CHANGED } from '../../components/esign/ESignConsent';
import { useConfirm } from '../../contexts/ConfirmContext';

const FILTERS = [
    ['', 'Everyone'], ['VALID', 'In force'], ['EXPIRING', 'Runs out soon'], ['EXPIRED', 'Ran out'], ['WITHDRAWN', 'Withdrawn'], ['NONE', 'Not given'],
];
const PLACEHOLDERS = '{signer_name} {signer_position} {company} {signed_date} {valid_until} {period} {esign_cite} {data_cite}';

const SettingsCard = ({ onSaved }) => {
    const confirm = useConfirm();
    const [s, setS] = useState(null);
    const [period, setPeriod] = useState(12);
    const [wording, setWording] = useState('');
    const [renewNow, setRenewNow] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [openWording, setOpenWording] = useState(false);
    const [versions, setVersions] = useState([]);
    const [shown, setShown] = useState(null); // { version, wording, … } being read

    const load = useCallback(async () => {
        try {
            const r = await esignConsentAPI.getSettings();
            const d = r.data.data;
            setS(d); setPeriod(d.period_months); setWording(d.wording);
            const v = await esignConsentAPI.getWordings().catch(() => null);
            if (v) setVersions(v.data.data || []);
        } catch (e) { setError(getErrorMessage(e)); }
    }, []);
    useEffect(() => { load(); }, [load]);
    if (!s) return error ? <ErrorMessage message={error} /> : null;

    const changed = Number(period) !== s.period_months || wording.trim() !== s.wording || renewNow;
    const save = async () => {
        if (renewNow) {
            const ok = await confirm({
                title: 'Ask everyone to consent again?',
                message: 'Every consent in force ends now. Each member is asked for a new one the next time they sign, or from the banner at the top of their screen.',
                confirmLabel: 'Yes, ask everyone again',
            });
            if (!ok) return;
        }
        setBusy(true); setError(null); setNotice(null);
        try {
            const body = { reason, renew_now: renewNow };
            if (Number(period) !== s.period_months) body.period_months = Number(period);
            if (wording.trim() !== s.wording) body.wording = wording;
            const r = await esignConsentAPI.updateSettings(body);
            setNotice(r.data.message); setReason(''); setRenewNow(false);
            await load(); onSaved && onSaved();
        } catch (e) { setError(getErrorMessage(e)); }
        finally { setBusy(false); }
    };

    return (
        <div className="card p-4 mb-4">
            <h3 className="section-title mb-1">Settings</h3>
            <p className="text-sm text-gray-500 mb-3">
                A new consent applies from the day it is signed. Members are reminded 30 and 7 days before theirs runs out.
                Wording version {s.wording_version}{s.updated_at ? `, last changed ${formatDate(s.updated_at)}` : ''}.
            </p>
            {error && <ErrorMessage message={error} />}
            {notice && <div className="bg-green-50 border border-green-200 rounded-lg p-3 mb-3 text-sm text-green-800">{notice}</div>}
            <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">A consent lasts</span>
                    <select className="input w-full mt-1" value={period} onChange={e => setPeriod(e.target.value)} disabled={!s.can_edit}>
                        <option value={12}>One year (renewed yearly)</option>
                        <option value={6}>Six months (renewed twice a year)</option>
                    </select>
                    <span className="text-xs text-gray-500">A change applies to consents signed from now on; those in force keep their end date.</span>
                </label>
                {s.can_edit && (
                    <label className="flex items-start gap-2 mt-6">
                        <input type="checkbox" className="mt-1 h-5 w-5" checked={renewNow} onChange={e => setRenewNow(e.target.checked)} />
                        <span className="text-sm text-gray-700 dark:text-gray-300">Ask everyone to consent again now (for example after changing the wording)</span>
                    </label>
                )}
            </div>
            <button type="button" className="text-sm text-primary-600 font-medium mt-3 py-1" onClick={() => setOpenWording(o => !o)}>
                {openWording ? 'Hide the wording' : (s.can_edit ? 'Show and change the wording' : 'Show the wording')}
            </button>
            {openWording && (
                <div className="mt-2">
                    <textarea className="input w-full font-mono text-xs" rows={16} value={wording} onChange={e => setWording(e.target.value)} readOnly={!s.can_edit} />
                    <p className="text-xs text-gray-500 mt-1">Filled in for each person when they sign: <code>{PLACEHOLDERS}</code>. The citations come from Laws (the Electronic Signatures Act and the Data Protection and Privacy Act as adopted there). Saving a new wording makes it version {s.wording_version + 1}; forms already signed keep the words they were signed with.</p>
                </div>
            )}
            {versions.length > 0 && (
                <div className="mt-4">
                    <p className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Every wording kept</p>
                    <ul className="divide-y divide-gray-100 dark:divide-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl">
                        {versions.map(v => (
                            <li key={v.version} className="p-3 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold">Version {v.version}</span>
                                    {v.in_use && <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-800">in use</span>}
                                    <span className="text-gray-500 flex-1 min-w-[12rem]">
                                        {formatDate(v.created_at)}{v.created_by_name ? ` · ${v.created_by_name}` : ''}{v.reason ? ` · ${v.reason}` : ''} · signed by {v.signed_with_it}
                                    </span>
                                    <button type="button" className="text-primary-600 font-medium py-1"
                                        onClick={async () => {
                                            if (shown && shown.version === v.version) { setShown(null); return; }
                                            try { const r = await esignConsentAPI.getWording(v.version); setShown(r.data.data); } catch (e) { setError(getErrorMessage(e)); }
                                        }}>
                                        {shown && shown.version === v.version ? 'Hide' : 'Read'}
                                    </button>
                                    {s.can_edit && !v.in_use && shown && shown.version === v.version && (
                                        <button type="button" className="text-primary-600 font-medium py-1"
                                            onClick={() => { setWording(shown.wording); setOpenWording(true); }}>
                                            Use this wording again
                                        </button>
                                    )}
                                </div>
                                {shown && shown.version === v.version && (
                                    <pre className="mt-2 whitespace-pre-wrap text-xs bg-gray-50 dark:bg-gray-800 rounded-lg p-3 font-sans">{shown.wording}</pre>
                                )}
                            </li>
                        ))}
                    </ul>
                    <p className="text-xs text-gray-500 mt-1">Using an earlier wording again saves it as a new version, so the history stays complete.</p>
                </div>
            )}
            {s.can_edit && changed && (
                <div className="mt-3 flex flex-col sm:flex-row gap-2">
                    <input className="input flex-1" placeholder="Reason for the change (at least 5 characters)" value={reason} onChange={e => setReason(e.target.value)} />
                    <button type="button" className="btn-secondary" onClick={() => { setPeriod(s.period_months); setWording(s.wording); setRenewNow(false); }}>Undo</button>
                    <button type="button" className="btn-primary" disabled={busy || reason.trim().length < 5} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
                </div>
            )}
        </div>
    );
};

const ESignConsentsPage = () => {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState('');
    const [openUser, setOpenUser] = useState(null);
    const [history, setHistory] = useState({});

    const load = useCallback(async () => {
        try {
            const r = await esignConsentAPI.getRegister();
            setData(r.data.data); setError(null);
        } catch (e) { setError(getErrorMessage(e)); }
    }, []);
    useEffect(() => {
        load();
        window.addEventListener(CONSENT_CHANGED, load);
        return () => window.removeEventListener(CONSENT_CHANGED, load);
    }, [load]);

    const rows = useMemo(() => (data?.rows || []).filter(r => !filter || r.state === filter), [data, filter]);

    const toggle = async (userId) => {
        if (openUser === userId) { setOpenUser(null); return; }
        setOpenUser(userId);
        if (!history[userId]) {
            try {
                const r = await esignConsentAPI.getUserHistory(userId);
                setHistory(h => ({ ...h, [userId]: r.data.data }));
            } catch (e) { setError(getErrorMessage(e)); }
        }
    };
    const view = async (id) => { try { await viewConsentForm(id); } catch (e) { setError(getErrorMessage(e)); } };

    const t = data?.totals;
    return (
        <div>
            <PageHeader title="Consents to electronic signatures"
                subtitle="Every member's consent to signing electronically, renewed every year (or six months). The forms are filed under Documents › Compliance › Consents › E-signature." />
            {error && <ErrorMessage message={error} />}
            <SettingsCard onSaved={load} />
            {t && (
                <div className="flex gap-2 overflow-x-auto pb-2 mb-3 -mx-1 px-1">
                    {FILTERS.map(([k, label]) => {
                        const n = k === '' ? t.all : t[{ VALID: 'valid', EXPIRING: 'expiring', EXPIRED: 'expired', WITHDRAWN: 'withdrawn', NONE: 'none' }[k]];
                        return (
                            <button key={k} type="button" onClick={() => setFilter(k)}
                                className={`whitespace-nowrap px-3 py-2 rounded-full text-sm border ${filter === k ? 'bg-primary-600 text-white border-primary-600' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'}`}>
                                {label} <span className="opacity-75">({n})</span>
                            </button>
                        );
                    })}
                </div>
            )}
            <div className="card divide-y divide-gray-100 dark:divide-gray-800">
                {rows.length === 0 && <p className="p-4 text-sm text-gray-500">{data ? 'Nobody in this group.' : 'Loading…'}</p>}
                {rows.map(r => (
                    <div key={r.user_id} className="p-3 sm:p-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex-1 min-w-[12rem]">
                                <p className="font-medium text-gray-900 dark:text-gray-100">{r.name}</p>
                                <p className="text-xs text-gray-500">{r.roles}{!r.has_signature ? ' · no signature drawn yet' : ''}</p>
                            </div>
                            <ConsentStateBadge state={r.state} />
                            <span className="text-sm text-gray-600 dark:text-gray-300 w-full sm:w-auto">
                                {r.state === 'VALID' || r.state === 'EXPIRING' ? `until ${formatDate(r.valid_until)} (${r.days_left} days)`
                                    : r.state === 'EXPIRED' ? (r.ended_early ? 'ended early — asked to consent again' : `ran out ${formatDate(r.valid_until)}`)
                                        : r.state === 'WITHDRAWN' ? `withdrawn ${formatDate(r.withdrawn_at)}` : ''}
                            </span>
                            <div className="flex gap-3">
                                {r.consent_id && r.document_id && <button type="button" className="text-sm text-primary-600 font-medium py-1" onClick={() => view(r.consent_id)}>View form</button>}
                                {r.consents_given > 0 && <button type="button" className="text-sm text-gray-600 dark:text-gray-300 py-1" onClick={() => toggle(r.user_id)}>{openUser === r.user_id ? 'Hide' : `All forms (${r.consents_given})`}</button>}
                            </div>
                        </div>
                        {r.state === 'WITHDRAWN' && r.withdrawal_reason && <p className="text-xs text-gray-500 mt-1">Reason: {r.withdrawal_reason}</p>}
                        {openUser === r.user_id && (
                            <ul className="mt-2 ml-1 space-y-1">
                                {(history[r.user_id] || []).map(h => (
                                    <li key={h.id} className="text-sm flex flex-wrap gap-2 items-center">
                                        <span className="text-gray-700 dark:text-gray-300">Signed {formatDate(h.signed_at)} · {formatDate(h.valid_from)} – {formatDate(h.valid_until)} · {h.status.toLowerCase()}</span>
                                        <span className="text-xs text-gray-400">{h.document_reference}</span>
                                        {h.document_id && <button type="button" className="text-primary-600 text-sm" onClick={() => view(h.id)}>View</button>}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};

export default ESignConsentsPage;
