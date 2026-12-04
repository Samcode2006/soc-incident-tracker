const express = require('express');
const Incident = require('../models/Incident');
const User = require('../models/User');
const { nextId } = require('../models/helpers');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate, authorize } = require('../middleware/auth');
const { audit } = require('../middleware/audit');

const router = express.Router();
router.use(authenticate);

const { SEVERITIES, STATUSES } = Incident;

// Allowed status transitions (incident lifecycle)
const TRANSITIONS = {
  open: ['investigating'],
  investigating: ['contained', 'resolved'],
  contained: ['investigating', 'resolved'],
  resolved: ['investigating', 'closed'], // can be reopened
  closed: [], // terminal
};

const canWrite = authorize('admin', 'analyst');
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function findIncident(req, res) {
  const incident = await Incident.findById(String(req.params.id).toUpperCase());
  if (!incident) {
    res.status(404).json({ error: `Incident ${req.params.id} not found` });
    return null;
  }
  return incident;
}

// GET /api/incidents/stats/summary  (must be before /:id)
router.get(
  '/stats/summary',
  asyncHandler(async (req, res) => {
    const [sev, stat, total] = await Promise.all([
      Incident.aggregate([{ $group: { _id: '$severity', n: { $sum: 1 } } }]),
      Incident.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      Incident.countDocuments(),
    ]);
    const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    sev.forEach((r) => { bySeverity[r._id] = r.n; });
    stat.forEach((r) => { byStatus[r._id] = r.n; });
    const active = total - byStatus.closed - byStatus.resolved;
    res.json({ total, active, bySeverity, byStatus });
  })
);

// GET /api/incidents?status=&severity=&assignee=&q=&page=&limit=
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { status, severity, assignee, q } = req.query;
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);

    // Query values must be plain strings (blocks NoSQL operator injection like ?status[$ne]=x)
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ error: `status must be one of: ${STATUSES.join(', ')}` });
    if (severity !== undefined && !SEVERITIES.includes(severity)) return res.status(400).json({ error: `severity must be one of: ${SEVERITIES.join(', ')}` });
    if (assignee !== undefined && typeof assignee !== 'string') return res.status(400).json({ error: 'assignee must be a user id string' });
    if (q !== undefined && typeof q !== 'string') return res.status(400).json({ error: 'q must be a string' });

    const filter = {};
    if (status) filter.status = status;
    if (severity) filter.severity = severity;
    if (assignee) filter.assignee = assignee;
    if (q) {
      const re = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ title: re }, { description: re }];
    }

    const [total, data] = await Promise.all([
      Incident.countDocuments(filter),
      Incident.find(filter).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * limit).limit(limit),
    ]);
    res.json({ page, limit, total, totalPages: Math.ceil(total / limit) || 1, data });
  })
);

// GET /api/incidents/:id
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const incident = await findIncident(req, res);
    if (incident) res.json(incident);
  })
);

// POST /api/incidents  (analyst, admin)
router.post(
  '/',
  canWrite,
  asyncHandler(async (req, res) => {
    const { title, description, severity } = req.body || {};
    const errors = [];
    if (typeof title !== 'string' || title.trim().length < 5) errors.push('title must be at least 5 characters');
    if (typeof description !== 'string' || description.trim().length < 10) errors.push('description must be at least 10 characters');
    if (!SEVERITIES.includes(severity)) errors.push(`severity must be one of: ${SEVERITIES.join(', ')}`);
    if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });

    const incident = await Incident.create({
      _id: await nextId('incident', 'INC', 1000),
      title,
      description,
      severity,
      status: 'open',
      createdBy: req.user.id,
    });
    await audit({ actor: req.user.id, action: 'INCIDENT_CREATED', entity: 'incident', entityId: incident._id, details: { severity }, ip: req.ip });
    res.status(201).json(incident);
  })
);

// PUT /api/incidents/:id  (analyst, admin) - edit title/description/severity
router.put(
  '/:id',
  canWrite,
  asyncHandler(async (req, res) => {
    const incident = await findIncident(req, res);
    if (!incident) return;
    if (incident.status === 'closed') return res.status(409).json({ error: 'Closed incidents cannot be edited' });

    const { title, description, severity } = req.body || {};
    const errors = [];
    if (title !== undefined && (typeof title !== 'string' || title.trim().length < 5)) errors.push('title must be at least 5 characters');
    if (description !== undefined && (typeof description !== 'string' || description.trim().length < 10)) errors.push('description must be at least 10 characters');
    if (severity !== undefined && !SEVERITIES.includes(severity)) errors.push(`severity must be one of: ${SEVERITIES.join(', ')}`);
    if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });

    const changes = {};
    if (title !== undefined) { changes.title = { from: incident.title, to: title.trim() }; incident.title = title; }
    if (description !== undefined) { changes.description = 'updated'; incident.description = description; }
    if (severity !== undefined) { changes.severity = { from: incident.severity, to: severity }; incident.severity = severity; }
    await incident.save();

    await audit({ actor: req.user.id, action: 'INCIDENT_UPDATED', entity: 'incident', entityId: incident._id, details: changes, ip: req.ip });
    res.json(incident);
  })
);

// PATCH /api/incidents/:id/status  (analyst, admin) - enforces workflow
router.patch(
  '/:id/status',
  canWrite,
  asyncHandler(async (req, res) => {
    const incident = await findIncident(req, res);
    if (!incident) return;

    const { status } = req.body || {};
    if (!STATUSES.includes(status)) return res.status(400).json({ error: `status must be one of: ${STATUSES.join(', ')}` });

    const allowed = TRANSITIONS[incident.status];
    if (!allowed.includes(status)) {
      return res.status(409).json({
        error: `Invalid transition: ${incident.status} -> ${status}`,
        currentStatus: incident.status,
        allowedNext: allowed,
      });
    }

    const from = incident.status;
    incident.status = status;
    await incident.save();
    await audit({ actor: req.user.id, action: 'INCIDENT_STATUS_CHANGED', entity: 'incident', entityId: incident._id, details: { from, to: status }, ip: req.ip });
    res.json(incident);
  })
);

// PATCH /api/incidents/:id/assign  (admin only)
router.patch(
  '/:id/assign',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const incident = await findIncident(req, res);
    if (!incident) return;

    const { assignee } = req.body || {};
    if (typeof assignee !== 'string' || !assignee) return res.status(400).json({ error: 'assignee (user id such as USR-2) is required' });

    const user = await User.findById(assignee.toUpperCase());
    if (!user) return res.status(404).json({ error: `User ${assignee} not found` });
    if (user.role === 'viewer') return res.status(400).json({ error: 'Cannot assign an incident to a viewer. Assignee must be an analyst or admin.' });

    const from = incident.assignee;
    incident.assignee = user._id;
    await incident.save();
    await audit({ actor: req.user.id, action: 'INCIDENT_ASSIGNED', entity: 'incident', entityId: incident._id, details: { from, to: user._id }, ip: req.ip });
    res.json(incident);
  })
);

// POST /api/incidents/:id/comments  (analyst, admin)
router.post(
  '/:id/comments',
  canWrite,
  asyncHandler(async (req, res) => {
    const incident = await findIncident(req, res);
    if (!incident) return;

    const { text } = req.body || {};
    if (typeof text !== 'string' || text.trim().length < 2) {
      return res.status(400).json({ error: 'Validation failed', details: ['text must be at least 2 characters'] });
    }

    const comment = { id: incident.comments.length + 1, author: req.user.id, text: text.trim(), createdAt: new Date() };
    incident.comments.push(comment);
    await incident.save();
    await audit({ actor: req.user.id, action: 'COMMENT_ADDED', entity: 'incident', entityId: incident._id, ip: req.ip });
    res.status(201).json(comment);
  })
);

// DELETE /api/incidents/:id  (admin only)
router.delete(
  '/:id',
  authorize('admin'),
  asyncHandler(async (req, res) => {
    const incident = await findIncident(req, res);
    if (!incident) return;
    await incident.deleteOne();
    await audit({ actor: req.user.id, action: 'INCIDENT_DELETED', entity: 'incident', entityId: incident._id, details: { title: incident.title }, ip: req.ip });
    res.json({ message: `Incident ${incident._id} deleted` });
  })
);

module.exports = router;
