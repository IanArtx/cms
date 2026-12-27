// ============================================================
// BACKUPS — shared pieces (v1.102.0)
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { CloudIcon, EnvelopeIcon } from '@heroicons/react/24/outline';
import { backupsAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { getErrorMessage } from '../../utils/helpers';
import { soft } from '../meetings/own/kit';

export { Card, Rows, Row, TextLink, Note, Seg, Done, soft, ink } from '../meetings/own/kit';

const K = { timeZone: 'Africa/Kampala' };
export const dayTime = (d) => (d ? new Date(d).toLocaleString('en-GB', { ...K, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).replace(' at ', ', ') : '');
export const dayLong = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { ...K, day: 'numeric', month: 'long', year: 'numeric' }) : '');
export const dayShort = (d) => (d ? new Date(d).toLocaleString('en-GB', { ...K, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
export const clock = (d) => (d ? new Date(d).toLocaleTimeString('en-GB', { ...K, hour: '2-digit', minute: '2-digit' }) : '');
export const size = (b) => (b === null || b === undefined ? '–' : b >= 1e6 ? `${(b / 1e6).toLocaleString('en-GB', { maximumFractionDigits: b >= 1e7 ? 0 : 1 })} MB` : b >= 100 ? `${(b / 1e3).toLocaleString('en-GB', { maximumFractionDigits: b >= 1e4 ? 0 : 1 })} KB` : `${b} bytes`);
export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
export const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const EVERY = [['DAY', 'Every day'], ['WEEK', 'Every week'], ['MONTH', 'Every month'], ['QUARTER', 'Every quarter']];
export const everyWords = (s) => `${EVERY.find(([k]) => k === s.every)[1]}${s.every === 'WEEK' ? `, ${WEEK[s.on_day]}` : s.every === 'DAY' ? '' : s.on_day ? `, on the ${ordinal(s.on_day)}` : ', on the last day'}, ${s.at_time}`;
export const keepWords = (n) => (n ? `the last ${n} are kept in each place` : 'all of them are kept');

const STATE = { COMPLETE: ['Complete', 'delta-up'], RUNNING: ['Being made', 'delta-blue'], FAILED: ['Failed', 'delta-down'] };
export const BackupState = ({ b }) => {
    const missing = b.places.filter((p) => p.status === 'FAILED').length; const wait = b.places.filter((p) => p.status === 'WAITING').length;
    const [t, c] = STATE[b.status] || (wait ? ['Tried again soon', 'delta-warn'] : [`${many(missing, 'place')} missing`, 'delta-warn']);
    return <span className={`delta ${c} flex-shrink-0 whitespace-nowrap`}>{t}</span>;
};
export const PlaceIcon = ({ kind }) => { const I = kind === 'EMAIL' ? EnvelopeIcon : CloudIcon; return <span className="ichip ichip-blue"><I className="w-5 h-5" /></span>; };
export const PLACE = { NEW: ['Not finished', 'delta-warn'], WAITING: ['Waits for a Director', 'delta-warn'], APPROVED: ['Connected', 'delta-up'], DECLINED: ['Declined', 'delta-down'], BROKEN: ['Connect again', 'delta-down'] };
export const PlaceState = ({ place, kind }) => { const [t, c] = place ? PLACE[place.status] : ['Not used', '']; return <span className={`delta ${c} flex-shrink-0 whitespace-nowrap`} style={place ? undefined : { background: 'var(--cms-surface-3)', color: 'var(--cms-text-secondary)' }}>{place?.status === 'APPROVED' && kind === 'EMAIL' ? 'On' : t}</span>; };

export const Tabs = () => {
    const nav = useRef(null);
    useEffect(() => { // on a phone the open tab may lie outside the row
        const n = nav.current; const on = n?.querySelector('[aria-current="page"]');
        if (on) n.scrollLeft = on.offsetLeft - (n.clientWidth - on.offsetWidth) / 2;
    }, []);
    return (
    <nav ref={nav} className="relative flex gap-1 overflow-x-auto border-b mb-5 -mt-1" style={{ borderColor: 'var(--cms-border)' }} aria-label="Backups">
        {[['/backups', 'Backups'], ['/backups/how-often', 'How often'], ['/backups/places', 'Where they go'], ['/backups/password', 'Password'], ['/backups/put-back', 'Put a backup back']].map(([to, l]) => (
            <NavLink key={to} to={to} end className="px-3 py-3 text-sm font-semibold whitespace-nowrap border-b-2" style={({ isActive }) => ({ borderColor: isActive ? 'var(--cms-primary-text)' : 'transparent', color: isActive ? 'var(--cms-primary-text)' : 'var(--cms-text-secondary)' })}>{l}</NavLink>
        ))}
    </nav>
    );
};

// Loads something, keeps the error, reloads (and every few seconds while `again` says so)
export const useLoad = (fn, deps, again = null) => {
    const [d, setD] = useState(null); const [error, setError] = useState(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const load = useCallback(() => fn().then((r) => { setD(r.data.data); setError(null); return r.data.data; }).catch((e) => setError(getErrorMessage(e))), deps);
    useEffect(() => { load(); }, [load]);
    const keep = !!(d && again && again(d));
    useEffect(() => { if (!keep) return undefined; const t = setInterval(load, 3000); return () => clearInterval(t); }, [keep, load]);
    return { d, error, setError, load };
};
export const useBackups = () => useLoad(() => backupsAPI.view(), [], (d) => !!d.running);
export const Problem = ({ s }) => (s.error ? <div className="mb-4"><ErrorMessage message={s.error} onDismiss={() => s.setError(null)} /></div> : null);
export const Wait = () => <p className="text-sm" style={soft}>Loading…</p>;
export const Field = ({ id, label, hint, children }) => <div><label className="label" htmlFor={id}>{label}</label>{children}{hint && <p className="m-0 mt-1 text-[12.5px]" style={soft}>{hint}</p>}</div>;
export const STEPS = ['Collect the records', 'Collect the documents', 'Lock with the password', 'Send', 'Read back and compare'];
export const Steps = ({ steps, at, done, count }) => (
    <ol className="list-none m-0 p-0 [&>*+*]:border-t [&>*]:border-[color:var(--cms-border)]">
        {steps.map((n, i) => { const k = done || i + 1 < at ? 'Done' : i + 1 === at ? 'Now' : 'Next'; return <li key={n} className="flex items-center gap-3 py-2.5 text-sm font-semibold"><span className="flex-1">{n}{k === 'Now' && count && <span className="block text-[12.5px] font-normal" style={soft}>{count}</span>}</span>{k === 'Next' ? <span className="text-[13px] font-normal" style={soft}>Next</span> : <span className={`delta ${k === 'Done' ? 'delta-up' : 'delta-blue'}`}>{k}</span>}</li>; })}
    </ol>
);
