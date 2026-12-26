// ============================================================
// THE COMPANY'S OWN MEETINGS — shared pieces (v1.101.0)
// Days in words, "how often" choices, opening a meeting's documents,
// and the small rows and cards used by every page in this folder.
// ============================================================

import { ChevronRightIcon } from '@heroicons/react/24/outline';
import { Link } from 'react-router-dom';
import { meetingsAPI } from '../../../api/endpoints';
import { renderGovernanceDocument } from '../../../utils/governanceTemplates';
import { meetingAgendaTemplate, meetingMinutesTemplate, previewDocument } from '../../../utils/exportUtils';
import { withDocIdentity } from '../../../utils/docIdentity';
import { blobErrorMessage, viewFile } from '../../../utils/documentViewer';

export const soft = { color: 'var(--cms-text-secondary)' };
export const muted = { color: 'var(--cms-text-muted)' };
export const ink = { color: 'var(--cms-text-primary)' };
export const link = { color: 'var(--cms-primary-text)' };

const at = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`);
const f = (o) => (d) => (d ? at(d).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o }) : '');
export const longDay = f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const plainDay = f({ day: 'numeric', month: 'long', year: 'numeric' });
export const shortDay = f({ day: 'numeric', month: 'short', year: 'numeric' });
export const dayNo = f({ day: 'numeric' });
export const monthShort = f({ month: 'short' });
export const hm = (t) => (t ? String(t).slice(0, 5) : '');
// today in Kampala
export const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
export const inDays = (d) => Math.round((at(d) - at(today())) / 86400000);
export const whenWord = (d) => { const n = inDays(d); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`; };
export const placeOf = (m) => (m.mode === 'VIRTUAL' ? 'Online' : `${m.venue || 'place to be told'}${m.mode === 'HYBRID' ? ' and online' : ''}`);

// "12:00 where you are", when that differs from Kampala
export const localHint = (d) => (Number.isNaN(d.getTime()) || -d.getTimezoneOffset() === 180 ? null : `${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} where you are.`);
export const startOf = (m) => new Date(`${String(m.meeting_date).slice(0, 10)}T${hm(m.start_time) || '00:00'}:00+03:00`);

export const MODES = [['PHYSICAL', 'In person'], ['VIRTUAL', 'Online'], ['HYBRID', 'Both']];
export const INVITE = { MEMBERS: 'Every member', OFFICERS: 'All officers', DIRECTORS: 'Every Director', TREASURY_DIRECTORS: 'Treasury and Directors', PROJECT: 'The people of one project', CHOSEN: 'Chosen people' };
export const THERE = { PENDING: 'Not recorded', PRESENT: 'In person', PRESENT_VIRTUAL: 'Online', APOLOGY: 'Apology', ABSENT: 'Absent' };
export const MINUTES = { NONE: ['No minutes', 'badge-yellow'], DRAFT: ['Being written', 'badge-blue'], SIGNING: ['Waiting for signatures', 'badge-purple'], SIGNED: ['Signed', 'badge-green'] };

// ---- how often ------------------------------------------------------
export const OFTEN = [['', 'Only once'], ['WEEK1', 'Every week'], ['WEEK2', 'Every 2 weeks'], ['MONTH1', 'Every month'], ['MONTH3', 'Every quarter'], ['MONTH6', 'Every half year'], ['MONTH12', 'Every year'], ['OTHER', 'Another period']];
export const ruleFrom = (o) => {
    if (!o.often) return null;
    const m = /^(DAY|WEEK|MONTH)(\d+)$/.exec(o.often);
    const unit = m ? m[1] : o.unit || 'WEEK';
    return { unit, every: m ? Number(m[2]) : Number(o.every || 0), pattern: unit === 'MONTH' ? o.pattern || 'NTH_WEEKDAY' : 'SAME' };
};
export const oftenFrom = (r) => {
    if (!r) return { often: '', unit: 'WEEK', every: 6, pattern: 'NTH_WEEKDAY' };
    const key = `${r.unit}${r.every}`;
    return { often: OFTEN.some(([k]) => k === key) ? key : 'OTHER', unit: r.unit, every: r.every, pattern: r.pattern || 'SAME' };
};
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const patternChoices = (day, lastWorkday) => {
    if (!day) return [['NTH_WEEKDAY', 'Same weekday of the month'], ['SAME', 'Same day of the month'], ['LAST_WORKDAY', 'Last working day']];
    const d = at(day); const n = Math.floor((d.getUTCDate() - 1) / 7) + 1;
    return [['NTH_WEEKDAY', `The ${n > 4 ? 'last' : ['first', 'second', 'third', 'fourth'][n - 1]} ${WD[d.getUTCDay()]}`], ['SAME', `Day ${d.getUTCDate()} of the month`], ...(lastWorkday ? [['LAST_WORKDAY', 'The last working day']] : [])];
};
export const OftenFields = ({ value, onChange, day = null, lastWorkday = true, once = 'Only once', label = 'How often' }) => {
    const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
    const rule = ruleFrom(value);
    return (
        <div className="space-y-3">
            <div><label className="label" htmlFor="often">{label}</label>
                <select id="often" className="input" value={value.often} onChange={set('often')}>{OFTEN.map(([k, l]) => <option key={k} value={k}>{k ? l : once}</option>)}</select></div>
            {value.often === 'OTHER' && (
                <div className="grid grid-cols-2 gap-3">
                    <div><label className="label" htmlFor="every">Every</label><input id="every" type="number" min="1" inputMode="numeric" className="input" value={value.every} onChange={set('every')} /></div>
                    <div><label className="label" htmlFor="unit">Period</label><select id="unit" className="input" value={value.unit} onChange={set('unit')}><option value="DAY">days</option><option value="WEEK">weeks</option><option value="MONTH">months</option></select></div>
                </div>
            )}
            {rule && rule.unit === 'MONTH' && (
                <div><label className="label" htmlFor="pattern">On which day</label><select id="pattern" className="input" value={value.pattern} onChange={set('pattern')}>{patternChoices(day, lastWorkday).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            )}
        </div>
    );
};

// ---- frames ---------------------------------------------------------
export const Card = ({ title, right = null, children, className = '' }) => (
    <section className={`card ${className}`}>
        {(title || right) && <div className="flex items-center justify-between gap-3 mb-2"><h2 className="m-0 text-[15px] md:text-base font-extrabold md:font-semibold" style={ink}>{title}</h2>{right}</div>}
        {children}
    </section>
);
export const Rows = ({ children }) => <div className="[&>*+*]:border-t [&>*]:border-[color:var(--cms-border)]">{children}</div>;
export const Row = ({ left, sub, right }) => (
    <div className="flex items-center gap-3 py-2.5 min-h-[44px]">
        <div className="flex-1 min-w-0"><p className="m-0 text-sm font-semibold break-words" style={ink}>{left}</p>{sub && <p className="m-0 text-[12.5px] leading-snug" style={soft}>{sub}</p>}</div>
        {right}
    </div>
);
export const TextLink = ({ to, onClick, children, ...p }) => (to
    ? <Link to={to} className="text-[13px] font-bold whitespace-nowrap py-2" style={link} {...p}>{children}</Link>
    : <button type="button" onClick={onClick} className="text-[13px] font-bold whitespace-nowrap py-2 bg-transparent border-0" style={link} {...p}>{children}</button>);
export const Note = ({ tone = 'blue', children, className = '' }) => {
    const c = { blue: ['--cms-primary-soft', '--cms-primary-text'], warn: ['--cms-warn-soft', '--cms-warn'], ok: ['--cms-ok-soft', '--cms-positive'], red: ['--cms-danger-soft', '--cms-negative'] }[tone];
    return <p className={`m-0 rounded-2xl px-3.5 py-3 text-[13px] leading-relaxed ${className}`} style={{ background: `var(${c[0]})`, color: `var(${c[1]})` }}>{children}</p>;
};
export const DayTile = ({ date }) => (
    <span className="flex-shrink-0 w-12 rounded-xl py-1.5 text-center" style={{ background: 'var(--cms-surface-2)', border: '1px solid var(--cms-border)' }}>
        <b className="num block text-lg leading-tight" style={ink}>{dayNo(date)}</b><span className="block text-[11px]" style={soft}>{monthShort(date)}</span>
    </span>
);
export const Chevron = () => <ChevronRightIcon className="w-4 h-4 flex-shrink-0" style={muted} />;
export const Seg = ({ value, options, onChange, label }) => (
    <div className="seg" role="group" aria-label={label}>{options.map(([k, l]) => <button key={k} type="button" className={value === k ? 'on' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>
);
export const Done = ({ text, onClose }) => (text ? <p className="mb-3 text-sm rounded-xl px-3.5 py-2.5 flex justify-between gap-3" role="status" style={{ background: 'var(--cms-ok-soft)', color: 'var(--cms-positive)' }}><span>{text}</span><button type="button" onClick={onClose} aria-label="Close" className="font-bold">×</button></p> : null);

// ---- a meeting's documents ------------------------------------------
const render = (type, data) => (data.doc_kind ? renderGovernanceDocument(data) : type === 'MEETING_AGENDA' ? meetingAgendaTemplate(data) : meetingMinutesTemplate(data));
// Opens one for anybody who may read the meeting (no other right needed)
export const openMeetingDocument = async (meetingId, doc) => {
    let blob;
    try { blob = (await meetingsAPI.openDocument(meetingId, doc.id)).data; } catch (err) { throw new Error(await blobErrorMessage(err, 'The document could not be opened.')); }
    if (blob.type !== 'application/json') {
        if (viewFile(blob, { title: doc.title, fileName: doc.file_name || doc.title })) return;
        const url = URL.createObjectURL(blob); window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60000);
        return;
    }
    const d = JSON.parse(await blob.text()).data;
    previewDocument(withDocIdentity({ reference: d.reference_code, publicId: d.public_id }, () => render(d.document_type, d.template_data)), d.title);
};
// The agenda or minutes as they are now, before they are a document
export const openPaper = async (meetingId, kind, title) => {
    const d = (await meetingsAPI.getPaper(meetingId, kind)).data.data;
    previewDocument(renderGovernanceDocument(d.template_data), title);
};
export const docState = (d) => {
    if (d.source === 'UPLOADED') return ['Paper', 'badge-gray'];
    if (d.document_type === 'MEETING_AGENDA') return ['Agenda', 'badge-blue'];
    if (d.document_type === 'MEETING_MINUTES') return ['FINAL', 'ARCHIVED'].includes(d.status) ? ['Signed', 'badge-green'] : d.signatures_needed ? [`${d.signatures_given} of ${d.signatures_needed} signed`, 'badge-purple'] : ['Not signed', 'badge-yellow'];
    return ['FINAL', 'ARCHIVED'].includes(d.status) ? ['Final', 'badge-green'] : ['Draft', 'badge-gray'];
};
