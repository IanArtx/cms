// ============================================================
// THE AGENDA OR THE MINUTES OF ONE MEETING (v1.101.0)
// /meetings/:id/agenda and /meetings/:id/minutes
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { meetingsAPI } from '../../../api/endpoints';
import PageHeader from '../../../components/common/PageHeader';
import ErrorMessage from '../../../components/common/ErrorMessage';
import { getErrorMessage } from '../../../utils/helpers';
import { AgendaEditor, MinutesEditor } from './editors';
import { longDay } from './kit';

const MeetingPaperPage = ({ kind }) => {
    const { id } = useParams();
    const navigate = useNavigate();
    const [v, setV] = useState(null);
    const [error, setError] = useState(null);
    const load = useCallback(() => meetingsAPI.getById(id).then((r) => setV(r.data.data)).catch((e) => setError(getErrorMessage(e))), [id]);
    useEffect(() => { load(); }, [load]);
    if (v && v.kind !== 'INTERNAL') return <Navigate to={`/meetings/${id}${kind === 'minutes' ? '?tab=minutes' : ''}`} replace />;
    const back = (message) => navigate(`/meetings/${id}`, { state: { done: message } });
    const Editor = kind === 'minutes' ? MinutesEditor : AgendaEditor;
    return (
        <div>
            <PageHeader title={kind === 'minutes' ? 'Minutes' : 'Agenda'} subtitle={v ? `${v.meeting.title}, ${longDay(v.meeting.meeting_date)}${v.meeting.belongs_name ? `. ${v.meeting.belongs_name}` : ''}` : null} showBack backTo={`/meetings/${id}`} />
            {error && <ErrorMessage message={error} />}
            {v && <Editor view={v} reload={load} onSaved={(_, message) => back(message)} onCancel={() => navigate(`/meetings/${id}`)} />}
        </div>
    );
};

export default MeetingPaperPage;
