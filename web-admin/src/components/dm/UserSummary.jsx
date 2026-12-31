// Admin: who is allocated what, per user and project, broken up by frequency.
import React, { useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import toast from 'react-hot-toast'
import api from '../../utils/api'
import { TYPE_LABEL, DAYS_PER_WEEK, WEEKDAYS, dayNames } from '../../utils/dmReports'
import { Spinner } from './ui'

const FREQ = Object.keys(TYPE_LABEL)
const schedule = a => DAYS_PER_WEEK[a.task_type] ? dayNames(a.weekdays)
  : a.task_type === 'weekly' ? WEEKDAYS[a.weekday - 1]
  : a.task_type === 'daily' ? 'Mon – Sat'
  : a.task_type === 'monthly' ? '1st of month' : 'On set date'

// [{ id, name, list, projects: [{ id, name, list }] }]
function group(list) {
  const users = new Map()
  for (const a of list) {
    if (!users.has(a.user_id)) users.set(a.user_id, { id: a.user_id, name: a.user_name, list: [], projects: new Map() })
    const u = users.get(a.user_id)
    u.list.push(a)
    if (!u.projects.has(a.project_name)) u.projects.set(a.project_name, { name: a.project_name, list: [] })
    u.projects.get(a.project_name).list.push(a)
  }
  return [...users.values()].map(u => ({ ...u, projects: [...u.projects.values()] }))
}
const count = (list, f) => list.filter(a => a.task_type === f).length

const Cells = ({ list }) => <>
  {FREQ.map(f => <td key={f} className="px-3 py-2 text-center">{count(list, f) || <span className="text-slate-300">–</span>}</td>)}
  <td className="px-3 py-2 text-center font-bold">{list.length}</td>
</>

export default function UserSummary() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [user, setUser] = useState('')
  const [project, setProject] = useState('')
  const [open, setOpen] = useState('')

  useEffect(() => {
    // Paused allocations (inactive task, project or user) are not current work.
    api.get('/digital-marketing/assignments')
      .then(r => setRows(r.data.filter(a => a.live)))
      .catch(e => { setError(e.message || 'Could not load'); toast.error(e.message || 'Could not load') })
  }, [])

  if (error) return <div className="card p-8 text-center text-red-600">{error}</div>
  if (!rows) return <Spinner />

  const users = [...new Map(rows.map(a => [a.user_id, a.user_name])).entries()]
  const projects = [...new Set(rows.map(a => a.project_name))].sort()
  const shown = rows.filter(a => (!user || a.user_id === user) && (!project || a.project_name === project))
  const grouped = group(shown)

  const exportExcel = () => {
    const wb = XLSX.utils.book_new()
    const summary = grouped.flatMap(u => u.projects.map(p => ({
      User: u.name, Project: p.name, ...Object.fromEntries(FREQ.map(f => [TYPE_LABEL[f], count(p.list, f)])), Total: p.list.length,
    })))
    const tasks = shown.map(a => ({
      User: a.user_name, Project: a.project_name, Frequency: TYPE_LABEL[a.task_type], 'Task Type': a.category || 'Not set',
      Task: a.task_title, Qty: a.qty, Schedule: schedule(a), From: a.start_date,
    }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary), 'Summary')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tasks), 'Task list')
    XLSX.writeFile(wb, 'user-wise-assigned-tasks.xlsx')
  }

  return (
    <div className="space-y-4">
      <div className="card p-4 flex gap-3 flex-wrap items-end">
        <label><span className="dm-label">User</span>
          <select className="input" value={user} onChange={e => setUser(e.target.value)}>
            <option value="">All users</option>
            {users.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
        <label><span className="dm-label">Project</span>
          <select className="input" value={project} onChange={e => setProject(e.target.value)}>
            <option value="">All projects</option>
            {projects.map(p => <option key={p} value={p}>{p}</option>)}
          </select></label>
        <button className="btn-secondary" disabled={!shown.length} onClick={exportExcel}>Export Excel</button>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-xs uppercase text-slate-500 bg-slate-50">
            <th className="px-4 py-2 text-left">User / Project</th>
            {FREQ.map(f => <th key={f} className="px-3 py-2">{TYPE_LABEL[f]}</th>)}
            <th className="px-3 py-2">Total</th>
          </tr></thead>
          <tbody>
            {grouped.map(u => (
              <React.Fragment key={u.id}>
                <tr className="border-t border-slate-200 bg-indigo-50 font-semibold text-slate-800">
                  <td className="px-4 py-2">{u.name}</td><Cells list={u.list} />
                </tr>
                {u.projects.map(p => {
                  const key = `${u.id}|${p.name}`
                  return (
                    <React.Fragment key={key}>
                      <tr className="border-t border-slate-100">
                        <td className="px-4 py-2 pl-8">
                          <button className="text-left text-indigo-700 hover:underline" aria-expanded={open === key}
                            onClick={() => setOpen(open === key ? '' : key)}>{open === key ? '▾' : '▸'} {p.name}</button>
                        </td><Cells list={p.list} />
                      </tr>
                      {open === key && FREQ.filter(f => count(p.list, f)).map(f => (
                        <tr key={f} className="bg-slate-50">
                          <td colSpan={FREQ.length + 2} className="px-4 py-2 pl-12">
                            <p className="text-xs font-bold uppercase text-slate-500">{TYPE_LABEL[f]}</p>
                            {p.list.filter(a => a.task_type === f).map(a => (
                              <p key={a.id} className="text-slate-700">{a.task_title}
                                <span className="text-xs text-slate-500"> · {a.category || 'Not set'} · Qty {a.qty} · {schedule(a)}</span></p>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  )
                })}
              </React.Fragment>
            ))}
            {grouped.length > 0 && (
              <tr className="border-t-2 border-slate-300 font-bold"><td className="px-4 py-2">All</td><Cells list={shown} /></tr>
            )}
            {!grouped.length && <tr><td colSpan={FREQ.length + 2} className="px-4 py-8 text-center text-slate-500">No tasks allocated.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
