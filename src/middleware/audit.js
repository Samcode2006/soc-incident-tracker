const AuditLog = require('../models/AuditLog');

// Append an entry to the audit log. A logging failure must never break the request.
async function audit({ actor, action, entity, entityId, details, ip }) {
  try {
    await AuditLog.create({
      actor: actor || 'anonymous',
      action,
      entity,
      entityId: entityId || null,
      details: details || {},
      ip: ip || null,
    });
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}

module.exports = { audit };
