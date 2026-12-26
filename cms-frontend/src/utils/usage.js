// ============================================================
// SYSTEM USE, TOTALS ONLY (v1.100.0)
// Tells the server once a month per browser that a part of the system
// was opened, and that a form was started or sent. Never a page, a time
// or what was typed. Nothing waits for it and nothing breaks without it.
// ============================================================
import { usageAPI } from '../api/endpoints';

const PARTS = [
    [/^\/($|home)/, 'home'], [/^\/capital-goals/, 'goals'], [/^\/standing/, 'standing'], [/^\/documents/, 'documents'], [/^\/meetings/, 'meetings'], [/^\/requisitions/, 'requests'],
    [/^\/(accounts|transactions|transfers)/, 'money'], [/^\/(investments|mmf|projects)/, 'investments'], [/^\/statistics/, 'statistics'], [/^\/reports/, 'reports'], [/^\/tax/, 'tax'],
];
const sent = new Set();
const month = () => new Date().toISOString().slice(0, 7);
export const seePart = (path, userId) => {
    const part = PARTS.find(([re]) => re.test(path))?.[1];
    if (!part || !userId) return;
    const key = `${month()}:${userId}:${part}`;
    if (sent.has(key)) return;
    sent.add(key);
    try { const old = JSON.parse(localStorage.getItem('cms-usage') || '[]').filter((k) => k.startsWith(month())); if (old.includes(key)) return; localStorage.setItem('cms-usage', JSON.stringify([...old, key])); } catch { /* storage not allowed */ }
    usageAPI.send({ part }).catch(() => {});
};
const begun = {};
export const taskStarted = (task) => { if (begun[task] && Date.now() - begun[task] < 3000) return; begun[task] = Date.now(); usageAPI.send({ task, step: 'start' }).catch(() => {}); };
const taskFinished = (task) => { const s = begun[task] ? Math.min(86400, Math.round((Date.now() - begun[task]) / 1000)) : 0; delete begun[task]; usageAPI.send({ task, step: 'finish', seconds: s }).catch(() => {}); };
window.addEventListener('cms:task-finished', (e) => taskFinished(e.detail)); // from api/axios.js
