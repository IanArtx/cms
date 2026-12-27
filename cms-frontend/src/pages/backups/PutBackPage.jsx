// ============================================================
// PUT A BACKUP BACK (v1.102.0) — /put-back, without signing in
// Works only on a new, empty system, with the key its server was given
// (PUT_BACK_KEY). The file is sent in parts of 8 MB, so a slow line does
// not stop it.
// ============================================================
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { getErrorMessage } from '../../utils/helpers';
import { Card, Field, Note, Row, Rows, Seg, Steps, dayLong, size, soft } from './kit';

const API = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';
const PART = 8 * 1024 * 1024;

const Report = ({ r }) => (
    <div className="overflow-x-auto"><table className="stat-table"><thead><tr><th className="text-left">Figure</th><th className="text-right">In the backup</th><th className="text-right">Put back</th></tr></thead>
        <tbody>{r.figures.map((f) => <tr key={f.label}><th>{f.label}<span className={`delta block w-max mt-1 ${f.same ? 'delta-up' : 'delta-down'}`}>{f.same ? 'Agrees' : 'Differs'}</span></th><td className="text-right">{f.backup}</td><td className="text-right">{f.here}</td></tr>)}</tbody></table></div>
);
const PutBackPage = () => {
    const [st, setSt] = useState(null); const [key, setKey] = useState(''); const [ok, setOk] = useState(false); const [p, setP] = useState(null); const [error, setError] = useState(null); const [note, setNote] = useState(null);
    const [purpose, setPurpose] = useState('TEST'); const [file, setFile] = useState(null); const [pw, setPw] = useState(''); const [sent, setSent] = useState(null); const [busy, setBusy] = useState(false);
    const [who, setWho] = useState(''); const [np, setNp] = useState(''); const [mail, setMail] = useState(null);
    const call = useCallback((method, path, data, o = {}) => axios({ method, url: `${API}/put-back${path}`, data, ...o, headers: { 'X-Put-Back-Key': key, ...(o.headers || {}) } }).then((r) => r.data), [key]);
    useEffect(() => { axios.get(`${API}/put-back/status`).then((r) => setSt(r.data.data)).catch((e) => setError(getErrorMessage(e))); }, []);
    const look = useCallback(() => call('get', '/progress').then((r) => { setP(r.data); return r.data; }), [call]);
    const enter = async (e) => { e.preventDefault(); setError(null); setBusy(true); try { const d = await look(); setOk(true); if (d.admins[0]) setWho(String(d.admins[0].id)); } catch (x) { setError(getErrorMessage(x)); } finally { setBusy(false); } };
    const working = !!(p?.run && !p.run.done && !p.run.error);
    useEffect(() => { if (!ok || !working) return undefined; const t = setInterval(() => look().then((d) => { if (d.admins[0]) setWho((w) => w || String(d.admins[0].id)); }).catch(() => {}), 1500); return () => clearInterval(t); }, [ok, working, look]);
    const start = async (e) => {
        e.preventDefault(); setBusy(true); setError(null); setP((x) => ({ ...x, run: null }));
        try {
            let at = 0; let wrong = 0;
            while (at < file.size) {
                setSent(at);
                try {
                    const r = await call('post', `/file?at=${at}&size=${file.size}`, file.slice(at, at + PART), { headers: { 'Content-Type': 'application/octet-stream' }, timeout: 300000 }); // eslint-disable-line no-await-in-loop
                    if (r.data.have === at) throw new Error('The server took nothing.');
                    at = r.data.have; wrong = 0;
                } catch (x) { wrong += 1; if (x.response || wrong > 5) throw x; await new Promise((done) => { setTimeout(done, 3000); }); } // eslint-disable-line no-await-in-loop, no-loop-func
            }
            setSent(null); await call('post', '', { password: pw, purpose }); setPw(''); await look();
        } catch (x) { setError(getErrorMessage(x)); setSent(null); } finally { setBusy(false); }
    };
    const setAdmin = async (e) => { e.preventDefault(); setBusy(true); setError(null); try { const r = await call('post', '/admin-password', { user_id: Number(who), password: np }); setNote(r.message); setNp(''); } catch (x) { setError(getErrorMessage(x)); } finally { setBusy(false); } };
    const open = async () => { setBusy(true); setError(null); try { const r = await call('post', '/open'); setMail(r.data); } catch (x) { setError(getErrorMessage(x)); } finally { setBusy(false); } };
    const r = p?.run?.result; const agree = r ? r.figures.filter((f) => f.same).length : 0; const real = r?.purpose === 'REAL';
    return (
        <div className="min-h-screen" style={{ background: 'var(--cms-bg)', color: 'var(--cms-text-primary)' }}>
            <div className="page-banner px-4 md:px-7 pt-6 pb-6"><div className="max-w-3xl mx-auto"><h1 className="text-xl sm:text-2xl font-bold text-white m-0">{r?.kept ? `Backup ${r.backup.no} is checked` : 'Put a backup back'}</h1><p className="mt-1 mb-0 text-sm text-blue-50/90">{r?.kept ? 'Figures in the backup against the figures put back' : 'Only into a new, empty system'}</p></div></div>
            <main className="max-w-3xl mx-auto p-4 md:p-6 space-y-4">
                {error && <Note tone="red">{error}</Note>}{note && <Note tone="ok">{note}</Note>}
                {!st ? !error && <p style={soft}>Loading…</p> : !ok ? (
                    <>
                        <Card title={st.copy ? `Backup ${st.copy.backup_no} was put back here` : st.empty ? 'This system is empty' : 'This cannot be done here'}><p className="m-0 text-[13px] leading-relaxed" style={soft}>{st.copy ? 'Type the key to see the result again.' : st.empty ? 'A backup is never put over records that are in use, so nothing can be wiped by mistake.' : st.why}</p></Card>
                        {(st.empty || st.copy) && !st.key_set && <Note tone="warn">This server has no key yet. Give it one: the setting PUT_BACK_KEY, at least 16 characters, in Render under Environment or in the file cms/.env. Then restart it and open this page again.</Note>}
                        {(st.empty || st.copy) && st.key_set && <Card><form onSubmit={enter} className="space-y-3"><Field id="pb-key" label="The key of this server (PUT_BACK_KEY)"><input id="pb-key" type="password" className="input" required autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></Field><button type="submit" className="btn-primary" disabled={busy}>Go on</button></form></Card>}
                        <Link to="/login" className="text-sm font-bold" style={{ color: 'var(--cms-primary-text)' }}>To the sign-in page</Link>
                    </>
                ) : r?.kept ? (
                    <>
                        <Card title={r.whole === false ? `All ${agree} figures agree, the uploaded files are missing` : `All ${agree} figures and all ${r.files.toLocaleString('en-GB')} files agree`}><p className="m-0 mb-2 text-[13px]" style={soft}>{r.backup.company}, records from {dayLong(`${r.backup.from}T12:00:00Z`)} to {dayLong(`${r.backup.to}T12:00:00Z`)}. {r.records.toLocaleString('en-GB')} records in {r.tables} tables were read again and are the same.</p><Report r={r} /><button type="button" className="btn-secondary mt-3 print:hidden" onClick={() => window.print()}>Print this report</button></Card>
                        {r.warnings.length > 0 && <Card title="Please note"><ul className="m-0 pl-5 list-disc text-[13px] space-y-1" style={soft}>{r.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Card>}
                        <Card title={real ? 'Before you let everyone in' : 'To look at the copy'}><form onSubmit={setAdmin} className="space-y-3"><p className="m-0 text-[13px]" style={soft}>{real ? 'Passwords are not in a backup. Set one for an Admin, sign in and look around.' : 'This is a test copy. It sends no email and does no nightly work. Set a password for an Admin to sign in. Afterwards, note the test in the real system under Backups › Put a backup back.'}</p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Field id="pb-who" label="Admin"><select id="pb-who" className="input" value={who} onChange={(e) => setWho(e.target.value)}>{p.admins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field><Field id="pb-np" label="New sign-in password"><input id="pb-np" type="password" className="input" required minLength={8} autoComplete="new-password" value={np} onChange={(e) => setNp(e.target.value)} /></Field></div>
                            <div className="flex gap-2 flex-wrap"><button type="submit" className="btn-primary" disabled={busy || !who}>Set the password</button><Link to="/login" className="btn-secondary">Sign in</Link></div></form></Card>
                        {real && <Card title="Let everyone back in"><Rows><Row left="Send the emails" sub="Each person gets an email to set a new password within 7 days. Roles stay as they were. From then on the system works as usual" /><Row left="Afterwards" sub="Under Backups, connect the places again and set the backup password. Connections are not in a backup" /></Rows>
                            {mail && <Note tone={mail.failed.length ? 'warn' : 'ok'} className="my-3">{mail.sent} of {mail.people} emails were sent.{mail.failed.length ? ` Not sent: ${mail.failed.join(', ')}. Check the email settings of the server and try again.` : ''}</Note>}
                            <button type="button" className="btn-primary mt-2" disabled={busy} onClick={open}>{p.opened_at || mail ? 'Send again to those who have no password yet' : 'Send the emails'}</button></Card>}
                    </>
                ) : working ? <Card title="The backup is being put back"><Steps steps={p.steps} at={p.run.step} count={p.run.count} /><p className="m-0 mt-2 text-[13px]" style={soft}>Leave the server running. This page may be closed and opened again.</p></Card> : (
                    <>
                        {p?.run?.error && <Card title="Nothing was kept"><p className="m-0 text-sm" style={{ color: 'var(--cms-negative)' }}>{p.run.error}</p><p className="m-0 mt-1 text-[13px]" style={soft}>This system is empty again. Try again, or take another backup.</p>{r && <div className="mt-3"><Report r={r} /></div>}</Card>}
                        <form onSubmit={start} className="space-y-4">
                            <Card title="What is it for?"><Seg label="What is it for" value={purpose} onChange={setPurpose} options={[['TEST', 'The yearly test'], ['REAL', 'Real use']]} /><p className="m-0 mt-3 text-[13px] leading-relaxed" style={soft}>{purpose === 'TEST' ? 'A copy to look at. It sends no email at all, does no nightly work, and can be thrown away afterwards.' : "This becomes the company's system. At the end you send everyone an email to set a new password."}</p></Card>
                            <Card><div className="space-y-3"><Field id="pb-file" label="Backup file" hint="As it is, for example EX-Backup-0012 … .zip, not the file inside it. A file “records only” brings back all records, but not the uploaded files."><input id="pb-file" type="file" accept=".zip" required className="input" onChange={(e) => setFile(e.target.files[0] || null)} /></Field>
                                <Field id="pb-pw" label="Backup password" hint="The number of the password is in the file READ ME FIRST and in the list of passwords."><input id="pb-pw" type="password" className="input" required autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></Field></div></Card>
                            <Card title="What the system does"><ol className="m-0 pl-5 list-decimal text-sm space-y-1">{(p?.steps || []).map((x) => <li key={x}>{x}</li>)}</ol></Card>
                            {sent !== null && <Note>Sending the file: {size(sent)} of {size(file.size)}</Note>}
                            <button type="submit" className="btn-primary" disabled={busy || !file}>{busy ? 'Please wait…' : 'Put it back'}</button>
                        </form>
                    </>
                )}
            </main>
        </div>
    );
};
export default PutBackPage;
