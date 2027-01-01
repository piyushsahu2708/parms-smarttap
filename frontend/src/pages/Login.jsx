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
    <div className="glass-canvas min-h-screen flex items-center justify-center p-4">
      <SplashBurst oncePerSession={true} onDone={handleSplashDone} />
      {checkingSession ? (
        <div className="flex flex-col items-center gap-4">
          <ParmsLogoMark className="h-16 w-16 opacity-90" />
          <span className="type-caption uppercase tracking-[0.2em] text-[#D4A72C]">Opening Dashboard...</span>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="glass-elevated ambient-glow-gold w-full max-w-sm rounded-3xl p-6 space-y-6"
        >
          <div className="flex flex-col items-center text-center gap-2">
            <ParmsLogoMark className="h-16 w-16" />
            <span className="type-caption uppercase tracking-[0.2em] text-[#D4A72C]">
              Parms Group Company
            </span>
            <h1 className="type-heading text-white">Parms SmartTap Login</h1>
            <p className="type-body text-slate-400">
              Manage your NFC stand, reviews, and live hub.
            </p>
          </div>

          {error && (
            <p className="type-caption rounded-xl border border-rose-500/35 bg-rose-950/50 p-4 text-rose-200 text-center">
              {error}
            </p>
          )}

          <div className="space-y-4">
            <input
              type="text"
              placeholder="Username or email"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
              className="ui-input"
            />
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="ui-input pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-white transition"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <button disabled={loading} className="ui-btn-primary w-full">
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
            <p className="type-caption text-center text-slate-400">
              <Link to="/forgot-password" className="text-[#D4A72C] hover:text-[#e5ba40] underline underline-offset-4">
                Forgot password?
              </Link>
            </p>
          </div>

          <div className="border-t border-white/[0.08] pt-4 space-y-2">
            <p className="type-caption text-center uppercase tracking-[0.16em] text-slate-400">
              Create New Account
            </p>
            <Link
              to="/register/owner"
              className="type-body flex h-10 w-full items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/10 font-medium text-emerald-300 hover:bg-emerald-500/20 transition"
            >
              Business Owner Account
            </Link>
            <Link
              to="/register/employee"
              className="type-body flex h-10 w-full items-center justify-center rounded-xl border border-white/[0.10] bg-white/[0.03] font-medium text-slate-200 hover:bg-white/[0.07] transition"
            >
              Employee Account
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}