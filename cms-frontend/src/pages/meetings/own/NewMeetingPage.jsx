// ============================================================
// NEW MEETING (v1.101.0) — /meetings/new
// One form for every kind: once or regular, still to come or already
// held. The type fills in who is invited, the agenda and the notice. An
// AGM, EGM or single board meeting goes on in its form for URSB.
//   ?type=<id|AGM|EGM|BOARD>  ?date=YYYY-MM-DD  ?project= ?investment=
//   ?event=<id>     an event of the calendar becomes this meeting
//   ?document=<id>  the meeting of an agenda / minutes made earlier
// ============================================================

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { eventsAPI, investmentsAPI, meetingsAPI, projectsAPI } from '../../../api/endpoints';
import PageHeader from '../../../components/common/PageHeader';
import ErrorMessage from '../../../components/common/ErrorMessage';
import DraftNotice from '../../../components/common/DraftNotice';
import useFormDraft from '../../../hooks/useFormDraft';
import { getErrorMessage } from '../../../utils/helpers';
import { MeetingFormModal, PersonSelect, useDirectory } from '../meetingUi';
import { Card, INVITE, MODES, Note, OftenFields, Seg, hm, longDay, oftenFrom, ruleFrom, shortDay, soft, today } from './kit';

const LAW = { AGM: 'Annual general meeting', EGM: 'Extraordinary general meeting', BOARD: 'Board meeting' };
const BLANK = { kind: '', title: '', meeting_date: '', start_time: '10:00', end_time: '', mode: 'PHYSICAL', venue: '', virtual_link: '', chairperson_user_id: null, secretary_user_id: null, about: '', often: oftenFrom(null), ends_on: '', invite_user_ids: [], tell: true };

const NewMeetingPage = () => {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const people = useDirectory();
    const [types, setTypes] = useState(null);
    const [settings, setSettings] = useState(null);
    const [works, setWorks] = useState([]);
    const [form, setForm] = useState({ ...BLANK, kind: params.get('type') || '', meeting_date: /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : '', about: params.get('project') ? `p${params.get('project')}` : params.get('investment') ? `i${params.get('investment')}` : '' });
    const [touched, setTouched] = useState({});
    const [info, setInfo] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [ursb, setUrsb] = useState(false);
    const eventId = params.get('event'); const documentId = params.get('document');
    const draft = useFormDraft('meeting:plan', form, setForm, { enabled: ![...params.keys()].length, title: 'New meeting', page: '/meetings/new' });

    useEffect(() => {
        meetingsAPI.getTypes().then((r) => {
            const d = r.data.data; setTypes(d);
            // somebody who may call one kind only does not have to choose
            const can = d.types.filter((t) => t.can_call);
            if (!d.can_manage && can.length === 1) setForm((f) => (f.kind ? f : { ...f, kind: String(can[0].id) }));
        }).catch((e) => setError(getErrorMessage(e)));
        meetingsAPI.getSettings().then((r) => setSettings(r.data.data)).catch(() => {});
        Promise.all([projectsAPI.getAll({ limit: 200 }).then((r) => r.data.data || []).catch(() => []), investmentsAPI.getAll({ limit: 200 }).then((r) => r.data.data || []).catch(() => [])])
            .then(([p, i]) => setWorks([...p.map((x) => [`p${x.id}`, x.name, 'Project']), ...i.map((x) => [`i${x.id}`, x.name, 'Investment'])]));
        if (eventId) eventsAPI.getById(eventId).then((r) => {
            const e = r.data.data; const local = new Date(new Date(e.event_date).getTime() + 3 * 3600e3).toISOString();
            const end = e.end_date ? new Date(new Date(e.end_date).getTime() + 3 * 3600e3).toISOString() : null;
            setForm((f) => ({ ...f, title: e.title, meeting_date: local.slice(0, 10), start_time: local.slice(11, 16), end_time: end && end.slice(0, 10) === local.slice(0, 10) ? end.slice(11, 16) : '', venue: e.location || '', mode: e.is_online ? 'VIRTUAL' : 'PHYSICAL', virtual_link: e.meeting_link || '' }));
        }).catch((e) => setError(getErrorMessage(e)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const law = !!LAW[form.kind];
    const type = types?.types.find((t) => String(t.id) === form.kind) || null;
    const manage = !!types?.can_manage;
    const rule = ['AGM', 'EGM'].includes(form.kind) || eventId || documentId ? null : ruleFrom(form.often);
    const past = form.meeting_date && form.meeting_date < today();
    const about = type?.belongs_to === 'PROJECT' && form.about ? { [form.about[0] === 'p' ? 'project_id' : 'investment_id']: Number(form.about.slice(1)) } : {};
    const key = JSON.stringify([form.kind, form.meeting_date, form.start_time, rule, about]);

    // what the type fills in, the next days, and the meeting before
    useEffect(() => {
        if (!types || !form.kind || ['AGM', 'EGM'].includes(form.kind)) { setInfo(null); return undefined; }
        let live = true;
        const t = setTimeout(() => {
            meetingsAPI.preview({ ...(law ? { meeting_type: form.kind } : { meeting_type_id: Number(form.kind) }), meeting_date: form.meeting_date || undefined, start_time: form.start_time, ...about, repeat: rule && rule.every > 0 ? rule : undefined })
                .then((r) => {
                    if (!live) return;
                    const d = r.data.data; setInfo(d); setError(null);
                    // like the last meeting of this kind, where nothing was chosen yet
                    if (d.like_last) setForm((f) => ({ ...f, ...(touched.lead ? {} : { chairperson_user_id: d.like_last.chairperson_user_id }), ...(touched.write ? {} : { secretary_user_id: d.like_last.secretary_user_id }), ...(touched.time || eventId || documentId ? {} : { start_time: d.like_last.start_time }), ...(touched.where || eventId ? {} : { mode: d.like_last.mode, venue: d.like_last.venue || '', virtual_link: d.like_last.virtual_link || '' }) }));
                }).catch((e) => live && setError(getErrorMessage(e)));
        }, 250);
        return () => { live = false; clearTimeout(t); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, types]);

    const set = (k, t) => (e) => { const v = e && e.target ? e.target.value : e; if (t) setTouched((x) => ({ ...x, [t]: true })); setForm((f) => ({ ...f, [k]: v })); };
    const pick = (k) => { const t = types.types.find((x) => String(x.id) === k); setForm((f) => ({ ...f, kind: k, often: past || eventId || documentId ? oftenFrom(null) : oftenFrom(t?.usual_rule || null), title: eventId ? f.title : '', invite_user_ids: [] })); };
    const kinds = useMemo(() => (types ? [...types.types.filter((t) => t.can_call).map((t) => [String(t.id), t.name]), ...(manage && !documentId ? Object.entries(LAW) : [])] : []), [types, manage, documentId]);

    const save = async (e) => {
        e.preventDefault();
        if (law && !rule) { setUrsb(true); return; }
        setBusy(true); setError(null);
        try {
            const r = await meetingsAPI.plan({
                ...(law ? { meeting_type: form.kind } : { meeting_type_id: Number(form.kind) }), title: form.title || undefined, meeting_date: form.meeting_date, start_time: form.start_time, end_time: form.end_time || null,
                mode: form.mode, venue: form.mode === 'VIRTUAL' ? null : form.venue, virtual_link: form.mode === 'PHYSICAL' ? null : form.virtual_link, chairperson_user_id: form.chairperson_user_id, secretary_user_id: form.secretary_user_id,
                invite_user_ids: form.invite_user_ids, ...about, tell: form.tell, repeat: rule ? { ...rule, ends_on: form.ends_on || null } : null, event_id: eventId ? Number(eventId) : undefined, document_id: documentId ? Number(documentId) : undefined,
            });
            draft.clear();
            const d = r.data.data;
            const between = d.placed && d.placed.after && past ? ` It lies before the meeting of ${shortDay(d.placed.after.date)}, whose last meeting is now this one.` : '';
            navigate(`/meetings/${d.id}`, { state: { done: r.data.message + between } });
        } catch (err) { setError(getErrorMessage(err)); window.scrollTo({ top: 0, behavior: 'smooth' }); } finally { setBusy(false); }
    };
    const fixed = types?.statutory.find((s) => s.type === form.kind);
    const nameOf = (id) => { const p = people.find((x) => x.id === id); return p ? `${p.first_name} ${p.last_name}` : ''; };

    return (
        <div>
            <PageHeader title={documentId ? 'Record the meeting' : 'New meeting'} subtitle="Once or regular, still to come or already held" showBack backTo="/meetings" />
            {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            <DraftNotice draft={draft} className="mb-3" />
            {types && !kinds.length && <Note tone="warn">You cannot call a meeting. The Admin, the Secretary, the Assistant Secretary, a Director, or a role named on a type of meeting can.</Note>}
            {types && kinds.length > 0 && (
                <form onSubmit={save} className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-4 items-start">
                    <div className="space-y-4">
                        <Card title="What kind">
                            <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of meeting">{kinds.map(([k, l]) => <button key={k} type="button" className={`pill ${form.kind === k ? 'pill-on' : ''}`} aria-pressed={form.kind === k} onClick={() => pick(k)}>{l}</button>)}</div>
                            <p className="m-0 mt-3 text-[13px] leading-relaxed" style={soft}>{!form.kind ? 'Choose the kind of meeting first.' : law ? 'The form for URSB, as always: notice, quorum, votes and resolutions.' : 'Records decisions and action points. Nothing goes to URSB.'}</p>
                        </Card>
                        {!form.kind ? null : ['AGM', 'EGM'].includes(form.kind) ? (
                            <Card title={LAW[form.kind]}><p className="m-0 text-sm" style={soft}>{fixed?.who}. {fixed?.notice_days} days of notice{fixed?.notice_days_special ? `, ${fixed.notice_days_special} for a special resolution` : ''}.</p><button type="submit" className="btn-primary mt-3 w-full sm:w-auto">Go on with the form</button></Card>
                        ) : (
                            <Card>
                                <div className="space-y-3.5">
                                    {type?.belongs_to === 'PROJECT' && <div><label className="label" htmlFor="n-about">About which project or investment</label><select id="n-about" className="input" required value={form.about} onChange={set('about')}><option value="">Choose…</option>{works.map(([k, n, w]) => <option key={k} value={k}>{n} ({w.toLowerCase()})</option>)}</select></div>}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div><label className="label" htmlFor="n-day">{rule ? 'First day' : 'Day'}</label><input id="n-day" type="date" required className="input" value={form.meeting_date} onChange={set('meeting_date')} /></div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><div><label className="label" htmlFor="n-time">Time</label><input id="n-time" type="time" required className="input" value={form.start_time} onChange={set('start_time', 'time')} /></div><div className="hidden sm:block"><label className="label" htmlFor="n-end">Until</label><input id="n-end" type="time" className="input" value={form.end_time} onChange={set('end_time')} /></div></div>
                                    </div>
                                    <Seg label="Where" value={form.mode} options={MODES} onChange={set('mode', 'where')} />
                                    {form.mode !== 'VIRTUAL' && <div><label className="label" htmlFor="n-venue">Place</label><input id="n-venue" className="input" value={form.venue} onChange={set('venue', 'where')} placeholder="For example: company office, Kampala" /></div>}
                                    {form.mode !== 'PHYSICAL' && <div><label className="label" htmlFor="n-link">Online link</label><input id="n-link" className="input" inputMode="url" value={form.virtual_link} onChange={set('virtual_link', 'where')} placeholder="https:// (can follow later)" /></div>}
                                    {!eventId && !documentId && !past && <OftenFields value={form.often} onChange={set('often')} day={form.meeting_date} lastWorkday={info?.last_workday} />}
                                    {past && !documentId && <Note>This day has passed, so you are recording a meeting that was held. Nobody is told; you write its minutes next.</Note>}
                                    {rule && <div><label className="label" htmlFor="n-ends">Until which day (may stay empty)</label><input id="n-ends" type="date" className="input" min={form.meeting_date} value={form.ends_on} onChange={set('ends_on')} /></div>}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div><label className="label">Leads the meeting</label><PersonSelect value={form.chairperson_user_id} people={people} onChange={set('chairperson_user_id', 'lead')} /></div>
                                        <div><label className="label">Writes the minutes</label><PersonSelect value={form.secretary_user_id} people={people} onChange={set('secretary_user_id', 'write')} /></div>
                                    </div>
                                    <div><label className="label" htmlFor="n-title">Title (may stay empty)</label><input id="n-title" className="input" value={form.title} onChange={set('title')} placeholder={type?.name || LAW[form.kind]} maxLength={255} /></div>
                                </div>
                            </Card>
                        )}
                    </div>
                    {form.kind && !['AGM', 'EGM'].includes(form.kind) && (
                        <div className="space-y-4">
                            {rule && info?.dates && <Card title="The next ones"><p className="m-0 mb-2 text-[13px]" style={soft}>{info.words[0].toUpperCase() + info.words.slice(1)}. They are made half a year ahead, each with its place in the calendar.</p><ol className="list-none m-0 p-0 space-y-1.5">{info.dates.map((d) => <li key={d} className="num text-sm font-semibold" style={{ color: 'var(--cms-text-primary)' }}>{longDay(d)}</li>)}</ol><p className="m-0 mt-2 text-xs" style={soft}>One of them, or all that follow, can be moved or cancelled later.</p></Card>}
                            <Card title="Filled in from the type">
                                <dl className="m-0 text-sm space-y-2">
                                    <div className="flex gap-3"><dt className="w-24 flex-shrink-0" style={soft}>Invited</dt><dd className="m-0 font-semibold">{law ? fixed?.who : INVITE[type?.invite]}{info?.people?.length ? ` (${info.people.length})` : ''}{info?.people?.length ? <span className="block text-xs font-normal mt-0.5" style={soft}>{info.people.map((p) => p.name).join(', ')}</span> : null}</dd></div>
                                    <div className="flex gap-3"><dt className="w-24 flex-shrink-0" style={soft}>Agenda</dt><dd className="m-0 font-semibold">{law ? 'Board agenda' : `${type?.agenda.length || 0} usual points`}</dd></div>
                                    <div className="flex gap-3"><dt className="w-24 flex-shrink-0" style={soft}>Notice</dt><dd className="m-0 font-semibold">{law ? fixed?.notice_days : type?.notice_days} days before</dd></div>
                                </dl>
                                {!law && <div className="mt-3"><label className="label">Invite somebody else</label><PersonSelect value={null} people={people.filter((p) => !form.invite_user_ids.includes(p.id) && !info?.people?.some((x) => x.user_id === p.id))} placeholder="Choose a person…" onChange={(v) => v && setForm((f) => ({ ...f, invite_user_ids: [...f.invite_user_ids, v] }))} />
                                    {form.invite_user_ids.length > 0 && <div className="flex flex-wrap gap-2 mt-2">{form.invite_user_ids.map((id) => <button key={id} type="button" className="pill" onClick={() => setForm((f) => ({ ...f, invite_user_ids: f.invite_user_ids.filter((x) => x !== id) }))}>{nameOf(id)} ×</button>)}</div>}</div>}
                                {!law && !past && <label className="flex items-start gap-2.5 mt-3 text-[13px] leading-relaxed" style={soft}><input type="checkbox" className="mt-1" checked={form.tell} onChange={(e) => setForm((f) => ({ ...f, tell: e.target.checked }))} /><span>If the notice is already due, tell everyone invited when I save.</span></label>}
                            </Card>
                            {form.meeting_date && info && <Card title="The last meeting before this day"><p className="m-0 text-sm" style={soft}>{info.before ? <><b style={{ color: 'var(--cms-text-primary)' }}>{longDay(info.before.date)}</b>. {info.before.minutes_state === 'SIGNED' ? 'Its minutes are signed.' : info.before.minutes_state === 'NONE' ? 'It has no minutes yet.' : 'Its minutes are not signed yet.'}</> : 'None recorded.'}</p>
                                {info.after && past && <Note className="mt-3">Recorded in between. The meeting of {shortDay(info.after.date)} will name this one as its last meeting.{info.after.minutes_state === 'SIGNED' ? ' Its signed minutes stay as they are, with a note on its page.' : ''}</Note>}</Card>}
                            <div className="flex gap-2"><button type="submit" className="btn-primary flex-1" disabled={busy}>{busy ? 'Saving…' : law && !rule ? 'Go on with the form' : past ? 'Record the meeting' : 'Save'}</button><Link to="/meetings" className="btn-secondary">Cancel</Link></div>
                        </div>
                    )}
                </form>
            )}
            <MeetingFormModal isOpen={ursb} onClose={() => setUrsb(false)} settings={settings} startWith={{ meeting_type: form.kind, ...(form.kind === 'BOARD' ? { meeting_date: form.meeting_date, start_time: hm(form.start_time) || '10:00', venue: form.venue, mode: form.mode, virtual_link: form.virtual_link, chairperson_user_id: form.chairperson_user_id, secretary_user_id: form.secretary_user_id } : form.meeting_date ? { meeting_date: form.meeting_date } : {}) }} onSaved={(m) => { draft.clear(); navigate(`/meetings/${m.id}`); }} />
        </div>
    );
};

export default NewMeetingPage;
