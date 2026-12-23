import React from 'react'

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
