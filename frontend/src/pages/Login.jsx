import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../api';
import SmartTapSplashLogin from '../components/SmartTapSplashLogin';
import ForgotPasswordModal from '../components/ForgotPasswordModal';
import { hapticDetent } from '../lib/haptics';

const REMEMBER_PREF_KEY = 'parms_remember_me';
const REMEMBER_USER_KEY = 'parms_remembered_user';

function resolveAuthPath(path) {
  const base = (api?.defaults?.baseURL || '').replace(/\/+$/, '');
  if (base.endsWith('/api')) return path;
  return path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
}

export default function Login() {
  const navigate = useNavigate();

  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [identifier, setIdentifier] = useState(() => {
    try {
      if (localStorage.getItem(REMEMBER_PREF_KEY) === '0') return '';
      return localStorage.getItem(REMEMBER_USER_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [checkingSession, setCheckingSession] = useState(() =>
    Boolean(localStorage.getItem('parms_access_token'))
  );
  const [passkeySupported] = useState(
    () => typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function'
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

  useEffect(() => {
    const token = localStorage.getItem('parms_access_token');
    if (!token) return undefined;
    const timer = window.setTimeout(() => {
      finishRouting(token);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [finishRouting]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const cleanId = identifier.trim();
    if (!cleanId || !password) {
      setError('Please enter both username/email and password.');
      return;
    }

    hapticDetent('tap');
    setLoading(true);
    authHandledRef.current = false;

    try {
      const res = await api.post(resolveAuthPath('/token/'), {
        username: cleanId,
        password,
      });
      const accessToken = res?.data?.access;
      if (!accessToken) {
        setError('Access token missing.');
        return;
      }

      try {
        localStorage.setItem(REMEMBER_PREF_KEY, rememberMe ? '1' : '0');
        if (rememberMe) {
          localStorage.setItem(REMEMBER_USER_KEY, cleanId);
        } else {
          localStorage.removeItem(REMEMBER_USER_KEY);
        }
      } catch {
        // ignore storage errors
      }

      localStorage.setItem('parms_access_token', accessToken);
      if (res?.data?.refresh) localStorage.setItem('parms_refresh_token', res.data.refresh);
      localStorage.removeItem('parms_role_version');
      hapticDetent('success');
      await finishRouting(accessToken);
    } catch (err) {
      hapticDetent('warning');
      if (err?.response?.status === 429) {
        setError(
          err?.response?.data?.detail ||
            'Too many login attempts. Please wait 15 minutes and try again.'
        );
      } else if (!err?.response) {
        setError('Network error. Please check your connection and try again.');
      } else {
        setError(err?.response?.data?.detail || 'Invalid username/email or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <SmartTapSplashLogin
        identifier={identifier}
        onIdentifierChange={setIdentifier}
        password={password}
        onPasswordChange={setPassword}
        rememberMe={rememberMe}
        onRememberMeChange={setRememberMe}
        loading={loading}
        error={error}
        checkingSession={checkingSession}
        onSubmit={handleSubmit}
        onForgotPassword={() => setForgotOpen(true)}
        onSelectOwnerSignup={() => navigate('/register/owner')}
        onSelectEmployeeSignup={() => navigate('/register/employee')}
        passkeySupported={passkeySupported}
        onPasskeyHint={() =>
          toast.info(
            'Passkey / Face ID sign-in can be enabled after signing in with your password.'
          )
        }
      />
      <ForgotPasswordModal
        open={forgotOpen}
        initialIdentifier={identifier}
        onClose={() => setForgotOpen(false)}
      />
    </>
  );
}
