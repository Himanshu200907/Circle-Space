import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { ensureGroupMember, recordGroupDailyActivity } from './groups.js';

const router = express.Router();

// List polls for a group with vote counts
router.get('/:groupId/polls', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const polls = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username
       FROM polls p
       JOIN users u ON u.id = p.created_by
       WHERE p.group_id = ?
       ORDER BY p.id DESC`
    )
    .all(groupId);

  const enriched = polls.map((poll) => {
    const options = JSON.parse(poll.options_json || '[]');
    const votes = db
      .prepare('SELECT user_id, option_index FROM poll_votes WHERE poll_id = ?')
      .all(poll.id);

    const myVote = votes.find((v) => v.user_id === req.user.id)?.option_index ?? null;
    const counts = options.map((_opt, idx) => votes.filter((v) => v.option_index === idx).length);

    return {
      id: poll.id,
      group_id: poll.group_id,
      created_by: poll.created_by,
      creator_name: poll.creator_name,
      question: poll.question,
      options,
      counts,
      totalVotes: votes.length,
      myVote,
      created_at: poll.created_at,
    };
  });

  res.json({ polls: enriched });
});

// Create a WhatsApp-style poll in a group
router.post('/:groupId/polls', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const question = (req.body.question || '').trim();
  const options = Array.isArray(req.body.options)
    ? req.body.options.map((o) => String(o).trim()).filter(Boolean)
    : [];

  if (!question || options.length < 2) {
    return res.status(400).json({ error: 'Question and at least 2 options are required' });
  }

  const result = db
    .prepare('INSERT INTO polls (group_id, created_by, question, options_json) VALUES (?, ?, ?, ?)')
    .run(groupId, req.user.id, question, JSON.stringify(options.slice(0, 6)));

  recordGroupDailyActivity(groupId, req.app.get('io'));
  res.status(201).json({ id: result.lastInsertRowid, message: 'Poll created' });
});

// Vote on a poll option
router.post('/polls/:pollId/vote', authenticateToken, (req, res) => {
  const pollId = Number(req.params.pollId);
  const optionIndex = Number(req.body.optionIndex);

  const poll = db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
  if (!poll) {
    return res.status(404).json({ error: 'Poll not found' });
  }
  if (!ensureGroupMember(poll.group_id, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const options = JSON.parse(poll.options_json || '[]');
  if (Number.isNaN(optionIndex) || optionIndex < 0 || optionIndex >= options.length) {
    return res.status(400).json({ error: 'Invalid poll option' });
  }

  db.prepare(
    `INSERT INTO poll_votes (poll_id, user_id, option_index, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(poll_id, user_id) DO UPDATE SET option_index = excluded.option_index, updated_at = datetime('now')`
  ).run(pollId, req.user.id, optionIndex);

  res.json({ message: 'Vote recorded' });
});

// Delete a poll
router.delete('/polls/:pollId', authenticateToken, (req, res) => {
  const pollId = Number(req.params.pollId);
  const poll = db.prepare('SELECT * FROM polls WHERE id = ?').get(pollId);
  if (!poll) return res.status(404).json({ error: 'Poll not found' });

  const membership = ensureGroupMember(poll.group_id, req.user.id);
  if (!membership) return res.status(403).json({ error: 'Not a member' });
  if (poll.created_by !== req.user.id && membership.role !== 'admin') {
    return res.status(403).json({ error: 'Only creator or admin can delete this poll' });
  }

  db.prepare('DELETE FROM polls WHERE id = ?').run(pollId);
  res.json({ message: 'Poll deleted' });
});

export default router;
