// ============================================================
// DOCUMENTATION OF A PROJECT, CAPITAL GOAL OR INVESTMENT (v1.98.2)
// One template for all kinds: the server (lifecycleReportService.js)
// sends facts, figures, sections and checks in the same shape, and a
// filed one is printed from its own snapshot, exactly as it was.
// ============================================================
import { docKit } from './exportUtils';

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NUMERIC = ['money', 'num', 'pct'];
const amount = (v) => Number(v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cell = (v, type, fmt) => {
    if (v === null || v === undefined || v === '') return '';
    if (type === 'date') return fmt.date(v);
    if (type === 'time') { const d = new Date(v); return `${fmt.date(v)} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; }
    if (type === 'money') return amount(v);
    if (type === 'pct') return `${Number(v).toLocaleString('en-GB', { maximumFractionDigits: 2 })}%`;
    if (type === 'num') return Number(v).toLocaleString('en-GB');
    return esc(v);
};

const css = `
    .lc-stage { display:inline-block; font-size:10px; font-weight:800; letter-spacing:.8px; text-transform:uppercase; padding:4px 10px; border-radius:999px; margin-bottom:10px; }
    .lc-final { background:#1e3a5f; color:#fff; } .lc-now { background:#e2e8f0; color:#334155; }
    .lc-end { border-left:4px solid #1e3a5f; background:#f8fafc; padding:10px 14px; margin-bottom:20px; font-size:12px; line-height:1.55; }
    .lc-figs { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:24px; }
    .lc-fig { border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; page-break-inside:avoid; break-inside:avoid; }
    .lc-fig b { display:block; font-size:14px; margin-top:3px; color:#0f172a; } .lc-fig b.good { color:#15803d; } .lc-fig b.bad { color:#b91c1c; }
    .lc-fig span { font-size:10px; color:#475569; }
    .lc-wide table { font-size:10px; } .lc-wide td, .lc-wide th { padding:5px 6px; word-break:normal; overflow-wrap:break-word; }
    .lc-note { font-size:10.5px; color:#475569; margin:0 0 8px; white-space:pre-line; } .lc-empty { font-size:11px; color:#64748b; }
    .lc-sec tr { page-break-inside:avoid; break-inside:avoid; } .lc-sec .section-title { page-break-after:avoid; break-after:avoid; }
    .lc-sign { page-break-inside:avoid; break-inside:avoid; position:relative; }
    td.r, th.r { text-align:right; } td.r { white-space:nowrap; }
`;

const table = (s, fmt) => {
    if (!s.rows.length) return `<p class="lc-empty">${esc(s.empty || 'Nothing recorded.')}</p>`;
    const r = (c) => (NUMERIC.includes(c.type) ? ' class="r"' : '');
    let total = '';
    if (s.total) {
        const cells = s.columns.map(() => '');
        cells[0] = esc(s.total[0]);
        const at = s.totalAt || [s.columns.length - 1];
        at.forEach((i, n) => { cells[i] = cell(s.total[n + 1], s.columns[i].type, fmt); });
        // the label takes the free columns up to the first figure
        total = `<tr class="total-row"><td colspan="${at[0]}">${cells[0]}</td>${s.columns.slice(at[0]).map((c, i) => `<td${r(c)}>${cells[at[0] + i]}</td>`).join('')}</tr>`;
    }
    return `<table><thead><tr>${s.columns.map((c) => `<th${r(c)}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>
        ${s.rows.map((row) => `<tr>${row.map((v, i) => `<td${r(s.columns[i])}>${cell(v, s.columns[i].type, fmt)}</td>`).join('')}</tr>`).join('')}${total}</tbody></table>`;
};

export const lifecycleReportTemplate = (d) => {
    const { fmt } = docKit;
    const final = d.stage === 'FINAL';
    const title = `${d.kind_label} documentation`;
    const cur = d.currency || '';
    const ending = d.ended ? `<div class="lc-end"><strong>${esc(d.status_label)} on ${fmt.date(d.ended_on)}</strong>${d.ended_by ? `, recorded by ${esc(d.ended_by)}` : ''}.${d.end_reason ? `<br>${esc(d.end_reason)}` : ''}</div>` : '';
    const facts = [['Status', d.status_label], ...d.facts].filter(([, v]) => v !== null && v !== undefined && v !== '');
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(title)} — ${esc(d.name)}</title><style>${docKit.getBaseStyles()}${css}</style></head><body><div class="page">
        ${docKit.letterhead(title, d.document_reference || d.reference, d.prepared_at)}
        <span class="lc-stage ${final ? 'lc-final' : 'lc-now'}">${final ? 'Final documentation' : d.stage === 'COPY' ? 'Copy kept on the way' : 'As it stands now'}</span>
        <div class="doc-title">${esc(d.name)}</div>
        <div class="doc-subtitle">${esc(d.kind_label)} ${esc(d.reference)}. Prepared on ${fmt.date(d.prepared_at)} from the records of ${esc(docKit.companyName())}${cur ? `; amounts in ${esc(cur)} unless another currency is named` : ''}.</div>
        ${d.note ? `<p class="lc-note">Note: ${esc(d.note)}</p>` : ''}${ending}
        ${d.description ? `<div class="section"><div class="section-title">What it is</div><p style="font-size:12px;line-height:1.6;white-space:pre-line">${esc(d.description)}</p></div>` : ''}
        <div class="lc-figs">${d.figures.map((f) => `<div class="lc-fig"><span>${esc(f.label)}</span><b class="${f.tone || ''}">${f.type === 'money' ? `${esc(cur)} ` : ''}${cell(f.value, f.type, fmt)}</b></div>`).join('')}</div>
        <div class="section"><div class="section-title">Details</div><div class="meta-box cols-3">${facts.map(([l, v, t]) => `<div class="meta-item"><div class="meta-label">${esc(l)}</div><div class="meta-value">${cell(v, t || 'text', fmt)}</div></div>`).join('')}</div></div>
        ${d.sections.map((s) => `<div class="section lc-sec${s.columns.length > 5 ? ' lc-wide' : ''}"><div class="section-title">${esc(s.title)}</div>${s.note ? `<p class="lc-note">${esc(s.note)}</p>` : ''}${table(s, fmt)}</div>`).join('')}
        ${d.checks.length ? `<div class="section lc-sec"><div class="section-title">Do the figures agree?</div><table><thead><tr><th>Check</th><th class="r">Kept figure</th><th class="r">Worked out again</th><th>Result</th></tr></thead><tbody>
            ${d.checks.map((c) => `<tr><td>${esc(c.label)}</td><td class="r">${amount(c.kept)}</td><td class="r">${amount(c.worked_out)}</td><td><span class="badge ${c.ok ? 'badge-green' : 'badge-red'}">${c.ok ? 'They agree' : 'They differ'}</span></td></tr>`).join('')}</tbody></table></div>` : ''}
        ${final ? `<div class="section lc-sec lc-sign"><div class="section-title">Signature</div><p class="lc-note">${(d.signatures || []).some((s) => s.status === 'SIGNED') ? 'Signed' : 'To be signed'} by a Director of ${esc(docKit.companyName())} as the final documentation of this ${esc(d.kind_label.toLowerCase())}.</p>
            ${docKit.signatureBlock(d, 'Director', esc(((d.signatures || []).find((s) => s.role_name === 'Director') || {}).signer_name || ''), 'Director')}${docKit.stampOverlay(d)}</div>` : ''}
        ${docKit.footer()}</div></body></html>`;
};
