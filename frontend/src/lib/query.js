import { OPEN_STATUSES, STATUSES, PRIORITIES } from './constants'
import { addDays, today as todayFn } from './dates'

// ── Hierarchy ───────────────────────────────────────────────────────────────
// The items map is replaced on every change, so indexes can be cached against its identity.
const cache = new WeakMap()
export function childIndex(items) {
  let index = cache.get(items)
  if (!index) {
    index = new Map()
    for (const i of Object.values(items)) {
      if (i.parent_id == null) continue
      if (!index.has(i.parent_id)) index.set(i.parent_id, [])
      index.get(i.parent_id).push(i)
    }
    for (const list of index.values()) list.sort(byPosition)
    cache.set(items, index)
  }
  return index
}
export const byPosition = (a, b) => a.position - b.position || a.id - b.id
export const openBlockers = (item, items) => item.blocked_by.map((id) => items[id]).filter((b) => b && !b.completed)

// ── Filter ──────────────────────────────────────────────────────────────────
export const EMPTY_FILTER = { status: [], priority: [], assignee: [], tag: [], due: null, text: '', done: false }
export const countFilters = (f) => ['status', 'priority', 'assignee', 'tag'].reduce((n, k) => n + (f[k]?.length ? 1 : 0), 0) + (f.due ? 1 : 0)

export function matches(item, f, today = todayFn()) {
  if (item.completed && !f.done && !f.status?.includes('Done')) return false
  if (f.status?.length && !f.status.includes(item.status)) return false
  if (f.priority?.length && !f.priority.includes(item.priority)) return false
  if (f.assignee?.length && !f.assignee.includes(item.assignee_id ?? 0)) return false // 0 = nobody
  if (f.tag?.length && !f.tag.some((t) => item.tags.includes(t))) return false
  if (f.text && !`${item.text} ${item.notes}`.toLowerCase().includes(f.text.toLowerCase())) return false
  if (f.due) {
    const d = item.due_date
    if (f.due === 'none') return !d
    if (!d) return false
    if (f.due === 'overdue') return d < today && !item.completed
    if (f.due === 'today') return d <= today
    if (f.due === 'week') return d <= addDays(today, 7)
  }
  return true
}

// ── Sort ────────────────────────────────────────────────────────────────────
const nullsLast = (a, b, cmp) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : cmp(a, b))
export const SORTS = {
  manual: { label: 'Manual', cmp: byPosition },
  due: { label: 'Due date', cmp: (a, b) => nullsLast(a.due_date, b.due_date, (x, y) => x.localeCompare(y)) || b.priority - a.priority || byPosition(a, b) },
  priority: { label: 'Priority', cmp: (a, b) => b.priority - a.priority || SORTS.due.cmp(a, b) },
  created: { label: 'Newest', cmp: (a, b) => b.id - a.id },
  title: { label: 'A to Z', cmp: (a, b) => a.text.localeCompare(b.text) },
}
export const sortItems = (items, sort) => [...items].sort((a, b) => (a.completed - b.completed) || (SORTS[sort] || SORTS.manual).cmp(a, b))

// ── Group ───────────────────────────────────────────────────────────────────
// Each group has a key, a label and the patch that moves an item into it (null = cannot drop here).
export const GROUPS = { none: 'No grouping', status: 'Status', assignee: 'Assignee', priority: 'Priority', due: 'Due date', list: 'List', tag: 'Tag' }

export function groupItems(items, by, { members = [], lists = {}, tags = [], listIds = [], today = todayFn(), keepEmpty = false, showDone = false } = {}) {
  let defs
  let keyOf
  switch (by) {
    case 'status':
      defs = (showDone ? STATUSES : OPEN_STATUSES).map((s) => ({ key: s, label: s, patch: { status: s } }))
      if (!showDone && items.some((i) => i.completed)) defs.push({ key: 'Done', label: 'Done', patch: { status: 'Done' } })
      keyOf = (i) => i.status
      break
    case 'priority':
      defs = PRIORITIES.map((p) => ({ key: p.value, label: p.label, patch: { priority: p.value } }))
      keyOf = (i) => i.priority
      break
    case 'assignee':
      defs = [...members.map((m) => ({ key: m.user_id, label: m.name || m.email.split('@')[0], member: m, patch: { assignee_id: m.user_id } })), { key: 0, label: 'Unassigned', patch: { assignee_id: null } }]
      keyOf = (i) => (members.some((m) => m.user_id === i.assignee_id) ? i.assignee_id : 0)
      break
    case 'list': {
      const ids = [...new Set([...listIds, ...items.map((i) => i.list_id)])]
      defs = ids.map((id) => ({ key: id, label: lists[id]?.name ?? 'List', icon: lists[id]?.icon, patch: { list_id: id } }))
      keyOf = (i) => i.list_id
      break
    }
    case 'tag':
      defs = [...tags.map((t) => ({ key: t.id, label: t.name, color: t.color, patch: null })), { key: 0, label: 'No tag', patch: null }]
      keyOf = (i) => (tags.some((t) => t.id === i.tags[0]) ? i.tags[0] : 0)
      break
    case 'due': {
      const soon = addDays(today, 7)
      defs = [
        { key: 'overdue', label: 'Overdue', patch: null }, { key: 'today', label: 'Today', patch: { due_date: today } },
        { key: 'tomorrow', label: 'Tomorrow', patch: { due_date: addDays(today, 1) } }, { key: 'week', label: 'Next 7 days', patch: null },
        { key: 'later', label: 'Later', patch: null }, { key: 'none', label: 'No date', patch: { due_date: null } },
      ]
      keyOf = (i) => (!i.due_date ? 'none' : i.due_date < today ? (i.completed ? 'later' : 'overdue') : i.due_date === today ? 'today'
        : i.due_date === addDays(today, 1) ? 'tomorrow' : i.due_date <= soon ? 'week' : 'later')
      break
    }
    default:
      return [{ key: 'all', label: '', items, patch: {} }]
  }
  const buckets = new Map(defs.map((d) => [d.key, { ...d, items: [] }]))
  for (const i of items) buckets.get(keyOf(i))?.items.push(i)
  return [...buckets.values()].filter((g) => keepEmpty || g.items.length)
}

// Position between two neighbours; null when there is no neighbour on that side.
export const positionBetween = (before, after) => (before == null ? (after == null ? 1024 : after - 1024) : after == null ? before + 1024 : (before + after) / 2)

// ── Goals ───────────────────────────────────────────────────────────────────
export function goalProgress(goal, { items, lists, today = todayFn() }) {
  let progress = 0
  let detail = ''
  if (goal.metric === 'number') {
    const span = goal.target_value - goal.start_value
    progress = span === 0 ? 1 : (goal.current_value - goal.start_value) / span
    const f = (n) => (goal.unit === '$' ? `$${n.toLocaleString()}` : `${n.toLocaleString()}${goal.unit ? (goal.unit === '%' ? '%' : ` ${goal.unit}`) : ''}`)
    detail = `${f(goal.current_value)} of ${f(goal.target_value)}`
  } else {
    const inScope = (listId) => (goal.list_id ? listId === goal.list_id : goal.project_id ? lists[listId]?.project_id === goal.project_id : Boolean(lists[listId] && !lists[listId].external))
    let done = 0
    let total = 0
    for (const l of Object.values(lists)) if (inScope(l.id)) { done += l.archived_done; total += l.archived_done }
    for (const i of Object.values(items)) if (inScope(i.list_id)) { total += 1; if (i.completed) done += 1 }
    progress = total ? done / total : 0
    detail = `${done} of ${total} items`
  }
  progress = Math.max(0, Math.min(1, progress))
  // Expected progress if work were spread evenly across the goal's dates.
  let state = 'on track'
  if (progress >= 1) state = 'reached'
  else if (goal.due_date) {
    const span = Math.max(1, (new Date(goal.due_date) - new Date(goal.start_date)) / 864e5)
    const expected = Math.max(0, Math.min(1, (new Date(today) - new Date(goal.start_date)) / 864e5 / span))
    if (goal.due_date < today) state = 'missed'
    else if (progress < expected - 0.25) state = 'off track'
    else if (progress < expected - 0.1) state = 'at risk'
  }
  return { progress, detail, state }
}

// ── Workload ────────────────────────────────────────────────────────────────
// Spreads each estimate over the working days between start and due (from today on) and totals by week.
export function workload(items, weekStarts, today = todayFn()) {
  const byPerson = new Map()
  const last = addDays(weekStarts[weekStarts.length - 1], 6)
  for (const i of items) {
    if (i.completed || !i.due_date) continue
    const end = i.due_date < today ? today : i.due_date // overdue work still has to be done now
    const start = [i.start_date && i.start_date <= end ? i.start_date : end, today].sort()[1]
    if (start > last) continue
    const days = []
    for (let d = start; d <= end && days.length < 400; d = addDays(d, 1)) if (![0, 6].includes(new Date(`${d}T12:00:00`).getDay())) days.push(d)
    if (!days.length) days.push(end)
    const key = i.assignee_id ?? 0
    if (!byPerson.has(key)) byPerson.set(key, weekStarts.map(() => ({ hours: 0, items: [], unestimated: 0 })))
    const cells = byPerson.get(key)
    for (const d of days) {
      const w = weekStarts.findIndex((s) => d >= s && d <= addDays(s, 6))
      if (w < 0) continue
      cells[w].hours += (i.estimate || 0) / days.length
      if (!cells[w].items.includes(i)) { cells[w].items.push(i); if (!i.estimate) cells[w].unestimated += 1 }
    }
  }
  return byPerson
}
