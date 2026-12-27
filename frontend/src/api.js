import axios from 'axios';

const RAW_BASE = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const API_BASE = RAW_BASE.endsWith('/api') ? RAW_BASE : `${RAW_BASE}/api`;

const api = axios.create({
  baseURL: API_BASE,
  timeout: 45000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('parms_access_token');
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise = null;

export function clearAuthStorage() {
  localStorage.removeItem('parms_access_token');
  localStorage.removeItem('parms_refresh_token');
  localStorage.removeItem('parms_role');
  localStorage.removeItem('parms_role_version');
  sessionStorage.removeItem('parms_admin_verified_token');
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error?.response?.status;
    const isAuthUrl =
      originalRequest?.url?.includes('/token/') ||
      originalRequest?.url?.includes('/token/refresh/');

    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthUrl) {
      const refreshToken = localStorage.getItem('parms_refresh_token');
      if (!refreshToken) {
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      try {
        if (!refreshPromise) {
          refreshPromise = axios.post(
            `${API_BASE}/token/refresh/`,
            { refresh: refreshToken },
            { timeout: 30000 }
          );
        }
        const res = await refreshPromise;
        refreshPromise = null;

        const newAccess = res?.data?.access;
        if (!newAccess) throw new Error('Refresh response missing access token');

        localStorage.setItem('parms_access_token', newAccess);
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newAccess}`;
        return api(originalRequest);
      } catch (refreshErr) {
        refreshPromise = null;
        clearAuthStorage();
        return Promise.reject(refreshErr);
      }
    }

    return Promise.reject(error);
  }
);

export default api;