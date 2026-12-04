// Usage: npm run reset
// Drops the whole project database and re-seeds the demo accounts and incidents.
require('dotenv').config();
const mongoose = require('mongoose');
const { connectDB } = require('../db');
const { seed } = require('../seed');

(async () => {
  await connectDB();
  await mongoose.connection.dropDatabase();
  console.log('Database dropped');
  await seed();
  await mongoose.disconnect();
  console.log('Reset complete');
})().catch((err) => {
  console.error('Reset failed:', err.message);
  process.exit(1);
});
