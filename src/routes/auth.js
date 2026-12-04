const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { nextId } = require('../models/helpers');
const asyncHandler = require('../utils/asyncHandler');
const { audit } = require('../middleware/audit');
const { authenticate } = require('../middleware/auth');
const { JWT_SECRET, JWT_EXPIRES_IN, MAX_FAILED_ATTEMPTS, LOCK_MINUTES, LOGIN_RATE_LIMIT } = require('../config');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: LOGIN_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts from this IP. Try again in a minute.' },
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/auth/register  - public sign-up, always creates a 'viewer'
router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { name, email, password } = req.body || {};
    const errors = [];
    if (typeof name !== 'string' || name.trim().length < 2) errors.push('name must be at least 2 characters');
    if (typeof email !== 'string' || !EMAIL_RE.test(email)) errors.push('a valid email is required');
    if (typeof password !== 'string' || password.length < 8) errors.push('password must be at least 8 characters');
    if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });

    const normalizedEmail = email.toLowerCase().trim();
    if (await User.exists({ email: normalizedEmail })) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const user = await User.create({
      _id: await nextId('user', 'USR'),
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: bcrypt.hashSync(password, 10),
      role: 'viewer',
    });
    await audit({ actor: user._id, action: 'USER_REGISTERED', entity: 'user', entityId: user._id, ip: req.ip });

    res.status(201).json({
      message: 'Registered successfully',
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  })
);

// POST /api/auth/login  - with brute-force lockout
router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    // typeof checks also block NoSQL injection such as {"email": {"$ne": null}}
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      return res.status(400).json({ error: 'email and password are required (as strings)' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });

    // Same generic message for unknown user and bad password (avoids user enumeration)
    if (!user) {
      await audit({ actor: 'unknown', action: 'LOGIN_FAILED', entity: 'user', details: { email, reason: 'unknown email' }, ip: req.ip });
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await audit({ actor: user._id, action: 'LOGIN_BLOCKED_LOCKED', entity: 'user', entityId: user._id, ip: req.ip });
      return res.status(423).json({
        error: 'Account temporarily locked due to too many failed login attempts',
        lockedUntil: user.lockedUntil,
      });
    }

    if (!bcrypt.compareSync(password, user.passwordHash)) {
      user.failedAttempts += 1;
      let lockedNow = false;
      if (user.failedAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
        user.failedAttempts = 0;
        lockedNow = true;
      }
      await user.save();
      await audit({
        actor: user._id,
        action: lockedNow ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
        entity: 'user',
        entityId: user._id,
        details: { reason: 'bad password' },
        ip: req.ip,
      });
      if (lockedNow) {
        return res.status(423).json({
          error: `Too many failed attempts. Account locked for ${LOCK_MINUTES} minutes.`,
          lockedUntil: user.lockedUntil,
        });
      }
      return res.status(401).json({
        error: 'Invalid email or password',
        attemptsRemaining: MAX_FAILED_ATTEMPTS - user.failedAttempts,
      });
    }

    user.failedAttempts = 0;
    user.lockedUntil = null;
    await user.save();

    const token = jwt.sign({ sub: user._id, role: user.role }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
    await audit({ actor: user._id, action: 'LOGIN_SUCCESS', entity: 'user', entityId: user._id, ip: req.ip });

    res.json({
      message: 'Login successful',
      token,
      expiresIn: JWT_EXPIRES_IN,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  })
);

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
