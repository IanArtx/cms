// ============================================================
// PHONE BOTTOM BAR (v1.71.0, redesigned v1.96.0)
// Shown only below 768 px. Five thumb-sized places, the approved
// redesign of 22 Dec 2026:
//   Home · To do · ( + ) Quick add · Alerts · Menu
// "To do" counts everything waiting for this person (hooks/useTodo),
// "Alerts" the unread notifications; "+" opens the Quick add sheet.
// ============================================================

import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useLayout } from './LayoutContext';
import { HomeIcon, PlusIcon, BellIcon, Bars3Icon, CheckCircleIcon } from '@heroicons/react/24/outline';
import { notificationsAPI } from '../../api/endpoints';
import useTodo from '../../hooks/useTodo';
import QuickAddSheet from './QuickAddSheet';

export const ALERTS_CHANGED = 'cms:alerts-changed';

const Tab = ({ to, end, icon: Icon, label, badge, tour }) => (
    <NavLink to={to} end={end} data-tour={tour} className={({ isActive }) => (isActive ? 'on' : '')}>
        <span className="nav-ic"><Icon className="w-[22px] h-[22px]" /></span>
        {label}
        {badge > 0 && <span className="nav-badge">{badge > 99 ? '99+' : badge}</span>}
    </NavLink>
);

const MobileNav = () => {
    const { isAuditor } = useLayout();
    const location = useLocation();
    const [quick, setQuick] = useState(false);
    const [unread, setUnread] = useState(0);
    const { count } = useTodo({ enabled: !isAuditor });

    useEffect(() => { setQuick(false); }, [location.pathname]);
    useEffect(() => {
        if (isAuditor) return undefined;
        const load = () => notificationsAPI.getUnreadCount().then((r) => setUnread(r.data.data.count || 0)).catch(() => {});
        load();
        const t = setInterval(load, 60000);
        window.addEventListener(ALERTS_CHANGED, load);
        return () => { clearInterval(t); window.removeEventListener(ALERTS_CHANGED, load); };
    }, [isAuditor, location.pathname]);

    if (isAuditor) return null;

    return (
        <>
            <nav data-tour="bottom-bar" aria-label="Main" className="bottom-nav md:hidden">
                <Tab to="/" end icon={HomeIcon} label="Home" tour="m-home" />
                <Tab to="/todo" icon={CheckCircleIcon} label="To do" badge={count} tour="m-todo" />
                <button type="button" data-tour="m-new" onClick={() => setQuick(true)} aria-label="Quick add">
                    <span className="fab"><PlusIcon className="w-7 h-7" strokeWidth={2.4} /></span>
                </button>
                <Tab to="/alerts" icon={BellIcon} label="Alerts" badge={unread} tour="m-alerts" />
                <Tab to="/menu" icon={Bars3Icon} label="Menu" tour="m-menu" />
            </nav>
            <QuickAddSheet open={quick} onClose={() => setQuick(false)} />
        </>
    );
};

export default MobileNav;
