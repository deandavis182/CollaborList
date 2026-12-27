// Dates travel as 'YYYY-MM-DD' strings and mean a calendar day where the user is.
// They compare correctly as strings; only convert to Date for arithmetic or display.
const pad = (n) => String(n).padStart(2, '0')
export const toDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fromDay = (s) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)))
export const today = () => toDay(new Date())
export const addDays = (s, n) => { const d = fromDay(s); d.setDate(d.getDate() + n); return toDay(d) }
export const diffDays = (a, b) => Math.round((fromDay(a) - fromDay(b)) / 864e5) // a - b
export const startOfWeek = (s) => { const d = fromDay(s); return addDays(s, -((d.getDay() + 6) % 7)) } // Monday
export const isWeekend = (s) => [0, 6].includes(fromDay(s).getDay())

export const fmt = (s, opts = { month: 'short', day: 'numeric' }) => fromDay(s).toLocaleDateString(undefined, opts)

// "Today", "Tomorrow", "Fri", "Mar 14"; the year only when it could be mistaken.
export function dueLabel(s, now = today()) {
  const n = diffDays(s, now)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  if (n > 1 && n < 7) return fmt(s, { weekday: 'short' })
  return fmt(s, Math.abs(n) < 300 ? undefined : { month: 'short', day: 'numeric', year: 'numeric' })
}

export function ago(iso, now = Date.now()) {
  const m = Math.floor((now - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  if (m < 1440) return `${Math.floor(m / 60)}h ago`
  if (m < 10080) return `${Math.floor(m / 1440)}d ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
export const hours = (h) => `${Math.round(h * 10) / 10}h`
export const minutesLabel = (m) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`)
