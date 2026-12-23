import React from 'react'
import { WEEKDAYS } from '../../utils/dmReports'

export const Badge = ({ cls, children }) => (
  <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${cls}`}>{children}</span>
)

export const Spinner = () => (
  <div className="flex justify-center py-16">
    <div className="w-9 h-9 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
  </div>
)

export const Links = ({ links }) => !links?.length ? null : (
  <div className="mt-1 space-y-0.5">
    {links.map((l, i) => (
      <a key={i} href={l} target="_blank" rel="noopener noreferrer" className="block text-xs text-blue-600 hover:underline break-all">{l}</a>
    ))}
  </div>
)

export function Modal({ title, subtitle, onClose, children }) {
  return (
    <div className="fixed inset-0 !m-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-lg font-bold text-slate-800">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex-shrink-0">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

// compact: options sit side by side and the box only grows as tall as needed.
export function CheckList({ title, items, selected, onChange, compact }) {
  const all = items.length > 0 && items.every(i => selected.includes(i.id))
  return (
    <div>
      <div className="flex justify-between">
        <span className="dm-label">{title} ({selected.length})</span>
        <button type="button" className="text-xs text-indigo-600" onClick={() => onChange(all ? [] : items.map(i => i.id))}>{all ? 'Clear' : 'Select all'}</button>
      </div>
      <div className={`border border-slate-200 rounded-lg overflow-y-auto p-2 ${compact ? 'max-h-32 flex flex-wrap gap-x-6 gap-y-1' : 'h-52 space-y-1'}`}>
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

// Pick exactly `count` weekdays. Once full, untick one to choose another.
export function DayPicker({ label, count, value = [], onChange }) {
  return (
    <div>
      <span className="dm-label">{label} — pick {count} ({value.length}/{count})</span>
      <div className="flex gap-1 flex-wrap">
        {WEEKDAYS.map((name, i) => {
          const day = i + 1
          const on = value.includes(day)
          return (
            <button key={name} type="button" aria-pressed={on} title={name} disabled={!on && value.length >= count}
              onClick={() => onChange(on ? value.filter(d => d !== day) : [...value, day].sort((a, b) => a - b))}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border disabled:opacity-40 ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-600'}`}>
              {name.slice(0, 3)}
            </button>
          )
        })}
      </div>
    </div>
  )
}
