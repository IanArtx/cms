// ============================================================
// STATISTICS KIT (v1.99.0) — the frame of the statistics pages and the
// small charts they are made of. Every chart also says its numbers in
// text, so nothing depends on colour alone. Figures come from the
// server; nothing is worked out here beyond the length of a bar.
// ============================================================
import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeftIcon, InformationCircleIcon } from '@heroicons/react/24/outline';
import { statisticsAPI } from '../../api/endpoints';
import { useAuth } from '../../contexts/AuthContext';
import ErrorMessage from '../common/ErrorMessage';
import PageHeader from '../common/PageHeader'; // v1.100.1
import { getErrorMessage } from '../../utils/helpers';

export const OFFICERS = ['Director', 'Treasurer', 'Assistant Treasurer', 'Secretary', 'Assistant Secretary', 'Admin'];
const muted = { color: 'var(--cms-text-muted)' };
const soft = { color: 'var(--cms-text-secondary)' };

// ---- numbers, days and months ---------------------------------------
const SIGN = { EUR: '€', USD: '$', GBP: '£' };
export const money = (code, n, { short = false, sign = false } = {}) => {
    if (n === null || n === undefined) return '–';
    const v = Math.abs(Number(n));
    const minus = Number(n) < 0 ? '−' : sign && Number(n) > 0 ? '+' : '';
    let s;
    if (short && v >= 1e6) s = `${(v / 1e6).toFixed(v >= 1e9 ? 0 : 1).replace(/\.0$/, '')}M`;
    else s = v.toLocaleString('en-GB', { maximumFractionDigits: v >= 1000 || Number.isInteger(v) ? 0 : 2, minimumFractionDigits: v < 1000 && !Number.isInteger(v) ? 2 : 0 });
    return SIGN[code] ? `${minus}${SIGN[code]}${s}` : `${minus}${code ? `${code} ` : ''}${s}`;
};
export const ugx = (p, o) => money('UGX', p && typeof p === 'object' ? p.ugx : p, o);
export const eur = (p) => (p && p.eur !== null && p.eur !== undefined ? money('EUR', p.eur) : '');
export const pctText = (n) => (n === null || n === undefined ? '–' : `${Number(n).toLocaleString('en-GB', { maximumFractionDigits: 1 })}%`);
export const monthShort = (m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).slice(0, 3);
export const monthLong = (m, year = true) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
export const dayText = (d, year = true) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).replace('Sept', 'Sep') : '');
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---- the time shown: kept in the address, so every page shows the same
export const useRange = () => {
    const [params] = useSearchParams();
    const range = params.get('range') || 'fy'; const year = params.get('year');
    const q = new URLSearchParams();
    if (range !== 'fy') q.set('range', range); else if (year) q.set('year', year);
    const text = q.toString();
    return { range, year, params: { range, ...(year ? { year } : {}) }, search: text ? `?${text}` : '' };
};
export const useStat = (fetch, deps) => {
    const [state, setState] = useState({ loading: true, data: null, error: null });
    const [n, setN] = useState(0);
    useEffect(() => {
        let live = true;
        setState((s) => ({ ...s, loading: true, error: null }));
        fetch().then((r) => live && setState({ loading: false, data: r.data.data, error: null })).catch((e) => live && setState({ loading: false, data: null, error: getErrorMessage(e) }));
        return () => { live = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [...deps, n]);
    return { ...state, reload: useCallback(() => setN((x) => x + 1), []) };
};

// ---- the frame ------------------------------------------------------
const PAGES = [['', 'Overview'], ['/members', 'Members and pledging'], ['/member-by-member', 'Member by member', true], ['/goals', 'Capital goals'], ['/money', 'Money and FX'], ['/investments', 'Investments'], ['/office', 'Office and governance', true], ['/deadlines', 'Legal deadlines'], ['/mine', 'My figures'], ['/look-at', 'Figures to look at'], ['/use', 'System use', true], ['/health', 'System health', true]];
export const StatFrame = ({ title, who, ranges = false, back = true, state, right = null, children }) => {
    const { hasRole } = useAuth();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const [, setParams] = useSearchParams();
    const r = useRange();
    const [years, setYears] = useState([]);
    useEffect(() => { if (ranges) statisticsAPI.years().then((x) => setYears(x.data.data)).catch(() => {}); }, [ranges]);
    const pick = (p) => setParams(p, { replace: true });
    const d = state?.data;
    const sub = d?.range ? `${d.range.label}${d.range.range === 'fy' ? `, ${dayText(d.range.start, false)} to ${dayText(d.range.to)}` : ''}` : null;
    const now = years[0];
    return (
        <>
        <div className="hidden md:block"><PageHeader title={title} subtitle={[sub, who].filter(Boolean).join('. ')} actions={right || null} /></div>
        <div className="stat md:grid md:grid-cols-[210px_minmax(0,1fr)] md:gap-6 md:items-start">
            <nav className="stat-side hidden md:block card !p-2" aria-label="Statistics pages">
                {PAGES.filter(([, , officers]) => !officers || hasRole(OFFICERS)).map(([p, label]) => <NavLink key={p} end={!p} to={`/statistics${p}${r.search}`} className={({ isActive }) => (isActive ? 'on' : '')}>{label}</NavLink>)}
                <Link to="/budget">Budget</Link>
            </nav>
            <div className="min-w-0">
                <div className="flex items-start gap-3 mb-3 flex-wrap md:hidden">
                    {back && <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/statistics'))} aria-label="Back" className="btn-secondary !w-11 !min-h-[44px] !p-0"><ChevronLeftIcon className="w-5 h-5" /></button>}
                    <div className="flex-1 min-w-[180px]">
                        <h1 className="m-0 text-[22px] leading-tight font-extrabold" style={{ color: 'var(--cms-text-primary)' }}>{title}</h1>
                        <p className="m-0 text-xs" style={muted}>{[sub, who].filter(Boolean).join('. ')}</p>
                    </div>
                    {right}
                </div>
                {ranges && (
                    <div className="flex gap-2 mb-3 md:mb-4 flex-wrap items-center" role="group" aria-label="Time shown">
                        <button type="button" className={`pill ${r.range === 'month' ? 'pill-on' : ''}`} aria-pressed={r.range === 'month'} onClick={() => pick({ range: 'month' })}>This month</button>
                        <button type="button" className={`pill ${r.range === 'fy' && (!r.year || Number(r.year) === now?.end_year) ? 'pill-on' : ''}`} aria-pressed={r.range === 'fy'} onClick={() => pick({})}>{now ? `FY ${now.label}` : 'This year'}</button>
                        {years.slice(1).map((y) => <button key={y.end_year} type="button" className={`pill ${r.range === 'fy' && Number(r.year) === y.end_year ? 'pill-on' : ''}`} onClick={() => pick({ year: String(y.end_year) })}>FY {y.label}</button>)}
                        <button type="button" className={`pill ${r.range === 'all' ? 'pill-on' : ''}`} aria-pressed={r.range === 'all'} onClick={() => pick({ range: 'all' })}>All</button>
                    </div>
                )}
                {state?.error && <ErrorMessage message={state.error} />}
                {state?.loading && !d && <div className="hero opacity-60 h-40" aria-busy="true" aria-label="Loading" />}
                {(!state || d) && <div key={pathname} className="enter">{children}</div>}
            </div>
        </div>
        </>
    );
};
export const Info = ({ figure }) => {
    const { search } = useRange();
    return <Link to={`/statistics/figure/${figure}${search}`} aria-label="How this figure is worked out" title="How this figure is worked out" className="w-11 h-11 -m-3 flex items-center justify-center flex-shrink-0" style={muted}><InformationCircleIcon className="w-[18px] h-[18px]" /></Link>;
};
export const StatCard = ({ title, unit, figure, note, children, className = '' }) => (
    <section className={`card ${className}`}>
        <div className="flex items-start justify-between gap-3">
            <div><h2 className="m-0 text-[15px] md:text-base font-extrabold md:font-semibold leading-snug" style={{ color: 'var(--cms-text-primary)' }}>{title}</h2>{unit && <p className="m-0 text-xs" style={muted}>{unit}</p>}</div>
            {figure && <Info figure={figure} />}
        </div>
        <div className="mt-2.5">{children}</div>
        {note && <p className="mt-2.5 mb-0 text-[13px] leading-relaxed" style={soft}>{note}</p>}
    </section>
);
export const Tile = ({ label, value, sub, tone = '', to, figure }) => {
    const { search } = useRange();
    const body = <><span className="text-xs" style={soft}>{label}</span><span className="stat-num text-[21px] md:text-2xl font-extrabold leading-tight">{value}</span>{sub && <span className="text-xs leading-snug" style={soft}>{sub}</span>}</>;
    const cls = `tile ${tone ? `tile-${tone}` : ''}`;
    const go = to || (figure ? `/statistics/figure/${figure}${search}` : null);
    return go ? <Link to={go} className={`${cls} press`}>{body}</Link> : <div className={cls}>{body}</div>;
};
export const Hero = ({ label, value, side, children, note }) => (
    <section className="hero">
        <div className="text-[13px] hero-soft">{label}</div>
        <div className="flex items-baseline gap-2.5 flex-wrap mt-0.5"><span className="stat-num text-[32px] md:text-4xl font-extrabold leading-tight">{value}</span>{side && <span className="stat-num text-sm hero-soft">{side}</span>}</div>
        {children}
        {note && <p className="mt-2.5 mb-0 text-[13px] leading-relaxed hero-soft">{note}</p>}
    </section>
);
export const Rows = ({ rows }) => <div>{rows.filter(Boolean).map(([label, value, sub, tone]) => <div key={label} className="stat-row"><span className="flex-1 min-w-0">{label}{sub && <span className="block text-xs" style={muted}>{sub}</span>}</span><span className="stat-num font-extrabold text-right" style={tone ? { color: `var(--c-${tone})` } : undefined}>{value}</span></div>)}</div>;

// ---- charts ---------------------------------------------------------
// Bars by month; `goal` draws the grey bar behind (what was called), `line` one dashed line.
export const MonthBars = ({ items, label, goalName = null, line = null, small = false }) => {
    const top = Math.max(1, ...items.map((i) => Math.max(i.value, i.goal || 0)), line || 0) * 1.02;
    const many = items.length > 14; const H = 118;
    const letter = items.length > 8;
    return (
        <div className={many ? 'overflow-x-auto' : ''} tabIndex={many ? 0 : undefined} role="img" aria-label={`${label}: ${items.map((i) => `${monthLong(i.month)} ${i.text}${i.goal ? ` of ${i.goalText || i.goal}` : ''}`).join(', ')}`}>
            <div className="relative" style={{ minWidth: many ? items.length * 34 : undefined }}>
                <div className="flex items-end gap-1.5 md:gap-2.5" style={{ height: H + 18, borderBottom: '1px solid var(--cms-border-strong)' }}>
                    {items.map((i) => {
                        const h = Math.max(0, i.value) / top * H; const g = (i.goal || 0) / top * H;
                        return (
                            <div key={i.month} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full" title={`${monthLong(i.month)}: ${i.text}${i.goal ? ` of ${i.goalText || i.goal}${goalName ? ` ${goalName}` : ''}` : ''}`}>
                                <span className="stat-num text-[10px] md:text-[11px] font-bold mb-0.5 whitespace-nowrap" style={{ color: 'var(--cms-text-primary)' }}>{i.short ?? i.text}</span>
                                <div className="relative w-full" style={{ height: Math.max(h, g), maxWidth: small ? 26 : 44 }}>
                                    {i.goal > 0 && <div className="absolute inset-x-0 bottom-0 rounded-t-md" style={{ height: g, background: 'var(--c-track)' }} />}
                                    <div className="absolute inset-x-0 bottom-0 rounded-t-md" style={{ height: h, background: i.low ? 'var(--c-low)' : 'var(--c-main)' }} />
                                </div>
                            </div>
                        );
                    })}
                </div>
                {line !== null && line > 0 && <div className="absolute inset-x-0" style={{ bottom: 18 + (line / top) * H, borderTop: '1.5px dashed var(--c-mark)' }} />}
                <div className="flex gap-1.5 md:gap-2.5 h-[18px]">{items.map((i) => <span key={i.month} className="flex-1 min-w-0 text-center text-[11px] leading-[18px]" style={soft}>{letter && !many ? monthShort(i.month).slice(0, 1) : monthShort(i.month)}</span>)}</div>
            </div>
        </div>
    );
};
// Bars lying down, one per name; `mark` is a dark line (budget, equal share, limit).
export const NameBars = ({ items, max = null, nameWidth = 110 }) => {
    const top = max || Math.max(1e-9, ...items.map((i) => Math.max(i.value || 0, i.mark || 0)));
    return (
        <div className="space-y-2">
            {items.map((i) => (
                <div key={i.name} className="flex items-center gap-2.5 text-[13px]" style={{ color: 'var(--cms-text-primary)' }}>
                    <span className="font-semibold leading-tight flex-shrink-0" style={{ width: nameWidth }}>{i.name}</span>
                    <div className="relative flex-1 h-4 rounded" style={{ background: 'var(--c-track)' }}>
                        <div className="h-4 rounded" style={{ width: `${Math.max(0, Math.min(100, ((i.value || 0) / top) * 100))}%`, background: `var(--c-${i.tone || 'main'})` }} />
                        {i.mark > 0 && <div className="absolute -top-0.5 h-5 w-0.5" style={{ left: `calc(${Math.min(100, (i.mark / top) * 100)}% - 1px)`, background: 'var(--c-mark)' }} />}
                    </div>
                    <span className="stat-num font-extrabold text-right flex-shrink-0 min-w-[46px]">{i.text}</span>
                </div>
            ))}
        </div>
    );
};
// One bar cut into parts, with a legend that carries the numbers.
export const SplitBar = ({ parts }) => {
    const all = parts.filter((p) => p.value > 0); const total = all.reduce((s, p) => s + p.value, 0);
    return (
        <div>
            <div className="flex gap-0.5 h-3.5 rounded-md overflow-hidden" style={{ background: 'var(--c-track)' }} aria-hidden="true">{all.map((p) => <div key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color || `var(--c-${p.tone})` }} />)}</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs" style={soft}>{parts.map((p) => <span key={p.label} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: p.color || `var(--c-${p.tone})` }} />{p.label} <b>{p.text ?? p.value}</b></span>)}</div>
        </div>
    );
};
// From the first value to the last through every change.
export const Waterfall = ({ start, steps, end, text }) => {
    let at = start.value; const rows = [{ ...start, from: 0, to: start.value, tone: 'main', bold: true }];
    for (const s of steps) { rows.push({ ...s, from: at, to: at + s.value, tone: s.value >= 0 ? 'ok' : 'low' }); at += s.value; }
    rows.push({ ...end, from: 0, to: end.value, tone: 'main', bold: true });
    const lo = Math.min(0, ...rows.map((r) => Math.min(r.from, r.to))); const hi = Math.max(1, ...rows.map((r) => Math.max(r.from, r.to))); const x = (v) => ((v - lo) / (hi - lo)) * 100;
    return (
        <div className="space-y-2">
            {rows.map((r) => (
                <div key={r.label} className="flex items-center gap-2.5 text-[13px]" style={{ color: 'var(--cms-text-primary)' }}>
                    <span className={`w-[124px] md:w-[150px] flex-shrink-0 leading-tight ${r.bold ? 'font-extrabold' : ''}`}>{r.label}</span>
                    <div className="relative flex-1 h-3.5"><div className="absolute h-3.5 rounded-sm" style={{ left: `${x(Math.min(r.from, r.to))}%`, width: `max(3px, ${x(Math.max(r.from, r.to)) - x(Math.min(r.from, r.to))}%)`, background: `var(--c-${r.tone})` }} /></div>
                    <span className="stat-num font-extrabold text-right w-[64px] flex-shrink-0">{text(r.value, !r.bold)}</span>
                </div>
            ))}
        </div>
    );
};
export const LineChart = ({ points, label }) => {
    if (points.length < 2) return null;
    const ys = points.map((p) => p.value); const lo = Math.min(...ys); const hi = Math.max(...ys); const span = hi - lo || 1; const W = 300; const H = 62;
    const xy = points.map((p, i) => [6 + (i / (points.length - 1)) * (W - 12), 8 + (1 - (p.value - lo) / span) * (H - 16)]);
    const ends = points.length > 7 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : points.length > 4 ? points.map((_, i) => i).filter((i) => i % 2 === 0) : points.map((_, i) => i);
    return (
        <div className="mt-3" role="img" aria-label={`${label}: ${points.map((p) => `${p.name} ${p.text}`).join(', ')}`}>
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto max-h-[110px]" preserveAspectRatio="none"><polyline points={xy.map((p) => p.join(',')).join(' ')} fill="none" stroke="var(--hero-link)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
            <div className="flex justify-between text-[11px] hero-soft">{ends.map((i) => <span key={points[i].name}>{points[i].name}</span>)}</div>
        </div>
    );
};

// Several lines from the same start, in percent (v1.100.0). Each line has its own dash, and its number at the end.
export const PctLines = ({ dates, lines, label }) => {
    const all = lines.flatMap((l) => l.values); const lo = Math.min(0, ...all); const hi = Math.max(0.1, ...all); const W = 320; const H = 130; const span = hi - lo;
    const x = (i) => 6 + (i / Math.max(1, dates.length - 1)) * (W - 62); const y = (v) => 10 + (1 - (v - lo) / span) * (H - 20);
    let last = [...lines].map((l) => ({ ...l, y: y(l.values[l.values.length - 1]) })).sort((a, b) => a.y - b.y); // keep the end numbers apart
    last = last.map((l, i, a) => { if (i && l.y - a[i - 1].y < 13) l.y = a[i - 1].y + 13; return l; });
    const text = (l) => pctText(l.values[l.values.length - 1]).replace('-', '−');
    return (
        <div role="img" aria-label={`${label}: ${lines.map((l) => `${l.name} ${text(l)}`).join(', ')}`}>
            <svg viewBox={`0 0 ${W} ${H + 18}`} className="w-full h-auto" style={{ maxHeight: 240 }}>
                <line x1="6" x2={W - 56} y1={y(0)} y2={y(0)} stroke="var(--cms-border-strong)" strokeWidth="1" />
                {lines.map((l) => <polyline key={l.name} points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={`var(--c-${l.tone})`} strokeWidth="2.4" strokeDasharray={l.dash || undefined} strokeLinejoin="round" strokeLinecap="round" />)}
                {last.map((l) => <text key={l.name} x={W - 50} y={l.y + 4} fontSize="12" fontWeight="800" fill="var(--cms-text-primary)">{text(l)}</text>)}
                {dates.map((d, i) => (dates.length <= 7 || i % Math.ceil(dates.length / 6) === 0 || i === dates.length - 1) && <text key={d} x={x(i)} y={H + 14} fontSize="10.5" textAnchor={i ? 'middle' : 'start'} fill="var(--cms-text-secondary)">{i === dates.length - 1 ? 'now' : monthShort(d.slice(0, 7))}</text>)}
            </svg>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs" style={soft}>{lines.map((l) => <span key={l.name} className="inline-flex items-center gap-1.5"><svg width="22" height="6" aria-hidden="true"><line x1="1" x2="21" y1="3" y2="3" stroke={`var(--c-${l.tone})`} strokeWidth="2.6" strokeDasharray={l.dash || undefined} /></svg>{l.name}</span>)}</div>
        </div>
    );
};
// Bars standing up, one per name (v1.100.0)
export const ColumnBars = ({ items, label }) => {
    const top = Math.max(1, ...items.map((i) => i.value));
    return (
        <div role="img" aria-label={`${label}: ${items.map((i) => `${i.name} ${i.text}`).join(', ')}`}>
            <div className="flex items-end gap-2 md:gap-4" style={{ height: 136, borderBottom: '1px solid var(--cms-border-strong)' }}>{items.map((i) => <div key={i.name} className="flex-1 min-w-0 h-full flex flex-col items-center justify-end"><span className="stat-num text-[11px] font-bold mb-0.5" style={{ color: 'var(--cms-text-primary)' }}>{i.text}</span><div className="w-full rounded-t-md" style={{ height: (Math.max(0, i.value) / top) * 112, maxWidth: 44, background: `var(--c-${i.tone || 'main'})` }} /></div>)}</div>
            <div className="flex gap-2 md:gap-4 h-[18px]">{items.map((i) => <span key={i.name} className="flex-1 min-w-0 text-center text-[11px] leading-[18px] whitespace-nowrap" style={soft}>{i.name}</span>)}</div>
        </div>
    );
};

// ---- the marks of "who paid when" -----------------------------------
export const MARKS = {
    ON_TIME: ['✓', 'on time', 'var(--cms-ok-soft)', 'var(--cms-on-ok)'], GRACE: ['g', 'in the grace days', 'var(--cms-primary-soft)', 'var(--cms-primary-text)'], LATE: ['L', 'late', 'var(--cms-warn-soft)', 'var(--cms-on-warn)'],
    UNPAID: ['!', 'unpaid', 'var(--cms-danger-soft)', 'var(--cms-negative)'], OPEN: ['…', 'not due yet', 'var(--cms-surface-3)', 'var(--cms-text-secondary)'], PARDONED: ['P', 'pardoned', 'var(--cms-violet-soft)', 'var(--cms-violet)'],
    WITHOUT_PLEDGE: ['+', 'paid without a pledge', 'var(--cms-teal-soft)', 'var(--cms-accent)'], NOTHING: ['–', 'nothing pledged', 'var(--cms-surface-3)', 'var(--cms-text-muted)'],
};
export const Mark = ({ state, name, month }) => { const [s, words, bg, fg] = MARKS[state] || MARKS.NOTHING; return <span className="stat-mark" style={{ background: bg, color: fg }} title={`${name ? `${name}, ` : ''}${monthLong(month)}: ${words}`} aria-label={words}>{s}</span>; };
export const MarkLegend = ({ used }) => <div className="flex flex-wrap gap-x-3 gap-y-1.5 mt-3 text-xs" style={soft}>{Object.entries(MARKS).filter(([k]) => used.has(k)).map(([k, [s, w, bg, fg]]) => <span key={k} className="inline-flex items-center gap-1.5"><span className="inline-flex items-center justify-center w-6 h-6 rounded-lg font-extrabold" style={{ background: bg, color: fg }}>{s}</span>{w}</span>)}</div>;
