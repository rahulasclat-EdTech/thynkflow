// backend/src/routes/calls.js
//
// One row per phone call dialled from the mobile app, with its duration.
// Kept separate from communication_logs, which holds only one call per lead
// per day and would overwrite earlier durations.
const express = require('express')
const db = require('../config/db')
const { auth } = require('../middleware/auth')

const router = express.Router()
const MAX_SECONDS = 2 * 60 * 60

let ready
const ensureTable = () => db.query(`
  CREATE TABLE IF NOT EXISTS call_timings (
    id           SERIAL PRIMARY KEY,
    client_id    VARCHAR(64) NOT NULL UNIQUE,
    lead_id      TEXT NOT NULL,
    agent_id     UUID NOT NULL REFERENCES users(id),
    started_at   TIMESTAMPTZ NOT NULL,
    duration_sec INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_call_timings_started ON call_timings(started_at);
`)
router.use((req, res, next) => {
  ready = ready || ensureTable().catch(err => { ready = null; throw err })
  ready.then(() => next(), next)
})

const bad = (res, message) => res.status(400).json({ success: false, message })
const whole = (v, max) => Number.isFinite(Number(v)) && v !== null && v !== '' && Number(v) >= 0 && Number(v) <= max
  ? Math.round(Number(v)) : null

// Sent when the call is dialled (no duration yet) and again when it ends.
// age_sec = seconds since dialling, so a wrong phone clock does not matter.
router.post('/', auth, async (req, res) => {
  try {
    const { client_id, lead_id, age_sec, duration_sec } = req.body
    if (typeof client_id !== 'string' || !client_id || client_id.length > 64) return bad(res, 'client_id is required')
    const { rows: lead } = await db.query(`SELECT 1 FROM leads WHERE id::text = $1`, [String(lead_id)])
    if (!lead.length) return bad(res, 'Lead not found')
    await db.query(`
      INSERT INTO call_timings (client_id, lead_id, agent_id, started_at, duration_sec)
      VALUES ($1, $2, $3, NOW() - make_interval(secs => $4::int), $5)
      ON CONFLICT (client_id) DO UPDATE
        SET duration_sec = COALESCE(call_timings.duration_sec, EXCLUDED.duration_sec)
        WHERE call_timings.agent_id = EXCLUDED.agent_id`,
      [client_id, String(lead_id), req.user.id, whole(age_sec, 7 * 86400) ?? 0, whole(duration_sec, MAX_SECONDS)])
    res.json({ success: true })
  } catch (err) {
    console.error('[calls]', err.message)
    res.status(500).json({ success: false, message: 'Could not save call' })
  }
})

// Detail rows; web and app build the summaries. Non-admins see only their own.
router.get('/report', auth, async (req, res) => {
  try {
    const { from, to } = req.query
    const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s))
    if (!isDate(from) || !isDate(to) || from > to) return bad(res, 'Select a valid date range')
    if (Date.parse(to) - Date.parse(from) > 92 * 86400000) return bad(res, 'Select 3 months or less')

    const params = [from, to]
    const agent = req.user.role_name === 'admin' ? req.query.agent_id : req.user.id
    let where = ''
    if (agent) { params.push(String(agent)); where = `AND c.agent_id::text = $3` }

    // Remark = what the same agent typed for this lead that day, skipping the
    // automatic text the app writes when Call is tapped.
    const { rows: [has] } = await db.query(`SELECT to_regclass('communication_logs') AS t`)
    const remark = has.t ? `(
      SELECT cl.note FROM communication_logs cl
       WHERE cl.lead_id::text = c.lead_id AND cl.agent_id = c.agent_id AND cl.type = 'call'
         AND cl.note NOT IN ('', 'Call from app', 'Follow-up call', 'Call from lead detail')
         AND (cl.created_at::timestamptz AT TIME ZONE 'Asia/Kolkata')::date = (c.started_at AT TIME ZONE 'Asia/Kolkata')::date
       ORDER BY cl.created_at DESC LIMIT 1)` : 'NULL'

    const { rows } = await db.query(`
      SELECT c.id, c.lead_id, c.agent_id, c.duration_sec, u.name AS agent_name,
             to_char(c.started_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS call_date,
             to_char(c.started_at AT TIME ZONE 'Asia/Kolkata', 'HH24:MI') AS call_time,
             l.contact_name, l.school_name, l.phone, ${remark} AS remark
        FROM call_timings c
        JOIN leads l ON l.id::text = c.lead_id     -- deleted leads drop out, as in other reports
        JOIN users u ON u.id = c.agent_id
       WHERE (c.started_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2 ${where}
       ORDER BY c.started_at DESC
    `, params)
    res.json({ success: true, data: rows })
  } catch (err) {
    console.error('[calls]', err.message)
    res.status(500).json({ success: false, message: 'Could not load the call report' })
  }
})

module.exports = router
