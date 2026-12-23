// Shared helpers for the Digital Marketing screens. Dates are 'YYYY-MM-DD'.

export const TYPE_LABEL = { daily: 'Daily', weekly: 'Weekly', twice_weekly: 'Twice weekly', thrice_weekly: 'Thrice weekly', monthly: 'Monthly', as_required: 'As required' }
// Keep in step with CATEGORIES in backend/src/routes/digital_marketing.js.
export const TASK_TYPES = ['Creative Design', 'Blog Writing', 'Posting', 'SEO Activity', 'Website Activity', 'Report', 'Blog Posting', 'Blog Sharing']
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const DAYS_PER_WEEK = { twice_weekly: 2, thrice_weekly: 3 }
export const dayNames = days => (days || []).map(d => WEEKDAYS[d - 1].slice(0, 3)).join(', ')

const parse = s => new Date(`${s}T00:00:00Z`)
export const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export const mondayOf = s => addDays(s, -((parse(s).getUTCDay() + 6) % 7))
export const fmt = (s, opts = { day: '2-digit', month: 'short', year: 'numeric' }) =>
  s ? parse(s).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' }) : '—'
export const fmtDay = s => fmt(s, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })

// Entries completed before qty existed count as fully done.
export const doneQty = r => r.done_qty ?? (r.status === 'completed' ? r.qty : 0)

// completed | late | overdue | due | upcoming
export function state(row, today) {
  if (row.status === 'completed') return row.completed_date > row.due_date ? 'late' : 'completed'
  if (row.due_date < today) return 'overdue'
  return row.due_date === today ? 'due' : 'upcoming'
}

export const STATE_META = {
  completed: { label: 'Completed',    cls: 'bg-green-100 text-green-700' },
  late:      { label: 'Done late',    cls: 'bg-amber-100 text-amber-700' },
  overdue:   { label: 'Overdue',      cls: 'bg-red-100 text-red-700' },
  due:       { label: 'Due today',    cls: 'bg-blue-100 text-blue-700' },
  upcoming:  { label: 'Upcoming',     cls: 'bg-slate-100 text-slate-600' },
}

export const repeatKey = r => `${r.user_id}:${r.task_id}`

export const GROUPS = {
  user:    { label: 'User wise',    head: 'User',    key: r => r.user_id,    name: r => r.user_name },
  task:    { label: 'Task wise',    head: 'Task',    key: r => r.task_id,    name: r => `${r.project_name} · ${r.task_title}` },
  project: { label: 'Project wise', head: 'Project', key: r => r.project_id, name: r => r.project_name },
  category: { label: 'Task Type wise', head: 'Task Type', key: r => r.category || '', name: r => r.category || 'Not set' },
  day:     { label: 'Day wise',     head: 'Date',    key: r => r.due_date,   name: r => fmtDay(r.due_date), byDate: true },
  week:    { label: 'Week wise',    head: 'Week',    key: r => mondayOf(r.due_date),
             name: r => `${fmt(mondayOf(r.due_date), { day: '2-digit', month: 'short' })} – ${fmt(addDays(mondayOf(r.due_date), 5))}`, byDate: true },
  month:   { label: 'Monthly',      head: 'Month',   key: r => r.due_date.slice(0, 7),
             name: r => fmt(r.due_date, { month: 'long', year: 'numeric' }), byDate: true },
}

// Totals per group. `pending` = due today or earlier and not completed.
// Upcoming work is shown separately and does not lower the completion %.
export function summarise(rows, groupKey, today) {
  const g = GROUPS[groupKey]
  const map = new Map()
  for (const r of rows) {
    const k = g.key(r)
    if (!map.has(k)) map.set(k, { key: k, name: g.name(r), total: 0, completed: 0, late: 0, pending: 0, overdue: 0, upcoming: 0, qty: 0, done: 0, rows: [] })
    const s = map.get(k)
    const st = state(r, today)
    s.total++
    s.qty += r.qty
    s.done += doneQty(r)
    s.rows.push(r)
    if (st === 'completed' || st === 'late') s.completed++
    if (st === 'late') s.late++
    if (st === 'due' || st === 'overdue') s.pending++
    if (st === 'overdue') s.overdue++
    if (st === 'upcoming') s.upcoming++
  }
  const list = [...map.values()].map(s => ({
    ...s, pct: s.completed + s.pending ? Math.round((s.completed * 100) / (s.completed + s.pending)) : null,
  }))
  return list.sort((a, b) => g.byDate ? String(b.key).localeCompare(String(a.key)) : a.name.localeCompare(b.name))
}
