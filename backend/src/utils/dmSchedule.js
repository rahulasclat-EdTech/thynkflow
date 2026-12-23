// Date rules for Digital Marketing recurring tasks.
// All dates are plain 'YYYY-MM-DD' strings (IST calendar days). Arithmetic is
// done in UTC so the server's own timezone can never shift a date.
//
//   daily    -> every Monday to Saturday
//   weekly   -> once a week, on the assignment's weekday (1 = Mon … 6 = Sat)
//   monthly  -> 1st of the month; if that is a Sunday, the next day
//
// Each occurrence has a `period` (which day / week / month it belongs to, used
// to stop duplicates) and a `due` date.

const toDate = s => new Date(`${s}T00:00:00Z`)
const toStr = d => d.toISOString().slice(0, 10)
const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return toStr(d) }
const dayOfWeek = s => toDate(s).getUTCDay()               // 0 = Sunday
const mondayOf = s => addDays(s, -((dayOfWeek(s) + 6) % 7))
const monthStart = s => `${s.slice(0, 7)}-01`
const nextMonth = s => { const d = toDate(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + 1); return toStr(d) }

const todayIST = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

const isValidDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(toDate(s)) && toStr(toDate(s)) === s

// Occurrences whose due date falls in [from, to], checking every period that
// overlaps the range.
function occurrences(type, weekday, from, to) {
  const out = []
  if (!from || !to || from > to) return out
  const push = (period, due) => { if (due >= from && due <= to) out.push({ period, due }) }

  if (type === 'daily') {
    for (let d = from; d <= to; d = addDays(d, 1)) if (dayOfWeek(d) !== 0) push(d, d)
  } else if (type === 'weekly') {
    for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) push(m, addDays(m, (weekday || 1) - 1))
  } else if (type === 'monthly') {
    for (let m = monthStart(from); m <= to; m = nextMonth(m)) push(m, dayOfWeek(m) === 0 ? addDays(m, 1) : m)
  }
  return out
}

module.exports = { occurrences, todayIST, addDays, dayOfWeek, mondayOf, isValidDate }
