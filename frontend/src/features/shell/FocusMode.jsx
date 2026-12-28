import { useEffect, useRef, useState } from 'react'
import { Check, Pause, Play, X } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, toast, toggleDone, updateItem, useStore } from '../../lib/store'
import { childIndex } from '../../lib/query'
import { minutesLabel } from '../../lib/dates'
import { Button, Segmented, cx } from '../../ui'
import { CheckBox } from '../items/fields'

/** One task, full screen, with a timer. Time spent is logged to the task when you leave. */
export function FocusMode() {
  const id = useStore((s) => s.focusId)
  const item = useStore((s) => s.items[id])
  return item ? <Focus key={id} item={item} /> : null
}

function Focus({ item }) {
  const items = useStore((s) => s.items)
  const list = useStore((s) => s.lists[item.list_id])
  const [length, setLength] = useState(25)
  const [running, setRunning] = useState(true)
  const [elapsed, setElapsed] = useState(0) // seconds
  const since = useRef(Date.now()); const banked = useRef(0); const rung = useRef(false); const box = useRef(null)
  useEffect(() => { box.current?.focus(); if (item.status === 'To do') updateItem(item.id, { status: 'Doing' }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Measured from the clock, so a sleeping tab still counts correctly.
  useEffect(() => {
    if (!running) return undefined
    since.current = Date.now()
    const t = setInterval(() => setElapsed(banked.current + (Date.now() - since.current) / 1000), 500)
    return () => { clearInterval(t); banked.current += (Date.now() - since.current) / 1000 }
  }, [running])
  const left = length * 60 - elapsed
  useEffect(() => { if (left <= 0 && !rung.current) { rung.current = true; toast(`${length} minutes done. Take a short break.`, { ms: 9000 }) } }, [left, length])
  const leave = (done) => {
    const minutes = Math.round((running ? banked.current + (Date.now() - since.current) / 1000 : banked.current) / 60)
    if (minutes >= 1) attempt(async () => { await api.post(`/items/${item.id}/time`, { minutes }); toast(`${minutesLabel(minutes)} logged`) })
    if (done && !item.completed) toggleDone(item)
    useStore.setState({ focusId: null })
  }
  const kids = childIndex(items).get(item.id) || []
  const s = Math.abs(Math.round(left)); const R = 128; const C = 2 * Math.PI * R
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="Focus session" tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') leave(false); if (e.key === ' ' && e.target === box.current) { e.preventDefault(); setRunning(!running) } }}
      className="fixed inset-0 z-[65] flex animate-fade flex-col items-center overflow-y-auto bg-side px-6 py-8 text-side-ink">
      <div className="flex w-full max-w-3xl items-center justify-between"><span className="text-sm text-side-muted">{list?.name}</span><button type="button" onClick={() => leave(false)} className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-side-muted hover:bg-side-hover hover:text-side-ink"><X size={16} />End session</button></div>
      <div className="my-auto flex w-full max-w-xl flex-col items-center py-8 text-center">
        <h1 className="font-display text-2xl font-semibold leading-snug md:text-[2rem]">{item.text}</h1>
        <div className="relative my-9 grid h-72 w-72 place-items-center">
          <svg viewBox="0 0 280 280" className="absolute inset-0 -rotate-90" aria-hidden="true"><circle cx="140" cy="140" r={R} fill="none" stroke="rgb(var(--side-hover))" strokeWidth="10" /><circle cx="140" cy="140" r={R} fill="none" stroke="#f2a600" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - Math.max(0, Math.min(1, left / (length * 60))))} /></svg>
          <div><p className="num font-display text-6xl font-semibold" role="timer">{left < 0 && '+'}{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</p><p className="mt-1 text-sm text-side-muted">{left < 0 ? 'over time' : running ? 'remaining' : 'paused'}</p></div>
        </div>
        <div className="flex items-center gap-3"><button type="button" onClick={() => setRunning(!running)} aria-label={running ? 'Pause' : 'Resume'} className="grid h-12 w-12 place-items-center rounded-full bg-side-hover hover:bg-side-line">{running ? <Pause size={20} /> : <Play size={20} />}</button><Button size="lg" onClick={() => leave(true)} icon={Check} className="!border-0 !bg-sun !text-[#2a1c00]">Mark done</Button></div>
        <div className="mt-6 text-ink"><Segmented label="Length" value={length} onChange={(v) => { setLength(v); rung.current = false }} options={[15, 25, 50].map((v) => ({ value: v, label: `${v} min` }))} /></div>
        {kids.length > 0 && <ul className="mt-8 w-full space-y-1 rounded-xl bg-side-hover/60 p-3 text-left">{kids.map((k) => <li key={k.id} className="flex min-h-9 items-center gap-3 px-2"><CheckBox checked={k.completed} onChange={() => toggleDone(k)} label={`Done: ${k.text}`} /><span className={cx('text-sm', k.completed && 'line-through opacity-60')}>{k.text}</span></li>)}</ul>}
        {item.notes && <p className="mt-6 line-clamp-6 w-full whitespace-pre-wrap text-left text-sm text-side-muted">{item.notes}</p>}
      </div>
    </div>
  )
}
