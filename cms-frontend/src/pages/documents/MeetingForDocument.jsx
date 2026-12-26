// ============================================================
// "FOR WHICH MEETING?" in the document generator (v1.101.0)
// The agenda and the minutes belong to a meeting: choosing one fills in
// the title, day, place, people and agenda, and saving here saves on the
// meeting. An AGM, EGM or board meeting uses its form for URSB. "No
// meeting" keeps the free form.
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { meetingsAPI } from '../../api/endpoints';
import ErrorMessage from '../../components/common/ErrorMessage';
import { getErrorMessage } from '../../utils/helpers';
import { StatutoryDocButtons } from '../meetings/meetingUi';
import { AgendaEditor, MinutesEditor } from '../meetings/own/editors';
import { longDay, shortDay, soft, today } from '../meetings/own/kit';

const MeetingForDocument = ({ kind, value, onChange }) => {
    const navigate = useNavigate();
    const [list, setList] = useState(null);
    const [v, setV] = useState(null);
    const [error, setError] = useState(null);
    const minutes = kind === 'MEETING_MINUTES';
    useEffect(() => { meetingsAPI.getAll({}).then((r) => setList((r.data.data.meetings || []).filter((m) => m.status !== 'CANCELLED'))).catch(() => setList([])); }, []);
    const load = useCallback(() => (value ? meetingsAPI.getById(value).then((r) => setV(r.data.data)).catch((e) => setError(getErrorMessage(e))) : Promise.resolve()), [value]);
    useEffect(() => { setV(null); setError(null); load(); }, [load]);
    const now = today();
    // minutes: held ones, newest first; agenda: the next ones first
    const next = (list || []).filter((m) => m.meeting_date >= now && m.status !== 'CLOSED').reverse();
    const held = (list || []).filter((m) => !next.includes(m));
    const option = (m) => <option key={m.id} value={m.id}>{m.title}{m.belongs_name ? ` (${m.belongs_name})` : ''}, {shortDay(m.meeting_date)}</option>;
    const m = v?.meeting;
    const done = (_, message) => navigate(`/meetings/${m.id}`, { state: { done: message } });
    const held_ = m && ['IN_PROGRESS', 'CLOSED'].includes(m.status);
    return (
        <>
            <div className="card mb-6">
                <label className="label" htmlFor="for-meeting">For which meeting?</label>
                <select id="for-meeting" className="input max-w-xl" value={value} onChange={(e) => onChange(e.target.value)}>
                    <option value="">No meeting in the system</option>
                    {!minutes && next.length > 0 && <optgroup label="Coming up">{next.map(option)}</optgroup>}
                    {held.length > 0 && <optgroup label="Held">{held.map(option)}</optgroup>}
                    {minutes && next.filter((x) => x.meeting_date === now).length > 0 && <optgroup label="Today">{next.filter((x) => x.meeting_date === now).map(option)}</optgroup>}
                </select>
                <p className="m-0 mt-2 text-[13px] leading-relaxed" style={soft}>{value ? 'Title, day, place, people and agenda are filled in from the meeting. It works before the meeting and long after it.' : <>Without a meeting the paper stands alone in Documents. <Link to="/meetings/new" className="underline font-semibold">Record the meeting</Link> first and it is kept with it.</>}</p>
            </div>
            {error && <div className="mb-4"><ErrorMessage message={error} /></div>}
            {v && v.kind === 'INTERNAL' && (minutes ? <MinutesEditor key={m.id} view={v} reload={load} onSaved={done} /> : <AgendaEditor key={m.id} view={v} onSaved={done} />)}
            {v && v.kind !== 'INTERNAL' && (
                <div className="card space-y-3">
                    <p className="m-0 text-sm font-semibold">{m.title}, {longDay(m.meeting_date)}</p>
                    <p className="m-0 text-[13px]" style={soft}>This meeting uses the form for URSB. {minutes ? 'What was discussed is written on the meeting\'s page; the paper is made from it.' : 'Its agenda is part of the notice, and is changed on the meeting\'s page.'}</p>
                    {minutes ? <StatutoryDocButtons docKind="MINUTES" label="Minutes" params={{ meeting_id: m.id }} canSave={v.can_manage} signers={[{ key: 'chairperson', label: 'Chairperson', defaultId: m.chairperson_user_id }, { key: 'secretary', label: 'Secretary', defaultId: m.secretary_user_id }]} defaultDate={m.meeting_date} description="Numbered minutes with attendance, notice, quorum and every resolution." disabledReason={!held_ ? 'Available once the meeting has opened.' : null} />
                        : <StatutoryDocButtons docKind="NOTICE" label="Notice with the agenda" params={{ meeting_id: m.id }} canSave={v.can_manage} signers={[{ key: 'secretary', label: 'Secretary', defaultId: m.secretary_user_id }]} defaultDate={m.notice_issued_at ? String(m.notice_issued_at).slice(0, 10) : now} description="The agenda and the full text of every resolution to be proposed." disabledReason={m.status === 'DRAFT' ? 'Available once the notice has been issued.' : null} />}
                    <Link to={`/meetings/${m.id}${minutes ? '?tab=minutes' : ''}`} className="btn-secondary">Open the meeting</Link>
                </div>
            )}
        </>
    );
};

export default MeetingForDocument;
