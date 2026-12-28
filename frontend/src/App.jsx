import { Component, Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { session, setExpiredHandler } from './lib/api'
import { endSession, loadBootstrap, useStore } from './lib/store'
import { stopSync } from './lib/sync'
import { useMedia } from './lib/hooks'
import { Button, TooltipProvider } from './ui'
import { Join, Login } from './features/auth/Auth'
import { Shell } from './features/shell/Shell'

const Legal = lazy(() => import('./features/Legal'))

export default function App() {
  const theme = useStore((s) => s.theme)
  const dark = useMedia('(prefers-color-scheme: dark)')
  const resolved = theme === 'system' ? (dark ? 'dark' : 'light') : theme
  useEffect(() => {
    document.documentElement.dataset.theme = resolved
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', resolved === 'dark' ? '#090f0d' : '#10241e')
  }, [resolved])
  return (
    <Catch><TooltipProvider><BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Expiry />
      <Suspense fallback={null}><Routes>
        <Route path="/login" element={<Login />} /><Route path="/join/:token" element={<Join />} />
        <Route path="/privacy" element={<Legal page="privacy" />} /><Route path="/terms" element={<Legal page="terms" />} />
        <Route path="/w/:ws/*" element={<Protected><Shell /></Protected>} /><Route path="*" element={<Protected><Start /></Protected>} />
      </Routes></Suspense></BrowserRouter></TooltipProvider></Catch>
  )
}

function Protected({ children }) {
  const { pathname, search } = useLocation()
  if (session.token) return children
  return <Navigate to={pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname + search)}`} replace />
}
function Expiry() {
  const navigate = useNavigate()
  useEffect(() => setExpiredHandler(() => { session.clear(); stopSync(); endSession(); navigate(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`, { replace: true }) }), [navigate])
  return null
}
// "/" opens the workspace used last.
function Start() {
  const navigate = useNavigate()
  const last = localStorage.getItem('lastWorkspace')
  useEffect(() => { if (!last) loadBootstrap().then((b) => navigate(`/w/${b.workspaces[0].id}`, { replace: true })).catch((e) => console.error(e)) }, [last, navigate])
  return last ? <Navigate to={`/w/${last}`} replace /> : null
}

class Catch extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { console.error(error, info.componentStack) }
  render() {
    if (!this.state.error) return this.props.children
    return <div className="grid h-full place-items-center p-6 text-center"><div><h1 className="font-display text-2xl font-semibold">Something broke on this screen</h1><p className="mt-2 text-muted">Your work is saved. Reloading usually fixes it.</p><Button variant="primary" className="mt-5" onClick={() => window.location.assign('/')}>Reload</Button></div></div>
  }
}
