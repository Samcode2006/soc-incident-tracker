const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config');
const User = require('../models/User');

// Verifies the Bearer token and attaches the user to req.user
async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Missing or malformed Authorization header. Use: Bearer <token>' });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    const msg = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
    return res.status(401).json({ error: msg });
  }

  try {
    const user = typeof payload.sub === 'string' ? await User.findById(payload.sub).lean() : null;
    if (!user) return res.status(401).json({ error: 'User no longer exists' });
    // Role is read from the database, so a role change takes effect immediately
    req.user = { id: user._id, name: user.name, email: user.email, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

// Role-based access control: authorize('admin', 'analyst')
function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden: insufficient permissions',
        yourRole: req.user.role,
        requiredRoles: roles,
      });
    }
    next();
  };
}

module.exports = { authenticate, authorize };
