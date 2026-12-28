import { useMemo, useState } from 'react'
import { ArrowUpDown, Bookmark, CalendarDays, CheckSquare, Columns3, GanttChart, Group, List, ListFilter, Search, SlidersHorizontal, X } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, bulkUpdate, clearSelection, deleteItems, putEntity, setPref, toast, useStore } from '../../lib/store'
import { EMPTY_FILTER, GROUPS, SORTS, countFilters, groupItems } from '../../lib/query'
import { PRIORITIES, STATUSES, colorFor } from '../../lib/constants'
import { useCanWrite, useScopedItems } from '../../lib/hooks'
import { Avatar, Button, DateMenu, Empty, IconButton, MenuItem, MenuLabel, MenuLine, Picker, Popover, PriorityIcon, Segmented, StatusIcon, Switch, cx, personName } from '../../ui'
import { ListView } from './ListView'
import { BoardView } from './BoardView'
import { CalendarView } from './CalendarView'
import { TimelineView } from './TimelineView'
import { FieldManager } from './FieldManager'

const VIEWS = [{ value: 'list', label: 'List', icon: List }, { value: 'board', label: 'Board', icon: Columns3 }, { value: 'calendar', label: 'Calendar', icon: CalendarDays }, { value: 'timeline', label: 'Timeline', icon: GanttChart }]

/**
 * Any set of items, seen four ways. `scopeKey` names the place (a list, a project, my tasks) so
 * each remembers its own view, grouping, sorting and filters.
 */
export function WorkView({ scopeKey, listIds, listId, canEdit, initial = {}, defaults, showList, fieldList, lockAssignee, extraViews = [], renderExtra, empty }) {
  const { members, lists, tags, selection } = useStore()
  const pref = useStore((s) => s.prefs[scopeKey])
  const [text, setText] = useState('')
  const [selecting, setSelecting] = useState(false)
  const { view = 'list', group = 'status', sort = 'manual' } = { ...initial, ...pref }
  const stored = pref?.filter
  const filter = useMemo(() => ({ ...EMPTY_FILTER, ...stored, text, ...(lockAssignee ? { assignee: [lockAssignee] } : {}) }), [stored, text, lockAssignee])
  const update = (patch) => setPref(scopeKey, patch)
  const setFilter = (patch) => update({ filter: { ...EMPTY_FILTER, ...stored, ...patch } })

  // A calendar or a status board without finished work is misleading, so those always include it.
  const effective = useMemo(() => (view === 'calendar' || (view === 'board' && group === 'status') ? { ...filter, done: true } : filter), [filter, view, group])
  const items = useScopedItems(listIds, effective, sort, { flat: Boolean(lockAssignee) })
  const groupBy = view === 'board' && group === 'none' ? 'status' : group
  const groups = useMemo(() => groupItems(items, groupBy, {
    members: view === 'board' ? members.filter((m) => m.role !== 'guest' || items.some((i) => i.assignee_id === m.user_id)) : members,
    lists, tags, listIds, keepEmpty: view === 'board', showDone: view === 'board' || filter.done,
  }), [items, groupBy, members, lists, tags, listIds, view, filter.done])
  const active = countFilters(filter) - (lockAssignee ? 1 : 0)
  const extra = extraViews.find((v) => v.value === view)

  return (
    <div className="flex flex-col">
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <div className="scroll-slim -mx-1 max-w-full overflow-x-auto px-1"><Segmented label="View" value={view} onChange={(v) => update({ view: v })} options={[...extraViews.filter((v) => v.first), ...VIEWS, ...extraViews.filter((v) => !v.first)]} /></div>
        <span className="flex-1" />
        {!extra && (
          <>
            <label className="hidden h-9 w-40 items-center gap-2 rounded-lg border border-line bg-surface px-2.5 focus-within:border-brand lg:flex"><Search size={15} className="text-faint" aria-hidden="true" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search here" aria-label="Search in this view" className="w-full bg-transparent text-sm placeholder:text-faint" />{text && <button type="button" aria-label="Clear search" onClick={() => setText('')}><X size={14} className="text-faint" /></button>}</label>
            <FilterMenu filter={filter} setFilter={setFilter} active={active} lockAssignee={lockAssignee} />
            {(view === 'list' || view === 'board' || view === 'timeline') && (
              <Popover align="end" trigger={<Button variant="ghost" className="!px-2.5" icon={Group}><span className="hidden sm:inline">{GROUPS[groupBy]}</span></Button>}>
                {(close) => <><MenuLabel>Group by</MenuLabel>{Object.entries(GROUPS).filter(([k]) => (showList || k !== 'list') && !(view === 'board' && ['none', 'due', 'tag'].includes(k)) && !(lockAssignee && k === 'assignee')).map(([k, l]) => <MenuItem key={k} selected={groupBy === k} onClick={() => { update({ group: k }); close() }}>{l}</MenuItem>)}</>}
              </Popover>
            )}
            {(view === 'list' || view === 'board') && (
              <Popover align="end" trigger={<IconButton label={`Sort: ${SORTS[sort].label}`} icon={ArrowUpDown} active={sort !== (initial.sort || 'manual')} />}>
                {(close) => <><MenuLabel>Sort by</MenuLabel>{Object.entries(SORTS).map(([k, s]) => <MenuItem key={k} selected={sort === k} onClick={() => { update({ sort: k }); close() }}>{s.label}</MenuItem>)}</>}
              </Popover>
            )}
            <ViewMenu {...{ scopeKey, view, group, sort, filter: stored, update, fieldList, canEdit }} />
            {canEdit && view === 'list' && <IconButton label={selecting ? 'Stop selecting' : 'Select items'} icon={CheckSquare} active={selecting} onClick={() => { if (selecting) clearSelection(); setSelecting(!selecting) }} />}
          </>
        )}
      </div>

      {extra ? renderExtra(view)
        : view === 'calendar' ? <CalendarView items={items} canEdit={canEdit} listId={listId} defaults={defaults} />
          : view === 'timeline' ? <TimelineView groups={groups} groupBy={groupBy} canEdit={canEdit} />
            : view === 'board' ? <BoardView {...{ groups, groupBy, sort, canEdit, listId, defaults, showList }} />
              : groups.length || !(empty || active || text)
                ? <ListView {...{ scopeKey, groupBy, sort, canEdit, listId, defaults, showList, selecting }} fieldDefs={fieldList?.field_defs || []}
                    groups={groups.length ? groups : [{ key: 'all', label: groupBy === 'status' ? 'To do' : 'Items', items: [], patch: groupBy === 'status' ? { status: 'To do' } : {} }]} />
                : active || text ? <Empty icon={ListFilter} title="Nothing matches" action={<Button onClick={() => { setText(''); update({ filter: EMPTY_FILTER }) }}>Clear filters</Button>}>Try removing a filter.</Empty> : empty}
      {selection.size > 0 && <BulkBar onDone={() => { clearSelection(); setSelecting(false) }} />}
    </div>
  )
}

function FilterMenu({ filter, setFilter, active, lockAssignee }) {
  const { members, tags, user } = useStore()
  const toggle = (key, v) => setFilter({ [key]: filter[key].includes(v) ? filter[key].filter((x) => x !== v) : [...filter[key], v] })
  const Chip = ({ on, onClick, children }) => <button type="button" aria-pressed={on} onClick={onClick} className={cx('inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold', on ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line text-muted hover:bg-sunken')}>{children}</button>
  const Block = ({ label, children }) => <div className="px-2 py-2"><p className="label mb-1.5">{label}</p><div className="flex flex-wrap gap-1.5">{children}</div></div>
  return (
    <Popover align="end" className="w-80" trigger={<Button variant="ghost" className={cx('!px-2.5', active > 0 && '!bg-brand-soft !text-brand-ink')} icon={ListFilter}><span className="hidden sm:inline">Filter</span>{active > 0 && <span className="num">{active}</span>}</Button>}>
      <Block label="Due">{[['overdue', 'Overdue'], ['today', 'By today'], ['week', 'Next 7 days'], ['none', 'No date']].map(([k, l]) => <Chip key={k} on={filter.due === k} onClick={() => setFilter({ due: filter.due === k ? null : k })}>{l}</Chip>)}</Block>
      <Block label="Status">{STATUSES.map((s) => <Chip key={s} on={filter.status.includes(s)} onClick={() => toggle('status', s)}><StatusIcon status={s} size={13} />{s}</Chip>)}</Block>
      <Block label="Priority">{PRIORITIES.map((p) => <Chip key={p.value} on={filter.priority.includes(p.value)} onClick={() => toggle('priority', p.value)}><PriorityIcon value={p.value} size={13} />{p.value ? p.label : 'None'}</Chip>)}</Block>
      {!lockAssignee && <Block label="Assignee">{[...members].sort((a, b) => (b.user_id === user?.id) - (a.user_id === user?.id)).map((m) => <Chip key={m.user_id} on={filter.assignee.includes(m.user_id)} onClick={() => toggle('assignee', m.user_id)}><Avatar person={m} size={16} />{m.user_id === user?.id ? 'Me' : personName(m)}</Chip>)}<Chip on={filter.assignee.includes(0)} onClick={() => toggle('assignee', 0)}>Nobody</Chip></Block>}
      {tags.length > 0 && <Block label="Tags">{tags.map((t) => <Chip key={t.id} on={filter.tag.includes(t.id)} onClick={() => toggle('tag', t.id)}><span className="h-2 w-2 rounded-full" style={{ background: t.color || colorFor(t.name) }} />{t.name}</Chip>)}</Block>}
      <MenuLine />
      <div className="flex items-center justify-between px-2 py-1.5 text-sm font-medium">Show finished items<Switch label="Show finished items" checked={filter.done} onChange={(done) => setFilter({ done })} /></div>
      {active > 0 && <MenuItem icon={X} onClick={() => setFilter({ ...EMPTY_FILTER, done: filter.done })}>Clear filters</MenuItem>}
    </Popover>
  )
}

function ViewMenu({ scopeKey, view, group, sort, filter, update, fieldList, canEdit }) {
  const views = useStore((s) => s.views)
  const { wsId, user } = useStore()
  const write = useCanWrite()
  const [name, setName] = useState('')
  const [shared, setShared] = useState(false)
  const [fields, setFields] = useState(false)
  const here = views.filter((v) => v.config.scope === scopeKey)
  const save = () => attempt(async () => {
    const v = await api.post(`/workspaces/${wsId}/views`, { name, shared, config: { scope: scopeKey, view, group, sort, filter: filter || {} } })
    putEntity({ type: 'views', upsert: v }); setName(''); toast(`Saved “${v.name}”`)
  })
  return (
    <>
      <Popover align="end" className="w-72" trigger={<IconButton label="Saved views and options" icon={SlidersHorizontal} />}>
        {(close) => (
          <>
            {here.length > 0 && <><MenuLabel>Saved views</MenuLabel>{here.map((v) => (
              <div key={v.id} className="flex items-center"><div className="min-w-0 flex-1"><MenuItem icon={Bookmark} hint={v.shared ? 'Shared' : ''} onClick={() => { const { scope: _, ...config } = v.config; update(config); close() }}>{v.name}</MenuItem></div>
                {v.user_id === user?.id && <button type="button" aria-label={`Delete view ${v.name}`} onClick={() => attempt(async () => { await api.del(`/views/${v.id}`); putEntity({ type: 'views', remove: v.id }) })} className="grid h-8 w-8 place-items-center rounded-md text-faint hover:text-danger-ink"><X size={14} /></button>}</div>))}<MenuLine /></>}
            <form className="space-y-2 p-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save() }}>
              <p className="label">Save this view</p>
              <div className="flex gap-2"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Overdue and mine" aria-label="View name" className="field !py-1.5 text-sm" /><Button type="submit" size="sm" variant="primary" disabled={!name.trim()}>Save</Button></div>
              {write && <label className="flex items-center justify-between text-sm text-muted">Share with the workspace<Switch label="Share view" checked={shared} onChange={setShared} /></label>}
            </form>
            {fieldList && canEdit && <><MenuLine /><MenuItem icon={Columns3} onClick={() => { close(); setFields(true) }}>Custom fields</MenuItem></>}
          </>
        )}
      </Popover>
      {fields && <FieldManager list={fieldList} onClose={() => setFields(false)} />}
    </>
  )
}

function BulkBar({ onDone }) {
  const { selection, members, tags, lists, projects } = useStore()
  const ids = [...selection].filter((i) => i > 0)
  const apply = (patch) => { bulkUpdate(ids, patch); onDone() }
  const Btn = ({ label, children }) => <Popover side="top" trigger={<button type="button" className="h-9 whitespace-nowrap rounded-lg px-3 text-sm font-semibold hover:bg-white/10">{label}</button>}>{children}</Popover>
  return (
    <div role="toolbar" aria-label="Change selected items" className="scroll-slim fixed bottom-20 left-1/2 z-40 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 animate-rise items-center overflow-x-auto rounded-xl bg-side p-1.5 text-side-ink shadow-pop md:bottom-6">
      <span className="num whitespace-nowrap px-3 text-sm font-semibold">{ids.length} selected</span>
      <Btn label="Status">{(close) => <Picker close={close} onChange={(v) => apply({ status: v })} options={STATUSES.map((s) => ({ value: s, label: s, icon: <StatusIcon status={s} /> }))} />}</Btn>
      <Btn label="Assign">{(close) => <Picker close={close} onChange={(v) => apply({ assignee_id: v })} options={[{ value: null, label: 'Unassigned', icon: <Avatar size={20} /> }, ...members.map((m) => ({ value: m.user_id, label: personName(m), icon: <Avatar person={m} size={20} /> }))]} />}</Btn>
      <Btn label="Due">{(close) => <DateMenu close={close} onChange={(v) => apply({ due_date: v })} />}</Btn>
      <Btn label="Priority">{(close) => <Picker close={close} onChange={(v) => apply({ priority: v })} options={PRIORITIES.map((p) => ({ ...p, icon: <PriorityIcon value={p.value} /> }))} />}</Btn>
      {tags.length > 0 && <Btn label="Tag">{(close) => <Picker close={close} onChange={(v) => apply({ add_tag: v })} options={tags.map((t) => ({ value: t.id, label: t.name }))} />}</Btn>}
      <Btn label="Move">{(close) => <Picker close={close} placeholder="Find a list" onChange={(v) => apply({ list_id: v })} options={Object.values(lists).filter((l) => l.can_edit && !l.archived).map((l) => ({ value: l.id, label: l.name, hint: projects.find((p) => p.id === l.project_id)?.name }))} />}</Btn>
      <button type="button" onClick={() => { deleteItems(ids); onDone() }} className="h-9 rounded-lg px-3 text-sm font-semibold text-[#ffb4ad] hover:bg-white/10">Delete</button>
      <button type="button" aria-label="Clear selection" onClick={onDone} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-white/10"><X size={16} /></button>
    </div>
  )
}
