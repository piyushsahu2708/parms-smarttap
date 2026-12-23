import axios from 'axios';

const rawEnv = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').trim();
const cleanRoot = rawEnv.replace(/\/+$/, '').replace(/\/api$/, '');
const BASE_URL = `${cleanRoot}/api`;

const api = axios.create({
  baseURL: BASE_URL,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('parms_access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export default api;