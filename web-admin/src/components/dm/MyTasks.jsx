import React, { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../utils/api'
import { TYPE_LABEL, STATE_META, state, doneQty, repeatKey, fmtDay, mondayOf, addDays } from '../../utils/dmReports'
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

export default function MyTasks({ onLoaded }) {
  const [data, setData] = useState(null)
  const [open, setOpen] = useState(null)
  const [error, setError] = useState('')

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

  const { today } = data
  const missed = new Map(data.repeats.map(r => [repeatKey(r), r.missed]))
  const active = data.data.filter(t => t.status !== 'completed')
  const sections = [
    [`Today · ${fmtDay(today)}`, active.filter(t => t.due_date === today)],
    ['Overdue', active.filter(t => t.due_date < today)],
    ['Upcoming', active.filter(t => t.due_date > today)],
    ['Completed (last 30 days)', data.data.filter(t => t.status === 'completed').reverse()],
  ]

  return (
    <div className="space-y-6">
      {!data.data.length && <div className="card p-10 text-center text-slate-500">No Digital Marketing tasks yet.</div>}
      {sections.filter(([, list]) => list.length).map(([title, list]) => (
        <section key={title}>
          <h3 className="font-bold text-slate-700 mb-2">{title} <span className="text-slate-400 font-medium">({list.length})</span></h3>
          <div className="card divide-y divide-slate-100 overflow-hidden">
            {list.map(t => {
              const st = state(t, today)
              const rep = st !== 'completed' && st !== 'late' && missed.get(repeatKey(t))
              return (
                <div key={t.id} className={`p-4 flex items-start gap-4 flex-wrap ${rep ? 'bg-red-50' : ''}`}>
                  <div className="flex-1 min-w-[220px]">
                    <p className="font-semibold text-slate-800">{t.task_title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t.project_name} · {t.category && `${t.category} · `}{TYPE_LABEL[t.task_type]} · Qty {doneQty(t)}/{t.qty} · due {fmtDay(t.due_date)}
                      {t.due_date !== t.original_due_date && ` (moved from ${fmtDay(t.original_due_date)})`}
                    </p>
                    {t.comment && <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{t.comment}</p>}
                    <Links links={t.links} />
                  </div>
                  <div className="flex items-center gap-2">
                    {rep && <Badge cls="bg-red-600 text-white">Repeat pending ×{rep}</Badge>}
                    {t.status === 'in_progress' && <Badge cls="bg-indigo-100 text-indigo-700">In progress</Badge>}
                    <Badge cls={STATE_META[st].cls}>{STATE_META[st].label}</Badge>
                    <button className="btn-secondary" onClick={() => setOpen(t)}>{t.status === 'completed' ? 'Edit' : 'Update'}</button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}
      {open && <UpdateModal task={open} today={today} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load() }} />}
    </div>
  )
}
