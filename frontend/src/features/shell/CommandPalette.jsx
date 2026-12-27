import { useEffect, useMemo, useRef, useState } from 'react'
import { ChartNoAxesColumn, CircleCheckBig, FolderKanban, Gauge, House, Inbox, LayoutTemplate, List, Moon, Plus, Search, Settings, Target, Trash2, UserPlus, UsersRound, Zap } from 'lucide-react'
import { api } from '../../lib/api'
import { openDialog, openItem, setTheme, upsertItems, useStore } from '../../lib/store'
import { useCanAdmin, useCanWrite, useDebounced, useGo } from '../../lib/hooks'
import { Dialog, StatusIcon, cx } from '../../ui'

export function CommandPalette({ onClose }) {
  const { items, lists, projects, wsId } = useStore()
  const write = useCanWrite(); const admin = useCanAdmin()
  const go = useGo()
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [older, setOlder] = useState([])
  const box = useRef(null)
  const term = q.trim().toLowerCase()
  const slow = useDebounced(term, 250)
  // Work finished long ago is not in memory, so ask the server too.
  useEffect(() => {
    if (slow.length < 3) { setOlder([]); return undefined }
    let gone = false
    api.get(`/workspaces/${wsId}/search?q=${encodeURIComponent(slow)}`).then((r) => !gone && setOlder(r)).catch(() => !gone && setOlder([]))
    return () => { gone = true }
  }, [slow, wsId])

  const results = useMemo(() => {
    const words = term.split(/\s+/)
    const hit = (s) => words.every((w) => s.toLowerCase().includes(w))
    const page = (label, path, icon) => ({ label, icon, run: () => go(path) })
    const pages = [page('Home', '', House), page('My tasks', 'mine', CircleCheckBig), page('Inbox', 'inbox', Inbox), page('Insights', 'insights', ChartNoAxesColumn), page('Workload', 'workload', Gauge), page('Goals', 'goals', Target), page('Automations', 'automations', Zap), page('People', 'people', UsersRound), page('Settings', 'settings', Settings), page('Trash', 'trash', Trash2)]
    const actions = [
      ...(write ? [{ label: 'Add a task', icon: Plus, run: () => openDialog('quick-add') }, { label: 'New list', icon: List, run: () => openDialog('new-list') }, { label: 'New project', icon: FolderKanban, run: () => openDialog('project') }, { label: 'Start from a template', icon: LayoutTemplate, run: () => openDialog('templates') }] : []),
      ...(admin ? [{ label: 'Invite people', icon: UserPlus, run: () => openDialog('invite') }] : []),
      { label: 'Switch light or dark', icon: Moon, run: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') },
    ]
    const places = [...projects.map((p) => ({ label: p.name, hint: 'Project', icon: FolderKanban, run: () => go(`p/${p.id}`) })), ...Object.values(lists).map((l) => ({ label: l.name, hint: projects.find((p) => p.id === l.project_id)?.name || 'Shared', icon: List, run: () => go(`l/${l.id}`) }))]
    if (!term) return [{ title: 'Do', rows: actions }, { title: 'Go to', rows: pages }]
    const known = Object.values(items).filter((i) => i.id > 0 && hit(i.text)).sort((a, b) => a.completed - b.completed || b.text.toLowerCase().startsWith(term) - a.text.toLowerCase().startsWith(term) || b.id - a.id)
    const extra = older.filter((o) => !known.some((k) => k.id === o.id))
    const rows = [...known, ...extra].slice(0, 12).map((i) => ({ key: i.id, label: i.text, hint: lists[i.list_id]?.name, status: i.status, run: () => { if (!items[i.id]) upsertItems([i]); openItem(i.id) } }))
    const commands = [...actions, ...pages].filter((p) => hit(p.label)).slice(0, 5)
    const named = commands.filter((p) => p.label.toLowerCase().startsWith(term)) // typed its name, so it goes first
    return [{ title: 'Go to', rows: named }, { title: 'Lists and projects', rows: places.filter((p) => hit(p.label)).slice(0, 5) }, { title: 'Items', rows }, { title: 'Actions', rows: commands.filter((p) => !named.includes(p)) }].filter((g) => g.rows.length)
  }, [term, items, lists, projects, older, write, admin]) // eslint-disable-line react-hooks/exhaustive-deps
  const flat = results.flatMap((g) => g.rows)
  const cur = Math.min(at, flat.length - 1)
  const run = (r) => { onClose(); r.run() } // close first: some actions open another dialog
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [cur])
  let n = -1
  return (
    <Dialog bare title="Search and commands" onClose={onClose}>
      <label className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line bg-raised px-4"><Search size={18} className="text-faint" aria-hidden="true" />
        <input autoFocus role="combobox" aria-expanded="true" aria-controls="palette" aria-activedescendant={flat.length ? `cmd-${cur}` : undefined} value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} placeholder="Find anything, or type a command" aria-label="Search" className="h-full flex-1 bg-transparent text-lg placeholder:text-faint"
          onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((cur + 1) % flat.length) } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((cur - 1 + flat.length) % flat.length) } if (e.key === 'Enter' && flat[cur]) { e.preventDefault(); run(flat[cur]) } }} /></label>
      <div ref={box} id="palette" role="listbox" aria-label="Results" className="min-h-40 p-2">
        {results.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}><p className="px-2.5 pb-1 pt-2 text-xs font-semibold text-faint">{g.title}</p>
            {g.rows.map((r) => { n += 1; const i = n; return <div key={r.key ?? `${r.label}${r.hint}`} id={`cmd-${i}`} role="option" aria-selected={i === cur} onPointerMove={() => i !== cur && setAt(i)} onClick={() => run(r)} className={cx('flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-sm font-medium', i === cur && 'bg-brand-soft text-brand-ink')}>{r.status ? <StatusIcon status={r.status} /> : <r.icon size={16} className="text-muted" />}<span className="min-w-0 flex-1 truncate">{r.label}</span>{r.hint && <span className="max-w-40 truncate text-xs font-normal text-faint">{r.hint}</span>}</div> })}</div>
        ))}
        {!flat.length && <p className="py-12 text-center text-sm text-muted">Nothing matches “{q.trim()}”.</p>}
      </div>
    </Dialog>
  )
}
