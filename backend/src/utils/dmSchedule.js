// Date rules for Digital Marketing recurring tasks.
// All dates are plain 'YYYY-MM-DD' strings (IST calendar days). Arithmetic is
// done in UTC so the server's own timezone can never shift a date.
//
//   daily    -> every Monday to Saturday
//   weekly   -> once a week, on the assignment's weekday (1 = Mon … 6 = Sat)
//   twice_weekly / thrice_weekly -> the 2 or 3 fixed weekdays chosen, every week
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

// How many fixed days a type needs each week.
const DAYS_PER_WEEK = { twice_weekly: 2, thrice_weekly: 3 }

// Occurrences whose due date falls in [from, to], checking every period that
// overlaps the range.
function occurrences(type, weekday, from, to, weekdays) {
  const out = []
  if (!from || !to || from > to) return out
  const push = (period, due) => { if (due >= from && due <= to) out.push({ period, due }) }

  if (type === 'daily') {
    for (let d = from; d <= to; d = addDays(d, 1)) if (dayOfWeek(d) !== 0) push(d, d)
  } else if (type === 'weekly') {
    for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) push(m, addDays(m, (weekday || 1) - 1))
  } else if (DAYS_PER_WEEK[type]) {
    // The period is a slot in the week (1st, 2nd, 3rd), not the date itself, so
    // changing the days mid-week can never give more than 2 or 3 in that week.
    for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) {
      (weekdays || []).forEach((day, slot) => push(addDays(m, slot), addDays(m, day - 1)))
    }
  } else if (type === 'monthly') {
    for (let m = monthStart(from); m <= to; m = nextMonth(m)) push(m, dayOfWeek(m) === 0 ? addDays(m, 1) : m)
  }
  return out
}

module.exports = { DAYS_PER_WEEK, occurrences, todayIST, addDays, dayOfWeek, mondayOf, isValidDate }
