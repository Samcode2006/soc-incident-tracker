const mongoose = require('mongoose');
const { cleanJSON } = require('./helpers');

const userSchema = new mongoose.Schema(
  {
    _id: String, // e.g. USR-1
    name: { type: String, required: true, trim: true, minlength: 2 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['admin', 'analyst', 'viewer'], default: 'viewer' },
    failedAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true, toJSON: { transform: cleanJSON } }
);

module.exports = mongoose.model('User', userSchema);
