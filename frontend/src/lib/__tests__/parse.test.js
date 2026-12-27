import { describe, expect, test } from 'vitest'
import { parseQuick, splitLines } from '../parse'

const today = '2026-03-11' // a Wednesday
const members = [{ user_id: 1, name: 'Maya Lee', email: 'maya@x.test' }, { user_id: 2, name: null, email: 'jon@x.test' }]
const tags = [{ id: 5, name: 'House' }, { id: 6, name: 'Quick win' }]
const p = (s, o) => parseQuick(s, { today, members, tags, ...o })

describe('parseQuick', () => {
  test('reads everything out of one line', () => {
    const r = p('Call plumber tomorrow !high @maya #house ~2h')
    expect(r.text).toBe('Call plumber')
    expect(r.patch).toEqual({ due_date: '2026-03-12', priority: 3, assignee_id: 1, tags: [5], estimate: 2 })
  })
  test.each([
    ['Bins today', '2026-03-11'], ['Bins friday', '2026-03-13'], ['Bins next friday', '2026-03-20'], ['Bins in 2 weeks', '2026-03-25'],
    ['Bins jan 5', '2027-01-05'], ['Bins 14th april', '2026-04-14'], ['Bins by 2026-05-01', '2026-05-01'], ['Bins next week', '2026-03-16'], ['Bins wednesday', '2026-03-18'],
  ])('%s', (input, due) => { expect(p(input)).toMatchObject({ text: 'Bins', patch: { due_date: due } }) })
  test('leaves ordinary words alone', () => {
    for (const s of ['Buy sun cream', 'March of the penguins', 'Meet at 5', 'Email bob@example.com', 'Ticket #42', 'Feb 31', 'Order tomatoes']) expect(p(s)).toMatchObject({ text: s, patch: {} })
  })
  test('repeats start today unless a day is given', () => {
    expect(p('Water plants every 3 days')).toMatchObject({ text: 'Water plants', patch: { recur_unit: 'day', recur_interval: 3, due_date: today } })
    expect(p('Bins every monday').patch).toEqual({ recur_unit: 'week', recur_interval: 1, due_date: '2026-03-16' })
  })
  test('an ignored token stays in the text', () => {
    expect(p('Watch Friday', { ignore: ['friday'] })).toMatchObject({ text: 'Watch Friday', patch: {} })
  })
  test('people without a name match on their email, unknown people stay as text', () => {
    expect(p('Fix it @jon').patch.assignee_id).toBe(2)
    expect(p('Fix it @nobody').text).toBe('Fix it @nobody')
  })
  test('tags with spaces are typed with a dash', () => { expect(p('Tidy #quick-win').patch.tags).toEqual([6]) })
})

test('splitLines strips bullets, numbers and boxes but keeps quantities', () => {
  expect(splitLines('- Milk\n* Eggs\n1. Bread\n[ ] Rice\n- [x] Tea\n\n2 lemons')).toEqual(['Milk', 'Eggs', 'Bread', 'Rice', 'Tea', '2 lemons'])
})
