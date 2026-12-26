// ============================================================
// QUICK ADD (v1.96.0) — the big + on the phone bar, "+ Quick add" on
// the desktop home. What a member does most, first; then the role's
// own quick actions (the same list as the top bar's "New" menu, so
// every permission check stays as it was).
// ============================================================

import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { XMarkIcon, BanknotesIcon, CheckIcon, ArrowUpTrayIcon, CameraIcon, ChevronRightIcon, PlusIcon } from '@heroicons/react/24/outline';
import { useLayout } from './LayoutContext';

const Mine = [
    { id: 'pledge', label: 'Pledge', to: '/capital-goals/pledge', tile: 'tile-blue', chip: 'ichip-blue', icon: BanknotesIcon },
    { id: 'paid', label: 'I have paid', to: '/capital-goals?tab=mine', tile: 'tile-teal', chip: 'ichip-ok', icon: CheckIcon },
    { id: 'ask', label: 'Ask for money', to: '/requisitions?new=1', tile: 'tile-warn', chip: 'ichip-warn', icon: BanknotesIcon },
    { id: 'withdraw', label: 'My savings', to: '/savings', tile: '', chip: 'ichip-violet', icon: ArrowUpTrayIcon },
];

const QuickAddSheet = ({ open, onClose }) => {
    const navigate = useNavigate();
    const { quickActions = [] } = useLayout();
    useEffect(() => {
        if (!open) return undefined;
        const k = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', k);
        return () => window.removeEventListener('keydown', k);
    }, [open, onClose]);
    if (!open) return null;
    const go = (to) => { onClose(); navigate(to); };
    const expense = quickActions.find((a) => a.id === 'expense');
    const roleActions = quickActions.filter((a) => a.id !== 'expense' && a.id !== 'requisition');

    return (
        <>
            <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
            <div className="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="quick-add-title">
                <div className="w-11 h-[5px] rounded-full mx-auto mb-3 md:hidden" style={{ background: 'var(--cms-border-strong)' }} />
                <div className="flex items-center justify-between">
                    <h2 id="quick-add-title" className="text-xl font-extrabold m-0">What would you like to do?</h2>
                    <button type="button" onClick={onClose} aria-label="Close" className="btn-secondary !w-11 !min-h-[44px] !p-0"><XMarkIcon className="w-5 h-5" /></button>
                </div>
                <p className="cap mt-4 mb-2">For me</p>
                <div className="grid grid-cols-2 gap-2.5">
                    {Mine.map((m) => (
                        <button key={m.id} type="button" onClick={() => go(m.to)} className={`tile ${m.tile} press text-left min-h-[92px] justify-between`}>
                            <span className={`ichip ${m.chip}`}><m.icon className="w-[18px] h-[18px]" /></span>
                            <span className="font-extrabold text-[15px]">{m.label}</span>
                        </button>
                    ))}
                </div>
                {expense && (
                    <>
                        <p className="cap mt-5 mb-2">As Treasury</p>
                        <button type="button" onClick={() => go(expense.href)} className="hero press w-full flex items-center gap-3 !p-4 text-left">
                            <span className="ichip" style={{ background: 'rgba(45,212,191,.16)', color: '#5eead4', width: 42, height: 42 }}><CameraIcon className="w-[22px] h-[22px]" /></span>
                            <span className="flex-1"><span className="block font-extrabold text-[15px]">Record a payment with its receipt</span><span className="hero-soft text-xs">Expense with a photo of the receipt</span></span>
                            <ChevronRightIcon className="w-5 h-5" />
                        </button>
                    </>
                )}
                {roleActions.length > 0 && (
                    <>
                        <p className="cap mt-5 mb-2">Create</p>
                        <div className="list-card">
                            {roleActions.map((a) => (
                                <button key={a.id} type="button" onClick={() => go(a.href)} className="list-row w-full text-left !min-h-[52px]">
                                    <span className="ichip ichip-blue !w-8 !h-8"><PlusIcon className="w-4 h-4" /></span>
                                    <span className="flex-1 text-[15px] font-semibold">{a.label}</span>
                                    <ChevronRightIcon className="w-4 h-4" style={{ color: 'var(--cms-text-muted)' }} />
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </div>
        </>
    );
};

export default QuickAddSheet;
