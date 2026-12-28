import { useCallback, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import SplashBurst from '../components/SplashBurst';
import ParmsLogoMark from '../components/ParmsLogoMark';

function resolveAuthPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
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
    localStorage.removeItem('parms_role_version');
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
        const { role, approval_status, is_staff, is_superuser, role_version } = meRes?.data || {};
        if (role_version !== undefined && role_version !== null) {
          localStorage.setItem('parms_role_version', String(role_version));
        }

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
            setError('Your employee account is pending approval.');
            return;
          }
          localStorage.setItem('parms_role', 'employee');
          navigate('/employee', { replace: true });
          return;
        }
        localStorage.setItem('parms_role', 'owner');
        navigate('/app', { replace: true });
      } catch (err) {
        clearSession();
        setCheckingSession(false);
        setError(err?.response?.data?.detail || 'Session verification failed.');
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
    await finishRouting(token);
  }, [finishRouting]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    authHandledRef.current = false;
    try {
      const res = await api.post(resolveAuthPath('/token/'), {
        username: identifier.trim(),
        password,
      });
      const accessToken = res?.data?.access;
      if (!accessToken) {
        setError('Access token missing.');
        return;
      }
      localStorage.setItem('parms_access_token', accessToken);
      if (res?.data?.refresh) localStorage.setItem('parms_refresh_token', res.data.refresh);
      localStorage.removeItem('parms_role_version');
      await finishRouting(accessToken);
    } catch (err) {
      if (err?.response?.status === 429) {
        setError(
          err?.response?.data?.detail ||
            'Bahut zyada login attempts hue hain. 15 minute baad try karein.'
        );
      } else {
        setError(err?.response?.data?.detail || 'Invalid username/email or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#040b16] p-4">
      <SplashBurst oncePerSession={true} onDone={handleSplashDone} />
      {checkingSession ? (
        <div className="flex flex-col items-center gap-3">
          <ParmsLogoMark className="h-14 w-14 opacity-90" />
          <span className="text-xs tracking-[0.2em] text-[#D4A72C]">OPENING DASHBOARD...</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4 rounded-2xl border border-[#D4A72C]/30 bg-[#07152b] p-6">
          <div className="flex flex-col items-center">
            <ParmsLogoMark className="h-16 w-16" />
            <h1 className="mt-2 text-xl font-bold text-white">Parms SmartTap Login</h1>
          </div>
          {error && <p className="text-sm text-rose-400 text-center">{error}</p>}
          <input
            type="text"
            placeholder="Username or email"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
            className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2.5 text-sm text-white focus:border-[#D4A72C] focus:outline-none"
          />
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded-xl border border-[#0F4C9C]/40 bg-[#040b16] px-3 py-2.5 pr-10 text-sm text-white focus:border-[#D4A72C] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <button disabled={loading} className="w-full rounded-xl bg-[#D4A72C] py-2.5 font-semibold text-[#040b16] disabled:opacity-60">
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
          <p className="text-center text-xs text-slate-400">
            <Link to="/forgot-password" className="text-[#D4A72C] underline">Forgot password?</Link>
          </p>

          <div className="border-t border-slate-800 pt-4 space-y-2">
            <p className="text-center text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Create New Account
            </p>
            <Link
              to="/register/owner"
              className="flex w-full items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition"
            >
              Business Owner Account
            </Link>
            <Link
              to="/register/employee"
              className="flex w-full items-center justify-center rounded-xl border border-[#0F4C9C]/50 bg-[#040b16] py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800/70 transition"
            >
              Employee Account
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}