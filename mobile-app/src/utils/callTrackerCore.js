// Measures each call as the time the app is in the background after Call is
// tapped. That includes ringing, and is cut short if the user switches back to
// the app during the call. No React Native imports, so it can be tested alone.
const MAX_SECONDS = 2 * 60 * 60   // longer than this is not believable: ignore
const NEVER_LEFT_MS = 60 * 1000   // the dialer never opened
const MAX_QUEUE = 10              // SecureStore holds only about 2 KB

export function createCallTracker({ load, save, send, now = Date.now }) {
  let active = null
  let queue = []
  let flushing = false
  const ready = Promise.resolve(load()).then(saved => { queue = saved || [] }).catch(() => {})
  const persist = () => Promise.resolve(save(queue)).catch(() => {})

  const enqueue = item => {
    queue = [...queue.filter(q => q.client_id !== item.client_id), item].slice(-MAX_QUEUE)
  }

  async function flush() {
    if (flushing) return
    flushing = true
    try {
      for (const item of [...queue]) {
        const { tappedAt, tries, ...body } = item
        try {
          await send({ ...body, age_sec: Math.round((now() - tappedAt) / 1000) })
          queue = queue.filter(q => q !== item)    // a newer copy stays queued
        } catch {
          item.tries = (tries || 0) + 1
          if (item.tries >= 20) queue = queue.filter(q => q !== item)
          break                                     // probably offline
        }
      }
      await persist()
    } finally { flushing = false }
  }

  return {
    start(leadId) {
      return ready.then(() => {
        const t = now()
        active = { client_id: `${t.toString(36)}-${Math.random().toString(36).slice(2, 10)}`, lead_id: leadId, tappedAt: t, leftAt: null }
        enqueue({ client_id: active.client_id, lead_id: leadId, tappedAt: t })
        persist()
        return flush()
      })
    },
    appState(state) {
      return ready.then(() => {
        const t = now()
        if (active && state === 'background') active.leftAt = active.leftAt || t
        if (state !== 'active') return
        if (active && active.leftAt) {
          const seconds = Math.round((t - active.leftAt) / 1000)
          if (seconds <= MAX_SECONDS) enqueue({ client_id: active.client_id, lead_id: active.lead_id, tappedAt: active.tappedAt, duration_sec: seconds })
          active = null
          persist()
        } else if (active && t - active.tappedAt > NEVER_LEFT_MS) active = null
        return flush()
      })
    },
  }
}
