import { useEffect, useState } from 'react'
import { Bell, Download } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api, download, session } from '../../lib/api'
import { attempt, openDialog, putEntity, setTheme, toast, useStore } from '../../lib/store'
import { PALETTE } from '../../lib/constants'
import { getPermission, pushSupported, subscribeToPush, unsubscribeFromPush } from '../../lib/push'
import { useCanAdmin, useCanWrite } from '../../lib/hooks'
import { Avatar, Button, Field, Page, Segmented, Swatches, Switch } from '../../ui'

const Section = ({ title, children }) => <section className="card mb-5 p-5"><h2 className="mb-4 font-display text-lg font-semibold">{title}</h2>{children}</section>
const HOURS = Array.from({ length: 24 }, (_, h) => h)
const hourName = (h) => new Date(2020, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })

export function SettingsPage() {
  const { user, theme, workspace, wsId, role, projects, workspaces } = useStore()
  const admin = useCanAdmin(); const write = useCanWrite()
  const [name, setName] = useState(user.name || '')
  const [wsName, setWsName] = useState(workspace.name)
  const navigate = useNavigate()
  const saveMe = (patch) => attempt(async () => { const u = await api.patch('/me', patch); session.save({ user: u }); useStore.setState({ user: u }); putEntity({ type: 'members', upsert: { user_id: u.id, name: u.name, avatar_color: u.avatar_color } }); toast('Saved') })
  const remove = () => openDialog('confirm', { title: `Delete “${workspace.name}”?`, body: 'Every project, list and item in it is deleted for everyone. Other people’s private lists move to a workspace of their own. This cannot be undone.', action: 'Delete workspace', run: async () => { await api.del(`/workspaces/${wsId}`); const rest = workspaces.filter((w) => w.id !== wsId); useStore.setState({ workspaces: rest }); navigate(rest[0] ? `/w/${rest[0].id}` : '/') } })
  return (
    <Page title="Settings">
      <Section title="You">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); saveMe({ name: name.trim() }) }}><Avatar person={{ ...user, name }} size={44} /><div className="min-w-48 flex-1"><Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="field" /></Field></div><Button type="submit" className="!h-10" disabled={!name.trim() || name.trim() === user.name}>Save</Button></form>
        <p className="mt-2 text-sm text-muted">Signed in as {user.email}</p>
        <p className="label mb-2 mt-5">Your color</p><Swatches colors={PALETTE} value={user.avatar_color} onChange={(c) => saveMe({ avatar_color: c })} />
        <p className="label mb-2 mt-5">Appearance</p><Segmented label="Appearance" value={theme} onChange={setTheme} options={[{ value: 'system', label: 'Match device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
      </Section>
      <Notifications projects={projects.filter((p) => !p.archived)} />
      <Section title="This workspace">
        {admin && <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); attempt(async () => { const w = await api.put(`/workspaces/${wsId}`, { name: wsName.trim() }); putEntity({ type: 'workspace', upsert: { id: w.id, name: w.name } }); toast('Saved') }) }}><div className="flex-1"><Field label="Name"><input value={wsName} onChange={(e) => setWsName(e.target.value)} maxLength={100} className="field" /></Field></div><Button type="submit" className="!h-10" disabled={!wsName.trim() || wsName.trim() === workspace.name}>Save</Button></form>}
        <Archived />
        <div className="mt-5 flex flex-wrap gap-2">{write && <Button icon={Download} onClick={() => attempt(() => download(`/workspaces/${wsId}/export.csv`, 'collaborlist-export.csv'))}>Export everything as CSV</Button>}{role === 'owner' && workspaces.length > 1 && <Button className="!text-danger-ink" onClick={remove}>Delete workspace</Button>}</div>
      </Section>
    </Page>
  )
}

function Archived() {
  const { lists, projects } = useStore()
  const navigate = useNavigate()
  const wsId = useStore((s) => s.wsId)
  const rows = [...projects.filter((p) => p.archived).map((p) => ({ key: `p${p.id}`, name: p.name, what: 'Project', to: `p/${p.id}` })), ...Object.values(lists).filter((l) => l.archived).map((l) => ({ key: `l${l.id}`, name: l.name, what: 'List', to: `l/${l.id}` }))]
  if (!rows.length) return null
  return <><p className="label mb-2 mt-5">Archived</p><ul className="divide-y divide-line rounded-lg border border-line">{rows.map((r) => <li key={r.key}><button type="button" onClick={() => navigate(`/w/${wsId}/${r.to}`)} className="flex w-full items-center justify-between px-3 py-2 text-sm hover:bg-sunken"><span className="font-medium">{r.name}</span><span className="text-faint">{r.what}</span></button></li>)}</ul></>
}

function Notifications({ projects }) {
  const [prefs, setPrefs] = useState(null)
  const [key, setKey] = useState(null)
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    attempt(async () => setPrefs(await api.get('/notification-prefs')))
    api.get('/push/vapid-public-key').then((r) => setKey(r.publicKey)).catch(() => {})
    // No worker is registered in development, and `ready` would then never resolve.
    if (pushSupported()) navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setOn(Boolean(s)))
  }, [])
  const save = (patch) => { setPrefs({ ...prefs, ...patch }); attempt(async () => setPrefs(await api.put('/notification-prefs', patch))) }
  const togglePush = async (want) => {
    setBusy(true)
    await attempt(async () => { if (want) { const s = await subscribeToPush(key); setOn(Boolean(s)); if (!s) toast(getPermission() === 'denied' ? 'Your browser is blocking notifications for this site' : 'Notifications were not turned on', { kind: 'error' }) } else { await unsubscribeFromPush(); setOn(false) } })
    setBusy(false)
  }
  const Row = ({ label, hint, children }) => <div className="flex items-center justify-between gap-4 py-2.5"><span><span className="block text-sm font-medium">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span>{children}</div>
  if (!prefs) return null
  const q = prefs.quietHours
  return (
    <Section title="Notifications">
      <p className="mb-2 text-sm text-muted">Everything reaches your Inbox. These choose what also reaches your phone or desktop.</p>
      <div className="divide-y divide-line">
        <Row label="On this device" hint={!pushSupported() ? 'This browser cannot show them. On iPhone, add CollaborList to your home screen first.' : !key ? 'The server has no push keys set up yet.' : null}><Switch label="Notifications on this device" checked={on} disabled={busy || !key || !pushSupported()} onChange={togglePush} /></Row>
        {[['assignments', 'Someone assigns you something'], ['mentions', 'Someone mentions you'], ['comments', 'Replies on your items'], ['reminders', 'Due dates']].map(([k, l]) => <Row key={k} label={l}><Switch label={l} checked={prefs[k]} onChange={(v) => save({ [k]: v })} /></Row>)}
        <Row label="Quiet hours" hint={q ? null : 'Hold notifications overnight.'}><span className="flex items-center gap-2 text-sm">{q && <><select aria-label="From" value={q.start} onChange={(e) => save({ quietHours: { ...q, start: Number(e.target.value) } })} className="field !w-auto !py-1 text-sm">{HOURS.map((h) => <option key={h} value={h}>{hourName(h)}</option>)}</select>to<select aria-label="Until" value={q.end} onChange={(e) => save({ quietHours: { ...q, end: Number(e.target.value) } })} className="field !w-auto !py-1 text-sm">{HOURS.map((h) => <option key={h} value={h}>{hourName(h)}</option>)}</select></>}<Switch label="Quiet hours" checked={Boolean(q)} onChange={(v) => save({ quietHours: v ? { start: 22, end: 7 } : null })} /></span></Row>
      </div>
      {projects.length > 1 && <><p className="label mb-1 mt-4">Projects that may notify you</p><div className="flex flex-wrap gap-2">{projects.map((p) => { const muted = prefs.muteProjects.includes(p.id); return <button key={p.id} type="button" aria-pressed={!muted} onClick={() => save({ muteProjects: muted ? prefs.muteProjects.filter((x) => x !== p.id) : [...prefs.muteProjects, p.id] })} className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-medium ${muted ? 'border-line text-faint line-through' : 'border-brand bg-brand-soft text-brand-ink'}`}>{!muted && <Bell size={13} />}{p.name}</button> })}</div></>}
    </Section>
  )
}
