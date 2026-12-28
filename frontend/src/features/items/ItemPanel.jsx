import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRightLeft, CalendarPlus, Clock, Copy, FileText, GitBranch, Link2, MoreHorizontal, Paperclip, Play, Plus, Repeat, Send, Sun, Trash2, X } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, createItem, deleteItems, openItem, toast, toggleDone, togglePlanned, updateItem, useStore } from '../../lib/store'
import { emit, onSync } from '../../lib/sync'
import { REPEATS, repeatLabel } from '../../lib/constants'
import { ago, minutesLabel, today } from '../../lib/dates'
import { childIndex, openBlockers } from '../../lib/query'
import { useIsMobile } from '../../lib/hooks'
import { Avatar, Button, DateMenu, IconButton, MenuItem, MenuLine, Picker, Popover, StatusIcon, cx, personName } from '../../ui'
import { AssigneePicker, CheckBox, DuePicker, PriorityPicker, StatusPicker, TagChip, TagPicker, peopleFor } from './fields'
import { QuickInput } from './QuickInput'
import { describeActivity } from './activity'
import { CustomField } from './CustomField'

export function ItemPanel() {
  const id = useStore((s) => s.panelId)
  const item = useStore((s) => s.items[id])
  const mobile = useIsMobile()
  if (!item) return null
  return (
    <>
      {mobile && <button type="button" aria-label="Close details" onClick={() => openItem(null)} className="fixed inset-0 z-30 animate-fade bg-[#0b1512]/45" />}
      <aside aria-label="Item details" className={mobile ? 'fixed inset-x-0 bottom-0 z-40 flex max-h-[92dvh] min-h-[60dvh] animate-sheet flex-col rounded-t-2xl bg-surface shadow-pop' : 'z-20 flex h-full w-[440px] shrink-0 animate-slide flex-col border-l border-line bg-surface max-lg:absolute max-lg:right-0 max-lg:shadow-pop'}>
        <PanelBody key={id} item={item} />
      </aside>
    </>
  )
}

const Row = ({ label, children }) => <div className="grid min-h-9 grid-cols-[104px_1fr] items-center"><span className="text-sm text-muted">{label}</span><div className="min-w-0">{children}</div></div>

function PanelBody({ item }) {
  const { items, lists, tags, members, user, plan, projects } = useStore()
  const navigate = useNavigate()
  const list = lists[item.list_id]
  const project = projects.find((p) => p.id === list?.project_id)
  const canEdit = Boolean(list?.can_edit)
  const [detail, setDetail] = useState(null)
  const [title, setTitle] = useState(item.text)
  const editing = useRef(false)
  useEffect(() => { if (!editing.current) setTitle(item.text) }, [item.text])

  const reload = useMemo(() => async () => {
    if (item.id < 0) return
    const d = await api.get(`/items/${item.id}`).catch((e) => { if (!e.offline) toast(e.message, { kind: 'error' }); return null })
    if (d) setDetail(d)
  }, [item.id])
  useEffect(() => { reload() }, [reload, item.updated_at, item.comment_count, item.attachment_count, item.tracked_minutes])

  const save = (patch) => updateItem(item.id, patch)
  const saveTitle = () => { editing.current = false; const t = title.trim(); if (t && t !== item.text) save({ text: t }); else setTitle(item.text) }
  const children = childIndex(items).get(item.id) || []
  const parent = items[item.parent_id]
  const blockers = openBlockers(item, items)
  const planned = (plan[today()] || []).includes(item.id)
  const duplicate = () => createItem(item.list_id, { text: item.text, notes: item.notes, priority: item.priority, estimate: item.estimate, assignee_id: item.assignee_id, due_date: item.due_date, start_date: item.start_date, tags: item.tags, parent_id: item.parent_id }).then((n) => n && openItem(n.id))
  const checklist = list?.kind === 'checklist'

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line pl-5 pr-3">
        <button type="button" onClick={() => navigate(`/w/${list?.external ? useStore.getState().wsId : list?.workspace_id}/l/${item.list_id}`)} className="min-w-0 truncate rounded text-sm font-medium text-muted hover:text-ink">
          {project && !list.external ? `${project.name} / ` : ''}{list?.name}
        </button>
        <span className="flex-1" />
        {canEdit && !item.completed && <IconButton label={planned ? 'Remove from today' : 'Add to today'} icon={Sun} active={planned} onClick={() => togglePlanned(item.id)} />}
        {canEdit && !item.completed && !checklist && <IconButton label="Start a focus session" icon={Play} onClick={() => useStore.setState({ focusId: item.id })} />}
        <Popover align="end" trigger={<IconButton label="More" icon={MoreHorizontal} />}>
          {(close) => (
            <>
              <MenuItem icon={Link2} onClick={() => { navigator.clipboard?.writeText(`${window.location.origin}/w/${useStore.getState().wsId}/l/${item.list_id}?item=${item.id}`); toast('Link copied'); close() }}>Copy link</MenuItem>
              {canEdit && <MenuItem icon={Copy} onClick={() => { duplicate(); close() }}>Duplicate</MenuItem>}
              {canEdit && <Popover side="left" trigger={<button type="button" className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium hover:bg-sunken"><ArrowRightLeft size={16} className="text-muted" />Move to another list</button>}>
                <Picker value={item.list_id} close={close} placeholder="Find a list" onChange={(v) => save({ list_id: v })} options={Object.values(lists).filter((l) => l.can_edit && !l.archived).map((l) => ({ value: l.id, label: l.name, hint: projects.find((p) => p.id === l.project_id)?.name }))} />
              </Popover>}
              {canEdit && <><MenuLine /><MenuItem icon={Trash2} danger onClick={() => { close(); deleteItems([item.id]) }}>Move to Trash</MenuItem></>}
            </>
          )}
        </Popover>
        <IconButton label="Close" icon={X} onClick={() => openItem(null)} />
      </header>

      <div className="scroll-slim min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        {parent && <button type="button" onClick={() => openItem(parent.id)} className="mt-3 flex max-w-full items-center gap-1.5 text-sm text-muted hover:text-ink"><GitBranch size={13} /><span className="truncate">{parent.text}</span></button>}
        <div className="flex items-start gap-3 pt-4">
          <span className="pt-1"><CheckBox checked={item.completed} disabled={!canEdit} onChange={() => toggleDone(item)} label={item.completed ? 'Mark as not done' : 'Mark as done'} size={22} /></span>
          <textarea value={title} readOnly={!canEdit} rows={1} aria-label="Title" maxLength={1000}
            ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` } }}
            onFocus={() => { editing.current = true }} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } if (e.key === 'Escape') { setTitle(item.text); editing.current = false } }}
            className={cx('w-full resize-none overflow-hidden bg-transparent font-display text-xl font-semibold leading-snug', item.completed && 'text-muted line-through decoration-1')} />
        </div>

        {blockers.length > 0 && (
          <div className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-ink">
            <span className="font-semibold">Waiting on </span>
            {blockers.map((b, i) => <span key={b.id}>{i > 0 && ', '}<button type="button" onClick={() => openItem(b.id)} className="underline underline-offset-2">{b.text}</button></span>)}
          </div>
        )}

        <div className="mt-4 space-y-0.5">
          {!checklist && <Row label="Status"><StatusPicker value={item.status} disabled={!canEdit} onChange={(status) => save({ status })} /></Row>}
          <Row label="Assignee"><AssigneePicker value={item.assignee_id} listId={item.list_id} disabled={!canEdit} onChange={(v) => save({ assignee_id: v })} /></Row>
          <Row label="Due"><div className="flex flex-wrap items-center"><DuePicker item={item} disabled={!canEdit} onChange={(v) => save({ due_date: v, ...(v ? {} : { recur_unit: null }) })} />
            {(canEdit || item.recur_unit) && item.due_date && <Popover trigger={<button type="button" disabled={!canEdit} className={cx('flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-sm hover:bg-sunken', item.recur_unit ? 'text-muted' : 'text-faint')}><Repeat size={13} />{repeatLabel(item.recur_unit, item.recur_interval) || 'Repeat'}</button>}>
              {(close) => <>{REPEATS.map((r) => <MenuItem key={r.label} selected={item.recur_unit === r.unit && item.recur_interval === r.n} onClick={() => { save({ recur_unit: r.unit, recur_interval: r.n }); close() }}>{r.label}</MenuItem>)}{item.recur_unit && <><MenuLine /><MenuItem onClick={() => { save({ recur_unit: null }); close() }}>Stop repeating</MenuItem></>}</>}
            </Popover>}</div></Row>
          {!checklist && (
            <>
              <Row label="Start"><Popover trigger={<button type="button" disabled={!canEdit} className={cx('num flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-sm hover:bg-sunken', !item.start_date && 'text-faint')}><CalendarPlus size={14} />{item.start_date ? new Date(`${item.start_date}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'Start date'}</button>}>{(close) => <DateMenu value={item.start_date} close={close} onChange={(v) => save({ start_date: v })} />}</Popover></Row>
              <Row label="Priority"><PriorityPicker value={item.priority} disabled={!canEdit} onChange={(priority) => save({ priority })} /></Row>
              <Row label="Estimate"><EstimateField item={item} canEdit={canEdit} onSave={(estimate) => save({ estimate })} onLogged={reload} /></Row>
              <Row label="Waiting on"><Dependencies item={item} canEdit={canEdit} /></Row>
            </>
          )}
          {!list?.external && <Row label="Tags"><div className="flex flex-wrap items-center gap-1 pl-1.5">{item.tags.map((t) => tags.find((x) => x.id === t)).filter(Boolean).map((t) => <TagChip key={t.id} tag={t} onRemove={canEdit ? () => save({ tags: item.tags.filter((x) => x !== t.id) }) : undefined} />)}{canEdit && <TagPicker value={item.tags} onChange={(v) => save({ tags: v })} />}</div></Row>}
          {(list?.field_defs || []).map((d) => <Row key={d.id} label={d.label || d.key}><CustomField def={d} item={item} disabled={!canEdit} /></Row>)}
        </div>

        <Notes key={`n${item.id}`} item={item} canEdit={canEdit} onSave={(notes) => save({ notes })} />

        {(children.length > 0 || canEdit) && !checklist && (
          <section className="mt-6">
            <h3 className="label flex items-center gap-2">Subtasks{children.length > 0 && <span className="num font-normal">{children.filter((c) => c.completed).length}/{children.length}</span>}</h3>
            <div className="mt-1.5 rounded-lg border border-line">
              {children.map((c) => (
                <div key={c.id} className="flex min-h-10 items-center gap-3 border-b border-line px-3">
                  <CheckBox checked={c.completed} disabled={!canEdit} onChange={() => toggleDone(c)} label={`Done: ${c.text}`} size={18} />
                  <button type="button" onClick={() => openItem(c.id)} className={cx('min-w-0 flex-1 truncate py-2 text-sm', c.completed && 'text-faint line-through')}>{c.text}</button>
                  <AssigneePicker compact align="end" value={c.assignee_id} listId={c.list_id} disabled={!canEdit} onChange={(v) => updateItem(c.id, { assignee_id: v })} />
                </div>
              ))}
              {canEdit && item.id > 0 && <QuickInput listId={item.list_id} defaults={{ parent_id: item.id }} placeholder="Add a subtask" className="px-3 text-sm" />}
            </div>
          </section>
        )}

        <Attachments item={item} rows={detail?.attachments || []} canEdit={canEdit} reload={reload} />
        <Conversation item={item} detail={detail} members={members} people={peopleFor(list, members)} me={user?.id} canManage={list?.can_manage} reload={reload} />
      </div>
      {detail?.can_comment && <Composer item={item} people={peopleFor(list, members)} onSent={reload} />}
    </>
  )
}

function EstimateField({ item, canEdit, onSave, onLogged }) {
  const [value, setValue] = useState(item.estimate ?? '')
  useEffect(() => setValue(item.estimate ?? ''), [item.estimate])
  const log = (minutes) => attempt(async () => { await api.post(`/items/${item.id}/time`, { minutes }); onLogged() })
  return (
    <div className="flex items-center gap-2 pl-1.5">
      <input value={value} disabled={!canEdit} inputMode="decimal" aria-label="Estimate in hours" placeholder="0" onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))}
        onBlur={() => { const n = value === '' ? null : Number(value); if (n !== item.estimate && !Number.isNaN(n)) onSave(n) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="num h-8 w-12 rounded-md border border-line bg-surface px-2 text-sm focus:border-brand" />
      <span className="text-sm text-muted">hours</span>
      <Popover trigger={<button type="button" disabled={!canEdit} className="num ml-auto flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted hover:bg-sunken"><Clock size={13} />{item.tracked_minutes ? `${minutesLabel(item.tracked_minutes)} logged` : 'Log time'}</button>}>
        {(close) => [15, 30, 60, 120, 240].map((m) => <MenuItem key={m} onClick={() => { log(m); close() }}>{minutesLabel(m)}</MenuItem>)}
      </Popover>
    </div>
  )
}

function Dependencies({ item, canEdit }) {
  const items = useStore((s) => s.items)
  const lists = useStore((s) => s.lists)
  const list = lists[item.list_id]
  const change = (ids) => attempt(async () => {
    const added = ids.find((x) => !item.blocked_by.includes(x))
    const removed = item.blocked_by.find((x) => !ids.includes(x))
    if (added) await api.post(`/items/${item.id}/dependencies`, { depends_on_id: added })
    if (removed) await api.del(`/items/${item.id}/dependencies/${removed}`)
    useStore.setState((s) => ({ items: { ...s.items, [item.id]: { ...s.items[item.id], blocked_by: ids } } }))
  })
  const options = useMemo(() => Object.values(items)
    .filter((i) => i.id > 0 && i.id !== item.id && lists[i.list_id]?.project_id === list?.project_id && (!i.completed || item.blocked_by.includes(i.id)) && i.parent_id !== item.id)
    .sort((a, b) => (b.list_id === item.list_id) - (a.list_id === item.list_id)).slice(0, 300)
    .map((i) => ({ value: i.id, label: i.text, icon: <StatusIcon status={i.status} /> })), [items, lists, list, item])
  const known = item.blocked_by.map((id) => items[id]).filter(Boolean)
  return (
    <div className="flex flex-col">
      {known.map((b) => (
        <span key={b.id} className="flex min-h-8 items-center gap-1.5 px-1.5 text-sm"><StatusIcon status={b.status} size={14} />
          <button type="button" onClick={() => openItem(b.id)} className="min-w-0 truncate hover:underline">{b.text}</button>
          {canEdit && <button type="button" aria-label={`Stop waiting on ${b.text}`} onClick={() => change(item.blocked_by.filter((x) => x !== b.id))} className="ml-auto text-faint hover:text-ink"><X size={14} /></button>}
        </span>
      ))}
      {canEdit && item.id > 0 && <Popover trigger={<button type="button" className="flex min-h-8 w-fit items-center gap-1.5 rounded-md px-1.5 text-sm text-faint hover:bg-sunken"><Plus size={14} />Add</button>}><Picker multi value={item.blocked_by} onChange={change} options={options} placeholder="Find an item" /></Popover>}
    </div>
  )
}

// Notes save when you leave the box or pause typing. Links and simple lists render when not editing.
function Notes({ item, canEdit, onSave }) {
  const [value, setValue] = useState(item.notes)
  const [open, setOpen] = useState(false)
  const timer = useRef(null)
  const latest = useRef({ value, saved: item.notes, onSave })
  latest.current.onSave = onSave
  useEffect(() => { if (!open) { setValue(item.notes); latest.current.value = item.notes; latest.current.saved = item.notes } }, [item.notes, open])
  const commit = () => { clearTimeout(timer.current); const l = latest.current; if (l.value !== l.saved) { l.saved = l.value; l.onSave(l.value) } }
  useEffect(() => () => commit(), []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) {
    return (
      <section className="mt-6"><h3 className="label">Notes</h3>
        {value ? <div onClick={(e) => canEdit && !e.target.closest('a') && setOpen(true)} className={cx('mt-1.5 rounded-lg text-sm leading-relaxed', canEdit && 'cursor-text')}><RichText text={value} /></div> : !canEdit && <p className="mt-1.5 text-sm text-faint">No notes</p>}
        {canEdit && <button type="button" onClick={() => setOpen(true)} className={cx('mt-1.5 rounded text-sm text-faint hover:text-ink', !value && 'w-full rounded-lg border border-dashed border-line px-3 py-2.5')}>{value ? 'Edit notes' : 'Add notes, links or a checklist'}</button>}
      </section>
    )
  }
  return (
    <section className="mt-6"><h3 className="label mb-1.5">Notes</h3>
      <textarea autoFocus value={value} maxLength={20000} aria-label="Notes" rows={Math.min(14, Math.max(4, value.split('\n').length + 1))} className="field text-sm leading-relaxed"
        onChange={(e) => { setValue(e.target.value); latest.current.value = e.target.value; clearTimeout(timer.current); timer.current = setTimeout(commit, 1200) }}
        onBlur={() => { commit(); setOpen(false) }} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), e.currentTarget.blur())} />
    </section>
  )
}

const INLINE = /(https?:\/\/[^\s)]+|\*\*[^*]+\*\*|`[^`]+`|@[\p{L}\p{N}._-]+)/gu
export function RichText({ text }) {
  const inline = (line) => line.split(INLINE).map((p, i) => {
    if (/^https?:\/\//.test(p)) return <a key={i} href={p} target="_blank" rel="noreferrer" className="break-all text-info-ink underline underline-offset-2">{p}</a>
    if (/^\*\*.+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>
    if (/^`.+`$/.test(p)) return <code key={i} className="rounded bg-sunken px-1 text-[.9em]">{p.slice(1, -1)}</code>
    if (/^@/.test(p)) return <span key={i} className="font-semibold text-brand-ink">{p}</span>
    return p
  })
  return text.split('\n').map((line, i) => (/^\s*[-*]\s+/.test(line)
    ? <div key={i} className="flex gap-2 pl-1"><span aria-hidden="true">•</span><span className="min-w-0 break-words">{inline(line.replace(/^\s*[-*]\s+/, ''))}</span></div>
    : <div key={i} className="min-h-[.75em] break-words">{inline(line)}</div>))
}

function Attachments({ item, rows, canEdit, reload }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const upload = async (files) => {
    setBusy(true)
    for (const file of files) { const f = new FormData(); f.append('file', file); await attempt(() => api.post(`/items/${item.id}/attachments`, f)) }
    setBusy(false); reload()
  }
  if (!rows.length && !canEdit) return null
  return (
    <section className={cx('mt-6 rounded-lg', over && 'outline-dashed outline-2 outline-offset-4 outline-brand')} onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)} onDrop={(e) => { if (!canEdit) return; e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]) }}>
      <div className="flex items-center justify-between"><h3 className="label">Files</h3>
        {canEdit && item.id > 0 && <><input ref={input} type="file" multiple hidden accept="image/jpeg,image/png,image/gif,image/webp,application/pdf" onChange={(e) => { upload([...e.target.files]); e.target.value = '' }} />
          <Button size="sm" variant="ghost" icon={Paperclip} disabled={busy} onClick={() => input.current.click()}>{busy ? 'Uploading' : 'Attach'}</Button></>}</div>
      <div className="mt-1 grid grid-cols-3 gap-2">{rows.map((a) => <Attachment key={a.id} file={a} canEdit={canEdit} reload={reload} />)}</div>
    </section>
  )
}
function Attachment({ file, canEdit, reload }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    let gone = false; let made
    api.get(`/attachments/${file.id}/download`, { raw: true }).then((r) => r.blob()).then((b) => { if (!gone) { made = URL.createObjectURL(b); setUrl(made) } }).catch((e) => console.warn('Attachment not available', e))
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [file.id])
  return (
    <div className="group relative overflow-hidden rounded-lg border border-line">
      <a href={url || undefined} target="_blank" rel="noreferrer" className="block">
        {file.mime_type.startsWith('image/') && url ? <img src={url} alt={file.filename} className="h-20 w-full object-cover" /> : <span className="grid h-20 place-items-center bg-sunken text-faint"><FileText size={22} /></span>}
        <span className="block truncate px-2 py-1 text-xs text-muted">{file.filename}</span>
      </a>
      {canEdit && <button type="button" aria-label={`Delete ${file.filename}`} onClick={() => attempt(async () => { await api.del(`/attachments/${file.id}`); reload() })} className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-md bg-surface/90 text-muted opacity-0 focus:opacity-100 group-hover:opacity-100 max-md:opacity-100"><X size={13} /></button>}
    </div>
  )
}

function Conversation({ item, detail, members, people, me, canManage, reload }) {
  const [showHistory, setShowHistory] = useState(false)
  const lists = useStore((s) => s.lists)
  const [typing, setTyping] = useState(null)
  useEffect(() => {
    let t
    const off = [
      onSync('comment-created', (d) => d.itemId === item.id && reload()), onSync('comment-deleted', (d) => d.itemId === item.id && reload()),
      onSync('typing', (d) => { if (d.itemId !== item.id) return; clearTimeout(t); setTyping(d.isTyping ? d.userId : null); t = setTimeout(() => setTyping(null), 4000) }),
    ]
    return () => { clearTimeout(t); off.forEach((f) => f()) }
  }, [item.id, reload])
  if (!detail) return null
  const who = (id) => people.find((m) => m.user_id === id) || members.find((m) => m.user_id === id)
  const entries = [...detail.comments.map((c) => ({ ...c, comment: true })), ...(showHistory ? detail.activity.filter((a) => a.verb !== 'commented' && a.verb !== 'mentioned') : [])].sort((a, b) => a.created_at.localeCompare(b.created_at))
  return (
    <section className="mt-6">
      <div className="flex items-center justify-between"><h3 className="label">Comments</h3><button type="button" aria-pressed={showHistory} onClick={() => setShowHistory(!showHistory)} className="rounded text-xs font-semibold text-muted hover:text-ink">{showHistory ? 'Hide history' : 'Show history'}</button></div>
      <div className="mt-2 space-y-3">
        {!entries.length && <p className="text-sm text-faint">No comments yet.</p>}
        {entries.map((e) => (e.comment ? (
          <div key={`c${e.id}`} className="group flex gap-2.5"><Avatar person={who(e.user_id) || { email: e.email }} size={26} />
            <div className="min-w-0 flex-1"><p className="flex items-baseline gap-2 text-sm"><span className="font-semibold">{personName(who(e.user_id) || { email: e.email })}</span><span className="text-xs text-faint">{ago(e.created_at)}</span>
              {(e.user_id === me || canManage) && <button type="button" onClick={() => attempt(async () => { await api.del(`/comments/${e.id}`); reload() })} className="ml-auto text-xs text-faint opacity-0 hover:text-danger-ink focus:opacity-100 group-hover:opacity-100 max-md:opacity-100">Delete</button>}</p>
              <div className="text-sm"><RichText text={e.body} /></div></div>
          </div>
        ) : (
          <p key={`a${e.id}`} className="flex items-start gap-2.5 text-xs text-muted"><Avatar person={who(e.actor_id)} size={18} className="ml-1" /><span className="min-w-0"><span className="font-semibold">{personName(who(e.actor_id))}</span> {describeActivity(e, { members, lists })} <span className="text-faint">{ago(e.created_at)}</span></span></p>
        )))}
        {typing && typing !== me && <p className="text-xs text-faint">{personName(who(typing))} is typing…</p>}
      </div>
    </section>
  )
}

function Composer({ item, people, onSent }) {
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const me = useStore((s) => s.user?.id)
  const last = useRef(0)
  const mention = body.match(/(?:^|\s)@([\p{L}\p{N}._-]*)$/u)
  const slug = (m) => personName(m).toLowerCase().replace(/[^a-z0-9]+/g, '') || m.email.split('@')[0]
  const hits = mention ? people.filter((p) => p.user_id !== me && (slug(p).startsWith(mention[1].toLowerCase()) || p.email.startsWith(mention[1].toLowerCase()))).slice(0, 5) : []
  const pick = (p) => setBody(`${body.slice(0, body.length - mention[1].length)}${slug(p)} `)
  const box = useRef(null)
  const send = async () => {
    if (!body.trim() || busy) return
    setBusy(true)
    if (await attempt(() => api.post(`/items/${item.id}/comments`, { body }))) { setBody(''); await onSent(); const pane = box.current?.previousElementSibling; pane?.scrollTo({ top: pane.scrollHeight, behavior: 'smooth' }) }
    setBusy(false); emit('typing', { itemId: item.id, listId: item.list_id, isTyping: false })
  }
  return (
    <div ref={box} className="relative border-t border-line p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
      {hits.length > 0 && <div className="absolute bottom-full left-3 z-10 mb-1 w-56 rounded-xl border border-line bg-raised p-1.5 shadow-pop">{hits.map((p) => <MenuItem key={p.user_id} icon={<Avatar person={p} size={20} />} onClick={() => pick(p)}>{personName(p)}</MenuItem>)}</div>}
      <div className="flex items-end gap-2 rounded-xl border border-line bg-canvas/50 py-1 pl-3 pr-1 focus-within:border-brand">
        <textarea value={body} rows={Math.min(5, body.split('\n').length)} maxLength={1000} placeholder="Comment, or @mention someone" aria-label="Write a comment" className="scroll-slim min-h-8 flex-1 resize-none bg-transparent py-1.5 text-sm placeholder:text-faint"
          onChange={(e) => { setBody(e.target.value); if (Date.now() - last.current > 2000) { last.current = Date.now(); emit('typing', { itemId: item.id, listId: item.list_id, isTyping: true }) } }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (hits.length) pick(hits[0]); else send() } }} />
        <button type="button" aria-label="Send comment" disabled={!body.trim() || busy} onClick={send} className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-brand-on disabled:bg-sunken disabled:text-faint"><Send size={15} /></button>
      </div>
    </div>
  )
}
