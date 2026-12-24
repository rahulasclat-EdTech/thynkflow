// The "Activities" screen: the existing activities plus the user's own
// Digital Marketing tasks as a second tab.
import React, { useCallback, useEffect, useState } from 'react'
import api from '../utils/api'
import ActivityPage from './ActivityPage'
import MyTasks from '../components/dm/MyTasks'

export default function UserTasksPage() {
  const [tab, setTab] = useState('activities')
  const [info, setInfo] = useState(null)

  const onLoaded = useCallback(res => setInfo({
    has: res.data.length > 0 || res.assigned.length > 0,
    due: res.data.filter(t => t.status !== 'completed' && t.due_date <= res.today).length,
  }), [])

  useEffect(() => { api.get('/digital-marketing/my-tasks').then(onLoaded).catch(() => {}) }, [onLoaded])

  if (!info?.has) return <ActivityPage />

  return (
    <div className="space-y-5">
      <div className="flex gap-2">
        {[['activities', 'Activities'], ['dm', 'Digital Marketing']].map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold ${tab === key ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
            {label}
            {key === 'dm' && info.due > 0 && <span className="ml-2 px-1.5 rounded-full bg-red-500 text-white text-xs">{info.due}</span>}
          </button>
        ))}
      </div>
      {tab === 'dm' ? <MyTasks onLoaded={onLoaded} /> : <ActivityPage />}
    </div>
  )
}
