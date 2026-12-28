import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ListChecks, Lock, SquareKanban, UsersRound, X } from 'lucide-react'
import { api } from '../../lib/api'
import { addMany, attempt, closeDialog, createItem, dropList, openDialog, openItem, putEntity, putList, saveList, setPref, toast, useStore } from '../../lib/store'
import { PALETTE } from '../../lib/constants'
import { splitLines } from '../../lib/parse'
import { useCanAdmin, useGo } from '../../lib/hooks'
import { Avatar, Button, Dialog, Field, IconButton, Segmented, Swatches, cx, personName } from '../../ui'
import { ParsedChips, useQuickParse } from '../items/QuickInput'
import { TemplatesDialog } from '../pages/Templates'
import { GoalDialog } from '../pages/GoalsPage'
import { AutomationDialog } from '../pages/AutomationsPage'
import { InviteDialog } from '../pages/PeoplePage'
import { CommandPalette } from './CommandPalette'

const ALL = {
  palette: CommandPalette, templates: TemplatesDialog, goal: GoalDialog, automation: AutomationDialog, invite: InviteDialog,
  confirm: Confirm, 'quick-add': QuickAdd, 'new-list': NewList, project: ProjectDialog, share: Share, 'new-workspace': NewWorkspace, shortcuts: Shortcuts,
}
export function Dialogs() {
  const dialog = useStore((s) => s.dialog)
  const Body = dialog && ALL[dialog.name]
  return Body ? <Body key={dialog.name} {...dialog.props} onClose={closeDialog} /> : null
}

function Confirm({ title, body, action, run, onClose }) {
  const [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); try { await run(); onClose() } catch (e) { toast(e.message, { kind: 'error' }); setBusy(false) } }
  return <Dialog title={title} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" autoFocus disabled={busy} onClick={go}>{action}</Button></>}><p className="text-muted">{body}</p></Dialog>
}

function QuickAdd({ listId, defaults = {}, onClose }) {
  const { lists, projects, prefs, tags } = useStore()
  const usable = Object.values(lists).filter((l) => l.can_edit && !l.archived)
  const last = prefs.quick?.list
  const [target, setTarget] = useState([listId, last, usable.find((l) => l.kind === 'tasks')?.id, usable[0]?.id].find((id) => usable.some((l) => l.id === id)))
  const [value, setValue] = useState('')
  const list = lists[target]
  const parsed = useQuickParse(value, target, list?.kind !== 'checklist')
  const lines = splitLines(value)
  const add = async (again) => {
    if (!target || !value.trim()) return
    setPref('quick', { list: target })
    if (lines.length > 1) { const n = lines.length; addMany(target, lines.slice(0, 200).map((text) => ({ ...defaults, text: text.slice(0, 1000) }))); toast(`${n} items added to ${list.name}`) } else {
      createItem(target, { ...defaults, ...parsed.patch, text: parsed.text }).then((i) => i && toast(`Added to ${list.name}`, { action: { label: 'Open', run: () => openItem(i.id) } }))
    }
    setValue(''); parsed.reset(); if (!again) onClose()
  }
  if (!usable.length) return <Dialog title="Make a list first" onClose={onClose}><p className="mb-4 text-muted">Items live in lists.</p><Button variant="primary" onClick={() => openDialog('new-list')}>New list</Button></Dialog>
  return (
    <Dialog bare title="Quick add" onClose={onClose}>
      <div className="p-5 pb-3">
        <textarea autoFocus rows={Math.min(8, Math.max(2, value.split('\n').length))} value={value} onChange={(e) => setValue(e.target.value)} placeholder="What needs doing?" aria-label="What needs doing?" maxLength={20000} className="w-full resize-none bg-transparent font-display text-xl font-medium placeholder:text-faint"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); add(e.metaKey || e.ctrlKey) } }} />
        {lines.length > 1 ? <p className="text-sm font-semibold text-brand-ink">{lines.length} separate items</p> : <ParsedChips parsed={parsed} />}
        {!value && list?.kind !== 'checklist' && <p className="text-sm text-faint">Try “Send invoice friday !high ~1h{tags[0] ? ` #${tags[0].name.toLowerCase().replace(/\s+/g, '-')}` : ''}” or “Water plants every 3 days”. Paste several lines to add them all.</p>}
      </div>
      <div className="flex items-center gap-2 border-t border-line p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
        <select aria-label="List" value={target} onChange={(e) => setTarget(Number(e.target.value))} className="field !w-auto min-w-0 max-w-[55%] !py-1.5 text-sm">
          {projects.filter((p) => !p.archived && usable.some((l) => l.project_id === p.id)).map((p) => <optgroup key={p.id} label={p.name}>{usable.filter((l) => l.project_id === p.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>)}
          {usable.some((l) => l.external) && <optgroup label="Shared with me">{usable.filter((l) => l.external).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
        </select>
        <span className="flex-1" /><Button className="hidden sm:inline-flex" variant="ghost" disabled={!value.trim()} onClick={() => add(true)}>Add another</Button><Button variant="primary" disabled={!value.trim()} onClick={() => add(false)}>Add</Button>
      </div>
    </Dialog>
  )
}

const LIST_ICONS = ['🛒', '🏠', '🧹', '🍽️', '✈️', '🎁', '💡', '📦', '🛠️', '📣', '🎨', '📚', '💰', '🩺', '🌱', '🎉']
function NewList({ projectId, onClose }) {
  const { projects, prefs, members, wsId } = useStore()
  const live = projects.filter((p) => !p.archived)
  const [name, setName] = useState('')
  const [kind, setKind] = useState(prefs.quick?.kind || 'checklist')
  const [icon, setIcon] = useState(null)
  const [project, setProject] = useState(projectId || live[0]?.id || '')
  const [isPrivate, setPrivate] = useState(false)
  const [busy, setBusy] = useState(false)
  const go = useGo()
  const save = async (e) => {
    e.preventDefault(); setBusy(true)
    const l = await attempt(async () => {
      let pid = project
      if (!pid) { const p = await api.post(`/workspaces/${wsId}/projects`, { name: 'General' }); putEntity({ type: 'projects', upsert: p }); pid = p.id }
      return api.post('/lists', { name: name.trim(), kind, icon, project_id: Number(pid), visibility: isPrivate ? 'private' : 'workspace' })
    })
    setBusy(false)
    if (l) { putList(l); setPref('quick', { kind }); onClose(); go(`l/${l.id}`) }
  }
  const Kind = ({ value, icon: Icon, title, children }) => <button type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={cx('rounded-xl border p-3.5', kind === value ? 'border-brand bg-brand-soft/60 ring-1 ring-brand' : 'border-line hover:bg-sunken')}><Icon size={20} className={kind === value ? 'text-brand-ink' : 'text-muted'} /><span className="mt-2 block font-semibold">{title}</span><span className="block text-sm text-muted">{children}</span></button>
  return (
    <Dialog title="New list" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Name"><input autoFocus required value={name} onChange={(e) => setName(e.target.value)} maxLength={255} placeholder={kind === 'checklist' ? 'Groceries' : 'Website redesign'} className="field" /></Field>
        <div className="grid grid-cols-2 gap-3"><Kind value="checklist" icon={ListChecks} title="Checklist">Tap to tick. Groceries, packing, errands.</Kind><Kind value="tasks" icon={SquareKanban} title="Tasks">Dates, people, boards and timelines.</Kind></div>
        <div><p className="label mb-1.5">Icon</p><div className="flex flex-wrap gap-1">{LIST_ICONS.map((x) => <button key={x} type="button" aria-label={`Icon ${x}`} aria-pressed={icon === x} onClick={() => setIcon(icon === x ? null : x)} className={cx('grid h-9 w-9 place-items-center rounded-lg text-lg hover:bg-sunken', icon === x && 'bg-brand-soft ring-2 ring-brand')}>{x}</button>)}</div></div>
        {live.length > 1 && <Field label="Project"><select value={project} onChange={(e) => setProject(e.target.value)} className="field">{live.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
        {members.length > 1 && <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--brand))]" /><span><span className="font-semibold">Keep it private</span> <span className="text-muted">Only you see it until you share it.</span></span></label>}
        <div className="flex items-center gap-2 pt-1"><Button variant="ghost" onClick={() => openDialog('templates', { projectId })}>Use a template</Button><span className="flex-1" /><Button type="submit" variant="primary" disabled={!name.trim() || busy}>Create list</Button></div>
      </form>
    </Dialog>
  )
}

function ProjectDialog({ projectId, onClose }) {
  const { projects, wsId, lists } = useStore()
  const p = projects.find((x) => x.id === projectId)
  const [name, setName] = useState(p?.name || '')
  const [color, setColor] = useState(p?.color || PALETTE[projects.length % PALETTE.length])
  const [icon, setIcon] = useState(p?.icon || '')
  const admin = useCanAdmin()
  const go = useGo()
  const save = (e) => { e.preventDefault(); attempt(async () => { const body = { name: name.trim(), color, icon: icon || null }; const r = p ? await api.put(`/projects/${p.id}`, body) : await api.post(`/workspaces/${wsId}/projects`, body); putEntity({ type: 'projects', upsert: r }); onClose(); if (!p) go(`p/${r.id}`) }) }
  const inside = Object.values(lists).filter((l) => l.project_id === projectId)
  const remove = () => openDialog('confirm', { title: `Delete “${p.name}”?`, body: inside.length ? `This deletes its ${inside.length} list${inside.length === 1 ? '' : 's'} and everything in them, for everyone, along with goals that track their progress. It cannot be undone. Archive it instead if you may need it again.` : 'The project is empty.', action: 'Delete project', run: async () => { await api.del(`/projects/${p.id}`); go(''); inside.forEach((l) => dropList(l.id)); putEntity({ type: 'projects', remove: p.id }) } })
  return (
    <Dialog title={p ? 'Project settings' : 'New project'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Name"><input autoFocus={!p} required value={name} onChange={(e) => setName(e.target.value)} maxLength={255} className="field" /></Field>
        <div><p className="label mb-2">Color</p><Swatches colors={PALETTE} value={color} onChange={setColor} /></div>
        <div><p className="label mb-1.5">Icon</p><div className="flex flex-wrap gap-1">{LIST_ICONS.map((x) => <button key={x} type="button" aria-label={`Icon ${x}`} aria-pressed={icon === x} onClick={() => setIcon(icon === x ? '' : x)} className={cx('grid h-9 w-9 place-items-center rounded-lg text-lg hover:bg-sunken', icon === x && 'bg-brand-soft ring-2 ring-brand')}>{x}</button>)}</div></div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {p && <Button variant="ghost" onClick={() => attempt(async () => { putEntity({ type: 'projects', upsert: await api.put(`/projects/${p.id}`, { archived: !p.archived }) }); onClose() })}>{p.archived ? 'Bring back' : 'Archive'}</Button>}
          {p && admin && <Button variant="ghost" className="!text-danger-ink" onClick={remove}>Delete</Button>}
          <span className="flex-1" /><Button type="submit" variant="primary" disabled={!name.trim()}>{p ? 'Save' : 'Create project'}</Button></div>
      </form>
    </Dialog>
  )
}

function Share({ listId, onClose }) {
  const { lists, members, user, workspace } = useStore()
  const list = lists[listId]
  const [email, setEmail] = useState('')
  const [permission, setPermission] = useState('edit')
  const admin = useCanAdmin()
  if (!list) return null
  const mine = list.owner_id === user.id
  const owner = members.find((m) => m.user_id === list.owner_id)
  const share = (e, to = email, perm = permission) => { e?.preventDefault(); attempt(async () => { putList(await api.post(`/lists/${listId}/share`, { email: to, permission: perm })); setEmail('') }) }
  const drop = (s) => attempt(async () => { await api.del(`/lists/${listId}/shares/${s.user_id}`); putList({ ...useStore.getState().lists[listId], shares: list.shares.filter((x) => x.user_id !== s.user_id) }) })
  return (
    <Dialog title={`Share “${list.name}”`} onClose={onClose}>
      {!list.external && (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-line p-3.5"><span className="grid h-9 w-9 place-items-center rounded-lg bg-sunken text-muted">{list.visibility === 'private' ? <Lock size={17} /> : <UsersRound size={17} />}</span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{list.visibility === 'private' ? 'Private' : `Everyone in ${workspace.name}`}</span><span className="block text-sm text-muted">{list.visibility === 'private' ? 'Only the people below can open it' : `${members.length} ${members.length === 1 ? 'person' : 'people'} can open it. Guests can only look and comment.`}</span></span>
          {mine && <Segmented label="Who can open it" value={list.visibility} onChange={(visibility) => saveList(listId, { visibility })} options={[{ value: 'workspace', label: 'Shared' }, { value: 'private', label: 'Private' }]} />}</div>
      )}
      {mine && (
        <form onSubmit={share} className="mb-4"><p className="label mb-1.5">Add someone to just this list</p>
          <div className="flex gap-2"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" placeholder="Their CollaborList email" className="field min-w-0 flex-1 text-sm" /><select aria-label="Permission" value={permission} onChange={(e) => setPermission(e.target.value)} className="field !w-auto text-sm"><option value="edit">Can edit</option><option value="view">Can view</option></select><Button type="submit" variant="primary" className="!h-auto">Share</Button></div></form>
      )}
      {(list.shares.length > 0 || list.visibility === 'private') && <ul className="divide-y divide-line">
        {owner && <li className="flex items-center gap-3 py-2"><Avatar person={owner} size={28} /><span className="flex-1 truncate text-sm font-medium">{personName(owner)}</span><span className="text-sm text-muted">Owner</span></li>}
        {list.shares.map((s) => <li key={s.user_id} className="flex items-center gap-3 py-2"><Avatar person={members.find((m) => m.user_id === s.user_id) || s} size={28} /><span className="min-w-0 flex-1 truncate text-sm font-medium">{personName(members.find((m) => m.user_id === s.user_id) || s)}</span>
          {mine ? <><select aria-label={`Permission for ${s.email}`} value={s.permission} onChange={(e) => share(null, s.email, e.target.value)} className="field !w-auto !py-1 text-sm"><option value="edit">Can edit</option><option value="view">Can view</option></select><IconButton label="Remove" icon={X} size={15} onClick={() => drop(s)} /></> : <span className="text-sm text-muted">{s.permission === 'edit' ? 'Can edit' : 'Can view'}</span>}</li>)}</ul>}
      {!list.external && admin && list.visibility !== 'private' && <p className="mt-4 text-sm text-muted">Want them to see everything here? <button type="button" onClick={() => openDialog('invite')} className="font-semibold text-brand-ink underline underline-offset-2">Invite them to the workspace</button></p>}
    </Dialog>
  )
}

function NewWorkspace({ onClose }) {
  const [name, setName] = useState('')
  const navigate = useNavigate()
  const save = (e) => { e.preventDefault(); attempt(async () => { const w = await api.post('/workspaces', { name: name.trim() }); useStore.setState((s) => ({ workspaces: [...s.workspaces.filter((x) => x.id !== w.id), { role: 'owner', ...w }] })); onClose(); navigate(`/w/${w.id}`) }) }
  return <Dialog title="New workspace" description="A separate space with its own people, projects and reports. Keep home and work apart." onClose={onClose}><form onSubmit={save} className="space-y-4"><Field label="Name"><input autoFocus required value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className="field" /></Field><div className="flex justify-end"><Button type="submit" variant="primary" disabled={!name.trim()}>Create workspace</Button></div></form></Dialog>
}

const KEYS = [['C', 'Add a task'], ['Ctrl or ⌘ K', 'Search and commands'], ['G then H', 'Home'], ['G then M', 'My tasks'], ['G then I', 'Inbox'], ['G then S', 'Insights'], ['G then W', 'Workload'], ['G then G', 'Goals'], ['G then A', 'Automations'], ['Ctrl, ⌘ or Shift + click', 'Select items'], ['Esc', 'Close or clear selection'], ['?', 'This list']]
function Shortcuts({ onClose }) {
  return <Dialog title="Keyboard shortcuts" onClose={onClose}><dl className="divide-y divide-line">{KEYS.map(([k, l]) => <div key={k} className="flex items-center justify-between py-2 text-sm"><dt>{l}</dt><dd><kbd className="rounded-md border border-line bg-sunken px-2 py-0.5 font-sans text-xs font-semibold text-muted">{k}</kbd></dd></div>)}</dl></Dialog>
}
