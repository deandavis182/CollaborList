import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, session } from '../../lib/api'
import { claimDevice, toast, useStore } from '../../lib/store'
import { Button, Field, Logo, StatusIcon, Avatar, cx } from '../../ui'

const GOOGLE = import.meta.env.VITE_GOOGLE_CLIENT_ID
const googleOn = Boolean(GOOGLE && !GOOGLE.includes('your-'))
// Only ever return to a page on this site.
const safeNext = (n) => (n && /^\/(?![/\\])/.test(n) ? n : '/')

export function Login() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const invited = next.startsWith('/join/')
  const [mode, setMode] = useState(invited && !googleOn ? 'register' : 'login')
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const google = useRef(null)
  const enter = (s) => { claimDevice(s.user.id); session.save(s); useStore.setState({ user: s.user }); navigate(next, { replace: true }) }
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('')
    try { enter(await api.post(`/auth/${mode}`, { ...form, email: form.email.trim().toLowerCase() })) } catch (x) { setError(x.message); setBusy(false) }
  }
  useEffect(() => {
    if (session.token) { navigate(next, { replace: true }); return undefined }
    if (!googleOn) return undefined
    // The Google script loads on its own schedule.
    const t = setInterval(() => {
      if (!window.google?.accounts?.id || !google.current) return
      clearInterval(t)
      window.google.accounts.id.initialize({ client_id: GOOGLE, callback: ({ credential }) => api.post('/auth/google', { credential }).then(enter).catch((x) => setError(x.message)) })
      window.google.accounts.id.renderButton(google.current, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' })
    }, 150)
    return () => clearInterval(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const put = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const register = mode === 'register'
  return (
    <div className="grid min-h-full lg:grid-cols-[minmax(420px,1fr)_1.15fr]">
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <span className="flex items-center gap-2.5"><Logo size={32} /><span className="font-display text-lg font-semibold">CollaborList</span></span>
        <div className="mx-auto my-auto w-full max-w-sm py-10">
          <h1 className="font-display text-3xl font-semibold">{register ? 'Create your account' : 'Welcome back'}</h1>
          <p className="mt-1.5 text-muted">{invited ? 'Then we will take you to your invite.' : register ? 'Start with one list. It takes a minute.' : 'Your lists are where you left them.'}</p>
          {googleOn && <div ref={google} className="mt-7 min-h-11" />}
          {googleOn && !register && <div className="my-5 flex items-center gap-3 text-xs text-faint"><span className="h-px flex-1 bg-line" />or with a password<span className="h-px flex-1 bg-line" /></div>}
          <form onSubmit={submit} className={cx('space-y-4', !googleOn && 'mt-7')}>
            {register && <Field label="Your name"><input required autoComplete="name" value={form.name} onChange={put('name')} maxLength={80} className="field" /></Field>}
            <Field label="Email"><input required type="email" autoComplete="email" value={form.email} onChange={put('email')} className="field" /></Field>
            <Field label="Password" hint={register ? 'At least 8 characters, with upper and lower case letters and a number.' : null}><input required type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : undefined} value={form.password} onChange={put('password')} className="field" /></Field>
            {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger-ink">{error}</p>}
            <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">{register ? 'Create account' : 'Sign in'}</Button>
          </form>
          {/* With Google sign-in configured, the server only accepts new accounts through Google. */}
          {!googleOn && <p className="mt-5 text-sm text-muted">{register ? 'Already have an account?' : 'New here?'} <button type="button" onClick={() => { setMode(register ? 'login' : 'register'); setError('') }} className="font-semibold text-brand-ink underline underline-offset-2">{register ? 'Sign in' : 'Create an account'}</button></p>}
        </div>
        <p className="flex gap-4 text-xs text-faint"><Link to="/privacy" className="hover:text-ink">Privacy</Link><Link to="/terms" className="hover:text-ink">Terms</Link></p>
      </main>
      <Showcase />
    </div>
  )
}

// A picture of the idea: the same product as a shopping list and as a team board.
function Showcase() {
  const Tick = ({ on, children }) => <li className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0"><span className={cx('grid h-5 w-5 place-items-center rounded-md border-2', on ? 'border-brand bg-brand text-brand-on' : 'border-faint/60')}>{on && <svg width="12" height="12" viewBox="0 0 14 14"><path d="M2.5 7.5l3 3 6-6.6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>}</span><span className={cx('text-sm', on && 'text-faint line-through')}>{children}</span></li>
  const Card = ({ status, who, color, children }) => <div className="rounded-lg border border-line bg-surface p-2.5"><p className="text-xs font-medium">{children}</p><p className="mt-2 flex items-center justify-between"><StatusIcon status={status} size={14} /><Avatar person={{ name: who, avatar_color: color }} size={18} /></p></div>
  return (
    <aside aria-hidden="true" className="relative hidden overflow-hidden bg-side text-side-ink lg:flex lg:flex-col lg:justify-center lg:px-14">
      <h2 className="max-w-md font-display text-[2.6rem] font-semibold leading-[1.08]">From the milk to the launch plan.</h2>
      <p className="mt-4 max-w-sm text-side-muted">A list stays as simple as you want it. When it grows up, it has boards, timelines, goals and reports waiting.</p>
      <div className="relative mt-12 h-72 max-w-xl text-ink">
        <div className="absolute left-0 top-0 z-10 w-60 -rotate-2 overflow-hidden rounded-xl bg-surface shadow-lift"><p className="border-b border-line px-4 py-2.5 text-sm font-semibold">🛒 Groceries</p><ul><Tick on>Milk</Tick><Tick on>Bananas</Tick><Tick>Olive oil</Tick><Tick>Chicken thighs</Tick></ul></div>
        <div className="absolute left-44 top-14 w-[23rem] rotate-1 rounded-xl bg-canvas p-3 pl-20 shadow-lift"><p className="mb-2.5 text-sm font-semibold">Product launch</p><div className="grid grid-cols-2 gap-2"><div className="space-y-2"><Card status="Doing" who="Maya" color="#f47230">Pricing page copy</Card><Card status="Doing" who="Jon" color="#257de0">Demo video</Card></div><div className="space-y-2"><Card status="In review" who="Priya" color="#6a4ce2">Press kit</Card><Card status="Done" who="Sam" color="#00b894">Beta list</Card></div></div></div>
      </div>
    </aside>
  )
}

export function Join() {
  const { token } = useParams()
  const [invite, setInvite] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  useEffect(() => { api.get(`/join/${encodeURIComponent(token)}`).then(setInvite).catch((e) => setError(e.message)) }, [token])
  const join = async () => {
    if (!session.token) { navigate(`/login?next=${encodeURIComponent(`/join/${token}`)}`); return }
    setBusy(true)
    try { const r = await api.post(`/join/${encodeURIComponent(token)}`); toast(`Welcome to ${invite.workspace_name}`); navigate(`/w/${r.workspace_id}`, { replace: true }) } catch (e) { setError(e.message); setBusy(false) }
  }
  return (
    <main className="grid min-h-full place-items-center px-6"><div className="w-full max-w-md text-center"><span className="inline-block"><Logo size={52} /></span>
      {invite && !error ? <><h1 className="mt-5 font-display text-3xl font-semibold">Join {invite.workspace_name}</h1><p className="mt-2 text-muted">{invite.inviter || 'Someone'} invited you to work on shared lists together.{invite.role === 'guest' && ' You will be able to look and comment.'}</p><Button variant="primary" size="lg" className="mt-7" disabled={busy} onClick={join}>{session.token ? `Join as ${session.user?.name || session.user?.email}` : 'Sign in to join'}</Button></>
        : error ? <><h1 className="mt-5 font-display text-2xl font-semibold">This invite did not work</h1><p className="mt-2 text-muted">{error}</p><Button className="mt-6" onClick={() => navigate('/')}>Go to CollaborList</Button></> : <p className="mt-6 text-muted">Opening your invite…</p>}
    </div></main>
  )
}
