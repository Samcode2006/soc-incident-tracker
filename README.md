# SOC Incident Tracker - Backend (Express + Node.js + MongoDB)

A mini Security Operations Center (SOC) incident tracking REST API.
Analysts log and investigate security incidents, admins manage users and assignments, viewers get read-only access, and every action lands in an audit log.

**Stack:** Node.js, Express, MongoDB (Mongoose), JWT, bcryptjs, express-rate-limit.

## 1. Prerequisites

- Node.js 18+
- MongoDB running locally (the server that MongoDB Compass connects to), default `mongodb://127.0.0.1:27017`
- Postman

## 2. Run it

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env   (defaults work with local MongoDB)
npm start                 # http://localhost:3000
```

On first start the app creates the `soc_incident_tracker` database and seeds demo users and incidents. It only seeds empty collections, so restarts never duplicate data.

Check the data live: open **MongoDB Compass**, connect to `mongodb://127.0.0.1:27017`, open the `soc_incident_tracker` database. Collections: `users`, `incidents`, `auditlogs`, `counters`. Refresh Compass after each Postman request to show data changing.

Reset to a clean demo state at any time:

```bash
npm run reset             # drops the database and re-seeds
```

Using MongoDB Atlas instead? Put your connection string in `.env` as `MONGO_URI`.

## 3. Seeded accounts

| Role    | Email              | Password     | Can do                                                        |
|---------|--------------------|--------------|---------------------------------------------------------------|
| admin   | admin@soc.local    | Admin@123    | everything: users, assign, delete, audit log                  |
| analyst | analyst@soc.local  | Analyst@123  | create/edit incidents, change status, comment                 |
| viewer  | viewer@soc.local   | Viewer@123   | read-only                                                     |

Public `/register` always creates a `viewer`. Only an admin can promote a user.

## 4. Postman demo

1. Postman -> Import -> select `SOC-Incident-Tracker.postman_collection.json`
2. Start the server (`npm start`)
3. Open the collection and click **Run collection**, or send requests one by one, folders 1 to 6 in order.

Login requests save tokens into collection variables, "Create incident" saves `incidentId`, and "Register" saves `newUserId`, so you never copy anything by hand. Each request has a test script that shows green checks. The collection can be run repeatedly.

Optional one-command check (needs a freshly reset database): `npm run reset`, then `npm start`, then in a second terminal `npm test`.

## 5. API reference

| Method | Endpoint | Role | Purpose |
|--------|----------|------|---------|
| POST | /api/auth/register | public | Sign up (viewer) |
| POST | /api/auth/login | public | Get JWT; lockout after 5 bad attempts |
| GET | /api/auth/me | any | Current user |
| GET | /api/incidents | any | List; filters `status`, `severity`, `assignee`, `q`, `page`, `limit` |
| GET | /api/incidents/stats/summary | any | Counts by severity and status (MongoDB aggregation) |
| GET | /api/incidents/:id | any | One incident |
| POST | /api/incidents | analyst, admin | Create |
| PUT | /api/incidents/:id | analyst, admin | Edit title/description/severity |
| PATCH | /api/incidents/:id/status | analyst, admin | Move through workflow |
| PATCH | /api/incidents/:id/assign | admin | Assign to analyst/admin |
| POST | /api/incidents/:id/comments | analyst, admin | Add comment |
| DELETE | /api/incidents/:id | admin | Delete |
| GET | /api/users | admin | List users |
| PATCH | /api/users/:id/role | admin | Change role |
| POST | /api/users/:id/unlock | admin | Unlock a locked account |
| GET | /api/audit | admin | Audit log; filters `actor`, `action`, `entityId`, `limit` |
| GET | /health | public | Server and database status |

Send the token as `Authorization: Bearer <token>`.

## 6. Incident status workflow

```
open -> investigating -> contained -> resolved -> closed
              ^              |            |
              +--------------+------------+   (can be reopened to investigating)
```

Invalid jumps (e.g. `open -> resolved`) return `409` with the list of allowed next states. `closed` is final and the incident can no longer be edited.

## 7. Data model (MongoDB collections)

- **users**: `_id` (USR-n), name, email (unique index), passwordHash, role, failedAttempts, lockedUntil, timestamps
- **incidents**: `_id` (INC-n), title, description, severity, status, assignee, createdBy, **comments (embedded array)**, timestamps; indexes on status/severity and createdAt
- **auditlogs**: timestamp (indexed), actor, action, entity, entityId, details, ip
- **counters**: atomic `$inc` counters that generate the readable ids (USR-1, INC-1001, ...)

Comments are embedded inside the incident document because they are always read together with the incident and never queried on their own, a standard MongoDB design choice.

## 8. Security features (good viva talking points)

- **JWT authentication** with expiry (1h); role is re-read from the database on every request, so role changes apply immediately
- **Role-based access control** via `authorize(...roles)` middleware -> `403` with required roles
- **Password hashing** with bcrypt; hashes are never returned by the API
- **Brute-force protection:** 5 failed logins lock the account for 15 minutes (`423 Locked`); admin can unlock
- **Rate limiting:** global (100 req/min/IP) and stricter on login (20 req/min/IP)
- **NoSQL injection protection:** inputs that reach queries must be plain strings and enums, so payloads like `{"email": {"$ne": null}}` or `?status[$ne]=x` are rejected with 400; the search term is regex-escaped
- **No user enumeration:** same error for unknown email and wrong password
- **Audit log:** login success/failure, lockouts, incident create/update/status/assign/delete, role changes
- **Input validation** with clear `400` error details, plus handlers for malformed JSON, duplicate keys and unknown routes

## 9. Project structure

```
src/
  server.js            app setup, middleware, routes, error handlers, startup
  config.js            port, Mongo URI, JWT secret, limits (env overridable)
  db.js                MongoDB connection
  seed.js              demo data (only into empty collections)
  models/              User, Incident, AuditLog, id counters
  middleware/          auth.js (JWT + roles), audit.js (audit helper)
  routes/              auth, incidents, users, audit
  utils/asyncHandler.js
  scripts/reset.js     npm run reset
tests/e2e.js           npm test
```

## 10. Environment variables (optional)

`MONGO_URI`, `PORT`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `GLOBAL_RATE_LIMIT`, `LOGIN_RATE_LIMIT`

## Troubleshooting

- **"Failed to start server: connect ECONNREFUSED"**: MongoDB is not running. Start the MongoDB service (Windows: `net start MongoDB`, macOS: `brew services start mongodb-community`), or connect in Compass first to confirm it is up.
- **Postman shows 429**: rate limit hit; wait a minute.
- **Collection assertions fail on a dirty database**: run `npm run reset` and try again.
