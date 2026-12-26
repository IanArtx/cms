// ============================================================
// MENU (v1.96.0) — /menu (the phone's "Menu" tab; it works on any
// screen). Everything else in the system as tiles: my shortcuts, then
// the five workspaces, each opening in place. Only what this person's
// roles and access limits allow is listed — the same list the sidebar
// shows (LayoutContext.visibleItems). Appearance: Same as my phone
// (the default), Light or Dark.
// ============================================================

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MagnifyingGlassIcon, ArrowRightOnRectangleIcon, BookOpenIcon } from '@heroicons/react/24/outline';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useLayout } from '../../components/layout/LayoutContext';
import PageHeader from '../../components/common/PageHeader'; // v1.100.1
import { NAV_GROUPS } from '../../components/layout/navConfig';

const TILE_COLORS = [['#3b82f6', '#1d4ed8'], ['#14b8a6', '#0f766e'], ['#8b5cf6', '#6d28d9'], ['#f59e0b', '#c2410c'], ['#ec4899', '#be185d'], ['#64748b', '#334155']];

const MenuPage = () => {
    const { user, logout } = useAuth();
    const { mode, setMode } = useTheme();
    const { visibleItems = [], shortcuts = [] } = useLayout();
    const navigate = useNavigate();
    const [open, setOpen] = useState('members');
    const [q, setQ] = useState('');

    const roles = (user && user.roles ? user.roles.map((r) => (typeof r === 'object' ? r.name : r)) : []).join(' · ');
    const initials = `${(user && user.first_name || '?')[0]}${(user && user.last_name || '')[0] || ''}`;
    const pins = (shortcuts.length ? shortcuts : visibleItems.filter((i) => ['capital-goals', 'meetings', 'documents', 'transactions'].includes(i.id))).slice(0, 4);
    const found = q.trim().length > 1
        ? visibleItems.filter((i) => `${i.label} ${i.keywords || ''}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];

    return (
        <div>
            <div className="hidden md:block"><PageHeader title="Menu" subtitle="Everything your roles allow, and how the system looks" actions={<Link to="/profile" className="btn-secondary">My profile</Link>} /></div>
            <div className="hero md:!hidden flex items-center gap-3 !p-4">
                <span className="ava w-[52px] h-[52px] text-[17px]">{initials}</span>
                <span className="flex-1 min-w-0"><span className="block text-[17px] font-extrabold truncate">{user && `${user.first_name} ${user.last_name}`}</span><span className="hero-soft text-xs">{roles}</span></span>
                <Link to="/profile" className="inline-flex items-center min-h-[40px] px-3.5 rounded-full text-[13px] font-bold" style={{ color: '#fff', background: 'rgba(255,255,255,.12)', border: '1px solid rgba(255,255,255,.18)' }}>My profile</Link>
            </div>

            <div className="relative my-3.5 md:mt-0 md:max-w-xl">
                <label htmlFor="menu-search" className="sr-only">Search pages</label>
                <MagnifyingGlassIcon className="w-5 h-5 absolute left-3.5 top-3.5" style={{ color: 'var(--cms-text-muted)' }} />
                <input id="menu-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages…" className="input !pl-11 !min-h-[48px] !rounded-2xl" />
            </div>
            {found.length > 0 && (
                <div className="list-card mb-3">
                    {found.map((i) => (
                        <Link key={i.id} to={i.href} className="list-row"><span className="ichip ichip-blue"><i.icon className="w-[18px] h-[18px]" /></span><span className="flex-1 font-bold text-sm">{i.label}</span></Link>
                    ))}
                </div>
            )}

            <p className="cap mb-2.5">My shortcuts</p>
            <div className="grid grid-cols-4 gap-2.5 mb-5 md:flex md:gap-8">
                {pins.map((p, i) => {
                    const [a, b] = TILE_COLORS[i % TILE_COLORS.length];
                    return (
                        <Link key={p.id} to={p.href} className="press flex flex-col items-center gap-1.5 text-xs font-bold text-center" style={{ color: 'var(--cms-text-primary)' }}>
                            <span className="w-[58px] h-[58px] rounded-[20px] flex items-center justify-center text-white"
                                style={{ background: `linear-gradient(145deg, ${a}, ${b})`, boxShadow: `0 10px 20px -8px ${b}, inset 0 1px 0 rgba(255,255,255,.3)` }}>
                                <p.icon className="w-6 h-6" />
                            </span>
                            {p.label}
                        </Link>
                    );
                })}
            </div>

            {NAV_GROUPS.map((g) => {
                const items = visibleItems.filter((i) => i.group === g.id);
                if (!items.length) return null;
                const isOpen = open === g.id;
                return (
                    <div key={g.id} className="list-card mb-2.5">
                        <button type="button" onClick={() => setOpen(isOpen ? '' : g.id)} className="list-row w-full text-left" aria-expanded={isOpen}>
                            <span className="w-10 h-10 rounded-[14px] flex items-center justify-center text-white flex-shrink-0" style={{ background: g.color, boxShadow: `0 8px 16px -8px ${g.color}` }}><g.icon className="w-5 h-5" /></span>
                            <span className="flex-1 min-w-0"><span className="block text-[15px] font-extrabold">{g.label}</span><span className="block text-xs truncate" style={{ color: 'var(--cms-text-secondary)' }}>{items.map((i) => i.label).join(', ')}</span></span>
                            <span className="w-[30px] h-[30px] rounded-full flex items-center justify-center text-lg font-bold" style={{ background: 'var(--cms-surface-2)', color: 'var(--cms-text-secondary)' }}>{isOpen ? '−' : '+'}</span>
                        </button>
                        {isOpen && (
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 px-3 pb-3 enter">
                                {items.map((i) => (
                                    <Link key={i.id} to={i.href} className="btn-secondary !justify-start !rounded-[14px] text-[13px]"><i.icon className="w-4 h-4 flex-shrink-0" /><span className="truncate">{i.label}</span></Link>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })}

            <div className="card !p-4 mt-3.5">
                <div className="text-sm font-extrabold mb-2.5" style={{ color: 'var(--cms-text-primary)' }}>Appearance</div>
                <div className="seg md:max-w-md" role="radiogroup" aria-label="Appearance">
                    {[['system', 'Same as my phone'], ['light', 'Light'], ['dark', 'Dark']].map(([m, l]) => (
                        <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{l}</button>
                    ))}
                </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 mt-3.5 md:flex">
                <Link to="/about" className="btn-secondary"><BookOpenIcon className="w-4 h-4" />Manual &amp; about</Link>
                <button type="button" onClick={async () => { await logout({ clearDrafts: true }); navigate('/login'); }} className="btn-secondary"><ArrowRightOnRectangleIcon className="w-4 h-4" />Log out</button>
            </div>
            <p className="text-xs text-center mt-3" style={{ color: 'var(--cms-text-muted)' }}>Only what your roles allow is shown. Desk pages work here too — easiest on a computer.</p>
        </div>
    );
};

export default MenuPage;
