// ============================================================
// v1.94.0 — THE CALENDAR VIEW of the Events page (the default view;
// "List" is the other). A month at a time, Monday first; every date an
// event falls on (a repeating event on each of its dates). Click an entry
// for its details; a company meeting opens its meeting.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { eventsAPI, meetingsAPI } from '../../api/endpoints';
import { TextLink, docState, localHint, openMeetingDocument, openPaper } from '../meetings/own/kit'; // v1.101.0
import { getErrorMessage } from '../../utils/helpers';
import ErrorMessage from '../../components/common/ErrorMessage';
import { ChevronLeftIcon, ChevronRightIcon, VideoCameraIcon, ArrowPathIcon, XMarkIcon } from '@heroicons/react/24/outline';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// v1.101.0 — a company meeting is always shown in Kampala time, as on its
// own page and its papers, wherever the person is
const zone = (o) => (o.source === 'MEETING' ? { timeZone: 'Africa/Kampala' } : {});
const time = (iso, o = {}) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...zone(o) });
// the calendar day it falls on, as a local date
const dayAt = (iso, o) => (o.source === 'MEETING' ? new Date(`${new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Kampala' })}T12:00:00`) : new Date(iso));
const longDateTime = (iso, o = {}) => new Date(iso).toLocaleString('en-GB', { ...zone(o), weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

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

// v1.101.0 — the meeting's agenda, minutes and papers, the same as on its
// own page (nothing is shown to people who may not read that meeting)
const MeetingPapers = ({ id }) => {
    const [d, setD] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        let live = true;
        setD(null); setError(null);
        meetingsAPI.getById(id).then(r => live && setD(r.data.data)).catch(() => live && setD(false));
        return () => { live = false; };
    }, [id]);
    if (d === null) return <p className="mt-3 text-xs text-gray-400">Looking for its documents…</p>;
    if (d === false) return <p className="mt-3 text-xs text-gray-500">Its documents are for the people invited, the Directors and the Secretary.</p>;
    const own = d.kind === 'INTERNAL';
    const docs = (d.documents || []).filter(x => own || x.related_record_type === 'company_meetings');
    const fail = (e) => setError(e.message);
    return (
        <div className="mt-4">
            <p className="cap m-0">Documents</p>
            {error && <p className="text-xs text-red-600 mt-1 mb-0">{error}</p>}
            <div className="divide-y divide-gray-100">
                {own && !docs.some(x => x.document_type === 'MEETING_AGENDA') && <div className="flex items-center justify-between gap-3 py-1.5 text-sm"><span>Agenda</span><TextLink onClick={() => openPaper(id, 'agenda', 'Agenda').catch(fail)}>Open</TextLink></div>}
                {docs.map(x => { const [l, c] = docState(x); return <div key={x.id} className="flex items-center justify-between gap-3 py-1.5 text-sm"><span className="min-w-0 break-words">{x.title}</span><span className="flex items-center gap-2 flex-shrink-0"><span className={c}>{l}</span><TextLink onClick={() => openMeetingDocument(id, x).catch(fail)}>Open</TextLink></span></div>; })}
                {!own && !docs.length && <p className="text-xs text-gray-500 py-1.5 m-0">None yet.</p>}
            </div>
            {own && d.can.write_minutes && <Link to={`/meetings/${id}/minutes`} className="btn-secondary mt-2 w-full">Write the minutes</Link>}
        </div>
    );
};

const typeName = (o) => o.own_type_name || (o.meeting_type ? MEETING_LABEL[o.meeting_type] : null);
// One entry: on the computer a card beside the month, on a phone below it
const Details = ({ o, onClose }) => (
    <section className="card relative" aria-live="polite">
        <button className="absolute top-2 right-2 btn-icon" onClick={onClose} aria-label="Close"><XMarkIcon className="h-5 w-5" /></button>
        <p className="text-[13px] font-semibold m-0 pr-9" style={{ color: 'var(--cms-primary-text)' }}>{longDateTime(o.event_date, o)}{o.end_date ? ` – ${time(o.end_date, o)}` : ''}{o.source === 'MEETING' && localHint(new Date(o.event_date)) ? <span className="block text-xs font-normal" style={{ color: 'var(--cms-text-secondary)' }}>Kampala time. {localHint(new Date(o.event_date))}</span> : null}</p>
        <h3 className="text-lg font-semibold m-0 mt-1 pr-6 break-words" style={{ color: 'var(--cms-text-primary)' }}>{o.title}</h3>
        <p className="text-sm m-0 mt-0.5" style={{ color: 'var(--cms-text-secondary)' }}>{[typeName(o) && typeName(o) !== o.title ? typeName(o) : !typeName(o) ? o.event_type : null, o.location, o.status === 'APPROVED' ? null : o.status.toLowerCase().replace('_', ' ')].filter(Boolean).join(' · ')}</p>
        <div className="mt-2 space-y-1 text-sm">
            {o.repeats && <p className="m-0 text-violet-700 flex items-center gap-1"><ArrowPathIcon className="h-4 w-4" />Repeats {REPEAT_LABEL[o.recurrence] || ''} (first on {new Date(o.first_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })})</p>}
            {o.is_online && o.meeting_link && <a href={o.meeting_link} target="_blank" rel="noreferrer" className="text-primary-700 underline inline-flex items-center gap-1"><VideoCameraIcon className="h-4 w-4" />Join online</a>}
            <p className="m-0 text-xs text-gray-400 font-mono">{o.reference_code}</p>
        </div>
        {o.source === 'ANNIVERSARY' && <p className="mt-3 mb-0 text-xs text-gray-500">Every member is told on the day. It follows the date of incorporation under Tax › Registration.</p>}
        {o.meeting_id && <MeetingPapers id={o.meeting_id} />}
        {o.meeting_id && <Link to={`/meetings/${o.meeting_id}`} className="btn-primary mt-3 w-full">Open the meeting</Link>}
    </section>
);

const EventsCalendar = ({ reloadKey = 0 }) => {
    const [params] = useSearchParams();
    // ?date=YYYY-MM-DD opens that month and day (v1.101.0, from a meeting)
    const wanted = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : null;
    const [month, setMonth] = useState(() => { const d = wanted ? new Date(`${wanted}T12:00:00`) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [open, setOpen] = useState(null);
    const [picked, setPicked] = useState(wanted || ymd(new Date())); // phone: the day whose entries are listed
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
            const s = dayAt(o.event_date, o);
            const e = o.end_date ? dayAt(o.end_date, o) : s;
            // an entry spanning several days shows on each (at most a fortnight)
            for (let d = new Date(s.getFullYear(), s.getMonth(), s.getDate()), n = 0; d <= e && n < 14; d.setDate(d.getDate() + 1), n++) {
                (m[ymd(d)] = m[ymd(d)] || []).push(o);
            }
        }
        return m;
    }, [items]);

    // opened from a meeting: its entry is shown at once
    useEffect(() => { if (wanted && byDay[wanted]?.length) setOpen(o => o || byDay[wanted][0]); // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [byDay]);

    const today = ymd(new Date());
    const label = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const go = (k) => setMonth(m => new Date(m.getFullYear(), m.getMonth() + k, 1));

    return (
        <div className={open ? 'md:grid md:grid-cols-[minmax(0,2.4fr)_minmax(280px,1fr)] md:gap-4 md:items-start' : ''}>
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
            <div className="grid grid-cols-7 text-[11px] font-medium text-gray-500 md:border-b border-gray-100">
                {WEEKDAYS.map(w => <div key={w} className="px-1 py-1 text-center">{w}</div>)}
            </div>
            {/* v1.101.0 — a phone shows a dot on the days with something, and lists the chosen day below */}
            <div className="grid grid-cols-7 md:hidden">
                {days.map(d => {
                    const k = ymd(d); const list = byDay[k] || []; const on = k === picked; const inMonth = d.getMonth() === month.getMonth();
                    return (
                        <button key={k} type="button" onClick={() => { setPicked(k); setOpen(null); }} aria-pressed={on}
                            aria-label={`${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${list.length ? `${list.length} in the calendar` : 'nothing'}`}
                            className="num h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-sm" style={on ? { background: '#2563eb', color: '#fff', fontWeight: 800 } : { color: inMonth ? 'var(--cms-text-primary)' : 'var(--cms-text-muted)', opacity: inMonth ? 1 : 0.5, fontWeight: k === today ? 800 : 400, boxShadow: k === today ? 'inset 0 0 0 1.5px var(--cms-border-strong)' : undefined }}>
                            {d.getDate()}<i className="block w-1.5 h-1.5 rounded-full" style={{ background: list.length ? (on ? '#fff' : '#2563eb') : 'transparent' }} />
                        </button>
                    );
                })}
            </div>
            <div className="hidden md:grid grid-cols-7">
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
                                        {o.source !== 'ANNIVERSARY' && <span className="opacity-70">{time(o.event_date, o)} </span>}{o.title}
                                    </button>
                                ))}
                                {list.length > 3 && <p className="text-[10px] text-gray-400 px-1">+{list.length - 3} more</p>}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
            {open && <div className="hidden md:block"><Details o={open} onClose={() => setOpen(null)} /></div>}
            <div className="md:hidden mt-4 space-y-3">
                {(byDay[picked] || []).map((o, i) => (open && open.id === o.id && open.occurrence === o.occurrence) || (byDay[picked] || []).length === 1
                    ? <Details key={`${o.id}-${i}`} o={o} onClose={() => { setOpen(null); setPicked(null); }} />
                    : <button key={`${o.id}-${i}`} type="button" className="tile w-full text-left !flex-row !gap-3 items-center" onClick={() => setOpen(o)}><b className="num text-sm">{o.source === 'ANNIVERSARY' ? '' : time(o.event_date)}</b><span className="flex-1 min-w-0 text-sm font-semibold break-words">{o.title}</span></button>)}
                {picked && !loading && !(byDay[picked] || []).length && <p className="text-sm text-center" style={{ color: 'var(--cms-text-secondary)' }}>Nothing on {new Date(`${picked}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.</p>}
            </div>
        </div>
    );
};

export default EventsCalendar;
