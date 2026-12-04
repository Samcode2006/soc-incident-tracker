const mongoose = require('mongoose');
const { cleanJSON } = require('./helpers');

const auditLogSchema = new mongoose.Schema(
  {
    timestamp: { type: Date, default: Date.now, index: true },
    actor: { type: String, default: 'anonymous' },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: { type: String, default: null },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    ip: { type: String, default: null },
  },
  { toJSON: { transform: (doc, ret) => ({ ...cleanJSON(doc, ret), id: String(ret._id) }) } }
);

module.exports = mongoose.model('AuditLog', auditLogSchema);
