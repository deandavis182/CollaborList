import { forwardRef, isValidElement, useState } from 'react'
import * as Pop from '@radix-ui/react-popover'
import * as Dlg from '@radix-ui/react-dialog'
import * as Tip from '@radix-ui/react-tooltip'
import { Check, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { colorFor } from '../lib/constants'
import { addDays, fmt, fromDay, startOfWeek, toDay, today as todayFn } from '../lib/dates'

export * from './icons'
export const cx = (...a) => a.filter(Boolean).join(' ')

const VARIANTS = {
  primary: 'bg-brand text-brand-on hover:bg-brand/90 shadow-card',
  outline: 'border border-line bg-surface text-ink hover:bg-sunken',
  soft: 'bg-sunken text-ink hover:bg-line/70',
  ghost: 'text-muted hover:bg-sunken hover:text-ink',
  danger: 'bg-danger text-white hover:bg-danger/90',
}
const SIZES = { sm: 'h-8 px-2.5 text-sm gap-1.5', md: 'h-9 px-3.5 text-sm gap-2', lg: 'h-11 px-5 text-base gap-2' }
export const Button = forwardRef(function Button({ variant = 'outline', size = 'md', className, icon: Icon, children, ...props }, ref) {
  return (
    <button ref={ref} type="button" {...props} className={cx('inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-lg font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50', VARIANTS[variant], SIZES[size], className)}>
      {Icon && <Icon size={size === 'lg' ? 18 : 16} aria-hidden="true" />}{children}
    </button>
  )
})

export const IconButton = forwardRef(function IconButton({ label, icon: Icon, size = 18, className, active, children, ...props }, ref) {
  return (
    <Tooltip label={label}>
      <button ref={ref} type="button" aria-label={label} {...props} className={cx('relative grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors disabled:opacity-40', active ? 'bg-brand-soft text-brand-ink' : 'text-muted hover:bg-sunken hover:text-ink', className)}>
        {Icon && <Icon size={size} aria-hidden="true" />}{children}
      </button>
    </Tooltip>
  )
})

export function Tooltip({ label, children, side = 'bottom' }) {
  if (!label) return children
  return (
    <Tip.Root>
      <Tip.Trigger asChild>{children}</Tip.Trigger>
      <Tip.Portal><Tip.Content side={side} sideOffset={6} className="z-[80] max-w-64 animate-fade rounded-md bg-ink px-2 py-1 text-xs font-medium text-canvas shadow-pop">{label}</Tip.Content></Tip.Portal>
    </Tip.Root>
  )
}
export const TooltipProvider = ({ children }) => <Tip.Provider delayDuration={450} skipDelayDuration={200}>{children}</Tip.Provider>

export const personName = (m) => m?.name || m?.email?.split('@')[0] || 'Someone'
export function Avatar({ person, size = 24, online = false, className }) {
  if (!person) {
    return <span className={cx('grid shrink-0 place-items-center rounded-full border border-dashed border-faint/70', className)} style={{ width: size, height: size }} aria-hidden="true" />
  }
  const name = personName(person)
  return (
    <span className={cx('relative inline-grid shrink-0 select-none place-items-center rounded-full font-semibold text-white', className)} title={name}
      style={{ width: size, height: size, fontSize: size * 0.42, background: person.avatar_color || colorFor(person.email) }}>
      {name[0].toUpperCase()}
      {online && <span className="absolute -bottom-px -right-px rounded-full bg-[#2fbf71] ring-2 ring-surface" style={{ width: size * 0.3, height: size * 0.3 }}><span className="sr-only">online</span></span>}
    </span>
  )
}

export function Popover({ trigger, children, align = 'start', side = 'bottom', className, open, onOpenChange }) {
  const [inner, setInner] = useState(false)
  const isOpen = open ?? inner
  const change = onOpenChange ?? setInner
  return (
    <Pop.Root open={isOpen} onOpenChange={change}>
      <Pop.Trigger asChild>{trigger}</Pop.Trigger>
      <Pop.Portal>
        <Pop.Content align={align} side={side} sideOffset={6} collisionPadding={10}
          className={cx('scroll-slim z-[70] max-h-[var(--radix-popover-content-available-height)] min-w-48 animate-rise overflow-y-auto rounded-xl border border-line bg-raised p-1.5 text-ink shadow-pop outline-none', className)}>
          {typeof children === 'function' ? children(() => change(false)) : children}
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  )
}

export function MenuItem({ icon: Icon, children, onClick, selected, danger, hint, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cx('flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-sunken focus-visible:bg-sunken focus-visible:ring-0 disabled:opacity-40', danger && 'text-danger-ink')}>
      {Icon && (isValidElement(Icon) ? <span aria-hidden="true" className="inline-grid shrink-0 place-items-center">{Icon}</span> : <Icon size={16} className={danger ? '' : 'text-muted'} aria-hidden="true" />)}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="text-xs font-normal text-faint">{hint}</span>}
      {selected && <Check size={15} className="text-brand" aria-label="Selected" />}
    </button>
  )
}
export const MenuLabel = ({ children }) => <p className="px-2.5 pb-1 pt-2 text-xs font-semibold text-faint">{children}</p>
export const MenuLine = () => <div className="my-1.5 h-px bg-line" />

// Searchable single- or multi-select. options: { value, label, icon?, hint? }
export function Picker({ options, value, multi = false, onChange, close, placeholder = 'Search', onCreate, empty = 'Nothing found' }) {
  const [q, setQ] = useState('')
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase()))
  const isOn = (v) => (multi ? value.includes(v) : value === v)
  const choose = (v) => {
    if (multi) onChange(isOn(v) ? value.filter((x) => x !== v) : [...value, v])
    else { onChange(v); close?.() }
  }
  const canCreate = onCreate && q.trim() && !options.some((o) => o.label.toLowerCase() === q.trim().toLowerCase())
  return (
    <div className="w-60">
      {(options.length > 7 || onCreate) && (
        <label className="mb-1 flex items-center gap-2 border-b border-line px-2 pb-1.5">
          <Search size={14} className="text-faint" aria-hidden="true" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="w-full bg-transparent py-1 text-sm placeholder:text-faint"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (shown[0] && !canCreate) choose(shown[0].value); else if (canCreate) { onCreate(q.trim()); setQ('') } } }} />
        </label>
      )}
      <div className="scroll-slim max-h-72 overflow-y-auto">
        {shown.map((o) => <MenuItem key={o.value ?? 'none'} icon={o.icon} hint={o.hint} selected={isOn(o.value)} onClick={() => choose(o.value)}>{o.label}</MenuItem>)}
        {canCreate && <MenuItem onClick={() => { onCreate(q.trim()); setQ('') }}>Create “{q.trim()}”</MenuItem>}
        {!shown.length && !canCreate && <p className="px-2.5 py-3 text-sm text-faint">{empty}</p>}
      </div>
    </div>
  )
}

export function DateMenu({ value, onChange, close, min, clearLabel = 'No date' }) {
  const now = todayFn()
  const [month, setMonth] = useState(() => { const d = fromDay(value || now); return toDay(new Date(d.getFullYear(), d.getMonth(), 1)) })
  const pick = (d) => { onChange(d); close?.() }
  const first = startOfWeek(month)
  const move = (n) => { const d = fromDay(month); setMonth(toDay(new Date(d.getFullYear(), d.getMonth() + n, 1))) }
  const nextMonday = addDays(startOfWeek(now), 7)
  return (
    <div className="w-64 p-1">
      <div className="mb-2 grid grid-cols-2 gap-1">
        {[['Today', now], ['Tomorrow', addDays(now, 1)], ['Next week', nextMonday], [clearLabel, null]].map(([label, d]) => (
          <button key={label} type="button" onClick={() => pick(d)} className="flex h-8 items-center justify-between rounded-md px-2 text-sm font-medium hover:bg-sunken">
            {label}{d && <span className="text-xs text-faint">{fmt(d, { weekday: 'short' })}</span>}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-line pt-2">
        <span className="pl-2 text-sm font-semibold">{fmt(month, { month: 'long', year: 'numeric' })}</span>
        <span className="flex">
          <button type="button" aria-label="Previous month" onClick={() => move(-1)} className="grid h-8 w-8 place-items-center rounded-md hover:bg-sunken"><ChevronLeft size={16} /></button>
          <button type="button" aria-label="Next month" onClick={() => move(1)} className="grid h-8 w-8 place-items-center rounded-md hover:bg-sunken"><ChevronRight size={16} /></button>
        </span>
      </div>
      <div className="num mt-1 grid grid-cols-7 text-center text-sm">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="py-1 text-2xs font-semibold text-faint">{d}</span>)}
        {Array.from({ length: 42 }, (_, i) => addDays(first, i)).map((d) => (
          <button key={d} type="button" disabled={min && d < min} onClick={() => pick(d)} aria-label={fmt(d, { dateStyle: 'full' })} aria-pressed={d === value}
            className={cx('mx-auto grid h-8 w-8 place-items-center rounded-full disabled:opacity-30', d === value ? 'bg-brand font-semibold text-brand-on' : 'hover:bg-sunken', d.slice(0, 7) !== month.slice(0, 7) && 'text-faint', d === now && d !== value && 'font-bold text-brand')}>
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Dialog({ title, description, onClose, children, footer, wide, bare }) {
  return (
    <Dlg.Root open onOpenChange={(o) => !o && onClose()}>
      <Dlg.Portal>
        <Dlg.Overlay className="fixed inset-0 z-50 animate-fade bg-[#0b1512]/45" />
        <Dlg.Content aria-describedby={undefined} className={cx('fixed inset-x-0 bottom-0 z-[60] flex max-h-[92dvh] animate-sheet flex-col rounded-t-2xl border border-line bg-raised shadow-pop outline-none md:inset-x-auto md:bottom-auto md:left-1/2 md:top-[9vh] md:max-h-[82vh] md:w-[calc(100vw-3rem)] md:-translate-x-1/2 md:animate-fade md:rounded-2xl', wide ? 'md:max-w-3xl' : 'md:max-w-lg')}>
          {bare ? <Dlg.Title className="sr-only">{title}</Dlg.Title> : (
            <header className="flex items-start gap-3 px-5 pb-3 pt-5">
              <div className="min-w-0 flex-1">
                <Dlg.Title className="font-display text-xl font-semibold leading-tight">{title}</Dlg.Title>
                {description && <p className="mt-1 text-sm text-muted">{description}</p>}
              </div>
              <Dlg.Close asChild><button type="button" aria-label="Close" className="-mr-1.5 -mt-1 grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-sunken"><X size={18} /></button></Dlg.Close>
            </header>
          )}
          <div className={cx('scroll-slim min-h-0 flex-1 overflow-y-auto', !bare && 'px-5 pb-5')}>{children}</div>
          {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">{footer}</footer>}
        </Dlg.Content>
      </Dlg.Portal>
    </Dlg.Root>
  )
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 rounded-lg bg-sunken p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cx('flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm font-semibold transition-colors', value === o.value ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink')}>
          {o.icon && <o.icon size={15} aria-hidden="true" />}{o.label}
        </button>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-40', checked ? 'bg-brand' : 'bg-faint/50')}>
      <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  )
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-14 text-center">
      {Icon && <span className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand-ink"><Icon size={22} aria-hidden="true" /></span>}
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {children && <p className="mt-1.5 text-sm text-muted">{children}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  )
}

export const Field = ({ label, hint, children }) => (
  <label className="block"><span className="label mb-1.5 block">{label}</span>{children}{hint && <span className="mt-1.5 block text-xs text-faint">{hint}</span>}</label>
)

export function Swatches({ colors, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Color">
      {colors.map((c) => (
        <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={value === c} onClick={() => onChange(c)} style={{ background: c }}
          className={cx('grid h-8 w-8 place-items-center rounded-full text-white', value === c && 'ring-2 ring-ink ring-offset-2 ring-offset-raised')}>{value === c && <Check size={15} />}</button>
      ))}
    </div>
  )
}
export const ProgressBar = ({ value, color = 'rgb(var(--brand))', className }) => (
  <span className={cx('block h-1.5 overflow-hidden rounded-full bg-sunken', className)}><span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round(value * 100)}%`, background: color }} /></span>
)
export function Page({ title, subtitle, actions, children, wide }) {
  return (
    <div className={cx('mx-auto w-full px-4 pb-28 pt-5 md:px-8 md:pb-12 md:pt-7', wide ? 'max-w-[1400px]' : 'max-w-5xl')}>
      <header className="mb-6 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-60"><h1 className="font-display text-[1.7rem] font-semibold leading-tight">{title}</h1>{subtitle && <p className="mt-1 max-w-prose text-sm text-muted">{subtitle}</p>}</div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  )
}
