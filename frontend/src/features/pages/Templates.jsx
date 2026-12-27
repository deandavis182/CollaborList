import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, openDialog, refresh, toast, useStore } from '../../lib/store'
import { today } from '../../lib/dates'
import { Button, Dialog, Field } from '../../ui'

let cached = null
export function useTemplates() {
  const [t, setT] = useState(cached)
  useEffect(() => { if (!cached) attempt(async () => { cached = await api.get('/templates'); setT(cached) }) }, [])
  return t || []
}
const Card = ({ t, onPick }) => (
  <button type="button" onClick={onPick} className="card flex flex-col p-4 transition-shadow hover:shadow-pop">
    <span className="mb-3 grid h-10 w-10 place-items-center rounded-xl text-xl" style={{ background: `color-mix(in srgb, ${t.color} 18%, transparent)` }} aria-hidden="true">{t.icon}</span>
    <span className="font-semibold">{t.name}</span><span className="mt-0.5 text-sm text-muted">{t.blurb}</span>
    <span className="mt-auto pt-3 text-xs text-faint">{t.lists.length > 1 ? `${t.lists.length} lists, ` : ''}{t.lists.reduce((n, l) => n + l.count, 0)} items to start</span>
  </button>
)
export function StarterGrid({ keys, blank }) {
  const all = useTemplates()
  const shown = keys.map((k) => all.find((t) => t.key === k)).filter(Boolean)
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {(shown.length ? shown : all.slice(0, 6)).map((t) => <Card key={t.key} t={t} onPick={() => openDialog('templates', { start: t.key })} />)}
      {blank && <><button type="button" onClick={() => openDialog('new-list')} className="flex min-h-24 items-center justify-center gap-2 rounded-xl border border-dashed border-faint/50 font-semibold text-muted hover:bg-sunken"><Plus size={18} />Blank list</button>
        <button type="button" onClick={() => openDialog('templates')} className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-faint/50 font-semibold text-muted hover:bg-sunken">See all templates</button></>}
    </div>
  )
}
export function TemplatesDialog({ start, projectId, onClose }) {
  const all = useTemplates()
  const { wsId, projects } = useStore()
  const [key, setKey] = useState(start || null)
  const [name, setName] = useState('')
  const [date, setDate] = useState(today())
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const t = all.find((x) => x.key === key)
  const into = projects.find((p) => p.id === projectId)
  const use = async () => {
    setBusy(true)
    const r = await attempt(() => api.post(`/workspaces/${wsId}/templates/${key}`, { name: name.trim() || undefined, start_date: date, project_id: projectId }))
    if (r) { await refresh(); onClose(); toast(`${name.trim() || t.name} is ready`); navigate(r.list_ids.length === 1 ? `/w/${wsId}/l/${r.list_ids[0]}` : `/w/${wsId}/p/${r.project_id}`) } else setBusy(false)
  }
  if (t) {
    return (
      <Dialog title={`${t.icon} ${t.name}`} description={t.blurb} onClose={onClose} footer={<><Button variant="ghost" className="mr-auto" onClick={() => setKey(null)}>All templates</Button><Button variant="primary" size="lg" disabled={busy} onClick={use}>{busy ? 'Setting up' : 'Use template'}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">{!into && <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.name} maxLength={120} className="field" /></Field>}
          <Field label="Start date" hint="Due dates are worked out from this day."><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="field" /></Field></div>
        <p className="label mb-2 mt-5">You get</p>
        <ul className="divide-y divide-line rounded-lg border border-line text-sm">{t.lists.map((l) => <li key={l.name} className="flex items-center gap-2.5 px-3 py-2.5"><span aria-hidden="true">{l.icon}</span><span className="flex-1 font-medium">{l.name}</span><span className="num text-muted">{l.count} items</span></li>)}</ul>
        {into && <p className="mt-3 text-sm text-muted">Added to {into.name}.</p>}
      </Dialog>
    )
  }
  return (
    <Dialog wide title="Templates" description="Start with the steps already written down. Everything can be changed afterwards." onClose={onClose}>
      {[...new Set(all.map((x) => x.group))].map((g) => <section key={g} className="mb-6 last:mb-0"><h3 className="label mb-2">{g}</h3><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{all.filter((x) => x.group === g).map((x) => <Card key={x.key} t={x} onPick={() => setKey(x.key)} />)}</div></section>)}
    </Dialog>
  )
}
