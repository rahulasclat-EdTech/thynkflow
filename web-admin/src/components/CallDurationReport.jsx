import React, { useCallback, useEffect, useState } from 'react'
import * as XLSX from 'xlsx'
import toast from 'react-hot-toast'
import api from '../utils/api'
import { BUCKETS, bucketOf, mmss, summarise } from '../utils/callBuckets'

const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
const leadName = r => r.school_name || r.contact_name || r.phone
const talk = s => s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${s % 60}s`

function SummaryTable({ title, head, groups, label }) {
  return (
    <div className="card overflow-x-auto">
      <h3 className="font-bold text-slate-700 px-4 pt-4 pb-2">{title}</h3>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
          {[head, 'Calls', ...BUCKETS.map(b => b.label), 'Talk time'].map(h => <th key={h} className="px-4 py-2">{h}</th>)}
        </tr></thead>
        <tbody>
          {groups.map(g => (
            <tr key={g.key} className="border-t border-slate-100">
              <td className="px-4 py-2 font-medium text-slate-800">{label(g)}</td>
              <td className="px-4 py-2 font-bold">{g.total}</td>
              {BUCKETS.map(b => <td key={b.key} className="px-4 py-2">{g[b.key]}</td>)}
              <td className="px-4 py-2 whitespace-nowrap">{talk(g.seconds)}</td>
            </tr>
          ))}
          {!groups.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-slate-500">No calls in this period.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

export default function CallDurationReport({ isAdmin, agents = [] }) {
  const today = todayIST()
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [agent, setAgent] = useState('')
  const [bucket, setBucket] = useState('')
  const [rows, setRows] = useState(null)

  const load = useCallback(async () => {
    if (!from || !to || from > to) return
    try {
      const res = await api.get('/calls/report', { params: { from, to, ...(agent && { agent_id: agent }) } })
      setRows(res.data)
    } catch (err) { toast.error(err.message || 'Could not load call report'); setRows([]) }
  }, [from, to, agent])
  useEffect(() => { load() }, [load])

  const list = (rows || []).filter(r => !bucket || bucketOf(r.duration_sec) === bucket)
  const all = summarise(rows || [], () => 'all')[0] || { total: 0, seconds: 0 }

  const exportExcel = () => {
    const safe = v => typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : v
    const sheet = XLSX.utils.json_to_sheet(list.map(r => ({
      Date: r.call_date, Time: r.call_time, Agent: safe(r.agent_name), Lead: safe(leadName(r) || ''), Phone: safe(r.phone || ''),
      'Duration (m:ss)': mmss(r.duration_sec), 'Duration (sec)': r.duration_sec ?? '',
      Slab: BUCKETS.find(b => b.key === bucketOf(r.duration_sec)).label, Remark: safe(r.remark || ''),
    })))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, sheet, 'Calls')
    XLSX.writeFile(wb, `call-duration-${from}-to-${to}.xlsx`)
  }

  return (
    <div className="space-y-4">
      <div className="card p-4 flex gap-3 flex-wrap items-end">
        <label className="text-xs font-semibold text-slate-500">FROM<input type="date" className="input block" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="text-xs font-semibold text-slate-500">TO<input type="date" className="input block" value={to} onChange={e => setTo(e.target.value)} /></label>
        {isAdmin && (
          <label className="text-xs font-semibold text-slate-500">AGENT
            <select className="input block" value={agent} onChange={e => setAgent(e.target.value)}>
              <option value="">All agents</option>
              {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        )}
        <button className="btn-secondary" onClick={load}>Refresh</button>
        <button className="btn-primary ml-auto" onClick={exportExcel} disabled={!list.length}>⬇ Excel</button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[{ key: '', label: 'All calls' }, ...BUCKETS].map(b => (
          <button key={b.key} onClick={() => setBucket(b.key)} className={`card p-4 text-left ${bucket === b.key ? 'ring-2 ring-blue-600' : ''}`}>
            <span className="block text-xs font-semibold text-slate-500 uppercase">{b.label}</span>
            <span className="block text-2xl font-bold text-slate-800">{b.key ? all[b.key] || 0 : all.total}</span>
            {!b.key && <span className="block text-xs text-slate-500">Talk time {talk(all.seconds)}</span>}
          </button>
        ))}
      </div>

      {rows === null ? <div className="card p-8 text-center text-slate-400">Loading…</div> : (
        <>
          <SummaryTable title="Agent wise" head="Agent" groups={summarise(rows, r => r.agent_id).sort((a, b) => b.total - a.total)} label={g => g.row.agent_name} />
          <SummaryTable title="Day wise" head="Date" groups={summarise(rows, r => r.call_date)} label={g => g.key} />
          <div className="card overflow-x-auto">
            <h3 className="font-bold text-slate-700 px-4 pt-4 pb-2">Call details ({list.length})</h3>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-slate-500 bg-slate-50">
                {['Date & time', 'Agent', 'Lead', 'Phone', 'Duration', 'Remark that day'].map(h => <th key={h} className="px-4 py-2">{h}</th>)}
              </tr></thead>
              <tbody>
                {list.map(r => (
                  <tr key={r.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-2 whitespace-nowrap">{r.call_date} {r.call_time}</td>
                    <td className="px-4 py-2">{r.agent_name}</td>
                    <td className="px-4 py-2">{leadName(r)}</td>
                    <td className="px-4 py-2">{r.phone}</td>
                    <td className="px-4 py-2 font-semibold">{mmss(r.duration_sec)}</td>
                    <td className="px-4 py-2 whitespace-pre-wrap">{r.remark || '—'}</td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No calls to show.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
