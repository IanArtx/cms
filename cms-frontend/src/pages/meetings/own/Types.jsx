// ============================================================
// TYPES OF MEETING (v1.101.0)
// TypesList: the tab on Meetings and resolutions. TypePage: one type,
// /meetings/types/new and /meetings/types/:tid. The AGM, EGM and board
// meeting are fixed by law and only shown.
// ============================================================

import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { meetingsAPI } from '../../../api/endpoints';
import PageHeader from '../../../components/common/PageHeader';
import ErrorMessage from '../../../components/common/ErrorMessage';
import DraftNotice from '../../../components/common/DraftNotice';
import useFormDraft from '../../../hooks/useFormDraft';
import { useConfirm } from '../../../contexts/ConfirmContext';
import { getErrorMessage } from '../../../utils/helpers';
import { PersonSelect, useDirectory } from '../meetingUi';
import { PointsEditor } from './editors';
import { Card, Chevron, INVITE, Note, OftenFields, oftenFrom, ruleFrom, soft } from './kit';

export const TypesList = ({ data }) => {
    if (!data) return <p className="text-sm" style={soft}>Loading…</p>;
    const row = 'list-row w-full text-left';
    return (
        <div className="space-y-5 max-w-3xl">
            <section>
                <div className="flex items-center justify-between mb-2.5"><h2 className="m-0 text-base font-extrabold md:font-semibold" style={{ color: 'var(--cms-text-primary)' }}>Your own types</h2>{data.can_manage && <Link to="/meetings/types/new" className="btn-secondary">New type</Link>}</div>
                <div className="list-card">{data.types.map((t) => {
                    const body = <><span className="flex-1 min-w-0"><b className="block text-sm">{t.name}{!t.is_active && <span className="badge-gray ml-2">Not used</span>}</b><span className="block text-[12.5px]" style={soft}>{INVITE[t.invite]}. {t.usual ? `Usually ${t.usual}` : 'No fixed time'}. {t.used} meeting{t.used === 1 ? '' : 's'}</span></span>{data.can_manage && <Chevron />}</>;
                    return data.can_manage ? <Link key={t.id} to={`/meetings/types/${t.id}`} className={row}>{body}</Link> : <div key={t.id} className={row}>{body}</div>;
                })}</div>
            </section>
            <section>
                <h2 className="m-0 mb-2.5 text-base font-extrabold md:font-semibold" style={{ color: 'var(--cms-text-primary)' }}>Fixed by law</h2>
                <div className="list-card">{data.statutory.map((s) => <div key={s.type} className={row}><span className="flex-1 min-w-0"><b className="block text-sm">{s.name}</b><span className="block text-[12.5px]" style={soft}>{s.who}. {s.notice_days}{s.notice_days_special && s.notice_days_special !== s.notice_days ? ` or ${s.notice_days_special}` : ''} days of notice</span></span><span className="text-xs" style={soft}>Form for URSB</span></div>)}</div>
                <p className="mt-2 mb-0 text-[13px] leading-relaxed" style={soft}>These three keep the form for URSB. They cannot be renamed or taken off. Notice and quorum are under Rules and company details.</p>
            </section>
        </div>
    );
};

const START = { name: '', invite: 'CHOSEN', invite_user_ids: [], notice_days: 7, must_attend: 'NONE', must_attend_no: 2, read_by: 'INVITED', caller_roles: [], agenda: [{ title: 'Opening and attendance' }, { title: 'Minutes of the last meeting' }, { title: 'Action points of the last meeting' }, { title: 'Any other business' }], often: oftenFrom(null) };

export const TypePage = () => {
    const { tid } = useParams();
    const navigate = useNavigate();
    const confirm = useConfirm();
    const people = useDirectory();
    const fresh = tid === undefined;
    const [all, setAll] = useState(null);
    const [form, setForm] = useState(fresh ? START : null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const draft = useFormDraft(fresh ? 'meeting-type:new' : null, form || START, setForm, { enabled: fresh, title: 'New type of meeting', page: '/meetings/types/new' });
    useEffect(() => {
        meetingsAPI.getTypes().then((r) => {
            setAll(r.data.data);
            if (fresh) return;
            const t = r.data.data.types.find((x) => String(x.id) === String(tid));
            if (!t) { setError('This type of meeting was not found.'); return; }
            setForm({ ...t, must_attend_no: t.must_attend_no || 2, often: oftenFrom(t.usual_rule) });
        }).catch((e) => setError(getErrorMessage(e)));
    }, [tid, fresh]);
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
    const save = async (extra = {}) => {
        setBusy(true); setError(null);
        const body = { ...form, notice_days: Number(form.notice_days), must_attend_no: Number(form.must_attend_no), usual_rule: ruleFrom(form.often), agenda: form.agenda.filter((a) => (a.title || '').trim()), ...extra };
        ['often', 'usual', 'used', 'can_call', 'id', 'code'].forEach((k) => delete body[k]);
        try { const r = fresh ? await meetingsAPI.createType(body) : await meetingsAPI.updateType(tid, body); draft.clear(); navigate('/meetings?tab=types', { state: { done: r.data.message } }); } catch (e) { setError(getErrorMessage(e)); window.scrollTo({ top: 0, behavior: 'smooth' }); } finally { setBusy(false); }
    };
    const stop = async () => { if (!form.is_active || await confirm({ title: 'Stop using this type', message: 'It is no longer offered for new meetings. Its meetings, minutes and regular meetings stay.', confirmLabel: 'Stop using' })) save({ is_active: !form.is_active }); };
    const nameOf = (id) => { const p = people.find((x) => x.id === id); return p ? `${p.first_name} ${p.last_name}` : '…'; };
    if (all && !all.can_manage) return <div><PageHeader title="Type of meeting" showBack backTo="/meetings?tab=types" /><Note tone="warn">Only the Admin, the Secretary, the Assistant Secretary or a Director changes types of meeting.</Note></div>;
    return (
        <div>
            <PageHeader title={fresh ? 'New type of meeting' : form?.name || 'Type of meeting'} subtitle="Filled in for every new meeting of this type; each meeting can still differ" showBack backTo="/meetings?tab=types" />
            {error && <div className="mb-4"><ErrorMessage message={error} onDismiss={() => setError(null)} /></div>}
            <DraftNotice draft={draft} className="mb-3" />
            {form && (
                <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                    <Card>
                        <div className="space-y-3.5">
                            <div><label className="label" htmlFor="t-name">Name</label><input id="t-name" className="input" required minLength={3} maxLength={80} value={form.name} onChange={set('name')} /></div>
                            <div><label className="label" htmlFor="t-inv">Who is invited</label><select id="t-inv" className="input" value={form.invite} onChange={set('invite')}>{Object.entries(INVITE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                                {form.invite === 'PROJECT' && <p className="m-0 mt-1.5 text-xs" style={soft}>Each meeting belongs to one project or investment; its last minutes are those of the same one.</p>}</div>
                            <div><label className="label">{form.invite === 'CHOSEN' ? 'The people' : 'And always also'}</label><PersonSelect value={null} people={people.filter((p) => !form.invite_user_ids.includes(p.id))} placeholder="Add a person…" onChange={(v) => v && setForm((f) => ({ ...f, invite_user_ids: [...f.invite_user_ids, v] }))} />
                                {form.invite_user_ids.length > 0 && <div className="flex flex-wrap gap-2 mt-2">{form.invite_user_ids.map((id) => <button key={id} type="button" className="pill" aria-label={`Take off ${nameOf(id)}`} onClick={() => setForm((f) => ({ ...f, invite_user_ids: f.invite_user_ids.filter((x) => x !== id) }))}>{nameOf(id)} ×</button>)}</div>}</div>
                            <OftenFields label="Usually" once="No fixed time" value={form.often} onChange={(often) => setForm((f) => ({ ...f, often }))} />
                            <div className="grid grid-cols-2 gap-3">
                                <div><label className="label" htmlFor="t-not">Notice in days</label><input id="t-not" type="number" min="0" max="90" className="input" value={form.notice_days} onChange={set('notice_days')} /></div>
                                <div><label className="label" htmlFor="t-must">Must attend</label><select id="t-must" className="input" value={form.must_attend} onChange={set('must_attend')}><option value="NONE">No limit</option><option value="NUMBER">At least a number</option><option value="HALF">At least half</option></select></div>
                                {form.must_attend === 'NUMBER' && <div><label className="label" htmlFor="t-no">How many</label><input id="t-no" type="number" min="1" className="input" value={form.must_attend_no} onChange={set('must_attend_no')} /></div>}
                            </div>
                            <Note>The chairperson and the secretary of the meeting always sign the minutes.</Note>
                        </div>
                    </Card>
                    <div className="space-y-4">
                        <Card title="Usual agenda"><PointsEditor points={form.agenda} onChange={(agenda) => setForm((f) => ({ ...f, agenda }))} /></Card>
                        <Card>
                            <div className="space-y-3.5">
                                <div><label className="label" htmlFor="t-read">Who may read the minutes</label><select id="t-read" className="input" value={form.read_by} onChange={set('read_by')}><option value="INVITED">Those invited, Directors and Secretary</option><option value="MEMBERS">Every member</option></select></div>
                                <fieldset className="border-0 p-0 m-0"><legend className="label">Who else may call one</legend><div className="grid grid-cols-1 sm:grid-cols-2">{(all?.caller_roles || []).map((r) => <label key={r} className="flex items-center gap-2.5 min-h-[40px] text-sm"><input type="checkbox" checked={form.caller_roles.includes(r)} onChange={(e) => setForm((f) => ({ ...f, caller_roles: e.target.checked ? [...f.caller_roles, r] : f.caller_roles.filter((x) => x !== r) }))} />{r}</label>)}</div></fieldset>
                                <p className="m-0 text-[12.5px] leading-relaxed" style={soft}>The Admin, the Secretary, the Assistant Secretary and the Directors can always call one.</p>
                            </div>
                        </Card>
                        <div className="flex gap-2"><button type="submit" className="btn-primary flex-[1.4]" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>{!fresh && <button type="button" className="btn-secondary flex-1" disabled={busy} onClick={stop}>{form.is_active ? 'Stop using' : 'Use again'}</button>}</div>
                    </div>
                </form>
            )}
        </div>
    );
};
