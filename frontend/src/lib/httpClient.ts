import axios from 'axios';
import type { AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import { getCsrfTokenFromCookie } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { buildSignedDeviceAssertionHeaders } from '@/lib/deviceAssertion';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

type RetryableConfig = {
  _csrfRetried?: boolean;
  _networkRetried?: boolean;
  _skipCsrfRefresh?: boolean;
  _skipDeviceAssertion?: boolean;
  headers?: unknown;
  method?: string;
  url?: string;
  withCredentials?: boolean;
};

let initialized = false;

function isSafeMethod(method: unknown) {
  return SAFE_METHODS.has(String(method || 'GET').toUpperCase());
}

function setHeader(headers: Record<string, unknown>, key: string, value: string) {
  if (!headers) return;
  if (typeof (headers as { set?: (name: string, headerValue: string) => void }).set === 'function') {
    (headers as { set: (name: string, headerValue: string) => void }).set(key, value);
    return;
  }
  headers[key] = value;
}

function removeHeader(headers: Record<string, unknown> | undefined, key: string) {
  if (!headers) return;
  if (typeof (headers as { delete?: (name: string) => void }).delete === 'function') {
    (headers as { delete: (name: string) => void }).delete(key);
  }
  delete headers[key];
  delete headers[key.toLowerCase()];
}

function isCsrfEndpoint(url: unknown) {
  return String(url || '').includes('/api/auth/csrf');
}

function isCsrfError(error: unknown) {
  const status = Number((error as { response?: { status?: number } })?.response?.status || 0);
  if (status !== 403) return false;
  const message = String(
    (error as { response?: { data?: { error?: string } } })?.response?.data?.error || ''
  ).toLowerCase();
  return message.includes('csrf');
}

function isNetworkError(error: unknown) {
  const payload = error as { code?: string; response?: unknown; message?: string };
  if (payload?.response) return false;
  const code = String(payload?.code || '').toUpperCase();
  if (code === 'ERR_NETWORK' || code === 'ECONNABORTED') return true;
  const message = String(payload?.message || '').toLowerCase();
  return message.includes('network') || message.includes('timeout');
}

function getLocalFallbackUrl(rawUrl: unknown) {
  const url = String(rawUrl || '').trim();
  if (!url) return '';

  if (/^https?:\/\/localhost(?::\d+)?\//i.test(url)) {
    return url.replace(/^http:\/\/localhost/i, 'http://127.0.0.1');
  }

  if (/^https?:\/\/127\.0\.0\.1(?::\d+)?\//i.test(url)) {
    return url.replace(/^http:\/\/127\.0\.0\.1/i, 'http://localhost');
  }

  if (/^https?:\/\/\[::1\](?::\d+)?\//i.test(url)) {
    return url.replace(/^http:\/\/\[::1\]/i, 'http://127.0.0.1');
  }

  return '';
}

function isAuthEndpoint(url: unknown) {
  const value = String(url || '').trim();
  if (!value) return false;
  try {
    const parsed = new URL(value, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return parsed.pathname.startsWith('/api/auth/');
  } catch {
    return false;
  }
}

function shouldAttachDeviceAssertion(config: RetryableConfig): boolean {
  if (config._skipDeviceAssertion) return false;
  if (isSafeMethod(config.method)) return false;
  const pathname = (() => {
    try {
      const parsed = new URL(String(config.url || ''), typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
      return parsed.pathname;
    } catch {
      return '';
    }
  })();
  if (!pathname.startsWith('/api/devices/')) return false;
  if (pathname === '/api/devices/assertion/challenge') return false;
  return true;
}

if (!initialized) {
  initialized = true;
  axios.defaults.withCredentials = true;

  axios.interceptors.request.use(async (config) => {
    const next = config as InternalAxiosRequestConfig & RetryableConfig;
    next.withCredentials = true;

    const headers = (next.headers || {}) as Record<string, string>;
    removeHeader(headers, 'Authorization');

    if (!isSafeMethod(next.method) && !isCsrfEndpoint(next.url)) {
      const csrfToken = getCsrfTokenFromCookie();
      if (csrfToken) {
        setHeader(headers, 'X-CSRF-Token', csrfToken);
      }
    }
    setHeader(headers, 'X-Device-Id', getOrCreateDeviceId());
    if (shouldAttachDeviceAssertion(next)) {
      const assertionHeaders = await buildSignedDeviceAssertionHeaders({
        method: next.method,
        url: next.url,
      });
      if (assertionHeaders) {
        Object.entries(assertionHeaders).forEach(([name, value]) => {
          setHeader(headers, name, value);
        });
      }
    }
    next.headers = headers as unknown as InternalAxiosRequestConfig['headers'];
    return config;
  });

  axios.interceptors.response.use(
    (response) => response,
    async (error) => {
      const config = (error?.config || {}) as AxiosRequestConfig & RetryableConfig;
      if (!config._networkRetried && isNetworkError(error) && !isAuthEndpoint(config.url)) {
        const fallbackUrl = getLocalFallbackUrl(config.url);
        if (fallbackUrl) {
          config._networkRetried = true;
          config.url = fallbackUrl;
          return axios(config as AxiosRequestConfig);
        }
      }

      if (
        !config._csrfRetried
        && !config._skipCsrfRefresh
        && !isCsrfEndpoint(config.url)
        && isCsrfError(error)
      ) {
        config._csrfRetried = true;
        try {
          await axios.get(apiUrl('/api/auth/csrf'), {
            withCredentials: true,
            timeout: 10000,
            _skipCsrfRefresh: true,
          } as AxiosRequestConfig & RetryableConfig);
        } catch {
          return Promise.reject(error);
        }
        return axios(config as AxiosRequestConfig);
      }
      return Promise.reject(error);
    },
  );
}
