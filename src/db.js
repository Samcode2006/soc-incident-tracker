const mongoose = require('mongoose');
const { MONGO_URI } = require('./config');

async function connectDB() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  const { host, port, name } = mongoose.connection;
  console.log(`MongoDB connected: ${host}:${port}/${name}`);
}

module.exports = { connectDB };
