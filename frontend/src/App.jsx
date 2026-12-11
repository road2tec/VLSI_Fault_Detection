import CircuitTest from './pages/CircuitTest.jsx';
import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { AppProvider, useApp } from './store.jsx';
import Analysis from './pages/Analysis.jsx';
import Calibration from './pages/Calibration.jsx';
import Circuit from './pages/Circuit.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Devices from './pages/Devices.jsx';
import Hardware from './pages/Hardware.jsx';
import History from './pages/History.jsx';
import Live from './pages/Live.jsx';
import Login from './pages/Login.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';
import Simulation from './pages/Simulation.jsx';

function Pages() {
  const { user } = useApp();
  if (!user) return <Login />;
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/live" element={<Live />} />
        <Route path="/simulation" element={<Simulation />} />
        <Route path="/circuit-test" element={<CircuitTest />} />
        <Route path="/circuit" element={<Circuit />} />
        <Route path="/hardware" element={<Hardware />} />
        <Route path="/analysis" element={<Analysis />} />
        <Route path="/history" element={<History />} />
        <Route path="/calibration" element={<Calibration />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/devices" element={<Devices />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  return <AppProvider><Pages /></AppProvider>;
}
