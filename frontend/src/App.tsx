import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import axios from 'axios';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import Navigation from '@/components/Navigation';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { clearStoredUserProfile, onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';
import { clearAuthToken, getAuthToken, storeAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { CLIPBOARD_WARNING_EVENT } from '@/lib/clipboardSecurity';

const LandingPage = lazy(() => import('@/pages/LandingPage'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));
const LoginTwoFactorPage = lazy(() => import('@/pages/LoginTwoFactorPage'));
const SignupPage = lazy(() => import('@/pages/SignupPage'));
const PricingAccessPage = lazy(() => import('@/pages/PricingAccessPage'));
const PricingCheckoutPage = lazy(() => import('@/pages/PricingCheckoutPage'));
const PublicFeaturePage = lazy(() => import('@/pages/PublicFeaturePage'));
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

const AUTH_EXEMPT_ENDPOINTS = [
  '/api/auth/prelogin',
  '/api/auth/login',
  '/api/auth/login/2fa-verify',
  '/api/auth/register',
  '/api/auth/passkeys/login/options',
  '/api/auth/passkeys/login/verify',
  '/api/auth/account-deletion/cancel',
  '/api/auth/recovery/unlock',
  '/api/auth/recovery/reset',
];

function isDocsPreviewEnabled() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('docsPreview') === '1';
}

function isAuthExemptRequest(url: unknown) {
  const value = String(url || '');
  if (!value) return false;
  return AUTH_EXEMPT_ENDPOINTS.some((endpoint) => value.includes(endpoint));
}

function isAuthScreenPath(pathname: string) {
  const safePath = String(pathname || '').toLowerCase();
  return safePath.startsWith('/login') || safePath.startsWith('/signup') || safePath.startsWith('/register');
}

async function warmPersonalDashboardRouteChunks() {
  await Promise.allSettled([
    import('@/pages/dashboard/OrganizationsPage'),
    import('@/pages/dashboard/AdminConsolePage'),
    import('@/pages/Vault'),
    import('@/pages/dashboard/PasswordGenerator'),
    import('@/pages/dashboard/PasskeysPage'),
    import('@/pages/dashboard/SecurityReport'),
    import('@/pages/dashboard/BreachMonitor'),
    import('@/pages/dashboard/AISecurityAdvisor'),
    import('@/pages/dashboard/PasswordHistory'),
    import('@/pages/dashboard/TravelMode'),
    import('@/pages/dashboard/SecretSharing'),
    import('@/pages/dashboard/EmergencyAccess'),
    import('@/pages/dashboard/ImportExport'),
    import('@/pages/dashboard/SettingsPage'),
    import('@/pages/dashboard/DevicesPage'),
    import('@/pages/dashboard/ActivityPage'),
  ]);
}

function RouteLoader({ nested = false }: { nested?: boolean }) {
  return (
    <div
      className={nested
        ? 'flex min-h-[38vh] items-center justify-center p-8'
        : 'flex min-h-screen items-center justify-center bg-[#040914] px-4'}
    >
      <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#070e1d]/90 px-5 py-4 text-sm font-medium text-slate-200 shadow-[0_20px_50px_-30px_rgba(8,145,178,0.45)]">
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-300" />
        Loading secure workspace...
      </div>
    </div>
  );
}

function PageSuspense({ children, nested = false }: { children: ReactNode; nested?: boolean }) {
  return (
    <Suspense fallback={<RouteLoader nested={nested} />}>
      {children}
    </Suspense>
  );
}

function App() {
  const docsPreviewMode = isDocsPreviewEnabled();
  const { lock, isUnlocked } = useVaultKey();
  const [isAuthenticated, setIsAuthenticated] = useState(() => docsPreviewMode || hasActiveSession());
  const sessionExpiredInProgressRef = useRef(false);
  const activeProfileEmailRef = useRef(readStoredUserProfile().email);
  const personalRouteWarmupStartedRef = useRef(false);

  const handleLogin = (_rememberSession = true) => {
    void _rememberSession;
    setIsAuthenticated(true);
  };

  const handleLogout = useCallback((options?: { skipServer?: boolean }) => {
    if (docsPreviewMode) {
      setIsAuthenticated(true);
      return;
    }
    if (!options?.skipServer) {
      void axios.post(apiUrl('/api/auth/logout'), {}).catch(() => {
        // Ignore logout network failures and continue local cleanup.
      });
    }
    setIsAuthenticated(false);
    clearAuthToken();
    clearStoredUserProfile();
    lock({ clearQuickUnlock: true });
  }, [docsPreviewMode, lock]);

  useEffect(() => {
    if (!docsPreviewMode) return;
    storeAuthToken();
  }, [docsPreviewMode]);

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

  useEffect(() => {
    if (docsPreviewMode) return undefined;

    const syncAuthState = () => {
      setIsAuthenticated(hasActiveSession());
    };

    const onFocus = () => {
      syncAuthState();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncAuthState();
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || !event.key.startsWith('zerokey_')) return;
      const nextEmail = readStoredUserProfile().email;
      const changedAccount = nextEmail !== activeProfileEmailRef.current;
      activeProfileEmailRef.current = nextEmail;
      if (changedAccount) {
        lock({ clearQuickUnlock: true });
        toast.info('Account session changed in another tab. Vault locked for safety.');
      }
      syncAuthState();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onStorage);
    };
  }, [docsPreviewMode, lock]);

  useEffect(() => {
    const interceptorId = axios.interceptors.response.use(
      (response) => response,
      (error) => {
        const status = Number(error?.response?.status) || 0;
        const requestUrl = error?.config?.url;
        const responseErrorMessage = String(error?.response?.data?.error || '').toLowerCase();
        const isHeartbeatRequest =
          typeof requestUrl === 'string'
          && requestUrl.includes('/api/activity/summary');
        const isDeviceManagementRequest =
          typeof requestUrl === 'string'
          && requestUrl.includes('/api/devices/');
        const isDeviceAssertionFailure = isDeviceManagementRequest && (
          responseErrorMessage.includes('device assertion')
          || responseErrorMessage.includes('device key binding')
          || responseErrorMessage.includes('device binding')
          || responseErrorMessage.includes('challenge')
        );

        // If vault is locally locked, do not force logout from heartbeat 401.
        // This keeps auto-lock behavior as "lock only", not immediate account termination.
        if (status === 401 && isHeartbeatRequest && !isUnlocked) {
          return Promise.reject(error);
        }

        if (
          status === 401
          && !isDeviceAssertionFailure
          && !isAuthExemptRequest(requestUrl)
          && !docsPreviewMode
          && !sessionExpiredInProgressRef.current
        ) {
          sessionExpiredInProgressRef.current = true;
          handleLogout({ skipServer: true });
          if (!isAuthScreenPath(typeof window !== 'undefined' ? window.location.pathname : '')) {
            toast.error('Session expired. Please login again.');
          }
          window.setTimeout(() => {
            sessionExpiredInProgressRef.current = false;
          }, 1500);
        }

        return Promise.reject(error);
      },
    );

    return () => {
      axios.interceptors.response.eject(interceptorId);
    };
  }, [docsPreviewMode, handleLogout, isUnlocked]);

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

  useEffect(() => {
    if (!(isAuthenticated || docsPreviewMode)) return undefined;
    if (personalRouteWarmupStartedRef.current) return undefined;

    const timerId = window.setTimeout(() => {
      if (personalRouteWarmupStartedRef.current) return;
      personalRouteWarmupStartedRef.current = true;
      void warmPersonalDashboardRouteChunks();
    }, 350);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [docsPreviewMode, isAuthenticated]);

  const renderPublicPage = useCallback((page: ReactNode) => (
    <>
      <Navigation isAuthenticated={isAuthenticated} onLogout={handleLogout} />
      <PageSuspense>{page}</PageSuspense>
    </>
  ), [handleLogout, isAuthenticated]);

  return (
    <Router>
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
            <PageSuspense>
              <LoginPage onLogin={handleLogin} />
            </PageSuspense>
          } />
          <Route path="/login/2fa" element={
            <PageSuspense>
              <LoginTwoFactorPage onLogin={handleLogin} />
            </PageSuspense>
          } />
          <Route path="/register" element={<Navigate to="/signup" replace />} />
          <Route path="/signup" element={
            <PageSuspense>
              <SignupPage onLogin={handleLogin} />
            </PageSuspense>
          } />
          <Route path="/pricing/auth" element={<PageSuspense><PricingAccessPage /></PageSuspense>} />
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
          <Route path="/features/:slug" element={
            renderPublicPage(<PublicFeaturePage />)
          } />
          <Route path="/share/:token" element={<PageSuspense><SharedSecretView /></PageSuspense>} />

          {/* Dashboard Routes */}
          <Route path="/dashboard" element={
            (isAuthenticated || docsPreviewMode)
              ? (
                <PageSuspense>
                  <DashboardLayout onLogout={handleLogout} />
                </PageSuspense>
              )
              : <Navigate to="/login" />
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
    </Router>
  );
}

export default App;
