// ============================================================
// TRANSACTIONS PAGE
// Shows the full transaction ledger with filtering.
// Allows recording contributions and expenses.
// ============================================================

import { useState, useEffect, useCallback } from 'react';
import { transactionsAPI, accountsAPI, categoriesAPI, usersAPI, sideFundAPI, depositsAPI, investmentsAPI, projectsAPI, capitalGoalsAPI, capitalGoalCallsAPI } from '../../api/endpoints';
import { Link, useSearchParams } from 'react-router-dom'; // v1.80.0
import { CostTypeBadge } from '../investments/InvestmentLedger'; // v1.80.0
import { formatDate, formatNumber, getErrorMessage, getInflowTypeLabel } from '../../utils/helpers';
import PageHeader from '../../components/common/PageHeader';
import DataTable from '../../components/common/DataTable';
import ErrorMessage from '../../components/common/ErrorMessage';
import StatusBadge from '../../components/common/StatusBadge';
import { useAuth } from '../../contexts/AuthContext';
import { compactNumber, useChartTheme } from '../../hooks/useChartTheme';
import GroupBy, { useGrouping } from '../../components/charts/GroupBy'; // v1.88.0
import { groupSeries } from '../../utils/timeGrouping'; // v1.88.0
import { PlusIcon, FunnelIcon, ArrowDownTrayIcon, ArrowUturnLeftIcon, PrinterIcon } from '@heroicons/react/24/outline';
import { transactionTemplate, printDocument, downloadBlob } from '../../utils/exportUtils';
import DocumentPreviewModal from '../../components/common/DocumentPreviewModal';
import { ExpenseTaxFields, expenseTaxPayload } from '../../components/tax/TaxFields'; // v1.70.0
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { useNewParam } from '../../hooks/useNewParam'; // v1.71.0 — "+ New" menu
import { useTabParam } from '../../hooks/useTabParam'; // v1.72.0 — Ledger / Reversal requests tabs
import { useConfirm } from '../../contexts/ConfirmContext'; // v1.72.0
// v1.78.0 — documents connected to transactions (at entry or later)
import { DocumentPicker, documentIdsOf, TransactionDetailModal, LinkCount } from '../../components/documents/TransactionDocuments';
import useFormDraft, { useDraftFields } from '../../hooks/useFormDraft'; // v1.81.0 — unfinished forms kept
import DraftNotice from '../../components/common/DraftNotice';

// Reads an axios error whose response body is a Blob (because the
// request used responseType: 'blob') and tries to recover the JSON
// error message the backend actually sent, instead of showing a
// generic failure. Same pattern as DocumentsPage's local helper.
const getBlobErrorMessage = async (err) => {
    const blob = err?.response?.data;
    if (blob instanceof Blob && blob.type === 'application/json') {
        try {
            const text = await blob.text();
            const parsed = JSON.parse(text);
            if (parsed?.message) return parsed.message;
        } catch {
            // fall through to generic message below
        }
    }
    return getErrorMessage(err);
};

// ============================================================
// INCOME VS EXPENSE CHARTS (v1.50.0)
// One card per currency actually in use — kept strictly separate
// (never converted/summed into one display currency) so every
// figure shown is an exact historical amount, never an FX estimate.
// Each card shows a monthly Income vs Expense chart plus the
// most/least income and expense quarter (fiscal quarters from
// Settings if any are configured and cover that date, otherwise an
// ordinary calendar quarter — quarterAnalyticsService on the
// backend). Honors whatever filters are currently applied on the
// page, same data the ledger table below is showing.
// ============================================================
const QuarterCallout = ({ label, quarter, tone }) => (
    <div className={`rounded-lg p-3 ${tone === 'good' ? 'bg-green-50 dark:bg-green-950' : 'bg-red-50 dark:bg-red-950'}`}>
        <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
        {quarter ? (
            <>
                <p className="text-sm font-bold text-gray-900 dark:text-gray-100 mt-0.5">{quarter.label}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                    {parseFloat(quarter.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </p>
            </>
        ) : (
            <p className="text-xs text-gray-400 mt-0.5">Not enough data</p>
        )}
    </div>
);

const IncomeExpenseCharts = ({ analytics, loading }) => {
    const theme = useChartTheme();
    const [group, setGroup] = useGrouping('transactions-income-expense', 'month'); // v1.88.0

    if (loading) return null;
    const currencies = Object.keys(analytics?.by_currency || {});
    if (currencies.length === 0) return null;

    return (
        <div className="mb-6">
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                <h3 className="section-title">Income vs Expense</h3>
                <GroupBy value={group} onChange={setGroup} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {currencies.map((currency, ci) => {
                    const c = analytics.by_currency[currency];
                    // v1.88.0 — daily totals (newer server) grouped by the switch;
                    // an older server sends months only
                    const series = groupSeries(c.daily || c.monthly, { granularity: group, date: 'period', fields: { income: 'sum', expense: 'sum' } });
                    return (
                        <div className="card" key={currency}>
                            <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">
                                {currency}
                            </h4>
                            <ResponsiveContainer width="100%" height={200}>
                                {/* v1.88.0 — a line (area) chart like the other charts in the system */}
                                <AreaChart data={series}>
                                    <defs>
                                        <linearGradient id={`txIncGrad${ci}`} x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor={theme.success} stopOpacity={0.3} />
                                            <stop offset="95%" stopColor={theme.success} stopOpacity={0} />
                                        </linearGradient>
                                        <linearGradient id={`txExpGrad${ci}`} x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor={theme.danger} stopOpacity={0.3} />
                                            <stop offset="95%" stopColor={theme.danger} stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid {...theme.gridProps} />
                                    <XAxis dataKey="label" tick={{ fontSize: 11, ...theme.axisTick }} tickLine={false} minTickGap={16} />
                                    <YAxis tick={{ fontSize: 11, ...theme.axisTick }} tickLine={false} axisLine={false}
                                        tickFormatter={compactNumber} />
                                    <Tooltip {...theme.tooltipProps}
                                        labelFormatter={(l, p) => p?.[0]?.payload?.title || l}
                                        formatter={(v, name) => [`${currency} ${parseFloat(v).toLocaleString('en-US', { maximumFractionDigits: 2 })}`, name]} />
                                    <Legend {...theme.legendProps} />
                                    <Area type="monotone" dataKey="income" name="Income" stroke={theme.success} strokeWidth={2} fill={`url(#txIncGrad${ci})`} dot={false} activeDot={{ r: 4 }} />
                                    <Area type="monotone" dataKey="expense" name="Expense" stroke={theme.danger} strokeWidth={2} fill={`url(#txExpGrad${ci})`} dot={false} activeDot={{ r: 4 }} />
                                </AreaChart>
                            </ResponsiveContainer>
                            <div className="grid grid-cols-2 gap-2 mt-3">
                                <QuarterCallout label="Best Income Quarter" quarter={c.most_income_quarter} tone="good" />
                                <QuarterCallout label="Weakest Income Quarter" quarter={c.least_income_quarter} tone="bad" />
                                <QuarterCallout label="Highest Expense Quarter" quarter={c.most_expense_quarter} tone="bad" />
                                <QuarterCallout label="Lowest Expense Quarter" quarter={c.least_expense_quarter} tone="good" />
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

// ============================================================
// RECORD CONTRIBUTION MODAL
// ============================================================
// ============================================================
// RECORD CONTRIBUTION MODAL
// ============================================================
const ContributionModal = ({ isOpen, onClose, onSuccess, categories, shareholders, accounts }) => {
    const { user, hasPermission } = useAuth();
    const [form, setForm] = useState({
        amount: '', contribution_date: '', category_id: '',
        notes: '', contributed_by: '', side_fund_amount: '', savings_amount: '',
        deposit_amount: '', account_id: '', capital_goal_id: '', pledge_id: '',
    });
    const [goals, setGoals] = useState([]); // v1.90.0 — the goal this contribution belongs to
    // v1.93.0 — "the treasurer can pick one's pledge": the member's pledges still owed
    const [openPledges, setOpenPledges] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error,   setError]   = useState(null);
    const [sideFundActive, setSideFundActive] = useState(false);
    const [depositActive,  setDepositActive]  = useState(false);
    // v1.31.0 — both slice fields are now checkbox-gated: the amount
    // input only appears once its own checkbox is explicitly checked.
    // Unchecking a box also clears its stored amount, so a hidden,
    // stale value can never be silently submitted. v1.38.0 adds a
    // third, independent deposit portion following the identical
    // pattern. v1.38.1 — like the side fund checkbox, the deposit
    // checkbox is now gated behind whether deposits are actually
    // active for this company, fetched the same way sideFundActive is.
    const [includeSideFund, setIncludeSideFund] = useState(false);
    const [includeSavings,  setIncludeSavings]  = useState(false);
    const [includeDeposit,  setIncludeDeposit]  = useState(false);
    const [docs, setDocs] = useState([]); // v1.78.0 — supporting documents (optional)

    useEffect(() => {
        if (!isOpen) return;
        sideFundAPI.getSettings()
            .then(res => setSideFundActive(!!res.data.data?.is_active))
            .catch(() => setSideFundActive(false));
        depositsAPI.getSettings()
            .then(res => setDepositActive(!!res.data.data?.is_active))
            .catch(() => setDepositActive(false));
        capitalGoalsAPI.getAll({ status: 'ACTIVE' })
            .then(res => setGoals((res.data.data || []).filter(g => g.status === 'ACTIVE' && g.goal_type)))
            .catch(() => setGoals([]));
    }, [isOpen]);

    const memberForPledges = form.contributed_by || (user && user.id);
    const canPickPledge = hasPermission('CAPITAL_GOAL_MANAGE');
    useEffect(() => {
        if (!isOpen || !canPickPledge || !memberForPledges) { setOpenPledges([]); return; }
        capitalGoalCallsAPI.getMemberOpenPledges(memberForPledges)
            .then(r => setOpenPledges(r.data.data || []))
            .catch(() => setOpenPledges([]));
    }, [isOpen, canPickPledge, memberForPledges]);

    // v1.81.0 — unfinished input kept and put back
    const [draftValue, setDraftValue] = useDraftFields({
        form: [form, setForm], includeSideFund: [includeSideFund, setIncludeSideFund],
        includeSavings: [includeSavings, setIncludeSavings], includeDeposit: [includeDeposit, setIncludeDeposit], docs: [docs, setDocs],
    });
    const draft = useFormDraft('transaction:contribution', draftValue, setDraftValue, { enabled: isOpen, title: 'Record contribution', page: '/transactions?new=contribution' });

    if (!isOpen) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            await transactionsAPI.recordContribution({
                ...form,
                contributed_by: form.contributed_by || user.id,
                account_id: form.account_id || undefined,
                capital_goal_id: form.pledge_id ? undefined : (form.capital_goal_id || undefined),
                pledge_id: form.pledge_id || undefined,
                side_fund_amount: includeSideFund ? (form.side_fund_amount || undefined) : undefined,
                savings_amount:   includeSavings  ? (form.savings_amount  || undefined) : undefined,
                deposit_amount:   includeDeposit  ? (form.deposit_amount  || undefined) : undefined,
                document_ids:     documentIdsOf(docs),
            });
            draft.clear();
            onSuccess();
            onClose();
            setDocs([]);
            setForm({ amount: '', contribution_date: '', category_id: '',
                notes: '', contributed_by: '', side_fund_amount: '', savings_amount: '',
                deposit_amount: '', account_id: '', capital_goal_id: '', pledge_id: '' });
            setIncludeSideFund(false);
            setIncludeSavings(false);
            setIncludeDeposit(false);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    const financeCategories = categories.filter(c => c.module === 'FINANCE');
    const canRecordForOthers = hasPermission('FINANCE_VIEW_ALL');
    const sideFundPortion = includeSideFund ? (parseFloat(form.side_fund_amount) || 0) : 0;
    const savingsPortion  = includeSavings  ? (parseFloat(form.savings_amount)  || 0) : 0;
    const depositPortion  = includeDeposit  ? (parseFloat(form.deposit_amount)  || 0) : 0;
    const totalAmount     = parseFloat(form.amount) || 0;
    const contributionRemainder = Math.max(0, totalAmount - sideFundPortion - savingsPortion - depositPortion);
    // v1.69.1 — the amount is in the currency of the account it is paid
    // into (Primary if none chosen), not always EUR.
    const paidAccount = form.account_id
        ? accounts.find(a => String(a.id) === String(form.account_id))
        : accounts.find(a => a.account_type === 'PRIMARY');
    const paidCurrency = paidAccount?.currency_code || '';
    const hasSavingsInCurrency = accounts.some(a => a.account_type === 'SAVINGS' && a.currency_code === paidCurrency);
    // v1.90.0 — goals whose dates cover the contribution date
    const dateOf = (d) => (d ? String(d).slice(0, 10) : '');
    const goalsForDate = form.contribution_date
        ? goals.filter(g => dateOf(g.start_date) <= form.contribution_date && dateOf(g.end_date) >= form.contribution_date)
        : goals;

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">
                        Record Contribution
                    </h2>
                    <p className="text-sm text-gray-400 mb-4">
                        Capital contribution into any account, in that account's currency.
                        Whole shares are allotted automatically at the share price on the
                        contribution date (converted if the currencies differ).
                    </p>
                    <DraftNotice draft={draft} money className="mb-4" />
                    {error && (
                        <div className="mb-4">
                            <ErrorMessage message={error} onDismiss={() => setError(null)} />
                        </div>
                    )}
                    <form onSubmit={handleSubmit} className="space-y-4">
                        {/* Member selector — only for Treasurer/Admin */}
                        {canRecordForOthers && (
                            <div>
                                <label className="label">Contributing Member *</label>
                                <select className="input" value={form.contributed_by}
                                    onChange={e => setForm(p => ({
                                        ...p, contributed_by: e.target.value }))}
                                    required>
                                    <option value="">Select member...</option>
                                    {shareholders.map(s => (
                                        <option key={s.id} value={s.id}>
                                            {s.first_name} {s.last_name}
                                            {s.percentage
                                                ? ` — ${s.percentage}% shareholding`
                                                : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div>
                            <label className="label">Amount{paidCurrency ? ` (${paidCurrency})` : ''} *</label>
                            <input type="number" className="input" value={form.amount}
                                onChange={e => setForm(p => ({
                                    ...p, amount: e.target.value }))}
                                min="0.01" step="0.01" required />
                        </div>
                        <div>
                            <label className="label">Account</label>
                            <select className="input" value={form.account_id}
                                onChange={e => setForm(p => ({
                                    ...p, account_id: e.target.value }))}>
                                <option value="">Primary Account (default)</option>
                                {accounts.filter(a => a.account_type !== 'SAVINGS').map(a => (
                                    <option key={a.id} value={a.id}>
                                        {a.name} ({a.currency_code})
                                    </option>
                                ))}
                            </select>
                            <p className="text-xs text-gray-400 mt-1">
                                Which account this contribution is paid into — the amount above is in
                                its currency. The money stays there; shares are calculated by converting
                                it into the share price's currency at the rate in effect on the
                                contribution date (no conversion if it is already in that currency).
                            </p>
                        </div>
                        {sideFundActive && (
                            <div>
                                <label className="flex items-center gap-2 text-sm text-gray-700">
                                    <input type="checkbox" checked={includeSideFund}
                                        onChange={e => {
                                            const checked = e.target.checked;
                                            setIncludeSideFund(checked);
                                            if (!checked) setForm(p => ({ ...p, side_fund_amount: '' }));
                                        }} />
                                    This contribution includes a side fund portion
                                </label>
                                {includeSideFund && (
                                    <div className="mt-2">
                                        <label className="label">Side Fund Portion{paidCurrency ? ` (${paidCurrency})` : ''}</label>
                                        <input type="number" className="input" value={form.side_fund_amount}
                                            onChange={e => setForm(p => ({
                                                ...p, side_fund_amount: e.target.value }))}
                                            min="0" step="0.01" max={form.amount || undefined}
                                            placeholder="0.00" />
                                        <p className="text-xs text-gray-400 mt-1">
                                            Sliced out of the total above and credited to this member's own side fund dues.
                                        Only possible when the side fund is kept in {paidCurrency || 'this currency'}.
                                        </p>
                                    </div>
                                )}
                            </div>
                        )}
                        <div>
                            <label className="flex items-center gap-2 text-sm text-gray-700">
                                <input type="checkbox" checked={includeSavings}
                                    onChange={e => {
                                        const checked = e.target.checked;
                                        setIncludeSavings(checked);
                                        if (!checked) setForm(p => ({ ...p, savings_amount: '' }));
                                    }} />
                                This contribution includes a savings portion
                            </label>
                            {includeSavings && (
                                <div className="mt-2">
                                    <label className="label">Savings Portion{paidCurrency ? ` (${paidCurrency})` : ''}</label>
                                    <input type="number" className="input" value={form.savings_amount}
                                        onChange={e => setForm(p => ({
                                            ...p, savings_amount: e.target.value }))}
                                        min="0" step="0.01" max={form.amount || undefined}
                                        placeholder="0.00" />
                                    <p className="text-xs text-gray-400 mt-1">
                                        Sliced out of the total above and credited to this member's {paidCurrency} savings balance.
                                        {!hasSavingsInCurrency && paidCurrency && (
                                            <span className="block text-amber-700 mt-1">
                                                There is no {paidCurrency} Savings account yet — add one on the Accounts page first.
                                            </span>
                                        )}
                                    </p>
                                </div>
                            )}
                        </div>
                        {depositActive && (
                            <div>
                                <label className="flex items-center gap-2 text-sm text-gray-700">
                                    <input type="checkbox" checked={includeDeposit}
                                        onChange={e => {
                                            const checked = e.target.checked;
                                            setIncludeDeposit(checked);
                                            if (!checked) setForm(p => ({ ...p, deposit_amount: '' }));
                                        }} />
                                    This contribution includes a deposit portion
                                </label>
                                {includeDeposit && (
                                    <div className="mt-2">
                                        <label className="label">Deposit Portion{paidCurrency ? ` (${paidCurrency})` : ''}</label>
                                        <input type="number" className="input" value={form.deposit_amount}
                                            onChange={e => setForm(p => ({
                                                ...p, deposit_amount: e.target.value }))}
                                            min="0" step="0.01" max={form.amount || undefined}
                                            placeholder="0.00" />
                                        <p className="text-xs text-gray-400 mt-1">
                                            Sliced out of the total above and tracked as this member's deposit — posted
                                            into the account deposits are activated against, doesn't count toward shareholding.
                                        </p>
                                    </div>
                                )}
                            </div>
                        )}
                        {(includeSideFund || includeSavings || includeDeposit) && (
                            <p data-review-note className="text-xs text-gray-400 -mt-2">
                                Contribution recorded: <strong>{contributionRemainder.toFixed(2)}</strong>
                            </p>
                        )}
                        <div>
                            <label className="label">Contribution Date *</label>
                            <input type="date" className="input"
                                value={form.contribution_date}
                                max={new Date().toISOString().slice(0, 10)}
                                onChange={e => setForm(p => ({
                                    ...p, contribution_date: e.target.value }))}
                                required />
                        </div>
                        {openPledges.length > 0 && (
                            <div>
                                <label className="label" htmlFor="contrib-pledge">This pays a pledge</label>
                                <select id="contrib-pledge" className="input" value={form.pledge_id}
                                    onChange={e => setForm(p => ({ ...p, pledge_id: e.target.value }))}>
                                    <option value="">No — not for a particular pledge</option>
                                    {openPledges.map(pl => (
                                        <option key={pl.id} value={pl.id}>
                                            {pl.goal_title} — {pl.period}{pl.iteration === 2 ? ' (round 2)' : ''} · {pl.reference_code} · owes {formatNumber(pl.owed)} {pl.currency_code}{pl.waiting_claim ? ' · says paid' : ''}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-xs text-gray-400 mt-1">
                                    The contribution pays this pledge (up to what is still owed; any rest shows as "without a pledge").
                                    It must go into an account in the pledge's currency. A payment after the deadline is fined as usual (round 1).
                                </p>
                            </div>
                        )}
                        {goals.length > 0 && !form.pledge_id && (
                            <div>
                                <label className="label">Capital goal</label>
                                <select className="input" value={form.capital_goal_id}
                                    onChange={e => setForm(p => ({ ...p, capital_goal_id: e.target.value }))}>
                                    <option value="">The primary goal for the date (automatic)</option>
                                    {goalsForDate.map(g => (
                                        <option key={g.id} value={g.id}>
                                            {g.title} ({g.goal_type === 'PRIMARY' ? 'primary' : 'secondary'}, {g.currency_code})
                                        </option>
                                    ))}
                                </select>
                                <p className="text-xs text-gray-400 mt-1">
                                    A contribution counts towards one goal only. It pays the member's own pledge for that
                                    month only if the pledge was made on or before the contribution date; anything else
                                    shows on the goal as "without a pledge".
                                </p>
                            </div>
                        )}
                        <div>
                            <label className="label">Category *</label>
                            <select className="input" value={form.category_id}
                                onChange={e => setForm(p => ({
                                    ...p, category_id: e.target.value }))}
                                required>
                                <option value="">Select category...</option>
                                {financeCategories.map(c => (
                                    <option key={c.id} value={c.id}>
                                        {c.full_path || c.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="label">Notes</label>
                            <textarea className="input" rows={2} value={form.notes}
                                onChange={e => setForm(p => ({
                                    ...p, notes: e.target.value }))} />
                        </div>
                        <DocumentPicker value={docs} onChange={setDocs} />
                        <div className="flex justify-end gap-3 pt-2">
                            <button type="button" onClick={onClose}
                                className="btn-secondary">Cancel</button>
                            <button type="submit" disabled={loading}
                                className="btn-primary">
                                {loading ? 'Recording...' : 'Record Contribution'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
};

// ============================================================
// RECORD EXPENSE MODAL
// ============================================================
const ExpenseModal = ({ isOpen, onClose, onSuccess, categories, accounts }) => {
    const [form, setForm] = useState({
        account_id: '', amount: '', category_id: '',
        description: '', value_date: '', project_id: ''
    });
    const [loading, setLoading] = useState(false);
    const [error,   setError]   = useState(null);
    const [docs, setDocs] = useState([]); // v1.78.0 — supporting documents (optional)
    // v1.85.0 — open projects on their own (a project inside an investment
    // is paid through the investment's Fund instead)
    const [projects, setProjects] = useState([]);
    useEffect(() => {
        if (!isOpen) return;
        projectsAPI.getOptions({ standalone: 1 }).then(r => setProjects(r.data.data || [])).catch(() => setProjects([]));
    }, [isOpen]);
    // v1.81.0 — unfinished input kept and put back
    const [draftValue, setDraftValue] = useDraftFields({ form: [form, setForm], docs: [docs, setDocs] });
    const draft = useFormDraft('transaction:expense', draftValue, setDraftValue, { enabled: isOpen, title: 'Record expense', page: '/transactions?new=expense' });

    if (!isOpen) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            // v1.70.0 — tax treatment + supplier withholding (see TaxFields)
            const res = await transactionsAPI.recordExpense({ ...expenseTaxPayload(form), document_ids: documentIdsOf(docs) });
            if (res?.data?.data?.withholding) window.alert(res.data.message);
            draft.clear();
            onSuccess();
            onClose();
            setDocs([]);
            setForm({ account_id: '', amount: '', category_id: '',
                description: '', value_date: '', project_id: '' });
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    const financeCategories = categories.filter(c => c.module === 'FINANCE');

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={onClose} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4">
                        Record Expense
                    </h2>
                    <DraftNotice draft={draft} money className="mb-4" />
                    {error && (
                        <div className="mb-4">
                            <ErrorMessage message={error} onDismiss={() => setError(null)} />
                        </div>
                    )}
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label className="label">Account *</label>
                            <select className="input" value={form.account_id}
                                onChange={e => setForm(p => ({
                                    ...p, account_id: e.target.value }))}
                                required>
                                <option value="">Select account...</option>
                                {accounts.map(a => (
                                    <option key={a.id} value={a.id}>
                                        {a.name} ({a.currency_code})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="label">Amount *</label>
                            <input type="number" className="input" value={form.amount}
                                onChange={e => setForm(p => ({
                                    ...p, amount: e.target.value }))}
                                min="0.01" step="0.01" required />
                        </div>
                        <div>
                            <label className="label">Category *</label>
                            <select className="input" value={form.category_id}
                                onChange={e => setForm(p => ({
                                    ...p, category_id: e.target.value }))}
                                required>
                                <option value="">Select category...</option>
                                {financeCategories.map(c => (
                                    <option key={c.id} value={c.id}>
                                        {c.full_path || c.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="label">Description *</label>
                            <input type="text" className="input" value={form.description}
                                onChange={e => setForm(p => ({
                                    ...p, description: e.target.value }))}
                                required />
                        </div>
                        <div>
                            <label className="label">Date *</label>
                            <input type="date" className="input" value={form.value_date}
                                max={new Date().toISOString().slice(0, 10)}
                                onChange={e => setForm(p => ({
                                    ...p, value_date: e.target.value }))}
                                required />
                        </div>
                        {(() => {
                            const code = (accounts.find(a => String(a.id) === String(form.account_id)) || {}).currency_code;
                            const list = projects.filter(p => !code || p.currency_code === code);
                            if (!projects.length) return null;
                            return (
                                <div>
                                    <label className="label">Project (optional)</label>
                                    <select className="input" value={form.project_id}
                                        onChange={e => setForm(p => ({ ...p, project_id: e.target.value }))}>
                                        <option value="">Not for a project</option>
                                        {list.map(p => <option key={p.id} value={p.id}>{p.name} ({p.reference_code})</option>)}
                                    </select>
                                    <p className="text-xs text-gray-400 mt-1">Projects on their own, in the account's currency. A project inside an investment is paid through the investment's Fund.</p>
                                </div>
                            );
                        })()}
                        <ExpenseTaxFields form={form} setForm={setForm}
                            currencyCode={(accounts.find(a => String(a.id) === String(form.account_id)) || {}).currency_code} />
                        <DocumentPicker value={docs} onChange={setDocs} label="Receipt / invoice" />
                        <div className="flex justify-end gap-3 pt-2">
                            <button type="button" onClick={onClose}
                                className="btn-secondary">Cancel</button>
                            <button type="submit" disabled={loading}
                                className="btn-primary">
                                {loading ? 'Recording...' : 'Record Expense'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
};

// ============================================================
// REQUEST REVERSAL MODAL (v1.72.0 — was "Reverse Transaction")
// Treasurer only (matches the backend's requireRoles(['Treasurer'])
// gate on POST /transactions/:id/reverse).
//
// Since v1.72.0 pressing the button no longer posts the reversal
// straight away. It files a REQUEST, and a second person (Treasurer,
// Assistant Treasurer, Director or Admin — never the person who asked,
// unless they are an Admin) approves it on the "Reversal requests" tab.
// Only then is the equal-and-opposite entry posted; nothing in the
// ledger is ever silently altered.
//
// When the entry belongs to an investment or money market fund the
// server also works out what the reversal will do to that record
// (e.g. "fund balance 7,050,000 → 4,050,000") and, for a bond coupon
// or treasury-bill maturity, reverses all of its linked entries
// together. That explanation is shown here once the request is filed.
// ============================================================
const ReverseTransactionModal = ({ transaction, onClose, onSuccess }) => {
    const [reason, setReason]   = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError]     = useState(null);
    const [result, setResult]   = useState(null); // { message, effect_summary, linked_count }

    if (!transaction) return null;

    const close = () => {
        setReason('');
        setError(null);
        setResult(null);
        onClose();
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        try {
            const res = await transactionsAPI.reverse(transaction.id, { reason });
            setResult({ message: res.data.message, ...(res.data.data || {}) });
            onSuccess();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto">
            <div className="fixed inset-0 bg-black bg-opacity-40" onClick={close} />
            <div className="flex min-h-full items-center justify-center p-4">
                <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-1">
                        {result ? 'Reversal requested' : 'Request a reversal'}
                    </h2>
                    {!result && (
                        <p className="text-sm text-gray-400 mb-4">
                            Someone else must approve this before anything is posted. Once
                            approved, a new equal-and-opposite entry is added — the original
                            ({transaction.reference_code}) is never deleted or edited.
                        </p>
                    )}
                    <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                        <p className="text-gray-500">{transaction.description}</p>
                        <p className="font-semibold text-gray-900 mt-1">
                            {transaction.currency_code} {parseFloat(transaction.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        </p>
                    </div>
                    {error && (
                        <div className="mb-4">
                            <ErrorMessage message={error} onDismiss={() => setError(null)} />
                        </div>
                    )}
                    {result ? (
                        <div className="space-y-3">
                            <p className="text-sm text-gray-700">{result.message}</p>
                            {result.effect_summary && (
                                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
                                    <p className="font-medium mb-1">What it will change once approved</p>
                                    <p>{result.effect_summary}</p>
                                </div>
                            )}
                            <div className="flex justify-end pt-2">
                                <button type="button" onClick={close} className="btn-primary">Done</button>
                            </div>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="label">Reason for Reversal *</label>
                                <textarea className="input" rows={3} value={reason}
                                    onChange={e => setReason(e.target.value)}
                                    placeholder="Why is this transaction being reversed?"
                                    required />
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button type="button" onClick={close}
                                    className="btn-secondary">Cancel</button>
                                <button type="submit" disabled={loading || !reason.trim()}
                                    className="btn-danger">
                                    {loading ? 'Checking...' : 'Request reversal'}
                                </button>
                            </div>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};

// ============================================================
// REVERSAL REQUESTS TAB (v1.72.0)
// Lists reversal requests, waiting ones first. On a waiting request:
//   • someone other than the requester (Treasurer, Assistant Treasurer,
//     Director, Admin) sees Approve and Refuse;
//   • the requester sees Withdraw instead (an Admin may also approve
//     their own — the one exception to the "four eyes" rule).
// Approving posts the reversal (and any linked entries) at once.
// ============================================================
const REVERSAL_APPROVER_ROLES = ['Treasurer', 'Assistant Treasurer', 'Director', 'Admin'];

const ReversalRequestsTab = ({ requests, loading, onChanged, setError }) => {
    const { user, hasRole } = useAuth();
    const confirm = useConfirm();
    const [busy, setBusy] = useState(null);
    const [notice, setNotice] = useState(null);
    const isApprover = hasRole(REVERSAL_APPROVER_ROLES);
    const isAdmin = hasRole('Admin');

    const run = async (id, fn) => {
        setBusy(id);
        setNotice(null);
        try {
            const res = await fn();
            setNotice(res?.data?.message || null);
            onChanged();
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setBusy(null);
        }
    };

    const approve = async (r) => {
        const ok = await confirm({
            title: 'Approve reversal',
            message: `Post the reversal of ${r.reference_code} now?` +
                (r.effect_summary ? ` It will also: ${r.effect_summary}.` : '') +
                ' This cannot be undone.',
            confirmLabel: 'Approve and post',
        });
        if (ok) run(r.id, () => transactionsAPI.approveReversalRequest(r.id));
    };
    const refuse = async (r) => {
        const note = await confirm({
            title: 'Refuse reversal', message: `Why is the reversal of ${r.reference_code} being refused?`,
            requireInput: true, inputLabel: 'Reason', confirmLabel: 'Refuse', danger: true,
        });
        if (note) run(r.id, () => transactionsAPI.rejectReversalRequest(r.id, { note }));
    };
    const withdraw = async (r) => {
        const ok = await confirm({
            title: 'Withdraw request', message: `Withdraw your request to reverse ${r.reference_code}?`,
            confirmLabel: 'Withdraw', danger: true,
        });
        if (ok) run(r.id, () => transactionsAPI.rejectReversalRequest(r.id, {}));
    };

    const columns = [
        {
            header: 'Entry',
            render: r => (
                <div>
                    <p className="font-mono text-xs font-medium text-primary-700">{r.reference_code}</p>
                    <p className="text-sm text-gray-900 truncate max-w-[16rem]" title={r.description}>{r.description}</p>
                    <p className="text-xs text-gray-400">{r.account_name} · {formatDate(r.value_date)}</p>
                    <p className="text-xs text-gray-500 mt-1">
                        Asked by {r.requested_by_name} · {formatDate(r.requested_at)}
                    </p>
                </div>
            ),
        },
        {
            header: 'Amount',
            render: r => (
                <span className="text-sm font-semibold text-gray-900 whitespace-nowrap">
                    {r.currency_code} {parseFloat(r.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </span>
            ),
        },
        {
            header: 'Reason & effect',
            render: r => (
                <div className="min-w-[14rem] max-w-sm whitespace-normal">
                    <p className="text-sm text-gray-700">{r.reason}</p>
                    {r.effect_summary && (
                        <p className="text-xs text-blue-700 mt-1">{r.effect_summary}</p>
                    )}
                    {r.decision_note && (
                        <p className="text-xs text-red-600 mt-1">Note: {r.decision_note}</p>
                    )}
                </div>
            ),
        },
        {
            header: 'Status',
            render: r => (
                <div className="text-xs text-gray-500 space-y-1">
                    <StatusBadge status={r.status} label={r.status === 'PENDING' ? 'Waiting' : null} />
                    {r.decided_by_name && <p>by {r.decided_by_name}</p>}
                    {r.reversal_reference && <p className="font-mono">{r.reversal_reference}</p>}
                </div>
            ),
        },
        {
            header: '',
            render: r => {
                if (r.status !== 'PENDING') return null;
                const mine = Number(r.requested_by) === Number(user?.id);
                return (
                    <div className="flex flex-col items-stretch gap-1.5 min-w-[6.5rem]">
                        {isApprover && (!mine || isAdmin) && (
                            <>
                                <button disabled={busy === r.id} onClick={() => approve(r)}
                                    className="btn-primary text-xs px-3 py-1.5">Approve</button>
                                <button disabled={busy === r.id} onClick={() => refuse(r)}
                                    className="btn-secondary text-xs px-3 py-1.5">Refuse</button>
                            </>
                        )}
                        {mine && (
                            <button disabled={busy === r.id} onClick={() => withdraw(r)}
                                className="btn-secondary text-xs px-3 py-1.5">Withdraw</button>
                        )}
                        {mine && !isAdmin && (
                            <span className="text-[11px] text-gray-400 whitespace-normal">Waiting for someone else to approve</span>
                        )}
                    </div>
                );
            },
        },
    ];

    return (
        <div>
            {notice && (
                <div className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
                    {notice}
                </div>
            )}
            <DataTable
                columns={columns}
                data={requests}
                loading={loading}
                emptyMessage="No reversal requests yet"
            />
        </div>
    );
};

// ============================================================
// MAIN TRANSACTIONS PAGE
// ============================================================
const TransactionsPage = () => {
    const { hasPermission, hasRole } = useAuth();
    const [transactions, setTransactions] = useState([]);
    const [accounts,     setAccounts]     = useState([]);
    const [categories,   setCategories]   = useState([]);
    const [pagination,   setPagination]   = useState(null);
    const [loading,      setLoading]      = useState(true);
    const [error,        setError]        = useState(null);
    const [page,         setPage]         = useState(1);
    const [showContrib,  setShowContrib]  = useState(false);
    const [showExpense,  setShowExpense]  = useState(false);
    const [showMenu,     setShowMenu]     = useState(false);
    // v1.71.0 — opened from the "+ New" menu (?new=contribution / ?new=expense)
    useNewParam((kind) => {
        if (!hasPermission('FINANCE_TRANSACTION_CREATE')) return;
        if (kind === 'contribution') setShowContrib(true);
        if (kind === 'expense') setShowExpense(true);
    });
    const [shareholders, setShareholders] = useState([]);
    const [preview,      setPreview]      = useState(null);
    const [reversing,    setReversing]    = useState(null);
    const [detailId,     setDetailId]     = useState(null); // v1.78.0 — transaction detail window
    const [analytics,        setAnalytics]        = useState(null);
    const [analyticsLoading, setAnalyticsLoading] = useState(true);
    const [exportingCsv,     setExportingCsv]     = useState(false);
    // v1.72.0 — "Ledger" and "Reversal requests" tabs (?tab=reversals)
    const [activeTab,  setActiveTab]  = useTabParam('ledger');
    const [revRequests, setRevRequests] = useState([]);
    const [revLoading,  setRevLoading]  = useState(false);
    const canSeeReversals = hasRole(REVERSAL_APPROVER_ROLES);
    const loadReversalRequests = useCallback(async () => {
        if (!canSeeReversals) return;
        setRevLoading(true);
        try {
            const res = await transactionsAPI.getReversalRequests();
            setRevRequests(res.data.data || []);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setRevLoading(false);
        }
    }, [canSeeReversals]);
    useEffect(() => { loadReversalRequests(); }, [loadReversalRequests]);
    const pendingReversals = revRequests.filter(r => r.status === 'PENDING').length;

    // Filters — v1.80.0: investment_id (also from the address, e.g. the
    // "Open in Transactions" link on an investment's page)
    const [searchParams] = useSearchParams();
    const [filters, setFilters] = useState({
        account_id: '', inflow_type: '', from_date: '', to_date: '',
        investment_id: searchParams.get('investment_id') || '',
        // v1.92.0 — a code from a printed document (/find/<code>)
        search: searchParams.get('search') || '',
    });
    const [investmentOptions, setInvestmentOptions] = useState([]);
    useEffect(() => {
        investmentsAPI.getAll({ limit: 200 }).then(r => setInvestmentOptions(r.data.data || [])).catch(() => setInvestmentOptions([]));
    }, []);

    const loadTransactions = useCallback(async () => {
        try {
            setLoading(true);
            const params = { page, limit: 20, ...filters };
            Object.keys(params).forEach(k => !params[k] && delete params[k]);
            const res = await transactionsAPI.getAll(params);
            setTransactions(res.data.data);
            setPagination(res.data.meta?.pagination);
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, [page, filters]);

    useEffect(() => {
        loadTransactions();
        accountsAPI.getAll().then(r => setAccounts(r.data.data)).catch(() => {});
        categoriesAPI.getAll({ flat: true }).then(r => setCategories(r.data.data)).catch(() => {});
        usersAPI.getShareholders().then(r => setShareholders(r.data.data || [])).catch(() => {});
    }, [loadTransactions]);

    // Analytics (Income vs Expense chart + quarter callouts) — depends
    // only on the filters, never on `page`, since it summarizes every
    // matching row, not just the visible page of 20.
    useEffect(() => {
        setAnalyticsLoading(true);
        const params = { ...filters };
        Object.keys(params).forEach(k => !params[k] && delete params[k]);
        transactionsAPI.getAnalytics(params)
            .then(res => setAnalytics(res.data.data))
            .catch(() => setAnalytics(null))
            .finally(() => setAnalyticsLoading(false));
    }, [filters]);

    // --------------------------------------------------------
    // EXPORT FUNCTIONS — must be inside TransactionsPage
    // --------------------------------------------------------
    const handleExportCsv = async () => {
        setExportingCsv(true);
        try {
            const params = { ...filters };
            Object.keys(params).forEach(k => !params[k] && delete params[k]);
            const res = await transactionsAPI.exportCsv(params);
            downloadBlob(res.data, `transactions-${new Date().toISOString().slice(0, 10)}.csv`);
        } catch (err) {
            setError(await getBlobErrorMessage(err));
        } finally {
            setExportingCsv(false);
        }
    };

    const handleExportAll = () => {
        const html = transactionTemplate(transactions, {
            accountName: filters.account_id
                ? accounts.find(a => String(a.id) === filters.account_id)?.name || 'All Accounts'
                : 'All Accounts',
            period: filters.from_date && filters.to_date
                ? `${filters.from_date} to ${filters.to_date}`
                : new Date().toLocaleDateString('en-GB'),
        });
        printDocument(html, 'Transaction Ledger');
    };

    const handleExportSingle = (tx) => {
        const html = transactionTemplate(tx);
        printDocument(html, tx.reference_code);
    };

    const columns = [
        {
            header: 'Reference',
            render: row => (
                <div>
                    <button
                        onClick={() => setDetailId(row.id)}
                        className="font-mono text-xs font-medium text-primary-700
                            hover:underline"
                        title="Open — details, connected documents, print"
                    >
                        {row.reference_code}
                    </button>
                    {row.public_id && (
                        <div className="font-mono text-[10px] text-gray-400" title="Public ID — searchable">
                            {row.public_id}
                        </div>
                    )}
                </div>
            ),
        },
        {
            header: 'Description',
            render: row => (
                <div>
                    <p className="text-sm font-medium text-gray-900 truncate max-w-xs">
                        {row.description}
                    </p>
                    <p className="text-xs text-gray-400">{row.account_name}</p>
                </div>
            ),
        },
        {
            header: 'Type',
            render: row => (
                <span className="text-xs text-gray-600">
                    {getInflowTypeLabel(row.inflow_type)}
                </span>
            ),
        },
        {
            // v1.78.0 — how many documents are connected (click to see / connect)
            header: 'Docs',
            render: row => (
                <LinkCount count={row.document_count} onClick={() => setDetailId(row.id)}
                    title={row.document_refs ? `Connected: ${row.document_refs}` : 'No document connected — click to connect one'} />
            ),
        },
        {
            header: 'Category',
            render: row => (
                <span className="text-xs text-gray-500">
                    {row.category_trail || row.category_name}
                    {row.investment_id && (
                        <span className="block mt-0.5">
                            <Link to={`/investments/${row.investment_id}`} className="text-indigo-700 hover:underline">↳ {row.investment_name}</Link>{' '}
                            {row.inflow_type === 'EXPENSE' && <CostTypeBadge value={row.investment_cost_type} />}
                        </span>
                    )}
                </span>
            ),
        },
        {
            header: 'Amount',
            render: row => (
                <span className={`font-semibold text-sm ${
                    row.transaction_type === 'CREDIT' ||
                    row.transaction_type === 'REVERSAL_CREDIT'
                        ? 'text-green-600' : 'text-red-600'
                }`}>
                    {row.transaction_type === 'CREDIT' ||
                     row.transaction_type === 'REVERSAL_CREDIT' ? '+' : '-'}
                    {row.currency_code} {parseFloat(row.amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </span>
            ),
        },
        {
            header: 'Balance After',
            render: row => (
                <span className="text-sm text-gray-600">
                    {row.currency_code} {parseFloat(row.balance_after).toLocaleString('en-US', { maximumFractionDigits: 2 })}
                </span>
            ),
        },
        {
            header: 'Date',
            render: row => (
                <span className="text-sm text-gray-500">
                    {formatDate(row.value_date)}
                </span>
            ),
        },
        {
            header: 'Status',
            render: row => (
                <div className="flex flex-col items-start gap-1">
                    <StatusBadge status={row.status} />
                    {/* v1.72.0 — a reversal has been asked for and is waiting for approval */}
                    {row.reversal_pending && (
                        <StatusBadge status="PENDING" label="Reversal requested" />
                    )}
                </div>
            ),
        },
        {
            header: '',
            render: row => (
                <div className="flex items-center gap-1.5">
                    <button
                        onClick={() => handleExportSingle(row)}
                        className="p-1.5 rounded-lg bg-gray-50 text-gray-500
                            hover:bg-gray-100 transition-colors"
                        title="Export this transaction"
                    >
                        <ArrowDownTrayIcon className="h-4 w-4" />
                    </button>
                    {hasRole('Treasurer') && !row.is_reversal && !row.is_reversed && !row.reversal_pending && (
                        <button
                            onClick={() => setReversing(row)}
                            className="p-1.5 rounded-lg bg-red-50 text-red-600
                                hover:bg-red-100 transition-colors"
                            title="Request a reversal of this transaction (someone else approves it)"
                        >
                            <ArrowUturnLeftIcon className="h-4 w-4" />
                        </button>
                    )}
                </div>
            ),
        },
    ];

    return (
        <div>
            <PageHeader
                title="Transactions"
                subtitle="Complete financial transaction ledger"
                actions={
                    <div className="flex gap-2">
                        <button
                            onClick={handleExportAll}
                            className="btn-secondary flex items-center gap-2"
                            title="Open a printable ledger document for the current filters"
                        >
                            <PrinterIcon className="h-4 w-4" />
                            Print
                        </button>
                        <button
                            onClick={handleExportCsv}
                            disabled={exportingCsv}
                            className="btn-secondary flex items-center gap-2"
                            title="Download every transaction matching the current filters as a CSV file — clear all filters first for the complete general ledger"
                        >
                            <ArrowDownTrayIcon className="h-4 w-4" />
                            {exportingCsv ? 'Exporting...' : 'Export CSV'}
                        </button>
                        {hasPermission('FINANCE_TRANSACTION_CREATE') && (
                            <div style={{ position: 'relative' }}>
                                <button
                                    onClick={() => setShowMenu(!showMenu)}
                                    className="btn-primary flex items-center gap-2"
                                >
                                    <PlusIcon className="h-4 w-4" />
                                    Record
                                </button>
                                {showMenu && (
                                    <>
                                        <div
                                            style={{
                                                position: 'fixed', inset: 0, zIndex: 10
                                            }}
                                            onClick={() => setShowMenu(false)}
                                        />
                                        <div style={{
                                            position: 'absolute', right: 0, top: '100%',
                                            marginTop: '4px', backgroundColor: 'white',
                                            borderRadius: '8px', boxShadow:
                                                '0 4px 20px rgba(0,0,0,0.12)',
                                            border: '1px solid #e5e7eb',
                                            zIndex: 20, minWidth: '160px',
                                            overflow: 'hidden',
                                        }}>
                                            <button
                                                onClick={() => {
                                                    setShowContrib(true);
                                                    setShowMenu(false);
                                                }}
                                                style={{
                                                    display: 'block', width: '100%',
                                                    padding: '10px 16px', textAlign: 'left',
                                                    fontSize: '13px', color: '#374151',
                                                    background: 'none', border: 'none',
                                                    cursor: 'pointer',
                                                }}
                                                onMouseEnter={e => {
                                                    e.currentTarget.style.backgroundColor = '#f9fafb';
                                                }}
                                                onMouseLeave={e => {
                                                    e.currentTarget.style.backgroundColor = 'transparent';
                                                }}
                                            >
                                                Record Contribution
                                            </button>
                                            <button
                                                onClick={() => {
                                                    setShowExpense(true);
                                                    setShowMenu(false);
                                                }}
                                                style={{
                                                    display: 'block', width: '100%',
                                                    padding: '10px 16px', textAlign: 'left',
                                                    fontSize: '13px', color: '#374151',
                                                    background: 'none', border: 'none',
                                                    cursor: 'pointer',
                                                }}
                                                onMouseEnter={e => {
                                                    e.currentTarget.style.backgroundColor = '#f9fafb';
                                                }}
                                                onMouseLeave={e => {
                                                    e.currentTarget.style.backgroundColor = 'transparent';
                                                }}
                                            >
                                                Record Expense
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                }
            />

            {error && (
                <div className="mb-4">
                    <ErrorMessage message={error} onDismiss={() => setError(null)} />
                </div>
            )}

            {canSeeReversals && (
                <div className="tab-bar" role="tablist">
                    <button
                        onClick={() => setActiveTab('ledger')}
                        className={`tab ${activeTab === 'ledger' ? 'tab-active' : ''}`}
                    >
                        Ledger
                    </button>
                    <button
                        onClick={() => setActiveTab('reversals')}
                        className={`tab ${activeTab === 'reversals' ? 'tab-active' : ''}`}
                    >
                        Reversal requests
                        {pendingReversals > 0 && (
                            <span className="tab-count-alert">{pendingReversals}</span>
                        )}
                    </button>
                </div>
            )}

            {canSeeReversals && activeTab === 'reversals' ? (
                <ReversalRequestsTab
                    requests={revRequests}
                    loading={revLoading}
                    onChanged={() => { loadReversalRequests(); loadTransactions(); }}
                    setError={setError}
                />
            ) : (
            <>
            <IncomeExpenseCharts analytics={analytics} loading={analyticsLoading} />

            {/* Filters */}
            <div className="card mb-6">
                <div className="flex items-center gap-2 mb-3">
                    <FunnelIcon className="h-4 w-4 text-gray-400" />
                    <span className="text-sm font-medium text-gray-600">Filters</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <select className="input" value={filters.account_id}
                        onChange={e => setFilters(p => ({
                            ...p, account_id: e.target.value }))}>
                        <option value="">All Accounts</option>
                        {accounts.map(a => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                        ))}
                    </select>
                    <select className="input" value={filters.inflow_type}
                        onChange={e => setFilters(p => ({
                            ...p, inflow_type: e.target.value }))}>
                        <option value="">All Types</option>
                        <option value="CONTRIBUTION">Contribution</option>
                        <option value="EXPENSE">Expense</option>
                        <option value="TRANSFER_IN">Transfer In</option>
                        <option value="TRANSFER_OUT">Transfer Out</option>
                        <option value="GRANT">Grant</option>
                        <option value="LOAN_RECEIVED">Loan Received</option>
                        <option value="INVESTMENT_RETURN">Investment Return</option>
                    </select>
                    <select className="input" value={filters.investment_id}
                        onChange={e => setFilters(p => ({ ...p, investment_id: e.target.value }))}>
                        <option value="">All investments and none</option>
                        <option value="any">Any investment</option>
                        {investmentOptions.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                    <input type="date" className="input" value={filters.from_date}
                        onChange={e => setFilters(p => ({
                            ...p, from_date: e.target.value }))} />
                    <input type="date" className="input" value={filters.to_date}
                        onChange={e => setFilters(p => ({
                            ...p, to_date: e.target.value }))} />
                </div>
                <div className="flex justify-end mt-3">
                    <button
                        onClick={() => {
                            setFilters({ account_id: '', inflow_type: '',
                                from_date: '', to_date: '', investment_id: '' });
                            setPage(1);
                        }}
                        className="text-sm text-gray-500 hover:text-gray-700"
                    >
                        Clear filters
                    </button>
                </div>
            </div>

            {filters.search && (
                <p className="mb-3 text-sm text-gray-600">
                    Showing the code <span className="font-mono font-semibold">{filters.search}</span>{' '}
                    <button type="button" className="underline text-gray-500" onClick={() => { setFilters(p => ({ ...p, search: '' })); setPage(1); }}>show all</button>
                </p>
            )}

            <DataTable
                columns={columns}
                data={transactions}
                loading={loading}
                emptyMessage="No transactions found"
                searchable
                searchPlaceholder="Search transactions..."
                pagination={pagination}
                onPageChange={setPage}
            />
            </>
            )}

            <ContributionModal
                isOpen={showContrib}
                onClose={() => setShowContrib(false)}
                onSuccess={loadTransactions}
                categories={categories}
                shareholders={shareholders}
                accounts={accounts}
            />
            
            <ExpenseModal
                isOpen={showExpense}
                onClose={() => setShowExpense(false)}
                onSuccess={loadTransactions}
                categories={categories}
                accounts={accounts}
            />

            <DocumentPreviewModal preview={preview} onClose={() => setPreview(null)} />
            <TransactionDetailModal
                transactionId={detailId}
                onClose={() => setDetailId(null)}
                onPrint={(tx) => { setDetailId(null); setPreview({ html: transactionTemplate(tx), title: tx.reference_code }); }}
                onChanged={(id, docs) => setTransactions(list => list.map(t => (t.id === id ? {
                    ...t, document_count: docs.length,
                    document_refs: docs.map(d => d.reference_code).join(', ') || null,
                } : t)))}
            />

            <ReverseTransactionModal
                transaction={reversing}
                onClose={() => setReversing(null)}
                onSuccess={() => { loadTransactions(); loadReversalRequests(); }}
            />
        </div>
    );
};

export default TransactionsPage;