import { describe, expect, test } from 'vitest'
import { EMPTY_FILTER, goalProgress, groupItems, matches, positionBetween, sortItems, workload } from '../query'
import { looksLikeGroceries, groupByAisle, regulars } from '../aisles'

const today = '2026-03-11' // Wednesday
let n = 0
const item = (o = {}) => ({ id: ++n, list_id: 1, text: `Item ${n}`, notes: '', status: 'To do', completed: false, priority: 0, position: n, assignee_id: null, due_date: null, start_date: null, estimate: null, tags: [], blocked_by: [], fields: {}, ...o })
const done = (o) => item({ status: 'Done', completed: true, ...o })

describe('filter', () => {
  const hit = (i, f) => matches(i, { ...EMPTY_FILTER, ...f }, today)
  test('finished items are hidden unless asked for', () => { expect(hit(done(), {})).toBe(false); expect(hit(done(), { done: true })).toBe(true); expect(hit(done(), { status: ['Done'] })).toBe(true) })
  test('nobody is a person you can filter by', () => { expect(hit(item(), { assignee: [0] })).toBe(true); expect(hit(item({ assignee_id: 3 }), { assignee: [0] })).toBe(false) })
  test('due windows', () => {
    expect(hit(item({ due_date: '2026-03-10' }), { due: 'overdue' })).toBe(true)
    expect(hit(item({ due_date: today }), { due: 'overdue' })).toBe(false)
    expect(hit(item({ due_date: '2026-03-18' }), { due: 'week' })).toBe(true)
    expect(hit(item({ due_date: '2026-03-19' }), { due: 'week' })).toBe(false)
    expect(hit(item(), { due: 'none' })).toBe(true)
  })
})

test('undated items sort last by due date, finished ones after everything', () => {
  const [a, b, c, d] = [item(), item({ due_date: '2026-03-20' }), done({ due_date: '2026-01-01' }), item({ due_date: '2026-03-12' })]
  expect(sortItems([a, b, c, d], 'due').map((i) => i.id)).toEqual([d.id, b.id, a.id, c.id])
})

test('grouping never loses an item', () => {
  const items = [item({ due_date: '2026-03-01' }), item({ due_date: today }), item({ due_date: '2026-03-15' }), item({ due_date: '2027-01-01' }), item(), done({ due_date: '2026-02-01', assignee_id: 99, tags: [404] })]
  for (const by of ['none', 'status', 'priority', 'assignee', 'due', 'list', 'tag']) expect(groupItems(items, by, { today, lists: {}, tags: [], members: [], listIds: [] }).reduce((s, g) => s + g.items.length, 0)).toBe(items.length)
})

test('positions fit between neighbours', () => { expect(positionBetween(null, null)).toBe(1024); expect(positionBetween(10, null)).toBe(1034); expect(positionBetween(10, 11)).toBe(10.5) })

describe('goals', () => {
  const goal = { metric: 'number', start_value: 0, current_value: 30, target_value: 100, unit: '$', start_date: '2026-03-01', due_date: '2026-03-21' }
  const ctx = { items: {}, lists: {}, today }
  test('compares progress with time gone', () => {
    expect(goalProgress(goal, ctx)).toMatchObject({ progress: 0.3, state: 'at risk', detail: '$30 of $100' })
    expect(goalProgress({ ...goal, current_value: 10 }, ctx).state).toBe('off track')
    expect(goalProgress({ ...goal, current_value: 100 }, ctx).state).toBe('reached')
    expect(goalProgress({ ...goal, due_date: '2026-03-05' }, ctx).state).toBe('missed')
  })
  test('a goal can count down', () => { expect(goalProgress({ ...goal, start_value: 100, current_value: 25, target_value: 0 }, ctx).progress).toBe(0.75) })
  test('counts finished items, including ones too old to be loaded', () => {
    const items = { 1: item({ list_id: 1 }), 2: done({ list_id: 1 }), 3: done({ list_id: 2 }) }
    const lists = { 1: { id: 1, project_id: 7, archived_done: 2 }, 2: { id: 2, project_id: 8, archived_done: 50 } }
    expect(goalProgress({ metric: 'tasks', project_id: 7 }, { items, lists, today })).toMatchObject({ progress: 0.75, detail: '3 of 4 items' })
  })
})

describe('workload', () => {
  const weeks = ['2026-03-09', '2026-03-16']
  test('spreads hours over working days only', () => {
    // Thu, Fri | Mon, Tue: four working days with a weekend between.
    const w = workload([item({ assignee_id: 1, start_date: '2026-03-12', due_date: '2026-03-17', estimate: 8 })], weeks, today).get(1)
    expect(w.map((c) => c.hours)).toEqual([4, 4])
  })
  test('overdue work lands on today', () => { expect(workload([item({ assignee_id: 1, due_date: '2026-02-01', estimate: 3 })], weeks, today).get(1)[0].hours).toBe(3) })
  test('flags items without an estimate', () => { expect(workload([item({ due_date: today })], weeks, today).get(0)[0]).toMatchObject({ hours: 0, unestimated: 1 }) })
})

describe('groceries', () => {
  const list = (names, o) => names.map((text) => item({ text, ...o }))
  test('recognises shopping and sorts it by aisle', () => {
    const items = list(['Whole milk', 'Bananas', 'Sourdough bread', 'Eggs', 'Chicken thighs'])
    expect(looksLikeGroceries(items)).toBe(true)
    expect(groupByAisle(items).flatMap((g) => g.items)).toHaveLength(5)
    expect(looksLikeGroceries(list(['Fix login bug', 'Write tests', 'Call Bob', 'Ship release']))).toBe(false)
  })
  test('suggests past purchases, but nothing on the list or just ticked', () => {
    const old = { status: 'Done', completed: true, completed_at: '2026-03-01T10:00:00Z' }
    const items = [...list(['Butter', 'Butter', 'Rice', 'Milk'], old), ...list(['milk']), ...list(['Tea'], { ...old, completed_at: '2026-03-11T09:00:00Z' })]
    expect(regulars(items, { before: Date.parse('2026-03-11T00:00:00Z') }).map((r) => r.text)).toEqual(['Butter', 'Rice'])
  })
})
