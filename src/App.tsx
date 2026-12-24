import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { LoginPage } from './pages/LoginPage';
import { Dashboard } from './pages/Dashboard';
import { LoadsPage } from './pages/loads/LoadsPage';
import { CarriersPage } from './pages/CarriersPage';
import { DriversPage } from './pages/DriversPage';
import { TrucksPage } from './pages/TrucksPage';
import { AppLayout } from './components/layout/AppLayout';
import { useAuthStore } from './store/useAuthStore';
import { ApplicationRedirect, ContingencyRedirect, NoShowRedirect } from './pages/redirects/EntityRedirects';

import { useThemeStore } from './store/useThemeStore';
import { RoleGate } from './components/RoleGate';
import { useEffect } from 'react';
import { usePushNotifications } from './hooks/usePushNotifications';
import { PushOnboardingModal } from './components/PushOnboardingModal';
import { ChangePasswordPage } from './pages/ChangePasswordPage';

import { ConfigurationPage } from './pages/ConfigurationPage';

import { UsersPage } from './pages/UsersPage';
import { CarrierDocumentsPage } from './pages/CarrierDocumentsPage';
import { InvoicesPage } from './pages/InvoicesPage';

import { GroupsPage } from './pages/GroupsPage';
import { AutoAcceptCarriersPage } from './pages/AutoAcceptCarriersPage';
import { ApplicationsSummaryPage } from './pages/ApplicationsSummaryPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import NotificationsPage from './pages/NotificationsPage';
import { YardPage } from './pages/YardPage';
import { ControlViajesPage } from './pages/ControlViajesPage';
import { TechnicalCenterSearchPage } from './pages/TechnicalCenterSearchPage';


function App() {
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const isDarkMode = useThemeStore((state) => state.isDarkMode);

  // Initialize push notifications when user is authenticated
  const push = usePushNotifications(!!token);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  // Block navigation if the user is forced to change password
  if (token && user?.mustChangePassword) {
    return <ChangePasswordPage />;
  }

  return (
    <BrowserRouter>
      <PushOnboardingModal
        isAuthenticated={!!token}
        permissionStatus={push.permissionStatus}
        requestPermission={push.requestPermission}
        loading={push.loading}
        requiresStandaloneMode={push.requiresStandaloneMode}
        notSupported={push.notSupported}
      />
      <Routes>
        <Route 
          path="/login" 
          element={!token ? <LoginPage /> : <Navigate to="/" />} 
        />
        
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        
        <Route
          path="/"
          element={
            token ? (
              user?.role === 'PLAYERO' ? (
                <Navigate to="/yard" replace />
              ) : user?.role === 'GAS_STATION' ? (
                <Navigate to="/loads" replace />
              ) : user?.role === 'CONTROL_VIAJES' ? (
                <Navigate to="/control-viajes" replace />
              ) : user?.role === 'TECHNICAL_CENTER' ? (
                <Navigate to="/technical-center-search" replace />
              ) : (
                <AppLayout><Dashboard /></AppLayout>
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />

        
        <Route
          path="/loads/:id?"
          element={token ? <AppLayout><LoadsPage /></AppLayout> : <Navigate to="/login" />}
        />

        {/* El backend manda `link: '/scale'` en las notificaciones de
            Balanza ("🚨 Camión canceló carga"). La pantalla de Balanza es
            /loads (para EMPLOYEE arranca en Asignados). */}
        <Route path="/scale" element={<Navigate to="/loads" replace />} />

        <Route
          path="/notifications"
          element={token ? <AppLayout><NotificationsPage /></AppLayout> : <Navigate to="/login" />}
        />

        <Route
          path="/carriers/:id?"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN', 'OPERATOR', 'LOGISTICS']}>
                  <CarriersPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/drivers/:id?"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN', 'OPERATOR', 'EMPLOYEE', 'CARRIER', 'LOGISTICS']}>
                  <DriversPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/trucks/:id?"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN', 'OPERATOR', 'EMPLOYEE', 'CARRIER', 'LOGISTICS']}>
                  <TrucksPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/users/:id?"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN']}>
                  <UsersPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />



        <Route
          path="/groups/:id?"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN']}>
                  <GroupsPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/applications-summary"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN', 'OPERATOR', 'LOGISTICS']}>
                  <ApplicationsSummaryPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/auto-accept-carriers"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN']}>
                  <AutoAcceptCarriersPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/documents"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN']}>
                  <CarrierDocumentsPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />


        <Route
          path="/invoices/:id?"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN', 'OPERATOR', 'EMPLOYEE', 'CARRIER']}>
                  <InvoicesPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />
        
        <Route
          path="/settings"
          element={token ? <AppLayout><ConfigurationPage /></AppLayout> : <Navigate to="/login" />}
        />

        {/* Redirect Routes for Sub-Entities */}
        <Route
          path="/applications/:id"
          element={token ? <AppLayout><ApplicationRedirect /></AppLayout> : <Navigate to="/login" />}
        />
        <Route
          path="/contingencies/:id"
          element={token ? <AppLayout><ContingencyRedirect /></AppLayout> : <Navigate to="/login" />}
        />
        <Route
          path="/noshows/:id"
          element={token ? <AppLayout><NoShowRedirect /></AppLayout> : <Navigate to="/login" />}
        />

        <Route path="*" element={<Navigate to="/" />} />

        <Route
          path="/yard"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN', 'PLAYERO']}>
                  <YardPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/control-viajes"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['CONTROL_VIAJES', 'OPERATOR', 'ADMIN']}>
                  <ControlViajesPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route
          path="/technical-center-search"
          element={
            token ? (
              <AppLayout>
                <RoleGate allowedRoles={['ADMIN', 'TECHNICAL_CENTER']}>
                  <TechnicalCenterSearchPage />
                </RoleGate>
              </AppLayout>
            ) : <Navigate to="/login" />
          }
        />

        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
