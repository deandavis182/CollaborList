import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from './store'
import { canAdmin, canWrite } from './constants'
import { matches, sortItems } from './query'

export const useMember = (id) => useStore((s) => s.members.find((m) => m.user_id === id))
// Go somewhere inside the current workspace: go('goals'), go(`l/${id}`), go('') for home.
export function useGo() {
  const navigate = useNavigate()
  return (path = '') => navigate(`/w/${useStore.getState().wsId}${path && `/${path}`}`)
}
export const useCanWrite = () => useStore((s) => canWrite(s.role))
export const useCanAdmin = () => useStore((s) => canAdmin(s.role))

export function useMedia(query) {
  const [hit, setHit] = useState(() => window.matchMedia?.(query).matches ?? false)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setHit(m.matches)
    on(); m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return hit
}
export const useIsMobile = () => useMedia('(max-width: 767px)')

export function useHotkey(handler) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const on = (e) => {
      const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"]')
      ref.current(e, Boolean(typing))
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
}

export function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

// Lists that count for a scope, leaving out archived lists and projects unless asked for directly.
export function activeListIds({ lists, projects }, { projectId } = {}) {
  const gone = new Set(projects.filter((p) => p.archived).map((p) => p.id))
  return Object.values(lists)
    .filter((l) => !l.archived && (projectId ? l.project_id === projectId : !gone.has(l.project_id)))
    .sort((a, b) => a.position - b.position || a.id - b.id).map((l) => l.id)
}

// Top-level items in a scope after filter and sort. Subtasks show under their parent instead.
export function useScopedItems(listIds, filter, sort, { flat = false } = {}) {
  const items = useStore((s) => s.items)
  return useMemo(() => {
    const allowed = new Set(listIds)
    const rows = Object.values(items).filter((i) => allowed.has(i.list_id) && (flat || i.parent_id == null || !items[i.parent_id]) && matches(i, filter))
    return sortItems(rows, sort)
  }, [items, listIds, filter, sort, flat])
}
