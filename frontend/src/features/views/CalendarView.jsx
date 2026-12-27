import { useMemo, useState } from 'react'
import { DndContext, DragOverlay, MouseSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { openItem, updateItem, useStore } from '../../lib/store'
import { addDays, fmt, fromDay, startOfWeek, toDay, today as todayFn } from '../../lib/dates'
import { useIsMobile } from '../../lib/hooks'
import { colorFor } from '../../lib/constants'
import { Button, IconButton, Popover, StatusIcon, cx } from '../../ui'
import { QuickInput } from '../items/QuickInput'
import { ItemRow } from './ListView'

export function CalendarView({ items, canEdit, listId, defaults }) {
  const now = todayFn()
  const mobile = useIsMobile()
  const [month, setMonth] = useState(`${now.slice(0, 7)}-01`)
  const [picked, setPicked] = useState(now)
  const [active, setActive] = useState(null)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 5 } }))
  const byDay = useMemo(() => {
    const m = new Map()
    for (const i of items) if (i.due_date) { if (!m.has(i.due_date)) m.set(i.due_date, []); m.get(i.due_date).push(i) }
    return m
  }, [items])
  const first = startOfWeek(month)
  const lastDay = toDay(new Date(fromDay(month).getFullYear(), fromDay(month).getMonth() + 1, 0))
  const weeks = Math.ceil((Math.round((fromDay(lastDay) - fromDay(first)) / 864e5) + 1) / 7)
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i))
  const move = (n) => { const d = fromDay(month); setMonth(toDay(new Date(d.getFullYear(), d.getMonth() + n, 1))) }
  const undated = items.filter((i) => !i.due_date && !i.completed)

  return (
    <div>
      <div className="mb-3 flex items-center gap-1">
        <h2 className="mr-2 font-display text-lg font-semibold">{fmt(month, { month: 'long', year: 'numeric' })}</h2>
        <IconButton label="Previous month" icon={ChevronLeft} onClick={() => move(-1)} /><IconButton label="Next month" icon={ChevronRight} onClick={() => move(1)} />
        <Button size="sm" onClick={() => { setMonth(`${now.slice(0, 7)}-01`); setPicked(now) }}>Today</Button>
        <span className="flex-1" />
        {undated.length > 0 && <Popover align="end" className="w-80" trigger={<Button size="sm" variant="ghost">{undated.length} without a date</Button>}>{undated.slice(0, 50).map((i) => <button key={i.id} type="button" onClick={() => openItem(i.id)} className="block w-full truncate rounded-lg px-2.5 py-2 text-sm hover:bg-sunken">{i.text}</button>)}</Popover>}
      </div>
      <DndContext sensors={canEdit ? sensors : []} collisionDetection={pointerWithin} onDragStart={(e) => setActive(e.active.data.current.item)} onDragCancel={() => setActive(null)}
        onDragEnd={({ over }) => { if (over && active && over.id !== active.due_date) updateItem(active.id, { due_date: over.id, ...(active.start_date && active.start_date > over.id ? { start_date: over.id } : {}) }); setActive(null) }}>
        <div className="card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="py-2 text-center text-xs font-semibold text-muted">{mobile ? d[0] : d}</span>)}</div>
          <div className="grid grid-cols-7 gap-px bg-line">
            {days.map((d) => <Day key={d} {...{ day: d, items: byDay.get(d) || [], dim: d.slice(0, 7) !== month.slice(0, 7), isToday: d === now, picked: mobile && d === picked, mobile, canEdit, listId, defaults }} onPick={() => setPicked(d)} />)}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>{active && <div className="truncate rounded-md border border-brand bg-raised px-2 py-1 text-xs font-medium shadow-lift">{active.text}</div>}</DragOverlay>
      </DndContext>
      {mobile && (
        <section className="card mt-4 overflow-hidden"><h3 className="border-b border-line px-4 py-2.5 text-sm font-semibold">{fmt(picked, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
          {(byDay.get(picked) || []).map((i) => <div key={i.id} className="border-b border-line"><ItemRow item={i} canEdit={canEdit} mobile /></div>)}
          {canEdit && listId && <QuickInput key={picked} listId={listId} defaults={{ ...defaults, due_date: picked }} className="px-3" />}
        </section>
      )}
    </div>
  )
}

function Day({ day, items, dim, isToday, picked, mobile, canEdit, listId, defaults, onPick }) {
  const { setNodeRef, isOver } = useDroppable({ id: day })
  const [adding, setAdding] = useState(false)
  const number = <span className={cx('num grid h-6 w-6 place-items-center rounded-full text-xs font-semibold', isToday ? 'bg-brand text-brand-on' : dim ? 'text-faint/70' : 'text-muted')}>{Number(day.slice(8))}</span>
  if (mobile) {
    return (
      <button type="button" onClick={onPick} aria-label={`${fmt(day, { dateStyle: 'full' })}, ${items.length} items`} className={cx('flex h-14 flex-col items-center gap-1 bg-surface pt-1.5', picked && '!bg-brand-soft')}>
        {number}<span className="flex gap-0.5">{items.slice(0, 4).map((i) => <span key={i.id} className={cx('h-1.5 w-1.5 rounded-full', i.completed ? 'bg-faint/50' : 'bg-brand')} />)}</span>
      </button>
    )
  }
  const shown = items.length > 4 ? items.slice(0, 3) : items
  return (
    <div ref={setNodeRef} className={cx('group relative flex min-h-[7.4rem] min-w-0 flex-col gap-1 p-1.5', isOver ? 'bg-brand-soft' : dim ? 'bg-canvas' : 'bg-surface')}>
      <div className="flex items-center justify-between">{number}
        {canEdit && listId && <Popover open={adding} onOpenChange={setAdding} className="w-72 px-3" trigger={<button type="button" aria-label={`Add on ${fmt(day)}`} className="grid h-6 w-6 place-items-center rounded-md text-faint opacity-0 hover:bg-sunken focus:opacity-100 group-hover:opacity-100"><Plus size={14} /></button>}>{(close) => <QuickInput autoFocus listId={listId} defaults={{ ...defaults, due_date: day }} onDone={close} placeholder={`Add for ${fmt(day)}`} />}</Popover>}</div>
      {shown.map((i) => <Chip key={i.id} item={i} />)}
      {items.length > shown.length && <Popover className="w-64" trigger={<button type="button" className="rounded px-1.5 text-xs font-semibold text-muted hover:text-ink">{items.length - shown.length} more</button>}><p className="px-2 py-1.5 text-xs font-semibold text-muted">{fmt(day, { weekday: 'long', month: 'short', day: 'numeric' })}</p><div className="space-y-1">{items.map((i) => <Chip key={i.id} item={i} still />)}</div></Popover>}
    </div>
  )
}

function Chip({ item, still }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `${still ? 's' : 'c'}${item.id}`, data: { item }, disabled: still })
  const project = useStore((s) => s.projects.find((p) => p.id === s.lists[item.list_id]?.project_id))
  return (
    <button ref={setNodeRef} {...listeners} type="button" onClick={() => openItem(item.id)} title={item.text} style={{ borderLeftColor: project?.color || colorFor(project?.name) }}
      className={cx('flex w-full min-w-0 items-center gap-1.5 rounded-md border border-l-[3px] border-line bg-surface px-1.5 py-[3px] text-xs font-medium hover:bg-sunken', isDragging && 'opacity-30', item.completed && 'text-faint line-through')}>
      <StatusIcon status={item.status} size={12} /><span className="truncate">{item.text}</span>
    </button>
  )
}
