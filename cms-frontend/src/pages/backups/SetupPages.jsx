// ============================================================
// BACKUPS: SETTING UP (v1.102.0) — how often, where they go, connecting a
// place, and a Director's approval.
// ============================================================
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckIcon } from '@heroicons/react/24/outline';
import { backupsAPI } from '../../api/endpoints';
import PageHeader from '../../components/common/PageHeader';
import { useConfirm } from '../../contexts/ConfirmContext';
import { TODO_CHANGED } from '../../hooks/useTodo';
import { getErrorMessage } from '../../utils/helpers';
import { Card, Done, EVERY, Field, Note, PlaceIcon, PlaceState, Problem, Row, Rows, Tabs, WEEK, Wait, dayLong, dayTime, everyWords, ordinal, soft, useBackups, useLoad } from './kit';

const KAMPALA = 3 * 3600000;
// the same rule as on the server (services/backup/when.js), only to show the next days at once
const nextDays = (r, n = 4) => {
    const out = []; const now = Date.now(); const [h, m] = (r.at_time || '02:00').split(':').map(Number); const k = new Date(now + KAMPALA);
    for (let i = 0; out.length < n && i < 1500; i++) {
        const t = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + i, h, m) - KAMPALA; const d = new Date(t + KAMPALA);
        const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
        const fits = r.every === 'DAY' || (r.every === 'WEEK' ? d.getUTCDay() === r.on_day : d.getUTCDate() === (r.on_day || lastDay) && (r.every === 'MONTH' || d.getUTCMonth() % 3 === 0));
        if (t > now && fits) out.push(t);
    }
    return out;
};
export const HowOftenPage = () => {
    const s = useBackups(); const d = s.d; const navigate = useNavigate(); const confirm = useConfirm();
    const [f, setF] = useState(null); const [done, setDone] = useState(null); const [busy, setBusy] = useState(false);
    useEffect(() => { if (d && !f) setF({ every: d.settings.every, on_day: d.settings.on_day, at_time: d.settings.at_time, keep_last: d.settings.keep_last || '', prove_months: d.settings.prove_months, code: d.settings.code || '' }); }, [d, f]);
    const save = async (e) => {
        e.preventDefault();
        const fewer = f.keep_last && (!d.settings.keep_last || Number(f.keep_last) < d.settings.keep_last);
        const ok = await confirm({ title: 'Check before saving', message: `${everyWords({ ...f, on_day: Number(f.on_day) })} (Kampala time). ${f.keep_last ? `The last ${f.keep_last} are kept in each place.` : 'All of them are kept.'} The password is asked every ${f.prove_months} months.${fewer ? ' With the next backup the older ones are removed for good, except from emails.' : ''}`, confirmLabel: 'Save' });
        if (!ok) return;
        setBusy(true);
        try { await backupsAPI.settings({ ...f, on_day: Number(f.on_day), keep_last: f.keep_last || null }); setDone('Saved.'); s.setError(null); await s.load(); } catch (x) { s.setError(getErrorMessage(x)); } finally { setBusy(false); }
    };
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    const pick = (every) => setF({ ...f, every, on_day: every === 'WEEK' ? 0 : 1 });
    const off = !d?.admin;
    return (
        <div>
            <PageHeader title="Backups" subtitle="How often, and how many are kept" />
            <Tabs /><Problem s={s} /><Done text={done} onClose={() => setDone(null)} />
            {!f ? !s.error && <Wait /> : (
                <form onSubmit={save} data-no-review className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                    <div className="space-y-4">
                        <Card title="How often">
                            <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="How often">{EVERY.map(([k, l]) => <button key={k} type="button" disabled={off} aria-pressed={f.every === k} onClick={() => pick(k)} className={`chip-filter min-h-[44px] ${f.every === k ? 'chip-filter-active' : ''}`}>{l}</button>)}</div>
                            <div className="grid grid-cols-2 gap-3">
                                {f.every !== 'DAY' && <Field id="bk-day" label="Day"><select id="bk-day" className="input" disabled={off} value={f.on_day} onChange={set('on_day')}>{f.every === 'WEEK' ? WEEK.map((w, i) => <option key={w} value={i}>{w}</option>) : [...Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>The {ordinal(i + 1)}</option>), <option key="0" value={0}>The last day</option>]}</select></Field>}
                                <Field id="bk-time" label="Hour, Kampala time"><input id="bk-time" type="time" required className="input" disabled={off} value={f.at_time} onChange={set('at_time')} /></Field>
                            </div>
                            <div className="mt-4 rounded-2xl p-3" style={{ background: 'var(--cms-surface-2)' }}><b className="text-[13px]">The next ones</b><Rows>{nextDays({ ...f, on_day: Number(f.on_day) }).map((t) => <p key={t} className="m-0 py-1.5 text-[13.5px] num">{dayTime(t)}</p>)}</Rows></div>
                        </Card>
                        <Card title="How many">
                            <Field id="bk-keep" label="Keep in each place"><select id="bk-keep" className="input" disabled={off} value={f.keep_last} onChange={set('keep_last')}>{[...new Set([4, 12, 24, 30, 60, Number(f.keep_last) || 12])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>The last {n}</option>)}<option value="">All of them</option></select></Field>
                            <Note tone="warn" className="mt-3">Older ones are removed from Google Drive, Dropbox, OneDrive and pCloud for good. Emails stay in the mailbox.</Note>
                        </Card>
                    </div>
                    <div className="space-y-4">
                        <Card title="Who is told"><Rows><Row left="It fails, or a place is missing" sub="Admin and every Director" right={<b className="text-[13px]">At once</b>} /><Row left="It is complete" sub="Admin and every Director" right={<b className="text-[13px] text-right">In the monthly report</b>} /><Row left="The password is due" sub="Those who keep it" right={<b className="text-[13px]">In To do</b>} /></Rows></Card>
                        <Card title="More"><div className="grid grid-cols-2 gap-3">
                            <Field id="bk-prove" label="Ask for the password every"><select id="bk-prove" className="input" disabled={off} value={f.prove_months} onChange={set('prove_months')}>{[1, 2, 3, 6, 12].map((n) => <option key={n} value={n}>{n === 1 ? 'month' : `${n} months`}</option>)}</select></Field>
                            <Field id="bk-code" label="Company code" hint={`${(f.code || d.code).toUpperCase()}-Backup-0001`}><input id="bk-code" className="input" maxLength={8} disabled={off} value={f.code} placeholder={d.code} onChange={set('code')} /></Field>
                        </div></Card>
                        {off ? <p className="m-0 text-[13px]" style={soft}>The Admin changes these settings.</p> : <div className="flex gap-2"><button type="submit" className="btn-primary flex-1" disabled={busy}>Check and save</button><button type="button" className="btn-secondary" onClick={() => navigate('/backups')}>Cancel</button></div>}
                    </div>
                </form>
            )}
        </div>
    );
};

export const PlacesPage = () => {
    const s = useBackups(); const d = s.d; const navigate = useNavigate(); const confirm = useConfirm(); const [done, setDone] = useState(null);
    const remove = async (p) => {
        const reason = await confirm({ title: `Take ${p.label} off`, message: `No more backups go to ${p.place.account}. The copies already there stay. Why?`, requireInput: true, confirmLabel: 'Take off', danger: true });
        if (!reason) return;
        try { const r = await backupsAPI.remove(p.place.id, reason); setDone(r.data.message); await s.load(); } catch (e) { s.setError(getErrorMessage(e)); }
    };
    const words = (p) => { const x = p.place; if (!x) return 'Not used yet'; const where = x.folder ? `${x.account}, folder ${x.folder}` : x.account;
        return { APPROVED: where, NEW: `${x.account}. Choose the folder and ask a Director`, WAITING: `${where}. Asked by ${x.asked_by_name} on ${dayLong(x.asked_at)}. Nothing is sent before a Director approves`, DECLINED: `${x.decided_by_name} declined it: ${x.reason}`, BROKEN: x.last_error }[x.status]; };
    return (
        <div>
            <PageHeader title="Backups" subtitle="Where they go: one place or several at the same time" />
            <Tabs /><Problem s={s} /><Done text={done} onClose={() => setDone(null)} />
            {!d ? !s.error && <Wait /> : (
                <>
                    {!d.approved && <Note tone="red" className="mb-4">The company has no approved place yet. It needs at least one, otherwise nothing is backed up.</Note>}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start mb-4">{d.places.map((p) => { const live = p.place && p.place.status !== 'DECLINED'; return (
                        <Card key={p.kind}>
                            <div className="flex items-center gap-3"><PlaceIcon kind={p.kind} /><p className="m-0 flex-1 min-w-0 text-[15px] font-bold">{p.label}</p><PlaceState place={p.place} kind={p.kind} /></div>
                            <p className="m-0 mt-2 text-[13px] leading-relaxed break-words">{words(p)}</p>
                            <p className="m-0 mt-1 text-[12.5px] leading-relaxed" style={soft}>{p.sees}</p>
                            <div className="flex flex-wrap gap-2 mt-3">
                                {d.director && p.place?.status === 'WAITING' && p.place.asked_by !== d.me && <button type="button" className="btn-primary" onClick={() => navigate(`/backups/approve/${p.place.id}`)}>Review</button>}
                                {d.admin && !['WAITING', 'APPROVED'].includes(p.place?.status) && <button type="button" className={p.place && live ? 'btn-primary' : 'btn-secondary'} onClick={() => navigate(`/backups/connect/${p.kind.toLowerCase()}`)}>{p.place?.status === 'NEW' ? 'Go on' : p.place?.status === 'BROKEN' ? 'Connect again' : p.kind === 'EMAIL' ? 'Use email' : 'Connect'}</button>}
                                {d.admin && p.kind === 'EMAIL' && p.place?.status === 'APPROVED' && <button type="button" className="btn-secondary" onClick={() => navigate('/backups/connect/email')}>Change addresses</button>}
                                {d.admin && live && <button type="button" className="btn-secondary" onClick={() => remove(p)}>Take off</button>}
                            </div>
                        </Card>
                    ); })}</div>
                    <Note>Two different places are safer than one. If an account is lost, the other copy is still there.</Note>
                </>
            )}
        </div>
    );
};

const GUIDE = { google: 'Google', onedrive: 'Microsoft', dropbox: 'Dropbox', pcloud: 'pCloud' };
const Step = ({ n, title, done, children }) => <Card><div className="flex gap-3"><span className={`ichip ${done ? 'ichip-ok' : 'ichip-blue'}`}>{done ? <CheckIcon className="w-5 h-5" /> : n}</span><div className="flex-1 min-w-0"><h2 className="m-0 text-[15px] font-bold">{title}</h2><div className="text-[13px] leading-relaxed mt-1" style={soft}>{children}</div></div></div></Card>;
export const ConnectPage = () => {
    const { kind } = useParams(); const K = kind.toUpperCase(); const [q, setQ] = useSearchParams(); const navigate = useNavigate();
    const s = useBackups(); const d = s.d; const p = d?.places.find((x) => x.kind === K);
    const [folder, setFolder] = useState(''); const [mails, setMails] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(q.get('connected') ? 'Connected. Now choose the folder and ask a Director.' : null);
    const problem = q.get('problem');
    useEffect(() => { if (p?.place) { setFolder((x) => x || p.place.folder || ''); setMails((x) => x || (p.place.status !== 'DECLINED' ? p.place.account : '') || ''); } }, [p]);
    const go = async () => { setBusy(true); try { const r = await backupsAPI.connect(K); window.location.assign(r.data.data.url); } catch (e) { s.setError(getErrorMessage(e)); setBusy(false); } };
    const ask = async (e) => {
        e.preventDefault(); setBusy(true); s.setError(null); setQ({}, { replace: true });
        try { const r = await backupsAPI.ask(K === 'EMAIL' ? { kind: K, addresses: mails } : { kind: K, folder: folder || `${d.code} backups` }); window.dispatchEvent(new Event(TODO_CHANGED)); setDone(r.data.message); await s.load(); } catch (x) { s.setError(getErrorMessage(x)); await s.load().catch(() => {}); s.setError(getErrorMessage(x)); } finally { setBusy(false); }
    };
    if (d && !p) return <div><PageHeader title="Unknown place" showBack backTo="/backups/places" /></div>;
    const st = p?.place?.status; const signedIn = ['NEW', 'WAITING', 'APPROVED'].includes(st); const waits = st === 'WAITING';
    const sent = waits || st === 'APPROVED';
    return (
        <div>
            <PageHeader title={p ? (K === 'EMAIL' ? 'Backups by email' : `Connect ${p.label}`) : 'Connect'} subtitle="Only the Admin can do this" showBack backTo="/backups/places" />
            <Problem s={s} /><Done text={done} onClose={() => setDone(null)} />{problem && <Note tone="red" className="mb-4">{problem}</Note>}
            {!p ? !s.error && <Wait /> : !d.admin ? <Note>The Admin connects the places. A Director approves them.</Note> : K === 'EMAIL' ? (
                <form onSubmit={ask} data-no-review className="max-w-2xl space-y-4">
                    <Card title="To which addresses?"><Field id="bk-mail" label="One to five addresses, with a comma between them"><input id="bk-mail" className="input" required value={mails} onChange={(e) => setMails(e.target.value)} placeholder="archive@company.com" /></Field><p className="m-0 mt-3 text-[13px] leading-relaxed" style={soft}>{p.sees} Use an address that only the company can read. A test email is sent now.</p></Card>
                    <Note>Nothing of the company is sent before a Director approves.</Note>
                    <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy || waits}>{waits ? 'A Director was asked' : busy ? 'Sending the test…' : 'Send to a Director'}</button><button type="button" className="btn-secondary" onClick={() => navigate('/backups/places')}>{waits ? 'Back' : 'Cancel'}</button></div>
                </form>
            ) : (
                <form onSubmit={ask} data-no-review className="max-w-2xl space-y-3">
                    <Step n={1} title="Prepare it once" done={p.prepared.ready}>
                        {p.prepared.ready ? `The system is registered at ${GUIDE[kind]}.` : <>The system must be registered at {GUIDE[kind]} once. The guide (docs/BACKUPS_GUIDE.md) shows each click. Then these settings are typed into Render, for this company's backend, under Environment. <b>Never into this page, an email or a chat:</b><span className="block mt-2 space-y-1">{p.prepared.missing.map((m) => <code key={m} className="block rounded-lg px-2 py-1 w-max max-w-full" style={{ background: 'var(--cms-surface-2)' }}>{m}</code>)}</span></>}
                        <span className="block mt-2">The address to enter at {GUIDE[kind]} (redirect URI):<code className="block mt-1 rounded-lg px-2 py-1 break-all" style={{ background: 'var(--cms-surface-2)' }}>{p.prepared.redirect}</code></span>
                    </Step>
                    <Step n={2} title={`Sign in at ${GUIDE[kind]}`} done={signedIn}>{signedIn ? `Connected as ${p.place.account}.` : `You leave this page, sign in there and come back. The system never sees that password.`}
                        {p.place?.last_error && !signedIn && <span className="block mt-1" style={{ color: 'var(--cms-negative)' }}>{p.place.last_error}</span>}
                        {!sent && <span className="block mt-3"><button type="button" className={signedIn ? 'btn-secondary' : 'btn-primary'} disabled={busy || !p.prepared.ready} onClick={go}>{signedIn ? 'Use another account' : `Go to ${GUIDE[kind]}`}</button></span>}</Step>
                    <Step n={3} title="Choose the folder" done={sent}>{sent ? p.place.folder : <><span className="block mb-2">A new folder is best. It is made for you.</span><Field id="bk-folder" label="Folder"><input id="bk-folder" className="input" maxLength={100} value={folder} disabled={!signedIn} onChange={(e) => setFolder(e.target.value)} placeholder={`${d.code} backups`} /></Field></>}</Step>
                    <Step n={4} title="Try it" done={sent}>A small test file is sent, read back and removed.</Step>
                    <Step n={5} title="A Director approves" done={st === 'APPROVED'}>{waits ? `Asked on ${dayLong(p.place.asked_at)}.` : 'Until then nothing of the company leaves the system.'}</Step>
                    {p.whole_account && <Note tone="warn"><b>Use an account that belongs only to the company.</b> {p.sees}</Note>}
                    <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy || !signedIn || sent}>{sent ? 'A Director was asked' : busy ? 'Trying it…' : 'Try it and send to a Director'}</button><button type="button" className="btn-secondary" onClick={() => navigate('/backups/places')}>{sent ? 'Back' : 'Cancel'}</button></div>
                </form>
            )}
        </div>
    );
};

export const ApprovePage = () => {
    const { id } = useParams(); const s = useLoad(() => backupsAPI.place(id), [id]); const all = useBackups(); const p = s.d; const navigate = useNavigate();
    const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null);
    const decide = async (approve) => { setBusy(true); try { const r = await backupsAPI.decide(id, { approve, reason }); setDone(r.data.message); window.dispatchEvent(new Event(TODO_CHANGED)); await s.load(); } catch (e) { s.setError(getErrorMessage(e)); } finally { setBusy(false); } };
    const mine = p && all.d && p.asked_by === all.d.me; const can = p?.status === 'WAITING' && all.d?.director && !mine;
    return (
        <div>
            <PageHeader title="Approve a place" subtitle={p ? `For a Director. Asked by ${p.asked_by_name}, ${dayLong(p.asked_at)}` : null} showBack backTo="/backups/places" />
            <Problem s={s} /><Done text={done} onClose={() => setDone(null)} />
            {!p ? !s.error && <Wait /> : (
                <div className="max-w-2xl space-y-4">
                    <Card title={`Send every backup to ${p.label}`}><Rows>{[['Account', p.account], p.folder && ['Folder', p.folder], ['How often', `${EVERY.find(([k]) => k === p.every)[1]}, ${p.keep_last ? `the last ${p.keep_last} kept` : 'all kept'}`], ['Tried', p.tested_at ? `It worked on ${dayLong(p.tested_at)}` : 'Not yet']].filter(Boolean).map(([a, b]) => <div key={a} className="flex gap-3 py-2.5 text-sm"><span className="w-24 flex-shrink-0" style={soft}>{a}</span><b className="flex-1 min-w-0 break-words">{b}</b></div>)}</Rows></Card>
                    <Card title="What will leave the system"><Rows><Row left="All money records and documents" sub="Ledgers, contracts, minutes, tax" /><Row left={`Personal details of ${p.members} members`} sub="Also ID numbers, TINs and addresses" /></Rows></Card>
                    <Note tone="ok">Each backup is locked before it is sent. {p.label} can keep it but cannot read it, not even the names of the files inside.</Note>
                    <p className="m-0 text-[13px]" style={soft}>{p.sees}</p>
                    {p.status === 'WAITING' && !can && <Note>{mine ? 'You asked for this place, so another Director must approve it.' : 'A Director approves it.'}</Note>}
                    {p.status !== 'WAITING' && <Note tone={p.status === 'APPROVED' ? 'ok' : 'warn'}>{p.status === 'APPROVED' ? `Approved by ${p.decided_by_name} on ${dayLong(p.decided_at)}.` : p.status === 'DECLINED' ? `Declined by ${p.decided_by_name}: ${p.reason}` : 'This place is no longer in use.'}</Note>}
                    {can && <><Card><Field id="bk-reason" label="Reason, if you decline"><input id="bk-reason" className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></Card>
                        <div className="flex gap-2"><button type="button" className="btn-primary flex-1" disabled={busy} onClick={() => decide(true)}>Approve</button><button type="button" className="btn-secondary" disabled={busy || reason.trim().length < 5} onClick={() => decide(false)}>Decline</button></div></>}
                    {!can && <button type="button" className="btn-secondary" onClick={() => navigate('/backups')}>All backups</button>}
                </div>
            )}
        </div>
    );
};
