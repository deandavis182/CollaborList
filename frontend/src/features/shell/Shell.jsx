import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { CircleCheckBig, CloudOff, House, Inbox, Menu, Plus, RefreshCw, Search, WifiOff, X } from 'lucide-react'
import { clearSelection, dismissToast, flushOutbox, loadBootstrap, loadWorkspace, openDialog, openItem, refresh, useStore } from '../../lib/store'
import { startSync } from '../../lib/sync'
import { useCanWrite, useHotkey, useIsMobile } from '../../lib/hooks'
import { Avatar, Button, Empty, IconButton, Logo, Tooltip, cx, personName } from '../../ui'
import { ItemPanel } from '../items/ItemPanel'
import { Sidebar } from './Sidebar'
import { Dialogs } from './Dialogs'
import { FocusMode } from './FocusMode'
import { HomePage } from '../pages/HomePage'
import { ListPage, ProjectPage } from '../pages/ListPage'
import { MyTasksPage } from '../pages/MyTasksPage'
import { InboxPage } from '../pages/InboxPage'

const page = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })))
const InsightsPage = page(() => import('../pages/InsightsPage'), 'InsightsPage')
const WorkloadPage = page(() => import('../pages/WorkloadPage'), 'WorkloadPage')
const GoalsPage = page(() => import('../pages/GoalsPage'), 'GoalsPage')
const AutomationsPage = page(() => import('../pages/AutomationsPage'), 'AutomationsPage')
const PeoplePage = page(() => import('../pages/PeoplePage'), 'PeoplePage')
const TrashPage = page(() => import('../pages/OtherPages'), 'TrashPage')
const ActivityPage = page(() => import('../pages/OtherPages'), 'ActivityPage')
const SettingsPage = page(() => import('../pages/SettingsPage'), 'SettingsPage')

export function Shell() {
  const { ws } = useParams()
  const wsId = Number(ws)
  const { ready, loadError, wsId: current } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const mobile = useIsMobile()
  const [drawer, setDrawer] = useState(false)
  const main = useRef(null)

  useEffect(() => { loadBootstrap().then((b) => { if (!b.workspaces.some((w) => w.id === wsId)) navigate(`/w/${b.workspaces[0].id}`, { replace: true }) }).catch((e) => { if (!e.offline) console.error(e) }); startSync() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (useStore.getState().wsId !== wsId || !useStore.getState().ready) loadWorkspace(wsId) }, [wsId])
  // A new screen starts at the top, with nothing selected or open from the last one.
  useEffect(() => { main.current?.scrollTo(0, 0); clearSelection(); if (!new URLSearchParams(location.search).get('item')) openItem(null) }, [location.pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  useShortcuts(navigate)

  if (loadError && !ready) {
    const gone = loadError.status === 403 || loadError.status === 404
    return <div className="grid h-full place-items-center"><Empty icon={loadError.offline ? WifiOff : CloudOff} title={gone ? 'You cannot open this workspace' : 'Could not load your workspace'} action={<Button variant="primary" onClick={() => (gone ? navigate('/', { replace: true }) : loadWorkspace(wsId))}>{gone ? 'Go to my workspace' : 'Try again'}</Button>}>{loadError.message}</Empty></div>
  }
  const shown = ready && current === wsId
  return (
    <div className="flex h-full overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      {!mobile && <aside className="no-print w-[252px] shrink-0"><Sidebar /></aside>}
      {mobile && drawer && <div className="fixed inset-0 z-50 flex"><div className="h-full w-[284px] animate-slide shadow-pop"><Sidebar onNavigate={() => setDrawer(false)} /></div><button type="button" aria-label="Close menu" className="flex-1 bg-[#0b1512]/45" onClick={() => setDrawer(false)} /></div>}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <TopBar mobile={mobile} onMenu={() => setDrawer(true)} />
        <div className="flex min-h-0 flex-1">
          <main ref={main} id="main" tabIndex={-1} className="scroll-slim min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
            {shown ? (
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route index element={<HomePage />} />
                  <Route path="mine" element={<MyTasksPage />} /><Route path="inbox" element={<InboxPage />} /><Route path="insights" element={<InsightsPage />} />
                  <Route path="workload" element={<WorkloadPage />} /><Route path="goals" element={<GoalsPage />} /><Route path="automations" element={<AutomationsPage />} />
                  <Route path="people" element={<PeoplePage />} /><Route path="activity" element={<ActivityPage />} /><Route path="trash" element={<TrashPage />} /><Route path="settings" element={<SettingsPage />} />
                  <Route path="p/:projectId" element={<ProjectPage />} /><Route path="l/:listId" element={<Keyed />} /><Route path="p/:projectId/l/:listId" element={<Keyed />} />
                  <Route path="*" element={<Navigate to={`/w/${wsId}`} replace />} />
                </Routes>
              </Suspense>
            ) : <Loading />}
          </main>
          {shown && <ItemPanel />}
        </div>
        {mobile && <TabBar wsId={wsId} />}
      </div>
      {shown && <Dialogs />}
      {shown && <FocusMode />}
      <Toasts />
    </div>
  )
}
// Each list gets a fresh page, so half-typed text never follows you to another list.
const Keyed = () => <ListPage key={useParams().listId} />

const Loading = () => <div aria-busy="true" aria-label="Loading" className="mx-auto max-w-5xl animate-pulse space-y-4 px-4 pt-8 md:px-8"><div className="h-8 w-56 rounded-lg bg-sunken" /><div className="h-40 rounded-xl bg-sunken" /><div className="h-64 rounded-xl bg-sunken" /></div>

function TopBar({ mobile, onMenu }) {
  const { online, members, user, connected, outbox, workspace, ready, wsId } = useStore()
  const others = online.filter((o) => o.user_id !== user?.id).map((o) => members.find((m) => m.user_id === o.user_id)).filter(Boolean)
  // Do not flash "offline" during the first moments of connecting.
  const [slow, setSlow] = useState(false)
  useEffect(() => { if (connected) { setSlow(false); return undefined } const t = setTimeout(() => setSlow(true), 2500); return () => clearTimeout(t) }, [connected])
  const state = !connected && slow ? (outbox.length ? `Offline. ${outbox.length} change${outbox.length === 1 ? '' : 's'} waiting` : 'Offline. You can keep working') : outbox.length ? `Saving ${outbox.length}` : null
  if (!mobile && !state) return null
  return (
    <header className="no-print z-20 flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface/80 px-3 backdrop-blur md:absolute md:right-5 md:top-2 md:h-auto md:border-0 md:bg-transparent md:px-0 md:backdrop-blur-none">
      {mobile && <><IconButton label="Menu" icon={Menu} onClick={onMenu} /><Link to={`/w/${wsId}`} className="flex min-w-0 items-center gap-2 rounded"><Logo size={24} /><span className="truncate font-display font-semibold">{workspace?.name}</span></Link><span className="flex-1" /></>}
      {state && <button type="button" onClick={() => { flushOutbox(); refresh() }} className="flex h-8 min-w-0 items-center gap-1.5 rounded-full bg-sun-soft px-3 text-xs font-semibold text-sun-ink"><RefreshCw size={13} className="shrink-0" /><span className="truncate">{state}</span></button>}
      {mobile && ready && others.length > 0 && <Tooltip label={`${others.map(personName).join(', ')} here now`}><span className="flex -space-x-1.5">{others.slice(0, 2).map((m) => <Avatar key={m.user_id} person={m} size={26} online className="ring-2 ring-canvas" />)}</span></Tooltip>}
      {mobile && <IconButton label="Search" icon={Search} onClick={() => openDialog('palette')} />}
    </header>
  )
}

function TabBar({ wsId }) {
  const unread = useStore((s) => s.notifications.filter((n) => !n.read_at).length)
  const write = useCanWrite()
  const lists = useStore((s) => s.lists)
  const { pathname } = useLocation()
  const listId = Number(pathname.match(/\/l\/(\d+)/)?.[1]) || undefined
  // Only where adding is the likely next step. Checklists already have a big add box.
  const show = write && (/^\/w\/\d+(\/mine|\/[pl]\/.*)?\/?$/.test(pathname)) && lists[listId]?.kind !== 'checklist'
  const tab = ({ isActive }) => cx('relative flex flex-1 flex-col items-center gap-0.5 py-2 text-2xs font-semibold', isActive ? 'text-brand-ink' : 'text-muted')
  return (
    <>
      {show && <button type="button" aria-label="Quick add" onClick={() => openDialog('quick-add', { listId })} className="fixed bottom-[calc(4.6rem+env(safe-area-inset-bottom))] right-4 z-20 grid h-14 w-14 place-items-center rounded-2xl bg-brand text-brand-on shadow-lift"><Plus size={26} /></button>}
      <nav aria-label="Tabs" className="no-print z-20 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        <NavLink to={`/w/${wsId}`} end className={tab}><House size={21} />Home</NavLink>
        <NavLink to={`/w/${wsId}/mine`} className={tab}><CircleCheckBig size={21} />My tasks</NavLink>
        <NavLink to={`/w/${wsId}/inbox`} className={tab}><Inbox size={21} />Inbox{unread > 0 && <span className="num absolute left-1/2 top-1 ml-1.5 rounded-full bg-sun px-1 text-[10px] font-bold leading-4 text-[#2a1c00]">{unread > 99 ? '99+' : unread}</span>}</NavLink>
      </nav>
    </>
  )
}

function Toasts() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-[90] flex flex-col items-center gap-2 px-4 md:bottom-6">
      {toasts.map((t) => (
        <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} className={cx('pointer-events-auto flex max-w-md animate-rise items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium shadow-pop', t.kind === 'error' ? 'bg-danger text-white dark:text-[#2b0a08]' : 'bg-ink text-canvas')}>
          <span>{t.message}</span>
          {t.action && <button type="button" onClick={() => { t.action.run(); dismissToast(t.id) }} className="rounded font-bold underline underline-offset-2">{t.action.label}</button>}
          <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)} className="-mr-1 opacity-70 hover:opacity-100"><X size={15} /></button>
        </div>
      ))}
    </div>
  )
}

const GO = { h: '', m: 'mine', i: 'inbox', s: 'insights', w: 'workload', g: 'goals', a: 'automations', p: 'people' }
function useShortcuts(navigate) {
  const pending = useRef(0)
  useHotkey((e, typing) => {
    const s = useStore.getState()
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openDialog('palette'); return }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || s.dialog || s.focusId || !s.ready) return
    const k = e.key.toLowerCase()
    if (Date.now() - pending.current < 1200 && k in GO) { pending.current = 0; e.preventDefault(); navigate(`/w/${s.wsId}${GO[k] && `/${GO[k]}`}`); return }
    if (k === 'g') pending.current = Date.now()
    else if (e.key === '?') openDialog('shortcuts')
    else if (k === '/') { e.preventDefault(); openDialog('palette') }
    else if (k === 'c' || k === 'q') { e.preventDefault(); openDialog('quick-add', { listId: Number(window.location.pathname.match(/\/l\/(\d+)/)?.[1]) || undefined }) }
    else if (e.key === 'Escape') { if (document.querySelector('[data-radix-popper-content-wrapper]')) return; if (s.selection.size) clearSelection(); else if (s.panelId) openItem(null) }
  })
}
