import { useMemo } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { ChartNoAxesColumn, ChevronRight, ChevronsUpDown, CircleCheckBig, Gauge, House, Inbox, LogOut, MonitorSmartphone, Moon, Plus, Search, Settings, SquarePen, Sun, Target, Trash2, UsersRound, Zap } from 'lucide-react'
import { openDialog, setPref, setTheme, signOut, useStore } from '../../lib/store'
import { colorFor } from '../../lib/constants'
import { today } from '../../lib/dates'
import { useCanWrite } from '../../lib/hooks'
import { Avatar, Logo, MenuItem, MenuLabel, MenuLine, Popover, cx, personName } from '../../ui'

const row = 'flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors focus-visible:!ring-offset-side'
const Item = ({ to, icon: Icon, children, badge, end, onNavigate }) => (
  <NavLink to={to} end={end} onClick={onNavigate} className={({ isActive }) => cx(row, isActive ? 'bg-side-hover text-side-ink' : 'text-side-muted hover:bg-side-hover/60 hover:text-side-ink')}>
    <Icon size={17} aria-hidden="true" /><span className="flex-1 truncate">{children}</span>{badge > 0 && <span className="num rounded-full bg-sun px-1.5 text-2xs font-bold leading-[18px] text-[#2a1c00]">{badge > 99 ? '99+' : badge}</span>}
  </NavLink>
)

export function Sidebar({ onNavigate }) {
  const { wsId, workspace, workspaces, projects, lists, items, notifications, members, user, online, prefs, theme } = useStore()
  const write = useCanWrite()
  const navigate = useNavigate()
  const here = online.filter((o) => o.user_id !== user?.id).map((o) => members.find((m) => m.user_id === o.user_id)).filter(Boolean)
  const base = `/w/${wsId}`
  const shut = prefs.sidebar?.shut || []
  const now = today()
  const { counts, mineLate } = useMemo(() => {
    const c = {}; let late = 0
    for (const i of Object.values(items)) if (!i.completed) { c[i.list_id] = (c[i.list_id] || 0) + 1; if (i.assignee_id === user?.id && i.due_date && i.due_date <= now) late += 1 }
    return { counts: c, mineLate: late }
  }, [items, user?.id, now])
  const live = Object.values(lists).filter((l) => !l.archived).sort((a, b) => a.position - b.position || a.id - b.id)
  const shared = live.filter((l) => l.external)
  const toggle = (id) => setPref('sidebar', { shut: shut.includes(id) ? shut.filter((x) => x !== id) : [...shut, id] })
  const quick = (name, props) => { onNavigate?.(); openDialog(name, props) }
  const ListLink = ({ l }) => (
    <NavLink to={`${base}/l/${l.id}`} onClick={onNavigate} className={({ isActive }) => cx(row, '!h-8 pl-[30px]', isActive ? 'bg-side-hover text-side-ink' : 'text-side-muted hover:bg-side-hover/60 hover:text-side-ink')}>
      <span className="min-w-0 flex-1 truncate">{l.icon ? `${l.icon} ` : ''}{l.name}</span>{counts[l.id] > 0 && <span className="num text-xs opacity-70">{counts[l.id]}</span>}</NavLink>
  )
  return (
    <nav aria-label="Main" className="flex h-full flex-col bg-side text-side-ink">
      <div className="p-3 pb-2">
        <Popover className="w-64" trigger={<button type="button" className="flex h-11 w-full items-center gap-2.5 rounded-lg px-2 hover:bg-side-hover"><Logo size={28} /><span className="min-w-0 flex-1"><span className="block truncate font-display text-[0.98rem] font-semibold leading-tight">{workspace?.name || 'CollaborList'}</span></span><ChevronsUpDown size={15} className="text-side-muted" /></button>}>
          {(close) => <><MenuLabel>Workspaces</MenuLabel>{workspaces.map((w) => <MenuItem key={w.id} selected={w.id === wsId} onClick={() => { close(); onNavigate?.(); navigate(`/w/${w.id}`) }}>{w.name}</MenuItem>)}<MenuLine /><MenuItem icon={Plus} onClick={() => { close(); quick('new-workspace') }}>New workspace</MenuItem><MenuItem icon={UsersRound} onClick={() => { close(); onNavigate?.(); navigate(`${base}/people`) }}>People and invites</MenuItem></>}
        </Popover>
      </div>
      <div className="flex gap-1.5 px-3 pb-2">
        <button type="button" onClick={() => quick('palette')} className="flex h-9 flex-1 items-center gap-2 rounded-lg border border-side-line px-2.5 text-sm text-side-muted hover:bg-side-hover"><Search size={15} />Search<kbd className="ml-auto max-md:hidden font-sans text-xs opacity-70">{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd></button>
        {write && <button type="button" aria-label="Quick add (C)" title="Quick add (C)" onClick={() => quick('quick-add')} className="grid h-9 w-9 place-items-center rounded-lg bg-sun text-[#2a1c00] hover:brightness-105"><SquarePen size={17} /></button>}
      </div>
      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <div className="space-y-0.5">
          <Item {...{ onNavigate }} to={base} end icon={House}>Home</Item>
          <Item {...{ onNavigate }} to={`${base}/mine`} icon={CircleCheckBig} badge={mineLate}>My tasks</Item>
          <Item {...{ onNavigate }} to={`${base}/inbox`} icon={Inbox} badge={notifications.filter((n) => !n.read_at).length}>Inbox</Item>
          <Item {...{ onNavigate }} to={`${base}/insights`} icon={ChartNoAxesColumn}>Insights</Item>
          {members.length > 1 && <Item {...{ onNavigate }} to={`${base}/workload`} icon={Gauge}>Workload</Item>}
          <Item {...{ onNavigate }} to={`${base}/goals`} icon={Target}>Goals</Item>
          <Item {...{ onNavigate }} to={`${base}/automations`} icon={Zap}>Automations</Item>
        </div>
        <div className="mb-1 mt-5 flex items-center justify-between pl-2.5"><h2 className="text-xs font-semibold text-side-muted">Projects</h2>
          {write && <Popover align="end" trigger={<button type="button" aria-label="New list or project" className="grid h-7 w-7 place-items-center rounded-md text-side-muted hover:bg-side-hover hover:text-side-ink"><Plus size={16} /></button>}>{(close) => <><MenuItem onClick={() => { close(); quick('new-list') }}>New list</MenuItem><MenuItem onClick={() => { close(); quick('project') }}>New project</MenuItem><MenuItem onClick={() => { close(); quick('templates') }}>From a template</MenuItem></>}</Popover>}</div>
        {projects.filter((p) => !p.archived).map((p) => {
          const inside = live.filter((l) => l.project_id === p.id && !l.external); const closed = shut.includes(p.id)
          return (
            <div key={p.id} className="group/p">
              <div className="flex items-center"><button type="button" aria-label={`${closed ? 'Show' : 'Hide'} lists in ${p.name}`} aria-expanded={!closed} onClick={() => toggle(p.id)} className="grid h-8 w-6 place-items-center rounded text-side-muted hover:text-side-ink"><ChevronRight size={14} className={cx('transition-transform', !closed && 'rotate-90')} /></button>
                <NavLink to={`${base}/p/${p.id}`} onClick={onNavigate} className={({ isActive }) => cx(row, '!h-8 !px-1.5 font-semibold', isActive ? 'bg-side-hover' : 'hover:bg-side-hover/60')}>{p.icon ? <span className="w-4 text-center text-sm" aria-hidden="true">{p.icon}</span> : <span className="mx-[3px] h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.color || colorFor(p.name) }} />}<span className="truncate">{p.name}</span></NavLink>
                {write && <button type="button" aria-label={`New list in ${p.name}`} onClick={() => quick('new-list', { projectId: p.id })} className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-side-muted opacity-0 hover:bg-side-hover focus:opacity-100 group-hover/p:opacity-100"><Plus size={15} /></button>}</div>
              {!closed && inside.map((l) => <ListLink key={l.id} l={l} />)}
            </div>
          )
        })}
        {shared.length > 0 && <><h2 className="mb-1 mt-5 pl-2.5 text-xs font-semibold text-side-muted">Shared with me</h2>{shared.map((l) => <ListLink key={l.id} l={l} />)}</>}
      </div>
      <div className="flex items-center gap-1 border-t border-side-line p-2.5">
        <Popover side="top" className="w-60" trigger={<button type="button" className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 hover:bg-side-hover"><Avatar person={user} size={28} /><span className="min-w-0 truncate text-sm font-semibold">{personName(user)}</span></button>}>
          {(close) => <><p className="truncate px-2.5 py-1.5 text-xs text-faint">{user?.email}</p><MenuItem icon={Settings} onClick={() => { close(); onNavigate?.(); navigate(`${base}/settings`) }}>Settings</MenuItem><MenuItem icon={Trash2} onClick={() => { close(); onNavigate?.(); navigate(`${base}/trash`) }}>Trash</MenuItem>
            <MenuLine />{[['system', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => <MenuItem key={k} selected={theme === k} icon={k === 'dark' ? Moon : k === 'light' ? Sun : MonitorSmartphone} onClick={() => setTheme(k)}>{l}</MenuItem>)}<MenuLine /><MenuItem icon={LogOut} onClick={signOut}>Sign out</MenuItem></>}
        </Popover>
        {here.length > 0 && <span title={`Here now: ${here.map(personName).join(', ')}`} className="flex -space-x-1.5 pr-1">{here.slice(0, 3).map((m) => <Avatar key={m.user_id} person={m} size={24} online className="ring-2 ring-side" />)}{here.length > 3 && <span className="num pl-2.5 text-xs text-side-muted">+{here.length - 3}</span>}</span>}
      </div>
    </nav>
  )
}
