import React, { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../utils/api'
import { TYPE_LABEL, TASK_TYPES, WEEKDAYS, DAYS_PER_WEEK, dayNames, fmt } from '../../utils/dmReports'
import { Badge, CheckList, DayPicker, Spinner } from './ui'

const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

export default function Allocation() {
  const [rows, setRows] = useState(null)
  const [tasks, setTasks] = useState([])
  const [users, setUsers] = useState([])
  const [taskIds, setTaskIds] = useState([])
  const [userIds, setUserIds] = useState([])
  const [start, setStart] = useState(todayIST())
  const [due, setDue] = useState(todayIST())
  const [weekday, setWeekday] = useState(1)
  const [taskDays, setTaskDays] = useState({})
  const [projectIds, setProjectIds] = useState([])
  const [category, setCategory] = useState('')
  const [userFilter, setUserFilter] = useState('')
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(null) // { id, days } while changing twice / thrice days

  const load = useCallback(async () => {
    try {
      const [a, t, u] = await Promise.all([
        api.get('/digital-marketing/assignments'), api.get('/digital-marketing/tasks'), api.get('/users'),
      ])
      setRows(a.data)
      setTasks(t.data.filter(x => x.is_active && x.project_active))
      setUsers(u.data.filter(x => x.is_active))
    } catch (err) { toast.error(err.message || 'Could not load'); setRows([]) }
  }, [])
  useEffect(() => { load() }, [load])
  if (!rows) return <Spinner />

  // No project ticked means all projects.
  const matches = (t, projects, type) => (!projects.length || projects.includes(t.project_id)) && (!type || t.category === type)
  const projects = [...new Map(tasks.map(t => [t.project_id, { id: t.project_id, label: t.project_name }])).values()]
  const visible = tasks.filter(t => matches(t, projectIds, category))

  // Changing a filter unticks tasks it hides, so nothing unseen gets allocated.
  const applyFilter = (nextProjects, nextType) => {
    setProjectIds(nextProjects)
    setCategory(nextType)
    setTaskIds(ids => tasks.filter(t => ids.includes(t.id) && matches(t, nextProjects, nextType)).map(t => t.id))
  }

  const chosen = visible.filter(t => taskIds.includes(t.id))
  const has = type => chosen.some(t => t.task_type === type)

  const multi = chosen.filter(t => DAYS_PER_WEEK[t.task_type])
  const daysFor = t => taskDays[t.id] || t.weekdays || []

  const allocate = async () => {
    const short = multi.find(t => daysFor(t).length !== DAYS_PER_WEEK[t.task_type])
    if (short) return toast.error(`Select ${DAYS_PER_WEEK[short.task_type]} days for "${short.title}"`)
    setSaving(true)
    try {
      const res = await api.post('/digital-marketing/assignments', { task_ids: taskIds, user_ids: userIds, start_date: start, due_date: due, weekday, task_days: Object.fromEntries(multi.map(t => [t.id, daysFor(t)])) })
      toast.success(`${res.created} allocated${res.skipped ? `, ${res.skipped} already existed` : ''}`)
      setTaskIds([]); setUserIds([]); setTaskDays({}); load()
    } catch (err) { toast.error(err.message || 'Could not allocate') }
    finally { setSaving(false) }
  }

  const changeDays = async (row, body) => {
    try { await api.put(`/digital-marketing/assignments/${row.id}`, body); toast.success('Days changed'); setEditing(null); load() }
    catch (err) { toast.error(err.message || 'Could not change') }
  }
  const stop = async row => {
    if (!window.confirm(`Stop "${row.task_title}" for ${row.user_name}? Past entries stay in reports.`)) return
    try { await api.delete(`/digital-marketing/assignments/${row.id}`); toast.success('Stopped'); load() }
    catch (err) { toast.error(err.message || 'Could not stop') }
  }

  const shown = rows.filter(r => !userFilter || r.user_id === userFilter)

  return (
    <div className="space-y-5">
      <div className="card p-5 space-y-4">
        <h3 className="font-bold text-slate-700">Allocate tasks to users</h3>
        <CheckList title="Projects" items={projects} selected={projectIds} onChange={ids => applyFilter(ids, category)} compact />
        <label className="block max-w-xs">
          <span className="dm-label">Task Type</span>
          <select className="input" value={category} onChange={e => applyFilter(projectIds, e.target.value)}>
            <option value="">All task types</option>
            {TASK_TYPES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div className="grid md:grid-cols-2 gap-4">
          <CheckList title="Tasks" selected={taskIds} onChange={setTaskIds}
            items={visible.map(t => ({ id: t.id, label: `${t.project_name} · ${t.title} (${[t.category, TYPE_LABEL[t.task_type], `Qty ${t.qty}`].filter(Boolean).join(', ')})` }))} />
          <CheckList title="Users" selected={userIds} onChange={setUserIds} items={users.map(u => ({ id: u.id, label: u.name }))} />
        </div>
        {multi.map(t => (
          <DayPicker key={t.id} label={`${t.project_name} · ${t.title}`} count={DAYS_PER_WEEK[t.task_type]} value={daysFor(t)}
            onChange={days => setTaskDays(d => ({ ...d, [t.id]: days }))} />
        ))}
        <div className="flex gap-4 flex-wrap items-end">
          <label><span className="dm-label">Start date</span>
            <input type="date" className="input" min={todayIST()} value={start} onChange={e => { setStart(e.target.value); if (due < e.target.value) setDue(e.target.value) }} /></label>
          {has('weekly') && <label><span className="dm-label">Weekly tasks on</span>
            <select className="input" value={weekday} onChange={e => setWeekday(Number(e.target.value))}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
            </select></label>}
          {has('as_required') && <label><span className="dm-label">“As required” due date</span>
            <input type="date" className="input" min={todayIST()} value={due} onChange={e => setDue(e.target.value)} /></label>}
          <button className="btn-primary" disabled={saving || !taskIds.length || !userIds.length} onClick={allocate}>{saving ? 'Allocating…' : 'Allocate'}</button>
        </div>
        <p className="text-xs text-slate-500">
          Daily: Monday to Saturday. Weekly: the chosen day (Monday by default). Twice / thrice weekly: the selected days, every week. Monthly: the 1st, or the 2nd when the 1st is a Sunday.
          If that date has already passed this week or month, the first entry comes in the next one.
        </p>
      </div>

      <div className="card overflow-hidden">
        <div className="p-4 flex justify-between items-center gap-3 border-b border-slate-100">
          <h3 className="font-bold text-slate-700">Current allocation ({shown.length})</h3>
          <select className="input !w-auto" value={userFilter} onChange={e => setUserFilter(e.target.value)}>
            <option value="">All users</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
              <th className="px-4 py-2">User</th><th className="px-4 py-2">Project / Task</th><th className="px-4 py-2">Task Type</th><th className="px-4 py-2">Frequency</th><th className="px-4 py-2">Qty</th>
              <th className="px-4 py-2">Weekly day(s)</th><th className="px-4 py-2">From</th><th />
            </tr></thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium text-slate-800">{r.user_name}</td>
                  <td className="px-4 py-2">{r.project_name} · {r.task_title} {!r.live && <Badge cls="bg-slate-200 text-slate-600">Paused</Badge>}</td>
                  <td className="px-4 py-2">{r.category || '—'}</td>
                  <td className="px-4 py-2">{TYPE_LABEL[r.task_type]}</td>
                  <td className="px-4 py-2">{r.qty}</td>
                  <td className="px-4 py-2">
                    {r.task_type === 'weekly' ? (
                      <select className="input !w-auto !py-1" value={r.weekday} onChange={e => changeDays(r, { weekday: Number(e.target.value) })}>
                        {WEEKDAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
                      </select>
                    ) : DAYS_PER_WEEK[r.task_type] ? (
                      editing?.id === r.id ? (
                        <div className="space-y-1">
                          <DayPicker label="Days" count={DAYS_PER_WEEK[r.task_type]} value={editing.days} onChange={days => setEditing({ id: r.id, days })} />
                          <button className="text-indigo-600 text-xs font-semibold mr-3 disabled:opacity-40" disabled={editing.days.length !== DAYS_PER_WEEK[r.task_type]}
                            onClick={() => changeDays(r, { weekdays: editing.days })}>Save</button>
                          <button className="text-slate-500 text-xs" onClick={() => setEditing(null)}>Cancel</button>
                        </div>
                      ) : (
                        <span>{dayNames(r.weekdays)} <button className="text-indigo-600 text-xs hover:underline ml-1" onClick={() => setEditing({ id: r.id, days: r.weekdays || [] })}>Change</button></span>
                      )
                    ) : '—'}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">{fmt(r.start_date)}</td>
                  <td className="px-4 py-2 text-right"><button className="text-red-600 hover:underline" onClick={() => stop(r)}>Stop</button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-500">Nothing allocated yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
