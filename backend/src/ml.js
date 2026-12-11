import { config } from './config.js';

export async function ml(path, body) {
  let res;
  try {
    res = await fetch(config.mlUrl + path, body === undefined ? { signal: AbortSignal.timeout(5000) } : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw Object.assign(new Error('ML service is not reachable'), { status: 503 });
  }
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || 'ML service error'), { status: res.status });
  return data;
}
