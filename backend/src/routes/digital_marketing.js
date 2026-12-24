// backend/src/routes/digital_marketing.js
//
// Digital Marketing process: Projects -> Tasks (daily / weekly / monthly /
// as required) -> Allocation to users -> dated task entries that users
// complete with a comment and links -> Reports.
//
// Recurring entries are created on demand (syncInstances) whenever anyone
// opens the module, so no cron job or long-running process is needed. This
// works on Vercel as well as on a normal server, and any days nobody opened
// the app are filled in on the next visit.

const express = require('express')
const db = require('../config/db')
const { auth, adminOnly } = require('../middleware/auth')
const { createNotif } = require('./notifications')
const { DAYS_PER_WEEK, occurrences, todayIST, addDays, dayOfWeek, mondayOf, isValidDate } = require('../utils/dmSchedule')

const router = express.Router()

const TYPES = ['daily', 'weekly', 'twice_weekly', 'thrice_weekly', 'monthly', 'as_required']
// The kind of work ("Task Type" on screen; task_type holds the frequency).
// Keep in step with TASK_TYPES in web-admin/src/utils/dmReports.js.
const CATEGORIES = ['Creative Design', 'Blog Writing', 'Posting', 'SEO Activity', 'Website Activity', 'Report', 'Blog Posting', 'Blog Sharing']
const STATUSES = ['pending', 'in_progress', 'completed']
const OPEN = `('pending','in_progress')`

async function ensureTables() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS dm_projects (
      id          SERIAL PRIMARY KEY,
      name        VARCHAR(200) NOT NULL UNIQUE,
      description TEXT,
      is_active   BOOLEAN NOT NULL DEFAULT true,
      created_by  UUID REFERENCES users(id),
      created_at  TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS dm_tasks (
      id          SERIAL PRIMARY KEY,
      project_id  INTEGER NOT NULL REFERENCES dm_projects(id),
      title       VARCHAR(300) NOT NULL,
      details     TEXT,
      task_type   VARCHAR(20) NOT NULL,
      is_active   BOOLEAN NOT NULL DEFAULT true,
      created_by  UUID REFERENCES users(id),
      created_at  TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS dm_assignments (
      id                SERIAL PRIMARY KEY,
      task_id           INTEGER NOT NULL REFERENCES dm_tasks(id),
      user_id           UUID NOT NULL REFERENCES users(id),
      weekday           SMALLINT NOT NULL DEFAULT 1,
      start_date        DATE NOT NULL,
      effective_from    DATE NOT NULL,
      end_date          DATE,
      generated_through DATE,
      is_active         BOOLEAN NOT NULL DEFAULT true,
      assigned_by       UUID REFERENCES users(id),
      created_at        TIMESTAMP DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_dm_assign_active ON dm_assignments(task_id, user_id) WHERE is_active;
    CREATE TABLE IF NOT EXISTS dm_instances (
      id                SERIAL PRIMARY KEY,
      assignment_id     INTEGER NOT NULL REFERENCES dm_assignments(id),
      task_id           INTEGER NOT NULL REFERENCES dm_tasks(id),
      user_id           UUID NOT NULL REFERENCES users(id),
      period_date       DATE NOT NULL,
      due_date          DATE NOT NULL,
      original_due_date DATE NOT NULL,
      status            VARCHAR(20) NOT NULL DEFAULT 'pending',
      comment           TEXT,
      links             JSONB NOT NULL DEFAULT '[]',
      completed_at      TIMESTAMPTZ,
      updated_at        TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (assignment_id, period_date)
    );
    ALTER TABLE dm_tasks       ADD COLUMN IF NOT EXISTS weekdays SMALLINT[];
    ALTER TABLE dm_assignments ADD COLUMN IF NOT EXISTS weekdays SMALLINT[];
    ALTER TABLE dm_tasks       ADD COLUMN IF NOT EXISTS category VARCHAR(40);
    ALTER TABLE dm_tasks       ADD COLUMN IF NOT EXISTS qty INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE dm_instances   ADD COLUMN IF NOT EXISTS qty INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE dm_instances   ADD COLUMN IF NOT EXISTS done_qty INTEGER;
    CREATE INDEX IF NOT EXISTS idx_dm_instances_user_due ON dm_instances(user_id, due_date);
    CREATE INDEX IF NOT EXISTS idx_dm_instances_due ON dm_instances(due_date);
  `)
}

// Requests wait for the tables (matters on a serverless cold start).
let ready
router.use((req, res, next) => {
  ready = ready || ensureTables().catch(err => { ready = null; throw err })
  ready.then(() => next(), next)
})

const wrap = fn => (req, res) => fn(req, res).catch(err => {
  if (err.status) return res.status(err.status).json({ success: false, message: err.message })
  if (err.code === '23505') return res.status(400).json({ success: false, message: 'That name already exists' })
  console.error('[digital-marketing]', err)
  res.status(500).json({ success: false, message: 'Something went wrong' })
})
const fail = (status, message) => Object.assign(new Error(message), { status })
const isAdmin = req => req.user.role_name === 'admin'
const toId = v => {
  const n = Number(v)
  if (!Number.isInteger(n) || n < 1) throw fail(400, 'Invalid id')
  return n
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ── Create due entries for recurring assignments ──────────────
async function syncInstances(today = todayIST()) {
  const { rows } = await db.query(`
    SELECT a.id, a.task_id, a.user_id, a.weekday, a.weekdays, t.task_type,
           a.effective_from::text  AS effective_from,
           a.end_date::text        AS end_date,
           a.generated_through::text AS generated_through,
           (t.is_active AND p.is_active AND u.is_active) AS live
    FROM dm_assignments a
    JOIN dm_tasks t    ON t.id = a.task_id
    JOIN dm_projects p ON p.id = t.project_id
    JOIN users u       ON u.id = a.user_id
    WHERE a.is_active AND t.task_type <> 'as_required'
      AND (a.generated_through IS NULL OR a.generated_through < $1::date)
  `, [today])

  for (const a of rows) {
    if (a.live) {
      // Look back to the start of the period last processed; the unique key
      // ignores anything already created.
      const last = a.generated_through || a.effective_from
      const lookback = a.task_type === 'monthly' ? `${last.slice(0, 7)}-01` : mondayOf(last)
      const from = lookback > a.effective_from ? lookback : a.effective_from
      const to = a.end_date && a.end_date < today ? a.end_date : today
      const list = occurrences(a.task_type, a.weekday, from, to, a.weekdays)
      if (list.length) {
        await db.query(`
          INSERT INTO dm_instances (assignment_id, task_id, user_id, period_date, due_date, original_due_date, qty)
          SELECT $1::int, $2::int, $3::uuid, p, d, d, (SELECT qty FROM dm_tasks WHERE id = $2::int) FROM unnest($4::date[], $5::date[]) AS x(p, d)
          ON CONFLICT (assignment_id, period_date) DO NOTHING
        `, [a.id, a.task_id, a.user_id, list.map(o => o.period), list.map(o => o.due)])
      }
    }
    await db.query(`UPDATE dm_assignments SET generated_through = $2 WHERE id = $1`, [a.id, today])
  }
}

// ── Projects ──────────────────────────────────────────────────
router.get('/projects', auth, wrap(async (req, res) => {
  const { rows } = await db.query(`
    SELECT p.*, (SELECT COUNT(*)::int FROM dm_tasks t WHERE t.project_id = p.id AND t.is_active) AS task_count
    FROM dm_projects p ORDER BY p.is_active DESC, p.name
  `)
  res.json({ success: true, data: rows })
}))

router.post('/projects', auth, adminOnly, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim()
  if (!name) throw fail(400, 'Project name is required')
  const { rows } = await db.query(
    `INSERT INTO dm_projects (name, description, created_by) VALUES ($1,$2,$3) RETURNING *`,
    [name, req.body.description || null, req.user.id])
  res.status(201).json({ success: true, data: rows[0] })
}))

router.put('/projects/:id', auth, adminOnly, wrap(async (req, res) => {
  const id = toId(req.params.id)
  const name = String(req.body.name || '').trim()
  if (!name) throw fail(400, 'Project name is required')
  const active = req.body.is_active !== false
  const { rows: [old] } = await db.query(`SELECT is_active FROM dm_projects WHERE id=$1`, [id])
  if (!old) throw fail(404, 'Project not found')
  await syncInstances()
  const { rows } = await db.query(
    `UPDATE dm_projects SET name=$1, description=$2, is_active=$3 WHERE id=$4 RETURNING *`,
    [name, req.body.description || null, active, id])
  // Switching back on: resume from today, do not back-fill the paused days.
  if (!old.is_active && active) await db.query(`
    UPDATE dm_assignments SET effective_from = GREATEST(start_date, $2::date), generated_through = NULL
    WHERE task_id IN (SELECT id FROM dm_tasks WHERE project_id=$1)`, [id, todayIST()])
  res.json({ success: true, data: rows[0] })
}))

// ── Task list ─────────────────────────────────────────────────
router.get('/tasks', auth, adminOnly, wrap(async (req, res) => {
  const { rows } = await db.query(`
    SELECT t.*, p.name AS project_name, p.is_active AS project_active,
           (SELECT COUNT(*)::int FROM dm_assignments a WHERE a.task_id = t.id AND a.is_active) AS assignee_count
    FROM dm_tasks t JOIN dm_projects p ON p.id = t.project_id
    ORDER BY t.is_active DESC, p.name, t.title
  `)
  res.json({ success: true, data: rows })
}))

// The fixed weekdays of a twice / thrice weekly task, sorted; null for other types.
function readDays(type, days) {
  const need = DAYS_PER_WEEK[type]
  if (!need) return null
  const list = Array.isArray(days) ? [...new Set(days.map(Number))].sort((a, b) => a - b) : []
  if (list.length !== need || !list.every(d => Number.isInteger(d) && d >= 1 && d <= 6))
    throw fail(400, `Select exactly ${need} days, Monday to Saturday`)
  return list
}

function readTask(body) {
  const title = String(body.title || '').trim()
  if (!title) throw fail(400, 'Task name is required')
  if (!TYPES.includes(body.task_type)) throw fail(400, 'Choose a frequency')
  if (!CATEGORIES.includes(body.category)) throw fail(400, 'Choose a task type')
  const qty = Number(body.qty ?? 1)
  if (!Number.isInteger(qty) || qty < 1 || qty > 1000) throw fail(400, 'Qty must be a whole number from 1 to 1000')
  return { title, qty, category: body.category, type: body.task_type, details: body.details || null, days: readDays(body.task_type, body.weekdays) }
}

// One new task per selected project, saved together or not at all.
router.post('/tasks', auth, adminOnly, wrap(async (req, res) => {
  const t = readTask(req.body)
  if (!Array.isArray(req.body.project_ids) || !req.body.project_ids.length) throw fail(400, 'Select at least one project')
  const ids = [...new Set(req.body.project_ids.map(toId))]
  const { rows } = await db.query(`
    INSERT INTO dm_tasks (project_id, title, details, task_type, created_by, weekdays, category, qty)
    SELECT p.id, $2::varchar, $3::text, $4::varchar, $5::uuid, $6::smallint[], $7::varchar, $8::int FROM dm_projects p
    WHERE p.id = ANY($1::int[]) AND p.is_active
      AND (SELECT COUNT(*) FROM dm_projects WHERE id = ANY($1::int[]) AND is_active) = cardinality($1::int[])
    RETURNING *`,
    [ids, t.title, t.details, t.type, req.user.id, t.days, t.category, t.qty])
  if (!rows.length) throw fail(400, 'A selected project is missing or inactive')
  res.status(201).json({ success: true, data: rows })
}))

router.put('/tasks/:id', auth, adminOnly, wrap(async (req, res) => {
  const id = toId(req.params.id)
  const t = readTask(req.body)
  const projectId = toId(req.body.project_id)
  const active = req.body.is_active !== false
  const { rows: [old] } = await db.query(
    `SELECT task_type, is_active, EXISTS(SELECT 1 FROM dm_assignments WHERE task_id=$1) AS used
     FROM dm_tasks WHERE id=$1`, [id])
  if (!old) throw fail(404, 'Task not found')
  if (old.used && old.task_type !== t.type)
    throw fail(400, 'Frequency cannot change after allocation. Deactivate this task and add a new one.')
  await syncInstances()
  const { rows } = await db.query(
    `UPDATE dm_tasks SET project_id=$1, title=$2, details=$3, task_type=$4, is_active=$5, weekdays=$7, category=$8, qty=$9 WHERE id=$6 RETURNING *`,
    [projectId, t.title, t.details, t.type, active, id, t.days, t.category, t.qty])
  // A new target also applies to untouched entries from today onwards.
  await db.query(
    `UPDATE dm_instances SET qty=$2 WHERE task_id=$1 AND status='pending' AND done_qty IS NULL AND due_date >= $3`,
    [id, t.qty, todayIST()])
  if (!old.is_active && active) await db.query(
    `UPDATE dm_assignments SET effective_from = GREATEST(start_date, $2::date), generated_through = NULL WHERE task_id=$1`,
    [id, todayIST()])
  res.json({ success: true, data: rows[0] })
}))

// ── Allocation ────────────────────────────────────────────────
router.get('/assignments', auth, adminOnly, wrap(async (req, res) => {
  await syncInstances()
  const { rows } = await db.query(`
    SELECT a.id, a.task_id, a.user_id, a.weekday, a.weekdays, a.is_active, t.qty,
           a.start_date::text AS start_date, a.end_date::text AS end_date,
           t.title AS task_title, t.task_type, t.category, p.name AS project_name, u.name AS user_name,
           (t.is_active AND p.is_active AND u.is_active) AS live
    FROM dm_assignments a
    JOIN dm_tasks t    ON t.id = a.task_id
    JOIN dm_projects p ON p.id = t.project_id
    JOIN users u       ON u.id = a.user_id
    WHERE a.is_active
    ORDER BY u.name, p.name, t.title
  `)
  res.json({ success: true, data: rows, today: todayIST() })
}))

router.post('/assignments', auth, adminOnly, wrap(async (req, res) => {
  const today = todayIST()
  const { task_ids, user_ids } = req.body
  if (!Array.isArray(task_ids) || !task_ids.length) throw fail(400, 'Select at least one task')
  if (!Array.isArray(user_ids) || !user_ids.length) throw fail(400, 'Select at least one user')
  if (!user_ids.every(u => UUID_RE.test(u))) throw fail(400, 'Invalid user')
  const start = req.body.start_date || today
  if (!isValidDate(start) || start < today) throw fail(400, 'Start date cannot be in the past')
  const weekday = Number(req.body.weekday || 1)
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 6) throw fail(400, 'Weekly day must be Monday to Saturday')

  const { rows: tasks } = await db.query(`
    SELECT t.id, t.title, t.task_type, t.weekdays FROM dm_tasks t JOIN dm_projects p ON p.id = t.project_id
    WHERE t.id = ANY($1::int[]) AND t.is_active AND p.is_active`, [task_ids.map(toId)])
  if (!tasks.length) throw fail(400, 'No active tasks selected')
  const { rows: users } = await db.query(`SELECT id FROM users WHERE id = ANY($1::uuid[]) AND is_active`, [user_ids])
  if (!users.length) throw fail(400, 'No active users selected')

  const dueDate = req.body.due_date || start
  if (tasks.some(t => t.task_type === 'as_required') && (!isValidDate(dueDate) || dueDate < today))
    throw fail(400, 'Due date for "As required" tasks cannot be in the past')

  // Days chosen on the allocation screen win over the task's own days.
  // Checked for every task before anything is saved.
  for (const task of tasks) task.days = readDays(task.task_type, req.body.task_days?.[task.id] || task.weekdays)

  let created = 0, skipped = 0
  for (const user of users) {
    const added = []
    for (const task of tasks) {
      let { rows: [a] } = await db.query(`
        INSERT INTO dm_assignments (task_id, user_id, weekday, start_date, effective_from, assigned_by, weekdays)
        VALUES ($1,$2,$3,$4,$4,$5,$6)
        ON CONFLICT (task_id, user_id) WHERE is_active DO NOTHING RETURNING id`,
        [task.id, user.id, weekday, start, req.user.id, task.days])
      let isNew = !!a
      if (task.task_type === 'as_required') {
        // Same person can be given the same task again on another date.
        if (!a) ({ rows: [a] } = await db.query(
          `SELECT id FROM dm_assignments WHERE task_id=$1 AND user_id=$2 AND is_active`, [task.id, user.id]))
        const { rowCount } = await db.query(`
          INSERT INTO dm_instances (assignment_id, task_id, user_id, period_date, due_date, original_due_date, qty)
          VALUES ($1,$2,$3,$4,$4,$4,(SELECT qty FROM dm_tasks WHERE id = $2)) ON CONFLICT (assignment_id, period_date) DO NOTHING`,
          [a.id, task.id, user.id, dueDate])
        isNew = rowCount > 0
      }
      if (isNew) { created++; added.push(task.title) } else skipped++
    }
    if (added.length) await createNotif(user.id, 'dm_task', 'Digital Marketing task assigned', added.join(', ').slice(0, 500))
  }
  await syncInstances(today)
  res.status(201).json({ success: true, created, skipped })
}))

// Change the weekly day(s). Applies from today onwards.
router.put('/assignments/:id', auth, adminOnly, wrap(async (req, res) => {
  const id = toId(req.params.id)
  const { rows: [a] } = await db.query(
    `SELECT t.task_type FROM dm_assignments a JOIN dm_tasks t ON t.id = a.task_id WHERE a.id=$1 AND a.is_active`, [id])
  if (!a) throw fail(404, 'Allocation not found')
  let weekday = 1, weekdays = null
  if (DAYS_PER_WEEK[a.task_type]) weekdays = readDays(a.task_type, req.body.weekdays)
  else {
    weekday = Number(req.body.weekday)
    if (a.task_type !== 'weekly' || !Number.isInteger(weekday) || weekday < 1 || weekday > 6)
      throw fail(400, 'Weekly day must be Monday to Saturday')
  }
  await syncInstances()
  await db.query(`
    UPDATE dm_assignments SET weekday=$2, weekdays=$4, effective_from = GREATEST(start_date, $3::date), generated_through = NULL
    WHERE id=$1`, [id, weekday, todayIST(), weekdays])
  await syncInstances()
  res.json({ success: true })
}))

// Stop an allocation. History stays in reports; future-dated entries are cancelled.
router.delete('/assignments/:id', auth, adminOnly, wrap(async (req, res) => {
  const id = toId(req.params.id)
  const today = todayIST()
  await syncInstances(today)
  const { rowCount } = await db.query(
    `UPDATE dm_assignments SET is_active=false, end_date=$2 WHERE id=$1 AND is_active`, [id, today])
  if (!rowCount) throw fail(404, 'Allocation not found')
  await db.query(
    `UPDATE dm_instances SET status='cancelled', updated_at=NOW()
     WHERE assignment_id=$1 AND due_date > $2 AND status IN ${OPEN}`, [id, today])
  res.json({ success: true })
}))

// ── Task entries ──────────────────────────────────────────────
const INSTANCE_SELECT = `
  SELECT i.id, i.task_id, i.user_id, i.qty, i.done_qty, i.status, i.comment, i.links,
         i.due_date::text AS due_date, i.original_due_date::text AS original_due_date,
         i.completed_at, (i.completed_at AT TIME ZONE 'Asia/Kolkata')::date::text AS completed_date,
         t.title AS task_title, t.details AS task_details, t.task_type, t.category,
         p.id AS project_id, p.name AS project_name, u.name AS user_name
  FROM dm_instances i
  JOIN dm_tasks t    ON t.id = i.task_id
  JOIN dm_projects p ON p.id = t.project_id
  JOIN users u       ON u.id = i.user_id
`

// Tasks with 2 or more missed (overdue, not completed) entries, per user.
async function repeatPending(today, userId) {
  const params = [today]
  if (userId) params.push(userId)
  const { rows } = await db.query(`
    SELECT i.user_id, i.task_id, u.name AS user_name, t.title AS task_title, t.task_type, t.category, p.name AS project_name,
           p.id AS project_id, COUNT(*)::int AS missed,
           MIN(i.due_date)::text AS oldest, MAX(i.due_date)::text AS latest
    FROM dm_instances i
    JOIN dm_tasks t    ON t.id = i.task_id
    JOIN dm_projects p ON p.id = t.project_id
    JOIN users u       ON u.id = i.user_id
    WHERE i.status IN ${OPEN} AND i.due_date < $1 ${userId ? 'AND i.user_id = $2' : ''}
    GROUP BY i.user_id, i.task_id, u.name, t.title, t.task_type, t.category, p.id, p.name
    HAVING COUNT(*) >= 2
    ORDER BY missed DESC, oldest
  `, params)
  return rows
}

// The next 3 working days (Monday to Saturday) after today.
function nextWorkingDays(today, count = 3) {
  const days = []
  for (let d = addDays(today, 1); days.length < count; d = addDays(d, 1)) if (dayOfWeek(d) !== 0) days.push(d)
  return days
}

// Active allocations of one user, plus what will fall due in the next 3 days.
// Upcoming entries are only calculated here, not saved: each is created on its
// own due date as usual.
async function lookAhead(userId, today) {
  const { rows: assigned } = await db.query(`
    SELECT a.id, a.task_id, a.weekday, a.weekdays,
           a.effective_from::text AS effective_from, a.end_date::text AS end_date,
           t.title AS task_title, t.task_type, t.category, t.qty, p.id AS project_id, p.name AS project_name
    FROM dm_assignments a
    JOIN dm_tasks t    ON t.id = a.task_id
    JOIN dm_projects p ON p.id = t.project_id
    WHERE a.user_id = $1 AND a.is_active AND t.is_active AND p.is_active
      AND (t.task_type <> 'as_required'
           OR EXISTS (SELECT 1 FROM dm_instances i WHERE i.assignment_id = a.id AND i.status IN ${OPEN}))
    ORDER BY t.category, p.name, t.title
  `, [userId])

  const days = nextWorkingDays(today)
  const end = days[days.length - 1]
  // Entries that already exist (future "as required", moved weekly) must not be listed twice.
  const { rows: existing } = await db.query(`
    SELECT assignment_id, period_date::text AS period FROM dm_instances
    WHERE user_id = $1 AND period_date >= $2`, [userId, addDays(today, -31)])
  const made = new Set(existing.map(e => `${e.assignment_id}:${e.period}`))

  const planned = []
  for (const a of assigned) {
    const from = a.effective_from > days[0] ? a.effective_from : days[0]
    const to = a.end_date && a.end_date < end ? a.end_date : end
    for (const o of occurrences(a.task_type, a.weekday, from, to, a.weekdays)) {
      if (made.has(`${a.id}:${o.period}`)) continue
      const { task_id, task_title, task_type, category, qty, project_id, project_name } = a
      planned.push({ key: `${a.id}:${o.period}`, task_id, task_title, task_type, category, qty, project_id, project_name, due_date: o.due })
    }
  }
  return { assigned, planned, next_days: days }
}

// The logged-in user's own list: everything still open + last 30 days completed.
router.get('/my-tasks', auth, wrap(async (req, res) => {
  const today = todayIST()
  await syncInstances(today)
  const { rows } = await db.query(`
    ${INSTANCE_SELECT}
    WHERE i.user_id = $1
      AND (i.status IN ${OPEN}
           OR (i.status = 'completed' AND (i.due_date >= $2 OR i.completed_at >= $2::date)))
    ORDER BY i.due_date, p.name, t.title
  `, [req.user.id, addDays(today, -30)])
  res.json({
    success: true, data: rows, today,
    repeats: await repeatPending(today, req.user.id),
    ...await lookAhead(req.user.id, today),
  })
}))

function cleanLinks(links) {
  if (!Array.isArray(links)) return []
  const out = []
  for (const raw of links) {
    let s = String(raw).trim()
    if (!s) continue
    if (/^www\./i.test(s)) s = `https://${s}`
    let url
    try { url = new URL(s) } catch { throw fail(400, `Not a valid link: ${s.slice(0, 80)}`) }
    // Only web links — these are rendered as clickable anchors.
    if (!['http:', 'https:'].includes(url.protocol)) throw fail(400, 'Links must start with http:// or https://')
    out.push(s.slice(0, 1000))
  }
  if (out.length > 20) throw fail(400, 'Maximum 20 links')
  return out
}

async function loadInstance(req) {
  const { rows: [row] } = await db.query(
    `SELECT *, due_date::text AS due, period_date::text AS period FROM dm_instances WHERE id=$1`, [toId(req.params.id)])
  if (!row || row.status === 'cancelled') throw fail(404, 'Task not found')
  if (row.user_id !== req.user.id && !isAdmin(req)) throw fail(403, 'This task is not assigned to you')
  return row
}

// Completion status + comment + links.
router.patch('/instances/:id', auth, wrap(async (req, res) => {
  const row = await loadInstance(req)
  const { status } = req.body
  if (!STATUSES.includes(status)) throw fail(400, 'Invalid status')
  const comment = String(req.body.comment || '').trim().slice(0, 5000)
  if (status === 'completed' && !comment) throw fail(400, 'Add a comment to mark the task completed')
  if (status === 'completed' && row.due > todayIST() && row.status !== 'completed') {
    const { rows: [t] } = await db.query(`SELECT task_type FROM dm_tasks WHERE id=$1`, [row.task_id])
    if (t.task_type !== 'as_required' && t.task_type !== 'weekly') throw fail(400, 'This task is not due yet')
  }
  // Qty done: left blank means "all of it" when completing.
  const given = req.body.done_qty
  const doneQty = given === undefined || given === null || given === ''
    ? (status === 'completed' ? row.qty : null) : Number(given)
  if (doneQty !== null && (!Number.isInteger(doneQty) || doneQty < 0 || doneQty > 100000)) throw fail(400, 'Qty done must be a whole number')
  if (status === 'completed' && doneQty < row.qty)
    throw fail(400, `Target is ${row.qty}. Save as "In progress" until all are done.`)
  await db.query(`
    UPDATE dm_instances SET status=$2::varchar, comment=$3, links=$4::jsonb, updated_at=NOW(), done_qty=$5,
      completed_at = CASE WHEN $2::varchar = 'completed' THEN COALESCE(completed_at, NOW()) END
    WHERE id=$1`, [row.id, status, comment || null, JSON.stringify(cleanLinks(req.body.links)), doneQty])
  res.json({ success: true })
}))

// Move a weekly task to another day (Mon–Sat) of the same week.
router.patch('/instances/:id/reschedule', auth, wrap(async (req, res) => {
  const row = await loadInstance(req)
  const { due_date } = req.body
  const { rows: [t] } = await db.query(`SELECT task_type FROM dm_tasks WHERE id=$1`, [row.task_id])
  if (t.task_type !== 'weekly') throw fail(400, 'Only weekly tasks can be moved')
  if (row.status === 'completed') throw fail(400, 'Task is already completed')
  if (!isValidDate(due_date) || dayOfWeek(due_date) === 0 || mondayOf(due_date) !== row.period)
    throw fail(400, 'Pick a Monday to Saturday in the same week')
  if (due_date < todayIST()) throw fail(400, 'Cannot move to a past date')
  await db.query(`UPDATE dm_instances SET due_date=$2, updated_at=NOW() WHERE id=$1`, [row.id, due_date])
  res.json({ success: true })
}))

// Admin: remove one entry (holiday, wrong allocation).
router.patch('/instances/:id/cancel', auth, adminOnly, wrap(async (req, res) => {
  const row = await loadInstance(req)
  if (row.status === 'completed') throw fail(400, 'A completed task cannot be cancelled')
  await db.query(`UPDATE dm_instances SET status='cancelled', updated_at=NOW() WHERE id=$1`, [row.id])
  res.json({ success: true })
}))

// ── Report data ───────────────────────────────────────────────
// Returns the detail rows; the web page builds each view from them.
router.get('/report', auth, wrap(async (req, res) => {
  const today = todayIST()
  const from = req.query.from || `${today.slice(0, 7)}-01`
  const to = req.query.to || today
  if (!isValidDate(from) || !isValidDate(to) || from > to) throw fail(400, 'Invalid date range')
  if (to > addDays(from, 366)) throw fail(400, 'Select a range of one year or less')
  await syncInstances(today)

  const where = [`i.status <> 'cancelled'`, `i.due_date BETWEEN $1 AND $2`]
  const params = [from, to]
  // Non-admins only ever see their own work.
  let userId = req.user.id
  if (isAdmin(req)) {
    userId = req.query.user_id || null
    if (userId && !UUID_RE.test(userId)) throw fail(400, 'Invalid user')
  }
  const projectId = req.query.project_id ? toId(req.query.project_id) : null
  const category = req.query.category || null
  if (category && !CATEGORIES.includes(category)) throw fail(400, 'Invalid task type')
  if (category) { params.push(category); where.push(`t.category = $${params.length}`) }
  if (userId) { params.push(userId); where.push(`i.user_id = $${params.length}`) }
  if (projectId) { params.push(projectId); where.push(`p.id = $${params.length}`) }

  const { rows } = await db.query(
    `${INSTANCE_SELECT} WHERE ${where.join(' AND ')} ORDER BY i.due_date, u.name, p.name, t.title`, params)
  let repeats = await repeatPending(today, userId)
  if (projectId) repeats = repeats.filter(r => r.project_id === projectId)
  if (category) repeats = repeats.filter(r => r.category === category)
  res.json({ success: true, data: rows, repeats, today, from, to })
}))

module.exports = router
module.exports.syncInstances = syncInstances
