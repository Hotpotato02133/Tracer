import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuditLogPage } from './pages/AuditLogPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { SandboxPage } from './pages/SandboxPage';
import { SecretsVaultPage } from './pages/SecretsVaultPage';

export function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Navigate to="/sandbox" replace />} />
        <Route path="/sandbox" element={<SandboxPage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/vault" element={<SecretsVaultPage />} />
        <Route path="/audit" element={<AuditLogPage />} />
        <Route path="*" element={<Navigate to="/sandbox" replace />} />
      </Routes>
    </Layout>
  );
}
