import React from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import MyTasks from '../components/dm/MyTasks'
import Setup from '../components/dm/Setup'
import Allocation from '../components/dm/Allocation'
import Reports from '../components/dm/Reports'
import UserSummary from '../components/dm/UserSummary'

export default function DigitalMarketingPage() {
  const { isAdmin } = useAuth()
  const [params, setParams] = useSearchParams()
  const tabs = [
    ['my', 'My Tasks', MyTasks],
    ...(isAdmin ? [['setup', 'Projects & Task List', Setup], ['allocation', 'Allocation', Allocation], ['users', 'User wise Tasks', UserSummary]] : []),
    ['reports', 'Reports', Reports],
  ]
  const current = tabs.find(t => t[0] === params.get('tab')) || tabs[0]
  const View = current[2]

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-slate-800">📱 Digital Marketing</h1>
      <div className="flex gap-1 border-b border-slate-200 flex-wrap">
        {tabs.map(([key, label]) => (
          <button key={key} onClick={() => setParams({ tab: key })}
            className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${current[0] === key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{label}</button>
        ))}
      </div>
      <View />
    </div>
  )
}
