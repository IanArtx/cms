// ============================================================
// BACKUPS: THE PASSWORD (v1.102.0) — who keeps it, proving it, changing it,
// and the Excel list with the password of every backup. Also: how to put a
// backup back, and noting the yearly test.
// ============================================================
import { useState } from 'react';
import { ExclamationTriangleIcon, KeyIcon } from '@heroicons/react/24/outline';
import { backupsAPI, statisticsAPI } from '../../api/endpoints';
import PageHeader from '../../components/common/PageHeader';
import { useConfirm } from '../../contexts/ConfirmContext';
import { TODO_CHANGED } from '../../hooks/useTodo';
import { getErrorMessage } from '../../utils/helpers';
import { blobErrorMessage } from '../../utils/documentViewer';
import { Card, Done, Field, Note, Problem, Row, Rows, Seg, Tabs, TextLink, Wait, dayLong, dayShort, soft, useBackups } from './kit';

const changed = () => window.dispatchEvent(new Event(TODO_CHANGED));
const Secret = ({ id, ...p }) => { const [see, setSee] = useState(false); return <div className="relative"><input id={id} type={see ? 'text' : 'password'} className="input pr-16" autoComplete="off" data-lpignore="true" {...p} /><button type="button" onClick={() => setSee(!see)} className="absolute right-2 top-1/2 -translate-y-1/2 text-[13px] font-bold bg-transparent border-0 px-2 py-1" style={{ color: 'var(--cms-primary-text)' }}>{see ? 'Hide' : 'Show'}</button></div>; };

export const PasswordPage = () => {
    const s = useBackups(); const d = s.d; const confirm = useConfirm();
    const [mode, setMode] = useState(null); const [f, setF] = useState({ a: '', b: '', where: '', prove: '', own: '' }); const [busy, setBusy] = useState(false); const [done, setDone] = useState(null); const [adding, setAdding] = useState(''); const [listed, setListed] = useState(false);
    const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
    const run = async (fn, after = {}) => { setBusy(true); s.setError(null); setDone(null); try { const r = await fn(); setDone(r?.data?.message || null); setF((x) => ({ ...x, ...after })); changed(); await s.load(); return true; } catch (e) { s.setError(await blobErrorMessage(e, getErrorMessage(e))); return false; } finally { setBusy(false); } };
    if (!d) return <div><PageHeader title="Backups" subtitle="The password that locks every backup" /><Tabs /><Problem s={s} />{!s.error && <Wait />}</div>;
    const first = !d.password || !d.password.readable; const mine = d.keepers.find((k) => k.user_id === d.me);
    const show = first ? 'change' : mode || (d.i_keep ? 'prove' : 'change');
    const save = async (e) => {
        e.preventDefault();
        if (f.a !== f.b) { s.setError('The two passwords are not the same.'); return; }
        if (!first && !(await confirm({ title: 'Change the backup password', message: `New backups will be locked with the new password. The backups made until now still need password number ${d.password.no}, so keep that one too.`, confirmLabel: 'Change it' }))) return;
        if (await run(() => backupsAPI.password({ password: f.a, where_kept: f.where }), { a: '', b: '', where: '' })) setMode('prove');
    };
    const sheet = (id = null) => run(async () => {
        const r = await backupsAPI.sheet(f.own, id); const name = /filename="([^"]+)"/.exec(r.headers['content-disposition'] || '')?.[1] || 'Backup passwords.xlsx';
        const url = URL.createObjectURL(r.data); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
        return { data: { message: 'The list was downloaded. Keep it outside the system, and never beside the backups.' } };
    }, { own: '' });
    const drop = async (k) => { if (await confirm({ title: `${k.name} no longer keeps it`, message: 'Change the password afterwards, because this person still knows it.', confirmLabel: 'Take off', danger: true })) await run(() => backupsAPI.dropKeeper(k.user_id)); };
    const where = async (k) => { const w = await confirm({ title: 'Where is it kept?', message: 'Only the place, never the password itself. For example: on paper, in the office safe.', requireInput: true, confirmLabel: 'Save' }); if (w) await run(() => backupsAPI.keeper({ user_id: k.user_id, where_kept: w })); };
    return (
        <div>
            <PageHeader title="Backups" subtitle="The password that locks every backup. It is not your own password" />
            <Tabs /><Problem s={s} /><Done text={done} onClose={() => setDone(null)} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className="space-y-4">
                    {!first && d.i_keep && d.admin && <Seg label="What to do" value={show} onChange={setMode} options={[['prove', 'Prove it'], ['change', 'Change it']]} />}
                    {show === 'prove' && d.i_keep && !first && (
                        <Card title={mine.has_it ? 'Prove that you still know it' : `Type password number ${d.password.no} once`}>
                            <form data-no-review onSubmit={(e) => { e.preventDefault(); run(() => backupsAPI.prove(f.prove), { prove: '' }); }} className="space-y-3">
                                <Field id="bk-prove" label="The backup password"><Secret id="bk-prove" required value={f.prove} onChange={set('prove')} /></Field>
                                <button type="submit" className="btn-primary w-full" disabled={busy}>Check it</button>
                                <p className="m-0 text-[13px]" style={soft}>{mine.proved_at ? `You proved it last on ${dayLong(mine.proved_at)}. ` : ''}It is asked every {d.settings.prove_months === 1 ? 'month' : `${d.settings.prove_months} months`}.{!mine.has_it && ' Ask the person who set it. It is told in person, never by email or in a chat.'}</p>
                            </form>
                        </Card>
                    )}
                    {show === 'change' && (d.admin ? (
                        <Card title={first ? 'Set the backup password' : 'Change the backup password'}>
                            {d.password && !d.password.readable && <Note tone="warn" className="mb-3">The secret of the server was changed, so the password can no longer be read. Set it again. The older backups still need the one they were made with.</Note>}
                            <form data-no-review onSubmit={save} className="space-y-3">
                                <Field id="bk-a" label="New password, at least 16 characters" hint="Four or five unusual words are easy to remember. Write it on paper before you save."><Secret id="bk-a" required minLength={16} value={f.a} onChange={set('a')} /></Field>
                                <Field id="bk-b" label="Type it again"><Secret id="bk-b" required value={f.b} onChange={set('b')} /></Field>
                                <Field id="bk-w" label="Where do you keep it?"><input id="bk-w" className="input" maxLength={200} value={f.where} onChange={set('where')} placeholder="On paper, in the office safe" /></Field>
                                <button type="submit" className="btn-primary w-full" disabled={busy}>{first ? 'Set it' : 'Change it'}</button>
                                {!first && <Note tone="warn"><b>Keep the old one too.</b> The backups made until now were locked with password number {d.password.no} and still need it. New ones use number {d.password.no + 1}.</Note>}
                            </form>
                        </Card>
                    ) : <Note>The Admin sets and changes the password.</Note>)}
                    <Card><div className="flex gap-3"><span className="ichip ichip-red"><ExclamationTriangleIcon className="w-5 h-5" /></span><div><h2 className="m-0 text-[15px] font-bold">If it is lost</h2><p className="m-0 mt-1 text-[13px] leading-relaxed" style={soft}>Nobody can open the backups made with it, not even the maker of the system. As long as the system works, the list of passwords helps. Otherwise set a new one at once and make a new backup.</p></div></div></Card>
                </div>
                <div className="space-y-4">
                    <Card title="Who keeps it">
                        <Rows>{d.keepers.map((k) => <div key={k.user_id} className="flex items-start gap-3 py-2.5"><span className="ichip ichip-blue"><KeyIcon className="w-5 h-5" /></span><div className="flex-1 min-w-0"><p className="m-0 text-sm font-semibold">{k.name}</p><p className="m-0 text-[12.5px]" style={soft}>{[k.roles.join(', '), k.where_kept].filter(Boolean).join('. ')}</p><div className="flex gap-4">{(d.admin || k.user_id === d.me) && <TextLink onClick={() => where(k)}>Where it is kept</TextLink>}{d.admin && d.keepers.length > 1 && <TextLink onClick={() => drop(k)}>Take off</TextLink>}</div></div><span className={`delta flex-shrink-0 ${k.has_it ? (k.due ? 'delta-warn' : 'delta-up') : 'delta-warn'}`}>{k.has_it ? (k.due ? 'Asked again' : 'Has it') : 'Not proved yet'}</span></div>)}</Rows>
                        {!d.keepers.length && <p className="m-0 text-sm" style={soft}>The person who sets the password keeps it. Then choose a Director as the second one.</p>}
                        {d.need_director && d.keepers.length > 0 && <Note tone="warn" className="mt-3">Choose a Director as well, so that not only one person knows it.</Note>}
                        {d.admin && d.keepers.length > 0 && d.can_keep.length > 0 && <div className="flex gap-2 mt-3 items-end"><div className="flex-1"><Field id="bk-add" label="Who else keeps it?"><select id="bk-add" className="input" value={adding} onChange={(e) => setAdding(e.target.value)}><option value="">Choose…</option>{d.can_keep.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.roles})</option>)}</select></Field></div><button type="button" className="btn-secondary" disabled={!adding || busy} onClick={async () => { if (await run(() => backupsAPI.keeper({ user_id: Number(adding) }))) setAdding(''); }}>Choose</button></div>}
                    </Card>
                    {d.i_keep && d.sheets.length > 0 && (
                        <Card title="List of passwords (Excel)">
                            <p className="m-0 text-[13px] leading-relaxed" style={soft}>Every backup with its password. It is archived again each time a backup is made. Only those who keep the password can open it, and the others are told.</p>
                            <Note tone="warn" className="my-3">Keep it outside the system, and never in the same place as the backups. Whoever has both can read everything.</Note>
                            <form data-no-review onSubmit={(e) => { e.preventDefault(); sheet(); }} className="space-y-3"><Field id="bk-own" label="Your own sign-in password"><input id="bk-own" type="password" className="input" autoComplete="current-password" required value={f.own} onChange={set('own')} /></Field>
                                <button type="submit" className="btn-primary w-full" disabled={busy || !f.own}>Download the newest list</button></form>
                            {mine?.sheet_at && <p className="m-0 mt-2 text-[13px]" style={soft}>You downloaded it on {dayLong(mine.sheet_at)}.{mine.sheet_old ? ' The password has changed since, so take the new one.' : ''}</p>}
                            <TextLink onClick={() => setListed(!listed)}>{listed ? 'Hide the archive' : `Archive (${d.sheets.length})`}</TextLink>
                            {listed && <Rows>{d.sheets.map((x) => <Row key={x.id} left={dayShort(x.made_at)} sub={x.no ? `Made with backup ${x.no}` : `Made with password number ${x.password_no}`} right={<TextLink onClick={() => (f.own ? sheet(x.id) : s.setError('Type your own sign-in password first.'))}>Download</TextLink>} />)}</Rows>}
                        </Card>
                    )}
                    <p className="m-0 text-[13px] leading-relaxed" style={soft}>The system stores the password locked, so that it can lock each new backup. It is never in a backup and never in an email.</p>
                </div>
            </div>
        </div>
    );
};

export const PutBackInfoPage = () => {
    const s = useBackups(); const d = s.d; const [f, setF] = useState(null); const [done, setDone] = useState(null);
    const save = async (e) => { e.preventDefault(); try { await statisticsAPI.noteBackup({ kind: 'RESTORED', ...f }); setF(null); setDone('The test is noted.'); await s.load(); } catch (x) { s.setError(getErrorMessage(x)); } };
    return (
        <div>
            <PageHeader title="Backups" subtitle="How to put one back, and the yearly test" />
            <Tabs /><Problem s={s} /><Done text={done} onClose={() => setDone(null)} />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <Card title="Only into a new, empty system">
                    <p className="m-0 text-[13px] leading-relaxed" style={soft}>A backup is never put over records that are in use, so nothing can be wiped by mistake. This system is in use, so it cannot be done here.</p>
                    <ol className="my-3 pl-5 list-decimal text-sm space-y-2"><li>Set up a new, empty system, online or on a computer. It needs a database and a file store of its own. The guide (docs/BACKUPS_GUIDE.md) shows each step.</li><li>Give that server a key of your own: the setting PUT_BACK_KEY.</li><li>Open its page <b>/put-back</b>, choose the backup file and type the backup password.</li><li>The system checks every file, puts everything back, works out the figures again and compares them. If one differs, nothing is kept.</li></ol>
                    <Rows><Row left="The yearly test" sub="A copy to look at. It sends no email at all, does no nightly work, and can be thrown away afterwards" /><Row left="Real use" sub="Everyone gets an email to set a new password. Roles stay as they were" /></Rows>
                </Card>
                <Card title="The yearly test">
                    {!d ? <Wait /> : <>
                        <p className="m-0 text-sm"><b>{d.test ? `Last done on ${dayLong(`${d.test.happened_on}T12:00:00Z`)}` : 'Not done yet'}</b></p>{d.test && <p className="m-0 mt-1 text-[13px]" style={soft}>{d.test.note}</p>}
                        <p className="m-0 mt-2 text-[13px] leading-relaxed" style={soft}>Once a year, put a backup into an empty system and look whether all figures agree. Then note it here. After a year without a test it appears under Figures to look at.</p>
                        {d.admin && !f && <button type="button" className="btn-secondary mt-3" onClick={() => setF({ happened_on: '', note: '' })}>Note a test</button>}
                        {f && <form data-no-review onSubmit={save} className="mt-3 space-y-3"><Field id="bk-d" label="Day of the test"><input id="bk-d" type="date" required className="input" value={f.happened_on} onChange={(e) => setF({ ...f, happened_on: e.target.value })} /></Field><Field id="bk-n" label="Which backup, and did all figures agree?"><input id="bk-n" required minLength={5} maxLength={500} className="input" value={f.note} placeholder="Backup 12: all figures and files agree" onChange={(e) => setF({ ...f, note: e.target.value })} /></Field><div className="flex gap-2"><button type="submit" className="btn-primary">Save</button><button type="button" className="btn-secondary" onClick={() => setF(null)}>Cancel</button></div></form>}
                    </>}
                </Card>
            </div>
        </div>
    );
};
