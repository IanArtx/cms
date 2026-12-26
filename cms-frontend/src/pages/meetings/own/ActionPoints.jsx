// ============================================================
// ACTION POINTS of every meeting this person may read (v1.101.0)
// ============================================================

import { useState } from 'react';
import { meetingsAPI } from '../../../api/endpoints';
import ErrorMessage from '../../../components/common/ErrorMessage';
import { useStat } from '../../../components/statistics/kit';
import { useConfirm } from '../../../contexts/ConfirmContext';
import { TODO_CHANGED } from '../../../hooks/useTodo';
import { getErrorMessage } from '../../../utils/helpers';
import { ActionRow } from './OwnMeetingPage';
import { Card, Done, Rows, Seg, soft } from './kit';

const ActionPoints = ({ onChanged = () => {} }) => {
    const [view, setView] = useState('open');
    const s = useStat(() => meetingsAPI.getActions({}), []);
    const confirm = useConfirm();
    const [done, setDone] = useState(null);
    const [error, setError] = useState(null);
    const all = s.data || [];
    const list = all.filter((a) => (view === 'open' ? a.status === 'OPEN' : a.status !== 'OPEN'));
    const change = async (a, status) => {
        let note;
        if (status === 'DONE') { const ok = await confirm({ title: 'Mark as done', message: a.action, confirmLabel: 'Done' }); if (!ok) return; }
        setError(null);
        try { const r = await meetingsAPI.setAction(a.id, { status, note }); setDone(r.data.message); s.reload(); onChanged(); window.dispatchEvent(new Event(TODO_CHANGED)); } catch (e) { setError(getErrorMessage(e)); }
    };
    return (
        <div className="space-y-4 max-w-4xl">
            {(s.error || error) && <ErrorMessage message={s.error || error} />}
            <Done text={done} onClose={() => setDone(null)} />
            <div className="max-w-sm"><Seg label="Which" value={view} options={[['open', `Open (${all.filter((a) => a.status === 'OPEN').length})`], ['closed', 'Done or dropped']]} onChange={setView} /></div>
            <Card>{list.length ? <Rows>{list.map((a) => <ActionRow key={a.id} a={a} showMeeting canChange={a.can_change} onChange={change} />)}</Rows> : <p className="m-0 text-sm" style={soft}>{s.loading ? 'Loading…' : view === 'open' ? 'Nothing is open.' : 'Nothing yet.'}</p>}</Card>
        </div>
    );
};

export default ActionPoints;
