import { useCallback, useState } from 'react'
import { DndContext, DragOverlay, MouseSensor, TouchSensor, closestCenter, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { positionBetween } from '../../lib/query'
import { updateItem, useStore } from '../../lib/store'
import { cx } from '../../ui'

/**
 * Dragging items between groups, shared by the list and the board. Dropping on a group applies
 * that group's patch (status, assignee, …); with manual sorting it also sets the exact spot.
 */
export function DragGroups({ groups, manual, disabled, children, renderOverlay }) {
  const [active, setActive] = useState(null)
  const [target, setTarget] = useState(null) // { group, id, after }
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 260, tolerance: 8 } }),
  )
  const collide = useCallback((args) => {
    const hits = pointerWithin(args)
    const row = hits.find((h) => String(h.id).startsWith('i:'))
    return row ? [row] : hits.length ? hits : closestCenter(args)
  }, [])

  const onMove = ({ active: a, over }) => {
    if (!over) { setTarget(null); return }
    const { group, id } = over.data.current
    const box = a.rect.current.translated
    const after = Boolean(id && box && box.top + box.height / 2 > over.rect.top + over.rect.height / 2)
    setTarget((t) => (t && t.group === group && t.id === id && t.after === after ? t : { group, id, after }))
  }
  const onEnd = () => {
    const drop = target; const item = active
    setActive(null); setTarget(null)
    if (!drop || !item) return
    const group = groups.find((g) => g.key === drop.group)
    const from = groups.find((g) => g.items.some((i) => i.id === item.id))
    if (!group || (group !== from && !group.patch)) return
    const patch = group === from ? {} : { ...group.patch }
    if (manual) {
      const rest = group.items.filter((i) => i.id !== item.id)
      const at = drop.id && drop.id !== item.id ? rest.findIndex((i) => i.id === drop.id) + (drop.after ? 1 : 0) : drop.id === item.id ? null : rest.length
      if (at !== null) {
        const position = positionBetween(rest[at - 1]?.position, rest[at]?.position)
        if (position !== item.position) patch.position = position
      }
    }
    if (Object.keys(patch).length) updateItem(item.id, patch)
  }
  return (
    <DndContext sensors={disabled ? [] : sensors} collisionDetection={collide} autoScroll={{ threshold: { x: 0.12, y: 0.12 } }}
      onDragStart={({ active: a }) => setActive(useStore.getState().items[a.data.current.id])} onDragMove={onMove} onDragEnd={onEnd} onDragCancel={() => { setActive(null); setTarget(null) }}>
      {children({ activeId: active?.id, target, manual })}
      <DragOverlay dropAnimation={null}>{active && renderOverlay(active)}</DragOverlay>
    </DndContext>
  )
}

export function DropZone({ group, target, className, children, as: As = 'div', ...rest }) {
  const { setNodeRef } = useDroppable({ id: `g:${group.key}`, data: { group: group.key } })
  const on = target?.group === group.key
  return <As ref={setNodeRef} {...rest} className={cx(className, on && group.patch && 'bg-brand-soft/60', on && !group.patch && 'bg-sunken')}>{children}</As>
}

export function DragItem({ item, group, dnd, disabled, className, children }) {
  const { setNodeRef: dragRef, listeners } = useDraggable({ id: `d:${item.id}`, data: { id: item.id }, disabled })
  const { setNodeRef: dropRef } = useDroppable({ id: `i:${item.id}`, data: { group: group.key, id: item.id } })
  const line = dnd.manual && dnd.activeId && dnd.target?.id === item.id && dnd.activeId !== item.id
  return (
    <div ref={(el) => { dragRef(el); dropRef(el) }} {...listeners} className={cx('relative', className, dnd.activeId === item.id && 'opacity-35')}>
      {line && <span className={cx('pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded bg-brand', dnd.target.after ? '-bottom-px' : '-top-px')} />}
      {children}
    </div>
  )
}
