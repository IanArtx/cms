// ============================================================
// URA RETURN — DT-2002 LINE BY LINE (v1.91.0)
//
// Requested 7 Dec 2026: "let us build one that follows the URA sheet
// exactly and produceable in a way that it has already been like, the
// EXCEL and PDF way". Confirmed the same day:
//   • follow the URA Excel return as downloaded ("(2023)" sheets, form
//     version 10.0 — see uraDt2002Form.js);
//   • the Treasurer, Assistant Treasurer, Admin and Directors confirm and
//     change which line each category is reported on;
//   • start-up costs at 25% a year, with a note when applied;
//   • TINs from each person's profile; shareholding registered AND
//     actual; a missing TIN is shown and the person reminded.
//
// Where the figures come from (nothing here is stored or posted):
//   Section F  — the year's income and expense lines of the ledger
//                (UGX), each put on a line of the return by its category
//                (ura_line_mappings, else a suggestion) or its ledger
//                account. Line 11 must equal the profit before tax of
//                the tax computation; the worksheet checks it.
//   Section E  — ledger balances at the year end, put on URA's balance
//                sheet lines; 5 must equal 9.
//   Schedule 1 — the tax computation's add-backs and deductions on
//                URA's own lines (gross exchange loss / gain, start-up
//                costs, final-tax income, disallowed items); line 4 must
//                equal the chargeable income of the computation.
//   Schedule 2 — start-up costs (Part 4: cost / 4 a year).
//   Section C  — chargeable income, rate and tax.
//   Section D  — directors / secretary and shareholders with 10% or
//                more (registered and actual), TINs from profiles.
//   Section H  — tax assessed, provisional tax paid (bank, date, PRN),
//                tax deducted by others (TIN, certificate), balance.
// ============================================================

const { query } = require('../config/database');
const { createError } = require('../utils/errors');
const form = require('./uraDt2002Form');

const r0 = (n) => Math.round(Number(n) || 0);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const ddmmyyyy = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const addDays = (dateStr, days) => { const d = new Date(`${dateStr}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

// Who may confirm / change the lines (confirmed 7 Dec 2026).
const MAPPING_ROLES = ['Treasurer', 'Assistant Treasurer', 'Admin', 'Director'];

// ------------------------------------------------------------
// Ledger account → line of the return
// ------------------------------------------------------------
// Always on these lines (the account says exactly what it is).
const FIXED_GL = {
    4000: 'F.4a',   // interest income (Ugandan banks, bonds, bills, MMF)
    4600: 'F.4l', 4610: 'F.4k',   // unrealised / realised exchange gains
    5100: 'F.9a',   // interest expense
    5600: 'F.9f', 5610: 'F.9e',   // unrealised / realised exchange losses
    5720: 'F.7',    // tax penalties — an "other expense" by name (and added back)
};
// Default when a category has no line of its own.
const DEFAULT_GL = {
    4100: 'F.4j', 4200: 'F.4j', 4300: 'F.4j', 4400: 'F.4j', 4500: 'F.4j',
    5000: 'F.7', 5150: 'F.7', 5160: 'F.6r', 5200: 'F.7', 5300: 'F.8c', 5400: 'F.7', 5500: 'F.7',
};
const OTHER_HEAD_GL = { 5720: 'Tax penalties and late payment interest' };

// Suggested line from the words in a category's name (checked in order).
const EXPENSE_HINTS = [
    [/bank\s*charge|bank\s*fee|charges?\s*\(bank|transaction\s*fee|withdraw\w*\s*(fee|charge)|mobile\s*money\s*(fee|charge)|transfer\s*(fee|charge)/i, 'F.9b'],
    [/audit/i, 'F.6b'],
    [/legal|lawyer|advocate|notar|court/i, 'F.6m'],
    [/advert|marketing/i, 'F.6a'],
    [/promotion|publicity/i, 'F.6t'],
    [/commission/i, 'F.6d'],
    [/telephone|airtime|phone|data\s*bundle|internet|communication/i, 'F.6y'],
    [/computer|software|hosting|domain|website|it\s+services|subscription/i, 'F.6e'],
    [/stationer|printing|photocop/i, 'F.6w'],
    [/ground\s*rent|property\s*rate|\brates\b/i, 'F.6q'],
    [/\brent\b|rental|lease/i, 'F.6p'],
    [/vehicle\s*repair|machine|equipment\s*repair/i, 'F.6s'],
    [/repair|maintenance/i, 'F.6r'],
    [/fuel|power|electric|water\s*bill|utilit|yaka/i, 'F.6n'],
    [/freight|delivery|courier|shipping|transport/i, 'F.6j'],
    [/conveyance|boda|taxi|uber/i, 'F.6g'],
    [/travel|flight|air\s*ticket|visa/i, 'F.6aa'],
    [/hotel|lodging|accommodation|boarding/i, 'F.6l'],
    [/entertain|refreshment|meal|lunch|dinner/i, 'F.6i'],
    [/donation|charity/i, 'F.6h'],
    [/\bgifts?\b/i, 'F.6k'],
    [/training|course\s*fee|tuition/i, 'F.6z'],
    [/workshop|conference|seminar|meeting/i, 'F.6ab'],
    [/welfare/i, 'F.6u'],
    [/subsistence|per\s*diem|allowance/i, 'F.6x'],
    [/stores|spare\s*part|consumable/i, 'F.6f'],
    [/bad\s*debt/i, 'F.6c'],
    [/salar|wage|payroll/i, 'F.8e.i'],
    [/bonus/i, 'F.8e.ii'],
    [/medical/i, 'F.8e.iii'],
    [/nssf|pension|retirement/i, 'F.8e.vii'],
    [/management\s*fee|service\s*fee|consultan|professional\s*fee/i, 'F.8c'],
    [/depreciation|amorti/i, 'F.8a'],
    [/insurance/i, 'F.9d'],
    [/interest/i, 'F.9a'],
];
const INCOME_HINTS = [
    [/dividend/i, 'F.4c'],
    [/\brent/i, 'F.4d'],
    [/interest|coupon|treasury|bond|money\s*market|\bmmf\b/i, 'F.4a'],
    [/royalt/i, 'F.4h'],
    [/commission|\bfees?\b/i, 'F.4d2'],
    [/consult/i, 'F.1b'],
    [/\bsales?\b|revenue|turnover/i, 'F.1a'],
    [/disposal|sale\s*of\s*asset/i, 'F.4m'],
];
const suggestFor = (nature, text) => {
    for (const [re, code] of (nature === 'INCOME' ? INCOME_HINTS : EXPENSE_HINTS)) if (re.test(text || '')) return code;
    return null;
};

const mappingReady = async () => {
    const r = await query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'ura_line_mappings'`);
    return r.rows.length > 0;
};

// Categories with parents (to inherit a parent's line) and saved lines.
const loadMappingContext = async () => {
    const cats = (await query(`
        SELECT c.id, c.parent_id, c.name, cp.full_path FROM categories c LEFT JOIN category_paths cp ON cp.category_id = c.id`)).rows;
    const catById = new Map(cats.map(c => [c.id, c]));
    const saved = (await mappingReady()) ? (await query(`
        SELECT m.*, u.first_name || ' ' || u.last_name AS set_by_name FROM ura_line_mappings m LEFT JOIN users u ON u.id = m.set_by`)).rows : [];
    const byCat = new Map(saved.filter(m => m.category_id).map(m => [`${m.nature}:${m.category_id}`, m]));
    const byGl = new Map(saved.filter(m => m.gl_code).map(m => [`${m.nature}:${m.gl_code}`, m]));
    return { catById, byCat, byGl, saved };
};

// The line one group of ledger lines goes on.
//   → { line, source: 'STARTUP'|'FIXED'|'SAVED'|'INHERITED'|'SUGGESTED'|'DEFAULT', otherHead, mapping }
const resolveLine = (ctx, { nature, glCode, glName, categoryId, isStartup }) => {
    if (isStartup && nature === 'EXPENSE') return { line: 'F.6v', source: 'STARTUP' };
    if (FIXED_GL[glCode]) return { line: FIXED_GL[glCode], source: 'FIXED', otherHead: OTHER_HEAD_GL[glCode] || glName };
    const cat = categoryId ? ctx.catById.get(categoryId) : null;
    if (cat) {
        let cur = cat; const seen = new Set();
        while (cur && !seen.has(cur.id)) {
            seen.add(cur.id);
            const m = ctx.byCat.get(`${nature}:${cur.id}`);
            if (m) return { line: m.line_code, source: cur.id === cat.id ? 'SAVED' : 'INHERITED', otherHead: m.other_head || cat.name, mapping: m };
            cur = cur.parent_id ? ctx.catById.get(cur.parent_id) : null;
        }
    }
    const g = ctx.byGl.get(`${nature}:${glCode}`);
    if (g) return { line: g.line_code, source: 'SAVED', otherHead: g.other_head || (cat ? cat.name : glName), mapping: g };
    if (cat) {
        const s = suggestFor(nature, cat.full_path || cat.name);
        if (s) return { line: s, source: 'SUGGESTED', otherHead: cat.name };
    }
    return { line: DEFAULT_GL[glCode] || (nature === 'INCOME' ? 'F.4j' : 'F.7'), source: 'DEFAULT', otherHead: cat ? cat.name : glName };
};

// The year's income and expense lines, grouped by (account, category).
const yearGroups = async (w, ledger, accById, ctx) => {
    const from = w.range.from;
    const to = w.range.to;
    const startupBefore = w.startup && w.startup.inAccountsThisYear ? w.year.startDate : null;
    const groups = new Map();
    let incomeTax = 0;
    for (const l of ledger.lines) {
        if (l.date > to || (from && l.date < from)) continue;
        const acc = accById.get(l.glAccountId);
        if (!acc || (acc.account_type !== 'REVENUE' && acc.account_type !== 'EXPENSE')) continue;
        if (acc.statement_section === 'INCOME_TAX') { incomeTax += (l.debit - l.credit); continue; }
        const nature = acc.account_type === 'REVENUE' ? 'INCOME' : 'EXPENSE';
        const isStartup = !!startupBefore && l.date < startupBefore && nature === 'EXPENSE' && !['5600', '5610', '5720'].includes(acc.code);
        const key = `${nature}|${acc.code}|${l.categoryId || ''}|${isStartup ? 'S' : ''}`;
        if (!groups.has(key)) {
            groups.set(key, { nature, glCode: acc.code, glName: acc.name, categoryId: l.categoryId || null, categoryTrail: l.categoryTrail || null, isStartup, amount: 0 });
        }
        groups.get(key).amount += nature === 'INCOME' ? (l.credit - l.debit) : (l.debit - l.credit);
    }
    const list = Array.from(groups.values()).filter(g => Math.abs(g.amount) >= 0.005);
    for (const g of list) Object.assign(g, resolveLine(ctx, g));
    return { groups: list, incomeTax };
};

// Sums of lines; totals worked out from `of` (with '-' to subtract).
const evaluate = (items, values) => {
    const get = (code) => {
        const it = form.BY_CODE.get(code);
        if (it && it.kind === 'T') {
            if (!values.has(code)) values.set(code, it.of.reduce((s, c) => (c.startsWith('-') ? s - get(c.slice(1)) : s + get(c)), 0));
        }
        return values.get(code) || 0;
    };
    for (const it of items) if (it.kind === 'T') get(it.code);
    return values;
};

// ------------------------------------------------------------
// BUILD THE RETURN
// ------------------------------------------------------------
const build = async (yearId) => {
    const tax = require('./taxService');
    const glService = require('./glService');
    const w = await tax.computeWorksheet(Number(yearId));
    const year = w.year;
    const warnings = [...w.warnings];
    const notes = [];
    const end = year.endDate;

    const ledger = await glService.getLedgerLines({ toDate: end, basis: glService.BASIS.FUNCTIONAL });
    const { accounts } = await glService.getChartOfAccounts();
    const accById = new Map(accounts.map(a => [a.id, a]));
    const ctx = await loadMappingContext();

    // ---------------- Section F ----------------
    const { groups, incomeTax } = await yearGroups(w, ledger, accById, ctx);
    const F = new Map();
    const madeOf = new Map();      // line → [{ name, amount }]
    const otherHeads = new Map();  // line 7: head → amount
    const add = (code, amount, name) => {
        F.set(code, (F.get(code) || 0) + amount);
        if (!madeOf.has(code)) madeOf.set(code, []);
        const list = madeOf.get(code);
        const ex = list.find(x => x.name === name);
        if (ex) ex.amount += amount; else list.push({ name, amount });
    };
    for (const g of groups) {
        const name = g.isStartup ? `Before incorporation — ${g.categoryTrail || g.glName}` : (g.categoryTrail || `${g.glCode} ${g.glName}`);
        add(g.line, g.amount, name);
        if (g.line === 'F.7') otherHeads.set(g.otherHead || name, (otherHeads.get(g.otherHead || name) || 0) + g.amount);
    }
    F.set('F.12', incomeTax);
    // Balance of profit / (loss) brought from earlier periods (and 3100).
    let bf = 0;
    if (w.range.from) {
        for (const l of ledger.lines) {
            if (l.date >= w.range.from) continue;
            const acc = accById.get(l.glAccountId);
            if (!acc) continue;
            if (acc.account_type === 'REVENUE') bf += (l.credit - l.debit);
            else if (acc.account_type === 'EXPENSE') bf -= (l.debit - l.credit);
            else if (acc.code === '3100') bf += (l.credit - l.debit);
        }
    }
    F.set('F.16', bf);
    for (const [k, v] of F) F.set(k, r0(v));
    for (const [k, v] of otherHeads) otherHeads.set(k, r0(v));
    // line 7 total = sum of its heads (keeps rounding consistent)
    F.set('F.7', Array.from(otherHeads.values()).reduce((s, v) => s + v, 0));
    evaluate(form.SECTION_F, F);
    const pbtF = F.get('F.11');
    if (Math.abs(pbtF - r0(w.profitBeforeTax)) > 2) {
        warnings.push(`Section F line 11 (${pbtF.toLocaleString('en-US')}) differs from the profit before tax of the computation (${r0(w.profitBeforeTax).toLocaleString('en-US')}) — check the Income Statement before filing.`);
    }
    const pending = groups.filter(g => g.source === 'SUGGESTED' || g.source === 'DEFAULT');
    if (pending.length) {
        warnings.push(`${pending.length} category / account group(s) use a SUGGESTED line not yet confirmed — confirm them under "Lines of the return" (Tax › Corporate tax) before filing.`);
    }

    // ---------------- Section E ----------------
    const E = new Map();
    const eMade = new Map();
    const addE = (code, amount, name) => {
        E.set(code, (E.get(code) || 0) + amount);
        if (!eMade.has(code)) eMade.set(code, []);
        eMade.get(code).push({ name, amount });
    };
    const E_MAP = {
        1000: 'E.3a.iii.a', 1050: 'E.3a.iii.a', 1100: 'E.3b.iv', 1200: 'E.3b.iv', 1300: 'E.2e',
        1500: 'E.3b.v', 1510: 'E.3b.v',
        2000: 'E.7b.ii', 2100: 'E.3d.i.d', 2200: 'E.3d.i.d', 2300: 'E.3d.i.d', 2400: 'E.3d.i.d', 2500: 'E.3d.i.d', 2510: 'E.3d.ii.a',
        3000: 'E.6a.i', 3010: 'E.6b.i', 3020: 'E.6b.vii', 3100: 'E.6b.ix',
    };
    const balances = new Map();
    const invBal = new Map(); // 1400 by investment
    let netIncomeToDate = 0;
    for (const l of ledger.lines) {
        if (l.date > end) continue;
        const acc = accById.get(l.glAccountId);
        if (!acc) continue;
        if (acc.account_type === 'REVENUE') { netIncomeToDate += (l.credit - l.debit); continue; }
        if (acc.account_type === 'EXPENSE') { netIncomeToDate -= (l.debit - l.credit); continue; }
        const v = acc.normal_balance === 'DEBIT' ? (l.debit - l.credit) : (l.credit - l.debit);
        balances.set(acc.code, (balances.get(acc.code) || 0) + v);
        if (acc.code === '1400') { const k = l.investmentId || 0; invBal.set(k, (invBal.get(k) || 0) + v); }
    }
    let invTypes = new Map();
    const invIds = Array.from(invBal.keys()).filter(Boolean);
    if (invIds.length) {
        invTypes = new Map((await query(`SELECT id, name, investment_type FROM investments WHERE id = ANY($1)`, [invIds])).rows.map(i => [i.id, i]));
    }
    const accByCode = new Map(accounts.map(a => [a.code, a]));
    for (const [code, bal] of balances) {
        if (Math.abs(bal) < 0.005) continue;
        const acc = accByCode.get(code);
        if (code === '1400') {
            for (const [invId, b] of invBal) {
                if (Math.abs(b) < 0.005) continue;
                const inv = invTypes.get(invId);
                const isBond = inv && inv.investment_type === 'BOND';
                addE(isBond ? 'E.2d' : 'E.2e', b, inv ? `${inv.name}${isBond ? ' (bond)' : ''}` : `${code} ${acc.name}`);
            }
            continue;
        }
        const target = E_MAP[code] || ({ ASSET: 'E.3a.iv', LIABILITY: 'E.3d.i.d', EQUITY: 'E.6b.vii' }[acc.account_type]);
        addE(target, bal, `${code} ${acc.name}`);
    }
    addE('E.6b.ix', netIncomeToDate, 'Profit / (loss) to date (all years)');
    for (const [k, v] of E) E.set(k, r0(v));

    // v1.94.1 — URA's file checks to the shilling that total assets
    // (line 5) equal total equity and long-term liabilities (line 9), and
    // retained earnings should equal Section F line 17. Each line is the
    // books' UGX amount rounded to whole shillings on its own, so the
    // rounded lines can miss by a shilling or two (URSB / URA error "The
    // value of Total Liability should be equal to Total Assets", line 202).
    // A difference that is only rounding is put right here, and said so.
    const ROUNDING_LIMIT = 10; // more than this is not rounding: warn instead
    const f17 = F.get('F.17') || 0;
    const reBooks = E.get('E.6b.ix') || 0;
    if (f17 !== reBooks && Math.abs(f17 - reBooks) <= ROUNDING_LIMIT) {
        E.set('E.6b.ix', f17);
        eMade.set('E.6b.ix', [...(eMade.get('E.6b.ix') || []), { name: `Rounding to whole shillings — equal to Section F line 17`, amount: f17 - reBooks }]);
        notes.push(`Section E 6(b)(ix) Retained Earnings is ${f17.toLocaleString('en-US')}, equal to Section F line 17 (the books give ${reBooks.toLocaleString('en-US')} before rounding each line to whole shillings).`);
    }
    evaluate(form.SECTION_E, E);
    const totalsOf = (items) => items.filter(it => it.kind === 'T').map(it => it.code);
    const gap = (E.get('E.5') || 0) - (E.get('E.9') || 0);
    if (gap !== 0 && Math.abs(gap) <= ROUNDING_LIMIT) {
        // put the rounding on "Any other Reserve" — not on the bank, the
        // investments or a liability, which must agree with statements
        const before = E.get('E.6b.vii') || 0;
        E.set('E.6b.vii', before + gap);
        eMade.set('E.6b.vii', [...(eMade.get('E.6b.vii') || []), { name: 'Rounding of the lines to whole shillings (so that line 9 equals line 5)', amount: gap }]);
        for (const code of totalsOf(form.SECTION_E)) E.delete(code);
        evaluate(form.SECTION_E, E);
        notes.push(`Section E 6(b)(vii) "Any other Reserve" includes a rounding difference of ${gap.toLocaleString('en-US')} shilling${Math.abs(gap) === 1 ? '' : 's'}: every line is rounded to whole shillings on its own, and URA's file requires line 9 to equal line 5 exactly.`);
    }
    if ((E.get('E.5') || 0) !== (E.get('E.9') || 0)) {
        warnings.push(`Section E does not balance: total assets (line 5) ${E.get('E.5').toLocaleString('en-US')} vs total equity and long-term liabilities (line 9) ${E.get('E.9').toLocaleString('en-US')} — URA's file will refuse it ("The value of Total Liability should be equal to Total Assets"). Check the Trial Balance at ${end}.`);
    }
    if ((F.get('F.17') || 0) !== (E.get('E.6b.ix') || 0)) {
        warnings.push(`Section F line 17 (${(F.get('F.17') || 0).toLocaleString('en-US')}) differs from retained earnings in Section E 6(b)(ix) (${(E.get('E.6b.ix') || 0).toLocaleString('en-US')}).`);
    }
    if ((E.get('E.6b.vii') || 0) !== 0 && balances.has('3020')) {
        notes.push('Section E 6(b)(vii) "Any other Reserve" holds the members\' capital paid in but not yet allotted as shares (capital pending allotment, account 3020).');
    }
    if (balances.has('1000')) notes.push('Section E 3(a)(iii)(a) "Bank Balance" holds all the company\'s account balances (bank and mobile money), in UGX at the year-end rate.');

    // ---------------- Schedule 2 (start-up costs) ----------------
    const S2 = new Map();
    const st = w.startup;
    if (st && st.allowance > 0) S2.set('S2.5', r0(st.allowance));
    evaluate(form.SCHEDULE_2, S2);

    // ---------------- Schedule 1 ----------------
    const S1 = new Map();
    const s1Lists = { 'S1.2m': [], 'S1.3j': [] };
    S1.set('S1.1', pbtF);
    const fxLoss = F.get('F.9f') || 0;
    const fxGain = F.get('F.4l') || 0;
    for (const a of w.addBacks) {
        if (a.key === 'STARTUP') S1.set('S1.2h', r0(a.amount));
        else if (a.key === 'FX') { /* gross figures below */ }
        else s1Lists['S1.2m'].push({ name: a.label, amount: r0(a.amount) });
    }
    for (const d of w.deductions) {
        if (d.key === 'STARTUP_ALLOWANCE' || d.key === 'FX') continue;
        if (d.key === 'FINAL_TAX_INCOME') {
            let interest = 0; let other = 0;
            for (const x of d.detail || []) {
                if (/coupon|treasury|interest|money market/i.test(x.description || '')) interest += x.amount; else other += x.amount;
            }
            S1.set('S1.3i.i', r0(interest)); S1.set('S1.3i.ii', r0(other));
            continue;
        }
        s1Lists['S1.3j'].push({ name: d.label, amount: r0(d.amount) });
    }
    if (!w.year.fxRevaluationTaxable) {
        // URA asks for the unrealised loss and gain separately (gross);
        // the computation nets them — the result is the same.
        S1.set('S1.2i', fxLoss);
        S1.set('S1.3g', fxGain);
    }
    S1.set('S1.2m', s1Lists['S1.2m'].reduce((s, x) => s + x.amount, 0));
    S1.set('S1.3j', s1Lists['S1.3j'].reduce((s, x) => s + x.amount, 0));
    S1.set('S1.3e', S2.get('S2.10') || 0);
    evaluate(form.SCHEDULE_1, S1);
    const s7 = S1.get('S1.7');
    const bfLoss = r0(w.lossBroughtForward);
    S1.set('S1.8', bfLoss);
    S1.set('S1.9', Math.max(0, s7 - bfLoss));
    S1.set('S1.10', Math.max(0, bfLoss - s7));
    if (Math.abs(s7 - r0(w.chargeableIncome)) > 2) {
        warnings.push(`Schedule 1 line 7 (${s7.toLocaleString('en-US')}) differs from the chargeable income of the computation (${r0(w.chargeableIncome).toLocaleString('en-US')}) — a manual adjustment may need a better place; check before filing.`);
    }

    // ---------------- Section C ----------------
    const chargeable = S1.get('S1.9');
    const sectionC = form.SECTION_C_ROWS.map(rw => {
        if (rw.code === 'C.1') return { ...rw, rate: w.taxRate, chargeable, principal: r0(w.grossTax), penal: 0, assessed: r0(w.grossTax) };
        return { ...rw, chargeable: 0, principal: 0, penal: 0, assessed: 0 };
    });
    const totalTax = sectionC.reduce((s, x) => s + x.assessed, 0);

    // ---------------- Section D ----------------
    const officers = (await query(`
        SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.tin, u.address,
               string_agg(DISTINCT CASE r.name WHEN 'Secretary' THEN 'Company Secretary' ELSE r.name END, ', ') AS designation
        FROM   users u
        JOIN   user_roles ur ON ur.user_id = u.id AND ur.revoked_at IS NULL
        JOIN   roles r ON r.id = ur.role_id AND r.name IN ('Director', 'Secretary')
        WHERE  u.is_active = TRUE
        GROUP  BY u.id ORDER BY 5, 2`)).rows;
    const actual = (await query(`
        SELECT s.user_id, s.shares_held, s.percentage, u.first_name || ' ' || u.last_name AS name, u.tin, u.address
        FROM   shareholding_registry s JOIN users u ON u.id = s.user_id
        WHERE  s.effective_from <= $1::date AND (s.effective_to IS NULL OR s.effective_to > $1::date)`, [end])).rows;
    let registered = { byUser: new Map(), total: 0, ready: false };
    try { registered = await require('./registeredSharesService').registeredAsOf(null, end); } catch (_) { /* not set up */ }
    const actualTotal = actual.reduce((s, a) => s + (parseFloat(a.shares_held) || 0), 0);
    const people = new Map(actual.map(a => [a.user_id, a]));
    const missingIds = registered.byUser ? Array.from(registered.byUser.keys()).filter(id => !people.has(id)) : [];
    if (missingIds.length) {
        for (const u of (await query(`SELECT id AS user_id, first_name || ' ' || last_name AS name, tin, address FROM users WHERE id = ANY($1)`, [missingIds])).rows) {
            people.set(u.user_id, { ...u, shares_held: 0, percentage: 0 });
        }
    }
    const holders = Array.from(people.values()).map(p => {
        const act = parseFloat(p.shares_held) || 0;
        const reg = registered.byUser ? (registered.byUser.get(p.user_id) || 0) : 0;
        return {
            user_id: p.user_id, name: p.name, tin: p.tin || null, address: p.address || '',
            actual_shares: act, actual_pct: actualTotal > 0 ? (act / actualTotal) * 100 : 0,
            registered_shares: reg, registered_pct: registered.total > 0 ? (reg / registered.total) * 100 : 0,
        };
    }).filter(h => h.actual_pct >= 10 || h.registered_pct >= 10).sort((a, b) => b.registered_pct - a.registered_pct || b.actual_pct - a.actual_pct);
    const missingTins = new Map();
    for (const o of officers) if (!o.tin) missingTins.set(o.id, { user_id: o.id, name: o.name, as: o.designation });
    for (const h of holders) if (!h.tin) missingTins.set(h.user_id, { user_id: h.user_id, name: h.name, as: missingTins.has(h.user_id) ? `${missingTins.get(h.user_id).as}, shareholder` : 'Shareholder (10% or more)' });
    // v1.94.1 — URA's file refuses a row of Part 3 (owners) that is not
    // complete: "Please Enter either all columns of a row or none of them"
    const noAddress = holders.filter(h => !String(h.address || '').trim());
    if (noAddress.length) {
        warnings.push(`Section D Part 3: ${noAddress.length} shareholder(s) have no address on their profile (${noAddress.map(h => h.name).join(', ')}). URA's file needs every column of an owner's row (TIN, name, address, percentage) — ask them to add it under My Profile › Personal details.`);
    }
    if (missingTins.size) {
        warnings.push(`Section D: ${missingTins.size} person(s) have no TIN on their profile (${Array.from(missingTins.values()).map(m => m.name).join(', ')}). They are reminded to add it (My Profile › Personal details).`);
    }
    if (!registered.ready) notes.push('Registered shares are not set up yet (Share capital › Registered), so only the actual shareholding is shown in Section D.');

    // ---------------- Section H ----------------
    const pay = (await query(`
        SELECT p.payment_kind, p.instalment_no, p.amount, p.paid_date::text AS paid_date, p.prn, p.status,
               a.name AS account_name, a.bank_name, a.bank_branch
        FROM   tax_payments p JOIN accounts a ON a.id = p.account_id
        WHERE  p.tax_year_id = $1 AND p.status = 'PAID' ORDER BY p.paid_date, p.id`, [year.id])).rows;
    const provisional = pay.filter(p => p.payment_kind === 'PROVISIONAL').map(p => ({
        bank: p.bank_name || p.account_name, branch: p.bank_branch || '', date: p.paid_date, source: 'Business Income',
        payment_number: p.prn || '', amount: r0(p.amount) }));
    const selfAssessed = r0(pay.filter(p => p.payment_kind === 'INCOME_TAX_BALANCE').reduce((s, p) => s + parseFloat(p.amount), 0));
    const whtIds = w.whtCredits.map(c => c.id);
    const wht = whtIds.length ? (await query(`
        SELECT s.payer_tin, s.payer_name, s.gross_functional, s.certificate_number, s.source_type, s.deduction_date::text AS deduction_date, s.tax_functional
        FROM   tax_at_source s WHERE s.id = ANY($1) ORDER BY s.deduction_date`, [whtIds])).rows.map(x => ({
        tin: x.payer_tin || '', name: x.payer_name || '', gross: r0(x.gross_functional), evidence: 'Withholding tax certificate',
        document_number: x.certificate_number || '', source: 'Business Income', date: x.deduction_date, tax: r0(x.tax_functional),
    })) : [];
    const totProv = provisional.reduce((s, x) => s + x.amount, 0);
    const totWht = wht.reduce((s, x) => s + x.tax, 0);
    const totPaid = totProv + totWht + selfAssessed;
    const refundAccount = (await query(`
        SELECT a.name, a.bank_name, a.bank_branch, a.bank_account_number FROM accounts a JOIN currencies c ON c.id = a.currency_id
        WHERE a.is_active = TRUE AND c.code = $1 AND a.bank_account_number IS NOT NULL ORDER BY a.id LIMIT 1`, [w.currency])).rows[0] || null;
    const sectionH = {
        rentalTax: 0, incomeTax: r0(w.grossTax),
        provisional, totalProvisional: totProv,
        wht, totalWht: totWht,
        selfAssessedRental: 0, selfAssessedBusiness: selfAssessed,
        totalPaidRental: 0, totalPaidBusiness: totPaid,
        payableRental: 0, payableBusiness: Math.max(0, r0(w.grossTax) - totPaid),
        claimableRental: 0, claimableBusiness: Math.max(0, totPaid - r0(w.grossTax)),
        refundAccount,
    };

    // ---------------- Notes ----------------
    if (st) {
        notes.unshift(st.addBack > 0
            ? `Start-up costs applied: ${r0(st.cost).toLocaleString('en-US')} spent before incorporation (up to ${longDate(st.preIncorporationTo)}) is shown in Section F 6(v), added back in Schedule 1 2(h) and claimed at 25% a year (Schedule 2 Part 4, line 5 → Schedule 1 3(e)): ${r0(st.allowance).toLocaleString('en-US')} this year (year ${st.yearNumber} of 4), ${r0(st.wdvCf).toLocaleString('en-US')} left for later years.`
            : `Start-up costs applied: a quarter of the ${r0(st.cost).toLocaleString('en-US')} spent before incorporation, ${r0(st.allowance).toLocaleString('en-US')}, is claimed this year (year ${st.yearNumber} of 4; Schedule 2 Part 4 → Schedule 1 3(e)); ${r0(st.wdvCf).toLocaleString('en-US')} is left for later years.`);
        notes.push('Start-up costs: this follows the confirmed choice to claim them at 25% a year. Check the treatment with your accountant or URA before filing.');
    }

    return {
        header: {
            form: 'DT-2002 — Income Tax Return Form for a Non-Individual', version: form.VERSION_NOTE,
            company: w.company.name, tin: w.company.tin, registration_number: w.company.registrationNumber, tax_office: w.company.taxOffice,
            year_label: year.label,
            period_from: w.range.from || (w.preIncorporation ? null : year.startDate) || year.startDate, period_to: end,
            return_type: 'ORIGINAL', status: year.status, currency: w.currency,
            prepared_by: year.preparedBy, approved_by: year.approvedBy, filed_on: year.filingDate, return_reference: year.returnReference,
            return_due: w.deadlines.returnDue, computed_at: w.computedAt,
            period_from_return: year.startDate,
        },
        warnings, notes,
        sectionC, totalTax,
        sectionD: { officers, holders, registeredReady: registered.ready, missingTins: Array.from(missingTins.values()),
            holding: await require('./companyRelationsService').holdingStatusOn(end) }, // v1.97.0 — Part 1
        E: Object.fromEntries(E), eMadeOf: Object.fromEntries(Array.from(eMade).map(([k, v]) => [k, v.map(x => ({ ...x, amount: r0(x.amount) }))])),
        F: Object.fromEntries(F), fMadeOf: Object.fromEntries(Array.from(madeOf).map(([k, v]) => [k, v.map(x => ({ ...x, amount: r0(x.amount) })).filter(x => x.amount !== 0)])),
        otherExpenses: Array.from(otherHeads.entries()).map(([name, amount]) => ({ name, amount })).filter(x => x.amount !== 0),
        S1: Object.fromEntries(S1), s1Lists,
        S2: Object.fromEntries(S2), startup: st,
        sectionH,
        mapping: { pending: pending.length, groups: groups.map(g => ({ nature: g.nature, glCode: g.glCode, categoryId: g.categoryId, trail: g.categoryTrail, line: g.line, source: g.source, amount: r0(g.amount) })) },
        computation: {
            profitBeforeTax: r0(w.profitBeforeTax), chargeableIncome: r0(w.chargeableIncome), taxableIncome: r0(w.taxableIncome),
            grossTax: r0(w.grossTax), lossCarriedForward: r0(w.lossCarriedForward),
        },
    };
};

// ------------------------------------------------------------
// LINES OF THE RETURN — list and change
// ------------------------------------------------------------
const listMappings = async (yearId) => {
    const tax = require('./taxService');
    const glService = require('./glService');
    const ctx = await loadMappingContext();
    let groups = [];
    if (yearId) {
        const w = await tax.computeWorksheet(Number(yearId));
        const ledger = await glService.getLedgerLines({ toDate: w.year.endDate, basis: glService.BASIS.FUNCTIONAL });
        const { accounts } = await glService.getChartOfAccounts();
        groups = (await yearGroups(w, ledger, new Map(accounts.map(a => [a.id, a])), ctx)).groups;
    }
    // one row per (nature, category) or (nature, account without category)
    const rows = new Map();
    for (const g of groups) {
        if (g.source === 'STARTUP' || g.source === 'FIXED') {
            const k = `${g.nature}|FIX|${g.glCode}|${g.source}`;
            const r = rows.get(k) || { key: k, nature: g.nature, scope: 'FIXED', gl_code: g.glCode, gl_name: g.glName, name: g.source === 'STARTUP' ? 'Expenses before incorporation (start-up costs)' : `${g.glCode} ${g.glName}`, line_code: g.line, source: g.source, amount: 0, editable: false };
            r.amount += g.amount; rows.set(k, r); continue;
        }
        const scope = g.categoryId ? 'CATEGORY' : 'GL';
        const k = `${g.nature}|${scope}|${g.categoryId || g.glCode}`;
        const r = rows.get(k) || {
            key: k, nature: g.nature, scope, category_id: g.categoryId, gl_code: scope === 'GL' ? g.glCode : null, gl_name: g.glName,
            name: g.categoryTrail || `${g.glCode} ${g.glName}`, line_code: g.line, source: g.source, other_head: g.otherHead,
            set_by_name: g.mapping ? g.mapping.set_by_name : null, set_at: g.mapping ? g.mapping.set_at : null,
            suggested: suggestFor(g.nature, g.categoryTrail || '') || DEFAULT_GL[g.glCode] || (g.nature === 'INCOME' ? 'F.4j' : 'F.7'),
            amount: 0, editable: true,
        };
        r.amount += g.amount; rows.set(k, r);
    }
    // saved lines for categories with nothing this year (so they can be seen / changed)
    for (const m of ctx.saved) {
        const scope = m.category_id ? 'CATEGORY' : 'GL';
        const k = `${m.nature}|${scope}|${m.category_id || m.gl_code}`;
        if (rows.has(k)) continue;
        const cat = m.category_id ? ctx.catById.get(m.category_id) : null;
        rows.set(k, { key: k, nature: m.nature, scope, category_id: m.category_id, gl_code: m.gl_code, name: cat ? (cat.full_path || cat.name) : m.gl_code,
            line_code: m.line_code, source: 'SAVED', other_head: m.other_head, set_by_name: m.set_by_name, set_at: m.set_at, amount: 0, editable: true });
    }
    const list = Array.from(rows.values()).map(r => ({ ...r, amount: r0(r.amount), line_label: (form.BY_CODE.get(r.line_code) || {}).label || r.line_code, line_ref: form.refOf(r.line_code) }))
        .sort((a, b) => a.nature.localeCompare(b.nature) || (a.scope === 'FIXED') - (b.scope === 'FIXED') || Math.abs(b.amount) - Math.abs(a.amount));
    return {
        ready: await mappingReady(),
        rows: list,
        lines: { INCOME: form.choosableLines('INCOME'), EXPENSE: form.choosableLines('EXPENSE') },
        pending: list.filter(r => r.editable && (r.source === 'SUGGESTED' || r.source === 'DEFAULT')).length,
        version: form.VERSION_NOTE,
    };
};

// changes: [{ nature, category_id | gl_code, line_code, other_head }]
const saveMappings = async (client, { changes, userId, roles }) => {
    if (!(roles || []).some(r => MAPPING_ROLES.includes(r))) {
        throw createError.forbidden('The lines of the return are confirmed by the Treasurer, an Assistant Treasurer, the Admin or a Director.');
    }
    if (!(await mappingReady())) throw createError.badRequest('Run the v1.91.0 database update first.');
    if (!Array.isArray(changes) || !changes.length) throw createError.badRequest('Nothing to save.');
    const { logAction, ACTIONS, MODULES } = require('./auditService');
    const done = [];
    for (const c of changes) {
        const nature = String(c.nature || '').toUpperCase();
        if (!['INCOME', 'EXPENSE'].includes(nature)) throw createError.badRequest('Each line needs INCOME or EXPENSE.');
        const line = form.BY_CODE.get(c.line_code);
        if (!line || line.kind !== 'L' || line.nature !== nature) throw createError.badRequest(`"${c.line_code}" is not an ${nature === "INCOME" ? "income" : "expense"} line of the return.`);
        const catId = c.category_id ? parseInt(c.category_id, 10) : null;
        const gl = c.gl_code ? String(c.gl_code) : null;
        if (!catId === !gl) throw createError.badRequest('Each change needs a category or a ledger account.');
        if (gl && FIXED_GL[gl]) throw createError.badRequest(`Account ${gl} always goes to its own line.`);
        const head = c.line_code === 'F.7' ? (String(c.other_head || '').trim().slice(0, 150) || null) : null;
        const prev = (await client.query(`SELECT * FROM ura_line_mappings WHERE nature = $1 AND ${catId ? 'category_id = $2' : 'gl_code = $2'}`, [nature, catId || gl])).rows[0];
        if (prev) {
            await client.query(`UPDATE ura_line_mappings SET line_code = $1, other_head = $2, set_by = $3, set_at = NOW() WHERE id = $4`, [c.line_code, head, userId, prev.id]);
        } else {
            await client.query(`INSERT INTO ura_line_mappings (nature, category_id, gl_code, line_code, other_head, set_by) VALUES ($1, $2, $3, $4, $5, $6)`,
                [nature, catId, gl, c.line_code, head, userId]);
        }
        done.push({ nature, category_id: catId, gl_code: gl, from: prev ? prev.line_code : null, to: c.line_code });
    }
    await logAction(userId, ACTIONS.URA_LINES_SET, MODULES.FINANCE, {
        recordType: 'ura_line_mappings', newValues: { changes: done },
        description: `Lines of the URA return set for ${done.length} categor${done.length === 1 ? 'y / account' : 'ies / accounts'}: ${done.map(d => `${d.category_id ? `category #${d.category_id}` : `account ${d.gl_code}`} → ${form.refOf(d.to)}`).join('; ')}`,
        client,
    });
    return { saved: done.length };
};

// ------------------------------------------------------------
// TIN REMINDERS — at most one a week per person
// ------------------------------------------------------------
const remindMissingTins = async ({ yearId, people, userId = null, force = false }) => {
    const ready = (await query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'tin_reminders'`)).rows.length > 0;
    if (!ready || !people || !people.length) return { sent: 0, skipped: 0 };
    const { notify } = require('./notificationService');
    let sent = 0; let skipped = 0;
    for (const p of people) {
        if (!force) {
            const recent = await query(`SELECT 1 FROM tin_reminders WHERE user_id = $1 AND sent_at > NOW() - INTERVAL '7 days'`, [p.user_id]);
            if (recent.rows.length) { skipped++; continue; }
        }
        await query(`INSERT INTO tin_reminders (user_id, tax_year_id, sent_by) VALUES ($1, $2, $3)`, [p.user_id, yearId || null, userId]);
        await notify({
            userId: p.user_id, type: 'TIN_MISSING',
            title: 'Please add your TIN to your profile',
            body: `The company's income tax return lists you (${p.as}) and URA asks for your TIN. Add it under My Profile › Personal details — it is the 10-digit number on your URA registration.`,
            link: '/profile?tab=personal', module: 'FINANCE', recordType: 'users', recordId: p.user_id,
            email: { subject: 'Please add your TIN to your profile', html: `<p>The company's income tax return lists you (${p.as}) and URA asks for your Tax Identification Number (TIN).</p><p>Please add it in the system under <strong>My Profile › Personal details</strong>.</p>` },
        }).catch(() => {});
        sent++;
    }
    return { sent, skipped };
};

module.exports = { build, listMappings, saveMappings, remindMissingTins, MAPPING_ROLES, suggestFor, ddmmyyyy, longDate };
