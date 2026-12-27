// Small fetch wrapper. Errors carry `.status`; a network failure has `.offline = true`.
const TOKEN = 'token'
const USER = 'user'

export const session = {
  get token() { return localStorage.getItem(TOKEN) },
  get user() { try { return JSON.parse(localStorage.getItem(USER) || 'null') } catch { return null } },
  save({ token, user }) {
    if (token) localStorage.setItem(TOKEN, token)
    if (user) localStorage.setItem(USER, JSON.stringify(user))
  },
  clear() { localStorage.removeItem(TOKEN); localStorage.removeItem(USER) },
}

let onExpired = () => {}
export const setExpiredHandler = (fn) => { onExpired = fn }

export async function request(method, path, body, { raw = false } = {}) {
  const form = body instanceof FormData
  let res
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
        ...(method === 'GET' ? {} : { 'X-CSRF-Token': '1' }),
        ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    })
  } catch {
    throw Object.assign(new Error('You appear to be offline'), { offline: true })
  }
  // A proxy answering for a stopped server counts as offline too: the change should wait, not vanish.
  if ([502, 503, 504].includes(res.status)) throw Object.assign(new Error('The server is not reachable right now'), { offline: true })
  if (res.ok && raw) return res
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401 && session.token && !path.startsWith('/auth/')) onExpired()
    throw Object.assign(new Error(data?.error || 'Something went wrong. Please try again.'), { status: res.status })
  }
  return data
}

export const api = {
  get: (p, o) => request('GET', p, undefined, o),
  post: (p, b = {}, o) => request('POST', p, b, o),
  put: (p, b = {}) => request('PUT', p, b),
  patch: (p, b = {}) => request('PATCH', p, b),
  del: (p) => request('DELETE', p),
}

export async function download(path, filename) {
  const blob = await (await api.get(path, { raw: true })).blob()
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
