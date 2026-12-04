const express = require('express');
const AuditLog = require('../models/AuditLog');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate, authorize('admin'));

// GET /api/audit?actor=&action=&entityId=&limit=
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { actor, action, entityId } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 500);

    // Only plain strings are accepted (blocks NoSQL operator injection)
    for (const [k, v] of Object.entries({ actor, action, entityId })) {
      if (v !== undefined && typeof v !== 'string') return res.status(400).json({ error: `${k} must be a string` });
    }

    const filter = {};
    if (actor) filter.actor = actor;
    if (action) filter.action = action.toUpperCase();
    if (entityId) filter.entityId = entityId;

    const [total, logs] = await Promise.all([
      AuditLog.countDocuments(filter),
      AuditLog.find(filter).sort({ timestamp: -1, _id: -1 }).limit(limit), // newest first
    ]);
    res.json({ total, returned: logs.length, data: logs });
  })
);

module.exports = router;
