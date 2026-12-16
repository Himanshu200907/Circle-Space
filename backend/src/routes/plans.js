// HINGLISH SUMMARY (BE-B): Ye file Group ke "Plans" tab ke liye hai — dosto ke sath trip ya hangout plan banana (title, date, location) aur har member ka Yes / No / Maybe RSVP save karna.

/**
 * @fileoverview Group hangout plans & RSVP routes.
 *
 * Layer / Owner : Backend Express Router, mounted in `backend/src/index.js`.
 * Storage       : SQLite (`plans`, `plan_rsvps`, `users`), guarded by `ensureGroupMember`.
 *
 * Key Exports   : `router` (default).
 *
 * Data Flow:
 *  1. `GET /:groupId/plans` returns all plans for a group enriched with attendee RSVP lists,
 *     aggregated `'yes'`/`'no'`/`'maybe'` counts, and the caller's current `myRsvp`.
 *  2. `POST /:groupId/plans` validates title and event date, saves optional alarm timestamp,
 *     auto-RSVPs the creator as `'yes'`, and updates the group's daily streak.
 *  3. `POST /plans/:planId/rsvp` enforces allowed statuses (`'yes' | 'no' | 'maybe'`) and
 *     upserts `(plan_id, user_id)` so each member holds at most one RSVP per plan.
 *  4. `DELETE /plans/:planId` restricts deletion to the plan creator or a group `'admin'`.
 */

import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { ensureGroupMember, recordGroupDailyActivity } from './groups.js';

const router = express.Router();

// ============================================================================
// Plan Listing, Creation, RSVP & Deletion Routes
// ============================================================================

/**
 * GET /api/groups/:groupId/plans
 * Lists all hangout plans for `:groupId` (newest-first) with RSVP counts and current user's status.
 */
// List plans for a group
router.get('/:groupId/plans', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const plans = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username
       FROM plans p
       JOIN users u ON u.id = p.created_by
       WHERE p.group_id = ?
       ORDER BY p.id DESC`
    )
    .all(groupId);

  const enriched = plans.map((plan) => {
    const rsvps = db
      .prepare(
        `SELECT r.status, u.id AS user_id, u.name, u.avatar_color
         FROM plan_rsvps r
         JOIN users u ON u.id = r.user_id
         WHERE r.plan_id = ?`
      )
      .all(plan.id);

    const yesList = rsvps.filter((r) => r.status === 'yes');
    const noList = rsvps.filter((r) => r.status === 'no');
    const maybeList = rsvps.filter((r) => r.status === 'maybe');
    const myRsvp = rsvps.find((r) => r.user_id === req.user.id)?.status || null;

    return {
      ...plan,
      myRsvp,
      counts: {
        yes: yesList.length,
        no: noList.length,
        maybe: maybeList.length,
      },
      rsvps,
    };
  });

  res.json({ plans: enriched });
});

/**
 * POST /api/groups/:groupId/plans
 * Creates a new plan/event in `:groupId`, automatically inserts a `'yes'` RSVP for the creator,
 * and records daily group activity for the streak counter.
 */
// Create a new plan/event in a group
router.post('/:groupId/plans', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const { title, description = '', eventDate, location = '', eventTimestamp = '', alarmEnabled = true } = req.body;
  if (!title || !title.trim() || !eventDate) {
    return res.status(400).json({ error: 'Plan title and date/time are required' });
  }

  const result = db
    .prepare(
      `INSERT INTO plans (group_id, created_by, title, description, event_date, location, event_timestamp, alarm_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      groupId,
      req.user.id,
      title.trim(),
      description.trim(),
      eventDate.trim(),
      location.trim(),
      String(eventTimestamp || '').trim(),
      alarmEnabled ? 1 : 0
    );

  // Creator automatically RSVPs 'yes'
  db.prepare('INSERT INTO plan_rsvps (plan_id, user_id, status) VALUES (?, ?, ?)').run(
    result.lastInsertRowid,
    req.user.id,
    'yes'
  );

  recordGroupDailyActivity(groupId, req.app.get('io'));
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ plan });
});

/**
 * POST /api/plans/:planId/rsvp
 * Submits or updates the caller's RSVP (`'yes'`, `'no'`, or `'maybe'`) for `:planId`.
 * Enforces group membership on `plan.group_id` and single-row-per-user uniqueness via `ON CONFLICT`.
 */
// RSVP to a plan (yes / no / maybe)
router.post('/plans/:planId/rsvp', authenticateToken, (req, res) => {
  const planId = Number(req.params.planId);
  const { status } = req.body;

  // Constraint: only the 3 canonical RSVP states are accepted
  if (!['yes', 'no', 'maybe'].includes(status)) {
    return res.status(400).json({ error: 'Status must be yes, no, or maybe' });
  }

  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId);
  if (!plan) {
    return res.status(404).json({ error: 'Plan not found' });
  }

  if (!ensureGroupMember(plan.group_id, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  // Upsert ensures a member can change their RSVP cleanly without duplicate rows
  db.prepare(
    `INSERT INTO plan_rsvps (plan_id, user_id, status, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(plan_id, user_id) DO UPDATE SET status = excluded.status, updated_at = datetime('now')`
  ).run(planId, req.user.id, status);

  res.json({ message: `RSVP updated to ${status}` });
});

/**
 * DELETE /api/plans/:planId
 * Deletes a group plan (restricted to the plan's `created_by` user or a group `'admin'`).
 */
// Delete a plan (creator or group admin)
router.delete('/plans/:planId', authenticateToken, (req, res) => {
  const planId = Number(req.params.planId);
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId);
  if (!plan) {
    return res.status(404).json({ error: 'Plan not found' });
  }

  const membership = ensureGroupMember(plan.group_id, req.user.id);
  if (!membership) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  if (plan.created_by !== req.user.id && membership.role !== 'admin') {
    return res.status(403).json({ error: 'Only the creator or admin can delete this plan' });
  }

  db.prepare('DELETE FROM plans WHERE id = ?').run(planId);
  res.json({ message: 'Plan deleted' });
});

export default router;
