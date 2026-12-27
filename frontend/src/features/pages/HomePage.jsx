import { useEffect, useMemo, useState } from 'react'
import { CalendarCheck, ListChecks, Play, Plus, Sparkles, Sun } from 'lucide-react'
import { api } from '../../lib/api'
import { bulkUpdate, openDialog, openItem, setPlan, toggleDone, useStore } from '../../lib/store'
import { onSync } from '../../lib/sync'
import { addDays, ago, fmt, hours, startOfWeek, today as todayFn } from '../../lib/dates'
import { goalProgress, openBlockers } from '../../lib/query'
import { activeListIds, useCanWrite, useGo } from '../../lib/hooks'
import { Avatar, Button, Dialog, Empty, Ring, StatusIcon, cx, personName } from '../../ui'
import { describeActivity } from '../items/activity'
import { CheckBox, DueText } from '../items/fields'
import { ItemRow } from '../views/ListView'
import { StarterGrid } from './Templates'
import { useItemParam } from './ListPage'
import { GoalState } from './GoalsPage'

export function HomePage() {
  useItemParam()
  const { user, items, lists, projects, members, plan, goals, workspace } = useStore()
  const write = useCanWrite()
  const now = todayFn()
  const [planning, setPlanning] = useState(false)
  const go = useGo()
  const ids = useMemo(() => new Set(activeListIds({ lists, projects })), [lists, projects])
  // In a small household or team, dated work nobody has claimed is everyone's to notice.
  const small = members.length <= 4
  const mine = useMemo(() => Object.values(items).filter((i) => ids.has(i.list_id) && (i.assignee_id === user.id || (small && i.assignee_id == null && i.due_date))), [items, ids, user.id, small])
  const planned = (plan[now] || []).map((id) => items[id]).filter(Boolean)
  const isPlanned = (i) => planned.some((p) => p.id === i.id)
  const due = mine.filter((i) => i.due_date === now && !i.completed && !isPlanned(i)).sort((a, b) => b.priority - a.priority)
  const overdue = mine.filter((i) => i.due_date && i.due_date < now && !i.completed && !isPlanned(i)).sort((a, b) => a.due_date.localeCompare(b.due_date))
  const focus = [...planned.filter((i) => !i.completed), ...due]
  const finished = planned.filter((i) => i.completed)
  const load = focus.reduce((n, i) => n + (i.estimate || 0), 0)
  const capacity = (members.find((m) => m.user_id === user.id)?.capacity_hours || 40) / 5
  const hour = new Date().getHours()
  const hello = hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const summary = [focus.length && `${focus.length} for today`, overdue.length && `${overdue.length} overdue`].filter(Boolean).join(', ')

  if (!Object.values(lists).length) {
    return (
      <div className="mx-auto max-w-4xl px-4 pb-28 pt-10 md:px-8">
        <h1 className="font-display text-3xl font-semibold">Welcome to {workspace?.name}</h1>
        {write ? <><p className="mb-6 mt-2 max-w-prose text-muted">Pick something to start with. A grocery list stays a grocery list; a project gets boards, timelines and goals.</p><StarterGrid keys={['groceries', 'chores', 'trip', 'sprint', 'launch', 'move']} blank /></> : <p className="mt-2 text-muted">Nothing has been shared with you here yet.</p>}
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pb-28 pt-5 md:px-8 md:pb-12 md:pt-8">
      <header className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex-1 basis-64"><p className="text-sm font-medium text-muted">{fmt(now, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1 className="font-display text-[1.9rem] font-semibold leading-tight">{hello}, {personName(user).split(' ')[0]}</h1>
          <p className="mt-0.5 text-sm text-muted">{summary || 'Nothing is due today.'}</p></div>
        {write && <Button variant="primary" icon={Sparkles} onClick={() => setPlanning(true)}>Plan my day</Button>}
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {overdue.length > 0 && (
            <section className="card overflow-hidden">
              <header className="flex min-h-11 items-center gap-2 border-b border-line px-4"><h2 className="font-semibold text-danger-ink">Overdue</h2><span className="num text-sm text-faint">{overdue.length}</span><span className="flex-1" />
                {write && <Button size="sm" variant="ghost" onClick={() => bulkUpdate(overdue.map((i) => i.id).filter((i) => i > 0), { due_date: now })}>Move all to today</Button>}</header>
              <Capped rows={overdue} render={(i) => <ItemRow item={i} canEdit={write} showList compact mobile={window.innerWidth < 768} />} />
            </section>
          )}
          <section className="card overflow-hidden">
            <header className="flex min-h-11 items-center gap-2 border-b border-line px-4"><Sun size={17} className="text-sun" aria-hidden="true" /><h2 className="font-semibold">Today</h2>
              {finished.length > 0 && <span className="num text-sm text-faint">{finished.length} of {finished.length + focus.length} done</span>}<span className="flex-1" />
              {load > 0 && <span className={cx('num text-sm', load > capacity ? 'font-semibold text-danger-ink' : 'text-muted')}>{hours(load)} of about {hours(capacity)}</span>}</header>
            {focus.map((i, n) => (
              <div key={i.id} className="group/row relative border-b border-line last:border-0"><ItemRow item={i} canEdit={write} showList compact mobile={window.innerWidth < 768} />
                {n === 0 && write && <button type="button" onClick={() => useStore.setState({ focusId: i.id })} className="absolute bottom-0 right-0 top-0 my-auto mr-2 hidden h-8 items-center gap-1.5 rounded-lg bg-brand px-2.5 text-sm font-semibold text-brand-on focus:flex group-hover/row:flex max-md:!hidden"><Play size={14} />Focus</button>}</div>
            ))}
            {finished.map((i) => <div key={i.id} className="flex min-h-10 items-center gap-2.5 border-t border-line px-3 opacity-70"><CheckBox checked onChange={() => toggleDone(i)} label={`Undo: ${i.text}`} /><button type="button" onClick={() => openItem(i.id)} className="truncate text-sm text-faint line-through">{i.text}</button></div>)}
            {!focus.length && <Empty icon={CalendarCheck} title={finished.length ? 'Today is done' : 'Nothing planned yet'} action={write && <Button onClick={() => setPlanning(true)}>Choose what to work on</Button>}>{finished.length ? `${finished.length} finished. Enjoy the rest of it.` : 'Things due today show up here by themselves.'}</Empty>}
          </section>
          <ListCards ids={ids} />
        </div>
        <aside className="min-w-0 space-y-5">
          <Week mine={mine} now={now} />
          {goals.length > 0 && (
            <section className="card p-4"><header className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Goals</h2><button type="button" onClick={() => go('goals')} className="rounded text-sm font-medium text-muted hover:text-ink">All goals</button></header>
              <ul className="space-y-3">{goals.map((g) => ({ g, p: goalProgress(g, { items, lists }) })).filter((x) => x.p.state !== 'reached').slice(0, 4).map(({ g, p }) => <li key={g.id} className="flex items-center gap-3"><Ring value={p.progress} size={38}>{Math.round(p.progress * 100)}</Ring><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{g.name}</span><GoalState state={p.state} /></span></li>)}</ul></section>
          )}
          {members.length > 1 && <Activity />}
        </aside>
      </div>
      {planning && <PlanDay close={() => setPlanning(false)} candidates={[...overdue, ...due, ...mine.filter((i) => !i.completed && !isPlanned(i) && !due.includes(i) && !overdue.includes(i))]} planned={planned} capacity={capacity} />}
    </div>
  )
}

function Capped({ rows, render, n = 6 }) {
  const [all, setAll] = useState(false)
  return <>{(all ? rows : rows.slice(0, n)).map((i) => <div key={i.id} className="border-b border-line last:border-0">{render(i)}</div>)}{rows.length > n && !all && <button type="button" onClick={() => setAll(true)} className="w-full py-2 text-center text-sm font-semibold text-muted hover:bg-sunken">Show {rows.length - n} more</button>}</>
}

// Checklists show what is on them; everything else shows how far along it is.
function ListCards({ ids }) {
  const { lists, items, projects } = useStore()
  const go = useGo()
  const write = useCanWrite()
  const cards = useMemo(() => {
    const by = {}
    for (const i of Object.values(items)) (by[i.list_id] ||= []).push(i)
    return [...ids].map((id) => {
      const rows = by[id] || []; const open = rows.filter((i) => !i.completed)
      return { list: lists[id], open, total: rows.length + lists[id].archived_done, touched: rows.reduce((m, i) => (i.updated_at > m ? i.updated_at : m), lists[id].updated_at || '') }
    }).sort((a, b) => (b.list.kind === 'checklist') - (a.list.kind === 'checklist') || b.touched.localeCompare(a.touched)).slice(0, 6)
  }, [items, lists, ids])
  return (
    <section>
      <header className="mb-2.5 flex items-center justify-between"><h2 className="font-semibold">Lists</h2>{write && <Button size="sm" variant="ghost" icon={Plus} onClick={() => openDialog('new-list')}>New list</Button>}</header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ list, open, total }) => (
          <button key={list.id} type="button" onClick={() => go(`l/${list.id}`)} className="card flex min-h-32 flex-col p-4 transition-shadow hover:shadow-pop">
            <span className="flex w-full items-center gap-2"><span className="text-lg" aria-hidden="true">{list.icon || <ListChecks size={18} className="text-muted" />}</span><span className="min-w-0 flex-1"><span className="block truncate font-semibold leading-tight">{list.name}</span><span className="block truncate text-xs text-faint">{list.external ? 'Shared with me' : projects.find((p) => p.id === list.project_id)?.name}</span></span>
              {list.kind === 'checklist' ? <span className="num font-display text-xl font-semibold">{open.length}</span> : total > 0 && <Ring value={(total - open.length) / total} size={36}>{Math.round(((total - open.length) / total) * 100)}</Ring>}</span>
            <span className="mt-2.5 line-clamp-2 text-sm text-muted">{open.length ? open.slice(0, 5).map((i) => i.text).join(', ') : 'All done'}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function Week({ mine, now }) {
  const start = startOfWeek(now)
  const go = useGo()
  const days = Array.from({ length: 7 }, (_, i) => { const d = addDays(start, i); const rows = mine.filter((x) => x.due_date === d); return { d, open: rows.filter((r) => !r.completed).length, done: rows.filter((r) => r.completed).length } })
  const max = Math.max(3, ...days.map((d) => d.open + d.done))
  return (
    <section className="card p-4"><header className="mb-3 flex items-center justify-between"><h2 className="font-semibold">This week</h2><button type="button" onClick={() => go('mine')} className="rounded text-sm font-medium text-muted hover:text-ink">My tasks</button></header>
      <div className="grid grid-cols-7 gap-1.5">{days.map(({ d, open, done }) => (
        <div key={d} title={`${fmt(d, { weekday: 'long' })}: ${open} open, ${done} done`} className="flex flex-col items-center">
          <span className="flex h-16 w-full flex-col justify-end gap-[2px] rounded-md bg-sunken/60 p-[3px]">{open > 0 && <span className={cx('rounded-[3px]', d < now ? 'bg-danger' : 'bg-[var(--c1)]')} style={{ height: `${(open / max) * 100}%` }} />}{done > 0 && <span className="rounded-[3px] bg-faint/50" style={{ height: `${(done / max) * 100}%` }} />}</span>
          <span className={cx('num mt-1.5 grid h-6 w-6 place-items-center rounded-full text-xs font-semibold', d === now ? 'bg-brand text-brand-on' : 'text-muted')}>{Number(d.slice(8))}</span></div>))}</div>
      <p className="mt-2 flex gap-4 text-xs text-muted"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[var(--c1)]" />Due</span><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-faint/50" />Done</span></p>
    </section>
  )
}

function Activity() {
  const { wsId, members, lists, items } = useStore()
  const go = useGo()
  const [rows, setRows] = useState([])
  useEffect(() => {
    const load = () => api.get(`/activity/workspace/${wsId}?limit=8`).then((d) => setRows(d.items)).catch((e) => !e.offline && console.warn(e))
    load(); return onSync('activity-created', load)
  }, [wsId])
  if (!rows.length) return null
  return (
    <section className="card p-4"><header className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Latest</h2><button type="button" onClick={() => go('activity')} className="rounded text-sm font-medium text-muted hover:text-ink">All activity</button></header>
      <ul className="space-y-3">{rows.slice(0, 6).map((a) => <ActivityLine key={a.id} a={a} {...{ members, lists, items }} />)}</ul></section>
  )
}
export function ActivityLine({ a, members, lists, items }) {
  const who = members.find((m) => m.user_id === a.actor_id) || (a.actor_email && { email: a.actor_email })
  const id = a.item_id ?? a.meta?.itemId
  const text = items[id]?.text || a.target
  return (
    <li className="flex gap-2.5 text-sm"><Avatar person={who} size={24} className="mt-0.5" /><span className="min-w-0"><span className="font-semibold">{personName(who)}</span> <span className="text-muted">{describeActivity(a, { members, lists }, '\u0000').split('\u0000').map((part, n) => <span key={n}>{n > 0 && (items[id] ? <button type="button" onClick={() => openItem(id)} className="font-medium text-ink hover:underline">{text}</button> : <span className="font-medium text-ink">{text}</span>)}{part}</span>)}</span><span className="ml-1.5 whitespace-nowrap text-xs text-faint">{ago(a.created_at)}</span></span></li>
  )
}

function PlanDay({ close, candidates, planned, capacity }) {
  const { items, lists } = useStore()
  const start = planned.filter((i) => !i.completed).map((i) => i.id)
  const score = (i) => (i.due_date ? Math.max(0, 40 - (new Date(i.due_date) - Date.now()) / 864e5) : 0) + i.priority * 12 + (i.status === 'Doing' ? 25 : 0) - (openBlockers(i, items).length ? 60 : 0)
  const ranked = useMemo(() => [...planned.filter((i) => !i.completed), ...[...candidates].sort((a, b) => score(b) - score(a))].slice(0, 25), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState(start)
  const load = picked.reduce((n, id) => n + (items[id]?.estimate || 0), 0)
  const suggest = () => { let h = 0; const out = []; for (const i of ranked) { const e = i.estimate || 0.5; if (h + e > capacity || out.length >= 8 || openBlockers(i, items).length) continue; h += e; out.push(i.id) } setPicked(out) }
  const save = () => { setPlan([...planned.filter((i) => i.completed).map((i) => i.id), ...picked]); close() }
  return (
    <Dialog title="Plan my day" onClose={close} footer={<><span className={cx('num mr-auto text-sm', load > capacity ? 'font-semibold text-danger-ink' : 'text-muted')}>{picked.length} chosen{load > 0 && `, ${hours(load)} of about ${hours(capacity)}`}</span><Button onClick={suggest} icon={Sparkles}>Suggest</Button><Button variant="primary" onClick={save}>Set my day</Button></>}>
      <p className="mb-3 text-sm text-muted">Ranked by due date, priority and what you have already started. “Suggest” fills a realistic day.</p>
      {ranked.map((i) => {
        const on = picked.includes(i.id)
        return (
          <label key={i.id} className={cx('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5', on ? 'bg-brand-soft' : 'hover:bg-sunken')}>
            <input type="checkbox" checked={on} onChange={() => setPicked(on ? picked.filter((x) => x !== i.id) : [...picked, i.id])} className="h-4 w-4 accent-[rgb(var(--brand))]" />
            <StatusIcon status={i.status} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{i.text}</span><span className="block truncate text-xs text-faint">{lists[i.list_id]?.name}</span></span>
            <DueText item={i} />{i.estimate && <span className="num text-xs text-muted">{hours(i.estimate)}</span>}</label>
        )
      })}
      {!ranked.length && <p className="py-8 text-center text-sm text-muted">Nothing is assigned to you. Assign yourself something, or add it from its details.</p>}
    </Dialog>
  )
}
