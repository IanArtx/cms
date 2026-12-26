// ============================================================
// MEETINGS PAGE (v1.79.0) — /meetings
// The company's statutory meetings and resolutions in one place.
//   Meetings     — every meeting: coming up and held (v1.101.0)
//   Action points, Types of meeting (v1.101.0)
//   Resolutions  — the register of resolutions (all kinds), with the
//                  URSB filing position of each special resolution
//   Rules        — notice periods, quorum, majorities, legal
//                  references and the company details printed on the
//                  documents (Settings › Governance shows the same)
// ============================================================

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { meetingsAPI } from '../../api/endpoints';
import { useAuth } from '../../contexts/AuthContext';
import { formatDate, getErrorMessage } from '../../utils/helpers';
import { useTabParam } from '../../hooks/useTabParam';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import ErrorMessage from '../../components/common/ErrorMessage';
import {
    ResultBadge, FilingBadge, ResolutionFormModal, GovernanceSettingsPanel,
    MEETING_TYPE_SHORT, KIND_LABEL,
} from './meetingUi';
import { MeetingActionsCard } from './MeetingActionsCard';
import { useStat } from '../../components/statistics/kit';
import { TypesList } from './own/Types'; // v1.101.0
import ActionPoints from './own/ActionPoints';
import { Chevron, DayTile, Done, MINUTES, Note, hm, ink, longDay, placeOf, shortDay, soft, today, whenWord } from './own/kit';

// v1.101.0 — "Coming up" and "Held", every type together; on a phone as
// cards, on the computer as a table (screens 1 and 11)
const PILL_ORDER = ['AGM', 'EGM', 'BOARD'];
const MeetingsList = ({ types, onNew, canCall, canManage }) => {
    const { user } = useAuth();
    const s = useStat(() => meetingsAPI.getAll({}), []);
    const [type, setType] = useState('');
    const [find, setFind] = useState('');
    const [more, setMore] = useState(false);
    const [early, setEarly] = useState(0);
    useEffect(() => { if (canManage) meetingsAPI.getEarlier().then(r => setEarly(r.data.data.documents.length)).catch(() => {}); }, [canManage]);
    const rows = useMemo(() => (s.data?.meetings || []).map(m => ({ ...m, k: m.meeting_type === 'INTERNAL' ? String(m.meeting_type_id) : m.meeting_type })), [s.data]);
    const used = new Set(rows.map(m => m.k));
    const pills = [['', 'All'], ...(types?.types || []).filter(t => t.is_active || used.has(String(t.id))).map(t => [String(t.id), t.name]), ...PILL_ORDER.map(k => [k, MEETING_TYPE_SHORT[k]])];
    const q = find.trim().toLowerCase();
    const list = rows.filter(m => (!type || m.k === type) && (!q || `${m.title} ${m.reference_code} ${m.belongs_name || ''} ${longDay(m.meeting_date)}`.toLowerCase().includes(q)));
    const isNext = (m) => m.status !== 'CLOSED' && m.status !== 'CANCELLED' && m.meeting_date >= today();
    const next = list.filter(isNext).sort((a, b) => `${a.meeting_date}${a.start_time}`.localeCompare(`${b.meeting_date}${b.start_time}`));
    const held = list.filter(m => !isNext(m));
    const first = !type && !q ? next[0] : null;
    const kind = (m) => (m.meeting_type === 'INTERNAL' ? m.type_name : MEETING_TYPE_SHORT[m.meeting_type]);
    const state = (m) => (m.status === 'CANCELLED' ? ['Cancelled', 'badge-gray']
        : isNext(m) ? (m.my_answer === 'COMING' ? ['You are coming', 'badge-teal'] : m.my_answer === 'NOT_COMING' ? ['You are not coming', 'badge-gray'] : m.meeting_type !== 'INTERNAL' && m.status === 'DRAFT' ? ['Notice not issued', 'badge-yellow'] : m.status === 'IN_PROGRESS' ? ['Open now', 'badge-yellow'] : [m.meeting_type === 'INTERNAL' ? (m.invited_at ? 'Invited' : 'Planned') : 'Notice issued', 'badge-blue'])
            : m.status === 'NOTICE_ISSUED' || (m.status === 'DRAFT' && m.meeting_type !== 'INTERNAL') ? ['Not opened', 'badge-yellow'] : m.status === 'IN_PROGRESS' ? ['Not closed yet', 'badge-yellow'] : MINUTES[m.minutes_state || 'NONE']);
    const about = (m) => `${kind(m)}${m.belongs_name ? `, ${m.belongs_name}` : ''}`;
    const LIMIT = 12;

    const cards = (items) => (
        <div className="list-card md:hidden">{items.map(m => { const [l, c] = state(m); return (
            <Link key={m.id} to={`/meetings/${m.id}`} className="list-row !items-start">
                <DayTile date={m.meeting_date} />
                <span className="flex-1 min-w-0"><b className="block text-sm break-words">{m.title}</b><span className="block text-[12.5px] leading-snug" style={soft}>{m.title === kind(m) ? '' : `${about(m)}. `}{m.title === kind(m) && m.belongs_name ? `${m.belongs_name}. ` : ''}{hm(m.start_time)}, {placeOf(m)}</span><span className={`${c} mt-1.5 inline-flex`}>{l}</span></span>
                <span className="self-center"><Chevron /></span>
            </Link>); })}</div>
    );
    const table = (items, last) => (
        <div className="card !p-0 overflow-x-auto hidden md:block" tabIndex={0}><table className="stat-table w-full">
            <thead><tr><th className="text-left !pl-5" style={{ width: '14%' }}>Day</th><th className="text-left" style={{ width: '30%' }}>Meeting</th><th className="text-left" style={{ width: '24%' }}>When and where</th><th className="text-left" style={{ width: '14%' }}>Agenda</th><th className="text-left" style={{ width: '18%' }}>{last}</th></tr></thead>
            <tbody>{items.map(m => { const [l, c] = state(m); return (
                <tr key={m.id}>
                    <td className="num !pl-5 whitespace-nowrap">{shortDay(m.meeting_date)}</td>
                    <th className="text-left font-normal"><Link to={`/meetings/${m.id}`} className="font-semibold" style={{ color: 'var(--cms-primary-text)' }}>{m.title}</Link><span className="block text-xs" style={soft}>{m.title === m.type_name ? (m.belongs_name || '') : about(m)}{m.title === m.type_name && !m.belongs_name ? '' : ' · '}{m.reference_code}</span></th>
                    <td>{hm(m.start_time)}, {placeOf(m)}</td>
                    <td>{m.agenda_points} point{m.agenda_points === 1 ? '' : 's'}{m.agenda_made ? ', sent' : ''}</td>
                    <td><span className={c}>{l}</span></td>
                </tr>); })}</tbody>
        </table></div>
    );
    return (
        <div>
            {s.error && <div className="mb-4"><ErrorMessage message={s.error} /></div>}
            {first && (
                <Link to={`/meetings/${first.id}`} className="hero block mb-4 md:hidden">
                    <span className="hero-soft text-[13px]">Next meeting, {whenWord(first.meeting_date)}</span>
                    <b className="block text-[22px] leading-tight mt-1">{first.title}</b>
                    <span className="hero-soft block text-sm mt-1">{longDay(first.meeting_date)}, {hm(first.start_time)}. {placeOf(first)}</span>
                    <span className="block text-[13px] mt-3 font-bold">{first.my_answer ? state(first)[0] : first.invited_at && user ? 'Say whether you are coming' : 'Open the meeting'}</span>
                </Link>
            )}
            <div className="flex gap-2 overflow-x-auto pb-1 mb-3 -mx-4 px-4 md:mx-0 md:px-0 md:flex-wrap" role="group" aria-label="Kind of meeting">
                {pills.map(([v, l]) => <button key={v} type="button" onClick={() => { setType(v); setMore(false); }} aria-pressed={type === v} className={`pill flex-shrink-0 ${type === v ? 'pill-on' : ''}`}>{l}</button>)}
            </div>
            <input className="input max-w-md mb-4" type="search" placeholder="Search by name, number or day" aria-label="Search meetings" value={find} onChange={e => setFind(e.target.value)} />
            {early > 0 && <Note className="mb-4"><Link to="/meetings/earlier" className="font-bold underline">{early} earlier agenda{early === 1 ? '' : 's'} or minutes</Link> from the document generator {early === 1 ? 'is' : 'are'} not tied to a meeting yet.</Note>}
            {s.loading && !s.data && <p className="text-sm" style={soft}>Loading…</p>}
            {s.data && !rows.length && <div className="card text-center !py-10"><p className="m-0 font-bold">No meetings yet</p><p className="m-0 mt-1 text-sm" style={soft}>{canCall ? 'Plan the first one, or record one that was held.' : 'The ones you may see appear here.'}</p>{canCall && <button type="button" className="btn-primary mt-4" onClick={onNew}>New meeting</button>}</div>}
            {s.data && rows.length > 0 && !list.length && <p className="text-sm" style={soft}>No meeting fits.</p>}
            {next.length > 0 && <section className="mb-6"><h2 className="m-0 mb-2.5 text-base font-extrabold md:font-semibold" style={ink}>Coming up</h2>{cards(next.slice(0, 8))}{table(next.slice(0, 8), 'Your answer or state')}{next.length > 8 && <p className="text-xs mt-2 mb-0" style={soft}>And {next.length - 8} more regular meetings, up to {longDay(next[next.length - 1].meeting_date)}. All are in the calendar.</p>}</section>}
            {held.length > 0 && <section><h2 className="m-0 mb-2.5 text-base font-extrabold md:font-semibold" style={ink}>Held</h2>{cards(more ? held : held.slice(0, LIMIT))}{table(more ? held : held.slice(0, LIMIT), 'Minutes')}{held.length > LIMIT && !more && <button type="button" className="btn-secondary mt-3" onClick={() => setMore(true)}>Show all {held.length}</button>}</section>}
        </div>
    );
};

const ResolutionsRegister = ({ canManage }) => {
    const navigate = useNavigate();
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState({ kind: '', result: '', filing: '' });
    const [showWritten, setShowWritten] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const params = Object.fromEntries(Object.entries(filter).filter(([, v]) => v));
            const r = await meetingsAPI.getResolutions(params);
            setRows(r.data.data.resolutions || []);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [filter]);
    useEffect(() => { load(); }, [load]);

    const columns = [
        { header: 'No.', render: r => <span className="font-mono text-xs font-semibold text-primary-700 whitespace-nowrap">{r.resolution_number}</span> },
        {
            header: 'Resolution',
            render: r => (
                <div>
                    <Link to={`/meetings/resolutions/${r.id}`} className="text-sm font-medium text-primary-700 hover:underline">{r.title}</Link>
                    <p className="text-xs text-gray-400">
                        {KIND_LABEL[r.kind]}{r.treated_as_special ? ' (in place of special)' : ''}
                        {r.meeting_title ? ` · ${r.meeting_title}` : (r.signatories_total ? ` · ${r.signatories_signed} of ${r.signatories_total} signed` : '')}
                    </p>
                </div>
            ),
        },
        { header: 'Passed', render: r => <span className="text-sm">{r.passed_on ? formatDate(r.passed_on) : '—'}</span> },
        { header: 'Votes', render: r => <span className="text-xs text-gray-500">{r.votes_for != null ? `${r.votes_for} for · ${r.votes_against} against` : '—'}</span> },
        { header: 'Result', render: r => <ResultBadge result={r.result} /> },
        { header: 'URSB filing', render: r => (r.filing_state ? <FilingBadge state={r.filing_state} due={r.filing_due_date} /> : <span className="text-xs text-gray-300">Not required</span>) },
    ];

    const sel = (k, opts) => (
        <select className="input w-auto text-sm" value={filter[k]} onChange={e => setFilter(f => ({ ...f, [k]: e.target.value }))}>
            {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
    );

    return (
        <div>
            {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
                <div className="flex gap-2 flex-wrap">
                    {sel('kind', [['', 'All kinds'], ['ORDINARY', 'Ordinary'], ['SPECIAL', 'Special'], ['BOARD', 'Board'], ['WRITTEN_MEMBERS', 'Written (members)'], ['WRITTEN_BOARD', 'Written (directors)']])}
                    {sel('result', [['', 'Any result'], ['PENDING', 'Pending'], ['CARRIED', 'Carried'], ['LOST', 'Lost'], ['WITHDRAWN', 'Withdrawn']])}
                    {sel('filing', [['', 'Any filing'], ['due', 'To file with URSB'], ['overdue', 'Filing overdue'], ['filed', 'Filed']])}
                </div>
                {canManage && (
                    <button type="button" className="btn-secondary text-sm" onClick={() => setShowWritten(true)}>New written resolution</button>
                )}
            </div>
            <DataTable
                columns={columns}
                data={rows}
                loading={loading}
                emptyMessage="No resolutions match."
                searchable
                searchPlaceholder="Search resolutions…"
            />
            <ResolutionFormModal
                isOpen={showWritten}
                mode="written"
                onClose={() => setShowWritten(false)}
                onSaved={(r) => navigate(`/meetings/resolutions/${r.id}`)}
            />
        </div>
    );
};

const MeetingsPage = () => {
    const { hasRole, hasPermission } = useAuth();
    const [activeTab, setActiveTab] = useTabParam('meetings');
    const [settings, setSettings] = useState(null);
    const canManage = hasPermission('MEETING_MANAGE') || hasRole(['Admin', 'Secretary', 'Assistant Secretary', 'Director']);
    const canEditRules = hasRole(['Admin', 'Secretary']);
    // v1.101.0
    const navigate = useNavigate();
    const location = useLocation();
    const [params] = useSearchParams();
    const [types, setTypes] = useState(null);
    const [open, setOpen] = useState(0);
    const [done, setDone] = useState(location.state?.done || null);
    const canCall = canManage || !!types?.can_call_any;
    const loadOpen = useCallback(() => meetingsAPI.getActions({ status: 'open' }).then(r => setOpen(r.data.data.length)).catch(() => {}), []);
    useEffect(() => { meetingsAPI.getTypes().then(r => setTypes(r.data.data)).catch(() => {}); loadOpen(); }, [loadOpen]);

    useEffect(() => {
        meetingsAPI.getSettings().then(r => setSettings(r.data.data)).catch(() => {});
    }, []);

    const tabs = [
        { key: 'meetings', label: 'Meetings' },
        { key: 'actions', label: `Action points${open ? ` (${open})` : ''}` },
        { key: 'resolutions', label: 'Register of resolutions' },
        { key: 'types', label: 'Types of meeting' },
        { key: 'rules', label: 'Rules and company details' },
    ];

    // "+ New" menu and older links
    if (params.get('new')) return <Navigate to="/meetings/new" replace />;
    return (
        <div>
            <PageHeader
                title="Meetings and resolutions"
                subtitle="Every meeting of the company, with its agenda, minutes and papers"
                actions={canCall ? <button type="button" className="btn-primary" onClick={() => navigate('/meetings/new')}>New meeting</button> : null}
            />
            <Done text={done} onClose={() => setDone(null)} />
            <MeetingActionsCard compact />
            <div className="tab-bar mb-6" role="tablist">
                {tabs.map(t => (
                    <button key={t.key} type="button" role="tab" aria-selected={activeTab === t.key} onClick={() => setActiveTab(t.key)} className={`tab ${activeTab === t.key ? 'tab-active' : ''}`}>
                        {t.label}
                    </button>
                ))}
            </div>
            {activeTab === 'meetings' && <MeetingsList types={types} canCall={canCall} canManage={canManage} onNew={() => navigate('/meetings/new')} />}
            {activeTab === 'actions' && <ActionPoints onChanged={loadOpen} />}
            {activeTab === 'types' && <TypesList data={types} />}
            {activeTab === 'resolutions' && <ResolutionsRegister canManage={canManage} />}
            {activeTab === 'rules' && <GovernanceSettingsPanel canEdit={canEditRules} />}
            {activeTab === 'meetings' && settings && (
                <p className="text-xs text-gray-400 mt-6">
                    Current rules: AGM notice {settings.agm_notice_days} days · other general meetings {settings.general_meeting_notice_days} days ·
                    board {settings.board_meeting_notice_days} days · quorum {settings.member_quorum} members / {settings.board_quorum} directors ·
                    special resolution {settings.special_resolution_majority_pct}% · file with URSB within {settings.resolution_filing_days} days.{' '}
                    <Link to="/meetings?tab=rules" className="underline">Change</Link>
                </p>
            )}
        </div>
    );
};

export default MeetingsPage;
