// ============================================================
// ONE OF THE COMPANY'S OWN MEETINGS (v1.101.0) — /meetings/:id
// On a phone everything is on one page; on the computer the same parts
// are tabs. The agenda, the minutes and the papers are the same here, in
// Events and in Documents.
// ============================================================

import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { meetingsAPI } from '../../../api/endpoints';
import PageHeader from '../../../components/common/PageHeader';
import ErrorMessage from '../../../components/common/ErrorMessage';
import { useAuth } from '../../../contexts/AuthContext';
import { useConfirm } from '../../../contexts/ConfirmContext';
import { useTabParam } from '../../../hooks/useTabParam';
import { TODO_CHANGED } from '../../../hooks/useTodo';
import { getErrorMessage } from '../../../utils/helpers';
import { Modal, PersonSelect, useDirectory } from '../meetingUi';
import { Card, Done, MINUTES, MODES, Note, Row, Rows, Seg, THERE, TextLink, docState, hm, ink, localHint, longDay, openMeetingDocument, openPaper, placeOf, shortDay, soft, startOf, today, whenWord } from './kit';

export const PreviousCard = ({ previous, open = null, meetingType = 'INTERNAL', onError }) => (
    <Card title="From the last meeting">
        {previous ? (
            <>
                <Row left={longDay(previous.meeting_date)} sub={MINUTES[previous.minutes_state][0] === 'Signed' ? 'Minutes signed' : previous.minutes_state === 'NONE' ? 'No minutes yet' : 'Minutes not signed yet'}
                    right={previous.minutes_document_id ? <TextLink onClick={() => openMeetingDocument(previous.id, { id: previous.minutes_document_id, title: 'Minutes' }).catch((e) => onError(e.message))}>Read minutes</TextLink> : <TextLink to={`/meetings/${previous.id}`}>Open</TextLink>} />
                {previous.recorded_late_note && <Note tone="warn" className="mt-1">{previous.recorded_late_note}</Note>}
            </>
        ) : <p className="m-0 text-sm" style={soft}>No earlier {meetingType === 'INTERNAL' ? 'meeting of this kind' : 'one'} is recorded.</p>}
        {open && open.length > 0 && <><p className="cap mt-3 mb-0">Action points still open</p><Rows>{open.map((a) => <Row key={a.id} left={a.action} sub={`${a.person_name}${a.due_date ? `, by ${shortDay(a.due_date)}` : ''}`} right={a.late ? <span className="badge-red">Late</span> : null} />)}</Rows></>}
    </Card>
);

// Papers, agenda and minutes; also on the page of an AGM, EGM or board meeting
export const PapersCard = ({ meetingId, documents, canAdd, onChanged, onError, title = 'Documents', live = [] }) => {
    const input = useRef(null);
    const confirm = useConfirm();
    const [busy, setBusy] = useState(false);
    const send = async (e) => {
        const file = e.target.files?.[0]; e.target.value = '';
        if (!file) return;
        const form = new FormData(); form.append('document', file); form.append('title', file.name.replace(/\.[a-z0-9]+$/i, ''));
        setBusy(true);
        try { const r = await meetingsAPI.addPaper(meetingId, form); await onChanged(r.data.message); } catch (err) { onError(getErrorMessage(err)); } finally { setBusy(false); }
    };
    const off = async (d) => {
        if (!(await confirm({ title: 'Take the paper off', message: `"${d.title}" is taken off this meeting and out of Documents.`, confirmLabel: 'Take off', danger: true }))) return;
        try { const r = await meetingsAPI.removePaper(meetingId, d.id); await onChanged(r.data.message); } catch (err) { onError(getErrorMessage(err)); }
    };
    return (
        <Card title={title} right={canAdd && <TextLink onClick={() => input.current.click()} disabled={busy}>{busy ? 'Adding…' : 'Add a paper'}</TextLink>}>
            <input ref={input} type="file" className="hidden" onChange={send} aria-label="Paper for this meeting" />
            {!documents.length && !live.length && <p className="m-0 text-sm" style={soft}>No papers yet.</p>}
            <Rows>
                {live.map((l) => <Row key={l.title} left={l.title} sub={l.sub} right={<TextLink onClick={l.open}>Open</TextLink>} />)}
                {documents.map((d) => { const [s, c] = docState(d); return <Row key={d.id} left={d.title} sub={d.reference_code} right={<span className="flex items-center gap-3"><span className={c}>{s}</span>{canAdd && d.source === 'UPLOADED' && d.status === 'DRAFT' && <TextLink onClick={() => off(d)}>Take off</TextLink>}<TextLink onClick={() => openMeetingDocument(meetingId, d).catch((e) => onError(e.message))}>Open</TextLink></span>} />; })}
            </Rows>
        </Card>
    );
};

// Move or cancel: this one alone, or with all that follow
export const MoveModal = ({ open, onClose, meeting: m, series, onDone }) => {
    const [what, setWhat] = useState('MOVE');
    const [scope, setScope] = useState('ONE');
    const [f, setF] = useState({ meeting_date: m.meeting_date, start_time: hm(m.start_time), end_time: hm(m.end_time), mode: m.mode, venue: m.venue || '', virtual_link: m.virtual_link || '', reason: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const regular = series && series.status === 'ACTIVE';
    const go = async () => {
        setBusy(true); setError(null);
        try {
            const { reason, ...rest } = f;
            const r = what === 'MOVE' ? await meetingsAPI.move(m.id, { ...rest, end_time: rest.end_time || null, scope }) : await meetingsAPI.cancelPlanned(m.id, { reason, scope });
            await onDone(r.data.message); onClose();
        } catch (e) { setError(getErrorMessage(e)); } finally { setBusy(false); }
    };
    return (
        <Modal isOpen={open} onClose={onClose} title="Move or cancel" subtitle={`${m.title}, ${longDay(m.meeting_date)}`}>
            <div className="space-y-4">
                {error && <ErrorMessage message={error} />}
                <Seg label="What" value={what} options={[['MOVE', 'Move'], ['CANCEL', 'Cancel']]} onChange={setWhat} />
                {regular && <fieldset className="border-0 p-0 m-0 space-y-1"><legend className="label">Which meetings</legend>{[['ONE', 'Only this one'], ['FOLLOWING', 'This one and all that follow']].map(([k, l]) => <label key={k} className="flex items-center gap-2.5 min-h-[40px] text-sm"><input type="radio" name="scope" checked={scope === k} onChange={() => setScope(k)} />{l}</label>)}</fieldset>}
                {what === 'MOVE' ? (
                    <>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            <div className="col-span-2 sm:col-span-1"><label className="label" htmlFor="v-day">New day</label><input id="v-day" type="date" className="input" min={today()} value={f.meeting_date} onChange={(e) => setF({ ...f, meeting_date: e.target.value })} /></div>
                            <div><label className="label" htmlFor="v-time">Time</label><input id="v-time" type="time" className="input" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} /></div>
                            <div><label className="label" htmlFor="v-end">Until</label><input id="v-end" type="time" className="input" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} /></div>
                        </div>
                        <Seg label="Where" value={f.mode} options={MODES} onChange={(v) => setF({ ...f, mode: v })} />
                        {f.mode !== 'VIRTUAL' && <div><label className="label" htmlFor="v-venue">Place</label><input id="v-venue" className="input" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></div>}
                        {f.mode !== 'PHYSICAL' && <div><label className="label" htmlFor="v-link">Online link</label><input id="v-link" className="input" value={f.virtual_link} onChange={(e) => setF({ ...f, virtual_link: e.target.value })} /></div>}
                        <p className="m-0 text-xs" style={soft}>{m.meeting_type === 'INTERNAL' ? 'Everyone already invited is told and asked again whether they are coming.' : 'The notice has not gone out yet, so nobody needs to be told.'}{scope === 'FOLLOWING' ? ' The ones that follow keep the same period, counted from the new day.' : ''}</p>
                    </>
                ) : <div><label className="label" htmlFor="v-why">Reason</label><textarea id="v-why" className="input" rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />{scope === 'FOLLOWING' && <p className="m-0 mt-2 text-xs" style={soft}>The regular meeting ends; no more are made.</p>}</div>}
                <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Back</button><button type="button" className={what === 'MOVE' ? 'btn-primary' : 'btn-danger'} disabled={busy || (what === 'CANCEL' && !f.reason.trim())} onClick={go}>{busy ? 'Saving…' : what === 'MOVE' ? 'Move' : 'Cancel the meeting'}</button></div>
            </div>
        </Modal>
    );
};

export const ActionRow = ({ a, canChange, onChange, showMeeting = false }) => (
    <Row left={a.action}
        sub={<>{a.person_name}{a.due_date ? `, by ${shortDay(a.due_date)}` : ', no day set'}{showMeeting && <>. <Link to={`/meetings/${a.meeting_id}`} className="underline">{a.meeting_title}, {shortDay(a.meeting_date)}</Link>{a.belongs_name ? ` (${a.belongs_name})` : ''}</>}{a.status !== 'OPEN' && a.done_note ? `. ${a.done_note}` : ''}</>}
        right={<span className="flex items-center gap-2">
            {a.status === 'DONE' ? <span className="badge-green">Done {shortDay(a.done_on)}</span> : a.status === 'DROPPED' ? <span className="badge-gray">Dropped</span> : a.late ? <span className="badge-red">Late</span> : null}
            {canChange && <TextLink onClick={() => onChange(a, a.status === 'OPEN' ? 'DONE' : 'OPEN')}>{a.status === 'OPEN' ? 'Done' : 'Open again'}</TextLink>}
        </span>} />
);

const OwnMeetingPage = ({ view: v, setView, reload }) => {
    const { user } = useAuth();
    const confirm = useConfirm();
    const navigate = useNavigate();
    const location = useLocation();
    const people = useDirectory();
    const [tab, setTab] = useTabParam('overview');
    const [done, setDone] = useState(location.state?.done || null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [moving, setMoving] = useState(false);
    const m = v.meeting; const can = v.can;
    const toCome = m.status === 'DRAFT' && m.meeting_date >= today();
    const cancelled = m.status === 'CANCELLED';
    const act = async (fn, message = null) => {
        setBusy(true); setError(null);
        try { const r = await fn(); setDone(message || r.data.message); if (r.data.data?.kind === 'INTERNAL') setView(r.data.data); else await reload(); window.dispatchEvent(new Event(TODO_CHANGED)); } catch (e) { setError(getErrorMessage(e)); window.scrollTo({ top: 0, behavior: 'smooth' }); } finally { setBusy(false); }
    };
    const refresh = async (message) => { setDone(message); await reload(); };
    const changeAction = (a, status) => act(() => meetingsAPI.setAction(a.id, { status }));
    const takeBack = async () => { const reason = await confirm({ title: 'Take the minutes back', message: 'The signatures already given on them fall away. You correct the minutes and send them again.', requireInput: true, inputLabel: 'Why', confirmLabel: 'Take back' }); if (reason) act(() => meetingsAPI.takeBack(m.id, reason)); };
    const drop = async (p) => { if (await confirm({ title: 'Take off the list', message: `${p.name} is no longer invited.`, confirmLabel: 'Take off', danger: true })) act(() => meetingsAPI.removePerson(m.id, p.id)); };
    const mine = v.attendance.find((a) => a.user_id === user?.id);
    const [mState, mClass] = MINUTES[v.minutes_state];
    const iSign = v.minutes_state === 'SIGNING' && [m.chairperson_user_id, m.secretary_user_id].includes(user?.id);
    const coming = v.attendance.filter((a) => a.answer === 'COMING').length;
    const mins = m.minutes || {};
    const hasMinutes = v.minutes_state !== 'NONE';
    const agendaDoc = v.documents.find((d) => d.document_type === 'MEETING_AGENDA');
    const live = [
        ...(!agendaDoc ? [{ title: 'Agenda', sub: 'From the meeting', open: () => openPaper(m.id, 'agenda', `Agenda, ${m.title}`).catch((e) => setError(getErrorMessage(e))) }] : []),
        ...(v.minutes_state === 'DRAFT' && !v.minutes_document_id ? [{ title: 'Minutes', sub: 'Being written, not sent for signing yet', open: () => openPaper(m.id, 'minutes', `Minutes, ${m.title}`).catch((e) => setError(getErrorMessage(e))) }] : []),
    ];
    const show = (k) => (tab === k ? '' : 'md:hidden');
    const tabs = [['overview', 'Overview'], ['attendance', 'Attendance'], ['minutes', 'Minutes'], ['points', `Decisions and action points${v.actions.length ? ` (${v.actions.filter((a) => a.status === 'OPEN').length} open)` : ''}`], ['documents', `Documents (${v.documents.length})`]];

    const actions = (
        <>
            {can.change && toCome && !m.invited_at && <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(() => meetingsAPI.invite(m.id))}>Send the invitation now</button>}
            {can.change && <button type="button" className="btn-secondary" onClick={() => setMoving(true)}>Move or cancel</button>}
            {can.write_minutes && <button type="button" className="btn-primary" onClick={() => navigate(`/meetings/${m.id}/minutes`)}>{hasMinutes ? 'Go on with the minutes' : 'Write the minutes'}</button>}
            {!can.write_minutes && toCome && can.change_agenda && <button type="button" className="btn-primary" onClick={() => navigate(`/meetings/${m.id}/agenda`)}>Change the agenda</button>}
        </>
    );
    return (
        <div>
            <PageHeader title={m.title} subtitle={`${longDay(m.meeting_date)}, ${hm(m.start_time)}. ${placeOf(m)}${m.belongs_name ? `. ${m.belongs_name}` : ''}${v.series ? `. ${v.series.text[0].toUpperCase()}${v.series.text.slice(1).split(',')[0]}` : ''}`} showBack backTo="/meetings" actions={actions} />
            {error && <div className="mb-3"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            <Done text={done} onClose={() => setDone(null)} />
            <div className="flex items-center gap-2 flex-wrap mb-4 text-xs" style={soft}>
                {cancelled ? <span className="badge-red">Cancelled</span> : toCome ? <span className="badge-blue">{whenWord(m.meeting_date)}</span> : <span className="badge-gray">Held</span>}
                {!cancelled && !toCome && <span className={mClass}>{mState}</span>}
                <span>{m.type_name}</span><span className="font-mono">{m.reference_code}</span>{toCome && localHint(startOf(m)) && <span>Kampala time. {localHint(startOf(m))}</span>}
                {cancelled && <span>{m.cancelled_reason}</span>}
            </div>
            {can.answer && (
                <Card className="mb-4" title="Are you coming?">
                    <div className="flex gap-2 max-w-md">{[['COMING', 'Coming'], ['NOT_COMING', 'Not coming']].map(([k, l]) => <button key={k} type="button" disabled={busy} aria-pressed={mine?.answer === k} className={`${mine?.answer === k ? 'btn-primary' : 'btn-secondary'} flex-1`} onClick={() => act(() => meetingsAPI.answer(m.id, k))}>{l}</button>)}</div>
                </Card>
            )}
            {iSign && !v.minutes_signatures.some((s) => s.status === 'SIGNED' && s.name === mine?.name) && <Card className="mb-4" title="These minutes wait for your signature"><Link to="/documents?tab=pending-signatures" className="btn-primary">Read and sign</Link></Card>}
            {v.attendance_note && <Note tone="warn" className="mb-4">{v.attendance_note}</Note>}

            <div className="tab-bar mb-5 !hidden md:!flex" role="tablist">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'tab-active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>

            <div className={`grid grid-cols-1 md:grid-cols-[1.3fr_1fr] gap-4 items-start ${show('overview')}`}>
                <div className="space-y-4">
                    <PreviousCard previous={v.previous} open={v.open_before} onError={setError} />
                    <Card title="Agenda" right={can.change_agenda && <TextLink to={`/meetings/${m.id}/agenda`}>Change</TextLink>}>
                        {m.agenda.length ? <ol className="list-none m-0 p-0 [&>li+li]:border-t [&>li]:border-[color:var(--cms-border)]">{m.agenda.map((a, i) => <li key={i} className="flex gap-3 py-2.5 text-sm" style={ink}><b className="num w-4 flex-shrink-0" style={{ color: 'var(--cms-primary-text)' }}>{i + 1}</b><span className="min-w-0">{a.title}{a.description && <span className="block text-[12.5px] whitespace-pre-wrap" style={soft}>{a.description}</span>}</span></li>)}</ol> : <p className="m-0 text-sm" style={soft}>No points yet.</p>}
                        {m.agenda_note && <p className="m-0 mt-2 text-[13px] whitespace-pre-wrap" style={soft}>{m.agenda_note}</p>}
                    </Card>
                </div>
                <div className="space-y-4">
                    <div className={tab === 'overview' ? '' : 'md:hidden'}><PapersCard meetingId={m.id} documents={v.documents} live={live} canAdd={can.run || m.secretary_user_id === user?.id} onChanged={refresh} onError={setError} /></div>
                    <Card title="People">
                        <Rows>
                            <Row left={m.chairperson_name || 'Not chosen yet'} sub="Leads the meeting" />
                            <Row left={m.secretary_name || 'Not chosen yet'} sub="Writes the minutes" />
                            <Row left={`${v.attendance.length} invited`} sub={toCome ? `${coming} said they are coming${m.invited_at ? '' : `. The invitation goes out ${m.notice_days} days before`}` : null} right={<span className="hidden md:inline"><TextLink onClick={() => setTab('attendance')}>See them</TextLink></span>} />
                        </Rows>
                    </Card>
                    {v.series && <Card title="Regular meeting"><p className="m-0 text-sm" style={soft}>{v.series.text[0].toUpperCase() + v.series.text.slice(1)}{v.series.status === 'ENDED' ? '. It has ended.' : v.series.ends_on ? `, until ${shortDay(v.series.ends_on)}.` : '.'}</p>{v.series.next.length > 0 && <Rows>{v.series.next.slice(0, 3).map((x) => <Row key={x.id} left={longDay(x.date)} right={<TextLink to={`/meetings/${x.id}`}>Open</TextLink>} />)}</Rows>}</Card>}
                    {v.event_id && <Link to={`/events?date=${m.meeting_date}`} className="btn-secondary w-full">See it in the calendar</Link>}
                </div>
            </div>

            <div className={`mt-4 md:mt-0 ${show('attendance')}`}>
                <Card title={toCome || cancelled ? 'Invited' : 'Who was there'}>
                    <Rows>{v.attendance.map((a) => { const final = a.status !== 'PENDING'; return <Row key={a.id} left={a.name} sub={a.capacity === 'IN_ATTENDANCE' ? a.designation || 'Guest' : a.designation} right={<span className="flex items-center gap-3">{final ? <span className={/^PRESENT/.test(a.status) ? 'badge-green' : a.status === 'APOLOGY' ? 'badge-yellow' : 'badge-gray'}>{THERE[a.status]}</span> : a.answer ? <span className={a.answer === 'COMING' ? 'badge-teal' : 'badge-gray'}>{a.answer === 'COMING' ? 'Coming' : 'Not coming'}</span> : <span className="text-xs" style={soft}>{toCome ? 'No answer yet' : 'Not recorded'}</span>}{can.change && toCome && a.user_id !== m.chairperson_user_id && a.user_id !== m.secretary_user_id && <TextLink onClick={() => drop(a)}>Take off</TextLink>}</span>} />; })}</Rows>
                    {can.change && toCome && <div className="mt-3 max-w-md"><PersonSelect value={null} people={people.filter((p) => !v.attendance.some((a) => a.user_id === p.id))} placeholder="Invite somebody else…" onChange={(id) => id && act(() => meetingsAPI.addPerson(m.id, { user_id: id }))} /></div>}
                    <p className="m-0 mt-3 text-xs" style={soft}>{toCome ? 'The answers help to plan. The attendance written in the minutes is what counts.' : 'As written in the minutes.'}</p>
                </Card>
            </div>

            <div className={`mt-4 md:mt-0 space-y-4 ${show('minutes')}`}>
                {(!toCome || hasMinutes) && !cancelled && (
                    <Card title="Minutes" right={<span className={mClass}>{mState}</span>}>
                        {!hasMinutes && <p className="m-0 text-sm" style={soft}>{can.write_minutes ? 'Nobody has written them yet.' : `${m.secretary_name || 'The Secretary'} writes them.`}</p>}
                        {(mins.items || []).map((x, i) => <div key={i} className="py-2.5 border-t first:border-t-0" style={{ borderColor: 'var(--cms-border)' }}><p className="m-0 text-sm font-bold" style={ink}>{i + 1}. {x.title}</p><p className="m-0 mt-1 text-sm whitespace-pre-wrap leading-relaxed" style={soft}>{x.discussion || 'Nothing recorded.'}</p></div>)}
                        {mins.aob && <div className="py-2.5 border-t" style={{ borderColor: 'var(--cms-border)' }}><p className="m-0 text-sm font-bold" style={ink}>Anything else</p><p className="m-0 mt-1 text-sm whitespace-pre-wrap" style={soft}>{mins.aob}</p></div>}
                        {v.minutes_signatures.length > 0 && <Rows>{v.minutes_signatures.map((s, i) => <Row key={i} left={s.name} sub={s.position} right={<span className={s.status === 'SIGNED' ? 'badge-green' : 'badge-purple'}>{s.status === 'SIGNED' ? `Signed ${shortDay(s.signed_at)}` : 'Still to sign'}</span>} />)}</Rows>}
                        <div className="flex gap-2 flex-wrap mt-3">
                            {can.write_minutes && <Link to={`/meetings/${m.id}/minutes`} className="btn-primary">{hasMinutes ? 'Go on writing' : 'Write the minutes'}</Link>}
                            {v.minutes_document_id && <button type="button" className="btn-secondary" onClick={() => openMeetingDocument(m.id, { id: v.minutes_document_id, title: 'Minutes' }).catch((e) => setError(e.message))}>Open the minutes</button>}
                            {can.take_back && <button type="button" className="btn-secondary" disabled={busy} onClick={takeBack}>Take them back</button>}
                        </div>
                        {v.minutes_state === 'SIGNED' && <p className="m-0 mt-3 text-xs" style={soft}>Signed minutes never change. A correction is recorded in the next meeting.</p>}
                    </Card>
                )}
                {toCome && !hasMinutes && <div className="hidden md:block"><Card title="Minutes"><p className="m-0 text-sm" style={soft}>They can be written from the day of the meeting.</p></Card></div>}
            </div>

            <div className={`mt-4 md:mt-0 grid grid-cols-1 md:grid-cols-2 gap-4 items-start ${show('points')}`}>
                {(hasMinutes || tab === 'points') && <>
                    <Card title="Decisions">{v.decisions.length ? <Rows>{v.decisions.map((d) => <Row key={d.id} left={d.decision} sub={d.how} />)}</Rows> : <p className="m-0 text-sm" style={soft}>None recorded.</p>}</Card>
                    <Card title="Action points">{v.actions.length ? <Rows>{v.actions.map((a) => <ActionRow key={a.id} a={a} canChange={a.status !== 'DROPPED' && (can.run || m.secretary_user_id === user?.id || a.user_id === user?.id)} onChange={changeAction} />)}</Rows> : <p className="m-0 text-sm" style={soft}>None recorded.</p>}</Card>
                </>}
            </div>
            {tab === 'documents' && <div className="hidden md:block"><PapersCard meetingId={m.id} documents={v.documents} live={live} canAdd={can.run || m.secretary_user_id === user?.id} onChanged={refresh} onError={setError} /></div>}
            {moving && <MoveModal open onClose={() => setMoving(false)} meeting={m} series={v.series} onDone={refresh} />}
        </div>
    );
};

export default OwnMeetingPage;
