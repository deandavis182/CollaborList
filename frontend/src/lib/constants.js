export const STATUSES = ['To do', 'Doing', 'In review', 'Blocked', 'Done']
export const OPEN_STATUSES = STATUSES.slice(0, 4)

export const PRIORITIES = [
  { value: 4, label: 'Urgent' }, { value: 3, label: 'High' }, { value: 2, label: 'Medium' }, { value: 1, label: 'Low' }, { value: 0, label: 'No priority' },
]
export const priorityLabel = (p) => PRIORITIES.find((x) => x.value === p)?.label ?? 'No priority'

// Identity colours for projects, tags and people. Always shown beside a name, never alone.
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#0f4a96', '#0e6b54']
export const colorFor = (seed) => {
  const s = String(seed ?? '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export const ROLES = {
  owner: { label: 'Owner', hint: 'Full control, including deleting the workspace' },
  admin: { label: 'Admin', hint: 'Manages people, projects and lists' },
  member: { label: 'Member', hint: 'Creates and edits everything shared with the workspace' },
  guest: { label: 'Guest', hint: 'Can look and comment, but not change anything' },
}
export const canWrite = (role) => role === 'owner' || role === 'admin' || role === 'member'
export const canAdmin = (role) => role === 'owner' || role === 'admin'

export const REPEATS = [
  { label: 'Every day', unit: 'day', n: 1 }, { label: 'Every week', unit: 'week', n: 1 }, { label: 'Every 2 weeks', unit: 'week', n: 2 },
  { label: 'Every month', unit: 'month', n: 1 }, { label: 'Every 3 months', unit: 'month', n: 3 }, { label: 'Every year', unit: 'year', n: 1 },
]
export const repeatLabel = (unit, n) => (!unit ? '' : n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`)
