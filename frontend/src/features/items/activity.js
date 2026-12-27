import { priorityLabel } from '../../lib/constants'
import { fmt } from '../../lib/dates'
import { personName } from '../../ui'

// "moved it to Backlog", "set priority to High"… Reads after a person's name.
export function describeActivity({ verb, meta = {} }, { members, lists }, it = 'this') {
  const person = (id) => personName(members.find((m) => m.user_id === Number(id)))
  const via = meta.via ? ` (automation: ${meta.via})` : ''
  const text = {
    created: () => (meta.count > 1 ? `added ${meta.count} items` : `added ${it}`),
    completed: () => `finished ${it}`,
    reopened: () => `reopened ${it}`,
    status_changed: () => `moved ${it} to ${meta.to}`,
    assigned: () => `assigned ${it} to ${person(meta.assigneeId)}`,
    unassigned: () => `unassigned ${it}`,
    due_changed: () => (meta.to ? `set ${it} due ${fmt(meta.to)}` : `cleared the due date on ${it}`),
    priority_changed: () => (meta.to ? `set ${it} to ${priorityLabel(meta.to).toLowerCase()} priority` : `cleared the priority on ${it}`),
    moved: () => `moved ${it}${lists[meta.fromListId] ? ` out of ${lists[meta.fromListId].name}` : ' from another list'}`,
    renamed: () => `renamed ${it} from “${meta.from}”`,
    deleted: () => `deleted ${it}`,
    restored: () => `restored ${it}`,
    commented: () => `commented on ${it}`,
    mentioned: () => `mentioned ${meta.mentionedUserId ? person(meta.mentionedUserId) : 'someone'} on ${it}`,
  }[verb]
  return (text ? text() : `updated ${it}`) + via
}
