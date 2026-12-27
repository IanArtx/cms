// ============================================================
// BACKUPS (v1.102.0) — /backups and /backups/:id
// A complete, locked copy of the company, kept outside the system.
// Admin and Directors.
// ============================================================
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDownTrayIcon, ChevronDownIcon, FolderIcon, LockClosedIcon, ShieldCheckIcon } from '@heroicons/react/24/outline';
import { backupsAPI } from '../../api/endpoints';
import PageHeader from '../../components/common/PageHeader';
import { getErrorMessage } from '../../utils/helpers';
import { blobErrorMessage } from '../../utils/documentViewer';
import { TODO_CHANGED } from '../../hooks/useTodo';
import { BackupState, Card, Done, Field, Note, PlaceIcon, PlaceState, Problem, Row, Rows, STEPS, Steps, Tabs, TextLink, Wait, clock, dayLong, dayShort, dayTime, everyWords, ink, keepWords, many, size, soft, useBackups, useLoad } from './kit';

const MakeOne = ({ d, onClose, onStarted }) => {
    const places = d.places.filter((p) => p.place?.status === 'APPROVED');
    const [pick, setPick] = useState(places.map((p) => p.place.id)); const [why, setWhy] = useState(''); const [error, setError] = useState(null); const [busy, setBusy] = useState(false);
    const go = async (e) => { e.preventDefault(); setBusy(true); setError(null); try { const r = await backupsAPI.start({ why, places: pick }); onStarted(r.data.message); } catch (x) { setError(getErrorMessage(x)); setBusy(false); } };
    return (
        <Card title="Back up now" className="mb-4">
            <form onSubmit={go} data-no-review className="space-y-3">
                {error && <Note tone="red">{error}</Note>}
                <fieldset className="border-0 p-0 m-0"><legend className="label">Send it to</legend>
                    {places.map((p) => <label key={p.kind} className="flex items-center gap-3 py-2 text-sm font-semibold cursor-pointer min-h-[44px]"><input type="checkbox" className="w-5 h-5" checked={pick.includes(p.place.id)} onChange={(e) => setPick(e.target.checked ? [...pick, p.place.id] : pick.filter((x) => x !== p.place.id))} /><span>{p.label}<span className="block text-[12.5px] font-normal" style={soft}>{p.place.account}</span></span></label>)}
                </fieldset>
                <Field id="bk-why" label="Why now? (may stay empty)"><input id="bk-why" className="input" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example: before closing the year" /></Field>
                <div className="flex gap-2 justify-end"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" className="btn-primary" disabled={busy || !pick.length}>Make the backup</button></div>
            </form>
        </Card>
    );
};
const Start = ({ d }) => { // until everything is set up
    const waits = d.places.some((p) => p.place?.status === 'WAITING');
    const list = [['A backup password', d.password?.readable, '/backups/password', 'Set it'], ['A Director who keeps it too', !d.need_director, '/backups/password', 'Choose'], [waits ? 'A place for the backups: waits for a Director' : 'At least one place for the backups', d.approved > 0, '/backups/places', waits ? 'See' : 'Connect']];
    if (list.every(([, ok]) => ok)) return null;
    return <Card title="Before the first backup" className="mb-4"><Rows>{list.map(([t, ok, to, act]) => <Row key={t} left={t} right={ok ? <span className="delta delta-up">Done</span> : d.admin ? <TextLink to={to}>{act}</TextLink> : <span className="delta delta-warn">Open</span>} />)}</Rows>{d.approved === 0 && <p className="m-0 mt-2 text-[13px]" style={soft}>Every company needs at least one place. Nothing is backed up before that.</p>}</Card>;
};
export const BackupsPage = () => {
    const s = useBackups(); const d = s.d; const [making, setMaking] = useState(false); const [done, setDone] = useState(null);
    const ready = d && d.password?.readable && d.approved > 0; const mine = d?.keepers.find((k) => k.user_id === d.me);
    const last = d?.last;
    return (
        <div>
            <PageHeader title="Backups" subtitle="A complete, locked copy of the company, kept outside the system" actions={d?.admin && ready && !d.running && !making ? <button type="button" className="btn-primary" onClick={() => setMaking(true)}>Back up now</button> : null} />
            <Tabs /><Problem s={s} /><Done text={done} onClose={() => setDone(null)} />
            {!d ? !s.error && <Wait /> : (
                <>
                    {making && <MakeOne d={d} onClose={() => setMaking(false)} onStarted={(m) => { setMaking(false); setDone(m); s.load(); }} />}
                    <Start d={d} />
                    {d.running && <Card title={`Making backup ${d.running.no}`} className="mb-4"><Steps steps={STEPS} at={d.running.step} /><p className="m-0 mt-2 text-[13px]" style={soft}>You may leave this page. You get a message when it is finished.</p></Card>}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-4 mb-4">
                        <div className="tile tile-blue col-span-2 sm:col-span-1"><span className="text-xs" style={soft}>Last backup</span><span className="text-base font-extrabold leading-snug" style={ink}>{last ? dayTime(last.started_at) : 'None yet'}</span><span className="text-xs" style={soft}>{last ? `Number ${last.no}. ${last.status === 'COMPLETE' ? `Arrived in ${last.places.length === 1 ? 'its place' : `all ${last.places.length} places`}` : last.status === 'FAILED' ? 'It failed' : 'Not in every place'}` : 'The first one is made on the next day'}</span></div>
                        <div className="tile tile-teal col-span-2 sm:col-span-1"><span className="text-xs" style={soft}>Next one</span><span className="text-base font-extrabold leading-snug" style={ink}>{dayTime(d.settings.next_at)}</span><span className="text-xs" style={soft}>{ready ? `${everyWords(d.settings)}; ${keepWords(d.settings.keep_last)}` : 'Only once everything above is done'}</span></div>
                        <Link to="/backups/password" className={`tile press ${mine?.due || !d.password ? 'tile-warn' : ''}`}><span className="text-xs" style={soft}>Password</span><span className="text-base font-extrabold leading-snug" style={ink}>{!d.password ? 'Not set' : mine?.due ? 'Prove you know it' : `Number ${d.password.no}`}</span><span className="text-xs" style={soft}>{d.keepers.length ? `Kept by ${d.keepers.map((k) => k.name.split(' ')[0]).join(' and ')}` : 'Nobody keeps it yet'}</span></Link>
                        <Link to="/backups/put-back" className={`tile press ${d.test_due && d.last_complete ? 'tile-warn' : ''}`}><span className="text-xs" style={soft}>Yearly test</span><span className="text-base font-extrabold leading-snug" style={ink}>{d.test ? dayLong(`${d.test.happened_on}T12:00:00Z`) : 'Not done yet'}</span><span className="text-xs" style={soft}>Put one into an empty system</span></Link>
                    </div>
                    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] gap-4 items-start">
                        <Card title="All backups">
                            {!d.backups.length && <p className="m-0 text-sm" style={soft}>None was made yet.</p>}
                            <div className="hidden md:block overflow-x-auto">{d.backups.length > 0 && <table className="stat-table w-full"><thead><tr><th className="text-left">No.</th><th className="text-left">Day</th><th className="text-left">Made</th><th className="text-right">Size</th><th className="text-left">Places</th><th className="text-left">Result</th></tr></thead>
                                <tbody>{d.backups.map((b) => <tr key={b.id}><th><Link to={`/backups/${b.id}`} className="font-bold" style={{ color: 'var(--cms-primary-text)' }}>{b.no}</Link></th><td className="whitespace-nowrap">{dayShort(b.started_at)}</td><td>{b.made_by_name || 'By itself'}</td><td className="text-right whitespace-nowrap">{size(b.size_bytes)}</td><td>{b.places.filter((p) => p.status !== 'FAILED').map((p) => p.label).join(', ') || '–'}</td><td><BackupState b={b} /></td></tr>)}</tbody></table>}</div>
                            <div className="md:hidden -mx-4">{d.backups.map((b) => <Link key={b.id} to={`/backups/${b.id}`} className="list-row"><b className="num w-7">{b.no}</b><span className="flex-1 min-w-0"><span className="block text-sm font-bold">{dayLong(b.started_at)}</span><span className="block text-xs" style={soft}>{[size(b.size_bytes), b.made_by_name && 'made by hand', b.places.length ? many(b.places.length, 'place') : null].filter((x) => x && x !== '–').join(', ')}</span></span><BackupState b={b} /></Link>)}</div>
                        </Card>
                        <Card title="Where they go" right={<TextLink to="/backups/places">All places</TextLink>}>
                            <Rows>{d.places.filter((p) => p.place).map((p) => <Row key={p.kind} left={p.label} sub={p.place.status === 'APPROVED' ? p.place.folder || p.place.account : p.place.status === 'WAITING' ? 'Nothing is sent before the approval' : p.place.last_error || p.place.reason} right={<PlaceState place={p.place} kind={p.kind} />} />)}</Rows>
                            {!d.places.some((p) => p.place) && <p className="m-0 text-sm" style={soft}>No place is connected.</p>}
                        </Card>
                    </div>
                </>
            )}
        </div>
    );
};

const INSIDE = {
    '0 Contents list': ['Number and dates of the backup', 'Records in each table and the figures on that day', 'Check code of each file'],
    '1 Records to put back': ['Every table, as the system reads it'],
    '2 Money': ['Statements and books for each financial year', 'Every account, transaction and transfer', 'Tax, budget, dividends, exchange rates', 'Audit log'],
    '3 Members': ['Register of members', 'One folder for each member: contributions, pledges, shares, savings, side fund, fines, dividends, transactions', 'Savings, side fund, shares, deposits and fines of everyone'],
    '4 Other records': ['Capital goals, investments and projects, loans and grants', 'Requisitions, meetings and events, service fees', 'List of documents, laws, consents, external audit, statistics'],
    '5 Documents': ['By category, then by year, as in Documents', 'Uploaded files as they are', 'Documents made by the system as web pages that open in any browser'],
    '6 Company and settings': ['Company details, roles, permissions, limits and all settings', 'Logo, stamps, photos and signatures'],
};
const Folders = ({ parts }) => {
    const [open, setOpen] = useState('3 Members');
    return <div className="-mx-4 md:-mx-5 -mb-4 md:-mb-5">{parts.map((p) => (
        <div key={p.name} style={{ borderTop: '1px solid var(--cms-border)' }}>
            <button type="button" aria-expanded={open === p.name} onClick={() => setOpen(open === p.name ? null : p.name)} className="w-full min-h-[52px] px-4 md:px-5 flex items-center gap-3 text-left bg-transparent border-0"><FolderIcon className="w-5 h-5 flex-shrink-0" style={{ color: 'var(--cms-primary-text)' }} /><b className="flex-1 text-sm" style={ink}>{p.name}</b><span className="num text-[13px] whitespace-nowrap" style={soft}>{size(p.bytes)}</span><ChevronDownIcon className={`w-4 h-4 transition-transform ${open === p.name ? 'rotate-180' : ''}`} style={soft} /></button>
            {open === p.name && <ul className="m-0 pb-3 pl-[52px] pr-4 list-none text-[13px] space-y-1" style={soft}>{(INSIDE[p.name] || []).map((x) => <li key={x}>{x}</li>)}<li>{many(p.files, 'file')}</li></ul>}
        </div>
    ))}</div>;
};
const whereWords = (p) => (p.status === 'ARRIVED' ? `${dayShort(p.arrived_at)}${p.whole ? '' : '. Records only, because the whole backup is too big for an email'}` : p.status === 'REMOVED' ? 'It was removed later, because only the newest are kept' : `${p.error ? `${p.error.replace(/\.$/, '')}.` : ''}${p.tried_at.length ? ` Tried at ${p.tried_at.map(clock).join(', ')}.` : ''}${p.next_try_at ? ` The next try is at ${clock(p.next_try_at)}.` : ''}`);
export const BackupPage = () => {
    const { id } = useParams(); const navigate = useNavigate();
    const s = useLoad(() => backupsAPI.one(id), [id], (b) => b.status === 'RUNNING'); const all = useBackups(); const b = s.d;
    const [done, setDone] = useState(null); const [busy, setBusy] = useState(null);
    const again = async () => { setBusy('again'); try { const r = await backupsAPI.again(id); setDone(r.data.message); window.dispatchEvent(new Event(TODO_CHANGED)); setTimeout(s.load, 2500); setTimeout(s.load, 8000); } catch (e) { s.setError(getErrorMessage(e)); } finally { setBusy(null); } };
    const get = async () => {
        setBusy('Preparing…');
        try {
            const r = await backupsAPI.file(id, (e) => setBusy(b.size_bytes ? `${Math.round((e.loaded / b.size_bytes) * 100)}%` : size(e.loaded)));
            const url = URL.createObjectURL(r.data); const a = document.createElement('a'); a.href = url; a.download = b.file_name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (e) { s.setError(await blobErrorMessage(e, 'The backup could not be downloaded.')); } finally { setBusy(null); }
    };
    const failed = b?.places.filter((p) => p.status === 'FAILED') || []; const checked = b?.places.length && b.places.every((p) => p.status !== 'FAILED' && p.status !== 'WAITING') && b.places.some((p) => p.checked);
    return (
        <div>
            <PageHeader title={b ? `Backup ${b.no}` : 'Backup'} subtitle={b ? `${dayTime(b.started_at)}. ${b.made_by_name ? `Made by ${b.made_by_name}${b.why ? `: ${b.why}` : ''}` : 'Made by itself'}` : null} showBack backTo="/backups"
                actions={b && b.places.some((p) => p.status === 'ARRIVED' && p.here) ? <button type="button" className="btn-primary flex items-center gap-2" disabled={!!busy} onClick={get}><ArrowDownTrayIcon className="w-4 h-4" />{busy && busy !== 'again' ? busy : 'Download'}</button> : null} />
            <Problem s={s} /><Done text={done} onClose={() => setDone(null)} />
            {!b ? !s.error && <Wait /> : b.status === 'RUNNING' ? <Card title="It is being made"><Steps steps={STEPS} at={b.step} /></Card> : (
                <div className="space-y-4">
                    {b.file_name && <Card><div className="flex gap-3 items-start"><span className="ichip ichip-blue"><LockClosedIcon className="w-5 h-5" /></span><div className="min-w-0"><p className="m-0 text-sm font-bold break-words" style={ink}>{b.file_name}</p><p className="m-0 mt-0.5 text-[13px]" style={soft}>{size(b.size_bytes)}. Locked with password number {b.password_no}.</p></div></div></Card>}
                    {b.error && <Note tone="red">It could not be made: {b.error}. The records in the system are not affected. Make a new one.</Note>}
                    {failed.length > 0 && b.file_name && (
                        <Card title={failed.length === 1 ? `It is missing in ${failed[0].label}` : `It is missing in ${failed.length} places`}>
                            <p className="m-0 text-[13px]" style={soft}>The records in the system are not affected. Only this copy is missing.</p>
                            <ol className="my-3 pl-5 text-sm list-decimal space-y-1"><li>{/full/.test(failed[0].error || '') ? `Make room in ${failed[0].label}, or keep fewer backups.` : /connect/i.test(failed[0].error || '') ? `Connect ${failed[0].label} again.` : 'Look at the reason below.'}</li><li>Then send it again, or make a new backup.</li></ol>
                            {all.d?.admin && <div className="flex gap-2 flex-wrap"><button type="button" className="btn-primary" disabled={!!busy} onClick={again}>Send again</button><button type="button" className="btn-secondary" onClick={() => navigate('/backups/how-often')}>Keep fewer</button><button type="button" className="btn-secondary" onClick={() => navigate('/backups/places')}>Places</button></div>}
                        </Card>
                    )}
                    {b.file_name && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                            <div className="space-y-4"><Card title="What is inside"><p className="m-0 mb-3 text-[13px]" style={soft}>Folders 2 to 4 are Excel files, so people can read them without the system.</p><Folders parts={b.parts || []} /></Card>
                                <Card title="Left out on purpose"><Rows><Row left="Passwords and sign-in codes" sub="After a restore, everyone sets a new password by email" /><Row left="Keys and connections" sub="Google, Microsoft, Dropbox, pCloud and the email service" /></Rows></Card>
                                <Note>Windows cannot open this file by itself. Use the free program 7-Zip and the backup password. The file inside then opens as usual.</Note></div>
                            <div className="space-y-4">
                                <Card title="Where it arrived"><Rows>{b.places.map((p) => <div key={p.id} className="flex items-center gap-3 py-2.5"><PlaceIcon kind={p.kind} /><div className="flex-1 min-w-0"><p className="m-0 text-sm font-semibold" style={ink}>{p.label}</p><p className="m-0 text-[12.5px] break-words" style={soft}>{whereWords(p)}</p></div><span className={`delta flex-shrink-0 ${{ ARRIVED: 'delta-up', FAILED: 'delta-down', WAITING: 'delta-warn', REMOVED: '' }[p.status]}`}>{{ ARRIVED: p.kind === 'EMAIL' ? 'Sent' : 'Arrived', FAILED: 'Not sent', WAITING: 'Waits', REMOVED: 'Removed' }[p.status]}</span></div>)}</Rows>
                                    {checked && <p className="m-0 mt-2 flex gap-2 text-[13px]" style={soft}><ShieldCheckIcon className="w-5 h-5 flex-shrink-0" style={{ color: 'var(--cms-positive)' }} />Each copy was read back and compared with its check code. {b.places.filter((p) => p.kind !== 'EMAIL').length === 1 ? 'It is whole.' : 'All are whole.'}</p>}</Card>
                                <Card title="Figures on that day"><Rows>{b.figures.map((f) => <div key={f.label} className="flex items-center gap-3 py-2 text-sm"><span className="flex-1">{f.label}</span><b className="num text-right">{f.shown}</b></div>)}</Rows></Card>
                                {b.warnings?.length > 0 && <Card title="Please note"><ul className="m-0 pl-5 list-disc text-[13px] space-y-1" style={soft}>{b.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Card>}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
