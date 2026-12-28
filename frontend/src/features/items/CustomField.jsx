import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, useStore } from '../../lib/store'
import { fmt } from '../../lib/dates'
import { DateMenu, MenuItem, Popover, cx } from '../../ui'
import { AssigneePicker, CheckBox } from './fields'

export const formatField = (def, value) => {
  if (value === undefined || value === null || value === '') return ''
  if (def.type === 'number') { const n = Number(value).toLocaleString(); return def.config?.unit === '$' ? `$${n}` : `${n}${def.config?.unit ? ` ${def.config.unit}` : ''}` }
  if (def.type === 'date') return fmt(String(value).slice(0, 10))
  return String(value)
}

export function CustomField({ def, item, disabled, compact }) {
  const value = item.fields[def.key]
  const [draft, setDraft] = useState(value ?? '')
  useEffect(() => setDraft(value ?? ''), [value])
  const save = (v) => {
    if ((v ?? '') === (value ?? '')) return
    const fields = { ...item.fields, [def.key]: v }
    if (v === null || v === '') delete fields[def.key]
    useStore.setState((s) => ({ items: { ...s.items, [item.id]: { ...item, fields } } }))
    attempt(() => api.put(`/items/${item.id}/fields`, { key: def.key, type: def.type, value: v }))
  }
  const base = cx('flex min-h-8 w-full min-w-0 items-center rounded-md px-1.5 text-sm hover:bg-sunken disabled:pointer-events-none', compact && 'truncate')
  if (def.type === 'checkbox') return <span className="pl-1.5"><CheckBox checked={Boolean(value)} disabled={disabled} onChange={(v) => save(v || null)} label={def.label} size={17} /></span>
  if (def.type === 'person') return <AssigneePicker value={value ?? null} listId={item.list_id} onChange={save} disabled={disabled} compact={compact} />
  if (def.type === 'date') return <Popover trigger={<button type="button" disabled={disabled} className={cx(base, 'num', !value && 'text-faint')}>{formatField(def, value) || (compact ? '–' : 'Empty')}</button>}>{(close) => <DateMenu value={value ? String(value).slice(0, 10) : null} close={close} onChange={save} />}</Popover>
  if (def.type === 'status') {
    return (
      <Popover trigger={<button type="button" disabled={disabled} className={base}>{value ? <span className="truncate rounded-md bg-sunken px-1.5 py-0.5 text-xs font-semibold">{value}</span> : <span className="text-faint">{compact ? '–' : 'Empty'}</span>}</button>}>
        {(close) => <>{(def.config?.options || []).map((o) => <MenuItem key={o} selected={o === value} onClick={() => { save(o); close() }}>{o}</MenuItem>)}{value && <MenuItem onClick={() => { save(null); close() }}>Clear</MenuItem>}</>}
      </Popover>
    )
  }
  const commit = () => { if (def.type === 'number') { const n = draft === '' ? null : Number(draft); if (n === null || Number.isFinite(n)) save(n); else setDraft(value ?? '') } else save(String(draft).trim() || null) }
  return (
    <span className="flex items-center">
      {def.type === 'number' && def.config?.unit === '$' && draft !== '' && <span className="pl-1.5 text-sm text-muted">$</span>}
      <input value={draft} disabled={disabled} placeholder={compact ? '–' : 'Empty'} aria-label={def.label} inputMode={def.type === 'number' ? 'decimal' : undefined}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className={cx('h-8 w-full min-w-0 rounded-md bg-transparent px-1.5 text-sm placeholder:text-faint hover:bg-sunken focus:bg-surface focus:ring-1 focus:ring-brand', def.type === 'number' && 'num')} />
      {def.type === 'url' && /^https?:\/\//.test(String(value)) && <a href={value} target="_blank" rel="noreferrer" aria-label="Open link" className="p-1 text-muted hover:text-ink"><ExternalLink size={14} /></a>}
    </span>
  )
}

// Column footer: sums numbers, counts choices.
export function summarize(def, items) {
  const values = items.map((i) => i.fields[def.key]).filter((v) => v !== undefined && v !== null && v !== '')
  if (!values.length) return ''
  if (def.type === 'number') return formatField(def, values.reduce((a, b) => a + Number(b), 0))
  if (def.type === 'checkbox') return `${values.length}/${items.length}`
  if (def.type === 'status') { const c = {}; values.forEach((v) => { c[v] = (c[v] || 0) + 1 }); return Object.entries(c).map(([k, n]) => `${n} ${k}`).join(', ') }
  return `${values.length} filled`
}
