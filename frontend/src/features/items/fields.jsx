import { CalendarDays, CircleUserRound, Repeat, Tag } from 'lucide-react'
import { useStore, attempt, putEntity } from '../../lib/store'
import { api } from '../../lib/api'
import { PALETTE, PRIORITIES, STATUSES, colorFor, priorityLabel } from '../../lib/constants'
import { dueLabel, today } from '../../lib/dates'
import { Avatar, DateMenu, Picker, Popover, PriorityIcon, StatusIcon, cx, personName } from '../../ui'

// People who can open a list: workspace members, unless it is private or comes from elsewhere.
export function peopleFor(list, members) {
  if (!list) return members
  const shared = list.shares.map((s) => members.find((m) => m.user_id === s.user_id) || s)
  if (list.visibility === 'private' || list.external) {
    const owner = members.find((m) => m.user_id === list.owner_id)
    return [...(owner ? [owner] : []), ...shared.filter((s) => s.user_id !== list.owner_id)]
  }
  return [...members, ...shared.filter((s) => !members.some((m) => m.user_id === s.user_id))]
}

const cell = 'flex min-h-8 max-w-full items-center gap-1.5 rounded-md px-1.5 text-sm hover:bg-sunken disabled:pointer-events-none'

export function StatusPicker({ value, onChange, disabled, compact, className }) {
  return (
    <Popover trigger={<button type="button" disabled={disabled} aria-label={`Status: ${value}`} className={cx(cell, className)}><StatusIcon status={value} />{!compact && <span className="truncate">{value}</span>}</button>}>
      {(close) => <Picker close={close} value={value} onChange={onChange} options={STATUSES.map((s) => ({ value: s, label: s, icon: <StatusIcon status={s} /> }))} />}
    </Popover>
  )
}
export function PriorityPicker({ value, onChange, disabled, compact, className }) {
  return (
    <Popover trigger={<button type="button" disabled={disabled} aria-label={`Priority: ${priorityLabel(value)}`} className={cx(cell, className)}><PriorityIcon value={value} />{!compact && <span className={value ? '' : 'text-faint'}>{priorityLabel(value)}</span>}</button>}>
      {(close) => <Picker close={close} value={value} onChange={onChange} options={PRIORITIES.map((p) => ({ ...p, icon: <PriorityIcon value={p.value} /> }))} />}
    </Popover>
  )
}
export function AssigneePicker({ value, onChange, listId, disabled, compact, size = 22, className, align }) {
  const members = useStore((s) => s.members)
  const list = useStore((s) => s.lists[listId])
  const online = useStore((s) => s.online)
  const me = useStore((s) => s.user?.id)
  const people = peopleFor(list, members)
  const who = people.find((m) => m.user_id === value) || members.find((m) => m.user_id === value)
  const options = [{ value: null, label: 'Unassigned', icon: <Avatar size={20} /> },
    ...[...people].sort((a, b) => (b.user_id === me) - (a.user_id === me)).map((m) => ({ value: m.user_id, label: m.user_id === me ? `${personName(m)} (you)` : personName(m), icon: <Avatar person={m} size={20} online={online.some((o) => o.user_id === m.user_id)} /> }))]
  return (
    <Popover align={align} trigger={(
      <button type="button" disabled={disabled} aria-label={who ? `Assigned to ${personName(who)}` : 'Unassigned'} className={cx(cell, className)}>
        {who ? <Avatar person={who} size={size} /> : <CircleUserRound size={size - 3} strokeWidth={1.5} className="text-faint" aria-hidden="true" />}
        {!compact && <span className={cx('truncate', !who && 'text-faint')}>{who ? personName(who) : 'Assign'}</span>}
      </button>
    )}>
      {(close) => <Picker close={close} value={value ?? null} onChange={onChange} options={options} placeholder="Find a person" />}
    </Popover>
  )
}

export const dueTone = (due, completed, now = today()) => (completed || !due ? 'text-muted' : due < now ? 'text-danger-ink' : due === now ? 'text-sun-ink' : 'text-muted')
export function DueText({ item, className }) {
  if (!item.due_date) return null
  const late = !item.completed && item.due_date < today()
  return (
    <span className={cx('num inline-flex items-center gap-1 whitespace-nowrap text-sm', dueTone(item.due_date, item.completed), className)}>
      {item.recur_unit ? <Repeat size={13} aria-label="Repeats" /> : <CalendarDays size={13} aria-hidden="true" />}{dueLabel(item.due_date)}{late && <span className="sr-only">(overdue)</span>}
    </span>
  )
}
export function DuePicker({ item, onChange, disabled, compact, className, align }) {
  return (
    <Popover align={align} trigger={(
      <button type="button" disabled={disabled} aria-label={item.due_date ? `Due ${dueLabel(item.due_date)}` : 'Set due date'} className={cx(cell, className)}>
        {item.due_date ? <DueText item={item} /> : <><CalendarDays size={15} strokeWidth={1.6} className="text-faint" aria-hidden="true" />{!compact && <span className="text-faint">Due date</span>}</>}
      </button>
    )}>
      {(close) => <DateMenu value={item.due_date} close={close} onChange={onChange} />}
    </Popover>
  )
}

export function TagChip({ tag, onRemove }) {
  const color = tag.color || colorFor(tag.name)
  return (
    <span className="inline-flex h-[22px] max-w-36 items-center gap-1.5 rounded-full border border-line bg-surface px-2 text-xs font-medium text-muted">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} /><span className="truncate">{tag.name}</span>
      {onRemove && <button type="button" aria-label={`Remove tag ${tag.name}`} onClick={onRemove} className="-mr-1 grid h-4 w-4 place-items-center rounded-full text-faint hover:text-ink">×</button>}
    </span>
  )
}
export function TagPicker({ value, onChange, trigger, disabled }) {
  const tags = useStore((s) => s.tags)
  const wsId = useStore((s) => s.wsId)
  const create = (name) => attempt(async () => {
    const tag = await api.post(`/workspaces/${wsId}/tags`, { name, color: PALETTE[tags.length % PALETTE.length] })
    putEntity({ type: 'tags', upsert: tag })
    onChange([...value, tag.id])
  })
  return (
    <Popover trigger={trigger || <button type="button" disabled={disabled} className={cx(cell, 'text-faint')}><Tag size={14} aria-hidden="true" />Add tag</button>}>
      <Picker multi value={value} onChange={onChange} onCreate={create} placeholder="Find or create a tag"
        options={tags.map((t) => ({ value: t.id, label: t.name, icon: <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color || colorFor(t.name) }} /> }))} empty="No tags yet. Type a name to make one." />
    </Popover>
  )
}

export function CheckBox({ checked, onChange, disabled, label, size = 20 }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} disabled={disabled} onClick={(e) => { e.stopPropagation(); onChange(!checked) }}
      // The hit area is larger than the box, for thumbs.
      className="group/check -m-2 grid shrink-0 place-items-center p-2 disabled:opacity-60">
      <span className={cx('grid place-items-center rounded-[7px] border-[1.8px] transition-colors', checked ? 'border-brand bg-brand' : 'border-faint/70 bg-surface group-hover/check:border-brand group-hover/check:bg-brand-soft')} style={{ width: size, height: size }}>
        {checked && <svg width={size * 0.68} height={size * 0.68} viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.5l3 3 6-6.6" fill="none" stroke="rgb(var(--brand-on))" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="18" className="animate-tick" /></svg>}
      </span>
    </button>
  )
}
