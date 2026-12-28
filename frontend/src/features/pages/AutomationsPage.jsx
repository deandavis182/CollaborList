import { useState } from 'react'
import { ArrowDown, Pencil, Plus, Trash2, TriangleAlert, X, Zap } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, openDialog, putEntity, useStore } from '../../lib/store'
import { PRIORITIES, STATUSES, canAdmin, priorityLabel } from '../../lib/constants'
import { ago } from '../../lib/dates'
import { useCanWrite } from '../../lib/hooks'
import { Button, Dialog, Empty, Field, IconButton, Page, Switch, personName } from '../../ui'

const TRIGGERS = { item_created: 'An item is added', item_completed: 'An item is finished', status_changed: 'Status changes to', priority_changed: 'Priority changes to', item_assigned: 'An item is assigned to', item_overdue: 'An item becomes overdue' }
const ACTIONS = { set_status: 'Set the status to', set_priority: 'Set the priority to', assign: 'Assign it to', set_due: 'Set it due in', add_tag: 'Add the tag', move_to_list: 'Move it to', add_subtasks: 'Add these subtasks', comment: 'Post the comment', notify: 'Notify' }

function useNames() {
  const { members, lists, tags, projects } = useStore()
  return {
    person: (id) => personName(members.find((m) => m.user_id === Number(id))), list: (id) => lists[id]?.name || 'a deleted list',
    tag: (id) => tags.find((t) => t.id === id)?.name || 'a deleted tag', project: (id) => projects.find((p) => p.id === id)?.name,
  }
}
export function describeRule(a, n) {
  const t = a.trigger
  const when = { item_created: 'an item is added', item_completed: 'an item is finished', item_overdue: 'an item becomes overdue', status_changed: t.to ? `status changes to ${t.to}` : 'status changes', priority_changed: t.to !== undefined ? `priority changes to ${priorityLabel(Number(t.to))}` : 'priority changes', item_assigned: t.to ? `an item is assigned to ${n.person(t.to)}` : 'an item is assigned' }[t.type]
  const does = a.actions.map(({ type, value: v }) => ({ set_status: () => `set status to ${v}`, set_priority: () => `set priority to ${priorityLabel(v)}`, assign: () => `assign ${n.person(v)}`, set_due: () => (v === 0 ? 'set it due that day' : `set it due in ${v} day${v === 1 ? '' : 's'}`), add_tag: () => `tag it ${n.tag(v)}`, move_to_list: () => `move it to ${n.list(v)}`, add_subtasks: () => `add ${v.length} subtask${v.length === 1 ? '' : 's'}`, comment: () => 'post a comment', notify: () => `notify ${n.person(v)}` }[type]()))
  return { when, then: does.length > 1 ? `${does.slice(0, -1).join(', ')} and ${does[does.length - 1]}` : does[0] }
}

export function AutomationsPage() {
  const { automations, user, role } = useStore()
  const names = useNames()
  const write = useCanWrite()
  const recipes = [
    { name: 'Finish what is urgent first', trigger: { type: 'priority_changed', to: 4 }, actions: [{ type: 'set_due', value: 1 }, { type: 'set_status', value: 'Doing' }], blurb: 'Urgent items start straight away and are due tomorrow.' },
    { name: 'Raise overdue work', trigger: { type: 'item_overdue' }, actions: [{ type: 'set_priority', value: 3 }, { type: 'notify', value: user.id }], blurb: 'Late items go to high priority and you hear about it.' },
    { name: 'Review checklist', trigger: { type: 'status_changed', to: 'In review' }, actions: [{ type: 'add_subtasks', value: ['Check the details', 'Get sign-off'] }], blurb: 'Every review starts with the same steps.' },
  ]
  return (
    <Page title="Automations" subtitle="Rules that do the routine steps for you. Each one runs with its author’s permissions." actions={write && automations.length > 0 && <Button variant="primary" icon={Plus} onClick={() => openDialog('automation')}>New automation</Button>}>
      {automations.length > 0 && (
        <ul className="card mb-8 divide-y divide-line">
          {automations.map((a) => {
            const d = describeRule(a, names); const author = a.created_by === user.id
            const scope = a.list_id ? names.list(a.list_id) : a.project_id ? names.project(a.project_id) : 'Whole workspace'
            return (
              <li key={a.id} className="flex items-start gap-3.5 px-4 py-3.5">
                <Switch label={`${a.name} is ${a.enabled ? 'on' : 'off'}`} checked={a.enabled} disabled={!(author || (canAdmin(role) && a.enabled))} onChange={(enabled) => attempt(async () => putEntity({ type: 'automations', upsert: await api.put(`/automations/${a.id}`, { enabled }) }))} />
                <div className="min-w-0 flex-1"><p className="font-semibold">{a.name}</p><p className="text-sm text-muted">When <b className="font-semibold text-ink">{d.when}</b>, {d.then}.</p>
                  <p className="mt-1 text-xs text-faint">{scope}. By {names.person(a.created_by)}. {a.run_count ? `Ran ${a.run_count} time${a.run_count === 1 ? '' : 's'}, last ${ago(a.last_run_at)}` : 'Has not run yet'}.</p>
                  {a.last_error && <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-danger-ink"><TriangleAlert size={13} />Last run failed: {a.last_error}</p>}</div>
                {author && <IconButton label="Edit" icon={Pencil} size={16} onClick={() => openDialog('automation', { rule: a })} />}
                {(author || canAdmin(role)) && <IconButton label="Delete" icon={Trash2} size={16} onClick={() => openDialog('confirm', { title: `Delete “${a.name}”?`, body: 'Changes it already made stay as they are.', action: 'Delete automation', run: async () => { await api.del(`/automations/${a.id}`); putEntity({ type: 'automations', remove: a.id }) } })} />}
              </li>
            )
          })}
        </ul>
      )}
      {!automations.length && <Empty icon={Zap} title="Let the routine run itself" action={write && <Button variant="primary" icon={Plus} onClick={() => openDialog('automation')}>New automation</Button>}>“When something moves to review, assign it to me and add the checklist.”</Empty>}
      {write && <><h2 className="label mb-2">Ready-made</h2><div className="grid gap-3 sm:grid-cols-3">{recipes.map((r) => <button key={r.name} type="button" onClick={() => openDialog('automation', { rule: r })} className="card p-4 hover:shadow-pop"><span className="block font-semibold">{r.name}</span><span className="mt-1 block text-sm text-muted">{r.blurb}</span></button>)}</div></>}
    </Page>
  )
}

const FIRST = { set_status: 'Doing', set_priority: 3, set_due: 1, add_subtasks: [''], comment: '' }
export function AutomationDialog({ rule, onClose }) {
  const { members, lists, tags, projects, wsId, user } = useStore()
  const [name, setName] = useState(rule?.name || '')
  const [trigger, setTrigger] = useState(rule?.trigger || { type: 'status_changed', to: 'In review' })
  const [actions, setActions] = useState(rule?.actions || [{ type: 'assign', value: user.id }])
  const [scope, setScope] = useState(rule?.list_id ? `l${rule.list_id}` : rule?.project_id ? `p${rule.project_id}` : '')
  const editable = Object.values(lists).filter((l) => l.can_edit && !l.external && !l.archived)
  const people = <>{members.map((m) => <option key={m.user_id} value={m.user_id}>{personName(m)}</option>)}</>
  const first = (type) => FIRST[type] ?? { assign: user.id, notify: user.id, add_tag: tags[0]?.id, move_to_list: editable[0]?.id }[type]
  const setAction = (i, a) => setActions(actions.map((x, n) => (n === i ? a : x)))
  const save = (e) => {
    e.preventDefault()
    const clean = { name: name.trim() || TRIGGERS[trigger.type], trigger, actions: actions.map((a) => (a.type === 'add_subtasks' ? { ...a, value: a.value.filter((s) => s.trim()) } : a)), project_id: scope[0] === 'p' ? Number(scope.slice(1)) : null, list_id: scope[0] === 'l' ? Number(scope.slice(1)) : null }
    attempt(async () => { putEntity({ type: 'automations', upsert: rule?.id ? await api.put(`/automations/${rule.id}`, clean) : await api.post(`/workspaces/${wsId}/automations`, clean) }); onClose() })
  }
  const value = (a, i) => {
    const on = (v) => setAction(i, { ...a, value: v })
    const num = (e) => on(Number(e.target.value))
    switch (a.type) {
      case 'set_status': return <select aria-label="Status" value={a.value} onChange={(e) => on(e.target.value)} className="field">{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      case 'set_priority': return <select aria-label="Priority" value={a.value} onChange={num} className="field">{PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
      case 'assign': case 'notify': return <select aria-label="Person" value={a.value} onChange={num} className="field">{people}</select>
      case 'add_tag': return <select aria-label="Tag" value={a.value} onChange={num} className="field">{tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      case 'move_to_list': return <select aria-label="List" value={a.value} onChange={num} className="field">{editable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      case 'set_due': return <span className="flex items-center gap-2"><input aria-label="Days" type="number" min="0" max="365" required value={a.value} onChange={num} className="field !w-24" /><span className="text-sm text-muted">days</span></span>
      case 'comment': return <input aria-label="Comment" required value={a.value} onChange={(e) => on(e.target.value)} maxLength={1000} className="field" />
      default: return <textarea aria-label="Subtasks, one per line" required rows={3} value={a.value.join('\n')} onChange={(e) => on(e.target.value.split('\n'))} placeholder="One per line" className="field text-sm" />
    }
  }
  return (
    <Dialog title={rule?.id ? 'Edit automation' : 'New automation'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={TRIGGERS[trigger.type]} className="field" /></Field>
        <Field label="Watch"><select value={scope} onChange={(e) => setScope(e.target.value)} className="field"><option value="">Every list in the workspace</option>{projects.filter((p) => !p.archived).map((p) => <optgroup key={p.id} label={p.name}><option value={`p${p.id}`}>All of {p.name}</option>{editable.filter((l) => l.project_id === p.id).map((l) => <option key={l.id} value={`l${l.id}`}>{l.name}</option>)}</optgroup>)}</select></Field>
        <div className="rounded-xl border border-line bg-canvas/50 p-4">
          <p className="label mb-2">When</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <select aria-label="When" value={trigger.type} onChange={(e) => { const type = e.target.value; setTrigger({ type, ...(type === 'status_changed' ? { to: 'Done' } : type === 'priority_changed' ? { to: 4 } : {}) }) }} className="field">{Object.entries(TRIGGERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {trigger.type === 'status_changed' && <select aria-label="Status" value={trigger.to ?? ''} onChange={(e) => setTrigger({ ...trigger, to: e.target.value })} className="field">{STATUSES.map((s) => <option key={s}>{s}</option>)}<option value="">anything</option></select>}
            {trigger.type === 'priority_changed' && <select aria-label="Priority" value={trigger.to ?? ''} onChange={(e) => setTrigger({ ...trigger, to: e.target.value === '' ? '' : Number(e.target.value) })} className="field">{PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}<option value="">anything</option></select>}
            {trigger.type === 'item_assigned' && <select aria-label="Person" value={trigger.to ?? ''} onChange={(e) => setTrigger({ ...trigger, to: e.target.value === '' ? '' : Number(e.target.value) })} className="field"><option value="">anyone</option>{people}</select>}
          </div>
        </div>
        <ArrowDown size={18} className="mx-auto !-my-0.5 text-faint" aria-hidden="true" />
        <div className="space-y-3 rounded-xl border border-line bg-canvas/50 p-4 !mt-3">
          <p className="label">Then</p>
          {actions.map((a, i) => (
            <div key={i} className="flex items-start gap-2"><div className="grid flex-1 gap-2 sm:grid-cols-2">
              <select aria-label="Do" value={a.type} onChange={(e) => setAction(i, { type: e.target.value, value: first(e.target.value) })} className="field">{Object.entries(ACTIONS).filter(([k]) => k !== 'add_tag' || tags.length).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>{value(a, i)}</div>
              {actions.length > 1 && <button type="button" aria-label="Remove step" onClick={() => setActions(actions.filter((_, n) => n !== i))} className="grid h-10 w-8 place-items-center text-faint hover:text-ink"><X size={16} /></button>}</div>
          ))}
          {actions.length < 10 && <Button size="sm" variant="ghost" icon={Plus} onClick={() => setActions([...actions, { type: 'set_priority', value: 3 }])}>Add a step</Button>}
        </div>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">{rule?.id ? 'Save' : 'Turn on'}</Button></div>
      </form>
    </Dialog>
  )
}
