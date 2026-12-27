// THE NIGHTLY CHECKS, ONE BY ONE (v1.102.1): agrees, rounding or differs;
// for a real difference the officers can ask where it comes from.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { statisticsAPI } from '../../api/endpoints';
import { useAuth } from '../../contexts/AuthContext';
import { getErrorMessage } from '../../utils/helpers';
import { StatCard } from './kit';

const num = (v) => Number(v).toLocaleString('en-GB', { maximumFractionDigits: 2 });
const STATE = { AGREES: ['agrees', 'delta-up'], ROUNDING: ['rounding', 'delta-blue'], DIFFERS: ['differs', 'delta-down'] };
const soft = { color: 'var(--cms-text-muted)' };

const Cause = ({ c }) => {
    const [d, setD] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const open = async () => { setBusy(true); setError(null); try { setD((await statisticsAPI.checkCause(c.check_key)).data.data); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); } };
    if (!d) return <div className="mt-2"><button type="button" className="btn-secondary !py-1.5 text-xs" disabled={busy} onClick={open}>{busy ? 'Looking…' : 'Find the cause'}</button>{error && <p className="m-0 mt-1 text-xs" style={{ color: 'var(--c-bad)' }}>{error}</p>}</div>;
    return (
        <div className="mt-2 rounded-2xl p-3" style={{ background: 'var(--cms-surface-2)' }} role="status">
            <p className="m-0 text-sm" style={{ color: 'var(--cms-text-primary)' }}>{d.words}</p>
            {d.lines.length > 0 && <ul className="m-0 mt-2 p-0 list-none">{d.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-3 py-2 text-sm" style={{ borderTop: '1px solid var(--cms-border)' }}>
                    <span className="min-w-0">{l.to ? <Link to={l.to} className="font-semibold text-primary-700 underline">{l.text}</Link> : <b>{l.text}</b>}{l.sub && <span className="block text-xs break-words" style={soft}>{l.sub}</span>}</span>
                    {l.amount !== undefined && <span className="tabular-nums whitespace-nowrap font-semibold">{l.currency} {num(l.amount)}</span>}
                </li>))}</ul>}
            {d.next && <p className="m-0 mt-2 text-sm"><b>What to do: </b>{d.next}</p>}
        </div>
    );
};

const Checks = ({ rows, title, unit, figure, onRan }) => {
    const { hasRole } = useAuth();
    const officer = ['Treasurer', 'Assistant Treasurer', 'Director', 'Admin'].some((r) => hasRole(r));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const again = async () => { setBusy(true); setError(null); try { await statisticsAPI.run(); onRan(); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); } };
    // what differs comes first
    const order = { DIFFERS: 0, ROUNDING: 1, AGREES: 2 };
    const list = [...rows].sort((a, b) => order[a.state] - order[b.state]);
    return (
        <StatCard title={title} unit={unit} figure={figure}>
            {list.map((c) => (
                <div key={c.check_key} className="stat-row !block">
                  <div className="flex items-start gap-3">
                    <span className="flex-1 min-w-0">{c.label}
                        {c.state === 'DIFFERS' && <span className="block text-xs" style={{ color: 'var(--c-bad)' }}>{c.detail || (c.check_key === 'SAVINGS_LEDGER' ? `${num(c.kept)} to settle` : `${num(c.kept)} and ${num(c.worked_out)}, ${num(Math.abs(c.kept - c.worked_out))} apart`)}</span>}
                        {c.state === 'ROUNDING' && <span className="block text-xs" style={soft}>{num(Math.abs(c.kept - c.worked_out))} apart, only from rounding. Nothing to do.</span>}
                    </span>
                    <span className={`delta ${STATE[c.state][1]}`}>{STATE[c.state][0]}</span>
                  </div>
                  {c.state === 'DIFFERS' && officer && <Cause key={c.kept} c={c} />}
                </div>
            ))}
            {!rows.length && <p className="m-0 text-sm" style={soft}>They run tonight for the first time.</p>}
            {officer && <button type="button" className="btn-secondary mt-3" disabled={busy} onClick={again}>{busy ? 'Checking…' : 'Check again now'}</button>}
            {error && <p className="m-0 mt-1 text-xs" style={{ color: 'var(--c-bad)' }}>{error}</p>}
        </StatCard>
    );
};
export default Checks;
