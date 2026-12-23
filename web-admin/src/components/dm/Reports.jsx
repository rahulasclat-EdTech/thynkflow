import React, { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import * as XLSX from 'xlsx'
import api from '../../utils/api'
import { useAuth } from '../../context/AuthContext'
import { GROUPS, TYPE_LABEL, TASK_TYPES, STATE_META, state, doneQty, summarise, repeatKey, fmt, fmtDay, addDays, mondayOf } from '../../utils/dmReports'
import { Badge, Links, Spinner } from './ui'

const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

const VIEWS = [
  ...Object.entries(GROUPS).map(([k, g]) => [k, g.label]),
  ['completed', 'Completion list'], ['pending', 'Pending list'], ['repeat', 'Repeat pending'],
]

function DetailTable({ rows, today, missed, onCancel }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
          {['Due date', 'User', 'Project / Task', 'Task Type', 'Frequency', 'Qty done', 'Status', 'Completed on', 'Comment & links'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}
          {onCancel && <th />}
        </tr></thead>
        <tbody>
          {rows.map(r => {
            const st = state(r, today)
            const rep = (st === 'overdue' || st === 'due') && missed.get(repeatKey(r))
            return (
              <tr key={r.id} className={`border-t border-slate-100 align-top ${rep ? 'bg-red-50' : ''}`}>
                <td className="px-3 py-2 whitespace-nowrap">{fmtDay(r.due_date)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{r.user_name}</td>
                <td className="px-3 py-2"><span className="text-slate-500">{r.project_name}</span><br />{r.task_title}</td>
                <td className="px-3 py-2">{r.category || '—'}</td>
                <td className="px-3 py-2 whitespace-nowrap">{TYPE_LABEL[r.task_type]}</td>
                <td className="px-3 py-2 whitespace-nowrap">{doneQty(r)} / {r.qty}</td>
                <td className="px-3 py-2 space-y-1">
                  <Badge cls={STATE_META[st].cls}>{STATE_META[st].label}</Badge>
                  {r.status === 'in_progress' && <><br /><Badge cls="bg-indigo-100 text-indigo-700">In progress</Badge></>}
                  {rep && <><br /><Badge cls="bg-red-600 text-white">Repeat ×{rep}</Badge></>}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">{fmt(r.completed_date)}</td>
                <td className="px-3 py-2 min-w-[200px]"><span className="whitespace-pre-wrap">{r.comment || '—'}</span><Links links={r.links} /></td>
                {onCancel && <td className="px-3 py-2">{r.status !== 'completed' && <button className="text-xs text-red-600 hover:underline" onClick={() => onCancel(r)}>Cancel</button>}</td>}
              </tr>
            )
          })}
          {!rows.length && <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-500">Nothing to show for this period.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

export default function Reports() {
  const { isAdmin } = useAuth()
  const today0 = todayIST()
  const [filters, setFilters] = useState({ from: `${today0.slice(0, 7)}-01`, to: today0, user_id: '', project_id: '', category: '' })
  const [view, setView] = useState(isAdmin ? 'user' : 'day')
  const [data, setData] = useState(null)
  const [users, setUsers] = useState([])
  const [projects, setProjects] = useState([])
  const [expanded, setExpanded] = useState(null)

  useEffect(() => {
    api.get('/digital-marketing/projects').then(r => setProjects(r.data)).catch(() => {})
    if (isAdmin) api.get('/users').then(r => setUsers(r.data)).catch(() => {})
  }, [isAdmin])

  const load = useCallback(async () => {
    if (!filters.from || !filters.to || filters.from > filters.to) return
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v))
      setData(await api.get('/digital-marketing/report', { params }))
    } catch (err) { toast.error(err.message || 'Could not load report') }
  }, [filters])
  useEffect(() => { load() }, [load])

  const set = patch => { setFilters(f => ({ ...f, ...patch })); setExpanded(null) }
  const presets = [
    ['Today', today0, today0],
    ['This week', mondayOf(today0), addDays(mondayOf(today0), 5)],
    ['This month', `${today0.slice(0, 7)}-01`, today0],
    ['Last 3 months', `${addDays(`${today0.slice(0, 7)}-01`, -45).slice(0, 7)}-01`, today0],
  ]

  if (!data) return <Spinner />
  const { rows, today, repeats } = { rows: data.data, today: data.today, repeats: data.repeats }
  const missed = new Map(repeats.map(r => [repeatKey(r), r.missed]))
  const overall = summarise(rows.map(r => ({ ...r })), 'user', today)
    .reduce((a, s) => ({ total: a.total + s.total, completed: a.completed + s.completed, pending: a.pending + s.pending, overdue: a.overdue + s.overdue }),
      { total: 0, completed: 0, pending: 0, overdue: 0 })
  const isGroup = !!GROUPS[view]
  const summary = isGroup ? summarise(rows, view, today) : []
  const list = view === 'completed' ? rows.filter(r => r.status === 'completed')
    : view === 'pending' ? rows.filter(r => r.status !== 'completed' && r.due_date <= today) : []

  const cancel = async r => {
    if (!window.confirm(`Cancel "${r.task_title}" for ${r.user_name} on ${fmtDay(r.due_date)}? It will be removed from reports.`)) return
    try { await api.patch(`/digital-marketing/instances/${r.id}/cancel`); toast.success('Cancelled'); load() }
    catch (err) { toast.error(err.message || 'Could not cancel') }
  }

  const detailSheet = items => items.map(r => ({
    'Due date': r.due_date, User: r.user_name, Project: r.project_name, Task: r.task_title, 'Task Type': r.category || '', Frequency: TYPE_LABEL[r.task_type], 'Qty target': r.qty, 'Qty done': doneQty(r),
    Status: STATE_META[state(r, today)].label, 'Completed on': r.completed_date || '', Comment: r.comment || '',
    Links: (r.links || []).join('\n'), 'Times missed (repeat)': r.status !== 'completed' ? missed.get(repeatKey(r)) || '' : '',
  }))

  const exportExcel = () => {
    const wb = XLSX.utils.book_new()
    // Stop text beginning with = + - @ being read as a formula.
    const safe = list => list.map(o => Object.fromEntries(Object.entries(o).map(([k, v]) =>
      [k, typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v])))
    const add = (name, sheet) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(safe(sheet)), name)
    const repeatSheet = repeats.map(r => ({ User: r.user_name, Project: r.project_name, Task: r.task_title, 'Task Type': r.category || '', Frequency: TYPE_LABEL[r.task_type], 'Times missed': r.missed, 'First missed': r.oldest, 'Last missed': r.latest }))
    if (isGroup) {
      add(GROUPS[view].label, summary.map(s => ({ [GROUPS[view].head]: s.name, Total: s.total, Completed: s.completed, 'Done late': s.late, Pending: s.pending, Overdue: s.overdue, Upcoming: s.upcoming, 'Qty target': s.qty, 'Qty done': s.done, 'Completion %': s.pct ?? '' })))
      add('Detail', detailSheet(rows))
    } else if (view === 'repeat') add('Repeat pending', repeatSheet)
    else add(view === 'completed' ? 'Completed' : 'Pending', detailSheet(list))
    XLSX.writeFile(wb, `digital-marketing-${view}-${filters.from}-to-${filters.to}.xlsx`)
  }

  return (
    <div className="space-y-4">
      <div className="card p-4 flex gap-3 flex-wrap items-end">
        <label><span className="dm-label">From</span><input type="date" className="input" value={filters.from} onChange={e => set({ from: e.target.value })} /></label>
        <label><span className="dm-label">To</span><input type="date" className="input" value={filters.to} onChange={e => set({ to: e.target.value })} /></label>
        {isAdmin && <label><span className="dm-label">User</span>
          <select className="input" value={filters.user_id} onChange={e => set({ user_id: e.target.value })}>
            <option value="">All users</option>{users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select></label>}
        <label><span className="dm-label">Project</span>
          <select className="input" value={filters.project_id} onChange={e => set({ project_id: e.target.value })}>
            <option value="">All projects</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
        <label><span className="dm-label">Task Type</span>
          <select className="input" value={filters.category} onChange={e => set({ category: e.target.value })}>
            <option value="">All task types</option>{TASK_TYPES.map(c => <option key={c} value={c}>{c}</option>)}
          </select></label>
        <div className="flex gap-1 flex-wrap">
          {presets.map(([label, from, to]) => <button key={label} className="btn-secondary" onClick={() => set({ from, to })}>{label}</button>)}
        </div>
        <button className="btn-primary ml-auto" onClick={exportExcel}>⬇ Excel</button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          ['Total tasks', overall.total, 'text-slate-800'], ['Completed', overall.completed, 'text-green-600'],
          ['Pending', overall.pending, 'text-amber-600'], ['Overdue', overall.overdue, 'text-red-600'],
          ['Repeat pending', repeats.length, 'text-red-700'],
        ].map(([label, value, cls]) => (
          <div key={label} className="card p-4">
            <p className="text-xs font-semibold text-slate-500 uppercase">{label}</p>
            <p className={`text-2xl font-bold ${cls}`}>{value}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-2 flex-wrap">
        {VIEWS.map(([k, label]) => (
          <button key={k} onClick={() => { setView(k); setExpanded(null) }}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${view === k ? (k === 'repeat' ? 'bg-red-600 text-white' : 'bg-indigo-600 text-white') : 'bg-white border border-slate-200 text-slate-600'}`}>{label}</button>
        ))}
      </div>

      <div className="card overflow-hidden">
        {isGroup && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
                {[GROUPS[view].head, 'Total', 'Completed', 'Done late', 'Pending', 'Overdue', 'Upcoming', 'Qty done', 'Completion'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}
              </tr></thead>
              <tbody>
                {summary.map(s => (
                  <React.Fragment key={s.key}>
                    <tr className="border-t border-slate-100 cursor-pointer hover:bg-slate-50" onClick={() => setExpanded(expanded === s.key ? null : s.key)}>
                      <td className="px-3 py-2 font-medium text-slate-800">
                        <button aria-expanded={expanded === s.key} className="text-left">{expanded === s.key ? '▾' : '▸'} {s.name}</button>
                        {s.rows.some(r => r.status !== 'completed' && r.due_date <= today && missed.has(repeatKey(r))) && <span className="ml-2"><Badge cls="bg-red-600 text-white">Repeat</Badge></span>}
                      </td>
                      <td className="px-3 py-2">{s.total}</td>
                      <td className="px-3 py-2 text-green-700">{s.completed}</td>
                      <td className="px-3 py-2 text-amber-700">{s.late}</td>
                      <td className="px-3 py-2">{s.pending}</td>
                      <td className={`px-3 py-2 ${s.overdue ? 'text-red-600 font-bold' : ''}`}>{s.overdue}</td>
                      <td className="px-3 py-2 text-slate-500">{s.upcoming}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{s.done} / {s.qty}</td>
                      <td className="px-3 py-2 w-40">
                        {s.pct === null ? '—' : (
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full"><div className="h-full rounded-full bg-green-500" style={{ width: `${s.pct}%` }} /></div>
                            <span className="text-xs font-semibold w-9">{s.pct}%</span>
                          </div>
                        )}
                      </td>
                    </tr>
                    {expanded === s.key && (
                      <tr><td colSpan={9} className="p-3 bg-slate-50/60">
                        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                          <DetailTable rows={s.rows} today={today} missed={missed} onCancel={isAdmin ? cancel : null} />
                        </div>
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
                {!summary.length && <tr><td colSpan={9} className="px-3 py-8 text-center text-slate-500">Nothing to show for this period.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        {(view === 'completed' || view === 'pending') && <DetailTable rows={list} today={today} missed={missed} onCancel={view === 'pending' && isAdmin ? cancel : null} />}
        {view === 'repeat' && (
          <div className="overflow-x-auto">
            <p className="px-3 py-2 text-xs text-slate-500">Same task missed 2 or more times by the same user and still open. Counts all dates, not only the range above.</p>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
                {['User', 'Project / Task', 'Task Type', 'Frequency', 'Times missed', 'First missed', 'Last missed'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}
              </tr></thead>
              <tbody>
                {repeats.map(r => (
                  <tr key={repeatKey(r)} className="border-t border-red-100 bg-red-50">
                    <td className="px-3 py-2 font-medium">{r.user_name}</td>
                    <td className="px-3 py-2">{r.project_name} · {r.task_title}</td>
                    <td className="px-3 py-2">{r.category || '—'}</td>
                    <td className="px-3 py-2">{TYPE_LABEL[r.task_type]}</td>
                    <td className="px-3 py-2"><Badge cls="bg-red-600 text-white">×{r.missed}</Badge></td>
                    <td className="px-3 py-2">{fmtDay(r.oldest)}</td>
                    <td className="px-3 py-2">{fmtDay(r.latest)}</td>
                  </tr>
                ))}
                {!repeats.length && <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-500">No repeat pending tasks.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
