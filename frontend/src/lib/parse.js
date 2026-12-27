import { addDays, fromDay, toDay, today as todayFn } from './dates'

/**
 * Turns "Call plumber tomorrow !high @sam #house ~2h every week" into structured fields.
 *
 * Returns { text, patch, tokens }. `tokens` lists what was understood ({ key, raw, label })
 * so the UI can show it; pass a token's `raw` in `ignore` to keep those words as plain text.
 */
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_RE = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?'
const MONTH_RE = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const PRIORITY = { urgent: 4, high: 3, medium: 2, med: 2, low: 1, 1: 4, 2: 3, 3: 2, 4: 1 }

const dayIndex = (word) => DAYS.findIndex((d) => d.startsWith(word.toLowerCase().slice(0, 3)))
const nextWeekday = (from, idx, skipWeek = false) => {
  const delta = (idx - fromDay(from).getDay() + 7) % 7 || 7
  return addDays(from, delta + (skipWeek && delta < 7 ? 7 : 0))
}
function monthDay(from, month, date) {
  const make = (y) => { const d = new Date(y, month, date); return d.getMonth() === month ? toDay(d) : null }
  const year = fromDay(from).getFullYear()
  const guess = make(year)
  return guess && guess < from ? make(year + 1) : guess
}
const handle = (m) => (m.name || m.email.split('@')[0]).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

export function parseQuick(input, { members = [], tags = [], today = todayFn(), ignore = [] } = {}) {
  let text = ` ${input} `
  const patch = {}
  const tokens = []
  // Try a pattern; on success record the token and cut it out of the text.
  const take = (key, re, apply) => {
    if (tokens.some((t) => t.key === key)) return
    const m = text.match(re)
    if (!m) return
    const raw = m[0].trim()
    if (ignore.includes(raw.toLowerCase())) return
    const label = apply(m)
    if (!label) return
    tokens.push({ key, raw, label })
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`
  }
  const re = (body) => new RegExp(`\\s(?:${body})(?=[\\s,.!?])`, 'i')
  const due = (value) => { if (!value) return null; patch.due_date = value; return 'due' }

  take('repeat', re(`(?:every|each)\\s+(?:(\\d{1,2})\\s+)?(day|week|month|year)s?`), (m) => {
    patch.recur_unit = m[2].toLowerCase(); patch.recur_interval = Number(m[1] || 1)
    return 'repeat'
  })
  take('repeat', re(`(?:every|each)\\s+(${DAY_RE})`), (m) => {
    patch.recur_unit = 'week'; patch.recur_interval = 1
    patch.due_date = nextWeekday(addDays(today, -1), dayIndex(m[1])) // today counts
    return 'repeat'
  })
  take('due', re('(?:by |on |due )?(today|tonight|tod)'), () => due(today))
  take('due', re('(?:by |on |due )?(tomorrow|tmrw|tmr|tom)'), () => due(addDays(today, 1)))
  take('due', re('(?:by |due )?(this weekend)'), () => due(fromDay(today).getDay() === 6 ? today : nextWeekday(today, 6)))
  take('due', re('(?:by |due )?next week'), () => due(nextWeekday(today, 1)))
  take('due', re('(?:by |due )?next month'), () => { const d = fromDay(today); return due(toDay(new Date(d.getFullYear(), d.getMonth() + 1, 1))) })
  take('due', re('in (\\d{1,3}) (day|week|month)s?'), (m) => {
    const n = Number(m[1])
    if (m[2].toLowerCase() !== 'month') return due(addDays(today, m[2].toLowerCase() === 'week' ? n * 7 : n))
    const d = fromDay(today); return due(toDay(new Date(d.getFullYear(), d.getMonth() + n, d.getDate())))
  })
  take('due', re(`(?:by |on |due )?(next )?(${DAY_RE})`), (m) => {
    // Bare three-letter forms are often real words ("sat", "sun"), so want a hint or the full name.
    if (/^(sun|sat|wed|mon)$/i.test(m[2]) && !/^\s(by|on|due|next) /i.test(m[0])) return null
    return due(nextWeekday(today, dayIndex(m[2]), Boolean(m[1])))
  })
  take('due', re(`(?:by |on |due )?(${MONTH_RE}) (\\d{1,2})(?:st|nd|rd|th)?`), (m) => due(monthDay(today, MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), Number(m[2]))))
  take('due', re(`(?:by |on |due )?(\\d{1,2})(?:st|nd|rd|th)? (${MONTH_RE})`), (m) => due(monthDay(today, MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()), Number(m[1]))))
  take('due', re('(?:by |on |due )?(\\d{4}-\\d{2}-\\d{2})'), (m) => due(toDay(fromDay(m[1])) === m[1] ? m[1] : null))
  take('priority', re('!(urgent|high|medium|med|low|[1-4])'), (m) => { patch.priority = PRIORITY[m[1].toLowerCase()]; return 'priority' })
  take('estimate', re('~(\\d+(?:\\.\\d+)?)\\s?(h|hr|hrs|hours?|m|min|mins)'), (m) => {
    patch.estimate = m[2].toLowerCase().startsWith('m') ? Math.round((Number(m[1]) / 60) * 100) / 100 : Number(m[1])
    return 'estimate'
  })
  take('assignee', /\s@([\p{L}\p{N}._-]+)/u, (m) => {
    const q = m[1].toLowerCase()
    const who = members.find((x) => handle(x) === q) || members.find((x) => handle(x).startsWith(q)) || members.find((x) => x.email.toLowerCase().startsWith(q))
    if (!who) return null
    patch.assignee_id = who.user_id
    return 'assignee'
  })
  for (let i = 0; i < 8; i++) {
    const m = [...text.matchAll(/\s#([\p{L}\p{N}_-]+)/gu)].find((x) => {
      const q = x[1].toLowerCase().replace(/[-_]/g, ' ')
      return !ignore.includes(x[0].trim().toLowerCase()) && tags.some((t) => t.name.toLowerCase() === q)
    })
    if (!m) break
    const tag = tags.find((t) => t.name.toLowerCase() === m[1].toLowerCase().replace(/[-_]/g, ' '))
    patch.tags = [...new Set([...(patch.tags || []), tag.id])]
    tokens.push({ key: `tag-${tag.id}`, raw: m[0].trim(), label: 'tag' })
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`
  }
  if (patch.recur_unit && !patch.due_date) patch.due_date = today
  return { text: text.replace(/\s+/g, ' ').trim(), patch, tokens }
}

// Pasted text → one item per line, with bullets, numbering and checkbox markers removed.
export const splitLines = (s) => s.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•–]\s*(?:\[[ xX]\]\s*)?|\[[ xX]\]\s*|\d{1,3}[.)]\s+)/, '').trim()).filter(Boolean)
