import { useCallback, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import SplashBurst from '../components/SplashBurst';
import ParmsLogoMark from '../components/ParmsLogoMark';

function resolveAuthPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) {
    return path;
  }
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function Login() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [checkingSession, setCheckingSession] = useState(() =>
    Boolean(localStorage.getItem('parms_access_token'))
  );
  const authHandledRef = useRef(false);

  const clearSession = useCallback(() => {
    localStorage.removeItem('parms_access_token');
    localStorage.removeItem('parms_refresh_token');
    localStorage.removeItem('parms_role');
    sessionStorage.removeItem('parms_admin_verified_token');
    authHandledRef.current = false;
  }, []);

  const finishRouting = useCallback(
    async (accessToken) => {
      if (authHandledRef.current) return;
      authHandledRef.current = true;

      const headers = { Authorization: `Bearer ${accessToken}` };

      try {
        const meRes = await api.get(resolveAuthPath('/auth/me/'), { headers });
        const { role, approval_status, is_staff, is_superuser } = meRes?.data || {};

        if (is_staff || is_superuser || role === 'admin') {
          localStorage.setItem('parms_role', 'admin');
          sessionStorage.setItem('parms_admin_verified_token', accessToken);
          navigate('/admin', { replace: true });
          return;
        }

        if (role === 'employee') {
          if (approval_status !== 'approved') {
            clearSession();
            setCheckingSession(false);
            setError('Your employee account is pending approval by Parms Admin.');
            return;
          }
          localStorage.setItem('parms_role', 'employee');
          navigate('/employee', { replace: true });
          return;
        }

        localStorage.setItem('parms_role', 'owner');
        navigate('/app', { replace: true });
      } catch (err) {
        const status = err?.response?.status;
        if (status === 401) {
          clearSession();
          setCheckingSession(false);
          setError('Session expired. Please sign in again.');
          return;
        }

        try {
          await api.get(resolveAuthPath('/admin/shops/'), { headers });
          localStorage.setItem('parms_role', 'admin');
          sessionStorage.setItem('parms_admin_verified_token', accessToken);
          navigate('/admin', { replace: true });
          return;
        } catch (adminErr) {
          const adminStatus = adminErr?.response?.status;
          if (adminStatus === 403) {
            localStorage.setItem('parms_role', 'owner');
            navigate('/app', { replace: true });
            return;
          }
          clearSession();
          setCheckingSession(false);
          setError(
            err?.response?.data?.detail ||
              `Session verification failed (HTTP ${status || adminStatus || 'network'}).`
          );
        }
      }
    },
    [clearSession, navigate]
  );

  const handleSplashDone = useCallback(async () => {
    const token = localStorage.getItem('parms_access_token');
    if (!token) {
      setCheckingSession(false);
      return;
    }
    const savedRole = localStorage.getItem('parms_role');
    if (savedRole === 'owner') {
      navigate('/app', { replace: true });
      return;
    }
    if (savedRole === 'employee') {
      navigate('/employee', { replace: true });
      return;
    }
    await finishRouting(token);
  }, [finishRouting, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    authHandledRef.current = false;

    try {
      const tokenPath = resolveAuthPath('/token/');
      const res = await api.post(tokenPath, {
        username: identifier.trim(),
        password,
      });

      const accessToken = res?.data?.access;
      const refreshToken = res?.data?.refresh;

      if (!accessToken) {
        setError('Login succeeded, but access token was missing.');
        return;
      }

      localStorage.setItem('parms_access_token', accessToken);
      if (refreshToken) {
        localStorage.setItem('parms_refresh_token', refreshToken);
      }
      localStorage.removeItem('parms_role');
      sessionStorage.removeItem('parms_admin_verified_token');

      await finishRouting(accessToken);
    } catch (err) {
      const status = err?.response?.status;
      const detail =
        err?.response?.data?.detail ||
        err?.response?.data?.non_field_errors?.[0];

      if (status === 404) {
        setError('Auth endpoint not found (/api/token/). Check backend urls.py.');
      } else if (status === 401 || status === 400) {
        setError(detail || 'Invalid username/email or password.');
      } else if (!err?.response) {
        setError('Cannot reach backend server. Check VITE_API_URL and CORS.');
      } else {
        setError(detail || `Login failed (HTTP ${status}).`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#040b16] p-4">
      <SplashBurst oncePerSession={true} onDone={handleSplashDone} />

      {checkingSession ? (
        <div className="flex flex-col items-center gap-3 text-center">
          <ParmsLogoMark className="h-14 w-14 opacity-90" />
          <span className="text-xs tracking-[0.2em] text-[#D4A72C]">
            OPENING DASHBOARD...
          </span>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-sm space-y-4 rounded-2xl border border-[#D4A72C]/30 bg-[#07152b] p-6 shadow-2xl shadow-[#0F4C9C]/20"
        >
          <div className="mb-2 flex flex-col items-center">
            <ParmsLogoMark className="h-16 w-16" />
            <span className="mt-2 text-[10px] font-semibold tracking-[0.22em] text-[#D4A72C]">
              PARMS GROUP COMPANY
            </span>
            <h1 className="mt-1 text-xl font-bold text-white">Parms SmartTap Login</h1>
          </div>

          {error && <p className="text-sm text-rose-400 text-center">{error}</p>}

          <input
            type="text"
            placeholder="Username or email"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
            autoComplete="username"
            className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-[#D4A72C]/70 focus:outline-none"
          />

          <div className="space-y-1.5">
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] py-2.5 pl-3 pr-10 text-sm text-white placeholder-slate-500 focus:border-[#D4A72C]/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#D4A72C] focus:outline-none"
              >
                {showPassword ? (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M3 3l18 18M10.584 10.587a2 2 0 102.828 2.826M9.88 4.24A9.956 9.956 0 0112 4c4.478 0 8.268 2.943 9.543 7a9.97 9.97 0 01-1.563 3.029M6.228 6.228A9.956 9.956 0 002.457 11c1.275 4.057 5.065 7 9.543 7 1.73 0 3.356-.44 4.772-1.213"
                    />
                  </svg>
                ) : (
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                )}
              </button>
            </div>
            <div className="flex justify-end">
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-[#D4A72C] hover:text-[#e5ba40] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <button
            disabled={loading}
            className="w-full rounded-xl bg-[#D4A72C] py-2.5 font-semibold text-[#040b16] hover:bg-[#e5ba40] disabled:opacity-60 transition"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>

          <div className="space-y-1.5 text-center text-xs text-slate-400">
            <p>
              New shop?{' '}
              <Link to="/register/owner" className="text-[#D4A72C] underline hover:text-[#e5ba40]">
                Create Business Owner Account
              </Link>
            </p>
            <p>
              Field sales team?{' '}
              <Link to="/register/employee" className="text-emerald-300 underline hover:text-emerald-200">
                Create Employee Account
              </Link>
            </p>
          </div>
        </form>
      )}
    </div>
  );
}