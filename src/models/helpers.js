const mongoose = require('mongoose');

// Shared toJSON transform: _id -> id, hide __v and passwordHash
function cleanJSON(doc, ret) {
  const { _id, __v, passwordHash, ...rest } = ret;
  return { id: _id, ...rest };
}

// Atomic counter collection -> readable ids like USR-1 and INC-1001
const Counter = mongoose.model('Counter', new mongoose.Schema({ _id: String, seq: Number }));

async function nextId(name, prefix, start = 0) {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { new: true, upsert: true } // first call creates the counter with seq = 1
  );
  return `${prefix}-${start + counter.seq}`;
}

module.exports = { cleanJSON, nextId, Counter };
