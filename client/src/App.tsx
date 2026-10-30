import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import Layout from './components/Layout';
import { Spinner } from './components/ui';
import CaseDetailPage from './pages/CaseDetailPage';
import DashboardPage from './pages/DashboardPage';
import DefectDetailPage from './pages/DefectDetailPage';
import DefectsPage from './pages/DefectsPage';
import LoginPage from './pages/LoginPage';
import ProjectCasesPage from './pages/ProjectCasesPage';
import ProjectsPage from './pages/ProjectsPage';
import UsersPage from './pages/UsersPage';

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="full-center">
        <Spinner size={40} label="Loading session" />
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:projectId" element={<ProjectCasesPage />} />
        <Route path="/cases/:caseId" element={<CaseDetailPage />} />
        <Route path="/defects" element={<DefectsPage />} />
        <Route path="/defects/:defectId" element={<DefectDetailPage />} />
        <Route path="/users" element={<UsersPage />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route
          path="*"
          element={
            <div className="card empty-state">
              <h2>Page not found</h2>
              <p>The page you requested does not exist.</p>
            </div>
          }
        />
      </Routes>
    </Layout>
  );
}
