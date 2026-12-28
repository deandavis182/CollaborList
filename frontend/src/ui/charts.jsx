import { useLayoutEffect, useRef, useState } from 'react'
import { cx } from './index'

export function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    if (!ref.current) return undefined
    const o = new ResizeObserver(([e]) => setW(e.contentRect.width))
    o.observe(ref.current)
    return () => o.disconnect()
  }, [])
  return [ref, w]
}

// A round top value that divides into four whole-number gridlines.
export function niceMax(v) {
  if (v <= 4) return 4
  const pow = 10 ** Math.floor(Math.log10(v))
  return [1, 1.2, 1.6, 2, 2.4, 3.2, 4, 6, 8, 10, 12].map((m) => Math.round(m * pow)).find((m) => m >= v && m % 4 === 0)
}

export const Legend = ({ series }) => (
  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-muted">{series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 rounded-full" style={{ background: s.color }} />{s.label}</span>)}</div>
)

const Tip = ({ x, width, children }) => (
  <div className="pointer-events-none absolute top-0 z-10 min-w-28 rounded-lg border border-line bg-raised px-2.5 py-2 text-xs shadow-pop" style={x > width / 2 ? { right: width - x + 10 } : { left: x + 10 }}>{children}</div>
)

/** Lines over days, one axis. Hover or arrow keys show every series at that day. */
export function LineChart({ rows, series, xLabel, height = 200, area, label }) {
  const [ref, width] = useWidth()
  const [at, setAt] = useState(null)
  const pad = { l: 30, r: 10, t: 8, b: 22 }
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key]))))
  const w = Math.max(0, width - pad.l - pad.r); const h = height - pad.t - pad.b
  const x = (i) => pad.l + (rows.length > 1 ? (i / (rows.length - 1)) * w : w / 2)
  const y = (v) => pad.t + h - (v / max) * h
  const path = (k) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join('')
  const ticks = [...new Set([0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(t * (rows.length - 1))))]
  const pick = (e) => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(rows.length - 1, Math.round(((e.clientX - b.left - pad.l) / w) * (rows.length - 1))))) }
  return (
    <div ref={ref} className="relative" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={label} tabIndex={0} className="rounded outline-none focus-visible:ring-2 focus-visible:ring-brand" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
          onKeyDown={(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); setAt((v) => Math.max(0, Math.min(rows.length - 1, (v ?? rows.length - 1) + d))) } }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t}><line x1={pad.l} x2={width - pad.r} y1={y(max * t)} y2={y(max * t)} stroke="var(--c-grid)" /><text x={pad.l - 6} y={y(max * t) + 4} textAnchor="end" fontSize="11" fill="var(--c-axis)" className="num">{max * t}</text></g>)}
          {ticks.map((i, n) => <text key={i} x={x(i)} y={height - 5} fontSize="11" fill="var(--c-axis)" textAnchor={n === 0 ? 'start' : n === ticks.length - 1 ? 'end' : 'middle'}>{xLabel(rows[i])}</text>)}
          {area && <path d={`${path(series[0].key)}L${x(rows.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={series[0].color} opacity=".1" />}
          {at !== null && <line x1={x(at)} x2={x(at)} y1={pad.t} y2={pad.t + h} stroke="var(--c-axis)" strokeDasharray="3 3" />}
          {series.map((s) => <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
          {at !== null && series.map((s) => <circle key={s.key} cx={x(at)} cy={y(rows[at][s.key])} r="4.5" fill={s.color} stroke="rgb(var(--surface))" strokeWidth="2" />)}
        </svg>
      )}
      {at !== null && <Tip x={x(at)} width={width}><p className="mb-1 font-semibold">{xLabel(rows[at])}</p>{series.map((s) => <p key={s.key} className="flex items-center gap-2 text-muted"><span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} />{s.label}<span className="num ml-auto pl-3 font-semibold text-ink">{rows[at][s.key]}</span></p>)}</Tip>}
    </div>
  )
}

/** Horizontal bars with the value at the end. rows: { key, label, icon?, value, note? } */
export function Bars({ rows, color = 'var(--c1)', unit = '' }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${r.value}${unit}`} className="grid min-h-8 grid-cols-[minmax(96px,34%)_1fr] items-center gap-3 rounded-md px-1 text-sm hover:bg-sunken/60">
          <span className="flex min-w-0 items-center gap-2">{r.icon}<span className="truncate">{r.label}</span></span>
          <span className="flex min-w-0 items-center gap-2"><span className="flex h-3 min-w-0 flex-1"><span className="rounded-r" style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 3 : 0, background: r.color || color }} /></span><span className="num shrink-0 text-right font-semibold">{r.value}{unit}</span>{r.note && <span className="num w-[74px] shrink-0 text-xs text-danger-ink">{r.note}</span>}</span>
        </li>
      ))}
    </ul>
  )
}

export function Columns({ rows, height = 170, color = 'var(--c1)', label }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div role="img" aria-label={label} className="flex items-end gap-3 border-b border-line" style={{ height }}>
      {rows.map((r) => (
        <div key={r.key} title={`${r.label}: ${r.value}`} className="group flex h-full flex-1 flex-col items-center justify-end">
          <span className="num mb-1 text-sm font-semibold">{r.value}</span>
          <span className="w-full max-w-12 rounded-t transition-opacity group-hover:opacity-80" style={{ height: `${(r.value / max) * 72}%`, minHeight: r.value ? 3 : 0, background: color }} />
          <span className="-mb-6 mt-1 h-5 whitespace-nowrap text-xs text-muted">{r.label}</span>
        </div>
      ))}
    </div>
  )
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const hourLabel = (h) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)
export function HeatMap({ cells }) {
  const [tip, setTip] = useState(null)
  const get = (d, h) => cells.find((c) => c.dow === d && c.hour === h)?.count || 0
  const max = Math.max(1, ...cells.map((c) => c.count))
  // Only the hours anything happened, never fewer than a working day.
  const used = cells.map((c) => c.hour)
  const from = Math.min(8, ...used); const to = Math.max(18, ...used)
  const hrs = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const step = (n) => (n ? Math.min(5, Math.ceil((n / max) * 5)) : 0)
  return (
    <div>
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: `34px repeat(${hrs.length}, minmax(0, 1fr))` }} onPointerLeave={() => setTip(null)}>
        {DOW.map((d, i) => [
          <span key={d} className="self-center text-xs text-muted">{d}</span>,
          ...hrs.map((h) => <span key={`${d}${h}`} onPointerEnter={() => setTip(`${d} ${hourLabel(h)}m: ${get(i + 1, h)} finished`)} className="h-[19px] rounded-[3px] hover:ring-2 hover:ring-ink/40" style={{ background: `var(--seq${step(get(i + 1, h))})` }} />),
        ])}
        <span />
        {hrs.map((h, i) => <span key={h} className="num pt-1 text-2xs text-faint">{i % 3 === 0 ? hourLabel(h) : ''}</span>)}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-muted"><span aria-live="polite">{tip || 'Hover a square for the count'}</span><span className="flex items-center gap-1">Fewer{[0, 1, 2, 3, 4, 5].map((n) => <span key={n} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: `var(--seq${n})` }} />)}More</span></div>
    </div>
  )
}

export function Sparkline({ values, color = 'var(--c1)', width = 88, height = 26 }) {
  const max = Math.max(1, ...values)
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, values.length - 1)) * width).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`).join('')
  return <svg width={width} height={height} aria-hidden="true"><path d={d} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" /></svg>
}

export const DataTable = ({ cols, rows }) => (
  <div className="scroll-slim max-h-64 overflow-auto"><table className="num w-full text-left text-sm"><thead className="sticky top-0 bg-surface text-xs text-muted"><tr>{cols.map((c, i) => <th key={c} className={cx('py-1.5 pr-3 font-semibold', i && 'text-right')}>{c}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className={cx('py-1.5 pr-3', j && 'text-right')}>{c}</td>)}</tr>)}</tbody></table></div>
)
