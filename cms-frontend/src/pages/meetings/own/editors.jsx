// ============================================================
// THE AGENDA AND THE MINUTES, written once (v1.101.0)
// The same two editors open from the meeting and from the document
// generator. There is one agenda and one set of minutes, kept on the
// meeting; what is changed in one place is changed in the other.
// ============================================================

import { useEffect, useMemo, useState } from 'react';
import { ArrowDownIcon, ArrowUpIcon, TrashIcon } from '@heroicons/react/24/outline';
import { meetingsAPI } from '../../../api/endpoints';
import useFormDraft from '../../../hooks/useFormDraft';
import { TODO_CHANGED } from '../../../hooks/useTodo';
import DraftNotice from '../../../components/common/DraftNotice';
import ErrorMessage from '../../../components/common/ErrorMessage';
import { getErrorMessage } from '../../../utils/helpers';
import { renderGovernanceDocument } from '../../../utils/governanceTemplates';
import { previewDocument } from '../../../utils/exportUtils';
import { PersonSelect, useDirectory } from '../meetingUi';
import { useConfirm } from '../../../contexts/ConfirmContext';
import { Card, MODES, Note, Seg, THERE, hm, longDay, plainDay, soft, today } from './kit';

const nameOf = (people, id) => { const p = people.find((x) => x.id === id); return p ? `${p.first_name || ''} ${p.last_name || ''}`.trim() : null; };
const IconBtn = ({ label, onClick, children, disabled }) => <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="btn-icon !w-10 !h-10 disabled:opacity-30">{children}</button>;

// Points that can be moved, changed and taken out
export const PointsEditor = ({ points, onChange, describe = true }) => {
    const set = (i, k) => (e) => onChange(points.map((p, j) => (j === i ? { ...p, [k]: e.target.value } : p)));
    const swap = (i, j) => { const n = [...points]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
    return (
        <div>
            <ol className="list-none m-0 p-0 space-y-3">
                {points.map((p, i) => (
                    <li key={i} className="flex gap-2 items-start">
                        <b className="num w-5 pt-2.5 text-sm flex-shrink-0" style={{ color: 'var(--cms-primary-text)' }}>{i + 1}</b>
                        <div className="flex-1 min-w-0">
                            <input className="input" aria-label={`Point ${i + 1}`} value={p.title || ''} onChange={set(i, 'title')} placeholder="What is it about?" maxLength={300} />
                            {describe && p.description !== undefined && p.description !== null && <textarea className="input text-sm mt-1.5" rows={2} aria-label={`More about point ${i + 1}`} value={p.description} onChange={set(i, 'description')} placeholder="More about it" />}
                            <div className="flex items-center gap-1.5 mt-1">
                                {describe && (p.description === undefined || p.description === null) && <button type="button" className="text-[13px] font-semibold py-2 mr-auto" style={{ color: 'var(--cms-primary-text)' }} onClick={() => onChange(points.map((x, j) => (j === i ? { ...x, description: '' } : x)))}>Say more</button>}
                                <span className="flex gap-1.5 ml-auto"><IconBtn label={`Move point ${i + 1} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUpIcon className="w-4 h-4" /></IconBtn><IconBtn label={`Move point ${i + 1} down`} disabled={i === points.length - 1} onClick={() => swap(i, i + 1)}><ArrowDownIcon className="w-4 h-4" /></IconBtn><IconBtn label={`Take out point ${i + 1}`} onClick={() => onChange(points.filter((_, j) => j !== i))}><TrashIcon className="w-4 h-4" /></IconBtn></span>
                            </div>
                        </div>
                    </li>
                ))}
            </ol>
            <button type="button" className="btn-secondary mt-3" onClick={() => onChange([...points, { title: '' }])}>Add a point</button>
        </div>
    );
};

const Two = ({ children }) => <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">{children}</div>;

// ------------------------------------------------------------
// AGENDA
// ------------------------------------------------------------
export const AgendaEditor = ({ view, onSaved, onCancel = null }) => {
    const m = view.meeting;
    const people = useDirectory();
    const saved = useMemo(() => ({
        title: m.title, meeting_date: m.meeting_date, start_time: hm(m.start_time), end_time: hm(m.end_time), mode: m.mode, venue: m.venue || '', virtual_link: m.virtual_link || '',
        chairperson_user_id: m.chairperson_user_id, secretary_user_id: m.secretary_user_id, agenda_note: m.agenda_note || '',
        agenda: (m.agenda || []).map((a) => ({ title: a.title, ...(a.description ? { description: a.description } : {}) })),
    }), [m]);
    const [form, setForm] = useState(saved);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const draft = useFormDraft(`own-agenda:${m.id}`, form, setForm, { title: `Agenda, ${m.title}, ${plainDay(m.meeting_date)}`, page: `/meetings/${m.id}/agenda` });
    const set = (k) => (e) => setForm((x) => ({ ...x, [k]: e.target.value }));
    const run = view.can.run;
    const toCome = m.status === 'DRAFT' && m.meeting_date >= today();
    const data = () => ({
        doc_kind: 'INTERNAL_AGENDA', meeting: { ...m, ...form, chairperson_name: nameOf(people, form.chairperson_user_id) || m.chairperson_name, secretary_name: nameOf(people, form.secretary_user_id) || m.secretary_name, agenda: form.agenda.filter((a) => (a.title || '').trim()) },
        attendance: view.attendance, previous: view.previous, carried: view.open_before, generated_date: new Date().toISOString(),
    });
    const save = async () => {
        setBusy(true); setError(null);
        const own = { agenda: form.agenda.filter((a) => (a.title || '').trim()), agenda_note: form.agenda_note };
        // the day and time of a meeting still to come are changed with "Move or cancel"
        const { meeting_date, start_time, ...rest } = form;
        try {
            const r = await meetingsAPI.update(m.id, run ? { ...rest, ...own, ...(toCome ? {} : { meeting_date, start_time }) } : own);
            draft.clear(); onSaved(r.data.data, r.data.message);
        } catch (e) { setError(getErrorMessage(e)); window.scrollTo({ top: 0, behavior: 'smooth' }); } finally { setBusy(false); }
    };
    return (
        <div className="space-y-4">
            <DraftNotice draft={draft} show="restored" />
            {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
            <Two>
                <div className="space-y-4">
                    <Card>
                        <div className="space-y-3.5">
                            <div><label className="label" htmlFor="a-title">Title</label><input id="a-title" className="input" value={form.title} onChange={set('title')} disabled={!run} maxLength={255} /></div>
                            <div className="grid grid-cols-2 gap-3">
                                <div><label className="label" htmlFor="a-day">Day</label><input id="a-day" type="date" className="input" value={form.meeting_date} onChange={set('meeting_date')} disabled={!run || toCome} max={toCome ? undefined : today()} /></div>
                                <div><label className="label" htmlFor="a-time">Time</label><input id="a-time" type="time" className="input" value={form.start_time} onChange={set('start_time')} disabled={!run || toCome} /></div>
                            </div>
                            {toCome && run && <p className="m-0 text-xs" style={soft}>The day and time are changed with "Move or cancel" on the meeting, so everyone invited is told.</p>}
                            {run && <Seg label="Where" value={form.mode} options={MODES} onChange={(v) => setForm((x) => ({ ...x, mode: v }))} />}
                            {form.mode !== 'VIRTUAL' && <div><label className="label" htmlFor="a-venue">Place</label><input id="a-venue" className="input" value={form.venue} onChange={set('venue')} disabled={!run} /></div>}
                            {form.mode !== 'PHYSICAL' && <div><label className="label" htmlFor="a-link">Online link</label><input id="a-link" className="input" inputMode="url" value={form.virtual_link} onChange={set('virtual_link')} disabled={!run} placeholder="https://" /></div>}
                            {run && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div><label className="label">Leads the meeting</label><PersonSelect value={form.chairperson_user_id} people={people} onChange={(v) => setForm((x) => ({ ...x, chairperson_user_id: v }))} /></div>
                                <div><label className="label">Writes the minutes</label><PersonSelect value={form.secretary_user_id} people={people} onChange={(v) => setForm((x) => ({ ...x, secretary_user_id: v }))} /></div>
                            </div>}
                        </div>
                    </Card>
                    <Card title="Added by itself">
                        <p className="m-0 text-[13px] leading-relaxed" style={soft}>{view.previous ? `The last meeting, ${longDay(view.previous.meeting_date)}` : 'There is no earlier meeting of this kind'}{view.open_before.length ? `, and ${view.open_before.length} action point${view.open_before.length === 1 ? '' : 's'} still open.` : '.'} Everyone invited is listed.</p>
                    </Card>
                </div>
                <div className="space-y-4">
                    <Card title="Points"><PointsEditor points={form.agenda} onChange={(agenda) => setForm((x) => ({ ...x, agenda }))} /></Card>
                    <Card><label className="label" htmlFor="a-note">Notes for everyone</label><textarea id="a-note" className="input" rows={3} value={form.agenda_note} onChange={set('agenda_note')} placeholder="For example: read the bank statements before" /></Card>
                </div>
            </Two>
            <Note>There is only one agenda. What you change here also changes on the meeting, and the other way round.</Note>
            <div className="flex gap-2 md:justify-end">
                {onCancel && <button type="button" className="btn-secondary hidden md:inline-flex" onClick={onCancel}>Back</button>}
                <button type="button" className="btn-secondary flex-1 md:flex-none" onClick={() => previewDocument(renderGovernanceDocument(data()), 'Agenda')}>Preview</button>
                <button type="button" className="btn-primary flex-[1.4] md:flex-none" disabled={busy || !view.can.change_agenda} onClick={save}>{busy ? 'Saving…' : 'Save to the meeting'}</button>
            </div>
        </div>
    );
};

// ------------------------------------------------------------
// MINUTES
// ------------------------------------------------------------
const blankAction = () => ({ action: '', user_id: null, person_name: '', due_date: '' });

export const MinutesEditor = ({ view, onSaved, reload, onCancel = null }) => {
    const m = view.meeting;
    const people = useDirectory();
    const confirm = useConfirm();
    const saved = useMemo(() => {
        const mins = m.minutes || {};
        const online = m.mode === 'VIRTUAL';
        const first = !mins.items;
        // a first suggestion from the answers; the person writing decides
        const guess = (a) => (a.status !== 'PENDING' || !first ? a.status : a.answer === 'NOT_COMING' ? 'APOLOGY' : a.answer === 'COMING' ? (online ? 'PRESENT_VIRTUAL' : 'PRESENT') : 'PENDING');
        return {
            chairperson_user_id: m.chairperson_user_id, secretary_user_id: m.secretary_user_id,
            attendance: Object.fromEntries(view.attendance.map((a) => [a.id, guess(a)])),
            items: (mins.items || (m.agenda || []).map((a) => ({ title: a.title, discussion: '' }))).map((x) => ({ title: x.title, discussion: x.discussion || '' })),
            aob: mins.aob || '', closing_time: mins.closing_time || hm(m.end_time),
            decisions: view.decisions.map((d) => ({ decision: d.decision, how: d.how || '' })),
            actions: view.actions.map((a) => ({ id: a.id, action: a.action, user_id: a.user_id, person_name: a.person_name, due_date: a.due_date || '', status: a.status })),
        };
    }, [m, view.attendance, view.decisions, view.actions]);
    const [form, setForm] = useState(saved);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [guest, setGuest] = useState('');
    const draft = useFormDraft(`own-minutes:${m.id}`, form, setForm, { title: `Minutes, ${m.title}, ${plainDay(m.meeting_date)}`, page: `/meetings/${m.id}/minutes` });
    // somebody added to the list appears without losing what was typed
    useEffect(() => { setForm((x) => ({ ...x, attendance: { ...Object.fromEntries(view.attendance.map((a) => [a.id, a.status === 'PENDING' && a.capacity === 'IN_ATTENDANCE' ? 'PRESENT' : a.status])), ...x.attendance } })); }, [view.attendance]);
    const upd = (k, i, patch) => setForm((x) => ({ ...x, [k]: x[k].map((y, j) => (j === i ? { ...y, ...patch } : y)) }));
    const drop = (k, i) => setForm((x) => ({ ...x, [k]: x[k].filter((_, j) => j !== i) }));
    const add = (k, v) => setForm((x) => ({ ...x, [k]: [...x[k], v] }));
    const top = () => window.scrollTo({ top: 0, behavior: 'smooth' });

    const addPerson = async (body) => {
        setBusy(true); setError(null);
        try { await meetingsAPI.addPerson(m.id, body); setGuest(''); await reload(); } catch (e) { setError(getErrorMessage(e)); top(); } finally { setBusy(false); }
    };
    const payload = (send) => ({
        chairperson_user_id: form.chairperson_user_id, secretary_user_id: form.secretary_user_id,
        attendance: view.attendance.map((a) => ({ id: a.id, status: form.attendance[a.id] || a.status })),
        items: form.items, aob: form.aob, closing_time: form.closing_time,
        decisions: form.decisions.filter((d) => d.decision.trim()),
        actions: form.actions.filter((a) => a.action.trim()).map((a) => ({ ...a, due_date: a.due_date || null })), send,
    });
    const save = async (send) => {
        if (send) {
            const missing = view.attendance.filter((a) => (form.attendance[a.id] || a.status) === 'PENDING').map((a) => a.name);
            const ok = await confirm({
                title: 'Send the minutes for signing', confirmLabel: 'Send for signing',
                message: `${nameOf(people, form.chairperson_user_id) || 'The person who led'} and ${nameOf(people, form.secretary_user_id) || 'the person who wrote'} sign them. Once both have signed, nothing changes any more.${missing.length ? ` Not recorded and so counted as absent: ${missing.join(', ')}.` : ''}`,
            });
            if (!ok) return;
        }
        setBusy(true); setError(null);
        try {
            const r = await meetingsAPI.saveRecord(m.id, payload(send));
            draft.clear(); window.dispatchEvent(new Event(TODO_CHANGED)); onSaved(r.data.data, r.data.message);
        } catch (e) { setError(getErrorMessage(e)); top(); } finally { setBusy(false); }
    };
    const preview = () => {
        const p = payload(false);
        const att = view.attendance.map((a) => ({ ...a, status: form.attendance[a.id] || a.status }));
        previewDocument(renderGovernanceDocument({
            doc_kind: 'INTERNAL_MINUTES', attendance: att, previous: view.previous, decisions: p.decisions,
            actions: p.actions.map((a, i) => ({ ...a, no: i + 1, person_name: nameOf(people, a.user_id) || a.person_name })),
            meeting: { ...m, chairperson_name: nameOf(people, form.chairperson_user_id), secretary_name: nameOf(people, form.secretary_user_id), minutes: { items: form.items, aob: form.aob, closing_time: form.closing_time } },
            chairperson_name: nameOf(people, form.chairperson_user_id), secretary_name: nameOf(people, form.secretary_user_id), generated_date: new Date().toISOString(),
        }), 'Minutes');
    };
    const notThere = people.filter((p) => !view.attendance.some((a) => a.user_id === p.id));

    if (!view.can.write_minutes) {
        return <Note tone="warn">{view.minutes_state === 'SIGNED' ? 'These minutes are signed. Signed minutes never change.' : view.minutes_state === 'SIGNING' ? 'These minutes are waiting for signatures. Take them back on the meeting\'s page to change something.' : m.meeting_date > today() ? `The minutes can be written from the day of the meeting, ${longDay(m.meeting_date)}.` : 'Only the person writing the minutes and those who run this type of meeting can write them.'}</Note>;
    }
    return (
        <div className="space-y-4">
            <DraftNotice draft={draft} show="restored" />
            {error && <ErrorMessage message={error} onDismiss={() => setError(null)} />}
            <Two>
                <Card title="Who was there">
                    <div className="[&>*+*]:border-t [&>*]:border-[color:var(--cms-border)]">
                        {view.attendance.map((a) => (
                            <div key={a.id} className="flex items-center gap-3 py-2">
                                <label htmlFor={`p${a.id}`} className="flex-1 min-w-0 text-sm font-semibold break-words" style={{ color: 'var(--cms-text-primary)' }}>{a.name}
                                    <span className="block text-xs font-normal" style={soft}>{a.capacity === 'IN_ATTENDANCE' ? a.designation || 'Guest' : a.answer === 'COMING' ? 'Said: coming' : a.answer === 'NOT_COMING' ? 'Said: not coming' : 'Did not answer'}</span></label>
                                <select id={`p${a.id}`} className="input !w-[140px] flex-shrink-0" value={form.attendance[a.id] || 'PENDING'} onChange={(e) => setForm((x) => ({ ...x, attendance: { ...x.attendance, [a.id]: e.target.value } }))}>
                                    {Object.entries(THERE).map(([k, l]) => <option key={k} value={k}>{k === 'PENDING' ? 'Choose…' : l}</option>)}
                                </select>
                            </div>
                        ))}
                    </div>
                    <p className="m-0 mt-2 text-xs" style={soft}>What you record here is final, whatever was answered before.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                        <PersonSelect value={null} people={notThere} placeholder="Add somebody…" onChange={(v) => v && addPerson({ user_id: v })} />
                        <div className="flex gap-2"><input className="input" value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="Name of a guest" aria-label="Name of a guest" /><button type="button" className="btn-secondary flex-shrink-0" disabled={busy || !guest.trim()} onClick={() => addPerson({ name: guest })}>Add</button></div>
                    </div>
                </Card>
                <Card title="These two sign the minutes">
                    <div className="space-y-3">
                        <div><label className="label">Led the meeting (chairperson)</label><PersonSelect value={form.chairperson_user_id} people={people} onChange={(v) => setForm((x) => ({ ...x, chairperson_user_id: v }))} /></div>
                        <div><label className="label">Wrote the minutes (secretary)</label><PersonSelect value={form.secretary_user_id} people={people} onChange={(v) => setForm((x) => ({ ...x, secretary_user_id: v }))} /></div>
                        <div><label className="label" htmlFor="m-close">The meeting closed at</label><input id="m-close" type="time" className="input !w-36" value={form.closing_time || ''} onChange={(e) => setForm((x) => ({ ...x, closing_time: e.target.value }))} /></div>
                    </div>
                </Card>
            </Two>
            {form.items.map((it, i) => (
                <Card key={i}>
                    <div className="flex items-center gap-2"><b className="num" style={{ color: 'var(--cms-primary-text)' }}>{i + 1}</b><input className="input !font-bold" aria-label={`Title of point ${i + 1}`} value={it.title} onChange={(e) => upd('items', i, { title: e.target.value })} /><IconBtn label={`Take out point ${i + 1}`} onClick={() => drop('items', i)}><TrashIcon className="w-4 h-4" /></IconBtn></div>
                    <label className="label mt-3" htmlFor={`d${i}`}>What was said</label>
                    <textarea id={`d${i}`} className="input" rows={3} value={it.discussion} onChange={(e) => upd('items', i, { discussion: e.target.value })} />
                </Card>
            ))}
            <button type="button" className="btn-secondary" onClick={() => add('items', { title: '', discussion: '' })}>Add a point</button>
            <Card title="Decisions">
                <div className="space-y-3">
                    {form.decisions.map((d, i) => (
                        <div key={i} className="flex gap-2 items-start"><b className="num w-5 pt-2.5 text-sm" style={{ color: 'var(--cms-primary-text)' }}>{i + 1}</b>
                            <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-[2fr_1fr] gap-2"><textarea className="input" rows={2} aria-label={`Decision ${i + 1}`} value={d.decision} onChange={(e) => upd('decisions', i, { decision: e.target.value })} placeholder="What was decided" /><input className="input" aria-label={`How decision ${i + 1} was made`} value={d.how} onChange={(e) => upd('decisions', i, { how: e.target.value })} placeholder="Agreed by all present" maxLength={200} /></div>
                            <IconBtn label={`Take out decision ${i + 1}`} onClick={() => drop('decisions', i)}><TrashIcon className="w-4 h-4" /></IconBtn></div>
                    ))}
                </div>
                <button type="button" className="btn-secondary mt-3" onClick={() => add('decisions', { decision: '', how: '' })}>Add a decision</button>
                <p className="m-0 mt-3 text-[12.5px] leading-relaxed" style={soft}>Needs a formal vote for URSB? This meeting cannot pass a resolution. Call a board meeting or a general meeting, or make a written resolution, under Meetings and resolutions.</p>
            </Card>
            <Card title="Action points">
                <div className="space-y-4">
                    {form.actions.map((a, i) => (
                        <div key={a.id || `n${i}`} className="flex gap-2 items-start"><b className="num w-5 pt-2.5 text-sm" style={{ color: 'var(--cms-primary-text)' }}>{i + 1}</b>
                            <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-[2fr_1fr_160px] gap-2">
                                <input className="input" aria-label={`Action point ${i + 1}`} value={a.action} onChange={(e) => upd('actions', i, { action: e.target.value })} placeholder="What is to be done" />
                                <PersonSelect value={a.user_id} people={people} placeholder={a.person_name && !a.user_id ? a.person_name : 'Who does it…'} onChange={(v) => upd('actions', i, { user_id: v, person_name: nameOf(people, v) || '' })} />
                                <input type="date" className="input" aria-label={`Day of action point ${i + 1}`} value={a.due_date} onChange={(e) => upd('actions', i, { due_date: e.target.value })} />
                            </div>
                            {a.status && a.status !== 'OPEN' ? <span className="badge-green mt-2">Done</span> : <IconBtn label={`Take out action point ${i + 1}`} onClick={() => drop('actions', i)}><TrashIcon className="w-4 h-4" /></IconBtn>}</div>
                    ))}
                </div>
                <button type="button" className="btn-secondary mt-3" onClick={() => add('actions', blankAction())}>Add an action point</button>
                <p className="m-0 mt-3 text-[12.5px] leading-relaxed" style={soft}>Each one shows in the person's To do, with a reminder 3 days before its day. What is still open goes into the next agenda.</p>
            </Card>
            <Card><label className="label" htmlFor="m-aob">Anything else</label><textarea id="m-aob" className="input" rows={3} value={form.aob} onChange={(e) => setForm((x) => ({ ...x, aob: e.target.value }))} /></Card>
            <div className="flex gap-2 flex-wrap md:justify-end">
                {onCancel && <button type="button" className="btn-secondary hidden md:inline-flex" onClick={onCancel}>Back</button>}
                <button type="button" className="btn-secondary w-full md:w-auto" onClick={preview}>Preview</button>
                <button type="button" className="btn-secondary flex-1 md:flex-none" disabled={busy} onClick={() => save(false)}>Keep for later</button>
                <button type="button" className="btn-primary flex-[1.4] md:flex-none" disabled={busy} onClick={() => save(true)}>{busy ? 'Saving…' : 'Send for signing'}</button>
            </div>
        </div>
    );
};
