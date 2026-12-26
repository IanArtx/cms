// ============================================================
// ALERTS (v1.96.0) — /alerts
// The notifications as a page (phones' bottom bar; the bell keeps its
// pop-up on wider screens). Filtered by kind, grouped by day, each with
// its one action (the notification's own link).
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRightIcon } from '@heroicons/react/24/outline';
import { notificationsAPI } from '../../api/endpoints';
import PageHeader from '../../components/common/PageHeader'; // v1.100.1
import { ALERTS_CHANGED } from '../../components/layout/MobileNav';

// kind of notification, from its type
const kindOf = (t = '') => {
    if (/PLEDGE|CALL|CAPITAL|GOAL/.test(t)) return 'goals';
    if (/MEETING|RESOLUTION|PROXY|NOTICE|LAW|EVENT|ANNIVERSARY/.test(t)) return 'meetings';
    if (/SIGN|ESIGN|CONSENT|CERTIFICATE|DOCUMENT/.test(t)) return 'signing';
    if (/PAY|CONTRIB|REQUISITION|TRANSFER|DIVIDEND|FINE|SAVING|LOAN|FEE|TAX|MONEY|CLAIM/.test(t)) return 'money';
    return 'other';
};
const KIND = {
    money: { label: 'Money', chip: 'ichip-ok', ini: '€' },
    goals: { label: 'Goals', chip: 'ichip-blue', ini: 'G' },
    meetings: { label: 'Meetings', chip: 'ichip-teal', ini: 'M' },
    signing: { label: 'Signing', chip: 'ichip-violet', ini: 'S' },
    other: { label: 'Other', chip: 'ichip-blue', ini: 'i' },
};
const dayLabel = (d) => {
    const x = new Date(d); const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
    if (x.toDateString() === t.toDateString()) return 'Today';
    if (x.toDateString() === y.toDateString()) return 'Yesterday';
    return x.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
};

const AlertsPage = () => {
    const navigate = useNavigate();
    const [list, setList] = useState(null);
    const [tab, setTab] = useState('all');

    const load = useCallback(() => notificationsAPI.getAll({ limit: 60 })
        .then((r) => setList(r.data.data.notifications || [])).catch(() => setList([])), []);
    useEffect(() => { load(); }, [load]);

    const shown = useMemo(() => (list || []).filter((n) => tab === 'all' || kindOf(n.type) === tab), [list, tab]);
    const days = useMemo(() => {
        const out = [];
        shown.forEach((n) => {
            const d = dayLabel(n.created_at);
            const last = out[out.length - 1];
            if (last && last.d === d) last.items.push(n); else out.push({ d, items: [n] });
        });
        return out;
    }, [shown]);

    const open = async (n) => {
        if (!n.is_read) {
            try { await notificationsAPI.markAsRead(n.id); } catch (_) {}
            window.dispatchEvent(new CustomEvent(ALERTS_CHANGED));
        }
        if (n.link) navigate(n.link); else load();
    };
    const readAll = async () => {
        try { await notificationsAPI.markAllAsRead(); } catch (_) {}
        window.dispatchEvent(new CustomEvent(ALERTS_CHANGED));
        load();
    };

    return (
        <div>
            <div className="hidden md:block">
                <PageHeader title="Alerts" subtitle="What the system told you, newest first" actions={<button type="button" onClick={readAll} className="btn-secondary">Mark all read</button>} />
            </div>
            <div className="flex items-end justify-between mb-3 md:hidden">
                <h1 className="m-0 text-[26px] font-extrabold" style={{ color: 'var(--cms-text-primary)' }}>Alerts</h1>
                <button type="button" onClick={readAll} className="btn-secondary !min-h-[40px] text-[13px]">Mark all read</button>
            </div>
            <div className="flex gap-2 overflow-x-auto scrollbar-hidden pb-1" role="tablist">
                {[['all', 'All'], ...Object.entries(KIND).filter(([k]) => k !== 'other').map(([k, v]) => [k, v.label])].map(([k, l]) => (
                    <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`pill ${tab === k ? 'pill-on' : ''}`}>{l}</button>
                ))}
            </div>
            {list === null && <p className="text-sm mt-4" style={{ color: 'var(--cms-text-muted)' }}>Loading…</p>}
            {list && shown.length === 0 && <div className="card mt-4 text-center text-sm" style={{ color: 'var(--cms-text-secondary)' }}>Nothing here.</div>}
            {days.map((g) => (
                <section key={g.d}>
                    <p className="cap mt-5 mb-2">{g.d}</p>
                    <div className="flex flex-col gap-2.5">
                        {g.items.map((n) => {
                            const k = KIND[kindOf(n.type)];
                            return (
                                <div key={n.id} className={`tile ${n.is_read ? '' : 'tile-blue'} !flex-row !gap-3 items-start enter`}>
                                    <span className={`ichip ${k.chip} !w-[42px] !h-[42px] !rounded-[14px] text-[13px]`}>{k.ini}</span>
                                    <span className="flex-1 min-w-0">
                                        <span className="flex justify-between gap-2"><span className="text-sm font-extrabold">{n.title}</span><span className="text-xs whitespace-nowrap" style={{ color: 'var(--cms-text-muted)' }}>{new Date(n.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></span>
                                        {n.body && <span className="block text-[13px] mt-0.5 line-clamp-3" style={{ color: 'var(--cms-text-secondary)' }}>{n.body}</span>}
                                        <button type="button" onClick={() => open(n)} className="btn-secondary !min-h-[38px] text-[13px] mt-2.5" style={{ color: 'var(--cms-primary-text)' }}>
                                            {n.link ? 'Open' : 'Mark read'} <ArrowRightIcon className="w-4 h-4" />
                                        </button>
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </section>
            ))}
            <p className="text-xs text-center mt-5" style={{ color: 'var(--cms-text-muted)' }}>Which alerts also come by email: My profile › Email notifications</p>
        </div>
    );
};

export default AlertsPage;
