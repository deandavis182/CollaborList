import { memo, useState } from 'react'
import { ChevronRight, GitBranch, MessageSquare, Paperclip, StickyNote } from 'lucide-react'
import { openItem, setPref, toggleDone, toggleSelect, updateItem, useStore } from '../../lib/store'
import { childIndex, openBlockers } from '../../lib/query'
import { useIsMobile } from '../../lib/hooks'
import { Avatar, PriorityIcon, StatusIcon, cx } from '../../ui'
import { AssigneePicker, CheckBox, DuePicker, DueText, PriorityPicker, StatusPicker, TagChip } from '../items/fields'
import { CustomField, summarize } from '../items/CustomField'
import { QuickInput } from '../items/QuickInput'
import { DragGroups, DragItem, DropZone } from './dnd'

export function GroupIcon({ by, group }) {
  if (by === 'status') return <StatusIcon status={group.key} />
  if (by === 'priority') return <PriorityIcon value={group.key} />
  if (by === 'assignee') return <Avatar person={group.member} size={20} />
  if (by === 'tag' && group.color) return <span className="h-2.5 w-2.5 rounded-full" style={{ background: group.color }} />
  if (group.icon) return <span aria-hidden="true">{group.icon}</span>
  return null
}

export function ListView({ scopeKey, groups, groupBy, sort, canEdit, listId, defaults, fieldDefs, showList, selecting }) {
  const collapsed = useStore((s) => s.prefs[scopeKey]?.collapsed) || []
  const mobile = useIsMobile()
  const toggle = (key) => setPref(scopeKey, { collapsed: collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key] })
  const defs = mobile ? [] : fieldDefs.slice(0, 4)
  return (
    <DragGroups groups={groups} manual={sort === 'manual'} disabled={!canEdit} renderOverlay={(i) => <div className="flex h-10 items-center gap-3 rounded-lg border border-brand bg-raised px-3 text-sm font-medium shadow-lift"><StatusIcon status={i.status} /><span className="truncate">{i.text}</span></div>}>
      {(dnd) => (
        <div className="space-y-4">
          {groups.map((g) => {
            const shut = groupBy !== 'none' && collapsed.includes(g.key)
            const addTo = g.patch?.list_id ?? listId
            return (
              <DropZone key={g.key} as="section" group={g} target={groupBy === 'none' ? null : dnd.target} aria-label={g.label || 'Items'} className="card overflow-hidden transition-colors">
                {(groupBy !== 'none' || defs.length > 0) && (
                  <div className="flex min-h-10 items-center gap-2.5 border-b border-line bg-canvas/40 pr-3">
                    {groupBy !== 'none' ? (
                      <button type="button" aria-expanded={!shut} onClick={() => toggle(g.key)} className="flex min-h-10 min-w-0 flex-1 items-center gap-2 pl-2 text-sm font-semibold">
                        <ChevronRight size={15} className={cx('text-faint transition-transform', !shut && 'rotate-90')} aria-hidden="true" /><GroupIcon by={groupBy} group={g} /><span className="truncate">{g.label}</span><span className="num font-normal text-faint">{g.items.length}</span>
                      </button>
                    ) : <span className="flex-1" />}
                    {defs.map((d) => <span key={d.id} className="w-28 shrink-0 truncate px-1.5 text-xs font-semibold text-muted">{d.label || d.key}</span>)}
                    {defs.length > 0 && <span className="w-[294px] shrink-0" />}
                  </div>
                )}
                {!shut && g.items.map((i) => (
                  <DragItem key={i.id} item={i} group={g} dnd={dnd} disabled={!canEdit} className="lazy-row border-b border-line last:border-b-0">
                    <ItemRow item={i} canEdit={canEdit} defs={defs} showList={showList && groupBy !== 'list'} selecting={selecting} mobile={mobile} />
                  </DragItem>
                ))}
                {!shut && canEdit && addTo && (g.patch || groupBy === 'none') && <QuickInput listId={addTo} defaults={{ ...defaults, ...g.patch }} className="px-3" placeholder={groupBy === 'none' ? 'Add an item. Try “call plumber friday !high”' : 'Add an item'} />}
                {!shut && defs.some((d) => summarize(d, g.items)) && (
                  <div className="flex min-h-9 items-center gap-2.5 border-t border-line bg-canvas/40 pr-3"><span className="flex-1 pl-4 text-xs font-semibold text-faint">Total</span>
                    {defs.map((d) => <span key={d.id} title={summarize(d, g.items)} className="num w-28 shrink-0 truncate px-1.5 text-xs font-semibold">{summarize(d, g.items)}</span>)}<span className="w-[294px] shrink-0" /></div>
                )}
              </DropZone>
            )
          })}
        </div>
      )}
    </DragGroups>
  )
}

export const ItemRow = memo(function ItemRow({ item, canEdit, defs = [], showList, selecting, depth = 0, mobile, compact }) {
  const { items, tags, lists } = useStore()
  const selected = useStore((s) => s.selection.has(item.id))
  const active = useStore((s) => s.panelId === item.id)
  const [open, setOpen] = useState(false)
  const list = lists[item.list_id]
  const edit = canEdit && list?.can_edit
  const kids = childIndex(items).get(item.id) || []
  const blocked = !item.completed && openBlockers(item, items).length > 0
  const save = (patch) => updateItem(item.id, patch)
  const click = (e) => { if (selecting || e.metaKey || e.ctrlKey || e.shiftKey) { e.preventDefault(); toggleSelect(item.id) } else openItem(item.id) }
  const task = list?.kind !== 'checklist'
  return (
    <>
      <div data-item={item.id} className={cx('group flex min-h-10 items-center gap-2.5 pr-2 md:pr-3', selected ? 'bg-brand-soft' : active ? 'bg-sunken' : 'hover:bg-canvas/70')} style={{ paddingLeft: 12 + depth * 28 }}>
        {selecting && <input type="checkbox" checked={selected} onChange={() => toggleSelect(item.id)} aria-label={`Select ${item.text}`} className="h-4 w-4 accent-[rgb(var(--brand))]" />}
        <CheckBox checked={item.completed} disabled={!edit} onChange={() => toggleDone(item)} label={`Done: ${item.text}`} />
        <button type="button" onClick={click} className="min-w-0 flex-1 rounded py-2 focus-visible:ring-inset">
          <span className="flex min-w-0 items-center gap-2">
            {item.priority >= 3 && (mobile || compact) && <PriorityIcon value={item.priority} size={15} />}
            <span className={cx('min-w-0 text-[0.92rem]', mobile ? 'line-clamp-2' : 'truncate', item.completed && 'text-faint line-through decoration-1')}>{item.text}</span>
            {blocked && <span className="shrink-0 rounded-md bg-danger-soft px-1.5 text-xs font-semibold text-danger-ink">Waiting</span>}
            {!mobile && item.tags.slice(0, 2).map((t) => tags.find((x) => x.id === t)).filter(Boolean).map((t) => <TagChip key={t.id} tag={t} />)}
            {!mobile && <Meta item={item} />}
          </span>
          {(mobile || showList) && (item.due_date || showList || kids.length > 0) && (
            <span className="mt-0.5 flex items-center gap-2.5 text-xs text-faint">{mobile && <DueText item={item} className="!text-xs" />}{showList && <span className="truncate">{list?.name}</span>}{mobile && kids.length > 0 && <span className="num">{kids.filter((k) => k.completed).length}/{kids.length}</span>}</span>
          )}
        </button>
        {!mobile && kids.length > 0 && <button type="button" aria-expanded={open} aria-label={`${kids.length} subtasks`} onClick={() => setOpen(!open)} className="num flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-muted hover:bg-sunken"><GitBranch size={13} />{kids.filter((k) => k.completed).length}/{kids.length}</button>}
        {defs.map((d) => <span key={d.id} className="w-28 shrink-0">{(list?.field_defs || []).some((x) => x.key === d.key) && <CustomField def={d} item={item} disabled={!edit} compact />}</span>)}
        {!mobile && task && !compact && (
          <span className="flex shrink-0 items-center">
            <span className="w-9"><PriorityPicker compact value={item.priority} disabled={!edit} onChange={(priority) => save({ priority })} /></span>
            <span className="w-[108px]"><StatusPicker value={item.status} disabled={!edit} onChange={(status) => save({ status })} /></span>
          </span>
        )}
        {!mobile && <span className="flex w-24 shrink-0 justify-end"><DuePicker compact align="end" item={item} disabled={!edit} onChange={(due_date) => save({ due_date })} className={item.due_date ? '' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100'} /></span>}
        {!mobile || item.assignee_id ? <AssigneePicker compact align="end" value={item.assignee_id} listId={item.list_id} disabled={!edit} onChange={(v) => save({ assignee_id: v })} /> : null}
      </div>
      {open && kids.map((k) => <div key={k.id} className="border-t border-line"><ItemRow item={k} canEdit={canEdit} depth={depth + 1} selecting={selecting} /></div>)}
    </>
  )
})

export function Meta({ item }) {
  return (
    <span className="num flex shrink-0 items-center gap-2 text-xs text-faint">
      {item.notes && <StickyNote size={13} aria-label="Has notes" />}
      {item.comment_count > 0 && <span className="flex items-center gap-1"><MessageSquare size={13} aria-hidden="true" />{item.comment_count}<span className="sr-only"> comments</span></span>}
      {item.attachment_count > 0 && <span className="flex items-center gap-1"><Paperclip size={13} aria-hidden="true" />{item.attachment_count}<span className="sr-only"> files</span></span>}
    </span>
  )
}
