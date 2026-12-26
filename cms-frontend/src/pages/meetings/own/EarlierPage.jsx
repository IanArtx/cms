// ============================================================
// EARLIER DOCUMENTS (v1.101.0) — /meetings/earlier
// Agendas and minutes made before meetings had documents. Matched by day
// and title; nothing is tied until somebody says yes.
// ============================================================

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { meetingsAPI } from '../../../api/endpoints';
import PageHeader from '../../../components/common/PageHeader';
import ErrorMessage from '../../../components/common/ErrorMessage';
import { getErrorMessage } from '../../../utils/helpers';
import { Card, Done, Note, plainDay, shortDay, soft } from './kit';

const EarlierPage = () => {
    const navigate = useNavigate();
    const [d, setD] = useState(null);
    const [error, setError] = useState(null);
    const [done, setDone] = useState(null);
    const [picking, setPicking] = useState(null);
    const [busy, setBusy] = useState(false);
    const load = () => meetingsAPI.getEarlier().then((r) => setD(r.data.data)).catch((e) => setError(getErrorMessage(e)));
    useEffect(() => { load(); }, []);
    const decide = async (doc, body) => {
        setBusy(true); setError(null);
        try { const r = await meetingsAPI.decideEarlier(doc.id, body); setDone(r.data.message); setPicking(null); await load(); } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
    };
    const n = d?.documents.length;
    return (
        <div>
            <PageHeader title="Earlier documents" subtitle={d ? n ? `${n} agenda${n === 1 ? '' : 's'} or minutes made before meetings had documents` : 'Everything is in its place' : null} showBack backTo="/meetings" />
            {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            <Done text={done} onClose={() => setDone(null)} />
            {d && !n && <Card><p className="m-0 text-sm" style={soft}>No earlier agenda or minutes are waiting. New ones are made on the meeting itself.</p></Card>}
            {n > 0 && <Note className="mb-4">Matched by day and title. Nothing is tied until you say yes.</Note>}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {(d?.documents || []).map((x) => (
                    <Card key={x.id}>
                        <p className="m-0 text-sm font-bold break-words" style={{ color: 'var(--cms-text-primary)' }}>{x.title}</p>
                        <p className="m-0 mt-0.5 text-[12.5px]" style={soft}>{x.document_type === 'MEETING_AGENDA' ? 'Agenda' : 'Minutes'}, {x.reference_code}. {x.meeting_date ? `For ${plainDay(x.meeting_date)}` : `Made on ${plainDay(x.created_at)}, no meeting day in it`}.</p>
                        {x.suggestion ? <p className="m-0 mt-3 rounded-xl px-3 py-2.5 text-[13px]" style={{ background: 'var(--cms-surface-2)' }}><span style={soft}>Seems to belong to </span><b>{x.suggestion.title}, {shortDay(x.suggestion.meeting_date)}</b></p> : <p className="m-0 mt-3 text-[13px]" style={soft}>No meeting on that day.</p>}
                        {picking === x.id ? (
                            <div className="mt-3"><label className="label" htmlFor={`pick${x.id}`}>Which meeting?</label><select id={`pick${x.id}`} className="input" defaultValue="" onChange={(e) => e.target.value && decide(x, { meeting_id: Number(e.target.value) })} disabled={busy}><option value="">Choose…</option>{d.meetings.map((m) => <option key={m.id} value={m.id}>{shortDay(m.meeting_date)}, {m.title}</option>)}</select></div>
                        ) : (
                            <div className="flex gap-2 flex-wrap mt-3">
                                {x.suggestion && <button type="button" className="btn-primary" disabled={busy} onClick={() => decide(x, { meeting_id: x.suggestion.id })}>Yes, it belongs</button>}
                                {!x.suggestion && <button type="button" className="btn-primary" onClick={() => navigate(`/meetings/new?document=${x.id}${x.meeting_date ? `&date=${x.meeting_date}` : ''}`)}>Record the meeting</button>}
                                <button type="button" className="btn-secondary" onClick={() => setPicking(x.id)}>Choose another</button>
                                <button type="button" className="btn-secondary" disabled={busy} onClick={() => decide(x, { leave: true })}>Leave as it is</button>
                            </div>
                        )}
                    </Card>
                ))}
            </div>
        </div>
    );
};

export default EarlierPage;
