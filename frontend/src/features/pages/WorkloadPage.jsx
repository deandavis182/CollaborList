import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, openItem, putEntity, updateItem, useStore } from '../../lib/store'
import { addDays, fmt, hours, startOfWeek, today } from '../../lib/dates'
import { workload } from '../../lib/query'
import { activeListIds, useCanAdmin, useCanWrite, useIsMobile } from '../../lib/hooks'
import { Avatar, Button, IconButton, Page, Popover, StatusIcon, cx, personName } from '../../ui'
import { AssigneePicker } from '../items/fields'

export function WorkloadPage() {
  const { items, lists, projects, members, user, wsId } = useStore()
  const mobile = useIsMobile()
  const [offset, setOffset] = useState(0)
  const admin = useCanAdmin(); const write = useCanWrite()
  const count = mobile ? 2 : 6
  const first = addDays(startOfWeek(today()), offset * 7)
  const weeks = useMemo(() => Array.from({ length: count }, (_, i) => addDays(first, i * 7)), [first, count])
  const load = useMemo(() => { const ids = new Set(activeListIds({ lists, projects })); return workload(Object.values(items).filter((i) => ids.has(i.list_id)), weeks) }, [items, lists, projects, weeks])
  const people = members.filter((m) => m.role !== 'guest' || load.has(m.user_id))
  const setCapacity = (m, v) => attempt(async () => putEntity({ type: 'members', upsert: await api.put(`/workspaces/${wsId}/members/${m.user_id}`, { capacity_hours: v }) }))
  const missing = [...load.values()].flat().reduce((n, c) => n + c.unestimated, 0)
  return (
    <Page wide title="Workload" subtitle="Estimated hours per person, spread over the working days between start and due dates."
      actions={<><IconButton label="Earlier" icon={ChevronLeft} disabled={offset <= 0} onClick={() => setOffset(offset - 1)} /><Button onClick={() => setOffset(0)}>This week</Button><IconButton label="Later" icon={ChevronRight} onClick={() => setOffset(offset + 1)} /></>}>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">{[['bg-[var(--seq3)]', 'Within capacity'], ['bg-sun', 'Nearly full (85% or more)'], ['bg-danger', 'Over capacity']].map(([c, l]) => <span key={l} className="flex items-center gap-1.5"><span className={cx('h-2 w-4 rounded-sm', c)} />{l}</span>)}{missing > 0 && <span className="text-sun-ink">Some dated items have no estimate, so real load is higher.</span>}</div>
      <div className="card overflow-hidden">
        <div className="grid border-b border-line bg-canvas/40 text-xs font-semibold text-muted" style={{ gridTemplateColumns: `minmax(120px, ${mobile ? '1fr' : '220px'}) repeat(${count}, minmax(0, 1fr))` }}><span className="px-4 py-2.5">Person</span>{weeks.map((w) => <span key={w} className={cx('px-2 py-2.5', w === startOfWeek(today()) && 'text-brand-ink')}>{w === startOfWeek(today()) ? 'This week' : fmt(w)}</span>)}</div>
        {[...people, null].map((m) => {
          const cells = load.get(m?.user_id ?? 0)
          if (!m && !cells) return null
          const cap = m?.capacity_hours ?? 0
          return (
            <div key={m?.user_id ?? 0} className="grid border-b border-line last:border-0" style={{ gridTemplateColumns: `minmax(120px, ${mobile ? '1fr' : '220px'}) repeat(${count}, minmax(0, 1fr))` }}>
              <div className="flex items-center gap-2.5 px-4 py-3"><Avatar person={m} size={30} /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{m ? personName(m) : 'Unassigned'}</span>
                {m && ((admin || m.user_id === user.id) && admin ? <Popover trigger={<button type="button" className="rounded text-xs text-faint hover:text-ink hover:underline">{hours(cap)} a week</button>}>{(close) => <form className="flex items-center gap-2 p-2" onSubmit={(e) => { e.preventDefault(); setCapacity(m, Number(new FormData(e.currentTarget).get('h'))); close() }}><input name="h" type="number" min="0" max="168" step="0.5" autoFocus defaultValue={cap} aria-label="Hours a week" className="field !w-20 !py-1.5 text-sm" /><span className="text-sm text-muted">hours a week</span><Button size="sm" variant="primary" type="submit">Save</Button></form>}</Popover> : <span className="text-xs text-faint">{hours(cap)} a week</span>)}</span></div>
              {weeks.map((w, i) => <Cell key={w} cell={cells?.[i]} cap={cap} week={w} write={write} person={m} />)}
            </div>
          )
        })}
      </div>
    </Page>
  )
}

function Cell({ cell, cap, week, write, person }) {
  if (!cell?.items.length) return <div className="border-l border-line/60" />
  const share = cap ? cell.hours / cap : 0
  const tone = !person ? 'bg-faint/60' : share > 1 ? 'bg-danger' : share >= 0.85 ? 'bg-sun' : 'bg-[var(--seq3)]'
  return (
    <Popover align="center" className="w-80" trigger={(
      <button type="button" aria-label={`${person ? personName(person) : 'Unassigned'}, week of ${fmt(week)}: ${hours(cell.hours)}, ${cell.items.length} items`} className="flex flex-col justify-center gap-1.5 border-l border-line/60 px-2 py-2 hover:bg-sunken/70 focus-visible:ring-inset">
        <span className="num flex items-baseline gap-1.5"><span className={cx('text-sm font-semibold', person && share > 1 && 'text-danger-ink')}>{hours(cell.hours)}</span><span className="text-xs text-faint">{cell.items.length}<span className="max-lg:hidden"> item{cell.items.length === 1 ? '' : 's'}</span></span></span>
        <span className="block h-2 overflow-hidden rounded-sm bg-sunken"><span className={cx('block h-full rounded-r-sm', tone)} style={{ width: `${person ? Math.min(100, share * 100) : 100}%`, minWidth: cell.hours ? 3 : 0 }} /></span>
      </button>)}>
      <p className="px-2 pb-1 pt-1.5 text-xs font-semibold text-faint">Week of {fmt(week)}{person && cap > 0 && `, ${Math.round(share * 100)}% of capacity`}</p>
      {cell.items.map((i) => <div key={i.id} className="flex items-center gap-2 rounded-lg px-2 hover:bg-sunken"><StatusIcon status={i.status} size={14} /><button type="button" onClick={() => openItem(i.id)} className="min-w-0 flex-1 truncate py-2 text-sm">{i.text}</button><span className="num text-xs text-faint">{i.estimate ? hours(i.estimate) : 'No estimate'}</span><AssigneePicker compact align="end" value={i.assignee_id} listId={i.list_id} disabled={!write} onChange={(v) => updateItem(i.id, { assignee_id: v })} /></div>)}
    </Popover>
  )
}
