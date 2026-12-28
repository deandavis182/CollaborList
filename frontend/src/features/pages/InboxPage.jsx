import { useState } from 'react'
import { AlarmClock, AtSign, BellOff, CalendarClock, CheckCheck, LockOpen, MessageSquare, UserPlus, UserRound, Zap } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { attempt, markRead, openItem, updateItem, upsertItems, useStore } from '../../lib/store'
import { ago, addDays, today } from '../../lib/dates'
import { Avatar, Button, Empty, IconButton, Page, Segmented, cx, personName } from '../../ui'

const KINDS = {
  assigned: [UserRound, (n, who) => `${who} assigned this to you`], mentioned: [AtSign, (n, who) => `${who} mentioned you`], commented: [MessageSquare, (n, who) => `${who} commented`],
  due: [AlarmClock, () => 'Due soon'], overdue: [CalendarClock, () => 'Now overdue'], unblocked: [LockOpen, () => 'Ready to start: nothing is holding it up'],
  automation: [Zap, (n) => (n.item_text ? 'Automation' : 'An automation ran')], joined: [UserPlus, (n, who) => `${who} joined the workspace`],
}

export function InboxPage() {
  const { notifications, members, items, wsId, workspaces } = useStore()
  const [tab, setTab] = useState('unread')
  const navigate = useNavigate()
  const unread = notifications.filter((n) => !n.read_at)
  const rows = tab === 'unread' ? unread : notifications
  const open = async (n) => {
    if (!n.read_at) markRead([n.id])
    if (!n.item_id) return
    if (n.workspace_id !== wsId && workspaces.some((w) => w.id === n.workspace_id)) { navigate(`/w/${n.workspace_id}/l/${n.list_id}?item=${n.item_id}`); return }
    if (!items[n.item_id]) { const d = await attempt(() => api.get(`/items/${n.item_id}`)); if (d) upsertItems([d.item]) }
    openItem(n.item_id)
  }
  return (
    <Page title="Inbox" subtitle="Assignments, mentions, replies and due dates that involve you."
      actions={<><Segmented label="Show" value={tab} onChange={setTab} options={[{ value: 'unread', label: `Unread${unread.length ? ` ${unread.length}` : ''}` }, { value: 'all', label: 'All' }]} />{unread.length > 0 && <Button icon={CheckCheck} onClick={() => markRead()}>Mark all read</Button>}</>}>
      {rows.length ? (
        <ul className="card overflow-hidden">
          {rows.map((n) => {
            const [Icon, say] = KINDS[n.kind] || [Zap, () => 'Update']
            // People from my other workspaces are not in this one's member list.
            const who = members.find((m) => m.user_id === n.actor_id) || (n.actor_id && { name: n.actor_name, email: n.actor_email, avatar_color: n.actor_color })
            const item = items[n.item_id]
            return (
              <li key={n.id} className={cx('group flex items-start gap-3 border-b border-line px-4 py-3 last:border-0', !n.read_at && 'bg-brand-soft/35')}>
                <span className="relative mt-0.5">{who ? <Avatar person={who} size={32} /> : <span className="grid h-8 w-8 place-items-center rounded-full bg-sunken text-muted"><Icon size={16} /></span>}
                  {who && <span className="absolute -bottom-1 -right-1 grid h-[18px] w-[18px] place-items-center rounded-full border border-line bg-surface text-muted"><Icon size={11} /></span>}</span>
                <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 rounded">
                  <span className="block text-sm text-muted">{say(n, who ? personName(who) : 'Someone')}<span className="ml-2 text-xs text-faint">{ago(n.created_at)}{n.workspace_id !== wsId && `, in ${workspaces.find((w) => w.id === n.workspace_id)?.name || 'another workspace'}`}</span></span>
                  {n.item_text && <span className="block truncate font-medium">{n.item_text}</span>}{n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{n.body}</span>}
                </button>
                {item && !item.completed && (n.kind === 'due' || n.kind === 'overdue') && <span className="hidden gap-1.5 sm:flex"><Button size="sm" onClick={() => { updateItem(item.id, { completed: true }); markRead([n.id]) }}>Done</Button><Button size="sm" variant="ghost" onClick={() => { updateItem(item.id, { due_date: addDays(today(), 1) }); markRead([n.id]) }}>Tomorrow</Button></span>}
                {!n.read_at ? <IconButton label="Mark as read" onClick={() => markRead([n.id])}><span className="h-2 w-2 rounded-full bg-brand" /></IconButton> : <button type="button" onClick={() => markRead([n.id], false)} className="rounded-md px-2 py-2 text-xs font-semibold text-faint opacity-0 hover:text-ink focus:opacity-100 group-hover:opacity-100">Mark unread</button>}
              </li>
            )
          })}
        </ul>
      ) : <Empty icon={BellOff} title={tab === 'unread' ? 'All caught up' : 'Nothing here yet'}>You will see it here when someone assigns you something, mentions you or replies.</Empty>}
    </Page>
  )
}
