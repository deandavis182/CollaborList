import { useCallback, useEffect, useState } from 'react'
import { History, Trash2, Undo2 } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, upsertItems, useStore } from '../../lib/store'
import { onSync } from '../../lib/sync'
import { ago } from '../../lib/dates'
import { useCanWrite } from '../../lib/hooks'
import { Button, Empty, Page } from '../../ui'
import { ActivityLine } from './HomePage'

export function TrashPage() {
  const wsId = useStore((s) => s.wsId)
  const write = useCanWrite()
  const [rows, setRows] = useState(null)
  const load = useCallback(() => attempt(async () => setRows(await api.get(`/workspaces/${wsId}/trash`))), [wsId])
  useEffect(() => { load() }, [load])
  return (
    <Page title="Trash" subtitle="Deleted items stay here for 30 days, then go for good.">
      {rows?.length === 0 && <Empty icon={Trash2} title="Trash is empty" />}
      {rows?.length > 0 && <ul className="card divide-y divide-line">{rows.map((r) => <li key={r.id} className="flex items-center gap-3 px-4 py-2.5"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{r.text}</span><span className="text-xs text-faint">{r.list_name}, deleted {ago(r.deleted_at)}</span></span>{write && <Button size="sm" icon={Undo2} onClick={() => attempt(async () => { upsertItems(await api.post(`/items/${r.id}/restore`)); load() })}>Restore</Button>}</li>)}</ul>}
    </Page>
  )
}

export function ActivityPage() {
  const { wsId, members, lists, items } = useStore()
  const [rows, setRows] = useState(null)
  const [more, setMore] = useState(true)
  useEffect(() => {
    let gone = false
    const load = () => attempt(async () => {
      const d = await api.get(`/activity/workspace/${wsId}?limit=50`)
      if (gone) return
      setRows(d.items); setMore(d.items.length === 50)
      await api.post(`/activity/workspace/${wsId}/read`); useStore.setState({ unread: 0 })
    })
    load(); const off = onSync('activity-created', load)
    return () => { gone = true; off() }
  }, [wsId])
  const older = () => attempt(async () => { const d = await api.get(`/activity/workspace/${wsId}?limit=50&before=${rows[rows.length - 1].id}`); setRows([...rows, ...d.items]); setMore(d.items.length === 50) })
  const days = []
  for (const r of rows || []) { const d = new Date(r.created_at).toDateString(); if (days[days.length - 1]?.d !== d) days.push({ d, rows: [] }); days[days.length - 1].rows.push(r) }
  return (
    <Page title="Activity" subtitle="Everything that changed in the lists you can see.">
      {rows?.length === 0 && <Empty icon={History} title="Nothing yet" />}
      {days.map(({ d, rows: list }) => <section key={d} className="mb-6"><h2 className="label mb-2">{d === new Date().toDateString() ? 'Today' : new Date(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><ul className="card space-y-3 p-4">{list.map((a) => <ActivityLine key={a.id} a={a} {...{ members, lists, items }} />)}</ul></section>)}
      {rows?.length > 0 && more && <Button onClick={older}>Show older</Button>}
    </Page>
  )
}
