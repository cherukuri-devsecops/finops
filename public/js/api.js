// Talks to the Node server. The GitHub Pages build swaps this file for pages/api.js.
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const isFile = body instanceof Blob;
  const response = await fetch(`/api${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': isFile ? 'application/octet-stream' : 'application/json' } : {}), ...headers },
    body: body && !isFile ? JSON.stringify(body) : body,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status})`), { code: data.code });
  return data;
}
