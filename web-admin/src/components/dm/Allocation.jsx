import React, { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../utils/api'
import { TYPE_LABEL, WEEKDAYS, fmt } from '../../utils/dmReports'
import { Badge, Spinner } from './ui'

const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

function CheckList({ title, items, selected, onChange }) {
  const all = items.length > 0 && items.every(i => selected.includes(i.id))
  return (
    <div>
      <div className="flex justify-between">
        <span className="dm-label">{title} ({selected.length})</span>
        <button type="button" className="text-xs text-indigo-600" onClick={() => onChange(all ? [] : items.map(i => i.id))}>{all ? 'Clear' : 'Select all'}</button>
      </div>
      <div className="border border-slate-200 rounded-lg h-52 overflow-y-auto p-2 space-y-1">
        {items.map(i => (
          <label key={i.id} className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" className="mt-1" checked={selected.includes(i.id)}
              onChange={e => onChange(e.target.checked ? [...selected, i.id] : selected.filter(x => x !== i.id))} />
            <span>{i.label}</span>
          </label>
        ))}
        {!items.length && <p className="text-xs text-slate-400">Nothing to select.</p>}
      </div>
    </div>
  )
}

export default function Allocation() {
  const [rows, setRows] = useState(null)
  const [tasks, setTasks] = useState([])
  const [users, setUsers] = useState([])
  const [taskIds, setTaskIds] = useState([])
  const [userIds, setUserIds] = useState([])
  const [start, setStart] = useState(todayIST())
  const [due, setDue] = useState(todayIST())
  const [weekday, setWeekday] = useState(1)
  const [userFilter, setUserFilter] = useState('')
  const [saving, setSaving] = useState(false)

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

  const chosen = tasks.filter(t => taskIds.includes(t.id))
  const has = type => chosen.some(t => t.task_type === type)

  const allocate = async () => {
    setSaving(true)
    try {
      const res = await api.post('/digital-marketing/assignments', { task_ids: taskIds, user_ids: userIds, start_date: start, due_date: due, weekday })
      toast.success(`${res.created} allocated${res.skipped ? `, ${res.skipped} already existed` : ''}`)
      setTaskIds([]); setUserIds([]); load()
    } catch (err) { toast.error(err.message || 'Could not allocate') }
    finally { setSaving(false) }
  }

  const changeDay = async (row, day) => {
    try { await api.put(`/digital-marketing/assignments/${row.id}`, { weekday: day }); toast.success('Weekly day changed'); load() }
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
        <div className="grid md:grid-cols-2 gap-4">
          <CheckList title="Tasks" selected={taskIds} onChange={setTaskIds}
            items={tasks.map(t => ({ id: t.id, label: `${t.project_name} · ${t.title} (${TYPE_LABEL[t.task_type]})` }))} />
          <CheckList title="Users" selected={userIds} onChange={setUserIds} items={users.map(u => ({ id: u.id, label: u.name }))} />
        </div>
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
          Daily: Monday to Saturday. Weekly: the chosen day (Monday by default). Monthly: the 1st, or the 2nd when the 1st is a Sunday.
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
              <th className="px-4 py-2">User</th><th className="px-4 py-2">Project / Task</th><th className="px-4 py-2">Type</th>
              <th className="px-4 py-2">Weekly day</th><th className="px-4 py-2">From</th><th />
            </tr></thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium text-slate-800">{r.user_name}</td>
                  <td className="px-4 py-2">{r.project_name} · {r.task_title} {!r.live && <Badge cls="bg-slate-200 text-slate-600">Paused</Badge>}</td>
                  <td className="px-4 py-2">{TYPE_LABEL[r.task_type]}</td>
                  <td className="px-4 py-2">
                    {r.task_type === 'weekly' ? (
                      <select className="input !w-auto !py-1" value={r.weekday} onChange={e => changeDay(r, Number(e.target.value))}>
                        {WEEKDAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
                      </select>
                    ) : '—'}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">{fmt(r.start_date)}</td>
                  <td className="px-4 py-2 text-right"><button className="text-red-600 hover:underline" onClick={() => stop(r)}>Stop</button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Nothing allocated yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
