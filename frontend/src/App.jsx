import { Component, Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { Toaster } from '@/components/ui/sonner';
import api from './api';
import InstallBanner from './components/InstallBanner';

const PublicHub = lazy(() => import('./pages/PublicHub'));
const ReviewHelper = lazy(() => import('./pages/ReviewHelper'));
const Login = lazy(() => import('./pages/Login'));
const RegisterOwner = lazy(() => import('./pages/RegisterOwner'));
const RegisterEmployee = lazy(() => import('./pages/RegisterEmployee'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const TermsOfService = lazy(() => import('./pages/TermsOfService'));
const Grievance = lazy(() => import('./pages/Grievance'));
const OwnerDashboard = lazy(() => import('./pages/OwnerDashboard'));
const EmployeeDashboard = lazy(() => import('./pages/EmployeeDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));

function resolveApiPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) {
    return path;
  }
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

function clearAuthStorage() {
  localStorage.removeItem('parms_access_token');
  localStorage.removeItem('parms_refresh_token');
  localStorage.removeItem('parms_role');
  sessionStorage.removeItem('parms_admin_verified_token');
}

function AdminRoute({ children }) {
  const token = localStorage.getItem('parms_access_token');
  const alreadyVerified =
    Boolean(token) && sessionStorage.getItem('parms_admin_verified_token') === token;

  const [status, setStatus] = useState(() => {
    if (!token) return 'unauthorized';
    if (alreadyVerified) return 'allowed';
    return 'checking';
  });

  useEffect(() => {
    const currentToken = localStorage.getItem('parms_access_token');
    if (!currentToken) {
      setStatus('unauthorized');
      return;
    }

    if (sessionStorage.getItem('parms_admin_verified_token') === currentToken) {
      setStatus('allowed');
      return;
    }

    let active = true;
    api
      .get(resolveApiPath('/admin/shops/'), {
        headers: { Authorization: `Bearer ${currentToken}` },
      })
      .then(() => {
        if (!active) return;
        sessionStorage.setItem('parms_admin_verified_token', currentToken);
        localStorage.setItem('parms_role', 'admin');
        setStatus('allowed');
      })
      .catch((err) => {
        if (!active) return;
        const code = err?.response?.status;
        if (code === 401) {
          clearAuthStorage();
          setStatus('unauthorized');
        } else if (code === 403) {
          localStorage.setItem('parms_role', 'owner');
          setStatus('forbidden');
        } else {
          setStatus('forbidden');
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  if (status === 'checking') {
    return (
      <div className="min-h-screen bg-[#040b16] p-6 text-xs tracking-[0.2em] text-[#D4A72C]">
        VERIFYING ADMIN ACCESS...
      </div>
    );
  }

  if (status === 'forbidden') {
    return <Navigate to="/app" replace />;
  }

  if (status === 'unauthorized') {
    return <Navigate to="/login" replace />;
  }

  return children;
}

function EmployeeRoute({ children }) {
  const token = localStorage.getItem('parms_access_token');
  const [state, setState] = useState(() => (!token ? 'unauthorized' : 'checking'));

  useEffect(() => {
    const currentToken = localStorage.getItem('parms_access_token');
    if (!currentToken) {
      setState('unauthorized');
      return;
    }

    let active = true;
    api
      .get(resolveApiPath('/auth/me/'), {
        headers: { Authorization: `Bearer ${currentToken}` },
      })
      .then((res) => {
        if (!active) return;
        const { role, approval_status, is_staff, is_superuser } = res?.data || {};
        if (is_staff || is_superuser || role === 'admin') {
          localStorage.setItem('parms_role', 'admin');
          setState('admin');
          return;
        }
        if (role === 'employee' && approval_status === 'approved') {
          localStorage.setItem('parms_role', 'employee');
          setState('allowed');
          return;
        }
        localStorage.setItem('parms_role', 'owner');
        setState('owner');
      })
      .catch((err) => {
        if (!active) return;
        if (err?.response?.status === 401) {
          clearAuthStorage();
          setState('unauthorized');
        } else {
          setState('owner');
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  if (state === 'checking') {
    return (
      <div className="min-h-screen bg-[#070D17] p-6 text-xs tracking-[0.2em] text-emerald-300">
        VERIFYING EMPLOYEE ACCESS...
      </div>
    );
  }

  if (state === 'unauthorized') return <Navigate to="/login" replace />;
  if (state === 'admin') return <Navigate to="/admin" replace />;
  if (state === 'owner') return <Navigate to="/app" replace />;
  return children;
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-slate-950 p-6 text-rose-300">
          <h1 className="text-lg font-bold">Frontend Error</h1>
          <pre className="mt-3 whitespace-pre-wrap rounded-xl border border-rose-900 bg-slate-900 p-4 text-xs">
            {String(this.state.error?.stack || this.state.error)}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

function PageTransition({ children }) {
  const location = useLocation();
  return (
    <div key={location.pathname} className="page-enter min-h-screen">
      {children}
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <BrowserRouter>
        <Toaster richColors position="top-center" />
        <Suspense
          fallback={
            <div className="min-h-screen bg-slate-950 p-6 text-slate-300">
              Loading Parms SmartTap...
            </div>
          }
        >
          <PageTransition>
            <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/s/:code" element={<PublicHub />} />
            <Route path="/r/:code" element={<ReviewHelper />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register/owner" element={<RegisterOwner />} />
            <Route path="/register/employee" element={<RegisterEmployee />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:uid/:token" element={<ResetPassword />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/grievance" element={<Grievance />} />
            <Route path="/app/*" element={<OwnerDashboard />} />
            <Route
              path="/employee/*"
              element={
                <EmployeeRoute>
                  <EmployeeDashboard />
                </EmployeeRoute>
              }
            />
            <Route
              path="/admin/*"
              element={
                <AdminRoute>
                  <AdminDashboard />
                </AdminRoute>
              }
            />
            <Route path="*" element={<Navigate to="/login" replace />} />
            </Routes>
          </PageTransition>
        </Suspense>
        <InstallBanner />
      </BrowserRouter>
    </ErrorBoundary>
    </MotionConfig>
  );
}