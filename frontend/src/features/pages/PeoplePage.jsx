import { useCallback, useEffect, useState } from 'react'
import { Copy, Link2, Mail, UserPlus, X } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, openDialog, refresh, toast, useStore } from '../../lib/store'
import { ROLES } from '../../lib/constants'
import { fmt } from '../../lib/dates'
import { useCanAdmin } from '../../lib/hooks'
import { Avatar, Button, Dialog, Field, IconButton, MenuItem, MenuLine, Page, Popover, personName } from '../../ui'

export function PeoplePage() {
  const { members, online, user, wsId, role, items } = useStore()
  const admin = useCanAdmin()
  const [invites, setInvites] = useState([])
  const load = useCallback(() => (admin ? attempt(async () => setInvites(await api.get(`/workspaces/${wsId}/invites`))) : undefined), [admin, wsId])
  useEffect(() => { load() }, [load, members.length])
  const remove = (m) => openDialog('confirm', {
    title: m.user_id === user.id ? 'Leave this workspace?' : `Remove ${personName(m)}?`,
    body: m.user_id === user.id ? 'You lose access to its lists. Private lists you made here pass to the owner.' : 'They lose access straight away. Their work stays, and private lists they made here pass to the owner.',
    action: m.user_id === user.id ? 'Leave' : 'Remove', run: async () => { await api.del(`/workspaces/${wsId}/members/${m.user_id}`); if (m.user_id !== user.id) await refresh() },
  })
  const setRole = (m, r) => attempt(async () => { await api.put(`/workspaces/${wsId}/members/${m.user_id}`, { role: r }); await refresh() })
  return (
    <Page title="People" subtitle={`${members.length} ${members.length === 1 ? 'person' : 'people'} in this workspace.`} actions={admin && <Button variant="primary" icon={UserPlus} onClick={() => openDialog('invite', { onDone: load })}>Invite</Button>}>
      <ul className="card divide-y divide-line">
        {[...members].sort((a, b) => (b.user_id === user.id) - (a.user_id === user.id)).map((m) => {
          const open = Object.values(items).filter((i) => i.assignee_id === m.user_id && !i.completed).length
          const canChange = admin && m.role !== 'owner' && m.user_id !== user.id
          return (
            <li key={m.user_id} className="flex items-center gap-3 px-4 py-3"><Avatar person={m} size={36} online={online.some((o) => o.user_id === m.user_id)} />
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{personName(m)}{m.user_id === user.id && <span className="font-normal text-faint"> (you)</span>}</p><p className="truncate text-sm text-muted">{m.email}</p></div>
              <span className="num hidden text-sm text-muted sm:block">{open} open</span>
              <Popover align="end" className="w-72" trigger={<Button size="sm" variant="ghost" disabled={!canChange && !(m.user_id === user.id && role !== 'owner')}>{ROLES[m.role].label}</Button>}>
                {(close) => <>{canChange && ['admin', 'member', 'guest'].map((r) => <button key={r} type="button" aria-pressed={m.role === r} onClick={() => { setRole(m, r); close() }} className="block w-full rounded-lg px-2.5 py-2 hover:bg-sunken"><span className="text-sm font-semibold">{ROLES[r].label}{m.role === r && ' (current)'}</span><span className="block text-xs text-muted">{ROLES[r].hint}</span></button>)}
                  {(role === 'owner' && canChange) && <><MenuLine /><MenuItem danger icon={X} onClick={() => { close(); remove(m) }}>Remove from workspace</MenuItem></>}
                  {m.user_id === user.id && <MenuItem danger icon={X} onClick={() => { close(); remove(m) }}>Leave workspace</MenuItem>}</>}
              </Popover></li>
          )
        })}
      </ul>
      {invites.length > 0 && <><h2 className="label mb-2 mt-7">Open invites</h2><ul className="card divide-y divide-line text-sm">{invites.map((i) => <li key={i.id} className="flex items-center gap-3 px-4 py-2.5">{i.email ? <Mail size={16} className="text-faint" /> : <Link2 size={16} className="text-faint" />}<span className="min-w-0 flex-1 truncate">{i.email || `Link for anyone${i.uses ? `, used ${i.uses} time${i.uses === 1 ? '' : 's'}` : ''}`}</span><span className="text-muted">{ROLES[i.role].label}</span><span className="num text-xs text-faint">until {fmt(i.expires_at.slice(0, 10))}</span><IconButton label="Cancel invite" icon={X} size={15} onClick={() => attempt(async () => { await api.del(`/invites/${i.id}`); load() })} /></li>)}</ul></>}
    </Page>
  )
}

export function InviteDialog({ onClose, onDone }) {
  const { wsId, workspace } = useStore()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('member')
  const [link, setLink] = useState(null)
  const [busy, setBusy] = useState(false)
  const make = async (e) => {
    e.preventDefault(); setBusy(true)
    const r = await attempt(() => api.post(`/workspaces/${wsId}/invites`, { email: email.trim() || undefined, role }))
    setBusy(false)
    if (r) { setLink(`${window.location.origin}/join/${r.token}`); onDone?.() }
  }
  const copy = () => navigator.clipboard.writeText(link).then(() => toast('Link copied'), () => toast('Select the link and copy it', { kind: 'error' }))
  if (link) {
    return (
      <Dialog title="Send them this link" description={`${email.trim() ? `Only ${email.trim()} can use it` : 'Anyone with it can join'}, for the next 14 days. It is shown once, so copy it now.`} onClose={onClose}>
        <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} className="field num text-sm" />
        <div className="mt-4 flex justify-end gap-2">{navigator.share && <Button onClick={() => navigator.share({ title: 'CollaborList', text: `Join ${workspace.name} on CollaborList`, url: link }).catch(() => {})}>Share</Button>}<Button variant="primary" icon={Copy} onClick={copy}>Copy link</Button></div>
      </Dialog>
    )
  }
  return (
    <Dialog title={`Invite to ${workspace.name}`} onClose={onClose}>
      <form onSubmit={make} className="space-y-4">
        <Field label="Email (optional)" hint="Leave empty for a link anyone can use. CollaborList does not send email; you send the link."><input type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className="field" placeholder="name@example.com" /></Field>
        <fieldset><legend className="label mb-1.5">They can</legend><div className="space-y-1.5">{['member', 'admin', 'guest'].map((r) => <label key={r} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-brand has-[:checked]:bg-brand-soft/50"><input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} className="mt-1 accent-[rgb(var(--brand))]" /><span><span className="block text-sm font-semibold">{ROLES[r].label}</span><span className="block text-sm text-muted">{ROLES[r].hint}</span></span></label>)}</div></fieldset>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>Create link</Button></div>
      </form>
    </Dialog>
  )
}
