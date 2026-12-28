import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { attempt, reloadList, useStore } from '../../lib/store'
import { Button, Dialog, Field } from '../../ui'

const TYPES = { text: 'Text', number: 'Number', money: 'Money', status: 'Choice', date: 'Date', person: 'Person', checkbox: 'Checkbox', url: 'Link' }

export function FieldManager({ list: initial, onClose }) {
  const list = useStore((s) => s.lists[initial.id]) || initial
  const [label, setLabel] = useState('')
  const [type, setType] = useState('text')
  const [options, setOptions] = useState('')
  const done = () => reloadList(list.id)
  const add = (e) => {
    e.preventDefault()
    // A stable key that cannot collide with an existing column.
    const base = label.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 60) || 'field'
    let key = base; let n = 2
    while (list.field_defs.some((d) => d.key === key)) key = `${base}_${n++}`
    const config = type === 'money' ? { unit: '$' } : type === 'status' ? { options: options.split(',').map((o) => o.trim()).filter(Boolean) } : {}
    attempt(async () => { await api.post(`/lists/${list.id}/field-defs`, { key, label: label.trim(), type: type === 'money' ? 'number' : type, config, position: list.field_defs.length }); setLabel(''); setOptions(''); done() })
  }
  const preset = (p) => attempt(async () => { await api.post(`/lists/${list.id}/field-presets`, { preset: p }); done() })
  return (
    <Dialog title="Custom fields" description={`Extra columns for ${list.name}. The first four show in the list; numbers add up at the bottom.`} onClose={onClose}>
      {list.field_defs.length > 0 && <ul className="mb-5 divide-y divide-line rounded-lg border border-line">{list.field_defs.map((d) => (
        <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm"><span className="font-medium">{d.label || d.key}</span><span className="text-muted">{d.type === 'number' && d.config?.unit === '$' ? 'Money' : TYPES[d.type]}{d.config?.options ? `: ${d.config.options.join(', ')}` : ''}</span>
          <button type="button" aria-label={`Delete field ${d.label}`} onClick={() => attempt(async () => { await api.del(`/field-defs/${d.id}`); done() })} className="ml-auto grid h-8 w-8 place-items-center rounded-md text-faint hover:text-danger-ink"><Trash2 size={15} /></button></li>))}</ul>}
      <form onSubmit={add} className="space-y-3">
        <div className="grid grid-cols-2 gap-3"><Field label="Name"><input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} className="field" placeholder="Cost" /></Field>
          <Field label="Type"><select value={type} onChange={(e) => setType(e.target.value)} className="field">{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field></div>
        {type === 'status' && <Field label="Choices" hint="Separate with commas"><input value={options} onChange={(e) => setOptions(e.target.value)} className="field" placeholder="Estimated, Booked, Paid" /></Field>}
        <Button type="submit" variant="primary" disabled={!label.trim() || (type === 'status' && !options.trim())}>Add field</Button>
      </form>
      <p className="label mb-2 mt-6">Or start from a set</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => preset('budget')}>Budget: cost and payment</Button><Button size="sm" onClick={() => preset('guests')}>Guest list: party size and RSVP</Button></div>
    </Dialog>
  )
}
