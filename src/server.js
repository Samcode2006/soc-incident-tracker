require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const { PORT, GLOBAL_RATE_LIMIT } = require('./config');
const { connectDB } = require('./db');
const { seed } = require('./seed');

const authRoutes = require('./routes/auth');
const incidentRoutes = require('./routes/incidents');
const userRoutes = require('./routes/users');
const auditRoutes = require('./routes/audit');

const app = express();

app.use(express.json({ limit: '100kb' }));

// Request logger
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
  });
  next();
});

// Global rate limit
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: GLOBAL_RATE_LIMIT,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Slow down.' },
  })
);

app.get('/', (req, res) => {
  res.json({
    name: 'SOC Incident Tracker API',
    version: '2.0.0 (MongoDB)',
    endpoints: ['/api/auth', '/api/incidents', '/api/users', '/api/audit'],
  });
});

app.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'degraded',
    database: connected ? 'connected' : 'disconnected',
    uptime: process.uptime(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/users', userRoutes);
app.use('/api/audit', auditRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.originalUrl} not found` });
});

// Error handler (malformed JSON, duplicate keys, anything unexpected)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
  if (err.code === 11000) return res.status(409).json({ error: 'Duplicate value: record already exists' });
  if (err.name === 'ValidationError') return res.status(400).json({ error: 'Validation failed', details: Object.values(err.errors).map((e) => e.message) });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

async function start() {
  await connectDB();
  await seed();
  app.listen(PORT, () => {
    console.log(`SOC Incident Tracker running on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  console.error('Is MongoDB running? Check MONGO_URI in your .env file (default: mongodb://127.0.0.1:27017/soc_incident_tracker).');
  process.exit(1);
});
