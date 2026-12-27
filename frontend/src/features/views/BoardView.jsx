import { memo, useState } from 'react'
import { GitBranch, Plus } from 'lucide-react'
import { openItem, toggleSelect, updateItem, useStore } from '../../lib/store'
import { childIndex, openBlockers } from '../../lib/query'
import { hours } from '../../lib/dates'
import { PriorityIcon, StatusIcon, cx } from '../../ui'
import { AssigneePicker, DueText, TagChip } from '../items/fields'
import { QuickInput } from '../items/QuickInput'
import { DragGroups, DragItem, DropZone } from './dnd'
import { GroupIcon, Meta } from './ListView'

const PAGE = 40

export function BoardView({ groups, groupBy, sort, canEdit, listId, defaults, showList }) {
  return (
    <DragGroups groups={groups} manual={sort === 'manual'} disabled={!canEdit} renderOverlay={(i) => <div className="w-72 rotate-2 rounded-xl border border-brand bg-raised p-3 text-sm font-medium shadow-lift">{i.text}</div>}>
      {(dnd) => (
        <div className="scroll-slim -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:snap-none md:px-0">
          {groups.map((g) => <Column key={g.key} {...{ group: g, groupBy, dnd, canEdit, listId, defaults, showList }} />)}
        </div>
      )}
    </DragGroups>
  )
}

function Column({ group: g, groupBy, dnd, canEdit, listId, defaults, showList }) {
  const [adding, setAdding] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const load = g.items.reduce((n, i) => n + (i.estimate || 0), 0)
  const addTo = g.patch?.list_id ?? listId
  const canAdd = canEdit && addTo && g.patch && g.key !== 'Done'
  return (
    <DropZone as="section" group={g} target={dnd.target} aria-label={g.label} className="flex w-[84vw] shrink-0 snap-center flex-col rounded-xl bg-sunken/70 transition-colors sm:w-64 md:min-w-[208px] md:max-w-80 md:flex-1 md:shrink-0 md:basis-0 md:max-h-[calc(100dvh-15rem)]">
      <header className="flex h-11 shrink-0 items-center gap-2 pl-3 pr-1.5 text-sm font-semibold"><GroupIcon by={groupBy} group={g} /><span className="truncate">{g.label}</span><span className="num font-normal text-faint">{g.items.length}</span>
        <span className="flex-1" />{load > 0 && <span className="num text-xs font-medium text-faint">{hours(load)}</span>}
        {canAdd && <button type="button" aria-label={`Add to ${g.label}`} onClick={() => setAdding(true)} className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-line"><Plus size={16} /></button>}</header>
      <div className="scroll-slim flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {adding && <div className="rounded-xl border border-brand bg-surface px-3"><QuickInput autoFocus listId={addTo} defaults={{ ...defaults, ...g.patch }} onDone={() => setAdding(false)} /></div>}
        {g.items.slice(0, limit).map((i) => <DragItem key={i.id} item={i} group={g} dnd={dnd} disabled={!canEdit}><Card item={i} canEdit={canEdit} groupBy={groupBy} showList={showList} /></DragItem>)}
        {g.items.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)} className="rounded-lg py-2 text-center text-sm font-semibold text-muted hover:bg-line">Show {Math.min(PAGE, g.items.length - limit)} more</button>}
        {!g.items.length && !adding && <p className="py-5 text-center text-xs text-faint">{canAdd ? 'Drop something here' : 'Nothing here'}</p>}
      </div>
    </DropZone>
  )
}

const Card = memo(function Card({ item, canEdit, groupBy, showList }) {
  const { items, tags, lists } = useStore()
  const selected = useStore((s) => s.selection.has(item.id) || s.panelId === item.id)
  const kids = childIndex(items).get(item.id) || []
  const waiting = !item.completed && openBlockers(item, items).length
  const list = lists[item.list_id]
  return (
    <div className={cx('group relative cursor-pointer rounded-xl border bg-surface p-3 shadow-card transition-shadow hover:shadow-pop', selected ? 'border-brand ring-1 ring-brand' : 'border-line')}
      onClick={(e) => { if (e.target.closest('button')) return; if (e.metaKey || e.ctrlKey || e.shiftKey) toggleSelect(item.id); else openItem(item.id) }}>
      {showList && groupBy !== 'list' && <p className="mb-1 truncate text-xs text-faint">{list?.name}</p>}
      <button type="button" onClick={() => openItem(item.id)} className={cx('block w-full text-sm font-medium leading-snug', item.completed && 'text-faint line-through')}>{item.text}</button>
      {(item.tags.length > 0 || waiting > 0) && <div className="mt-2 flex flex-wrap gap-1">{waiting > 0 && <span className="rounded-md bg-danger-soft px-1.5 text-xs font-semibold leading-[22px] text-danger-ink">Waiting on {waiting}</span>}{item.tags.map((t) => tags.find((x) => x.id === t)).filter(Boolean).map((t) => <TagChip key={t.id} tag={t} />)}</div>}
      <div className="mt-2.5 flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-1">
        {groupBy !== 'priority' && item.priority > 0 && <PriorityIcon value={item.priority} />}
        {groupBy !== 'status' && <StatusIcon status={item.status} />}
        <DueText item={item} className="!text-xs" />
        {kids.length > 0 && <span className="num flex items-center gap-1 text-xs text-faint"><GitBranch size={12} aria-hidden="true" />{kids.filter((k) => k.completed).length}/{kids.length}<span className="sr-only"> subtasks done</span></span>}
        <Meta item={item} />
        <span className="flex-1" />
        <AssigneePicker compact align="end" className="!min-h-6 !px-0" value={item.assignee_id} listId={item.list_id} disabled={!canEdit} onChange={(v) => updateItem(item.id, { assignee_id: v })} />
      </div>
    </div>
  )
})
