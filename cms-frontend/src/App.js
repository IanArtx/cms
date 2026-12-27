// ============================================================
// APP.JS
// Main application router.
// ============================================================

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './contexts/AuthContext';
import { BrandingProvider } from './contexts/BrandingContext';
import { ThemeProvider } from './contexts/ThemeContext'; // v1.71.0
import { ConfirmProvider } from './contexts/ConfirmContext';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';

// Auth Pages
import LoginPage       from './pages/auth/LoginPage';
import RegisterPage    from './pages/auth/RegisterPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import ResetPasswordPage  from './pages/auth/ResetPasswordPage';
import EmailChangeLinkPage from './pages/auth/EmailChangeLinkPage'; // v1.75.0

// App Pages
import DashboardPage    from './pages/dashboard/DashboardPage';
// v1.96.0 — the redesigned phone-first places
import HomePage         from './pages/home/HomePage';
import StandingPage     from './pages/home/StandingPage';
import TodoPage         from './pages/home/TodoPage';
import AlertsPage       from './pages/home/AlertsPage';
import MenuPage         from './pages/home/MenuPage';
import PledgeChatPage   from './pages/capitalGoals/PledgeChatPage';
import ReserveAnswerPage from './pages/capitalGoals/ReserveAnswerPage'; // v1.97.0
import AccountsPage     from './pages/accounts/AccountsPage';
import TransactionsPage from './pages/transactions/TransactionsPage';
import TransfersPage    from './pages/transfers/TransfersPage';
import GrantsPage from './pages/grants/GrantsPage';
import LoansPage from './pages/loans/LoansPage';
import LoanDetailPage from './pages/loans/LoanDetailPage';
import InvestmentsPage from './pages/investments/InvestmentsPage';
import InvestmentDetailPage from './pages/investments/InvestmentDetailPage';
import ProjectsPage from './pages/projects/ProjectsPage'; // v1.85.0
import ProjectDetailPage from './pages/projects/ProjectDetailPage'; // v1.85.0
import MmfDetailPage from './pages/mmf/MmfDetailPage';
import StatisticsRoutes from './pages/statistics/StatisticsRoutes'; // v1.99.0
import BudgetPage from './pages/budget/BudgetPage'; // v1.99.0
import CapitalGoalsPage from './pages/capitalGoals/CapitalGoalsPage';
import CapitalGoalDetailPage from './pages/capitalGoals/CapitalGoalDetailPage';
import MyCapitalCallsPage from './pages/capitalGoals/MyCapitalCallsPage';
import CapitalCallDetailPage from './pages/capitalGoals/CapitalCallDetailPage';
import PaymentAcknowledgementsPage from './pages/paymentAcknowledgements/PaymentAcknowledgementsPage';
import ChartOfAccountsPage from './pages/reports/ChartOfAccountsPage';
import GeneralLedgerPage from './pages/reports/GeneralLedgerPage';
import RecordChecksPage from './pages/reports/RecordChecksPage'; // v1.72.0
import MoneyApprovalsPage from './pages/moneyApprovals/MoneyApprovalsPage'; // v1.73.0
import EventsPage from './pages/events/EventsPage';
import MeetingsPage from './pages/meetings/MeetingsPage'; // v1.79.0
import LawsPage from './pages/laws/LawsPage'; // v1.94.0
import ESignConsentsPage from './pages/esignConsents/ESignConsentsPage'; // v1.95.0
import MeetingDetailPage from './pages/meetings/MeetingDetailPage';
import NewMeetingPage from './pages/meetings/own/NewMeetingPage'; // v1.101.0
import MeetingPaperPage from './pages/meetings/own/MeetingPaperPage';
import EarlierPage from './pages/meetings/own/EarlierPage';
import { TypePage } from './pages/meetings/own/Types';
import ResolutionDetailPage from './pages/meetings/ResolutionDetailPage';
import DocumentsPage from './pages/documents/DocumentsPage';
import ReportsPage from './pages/reports/ReportsPage';
import UsersPage from './pages/users/UsersPage';
import MemberPortfolioPage from './pages/users/MemberPortfolioPage';
import ProfilePage from './pages/profile/ProfilePage';
import GenerateDocumentPage from './pages/documents/GenerateDocumentPage';
import DraftsPage from './pages/drafts/DraftsPage'; // v1.81.0 — unfinished forms
import SettingsPage from './pages/settings/SettingsPage';
import VerifyEmailPage from './pages/auth/VerifyEmailPage';
import PendingApprovalPage from './pages/auth/PendingApprovalPage';
import ConsentPage from './pages/auth/ConsentPage';
import DividendsPage from './pages/dividends/DividendsPage';
import ShareCapitalPage from './pages/shareCapital/ShareCapitalPage';
import TaxPage from './pages/tax/TaxPage'; // v1.70.0
import SavingsPage from './pages/savings/SavingsPage';
import SideFundPage from './pages/sideFund/SideFundPage';
import FinesPage from './pages/fines/FinesPage';
import DepositsPage from './pages/deposits/DepositsPage';
import AboutPage from './pages/about/AboutPage';
import RequisitionsPage from './pages/requisitions/RequisitionsPage';
import ServiceFeesPage from './pages/serviceFees/ServiceFeesPage';
import ServiceFeeAgreementDetailPage from './pages/serviceFees/ServiceFeeAgreementDetailPage';
import AuditManagementPage from './pages/audit/AuditManagementPage';
import AuditorPortalPage from './pages/audit/AuditorPortalPage';
import AuditReviewPage from './pages/audit/AuditReviewPage';
import FindPage from './pages/find/FindPage'; // v1.92.0 — the QR code on a printed document opens /find/<code>
import { BackupsPage, BackupPage } from './pages/backups/BackupsPages'; // v1.102.0
import { HowOftenPage, PlacesPage, ConnectPage, ApprovePage } from './pages/backups/SetupPages';
import { PasswordPage, PutBackInfoPage } from './pages/backups/PasswordPages';
import PutBackPage from './pages/backups/PutBackPage';
import DrawDocuments from './pages/backups/DrawDocuments';
import MaintenanceGate from './components/maintenance/MaintenanceGate'; // v1.74.0

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry:                1,
            refetchOnWindowFocus: false,
            staleTime:            5 * 60 * 1000,
        },
    },
});

function App() {
    return (
        // v1.74.0 — outermost on purpose: while the system is under
        // maintenance, members get only the maintenance page and nothing
        // below this line even loads.
        <MaintenanceGate>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <AuthProvider>
              <BrandingProvider>
              <ConfirmProvider>
                <BrowserRouter>
                    <Routes>
                        {/* Public routes */}
                        <Route path="/login"    element={<LoginPage />} />
                        <Route path="/register" element={<RegisterPage />} />
                        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                        <Route path="/reset-password"  element={<ResetPasswordPage />} />
                        {/* v1.75.0 — the two links an email change sends (public: the
                            person may be signed out, or on another device) */}
                        <Route path="/confirm-email-change" element={<EmailChangeLinkPage mode="confirm" />} />
                        <Route path="/cancel-email-change"  element={<EmailChangeLinkPage mode="cancel" />} />
                        {/* Also public — was previously nested inside the protected
                            layout below, which meant an unauthenticated user
                            clicking their verification email link got bounced to
                            /login before ever reaching this page. */}
                        <Route path="/verify-email" element={<VerifyEmailPage />} />
                        {/* v1.102.0 — a backup put back into a new, empty system (nobody can
                            sign in there yet), and the page a backup uses to draw documents */}
                        <Route path="/put-back" element={<PutBackPage />} />
                        <Route path="/draw-documents" element={<DrawDocuments />} />

                        {/* Protected, but deliberately OUTSIDE AppLayout — a
                            zero-role account has no Sidebar/TopBar to show.
                            AppLayout.jsx redirects here for any such account;
                            this route renders standalone, same shape as the
                            public auth pages above it. */}
                        <Route
                            path="/pending-approval"
                            element={
                                <ProtectedRoute>
                                    <PendingApprovalPage />
                                </ProtectedRoute>
                            }
                        />

                        {/* Same reasoning as /pending-approval above — a
                            role-assigned-but-not-yet-consented account has no
                            Sidebar/TopBar to show either, so this renders
                            standalone too, right after the pending-approval
                            step in the same onboarding chain (Section 4.29). */}
                        <Route
                            path="/consent"
                            element={
                                <ProtectedRoute>
                                    <ConsentPage />
                                </ProtectedRoute>
                            }
                        />

                        {/* Protected routes — all inside AppLayout */}
                        <Route
                            path="/"
                            element={
                                <ProtectedRoute>
                                    <AppLayout />
                                </ProtectedRoute>
                            }
                        >
                            <Route index element={<HomePage />} />
                            {/* v1.96.0 — the company dashboard (was the home page) */}
                            <Route path="company" element={<DashboardPage />} />
                            <Route path="standing" element={<StandingPage />} />
                            <Route path="todo" element={<TodoPage />} />
                            <Route path="alerts" element={<AlertsPage />} />
                            <Route path="menu" element={<MenuPage />} />
                            <Route path="accounts" element={<AccountsPage />} />
                            <Route path="transactions" element={<TransactionsPage />} />
                            <Route path="transfers" element={<TransfersPage />} />
                            <Route path="grants" element={<GrantsPage />} />
                            <Route path="loans" element={<LoansPage />} />
                            <Route path="loans/received/:id" element={<LoanDetailPage loanType="received" />} />
                            <Route path="loans/given/:id" element={<LoanDetailPage loanType="given" />} />
                            <Route path="investments" element={<InvestmentsPage />} />
                            <Route path="investments/:id" element={<InvestmentDetailPage />} />
                            <Route path="projects" element={<ProjectsPage />} />
                            <Route path="projects/:id" element={<ProjectDetailPage />} />
                            {/* v1.60.0 — MMF's own list page folded into the unified
                                Investments page; redirect any old bookmark/link. The
                                detail page (topup/withdrawal/interest/fee actions) stays. */}
                            <Route path="mmf" element={<Navigate to="/investments" replace />} />
                            <Route path="mmf/:id" element={<MmfDetailPage />} />
                            <Route path="capital-goals" element={<CapitalGoalsPage />} />
                            {/* v1.43.0 Capital Goal Calls — static segments (my-calls,
                                monthly-calls/:id) before the dynamic capital-goals/:id;
                                React Router v6 ranks by specificity regardless of
                                declaration order, but kept in this order for clarity. */}
                            <Route path="capital-goals/my-calls" element={<MyCapitalCallsPage />} />
                            {/* v1.96.0 — pledging as a short conversation */}
                            <Route path="capital-goals/pledge" element={<PledgeChatPage />} />
                            <Route path="capital-goals/pledge/:callId" element={<PledgeChatPage />} />
                            <Route path="capital-goals/reserve/:requestId" element={<ReserveAnswerPage />} />
                            <Route path="capital-goals/monthly-calls/:id" element={<CapitalCallDetailPage />} />
                            <Route path="capital-goals/:id" element={<CapitalGoalDetailPage />} />
                            <Route path="events" element={<EventsPage />} />
                            <Route path="meetings" element={<MeetingsPage />} />
                            <Route path="laws" element={<LawsPage />} />
                            <Route path="esign-consents" element={<ESignConsentsPage />} />
                            {/* v1.81.0 — old notifications linked here without a number */}
                            <Route path="meetings/resolutions" element={<Navigate to="/meetings?tab=resolutions" replace />} />
                            <Route path="meetings/resolutions/:rid" element={<ResolutionDetailPage />} />
                            {/* v1.101.0 — the company's own meetings */}
                            <Route path="meetings/new" element={<NewMeetingPage />} />
                            <Route path="meetings/earlier" element={<EarlierPage />} />
                            <Route path="meetings/types" element={<Navigate to="/meetings?tab=types" replace />} />
                            <Route path="meetings/types/new" element={<TypePage />} />
                            <Route path="meetings/types/:tid" element={<TypePage />} />
                            <Route path="meetings/:id/agenda" element={<MeetingPaperPage kind="agenda" />} />
                            <Route path="meetings/:id/minutes" element={<MeetingPaperPage kind="minutes" />} />
                            <Route path="meetings/:id" element={<MeetingDetailPage />} />
                            <Route path="find/:code" element={<FindPage />} />
                            <Route path="documents/generate" element={<GenerateDocumentPage />} />
                            <Route path="documents" element={<DocumentsPage />} />
                            <Route path="drafts" element={<DraftsPage />} />
                            {/* v1.81.0 — one page per document category */}
                            <Route path="documents/category/:categoryId" element={<DocumentsPage />} />
                            <Route path="statistics/*" element={<StatisticsRoutes />} />
                            <Route path="budget" element={<BudgetPage />} />
                            <Route path="reports" element={<ReportsPage />} />
                            <Route path="reports/chart-of-accounts" element={<ChartOfAccountsPage />} />
                            <Route path="reports/general-ledger" element={<GeneralLedgerPage />} />
                            <Route path="reports/record-checks" element={<RecordChecksPage />} />
                            <Route path="money-approvals" element={<MoneyApprovalsPage />} />
                            <Route path="users" element={<UsersPage />} />
                            <Route path="users/:id/portfolio" element={<MemberPortfolioPage />} />
                            <Route path="portfolio" element={<MemberPortfolioPage />} />
                            <Route path="profile" element={<ProfilePage />} />
                            <Route path="settings" element={<SettingsPage />} />
                            {/* v1.102.0 — backups */}
                            <Route path="backups" element={<BackupsPage />} />
                            <Route path="backups/how-often" element={<HowOftenPage />} />
                            <Route path="backups/places" element={<PlacesPage />} />
                            <Route path="backups/connect/:kind" element={<ConnectPage />} />
                            <Route path="backups/approve/:id" element={<ApprovePage />} />
                            <Route path="backups/password" element={<PasswordPage />} />
                            <Route path="backups/put-back" element={<PutBackInfoPage />} />
                            <Route path="backups/:id" element={<BackupPage />} />
                            <Route path="dividends" element={<DividendsPage />} />
                            <Route path="share-capital" element={<ShareCapitalPage />} />
                            <Route path="tax" element={<TaxPage />} />
                            <Route path="savings" element={<SavingsPage />} />
                            <Route path="side-fund" element={<SideFundPage />} />
                            <Route path="fines" element={<FinesPage />} />
                            <Route path="deposits" element={<DepositsPage />} />
                            <Route path="about" element={<AboutPage />} />
                            <Route path="requisitions" element={<RequisitionsPage />} />
                            <Route path="service-fees" element={<ServiceFeesPage />} />
                            <Route path="service-fees/agreements/:id" element={<ServiceFeeAgreementDetailPage />} />
                            <Route path="payment-acknowledgements" element={<PaymentAcknowledgementsPage />} />
                            <Route path="audit" element={
                                <ProtectedRoute requiredRole="Auditor">
                                    <AuditorPortalPage />
                                </ProtectedRoute>
                            } />
                            <Route path="audit-management" element={
                                <ProtectedRoute requiredRole="Admin">
                                    <AuditManagementPage />
                                </ProtectedRoute>
                            } />
                            <Route path="audit-review" element={
                                <ProtectedRoute requiredRole={['Director', 'Secretary']}>
                                    <AuditReviewPage />
                                </ProtectedRoute>
                            } />
                        </Route>

                        {/* Catch all */}
                        <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                </BrowserRouter>
              </ConfirmProvider>
              </BrandingProvider>
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
        </MaintenanceGate>
    );
}

export default App;