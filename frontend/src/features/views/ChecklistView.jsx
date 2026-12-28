import { useMemo, useState } from 'react'
import { ChevronRight, Plus, ShoppingBasket, Trash2 } from 'lucide-react'
import { createItem, deleteItems, openItem, setPref, toggleDone, useStore } from '../../lib/store'
import { groupByAisle, looksLikeGroceries, regulars } from '../../lib/aisles'
import { byPosition } from '../../lib/query'
import { Avatar, Empty, Switch, cx } from '../../ui'
import { CheckBox, DueText } from '../items/fields'
import { QuickInput } from '../items/QuickInput'

const RECENT = 12 * 3600e3

/** The simple list: big rows, tap to tick, no statuses. Sorts itself by aisle when it looks like shopping. */
export function ChecklistView({ list, canEdit }) {
  const items = useStore((s) => s.items)
  const members = useStore((s) => s.members)
  const pref = useStore((s) => s.prefs[`list-${list.id}`]) || {}
  const [showOld, setShowOld] = useState(false)
  const all = useMemo(() => Object.values(items).filter((i) => i.list_id === list.id).sort(byPosition), [items, list.id])
  const open = all.filter((i) => !i.completed)
  const done = all.filter((i) => i.completed).sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''))
  const recent = done.filter((i) => Date.now() - new Date(i.completed_at).getTime() < RECENT)
  const older = done.length - recent.length
  const shopping = looksLikeGroceries(all)
  const byAisle = shopping && pref.aisles !== false
  const groups = byAisle ? groupByAisle(open) : [{ name: '', items: open }]
  const again = shopping ? regulars(all, { before: Date.now() - RECENT }) : []
  const progress = open.length + recent.length ? recent.length / (open.length + recent.length) : 0

  return (
    <div className="mx-auto max-w-2xl">
      {canEdit && <QuickInput big listId={list.id} smart={false} autoFocus={window.matchMedia('(min-width: 768px)').matches} placeholder={shopping ? 'Add to the shopping list, or paste a whole recipe' : 'Add an item, or paste a list'} className="card mb-3 px-4 focus-within:border-brand" />}
      {canEdit && again.length > 0 && (
        <div className="scroll-slim -mx-4 mb-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0" aria-label="Buy again">
          <span className="shrink-0 text-xs font-semibold text-faint">Buy again</span>
          {again.map((r) => <button key={r.text} type="button" onClick={() => createItem(list.id, { text: r.text })} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-line bg-surface pl-2 pr-3 text-sm font-medium text-muted transition-colors hover:border-brand hover:text-brand-ink"><Plus size={14} aria-hidden="true" />{r.text}</button>)}
        </div>
      )}
      {(progress > 0 || shopping) && (
        <div className="mb-3 flex items-center gap-3 text-sm text-muted">
          {recent.length > 0 && <><span className="num font-semibold text-ink">{recent.length} of {open.length + recent.length}</span><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${progress * 100}%` }} /></span></>}
          {shopping && <label className="ml-auto flex items-center gap-2 text-xs font-semibold">Sort by aisle<Switch label="Sort by aisle" checked={byAisle} onChange={(v) => setPref(`list-${list.id}`, { aisles: v })} /></label>}
        </div>
      )}

      {open.length > 0 && (
        <div className="space-y-3">
          {groups.map((g) => (
            <section key={g.name} aria-label={g.name || 'To do'} className="card overflow-hidden">
              {g.name && <h2 className="flex items-center gap-2 px-4 pb-1 pt-3 text-xs font-semibold text-muted"><span aria-hidden="true">{g.icon}</span>{g.name}</h2>}
              {g.items.map((i) => <Line key={i.id} item={i} canEdit={canEdit} who={members.find((m) => m.user_id === i.assignee_id)} />)}
            </section>
          ))}
        </div>
      )}
      {!open.length && <Empty icon={ShoppingBasket} title={recent.length ? 'All done' : 'Nothing on the list'}>{recent.length ? 'Everything is ticked off. Nice work.' : 'Add the first item above. Everyone with access sees it straight away.'}</Empty>}

      {recent.length > 0 && (
        <section className="mt-5"><h2 className="mb-1 px-1 text-xs font-semibold text-faint">{shopping ? 'In the basket' : 'Done'}</h2>
          <div className="card overflow-hidden opacity-80">{recent.map((i) => <Line key={i.id} item={i} canEdit={canEdit} />)}</div></section>
      )}
      {older > 0 && (
        <section className="mt-4">
          <button type="button" aria-expanded={showOld} onClick={() => setShowOld(!showOld)} className="flex items-center gap-1 rounded text-sm font-medium text-muted"><ChevronRight size={15} className={cx('transition-transform', showOld && 'rotate-90')} />{older} finished earlier</button>
          {showOld && <><div className="card mt-2 overflow-hidden opacity-70">{done.filter((i) => !recent.includes(i)).map((i) => <Line key={i.id} item={i} canEdit={canEdit} />)}</div></>}
        </section>
      )}
    </div>
  )
}

function Line({ item, canEdit, who }) {
  return (
    <div className="group flex min-h-[3.1rem] items-center gap-3.5 border-b border-line/70 px-4 last:border-0" onClick={(e) => { if (canEdit && !e.target.closest('button')) toggleDone(item) }}>
      <CheckBox size={24} checked={item.completed} disabled={!canEdit} onChange={() => toggleDone(item)} label={`${item.completed ? 'Undo' : 'Done'}: ${item.text}`} />
      <span className={cx('min-w-0 flex-1 cursor-pointer select-none break-words py-2.5 text-[1.02rem]', item.completed && 'text-faint line-through decoration-1')}>{item.text}{item.notes && <span className="block truncate text-sm text-faint">{item.notes.split('\n')[0]}</span>}</span>
      <DueText item={item} />{who && <Avatar person={who} />}
      <button type="button" onClick={() => openItem(item.id)} className="rounded-md px-2 py-1.5 text-xs font-semibold text-faint hover:bg-sunken hover:text-ink md:opacity-0 md:focus:opacity-100 md:group-hover:opacity-100">Details</button>
      {canEdit && <button type="button" aria-label={`Delete ${item.text}`} onClick={() => deleteItems([item.id])} className="hidden h-8 w-8 place-items-center rounded-md text-faint opacity-0 hover:bg-sunken hover:text-danger-ink focus:opacity-100 group-hover:opacity-100 md:grid"><Trash2 size={15} /></button>}
    </div>
  )
}
