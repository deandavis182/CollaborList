import { useEffect, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Download, Minus, Printer, Table2 } from 'lucide-react'
import { api, download } from '../../lib/api'
import { attempt, setPref, useStore } from '../../lib/store'
import { PRIORITIES, STATUSES, colorFor } from '../../lib/constants'
import { fmt } from '../../lib/dates'
import { onSync } from '../../lib/sync'
import { useCanWrite } from '../../lib/hooks'
import { Avatar, Button, IconButton, Page, PriorityIcon, Segmented, StatusIcon, cx, personName } from '../../ui'
import { Bars, Columns, DataTable, HeatMap, Legend, LineChart, Sparkline } from '../../ui/charts'

const RANGES = [7, 14, 30, 90].map((d) => ({ value: d, label: `${d} days` }))
const AGES = ['Under a week', '1 to 4 weeks', '1 to 3 months', 'Over 3 months']

export function InsightsPage() {
  const projects = useStore((s) => s.projects).filter((p) => !p.archived)
  const wsId = useStore((s) => s.wsId)
  const write = useCanWrite()
  const [project, setProject] = useState('')
  return (
    <Page wide title="Insights" subtitle="How work is flowing, from the lists you can see."
      actions={<><select aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)} className="field no-print !w-auto !py-1.5 text-sm"><option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <IconButton label="Print or save as PDF" className="no-print" icon={Printer} onClick={() => window.print()} />
        {write && <Button className="no-print" icon={Download} onClick={() => attempt(() => download(`/workspaces/${wsId}/export.csv`, 'collaborlist-export.csv'))}>Export</Button>}</>}>
      <Insights projectId={project || undefined} showProjects={!project} />
    </Page>
  )
}

export function Insights({ projectId, listId, showProjects }) {
  const wsId = useStore((s) => s.wsId)
  const members = useStore((s) => s.members)
  const projects = useStore((s) => s.projects)
  const days = useStore((s) => s.prefs.insights?.days) || 30
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let gone = false; let timer
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    const load = () => api.get(`/workspaces/${wsId}/insights?${new URLSearchParams({ days, tz, ...(projectId ? { project_id: projectId } : {}), ...(listId ? { list_id: listId } : {}) })}`)
      .then((d) => { if (!gone) { setData(d); setError(null) } }).catch((e) => !gone && setError(e))
    load()
    // Stay live while people work, without asking more than every few seconds.
    const off = onSync('activity-created', () => { clearTimeout(timer); timer = setTimeout(load, 3000) })
    return () => { gone = true; clearTimeout(timer); off() }
  }, [wsId, days, projectId, listId])

  if (error && !data) return <p className="py-16 text-center text-sm text-muted">{error.offline ? 'Insights need a connection. They will load when you are back online.' : error.message}</p>
  if (!data) return <div className="grid gap-4 md:grid-cols-4" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className={cx('card animate-pulse bg-sunken', i < 4 ? 'h-28' : 'h-64 md:col-span-2')} />)}</div>
  const t = data.totals
  const rate = t.due_done ? Math.round((t.due_on_time / t.due_done) * 100) : null
  const day = (r) => fmt(r.day)
  const flow = [{ key: 'created', label: 'Added', color: 'var(--c2)' }, { key: 'completed', label: 'Finished', color: 'var(--c1)' }]
  const people = data.people.map((p) => ({ ...p, member: members.find((m) => m.user_id === p.user_id) })).filter((p) => p.member).sort((a, b) => b.completed - a.completed)
  const cycle = (v) => (v == null ? '–' : v < 1 ? `${Math.max(1, Math.round(v * 24))}h` : `${v.toFixed(1)}d`)
  return (
    <div className="space-y-4">
      <div className="no-print"><Segmented label="Period" value={days} onChange={(v) => setPref('insights', { days: v })} options={RANGES} /></div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile label="Finished" value={t.completed} prev={t.completed_prev} up="good" days={days} spark={data.series.map((r) => r.completed)} />
        <Tile label="Open now" value={t.open} note={t.overdue ? `${t.overdue} overdue` : 'None overdue'} bad={t.overdue > 0} />
        <Tile label="On time" value={rate === null ? '–' : `${rate}%`} note={t.due_done ? `${t.due_on_time} of ${t.due_done} with a due date` : 'No dated work finished'} />
        <Tile label="Typical time to finish" value={cycle(t.cycle_days)} prev={t.cycle_days_prev} raw={t.cycle_days} up="bad" days={days} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Chart title="Added and finished" legend={flow} table={{ cols: ['Day', 'Added', 'Finished'], rows: data.series.map((r) => [day(r), r.created, r.completed]) }}><LineChart rows={data.series} series={flow} xLabel={day} label="Items added and finished each day" /></Chart>
        <Chart title="Open items" note={trend(data.series)} table={{ cols: ['Day', 'Open'], rows: data.series.map((r) => [day(r), r.open]) }}><LineChart area rows={data.series} series={[{ key: 'open', label: 'Open', color: 'var(--c3)' }]} xLabel={day} label="Open items at the end of each day" /></Chart>
        {members.length > 1 && <Chart title="Finished by person" table={{ cols: ['Person', 'Finished', 'Open', 'Overdue'], rows: people.map((p) => [personName(p.member), p.completed, p.open, p.overdue]) }}>
          {people.length ? <Bars rows={people.slice(0, 10).map((p) => ({ key: p.user_id, label: personName(p.member), icon: <Avatar person={p.member} size={22} />, value: p.completed, note: p.overdue ? `${p.overdue} overdue` : ' ' }))} /> : <None />}</Chart>}
        <Chart title="When work gets finished" table={{ cols: ['Day and hour', 'Finished'], rows: [...data.heat].sort((a, b) => a.dow - b.dow || a.hour - b.hour).map((c) => [`${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][c.dow - 1]} ${c.hour}:00`, c.count]) }}>{data.heat.length ? <HeatMap cells={data.heat} /> : <None />}</Chart>
        <Chart title="Open items by status" table={{ cols: ['Status', 'Open'], rows: data.status.map((s) => [s.status, s.count]) }}><Bars rows={STATUSES.slice(0, 4).map((s) => ({ key: s, label: s, icon: <StatusIcon status={s} />, value: data.status.find((x) => x.status === s)?.count || 0 }))} /></Chart>
        <Chart title="Open items by priority" table={{ cols: ['Priority', 'Open'], rows: data.priority.map((p) => [PRIORITIES.find((x) => x.value === p.priority)?.label, p.count]) }}><Bars rows={PRIORITIES.map((p) => ({ key: p.value, label: p.label, icon: <PriorityIcon value={p.value} />, value: data.priority.find((x) => x.priority === p.value)?.count || 0 }))} /></Chart>
        <Chart title="How long open items have waited" table={{ cols: ['Age', 'Open'], rows: AGES.map((a, i) => [a, data.aging.find((x) => x.bucket === i)?.count || 0]) }}><div className="pb-6"><Columns label="Open items by age" rows={['< 1 week', '1–4 weeks', '1–3 months', '3+ months'].map((label, i) => ({ key: i, label, value: data.aging.find((x) => x.bucket === i)?.count || 0 }))} /></div></Chart>
        {showProjects && <Chart title="Project progress" table={{ cols: ['Project', 'Done', 'Total', 'Overdue'], rows: data.projects.map((p) => [projects.find((x) => x.id === p.project_id)?.name, p.done, p.total, p.overdue]) }}>
          <Bars unit="%" rows={data.projects.map((p) => ({ p, project: projects.find((x) => x.id === p.project_id) })).filter((r) => r.project).map(({ p, project }) => ({ key: project.id, label: project.name, icon: <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: project.color || colorFor(project.name) }} />, value: Math.round((p.done / p.total) * 100), note: p.overdue ? `${p.overdue} overdue` : ' ' })).sort((a, b) => b.value - a.value)} /></Chart>}
      </div>
    </div>
  )
}
const None = () => <p className="py-14 text-center text-sm text-faint">Nothing finished in this period</p>
function trend(series) {
  const d = series[series.length - 1].open - series[0].open
  return d === 0 ? 'Level over this period' : `${d > 0 ? 'Up' : 'Down'} ${Math.abs(d)} over this period`
}

function Tile({ label, value, prev, raw = value, up, days, note, bad, spark }) {
  const change = prev ? Math.round(((raw - prev) / prev) * 100) : null
  const good = change !== null && (up === 'good' ? change > 0 : change < 0)
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus
  return (
    <div className="card p-4">
      <p className="text-sm font-medium text-muted">{label}</p>
      <div className="mt-1 flex items-end justify-between gap-2"><p className="font-display text-3xl font-semibold">{value}</p>{spark && <span className="hidden pb-1 sm:block"><Sparkline values={spark} /></span>}</div>
      <p className={cx('num mt-1 flex items-center gap-1 text-xs', bad ? 'font-semibold text-danger-ink' : 'text-muted')}>
        {note || (change === null ? 'No earlier period to compare' : <><Icon size={14} aria-hidden="true" className={cx('shrink-0', change === 0 ? '' : good ? 'text-brand-ink' : 'text-danger-ink')} />{change === 0 ? 'Same as' : `${Math.abs(change)}% ${change > 0 ? 'more than' : 'less than'}`} the {days} days before</>)}</p>
    </div>
  )
}

function Chart({ title, note, legend, table, children }) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="card min-w-0 break-inside-avoid p-4">
      <header className="mb-3 flex min-h-8 items-center gap-3"><h2 className="font-semibold">{title}</h2>{note && <span className="truncate text-xs text-muted">{note}</span>}<span className="flex-1" />{legend && !asTable && <Legend series={legend} />}
        <IconButton label={asTable ? 'Show as chart' : 'Show as table'} icon={Table2} size={16} active={asTable} className="no-print -mr-1.5 !h-8 !w-8" onClick={() => setAsTable(!asTable)} /></header>
      {asTable ? <DataTable {...table} /> : children}
    </section>
  )
}
