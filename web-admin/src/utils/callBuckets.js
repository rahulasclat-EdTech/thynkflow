// Keep in step with mobile-app/src/screens/reports/CallDurationReport.js.
export const BUCKETS = [
  { key: 'lt1',  label: 'Less than 1 min', test: s => s < 60 },
  { key: '1to3', label: '1 – 3 min',       test: s => s >= 60 && s < 180 },
  { key: '3to5', label: '3 – 5 min',       test: s => s >= 180 && s < 300 },
  { key: 'gt5',  label: '5 min & more',    test: s => s >= 300 },
  { key: 'none', label: 'Not captured',    test: () => false },
]
export const bucketOf = sec => sec === null || sec === undefined ? 'none' : BUCKETS.find(b => b.test(sec)).key
export const mmss = sec => sec === null || sec === undefined ? '—' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`

export function summarise(rows, keyOf) {
  const map = new Map()
  for (const r of rows) {
    const key = keyOf(r)
    if (!map.has(key)) map.set(key, { key, row: r, total: 0, seconds: 0, lt1: 0, '1to3': 0, '3to5': 0, gt5: 0, none: 0 })
    const g = map.get(key)
    g.total++
    g.seconds += r.duration_sec || 0
    g[bucketOf(r.duration_sec)]++
  }
  return [...map.values()]
}
