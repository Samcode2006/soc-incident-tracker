const express = require('express');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate, authorize } = require('../middleware/auth');
const { audit } = require('../middleware/audit');

const router = express.Router();
router.use(authenticate, authorize('admin'));

const ROLES = ['admin', 'analyst', 'viewer'];
const publicUser = (u) => ({
  id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  locked: Boolean(u.lockedUntil && u.lockedUntil > new Date()),
  createdAt: u.createdAt,
});

async function findUser(req, res) {
  const user = await User.findById(String(req.params.id).toUpperCase());
  if (!user) res.status(404).json({ error: 'User not found' });
  return user;
}

// GET /api/users
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const users = await User.find().sort({ createdAt: 1, _id: 1 });
    res.json({ total: users.length, data: users.map(publicUser) });
  })
);

// PATCH /api/users/:id/role
router.patch(
  '/:id/role',
  asyncHandler(async (req, res) => {
    const user = await findUser(req, res);
    if (!user) return;

    const { role } = req.body || {};
    if (!ROLES.includes(role)) return res.status(400).json({ error: `role must be one of: ${ROLES.join(', ')}` });
    if (user._id === req.user.id) return res.status(400).json({ error: 'You cannot change your own role' });

    const from = user.role;
    user.role = role;
    await user.save();
    await audit({ actor: req.user.id, action: 'USER_ROLE_CHANGED', entity: 'user', entityId: user._id, details: { from, to: role }, ip: req.ip });
    res.json(publicUser(user));
  })
);

// POST /api/users/:id/unlock
router.post(
  '/:id/unlock',
  asyncHandler(async (req, res) => {
    const user = await findUser(req, res);
    if (!user) return;
    user.lockedUntil = null;
    user.failedAttempts = 0;
    await user.save();
    await audit({ actor: req.user.id, action: 'USER_UNLOCKED', entity: 'user', entityId: user._id, ip: req.ip });
    res.json({ message: `User ${user._id} unlocked`, user: publicUser(user) });
  })
);

module.exports = router;
