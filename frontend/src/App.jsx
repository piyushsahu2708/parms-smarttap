import { Component, Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import api from './api';

const PublicHub = lazy(() => import('./pages/PublicHub'));
const Login = lazy(() => import('./pages/Login'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const RequestAccount = lazy(() => import('./pages/RequestAccount'));
const OwnerDashboard = lazy(() => import('./pages/OwnerDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));

function decodeJwtPayload(token) {
  try {
    const payloadPart = token.split('.')[1];
    if (!payloadPart) return null;
    const normalized = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(normalized));
  } catch {
    return null;
  }
}

function resolveApiPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) {
    return path;
  }
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

function AdminRoute({ children }) {
  const initialToken = localStorage.getItem('parms_access_token');
  const [status, setStatus] = useState(() => (initialToken ? 'checking' : 'unauthorized'));
  const checkedRef = useRef(false);

  useEffect(() => {
    const currentToken = localStorage.getItem('parms_access_token');
    if (!currentToken) {
      setStatus('unauthorized');
      return;
    }

    const payload = decodeJwtPayload(currentToken);
    const hasAdminClaim = Boolean(
      payload?.is_staff || payload?.is_superuser || payload?.role === 'admin'
    );

    if (!hasAdminClaim) {
      setStatus('forbidden');
      return;
    }

    if (checkedRef.current) return;
    checkedRef.current = true;

    let active = true;
    api
      .get(resolveApiPath('/admin/shops/'), {
        headers: { Authorization: `Bearer ${currentToken}` },
      })
      .then(() => {
        if (active) setStatus('allowed');
      })
      .catch((err) => {
        if (!active) return;
        const code = err?.response?.status;
        if (code === 401) {
          localStorage.removeItem('parms_access_token');
          localStorage.removeItem('parms_refresh_token');
          setStatus('unauthorized');
        } else if (code === 403) {
          setStatus('forbidden');
        } else {
          setStatus('allowed');
        }
      });

    return () => {
      active = false;
    };
  }, []);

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

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Suspense
          fallback={
            <div className="min-h-screen bg-slate-950 p-6 text-slate-300">
              Loading Parms SmartTap...
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/s/:code" element={<PublicHub />} />
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:uid/:token" element={<ResetPassword />} />
            <Route path="/request" element={<RequestAccount />} />
            <Route path="/app/*" element={<OwnerDashboard />} />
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
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  );
}