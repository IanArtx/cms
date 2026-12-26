// ============================================================
// TO DO (v1.96.0) — /todo
// One list of everything waiting for this person (hooks/useTodo):
// what only they can do first, then what their role must approve.
// Each item opens the page that does it, so every rule there (second
// approver, closed months, e-signature consent …) still applies.
// ============================================================

import { Link } from 'react-router-dom';
import { CheckIcon } from '@heroicons/react/24/outline';
import PageHeader from '../../components/common/PageHeader'; // v1.100.1
import useTodo from '../../hooks/useTodo';
import { TINT_CHIP, TINT_TILE } from '../../components/home/homeKit';

const GROUPS = [['today', 'Today'], ['week', 'This week'], ['role', 'For your role']];
const BTN = { red: 'btn-danger', violet: 'btn-primary !bg-violet-700', teal: 'btn-primary !bg-teal-700', warn: 'btn-primary !bg-orange-700', ok: 'btn-primary !bg-green-700', blue: 'btn-primary' };

const TodoPage = () => {
    const { items, loading, count } = useTodo();
    return (
        <div>
            <div className="hidden md:block">
                <PageHeader title={count ? `To do (${count})` : 'To do'} subtitle={loading ? 'Looking…' : count ? 'Waiting for you, the most urgent first' : 'Nothing is waiting for you'} />
            </div>
            <div className="flex items-end justify-between mb-2 md:hidden">
                <div>
                    <h1 className="m-0 text-[26px] font-extrabold" style={{ color: 'var(--cms-text-primary)' }}>To do</h1>
                    <div className="text-[13px]" style={{ color: 'var(--cms-text-secondary)' }}>{loading ? 'Looking…' : count ? 'Waiting for you — the most urgent first' : 'Nothing waiting'}</div>
                </div>
                <span className="num w-12 h-12 rounded-2xl text-white font-extrabold text-xl flex items-center justify-center" style={{ background: 'linear-gradient(180deg,#3b82f6,#2563eb)', boxShadow: 'var(--cms-glow)' }}>{count}</span>
            </div>

            {!loading && count === 0 && (
                <div className="card enter text-center !py-10 mt-6">
                    <span className="ichip ichip-ok !w-[72px] !h-[72px] !rounded-full mx-auto"><CheckIcon className="w-9 h-9" /></span>
                    <div className="text-lg font-extrabold mt-3.5">All done</div>
                    <div className="text-sm" style={{ color: 'var(--cms-text-secondary)' }}>Nothing is waiting for you.</div>
                </div>
            )}

            {GROUPS.map(([g, label]) => {
                const list = items.filter((i) => i.group === g);
                if (!list.length) return null;
                return (
                    <section key={g}>
                        <p className="cap mt-5 mb-2 md:mt-0 md:mb-3">{label}</p>
                        <div className="flex flex-col gap-3 md:mb-6">
                            {list.map((t, i) => (
                                <div key={t.key} className={`tile ${TINT_TILE[t.tint] || ''} enter md:!flex-row md:items-center md:gap-4`} style={{ animationDelay: `${Math.min(i, 6) * 0.04}s` }}>
                                    <div className="flex gap-3 items-start md:flex-1 md:min-w-0">
                                        <span className={`ichip ${TINT_CHIP[t.tint] || 'ichip-blue'}`}>•</span>
                                        <span className="flex-1 min-w-0">
                                            <span className="block text-[15px] font-extrabold">{t.title}</span>
                                            <span className="block text-[13px] mt-0.5" style={{ color: 'var(--cms-text-secondary)' }}>{t.sub}</span>
                                        </span>
                                    </div>
                                    <div className="flex gap-2 mt-3 md:mt-0">
                                        <Link to={t.to} className={`${BTN[t.tint] || 'btn-primary'} flex-1 !min-h-[46px] md:!min-h-[40px] md:min-w-[130px]`}>{t.action}</Link>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                );
            })}
        </div>
    );
};

export default TodoPage;
