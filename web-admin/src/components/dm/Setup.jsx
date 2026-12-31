import React, { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../utils/api'
import { TYPE_LABEL, TASK_TYPES, DAYS_PER_WEEK, dayNames } from '../../utils/dmReports'
import { Badge, CheckList, DayPicker, Modal, Spinner } from './ui'

function EditModal({ kind, item, projects, onClose, onSaved }) {
  const isTask = kind === 'tasks'
  const [form, setForm] = useState(item)
  const isNewTask = isTask && !item.id
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))
  const need = isTask ? DAYS_PER_WEEK[form.task_type] : undefined

  const save = async e => {
    e.preventDefault()
    if (isNewTask && !form.project_ids.length) return toast.error('Select at least one project')
    if (need && (form.weekdays || []).length !== need) return toast.error(`Select ${need} days`)
    try {
      if (item.id) await api.put(`/digital-marketing/${kind}/${item.id}`, form)
      else await api.post(`/digital-marketing/${kind}`, form)
      toast.success(isNewTask && form.project_ids.length > 1 ? `Task created in ${form.project_ids.length} projects` : 'Saved')
      onSaved()
    } catch (err) { toast.error(err.message || 'Could not save') }
  }

  return (
    <Modal title={`${item.id ? 'Edit' : 'New'} ${isTask ? 'task' : 'project'}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        {isNewTask && (
          <CheckList title="Projects *" selected={form.project_ids}
            items={projects.filter(p => p.is_active).map(p => ({ id: p.id, label: p.name }))}
            onChange={ids => setForm(f => ({ ...f, project_ids: ids }))} />
        )}
        {isTask && item.id && (
          <label className="block">
            <span className="dm-label">Project *</span>
            <select className="input" required value={form.project_id || ''} onChange={set('project_id')}>
              <option value="">Select project…</option>
              {projects.filter(p => p.is_active || p.id === form.project_id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className="dm-label">{isTask ? 'Task name' : 'Project name'} *</span>
          <input className="input" required maxLength={isTask ? 300 : 200} value={form[isTask ? 'title' : 'name'] || ''} onChange={set(isTask ? 'title' : 'name')} />
        </label>
        {isTask && (
          <label className="block">
            <span className="dm-label">Task Type *</span>
            <select className="input" required value={form.category || ''} onChange={set('category')}>
              <option value="">Select task type…</option>
              {TASK_TYPES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
        {isTask && (
          <label className="block">
            <span className="dm-label">Frequency *</span>
            <select className="input" required value={form.task_type || ''}
              onChange={e => setForm(f => ({ ...f, task_type: e.target.value, weekdays: [] }))}>
              <option value="">Select frequency…</option>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        )}
        {isTask && (
          <label className="block">
            <span className="dm-label">Qty *</span>
            <input type="number" className="input" required min={1} max={1000} step={1} value={form.qty ?? 1} onChange={set('qty')} />
            <span className="text-xs text-slate-500">How many to deliver each time the task is due.</span>
          </label>
        )}
        {need && <DayPicker label="Days every week" count={need} value={form.weekdays || []}
          onChange={weekdays => setForm(f => ({ ...f, weekdays }))} />}
        {need && item.id && <p className="text-xs text-slate-500">New days apply to new allocations. Change existing users on the Allocation tab.</p>}
        <label className="block">
          <span className="dm-label">{isTask ? 'Instructions' : 'Description'}</span>
          <textarea className="input" rows={3} value={form[isTask ? 'details' : 'description'] || ''} onChange={set(isTask ? 'details' : 'description')} />
        </label>
        {item.id && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={form.is_active} onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))} />
            Active (untick to stop creating new tasks; history is kept)
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}

export default function Setup() {
  const [projects, setProjects] = useState(null)
  const [tasks, setTasks] = useState([])
  const [edit, setEdit] = useState(null)
  const [filter, setFilter] = useState('')
  const [category, setCategory] = useState('')     // '' = all
  const [frequency, setFrequency] = useState('')   // '' = all

  const load = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([api.get('/digital-marketing/projects'), api.get('/digital-marketing/tasks')])
      setProjects(p.data); setTasks(t.data)
    } catch (err) { toast.error(err.message || 'Could not load'); setProjects([]) }
  }, [])
  useEffect(() => { load() }, [load])
  if (!projects) return <Spinner />

  const shown = tasks.filter(t => (!filter || String(t.project_id) === filter)
    && (!category || (t.category || 'none') === category)
    && (!frequency || t.task_type === frequency))

  return (
    <div className="grid lg:grid-cols-3 gap-5 items-start">
      <div className="card overflow-hidden">
        <div className="p-4 flex items-center justify-between border-b border-slate-100">
          <h3 className="font-bold text-slate-700">Projects</h3>
          <button className="btn-primary" onClick={() => setEdit({ kind: 'projects', item: {} })}>+ Project</button>
        </div>
        {!projects.length && <p className="p-6 text-sm text-slate-500">Add your first project.</p>}
        {projects.map(p => (
          <div key={p.id} className="px-4 py-3 flex items-center gap-3 border-b border-slate-50">
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-slate-800 text-sm">{p.name} {!p.is_active && <Badge cls="bg-slate-200 text-slate-600">Inactive</Badge>}</p>
              <p className="text-xs text-slate-400">{p.task_count} task(s)</p>
            </div>
            <button className="text-sm text-indigo-600 hover:underline" onClick={() => setEdit({ kind: 'projects', item: p })}>Edit</button>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden lg:col-span-2">
        <div className="p-4 flex items-center justify-between gap-3 flex-wrap border-b border-slate-100">
          <h3 className="font-bold text-slate-700">Task list ({shown.length})</h3>
          <div className="flex gap-2 flex-wrap">
            <select className="input !w-auto" value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="">All projects</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select className="input !w-auto" aria-label="Task Type" value={category} onChange={e => setCategory(e.target.value)}>
              <option value="">All task types</option>
              {TASK_TYPES.map(c => <option key={c} value={c}>{c}</option>)}
              {tasks.some(t => !t.category) && <option value="none">Not set</option>}
            </select>
            <select className="input !w-auto" aria-label="Frequency" value={frequency} onChange={e => setFrequency(e.target.value)}>
              <option value="">All frequencies</option>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn-primary" disabled={!projects.some(p => p.is_active)}
              onClick={() => setEdit({ kind: 'tasks', item: { project_ids: projects.some(p => p.is_active && String(p.id) === filter) ? [Number(filter)] : [] } })}>+ Task</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
              <th className="px-4 py-2">Task</th><th className="px-4 py-2">Project</th><th className="px-4 py-2">Task Type</th><th className="px-4 py-2">Frequency</th><th className="px-4 py-2">Qty</th><th className="px-4 py-2">Users</th><th />
            </tr></thead>
            <tbody>
              {shown.map(t => (
                <tr key={t.id} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium text-slate-800">{t.title} {!t.is_active && <Badge cls="bg-slate-200 text-slate-600">Inactive</Badge>}</td>
                  <td className="px-4 py-2 text-slate-600">{t.project_name}</td>
                  <td className="px-4 py-2 text-slate-600">{t.category || <span className="text-amber-600">Not set</span>}</td>
                  <td className="px-4 py-2"><Badge cls="bg-indigo-50 text-indigo-700">{TYPE_LABEL[t.task_type]}</Badge>{DAYS_PER_WEEK[t.task_type] && <div className="text-xs text-slate-500 mt-0.5">{dayNames(t.weekdays)}</div>}</td>
                  <td className="px-4 py-2 text-slate-600">{t.qty}</td>
                  <td className="px-4 py-2 text-slate-600">{t.assignee_count}</td>
                  <td className="px-4 py-2 text-right"><button className="text-indigo-600 hover:underline" onClick={() => setEdit({ kind: 'tasks', item: t })}>Edit</button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">{tasks.length ? 'No tasks match these filters.' : 'No tasks yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {edit && <EditModal {...edit} projects={projects} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </div>
  )
}
