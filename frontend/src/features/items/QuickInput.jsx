import { useMemo, useRef, useState } from 'react'
import { CalendarDays, Clock, CornerDownLeft, Flag, Plus, Repeat, Tag, UserRound, X } from 'lucide-react'
import { addMany, createItem, useStore } from '../../lib/store'
import { parseQuick, splitLines } from '../../lib/parse'
import { priorityLabel, repeatLabel } from '../../lib/constants'
import { dueLabel, hours } from '../../lib/dates'
import { cx, personName } from '../../ui'
import { peopleFor } from './fields'

// Reads dates, people, tags, priority and estimates out of what is typed, and shows what it understood.
export function useQuickParse(value, listId, smart = true) {
  const members = useStore((s) => s.members)
  const tags = useStore((s) => s.tags)
  const list = useStore((s) => s.lists[listId])
  const [ignore, setIgnore] = useState([])
  const people = useMemo(() => peopleFor(list, members), [list, members])
  const parsed = useMemo(() => (smart ? parseQuick(value, { members: people, tags, ignore }) : { text: value.trim(), patch: {}, tokens: [] }), [value, people, tags, ignore, smart])
  return { ...parsed, people, tags, ignoreToken: (raw) => setIgnore((x) => [...x, raw.toLowerCase()]), reset: () => setIgnore([]) }
}

const ICONS = { due: CalendarDays, repeat: Repeat, priority: Flag, estimate: Clock, assignee: UserRound }
export function ParsedChips({ parsed, className }) {
  const { tokens, patch, people, tags, ignoreToken } = parsed
  if (!tokens.length) return null
  const label = (t) => {
    if (t.key === 'due') return dueLabel(patch.due_date)
    if (t.key === 'repeat') return repeatLabel(patch.recur_unit, patch.recur_interval)
    if (t.key === 'priority') return priorityLabel(patch.priority)
    if (t.key === 'estimate') return hours(patch.estimate)
    if (t.key === 'assignee') return personName(people.find((p) => p.user_id === patch.assignee_id))
    return tags.find((x) => `tag-${x.id}` === t.key)?.name
  }
  return (
    <div className={cx('flex flex-wrap gap-1.5', className)}>
      {tokens.map((t) => {
        const Icon = ICONS[t.key] || Tag
        return (
          <span key={t.key} className="inline-flex h-7 animate-fade items-center gap-1.5 rounded-full bg-brand-soft pl-2.5 pr-1 text-xs font-semibold text-brand-ink">
            <Icon size={13} aria-hidden="true" />{label(t)}
            <button type="button" aria-label={`Keep “${t.raw}” as text`} title={`Keep “${t.raw}” as text`} onClick={() => ignoreToken(t.raw)} className="grid h-5 w-5 place-items-center rounded-full hover:bg-brand/15"><X size={12} /></button>
          </span>
        )
      })}
    </div>
  )
}

export function QuickInput({ listId, defaults = {}, smart = true, placeholder = 'Add an item', autoFocus, onDone, className, big }) {
  const [value, setValue] = useState('')
  const parsed = useQuickParse(value, listId, smart)
  const input = useRef(null)
  const submit = () => {
    if (!parsed.text) return
    createItem(listId, { ...defaults, ...parsed.patch, text: parsed.text })
    setValue(''); parsed.reset()
    input.current?.focus()
  }
  return (
    <div className={className}>
      <div className={cx('flex items-center gap-2.5', big ? 'h-12' : 'h-10')}>
        <Plus size={18} className="shrink-0 text-faint" aria-hidden="true" />
        <input ref={input} autoFocus={autoFocus} value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterKeyHint="enter" maxLength={1000}
          className="min-w-0 flex-1 bg-transparent placeholder:text-faint"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } if (e.key === 'Escape') { e.stopPropagation(); setValue(''); onDone?.() } }}
          onBlur={() => { if (!value) onDone?.() }}
          onPaste={(e) => {
            const lines = splitLines(e.clipboardData.getData('text'))
            if (lines.length < 2) return
            e.preventDefault()
            addMany(listId, lines.slice(0, 200).map((text) => ({ ...defaults, text: text.slice(0, 1000) })))
          }} />
        {value && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={submit} aria-label="Add" className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-brand-on"><CornerDownLeft size={16} /></button>}
      </div>
      <ParsedChips parsed={parsed} className="pb-2 pl-7" />
    </div>
  )
}
