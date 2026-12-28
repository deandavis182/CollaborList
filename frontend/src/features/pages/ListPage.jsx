import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Archive, BarChart3, FolderInput, LayoutGrid, ListChecks, Lock, MoreHorizontal, Pencil, Share2, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, dropList, openDialog, openItem, saveList, toast, upsertItems, useStore } from '../../lib/store'
import { emit } from '../../lib/sync'
import { activeListIds, useCanWrite } from '../../lib/hooks'
import { colorFor } from '../../lib/constants'
import { fmt, today } from '../../lib/dates'
import { Avatar, Button, Empty, IconButton, MenuItem, MenuLine, Picker, Popover, ProgressBar, Tooltip, cx, personName } from '../../ui'
import { ChecklistView } from '../views/ChecklistView'
import { WorkView } from '../views/WorkView'
import { peopleFor } from '../items/fields'
import { Insights } from './InsightsPage'

// Opens ?item=123 links, then tidies the address so closing the panel sticks.
export function useItemParam() {
  const [params, setParams] = useSearchParams()
  const ready = useStore((s) => s.ready)
  const id = Number(params.get('item'))
  useEffect(() => {
    if (!ready || !id) return
    const show = async () => {
      // Finished long ago: not in memory, so fetch it.
      if (!useStore.getState().items[id]) { const d = await attempt(() => api.get(`/items/${id}`)); if (d) upsertItems([d.item]) }
      openItem(id)
    }
    show()
    setParams((p) => { p.delete('item'); return p }, { replace: true })
  }, [ready, id, setParams])
}

export function useCounts(listIds) {
  const items = useStore((s) => s.items)
  const lists = useStore((s) => s.lists)
  return useMemo(() => {
    const ids = new Set(listIds); let done = 0; let total = 0
    for (const id of ids) { done += lists[id]?.archived_done || 0; total += lists[id]?.archived_done || 0 }
    for (const i of Object.values(items)) if (ids.has(i.list_id)) { total += 1; if (i.completed) done += 1 }
    return { done, total }
  }, [items, lists, listIds])
}

export function ListPage() {
  useItemParam()
  const id = Number(useParams().listId)
  const list = useStore((s) => s.lists[id])
  const { members, online, projects, user, goals } = useStore()
  const listIds = useMemo(() => [id], [id])
  const { done, total } = useCounts(listIds)
  const [naming, setNaming] = useState(false)
  useEffect(() => { emit('presence-list', id); return () => emit('presence-list', null) }, [id])
  const navigate = useNavigate()
  if (!list) return <Empty title="This list is not available" action={<Button onClick={() => navigate(`/w/${useStore.getState().wsId}`)}>Go home</Button>}>It may have been deleted, or it was made private.</Empty>

  const project = projects.find((p) => p.id === list.project_id)
  const here = online.filter((o) => o.list_id === id && o.user_id !== user?.id).map((o) => members.find((m) => m.user_id === o.user_id)).filter(Boolean)
  const canEdit = list.can_edit && !list.archived
  const checklist = list.kind === 'checklist'
  const remove = () => openDialog('confirm', { title: `Delete “${list.name}”?`, body: `Its ${total} item${total === 1 ? '' : 's'} will be deleted for everyone${goals.some((g) => g.list_id === id && (g.metric === 'tasks' || list.visibility === 'private')) ? ', along with the goals that track it' : ''}. This cannot be undone. Archive it instead if you may need it again.`, action: 'Delete list', run: async () => { await api.del(`/lists/${id}`); navigate(`/w/${useStore.getState().wsId}`); dropList(id); toast('List deleted') } })

  return (
    <div className={cx('mx-auto w-full px-4 pb-28 pt-4 md:px-8 md:pb-10 md:pt-6', checklist ? 'max-w-5xl' : 'max-w-[1500px]')}>
      <header className={cx('mb-5', checklist && 'mx-auto max-w-2xl')}>
        {project && !list.external && <button type="button" onClick={() => navigate(`/w/${list.workspace_id}/p/${project.id}`)} className="mb-1 flex items-center gap-1.5 rounded text-sm font-medium text-muted hover:text-ink"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: project.color || colorFor(project.name) }} />{project.name}</button>}
        <div className="flex items-center gap-2">
          {list.icon && <span className="text-2xl" aria-hidden="true">{list.icon}</span>}
          {naming ? <input autoFocus defaultValue={list.name} aria-label="List name" maxLength={255} className="min-w-0 flex-1 rounded bg-transparent font-display text-2xl font-semibold ring-2 ring-brand" onBlur={(e) => { setNaming(false); const n = e.target.value.trim(); if (n && n !== list.name) saveList(id, { name: n }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = list.name; e.currentTarget.blur() } }} />
            : <h1 className="min-w-0 truncate font-display text-2xl font-semibold" onDoubleClick={() => canEdit && setNaming(true)}>{list.name}</h1>}
          {list.visibility === 'private' && <Tooltip label="Only you and people you share it with can see this"><span className="inline-flex h-6 items-center gap-1 rounded-full bg-sunken px-2 text-xs font-semibold text-muted"><Lock size={12} />Private</span></Tooltip>}
          <span className="flex-1" />
          {here.length > 0 && <span className="flex -space-x-1.5" title={`${here.map(personName).join(', ')} viewing`}>{here.slice(0, 4).map((m) => <Avatar key={m.user_id} person={m} size={26} online className="ring-2 ring-canvas" />)}</span>}
          <Button size="sm" icon={Share2} onClick={() => openDialog('share', { listId: id })}><span className="hidden sm:inline">Share</span><span className="num text-faint">{peopleFor(list, members).length}</span></Button>
          {(list.can_edit || list.can_manage) && (
            <Popover align="end" trigger={<IconButton label="List options" icon={MoreHorizontal} />}>
              {(close) => (
                <>
                  <MenuItem icon={Pencil} onClick={() => { close(); setNaming(true) }}>Rename</MenuItem>
                  <MenuItem icon={ListChecks} onClick={() => { close(); saveList(id, { kind: checklist ? 'tasks' : 'checklist' }) }}>{checklist ? 'Use boards and timelines' : 'Make it a simple checklist'}</MenuItem>
                  {!list.external && <Popover side="left" trigger={<button type="button" className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium hover:bg-sunken"><FolderInput size={16} className="text-muted" />Move to project</button>}><Picker value={list.project_id} close={close} onChange={(v) => saveList(id, { project_id: v })} options={projects.filter((p) => !p.archived).map((p) => ({ value: p.id, label: p.name }))} /></Popover>}
                  <MenuItem icon={Archive} onClick={() => { close(); saveList(id, { archived: !list.archived }) }}>{list.archived ? 'Bring back from archive' : 'Archive'}</MenuItem>
                  {list.can_manage && <><MenuLine /><MenuItem icon={Trash2} danger onClick={() => { close(); remove() }}>Delete list</MenuItem></>}
                </>
              )}
            </Popover>
          )}
        </div>
        {list.archived && <p className="mt-3 flex items-center gap-3 rounded-lg bg-sun-soft px-3 py-2 text-sm text-sun-ink">This list is archived and read only.{list.can_edit && <button type="button" className="font-semibold underline" onClick={() => saveList(id, { archived: false })}>Bring it back</button>}</p>}
        {!checklist && total > 0 && <div className="mt-2 flex max-w-xs items-center gap-3"><ProgressBar value={done / total} className="flex-1" /><span className="num text-xs text-muted">{done} of {total} done</span></div>}
      </header>
      {checklist ? <ChecklistView list={list} canEdit={canEdit} />
        : <WorkView scopeKey={`list-${id}`} listIds={listIds} listId={id} canEdit={canEdit} fieldList={list} initial={{ view: 'list', group: 'status', sort: 'manual' }}
            extraViews={list.external ? [] : [{ value: 'insights', label: 'Insights', icon: BarChart3 }]} renderExtra={() => <Insights listId={id} />} />}
    </div>
  )
}

export function ProjectPage() {
  useItemParam()
  const id = Number(useParams().projectId)
  const { projects, lists, workspace } = useStore()
  const project = projects.find((p) => p.id === id)
  const write = useCanWrite()
  const listIds = useMemo(() => activeListIds({ lists, projects }, { projectId: id }), [lists, projects, id])
  const { done, total } = useCounts(listIds)
  const navigate = useNavigate()
  const first = listIds.find((x) => lists[x].kind === 'tasks' && lists[x].can_edit)
  if (!project) return <Empty title="This project is not available">It may have been deleted.</Empty>
  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 pb-28 pt-4 md:px-8 md:pb-10 md:pt-6">
      <header className="mb-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-xl" style={{ background: `color-mix(in srgb, ${project.color || colorFor(project.name)} 20%, transparent)` }} aria-hidden="true">{project.icon || <span className="h-3.5 w-3.5 rounded" style={{ background: project.color || colorFor(project.name) }} />}</span>
          <h1 className="min-w-0 truncate font-display text-2xl font-semibold">{project.name}</h1><span className="flex-1" />
          {write && <Button size="sm" onClick={() => openDialog('new-list', { projectId: id })}>New list</Button>}
          {write && <IconButton label="Project settings" icon={MoreHorizontal} onClick={() => openDialog('project', { projectId: id })} />}
        </div>
        {project.archived && <p className="mt-3 rounded-lg bg-sun-soft px-3 py-2 text-sm text-sun-ink">This project is archived. Its lists are hidden from the sidebar and reports.</p>}
        {total > 0 && <div className="mt-3 flex max-w-xs items-center gap-3"><ProgressBar value={done / total} color={project.color || undefined} className="flex-1" /><span className="num text-xs text-muted">{done} of {total} done</span></div>}
      </header>
      {listIds.length ? (
        <WorkView scopeKey={`project-${id}`} listIds={listIds} listId={first} canEdit={write && !project.archived} showList initial={{ view: 'overview', group: 'list', sort: 'manual' }}
          extraViews={[{ value: 'overview', label: 'Overview', icon: LayoutGrid, first: true }, { value: 'insights', label: 'Insights', icon: BarChart3 }]}
          renderExtra={(v) => (v === 'insights' ? <Insights projectId={id} /> : <Overview listIds={listIds} open={(l) => navigate(`/w/${workspace.id}/l/${l}`)} />)} />
      ) : <Empty icon={ListChecks} title="No lists yet" action={write && <><Button variant="primary" onClick={() => openDialog('new-list', { projectId: id })}>New list</Button><Button onClick={() => openDialog('templates', { projectId: id })}>Use a template</Button></>}>Lists hold the work in a project: a checklist, a backlog, a budget.</Empty>}
    </div>
  )
}

function Overview({ listIds, open }) {
  const { lists, items, members } = useStore()
  const now = today()
  const rows = Object.values(items)
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {listIds.map((id) => {
        const l = lists[id]; const mine = rows.filter((i) => i.list_id === id); const todo = mine.filter((i) => !i.completed)
        const total = mine.length + l.archived_done; const late = todo.filter((i) => i.due_date && i.due_date < now).length
        const who = [...new Set(todo.map((i) => i.assignee_id).filter(Boolean))].map((u) => members.find((m) => m.user_id === u)).filter(Boolean)
        const next = todo.filter((i) => i.due_date && i.parent_id == null).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 3)
        return (
          <article key={id} className="card flex flex-col p-4">
            <button type="button" onClick={() => open(id)} className="flex items-center gap-2 rounded font-semibold hover:text-brand-ink">{l.icon && <span aria-hidden="true">{l.icon}</span>}<span className="truncate">{l.name}</span>{l.visibility === 'private' && <Lock size={13} className="text-faint" aria-label="Private" />}</button>
            <div className="mt-3 flex items-center gap-3"><ProgressBar value={total ? (total - todo.length) / total : 0} className="flex-1" /><span className="num text-xs text-muted">{todo.length} open</span>{late > 0 && <span className="num rounded-md bg-danger-soft px-1.5 py-0.5 text-xs font-semibold text-danger-ink">{late} overdue</span>}</div>
            <ul className="mt-3 flex-1 space-y-1 text-sm">{next.map((i) => <li key={i.id}><button type="button" onClick={() => openItem(i.id)} className="flex w-full items-center gap-2 rounded-md py-0.5 text-muted hover:text-ink"><span className="min-w-0 flex-1 truncate">{i.text}</span><span className={cx('num text-xs', i.due_date < now && 'text-danger-ink')}>{fmt(i.due_date)}</span></button></li>)}{!next.length && <li className="text-faint">{todo.length ? 'Nothing with a date' : 'All done'}</li>}</ul>
            {who.length > 0 && <div className="mt-3 flex -space-x-1.5">{who.slice(0, 7).map((m) => <Avatar key={m.user_id} person={m} size={24} className="ring-2 ring-surface" />)}</div>}
          </article>
        )
      })}
    </div>
  )
}
