import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { openItem, updateItem, useStore } from '../../lib/store'
import { addDays, diffDays, fmt, fromDay, isWeekend, startOfWeek, today as todayFn } from '../../lib/dates'
import { useIsMobile } from '../../lib/hooks'
import { Avatar, Button, Empty, STATUS_COLOR, Segmented, StatusIcon, cx, personName } from '../../ui'

const ZOOM = { week: 38, month: 17, quarter: 7 }
const ROW = 36
const HEAD = 46

/** Bars run from start date to due date. Drag to move, drag an end to change its length. */
export function TimelineView({ groups, groupBy, canEdit }) {
  const now = todayFn()
  const mobile = useIsMobile()
  const NAME = mobile ? 128 : 260
  const [zoom, setZoom] = useState('month')
  const [drag, setDrag] = useState(null)
  const box = useRef(null)
  const members = useStore((s) => s.members)
  const px = ZOOM[zoom]

  const rows = useMemo(() => {
    const out = []
    for (const g of groups) {
      const dated = g.items.filter((i) => i.due_date || i.start_date)
      if (!dated.length) continue
      if (groupBy !== 'none') out.push({ group: g })
      dated.sort((a, b) => (a.start_date || a.due_date).localeCompare(b.start_date || b.due_date)).forEach((item) => out.push({ item }))
    }
    return out
  }, [groups, groupBy])
  const undated = groups.reduce((n, g) => n + g.items.filter((i) => !i.due_date && !i.start_date).length, 0)

  const span = (i) => {
    let s = i.start_date || i.due_date
    let e = i.due_date || i.start_date
    if (drag?.id === i.id) { if (drag.edge !== 'end') s = addDays(s, drag.days); if (drag.edge !== 'start') e = addDays(e, drag.days) }
    return s > e ? [e, e] : [s, e]
  }
  const [from, total] = useMemo(() => {
    const starts = rows.filter((r) => r.item).map((r) => r.item.start_date || r.item.due_date)
    const ends = rows.filter((r) => r.item).map((r) => r.item.due_date || r.item.start_date)
    // Keep a sensible window even if one stray item is years away.
    const min = [addDays(now, -14), ...starts].sort()[0]
    const max = [addDays(now, 45), ...ends].sort().at(-1)
    const f = startOfWeek(min < addDays(now, -120) ? addDays(now, -120) : min)
    const t = max > addDays(now, 400) ? addDays(now, 400) : max
    return [f, diffDays(t, f) + 15]
  }, [rows, now])
  const x = (d) => diffDays(d, from) * px

  const centre = () => { if (box.current) box.current.scrollLeft = Math.max(0, x(now) - (box.current.clientWidth - NAME) * 0.3) }
  useLayoutEffect(centre, [zoom, from]) // eslint-disable-line react-hooks/exhaustive-deps

  const startDrag = (e, item, edge) => {
    if (!canEdit || e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX; let days = 0; let moved = false
    const onMove = (ev) => { if (Math.abs(ev.clientX - x0) > 3) moved = true; days = Math.round((ev.clientX - x0) / px); if (moved) setDrag({ id: item.id, edge, days }) }
    const stop = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', stop); setDrag(null) }
    const onUp = () => {
      stop()
      if (!moved) { openItem(item.id); return }
      if (!days) return
      const s = item.start_date || item.due_date; const en = item.due_date || item.start_date
      const ns = edge === 'end' ? s : addDays(s, days); const ne = edge === 'start' ? en : addDays(en, days)
      if (ns > ne) return
      updateItem(item.id, { due_date: ne, ...(item.start_date || edge !== 'move' ? { start_date: ns } : {}) })
    }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', stop)
  }

  if (!rows.length) return <Empty title="Nothing scheduled yet">Give items a due date, and a start date if they take more than a day, and they will appear here.</Empty>

  const days = Array.from({ length: total }, (_, i) => addDays(from, i))
  const months = days.filter((d, i) => i === 0 || d.endsWith('-01'))
  const rowOf = new Map(rows.map((r, i) => [r.item?.id, i]))
  const links = rows.flatMap((r) => (r.item ? r.item.blocked_by.filter((b) => rowOf.has(b)).map((b) => [rows[rowOf.get(b)].item, r.item]) : []))
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented label="Zoom" value={zoom} onChange={setZoom} options={[{ value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }, { value: 'quarter', label: 'Quarter' }]} />
        <Button size="sm" onClick={centre}>Today</Button><span className="flex-1" />
        {undated > 0 && <span className="text-sm text-muted">{undated} without dates not shown</span>}
      </div>
      <div ref={box} className="card scroll-slim relative max-h-[calc(100dvh-16rem)] overflow-auto">
        <div style={{ width: NAME + total * px }} className="relative">
          <div className="sticky top-0 z-20 flex border-b border-line bg-surface" style={{ height: HEAD }}>
            <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-surface" style={{ width: NAME }} />
            <div className="relative flex-1">
              {months.map((m, i) => { const next = months[i + 1]; const w = (next ? x(next) : total * px) - x(m); return w > 44 && <span key={m} className="absolute top-1.5 whitespace-nowrap text-xs font-semibold" style={{ left: x(m), width: w }}><span className="sticky inline-block pl-2" style={{ left: NAME }}>{fmt(m, { month: 'short', year: 'numeric' })}</span></span> })}
              {days.filter((d) => (zoom === 'week' ? true : fromDay(d).getDay() === 1 && (zoom === 'month' || diffDays(d, from) % 14 === 0))).map((d) => (
                <span key={d} className={cx('num absolute bottom-1 text-center text-2xs', d === now ? 'font-bold text-brand' : 'text-faint')} style={{ left: x(d), width: zoom === 'week' ? px : undefined, paddingLeft: zoom === 'week' ? 0 : 3 }}>{Number(d.slice(8))}</span>
              ))}
            </div>
          </div>
          <div className="relative">
            {/* weekends and today */}
            <div className="pointer-events-none absolute inset-y-0" style={{ left: NAME, width: total * px }} aria-hidden="true">
              {zoom !== 'quarter' && days.filter(isWeekend).map((d) => <span key={d} className="absolute inset-y-0 bg-canvas" style={{ left: x(d), width: px }} />)}
              <span className="absolute inset-y-0 z-[1] w-px bg-brand" style={{ left: x(now) + px / 2 }} />
            </div>
            <svg className="pointer-events-none absolute top-0 z-[2]" style={{ left: NAME }} width={total * px} height={rows.length * ROW} aria-hidden="true">
              <defs><marker id="arrow" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0l6 3-6 3z" fill="rgb(var(--faint))" /></marker></defs>
              {links.map(([a, b]) => {
                const x1 = x(span(a)[1]) + px; const y1 = rowOf.get(a.id) * ROW + ROW / 2; const x2 = x(span(b)[0]); const y2 = rowOf.get(b.id) * ROW + ROW / 2
                const late = x2 < x1; const mid = y1 + (y2 > y1 ? ROW / 2 : -ROW / 2)
                return <path key={`${a.id}-${b.id}`} d={late ? `M${x1} ${y1}h7V${mid}H${x2 - 9}V${y2}h8` : `M${x1} ${y1}h${Math.max(4, Math.min(8, (x2 - x1) / 2))}V${y2}H${x2 - 1}`} fill="none" stroke={late && !a.completed ? 'rgb(var(--danger))' : 'rgb(var(--faint))'} strokeWidth="1.3" markerEnd="url(#arrow)" />
              })}
            </svg>
            {rows.map((r) => (r.group ? (
              <div key={`g${r.group.key}`} className="relative flex items-center border-b border-line" style={{ height: ROW }}><span className="sticky left-0 z-10 flex h-full items-center gap-2 truncate bg-surface px-3 text-sm font-semibold" style={{ width: NAME }}>{r.group.icon} {r.group.label}</span></div>
            ) : <Bar key={r.item.id} item={r.item} {...{ NAME, x, px, span, startDrag, canEdit, dragging: drag?.id === r.item.id }} who={members.find((m) => m.user_id === r.item.assignee_id)} />))}
          </div>
        </div>
      </div>
    </div>
  )
}

function Bar({ item, NAME, x, px, span, startDrag, canEdit, dragging, who }) {
  const [s, e] = span(item)
  const w = Math.max(10, (diffDays(e, s) + 1) * px - 3)
  const color = STATUS_COLOR[item.status]
  const late = !item.completed && e < todayFn()
  const inside = w > 110
  return (
    <div className="group relative border-b border-line/60" style={{ height: ROW }}>
      <button type="button" onClick={() => openItem(item.id)} className="sticky left-0 z-10 flex h-full items-center gap-2 border-r border-line bg-surface px-3 text-sm group-hover:bg-sunken" style={{ width: NAME }}>
        <StatusIcon status={item.status} size={14} /><span className={cx('truncate', item.completed && 'text-faint line-through')}>{item.text}</span>
      </button>
      <div className={cx('absolute top-[6px] z-[3] flex h-6 touch-pan-x items-center rounded-md', canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer', dragging && 'shadow-lift')} style={{ left: NAME + x(s) + 1, width: w, background: `color-mix(in srgb, ${color} ${item.completed ? 28 : 24}%, rgb(var(--surface)))`, boxShadow: `inset 0 0 0 1px ${color}` }}
        title={`${item.text}\n${fmt(s)}${e !== s ? ` to ${fmt(e)}` : ''}${who ? `\n${personName(who)}` : ''}`} onPointerDown={(ev) => startDrag(ev, item, 'move')} onClick={() => !canEdit && openItem(item.id)}>
        {canEdit && <><span className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" onPointerDown={(ev) => startDrag(ev, item, 'start')} /><span className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" onPointerDown={(ev) => startDrag(ev, item, 'end')} /></>}
        {inside && <span className="pointer-events-none flex min-w-0 items-center gap-1.5 px-1.5 text-xs font-medium">{who && <Avatar person={who} size={16} />}<span className="truncate">{item.text}</span></span>}
      </div>
      {!inside && <span className="pointer-events-none absolute top-[9px] z-[3] whitespace-nowrap text-xs text-muted" style={{ left: NAME + x(s) + w + 14 }}>{who ? personName(who) : ''}{late ? `${who ? ', ' : ''}overdue` : ''}</span>}
    </div>
  )
}
