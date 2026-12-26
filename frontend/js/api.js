// Cliente REST centralizado con soporte Bearer Token (producción) y selector Demo RBAC (solo APP_ENV=demo)

let currentUserId = Number(localStorage.getItem('pi_user_id') || 0);
let accessToken = localStorage.getItem('pi_access_token') || '';

export function setActiveUserId(id) {
  currentUserId = Number(id);
  localStorage.setItem('pi_user_id', String(currentUserId));
}

export function getActiveUserId() {
  return currentUserId;
}

export function setAccessToken(token) {
  accessToken = token || '';
  if (accessToken) {
    localStorage.setItem('pi_access_token', accessToken);
  } else {
    localStorage.removeItem('pi_access_token');
  }
}

export function getAccessToken() {
  return accessToken;
}

export function clearAccessToken() {
  setAccessToken('');
}

export function getAuthHeaders() {
  if (accessToken) {
    return { Authorization: `Bearer ${accessToken}` };
  }
  if (currentUserId) {
    return { 'X-Demo-User-Id': String(currentUserId) };
  }
  return {};
}

export async function apiFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...getAuthHeaders(),
    ...(options.headers || {}),
  };

  const resp = await fetch(path, {
    ...options,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!resp.ok) {
    let msg = `Error HTTP ${resp.status}`;
    if (data && typeof data === 'object' && data.detail) {
      if (typeof data.detail === 'string') {
        msg = data.detail;
      } else if (data.detail.message) {
        const list = data.detail.errors || data.detail.blockers || [];
        msg = `${data.detail.message}${list.length ? '\n• ' + list.join('\n• ') : ''}`;
      }
    }
    const err = new Error(msg);
    err.status = resp.status;
    err.payload = data;
    throw err;
  }
  return data;
}
