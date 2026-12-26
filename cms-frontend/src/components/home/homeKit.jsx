// ============================================================
// Small shared pieces of the v1.96.0 redesign (Home, My standing,
// To do, Alerts, Menu, Capital goals). Look and feel: index.css,
// "PHONE-FIRST KIT".
// ============================================================

import { Link } from 'react-router-dom';
import { ChevronRightIcon } from '@heroicons/react/24/outline';

// Money always with its own currency; whole numbers when they are whole
export const fmtMoney = (code, n, opts = {}) => {
    const v = Number(n || 0);
    const s = v.toLocaleString('en-GB', { maximumFractionDigits: opts.decimals ?? 2, minimumFractionDigits: 0 });
    return `${code ? `${code} ` : ''}${s}`;
};
// Short form for tiles: 410,000 → 410k, 63,400,000 → 63.4m
export const fmtShort = (code, n) => {
    const v = Math.abs(Number(n || 0));
    const sign = Number(n) < 0 ? '−' : '';
    let s;
    if (v >= 1e6) s = `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}m`;
    else if (v >= 1e4) s = `${Math.round(v / 1e3)}k`;
    else s = v.toLocaleString('en-GB', { maximumFractionDigits: 2 });
    return `${code ? `${code} ` : ''}${sign}${s.replace('.0m', 'm')}`;
};
export const daysUntil = (d) => (d ? Math.ceil((new Date(`${String(d).slice(0, 10)}T23:59:59`) - new Date()) / 86400000) : null);
export const shortDate = (d) => (d ? new Date(String(d).length <= 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
export const firstWord = (s) => String(s || '').split(' ')[0];

// Progress ring (conic gradient) with the figure inside
export const Ring = ({ pct = 0, size = 60, color = '#2563eb', label, track = 'var(--cms-surface-3)' }) => {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    const inner = Math.round(size * 0.78);
    return (
        <span className="ring" style={{ width: size, height: size, background: `conic-gradient(${color} ${p}%, ${track} 0)` }} aria-hidden="true">
            <span style={{ width: inner, height: inner, fontSize: size >= 70 ? 16 : 13 }}>{label ?? `${Math.round(p)}%`}</span>
        </span>
    );
};

// Section heading with an optional "see all" link
export const SectionHead = ({ title, to, linkLabel = 'See all', right = null }) => (
    <div className="flex items-center justify-between mt-6 mb-2.5">
        <h2 className="m-0 text-base font-extrabold md:font-semibold" style={{ color: 'var(--cms-text-primary)' }}>{title}</h2>
        {right || (to ? <Link to={to} className="text-[13px] font-bold" style={{ color: 'var(--cms-primary-text)' }}>{linkLabel}</Link> : null)}
    </div>
);

// One row of a list card that opens something
export const RowLink = ({ to, chip, chipCls = 'ichip-blue', title, sub, right, onClick }) => {
    const body = (
        <>
            {chip !== undefined && <span className={`ichip ${chipCls}`}>{chip}</span>}
            <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold truncate">{title}</span>
                {sub && <span className="block text-xs truncate" style={{ color: 'var(--cms-text-secondary)' }}>{sub}</span>}
            </span>
            {right !== undefined ? right : <ChevronRightIcon className="w-4 h-4 flex-shrink-0" style={{ color: 'var(--cms-text-muted)' }} />}
        </>
    );
    if (onClick) return <button type="button" onClick={onClick} className="list-row w-full text-left">{body}</button>;
    return <Link to={to} className="list-row">{body}</Link>;
};

export const TINT_CHIP = { red: 'ichip-red', violet: 'ichip-violet', teal: 'ichip-teal', warn: 'ichip-warn', ok: 'ichip-ok', blue: 'ichip-blue' };
export const TINT_DELTA = { red: 'delta-down', violet: 'delta-violet', teal: 'delta-up', warn: 'delta-warn', ok: 'delta-up', blue: 'delta-blue' };
export const TINT_TILE = { red: 'tile-red', violet: '', teal: 'tile-teal', warn: 'tile-warn', ok: 'tile-ok', blue: 'tile-blue' };
