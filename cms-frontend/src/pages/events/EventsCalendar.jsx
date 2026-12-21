// ============================================================
// v1.94.0 — THE CALENDAR VIEW of the Events page (the default view;
// "List" is the other). A month at a time, Monday first; every date an
// event falls on (a repeating event on each of its dates). Click an entry
// for its details; a company meeting opens its meeting.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { eventsAPI } from '../../api/endpoints';
import { getErrorMessage } from '../../utils/helpers';
import ErrorMessage from '../../components/common/ErrorMessage';
import { ChevronLeftIcon, ChevronRightIcon, VideoCameraIcon, ArrowPathIcon, XMarkIcon } from '@heroicons/react/24/outline';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const time = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const longDateTime = (iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// colour by what the entry is
const toneOf = (o) => {
    if (o.status === 'CANCELLED') return 'bg-gray-100 text-gray-400 line-through';
    if (o.source === 'MEETING') return 'bg-primary-100 text-primary-800';
    if (o.source === 'ANNIVERSARY') return 'bg-violet-100 text-violet-800';
    if (o.status === 'DRAFT' || o.status === 'PENDING_APPROVAL') return 'bg-amber-100 text-amber-900';
    if (o.status === 'COMPLETED') return 'bg-green-50 text-green-700';
    return 'bg-teal-100 text-teal-800';
};

const MEETING_LABEL = { AGM: 'Annual General Meeting', EGM: 'Extraordinary General Meeting', BOARD: 'Board meeting' };
const REPEAT_LABEL = { DAILY: 'every day', WEEKLY: 'every week', MONTHLY: 'every month', ANNUALLY: 'every year' };

const OccurrenceModal = ({ o, onClose }) => (
    <div className="fixed inset-0 z-50 overflow-y-auto">
        <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
        <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full p-6">
                <button className="absolute top-3 right-3 text-gray-400 hover:text-gray-600" onClick={onClose} aria-label="Close"><XMarkIcon className="h-5 w-5" /></button>
                <p className="text-xs text-gray-400 font-mono">{o.reference_code}</p>
                <h3 className="text-lg font-semibold text-gray-900 pr-6">{o.title}</h3>
                <p className="text-sm text-gray-500">{o.event_type}{o.meeting_type ? ` · ${MEETING_LABEL[o.meeting_type]}` : ''}</p>
                <div className="mt-3 space-y-1 text-sm text-gray-700">
                    <p>{longDateTime(o.event_date)}{o.end_date ? ` – ${time(o.end_date)}` : ''}</p>
                    {o.location && <p>{o.location}</p>}
                    {o.repeats && <p className="text-violet-700 flex items-center gap-1"><ArrowPathIcon className="h-4 w-4" />Repeats {REPEAT_LABEL[o.recurrence] || ''} (first on {new Date(o.first_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })})</p>}
                    {o.is_online && o.meeting_link && (
                        <a href={o.meeting_link} target="_blank" rel="noreferrer" className="text-primary-700 underline inline-flex items-center gap-1">
                            <VideoCameraIcon className="h-4 w-4" />Join online
                        </a>
                    )}
                    <p className="text-xs text-gray-500">Status: {o.status === 'APPROVED' ? 'Confirmed' : o.status.toLowerCase().replace('_', ' ')}{o.meeting_status ? ` · meeting ${o.meeting_status.toLowerCase().replace('_', ' ')}` : ''}</p>
                </div>
                {o.source === 'MEETING' && (
                    <p className="mt-3 text-xs text-gray-500">This entry follows its meeting — the notice (emailed to everyone on its register), changes and cancellation are made on the meeting's page.</p>
                )}
                {o.source === 'ANNIVERSARY' && (
                    <p className="mt-3 text-xs text-gray-500">Every member is told on the day. It follows the date of incorporation under Tax › Registration.</p>
                )}
                <div className="mt-4 flex justify-end gap-2">
                    {o.meeting_id && <Link to={`/meetings/${o.meeting_id}`} className="btn-primary text-sm">Open the meeting</Link>}
                    <button className="btn-secondary text-sm" onClick={onClose}>Close</button>
                </div>
            </div>
        </div>
    </div>
);

const EventsCalendar = ({ reloadKey = 0 }) => {
    const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [open, setOpen] = useState(null);
    const [showCancelled, setShowCancelled] = useState(false);

    // six weeks from the Monday on or before the 1st
    const days = useMemo(() => {
        const first = new Date(month);
        const shift = (first.getDay() + 6) % 7;
        const start = new Date(first.getFullYear(), first.getMonth(), 1 - shift);
        return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    }, [month]);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const r = await eventsAPI.getCalendar({ from: ymd(days[0]), to: ymd(days[41]), cancelled: showCancelled ? 1 : undefined });
            setItems(r.data.data || []);
            setError(null);
        } catch (err) { setError(getErrorMessage(err)); } finally { setLoading(false); }
    }, [days, showCancelled]);
    useEffect(() => { load(); }, [load, reloadKey]);

    const byDay = useMemo(() => {
        const m = {};
        for (const o of items) {
            const s = new Date(o.event_date);
            const e = o.end_date ? new Date(o.end_date) : s;
            // an entry spanning several days shows on each (at most a fortnight)
            for (let d = new Date(s.getFullYear(), s.getMonth(), s.getDate()), n = 0; d <= e && n < 14; d.setDate(d.getDate() + 1), n++) {
                (m[ymd(d)] = m[ymd(d)] || []).push(o);
            }
        }
        return m;
    }, [items]);

    const today = ymd(new Date());
    const label = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const go = (k) => setMonth(m => new Date(m.getFullYear(), m.getMonth() + k, 1));

    return (
        <div className="card" data-tour="events-calendar">
            {error && <div className="mb-3"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                    <button className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50" onClick={() => go(-1)} aria-label="Previous month"><ChevronLeftIcon className="h-4 w-4" /></button>
                    <h3 className="text-base font-semibold text-gray-900 w-40 text-center">{label}</h3>
                    <button className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50" onClick={() => go(1)} aria-label="Next month"><ChevronRightIcon className="h-4 w-4" /></button>
                    <button className="text-xs text-primary-700 underline ml-1" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</button>
                    {loading && <span className="text-xs text-gray-400">Loading…</span>}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-500">
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-primary-200" />Company meeting</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-teal-200" />Event</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-amber-200" />Waiting for approval</span>
                    <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-violet-200" />Anniversary</span>
                    <label className="inline-flex items-center gap-1"><input type="checkbox" checked={showCancelled} onChange={e => setShowCancelled(e.target.checked)} />Cancelled</label>
                </div>
            </div>
            <div className="grid grid-cols-7 text-[11px] font-medium text-gray-500 border-b border-gray-100">
                {WEEKDAYS.map(w => <div key={w} className="px-1 py-1 text-center">{w}</div>)}
            </div>
            <div className="grid grid-cols-7">
                {days.map(d => {
                    const k = ymd(d);
                    const list = byDay[k] || [];
                    const inMonth = d.getMonth() === month.getMonth();
                    return (
                        <div key={k} className={`min-h-[88px] border-b border-r border-gray-100 p-1 ${inMonth ? '' : 'bg-gray-50/60'}`}>
                            <div className={`text-[11px] mb-0.5 ${k === today ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary-700 text-white font-semibold' : inMonth ? 'text-gray-700' : 'text-gray-300'}`}>{d.getDate()}</div>
                            <div className="space-y-0.5">
                                {list.slice(0, 3).map((o, i) => (
                                    <button key={`${o.id}-${o.occurrence}-${i}`} onClick={() => setOpen(o)} title={o.title}
                                        className={`block w-full truncate rounded px-1 py-0.5 text-left text-[11px] ${toneOf(o)}`}>
                                        {o.source !== 'ANNIVERSARY' && <span className="opacity-70">{time(o.event_date)} </span>}{o.title}
                                    </button>
                                ))}
                                {list.length > 3 && <p className="text-[10px] text-gray-400 px-1">+{list.length - 3} more</p>}
                            </div>
                        </div>
                    );
                })}
            </div>
            {open && <OccurrenceModal o={open} onClose={() => setOpen(null)} />}
        </div>
    );
};

export default EventsCalendar;
