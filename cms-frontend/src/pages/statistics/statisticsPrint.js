// The overview of the statistics on paper (v1.99.0)
import { docKit, previewDocument } from '../../utils/exportUtils';
import { dayText, eur, money, monthLong, pctText, ugx } from '../../components/statistics/kit';

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const table = (head, rows) => `<table><thead><tr>${head.map((h, i) => `<th${i ? ' style="text-align:right"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' style="text-align:right;white-space:nowrap"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const part = (title, body, note = '') => `<div class="section"><div class="section-title">${esc(title)}</div>${note ? `<p style="font-size:10.5px;color:#475569;margin:0 0 8px">${esc(note)}</p>` : ''}${body}</div>`;

export const printStatistics = (d) => {
    const c = d.currency_code; const g = d.growth;
    const main = [
        ['Value of one share', ugx(d.share), eur(d.share)], ['Company value', ugx(d.company), eur(d.company)], ['Shares', d.shares.toLocaleString('en-GB'), ''],
        ['Cash above the floor', ugx(d.cash.free), eur(d.cash.free)], ['Running costs', ugx(d.costs.total), eur(d.costs.total)],
        ...(d.budget ? [['Costs planned to date', ugx(d.budget.planned), ''], ['Costs against the budget', pctText(d.budget.over_pct), '']] : []),
        ...(d.holding ? [[`Largest holding: ${d.holding.name}`, pctText(d.holding.share_pct), '']] : []), [d.lost.ugx >= 0 ? 'Lost on exchange rates' : 'Gained on exchange rates', ugx(Math.abs(d.lost.ugx)), money('EUR', Math.abs(d.lost.eur || 0))],
    ];
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Statistics</title><style>${docKit.getBaseStyles()}</style></head><body><div class="page">
        ${docKit.letterhead('Statistics', `STATISTICS ${d.as_at}`, d.as_at)}
        <div class="doc-title">Statistics of ${esc(docKit.companyName())}</div><div class="doc-subtitle">${esc(d.range.label)}, ${esc(dayText(d.range.start))} to ${esc(dayText(d.range.to))}. EUR at the rate on file, UGX ${Number(d.rate_eur || 0).toLocaleString('en-GB')}.</div>
        ${part('Main figures', table(['Figure', 'UGX', 'EUR'], main))}
        ${part('Value of one share', table(['At the end of', 'UGX', 'EUR', 'Shares'], d.series.filter((s) => s.share).map((s) => [dayText(s.date), ugx(s.share), eur(s.share), s.shares.toLocaleString('en-GB')])))}
        ${part('Why the value changed', table(['', 'UGX'], [[`Value on ${dayText(d.range.start)}`, ugx(d.change.from)], ...d.change.steps.map((s) => [s.label, ugx(s.ugx, { sign: true })]), ['Value now', ugx(d.change.to)]]))}
        ${g ? part('Compared with the safe choice', table(['Growth', ''], [['One share', pctText(g.share_ugx)], ['Treasury bill after tax', pctText(g.tbill)], ['Prices', pctText(g.prices)]]), `Over ${g.days} days, not a yearly rate.`) : ''}
        ${part('Collected each month', table(['Month', 'Called', 'Collected'], [...d.collected_months.map((m) => [monthLong(m.month), money(c, m.called), money(c, m.collected)]), ['Together', money(c, d.collected_total.called), money(c, d.collected_total.collected)]]))}
        ${docKit.footer()}</div></body></html>`;
    previewDocument(html, `Statistics ${d.range.label}`);
};
