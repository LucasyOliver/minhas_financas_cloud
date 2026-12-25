import { Navigate, Route, Routes } from 'react-router-dom';

import { AuthGuard } from '@/components/auth/AuthGuard';
import { AppShell } from '@/components/layout/AppShell';
import { AccountsPage } from '@/pages/Accounts/AccountsPage';
import { AnalyticsPage } from '@/pages/Analytics/AnalyticsPage';
import { LoginPage } from '@/pages/Auth/LoginPage';
import { BudgetsPage } from '@/pages/Budgets/BudgetsPage';
import { CardsPage } from '@/pages/Cards/CardsPage';
import { CategoriesPage } from '@/pages/Categories/CategoriesPage';
import { DashboardPage } from '@/pages/Dashboard/DashboardPage';
import { GoalsPage } from '@/pages/Goals/GoalsPage';
import { LoansPage } from '@/pages/Loans/LoansPage';
import { IndicatorsPage } from '@/pages/Market/IndicatorsPage';
import { NotesPage } from '@/pages/Notes/NotesPage';
import { ReportDetailPage } from '@/pages/Reports/ReportDetailPage';
import { ReportsPage } from '@/pages/Reports/ReportsPage';
import { SettingsPage } from '@/pages/Settings/SettingsPage';
import { TagsPage } from '@/pages/Tags/TagsPage';
import { TransactionsPage } from '@/pages/Transactions/TransactionsPage';
import { AppStateProvider, useAppState } from '@/stores/appStore';

function CardsRoute() {
  const { openCardExpenseDrawer } = useAppState();
  return (
    <CardsPage onNewCardExpense={(card) => openCardExpenseDrawer(card.id)} />
  );
}

export function App() {
  return (
    <AppStateProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <AuthGuard>
              <AppShell />
            </AuthGuard>
          }
        >
          <Route path="/" element={<DashboardPage />} />
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/cards" element={<CardsRoute />} />
          <Route path="/budgets" element={<BudgetsPage />} />
          <Route path="/goals" element={<GoalsPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/market" element={<IndicatorsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/reports/detail" element={<ReportDetailPage />} />
          <Route path="/categories" element={<CategoriesPage />} />
          <Route path="/tags" element={<TagsPage />} />
          <Route path="/loans" element={<LoansPage />} />
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AppStateProvider>
  );
}
