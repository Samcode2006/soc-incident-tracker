// Run against a fresh database:  npm run reset  &&  npm start  (then, in another terminal)  npm test
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let pass = 0, fail = 0;

async function call(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra ? JSON.stringify(extra) : ''); }
}

(async () => {
  // Auth
  let r = await call('POST', '/api/auth/login', { body: { email: 'admin@soc.local', password: 'Admin@123' } });
  check('admin login 200', r.status === 200 && r.json.token);
  const admin = r.json.token;
  r = await call('POST', '/api/auth/login', { body: { email: 'analyst@soc.local', password: 'Analyst@123' } });
  const analyst = r.json.token;
  r = await call('POST', '/api/auth/login', { body: { email: 'viewer@soc.local', password: 'Viewer@123' } });
  const viewer = r.json.token;

  r = await call('GET', '/api/auth/me', { token: admin });
  check('me returns admin', r.status === 200 && r.json.user.role === 'admin');
  r = await call('GET', '/api/incidents');
  check('no token -> 401', r.status === 401);
  r = await call('GET', '/api/incidents', { token: 'garbage' });
  check('bad token -> 401', r.status === 401);

  r = await call('POST', '/api/auth/register', { body: { name: 'New Guy', email: 'new@soc.local', password: 'short' } });
  check('register weak password -> 400', r.status === 400);
  r = await call('POST', '/api/auth/register', { body: { name: 'New Guy', email: 'new@soc.local', password: 'LongEnough1' } });
  check('register 201 as viewer', r.status === 201 && r.json.user.role === 'viewer');
  r = await call('POST', '/api/auth/register', { body: { name: 'New Guy', email: 'new@soc.local', password: 'LongEnough1' } });
  check('register duplicate -> 409', r.status === 409);

  // RBAC
  r = await call('POST', '/api/incidents', { token: viewer, body: { title: 'Ransomware detected', description: 'Files encrypted on file server FS-02', severity: 'critical' } });
  check('viewer create -> 403', r.status === 403);
  r = await call('POST', '/api/incidents', { token: analyst, body: { title: 'Ransomware detected', description: 'Files encrypted on file server FS-02', severity: 'critical' } });
  check('analyst create -> 201', r.status === 201 && r.json.status === 'open');
  const id = r.json.id;
  r = await call('POST', '/api/incidents', { token: analyst, body: { title: 'x', severity: 'super' } });
  check('create invalid -> 400', r.status === 400 && r.json.details.length === 3);

  // Read/filter
  r = await call('GET', '/api/incidents?severity=critical', { token: viewer });
  check('viewer can list + filter', r.status === 200 && r.json.total === 1);
  r = await call('GET', '/api/incidents?q=phishing', { token: viewer });
  check('search q', r.status === 200 && r.json.total === 1);
  r = await call('GET', '/api/incidents?page=1&limit=2', { token: viewer });
  check('pagination', r.status === 200 && r.json.data.length === 2 && r.json.total === 3);
  r = await call('GET', '/api/incidents/stats/summary', { token: viewer });
  check('stats', r.status === 200 && r.json.total === 3);
  r = await call('GET', `/api/incidents/${id}`, { token: viewer });
  check('get by id', r.status === 200 && r.json.id === id);
  r = await call('GET', '/api/incidents/INC-9999', { token: viewer });
  check('get missing -> 404', r.status === 404);

  // Workflow
  r = await call('PATCH', `/api/incidents/${id}/status`, { token: analyst, body: { status: 'resolved' } });
  check('open->resolved blocked 409', r.status === 409 && r.json.allowedNext[0] === 'investigating');
  r = await call('PATCH', `/api/incidents/${id}/status`, { token: analyst, body: { status: 'investigating' } });
  check('open->investigating ok', r.status === 200);
  r = await call('PATCH', `/api/incidents/${id}/status`, { token: viewer, body: { status: 'contained' } });
  check('viewer status change -> 403', r.status === 403);

  // Assign
  r = await call('PATCH', `/api/incidents/${id}/assign`, { token: analyst, body: { assignee: 'USR-2' } });
  check('analyst assign -> 403', r.status === 403);
  r = await call('PATCH', `/api/incidents/${id}/assign`, { token: admin, body: { assignee: 'USR-3' } });
  check('assign to viewer -> 400', r.status === 400);
  r = await call('PATCH', `/api/incidents/${id}/assign`, { token: admin, body: { assignee: 'USR-2' } });
  check('admin assign ok', r.status === 200 && r.json.assignee === 'USR-2');

  // Comments + update
  r = await call('POST', `/api/incidents/${id}/comments`, { token: analyst, body: { text: 'Isolated host from network.' } });
  check('comment 201', r.status === 201);
  r = await call('PUT', `/api/incidents/${id}`, { token: analyst, body: { severity: 'high' } });
  check('update severity', r.status === 200 && r.json.severity === 'high');

  // Close & immutability
  for (const s of ['resolved', 'closed']) {
    r = await call('PATCH', `/api/incidents/${id}/status`, { token: analyst, body: { status: s } });
    check(`-> ${s}`, r.status === 200);
  }
  r = await call('PUT', `/api/incidents/${id}`, { token: analyst, body: { severity: 'low' } });
  check('edit closed -> 409', r.status === 409);

  // Delete
  r = await call('DELETE', `/api/incidents/${id}`, { token: analyst });
  check('analyst delete -> 403', r.status === 403);
  r = await call('DELETE', `/api/incidents/${id}`, { token: admin });
  check('admin delete ok', r.status === 200);

  // Admin: users + audit
  r = await call('GET', '/api/users', { token: admin });
  check('admin list users', r.status === 200 && r.json.total === 4 && !JSON.stringify(r.json).includes('passwordHash'));
  r = await call('GET', '/api/users', { token: analyst });
  check('analyst list users -> 403', r.status === 403);
  r = await call('PATCH', '/api/users/USR-4/role', { token: admin, body: { role: 'analyst' } });
  check('role change ok', r.status === 200 && r.json.role === 'analyst');
  r = await call('GET', '/api/audit?limit=5', { token: admin });
  check('audit log', r.status === 200 && r.json.returned === 5);
  r = await call('GET', '/api/audit', { token: viewer });
  check('viewer audit -> 403', r.status === 403);

  // Lockout
  let last;
  for (let i = 1; i <= 5; i++) {
    last = await call('POST', '/api/auth/login', { body: { email: 'viewer@soc.local', password: 'wrong' } });
    if (i < 5) check(`bad login ${i} -> 401`, last.status === 401 && last.json.attemptsRemaining === 5 - i, last.json);
  }
  check('5th bad login -> 423 locked', last.status === 423, last.json);
  r = await call('POST', '/api/auth/login', { body: { email: 'viewer@soc.local', password: 'Viewer@123' } });
  check('correct pw while locked -> 423', r.status === 423);
  r = await call('POST', '/api/users/USR-3/unlock', { token: admin });
  check('admin unlock', r.status === 200);
  r = await call('POST', '/api/auth/login', { body: { email: 'viewer@soc.local', password: 'Viewer@123' } });
  check('login after unlock 200', r.status === 200);

  // Misc
  r = await call('GET', '/nope');
  check('unknown route 404', r.status === 404);
  const bad = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
  check('malformed JSON -> 400', bad.status === 400);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
