// STATISTICS, INVESTMENTS (v1.100.0): everyone
import { statisticsAPI } from '../../api/endpoints';
import { ColumnBars, Hero, NameBars, PctLines, StatCard, StatFrame, Waterfall, dayText, eur, money, pctText, ugx, useRange, useStat } from '../../components/statistics/kit';

const M = (n, sign) => `${sign && n > 0 ? '+' : n < 0 ? '−' : ''}${(Math.abs(n) / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: Math.abs(n) < 1e5 ? 2 : 1 })}`;
const M2 = (n) => (n / 1e6).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const Empty = ({ children }) => <p className="m-0 text-sm" style={{ color: 'var(--cms-text-secondary)' }}>{children}</p>;

const InvestmentsPage = () => {
    const r = useRange();
    const s = useStat(() => statisticsAPI.investments(r.params), [r.search]);
    const d = s.data;
    const g = d?.growth;
    const lines = d && d.lines.length > 1 ? [{ name: 'One share', tone: 'main', values: d.lines.map((l) => l.share) }, ...(d.lines[0].tbill !== null ? [{ name: 'Treasury bill after tax', tone: 'teal', dash: '6 4', values: d.lines.map((l) => l.tbill) }] : []), ...(d.lines[0].prices !== null ? [{ name: 'Prices', tone: 'low', dash: '2 4', values: d.lines.map((l) => l.prices) }] : [])] : null;
    const members = d?.change.steps.find((x) => x.key === 'members')?.ugx || 0;
    return (
        <StatFrame title="Investments" who="Everyone" ranges state={s}>
            {d && (
                <div className="space-y-3 md:space-y-4">
                    <Hero label="Company value" value={d.company ? ugx(d.company, { short: true }) : '–'} side={eur(d.company)} note={d.share ? `${d.shares.toLocaleString('en-GB')} shares at ${ugx(d.share)}${eur(d.share) ? ` (${eur(d.share)})` : ''} each. ${ugx(d.held, { short: true })} is in investments today.` : null} />
                    <div className="grid md:grid-cols-2 gap-3 md:gap-4 items-start">
                        <StatCard title="Why the value changed" unit="UGX million" figure="change" note={members > d.change.change / 2 && d.change.change > 0 ? `Most of the growth is new money from members. The investments earned ${ugx(d.income.net, { short: true })} after tax.` : `The investments earned ${ugx(d.income.net, { short: true })} after tax.`}>
                            <Waterfall start={{ label: `Value on ${dayText(d.range.start, false)}`, value: d.change.from.ugx }} steps={d.change.steps.map((x) => ({ label: x.label, value: x.ugx }))} end={{ label: 'Value now', value: d.change.to.ugx }} text={M} />
                        </StatCard>
                        <StatCard title="Growth compared" figure="growth" note={g ? `Since ${dayText(g.from)}, not a yearly rate. One share is counted after running costs and exchange rates.` : null}>{lines ? <PctLines label="Growth compared" dates={d.lines.map((l) => l.date)} lines={lines} /> : <Empty>This appears once shares have a value on two days.</Empty>}</StatCard>
                        <StatCard title="When the money comes back" unit="UGX million" figure="back" note={[d.next && `Next: ${d.next.name}, ${money(d.next.currency_code, d.next.amount, { short: true })} on ${dayText(d.next.date)}.`, d.back.undated > 0 && `${d.back.undated_names.join(', ')} (${M(d.back.undated)}) ${d.back.undated_names.length > 1 ? 'have' : 'has'} no end date.`].filter(Boolean).join(' ') || null}>
                            {d.back.buckets.some((b) => b.ugx > 0) ? <ColumnBars label="When the money comes back" items={d.back.buckets.map((b) => ({ name: b.label, value: b.ugx, text: b.ugx > 0 ? M(b.ugx).replace(/\.0$/, '') : '–' }))} /> : <Empty>Nothing with an end date is held.</Empty>}
                        </StatCard>
                        <StatCard title="How spread out it is" figure="holding" note={`Of the company value. The upright line is the ${d.limit}% limit for one holding.${d.debt.count ? ` ${d.debt.count} of the ${d.debt.of} are Government of Uganda debt, ${pctText(d.debt.pct)} together.` : ''}`}>
                            <NameBars nameWidth={118} max={Math.max(d.limit * 1.25, ...d.spread.map((x) => x.pct || 0))} items={d.spread.map((x) => ({ name: x.name, value: x.pct || 0, mark: x.cash ? 0 : d.limit, text: pctText(x.pct), tone: x.cash ? 'teal' : x.pct > d.limit ? 'low' : 'main' }))} />
                        </StatCard>
                        <StatCard title="Income by type, after tax" unit="UGX million" figure="income" note={d.income.rows.length ? `${M2(d.income.net)} in all. Income counts when it is received.` : null}>{d.income.rows.length ? <NameBars nameWidth={118} items={d.income.rows.map((x) => ({ name: x.label, value: x.net, text: M2(x.net) }))} /> : <Empty>No income in this time.</Empty>}</StatCard>
                        <StatCard title="Tax withheld" unit="UGX million" figure="tax-withheld" note={d.tax.n ? `${Math.abs(d.tax.expected - d.tax.withheld) < 1 ? 'Expected and withheld agree.' : `Withheld is ${M2(Math.abs(d.tax.withheld - d.tax.expected))} ${d.tax.withheld > d.tax.expected ? 'more' : 'less'} than expected.`}${d.tax.n > d.tax.proof ? ` ${d.tax.n - d.tax.proof} ${d.tax.n - d.tax.proof === 1 ? 'certificate is' : 'certificates are'} missing.` : ' Every certificate is there.'}` : null}>
                            {d.tax.n ? <div className="overflow-x-auto" tabIndex={0}><table className="stat-table"><thead><tr><th className="text-left">Income</th><th className="text-right">Expected</th><th className="text-right">Withheld</th><th className="text-right">Proof</th></tr></thead><tbody>{d.tax.rows.map((x) => <tr key={x.label}><th>{x.label}</th><td className="text-right">{M2(x.expected)}</td><td className="text-right">{M2(x.withheld)}</td><td className="text-right">{x.proof === x.n ? '✓' : `${x.proof} of ${x.n}`}</td></tr>)}<tr><th>Total</th><td className="text-right font-extrabold">{M2(d.tax.expected)}</td><td className="text-right font-extrabold">{M2(d.tax.withheld)}</td><td className="text-right font-extrabold">{d.tax.proof} of {d.tax.n}</td></tr></tbody></table></div> : <Empty>No tax was withheld in this time.</Empty>}
                        </StatCard>
                    </div>
                </div>
            )}
        </StatFrame>
    );
};
export default InvestmentsPage;
