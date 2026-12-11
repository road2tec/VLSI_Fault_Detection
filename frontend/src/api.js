// A phone opens the site by the PC's IP, where "localhost" would mean the phone itself.
const forThisHost = (url) => url.replace('//localhost', `//${window.location.hostname}`);

export const API_URL = forThisHost(import.meta.env.VITE_API_URL || 'http://localhost:5000');
export const SOCKET_URL = forThisHost(import.meta.env.VITE_SOCKET_URL || API_URL);

export const getToken = () => localStorage.getItem('token');
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

async function request(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        ...(getToken() && { Authorization: `Bearer ${getToken()}` }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Is start.bat running?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok && path !== '/health') {
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized();
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body = {}) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path) => request(path, { method: 'DELETE' }),
};

export const query = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();

export async function downloadCsv(name, params) {
  const res = await fetch(`${API_URL}/api/export/${name}?${query(params)}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('Export failed');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}_${params.mode}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}
