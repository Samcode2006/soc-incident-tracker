const bcrypt = require('bcryptjs');
const User = require('./models/User');
const Incident = require('./models/Incident');
const { nextId } = require('./models/helpers');

// Inserts demo data only into empty collections, so restarts never duplicate or overwrite data.
async function seed() {
  if ((await User.countDocuments()) === 0) {
    const demo = [
      { name: 'Admin User', email: 'admin@soc.local', password: 'Admin@123', role: 'admin' },
      { name: 'Asha Analyst', email: 'analyst@soc.local', password: 'Analyst@123', role: 'analyst' },
      { name: 'Vikram Viewer', email: 'viewer@soc.local', password: 'Viewer@123', role: 'viewer' },
    ];
    for (const u of demo) {
      await User.create({
        _id: await nextId('user', 'USR'),
        name: u.name,
        email: u.email,
        passwordHash: bcrypt.hashSync(u.password, 10),
        role: u.role,
      });
    }
    console.log('Seeded demo users (admin / analyst / viewer)');
  }

  if ((await Incident.countDocuments()) === 0) {
    const admin = await User.findOne({ email: 'admin@soc.local' });
    const analyst = await User.findOne({ email: 'analyst@soc.local' });

    await Incident.create({
      _id: await nextId('incident', 'INC', 1000),
      title: 'Multiple failed SSH logins from unknown IP',
      description: '200+ failed SSH attempts against bastion host within 10 minutes from 203.0.113.45.',
      severity: 'high',
      status: 'investigating',
      assignee: analyst ? analyst._id : null,
      createdBy: analyst ? analyst._id : 'system',
    });
    await Incident.create({
      _id: await nextId('incident', 'INC', 1000),
      title: 'Phishing email reported by finance team',
      description: 'Spoofed invoice email with credential-harvesting link reported by 3 employees.',
      severity: 'medium',
      status: 'open',
      createdBy: admin ? admin._id : 'system',
    });
    console.log('Seeded demo incidents');
  }
}

module.exports = { seed };
