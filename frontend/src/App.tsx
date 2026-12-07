import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import Navigation from '@/components/Navigation';
import LoadingState from '@/components/LoadingState';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { clearStoredUserProfile, onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';
import { clearAuthToken, getAuthSessionGeneration, getAuthToken, invalidateAuthSessionChecks } from '@/lib/authToken';
import { clearSessionAccountKeys } from '@/lib/accountKey';
import { clearStoredVaultKdfMaterial } from '@/lib/vaultCrypto';
import { isDocsPreviewEnabled } from '@/lib/docsPreview';
import { apiUrl } from '@/lib/apiBase';
import { CLIPBOARD_WARNING_EVENT } from '@/lib/clipboardSecurity';

const LandingPage = lazy(() => import('@/pages/LandingPage'));
const loadSignInPages = () => import('@/pages/SignInPages');
const LoginPage = lazy(() => loadSignInPages().then(({ LoginPage }) => ({ default: LoginPage })));
const LoginTwoFactorPage = lazy(() => loadSignInPages().then(({ LoginTwoFactorPage }) => ({ default: LoginTwoFactorPage })));
const SignupPage = lazy(() => import('@/pages/SignupPage'));
const PricingAccessPage = lazy(() => import('@/pages/PricingAccessPage'));
const PricingCheckoutPage = lazy(() => import('@/pages/PricingCheckoutPage'));
const ContactSalesPage = lazy(() => import('@/pages/ContactSalesPage'));
const PublicFeaturePage = lazy(() => import('@/pages/PublicFeaturePage'));
const AutofillFeaturePage = lazy(() => import('@/pages/features/AutofillFeaturePage'));
const DocsPage = lazy(() => import('@/pages/DocsPage'));
const LegalPage = lazy(() => import('@/pages/LegalPage'));
const Vault = lazy(() => import('@/pages/Vault'));
const SharedSecretView = lazy(() => import('@/pages/SharedSecretView'));
const DashboardLayout = lazy(() => import('@/pages/dashboard/DashboardLayout'));
const DashboardOverview = lazy(() => import('@/pages/dashboard/DashboardOverview'));
const OrganizationsPage = lazy(() => import('@/pages/dashboard/OrganizationsPage'));
const AdminConsolePage = lazy(() => import('@/pages/dashboard/AdminConsolePage'));
const PasswordGenerator = lazy(() => import('@/pages/dashboard/PasswordGenerator'));
const SecurityReport = lazy(() => import('@/pages/dashboard/SecurityReport'));
const PasskeysPage = lazy(() => import('@/pages/dashboard/PasskeysPage'));
const SettingsPage = lazy(() => import('@/pages/dashboard/SettingsPage'));
const DevicesPage = lazy(() => import('@/pages/dashboard/DevicesPage'));
const ActivityPage = lazy(() => import('@/pages/dashboard/ActivityPage'));
const ImportExport = lazy(() => import('@/pages/dashboard/ImportExport'));
const PasswordHistory = lazy(() => import('@/pages/dashboard/PasswordHistory'));
const BreachMonitor = lazy(() => import('@/pages/dashboard/BreachMonitor'));
const TravelMode = lazy(() => import('@/pages/dashboard/TravelMode'));
const SecretSharing = lazy(() => import('@/pages/dashboard/SecretSharing'));
const AISecurityAdvisor = lazy(() => import('@/pages/dashboard/AISecurityAdvisor'));
const EmergencyAccess = lazy(() => import('@/pages/dashboard/EmergencyAccess'));

const hasActiveSession = () => Boolean(getAuthToken());

function isAuthScreenPath(pathname: string) {
  return /^\/(login|signup|register)(\/|$)/i.test(pathname);
}

function isWorkspacePath() {
  return /^\/dashboard(\/|$)/.test(window.location.pathname);
}

function RouteLoader({ nested = false }: { nested?: boolean }) {
  return (
    <LoadingState fullScreen={!nested} workspace={nested}
      title={nested ? 'Opening your workspace' : 'Opening ZeroKey'}
      description="Getting your page ready." />
  );
}

function PageSuspense({ children, nested = false }: { children: ReactNode; nested?: boolean }) {
  const { pathname } = useLocation();
  return (
    <Suspense key={pathname} fallback={<RouteLoader nested={nested} />}>
      {children}
    </Suspense>
  );
}

function AppRoutes() {
  const navigate = useNavigate();
  const [docsPreviewMode] = useState(isDocsPreviewEnabled);
  const { lock, isUnlocked } = useVaultKey();
  const [isAuthenticated, setIsAuthenticated] = useState(() => docsPreviewMode || (!isAuthScreenPath(window.location.pathname) && hasActiveSession()));
  const sessionActive = useRef(isAuthenticated);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const sessionCheckRef = useRef<{ generation: number; task: Promise<void> } | null>(null);
  const activeProfileEmailRef = useRef(readStoredUserProfile().email);

  const handleLogin = (_rememberSession = true) => {
    void _rememberSession;
    sessionActive.current = true;
    setIsAuthenticated(true);
  };

  const handleLogout = useCallback((options?: { skipServer?: boolean }) => {
    if (docsPreviewMode) {
      setIsAuthenticated(true);
      return;
    }
    if (!sessionActive.current) return;
    sessionActive.current = false;
    clearAuthToken();
    setIsAuthenticated(false);
    navigate('/login', { replace: true });
    clearSessionAccountKeys();
    clearStoredVaultKdfMaterial();
    for (const key of ['zerokey_security_report_cache_v1', 'zerokey_local_activity_events', 'zerokey_local_password_history_events']) {
      try { window.localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ }
    }
    clearStoredUserProfile();
    lock({ clearQuickUnlock: true });
    if (!options?.skipServer) {
      setIsSigningOut(true);
      void axios.post(apiUrl('/api/auth/logout'), {}, {
        timeout: 10000,
        validateStatus: status => status === 200 || status === 401,
      }).catch(() => {
        toast.warning('Vault closed on this tab. Server sign-out could not be confirmed.');
      }).finally(() => {
        setIsSigningOut(false);
      });
    }
  }, [docsPreviewMode, lock, navigate]);

  useEffect(() => onUserProfileUpdated(() => {
    activeProfileEmailRef.current = readStoredUserProfile().email;
  }), []);

  useEffect(() => {
    const onClipboardWarning = (event: Event) => {
      const custom = event as CustomEvent<{ message?: string }>;
      const message = String(custom.detail?.message || '').trim();
      if (!message) return;
      toast.warning(message);
    };

    window.addEventListener(CLIPBOARD_WARNING_EVENT, onClipboardWarning as EventListener);
    return () => {
      window.removeEventListener(CLIPBOARD_WARNING_EVENT, onClipboardWarning as EventListener);
    };
  }, []);

  const confirmWorkspaceSession = useCallback((expectedGeneration = getAuthSessionGeneration()) => {
    if (docsPreviewMode || !sessionActive.current || !isWorkspacePath() || expectedGeneration !== getAuthSessionGeneration()) return;
    if (sessionCheckRef.current?.generation === expectedGeneration) return;

    const task: Promise<void> = axios.get(apiUrl('/api/auth/session/status'), {
      timeout: 10000,
      validateStatus: (status) => status === 204 || status === 401,
    }).then(({ status }) => {
      if (!sessionActive.current || expectedGeneration !== getAuthSessionGeneration() || !isWorkspacePath()) return;
      if (status === 401) {
        handleLogout({ skipServer: true });
        toast.error('Your account session ended. Please sign in again.');
      }
    }).catch(() => {
      // A failed network or server check does not establish session expiry.
    }).finally(() => {
      if (sessionCheckRef.current?.task === task) sessionCheckRef.current = null;
    });
    sessionCheckRef.current = { generation: expectedGeneration, task };
  }, [docsPreviewMode, handleLogout]);

  useEffect(() => {
    if (docsPreviewMode) return undefined;

    const onForeground = () => {
      if (document.visibilityState === 'visible' && isAuthenticated) confirmWorkspaceSession();
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || !event.key.startsWith('zerokey_')) return;
      const nextEmail = readStoredUserProfile().email;
      const changedAccount = nextEmail !== activeProfileEmailRef.current;
      activeProfileEmailRef.current = nextEmail;
      if (!changedAccount) return;
      invalidateAuthSessionChecks();
      lock({ clearQuickUnlock: true });
      if (isWorkspacePath()) {
        toast.info('Account session changed in another tab. Vault locked for safety.');
        confirmWorkspaceSession();
      }
    };

    window.addEventListener('focus', onForeground);
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', onForeground);
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('storage', onStorage);
    };
  }, [confirmWorkspaceSession, docsPreviewMode, isAuthenticated, lock]);

  useEffect(() => {
    const requests = new WeakMap<object, { generation: number; workspace: boolean }>();
    const requestId = axios.interceptors.request.use((config) => {
      requests.set(config, { generation: getAuthSessionGeneration(), workspace: isWorkspacePath() });
      return config;
    });
    const responseId = axios.interceptors.response.use(
      undefined,
      (error) => {
        const request = error?.config && requests.get(error.config);
        // A request started by an old workspace or sign-in attempt cannot clear a new session.
        if (error?.response?.status === 401 && request?.workspace && isAuthenticated) {
          confirmWorkspaceSession(request.generation);
        }
        return Promise.reject(error);
      },
    );

    return () => {
      axios.interceptors.request.eject(requestId);
      axios.interceptors.response.eject(responseId);
    };
  }, [confirmWorkspaceSession, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !isUnlocked || docsPreviewMode) return undefined;

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void axios.get(apiUrl('/api/activity/summary'), {
        timeout: 10000,
      }).catch(() => {
        // 401 handling is centralized in interceptor.
      });
    }, 30000);

    return () => {
      window.clearInterval(heartbeat);
    };
  }, [docsPreviewMode, isAuthenticated, isUnlocked]);

  const renderPublicPage = useCallback((page: ReactNode) => (
    <>
      <Navigation isAuthenticated={isAuthenticated} onLogout={handleLogout} />
      <div id="public-page-content" tabIndex={-1}><PageSuspense>{page}</PageSuspense></div>
    </>
  ), [handleLogout, isAuthenticated]);

  return (
      <div className="min-h-screen bg-background">
        <Routes>
          {/* Public Routes */}
          <Route path="/" element={
            isAuthenticated ? (
              <Navigate to="/dashboard" replace />
            ) : (
              renderPublicPage(<LandingPage />)
            )
          } />
          <Route path="/login" element={
            isSigningOut ? (
              <LoadingState fullScreen title="Signing out" description="Closing your account session." />
            ) : isAuthenticated ? (
              <Navigate to="/dashboard" replace />
            ) : (
              <PageSuspense>
                <LoginPage onLogin={handleLogin} />
              </PageSuspense>
            )
          } />
          <Route path="/login/2fa" element={
            <PageSuspense>
              <LoginTwoFactorPage onLogin={handleLogin} />
            </PageSuspense>
          } />
          <Route path="/register" element={<Navigate to="/signup" replace />} />
          <Route path="/signup" element={
            isAuthenticated ? (
              <Navigate to="/dashboard" replace />
            ) : (
              <PageSuspense>
                <SignupPage onLogin={handleLogin} />
              </PageSuspense>
            )
          } />
          <Route path="/pricing/auth" element={<PageSuspense><PricingAccessPage /></PageSuspense>} />
          <Route path="/pricing" element={renderPublicPage(<LandingPage />)} />
          <Route path="/sales" element={renderPublicPage(<ContactSalesPage variant="sales" />)} />
          <Route path="/contact" element={renderPublicPage(<ContactSalesPage variant="contact" />)} />
          <Route path="/pricing/checkout" element={<PageSuspense><PricingCheckoutPage /></PageSuspense>} />
          <Route path="/docs" element={
            renderPublicPage(<DocsPage />)
          } />
          <Route path="/docs/:slug" element={
            renderPublicPage(<DocsPage />)
          } />
          <Route path="/terms" element={
            renderPublicPage(<LegalPage variant="terms" />)
          } />
          <Route path="/privacy" element={
            renderPublicPage(<LegalPage variant="privacy" />)
          } />
          <Route path="/features/autofill" element={
            renderPublicPage(<AutofillFeaturePage />)
          } />
          <Route path="/features/:slug" element={
            renderPublicPage(<PublicFeaturePage />)
          } />
          <Route path="/share/:token" element={<PageSuspense><SharedSecretView /></PageSuspense>} />

          {/* Dashboard Routes */}
          <Route path="/dashboard" element={
            (isAuthenticated || docsPreviewMode)
              ? (
                <Suspense fallback={<RouteLoader />}>
                  <DashboardLayout onLogout={handleLogout} />
                </Suspense>
              )
              : <Navigate to="/login" replace />
          }>
            <Route index element={<PageSuspense nested><DashboardOverview /></PageSuspense>} />
            <Route path="organization" element={<PageSuspense nested><OrganizationsPage /></PageSuspense>} />
            <Route path="admin" element={<PageSuspense nested><AdminConsolePage /></PageSuspense>} />
            <Route path="vault" element={<PageSuspense nested><Vault /></PageSuspense>} />
            <Route path="generator" element={<PageSuspense nested><PasswordGenerator /></PageSuspense>} />
            <Route path="passkeys" element={<PageSuspense nested><PasskeysPage /></PageSuspense>} />
            <Route path="security" element={<PageSuspense nested><SecurityReport /></PageSuspense>} />
            <Route path="breach-monitor" element={<PageSuspense nested><BreachMonitor /></PageSuspense>} />
            <Route path="ai-advisor" element={<PageSuspense nested><AISecurityAdvisor /></PageSuspense>} />
            <Route path="password-history" element={<PageSuspense nested><PasswordHistory /></PageSuspense>} />
            <Route path="travel-mode" element={<PageSuspense nested><TravelMode /></PageSuspense>} />
            <Route path="secret-sharing" element={<PageSuspense nested><SecretSharing /></PageSuspense>} />
            <Route path="emergency-access" element={<PageSuspense nested><EmergencyAccess /></PageSuspense>} />
            <Route path="import-export" element={<PageSuspense nested><ImportExport /></PageSuspense>} />
            <Route path="settings" element={<PageSuspense nested><SettingsPage /></PageSuspense>} />
            <Route path="devices" element={<PageSuspense nested><DevicesPage /></PageSuspense>} />
            <Route path="activity" element={<PageSuspense nested><ActivityPage /></PageSuspense>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <Toaster position="top-right" />
      </div>
  );
}

function App() {
  return <Router><AppRoutes /></Router>;
}

export default App;
