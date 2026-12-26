// ============================================================
// URA RETURN — PDF (HTML) AND EXCEL (v1.91.0)
// Lays out uraReturnService.build() in the order and wording of URA's
// own Excel return (DT-2002, "(2023)" sheets): Return details,
// Sec B-C, Sec D-E, Sec F, Sec G, Sec H, SCH 1, SCH 2-3, and notes
// that schedules 4–7 do not apply. Every amount sits next to the line
// as URA prints it, so it can be copied straight across.
// ============================================================

const form = require('./uraDt2002Form');

const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (n) => { const v = Math.round(Number(n) || 0); if (v === 0) return '–'; const s = Math.abs(v).toLocaleString('en-US'); return v < 0 ? `(${s})` : s; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const ddmmyyyy = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const pct = (n) => `${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

// The amount lines of one section, with "made up of" text.
const sectionRows = (items, values, madeOf = {}, lists = {}) => items.map(it => {
    if (it.kind === 'H') return { kind: 'H', label: it.label, code: it.code };
    const v = values[it.code] || 0;
    const parts = (madeOf[it.code] || []).filter(x => x.amount !== 0);
    return {
        kind: it.kind, code: it.code, label: it.label, amount: v, strong: !!it.strong,
        made: parts.length > 1 || (parts.length === 1 && parts[0].name) ? parts.map(x => `${x.name}: ${fmt(x.amount)}`).join('; ') : '',
        list: it.list ? (lists[it.code] || []) : null, totalLabel: it.totalLabel,
    };
});

// ------------------------------------------------------------
// HTML for the PDF
// ------------------------------------------------------------
const renderHtml = (r) => {
    const h = r.header;
    const lineTable = (rows) => `<table class="lines"><thead><tr><th class="lab">Line of the return (as URA prints it)</th><th class="num">${esc(h.currency)}</th><th class="made">Made up of (from the books)</th></tr></thead><tbody>${rows.map(x => {
        if (x.kind === 'H') return `<tr class="hd"><td colspan="3">${esc(x.label)}</td></tr>`;
        if (x.list) {
            const items = x.list.length ? x.list.map(i => `<tr class="li"><td class="lab">&nbsp;&nbsp;&nbsp;${esc(i.name)}</td><td class="num">${fmt(i.amount)}</td><td></td></tr>`).join('') : '<tr class="li"><td class="lab muted">&nbsp;&nbsp;&nbsp;(none)</td><td></td><td></td></tr>';
            return `<tr class="hd2"><td colspan="3">${esc(x.label)}</td></tr>${items}<tr class="tot"><td class="lab">${esc(x.totalLabel || 'Total')}</td><td class="num">${fmt(x.amount)}</td><td></td></tr>`;
        }
        return `<tr class="${x.kind === 'T' ? (x.strong ? 'grand' : 'tot') : (x.amount ? '' : 'zero')}"><td class="lab">${esc(x.label)}</td><td class="num">${fmt(x.amount)}</td><td class="made">${esc(x.made)}</td></tr>`;
    }).join('')}</tbody></table>`;
    const simpleTable = (head, rows, numCols = []) => `<table class="grid"><thead><tr>${head.map((x, i) => `<th class="${numCols.includes(i) ? 'num' : ''}">${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(rw => `<tr>${rw.map((c, i) => `<td class="${numCols.includes(i) ? 'num' : ''}">${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}" class="muted">None.</td></tr>`}</tbody></table>`;
    // v1.97.0 — Section D Part 1 from the related companies recorded
    const holdingHtml = (hs) => {
        const x = hs || { label: 'Neither', holdingCompanies: [], subsidiaries: [] };
        const rows = (list) => list.map(c => [c.tin ? esc(c.tin) : '—', esc(c.name), esc(c.country), esc(c.address || ''), pct(c.percentage)]);
        let out = `<h4>Part 1 : Holding Status</h4>${simpleTable(['Holding status', ''], [['Is the taxpayer a holding company, a subsidiary, both or neither?', `<strong>${esc(x.label)}</strong>`]])}`;
        if (x.holdingCompanies.length) out += `<p class="small">Holding company (holds this company):</p>${simpleTable(['TIN', 'Name', 'Country', 'Address', '% held'], rows(x.holdingCompanies), [4])}`;
        if (x.subsidiaries.length) out += `<p class="small">Subsidiaries (held by this company):</p>${simpleTable(['TIN', 'Name', 'Country', 'Address', '% held'], rows(x.subsidiaries), [4])}`;
        if (!x.holdingCompanies.length && !x.subsidiaries.length) out += '<p class="small">No holding company or subsidiary is recorded (Tax › Registration › Holding status) — answer "Neither".</p>';
        return out;
    };
    const tin = (t) => (t ? esc(t) : '<span class="miss">missing — reminded</span>');

    const fRows = sectionRows(form.SECTION_F, r.F, r.fMadeOf, { 'F.7': r.otherExpenses });
    const eRows = sectionRows(form.SECTION_E, r.E, r.eMadeOf);
    const s1Rows = sectionRows(form.SCHEDULE_1, r.S1, {}, { 'S1.2m': r.s1Lists['S1.2m'], 'S1.3j': r.s1Lists['S1.3j'] });
    const s2Rows = sectionRows(form.SCHEDULE_2, r.S2);
    const H = r.sectionH;
    const st = r.startup;

    let body = '';
    body += `<h2>Return_dtls</h2>${simpleTable(['Return Details', ''], [
        ['TIN*', esc(h.tin || 'not set — Tax › Settings')],
        ['Return period From date*', esc(ddmmyyyy(h.period_from_return))],
        ['Return period To date*', esc(ddmmyyyy(h.period_to))],
    ])}`;
    body += `<h2>Sec B-C</h2><h3>Section B - Filling Status</h3>${simpleTable(['', ''], [
        ['1) Whether Original Return or Amended Return', esc(h.return_type)],
        ['a)Return Number', esc(h.return_reference || '')], ['b)Return Date', esc(h.filed_on ? ddmmyyyy(h.filed_on) : '')],
    ])}<h3>Section C - Statement of Chargeable Income and Tax Assessed</h3>${simpleTable(
        ['Source of Taxable Income', 'Chargeable Income', 'Tax Rate (%)', 'Principal Tax (s.48)', 'Penal Tax (s.51)', 'Tax Assessed'],
        r.sectionC.map(c => [esc(c.label), fmt(c.chargeable), esc(c.rate), fmt(c.principal), fmt(c.penal), fmt(c.assessed)])
            .concat([['7) Total Tax under the Income Tax Act', '', '', '', '', `<strong>${fmt(r.totalTax)}</strong>`], ['8)Previous Liability', '', '', '', '', '–']]),
        [1, 2, 3, 4, 5])}`;
    body += `<h2>Sec D-E</h2><h3>Section D - Holding Status, only in case of InCorporated Taxpayer</h3>
${holdingHtml(r.sectionD.holding)}
<h4>Part 2 : Particulars of Office Holders</h4>${simpleTable(['TIN', 'Name', 'Designation', 'Address'],
        r.sectionD.officers.map(o => [tin(o.tin), esc(o.name), esc(o.designation), esc(o.address || '')]))}
<h4>Part 3 : Particulars of Major Share holders or Owners (10% or more)</h4>${simpleTable(['TIN', 'Name', 'Address', 'Registered (URSB) shares', 'Registered %', 'Actual shares', 'Actual %'],
        r.sectionD.holders.map(x => [tin(x.tin), esc(x.name), esc(x.address), fmt(x.registered_shares), pct(x.registered_pct), fmt(x.actual_shares), pct(x.actual_pct)]), [3, 4, 5, 6])}
<p class="small">URA asks for the "Percentage of share (if determinate)": enter the <strong>registered</strong> percentage (the shares filed with URSB). The actual holding — including shares allotted but not yet registered — is shown for comparison.</p>`;
    body += `<h3>Section E - Balance Sheet as on ${esc(longDate(h.period_to))}</h3>${lineTable(eRows)}`;
    body += `<h2>Sec F</h2><h3>Section F - Profit and Loss Account for the Year</h3>${lineTable(fRows)}`;
    body += `<h2>Sec G</h2><p>Section G - Quantitative Details of stock / inventory: the company holds no stock or inventory in the system — leave Section G blank.</p>`;
    body += `<h2>Sec H</h2><h3>Section H - Computation of Self Assessed Tax Liability</h3>${simpleTable(['', H.incomeTax !== undefined ? esc(h.currency) : ''], [
        ['1) Total Tax Liability Assessed — i. Rental Tax', fmt(H.rentalTax)], ['1) Total Tax Liability Assessed — i. Income Tax', fmt(H.incomeTax)],
    ], [1])}
<h4>2) a) Details of provisional tax paid</h4>${simpleTable(['Name of Bank', 'Bank Branch', 'Date of Deposit', 'Account of Income Source', 'Payment Number', 'Amount'],
        H.provisional.map(p => [esc(p.bank), esc(p.branch), esc(ddmmyyyy(p.date)), esc(p.source), esc(p.payment_number), fmt(p.amount)])
            .concat([['Total provisional tax paid by taxpayer', '', '', '', '', `<strong>${fmt(H.totalProvisional)}</strong>`]]), [5])}
<h4>2) b) Details of witholding tax paid</h4>${simpleTable(['TIN of Withholding Agent (A)', 'Name of an Withholding Agent (B)', 'Gross Amount (C)', 'Document of Evidence (D)', 'Document Identification Number (E)', 'Account of Income Source (F)', 'Date of Payment or Credit (G)', 'Tax Deducted (H)'],
        H.wht.map(x => [esc(x.tin || '— missing'), esc(x.name), fmt(x.gross), esc(x.evidence), esc(x.document_number || '— missing'), esc(x.source), esc(ddmmyyyy(x.date)), fmt(x.tax)])
            .concat([['Gross withholding tax deducted at source from income', '', '', '', '', '', '', `<strong>${fmt(H.totalWht)}</strong>`]]), [2, 7])}
${simpleTable(['', esc(h.currency)], [
        ['2) c) i. Self Assessment on account of Rental Income', fmt(H.selfAssessedRental)],
        ['2) c) ii. Self Assessment on account of Business Income', fmt(H.selfAssessedBusiness)],
        ['2) d) i. Total Taxes Paid on account of Rental Income', fmt(H.totalPaidRental)],
        ['2) d) ii. Total Taxes Paid on account of Business Income', fmt(H.totalPaidBusiness)],
        ['3) i. Tax Payable on account of Rental Income', fmt(H.payableRental)],
        ['3) ii. Tax Payable on account of Business Income', `<strong>${fmt(H.payableBusiness)}</strong>`],
        ['4) i. Amount of Tax claimable on account of Rental Income', fmt(H.claimableRental)],
        ['4) ii. Amount of Tax claimable on account of Business Income', `<strong>${fmt(H.claimableBusiness)}</strong>`],
    ], [1])}
<h4>5) Bank account (mandatory in case of Refund)</h4>${simpleTable(['Name of Bank', 'Type of account', 'Branch', 'Account Number'],
        H.refundAccount ? [[esc(H.refundAccount.bank_name || H.refundAccount.name), 'Current', esc(H.refundAccount.bank_branch || ''), esc(H.refundAccount.bank_account_number || '')]] : [])}`;
    body += `<h2>SCH 1</h2><h3>Schedule 1 - Computation of income from business and profession</h3>${lineTable(s1Rows)}`;
    body += `<h2>SCH 2-3</h2><h3>Schedule 2 - Summary of Capital Allowance</h3>${lineTable(s2Rows)}`;
    body += `<h4>Part 4 – Start up Cost</h4>${st ? simpleTable(['Items Qualified for Start-Up Cost (A)', 'Date of Expenditure (B)', 'Cost (C)', 'Written Down Value B/F (D)', 'Allowance for the year (E)=C/4', 'Written Down Value C/F (F)'],
        st.rows.map(x => [esc(x.item), esc(ddmmyyyy(x.date)), fmt(x.cost), fmt(x.wdvBf), fmt(x.allowance), fmt(x.wdvCf)])
            .concat([['1) Total allowable deduction', '', `<strong>${fmt(st.cost)}</strong>`, fmt(st.wdvBf), `<strong>${fmt(st.allowance)}</strong>`, fmt(st.wdvCf)]]), [2, 3, 4, 5]) : '<p class="small">No start-up costs.</p>'}
<p class="small">Parts 1–3, 5 and 6 (plant and machinery, industrial buildings, depreciation allowance, intangible assets, horticulture): no fixed assets are recorded in the system — leave them blank.</p>
<h3>Schedule 3: Calculation for Capital Gains or Losses</h3><p class="small">No assets disposed of in the year — leave blank.</p>`;
    body += `<h2>SCH 4-5, SCH 6-7</h2><p class="small">Schedule 4 (long-term contracts), 5 (mining), 6 (short-term insurance) and 7 (repatriated branch profit) do not apply to the company — leave them blank.</p>`;

    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(h.form)} — ${esc(h.year_label)}</title><style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 8.6pt; color: #1f2937; }
  h1 { font-size: 14pt; margin: 0 0 2px; color: #1e3a5f; }
  h2 { font-size: 11pt; margin: 14px 0 4px; color: #fff; background: #1e3a5f; padding: 3px 7px; page-break-after: avoid; }
  h3 { font-size: 9.6pt; margin: 8px 0 3px; color: #1e3a5f; page-break-after: avoid; } h4 { font-size: 8.8pt; margin: 8px 0 3px; page-break-after: avoid; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 6px; } th, td { padding: 2px 5px; text-align: left; vertical-align: top; }
  th { border-bottom: 1px solid #94a3b8; font-size: 7.8pt; color: #475569; } td.num, th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  table.lines td.lab { width: 58%; } table.lines td.num, table.lines th.num { width: 16%; } table.lines td.made { font-size: 7.2pt; color: #64748b; }
  table.lines tr { page-break-inside: avoid; }
  tr.hd td { font-weight: 700; color: #1e3a5f; padding-top: 6px; } tr.hd2 td { font-weight: 700; padding-top: 4px; }
  tr.tot td { border-top: 1px solid #94a3b8; font-weight: 700; } tr.grand td { border-top: 1px solid #334155; border-bottom: 3px double #334155; font-weight: 700; }
  tr.zero td.lab, tr.zero td.num { color: #94a3b8; } tr.li td { font-size: 8pt; }
  table.grid td, table.grid th { border: 1px solid #e2e8f0; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 18px; margin: 6px 0 8px; } .meta div span { color: #64748b; }
  .warn { border: 1px solid #f59e0b; background: #fffbeb; padding: 5px 9px; margin: 6px 0; } .note { border-left: 3px solid #1e3a5f; padding: 4px 8px; background: #f8fafc; margin: 6px 0; }
  .muted, .small { color: #64748b; font-size: 7.8pt; } .miss { color: #b45309; font-weight: 700; }
</style></head><body>
<h1>${esc(h.form)}</h1><div class="muted">Worksheet to fill URA's Excel return line by line — ${esc(h.version)} — figures from the company's books</div>
<div class="meta">
  <div><span>Taxpayer:</span> ${esc(h.company)}</div><div><span>TIN:</span> ${esc(h.tin || '— not set (Tax › Settings)')}</div>
  <div><span>Registration no.:</span> ${esc(h.registration_number || '')}</div><div><span>Tax office:</span> ${esc(h.tax_office || '')}</div>
  <div><span>Year of income:</span> ${esc(h.year_label)} (${esc(longDate(h.period_from_return))} – ${esc(longDate(h.period_to))})</div><div><span>Currency:</span> Uganda Shillings, whole shillings</div>
  <div><span>Computation:</span> ${esc(String(h.status || '').toLowerCase())}${h.prepared_by ? ` — prepared by ${esc(h.prepared_by)}` : ''}${h.approved_by ? `, approved by ${esc(h.approved_by)}` : ''}</div>
  <div><span>Return due by:</span> ${esc(longDate(h.return_due))} · <span>Made:</span> ${esc(new Date(h.computed_at).toLocaleString('en-GB'))}</div>
</div>
${r.warnings.length ? `<div class="warn"><strong>Check before filing:</strong><ul>${r.warnings.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
${r.notes.length ? `<div class="note"><strong>Notes:</strong><ul>${r.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
<div class="note">Each heading is the name of a tab in URA's Excel file, and each line is worded exactly as URA prints it. Copy the amounts to the same line. Grey lines are nil. Brackets mean a negative amount. Totals are worked out by URA's file itself — they are shown here to check against.</div>
${body}
</body></html>`;
};

// ------------------------------------------------------------
// EXCEL — one sheet per URA tab
// ------------------------------------------------------------
const buildWorkbook = async (r) => {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'CMS';
    const NUM = '#,##0;(#,##0);"–"';
    const h = r.header;
    const sheet = (name, widths) => { const s = wb.addWorksheet(name, { views: [{ showGridLines: false }] }); s.columns = widths.map(w => ({ width: w })); return s; };
    const title = (s, t) => { const row = s.addRow([t]); row.font = { bold: true, size: 12, color: { argb: 'FF1E3A5F' } }; };
    const head = (s, cells) => { const row = s.addRow(cells); row.font = { bold: true }; row.eachCell(c => { c.border = { bottom: { style: 'thin' } }; }); return row; };

    // A section of lines with formulas for its totals (same sheet only).
    const lineSheet = (s, items, values, madeOf = {}, lists = {}) => {
        head(s, ['Line of the return (as URA prints it)', h.currency, 'Made up of (from the books)']);
        const rowOf = new Map();
        const pendingTotals = [];
        for (const x of sectionRows(items, values, madeOf, lists)) {
            if (x.kind === 'H') { s.addRow([x.label]).font = { bold: true, color: { argb: 'FF1E3A5F' } }; continue; }
            if (x.list) {
                s.addRow([x.label]).font = { bold: true };
                const first = s.rowCount + 1;
                for (const i of x.list) { const rw = s.addRow([`   ${i.name}`, i.amount]); rw.getCell(2).numFmt = NUM; }
                const last = s.rowCount;
                const tr = s.addRow([x.totalLabel || 'Total', x.list.length ? { formula: `SUM(B${first}:B${last})`, result: x.amount } : 0]);
                tr.font = { bold: true }; tr.getCell(2).numFmt = NUM;
                rowOf.set(x.code, tr.number);
                continue;
            }
            const rw = s.addRow([x.label, x.amount, x.made || '']);
            rw.getCell(2).numFmt = NUM;
            rw.getCell(3).font = { size: 9, color: { argb: 'FF64748B' } };
            rw.getCell(3).alignment = { wrapText: true, vertical: 'top' };
            if (x.kind === 'T') { rw.font = { bold: true }; pendingTotals.push({ code: x.code, row: rw }); }
            rowOf.set(x.code, rw.number);
        }
        for (const t of pendingTotals) {
            const it = form.BY_CODE.get(t.code);
            const refs = it.of.map(c => ({ neg: c.startsWith('-'), row: rowOf.get(c.replace(/^-/, '')) }));
            if (refs.every(x => x.row)) {
                const f = refs.map((x, i) => `${x.neg ? '-' : (i ? '+' : '')}B${x.row}`).join('');
                t.row.getCell(2).value = { formula: f, result: values[t.code] || 0 };
            }
        }
        return rowOf;
    };
    const table = (s, cols, rows, numCols = []) => {
        head(s, cols);
        if (!rows.length) { s.addRow(['None']).font = { italic: true, color: { argb: 'FF64748B' } }; return; }
        for (const rw of rows) { const x = s.addRow(rw); numCols.forEach(i => { x.getCell(i + 1).numFmt = NUM; }); }
    };

    // Return details
    const rd = sheet('Return_dtls', [34, 40]);
    title(rd, 'Return Details');
    [['TIN*', h.tin || 'not set'], ['Return period From date*', ddmmyyyy(h.period_from_return)], ['Return period To date*', ddmmyyyy(h.period_to)]]
        .forEach(([k, v]) => { const x = rd.addRow([k, v]); x.getCell(1).font = { bold: true }; });
    rd.addRow([]);
    rd.addRow(['Taxpayer', h.company]); rd.addRow(['Year of income', h.year_label]); rd.addRow(['Form', `${h.form} — ${h.version}`]);
    rd.addRow(['Computation status', h.status]);
    rd.addRow([]);
    rd.addRow(['How to use', 'Each sheet has the name of a tab in URA\'s Excel file, and each line is worded exactly as URA prints it. Copy each amount to the same line. Totals are worked out by URA\'s file — they are here to check against.']).getCell(2).alignment = { wrapText: true };
    if (r.warnings.length) { rd.addRow([]); rd.addRow(['Check before filing']).font = { bold: true, color: { argb: 'FFB45309' } }; r.warnings.forEach(x => { rd.addRow(['', x]).getCell(2).alignment = { wrapText: true }; }); }
    if (r.notes.length) { rd.addRow([]); rd.addRow(['Notes']).font = { bold: true }; r.notes.forEach(x => { rd.addRow(['', x]).getCell(2).alignment = { wrapText: true }; }); }

    // Sec B-C
    const bc = sheet('Sec B-C', [62, 18, 12, 18, 16, 18]);
    title(bc, 'Section B - Filling Status');
    bc.addRow(['1) Whether Original Return or Amended Return', h.return_type]);
    bc.addRow(['a)Return Number', h.return_reference || '']); bc.addRow(['b)Return Date', h.filed_on ? ddmmyyyy(h.filed_on) : '']);
    bc.addRow([]);
    title(bc, 'Section C - Statement of Chargeable Income and Tax Assessed');
    table(bc, ['Source of Taxable Income', 'Chargeable Income', 'Tax Rate (%)', 'Principal Tax (s.48)', 'Penal Tax (s.51)', 'Tax Assessed'],
        r.sectionC.map(c => [c.label, c.chargeable, c.rate, c.principal, c.penal, c.assessed]), [1, 3, 4, 5]);
    const tt = bc.addRow(['7) Total Tax under the Income Tax Act', '', '', '', '', r.totalTax]); tt.font = { bold: true }; tt.getCell(6).numFmt = NUM;
    bc.addRow(['8)Previous Liability', '', '', '', '', 0]).getCell(6).numFmt = NUM;

    // Sec D-E
    const de = sheet('Sec D-E', [62, 18, 50, 18, 12, 16, 12]);
    title(de, 'Section D -Holding Status, only in case of InCorporated Taxpayer');
    // v1.97.0 — Part 1 from the related companies recorded (Tax › Registration › Holding status)
    const hs = r.sectionD.holding || { label: 'Neither', holdingCompanies: [], subsidiaries: [] };
    de.addRow(['Part 1 : Holding Status']).font = { bold: true };
    de.addRow(['Holding status', hs.label]);
    if (hs.holdingCompanies.length) {
        de.addRow(['Holding company (holds this company)']).font = { italic: true };
        table(de, ['TIN', 'Name', 'Country', 'Address', '% held'], hs.holdingCompanies.map(c => [c.tin || '', c.name, c.country, c.address || '', c.percentage]));
    }
    if (hs.subsidiaries.length) {
        de.addRow(['Subsidiaries (held by this company)']).font = { italic: true };
        table(de, ['TIN', 'Name', 'Country', 'Address', '% held'], hs.subsidiaries.map(c => [c.tin || '', c.name, c.country, c.address || '', c.percentage]));
    }
    de.addRow([]);
    de.addRow(['Part 2 : Particulars of Office Holders']).font = { bold: true };
    table(de, ['TIN', 'Name', 'Designation', 'Address'], r.sectionD.officers.map(o => [o.tin || 'MISSING — reminded', o.name, o.designation, o.address || '']));
    de.addRow([]);
    de.addRow(['Part 3 : Particulars of Major Share holders or Owners (10% or more) — enter the REGISTERED percentage on URA\'s form']).font = { bold: true };
    table(de, ['TIN', 'Name', 'Address', 'Registered shares', 'Registered %', 'Actual shares', 'Actual %'],
        r.sectionD.holders.map(x => [x.tin || 'MISSING — reminded', x.name, x.address, x.registered_shares, Math.round(x.registered_pct * 100) / 100, x.actual_shares, Math.round(x.actual_pct * 100) / 100]), [3, 5]);
    de.addRow([]);
    de.addRow(['Section E - Balance Sheet: see the sheet "Sec E (balance sheet)" (kept on its own sheet so its totals work as formulas).']).font = { italic: true };
    const se = sheet('Sec E (balance sheet)', [70, 18, 60]);
    title(se, `Section E - Balance Sheet as on ${longDate(h.period_to)}`);
    lineSheet(se, form.SECTION_E, r.E, r.eMadeOf);

    // Sec F
    const sf = sheet('Sec F', [70, 18, 60]);
    title(sf, 'Section F - Profit and Loss Account for the Year');
    lineSheet(sf, form.SECTION_F, r.F, r.fMadeOf, { 'F.7': r.otherExpenses });

    // Sec G
    const sg = sheet('Sec G', [90]);
    title(sg, 'Section G - Quantitative Details of stock / inventory');
    sg.addRow(['The company holds no stock or inventory in the system — leave Section G blank.']);

    // Sec H
    const H = r.sectionH;
    const sh = sheet('Sec H', [44, 30, 22, 22, 26, 22, 20, 18]);
    title(sh, 'Section H - Computation of Self Assessed Tax Liability');
    sh.addRow(['1) Total Tax Liability Assessed']).font = { bold: true };
    [['i. Rental Tax', H.rentalTax], ['i. Income Tax', H.incomeTax]].forEach(([k, v]) => { sh.addRow([k, v]).getCell(2).numFmt = NUM; });
    sh.addRow([]);
    sh.addRow(['2) a) Details of provisional tax paid (On account of all Income Sources)']).font = { bold: true };
    table(sh, ['Name of Bank', 'Bank Branch', 'Date of Deposit', 'Account of Income Source', 'Payment Number', 'Amount'],
        H.provisional.map(p => [p.bank, p.branch, ddmmyyyy(p.date), p.source, p.payment_number, p.amount]), [5]);
    const tp = sh.addRow(['Total provisional tax paid by taxpayer', '', '', '', '', H.totalProvisional]); tp.font = { bold: true }; tp.getCell(6).numFmt = NUM;
    sh.addRow([]);
    sh.addRow(['2) b) Details of witholding tax paid (On account of all Income Sources)']).font = { bold: true };
    table(sh, ['TIN of Withholding Agent (A)', 'Name of an Withholding Agent (B)', 'Gross Amount (C)', 'Document of Evidence (D)', 'Document Identification Number (E)', 'Account of Income Source (F)', 'Date of Payment or Credit (G)', 'Tax Deducted (H)'],
        H.wht.map(x => [x.tin || 'MISSING', x.name, x.gross, x.evidence, x.document_number || 'MISSING', x.source, ddmmyyyy(x.date), x.tax]), [2, 7]);
    const tw = sh.addRow(['Gross withholding tax deducted at source from income', '', '', '', '', '', '', H.totalWht]); tw.font = { bold: true }; tw.getCell(8).numFmt = NUM;
    sh.addRow([]);
    [['2) c) i.Self Assessment on account of Rental Income', H.selfAssessedRental], ['2) c) Self Assessment on account of Business Income', H.selfAssessedBusiness],
        ['2) d) i.Total Taxes Paid on account of Rental Income', H.totalPaidRental], ['2) d) Total Taxes Paid on account of Business Income', H.totalPaidBusiness],
        ['3) i. Tax Payable on account of Rental Income', H.payableRental], ['3) Tax Payable on account of Business Income', H.payableBusiness],
        ['4) i. Amount of Tax claimable on account of Rental Income', H.claimableRental], ['4) Amount of Tax claimable on account of  Business Income', H.claimableBusiness]]
        .forEach(([k, v]) => { sh.addRow([k, v]).getCell(2).numFmt = NUM; });
    sh.addRow([]);
    sh.addRow(['5) Give bank account number (mandatory in case of Refund)']).font = { bold: true };
    table(sh, ['Name of Bank', 'Type of account', 'Branch', 'Account Number'],
        H.refundAccount ? [[H.refundAccount.bank_name || H.refundAccount.name, 'Current', H.refundAccount.bank_branch || '', H.refundAccount.bank_account_number || '']] : []);

    // SCH 1
    const s1 = sheet('SCH 1', [80, 18, 40]);
    title(s1, 'Schedule 1 - Computation of income from business and profession');
    lineSheet(s1, form.SCHEDULE_1, r.S1, {}, { 'S1.2m': r.s1Lists['S1.2m'], 'S1.3j': r.s1Lists['S1.3j'] });

    // SCH 2-3
    const s2 = sheet('SCH 2-3', [60, 16, 16, 18, 20, 18]);
    title(s2, 'Schedule 2 - Summary of Capital Allowance');
    lineSheet(s2, form.SCHEDULE_2, r.S2);
    s2.addRow([]);
    s2.addRow(['Part 4 – Start up Cost']).font = { bold: true };
    const st = r.startup;
    table(s2, ['Items Qualified for Start-Up Cost (A)', 'Date of Expenditure (B)', 'Cost (C)', 'Written Down Value B/F (D)', 'Allowance for the year (E)=C/4', 'Written Down Value C/F (F)'],
        st ? st.rows.map(x => [x.item, ddmmyyyy(x.date), Math.round(x.cost), Math.round(x.wdvBf), Math.round(x.allowance), Math.round(x.wdvCf)]) : [], [2, 3, 4, 5]);
    if (st) { const t = s2.addRow(['1) Total allowable deduction', '', Math.round(st.cost), Math.round(st.wdvBf), Math.round(st.allowance), Math.round(st.wdvCf)]); t.font = { bold: true }; [3, 4, 5, 6].forEach(i => { t.getCell(i).numFmt = NUM; }); }
    s2.addRow([]);
    s2.addRow(['Parts 1–3, 5, 6 and Schedule 3: no fixed assets or disposals recorded — leave blank.']).font = { italic: true };

    // Made up of — every category behind each line
    const mo = sheet('Made up of', [16, 70, 60, 18]);
    title(mo, 'Where each figure comes from (category or ledger account → line of the return)');
    head(mo, ['Line', 'Line of the return', 'Category / account', h.currency]);
    for (const g of r.mapping.groups) {
        const it = form.BY_CODE.get(g.line) || {};
        const x = mo.addRow([form.refOf(g.line), it.label || g.line, `${g.trail || g.glCode}${g.source === 'SUGGESTED' || g.source === 'DEFAULT' ? '  (suggested — confirm)' : ''}`, g.nature === 'INCOME' ? g.amount : g.amount]);
        x.getCell(4).numFmt = NUM;
    }
    return wb;
};

// For the screen: each section as rows (heading / line / total).
const displaySections = (r) => ({
    E: sectionRows(form.SECTION_E, r.E, r.eMadeOf),
    F: sectionRows(form.SECTION_F, r.F, r.fMadeOf, { 'F.7': r.otherExpenses }),
    S1: sectionRows(form.SCHEDULE_1, r.S1, {}, { 'S1.2m': r.s1Lists['S1.2m'], 'S1.3j': r.s1Lists['S1.3j'] }),
    S2: sectionRows(form.SCHEDULE_2, r.S2),
});

module.exports = { renderHtml, buildWorkbook, displaySections };
