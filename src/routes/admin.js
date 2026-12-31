const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');
const {
  db,
  DB_PATH,
  BACKUP_DIR,
  UPLOAD_DIR,
  DEFAULT_SITE_CONTENT,
  DEFAULT_WHATSAPP_SETTINGS,
  createDatabaseBackup,
  listBackups
} = require('../db');
const {
  verifyPassword,
  hashPassword,
  createSession,
  getValidSession,
  requireAdmin,
  setSessionCookie,
  clearSessionCookie
} = require('../auth');
const { upsertEnvVar } = require('../env');
const { uploadImage } = require('../upload');

const router = express.Router();

// Simple in-memory login attempt limiter per IP
const loginAttempts = new Map();
function checkLoginRateLimit(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginAttempts.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  loginAttempts.set(ip, entry);
  return entry.count <= 8;
}

function cleanStr(val, max = 2000) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function safeUnlinkUpload(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/')) return;
  const fileName = path.basename(imageUrl);
  const fullPath = path.join(UPLOAD_DIR, fileName);
  if (fullPath.startsWith(UPLOAD_DIR) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore cleanup errors
    }
  }
}

function handleSingleUpload(req, res) {
  return new Promise((resolve, reject) => {
    uploadImage.single('image')(req, res, (err) => {
      if (err) return reject(err);
      return resolve();
    });
  });
}

// --- Public Auth Endpoints ---
router.get('/session', (req, res) => {
  const session = getValidSession(db, req);
  if (!session) {
    return res.json({ authenticated: false });
  }
  return res.json({
    authenticated: true,
    username: session.username,
    csrfToken: session.csrf_token
  });
});

router.post('/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkLoginRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes and try again.' });
  }

  const username = cleanStr(req.body?.username, 64);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const admin = db.prepare('SELECT id, username, password_hash FROM admins WHERE username = ?').get(username);
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  loginAttempts.delete(ip);
  const { token, csrfToken, expiresAt } = createSession(db, admin.id);
  setSessionCookie(res, token, expiresAt, req.secure);

  return res.json({
    ok: true,
    username: admin.username,
    csrfToken
  });
});

router.post('/logout', (req, res) => {
  const session = getValidSession(db, req);
  if (session) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(session.token);
  }
  clearSessionCookie(res, req.secure);
  return res.json({ ok: true });
});

// --- All routes below require authenticated owner admin + CSRF ---
router.use(requireAdmin(db));

router.post('/change-password', (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!currentPassword || newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
    return res.status(400).json({
      error: 'New password must be at least 8 characters and include both letters and numbers.'
    });
  }

  const admin = db.prepare('SELECT id, password_hash FROM admins WHERE id = ?').get(req.adminSession.admin_id);
  if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }

  const nextHash = hashPassword(newPassword);
  db.prepare("UPDATE admins SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(nextHash, admin.id);

  // Also sync encrypted scrypt hash to local .env if present
  const envUpdated = fs.existsSync(path.resolve(__dirname, '..', '..', '.env'))
    ? upsertEnvVar('ADMIN_PASSWORD_HASH', nextHash)
    : false;

  // Rotate session on password change
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(admin.id);
  const { token, csrfToken, expiresAt } = createSession(db, admin.id);
  setSessionCookie(res, token, expiresAt, req.secure);

  return res.json({
    ok: true,
    csrfToken,
    envUpdated,
    message: envUpdated
      ? 'Password updated & encrypted hash synced in SQLite and .env.'
      : 'Password updated & encrypted in database.'
  });
});

// --- Dashboard Overview ---
router.get('/dashboard', (_req, res) => {
  const stats = db
    .prepare(
      `SELECT
        COUNT(*) AS totalInquiries,
        SUM(CASE WHEN status = 'New' THEN 1 ELSE 0 END) AS newInquiries,
        SUM(CASE WHEN status = 'Contacted' THEN 1 ELSE 0 END) AS contactedInquiries,
        SUM(CASE WHEN status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmedInquiries,
        SUM(CASE WHEN hostel_preference = 'Boys Hostel' THEN 1 ELSE 0 END) AS boysInquiries,
        SUM(CASE WHEN hostel_preference = 'Girls Hostel' THEN 1 ELSE 0 END) AS girlsInquiries
       FROM inquiries`
    )
    .get();

  const totalRooms = db.prepare('SELECT COUNT(*) AS count FROM rooms').get().count;
  const activeFacilities = db.prepare('SELECT COUNT(*) AS count FROM facilities WHERE is_active = 1').get().count;
  const totalGallery = db.prepare('SELECT COUNT(*) AS count FROM gallery').get().count;
  const recentInquiries = db.prepare('SELECT * FROM inquiries ORDER BY id DESC LIMIT 8').all();

  return res.json({
    stats: {
      totalInquiries: stats.totalInquiries || 0,
      newInquiries: stats.newInquiries || 0,
      contactedInquiries: stats.contactedInquiries || 0,
      confirmedInquiries: stats.confirmedInquiries || 0,
      boysInquiries: stats.boysInquiries || 0,
      girlsInquiries: stats.girlsInquiries || 0,
      totalRooms,
      activeFacilities,
      totalGallery
    },
    recentInquiries
  });
});

// --- Website Content (Draft / Publish / Cancel) ---
router.get('/content', (_req, res) => {
  const row = db.prepare('SELECT draft_json, published_json, updated_at, published_at FROM site_content WHERE id = 1').get();
  return res.json({
    draft: JSON.parse(row.draft_json),
    published: JSON.parse(row.published_json),
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    hasUnpublishedChanges: row.draft_json !== row.published_json
  });
});

router.put('/content/draft', (req, res) => {
  const row = db.prepare('SELECT draft_json FROM site_content WHERE id = 1').get();
  const current = JSON.parse(row.draft_json);
  const incoming = req.body || {};

  const allowedKeys = Object.keys(DEFAULT_SITE_CONTENT);
  const next = { ...current };

  for (const key of allowedKeys) {
    if (!(key in incoming)) continue;
    if (key === 'hostel_rules') {
      if (Array.isArray(incoming.hostel_rules)) {
        next.hostel_rules = incoming.hostel_rules
          .map((item) => cleanStr(String(item), 300))
          .filter(Boolean);
      } else if (typeof incoming.hostel_rules === 'string') {
        next.hostel_rules = incoming.hostel_rules
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
      }
    } else if (key === 'google_reviews_count') {
      const parsed = Number.parseInt(incoming[key], 10);
      if (!Number.isNaN(parsed) && parsed >= 0) next[key] = parsed;
    } else if (typeof incoming[key] === 'string') {
      next[key] = cleanStr(incoming[key], 3000);
    }
  }

  db.prepare("UPDATE site_content SET draft_json = ?, updated_at = datetime('now') WHERE id = 1").run(
    JSON.stringify(next)
  );

  return res.json({ ok: true, draft: next, message: 'Draft saved. Use Preview or Publish Changes when ready.' });
});

router.post('/content/publish', (_req, res) => {
  db.prepare(
    "UPDATE site_content SET published_json = draft_json, published_at = datetime('now'), updated_at = datetime('now') WHERE id = 1"
  ).run();
  const row = db.prepare('SELECT published_json, published_at FROM site_content WHERE id = 1').get();
  return res.json({
    ok: true,
    published: JSON.parse(row.published_json),
    publishedAt: row.published_at,
    message: 'Website changes published to the live site.'
  });
});

router.post('/content/cancel', (_req, res) => {
  db.prepare("UPDATE site_content SET draft_json = published_json, updated_at = datetime('now') WHERE id = 1").run();
  const row = db.prepare('SELECT draft_json FROM site_content WHERE id = 1').get();
  return res.json({
    ok: true,
    draft: JSON.parse(row.draft_json),
    message: 'Draft changes discarded and reverted to published version.'
  });
});

router.post('/content/upload-image', async (req, res) => {
  try {
    await handleSingleUpload(req, res);
    if (!req.file) {
      return res.status(400).json({ error: 'Please select an image file (JPG, PNG, or WebP).' });
    }
    return res.json({ ok: true, url: `/uploads/${req.file.filename}` });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Image upload failed.' });
  }
});

// --- WhatsApp Settings (Draft / Publish / Cancel) ---
router.get('/whatsapp', (_req, res) => {
  const row = db
    .prepare('SELECT draft_json, published_json, updated_at, published_at FROM whatsapp_settings WHERE id = 1')
    .get();
  return res.json({
    draft: JSON.parse(row.draft_json),
    published: JSON.parse(row.published_json),
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    hasUnpublishedChanges: row.draft_json !== row.published_json
  });
});

router.put('/whatsapp/draft', (req, res) => {
  const row = db.prepare('SELECT draft_json FROM whatsapp_settings WHERE id = 1').get();
  const current = JSON.parse(row.draft_json);
  const incoming = req.body || {};

  const next = { ...current };
  for (const key of Object.keys(DEFAULT_WHATSAPP_SETTINGS)) {
    if (!(key in incoming)) continue;
    if (key === 'floating_enabled') {
      next.floating_enabled = Boolean(incoming.floating_enabled);
    } else if (typeof incoming[key] === 'string') {
      next[key] = cleanStr(incoming[key], 2000);
    }
  }

  const digits = String(next.number || '').replace(/\D/g, '');
  if (digits.length < 10) {
    return res.status(400).json({ error: 'Please enter a valid WhatsApp phone number with country code.' });
  }

  db.prepare("UPDATE whatsapp_settings SET draft_json = ?, updated_at = datetime('now') WHERE id = 1").run(
    JSON.stringify(next)
  );
  return res.json({ ok: true, draft: next, message: 'WhatsApp draft saved. Click Publish Changes to go live.' });
});

router.post('/whatsapp/publish', (_req, res) => {
  db.prepare(
    "UPDATE whatsapp_settings SET published_json = draft_json, published_at = datetime('now'), updated_at = datetime('now') WHERE id = 1"
  ).run();
  const row = db.prepare('SELECT published_json, published_at FROM whatsapp_settings WHERE id = 1').get();
  return res.json({
    ok: true,
    published: JSON.parse(row.published_json),
    publishedAt: row.published_at,
    message: 'WhatsApp settings published to the live website.'
  });
});

router.post('/whatsapp/cancel', (_req, res) => {
  db.prepare("UPDATE whatsapp_settings SET draft_json = published_json, updated_at = datetime('now') WHERE id = 1").run();
  const row = db.prepare('SELECT draft_json FROM whatsapp_settings WHERE id = 1').get();
  return res.json({
    ok: true,
    draft: JSON.parse(row.draft_json),
    message: 'WhatsApp draft reverted to published settings.'
  });
});

// --- Rooms CRUD ---
router.get('/rooms', (_req, res) => {
  const rooms = db.prepare('SELECT * FROM rooms ORDER BY sort_order ASC, id ASC').all();
  return res.json({ rooms });
});

router.post('/rooms', async (req, res) => {
  try {
    await handleSingleUpload(req, res);
    const name = cleanStr(req.body?.name, 100);
    const category = cleanStr(req.body?.category, 60) || name;
    const hostelWing = cleanStr(req.body?.hostel_wing, 20) || 'Both';
    const description = cleanStr(req.body?.description, 1000);
    const rawRent = cleanStr(req.body?.monthly_rent, 60);
    const monthlyRent = rawRent ? rawRent : null;
    const availabilityStatus = cleanStr(req.body?.availability_status, 60) || 'Inquire for Availability';
    const sortOrder = Number.parseInt(req.body?.sort_order, 10) || 0;
    const imageUrl = req.file ? `/uploads/${req.file.filename}` : cleanStr(req.body?.image_url, 500);

    if (!name) {
      if (req.file) safeUnlinkUpload(`/uploads/${req.file.filename}`);
      return res.status(400).json({ error: 'Room name is required.' });
    }

    const result = db
      .prepare(
        `INSERT INTO rooms (name, category, hostel_wing, description, monthly_rent, availability_status, image_url, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name, category, hostelWing, description, monthlyRent, availabilityStatus, imageUrl, sortOrder);

    const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(Number(result.lastInsertRowid));
    return res.status(201).json({ ok: true, room, message: 'Room added successfully.' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to add room.' });
  }
});

router.put('/rooms/:id', async (req, res) => {
  try {
    await handleSingleUpload(req, res);
    const id = Number.parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
    if (!existing) {
      if (req.file) safeUnlinkUpload(`/uploads/${req.file.filename}`);
      return res.status(404).json({ error: 'Room not found.' });
    }

    const name = cleanStr(req.body?.name, 100) || existing.name;
    const category = cleanStr(req.body?.category, 60) || existing.category;
    const hostelWing = cleanStr(req.body?.hostel_wing, 20) || existing.hostel_wing;
    const description = req.body?.description !== undefined ? cleanStr(req.body.description, 1000) : existing.description;
    const hasRentField = req.body && Object.prototype.hasOwnProperty.call(req.body, 'monthly_rent');
    const monthlyRent = hasRentField ? cleanStr(req.body.monthly_rent, 60) || null : existing.monthly_rent;
    const availabilityStatus = cleanStr(req.body?.availability_status, 60) || existing.availability_status;
    const sortOrder =
      req.body?.sort_order !== undefined && req.body.sort_order !== ''
        ? Number.parseInt(req.body.sort_order, 10) || 0
        : existing.sort_order;

    let imageUrl = existing.image_url;
    if (req.file) {
      imageUrl = `/uploads/${req.file.filename}`;
      safeUnlinkUpload(existing.image_url);
    } else if (req.body?.image_url !== undefined) {
      imageUrl = cleanStr(req.body.image_url, 500);
    }

    db.prepare(
      `UPDATE rooms
       SET name = ?, category = ?, hostel_wing = ?, description = ?, monthly_rent = ?,
           availability_status = ?, image_url = ?, sort_order = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(name, category, hostelWing, description, monthlyRent, availabilityStatus, imageUrl, sortOrder, id);

    const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
    return res.json({ ok: true, room, message: 'Room updated successfully.' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to update room.' });
  }
});

router.delete('/rooms/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Room not found.' });
  }
  db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
  safeUnlinkUpload(existing.image_url);
  return res.json({ ok: true, message: 'Room deleted.' });
});

// --- Facilities Management ---
router.get('/facilities', (_req, res) => {
  const facilities = db.prepare('SELECT * FROM facilities ORDER BY sort_order ASC, id ASC').all();
  return res.json({ facilities });
});

router.put('/facilities', (req, res) => {
  const list = Array.isArray(req.body?.facilities) ? req.body.facilities : null;
  if (!list) {
    return res.status(400).json({ error: 'Invalid facilities payload.' });
  }

  const updateStmt = db.prepare(
    "UPDATE facilities SET is_active = ?, description = ?, updated_at = datetime('now') WHERE id = ?"
  );

  for (const item of list) {
    const id = Number.parseInt(item.id, 10);
    if (Number.isNaN(id)) continue;
    const isActive = item.is_active ? 1 : 0;
    const desc = cleanStr(item.description, 400);
    updateStmt.run(isActive, desc, id);
  }

  const facilities = db.prepare('SELECT * FROM facilities ORDER BY sort_order ASC, id ASC').all();
  return res.json({ ok: true, facilities, message: 'Facilities updated successfully.' });
});

// --- Gallery CRUD ---
router.get('/gallery', (_req, res) => {
  const items = db.prepare('SELECT * FROM gallery ORDER BY sort_order ASC, id DESC').all();
  return res.json({ items });
});

router.post('/gallery', async (req, res) => {
  try {
    await handleSingleUpload(req, res);
    const category = cleanStr(req.body?.category, 60) || 'Rooms';
    const caption = cleanStr(req.body?.caption, 300);
    const imageUrl = req.file ? `/uploads/${req.file.filename}` : cleanStr(req.body?.image_url, 500);

    if (!imageUrl) {
      return res.status(400).json({ error: 'Please upload an image file or provide an image URL.' });
    }

    const result = db
      .prepare(
        'INSERT INTO gallery (category, caption, image_url, is_representative) VALUES (?, ?, ?, 0)'
      )
      .run(category, caption, imageUrl);

    const item = db.prepare('SELECT * FROM gallery WHERE id = ?').get(Number(result.lastInsertRowid));
    return res.status(201).json({ ok: true, item, message: 'Photo uploaded to gallery.' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Gallery upload failed.' });
  }
});

router.put('/gallery/:id', async (req, res) => {
  try {
    await handleSingleUpload(req, res);
    const id = Number.parseInt(req.params.id, 10);
    const existing = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id);
    if (!existing) {
      if (req.file) safeUnlinkUpload(`/uploads/${req.file.filename}`);
      return res.status(404).json({ error: 'Gallery item not found.' });
    }

    const category = cleanStr(req.body?.category, 60) || existing.category;
    const caption = req.body?.caption !== undefined ? cleanStr(req.body.caption, 300) : existing.caption;
    let imageUrl = existing.image_url;
    let isRepresentative = existing.is_representative;

    if (req.file) {
      imageUrl = `/uploads/${req.file.filename}`;
      isRepresentative = 0;
      safeUnlinkUpload(existing.image_url);
    }

    db.prepare(
      "UPDATE gallery SET category = ?, caption = ?, image_url = ?, is_representative = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(category, caption, imageUrl, isRepresentative, id);

    const item = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id);
    return res.json({ ok: true, item, message: 'Gallery photo updated.' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to update gallery photo.' });
  }
});

router.delete('/gallery/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Gallery item not found.' });
  }
  db.prepare('DELETE FROM gallery WHERE id = ?').run(id);
  safeUnlinkUpload(existing.image_url);
  return res.json({ ok: true, message: 'Gallery photo deleted.' });
});

// --- Inquiries Management ---
router.get('/inquiries', (req, res) => {
  const search = cleanStr(req.query?.search, 100).toLowerCase();
  const hostel = cleanStr(req.query?.hostel, 40);
  const status = cleanStr(req.query?.status, 40);

  const clauses = [];
  const params = [];

  if (hostel && hostel !== 'All') {
    clauses.push('hostel_preference = ?');
    params.push(hostel);
  }
  if (status && status !== 'All') {
    clauses.push('status = ?');
    params.push(status);
  }
  if (search) {
    clauses.push('(LOWER(full_name) LIKE ? OR LOWER(mobile_number) LIKE ? OR LOWER(message) LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const inquiries = db.prepare(`SELECT * FROM inquiries ${where} ORDER BY id DESC`).all(...params);
  return res.json({ inquiries });
});

router.patch('/inquiries/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM inquiries WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Inquiry not found.' });
  }

  const allowedStatuses = ['New', 'Contacted', 'Confirmed', 'Archived'];
  const status = req.body?.status && allowedStatuses.includes(req.body.status) ? req.body.status : existing.status;
  const ownerNotes = req.body?.owner_notes !== undefined ? cleanStr(req.body.owner_notes, 1500) : existing.owner_notes;

  db.prepare("UPDATE inquiries SET status = ?, owner_notes = ?, updated_at = datetime('now') WHERE id = ?").run(
    status,
    ownerNotes,
    id
  );

  const inquiry = db.prepare('SELECT * FROM inquiries WHERE id = ?').get(id);
  return res.json({ ok: true, inquiry, message: 'Inquiry updated.' });
});

router.delete('/inquiries/:id', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const info = db.prepare('DELETE FROM inquiries WHERE id = ?').run(id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Inquiry not found.' });
  }
  return res.json({ ok: true, message: 'Inquiry deleted.' });
});

// --- Backup & Recovery ---
router.get('/backups', (_req, res) => {
  return res.json({ backups: listBackups() });
});

router.post('/backups', async (_req, res) => {
  try {
    const info = await createDatabaseBackup('manual');
    return res.status(201).json({
      ok: true,
      fileName: info.fileName,
      backups: listBackups(),
      message: `Backup created: ${info.fileName}`
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Backup creation failed.' });
  }
});

router.get('/backups/:fileName/download', (req, res) => {
  const safeName = path.basename(req.params.fileName);
  const target = path.join(BACKUP_DIR, safeName);
  if (!safeName.endsWith('.db') || !fs.existsSync(target)) {
    return res.status(404).json({ error: 'Backup file not found.' });
  }
  return res.download(target, safeName);
});

router.post('/backups/:fileName/restore', async (req, res) => {
  const safeName = path.basename(req.params.fileName);
  const source = path.join(BACKUP_DIR, safeName);
  if (!safeName.endsWith('.db') || !fs.existsSync(source)) {
    return res.status(404).json({ error: 'Backup file not found.' });
  }

  try {
    // Verify integrity of target backup before touching live DB
    const testDb = new DatabaseSync(source, { readOnly: true });
    const check = testDb.prepare('PRAGMA integrity_check').get();
    testDb.close();
    if (!check || check.integrity_check !== 'ok') {
      return res.status(400).json({ error: 'Backup file failed SQLite integrity check.' });
    }

    await createDatabaseBackup('pre-restore');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    fs.copyFileSync(source, DB_PATH);

    return res.json({
      ok: true,
      message: `Database restored from ${safeName}. Please reload the admin dashboard.`
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to restore backup.' });
  }
});

module.exports = router;
