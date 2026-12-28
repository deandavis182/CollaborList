import { useState } from 'react'
import { CircleAlert, CircleCheck, CircleX, Flag, MoreHorizontal, Pencil, Plus, Target, Trash2, TrendingUp } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, openDialog, putEntity, useStore } from '../../lib/store'
import { fmt, today } from '../../lib/dates'
import { goalProgress } from '../../lib/query'
import { useCanWrite } from '../../lib/hooks'
import { Avatar, Button, Dialog, Empty, Field, IconButton, MenuItem, Page, Popover, Ring, Segmented, cx, personName } from '../../ui'

const STATE = { 'on track': [TrendingUp, 'On track', 'text-brand-ink'], 'at risk': [CircleAlert, 'At risk', 'text-sun-ink'], 'off track': [CircleX, 'Off track', 'text-danger-ink'], missed: [CircleX, 'Past its date', 'text-danger-ink'], reached: [CircleCheck, 'Reached', 'text-brand-ink'] }
export function GoalState({ state }) { const [Icon, label, tone] = STATE[state]; return <span className={cx('inline-flex items-center gap-1 text-xs font-semibold', tone)}><Icon size={13} aria-hidden="true" />{label}</span> }

export function GoalsPage() {
  const { goals, items, lists, projects, members } = useStore()
  const write = useCanWrite()
  const rows = goals.map((g) => ({ g, p: goalProgress(g, { items, lists }) })).sort((a, b) => (a.p.state === 'reached') - (b.p.state === 'reached'))
  return (
    <Page title="Goals" subtitle="What all this work is for. Progress follows the lists, or a number you update." actions={write && goals.length > 0 && <Button variant="primary" icon={Plus} onClick={() => openDialog('goal')}>New goal</Button>}>
      {rows.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map(({ g, p }) => {
            const owner = members.find((m) => m.user_id === g.owner_id)
            const scope = lists[g.list_id]?.name || projects.find((x) => x.id === g.project_id)?.name
            return (
              <article key={g.id} className="card flex gap-4 p-5">
                <Ring value={p.progress} size={76} stroke={7} color={p.state === 'off track' || p.state === 'missed' ? 'rgb(var(--danger))' : p.state === 'at risk' ? 'rgb(var(--sun))' : undefined}><span className="font-display text-lg">{Math.round(p.progress * 100)}%</span></Ring>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2"><h2 className="flex-1 font-semibold leading-snug">{g.name}</h2>
                    {write && <Popover align="end" trigger={<IconButton label="Goal options" icon={MoreHorizontal} size={16} className="-mr-2 -mt-1.5" />}>{(close) => <><MenuItem icon={Pencil} onClick={() => { close(); openDialog('goal', { goal: g }) }}>Edit</MenuItem><MenuItem icon={Trash2} danger onClick={() => { close(); openDialog('confirm', { title: `Delete “${g.name}”?`, body: 'The work itself is not affected.', action: 'Delete goal', run: async () => { await api.del(`/goals/${g.id}`); putEntity({ type: 'goals', remove: g.id }) } }) }}>Delete</MenuItem></>}</Popover>}</div>
                  {g.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{g.description}</p>}
                  <p className="num mt-2 text-sm">{p.detail}{scope && <span className="text-muted"> in {scope}</span>}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted"><GoalState state={p.state} />{g.due_date && <span className="num flex items-center gap-1"><Flag size={12} />{fmt(g.due_date)}</span>}{owner && <span className="flex items-center gap-1.5"><Avatar person={owner} size={18} />{personName(owner)}</span>}</div>
                  {write && g.metric === 'number' && p.state !== 'reached' && <CheckIn goal={g} />}
                </div>
              </article>
            )
          })}
        </div>
      ) : <Empty icon={Target} title="Point the work at something" action={write && <Button variant="primary" icon={Plus} onClick={() => openDialog('goal')}>New goal</Button>}>A goal can be finishing a project, or a number like money saved for a trip or signups this quarter.</Empty>}
    </Page>
  )
}

function CheckIn({ goal }) {
  const [v, setV] = useState('')
  const save = (e) => { e.preventDefault(); if (v !== '') attempt(async () => { putEntity({ type: 'goals', upsert: await api.put(`/goals/${goal.id}`, { current_value: Number(v) }) }); setV('') }) }
  return <form onSubmit={save} className="mt-3 flex gap-2"><input value={v} onChange={(e) => setV(e.target.value)} type="number" step="any" placeholder={String(goal.current_value)} aria-label={`New value for ${goal.name}`} className="field num !w-28 !py-1 text-sm" /><Button size="sm" type="submit" disabled={v === ''}>Update</Button></form>
}

export function GoalDialog({ goal, onClose }) {
  const { projects, lists, members, user, wsId } = useStore()
  const [f, setF] = useState({ name: '', description: '', metric: 'tasks', start_value: 0, current_value: 0, target_value: 100, unit: '', due_date: '', owner_id: user.id, ...goal, scope: goal?.list_id ? `l${goal.list_id}` : goal?.project_id ? `p${goal.project_id}` : '' })
  const put = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = (e) => {
    e.preventDefault()
    const { name, description, metric, unit } = f
    const body = { name, description, metric, unit, owner_id: f.owner_id ? Number(f.owner_id) : null, due_date: f.due_date || null, start_value: Number(f.start_value), current_value: Number(goal ? f.current_value : f.start_value), target_value: Number(f.target_value), project_id: f.scope[0] === 'p' ? Number(f.scope.slice(1)) : null, list_id: f.scope[0] === 'l' ? Number(f.scope.slice(1)) : null }
    attempt(async () => { putEntity({ type: 'goals', upsert: goal ? await api.put(`/goals/${goal.id}`, body) : await api.post(`/workspaces/${wsId}/goals`, body) }); onClose() })
  }
  return (
    <Dialog title={goal ? 'Edit goal' : 'New goal'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Goal"><input autoFocus required value={f.name} onChange={put('name')} maxLength={160} placeholder="Ship the new website by spring" className="field" /></Field>
        <Field label="Why it matters"><textarea value={f.description || ''} onChange={put('description')} rows={2} maxLength={5000} className="field" /></Field>
        <div><p className="label mb-1.5">Measure progress by</p><Segmented label="Measure by" value={f.metric} onChange={(metric) => setF({ ...f, metric })} options={[{ value: 'tasks', label: 'Finished items' }, { value: 'number', label: 'A number' }]} /></div>
        {f.metric === 'tasks' ? <Field label="Items from"><select value={f.scope} onChange={put('scope')} className="field"><option value="">The whole workspace</option>{projects.filter((p) => !p.archived).map((p) => <optgroup key={p.id} label={p.name}><option value={`p${p.id}`}>All of {p.name}</option>{Object.values(lists).filter((l) => l.project_id === p.id && !l.external).map((l) => <option key={l.id} value={`l${l.id}`}>{l.name}</option>)}</optgroup>)}</select></Field>
          : <div className="grid grid-cols-3 gap-3"><Field label="From"><input type="number" step="any" required value={f.start_value} onChange={put('start_value')} className="field num" /></Field><Field label="To"><input type="number" step="any" required value={f.target_value} onChange={put('target_value')} className="field num" /></Field><Field label="Unit"><input value={f.unit || ''} onChange={put('unit')} maxLength={16} placeholder="$, %, users" className="field" /></Field></div>}
        <div className="grid grid-cols-2 gap-3"><Field label="Reach it by"><input type="date" min={goal ? undefined : today()} value={f.due_date || ''} onChange={put('due_date')} className="field" /></Field>
          <Field label="Owner"><select value={f.owner_id || ''} onChange={put('owner_id')} className="field"><option value="">Nobody</option>{members.map((m) => <option key={m.user_id} value={m.user_id}>{personName(m)}</option>)}</select></Field></div>
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">{goal ? 'Save' : 'Create goal'}</Button></div>
      </form>
    </Dialog>
  )
}
