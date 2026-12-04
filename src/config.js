module.exports = {
  PORT: process.env.PORT || 3000,
  // 127.0.0.1 (not "localhost") avoids IPv6 resolution problems on newer Node versions.
  // This is the same server Compass connects to: mongodb://127.0.0.1:27017
  MONGO_URI: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/soc_incident_tracker',
  JWT_SECRET: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '1h',
  MAX_FAILED_ATTEMPTS: 5,
  LOCK_MINUTES: 15,
  GLOBAL_RATE_LIMIT: Number(process.env.GLOBAL_RATE_LIMIT) || 100, // requests per minute per IP
  LOGIN_RATE_LIMIT: Number(process.env.LOGIN_RATE_LIMIT) || 20, // login requests per minute per IP
};
