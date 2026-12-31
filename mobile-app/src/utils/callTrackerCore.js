// Measures each call as the time the app is in the background after Call is
// tapped. That includes ringing, and is cut short if the user switches back to
// the app during the call. No React Native imports, so it can be tested alone.
const MAX_SECONDS = 2 * 60 * 60          // longer than this is not believable: ignore
const MAX_RECOVERED_SECONDS = 30 * 60    // stricter when the phone closed the app mid-call
const NEVER_LEFT_MS = 60 * 1000          // the dialer never opened
const MAX_QUEUE = 10                     // SecureStore holds only about 2 KB
const MAX_AGE_MS = 7 * 86400 * 1000      // the server accepts nothing older
const RETRY_MS = 30 * 1000

export function createCallTracker({ load, save, send, now = Date.now, later = setTimeout }) {
  let active = null
  let queue = []
  let flushing = false
  let again = false
  let retrying = false
  let recovered = false   // true when `active` was saved by an earlier run of the app

  const ready = Promise.resolve(load()).then(saved => {
    // Older versions saved just the queue, as an array.
    queue = (Array.isArray(saved) ? saved : saved?.queue) || []
    active = saved?.active || null
    recovered = !!active
  }).catch(() => {})
  const persist = () => Promise.resolve(save({ queue, active })).catch(() => {})

  const enqueue = item => {
    queue = [...queue.filter(q => q.client_id !== item.client_id), item].slice(-MAX_QUEUE)
  }

  async function flush() {
    // A call that ends while an earlier send is still waiting must not be left behind.
    if (flushing) { again = true; return }
    flushing = true
    let failed = false
    try {
      do {
        again = false
        failed = false
        for (const item of [...queue]) {
          if (!queue.includes(item)) continue        // replaced by a newer copy
          const { tappedAt, ...body } = item
          const age = now() - tappedAt
          try {
            if (age <= MAX_AGE_MS) await send({ ...body, age_sec: Math.round(age / 1000) })
          } catch (err) {
            // 400 = the server will never accept it, so do not block the calls behind it.
            if (err?.status !== 400) { failed = true; break }   // offline or server asleep
          }
          queue = queue.filter(q => q !== item)
          await persist()
        }
      } while (again)
      await persist()
    } finally { flushing = false }
    if (failed && !retrying) {
      retrying = true
      later(() => { retrying = false; flush() }, RETRY_MS)
    }
  }

  return {
    start(leadId) {
      return ready.then(() => {
        const t = now()
        const client_id = `${t.toString(36)}-${Math.random().toString(36).slice(2, 10)}`
        active = { client_id, lead_id: leadId, tappedAt: t, leftAt: null }
        recovered = false
        enqueue({ client_id, lead_id: leadId, tappedAt: t })
        persist()
        return flush()
      })
    },
    appState(state) {
      return ready.then(() => {
        const t = now()
        if (active && state === 'background' && !active.leftAt) { active.leftAt = t; persist() }
        if (state !== 'active') return
        if (active && active.leftAt) {
          const seconds = Math.round((t - active.leftAt) / 1000)
          if (seconds <= (recovered ? MAX_RECOVERED_SECONDS : MAX_SECONDS)) {
            enqueue({ client_id: active.client_id, lead_id: active.lead_id, tappedAt: active.tappedAt, duration_sec: seconds })
          }
          active = null
          persist()
        } else if (active && t - active.tappedAt > NEVER_LEFT_MS) { active = null; persist() }
        return flush()
      })
    },
  }
}
