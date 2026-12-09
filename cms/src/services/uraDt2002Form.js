// ============================================================
// URA DT-2002 — INCOME TAX RETURN FOR A NON-INDIVIDUAL (v1.91.0)
//
// The lines of URA's own Excel return, exactly as worded in the
// "(2023)" sheets of IT_Return_NonIndividual.xls (form version 10.0,
// the sections URA's file shows), in the same order and with the same
// numbering, so each figure can be copied to the line with the same
// number. Requested 7 Dec 2026: "build one that follows the URA sheet
// exactly … the EXCEL and PDF way".
//
// Every line has an internal code (e.g. 'F.6p') and its label exactly
// as URA prints it ('p) Rent'). The label is what the person sees and
// copies against; the code only joins the pieces together.
//   kind: 'H' a heading (no amount)
//         'L' a line that takes an amount
//         'T' a total worked out from other lines (sum of `of`, with a
//             '-' in front of a code to subtract it)
// URA renumbers lines between form versions (the 2023 sheets letter
// some lines twice, e.g. "d) Gross Rental Income" and "d) Commision and
// Fees"); the labels are kept exactly as they are.
// ============================================================

const H = (code, label) => ({ code, label, kind: 'H' });
const L = (code, label, extra = {}) => ({ code, label, kind: 'L', ...extra });
const T = (code, label, of, extra = {}) => ({ code, label, kind: 'T', of, ...extra });

// ------------------------------------------------------------
// SECTION E — Balance sheet as on 30th June
// ------------------------------------------------------------
const SECTION_E = [
    H('E.app', 'APPLICATION OF FUNDS'),
    H('E.1', '1) Fixed Assets / Non Current Assets'),
    L('E.1a', 'a) Land and Building'),
    L('E.1b', 'b) Plant and Machinery'),
    L('E.1c', 'c) Motor Vehicles'),
    L('E.1d', 'd) Furniture and Fixtures'),
    L('E.1e', 'e) Other Assets'),
    L('E.1f', 'f) Intangible Assets'),
    T('E.1g', 'g) Total Fixed Assets (a+b+c+d+e+f)', ['E.1a', 'E.1b', 'E.1c', 'E.1d', 'E.1e', 'E.1f']),
    L('E.1h', 'h) Accumulated Depreciation / Amortization'),
    T('E.1i', 'i) Net Book value of Fixed Assets (g-h)', ['E.1g', '-E.1h']),
    H('E.2', '2) Investments'),
    L('E.2a', 'a) Shares'),
    L('E.2b', 'b) Debentures'),
    L('E.2c', 'c) Fixed Deposits'),
    L('E.2d', 'd) Government Securities'),
    L('E.2e', 'e) Other Investments'),
    T('E.2f', 'f) Total Investments(a+b+c+d+e)', ['E.2a', 'E.2b', 'E.2c', 'E.2d', 'E.2e']),
    H('E.3', '3) Current Assets, Loans and Advances'),
    H('E.3a', 'a) Current Assets'),
    H('E.3a.i', 'i) Inventories'),
    L('E.3a.i.a', 'a) Stores / consumable including packing materials'),
    L('E.3a.i.b', 'b) Raw Materials'),
    L('E.3a.i.c', 'c) Work-in-Progress'),
    L('E.3a.i.d', 'd) Finished Good or Trade Goods'),
    T('E.3a.i.e', 'e) Total Inventory (a+b+c+d)', ['E.3a.i.a', 'E.3a.i.b', 'E.3a.i.c', 'E.3a.i.d']),
    H('E.3a.ii', 'ii)  Accounts Receivables/Debtors'),
    L('E.3a.ii.a', 'a) Trade Receivables/Debtors/Loans & Advances to Customers (for banks)'),
    L('E.3a.ii.b', 'b) Prepayments'),
    L('E.3a.ii.c', 'c) Other Receivables/Debtors/Loans & Advances to Others (for banks)'),
    T('E.3a.ii.d', 'd) Total Receivables/ Debtors (a+b+c)', ['E.3a.ii.a', 'E.3a.ii.b', 'E.3a.ii.c']),
    H('E.3a.iii', 'iii) Cash and Bank Balance'),
    L('E.3a.iii.a', 'a) Bank Balance'),
    L('E.3a.iii.b', 'b)  Cash in hand and cash equivalents/Cash and Balance with BOU (for banks)'),
    T('E.3a.iii.c', 'c) Total balance available (a+b)', ['E.3a.iii.a', 'E.3a.iii.b']),
    L('E.3a.iv', 'iv) Other Current Assets'),
    T('E.3a.v', 'v) Total Current Assets (i(e)+ii(d)+iii(c)+iv)', ['E.3a.i.e', 'E.3a.ii.d', 'E.3a.iii.c', 'E.3a.iv']),
    H('E.3b', 'b) Loans and Advances'),
    L('E.3b.i', 'i) Loans to reated parties'),
    L('E.3b.ii', 'ii) Advances to staff'),
    L('E.3b.iii', 'iii) Deposits (Other than Fixed Deposit)'),
    L('E.3b.iv', 'iv) Loans and Advances to Others'),
    L('E.3b.v', 'v) Balance with Uganda Revenue Authority'),
    T('E.3b.vi', 'vi) Total of Loans and Advances (i+ii+iii+iv+v)', ['E.3b.i', 'E.3b.ii', 'E.3b.iii', 'E.3b.iv', 'E.3b.v']),
    T('E.3c', 'c) Total Current Assets, loans and Advances (a(v) +b(vi))', ['E.3a.v', 'E.3b.vi']),
    H('E.3d', 'd) Current Liabilities and Provisions'),
    H('E.3d.i', 'i) Current Liabilities'),
    L('E.3d.i.a', 'a) Trade payable/creditors/Customer/Deposits (for banks)'),
    L('E.3d.i.b', 'b) Liability for leased assets'),
    L('E.3d.i.c', 'c) Accured Interest'),
    L('E.3d.i.d', 'd) Other Current liabilities/Amounts due to others (for banks)'),
    L('E.3d.i.e', 'e) Unpaid matured debts'),
    T('E.3d.i.f', 'f) Total current liabilities (a+b+c+d+e)', ['E.3d.i.a', 'E.3d.i.b', 'E.3d.i.c', 'E.3d.i.d', 'E.3d.i.e']),
    H('E.3d.ii', 'ii) Provisions'),
    L('E.3d.ii.a', 'a) Provision for Income Tax'),
    L('E.3d.ii.b', 'b)Provision for Bad debts'),
    L('E.3d.ii.c', 'c) Proposed Dividends'),
    L('E.3d.ii.d', 'd) Other Provisions'),
    T('E.3d.ii.e', 'e) Total Provisions (a+b+c+d)', ['E.3d.ii.a', 'E.3d.ii.b', 'E.3d.ii.c', 'E.3d.ii.d']),
    T('E.3d.iii', 'iii) Total Current Liabilities and Provisions (d i(f) + d ii(e))', ['E.3d.i.f', 'E.3d.ii.e']),
    T('E.3e', 'e) Net Current Assets (c - d(iii))', ['E.3c', '-E.3d.iii']),
    L('E.4', '4) Deferred Tax Assets'),
    T('E.5', '5) Total Assets (1i + 2f + 3e +4)', ['E.1i', 'E.2f', 'E.3e', 'E.4'], { strong: true }),
    H('E.src', 'SOURCES OF FUNDS'),
    H('E.6', "6) Shareholder' s Funds"),
    H('E.6a', 'a) Share Capital'),
    L('E.6a.i', 'i) Issued, Subscribed and Paid Up Capital'),
    L('E.6a.ii', 'ii) Additional Issued Share Capital'),
    T('E.6a.iii', 'iii) Total share capital (i+ii)', ['E.6a.i', 'E.6a.ii']),
    H('E.6b', 'b) Reserves and Surplus'),
    L('E.6b.i', 'i) Share Premium'),
    L('E.6b.ii', 'ii) Capital Reserve'),
    L('E.6b.iii', 'iii) Capital Redemption Reserve'),
    L('E.6b.iv', 'iv) Statutory Reserves'),
    L('E.6b.v', 'v) Revaluation Reserve'),
    L('E.6b.vi', 'vi) Translation Reserve'),
    L('E.6b.vii', 'vii) Any other Reserve'),
    L('E.6b.viii', 'viii) General Reserve'),
    L('E.6b.ix', 'ix) Retained Earnings / Accumulated Profit or Loss or Surplus or Deficit'),
    T('E.6b.x', 'x) Total  Reserve and surplus (sum of i to ix)', ['E.6b.i', 'E.6b.ii', 'E.6b.iii', 'E.6b.iv', 'E.6b.v', 'E.6b.vi', 'E.6b.vii', 'E.6b.viii', 'E.6b.ix']),
    T('E.6c', "c) Total Shareholder's Funds (a(iii) + b(x))", ['E.6a.iii', 'E.6b.x']),
    H('E.7', '7) Long Term Liabilities'),
    H('E.7a', 'a) Secured Liabilities'),
    L('E.7a.i', 'i) Loan from Financial Institutions'),
    L('E.7a.ii', 'ii) Other Loans'),
    L('E.7a.iii', 'iii) Debt securities issued'),
    L('E.7a.iv', 'iv) Due to related Parties'),
    T('E.7a.v', 'v) Total Secured Liabilities (i + ii + iii + iv)', ['E.7a.i', 'E.7a.ii', 'E.7a.iii', 'E.7a.iv']),
    H('E.7b', 'b) Unsecured Liabilities'),
    L('E.7b.i', 'i) Loan from Financial Institutions ..'),
    L('E.7b.ii', 'ii) Other Loans.'),
    L('E.7b.iii', 'iii) Payables/Creditors for more than one year'),
    L('E.7b.iv', 'iv) Due to related Parties ..'),
    T('E.7b.v', 'v) Total Unsecured Liabilities (i+ii+iii+iv)', ['E.7b.i', 'E.7b.ii', 'E.7b.iii', 'E.7b.iv']),
    T('E.7c', 'c) Total Loan Funds (a(v) + b(v))', ['E.7a.v', 'E.7b.v']),
    L('E.8', '8) Deferred Tax Liability'),
    T('E.9', '9) Total Equity and Long Term Liabilities (6c + 7c + 8)', ['E.6c', 'E.7c', 'E.8'], { strong: true }),
];

// ------------------------------------------------------------
// SECTION F — Profit and Loss Account for the year
// ------------------------------------------------------------
const SECTION_F = [
    H('F.1', '1) Sales / Gross Receipt of business or profession (Net of returns and refunds and duties or taxes if any)'),
    L('F.1a', 'a) Sales /Gross Interest Income(for banks)', { nature: 'INCOME' }),
    L('F.1b', 'b) Gross Receipt of Profession/Consultancy Fees', { nature: 'INCOME' }),
    T('F.1c', 'c) Total (a+b)', ['F.1a', 'F.1b']),
    H('F.2', '2) Cost of Sales'),
    H('F.2a', 'a) Opening Stock'),
    L('F.2a.i', 'i) Raw Materials'),
    L('F.2a.ii', 'ii) Work in Progress'),
    L('F.2a.iii', 'iii) Trading / Manufactured goods'),
    T('F.2a.iv', 'iv) Total Opening Stock (i+ ii + iiii)', ['F.2a.i', 'F.2a.ii', 'F.2a.iii']),
    H('F.2b', 'b) Purchases(raw materials/trade goods)'),
    L('F.2b.i', 'i) Local Purchases (net of duties and taxes)', { nature: 'EXPENSE' }),
    L('F.2b.ii', 'ii) Imports (CIF value and taxes - excluding WHT and VAT for registered taxpayer)', { nature: 'EXPENSE' }),
    T('F.2b.iii', 'iii) Total Purchases and Imports (i+ii)', ['F.2b.i', 'F.2b.ii']),
    H('F.2c', 'c) Other direct costs'),
    L('F.2c.i', 'i) Direct Wages', { nature: 'EXPENSE' }),
    L('F.2c.ii', 'ii) Direct Expenses or Interest expense (for banks)', { nature: 'EXPENSE' }),
    T('F.2c.iii', 'iii) Total of other direct costs ( i + ii )', ['F.2c.i', 'F.2c.ii']),
    H('F.2d', 'D) Factory Overheads'),
    L('F.2d.i', 'i) Factory rent', { nature: 'EXPENSE' }),
    L('F.2d.ii', 'ii) Factory rates', { nature: 'EXPENSE' }),
    L('F.2d.iii', 'iii) Fuel and Power', { nature: 'EXPENSE' }),
    L('F.2d.iv', 'iv) Indirect Wages', { nature: 'EXPENSE' }),
    L('F.2d.v', 'v) Consumables', { nature: 'EXPENSE' }),
    L('F.2d.vi', 'vi) Depreciation', { nature: 'EXPENSE' }),
    L('F.2d.vii', 'vii) Other factory overheads', { nature: 'EXPENSE' }),
    T('F.2d.viii', 'viii) Total factory overheads ( i+ii+iii+iv+v+vi+vii)', ['F.2d.i', 'F.2d.ii', 'F.2d.iii', 'F.2d.iv', 'F.2d.v', 'F.2d.vi', 'F.2d.vii']),
    H('F.2e', 'e) Closing Stock'),
    L('F.2e.i', 'i) Raw Materials..'),
    L('F.2e.ii', 'ii) Work in Progress..'),
    L('F.2e.iii', 'iii) Trading/Manufactured goods..'),
    T('F.2e.iv', 'iv) Total Closing Stock(i+ii+iii)', ['F.2e.i', 'F.2e.ii', 'F.2e.iii']),
    T('F.2f', 'f) Cost of Sales [2a(iv)+2b(iii)+2c(iii)+2d(vii)-2e(iv)]', ['F.2a.iv', 'F.2b.iii', 'F.2c.iii', 'F.2d.viii', '-F.2e.iv']),
    T('F.3', '3) Gross Profit [1(c) - 2(f)]', ['F.1c', '-F.2f']),
    H('F.4', '4) Other income'),
    L('F.4a', 'a) Interest earned from sources inside Uganda', { nature: 'INCOME' }),
    L('F.4b', 'b) Interest earned from sources outside Uganda', { nature: 'INCOME' }),
    L('F.4c', 'c) Dividend', { nature: 'INCOME' }),
    L('F.4d', 'd) Gross Rental Income', { nature: 'INCOME' }),
    L('F.4d2', 'd) Commision and Fees', { nature: 'INCOME' }),
    L('F.4e', 'e) Net Trading Income (for banks)', { nature: 'INCOME' }),
    L('F.4f', 'f) Annuity', { nature: 'INCOME' }),
    L('F.4g', 'g) Natural resource payments', { nature: 'INCOME' }),
    L('F.4h', 'h) Royalties', { nature: 'INCOME' }),
    L('F.4i', 'i) Gift in connection with the use or exploitation of property', { nature: 'INCOME' }),
    L('F.4j', 'j) Any other income', { nature: 'INCOME' }),
    L('F.4k', 'k) Realized exchange gain'),
    L('F.4l', 'l) Unrealized exchange again'),
    L('F.4m', 'm) Profit on disposal of assets', { nature: 'INCOME' }),
    L('F.4n', 'n) Provision for Bad and Doubtful Debts/Impairment for credit losses (for banks)', { nature: 'INCOME' }),
    T('F.4o', 'o) Total Other Income (total of a to n)', ['F.4a', 'F.4b', 'F.4c', 'F.4d', 'F.4d2', 'F.4e', 'F.4f', 'F.4g', 'F.4h', 'F.4i', 'F.4j', 'F.4k', 'F.4l', 'F.4m', 'F.4n']),
    H('F.5', '5) Income from short term Insurance Business'),
    L('F.5a', 'a) Gross Amount Received'),
    L('F.5b', 'b) Amount Recovered'),
    L('F.5c', 'c) Reserve for unexpired risk brought forward from previous year of income'),
    L('F.5d', 'd) Other purely short term insurance income'),
    T('F.5e', 'e) Gross receipt received or receivable (a+b+c+d)', ['F.5a', 'F.5b', 'F.5c', 'F.5d']),
    H('F.6', '6) Operating Expenses'),
    L('F.6a', 'a) Advertisement', { nature: 'EXPENSE' }),
    L('F.6b', 'b) Audit Expenses', { nature: 'EXPENSE' }),
    L('F.6c', 'c) Bad Debts Written Off', { nature: 'EXPENSE' }),
    L('F.6d', 'd) Commission', { nature: 'EXPENSE' }),
    L('F.6e', 'e) Computer Expenses', { nature: 'EXPENSE' }),
    L('F.6f', 'f) Consumption of Stores and Spare Parts', { nature: 'EXPENSE' }),
    L('F.6g', 'g) Conveyance Expenses', { nature: 'EXPENSE' }),
    L('F.6h', 'h) Donations', { nature: 'EXPENSE' }),
    L('F.6i', 'i) Entertainment', { nature: 'EXPENSE' }),
    L('F.6j', 'j) Freight and Transport', { nature: 'EXPENSE' }),
    L('F.6k', 'k) Gift', { nature: 'EXPENSE' }),
    L('F.6l', 'l) Hotel, Boarding and Lodging Expenses', { nature: 'EXPENSE' }),
    L('F.6m', 'm) Legal Expenses', { nature: 'EXPENSE' }),
    L('F.6n', 'n) Power and Fuel', { nature: 'EXPENSE' }),
    L('F.6o', 'o) Provision for Bad and Doubtful Debts/Impairment for credit losses (for banks)……..', { nature: 'EXPENSE' }),
    L('F.6p', 'p) Rent', { nature: 'EXPENSE' }),
    L('F.6q', 'q) Rates', { nature: 'EXPENSE' }),
    L('F.6r', 'r) Repairs of Building', { nature: 'EXPENSE' }),
    L('F.6s', 's) Repairs of Machinery', { nature: 'EXPENSE' }),
    L('F.6t', 't) Sales Promotion including Publicity (other than advertisement)', { nature: 'EXPENSE' }),
    L('F.6u', 'u) Staff Welfare Expenses', { nature: 'EXPENSE' }),
    L('F.6v', 'v) Startup cost/ pre- operating expenses', { nature: 'EXPENSE' }),
    L('F.6w', 'w) Stationery and printing', { nature: 'EXPENSE' }),
    L('F.6x', 'x) Subsistence Allowance', { nature: 'EXPENSE' }),
    L('F.6y', 'y) Telephone Expenses', { nature: 'EXPENSE' }),
    L('F.6z', 'z) Training Expenditure', { nature: 'EXPENSE' }),
    L('F.6aa', 'aa) Traveling Expenses including foreign traveling', { nature: 'EXPENSE' }),
    L('F.6ab', 'ab) Work Shop - Conference Expenses', { nature: 'EXPENSE' }),
    T('F.6ac', 'ac) Total Operational Expenses [total from 6(a) to 6(ab)]', ['F.6a', 'F.6b', 'F.6c', 'F.6d', 'F.6e', 'F.6f', 'F.6g', 'F.6h', 'F.6i', 'F.6j', 'F.6k', 'F.6l', 'F.6m', 'F.6n', 'F.6o', 'F.6p', 'F.6q', 'F.6r', 'F.6s', 'F.6t', 'F.6u', 'F.6v', 'F.6w', 'F.6x', 'F.6y', 'F.6z', 'F.6aa', 'F.6ab']),
    // Line 7 is a list: each head of expenditure by its own name.
    L('F.7', '7) Other Expenses (describe the head of expenditure)', { nature: 'EXPENSE', list: true, totalLabel: 'Total of Other Expenditure' }),
    H('F.8', '8) Administrative Expenses'),
    L('F.8a', 'a) Depreciation', { nature: 'EXPENSE' }),
    L('F.8b', 'b) Loss on disposal of assets', { nature: 'EXPENSE' }),
    L('F.8c', 'c) Management Fees', { nature: 'EXPENSE' }),
    L('F.8d', 'd) Scientific Research Expenses', { nature: 'EXPENSE' }),
    H('F.8e', 'e) Employment Expenses'),
    L('F.8e.i', 'i)  Salaries and wages', { nature: 'EXPENSE' }),
    L('F.8e.ii', 'ii) Bonus', { nature: 'EXPENSE' }),
    L('F.8e.iii', 'iii) Reimbursement of medical expenses', { nature: 'EXPENSE' }),
    L('F.8e.iv', 'iv) Leave encashment', { nature: 'EXPENSE' }),
    L('F.8e.v', 'v) Leave travel benefits', { nature: 'EXPENSE' }),
    L('F.8e.vi', 'vi) Housing allowance/rent', { nature: 'EXPENSE' }),
    L('F.8e.vii', 'vii) Contribution to retirement fund', { nature: 'EXPENSE' }),
    L('F.8e.viii', 'viii) Contribution to any other fund', { nature: 'EXPENSE' }),
    L('F.8e.ix', 'ix) Any other employment costs', { nature: 'EXPENSE' }),
    T('F.8e.x', 'x) Total employment expenses (total of i to ix)', ['F.8e.i', 'F.8e.ii', 'F.8e.iii', 'F.8e.iv', 'F.8e.v', 'F.8e.vi', 'F.8e.vii', 'F.8e.viii', 'F.8e.ix']),
    T('F.8f', 'f) Total Administrative Expenses [total from  8(a) + 8(b) + 8 ( c) +8(d) + 8(e)(x)]', ['F.8a', 'F.8b', 'F.8c', 'F.8d', 'F.8e.x']),
    H('F.9', '9) Financing Expenses'),
    L('F.9a', 'a) Interest Expense', { nature: 'EXPENSE' }),
    L('F.9b', 'b) Bank charges', { nature: 'EXPENSE' }),
    L('F.9c', 'b) Commitment fees', { nature: 'EXPENSE' }),
    L('F.9d', 'd) Insurance', { nature: 'EXPENSE' }),
    L('F.9e', 'e) Realized exchange loss'),
    L('F.9f', 'f) Unrealized exchange loss'),
    T('F.9g', 'g) Total financial expenses [Total from 9(a) to 9(f)]', ['F.9a', 'F.9b', 'F.9c', 'F.9d', 'F.9e', 'F.9f']),
    H('F.10', '10) Expenses purely related to short term insurance business income'),
    L('F.10a', 'a) claims admitted during the year'),
    L('F.10b', 'b) premiums returned to insured'),
    L('F.10c', 'c) reserved for unexpired risk carried forward'),
    L('F.10d', 'd) Agency Expenses'),
    L('F.10e', 'e) Other expenses related to short term business'),
    T('F.10f', 'f) Total expenses attributable to short term insurance income (a to e)', ['F.10a', 'F.10b', 'F.10c', 'F.10d', 'F.10e']),
    H('F.11x', '11) Expenses purely related to rental income'),
    L('F.11a', 'a) Operating Expenses'),
    L('F.11b', 'b) Administrative Expenses'),
    L('F.11c', 'c) Finance Expenses'),
    T('F.11d', 'd) Total Expenses Purely related to Rental Income (a to c)', ['F.11a', 'F.11b', 'F.11c']),
    T('F.11', '11) Profit before Tax [ (3 + 4(p)) + 5(e) - 6(ac) - 7(h) - 8(f) - 9(g) - 10(f)]',
        ['F.3', 'F.4o', 'F.5e', '-F.6ac', '-F.7', '-F.8f', '-F.9g', '-F.10f', '-F.11d'], { strong: true }),
    L('F.12', '12) Income Tax Expense'),
    T('F.13', '13) Profit after tax (11 - 12)', ['F.11', '-F.12']),
    L('F.14', '14) Proposed dividend'),
    T('F.15', '15) Profit after tax and dividend (13-14)', ['F.13', '-F.14']),
    L('F.16', '16) Balance of profit/(loss)  brought from previous period'),
    T('F.17', '17) Balance carried to balance sheet (15+16)', ['F.15', 'F.16'], { strong: true }),
];

// ------------------------------------------------------------
// SCHEDULE 1 — Computation of income from business and profession
// ------------------------------------------------------------
const SCHEDULE_1 = [
    L('S1.1', '1) Profit/Loss as per Profit & Loss Account (Section F Line 11)'),
    H('S1.2', '2) Add'),
    L('S1.2a', 'a) Depreciation (Section F [2d(v) + 8(a)])'),
    L('S1.2b', 'b) Entertainment Expenses(to the extent not allowable)'),
    L('S1.2c', 'c) Expenses related to exempted income'),
    L('S1.2d', 'd) Loss on disposal of assets(Section F Line 8(b))'),
    L('S1.2e', 'e) Balancing charge'),
    L('S1.2f', 'f) Donations(to the extent not allowable)'),
    L('S1.2g', 'g) Provision for bad and doubtful debts if debited from P&L [Section F line 6(o)]'),
    L('S1.2h', 'h) Start up cost /Pre-operating expenses [Section F Line 6(v)]'),
    L('S1.2i', 'i) Unrealized foreign exchange loss [Section F Line 9(f)]'),
    L('S1.2j', 'j) Expenses Related to Short Term Insurance business [Section F - Line number 10(f)]'),
    L('S1.2k', 'k) Cost of sales directly attributable to mining operations'),
    L('S1.2l', 'l) Total Expenses Purely Related to Rental Income [Section F (New) Line 11(d) ]'),
    L('S1.2l2', 'l) Apportioned Expenses [short term insurance expenses (to schedule 6) / mining expenses (to schedule 5)]'),
    L('S1.2m', 'm) Other non allowable Deductions /Expenses (Specify)', { list: true, totalLabel: 'Total Disallowable Expenses' }),
    T('S1.2n', 'n) Total amount to be added back (total from a to m)', ['S1.2a', 'S1.2b', 'S1.2c', 'S1.2d', 'S1.2e', 'S1.2f', 'S1.2g', 'S1.2h', 'S1.2i', 'S1.2j', 'S1.2k', 'S1.2l', 'S1.2l2', 'S1.2m']),
    H('S1.3', '3) Less'),
    L('S1.3a', 'a) Exempted income (if included in Profit and Loss Account)'),
    L('S1.3b', 'b) Gross Rental Income (From Section F Line 4(d))'),
    L('S1.3b2', 'b) Gross Receipt from short term insurance [Section F line 5(e)]'),
    L('S1.3c', 'c) Income directly attributable to mining'),
    L('S1.3d', 'd) Profit on disposal of assets [Section F line 4(n)]'),
    L('S1.3e', 'e) Capital deduction (Schedule 2 Line 10)other than those related to mining and short term insurance'),
    L('S1.3f', 'f) Scientific research expenditure for the year (if capitalized)'),
    L('S1.3g', 'g) Unrealized foreign exchange gains (Section F Line 4(m)]'),
    L('S1.3h', 'h) Provisions for bad debt and doubtful debts if credited to P&L [Section F 4(o)]'),
    H('S1.3i', 'i) Gross income credited to P&L on which tax withheld is a final Tax'),
    L('S1.3i.i', 'i) Interest Income'),
    L('S1.3i.ii', 'ii) Any other income'),
    T('S1.3i.iii', 'iii) Total income on which with holding is final tax ( i+ii)', ['S1.3i.i', 'S1.3i.ii']),
    L('S1.3j', 'j) Other allowable Deductions /Expenses (Specify)', { list: true, totalLabel: 'Total other allowable deductions' }),
    T('S1.3k', 'k) Total deduction (total of item a to j)', ['S1.3a', 'S1.3b', 'S1.3b2', 'S1.3c', 'S1.3d', 'S1.3e', 'S1.3f', 'S1.3g', 'S1.3h', 'S1.3i.iii', 'S1.3j']),
    T('S1.4', '4) Profit or loss after adjustment for depreciation and Capital allowance(1 + 2(n) - 3(k))', ['S1.1', 'S1.2n', '-S1.3k'], { strong: true }),
    L('S1.5', '5) Income from Capital Gains (Schedule – 3)'),
    L('S1.6', '6) Capital Losses (Schedule - 3)'),
    T('S1.7', '7) Income chargeable under the head “Profit and Gains from Business and Profession [4 + 5 - 6]', ['S1.4', 'S1.5', '-S1.6'], { strong: true }),
    L('S1.8', '8)Brought forward loss of previous year from business activity to be set off against current year of income'),
    L('S1.9', '9) Income from business activity, if (7-8) is positive. If negative write "0" (Transfer this amount in section C)', { strong: true }),
    L('S1.10', '10) Loss to be carried forward to next year for set off, if (7 - 8) is negative. If positive write "0"', { strong: true }),
];

// ------------------------------------------------------------
// SCHEDULE 2 — Summary of capital allowance
// ------------------------------------------------------------
const SCHEDULE_2 = [
    L('S2.1', '1) Initial allowance – Plant and Machinery (Part – 1 total of column H)'),
    L('S2.2', '2) Depreciation Allowance (Part – 3 line 5 column F)'),
    L('S2.3', '3) Initial Allowance – industrial building (Part – 2 total of column F)'),
    L('S2.4', '4) Industrial Building Allowance (Part – 2 total of column I)'),
    L('S2.5', '5) Start up Cost (Part – 4 total of column E)'),
    L('S2.6', '6) Intangible Assets (allowed over useful life of assets) (Part – 5 total of column F)'),
    L('S2.7', '7) Deduction on acquisition or establishment of horticultural plant or construction of green house (Part – 6 total)'),
    T('S2.8', '8) Total of all allowances and deductions towards Capital Allowances (total from 1 to 7)', ['S2.1', 'S2.2', 'S2.3', 'S2.4', 'S2.5', 'S2.6', 'S2.7']),
    L('S2.9', '9) Capital Allowance apportioned to Mining business and Short term Insurance'),
    T('S2.10', '10) Capital Allowance allowable against Business Income (other than Mining and Short term Insurance)  (8-9)', ['S2.8', '-S2.9'], { strong: true }),
];

// ------------------------------------------------------------
// SECTION C — Statement of chargeable income and tax assessed
// ------------------------------------------------------------
const SECTION_C_ROWS = [
    { code: 'C.1', label: '1) Business and Profession (Schedule 1  Line 9)', rate: 30 },
    { code: 'C.2', label: '2) Income from Short term insurance Business (Schedule 6 Line 9)', rate: 30 },
    { code: 'C.3', label: '3)Assessed Chargeable Rental Income (from Schedule 9)', rate: 30 },
    { code: 'C.3m', label: '3) Income from Mining (Schedule 5 Line 9)', rate: 30 },
    { code: 'C.4', label: '4) Repatriated Branch Profit (Schedule 7 Line 11)', rate: 15 },
    { code: 'C.5', label: '5) Gross Income from Non Residents providing Shipping Services (Section H line 1e)', rate: 2 },
    { code: 'C.6', label: '6) Gross Income from Non Residents providing Telecom Services (Section H line 1f)', rate: 5 },
];

// Every line that takes an amount, by code (for the mapping choices).
const ALL = [...SECTION_E, ...SECTION_F, ...SCHEDULE_1, ...SCHEDULE_2];
const BY_CODE = new Map(ALL.map(l => [l.code, l]));

// Lines a category or ledger account can be reported on.
const choosableLines = (nature) => SECTION_F.filter(l => l.kind === 'L' && l.nature === nature)
    .map(l => ({ code: l.code, label: l.label, group: groupOf(l.code) }));
function groupOf(code) {
    if (code.startsWith('F.1')) return '1) Sales / gross receipts';
    if (code.startsWith('F.2')) return '2) Cost of sales';
    if (code.startsWith('F.4')) return '4) Other income';
    if (code.startsWith('F.6')) return '6) Operating expenses';
    if (code === 'F.7') return '7) Other expenses';
    if (code.startsWith('F.8')) return '8) Administrative expenses';
    if (code.startsWith('F.9')) return '9) Financing expenses';
    return 'Other';
}

// Short reference printed next to an amount, e.g. "F 6(p)".
const refOf = (code) => {
    const [sec, rest] = code.split('.');
    if (!rest) return sec;
    const parts = rest.split('.');
    const head = parts[0].replace(/^([0-9]+)([a-z0-9]*)$/, (m, n, l) => (l ? `${n}(${l.replace(/2$/, '')})` : n));
    const tail = parts.slice(1).map(p => `(${p.replace(/2$/, '')})`).join('');
    const name = { S1: 'Sch 1', S2: 'Sch 2' }[sec] || `Sec ${sec}`;
    return `${name} ${head}${tail}`;
};

module.exports = {
    VERSION_NOTE: 'URA DT-2002 Excel return, "(2023)" sheets (form version 10.0)',
    SECTION_E, SECTION_F, SCHEDULE_1, SCHEDULE_2, SECTION_C_ROWS,
    BY_CODE, choosableLines, refOf,
};
