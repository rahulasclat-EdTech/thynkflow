import React, { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../utils/api'
import { TYPE_LABEL, TASK_TYPES, DAYS_PER_WEEK, WEEKDAYS, STATE_META, state, doneQty, dayNames, repeatKey, fmtDay, mondayOf, addDays } from '../../utils/dmReports'
import { Badge, Modal, Links, Spinner } from './ui'

function UpdateModal({ task, today, onClose, onSaved }) {
  const [status, setStatus] = useState(task.status === 'pending' ? 'completed' : task.status)
  const [comment, setComment] = useState(task.comment || '')
  const [links, setLinks] = useState((task.links || []).join('\n'))
  const [qtyDone, setQtyDone] = useState(task.done_qty ?? task.qty)
  const [saving, setSaving] = useState(false)

  const save = async e => {
    e.preventDefault()
    if (status === 'completed' && !comment.trim()) return toast.error('Add a comment to mark the task completed')
    if (status === 'completed' && qtyDone !== '' && Number(qtyDone) < task.qty)
      return toast.error(`Target is ${task.qty}. Save as "In progress" until all are done.`)
    setSaving(true)
    try {
      await api.patch(`/digital-marketing/instances/${task.id}`, { status, comment, done_qty: qtyDone, links: links.split(/\s+/).filter(Boolean) })
      toast.success('Task updated')
      onSaved()
    } catch (err) { toast.error(err.message || 'Could not save') }
    finally { setSaving(false) }
  }

  // Weekly tasks can be moved to another day of the same week.
  const monday = mondayOf(task.original_due_date)
  const moveOptions = [0, 1, 2, 3, 4, 5].map(n => addDays(monday, n)).filter(d => d >= today && d !== task.due_date)
  const move = async due_date => {
    try {
      await api.patch(`/digital-marketing/instances/${task.id}/reschedule`, { due_date })
      toast.success(`Moved to ${fmtDay(due_date)}`)
      onSaved()
    } catch (err) { toast.error(err.message || 'Could not move') }
  }

  return (
    <Modal title={task.task_title} subtitle={`${task.project_name} · ${task.category ? `${task.category} · ` : ''}${TYPE_LABEL[task.task_type]} · due ${fmtDay(task.due_date)}`} onClose={onClose}>
      {task.task_details && <p className="text-sm text-slate-600 bg-slate-50 rounded-lg p-3 mb-4 whitespace-pre-wrap">{task.task_details}</p>}
      <form onSubmit={save} className="space-y-4">
        <label className="block">
          <span className="dm-label">Completion status</span>
          <select className="input" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="pending">Pending</option>
            <option value="in_progress">In progress</option>
            <option value="completed">Completed</option>
          </select>
        </label>
        <label className="block">
          <span className="dm-label">Qty done (target {task.qty})</span>
          <input type="number" className="input" min={0} step={1} value={qtyDone} onChange={e => setQtyDone(e.target.value)} />
        </label>
        <label className="block">
          <span className="dm-label">Comment {status === 'completed' && '*'}</span>
          <textarea className="input" rows={3} maxLength={5000} value={comment} onChange={e => setComment(e.target.value)} placeholder="What was done?" />
        </label>
        <label className="block">
          <span className="dm-label">Links (one per line)</span>
          <textarea className="input" rows={3} value={links} onChange={e => setLinks(e.target.value)} placeholder="https://…" />
        </label>
        {task.task_type === 'weekly' && task.status !== 'completed' && moveOptions.length > 0 && (
          <label className="block">
            <span className="dm-label">Move to another day this week</span>
            <select className="input" value="" onChange={e => e.target.value && move(e.target.value)}>
              <option value="">Choose a day…</option>
              {moveOptions.map(d => <option key={d} value={d}>{fmtDay(d)}</option>)}
            </select>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

const byType = list => [...TASK_TYPES, null]
  .map(type => [type || 'Not set', list.filter(t => (t.category || null) === type)])
  .filter(([, items]) => items.length)

const schedule = a => DAYS_PER_WEEK[a.task_type] ? dayNames(a.weekdays)
  : a.task_type === 'weekly' ? WEEKDAYS[a.weekday - 1]
  : a.task_type === 'daily' ? 'Mon – Sat'
  : a.task_type === 'monthly' ? '1st of month' : 'On set date'

const TypeHeading = ({ name, count }) => (
  <div className="px-4 py-2 bg-slate-50 text-xs font-bold uppercase text-slate-600">{name} ({count})</div>
)

export default function MyTasks({ onLoaded }) {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(null)
  const [error, setError] = useState('')
  const [project, setProject] = useState('')
  const [category, setCategory] = useState('')
  const [view, setView] = useState('todo')

  const load = useCallback(async () => {
    try {
      const res = await api.get('/digital-marketing/my-tasks')
      setData(res); setError('')
      onLoaded?.(res)
    } catch (err) { setError(err.message || 'Could not load tasks') }
  }, [onLoaded])
  useEffect(() => { load() }, [load])

  if (error) return <div className="card p-8 text-center text-red-600">{error}</div>
  if (!data) return <Spinner />

  const { today, next_days } = data
  const missed = new Map(data.repeats.map(r => [repeatKey(r), r.missed]))
  const projects = [...new Map([...data.assigned, ...data.data].map(t => [String(t.project_id), t.project_name])).entries()]
  const match = t => (!project || String(t.project_id) === project) && (!category || t.category === category)

  const rows = data.data.filter(match)
  const assigned = data.assigned.filter(match)
  const active = rows.filter(t => t.status !== 'completed')
  const dueNow = active.filter(t => t.due_date <= today)
  const overdue = active.filter(t => t.due_date < today)
  const done = rows.filter(t => t.status === 'completed').reverse()
  // Next 3 days: saved entries (future dates) plus those still to be created.
  const end = next_days[next_days.length - 1]
  const next = [...active.filter(t => t.due_date > today && t.due_date <= end), ...data.planned.filter(match)]
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.task_title.localeCompare(b.task_title))
  const later = active.filter(t => t.due_date > end)
  // Calendar days up to the 3rd working day, so a Sunday "as required" task still shows.
  const nextDates = [...new Set([...next_days, ...next.map(t => t.due_date)])].sort()

  const row = t => {
    const st = state(t, today)
    const rep = st !== 'completed' && st !== 'late' && missed.get(repeatKey(t))
    return (
      <div key={t.id} className={`p-4 flex items-start gap-4 flex-wrap ${rep ? 'bg-red-50' : ''}`}>
        <div className="flex-1 min-w-[220px]">
          <p className="font-semibold text-slate-800">{t.task_title}</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {t.project_name} · {TYPE_LABEL[t.task_type]} · Qty {doneQty(t)}/{t.qty} · due {fmtDay(t.due_date)}
            {t.due_date !== t.original_due_date && ` (moved from ${fmtDay(t.original_due_date)})`}
          </p>
          {t.comment && <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{t.comment}</p>}
          <Links links={t.links} />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {rep && <Badge cls="bg-red-600 text-white">Repeat pending ×{rep}</Badge>}
          {t.status === 'in_progress' && <Badge cls="bg-indigo-100 text-indigo-700">In progress</Badge>}
          <Badge cls={STATE_META[st].cls}>{STATE_META[st].label}</Badge>
          <button className="btn-secondary" onClick={() => setOpen(t)}>{t.status === 'completed' ? 'Edit' : 'Update'}</button>
        </div>
      </div>
    )
  }

  const grouped = (title, list) => list.length > 0 && (
    <section key={title}>
      <h3 className="font-bold text-slate-700 mb-2">{title} <span className="text-slate-400 font-medium">({list.length})</span></h3>
      <div className="card overflow-hidden">
        {byType(list).map(([type, items]) => (
          <div key={type}>
            <TypeHeading name={type} count={items.length} />
            <div className="divide-y divide-slate-100">{items.map(row)}</div>
          </div>
        ))}
      </div>
    </section>
  )

  const empty = text => <div className="card p-8 text-center text-slate-500">{text}</div>

  // Summary by Task Type.
  const summary = byType([...assigned, ...dueNow, ...next]).map(([type]) => {
    const of = list => list.filter(t => (t.category || 'Not set') === type).length
    return { type, assigned: of(assigned), pending: of(dueNow), overdue: of(overdue), next: of(next) }
  })

  return (
    <div className="space-y-5">
      <div className="card p-4 flex gap-3 flex-wrap items-end">
        <label><span className="dm-label">Project</span>
          <select className="input" value={project} onChange={e => setProject(e.target.value)}>
            <option value="">All projects</option>
            {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
        <label><span className="dm-label">Task Type</span>
          <select className="input" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">All task types</option>
            {TASK_TYPES.map(c => <option key={c} value={c}>{c}</option>)}
          </select></label>
        {(project || category) && <button className="btn-secondary" onClick={() => { setProject(''); setCategory('') }}>Clear</button>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Assigned tasks', assigned.length, 'text-slate-800', 'assigned'],
          ['Pending', dueNow.length, 'text-amber-600', 'todo'],
          ['Overdue', overdue.length, 'text-red-600', 'todo'],
          ['Next 3 days', next.length, 'text-indigo-600', 'next'],
        ].map(([label, value, cls, target]) => (
          <button key={label} className="card p-4 text-left" onClick={() => setView(target)}>
            <span className="block text-xs font-semibold text-slate-500 uppercase">{label}</span>
            <span className={`block text-2xl font-bold ${cls}`}>{value}</span>
          </button>
        ))}
      </div>

      {summary.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
              {['Task Type', 'Assigned', 'Pending', 'Overdue', 'Next 3 days'].map(h => <th key={h} className="px-4 py-2">{h}</th>)}
            </tr></thead>
            <tbody>
              {summary.map(s => (
                <tr key={s.type} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium text-slate-800">{s.type}</td>
                  <td className="px-4 py-2">{s.assigned}</td>
                  <td className="px-4 py-2 text-amber-700">{s.pending}</td>
                  <td className={`px-4 py-2 ${s.overdue ? 'text-red-600 font-bold' : ''}`}>{s.overdue}</td>
                  <td className="px-4 py-2">{s.next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        {[['todo', 'To do'], ['next', 'Next 3 days'], ['assigned', 'Assigned tasks'], ['done', 'Completed']].map(([key, label]) => (
          <button key={key} onClick={() => setView(key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${view === key ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>{label}</button>
        ))}
      </div>

      {view === 'todo' && (
        <div className="space-y-6">
          {!dueNow.length && empty('Nothing pending.')}
          {grouped(`Today · ${fmtDay(today)}`, dueNow.filter(t => t.due_date === today))}
          {grouped('Overdue', overdue)}
        </div>
      )}

      {view === 'next' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {nextDates.map(d => {
              const list = next.filter(t => t.due_date === d)
              return (
                <div key={d} className="card p-4">
                  <p className="text-sm font-semibold text-slate-700">{fmtDay(d)}</p>
                  <p className="text-2xl font-bold text-indigo-600">{list.length} <span className="text-xs font-medium text-slate-500">task(s) · Qty {list.reduce((n, t) => n + t.qty, 0)}</span></p>
                </div>
              )
            })}
          </div>
          {nextDates.map(d => {
            const list = next.filter(t => t.due_date === d)
            return list.length > 0 && (
              <section key={d}>
                <h3 className="font-bold text-slate-700 mb-2">{fmtDay(d)}</h3>
                <div className="card overflow-hidden">
                  {byType(list).map(([type, items]) => (
                    <div key={type}>
                      <TypeHeading name={type} count={items.length} />
                      <div className="divide-y divide-slate-100">
                        {/* Saved entries can be updated now; planned ones open on their date. */}
                        {items.map(t => t.id ? row(t) : (
                          <div key={t.key} className="p-4 flex gap-4 items-center flex-wrap">
                            <div className="flex-1 min-w-[220px]">
                              <p className="font-semibold text-slate-800">{t.task_title}</p>
                              <p className="text-xs text-slate-500 mt-0.5">{t.project_name} · {TYPE_LABEL[t.task_type]} · Qty {t.qty}</p>
                            </div>
                            <Badge cls={STATE_META.upcoming.cls}>Opens on {fmtDay(t.due_date)}</Badge>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
          {!next.length && empty('Nothing due in the next 3 days.')}
          {grouped('Later', later)}
        </div>
      )}

      {view === 'assigned' && (assigned.length ? (
        <div className="card overflow-x-auto">
          {byType(assigned).map(([type, items]) => (
            <div key={type}>
              <TypeHeading name={type} count={items.length} />
              <table className="w-full text-sm table-fixed min-w-[640px]">
                <tbody>
                  {items.map(a => (
                    <tr key={a.id} className="border-t border-slate-100">
                      <td className="px-4 py-2 font-medium text-slate-800 w-2/5">{a.task_title}</td>
                      <td className="px-4 py-2 text-slate-600">{a.project_name}</td>
                      <td className="px-4 py-2 text-slate-600">{TYPE_LABEL[a.task_type]}</td>
                      <td className="px-4 py-2 text-slate-600">{schedule(a)}</td>
                      <td className="px-4 py-2 text-slate-600 w-20">Qty {a.qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ) : empty('No tasks assigned.'))}

      {view === 'done' && (done.length ? grouped('Completed (last 30 days)', done) : empty('Nothing completed in the last 30 days.'))}

      {open && <UpdateModal task={open} today={today} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load() }} />}
    </div>
  )
}
