// Thin REST client. The bearer token lives in sessionStorage (tab-scoped).
let token = null;
try { token = sessionStorage.getItem('hefit:token'); } catch { /* storage blocked */ }

export function setToken(t) {
  token = t;
  try { t ? sessionStorage.setItem('hefit:token', t) : sessionStorage.removeItem('hefit:token'); } catch { /* ignore */ }
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(method, path, body) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const d = data.detail;
    const msg = Array.isArray(d) ? d.map((x) => x.msg).join('; ') : d || res.statusText;
    throw new ApiError(res.status, msg);
  }
  return data;
}
