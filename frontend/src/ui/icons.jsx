import { STATUSES, priorityLabel } from '../lib/constants'

// Status is always shape + colour: hollow, part-filled, dotted centre, barred, ticked.
const STATUS_TONE = { 'To do': 'text-faint', Doing: 'text-info', 'In review': 'text-violet', Blocked: 'text-danger', Done: 'text-brand' }
export const STATUS_COLOR = { 'To do': 'rgb(var(--faint))', Doing: 'rgb(var(--info))', 'In review': 'rgb(var(--violet))', Blocked: 'rgb(var(--danger))', Done: 'rgb(var(--brand))' }

export function StatusIcon({ status, size = 16, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={`shrink-0 ${STATUS_TONE[status]} ${className}`} aria-hidden="true">
      {status === 'Done'
        ? <><circle cx="8" cy="8" r="7" fill="currentColor" /><path d="M4.8 8.3l2.2 2.2 4.3-4.6" fill="none" stroke="rgb(var(--surface))" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></>
        : <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.6" />}
      {status === 'Doing' && <path d="M8 4.2a3.8 3.8 0 010 7.6z" fill="currentColor" />}
      {status === 'In review' && <circle cx="8" cy="8" r="3" fill="currentColor" />}
      {status === 'Blocked' && <path d="M5 8h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  )
}

export function PriorityIcon({ value, size = 16 }) {
  if (value === 4) {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" className="shrink-0 text-danger" role="img" aria-label="Urgent">
        <rect x="1.5" y="1.5" width="13" height="13" rx="3.5" fill="currentColor" /><path d="M8 4.5v4.2M8 11.2v.1" stroke="rgb(var(--surface))" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={`shrink-0 ${value === 3 ? 'text-sun' : value ? 'text-muted' : 'text-faint'}`} role="img" aria-label={priorityLabel(value)}>
      {value === 0
        ? <path d="M3 8h2M7 8h2M11 8h2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        : [0, 1, 2].map((i) => <rect key={i} x={2 + i * 4.3} y={10 - i * 3.5} width="3" height={4 + i * 3.5} rx="1" fill="currentColor" opacity={i < value ? 1 : 0.25} />)}
    </svg>
  )
}

// Two overlapping cards and a tick: the original CollaborList mark, redrawn.
export function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect x="3" y="3" width="19" height="19" rx="5.5" fill="#f2a600" transform="rotate(-6 12 12)" />
      <rect x="9" y="9" width="20" height="20" rx="6" fill="#1b8a6d" />
      <path d="M14.2 19.2l3.4 3.4 6.4-7" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Ring({ value, size = 36, stroke = 4, color = 'rgb(var(--brand))', children }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--sunken))" strokeWidth={stroke} />
        {value > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value))} style={{ transition: 'stroke-dashoffset .5s ease' }} />}
      </svg>
      <span className="num absolute inset-0 grid place-items-center text-2xs font-semibold">{children}</span>
    </span>
  )
}
export const statusOrder = (s) => STATUSES.indexOf(s)
