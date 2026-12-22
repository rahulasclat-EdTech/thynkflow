// ============================================================
//  ThynkFlow — LEADS ADDITIONS
//  ADD these routes to backend/src/routes/leads.js
//  Also run the SQL migration below in your DB first.
// ============================================================
//
//  --- SQL MIGRATION (run once in your PostgreSQL DB) ---
//
//  ALTER TABLE leads ADD COLUMN IF NOT EXISTS product_id INTEGER REFERENCES products(id);
//  ALTER TABLE leads ADD COLUMN IF NOT EXISTS product_detail TEXT;
//  ALTER TABLE leads ADD COLUMN IF NOT EXISTS admin_remark TEXT;
//
//  CREATE TABLE IF NOT EXISTS communication_logs (
//    id            SERIAL PRIMARY KEY,
//    lead_id       INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
//    agent_id      INTEGER NOT NULL REFERENCES users(id),
//    type          VARCHAR(20) NOT NULL CHECK (type IN ('call','whatsapp','email')),
//    direction     VARCHAR(10) DEFAULT 'outbound' CHECK (direction IN ('outbound','inbound')),
//    note          TEXT,
//    duration_sec  INTEGER,   -- for calls only
//    created_at    TIMESTAMP DEFAULT NOW()
//  );
//  CREATE INDEX IF NOT EXISTS idx_comm_logs_lead ON communication_logs(lead_id);
//  CREATE INDEX IF NOT EXISTS idx_comm_logs_agent ON communication_logs(agent_id);
//
// ============================================================

const express = require('express');
const db = require('../config/db');
const { auth, adminOnly } = require('../middleware/auth');
const { createNotif } = require('./notifications');
const { notifyLeadAssignedEmail } = require('./reminders');

const router = express.Router(); // attach to existing leads router

// Self-migrating: tags a communication_logs row as originating from the
// follow-up flow (vs. an ad-hoc call), so agent-wise call counts can
// include a "follow-up calls" sub-count and the detail view can
// highlight which calls were follow-up completions.
db.query(`ALTER TABLE communication_logs ADD COLUMN IF NOT EXISTS is_followup BOOLEAN DEFAULT false`)
  .catch(err => console.error('communication_logs.is_followup migration error:', err.message))

// POST /api/leads/cleanup-duplicate-calls  — ADMIN ONLY, one-time fix
// Collapses existing duplicate 'call' communication_logs (from before the
// upsert fix above) down to one row per lead per calendar day, keeping
// the most recent entry (the one with the real discussion note, since
// the auto-logged "Call from app" entries were always created first).
// Safe to run more than once — a no-op once data is already deduped.
router.post('/cleanup-duplicate-calls', auth, adminOnly, async (req, res) => {
  try {
    const { rows } = await db.query(`
      DELETE FROM communication_logs
      WHERE type = 'call' AND id NOT IN (
        SELECT DISTINCT ON (lead_id, (created_at AT TIME ZONE 'Asia/Kolkata')::date) id
        FROM communication_logs
        WHERE type = 'call'
        ORDER BY lead_id, (created_at AT TIME ZONE 'Asia/Kolkata')::date, created_at DESC
      )
      RETURNING id
    `);
    res.json({ success: true, deleted: rows.length, message: `Removed ${rows.length} duplicate call log(s)` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/leads/backfill-followup-flags  — ADMIN ONLY, one-time fix
// Re-tags historic 'call' communication_logs as follow-up calls when, at
// the moment of the call, the lead's most recent call_logs entry had a
// next_followup_date on/before that day. Add ?dry=true to only count.
router.post('/backfill-followup-flags', auth, adminOnly, async (req, res) => {
  try {
    const dry = req.query.dry === 'true';
    const candidate = `
      c.type = 'call' AND COALESCE(c.is_followup, false) = false AND EXISTS (
        SELECT 1 FROM (
          SELECT cl.next_followup_date FROM call_logs cl
           WHERE cl.lead_id = c.lead_id AND cl.called_at < c.created_at
           ORDER BY cl.called_at DESC, cl.id DESC LIMIT 1
        ) prev
        WHERE prev.next_followup_date IS NOT NULL
          AND prev.next_followup_date <= (c.created_at AT TIME ZONE 'Asia/Kolkata')::date
      )`;
    if (dry) {
      const { rows: [r] } = await db.query(`SELECT COUNT(*)::int AS n FROM communication_logs c WHERE ${candidate}`);
      return res.json({ success: true, dry: true, would_update: r.n });
    }
    const { rows } = await db.query(`UPDATE communication_logs c SET is_followup = true WHERE ${candidate} RETURNING c.id`);
    res.json({ success: true, updated: rows.length, message: `Tagged ${rows.length} past call(s) as follow-up calls` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/leads/:id/product  — assign or update product on a lead
router.patch('/:id/product', auth, async (req, res) => {
  try {
    const { product_id, product_detail } = req.body;
    const { rows } = await db.query(
      `UPDATE leads
          SET product_id     = $1,
              product_detail = $2,
              updated_at     = NOW()
        WHERE id = $3
        RETURNING *`,
      [product_id || null, product_detail || null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Lead not found' });
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ------------------------------------------------------------------
// COMMUNICATION LOGS
// ------------------------------------------------------------------

// GET /api/leads/:id/communications  — fetch all comm logs for a lead
router.get('/:id/communications', auth, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT cl.*, u.name as agent_name, u.phone as agent_phone
         FROM communication_logs cl
         JOIN users u ON cl.agent_id = u.id
        WHERE cl.lead_id = $1
        ORDER BY cl.created_at DESC`,
      [req.params.id]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/leads/:id/communications  — log a new comm event
// NOTE: for type='call' this UPSERTS — one entry per lead per calendar
// day. Previously every dial (auto-logged as "Call from app") AND every
// post-call save each created a brand-new row, which double/triple-
// counted the same phone call in "calls made" reports. Now a second
// call log the same day updates the existing row (latest note/status
// wins) instead of stacking a duplicate. whatsapp/email logs are
// unaffected — those can legitimately happen multiple times a day.
router.post('/:id/communications', auth, async (req, res) => {
  try {
    const { type, direction, note, duration_sec, is_followup, auto } = req.body;
    if (!['call', 'whatsapp', 'email'].includes(type)) {
      return res.status(400).json({ success: false, message: 'type must be call, whatsapp, or email' });
    }

    // ── Follow-up detection (server-side) ─────────────────────────
    // A call counts as a FOLLOW-UP call when the lead has a follow-up
    // that is due (today) or overdue at the moment the call is logged —
    // no matter which screen the agent used (Follow-ups tab, Leads list
    // "Call", Post-Call "Update", lead detail…). Previously only the two
    // Follow-ups screens sent is_followup:true, so any follow-up done
    // via the normal Call/Update flow was never counted in Daily Calls.
    let followupFlag = !!is_followup;
    if (type === 'call' && !followupFlag) {
      try {
        const { rows: due } = await db.query(
          `SELECT 1 FROM (
             SELECT next_followup_date FROM call_logs
              WHERE lead_id = $1 ORDER BY id DESC LIMIT 1
           ) latest
           WHERE latest.next_followup_date IS NOT NULL
             AND latest.next_followup_date <= (NOW() AT TIME ZONE 'Asia/Kolkata')::date`,
          [req.params.id]
        );
        followupFlag = due.length > 0;
      } catch (e) { console.error('follow-up detection error:', e.message); }
    }

    // Logged activity moves the lead's update time. `auto` marks the log the
    // app writes just by tapping Call, which is not an update on its own.
    const touchLead = async () => {
      if (!auto) await db.query(`UPDATE leads SET updated_at = NOW() WHERE id = $1`, [req.params.id]);
    };

    if (type === 'call') {
      const { rows: existing } = await db.query(
        `SELECT id, is_followup FROM communication_logs
          WHERE lead_id = $1 AND type = 'call'
            AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
          ORDER BY created_at DESC LIMIT 1`,
        [req.params.id]
      );
      if (existing.length) {
        // Once a day's call is tagged as follow-up-originated, keep that
        // tag even if a later (non-follow-up) call that same day updates
        // this row — otherwise the follow-up count silently loses entries
        // whenever an agent also dials the same lead ad-hoc that day.
        const keepFollowupTag = existing[0].is_followup || followupFlag;
        const { rows } = await db.query(
          `UPDATE communication_logs
              SET agent_id = $1, direction = $2, note = $3,
                  duration_sec = COALESCE($4, duration_sec), created_at = NOW(),
                  is_followup = $5
            WHERE id = $6
            RETURNING *`,
          [req.user.id, direction || 'outbound', note || '', duration_sec || null, keepFollowupTag, existing[0].id]
        );
        await touchLead();
        return res.status(200).json({ success: true, data: rows[0], updated: true });
      }
    }

    const { rows } = await db.query(
      `INSERT INTO communication_logs (lead_id, agent_id, type, direction, note, duration_sec, is_followup)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [req.params.id, req.user.id, type, direction || 'outbound', note || '', duration_sec || null, followupFlag]
    );
    await touchLead();
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/leads/communications/:logId  — delete a log entry (admin only)
router.delete('/communications/:logId', auth, adminOnly, async (req, res) => {
  try {
    await db.query('DELETE FROM communication_logs WHERE id = $1', [req.params.logId]);
    res.json({ success: true, message: 'Log deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ------------------------------------------------------------------
// BULK CREATE WITH PRODUCT (paste / excel import)
// These replace / augment the existing bulk-create logic.
// When you process uploaded Excel rows, map the "Product" column to
// product_id by looking up the products table by name.
// ------------------------------------------------------------------

// POST /api/leads/lookup-products  — resolve product names → IDs (for paste/import)
router.post('/lookup-products', auth, async (req, res) => {
  try {
    const { names } = req.body; // array of product name strings
    if (!Array.isArray(names) || !names.length) {
      return res.json({ success: true, data: {} });
    }
    const { rows } = await db.query(
      `SELECT id, name FROM products WHERE LOWER(name) = ANY($1::text[]) AND is_active = true`,
      [names.map(n => n.toLowerCase())]
    );
    const map = {};
    rows.forEach(r => { map[r.name.toLowerCase()] = r.id; });
    res.json({ success: true, data: map });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});


// ------------------------------------------------------------------
// BULK CREATE — POST /api/leads/bulk
// Used by Excel import and paste import
// Body: { leads: [ { name, phone, email, city, source, status,
//                    school_name, lead_type, creation_comment,
//                    product_id, assigned_to } ] }
// ------------------------------------------------------------------
router.post('/bulk', auth, async (req, res) => {
  try {
    const { leads } = req.body
    if (!Array.isArray(leads) || leads.length === 0) {
      return res.status(400).json({ success: false, message: 'No leads provided' })
    }

    // Filter out rows with no name and no phone
    const valid = leads.filter(l => (l.name || l.contact_name || '').toString().trim() || (l.phone || '').toString().trim())
    if (!valid.length) return res.json({ success: true, created: 0, skipped: leads.length })

    // Build a single multi-row INSERT for speed (handles 100 rows at once)
    const values = []
    const params = []
    let p = 1

    for (const lead of valid) {
      values.push(`($${p},$${p+1},$${p+2},$${p+3},$${p+4},$${p+5},$${p+6},$${p+7},$${p+8},$${p+9},$${p+10},$${p+11},NOW(),NOW())`)
      params.push(
        (lead.contact_name || lead.name || '').toString().trim(),
        lead.school_name?.toString().trim()      || null,
        (lead.phone || '').toString().trim()      || null,
        lead.email?.toString().trim()             || null,
        lead.city?.toString().trim()              || null,
        lead.source?.toString().trim()            || null,
        lead.status                               || 'new',
        lead.product_id                           || null,
        lead.creation_comment?.toString().trim()  || null,
        lead.assigned_to                          || req.user.id,
        lead.lead_type?.toString().trim()         || 'B2C',
        lead.creation_comment?.toString().trim()  || null
      )
      p += 12
    }

    const sql = `
      INSERT INTO leads (
        contact_name, school_name, phone, email, city, source,
        status, product_id, admin_remark, assigned_to,
        lead_type, creation_comment, created_at, updated_at
      ) VALUES ${values.join(',')}
      RETURNING id
    `
    const { rows } = await db.query(sql, params)

    // How many of the just-imported leads share a phone with another lead
    // (an existing one, or another row in this same import)?
    let duplicates = 0
    try {
      const { rows: [d] } = await db.query(
        `SELECT COUNT(*)::int AS n FROM leads l
          WHERE l.id = ANY($1::uuid[])
            AND LENGTH(RIGHT(REGEXP_REPLACE(COALESCE(l.phone,''), '\\D', '', 'g'), 10)) >= 7
            AND EXISTS (SELECT 1 FROM leads d WHERE d.id <> l.id
                 AND RIGHT(REGEXP_REPLACE(COALESCE(d.phone,''), '\\D', '', 'g'), 10)
                   = RIGHT(REGEXP_REPLACE(COALESCE(l.phone,''), '\\D', '', 'g'), 10))`,
        [rows.map(r => r.id)])
      duplicates = d.n
    } catch (e) { /* non-critical */ }

    res.json({
      success: true,
      created: rows.length,
      submitted: valid.length,
      skipped: leads.length - valid.length,
      duplicates,
    })
  } catch (err) {
    console.error('Bulk import error:', err.message)
    res.status(500).json({ success: false, message: err.message })
  }
})

// ------------------------------------------------------------------
// ASSIGN LEADS IN BULK — POST /api/leads/assign
// Body: { lead_ids: [uuid, uuid...], assigned_to: uuid }
// ------------------------------------------------------------------
router.post('/assign', auth, async (req, res) => {
  try {
    const { lead_ids, assigned_to } = req.body
    if (!Array.isArray(lead_ids) || !lead_ids.length)
      return res.status(400).json({ success: false, message: 'No lead_ids provided' })
    if (!assigned_to)
      return res.status(400).json({ success: false, message: 'assigned_to is required' })

    // assigned_to = null means UNASSIGN
    await db.query(
      `UPDATE leads SET assigned_to = $1, updated_at = NOW() WHERE id = ANY($2::uuid[])`,
      [assigned_to || null, lead_ids]
    )

    if (assigned_to) {
      try {
        const { rows: assignedLeads } = await db.query(
          `SELECT id, COALESCE(contact_name, school_name, 'Lead') AS lead_name FROM leads WHERE id = ANY($1::uuid[])`,
          [lead_ids]
        )
        for (const l of assignedLeads) {
          createNotif(assigned_to, 'lead_assigned', '👤 Lead Assigned to You',
            `Lead "${l.lead_name}" has been assigned to you`, l.id)
        }
      } catch {}
      notifyLeadAssignedEmail(lead_ids, assigned_to) // fire-and-forget email reminder
    }

    res.json({ success: true, updated: lead_ids.length })
  } catch (err) {
    res.status(500).json({ success: false, message: err.message })
  }
})

module.exports = router;

/*
  HOW TO WIRE THIS INTO leads.js
  ================================
  Option A — if you keep it as a separate file (recommended):
    In index.js, BEFORE the existing leads route:
      const leadCommRoutes = require('./routes/leads_additions');
      app.use('/api/leads', leadCommRoutes);

  Option B — paste the route handlers directly into leads.js above `module.exports`.

  NOTE: The DELETE /communications/:logId route must come before /:id
  routes in the router to avoid Express treating "communications" as an :id.
  In leads.js, add this near the top of the file (after other fixed-path routes):

    router.delete('/communications/:logId', auth, adminOnly, async (req, res) => { ... });
*/

// ── ADD THIS to your main leads.js GET / route ────────────────
// In the leads list query, add school_name filter support.
// Find the WHERE clause building section and add:
//
// const schoolFilter = req.query.school_name
// if (schoolFilter) {
//   conditions.push(`l.school_name ILIKE $${params.length + 1}`)
//   params.push(`%${schoolFilter}%`)
// }
//
// OR if using a simpler approach, add to existing WHERE:
// AND ($N::text IS NULL OR l.school_name ILIKE $N)
//
// Also ensure settings route groups by category and returns school_name:
// The existing /api/settings route should already do this since it groups
// all app_settings by category key. School names will auto-appear once
// added via POST /api/settings with category: 'school_name'
