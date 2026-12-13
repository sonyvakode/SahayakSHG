const API_BASE = ((import.meta.env?.VITE_API_BASE_URL as string | undefined) || '').replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (API_BASE && path.startsWith('/')) {
    return `${API_BASE}${path}`;
  }
  return path;
}

// In-memory auth token store (never written to localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let tokenRefreshHandler: (() => Promise<string | null>) | null = null;

export function setInMemoryToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getInMemoryToken(): string | null {
  return inMemoryAccessToken;
}

export function registerUnauthorizedHandler(fn: () => void): void {
  unauthorizedHandler = fn;
}

export function registerTokenRefreshHandler(fn: (() => Promise<string | null>) | null): void {
  tokenRefreshHandler = fn;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  hasRetried = false,
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'SahayakSHG');
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.method && options.method !== 'GET') {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(path), {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && !path.includes('/auth/login') && !path.includes('/auth/me') && !path.includes('/auth/firebase')) {
    if (!hasRetried && tokenRefreshHandler) {
      const refreshedToken = await tokenRefreshHandler();
      if (refreshedToken) {
        return apiRequest<T>(path, options, true);
      }
    }
    inMemoryAccessToken = null;
    if (unauthorizedHandler) {
      unauthorizedHandler();
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new ApiError('Backend API endpoint is not deployed at this origin.', res.status === 200 ? 404 : res.status);
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      try {
        const errBody = await res.json();
        if (typeof errBody.detail === 'string') {
          detail = errBody.detail;
        } else if (Array.isArray(errBody.detail)) {
          detail = errBody.detail.map((e: { msg?: string }) => e.msg || JSON.stringify(e)).join('; ');
        }
      } catch {
        // ignore JSON parse error
      }
    }
    throw new ApiError(detail, res.status);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function downloadAuthenticatedCsv(url: string, filename: string): Promise<void> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'SahayakSHG');
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  const res = await fetch(resolveApiUrl(url), { headers, credentials: 'include' });
  if (!res.ok) {
    throw new ApiError('Failed to export CSV report.', res.status);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
