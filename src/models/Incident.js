const mongoose = require('mongoose');
const { cleanJSON } = require('./helpers');

const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const STATUSES = ['open', 'investigating', 'contained', 'resolved', 'closed'];

const commentSchema = new mongoose.Schema(
  {
    id: Number,
    author: String,
    text: String,
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const incidentSchema = new mongoose.Schema(
  {
    _id: String, // e.g. INC-1001
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    severity: { type: String, enum: SEVERITIES, required: true },
    status: { type: String, enum: STATUSES, default: 'open' },
    assignee: { type: String, default: null }, // user id
    createdBy: { type: String, required: true }, // user id
    comments: { type: [commentSchema], default: [] },
  },
  { timestamps: true, toJSON: { transform: cleanJSON } }
);

incidentSchema.index({ status: 1, severity: 1 });
incidentSchema.index({ createdAt: 1 });

const Incident = mongoose.model('Incident', incidentSchema);
Incident.SEVERITIES = SEVERITIES;
Incident.STATUSES = STATUSES;

module.exports = Incident;
