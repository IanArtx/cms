// The statistics pages (v1.99.0): /statistics and what is under it.
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { OFFICERS } from '../../components/statistics/kit';
import OverviewPage from './OverviewPage';
import { MemberByMemberPage, MembersPage } from './MembersPages';
import MyFiguresPage from './MyFiguresPage';
import GoalFiguresPage from './GoalFiguresPage';
import LookAtPage from './LookAtPage';
import FigurePage from './FigurePage';
import MoneyPage from './MoneyPage'; // v1.100.0
import InvestmentsPage from './InvestmentsPage';
import OfficePage from './OfficePage';
import DeadlinesPage from './DeadlinesPage';
import { HealthPage, UsePage } from './SystemPages';

const StatisticsRoutes = () => {
    const { hasRole } = useAuth();
    return (
        <Routes>
            <Route index element={<OverviewPage />} />
            <Route path="members" element={<MembersPage />} />
            {hasRole(OFFICERS) && <Route path="member-by-member" element={<MemberByMemberPage />} />}
            <Route path="mine" element={<MyFiguresPage />} />
            <Route path="goals" element={<GoalFiguresPage />} />
            <Route path="money" element={<MoneyPage />} />
            <Route path="investments" element={<InvestmentsPage />} />
            <Route path="deadlines" element={<DeadlinesPage />} />
            {hasRole(OFFICERS) && <Route path="office" element={<OfficePage />} />}
            {hasRole(OFFICERS) && <Route path="use" element={<UsePage />} />}
            {hasRole(OFFICERS) && <Route path="health" element={<HealthPage />} />}
            <Route path="look-at" element={<LookAtPage />} />
            <Route path="figure/:key" element={<FigurePage />} />
            <Route path="*" element={<Navigate to="/statistics" replace />} />
        </Routes>
    );
};
export default StatisticsRoutes;
